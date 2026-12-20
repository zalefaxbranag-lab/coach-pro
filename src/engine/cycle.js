// @ts-check
/**
 * Cycle menstruel : privé par défaut ; partage « rien » ou « phase » (la phase seulement, jamais le détail : ni flux,
 * ni ressenti, qui sont des données de santé). Aucune prédiction d'ovulation ni de fertilité ; seule une estimation de
 * la date des prochaines règles, par simple moyenne, si le cycle est régulier (pour l'élève seulement).
 * Le cycle ne change jamais le plan tout seul.
 */
import { clientOf, daysOf, todayOf, dn, kn, mean, clamp } from "./util.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").World} World */
/**
 * @typedef {{ enabled:boolean, regular:boolean, day?:number, inPeriod:boolean, lastStart?:string, avgLength?:number,
 *   nextPeriod?:string, feel?:1|2|3 }} CycleInfo
 */

/** @param {Day|undefined} d */
const flowing = d => !!(d && d.cycle && d.cycle.flow && d.cycle.flow !== "aucun");

/**
 * Où en est le cycle (vu par l'élève).
 * @param {Client} client @param {Record<string, Day>} days @param {string} today @returns {CycleInfo}
 */
export function cycleInfo(client, days, today) {
  const cy = client && client.cycle;
  const enabled = !!(cy && cy.enabled), regular = !!(cy && cy.regular);
  /** @type {CycleInfo} */
  const out = { enabled, regular, inPeriod: false };
  if (!enabled) return out;
  const D = days || {};
  const t = dn(today);
  const starts = [];
  for (let d = t - 120; d <= t; d++) if (flowing(D[kn(d)]) && !flowing(D[kn(d - 1)]) && !flowing(D[kn(d - 2)])) starts.push(d);
  const td = D[today];
  if (td && td.cycle && td.cycle.feel) out.feel = td.cycle.feel;
  if (!starts.length) return out;
  const last = starts[starts.length - 1];
  out.lastStart = kn(last);
  out.day = t - last + 1;
  out.inPeriod = flowing(td) || (flowing(D[kn(t - 1)]) && out.day <= 7);
  const gaps = starts.slice(1).map((s, i) => s - starts[i]).filter(g => g >= 18 && g <= 45);
  const avg = mean(gaps);
  if (avg !== undefined) out.avgLength = Math.round(clamp(avg, 21, 40));
  if (regular && out.avgLength) out.nextPeriod = kn(last + out.avgLength);
  return out;
}

/**
 * Ce que le coach voit du cycle : rien si l'élève ne partage pas, sinon la phase seulement (« Jour 3 du cycle,
 * règles » ou « Jour 12 du cycle ») ; jamais le flux, le ressenti ni la date estimée des prochaines règles.
 * @param {World} world @param {string} clientId @param {number} now @returns {{label:string}|null}
 */
export function coachCycleView(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c || !c.cycle || !c.cycle.enabled || !c.consent || c.consent.cycle !== "phase") return null;
  const info = cycleInfo(c, daysOf(world, clientId), todayOf(c, now));
  if (!info.day) return { label: "Cycle partagé, pas de saisie récente." };
  return { label: `Jour ${info.day} du cycle${info.inPeriod ? ", règles" : ""}` };
}
