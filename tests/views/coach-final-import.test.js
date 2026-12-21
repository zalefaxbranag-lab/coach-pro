// @ts-check
// Relecture d'import (N-10) : un document qui commence en S5 part des charges de S5.
import { test } from "node:test";
import assert from "node:assert/strict";

/* ---------------- N-10 : relecture d'un import qui commence en S5 ---------------- */

/** Tableur « Bloc 2 (S5 → S8) » : charges de S5 dans le programme, S6 à S8 dans les notes (données synthétiques). */
function bloc2() {
  const pid = "prg-imp-bloc2";
  return {
    id: pid, name: "PROGRAMME HYPERTROPHIE – Bloc 2 (S5 → S8)", goal: "prise_de_muscle", level: "tous", version: 1, updatedAt: 0, weeks: 4,
    schedule: { mode: "souple", perWeek: 2 },
    sessions: [
      { id: `${pid}-s1`, name: "Push", blocks: [{ id: `${pid}-s1-b1`, type: "series", items: [
        { id: `${pid}-s1-b1-i1`, name: "DC barre", sets: 4, reps: [8, 8], kg: 80, note: "S6 : 82,5 kg ; S7 : 85 kg ; S8 (décharge) : 70 kg" },
      ] }] },
      { id: `${pid}-s2`, name: "Legs", blocks: [{ id: `${pid}-s2-b1`, type: "series", items: [
        { id: `${pid}-s2-b1-i1`, name: "Squat barre", sets: 4, reps: [6, 6], kg: 100, note: "S6 : 102,5 ; S7 : 105 ; S8 (décharge) : 85" },
      ] }] },
    ],
  };
}

test("N-10 : document « S5 → S8 » : l'app part des charges de S5, et « Une séance par semaine » fait les semaines 1 à 4", async () => {
  const { importDraft, splitByWeek, firstWeekOf } = await import("../../src/views/coach/import-model.js");
  const { firstWeekWords, splitRange, lightWeeks } = await import("../../src/views/coach/import-review.js");
  const lines = ["PROGRAMME HYPERTROPHIE – Bloc 2 (S5 → S8)", "Exercice | Séries | Reps | S5 | S6 | S7 | S8 (décharge)"];
  const r = importDraft({ program: /** @type {any} */ (bloc2()), lines, unmapped: [] }, "ia", "tableur.pdf");
  assert.ok(r.weekly);
  assert.deepEqual(r.weekly.weeks, [6, 7, 8]);
  assert.equal(r.weekly.first, 5);
  assert.equal(firstWeekWords(r.weekly), "de S5, la première semaine de ton document");
  assert.doesNotMatch(`L'app part des charges ${firstWeekWords(r.weekly)}`, /semaine 1/);
  const p = splitByWeek(r.draft, r.weekly);
  assert.deepEqual(p.sessions.map(s => s.name), ["Push · semaine 1", "Legs · semaine 1", "Push · semaine 2", "Legs · semaine 2",
    "Push · semaine 3", "Legs · semaine 3", "Push · semaine 4 (allégée)", "Legs · semaine 4 (allégée)"]);
  assert.deepEqual(p.sessions.filter((_, i) => i % 2 === 0).map(s => s.blocks[0].items[0].kg), [80, 82.5, 85, 70], "S5, S6, S7, S8");
  assert.equal(p.weeks, 4);
  assert.equal(splitRange(r.weekly), "de la semaine 1 à la semaine 4 (S5 à S8 de ton document)");
  assert.equal(lightWeeks(r.weekly), " (semaine 4 allégée)");
  // Sans semaine plus ancienne nommée : celle d'avant la première charge écrite.
  assert.equal(firstWeekOf({ weeks: [6, 7, 8], deload: [], items: {} }, ["Programme hypertrophie"]), 5);
  assert.equal(firstWeekOf({ weeks: [2, 3, 4], deload: [], items: {} }, ["sem 1→4"]), 1);
  // « 30 s 3 fois » n'est pas une semaine.
  assert.equal(firstWeekOf({ weeks: [6, 7, 8], deload: [], items: {} }, ["Gainage 30 s 3 fois", "S5 → S8"]), 5);
  // Un document qui commence en semaine 1 : les mots d'avant.
  const nadia = { weeks: [2, 3, 4], deload: [4], items: {}, first: 1 };
  assert.equal(firstWeekWords(nadia), "de la semaine 1");
  assert.equal(splitRange(nadia), "de la semaine 1 à la semaine 4");
  assert.equal(lightWeeks(nadia), " (semaine 4 allégée)");
  assert.equal(firstWeekWords(undefined), "de la semaine 1");
});
