// @ts-check
// Lot v6-argent (contre-vérification coach) : corriger, supprimer, retirer ou annuler ne crée ni n'efface une dette sans le dire
// au coach avant de valider, et ce qui est écrit est ce qui est fait.
// - RC-01 : un paiement partiel corrigé : le reste suit, le tout ne change pas.
// - RC-02 : « Supprimer » dit ce que devient la dette ; des séances au-delà du forfait redeviennent dues.
// - RC-03 : séance payée en partie, retirée puis renotée : seul ce qui manquait est demandé.
// - RC-07 : aucun rappel d'argent pendant qu'un signe grave attend le coach, d'où qu'il parte.
// - RC-08 : une séance en présentiel pas notée attend toujours sa réponse après une pause ou la fin du suivi.
// - RC-09 : ce qui est payé et pas fait se dit avant de terminer ou de changer de formule.
// - RC-10 : à la séance, payé d'avance ou le jour même, jamais redemandé.
// - RC-11 : Activité compte et dit les séances au-delà d'un forfait comme la fiche.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { store } from "../../src/lib/store.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { unnotedOf } from "../../src/engine/presence.js";
import { activityOf, isLate, paymentRows } from "../../src/views/coach/activity-data.js";
import { payBadge } from "../../src/views/coach/activity.js";
import { sendRemind, markRemindedOutside, targetOfCard } from "../../src/views/coach/activity-remind.js";
import { loggableDays, lastUnnoted } from "../../src/views/coach/client-today.js";
import { refundLine } from "../../src/views/coach/client-sessions.js";
import { actionToast } from "../../src/views/coach/queue-logic.js";
import * as M from "../../src/views/coach/money-words.js";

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
 * Tom : arrivé le 1er décembre, programme lundi, mercredi, vendredi, en présentiel sauf mention contraire.
 * @param {any} billing @param {{ format?: string, coachDays?: number[], join?: boolean }} [o] @returns {World}
 */
function tom(billing, o = {}) {
  const t = T("2026-12-01", 8);
  let w = E.addClient(blank(t), { firstName: "Tom", level: "complet", timezone: TZ, id: "tom", sex: "M", format: o.format || "presentiel", coachDays: o.coachDays, templateId: "tpl-fullbody-debutant" }, t);
  w = E.setBilling(w, { clientId: "tom", start: "2026-12-01", nextDue: null, ...billing }, t);
  return o.join === false ? w : E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, T("2026-12-01", 9));
}
/** @param {World} w @returns {any} */
const cl = w => E.clientOf(w, "tom");
/** @param {World} w @returns {any} */
const bill = w => cl(w).billing;
/** « 2026-12-21 30 paye Séance du 21 déc. » @param {World} w */
const pays = w => bill(w).payments.map((/** @type {any} */ p) => `${p.date} ${p.amount} ${p.status} ${p.label}`);
/** « 13/10 » @param {World} w */
const count = w => { const u = /** @type {any} */ (E.forfaitUsage(bill(w))); return `${u.used}/${u.total}`; };
/** Ce que l'élève doit, en € (en attente, et séances au-delà du forfait). @param {World} w @param {string} [day] */
const due = (w, day = DAY) => E.dueItems(cl(w), day).filter(x => !x.ahead).reduce((n, x) => n + x.cents, 0) / 100;
/** Encaissé, en €. @param {World} w */
const cashed = w => bill(w).payments.filter((/** @type {any} */ p) => p.status === "paye").reduce((/** @type {number} */ n, /** @type {any} */ p) => n + p.amount, 0);
/** Synchronisations de chaque jour, de `from` à `to`. @param {World} w @param {string} from @param {string} to */
function live(w, from, to) { for (let k = from; k <= to; k = addDays(k, 1)) w = E.syncWorld(w, T(k, 7)); return w; }
/** Fait un geste dans le magasin, puis « Annuler » : le monde d'avant, exactement. @param {World} w @param {(x: World) => World} fn */
async function undone(w, fn) {
  await store.init(w);
  const before = JSON.stringify(store.get()), token = store.update("geste", fn);
  assert.ok(token, "le geste a changé quelque chose");
  store.revert(/** @type {any} */ (token));
  assert.equal(JSON.stringify(store.get()), before, "« Annuler » rend exactement l'état d'avant");
}
/** L'élève termine une séance dans son app. @param {World} w @param {string} key @param {string} [id] */
function train(w, key, id = `log_${key}`) {
  const t = T(key, 18), sid = /** @type {any} */ (E.programFor(w, "tom")).sessions[0].id;
  let x = E.startSession(w, { clientId: "tom", id, sessionId: sid }, t);
  const it = /** @type {any} */ (E.todayFor(x, "tom", t)).items.find((/** @type {any} */ i) => i.sets.length && i.exerciseId && i.unit !== "sec" && i.unit !== "m");
  x = E.logSets(x, { clientId: "tom", sets: [{ itemId: it.itemId, exerciseId: it.exerciseId, reps: 8, at: t + 300000 }] }, t + 600000);
  const y = E.finishSession(x, { clientId: "tom", rpe: 6 }, t + 2400000);
  assert.notEqual(y, x, `séance terminée le ${key}`);
  return y;
}
/** Le coach note une séance avec lui. @param {World} w @param {string} key @param {string} [id] @param {number} [h] */
const log = (w, key, id = `s_${key}`, h = 19) => E.logSessionForClient(w, { clientId: "tom", date: key, id }, T(key, h));
/** @param {World} w @param {string} key @param {string} [id] @param {string} [on] jour du geste */
const drop = (w, key, id = `s_${key}`, on = key) => E.removeSession(w, { clientId: "tom", date: key, logId: id }, T(on, 21));
/** @param {World} w @param {any} a @param {string} [on] */
const take = (w, a, on = DAY) => E.takePayment(w, { clientId: "tom", ...a }, T(on, 20));

const MONTH = { formula: "mensuel", price: 150, nextDue: "2026-12-09" }, UNIT = { formula: "seance", price: 55 };
const PACK = { formula: "forfait", price: 450, sessionsTotal: 10, sessionsUsed: 13 };

/* ================= RC-01 : corriger un paiement partiel ================= */

test("RC-01 : 100 € sur 150 €, corrigés : le reste suit, le tout ne change pas ; la feuille l'écrit avant, et c'est ce qui est fait", async () => {
  const w = live(tom(MONTH), "2026-12-09", DAY), id = bill(w).payments[0].id, t = T(DAY, 10);
  const part = take(w, { key: id, amount: 100 }), first = bill(part).payments[0];
  assert.deepEqual([cashed(part), due(part)], [100, 50]);
  const fix = (/** @type {number} */ amount, a = {}) => E.editPayment(part, { clientId: "tom", paymentId: id, amount, ...a }, t);
  const said = (/** @type {number} */ n) => { const s = M.correctionText(cl(part), first, n * 100); return [s.left / 100, s.usual, sp(s.keep), sp(s.note)]; };
  // Tout était payé : plus rien n'est demandé, et c'est dit.
  assert.deepEqual([pays(fix(150)), said(150)], [["2026-12-09 150 paye Abonnement de décembre"], [0, true, "Il en restait 50 €. En attente, échéance du 9 déc.", "Tout est payé : les 50 € qui restaient ne sont plus demandés."]]);
  // 80 € seulement : il en reste 70, jamais 20 et 50 à part.
  assert.deepEqual([pays(fix(80)), said(80)], [["2026-12-09 80 paye Abonnement de décembre", "2026-12-09 70 en_attente Abonnement de décembre (reste)"], [70, true, "Il en restait 50 €. En attente, échéance du 9 déc.", ""]]);
  assert.deepEqual([due(fix(80, { rest: false })), sp(M.correctionText(cl(part), first, 8000).drop)], [0, "Soldé : les 70 € ne seront plus demandés."]);
  assert.deepEqual([cashed(fix(200)), due(fix(200))], [200, 0], "payé plus que prévu : rien ne reste demandé");
  // Montant inchangé : le reste ne bouge pas ; soldé d'un geste.
  assert.equal(fix(100), part);
  assert.deepEqual([said(100)[0], due(fix(100, { rest: false }))], [50, 0]);
  assert.deepEqual(pays(fix(100, { method: "virement" })), pays(part), "corriger le mode ne touche pas au reste");
  // Ni en retard, ni relancé ensuite.
  const later = live(fix(150), DAY, "2027-01-04");
  assert.equal(E.queue(later, T("2027-01-04"), { all: true }).filter(c => c.ref && c.ref.kind === "paiement").length, 0);
  await undone(part, x => E.editPayment(x, { clientId: "tom", paymentId: id, amount: 80 }, t));
  await undone(part, x => E.editPayment(x, { clientId: "tom", paymentId: id, amount: 150 }, t));
});

test("RC-01 : le reste déjà payé en partie, repoussé, ou payé en entier : la correction porte sur ce qui en reste vraiment", () => {
  const w = live(tom(MONTH), "2026-12-09", DAY), id = bill(w).payments[0].id, t = T(DAY, 10);
  const part = take(w, { key: id, amount: 100 }), rest = bill(part).payments[1].id;
  const third = take(part, { key: rest, amount: 20 }); // 100 + 20 payés, 30 en attente
  const fix = (/** @type {World} */ x, /** @type {number} */ amount, pid = id) => E.editPayment(x, { clientId: "tom", paymentId: pid, amount }, t);
  assert.deepEqual([due(third), due(fix(third, 120)), due(fix(third, 130)), due(fix(third, 90)), due(fix(third, 30, rest))], [30, 10, 0, 40, 20]);
  // Échéance du reste repoussée par le coach : elle garde son jour.
  const moved = E.editPayment(part, { clientId: "tom", paymentId: rest, date: "2027-01-09" }, t);
  assert.deepEqual(pays(fix(moved, 120)).at(-1), "2027-01-09 30 en_attente Abonnement de décembre (reste)");
  // Reste payé à part : corriger le premier au montant entier compterait l'argent deux fois, la feuille le dit.
  const both = take(part, { key: rest, amount: 50 });
  assert.equal(sp(M.correctionText(cl(both), bill(both).payments[0], 15000).note), "Avec les 50 € du reste, déjà payés à part, ça fera 200 €.");
});

