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
 * - `tidyMoney` : à chaque synchronisation, une séance qui n'existe plus rend ce qu'elle avait coûté.
 *
 * Ce qui est à payer (C05, paiement partiel) :
 * - `dueItems` : les paiements en attente, les séances au-delà du forfait, puis les échéances qui viennent (payables d'avance) ;
 * - `payPlan` : comment se répartit un montant reçu. La feuille écrit ce plan avant de valider, `takePayment` le suit.
 */
import { setClient } from "../lib/store.js";
import { plural } from "../lib/format.js";
import { fmtDM } from "../lib/dates.js";
import { moveAt, scheduleAt } from "./agenda.js";
import { dueSuspended, settledAhead } from "./pause.js";
import { forfaitCounted, forfaitUsage, forfaitUnit } from "./forfait.js";
import { cents, paymentsOf, payFor, dueCovered, dueDayOf, nextDueAfter, deMoisOf, restLabel } from "./payments.js";
import { clientOf, daysOf, programOn, ficheAt, isKey, isNum, inPersonOn, logsOf, setsOf, countsForAgenda, logDays, wdn, dn, gap, shift } from "./util.js";
import { arr, newId } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Payment} Payment */
/** @typedef {import("../lib/types.js").Billing} Billing */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").PayKind} PayKind */

/** Absences des forfaits d'avant gardées en mémoire, en jours (une séance en présentiel se note jusqu'à `AWAY_MAX` jours après, presence.js). */
const KEEP_BEFORE = 60;
/** Séances des forfaits d'avant, et séances offertes, gardées en mémoire (les plus récentes). */
const KEEP_LOGS = 40;
/** Séances pas comptées montrées dans la fiche, en jours. */
const UNCOUNTED_DAYS = 30;

/* ================= Écrire ================= */

/**
 * Ajoute un paiement (identifiant libre à partir de `p.id`). @param {World} w @param {string} clientId
 * @param {Omit<Payment, "id"> & { id?: string }} p @param {number} now @returns {World}
 */
export function pushPayment(w, clientId, p, now) {
  return setClient(w, clientId, x => {
    const pays = x.billing ? arr(x.billing.payments) : [];
    const id = newId(p.id, "pay", clientId, now, k => pays.some(q => q && q.id === k));
    const b = x.billing || { formula: /** @type {const} */ ("mensuel"), price: 0, start: p.date, payments: [] };
    return { ...x, billing: { ...b, payments: [...pays, /** @type {Payment} */ ({ ...p, id })] } };
  });
}
/** Change la liste des paiements d'un élève. @param {World} w @param {string} clientId @param {(list: Payment[]) => Payment[]} fn */
const mapPayments = (w, clientId, fn) => setClient(w, clientId, x => ({ ...x, billing: { ...x.billing, payments: fn(arr(x.billing.payments)) } }));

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

/* ================= Absences (C01) ================= */

/**
 * Ce qu'une absence du jour `date` a déjà coûté, ou null (rien) : `forfait` (décomptée du forfait en cours), `avant`
 * (décomptée d'un forfait renouvelé depuis), `paiement` (facturée : `payments`, `paid` s'il en est encaissé, `amount` en €).
 * @param {Client|null|undefined} c @param {string} date
 * @returns {{ by: 'forfait'|'avant'|'paiement', paid: boolean, amount: number, payments: Payment[] }|null}
 */
export function absenceCharge(c, date) {
  const b = c && c.billing;
  if (!b || !isKey(date)) return null;
  const pays = paymentsOf(c).filter(p => { const f = payFor(c, p); return f.kind === "absence" && f.of === date; });
  if (pays.length) return { by: "paiement", paid: pays.some(p => p.status === "paye"), amount: pays.reduce((n, p) => n + cents(p.amount), 0) / 100, payments: pays };
  const none = { paid: false, amount: 0, payments: [] };
  if (arr(b.absences).includes(date)) return { by: "forfait", ...none };
  if (arr(b.absencesBefore).includes(date)) return { by: "avant", ...none };
  return null;
}

/**
 * Compte l'absence du jour `date`, une seule fois : une séance de moins au forfait (le jour est gardé, pour dire « dont 1
 * absence »), ou un paiement « en attente » à la séance. Déjà comptée, ou rien à compter : même monde.
 * @param {World} w @param {string} clientId @param {string} date @param {number} now @returns {World}
 */
