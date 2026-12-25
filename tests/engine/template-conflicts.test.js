// @ts-check
// CP-01 : appliquer un modèle modifié ne remet jamais en douce ce que le coach a changé pour un élève. Les deux cas
// signalés, rejoués tels quels : Fentes arrière remplacées par Pont fessier pour Nadia (genou), puis le modèle passe
// les fentes de 2 à 3 séries ; Assis-debout réglé à 6–8 avec une note genou pour Nadia, puis le modèle passe à 3×10–12.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { repairProgram, findItem } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { getExercise } from "../../src/domain/exercises.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi
const NOTE = "Genou gauche : descends seulement jusqu'à frôler la chaise.";

/** Monde d'un coach sans élève. @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/**
 * Le coach duplique un modèle de la bibliothèque (« tpl_coach ») et l'assigne à Nadia, Martine et Gérard.
 * @param {string} libId @returns {World}
 */
function following(libId) {
  const t = T(MON, 9);
  let w = blank(t);
  for (const [id, firstName] of [["nadia", "Nadia"], ["martine", "Martine"], ["gerard", "Gérard"]]) {
    w = E.addClient(w, { firstName, level: "essentiel", timezone: TZ, id, sex: id === "gerard" ? "M" : "F" }, t);
    w = E.acceptInvite(w, { code: /** @type {any} */ (/** @type {any} */ (E.clientOf(w, id)).invite).code }, t);
  }
  const own = repairProgram({ ...getTemplate(libId), id: "tpl_coach", name: "Ma version", version: 1 });
  w = E.updateProgram(w, { program: own }, T(MON, 10));
  return E.assignProgram(w, { templateId: "tpl_coach", clientIds: ["nadia", "martine", "gerard"] }, T(MON, 10, 5));
}
/** @param {World} w @param {string} who */
const copy = (w, who) => /** @type {Program} */ (E.programFor(w, who));
/** @param {Program} p @param {string} exerciseId */
const itemOf = (p, exerciseId) => /** @type {any} */ (p.sessions.flatMap(s => s.blocks.flatMap(b => b.items)).find(i => i.exerciseId === exerciseId));
/** Le coach modifie un exercice (par son exercice de bibliothèque) dans un programme et l'enregistre. @param {World} w @param {Program} p @param {string} exerciseId @param {(it: any) => void} fn @param {number} at */
function editItem(w, p, exerciseId, fn, at) {
  const x = /** @type {any} */ (structuredClone(p));
  for (const s of x.sessions) for (const b of s.blocks) for (const it of b.items) if (it.exerciseId === exerciseId) fn(it);
  return E.updateProgram(w, { program: x }, at);
}
/** @param {World} w @param {Record<string, string[]>} [take] */
const preview = (w, take) => E.propagationPreview(w, "tpl_coach", take);
/** @param {ReturnType<typeof preview>} pv @param {string} who */
const of = (pv, who) => /** @type {any} */ (pv.find(e => e.clientId === who));

test("CP-01 : Fentes arrière remplacées par Pont fessier pour Nadia ; le modèle passe les fentes à 3 séries → Nadia garde son Pont fessier", () => {
  let w = following("tpl-fullbody-debutant");
  // « Changer d'exercice » dans la copie de Nadia (comme l'éditeur : exercice, nom et alternatives de la bibliothèque).
  const bridge = /** @type {any} */ (getExercise("pont-fessier"));
  w = editItem(w, copy(w, "nadia"), "fentes-arriere", it => { it.exerciseId = bridge.id; it.name = bridge.name; it.alternatives = bridge.alternatives.slice(0, 3); }, T(MON, 11));
  const fentesId = /** @type {any} */ (itemOf(/** @type {Program} */ (E.templateOf(w, "tpl_coach")), "fentes-arriere")).id;
  w = editItem(w, /** @type {Program} */ (E.templateOf(w, "tpl_coach")), "fentes-arriere", it => { it.sets = 3; }, T(MON, 12));

  const pv = preview(w);
  const nadia = of(pv, "nadia");
  assert.deepEqual(nadia.changes, [], "rien n'est annoncé pour Nadia : ni « Pont fessier remplacé par Fentes arrière », ni « note modifiée »");
  assert.deepEqual(nadia.conflicts.map((/** @type {any} */ c) => [c.key, c.kind, c.where, c.mine, c.theirs]), [
    [`i:${fentesId}`, "swap", "Séance B", "Pont fessier 2 × 8–10 · repos 1 min", "Fentes arrière 3 × 8–10 · repos 1 min"],
  ]);
  assert.deepEqual(of(pv, "martine").changes.map((/** @type {any} */ c) => c.label), ["Séance B : Fentes arrière 2×8–10 · repos 1 min → 3×8–10 · repos 1 min"]);
  assert.deepEqual(of(pv, "martine").conflicts, []);

  // Appliquer à tous (choix par défaut : « garder » pour Nadia).
  const done = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 13));
  const mine = copy(done, "nadia");
  assert.equal(itemOf(mine, "fentes-arriere"), undefined, "les fentes ne reviennent pas");
  assert.deepEqual([itemOf(mine, "pont-fessier") && findItem(mine, fentesId)?.item.name, findItem(mine, fentesId)?.item.sets], ["Pont fessier", 2]);
  assert.equal(itemOf(copy(done, "martine"), "fentes-arriere").sets, 3);
  // Programme donné ce matin : c'est son message qui le dit, aucun autre ne s'ajoute (RC1-10).
  assert.equal(done.messages.length, w.messages.length);
  assert.deepEqual(done.messages.filter(m => !w.messages.includes(m)).map(m => [m.clientId, m.change?.lines]).sort(),
    [["gerard", ["Fentes arrière : 3 séries au lieu de 2"]], ["martine", ["Fentes arrière : 3 séries au lieu de 2"]]], "rien n'est dit à Nadia : rien ne change dans son programme");
  assert.deepEqual(preview(done), [], "le choix tient : le conflit ne revient pas");

  // « Prendre Fentes arrière 3 × 8–10 (modèle) » pour Nadia : tout l'exercice du modèle.
  const take = { [copy(w, "nadia").id]: [`i:${fentesId}`] };
  assert.deepEqual(of(preview(w, take), "nadia").changes.map((/** @type {any} */ c) => c.label), [
    "Séance B : Pont fessier remplacé par Fentes arrière",
    "Séance B : Fentes arrière 2×8–10 · repos 1 min → 3×8–10 · repos 1 min",
    "Séance B : Fentes arrière, alternatives modifiées",
  ]);
  const took = copy(E.propagateTemplate(w, { templateId: "tpl_coach", take }, T(MON, 13)), "nadia");
  assert.deepEqual([findItem(took, fentesId)?.item.exerciseId, findItem(took, fentesId)?.item.sets], ["fentes-arriere", 3]);
});