test("RC-01 : payé en entier puis corrigé à moins : la différence reste due d'office ; faute de frappe ou paiement à part : rien", () => {
  const w = live(tom(MONTH), "2026-12-09", DAY), id = bill(w).payments[0].id, t = T(DAY, 10);
  const paid = E.markPaid(w, { clientId: "tom", paymentId: id }, t), fix = (/** @type {World} */ x, /** @type {any} */ a) => E.editPayment(x, { clientId: "tom", paymentId: id, ...a }, t);
  assert.deepEqual([due(fix(paid, { amount: 100 })), due(fix(paid, { amount: 100, rest: false }))], [50, 0]);
  // 1 500 € tapés pour 150 € : corrigé, rien ne reste dû ; corrigé à 100 €, il manque 50 € au tarif, pas 1 400 €.
  const typo = E.markPaid(fix(w, { amount: 1500 }), { clientId: "tom", paymentId: id }, t);
  assert.deepEqual([due(fix(typo, { amount: 150 })), due(fix(typo, { amount: 100 }))], [0, 50]);
  const apart = E.addPayment(tom(MONTH), { clientId: "tom", amount: 40, status: "paye", kind: "autre", label: "Bilan", id: "b1" }, t);
  assert.equal(E.dueItems(cl(E.editPayment(apart, { clientId: "tom", paymentId: "b1", amount: 25 }, t)), DAY).filter(x => x.payment).length, 0);
  assert.equal(M.correctionText(cl(apart), bill(apart).payments[0], 2500).usual, false);
});

test("RC-01 et pause : un mois payé en partie d'avance, corrigé pendant la pause : le manque gardé pour plus tard suit", () => {
  let w = take(tom({ ...MONTH, nextDue: "2026-12-28" }), { key: "ech:2026-12-28", amount: 100 });
  w = live(E.setClientStatus(w, { clientId: "tom", status: "en_pause", until: "2027-01-20" }, T(DAY, 21)), "2026-12-22", "2026-12-30");
  const p = bill(w).payments[0], t = T("2026-12-30", 10);
  assert.deepEqual([p.owing, due(w, "2026-12-30")], [50, 0]);
  const back = (/** @type {number} */ amount) => pays(live(E.setClientStatus(E.editPayment(w, { clientId: "tom", paymentId: p.id, amount }, t), { clientId: "tom", status: "actif" }, T("2027-01-15", 10)), "2027-01-15", "2027-01-28"));
  assert.deepEqual(back(150), ["2027-01-28 150 paye Abonnement de janvier"]);
  assert.deepEqual(back(60), ["2027-01-28 60 paye Abonnement de janvier", "2027-01-28 90 en_attente Abonnement de janvier (reste)"]);
  assert.equal(sp(M.correctionText(cl(w), p, 6000).keep), "Il en restait 50 €. Demandé avec la première échéance après la pause.");
});

/* ================= RC-02 : supprimer ================= */

/** Ce que dit la feuille : la phrase de « Supprimer », et celle de « Pas encore payé » (« » : pas proposé). @param {World} w @param {number} i */
const asks = (w, i = 0) => [sp(M.deleteText(cl(w), bill(w).payments[i])).replace(" Tu pourras annuler juste après.", ""), sp(M.keepDebtText(cl(w), bill(w).payments[i], "de Tom"))];
/** @param {World} w @param {number} i @param {string} [on] */
const remove = (w, i = 0, on = DAY) => E.removePayment(w, { clientId: "tom", paymentId: bill(w).payments[i].id }, T(on, 21));

test("RC-02 : 3 séances au-delà du forfait payées, puis supprimées : elles redeviennent dues (13 sur 10) ; « Pas encore payé » garde la dette", async () => {
  const w = tom(PACK), paid = take(w, { key: "au_dela", amount: 135 });
  assert.deepEqual([count(paid), due(paid)], ["13/13", 0]);
  assert.deepEqual(asks(paid), ["Il sort de tes revenus et de l'export. Ses 3 séances au-delà du forfait redeviennent dues (13 sur 10).", "Les 135 € restent à recevoir de Tom."]);
  assert.equal(sp(M.deletedText(cl(paid), bill(paid).payments[0])), "Paiement de 135 € supprimé : 3 séances au-delà du forfait, encore dues.");
  const gone = remove(paid);
  assert.deepEqual([count(gone), due(gone), pays(gone), bill(gone).carried], ["13/10", 135, [], undefined]);
  assert.deepEqual(E.dueItems(cl(gone), DAY), E.dueItems(cl(w), DAY), "« C'est pour quoi ? » les propose de nouveau");
  const kept = E.editPayment(paid, { clientId: "tom", paymentId: bill(paid).payments[0].id, status: "en_attente" }, T(DAY, 21));
  assert.deepEqual([count(kept), due(kept)], ["13/13", 135]);
  await undone(paid, x => E.removePayment(x, { clientId: "tom", paymentId: bill(paid).payments[0].id }, T(DAY, 21)));
  // Payées en partie : le tout redevient dû, une fois, le reste en attente avec.
  const part = take(w, { key: "au_dela", amount: 100 });
  assert.deepEqual([due(part), due(remove(part)), pays(remove(part))], [35, 135, []]);
  assert.match(asks(part)[0], /redeviennent dues en entier \(13 sur 10\)\.$/);
  // Une de ces séances retirée depuis : deux seulement redeviennent dues ; toutes : plus rien.
  const less = (/** @type {number} */ used) => E.setBilling(paid, { clientId: "tom", sessionsUsed: used }, T(DAY, 21));
  assert.deepEqual([count(remove(less(12))), due(remove(less(12)))], ["12/10", 90]);
  assert.match(asks(less(12))[0], /Ses 2 séances au-delà du forfait redeviennent dues \(12 sur 10\)\.$/);
  assert.deepEqual([asks(less(9)), due(remove(less(9)))], [["Il sort de tes revenus et de l'export. Le forfait repasse à 9 sur 10 : rien d'autre ne sera demandé.", ""], 0]);
  // Forfait renouvelé depuis : elles ne peuvent plus revenir, la dette partirait avec le paiement, et c'est dit.
  const renewed = E.renewForfait(paid, { clientId: "tom", payment: "en_attente" }, T("2026-12-22"));
  assert.deepEqual(asks(renewed), ["Il sort de tes revenus et de l'export, et les 135 € ne seront plus demandés.", "Les 135 € restent à recevoir de Tom."]);
  assert.equal(count(remove(renewed)), "0/10");
});

test("RC-02 : abonnement, forfait, séance déjà payés : la dette partirait avec le paiement, « Pas encore payé » est proposé d'abord", () => {
  const month = live(tom(MONTH), "2026-12-09", DAY), paid = take(month, { key: "tout", amount: 150 });
  assert.deepEqual(asks(paid), ["Il sort de tes revenus et de l'export, et les 150 € ne seront plus demandés.", "Les 150 € restent à recevoir de Tom."]);
  assert.deepEqual([due(remove(paid)), pays(live(remove(paid), DAY, "2027-01-08"))], [0, []]);
  const back = E.editPayment(paid, { clientId: "tom", paymentId: bill(paid).payments[0].id, status: "en_attente" }, T(DAY, 21));
  assert.match(sp(/** @type {any} */ (E.queue(back, T("2026-12-22"), { all: true }).find(c => c.ref && c.ref.kind === "paiement")).title), /^Tom : 150 € en retard de 13 jours$/);
  // En attente : rien à garder, la phrase suffit. En partie : la feuille compte les deux morceaux.
  assert.deepEqual(asks(month), ["Les 150 € ne seront plus demandés.", ""]);
  assert.deepEqual(asks(take(month, { key: "tout", amount: 100 })), ["Il sort de tes revenus et de l'export, et les 100 € ne seront plus demandés. Les 50 € encore à payer le restent.", "Les 150 € redeviennent un seul paiement à recevoir de Tom."]);
  const one = take(log(tom(UNIT), DAY), { key: `pay_s_${DAY}`, amount: 55 });
  assert.equal(asks(one)[1], "Les 55 € restent à recevoir de Tom.");
  assert.equal(E.uncountedSessions(remove(one), cl(remove(one)), DAY).length, 0, "supprimé : la séance est offerte");
  const pack = E.renewForfait(tom({ ...PACK, sessionsUsed: 0 }), { clientId: "tom", payment: "paye" }, T(DAY));
  assert.equal(asks(pack)[1], "Les 450 € restent à recevoir de Tom.");
});

test("RC-02 : payé d'avance, l'échéance sera demandée, et c'est la bonne ; à part, en double, suivi terminé : rien d'autre ne bouge", () => {
  const two = take(tom({ ...MONTH, nextDue: "2026-12-28" }), { key: "ech:2026-12-28", amount: 450, spill: true });
  assert.deepEqual([0, 1, 2].map(i => asks(two, i)), ["28 déc.", "28 janv.", "28 févr."].map(d => [`Il sort de tes revenus et de l'export. L'échéance du ${d} sera demandée.`, ""]));
  assert.equal(E.nextAskedDue(cl(remove(two, 1))), "2027-01-28");
  // Payé en partie d'avance : l'échéance entière, pas seulement son reste.
  const part = take(tom({ ...MONTH, nextDue: "2026-12-28" }), { key: "ech:2026-12-28", amount: 100 });
  assert.equal(asks(part)[0], "Il sort de tes revenus et de l'export. L'échéance du 28 déc. sera demandée en entier.");
  assert.deepEqual(pays(live(remove(part), DAY, "2026-12-28")), ["2026-12-28 150 en_attente Abonnement de décembre"]);
  const apart = E.addPayment(tom(MONTH), { clientId: "tom", amount: 40, status: "paye", kind: "autre", label: "Bilan" }, T(DAY));
  assert.deepEqual(asks(apart), ["Il sort de tes revenus et de l'export.", ""]);
  // Le même mois payé deux fois : l'un des deux part, rien n'est redemandé.
  const twice = E.addPayment(take(live(tom(MONTH), "2026-12-09", DAY), { key: "tout", amount: 150 }), { clientId: "tom", amount: 150, date: "2026-12-09", status: "paye", kind: "abonnement", of: "2026-12-09" }, T(DAY));
  assert.deepEqual(asks(twice, 1), ["Il sort de tes revenus et de l'export.", ""]);
  const over = E.setClientStatus(two, { clientId: "tom", status: "termine" }, T(DAY, 21));
  assert.deepEqual(asks(over), ["Il sort de tes revenus et de l'export.", ""], "terminé : plus rien n'est demandé");
});

