// @ts-check
/**
 * Pause du suivi : une seule règle pour l'agenda, les bilans, la facturation, Activité, la fiche du coach et l'app de
 * l'élève (NC-07, NC-08).
 * - Pause en cours : `status: "en_pause"`, `pausedOn` (premier jour de la pause, posé par `setClientStatus`),
 *   `pausedUntil` (reprise prévue, facultative : la reprise reste un geste du coach).
 * - Périodes passées sans suivi : `breaks`, `[from, to)` (du premier jour de pause, ou de fin, au jour de la reprise,
 *   exclu ; 24 au plus), gardées pour relire l'historique : jours neutres dans l'agenda et les bilans (rien ne compte
 *   comme manqué), échéances suspendues, élèves actifs d'un mois passé (Activité).
 * - Pause posée avant `pausedOn` (données d'avant ce champ) : elle commence le lendemain de la dernière saisie.
 * - Programme : il attend l'élève. Les jours sans suivi ne comptent pas dans ses semaines, sa fin recule d'autant
 *   (`progressOf`, agenda.js), et le cycle suivant déjà prévu aussi (`nextStartOf`, `nextProgram.wait`).
 * - Argent : une échéance mensuelle qui tombe pendant la pause, avant la reprise prévue, n'est pas demandée
 *   (abonnement suspendu) ; celles d'après la reprise prévue le sont, même si le coach n'a pas encore repris ; un
 *   paiement déjà en attente reste dû. Déjà payée d'avance, une échéance suspendue compte pour la suivante (elle n'est
 *   jamais payée pour rien, `syncBilling`). Le forfait attend la reprise.
 * - Le jour de la reprise n'est plus un jour de pause : l'échéance qui tombe ce jour-là est demandée, à l'instant de la reprise
 *   (VC-10). Tant que la pause dure, celle du jour même n'est donc pas passée : elle n'avance que le lendemain.
 * - Jour d'échéance changé par le coach : ceux d'avant sont gardés (`billing.dueBefore`), pour que l'échéance suspendue par une
 *   pause passée reste dite, et qu'aucune qui n'a pas existé ne le soit.
 * Pur : tout vient des arguments.
 */
import { isKey, isNum, shift, logsOf, countsForAgenda, dayKeyOf, tzOf } from "./util.js";
import { dueCovered, duePaid, dueDayOf, nextDueAfter, paidAhead } from "./payments.js";
import { fmtLong } from "../lib/dates.js";
import { queNom } from "../lib/elision.js";
import { hasMeasure } from "./measures.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** Période sans suivi, en jours : `[from, to)` ; `to` null : pause en cours. @typedef {{ from:string, to:string|null }} PauseSpan */

/** Périodes passées gardées au plus (les plus récentes). */
export const MAX_BREAKS = 24;

/** Périodes passées valides, dans l'ordre. @param {Client|null|undefined} c @returns {{from:string, to:string}[]} */
export function breaksOf(c) {
  const list = c && Array.isArray(c.breaks) ? c.breaks : [];
  return list.filter(b => b && isKey(b.from) && isKey(b.to) && b.from < b.to).sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0));
}

/**
 * Dernier jour (au plus tard `today`, 120 jours au plus) où l'élève a noté quelque chose : une séance qui compte, sa
 * forme, son poids, un repas. null sinon.
 * @param {Record<string, Day>|undefined} days @param {string} today
 */
function lastEntryDay(days, today) {
  for (let i = 0; i <= 120; i++) {
    const k = shift(today, -i);
    const d = days && days[k];
    if (!d) continue;
    if (logsOf(d).some(countsForAgenda) || d.readiness || (d.weight && d.weight.by !== "coach") || hasMeasure(d, true) || (Array.isArray(d.meals) && d.meals.length)) return k;
  }
  return null;
}

/**
 * Premier jour de la pause en cours : `pausedOn` ; pause posée avant ce champ : le lendemain de la dernière saisie (au
 * plus tôt le début du suivi, au plus tard aujourd'hui). null si le suivi n'est pas en pause.
 * @param {Client|null|undefined} c @param {Record<string, Day>|undefined} days @param {string} today
 * @returns {string|null}
 */
