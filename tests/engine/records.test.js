// @ts-check
// Lot coach-file, revue v3 du coach exigeant. NC-09 : les records d'une séance ont une seule source dans le moteur
// (`records.js` : exercice et valeur, un par exercice) ; la carte « Bravo » de la file, la phrase d'état de la fiche,
// le message « Séance faite » du fil et le mot « Féliciter » disent les mêmes records, et chacun est cité. NC-11 :
// « Bonsoir » à partir de 18 h, la même règle pour le coach et l'élève. Monde de démo du lundi 21 décembre 2026, 9 h 30.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { recordTxt } from "../../src/engine/records.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

const TZ = "Europe/Paris";
const MON = "2026-12-21";
const NOW = tsAt(MON, 9, 30, TZ);
const W = simulate({ now: NOW });
const T0 = tsAt("2026-12-20", 18, 0, TZ);

/** @param {string} exerciseId @param {number} kg @param {number} reps @param {boolean} [pr] @param {number} [i] */
const set = (exerciseId, kg, reps, pr = true, i = 0) => ({ exerciseId, itemId: exerciseId, set: i + 1, kg, reps, at: T0 + i * 60000, pr });

/* ---------------- La source : un record par exercice, sa meilleure série, dans l'ordre ---------------- */

test("recordsOfSets : un record par exercice (sa meilleure série), dans l'ordre où ils ont été battus", () => {
  const recs = E.recordsOfSets([
    set("squat", 140, 6, true, 0),
    set("squat", 147.5, 6, true, 1), // meilleure série du squat : elle compte, à la place de la première
    set("souleve-de-terre", 190, 5, false, 2), // pas un record
    set("souleve-de-terre", 195, 7, true, 3),
    set("squat", 145, 8, true, 4), // plus de répétitions mais moins lourd : la série à 147,5 kg reste la meilleure
  ]);
  assert.deepEqual(recs.map(r => [r.exerciseId, r.kg, r.reps]), [["squat", 147.5, 6], ["souleve-de-terre", 195, 7]]);
  assert.deepEqual(recs.map(r => r.name), ["Squat barre", "Soulevé de terre"]);
  assert.equal(recs[0].at, T0 + 60000, "l'heure de la série retenue");
});

test("recordsOfSets : jamais de record sur un exercice où il n'a pas de sens, ni sur une entrée abîmée", () => {
  assert.deepEqual(E.recordsOfSets([set("gainage", 0, 60), set("kettlebell-swing", 24, 20)]), []);
  assert.deepEqual(E.recordsOfSets([null, undefined, { pr: true }, { exerciseId: "squat", kg: 100, reps: 5 }]), []);
  assert.deepEqual(E.recordsOfSets(undefined), []);
  assert.deepEqual(E.recordsOfSets("n'importe quoi"), []);
});

test("recordsOfDay : les séances de l'élève qui comptent, pas celles notées par le coach en présentiel", () => {
  const day = {
    sessions: [
      { id: "a", status: "faite", startedAt: T0, endedAt: T0 + 3600000, sets: [set("squat", 147.5, 6)] },
      { id: "b", status: "faite", by: "coach", startedAt: T0, endedAt: T0 + 3600000, sets: [set("developpe-couche", 110, 5)] },
      { id: "c", status: "faite", startedAt: T0 + 7200000, endedAt: T0 + 9000000, sets: [set("souleve-de-terre", 195, 7)] },
    ],
  };
  assert.deepEqual(E.recordsOfDay(/** @type {any} */ (day)).map(r => r.exerciseId), ["squat", "souleve-de-terre"]);
  assert.deepEqual(E.recordsOfDay(undefined), []);
});

test("les mots : chaque record cité, jamais un nombre sans sa liste", () => {
  const two = E.recordsOfSets([set("squat", 147.5, 6, true, 0), set("souleve-de-terre", 195, 7, true, 1)]);
  assert.equal(recordTxt(two[1]), "soulevé de terre 195 kg × 7");
  assert.equal(E.recordsList(two), "squat barre 147,5 kg × 6 et soulevé de terre 195 kg × 7");
  assert.equal(E.recordsSentence(two, "hier"), "2 records hier : squat barre 147,5 kg × 6 et soulevé de terre 195 kg × 7.");
  assert.equal(E.recordsSentence(two.slice(1)), "Un record : soulevé de terre 195 kg × 7.");
  assert.equal(E.recordsSentence([]), "");
  assert.equal(E.recordsWord(1), "un record");
  assert.equal(E.recordsWord(2), "2 records");
  // Le récapitulatif du bilan garde sa règle (CR-18) : jusqu'à 3 tous cités, au-delà « dont ».
  assert.equal(E.recordsLine(two), "2 records : squat barre 147,5 kg × 6 et soulevé de terre 195 kg × 7.");
});

