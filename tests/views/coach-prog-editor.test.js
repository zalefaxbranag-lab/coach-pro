// @ts-check
// Éditeur (P2) : tempo lisible (CP-27), séries réglées par le bloc et cardio de retour au calme (CP-36), programme
// vide créé par « + » (CP-23), bloc ajouté en haut de la séance (CP-34).
import { test } from "node:test";
import assert from "node:assert/strict";
import { newProgram, isBlankProgram, describeItem, validateProgram, repairProgram } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { tempoOf, setsFromBlock, reviewDraft, addBlock, moveBlockTo } from "../../src/views/coach/editor-model.js";
import { cardioOnly } from "../../src/views/coach/editor-plan.js";

/** @typedef {import("../../src/lib/types.js").Program} Program */

test("tempoOf : quatre temps, chiffres ou X, remis en forme ; le reste n'est pas un tempo", () => {
  assert.equal(tempoOf("31X1"), "3-1-X-1");
  assert.equal(tempoOf("3 1 x 1"), "3-1-X-1");
  assert.equal(tempoOf("3/1/1/0"), "3-1-1-0");
  assert.equal(tempoOf(" 2-0-2-0 "), "2-0-2-0");
  assert.equal(tempoOf("10-0-1-0"), "10-0-1-0", "un temps long (10 s de descente) reste possible, séparé");
  for (const bad of ["31X1 lent!!", "3-1-1", "abcd", "3-1-1-0-2"]) assert.equal(tempoOf(bad), "", bad);
  assert.equal(tempoOf(""), "");
  assert.equal(tempoOf(undefined), "");
});

test("reviewDraft : un tempo illisible est un point à vérifier ; un tempo correct, rien", () => {
  const p = newProgram({ id: "p", name: "Test" });
  const s = p.sessions[0];
  /** @param {string} tempo @returns {Program} */
  const withTempo = tempo => ({ ...p, sessions: [{ ...s, blocks: [{ id: "b", type: "series", items: [{ id: "i", name: "Squat", sets: 3, reps: [8, 8], tempo }] }] }] });
  const bad = reviewDraft(withTempo("31X1 lent!!")).filter(x => x.id === "i:i:tempo");
  assert.equal(bad.length, 1);
  assert.equal(bad[0].text, "Squat : tempo à corriger (4 temps, chiffres ou X, ex. 3-1-X-0).");
  assert.equal(reviewDraft(withTempo("3-1-X-0")).filter(x => x.id === "i:i:tempo").length, 0);
});

test("setsFromBlock : dans un circuit à tours, l'exercice s'écrit « 8 répétitions », comme chez l'élève (CP-36)", () => {
  const t = /** @type {Program} */ (getTemplate("tpl-reprise-douce"));
  const circuit = t.sessions.flatMap(s => s.blocks).find(b => b.type === "circuit" && b.rounds);
  assert.ok(circuit, "le modèle « Reprise en douceur » a un circuit à tours");
  assert.equal(setsFromBlock(circuit), true);
  const step = circuit.items.find(it => Array.isArray(it.reps));
  assert.ok(step);
  assert.match(describeItem(step), /^1 × /, "décrit seul, l'exercice garde « 1 × 8 »");
  assert.match(describeItem({ ...step, sets: undefined }), /^\d+ répétitions/);
  assert.equal(setsFromBlock({ id: "x", type: "series", items: [] }), false);
  assert.equal(setsFromBlock({ id: "x", type: "circuit", items: [] }), false, "circuit sans tours : les séries de l'exercice comptent");
  assert.equal(setsFromBlock({ id: "x", type: "emom", minutes: 10, items: [] }), true);
  assert.equal(setsFromBlock({ id: "x", type: "amrap", items: [] }), true);
});

test("cardioOnly : le vélo de retour au calme s'annonce « Cardio », pas « Séries » (CP-36)", () => {
  const t = /** @type {Program} */ (getTemplate("tpl-fullbody-debutant"));
  const blocks = t.sessions.flatMap(s => s.blocks).filter(b => b.type === "series");
  const velo = blocks.find(b => b.items.length === 1 && b.items[0].exerciseId === "velo");
  assert.ok(velo, "Full body débutant finit une séance par du vélo");
  assert.equal(cardioOnly(velo), true);
  assert.equal(blocks.filter(b => b !== velo).some(cardioOnly), false, "les blocs de musculation restent « Séries »");
});

test("isBlankProgram : seulement le programme laissé tel que « + » l'a créé (CP-23)", () => {
  const p = newProgram({ name: "Nouveau programme", source: { kind: "manuel" }, updatedAt: 1 });
  assert.equal(isBlankProgram(p), true);
  assert.deepEqual(validateProgram(repairProgram(p)), []);
  const s = p.sessions[0];
  assert.equal(isBlankProgram({ ...p, name: "Programme de Nadia" }), false, "renommé");
  assert.equal(isBlankProgram({ ...p, notes: "Bois de l'eau." }), false, "consignes écrites");
  assert.equal(isBlankProgram({ ...p, sessions: [{ ...s, blocks: [{ id: "b", type: "texte", text: "Échauffement", items: [] }] }] }), false, "un bloc");
  assert.equal(isBlankProgram({ ...p, sessions: [s, { ...s, id: "s2", name: "Séance B" }] }), false, "deux séances");
  assert.equal(isBlankProgram({ ...p, version: 2 }), false, "déjà enregistré une fois");
  assert.equal(isBlankProgram({ ...p, clientId: "nadia" }), false, "programme d'un élève");
  assert.equal(isBlankProgram({ ...p, goal: "force" }), false, "objectif choisi");
  assert.equal(isBlankProgram(null), false);
});

test("addBlock(…, { first }) : un échauffement ajouté en haut de la séance (CP-34)", () => {
  const t = /** @type {Program} */ (getTemplate("tpl-haut-bas"));
  const s = t.sessions[0];
  const r = addBlock(t, s.id, "texte", { first: true, mkId: () => "blk-new" });
  const blocks = r.program.sessions[0].blocks;
  assert.equal(r.id, "blk-new");
  assert.equal(blocks[0].id, "blk-new");
  assert.equal(blocks.length, s.blocks.length + 1);
  const end = addBlock(t, s.id, "texte", { afterId: s.blocks[s.blocks.length - 1].id, mkId: () => "blk-end" });
  assert.equal(end.program.sessions[0].blocks.at(-1)?.id, "blk-end");
});

test("moveBlockTo : un bloc tout en haut ou tout en bas d'un coup ; déjà à sa place : même programme (CP-34)", () => {
  const t = /** @type {Program} */ (getTemplate("tpl-haut-bas"));
  const s = t.sessions[0];
  const ids = s.blocks.map(b => b.id);
  assert.ok(ids.length >= 3);
  const last = ids[ids.length - 1];
  const up = moveBlockTo(t, last, "haut");
  assert.deepEqual(up.sessions[0].blocks.map(b => b.id), [last, ...ids.slice(0, -1)]);
  const down = moveBlockTo(up, last, "fin");
  assert.deepEqual(down.sessions[0].blocks.map(b => b.id), ids);
  assert.equal(moveBlockTo(t, ids[0], "haut").sessions[0], s, "déjà en haut : séance inchangée");
  assert.equal(moveBlockTo(t, "inconnu", "fin").sessions[0], s);
});