export function chargeAbsence(w, clientId, date, now) {
  const c = clientOf(w, clientId), b = c && c.billing;
  if (!c || !b || !isKey(date) || absenceCharge(c, date)) return w;
  if (b.formula === "forfait") return setClient(w, c.id, x => ({ ...x, billing: withCount(x.billing, n => { n.used += 1; n.absences.push(date); }) }));
  if (b.formula !== "seance" || !(cents(b.price) > 0)) return w;
  return pushPayment(w, c.id, { id: `pay_abs_${c.id}_${date}`, date, amount: b.price, status: "en_attente", label: `Séance du ${fmtDM(date)} (absence)`, kind: "absence", of: date }, now);
}

/**
 * Rend ce que l'absence du jour `date` avait coûté (« Remettre » la carte dans la file) : la séance revient au forfait
 * (une séance de plus dans le forfait en cours si l'ancien a été renouvelé entre-temps), le paiement en attente est retiré.
 * Un paiement déjà encaissé reste noté : c'est au coach de le rendre. Rien de compté : même monde.
 * @param {World} w @param {string} clientId @param {string} date @returns {World}
 */
export function releaseAbsence(w, clientId, date) {
  const c = clientOf(w, clientId), ch = absenceCharge(c, date);
  if (!c || !ch) return w;
  if (ch.by === "paiement") {
    const drop = new Set(ch.payments.filter(p => p.status !== "paye").map(p => p.id));
    return drop.size ? mapPayments(w, c.id, list => list.filter(p => !(p && drop.has(p.id)))) : w;
  }
  return setClient(w, c.id, x => ({ ...x, billing: withCount(x.billing, n => {
    if (ch.by === "forfait") { n.used -= 1; n.absences = n.absences.filter(d => d !== date); return; }
    n.before = n.before.filter(d => d !== date);
    if (x.billing.formula === "forfait") { n.total += 1; n.carried += 1; }
  }) }));
}

/* ================= Séances (C04) ================= */

/** Paiements d'une séance notée (le sien, et son reste). @param {Client} c @param {string} logId */
const paymentsOfLog = (c, logId) => paymentsOf(c).filter(p => p.logId === logId || p.id === `pay_${logId}`);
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
  if (arr(b.counted).includes(log.id)) return { by: "forfait", ...none };
  if (arr(b.countedBefore).includes(log.id)) return { by: "avant", ...none };
  return log.by === "coach" && b.formula === "forfait" && isKey(date) && isKey(b.start) && date >= b.start && !waivedOf(b).includes(log.id) ? { by: "forfait", ...none } : null;
}

/**
 * Rend ce qu'une séance notée avait coûté, quand elle est retirée (notée par erreur, pour le mauvais élève) ou rouverte. À
 * appeler AVANT de retirer son journal (une séance d'un ancien monde se reconnaît à lui) ; `sessionCharge` dit avant ce qui
 * sera rendu, pour l'écrire. Elle rend exactement :
 * - décomptée du forfait en cours : une séance de moins au compte (« 9 sur 10 » redevient « 8 sur 10 ») ;
 * - décomptée d'un forfait renouvelé depuis : une séance de plus dans le forfait en cours, puisqu'elle était payée avec
 *   l'ancien (rien si la formule a changé) ;
 * - facturée à la séance : son paiement « en attente » est retiré, et ce qui en restait dû aussi.
 * Elle n'efface JAMAIS un paiement déjà encaissé, même en partie : cet argent a été reçu, il reste dans les revenus et dans
 * l'export ; c'est au coach de le rembourser ou de le supprimer lui-même depuis la fiche. Rien de compté : même monde. Séance
 * retirée (pas seulement rouverte) : cet argent vaut pour ce jour-là, comme une absence déjà payée ; renotée, ou facturée en
 * absence, la séance de ce jour n'est pas redemandée (`absenceCharge`).
 * L'absence que la séance avait remplacée n'est pas recomptée : la carte revient dans la file, le coach choisit.
 * @param {World} w @param {string} clientId @param {string} logId @returns {World}
 */
