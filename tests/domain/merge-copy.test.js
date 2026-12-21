// @ts-check
// Fusion à trois voies d'une copie d'élève avec la nouvelle version de son modèle (`mergeCopy`, node:test). La base est
// le modèle tel qu'il était à la copie, gardé dans la copie par ses empreintes (`templateSessions`, `templateItems`,
// `templateHead`) : la copie ne reçoit que ce que le modèle a changé depuis, ce que le coach a changé pour l'élève reste.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  repairProgram, cloneForClient, mergeCopy, mergeCopyDetail, diffPrograms, structureSig, blockSig, templateSig, headSig, findItem,
  validateProgram, itemSig,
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

test("conflit : le même champ changé des deux côtés → l'élève garde le sien, le conflit est listé ; « prendre » donne celui du modèle", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { const a3 = p.sessions[0].blocks[1].items[0]; a3.sets = 5; a3.kg = 50; a3.alternatives = ["Goblet squat"]; });
  const t2 = edit(t, x => { const a3 = x.sessions[0].blocks[1].items[0]; a3.sets = 4; a3.reps = [6, 8]; a3.kg = 60; }, true);
  const r = mergeCopyDetail(t2, mine, 5);
  const a3 = itm(r.program, "a3");
  assert.deepEqual([a3.sets, a3.reps, a3.kg, a3.alternatives], [5, [6, 8], 50, ["Goblet squat"]], "séries et charge de l'élève ; les répétitions (changées par le modèle seul) arrivent");
  assert.deepEqual(r.conflicts, [{ key: "i:a3", kind: "item", where: "Séance A", what: "Squat", mine: "5 × 6–8, 50 kg", theirs: "4 × 6–8, 60 kg" }]);
  assert.deepEqual(labels(mine, r.program), ["Séance A : Squat 5×8–10 · 50 kg → 5×6–8 · 50 kg"]);
  const took = itm(mergeCopyDetail(t2, mine, 5, ["i:a3"]).program, "a3");
  assert.deepEqual([took.sets, took.reps, took.kg, took.alternatives], [4, [6, 8], 60, ["Goblet squat"]], "les alternatives, changées par l'élève seul, restent");
  assert.deepEqual(mergeCopy(t2, mine, 5), r.program, "mergeCopy : les conflits tranchés pour l'élève");
});

test("exercice remplacé pour l'élève (« Changer d'exercice »), modifié dans le modèle : son exercice reste, conflit « swap » ; jamais l'inverse en douce", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { Object.assign(p.sessions[1].blocks[0].items[1], { exerciseId: "pont-fessier", name: "Pont fessier", alternatives: ["hip-thrust"] }); });
  const t2 = edit(t, x => { x.sessions[1].blocks[0].items[1].sets = 4; }, true);
  const r = mergeCopyDetail(t2, mine, 5);
  assert.deepEqual(itm(r.program, "b2"), itm(mine, "b2"), "tout l'exercice de l'élève");
  assert.deepEqual(labels(mine, r.program), [], "rien ne change pour l'élève : ni « remplacé par Fentes », ni « note modifiée »");
  assert.deepEqual(r.conflicts, [{ key: "i:b2", kind: "swap", where: "Séance B", what: "Pont fessier", mine: "Pont fessier 3 × 10", theirs: "Fentes 4 × 10" }]);
  const took = mergeCopyDetail(t2, mine, 5, ["i:b2"]).program;
  assert.deepEqual(itm(took, "b2"), itm(t2, "b2"), "« prendre » : tout l'exercice du modèle, sans les réglages faits pour un autre exercice");
  // Remplacé des deux côtés par le même exercice : pas de conflit, les autres champs se fusionnent.
  const same = mergeCopyDetail(edit(t, x => { Object.assign(x.sessions[1].blocks[0].items[1], { exerciseId: "pont-fessier", name: "Pont fessier", reps: [12, 12] }); }, true), mine, 5);
  assert.deepEqual(same.conflicts, []);
  assert.deepEqual(itm(same.program, "b2").reps, [12, 12]);
  // Le modèle remplace l'exercice, l'élève n'y avait pas touché : le nouvel exercice arrive.
  const swapT = edit(t, x => { Object.assign(x.sessions[1].blocks[0].items[1], { exerciseId: "fentes-arriere", name: "Fentes arrière" }); }, true);
  const c = copyOf(t);
  assert.equal(itm(mergeCopy(swapT, c, 5), "b2").name, "Fentes arrière");
});

test("champs différents du même exercice : chacun garde le sien, sans conflit", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { const a4 = p.sessions[0].blocks[1].items[1]; a4.reps = [6, 8]; a4.note = "Genou gauche : amplitude réduite."; });
  const t2 = edit(t, x => { const a4 = x.sessions[0].blocks[1].items[1]; a4.sets = 4; a4.tempo = "3-1-1-0"; }, true);
  const r = mergeCopyDetail(t2, mine, 5);
  const a4 = itm(r.program, "a4");
  assert.deepEqual([a4.sets, a4.reps, a4.tempo, a4.note], [4, [6, 8], "3-1-1-0", "Genou gauche : amplitude réduite."]);
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(labels(mine, r.program), ["Séance A : Pompes 3×6–8 → 4×6–8 · tempo 3-1-1-0"], "jamais « note modifiée » : le modèle n'a pas touché la note");
});

