// @ts-check
/**
 * Depuis quand un invité est suivi. Sa fiche et sa formule naissent le jour de l'invitation (le 21) ; lui arrive le 28, quand il ouvre son
 * invitation ou quand le coach démarre son suivi, ou bien fait sa première séance avec le coach avant même d'ouvrir l'app. « Depuis le … »,
 * « Semaine 1 », son premier bilan : tout part de ce jour-là, jamais de l'invitation.
 */
import { awaitingInvite, dayKeyOf, hasCounted, isKey, isNum, logDays, tzAt } from "./util.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */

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
 * Depuis quand sa formule compte : le jour où elle a été choisie (`from`, celui de la formule en cours), jamais avant son arrivée. « » tant
 * qu'il n'est pas arrivé. @param {Client} c @param {Record<string, Day>} days @param {string} [from]
 */
export function formulaSince(c, days, from = c.billing && c.billing.start) {
  if (!isKey(from) || awaitingInvite(c, days)) return "";
  const at = c.invite && c.invite.joinedAt, joined = isNum(at) ? dayKeyOf(at, tzAt(c, at)) : "", first = c.invite ? firstDone(days) : "";
  const came = first && (!joined || first < joined) ? first : joined;
  return came > from ? came : from;
}
