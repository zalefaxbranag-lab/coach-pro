// @ts-check
/* Logique pure du quotidien du coach (sans DOM ni Preact) : métadonnées des cartes, temps estimé, gestes rangés,
   recherche, libellés, regroupements. Testée par node (tests/views/coach-d1.test.js, tests/views/aujourdhui.test.js). */

import { fmtDuration, fmtDM, fmtShort, addDays, dayKey, diffDays, tsAt, fmtTime } from "../../lib/dates.js";
import { num, joinFr, kg as fmtKg } from "../../lib/format.js";
import { deNom, queNom } from "../../lib/elision.js";
import { replyHours, replyDeadline, sameDayReply as sameDay, clientOf, dueOf, todayOf, queue, unansweredOf, BILAN_REVIEW_MINUTES, bilansReviewMinutes, validateCheckin, resolveCard, sendMessage, decisionTitle, speaksToStudent, bilanFirst } from "../../engine/index.js";
import { GOALS } from "../../domain/program.js";

/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Checkin} Checkin */
/** @typedef {import("../../lib/types.js").Decision} Decision */
/** @typedef {import("../../lib/types.js").CheckinMetrics} CheckinMetrics */

/** Plusieurs élèves : « élèves », « clients », « athlètes » (même règle que la coquille, sans import circulaire). @param {string|undefined} word */
export const wordPlural = word => `${word || "élève"}s`;

/**
 * Type de carte → libellé, icône, ton, temps estimé (secondes).
 * @type {Record<Card["type"], {label:string, icon:string, tone:'danger'|'warn'|'ok'|'info'|'accent'|'neutral', sec:number}>}
 */
export const CARD_META = {
  securite: { label: "Sécurité", icon: "shield-alert", tone: "danger", sec: 120 },
  question: { label: "Question", icon: "message-circle", tone: "info", sec: 60 },
  // Un bilan : le barème du moteur (`E.BILAN_REVIEW_MINUTES`), le même que le bandeau et la carte des bilans (CR-08).
  bilan: { label: "Bilan", icon: "clipboard-list", tone: "accent", sec: Math.round(BILAN_REVIEW_MINUTES * 60) },
  decrochage: { label: "Décrochage", icon: "clock", tone: "warn", sec: 60 },
  decision: { label: "Décision", icon: "sliders-horizontal", tone: "accent", sec: 30 },
  bravo: { label: "Bravo", icon: "trophy", tone: "ok", sec: 15 },
  activite: { label: "Suivi", icon: "calendar-check", tone: "neutral", sec: 30 },
};

/** Métadonnées d'un type (repli prudent pour un type inconnu). @param {string} type */
export const metaOf = type => /** @type {any} */ (CARD_META)[type] || { label: "À voir", icon: "circle-dot", tone: "neutral", sec: 30 };
/** Paiement en retard : sa propre étiquette (€, orange). */
export const PAYMENT_META = { label: "Paiement", icon: "euro", tone: "warn", sec: 30 };
/** Reprise prévue d'un suivi en pause. */
export const RESUME_META = { label: "Reprise", icon: "circle-play", tone: "info", sec: 15 };
/** Séance en présentiel que personne n'a notée (une, ou plusieurs dans une carte). */
export const UNNOTED_META = { label: "À noter", icon: "calendar-x", tone: "neutral", sec: 30 };
/** Métadonnées d'une carte : celles de son type, sauf un paiement en retard (« Paiement »), une reprise prévue (« Reprise ») et une séance pas notée (« À noter »). @param {Card|null|undefined} card */
export const cardMeta = card => {
  const kind = card && card.type === "activite" && card.ref ? /** @type {any} */ (card.ref).kind : "";
  return kind === "paiement" ? PAYMENT_META : kind === "reprise" ? RESUME_META : kind === "absence" || kind === "absences" ? UNNOTED_META : metaOf(card ? card.type : "");
};

/** Nombre de bilans d'une carte bilan (regroupée ou non). @param {Card} card */
export const bilansIn = card => (card && card.ref && Array.isArray(card.ref.checkinIds) ? card.ref.checkinIds.length : 1);

/** Séances d'une carte « séances en présentiel pas notées » ; [] pour toute autre carte. @param {Card|null|undefined} card @returns {{ id: string, clientId: string, date: string }[]} */
export const sessionsIn = card => (card && card.ref && card.ref.kind === "absences" && Array.isArray(card.ref.items) ? card.ref.items : []);

/**
 * Sujets d'une carte (CR-06) : chaque bilan est un sujet, partout (titre et badge d'« Aujourd'hui », lignes de
 * la liste des élèves). La carte « 5 bilans à valider » compte donc 5 ; pour un élève (`clientId`), ses bilans à lui.
 * Pareil pour les séances en présentiel pas notées : le compte ne change pas quand on les déplie. Toute autre carte : 1.
 * @param {Card|null|undefined} card @param {string} [clientId]
 */
export function cardSubjects(card, clientId) {
  if (!card) return 0;
  const held = sessionsIn(card);
  if (held.length) return clientId ? held.filter(x => x.clientId === clientId).length : held.length;
  if (card.type !== "bilan") return 1;
  if (!clientId) return bilansIn(card);
  const ids = card.ref && Array.isArray(card.ref.clientIds) ? card.ref.clientIds : null;
  return ids ? ids.filter((/** @type {unknown} */ x) => x === clientId).length : card.clientId === clientId ? 1 : 0;
}

/** Temps estimé d'une carte, en secondes. @param {Card} card */
export function cardSeconds(card) {
  const m = cardMeta(card);
  return card && card.type === "bilan" ? m.sec * bilansIn(card) : m.sec;
}

/**
 * Sujets et temps de la file : chaque bilan est un sujet (CR-06), qu'il soit dans une carte regroupée ou dans le
 * ligne des bilans (`pending` : bilans à valider). Le badge « Aujourd'hui » et les lignes de la liste des élèves
 * comptent pareil (`cardSubjects`) : valider un bilan fait toujours baisser le compte d'un, jamais remonter (CR-08).
 * @param {Card[]} cards @param {number} pending
 * @returns {{subjects:number, seconds:number}}
 */
export function effortOf(cards, pending) {
  const list = Array.isArray(cards) ? cards.filter(Boolean) : [];
  const n = Number.isFinite(pending) && pending > 0 ? pending : 0;
  const others = list.filter(c => c.type !== "bilan");
  const inCards = list.reduce((s, c) => s + (c.type === "bilan" ? cardSubjects(c) : 0), 0);
  const bilans = Math.max(n, inCards);
  const seconds = others.reduce((s, c) => s + cardSeconds(c), 0) + bilans * CARD_META.bilan.sec;
  return { subjects: others.reduce((s, c) => s + cardSubjects(c), 0) + bilans, seconds };
}

