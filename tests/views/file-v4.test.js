// @ts-check
// Lot « file et états » (v4), côté écran (sans DOM) : ce que disent les messages, les comptes et la semaine du coach.
import { test } from "node:test";
import assert from "node:assert/strict";
import { actionToast, approvedToast, cardMeta, cardSubjects, effortOf, seenWords, topicState, endDot } from "../../src/views/coach/queue-logic.js";
import { foldLines } from "../../src/views/coach/queue.js";
import { aiForCard, sentToast } from "../../src/views/coach/queue-reply.js";
import { alertAside, copilotFacts } from "../../src/views/coach/queue-ai.js";
import { dayStatus } from "../../src/views/coach/client-today.js";
import { dayStatus as studentDay } from "../../src/views/student/sessions.js";
import { cardFor, draftOf, markRemindedOutside, remindersSent, sendRemind, targetOfCard } from "../../src/views/coach/activity-remind.js";
import { isSecondTap } from "../../src/ui/sheet.js";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-21", 14, 0, TZ);
/** @param {string} type @param {any} [ref] @param {any} [o] @returns {import("../../src/lib/types.js").Card} */
const card = (type, ref = {}, o = {}) => /** @type {any} */ ({ id: "c", clientId: "j1", type, title: "Titre", why: "", rank: 7, at: NOW, actions: [], ref, ...o });
const six = card("activite", { kind: "absences", cardIds: ["a", "b", "c"], clientIds: ["s", "g"], items: [{ id: "a", clientId: "s", date: "2026-12-14" }, { id: "b", clientId: "s", date: "2026-12-16" }, { id: "c", clientId: "g", date: "2026-12-14" }] });

test("homonymes : un seul point final dans chaque message, avec ou sans l'initiale du nom", () => {
  assert.deepEqual([endDot("Julie M."), endDot("Julie")], ["Julie M.", "Julie."]);
  for (const first of ["Julie", "Julie M."]) {
    const all = [actionToast(card("question"), "repondre", first), actionToast(card("decrochage"), "relancer", first), actionToast(card("activite"), "relancer", first), actionToast(card("bravo"), "feliciter", first),
      actionToast(card("securite"), "vu", first), actionToast(card("activite"), "vu", first), actionToast(card("activite", { kind: "absence" }), "pas_la", first), actionToast(card("decision"), "refuser", first),
      actionToast(card("activite", {}, { actions: [{ id: "decompter", label: "Décompter du forfait" }] }), "decompter", first), approvedToast([], first)];
    for (const t of all) { assert.match(t, /[^.]\.$/, t); assert.ok(t.includes(first), t); }
  }
  assert.equal(actionToast(six, "pas_la", "Sophie"), "Noté : 3 séances n'ont pas eu lieu, rien n'est décompté.");
});

test("séances en présentiel pas notées : une carte ou trois, le même nombre de sujets partout", () => {
  const apart = ["a", "b", "c"].map(id => card("activite", { kind: "absence", date: "2026-12-14" }, { id }));
  assert.equal(effortOf([six], 0).subjects, 3);
  assert.equal(effortOf(apart, 0).subjects, 3);
  assert.deepEqual([cardSubjects(six), cardSubjects(six, "s"), cardSubjects(six, "g"), cardSubjects(six, "x")], [3, 2, 1, 0]);
  assert.equal(cardMeta(six).label, "À noter");
  assert.deepEqual(foldLines([six, apart[0]], "élève").map(l => l.text), ["4 séances en présentiel à noter"]);
  const st = { tone: "ok", icon: "flame", label: "Régularité", sentence: "Séance de lundi pas notée." };
  assert.deepEqual(topicState(st, [six]), { tone: "warn", icon: "calendar-x", label: "À noter", sentence: "Séance de lundi pas notée." });
});

