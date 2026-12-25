// @ts-check
/**
 * Changer de formule, et revenir (VC-09). Pur ; les commandes `setBilling` et `changeFormula` (commands.js) appellent ce module.
 * - Un forfait quitté pour une autre formule est gardé tel quel (`billing.pack`) : son compte, son prix, son début, ses paiements. Ce
 *   qui en est payé et pas fait reste écrit sur la fiche (`packRest`, lu par solde.js) tant que le coach ne l'a pas repris, reporté
 *   dans un nouveau, ou dit réglé. Son paiement corrigé ou supprimé entre-temps compte : remboursé, il n'en reste rien.
 * - Repris (`resumePack`), tout revient et rien n'est redemandé. Les séances faites entre-temps et pas payées s'en décomptent, tant
 *   qu'il en reste, au lieu d'être demandées à part. Déjà payées, ou comprises dans un abonnement, elles n'y touchent pas.
 * - Une formule prise par erreur (`freshFormula` : une semaine au plus, rien d'encaissé) peut être quittée comme si elle n'avait pas
 *   existé : ce qu'elle demandait ne l'est plus, et les séances faites depuis comptent dans la nouvelle.
 * - Chaque formule quittée laisse son prix, et l'abonnement sa prochaine échéance (`billing.was`) : y revenir propose les siens, pas le
 *   prix des autres élèves ni un mois demandé trop tôt (`dueBack`).
 */
import { setClient } from "../lib/store.js";
import { chargeAbsence, countSession, sessionCharge, waiveSession } from "./charges.js";
import { forfaitCounted, forfaitUnit, forfaitUsage } from "./forfait.js";
import { beforeSession, cents, familyOf, lastDue, missingIn, nextDueAfter, paidIn, payFor, paymentsOf, withoutPayments, withRests } from "./payments.js";
import { clientOf, countsForAgenda, dayKeyOf, daysOf, gap, isKey, isNum, logDays, logsOf, visitsOf, twinOf, todayOf, tzOf } from "./util.js";
import { arr } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Payment} Payment */
/** @typedef {import("../lib/types.js").Billing} Billing */
/** @typedef {import("../lib/types.js").PackLeft} PackLeft */
/** Une séance (`logId`) ou une absence (null) faite sous une formule ; `force` : le coach l'a notée, ou facturée, lui-même.
 * @typedef {{ date: string, logId: string|null, force: boolean }} Visit */
/** Formule prise par erreur : ce qu'elle demande, et ce qui a été fait depuis. @typedef {{ payments: Payment[], visits: Visit[], cents: number }} Fresh */

/** Une formule tout juste choisie peut être quittée comme si elle n'avait pas existé, pendant tant de jours. */
const FRESH_DAYS = 7;

/** Paiements du forfait commencé le `start`, et tout forfait encore à payer (son début a pu être corrigé depuis). @param {Client} c @param {string} start */
const packPays = (c, start) => paymentsOf(c).filter(p => { const f = payFor(c, p); return f.kind === "forfait" && (p.status !== "paye" || (!!f.of && f.of >= start)); });
/** Rien n'en est encaissé, avec tous ses restes. @param {Client} c @param {Payment} p */
const allOpen = (c, p) => familyOf(c, p).every(q => q.status !== "paye");
/** Séances que le forfait en cours a comptées, celles notées avant que l'app n'en garde la liste comprises (`sessionCharge`). @param {World} w @param {Client} c */
function packLogs(w, c) {
  const ids = arr(c.billing.counted), old = [];
  for (const e of logDays(daysOf(w, c.id))) {
    if (e.key < c.billing.start) break;
    for (const l of logsOf(e.day)) { const ch = ids.includes(l.id) ? null : sessionCharge(c, l, e.key); if (ch && ch.by === "forfait") old.push(l.id); }
  }
  return [...old.reverse(), ...ids];
}

/**
 * Le forfait en cours, tel qu'il est gardé quand le coach le quitte ; null : rien n'y a été fait ni payé, ou pas un forfait.
 * @param {World} w @param {Client} c @param {string} today @returns {PackLeft|null}
 */
