// @ts-check
// Copie d'un modèle (C-P2-10) : le nom, la durée et les notes propres à l'élève restent les siens quand le modèle est
// appliqué, tant que le modèle ne les a pas changés (empreinte `templateHead`, comme `templateItems` pour les exercices).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { repairProgram, headSig, diffPrograms } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const TZ = "Europe/Paris";
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const MON = "2026-11-02"; // lundi

/** Monde d'un coach (Léa) sans élève. @param {number} t @returns {World} */
const blank = t => ({ v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

/** Julie suit une copie du programme « Full body maison » du coach (8 semaines). @returns {World} */
function following() {
  const t = T(MON, 9);
  let w = E.addClient(blank(t), { firstName: "Julie", level: "complet", timezone: TZ, id: "julie", sex: "F", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const own = repairProgram({ ...getTemplate("tpl-fullbody-debutant"), id: "tpl_coach", name: "Full body maison", notes: "Trois séances par semaine.", weeks: 8, version: 1 });
  w = E.updateProgram(w, { program: own }, T(MON, 10));
  return E.assignProgram(w, { templateId: "tpl_coach", clientIds: ["julie"] }, T(MON, 10, 5));
}
/** Le coach modifie son programme. @param {World} w @param {(p: any) => void} edit @param {number} at */
function editTemplate(w, edit, at) {
  const t = /** @type {any} */ (structuredClone(E.templateOf(w, "tpl_coach")));
  edit(t);
  return E.updateProgram(w, { program: t }, at);
}
/** Le coach modifie la copie de Julie. @param {World} w @param {(p: any) => void} edit @param {number} at */
function editCopy(w, edit, at) {
  const p = /** @type {any} */ (structuredClone(E.programFor(w, "julie")));
  edit(p);
  return E.updateProgram(w, { program: p }, at);
}
const labels = (/** @type {World} */ w) => E.propagationPreview(w, "tpl_coach").flatMap(e => e.changes.map(c => c.label));

test("copie : empreinte du nom, de la durée et des notes du modèle ; réparée, gardée par une modification, retirée du monde solo", () => {
  const w = following();
  const copy = /** @type {Program} */ (E.programFor(w, "julie"));
  const tpl = /** @type {Program} */ (E.templateOf(w, "tpl_coach"));
  assert.deepEqual(copy.templateHead, headSig(repairProgram(tpl)));
  assert.equal(/** @type {any} */ (copy.templateHead).weeks, "8", "durée gardée en clair");
  assert.deepEqual(headSig(/** @type {any} */ ({ name: "X" })).weeks, "0", "sans durée : « 0 »");
  // Le coach modifie la copie : l'empreinte reste celle du modèle.
  const n = editCopy(w, p => { p.weeks = 10; }, T(MON, 11));
  assert.deepEqual(E.programFor(n, "julie")?.templateHead, copy.templateHead);
  // Réparation : seulement nom, durée et notes, en texte court ; le reste est retiré.
  assert.deepEqual(repairProgram({ ...copy, templateHead: { name: "abc", weeks: 12, notes: "  x  ", autre: "y", long: "z".repeat(40) } }).templateHead, { name: "abc", weeks: "12", notes: "x" });
  assert.equal(repairProgram({ ...copy, templateHead: { name: {}, weeks: null } }).templateHead, undefined);
  assert.equal(repairProgram({ ...copy, templateHead: "abc" }).templateHead, undefined);
  // Monde solo (K2) : le programme devient celui de l'élève, sans lien avec le modèle du coach.
  const solo = /** @type {World} */ (E.soloWorldFrom(w, "julie", T(MON, 12)));
  const mine = /** @type {any} */ (solo.programs[0]);
  assert.deepEqual([mine.templateId, mine.templateVersion, mine.templateItems, mine.templateHead], [undefined, undefined, undefined, undefined]);
});

test("propagation : durée prolongée, nom et notes de l'élève gardés tant que le modèle ne les change pas", () => {
  let w = following();
  w = editCopy(w, p => { p.weeks = 12; p.name = "Full body de Julie"; p.notes = "Pour toi : genou d'abord."; }, T(MON, 11));
  // Le modèle change un exercice : seul ce changement est proposé (ni durée, ni nom, ni notes).
  w = editTemplate(w, t => { t.sessions[0].blocks[1].items[1].sets = 4; }, T(MON, 12));
  assert.deepEqual(labels(w), ["Séance A : Pompes mains surélevées 3×8–12 · repos 1 min 30 → 4×8–12 · repos 1 min 30"]);
  w = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 13));
  let p = /** @type {Program} */ (E.programFor(w, "julie"));
  assert.deepEqual([p.weeks, p.name, p.notes, p.sessions[0].blocks[1].items[1].sets], [12, "Full body de Julie", "Pour toi : genou d'abord.", 4]);
  assert.deepEqual(p.templateHead, headSig(repairProgram(/** @type {Program} */ (E.templateOf(w, "tpl_coach")))), "empreinte à jour");
  assert.deepEqual(E.propagationPreview(w, "tpl_coach"), [], "à jour");
  // Le modèle change sa durée, son nom et ses notes, que le coach avait aussi changés pour Julie : ceux de Julie restent
  // (trois conflits, tranchés pour elle par défaut) ; « prendre » (take) donne ceux du modèle.
  w = editTemplate(w, t => { t.weeks = 10; t.name = "Full body maison, version 2"; t.notes = "Trois séances, un jour de repos entre deux."; }, T(MON, 14));
  assert.deepEqual(labels(w), []);
  const conflicts = E.propagationPreview(w, "tpl_coach")[0].conflicts;
  assert.deepEqual(conflicts.map(c => [c.key, c.mine, c.theirs]), [
    ["h:name", "« Full body de Julie »", "« Full body maison, version 2 »"],
    ["h:weeks", "12 semaines", "10 semaines"],
    ["h:notes", "« Pour toi : genou d'abord. »", "« Trois séances, un jour de repos entre deux. »"],
  ]);
  const take = { [p.id]: conflicts.map(c => c.key) };
  assert.deepEqual(E.propagationPreview(w, "tpl_coach", take).flatMap(e => e.changes.map(c => c.label)),
    ["Nom : Full body de Julie → Full body maison, version 2", "Durée : 12 semaines → 10 semaines", "Notes du programme modifiées"]);
  w = E.propagateTemplate(w, { templateId: "tpl_coach", take }, T(MON, 15));
  p = /** @type {Program} */ (E.programFor(w, "julie"));
  assert.deepEqual([p.weeks, p.name, p.notes], [10, "Full body maison, version 2", "Trois séances, un jour de repos entre deux."]);
  // Puis la durée seule : le nom et les notes (désormais ceux du modèle) ne bougent pas.
  w = editCopy(w, x => { x.weeks = 14; }, T(MON, 16));
  w = editTemplate(w, t => { t.notes = "Trois séances par semaine."; }, T(MON, 17));
  assert.deepEqual(labels(w), ["Notes du programme modifiées"]);
  w = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 18));
  assert.equal(E.programFor(w, "julie")?.weeks, 14);
  // Le modèle retire sa durée alors que celle de Julie a été prolongée : la sienne reste, sauf si le coach prend celle du modèle.
  w = editTemplate(w, t => { delete t.weeks; }, T(MON, 19));
  assert.deepEqual(labels(w), []);
  assert.deepEqual(E.propagationPreview(w, "tpl_coach")[0].conflicts.map(c => [c.key, c.mine, c.theirs]), [["h:weeks", "14 semaines", "sans durée"]]);
  w = E.propagateTemplate(w, { templateId: "tpl_coach", take: { [p.id]: ["h:weeks"] } }, T(MON, 20));
  assert.equal(E.programFor(w, "julie")?.weeks, undefined);
  // Un modèle sans durée qui en reçoit une, Julie n'y ayant plus touché : elle est proposée.
  w = editTemplate(w, t => { t.weeks = 6; }, T(MON, 21));
  assert.deepEqual(labels(w), ["Durée : non précisée → 6 semaines"]);
});

