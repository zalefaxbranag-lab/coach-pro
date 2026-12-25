// @ts-check
// « J'ai mal au genou » pour qui débute (EL1-06) : le remplaçant est la version la plus facile du mouvement (« Pont fessier »), jamais
// celle d'après (« une jambe »), qu'on propose à quelqu'un qui a mal. Et seuls les exercices vraiment à l'écran aujourd'hui sont déjà pris.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { easierFor } from "../../src/domain/beginner.js";
import { getExercise, isEasy } from "../../src/domain/exercises.js";
import { tsAt } from "../../src/lib/dates.js";
import { studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const D = "2026-12-28", T = (/** @type {number} */ h, m = 0) => tsAt(D, h, m, "Europe/Paris");
/** Nadia débute, avec cette séance. @param {any} session @param {any} [o] @returns {World} */
function nadia(session, { level = "essentiel", gear = undefined } = {}) {
  const src = /** @type {any} */ (studentWorld("julie")), c = src.clients[0], p = /** @type {any} */ (E.programFor(src, "julie"));
  return { ...src, days: { julie: {} }, messages: [], checkins: [], decisions: [],
    clients: [{ ...c, firstName: "Nadia", level, timezone: "Europe/Paris", equipment: gear, health: { answers: {}, date: D, flagged: false, zones: [] } }],
    programs: [{ ...p, schedule: { mode: "fixe", days: [1, 3, 5] }, sessions: [session] }] };
}
/** Les remplacements après « J'ai mal au genou, 4 sur 10 » : avant de commencer, ou en route. @param {World} w @param {{ whole?: boolean, before?: boolean }} o */
function sore(w, { whole = false, before = false } = {}) {
  const sessionId = /** @type {any} */ (w.programs[0]).sessions[0].id, pain = { zone: "genou", score: 4 };
  let x = before ? E.saveReadiness(w, { clientId: "julie", sleep: 2, energy: 2, pain }, T(9)) : w;
  x = E.startSession(x, { clientId: "julie", ...(whole ? { sessionId } : {}) }, T(10));
  if (!before) x = E.reportPain(x, { clientId: "julie", ...pain }, T(10, 5));
  return /** @type {any} */ (E.todayFor(x, "julie", T(10, 6))).items.filter((/** @type {any} */ i) => i.sub).map((/** @type {any} */ i) => [i.sub.from, i.sub.to]);
}
const SESSIONS = TEMPLATES.flatMap(t => t.sessions.map(s => ({ name: `${t.name} · ${s.name}`, s })));
const seanceA = /** @type {any} */ (SESSIONS.find(x => x.name === "Full body débutant · Séance A")).s;

test("première séance, genou qui fait mal en route : le squat devient un pont fessier, pas un pont sur une jambe", () => {
  assert.equal(new Map(sore(nadia(seanceA))).get("squat-goblet"), "pont-fessier");
});

test("séance entière : jamais la version d'après d'un mouvement qui a une version simple, dans aucun modèle", () => {
  const hard = [];
  for (const { name, s } of SESSIONS) for (const before of [false, true]) {
    for (const [from, to] of sore(nadia(s), { whole: true, before })) {
      if (!isEasy(to) && easierFor(to).some(e => isEasy(e.id) && !(getExercise(e.id)?.zones || []).includes("genou"))) hard.push(`${name} : ${from} → ${to}`);
    }
  }
  assert.deepEqual(hard, []);
});

test("ce que le coach a écrit lui-même reste son choix", () => {
  const own = JSON.parse(JSON.stringify(seanceA));
  own.blocks[1].items[0].alternatives = ["pont-fessier-une-jambe"];
  assert.equal(new Map(sore(nadia(own), { whole: true })).get("squat-goblet"), "pont-fessier-une-jambe");
});