export function keepPack(w, c, today) {
  const b = c.billing, u = forfaitUsage(b), start = isKey(b.start) ? b.start : today, pays = u ? packPays(c, start).map(p => p.id) : [];
  if (!u || (!u.used && !pays.length)) return null;
  const { absences } = forfaitCounted(b), counted = packLogs(w, c), carried = Number.isInteger(b.carried) && /** @type {number} */ (b.carried) > 0 ? b.carried : 0;
  return { on: today, price: isNum(b.price) ? b.price : 0, start, total: u.total, used: u.used, ...(carried ? { carried } : {}), ...(absences.length ? { absences } : {}),
    ...(counted.length ? { counted } : {}), ...(pays.length ? { pays } : {}), ...(isKey(b.nextDue) ? { nextDue: b.nextDue } : {}) };
}

/**
 * Le forfait que l'élève a quitté pour une autre formule ; null : aucun, ou il est au forfait. Monde d'avant VC-09 : le compte y était
 * resté sans que rien le dise ; son prix et son début sont ceux de son dernier paiement (sans paiement, on ne sait pas : null).
 * @param {Client|null|undefined} c @returns {PackLeft|null}
 */
export function packOf(c) {
  const b = c && c.billing;
  if (!c || !b || b.formula === "forfait") return null;
  const k = b.pack;
  if (k) return isKey(k.on) && isKey(k.start) && isNum(k.total) && k.total > 0 && isNum(k.used) ? k : null;
  const last = paymentsOf(c).map(p => payFor(c, p)).filter(f => f.kind === "forfait" && isKey(f.of)).map(f => /** @type {string} */ (f.of)).sort().pop();
  if (!last || !(isNum(b.sessionsTotal) && b.sessionsTotal > 0) || !isNum(b.sessionsUsed) || b.sessionsUsed >= b.sessionsTotal) return null;
  const mine = packPays(c, last);
  return { on: isKey(b.start) && b.start > last ? b.start : last, price: mine.reduce((n, p) => n + cents(p.amount), 0) / 100, start: last, total: Math.round(b.sessionsTotal), used: Math.max(0, Math.round(b.sessionsUsed)), pays: mine.map(p => p.id) };
}

/** Le forfait gardé, lu comme un forfait en cours (`forfaitUsage`, `forfaitUnit`). @param {PackLeft} k @returns {any} */
export const packBilling = k => ({ formula: "forfait", price: k.price, sessionsTotal: k.total, sessionsUsed: k.used, carried: k.carried, absences: k.absences });
/** De quoi lire le compte de son forfait, en cours ou gardé (`forfaitUsage`). @param {Client|null|undefined} c @returns {any} */
export const forfaitOf = c => { const k = packOf(c); return k ? packBilling(k) : c && c.billing; };

/**
 * L'argent du forfait quitté, en centimes : `paid` encaissé, `owed` encore à payer ; `noted` : le coach avait noté son paiement.
 * @param {Client|null|undefined} c @returns {{ paid: number, owed: number, noted: boolean }}
 */
export function packMoney(c) {
  const k = packOf(c), ids = arr(k && k.pays), list = paymentsOf(c), mine = [...new Set(ids.flatMap(id => withRests(list, id)))];
  return { paid: paidIn(mine), owed: missingIn(mine), noted: ids.length > 0 };
}
/**
 * Du forfait quitté, ce qui est payé et pas fait : `n` séances, `cents` à son prix, `owed` ce qui en reste à payer. Paiement corrigé ou
 * supprimé depuis (l'élève a été remboursé) : ce que ça paie encore. null : rien. @param {Client|null|undefined} c
 * @returns {{ n: number, cents: number, owed: number }|null}
 */
export function packRest(c) {
  const k = packOf(c), left = k ? Math.max(0, k.total - k.used) : 0;
  if (!k || !left) return null;
  const unit = Math.round(forfaitUnit(packBilling(k)) * 100), { paid, owed, noted } = packMoney(c);
  if (owed || !noted || !unit) return { n: left, cents: unit * left, owed };
  const worth = paid + (k.carried || 0) * unit - k.used * unit, n = Math.min(left, Math.round(worth / unit));
  return n > 0 ? { n, cents: n === left ? unit * left : worth, owed: 0 } : null;
}

/**
 * De retour à l'abonnement, sa prochaine échéance : celle qu'il avait en le quittant, si elle est encore à venir et que le mois d'avant
 * n'a pas été rendu depuis ; sinon la suivante du dernier mois noté (`lastDue`). `last` : ce mois-là, « » : aucun. null : rien à reprendre.
 * @param {Client|null|undefined} c @param {string} today @returns {{ last: string, next: string }|null}
 */
