// @ts-check
/**
 * Ce que coûte une séance ou une absence, et ce qu'un élève a à payer. Pur (monde → monde, ou lecture) ; appelé par
 * commands.js, la file, Activité et la fiche, pour qu'ils disent tous la même chose.
 *
 * Une séance, un seul décompte, un seul paiement (C01, C04) :
 * - `countSession` : une séance faite se décompte du forfait, ou devient un paiement « en attente » à la séance. Notée par
 *   le coach : toujours. Terminée par l'élève dans son app : toute seule à distance ; en présentiel et en hybride, seulement
 *   les jours prévus avec le coach (`countsAlone`) : une séance faite en plus, sans lui, ne se facture pas toute seule.
 *   Arrêtée en route, elle ne compte pas toute seule non plus : la fiche la montre (`uncountedSessions`), le coach la compte
 *   ou l'offre (`waiveSession`).
 * - `releaseSession` : rend ce qu'une séance avait coûté quand elle est retirée (notée par erreur) ou rouverte ;
 *   `sessionCharge` dit avant ce qui sera rendu. Un paiement déjà encaissé n'est jamais effacé.
 * - `chargeAbsence` / `releaseAbsence` : une absence compte une fois par date, même remise dans la file, même après un
 *   renouvellement ; « Remettre » la rend (un paiement déjà encaissé reste noté). Une séance notée ce jour-là prend sa place.
 * - Payée, puis retirée ou remise : l'argent reste, et vaut pour ce jour-là s'il est noté de nouveau, sinon pour la séance suivante
 *   (`holdDay`). Payée en partie : ce qui manquait n'est plus demandé, mais il l'est avec elle (RC-03).
 * - `receivedFor` : à la séance, l'argent déjà reçu (d'avance, le jour même, ou d'une séance retirée) règle la séance : jamais
 *   redemandé (RC-10). Une séance d'avance payée en plusieurs fois est UNE séance : elle la prend en entier, ce qui est payé
 *   comme ce qui en manque, et le rend tel quel si elle est retirée (VC-02, VC-03).
 * - Forfait quitté pour une autre formule (formule.js, VC-09) : une séance ou une absence qu'il avait comptée, retirée depuis, lui
 *   revient (`backToPack`), comme s'il était en cours.
 * - `tidyMoney` : à chaque synchronisation, une séance qui n'existe plus rend ce qu'elle avait coûté.
 *
 * Ce qui est à payer (C05, paiement partiel) :
 * - `dueItems` : les paiements en attente, les séances au-delà du forfait, puis ce qui vient (échéances, prochaines séances),
 *   payable d'avance ;
 * - `unasked` : ce qui a commencé pendant que le prix était vide, et que rien n'a demandé (RC1-01) ;
 * - `payPlan` : comment se répartit un montant reçu. La feuille écrit ce plan avant de valider, `takePayment` le suit ;
 * - `removalOf` : ce que devient ce que réglait un paiement qu'on supprime (RC-02). La feuille l'écrit, `billingWithout` le fait.
 */
import { setClient } from "../lib/store.js";
import { plural } from "../lib/format.js";
import { fmtDM } from "../lib/dates.js";
import { moveAt, scheduleAt } from "./agenda.js";
import { dueSuspended, settledAhead, nextAskedDue } from "./pause.js";
import { missingMonths, offeredOf } from "./months.js";
import { forfaitBought, forfaitCounted, forfaitUsage, forfaitUnit } from "./forfait.js";
import { cents, paymentsOf, payFor, dueCovered, dueDayOf, nextDueAfter, deMoisOf, restLabel, restPayment, onDueDay, keptDays, AHEAD_LABEL } from "./payments.js";
import { beforeSession, familyOf, missingIn, onPaidDay, paidIn, rootOf, waitingSessions, withoutPayments } from "./payments.js";
import { clientOf, daysOf, programOn, ficheAt, isKey, isNum, inPersonOn, rdvOf, logsOf, visitsOf, twinOf, setsOf, countsForAgenda, logDays, todayOf, wdn, dn, gap, shift, awaitingInvite, dayKeyOf, tzOf } from "./util.js";
import { arr, newId } from "./ops.js";
import { leftCounts } from "./left-open.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Payment} Payment */
/** @typedef {import("../lib/types.js").Billing} Billing */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").PayKind} PayKind */
/** @typedef {import("../lib/types.js").PackLeft} PackLeft */

/** Absences des forfaits d'avant gardées en mémoire, en jours (une séance en présentiel se note jusqu'à `AWAY_MAX` jours après, presence.js). */
const KEEP_BEFORE = 60;
/** Séances des forfaits d'avant, et séances offertes, gardées en mémoire (les plus récentes). */
const KEEP_LOGS = 40;
/** Séances pas comptées montrées dans la fiche, en jours. */
const UNCOUNTED_DAYS = 30;

/* ================= Écrire ================= */

/**
 * Ajoute un paiement (identifiant libre à partir de `p.id` : jamais celui d'un paiement supprimé dont un reste existe encore, ce
 * reste passerait pour le sien). @param {World} w @param {string} clientId
 * @param {Omit<Payment, "id"> & { id?: string }} p @param {number} now @returns {World}
 */
export function pushPayment(w, clientId, p, now) {
  return setClient(w, clientId, x => {
    const pays = x.billing ? arr(x.billing.payments) : [];
    const id = newId(p.id, "pay", clientId, now, k => pays.some(q => q && (q.id === k || q.restOf === k)));
    const b = x.billing || { formula: /** @type {const} */ ("mensuel"), price: 0, start: p.date, payments: [] };
    return { ...x, billing: { ...b, payments: [...pays, /** @type {Payment} */ ({ ...p, id })] } };
  });
}
/** Change la liste des paiements d'un élève. @param {World} w @param {string} clientId @param {(list: Payment[]) => Payment[]} fn */
const mapPayments = (w, clientId, fn) => setClient(w, clientId, x => ({ ...x, billing: { ...x.billing, payments: fn(arr(x.billing.payments)) } }));
/** Encaissé, et encore à payer (en attente, ou gardé pour plus tard), en €. @param {Payment[]} pays */
function shares(pays) {
  let cashed = 0, left = 0;
  for (const p of pays) { if (p.status === "paye") { cashed += cents(p.amount); left += cents(p.owing); } else left += cents(p.amount); }
  return { cashed: cashed / 100, left: left / 100 };
}
/**
 * Ce qui manquait sur ces paiements, gardé pour plus tard (`owing`), est demandé maintenant : un reste « en attente ».
 * @param {World} w @param {string} clientId @param {string[]} ids @param {number} now @returns {World}
 */
function askOwing(w, clientId, ids, now) {
  /** @type {{ p: Payment, left: number }[]} */
  const due = [];
  let n = mapPayments(w, clientId, list => list.map(p => {
    if (!p || !ids.includes(p.id) || (p.owing === undefined && !p.kept)) return p;
    const { owing, kept, ...q } = p;
    if (cents(owing) > 0) due.push({ p: q, left: cents(owing) });
    return q;
  }));
  for (const { p, left } of due) n = pushPayment(n, clientId, restPayment(clientOf(n, clientId), p, left), now);
  return n;
}
/**
 * Plus rien n'est compté ce jour-là (séance retirée, absence remise dans la file) : ce qui était en attente s'en va, ce qui est
 * encaissé reste. Une séance payée d'avance, même en partie, le redevient, avec ce qui en manquait, exactement comme avant ; sinon
 * cet argent est gardé (`kept`) : pour ce jour-là s'il est noté de nouveau, sinon pour la séance suivante (`receivedFor`). Ce qui
 * manquait reste écrit avec lui (`owing`) : la séance notée, seul ce manque est demandé (RC-03).
 * @param {World} w @param {Client} c @param {Payment[]} pays @param {string} date @returns {World}
 */
