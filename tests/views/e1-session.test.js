// Lot E1 (Aujourd'hui, Forme, Séances, Séance guidée, Progrès) : logique pure de la séance guidée
// (src/views/student/session-plan.js), série de semaines complètes (progress.js) et vocabulaire des textes du lot.
// Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../../src/engine/index.js";
import { cloneForClient, findItem } from "../../src/domain/program.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { tsAt } from "../../src/lib/dates.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import {
  FEELS, RIRS, RPE_SIMPLE, rirWord, feelWord, rpeWord, painWord,
  setText, targetText, prescText, plannedValues, nextValues, lastText,
  buildSteps, stepCounts, isStepDone, firstOpenStep, stepState, stepTitle, groupPosition,
  lastSet, restAfter, restLeft, emomClock, amrapClock, amrapRounds, amrapExtra, amrapSet,
  ivIdle, ivGo, ivAdvance, ivFinishEffort, ivTogglePause, ivClock,
  tonnage, isRecord, countRecords, sessionRecords, minutesSince, clock, snapKg,
} from "../../src/views/student/session-plan.js";
import { streakOf } from "../../src/views/student/progress.js";

const TZ = "Europe/Paris";
const TODAY = "2026-12-21"; // lundi
const NOW = tsAt(TODAY, 10, 0, TZ);
const BAD = /undefined|NaN|null|\[object|Invalid Date/;

/**
 * Un exercice de plan minimal (forme de PlanItem du moteur).
 * @param {string} id @param {any} [o] @returns {any}
 */
function item(id, o = {}) {
  return {
    itemId: id, blockId: o.blockId || "b", blockType: o.blockType || "series", exerciseId: o.exerciseId, name: o.name || id,
    unit: o.unit || "reps", sets: o.sets || [], target: { kind: "prevu", why: "", ...(o.target || {}) }, restSec: o.restSec,
    zones: [], done: o.done || 0, alternatives: [],
  };
}
/** @param {number} n @param {any} s */
const sets = (n, s) => Array.from({ length: n }, (_, i) => ({ set: i + 1, ...s }));
/** @param {any[]} blocks @returns {any} */
const plan = blocks => ({ blocks, items: blocks.flatMap(b => b.items || []) });

/* ================= Mots ================= */

test("mots : ressenti, réserve, effort, douleur", () => {
  assert.deepEqual(FEELS.map(f => f.value), ["facile", "correct", "dur"]);
  assert.deepEqual(RIRS, [0, 1, 2, 3, 4]);
  assert.equal(rirWord(0), "Plus rien en réserve");
  assert.equal(rirWord(1), "1 répétition en réserve");
  assert.equal(rirWord(2), "2 répétitions en réserve");
  assert.equal(rirWord(6), "4 répétitions ou plus en réserve");
  assert.equal(feelWord("dur"), "Dur");
  assert.equal(feelWord(undefined), "");
  // Une seule échelle (EN-05) : le mot touché en fin de séance est celui qu'on relit partout.
  assert.equal(rpeWord(0), "Très facile");
  assert.equal(rpeWord(4), "Facile");
  assert.equal(rpeWord(6), "Correct");
  assert.equal(rpeWord(7.4), "Dur");
  assert.equal(rpeWord(99), "À fond");
  assert.deepEqual(RPE_SIMPLE.map(r => r.value), [2, 4, 6, 8, 10]);
  for (const r of RPE_SIMPLE) assert.equal(rpeWord(r.value), r.label, `${r.value} se relit « ${r.label} »`);
  assert.equal(painWord(0), "Aucune douleur");
  assert.equal(painWord(3), "Gêne légère");
  assert.equal(painWord(6), "Douleur nette");
  assert.equal(painWord(7), "Douleur forte");
  assert.equal(painWord(10), "Douleur très forte");
});

/* ================= Textes de séries ================= */

test("setText : séries lisibles, jamais un nombre inventé", () => {
  assert.equal(setText({ reps: 10, kg: 42.5 }), "10 × 42,5 kg");
  assert.equal(setText({ reps: 1 }), "1 répétition");
  assert.equal(setText({ reps: 12 }), "12 répétitions");
  assert.equal(setText({ sec: 45 }), "45 s");
  assert.equal(setText({ m: 200, sec: 48 }), "200 m en 48 s");
  assert.equal(setText({ m: 30, kg: 20 }), "30 m · 20 kg");
  assert.equal(setText({ sec: 30, kg: 8 }), "30 s · 8 kg");
  assert.equal(setText({ reps: 0 }), "Fait");
  assert.equal(setText({ sec: 0 }), "Fait");
  assert.equal(setText(/** @type {any} */ (null)), "");
});

test("targetText : fourchette du programme seulement si la cible du jour est dedans", () => {
  const it = item("i1", { sets: sets(3, { reps: 10, kg: 40 }), target: { reps: 10, kg: 40 } });
  assert.equal(targetText(it, /** @type {any} */ ({ reps: [8, 12] })), "3 × 8–12 · 40 kg");
  const out = item("i2", { sets: sets(3, { reps: 14, kg: 40 }), target: { reps: 14 } });
  assert.equal(targetText(out, /** @type {any} */ ({ reps: [8, 12] })), "3 × 14 · 40 kg");
  assert.equal(targetText(item("i3", { unit: "sec", sets: sets(3, { sec: 45 }) })), "3 × 45 s");
  assert.equal(targetText(item("i4", { unit: "reps", sets: sets(1, { reps: 1 }) })), "1 répétition");
  assert.equal(targetText(item("i5", { unit: "m", sets: sets(1, { m: 1500 }) })), "1,5 km");
});

test("prescText : AMRAP sans séries prévues, on lit le programme", () => {
  const jj = item("jj", { unit: "sec" });
  assert.equal(targetText(jj), "");
  assert.equal(prescText(jj, /** @type {any} */ ({ sec: 30 })), "30 s");
  assert.equal(prescText(item("th", { target: { kg: 12 } }), /** @type {any} */ ({ reps: [10, 10] })), "10 répétitions · 12 kg");
});

test("plannedValues / nextValues : valeurs du moteur, charge de la série précédente gardée", () => {
  const it = item("sq", { sets: [{ set: 1, reps: 10, kg: 40 }, { set: 2, reps: 8, kg: 42.5 }] });
  assert.deepEqual(plannedValues(it, 0), { reps: 10, kg: 40 });
  assert.deepEqual(plannedValues(it, 5), { reps: 8, kg: 42.5 }, "au-delà du prévu : la dernière série prévue");
  assert.deepEqual(plannedValues(item("free", { sets: [{ set: 1 }] }), 0), { reps: 0 }, "consigne libre : « fait », pas un nombre inventé");
  assert.deepEqual(plannedValues(item("hold", { unit: "sec", sets: [{ set: 1 }], target: { sec: 40 } }), 0), { sec: 40 });
  const logged = /** @type {any[]} */ ([{ itemId: "sq", set: 1, reps: 10, kg: 37.5, at: 1 }]);
  assert.deepEqual(nextValues(it, logged), { reps: 8, kg: 37.5 });
});

test("lastText : la dernière fois, en court", () => {
  assert.equal(lastText({ sets: [{ reps: 10, kg: 40 }, { reps: 10, kg: 40 }, { reps: 9, kg: 40 }] }), "10, 10, 9 × 40 kg");
  assert.equal(lastText({ sets: [{ reps: 12 }, { reps: 12 }] }), "12, 12 répétitions");
  assert.equal(lastText({ sets: [{ sec: 45 }, { sec: 40 }] }), "45 s · 40 s");
  assert.equal(lastText(null), "");
});

/* ================= Étapes ================= */

test("buildSteps : une chose à la fois, chaque type de bloc", () => {
  const p = plan([
    { id: "b0", type: "texte", text: "Échauffe-toi 5 minutes.", items: [] },
    { id: "b1", type: "mobilite", items: [item("m1"), item("m2")] },
    { id: "b2", type: "series", items: [item("s1", { sets: sets(3, { reps: 8 }) }), item("s2", { sets: sets(3, { reps: 8 }) })] },
    { id: "b3", type: "superset", items: [item("a"), item("b")] },
    { id: "b4", type: "emom", minutes: 10, items: [item("e1"), item("e2")] },
    { id: "b5", type: "amrap", minutes: 12, items: [item("r1")] },
    { id: "b6", type: "intervalles", rounds: 6, items: [item("v1", { unit: "sec" })] },
    { id: "b7", type: "intervalles", items: [item("v2"), item("v3")] },
    { id: "b8", type: "circuit", items: [] },
  ]);
  const steps = buildSteps(p);
  assert.deepEqual(steps.map(s => s.kind), ["texte", "mobilite", "series", "series", "groupe", "emom", "amrap", "intervalles", "groupe"]);
  assert.equal(new Set(steps.map(s => s.key)).size, steps.length, "clés uniques");
  // Expert : les sigles ; les autres niveaux (et sans niveau) : des mots (blockLabel du moteur).
  assert.deepEqual(steps.map(s => stepTitle(s, "expert")), [
    "Consigne", "Mobilité · m1, m2", "s1", "s2", "Superset · a, b", "EMOM 10 min", "AMRAP 12 min", "Intervalles · v1", "Intervalles · v2, v3",
  ]);
  for (const level of ["essentiel", "complet", undefined]) {
    assert.deepEqual(steps.map(s => stepTitle(s, level)), [
      "Consigne", "Mobilité · m1, m2", "s1", "s2", "Superset · a, b", "Chaque minute · 10 min", "Max de tours · 12 min", "Intervalles · v1", "Intervalles · v2, v3",
    ], String(level));
  }
  assert.deepEqual(buildSteps(null), []);
});

test("buildSteps sur tous les modèles de programme : chaque exercice une fois, aucun texte cassé", () => {
  for (const tpl of TEMPLATES) {
    const program = cloneForClient(tpl, { clientId: "julie", id: "prg-julie", now: 0 });
    const w = /** @type {any} */ ({
      v: 1, ns: "demo", createdAt: 0,
      coach: { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#6D5BFF" }, word: "élève", rules: { ...E.DEFAULT_RULES } },
      clients: [{
        id: "julie", firstName: "Julie", lastName: "Morel", hue: 200, birthYear: 1992, sex: "F", level: "complet",
        goal: { type: "remise_en_forme", label: "Me sentir en forme" }, since: TODAY, timezone: TZ, status: "actif", programId: "prg-julie",
        consent: { seances: true, forme: true, corps: true, nutrition: true, photos: false, cycle: "rien", grantedAt: 0 },
        health: { answers: {}, date: TODAY, flagged: false, zones: [] }, habits: [],
        billing: { formula: "mensuel", price: 120, start: TODAY, payments: [] }, notes: [], tags: [], weekly: { day: 1 },
      }],
      programs: [program], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "julie" },
    });
    for (const s of program.sessions) {
      const p = E.todayFor(w, "julie", NOW, { sessionId: s.id });
      const where = `${tpl.id} / ${s.name}`;
      assert.equal(p.kind, "seance", where);
      const steps = buildSteps(p);
      const seen = steps.flatMap(st => st.items.map(i => i.itemId));
      assert.deepEqual([...seen].sort(), p.items.map(i => i.itemId).sort(), `${where} : chaque exercice dans une seule étape`);
      assert.equal(firstOpenStep(steps), 0, where);
      for (const st of steps) {
        assert.doesNotMatch(stepTitle(st), BAD, where);
        for (const it of st.items) {
          const prog = findItem(program, it.itemId)?.item || null;
          const t = st.kind === "amrap" ? prescText(it, prog) : targetText(it, prog);
          assert.ok(t.length > 0, `${where} : cible vide pour ${it.name}`);
          assert.doesNotMatch(t, BAD, where);
          const v = plannedValues(it, 0);
          assert.ok(["reps", "sec", "m"].some(k => typeof v[k] === "number" && Number.isFinite(v[k])), `${where} : rien à noter pour ${it.name}`);
        }
      }
    }
  }
});

test("avancement : étape faite, consigne dépassée, étape close à la main", () => {
  const a = item("a", { sets: sets(2, { reps: 8 }) });
  const b = item("b", { sets: sets(2, { reps: 8 }) });
  const steps = buildSteps(plan([
    { id: "t", type: "texte", text: "Consigne", items: [] },
    { id: "s", type: "series", items: [a, b] },
  ]));
  assert.equal(firstOpenStep(steps), 0);
  assert.equal(stepState(steps, 0), "a_faire");
  a.done = 1;
  assert.equal(firstOpenStep(steps), 1, "la consigne compte comme faite dès que la suite est commencée");
  assert.equal(stepState(steps, 0), "fait");
  assert.equal(stepState(steps, 1), "en_cours");
  assert.deepEqual(stepCounts(steps[1]), { planned: 2, done: 1, logged: 1 });
  a.done = 3; // une série en plus
  assert.deepEqual(stepCounts(steps[1]), { planned: 2, done: 2, logged: 3 }, "les séries en plus ne dépassent pas le prévu");
  assert.equal(isStepDone(steps[1]), true);
  assert.equal(firstOpenStep(steps), 2);
  assert.equal(isStepDone(steps[2], new Set([steps[2].key])), true, "close à la main");
  b.done = 2;
  assert.equal(firstOpenStep(steps), -1, "tout est fait");
});

test("groupPosition : un tour de superset, exercice par exercice", () => {
  const a = item("a", { sets: sets(3, { reps: 10 }) });
  const b = item("b", { sets: sets(3, { reps: 10 }) });
  const [step] = buildSteps(plan([{ id: "ss", type: "superset", items: [a, b] }]));
  assert.deepEqual(groupPosition(step), { round: 0, rounds: 3, item: a });
  a.done = 1;
  assert.deepEqual(groupPosition(step), { round: 0, rounds: 3, item: b });
  b.done = 1;
  assert.deepEqual(groupPosition(step), { round: 1, rounds: 3, item: a });
  a.done = 3; b.done = 3;
  assert.deepEqual(groupPosition(step), { round: 3, rounds: 3, item: null });
});

/* ================= Repos ================= */

test("restAfter / restLeft : repos de l'exercice, pas de repos au milieu d'un tour", () => {
  const sq = item("sq", { sets: sets(3, { reps: 8 }), restSec: 90 });
  const a = item("a", { sets: sets(3, { reps: 10 }), restSec: 30 });
  const b = item("b", { sets: sets(3, { reps: 10 }) });
  const e = item("e", { sets: sets(5, { reps: 8 }) });
  const steps = buildSteps(plan([
    { id: "s", type: "series", items: [sq] },
    { id: "ss", type: "superset", restSec: 75, items: [a, b] },
    { id: "em", type: "emom", minutes: 5, items: [e] },
  ]));
  const log = (/** @type {any[]} */ ...s) => /** @type {any} */ ({ sets: s });
  assert.equal(restAfter(log(), steps), null);
  sq.done = 1;
  const r = restAfter(log({ itemId: "sq", set: 1, reps: 8, at: 1000 }), steps);
  assert.deepEqual(r, { at: 1000, sec: 90, itemId: "sq", set: 1, stepIndex: 0 });
  assert.equal(restLeft(/** @type {any} */ (r), 0, 31000), 60000);
  assert.equal(restLeft(/** @type {any} */ (r), 15, 31000), 75000, "+15 s");
  assert.ok(restLeft(/** @type {any} */ (r), -15, 200000) < 0, "repos fini");
  a.done = 1;
  assert.equal(restAfter(log({ itemId: "a", set: 1, reps: 10, at: 2000 }), steps), null, "tour pas fini : on enchaîne");
  b.done = 1;
  assert.equal(restAfter(log({ itemId: "a", set: 1, at: 2000 }, { itemId: "b", set: 1, reps: 10, at: 3000 }), steps)?.sec, 75, "repos du bloc à la fin du tour");
  e.done = 1;
  assert.equal(restAfter(log({ itemId: "e", set: 1, reps: 8, at: 4000 }), steps), null, "pas de repos dans un bloc minuté");
  assert.equal(restLeft({ at: 0, sec: null }, 0, 10), -Infinity, "pas de repos prévu : temps écoulé");
  assert.equal(lastSet(log({ itemId: "a", at: 5 }, { itemId: "b", at: 9 }, { itemId: "c", at: 7 }))?.itemId, "b");
});

/* ================= Blocs minutés ================= */

test("EMOM : minute en cours, exercice de la minute, fin", () => {
  const start = 1_000_000;
  assert.deepEqual(emomClock(10, 2, start, start), { over: false, minute: 0, left: 60, itemIdx: 0, total: 600 });
  const c = emomClock(10, 2, start, start + 61_000);
  assert.equal(c.minute, 1);
  assert.equal(c.itemIdx, 1);
  assert.equal(Math.round(c.left), 59);
  assert.equal(emomClock(10, 2, start, start + 125_000).itemIdx, 0);
  assert.equal(emomClock(10, 2, start, start + 600_000).over, true);
  assert.equal(emomClock(10, 2, start, start - 5000).minute, 0, "horloge qui recule : pas de minute négative");
});

test("AMRAP : temps restant, tours, répétitions en plus", () => {
  const start = 5_000;
  assert.deepEqual(amrapClock(12, start, start + 60_000), { left: 660, over: false, total: 720 });
  assert.equal(amrapClock(12, start, start + 800_000).over, true);
  const a = item("a", { done: 3 }), b = item("b", { done: 2 }), c = item("c", { unit: "sec", done: 2 });
  assert.equal(amrapRounds([a, b, c]), 2);
  assert.equal(amrapRounds([]), 0);
  const extra = amrapExtra([a, item("t", { target: { kg: 12 } }), c, b], /** @type {any} */ ([{ id: "a", reps: [10, 10] }, { id: "t", reps: [8, 8] }]), 14);
  assert.deepEqual(extra, [{ itemId: "a", reps: 10 }, { itemId: "t", reps: 4, kg: 12 }], "dans l'ordre, sans dépasser le total ni toucher aux exercices au temps");
  assert.deepEqual(amrapExtra([a], [], 0), []);
  assert.deepEqual(amrapSet(item("jj", { unit: "sec" }), /** @type {any} */ ({ sec: 30 })), { itemId: "jj", sec: 30 });
  assert.deepEqual(amrapSet(item("th", { target: { kg: 12 } }), /** @type {any} */ ({ reps: [10, 10] })), { itemId: "th", reps: 10, kg: 12 });
});

test("intervalles : rattrapage après une mise en veille, pause, effort à la distance", () => {
  const cfg = { rounds: 3, workSec: 30, restSec: 60 };
  let st = ivGo(ivIdle(0), 0);
  assert.deepEqual(st, { phase: "effort", round: 1, t: 0 });
  assert.equal(ivClock(st, cfg, 10_000).left, 20);
  // Téléphone en veille 3 minutes : deux efforts terminés pendant ce temps.
  let r = ivAdvance(st, cfg, 170_000);
  assert.deepEqual(r.logs.map(l => l.round), [1, 2]);
  assert.deepEqual(r.logs.map(l => l.at), [30_000, 120_000]);
  assert.deepEqual(r.state, { phase: "recup", round: 2, t: 120_000 });
  assert.equal(ivClock(r.state, cfg, 170_000).left, 10);
  assert.deepEqual(ivAdvance(r.state, cfg, 180_000).state, { phase: "effort", round: 3, t: 180_000 }, "la récupération finie lance l'effort suivant");
  r = ivAdvance(r.state, cfg, 400_000);
  assert.deepEqual(r.logs.map(l => l.round), [3]);
  assert.equal(r.state.phase, "done");
  // Pause : le temps passé en pause ne compte pas.
  st = ivGo(ivIdle(0), 0);
  const paused = ivTogglePause(st, 10_000);
  assert.equal(ivAdvance(paused, cfg, 500_000).logs.length, 0);
  assert.equal(ivClock(paused, cfg, 500_000).left, 20);
  const resumed = ivTogglePause(paused, 50_000);
  assert.deepEqual(resumed, { phase: "effort", round: 1, t: 40_000 });
  assert.equal(ivClock(resumed, cfg, 60_000).left, 10);
  // Effort à la distance : fini à la main.
  const dist = { rounds: 2, restSec: 90 };
  const f = ivFinishEffort(ivGo(ivIdle(0), 1000), dist, 49_000);
  assert.deepEqual(f.log, { round: 1, at: 49_000, sec: 48 });
  assert.equal(f.state.phase, "recup");
  assert.equal(ivClock(ivGo(ivIdle(0), 0), dist, 12_000).left, null);
  assert.equal(ivFinishEffort(ivIdle(0), dist, 5).log, null);
  assert.equal(ivFinishEffort(ivGo(ivIdle(1), 0), dist, 30_000).state.phase, "done");
});

/* ================= Récapitulatif ================= */

test("records : on ne fête pas la mobilité ni la respiration", () => {
  const s = /** @type {any[]} */ ([
    { itemId: "a", exerciseId: "squat-goblet", set: 1, reps: 10, kg: 20, pr: true, at: 1 },
    { itemId: "a", exerciseId: "squat-goblet", set: 2, reps: 10, kg: 22, pr: true, at: 2 },
    { itemId: "b", exerciseId: "chat-vache", set: 1, reps: 10, pr: true, at: 3 },
    { itemId: "c", exerciseId: "respiration", set: 1, sec: 152, pr: true, at: 4 },
    { itemId: "d", exerciseId: "fentes-arriere", set: 1, reps: 10, kg: 8, at: 5 },
  ]);
  assert.equal(isRecord(s[0]), true);
  assert.equal(isRecord(s[2]), false);
  assert.equal(isRecord(s[3]), false);
  assert.equal(isRecord(null), false);
  assert.equal(countRecords(s), 1, "un record par exercice, comme le moteur (2 séries record au squat = un record)");
  assert.equal(countRecords(undefined), 0);
  const recs = sessionRecords(/** @type {any} */ ({ sets: s }), id => (id === "squat-goblet" ? "Squat goblet" : id));
  assert.deepEqual(recs, [{ exerciseId: "squat-goblet", name: "Squat goblet", text: "10 × 22 kg" }], "une ligne par exercice, la meilleure série");
  assert.equal(tonnage(s), 10 * 20 + 10 * 22 + 10 * 8);
});

test("horloges et arrondis", () => {
  assert.equal(minutesSince(0, 10_000), 1, "au moins 1 minute");
  assert.equal(minutesSince(0, 45 * 60_000 + 20_000), 45);
  assert.equal(clock(0), "0:00");
  assert.equal(clock(65), "1:05");
  assert.equal(clock(3725), "1:02:05");
  assert.equal(clock(-3), "0:00");
  assert.equal(snapKg(41.13), 41.25);
  assert.equal(snapKg(41.4), 41.5);
});

/* ================= Progrès ================= */

test("streakOf : semaines complètes d'affilée", () => {
  const wk = (/** @type {number} */ planned, /** @type {number} */ done) => ({ planned, done });
  assert.equal(streakOf([]), 0);
  assert.equal(streakOf([wk(3, 3), wk(3, 3), wk(3, 1)]), 2, "la semaine en cours pas encore finie ne casse pas la série");
  assert.equal(streakOf([wk(3, 3), wk(3, 3), wk(3, 3)]), 3, "la semaine en cours déjà complète compte");
  assert.equal(streakOf([wk(3, 3), wk(0, 0), wk(3, 3), wk(3, 0)]), 2, "une semaine sans séance prévue ne casse pas la série");
  assert.equal(streakOf([wk(3, 3), wk(3, 2), wk(3, 3), wk(3, 0)]), 1, "une semaine incomplète casse la série");
  assert.equal(streakOf([wk(3, 4), wk(2, 2)]), 2, "les séances en plus comptent comme complètes");
});

/* ================= Vocabulaire ================= */

const FILES = [
  "today.js", "today-parts.js", "today-follow.js", "dictation-mic.js", "readiness.js", "sessions.js", "sessions-sheets.js", "session.js", "session-run.js", "session-blocks.js",
  "session-sheets.js", "session-end.js", "session-plan.js", "session-ui.js", "progress.js", "progress-chart.js", "progress-photos.js",
].map(f => new URL(`../../src/views/student/${f}`, import.meta.url))
  .concat(["live-controls.js", "presentation.js"].map(f => new URL(`../../src/views/shared/${f}`, import.meta.url)));

/** Chaînes "…" / '…' et parties fixes des gabarits `…` (hors ${…} et hors commentaires). @param {string} src */
function literals(src) {
  /** @type {string[]} */
  const out = [];
  let i = 0;
  const n = src.length;
  /** @param {string} q */
  const str = q => { i++; let s = ""; while (i < n && src[i] !== q && src[i] !== "\n") { if (src[i] === "\\") { s += src[i + 1]; i += 2; continue; } s += src[i++]; } i++; return s; };
  /** @param {boolean} untilBrace */
  const code = untilBrace => {
    let depth = 0;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
      if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { out.push(str(c)); continue; }
      if (c === "`") { tpl(); continue; }
      if (c === "{") depth++;
      if (c === "}") { if (untilBrace && depth === 0) { i++; return; } depth--; }
      i++;
    }
  };
  const tpl = () => {
    i++;
    let s = "";
    while (i < n) {
      const c = src[i];
      if (c === "\\") { s += src[i + 1]; i += 2; continue; }
      if (c === "`") { i++; break; }
      if (c === "$" && src[i + 1] === "{") { out.push(s.replace(/<[^<>]*>/g, " ")); s = ""; i += 2; code(true); continue; }
      s += c; i++;
    }
    out.push(s.replace(/<[^<>]*>/g, " "));
  };
  code(false);
  return out;
}