test("retiré du modèle, mais adapté pour l'élève : gardé par défaut (conflit « …-gone ») ; « prendre » le retire", () => {
  const t = base();
  const mine = edit(copyOf(t), p => {
    p.sessions[0].blocks[1].items[2].note = "Julie : prise neutre.";
    p.sessions[1].blocks[0].items.push({ id: "x1", name: "Mollets", sets: 3, reps: [15, 15] });
  });
  const t2 = edit(t, x => { x.sessions[0].blocks[1].items.pop(); x.sessions[0].blocks[0].items.pop(); }, true);
  const r = mergeCopyDetail(t2, mine, 5);
  assert.equal(shape(r.program), "sA[bA1(a1) bA2(a3 a4 a5) bA3()] sB[bB1(b1 b2 x1)]", "Tirage (adapté) reste ; Mob 2 (pas touchée) part");
  assert.deepEqual(r.conflicts.map(c => [c.key, c.kind, c.what]), [["ir:a5", "item-gone", "Tirage"]]);
  assert.equal(shape(mergeCopyDetail(t2, mine, 5, ["ir:a5"]).program), "sA[bA1(a1) bA2(a3 a4) bA3()] sB[bB1(b1 b2 x1)]");
  // Un bloc retiré du modèle qui contient un ajout de l'élève : gardé avec ce qu'il contient.
  const t3 = edit(t, x => { x.sessions[1].blocks = []; }, true);
  const r3 = mergeCopyDetail(t3, mine, 5);
  assert.equal(shape(r3.program), "sA[bA1(a1 a2) bA2(a3 a4 a5) bA3()] sB[bB1(b1 b2 x1)]");
  assert.deepEqual(r3.conflicts.map(c => [c.key, c.kind]), [["br:bB1", "block-gone"]]);
  assert.equal(shape(mergeCopyDetail(t3, mine, 5, ["br:bB1"]).program), "sA[bA1(a1 a2) bA2(a3 a4 a5) bA3()] sB[]");
});

