// @ts-check
/**
 * Argent : les mois d'abonnement déjà payés, ou demandés, à partir de la prochaine échéance (V5C-02, V5C-03). Un versement règle
 * plusieurs mois et peut s'arrêter au milieu du dernier : la fiche, « Formule et tarif » et le message lisent la même liste, mois par
 * mois, au centime. Un mois dont il reste quelque chose à payer n'est jamais « déjà payé ». Pur.
 */
import { cap, eur, joinFr } from "../lib/format.js";
import { fmtDM } from "../lib/dates.js";
import { isKey, shift } from "./util.js";
import { cents, dueCovered, duePaid, dueLeft, dueDayOf, nextDueAfter, paidAhead, payFor, paymentsOf, moisOf, deMoisOf } from "./payments.js";
import { dueSuspended, monthlyDues, nextAskedDue, paidWhileOff } from "./pause.js";

/** @typedef {import("../lib/types.js").Client} Client */
/**
 * Un mois qui a déjà son paiement : `key` son échéance, `left` ce qu'il en reste à payer (centimes), `paid` payé, au moins en partie.
 * @typedef {{ key: string, left: number, paid: boolean }} MonthPaid
 */

/**
 * Les mois qui ont déjà leur paiement, de la prochaine échéance (`nextDue`) au dernier payé d'avance, dans l'ordre. Une échéance que
 * la pause suspend n'en est pas : son paiement compte pour la première demandée après elle (`paidAhead`, puis `paidWhileOff`, dans
 * l'ordre où `syncBilling` les prendra). Autre formule, sans échéance : aucun. @param {Client|null|undefined} c @returns {MonthPaid[]}
 */
export function monthsAhead(c) {
  const b = c && c.billing;
  if (!c || !b || b.formula !== "mensuel" || !isKey(b.nextDue)) return [];
  const day = dueDayOf(b), asked = nextAskedDue(c), later = [...paidAhead(c).map(p => cents(p.owing)), ...paidWhileOff(c).map(k => dueLeft(c, k))];
  const last = paymentsOf(c).reduce((m, p) => { const f = payFor(c, p); return (f.kind === "abonnement" || f.kind === "libre") && f.of && f.of > m ? f.of : m; }, "");
  /** @type {MonthPaid[]} */
  const out = [];
  for (let k = /** @type {string} */ (b.nextDue), i = 0; i < 60 && (k <= last || (!!asked && k < asked)); k = nextDueAfter(k, day), i++) {
    if (dueSuspended(c, k)) continue;
    if (dueCovered(c, k)) out.push({ key: k, left: dueLeft(c, k), paid: duePaid(c, k) });
    else if (later.length) out.push({ key: k, left: /** @type {number} */ (later.shift()), paid: true });
  }
  return out;
}

/** Mois sans paiement retrouvés au plus (les plus récents). */
const MAX_MISSING = 12;
/** Ce que le coach a offert, au moment de mettre le prix (`billing.offered` : le jour de l'échéance, ou le début du forfait). @param {any} b @returns {string[]} */
export const offeredOf = b => (b && Array.isArray(b.offered) ? b.offered : []).filter(isKey);
/**
 * Les mois d'abonnement déjà commencés et restés sans paiement, du plus ancien au plus récent (RC1-01) : sans prix, l'échéance avançait
 * sans rien demander. Ni un mois suspendu par une pause, ni un mois offert. Avant l'arrivée, ou suivi terminé : aucun. Le prix peut
 * encore être vide. @param {Client|null|undefined} c @param {string} today @returns {string[]}
 */
export function missingMonths(c, today) {
  const b = c && c.billing;
  if (!c || !b || b.formula !== "mensuel" || !isKey(b.nextDue) || c.status === "termine") return [];
  const eve = shift(/** @type {string} */ (b.nextDue), -1), gone = offeredOf(b), priced = cents(b.price) > 0 ? c : { ...c, billing: { ...b, price: 1 } };
  return monthlyDues(priced, shift(today, -366), eve < today ? eve : today).filter(k => !dueSuspended(c, k) && !gone.includes(k)).slice(-MAX_MISSING);
}

/** Mois payés nommés un par un ; au-delà, leur nombre. */
const MAX_MONTHS = 3;
/**
 * Où en sont les mois qui ont déjà leur paiement (`monthsAhead`), au centime (V5C-02) : « Celle du 28 déc. est déjà payée. », « …est
 * payée en partie : il reste 50 € à payer. » ; plusieurs : « Il reste 100 € à payer pour février ; décembre et janvier sont déjà
 * payés. » Un mois dont il reste quelque chose n'est jamais dit payé. « » : aucun. @param {MonthPaid[]} list
 */
export function monthsText(list) {
  const owed = list.filter(m => m.left > 0), full = list.filter(m => !m.left), one = list.length === 1 ? list[0] : null;
  if (one) return `Celle du ${fmtDM(one.key)} est ${!one.left ? "déjà payée." : `${one.paid ? "payée en partie : il reste" : "déjà demandée :"} ${eur(one.left / 100)} à payer.`}`;
  const all = joinFr(full.map(m => moisOf(m.key)));
  const done = !full.length ? "" : full.length === 1 ? `${all} est déjà payé` : full.length <= MAX_MONTHS ? `${all} sont déjà payés`
    : owed.length ? `les ${full.length} autres mois d'avance sont payés` : `${deMoisOf(full[0].key)} à ${moisOf(full[full.length - 1].key)}, tout est déjà payé`;
  return [owed.length ? `Il reste ${joinFr(owed.map(m => `${eur(m.left / 100)} à payer pour ${moisOf(m.key)}`))}` : "", done && !owed.length ? cap(done) : done].filter(Boolean).join(" ; ") + (list.length ? "." : "");
}