/** « environ 12 min » (arrondi à la minute supérieure, 1 min au moins). @param {number} sec */
export function aboutMinutes(sec) {
  const m = Math.max(1, Math.ceil((Number.isFinite(sec) ? sec : 0) / 60));
  if (m < 60) return `environ ${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return `environ ${h} h${r ? ` ${String(r).padStart(2, "0")}` : ""}`;
}

/** La phrase sous « Bonjour Léa » : « 13 choses à voir, environ 14 min. » ou « Tout est à jour. ». @param {number} subjects @param {number} seconds */
export function effortLabel(subjects, seconds) {
  if (!Number.isFinite(subjects) || subjects <= 0) return "Tout est à jour.";
  return `${subjects} ${subjects > 1 ? "choses" : "chose"} à voir, ${aboutMinutes(seconds)}.`;
}

/**
 * Ordre de la file : la sécurité et les questions d'abord, puis la ligne des bilans, puis le reste (ordre du moteur
 * conservé dans chaque partie). Quand le parcours des bilans est proposé (`hero`), les cartes de bilan disparaissent.
 * @param {Card[]} cards @param {boolean} hero @returns {{ top: Card[], rest: Card[] }}
 */
export function splitQueue(cards, hero) {
  const list = (Array.isArray(cards) ? cards : []).filter(c => c && !(hero && c.type === "bilan"));
  const urgent = (/** @type {Card} */ c) => c.type === "securite" || c.type === "question";
  return { top: list.filter(urgent), rest: list.filter(c => !urgent(c)) };
}

/** Temps d'un parcours de bilans, barème du moteur (1,5 min chacun), arrondi à la minute : « ≈ 8 min » pour 5. @param {number} n */
export const bilansMinutes = n => bilansReviewMinutes(n);

/**
 * Ce que l'app a fait gagner : « environ 4 h gagnées cette semaine », sinon le nombre d'ajustements, sinon rien.
 * @param {number} minutes déjà arrondies @param {number} count
 */
export function savedLine(minutes, count) {
  if (Number.isFinite(minutes) && minutes > 0) return `environ ${fmtDuration(minutes)} gagnées cette semaine`;
  if (Number.isFinite(count) && count > 0) return `${count} ${count > 1 ? "ajustements faits" : "ajustement fait"} pour toi cette semaine`;
  return "";
}

/**
 * La ligne discrète « Déjà fait », en bas d'« Aujourd'hui » : « 4 choses vues aujourd'hui, 2 à suivre », sinon le temps
 * gagné ; "" quand il n'y a rien à dire. Deux nombres au plus.
 * @param {number} seen vues ou reportées aujourd'hui @param {number} follow à suivre @param {string} saved `savedLine`
 */
export function doneLine(seen, follow, saved) {
  const a = seen > 0 ? `${seen} ${seen > 1 ? "choses vues" : "chose vue"} aujourd'hui` : "", b = follow > 0 ? `${follow} à suivre` : "";
  const said = [a, b].filter(Boolean).join(", ");
  return said || (saved ? saved[0].toUpperCase() + saved.slice(1) : "");
}

/* ---------------- Actions des cartes ---------------- */

/** Cartes où le plus simple est d'appeler : une alerte de santé, un élève qui décroche. @param {{ type: string }} card */
export const toCall = card => card.type === "securite" || card.type === "decrochage";
/** Le second geste utile, en bouton discret, selon le premier. @type {Record<string, string[]>} */
const SECOND = { approuver: ["refuser"], paye: ["relancer"], renouveler: ["relancer"], nouveau_cycle: ["prolonger"], noter: ["pas_la"], pas_la: ["une_par_une"], une_par_une: ["pas_la"], repondre: ["remplacer"], vu: ["repondre"] };

/**
 * Les gestes d'une carte, rangés (docs/SIMPLE.md) : `main`, le seul bouton plein ; `second`, un autre geste utile, discret
 * (« Appeler » pour une alerte ou un élève qui décroche, quand son numéro est noté ; mais une douleur en pleine séance
 * change d'abord l'exercice) ; `rest`, dans « ⋯ » avec `call` (l'appel qui n'est pas déjà un bouton) et `later` (« plus tard »).
 * « Ouvrir la fiche » n'y est pas : toucher le nom l'ouvre ; « Voir les réponses » d'un questionnaire, si.
 * @param {Card} card @param {boolean} [phone] son numéro est noté
 * @returns {{ main: Card["actions"][number]|null, second: Card["actions"][number]|"appeler"|null, rest: Card["actions"], call: boolean, later: boolean }}
 */
export function gesturesOf(card, phone = false) {
  const acts = Array.isArray(card && card.actions) ? card.actions : [];
  const sante = !!card && card.type === "securite" && !!card.ref && card.ref.kind === "sante"; // réponses santé : écrire, ou « Vu avec Nadia » (RC1-16)
  const kept = acts.filter(a => a.id !== "plus_tard" && (a.id !== "ouvrir" || a.primary || sante));
  const main = kept.find(a => a.primary) || kept[0] || null;
  const swap = kept.find(a => a.id === "remplacer") || null;
  const second = swap || (phone && toCall(card) ? "appeler" : kept.find(a => a !== main && !!main && ((SECOND[main.id] || []).includes(a.id) || (sante && a.id === "vu"))) || null);
  return { main, second, rest: kept.filter(a => a !== main && a !== second), call: phone && second !== "appeler", later: acts.some(a => a.id === "plus_tard") };
}

/**
 * Le mot d'un bouton : il dit à qui (« Répondre à Inès », « Relancer Thomas »), jamais « Vu » tout seul.
 * @param {Card} card @param {{ id: string, label: string }} a @param {string} first
 */
export function gestureLabel(card, a, first) {
  if (a.id === "repondre") return `${card.type === "question" ? "Répondre" : "Écrire"} à ${first}`;
  if (a.id === "relancer") return card.type === "activite" ? "Relancer" : `Relancer ${first}`;
  if (a.id === "feliciter") return `Féliciter ${first}`;
  if (a.id === "vu" && a.label === "Vu") return "C'est vu";
  return a.label;
}

/* ---------------- Une carte, en une phrase ---------------- */

/** @param {string} s */
const upFirst = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
/**
 * Le titre d'une carte sans le nom, écrit juste au-dessus : « Thomas n'a rien noté depuis 3 jours » → « N'a rien noté depuis
 * 3 jours », « Sophie : 90 € en retard » → « 90 € en retard », « Forfait de Sophie : 2 séances restantes » → « Forfait : 2
 * séances restantes ». Le nom n'y est pas : la phrase reste telle quelle.
 * @param {unknown} title @param {unknown} first
 */
