// Activité du coach : chiffres d'argent calculés depuis le monde (src/views/coach/activity-data.js). Pur, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { toCSV } from "../../src/lib/csv.js";
import {
  addMonths, monthEnd, monthLabel, monthShort, frDate, isLate, statusOf, daysLate, forfaitOf, activityOf, paymentRows, slug, cents,
  THRESHOLDS, projectionOf, aroundText, revenueBefore, payStatusText, amountDoubt, methodPhrase, paymentYears, sessionsDone,
} from "../../src/views/coach/activity-data.js";

const TZ = "Europe/Paris";
const TODAY = "2026-12-20";
const NOW = tsAt(TODAY, 10, 0, TZ);

/** @param {string} id @param {string} date @param {number} amount @param {'paye'|'en_attente'|'en_retard'} status */
const pay = (id, date, amount, status = "paye") => ({ id, date, amount, status, label: `Paiement ${id}` });
/** @param {any} o */
function client(o) {
  return {
    hue: 200, birthYear: 1990, sex: "F", level: "complet", goal: { type: "remise_en_forme", label: "Forme" }, since: "2026-01-10",
    timezone: TZ, status: "actif", programId: "", consent: { seances: true, forme: true, corps: true, nutrition: true, photos: false, cycle: "rien", grantedAt: 0 },
    health: { answers: {}, date: "", flagged: false, zones: [] }, notes: [], tags: [], weekly: { day: 1 }, ...o,
  };
}
function world() {
  return {
    v: 1, ns: "demo", createdAt: 0,
    coach: { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#6D5BFF" }, word: "élève", rules: { ...E.DEFAULT_RULES } },
    clients: [
      client({ id: "a", firstName: "Alice", lastName: "Aubert", billing: { formula: "mensuel", price: 120, start: "2026-01-01", nextDue: "2027-01-01",
        payments: [pay("a10", "2026-10-01", 120), pay("a11", "2026-11-01", 120), pay("a12", "2026-12-01", 120)] } }),
      client({ id: "b", firstName: "Bruno", lastName: "Bel", billing: { formula: "mensuel", price: 90, start: "2026-01-01", nextDue: "2027-01-05",
        payments: [pay("b11", "2026-11-05", 90), pay("b12", "2026-12-05", 90, "en_attente")] } }),
      client({ id: "c", firstName: "Chloé", lastName: "Caron", billing: { formula: "forfait", price: 450, start: "2026-11-20", sessionsTotal: 10, sessionsUsed: 8,
        payments: [pay("c11", "2026-11-20", 450)] } }),
      client({ id: "d", firstName: "David", lastName: "Dupuis", billing: { formula: "seance", price: 50, start: "2026-06-01",
        payments: [pay("d1", "2026-12-10", 50), pay("d2", "2026-12-18", 50, "en_attente")] } }),
      client({ id: "e", firstName: "Emma", lastName: "Petit", status: "termine", billing: { formula: "mensuel", price: 80, start: "2025-01-01",
        payments: [pay("e1", "2025-11-01", 80)] } }),
      client({ id: "f", firstName: "Farid", lastName: "Fort", since: "2026-12-15", billing: { formula: "mensuel", price: 100, start: "2026-12-15", nextDue: "2026-12-28", payments: [] } }),
    ],
    programs: [], days: {
      a: { "2026-12-02": { date: "2026-12-02", sessions: [{ id: "l1", status: "faite" }, { id: "l2", status: "manquee" }] }, "2026-11-10": { date: "2026-11-10", sessions: [{ id: "l3", status: "faite" }] } },
      b: { "2026-12-19": { date: "2026-12-19", sessions: [{ id: "l4", status: "faite" }] }, "2026-11-25": { date: "2026-11-25", sessions: [{ id: "l5", status: "faite" }] } },
    },
    messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "a" },
  };
}

test("mois : calculs et libellés", () => {
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.equal(addMonths("2026-07", -6), "2026-01");
  assert.equal(addMonths("2026-07", -7), "2025-12");
  assert.equal(monthEnd("2026-02"), "2026-02-28");
  assert.equal(monthEnd("2028-02"), "2028-02-29");
  assert.equal(monthLabel("2026-12"), "Décembre 2026");
  assert.equal(monthShort("2026-02"), "févr.");
  assert.equal(frDate("2026-12-05"), "05/12/2026");
  assert.equal(slug("Élan"), "elan");
  assert.equal(cents(12.345), 1235);
  assert.equal(cents(-3), 0);
  assert.equal(cents(NaN), 0);
});