function holdDay(w, c, pays, date) {
  // Ce jour-là garde déjà l'argent d'une autre séance (déplacée ici, puis retirée) : celui-ci vaut une séance d'avance, chacun la sienne.
  const twin = !pays.some(p => cents(p.owing) > 0) && keptDays(c).some(g => (g[0].of || g[0].date) === date && !g.some(q => pays.some(p => p.id === q.id)));
  const early = twin ? pays : pays.filter(p => p.ahead || rootOf(pays, p).ahead), ahead = new Set(early.some(p => p.status === "paye") ? early.map(p => p.id) : []), rest = pays.filter(p => !ahead.has(p.id));
  const mine = new Set(rest.map(p => p.id)), paid = rest.filter(p => p.status === "paye"), left = rest.reduce((n, p) => n + (p.status === "paye" ? 0 : cents(p.amount)), 0);
  if (!ahead.size && !left && rest.length === paid.length && paid.every(p => p.kept)) return w;
  const first = paid.find(p => !p.restOf) || paid[0];
  return mapPayments(w, c.id, list => list.filter(p => !(p && mine.has(p.id) && p.status !== "paye")).map(p => {
    if (!p || !(mine.has(p.id) || ahead.has(p.id))) return p;
    const { logId, of, owing, kept, aheadOn, ...same } = p;
    if (ahead.has(p.id)) return onPaidDay({ ...same, kind: /** @type {const} */ ("seance"), ahead: true, date: isKey(aheadOn) ? /** @type {string} */ (aheadOn) : p.date, label: rootOf(pays, p) === p ? AHEAD_LABEL : restLabel(AHEAD_LABEL) });
    const miss = cents(owing) + (p.id === first.id ? left : 0);
    return { ...same, kind: /** @type {const} */ ("absence"), of: date, kept: true, ...(miss > 0 ? { owing: miss / 100 } : {}) };
  }));
}

/**
 * Facturation avec son compte de forfait changé par `fn`, remis au propre au passage (chaque absence une seule fois).
 * `before`, `logsBefore` : absences et séances des forfaits d'avant.
 * @param {Billing} b
 * @param {(n: { used: number, absences: string[], before: string[], counted: string[], logsBefore: string[], total: number, carried: number }) => void} fn
 * @returns {Billing}
 */
export function withCount(b, fn) {
  const c = forfaitCounted(b), ids = (/** @type {unknown} */ l) => arr(/** @type {string[]} */ (l)).filter(x => typeof x === "string");
  const n = { used: c.used, absences: c.absences, before: [...new Set(arr(b.absencesBefore).filter(isKey))], counted: ids(b.counted), logsBefore: ids(b.countedBefore),
    total: isNum(b.sessionsTotal) ? b.sessionsTotal : 0, carried: Number.isInteger(b.carried) && /** @type {number} */ (b.carried) > 0 ? /** @type {number} */ (b.carried) : 0 };
  fn(n);
  /** @type {Billing} */
  const out = { ...b, sessionsUsed: Math.max(0, Math.min(500, n.used)) };
  if (isNum(b.sessionsTotal)) out.sessionsTotal = Math.min(500, n.total);
  if (n.absences.length) out.absences = n.absences.slice(-500); else delete out.absences;
  if (n.before.length) out.absencesBefore = n.before.slice(-100); else delete out.absencesBefore;
  if (n.counted.length) out.counted = n.counted.slice(-500); else delete out.counted;
  if (n.logsBefore.length) out.countedBefore = n.logsBefore.slice(-KEEP_LOGS); else delete out.countedBefore;
  if (n.carried > 0) out.carried = n.carried; else delete out.carried;
  return out;
}

/**
 * Mémoire d'un forfait qui se termine (renouvelé, ou autre formule), ajoutée à celle d'avant : ses absences décomptées
 * (deux mois) et ses séances (les 40 dernières), pour ne jamais les compter deux fois et savoir les rendre.
 * @param {Billing|null|undefined} b @param {string[]} absences @param {string[]} logs @param {string} today
 * @returns {{ absencesBefore?: string[], countedBefore?: string[] }}
 */
export function forfaitMemory(b, absences, logs, today) {
  const days = [...new Set([...arr(b && b.absencesBefore).filter(isKey), ...absences])].filter(d => gap(d, today) <= KEEP_BEFORE).sort();
  const ids = [...new Set([...arr(b && b.countedBefore), ...logs])].slice(-KEEP_LOGS);
  return { ...(days.length ? { absencesBefore: days } : {}), ...(ids.length ? { countedBefore: ids } : {}) };
}

/**
 * Absences et séances décomptées du forfait qui se termine, sans les `free` dernières : offertes au renouvellement, elles
 * n'ont rien coûté, elles ne seront donc jamais « rendues ».
 * @param {World} w @param {Client} c @param {number} [free] @returns {{ absences: string[], logs: string[] }}
 */
export function forfaitUses(w, c, free = 0) {
  const absences = forfaitCounted(c.billing).absences, logs = arr(c.billing && c.billing.counted);
  if (!(free > 0)) return { absences, logs };
  /** @type {Map<string, string>} */
  const at = new Map();
  for (const e of logDays(daysOf(w, c.id))) for (const l of logsOf(e.day)) at.set(l.id, e.key);
  const uses = [...absences.map(d => ({ d, abs: true, id: d })), ...logs.map(id => ({ d: at.get(id) || "", abs: false, id }))].sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));
  const kept = uses.slice(0, Math.max(0, uses.length - free));
  return { absences: kept.filter(u => u.abs).map(u => u.id), logs: kept.filter(u => !u.abs).map(u => u.id) };
}

/** Forfait quitté pour une autre formule, et gardé (VC-09). @param {Billing|null|undefined} b @returns {PackLeft|null} */
const keptPack = b => (b && b.formula !== "forfait" && b.pack ? b.pack : null);
/**
 * Une séance (`logId`) ou une absence (`date`) comptée avant que le forfait soit quitté, rendue depuis : le forfait gardé la récupère ;
 * comptée dans un forfait d'avant lui, il en a une de plus, comme s'il était en cours. `into` : la séance notée à la place de
 * l'absence, qui ne rend rien. @param {Billing} b @param {{ logId?: string, date?: string, into?: string }} x @returns {Billing}
 */
function backToPack(b, x) {
  const k = keptPack(b);
  if (!k) return b;
  const mine = x.logId ? arr(k.counted).includes(x.logId) : arr(k.absences).includes(x.date), counted = arr(k.counted).filter(id => id !== x.logId), absences = arr(k.absences).filter(d => d !== x.date);
  if (x.into) return mine ? { ...b, pack: { ...k, absences, counted: [...counted, x.into] } } : b;
  return { ...b, pack: mine ? { ...k, used: Math.max(0, k.used - 1), counted, absences } : { ...k, total: k.total + 1, carried: (k.carried || 0) + 1 } };
}

/* ================= Absences (C01) ================= */

/**
 * Ce qu'une absence du jour `date` a déjà coûté, ou null (rien) : `forfait` (décomptée du forfait en cours), `avant`
 * (décomptée d'un forfait renouvelé depuis), `paiement` (facturée, ou de l'argent gardé pour ce jour-là : `payments`, `paid`
 * s'il en est encaissé, `amount` : le tout, `cashed` : encaissé, `left` : ce qui en resterait à payer, en €).
 * @param {Client|null|undefined} c @param {string} date
 * @returns {{ by: 'forfait'|'avant'|'paiement', paid: boolean, amount: number, cashed: number, left: number, payments: Payment[] }|null}
 */
export function absenceCharge(c, date) {
  const b = c && c.billing;
  if (!b || !isKey(date)) return null;
  const pays = paymentsOf(c).filter(p => { const f = payFor(c, p); return f.kind === "absence" && f.of === date; });
  if (pays.length) return { by: "paiement", paid: pays.some(p => p.status === "paye"), amount: pays.reduce((n, p) => n + cents(p.amount), 0) / 100, ...shares(pays), payments: pays };
  const none = { paid: false, amount: 0, cashed: 0, left: 0, payments: [] };
  if (arr(b.absences).includes(date)) return { by: "forfait", ...none };
  if (arr(b.absencesBefore).includes(date) || arr((keptPack(b) || {}).absences).includes(date)) return { by: "avant", ...none };
  return null;
}

/**
 * Compte l'absence du jour `date`, une seule fois : une séance de moins au forfait (le jour est gardé, pour dire « dont 1
 * absence »), ou un paiement « en attente » à la séance ; déjà payée d'avance, rien n'est demandé. De l'argent gardé pour ce
 * jour-là la règle : seulement ce qui en manquait est demandé. Déjà comptée, ou rien à compter : même monde.
 * @param {World} w @param {string} clientId @param {string} date @param {number} now @returns {World}
 */