export function dueBack(c, today) {
  const m = c && c.billing && c.billing.was && c.billing.was.mensuel, noted = lastDue(c, today);
  const kept = !!m && isKey(m.nextDue) && m.nextDue >= today && (!m.last || paymentsOf(c).some(p => { const f = payFor(c, p); return f.kind === "abonnement" && f.of === m.last; }));
  return kept ? { last: noted ? noted.last : "", next: /** @type {string} */ (m.nextDue) } : noted;
}
/**
 * Ce que l'élève garde de la formule qu'il quitte, pour y revenir : son prix, son début, et la prochaine échéance de l'abonnement.
 * @param {Client} c @param {string} today @returns {Billing["was"]}
 */
export function formulaWas(c, today) {
  const b = c.billing, noted = lastDue(c, today);
  if (!(cents(b.price) > 0)) return b.was;
  return { ...b.was, [b.formula]: { price: b.price, start: b.start, ...(b.formula === "mensuel" && isKey(b.nextDue) ? { nextDue: b.nextDue, ...(noted ? { last: noted.last } : {}) } : {}) } };
}
/** La même facturation avec ces souvenirs-là : jamais celui de la formule en cours. @param {Billing} b @param {Billing["was"]} was @returns {Billing} */
export function withWas(b, was) {
  const { was: old, ...rest } = b, { [b.formula]: now, ...left } = was || {};
  return { ...rest, ...(Object.keys(left).length ? { was: left } : {}) };
}

/**
 * Séances et absences demandées une par une et pas payées du tout, après le `from` : chacune avec ses paiements.
 * @param {World} w @param {Client} c @param {(of: string) => boolean} from @returns {(Visit & { ids: string[] })[]}
 */
function openVisits(w, c, from) {
  /** @type {Map<string, Visit & { ids: string[] }>} */
  const out = new Map();
  /** @type {Set<string>} */
  const live = new Set();
  for (const e of logDays(daysOf(w, c.id))) for (const l of logsOf(e.day)) live.add(l.id);
  for (const p of paymentsOf(c)) {
    const f = payFor(c, p), logId = f.kind === "seance" && p.logId && live.has(p.logId) ? p.logId : null;
    if (!f.of || !from(f.of) || !(logId || f.kind === "absence") || beforeSession(p) || !allOpen(c, p)) continue;
    const key = logId || f.of, v = out.get(key) || { date: f.of, logId, force: true, ids: [] };
    v.ids.push(p.id);
    out.set(key, v);
  }
  return [...out.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
/** Un abonnement, payé ou demandé, comprend-il ce jour-là ? @param {Client} c @param {string} date */
const inMonth = (c, date) => paymentsOf(c).some(p => { const f = payFor(c, p); return f.kind === "abonnement" && !!f.of && f.of <= date && date < nextDueAfter(f.of, Number(f.of.slice(8, 10))); });
/**
 * Séances finies depuis le `from` que rien n'a comptées ni payées, sans celles que le coach a choisi de ne pas compter. `since` : plus
 * loin encore, celles notées après coup, une fois la formule changée (le coach les note, l'élève les dit en retard).
 * @param {World} w @param {Client} c @param {string} from @param {string} [since] @returns {Visit[]}
 */
function freeVisits(w, c, from, since = from) {
  const b = c.billing, k = b.pack, no = new Set([...arr(b.counted), ...arr(b.countedBefore), ...arr(b.waived), ...arr(k && k.counted), ...paymentsOf(c).map(p => p.logId)]);
  const late = (/** @type {import("../lib/types.js").SessionLog} */ l) => l.by === "coach" || (isNum(l.late) && dayKeyOf(l.late, tzOf(c)) >= from);
  /** @type {Visit[]} */
  const out = [];
  for (const e of logDays(daysOf(w, c.id))) {
    if (e.key < from && e.key < since) break;
    for (const l of visitsOf(e.day)) if (l.status !== "en_cours" && countsForAgenda(l) && !no.has(l.id) && !no.has((twinOf(e.day, l) || l).id) && (e.key >= from || late(l))) out.push({ date: e.key, logId: l.id, force: l.by === "coach" });
  }
  return out.reverse();
}

/**
 * Formule prise par erreur : commencée il y a une semaine au plus, et rien n'en est encaissé. Ce qu'elle demande (son abonnement, son
 * forfait, ses séances), et ce qui a été fait depuis (rien, parfois). null : trop ancienne, déjà payée, ou son compte écrit à la main.
 * `to` : la formule à laquelle le coach revient ; une séance notée après coup, au mois, est de celle-là si elle est d'après son début.
 * @param {World} w @param {Client|null|undefined} c @param {number} now @param {string} [to] @returns {Fresh|null}
 */
export function freshFormula(w, c, now, to = "") {
  const b = c && c.billing, today = c ? todayOf(c, now) : "";
  if (!c || !b || !isKey(b.start) || b.start > today || gap(b.start, today) > FRESH_DAYS) return null;
  const own = (/** @type {string} */ kind) => paymentsOf(c).filter(p => { const f = payFor(c, p); return f.kind === kind && !!f.of && f.of >= b.start; });
  const was = to === "seance" && b.was && b.was.seance && isKey(b.was.seance.start) ? b.was.seance.start : b.start;
  /** @type {Fresh} */
  let out = { payments: [], visits: [], cents: 0 };
  if (b.formula === "seance") {
    const visits = openVisits(w, c, of => of >= b.start), ids = new Set(visits.flatMap(v => v.ids));
    out = { payments: paymentsOf(c).filter(p => ids.has(p.id)), visits, cents: 0 };
  } else if (b.formula === "mensuel") out = { payments: own("abonnement"), visits: freeVisits(w, c, b.start, was), cents: 0 };
  else if (b.formula === "forfait") {
    const n = forfaitCounted(b), counted = arr(b.counted), visits = n.absences.map(date => /** @type {Visit} */ ({ date, logId: null, force: true }));
    for (const e of logDays(daysOf(w, c.id))) for (const l of logsOf(e.day)) if (counted.includes(l.id)) visits.push({ date: e.key, logId: l.id, force: l.by === "coach" });
    if (n.used !== visits.length || b.carried) return null;
    out = { payments: own("forfait"), visits: visits.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)), cents: 0 };
  }
  if (out.payments.some(p => p.status === "paye" || !allOpen(c, p))) return null;
  return { ...out, cents: out.payments.reduce((n, p) => n + cents(p.amount), 0) };
}