test("RC-02 : fin du suivi, « Facturer » décoché : les séances au-delà sont offertes, plus aucun écran ne les dit dues", () => {
  const t = T(DAY, 10), w = tom(PACK), free = E.billOver(w, { clientId: "tom", offer: true }, t);
  assert.deepEqual([count(free), due(free), pays(free)], ["13/13", 0, []]);
  assert.deepEqual([count(E.billOver(w, { clientId: "tom" }, t)), due(E.billOver(w, { clientId: "tom" }, t))], ["13/13", 135]);
  assert.equal(E.billOver(free, { clientId: "tom", offer: true }, t), free);
});

/* ================= RC-03 : payée en partie, retirée, renotée ================= */

test("RC-03 : séance à 55 € payée 30 €, retirée puis renotée : 25 € restent à payer, dits avant ; soldée, elle le reste", async () => {
  const w = log(tom(UNIT), DAY), part = take(w, { key: `pay_s_${DAY}`, amount: 30 }), log1 = E.daysOf(part, "tom")[DAY].sessions?.[0];
  assert.match(sp(refundLine(part, "tom", DAY, /** @type {any} */ (log1), T(DAY, 21))), /^Les 30 € déjà encaissés restent notés : ils régleront sa prochaine séance, et les 25 € encore à payer seront demandés avec elle\. Si tu les rends, supprime ce paiement dans « Activité et paiements »\.$/);
  const off = drop(part, DAY);
  assert.deepEqual(pays(off), [`${DAY} 30 paye Séance du 21 déc.`]);
  assert.equal(sp(M.logCostText(cl(off), DAY)), "30 € déjà payés pour ce jour-là, 25 € restent à payer.");
  const again = E.logSessionForClient(E.syncWorld(off, T("2026-12-22", 7)), { clientId: "tom", date: DAY, id: "s2" }, T("2026-12-22", 10));
  assert.deepEqual(pays(again), [`${DAY} 30 paye Séance du 21 déc.`, `${DAY} 25 en_attente Séance du 21 déc. (reste)`]);
  assert.deepEqual([bill(again).payments[0].kept, bill(again).payments[0].owing], [undefined, undefined]);
  // Encore retirée, encore renotée : toujours 55 €.
  const more = E.logSessionForClient(drop(again, DAY, "s2", "2026-12-22"), { clientId: "tom", date: DAY, id: "s3" }, T("2026-12-22", 22));
  assert.deepEqual([cashed(more), due(more)], [30, 25]);
  await undone(off, x => E.logSessionForClient(x, { clientId: "tom", date: DAY, id: "s2" }, T("2026-12-22", 10)));
  // Soldée à 30 € : la renoter ne redemande rien. Jamais payée : son prix, au tarif du moment.
  const settled = drop(take(w, { key: `pay_s_${DAY}`, amount: 30, rest: false }), DAY);
  assert.equal(sp(M.logCostText(cl(settled), DAY)), "Déjà payée pour ce jour-là (30 €) : rien de plus n'est demandé.");
  assert.equal(due(log(settled, DAY, "s2", 22)), 0);
  assert.equal(due(log(drop(w, DAY), DAY, "s2", 22)), 55);
});

test("RC-03 : absence facturée, payée en partie, remise dans la file : la noter ou la facturer encore ne demande que ce qui manquait", () => {
  const FRI = "2026-12-18", ABS = `c-act-abs-tom-${FRI}`, t = T("2026-12-19", 10);
  let w = E.resolveCard(tom(UNIT), ABS, "decompter", t);
  w = E.takePayment(w, { clientId: "tom", key: bill(w).payments[0].id, amount: 30 }, t);
  assert.equal(sp(M.absenceBackText(cl(w), FRI)), "Remise dans la file. Les 30 € déjà encaissés restent notés : ils régleront sa prochaine séance, et les 25 € encore à payer seront demandés avec elle. Si tu les rends, supprime ce paiement depuis sa fiche.");
  const back = E.cardBack(w, { cardId: ABS }, t), card = /** @type {any} */ (E.queue(back, t, { all: true }).find(c => c.id === ABS));
  assert.equal(due(back), 0);
  assert.match(sp(card.why), /^30 € déjà payés, il en manque 25 €\./);
  assert.equal(sp(card.actions.find((/** @type {any} */ a) => a.id === "decompter").label), "Facturer les 25 €");
  const charged = E.resolveCard(back, ABS, "decompter", t);
  assert.deepEqual(pays(charged), [`${FRI} 30 paye Séance du 18 déc. (absence)`, `${FRI} 25 en_attente Séance du 18 déc. (absence) (reste)`]);
  assert.deepEqual(bill(E.cardBack(charged, { cardId: ABS }, t)), bill(back), "« Remettre » rend l'état d'avant");
  const noted = E.logSessionForClient(back, { clientId: "tom", date: FRI, id: "s1" }, t);
  assert.deepEqual(pays(noted), [`${FRI} 30 paye Séance du 18 déc.`, `${FRI} 25 en_attente Séance du 18 déc. (reste)`]);
  // Payée en deux fois, le premier morceau remis « pas encore payé » : la séance notée garde tout, 45 € dus et 10 € reçus.
  const two = E.takePayment(w, { clientId: "tom", key: bill(w).payments[1].id, amount: 10 }, t), mixed = E.editPayment(two, { clientId: "tom", paymentId: bill(two).payments[0].id, status: "en_attente" }, t);
  const kept = E.logSessionForClient(mixed, { clientId: "tom", date: FRI, id: "s1" }, t);
  assert.deepEqual([[due(mixed), cashed(mixed)], [due(kept), cashed(kept)]], [[45, 10], [45, 10]]);
  // « Pas eu lieu » : l'argent reçu reste noté, rien n'est demandé.
  assert.deepEqual([pays(E.resolveCard(back, ABS, "pas_la", t)), due(E.resolveCard(back, ABS, "pas_la", t))], [[`${FRI} 30 paye Séance du 18 déc. (absence)`], 0]);
});

test("RC-03, RC-10 : séance payée, notée au mauvais jour : retirée puis notée au bon jour, elle n'est pas redemandée, et les revenus ne bougent pas", async () => {
  const w = take(log(tom(UNIT), DAY), { key: `pay_s_${DAY}`, amount: 55 }), WED = "2026-12-23", off = drop(w, DAY, `s_${DAY}`, WED), t = T(WED, 21);
  assert.deepEqual([due(off, WED), sp(M.aheadText(cl(off), t)), sp(E.prepaidText(E.prepaidOf(cl(off), t)))], [0, "1 séance payée d'avance (55 €) : elle ne sera pas redemandée.", "Déjà payé, pas encore fait : 1 séance (55 €)."]);
  assert.equal(sp(M.logCostText(cl(off), WED)), "55 € déjà reçus pour le 21 déc. : rien de plus n'est demandé.");
  const good = log(off, WED);
  assert.deepEqual([pays(good), bill(good).payments[0].paidOn, bill(good).payments[0].kept, due(good, WED)], [[`${WED} 55 paye Séance du 23 déc.`], DAY, undefined, 0]);
  // Le lundi noté lui aussi, finalement : c'est une deuxième séance, elle se paie.
  assert.equal(due(log(good, DAY, "s2"), WED), 55);
  // Payée en partie : ce qui manquait est demandé avec elle. Suivante notée d'abord, puis le jour d'avant : le même total.
  const part = drop(take(log(tom(UNIT), DAY), { key: `pay_s_${DAY}`, amount: 30 }), DAY);
  assert.equal(sp(M.logCostText(cl(part), WED)), "30 € déjà reçus pour le 21 déc., 25 € restent à payer.");
  assert.deepEqual([cashed(log(part, WED)), due(log(part, WED), WED), due(log(log(part, WED), DAY, "s2"), WED)], [30, 25, 80]);
  // Payée en deux fois, puis retirée : tout l'argent reçu compte, et se dit.
  const twice = take(take(log(tom(UNIT), DAY), { key: `pay_s_${DAY}`, amount: 30 }), { key: `pay_s_${DAY}_reste`, amount: 25 }), gone = drop(twice, DAY);
  assert.equal(sp(M.logCostText(cl(gone), WED)), "55 € déjà reçus pour le 21 déc. : rien de plus n'est demandé.");
  assert.deepEqual([cashed(log(gone, WED)), due(log(gone, WED), WED), cl(log(gone, WED)).billing.payments.some((/** @type {any} */ p) => p.kept)], [55, 0, false]);
  // Supprimé (l'argent a été rendu) : la suivante est demandée, et c'est dit avant.
  assert.deepEqual([asks(off), due(log(remove(off, 0, WED), WED), WED)], [["Il sort de tes revenus et de l'export. Sa prochaine séance sera demandée.", ""], 55]);
  // Passé au mois entre-temps : cet argent ne règle plus rien tout seul, et la phrase ne le promet pas.
  const month = E.setBilling(w, { clientId: "tom", formula: "mensuel", price: 150, nextDue: "2027-01-05" }, t);
  assert.match(sp(refundLine(month, "tom", DAY, /** @type {any} */ (E.daysOf(month, "tom")[DAY].sessions?.[0]), t)), /restent notés : si tu les rends, supprime ce paiement/);
  await undone(off, x => log(x, WED));
});

