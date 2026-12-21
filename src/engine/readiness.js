// @ts-check
/**
 * Bilan de forme → mode de la séance du jour. Règles lisibles, raison toujours donnée, l'élève peut passer outre.
 * - malade (ou fièvre) → repos ;
 * - nuit difficile ET peu d'énergie → séance légère (marche, mobilité) ;
 * - douleur au-dessus du seuil du coach sur une zone sollicitée → séance prudente (une série de moins, plus de marge,
 *   exercices de la zone remplacés par l'alternative du coach) ;
 * - sinon → séance normale. Une douleur sous le seuil n'interdit que la hausse de charge sur la zone.
 * Le cycle ne change jamais le mode tout seul.
 */
import { zoneLabel } from "../domain/zones.js";
import { normRules, isNum, dn, kn } from "./util.js";

/** @typedef {import("../lib/types.js").Readiness} Readiness */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {'normale'|'prudente'|'legere'|'repos'} Mode */
/** @typedef {{ mode:Mode, why:string, pain?:{zone:string, score:number, note?:string}|null, painActive?:boolean, severe?:boolean }} ModeResult */

/** Formes grammaticales des zones : [à la zone, la zone, de la zone]. */
const FORMS = {
  nuque: ["à la nuque", "la nuque", "de la nuque"],
  epaule: ["à l'épaule", "l'épaule", "de l'épaule"],
  coude: ["au coude", "le coude", "du coude"],
  poignet: ["au poignet", "le poignet", "du poignet"],
  haut_dos: ["au haut du dos", "le haut du dos", "du haut du dos"],
  bas_dos: ["au bas du dos", "le bas du dos", "du bas du dos"],
  abdos: ["aux abdos", "les abdos", "des abdos"],
  hanche: ["à la hanche", "la hanche", "de la hanche"],
  ischios: ["à l'arrière de la cuisse", "l'arrière de la cuisse", "de l'arrière de la cuisse"],
  genou: ["au genou", "le genou", "du genou"],
  mollet: ["au mollet", "le mollet", "du mollet"],
  cheville: ["à la cheville", "la cheville", "de la cheville"],
  pied: ["au pied", "le pied", "du pied"],
  tete: ["à la tête", "la tête", "de la tête"],
};
/** @param {string} zone @returns {string[]} */
function forms(zone) {
  const f = /** @type {Record<string, string[]>} */ (FORMS)[zone];
  if (f) return f;
  const l = zoneLabel(zone).toLowerCase();
  return [`à la zone « ${l} »`, `la zone « ${l} »`, `de la zone « ${l} »`];
}
/** « au genou », « à l'épaule ». @param {string} zone */
export const zoneAu = zone => forms(zone)[0];
/** « le genou », « l'épaule ». @param {string} zone */
export const zoneLe = zone => forms(zone)[1];
/** « du genou », « de l'épaule ». @param {string} zone */
export const zoneDu = zone => forms(zone)[2];

/** Douleur qui arrête la séance du jour, quelle que soit la zone (signal d'arrêt, pas de remplacement d'exercice). */
export const SEVERE_PAIN = 8;

/** Texte normalisé (minuscules, sans accents, ponctuation → espace). @param {unknown} t */
const norm = t => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Signes de blessure aiguë : craquement, gonflement, déformation, blocage. */
const ACUTE = /\b(?:craqu\w*|crac|claqu\w*|gonfl\w*|enfl\w*|deboit\w*|luxa\w*|entors\w*|dechir\w*|deform\w*|hematome\w*|bloque\w*|coince\w*)\b/g;
/** La zone ne porte plus, ne bouge plus. */
const NO_USE = /\b(?:peux|pouvais|peut|pu|arrive|arrivais|arrivait) (?:plus|pas|presque plus|presque pas|meme plus|meme pas) (?:a )?(?:poser|appuyer|plier|tendre|bouger|marcher|lever|porter|tourner|serrer)\b|\bimpossible de (?:poser|appuyer|plier|tendre|bouger|marcher|lever|porter|tourner|serrer)\b/;
/** Le signe est-il nié (« ça ne gonfle pas », « sans gonflement », « pas bloqué ») ? @param {string} t @param {number} i @param {number} end */
const denied = (t, i, end) => /(?:^| )(?:pas|sans|aucun|aucune|ni|ne|n|jamais|zero)(?: \w+)?$/.test(t.slice(Math.max(0, i - 24), i).trimEnd())
  || /^ (?:pas|plus|jamais)\b/.test(t.slice(end, end + 8));

