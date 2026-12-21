// @ts-check
// Fusion à trois voies d'une copie d'élève avec la nouvelle version de son modèle (`mergeCopy`, node:test). La base est
// le modèle tel qu'il était à la copie, gardé dans la copie par ses empreintes (`templateSessions`, `templateItems`,
// `templateHead`) : la copie ne reçoit que ce que le modèle a changé depuis, ce que le coach a changé pour l'élève reste.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  repairProgram, cloneForClient, mergeCopy, diffPrograms, structureSig, blockSig, templateSig, headSig, findItem, validateProgram,
} from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";

/** @typedef {import("../../src/lib/types.js").Program} Program */

/** Le modèle de départ (la base de la copie). @returns {Program} */
function base() {
  return repairProgram({
    id: "tpl", name: "Force 3 jours", version: 1, updatedAt: 1, weeks: 8, notes: "Notes du modèle", goal: "force", level: "complet",
    schedule: { mode: "fixe", days: [1, 3, 5] },
    sessions: [
      { id: "sA", name: "Séance A", focus: "Haut", notes: "Note A", blocks: [
        { id: "bA1", type: "mobilite", items: [{ id: "a1", name: "Mob 1", sets: 1, sec: 30 }, { id: "a2", name: "Mob 2", sets: 1, sec: 30 }] },
        { id: "bA2", type: "series", items: [
          { id: "a3", name: "Squat", sets: 3, reps: [8, 10], kg: 40 },
          { id: "a4", name: "Pompes", sets: 3, reps: [8, 12] },
          { id: "a5", name: "Tirage", sets: 3, reps: [10, 12] },
        ] },
        { id: "bA3", type: "texte", text: "Respire.", items: [] },
      ] },
      { id: "sB", name: "Séance B", blocks: [
        { id: "bB1", type: "superset", rounds: 3, items: [{ id: "b1", name: "Presse", sets: 3, reps: [10, 12] }, { id: "b2", name: "Fentes", sets: 3, reps: [10, 10] }] },
      ] },
    ],
  });
}
/** Copie de Julie, faite à t = 1. @param {Program} t */
const copyOf = t => cloneForClient(t, { clientId: "julie", id: "cp-julie", now: 1 });
/** Version modifiée (copie profonde, réparée) ; `bump` : nouvelle version du modèle. @param {Program} p @param {(x: any) => void} fn */
function edit(p, fn, bump = false) {
  const x = structuredClone(p);
  fn(x);
  if (bump) x.version = (x.version || 1) + 1;
  return repairProgram(x);
}
/** @param {any} p @param {string} id */
const ses = (p, id) => p.sessions.find((/** @type {any} */ s) => s.id === id);
/** @param {any} p @param {string} id */
const blk = (p, id) => p.sessions.flatMap((/** @type {any} */ s) => s.blocks).find((/** @type {any} */ b) => b.id === id);
/** @param {Program} p @param {string} id @returns {any} */
const itm = (p, id) => findItem(p, id)?.item;
/** Structure lisible : « sA[bA1(a1 a2) bA2(a3 a4 a5) bA3()] sB[bB1(b1 b2)] ». @param {Program} p */
const shape = p => p.sessions.map(s => `${s.id}[${s.blocks.map(b => `${b.id}(${b.items.map(i => i.id).join(" ")})`).join(" ")}]`).join(" ");
/** @param {Program} a @param {Program} b */
const labels = (a, b) => diffPrograms(a, b).map(c => c.label);
const SHAPE0 = "sA[bA1(a1 a2) bA2(a3 a4 a5) bA3()] sB[bB1(b1 b2)]";

test("rien n'a changé d'un côté ni de l'autre : la copie reste la même", () => {
  const t = base(), c = copyOf(t);
  const m = mergeCopy(t, c, 5);
  assert.equal(shape(m), SHAPE0);
  assert.deepEqual(labels(c, m), []);
  assert.equal(m.updatedAt, 5, "date de la nouvelle version");
  assert.deepEqual([m.id, m.clientId, m.templateId], ["cp-julie", "julie", "tpl"]);
  assert.deepEqual(validateProgram(m), []);
});

