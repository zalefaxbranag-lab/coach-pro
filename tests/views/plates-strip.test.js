// « Dans leurs assiettes », sur l'accueil du coach : la dernière photo de chacun, seulement ce qui est partagé, et un bravo d'un toucher.
import test from "node:test";
import assert from "node:assert/strict";
import { platesOf } from "../../src/views/coach/plates-strip.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import * as E from "../../src/engine/index.js";

const NOW = Date.parse("2026-12-21T11:20:00Z"), HOUR = 36e5;
const world = () => simulate({ now: NOW, seed: DEMO_SEED });
const ids = (/** @type {any} */ w, now = NOW) => platesOf(w, now).map(s => s.client.id);

test("une photo par élève, la plus récente d'abord, d'hier ou d'aujourd'hui", () => {
  const w = world(), list = platesOf(w, NOW);
  assert.deepEqual(ids(w), ["sarah", "camille", "julie", "ines"]);
  for (const s of list) assert.ok(s.meal.blobId && (s.date === "2026-12-20" || s.date === "2026-12-21"), s.client.id);
  // Le lendemain sans rien de neuf : les photos d'hier sont parties, la bande aussi.
  assert.deepEqual(ids(w, NOW + 24 * HOUR), []);
});

test("une photo de plus passe devant ; un repas écrit n'y entre pas", () => {
  let w = E.logMeal(world(), { clientId: "camille", id: "m1", text: "une pomme" }, NOW);
  assert.deepEqual(ids(w), ["sarah", "camille", "julie", "ines"]);
  w = E.logMeal(w, { clientId: "julie", id: "m2", label: "Salade", blobId: "plat:poulet", foods: [], by: "ia" }, NOW);
  const list = platesOf(w, NOW);
  assert.deepEqual(list.map(s => s.client.id), ["julie", "sarah", "camille", "ines"]);
  assert.equal(list[0].meal.id, "m2");
});

test("jamais la photo de qui garde ses repas pour soi, ni de qui a coupé la nutrition ; un bravo la laisse à sa place", () => {
  let w = E.setConsent(world(), { clientId: "camille", scope: "nutrition", value: false }, NOW);
  assert.deepEqual(ids(w), ["sarah", "julie", "ines"]);
  w = E.updateClient(w, { clientId: "sarah", nutrition: "aucune" }, NOW);
  assert.deepEqual(ids(w), ["julie", "ines"]);
  const s = platesOf(w, NOW)[1];
  w = E.cheerMeal(w, { clientId: "ines", date: s.date, mealId: s.meal.id, text: "Belle assiette !" }, NOW);
  const after = platesOf(w, NOW);
  assert.deepEqual(after.map(x => x.client.id), ["julie", "ines"]);
  assert.equal(after[1].meal.cheer.text, "Belle assiette !");
});