/**
 * Douleur qui doit arrêter la séance du jour : 8/10 ou plus ; ou une zone qui ne porte plus ou ne bouge plus (dès 3/10) ;
 * ou un craquement, un gonflement, un blocage, une déformation (dès 5/10). Une négation (« ça ne gonfle pas ») ne compte pas.
 * @param {unknown} score @param {unknown} [note]
 */
export function isSeverePain(score, note) {
  if (!isNum(score) || score <= 0) return false;
  if (score >= SEVERE_PAIN) return true;
  const t = norm(note);
  if (!t) return false;
  if (score >= 3 && NO_USE.test(t)) return true;
  if (score < 5) return false;
  ACUTE.lastIndex = 0;
  /** @type {RegExpExecArray|null} */
  let m;
  while ((m = ACUTE.exec(t)) !== null) if (!denied(t, m.index, m.index + m[0].length)) return true;
  return false;
}

/**
 * Ce qu'il faut faire après une douleur forte (fixe, jamais généré).
 * @param {string} zone @param {number} score
 */
export const severePainWhy = (zone, score) => `Douleur forte ${zoneAu(zone)} (${score}/10) : pas de séance aujourd'hui. ${SEVERE_PAIN_DO}`;

/** La conduite après une douleur forte, en une phrase (fixe, jamais générée). */
export const SEVERE_PAIN_DO = "Mets la zone au repos, avec du froid. Si ça gonfle, si ça bloque, si ça a craqué ou si tu ne peux plus t'appuyer dessus : fais-toi examiner aujourd'hui.";

/** Les gestes après une douleur forte, pour les écrans (fixes). */
export const SEVERE_PAIN_STEPS = Object.freeze([
  "Arrête l'effort et mets la zone au repos.",
  "Du froid (glace dans un linge), 15 à 20 minutes, et surélève la zone si tu peux.",
  "Ça gonfle, ça bloque, ça a craqué, ou tu ne peux plus t'appuyer dessus : fais-toi examiner aujourd'hui (médecin ou urgences).",
  "Douleur insupportable ou membre déformé : appelle le 15.",
]);

/** Ce qui doit alerter après une douleur (fixe), et la conduite à tenir sinon. */
export const PAIN_WATCH = "Arrête et fais-toi examiner si la douleur augmente, si ça gonfle, si ça bloque ou si tu ne peux plus t'appuyer dessus. Sinon : ménage la zone, et on refait le point demain.";

/**
 * Douleur valide d'un bilan de forme, avec la note de l'élève s'il en a laissé une.
 * @param {Readiness|null|undefined} r @returns {{zone:string, score:number, note?:string}|null}
 */
export function painOf(r) {
  const p = /** @type {any} */ (r && r.pain);
  if (!p || typeof p.zone !== "string" || !p.zone || !isNum(p.score)) return null;
  /** @type {{zone:string, score:number, note?:string}} */
  const out = { zone: p.zone, score: Math.max(0, Math.min(10, Math.round(p.score))) };
  if (typeof p.note === "string" && p.note.trim()) out.note = p.note.trim();
  return out;
}

/**
 * Toutes les douleurs notées ce jour-là, une par zone, la plus forte d'abord : `pains` (présent dès qu'il y en a deux),
 * sinon `pain`, sinon aucune. Les notes à 0 et les entrées abîmées sont retirées.
 * @param {Readiness|null|undefined} r @returns {{zone:string, score:number, note?:string}[]}
 */
export function painListOf(r) {
  const many = /** @type {any} */ (r && /** @type {any} */ (r).pains);
  if (!Array.isArray(many) || !many.length) { const p = painOf(r); return p && p.score > 0 ? [p] : []; }
  /** @type {Map<string, {zone:string, score:number, note?:string}>} */
  const by = new Map();
  for (const p of many.map(x => painOf(/** @type {any} */ ({ pain: x })))) if (p && p.score > 0 && !(by.has(p.zone) && /** @type {{score:number}} */ (by.get(p.zone)).score >= p.score)) by.set(p.zone, p);
  return [...by.values()].sort((a, b) => b.score - a.score);
}

/** Forme moyenne (nuit difficile ou peu d'énergie) : en mots simples, sans « avant l'échec » (EN-10). */
export const AVERAGE_FORM = "Forme moyenne : séance normale. Arrête chaque série quand tu pourrais encore en faire 2 ou 3 : ça doit rester faisable.";

