// @ts-check
/* Logique pure du lot « À traiter » (sans DOM ni Preact) : métadonnées des cartes, temps estimé, recherche,
   libellés, regroupements. Testée par node (tests/views/coach-d1.test.js). */

/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Checkin} Checkin */

/**
 * Type de carte → libellé, icône, ton, temps estimé (secondes).
 * @type {Record<Card["type"], {label:string, icon:string, tone:'danger'|'warn'|'ok'|'info'|'accent'|'neutral', sec:number}>}
 */
export const CARD_META = {
  securite: { label: "Sécurité", icon: "shield-alert", tone: "danger", sec: 120 },
  question: { label: "Question", icon: "message-circle", tone: "info", sec: 60 },
  bilan: { label: "Bilan", icon: "clipboard-list", tone: "accent", sec: 90 },
  decrochage: { label: "Décrochage", icon: "clock", tone: "warn", sec: 60 },
  decision: { label: "Décision", icon: "sliders-horizontal", tone: "accent", sec: 30 },
  bravo: { label: "Bravo", icon: "trophy", tone: "ok", sec: 15 },
  activite: { label: "Activité", icon: "wallet", tone: "neutral", sec: 30 },
};

/** Métadonnées d'un type (repli prudent pour un type inconnu). @param {string} type */
export const metaOf = type => /** @type {any} */ (CARD_META)[type] || { label: "À voir", icon: "circle-dot", tone: "neutral", sec: 30 };

/** Nombre de bilans d'une carte bilan (regroupée ou non). @param {Card} card */
export const bilansIn = card => (card && card.ref && Array.isArray(card.ref.checkinIds) ? card.ref.checkinIds.length : 1);

/** Temps estimé d'une carte, en secondes. @param {Card} card */
export function cardSeconds(card) {
  const m = metaOf(card && card.type);
  return card && card.type === "bilan" ? m.sec * bilansIn(card) : m.sec;
}

/**
 * Sujets et temps de la file. Quand le parcours des bilans est en tête (`pending` > 0), les cartes de bilan
 * sont remplacées par les bilans à valider (1,5 min chacun).
 * @param {Card[]} cards @param {number} pending
 * @returns {{subjects:number, seconds:number}}
 */
export function effortOf(cards, pending) {
  const list = Array.isArray(cards) ? cards : [];
  const n = Number.isFinite(pending) && pending > 0 ? pending : 0;
  const others = n ? list.filter(c => c.type !== "bilan") : list;
  const hasBilanCard = list.some(c => c.type === "bilan");
  const subjects = list.length + (n && !hasBilanCard ? 1 : 0);
  const seconds = others.reduce((s, c) => s + cardSeconds(c), 0) + n * CARD_META.bilan.sec;
  return { subjects, seconds };
}

