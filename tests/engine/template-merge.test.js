// @ts-check
// Appliquer un modèle modifié aux copies des élèves (fusion à trois voies, `E.propagationPreview` / `E.propagateTemplate`) :
// ce que le coach a changé pour un élève (exercice retiré ou ajouté, note de séance…) reste ; l'aperçu montre
// exactement, et en entier, ce qui changera pour chacun ; le message à l'élève compte les vrais changements.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { repairProgram, itemsOf, findItem, structureSig } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi
const S = "tpl-fullbody-debutant";
const HIPS = `${S}-s1-b1-i2`; // Mobilité des hanches 90/90 (séance A)
const BUG = `${S}-s2-b2-i5`; // Insecte mort (dead bug) (séance B)

/** Monde d'un coach (Léa) sans élève. @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/** Julie et Marc suivent une copie du programme « Full body maison » de Léa (8 semaines). @returns {World} */
function following() {
  const t = T(MON, 9);
  let w = blank(t);
  for (const [id, firstName] of [["julie", "Julie"], ["marc", "Marc"]]) {
    w = E.addClient(w, { firstName, level: "complet", timezone: TZ, id, sex: id === "julie" ? "F" : "M", templateId: S }, t);
    w = E.acceptInvite(w, { code: /** @type {any} */ (/** @type {any} */ (E.clientOf(w, id)).invite).code }, t);
  }
  const own = repairProgram({ ...getTemplate(S), id: "tpl_coach", name: "Full body maison", weeks: 8, version: 1 });
  w = E.updateProgram(w, { program: own }, T(MON, 10));
  return E.assignProgram(w, { templateId: "tpl_coach", clientIds: ["julie", "marc"] }, T(MON, 10, 5));
}
/** Le coach modifie son programme. @param {World} w @param {(p: any) => void} edit @param {number} at */
function editTemplate(w, edit, at) {
  const t = /** @type {any} */ (structuredClone(E.templateOf(w, "tpl_coach")));
  edit(t);
  return E.updateProgram(w, { program: t }, at);
}
/** Le coach modifie la copie d'un élève. @param {World} w @param {string} who @param {(p: any) => void} edit @param {number} at */
function editCopy(w, who, edit, at) {
  const p = /** @type {any} */ (structuredClone(E.programFor(w, who)));
  edit(p);
  return E.updateProgram(w, { program: p }, at);
}
/** Retire un exercice d'un programme (copie en cours d'édition). @param {any} p @param {string} id */
const drop = (p, id) => { for (const s of p.sessions) for (const b of s.blocks) b.items = b.items.filter((/** @type {any} */ i) => i.id !== id); };
/** @param {any} p @param {string} id @param {(it: any) => void} fn */
const tweak = (p, id, fn) => { for (const s of p.sessions) for (const b of s.blocks) for (const it of b.items) if (it.id === id) fn(it); };
/** @param {World} w @param {string} who */
const copy = (w, who) => /** @type {Program} */ (E.programFor(w, who));
/** @param {World} w @param {string} who */
const entry = (w, who) => /** @type {any} */ (E.propagationPreview(w, "tpl_coach").find(e => e.clientId === who));
/** @param {World} w @param {string} who @param {Record<string, string[]>} take */
const entry2 = (w, who, take) => /** @type {any} */ (E.propagationPreview(w, "tpl_coach", take).find(e => e.clientId === who));
/** @param {World} w @param {string} who */
const lastMessage = (w, who) => (w.messages.filter(m => m.clientId === who).at(-1) || { text: "" }).text;
/** Donné ce matin : c'est ce message-là qui dit l'ajustement (RC1-10), et ce qui change, une phrase simple par ligne. @param {World} w @param {string} who */
const adjusted = (w, who) => { const m = w.messages.filter(x => x.clientId === who).at(-1); return [/^Nouveau programme de Léa : .+ Léa l'a ajusté depuis\.$/.test(m?.text || ""), m?.change?.lines]; };

/** Julie : la hanche retirée, une note de séance, un exercice de genou en plus. @param {World} w */
function customizeJulie(w) {
  return editCopy(w, "julie", p => {
    drop(p, HIPS);
    p.sessions[0].notes = "Julie : on ménage le genou cette semaine.";
    p.sessions[0].blocks[1].items.push({ id: "it_julie_genou", name: "Extension de jambe isométrique (genou)", sets: 3, sec: 30 });
    p.sessions[0].blocks[1].items[0].kg = 14;
  }, T(MON, 11));
}

test("le cas signalé : ce que Léa a changé pour Julie reste ; l'aperçu ne parle que du changement du modèle, le message du jour dit tout depuis ce matin", () => {
  let w = customizeJulie(following());
  w = editTemplate(w, t => tweak(t, BUG, it => { it.sets = (it.sets || 3) + 1; }), T(MON, 12));
  const one = /^Séance B : Insecte mort \(dead bug\) 3×[^→]+ → 4×/;
  for (const who of ["julie", "marc"]) {
    const e = entry(w, who);
    assert.equal(e.changes.length, 1, `${who} : ${JSON.stringify(e.changes)}`);
    assert.match(e.changes[0].label, one);
    assert.deepEqual(e.copies.map((/** @type {any} */ c) => [c.programId, c.pending, c.changes]), [[copy(w, who).id, false, e.changes]]);
  }
  w = E.propagateTemplate(w, { templateId: "tpl_coach", clientIds: ["julie"] }, T(MON, 13));
  const p = copy(w, "julie");
  assert.equal(findItem(p, HIPS), null, "la hanche retirée ne revient pas");
  assert.ok(findItem(p, "it_julie_genou"), "l'exercice de genou reste");
  assert.equal(p.sessions[0].notes, "Julie : on ménage le genou cette semaine.");
  assert.equal(p.sessions[0].blocks[1].items[0].kg, 14);
  assert.equal(findItem(p, BUG)?.item.sets, 4);
  assert.deepEqual(adjusted(w, "julie"), [true, ["Séance A : nouvelles consignes", "Squat goblet : 14 kg", "En plus : Extension de jambe isométrique (genou) (séance A)",
    "En moins : Mobilité des hanches 90/90 (séance A)", "Insecte mort (dead bug) : 4 séries au lieu de 3"]]);
  assert.equal(entry(w, "julie"), undefined, "Julie est à jour");
  assert.ok(entry(w, "marc"), "Marc, pas encore");
});

test("un élève pour qui rien ne change n'est pas proposé, et l'appliquer à tous ne le touche pas", () => {
  let w = editCopy(following(), "julie", p => drop(p, BUG), T(MON, 11));
  w = editTemplate(w, t => tweak(t, BUG, it => { it.sets = 5; }), T(MON, 12));
  assert.deepEqual(E.propagationPreview(w, "tpl_coach").map(e => e.clientId), ["marc"]);
  const before = copy(w, "julie"), said = w.messages;
  w = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 13));
  assert.equal(copy(w, "julie"), before, "copie de Julie pas réécrite");
  assert.equal(findItem(copy(w, "marc"), BUG)?.item.sets, 5);
  assert.deepEqual(w.messages.filter((m, i) => m !== said[i]).map(m => m.clientId), ["marc"], "un seul message change, celui de Marc");
});