/**
 * Séance prudente pour une douleur, en disant ce qui est vraiment fait (EN-04). `kept` : une séance courte (express,
 * version découverte) garde ses séries, déjà 2 au plus : leur nombre s'il est le même pour chaque exercice, sinon 0 ;
 * absent : une séance complète, une série de moins.
 * @param {string} zone @param {number} score @param {number} [kept]
 */
export function prudentWhy(zone, score, kept) {
  const head = `Douleur ${zoneAu(zone)} (${score}/10) : séance prudente.`;
  if (kept === undefined) return `${head} Une série de moins, et les exercices qui sollicitent ${zoneLe(zone)} sont remplacés.`;
  const sets = kept > 1 ? `${kept} séries par exercice` : kept === 1 ? "une série par exercice" : "tes séries";
  return `${head} On garde ${sets}, sans ajouter de poids, et les exercices qui sollicitent ${zoneLe(zone)} sont remplacés.`;
}

/** Raison de la séance légère du lendemain d'un jour malade, quand l'élève va « un peu » mieux (EQ-31). */
export const AFTER_SICK_SOFT = "Tu te remets d'un jour malade : séance légère aujourd'hui (marche, mobilité), pour reprendre en douceur.";

/**
 * Mode de séance du jour.
 * @param {Readiness|null|undefined} readiness
 * @param {CoachRules|null|undefined} rules
 * @param {{ sick?:boolean, zones?:string[] }} [opts]  zones : zones sollicitées par la séance prévue (si connues)
 * @returns {ModeResult}
 */
export function readinessMode(readiness, rules, opts = {}) {
  const R = normRules(rules);
  const pain = painOf(readiness);
  if (opts.sick) return { mode: "repos", why: "Tu es malade : repos aujourd'hui. La séance t'attendra.", pain };
  if (pain && isSeverePain(pain.score, pain.note)) return { mode: "repos", why: severePainWhy(pain.zone, pain.score), pain, painActive: true, severe: true };
  // Lendemain d'un jour malade, « un peu » mieux : séance légère, même avec une bonne nuit (EQ-31).
  if (readiness && readiness.afterSick === "unpeu") return { mode: "legere", why: AFTER_SICK_SOFT, pain, painActive: !!pain && pain.score > 0 };
  const sleep = readiness && readiness.sleep, energy = readiness && readiness.energy;
  const solicited = !!pain && (!Array.isArray(opts.zones) || opts.zones.includes(pain.zone));
  if (sleep === 1 && energy === 1) {
    return { mode: "legere", why: "Nuit difficile et peu d'énergie : séance légère aujourd'hui (marche, mobilité). Tu peux faire la séance normale quand même.", pain, painActive: !!pain && pain.score > 0 };
  }
  if (pain && pain.score >= R.painThreshold && solicited) return { mode: "prudente", why: prudentWhy(pain.zone, pain.score), pain, painActive: true };
  if (pain && pain.score > 0) {
    return {
      mode: "normale",
      why: solicited
        ? `Gêne légère ${zoneAu(pain.zone)} (${pain.score}/10) : séance normale, sans hausse de charge sur les exercices ${zoneDu(pain.zone)}.`
        : `Douleur ${zoneAu(pain.zone)} (${pain.score}/10), zone peu sollicitée aujourd'hui : séance normale, à l'écoute de tes sensations.`,
      pain, painActive: true,
    };
  }
  if (!readiness) return { mode: "normale", why: "Séance normale. Remplis ta forme du jour (20 s) pour l'adapter à ta journée.", pain: null };
  if (sleep === 1 || energy === 1) return { mode: "normale", why: AVERAGE_FORM, pain: null };
  return { mode: "normale", why: formWhy(sleep, energy), pain: null };
}

/** Mots de la forme du jour, ceux des boutons (« Moyen » = « sommeil moyen »). */
const SLEEP_SAID = { 1: "mal dormi", 2: "sommeil moyen", 3: "bien dormi" };
const ENERGY_SAID = { 1: "énergie basse", 2: "énergie moyenne", 3: "énergie haute" };
/**
 * Forme sans nuit difficile ni énergie basse, dite avec les mots de l'élève (NE-10 : « Moyen » et « Moyenne » ne
 * deviennent jamais « Bonne forme ») : « Bonne forme » seulement pour bien dormi et énergie haute.
 * @param {number|undefined} sleep @param {number|undefined} energy
 */