export function releaseSession(w, clientId, logId) {
  const c = clientOf(w, clientId), b = c && c.billing;
  if (!c || !b || typeof logId !== "string") return w;
  const f = logOf(w, c.id, logId);
  // Journal déjà retiré : la liste des séances comptées et les paiements suffisent.
  const ch = sessionCharge(c, f ? f.log : /** @type {any} */ ({ id: logId }), f ? f.date : "");
  if (!ch) return w;
  if (ch.by === "paiement") {
    const own = new Map(ch.payments.map(p => [p.id, p.status === "paye"])), open = !!f && f.log.status === "en_cours";
    if (open && ![...own.values()].includes(false)) return w;
    return mapPayments(w, c.id, list => list.filter(p => !(p && own.get(p.id) === false)).map(p => {
      if (!p || !own.has(p.id) || open) return p;
      const { logId: gone, ...same } = p;
      return { ...same, kind: /** @type {const} */ ("absence"), of: f ? f.date : payFor(c, p).of || p.date };
    }));
  }
  return setClient(w, c.id, x => ({ ...x, billing: withCount(x.billing, n => {
    n.counted = n.counted.filter(id => id !== logId);
    n.logsBefore = n.logsBefore.filter(id => id !== logId);
    if (ch.by === "forfait") n.used -= 1;
    else if (x.billing.formula === "forfait") { n.total += 1; n.carried += 1; }
  }) }));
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
  if (f.format !== "presentiel" && f.format !== "hybride") return true;
  const m = moveAt(daysOf(w, c.id), date);
  const from = m && m.kind === "in" ? m.from : null;
  if (f.format === "hybride") return !(Array.isArray(f.coachDays) && f.coachDays.length) || inPersonOn(c, date, from);
  const sc = scheduleAt(programOn(w, c.id, date), date);
  return sc.mode !== "fixe" || !!from || sc.days.includes(wdn(dn(date)));
}

/**
 * Avec le coach, un jour vaut un rendez-vous : une autre séance déjà comptée ce jour-là (le coach l'a notée, puis l'élève la
 * note aussi dans son app) ne se compte pas toute seule une deuxième fois ; la fiche la propose. À distance, seulement si
 * le coach en a noté une. @param {World} w @param {Client} c @param {string} date @param {string} logId
 */
