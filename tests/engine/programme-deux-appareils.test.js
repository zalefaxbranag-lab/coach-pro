// @ts-check
// RC1-02 : le même programme ouvert sur deux appareils du coach. Le deuxième « Enregistrer » effaçait le premier sans un mot. Chacun part d'une
// version (`base`) : ce que l'un et l'autre ont changé depuis est gardé ; la même chose des deux côtés, on demande.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { findItem, newItem, repairProgram } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const T = (/** @type {number} */ h, m = 0) => tsAt("2026-11-02", h, m, "Europe/Paris");
const S = "tpl-fullbody-debutant";

/** Julie suit une copie du programme « Full body maison » du coach. @returns {World} */
function start() {
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: T(8), coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.updateProgram(w, { program: repairProgram({ ...getTemplate(S), id: "tpl_coach", name: "Full body maison", weeks: 8, version: 1 }) }, T(8, 5));
  w = E.addClient(w, { firstName: "Julie", level: "complet", timezone: "Europe/Paris", id: "julie", sex: "F", templateId: "tpl_coach" }, T(8, 10));
  return E.acceptInvite(w, { code: /** @type {any} */ (/** @type {any} */ (E.clientOf(w, "julie")).invite).code }, T(8, 15));
}
/** @param {World} w @param {string} id @returns {Program} */
const prog = (w, id) => /** @type {Program} */ (w.programs.find(p => p.id === id));
/** Le programme modifié par `edit`, sans toucher à l'original. @param {Program} p @param {(p: any) => void} edit @returns {Program} */
const edited = (p, edit) => { const x = structuredClone(p); edit(x); return x; };
/** Les exercices d'un programme, à plat. @param {any} p @returns {any[]} */
const items = p => p.sessions.flatMap((/** @type {any} */ s) => s.blocks.flatMap((/** @type {any} */ b) => b.items));
/** @param {any} p @param {string} id */
const at = (p, id) => /** @type {any} */ (findItem(p, id)).item;
/** Deux exercices comptés en répétitions. @param {Program} p */
const two = p => items(p).filter(i => i.sets && i.reps).slice(0, 2).map(i => i.id);

/** Le même départ, deux exercices de Julie avec une charge. @returns {World} */
function loaded() {
  const w = start(), p = /** @type {Program} */ (E.programFor(w, "julie")), ex = items(p).filter(i => ["squat-goblet", "presse-cuisses"].includes(i.exerciseId));
  assert.equal(ex.length, 2);
  return E.updateProgram(w, { program: edited(p, x => { for (const e of ex) at(x, e.id).kg = 20; }), base: p }, T(8, 30));
}

