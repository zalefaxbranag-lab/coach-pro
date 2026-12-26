// @ts-check
// Le compte des jours du cycle quand tout n'est pas noté : la plupart des élèves notent le premier jour, puis un jour de temps en temps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cycleInfo, periodStarts } from "../../src/engine/cycle.js";
import { addDays } from "../../src/lib/dates.js";

const D1 = "2026-11-03", me = /** @type {any} */ ({ cycle: { enabled: true } });
/** Des notes de flux, par jour du cycle : { 1: "moyen", 4: "leger" }. @param {Record<number, string>} f @returns {any} */
const days = f => Object.fromEntries(Object.entries(f).map(([n, flow]) => [addDays(D1, Number(n) - 1), { date: addDays(D1, Number(n) - 1), sessions: [], cycle: { flow } }]));
/** Ce que l'app dit au jour `n`. @param {Record<number, string>} f @param {number} n */
const at = (f, n) => { const i = cycleInfo(me, days(f), addDays(D1, n - 1)); return [i.day, i.inPeriod, i.bled]; };

test("seul le premier jour est noté : règles en cours jusqu'au cinquième jour, puis hors règles", () => {
  assert.deepEqual([1, 2, 3, 5].map(n => at({ 1: "moyen" }, n)), [[1, true, 1], [2, true, 2], [3, true, 3], [5, true, 5]]);
  assert.deepEqual([6, 12].map(n => at({ 1: "moyen" }, n)), [[6, false, 1], [12, false, 1]]);
});

test("« Aucun » dit qu'elles sont finies, le jour même et ensuite ; un flux noté après les reprend", () => {
  assert.deepEqual([3, 4].map(n => at({ 1: "moyen", 2: "leger", 3: "aucun" }, n)), [[3, false, 2], [4, false, 2]]);
  assert.deepEqual(at({ 1: "moyen", 2: "aucun", 3: "leger" }, 3), [3, true, 3]);
});

test("notées un jour sur trois, ce sont les mêmes règles : le compte ne repart pas à 1", () => {
  assert.deepEqual(at({ 1: "moyen", 4: "leger" }, 4), [4, true, 4]);
  assert.deepEqual(at({ 1: "abondant", 2: "moyen", 3: "moyen", 7: "leger" }, 7), [7, true, 7]);
  assert.deepEqual(at({ 1: "abondant", 2: "moyen", 3: "moyen", 7: "leger" }, 9), [9, false, 7]);
  assert.deepEqual(periodStarts(days({ 1: "moyen", 4: "leger", 8: "leger" })), [D1]);
});

test("notées chaque jour : comme avant, la veille compte jusqu'au septième jour, et le cycle suivant repart à 1", () => {
  const f = { 1: "moyen", 2: "moyen", 3: "moyen", 4: "moyen", 5: "leger", 6: "leger" };
  assert.deepEqual([7, 8].map(n => at(f, n)), [[7, true, 7], [8, false, 6]]);
  assert.deepEqual(at({ ...f, 29: "moyen" }, 30), [2, true, 2]);
  assert.deepEqual(periodStarts(days({ ...f, 29: "moyen" })), [D1, addDays(D1, 28)]);
});
