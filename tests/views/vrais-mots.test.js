// @ts-check
// Tous les écrans d'un vrai espace (un coach et ses élèves, chacun sur son téléphone, reliés) : l'app n'y parle jamais comme dans la
// démo (« démo », « fictif », « rien n'en arrive ici », « renvoie-lui le lien »…), et n'y montre ni « undefined » ni « NaN ».
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { CoachShell } from "../../src/views/coach/shell.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { rendu } from "../rendu.js";
import { COACH, DEMO_WORDS, PAGES, PEOPLE, STUDENT, TABS, closeReal, coachWorld, openReal, state, studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
before(openReal);
after(closeReal);

/** Les écrans, et ce qu'ils disent de travers. @param {World} w @param {string[]} routes @param {any} shell */
async function wrong(w, routes, shell) {
  await store.init(w);
  /** @type {string[]} */
  const out = [];
  for (const to of routes) {
    let said = "";
    try { said = rendu(() => html`<${Screen}><${MemoryNav} start=${to}>${shell}<//><//>`).text(); } catch (e) { out.push(`${to} : panne, ${/** @type {any} */ (e).message}`); continue; }
    assert.ok(said.length > 20, `${to} : écran vide`);
    for (const re of DEMO_WORDS) { const m = re.exec(said); if (m) out.push(`${to} : « …${said.slice(Math.max(0, m.index - 70), m.index + 60)}… »`); }
  }
  return out;
}

for (const phase of /** @type {const} */ (["ok", "off"])) {
  test(`vrai coach, ${phase === "ok" ? "relié" : "sans réseau"} : aucun écran ne parle comme dans la démo`, async () => {
    state(phase);
    const w = coachWorld(), shell = html`<${CoachShell} base="/pro" />`;
    const people = PEOPLE.flatMap(id => [...TABS, ...PAGES].map(t => `/eleve/${id}?tab=${t}`));
    const programs = w.programs.slice(0, 3).flatMap(p => [`/programme/${p.id}`, `/assigner/${p.id}`]);
    assert.deepEqual(await wrong(w, [...COACH, ...people, ...programs].map(r => `/pro${r}`), shell), []);
  });
  test(`vrai élève, ${phase === "ok" ? "relié" : "sans réseau"} : aucun écran ne parle comme dans la démo`, async () => {
    state(phase);
    for (const id of ["julie", "sophie", "gerard", "mehdi", "nina"]) assert.deepEqual(await wrong(studentWorld(id), STUDENT, html`<${StudentShell} base="/suivi" mode="suivi" />`), [], id);
    const rose = studentWorld("rose", coachWorld());
    assert.deepEqual(await wrong(rose, STUDENT, html`<${StudentShell} base="/suivi" mode="suivi" />`), [], "rose, premier jour");
  });
}
