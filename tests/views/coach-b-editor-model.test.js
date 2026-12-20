// Brouillon de programme (src/views/coach/editor-model.js) : opérations pures de l'éditeur et de la relecture d'import.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newProgram, newSession, newBlock, newItem, validateProgram, repairProgram } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import {
  patchOf, findPath, averageMinutes, countItems, isChained, nextSessionName, patchSession, moveSession, removeSession,
  addSession, duplicateSession, patchBlock, moveBlock, removeBlock, duplicateBlock, addBlock, setBlockType,
  startPrescription, makeItem, patchItem, addItem, removeItem, duplicateItem, moveItem, itemMoves, duplicateProgram,
  reviewDraft, sourceIndex, keepUnmapped, letterOf,
} from "../../src/views/coach/editor-model.js";

/** Fabrique d'ids prévisible. */
function ids() {
  let n = 0;
  return (/** @type {string} */ prefix) => `${prefix}-t${++n}`;
}

/** Programme de test : 2 séances, la première avec 2 blocs de séries et un bloc de texte entre les deux. */
function sample() {
  return newProgram({
    id: "prg-x",
    name: "Test",
    sessions: [
      newSession({
        id: "s1", name: "Séance A",
        blocks: [
          newBlock("series", { id: "b1", items: [newItem("squat", { id: "i1", sets: 4, reps: [6, 8] }), newItem("fentes", { id: "i2", sets: 3, reps: [10, 12] })] }),
          newBlock("texte", { id: "b2", text: "Bois de l'eau." }),
          newBlock("series", { id: "b3", items: [newItem("pompes", { id: "i3", sets: 3, reps: [8, 12] })] }),
        ],
      }),
      newSession({ id: "s2", name: "Séance B", blocks: [newBlock("circuit", { id: "b4", items: [newItem("gainage", { id: "i4", sec: 30 })] })] }),
    ],
  });
}

test("patchOf : retire les valeurs vides, garde la même référence sans changement", () => {
  const o = { a: 1, b: "x", c: [1, 2] };
  assert.equal(patchOf(o, { a: 1 }), o);
  assert.equal(patchOf(o, {}), o);
  assert.equal(patchOf(o, { z: undefined }), o);
  assert.deepEqual(patchOf(o, { a: 2 }), { a: 2, b: "x", c: [1, 2] });
  assert.deepEqual(patchOf(o, { b: "" }), { a: 1, c: [1, 2] });
  assert.deepEqual(patchOf(o, { a: NaN }), { b: "x", c: [1, 2] });
  assert.deepEqual(patchOf(o, { a: null }), { b: "x", c: [1, 2] });
  assert.equal(o.a, 1, "l'objet d'origine n'est jamais modifié");
});

test("lecture : findPath, durée moyenne, exercices reliés, lettres", () => {
  const p = sample();
  assert.equal(findPath(p, "i3")?.block?.id, "b3");
  assert.equal(findPath(p, "i3")?.i, 0);
  assert.equal(findPath(p, "s2")?.s, 1);
  assert.equal(findPath(p, "nope"), null);
  assert.ok(averageMinutes(p) >= 5 && averageMinutes(p) % 5 === 0);
  assert.equal(averageMinutes(newProgram({ sessions: [] })), 0);
  assert.deepEqual(countItems(p), { items: 4, linked: 4 });
  assert.equal(letterOf(0), "A");
  assert.equal(letterOf(25), "Z");
  assert.equal(letterOf(26), "27");
  assert.ok(isChained("circuit") && !isChained("series") && !isChained("mobilite"));
});

test("séances : nom libre, déplacement, suppression, ajout, duplication (ids neufs, originaux intacts)", () => {
  const p = sample();
  assert.equal(nextSessionName(p), "Séance C");
  assert.deepEqual(moveSession(p, "s2", -1).sessions.map(s => s.id), ["s2", "s1"]);
  assert.equal(moveSession(p, "s1", -1), p, "déjà en tête : même objet");
  assert.deepEqual(removeSession(p, "s1").sessions.map(s => s.id), ["s2"]);
  assert.equal(removeSession(p, "nope"), p);
  const mk = ids();
  const a = addSession(p, mk);
  assert.equal(a.program.sessions.length, 3);
  assert.equal(a.program.sessions[2].name, "Séance C");
  assert.equal(a.id, "ses-t1");
  const d = duplicateSession(p, "s1", mk);
  assert.deepEqual(d.program.sessions.map(s => s.id), ["s1", d.id, "s2"]);
  const copy = d.program.sessions[1];
  assert.equal(copy.name, "Séance A (copie)");
  const all = d.program.sessions.flatMap(s => [s.id, ...s.blocks.flatMap(b => [b.id, ...b.items.map(i => i.id)])]);
  assert.equal(new Set(all).size, all.length, "aucun id en double après duplication");
  assert.deepEqual(d.program.sessions[0], p.sessions[0], "la séance d'origine est intacte");
  assert.deepEqual(validateProgram(d.program), []);
  assert.equal(patchSession(p, "s1", { name: "Séance A" }), p);
  assert.equal(patchSession(p, "s1", { name: "Jambes" }).sessions[0].name, "Jambes");
});