test("« Prolonger de 4 semaines » (K7), puis un changement du modèle : la fin du cycle ne bouge pas", () => {
  let w = following();
  const now = T("2026-12-22", 9);
  const card = E.queue(w, now, { all: true }).find(c => c.ref && /** @type {any} */ (c.ref).kind === "fin_programme");
  assert.ok(card, "carte de fin de programme");
  w = E.resolveCard(w, card.id, "prolonger", now);
  const before = E.programProgress(w, "julie", now);
  assert.equal(before?.weeks, 12);
  w = editTemplate(w, t => { t.sessions[1].blocks[1].items[0].sets = 4; }, now + 60_000);
  assert.deepEqual(labels(w), ["Séance B : Presse à cuisses 3×10–12 · repos 1 min 30 → 4×10–12 · repos 1 min 30"]);
  w = E.propagateTemplate(w, { templateId: "tpl_coach" }, now + 120_000);
  assert.deepEqual(E.programProgress(w, "julie", now + 120_000), before, "même durée, même fin");
});

test("copie ancienne, sans empreinte d'en-tête : sa durée reste, le nom et les notes suivent le modèle (comme avant)", () => {
  let w = following();
  const old = /** @type {any} */ ({ ...E.programFor(w, "julie"), weeks: 12, name: "Ancien nom" });
  delete old.templateHead;
  w = { ...w, programs: w.programs.map(p => (p.id === old.id ? old : p)) };
  w = editTemplate(w, t => { t.notes = "Nouvelles consignes."; }, T(MON, 12));
  const prev = E.propagationPreview(w, "tpl_coach");
  assert.deepEqual(prev[0].changes.map(c => c.label), ["Nom : Ancien nom → Full body maison", "Notes du programme modifiées"]);
  w = E.propagateTemplate(w, { templateId: "tpl_coach" }, T(MON, 13));
  const p = /** @type {Program} */ (E.programFor(w, "julie"));
  assert.deepEqual([p.weeks, p.name, p.notes], [12, "Full body maison", "Nouvelles consignes."]);
  assert.ok(p.templateHead, "l'empreinte est posée à la mise à jour");
  assert.deepEqual(diffPrograms(p, p), []);
});