for (const [what, idOf] of /** @type {[string, (w: World) => string][]} */ ([
  ["le programme d'un élève", w => /** @type {Program} */ (E.programFor(w, "julie")).id], ["un modèle", () => "tpl_coach"]])) {
  test(`${what} : deux exercices différents changés sur deux appareils, tout est gardé`, () => {
    const w0 = start(), id = idOf(w0), base = prog(w0, id), [a, b] = two(base);
    const w1 = E.updateProgram(w0, { program: edited(base, p => { at(p, b).sets = 5; p.name = "Full body d'hiver"; }), base }, T(9)); // l'ordinateur
    const mine = edited(base, p => { at(p, a).sets = 6; at(p, a).note = "Genou dans l'axe."; });
    assert.deepEqual(E.joinToSave(mine, base, prog(w1, id), [], T(9, 1)).conflicts, [], "rien à demander");
    const p = prog(E.updateProgram(w1, { program: mine, base }, T(9, 1)), id); // le téléphone, parti de la même version
    assert.equal(at(p, b).sets, 5, "ce que l'ordinateur avait enregistré reste");
    assert.equal(p.name, "Full body d'hiver");
    assert.equal(at(p, a).sets, 6);
    assert.equal(at(p, a).note, "Genou dans l'axe.");
    assert.equal(p.version, prog(w1, id).version + 1);
    assert.equal(p.templateId, base.templateId, "la copie reste liée à son modèle, avec ses empreintes");
    assert.deepEqual(p.templateItems, base.templateItems);
  });

  test(`${what} : le même réglage changé des deux côtés, une question ; sans réponse, ce qu'on vient d'enregistrer`, () => {
    const w0 = start(), id = idOf(w0), base = prog(w0, id), [a] = two(base);
    const w1 = E.updateProgram(w0, { program: edited(base, p => { at(p, a).sets = 4; at(p, a).restSec = 45; }), base }, T(9));
    const mine = edited(base, p => { at(p, a).sets = 5; });
    const { conflicts } = E.joinToSave(mine, base, prog(w1, id), [], T(9, 1));
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].what, at(base, a).name);
    assert.match(conflicts[0].mine, /^5 × /);
    assert.match(conflicts[0].theirs, /^4 × /);
    const here = at(prog(E.updateProgram(w1, { program: mine, base }, T(9, 1)), id), a);
    assert.deepEqual([here.sets, here.restSec], [5, 45], "le repos, changé d'un seul côté, reste");
    const there = at(prog(E.updateProgram(w1, { program: mine, base, take: [conflicts[0].key] }, T(9, 1)), id), a);
    assert.deepEqual([there.sets, there.restSec], [4, 45]);
    // Pareil des deux côtés : rien à demander.
    assert.deepEqual(E.joinToSave(edited(base, p => { at(p, a).sets = 4; }), base, prog(w1, id), [], T(9, 1)).conflicts, []);
  });

  test(`${what} : séance ou exercice retiré ici et changé ailleurs (ou l'inverse), on demande ; ajouté des deux côtés, tout reste`, () => {
    const w0 = start(), id = idOf(w0), base = prog(w0, id), s2 = base.sessions[1], b = items({ sessions: [s2] }).find(i => i.sets && i.reps).id;
    // Ailleurs : un exercice de la séance B change ; ici : la séance B est retirée.
    const w1 = E.updateProgram(w0, { program: edited(base, p => { at(p, b).sets = 5; }), base }, T(9));
    const cut = edited(base, p => { p.sessions = p.sessions.filter((/** @type {any} */ s) => s.id !== s2.id); });
    const q = E.joinToSave(cut, base, prog(w1, id), [], T(9, 1)).conflicts;
    assert.equal(q.length, 1);
    assert.equal(q[0].what, s2.name);
    assert.equal(q[0].mine, "", "retirée ici");
    assert.match(q[0].theirs, /exercices/);
    assert.equal(prog(E.updateProgram(w1, { program: cut, base }, T(9, 1)), id).sessions.some(s => s.id === s2.id), false);
    const back = prog(E.updateProgram(w1, { program: cut, base, take: [q[0].key] }, T(9, 1)), id);
    assert.deepEqual(back.sessions.map(s => s.id), base.sessions.map(s => s.id), "gardée, à sa place");
    assert.equal(at(back, b).sets, 5);
    // L'inverse : retiré ailleurs, changé ici.
    const w2 = E.updateProgram(w0, { program: edited(base, p => { for (const s of p.sessions) for (const k of s.blocks) k.items = k.items.filter((/** @type {any} */ i) => i.id !== b); }), base }, T(9));
    const mine = edited(base, p => { at(p, b).sets = 6; });
    const r = E.joinToSave(mine, base, prog(w2, id), [], T(9, 1)).conflicts;
    assert.equal(r.length, 1);
    assert.equal(r[0].theirs, "", "retiré ailleurs");
    assert.equal(at(prog(E.updateProgram(w2, { program: mine, base }, T(9, 1)), id), b).sets, 6);
    assert.equal(findItem(prog(E.updateProgram(w2, { program: mine, base, take: [r[0].key] }, T(9, 1)), id), b), null);
    // Un exercice ajouté sur chaque appareil : les deux.
    const add = (/** @type {string} */ x) => edited(base, p => { p.sessions[0].blocks.at(-1).items.push(newItem("planche", { id: x, sets: 2 })); });
    const w3 = E.updateProgram(w0, { program: add("it_ordi"), base }, T(9));
    const both = prog(E.updateProgram(w3, { program: add("it_tel"), base }, T(9, 1)), id);
    assert.ok(findItem(both, "it_ordi") && findItem(both, "it_tel"));
  });

  test(`${what} : les jours de séance suivent la même règle`, () => {
    const w0 = start(), id = idOf(w0), base = prog(w0, id), [a] = two(base);
    const w1 = E.updateProgram(w0, { program: edited(base, p => { p.schedule = { mode: "fixe", days: [1, 2, 6] }; }), base }, T(9));
    const mine = edited(base, p => { at(p, a).sets = 6; });
    assert.deepEqual(prog(E.updateProgram(w1, { program: mine, base }, T(9, 1)), id).schedule, { mode: "fixe", days: [1, 2, 6] }, "changés ailleurs seulement");
    const both = edited(mine, p => { p.schedule = { mode: "fixe", days: [2, 4] }; });
    const q = E.joinToSave(both, base, prog(w1, id), [], T(9, 1)).conflicts;
    assert.deepEqual(q.map(c => [c.what, c.mine, c.theirs]), [["Jours de séance", "2 séances · mar, jeu", "3 séances · lun, mar, sam"]]);
    assert.deepEqual(prog(E.updateProgram(w1, { program: both, base }, T(9, 1)), id).schedule, { mode: "fixe", days: [2, 4] });
    assert.deepEqual(prog(E.updateProgram(w1, { program: both, base, take: [q[0].key] }, T(9, 1)), id).schedule, { mode: "fixe", days: [1, 2, 6] });
  });
}