test("le cas de Julie : exercice retiré, exercice ajouté, note de séance et charge restent ; seul le changement du modèle arrive", () => {
  const t = base();
  const mine = edit(copyOf(t), p => {
    p.sessions[0].blocks[0].items = p.sessions[0].blocks[0].items.filter((/** @type {any} */ i) => i.id !== "a2");
    p.sessions[0].blocks[1].items.splice(1, 0, { id: "x1", name: "Extension de jambe isométrique", sets: 3, sec: 30 });
    p.sessions[0].blocks[1].items[0].kg = 20;
    p.sessions[0].notes = "Julie : on ménage le genou.";
  });
  const t2 = edit(t, x => { x.sessions[1].blocks[0].items[0].sets = 4; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), "sA[bA1(a1) bA2(a3 x1 a4 a5) bA3()] sB[bB1(b1 b2)]", "Mob 2 ne revient pas, l'ajout reste à sa place");
  assert.equal(ses(m, "sA").notes, "Julie : on ménage le genou.");
  assert.equal(itm(m, "a3").kg, 20);
  assert.equal(itm(m, "b1").sets, 4);
  assert.deepEqual(labels(mine, m), ["Séance B : Presse 3×10–12 → 4×10–12"], "exactement le changement du modèle");
});

test("exercices : ajouté au modèle → ajouté à côté de son voisin ; retiré du modèle → retiré", () => {
  const t = base();
  // L'élève a remis Tirage en premier : son ordre reste, l'ajout du modèle se place après son voisin (Squat).
  const mine = edit(copyOf(t), p => { const it = p.sessions[0].blocks[1].items; p.sessions[0].blocks[1].items = [it[2], it[0], it[1]]; });
  const t2 = edit(t, x => {
    x.sessions[0].blocks[1].items.splice(1, 0, { id: "a6", name: "Fente arrière", sets: 3, reps: [8, 8] });
    x.sessions[1].blocks[0].items.pop();
  }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), "sA[bA1(a1 a2) bA2(a5 a3 a6 a4) bA3()] sB[bB1(b1)]");
  assert.deepEqual(labels(mine, m), ["Ajout : Fente arrière (Séance A)", "Retrait : Fentes (Séance B)"]);
});

test("exercices : modifié dans le modèle → sa version, avec la charge, les alternatives et la vidéo de l'élève", () => {
  const t = base();
  const mine = edit(copyOf(t), p => {
    const a4 = p.sessions[0].blocks[1].items[1];
    a4.kg = 12; a4.alternatives = ["Pompes sur les genoux"]; a4.videoUrl = "https://exemple.fr/pompes";
  });
  const t2 = edit(t, x => { const a4 = x.sessions[0].blocks[1].items[1]; a4.sets = 4; a4.note = "Coudes serrés"; }, true);
  const a4 = itm(mergeCopy(t2, mine, 5), "a4");
  assert.deepEqual([a4.sets, a4.note, a4.kg, a4.alternatives, a4.videoUrl], [4, "Coudes serrés", 12, ["Pompes sur les genoux"], "https://exemple.fr/pompes"]);
});

test("exercices : ajouté ou modifié pour l'élève seulement → gardé tel quel", () => {
  const t = base();
  const mine = edit(copyOf(t), p => {
    const a5 = p.sessions[0].blocks[1].items[2];
    a5.reps = [12, 15]; a5.note = "Lent";
    p.sessions[0].blocks[1].items.push({ id: "x1", name: "Gainage", sets: 3, sec: 40 });
    p.sessions[1].blocks.push({ id: "xb", type: "circuit", rounds: 2, items: [{ id: "x2", name: "Burpees", reps: [10, 10] }] });
  });
  const t2 = edit(t, x => { x.sessions[0].blocks[0].items[0].sec = 45; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), "sA[bA1(a1 a2) bA2(a3 a4 a5 x1) bA3()] sB[bB1(b1 b2) xb(x2)]");
  assert.deepEqual(itm(m, "a5"), itm(mine, "a5"));
  assert.deepEqual(labels(mine, m), ["Séance A : Mob 1 1×30 s → 1×45 s"]);
});