export function nameless(title, first) {
  const t = String(title || "").trim(), f = String(first || "").trim();
  if (!f) return t;
  if (t.startsWith(`${f} : `)) return upFirst(t.slice(f.length + 3));
  if (t.startsWith(`${f} `)) return upFirst(t.slice(f.length + 1));
  for (const x of [` ${deNom(f)}`, ` pour ${f}`]) {
    const i = t.indexOf(x), after = i > 0 ? t.slice(i + x.length) : "x";
    if (i > 0 && !/^[\p{L}\p{N}'’-]/u.test(after)) return upFirst((t.slice(0, i) + after).trim());
  }
  return t;
}

/**
 * Le début d'une explication, en phrases entières, et s'il en reste : le détail d'une carte tient sur deux lignes, la suite est
 * derrière « voir plus ». La première phrase est toujours là, même longue. @param {unknown} text @param {number} [max]
 * @returns {{ short: string, more: boolean }}
 */
export function firstWords(text, max = 110) {
  const t = String(text || "").trim();
  if (t.length <= max) return { short: t, more: false };
  let short = "";
  for (const s of t.split(/(?<=[.!?…»])\s+(?=[A-ZÀ-Ý«−])/u)) {
    if (short && short.length + s.length + 1 > max) break;
    short = short ? `${short} ${s}` : s;
  }
  return { short, more: short.length < t.length };
}

/**
 * Les mots de la personne dans une alerte (« Julie précise : « en montant les escaliers ». ») : ils se lisent d'abord, sans rien
 * ouvrir ; le reste de l'explication suit. @param {string} why @param {string} first @returns {{ told: string, rest: string }}
 */
export function toldIn(why, first) {
  const t = String(why || ""), flat = t.replace(/[\u00a0\u202f]/g, " "), key = `${first} précise : `;
  const i = flat.indexOf(`${key}« `);
  if (i < 0) return { told: "", rest: t };
  // Une citation dans sa phrase (« il m'a dit « repose-toi » ») : on ferme le bon guillemet.
  let end = flat.indexOf("»", i), depth = 0;
  for (let k = i + key.length; k < flat.length; k++) if (flat[k] === "«") depth++; else if (flat[k] === "»" && --depth === 0) { end = k; break; }
  if (end < 0) return { told: "", rest: t };
  return { told: t.slice(i + key.length, end + 1), rest: `${t.slice(0, i)}${t.slice(end + 1).replace(/^\.?\s*/, "")}`.trim() };
}

/** L'action demande-t-elle une rédaction (feuille « Répondre ») ? @param {string} actionId */
export const isWriting = actionId => actionId === "repondre" || actionId === "relancer" || actionId === "feliciter";

/** Intention du brouillon pour une action. @param {string} actionId @returns {'repondre'|'relancer'|'feliciter'} */
export const intentOf = actionId => (actionId === "relancer" ? "relancer" : actionId === "feliciter" ? "feliciter" : "repondre");

/**
 * Toast après une action (texte court). Pour une décision approuvée, le toast dit l'effet (`decs` : décisions de la
 * carte, lues AVANT l'action).
 * @param {Card} card @param {string} actionId @param {string} first @param {Decision[]} [decs]
 */
export function actionToast(card, actionId, first, decs) {
  switch (actionId) {
    case "repondre": return endDot(`Réponse envoyée à ${first}`);
    case "relancer": return endDot(card.type === "activite" ? `Rappel envoyé à ${first}` : `Relance envoyée à ${first}`);
    case "feliciter": return endDot(`Bravo envoyé à ${first}`);
    case "vu": return card.type === "question" ? "Noté : pas besoin de réponse." : endDot(card.type === "securite" ? `Noté : vu avec ${first}` : `Noté pour ${first}`);
    case "pas_la": { const n = sessionsIn(card).length;
      // Commencée par l'élève et pas terminée (V5C-05) : elle a eu lieu, sans le coach.
      if (n < 2 && card.ref && card.ref.left) return `Noté : c'était sans toi. Rien n'est compté, et ce ${queNom(first)} a noté reste dans son app.`;
      if (sessionsIn(card).some(x => /** @type {any} */ (x).left)) return `Noté : ${n} séances sans toi, rien n'est compté.`;
      return n > 1 ? `Noté : ${n} séances n'ont pas eu lieu, rien n'est décompté.` : endDot(`Noté : pas de séance ce jour-là, rien n'est décompté pour ${first}`); }
    case "approuver": return approvedToast(Array.isArray(decs) ? decs : [], first, !!(card.ref && Array.isArray(card.ref.decisionIds)));
    case "refuser": return endDot(card.ref && Array.isArray(card.ref.decisionIds) ? `Hausses refusées : rien ne change pour ${first}` : `Refusé : rien ne change pour ${first}`);
    case "paye": return "Paiement marqué payé, encaissé aujourd'hui.";
    case "renouveler": return `Forfait ${deNom(first)} renouvelé.`;
    case "plus_tard": return "Reporté à demain.";
    case "remplacer": return "Exercice changé.";
    case "prolonger": return `Programme ${deNom(first)} prolongé de 4 semaines.`;
    case "reprendre": return `Suivi ${deNom(first)} repris : son programme et les rappels repartent.`;
    case "decompter": {
      const act = (Array.isArray(card.actions) ? card.actions : []).find(x => x && x.id === "decompter");
      if (act && /^compter/i.test(act.label)) return `Séance ${deNom(first)} comptée : elle était déjà payée, rien de plus n'est demandé.`;
      return act && /^factur/i.test(act.label) ? `Séance ${deNom(first)} facturée : le paiement est dans ses infos.` : endDot(`Séance décomptée du forfait ${deNom(first)}`);
    }
    default: return "C'est fait.";
  }
}

/** Un seul point final : « … pour Julie M. » n'en prend pas un deuxième. @param {string} s */
export const endDot = s => (/[.!?…]$/.test(s) ? s : `${s}.`);

/** Ce qu'a été le geste d'une carte vue aujourd'hui, avant son heure (« Déjà vus aujourd'hui »). @type {Record<string, string>} */
const DID = { relancer: "relance envoyée", rappel: "rappel envoyé", repondre: "message envoyé", vu: "vu" };
/**
 * « Déjà vus aujourd'hui » : ce qui a été fait de la carte et à quelle heure (« relance envoyée à 9 h 12 », « pas eu lieu,
 * noté à 9 h 12 »), ou quand elle revient (« revient à 14 h 00 »).
 * @param {Card} card @param {import("../../lib/types.js").CardState|undefined} state @param {string} tz @param {number} now @param {boolean|string} [held] séance dite « pas eu lieu », ou ce que le coach en a dit
 */
export function seenWords(card, state, tz, now, held = false) {
  const s = state || {};
  if (typeof s.snoozedUntil === "number" && s.snoozedUntil > now) {
    const day = dayKey(s.snoozedUntil, tz);
    return `revient ${day === dayKey(now, tz) ? "" : `le ${fmtDM(day)} `}à ${fmtTime(s.snoozedUntil, tz)}`;
  }
  if (typeof s.done !== "number") return "";
  const at = `à ${fmtTime(s.done, tz)}`;
  if (held) return `${typeof held === "string" ? held : "pas eu lieu"}, noté ${at}`;
  const how = Array.isArray(s.log) && s.log.length ? s.log[s.log.length - 1].how : "vu";
  return `${how === "relancer" && card.type === "activite" ? DID.rappel : DID[how] || DID.vu} ${at}`;
}

/** « Squat barre : 60 kg → 62,5 kg » → « squat barre 60 kg → 62,5 kg ». @param {string} title */
const flatTitle = title => {
  const t = String(title || "").replace(/\s:\s/, " ").trim();
  return /^[A-ZÀ-Ý][a-zà-ÿ]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
};

/**
 * Ce que change une décision approuvée, en une phrase : « Antoine passe à 2 470 kcal par jour. Message envoyé dans
 * son fil. », « Une série de plus pour Julie : squat goblet et presse à cuisses, dès sa prochaine séance. »
 * @param {Decision[]} decs @param {string} first @param {boolean} [group] carte de plusieurs hausses
 */
export function approvedToast(decs, first, group = false) {
  const list = (Array.isArray(decs) ? decs : []).filter(Boolean);
  if (group || list.length > 1) {
    const n = list.length;
    return n > 1 ? `${n} hausses validées pour ${first}, dès ses prochaines séances.` : `Hausses validées pour ${first}, dès ses prochaines séances.`;
  }
  const d = list[0];
  if (!d) return endDot(`Approuvé pour ${first}`);
  const data = /** @type {any} */ (d.data || {});
  const isN = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
  if (d.kind === "calories" && isN(data.to)) {
    const to = Math.max(isN(data.floorKcal) ? data.floorKcal : 0, Math.round(data.to));
    return `${first} passe à ${num(to, 0)} kcal par jour. Un message s'ajoute à vos échanges.`;
  }
  if (d.kind === "volume" && Array.isArray(data.items) && data.items.length) {
    const names = data.items.slice(0, 3).map((/** @type {any} */ i) => flatTitle(String(i && i.name || ""))).filter(Boolean);
    return `Une série de plus pour ${first}${names.length ? ` : ${joinFr(names)}` : ""}, dès sa prochaine séance.`;
  }
  if (d.kind === "semaine_allegee" && typeof data.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.week)) {
    return endDot(`Semaine allégée pour ${first} à partir du lundi ${fmtDM(data.week)}`);
  }
  if ((d.kind === "hausse_charge" || d.kind === "baisse_charge") && isN(data.toKg)) {
    return `Validé pour ${first} : ${flatTitle(decisionTitle(d))}, dès sa prochaine séance.`;
  }
  return `Approuvé pour ${first} : ${flatTitle(decisionTitle(d))}.`;
}

/* ---------------- Délai de réponse promis (cartes Question) ---------------- */

/** Lecture du délai promis : celle du moteur (engine/reply.js), la même que dans le fil et le bilan de l'élève (C16). */
export { replyHours, replyDeadline };

/**
 * Jour d'une échéance vu d'aujourd'hui (journée de l'app, qui commence à 4 h) : rien pour aujourd'hui, « demain »,
 * « à faire hier », « à faire le 21 déc. » (jamais « demain » pour une échéance passée).
 * @param {number} due @param {number} now @param {string} tz
 */
function dueDayWords(due, now, tz) {
  const day = dayKey(due, tz);
  const d = diffDays(dayKey(now, tz), day);
  if (d === 0) return "";
  if (d === 1) return "demain ";
  if (d === -1) return "à faire hier ";
  return d < 0 ? `à faire le ${fmtDM(day)} ` : `le ${fmtDM(day)} `;
}

/** Durée courte : « 35 min », « 4 h », « 3 jours ». @param {number} ms */
function span(ms) {
  const m = Math.max(1, Math.floor(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} jours`;
}

/**
 * Rappel du délai promis sur une carte Question (K5) : départ = premier message sans réponse (`ref.replyBy` du moteur
 * moins le délai), sinon l'heure de la carte ; texte du délai : `ref.replyDelay`, sinon celui du coach.
 * @param {Card} card @param {unknown} coachDelay @param {number} now @param {string} tz
 */
export function questionDue(card, coachDelay, now, tz) {
  if (!card || card.type !== "question") return null;
  const q = questionStart(card, coachDelay);
  return replyDue(q.from, q.delay, now, tz);
}

/** Départ et délai promis d'une carte Question. @param {Card} card @param {unknown} coachDelay */
function questionStart(card, coachDelay) {
  const ref = /** @type {any} */ (card.ref || {});
  const delay = typeof ref.replyDelay === "string" && ref.replyDelay.trim() ? ref.replyDelay : coachDelay;
  const h = replyHours(delay);
  // « dans la journée » : départ = premier message sans réponse (le moteur compte 24 h, l'échéance réelle est le soir).
  const first = typeof ref.firstAt === "number" && Number.isFinite(ref.firstAt) ? ref.firstAt : null;
  const from = sameDay(delay) && first !== null ? first
    : typeof ref.replyBy === "number" && Number.isFinite(ref.replyBy) && h ? ref.replyBy - h * 3600000 : card.at;
  return { from, delay };
}

/**
 * Échéance promise d'une carte Question (ms), ou null (pas de délai réglé, ou délai sans heure).
 * @param {Card} card @param {unknown} coachDelay @param {string} tz
 */
export function questionDeadline(card, coachDelay, tz) {
  if (!card || card.type !== "question") return null;
  const q = questionStart(card, coachDelay);
  const raw = typeof q.delay === "string" ? q.delay.replace(/\s+/g, " ").trim() : "";
  return raw ? replyDeadline(q.from, raw, tz) : null;
}

/**
 * Âge d'une carte : même règle de journée (elle commence à 4 h) que les phrases du moteur (« ce matin, 8 h 54 ») ;
 * entre minuit et 4 h, un message de la veille au matin est « il y a 19 h », pas « hier ».
 * @param {number} ts @param {number} now @param {string} tz
 */
export function ageText(ts, now, tz) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return "à l'instant";
  const mi = Math.round(s / 60);
  if (mi < 60) return `il y a ${mi} min`;
  const h = Math.min(23, Math.round(mi / 60));
  const d = diffDays(dayKey(ts, tz), dayKey(now, tz));
  if (d <= 0 || (d === 1 && mi < 12 * 60)) return `il y a ${h} h`;
  if (d === 1) return "hier";
  if (d < 30) return `il y a ${d} j`;
  return `il y a ${Math.round(d / 30)} mois`;
}

/**
 * Choix de « Plus tard » : dans 2 h, ce soir 19 h (avant 18 h), demain matin (début de journée, 4 h). Pour une question
 * avec un délai promis : rien au-delà d'une heure avant l'échéance, et « 1 h avant ta promesse ».
 * @param {number} now @param {string} tz @param {number|null} deadline @param {number} tomorrowAt
 * @returns {{ id: string, label: string, sub: string, until: number }[]}
 */
export function laterChoices(now, tz, deadline, tomorrowAt) {
  const today = dayKey(now, tz);
  const H = 3600000;
  /** @type {{ id: string, label: string, sub: string, until: number }[]} */
  const out = [{ id: "2h", label: "Dans 2 h", sub: `vers ${fmtTime(now + 2 * H, tz)}`, until: now + 2 * H }];
  const evening = tsAt(today, 19, 0, tz);
  if (evening - now >= 3 * H) out.push({ id: "soir", label: "Ce soir", sub: "à 19 h", until: evening });
  out.push({ id: "demain", label: "Demain matin", sub: "au début de ta journée", until: tomorrowAt });
  if (deadline === null) return out;
  const limit = deadline - H;
  const kept = out.filter(o => o.until <= limit);
  if (limit - now >= 10 * 60000) kept.push({ id: "promesse", label: "1 h avant ta promesse", sub: `à ${fmtTime(limit, tz)}`, until: limit });
  return kept;
}

/**
 * Rappel du délai promis sur une question : « tu réponds sous 24 h · il te reste 4 h », « … · en retard de 2 h ».
 * Texte libre du coach sans heures : « tu réponds dans la journée ». Rien sans délai réglé. « en semaine » : samedi
 * et dimanche ne comptent pas.
 * @param {number} at arrivée de la question @param {unknown} delay `coach.replyDelay` @param {number} now @param {string} tz
 * @returns {{ text: string, tone: 'neutral'|'warn'|'danger' }|null}
 */
export function replyDue(at, delay, now, tz) {
  const raw = typeof delay === "string" ? delay.replace(/\s+/g, " ").trim() : "";
  if (!raw || !Number.isFinite(at) || !Number.isFinite(now)) return null;
  const due = replyDeadline(at, raw, tz);
  const h = replyHours(raw);
  const diff = due === null ? 0 : due - now;
  // « en semaine » reste écrit quand le week-end allonge l'attente (« sous 24 h en semaine · reste 32 h »).
  const stretched = due !== null && !!h && diff > h * 3600000;
  const promise = due === null || stretched ? raw : raw.replace(/\s*(?:en semaine|les jours ouvrés|jours ouvrés)\s*$/i, "").trim() || raw;
  // « dans la journée » : l'échéance en clair (« avant 21 h », « demain avant 12 h », « à faire le 21 déc. avant 21 h »).
  const sd = sameDay(raw) && due !== null ? `, ${dueDayWords(due, now, tz)}avant ${fmtTime(due, tz).replace(/ 00$/, "")}` : "";
  const base = `tu réponds ${promise}${sd}`;
  if (due === null) return { text: base, tone: "neutral" };
  if (diff < 0) return { text: `${base} · en retard de ${span(-diff)}`, tone: "danger" };
  return { text: `${base} · il te reste ${span(diff)}`, tone: diff < 2 * 3600000 ? "warn" : "neutral" };
}

/* ---------------- Fiche élève ---------------- */

/** Onglets de la fiche : quatre, le reste est rangé dedans (aucune fonction perdue). Leurs adresses (`?tab=fil`) ne changent pas. */
export const FICHE_TABS = [
  { id: "aujourdhui", label: "Suivi" },
  { id: "programme", label: "Programme" },
  { id: "fil", label: "Messages" },
  { id: "dossier", label: "Infos" },
];
/** Pages de la fiche (« ?tab=sante »…) → onglet où se trouve leur ligne. @type {Record<string, string>} */
const TAB_OF = { semaine: "aujourdhui", changements: "aujourdhui", tendances: "aujourdhui", passees: "aujourdhui", regles: "programme", sante: "dossier", nutrition: "dossier", habitudes: "dossier", activite: "dossier", notes: "dossier", reglages: "dossier" };

/**
 * Onglet à ouvrir pour un paramètre `?tab=` (nouveaux et anciens noms), et la page à montrer.
 * @param {unknown} param @returns {{ tab: string, section: string|null }}
 */
export function ficheTab(param) {
  const p = typeof param === "string" ? param : "";
  if (FICHE_TABS.some(t => t.id === p)) return { tab: p, section: null };
  if (Object.prototype.hasOwnProperty.call(TAB_OF, p)) return { tab: TAB_OF[p], section: p };
  return { tab: "aujourdhui", section: null };
}

/**
 * Détail de l'état sans ce que la phrase dit déjà : phrase « 2 séances sur 3 cette semaine. », détail
 * « Semaine 13 · 2 séances sur 3 · poids +0,2 kg/sem. » → « Semaine 13 · poids +0,2 kg/sem. ».
 * @param {string} detail @param {string} sentence
 */
export function detailWithout(detail, sentence) {
  const s = foldText(sentence);
  return String(detail || "").split(" · ").map(x => x.trim()).filter(x => x && !s.includes(foldText(x))).join(" · ");
}

/** Au-delà, le nom du cycle suivant ne tient plus avec la date sur une ligne d'iPhone : « un nouveau cycle ». */
const NEXT_NAME_MAX = 24;

/**
 * La suite déjà prévue (K7, `next` de `E.programProgress`) : « ensuite « Haut / Bas » dès le lun. 28 déc. »,
 * « … dès demain » ; "" sans cycle prévu.
 * @param {{ name?: string, startsOn?: string }|null|undefined} nx @param {string} [today]
 */
function nextText(nx, today) {
  const on = nx && typeof nx.startsOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(nx.startsOn) ? nx.startsOn : "";
  // Suivi en pause sans date de reprise : le cycle prévu attend, sans jour (`startsOn` vide).
  if (!on && !(nx && nx.startsOn === "")) return "";
  // « lun. 28 déc. » ne se coupe pas en fin de ligne.
  const when = !on ? "après la reprise" : today && on === addDays(today, 1) ? "dès demain" : today && on <= today ? "dès aujourd'hui" : `dès le ${fmtShort(on).replace(/ /g, "\u00a0")}`;
  const name = String((nx && nx.name) || "").trim();
  return `ensuite ${name && name.length <= NEXT_NAME_MAX ? `«\u00a0${name}\u00a0»` : "un nouveau cycle"} ${when}`;
}

/**
 * Avancement du programme (K7, forme de `E.programProgress`) en clair : « Semaine 6 sur 8 », « Semaine 8 sur 8 :
 * dernière semaine », « Programme terminé aujourd'hui », « Programme terminé depuis 3 semaines ». "" sans durée.
 * Cycle suivant déjà prévu (`p.next`) : la fin dit la suite, « Semaine 8 sur 8 : ensuite « Haut / Bas » dès le
 * lun. 28 déc. » ; pas avec `withNext` à false (la carte du cycle suivant est juste à côté).
 * @param {{ week: number, weeks: number, daysLeft: number, over: boolean, endsOn?: string, next?: { name?: string, startsOn?: string } }|null|undefined} p
 * @param {string} [today] @param {boolean} [withNext]
 */
export function progressText(p, today, withNext = true) {
  if (!p || !Number.isFinite(p.weeks) || p.weeks <= 0 || !Number.isFinite(p.week)) return "";
  const nx = withNext ? nextText(p.next, today) : "";
  if (p.over) {
    const since = p.endsOn && today && /^\d{4}-\d{2}-\d{2}$/.test(p.endsOn) ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${p.endsOn}T12:00:00Z`)) / 86400000) : NaN;
    const done = !Number.isFinite(since) || since <= 0 ? "Programme terminé" : since === 1 ? "Programme terminé hier"
      : since < 14 ? `Programme terminé depuis ${since} jours` : `Programme terminé depuis ${Math.floor(since / 7)} semaines`;
    return nx ? `${done} : ${nx}` : done;
  }
  if (p.daysLeft === 0) return `Programme : dernier jour aujourd'hui${nx ? `, ${nx}` : ""}`;
  if (p.week >= p.weeks) return `Semaine ${p.weeks} sur ${p.weeks} : ${nx || "dernière semaine"}`;
  return `Semaine ${p.week} sur ${p.weeks}`;
}