/* ---------------- Karim, hier : la carte, le mot, la fiche et le fil disent la même chose ---------------- */

test("NC-09 : carte « Bravo », « Féliciter », fiche et fil citent les mêmes records de Karim", () => {
  const recs = E.recordsOfDay(W.days.karim["2026-12-20"]);
  assert.equal(recs.length, 2, "Karim a battu deux records hier (squat et soulevé de terre)");
  const list = E.recordsList(recs);
  assert.equal(list, "squat barre 147,5 kg × 6 et soulevé de terre 195 kg × 7");

  // La carte : le nombre du titre et la liste du « pourquoi », chaque record cité.
  const card = E.queue(W, NOW).find(c => c.type === "bravo" && c.clientId === "karim");
  assert.ok(card, "carte Bravo de Karim");
  assert.equal(card.title, "Karim a battu 2 records");
  assert.equal(card.why, `2 records hier : ${list}.`);
  assert.deepEqual(card.ref.records.map(r => r.exerciseId), ["squat", "souleve-de-terre"]);

  // Le mot « Féliciter » proposé : les deux records, pas un seul.
  const draft = E.draftFor(W, card, NOW);
  assert.ok(draft.includes("147,5 kg × 6") && draft.includes("195 kg × 7"), draft);
  assert.match(draft, /2 records/);

  // Le fil : le message « Séance faite » de la séance d'hier cite les mêmes records.
  const ev = W.messages.filter(m => m.clientId === "karim" && m.kind === "evenement" && /^Séance faite : Séance B/.test(m.text)).at(-1);
  assert.ok(ev, "message « Séance faite » d'hier");
  assert.ok(ev.text.endsWith(`2 records : ${list} !`), ev.text);

  // La fiche : une fois le bilan validé (avant, la phrase d'état parle du bilan), le même nombre.
  const chk = W.checkins.find(c => c.clientId === "karim" && c.status === "a_valider");
  assert.ok(chk, "bilan de Karim en attente");
  const done = E.validateCheckin(W, { checkinId: chk.id, reply: { kind: "texte", text: "Bravo pour la semaine !" } }, NOW);
  assert.notEqual(done, W);
  assert.equal(E.clientState(done, "karim", NOW).sentence, "Karim a battu 2 records hier.");
});

test("NC-09 : un seul record → « un record », cité, partout pareil", () => {
  const ev = W.messages.find(m => m.kind === "evenement" && /Un record : /.test(m.text));
  assert.ok(ev, "un message de séance avec un seul record");
  assert.match(ev.text, /\. Un record : [^,]+ \d[^,]* !$/);
});

/* ---------------- NC-11 : Bonjour, Bonsoir ---------------- */

test("NC-11 : « Bonsoir » de 18 h jusqu'au début de la journée (4 h), « Bonjour » le reste du temps", () => {
  const at = (/** @type {number} */ h, /** @type {number} */ m) => tsAt(MON, h, m, TZ);
  assert.equal(E.greeting(at(9, 30), TZ), "Bonjour");
  assert.equal(E.greeting(at(17, 59), TZ), "Bonjour");
  assert.equal(E.greeting(at(18, 0), TZ), "Bonsoir");
  assert.equal(E.greeting(at(21, 30), TZ), "Bonsoir");
  assert.equal(E.greeting(at(22, 15), TZ), "Bonsoir");
  assert.equal(E.greeting(tsAt("2026-12-22", 3, 59, TZ), TZ), "Bonsoir");
  assert.equal(E.greeting(tsAt("2026-12-22", 4, 0, TZ), TZ), "Bonjour");
  // L'heure de la personne accueillie : 19 h à Paris, 13 h à Montréal.
  assert.equal(E.greeting(at(19, 0), "America/Toronto"), "Bonjour");
  // Sans fuseau : celui par défaut (Paris).
  assert.equal(E.greeting(at(19, 0)), "Bonsoir");
});
