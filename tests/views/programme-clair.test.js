// @ts-check
// Le programme dit vrai, des deux côtés : ce que l'élève fait à la place d'un exercice (RC1-09), un exercice changé prend ses valeurs à lui
// (RC1-21), « Appliquer à… » ne prétend rien quand rien ne change (RC1-11).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { ProgramEditor } from "../../src/views/coach/editor.js";
import { ProgramSection } from "../../src/views/coach/client-program.js";
import { dropDraft } from "../../src/views/coach/editor-drafts.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const NOW = Date.parse("2026-12-21T09:30:00Z");
mock.timers.enable({ apis: ["Date"], now: NOW });
/** @type {any} */ (globalThis).requestAnimationFrame = () => 0;
const WORLD = simulate({ now: NOW });
const tap = { preventDefault() {}, stopPropagation() {}, currentTarget: {} };
const said = (/** @type {any} */ n) => `${n.props["aria-label"] || n.text}`.replace(/[\s\u00a0\u202f]+/g, " ").trim();
/** @param {World} w */
const open = w => store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
/** @param {any} p @returns {any[]} */
const items = p => p.sessions.flatMap((/** @type {any} */ s) => s.blocks.flatMap((/** @type {any} */ b) => b.items));

/** Une élève au genou à ménager, et un exercice de son programme que l'app remplace pour ça. */
function knee() {
  const w = E.addZone({ ...WORLD, clients: WORLD.clients.map(c => (c.id === "julie" ? { ...c, health: { ...(c.health || {}), zones: [] } } : c)) }, { clientId: "julie", zone: "genou" }, NOW);
  const p = /** @type {Program} */ (E.programFor(w, "julie")), s = p.sessions.find(x => { const u = E.usualPlan(w, "julie", x.id, NOW); return u && u.substitutions.length; });
  assert.ok(s);
  const sub = /** @type {any} */ (E.usualPlan(w, "julie", s.id, NOW)).items.find((/** @type {any} */ i) => i.sub);
  return { w, p, s, it: items(p).find(i => i.id === sub.itemId), to: sub.sub.toName };
}

test("RC1-09, fiche › Programme : sous l'exercice du coach, ce que l'élève fait en ce moment", async () => {
  const { w, s, to } = knee();
  await open(w);
  const v = rendu(() => html`<${Screen}><${MemoryNav} start="/coach/eleve/julie"><${ProgramSection} w=${store.get()} client=${E.clientOf(store.get(), "julie")} base="/coach" now=${NOW} /><//><//>`);
  await v.act(() => v.nodes(n => n.type === "button" && n.props["aria-expanded"] === "false" && said(n).includes(s.name))[0].props.onClick(tap));
  assert.ok(v.text().includes(`En ce moment : ${to} (genou)`), v.text().slice(0, 900));
});

test("RC1-09, éditeur : la même phrase sous l'exercice ; rien dans un modèle, qui n'est à personne", async () => {
  const { w, p, s, it, to } = knee();
  await open(w);
  dropDraft(p.id);
  const at = (/** @type {string} */ id) => rendu(() => html`<${Screen}><${MemoryNav} start=${`/coach/programme/${id}`}><${ProgramEditor} base="/coach" /><//><//>`);
  const v = at(p.id), row = () => v.nodes(n => n.type === "button" && said(n).startsWith(`${it.name} : `))[0];
  if (!row()) await v.act(() => v.nodes(n => n.type === "button" && said(n).includes(s.name))[0].props.onClick(tap));
  assert.ok(row().text.includes(`En ce moment : ${to} (genou)`), row().text);
  assert.doesNotMatch(at("prg_coach_hautbas").text(), /En ce moment/);
});

/** L'éditeur de ce programme, sa première séance ouverte. @param {string} id @param {World} [w] */
async function editor(id, w = WORLD) {
  await open(w);
  dropDraft(id);
  const v = rendu(() => html`<${Screen}><${MemoryNav} start=${`/coach/programme/${id}`}><${ProgramEditor} base="/coach" /><//><//>`);
  const button = (/** @type {RegExp} */ re) => v.nodes(n => n.type === "button" && re.test(said(n)));
  if (!button(/^Ajouter un exercice$/).length) await v.act(() => button(/^Lun Lundi/)[0].props.onClick(tap));
  /** Le dernier bouton de ce nom : celui de la feuille du dessus. @param {RegExp} re */
  const touch = re => v.act(() => { const all = button(re); assert.ok(all.length, `« ${re} » : ${v.text().slice(-600)}`); all[all.length - 1].props.onClick(tap); });
  return { v, button, touch };
}
const prog = (/** @type {string} */ id) => /** @type {Program} */ (store.get().programs.find(p => p.id === id));