test("blocs : patch, déplacement, suppression, duplication, ajout en place, changement de type", () => {
  const p = sample();
  assert.equal(patchBlock(p, "b4", { rounds: 5 }).sessions[1].blocks[0].rounds, 5);
  assert.deepEqual(moveBlock(p, "b3", -1).sessions[0].blocks.map(b => b.id), ["b1", "b3", "b2"]);
  assert.deepEqual(removeBlock(p, "b2").sessions[0].blocks.map(b => b.id), ["b1", "b3"]);
  const mk = ids();
  const d = duplicateBlock(p, "b1", mk);
  assert.deepEqual(d.program.sessions[0].blocks.map(b => b.id), ["b1", d.id, "b2", "b3"]);
  assert.notEqual(d.program.sessions[0].blocks[1].items[0].id, "i1");
  const after = addBlock(p, "s1", "emom", { afterId: "b1", mkId: mk });
  assert.deepEqual(after.program.sessions[0].blocks.map(b => b.id), ["b1", after.id, "b2", "b3"]);
  assert.equal(after.program.sessions[0].blocks[1].minutes, 10);
  const first = addBlock(p, "s1", "texte", { first: true, mkId: mk, patch: { text: "Échauffement libre" } });
  assert.equal(first.program.sessions[0].blocks[0].id, first.id);
  assert.equal(first.program.sessions[0].blocks[0].text, "Échauffement libre");
  const end = addBlock(p, "s2", "series", { mkId: mk });
  assert.equal(end.program.sessions[1].blocks.at(-1)?.id, end.id);
  assert.deepEqual(addBlock(p, "nope", "series", { mkId: mk }), { program: p, id: null });
  const t = setBlockType(p, "b1", "superset");
  assert.equal(t.sessions[0].blocks[0].type, "superset");
  assert.equal(t.sessions[0].blocks[0].rounds, 3);
  assert.equal(t.sessions[0].blocks[0].items.length, 2, "les exercices sont gardés");
  assert.equal(setBlockType(p, "b1", "series"), p);
});

test("exercices : consigne de départ selon le bloc, bibliothèque ou libre", () => {
  const s = startPrescription("squat", "series");
  assert.ok(s.sets && s.reps && s.restSec);
  const c = startPrescription("squat", "circuit");
  assert.equal(c.sets, undefined);
  assert.equal(c.restSec, undefined);
  assert.deepEqual(startPrescription("squat", "intervalles"), { sec: 30 });
  const mk = ids();
  const lib = makeItem({ exerciseId: "squat" }, "series", mk);
  assert.equal(lib.exerciseId, "squat");
  assert.equal(lib.id, "itm-t1");
  assert.ok(Array.isArray(lib.alternatives) && lib.alternatives.length <= 3);
  const free = makeItem({ name: "Squat barre" }, "series", mk);
  assert.equal(free.exerciseId, undefined, "un exercice libre n'est pas relié d'office");
  assert.equal(free.name, "Squat barre");
  assert.equal(makeItem({ name: "   " }, "series", mk).name, "Exercice");
});

test("exercices : patch, ajout, suppression, duplication, déplacement entre blocs (on saute le texte)", () => {
  const p = sample();
  assert.deepEqual(patchItem(p, "i1", { kg: 60 }).sessions[0].blocks[0].items[0].kg, 60);
  assert.equal(patchItem(p, "i1", { sets: 4 }), p);
  const mk = ids();
  const it = makeItem({ exerciseId: "gainage" }, "series", mk);
  assert.deepEqual(addItem(p, "b1", it, "i1").sessions[0].blocks[0].items.map(x => x.id), ["i1", it.id, "i2"]);
  assert.deepEqual(removeItem(p, "i2").sessions[0].blocks[0].items.map(x => x.id), ["i1"]);
  const d = duplicateItem(p, "i1", mk);
  assert.deepEqual(d.program.sessions[0].blocks[0].items.map(x => x.id), ["i1", d.id, "i2"]);
  // Dans le bloc
  assert.deepEqual(moveItem(p, "i2", -1).sessions[0].blocks[0].items.map(x => x.id), ["i2", "i1"]);
  // Au bord : passe dans le bloc de séries suivant, par-dessus le bloc de texte
  const down = moveItem(p, "i2", 1);
  assert.deepEqual(down.sessions[0].blocks[0].items.map(x => x.id), ["i1"]);
  assert.deepEqual(down.sessions[0].blocks[2].items.map(x => x.id), ["i2", "i3"]);
  const up = moveItem(p, "i3", -1);
  assert.deepEqual(up.sessions[0].blocks[0].items.map(x => x.id), ["i1", "i2", "i3"]);
  assert.equal(moveItem(p, "i1", -1), p, "rien au-dessus : même objet");
  assert.deepEqual(itemMoves(p, "i1"), { up: false, down: true });
  assert.deepEqual(itemMoves(p, "i3"), { up: true, down: false });
  assert.deepEqual(itemMoves(p, "i4"), { up: false, down: false });
});