test("RC-10 : une séance remise à son vrai jour (même journal, autre date) emmène son paiement ; la suivante se paie", () => {
  const LOG = `s_${DAY}`, TUE = "2026-12-22", paid = (/** @type {number} */ n) => take(log(tom(UNIT), DAY), { key: `pay_${LOG}`, amount: n });
  /** Ce que fait un changement de jour : la séance est rendue, puis comptée de nouveau, avec le même identifiant. @param {World} w */
  const move = w => {
    const free = E.releaseSession(w, "tom", LOG), days = E.daysOf(free, "tom"), one = /** @type {any} */ (days[DAY].sessions).find((/** @type {any} */ l) => l.id === LOG);
    return E.countSession({ ...free, days: { ...free.days, tom: { ...days, [DAY]: { ...days[DAY], sessions: [] }, [TUE]: { ...(days[TUE] || {}), sessions: [one] } } } }, "tom", TUE, LOG, T(TUE, 20), { force: true });
  };
  assert.deepEqual([pays(move(paid(55))), E.keptDays(cl(move(paid(55)))).length, bill(move(paid(55))).payments[0].paidOn], [[`${TUE} 55 paye Séance du 22 déc.`], 0, DAY]);
  assert.deepEqual(pays(move(paid(30))), [`${TUE} 30 paye Séance du 22 déc.`, `${TUE} 25 en_attente Séance du 22 déc. (reste)`]);
  assert.deepEqual(pays(move(log(tom(UNIT), DAY))), [`${TUE} 55 en_attente Séance du 22 déc.`]);
  assert.equal(due(log(move(paid(55)), "2026-12-23"), "2026-12-23"), 55);
});

test("RC-10 : absence déjà payée, remise puis « Vu » : l'argent règle l'absence, pas la séance suivante", () => {
  const FRI = "2026-12-18", ABS = `c-act-abs-tom-${FRI}`, t = T("2026-12-19", 10);
  let w = E.resolveCard(tom(UNIT), ABS, "decompter", t);
  w = E.cardBack(E.takePayment(w, { clientId: "tom", key: bill(w).payments[0].id, amount: 55 }, t), { cardId: ABS }, t);
  const card = /** @type {any} */ (E.queue(w, t, { split: true }).find(c => c.id === ABS));
  assert.deepEqual([sp(card.why).split(". ")[0], card.actions.map((/** @type {any} */ a) => a.id)], ["Déjà payée (55 €)", ["noter", "pas_la", "vu"]]);
  const seen = E.resolveCard(w, ABS, "vu", t);
  assert.equal(due(log(seen, DAY), DAY), 55, "une autre séance se paie");
  assert.deepEqual(bill(E.cardBack(seen, { cardId: ABS }, t)), bill(w), "« Remettre » rend l'état d'avant");
  // « Pas eu lieu » : il n'y a pas eu de séance ce jour-là, l'argent vaut pour la suivante.
  assert.equal(due(log(E.resolveCard(w, ABS, "pas_la", t), DAY), DAY), 0);
});

test("RC-03 : séance rouverte (alerte touchée par erreur) après un paiement partiel : son reste revient à la fin, une fois", () => {
  const t0 = T(DAY, 18), sid = /** @type {any} */ (E.programFor(tom(UNIT), "tom")).sessions[0].id;
  let w = E.startSession(tom(UNIT, { format: "distance" }), { clientId: "tom", id: "l1", sessionId: sid }, t0);
  const it = /** @type {any} */ (E.todayFor(w, "tom", t0)).items.find((/** @type {any} */ i) => i.sets.length && i.exerciseId && i.unit !== "sec");
  w = E.logSets(w, { clientId: "tom", sets: [{ itemId: it.itemId, exerciseId: it.exerciseId, reps: 8, at: t0 + 60000 }] }, t0 + 120000);
  w = E.reportAlert(w, { clientId: "tom", kind: "malaise", source: "bouton", id: "al1" }, t0 + 180000);
  w = E.billSession(w, { clientId: "tom", date: DAY, logId: "l1" }, t0 + 240000);
  w = E.takePayment(w, { clientId: "tom", key: "pay_l1", amount: 30 }, t0 + 300000);
  const open = E.syncWorld(E.withdrawAlert(w, { clientId: "tom", id: "al1", mistake: true }, t0 + 360000), t0 + 360000);
  assert.deepEqual([pays(open), E.syncWorld(open, t0 + 420000) === open], [[`${DAY} 30 paye Séance du 21 déc.`], true]);
  const end = E.finishSession(open, { clientId: "tom", rpe: 6 }, t0 + 1800000);
  assert.deepEqual([cashed(end), due(end)], [30, 25]);
});

/* ================= RC-10 : à la séance, payé d'avance ================= */

test("RC-10 : payée en arrivant, la séance n'est pas redemandée ; ni un autre jour, ni terminée par l'élève dans son app", async () => {
  const w = tom(UNIT), items = E.dueItems(cl(w), DAY);
  assert.deepEqual(items.map(x => [x.key, x.label, x.ahead, x.cents, M.dueSub(x, DAY)]), [["avance", "Séance d'avance", true, 5500, "D'avance : elle ne sera pas redemandée"]]);
  const paid = take(w, { key: "avance", amount: 55, method: "especes" });
  const said = M.takenText({ who: "de Tom", amount: 55, when: "aujourd'hui", how: "en espèces", plan: /** @type {any} */ (E.payPlan(cl(w), { key: "avance", amount: 55 }, DAY)), keep: true });
  assert.equal(sp(said), "55 € de Tom : payé aujourd'hui en espèces, pour sa prochaine séance. Elle ne sera pas redemandée.");
  assert.deepEqual([pays(paid), due(paid), sp(M.aheadText(cl(paid), T(DAY, 21)))], [[`${DAY} 55 paye Séance d'avance`], 0, "1 séance payée d'avance (55 €) : elle ne sera pas redemandée."]);
  assert.equal(sp(M.logCostText(cl(paid), DAY)), "55 € déjà payés d'avance : rien de plus n'est demandé.");
  const done = log(paid, DAY);
  assert.deepEqual([pays(done), due(done), M.aheadText(cl(done), T(DAY, 21))], [[`${DAY} 55 paye Séance du 21 déc.`], 0, ""]);
  assert.deepEqual(E.syncWorld(done, T(DAY, 22)).clients, done.clients, "rien de plus au passage suivant");
  // Mercredi plutôt que lundi, ou terminée par l'élève : c'est cette séance-là qui est payée. La suivante se paie.
  const wed = log(paid, "2026-12-23");
  assert.deepEqual([pays(wed), bill(wed).payments[0].paidOn], [["2026-12-23 55 paye Séance du 23 déc."], DAY]);
  assert.equal(due(log(wed, "2026-12-25"), "2026-12-25"), 55);
  const far = train(take(tom(UNIT, { format: "distance" }), { key: "avance", amount: 55 }), "2026-12-22");
  assert.deepEqual([pays(far), due(far)], [["2026-12-22 55 paye Séance du 22 déc."], 0]);
  // Retirée : elle vaut de nouveau pour la prochaine, et la feuille le dit.
  const log1 = E.daysOf(done, "tom")[DAY].sessions?.[0];
  assert.equal(sp(refundLine(done, "tom", DAY, /** @type {any} */ (log1), T(DAY, 21))), "Les 55 € payés d'avance comptent de nouveau pour sa prochaine séance.");
  assert.deepEqual(bill(drop(done, DAY)), bill(paid), "exactement l'état d'avant");
  await undone(paid, x => log(x, DAY));
});

test("RC-10 : deux séances d'un coup, ou une en partie : les mots et le compte suivent ; une absence peut la prendre, et la rend", () => {
  const w = tom(UNIT), plan = /** @type {any} */ (E.payPlan(cl(w), { key: "avance", amount: 110 }, DAY));
  assert.deepEqual([M.spillsExactly(plan), M.spillNames(plan.next)], [true, "1 séance d'avance"]);
  const two = take(w, { key: "avance", amount: 110, spill: true });
  assert.equal(sp(M.takenText({ who: "de Tom", amount: 110, when: "aujourd'hui", plan: /** @type {any} */ (E.payPlan(cl(w), { key: "avance", amount: 110, spill: true }, DAY)), keep: true })), "110 € de Tom : payé aujourd'hui, pour 2 séances d'avance.");
  const both = log(log(two, DAY), "2026-12-23");
  assert.deepEqual([pays(both), due(both, "2026-12-23"), due(log(both, "2026-12-25"), "2026-12-25")], [[`${DAY} 55 paye Séance du 21 déc.`, "2026-12-23 55 paye Séance du 23 déc."], 0, 55]);
  // Une séance due, et le surplus pour la prochaine.
  const owed = log(w, DAY), more = /** @type {any} */ (E.payPlan(cl(owed), { key: `pay_s_${DAY}`, amount: 110, spill: true }, DAY));
  assert.equal(sp(M.takenText({ who: "de Tom", amount: 110, when: "aujourd'hui", plan: more, keep: true })), "110 € de Tom : payé aujourd'hui, pour « Séance du 21 déc. » et 1 séance d'avance.");
  // 30 € d'avance : rien n'est demandé avant la séance, puis ce qui manque.
  const part = take(w, { key: "avance", amount: 30 }), half = /** @type {any} */ (E.payPlan(cl(w), { key: "avance", amount: 30 }, DAY));
  assert.deepEqual([due(part), M.shortText(half, true), sp(M.logCostText(cl(part), DAY))], [0, "Demandé quand sa séance sera notée.", "30 € déjà payés d'avance, 25 € restent à payer."]);
  assert.deepEqual(pays(log(part, "2026-12-23")), ["2026-12-23 30 paye Séance du 23 déc.", "2026-12-23 25 en_attente Séance du 23 déc. (reste)"]);
  assert.deepEqual([part, two, take(two, { key: "avance", amount: 30 })].map(x => sp(M.aheadText(cl(x), T(DAY, 21)))), ["1 séance payée en partie d'avance (30 €) : 25 € restent à payer, demandés avec elle.",
    "2 séances payées d'avance (110 €) : elles ne seront pas redemandées.", "3 séances d'avance (140 €), dont 1 payée en partie : 25 € restent à payer, demandés avec elle."]);
  assert.deepEqual(bill(drop(log(part, "2026-12-23"), "2026-12-23")), bill(part));
  // Absence facturée : la séance d'avance la règle, la carte le dit avant ; « Remettre » la rend.
  const FRI = "2026-12-18", ABS = `c-act-abs-tom-${FRI}`, t = T(DAY, 21), one = take(w, { key: "avance", amount: 55 });
  const card = (/** @type {World} */ x) => /** @type {any} */ (E.queue(x, t, { split: true }).find(c => c.id === ABS)), charge = (/** @type {World} */ x) => card(x).actions.find((/** @type {any} */ a) => a.id === "decompter").label;
  assert.deepEqual([sp(card(one).why).split(". ")[0], charge(one), charge(w)], ["55 € déjà payés d'avance", "Compter la séance", "Facturer la séance"]);
  assert.equal(actionToast(card(one), "decompter", "Tom"), "Séance de Tom comptée : elle était déjà payée, rien de plus n'est demandé.");
  assert.deepEqual([sp(card(part).why).split(". ")[0], sp(charge(part))], ["30 € déjà payés d'avance, il en manque 25 €", "Facturer les 25 €"]);
  assert.equal(due(E.resolveCard(part, ABS, "decompter", t)), 25);
  const abs = E.resolveCard(one, ABS, "decompter", t);
  assert.deepEqual([pays(abs), due(abs)], [[`${FRI} 55 paye Séance du 18 déc. (absence)`], 0]);
  assert.equal(sp(M.absenceBackText(cl(abs), FRI)), "Remise dans la file : ses 55 € payés d'avance comptent de nouveau pour sa prochaine séance.");
  assert.deepEqual(bill(E.cardBack(abs, { cardId: ABS }, t)), bill(one));
});

