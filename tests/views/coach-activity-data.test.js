// Activité du coach : chiffres d'argent calculés depuis le monde (src/views/coach/activity-data.js). Pur, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { toCSV } from "../../src/lib/csv.js";
import {
  addMonths, monthEnd, monthLabel, monthShort, frDate, isLate, statusOf, daysLate, forfaitOf, activityOf, paymentRows, slug, cents,
  THRESHOLDS, projectionOf, aroundText, revenueBefore,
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
  const p = projectionOf(months, "2026-09", "2026-12", "2026-12-20", total, ths(total));
  assert.ok(p);
  assert.equal(p.perMonth, 310250, "≈ 3 100 €/mois (octobre, novembre ; septembre commencé en cours de mois)");
  assert.equal(p.months, 2);
  assert.equal(p.target?.id, "tva");
  assert.equal(p.reachOn, null, "pas atteint d'ici le 31 décembre");
  assert.equal(Math.round(p.endOfYear / 10000) * 100, 31500, "environ 31 500 € fin 2026");
  assert.equal(p.nextYear, 3723000, "environ 37 200 € sur 2027");
  assert.equal(p.reachNextOn, null, "sous la franchise en 2027");
  // Rythme plus soutenu en septembre : seuil atteint dans l'année.
  const q = projectionOf(new Map([["2026-06", 400000], ["2026-07", 400000], ["2026-08", 400000]]), "2026-01", "2026-09", "2026-09-15", 3000000, ths(3000000));
  assert.ok(q);
  assert.equal(q.reachOn, "2026-11-12", "750 € de plus par jour : 58 jours après le 15 septembre");
  assert.equal(aroundText(/** @type {string} */ (q.reachOn), "2026"), "mi-novembre");
  // Pas un mois plein de recul : pas de projection (rien d'inventé).
  assert.equal(projectionOf(new Map([["2026-12", 50000]]), "2026-12", "2026-12", "2026-12-20", 50000, ths(50000)), null);
  assert.equal(projectionOf(new Map(), "", "2026-12", "2026-12-20", 0, ths(0)), null);
  assert.equal(aroundText("2027-03-02", "2026"), "début mars 2027");
  assert.equal(aroundText("2026-08-25", "2026"), "fin août");
  // Les deux seuils dépassés : plus de cible.
  const r = projectionOf(months, "2026-09", "2026-12", "2026-12-20", 9000000, ths(9000000));
  assert.equal(r?.target, null);
});