test("exercices : retiré pour l'élève → reste retiré, même si le modèle l'a modifié depuis", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { p.sessions[0].blocks[0].items.pop(); });
  const t2 = edit(t, x => { x.sessions[0].blocks[0].items[1].sec = 45; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(itm(m, "a2"), undefined);
  assert.deepEqual(labels(mine, m), [], "rien à appliquer");
});

test("conflit : le même exercice modifié des deux côtés → la prescription du modèle, la charge et les alternatives de l'élève", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { const a3 = p.sessions[0].blocks[1].items[0]; a3.sets = 5; a3.kg = 50; a3.alternatives = ["Goblet squat"]; });
  const t2 = edit(t, x => { const a3 = x.sessions[0].blocks[1].items[0]; a3.sets = 4; a3.reps = [6, 8]; a3.kg = 60; }, true);
  const a3 = itm(mergeCopy(t2, mine, 5), "a3");
  assert.deepEqual([a3.sets, a3.reps, a3.kg, a3.alternatives], [4, [6, 8], 50, ["Goblet squat"]]);
});

test("séances : ajoutée au modèle → ajoutée après sa voisine ; retirée du modèle → retirée avec ce qu'elle contenait", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { p.sessions[1].blocks[0].items.push({ id: "x1", name: "Mollets", sets: 3, reps: [15, 15] }); });
  const t2 = edit(t, x => {
    x.sessions.splice(1, 1);
    x.sessions.splice(1, 0, { id: "sC", name: "Séance C", blocks: [{ id: "bC1", type: "series", items: [{ id: "c1", name: "Soulevé de terre", sets: 3, reps: [5, 5] }] }] });
  }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), "sA[bA1(a1 a2) bA2(a3 a4 a5) bA3()] sC[bC1(c1)]", "Séance B part, avec l'exercice ajouté pour l'élève");
  assert.deepEqual(labels(mine, m), ["Retrait : Séance B", "Ajout : Séance C"]);
});

test("séances : ajoutée pour l'élève → gardée ; retirée pour l'élève → reste retirée, même si le modèle y ajoute un exercice", () => {
  const t = base();
  const mine = edit(copyOf(t), p => {
    p.sessions.splice(1, 1);
    p.sessions.push({ id: "sX", name: "Séance genou", blocks: [{ id: "xb", type: "series", items: [{ id: "x1", name: "Pont fessier", sets: 3, reps: [12, 12] }] }] });
  });
  const t2 = edit(t, x => { x.sessions[1].blocks[0].items.push({ id: "b3", name: "Mollets", sets: 3, reps: [15, 15] }); }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), "sA[bA1(a1 a2) bA2(a3 a4 a5) bA3()] sX[xb(x1)]");
  assert.equal(itm(m, "b3"), undefined, "rien de la séance retirée ne revient");
});

test("séances : nom, objectif, durée et notes champ par champ ; le modèle l'emporte sur le même champ", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { p.sessions[0].notes = "Pour Julie"; p.sessions[0].minutes = 50; p.sessions[1].notes = "Genou"; });
  const t2 = edit(t, x => { x.sessions[0].name = "Séance A haut"; x.sessions[1].notes = "Nouvelle consigne"; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.deepEqual([ses(m, "sA").name, ses(m, "sA").notes, ses(m, "sA").minutes, ses(m, "sA").focus], ["Séance A haut", "Pour Julie", 50, "Haut"]);
  assert.equal(ses(m, "sB").notes, "Nouvelle consigne", "les deux ont changé ces notes : le modèle l'emporte");
  assert.deepEqual(labels(mine, m), ["Séance A renommée : Séance A haut", "Séance B : notes modifiées"]);
});