test("RC-10 : paiement du jour noté avant la mise à jour (« Paiement du 21 déc. ») : il règle la séance ; un paiement nommé, jamais", () => {
  const w = tom(UNIT), old = (/** @type {any} */ a) => E.addPayment(w, { clientId: "tom", amount: 55, status: "paye", kind: "autre", id: "p1", ...a }, T(DAY, 17));
  assert.equal(sp(M.logCostText(cl(old({})), DAY)), "55 € déjà reçus ce jour-là : rien de plus n'est demandé.");
  assert.deepEqual(pays(log(old({}), DAY)), [`${DAY} 55 paye Séance du 21 déc.`]);
  assert.deepEqual(pays(log(old({ kind: undefined }), DAY)), [`${DAY} 55 paye Séance du 21 déc.`]);
  assert.deepEqual(pays(log(old({ amount: 30 }), DAY)), [`${DAY} 30 paye Séance du 21 déc.`, `${DAY} 25 en_attente Séance du 21 déc. (reste)`]);
  // Un autre jour, un bilan, « Autre chose » : l'argent n'y touche pas.
  assert.equal(due(log(old({}), "2026-12-23"), "2026-12-23"), 55);
  for (const label of ["Bilan", "Autre paiement du 21 déc.", "Séance du 14 déc."]) assert.equal(due(log(old({ label }), DAY)), 55, label);
  assert.equal(due(log(old({ label: "Séance du 21 déc." }), DAY)), 0);
  assert.equal(E.receivedFor(cl(tom({ ...MONTH })), DAY), null, "au mois : rien à régler");
});

test("RC-10 : séance arrêtée en route, une séance déjà payée d'avance : le coach décide, et la compter ne redemande rien", () => {
  const w = take(tom(UNIT, { format: "distance" }), { key: "avance", amount: 55 });
  let s = E.startSession(w, { clientId: "tom", id: "l1" }, T(DAY, 18));
  const it = /** @type {any} */ (E.todayFor(s, "tom", T(DAY, 18))).items.find((/** @type {any} */ i) => i.sets.length && i.exerciseId && i.unit !== "sec");
  s = E.reportAlert(E.logSets(s, { clientId: "tom", sets: [{ itemId: it.itemId, exerciseId: it.exerciseId, reps: 8, at: T(DAY, 18, 5) }] }, T(DAY, 18, 6)), { clientId: "tom", kind: "malaise", id: "a1" }, T(DAY, 18, 8));
  const t = T("2026-12-22"), log1 = /** @type {any} */ (E.daysOf(s, "tom")[DAY].sessions?.[0]), open = E.uncountedSessions(s, cl(s), "2026-12-22").map(u => u.log.id);
  assert.deepEqual([open, sp(M.receivedText(cl(s), DAY)), sp(M.sessionMoneyText(cl(s), log1, DAY)?.text), M.sessionMoneyText(cl(s), log1, DAY)?.act],
    [["l1"], "55 € déjà payés d'avance : rien de plus n'est demandé.", "Elle n'est pas comptée. 55 € déjà payés d'avance : rien de plus n'est demandé.", "La compter"]);
  const billed = E.billSession(s, { clientId: "tom", date: DAY, logId: "l1" }, t);
  assert.deepEqual([pays(billed), due(billed, "2026-12-22")], [[`${DAY} 55 paye Séance du 21 déc.`], 0]);
  // Offerte : la séance payée d'avance vaut toujours pour la prochaine.
  assert.deepEqual(pays(E.offerSession(s, { clientId: "tom", logId: "l1" }, t)), [`${DAY} 55 paye Séance d'avance`]);
});

test("un paiement supprimé dont un reste est encore dû : le suivant ne prend jamais ce reste pour le sien", () => {
  // 30 € d'avance, la séance notée (25 € restent), puis ces 30 € supprimés ; le même jour, une autre séance payée d'avance.
  const w = remove(log(take(tom(UNIT), { key: "avance", amount: 30 }), DAY)), again = take(w, { key: "avance", amount: 55 }), p = bill(again).payments.at(-1);
  assert.deepEqual([pays(w), due(again), E.correctionOf(cl(again), p, 5500).was], [[`${DAY} 25 en_attente Séance du 21 déc. (reste)`], 25, 0]);
  assert.equal(due(E.editPayment(again, { clientId: "tom", paymentId: p.id, amount: 60 }, T(DAY, 22))), 25);
});

test("RC-10 : une séance d'avance supprimée, corrigée ou remise en attente : la prochaine séance le sait", () => {
  const w = take(tom(UNIT), { key: "avance", amount: 55 }), id = bill(w).payments[0].id, t = T(DAY, 21);
  assert.deepEqual(asks(w), ["Il sort de tes revenus et de l'export. Sa prochaine séance sera demandée.", ""]);
  assert.equal(due(log(remove(w), "2026-12-23"), "2026-12-23"), 55);
  const less = E.editPayment(w, { clientId: "tom", paymentId: id, amount: 40 }, t);
  assert.deepEqual([due(less), due(log(less, "2026-12-23"), "2026-12-23")], [0, 15]);
  // Pas encore reçue : la séance prend ce paiement-là, elle n'en crée pas un deuxième.
  const wait = E.editPayment(w, { clientId: "tom", paymentId: id, status: "en_attente" }, t);
  assert.deepEqual([pays(log(wait, "2026-12-23")), due(log(wait, "2026-12-23"), "2026-12-23")], [["2026-12-23 55 en_attente Séance du 23 déc."], 55]);
  // Pas reçue et pas encore faite : rien n'est dû, donc jamais « en retard », ni dans la file, ni dans Activité ; faite, elle l'est.
  const lateIn = (/** @type {World} */ x, /** @type {string} */ day) => [E.queue(x, T(day, 9), { all: true }).some(c => c.type === "activite" && /en retard/.test(c.title)), activityOf(x, T(day, 9)).late.length];
  assert.deepEqual(lateIn(wait, "2027-01-08"), [false, 0]);
  assert.deepEqual(lateIn(log(wait, "2026-12-23"), "2027-01-08"), [true, 1]);
});

/* ================= RC-07 : un signe grave d'abord ================= */

test("RC-07 : malaise pas encore vu : ni la file, ni Activité, ni WhatsApp n'envoient de rappel d'argent ; vu, il repart", () => {
  const w = live(tom({ ...MONTH }, { format: "distance" }), "2026-12-09", DAY), t = T(DAY, 10), now = t + 60000;
  const card = () => /** @type {any} */ (E.queue(w, t, { all: true }).find(c => c.ref && c.ref.kind === "paiement"));
  const target = /** @type {any} */ (targetOfCard(w, card(), t));
  const ill = E.reportAlert(w, { clientId: "tom", kind: "malaise", id: "a1" }, t);
  assert.equal(E.careFirst(ill, cl(ill), now), "Tom a signalé un malaise : prends d'abord des nouvelles.");
  assert.equal(E.careFirst(ill, cl(ill), T("2026-12-22")), "Tom a signalé un malaise hier : prends d'abord des nouvelles.");
  assert.equal(sendRemind(ill, { ...target, client: cl(ill) }, "Salut Tom, ton règlement ?", now), ill, "la feuille ouverte avant n'envoie plus rien");
  assert.equal(E.resolveCard(ill, card().id, "relancer", now, { text: "Salut" }), ill);
  assert.equal(E.careFirst(ill, cl(ill), T("2026-12-31")), "Tom a signalé un malaise le 21 déc. : prends d'abord des nouvelles.");
  const seen = E.cardDone(ill, { cardId: "c-sec-alert-a1", how: "vu" }, now);
  assert.equal(E.careFirst(seen, cl(seen), now), "");
  const sent = sendRemind(seen, { ...target, client: cl(seen) }, "Salut Tom, ton règlement ?", now);
  assert.equal(sent.messages.at(-1)?.text, "Salut Tom, ton règlement ?");
  assert.notEqual(markRemindedOutside(seen, { ...target, client: cl(seen) }, now), seen);
  assert.equal(E.careFirst(w, cl(w), t), "", "sans alerte : rien n'empêche");
});