/** La formule d'avant, sans rien de ce que celle-ci demandait ni comptait (`freshFormula`). @param {World} w @param {string} clientId @param {Fresh} f @returns {World} */
export const forgetFormula = (w, clientId, f) => setClient(w, clientId, x => {
  const { counted, absences, ...b } = x.billing, gone = new Set(f.payments.map(p => p.id));
  return { ...x, billing: { ...b, ...(b.formula === "forfait" ? { sessionsUsed: 0 } : { ...(counted ? { counted } : {}), ...(absences ? { absences } : {}) }), payments: withoutPayments(arr(b.payments), gone) } };
});

/**
 * Ce qui a été fait compte dans la formule en cours : décompté du forfait, ou en attente à la séance ; au mois, rien.
 * @param {World} w @param {string} clientId @param {Visit[]} visits @param {number} now @returns {World}
 */
export const recount = (w, clientId, visits, now) => visits.reduce((n, v) => (v.logId ? countSession(n, clientId, v.date, v.logId, now, { force: v.force }) : chargeAbsence(n, clientId, v.date, now)), w);

/** Demandée à part depuis que le forfait est quitté, même pour un jour d'avant (notée après coup) : elle en serait. @param {PackLeft} k */
const since = k => (/** @type {string} */ of) => of > k.start || of >= k.on;

/**
 * Le forfait quitté reprend où il en était : son compte, son prix, son début ; rien n'est redemandé. Les séances et les absences
 * demandées entre-temps, et pas payées, s'en décomptent, la plus ancienne d'abord, dans la limite de ce qui lui reste. `undo` : la
 * formule qu'il remplace était une erreur (`freshFormula`), son abonnement n'est plus demandé. Séances faites entre-temps au mois :
 * décomptées si aucun abonnement ne les comprend. Aucun forfait gardé : même monde.
 * @param {World} w @param {string} clientId @param {number} now @param {{ undo?: boolean }} [o] @returns {World}
 */
