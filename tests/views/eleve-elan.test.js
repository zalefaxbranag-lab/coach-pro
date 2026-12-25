// @ts-check
// L'élan de l'élève à l'écran : sa semaine sur « Aujourd'hui », sa page, la fin de séance. Rien avant la première séance, jamais de fête à côté
// d'une douleur ou d'un signe, rien qui dise ce qui manque à son corps ; son niveau et ses points ne regardent personne d'autre, son coach compris.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav, useNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @type {Map<string, string>} */
const mem = new Map();
/** @type {any} */ (globalThis).localStorage = { getItem: (/** @type {string} */ k) => mem.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { mem.set(k, v); }, removeItem: (/** @type {string} */ k) => { mem.delete(k); } };
const { WeekCard, ElanPage } = await import("../../src/views/student/elan.js");
const { Congrats } = await import("../../src/views/student/session-end.js");
const { ClientView } = await import("../../src/views/coach/client.js");

const NOW = Date.now(), demo = simulate({ now: NOW });
const sp = (/** @type {string} */ s) => s.replace(/[\u00a0\u202f]/g, " ");
const who = (/** @type {World} */ w, id = "julie") => /** @type {any} */ (w.clients.find(c => c.id === id));
/** @param {any} vnode @param {World} w @param {string} [start] */
async function show(vnode, w, start = "/eleve") {
  await store.init({ ...w, ns: "test" }).catch(() => {});
  let at = "";
  const Spy = () => { at = useNav().path; return null; };
  const v = rendu(() => html`<${Screen}><${MemoryNav} start=${start}><${Spy} />${vnode}<//><//>`);
  return { ...v, said: () => sp(v.text()), at: () => at };
}
const today = E.todayOf(who(demo), NOW), week = /** @type {any} */ (E.agendaFor(demo, "julie", NOW)).week;
const card = (/** @type {World} */ w) => html`<${WeekCard} base="/eleve" me=${who(w)} w=${w} now=${NOW} week=${week} today=${today} />`;

test("sa semaine sur « Aujourd'hui » : ce qui est fait, son niveau, et sa page d'un toucher ; rien avant la première séance", async () => {
  const v = await show(card(demo), demo), g = /** @type {any} */ (E.gameOf(demo, "julie", NOW));
  assert.match(v.said(), new RegExp(`Ma semaine : \\d sur \\d\\. .*Niveau ${g.level.n}, ${g.level.name}`));
  await v.act(() => v.nodes(n => typeof n.props.onClick === "function")[0].props.onClick());
  assert.equal(v.at(), "/eleve/progres/elan");
  const none = /** @type {World} */ ({ ...demo, days: { ...demo.days, julie: {} } });
  assert.equal((await show(card(none), none)).said(), "");
});

test("« Mon élan » : le niveau, les semaines d'affilée, les paliers ; jamais ce qui manque, jamais les autres", async () => {
  const said = (await show(html`<${ElanPage} me=${who(demo)} w=${demo} now=${NOW} />`, demo, "/eleve/progres/elan")).said();
  assert.match(said, /niveau/);
  assert.match(said, /semaines? d'affilée/);
  assert.match(said, /Les prochains/);
  assert.doesNotMatch(said, /Presque rien|classement|que les autres|en retard|perdu|raté|undefined|NaN|null/i);
});

/** Une séance finie aujourd'hui, avec un mot. @param {string} note */
function finished(note) {
  const id = "log-fin", at = NOW - 60000, day = /** @type {any} */ (demo.days.julie)[today] || { date: today };
  const log = { id, sessionId: "", name: "Séance libre", status: "faite", startedAt: at - 3000000, endedAt: at, rpe: 7, note, sets: [{ itemId: "i1", set: 1, exerciseId: "squat", kg: 60, reps: 8, at, pr: true }] };
  const w = /** @type {World} */ ({ ...demo, days: { ...demo.days, julie: { ...demo.days.julie, [today]: { ...day, sessions: [...(day.sessions || []), log] } } } });
  return { w, id };
}
const end = (/** @type {{ w: World, id: string }} */ x) => html`<${Congrats} base="/eleve" mode="demo" me=${who(x.w)} w=${x.w} logId=${x.id} date=${today} />`;

test("fin de séance : ses points et ses records ; un signe dans son mot, et rien ne se fête", async () => {
  const ok = finished("Bonne séance"), v = await show(end(ok), ok.w);
  assert.match(v.said(), /\+ ?\d+ .*points Séance faite ?\+50/);
  const care = finished("j'ai eu une grosse douleur dans la poitrine en finissant"), c = await show(end(care), care.w);
  assert.match(c.said(), /Séance enregistrée/);
  assert.doesNotMatch(c.said(), /points|Record|Niveau|Bien joué|Bravo/i);
  assert.equal(c.nodes(n => /burst|gm-/.test(String(n.props.class || ""))).length, 0);
});

test("son niveau et ses points restent à l'élève : la fiche de son coach n'en dit rien", async () => {
  for (const tab of ["semaine", "tendances", "programme", "dossier"]) {
    const said = (await show(html`<${ClientView} base="/coach" />`, demo, `/coach/eleve/julie?tab=${tab}`)).said();
    assert.ok(said.length > 100, tab);
    assert.doesNotMatch(said, /Niveau \d|\d points\b|Pleine forme/, tab);
  }
});
