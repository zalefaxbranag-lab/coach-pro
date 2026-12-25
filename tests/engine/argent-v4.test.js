// @ts-check
// Lot v4-argent : jamais un montant demandé deux fois, jamais un montant dû qui disparaît sans que le coach l'ait décidé,
// toujours une phrase qui dit ce qui vient de se passer, et un geste annulé rend exactement l'état d'avant.
// - C01 : une absence compte une fois par date, quel que soit le chemin ; « Remettre » la rend ; une séance notée la remplace.
// - C02 : au renouvellement, les séances au-delà du forfait sont déduites, facturées ou offertes, comme la feuille l'écrit.
// - C03 : une échéance est couverte par SON paiement (déplacé, supprimé, payé d'avance, pause, anciens mondes).
// - C04 : « À la séance » et forfait : une séance terminée par l'élève compte toute seule, une fois.
// - C05 et paiement partiel : ce qui est dû d'abord ; ce qui manque reste dû.
// - Partout les mêmes totaux : Activité, fiche, file, relance, export CSV.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { store } from "../../src/lib/store.js";
import { eur } from "../../src/lib/format.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { activityOf, paymentRows, pauseMoneyText, awaitedWords } from "../../src/views/coach/activity-data.js";
import { draftOf } from "../../src/views/coach/activity-remind.js";
import { moneyOf } from "../../src/views/coach/clients.js";
import { countRule, nextDueText, dueSub, spillNames, spillsExactly, shortText, takenText, movedText, deleteText, keepDebtText, overOptions, renewText, absenceBackText, logCostText, sessionMoneyText } from "../../src/views/coach/money-words.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} [h] @param {number} [m] */
const T = (key, h = 9, m = 0) => tsAt(key, h, m, TZ);
/** Espaces insécables → espaces. @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** Lundi. */
const DAY = "2026-12-21";

/** @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
/**
 * Tom : arrivé le 1er décembre (`join` : un autre jour, null : invitation pas encore ouverte), programme lundi, mercredi,
 * vendredi. @param {any} billing @param {{ format?: string, coachDays?: number[], join?: string|null, id?: string }} [o] @returns {World}
 */
function tom(billing, o = {}) {
  const t = T("2026-12-01", 8), id = o.id || "tom";
  let w = E.addClient(blank(t), { firstName: "Tom", level: "complet", timezone: TZ, id, sex: "M", format: o.format || "distance", coachDays: o.coachDays, templateId: "tpl-fullbody-debutant" }, t);
  w = E.setBilling(w, { clientId: id, start: "2026-12-01", nextDue: null, ...billing }, t);
  const join = o.join === undefined ? "2026-12-01" : o.join;
  return join ? E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, T(join, 9)) : w;
}
/** @param {World} w @param {string} [id] @returns {any} */
const bill = (w, id = "tom") => /** @type {any} */ (E.clientOf(w, id)).billing;
/** @param {World} w @returns {any} */
const cl = w => E.clientOf(w, "tom");
/** « 2026-12-23 150 en_attente Séance du 23 déc. » @param {World} w @param {string} [id] */
const pays = (w, id = "tom") => bill(w, id).payments.map((/** @type {any} */ p) => `${p.date} ${p.amount} ${p.status} ${p.label}`);
/** « 9/10 » @param {World} w */
const count = w => { const u = /** @type {any} */ (E.forfaitUsage(bill(w))); return `${u.used}/${u.total}`; };
/** Synchronisations de chaque jour, de `from` à `to`. @param {World} w @param {string} from @param {string} to */
function live(w, from, to) { for (let k = from; k <= to; k = addDays(k, 1)) w = E.syncWorld(w, T(k, 7)); return w; }

/**
 * L'élève fait une séance dans son app : commencée, quelques séries, puis terminée, laissée ouverte (`stop`) ou arrêtée par
 * une alerte (`alert`). @param {World} w @param {string} key @param {{ h?: number, id?: string, sid?: string, stop?: boolean, alert?: boolean }} [o]
 */
function train(w, key, o = {}) {
  const t = T(key, o.h || 18), id = o.id || `log_tom_${key}`;
  const sid = o.sid || /** @type {any} */ (E.programFor(w, "tom")).sessions[0].id;
  let x = E.startSession(w, { clientId: "tom", id, sessionId: sid }, t);
  assert.notEqual(x, w, `séance commencée le ${key}`);
  const plan = E.todayFor(x, "tom", t);
  const it = plan.items.find((/** @type {any} */ i) => i.sets.length && i.exerciseId && i.unit !== "sec" && i.unit !== "m") || plan.items[0];
  x = E.logSets(x, { clientId: "tom", sets: [0, 1].map(i => ({ itemId: it.itemId, exerciseId: it.exerciseId, reps: 8, at: t + (5 + i) * 60000 })) }, t + 10 * 60000);
  if (o.alert) return E.reportAlert(x, { clientId: "tom", kind: "malaise", source: "bouton", id: "al1" }, t + 12 * 60000);
  if (o.stop) return x;
  const y = E.finishSession(x, { clientId: "tom", rpe: 6 }, t + 40 * 60000);
  assert.notEqual(y, x, `séance terminée le ${key}`);
  return y;
}

/**
 * Les mêmes totaux partout pour un élève : reste dû (fiche, export CSV, ligne d'Activité, attendu du mois), en retard
 * (Activité, cartes de la file) et montant de chaque relance. @param {World} w @param {number} now @param {string} [id]
 * @returns {{ due: number, late: number, paid: number }} en €
 */
function agree(w, now, id = "tom") {
  const c = /** @type {any} */ (E.clientOf(w, id)), a = activityOf(w, now), row = a.rows.find(r => r.client.id === id);
  const sum = (/** @type {any[]} */ l) => l.reduce((n, p) => n + E.cents(p.amount), 0) / 100;
  const open = E.paymentsOf(c).filter(p => p.status !== "paye"), due = sum(open), paid = sum(E.paymentsOf(c).filter(p => p.status === "paye"));
  const csv = paymentRows({ ...w, clients: [c] }, now, "élève", { year: "tout" }).slice(1);
  assert.equal(csv.reduce((n, r) => n + Number(r[7]), 0), due, "CSV : reste dû = fiche");
  assert.equal(csv.filter(r => r[5] === "Payé").reduce((n, r) => n + Number(r[4]), 0), paid, "CSV : payé = fiche");
  const cards = E.queue(w, now, { all: true }).filter(x => x.clientId === id && x.ref && x.ref.kind === "paiement");
  const late = cards.reduce((n, x) => n + x.ref.amount, 0);
  assert.equal((row ? row.lateSum : 0) / 100, late, "Activité : en retard = cartes de la file");
  assert.equal(E.dueItems(c, E.todayOf(c, now)).filter(x => x.payment).reduce((n, x) => n + x.cents, 0) / 100, due, "« Ajouter un paiement » propose tout ce qui est dû");
  for (const x of cards) {
    const p = open.find(q => q.id === x.ref.paymentId);
    assert.ok(p, "une carte parle d'un paiement encore dû");
    assert.ok(sp(draftOf(w, { kind: "paiement", client: c, payment: /** @type {any} */ (p), daysLate: 9 }, now)).includes(sp(eur(p.amount))), "la relance dit ce qui reste dû");
  }
  return { due, late, paid };
}
/** Fait un geste dans le magasin, puis « Annuler » : le monde d'avant, exactement. @param {World} w @param {(x: World) => World} fn */
async function undone(w, fn) {
  await store.init(w);
  const before = JSON.stringify(store.get());
  const token = store.update("geste", fn);
  assert.ok(token, "le geste a changé quelque chose");
  store.revert(/** @type {any} */ (token));
  assert.equal(JSON.stringify(store.get()), before, "« Annuler » rend exactement l'état d'avant");
}

/* ================= C01 : une absence, une fois ================= */

/** Forfait en présentiel, 8 sur 10 ; le vendredi 18 n'est pas noté : carte d'absence le samedi 19. @param {any} [b] */
const missed = b => tom({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 8, ...b }, { format: "presentiel" });
const ABS = "c-act-abs-tom-2026-12-18", SAT = T("2026-12-19", 10);

test("C01 : décompter, « Remettre », décompter encore : une seule séance de moins ; « Remettre » rend la séance et le dit", async () => {
  let w = missed();
  const card = E.queue(w, SAT, { all: true }).find(x => x.id === ABS);
  assert.ok(card && card.actions.some(a => a.id === "decompter"), "la carte d'absence propose « Décompter »");
  w = E.resolveCard(w, ABS, "decompter", SAT);
  assert.deepEqual([count(w), bill(w).absences], ["9/10", ["2026-12-18"]]);
  assert.equal(sp(absenceBackText(cl(w), "2026-12-18")), "Remise dans la file : la séance du 18 déc. est rendue au forfait (8 sur 10).");
  const back = E.cardBack(w, { cardId: ABS }, SAT);
  assert.deepEqual([count(back), bill(back).absences, back.cards[ABS]], ["8/10", undefined, undefined]);
  assert.deepEqual(bill(back), bill(missed()), "exactement l'état d'avant");
  const again = E.resolveCard(back, ABS, "decompter", SAT);
  assert.deepEqual([count(again), bill(again).absences], ["9/10", ["2026-12-18"]]);
  // Deux fois le même geste (double toucher, autre écran) : rien de plus.
  assert.equal(E.resolveCard(again, ABS, "decompter", SAT), again);
  await undone(w, x => E.cardBack(x, { cardId: ABS }, SAT));
  await undone(back, x => E.resolveCard(x, ABS, "decompter", SAT));
});