test("aperçu complet : tous les changements de chacun, et le message les dit tous", () => {
  let w = customizeJulie(following());
  w = editTemplate(w, t => {
    t.sessions[1].notes = "Respire entre les séries.";
    for (const it of t.sessions[2].blocks[1].items) it.sets = 4;
    t.sessions[0].blocks[0].items.push({ id: "it_tpl_new", name: "Chat-vache", sets: 1, reps: [8, 8] });
  }, T(MON, 12));
  const e = entry(w, "julie");
  assert.equal(e.changes.length, 7, JSON.stringify(e.changes));
  assert.deepEqual(e.changes.map((/** @type {any} */ c) => c.kind), ["ajout", "modif", "modif", "modif", "modif", "modif", "modif"]);
  w = E.propagateTemplate(w, { templateId: "tpl_coach", clientIds: ["julie"] }, T(MON, 13));
  assert.deepEqual(adjusted(w, "julie"), [true, ["Séance A : nouvelles consignes", "Squat goblet : 14 kg", "En plus : Chat-vache (séance A)", "En plus : Extension de jambe isométrique (genou) (séance A)",
    "En moins : Mobilité des hanches 90/90 (séance A)", "Séance B : nouvelles consignes", "Soulevé de terre roumain haltères : 4 séries au lieu de 3", "Développé épaules haltères : 4 séries au lieu de 3",
    "Rowing haltère : 4 séries au lieu de 3", "Montée sur banc : 4 séries au lieu de 2", "Gainage latéral : 4 séries au lieu de 2"]]);
  assert.equal(findItem(copy(w, "julie"), HIPS), null);
});

test("programme en cours et cycle prévu : `copies` les distingue ; `programIds` ne met à jour que la copie choisie", () => {
  let w = following();
  w = E.assignProgram(w, { templateId: "tpl_coach", clientIds: ["marc"], start: "apres_actuel" }, T(MON, 10, 30));
  const nextId = /** @type {any} */ (E.clientOf(w, "marc")).nextProgram.programId;
  w = editTemplate(w, t => tweak(t, BUG, it => { it.sets = 5; }), T(MON, 12));
  const e = entry(w, "marc");
  assert.deepEqual(e.copies.map((/** @type {any} */ c) => [c.programId, c.pending]), [[copy(w, "marc").id, false], [nextId, true]]);
  assert.deepEqual(e.programIds, [copy(w, "marc").id, nextId]);
  // « Mettre à jour » depuis la fiche : le programme en cours seulement.
  w = E.propagateTemplate(w, { templateId: "tpl_coach", clientIds: ["marc"], programIds: [copy(w, "marc").id] }, T(MON, 13));
  assert.equal(findItem(copy(w, "marc"), BUG)?.item.sets, 5);
  const pending = /** @type {Program} */ (w.programs.find(p => p.id === nextId));
  assert.notEqual(findItem(pending, BUG)?.item.sets, 5, "le cycle prévu attend");
  assert.deepEqual([entry(w, "marc").pending, entry(w, "marc").programIds], [true, [nextId]]);
});

