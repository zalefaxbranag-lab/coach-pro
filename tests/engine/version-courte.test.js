// @ts-check
// « J'ai que 20 minutes » : la version courte de la séance du jour (engine/session.js `shortVersion`, `startSession` avec `short`).
// Même séance, moins longue : elle compte, le programme avance, et le coach voit que c'était la courte. Proposée seulement quand elle
// existe vraiment et que le coach la permet.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { isWarmBlock } from "../../src/engine/session.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/engine/session.js").TodayPlan} TodayPlan */

const DAY = "2026-12-21", NOW = tsAt(DAY, 9, 30, "Europe/Paris");
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
const work = (/** @type {TodayPlan} */ p) => p.items.filter(it => !isWarmBlock(it.blockType));

/** Toutes les séries de la séance en cours, notées comme prévu, puis la séance terminée. @param {World} w @param {string} id @param {number} at */
function doAll(w, id, at) {
  const plan = /** @type {TodayPlan} */ (E.todayFor(w, id, at)), live = E.sessionInProgress(w, id, at);
  assert.ok(live);
  let t = at;
  for (const it of plan.items) for (let n = 1; n <= it.sets.length; n++) {
    const s = it.sets[n - 1];
    w = E.logSet(w, { clientId: id, logId: live.log.id, itemId: it.itemId, set: n, ...(typeof s.kg === "number" ? { kg: s.kg } : {}), ...(typeof s.sec === "number" && !s.repsMin ? { sec: s.sec } : { reps: s.repsMax || s.repsMin || 10 }) }, t += 60000);
  }
  return E.finishSession(w, { clientId: id, logId: live.log.id, rpe: 6 }, t + 60000);
}

test("proposée à qui elle fait gagner du temps : échauffement, trois exercices au plus, deux séries au plus", () => {
  const got = DEMO.clients.map(c => ({ c, full: E.todayFor(DEMO, c.id, NOW), s: E.shortVersion(DEMO, c.id, NOW) })).filter(x => x.s);
  assert.ok(got.length >= 6, `${got.length} élèves`);
  for (const { c, full, s } of got) {
    assert.ok(full && s);
    assert.ok((s.minutes || 0) <= 20 && (full.minutes || 0) - (s.minutes || 0) >= 10, `${c.id} : ${full.minutes} → ${s.minutes} min`);
    const timed = s.blocks.some(b => ["amrap", "emom", "intervalles"].includes(b.type));
    assert.ok(work(s).length >= 1 && (timed || work(s).length <= 3), `${c.id} : ${work(s).length} exercices`);
    assert.ok(timed || work(s).every(it => it.sets.length <= 2), c.id);
    // Les premiers exercices de sa vraie séance, dans l'ordre.
    assert.deepEqual(work(s).map(it => it.itemId), work(full).slice(0, work(s).length).map(it => it.itemId), c.id);
  }
});

test("un bloc au chrono ouvre la séance : c'est lui qui reste, en douze minutes au plus, jamais la marche de la fin", () => {
  /** @param {string} id @param {RegExp} name */
  const brief = (id, name) => { const p = /** @type {any} */ (E.programFor(DEMO, id)), s = p.sessions.find((/** @type {any} */ x) => name.test(x.name)); return /** @type {TodayPlan} */ (E.shortVersion(DEMO, id, NOW, { sessionId: s.id })); };
  const amrap = brief("ines", /^Circuit et gainage/), core = amrap.blocks.find(b => b.type === "amrap");
  assert.deepEqual([core && core.minutes, core && core.items.length, work(amrap).length, amrap.minutes], [12, 4, 4, 20]);
  assert.equal(E.coreSaid(amrap), "un circuit de 12 min");
  const iv = brief("antoine", /^Intervalles/), one = iv.blocks.find(b => b.type === "intervalles");
  assert.ok(one && one.rounds && one.rounds >= 4 && one.rounds < 10, String(one && one.rounds));
  assert.equal(work(iv).length, 1);
  assert.equal(E.coreSaid(iv), `${one && one.rounds} intervalles`);
});

