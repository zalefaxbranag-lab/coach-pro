// Brouillon de programme (src/views/coach/editor-model.js) : opérations pures de l'éditeur et de la relecture d'import.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newProgram, newSession, newBlock, newItem, validateProgram, repairProgram, diffPrograms } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import {
  patchOf, findPath, averageMinutes, countItems, isChained, nextSessionName, patchSession, moveSession, removeSession,
  addSession, duplicateSession, patchBlock, moveBlock, removeBlock, duplicateBlock, addBlock, setBlockType,
  startPrescription, makeItem, patchItem, addItem, removeItem, duplicateItem, moveItem, itemMoves, duplicateProgram,
  reviewDraft, sourceIndex, keepUnmapped, letterOf, demoLinkOf, fixDemoLinks, sameContent, programToSave,
  weekPlan, weekPlanParts, weekPlanText, DAY_SHORT,
} from "../../src/views/coach/editor-model.js";
import { readFileSync } from "node:fs";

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

test("CP-03 : un bloc ne devient jamais une consigne qui cache ses exercices", async () => {
  const { addTextAbove } = await import("../../src/views/coach/editor-model.js");
  const p = sample();
  const n0 = countItems(p).items;
  // Remplacer par une consigne : les exercices sont retirés (comptes et changements justes), jamais cachés.
  const t = setBlockType(p, "b1", "texte");
  const b = t.sessions[0].blocks[0];
  assert.equal(b.id, "b1");
  assert.equal(b.type, "texte");
  assert.deepEqual(b.items, []);
  assert.equal(b.text, "");
  assert.equal(b.rounds, undefined);
  assert.equal(countItems(t).items, n0 - 2);
  const diff = diffPrograms(p, t).map(c => c.label);
  assert.ok(diff.some(l => /Retrait : Squat/.test(l)), diff.join(" | "));
  // Garder les exercices : une consigne vide est ajoutée au-dessus du bloc, qui ne change pas.
  const mk = ids();
  const a = addTextAbove(p, "b1", mk);
  assert.deepEqual(a.program.sessions[0].blocks.map(x => x.id), [a.id, "b1", "b2", "b3"]);
  assert.equal(a.program.sessions[0].blocks[0].type, "texte");
  assert.deepEqual(a.program.sessions[0].blocks[1], p.sessions[0].blocks[0]);
  assert.equal(countItems(a.program).items, n0);
  assert.deepEqual(diffPrograms(p, a.program).map(c => c.label), ["Ajout : consigne (Séance A)"]);
  assert.deepEqual(addTextAbove(p, "nope", mk), { program: p, id: null });
  // Programme plus ancien : une consigne qui garde des exercices est signalée, et un autre type les rend visibles.
  /** @type {any} */
  const old = structuredClone(p);
  old.sessions[0].blocks[0].type = "texte";
  old.sessions[0].blocks[0].text = "Échauffement";
  assert.ok(reviewDraft(old).some(x => x.id === "b:b1:cache" && /cache 2 exercices/.test(x.text)));
  const back = setBlockType(old, "b1", "series");
  assert.equal(back.sessions[0].blocks[0].items.length, 2);
  assert.ok(!reviewDraft(back).some(x => x.id === "b:b1:cache"));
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

test("duplicateProgram : la copie d'un élève devient un programme à part, sans ses empreintes de copie", () => {
  const t = getTemplate("tpl-haut-bas");
  assert.ok(t);
  const own = /** @type {any} */ ({ ...JSON.parse(JSON.stringify(t)), id: "prg-eleve", clientId: "c1", templateId: "tpl-haut-bas", templateVersion: 3,
    assignedAt: 500, templateItems: { x: "abc" }, templateHead: { name: "n1", weeks: "8", notes: "n2" },
    templateSessions: [{ id: "s1", name: "a", blocks: [{ id: "b1", sig: "c", items: ["x"] }] }] });
  const c = /** @type {any} */ (duplicateProgram(own, { id: "prg-neuf", now: 2000 }));
  for (const k of ["clientId", "templateId", "templateVersion", "assignedAt", "templateItems", "templateHead", "templateSessions"]) assert.equal(c[k], undefined, k);
  assert.deepEqual(validateProgram(c), []);
  assert.equal(own.templateHead.weeks, "8", "la copie de l'élève n'est pas modifiée");
  assert.equal(own.templateSessions.length, 1, "ses empreintes non plus");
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

test("lien vers la démo du coach (K4) : complété, vérifié, gardé à l'enregistrement", () => {
  assert.equal(demoLinkOf("https://youtu.be/abc123"), "https://youtu.be/abc123");
  assert.equal(demoLinkOf("  youtu.be/abc123 "), "https://youtu.be/abc123", "collé sans https:// : complété");
  assert.equal(demoLinkOf("www.instagram.com/reel/xyz/"), "https://www.instagram.com/reel/xyz/");
  assert.equal(demoLinkOf("http://exemple.fr/video"), "https://exemple.fr/video", "http devient https");
  for (const bad of ["", "   ", "youtube", "javascript:alert(1)", "ftp://exemple.fr/v", `https://exemple.fr/${"a".repeat(300)}`, "https://exemple .fr", 42, null]) {
    assert.equal(demoLinkOf(bad), "", String(bad).slice(0, 30));
  }
  const p = patchItem(patchItem(sample(), "i1", { videoUrl: "youtu.be/squat" }), "i3", { videoUrl: "pas un lien" });
  assert.deepEqual(reviewDraft(p).filter(x => x.id.endsWith(":video")).map(x => x.itemId), ["i3"], "seul le lien invalide est signalé");
  const fixed = fixDemoLinks(p);
  assert.equal(findPath(fixed, "i1")?.item?.videoUrl, "https://youtu.be/squat");
  assert.ok(!("videoUrl" in /** @type {any} */ (findPath(fixed, "i3")?.item)), "invalide : retiré, comme le ferait le moteur");
  assert.equal(validateProgram(fixed).length, 0);
  const plain = sample();
  assert.equal(fixDemoLinks(plain), plain, "même objet sans lien");
  assert.equal(repairProgram(fixed).sessions[0].blocks[0].items[0].videoUrl, "https://youtu.be/squat", "gardé par la normalisation du domaine");
});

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
  // En-tête → notes privées du coach (jamais montrées à l'élève), pas les consignes pour l'élève
  assert.match(program.coachNotes || "", /PROGRAMME REPRISE - Coach Léa\nObjectif : se remettre en route/);
  assert.doesNotMatch(program.notes || "", /PROGRAMME REPRISE/);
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
  const text = [program.notes || "", program.coachNotes || "", ...program.sessions.flatMap(s => s.blocks.map(x => x.text || ""))].join("\n");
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

test("assigner (K7) : un programme d'élève sert de source, dupliqué puis assigné en un seul changement", async () => {
  const { simulate } = await import("../../src/demo/simulate.js");
  const E = await import("../../src/engine/index.js");
  const { sourceOf, assignFrom } = await import("../../src/views/coach/assign.js");
  const now = Date.parse("2026-12-20T09:00:00Z");
  const w = simulate({ seed: 20261220, now });
  const [julie, other] = w.clients.filter(c => E.programFor(w, c.id));
  const own = /** @type {any} */ (E.programFor(w, julie.id));
  assert.equal(sourceOf(w, "tpl-haut-bas")?.id, "tpl-haut-bas", "modèle de la bibliothèque");
  assert.equal(sourceOf(w, own.id), own, "programme d'élève");
  assert.equal(sourceOf(w, "inconnu"), null);
  const n = assignFrom(w, own, [julie.id, other.id], "prg_cycle2", now);
  const copy = /** @type {any} */ (E.templateOf(n, "prg_cycle2"));
  assert.ok(copy && !copy.clientId, "copie rangée dans « Mes programmes »");
  assert.equal(copy.name, own.name);
  for (const c of [julie, other]) {
    const p = /** @type {any} */ (E.programFor(n, c.id));
    assert.equal(p.templateId, "prg_cycle2", `${c.firstName} suit la copie`);
    assert.equal(p.sessions.length, own.sessions.length);
  }
  assert.ok(n.programs.some(p => p.id === own.id), "l'ancien programme reste dans son historique");
  assert.deepEqual(assignFrom(w, own, [julie.id, other.id], "prg_cycle2", now), n, "rejouable (annuler, rejouer)");
  assert.equal(assignFrom(w, own, [], "prg_x", now), w, "personne de choisi : rien ne change");
  const t = /** @type {any} */ (sourceOf(w, "tpl-haut-bas"));
  assert.deepEqual(assignFrom(w, t, [julie.id], "inutile", now), E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: [julie.id] }, now), "modèle : assignation directe");
});

test("assigner (K7) : commencer à la fin du programme actuel (l'élève garde le sien) ou le remplacer tout de suite", async () => {
  const { simulate } = await import("../../src/demo/simulate.js");
  const E = await import("../../src/engine/index.js");
  const { addDays } = await import("../../src/lib/dates.js");
  const { sourceOf, assignFrom, laterOf } = await import("../../src/views/coach/assign.js");
  const now = Date.parse("2026-12-20T09:00:00Z");
  const w = simulate({ seed: 20261220, now });
  const [a, b] = w.clients.filter(c => { const pp = E.programProgress(w, c.id, now); return !!pp && !pp.over; });
  const pa = /** @type {any} */ (E.programProgress(w, a.id, now)), pb = /** @type {any} */ (E.programProgress(w, b.id, now));
  // Qui peut attendre la fin de son programme : ceux dont le programme en cours a une fin à venir.
  assert.deepEqual(laterOf(w, [a.id, b.id, "personne"], now).map(l => [l.id, l.startsOn]), [[a.id, addDays(pa.endsOn, 1)], [b.id, addDays(pb.endsOn, 1)]]);
  const invited = E.addClient(w, { firstName: "Zoé", level: "complet", goal: { type: "force", label: "Force" }, templateId: "tpl-haut-bas", id: "zoe" }, now);
  assert.deepEqual(laterOf(invited, ["zoe"], now), [], "invitée pas encore arrivée : elle commence tout de suite");

  const t = /** @type {any} */ (sourceOf(w, "tpl-force-5x5"));
  const before = /** @type {any} */ (E.programFor(w, a.id));
  // À la fin du programme actuel : il le garde, le nouveau attend son jour.
  const n = assignFrom(w, t, [a.id], "inutile", now, [a.id]);
  const ca = /** @type {any} */ (E.clientOf(n, a.id));
  assert.equal(/** @type {any} */ (E.programFor(n, a.id)).id, before.id, "programme actuel gardé");
  assert.equal(ca.nextProgram.startsOn, addDays(pa.endsOn, 1));
  const pp = /** @type {any} */ (E.programProgress(n, a.id, now));
  assert.deepEqual(pp.next, { programId: ca.nextProgram.programId, name: t.name, startsOn: ca.nextProgram.startsOn });
  assert.ok(n.messages.some(m => m.clientId === a.id && /Il prend la suite de ton programme actuel le/.test(m.text)), "l'élève est prévenu de la date");
  assert.deepEqual(assignFrom(w, t, [a.id], "inutile", now, [a.id]), n, "rejouable (annuler, rejouer)");
  // Tout de suite : comme avant, et un cycle prévu est remplacé.
  const m = assignFrom(n, t, [a.id], "inutile", now + 60_000, []);
  assert.notEqual(/** @type {any} */ (E.programFor(m, a.id)).id, before.id);
  assert.equal(/** @type {any} */ (E.clientOf(m, a.id)).nextProgram, undefined);
  assert.equal(/** @type {any} */ (E.programProgress(m, a.id, now + 60_000)).next ?? null, null, "plus aucun cycle prévu");
  // Sa copie reste de côté avec le programme d'avant, tant que le coach peut y revenir (VC-07) : elle reviendrait avec lui.
  assert.equal(/** @type {any} */ (E.clientOf(m, a.id)).pastPrograms.slice(-1)[0].next.programId, ca.nextProgram.programId);
  assert.equal(E.programsBefore(m, a.id, now + 60_000)[0].next?.startsOn, ca.nextProgram.startsOn);
  // Un programme jamais commencé n'a rien à retrouver : la copie qui attendait est retirée.
  const fresh = assignFrom(assignFrom(w, t, [a.id], "inutile", now, []), t, [a.id], "inutile", now + 30_000, [a.id]), over = assignFrom(fresh, t, [a.id], "inutile", now + 60_000, []);
  const gone = /** @type {any} */ (E.clientOf(fresh, a.id)).nextProgram;
  assert.ok(gone && !over.programs.some(p => p.id === gone.programId), "la copie qui attendait est retirée");
  // Plusieurs élèves : chacun selon son cas.
  const mix = assignFrom(w, t, [a.id, b.id], "inutile", now, [a.id]);
  assert.ok(/** @type {any} */ (E.clientOf(mix, a.id)).nextProgram);
  assert.equal(/** @type {any} */ (E.clientOf(mix, b.id)).nextProgram, undefined);
  assert.equal(/** @type {any} */ (E.programFor(mix, b.id)).templateId, t.id);
  assert.deepEqual(assignFrom(w, t, [b.id], "inutile", now, [a.id]), E.assignProgram(w, { templateId: t.id, clientIds: [b.id] }, now), "seulement les élèves choisis");
  // Programme d'un élève comme source : dupliqué, puis prévu à la fin du programme actuel.
  const d = assignFrom(w, before, [b.id], "prg_cycle3", now, [b.id]);
  const cb = /** @type {any} */ (E.clientOf(d, b.id));
  assert.ok(E.templateOf(d, "prg_cycle3"));
  assert.equal(/** @type {any} */ (E.programFor(d, b.id)).id, /** @type {any} */ (E.programFor(w, b.id)).id);
  assert.equal(/** @type {any} */ (d.programs.find(p => p.id === cb.nextProgram.programId)).templateId, "prg_cycle3");
});

test("cycle suivant prévu (K7) : lu pour la carte « Ensuite », démarré ou annulé par le moteur", async () => {
  const { simulate } = await import("../../src/demo/simulate.js");
  const E = await import("../../src/engine/index.js");
  const { sourceOf, assignFrom } = await import("../../src/views/coach/assign.js");
  const { nextCycleOf, dayLabel } = await import("../../src/views/coach/programs-bits.js");
  const now = Date.parse("2026-12-20T09:00:00Z");
  const w = simulate({ seed: 20261220, now });
  const c = /** @type {any} */ (w.clients.find(x => { const pp = E.programProgress(w, x.id, now); return !!pp && !pp.over; }));
  const before = /** @type {any} */ (E.programFor(w, c.id));
  assert.equal(nextCycleOf(w, c.id), null, "rien de prévu");
  const n = assignFrom(w, /** @type {any} */ (sourceOf(w, "tpl-haut-bas")), [c.id], "inutile", now, [c.id]);
  const x = /** @type {any} */ (nextCycleOf(n, c.id));
  assert.equal(x.program.name, "Haut / Bas");
  assert.equal(x.current.id, before.id);
  assert.equal(x.startsOn, /** @type {any} */ (E.clientOf(n, c.id)).nextProgram.startsOn);
  assert.equal(dayLabel("2026-12-28"), "lundi 28 déc.");
  assert.equal(nextCycleOf(n, "personne"), null);
  assert.equal(nextCycleOf({ ...n, programs: n.programs.filter(p => p.id !== x.program.id) }, c.id), null, "copie introuvable : pas de carte");
  // « Démarrer maintenant » : le cycle devient son programme, semaine 1 dès aujourd'hui.
  const later = now + 3_600_000;
  const started = E.startNextProgramNow(n, { clientId: c.id }, later);
  assert.equal(nextCycleOf(started, c.id), null);
  assert.equal(/** @type {any} */ (E.programFor(started, c.id)).id, x.program.id);
  assert.equal(/** @type {any} */ (E.programProgress(started, c.id, later)).week, 1);
  // « Annuler » : il garde son programme, la copie en attente disparaît.
  const cancelled = E.cancelNextProgram(n, { clientId: c.id }, later);
  assert.equal(nextCycleOf(cancelled, c.id), null);
  assert.equal(/** @type {any} */ (E.programFor(cancelled, c.id)).id, before.id);
  assert.ok(!cancelled.programs.some(p => p.id === x.program.id));
  assert.ok(cancelled.messages.some(m => m.clientId === c.id && /Haut \/ Bas prévu le .* est annulé/.test(m.text)));
});

test("éditeur : enregistrer un brouillon ne remet jamais un ancien jour de début (« Démarrer maintenant » pendant l'édition)", async () => {
  const { simulate } = await import("../../src/demo/simulate.js");
  const E = await import("../../src/engine/index.js");
  const { sourceOf, assignFrom } = await import("../../src/views/coach/assign.js");
  const now = Date.parse("2026-12-20T09:00:00Z");
  const w = simulate({ seed: 20261220, now });
  const c = /** @type {any} */ (w.clients.find(x => { const pp = E.programProgress(w, x.id, now); return !!pp && !pp.over; }));
  const n = assignFrom(w, /** @type {any} */ (sourceOf(w, "tpl-haut-bas")), [c.id], "inutile", now, [c.id]);
  const pid = /** @type {any} */ (E.clientOf(n, c.id)).nextProgram.programId;
  const draft = /** @type {any} */ ({ ...n.programs.find(p => p.id === pid), name: "Haut / Bas (Julie)" }); // ouvert avant le démarrage
  const started = E.startNextProgramNow(n, { clientId: c.id }, now + 60_000);
  const fresh = /** @type {any} */ (started.programs.find(p => p.id === pid));
  assert.notEqual(fresh.assignedAt, draft.assignedAt, "le démarrage a redaté la copie");
  assert.equal(sameContent(draft, { ...fresh, name: draft.name }), true, "seul le jour de début diffère : rien de modifié");
  const toSave = /** @type {any} */ (programToSave(draft));
  assert.equal("assignedAt" in toSave, false);
  assert.equal(toSave.name, "Haut / Bas (Julie)");
  const saved = E.updateProgram(started, { program: toSave }, now + 120_000);
  const after = /** @type {any} */ (saved.programs.find(p => p.id === pid));
  assert.equal(after.assignedAt, fresh.assignedAt, "le jour de début du monde est gardé");
  assert.equal(after.name, "Haut / Bas (Julie)");
  assert.equal(/** @type {any} */ (E.programProgress(saved, c.id, now + 120_000)).week, 1);
  assert.equal(/** @type {any} */ (programToSave({ ...draft, name: "  " })).name, "Programme sans nom");
});

test("charges par haltère : « 12 kg par haltère » pour un exercice aux haltères (les mots de l'élève), rien d'autre ne change", async () => {
  const { perHandText } = await import("../../src/views/coach/editor-plan.js");
  const { isPerHand } = await import("../../src/domain/exercises.js");
  assert.equal(isPerHand("fentes-marchees"), true);
  assert.equal(perHandText("3 × 10 · 12 kg · repos 1 min 30", "fentes-marchees"), "3 × 10 · 12 kg par haltère · repos 1 min 30");
  assert.equal(perHandText("3 × 10 · 12,5 kg", "developpe-couche-halteres"), "3 × 10 · 12,5 kg par haltère");
  assert.equal(perHandText("4 × 6 · 60 kg", "squat"), "4 × 6 · 60 kg", "barre : charge totale");
  assert.equal(perHandText("3 × 10 · 75 % du max", "fentes-marchees"), "3 × 10 · 75 % du max");
  assert.equal(perHandText("3 × 10 · 12 kg", undefined), "3 × 10 · 12 kg");
});

/* ---------- Semaine en rythme fixe : ce que la relecture et l'éditeur affichent = ce que l'agenda fera ---------- */

/** Programme de Karim tel que l'IA l'a lu (fixture de coach-b-import), séances rangées dans `order`. @param {string[]} [order] */
function karimProgram(order) {
  const p = JSON.parse(readFileSync(new URL("./coach-b-import-karim.json", import.meta.url), "utf8")).program;
  return order ? { ...p, sessions: order.map(n => p.sessions.find((/** @type {any} */ s) => s.name === n)) } : p;
}

test("semaine en rythme fixe : « Lun : Séance A · Mar : Séance C · … » seulement quand chaque séance a son jour", () => {
  const v7 = karimProgram(["Séance A", "Séance C", "Séance B", "Séance D"]);
  assert.equal(weekPlanText(v7), "Lun : Séance A · Mar : Séance C · Jeu : Séance B · Sam : Séance D");
  assert.deepEqual(weekPlan(v7), { kind: "jours", days: [1, 2, 4, 6], dayOf: [1, 2, 4, 6] });
  assert.equal(weekPlanText(karimProgram()), "Lun : Séance A · Mar : Séance B · Jeu : Séance C · Sam : Séance D");
  // Jours dans le désordre ou en double : triés comme le moteur
  assert.equal(weekPlanText({ ...v7, schedule: { mode: "fixe", days: [6, 1, 4, 2, 2] } }), "Lun : Séance A · Mar : Séance C · Jeu : Séance B · Sam : Séance D");
  // Un multiple : une semaine sur deux
  const eight = { ...v7, sessions: [...v7.sessions, ...v7.sessions.map((/** @type {any} */ s) => ({ ...s, id: `${s.id}-2`, name: `${s.name} bis` }))] };
  assert.equal(weekPlanText(eight), "Lun : Séance A / Séance A bis · Mar : Séance C / Séance C bis · Jeu : Séance B / Séance B bis · Sam : Séance D / Séance D bis (une semaine sur deux)");
  // Pas un multiple : l'ordre de rotation, sans jours
  const three = { ...v7, sessions: v7.sessions.slice(0, 3) };
  assert.deepEqual(weekPlan(three), { kind: "ordre", days: [1, 2, 4, 6] });
  assert.equal(weekPlanText(three), "Séances enchaînées dans l'ordre : Séance A, Séance C, Séance B — 4 jours par semaine (lun · mar · jeu · sam)");
  assert.equal(weekPlanText({ ...v7, sessions: v7.sessions.slice(0, 1), schedule: { mode: "fixe", days: [1, 4] } }), "Toujours la même séance : Séance A — 2 jours par semaine (lun · jeu)");
  // Le jour déjà écrit dans le nom n'est pas répété (seulement s'il s'agit du même jour)
  const named = (/** @type {string[]} */ ...names) => ({ ...v7, sessions: v7.sessions.map((/** @type {any} */ s, i) => ({ ...s, name: names[i] })) });
  assert.equal(weekPlanText(named("LUNDI – PUSH", "Mardi : Pull", "jeu. Jambes", "Samedi")), "Lun : PUSH · Mar : Pull · Jeu : Jambes · Sam : Samedi");
  assert.equal(weekPlanText(named("Mardi – Push", "Lunges", "Jeudi-Haut", "Dimanche long")), "Lun : Mardi – Push · Mar : Lunges · Jeu : Haut · Sam : Dimanche long");
  const runs = { ...v7, sessions: ["S1", "S2", "S3"].flatMap(w => ["Lundi", "Mardi", "Jeudi", "Samedi"].map((d, i) => ({ ...v7.sessions[i], id: `${d}-${w}`, name: `${d} ${w}` }))) };
  assert.equal(weekPlanText(runs), "Lun : S1 / S2 / S3 · Mar : S1 / S2 / S3 · Jeu : S1 / S2 / S3 · Sam : S1 / S2 / S3 (une semaine sur trois)");
  // Rythme souple ou sans séance : rien
  assert.equal(weekPlan({ ...v7, schedule: { mode: "souple", perWeek: 3 } }), null);
  assert.equal(weekPlanText({ ...v7, sessions: [] }), "");
  assert.equal(weekPlanParts({ ...v7, schedule: { mode: "souple", perWeek: 3 } }), null);
});

test("semaine en rythme fixe : l'affichage dit la même chose que l'agenda, même pour un départ un mercredi", async () => {
  const E = await import("../../src/engine/index.js");
  const { simulate } = await import("../../src/demo/simulate.js");
  const { DEMO_SEED } = await import("../../src/config.js");
  const { tsAt, weekday } = await import("../../src/lib/dates.js");
  const v7 = karimProgram(["Séance A", "Séance C", "Séance B", "Séance D"]);
  const shown = new Set(/** @type {{ parts: string[] }} */ (weekPlanParts(v7)).parts);
  for (const start of ["2026-12-21", "2026-12-23", "2026-12-26"]) {
    const now = tsAt(start, 10, 0, "Europe/Paris");
    let w = simulate({ seed: DEMO_SEED, now });
    w = E.updateProgram(w, { program: { ...v7, id: "prg-karim", updatedAt: now } }, now);
    w = E.assignProgram(w, { templateId: "prg-karim", clientIds: ["emilie"] }, now);
    const planned = E.agendaFor(w, "emilie", now).days.filter(d => d.date >= start && d.kind === "seance").slice(0, 8);
    assert.equal(planned.length, 8);
    for (const d of planned) assert.ok(shown.has(`${DAY_SHORT[weekday(d.date) - 1]} : ${d.name}`), `départ le ${start} : ${d.date} ${d.name}`);
    if (start === "2026-12-23") assert.deepEqual(planned.slice(0, 4).map(d => d.name), ["Séance B", "Séance D", "Séance A", "Séance C"], "jeudi B, samedi D, lundi A, mardi C");
  }
});

test("lignes d'origine : une séance est reliée à son titre, pas à la ligne de planning qui commence par son nom", () => {
  const r = JSON.parse(readFileSync(new URL("./coach-b-import-karim.json", import.meta.url), "utf8"));
  const idx = sourceIndex(r.program, r.lines);
  assert.deepEqual(r.program.sessions.map((/** @type {any} */ s) => (idx.byNode.get(s.id) || []).map(k => r.lines[k].slice(0, 9))), [["Séance A "], ["Séance B "], ["Séance C "], ["Séance D "]]);
  assert.equal(idx.byLine.get(r.lines.findIndex((/** @type {string} */ l) => l.startsWith("Séance A Séance C"))), undefined);
});

test("modèle modifié (K7) : une copie en attente est dite « Prochain programme, dès le … », le programme en cours ne bouge pas", async () => {
  const E = await import("../../src/engine/index.js");
  const { simulate } = await import("../../src/demo/simulate.js");
  const { DEMO_SEED } = await import("../../src/config.js");
  const { propagationWhere, propagationNote, propagationGroups, appliedText, dayLabel } = await import("../../src/views/coach/programs-bits.js");
  const now = Date.parse("2026-12-20T09:00:00Z");
  let w = simulate({ seed: DEMO_SEED, now });
  w = E.updateProgram(w, { program: { ...karimProgram(), id: "prg-karim", updatedAt: now } }, now);
  // Émilie : cycle suivant prévu à la fin de son programme (copie en attente). Hugo : le suit tout de suite.
  w = E.assignProgram(w, { templateId: "prg-karim", clientIds: ["emilie"], start: "apres_actuel" }, now);
  w = E.assignProgram(w, { templateId: "prg-karim", clientIds: ["hugo"] }, now);
  const current = /** @type {any} */ (E.programFor(w, "emilie"));
  const startsOn = /** @type {any} */ (E.clientOf(w, "emilie")).nextProgram.startsOn;
  assert.notEqual(current.templateId, "prg-karim", "son programme en cours vient d'ailleurs");
  // Le coach modifie le modèle.
  const t = /** @type {any} */ (E.templateOf(w, "prg-karim"));
  const later = now + 3_600_000;
  w = E.updateProgram(w, { program: { ...t, sessions: t.sessions.map((/** @type {any} */ s, /** @type {number} */ i) => (i ? s : { ...s, name: "Séance A force" })) } }, later);
  const preview = E.propagationPreview(w, "prg-karim");
  const emilie = /** @type {any} */ (preview.find(e => e.clientId === "emilie")), hugo = /** @type {any} */ (preview.find(e => e.clientId === "hugo"));
  assert.equal(emilie.pending, true);
  const nb = (/** @type {string} */ x) => x.replace(/\u00a0/g, " ");
  assert.equal(nb(propagationWhere(w, emilie)), `Prochain programme, dès le ${dayLabel(startsOn)}`);
  assert.equal(propagationWhere(w, emilie), "Prochain programme, dès\u00a0le\u00a0dimanche\u00a027\u00a0déc.", "la date ne se coupe pas");
  assert.equal(propagationWhere(w, hugo), "", "programme en cours seulement : rien à préciser");
  // Ce que la feuille annonce est vrai : le programme en cours d'Émilie reste tel quel, sa copie en attente change.
  const applied = E.propagateTemplate(w, { templateId: "prg-karim", clientIds: ["emilie"] }, later + 1);
  assert.deepEqual(E.programFor(applied, "emilie"), current);
  assert.equal(/** @type {any} */ (applied.programs.find(p => p.id === emilie.programIds[0])).sessions[0].name, "Séance A force");
  // En-tête de la feuille et toast, selon les copies touchées : seuls les changements listés s'appliquent, ce que le
  // coach a changé pour l'élève reste (fusion à trois voies, CP-01) ; avec un conflit, le choix est dit.
  const keep = (/** @type {string} */ who) => `Seuls ces changements s'appliquent : ce que tu as changé pour ${who} reste.`;
  assert.equal(propagationNote([emilie]), `${keep("Émilie")} Son programme en cours ne change pas.`);
  assert.equal(propagationNote([hugo]), `${keep("Hugo")} Effet à partir de sa prochaine séance.`);
  assert.equal(propagationNote([hugo, { ...hugo, clientId: "x" }]), `${keep("chaque élève")} Effet à partir de leur prochaine séance.`);
  assert.equal(propagationNote([emilie, hugo], "client"), `${keep("chaque client")} Effet à leur prochaine séance, ou au début du prochain programme quand c'est indiqué.`);
  assert.equal(propagationNote([{ ...hugo, firstName: "" }], "athlète"), `${keep("l'athlète")} Effet à partir de sa prochaine séance.`);
  const clash = /** @type {any} */ ({ key: "i:x", kind: "item", where: "Séance A", what: "Squat", mine: "5 × 5", theirs: "4 × 8", programId: "p" });
  assert.equal(propagationNote([{ ...hugo, conflicts: [clash] }]), `${keep("Hugo")} Là où le modèle a changé la même chose, son réglage est gardé, sauf si tu choisis le modèle. Effet à partir de sa prochaine séance.`);
  assert.equal(propagationNote([hugo, { ...hugo, clientId: "x", conflicts: [clash] }]), `${keep("chaque élève")} Là où le modèle a changé la même chose, leur réglage est gardé, sauf si tu choisis le modèle. Effet à partir de leur prochaine séance.`);
  assert.doesNotMatch(propagationNote([hugo]), /réglages propres|l'emporte/, "plus de promesse fausse");
  // Une liste par élève : celle de la copie touchée, avec l'endroit quand ce n'est pas le programme en cours.
  assert.deepEqual(propagationGroups(w, emilie), [{ key: "all", where: propagationWhere(w, emilie), changes: emilie.changes }]);
  assert.deepEqual(propagationGroups(w, hugo), [{ key: "all", where: "", changes: hugo.changes }]);
  assert.equal(appliedText(preview, ["emilie"]), "Appliqué au prochain programme d'Émilie.");
  assert.equal(appliedText(preview, ["hugo"]), "Appliqué au programme d'Hugo. Effet à sa prochaine séance.");
  assert.equal(appliedText(preview, ["emilie", "hugo"]), "Appliqué à 2 élèves. Effet à leur prochaine séance, ou au début de leur prochain programme.");
  assert.equal(appliedText(preview, ["emilie", "hugo"], "client"), "Appliqué à 2 clients. Effet à leur prochaine séance, ou au début de leur prochain programme.");
  // Programme en cours et cycle suivant du même modèle : les deux changent, et la feuille le dit.
  w = E.assignProgram(w, { templateId: "prg-karim", clientIds: ["hugo"], start: "apres_actuel" }, later + 2);
  w = E.updateProgram(w, { program: { ...E.templateOf(w, "prg-karim"), name: "Force & condition" } }, later + 3);
  const both = /** @type {any} */ (E.propagationPreview(w, "prg-karim").find(e => e.clientId === "hugo"));
  assert.equal(both.programIds.length, 2);
  const hugoNext = dayLabel(/** @type {any} */ (E.clientOf(w, "hugo")).nextProgram.startsOn);
  assert.equal(nb(propagationWhere(w, both)), `Programme en cours, et le prochain dès le ${hugoNext}`);
  // Le programme en cours d'Hugo date d'avant « Séance A force », sa copie prévue d'après : chacune a ses changements,
  // et la feuille les montre à part.
  const labels = (/** @type {any[]} */ ch) => ch.map(c => c.label);
  assert.deepEqual(both.copies.map((/** @type {any} */ c) => labels(c.changes)), [
    ["Nom : Force & condition 10 semaines → Force & condition", "Séance A renommée : Séance A force"],
    ["Nom : Force & condition 10 semaines → Force & condition"],
  ]);
  assert.deepEqual(propagationGroups(w, both).map(g => [nb(g.where), labels(g.changes)]), [
    ["Programme en cours", labels(both.copies[0].changes)],
    [`Prochain programme, dès le ${hugoNext}`, labels(both.copies[1].changes)],
  ]);
  // Mêmes changements sur les deux copies : une seule liste, « Programme en cours, et le prochain dès le … ».
  const same = { ...both, copies: [both.copies[1], { ...both.copies[1], programId: both.copies[0].programId, pending: false }] };
  assert.deepEqual(propagationGroups(w, same).map(g => [nb(g.where), labels(g.changes)]),
    [[`Programme en cours, et le prochain dès le ${hugoNext}`, labels(both.copies[1].changes)]]);
});

test("nouveau cycle prévu ou lancé depuis la fiche : retour sur l'onglet Programme de l'élève, sinon la liste", async () => {
  const { afterAssign } = await import("../../src/views/coach/assign.js");
  const { ficheTab } = await import("../../src/views/coach/queue-logic.js");
  assert.equal(afterAssign("/coach", true, ["emilie"], "emilie"), "/coach/eleve/emilie?tab=programme", "« Lancer »");
  assert.equal(afterAssign("/coach", true, ["emilie"], "emilie", true), "/coach/eleve/emilie?tab=programme&suite=1", "« Prévoir » : la carte « Ensuite » est montrée");
  assert.equal(ficheTab(new URLSearchParams("tab=programme&suite=1").get("tab")).tab, "programme", "la fiche ouvre bien cet onglet");
  assert.equal(afterAssign("/coach", true, ["zoé d"], "zoé d"), `/coach/eleve/${encodeURIComponent("zoé d")}?tab=programme`);
  // Autres cas inchangés : assignation ordinaire, plusieurs élèves, autre élève coché, pas d'élève du cycle.
  assert.equal(afterAssign("/coach", false, ["emilie"], "emilie"), "/coach/programmes");
  assert.equal(afterAssign("/coach", false, ["emilie"], "emilie", true), "/coach/programmes");
  assert.equal(afterAssign("/coach", true, ["emilie", "julie"], "emilie"), "/coach/programmes");
  assert.equal(afterAssign("/coach", true, ["julie"], "emilie"), "/coach/programmes");
  assert.equal(afterAssign("/coach", true, ["emilie"], ""), "/coach/programmes");
});

test("qui suit un modèle (K7) : « suivi » (programme en cours) ou « à venir » (seule la copie en attente), chacun compté une fois", async () => {
  const E = await import("../../src/engine/index.js");
  const { simulate } = await import("../../src/demo/simulate.js");
  const { DEMO_SEED } = await import("../../src/config.js");
  const { followersOf, followersByTemplate, followText, removeCopiesText, removeRowSub } = await import("../../src/views/coach/programs-bits.js");
  const now = Date.parse("2026-12-20T09:00:00Z");
  const ids = (/** @type {any[]} */ list) => list.map(c => c.id);
  const nb = (/** @type {string} */ x) => x.replace(/\u00a0/g, " ");
  let w = simulate({ seed: DEMO_SEED, now });
  w = E.updateProgram(w, { program: { ...karimProgram(), id: "prg-karim", updatedAt: now } }, now);
  // Aucun élève : chaque écran garde son propre texte.
  let f = followersOf(w, "prg-karim");
  assert.deepEqual([f.following, f.upcoming, f.startsOn], [[], [], ""]);
  assert.equal(followText(f), "");
  assert.equal(removeCopiesText(f), "");
  assert.equal(removeRowSub(f), null);
  // À venir seulement : Émilie commencera à la fin de son programme actuel.
  w = E.assignProgram(w, { templateId: "prg-karim", clientIds: ["emilie"], start: "apres_actuel" }, now);
  f = followersOf(w, "prg-karim");
  assert.deepEqual([ids(f.following), ids(f.upcoming), f.startsOn], [[], ["emilie"], "2026-12-27"]);
  assert.equal(followText(f), "À venir pour 1 élève, dès\u00a0le\u00a0dim.\u00a027\u00a0déc.", "date d'un seul tenant");
  assert.equal(nb(followText(f, "client")), "À venir pour 1 client, dès le dim. 27 déc.");
  assert.equal(removeCopiesText(f), "1 élève va le commencer : sa copie reste, rien ne change de son côté.");
  assert.equal(removeRowSub(f), "L'élève qui va le commencer garde sa copie.");
  w = E.assignProgram(w, { templateId: "prg-karim", clientIds: ["julie"], start: "apres_actuel" }, now);
  f = followersOf(w, "prg-karim");
  assert.deepEqual([ids(f.upcoming).sort(), f.startsOn], [["emilie", "julie"], "2026-12-27"], "le premier jour de début");
  assert.equal(followText(f), "À venir pour 2 élèves", "plusieurs : sans date");
  // Suivis et à venir : Hugo le suit tout de suite.
  w = E.assignProgram(w, { templateId: "prg-karim", clientIds: ["hugo"] }, now);
  f = followersOf(w, "prg-karim");
  assert.deepEqual([ids(f.following), f.upcoming.length], [["hugo"], 2]);
  assert.equal(followText(f), "Utilisé par 1 élève · 2\u00a0à\u00a0venir");
  assert.equal(nb(followText(f, "client")), "Utilisé par 1 client · 2 à venir");
  assert.equal(removeCopiesText(f), "1 élève le suit, 2 vont le commencer : leurs copies restent, rien ne change de leur côté.");
  assert.equal(removeRowSub(f), "Les 3 élèves qui le suivent ou vont le commencer gardent leur copie.");
  // En cours et en attente du même modèle : compté une seule fois, en suivi.
  w = E.assignProgram(w, { templateId: "prg-karim", clientIds: ["hugo"], start: "apres_actuel" }, now + 60_000);
  assert.ok(/** @type {any} */ (E.clientOf(w, "hugo")).nextProgram, "Hugo a aussi son cycle suivant prévu");
  f = followersOf(w, "prg-karim");
  assert.deepEqual([ids(f.following), f.upcoming.length], [["hugo"], 2]);
  assert.equal(nb(followText(f)), "Utilisé par 1 élève · 2 à venir");
  // Même liste que la propagation (`E.assignedTo`), sans les suivis terminés.
  assert.deepEqual([...ids(f.following), ...ids(f.upcoming)].sort(), ids(E.assignedTo(w, "prg-karim").filter(c => c.status !== "termine")).sort());
  const ended = { ...w, clients: w.clients.map(c => (c.id === "julie" ? { ...c, status: /** @type {const} */ ("termine") } : c)) };
  assert.deepEqual(ids(followersOf(/** @type {any} */ (ended), "prg-karim").upcoming), ["emilie"], "suivi terminé : plus compté");
  // Suivis seulement : texte inchangé.
  w = E.updateProgram(w, { program: { ...karimProgram(), id: "prg-deux", name: "Deux", updatedAt: now } }, now);
  w = E.assignProgram(w, { templateId: "prg-deux", clientIds: ["lucas", "paul"] }, now);
  f = followersOf(w, "prg-deux");
  assert.equal(followText(f), "Utilisé par 2 élèves");
  assert.equal(removeCopiesText(f), "2 élèves le suivent : leurs copies restent, rien ne change de leur côté.");
  assert.equal(removeRowSub(f), "Les 2 élèves qui le suivent gardent leur copie.");
  const one = { following: [f.following[0]], upcoming: [], startsOn: "" };
  assert.equal(removeCopiesText(one), "1 élève le suit : sa copie reste, rien ne change de son côté.");
  assert.equal(removeRowSub(one), "L'élève qui le suit garde sa copie.");
  assert.equal(removeRowSub(one, "client"), "Le client qui le suit garde sa copie.");
  // Parcours K7 d'Émilie : nouveau cycle du programme qu'elle suit (« Full body progressif », un programme du coach
  // dans la démo, C-P2-10) → elle reste comptée une fois, en suivi.
  const w0 = simulate({ seed: DEMO_SEED, now });
  const tid = /** @type {string} */ (E.programFor(w0, "emilie")?.templateId);
  assert.equal(tid, "prg_coach_fullbody");
  const before = followersOf(w0, tid);
  assert.ok(before.following.length > 1 && ids(before.following).includes("emilie"));
  const k7 = E.assignProgram(w0, { templateId: tid, clientIds: ["emilie"], start: "apres_actuel" }, now);
  assert.ok(/** @type {any} */ (E.clientOf(k7, "emilie")).nextProgram, "cycle suivant prévu");
  const after = followersOf(k7, tid);
  assert.deepEqual([ids(after.following), after.upcoming.length], [ids(before.following), 0]);
  assert.equal(followText(after), `Utilisé par ${before.following.length} élèves`);
  assert.deepEqual(followersByTemplate(k7).get(tid), after, "même calcul pour la liste des programmes");
});