test("C01 : absence décomptée, puis la séance notée ce jour-là : la séance remplace l'absence, un seul décompte", () => {
  const w = E.resolveCard(missed(), ABS, "decompter", SAT);
  assert.equal(sp(logCostText(cl(w), "2026-12-18")), "Déjà décomptée du forfait avec l'absence de ce jour-là : rien de plus (9 sur 10).");
  const done = E.logSessionForClient(w, { clientId: "tom", date: "2026-12-18", id: "logA" }, SAT);
  assert.deepEqual([count(done), bill(done).absences, bill(done).counted], ["9/10", undefined, ["logA"]]);
  // « Remettre » d'abord, puis noter la séance : pareil.
  const back = E.logSessionForClient(E.cardBack(w, { cardId: ABS }, SAT), { clientId: "tom", date: "2026-12-18", id: "logA" }, SAT);
  assert.deepEqual(bill(back), bill(done));
  // La séance retirée (notée par erreur) rend sa place : 8 sur 10, et la carte d'absence peut revenir.
  assert.equal(count(E.releaseSession(done, "tom", "logA")), "8/10");
  assert.equal(done.cards[ABS], undefined);
});

test("C01 : à la séance : un seul paiement ; « Remettre » le retire ; encaissé, il n'est jamais effacé, et c'est dit", () => {
  let w = missed({ formula: "seance", price: 45 });
  w = E.resolveCard(w, ABS, "decompter", SAT);
  assert.deepEqual(pays(w), ["2026-12-18 45 en_attente Séance du 18 déc. (absence)"]);
  assert.equal(sp(absenceBackText(cl(w), "2026-12-18")), "Remise dans la file : les 45 € de la séance du 18 déc. ne sont plus demandés.");
  assert.deepEqual(pays(E.cardBack(w, { cardId: ABS }, SAT)), []);
  const twice = E.resolveCard(E.cardBack(w, { cardId: ABS }, SAT), ABS, "decompter", SAT);
  assert.deepEqual(pays(twice), pays(w), "remise puis facturée : un seul paiement");
  // Séance notée : le même paiement devient celui de la séance.
  const logged = E.logSessionForClient(w, { clientId: "tom", date: "2026-12-18", id: "logA" }, SAT);
  assert.deepEqual(pays(logged), ["2026-12-18 45 en_attente Séance du 18 déc."]);
  // Encaissé, puis « Remettre » : l'argent reste noté, le message le dit, et rien ne se facture une deuxième fois.
  const cashed = E.markPaid(w, { clientId: "tom", paymentId: bill(w).payments[0].id }, SAT);
  assert.equal(sp(absenceBackText(cl(cashed), "2026-12-18")), "Remise dans la file. Les 45 € déjà encaissés restent notés : ils régleront sa prochaine séance. Si tu les rends, supprime ce paiement depuis sa fiche.");
  const back = E.cardBack(cashed, { cardId: ABS }, SAT);
  assert.deepEqual(pays(back), ["2026-12-18 45 paye Séance du 18 déc. (absence)"]);
  const card = E.queue(back, SAT, { all: true }).find(x => x.id === ABS);
  assert.ok(card);
  assert.match(sp(card.why), /^Déjà payée \(45 €\)\./);
  assert.equal(card.actions.some(a => a.id === "decompter"), false, "plus de « Facturer » : c'est déjà payé");
  assert.equal(E.resolveCard(back, ABS, "decompter", SAT), back);
  assert.equal(sp(logCostText(cl(back), "2026-12-18")), "Déjà payée pour ce jour-là (45 €) : rien de plus n'est demandé.");
  assert.deepEqual(pays(E.logSessionForClient(back, { clientId: "tom", date: "2026-12-18", id: "logA" }, SAT)), ["2026-12-18 45 paye Séance du 18 déc."]);
});

test("C01 : absence décomptée, forfait renouvelé, puis « Remettre » : la séance payée revient dans le forfait en cours, jamais décomptée deux fois", () => {
  let w = E.resolveCard(missed({ sessionsUsed: 9 }), ABS, "decompter", SAT);
  assert.equal(count(w), "10/10");
  w = E.renewForfait(w, { clientId: "tom", payment: "en_attente" }, T(DAY));
  assert.deepEqual([count(w), bill(w).absencesBefore], ["0/10", ["2026-12-18"]]);
  // Remise puis décomptée encore : rien ne bouge deux fois.
  assert.equal(sp(absenceBackText(cl(w), "2026-12-18")), "Remise dans la file : la séance du 18 déc. est rendue, le forfait en cours passe à 11 séances.");
  const back = E.cardBack(w, { cardId: ABS }, T(DAY));
  assert.deepEqual([count(back), bill(back).carried], ["0/11", 1]);
  assert.equal(count(E.resolveCard(back, ABS, "decompter", T(DAY))), "1/11", "dans le nouveau forfait, une seule fois");
  assert.equal(E.forfaitBought(bill(back)), 10, "le renouvellement suivant repart des 10 séances achetées");
  // Finalement, l'élève était là : la séance notée prend la place de l'absence dans l'ancien forfait, le nouveau n'en compte aucune.
  const came = E.logSessionForClient(w, { clientId: "tom", date: "2026-12-18", id: "logA" }, T(DAY));
  assert.deepEqual([count(came), bill(came).absencesBefore, bill(came).counted, bill(came).countedBefore], ["0/10", undefined, undefined, ["logA"]]);
});

test("C01 et C02 : une absence offerte au renouvellement n'a rien coûté : « Remettre » ne donne pas une séance de plus", () => {
  const w = E.resolveCard(missed({ sessionsUsed: 10 }), ABS, "decompter", SAT);
  assert.equal(count(w), "11/10");
  const free = E.renewForfait(w, { clientId: "tom", over: "offrir" }, T(DAY));
  assert.equal(absenceBackText(cl(free), "2026-12-18"), "");
  assert.equal(count(E.cardBack(free, { cardId: ABS }, T(DAY))), "0/10");
  // Déduite ou facturée, elle a compté : « Remettre » la rend.
  assert.equal(count(E.cardBack(E.renewForfait(w, { clientId: "tom" }, T(DAY)), { cardId: ABS }, T(DAY))), "1/11");
  assert.equal(count(E.cardBack(E.renewForfait(w, { clientId: "tom", over: "facturer" }, T(DAY)), { cardId: ABS }, T(DAY))), "0/11");
});

test("C01 : une donnée déjà abîmée (la même date deux fois) se lit et se corrige comme une seule", () => {
  let w = missed();
  w = { ...w, clients: w.clients.map(c => ({ ...c, billing: { ...c.billing, sessionsUsed: 10, absences: ["2026-12-18", "2026-12-18"] } })) };
  assert.equal(count(w), "9/10");
  assert.equal(/** @type {any} */ (E.forfaitUsage(bill(w))).absences, 1);
  assert.equal(count(E.logSessionForClient(w, { clientId: "tom", date: DAY, id: "logA" }, T(DAY, 19))), "10/10");
  assert.equal(count(E.setBilling(w, { clientId: "tom", price: 460 }, T(DAY))), "9/10");
  assert.equal(count(E.cardBack({ ...w, cards: { [ABS]: { done: SAT } } }, { cardId: ABS }, SAT)), "8/10");
  // À la séance : la même absence facturée deux fois ne reste demandée qu'une fois, l'encaissé n'est jamais touché.
  let s = missed({ formula: "seance", price: 45 });
  const p = { date: "2026-12-18", amount: 45, status: "en_attente", label: "Séance du 18 déc. (absence)" };
  const two = (/** @type {any} */ a, /** @type {any} */ b) => ({ ...s, clients: s.clients.map(c => ({ ...c, billing: { ...c.billing, payments: [{ ...p, id: "pay_abs_tom_2026-12-18", ...a }, { ...p, id: "pay_tom_1", ...b }] } })) });
  assert.equal(pays(E.syncWorld(two({}, {}), T(DAY))).length, 1);
  assert.deepEqual(pays(E.syncWorld(two({ status: "paye", paidOn: DAY }, {}), T(DAY))), ["2026-12-18 45 paye Séance du 18 déc. (absence)"]);
  assert.deepEqual(pays(E.syncWorld(two({}, { status: "paye", paidOn: DAY }), T(DAY))), ["2026-12-18 45 paye Séance du 18 déc. (absence)"]);
  assert.equal(pays(E.syncWorld(two({ status: "paye" }, { status: "paye" }), T(DAY))).length, 2, "deux encaissés : c'est au coach de voir");
});