test("après une pause, la séance courte reste douce : ni « max de tours », ni intervalles", () => {
  const p = /** @type {any} */ (E.programFor(DEMO, "ines")), s = p.sessions.find((/** @type {any} */ x) => /^Circuit et gainage/.test(x.name));
  const log = /** @type {any} */ ({ id: "log-essai", sessionId: s.id, name: s.name, mode: "normale", status: "en_cours", startedAt: NOW, sets: [], by: "eleve", subs: [] });
  const on = (/** @type {object} */ x) => /** @type {TodayPlan} */ (E.todayFor({ ...DEMO, days: { ...DEMO.days, ines: { ...DEMO.days.ines, [DAY]: { ...DEMO.days.ines[DAY], sessions: [{ ...log, ...x }] } } } }, "ines", NOW + 60000));
  const types = (/** @type {TodayPlan} */ q) => q.blocks.map(b => b.type);
  assert.deepEqual(types(on({ express: true })), ["mobilite", "circuit"]);
  assert.deepEqual(types(on({ express: true, short: true })), ["mobilite", "amrap"]);
});

test("jamais proposée : repos, séance faite ou commencée, séance avec son coach, séance légère", () => {
  for (const id of ["thomas", "nina", "antoine", "hugo", "paul", "sophie", "gerard", "emilie"]) assert.equal(E.shortVersion(DEMO, id, NOW), null, id);
  const going = E.startSession(DEMO, { clientId: "julie" }, NOW);
  assert.equal(E.shortVersion(going, "julie", NOW + 60000), null);
});

test("le coach peut ne pas la permettre, à tous ou à un élève : ni proposée, ni commencée de force", () => {
  const all = E.setCoachRules(DEMO, { rules: { short: false } }, NOW), one = E.updateClient(DEMO, { clientId: "julie", patch: { rules: { short: false } } }, NOW);
  for (const w of [all, one]) {
    assert.equal(E.shortVersion(w, "julie", NOW), null);
    assert.equal(E.hasShort(w, "julie"), false);
    const on = E.startSession(w, { clientId: "julie", short: true }, NOW), log = E.sessionInProgress(on, "julie", NOW);
    assert.ok(log && !log.log.short && !log.log.express);
  }
  assert.ok(E.shortVersion(one, "martine", NOW));
});

test("commencée courte, elle le reste ; finie, elle compte et le programme avance", () => {
  const before = E.agendaFor(DEMO, "julie", NOW), brief = /** @type {TodayPlan} */ (E.shortVersion(DEMO, "julie", NOW));
  const on = E.startSession(DEMO, { clientId: "julie", short: true }, NOW), plan = /** @type {TodayPlan} */ (E.todayFor(on, "julie", NOW + 60000));
  assert.equal(plan.log && plan.log.short, true);
  assert.equal(plan.setsPlanned, brief.setsPlanned);
  const done = doAll(on, "julie", NOW + 60000), later = NOW + 40 * 60000, ag = E.agendaFor(done, "julie", later);
  assert.equal(ag.days.find(d => d.date === DAY)?.status, "faite");
  // Pas la même séance une seconde fois : la suivante, au même jour qu'avant.
  assert.deepEqual([ag.next && ag.next.date, ag.next && ag.next.sessionId], [before.next && before.next.date, before.next && before.next.sessionId]);
  const card = E.queue(done, later).find(c => c.clientId === "julie" && /séance/i.test(c.title) && /pas notée|manquée|incomplète/i.test(`${c.title} ${c.why}`));
  assert.equal(card, undefined, card && card.title);
});

test("deux séries ne prouvent pas un palier : aucune hausse de charge ne vient d'une version courte", () => {
  const today = /** @type {TodayPlan} */ (E.todayFor(DEMO, "julie", NOW)), sid = today.sessionId;
  const at = (/** @type {World} */ w) => { const p = /** @type {TodayPlan} */ (E.todayFor(w, "julie", NOW + 7 * 864e5, { sessionId: sid || undefined })); return work(p).map(it => [it.itemId, it.sets[0] && it.sets[0].kg]); };
  const brief = doAll(E.startSession(DEMO, { clientId: "julie", short: true }, NOW), "julie", NOW + 60000);
  assert.deepEqual(at(brief), at(DEMO));
});

test("au bilan, le coach lit combien de séances étaient courtes", () => {
  const done = doAll(E.startSession(DEMO, { clientId: "julie", short: true }, NOW), "julie", NOW + 60000);
  const fri = tsAt("2026-12-25", 18, 0, "Europe/Paris"), m = E.metrics(/** @type {any} */ (E.clientOf(done, "julie")), E.daysOf(done, "julie"), "2026-12-21", "2026-12-25", { program: E.programFor(done, "julie"), today: E.todayOf(/** @type {any} */ (E.clientOf(done, "julie")), fri), viewer: "coach" });
  assert.equal(m.short, 1);
});
