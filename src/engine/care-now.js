// @ts-check
/**
 * Ce qui attend chez un élève avant tout bravo, tout « continue comme ça » et tout nouveau programme (VC-05, VC-06) :
 * un signe grave que le coach n'a pas encore vu, ou signalé depuis moins d'une semaine, sauf si un médecin a donné son feu
 * vert depuis ; sinon une douleur forte qui dure, ou que le coach n'a pas vue. Pur : tout vient des arguments.
 */
import { alertsToSee, activeAlerts } from "./subjects.js";
import { painsOf, painOver } from "./pains.js";
import { checkinCare } from "./health-week.js";
import { clientOf, daysOf, todayOf, gap, isNum } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Alert} Alert */
/** @typedef {import("./health-week.js").CheckinCare} CheckinCare */

/** Jours où un signe grave, même déjà vu par le coach, passe encore avant les félicitations. */
const RECENT_DAYS = 7;

/**
 * @param {World} world @param {Client} c @param {number} now
 * @param {import("./pains.js").PainSubject[]} [pains] déjà lues (`painsOf`), pour ne pas les relire
 * @returns {CheckinCare|null} null : rien n'attend
 */
export function careNow(world, c, now, pains = painsOf(world, c, now)) {
  const today = todayOf(c, now), cleared = c.health && c.health.cleared && isNum(c.health.cleared.at) ? c.health.cleared.at : -Infinity;
  /** @param {Alert} a feu vert d'un médecin noté depuis (jamais pour des idées noires) */
  const over = a => a.kind !== "idees_noires" && a.at <= cleared;
  const hit = alertsToSee(world, c, now).find(x => !x.seen && !over(x.alert))
    || activeAlerts(daysOf(world, c.id)).find(x => x.date <= today && gap(x.date, today) < RECENT_DAYS && !over(x.alert));
  if (hit) return { kind: "alerte", alert: { kind: hit.alert.kind, date: hit.date } };
  const p = pains.find(x => x.note.severe && (!painOver(x) || !x.follow.gestures.length));
  return p ? { kind: "douleur", pain: { zone: p.zone, score: p.note.score, date: p.note.date, ...(p.note.note ? { note: p.note.note } : {}) } } : null;
}

/**
 * Ce qui passe avant le reste dans la réponse à ce bilan : la semaine du bilan (`checkinCare`), ou ce qui est arrivé depuis,
 * jusqu'à maintenant. Le plus récent des deux ; un signe grave passe toujours avant une douleur.
 * @param {World} world @param {{ clientId:string, alerts?:any[], metrics?:any }} chk @param {number} now @returns {CheckinCare|null}
 */
export function checkinCareNow(world, chk, now) {
  const c = clientOf(world, chk.clientId), own = checkinCare(chk), cur = c ? careNow(world, c, now) : null;
  if (!own || !cur) return own || cur;
  if (own.kind !== cur.kind) return own.kind === "alerte" ? own : cur;
  const day = (/** @type {CheckinCare} */ x) => (x.kind === "alerte" ? x.alert.date : x.pain.date);
  return day(own) >= day(cur) ? own : cur;
}
