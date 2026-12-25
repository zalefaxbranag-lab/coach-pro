// @ts-check
// Chaque bouton de chaque écran d'un vrai espace, touché une fois : ce qui s'ouvre (feuilles, menus, confirmations) ne parle pas non plus
// comme dans la démo, et ne casse pas. Vu en vrai : « En démo, il n'est pas vérifié » dans la feuille « Mon profil » d'un vrai coach.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { CoachShell } from "../../src/views/coach/shell.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { rendu } from "../rendu.js";
import { COACH, DEMO_WORDS, STUDENT, TABS, closeReal, coachWorld, openReal, state, studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const g = /** @type {any} */ (globalThis);
before(async () => { await openReal(); g.requestAnimationFrame = () => 0; g.innerHeight = 844; g.innerWidth = 390; });
after(() => { closeReal(); delete g.requestAnimationFrame; delete g.innerHeight; delete g.innerWidth; });

/** Ce que ce rendu sans navigateur ne sait pas faire (thème, mesures, partage) : ce n'est pas une panne de l'app. */
const NO_BROWSER = /\b(document|window|location|navigator|getComputedStyle)\b/;
const isButton = (/** @type {any} */ n) => (n.type === "button" || n.props.role === "button") && typeof n.props.onClick === "function" && !n.props.disabled;

/** @param {World} w @param {string[]} routes @param {any} shell */
async function touched(w, routes, shell) {
  await store.init(w);
  /** @type {string[]} */
  const out = [];
  let n = 0;
  const fresh = (/** @type {string} */ to) => rendu(() => html`<${Screen}><${MemoryNav} start=${to}>${shell}<//><//>`);
  for (const to of routes) {
    const first = fresh(to), before = first.text(), count = first.nodes(isButton).length;
    for (let i = 0; i < count; i++) {
      const was = store.get(), v = fresh(to), b = v.nodes(isButton)[i];
      if (!b) continue;
      const name = `${b.props["aria-label"] || b.text || "?"}`.replace(/\s+/g, " ").trim().slice(0, 50), none = { closest: () => null, getBoundingClientRect: () => ({}) };
      try { await v.act(() => { void b.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: none, target: none }); }); n++; }
      catch (e) { const said = String(/** @type {any} */ (e).message); if (!NO_BROWSER.test(said)) out.push(`${to} › ${name} : panne, ${said}`); }
      const said = v.text();
      if (said !== before) for (const re of DEMO_WORDS) { const m = re.exec(said); if (m && !before.includes(m[0])) out.push(`${to} › ${name} : « …${said.slice(Math.max(0, m.index - 70), m.index + 60)}… »`); }
      if (store.get() !== was) await store.init(w);
    }
  }
  assert.ok(n > 100, `${n} boutons touchés seulement`);
  return out;
}

test("un vrai coach touche à tout : rien ne parle de démo, rien ne casse", async () => {
  state("ok");
  const w = coachWorld(), people = ["julie", "nadia", "rose", "chloe"].flatMap(id => TABS.map(t => `/eleve/${id}?tab=${t}`));
  assert.deepEqual(await touched(w, [...COACH, ...people, `/programme/${w.programs[0].id}`].map(r => `/pro${r}`), html`<${CoachShell} base="/pro" />`), []);
});
test("un vrai élève touche à tout, avec ou sans réseau : rien ne parle de démo, rien ne casse", async () => {
  state("ok");
  assert.deepEqual(await touched(studentWorld("julie"), STUDENT, html`<${StudentShell} base="/suivi" mode="suivi" />`), []);
  state("off");
  assert.deepEqual(await touched(studentWorld("rose", coachWorld()), STUDENT, html`<${StudentShell} base="/suivi" mode="suivi" />`), []);
});