/* ================= C02 : séances au-delà du forfait ================= */

test("C02 : 13 sur 10, renouvelé : déduites par défaut, facturées ou offertes ; le compte et l'argent suivent la feuille", async () => {
  const w = missed({ sessionsUsed: 13 }), t = T(DAY);
  const planOf = (/** @type {any} */ over) => E.renewPlan(bill(w), { total: 10, carry: 0, over });
  assert.deepEqual(overOptions(planOf).map(o => [o.value, o.label, sp(o.sub)]), [
    ["deduire", "Les déduire du nouveau forfait", "Il démarre à 3 sur 10, il en restera 7. Rien de plus à payer."],
    ["facturer", "Les facturer à part", "135 € « en attente » en plus du forfait : 3 × 45 €, le prix d'une séance du forfait."],
    ["offrir", "Les offrir", "Elles ne sont plus comptées ni demandées."],
  ]);
  const said = (/** @type {any} */ over) => sp(renewText(planOf(over), { price: 450, pays: true, paid: false }));
  // Sans rien préciser : déduites, jamais disparues.
  const d = E.renewForfait(w, { clientId: "tom", payment: "en_attente" }, t);
  assert.equal(said("deduire"), "Ça donnera : 3 séances décomptées sur 10, il en restera 7. 450 € en attente.");
  assert.deepEqual([count(d), agree(d, t).due], ["3/10", 450]);
  const f = E.renewForfait(w, { clientId: "tom", over: "facturer", payment: "en_attente" }, t);
  assert.equal(said("facturer"), "Ça donnera : 10 séances à faire. 450 € en attente, et 135 € en attente pour les 3 séances en plus.");
  assert.deepEqual([count(f), pays(f)], ["0/10", [`${DAY} 450 en_attente Forfait 10 séances`, `${DAY} 135 en_attente 3 séances au-delà du forfait`]]);
  assert.equal(agree(f, t).due, 585);
  const o = E.renewForfait(w, { clientId: "tom", over: "offrir", payment: "en_attente" }, t);
  assert.equal(said("offrir"), "Ça donnera : 10 séances à faire. 450 € en attente.");
  assert.deepEqual([count(o), agree(o, t).due], ["0/10", 450]);
  // Un compte de départ fixé à la main : ce qu'il ne reprend pas est facturé, jamais oublié.
  const one = E.renewForfait(w, { clientId: "tom", sessionsUsed: 1, payment: "en_attente" }, t);
  assert.deepEqual([count(one), pays(one)[1]], ["1/10", `${DAY} 90 en_attente 2 séances au-delà du forfait`]);
  assert.equal(E.renewForfait(w, { clientId: "tom", over: "oublier" }, t), w, "choix inconnu : refusé");
  // Plus de séances en plus que le nouveau forfait n'en compte : dit, et toujours dues.
  const big = missed({ sessionsUsed: 22 });
  assert.match(sp(overOptions(x => E.renewPlan(bill(big), { total: 10, over: x }))[0].sub), /^Il démarre à 12 sur 10 : 2 séances déjà au-delà\./);
  assert.equal(count(E.renewForfait(big, { clientId: "tom" }, t)), "12/10");
  // Sans tarif, rien à facturer : elles restent comptées.
  const free = E.setBilling(w, { clientId: "tom", price: 0 }, t);
  assert.deepEqual(overOptions(x => E.renewPlan(bill(free), { total: 10, over: x })).map(x => x.value), ["deduire", "offrir"]);
  assert.equal(count(E.renewForfait(free, { clientId: "tom", over: "facturer" }, t)), "3/10");
  await undone(w, x => E.renewForfait(x, { clientId: "tom", over: "facturer", payment: "en_attente" }, t));
});

test("C02 : le prix d'une séance au-delà est celui du forfait acheté (10 séances + 2 reportées : 45 €, pas 37,50 €)", () => {
  let w = E.renewForfait(missed(), { clientId: "tom", carry: 2, payment: "paye" }, T(DAY));
  assert.deepEqual([count(w), E.forfaitUnit(bill(w))], ["0/12", 45]);
  w = E.setBilling(w, { clientId: "tom", sessionsUsed: 13 }, T("2027-01-20"));
  const n = E.renewForfait(w, { clientId: "tom", over: "facturer" }, T("2027-01-20"));
  assert.deepEqual([count(n), pays(n).at(-1)], ["0/10", "2027-01-20 45 en_attente 1 séance au-delà du forfait"]);
});

test("C02 : « Forfait dépassé, ajoute un paiement » : payer les séances en plus complète le forfait, elles ne sont plus dues deux fois", () => {
  const w = missed({ sessionsUsed: 13 }), t = T(DAY);
  const [it] = E.dueItems(cl(w), DAY);
  assert.deepEqual([it.key, it.label, it.cents, sp(dueSub(it, DAY, { unit: 45 }))], ["au_dela", "3 séances au-delà du forfait", 13500, "45 € la séance, au prix du forfait"]);
  const n = E.takePayment(w, { clientId: "tom", key: "au_dela", amount: 135 }, t);
  assert.deepEqual([count(n), pays(n)], ["13/13", [`${DAY} 135 paye 3 séances au-delà du forfait`]]);
  // Plus rien n'est dû ; le forfait lui-même, que rien n'a jamais demandé ici, est seulement proposé (RC1-01).
  assert.deepEqual(E.dueItems(cl(n), DAY).map(x => [x.label, x.ahead, x.missed]), [["Forfait 10 séances", true, true]]);
  const r = E.renewForfait(n, { clientId: "tom", payment: "en_attente" }, T("2026-12-22"));
  assert.deepEqual([count(r), pays(r).at(-1)], ["0/10", "2026-12-22 450 en_attente Forfait 10 séances"], "renouvelé : 10 séances, comme acheté");
  // Payées en partie : le reste est demandé, le forfait est complété une seule fois.
  const part = E.takePayment(w, { clientId: "tom", key: "au_dela", amount: 100 }, t);
  assert.deepEqual([count(part), pays(part)], ["13/13", [`${DAY} 100 paye 3 séances au-delà du forfait`, `${DAY} 35 en_attente 3 séances au-delà du forfait (reste)`]]);
});

test("C02 : quitter un forfait dépassé : ses séances en plus se facturent à part, rien ne disparaît", () => {
  const w = missed({ sessionsUsed: 13 }), t = T(DAY);
  const n = E.setBilling(E.billOver(w, { clientId: "tom" }, t), { clientId: "tom", formula: "mensuel", price: 150, nextDue: DAY }, t);
  assert.deepEqual(pays(E.syncWorld(n, t)), [`${DAY} 135 en_attente 3 séances au-delà du forfait`, `${DAY} 150 en_attente Abonnement de décembre`]);
  const fine = missed();
  assert.equal(E.billOver(fine, { clientId: "tom" }, t), fine, "rien au-delà : même monde");
});

/* ================= C03 : une échéance, son paiement ================= */

const MONTH = { formula: "mensuel", price: 150 };

test("C03 : « je te paie décembre avec janvier » : l'échéance repoussée au jour de la suivante, les deux sont demandées", async () => {
  let w = live(tom({ ...MONTH, nextDue: "2026-12-05" }), "2026-12-05", "2026-12-20");
  assert.deepEqual(pays(w), ["2026-12-05 150 en_attente Abonnement de décembre"]);
  const id = bill(w).payments[0].id, t = T("2026-12-20", 10);
  await undone(w, x => E.editPayment(x, { clientId: "tom", paymentId: id, date: "2027-01-05" }, t));
  w = E.editPayment(w, { clientId: "tom", paymentId: id, date: "2027-01-05" }, t);
  assert.equal(activityOf(w, T("2027-01-02")).expected, 30000, "janvier : décembre repoussé et janvier, attendus tous les deux");
  w = live(w, "2026-12-21", "2027-01-20");
  assert.deepEqual(pays(w), ["2027-01-05 150 en_attente Abonnement de décembre", "2027-01-05 150 en_attente Abonnement de janvier"]);
  assert.equal(agree(w, T("2027-01-20")).due, 300);
  assert.equal(E.syncBilling(w, "tom", T("2027-01-20", 8)), w, "rien de plus au passage suivant");
});

