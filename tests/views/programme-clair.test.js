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
