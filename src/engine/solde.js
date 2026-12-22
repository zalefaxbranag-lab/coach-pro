// @ts-check
/**
 * Argent : ce qui se dit au coach avant un geste. Pur : l'heure arrive en argument.
 * - Ce qu'il doit encore à un élève (RC-09) : déjà payé, pas encore fait. L'app ne rembourse rien et ne déduit rien d'une autre
 *   formule : elle le dit, avant de terminer le suivi, de changer de formule ou de retirer une invitation, et sur la carte d'un
 *   élève qui arrête de lui-même. Le même calcul et les mêmes mots partout.
 * - Pourquoi aucun rappel d'argent ne part pour l'instant (RC-07) : un signe grave que le coach n'a pas encore vu.
 */
import { eur, plural, joinFr } from "../lib/format.js";
import { todayOf, isKey, dayWord } from "./util.js";
import { shownName } from "./names.js";
import { alertTitle } from "./alerts.js";
import { alertsToSee } from "./subjects.js";
import { cents, paymentsOf, payFor, onDueDay } from "./payments.js";
import { beforeSession, missingIn, paidIn, waitingSessions } from "./payments.js";
import { forfaitUsage, forfaitUnit } from "./forfait.js";
import { packRest } from "./formule.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Payment} Payment */
/**
 * `months` : abonnements payés d'avance (échéance pas encore atteinte, ou suspendue par une pause) ; `sessions` : séances
 * payées d'avance, ou retirées après avoir été payées ; `pack` : séances restantes du forfait, en cours ou quitté pour une autre
 * formule (`packRest`, VC-09), `cents` à son prix, `owed` ce qui en reste à payer. `part` : de ces mois, de ces séances, combien ne sont
 * payés qu'en partie (V5C-02) ; absent s'il n'y en a pas. Montants en centimes.
 * @typedef {{ n:number, cents:number, part?:number }} Ahead
 * @typedef {{ months: Ahead, sessions: Ahead, pack: { n:number, cents:number, owed:number } }} Prepaid
 */

/**
 * Ce qu'un élève a déjà payé et qui n'est pas encore fait ; null : rien.
 * @param {Client|null|undefined} c @param {number} now @returns {Prepaid|null}
 */
export function prepaidOf(c, now) {
  const b = c && c.billing;
  if (!c || !b) return null;
  const today = todayOf(c, now), paid = paymentsOf(c).filter(p => p.status === "paye");
  const sum = (/** @type {Payment[]} */ l) => l.reduce((n, p) => n + cents(p.amount), 0);
  // Un mois payé en deux fois est un seul mois ; suspendu par une pause, il n'a plus d'échéance (`paidAhead`).
  const months = paid.map(p => ({ p, f: payFor(c, p) })).filter(({ p, f }) => (f.kind === "abonnement" ? !isKey(f.of) || /** @type {string} */ (f.of) > today : f.kind === "libre" && p.date > today && b.formula === "mensuel" && onDueDay(b, p.date)));
  const groups = waitingSessions(c).filter(g => paidIn(g) > 0), waiting = groups.map(paidIn), short = groups.filter(g => missingIn(g) > 0).length; // payée en plusieurs fois, une séance d'avance est UNE séance
  const u = forfaitUsage(b), left = u ? u.left : 0, kept = u ? null : packRest(c);
  const owed = left ? sum(paymentsOf(c).filter(p => p.status !== "paye" && payFor(c, p).kind === "forfait")) : 0;
  const keys = [...new Set(months.map(({ p, f }) => f.of || p.restOf || p.id))], open = paymentsOf(c).filter(p => p.status !== "paye" && payFor(c, p).kind === "abonnement");
  const part = keys.filter(k => open.some(p => payFor(c, p).of === k) || months.some(({ p, f }) => !f.of && p.id === k && cents(p.owing) > 0)).length;
  /** @type {Prepaid} */
  const out = {
    months: { n: keys.length, cents: sum(months.map(x => x.p)), ...(part ? { part } : {}) },
    sessions: { n: waiting.length, cents: waiting.reduce((n, x) => n + x, 0), ...(short ? { part: short } : {}) },
    pack: kept || { n: left, cents: Math.round(forfaitUnit(b) * left * 100), owed },
  };
  return out.months.n || out.sessions.n || out.pack.n ? out : null;
}

/**
 * De ce qui est payé d'avance, ce que plus rien ne va faire : tout, une fois le suivi terminé ; sinon les mois d'avance d'un
 * élève passé à une autre formule, les séances d'avance d'un élève passé au mois, ou ce qui reste d'un forfait quitté (VC-09). La
 * fiche le garde écrit tant que le coach n'a rien réglé (paiement supprimé ou corrigé, forfait repris ou dit réglé). null : rien.
 * @param {Client|null|undefined} c @param {number} now @returns {Prepaid|null}
 */
