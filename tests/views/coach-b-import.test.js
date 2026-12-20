// Import d'un programme (src/views/coach/import-model.js) : résultat de callAI("import") → brouillon de relecture.
// Contrat de src/ai/README.md : repairProgram(program, { linkExercises: true }) avant la relecture et tout enregistrement.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validateProgram } from "../../src/domain/program.js";
import { importDraft } from "../../src/views/coach/import-model.js";

/** Résultat au format renvoyé par le relais (ids `prg-imp-…`, exercices non reliés, lignes d'origine, lignes non comprises). */
function relayResult() {
  const pid = "prg-imp-test";
  const lines = ["PROGRAMME FORCE - 4 semaines", "Séance A", "Développé couché 4x8 repos 2 min", "Rowing haltère 3x10",
    "Exercice maison du club 3x12", "Séance B", "Squat barre 5x5", "Gainage planche 3x45 s", "Boire 2 L d'eau par jour"];
  return {
    program: {
      id: pid, name: "Programme force", goal: "force", level: "tous", schedule: { mode: "souple", perWeek: 2 }, version: 1, updatedAt: 0,
      source: { kind: "import", title: "force.pdf", lines },
      sessions: [
        { id: `${pid}-s1`, name: "Séance A", blocks: [{ id: `${pid}-s1-b1`, type: "series", items: [
          { id: `${pid}-s1-b1-i1`, name: "Développé couché", sets: 4, reps: [8, 8], restSec: 120, sourceText: lines[2] },
          { id: `${pid}-s1-b1-i2`, name: "Rowing haltère", sets: 3, reps: [10, 10], sourceText: lines[3] },
          { id: `${pid}-s1-b1-i3`, name: "Exercice maison du club", sets: 3, reps: [12, 12], sourceText: lines[4] },
        ] }] },
        { id: `${pid}-s2`, name: "Séance B", blocks: [{ id: `${pid}-s2-b1`, type: "series", items: [
          { id: `${pid}-s2-b1-i1`, name: "Squat barre", sets: 5, reps: [5, 5], sourceText: lines[6] },
          { id: `${pid}-s2-b1-i2`, name: "Gainage planche", sets: 3, sec: 45, sourceText: lines[7] },
        ] }] },
      ],
    },
    lines,
    unmapped: [lines[0], lines[8]],
  };
}

test("import : les exercices sont reliés à la bibliothèque avant la relecture, sans toucher au résultat reçu", () => {
  const res = relayResult();
  const before = JSON.stringify(res);
  const r = importDraft(/** @type {any} */ (res), "ia", "force.pdf");
  assert.equal(JSON.stringify(res), before, "le résultat de l'IA n'est pas modifié");
  const [a, b] = r.draft.sessions;
  assert.deepEqual(a.blocks[0].items.map(i => i.exerciseId), ["developpe-couche", "rowing-haltere", undefined]);
  assert.deepEqual(b.blocks[0].items.map(i => i.exerciseId), ["squat", "gainage-planche"]);
  // Les ids d'origine restent (le surlignage ligne ↔ exercice en dépend), l'exercice inconnu reste libre avec son nom.
  assert.equal(a.blocks[0].items[2].id, "prg-imp-test-s1-b1-i3");
  assert.equal(a.blocks[0].items[2].name, "Exercice maison du club");
  assert.deepEqual(validateProgram(r.draft), []);
  assert.equal(r.label, "ia");
  assert.equal(r.fileName, "force.pdf");
});

test("import : les lignes non comprises restent en texte, à leur place (rien n'est perdu)", () => {
  const r = importDraft(/** @type {any} */ (relayResult()), "ia", "force.pdf");
  assert.equal(r.lines.length, 9);
  assert.match(r.draft.notes || "", /PROGRAMME FORCE - 4 semaines/);
  const last = r.draft.sessions[1].blocks.at(-1);
  assert.equal(last && last.type, "texte");
  assert.equal(last && last.text, "Boire 2 L d'eau par jour");
  assert.deepEqual(r.kept.map(k => k.at), [[0], [8]]);
});

test("import : un résultat incomplet ne casse rien (lignes absentes, valeurs étrangères ignorées)", () => {
  const res = relayResult();
  const r = importDraft(/** @type {any} */ ({ program: res.program, lines: [1, null, "Séance A"], unmapped: [42, "  "] }), "ia", "x");
  assert.deepEqual(r.lines, ["Séance A"]);
  assert.deepEqual(r.kept, []);
  assert.equal(r.draft.sessions.length, 2);
});

test("import d'exemple : même chemin que l'IA, tous les exercices reliés", async () => {
  const { sampleImport } = await import("../../src/ai/fallback.js");
  const r = importDraft(sampleImport(Date.parse("2026-12-21T09:00:00Z")), "exemple", "Exemple de programme");
  let items = 0, linked = 0;
  for (const s of r.draft.sessions) for (const b of s.blocks) for (const it of b.items) { items++; if (it.exerciseId) linked++; }
  assert.ok(items >= 15);
  assert.equal(linked, items);
  assert.deepEqual(validateProgram(r.draft), []);
});