test("charges montrées dans l'éditeur : une charge pas touchée ici suit l'autre appareil ; touchée des deux côtés, on demande", () => {
  const w0 = loaded(), id = /** @type {Program} */ (E.programFor(w0, "julie")).id, base = prog(w0, id);
  const [a, b] = items(base).filter(i => i.kg > 0).map(i => i.id);
  const draft = E.showLoads(w0, "julie", base, base, T(9)); // ce que l'éditeur du téléphone montre
  const w1 = E.updateProgram(w0, { program: edited(E.showLoads(w0, "julie", base, base, T(9)), p => { at(p, a).kg = 31; }), base }, T(9, 5));
  assert.equal(at(prog(w1, id), a).kg, 31);
  const mine = edited(draft, p => { at(p, b).kg = 17; });
  assert.deepEqual(E.joinToSave(mine, base, prog(w1, id), [], T(9, 6)).conflicts, []);
  const p = prog(E.updateProgram(w1, { program: mine, base }, T(9, 6)), id);
  assert.deepEqual([at(p, a).kg, at(p, b).kg], [31, 17]);
  assert.equal(at(p, b).kgAt, T(9, 6), "choisie par le coach, comme d'habitude");
  const q = E.joinToSave(edited(draft, x => { at(x, a).kg = 28; }), base, prog(w1, id), [], T(9, 6)).conflicts;
  assert.deepEqual(q.map(c => [c.mine, c.theirs]), [["28 kg", "31 kg"]]);
});

test("un brouillon ouvert se met à jour tout seul ; ce qui est en train d'être changé reste ; un vrai choix attend l'enregistrement", () => {
  const w0 = loaded(), id = /** @type {Program} */ (E.programFor(w0, "julie")).id, base = prog(w0, id), [a, b] = two(base);
  const heavy = items(base).find(i => i.kg > 0).id;
  const draft = edited(E.showLoads(w0, "julie", base, base, T(9)), p => { at(p, a).sets = 6; at(p, heavy).kg = 19; });
  const w1 = E.updateProgram(w0, { program: edited(base, p => { at(p, b).sets = 5; }), base }, T(9, 5));
  const next = /** @type {any} */ (E.joinDraft(draft, base, prog(w1, id), T(9, 6)));
  assert.deepEqual([at(next, a).sets, at(next, b).sets, at(next, heavy).kg], [6, 5, 19]);
  // Enregistré ensuite, depuis la nouvelle version de départ : rien ne se perd, la charge écrite compte toujours comme un choix.
  const p = prog(E.updateProgram(w1, { program: E.showLoads(w1, "julie", next, prog(w1, id), T(9, 7)), base: prog(w1, id) }, T(9, 7)), id);
  assert.deepEqual([at(p, a).sets, at(p, b).sets, at(p, heavy).kg, at(p, heavy).kgAt], [6, 5, 19, T(9, 7)]);
  // Rien de neuf ailleurs : le même brouillon. La même chose changée des deux côtés : null, la question vient à l'enregistrement.
  assert.equal(E.joinDraft(draft, base, { ...base, version: 9 }, T(9, 6)), draft);
  assert.equal(E.joinDraft(edited(draft, x => { at(x, b).sets = 4; }), base, prog(w1, id), T(9, 6)), null);
});

test("tout est déjà enregistré ailleurs : rien n'est réécrit, aucun message de plus ; sans version de départ, comme avant", () => {
  const w0 = start(), id = /** @type {Program} */ (E.programFor(w0, "julie")).id, base = prog(w0, id), [a, b] = two(base);
  const w1 = E.updateProgram(w0, { program: edited(base, p => { at(p, a).sets = 6; }), base }, T(9));
  assert.equal(E.updateProgram(w1, { program: edited(base, p => { at(p, a).sets = 6; }), base }, T(9, 1)), w1);
  assert.equal(E.updateProgram(w1, { program: base, base }, T(9, 1)), w1, "rien changé ici");
  const old = prog(E.updateProgram(w1, { program: edited(base, p => { at(p, b).sets = 5; }) }, T(9, 1)), id); // une app plus ancienne, un import
  assert.deepEqual([at(old, a).sets, at(old, b).sets], [at(base, a).sets, 5]);
});