test("retards : même règle que la file « À traiter »", () => {
  assert.equal(isLate(pay("x", "2026-12-13", 10, "en_attente"), TODAY), false, "7 jours : pas encore");
  assert.equal(isLate(pay("x", "2026-12-12", 10, "en_attente"), TODAY), true, "8 jours : en retard");
  assert.equal(isLate(pay("x", "2026-12-19", 10, "en_retard"), TODAY), true, "marqué en retard");
  assert.equal(isLate(pay("x", "2026-01-01", 10, "paye"), TODAY), false);
  assert.equal(statusOf(pay("x", "2026-12-01", 10, "en_attente"), TODAY), "en_retard");
  assert.equal(daysLate(pay("x", "2026-12-08", 10, "en_attente"), TODAY), 12);
  // Un paiement en retard d'après la règle doit aussi avoir sa carte dans la file du moteur.
  const w = world();
  const cards = E.queue(/** @type {any} */ (w), NOW, { all: true }).filter(c => c.type === "activite" && c.ref.kind === "paiement");
  assert.deepEqual(cards.map(c => c.ref.paymentId), ["b12"]);
});

test("forfait : restant, fin estimée, « bientôt fini »", () => {
  const w = /** @type {any} */ (world());
  const f = forfaitOf(w, w.clients[2], TODAY);
  assert.ok(f);
  assert.equal(f.used, 8);
  assert.equal(f.total, 10);
  assert.equal(f.left, 2);
  assert.equal(f.soon, true);
  assert.equal(forfaitOf(w, w.clients[0], TODAY), null, "mensuel : pas de forfait");
  const fresh = forfaitOf(w, { ...w.clients[2], billing: { ...w.clients[2].billing, sessionsUsed: 0 } }, TODAY);
  assert.ok(fresh);
  assert.equal(fresh.soon, false, "10 séances à 2 par semaine : 5 semaines");
});

test("forfait « bientôt fini » : la file « À traiter » et l'écran Activité disent la même chose", () => {
  const w = /** @type {any} */ (world());
  for (let used = 0; used <= 12; used++) {
    const c = { ...w.clients[2], billing: { ...w.clients[2].billing, sessionsUsed: used } };
    const ww = { ...w, clients: w.clients.map((/** @type {any} */ x, /** @type {number} */ i) => (i === 2 ? c : x)) };
    const f = forfaitOf(ww, c, TODAY);
    const card = E.queue(ww, NOW, { all: true }).some(k => k.type === "activite" && k.ref.kind === "forfait" && k.clientId === c.id);
    assert.ok(f);
    assert.equal(f.soon, card, `${used} séances faites sur 10`);
  }
});

