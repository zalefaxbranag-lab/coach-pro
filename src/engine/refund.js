// @ts-check
/**
 * Ce qu'une séance notée a coûté, et de quoi le rendre quand elle est retirée (retrait.js).
 *
 * POINT D'ACCROCHE. Le lot argent écrit ces deux fonctions dans src/engine/charges.js, avec les mêmes noms, les mêmes
 * arguments et la même réponse, sur sa facturation complète (séances comptées une à une, forfait renouvelé entre-temps,
 * paiement partiel, absence remplacée). À la fusion : ce fichier s'en va, et `retrait.js` comme `index.js` les prennent dans
 * « ./charges.js ». D'ici là, la facturation d'aujourd'hui : un paiement `pay_<séance>` à la séance, un compte au forfait.
 */
import { setClient } from "../lib/store.js";
import { clientOf, daysOf, logDays, logsOf, isKey, isNum } from "./util.js";
import { arr } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Payment} Payment */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/**
 * `forfait` : décomptée du forfait en cours ; `avant` : d'un forfait renouvelé depuis ; `paiement` : facturée à la séance
 * (`amount` en €, dont `cashed` déjà encaissés). @typedef {{ by:'forfait'|'avant'|'paiement', paid:boolean, amount:number, cashed:number, payments:Payment[] }} SessionCharge
 */

/** @param {Payment[]} list montant total, au centime */
const sum = list => list.reduce((n, p) => n + Math.round((isNum(p.amount) ? p.amount : 0) * 100), 0) / 100;

/**
 * Ce qu'une séance notée a coûté, donc ce que `releaseSession` rendrait ; null : rien.
 * @param {Client|null|undefined} c @param {SessionLog|null|undefined} log @param {string} date jour de la séance
 * @returns {SessionCharge|null}
 */
export function sessionCharge(c, log, date) {
  const b = c && c.billing;
  if (!b || !log) return null;
  const pays = arr(b.payments).filter(p => p && p.id === `pay_${log.id}`), cashed = pays.filter(p => p.status === "paye");
  if (pays.length) return { by: "paiement", paid: cashed.length > 0, amount: sum(pays), cashed: sum(cashed), payments: pays };
  const counted = log.by === "coach" && b.formula === "forfait" && isNum(b.sessionsUsed) && b.sessionsUsed > 0 && isKey(date) && !(isKey(b.start) && date < b.start);
  return counted ? { by: "forfait", paid: false, amount: 0, cashed: 0, payments: [] } : null;
}

/**
 * Rend ce qu'une séance notée avait coûté. À appeler AVANT de retirer son journal. Une séance de moins au compte du forfait,
 * ou son paiement « en attente » retiré. Un paiement déjà encaissé n'est JAMAIS effacé : cet argent a été reçu, c'est au
 * coach de le rendre et de supprimer le paiement lui-même. Rien de compté : même monde.
 * @param {World} w @param {string} clientId @param {string} logId @returns {World}
 */
export function releaseSession(w, clientId, logId) {
  const c = clientOf(w, clientId);
  /** @type {{ date:string, log:SessionLog }|null} */
  let f = null;
  if (c) for (const e of logDays(daysOf(w, c.id))) { const log = logsOf(e.day).find(l => l.id === logId); if (log) { f = { date: e.key, log }; break; } }
  const ch = c && f ? sessionCharge(c, f.log, f.date) : null;
  if (!c || !ch) return w;
  if (ch.by === "forfait") return setClient(w, c.id, x => ({ ...x, billing: { ...x.billing, sessionsUsed: Math.max(0, (x.billing.sessionsUsed || 0) - 1) } }));
  const drop = new Set(ch.payments.filter(p => p.status !== "paye").map(p => p.id));
  return drop.size ? setClient(w, c.id, x => ({ ...x, billing: { ...x.billing, payments: arr(x.billing.payments).filter(p => !(p && drop.has(p.id))) } })) : w;
}
