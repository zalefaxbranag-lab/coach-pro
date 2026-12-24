// @ts-check
// Lot v7-argent (dernier regard coach) : une séance n'est jamais réclamée deux fois, un forfait quitté n'est jamais perdu, une
// échéance ne se perd pas le jour d'une reprise.
// - VC-02 : une séance d'avance payée en plusieurs fois est UNE séance : ce qui manque se propose, se corrige, se supprime et se dit
//   pareil partout, et n'est jamais « en retard » avant qu'elle soit faite.
// - VC-03 : corrigée après avoir été remise en attente, elle ne réclame jamais plus que son prix.
// - VC-09 : revenir à un forfait quitté par erreur retrouve son compte et ne redemande rien ; d'ici là, ce qui est payé et pas fait
//   reste écrit.
// - VC-10 : reprendre le suivi le jour de l'échéance la demande ; suspendue, elle est dite.
// - Rappels d'argent : jamais deux points de suite (« celui du 22 déc.. »).
// Les gestes au hasard sur une séance d'avance sont dans argent-v6.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { store } from "../../src/lib/store.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { chargeAbsence, releaseAbsence } from "../../src/engine/charges.js";
import { activityOf, awaitedWords, heldText, isLate, pastPauseDues, pauseMoneyText, paymentRows } from "../../src/views/coach/activity-data.js";
import { payBadge } from "../../src/views/coach/activity.js";
import { refundLine } from "../../src/views/coach/client-sessions.js";
import { myDataHtml } from "../../src/views/student/settings-data.js";
import * as M from "../../src/views/coach/money-words.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} [h] @param {number} [m] */
const T = (key, h = 9, m = 0) => tsAt(key, h, m, TZ);
/** Espaces insécables → espaces. @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** Centimes. @param {unknown} v */
const C = v => Math.round(Number(v || 0) * 100);
/** Lundi. */
const DAY = "2026-12-21", NEXT = "2026-12-22", END = "2026-12-31";

/** @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
/** Tom, 55 € la séance avec le coach, arrivé le 1er décembre. @param {{ format?: string }} [o] @returns {World} */
function tom(o = {}) {
  const t = T("2026-12-01", 8);
  let w = E.addClient(blank(t), { firstName: "Tom", level: "complet", timezone: TZ, id: "tom", sex: "M", format: o.format || "presentiel", templateId: "tpl-fullbody-debutant" }, t);
  w = E.setBilling(w, { clientId: "tom", start: "2026-12-01", nextDue: null, formula: "seance", price: 55 }, t);
  return E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, T("2026-12-01", 9));
}
/** La démo, le lundi 21 décembre à 9 h 30 : Gérard à la séance, Sophie et Mehdi au forfait, Julie et Karim au mois. */
const DEMO = E.syncWorld(simulate({ seed: 20261220, now: T(DAY, 9, 30) }), T(DAY, 9, 30));
/** La démo avec une seule personne suivie. @param {string} id @returns {World} */
const alone = id => { const mine = (/** @type {any[]} */ l) => l.filter(x => x.clientId === id); return { ...DEMO, clients: DEMO.clients.filter(c => c.id === id), days: { [id]: DEMO.days[id] }, messages: mine(DEMO.messages), checkins: mine(DEMO.checkins), decisions: mine(DEMO.decisions) }; };

/** @param {World} w @param {string} [id] @returns {any} */
const cl = (w, id = "tom") => E.clientOf(w, id);
/** « 2026-12-21 30 paye Séance d'avance », depuis le `from`. @param {World} w @param {string} [id] @param {string} [from] */
const pays = (w, id = "tom", from = "") => cl(w, id).billing.payments.filter((/** @type {any} */ p) => p.date >= from).map((/** @type {any} */ p) => `${p.date} ${p.amount} ${p.status} ${p.label}`);
/** Encaissé, et réclamé (en attente, ou gardé pour plus tard), depuis le `from`, en €. @param {World} w @param {string} [id] @param {string} [from] */
const sums = (w, id = "tom", from = "") => cl(w, id).billing.payments.filter((/** @type {any} */ p) => p.date >= from).reduce((/** @type {number[]} */ [a, b], /** @type {any} */ p) => (p.status === "paye" ? [a + p.amount, b + (p.owing || 0)] : [a, b + p.amount]), [0, 0]);
/** @param {World} w @param {any} a @param {string} on @param {string} [id] */
const take = (w, a, on, id = "tom") => E.takePayment(w, { clientId: id, paidOn: on, ...a }, T(on, 20));
/** Le coach note une séance avec lui. @param {World} w @param {string} date @param {{ id?: string, on?: string, log?: string }} [o] `on` : jour du geste */
const note = (w, date, o = {}) => E.logSessionForClient(w, { clientId: o.id || "tom", date, id: o.log || `s_${date}`, sessionId: /** @type {any} */ (E.programFor(w, o.id || "tom")).sessions[0].id, minutes: 45 }, T(o.on || date, 19));
/** Ce que « Ajouter un paiement » propose : le nom, la phrase, le montant. @param {World} w @param {string} day @param {string} [id] @param {any} [o] */
const sheet = (w, day, id = "tom", o = {}) => E.dueItems(cl(w, id), day).map(x => `${sp(x.kind === "seance" && x.ahead ? M.aheadName(x, o) : x.label)} · ${sp(M.dueSub(x, day))} · ${x.cents / 100}`);
/** Cartes d'argent de la file. @param {World} w @param {string} day @param {string} id */
const asks = (w, day, id) => E.queue(w, T(day), { all: true }).filter(c => c.clientId === id && c.ref && c.ref.kind === "paiement");
/** @param {World} w @param {string} from @param {string} to */
function live(w, from, to) { for (let k = from; k <= to; k = addDays(k, 1)) w = E.syncWorld(w, T(k, 7)); return w; }
/** La ligne d'un élève dans Activité. @param {World} w @param {string} day @param {string} id @returns {any} */
const row = (w, day, id) => activityOf(w, T(day)).rows.find(r => r.client.id === id);
/** Fait un geste dans le magasin, puis « Annuler » : le monde d'avant, exactement. @param {World} w @param {(x: World) => World} fn */
async function undone(w, fn) {
  await store.init(w);
  const before = JSON.stringify(store.get()), token = store.update("geste", fn);
  assert.ok(token, "le geste a changé quelque chose");
  store.revert(/** @type {any} */ (token));
  assert.equal(JSON.stringify(store.get()), before, "« Annuler » rend exactement l'état d'avant");
}
/** @param {number} s @returns {() => number} */
const dice = s => { let r = s * 7919; return () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; }; };

/* ================= VC-02 : payée d'avance en plusieurs fois, UNE séance ================= */

test("VC-02 : 30 € lundi, 25 € mardi : la même séance ; notée, rien n'est demandé, ni ce jour-là ni dix jours après", async () => {
  const first = take(DEMO, { key: "avance", amount: 30 }, DAY, "gerard"), rest = cl(first, "gerard").billing.payments.at(-1);
  assert.deepEqual(pays(first, "gerard", DAY), ["2026-12-21 30 paye Séance d'avance", "2026-12-21 25 en_attente Séance d'avance (reste)"]);
  assert.equal(sp(M.aheadText(cl(first, "gerard"), T(DAY, 20))), "1 séance payée en partie d'avance (30 €) : 25 € restent à payer, demandés avec elle.");
  // Le lendemain, ce qui lui manque d'abord, sous son nom ; puis la séance d'après.
  assert.deepEqual(sheet(first, NEXT, "gerard", { here: true, withMe: true }), ["Le reste de la séance d'aujourd'hui · 30 € déjà payés d'avance · 25", "La séance d'après · D'avance : elle ne sera pas redemandée · 55"]);
  assert.deepEqual(sheet(first, NEXT, "gerard", { withMe: true })[0], "Le reste de sa prochaine séance · 30 € déjà payés d'avance · 25");
  const plan = E.payPlan(cl(first, "gerard"), { key: rest.id, amount: 25 }, NEXT), both = take(first, { key: rest.id, amount: 25 }, NEXT, "gerard");
  assert.equal(sp(M.takenText({ who: "de Gérard", amount: 25, when: "aujourd'hui", plan: /** @type {any} */ (plan), keep: true })), "25 € de Gérard : payé aujourd'hui, pour sa prochaine séance. Elle est payée en entier.");
  assert.equal(sp(M.aheadText(cl(both, "gerard"), T(NEXT, 9))), "1 séance payée d'avance (55 €) : elle ne sera pas redemandée.");
  assert.deepEqual(pays(both, "gerard", DAY), ["2026-12-21 30 paye Séance d'avance", "2026-12-22 25 paye Séance d'avance (reste)"], "chaque somme au jour où elle arrive, jamais une « échéance »");
  assert.equal(sp(M.logCostText(cl(both, "gerard"), NEXT)), "55 € déjà payés d'avance : rien de plus n'est demandé.");
  const done = note(both, NEXT, { id: "gerard" });
  assert.deepEqual(pays(done, "gerard", DAY), ["2026-12-22 30 paye Séance du 22 déc.", "2026-12-22 25 paye Séance du 22 déc. (reste)"]);
  assert.deepEqual(cl(done, "gerard").billing.payments.filter((/** @type {any} */ p) => p.date >= DAY).map((/** @type {any} */ p) => p.paidOn), [DAY, NEXT], "chaque somme garde le jour où elle est arrivée");
  const later = live(done, "2026-12-23", END);
  assert.deepEqual([asks(later, END, "gerard").length, row(later, END, "gerard").late.length, sums(later, "gerard", DAY)], [0, 0, [55, 0]]);
  await undone(first, x => take(x, { key: rest.id, amount: 25 }, NEXT, "gerard"));
  await undone(both, x => note(x, NEXT, { id: "gerard" }));
});