test("activité du mois : encaissé, attendu, retards, comparaison, seuils", () => {
  const a = activityOf(/** @type {any} */ (world()), NOW);
  assert.equal(a.today, TODAY);
  assert.equal(a.ym, "2026-12");
  assert.equal(a.prevTo, "2026-11-20");
  assert.equal(a.paidMonth, 17000, "120 € (Alice) + 50 € (David)");
  assert.equal(a.paidPrev, 66000, "du 1er au 20 novembre : 120 + 90 + 450");
  // Reste à encaisser : Bruno 90 € (en retard) + David 50 € (en attente) + Farid 100 € (échéance du 28, rien d'enregistré).
  assert.equal(a.expected, 24000);
  assert.equal(a.lateTotal, 9000);
  assert.deepEqual(a.late.map(l => [l.client.id, l.payment.id, l.daysLate]), [["b", "b12", 15]]);
  assert.deepEqual(a.forfaits.map(f => f.client.id), ["c"]);
  assert.equal(a.active, 5);
  assert.equal(a.activePrev, 4, "Farid est arrivé le 15 décembre");
  assert.equal(a.sessions, 2);
  assert.equal(a.sessionsPrev, 1, "la séance du 25 novembre est hors période");
  assert.deepEqual(a.months.map(m => m.ym), ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(a.months.map(m => m.paid), [0, 0, 0, 12000, 66000, 17000]);
  assert.equal(a.months[5].expected, 24000);
  assert.equal(a.ytd, 95000);
  assert.equal(a.thresholds.length, THRESHOLDS.length);
  assert.equal(a.thresholds[0].near, false);
  // Lignes : Emma (terminée, rien cette année) n'apparaît pas ; tri par nom.
  assert.deepEqual(a.rows.map(r => r.client.id), ["a", "b", "c", "d", "f"]);
  const bruno = a.rows.find(r => r.client.id === "b");
  assert.ok(bruno);
  assert.equal(bruno.status, "en_retard");
  const alice = a.rows.find(r => r.client.id === "a");
  assert.ok(alice);
  assert.equal(alice.status, "paye");
  assert.equal(alice.monthSessions, 1);
  const farid = a.rows.find(r => r.client.id === "f");
  assert.ok(farid);
  assert.equal(farid.status, null, "aucun paiement");
});

test("seuils : alerte à 80 %, dépassement", () => {
  const w = /** @type {any} */ (world());
  w.clients[0].billing.payments.push(pay("big", "2026-03-01", 30000));
  const a = activityOf(w, NOW);
  assert.equal(a.thresholds[0].near, true, "30 950 € sur 37 500 €");
  assert.equal(a.thresholds[0].passed, false);
  w.clients[0].billing.payments.push(pay("big2", "2026-04-01", 10000));
  const b = activityOf(w, NOW);
  assert.equal(b.thresholds[0].passed, true);
  assert.equal(b.thresholds[1].near, false);
});

test("fin de mois : la période comparée est bornée (31 mars → 28 février)", () => {
  const a = activityOf(/** @type {any} */ (world()), tsAt("2026-03-31", 12, 0, TZ));
  assert.equal(a.prevFrom, "2026-02-01");
  assert.equal(a.prevTo, "2026-02-28");
});

test("export CSV : livre des recettes de l'année (échéance, encaissé le), triés, statut réel", () => {
  const rows = paymentRows(/** @type {any} */ (world()), NOW, "client");
  assert.deepEqual(rows[0], ["Échéance", "Encaissé le", "Client", "Libellé", "Montant (€)", "Statut", "Mode de règlement", "Reste dû (€)"]);
  assert.equal(rows.length, 1 + 8, "8 paiements en 2026 (celui d'Emma date de 2025)");
  // Paiements notés avant `paidOn` : encaissés à leur échéance.
  assert.deepEqual(rows[1], ["01/10/2026", "01/10/2026", "Alice Aubert", "Paiement a10", 120, "Payé", "", 0]);
  const late = rows.find(r => r[3] === "Paiement b12");
  assert.ok(late);
  assert.equal(late[1], "", "pas encore encaissé : pas de date d'encaissement");
  assert.equal(late[5], "En retard");
  assert.equal(late[7], late[4], "reste dû : tout le montant");
  const waiting = rows.find(r => r[3] === "Paiement d2");
  assert.ok(waiting);
  assert.equal(waiting[5], "En attente");
  const csv = toCSV(rows);
  assert.ok(csv.startsWith("\ufeffÉchéance;Encaissé le;Client;Libellé;Montant (€);Statut;Mode de règlement;Reste dû (€)\r\n"), "BOM, « ; », fin de ligne Excel");
  assert.ok(csv.includes("01/10/2026;01/10/2026;Alice Aubert;Paiement a10;120;Payé;;0"));
});

test("encaissé : compté au jour de l'encaissement (paidOn), l'attendu et les retards restent sur l'échéance", () => {
  // Scénario de la revue : 5 janvier 2027, Thomas doit 150 € échus le 24 décembre ; « Marquer payé » ce jour-là.
  const now = tsAt("2027-01-05", 10, 0, TZ);
  const w = /** @type {any} */ (world());
  w.clients.push(client({ id: "t", firstName: "Thomas", lastName: "Roy", billing: { formula: "mensuel", price: 150, start: "2026-06-24", nextDue: "2027-01-24",
    payments: [pay("t12", "2026-12-24", 150, "en_attente")] } }));
  const before = activityOf(w, now);
  assert.deepEqual(before.late.map(l => l.payment.id), ["b12", "d2", "t12"]);
  const n = /** @type {any} */ (E.markPaid(w, { clientId: "t", paymentId: "t12" }, now));
  const p = n.clients.find((/** @type {any} */ c) => c.id === "t").billing.payments[0];
  assert.deepEqual([p.date, p.paidOn], ["2026-12-24", "2027-01-05"]);
  const after = activityOf(n, now);
  assert.equal(after.paidMonth - before.paidMonth, 15000, "« Encaissé ce mois » (janvier) : +150 €");
  assert.deepEqual(after.months.map(m => m.paid).slice(0, -1), before.months.map(m => m.paid).slice(0, -1), "la barre de décembre ne bouge pas");
  assert.equal(after.months.at(-1)?.paid, before.months.at(-1)?.paid + 15000);
  assert.equal(after.ytd - before.ytd, 15000, "chiffre d'affaires 2027 (seuils)");
  assert.deepEqual(after.late.map(l => l.payment.id), ["b12", "d2"], "Thomas n'est plus en retard");
  // Livre des recettes : dans 2027 (encaissement), plus dans 2026 (échéance).
  const r27 = paymentRows(n, now).find(r => r[3] === "Paiement t12");
  assert.deepEqual(r27, ["24/12/2026", "05/01/2027", "Thomas Roy", "Paiement t12", 150, "Payé", "", 0]);
  assert.equal(paymentRows(n, tsAt("2026-12-31", 12, 0, TZ)).some(r => r[3] === "Paiement t12"), false, "encaissé en 2027 : pas dans 2026");
  assert.ok(paymentRows(w, tsAt("2026-12-31", 12, 0, TZ)).some(r => r[3] === "Paiement t12"), "pas encore payé : dans l'année de son échéance");
});

test("encaissé d'avance ou en retard : le mois de l'encaissement, pas celui de l'échéance", () => {
  const w = /** @type {any} */ (world());
  // Alice paie le 28 novembre l'échéance du 1er décembre ; Farid paie aujourd'hui son échéance du 28 décembre.
  w.clients[0].billing.payments[2] = { ...pay("a12", "2026-12-01", 120), paidOn: "2026-11-28" };
  w.clients[5].billing.payments = [{ ...pay("f12", "2026-12-28", 100), paidOn: TODAY }];
  const a = activityOf(w, NOW);
  assert.deepEqual(a.months.map(m => m.paid), [0, 0, 0, 12000, 78000, 15000], "novembre : +120 € ; décembre : −120 € (Alice) +100 € (Farid)");
  assert.equal(a.paidMonth, 15000);
  assert.equal(a.paidPrev, 66000, "du 1er au 20 novembre : le 28 novembre n'y est pas");
  assert.equal(a.expected, 14000, "Farid a payé d'avance : reste Bruno (90 €) et David (50 €)");
  const rows = paymentRows(w, NOW);
  assert.deepEqual(rows.find(r => r[3] === "Paiement f12"), ["28/12/2026", "20/12/2026", "Farid Fort", "Paiement f12", 100, "Payé", "", 0]);
  // Tri par jour d'encaissement (sinon par échéance) : le paiement d'Alice du 1er décembre se range au 28 novembre.
  assert.deepEqual(rows.slice(1, 6).map(r => r[3]), ["Paiement a10", "Paiement a11", "Paiement b11", "Paiement c11", "Paiement a12"]);
  const days = rows.slice(1).map(r => (r[1] || r[0]).toString().split("/").reverse().join("-"));
  assert.deepEqual(days, [...days].sort(), "trié par jour d'encaissement (sinon d'échéance)");
});

test("monde vide ou abîmé : aucun plantage, aucun NaN", () => {
  const w = /** @type {any} */ ({ ...world(), clients: [client({ id: "z", firstName: "Zoé", lastName: "", billing: { formula: "forfait", price: "abc", payments: [null, { id: 3 }, pay("ok", "pas une date", 10)] } })] });
  const a = activityOf(w, NOW);
  assert.equal(a.paidMonth, 0);
  assert.equal(a.expected, 0);
  assert.equal(a.rows.length, 1);
  assert.equal(a.rows[0].price, null);
  assert.equal(a.rows[0].forfait, null);
  const empty = activityOf(/** @type {any} */ ({ ...world(), clients: [] }), NOW);
  assert.equal(empty.active, 0);
  assert.ok(Number.isFinite(empty.thresholds[1].ratio));
});

test("relance hors de l'app (WhatsApp, SMS) : notée comme une relance, liens avec le message", async () => {
  const { markRemindedOutside, remindersSent, outsideLinks, draftOf } = await import("../../src/views/coach/activity-remind.js");
  const w = /** @type {any} */ (world());
  const bruno = w.clients.find((/** @type {any} */ c) => c.id === "b");
  const payment = bruno.billing.payments.find((/** @type {any} */ p) => p.id === "b12");
  const t = /** @type {any} */ ({ kind: "paiement", client: bruno, payment, daysLate: 15 });
  assert.deepEqual(remindersSent(w, NOW), {});
  const n = markRemindedOutside(w, t, NOW);
  assert.notEqual(n, w);
  assert.deepEqual(remindersSent(n, NOW), { b12: NOW }, "« Relancé le … » comme une relance dans l'app");
  assert.equal(E.queue(n, NOW).some(c => c.type === "activite" && c.ref && c.ref.paymentId === "b12"), false, "la carte quitte la file");
  assert.equal(n.messages.length, w.messages.length, "rien d'envoyé dans le fil");
  const alice = w.clients.find((/** @type {any} */ c) => c.id === "a");
  assert.equal(markRemindedOutside(w, /** @type {any} */ ({ kind: "paiement", client: alice, payment: alice.billing.payments[0], daysLate: 0 }), NOW), w, "sans carte : même monde");
  const text = draftOf(w, t, NOW);
  const l = outsideLinks(text);
  assert.ok(l.whatsapp.startsWith("https://wa.me/?text="));
  assert.equal(decodeURIComponent(l.whatsapp.slice("https://wa.me/?text=".length)), text);
  assert.equal(decodeURIComponent(l.sms.slice("sms:?&body=".length)), text);
});

test("seuils : déjà encaissé avant l'app compté dans la jauge, alerte à 80 %", () => {
  const w = /** @type {any} */ (world());
  assert.equal(revenueBefore(w, "2026"), 0);
  const base = activityOf(w, NOW);
  assert.equal(base.before, 0);
  assert.equal(base.total, base.ytd);
  w.coach.revenueBefore = { "2026": 21000, "2025": 30000 };
  const a = activityOf(w, NOW);
  assert.equal(a.before, 2100000, "21 000 € déclarés pour 2026 (l'année 2025 ne compte pas)");
  assert.equal(a.ytd, 95000, "noté dans l'app : inchangé");
  assert.equal(a.total, 2195000);
  assert.ok(Math.abs(a.thresholds[0].ratio - 21950 / 37500) < 1e-9, "jauge = avant + dans l'app");
  assert.equal(a.thresholds[0].near, false);
  w.coach.revenueBefore = { "2026": 29000 };
  assert.equal(activityOf(w, NOW).thresholds[0].near, false, "29 950 € sur 37 500 € : 79,9 %");
  w.coach.revenueBefore = { "2026": 29100 };
  const b = activityOf(w, NOW);
  assert.equal(b.thresholds[0].near, true, "30 050 € sur 37 500 € : 80 %, alerte");
  w.coach.revenueBefore = { "2026": "beaucoup" };
  assert.equal(activityOf(w, NOW).before, 0, "valeur abîmée : ignorée");
  // Écrit comme la feuille « Déjà encaissé en 2026 avant Élan » l'écrit (contrat K5), puis effacé.
  const set = E.setCoach(world(), { revenueBefore: { "2026": 1234.5 } }, NOW);
  assert.equal(activityOf(set, NOW).before, 123450);
  const erased = E.setCoach(set, { revenueBefore: { "2026": null } }, NOW);
  assert.equal(activityOf(erased, NOW).before, 0, "effacé");
});

test("projection : rythme des mois pleins, fin d'année, seuil atteint ou non", () => {
  const ths = (/** @type {number} */ total) => THRESHOLDS.map(t => { const ratio = total / (t.amount * 100); return { ...t, ratio, near: ratio >= 0.8 && ratio < 1, passed: ratio >= 1 }; });
  // Démo : 21 000 € avant l'app, 9 390 € notés depuis fin septembre ; octobre et novembre sont les mois pleins.
  const months = new Map([["2026-09", 187500], ["2026-10", 269500], ["2026-11", 351000], ["2026-12", 131000]]);
  const total = 2100000 + 939000;
  // Attendu en décembre : 1 620 €, dont 150 € en retard (pas comptés).
  const p = projectionOf(months, "2026-09", "2026-12", "2026-12-20", total, ths(total), 147000);
  assert.ok(p);
  assert.equal(p.perMonth, 310250, "≈ 3 100 €/mois (octobre, novembre ; septembre commencé en cours de mois)");
  assert.equal(p.months, 2);
  assert.equal(p.target?.id, "tva");
  assert.equal(p.reachOn, null, "pas atteint d'ici le 31 décembre");
  assert.equal(p.endOfYear, total + 147000, "décembre : encaissé + attendu, sans rythme inventé");
  assert.equal(Math.round(p.endOfYear / 10000) * 100, 31900, "environ 31 900 € fin 2026 si tout ce qui est attendu est payé");
  assert.equal(p.later, false, "plus de mois plein d'ici la fin de l'année");
  assert.ok(p.endOfYear >= total, "jamais moins que l'encaissé");
  assert.equal(p.nextYear, 3723000, "environ 37 200 € sur 2027");
  assert.equal(p.reachNextOn, null, "sous la franchise en 2027");
  // Rythme plus soutenu en septembre : seuil atteint dans l'année.
  // Septembre : ce qui est attendu d'ici le 30 (4 000 €), puis le rythme à partir d'octobre.
  const q = projectionOf(new Map([["2026-06", 400000], ["2026-07", 400000], ["2026-08", 400000]]), "2026-01", "2026-09", "2026-09-15", 3000000, ths(3000000), 400000);
  assert.ok(q);
  assert.equal(q.later, true);
  assert.equal(q.reachOn, "2026-10-27", "reste 3 500 € après septembre, à 131,5 € par jour : 27 jours après le 30 septembre");
  assert.equal(aroundText(/** @type {string} */ (q.reachOn), "2026"), "fin octobre");
  // Déjà assez avec ce qui est attendu ce mois-ci : atteint fin septembre.
  const r0 = projectionOf(new Map([["2026-06", 400000], ["2026-07", 400000], ["2026-08", 400000]]), "2026-01", "2026-09", "2026-09-15", 3500000, ths(3500000), 300000);
  assert.equal(r0?.reachOn, "2026-09-30");
  // Pas un mois plein de recul : pas de projection (rien d'inventé).
  assert.equal(projectionOf(new Map([["2026-12", 50000]]), "2026-12", "2026-12", "2026-12-20", 50000, ths(50000)), null);
  assert.equal(projectionOf(new Map(), "", "2026-12", "2026-12-20", 0, ths(0)), null);
  assert.equal(aroundText("2027-03-02", "2026"), "début mars 2027");
  assert.equal(aroundText("2026-08-25", "2026"), "fin août");
  // Les deux seuils dépassés : plus de cible.
  const r = projectionOf(months, "2026-09", "2026-12", "2026-12-20", 9000000, ths(9000000));
  assert.equal(r?.target, null);
});

test("statut d'un paiement en mots, le même partout : « En retard de 15 jours », jamais le statut enregistré seul", () => {
  const p = pay("b12", "2026-12-05", 90, "en_attente");
  assert.equal(payStatusText(p, TODAY), "En retard de 15 jours", "en attente depuis plus de 7 jours");
  assert.equal(payStatusText(pay("x", "2026-12-18", 90, "en_attente"), TODAY), "En attente");
  assert.equal(payStatusText(pay("y", "2026-12-19", 90, "en_retard"), TODAY), "En retard de 1 jour");
  assert.equal(payStatusText(pay("z", "2026-12-01", 90), TODAY), "Payé");
});

test("garde-fou : un montant au-delà de 3 fois le tarif demande une confirmation", () => {
  assert.equal(amountDoubt(150, { formula: "mensuel", price: 150 }), "");
  assert.equal(amountDoubt(450, { formula: "mensuel", price: 150 }), "", "3 mois d'un coup : plausible");
  const sp = (/** @type {string} */ t) => t.replace(/[\u00a0\u202f]/g, " ");
  assert.equal(sp(amountDoubt(1500, { formula: "mensuel", price: 150 })), "1 500 € pour un tarif de 150 € par mois : c'est bien ça ?");
  assert.match(sp(amountDoubt(4500, { formula: "forfait", price: 450 })), /tarif de 450 € le forfait/);
  assert.equal(amountDoubt(900, { formula: "seance", price: 0 }), "", "sans tarif : jusqu'à 1 000 €");
  assert.match(sp(amountDoubt(100000, null)), /^100 000 € pour un seul paiement/);
  assert.equal(amountDoubt(NaN, { price: 150 }), "");
  assert.deepEqual(["virement", "especes", "cheque", "carte", "autre", undefined].map(methodPhrase), ["par virement", "en espèces", "par chèque", "par carte", "", ""]);
});

test("export : année choisie, tout, impayés des années d'avant, mode de règlement et reste dû", () => {
  const w = /** @type {any} */ (world());
  // Bruno a encore une échéance impayée de 2025 ; Alice a payé en espèces.
  w.clients[1].billing.payments.push(pay("b25", "2025-12-05", 90, "en_attente"));
  w.clients[0].billing.payments[2] = { ...pay("a12", "2026-12-01", 120), paidOn: "2026-12-02", method: "especes" };
  assert.deepEqual(paymentYears(w, NOW), ["2026", "2025"]);
  const y26 = paymentRows(w, NOW, "élève", { year: "2026" });
  assert.equal(y26.some(r => r[3] === "Paiement b25"), false, "sans les impayés d'avant");
  const withOld = paymentRows(w, NOW, "élève", { year: "2026", unpaidBefore: true });
  const old = withOld.find(r => r[3] === "Paiement b25");
  assert.deepEqual(old, ["05/12/2025", "", "Bruno Bel", "Paiement b25", 90, "En retard", "", 90], "l'impayé de 2025 reste dans l'export 2026");
  assert.deepEqual(withOld.find(r => r[3] === "Paiement a12"), ["01/12/2026", "02/12/2026", "Alice Aubert", "Paiement a12", 120, "Payé", "Espèces", 0]);
  const y25 = paymentRows(w, NOW, "élève", { year: "2025" });
  assert.deepEqual(y25.slice(1).map(r => r[3]).sort(), ["Paiement b25", "Paiement e1"]);
  const all = paymentRows(w, NOW, "élève", { year: "tout" });
  assert.equal(all.length, 1 + 10, "tout : les 10 paiements, toutes années");
  // Janvier 2027 : l'export de l'année en cours garde ce qui reste dû de 2026 (cochée par défaut dans la feuille).
  const jan = tsAt("2027-01-06", 10, 0, TZ);
  const j27 = paymentRows(w, jan, "élève", { unpaidBefore: true });
  assert.ok(j27.some(r => r[3] === "Paiement b12" && r[7] === 90), "l'impayé de décembre 2026 est dans le fichier de janvier 2027");
  assert.equal(paymentRows(w, jan, "élève").some(r => r[3] === "Paiement b12"), false);
});

test("par élève : retard en euros, prochaine échéance due, pause et fin sans échéance ; séances avec le coach", () => {
  const w = /** @type {any} */ (world());
  w.clients[0].status = "en_pause";
  w.clients[0].pausedUntil = "2027-01-05";
  const a = activityOf(w, NOW);
  const row = (/** @type {string} */ id) => /** @type {any} */ (a.rows.find(r => r.client.id === id));
  assert.equal(row("b").lateSum, 9000, "Bruno : 90 € en retard");
  assert.equal(row("d").owed?.id, "d2", "David : séance du 18 à recevoir, pas en retard");
  assert.equal(row("a").nextDue, null, "en pause : pas d'échéance affichée");
  assert.equal(row("a").owed, null);
  w.days.a["2026-12-02"].sessions[0].by = "coach";
  assert.equal(sessionsDone(w, "2026-12-01", TODAY, undefined, true), 1);
  assert.equal(activityOf(w, NOW).sessionsWithMe, 1);
});
