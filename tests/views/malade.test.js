// @ts-check
// « Je suis malade » (EL1-18) : l'élève lit si son coach le sait, sans jamais le faire croire ; le coach peut prendre des nouvelles, et ses
// mots sont prêts. Les vrais écrans, sans navigateur.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { TodayView } from "../../src/views/student/today.js";
import { QueueView } from "../../src/views/coach/queue.js";
import { cardMeta, gesturesOf, gestureLabel } from "../../src/views/coach/queue-logic.js";
import { rendu } from "../rendu.js";
import { closeReal, coachWorld, openReal, state, studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
before(openReal);
after(closeReal);
const sp = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
/** @param {any} View @param {World} w @param {string} base @param {string} mode */
const show = async (View, w, base, mode) => {
  await store.init(w).catch(() => {});
  return rendu(() => html`<${MemoryNav} start=${base}><${View} base=${base} mode=${mode} /><//>`);
};

test("EL1-18 : malade, l'élève lit « Léa le voit » quand c'est vrai ; sans réseau, « le verra dès que tu auras du réseau »", async () => {
  const ill = (/** @type {World} */ w) => E.setSick(w, { clientId: "julie", sick: true }, Date.now());
  const read = async (/** @type {World} */ w, mode = "suivi") => sp((await show(TodayView, ill(w), "/suivi", mode)).text());
  state("ok");
  assert.match(await read(studentWorld("julie")), /Repos : prends soin de toi .* Léa le voit\./);
  state("off");
  const away = await read(studentWorld("julie"));
  assert.match(away, /Léa le verra dès que tu auras du réseau\./);
  assert.doesNotMatch(away, /Léa le voit/);
  state("ok");
  // Une démo ouverte par un lien sur un autre téléphone : rien ne part, rien n'est promis.
  const w = studentWorld("julie"), id = "inv-julie";
  const far = /** @type {any} */ ({ ...w, ns: "demo", me: { clientId: id }, clients: w.clients.map(c => ({ ...c, id })), days: { [id]: w.days.julie }, programs: w.programs.map(p => ({ ...p, clientId: id })), messages: [], checkins: [], decisions: [] });
  await store.init(E.setSick(far, { clientId: id, sick: true }, Date.now())).catch(() => {});
  const lone = sp(rendu(() => html`<${MemoryNav} start="/suivi"><${TodayView} base="/suivi" mode="demo" /><//>`).text());
  assert.match(lone, /Repos : prends soin de toi/);
  assert.doesNotMatch(lone, /le voit|le verra/);
});

test("EL1-18 : chez le coach, une ligne : « Est malade : repos aujourd'hui », et « Prendre des nouvelles »", async () => {
  const w = E.setSick(coachWorld(), { clientId: "julie", sick: true }, Date.now()), card = E.queue(w, Date.now()).find(c => c.ref.kind === "malade");
  if (!card) return assert.fail("pas de carte");
  const g = gesturesOf(card, false);
  assert.deepEqual([cardMeta(card).label, g.main && gestureLabel(card, g.main, "Julie"), g.rest.concat(g.second && g.second !== "appeler" ? [g.second] : []).map(a => gestureLabel(card, a, "Julie"))], ["Malade", "Prendre des nouvelles", ["C'est vu"]]);
  const r = await show(QueueView, { ...w, ns: "test" }, "/coach", "coach");
  if (/Voir les \d+ autres/.test(r.text())) await r.tap(/Voir les \d+ autres/);
  assert.match(sp(r.text()), /Est malade : repos aujourd'hui/);
});