/**
 * Fin de programme à préparer (K7, fiche élève) : 7 jours ou moins, ou déjà dépassée. Elle colore la barre
 * d'avancement et montre « Nouveau cycle ». Un cycle suivant déjà prévu (`client.nextProgram`) règle la fin : rien
 * à signaler, même si le programme actuel est fini (sa carte suffit). Même règle qu'« Aujourd'hui ».
 * @param {{ over: boolean, daysLeft: number }|null|undefined} prog forme de `E.programProgress`
 * @param {{ nextProgram?: unknown }|null|undefined} client
 */
export function cycleEnding(prog, client) {
  if (!prog || (client && client.nextProgram)) return false;
  return prog.over === true || (Number.isFinite(prog.daysLeft) && prog.daysLeft <= 7);
}

/**
 * Deux phrases disent-elles la même chose (casse, espaces, guillemets et point final ignorés) ?
 * @param {unknown} a @param {unknown} b
 */
export function sameText(a, b) {
  const n = (/** @type {unknown} */ s) => String(s || "").normalize("NFC").toLowerCase().replace(/[\s\u00a0\u202f]+/g, " ").replace(/[.!…\s]+$/u, "").trim();
  const x = n(a);
  return !!x && x === n(b);
}

/**
 * Détail de l'état avec l'avancement du programme à la place de « Semaine 13 » (compteur sans fin du moteur).
 * @param {string} detail @param {string} progress @returns {string}
 */