export function pauseStart(c, days, today) {
  if (!c || c.status !== "en_pause" || !isKey(today)) return null;
  if (isKey(c.pausedOn)) return /** @type {string} */ (c.pausedOn) < today ? /** @type {string} */ (c.pausedOn) : today;
  const last = lastEntryDay(days, today);
  let from = last ? shift(last, 1) : isKey(c.since) ? c.since : today;
  if (isKey(c.since) && from < c.since) from = c.since;
  return from > today ? today : from;
}

/**
 * Périodes sans suivi d'un élève : passées (`breaks`) et pause en cours (`to` null).
 * @param {Client|null|undefined} c @param {Record<string, Day>|undefined} days @param {string} today @returns {PauseSpan[]}
 */
export function pausesOf(c, days, today) {
  /** @type {PauseSpan[]} */
  const out = breaksOf(c).map(b => ({ from: b.from, to: b.to }));
  const open = pauseStart(c, days, today);
  if (open) out.push({ from: open, to: null });
  return out;
}

/** Le jour `key` tombe-t-il dans une de ces périodes ? @param {PauseSpan[]} spans @param {string} key */
export const offIn = (spans, key) => spans.some(s => key >= s.from && (s.to === null || key < s.to));

/**
 * Jour de la dernière reprise (fin de la dernière période sans suivi), s'il est passé ou aujourd'hui ; null sinon.
 * Le silence d'un élève se compte depuis ce jour-là, pas depuis sa dernière saisie d'avant la pause.
 * @param {Client|null|undefined} c @param {string} today
 */
export function resumedOn(c, today) {
  const list = breaksOf(c).filter(b => b.to <= today);
  return list.length ? list[list.length - 1].to : null;
}

/** Reprise prévue d'une pause en cours, encore à venir ; null sans date, ou date passée. @param {Client|null|undefined} c @param {string} today @returns {string|null} */
export const resumePlanned = (c, today) => (c && c.status === "en_pause" && isKey(c.pausedUntil) && /** @type {string} */ (c.pausedUntil) > today ? /** @type {string} */ (c.pausedUntil) : null);

/**
 * Jour où commence le cycle suivant déjà prévu (`nextProgram`) ; null sans cycle prévu, ou tant que le suivi est arrêté
 * sans reprise prévue : il commencera après la reprise, on ne sait pas encore quel jour.
 * @param {Client|null|undefined} c @param {string} today @returns {string|null}
 */
export function nextStartOf(c, today) {
  const nx = c && c.nextProgram;
  if (!c || !nx || !isKey(nx.startsOn)) return null;
  return (c.status && c.status !== "actif") && !resumePlanned(c, today) ? null : nx.startsOn;
}

/**
 * Une échéance mensuelle du jour `key` est-elle suspendue ? Oui pendant une période passée sans suivi, et pendant la
 * pause en cours, de son premier jour à la veille de la reprise prévue (sans date : toutes). Pause posée avant
 * `pausedOn` : on ne sait pas quand elle a commencé, rien n'est demandé tant qu'elle dure (règle d'avant).
 * @param {Client} c @param {string} key
 */
export function dueSuspended(c, key) {
  for (const b of breaksOf(c)) if (key >= b.from && key < b.to) return true;
  if (!c || c.status !== "en_pause") return false;
  const open = isKey(c.pausedOn) ? /** @type {string} */ (c.pausedOn) : "";
  return key >= open && !(isKey(c.pausedUntil) && key >= /** @type {string} */ (c.pausedUntil));
}

/** Mois suivant (« 2026-12 » → « 2027-01 »). @param {string} ym */
const nextYm = ym => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
/** Jour d'échéance d'un mois : `day`, borné à la fin du mois. @param {string} ym @param {number} day */
function dueIn(ym, day) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/** Changements du jour d'échéance gardés au plus (les plus récents). */
const MAX_DUE_BEFORE = 12;
/** Jours d'échéance d'avant, lisibles. @param {any} b facturation @returns {{ day:number, to:string, next:string }[]} */
const dueBefore = b => (b && Array.isArray(b.dueBefore) ? b.dueBefore : []).filter((/** @type {any} */ x) => x && Number.isInteger(x.day) && x.day >= 1 && x.day <= 31 && isKey(x.to) && isKey(x.next));

