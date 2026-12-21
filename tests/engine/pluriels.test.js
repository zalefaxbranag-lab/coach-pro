// @ts-check
// Pluriels des textes du moteur au rythme d'une séance par semaine (le minimum que l'éditeur permet) : jamais
// « Tes 1 séances » ni « 1 séances par semaine ».
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/** Alex, rythme souple à `perWeek` séances par semaine. @param {string} start @param {number} perWeek */
function world(start, perWeek) {
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "souple", perWeek } } }, t);
}

/** Séance du jour faite (toutes les séries au haut de la fourchette). @param {World} w @param {string} day */
function session(w, day) {
  const t0 = T(day, 18);
  let n = E.startSession(w, { clientId: "alex" }, t0);
  const plan = E.todayFor(n, "alex", t0 + 60000);
  assert.ok(plan);
  let k = 0;
  for (const it of plan.items) {
    for (const s of it.sets) {
      /** @type {any} */
      const a = { clientId: "alex", itemId: it.itemId, feel: "correct" };
      if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = 15;
      if (s.kg) a.kg = s.kg; else if (it.target.kind === "calibrage") a.kg = 20;
      n = E.logSet(n, a, t0 + 120000 + 30000 * k++);
    }
  }
  return E.finishSession(n, { clientId: "alex", rpe: 6 }, t0 + 50 * 60000);
}

test("rythme souple, séance(s) de la semaine faite(s) : « Ta séance de la semaine est faite », « Tes 2 séances… »", () => {
  const one = session(world("2026-12-07", 1), "2026-12-07");
  const t1 = E.todayFor(one, "alex", T("2026-12-09", 10));
  assert.ok(t1);
  const a1 = E.agenda(/** @type {any} */ (E.clientOf(one, "alex")), E.programFor(one, "alex"), E.daysOf(one, "alex"), E.rulesOf(one), T("2026-12-09", 10));
  assert.equal(a1.today.kind, "repos");
  assert.equal(a1.today.why, "Ta séance de la semaine est faite : profite pour récupérer.");
  const two = session(session(world("2026-12-07", 2), "2026-12-07"), "2026-12-08");
  const a2 = E.agenda(/** @type {any} */ (E.clientOf(two, "alex")), E.programFor(two, "alex"), E.daysOf(two, "alex"), E.rulesOf(two), T("2026-12-10", 10));
  assert.equal(a2.today.kind, "repos");
  assert.equal(a2.today.why, "Tes 2 séances de la semaine sont faites : profite pour récupérer.");
});

test("programme assigné à 1 séance par semaine : le message à l'élève dit « 1 séance par semaine »", () => {
  const w0 = world("2026-12-07", 3);
  const base = E.programFor(w0, "alex");
  assert.ok(base);
  /** @type {any} */
  const tpl = { ...base, id: "tpl_un", name: "Reprise douce", schedule: { mode: "souple", perWeek: 1 } };
  delete tpl.clientId; delete tpl.templateId; delete tpl.templateVersion;
  let w = { ...w0, programs: [...w0.programs, tpl] };
  const before = w.messages.length;
  w = E.assignProgram(w, { templateId: "tpl_un", clientIds: ["alex"] }, T("2026-12-07", 12));
  const texts = w.messages.slice(before).map(m => m.text);
  assert.ok(texts.some(t => /Reprise douce \(1 séance par semaine, quand tu veux\)/.test(t)), texts.join(" | "));
  assert.ok(!texts.some(t => /1 séances/.test(t)));
  // Jours fixes : un seul jour coché.
  /** @type {any} */
  const fixe = { ...tpl, id: "tpl_fixe", name: "Un jour", schedule: { mode: "fixe", days: [3] } };
  const w2 = E.assignProgram({ ...w0, programs: [...w0.programs, fixe] }, { templateId: "tpl_fixe", clientIds: ["alex"] }, T("2026-12-07", 12));
  assert.ok(w2.messages.slice(before).some(m => /Un jour \(1 séance par semaine\)/.test(m.text)));
});
