// @ts-check
// L'élan du coach à l'écran : l'anneau du jour, la semaine de ses élèves, « Mon élan ». Chaque bravo est un mot prêt, rien ne part tout seul ;
// personne n'est classé ni montré du doigt ; un compte neuf n'invente rien.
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
const { QueueView } = await import("../../src/views/coach/queue.js");
const { CoachElan, DayRing, DayDone, teamNow } = await import("../../src/views/coach/elan.js");

const NOW = Date.now(), demo = simulate({ now: NOW });
const sp = (/** @type {string} */ s) => s.replace(/[\u00a0\u202f]/g, " ");
/** Un écran dans son décor ; `at` : où l'on est. @param {any} View @param {World} w @param {string} [start] */
async function show(View, w, start = "/coach") {
  mem.clear();
  await store.init({ ...w, ns: "test" }).catch(() => {});
  let at = { path: "", params: /** @type {any} */ ({}) };
  const Spy = () => { const n = useNav(); at = { path: n.path, params: n.params }; return null; };
  const v = rendu(() => html`<${Screen}><${MemoryNav} start=${start}><${Spy} /><${View} base="/coach" /><//><//>`);
  return { ...v, said: () => sp(v.text()), at: () => at };
}
/** @param {any} v */
const ring = v => v.nodes((/** @type {any} */ n) => n.props.role === "img" && / sur \d+ réglées? aujourd'hui$/.test(String(n.props["aria-label"] || ""))).map((/** @type {any} */ n) => n.props["aria-label"])[0];

test("l'anneau du jour avance à chaque sujet réglé ; ce qui arrive en route s'ajoute, rien ne se perd", async () => {
  const v = await show(QueueView, demo), of = Number(/** @type {any} */ (/^0 sur (\d+)/.exec(ring(v)))[1]);
  assert.ok(of >= 5, ring(v));
  const card = /** @type {any} */ (E.queue(store.get(), Date.now()).find(c => c.type === "bravo"));
  await v.act(() => store.update("Vu", x => E.resolveCard(x, card.id, "vu", Date.now())));
  assert.equal(ring(v), `1 sur ${of} réglées aujourd'hui`);
  await v.act(() => store.update("Message", x => E.sendMessage(x, { clientId: "karim", from: "eleve", kind: "texte", text: "Tu peux regarder ma vidéo de squat ?" }, Date.now())));
  assert.equal(ring(v), `1 sur ${of + 1} réglées aujourd'hui`);
});

test("rien n'attendait : pas d'anneau ; tout est réglé : une coche, et la fête une seule fois", () => {
  assert.equal(rendu(() => html`<${DayRing} day=${{ done: 0, of: 0 }} />`).text(), "");
  assert.equal(rendu(() => html`<${DayRing} day=${{ done: 1, of: 1 }} />`).text(), "1 sur 1 réglée aujourd'hui");
  const bits = (/** @type {boolean} */ fresh) => rendu(() => html`<${DayDone} day=${{ done: 4, fresh }} />`).nodes(n => /burst/.test(String(n.props.class || ""))).length;
  assert.ok(bits(true) > 0);
  assert.equal(bits(false), 0);
});

test("la semaine de ses élèves, en une bande qui ouvre « Mon élan »", async () => {
  const v = await show(QueueView, demo), t = teamNow(store.get(), Date.now());
  const strip = v.nodes(n => n.type === "button" && /\bca-wk\b/.test(String(n.props.class || "")));
  assert.equal(strip.length, 1);
  assert.match(sp(strip[0].props["aria-label"]), t.sessions ? new RegExp(`^${t.sessions} séances?, cette semaine`) : /^La semaine commence/);
  await v.act(() => strip[0].props.onClick());
  assert.equal(v.at().path, "/coach/elan");
});

test("« Mon élan » : cette semaine, les bravos, le chemin ; ni points, ni niveau, ni classement", async () => {
  const v = await show(CoachElan, demo, "/coach/elan"), t = teamNow(store.get(), Date.now()), said = v.said();
  assert.match(said, /Mon élan/);
  assert.match(said, /Depuis le début \d.* séances, \d.* records/);
  assert.match(said, /Tes paliers/);
  assert.doesNotMatch(said, /points?\b|niveau|classement|premier de|dernier de|meilleur élève|undefined|NaN|null/i);
  assert.equal(v.nodes(n => n.type === "h1" || n.props["aria-level"] === "1").length, 1);
  if (!t.shines.length) return;
  const go = v.nodes(n => n.type === "button" && /^Féliciter /.test(String(n.props["aria-label"] || "")));
  assert.ok(go.length > 0);
  await v.act(() => go[0].props.onClick());
  const s = t.shines.filter(x => !x.sent)[0];
  assert.equal(v.at().path, `/coach/eleve/${s.clientId}`);
  assert.deepEqual([v.at().params.tab, v.at().params.texte], ["fil", s.bravo], "un mot prêt dans la conversation, que le coach relit et envoie");
  assert.equal((store.get().messages || []).length, (demo.messages || []).length, "rien n'est parti tout seul");
});

test("la toute première séance d'un seul élève : rien d'inventé, aucune tuile à zéro", async () => {
  const c = /** @type {any} */ (demo.clients.find(x => x.id === "julie")), at = NOW - 60000, today = E.todayOf(c, NOW);
  const log = { id: "log-une", sessionId: "", name: "Séance libre", status: "faite", startedAt: at - 1200000, endedAt: at, rpe: 6, note: "", sets: [{ itemId: "i1", set: 1, exerciseId: "squat", reps: 8, at }] };
  const w = /** @type {World} */ ({ ...demo, clients: [c], days: { julie: { [today]: { date: today, sessions: [log] } } }, messages: [], checkins: [], decisions: [], cards: {} });
  const v = await show(CoachElan, w, "/coach/elan"), said = v.said();
  assert.match(said, /1 séance Cette semaine/);
  assert.match(said, /Depuis le début 1 séance Avec 1 élève\./);
  assert.doesNotMatch(said, /\b0 (?:record|kg|séance|élève)|undefined|NaN/);
  assert.equal(v.nodes(n => /\bgm-trio\b/.test(String(n.props.class || ""))).length, 0);
});

test("aucune séance prévue cette semaine : c'est dit, jamais « toutes faites »", async () => {
  const c = /** @type {any} */ (demo.clients.find(x => x.id === "julie")), at = NOW - 21 * 86400000, day = E.todayOf(c, at);
  const log = { id: "log-vieux", sessionId: "", name: "Séance libre", status: "faite", startedAt: at - 1200000, endedAt: at, rpe: 6, note: "", sets: [{ itemId: "i1", set: 1, exerciseId: "squat", reps: 8, at }] };
  const w = /** @type {World} */ ({ ...demo, clients: [{ ...c, programId: null, nextProgram: null }], days: { julie: { [day]: { date: day, sessions: [log] } } }, messages: [], checkins: [], decisions: [], cards: {} });
  const said = (await show(CoachElan, w, "/coach/elan")).said();
  assert.match(said, /Cette semaine Aucune séance prévue cette semaine/);
  assert.doesNotMatch(said, /Toutes les séances prévues sont faites|undefined|NaN/);
});

test("une alerte dans la file : jamais un bravo à côté", async () => {
  await store.init({ ...demo, ns: "test" }).catch(() => {});
  const w = store.get(), now = Date.now(), alarms = new Set(E.queue(w, now).filter(c => c.type === "securite").map(c => c.clientId));
  assert.ok(alarms.size > 0, "la démo a une alerte");
  assert.ok(teamNow(w, now).shines.every(s => !alarms.has(s.clientId)));
});

test("compte neuf : pas de bande sur « Aujourd'hui », et une page qui dit ce qui viendra", async () => {
  const none = /** @type {World} */ ({ ...demo, clients: [], days: {}, messages: [], checkins: [], decisions: [], cards: {} });
  const v = await show(QueueView, none);
  assert.equal(v.nodes(n => /\bca-wk\b/.test(String(n.props.class || ""))).length, 0);
  assert.equal(ring(v), undefined);
  assert.match((await show(CoachElan, none, "/coach/elan")).said(), /Tout commence à la première séance Les séances, les records et les paliers de tes élèves se liront ici/);
});