export function chargeAbsence(w, clientId, date, now) {
  const c = clientOf(w, clientId), b = c && c.billing, ch = absenceCharge(c, date);
  if (!c || !b || !isKey(date)) return w;
  if (ch) return ch.payments.some(p => p.kept && cents(p.owing) > 0) ? askOwing(w, c.id, ch.payments.map(p => p.id), now) : w;
  if (b.formula === "forfait") return setClient(w, c.id, x => ({ ...x, billing: withCount(x.billing, n => { n.used += 1; n.absences.push(date); }) }));
  if (b.formula !== "seance" || !(cents(b.price) > 0)) return w;
  const got = receivedFor(c, date);
  if (got) return settleWith(w, c, got, date, null, now);
  return pushPayment(w, c.id, { id: `pay_abs_${c.id}_${date}`, date, amount: b.price, status: "en_attente", label: `Séance du ${fmtDM(date)} (absence)`, kind: "absence", of: date }, now);
}

/**
 * « Vu » sur une absence dont l'argent est déjà reçu en entier : il la règle, et ne vaut plus pour la séance suivante. Sinon : même
 * monde. @param {World} w @param {string} clientId @param {string} date @param {number} now @returns {World}
 */
export function settleAbsence(w, clientId, date, now) {
  const c = clientOf(w, clientId), ch = absenceCharge(c, date);
  return c && ch && !ch.left && ch.payments.some(p => p.kept) ? askOwing(w, c.id, ch.payments.map(p => p.id), now) : w;
}

/**
 * Rend ce que l'absence du jour `date` avait coûté (« Remettre » la carte dans la file) : la séance revient au forfait
 * (une séance de plus dans le forfait en cours si l'ancien a été renouvelé entre-temps ; à celui qui est gardé, s'il a été quitté),
 * le paiement en attente est retiré.
 * Un paiement déjà encaissé reste noté, gardé pour ce jour-là (`holdDay`) : c'est au coach de le rendre. Rien de compté : même
 * monde. @param {World} w @param {string} clientId @param {string} date @returns {World}
 */
export function releaseAbsence(w, clientId, date) {
  const c = clientOf(w, clientId), ch = absenceCharge(c, date);
  if (!c || !ch) return w;
  if (ch.by === "paiement") return holdDay(w, c, ch.payments, date);
  return setClient(w, c.id, x => ({ ...x, billing: backToPack(withCount(x.billing, n => {
    if (ch.by === "forfait") { n.used -= 1; n.absences = n.absences.filter(d => d !== date); return; }
    n.before = n.before.filter(d => d !== date);
    if (x.billing.formula === "forfait") { n.total += 1; n.carried += 1; }
  }), { date }) }));
}

/* ================= Séances (C04) ================= */

/**
 * Paiements d'une séance notée (le sien, et son reste). Un paiement d'avant `kind` ne dit sa séance que par son identifiant ; un
 * autre, qui a pu en régler une autre depuis, jamais. @param {Client} c @param {string} logId
 */
const paymentsOfLog = (c, logId) => paymentsOf(c).filter(p => p.logId === logId || (!p.kind && p.id === `pay_${logId}`));
/** Séance d'un journal et son jour, ou null. @param {World} w @param {string} clientId @param {string} logId @returns {{ date: string, log: SessionLog }|null} */
function logOf(w, clientId, logId) {
  for (const e of logDays(daysOf(w, clientId))) for (const log of logsOf(e.day)) if (log.id === logId) return { date: e.key, log };
  return null;
}

/**
 * Ce qu'une séance notée a déjà coûté, donc ce que `releaseSession` rendrait ; null : rien. `forfait` : décomptée du
 * forfait en cours ; `avant` : d'un forfait renouvelé depuis ; `paiement` : facturée à la séance (`payments` : le sien, et son
 * reste ; `amount` en € ; `paid` : quelque chose en est déjà encaissé, `cashed` en €). Une séance notée par le coach avant que
 * l'app ne garde la liste (`counted`) compte dans le forfait en cours si elle est postérieure à son début.
 * @param {Client|null|undefined} c @param {SessionLog|null|undefined} log @param {string} date jour de la séance
 * @returns {{ by: 'forfait'|'avant'|'paiement', paid: boolean, amount: number, cashed: number, payments: Payment[] }|null}
 */
export function sessionCharge(c, log, date) {
  const b = c && c.billing;
  if (!c || !b || !log) return null;
  const pays = paymentsOfLog(c, log.id), sum = (/** @type {Payment[]} */ l) => l.reduce((n, p) => n + cents(p.amount), 0) / 100;
  const cashed = pays.filter(p => p.status === "paye");
  if (pays.length) return { by: "paiement", paid: cashed.length > 0, amount: sum(pays), cashed: sum(cashed), payments: pays };
  const none = { paid: false, amount: 0, cashed: 0, payments: [] };
  const k = keptPack(b);
  if (arr(b.counted).includes(log.id)) return { by: "forfait", ...none };
  if (arr(b.countedBefore).includes(log.id) || (k && arr(k.counted).includes(log.id))) return { by: "avant", ...none };
  return log.by === "coach" && b.formula === "forfait" && isKey(date) && isKey(b.start) && date >= b.start && !waivedOf(b).includes(log.id) ? { by: "forfait", ...none } : null;
}

/**
 * Notée des deux côtés le même jour (RC1-14) : le journal qui porte l'argent de la séance, le sien d'abord. Seul : lui-même.
 * @param {World} w @param {Client} c @param {string} date @param {SessionLog} log @returns {SessionLog}
 */
export function billedLog(w, c, date, log) {
  const twin = twinOf(daysOf(w, c.id)[date], log);
  return twin && !sessionCharge(c, log, date) && (sessionCharge(c, twin, date) || waivedOf(c.billing).includes(twin.id)) ? twin : log;
}

/**
 * Rend ce qu'une séance notée avait coûté, quand elle est retirée (notée par erreur, pour le mauvais élève) ou rouverte. À
 * appeler AVANT de retirer son journal (une séance d'un ancien monde se reconnaît à lui) ; `sessionCharge` dit avant ce qui
 * sera rendu, pour l'écrire. Elle rend exactement :
 * - décomptée du forfait en cours : une séance de moins au compte (« 9 sur 10 » redevient « 8 sur 10 ») ;
 * - décomptée d'un forfait renouvelé depuis : une séance de plus dans le forfait en cours, puisqu'elle était payée avec
 *   l'ancien ; d'un forfait quitté pour une autre formule : il la récupère, tant qu'il est gardé (VC-09) ;
 * - facturée à la séance : son paiement « en attente » est retiré, et ce qui en restait dû aussi.
 * Elle n'efface JAMAIS un paiement déjà encaissé, même en partie : cet argent a été reçu, il reste dans les revenus et dans
 * l'export ; c'est au coach de le rembourser ou de le supprimer lui-même depuis la fiche. Rien de compté : même monde. Séance
 * retirée (pas seulement rouverte) : cet argent vaut pour ce jour-là, comme une absence déjà payée ; renotée, ou facturée en
 * absence, la séance de ce jour n'est pas redemandée (`absenceCharge`), sauf ce qui en manquait (`holdDay`, RC-03). Payée
 * d'avance, elle vaut de nouveau pour la prochaine séance.
 * L'absence que la séance avait remplacée n'est pas recomptée : la carte revient dans la file, le coach choisit.
 * `gone` : restée ouverte, elle ne comptera pas (le coach dit que c'était sans lui, V5C-05) : comme retirée.
 * @param {World} w @param {string} clientId @param {string} logId @param {boolean} [gone] @returns {World}
 */
export function releaseSession(w, clientId, logId, gone = false) {
  const c = clientOf(w, clientId), b = c && c.billing;
  if (!c || !b || typeof logId !== "string") return w;
  const f = logOf(w, c.id, logId);
  // Journal déjà retiré : la liste des séances comptées et les paiements suffisent.
  const ch = sessionCharge(c, f ? f.log : /** @type {any} */ ({ id: logId }), f ? f.date : "");
  if (!ch) return w;
  if (ch.by === "paiement") {
    if (!f || gone || f.log.status !== "en_cours") return holdDay(w, c, ch.payments, f ? f.date : payFor(c, ch.payments[0]).of || ch.payments[0].date);
    // Rouverte. Payée d'avance : elle le redevient, la séance la reprendra à la fin.
    if (ch.payments.some(p => p.ahead && p.status === "paye")) return holdDay(w, c, ch.payments, f.date);
    // Sinon, ce qui est en attente s'en va (rien n'est demandé tant qu'elle n'est pas finie) ; ce qui manquait à un paiement
    // partiel sera redemandé à la fin (`countSession`).
    const drop = new Set(ch.payments.filter(p => p.status !== "paye").map(p => p.id)), kept = ch.payments.find(p => !drop.has(p.id) && !p.restOf) || ch.payments.find(p => !drop.has(p.id));
    if (!drop.size) return w;
    const left = ch.payments.reduce((n, p) => n + (drop.has(p.id) ? cents(p.amount) : 0), 0);
    return mapPayments(w, c.id, list => list.filter(p => !(p && drop.has(p.id))).map(p => (p && kept && p.id === kept.id ? { ...p, owing: (cents(p.owing) + left) / 100 } : p)));
  }
  return setClient(w, c.id, x => ({ ...x, billing: backToPack(withCount(x.billing, n => {
    n.counted = n.counted.filter(id => id !== logId);
    n.logsBefore = n.logsBefore.filter(id => id !== logId);
    if (ch.by === "forfait") n.used -= 1;
    else if (x.billing.formula === "forfait") { n.total += 1; n.carried += 1; }
  }), { logId }) }));
}