/** « environ 12 min » (arrondi à la minute supérieure, 1 min au moins). @param {number} sec */
export function aboutMinutes(sec) {
  const m = Math.max(1, Math.ceil((Number.isFinite(sec) ? sec : 0) / 60));
  if (m < 60) return `environ ${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return `environ ${h} h${r ? ` ${String(r).padStart(2, "0")}` : ""}`;
}

/** Sous-titre de la file : « 7 sujets · environ 12 min » ou « Aucun sujet en attente ». @param {number} subjects @param {number} seconds */
export function effortLabel(subjects, seconds) {
  if (!Number.isFinite(subjects) || subjects <= 0) return "Aucun sujet en attente";
  return `${subjects} ${subjects > 1 ? "sujets" : "sujet"} · ${aboutMinutes(seconds)}`;
}

/* ---------------- Actions des cartes ---------------- */

/**
 * Actions affichées sur une carte : « Ouvrir la fiche » secondaire disparaît (toucher la carte ouvre déjà la fiche),
 * « Voir le détail » aussi (le détail est sur la carte). Trois au plus, la principale d'abord.
 * @param {Card} card @returns {Card["actions"]}
 */
export function visibleActions(card) {
  const acts = Array.isArray(card && card.actions) ? card.actions : [];
  const kept = acts.filter(a => {
    if (a.id !== "ouvrir" || a.primary) return true;
    if (card.type === "securite" && card.ref && card.ref.kind === "sante") return true; // « Voir les réponses »
    return false;
  });
  const primary = kept.filter(a => a.primary);
  return [...primary, ...kept.filter(a => !a.primary)].slice(0, 3);
}

/** L'action demande-t-elle une rédaction (feuille « Répondre ») ? @param {string} actionId */
export const isWriting = actionId => actionId === "repondre" || actionId === "relancer" || actionId === "feliciter";

/** Intention du brouillon pour une action. @param {string} actionId @returns {'repondre'|'relancer'|'feliciter'} */
export const intentOf = actionId => (actionId === "relancer" ? "relancer" : actionId === "feliciter" ? "feliciter" : "repondre");

/** Toast après une action (texte court). @param {Card} card @param {string} actionId @param {string} first */
export function actionToast(card, actionId, first) {
  switch (actionId) {
    case "repondre": return `Réponse envoyée à ${first}.`;
    case "relancer": return card.type === "activite" ? `Rappel envoyé à ${first}.` : `Relance envoyée à ${first}.`;
    case "feliciter": return `Bravo envoyé à ${first}.`;
    case "vu": return card.type === "question" ? "Marqué comme lu." : card.type === "securite" ? `Noté : vu avec ${first}.` : `Noté pour ${first}.`;
    case "approuver": return card.ref && Array.isArray(card.ref.decisionIds) ? "Hausses approuvées." : "Approuvé.";
    case "refuser": return card.ref && Array.isArray(card.ref.decisionIds) ? "Hausses refusées." : "Refusé : rien ne change.";
    case "paye": return "Paiement marqué payé.";
    case "plus_tard": return "Reporté à demain.";
    case "remplacer": return "Exercice changé.";
    default: return "C'est fait.";
  }
}

/* ---------------- Recherche ---------------- */

/** Minuscules sans accents ni espaces superflus. @param {unknown} s */
export function foldText(s) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Tous les mots de la requête se trouvent dans les champs (sans accents). @param {unknown[]} fields @param {string} q */
export function matchesQuery(fields, q) {
  const words = foldText(q).split(" ").filter(Boolean);
  if (!words.length) return true;
  const hay = foldText((Array.isArray(fields) ? fields : []).filter(x => typeof x === "string").join(" "));
  return words.every(wd => hay.includes(wd));
}

/** Champs recherchables d'un élève : prénom, nom, objectif, étiquettes. @param {Client} c */
export const searchFields = c => [c.firstName, c.lastName, c.goal && c.goal.label, ...(Array.isArray(c.tags) ? c.tags : [])];

/* ---------------- Libellés ---------------- */

/** @type {Record<string, string>} */
export const LEVEL_LABEL = { essentiel: "Essentiel", complet: "Complet", expert: "Expert" };
/** @type {Record<string, string>} */
export const FORMAT_LABEL = { distance: "À distance", presentiel: "En présentiel", hybride: "Hybride" };
/** @type {Record<string, string>} */
export const FORMULA_LABEL = { mensuel: "Abonnement mensuel", forfait: "Forfait de séances", seance: "À la séance" };
/** @type {Record<string, {label:string, tone:'ok'|'info'|'danger', icon:string}>} */
export const PAY_STATUS = {
  paye: { label: "Payé", tone: "ok", icon: "circle-check" },
  en_attente: { label: "En attente", tone: "info", icon: "clock" },
  en_retard: { label: "En retard", tone: "danger", icon: "triangle-alert" },
};

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** « décembre 2026 » pour une clé de jour. @param {unknown} key */
export function monthYear(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return "";
  const m = Number(key.slice(5, 7));
  return m >= 1 && m <= 12 ? `${MOIS[m - 1]} ${key.slice(0, 4)}` : "";
}

/**
 * Réponses du bilan (1 à 5) en mots, avec un ton quand c'est à surveiller.
 * @param {'energy'|'hunger'|'stress'|'sleep'} key @param {unknown} v
 * @returns {{label:string, word:string, tone:'warn'|'ok'|'neutral', icon:string}|null}
 */
export function answerWord(key, v) {
  const n = typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5 ? v : null;
  if (n === null) return null;
  const T = {
    energy: { label: "Énergie", icon: "zap", words: ["très basse", "basse", "moyenne", "bonne", "excellente"], bad: (/** @type {number} */ x) => x <= 2, good: (/** @type {number} */ x) => x >= 4 },
    sleep: { label: "Sommeil", icon: "bed", words: ["très mauvais", "mauvais", "moyen", "bon", "excellent"], bad: (/** @type {number} */ x) => x <= 2, good: (/** @type {number} */ x) => x >= 4 },
    stress: { label: "Stress", icon: "activity", words: ["très bas", "bas", "moyen", "élevé", "très élevé"], bad: (/** @type {number} */ x) => x >= 4, good: (/** @type {number} */ x) => x <= 2 },
    hunger: { label: "Faim", icon: "utensils", words: ["aucune", "légère", "modérée", "forte", "très forte"], bad: (/** @type {number} */ x) => x >= 4, good: () => false },
  }[key];
  if (!T) return null;
  return { label: T.label, word: T.words[n - 1], tone: T.bad(n) ? "warn" : T.good(n) ? "ok" : "neutral", icon: T.icon };
}

/**
 * Phrase d'état sans répéter le mot du statut affiché juste à côté :
 * « Tout roule : 4 séances sur 5 cette semaine. » + statut « Tout roule » → « 4 séances sur 5 cette semaine. »
 * @param {string} sentence @param {string} label
 */
export function withoutLabel(sentence, label) {
  const s = String(sentence || "");
  const l = String(label || "").trim();
  if (!l || !s.toLowerCase().startsWith(`${l.toLowerCase()} : `)) return s;
  const rest = s.slice(l.length + 3).trim();
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : s;
}

/** Le texte s'adresse-t-il à l'élève (« tu », « ta séance », « t'as »…) ? @param {string} text */
export const speaksToStudent = text => /(^|[^\p{L}])(?:(?:tu|te|toi|ton|ta|tes)(?![\p{L}])|t['’](?=\p{L}))/iu.test(String(text || ""));

/**
 * Explication écrite pour l'élève, montrée au coach comme telle (sinon « tu » semble parler au coach) :
 * « Tu as raté samedi… » → « Expliqué à Thomas : « Tu as raté samedi… » ».
 * @param {string} text @param {string} first
 */
export function asSeenBy(text, first) {
  const t = String(text || "").trim();
  if (!t || !speaksToStudent(t)) return t;
  return `Expliqué à ${first || "ton élève"} : «\u00a0${t}\u00a0»`;
}

/** Minutes gagnées arrondies à 5 (c'est une estimation : pas de fausse précision). @param {number} m */
export const roundMin = m => (Number.isFinite(m) && m > 0 ? Math.max(5, Math.round(m / 5) * 5) : 0);

/** « 4 séances décalées » → { n: "4", words: "séances décalées" }. @param {string} label */
export function splitCount(label) {
  const m = /^(\d+)\s+(.*)$/.exec(String(label || ""));
  return m ? { n: m[1], words: m[2] } : { n: "", words: String(label || "") };
}

/* ---------------- Bilans ---------------- */

/**
 * Ordre du parcours des bilans : d'abord les élèves avec une carte de sécurité, puis en décrochage, puis l'ordre du
 * moteur. `firstId` (lien direct) passe devant.
 * @param {Checkin[]} pending @param {Card[]} cards @param {string|null} [firstId] @returns {string[]}
 */
export function checkinOrder(pending, cards, firstId) {
  const list = Array.isArray(pending) ? pending : [];
  const rank = (/** @type {string} */ clientId) => {
    const types = (Array.isArray(cards) ? cards : []).filter(c => c.clientId === clientId).map(c => c.type);
    return types.includes("securite") ? 0 : types.includes("decrochage") ? 1 : 2;
  };
  const ids = list.map((c, i) => ({ id: c.id, r: c.id === firstId ? -1 : rank(c.clientId), i }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(x => x.id);
  return ids;
}

/**
 * Temps gagné par le parcours : 20 min par bilan fait à la main, moins le temps passé. Arrondi à 5 min, jamais négatif.
 * @param {number} n @param {number} elapsedMs @returns {number} minutes
 */
export function savedMinutes(n, elapsedMs) {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const spent = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs / 60000 : 0;
  return Math.max(0, Math.round((n * 20 - spent) / 5) * 5);
}

/** Durée d'un parcours : « 4 min 20 s », « moins d'une minute ». @param {number} ms */
export function fmtElapsed(ms) {
  const s = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  if (s < 60) return "moins d'une minute";
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return r ? `${m} min ${String(r).padStart(2, "0")} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/** Chrono « 3:07 » ou « 1:03:07 ». @param {number} ms */
export function fmtChrono(ms) {
  const s = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
/**
 * Prochain jour de bilan parmi les élèves actifs (jour de la semaine 1–7 et nombre d'élèves ce jour-là).
 * @param {Client[]} clients @param {number} todayWd 1 = lundi
 * @returns {{day:string, inDays:number, count:number}|null}
 */
export function nextCheckinDay(clients, todayWd) {
  const act = (Array.isArray(clients) ? clients : []).filter(c => c && (!c.status || c.status === "actif"));
  if (!act.length || !Number.isInteger(todayWd)) return null;
  let best = null;
  for (const c of act) {
    const d = c.weekly && Number.isInteger(c.weekly.day) && c.weekly.day >= 1 && c.weekly.day <= 7 ? c.weekly.day : 1;
    const inDays = ((d - todayWd + 7) % 7) || 7;
    if (!best || inDays < best.inDays) best = { wd: d, inDays, count: 1 };
    else if (inDays === best.inDays) best.count++;
  }
  return best ? { day: JOURS[best.wd - 1], inDays: best.inDays, count: best.count } : null;
}

/* ---------------- Regroupements ---------------- */

/**
 * Regroupe par clé (ordre d'arrivée conservé, clés dans l'ordre de première apparition).
 * @template T @param {T[]} items @param {(x: T) => string} keyOf @returns {{key:string, items:T[]}[]}
 */
export function groupBy(items, keyOf) {
  /** @type {Map<string, T[]>} */
  const m = new Map();
  for (const x of Array.isArray(items) ? items : []) {
    const k = keyOf(x);
    const l = m.get(k);
    if (l) l.push(x); else m.set(k, [x]);
  }
  return [...m.entries()].map(([key, list]) => ({ key, items: list }));
}

/** Texte court, coupé proprement. @param {unknown} s @param {number} n */
export function cut(s, n) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, Math.max(1, n - 1)).trimEnd()}…` : t;
}

/**
 * Faits pour le copilote : 12 au plus, 200 caractères chacun, sans doublon ni vide.
 * @param {unknown[]} facts @returns {string[]}
 */
export function trimFacts(facts) {
  const out = [];
  const seen = new Set();
  for (const f of Array.isArray(facts) ? facts : []) {
    if (typeof f !== "string") continue;
    const t = cut(f, 200);
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= 12) break;
  }
  return out;
}

/** Valeur affichable (jamais « NaN », « undefined » ou « null »). @param {unknown} v @param {string} [dash] */
export const safe = (v, dash = "—") => (typeof v === "string" ? (v && v !== "undefined" && v !== "null" && v !== "NaN" ? v : dash) : typeof v === "number" && Number.isFinite(v) ? String(v) : dash);