test("blocs : ajouté au modèle à sa place ; retiré du modèle ; ajouté ou retiré pour l'élève, ça reste", () => {
  const t = base();
  const mine = edit(copyOf(t), p => {
    p.sessions[0].blocks.push({ id: "xt", type: "texte", text: "Julie : genou d'abord.", items: [] });
    p.sessions[1].blocks = [];
  });
  const t2 = edit(t, x => {
    x.sessions[0].blocks.splice(2, 1, { id: "bA4", type: "circuit", rounds: 3, items: [{ id: "a7", name: "Burpees", reps: [10, 10] }] });
    x.sessions[1].blocks[0].rounds = 4;
  }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), "sA[bA1(a1 a2) bA2(a3 a4 a5) bA4(a7) xt()] sB[]");
  assert.equal(blk(m, "xt").text, "Julie : genou d'abord.");
});

test("blocs : réglages de l'élève gardés tant que le modèle ne change pas ce bloc ; sinon ceux du modèle", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { p.sessions[1].blocks[0].rounds = 5; p.sessions[0].blocks[2].text = "Respire par le nez."; });
  const same = mergeCopy(edit(t, x => { x.sessions[0].blocks[1].items[1].sets = 4; }, true), mine, 5);
  assert.deepEqual([blk(same, "bB1").rounds, blk(same, "bA3").text], [5, "Respire par le nez."]);
  const both = mergeCopy(edit(t, x => { x.sessions[1].blocks[0].restSec = 90; }, true), mine, 5);
  assert.deepEqual([blk(both, "bB1").rounds, blk(both, "bB1").restSec], [3, 90], "le modèle a changé ce bloc : ses réglages");
});

test("ordre et place : ceux de la copie, sauf ce que le modèle a déplacé depuis", () => {
  const t = base();
  // L'élève a mis Tirage dans la mobilité ; le modèle, lui, inverse les séances.
  const mine = edit(copyOf(t), p => { const a5 = p.sessions[0].blocks[1].items.pop(); p.sessions[0].blocks[0].items.push(a5); });
  const t2 = edit(t, x => { x.sessions.reverse(); }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), "sB[bB1(b1 b2)] sA[bA1(a1 a2 a5) bA2(a3 a4) bA3()]");
  assert.deepEqual(labels(mine, m), ["Ordre des séances modifié"]);
  // Le modèle déplace un exercice d'un bloc à l'autre (sans changer son rang) : la copie suit, et l'aperçu le dit.
  const t3 = edit(t, x => { const a2 = x.sessions[0].blocks[0].items.pop(); x.sessions[0].blocks[1].items.unshift(a2); }, true);
  const c = copyOf(t);
  const m3 = mergeCopy(t3, c, 5);
  assert.equal(shape(m3), "sA[bA1(a1) bA2(a2 a3 a4 a5) bA3()] sB[bB1(b1 b2)]");
  assert.deepEqual(labels(c, m3), ["Séance A : Mob 2 passe en Séries"]);
});

test("programme : nom, durée, notes, objectif et niveau de l'élève gardés tant que le modèle ne les change pas ; ses jours restent", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { p.name = "Force de Julie"; p.weeks = 10; p.level = "essentiel"; p.schedule = { mode: "fixe", days: [2, 4] }; });
  const t2 = edit(t, x => { x.notes = "Nouvelles notes"; x.goal = "prise_de_muscle"; x.schedule = { mode: "souple", perWeek: 4 }; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.deepEqual([m.name, m.weeks, m.level, m.notes, m.goal], ["Force de Julie", 10, "essentiel", "Nouvelles notes", "prise_de_muscle"]);
  assert.deepEqual(m.schedule, { mode: "fixe", days: [2, 4] });
  assert.deepEqual(labels(mine, m), ["Objectif : Force → Prise de muscle", "Notes du programme modifiées"]);
  // Le modèle change aussi le niveau : il l'emporte.
  const m2 = mergeCopy(edit(t2, x => { x.level = "expert"; }, true), mine, 6);
  assert.equal(m2.level, "expert");
});