test("C03 : monde d'avant (paiements sans `kind`) : l'échéance d'origine se lit dans l'identifiant, même déjà déplacée", () => {
  const w0 = tom({ ...MONTH, nextDue: "2027-01-05" });
  const old = (/** @type {any[]} */ list) => ({ ...w0, clients: w0.clients.map(c => ({ ...c, billing: { ...c.billing, payments: list } })) });
  // Déplacé avant la mise à jour : l'identifiant dit décembre.
  const moved = live(old([{ id: "pay_tom_2026-12-05", date: "2027-01-05", amount: 150, status: "en_attente", label: "Abonnement de décembre" }]), "2027-01-04", "2027-01-06");
  assert.deepEqual(pays(moved), ["2027-01-05 150 en_attente Abonnement de décembre", "2027-01-05 150 en_attente Abonnement de janvier"]);
  // Payé d'avance à la main, daté de l'échéance (ce que proposait la feuille) : il la règle toujours.
  const ahead = live(old([{ id: "pay_tom_abc", date: "2027-01-05", amount: 150, status: "paye", paidOn: "2027-01-02", label: "Paiement du 5 janv." }]), "2027-01-04", "2027-01-06");
  assert.deepEqual(pays(ahead), ["2027-01-05 150 paye Paiement du 5 janv."]);
  assert.equal(nextDueText(cl(ahead), "2027-01-06"), "Prochaine échéance : ven.\u00a05\u00a0févr., puis le 5 de chaque mois.");
  // Le même, repoussé ensuite : il règle toujours janvier, février est demandé.
  const t = T("2027-01-07"), p = bill(ahead).payments[0].id;
  const later = live(E.editPayment(ahead, { clientId: "tom", paymentId: p, date: "2027-02-05" }, t), "2027-01-08", "2027-02-06");
  assert.deepEqual(pays(later), ["2027-02-05 150 paye Paiement du 5 janv.", "2027-02-05 150 en_attente Abonnement de février"]);
  // Un paiement à part, saisi un autre jour puis déplacé au 5 : ce n'est pas l'abonnement.
  const other = E.editPayment(old([{ id: "pay_tom_x", date: "2026-12-28", amount: 40, status: "paye", paidOn: "2026-12-28", label: "Bilan" }]), { clientId: "tom", paymentId: "pay_tom_x", date: "2027-01-05" }, T("2026-12-29"));
  assert.equal(pays(live(other, "2027-01-05", "2027-01-05")).length, 2);
});

test("C03 : paiement supprimé, à part, ou payé d'avance : l'échéance est demandée une fois, ni plus ni moins", async () => {
  const w = tom({ ...MONTH, nextDue: "2026-12-28" }), t = T(DAY);
  // À part, daté du même jour : l'abonnement est demandé quand même.
  const apart = live(E.addPayment(w, { clientId: "tom", amount: 40, date: "2026-12-28", status: "paye", kind: "autre", label: "Bilan" }, t), DAY, "2026-12-29");
  assert.deepEqual(pays(apart), ["2026-12-28 40 paye Bilan", "2026-12-28 150 en_attente Abonnement de décembre"]);
  // Payé d'avance : rien de plus ce jour-là, le mois suivant est demandé.
  const ahead = E.takePayment(w, { clientId: "tom", key: "ech:2026-12-28", amount: 150 }, t);
  assert.deepEqual(pays(live(ahead, DAY, "2027-01-27")), ["2026-12-28 150 paye Abonnement de décembre"]);
  assert.equal(pays(live(ahead, DAY, "2027-01-28")).length, 2);
  const a = activityOf(ahead, t), row = /** @type {any} */ (a.rows.find(r => r.client.id === "tom"));
  assert.deepEqual([a.expected, row.nextDue], [0, "2027-01-28"], "Activité : plus rien d'attendu en décembre");
  assert.equal(sp(nextDueText(cl(ahead), DAY)), "Prochaine échéance : jeu. 28 janv., puis le 28 de chaque mois. Celle du 28 déc. est déjà payée.");
  // Supprimé avant l'échéance : elle sera demandée. Supprimé après : le coach l'a décidé, elle ne revient pas.
  const gone = E.removePayment(ahead, { clientId: "tom", paymentId: bill(ahead).payments[0].id }, t);
  assert.deepEqual(pays(live(gone, DAY, "2026-12-28")), ["2026-12-28 150 en_attente Abonnement de décembre"]);
  const due = live(w, DAY, "2026-12-28");
  assert.deepEqual(pays(live(E.removePayment(due, { clientId: "tom", paymentId: bill(due).payments[0].id }, T("2026-12-28")), "2026-12-28", "2027-01-27")), []);
  await undone(ahead, x => E.removePayment(x, { clientId: "tom", paymentId: bill(ahead).payments[0].id }, t));
});

test("C03 : l'échéance avancée ou reculée de quelques jours garde son paiement d'avance ; d'un mois, c'est la suivante", () => {
  const t = T(DAY), w = E.takePayment(tom({ ...MONTH, nextDue: "2026-12-28" }), { clientId: "tom", key: "ech:2026-12-28", amount: 150 }, t);
  const near = E.setBilling(w, { clientId: "tom", nextDue: "2027-01-02" }, t);
  assert.deepEqual(pays(live(near, DAY, "2027-01-20")), ["2027-01-02 150 paye Abonnement de janvier"], "jamais demandée une deuxième fois, et elle porte son nouveau mois");
  // Deux mois payés d'avance, puis le jour d'échéance change : les deux suivent, mars est demandé.
  const two = E.setBilling(E.takePayment(tom({ ...MONTH, nextDue: "2027-01-28" }), { clientId: "tom", key: "ech:2027-01-28", amount: 300, spill: true }, t), { clientId: "tom", nextDue: "2027-01-05" }, t);
  assert.deepEqual(pays(live(two, DAY, "2027-03-05")), ["2027-01-05 150 paye Abonnement de janvier", "2027-02-05 150 paye Abonnement de février", "2027-03-05 150 en_attente Abonnement de mars"]);
  const far = E.setBilling(w, { clientId: "tom", nextDue: "2027-01-28" }, t);
  assert.deepEqual(pays(live(far, DAY, "2027-01-28")), ["2026-12-28 150 paye Abonnement de décembre", "2027-01-28 150 en_attente Abonnement de janvier"]);
});

test("C03 et pause : une échéance suspendue déjà payée d'avance compte pour la première demandée après la pause", () => {
  const t = T(DAY);
  let w = E.takePayment(tom({ ...MONTH, nextDue: "2026-12-28" }), { clientId: "tom", key: "ech:2026-12-28", amount: 150 }, t);
  w = E.setClientStatus(w, { clientId: "tom", status: "en_pause", until: "2027-01-11" }, t);
  assert.equal(sp(pauseMoneyText(cl(w), DAY)), "Son abonnement est suspendu pendant la pause. L'échéance du lun. 28 déc., déjà payée, comptera pour la première après la pause. Prochaine échéance demandée : dim. 28 févr. (150 €).");
  assert.equal(E.nextAskedDue(cl(w)), "2027-02-28");
  w = live(w, DAY, "2027-01-11");
  w = E.setClientStatus(w, { clientId: "tom", status: "actif" }, T("2027-01-11", 10));
  assert.equal(E.nextAskedDue(cl(w)), "2027-02-28");
  const jan = live(w, "2027-01-12", "2027-01-28");
  assert.deepEqual(pays(jan), ["2027-01-28 150 paye Abonnement de janvier"], "l'argent de décembre règle janvier");
  assert.deepEqual(pays(live(jan, "2027-01-29", "2027-02-28")).slice(1), ["2027-02-28 150 en_attente Abonnement de février"]);
});

test("C03 : du mensuel au forfait, puis retour : le mois déjà demandé n'est pas demandé une deuxième fois", () => {
  let w = live(tom({ ...MONTH, nextDue: "2026-12-05" }), "2026-12-05", "2026-12-10");
  w = E.setBilling(w, { clientId: "tom", formula: "forfait", price: 400, sessionsTotal: 10, start: "2026-12-10", nextDue: null }, T("2026-12-10"));
  assert.deepEqual(E.lastDue(cl(w), "2026-12-20"), { last: "2026-12-05", next: "2027-01-05" });
  assert.equal(E.lastDue(cl(w), "2027-01-05"), null, "un mois plus tard : l'échéance repart d'aujourd'hui");
  assert.equal(E.lastDue(cl(tom({ formula: "seance", price: 50 })), "2026-12-20"), null);
});

