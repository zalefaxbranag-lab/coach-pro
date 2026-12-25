// @ts-check
// Une séance ouverte sur le téléphone de Nadia, élève débutante : l'écran vrai, sans navigateur, et son seul gros bouton.
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import * as E from "../../src/engine/index.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { rendu } from "../rendu.js";
import { studentWorld } from "./vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const g = /** @type {any} */ (globalThis);
export const line = (/** @type {string} */ id, /** @type {string} */ exerciseId, /** @type {string} */ name, more = {}) => ({ id, exerciseId, name, sets: 1, reps: [10, 10], restSec: 60, ...more });
export const MOB = { id: "bm", type: "mobilite", minutes: 5, items: [line("m1", "chat-vache", "Chat-vache", { reps: [8, 8], restSec: undefined }), line("m2", "bird-dog", "Bird dog", { reps: [8, 8], restSec: undefined })] };
export const A = { id: "ba", type: "series", items: [line("i1", "squat-goblet", "Squat goblet")] };
export const B = { id: "bb", type: "series", items: [line("i2", "tirage-horizontal", "Tirage horizontal")] };
export const C = { id: "bc", type: "series", items: [line("i3", "gainage-planche", "Gainage", { reps: undefined, sec: 20 })] };
export const SS = { id: "bs", type: "superset", restSec: 60, items: [line("s1", "developpe-couche", "Développé couché", { sets: 2 }), line("s2", "tirage-horizontal", "Tirage horizontal", { sets: 2 })] };
export const TXT = { id: "bt", type: "texte", text: "Bois un peu d'eau.", items: [] };
export const EMOM = { id: "be", type: "emom", minutes: 2, items: [line("e1", "squat-goblet", "Squat goblet")] };
export const AMRAP = { id: "bx", type: "amrap", minutes: 6, items: [line("x1", "pompes", "Pompes")] };
export const IV = { id: "bv", type: "intervalles", restSec: 30, items: [line("v1", "rameur", "Rameur", { sets: 2, reps: undefined, sec: 30, restSec: undefined })] };

/** Nadia, sa séance commencée (rien de noté), avec ces blocs. @param {any[]} blocks @param {string} [level] @returns {World} */
export function running(blocks, level = "essentiel") {
  g.localStorage = { m: /** @type {Record<string, string>} */ ({}), getItem(/** @type {string} */ k) { return this.m[k] ?? null; }, setItem(/** @type {string} */ k, /** @type {string} */ v) { this.m[k] = String(v); }, removeItem(/** @type {string} */ k) { delete this.m[k]; } };
  const now = Date.now(), src = studentWorld("julie"), c = src.clients[0], p = /** @type {any} */ (E.programFor(src, "julie"));
  /** @type {any} */
  let w = { ...src, days: { julie: {} }, messages: [], checkins: [], decisions: [], clients: [{ ...c, firstName: "Nadia", level, health: { answers: {}, date: E.todayOf(c, now), flagged: false, zones: [] }, equipment: undefined }],
    programs: [{ ...p, schedule: { mode: "souple", perWeek: 3 }, sessions: [{ id: "sA", name: "Séance A", minutes: 30, blocks }] }] };
  w = E.startSession(w, { clientId: "julie", sessionId: "sA" }, now);
  assert.ok(E.todayFor(w, "julie", now)?.inProgress, "la séance est en cours");
  return w;
}
export const open = () => rendu(() => html`<${Screen}><${MemoryNav} start="/suivi/seance/aujourdhui"><${StudentShell} base="/suivi" mode="suivi" /><//><//>`, { layout: true });
export const clean = (/** @type {string} */ s) => s.replace(/[\s\u00a0\u202f]+/g, " ").trim();
export const big = (/** @type {ReturnType<typeof open>} */ v) => v.nodes(n => n.type === "button" && /\bprimary\b/.test(String(n.props.class || "")));
export const EV = { preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 0 };

/** Où l'on en est, pour l'essai : l'écran sans le chrono. @param {ReturnType<typeof open>} v */
export const seen = v => v.text().replace(/\d+:\d\d/g, "0:00");
/** Le seul gros bouton de l'écran ; échoue s'il manque, s'il y en a deux, ou s'il est éteint sans raison. @param {ReturnType<typeof open>} v @param {string} how */
export function only(v, how) {
  const b = big(v), at = `${how} : « ${v.text().slice(0, 420)} »`;
  assert.equal(b.length, 1, `${b.length} gros bouton(s) après ${at}`);
  const label = clean(b[0].text);
  assert.ok(!b[0].props.disabled || label === "Fait pour cette minute", `gros bouton éteint « ${label} » après ${at}`);
  return { label, go: () => v.act(() => b[0].props.onClick(EV)) };
}