export function withProgress(detail, progress) {
  if (!progress) return String(detail || "");
  const rest = String(detail || "").split(" · ").map(x => x.trim()).filter(x => x && !/^Semaine \d+( sur \d+)?$/.test(x));
  return [progress, ...rest].join(" · ");
}

/**
 * Nombre et unité sur la même ligne : l'espace entre « ±0 » et « kg/sem. », « 7,3 » et « h » devient insécable
 * (sur iPhone, « ±0 » finissait seul en fin de ligne).
 * @param {unknown} s @returns {string}
 */
export function keepUnits(s) {
  return String(s ?? "").replace(/(\d) (kg|g|h|min|s|kcal|t|km|m|%)(?=$|[\s/.,;:)·])/g, "$1\u00a0$2");
}

/** Élision devant un prénom : « d'Antoine », « de Thomas », « de Yanis » ; « qu'Émilie », « que Julie ». */
export { deNom, queNom };

/**
 * Valide un bilan (réponse écrite ou vocale, ou rien) et, si le coach l'a demandé, répond dans le même envoi à la
 * question restée ouverte (CR-03) : la réponse part juste après celle du bilan, comme depuis la carte « Question »
 * (`resolveCard … repondre` : question fermée, messages lus). Sans `answer`, la question reste ouverte : une réponse
 * de bilan ne vaut jamais réponse (`E.answersStudent`). Même monde si le bilan a changé entre-temps.
 * @param {import("../../lib/types.js").World} w
 * @param {{ checkinId: string, reply?: {kind:'texte', text:string}|{kind:'vocal', blobId:string, sec:number}, ai?: boolean,
 *   answer?: { cardId: string, clientId: string, text: string, ai?: boolean }|null }} a
 * @param {number} now
 * @returns {import("../../lib/types.js").World}
 */
