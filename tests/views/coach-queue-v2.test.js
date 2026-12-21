// @ts-check
// Lot coach-queue, revue persona coach v2 (logique des vues, sans navigateur) : une seule unité de sujets — en-tête de
// la file = pastille « À traiter » = somme des lignes de la liste des élèves (CR-06) ; valider les bilans un par un
// fait baisser le compte d'un à chaque fois, jamais remonter (CR-08) ; répondre à la question dans le même envoi que
// le bilan la ferme, sinon elle reste (CR-03).
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import { effortOf, cardSubjects, bilansMinutes, CARD_META, validateBilan, openQuestion } from "../../src/views/coach/queue-logic.js";
import { queueBadge } from "../../src/views/coach/badges.js";

/** @typedef {import("../../src/lib/types.js").Card} Card */
/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-21", 9, 30, TZ);
const W = simulate({ now: NOW });
const REPLY = /** @type {const} */ ({ kind: "texte", text: "Belle semaine, on continue comme ça." });

/** @param {any} card @returns {Card} */
const mk = card => ({ id: "c1", clientId: "x", title: "T", why: "W", actions: [], ...card });

/**
 * Lignes de la liste des élèves, comptées comme `clients.js` : les cartes de la file de chaque élève (la carte des
 * bilans regroupés compte pour chacun de ses élèves), un sujet par bilan.
 * @param {World} w @param {number} now
 */
function lines(w, now) {
  const cards = E.queue(w, now);
  return (w.clients || []).map(c => cards
    .filter(x => x.clientId === c.id || (x.ref && Array.isArray(x.ref.clientIds) && x.ref.clientIds.includes(c.id)))
    .reduce((n, x) => n + cardSubjects(x, c.id), 0));
}
/** @param {World} w @param {number} now */
const header = (w, now) => effortOf(E.queue(w, now), E.pendingCheckins(w, now).length).subjects;
const sum = (/** @type {number[]} */ l) => l.reduce((a, b) => a + b, 0);

test("CR-06 : chaque bilan est un sujet (carte regroupée, par élève, bandeau)", () => {
  const group = mk({ type: "bilan", clientId: "a", ref: { checkinIds: ["k1", "k2", "k3"], clientIds: ["a", "b", "c"] } });
  assert.equal(cardSubjects(group), 3);
  assert.equal(cardSubjects(group, "b"), 1);
  assert.equal(cardSubjects(group, "z"), 0);
  assert.equal(cardSubjects(mk({ type: "bilan", clientId: "a", ref: { checkinId: "k1" } }), "a"), 1);
  assert.equal(cardSubjects(mk({ type: "question" }), "x"), 1);
  assert.equal(cardSubjects(null), 0);
  // Bandeau des bilans en tête (pending) ou carte regroupée : le même compte, jamais un de plus ou de moins.
  const q = mk({ type: "question" });
  assert.equal(effortOf([q, group], 3).subjects, 4);
  assert.equal(effortOf([q, group], 0).subjects, 4);
  assert.equal(effortOf([q], 3).subjects, 4);
  assert.equal(effortOf([q, group], 3).seconds, CARD_META.question.sec + 3 * CARD_META.bilan.sec);
  // Un seul barème : celui du moteur (1,5 min par bilan, « ≈ 8 min » pour 5).
  assert.equal(CARD_META.bilan.sec, E.BILAN_REVIEW_MINUTES * 60);
  assert.equal(bilansMinutes(5), E.bilansReviewMinutes(5));
});

test("CR-06 : démo — en-tête de la file = pastille « À traiter » = somme des lignes élèves", () => {
  for (const iso of ["2026-12-21T09:30:00+01:00", "2026-12-20T18:00:00+01:00", "2026-12-23T12:00:00+01:00", "2027-01-04T09:00:00+01:00"]) {
    const now = Date.parse(iso);
    const w = simulate({ now });
    const head = header(w, now);
    assert.equal(queueBadge(w, now), head, `${iso} : pastille`);
    assert.equal(sum(lines(w, now)), head, `${iso} : lignes élèves`);
  }
  // Lundi 21 : 13 sujets (8 cartes hors bilans + 5 bilans), sur 7 élèves à voir.
  assert.equal(header(W, NOW), 13);
  assert.equal(lines(W, NOW).filter(n => n > 0).length, 7);
});

test("CR-08 : valider les bilans un par un fait baisser le compte d'un à chaque fois (jamais 9 → 10)", () => {
  const pending = E.pendingCheckins(W, NOW);
  let w = W, t = NOW;
  const seq = [header(w, t)];
  for (const chk of pending) {
    t += 60000;
    w = E.validateCheckin(w, { checkinId: chk.id, reply: REPLY }, t);
    seq.push(header(w, t));
    assert.equal(queueBadge(w, t), seq[seq.length - 1]);
    assert.equal(sum(lines(w, t)), seq[seq.length - 1]);
  }
  for (let i = 1; i < seq.length; i++) assert.equal(seq[i], seq[i - 1] - 1, seq.join(" → "));
});

test("CR-03 : valider le bilan en répondant aussi à la question la ferme, dans le même envoi", () => {
  const chk = /** @type {any} */ (E.pendingCheckins(W, NOW).find(k => k.clientId === "ines"));
  const q = openQuestion(W, "ines", NOW);
  assert.ok(chk && q, "bilan et question d'Inès");
  const t = NOW + 60000;
  // Sans réponse à la question : elle reste (une réponse de bilan ne vaut jamais réponse).
  const alone = validateBilan(W, { checkinId: chk.id, reply: REPLY }, t);
  assert.ok(openQuestion(alone, "ines", t), "question toujours ouverte");
  const blank = validateBilan(W, { checkinId: chk.id, reply: REPLY, answer: { cardId: q.id, clientId: "ines", text: "   " } }, t);
  assert.ok(openQuestion(blank, "ines", t), "réponse vide : rien n'est envoyé pour la question");
  // Avec la réponse : bilan validé, puis la réponse à la question, qui la ferme.
  const text = "Pour le mariage : profite, et décale ta séance à dimanche sans souci.";
  const both = validateBilan(W, { checkinId: chk.id, reply: REPLY, answer: { cardId: q.id, clientId: "ines", text } }, t);
  assert.equal(/** @type {any} */ (both.checkins.find(k => k.id === chk.id)).status, "valide");
  const sent = both.messages.filter(m => m.clientId === "ines" && m.from === "coach" && m.at === t);
  assert.deepEqual(sent.map(m => (m.ref && m.ref.type) || "texte"), ["bilan", "texte"]);
  assert.equal(sent[1].text, text);
  assert.equal(E.unansweredOf(both, "ines", t).length, 0);
  assert.equal(openQuestion(both, "ines", t), null);
  assert.ok(!E.queue(both, t).some(c => c.clientId === "ines" && c.type === "question"), "carte « Inès t'a écrit » fermée");
  // Le compte baisse de 2 : le bilan et la question.
  assert.equal(header(both, t), header(W, NOW) - 2);
  // Carte changée entre-temps (identifiant périmé) : la réponse part quand même et vaut réponse.
  const stale = validateBilan(W, { checkinId: chk.id, reply: REPLY, answer: { cardId: "c-q-perime", clientId: "ines", text } }, t);
  assert.equal(E.unansweredOf(stale, "ines", t).length, 0);
  // Bilan déjà validé : rien ne part (même monde).
  assert.equal(validateBilan(both, { checkinId: chk.id, reply: REPLY, answer: { cardId: q.id, clientId: "ines", text } }, t + 1000), both);
});