test("VC-02 : ce qui manque à une séance d'avance n'est jamais en retard avant elle : ni la file, ni la fiche, ni Activité, ni les exports", () => {
  const w = live(take(tom(), { key: "avance", amount: 30 }, DAY), NEXT, "2027-03-01"), day = "2027-03-01", p = cl(w).billing.payments[1], r = row(w, day, "tom");
  assert.deepEqual([asks(w, day, "tom").length, r.late.length, isLate(p, day), M.aheadWhen(cl(w), p)], [0, 0, false, "avec sa prochaine séance"]);
  assert.equal(sp(awaitedWords(r, day)), "25 € attendus avec sa prochaine séance");
  assert.deepEqual(payBadge(r, day), { tone: "neutral", label: "En attente", icon: "clock" }, "en attente, pas en retard");
  // Sans échéance dans le livre des recettes, et l'élève lit la même chose dans ses données.
  assert.deepEqual(paymentRows(w, T(day), "Élève", { year: "tout" }).slice(1).map(x => x.slice(0, 6)).find(x => x[4] === 25), ["", "", "Tom", "Séance d'avance (reste)", 25, "En attente"]);
  assert.match(sp(myDataHtml(w, "tom", T(day), TZ)).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|"), /\|Avec la séance\|Séance d'avance \(reste\)\|25 €\|À régler\|/);
  // La séance faite, il est dû ce jour-là, et le retard court à partir d'elle.
  const done = note(w, day);
  assert.deepEqual(pays(done).slice(1), [`${day} 25 en_attente Séance du 1 mars (reste)`].map(x => x.replace("1 mars", E.dueItems(cl(done), day)[0].label.replace(/^Séance du | \(reste\)$/g, ""))));
  assert.deepEqual([sp(awaitedWords(row(done, day, "tom"), day)), asks(live(done, "2027-03-02", "2027-03-12"), "2027-03-12", "tom").length], ["25 € attendus aujourd'hui", 1]);
});

test("VC-02 : payée d'avance de toutes les façons, une séance n'a jamais d'échéance : son jour est celui de l'encaissement", async () => {
  const part = take(tom(), { key: "avance", amount: 30 }, DAY), [cash, rest] = cl(part).billing.payments, late = "2026-12-28", t = T(late);
  const on = (/** @type {World} */ w, /** @type {string} */ id) => { const p = cl(w).billing.payments.find((/** @type {any} */ q) => q.id === id); return [p.date, p.paidOn]; };
  const edit = (/** @type {World} */ w, /** @type {any} */ a) => E.editPayment(w, { clientId: "tom", ...a }, t);
  // « Marquer payé », la fiche du paiement, le jour corrigé : le même jour partout, et l'export aussi.
  for (const w of [E.markPaid(part, { clientId: "tom", paymentId: rest.id }, t), edit(part, { paymentId: rest.id, status: "paye" }), take(part, { key: rest.id, amount: 25 }, late)]) {
    assert.deepEqual(on(w, rest.id), [late, late]);
    assert.deepEqual(paymentRows(w, t, "Élève", { year: "tout" }).slice(1).map(x => x.slice(0, 2)), [["21/12/2026", "21/12/2026"], ["28/12/2026", "28/12/2026"]]);
  }
  assert.deepEqual(on(edit(part, { paymentId: cash.id, paidOn: "2026-12-20" }), cash.id), ["2026-12-20", "2026-12-20"]);
  // Remise en attente puis payée plus tard ; payée après la séance, puis la séance retirée : pareil, et toujours un seul reste.
  const open = edit(part, { paymentId: cash.id, status: "en_attente" });
  assert.deepEqual([sums(open), on(edit(open, { paymentId: cash.id, status: "paye" }), cash.id)], [[0, 55], [late, late]]);
  const paid = take(note(part, NEXT), { key: rest.id, amount: 25 }, late), back = E.removeSession(paid, { clientId: "tom", date: NEXT, logId: `s_${NEXT}` }, t);
  assert.deepEqual([on(paid, rest.id), on(back, cash.id), on(back, rest.id)], [[NEXT, late], [DAY, DAY], [late, late]], "faite, elle a une échéance : son jour");
  const two = take(part, { key: rest.id, amount: 10 }, late), again = edit(two, { paymentId: rest.id, status: "en_attente" });
  assert.deepEqual([sums(two), pays(again).length, sums(again)], [[40, 15], 2, [30, 25]]);
  await undone(part, x => edit(x, { paymentId: rest.id, status: "paye" }));
});

test("VC-02 : deux séances commencées d'avance, et une demandée : chacune son reste, dans l'ordre où elles seront faites", () => {
  let w = take(take(tom(), { key: "avance", amount: 30 }, DAY), { key: "avance", amount: 20 }, NEXT);
  // « avance » : une séance de plus, jamais la même.
  assert.deepEqual(sheet(w, NEXT), ["Le reste de sa prochaine séance · 30 € déjà payés d'avance · 25", "Le reste de la séance d'après · 20 € déjà payés d'avance · 35", "Une séance de plus · D'avance : elle ne sera pas redemandée · 55"]);
  assert.equal(sp(M.aheadText(cl(w), T(NEXT))), "2 séances payées en partie d'avance (50 €) : 60 € restent à payer, demandés avec elles.");
  // Le surplus finit la première, puis la suivante.
  const id = cl(w).billing.payments[1].id, plan = /** @type {any} */ (E.payPlan(cl(w), { key: id, amount: 60, spill: true }, NEXT));
  assert.deepEqual([sp(M.spillNames(plan.next)), pays(take(w, { key: id, amount: 60, spill: true }, NEXT)).map(x => x.replace(/^\S+ /, ""))],
    ["Le reste d'une séance d'avance", ["30 paye Séance d'avance", "25 paye Séance d'avance (reste)", "20 paye Séance d'avance", "35 paye Séance d'avance (reste)"]]);
  // La première notée prend la première suite, entière ; la seconde attend.
  w = note(w, "2026-12-23");
  assert.deepEqual(sheet(w, "2026-12-23").slice(0, 2), ["Séance du 23 déc. (reste) · En attente, échéance du 23 déc. · 25", "Le reste de sa prochaine séance · 20 € déjà payés d'avance · 35"]);
  // Terminer le suivi : le reste d'une séance pas faite se dit, il ne s'efface pas.
  assert.equal(sp(E.askedEarlyText(E.askedEarly(cl(w), T("2026-12-23")))), "35 € sont pour une séance pas encore faite : supprime ce paiement si tu ne le demandes plus.");
});

test("VC-02 : supprimer une partie d'une séance d'avance : dit avant, et la séance ne se coupe jamais en deux", async () => {
  const part = take(tom(), { key: "avance", amount: 30 }, DAY), [cash, rest] = cl(part).billing.payments, del = (/** @type {World} */ x, /** @type {string} */ id) => E.removePayment(x, { clientId: "tom", paymentId: id }, T(NEXT));
  // Le reste : la séance est soldée à 30 €, et ça se dit.
  assert.equal(sp(M.deleteText(cl(part), rest)), "Les 25 € ne seront plus demandés. Tu pourras annuler juste après.");
  assert.deepEqual(sums(note(del(part, rest.id), "2026-12-23")), [30, 0]);
  // Ce qui est payé : plus rien n'en est reçu, la séance sera demandée en entier une fois notée, une seule fois.
  assert.equal(sp(M.deleteText(cl(part), cash)), "Il sort de tes revenus et de l'export. Sa prochaine séance sera demandée en entier. Tu pourras annuler juste après.");
  assert.deepEqual([pays(del(part, cash.id)), sums(note(del(part, cash.id), "2026-12-23"))], [[], [0, 55]]);
  // Le premier, ou le milieu, d'une suite de trois : les deux autres restent ensemble, pour la même séance.
  const three = take(take(tom(), { key: "avance", amount: 20 }, DAY), { key: "pay_tom_avance_2026-12-21_reste", amount: 10 }, NEXT), mid = cl(three).billing.payments[1];
  assert.deepEqual([sums(three), E.aheadSessions(cl(three)).length], [[30, 25], 1]);
  for (const [id, cash2] of /** @type {[string, number][]} */ ([[mid.id, 20], [cash.id, 10]])) {
    const two = del(three, id);
    assert.deepEqual([sums(two), E.aheadSessions(cl(two)).length, cl(two).billing.payments[0].label, sums(note(two, "2026-12-23"))], [[cash2, 25], 1, "Séance d'avance", [cash2, 25]]);
    await undone(three, x => del(x, id));
  }
  await undone(part, x => del(x, cash.id));
});

test("VC-02 : notée, retirée, déplacée : la séance d'avance se rend telle quelle, son reste avec elle, et chacune garde la sienne", () => {
  const part = take(tom(), { key: "avance", amount: 30 }, DAY), done = note(part, NEXT), log = E.daysOf(done, "tom")[NEXT].sessions[0];
  assert.equal(sp(refundLine(done, "tom", NEXT, log, T(NEXT, 20))), "Les 30 € payés d'avance comptent de nouveau pour sa prochaine séance. Les 25 € encore à payer seront demandés avec elle.");
  const back = E.removeSession(done, { clientId: "tom", date: NEXT, logId: log.id }, T(NEXT, 20));
  assert.deepEqual(cl(back).billing.payments, cl(part).billing.payments, "exactement comme avant, dates comprises");
  // Absence facturée, puis remise dans la file : pareil.
  const abs = chargeAbsence(part, "tom", NEXT, T(NEXT, 20));
  assert.deepEqual([pays(abs), sp(M.absenceBackText(cl(abs), NEXT))], [["2026-12-22 30 paye Séance du 22 déc. (absence)", "2026-12-22 25 en_attente Séance du 22 déc. (absence) (reste)"], "Remise dans la file : ses 30 € payés d'avance comptent de nouveau pour sa prochaine séance, et les 25 € encore à payer seront demandés avec elle."]);
  assert.deepEqual(cl(releaseAbsence(abs, "tom", NEXT)).billing.payments, cl(part).billing.payments);
  // Deux séances payées, chacune la sienne : la première retirée et renotée ne prend pas l'argent de l'autre.
  const whole = take(take(tom(), { key: "avance", amount: 55 }, DAY), { key: "avance", amount: 30 }, DAY), a = note(note(whole, NEXT), "2026-12-23"), again = note(E.removeSession(a, { clientId: "tom", date: NEXT, logId: `s_${NEXT}` }, T("2026-12-23", 20)), NEXT, { on: "2026-12-23" });
  assert.deepEqual([sums(a), sums(again)], [[85, 25], [85, 25]]);
});

test("VC-02 : au forfait, au mois ou à la fin du suivi, une séance d'avance payée en deux fois reste une séance, écrite une fois", () => {
  const w = take(take(tom(), { key: "avance", amount: 30 }, DAY), { key: "pay_tom_avance_2026-12-21_reste", amount: 10 }, NEXT), t = T(NEXT, 20);
  assert.equal(sp(E.prepaidText(/** @type {any} */ (E.prepaidOf(cl(w), t)))), "Déjà payé, pas encore fait : 1 séance, payée en partie (40 €).");
  assert.deepEqual(E.askedEarly(cl(w), t), { months: 0, sessions: 1500 });
  const month = E.changeFormula(w, { clientId: "tom", formula: "mensuel", price: 150, nextDue: "2027-01-05" }, t), p = cl(month).billing.payments.at(-1);
  assert.deepEqual([M.aheadWhen(cl(month), p), sp(awaitedWords(row(month, NEXT, "tom"), NEXT))], ["pour une séance pas encore faite", "15 € attendus pour une séance pas encore faite"]);
  // Suivi terminé : plus rien ne la prendra, son reste n'est ni en retard ni proposé comme une nouvelle séance.
  const end = live(E.setClientStatus(w, { clientId: "tom", status: "termine" }, t), "2026-12-23", "2027-01-20");
  assert.deepEqual([asks(end, "2027-01-20", "tom").length, E.dueItems(cl(end), "2027-01-20").map(x => [x.cents, x.ahead])], [0, [[1500, true]]]);
});

/* ================= VC-03 : corrigée, elle ne réclame jamais plus que son prix ================= */

test("VC-03 : 55 € d'avance, « pas encore payé », puis 20 € reçus, corrigés à 55 € : tout est payé, et c'est vrai le 31", async () => {
  let w = take(tom(), { key: "avance", amount: 55 }, DAY);
  const id = cl(w).billing.payments[0].id, fix = (/** @type {World} */ x, /** @type {any} */ a) => E.editPayment(x, { clientId: "tom", paymentId: id, ...a }, T(DAY, 20));
  assert.equal(sp(M.unpaidText(cl(w), cl(w).billing.payments[0], 5500).text), "Demandé avec sa prochaine séance, jamais en retard d'ici là.");
  w = fix(w, { status: "en_attente" });
  assert.deepEqual([pays(w), asks(live(w, NEXT, END), END, "tom").length], [["2026-12-21 55 en_attente Séance d'avance"], 0]);
  const part = take(w, { key: id, amount: 20 }, DAY), p = cl(part).billing.payments[0];
  assert.deepEqual(pays(part), ["2026-12-21 20 paye Séance d'avance", "2026-12-21 35 en_attente Séance d'avance (reste)"]);
  assert.equal(sp(M.correctionText(cl(part), p, 5500).note), "Tout est payé : les 35 € qui restaient ne sont plus demandés.");
  const all = fix(part, { amount: 55 }), done = live(note(all, DAY), NEXT, END);
  assert.deepEqual([pays(all), sums(done), asks(done, END, "tom").length, row(done, END, "tom").late.length], [["2026-12-21 55 paye Séance d'avance"], [55, 0], 0, 0]);
  await undone(part, x => fix(x, { amount: 55 }));
  await undone(w, x => take(x, { key: id, amount: 20 }, DAY));
});

test("VC-03 : 22 € notés pour 40 € : il en manque 15, une seule fois, avant et après la séance ; un reste payé s'ajoute", () => {
  let w = take(tom(), { key: "avance", amount: 22 }, DAY);
  const id = cl(w).billing.payments[0].id, said = M.correctionText(cl(w), cl(w).billing.payments[0], 4000);
  assert.deepEqual([said.left, sp(said.keep)], [1500, "Il en restait 33 €. Demandé avec sa prochaine séance."]);
  w = E.editPayment(w, { clientId: "tom", paymentId: id, amount: 40 }, T(DAY, 20));
  assert.deepEqual([pays(w), sp(M.logCostText(cl(w), DAY))], [["2026-12-21 40 paye Séance d'avance", "2026-12-21 15 en_attente Séance d'avance (reste)"], "40 € déjà payés d'avance, 15 € restent à payer."]);
  assert.deepEqual(sums(note(w, DAY)), [40, 15]);
  // Les deux parties payées, puis chacune corrigée : le tout ne dépasse jamais 55 €.
  const rest = cl(w).billing.payments[1].id, full = take(w, { key: rest, amount: 15 }, NEXT);
  for (const [pid, amount, want] of /** @type {[string, number, number[]][]} */ ([[id, 30, [45, 10]], [rest, 5, [45, 10]], [id, 55, [70, 0]]])) {
    const x = E.editPayment(full, { clientId: "tom", paymentId: pid, amount }, T(NEXT, 20));
    assert.deepEqual([sums(x), sums(note(x, NEXT)), E.aheadSessions(cl(x)).length], [want, want, 1], `${pid} → ${amount} €`);
  }
  // Remise « en attente » : un seul paiement, comme avant.
  const open = E.editPayment(w, { clientId: "tom", paymentId: id, status: "en_attente" }, T(NEXT, 20));
  assert.deepEqual([sums(open), cl(open).billing.payments.length], [[0, 55], 1]);
  // Un montant à recevoir écrit au-delà du prix : le coach peut le vouloir, la feuille le dit.
  assert.equal(sp(M.aboveText(cl(w), cl(w).billing.payments[1], 4500)), "Avec les 40 € déjà payés, ça fait 85 € pour une séance à 55 €.");
  assert.equal(M.aboveText(cl(w), cl(w).billing.payments[1], 1500), "");
});

test("VC-03 : séance faite, payée en partie : corrigée ou remise en attente, son reste suit, jamais deux fois", () => {
  const w = take(note(tom(), DAY), { key: `pay_s_${DAY}`, amount: 20 }, DAY), id = `pay_s_${DAY}`, on = (/** @type {World} */ x, /** @type {any} */ a) => E.editPayment(x, { clientId: "tom", paymentId: id, ...a }, T(NEXT));
  assert.deepEqual([sums(w), sums(on(w, { amount: 55 })), sums(on(w, { amount: 40 })), sums(on(w, { status: "en_attente" })), sums(on(on(w, { status: "en_attente" }), { status: "paye" }))], [[20, 35], [55, 0], [40, 15], [0, 55], [55, 0]]);
  // Retirée : ce qu'elle a reçu règlera la suivante, qui ne demande que ce qui manque.
  const kept = E.removeSession(w, { clientId: "tom", date: DAY, logId: `s_${DAY}` }, T(NEXT));
  assert.deepEqual(sheet(kept, NEXT), ["Le reste de sa prochaine séance · 20 € déjà payés d'avance · 35", "La séance d'après · D'avance : elle ne sera pas redemandée · 55"]);
  const topped = take(kept, { key: `reste:${id}`, amount: 35 }, NEXT);
  assert.deepEqual([sums(topped), sums(note(topped, "2026-12-23")), sums(note(kept, "2026-12-23"))], [[55, 0], [55, 0], [20, 35]]);
});

test("VC-03 : monde enregistré avec les deux restes (88 € pour une séance à 55 €) : remis au propre une fois, et ce qui était juste ne bouge pas", () => {
  const t = T(NEXT, 8), start = tom();
  /** @param {any[]} list @param {boolean} [done] la séance est faite */
  const old = (list, done = false) => {
    const w = done ? note(start, DAY) : start;
    return { ...w, clients: w.clients.map(c => ({ ...c, billing: { ...c.billing, payments: list.map(p => ({ date: DAY, ...p })) } })) };
  };
  const cash = (/** @type {number} */ amount, m = {}) => ({ id: "a", amount, status: "paye", paidOn: DAY, label: "Séance d'avance", kind: "seance", ahead: true, ...m }), ghost = (/** @type {number} */ amount, m = {}) => ({ id: "a_reste", amount, status: "en_attente", label: "Séance d'avance (reste)", kind: "seance", restOf: "a", ...m });
  const link = { logId: `s_${DAY}`, of: DAY }, named = { ...link, label: "Séance du 21 déc." };
  /** @type {[string, any[], boolean, number[]][]} */
  const cases = [
    ["20 payés, 35 gardés avec eux", [cash(20, { owing: 35 })], false, [20, 35]],
    ["55 payés, et 35 encore demandés à tort", [cash(55), ghost(35)], false, [55, 0]],
    ["40 payés, 15 gardés, et 33 encore demandés", [cash(40, { owing: 15 }), ghost(33)], false, [40, 15]],
    ["déjà faite, 33 et 15 demandés", [cash(40, named), ghost(33), { ...ghost(15), ...link, id: "a_reste_", label: "Séance du 21 déc. (reste)" }], true, [40, 15]],
    ["déjà faite, 25 encore demandés, à raison", [cash(30, named), { ...ghost(25), ...link, label: "Séance du 21 déc. (reste)" }], true, [30, 25]],
  ];
  for (const [name, list, done, want] of cases) {
    const w = E.syncWorld(old(list, done), t);
    assert.deepEqual([sums(w), sums(done ? w : note(w, NEXT))], [want, want], name);
    assert.equal(E.syncWorld(w, t), w, `${name} : une seule fois`);
    if (!done) assert.equal(asks(live(w, NEXT, END), END, "tom").length, 0, `${name} : jamais en retard avant la séance`);
  }
  // Le reste payé un autre jour : au jour où il est arrivé, plus « échéance 21 déc. ».
  const w = E.syncWorld(old([cash(20), ghost(35, { status: "paye", paidOn: NEXT })]), t);
  assert.deepEqual([pays(w), E.aheadSessions(cl(w)).length], [["2026-12-21 20 paye Séance d'avance", "2026-12-22 35 paye Séance d'avance (reste)"], 1]);
});

test("séance déplacée sur un jour qui garde l'argent d'une autre : chacune règle la sienne, aucune n'est perdue", () => {
  /** Séances du jour `date`, faites par l'élève, payées. @param {World} w @param {string} date */
  const done = (w, date) => {
    const t = T(date, 18), sid = /** @type {any} */ (E.programFor(w, "tom")).sessions[0].id, x = E.startSession(w, { clientId: "tom", id: `l_${date}`, sessionId: sid }, t);
    const it = /** @type {any} */ (E.todayFor(x, "tom", t)).items.find((/** @type {any} */ i) => i.sets.length && i.exerciseId && i.unit !== "sec" && i.unit !== "m");
    return E.finishSession(E.logSets(x, { clientId: "tom", sets: [{ itemId: it.itemId, exerciseId: it.exerciseId, reps: 8, at: t + 300000 }] }, t + 600000), { clientId: "tom", rpe: 6 }, t + 2400000);
  };
  const go = (/** @type {World} */ w, /** @type {string} */ from, /** @type {string} */ to) => E.movePastSession(w, { clientId: "tom", date: from, logId: `l_${from}`, to }, T("2026-12-25", 21));
  let w = tom({ format: "distance" });
  for (const d of ["2026-12-23", "2026-12-25"]) w = take(done(w, d), { key: `pay_l_${d}`, amount: 55 }, d);
  for (const d of ["2026-12-23", "2026-12-25"]) {
    w = go(w, d, NEXT);
    assert.deepEqual(pays(w).at(d === "2026-12-23" ? 0 : -1), "2026-12-22 55 paye Séance du 22 déc.", "l'argent suit la séance à son vrai jour");
    w = E.dropPastSession(w, { clientId: "tom", date: NEXT, logId: `l_${d}` }, T("2026-12-25", 22));
  }
  assert.deepEqual([sums(w), E.waitingSessions(cl(w)).length], [[110, 0], 2], "deux séances payées, deux séances qui attendent");
  for (const d of ["2026-12-28", "2026-12-30"]) w = done(w, d);
  assert.deepEqual([sums(w), sums(done(w, "2027-01-01"))], [[110, 0], [110, 55]], "les deux suivantes sont payées, la troisième se paie");
});

/* ================= VC-09 : un forfait quitté par erreur ================= */

/** Quitte pour une autre formule, comme « Enregistrer » de la feuille. @param {World} w @param {string} id @param {string} formula @param {number} price @param {string} day @param {any} [o] */
const leave = (w, id, formula, price, day, o = {}) => E.syncBilling(E.changeFormula(w, { clientId: id, formula, price, start: day, nextDue: formula === "mensuel" ? day : null, ...o }, T(day, 10)), id, T(day, 10));
/** « Reprendre son forfait ». @param {World} w @param {string} id @param {string} day @param {boolean} [undo] */
const resume = (w, id, day, undo = false) => E.syncBilling(E.changeFormula(w, { clientId: id, resume: true, undo }, T(day, 11)), id, T(day, 11));
/** Ce que la feuille en dit avant. @param {World} w @param {string} id @param {string} day @param {boolean} [undo] */
const foretold = (w, id, day, undo = false) => { const p = E.resumePlan(w, cl(w, id), T(day, 11), { undo }); return p ? sp(M.resumeText(p)) : ""; };
/** @param {World} w @param {string} id */
const count = (w, id) => { const u = E.forfaitUsage(cl(w, id).billing); return u ? `${u.used}/${u.total}` : "-"; };
/** Ce que la fiche garde écrit. @param {World} w @param {string} id @param {string} day */
const written = (w, id, day) => sp(E.prepaidText(/** @type {any} */ (E.strandedOf(cl(w, id), T(day, 11)))));

test("VC-09 : Sophie, forfait payé 8 sur 10, passée à la séance par erreur : le lendemain, tout revient, et rien n'est redemandé", async () => {
  const away = E.syncWorld(leave(DEMO, "sophie", "seance", 55, DAY), T(NEXT, 7));
  assert.equal(written(away, "sophie", NEXT), "Déjà payé, pas encore fait : 2 séances de son forfait (96 €).");
  assert.deepEqual([sp(M.packText(cl(away, "sophie"))), foretold(away, "sophie", NEXT)], ["8 séances décomptées sur 10, déjà payé", "Ça donnera : 8 séances décomptées sur 10, il en restera 2. Rien n'est redemandé."]);
  const back = resume(away, "sophie", NEXT), was = cl(DEMO, "sophie").billing, is = cl(back, "sophie").billing;
  const { was: memory, ...same } = is;
  assert.deepEqual(same, was, "le même forfait, au champ près : compte, début, prix, paiements");
  assert.deepEqual(memory, { seance: { price: 55, start: DAY } }, "le tarif à la séance reste connu, s'il revient");
  assert.deepEqual([row(back, NEXT, "sophie").owed, asks(live(back, "2026-12-23", END), END, "sophie").length], [null, 0]);
  assert.equal(E.strandedOf(cl(back, "sophie"), T(NEXT)), null);
  await undone(DEMO, x => leave(x, "sophie", "seance", 55, DAY));
  await undone(away, x => resume(x, "sophie", NEXT));
});

test("VC-09 : ce qui s'est passé entre-temps compte une fois : décompté du forfait, sauf ce qui est déjà payé à part", () => {
  const away = leave(DEMO, "sophie", "seance", 55, DAY), one = note(away, NEXT, { id: "sophie" }), pid = cl(one, "sophie").billing.payments.at(-1).id;
  assert.equal(foretold(one, "sophie", "2026-12-23"), "Ça donnera : 9 séances décomptées sur 10, il en restera 1. La séance faite depuis en fait partie : ses 55 € ne sont plus demandés. Rien n'est redemandé.");
  const back = resume(one, "sophie", "2026-12-23");
  assert.deepEqual([count(back, "sophie"), sums(back, "sophie")[1]], ["9/10", 0]);
  // Retirée ensuite : rendue au forfait, comme s'il n'avait jamais été quitté.
  assert.equal(count(E.removeSession(back, { clientId: "sophie", date: NEXT, logId: `s_${NEXT}` }, T("2026-12-23", 12)), "sophie"), "8/10");
  // Payée 55 € : elle l'est, le forfait n'y touche pas.
  const paid = E.markPaid(one, { clientId: "sophie", paymentId: pid }, T(NEXT, 20));
  assert.equal(foretold(paid, "sophie", "2026-12-23"), "Ça donnera : 8 séances décomptées sur 10, il en restera 2. 1 séance déjà payée à part n'en est pas décomptée. Rien n'est redemandé.");
  assert.deepEqual([count(resume(paid, "sophie", "2026-12-23"), "sophie"), sums(resume(paid, "sophie", "2026-12-23"), "sophie")], ["8/10", sums(paid, "sophie")]);
  // Trois séances pour deux places : la troisième reste demandée, et c'est dit.
  const three = ["2026-12-23", "2026-12-26"].reduce((x, d) => note(x, d, { id: "sophie" }), one);
  assert.equal(foretold(three, "sophie", "2026-12-26"), "Ça donnera : 10 séances décomptées sur 10. Les 2 séances faites depuis en font partie : leurs 110 € ne sont plus demandés. 1 séance n'y rentre plus : 55 € restent à recevoir. Rien d'autre n'est demandé.");
  assert.deepEqual([count(resume(three, "sophie", "2026-12-26"), "sophie"), sums(resume(three, "sophie", "2026-12-26"), "sophie")[1]], ["10/10", 55]);
});

test("VC-09 : une séance du forfait retirée après l'avoir quitté lui revient ; la fiche, la feuille et la file le disent", () => {
  const away = leave(DEMO, "sophie", "seance", 55, DAY), id = cl(DEMO, "sophie").billing.counted.at(-1), date = Object.keys(E.daysOf(DEMO, "sophie")).find(k => (E.daysOf(DEMO, "sophie")[k].sessions || []).some(l => l.id === id)) || "";
  const log = E.daysOf(DEMO, "sophie")[date].sessions.find((/** @type {any} */ l) => l.id === id);
  assert.equal(sp(refundLine(away, "sophie", date, log, T(NEXT))), "Elle est rendue au forfait : 7 séances décomptées sur 10.");
  const less = E.removeSession(away, { clientId: "sophie", date, logId: id }, T(NEXT));
  assert.deepEqual([written(less, "sophie", NEXT), sums(less, "sophie"), count(resume(less, "sophie", NEXT), "sophie")], ["Déjà payé, pas encore fait : 3 séances de son forfait (144 €).", sums(DEMO, "sophie"), "7/10"]);
  // Une absence décomptée, remise dans la file après coup : pareil.
  const abs = leave(chargeAbsence(DEMO, "sophie", DAY, T(DAY, 9, 45)), "sophie", "seance", 55, DAY);
  assert.deepEqual([written(abs, "sophie", DAY), sp(M.absenceBackText(cl(abs, "sophie"), DAY))], ["Déjà payé, pas encore fait : 1 séance de son forfait (48 €).", "Remise dans la file : la séance du 21 déc. est rendue au forfait (8 sur 10)."]);
  assert.equal(count(resume(releaseAbsence(abs, "sophie", DAY), "sophie", NEXT), "sophie"), "8/10");
});

test("VC-09 : Mehdi au mois par erreur : le forfait revient et les 180 € ne sont plus demandés, sauf si le coach les garde", async () => {
  const away = leave(DEMO, "mehdi", "mensuel", 180, DAY), fresh = /** @type {any} */ (E.freshFormula(away, cl(away, "mehdi"), T(NEXT), "forfait")), said = M.freshText(fresh, { to: "forfait", resume: true });
  assert.deepEqual([sums(away, "mehdi", DAY), sp(said.title), sp(said.on), sp(said.off)], [[0, 180], "Ne plus demander les 180 €", "Abonnement de décembre, rien d'encaissé.", "Ils restent à recevoir."]);
  const back = resume(away, "mehdi", NEXT, true);
  assert.deepEqual(cl(back, "mehdi").billing, cl(DEMO, "mehdi").billing, "comme si l'abonnement n'avait pas existé");
  assert.equal(foretold(away, "mehdi", NEXT), "Ça donnera : 3 séances décomptées sur 10, il en restera 7. Les 180 € de son abonnement restent à recevoir. Rien d'autre n'est demandé.");
  assert.deepEqual([count(resume(away, "mehdi", NEXT), "mehdi"), sums(resume(away, "mehdi", NEXT), "mehdi", DAY)], ["3/10", [0, 180]]);
  // Une séance faite entre-temps compte dans le forfait repris, ou reste comprise dans l'abonnement gardé.
  const one = note(away, NEXT, { id: "mehdi" });
  assert.deepEqual([count(resume(one, "mehdi", NEXT, true), "mehdi"), count(resume(one, "mehdi", NEXT), "mehdi")], ["4/10", "3/10"]);
  // Encaissé, ou plus d'une semaine après : ce n'est plus une erreur à effacer.
  const paid = E.markPaid(away, { clientId: "mehdi", paymentId: cl(away, "mehdi").billing.payments.at(-1).id }, T(DAY, 20));
  assert.deepEqual([E.freshFormula(paid, cl(paid, "mehdi"), T(NEXT)), E.freshFormula(away, cl(away, "mehdi"), T("2026-12-29"))], [null, null]);
  await undone(away, x => resume(x, "mehdi", NEXT, true));
});

test("VC-09 : Gérard au forfait par erreur : de retour à la séance, les 480 € s'en vont, et la séance faite depuis est demandée à son prix", async () => {
  const id = "gerard", pack = E.addPayment(E.changeFormula(DEMO, { clientId: id, formula: "forfait", price: 480, sessionsTotal: 10, sessionsUsed: 0, start: DAY, nextDue: null }, T(DAY, 10)), { clientId: id, amount: 480, date: DAY, status: "en_attente", label: "Forfait 10 séances", id: "pay_gerard_forfait", kind: "forfait", of: DAY }, T(DAY, 10));
  const one = note(pack, NEXT, { id }), go = (/** @type {World} */ w, undo = true) => E.changeFormula(w, { clientId: id, formula: "seance", price: 55, start: NEXT, nextDue: null, undo }, T(NEXT, 20));
  const back = go(one), moves = M.moneyMoves(cl(one, id), cl(back, id));
  assert.deepEqual([count(one, id), moves, pays(back, id, DAY)], ["1/10", { gone: 48000, asked: 5500 }, ["2026-12-22 55 en_attente Séance du 22 déc."]]);
  const { payments, ...is } = cl(back, id).billing, { payments: before, ...was } = cl(DEMO, id).billing;
  assert.deepEqual([is, payments.slice(0, -1)], [was, before], "le reste comme avant l'erreur : début, prix, paiements");
  // Le coach garde les 480 € : le forfait commencé reste écrit sur la fiche.
  assert.deepEqual([sums(go(one, false), id, DAY), written(go(one, false), id, NEXT)], [[0, 480], "Il reste 9 séances à son forfait, et 480 € à payer."]);
  await undone(one, x => go(x));
});

test("VC-09 : payé en partie, remboursé, supprimé : la fiche n'écrit que ce qui est encore payé et pas fait ; dit réglé, plus rien", async () => {
  const away = leave(DEMO, "sophie", "seance", 55, DAY), pid = cl(away, "sophie").billing.payments.find((/** @type {any} */ p) => p.date === "2026-11-21").id;
  const fix = (/** @type {any} */ a) => E.editPayment(away, { clientId: "sophie", paymentId: pid, rest: false, ...a }, T(NEXT));
  assert.deepEqual([written(fix({ amount: 432 }), "sophie", NEXT), written(fix({ amount: 384 }), "sophie", NEXT)], ["Déjà payé, pas encore fait : 1 séance de son forfait (48 €).", ""]);
  assert.equal(written(E.removePayment(away, { clientId: "sophie", paymentId: pid }, T(NEXT)), "sophie", NEXT), "", "forfait remboursé en entier");
  // Pas encore payé : c'est dit aussi, et le reprendre ne le demande pas deux fois.
  const open = fix({ status: "en_attente" });
  assert.deepEqual([written(open, "sophie", NEXT), foretold(open, "sophie", NEXT)], ["Il reste 2 séances à son forfait, et 480 € à payer.", "Ça donnera : 8 séances décomptées sur 10, il en restera 2. Les 480 € encore à payer le restent, rien de plus n'est demandé."]);
  assert.deepEqual(sums(resume(open, "sophie", NEXT), "sophie"), sums(open, "sophie"));
  const closed = E.closePack(away, { clientId: "sophie" }, T(NEXT));
  assert.deepEqual([written(closed, "sophie", NEXT), E.packOf(cl(closed, "sophie")), sums(closed, "sophie")], ["", null, sums(away, "sophie")]);
  assert.equal(E.closePack(closed, { clientId: "sophie" }, T(NEXT)), closed);
  assert.equal(E.changeFormula(closed, { clientId: "sophie", resume: true }, T(NEXT)), closed, "rien à reprendre : rien ne change");
  await undone(away, x => E.closePack(x, { clientId: "sophie" }, T(NEXT)));
});

test("VC-09 : un nouveau forfait remplace l'ancien, avec ses séances reportées si le coach le veut ; le suivi terminé le dit aussi", () => {
  const away = leave(DEMO, "sophie", "seance", 55, DAY), fresh = (/** @type {number} */ carry) => E.changeFormula(away, { clientId: "sophie", formula: "forfait", price: 480, sessionsTotal: 10, sessionsUsed: 0, start: NEXT, nextDue: null, carry }, T(NEXT));
  assert.deepEqual([count(fresh(2), "sophie"), count(fresh(0), "sophie"), cl(fresh(2), "sophie").billing.pack], ["0/12", "0/10", undefined]);
  assert.equal(E.forfaitUnit(cl(fresh(2), "sophie").billing), 48, "le prix d'une séance ne change pas avec les séances reportées");
  assert.equal(E.changeFormula(away, { clientId: "sophie", formula: "forfait", carry: -1 }, T(NEXT)), away);
  const end = E.setClientStatus(away, { clientId: "sophie", status: "termine" }, T(NEXT));
  assert.equal(written(end, "sophie", NEXT), "Déjà payé, pas encore fait : 2 séances de son forfait (96 €).");
  // Deux fois de suite : c'est toujours le même forfait qui attend.
  const twice = leave(away, "sophie", "mensuel", 150, NEXT);
  assert.deepEqual([written(twice, "sophie", NEXT), count(resume(twice, "sophie", "2026-12-23", true), "sophie")], ["Déjà payé, pas encore fait : 2 séances de son forfait (96 €).", "8/10"]);
});

test("VC-09 : Karim revient à l'abonnement : son prix et son échéance l'attendent, aucun mois n'est demandé trop tôt", () => {
  const away = E.changeFormula(DEMO, { clientId: "karim", formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 0, start: DAY, nextDue: null }, T(DAY)), b = cl(away, "karim").billing;
  assert.deepEqual([b.was, E.dueBack(cl(away, "karim"), NEXT)], [{ mensuel: { price: 200, start: cl(DEMO, "karim").billing.start, nextDue: "2026-12-28", last: "2026-11-28" } }, { last: "2026-11-28", next: "2026-12-28" }]);
  // Bien après : cette échéance-là est passée, le coach choisit la prochaine.
  assert.equal(E.dueBack(cl(away, "karim"), "2027-01-10"), null);
  const back = live(E.changeFormula(away, { clientId: "karim", formula: "mensuel", price: 200, start: NEXT, nextDue: "2026-12-28" }, T(NEXT)), "2026-12-23", END);
  assert.deepEqual(pays(back, "karim", DAY), ["2026-12-28 200 en_attente Abonnement de décembre"]);
});

test("VC-09 : monde d'avant, forfait quitté sans que rien le garde : retrouvé d'après son paiement ; sans paiement, on ne devine pas", () => {
  const away = leave(DEMO, "sophie", "seance", 55, DAY);
  /** Comme la version publiée l'écrivait. @param {any} [m] @returns {World} */
  const old = (m = {}) => ({ ...away, clients: away.clients.map(c => { if (c.id !== "sophie") return c; const { pack, was, ...b } = /** @type {any} */ (c.billing); return { ...c, billing: { ...b, sessionsTotal: 10, sessionsUsed: 8, ...m } }; }) });
  const w = E.syncWorld(old(), T(NEXT, 7));
  assert.deepEqual([written(w, "sophie", NEXT), count(resume(w, "sophie", NEXT), "sophie"), sums(resume(w, "sophie", NEXT), "sophie")], ["Déjà payé, pas encore fait : 2 séances de son forfait (96 €).", "8/10", sums(DEMO, "sophie")]);
  assert.equal(E.packOf(cl(old({ payments: [] }), "sophie")), null);
  assert.equal(E.packOf(cl(old({ sessionsUsed: 10 }), "sophie")), null, "tout était fait");
  assert.equal(E.syncWorld(w, T(NEXT, 8)), E.syncWorld(E.syncWorld(w, T(NEXT, 8)), T(NEXT, 8)), "lu, jamais réécrit en boucle");
});

test("VC-09, au hasard : quitter un forfait puis le reprendre, quoi qu'il se passe entre-temps, c'est ne l'avoir jamais quitté", () => {
  const tried = { open: 0, paid: 0, month: 0, asked: 0 };
  for (let s = 1; s <= 80; s++) {
    const R = dice(s), who = s % 3 ? "sophie" : "mehdi", counted = cl(DEMO, who).billing.counted.slice(), say = `graine ${s}`;
    let day = DAY, a = alone(who), b = a, last = "", cash = 0;
    /** @type {string[]} */
    const dates = [];
    const both = (/** @type {(w: World) => World} */ fn) => { a = fn(a); b = fn(b); }, go = (/** @type {string} */ f) => { last = f; b = leave(b, who, f, f === "seance" ? 55 : 180, day); };
    const n = 2 + Math.floor(R() * 16), at = Math.floor(R() * 2);
    for (let i = 0; i < n; i++) {
      if (R() < 0.7) { day = addDays(day, 1); both(w => E.syncWorld(w, T(day, 7))); }
      const k = R();
      if (i === at) { go(R() < 0.7 ? "seance" : "mensuel"); continue; }
      if (k < 0.6 && !dates.includes(day)) { const d = day; dates.push(d); both(w => note(w, d, { id: who, log: `n_${d}` })); }
      else if (k < 0.68 && dates.length) { const d = /** @type {string} */ (dates.pop()); both(w => E.removeSession(w, { clientId: who, date: d, logId: `n_${d}` }, T(day, 20))); }
      else if (k < 0.76 && counted.length) { const id = counted.splice(Math.floor(R() * counted.length), 1)[0], d = Object.keys(E.daysOf(a, who)).find(x => (E.daysOf(a, who)[x].sessions || []).some(l => l.id === id)); if (d) both(w => E.removeSession(w, { clientId: who, date: d, logId: id }, T(day, 20))); }
      else if (k < 0.8 && last === "seance") go("mensuel");
      else if (last === "seance") { const p = cl(b, who).billing.payments.find((/** @type {any} */ q) => q.status !== "paye" && q.logId); if (p) { b = E.markPaid(b, { clientId: who, paymentId: p.id }, T(day, 20)); cash++; } }
    }
    if (!last) go("seance");
    const plan = /** @type {any} */ (E.resumePlan(b, cl(b, who), T(day, 11), { undo: true })), told = sp(M.resumeText(plan));
    b = resume(b, who, day, true);
    a = E.syncBilling(a, who, T(day, 11));
    // À part, et dit avant : payées, pas assez de place, ou comprises dans un abonnement gardé (pris il y a plus d'une semaine).
    const ua = /** @type {any} */ (E.forfaitUsage(cl(a, who).billing)), ub = /** @type {any} */ (E.forfaitUsage(cl(b, who).billing)), apart = plan.paid + plan.open + plan.month;
    assert.deepEqual([ub.used + apart, ub.total], [ua.used, ua.total], `${say} : le compte`);
    assert.equal(C(sums(b, who)[1]) - C(sums(a, who)[1]), plan.openCents + plan.asked, `${say} : ce qui est à recevoir`);
    assert.ok(told.includes(`${ub.used} séance`), `${say} : la feuille l'avait dit (${told})`);
    if (!apart && !plan.asked && !cash) assert.deepEqual(pays(b, who).sort(), pays(a, who).sort(), `${say} : les paiements`);
    assert.equal(cl(E.syncWorld(b, T(day, 11)), who), cl(b, who), `${say} : rien à refaire`);
    for (const k of /** @type {(keyof typeof tried)[]} */ (Object.keys(tried))) tried[k] += plan[k] ? 1 : 0;
  }
  assert.ok(Object.values(tried).every(n => n > 0), `chaque cas a été essayé : ${JSON.stringify(tried)}`);
});

test("VC-09, au hasard : une formule prise par erreur puis quittée ne laisse rien derrière elle", () => {
  for (let s = 1; s <= 60; s++) {
    const R = dice(s + 500), id = "gerard", to = R() < 0.5 ? "forfait" : "mensuel", say = `graine ${s}, ${to}`;
    let day = DAY, a = alone(id), b = E.changeFormula(a, { clientId: id, formula: to, price: 480, start: DAY, ...(to === "forfait" ? { sessionsTotal: 10, sessionsUsed: 0, nextDue: null } : { nextDue: DAY }) }, T(DAY, 10));
    if (to === "forfait" && R() < 0.8) b = E.addPayment(b, { clientId: id, amount: 480, date: DAY, status: "en_attente", label: "Forfait 10 séances", kind: "forfait", of: DAY }, T(DAY, 10));
    b = E.syncBilling(b, id, T(DAY, 10));
    /** @type {string[]} */
    const dates = [];
    const both = (/** @type {(w: World) => World} */ fn) => { a = fn(a); b = fn(b); };
    for (let i = 1 + Math.floor(R() * 8); i > 0; i--) {
      const k = R(), d = R() < 0.7 ? day : addDays(day, -1);
      if (k < 0.5 && !dates.includes(d) && !(E.daysOf(a, id)[d] || {}).sessions?.length) { dates.push(d); both(w => note(w, d, { id, log: `n_${d}`, on: day })); }
      else if (k < 0.65 && dates.length) { const x = /** @type {string} */ (dates.pop()); both(w => E.removeSession(w, { clientId: id, date: x, logId: `n_${x}` }, T(day, 20))); }
      else if (day < "2026-12-28") { day = addDays(day, 1); both(w => E.syncWorld(w, T(day, 7))); }
    }
    b = E.syncBilling(E.changeFormula(b, { clientId: id, formula: "seance", price: 55, start: day, nextDue: null, undo: true }, T(day, 21)), id, T(day, 21));
    a = E.syncBilling(a, id, T(day, 21));
    assert.deepEqual(pays(b, id).sort(), pays(a, id).sort(), say);
    const { payments: pa, ...ra } = cl(a, id).billing, { payments: pb, ...rb } = cl(b, id).billing;
    assert.deepEqual(rb, ra, say);
  }
});

/* ================= VC-10 : reprendre le jour de l'échéance ================= */

/** Pause, puis reprise. @param {string} id @param {string} from @param {string} back @param {string|null} [until] @returns {{ before: World, after: World }} */
function away(id, from, back, until = null) {
  const paused = live(E.setClientStatus(live(DEMO, NEXT, from), { clientId: id, status: "en_pause", ...(until ? { until } : {}) }, T(from, 10)), addDays(from, 1), back);
  return { before: paused, after: E.setClientStatus(paused, { clientId: id, status: "actif" }, T(back, 10)) };
}
/** Ce que la fiche dit de son échéance. @param {World} w @param {string} id @param {string} day */
const dues = (w, id, day) => sp([M.nextDueText(cl(w, id), day), ...pastPauseDues(cl(w, id), day)].join(" "));

test("VC-10 : reprise la veille, le jour même ou le lendemain de l'échéance : demandée, ou suspendue et dite ; jamais perdue sans un mot", async () => {
  for (const [id, price] of /** @type {[string, number][]} */ ([["julie", 150], ["karim", 200]])) for (const until of [null, "2027-01-04"]) {
    const say = `${id}, ${until || "sans date"}`;
    for (const back of ["2026-12-27", "2026-12-28"]) {
      const w = live(away(id, NEXT, back, until).after, back, "2026-12-30");
      assert.deepEqual([pays(w, id, "2026-12-15"), dues(w, id, "2026-12-30")], [[`2026-12-28 ${price} en_attente Abonnement de décembre`], "Prochaine échéance : jeu. 28 janv., puis le 28 de chaque mois."], `${say}, reprise le ${back}`);
    }
    // Le 28, dès la reprise, avant toute synchronisation : le message le dit.
    const { before, after } = away(id, NEXT, "2026-12-28", until);
    assert.equal(sp(M.resumeAskText(cl(before, id), cl(after, id), "2026-12-28")), `Son échéance d'aujourd'hui (${price} €) est demandée.`);
    // Le lendemain : suspendue, et la fiche comme Activité l'expliquent.
    const late = away(id, NEXT, "2026-12-29", until), a = activityOf(late.after, T("2026-12-29"));
    assert.deepEqual([pays(late.after, id, "2026-12-15"), M.resumeAskText(cl(late.before, id), cl(late.after, id), "2026-12-29")], [[], ""], say);
    assert.equal(dues(late.after, id, "2026-12-29"), "Prochaine échéance : jeu. 28 janv., puis le 28 de chaque mois. Pause du mar. 22 déc., reprise le mar. 29 déc. : l'échéance du lun. 28 déc. n'a pas été demandée.", say);
    assert.match(sp(heldText(a.held.filter(h => h.client.id === id), a.today)), new RegExp(`${price} €`), say);
  }
  const { before } = away("julie", NEXT, "2026-12-28");
  await undone(before, x => E.setClientStatus(x, { clientId: "julie", status: "actif" }, T("2026-12-28", 10)));
});

test("VC-10 : pause et reprise le même jour, fin du suivi et reprise le même jour : l'échéance du jour est demandée, une fois", () => {
  const st = (/** @type {World} */ w, /** @type {string} */ status, /** @type {string} */ day, /** @type {number} */ h) => E.setClientStatus(w, { clientId: "julie", status }, T(day, h)), D = "2026-12-28", one = ["2026-12-28 150 en_attente Abonnement de décembre"];
  const at = (/** @type {string} */ day) => live(DEMO, NEXT, day), on = (/** @type {World} */ w, day = "2026-12-30") => pays(live(w, D, day), "julie", "2026-12-15");
  assert.deepEqual(on(st(st(at(D), "en_pause", D, 10), "actif", D, 11)), one);
  assert.deepEqual(on(st(live(st(at("2026-12-27"), "en_pause", "2026-12-27", 10), D, D), "actif", D, 11)), one);
  assert.deepEqual(on(st(st(at(D), "termine", D, 10), "actif", D, 11)), one);
  assert.deepEqual(on(st(live(st(at("2026-12-26"), "termine", "2026-12-26", 10), "2026-12-27", D), "actif", D, 11)), one);
  // En pause, terminé puis repris le même jour ; repris le lendemain, elle est suspendue et dite.
  const paused = live(st(at(NEXT), "en_pause", NEXT, 10), "2026-12-23", D), next = st(live(st(paused, "termine", D, 10), D, "2026-12-29"), "actif", "2026-12-29", 11);
  assert.deepEqual([on(st(st(paused, "termine", D, 10), "actif", D, 11)), pays(next, "julie", "2026-12-15")], [one, []]);
  assert.match(dues(next, "julie", "2026-12-29"), /l'échéance du lun\. 28 déc\. n'a pas été demandée\.$/);
  // Toujours en pause le jour J : rien n'est demandé, et la fiche ne la dit pas perdue.
  assert.deepEqual([pays(paused, "julie", "2026-12-15"), cl(paused, "julie").billing.nextDue], [[], D]);
  assert.deepEqual([cl(live(paused, "2026-12-29", "2026-12-29"), "julie").billing.nextDue, sp(pauseMoneyText(cl(paused, "julie"), D)).includes("28 déc.")], ["2027-01-28", true]);
});

test("VC-10 : payée d'avance, puis reprise le jour même : elle la règle, rien n'est redemandé ; en partie, seul le reste l'est", () => {
  const at = live(DEMO, NEXT, NEXT), pay = (/** @type {number} */ amount) => E.takePayment(at, { clientId: "julie", key: "ech:2026-12-28", amount, paidOn: NEXT, rest: true }, T(NEXT, 9));
  /** @param {World} w @param {string} back */
  const go = (w, back) => live(E.setClientStatus(live(E.setClientStatus(w, { clientId: "julie", status: "en_pause" }, T(NEXT, 10)), "2026-12-23", back), { clientId: "julie", status: "actif" }, T(back, 10)), back, "2027-01-29");
  const since = (/** @type {World} */ w) => { const [cash, asked] = sums(w, "julie", "2026-12-15"); return [cash, asked, asks(w, "2027-01-29", "julie").length]; };
  // Repris le 28 : décembre est réglé, janvier est demandé. Repris le 29 : l'argent de décembre règle janvier.
  assert.deepEqual([since(go(pay(150), "2026-12-28"))[1], since(go(pay(150), "2026-12-29"))[1]], [150, 0]);
  assert.deepEqual([since(go(pay(100), "2026-12-28"))[1], since(go(pay(100), "2026-12-29"))[1]], [200, 50]);
  const back = E.setClientStatus(live(E.setClientStatus(pay(100), { clientId: "julie", status: "en_pause" }, T(NEXT, 10)), "2026-12-23", "2026-12-28"), { clientId: "julie", status: "actif" }, T("2026-12-28", 10));
  assert.equal(sums(back, "julie", "2026-12-15").join(), "100,50");
});

test("VC-10 : mois payé en partie, puis pause : ce qui en manque est demandé après elle, et n'est jamais dit dû en même temps", () => {
  const pay = E.takePayment(live(DEMO, NEXT, NEXT), { clientId: "julie", key: "ech:2026-12-28", amount: 100, paidOn: NEXT }, T(NEXT, 9)), was = activityOf(pay, T(NEXT)).expected;
  const at = (/** @type {string|null} */ until, /** @type {string} */ day) => live(E.setClientStatus(pay, { clientId: "julie", status: "en_pause", ...(until ? { until } : {}) }, T(NEXT, 10)), "2026-12-23", day);
  const says = (/** @type {World} */ w, /** @type {string} */ day) => sp(pauseMoneyText(cl(w, "julie"), day)), owed = (/** @type {World} */ w, /** @type {string} */ day) => sp(awaitedWords(row(w, day, "julie"), day));
  const held = at(null, "2026-12-28");
  assert.equal(says(held, "2026-12-28"), "Son abonnement est suspendu : aucune échéance n'est demandée tant que le suivi est en pause. L'échéance du lun. 28 déc., payée en partie, comptera pour la première après la pause. 50 € seront alors demandés.");
  assert.deepEqual([owed(held, "2026-12-28"), was - activityOf(at(null, NEXT), T(NEXT, 11)).expected], ["", 5000], "ni attendus ce jour-là, ni dans l'attendu du mois");
  // Reprise le jour même : ce qui manque est demandé, et le message le dit ; la veille, il l'est le lendemain, comme avant la pause.
  const back = (/** @type {string} */ day) => { const w = at(null, day), x = E.setClientStatus(w, { clientId: "julie", status: "actif" }, T(day, 10)); return [sp(M.resumeAskText(cl(w, "julie"), cl(x, "julie"), day)), owed(live(x, "2026-12-28", "2026-12-28"), "2026-12-28")]; };
  assert.deepEqual([back("2026-12-28"), back("2026-12-27")], [["Le reste de son échéance d'aujourd'hui (50 €) est demandé.", "50 € attendus aujourd'hui"], ["", "50 € attendus aujourd'hui"]]);
  // Reprise prévue avant l'échéance : elle est demandée, son reste aussi.
  const soon = at("2026-12-27", "2026-12-28");
  assert.deepEqual([says(soon, "2026-12-28").split(". ").at(-1), owed(soon, "2026-12-28"), was - activityOf(at("2026-12-27", NEXT), T(NEXT, 11)).expected], ["Ses paiements déjà en attente (50 €) restent dus, dans Paiements.", "50 € attendus aujourd'hui", 0]);
});

test("VC-10 : jour d'échéance changé pendant la pause : la nouvelle échéance suit la même règle, l'ancienne n'est jamais inventée", () => {
  const paused = live(E.setClientStatus(live(DEMO, NEXT, NEXT), { clientId: "julie", status: "en_pause" }, T(NEXT, 10)), "2026-12-23", "2026-12-23");
  const moved = (/** @type {World} */ w, /** @type {string} */ day, /** @type {string} */ to) => E.syncBilling(E.setBilling(w, { clientId: "julie", formula: "mensuel", nextDue: to }, T(day, 11)), "julie", T(day, 11));
  const on = (/** @type {World} */ w, /** @type {string} */ from, /** @type {string} */ back) => live(E.setClientStatus(live(w, from, back), { clientId: "julie", status: "actif" }, T(back, 12)), back, "2027-01-02");
  const later = moved(paused, "2026-12-23", "2026-12-30");
  assert.deepEqual(["2026-12-29", "2026-12-30"].map(back => pays(on(later, "2026-12-23", back), "julie", "2026-12-15")), [["2026-12-30 150 en_attente Abonnement de décembre"], ["2026-12-30 150 en_attente Abonnement de décembre"]]);
  // Reprise le 31 : celle du 30 est suspendue, celle du 28 n'a jamais existé.
  assert.equal(dues(on(later, "2026-12-23", "2026-12-31"), "julie", "2027-01-02"), "Prochaine échéance : sam. 30 janv., puis le 30 de chaque mois (ou son dernier jour). Pause du mar. 22 déc., reprise le jeu. 31 déc. : l'échéance du mer. 30 déc. n'a pas été demandée.");
  // Changée après une échéance déjà suspendue : l'ancienne reste dite, avec son vrai jour.
  const after = live(paused, "2026-12-24", "2026-12-29"), five = on(moved(after, "2026-12-29", "2027-01-05"), "2026-12-29", "2026-12-30");
  assert.equal(dues(five, "julie", "2027-01-02"), "Prochaine échéance : mar. 5 janv., puis le 5 de chaque mois. Pause du mar. 22 déc., reprise le mer. 30 déc. : l'échéance du lun. 28 déc. n'a pas été demandée.");
  // Le jour même, pour le jour même : demandée à la reprise. Changée deux fois et remise : comme si de rien n'était.
  const same = live(paused, "2026-12-24", "2026-12-26"), today = moved(same, "2026-12-26", "2026-12-26");
  assert.deepEqual([pays(today, "julie", "2026-12-15"), pays(on(today, "2026-12-26", "2026-12-26"), "julie", "2026-12-15")], [[], ["2026-12-26 150 en_attente Abonnement de décembre"]]);
  assert.deepEqual(cl(moved(later, "2026-12-23", "2026-12-28"), "julie").billing.dueBefore, cl(paused, "julie").billing.dueBefore);
});

test("VC-10, au hasard : chaque échéance arrivée est demandée une fois, ou suspendue et dite ; jamais les deux, jamais inventée", () => {
  /** L'échéance d'après, le même jour du mois. @param {string} k @param {number} dom */
  const after = (k, dom) => { const y = Number(k.slice(0, 4)) + (k.slice(5, 7) === "12" ? 1 : 0), m = (Number(k.slice(5, 7)) % 12) + 1; return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(dom, new Date(Date.UTC(y, m, 0)).getUTCDate())).padStart(2, "0")}`; };
  let same = 0, held = 0;
  for (let s = 1; s <= 40; s++) {
    const R = dice(s + 900), id = "tom", t0 = T("2026-12-01", 8);
    let day = "2026-12-01", next = addDays(day, 1 + Math.floor(R() * 30)), dom = Number(next.slice(8)), state = "actif", until = "";
    let w = E.acceptInvite(E.setBilling(E.addClient(blank(t0), { firstName: "Tom", level: "complet", timezone: TZ, id, format: "distance", templateId: "tpl-fullbody-debutant" }, t0), { clientId: id, formula: "mensuel", price: 150, start: "2026-12-01", nextDue: next }, t0), { code: "" }, t0);
    w = E.acceptInvite(w, { code: /** @type {any} */ (cl(w).invite).code }, t0);
    /** @type {Map<string, boolean>} échéance → demandée ? */
    const want = new Map();
    /** @type {string[]} */
    const said = [];
    for (let i = 0; i < 130; i++) {
      day = addDays(day, 1);
      w = E.syncWorld(w, T(day, 7));
      const on = () => state === "actif" || (state === "en_pause" && !!until && day >= until);
      if (next === day && on()) want.set(day, true);
      if (R() < 0.17) {
        const a = R(), set = (/** @type {string} */ status, m = {}) => { state = status; until = /** @type {any} */ (m).until || ""; w = E.setClientStatus(w, { clientId: id, status, ...m }, T(day, 10)); said.push(`${day} ${status} ${until}`); };
        if (state === "actif" && a < 0.5) set("en_pause", R() < 0.5 ? { until: addDays(day, 1 + Math.floor(R() * 45)) } : {});
        else if (a < 0.15) { if (state !== "termine") set("termine"); }
        else if (state !== "actif" && a < 0.75) { set("actif"); if (next === day) { want.set(day, true); same++; } }
        else if (state !== "termine" && a > 0.85) {
          const to = addDays(day, Math.floor(R() * 35));
          if (to !== cl(w).billing.nextDue) { w = E.syncBilling(E.setBilling(w, { clientId: id, formula: "mensuel", nextDue: to }, T(day, 12)), id, T(day, 12)); next = to; dom = Number(to.slice(8)); said.push(`${day} échéance le ${to}`); if (to === day && on()) want.set(day, true); }
        }
      }
      w = E.syncWorld(w, T(day, 22));
      if (next === day) { if (!want.has(day)) { want.set(day, false); held++; } next = after(day, dom); }
      const say = `graine ${s}, ${day} : ${said.slice(-8).join(" ; ")}`;
      assert.deepEqual(E.paymentsOf(cl(w)).map(p => p.of).sort(), [...want].filter(([, v]) => v).map(([k]) => k).sort(), `demandées, ${say}`);
      if (state !== "termine") assert.deepEqual(E.suspendedDues(cl(w), "2026-12-01", addDays(day, -1)), [...want].filter(([k, v]) => !v && k < day).map(([k]) => k).sort(), `suspendues, ${say}`);
    }
  }
  assert.ok(same > 3 && held > 20, `essayé : ${same} reprises le jour même, ${held} échéances suspendues`);
});

/* ================= Rappels d'argent : un seul point ================= */

test("rappel d'un reste, toute l'année et dans toutes ses versions : jamais deux points de suite (« celui du 22 déc.. »)", () => {
  const w = tom(), said = { celui: 0, reglement: 0 };
  for (let i = 0; i < 365; i += 3) {
    const day = addDays(DAY, i), on = addDays(day, 9), pay = { date: day, kind: "seance", of: day }, id = `b${i}`; // la tournure dépend de la carte
    /** @type {any} */
    const x = { ...w, clients: w.clients.map(c => ({ ...c, billing: { ...c.billing, payments: [{ ...pay, id: "a", amount: 30, status: "paye", paidOn: day, label: "Séance" }, { ...pay, id, amount: 25, status: "en_retard", label: "Séance (reste)", restOf: "a" }] } })) };
    const [card] = asks(x, on, "tom");
    assert.ok(card, on);
    const text = sp(E.draftFor(x, card, T(on)));
    said[/sur celui du/.test(text) ? "celui" : "reglement"]++;
    for (const t of [text, sp(card.title), sp(card.why)]) assert.doesNotMatch(t, /\.\s?\./, `${on} : ${t}`);
  }
  assert.ok(said.celui > 20 && said.reglement > 20, "les deux tournures ont été lues");
});