test("copie plus ancienne, sans empreinte de structure : l'exercice retiré ne revient pas, et la mise à jour pose la structure", () => {
  let w = editCopy(following(), "julie", p => drop(p, HIPS), T(MON, 11));
  const old = /** @type {any} */ ({ ...copy(w, "julie") });
  delete old.templateSessions;
  w = { ...w, programs: w.programs.map(p => (p.id === old.id ? old : p)) };
  w = editTemplate(w, t => tweak(t, BUG, it => { it.sets = 5; }), T(MON, 12));
  assert.equal(entry(w, "julie").changes.length, 1);
  w = E.propagateTemplate(w, { templateId: "tpl_coach", clientIds: ["julie"] }, T(MON, 13));
  const p = copy(w, "julie");
  assert.equal(findItem(p, HIPS), null);
  assert.deepEqual(p.templateSessions, structureSig(repairProgram(/** @type {Program} */ (E.templateOf(w, "tpl_coach")))));
});

test("deux mises à jour de suite : les choix faits pour Julie tiennent, même quand le modèle touche à ce qu'elle n'a plus", () => {
  let w = customizeJulie(following());
  w = editTemplate(w, t => tweak(t, BUG, it => { it.sets = 4; }), T(MON, 12));
  w = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 13));
  w = editTemplate(w, t => { tweak(t, HIPS, it => { it.sec = 60; }); t.sessions[0].notes = "Nouvelle note du modèle"; }, T(MON, 14));
  // Les notes de la séance A ont changé des deux côtés : celles de Julie restent (conflit). La hanche, retirée pour elle, ne revient pas.
  const e = entry(w, "julie");
  assert.deepEqual([e.changes, e.conflicts.map((/** @type {any} */ c) => [c.key, c.kind, c.programId])], [[], [[`s:${S}-s1`, "session", copy(w, "julie").id]]]);
  // « Prendre » la version du modèle : le changement apparaît dans l'aperçu, puis s'applique.
  const take = { [copy(w, "julie").id]: [`s:${S}-s1`] };
  assert.deepEqual(entry2(w, "julie", take).changes.map((/** @type {any} */ c) => c.label), ["Séance A : notes modifiées"]);
  const kept = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 15));
  assert.equal(copy(kept, "julie").sessions[0].notes, "Julie : on ménage le genou cette semaine.");
  assert.equal(copy(kept, "julie").version, copy(w, "julie").version, "rien ne change pour Julie : même version");
  assert.equal(lastMessage(kept, "julie"), lastMessage(w, "julie"), "ni message");
  assert.deepEqual(E.propagationPreview(kept, "tpl_coach"), [], "le conflit tranché ne revient pas");
  w = E.propagateTemplate(w, { templateId: "tpl_coach", take }, T(MON, 15));
  const p = copy(w, "julie");
  assert.deepEqual([findItem(p, HIPS), !!findItem(p, "it_julie_genou"), p.sessions[0].notes, findItem(p, BUG)?.item.sets], [null, true, "Nouvelle note du modèle", 4]);
});

test("objectif et niveau : ceux choisis pour l'élève restent tant que le modèle ne les change pas", () => {
  let w = editCopy(following(), "julie", p => { p.level = "expert"; }, T(MON, 11));
  w = editTemplate(w, t => { t.goal = "force"; }, T(MON, 12));
  const labels = entry(w, "julie").changes.map((/** @type {any} */ c) => c.label);
  assert.equal(labels.length, 1, JSON.stringify(labels));
  assert.match(labels[0], /^Objectif : .+ → Force$/, "le niveau de Julie n'est pas proposé");
  w = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 13));
  assert.deepEqual([copy(w, "julie").goal, copy(w, "julie").level], ["force", "expert"]);
});

test("solo (K2) : l'empreinte de structure part avec le reste du lien au modèle", () => {
  const w = following();
  assert.ok(copy(w, "julie").templateSessions, "la copie l'a");
  const solo = /** @type {World} */ (E.soloWorldFrom(w, "julie", T(MON, 12)));
  const mine = /** @type {any} */ (solo.programs[0]);
  assert.deepEqual([mine.templateId, mine.templateItems, mine.templateHead, mine.templateSessions], [undefined, undefined, undefined, undefined]);
  assert.ok(itemsOf(mine.sessions[0]).length > 0);
});