export function formWhy(sleep, energy) {
  if (sleep === 3 && energy === 3) return "Bonne forme : séance normale.";
  const said = [SLEEP_SAID[/** @type {1|2|3} */ (sleep)], ENERGY_SAID[/** @type {1|2|3} */ (energy)]].filter(Boolean).join(", ");
  return said ? `${said[0].toUpperCase()}${said.slice(1)} : séance normale.` : "Séance normale.";
}

/* ================= Depuis quand ? (C07) ================= */

/**
 * Une douleur est finie, et la suivante est une nouvelle douleur, après :
 * - `PAIN_GAP` jours pleins sans être notée (quelqu'un qui remplit sa forme une fois par semaine garde la même douleur) ;
 * - ou `PAIN_CLEARS` réponses « aucune douleur » de suite. Une bonne journée au milieu ne remet pas le compte à zéro : elle
 *   va et vient, c'est la même. Un jour où une autre zone est notée ne dit rien de celle-ci.
 */
export const PAIN_GAP = 7, PAIN_CLEARS = 3;
/** Au-delà de ce nombre de jours, une douleur « dure » : en parler à un professionnel de santé. */
export const PAIN_LONG = 7;

/**
 * Une douleur en cours. `days` : sa durée en jours, aujourd'hui compris (« depuis 42 jours »), le même nombre partout ;
 * `last` : dernier jour où elle est notée, à `score` ; `max` : au plus fort depuis le début.
 * @typedef {{ zone:string, since:string, last:string, days:number, score:number, max:number }} PainEpisode
 */

/** Le jour dit-il « aucune douleur » ? @param {Readiness|null|undefined} r */
export const painFree = r => painAnswered(r) && !painListOf(r).length;

/**
 * Une douleur d'une zone, en cours aujourd'hui, ou null (jamais notée, finie, ou plus notée depuis trois jours alors que
 * l'élève a répondu « aucune douleur » entre-temps ; sans aucune réponse depuis, elle reste en cours `PAIN_GAP` jours).
 * `min` : ne compter que les douleurs à partir de cette note, et les douleurs fortes (forme pas partagée avec le coach :
 * il ne sait que celles-là, ni les jours sans douleur).
 * @param {Record<string, import("../lib/types.js").Day>|undefined} days @param {string} today @param {string} zone
 * @param {number} [min] @returns {PainEpisode|null}
 */
export function painEpisode(days, today, zone, min = 0) {
  const D = days || {}, t = dn(today);
  /** @param {number} d */
  const at = d => D[kn(d)] && D[kn(d)].readiness;
  /** @param {number} d */
  const noted = d => painListOf(at(d)).find(p => p.zone === zone && (p.score >= min || isSeverePain(p.score, p.note))) || null;
  /** @param {number} d */
  const free = d => min === 0 && painFree(at(d));
  let last = t, clears = 0;
  while (!noted(last)) {
    if (free(last)) clears++;
    if (--last < t - PAIN_GAP || clears >= PAIN_CLEARS) return null;
  }
  if (clears && t - last > 2) return null;
  let first = last, max = 0;
  clears = 0;
  for (let d = last; first - d <= PAIN_GAP && clears < PAIN_CLEARS; d--) {
    const p = noted(d);
    if (p) { first = d; clears = 0; max = Math.max(max, p.score); } else if (free(d)) clears++;
  }
  return { zone, since: kn(first), last: kn(last), days: t - first + 1, score: /** @type {{score:number}} */ (noted(last)).score, max };
}

/**
 * Toutes les douleurs en cours (une par zone), la dernière notée d'abord.
 * @param {Record<string, import("../lib/types.js").Day>|undefined} days @param {string} today @param {number} [min]
 * @returns {PainEpisode[]}
 */
export function painsNow(days, today, min = 0) {
  const D = days || {}, t = dn(today);
  /** @type {Set<string>} */
  const zones = new Set();
  for (let d = t; d >= t - PAIN_GAP; d--) {
    const r = /** @type {any} */ (D[kn(d)] && D[kn(d)].readiness);
    if (r && (r.pain || r.pains)) for (const p of painListOf(r)) zones.add(p.zone);
  }
  if (!zones.size) return [];
  return [...zones].map(z => painEpisode(D, today, z, min)).filter(e => !!e);
}

/**
 * Douleur qui dure : notée sur plus de `PAIN_LONG` jours, et toujours en cours (la plus longue s'il y en a deux).
 * @param {Record<string, import("../lib/types.js").Day>} days @param {string} today @param {number} [min]
 * @returns {PainEpisode|null}
 */