/* ================= RC-08 : pas notée, puis pause ou fin ================= */

const FRI = "2026-12-18", CARD = `c-act-abs-tom-${FRI}`;
/** Séances de Tom qui attendent une réponse. @param {World} w @param {string} day */
const wait = (w, day) => E.unnotedOpen(E.syncWorld(w, T(day, 7)), cl(w), T(day, 9)).map(u => u.date);
/** Notées jusqu'au mercredi 16 : seul le vendredi 18 attend. @param {any} [b] */
const upTo16 = b => ["02", "04", "07", "09", "11", "14", "16"].reduce((w, d) => log(w, `2026-12-${d}`), tom(b || { ...PACK, sessionsUsed: 0 }));

test("RC-08 : séance de vendredi pas notée, puis pause de deux semaines : elle attend toujours, se note, et le délai ne court pas", async () => {
  const w = upTo16(), t = T(DAY, 10);
  assert.deepEqual(wait(w, DAY), [FRI]);
  const note = /** @type {any} */ (M.unnotedNote(w, cl(w), t));
  assert.deepEqual([note.title, sp(note.text), note.date], ["Séance de vendredi pas encore notée", "Elle n'est pas décomptée du forfait. Sans réponse, elle reste à noter dans « Aujourd'hui ». Celle d'aujourd'hui n'est pas notée non plus : si elle a eu lieu, note-la aussi.", FRI]);
  const off = E.setClientStatus(w, { clientId: "tom", status: "en_pause", until: "2027-01-04" }, t);
  // Le coach continue de noter d'autres élèves : la carte reste, le 21, le 30, et le jour de la reprise.
  let x = E.addClient(off, { firstName: "Gérard", id: "ger", format: "presentiel", templateId: "tpl-fullbody-debutant", timezone: TZ }, T("2026-12-01"));
  x = E.acceptInvite(x, { code: /** @type {any} */ (x.clients[1].invite).code }, T("2026-12-02"));
  x = E.logSessionForClient(x, { clientId: "ger", date: "2026-12-22" }, T("2026-12-22", 20));
  for (const day of [DAY, "2026-12-30", "2027-01-04"]) assert.deepEqual([day, wait(x, day)], [day, [FRI]]);
  const card = /** @type {any} */ (E.queue(E.syncWorld(x, T("2026-12-30", 7)), T("2026-12-30"), { split: true }).find(c => c.id === CARD));
  assert.deepEqual(card.actions.map((/** @type {any} */ a) => a.id), ["noter", "decompter", "pas_la"]);
  // Notée pendant la pause : une séance de moins au forfait. Décomptée, ou « Pas eu lieu » : la carte répond aussi.
  const noted = E.logSessionForClient(off, { clientId: "tom", date: FRI, id: "late" }, T("2026-12-23"));
  assert.deepEqual([count(off), count(noted), wait(noted, "2026-12-23")], ["7/10", "8/10", []]);
  assert.equal(count(E.resolveCard(off, CARD, "decompter", T("2026-12-23"))), "8/10");
  assert.equal(count(E.resolveCard(off, CARD, "pas_la", T("2026-12-23"))), "7/10");
  // Après la reprise, « Autre jour » la propose encore, au-delà des deux semaines ; une semaine de suivi plus tard, c'est fini.
  const back = E.setClientStatus(x, { clientId: "tom", status: "actif" }, T("2027-01-04", 10)), days = loggableDays(back, cl(back), T("2027-01-04", 11));
  assert.deepEqual([days.at(-1)?.date, days.at(-1)?.absent, lastUnnoted(back, cl(back), T("2027-01-04", 11))], [FRI, true, FRI]);
  assert.deepEqual([wait(back, "2027-01-08").includes(FRI), wait(back, "2027-01-13").includes(FRI)], [true, false]);
  // Rien n'est inventé pour les jours de pause.
  assert.deepEqual(unnotedOf(back, cl(back), T("2027-01-05")).map(u => u.date).filter(d => d > FRI && d < "2027-01-04"), []);
  await undone(w, y => E.setClientStatus(y, { clientId: "tom", status: "en_pause" }, t));
});

test("RC-08 : suivi terminé avec une séance pas notée : elle se note ou se facture encore, à son jour, avec la bonne séance", () => {
  const w = upTo16(UNIT), t = T("2026-12-19", 10), end = E.setClientStatus(w, { clientId: "tom", status: "termine" }, t);
  const before = E.unnotedOpen(w, cl(w), t);
  assert.deepEqual([before.map(u => u.date), E.unnotedOpen(end, cl(end), t)], [[FRI], before], "le geste ne fait ni partir ni revenir une séance");
  const now = T("2026-12-28");
  assert.deepEqual(E.queue(E.syncWorld(end, now), now, { split: true }).filter(c => c.ref && c.ref.kind === "absence").map(c => c.id), [CARD]);
  const n = E.logSessionForClient(end, { clientId: "tom", date: FRI, id: "late" }, now);
  assert.equal(pays(n).at(-1), `${FRI} 55 en_attente Séance du 18 déc.`);
  assert.equal(E.resolveCard(end, CARD, "decompter", now).clients[0].billing.payments.length, 8);
  // « Pas eu lieu », puis « Remettre » : la question se repose, rien n'a été facturé.
  const none = E.resolveCard(end, CARD, "pas_la", now), again = E.cardBack(none, { cardId: CARD }, now + 60000);
  assert.deepEqual([E.unnotedOpen(none, cl(none), now), E.unnotedOpen(again, cl(again), now).map(u => u.date), due(again), due(end)], [[], [FRI], 385, 385]);
  // Arrêt demandé par l'élève : la même règle, et la séance du jour aussi (personne ne l'a demandée au coach).
  const left = E.leaveCoach({ ...w, me: { clientId: "tom" } }, { clientId: "tom" }, t);
  assert.deepEqual(E.unnotedOpen(left, cl(left), now).map(u => u.date), [FRI]);
  const onDay = E.leaveCoach({ ...w, me: { clientId: "tom" } }, { clientId: "tom" }, T(DAY, 14));
  assert.deepEqual([E.unnotedOpen(onDay, cl(onDay), T(DAY, 15)).map(u => u.date), E.unnotedOpen(onDay, cl(onDay), now).map(u => u.date)], [[FRI], [FRI, DAY]]);
  // Cinq semaines au plus : au-delà, la séance ne se note plus.
  assert.deepEqual(E.unnotedOpen(end, cl(end), T("2027-01-23")), []);
  // Séance arrêtée en route par l'élève, jamais comptée : la fin du suivi ne la fait pas oublier.
  let s = E.startSession(tom(UNIT, { format: "distance" }), { clientId: "tom", id: "l1" }, T(DAY, 18));
  const it = /** @type {any} */ (E.todayFor(s, "tom", T(DAY, 18))).items.find((/** @type {any} */ i) => i.sets.length && i.exerciseId && i.unit !== "sec");
  s = E.reportAlert(E.logSets(s, { clientId: "tom", sets: [{ itemId: it.itemId, exerciseId: it.exerciseId, reps: 8, at: T(DAY, 18, 5) }] }, T(DAY, 18, 6)), { clientId: "tom", kind: "malaise", id: "a1" }, T(DAY, 18, 8));
  const over = E.setClientStatus(s, { clientId: "tom", status: "termine" }, T("2026-12-22"));
  assert.deepEqual(E.uncountedSessions(over, cl(over), "2026-12-22").map(u => u.log.id), ["l1"]);
});

test("RC-08 : nouveau programme « maintenant » : la séance d'avant attend toujours, avec le programme de ce jour-là", async () => {
  const w = upTo16(), t = T(DAY, 10), before = E.unnotedOpen(w, cl(w), t);
  const next = E.assignProgram(w, { clientIds: ["tom"], templateId: "tpl-haut-bas" }, t);
  assert.notEqual(E.programFor(next, "tom")?.id, E.programFor(w, "tom")?.id);
  assert.deepEqual(E.unnotedOpen(next, cl(next), t), before);
  assert.deepEqual([wait(next, "2026-12-23").includes(FRI), loggableDays(next, cl(next), t).find(d => d.date === FRI)?.absent], [true, true]);
  // Notée : c'est la séance prévue ce jour-là, et le forfait la compte.
  const noted = E.logSessionForClient(next, { clientId: "tom", date: FRI, sessionId: before[0].sessionId, id: "late" }, t);
  assert.deepEqual([count(noted), E.daysOf(noted, "tom")[FRI].sessions?.[0].name, wait(noted, "2026-12-22").includes(FRI)], ["8/10", before[0].name, false]);
  await undone(w, x => E.assignProgram(x, { clientIds: ["tom"], templateId: "tpl-haut-bas" }, t));
});

test("RC-08 : la séance d'aujourd'hui, avant une pause : demandée seulement si elle était prévue et pas notée", () => {
  const w = upTo16(), fri = E.resolveCard(w, CARD, "pas_la", T("2026-12-19"));
  assert.deepEqual(E.todayUnnoted(fri, cl(fri), T(DAY, 20))?.date, DAY);
  assert.deepEqual([M.unnotedNote(fri, cl(fri), T(DAY, 20))?.title, M.unnotedNote(fri, cl(fri), T(DAY, 20))?.n, M.stillUnnoted(M.unnotedNote(fri, cl(fri), T(DAY, 20)))], ["La séance d'aujourd'hui n'est pas notée", 0, ""]);
  const done = log(fri, DAY);
  assert.deepEqual([E.todayUnnoted(done, cl(done), T(DAY, 20)), M.unnotedNote(done, cl(done), T(DAY, 20))], [null, null]);
  assert.equal(E.todayUnnoted(fri, cl(fri), T("2026-12-22")), null, "mardi : rien de prévu");
  const far = tom({ ...PACK, sessionsUsed: 0 }, { format: "distance" });
  assert.equal(M.unnotedNote(far, cl(far), T(DAY, 20)), null, "à distance : l'élève note lui-même");
});