test("vocabulaire du lot : aucun mot médical, pas de « coach IA », pas d'emoji, pas de « !! »", () => {
  const STRICT = /\b(trait(?:er|é|ée|és|ées|ement|ements|ons|ez|ent|e|es)?|soign\w*|guéri\w*|rééduc\w*|diagnost\w*|thérap\w*|patients?|patientes?|ordonnances?|prescri\w*)\b/i;
  const EMOJI = /\p{Extended_Pictographic}/u;
  for (const f of FILES) {
    const name = f.pathname.split("/").pop();
    for (const raw of literals(readFileSync(f, "utf8"))) {
      // « À traiter » est le nom de la file du coach (onglet), pas un mot médical.
      const t = raw.replace(/«\s*À traiter\s*»/g, "« file »");
      if (!/[a-zà-ÿ]{2,}/i.test(t)) continue;
      assert.doesNotMatch(t, STRICT, `${name} : « ${t.trim().slice(0, 80)} »`);
      assert.ok(checkVocabulary(t).ok, `${name} : « ${t.trim().slice(0, 80)} » (${checkVocabulary(t).found.join(", ")})`);
      assert.doesNotMatch(t, /coach IA|IA coach/i, name);
      assert.doesNotMatch(t, EMOJI, `${name} : emoji dans « ${t.trim().slice(0, 40)} »`);
      assert.doesNotMatch(t, /!\s*!/, name);
    }
  }
  // Textes composés par les fonctions pures.
  const composed = [
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(rpeWord), ...RPE_SIMPLE.map(r => r.label), ...FEELS.map(f => f.label), ...RIRS.map(rirWord),
    ...[0, 2, 5, 8, 10].map(painWord),
  ];
  for (const t of composed) {
    assert.ok(checkVocabulary(t).ok, t);
    assert.doesNotMatch(t, BAD, t);
  }
});