export function longPain(days, today, min = 0) {
  return painsNow(days, today, min).filter(isLongPain).sort((a, b) => b.days - a.days)[0] || null;
}
/** Plus de `PAIN_LONG` jours entre la première et la dernière note ? @param {PainEpisode} e */
export const isLongPain = e => dn(e.last) - dn(e.since) >= PAIN_LONG;

/* ================= Suivis des jours d'après (EQ-08, EQ-31) ================= */

/** Une douleur se suit les jours d'après à partir de 4/10 (ou du seuil du coach, s'il est plus bas). */
export const PAIN_FOLLOW = 4;
/** Combien de jours en arrière on cherche une douleur ou un jour malade à suivre. */
const FOLLOW_DAYS = 7;

/** Ce qu'on dit quand une douleur augmente d'un jour à l'autre (fixe, jamais généré). */
export const PAIN_WORSE = "Elle augmente : fais-toi examiner par un professionnel de santé avant de forcer dessus. En attendant, ménage la zone.";

/**
 * La forme du jour dit-elle quelque chose de la douleur ? Oui pour une forme complète (la question y est posée), une
 * douleur notée (« J'ai mal », suivi, dictée) ou « aucune ». Une réponse à « Tu vas mieux ? » seule n'en dit rien ; une
 * nuit notée après coup (`late`, engine/hier.js) non plus : elle ne clôt jamais le suivi d'une douleur.
 * @param {Readiness|null|undefined} r
 */
export function painAnswered(r) {
  return !!r && ((isNum(r.sleep) && !r.late) || r.pain !== undefined);
}

/**
 * Douleur à suivre (EQ-08) : la dernière forme des 7 jours d'avant qui parle de douleur en notait une de 4/10 ou plus
 * (ou au seuil du coach, s'il est plus bas), ou une douleur forte (signe de blessure dans la note, voir `isSeverePain` :
 * `severe`). Aujourd'hui ne compte pas : la vue regarde à part si l'élève y a déjà répondu (`painAnswered`).
 * @param {Record<string, import("../lib/types.js").Day>} days @param {string} today @param {CoachRules|null|undefined} [rules]
 * @returns {{zone:string, score:number, date:string, note?:string, severe:boolean}|null}
 */
export function painToFollow(days, today, rules) {
  const D = days || {};
  const min = Math.min(PAIN_FOLLOW, normRules(rules).painThreshold);
  const t = dn(today);
  for (let d = t - 1; d >= t - FOLLOW_DAYS; d--) {
    const r = D[kn(d)] && D[kn(d)].readiness;
    if (!painAnswered(r)) continue;
    const p = painOf(r);
    const severe = !!p && isSeverePain(p.score, p.note);
    if (!p || (p.score < min && !severe)) return null;
    return { zone: p.zone, score: p.score, date: kn(d), ...(p.note ? { note: p.note } : {}), severe };
  }
  return null;
}

/**
 * « Tu vas mieux ? » (EQ-31) : parmi les 7 jours d'avant, le dernier qui dit comment allait l'élève (malade, forme,
 * séance) était un jour malade, ou un jour où elle allait seulement « un peu » mieux. Null sinon, et null si aujourd'hui
 * a déjà sa réponse : malade, réponse donnée, forme complète, séance commencée ou faite.
 * @param {Record<string, import("../lib/types.js").Day>} days @param {string} today
 * @returns {{date:string, still:boolean}|null}  date : ce jour-là ; still : elle allait déjà « un peu » mieux
 */
export function recoveryToFollow(days, today) {
  const D = days || {};
  const cur = D[today];
  if (cur && (cur.sick || said(cur))) return null;
  const t = dn(today);
  for (let d = t - 1; d >= t - FOLLOW_DAYS; d--) {
    const day = D[kn(d)];
    if (!day) continue;
    if (day.sick) return { date: kn(d), still: false };
    if (day.readiness && day.readiness.afterSick === "unpeu") return { date: kn(d), still: true };
    if (said(day)) return null;
  }
  return null;
}

/**
 * Le jour dit-il comment allait l'élève ? Réponse à « Tu vas mieux ? », forme complète, ou séance commencée.
 * @param {import("../lib/types.js").Day} day
 */
function said(day) {
  const r = day.readiness;
  if (r && (r.afterSick || isNum(r.sleep))) return true;
  return Array.isArray(day.sessions) && day.sessions.some(l => l && l.by !== "coach");
}