test("RC1-21, « Changer d'exercice » : les valeurs du nouveau ; la note, la charge et les séries de l'ancien ne le suivent pas, « Annuler » les rend", async () => {
  const id = "prg_coach_hautbas", was = items(WORLD.programs.find(p => p.id === id)).find(i => i.sets && i.reps && i.exerciseId !== "mollets-debout");
  const w = { ...WORLD, programs: WORLD.programs.map(p => (p.id !== id ? p : { ...p, sessions: p.sessions.map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...b,
    items: b.items.map(i => (i.id === was.id ? { ...i, sets: 2, reps: /** @type {[number, number]} */ ([8, 10]), kg: 12, tempo: "3-1-1-0", note: "Par jambe." } : i)) })) })) })) };
  const { v, button, touch } = await editor(id, w);
  const change = async () => {
    await touch(new RegExp(`^${was.name} : `));
    await touch(/^Changer$/);
    await v.act(() => v.nodes(n => n.type === "input" && n.props["aria-label"] === "Chercher un exercice")[0].props.onInput({ currentTarget: { value: "mollets debout" } }));
    await touch(/^Mollets debout/);
    await touch(/^Terminé$/);
    mock.timers.tick(700);
    assert.match(v.text(), /Exercice changé, avec ses réglages de départ\. La note de l'ancien est retirée\./);
  };
  await change();
  await touch(/^Annuler$/);
  assert.match(said(button(new RegExp(`^${was.name} : `))[0]), /: 2 × 8–10 · 12 kg/, "l'ancien revient tel quel");
  assert.doesNotMatch(v.text(), /Modifications non enregistrées/);
  await change();
  await touch(/^Enregistrer$/);
  const now = items(prog(id)).find(i => i.id === was.id);
  assert.deepEqual([now.name, now.sets, now.reps, now.kg, now.tempo, now.note], ["Mollets debout", 3, [8, 12], undefined, undefined, undefined]);
});

/** Un modèle suivi par deux personnes ; le coach a réglé le même exercice à sa façon pour chacune. */
function followed() {
  const id = "prg-essai", at = NOW - 86_400_000, { origin: _o, version: _v, ...model } = /** @type {any} */ (E.templateOf(WORLD, "prg_coach_hautbas"));
  let w = E.assignProgram(E.updateProgram(WORLD, { program: { ...model, id, name: "Essai" } }, at), { templateId: id, clientIds: ["julie", "hugo"] }, at);
  const it = items(E.templateOf(w, id)).find(i => i.sets && i.reps);
  for (const who of ["julie", "hugo"]) {
    const p = structuredClone(/** @type {Program} */ (E.programFor(w, who)));
    items(p).find(i => i.id === it.id || i.exerciseId === it.exerciseId).sets = it.sets + 2;
    w = E.updateProgram(w, { program: p }, at + 1000);
  }
  return { id, w, it };
}

test("RC1-11, « Appliquer à… » : rien ne change quand tout est gardé, et c'est ce qui est dit ; une version du modèle prise compte pour une", async () => {
  for (const [take, button, done] of /** @type {[number, RegExp, RegExp][]} */ ([
    [0, /^Garder leurs réglages$/, /Rien n'a changé : tu as gardé leurs réglages\./],
    [1, /^Appliquer à 1 élève$/, /Appliqué au programme de (Julie|Hugo)|Appliqué au programme d'Hugo/],
  ])) {
    const { id, w, it } = followed();
    const { v, touch } = await editor(id, w);
    await touch(new RegExp(`^${it.name} : `));
    await touch(/^Séries : plus$/);
    await touch(/^Terminé$/);
    mock.timers.tick(700);
    const mine = () => ["julie", "hugo"].map(who => items(E.programFor(store.get(), who)).find(i => i.exerciseId === it.exerciseId).sets);
    await touch(/^Enregistrer$/);
    assert.match(v.text(), /Le modèle change un réglage que tu avais choisi pour chaque élève : le tien reste, sauf si tu choisis le modèle\./);
    assert.doesNotMatch(v.text(), /Aucun changement|Seuls ces changements/);
    const theirs = v.nodes(n => n.props.role === "radio").filter((_, i) => i % 2);
    assert.equal(theirs.length, 2, "un choix par personne");
    if (take) await v.act(() => theirs[0].props.onClick(tap));
    await touch(button);
    assert.match(v.text(), done);
    assert.doesNotMatch(v.text(), /Appliqué à 2 élèves/);
    assert.deepEqual(mine().sort(), take ? [it.sets + 1, it.sets + 2] : [it.sets + 2, it.sets + 2]);
    // La question ne revient pas : leurs copies ont vu cette version.
    assert.equal(E.propagationPreview(store.get(), id, undefined, NOW).length, 0);
  }
});