export function validateBilan(w, a, now) {
  /** @type {any} */
  const args = { checkinId: a.checkinId };
  if (a.reply) { args.reply = a.reply; if (a.ai) args.ai = true; }
  const x = validateCheckin(w, args, now);
  const ans = a.answer;
  const text = ans && typeof ans.text === "string" ? ans.text.trim() : "";
  if (x === w || !ans || !text) return x;
  const y = resolveCard(x, ans.cardId, "repondre", now, { text, ai: ans.ai === true });
  if (y !== x) return y;
  // La carte a changé entre-temps (nouveau message de l'élève) : la réponse part quand même, et vaut réponse.
  return sendMessage(x, { clientId: ans.clientId, from: "coach", kind: "texte", text, ai: ans.ai === true }, now);
}

/**
 * Carte « Question » encore ouverte d'un élève, même hors des 12 cartes montrées par la file ou remise à plus tard ;
 * null quand rien n'attend de réponse, ou que le coach a dit « Pas besoin de réponse » (un nouveau message la rouvre).
 * @param {import("../../lib/types.js").World} w @param {string} clientId @param {number} now @returns {Card|null}
 */
export function openQuestion(w, clientId, now) {
  if (!unansweredOf(w, clientId, now).length) return null;
  const done = (/** @type {string} */ id) => { const s = w.cards && w.cards[id]; return !!s && typeof s.done === "number"; };
  return queue(w, now, { all: true }).find(c => c.clientId === clientId && c.type === "question" && !done(c.id)) || null;
}

/* ---------------- Élèves ---------------- */

/** Libellé court d'un sujet ouvert (carte de la file) pour la liste des élèves. @param {Card} card */
function topicMeta(card) {
  const kind = card.ref && /** @type {any} */ (card.ref).kind;
  if (card.type === "activite") {
    if (kind === "paiement") return { tone: "warn", icon: "euro", label: "Paiement" };
    if (kind === "forfait") return { tone: "info", icon: "wallet", label: "Forfait" };
    if (kind === "fin_programme") return { tone: "accent", icon: "calendar-clock", label: "Fin de cycle" };
    if (kind === "absence" || kind === "absences") return { tone: "warn", icon: "calendar-x", label: "À noter" };
    return { tone: "neutral", icon: "circle-dot", label: "À voir" };
  }
  if (card.type === "decrochage") return { tone: "warn", icon: "clock", label: "À relancer" };
  const m = metaOf(card.type);
  return { tone: m.tone, icon: m.icon, label: m.label };
}

/**
 * Statut affiché d'un élève dans la liste : un sujet ouvert dans la file prime sur un état positif (« Tout roule »,
 * « Régularité », « Record »…) ; l'alerte, la question, la relance ou la séance en direct du moteur restent.
 * @template {{ tone: string, label: string, icon: string, sentence: string }} S
 * @param {S} st @param {Card[]} cards cartes de l'élève, dans l'ordre de la file
 * @returns {S}
 */
export function topicState(st, cards) {
  const list = (Array.isArray(cards) ? cards : []).filter(Boolean);
  if (!st || !list.length) return st;
  if (st.tone === "danger" || st.tone === "warn" || st.label === "En séance") return st;
  const top = list.slice().sort((a, b) => (a.rank || 9) - (b.rank || 9))[0];
  const m = topicMeta(top);
  const grouped = top.ref && Array.isArray(/** @type {any} */ (top.ref).clientIds);
  if (grouped && top.type !== "bilan") return { ...st, tone: m.tone, icon: m.icon, label: m.label }; // la phrase d'état dit déjà lesquelles
  const sentence = grouped ? "Bilan de la semaine à valider." : String(top.title || "").trim().replace(/([^.!?…])$/, "$1.");
  return { ...st, tone: m.tone, icon: m.icon, label: m.label, sentence: sentence || st.sentence };
}

/**
 * La phrase d'un élève dans la liste, sans son nom ni son étiquette (l'icône et le nom sont à côté) : « A répondu « oui » au
 * questionnaire santé », « Séance B prévue aujourd'hui », « N'a pas encore ouvert son lien », « En pause, reprise le 4 janv. ».
 * @param {{ label: string, sentence: string }} st @param {string} first
 */