/**
 * Une séance que l'élève termine dans son app compte-t-elle toute seule ? À distance : toujours. Avec le coach : les jours
 * prévus avec lui (jours `coachDays` d'un hybride, jours d'entraînement d'un élève en présentiel, une séance déplacée
 * gardant le présentiel de son jour d'origine). Jours inconnus (hybride sans jours choisis, rythme libre) : toujours.
 * Format, jours avec le coach et planning de ce jour-là (`ficheAt`, `scheduleAt`) : en changer ensuite ne propose pas de
 * facturer une séance d'avant, faite seul un jour sans rendez-vous (C17).
 * @param {World} w @param {Client} c @param {string} date
 */
export function countsAlone(w, c, date) {
  const f = ficheAt(c, date);
  if ((f.format !== "presentiel" && f.format !== "hybride") || rdvOf(daysOf(w, c.id)[date])) return true; // rendez-vous gardé (rdv.js)
  const m = moveAt(daysOf(w, c.id), date);
  const from = m && m.kind === "in" ? m.from : null;
  if (f.format === "hybride") return !(Array.isArray(f.coachDays) && f.coachDays.length) || inPersonOn(c, date, from);
  const sc = scheduleAt(programOn(w, c.id, date), date);
  return sc.mode !== "fixe" || !!from || sc.days.includes(wdn(dn(date)));
}

/**
 * Avec le coach, un jour vaut un rendez-vous : une autre séance déjà comptée ce jour-là (le coach l'a notée, puis l'élève la
 * note aussi dans son app) ne se compte pas toute seule une deuxième fois ; la fiche la propose. À distance, seulement si
 * le coach en a noté une. @param {World} w @param {Client} c @param {string} date @param {string} logId @param {string} today
 */
function sameVisit(w, c, date, logId, today) {
  const both = c.format === "presentiel" || c.format === "hybride";
  return logsOf(daysOf(w, c.id)[date]).some(l => l.id !== logId && (both || l.by === "coach") && (l.status !== "en_cours" || leftCounts(l, date, today)) && !!sessionCharge(c, l, date));
}

/** « Séance du 23 déc. », « 2e séance du 23 déc. » pour une autre séance du même jour. @param {Client} c @param {string} date */
function sessionLabel(c, date) {
  const n = paymentsOf(c).filter(p => { const f = payFor(c, p); return f.kind === "seance" && f.of === date && !p.restOf; }).length;
  return `${n ? `${n + 1}e séance` : "Séance"} du ${fmtDM(date)}`;
}

/** Séances que le coach a choisi de ne pas compter. @param {Billing|null|undefined} b @returns {string[]} */
const waivedOf = b => arr(b && b.waived).filter(x => typeof x === "string");
/** Garde (`on`) ou oublie une séance que le coach a choisi de ne pas compter. @param {World} w @param {string} clientId @param {string[]} ids @param {boolean} on */
const setWaived = (w, clientId, ids, on) => setClient(w, clientId, x => {
  const list = waivedOf(x.billing).filter(id => !ids.includes(id)).concat(on ? ids : []).slice(-KEEP_LOGS);
  const { waived, ...b } = x.billing;
  return { ...x, billing: { ...b, ...(list.length ? { waived: list } : {}) } };
});
/**
 * Le coach choisit de ne pas compter une séance (offerte, ou son paiement supprimé) : elle ne se compte plus toute seule et
 * la fiche ne la propose plus. `countSession` avec `force` revient dessus.
 * @param {World} w @param {string} clientId @param {string} logId @returns {World}
 */
export function waiveSession(w, clientId, logId) {
  const c = clientOf(w, clientId);
  return !c || !c.billing || typeof logId !== "string" || waivedOf(c.billing).includes(logId) ? w : setWaived(w, c.id, [logId], true);
}
/** « Remettre » une séance dite « pas avec moi » : elle attend de nouveau la réponse du coach. @param {World} w @param {string} clientId @param {string} logId @returns {World} */
export function unwaiveSession(w, clientId, logId) {
  const c = clientOf(w, clientId);
  return c && waivedOf(c.billing).includes(logId) ? setWaived(w, c.id, [logId], false) : w;
}

/**
 * Compte une séance faite, une seule fois : une séance de moins au forfait, ou un paiement « en attente » à la séance.
 * L'absence du même jour, déjà comptée, est remplacée : rien de plus n'est décompté ni demandé, et son paiement devient
 * celui de la séance. Payée d'avance, ou le jour même : rien n'est demandé, sauf ce qui manque (`receivedFor`, RC-10).
 * `force` : le coach la note ou la facture lui-même ; sinon, l'élève vient de la terminer (`countsAlone`).
 * Déjà comptée, offerte par le coach, pas faite, ou formule sans décompte : même monde. Laissée ouverte par l'élève un jour passé, le
 * coach peut la facturer telle quelle (`leftCounts`, V5C-05).
 * @param {World} w @param {string} clientId @param {string} date @param {string} logId @param {number} now
 * @param {{ force?: boolean }} [o] @returns {World}
 */
export function countSession(w, clientId, date, logId, now, o = {}) {
  const c = clientOf(w, clientId), b = c && c.billing;
  const log = c ? logsOf(daysOf(w, c.id)[date]).find(l => l.id === logId) : null;
  if (!c || !b || !log || arr(b.counted).includes(logId) || arr(b.countedBefore).includes(logId)) return w;
  const own = paymentsOfLog(c, logId);
  // Déjà son paiement. Rouverte puis reterminée : ce qui en restait à payer est demandé de nouveau.
  if (own.length) return own.some(p => cents(p.owing) > 0) && log.status !== "en_cours" && countsForAgenda(log) ? askOwing(w, c.id, own.map(p => p.id), now) : w;
  const waived = waivedOf(b).includes(logId);
  // La même séance, déjà comptée (ou offerte) avec le journal de l'autre : jamais deux fois (RC1-14).
  if (billedLog(w, c, date, log) !== log) return w;
  if (o.force ? (log.status === "en_cours" && !leftCounts(log, date, todayOf(c, now))) || !countsForAgenda(log) : log.status !== "faite" || waived || !countsAlone(w, c, date) || sameVisit(w, c, date, logId, todayOf(c, now))) return w;
  if (waived) return countSession(setWaived(w, c.id, [logId], false), c.id, date, logId, now, o);
  const abs = absenceCharge(c, date);
  if (abs) return absenceToSession(forgetCard(w, `c-act-abs-${c.id}-${date}`), c, date, logId, abs, now);
  if (b.formula === "forfait") return setClient(w, c.id, x => ({ ...x, billing: withCount(x.billing, n => { n.used += 1; n.counted.push(logId); }) }));
  if (b.formula !== "seance" || !(cents(b.price) > 0)) return w;
  const got = receivedFor(c, date);
  if (got) return settleWith(w, c, got, date, logId, now);
  return pushPayment(w, c.id, { id: `pay_${logId}`, date, amount: b.price, status: "en_attente", label: sessionLabel(c, date), kind: "seance", of: date, logId }, now);
}

/**
 * À la séance : l'argent déjà reçu qui règle la séance (ou l'absence) du jour `date`, ou null (RC-10). Dans l'ordre : un paiement
 * encaissé ce jour-là sans dire pour quoi (« Paiement du 22 déc. », comme la feuille l'écrivait avant de proposer la prochaine
 * séance) ou nommé « Séance » ; une séance payée d'avance, au moins en partie ; l'argent d'une séance retirée depuis (`keptDays`) :
 * notée au mauvais jour, elle n'est pas redemandée au bon ; une séance demandée d'avance, pas encore payée (`waitingSessions`). Un
 * paiement à part, nommé autrement, n'y touche jamais. De plusieurs paiements pour une séance, le premier (`groupOf`).
 * @param {Client|null|undefined} c @param {string} date @returns {Payment|null}
 */