test("CP-01 : Assis-debout réglé à 6–8 avec une note genou pour Nadia ; le modèle passe à 3×10–12 → ses répétitions et sa note restent", () => {
  let w = following("tpl-reprise-douce");
  w = editItem(w, copy(w, "nadia"), "assis-debout", it => { it.reps = [6, 8]; it.note = NOTE; }, T(MON, 11));
  const id = /** @type {any} */ (itemOf(/** @type {Program} */ (E.templateOf(w, "tpl_coach")), "assis-debout")).id;
  w = editItem(w, /** @type {Program} */ (E.templateOf(w, "tpl_coach")), "assis-debout", it => { it.sets = 3; it.reps = [10, 12]; }, T(MON, 12));

  const pv = preview(w);
  const nadia = of(pv, "nadia");
  // Les séries (changées par le modèle seul) arrivent ; les répétitions, changées des deux côtés : conflit, les siennes.
  assert.deepEqual(nadia.changes.map((/** @type {any} */ c) => c.label), ["Séance 1 : Assis-debout sur chaise 2×6–8 · repos 1 min → 3×6–8 · repos 1 min"]);
  assert.ok(!JSON.stringify(pv).includes("note modifiée"), "la note du modèle n'a pas changé : jamais « note modifiée »");
  assert.deepEqual(nadia.conflicts.map((/** @type {any} */ c) => [c.key, c.kind, c.what, c.mine, c.theirs]), [
    [`i:${id}`, "item", "Assis-debout sur chaise", "3 × 6–8", "3 × 10–12"],
  ]);
  const done = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 13));
  const it = /** @type {any} */ (findItem(copy(done, "nadia"), id)).item;
  assert.deepEqual([it.sets, it.reps, it.note], [3, [6, 8], NOTE]);
  const other = /** @type {any} */ (findItem(copy(done, "gerard"), id)).item;
  assert.deepEqual([other.sets, other.reps, other.note], [3, [10, 12], "Avec une chaise stable, contre un mur."]);
  // « Prendre 3 × 10–12 (modèle) » : les répétitions du modèle ; la note de Nadia (le modèle n'y a pas touché) reste.
  const took = E.propagateTemplate(w, { templateId: "tpl_coach", take: { [copy(w, "nadia").id]: [`i:${id}`] } }, T(MON, 13));
  const t2 = /** @type {any} */ (findItem(copy(took, "nadia"), id)).item;
  assert.deepEqual([t2.sets, t2.reps, t2.note], [3, [10, 12], NOTE]);
});

test("CP-01 : un exercice retiré pour l'élève reste retiré ; une note de séance et une charge réglées pour lui restent", () => {
  let w = following("tpl-reprise-douce");
  const p = /** @type {any} */ (structuredClone(copy(w, "nadia")));
  p.sessions[0].blocks[1].items = p.sessions[0].blocks[1].items.filter((/** @type {any} */ i) => i.exerciseId !== "pompes-murales");
  p.sessions[0].notes = "Nadia : genou d'abord.";
  w = E.updateProgram(w, { program: p }, T(MON, 11));
  const t = /** @type {any} */ (structuredClone(E.templateOf(w, "tpl_coach")));
  for (const it of t.sessions[0].blocks[1].items) if (it.exerciseId === "pompes-murales") it.sets = 3;
  t.sessions[0].notes = "Bois de l'eau entre les exercices.";
  w = E.updateProgram(w, { program: t }, T(MON, 12));
  const done = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 13));
  const mine = copy(done, "nadia");
  assert.equal(itemOf(mine, "pompes-murales"), undefined);
  assert.equal(mine.sessions[0].notes, "Nadia : genou d'abord.");
  assert.equal(itemOf(copy(done, "martine"), "pompes-murales").sets, 3);
});