/* ================= RC-09 : payé, pas encore fait ================= */

test("RC-09 : trois mois payés d'avance, sept séances restantes, une séance d'avance : dits avant de terminer ou de changer de formule", () => {
  const t = T(DAY, 10), said = (/** @type {World} */ w, at = t) => sp(E.prepaidText(E.prepaidOf(cl(w), at)));
  const three = take(tom({ ...MONTH, nextDue: "2026-12-28" }), { key: "ech:2026-12-28", amount: 450, spill: true });
  assert.equal(said(three), "Déjà payé, pas encore fait : 3 mois (450 €).");
  assert.equal(said(live(three, DAY, "2026-12-28"), T("2026-12-28", 10)), "Déjà payé, pas encore fait : 2 mois (300 €).", "le mois commencé n'en est plus");
  assert.equal(said(take(live(tom(MONTH), "2026-12-09", DAY), { key: "tout", amount: 150 })), "", "le mois en cours");
  const seven = tom({ ...PACK, sessionsUsed: 3 });
  assert.equal(said(seven), "Déjà payé, pas encore fait : 7 séances de son forfait (315 €).");
  const unpaid = E.renewForfait(tom({ ...PACK, sessionsUsed: 10 }), { clientId: "tom", payment: "en_attente" }, t);
  assert.equal(said(unpaid), "Il reste 10 séances à son forfait, et 450 € à payer.");
  assert.equal(said(take(tom(UNIT), { key: "avance", amount: 110, spill: true })), "Déjà payé, pas encore fait : 2 séances (110 €).");
  // Séance payée puis retirée, jamais refaite : cet argent aussi est à voir. Comptée comme absence : non.
  assert.equal(said(drop(take(log(tom(UNIT), DAY), { key: `pay_s_${DAY}`, amount: 55 }), DAY)), "Déjà payé, pas encore fait : 1 séance (55 €).");
  assert.equal(said(tom(PACK)), "");
  // Une fois terminé, ou la formule changée, la fiche le garde écrit ; avant, elle n'a rien à dire.
  const kept = (/** @type {World} */ w) => sp(E.prepaidText(E.strandedOf(cl(w), t)));
  assert.deepEqual([kept(three), kept(seven)], ["", ""]);
  assert.equal(kept(E.setClientStatus(three, { clientId: "tom", status: "termine" }, t)), "Déjà payé, pas encore fait : 3 mois (450 €).");
  assert.equal(kept(E.setBilling(three, { clientId: "tom", formula: "seance", price: 55, nextDue: null }, t)), "Déjà payé, pas encore fait : 3 mois (450 €).");
  // L'élève arrête de lui-même : sa carte le dit au coach.
  const card = /** @type {any} */ (E.queue(E.leaveCoach({ ...three, me: { clientId: "tom" } }, { clientId: "tom" }, t), t + 1000, { all: true }).find(c => c.ref && c.ref.kind === "depart"));
  assert.match(sp(card.why), /Déjà payé, pas encore fait : 3 mois \(450 €\)\.$/);
});

test("RC-09 : un mois d'avance suspendu par la pause compte toujours ; payé en deux fois, c'est un seul mois", () => {
  const part = take(tom({ ...MONTH, nextDue: "2026-12-28" }), { key: "ech:2026-12-28", amount: 100 });
  const both = take(part, { key: bill(part).payments[1].id, amount: 50 });
  assert.deepEqual(E.prepaidOf(cl(both), T(DAY))?.months, { n: 1, cents: 15000 });
  const off = live(E.setClientStatus(both, { clientId: "tom", status: "en_pause" }, T(DAY, 21)), "2026-12-22", "2027-01-10");
  assert.deepEqual(E.prepaidOf(cl(off), T("2027-01-10"))?.months, { n: 1, cents: 15000 });
});

/* ================= RC-11 : Activité dit comme la fiche ================= */

test("RC-11 : 13 séances sur 10 : « Forfait dépassé », et ses 135 € sont dans l'attendu ; réglées ou offertes, non", () => {
  const t = T(DAY, 10), w = tom(PACK), at = (/** @type {World} */ x) => { const a = activityOf(x, t), r = /** @type {any} */ (a.rows.find(y => y.client.id === "tom")); return [a.expected / 100, a.overTotal / 100, payBadge(r, a.today)?.label]; };
  assert.deepEqual(at(w), [135, 135, "Forfait dépassé"]);
  assert.equal(due(w), 135, "le montant d'« Ajouter un paiement »");
  // Payées : plus rien n'est dû. Mais ses trois séances de la semaine avec le coach ne sont pas notées : jamais « À jour » (V5C-01, V5C-05).
  assert.deepEqual(at(take(w, { key: "au_dela", amount: 135 })).map(x => (typeof x === "string" ? sp(x) : x)), [0, 0, "3 séances à noter"]);
  assert.deepEqual(at(E.billOver(w, { clientId: "tom" }, t)), [135, 0, "En attente"], "facturées : demandées une seule fois");
  assert.deepEqual(at(E.billOver(w, { clientId: "tom", offer: true }, t)).slice(0, 2), [0, 0]);
  // En pause : toujours dues, toujours dites.
  assert.equal(at(E.setClientStatus(w, { clientId: "tom", status: "en_pause" }, t))[2], "Forfait dépassé");
  const three = E.setClientStatus(take(tom({ ...MONTH, nextDue: "2026-12-28" }), { key: "ech:2026-12-28", amount: 450, spill: true }), { clientId: "tom", status: "termine" }, t);
  assert.equal(at(three)[2], "Payé d'avance", "suivi terminé : la pastille de sa fiche");
});

/* ================= Tous les gestes, au hasard ================= */

/** Centimes. @param {unknown} v */
const C = v => Math.round(Number(v || 0) * 100);
/**
 * Les séances de Tom, chacune avec ses paiements, relues sans le moteur : faite, absence facturée, payée ou demandée d'avance, ou
 * retirée après avoir été payée. @param {World} w @returns {Map<string, any[]>}
 */
function bySession(w) {
  const l = bill(w).payments, out = new Map();
  /** Le premier paiement de la suite, même supprimé. @param {any} p */
  const root = p => { let r = p; for (let i = 0; r.restOf && i < 60; i++) { const up = l.find((/** @type {any} */ q) => q.id === r.restOf); if (!up) return r.restOf; r = up; } return r.id; };
  for (const p of l) {
    const k = p.logId ? `séance ${p.logId}` : p.kept ? `retirée le ${p.of}` : p.kind === "absence" ? `absence du ${p.of}` : p.ahead ? `d'avance ${root(p)}` : `à part ${p.id}`;
    out.set(k, [...(out.get(k) || []), p]);
  }
  return out;
}
/** Déjà payé, et réclamé (en attente, ou gardé pour plus tard). @param {any[]} g */
const money = g => ({ paid: g.reduce((n, p) => n + (p.status === "paye" ? C(p.amount) : 0), 0), asked: g.reduce((n, p) => n + (p.status === "paye" ? C(p.owing) : C(p.amount)), 0) });
/**
 * « Le total réclamé pour une séance ne dépasse jamais son prix » (VC-02, VC-03) : payée en plusieurs fois, c'est UNE séance. Et ce qui
 * lui manque n'est jamais en retard avant qu'elle soit faite, même des mois après. Payée d'avance, elle n'a pas d'échéance : son jour
 * est celui où l'argent est arrivé.
 * @param {World} w @param {string} day @param {() => string} say
 */
function neverMore(w, day, say) {
  const far = addDays(day, 70);
  for (const [k, g] of bySession(w)) {
    const { paid, asked } = money(g);
    assert.ok(asked <= Math.max(0, 5500 - paid), `${k} : ${paid / 100} € payés, ${asked / 100} € réclamés pour une séance à 55 €. ${say()}`);
    for (const p of g.filter(q => q.ahead && !q.logId && !q.of)) {
      assert.ok(!isLate(p, far), `${k} : « ${p.label} » en retard avant la séance. ${say()}`);
      if (p.status === "paye") assert.equal(p.date, p.paidOn, `${k} : « ${p.label} », une échéance qui n'existe pas. ${say()}`);
    }
  }
}
/**
 * Un geste sur une séance d'avance, ou sur la place d'une séance dans la semaine (null : ce geste n'en est pas un) : l'élève en fait
 * une dans son app (`train`), change la sienne de jour (`move`) ou la retire (`undo`) ; payée d'avance en partie (`aheadpart`), complétée
 * (`rest`), remise en attente (`unpaid`). @param {World} x @param {string} act @param {string} day @param {number} now @param {() => number} R
 */
function step(x, act, day, now, R) {
  const c = cl(x), pick = (/** @type {any[]} */ l) => l[Math.floor(R() * l.length)], mine = () => E.sessionList(E.daysOf(x, "tom"), 9, E.programFor(x, "tom")).filter(z => z.log.by !== "coach");
  if (act === "train") return logsDone(x, day) ? x : train(x, day);
  if (act === "undo") { const z = pick(mine()); return z ? E.dropPastSession(x, { clientId: "tom", date: z.date, logId: z.log.id }, now) : x; }
  if (act === "move") {
    const z = pick(mine()), to = z && pick(E.moveLogDays(x, "tom", z.date, z.log.id, now));
    if (!to) return x;
    const y = E.movePastSession(x, { clientId: "tom", date: z.date, logId: z.log.id, to }, now), was = E.sessionCharge(c, z.log, z.date), is = E.sessionCharge(cl(y), z.log, to);
    if (y !== x && was && was.paid) assert.deepEqual([is && is.amount, is && is.cashed], [was.amount, was.cashed], `${z.date} → ${to} : son argent la suit, ni plus ni moins`);
    return y;
  }
  if (act === "aheadpart") { const l = E.dueItems(c, day), k = l[l.length - 1]; return k ? take(x, { key: k.key, amount: 1 + Math.floor(R() * (k.cents / 100 - 1)) }, day) : x; }
  if (act === "rest") { const k = E.dueItems(c, day).find(i => i.ahead && i.paid); return k ? take(x, { key: k.key, amount: R() < 0.5 ? k.cents / 100 : 1 + Math.floor(R() * (k.cents / 100 - 1)) }, day) : x; }
  if (act === "unpaid") { const p = pick(E.paymentsOf(c).filter(q => q.status === "paye")); return p ? E.editPayment(x, { clientId: "tom", paymentId: p.id, status: "en_attente" }, now) : x; }
  return null;
}
/** Une séance est-elle déjà faite, ou en cours, ce jour-là ? @param {World} w @param {string} day */
const logsDone = (w, day) => ((E.daysOf(w, "tom")[day] || {}).sessions || []).length > 0;