test("duplicateProgram : copie de la bibliothèque, ids internes gardés, modèle d'origine intact", () => {
  const t = getTemplate("tpl-haut-bas");
  assert.ok(t);
  const before = JSON.stringify(t);
  const c = duplicateProgram(/** @type {any} */ (t), { id: "prg-copie", now: 1000 });
  assert.equal(c.id, "prg-copie");
  assert.equal(c.version, 1);
  assert.equal(c.updatedAt, 1000);
  assert.equal(c.clientId, undefined);
  assert.equal(c.templateId, undefined);
  assert.equal(c.source?.kind, "bibliotheque");
  assert.deepEqual(c.sessions.map(s => s.id), t.sessions.map(s => s.id));
  assert.deepEqual(validateProgram(c), []);
  assert.equal(JSON.stringify(t), before, "le modèle de la bibliothèque n'est pas modifié");
  c.sessions[0].name = "Changé";
  assert.notEqual(t.sessions[0].name, "Changé", "copie profonde");
});

test("reviewDraft : signalements lisibles rattachés à leur élément", () => {
  const p = sample();
  assert.deepEqual(reviewDraft(p), []);
  const empty = { ...p, sessions: [...p.sessions, newSession({ id: "s3", name: "Séance C" })] };
  const r1 = reviewDraft(empty);
  assert.equal(r1.length, 1);
  assert.equal(r1[0].sessionId, "s3");
  assert.match(r1[0].text, /Séance C est vide/);
  const bad = patchItem(p, "i1", { reps: [12, 8] });
  const r2 = reviewDraft(bad);
  assert.ok(r2.some(x => x.itemId === "i1" && x.level === "error" && /répétitions/.test(x.text)), JSON.stringify(r2));
  const novol = patchItem(p, "i3", { sets: undefined, reps: undefined });
  assert.ok(reviewDraft(novol).some(x => x.itemId === "i3" && /séries et répétitions à préciser/.test(x.text)));
  const noName = { ...p, name: "" };
  assert.ok(reviewDraft(noName).some(x => x.id === "v:name"));
  const fixe = { ...p, schedule: { mode: "fixe", days: [] } };
  assert.ok(reviewDraft(/** @type {any} */ (fixe)).some(x => x.id === "v:schedule"));
  assert.ok(reviewDraft({ ...p, sessions: [] }).some(x => x.id === "s:none"));
  for (const x of [...r1, ...r2]) assert.doesNotMatch(x.text, /undefined|NaN|null/);
});

/** Programme « importé » et ses lignes d'origine. */
function imported() {
  const lines = [
    "PROGRAMME REPRISE - Coach Léa",
    "Objectif : se remettre en route",
    "Séance A",
    "Squat 4x8",
    "Pompes 3x10",
    "Finir par 5 min de marche",
    "Séance B",
    "Gainage 3x30s",
    "Respirer calmement",
    "Bien s'hydrater",
  ];
  const p = repairProgram(newProgram({
    id: "prg-imp",
    name: "Reprise",
    sessions: [
      newSession({ id: "sa", name: "Séance A", blocks: [newBlock("series", { id: "ba", items: [newItem("squat", { id: "ia", sets: 4, reps: [8, 8], sourceText: "Squat 4x8" }), newItem("pompes", { id: "ib", sets: 3, reps: [10, 10], sourceText: "Pompes 3x10" })] })] }),
      newSession({ id: "sb", name: "Séance B", blocks: [newBlock("series", { id: "bb", items: [newItem("gainage", { id: "ic", sets: 3, sec: 30, sourceText: "Gainage 3x30s" })] })] }),
    ],
  }));
  return { p, lines };
}