export function rowSay(st, first) {
  if (st.label === "Invitation envoyée") return "N'a pas encore ouvert son lien";
  if (st.label === "À envoyer") return "Son lien est à envoyer";
  if (st.label === "Terminé") return "Suivi terminé";
  const s = withoutLabel(st.sentence, st.label).replace(/ : rien de prévu.*$/, "").replace(/^Suivi en pause, sans date de reprise$/, "Suivi en pause")
    .replace(/^Bilan de la semaine à valider/, "Bilan à valider").replace(/^(Séance faite aujourd'hui) : .*$/, "$1").replace(/ n'a manqué aucune séance depuis /, " : rien manqué depuis ");
  return nameless(s.replace(/\.$/, ""), first) || st.label;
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

/** Statut du suivi, en mots cherchables. @type {Record<string, string>} */
const STATUS_WORDS = { actif: "actif", en_pause: "en pause", termine: "terminé" };
/**
 * Champs recherchables d'un élève : prénom, nom, objectif (son libellé et son type : « perte de poids »), étiquettes,
 * niveau, format (« à distance », « présentiel »), formule (« forfait », « mensuel », « à la séance »), statut du suivi,
 * et `extra` (« retard » quand un paiement est en retard).
 * @param {Client} c @param {string[]} [extra]
 */
export const searchFields = (c, extra = []) => [
  c.firstName, c.lastName, c.goal && c.goal.label, c.goal && (GOALS.find(g => g.id === c.goal.type) || { label: "" }).label,
  ...(Array.isArray(c.tags) ? c.tags : []), LEVEL_LABEL[c.level] || "", c.format ? FORMAT_LABEL[c.format] || "" : "",
  c.billing ? `${FORMULA_LABEL[c.billing.formula] || ""} ${c.billing.formula || ""}` : "", STATUS_WORDS[c.status] || "", ...extra,
];

/* ---------------- Libellés ---------------- */

/** @type {Record<string, string>} */
export const LEVEL_LABEL = { essentiel: "Essentiel", complet: "Complet", expert: "Expert" };
/** @type {Record<string, string>} */
export const FORMAT_LABEL = { distance: "À distance", presentiel: "En présentiel", hybride: "Hybride" };

/**
 * Étiquettes du coach à montrer sous le nom : 4 au plus, sans répéter le format déjà affiché (« hybride »).
 * @param {{ tags?: string[], format?: string }} client @returns {string[]}
 */
export function extraTags(client) {
  const norm = (/** @type {string} */ s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^(a |en )/, "").trim();
  const fmt = client && client.format ? /** @type {Record<string,string>} */ (FORMAT_LABEL)[client.format] || "" : "";
  const seen = new Set(fmt ? [norm(fmt), norm(String(client.format))] : []);
  const out = [];
  for (const t of Array.isArray(client && client.tags) ? /** @type {string[]} */ (client.tags) : []) {
    if (typeof t !== "string" || !t.trim()) continue;
    const k = norm(t);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t.trim());
    if (out.length === 4) break;
  }
  return out;
}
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
  // « Tout roule : 4 séances… » et « Invitation envoyée, en attente de son arrivée. » (le statut le dit déjà)
  const low = s.toLowerCase(), head = l.toLowerCase();
  const sep = low.startsWith(`${head} : `) ? 3 : low.startsWith(`${head}, `) ? 2 : 0;
  if (!l || !sep) return s;
  const rest = s.slice(l.length + sep).trim();
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : s;
}

/**
 * Explication écrite pour l'élève, montrée au coach comme telle (sinon « tu » semble parler au coach) :
 * « Tu as raté samedi… » → « Expliqué à Thomas : « Tu as raté samedi… » ».
 * @param {string} text @param {string} first
 */
export function asSeenBy(text, first) {
  const t = String(text || "").trim();
  // « ton alternative » s'adresse au coach (`coachSwap`, engine/shared.js) : la phrase est déjà pour lui.
  if (!t || !speaksToStudent(t.replace(/\bton alternative\b/gi, ""))) return t;
  return `Expliqué à ${first || "ton élève"} : «\u00a0${t}\u00a0»`;
}

/**
 * Minutes gagnées d'un résultat de `E.autopilot` : `minutes` (barème unique du moteur), sinon l'ancien `minutesSaved`.
 * @param {any} auto @returns {number}
 */
export function savedOf(auto) {
  if (!auto || typeof auto !== "object") return 0;
  const m = typeof auto.minutes === "number" ? auto.minutes : auto.minutesSaved;
  return typeof m === "number" && Number.isFinite(m) && m > 0 ? m : 0;
}

/** Minutes gagnées arrondies à 5 (c'est une estimation : pas de fausse précision). @param {number} m */
export const roundMin = m => (Number.isFinite(m) && m > 0 ? Math.max(5, Math.round(m / 5) * 5) : 0);

/* ---------------- Bilans ---------------- */

/**
 * Chiffres d'un bilan limités à ce que l'élève partage avec son coach (le moteur le fait déjà ; double sécurité
 * avant d'afficher ou d'envoyer au copilote).
 * @param {CheckinMetrics} m @param {Client} c @returns {CheckinMetrics}
 */
export function shareableMetrics(m, c) {
  const consent = (c && c.consent) || /** @type {any} */ ({});
  const src = m || /** @type {any} */ ({});
  /** @type {CheckinMetrics} */
  const out = { ...src, missed: Array.isArray(src.missed) ? src.missed : [], prs: Array.isArray(src.prs) ? src.prs : [], pains: Array.isArray(src.pains) ? src.pains : [] };
  if (consent.corps === false) { delete out.weightAvg; delete out.weightPrevAvg; delete out.weightSlope; delete out.measures; }
  if (consent.forme === false) { delete out.readinessAvg; delete out.formHalf; out.pains = []; }
  if (consent.nutrition === false) { delete out.mealsDays; delete out.kcalAvg; delete out.proteinAvg; delete out.habits; }
  return out;
}

/** « 5 × 80 kg », « 12 répétitions », « 60 kg ». @param {{kg?:number, reps?:number}} p */
export function prTxt(p) {
  const isN = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
  if (isN(p.kg) && /** @type {number} */ (p.kg) > 0 && isN(p.reps)) return `${p.reps} × ${fmtKg(/** @type {number} */ (p.kg))}`;
  if (isN(p.kg) && /** @type {number} */ (p.kg) > 0) return fmtKg(/** @type {number} */ (p.kg));
  if (isN(p.reps)) return `${p.reps} ${/** @type {number} */ (p.reps) > 1 ? "répétitions" : "répétition"}`;
  return "nouveau record";
}

/**
 * Jours depuis la date d'un bilan (0 le jour même) ; un bilan est « ancien » au-delà de 7 jours (le suivant est dû).
 * @param {import("../../lib/types.js").World} w @param {Checkin} chk @param {number} now
 */
export function bilanLateDays(w, chk, now) {
  const c = chk ? clientOf(w, chk.clientId) : null;
  if (!c || typeof chk.week !== "string") return 0;
  const a = dueOf(c, chk.week), b = todayOf(c, now);
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) || 0;
}
/** Un vieux bilan, à ranger d'un geste ; jamais celui dont une réponse est à lire d'abord (« mon mari me frappe ») : il reste avec ceux du
 * moment, quel que soit son âge. @param {import("../../lib/types.js").World} w @param {Checkin} chk @param {number} now */
export const isOldBilan = (w, chk, now) => bilanLateDays(w, chk, now) > 7 && !leadOf(w, chk, now);
/** Pourquoi ce bilan se lit avant les autres ; "" : il attend son tour. @param {import("../../lib/types.js").World} w @param {Checkin} chk @param {number} now */
export const leadOf = (w, chk, now) => { const c = chk ? clientOf(w, chk.clientId) : null; return c ? bilanFirst(chk, c, todayOf(c, now)) : ""; };

/** @param {Card[]} cards */
const bilanRefs = cards => (Array.isArray(cards) ? cards : []).filter(c => c.type === "bilan" && c.ref).map(c => /** @type {any} */ (c.ref));
/** Les bilans à lire avant les autres, d'après leurs cartes, seules ou groupées : une réponse parle de santé (ELV-03), ou mérite un vrai
 * mot (« je veux arrêter », « je pleure tous les soirs »). @param {Card[]} cards @returns {Set<string>} */
