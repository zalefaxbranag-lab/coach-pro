// @ts-check
// L'élan de l'élève à l'écran : sa semaine sur « Aujourd'hui », sa page, la fin de séance. Dès le premier jour, jamais de fête à côté
// d'une douleur ou d'un signe, rien qui dise ce qui manque à son corps ; son niveau et ses points ne regardent personne d'autre, son coach compris.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { tsAt } from "../../src/lib/dates.js";
import { MemoryNav, useNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @type {Map<string, string>} */
const mem = new Map();
/** @type {any} */ (globalThis).localStorage = { getItem: (/** @type {string} */ k) => mem.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { mem.set(k, v); }, removeItem: (/** @type {string} */ k) => { mem.delete(k); } };
const { WeekCard, ElanPage, weekTitle } = await import("../../src/views/student/elan.js");
const { Congrats } = await import("../../src/views/student/session-end.js");
const { CycleView } = await import("../../src/views/student/cycle.js");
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
/** Le premier jour : ni séance, ni bilan. */
const blank = () => /** @type {World} */ ({ ...demo, days: { ...demo.days, julie: {} }, checkins: (demo.checkins || []).filter(c => c.clientId !== "julie") });
const today = E.todayOf(who(demo), NOW), week = /** @type {any} */ (E.agendaFor(demo, "julie", NOW)).week;
const card = (/** @type {World} */ w) => html`<${WeekCard} base="/eleve" me=${who(w)} w=${w} now=${NOW} week=${week} today=${today} />`;

test("sa semaine sur « Aujourd'hui » : ce qui est fait, son niveau, et sa page d'un toucher ; dès le premier jour, ce qu'il y a à faire", async () => {
  const v = await show(card(demo), demo), g = /** @type {any} */ (E.gameOf(demo, "julie", NOW));
  assert.match(v.said(), new RegExp(`Ma semaine : \\d sur \\d\\. .*Niveau ${g.level.n}, ${g.level.name}`));
  await v.act(() => v.nodes(n => typeof n.props.onClick === "function")[0].props.onClick());
  assert.equal(v.at(), "/eleve/progres/elan");
  const none = blank();
  const first = (await show(card(none), none)).said(), goal = E.weekGoal(none, "julie", NOW);
  if (goal.of > 0) assert.match(first, /Ma semaine : 0 sur \d\. Niveau 1, Premiers pas/); else assert.equal(first, "", "plus rien de prévu cette semaine : rien à montrer");
  assert.doesNotMatch(first, /affilée|perdu|raté/);
});

test("arrivée un jour de repos, samedi compris : la première séance se fait dès aujourd'hui, la semaine le dit, jamais « On repart lundi »", async () => {
  const T0 = tsAt("2026-12-21", 9, 30, "Europe/Paris"), monday = simulate({ seed: 7, now: T0 });
  for (const templateId of ["tpl-fullbody-debutant", "tpl-haut-bas"]) for (let i = 0; i < 7; i++) {
    const day = `2026-12-${21 + i}`, at = tsAt(day, 10, 0, "Europe/Paris");
    let w = E.addClient(monday, { firstName: "Nadia", level: "essentiel", timezone: "Europe/Paris", id: "nadia", templateId, goal: "remise_en_forme" }, T0);
    w = E.acceptInvite(w, { code: /** @type {any} */ (who(w, "nadia")).invite.code }, at);
    const ag = /** @type {any} */ (E.agendaFor(w, "nadia", at)), goal = E.weekGoal(w, "nadia", at), can = !!(ag.today.first && ag.next) || ag.today.kind === "seance";
    assert.ok((goal.ahead || 0) <= goal.of - goal.done, `${templateId} ${day}`);
    if (!can) continue;
    assert.ok((goal.ahead || 0) >= 1, `${templateId} ${day} : ${JSON.stringify(goal)}`);
    assert.match(sp(weekTitle(goal)), /^Encore \d séances?$/, `${templateId} ${day}`);
    const v = await show(html`<${WeekCard} base="/eleve" me=${who(w, "nadia")} w=${w} now=${at} week=${ag.week} today=${day} offer=${!!(ag.today.first && ag.next)} />`, w);
    assert.equal(v.nodes(n => n.type === "i" && /\b(?:now|plan)\b/.test(String(n.props.class || ""))).length, goal.ahead, `${templateId} ${day} : un point par séance encore à faire`);
  }
});

test("« Mon élan » : le niveau, les semaines d'affilée, les paliers ; jamais ce qui manque, jamais les autres", async () => {
  const said = (await show(html`<${ElanPage} me=${who(demo)} w=${demo} now=${NOW} />`, demo, "/eleve/progres/elan")).said();
  assert.match(said, /niveau/);
  assert.match(said, /semaines? d'affilée/);
  assert.match(said, /Les prochains/);
  assert.doesNotMatch(said, /Presque rien|classement|que les autres|en retard|perdu|raté|undefined|NaN|null/i);
});

test("« Mon élan » le premier jour : ce qui vient, et aucune tuile à zéro", async () => {
  const w = blank(), v = await show(html`<${ElanPage} me=${who(w)} w=${w} now=${NOW} />`, w, "/eleve/progres/elan");
  assert.match(v.said(), /Premiers pas Encore 100 points avant le niveau 2 Les prochains Première séance 0 sur 1/);
  assert.equal(v.nodes(n => /\bgm-trio\b/.test(String(n.props.class || ""))).length, 0);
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

test("« Mon cycle » un jour sans séance : rien ne promet de s'adapter, la prochaine séance est dite, et les conseils vont avec un jour calme", async () => {
  const real = Date.now;
  /** Un jour de séance, puis un jour de repos de son programme, dans la semaine qui suit. @param {string} kind */
  const at = kind => [...Array(8).keys()].map(i => NOW + i * 86400000).find(t => /** @type {any} */ (E.todayFor(demo, "julie", t)).kind === kind);
  const noted = (/** @type {number} */ t) => E.logCycle(demo, { clientId: "julie", feel: 1, signs: ["fatigue"] }, t);
  try {
    for (const kind of ["seance", "repos"]) {
      const t = /** @type {number} */ (at(kind));
      assert.ok(t, `la semaine de la démo a un jour « ${kind} »`);
      Date.now = () => t;
      const before = (await show(html`<${CycleView} base="/eleve" />`, demo, "/eleve/cycle")).said();
      assert.equal(/Ta séance du jour s'adapte à ta réponse/.test(before), kind === "seance", kind);
      const after = (await show(html`<${CycleView} base="/eleve" />`, noted(t), "/eleve/cycle")).said();
      if (kind === "seance") assert.match(after, /entre les séries/);
      else { assert.match(after, /Pas de séance aujourd'hui\. La prochaine/); assert.match(after, /Une soirée calme/); assert.doesNotMatch(after, /entre les séries|Commencer/); }
    }
  } finally { Date.now = real; }
});