test("sourceIndex : chaque élément retrouve sa ligne d'origine, et inversement", () => {
  const { p, lines } = imported();
  const { byNode, byLine } = sourceIndex(p, lines);
  assert.deepEqual(byNode.get("sa"), [2]);
  assert.deepEqual(byNode.get("ia"), [3]);
  assert.deepEqual(byNode.get("ib"), [4]);
  assert.deepEqual(byNode.get("sb"), [6]);
  assert.deepEqual(byNode.get("ic"), [7]);
  assert.deepEqual(byLine.get(3), ["ia"]);
  assert.equal(byLine.get(0), undefined);
  assert.deepEqual(sourceIndex(p, /** @type {any} */ (null)).byNode.size, 0);
});

test("keepUnmapped : rien n'est perdu, chaque ligne reste à sa place dans le document", () => {
  const { p, lines } = imported();
  const unmapped = ["PROGRAMME REPRISE - Coach Léa", "Objectif : se remettre en route", "Finir par 5 min de marche", "Respirer calmement", "Bien s'hydrater", "Ligne introuvable"];
  const { program, kept } = keepUnmapped(p, lines, unmapped, ids());
  // En-tête → notes du programme
  assert.match(program.notes || "", /PROGRAMME REPRISE - Coach Léa\nObjectif : se remettre en route/);
  // « Finir par 5 min de marche » : bloc de texte dans la séance A, après le bloc des exercices
  const a = program.sessions[0];
  assert.deepEqual(a.blocks.map(b => b.type), ["series", "texte"]);
  assert.equal(a.blocks[1].text, "Finir par 5 min de marche");
  // Séance B : les deux lignes consécutives forment un seul bloc ; la ligne introuvable va à la fin de la dernière séance
  const b = program.sessions[1];
  assert.deepEqual(b.blocks.map(x => x.type), ["series", "texte", "texte"]);
  assert.equal(b.blocks[1].text, "Respirer calmement\nBien s'hydrater");
  assert.equal(b.blocks[2].text, "Ligne introuvable");
  assert.equal(kept.length, 4);
  assert.equal(kept[0].id, "notes:0");
  assert.deepEqual(validateProgram(program), []);
  // Aucune ligne perdue
  const text = [program.notes || "", ...program.sessions.flatMap(s => s.blocks.map(x => x.text || ""))].join("\n");
  for (const u of unmapped) assert.ok(text.includes(u), u);
  // Sans ligne non comprise : même objet
  assert.equal(keepUnmapped(p, lines, []).program, p);
});

test("keepUnmapped : plusieurs groupes dans une même séance gardent l'ordre du document", () => {
  const lines = ["Séance A", "Note 1", "Squat 4x8", "Note 2", "Pompes 3x10", "Note 3"];
  const p = newProgram({
    id: "prg-o", name: "Ordre",
    sessions: [newSession({ id: "sa", name: "Séance A", blocks: [
      newBlock("series", { id: "b1", items: [newItem("squat", { id: "ia", sets: 4, reps: [8, 8], sourceText: "Squat 4x8" })] }),
      newBlock("series", { id: "b2", items: [newItem("pompes", { id: "ib", sets: 3, reps: [10, 10], sourceText: "Pompes 3x10" })] }),
    ] })],
  });
  const { program } = keepUnmapped(p, lines, ["Note 1", "Note 2", "Note 3"], ids());
  const seq = program.sessions[0].blocks.map(b => (b.type === "texte" ? b.text : b.id));
  assert.deepEqual(seq, ["Note 1", "b1", "Note 2", "b2", "Note 3"]);
});

test("import d'exemple : chaque ligne du document est reliée à un élément ou gardée en texte", async () => {
  const { sampleImport } = await import("../../src/ai/fallback.js");
  const r = sampleImport(1_700_000_000_000);
  const linked = repairProgram(r.program, { linkExercises: true });
  const { program, kept } = keepUnmapped(linked, r.lines, r.unmapped, ids());
  assert.deepEqual(validateProgram(program), []);
  assert.equal(kept.length, 1, "les deux dernières lignes, consécutives, forment un seul bloc");
  const { byNode, byLine } = sourceIndex(program, r.lines);
  assert.deepEqual(byNode.get(program.sessions[0].id), [3], "« Séance A » retrouve « SÉANCE A - Force »");
  const orphans = r.lines.map((l, k) => (byLine.has(k) ? null : l)).filter(Boolean);
  assert.deepEqual(orphans, [r.lines[0]], "seul le titre du document reste sans élément");
  const { items, linked: n } = countItems(program);
  assert.ok(items >= 15 && n >= items - 3, `${n} exercices reliés sur ${items}`);
});
