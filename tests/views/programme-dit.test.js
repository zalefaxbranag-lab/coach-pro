// @ts-check
// RC1-10, côté élève : « Ton programme a changé » dit d'abord le programme donné, puis ce que le coach a ajusté, en mots simples ; dans le fil,
// « Voir ce qui change » ouvre la même feuille.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { ChangesSheet, changesLine, changesOf, changesTitle } from "../../src/views/student/today-parts.js";
import { ThreadView } from "../../src/views/student/thread.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const NOW = Date.parse("2026-12-21T09:30:00Z"), MIN = 60000, DAY = 864e5;
mock.timers.enable({ apis: ["Date"], now: NOW });
/** @type {any} */ (globalThis).requestAnimationFrame = () => 0;
const WORLD = simulate({ now: NOW });
const tap = { preventDefault() {}, stopPropagation() {}, currentTarget: {} };
const plain = (/** @type {string} */ s) => s.replace(/[\s\u00a0\u202f]+/g, " ");
/** @param {World} w */
const me = w => /** @type {import("../../src/lib/types.js").Client} */ (E.clientOf(w, "julie"));
/** Le coach change la copie de Julie. @param {World} w @param {(items: any[], p: any) => void} fn @param {number} now */
function save(w, fn, now) { const p = structuredClone(/** @type {any} */ (E.programFor(w, "julie"))); fn(p.sessions.flatMap((/** @type {any} */ s) => s.blocks.flatMap((/** @type {any} */ b) => b.items)), p); return E.updateProgram(w, { program: p }, now); }
/** @param {World} w @param {number} now */
const sheet = (w, now) => rendu(() => html`<${Screen}><${MemoryNav} start="/eleve"><${ChangesSheet} me=${me(w)} w=${w} now=${now} list=${changesOf(w, me(w), now)} onClose=${() => {}} /><//><//>`);