export function receivedFor(c, date) {
  const b = c && c.billing;
  if (!c || !b || b.formula !== "seance" || !(cents(b.price) > 0)) return null;
  const same = (/** @type {Payment} */ p) => p.status === "paye" && !p.logId && !p.restOf && !p.ahead && (p.date === date || p.paidOn === date) && ["autre", "libre", "seance"].includes(payFor(c, p).kind);
  const plain = (/** @type {string} */ l, /** @type {string} */ on) => l === `Paiement du ${fmtDM(on)}` || (/^séance/i.test(l) && (!/\d/.test(l) || l.includes(fmtDM(date))));
  const here = paymentsOf(c).find(p => same(p) && plain(String(p.label || ""), p.date)), [next] = waitingSessions(c);
  return here || (next && next[0]) || null;
}
/** Cet argent, et ce qui en manque : toute sa suite. @param {Client} c @param {Payment} p @returns {Payment[]} */
const groupOf = (c, p) => (p.kept || p.ahead ? waitingSessions(c).find(g => g.some(q => q.id === p.id)) || [p] : [p]);
/**
 * Ce qui manque à cet argent pour régler la séance, en centimes : ce qui en était resté à payer, ou la différence avec le tarif
 * (reçu le jour même). @param {Client} c @param {Payment} p
 */
const missing = (c, p) => (p.ahead || p.kept ? missingIn(groupOf(c, p)) : p.status === "paye" ? Math.max(0, cents(c.billing.price) - cents(p.amount)) : 0);
/**
 * L'argent déjà reçu pour la séance du jour `date`, à écrire tel quel : `sum` € reçus, `how` (« déjà payés d'avance », « déjà reçus
 * ce jour-là », « déjà reçus pour le 18 déc. »), `left` € encore à payer ; null : rien de reçu.
 * @param {Client|null|undefined} c @param {string} date @returns {{ sum: number, how: string, left: number }|null}
 */
export function receivedOn(c, date) {
  const p = receivedFor(c, date), sum = c && p ? paidIn(groupOf(c, p)) : 0;
  if (!c || !p || !sum) return null;
  const how = p.ahead ? "déjà payés d'avance" : p.kept ? `déjà reçus pour le ${fmtDM(p.of || p.date)}` : "déjà reçus ce jour-là";
  return { sum: sum / 100, how, left: missing(c, p) / 100 };
}
/** Ce qui est demandé d'avance, et pas encore payé, pour la séance du jour `date` (€) ; 0 : rien, ou une partie en est déjà reçue. @param {Client|null|undefined} c @param {string} date */
export function askedAhead(c, date) {
  const p = receivedFor(c, date), g = c && p ? groupOf(c, p) : [];
  return paidIn(g) ? 0 : missingIn(g) / 100;
}

/**
 * L'argent déjà reçu (`receivedFor`) règle la séance `logId`, ou l'absence (null), du jour `date` : il en prend le nom, et seul
 * ce qui manque est demandé : d'une séance d'avance, son reste, en attente jusque-là, est dû ce jour-là. Le jour de
 * l'encaissement ne change jamais ; l'échéance d'avant est gardée (`aheadOn`), pour la rendre si la séance est retirée.
 * @param {World} w @param {Client} c @param {Payment} p @param {string} date @param {string|null} logId @param {number} now @returns {World}
 */
function settleWith(w, c, p, date, logId, now) {
  const label = logId ? sessionLabel(c, date) : `Séance du ${fmtDM(date)} (absence)`, moves = p.ahead || p.kept;
  const group = groupOf(c, p), mine = new Set(group.map(q => q.id)), left = p.ahead ? 0 : missing(c, p);
  const n = mapPayments(w, c.id, list => list.map(q => {
    if (!q || !mine.has(q.id)) return q;
    const { owing, kept, ...same } = q;
    return { ...same, ...(moves ? { date, ...(q.status === "paye" && !q.paidOn ? { paidOn: q.date } : {}) } : {}), ...(p.ahead ? { ahead: true, aheadOn: q.date } : {}), kind: logId ? /** @type {const} */ ("seance") : /** @type {const} */ ("absence"), of: date, label: q.id === group[0].id ? label : restLabel(label),
      ...(logId ? { logId } : {}), ...(q.id === p.id && left > 0 ? { owing: left / 100 } : {}) };
  }));
  return askOwing(n, c.id, [p.id], now);
}

/**
 * Une séance déjà payée, au moins en partie, ou décomptée d'un forfait d'avant, change de jour : ce qu'elle a coûté la suit, tel quel
 * (ce qui en restait à payer aussi). La rendre puis la compter de nouveau prendrait l'argent d'une autre séance, ou la dirait « pas
 * encore faite » si la formule a changé. L'absence comptée ce jour-là n'en est plus une.
 * @param {World} w @param {string} clientId @param {string} logId @param {string} from @param {string} to @returns {World}
 */
export function moveCharge(w, clientId, logId, from, to) {
  const n = forgetCard(releaseAbsence(w, clientId, to), `c-act-abs-${clientId}-${to}`), c = clientOf(n, clientId), ids = new Set(c ? paymentsOfLog(c, logId).map(p => p.id) : []);
  if (!c || !ids.size) return n;
  const label = sessionLabel(c, to), was = new RegExp(`^(?:\\d+e séance|Séance) du ${fmtDM(from).replace(/\./g, "\\.")}(?= \\(reste\\)$|$)`);
  return mapPayments(n, c.id, list => list.map(p => (p && ids.has(p.id) ? { ...p, kind: /** @type {const} */ ("seance"), logId, of: to, date: p.date === from ? to : p.date, label: String(p.label || "").replace(was, label) } : p)));
}

/** Carte d'absence réglée par la séance : son état s'oublie (séance retirée ensuite, elle revient dans la file). @param {World} w @param {string} id @returns {World} */
export function forgetCard(w, id) {
  if (!w.cards || !w.cards[id]) return w;
  const cards = { ...w.cards };
  delete cards[id];
  return { ...w, cards };
}

/**
 * L'élève était là, finalement : la séance notée prend la place de l'absence déjà comptée. Le forfait ne bouge pas ; le
 * paiement en attente devient celui de la séance (au tarif du moment), un paiement encaissé reste tel quel ; ce qui y manquait
 * est demandé (RC-03).
 * @param {World} w @param {Client} c @param {string} date @param {string} logId
 * @param {NonNullable<ReturnType<typeof absenceCharge>>} abs @param {number} now @returns {World}
 */
function absenceToSession(w, c, date, logId, abs, now) {
  if (abs.by !== "paiement") {
    return setClient(w, c.id, x => ({ ...x, billing: backToPack(withCount(x.billing, n => {
      n.absences = n.absences.filter(d => d !== date);
      n.before = n.before.filter(d => d !== date);
      (abs.by === "avant" ? n.logsBefore : n.counted).push(logId); // l'absence comptait dans un forfait d'avant : la séance aussi
    }), { date, into: logId }) }));
  }
  /** Premier paiement de la suite (paiement, reste, reste du reste…). @param {Payment} p @param {number} [n] @returns {string} */
  const root = (p, n = 0) => { const up = p.restOf && n < 50 ? abs.payments.find(q => q.id === p.restOf) : null; return up ? root(up, n + 1) : p.id; };
  const paid = new Set(abs.payments.filter(p => p.status === "paye").map(p => root(p)));
  // Encaissé (en entier ou en partie) : ce paiement et tous ses restes ; sinon, le premier en attente. Un doublon s'en va.
  const keep = new Set(paid.size ? abs.payments.filter(p => paid.has(root(p))).map(p => p.id) : [abs.payments[0].id]);
  const all = new Set(abs.payments.map(p => p.id));
  const label = sessionLabel(c, date), price = c.billing.formula === "seance" && cents(c.billing.price) > 0 ? c.billing.price : null;
  const n = mapPayments(w, c.id, list => list.filter(p => !(p && all.has(p.id) && !keep.has(p.id))).map(p => {
    if (!p || !keep.has(p.id)) return p;
    /** @type {Payment} */
    const n = { ...p, kind: "seance", of: date, logId, label: p.restOf ? restLabel(label) : label };
    if (!paid.size && price !== null && !p.ahead) n.amount = price;
    return n;
  }));
  return askOwing(n, c.id, [...keep], now);
}

