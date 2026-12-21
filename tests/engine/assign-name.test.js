// @ts-check
// Nom vu par l'élève (CP-17) : à l'assignation, le coach peut donner aux élèves un autre nom que celui du modèle
// (« PROG FORCE – Karim – bloc 3 » → « Force – bloc 3 »). La copie le porte ; il reste à l'élève quand le modèle change.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { repairProgram, headSig } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi

/** Monde d'un coach (Léa) avec Julie et Lucas, et son modèle au nom interne. @returns {World} */
function world() {
  const t = T(MON, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  for (const [id, firstName] of [["julie", "Julie"], ["lucas", "Lucas"]]) {
    w = E.addClient(w, { firstName, level: "complet", timezone: TZ, id, sex: "F", templateId: "tpl-fullbody-debutant" }, t);
    const c = /** @type {any} */ (w.clients.find(x => x.id === id));
    w = E.acceptInvite(w, { code: c.invite.code }, t);
  }
  const own = repairProgram({ ...getTemplate("tpl-fullbody-debutant"), id: "tpl_karim", name: "PROG FORCE – Karim – bloc 3", version: 1 });
  return E.updateProgram(w, { program: own }, T(MON, 10));
}

test("assignProgram({ name }) : la copie porte le nom vu par l'élève, le message aussi ; l'empreinte reste celle du modèle", () => {
  const w = E.assignProgram(world(), { templateId: "tpl_karim", clientIds: ["julie", "lucas"], name: "  Force –\n bloc 3 " }, T(MON, 11));
  for (const id of ["julie", "lucas"]) {
    const p = /** @type {Program} */ (E.programFor(w, id));
    assert.equal(p.name, "Force – bloc 3", `${id} : nom nettoyé (espaces, retour à la ligne)`);
    assert.equal(p.templateId, "tpl_karim");
    assert.deepEqual(p.templateHead, headSig(repairProgram(/** @type {Program} */ (E.templateOf(w, "tpl_karim")))), "empreinte du modèle");
    const msg = w.messages.filter(m => m.clientId === id).pop();
    assert.match(String(msg && msg.text), /Force – bloc 3/);
    assert.doesNotMatch(String(msg && msg.text), /Karim|PROG/);
  }
  assert.equal(E.templateOf(w, "tpl_karim")?.name, "PROG FORCE – Karim – bloc 3", "le modèle garde son nom");
});

test("assignProgram : nom vide, trop long ou invalide → nom du modèle (ou borné à 120 caractères)", () => {
  for (const name of [undefined, "", "   ", 42, { a: 1 }]) {
    const w = E.assignProgram(world(), { templateId: "tpl_karim", clientIds: ["julie"], name }, T(MON, 11));
    assert.equal(E.programFor(w, "julie")?.name, "PROG FORCE – Karim – bloc 3", String(name));
  }
  const w = E.assignProgram(world(), { templateId: "tpl_karim", clientIds: ["julie"], name: "x".repeat(300) }, T(MON, 11));
  assert.equal(E.programFor(w, "julie")?.name, "x".repeat(120));
});

test("modèle mis à jour : le nom vu par l'élève reste le sien ; renommé, c'est un conflit tranché pour l'élève par défaut", () => {
  let w = E.assignProgram(world(), { templateId: "tpl_karim", clientIds: ["julie"], name: "Force – bloc 3" }, T(MON, 11));
  const edit = (/** @type {World} */ x, /** @type {(p: any) => void} */ fn, /** @type {number} */ at) => {
    const t = /** @type {any} */ (structuredClone(E.templateOf(x, "tpl_karim")));
    fn(t);
    return E.updateProgram(x, { program: t }, at);
  };
  w = edit(w, t => { t.sessions[0].blocks[1].items[1].sets = 4; }, T(MON, 12));
  const labels = E.propagationPreview(w, "tpl_karim").flatMap(e => e.changes.map(c => c.label));
  assert.ok(labels.length === 1 && !labels.some(l => /^Nom/.test(l)), `seul l'exercice change : ${labels.join(" | ")}`);
  w = E.propagateTemplate(w, { templateId: "tpl_karim" }, T(MON, 13));
  assert.equal(E.programFor(w, "julie")?.name, "Force – bloc 3");
  // Le modèle est renommé : le nom de l'élève reste, sauf si le coach prend celui du modèle.
  w = edit(w, t => { t.name = "PROG FORCE – Karim – bloc 4"; }, T(MON, 14));
  const conflicts = E.propagationPreview(w, "tpl_karim")[0].conflicts;
  assert.deepEqual(conflicts.map(c => c.key), ["h:name"]);
  w = E.propagateTemplate(w, { templateId: "tpl_karim" }, T(MON, 15));
  assert.equal(E.programFor(w, "julie")?.name, "Force – bloc 3");
});
