// Activité du coach : chiffres d'argent calculés depuis le monde (src/views/coach/activity-data.js). Pur, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { toCSV } from "../../src/lib/csv.js";
import {
  addMonths, monthEnd, monthLabel, monthShort, frDate, isLate, statusOf, daysLate, forfaitOf, activityOf, paymentRows, slug, cents,
  THRESHOLDS,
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

test("export CSV : paiements de l'année, triés, statut réel", () => {
  const rows = paymentRows(/** @type {any} */ (world()), NOW, "client");
  assert.deepEqual(rows[0], ["Date", "Client", "Libellé", "Montant (€)", "Statut"]);
  assert.equal(rows.length, 1 + 8, "8 paiements en 2026 (celui d'Emma date de 2025)");
  assert.deepEqual(rows[1], ["01/10/2026", "Alice Aubert", "Paiement a10", 120, "Payé"]);
  const late = rows.find(r => r[2] === "Paiement b12");
  assert.ok(late);
  assert.equal(late[4], "En retard");
  const waiting = rows.find(r => r[2] === "Paiement d2");
  assert.ok(waiting);
  assert.equal(waiting[4], "En attente");
  const csv = toCSV(rows);
  assert.ok(csv.includes("01/10/2026;Alice Aubert;Paiement a10;120;Payé"));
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