export function resumePack(w, clientId, now, o = {}) {
  const c = clientOf(w, clientId), k = packOf(c);
  if (!c || !k) return w;
  const fresh = o.undo && c.billing.formula === "mensuel" ? freshFormula(w, c, now) : null, room = Math.max(0, k.total - k.used);
  const asked = openVisits(w, c, since(k)).slice(0, room), gone = new Set([...asked.flatMap(v => v.ids), ...(fresh ? fresh.payments.map(p => p.id) : [])]);
  const n = setClient(w, c.id, x => {
    const { pack, nextDue, dueDay, dueBefore, counted, absences, absencesBefore, countedBefore, carried, ...b } = x.billing, due = isKey(k.nextDue) ? /** @type {string} */ (k.nextDue) : "";
    const days = arr(absencesBefore).filter(d => !arr(k.absences).includes(d)), logs = arr(countedBefore).filter(id => !arr(k.counted).includes(id));
    return { ...x, billing: { ...b, formula: "forfait", price: k.price, start: k.start, sessionsTotal: k.total, sessionsUsed: k.used, ...(k.carried ? { carried: k.carried } : {}),
      ...(arr(k.absences).length ? { absences: k.absences } : {}), ...(arr(k.counted).length ? { counted: k.counted } : {}), ...(days.length ? { absencesBefore: days } : {}), ...(logs.length ? { countedBefore: logs } : {}),
      ...(due ? { nextDue: due, dueDay: Number(due.slice(8, 10)) } : {}),
      payments: withoutPayments(arr(b.payments), gone) } };
  });
  // Un forfait d'avant VC-09 ne dit pas toutes ses séances : celles d'avant son départ y sont peut-être déjà.
  const back = /** @type {Client} */ (clientOf(n, c.id)), free = freeVisits(n, { ...back, billing: { ...back.billing, pack: k } }, k.on, c.billing.pack ? k.start : k.on).filter(v => !asked.some(a => a.logId === v.logId));
  // Comprises dans un abonnement : jamais décomptées, ni rendues au forfait si elles sont retirées.
  const paid = free.filter(v => inMonth(back, v.date));
  return recount(paid.reduce((y, v) => waiveSession(y, c.id, /** @type {string} */ (v.logId)), n), c.id, [...asked, ...free.filter(v => !paid.includes(v))], now);
}

/**
 * Ce que donnera `resumePack`, pour le dire avant : l'élève après (`after`), les séances et les absences faites depuis qui s'en
 * décomptent, et ce qui n'est plus demandé pour elles (`dropped`, centimes) ; à part, celles qui sont déjà payées (`paid`), celles qui n'y
 * rentrent plus (`open`, `openCents`) et celles d'un abonnement (`month`), dont `asked` reste à payer ; `owed` : ce qui reste à payer du
 * forfait. null : rien à reprendre. @param {World} w @param {Client} c @param {number} now @param {{ undo?: boolean }} [o]
 */
export function resumePlan(w, c, now, o = {}) {
  const k = packOf(c), n = resumePack(w, c.id, now, o), after = clientOf(n, c.id);
  if (!k || !after || n === w) return null;
  const ids = new Set(paymentsOf(after).map(p => p.id)), b = after.billing, absences = arr(b.absences).length - arr(k.absences).length;
  const visit = (/** @type {Payment} */ p) => p.logId || p.of, apart = paymentsOf(after).filter(p => { const f = payFor(after, p); return !p.kept && (p.logId ? f.kind === "seance" : f.kind === "absence") && !!f.of && since(k)(f.of); });
  const cash = new Set(apart.filter(p => p.status === "paye").map(visit)), open = apart.filter(p => p.status !== "paye" && !cash.has(visit(p)));
  return { after, absences, sessions: Math.max(0, (b.sessionsUsed || 0) - k.used - absences), paid: cash.size, open: new Set(open.map(visit)).size, openCents: open.reduce((s, p) => s + cents(p.amount), 0),
    dropped: paymentsOf(c).filter(p => !ids.has(p.id) && payFor(c, p).kind !== "abonnement").reduce((s, p) => s + cents(p.amount), 0), owed: packMoney(c).owed,
    month: arr(b.waived).filter(id => !arr(c.billing.waived).includes(id)).length, asked: missingIn(paymentsOf(after).filter(p => p.status !== "paye" && payFor(after, p).kind === "abonnement")) };
}

/** Forfait quitté dit réglé (rendu, ou fait autrement) : plus rien n'en est gardé. Aucun : même monde. @param {World} w @param {string} clientId @returns {World} */
export function settlePack(w, clientId) {
  const c = clientOf(w, clientId);
  if (!c || !packOf(c)) return w;
  return setClient(w, c.id, x => { const { pack, sessionsTotal, sessionsUsed, ...b } = x.billing; return { ...x, billing: b }; });
}