test("plusieurs paiements en retard dans une carte : un sujet, le bon nombre et le bon montant quand elle est repliée, un rappel pour le total", () => {
  const four = card("activite", { kind: "paiement", paymentId: "p1", amount: 220, date: "2026-12-01", to: "2026-12-09", cardIds: ["c-act-pay-p1", "c-act-pay-p2", "c-act-pay-p3", "c-act-pay-p4"], again: 0 }, { id: "c-act-pays-j1-x", rank: 5 });
  assert.deepEqual([effortOf([four], 0).subjects, cardMeta(four).label], [1, "Paiement"]);
  assert.deepEqual(foldLines([four, card("activite", { kind: "paiement", paymentId: "p9", amount: 80, date: "2026-12-02" })], "élève").map(l => l.text.replace(/[\u00a0\u202f]/g, " ")), ["5 paiements en retard · 300 €"]);
  const pay = (/** @type {string} */ id, /** @type {string} */ date) => ({ id, date, amount: 55, status: "en_attente", label: "Séance" });
  const w = /** @type {any} */ ({ v: 1, coach: { firstName: "Léa" }, programs: [], messages: [], checkins: [], decisions: [], cards: {}, days: {},
    clients: [{ id: "j1", firstName: "Gérard", lastName: "Blanc", status: "actif", since: "2026-11-02", timezone: TZ, billing: { formula: "seance", price: 55, payments: [pay("p1", "2026-12-01"), pay("p2", "2026-12-03"), pay("p3", "2026-12-07"), pay("p4", "2026-12-09")] } }] });
  const c = E.queue(w, NOW).find(x => x.ref.kind === "paiement");
  assert.ok(c && c.ref.cardIds.length === 4);
  const many = targetOfCard(w, c, NOW);
  assert.ok(many && many.kind === "paiement" && many.many && many.many.n === 4 && many.payment.id === "p1");
  assert.equal(cardFor(w, many, NOW)?.id, c.id);
  assert.match(draftOf(w, many, NOW).replace(/[\u00a0\u202f]/g, " "), /4 paiements.*220 €/);
  // Depuis Activité, un paiement à la fois : son montant à lui, et lui seul est noté « relancé ».
  const single = /** @type {any} */ ({ kind: "paiement", client: w.clients[0], payment: w.clients[0].billing.payments[0], daysLate: 20 });
  assert.equal(cardFor(w, single, NOW)?.id, "c-act-pay-p1");
  assert.match(draftOf(w, single, NOW).replace(/[\u00a0\u202f]/g, " "), /55 €/);
  assert.deepEqual(Object.keys(remindersSent(markRemindedOutside(w, single, NOW), NOW)), ["p1"]);
  assert.deepEqual(Object.keys(remindersSent(markRemindedOutside(w, many, NOW), NOW)).sort(), ["p1", "p2", "p3", "p4"], "par WhatsApp : le même rappel vaut pour les quatre");
  assert.equal(sendRemind(w, many, "Bonjour Gérard, où en es-tu ?", NOW).messages.length, 1);
});

test("« Déjà vus aujourd'hui » dit le geste et son heure, ou quand la carte revient", () => {
  const at = tsAt("2026-12-21", 9, 12, TZ);
  const log = (/** @type {string} */ how) => ({ done: at, log: [{ at: at - 86400000 * 9, how: "relancer" }, { at, how }] });
  assert.equal(seenWords(card("decrochage"), log("relancer"), TZ, NOW), "relance envoyée à 9 h 12");
  assert.equal(seenWords(card("activite", { kind: "paiement" }), log("relancer"), TZ, NOW), "rappel envoyé à 9 h 12");
  assert.equal(seenWords(card("securite"), log("repondre"), TZ, NOW), "message envoyé à 9 h 12");
  assert.equal(seenWords(card("bravo"), { done: at }, TZ, NOW), "vu à 9 h 12");
  assert.equal(seenWords(six, { done: at }, TZ, NOW, true), "pas eu lieu, noté à 9 h 12");
  assert.equal(seenWords(card("activite"), { ...log("relancer"), snoozedUntil: tsAt("2026-12-22", 4, 0, TZ) }, TZ, NOW), "revient le 22 déc. à 4 h 00");
  assert.equal(seenWords(card("activite"), undefined, TZ, NOW), "");
});