/**
 * Prochaine échéance déplacée au `to` par le coach : les jours d'échéance d'avant, à garder (`billing.dueBefore`, VC-10). Déplacée
 * deux fois avant qu'aucune ne tombe : un seul changement ; remise comme avant : aucun. Première échéance, plus d'un mois après le
 * début (un mois offert) : aucune n'a existé d'ici là. @param {any} b facturation avant le changement @param {string} to
 */
export function dueMoved(b, to) {
  const list = dueBefore(b), from = b && b.nextDue, day = dueDayOf(b), last = list[list.length - 1], dom = Number(to.slice(8, 10));
  if (!isKey(from) && b && isKey(b.start) && dueIn(shift(`${to.slice(0, 7)}-01`, -1).slice(0, 7), dom) >= b.start) return [{ day: dom, to: b.start, next: to }];
  if (!isKey(from) || !day || from === to) return list;
  if (!last || last.next !== from) return [...list, { day, to: from, next: to }].slice(-MAX_DUE_BEFORE);
  const back = last.to === to && last.day === dom;
  return [...list.slice(0, -1), ...(back ? [] : [{ ...last, next: to }])];
}

/**
 * Échéances mensuelles d'un élève entre deux jours (inclus) qui n'ont pas leur paiement (`dueCovered` : un autre paiement
 * daté du même jour n'en tient pas lieu, C03) : jour du mois `dueDay` (sinon celui de `nextDue`), et celui d'avant pour celles
 * d'avant (`dueBefore`) ; jamais avant le début de la facturation ni l'arrivée. Formule mensuelle avec un prix seulement ; sinon aucune.
 * @param {Client} c @param {string} from @param {string} to @returns {string[]}
 */
export function monthlyDues(c, from, to) {
  const b = c && c.billing;
  if (!b || b.formula !== "mensuel" || !(isNum(b.price) && b.price > 0) || !isKey(from) || !isKey(to) || from > to) return [];
  const day = dueDayOf(b);
  if (!day) return [];
  const joined = c.invite && isNum(c.invite.joinedAt) ? dayKeyOf(/** @type {number} */ (c.invite.joinedAt), tzOf(c)) : "";
  const first = [isKey(b.start) ? b.start : "", isKey(c.since) ? c.since : "", joined].reduce((a, x) => (x > a ? x : a), "");
  const was = dueBefore(b), spans = [...was.map((x, i) => ({ day: x.day, from: i ? was[i - 1].next : "", to: x.to })), { day, from: was.length ? was[was.length - 1].next : "", to: "" }];
  /** @type {Set<string>} */
  const out = new Set();
  for (const s of spans) for (let ym = from.slice(0, 7), i = 0; ym <= to.slice(0, 7) && i < 240; ym = nextYm(ym), i++) {
    const k = dueIn(ym, s.day);
    if (k < from || k > to || k < s.from || (s.to && k >= s.to) || (first && k < first) || dueCovered(c, k)) continue;
    out.add(k);
  }
  return [...out].sort();
}

/**
 * Échéances mensuelles suspendues par une pause entre deux jours (inclus) : pas demandées, sans paiement.
 * @param {Client} c @param {string} from @param {string} to
 */
export const suspendedDues = (c, from, to) => monthlyDues(c, from, to).filter(k => dueSuspended(c, k));

/**
 * Échéances à venir (à partir de `nextDue`, jusqu'à `to` inclus) suspendues par la pause alors qu'elles sont déjà payées
 * d'avance : leur paiement comptera pour la première échéance demandée ensuite (`syncBilling`).
 * @param {Client} c @param {string} [to] deux ans par défaut @returns {string[]}
 */
export function paidWhileOff(c, to = c && c.billing && isKey(c.billing.nextDue) ? shift(/** @type {string} */ (c.billing.nextDue), 24 * 31) : "") {
  const b = c && c.billing;
  if (!b || b.formula !== "mensuel" || !isKey(b.nextDue) || !isKey(to)) return [];
  const day = dueDayOf(b);
  /** @type {string[]} */
  const out = [];
  for (let k = /** @type {string} */ (b.nextDue), i = 0; k <= to && i < 60; k = nextDueAfter(k, day), i++) if (dueSuspended(c, k) && duePaid(c, k)) out.push(k);
  return out;
}

/**
 * Échéances à venir déjà réglées par un paiement d'avance que la pause a libéré, ou va libérer : les premières demandées
 * après la pause ne le seront pas. @param {Client} c
 */