test("empreintes remises à jour : celles du modèle ; deux mises à jour de suite gardent les choix de l'élève", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { p.sessions[0].blocks[0].items.pop(); p.sessions[0].notes = "Pour Julie"; p.sessions[0].blocks[1].items[0].kg = 20; });
  const t2 = edit(t, x => { x.sessions[1].blocks[0].items[0].sets = 4; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.deepEqual(m.templateItems, templateSig(t2));
  assert.deepEqual(m.templateHead, headSig(t2));
  assert.deepEqual(m.templateSessions, structureSig(t2));
  assert.deepEqual(labels(m, mergeCopy(t2, m, 6)), [], "la même version une seconde fois : rien");
  // Version suivante : le modèle modifie Mob 2 (retirée pour Julie) et Mob 1 ; seule Mob 1 change, le reste tient.
  const t3 = edit(t2, x => { x.sessions[0].blocks[0].items[0].sec = 40; x.sessions[0].blocks[0].items[1].sec = 60; }, true);
  const m3 = mergeCopy(t3, m, 7);
  assert.deepEqual(labels(m, m3), ["Séance A : Mob 1 1×30 s → 1×40 s"]);
  assert.deepEqual([itm(m3, "a2"), ses(m3, "sA").notes, itm(m3, "a3").kg, itm(m3, "b1").sets], [undefined, "Pour Julie", 20, 4]);
});

test("copie plus ancienne sans structure (templateItems seul) : rien ne revient ni ne disparaît, le reste suit le modèle comme avant", () => {
  const t = base();
  const mine = /** @type {any} */ (edit(copyOf(t), p => {
    p.sessions[0].blocks[0].items.pop();
    p.sessions[0].blocks[1].items.push({ id: "x1", name: "Gainage", sets: 3, sec: 40 });
    p.sessions[1].blocks.push({ id: "xb", type: "circuit", rounds: 2, items: [{ id: "x2", name: "Burpees", reps: [10, 10] }] });
    p.sessions[1].blocks.push({ id: "xt", type: "texte", text: "Consigne", items: [] });
    p.sessions[0].notes = "Pour Julie";
  }));
  delete mine.templateSessions;
  const t2 = edit(t, x => { x.sessions[1].blocks[0].items[0].sets = 4; x.sessions[0].blocks[0].items[1].sec = 45; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), "sA[bA1(a1) bA2(a3 a4 a5 x1) bA3()] sB[bB1(b1 b2) xb(x2)]", "Mob 2 reste retirée, Gainage et le circuit restent");
  // Sans base pour eux : une consigne vide d'exercice et les notes de séance suivent le modèle (comme avant).
  assert.equal(blk(m, "xt"), undefined);
  assert.equal(ses(m, "sA").notes, "Note A");
  assert.deepEqual(m.templateSessions, structureSig(t2), "la fusion pose la structure : la suivante sera complète");
});