test("un programme donné se dit en premier, puis ce qui est ajusté ; l'ancien planning ne se mélange plus", () => {
  // Une séance du programme d'avant, retirée la veille : ne parle plus de rien une fois le nouveau donné.
  const old = /** @type {any} */ ({ id: "dec_old", clientId: "julie", at: NOW - DAY, family: "agenda", kind: "seance_retiree", title: "Séance B retirée", why: "Séance B retirée.", rule: "", status: "appliquee", data: { date: "2026-12-20", name: "Séance B", sessionId: "s2", toDate: null }, engine: "e1" });
  const w0 = { ...WORLD, decisions: [...WORLD.decisions.filter(d => d.clientId !== "julie"), old] };
  assert.match(plain(sheet(w0, NOW).text()), /Séance B/);
  let w = E.assignProgram(w0, { templateId: "tpl-haut-bas", clientIds: ["julie"] }, NOW + MIN);
  const gave = changesOf(w, me(w), NOW + 2 * MIN);
  assert.deepEqual([changesTitle(gave), changesLine(gave, "2026-12-21", me(w))], ["Nouveau programme de Léa", "Haut / Bas"]);
  assert.doesNotMatch(plain(sheet(w, NOW + 2 * MIN).text()), /Séance B retirée/);
  // Le lendemain, trois enregistrements : une ligne « ajusté », avant tout le reste, et redevenue une nouvelle à chaque fois.
  const t = NOW + DAY;
  w = save(w, items => { items.find(i => i.sets > 1).sets = 6; }, t);
  const told = (/** @type {number} */ now) => changesOf(w, me(w), now).filter(r => /** @type {string} */ (r.decision.kind) === "programme_ajuste");
  const one = told(t);
  assert.equal(changesTitle(one), "Ton programme a changé");
  w = save(w, (items, p) => { items.filter(i => i.sets > 1)[1].sets = 5; p.sessions[0].name = "Lundi fort"; }, t + 5 * MIN);
  const two = told(t + 5 * MIN);
  assert.deepEqual([one.length, two.length], [1, 1]);
  assert.notEqual(two[0].decision.id, one[0].decision.id, "à relire");
  assert.equal(changesLine(two, "2026-12-22", me(w)), "3 changements à voir");
  const text = plain(sheet(w, t + 5 * MIN).text());
  assert.ok(text.indexOf("Nouveau programme de Léa") >= 0 && text.indexOf("Nouveau programme de Léa") < text.indexOf("Léa a ajusté ton programme"), text);
  assert.match(text, /6 séries au lieu de \d/);
  assert.match(text, /s'appelle maintenant Lundi fort/);
  assert.doesNotMatch(text, /[×]|repos \d/);
});

test("en pleine séance, la feuille dit que la séance commencée ne change pas ; jamais avant de la commencer, ni une fois finie", () => {
  const w0 = E.startSession(WORLD, { clientId: "julie" }, NOW), sid = (w0.days.julie["2026-12-21"].sessions || [])[0].sessionId, KEPT = /La séance que tu as commencée ne change pas\./;
  const less = (/** @type {World} */ w) => { const p = structuredClone(/** @type {any} */ (E.programFor(w, "julie"))); p.sessions.find((/** @type {any} */ s) => s.id === sid).blocks.at(-1).items.pop(); return E.updateProgram(w, { program: p }, NOW + MIN); };
  const here = less(w0), text = plain(sheet(here, NOW + 2 * MIN).text());
  assert.match(text, /En moins : /);
  assert.match(text, KEPT);
  assert.equal(E.todayFor(here, "julie", NOW + 2 * MIN)?.items.length, E.todayFor(w0, "julie", NOW + MIN)?.items.length, "et c'est vrai : rien n'a disparu");
  assert.doesNotMatch(plain(sheet(less(WORLD), NOW + 2 * MIN).text()), KEPT, "pas de séance commencée");
  const set = E.logSet(here, { clientId: "julie", itemId: E.todayFor(here, "julie", NOW + 5 * MIN)?.items[0].itemId || "", reps: 8 }, NOW + 5 * MIN), done = E.finishSession(set, { clientId: "julie", rpe: 6 }, NOW + 40 * MIN);
  assert.equal(done.days.julie["2026-12-21"].sessions?.[0].status, "faite");
  assert.doesNotMatch(plain(sheet(done, NOW + 41 * MIN).text()), KEPT, "séance finie");
});

test("le tout premier programme n'est pas « un changement »", () => {
  const w = E.assignProgram(E.addClient(WORLD, { firstName: "Sam", id: "sam" }, NOW), { templateId: "tpl-haut-bas", clientIds: ["sam"] }, NOW + MIN);
  assert.deepEqual(changesOf(w, /** @type {any} */ (E.clientOf(w, "sam")), NOW + 2 * MIN), []);
});

test("dans le fil : « Léa a ajusté ton programme. », puis « Voir ce qui change » ; rien à ouvrir sous un programme donné", async () => {
  let w = E.assignProgram(WORLD, { templateId: "tpl-haut-bas", clientIds: ["julie"] }, NOW - DAY);
  w = save(w, items => { items.find(i => i.sets > 1).sets = 6; }, NOW - 2 * MIN);
  w = save(w, items => { items.filter(i => i.sets > 1)[1].sets = 5; }, NOW - MIN);
  await store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: "julie" } })).catch(() => {});
  const v = rendu(() => html`<${Screen}><${MemoryNav} start="/eleve/fil"><${ThreadView} base="/eleve" /><//><//>`);
  const text = plain(v.text());
  assert.equal(text.split("Léa a ajusté ton programme.").length - 1, 1, "une ligne pour les deux enregistrements");
  const links = v.nodes(n => n.type === "button" && plain(n.text) === "Voir ce qui change");
  assert.equal(links.length, 1);
  await v.act(() => links[0].props.onClick(tap));
  const open = plain(v.text());
  assert.match(open, /Ce qui a changé/);
  assert.match(open, /6 séries au lieu de \d.*5 séries au lieu de \d/);
});
