// @ts-check
// Lot coach-queue, revue persona coach v2 (logique des vues, sans navigateur) : une seule unité, la ligne : la phrase
// d'« Aujourd'hui » = la pastille de son onglet = les lignes de sa liste (CR-06, RC1-17) ; valider les bilans un par un
// ne fait jamais remonter le compte (CR-08) ; répondre à la question dans le même envoi que
// le bilan la ferme, sinon elle reste (CR-03).
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import { cardSubjects, bilansMinutes, validateBilan, openQuestion } from "../../src/views/coach/queue-logic.js";
import { linesOf } from "../../src/views/coach/queue-lines.js";
import { queueBadge } from "../../src/views/coach/badges.js";

/** @typedef {import("../../src/lib/types.js").Card} Card */
/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-21", 9, 30, TZ);
const W = simulate({ now: NOW });
const REPLY = /** @type {const} */ ({ kind: "texte", text: "Belle semaine, on continue comme ça." });

/** @param {any} card @returns {Card} */
const mk = card => ({ id: "c1", clientId: "x", title: "T", why: "W", actions: [], ...card });

/** Les lignes d'« Aujourd'hui ». @param {World} w @param {number} now */
const lines = (w, now) => linesOf(w, now, E.queue(w, now)).items;

test("CR-06 : une carte repliée dit combien de bilans elle contient, en tout ou pour une personne", () => {
  const group = mk({ type: "bilan", clientId: "a", ref: { checkinIds: ["k1", "k2", "k3"], clientIds: ["a", "b", "c"] } });
  assert.equal(cardSubjects(group), 3);
  assert.equal(cardSubjects(group, "b"), 1);
  assert.equal(cardSubjects(group, "z"), 0);
  assert.equal(cardSubjects(mk({ type: "bilan", clientId: "a", ref: { checkinId: "k1" } }), "a"), 1);
  assert.equal(cardSubjects(mk({ type: "question" }), "x"), 1);
  assert.equal(cardSubjects(null), 0);
  // Un seul barème : celui du moteur (1,5 min par bilan, « ≈ 8 min » pour 5).
  assert.equal(bilansMinutes(5), E.bilansReviewMinutes(5));
});

test("CR-06, RC1-17 : démo : la pastille compte les lignes ; les bilans en font une, chaque autre sujet la sienne", () => {
  for (const iso of ["2026-12-21T09:30:00+01:00", "2026-12-20T18:00:00+01:00", "2026-12-23T12:00:00+01:00", "2027-01-04T09:00:00+01:00"]) {
    const now = Date.parse(iso);
    const w = simulate({ now });
    const all = lines(w, now), cards = E.queue(w, now).filter(c => c.type !== "bilan");
    assert.equal(queueBadge(w, now), all.length, `${iso} : pastille`);
    assert.deepEqual(all.filter(x => x.card).map(x => x.id).sort(), cards.map(c => c.id).sort(), `${iso} : aucun sujet perdu`);
    assert.equal(all.length, cards.length + (E.pendingCheckins(w, now).length ? 1 : 0), iso);
  }
  // Lundi 21 : 9 lignes (8 cartes hors bilans, et les bilans).
  assert.equal(lines(W, NOW).length, 9);
});

test("CR-08 : valider les bilans un par un ne fait jamais remonter le compte (jamais 9 → 10) ; au dernier, leur ligne s'en va", () => {
  const pending = E.pendingCheckins(W, NOW);
  let w = W, t = NOW;
  const seq = [lines(w, t).length];
  for (const chk of pending) {
    t += 60000;
    w = E.validateCheckin(w, { checkinId: chk.id, reply: REPLY }, t);
    seq.push(lines(w, t).length);
    assert.equal(queueBadge(w, t), seq[seq.length - 1]);
  }
  for (let i = 1; i < seq.length; i++) assert.ok(seq[i] <= seq[i - 1], seq.join(" → "));
  assert.equal(seq[seq.length - 1], seq[0] - 1, seq.join(" → "));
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
  // Une ligne de moins : la question (les autres bilans gardent la leur).
  assert.equal(lines(both, t).length, lines(W, NOW).length - 1);
  // Carte changée entre-temps (identifiant périmé) : la réponse part quand même et vaut réponse.
  const stale = validateBilan(W, { checkinId: chk.id, reply: REPLY, answer: { cardId: "c-q-perime", clientId: "ines", text } }, t);
  assert.equal(E.unansweredOf(stale, "ines", t).length, 0);
  // Bilan déjà validé : rien ne part (même monde).
  assert.equal(validateBilan(both, { checkinId: chk.id, reply: REPLY, answer: { cardId: q.id, clientId: "ines", text } }, t + 1000), both);
});