test("séances : ajoutée au modèle → ajoutée après sa voisine ; retirée du modèle → retirée, sauf si elle a été adaptée pour l'élève", () => {
  const t = base();
  const t2 = edit(t, x => {
    x.sessions.splice(1, 1);
    x.sessions.splice(1, 0, { id: "sC", name: "Séance C", blocks: [{ id: "bC1", type: "series", items: [{ id: "c1", name: "Soulevé de terre", sets: 3, reps: [5, 5] }] }] });
  }, true);
  // Pas touchée pour l'élève : elle part avec le modèle.
  const c = copyOf(t);
  const m0 = mergeCopyDetail(t2, c, 5);
  assert.equal(shape(m0.program), "sA[bA1(a1 a2) bA2(a3 a4 a5) bA3()] sC[bC1(c1)]");
  assert.deepEqual([labels(c, m0.program), m0.conflicts], [["Retrait : Séance B", "Ajout : Séance C"], []]);
  // Un exercice ajouté pour l'élève dedans : gardée par défaut, avec tout ce qu'elle contient ; « prendre » la retire.
  const mine = edit(copyOf(t), p => { p.sessions[1].blocks[0].items.push({ id: "x1", name: "Mollets", sets: 3, reps: [15, 15] }); });
  const r = mergeCopyDetail(t2, mine, 5);
  assert.equal(shape(r.program), "sA[bA1(a1 a2) bA2(a3 a4 a5) bA3()] sC[bC1(c1)] sB[bB1(b1 b2 x1)]");
  assert.deepEqual(r.conflicts, [{ key: "sr:sB", kind: "session-gone", where: "", what: "Séance B", mine: "3 exercices", theirs: "" }]);
  assert.deepEqual(labels(mine, r.program), ["Ajout : Séance C"]);
  const m = mergeCopyDetail(t2, mine, 5, ["sr:sB"]).program;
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

test("séances : nom, objectif, durée et notes champ par champ ; le même champ changé des deux côtés : celui de l'élève (conflit)", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { p.sessions[0].notes = "Pour Julie"; p.sessions[0].minutes = 50; p.sessions[1].notes = "Genou"; });
  const t2 = edit(t, x => { x.sessions[0].name = "Séance A haut"; x.sessions[1].notes = "Nouvelle consigne"; }, true);
  const r = mergeCopyDetail(t2, mine, 5);
  const m = r.program;
  assert.deepEqual([ses(m, "sA").name, ses(m, "sA").notes, ses(m, "sA").minutes, ses(m, "sA").focus], ["Séance A haut", "Pour Julie", 50, "Haut"]);
  assert.equal(ses(m, "sB").notes, "Genou", "les deux ont changé ces notes : celles de l'élève restent");
  assert.deepEqual(r.conflicts, [{ key: "s:sB", kind: "session", where: "", what: "Séance B", mine: "notes « Genou »", theirs: "notes « Nouvelle consigne »" }]);
  assert.deepEqual(labels(mine, m), ["Séance A renommée : Séance A haut"]);
  assert.equal(ses(mergeCopyDetail(t2, mine, 5, ["s:sB"]).program, "sB").notes, "Nouvelle consigne");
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

test("blocs : réglages fusionnés un à un ; le même réglage changé des deux côtés : celui de l'élève (conflit)", () => {
  const t = base();
  const mine = edit(copyOf(t), p => { p.sessions[1].blocks[0].rounds = 5; p.sessions[0].blocks[2].text = "Respire par le nez."; });
  const same = mergeCopy(edit(t, x => { x.sessions[0].blocks[1].items[1].sets = 4; }, true), mine, 5);
  assert.deepEqual([blk(same, "bB1").rounds, blk(same, "bA3").text], [5, "Respire par le nez."]);
  const other = mergeCopyDetail(edit(t, x => { x.sessions[1].blocks[0].restSec = 90; }, true), mine, 5);
  assert.deepEqual([blk(other.program, "bB1").rounds, blk(other.program, "bB1").restSec, other.conflicts], [5, 90, []], "tours de l'élève, repos du modèle");
  const both = mergeCopyDetail(edit(t, x => { x.sessions[1].blocks[0].rounds = 4; x.sessions[0].blocks[2].text = "Inspire 4 s."; }, true), mine, 5);
  assert.deepEqual([blk(both.program, "bB1").rounds, blk(both.program, "bA3").text], [5, "Respire par le nez."]);
  assert.deepEqual(both.conflicts.map(c => [c.key, c.mine, c.theirs]), [
    ["b:bA3", "Consigne · « Respire par le nez. »", "Consigne · « Inspire 4 s. »"],
    ["b:bB1", "Superset · 5 tours", "Superset · 4 tours"],
  ]);
  const took = mergeCopyDetail(edit(t, x => { x.sessions[1].blocks[0].rounds = 4; }, true), mine, 5, ["b:bB1"]).program;
  assert.equal(blk(took, "bB1").rounds, 4);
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
  // Le modèle change aussi le niveau : celui de l'élève reste (conflit), « prendre » donne celui du modèle.
  const t3 = edit(t2, x => { x.level = "expert"; }, true);
  const r2 = mergeCopyDetail(t3, mine, 6);
  assert.equal(r2.program.level, "essentiel");
  assert.deepEqual(r2.conflicts, [{ key: "h:level", kind: "head", where: "", what: "Suivi dans l'app", mine: "Essentiel", theirs: "Expert" }]);
  assert.equal(mergeCopyDetail(t3, mine, 6, ["h:level"]).program.level, "expert");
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

test("copie faite avant les empreintes par champ : modifié des deux côtés → conflit, la version de l'élève par défaut", () => {
  const t = base();
  const c = /** @type {any} */ (copyOf(t));
  // Empreintes d'avant : une seule par exercice (sans charge ni alternatives), une seule par bloc.
  c.templateItems = Object.fromEntries(Object.keys(c.templateItems).map(id => [id, itemSig(/** @type {any} */ (findItem(t, id)).item)]));
  assert.ok(Object.values(templateSig(t)).every(v => v.startsWith("2:")), "empreintes récentes : par champ");
  const mine = edit(c, p => { const a3 = p.sessions[0].blocks[1].items[0]; a3.reps = [5, 5]; a3.kg = 70; p.sessions[0].blocks[1].items[1].kg = 12; });
  const t2 = edit(t, x => { x.sessions[0].blocks[1].items[0].sets = 4; x.sessions[0].blocks[1].items[1].sets = 4; }, true);
  const r = mergeCopyDetail(t2, mine, 5);
  assert.deepEqual([itm(r.program, "a3").sets, itm(r.program, "a3").reps, itm(r.program, "a3").kg], [3, [5, 5], 70], "Squat : celui de l'élève");
  assert.deepEqual([itm(r.program, "a4").sets, itm(r.program, "a4").kg], [4, 12], "Pompes : charge seule changée pour l'élève → le modèle, avec sa charge");
  assert.deepEqual(r.conflicts.map(x => [x.key, x.kind]), [["i:a3", "item"]]);
  const took = itm(mergeCopyDetail(t2, mine, 5, ["i:a3"]).program, "a3");
  assert.deepEqual([took.sets, took.reps, took.kg], [4, [8, 10], 70]);
  assert.deepEqual(r.program.templateItems, templateSig(t2), "la fusion pose les empreintes par champ");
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
    { id: " s1 ", name: "n".repeat(40), autre: 1, blocks: [{ id: "b1", sig: "z".repeat(80), items: ["i1", "i1", 3, "", "b1", "i2"] }, { id: "b1", items: [] }, "x"] },
    { id: "s1", blocks: [] }, { blocks: [] }, null,
  ]), [{ id: "s1", name: "n".repeat(16), blocks: [{ id: "b1", sig: "z".repeat(64), items: ["i1", "3", "i2"] }] }], "empreinte des réglages d'un bloc : 64 caractères (une par réglage)");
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