/**
 * Séances des 30 derniers jours (depuis le début de la formule) que l'élève a faites et que rien n'a comptées : arrêtées en
 * route un jour qui compte, laissées ouvertes la veille ou avant (V5C-05), ou terminées avant que l'app ne les compte toute seule ; à la
 * séance, celles que le coach a notées avant de mettre son prix (RC1-01), jamais celles de la formule quittée ce jour-là.
 * La fiche les montre, le coach décide. La plus récente d'abord. N'y sont pas : celles qu'il a choisi de ne pas compter, celles que
 * son compte à la main couvre déjà (`handCovered`), et celle que l'élève n'a pas finie le jour où le coach en a noté une autre : on ne
 * propose jamais de compter deux fois. Suivi terminé : elles attendent toujours (RC-08).
 * @param {World} w @param {Client} c @param {string} today @returns {{ date: string, log: SessionLog }[]}
 */
export function uncountedSessions(w, c, today) {
  const b = c && c.billing;
  if (!b || (b.formula === "seance" ? !(cents(b.price) > 0) : b.formula !== "forfait")) return [];
  const from = shift(today, -UNCOUNTED_DAYS), start = isKey(b.start) && b.start > from ? b.start : from, waived = waivedOf(b);
  /** @type {{ date: string, log: SessionLog }[]} */
  const out = [];
  for (const e of logDays(daysOf(w, c.id))) {
    if (e.key < start) break;
    if (e.key > today || absenceCharge(c, e.key)) continue;
    const met = logsOf(e.day).some(l => l.by === "coach"), alone = countsAlone(w, c, e.key), mine = b.formula === "seance" && !(b.was && e.key === b.start);
    for (const l of visitsOf(e.day)) {
      if (billedLog(w, c, e.key, l) !== l) continue; // notée aussi par le coach, et déjà comptée : rien à demander (RC1-14)
      const open = l.by === "coach" ? mine && l.status === "faite" : alone && (l.status === "faite" || (!met && (l.status !== "en_cours" ? setsOf(l).length > 0 : leftCounts(l, e.key, today))));
      if (open && !waived.includes(l.id) && !sessionCharge(c, l, e.key)) out.push({ date: e.key, log: l });
    }
  }
  return out.length ? handCovered(w, c, out, start) : out;
}
/**
 * Séances pas comptées par l'app, sans celles que le coach a déjà comptées à la main (avant que l'app ne le fasse, ou en
 * corrigeant un chiffre) : un compte de forfait plus haut que ce que l'app connaît, des paiements notés à part. On ne sait
 * pas lesquelles : celle du jour d'un paiement, puis les plus anciennes.
 * @param {World} w @param {Client} c @param {{ date: string, log: SessionLog }[]} list la plus récente d'abord @param {string} start
 */
function handCovered(w, c, list, start) {
  const b = c.billing;
  if (b.formula === "forfait") {
    const n = forfaitCounted(b);
    let known = n.absences.length + arr(b.counted).length;
    for (const e of logDays(daysOf(w, c.id))) if (isKey(b.start) && e.key >= b.start) for (const l of logsOf(e.day)) if (l.by === "coach" && !arr(b.counted).includes(l.id)) known++;
    return list.slice(0, Math.max(0, list.length - Math.max(0, n.used - known)));
  }
  const noted = paymentsOf(c).filter(p => p.date >= start && !p.logId && !p.ahead && ["libre", "autre", "seance"].includes(payFor(c, p).kind) && !p.restOf);
  const free = list.filter(x => { const i = noted.findIndex(p => p.date === x.date); if (i >= 0) noted.splice(i, 1); return i < 0; });
  const more = Math.floor(noted.reduce((n, p) => n + cents(p.amount), 0) / cents(b.price));
  return free.slice(0, Math.max(0, free.length - more));
}

/* ================= Remise au propre (à chaque synchronisation) ================= */

/**
 * - Séance qui n'existe plus, ou rouverte et pas encore reterminée : elle rend ce qu'elle avait coûté (`releaseSession` ; un
 *   paiement encaissé reste), et comptera de nouveau si elle est terminée. Laissée ouverte un jour passé, et facturée par le coach :
 *   elle reste comptée.
 * - Monde enregistré avec la même absence facturée deux fois (C01), ou l'absence et la séance du même jour : une seule
 *   reste demandée.
 * - Monde enregistré avec une séance d'avance payée en partie et ce qui en manque écrit à deux endroits (VC-03) : un seul reste.
 * Même monde s'il n'y a rien à faire. @param {World} w @param {string} clientId @param {number} now @returns {World}
 */
export function tidyMoney(w, clientId, now) {
  const c = clientOf(w, clientId), b = c && c.billing;
  if (!c || !b) return w;
  const pays = paymentsOf(c);
  let n = pays.some(p => p.ahead) ? oneRest(w, c) : w;
  const drop = pays.some(p => !p.kind && p.id.startsWith("pay_abs_")) ? twins(c, pays) : null;
  if (drop && drop.size) n = mapPayments(n, c.id, list => list.filter(p => !(p && drop.has(p.id))));
  const ids = [...new Set([...pays.filter(p => typeof p.logId === "string" && (p.status !== "paye" || p.ahead || cents(p.owing) > 0)).map(p => /** @type {string} */ (p.logId)), ...arr(b.counted), ...arr(b.countedBefore), ...arr((keptPack(b) || {}).counted)])];
  if (!ids.length) return n;
  const live = new Set(), today = todayOf(c, now);
  for (const e of logDays(daysOf(w, c.id))) for (const l of logsOf(e.day)) if (l.status === "en_cours" ? leftCounts(l, e.key, today) : countsForAgenda(l)) live.add(l.id);
  for (const id of ids) if (!live.has(id)) n = releaseSession(n, c.id, id);
  return n;
}
/**
 * Séances d'avance des mondes d'avant VC-03 : ce qui y manquait était gardé dans le paiement (`owing`), ou en attente sans dire
 * qu'il attendait la séance (il passait « en retard »), parfois les deux : 88 € réclamés pour une séance à 55 €. Il en reste un seul,
 * « en attente », jamais plus que le tarif. Une fois : ensuite, tous disent `ahead`. Même monde s'il n'y en a pas.
 * @param {World} w @param {Client} c @returns {World}
 */
function oneRest(w, c) {
  const pays = paymentsOf(c), price = c.billing.formula === "seance" ? cents(c.billing.price) : 0;
  /** @type {Map<string, Payment>} */
  const to = new Map();
  const gone = new Set(), more = /** @type {Payment[]} */ ([]);
  for (const root of pays) {
    if (!root.ahead || rootOf(pays, root) !== root) continue;
    const list = familyOf(c, root), before = beforeSession(root), open = list.filter(p => p.status !== "paye");
    if (list.every(p => p.ahead) && !(before && list.some(p => p.owing !== undefined))) continue;
    // Les deux écritures ensemble, sans dépasser ce qui manque ; formule changée depuis, la dernière écrite (`owing`).
    // (Séance rouverte : ce qui y manque est gardé avec elle, et le reste.)
    const all = missingIn(list), asked = missingIn(open), room = Math.max(0, price - paidIn(list) - (before ? 0 : all - asked));
    const left = price ? Math.min(before ? all : asked, room) : before && root.owing !== undefined ? cents(root.owing) : asked;
    for (const p of list) {
      const { owing, ...q } = p;
      if (p.status !== "paye" && (p !== open[0] || !left)) gone.add(p.id);
      to.set(p.id, onPaidDay({ ...q, ahead: true, ...(p === open[0] ? { amount: left / 100 } : {}), ...(!before && owing !== undefined ? { owing } : {}) }));
    }
    if (left && !open.length) more.push(/** @type {Payment} */ (restPayment(c, { ...root, ahead: true }, left)));
  }
  if (!to.size) return w;
  return mapPayments(w, c.id, list => {
    const out = withoutPayments(list.map(p => (p && to.get(p.id)) || p), gone);
    for (const p of more) { let id = p.id; while (out.some(q => q && (q.id === id || q.restOf === id))) id += "_"; out.push({ ...p, id }); }
    return out;
  });
}
/** Paiements d'une même absence en double (mondes d'avant), à ne plus demander. @param {Client} c @param {Payment[]} pays @returns {Set<string>} */
function twins(c, pays) {
  /** @type {Set<string>} */
  const drop = new Set();
  for (const a of pays) {
    if (drop.has(a.id) || !a.id.startsWith(`pay_abs_${c.id}_`) || payFor(c, a).kind !== "absence") continue;
    const day = `Séance du ${fmtDM(payFor(c, a).of || a.date)}`;
    for (const p of pays) {
      if (p === a || p.kind || drop.has(p.id) || (p.label !== day && p.label !== `${day} (absence)`)) continue;
      if (p.status !== "paye" && (a.status === "paye" || p.label !== day)) drop.add(p.id);
      else if (a.status !== "paye") { drop.add(a.id); break; }
    }
  }
  return drop;
}