function sameVisit(w, c, date, logId) {
  const both = c.format === "presentiel" || c.format === "hybride";
  return logsOf(daysOf(w, c.id)[date]).some(l => l.id !== logId && (both || l.by === "coach") && l.status !== "en_cours" && !!sessionCharge(c, l, date));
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

/**
 * Compte une séance faite, une seule fois : une séance de moins au forfait, ou un paiement « en attente » à la séance.
 * L'absence du même jour, déjà comptée, est remplacée : rien de plus n'est décompté ni demandé, et son paiement devient
 * celui de la séance. `force` : le coach la note ou la facture lui-même ; sinon, l'élève vient de la terminer (`countsAlone`).
 * Déjà comptée, offerte par le coach, pas faite, ou formule sans décompte : même monde.
 * @param {World} w @param {string} clientId @param {string} date @param {string} logId @param {number} now
 * @param {{ force?: boolean }} [o] @returns {World}
 */
export function countSession(w, clientId, date, logId, now, o = {}) {
  const c = clientOf(w, clientId), b = c && c.billing;
  const log = c ? logsOf(daysOf(w, c.id)[date]).find(l => l.id === logId) : null;
  if (!c || !b || !log || arr(b.counted).includes(logId) || arr(b.countedBefore).includes(logId) || paymentsOfLog(c, logId).length) return w;
  const waived = waivedOf(b).includes(logId);
  if (o.force ? log.status === "en_cours" || !countsForAgenda(log) : log.status !== "faite" || waived || !countsAlone(w, c, date) || sameVisit(w, c, date, logId)) return w;
  if (waived) return countSession(setWaived(w, c.id, [logId], false), c.id, date, logId, now, o);
  const abs = absenceCharge(c, date);
  if (abs) return absenceToSession(forgetCard(w, `c-act-abs-${c.id}-${date}`), c, date, logId, abs);
  if (b.formula === "forfait") return setClient(w, c.id, x => ({ ...x, billing: withCount(x.billing, n => { n.used += 1; n.counted.push(logId); }) }));
  if (b.formula !== "seance" || !(cents(b.price) > 0)) return w;
  return pushPayment(w, c.id, { id: `pay_${logId}`, date, amount: b.price, status: "en_attente", label: sessionLabel(c, date), kind: "seance", of: date, logId }, now);
}

/** Carte d'absence réglée par la séance : son état s'oublie (séance retirée ensuite, elle revient dans la file). @param {World} w @param {string} id @returns {World} */
function forgetCard(w, id) {
  if (!w.cards || !w.cards[id]) return w;
  const cards = { ...w.cards };
  delete cards[id];
  return { ...w, cards };
}

/**
 * L'élève était là, finalement : la séance notée prend la place de l'absence déjà comptée. Le forfait ne bouge pas ; le
 * paiement en attente devient celui de la séance (au tarif du moment), un paiement encaissé reste tel quel et suffit.
 * @param {World} w @param {Client} c @param {string} date @param {string} logId
 * @param {NonNullable<ReturnType<typeof absenceCharge>>} abs @returns {World}
 */
function absenceToSession(w, c, date, logId, abs) {
  if (abs.by !== "paiement") {
    return setClient(w, c.id, x => ({ ...x, billing: withCount(x.billing, n => {
      n.absences = n.absences.filter(d => d !== date);
      n.before = n.before.filter(d => d !== date);
      (abs.by === "avant" ? n.logsBefore : n.counted).push(logId); // l'absence comptait dans un forfait d'avant : la séance aussi
    }) }));
  }
  const paid = new Set(abs.payments.filter(p => p.status === "paye").map(p => p.id));
  // Encaissé (en entier ou en partie) : ce paiement et son reste ; sinon, le premier en attente. Un doublon s'en va.
  const keep = new Set(paid.size ? abs.payments.filter(p => paid.has(p.id) || (p.restOf && paid.has(p.restOf))).map(p => p.id) : [abs.payments[0].id]);
  const all = new Set(abs.payments.map(p => p.id));
  const label = sessionLabel(c, date), price = c.billing.formula === "seance" && cents(c.billing.price) > 0 ? c.billing.price : null;
  return mapPayments(w, c.id, list => list.filter(p => !(p && all.has(p.id) && !keep.has(p.id))).map(p => {
    if (!p || !keep.has(p.id)) return p;
    /** @type {Payment} */
    const n = { ...p, kind: "seance", of: date, logId, label: p.restOf ? restLabel(label) : label };
    if (!paid.size && price !== null) n.amount = price;
    return n;
  }));
}

/**
 * Séances des 30 derniers jours (depuis le début de la formule) que l'élève a faites et que rien n'a comptées : arrêtées en
 * route un jour qui compte, ou terminées avant que l'app ne les compte toute seule. La fiche les montre, le coach décide. La
 * plus récente d'abord. N'y sont pas : celles qu'il a choisi de ne pas compter, et celles que son compte à la main couvre
 * déjà (`handCovered`) : on ne propose jamais de compter deux fois.
 * @param {World} w @param {Client} c @param {string} today @returns {{ date: string, log: SessionLog }[]}
 */
export function uncountedSessions(w, c, today) {
  const b = c && c.billing;
  if (!b || c.status === "termine" || (b.formula === "seance" ? !(cents(b.price) > 0) : b.formula !== "forfait")) return [];
  const from = shift(today, -UNCOUNTED_DAYS), start = isKey(b.start) && b.start > from ? b.start : from, waived = waivedOf(b);
  /** @type {{ date: string, log: SessionLog }[]} */
  const out = [];
  for (const e of logDays(daysOf(w, c.id))) {
    if (e.key < start) break;
    if (e.key > today || !countsAlone(w, c, e.key) || absenceCharge(c, e.key)) continue;
    for (const l of logsOf(e.day)) if (l.by !== "coach" && l.status !== "en_cours" && (l.status === "faite" || setsOf(l).length) && !waived.includes(l.id) && !sessionCharge(c, l, e.key)) out.push({ date: e.key, log: l });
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
  const noted = paymentsOf(c).filter(p => p.date >= start && !p.logId && ["libre", "autre", "seance"].includes(payFor(c, p).kind) && !p.restOf);
  const free = list.filter(x => { const i = noted.findIndex(p => p.date === x.date); if (i >= 0) noted.splice(i, 1); return i < 0; });
  const more = Math.floor(noted.reduce((n, p) => n + cents(p.amount), 0) / cents(b.price));
  return free.slice(0, Math.max(0, free.length - more));
}

/* ================= Remise au propre (à chaque synchronisation) ================= */

/**
 * - Séance qui n'existe plus, ou rouverte et pas encore reterminée : elle rend ce qu'elle avait coûté (`releaseSession` ; un
 *   paiement encaissé reste), et comptera de nouveau si elle est terminée.
 * - Monde enregistré avec la même absence facturée deux fois (C01), ou l'absence et la séance du même jour : une seule
 *   reste demandée.
 * Même monde s'il n'y a rien à faire. @param {World} w @param {string} clientId @returns {World}
 */
export function tidyMoney(w, clientId) {
  const c = clientOf(w, clientId), b = c && c.billing;
  if (!c || !b) return w;
  const pays = paymentsOf(c);
  let n = w;
  const drop = pays.some(p => !p.kind && p.id.startsWith("pay_abs_")) ? twins(c, pays) : null;
  if (drop && drop.size) n = mapPayments(n, c.id, list => list.filter(p => !(p && drop.has(p.id))));
  const ids = [...new Set([...pays.filter(p => p.status !== "paye" && typeof p.logId === "string").map(p => /** @type {string} */ (p.logId)), ...arr(b.counted), ...arr(b.countedBefore)])];
  if (!ids.length) return n;
  const live = new Set();
  for (const e of logDays(daysOf(w, c.id))) for (const l of logsOf(e.day)) if (l.status !== "en_cours" && countsForAgenda(l)) live.add(l.id);
  for (const id of ids) if (!live.has(id)) n = releaseSession(n, c.id, id);
  return n;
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
 * Une chose à payer : un paiement en attente (`payment`), les séances au-delà du forfait (`count`), ou une échéance à venir
 * pas encore demandée (`ahead`, `of`), payable d'avance. `cents` : montant ; `date` : échéance.
 * @typedef {{ key: string, kind: PayKind|'libre', label: string, date: string, cents: number, payment: Payment|null,
 *   of: string|null, ahead: boolean, count?: number }} DueItem
 */
/**
 * Ce qu'un élève a à payer, dans l'ordre : ses paiements en attente (la plus ancienne échéance d'abord), ses séances au-delà
 * du forfait, puis ses échéances à venir (`o.ahead` au plus, 1 par défaut), pas encore demandées ni payées, hors pause.
 * @param {Client|null|undefined} c @param {string} today @param {{ ahead?: number }} [o] @returns {DueItem[]}
 */
export function dueItems(c, today, o = {}) {
  const b = c && c.billing;
  if (!c || !b) return [];
  /** @type {DueItem[]} */
  const out = paymentsOf(c).filter(p => p.status !== "paye" && cents(p.amount) > 0)
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
    .map(p => { const f = payFor(c, p); return { key: p.id, kind: f.kind, label: p.label || `Paiement du ${fmtDM(p.date)}`, date: p.date, cents: cents(p.amount), payment: p, of: f.of, ahead: false }; });
  const u = forfaitUsage(b), unit = forfaitUnit(b);
  if (u && u.over > 0 && unit > 0) out.push({ key: "au_dela", kind: "au_dela", label: overLabel(u.over), date: today, cents: Math.round(unit * u.over * 100), payment: null, of: null, ahead: false, count: u.over });
  if (c.status === "termine" || !isKey(b.nextDue) || !(cents(b.price) > 0)) return out;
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

/**
 * Comment se répartit un montant reçu (en €) : sur ce que le coach a choisi (`key` : une chose à payer, ou « tout » ce qui
 * est dû, du plus ancien au plus récent), puis, avec `spill`, sur ce qui suit (le reste de ce qui est dû, puis les
 * échéances à venir, payées d'avance). Chaque ligne dit ce qui est payé et ce qu'il en reste dû. Plus d'argent que de
 * choses à payer : compté sur la dernière ligne (`extra`). Montants en centimes.
 * `picked` : nombre de choses choisies ; `wanted` : ce qui était dû sur elles ; `short` : ce qui manque ; `over` : ce qui
 * dépasse ; `next` : ce que le surplus peut payer. null : rien à payer à cette clé, ou montant sans valeur.
 * @param {Client|null|undefined} c @param {{ key: string, amount: number, spill?: boolean }} a @param {string} today
 * @returns {{ lines: { item: DueItem, paid: number, rest: number }[], picked: number, wanted: number, short: number, over: number, extra: number, next: DueItem[] }|null}
 */
export function payPlan(c, a, today) {
  const all = dueItems(c, today, { ahead: 12 });
  const picked = a.key === "tout" ? all.filter(x => !x.ahead) : all.filter(x => x.key === a.key);
  const got = isNum(a.amount) ? cents(a.amount) : 0;
  if (!picked.length || !(got > 0)) return null;
  const wanted = picked.reduce((n, x) => n + x.cents, 0);
  const rest = all.filter(x => !picked.includes(x));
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