test("C03 et pause : échéance payée en partie d'avance : son reste n'est ni demandé ni en retard pendant la pause, il l'est avec la suivante", () => {
  const t = T(DAY);
  let w = E.takePayment(tom({ ...MONTH, nextDue: "2026-12-28" }), { clientId: "tom", key: "ech:2026-12-28", amount: 100 }, t);
  assert.deepEqual(pays(w), ["2026-12-28 100 paye Abonnement de décembre", "2026-12-28 50 en_attente Abonnement de décembre (reste)"]);
  w = E.setClientStatus(w, { clientId: "tom", status: "en_pause", until: "2027-01-20" }, t);
  assert.match(sp(pauseMoneyText(cl(w), DAY)), /L'échéance du lun\. 28 déc\., payée en partie, comptera pour la première après la pause\. 50 € seront alors demandés\./);
  const off = live(w, DAY, "2027-01-15");
  assert.deepEqual([pays(off), agree(off, T("2027-01-15")).late], [["2026-12-28 100 paye Abonnement de décembre"], 0]);
  assert.match(sp(pauseMoneyText(cl(off), "2027-01-15")), /Son paiement d'avance \(100 €\) comptera pour la première échéance après la pause\. 50 € seront alors demandés\./);
  const back = live(E.setClientStatus(off, { clientId: "tom", status: "actif" }, T("2027-01-15", 10)), "2027-01-16", "2027-01-28");
  assert.deepEqual(pays(back), ["2027-01-28 100 paye Abonnement de janvier", "2027-01-28 50 en_attente Abonnement de janvier (reste)"]);
  assert.equal("owing" in bill(back).payments[0], false);
});

/* ================= C04 : une séance faite compte toute seule, une fois ================= */

const UNIT = { formula: "seance", price: 50 };

test("C04 : « À la séance », à distance : une séance terminée dans l'app devient un paiement en attente, une seule fois", async () => {
  let w = train(tom(UNIT), "2026-12-21");
  assert.deepEqual(pays(w), ["2026-12-21 50 en_attente Séance du 21 déc."]);
  assert.equal(agree(w, T(DAY, 20)).due, 50);
  assert.equal(E.billSession(w, { clientId: "tom", date: DAY, logId: `log_tom_${DAY}` }, T(DAY, 20)), w, "déjà comptée");
  assert.equal(E.syncBilling(w, "tom", T(DAY, 20)), w);
  // Notée ensuite par le coach le même jour : refusée, donc jamais comptée deux fois.
  assert.equal(E.logSessionForClient(w, { clientId: "tom", date: DAY }, T(DAY, 20)), w);
  // Une deuxième séance le même jour : son paiement à elle.
  w = train(w, DAY, { h: 20, id: "logB" });
  assert.deepEqual(pays(w), ["2026-12-21 50 en_attente Séance du 21 déc.", "2026-12-21 50 en_attente 2e séance du 21 déc."]);
  await undone(tom(UNIT), x => train(x, DAY));
});

test("C04 : au forfait, à distance : une séance terminée se décompte toute seule ; au mois, rien de plus", () => {
  assert.equal(count(train(tom({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 2 }), DAY)), "3/10");
  assert.deepEqual(pays(train(tom({ ...MONTH, nextDue: "2026-12-28" }), DAY)), []);
});

test("C04 : arrêtée en route, elle ne se facture pas toute seule : la fiche la propose, le coach la facture ou l'offre", async () => {
  const w = train(tom(UNIT), DAY, { alert: true }), t = T(DAY, 20), id = `log_tom_${DAY}`;
  assert.deepEqual(pays(w), []);
  assert.deepEqual(E.uncountedSessions(w, cl(w), DAY).map(x => [x.date, x.log.id]), [[DAY, id]]);
  assert.deepEqual(sessionMoneyText(cl(w), E.uncountedSessions(w, cl(w), DAY)[0].log, DAY), { text: "Elle n'est pas facturée.", act: `La facturer (${eur(50)})` });
  const billed = E.billSession(w, { clientId: "tom", date: DAY, logId: id }, t);
  assert.deepEqual(pays(billed), ["2026-12-21 50 en_attente Séance du 21 déc."]);
  assert.equal(E.uncountedSessions(billed, cl(billed), DAY).length, 0);
  const given = E.offerSession(w, { clientId: "tom", logId: id }, t);
  assert.deepEqual([pays(given), E.uncountedSessions(given, cl(given), DAY).length], [[], 0]);
  assert.equal(E.offerSession(given, { clientId: "tom", logId: id }, t), given);
  assert.equal(pays(E.billSession(given, { clientId: "tom", date: DAY, logId: id }, t)).length, 1, "le coach peut changer d'avis");
  await undone(w, x => E.billSession(x, { clientId: "tom", date: DAY, logId: id }, t));
  await undone(w, x => E.offerSession(x, { clientId: "tom", logId: id }, t));
});

test("C04 : alerte touchée par erreur : la séance rouverte rend son paiement, puis se compte une seule fois à la fin", () => {
  const stopped = train(tom(UNIT), DAY, { alert: true }), t = T(DAY, 18, 14);
  const billed = E.billSession(stopped, { clientId: "tom", date: DAY, logId: `log_tom_${DAY}` }, t);
  const again = E.syncWorld(E.withdrawAlert(billed, { clientId: "tom", id: "al1", mistake: true }, t), t);
  assert.equal(again.days.tom[DAY].sessions?.[0].status, "en_cours");
  assert.deepEqual(pays(again), [], "rouverte : plus rien n'est demandé tant qu'elle n'est pas finie");
  assert.deepEqual(pays(E.finishSession(again, { clientId: "tom", rpe: 6 }, T(DAY, 18, 50))), ["2026-12-21 50 en_attente Séance du 21 déc."]);
});

test("C04 : hybride et présentiel : seuls les jours avec le coach comptent tout seuls ; le coach peut toujours compter les autres", () => {
  // Hybride, lundi avec le coach : mercredi et vendredi se font sans lui.
  const h = tom(UNIT, { format: "hybride", coachDays: [1] });
  assert.equal(pays(train(h, DAY)).length, 1);
  const wed = train(h, "2026-12-23");
  assert.deepEqual([pays(wed), E.uncountedSessions(wed, cl(wed), "2026-12-23")], [[], []], "sans le coach : ni facturée, ni réclamée");
  assert.equal(pays(E.billSession(wed, { clientId: "tom", date: "2026-12-23", logId: "log_tom_2026-12-23" }, T("2026-12-23", 20))).length, 1);
  assert.equal(E.countsAlone(h, cl(h), "2026-12-23"), false);
  // Séance du lundi déplacée au mardi : elle garde le présentiel de son jour.
  const moved = E.moveSession(h, { clientId: "tom", from: DAY, to: "2026-12-22", by: "coach" }, T(DAY, 8));
  assert.notEqual(moved, h, "lundi déplacé à mardi");
  assert.equal(E.countsAlone(moved, cl(moved), "2026-12-22"), true);
  // Hybride sans jour choisi : tout compte (on ne sait pas trier). Présentiel : les jours d'entraînement, pas la séance en plus.
  const free = tom(UNIT, { format: "hybride" });
  assert.equal(pays(train(free, "2026-12-23")).length, 1);
  const p = tom(UNIT, { format: "presentiel" });
  assert.deepEqual([E.countsAlone(p, cl(p), DAY), E.countsAlone(p, cl(p), "2026-12-22")], [true, false]);
});

test("C04 : avec le coach, un rendez-vous compte une fois : notée par le coach puis aussi par l'élève, elle n'est pas facturée deux fois", () => {
  const p = E.logSessionForClient(tom(UNIT, { format: "presentiel" }), { clientId: "tom", date: DAY, id: "logC" }, T(DAY, 12));
  const twice = train(p, DAY, { h: 20 });
  assert.deepEqual(pays(twice), ["2026-12-21 50 en_attente Séance du 21 déc."]);
  assert.deepEqual(E.uncountedSessions(twice, cl(twice), DAY).map(x => x.log.id), [`log_tom_${DAY}`], "la fiche la montre, le coach décide");
  // À distance aussi quand le coach a noté la sienne ; deux séances de l'élève, elles, comptent toutes les deux.
  const far = E.logSessionForClient(tom({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 }), { clientId: "tom", date: DAY, id: "logC" }, T(DAY, 12));
  assert.deepEqual([count(far), count(train(far, DAY, { h: 20 }))], ["1/10", "1/10"]);
});

test("C04 : séance retirée avant d'être payée : son paiement s'en va ; déjà encaissée : l'argent reste noté", () => {
  const w = train(tom(UNIT), DAY), id = `log_tom_${DAY}`, t = T(DAY, 20);
  const log = /** @type {any} */ (w.days.tom[DAY].sessions)[0];
  const drop = (/** @type {World} */ x) => ({ ...x, days: { ...x.days, tom: { ...x.days.tom, [DAY]: { ...x.days.tom[DAY], sessions: [] } } } });
  // La fonction pour « retirer une séance notée par erreur » : elle rend, et dit avant ce qu'elle rendra.
  assert.deepEqual([E.sessionCharge(cl(w), log, DAY)?.by, E.sessionCharge(cl(w), log, DAY)?.paid], ["paiement", false]);
  assert.deepEqual(pays(E.releaseSession(w, "tom", id)), []);
  // Sans passer par elle (journal retiré autrement) : remis au propre à la synchronisation suivante.
  assert.deepEqual(pays(E.syncWorld(drop(w), t)), []);
  // Payée en partie : ce qui reste n'est plus demandé, ce qui est encaissé reste.
  const part = E.takePayment(w, { clientId: "tom", key: `pay_${id}`, amount: 30 }, t);
  assert.deepEqual(pays(part), ["2026-12-21 30 paye Séance du 21 déc.", "2026-12-21 20 en_attente Séance du 21 déc. (reste)"]);
  assert.deepEqual(E.sessionCharge(cl(part), log, DAY)?.cashed, 30);
  assert.deepEqual(pays(E.releaseSession(part, "tom", id)), ["2026-12-21 30 paye Séance du 21 déc."]);
  assert.deepEqual(pays(E.syncWorld(drop(part), t)), ["2026-12-21 30 paye Séance du 21 déc."]);
  // Au forfait : la séance revient au compte, une seule fois ; forfait renouvelé depuis : une séance de plus.
  const f = train(tom({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 9 }), DAY);
  const back = E.releaseSession(f, "tom", id);
  assert.deepEqual([count(f), count(back), E.releaseSession(back, "tom", id) === back], ["10/10", "9/10", true]);
  const renewed = E.renewForfait(f, { clientId: "tom" }, T("2026-12-22"));
  assert.deepEqual([count(renewed), count(E.releaseSession(renewed, "tom", id)), count(E.syncWorld(drop(renewed), T("2026-12-22", 10)))], ["0/10", "0/11", "0/11"]);
});

test("C04 : son paiement supprimé, une séance est offerte : ni refacturée toute seule, ni réclamée sur la fiche", async () => {
  const w = train(tom(UNIT), DAY), t = T(DAY, 20);
  const n = E.removePayment(w, { clientId: "tom", paymentId: bill(w).payments[0].id }, t);
  assert.deepEqual([pays(n), E.uncountedSessions(n, cl(n), DAY).length, E.syncBilling(n, "tom", t) === n], [[], 0, true]);
  await undone(w, x => E.removePayment(x, { clientId: "tom", paymentId: bill(w).payments[0].id }, t));
});

test("C04 : monde d'avant : les séances jamais comptées sont proposées, sauf celles que le coach a déjà comptées à la main", () => {
  const strip = (/** @type {World} */ w, /** @type {any} */ b) => ({ ...w, clients: w.clients.map(c => { const { counted, ...rest } = c.billing; return { ...c, billing: { ...rest, payments: [], ...b } }; }) });
  let w = tom(UNIT);
  for (const k of ["2026-12-14", "2026-12-16", "2026-12-18"]) w = train(w, k);
  const names = (/** @type {World} */ x) => E.uncountedSessions(x, cl(x), DAY).map(u => u.date);
  assert.deepEqual(names(strip(w, {})), ["2026-12-18", "2026-12-16", "2026-12-14"]);
  const hand = (/** @type {any[]} */ list) => strip(w, { payments: list.map((p, i) => ({ id: `pay_tom_${i}`, status: "paye", label: "Paiement", ...p })) });
  assert.deepEqual(names(hand([{ date: "2026-12-16", amount: 50 }])), ["2026-12-18", "2026-12-14"], "payée le même jour");
  assert.deepEqual(names(hand([{ date: "2026-12-20", amount: 100 }])), ["2026-12-18"], "100 € notés un autre jour : deux séances");
  let f = tom({ formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0 });
  for (const k of ["2026-12-14", "2026-12-16", "2026-12-18"]) f = train(f, k);
  assert.deepEqual([names(strip(f, { sessionsUsed: 0 })).length, names(strip(f, { sessionsUsed: 2 })), names(strip(f, { sessionsUsed: 3 }))], [3, ["2026-12-18"], []]);
  // Compte baissé à la main ensuite : la séance retirée du compte n'est pas proposée de nouveau.
  assert.deepEqual(names(E.setBilling(f, { clientId: "tom", sessionsUsed: 2 }, T(DAY))), []);
});

test("C04 : ce que disent l'invitation, « Formule et tarif » et la fiche est ce que fait le moteur", () => {
  assert.equal(countRule("mensuel", "distance"), "");
  assert.equal(countRule("seance", "distance", { who: "Tom" }), "Chaque séance que Tom termine dans son app s'ajoute « en attente » dans Paiements.");
  assert.match(countRule("seance", "distance", { who: "Tom", demo: true }), /En démo, une séance faite sur un autre téléphone n'arrive pas ici : ajoute alors son paiement depuis sa fiche\.$/);
  assert.match(countRule("forfait", "distance", { who: "Tom", demo: "fiche" }), /n'arrive pas ici : corrige alors le compte à la main, « Formule et tarif »\.$/);
  assert.equal(countRule("forfait", "presentiel", { who: "Tom" }), "Chaque séance avec toi se décompte du forfait, quand tu la notes ou quand Tom la termine dans son app.");
  assert.match(countRule("seance", "hybride", { who: "Tom", days: [1] }), /^Chaque séance d'un jour avec toi s'ajoute .* Les séances faites sans toi ne comptent pas\.$/);
  assert.match(countRule("forfait", "presentiel", { who: "Tom", demo: true }), /n'arrive pas ici : note-la toi-même\.$/);
  assert.match(countRule("seance", "hybride", { days: [] }), /Une fois les jours avec toi choisis dans sa fiche, seulement celles de ces jours-là\.$/);
});

/* ================= C05 et paiement partiel ================= */

test("C05 : « Ajouter un paiement » propose ce qui est dû d'abord, puis l'échéance qui arrive ; payée, elle n'est jamais redemandée", () => {
  const w = live(tom({ ...MONTH, nextDue: "2026-12-09" }), "2026-12-09", DAY), t = T(DAY, 10);
  const items = E.dueItems(cl(w), DAY);
  assert.deepEqual(items.map(x => [x.label, x.ahead, sp(dueSub(x, DAY))]), [["Abonnement de décembre", false, "En retard de 12 jours (9 déc.)"], ["Abonnement de janvier", true, "D'avance, échéance du 9 janv."]]);
  // Le même geste que « Marquer payé » : aucun deuxième paiement.
  const n = E.takePayment(w, { clientId: "tom", key: items[0].key, amount: 150, method: "especes" }, t);
  assert.deepEqual(pays(n), ["2026-12-09 150 paye Abonnement de décembre"]);
  assert.deepEqual(n, E.markPaid(w, { clientId: "tom", paymentId: items[0].key, method: "especes" }, t));
  assert.equal(E.takePayment(n, { clientId: "tom", key: items[0].key, amount: 150 }, t), n, "déjà payé : même monde");
  // L'échéance qui arrive, payée deux jours avant : rien de plus ce jour-là, pas de retard ensuite.
  const early = E.takePayment(n, { clientId: "tom", key: "ech:2027-01-09", amount: 150, paidOn: "2027-01-07" }, T("2027-01-07"));
  const after = live(early, "2027-01-08", "2027-01-20");
  assert.deepEqual(pays(after), ["2026-12-09 150 paye Abonnement de décembre", "2027-01-09 150 paye Abonnement de janvier"]);
  assert.deepEqual(agree(after, T("2027-01-20")), { due: 0, late: 0, paid: 300 });
  // Montants, clés et jours invalides : même monde.
  for (const a of [{ amount: 0 }, { amount: -5 }, { amount: NaN }, { key: "ech:2030-01-01" }, { key: "autre" }, { paidOn: "2027-01-01" }, { method: "troc" }]) assert.equal(E.takePayment(w, /** @type {any} */ ({ clientId: "tom", key: items[0].key, amount: 150, ...a }), t), w, JSON.stringify(a));
});

test("C05 : deux mois d'un coup, ou plusieurs paiements en attente : la répartition écrite dans la feuille est celle qui est faite", async () => {
  const w = live(tom({ ...MONTH, nextDue: "2026-12-09" }), "2026-12-09", DAY), t = T(DAY, 10), key = bill(w).payments[0].id;
  const plan = /** @type {any} */ (E.payPlan(cl(w), { key, amount: 300 }, DAY));
  assert.deepEqual([plan.over, spillsExactly(plan), sp(spillNames(plan.next))], [15000, true, "Abonnement de janvier, d'avance"]);
  const two = E.takePayment(w, { clientId: "tom", key, amount: 300, spill: true }, t);
  assert.deepEqual(pays(two), ["2026-12-09 150 paye Abonnement de décembre", "2027-01-09 150 paye Abonnement de janvier"]);
  assert.equal(sp(takenText({ who: "de Tom", amount: 300, when: "aujourd'hui", plan: /** @type {any} */ (E.payPlan(cl(w), { key, amount: 300, spill: true }, DAY)), keep: true })), "300 € de Tom : payé aujourd'hui, pour les abonnements de décembre et janvier.");
  assert.deepEqual(pays(E.takePayment(w, { clientId: "tom", key, amount: 300 }, t)), ["2026-12-09 300 paye Abonnement de décembre"], "sans « pour la suite » : tout compte sur ce paiement");
  // Le surplus ne tombe pas juste : le mois suivant est payé en partie, son reste sera demandé à l'échéance.
  const some = live(E.takePayment(w, { clientId: "tom", key, amount: 200, spill: true }, t), DAY, "2027-01-09");
  assert.deepEqual(pays(some).slice(1), ["2027-01-09 50 paye Abonnement de janvier", "2027-01-09 100 en_attente Abonnement de janvier (reste)"]);
  // « Tout ce qui est dû » : du plus ancien au plus récent.
  const late = live(w, "2026-12-22", "2027-01-12"), t2 = T("2027-01-12", 10);
  const all = E.takePayment(late, { clientId: "tom", key: "tout", amount: 200 }, t2);
  assert.deepEqual(pays(all), ["2026-12-09 150 paye Abonnement de décembre", "2027-01-09 50 paye Abonnement de janvier", "2027-01-09 100 en_attente Abonnement de janvier (reste)"]);
  assert.equal(agree(all, t2).due, 100);
  await undone(late, x => E.takePayment(x, { clientId: "tom", key: "tout", amount: 200 }, t2));
});

test("paiement partiel : 150 € attendus, 100 € reçus : 50 € restent dus, visibles et relancés partout ; « soldé » si le coach le dit", async () => {
  const w = live(tom({ ...MONTH, nextDue: "2026-12-09" }), "2026-12-09", DAY), t = T(DAY, 10), key = bill(w).payments[0].id;
  assert.deepEqual(agree(w, t), { due: 150, late: 150, paid: 0 });
  const plan = /** @type {any} */ (E.payPlan(cl(w), { key, amount: 100 }, DAY));
  assert.equal(sp(shortText(plan, true)), "En attente, échéance du 9 déc.");
  assert.equal(sp(shortText(plan, false)), "Soldé : les 50 € ne seront plus demandés.");
  assert.equal(sp(takenText({ who: "de Tom", amount: 100, when: "aujourd'hui", how: "en espèces", plan, keep: true })), "100 € de Tom : payé aujourd'hui en espèces. 50 € restent à payer.");
  const part = E.takePayment(w, { clientId: "tom", key, amount: 100, method: "especes" }, t);
  assert.deepEqual(pays(part), ["2026-12-09 100 paye Abonnement de décembre", "2026-12-09 50 en_attente Abonnement de décembre (reste)"]);
  assert.deepEqual(agree(part, t), { due: 50, late: 50, paid: 100 });
  const card = /** @type {any} */ (E.queue(part, t, { all: true }).find(x => x.ref && x.ref.kind === "paiement"));
  assert.match(sp(card.title), /^Tom : 50 € en retard de 12 jours$/);
  assert.match(sp(E.draftFor(part, card, t)), /Il (reste|manque) 50 €/);
  // Soldé : plus rien n'est dû. Le reste payé ensuite : tout est réglé, deux encaissements.
  assert.deepEqual(agree(E.takePayment(w, { clientId: "tom", key, amount: 100, rest: false }, t), t), { due: 0, late: 0, paid: 100 });
  const rest = bill(part).payments[1].id;
  assert.deepEqual(agree(E.takePayment(part, { clientId: "tom", key: rest, amount: 50 }, T("2026-12-23")), T("2026-12-23")), { due: 0, late: 0, paid: 150 });
  // Payé en deux fois encore : le reste du reste, toujours le même nom.
  const third = E.takePayment(part, { clientId: "tom", key: rest, amount: 20 }, t);
  assert.deepEqual(pays(third).slice(1), ["2026-12-09 20 paye Abonnement de décembre (reste)", "2026-12-09 30 en_attente Abonnement de décembre (reste)"]);
  await undone(w, x => E.takePayment(x, { clientId: "tom", key, amount: 100 }, t));
});

test("« Supprimer » dit ce que deviennent l'argent et l'échéance, avant de le faire", () => {
  const w = live(tom({ ...MONTH, nextDue: "2026-12-09" }), "2026-12-09", DAY), t = T(DAY, 10), id = bill(w).payments[0].id;
  const text = (/** @type {World} */ x, i = 0) => sp(deleteText(cl(x), bill(x).payments[i]));
  assert.equal(text(w), "Les 150 € ne seront plus demandés. Tu pourras annuler juste après.");
  assert.equal(text(E.markPaid(w, { clientId: "tom", paymentId: id }, t)), "Il sort de tes revenus et de l'export, et les 150 € ne seront plus demandés. Tu pourras annuler juste après.");
  const ahead = E.takePayment(w, { clientId: "tom", key: "ech:2027-01-09", amount: 150 }, t);
  assert.equal(text(ahead, 1), "Il sort de tes revenus et de l'export. L'échéance du 9 janv. sera demandée. Tu pourras annuler juste après.");
  const part = E.takePayment(w, { clientId: "tom", key: id, amount: 100 }, t);
  assert.equal(text(part), "Il sort de tes revenus et de l'export, et les 100 € ne seront plus demandés. Les 50 € encore à payer le restent. Tu pourras annuler juste après.");
  assert.equal(sp(keepDebtText(cl(part), bill(part).payments[0], "de Tom")), "Les 150 € redeviennent un seul paiement à recevoir de Tom.");
  assert.equal(sp(movedText(cl(w), bill(w).payments[0])), " C'est toujours l'abonnement de décembre : les mois suivants seront demandés aussi.");
});

test("paiement partiel corrigé depuis « Modifier » : même règle ; repassé « pas encore payé », les deux redeviennent un seul", async () => {
  const w = live(tom({ ...MONTH, nextDue: "2026-12-09" }), "2026-12-09", DAY), t = T(DAY, 10), id = bill(w).payments[0].id;
  const part = E.editPayment(w, { clientId: "tom", paymentId: id, amount: 100, status: "paye" }, t);
  assert.deepEqual(agree(part, t), { due: 50, late: 50, paid: 100 });
  const whole = E.editPayment(part, { clientId: "tom", paymentId: id, status: "en_attente" }, t);
  assert.deepEqual([pays(whole), agree(whole, t).due], [["2026-12-09 150 en_attente Abonnement de décembre"], 150]);
  // Montant d'un paiement déjà payé corrigé : la différence reste due, comme l'écrit la feuille, sauf si le coach la dit soldée.
  const paid = E.markPaid(w, { clientId: "tom", paymentId: id }, t);
  assert.equal(agree(E.editPayment(paid, { clientId: "tom", paymentId: id, amount: 100 }, t), t).due, 50);
  assert.equal(agree(E.editPayment(paid, { clientId: "tom", paymentId: id, amount: 100, rest: false }, t), t).due, 0);
  await undone(part, x => E.editPayment(x, { clientId: "tom", paymentId: id, status: "en_attente" }, t));
});

test("plusieurs retards : la phrase de la fiche dit leur total, comme Activité et la liste ; la liste trie sur la vraie échéance", () => {
  let w = tom({ ...MONTH, nextDue: "2026-12-05" });
  for (const k of ["2027-01-15", "2027-01-18"]) w = train(live(w, addDays(k, -7), k), k);
  const now = T("2027-01-19", 9);
  w = { ...E.syncWorld(w, now), checkins: [], decisions: [] };
  assert.equal(agree(w, now).late, 300);
  assert.deepEqual([E.clientState(w, "tom", now).label, sp(E.clientState(w, "tom", now).sentence)], ["Paiement", "300 € en retard (2 paiements)."]);
  assert.deepEqual(moneyOf(cl(w), now), { late: 30000, due: "2026-12-05" });
  const ahead = E.takePayment(tom({ ...MONTH, nextDue: "2026-12-28" }), { clientId: "tom", key: "ech:2026-12-28", amount: 150 }, T(DAY));
  assert.equal(moneyOf(cl(ahead), T(DAY)).due, "2027-01-28");
});

test("Activité : plusieurs paiements attendus : la ligne dit le total, comme la fiche", () => {
  const w = live(tom({ ...MONTH, nextDue: "2027-01-05" }), "2027-01-05", "2027-01-05"), t = T("2027-01-06");
  const n = E.addPayment(w, { clientId: "tom", amount: 40, date: "2027-01-06", status: "en_attente", kind: "autre", label: "Bilan" }, t);
  const row = /** @type {any} */ (activityOf(n, t).rows.find(r => r.client.id === "tom"));
  assert.equal(sp(awaitedWords(row, "2027-01-06")), "190 € attendus (2 paiements, depuis hier)");
  assert.equal(agree(n, t).due, 190);
});

test("« Déjà encaissé en 2027 avant Élan ? » : jamais demandé à un coach qui note déjà ses paiements dans l'app depuis 2026", () => {
  const w = live(tom({ ...MONTH, nextDue: "2026-12-05" }), "2026-12-05", "2026-12-06");
  const paid = E.takePayment(w, { clientId: "tom", key: "tout", amount: 150 }, T("2026-12-06"));
  assert.equal(activityOf(paid, T("2026-12-20")).covered, false, "2026 : l'app n'a pas toute l'année");
  assert.equal(activityOf(paid, T("2027-01-02")).covered, true);
  // App ouverte en 2027, avec un vieux paiement de décembre noté après coup : la question garde son sens.
  const later = { ...paid, createdAt: T("2027-03-01") };
  assert.equal(activityOf({ ...later, days: {} }, T("2027-03-05")).covered, false);
  assert.equal(activityOf({ ...later, days: { tom: { "2026-12-21": { date: "2026-12-21" } } } }, T("2027-03-05")).covered, true, "journées notées en 2026 (démo rouverte en 2027)");
  assert.equal(activityOf(w, T("2027-01-02")).covered, false, "rien d'encaissé dans l'app");
  // La démo aussi : 21 000 € d'avant en décembre ; ouverte en janvier, ni montant d'avant inventé, ni question.
  const demo = (/** @type {number} */ now) => { const a = activityOf(simulate({ seed: 7, now }), now); return [a.before / 100, a.covered]; };
  assert.deepEqual([demo(T(DAY, 9, 30)), demo(T("2027-01-04", 9))], [[21000, false], [0, true]]);
});

/* ================= Avant l'arrivée ================= */

test("invitation pas encore ouverte : un acompte ou deux mois payés d'avance suivent l'arrivée, jamais en retard avant", () => {
  const w = tom({ ...MONTH, nextDue: "2026-12-05" }, { join: null }), t = T("2026-12-05", 10);
  const part = E.takePayment(w, { clientId: "tom", key: "ech:2026-12-05", amount: 50 }, t);
  assert.equal(sp(nextDueText(cl(part), "2026-12-05", true)), "Première échéance payée en partie : 100 € à payer le jour où Tom commence. Puis chaque mois.");
  const waiting = live(part, "2026-12-06", DAY);
  assert.equal(E.queue(waiting, T(DAY), { all: true }).filter(x => x.ref && x.ref.kind === "paiement").length, 0, "rien n'est en retard avant l'arrivée");
  assert.equal(activityOf(waiting, T(DAY)).expected, 0, "ni attendu avant l'arrivée, comme l'échéance elle-même");
  const here = E.syncWorld(E.acceptInvite(waiting, { code: /** @type {any} */ (cl(waiting).invite).code }, T("2027-01-04", 8)), T("2027-01-04", 9));
  assert.deepEqual([pays(here), bill(here).nextDue], [["2027-01-04 50 paye Abonnement de janvier", "2027-01-04 100 en_attente Abonnement de janvier (reste)"], "2027-02-04"]);
  const two = E.takePayment(w, { clientId: "tom", key: "ech:2026-12-05", amount: 300, spill: true }, t);
  const come = E.syncWorld(E.acceptInvite(two, { code: /** @type {any} */ (cl(two).invite).code }, T("2026-12-20", 8)), T("2026-12-20", 9));
  assert.deepEqual([pays(come), E.nextAskedDue(cl(come))], [["2026-12-20 150 paye Abonnement de décembre", "2027-01-20 150 paye Abonnement de janvier"], "2027-02-20"]);
});

/* ================= Chaque geste, partout, et « Annuler » ================= */

test("après chaque geste, Activité, fiche, file, relances et export disent la même chose ; « Annuler » rend l'état d'avant", async () => {
  const t = T(DAY, 10), late = live(tom({ ...MONTH, nextDue: "2026-12-09" }), "2026-12-09", DAY), id = bill(late).payments[0].id;
  const part = E.takePayment(late, { clientId: "tom", key: id, amount: 100 }, t);
  const pack = missed({ sessionsUsed: 13 }), unit = missed({ formula: "seance", price: 45 });
  const counted = E.resolveCard(pack, ABS, "decompter", SAT), billed = E.resolveCard(unit, ABS, "decompter", SAT);
  const stopped = train(tom(UNIT), DAY, { alert: true });
  /** Geste, monde de départ, commande, ce qui reste dû et ce qui est encaissé ensuite. @type {[string, World, (x: World) => World, number, number][]} */
  const gestures = [
    ["marquer payé", late, x => E.markPaid(x, { clientId: "tom", paymentId: id }, t), 0, 150],
    ["payer en partie", late, x => E.takePayment(x, { clientId: "tom", key: id, amount: 100 }, t), 50, 100],
    ["payer en partie, soldé", late, x => E.takePayment(x, { clientId: "tom", key: id, amount: 100, rest: false }, t), 0, 100],
    ["payer deux mois", late, x => E.takePayment(x, { clientId: "tom", key: id, amount: 300, spill: true }, t), 0, 300],
    ["payer d'avance", late, x => E.takePayment(x, { clientId: "tom", key: "ech:2027-01-09", amount: 150 }, t), 150, 150],
    ["payer le reste", part, x => E.takePayment(x, { clientId: "tom", key: "tout", amount: 50 }, t), 0, 150],
    ["remettre en attente", part, x => E.editPayment(x, { clientId: "tom", paymentId: id, status: "en_attente" }, t), 150, 0],
    ["repousser l'échéance", late, x => E.editPayment(x, { clientId: "tom", paymentId: id, date: "2027-01-09" }, t), 150, 0],
    ["supprimer", part, x => E.removePayment(x, { clientId: "tom", paymentId: id }, t), 50, 0],
    ["paiement à part", late, x => E.addPayment(x, { clientId: "tom", amount: 40, status: "paye", kind: "autre" }, t), 150, 40],
    ["facturer une absence", unit, x => E.resolveCard(x, ABS, "decompter", SAT), 45, 0],
    ["remettre l'absence", billed, x => E.cardBack(x, { cardId: ABS }, SAT), 0, 0],
    ["séance à la place de l'absence", billed, x => E.logSessionForClient(x, { clientId: "tom", date: "2026-12-18", id: "logA" }, SAT), 45, 0],
    ["décompter une absence", pack, x => E.resolveCard(x, ABS, "decompter", SAT), 0, 0],
    ["rendre l'absence", counted, x => E.cardBack(x, { cardId: ABS }, SAT), 0, 0],
    ["renouveler, déduire", pack, x => E.renewForfait(x, { clientId: "tom", payment: "en_attente" }, t), 450, 0],
    ["renouveler, facturer", pack, x => E.renewForfait(x, { clientId: "tom", over: "facturer", payment: "paye" }, t), 135, 450],
    ["payer les séances au-delà", pack, x => E.takePayment(x, { clientId: "tom", key: "au_dela", amount: 135 }, t), 0, 135],
    ["quitter le forfait", pack, x => E.setBilling(E.billOver(x, { clientId: "tom" }, t), { clientId: "tom", formula: "seance", price: 50 }, t), 135, 0],
    ["fin de séance", tom(UNIT), x => train(x, DAY), 50, 0],
    ["facturer une séance arrêtée", stopped, x => E.billSession(x, { clientId: "tom", date: DAY, logId: `log_tom_${DAY}` }, T(DAY, 20)), 50, 0],
    ["offrir une séance", stopped, x => E.offerSession(x, { clientId: "tom", logId: `log_tom_${DAY}` }, T(DAY, 20)), 0, 0],
  ];
  for (const [name, w, fn, due, paid] of gestures) {
    const now = T(DAY, 21), n = fn(w), got = agree(n, now);
    assert.deepEqual([name, got.due, got.paid], [name, due, paid]);
    const before = agree(w, now);
    await undone(w, fn);
    assert.deepEqual(agree(store.get(), now), before, `${name}, annulé : les totaux d'avant`);
  }
});

test("départ d'un élève au forfait dépassé : la carte dit les séances encore dues, « Ajouter un paiement » les propose", () => {
  const w = E.leaveCoach({ ...missed({ sessionsUsed: 13 }), me: { clientId: "tom" } }, { clientId: "tom" }, T(DAY));
  const card = /** @type {any} */ (E.queue(w, T(DAY, 10), { all: true }).find(x => x.ref && x.ref.kind === "depart"));
  assert.match(sp(card.why), /3 séances au-delà du forfait, encore dues\./);
  assert.deepEqual(E.dueItems(cl(w), DAY).map(x => [x.key, x.cents]), [["au_dela", 13500]]);
  // « Arrêté 13 jours » : au-delà d'une semaine, le jour, jamais une durée.
  const later = /** @type {any} */ (E.queue(w, T("2027-01-03", 10), { all: true }).find(x => x.ref && x.ref.kind === "depart"));
  assert.match(sp(card.why), /^Arrêté ce matin, 9 h 00, depuis son app\./);
  assert.match(sp(later.why), /^Arrêté le 21 déc\. à 9 h 00, depuis son app\./);
  // Le coach termine lui-même le suivi en facturant ses séances en plus.
  const end = E.setClientStatus(E.billOver(missed({ sessionsUsed: 13 }), { clientId: "tom" }, T(DAY)), { clientId: "tom", status: "termine" }, T(DAY));
  assert.deepEqual([pays(end), agree(end, T("2027-01-10")).late], [[`${DAY} 135 en_attente 3 séances au-delà du forfait`], 135]);
});

/* ================= Démo ================= */

test("démo : douze semaines plus loin, chaque élève a les mêmes totaux partout, et rien n'est demandé deux fois", () => {
  const w = simulate({ seed: 7, now: T(DAY, 9, 30) });
  let x = w;
  for (let k = DAY; k <= "2027-03-15"; k = addDays(k, 1)) x = E.syncWorld(x, T(k, 7));
  const now = T("2027-03-15", 8);
  for (const c of x.clients) {
    agree(x, now, c.id);
    const seen = new Set();
    for (const p of E.paymentsOf(c)) { const f = E.payFor(c, p); if (!["abonnement", "forfait"].includes(f.kind) || p.restOf) continue; const key = `${f.kind} ${f.of}`; assert.equal(seen.has(key), false, `${c.firstName} : ${key} demandé deux fois`); seen.add(key); }
  }
  assert.equal(E.syncWorld(x, now), x, "rien de plus au passage suivant");
});