/* ================= À payer (C05, paiement partiel) ================= */

/**
 * Une chose à payer : un paiement en attente (`payment`), les séances au-delà du forfait (`count`), ou ce qui vient et n'est
 * pas encore dû (`ahead`), payable d'avance : une échéance (`of`), une séance pas encore faite, ou ce qui en manque (`paid` :
 * ce qui en est déjà payé, en centimes). `nth` : rang de cette séance (0 : la prochaine). `cents` : montant ; `date` : échéance.
 * `missed` : déjà commencé, mais sans paiement (son prix était vide, RC1-01) : proposé avec ce qui vient, jamais dit dû.
 * @typedef {{ key: string, kind: PayKind|'libre', label: string, date: string, cents: number, payment: Payment|null,
 *   of: string|null, ahead: boolean, missed?: boolean, count?: number, nth?: number, paid?: number }} DueItem
 */
/** Son forfait a pu être corrigé de quelques jours après avoir été payé : le paiement reste le sien. */
const PACK_SLACK = 14;
/**
 * Le forfait en cours n'a aucun paiement (son prix était vide) : son premier jour, jamais avant l'arrivée ; « » sinon. `first` : seulement
 * celui de l'invitation, que l'app devait demander à l'arrivée ; pour un autre, le coach a choisi de noter son paiement ou pas.
 * @param {Client} c @param {boolean} [first]
 */
function missingPack(c, first = false) {
  const b = c.billing, at = c.invite && c.invite.joinedAt, joined = isNum(at) ? dayKeyOf(at, tzOf(c)) : "";
  if (b.formula !== "forfait" || isKey(b.nextDue) || !isKey(b.start) || c.status === "termine" || (first && !(joined >= b.start))) return "";
  const from = joined > b.start ? joined : b.start, since = shift(b.start, -PACK_SLACK);
  const noted = paymentsOf(c).some(p => { const f = payFor(c, p); return f.kind === "forfait" ? p.status !== "paye" || !f.of || f.of >= since : f.kind === "libre" && p.date >= b.start; });
  return noted || offeredOf(b).includes(from) ? "" : from;
}
/**
 * Ce qui a commencé pendant que le prix était vide, et que rien n'a demandé (RC1-01) : les mois d'un abonnement (`key` : l'échéance), le
 * forfait en cours (`key` : son premier jour), les séances faites (`key` : leur journal), du plus ancien au plus récent. « Formule et
 * tarif » le demande une fois, quand le prix arrive : à payer, déjà payé, ou offert (`setBilling`). null : rien, ou pas encore de prix.
 * @param {World} w @param {Client} c avec la formule et le prix qu'elle va avoir @param {string} today
 * @returns {{ kind: 'abonnement'|'forfait'|'seance', items: { key: string, date: string }[] }|null}
 */
export function unasked(w, c, today) {
  const b = c && c.billing;
  if (!b || !(cents(b.price) > 0) || awaitingInvite(c, daysOf(w, c.id))) return null;
  const day = (/** @type {string} */ k) => ({ key: k, date: k }), pack = b.formula === "forfait" ? missingPack(c) : "";
  const items = b.formula === "mensuel" ? missingMonths(c, today).map(day) : b.formula === "forfait" ? (pack ? [day(pack)] : [])
    : uncountedSessions(w, c, today).filter(x => x.log.status === "faite").map(x => ({ key: x.log.id, date: x.date })).reverse();
  return items.length ? { kind: b.formula === "mensuel" ? "abonnement" : b.formula, items } : null;
}

/**
 * Ce qu'un élève a à payer, dans l'ordre : ses paiements en attente (la plus ancienne échéance d'abord), ses séances au-delà
 * du forfait, ce qui a commencé sans aucun paiement (`missed`, RC1-01 : un mois, un forfait), puis ce qui vient (`o.ahead` au plus, 1 par défaut) : ses échéances pas encore demandées ni payées, hors pause ;
 * à la séance, ce qui manque à celles déjà payées en partie (`reste:<id>` : à l'argent d'une séance retirée), celles demandées
 * d'avance, puis les suivantes (« Séance d'avance », RC-10, VC-02).
 * @param {Client|null|undefined} c @param {string} today @param {{ ahead?: number }} [o] @returns {DueItem[]}
 */
export function dueItems(c, today, o = {}) {
  const b = c && c.billing;
  if (!c || !b) return [];
  const groups = waitingSessions(c), early = new Set(groups.flat().map(p => p.id));
  /** @param {Payment} p @param {Partial<DueItem>} [more] @returns {DueItem} */
  const item = (p, more = {}) => { const f = payFor(c, p); return { key: p.id, kind: f.kind, label: p.label || `Paiement du ${fmtDM(p.date)}`, date: p.date, cents: cents(p.amount), payment: p, of: f.of, ahead: false, ...more }; };
  /** @type {DueItem[]} */
  const out = paymentsOf(c).filter(p => p.status !== "paye" && cents(p.amount) > 0 && !early.has(p.id))
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)).map(p => item(p));
  const u = forfaitUsage(b), unit = forfaitUnit(b);
  if (u && u.over > 0 && unit > 0) out.push({ key: "au_dela", kind: "au_dela", label: overLabel(u.over), date: today, cents: Math.round(unit * u.over * 100), payment: null, of: null, ahead: false, count: u.over });
  // Une séance d'avance : ce qui en manque, avant d'en proposer une de plus. Suivi terminé, ou autre formule : seulement ce qui est écrit.
  const open = c.status !== "termine" && cents(b.price) > 0, bySession = open && b.formula === "seance";
  groups.forEach((g, nth) => {
    const paid = paidIn(g), kept = g.find(p => p.kept && cents(p.owing) > 0);
    for (const p of g) if (p.status !== "paye" && cents(p.amount) > 0) out.push(item(p, { kind: "seance", ahead: true, nth, paid }));
    if (kept && bySession) out.push({ key: `reste:${kept.id}`, kind: "seance", label: restLabel(kept.label || AHEAD_LABEL), date: today, cents: missingIn(g), payment: null, of: null, ahead: true, nth, paid });
  });
  if (!open) return out;
  const pack = missingPack(c, true);
  for (const k of missingMonths(c, today)) out.push({ key: `ech:${k}`, kind: "abonnement", label: `Abonnement ${deMoisOf(k)}`, date: k, cents: cents(b.price), payment: null, of: k, ahead: true, missed: true });
  if (pack) out.push({ key: `ech:${pack}`, kind: "forfait", label: boughtLabel(b), date: pack, cents: cents(b.price), payment: null, of: pack, ahead: true, missed: true });
  if (bySession) for (let i = 0; i < (o.ahead || 1); i++) out.push({ key: i ? `avance:${i}` : "avance", kind: "seance", label: AHEAD_LABEL, date: today, cents: cents(b.price), payment: null, of: null, ahead: true, nth: groups.length + i, paid: 0 });
  if (!isKey(b.nextDue)) return out;
  const next = /** @type {string} */ (b.nextDue);
  if (b.formula === "forfait" && !dueCovered(c, next)) {
    out.push({ key: `ech:${next}`, kind: "forfait", label: forfaitLabel(b), date: next, cents: cents(b.price), payment: null, of: next, ahead: true });
  } else if (b.formula === "mensuel") {
    const day = dueDayOf(b), max = o.ahead || 1;
    // Une échéance payée d'avance qui tombe pendant la pause compte pour la suivante : celle-là n'est plus à payer.
    let skip = settledAhead(c), n = 0;
    for (let k = next, i = 0; i < 36 && n < max; k = nextDueAfter(k, day), i++) {
      if (dueCovered(c, k) || dueSuspended(c, k)) continue;
      if (skip > 0) { skip--; continue; }
      out.push({ key: `ech:${k}`, kind: "abonnement", label: `Abonnement ${deMoisOf(k)}`, date: k, cents: cents(b.price), payment: null, of: k, ahead: true });
      n++;
    }
  }
  return out;
}
/** « 3 séances au-delà du forfait ». @param {number} n */
export const overLabel = n => `${plural(n, "séance")} au-delà du forfait`;
/** « Forfait 10 séances ». @param {any} b facturation */
export const forfaitLabel = b => (Number.isInteger(b && b.sessionsTotal) && b.sessionsTotal >= 1 && b.sessionsTotal <= 500 ? `Forfait ${plural(b.sessionsTotal, "séance")}` : "Forfait");
/** Le forfait tel qu'il a été acheté, sans les séances reportées ni celles payées à part. @param {any} b facturation */
export const boughtLabel = b => forfaitLabel({ sessionsTotal: forfaitBought(b) });

