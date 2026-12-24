// @ts-check
/**
 * Depuis quand un invité est suivi. Sa fiche et sa formule naissent le jour de l'invitation (le 21) ; lui arrive le 28, quand il ouvre son
 * invitation ou quand le coach démarre son suivi, ou bien fait sa première séance avec le coach avant même d'ouvrir l'app. « Depuis le … »,
 * « Semaine 1 », son premier bilan : tout part de ce jour-là, jamais de l'invitation.
 */
import { awaitingInvite, dayKeyOf, hasCounted, isKey, isNum, logDays, tzAt } from "./util.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Program} Program */

/** Sa première journée avec une séance qui compte, « » sans aucune. @param {Record<string, Day>} days */
const firstDone = days => { let k = ""; for (const e of logDays(days)) if (hasCounted(e.day) && (!k || e.key < k)) k = e.key; return k; };

/**
 * Le premier jour du suivi d'un invité qui arrive aujourd'hui (`client.since`) : sa première séance, si le coach en a déjà noté une,
 * sinon aujourd'hui. Jamais avant sa fiche. @param {Client} c @param {Record<string, Day>} days @param {string} today
 */
export function startedOn(c, days, today) {
  const first = firstDone(days), day = first && first < today ? first : today;
  return isKey(c.since) && c.since > day ? c.since : day;
}

/**
 * « Séance A, B, C », « Jour 1 : dos, Jour 2 : jambes », « A · semaine 1, B · semaine 1, A · semaine 2… » : une suite, dont l'ordre compte
 * et pas le jour. « Haut A, Bas A, Haut B, Bas B » n'en est pas une. @param {Program|null|undefined} p
 */
export function inSeries(p) {
  const cut = (p && Array.isArray(p.sessions) ? p.sessions : []).map(s => /^(.*?)\s*\b([a-g]|\d{1,2})\b(?:\s*[-–—:·,(].*)?$/i.exec(String((s && s.name) || "").trim()));
  const head = cut[0] ? cut[0][1].toLowerCase() : "";
  const rank = cut.map(m => (!m || m[1].toLowerCase() !== head ? 0 : /\d/.test(m[2]) ? Number(m[2]) : m[2].toUpperCase().charCodeAt(0) - 64));
  const again = rank.indexOf(1, 1), turn = again < 0 ? rank.length : again;
  return turn > 1 && rank.every((r, i) => r === (i % turn) + 1);
}

/**
 * Le programme de quelqu'un qui arrive, sans séance faite : une suite commence par sa première séance, même un vendredi. Sans ça, une
 * débutante découvrirait l'app sur « Séance C ». @template {Program|null|undefined} P @param {P} p @param {Record<string, Day>} days @returns {P}
 */
export const fromFirst = (p, days) => (p && p.fromFirst !== true && !firstDone(days) && inSeries(p) ? { ...p, fromFirst: true } : p);

/**
 * Depuis quand sa formule compte : le jour où elle a été choisie (`from`, celui de la formule en cours), jamais avant son arrivée. « » tant
 * qu'il n'est pas arrivé. @param {Client} c @param {Record<string, Day>} days @param {string} [from]
 */
export function formulaSince(c, days, from = c.billing && c.billing.start) {
  if (!isKey(from) || awaitingInvite(c, days)) return "";
  const at = c.invite && c.invite.joinedAt, joined = isNum(at) ? dayKeyOf(at, tzAt(c, at)) : "", first = c.invite ? firstDone(days) : "";
  const came = first && (!joined || first < joined) ? first : joined;
  return came > from ? came : from;
}