test("gestes au hasard, à la séance et au forfait : ce que la feuille annonce est ce qui est fait, l'encaissé ne bouge jamais seul, et une séance ne réclame jamais plus que son prix", () => {
  for (let s = 1; s <= 36; s++) {
    let r = s * 7919;
    const R = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; }, pick = (/** @type {any[]} */ l) => l[Math.floor(R() * l.length)];
    // Deux élèves à la séance pour un au forfait : c'est là que l'argent d'avance se joue.
    let w = s % 3 ? tom(UNIT) : tom({ formula: "forfait", price: 96, sessionsTotal: 2, sessionsUsed: 1 });
    /** @type {string[]} */
    const said = [];
    for (let d = 0; d < 28; d++) {
      w = E.syncWorld(w, T(addDays(DAY, d), 7));
      const day = addDays(DAY, d), now = T(day, 20), c = cl(w), open = due(w, day), had = C(cashed(w));
      const act = pick(["log", "past", "drop", "part", "paid", "ahead", "edit", "edit", "del", "abs", "back", "train", "train", "move", "move", "undo", "aheadpart", "aheadpart", "rest", "unpaid"]);
      let x = w;
      if (act === "log" || act === "past") {
        const date = act === "log" ? day : addDays(day, -1 - Math.floor(R() * 6)), ch = E.absenceCharge(c, date), got = !ch && E.receivedOn(c, date), unit = bill(w).formula === "seance";
        x = E.logSessionForClient(w, { clientId: "tom", date }, now);
        if (x !== w && unit) assert.equal(C(due(x, day)) - C(due(w, day)), ch ? (ch.payments.some(p => p.kept) ? C(ch.left) : ch.paid ? 0 : 5500 - C(ch.amount)) : got ? C(got.left) : 5500, `${s} ${day} ${act}`);
      } else if (act === "drop") {
        const l = E.sessionList(E.daysOf(w, "tom"), 9, E.programFor(w, "tom")).filter(z => z.log.by === "coach");
        if (l.length) {
          const z = pick(l);
          x = drop(w, z.date, z.log.id, day);
          const y = E.logSessionForClient(x, { clientId: "tom", date: z.date }, T(day, 22));
          if (E.sessionCharge(c, z.log, z.date)?.cashed) assert.deepEqual([C(due(y, day)), C(cashed(y))], [C(due(w, day)), had], `${s} ${day} retirée puis renotée`);
        }
      } else if (act === "part" || act === "paid" || act === "ahead") {
        const k = pick(E.dueItems(c, day));
        if (k) x = take(w, { key: k.key, amount: act === "part" ? Math.max(1, Math.round(k.cents / 220)) : act === "ahead" ? k.cents / 50 : k.cents / 100, spill: act === "ahead" }, day);
      } else if (act === "edit" || act === "del") {
        const p = pick(E.paymentsOf(c).filter(q => q.status === "paye"));
        if (p && act === "edit") {
          const n = 1 + Math.floor(R() * p.amount * 1.5), said = M.correctionText(c, p, C(n));
          x = E.editPayment(w, { clientId: "tom", paymentId: p.id, amount: n }, now);
          const q = /** @type {any} */ (E.paymentsOf(cl(x)).find(z => z.id === p.id));
          if (x !== w) assert.equal(E.correctionOf(cl(x), q, C(q.amount)).was, said.usual ? said.left : 0, `${s} ${day} ${p.amount} → ${n}`);
        } else if (p) {
          const f = E.removalOf(c, p), was = C(due(w, day));
          x = E.removePayment(w, { clientId: "tom", paymentId: p.id }, now);
          if (f.fate === "perdu") assert.equal(C(due(x, day)), was, `${s} ${day} supprimé : ${sp(M.deleteText(c, p))}`);
          if (f.fate === "au_dela") assert.equal(C(due(x, day)), was - C(f.rest) + 4800 * f.due, `${s} ${day} supprimé : ${sp(M.deleteText(c, p))}`);
        }
      } else if (act === "abs") {
        const z = E.queue(w, now, { split: true }).find(q => q.ref && q.ref.kind === "absence");
        if (z) x = E.resolveCard(w, z.id, "decompter", now);
      } else if (act === "back") {
        const z = E.board(w, now, { split: true }).seen.find(q => q.ref && q.ref.kind === "absence");
        if (z) x = E.cardBack(w, { cardId: z.id }, now);
      } else x = step(w, act, day, now, R) || w;
      if (["log", "past", "drop", "abs", "back", "train", "move", "undo"].includes(act)) assert.equal(C(cashed(x)), had, `${s} ${day} ${act} : l'encaissé ne bouge pas`);
      said.push(`${day.slice(5)} ${act}`);
      if (bill(w).formula === "seance") neverMore(x, day, () => `Graine ${s} : ${said.slice(-8).join(", ")}\n${pays(w).join("\n")}\n→\n${pays(x).join("\n")}`);
      w = E.syncWorld(x, now);
      assert.equal(E.syncWorld(w, now), w, `${s} ${day} ${act} : rien de plus au passage suivant`);
      const csv = paymentRows(w, now, "élève", { year: "tout" }).slice(1);
      assert.equal(C(csv.filter(l => l[5] === "Payé").reduce((n, l) => n + Number(l[4]), 0)), C(cashed(w)), "CSV : payé = fiche");
      assert.ok(open >= 0);
    }
  }
});

test("à la séance, sans toucher aux montants : payé, dû et gardé font toujours le prix de chaque séance, d'avance, faite, retirée ou déplacée, dans tous les ordres", () => {
  const sum = (/** @type {any[]} */ l) => l.reduce((n, p) => n + C(p.amount), 0);
  for (let s = 1; s <= 30; s++) {
    let r = s * 104729;
    const R = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; }, pick = (/** @type {any[]} */ l) => l[Math.floor(R() * l.length)];
    let w = tom(UNIT, { format: s % 2 ? "presentiel" : "distance" });
    /** @type {string[]} */
    const said = [];
    for (let i = 0; i < 60; i++) {
      const day = addDays(DAY, Math.floor(i / 3)), now = T(day, 8 + (i % 3) * 5), c = cl(w), act = pick(["log", "past", "past", "drop", "drop", "part", "paid", "ahead", "abs", "back", "pas_la", "unpaid", "unpaid", "pause", "resume", "train", "move", "move", "undo", "aheadpart", "aheadpart", "rest"]);
      let x = E.syncWorld(w, T(day, 7));
      if (act === "log" || act === "past") x = E.logSessionForClient(x, { clientId: "tom", date: act === "log" ? day : addDays(day, -1 - Math.floor(R() * 8)) }, now);
      else if (act === "drop") { const l = E.sessionList(E.daysOf(x, "tom"), 9, E.programFor(x, "tom")).filter(z => z.log.by === "coach"); if (l.length) { const z = pick(l); x = drop(x, z.date, z.log.id, day); } }
      else if (act === "part" || act === "paid" || act === "ahead") { const l = E.dueItems(c, day), k = act === "ahead" ? l[l.length - 1] : pick(l); x = take(x, { key: k.key, amount: act === "part" ? Math.max(1, Math.round(k.cents / 230)) : k.cents / 100 }, day); }
      else if (act === "abs" || act === "pas_la") { const z = E.queue(x, now, { split: true }).find(q => q.ref && q.ref.kind === "absence"); if (z) x = E.resolveCard(x, z.id, act === "abs" ? "decompter" : "pas_la", now); }
      else if (act === "back") { const z = E.board(x, now, { split: true }).seen.find(q => q.ref && q.ref.kind === "absence"); if (z) x = E.cardBack(x, { cardId: z.id }, now); }
      else if (act === "pause" || act === "resume") x = E.setClientStatus(x, { clientId: "tom", status: act === "pause" ? "en_pause" : "actif" }, now);
      else x = step(x, act, day, act === "train" ? T(day, 18) : now, R) || x;
      const before = w;
      w = E.syncWorld(x, act === "train" ? T(day, 21) : now);
      said.push(`${day.slice(5)} ${act}`);
      const say = () => `Graine ${s} : ${said.slice(-8).join(", ")}\n${pays(before).join("\n")}\n→\n${pays(w).join("\n")}`;
      neverMore(w, day, say);
      // Ni plus, ni moins : ce qui est payé et ce qui est encore demandé, ou gardé pour elle, font son prix, en un seul reste.
      const all = bySession(w), k = cl(w), l = E.paymentsOf(k), paid = l.filter(p => p.status === "paye");
      for (const [name, g] of all) {
        const { paid: got, asked } = money(g);
        assert.equal(got + asked, 5500, `${name} : ${got / 100} € payés, ${asked / 100} € réclamés. ${say()}`);
        assert.ok(g.filter(p => p.status !== "paye").length <= 1, `${name} : deux restes pour une séance. ${say()}`);
      }
      // Autant de séances d'avance que la fiche en compte : payée en deux fois, une seule.
      assert.equal(E.waitingSessions(k).length, [...all.keys()].filter(n => /^(?:retirée|d'avance)/.test(n)).length, say());
      if (!["part", "paid", "ahead", "unpaid", "aheadpart", "rest"].includes(act)) assert.equal(sum(paid), sum(E.paymentsOf(c).filter(p => p.status === "paye")), `${act} : l'encaissé ne bouge pas. ${say()}`);
    }
  }
});
