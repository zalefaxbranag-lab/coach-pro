// @ts-check
// « Aujourd'hui », simplifié : ce qui se dit une fois puis se tait, et ce qui n'est pas une nouvelle (src/views/student/today-parts.js, seen.js).
import { test } from "node:test";
import assert from "node:assert/strict";

const mem = new Map();
/** @type {any} */ (globalThis).localStorage = { getItem: (/** @type {string} */ k) => mem.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { mem.set(k, v); }, removeItem: (/** @type {string} */ k) => { mem.delete(k); } };
const { ownSwap, halfWords, onlyWhy, oneLine } = await import("../../src/views/student/today-parts.js");
const { seenIds, markSeenIds } = await import("../../src/views/student/seen.js");
const plain = (/** @type {string} */ x) => x.replace(/[\u00a0\u202f]/g, " ");

test("un exercice qu'on vient soi-même de remplacer n'est pas une nouvelle ; pour une douleur ou une zone à ménager, si", () => {
  const d = (/** @type {any} */ x) => /** @type {any} */ ({ id: "d1", kind: "exercice_remplace", status: "appliquee", ...x });
  assert.equal(ownSwap(d({ data: { from: "squat-goblet", to: "presse" } })), true);
  assert.equal(ownSwap(d({ data: { safety: true } })), false);
  assert.equal(ownSwap(d({ kind: "charge", data: {} })), false, "une charge qui monte reste une nouvelle");
});

test("« Ton programme a changé » : dit une fois ; un autre élève, ou un espace remis à neuf, ne l'a pas encore vu", () => {
  const w = /** @type {any} */ ({ createdAt: 10 });
  assert.deepEqual(seenIds(w, "julie", "change"), []);
  markSeenIds(w, "julie", "change", ["a", "b"]);
  assert.deepEqual(seenIds(w, "julie", "change"), ["a", "b"]);
  assert.deepEqual(seenIds(w, "karim", "change"), []);
  assert.deepEqual(seenIds(/** @type {any} */ ({ createdAt: 11 }), "julie", "change"), []);
  mem.set([...mem.keys()][0], "pas du JSON");
  assert.deepEqual(seenIds(w, "julie", "change"), [], "une marque illisible ne casse rien");
});

test("forme commencée : ce qui est noté se relit, et la question d'après est la bonne", () => {
  assert.equal(plain(halfWords(/** @type {any} */ ({ sleep: 1 }))), "Mal dormi : c'est noté. Et ton énergie ?");
  assert.equal(plain(halfWords(/** @type {any} */ ({ sleep: 3, energy: 1 }))), "Bien dormi, énergie basse : c'est noté. Et une douleur ?");
  assert.match(plain(halfWords(/** @type {any} */ ({ pain: { zone: "genou", score: 3 } }))), /^Douleur au genou 3\/10 : c'est noté\. Et ta nuit \?$/);
});

test("« Ce qui a changé » : la raison ne redit pas le titre", () => {
  assert.equal(onlyWhy("Squat goblet → Pont fessier", "Genou à ménager\u00a0: Squat goblet → Pont fessier, l'alternative prévue par Léa."), "Genou à ménager, l'alternative prévue par Léa.");
  assert.equal(onlyWhy("Squat goblet → Pont fessier", "Genou à ménager : Squat goblet → Pont fessier."), "Genou à ménager.");
  assert.equal(onlyWhy("Squat goblet → Pont fessier", "Remplacé par l'app pour ménager ton genou : Squat goblet → Pont fessier."), "Remplacé par l'app pour ménager ton genou.");
  const plate = "Pas le matériel : Pompes contre le mur à la place de Pompes mains surélevées.";
  assert.equal(onlyWhy("Pompes mains surélevées → Pompes contre le mur", plate), plate);
  assert.equal(onlyWhy("Séance B décalée", "Séance B décalée à demain."), "Séance B décalée à demain.");
});

test("Séances : rien de fait encore, on dit ce qui est prévu, jamais « 0 séance sur 3 »", async () => {
  const { weekSaid } = await import("../../src/views/student/sessions.js");
  assert.equal(weekSaid({ text: "0 séance sur 3", of: 3, done: 0, possible: false }), "3 séances prévues");
  assert.equal(weekSaid({ text: "0 séance sur 1", of: 1, done: 0, possible: false }), "1 séance prévue");
  assert.equal(weekSaid({ text: "0 séance sur 2 possibles", of: 2, done: 0, possible: true }), "2 séances possibles");
  assert.equal(weekSaid({ text: "1 séance sur 3", of: 3, done: 1, possible: false }), "1 séance sur 3");
  assert.equal(weekSaid({ text: "0 séance sur 3, 1 à confirmer", of: 3, done: 0, possible: false, unsaid: 1 }), "0 séance sur 3, 1 à confirmer");
  assert.equal(weekSaid({ text: "", of: 0, done: 0, possible: false }), "");
});

test("« Ton programme a changé » : un nom long tient sur une ligne", () => {
  assert.equal(oneLine("Rowing haltère : 18 kg → 20 kg"), "Rowing haltère : 18 kg → 20 kg");
  assert.equal(oneLine("Soulevé de terre une jambe\u00a0: 10 kg → 12 kg"), "Soulevé de terre une jambe\u00a0: 12 kg");
  assert.equal(oneLine("Mobilité des hanches 90/90 → Rotations thoraciques"), "Mobilité des hanches 90/90 → Rotations thoraciques");
});