export const settledAhead = c => paidWhileOff(c).length + paidAhead(c).length;

/**
 * Prochaine échéance mensuelle vraiment demandée, à partir de `nextDue` : la première pas encore payée, après la pause
 * (reprise prévue comprise) ; null sans échéance, ou pendant une pause sans date de reprise. Une échéance payée d'avance
 * qui tombe pendant la pause compte pour la suivante : la demande recule d'autant.
 * @param {Client} c @returns {string|null}
 */
export function nextAskedDue(c) {
  const b = c && c.billing;
  if (!b || b.formula !== "mensuel" || !isKey(b.nextDue)) return null;
  const from = /** @type {string} */ (b.nextDue), to = shift(from, 24 * 31);
  const list = [...new Set(monthlyDues(c, from, to).concat(dueCovered(c, from) ? [] : from))].sort().filter(k => !dueSuspended(c, k));
  return list[settledAhead(c)] || null;
}

/* ---------------- Mots de la pause ---------------- */

/** « le lundi 4 janvier » @param {string} key */
const leJour = key => `le ${fmtLong(key)}`;

/**
 * Carte du jour de l'élève, suivi en pause : qui l'a décidé, jusqu'à quand, et ce que ça change (rien n'est prévu, rien
 * ne compte comme manqué). Le titre de la carte (« Suivi en pause ») n'est pas répété. Reprise prévue atteinte, suivi
 * toujours en pause : la reprise reste un geste du coach, on le dit.
 * @param {string|null|undefined} until reprise prévue @param {string} today @param {string} [coach] prénom du coach
 */
export function pauseWhy(until, today, coach) {
  const who = coach ? `${coach} a mis ton suivi en pause` : "Ton suivi est en pause";
  // Le programme attend (`progressOf`) : l'élève n'a pas peur d'avoir pris du retard.
  const kept = " Ton programme reprendra là où tu l'as laissé.";
  if (!isKey(until)) return `${who}, sans date de reprise pour l'instant. D'ici là, rien n'est prévu et rien ne compte comme manqué.${kept}`;
  const day = /** @type {string} */ (until);
  if (day > today) return `${who}. Reprise prévue ${leJour(day)} : d'ici là, rien n'est prévu et rien ne compte comme manqué.${kept}`;
  const when = day === today ? "aujourd'hui" : leJour(day);
  return coach ? `Reprise prévue ${when} : tes séances repartent dès ${queNom(coach)} reprend ton suivi. Rien ne compte comme manqué.`
    : `Reprise prévue ${when} : tes séances repartent à la reprise du suivi. Rien ne compte comme manqué.`;
}

/**
 * Message du fil quand le coach met le suivi en pause (vu par l'élève et par le coach).
 * @param {string} coach @param {string|null|undefined} until
 */
export const pauseEventText = (coach, until) => (isKey(until)
  ? `${coach} a mis le suivi en pause. Reprise prévue ${leJour(/** @type {string} */ (until))}.`
  : `${coach} a mis le suivi en pause, sans date de reprise pour l'instant.`);

/**
 * Message du fil quand le coach change la date de reprise d'une pause en cours.
 * @param {string} coach @param {string|null|undefined} until
 */
export const pauseDateText = (coach, until) => (isKey(until)
  ? `${coach} a changé la date de reprise : ${fmtLong(/** @type {string} */ (until))}.`
  : `${coach} a retiré la date de reprise : le suivi reste en pause pour l'instant.`);

/**
 * Message du fil à la reprise : la séance qui vient, datée (le fil se relit plus tard) ; après une coupure de deux
 * semaines ou plus, que les premières séances sont allégées ; le cycle suivant, s'il a été repoussé par la pause.
 * @param {string} coach @param {{ date:string, name:string }|null} next prochaine séance prévue (aujourd'hui compris)
 * @param {{ soft?: boolean, cycle?: { name: string, startsOn: string }|null }} [o]
 */
export const resumeEventText = (coach, next, o = {}) => [
  `${coach} a repris le suivi.`,
  next ? `Prochaine séance : ${next.name}, ${fmtLong(next.date)}.` : "",
  o.soft ? "On reprend en douceur : la première semaine est plus légère." : "",
  o.cycle ? `Le programme suivant, ${o.cycle.name}, commencera ${leJour(o.cycle.startsOn)}.` : "",
].filter(Boolean).join(" ");