export const careBilans = cards => new Set(bilanRefs(cards).flatMap(r => r.careIds || (r.care || r.told ? [r.checkinId] : [])));
/** Sous « 6 bilans à valider » : qui est à lire d'abord. `health` : ils parlent tous de leur santé. @param {string[]} names @param {boolean} [health] */
export const careLine = (names, health = true) => (names.length ? `${names.length > 1 ? `${names.length} ${health ? "parlent de leur santé" : "ont écrit quelque chose d'important"}` : `${names[0]} ${health ? "parle de sa santé" : "a écrit quelque chose d'important"}`} : à lire d'abord` : "");

/**
 * Ordre du parcours des bilans : d'abord les élèves avec une carte de sécurité, puis les bilans dont une réponse parle de santé
 * (`ref.care`, ELV-03), puis en décrochage, puis l'ordre du moteur. `firstId` (lien direct) passe devant.
 * @param {Checkin[]} pending @param {Card[]} cards @param {string|null} [firstId] @returns {string[]}
 */
export function checkinOrder(pending, cards, firstId) {
  const list = Array.isArray(pending) ? pending : [];
  const all = Array.isArray(cards) ? cards : [];
  const care = careBilans(all);
  const rank = (/** @type {Checkin} */ chk) => {
    const types = all.filter(c => c.clientId === chk.clientId).map(c => c.type);
    return types.includes("securite") ? 0 : care.has(chk.id) ? 1 : types.includes("decrochage") ? 2 : 3;
  };
  const ids = list.map((c, i) => ({ id: c.id, r: c.id === firstId ? -1 : rank(c), i }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(x => x.id);
  return ids;
}

/**
 * Temps gagné par les bilans validés : `each` minutes par bilan préparé (barème unique du moteur,
 * `E.SAVED_MINUTES.bilan_prepare`, le même que « Ce que l'app a géré »). 0 sans barème.
 * @param {number} n @param {number} each @returns {number} minutes
 */
export function savedMinutes(n, each) {
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(each) || each <= 0) return 0;
  return Math.round(n * each);
}

/**
 * Une proposition, en question : « Passer à 2 470 kcal par jour ? », « +1 série sur 2 exercices principaux ? ».
 * @param {Decision} d
 */
export function askOf(d) {
  const data = /** @type {any} */ ((d && d.data) || {});
  const to = d.kind === "calories" && Number.isFinite(data.to) ? Math.max(Number.isFinite(data.floorKcal) ? data.floorKcal : 0, Math.round(data.to)) : 0;
  return `${to ? `Passer à ${num(to, 0)} kcal par jour` : decisionTitle(d)}\u00a0?`;
}

/**
 * Décision validée par le coach, en clair pour le copilote :
 * « Décision validée par le coach : calories 2 620 → 2 470 kcal par jour ».
 * @param {Decision} d @returns {string}
 */
export function decisionFact(d) {
  const data = /** @type {any} */ ((d && d.data) || {});
  const isN = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
  const head = "Décision validée par le coach : ";
  if (d.kind === "calories" && isN(data.from) && isN(data.to)) {
    const to = Math.max(isN(data.floorKcal) ? data.floorKcal : 0, Math.round(data.to));
    return `${head}calories ${num(Math.round(data.from), 0)} → ${num(to, 0)} kcal par jour`;
  }
  if (d.kind === "volume" && Array.isArray(data.items) && data.items.length) {
    const items = data.items.slice(0, 3).map((/** @type {any} */ i) => {
      const name = flatTitle(String((i && i.name) || "")) || "exercice";
      return i && isN(i.from) && isN(i.to) ? `${name} ${i.from} → ${i.to} séries` : name;
    });
    return `${head}une série de plus : ${joinFr(items)}`;
  }
  if (d.kind === "semaine_allegee" && typeof data.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.week)) {
    return `${head}semaine allégée à partir du lundi ${fmtDM(data.week)} (une série de moins, charges un peu plus légères)`;
  }
  return `${head}${flatTitle(decisionTitle(d)) || "proposition approuvée"}`;
}

/**
 * Semaines allégées validées pour un élève (lundis), d'après les décisions « semaine_allegee » approuvées.
 * @param {Decision[]} decisions @param {string} clientId @returns {Set<string>}
 */
export function lightWeeks(decisions, clientId) {
  const out = new Set();
  for (const d of Array.isArray(decisions) ? decisions : []) {
    if (!d || d.clientId !== clientId || d.kind !== "semaine_allegee") continue;
    if (d.status !== "approuvee" && d.status !== "appliquee") continue;
    const wk = d.data && /** @type {any} */ (d.data).week;
    if (typeof wk === "string") out.add(wk);
  }
  return out;
}

/**
 * Semaine allégée validée : la semaine du bilan (`week`) ou celle d'avant (`prev`).
 * @param {Decision[]} decisions @param {string} clientId @param {string} week lundi de la semaine du bilan
 * @returns {{ week: boolean, prev: boolean }}
 */
export function lightOf(decisions, clientId, week) {
  const set = lightWeeks(decisions, clientId);
  const prev = typeof week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(week) ? addDays(week, -7) : "";
  return { week: set.has(week), prev: !!prev && set.has(prev) };
}

/**
 * Chiffres envoyés au résumé du bilan (copilote ou résumé automatique).
 * - Semaine allégée d'après les décisions du coach (`light`, même si les séances ne sont pas marquées allégées) :
 *   `deload` (cette semaine) ou `prevDeload` (celle d'avant), pour que le résumé dise pourquoi le volume change,
 *   et plus de `tonnagePrev` : aucune comparaison en % (un « +91 % » sans contexte trompe).
 * - La forme du jour reste : le résumé l'écrit en mots (« forme du jour correcte en moyenne »). Sans elle, il
 *   affirmait « pas de suivi de forme » à côté de la tuile « Forme de la semaine : Correcte ».
 * @param {CheckinMetrics} m @param {{ week?: boolean, prev?: boolean }} [light] @returns {CheckinMetrics}
 */
export function summaryMetrics(m, light = {}) {
  /** @type {Record<string, any>} */
  const out = { ...(m || {}) };
  if (light.week) out.deload = true;
  if (light.prev) out.prevDeload = true;
  if (out.deload === true || out.prevDeload === true || out.ahead) delete out.tonnagePrev; // `ahead` : semaine pas finie (V5C-07)
  return /** @type {CheckinMetrics} */ (out);
}

/**
 * Observations du moteur sur un bilan (`checkin.notes`, K6 : « Apport noté bien sous la cible (1 379 / 2 620 kcal) :
 * vérifier avec Antoine avant de baisser. »), nettoyées : 3 au plus, 240 caractères chacune.
 * @param {Checkin|null|undefined} chk @returns {string[]}
 */
export function checkinNotes(chk) {
  const raw = chk && Array.isArray(/** @type {any} */ (chk).notes) ? /** @type {unknown[]} */ (/** @type {any} */ (chk).notes) : [];
  return raw.filter(n => typeof n === "string" && n.trim()).map(n => cut(/** @type {string} */ (n).replace(/\s+/g, " ").trim(), 240)).slice(0, 3);
}

/** Durée d'un parcours : « 4 min 20 s », « moins d'une minute ». @param {number} ms */
export function fmtElapsed(ms) {
  const s = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  if (s < 60) return "moins d'une minute";
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return r ? `${m} min ${String(r).padStart(2, "0")} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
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