test("copie sans aucune empreinte : la version du modèle avec les charges et alternatives de l'élève, sa durée gardée (comme avant)", () => {
  const t = base();
  const mine = /** @type {any} */ (edit(copyOf(t), p => {
    p.sessions[0].blocks[0].items.pop();
    p.sessions[0].blocks[1].items[0].kg = 20;
    p.sessions[0].blocks[1].items[1].alternatives = ["Pompes sur les genoux"];
    p.weeks = 12;
  }));
  delete mine.templateSessions; delete mine.templateItems; delete mine.templateHead;
  const t2 = edit(t, x => { x.sessions[1].blocks[0].items[0].sets = 4; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(shape(m), SHAPE0, "structure du modèle");
  assert.deepEqual([itm(m, "a3").kg, itm(m, "a4").alternatives, m.weeks, itm(m, "b1").sets], [20, ["Pompes sur les genoux"], 12, 4]);
});

test("pure : ni le modèle ni la copie ne bougent ; entrées absurdes sans exception", () => {
  const t = base(), c = edit(copyOf(t), p => { p.sessions[0].notes = "x"; });
  const t2 = edit(t, x => { x.sessions[0].name = "A"; }, true);
  const before = JSON.stringify([t2, c]);
  mergeCopy(t2, c, 5);
  assert.equal(JSON.stringify([t2, c]), before);
  for (const [a, b] of [[null, null], [undefined, c], [t2, "copie"], [{ sessions: "x" }, { templateSessions: [{ id: 3 }] }]]) {
    assert.doesNotThrow(() => validateProgram(mergeCopy(/** @type {any} */ (a), /** @type {any} */ (b), 1)));
  }
});

test("modèle de la bibliothèque : une copie retouchée garde ses retouches au fil des versions", () => {
  const lib = /** @type {Program} */ (getTemplate("tpl-haut-bas"));
  const t = repairProgram({ ...structuredClone(lib), id: "tpl_coach", version: 1 });
  const c = copyOf(t);
  const first = c.sessions[0].blocks.find(b => b.items.length);
  assert.ok(first);
  const gone = first.items[0].id;
  const mine = edit(c, p => { for (const b of p.sessions[0].blocks) b.items = b.items.filter((/** @type {any} */ i) => i.id !== gone); p.sessions[0].notes = "Pour Julie"; });
  const t2 = edit(t, x => { x.sessions[x.sessions.length - 1].name = "Dernière séance"; }, true);
  const m = mergeCopy(t2, mine, 5);
  assert.equal(itm(m, gone), undefined);
  assert.equal(m.sessions[0].notes, "Pour Julie");
  assert.equal(labels(mine, m).length, 1);
});

test("empreinte de structure : séances, blocs et exercices dans l'ordre ; réparée et bornée", () => {
  const t = base();
  const tree = structureSig(t);
  assert.deepEqual(tree.map(s => [s.id, s.blocks.map(b => [b.id, b.items])]), [
    ["sA", [["bA1", ["a1", "a2"]], ["bA2", ["a3", "a4", "a5"]], ["bA3", []]]],
    ["sB", [["bB1", ["b1", "b2"]]]],
  ]);
  assert.deepEqual(Object.keys(tree[0]).sort(), ["blocks", "focus", "id", "minutes", "name", "notes"]);
  assert.deepEqual(copyOf(t).templateSessions, tree, "la copie la garde");
  // blockSig : les réglages du bloc, pas ses exercices ni son texte d'origine.
  const b = /** @type {any} */ (t.sessions[1].blocks[0]);
  assert.equal(blockSig({ ...b, items: [], sourceText: "x", id: "autre" }), blockSig(b));
  assert.notEqual(blockSig({ ...b, rounds: 4 }), blockSig(b));
  assert.notEqual(blockSig({ ...b, type: "circuit" }), blockSig(b));
  // Réparation : ids sur une ligne, chacun une fois, empreintes courtes, champs inconnus retirés.
  const fix = (/** @type {unknown} */ v) => /** @type {any} */ (repairProgram(/** @type {any} */ ({ ...t, templateSessions: v }))).templateSessions;
  assert.deepEqual(fix([
    { id: " s1 ", name: "n".repeat(40), autre: 1, blocks: [{ id: "b1", sig: "z".repeat(30), items: ["i1", "i1", 3, "", "b1", "i2"] }, { id: "b1", items: [] }, "x"] },
    { id: "s1", blocks: [] }, { blocks: [] }, null,
  ]), [{ id: "s1", name: "n".repeat(16), blocks: [{ id: "b1", sig: "z".repeat(16), items: ["i1", "3", "i2"] }] }]);
  assert.deepEqual(fix([]), [], "tableau vide gardé : base connue (modèle sans séance)");
  assert.equal(fix("abc"), undefined);
  assert.equal(fix({ id: "s1" }), undefined);
  // Bornes : 40 séances, 60 blocs par séance, 60 exercices par bloc, 2 400 exercices en tout.
  const many = Array.from({ length: 45 }, (_, i) => ({ id: `s${i}`, blocks: Array.from({ length: 65 }, (_, j) => ({ id: `s${i}b${j}`, items: Array.from({ length: 65 }, (_, k) => `s${i}b${j}i${k}`) })) }));
  const big = fix(many);
  assert.equal(big.length, 40);
  assert.equal(big[0].blocks.length, 60);
  assert.equal(big[0].blocks[0].items.length, 60);
  assert.equal(big.flatMap((/** @type {any} */ s) => s.blocks.flatMap((/** @type {any} */ x) => x.items)).length, 2400);
});
