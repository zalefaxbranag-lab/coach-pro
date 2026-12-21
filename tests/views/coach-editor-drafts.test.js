// Brouillons de l'éditeur (CP-02, CP-35) : reprise après rechargement, version enregistrée depuis, empreintes du modèle.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newProgram, newSession, newBlock, newItem, cloneForClient } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { restoreOf, validDraft, putDraft, getDraft, dropDraft, flushDrafts } from "../../src/views/coach/editor-drafts.js";
import { rebaseDraft, patchItem, findPath } from "../../src/views/coach/editor-model.js";

function sample() {
  return newProgram({
    id: "prg-d", name: "Test", version: 3, updatedAt: 1,
    sessions: [newSession({ id: "s1", name: "Séance A", blocks: [newBlock("series", { id: "b1", items: [newItem("squat", { id: "i1", sets: 4, reps: [6, 8] })] })] })],
  });
}

test("brouillon parti de la version enregistrée : repris tel quel", () => {
  const saved = sample();
  const draft = { ...saved, name: "Test modifié" };
  const r = restoreOf({ draft, version: 3, at: 10 }, saved);
  assert.equal(r.kind, "same");
  assert.equal(r.rec?.draft.name, "Test modifié");
});

test("programme enregistré depuis le brouillon : on demande (jamais remplacé sans le dire)", () => {
  const saved = { ...sample(), version: 4 };
  const draft = { ...sample(), name: "Test modifié" };
  assert.equal(restoreOf({ draft, version: 3, at: 10 }, saved).kind, "stale");
});

test("rien à reprendre : pas de brouillon, brouillon identique, abîmé ou d'un autre programme", () => {
  const saved = sample();
  assert.equal(restoreOf(null, saved).kind, "none");
  assert.equal(restoreOf({ draft: { ...saved, version: 9, updatedAt: 99 }, version: 3, at: 1 }, saved).kind, "none");
  assert.equal(restoreOf(/** @type {any} */ ({ draft: { id: "prg-d" }, version: 3 }), saved).kind, "none");
  assert.equal(restoreOf({ draft: { ...saved, id: "autre", name: "x" }, version: 3, at: 1 }, saved).kind, "none");
  assert.equal(validDraft({ draft: saved, version: 3 }, "prg-d"), true);
  assert.equal(validDraft({ draft: saved }, "prg-d"), false);
  assert.equal(validDraft("texte", "prg-d"), false);
});

test("brouillon en mémoire : gardé, remplacé, puis oublié", () => {
  const p = sample();
  putDraft("prg-d", { ...p, name: "A" }, 3);
  assert.equal(getDraft("prg-d")?.draft.name, "A");
  putDraft("prg-d", { ...p, name: "B" }, 3);
  assert.equal(getDraft("prg-d")?.draft.name, "B");
  assert.equal(getDraft("prg-d")?.version, 3);
  flushDrafts(); // sans IndexedDB (Node) : rien ne casse, le brouillon reste en mémoire
  assert.equal(getDraft("prg-d")?.draft.name, "B");
  dropDraft("prg-d");
  assert.equal(getDraft("prg-d"), null);
});

test("enregistrer un brouillon repris garde les empreintes du modèle de la version enregistrée", () => {
  const t = getTemplate("tpl-fullbody-debutant");
  assert.ok(t);
  const copy = cloneForClient(t, { clientId: "nadia", id: "prg-n", now: 1 });
  // Le brouillon date d'avant une mise à jour du modèle : ses empreintes sont anciennes.
  const old = { ...copy, templateItems: { x: "vieux" }, templateHead: { name: "vieux" }, templateVersion: 1 };
  const it = copy.sessions[0].blocks[0].items[0];
  const draft = patchItem(old, it.id, { note: "Doucement." });
  const saved = { ...copy, templateVersion: 2 };
  const out = rebaseDraft(draft, saved);
  assert.deepEqual(out.templateItems, saved.templateItems);
  assert.deepEqual(out.templateHead, saved.templateHead);
  assert.equal(out.templateVersion, 2);
  assert.equal(out.clientId, "nadia");
  // … mais les modifications du coach restent.
  assert.equal(findPath(out, it.id)?.item?.note, "Doucement.");
  // Champ absent de la version enregistrée : retiré du brouillon.
  const plain = rebaseDraft({ ...draft, templateSessions: [] }, { ...saved, templateSessions: undefined });
  assert.equal("templateSessions" in plain, false);
});