/**
 * Comment se répartit un montant reçu (en €) : sur ce que le coach a choisi (`key` : une chose à payer, ou « tout » ce qui
 * est dû, du plus ancien au plus récent), puis, avec `spill`, sur ce qui suit (le reste de ce qui est dû, puis les
 * échéances à venir, payées d'avance). Chaque ligne dit ce qui est payé et ce qu'il en reste dû. Plus d'argent que de
 * choses à payer : compté sur la dernière ligne (`extra`). Montants en centimes.
 * `picked` : nombre de choses choisies ; `wanted` : ce qui était dû sur elles ; `short` : ce qui manque ; `over` : ce qui
 * dépasse ; `next` : ce que le surplus peut payer (jamais un mois que personne n'a demandé, sauf si le coach en a choisi un). null : rien à payer à cette clé, ou montant sans valeur.
 * @param {Client|null|undefined} c @param {{ key: string, amount: number, spill?: boolean }} a @param {string} today
 * @returns {{ lines: { item: DueItem, paid: number, rest: number }[], picked: number, wanted: number, short: number, over: number, extra: number, next: DueItem[] }|null}
 */
export function payPlan(c, a, today) {
  const all = dueItems(c, today, { ahead: 12 });
  const picked = a.key === "tout" ? all.filter(x => !x.ahead) : all.filter(x => x.key === a.key), back = picked.some(x => x.missed);
  const got = isNum(a.amount) ? cents(a.amount) : 0;
  if (!picked.length || !(got > 0)) return null;
  const wanted = picked.reduce((n, x) => n + x.cents, 0);
  const rest = all.filter(x => !picked.includes(x) && (back || !x.missed));
  let left = got;
  /** @type {{ item: DueItem, paid: number, rest: number }[]} */
  const lines = [];
  for (const item of a.spill ? [...picked, ...rest] : picked) {
    if (left <= 0) break;
    const paid = Math.min(left, item.cents);
    lines.push({ item, paid, rest: item.cents - paid });
    left -= paid;
  }
  if (left > 0) lines[lines.length - 1].paid += left;
  return { lines, picked: picked.length, wanted, short: Math.max(0, wanted - got), over: Math.max(0, got - wanted), extra: left, next: got > wanted ? spent(rest, got - wanted) : [] };
}
/** Les premières choses à payer que ce montant (centimes) paie, en tout ou en partie. @param {DueItem[]} list @param {number} amount */
function spent(list, amount) {
  const out = [];
  let left = amount;
  for (const x of list) { if (left <= 0) break; out.push(x); left -= x.cents; }
  return out;
}

/* ================= Supprimer un paiement (RC-02) ================= */

/**
 * Ce que devient ce que réglait un paiement, si le coach le supprime. `fate` :
 * - `perdu` : `lost` € ne seront plus demandés ; ce qui en restait à payer (`rest` €) l'est toujours. S'il n'a pas été reçu, le
 *   remettre en attente garde la dette : la feuille le propose d'abord ;
 * - `au_dela` : `due` séances au-delà du forfait redeviennent dues, et ce qui en restait à payer avec elles ;
 * - `plus_tard` : payé d'avance (ou séance retirée depuis). `on` : l'échéance qui sera demandée ; null : la prochaine séance, ou la
 *   première échéance après une pause sans date ;
 * - `rien` : il ne réglait rien de dû (paiement à part, échéance payée deux fois, mois d'avance d'un suivi terminé, séance au-delà
 *   du forfait retirée depuis).
 * `count` : séances que ce paiement avait ajoutées au forfait, et qui en sortent avec lui (13 redevient 10).
 * @param {Client} c @param {Payment} p
 * @returns {{ fate: 'perdu'|'au_dela'|'plus_tard'|'rien', lost: number, rest: number, count: number, due: number, on: string|null }}
 */
export function removalOf(c, p) {
  const b = c.billing, list = paymentsOf(c), f = payFor(c, p), others = familyOf(c, p).filter(q => q.id !== p.id);
  const base = { lost: cents(p.amount) / 100, rest: missingIn(others) / 100, count: 0, due: 0, on: /** @type {string|null} */ (null) };
  const out = (/** @type {'perdu'|'au_dela'|'plus_tard'|'rien'} */ fate, /** @type {Partial<typeof base>} */ o = {}) => ({ fate, ...base, ...o });
  // Une autre partie en est déjà payée : elle ne sera pas redemandée en entier.
  const alone = !others.some(q => q.status === "paye"), later = b.formula === "seance" && c.status !== "termine" ? "plus_tard" : "rien";
  // Séance d'avance, payée ou pas : sans elle, la prochaine sera demandée en entier (VC-02).
  if (beforeSession(p)) return out(alone ? later : "perdu");
  // Argent d'une séance retirée : il aurait réglé la suivante. Un autre morceau en reste : elle ne serait plus demandée en entier.
  if (p.kept) return alone ? out(later) : out("perdu", { rest: missingIn([p, ...others]) / 100 });
  if (p.status !== "paye") return out("perdu");
  const u = p.over && alone && b.start === p.over.start && (b.carried || 0) >= p.over.n ? forfaitUsage(b) : null;
  if (u && p.over) { const due = Math.max(0, u.used - u.total + p.over.n) - u.over; return out(due > 0 ? "au_dela" : "rien", { count: p.over.n, due }); }
  const same = (/** @type {Payment} */ q) => { const g = payFor(c, q); return q.id !== p.id && !others.includes(q) && !q.restOf && q.status === "paye" && g.kind === f.kind && g.of === f.of; };
  const twice = (f.kind === "abonnement" || f.kind === "forfait") && !!f.of && list.some(same);
  // À part : rien n'était dû. Payé en partie, le coach en attend encore un reste : sa part, elle, ne serait plus demandée.
  const apart = f.kind === "autre" || (f.kind === "seance" && !p.logId && !p.ahead) || (f.kind === "libre" && !onDueDay(b, p.date));
  if ((apart || twice) && !others.length && !p.restOf) return out("rien");
  // Payé d'avance ? Une échéance pas encore atteinte, ou que la pause a suspendue.
  const next = isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : "", mine = f.kind === "libre" ? b.formula : f.kind === "abonnement" ? "mensuel" : f.kind;
  const early = apart || twice ? false : f.kind === "seance" ? !p.logId : (f.kind === "abonnement" && !f.of) || (mine === b.formula && !!next && !!f.of && f.of >= next);
  if (!early || !alone) return out("perdu");
  if (c.status === "termine" || (f.kind === "seance" && b.formula !== "seance")) return out("rien");
  /** @type {Client} */
  const without = { ...c, billing: { ...b, payments: list.filter(q => q.id !== p.id && !others.includes(q)) } };
  return out("plus_tard", { on: f.kind === "seance" ? null : b.formula === "mensuel" ? nextAskedDue(without) : next || null });
}

/**
 * Facturation sans ce paiement, comme `removalOf` le dit : la séance au-delà du forfait redevient due ; payé d'avance, ce qui en
 * restait s'en va avec lui ; ce qui manquait à l'argent d'une séance retirée reste écrit avec ce qui en reste.
 * @param {Client} c @param {Payment} p @returns {Billing}
 */
export function billingWithout(c, p) {
  const r = removalOf(c, p), b = c.billing, gone = new Set([p.id]), others = familyOf(c, p).filter(q => q.id !== p.id);
  if (r.fate !== "perdu") for (const q of others) if (q.status !== "paye") gone.add(q.id);
  const heir = p.kept && cents(p.owing) > 0 ? others[0] : null;
  const list = arr(b.payments).map(q => (q && heir && q.id === heir.id ? { ...q, owing: (cents(q.owing) + cents(p.owing)) / 100 } : q));
  const out = { ...b, payments: withoutPayments(list, gone) };
  return r.count ? withCount(out, n => { n.total -= r.count; n.carried -= r.count; }) : out;
}