export function strandedOf(c, now) {
  const p = prepaidOf(c, now), none = { n: 0, cents: 0 };
  if (!c || !p || c.status === "termine") return p;
  const f = c.billing.formula, out = { months: f === "mensuel" ? none : p.months, sessions: f === "seance" ? none : p.sessions, pack: f === "forfait" ? { ...none, owed: 0 } : p.pack };
  return out.months.n || out.sessions.n || out.pack.n ? out : null;
}

/**
 * En une phrase : « Déjà payé, pas encore fait : 3 mois (450 €). », « … : 7 séances de son forfait (315 €). » Forfait pas encore
 * payé, ou pas en entier : « Il reste 7 séances à son forfait, et 480 € à payer. » Un versement arrêté au milieu d'un mois : « 3 mois, dont
 * 1 payé en partie (500 €) » (V5C-02). « » : rien.
 * @param {Prepaid|null} p
 */
export function prepaidText(p) {
  if (!p) return "";
  const of = (/** @type {number} */ c) => (c > 0 ? ` (${eur(c / 100)})` : ""), { months, sessions, pack } = p;
  // Un mois, une séance payés en partie : dits tels quels, jamais comptés comme payés.
  const part = (/** @type {Ahead} */ x, /** @type {string} */ e) => (!x.part ? "" : x.part === x.n ? `, payé${e}${x.n > 1 ? "s" : ""} en partie` : `, dont ${x.part} payé${e}${x.part > 1 ? "s" : ""} en partie`);
  const done = [months.n ? `${months.n} mois${part(months, "")}${of(months.cents)}` : "", sessions.n ? `${plural(sessions.n, "séance")}${part(sessions, "e")}${of(sessions.cents)}` : "", pack.n && !pack.owed ? `${plural(pack.n, "séance")} de son forfait${of(pack.cents)}` : ""].filter(Boolean);
  return [done.length ? `Déjà payé, pas encore fait : ${joinFr(done)}.` : "", pack.n && pack.owed ? `Il reste ${plural(pack.n, "séance")} à son forfait, et ${eur(pack.owed / 100)} à payer.` : ""].filter(Boolean).join(" ");
}

/**
 * L'inverse : demandé, et pas encore dû (un reste pour un mois pas commencé, ce qui manque à une séance d'avance pas encore faite).
 * Terminer le suivi ou changer de formule ne l'efface pas : à dire avant. En centimes.
 * @param {Client|null|undefined} c @param {number} now @returns {{ months: number, sessions: number }}
 */
export function askedEarly(c, now) {
  const open = c && c.billing ? paymentsOf(c).filter(p => p.status !== "paye") : [], today = c ? todayOf(c, now) : "";
  const sum = (/** @type {Payment[]} */ l) => l.reduce((n, p) => n + cents(p.amount), 0);
  return { months: sum(open.filter(p => { const f = payFor(c, p); return f.kind === "abonnement" && !!f.of && f.of > today; })), sessions: sum(open.filter(beforeSession)) };
}
/** « 25 € sont pour une séance pas encore faite : supprime ce paiement si tu ne le demandes plus. » « » : rien. @param {ReturnType<typeof askedEarly>} e */
export function askedEarlyText(e) {
  const of = (/** @type {number} */ n, /** @type {string} */ what) => (n ? [`${eur(n / 100)} ${n < 200 ? "est" : "sont"} pour ${what} pas encore ${what === "un mois" ? "commencé" : "faite"}`] : []);
  const l = [...of(e.months, "un mois"), ...of(e.sessions, "une séance")];
  return l.length ? `${joinFr(l)} : supprime ${l.length > 1 ? "ces paiements si tu ne les" : "ce paiement si tu ne le"} demandes plus.` : "";
}

/**
 * Pourquoi aucune relance d'argent ne part à cet élève pour l'instant (RC-07) : « Thomas a signalé un malaise : prends d'abord
 * des nouvelles. » « » : rien ne l'empêche. La règle est celle de la file (`alertUnseen`), partout où un rappel peut partir.
 * @param {World} world @param {Client} c @param {number} now
 */
export function careFirst(world, c, now) {
  const x = alertsToSee(world, c, now).find(a => !a.seen);
  if (!x) return "";
  const today = todayOf(c, now);
  return `${alertTitle(x.alert.kind, shownName(world, c) || "Ton élève")}${x.date === today ? "" : ` ${dayWord(x.date, today)}`} : prends d'abord des nouvelles.`;
}