test("semaine : une séance en présentiel pas notée n'est « manquée » que si le coach l'a dit ; pas eu lieu : neutre", () => {
  const d = /** @type {any} */ ({ date: "2026-12-18", kind: "seance", status: "manquee", absent: true });
  assert.deepEqual([dayStatus(d).word, dayStatus(d, "fixe", true).word], ["Pas notée", "Manquée"]);
  assert.equal(dayStatus(/** @type {any} */ ({ date: "2026-12-18", kind: "repos", status: "repos", cancelled: true, name: "Séance A" })).word, "Pas eu lieu");
  assert.equal(dayStatus({ ...d, absent: false }).word, "Manquée");
  assert.deepEqual([studentDay(d).word, studentDay({ status: "manquee" }).word], ["Pas notée", "Pas faite"]);
});

test("copilote : ni après un signe grave, ni avec l'initiale du nom", () => {
  assert.deepEqual([aiForCard(card("decrochage", { care: true })), aiForCard(card("decrochage")), aiForCard(card("securite")), aiForCard(card("activite"))], [false, true, false, false]);
  const w = /** @type {any} */ ({
    v: 1, coach: { firstName: "Léa" }, programs: [], messages: [{ id: "m1", clientId: "j1", from: "eleve", kind: "texte", text: "j'ai fait un malaise", at: NOW - 9 * 86400000 }], checkins: [], decisions: [], cards: {}, days: { j1: { "2026-12-12": { alerts: [{ id: "a1", at: NOW - 9 * 86400000, kind: "malaise", note: "j'ai fait un malaise" }] } } },
    clients: [{ id: "j1", firstName: "Julie", lastName: "Moreau", status: "actif", since: "2026-11-02", timezone: TZ }, { id: "j2", firstName: "Julie", lastName: "Bernard", status: "actif", since: "2026-11-02", timezone: TZ }],
  });
  const facts = copilotFacts(w, "j1", NOW, card("decrochage", {}, { title: "Julie M. n'a rien noté depuis 4 jours", why: "Relance envoyée mardi à Julie M., toujours rien." }));
  assert.ok(facts.some(f => /^Julie n'a rien noté depuis 4 jours/.test(f)) && !facts.some(f => /Julie M\./.test(f)), facts.join(" | "));
  // Neuf jours après, le message grave est toujours mis de côté : il est dans la carte Sécurité.
  assert.deepEqual([...alertAside(w, "j1", NOW, card("question", { messageIds: ["m2"] })).ids], ["m1"]);
});

test("double toucher : après la fermeture d'une feuille, le second toucher n'agit pas sur ce qu'elle cachait ; un autre geste, si", () => {
  const first = { x: 292, y: 806, at: 1000 };
  for (const ms of [60, 140, 300, 500]) assert.ok(isSecondTap(first, { x: 296, y: 800, at: 1000 + ms }), `${ms} ms, même endroit`);
  assert.ok(!isSecondTap(first, { x: 292, y: 806, at: 1700 }), "plus tard : un vrai geste");
  assert.ok(!isSecondTap(first, { x: 120, y: 806, at: 1100 }), "ailleurs : un vrai geste");
  assert.ok(!isSecondTap(null, first), "aucune feuille touchée avant");
});

test("élève dont l'app est sur un autre téléphone : la file ne dit pas « envoyé » quand rien ne part", () => {
  const w = /** @type {any} */ ({ v: 1, createdAt: 0, clients: [{ id: "j1", firstName: "Julie", invite: { code: "ABC234", sentAt: 5, away: true } }, { id: "j2", firstName: "Sarah" }] });
  const pay = (/** @type {string} */ id) => card("activite", { kind: "paiement" }, { clientId: id });
  assert.equal(sentToast(w, pay("j1"), "relancer", "Julie", { text: "Bonjour" }), "Message gardé ici : rien ne part vers le téléphone de Julie.");
  assert.equal(sentToast(w, pay("j2"), "relancer", "Sarah", { text: "Bonjour" }), "Rappel envoyé à Sarah.");
});
