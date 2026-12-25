// @ts-check
// RC1-02 à l'écran : l'éditeur ouvert sur le téléphone, le même programme enregistré sur l'ordinateur pendant ce temps. « Enregistrer » garde
// les deux ; le même réglage changé des deux côtés : « Que gardes-tu ? », avant d'écrire.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { ProgramEditor } from "../../src/views/coach/editor.js";
import { dropDraft, getDraft, putDraft, restoreOf, startOf } from "../../src/views/coach/editor-drafts.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
const NOW = Date.parse("2026-12-21T09:30:00Z");
mock.timers.enable({ apis: ["Date"], now: NOW });
/** @type {any} */ (globalThis).requestAnimationFrame = () => 0;
const WORLD = simulate({ now: NOW });
/** @param {string} id @returns {Program} */
const prog = id => /** @type {Program} */ (store.get().programs.find(p => p.id === id));
/** @param {any} p @returns {any[]} */
const items = p => p.sessions.flatMap((/** @type {any} */ s) => s.blocks.flatMap((/** @type {any} */ b) => b.items));
/** L'autre appareil du coach enregistre, la liaison l'apporte ici. @param {string} id @param {(p: any) => void} edit */
const elsewhere = (id, edit) => {
  const p = structuredClone(prog(id)); edit(p);
  assert.ok(store.update("Liaison", w => E.updateProgram(w, { program: p, base: prog(id) }, NOW + 1000), { undoable: false }));
};
const said = (/** @type {any} */ n) => `${n.props["aria-label"] || n.text}`.replace(/[\s\u00a0\u202f]+/g, " ").trim();
const tap = { preventDefault() {}, stopPropagation() {}, currentTarget: {} };
/** Les boutons pleins à l'écran. @param {ReturnType<typeof rendu>} v */
const full = v => v.nodes(n => n.type === "button" && /\bprimary\b/.test(String(n.props.class))).map(said);

/** L'éditeur de ce programme, une séance ouverte ; `plus` : une série de plus à cet exercice, comme au doigt. @param {string} id */
async function open(id) {
  await store.init(/** @type {any} */ ({ ...WORLD, ns: "test" })).catch(() => {});
  dropDraft(id);
  const v = rendu(() => html`<${Screen}><${MemoryNav} start=${`/coach/programme/${id}`}><${ProgramEditor} base="/coach" /><//><//>`);
  const button = (/** @type {RegExp} */ re) => v.nodes(n => n.type === "button" && re.test(said(n)))[0];
  const plus = async (/** @type {any} */ it) => {
    await v.act(() => button(new RegExp(`^${it.name} : `)).props.onClick(tap));
    await v.act(() => button(/^Séries : plus$/).props.onClick(tap));
    await v.act(() => button(/^Terminé$/).props.onClick(tap));
    mock.timers.tick(700); // la barre d'enregistrement ne prend pas le toucher qui vient de l'ouvrir
  };
  if (!button(/^Ajouter un exercice$/)) await v.act(() => button(/^Lun Lundi/).props.onClick(tap));
  const seen = items(prog(id)).filter(i => i.sets && i.reps && button(new RegExp(`^${i.name} : `)));
  return { v, plus, a: seen[1], b: seen[2] };
}
const at = (/** @type {string} */ id, /** @type {any} */ it) => items(prog(id)).find(i => i.id === it.id);

for (const [what, id] of /** @type {[string, string][]} */ ([["un modèle", "prg_coach_hautbas"], ["le programme d'un élève", /** @type {Program} */ (E.programFor(WORLD, "julie")).id]])) {
  test(`${what} : un autre exercice enregistré sur l'ordinateur pendant que le téléphone modifie : les deux restent`, async () => {
    const { v, plus, a, b } = await open(id);
    await plus(a);
    elsewhere(id, p => { items(p).find(i => i.id === b.id).sets = b.sets + 2; });
    await v.act(() => {});
    await v.tap("Enregistrer");
    assert.equal(at(id, a).sets, a.sets + 1);
    assert.equal(at(id, b).sets, b.sets + 2, "l'enregistrement de l'ordinateur reste");
    assert.doesNotMatch(v.text(), /Que gardes-tu/);
  });

  test(`${what} : le même réglage des deux côtés : une question, un seul bouton plein ; la réponse s'enregistre`, async () => {
    for (const mine of [true, false]) {
      const { v, plus, a } = await open(id);
      await plus(a);
      elsewhere(id, p => { items(p).find(i => i.id === a.id).sets = a.sets + 2; });
      await v.act(() => {});
      await v.tap("Enregistrer");
      assert.equal(at(id, a).sets, a.sets + 2, "rien d'écrit avant la réponse");
      assert.match(v.text(), new RegExp(`Que gardes-tu \\? .*Tu as aussi changé ça ailleurs, sur un autre appareil par exemple\\. ${a.name} · [^·]+ ${a.sets + 1} × [^ ]+ Écrit ici ${a.sets + 2} × [^ ]+ Enregistré ailleurs`));
      const radios = () => v.nodes(n => n.props.role === "radio");
      assert.deepEqual(radios().map(n => n.props["aria-checked"]), ["true", "false"], "ce qu'on vient d'écrire est choisi d'avance");
      if (!mine) await v.act(() => radios()[1].props.onClick(tap));
      const save = v.nodes(n => n.type === "button" && said(n) === "Enregistrer");
      await v.act(() => save[save.length - 1].props.onClick(tap)); // celui de la feuille
      assert.equal(at(id, a).sets, a.sets + (mine ? 1 : 2));
      assert.doesNotMatch(v.text(), /Que gardes-tu|Modifications non enregistrées/);
    }
  });
}

test("brouillon gardé puis rouvert : il sait d'où il part ; celui d'une app plus ancienne demande encore", async () => {
  const id = "prg_coach_hautbas";
  const { plus, a } = await open(id);
  await plus(a);
  const base = prog(id), draft = structuredClone(base);
  items(draft).find(i => i.id === a.id).sets = a.sets + 1;
  putDraft(id, draft, base.version, base);
  const rec = /** @type {any} */ (getDraft(id));
  elsewhere(id, p => { p.name = "Haut / bas d'hiver"; });
  assert.equal(restoreOf(rec, prog(id)).kind, "same");
  assert.equal(startOf(rec), base);
  const v = rendu(() => html`<${Screen}><${MemoryNav} start=${`/coach/programme/${id}`}><${ProgramEditor} base="/coach" /><//><//>`);
  assert.equal(v.nodes(n => n.props.value === "Haut / bas d'hiver").length, 1, "ce qui a changé ailleurs se voit dans le brouillon repris");
  assert.deepEqual(full(v), ["Enregistrer"]);
  mock.timers.tick(700);
  await v.tap("Enregistrer");
  assert.equal(prog(id).name, "Haut / bas d'hiver");
  assert.equal(at(id, a).sets, a.sets + 1);
  const { base: _, ...old } = rec;
  assert.equal(restoreOf(old, prog(id)).kind, "stale");
  assert.equal(restoreOf({ ...rec, base: "abîmé" }, prog(id)).kind, "stale");
});
