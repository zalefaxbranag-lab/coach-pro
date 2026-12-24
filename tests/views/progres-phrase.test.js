// La phrase forte de Progrès (src/views/student/progress-said.js) : une seule, et elle dit vrai. Pur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { progressSaid } from "../../src/views/student/progress-said.js";
import { addDays } from "../../src/lib/dates.js";
import { kg } from "../../src/lib/format.js";

const TODAY = "2026-12-21", NB = "\u00a0";
/** @param {import("../../src/views/student/progress-said.js").Said} s */
const say = s => `${s.lead}${s.big}${s.tail}`;
/** Des séances, une par jour donné : [date, [exercice, valeurs], …]. @param {[string, ...[string, any][]][]} list */
const daysOf = list => Object.fromEntries(list.map(([date, ...ex], i) => [date, { date, sessions: [{ id: `s${i}`, status: "faite", startedAt: 1, endedAt: 2,
  sets: ex.map(([exerciseId, v], k) => ({ exerciseId, itemId: `i${k}`, set: 1, ...v })) }] }]));
/** Le même exercice, d'une valeur à l'autre, une fois par semaine. @param {string} id @param {any[]} vals @param {string} [last] */
const weekly = (id, vals, last = "2026-12-18") => vals.map((v, i) => /** @type {[string, [string, any]]} */ ([addDays(last, -7 * (vals.length - 1 - i)), [id, v]]));

test("0 ou 1 séance : quand les progrès arrivent, jamais un chiffre", () => {
  assert.equal(say(progressSaid({ days: {}, today: TODAY })), "Tes premiers progrès arrivent après 2 séances.");
  assert.equal(say(progressSaid({ days: daysOf([["2026-12-18", ["squat-goblet", { reps: 10, kg: 10 }]]]), today: TODAY })), "Encore une séance, et tes premiers progrès arrivent.");
});

test("plus lourd : la moyenne des exercices suivis, depuis le bon mois, et l'exemple vient des mêmes chiffres", () => {
  const vals = [10, 10, 11, 11, 11, 12, 12, 12].map(kg => ({ reps: 10, kg }));
  const s = progressSaid({ days: daysOf(weekly("squat-goblet", vals)), today: TODAY });
  assert.equal(say(s), `Tu portes 20${NB}% plus lourd qu'en octobre.`);
  assert.equal(s.sub, "", "un seul exercice : pas de « en moyenne »");
  assert.deepEqual({ from: s.gain?.from, to: s.gain?.to, since: s.gain?.since }, { from: kg(10), to: kg(12), since: "octobre" });
  assert.ok(Math.abs((s.gain?.share || 0) - 10 / 12) < 1e-9, "la barre d'avant est à l'échelle");
});

test("un jour plus léger n'efface pas un progrès, mais un vrai recul n'est jamais dit « plus lourd »", () => {
  const w = (/** @type {number[]} */ kgs) => progressSaid({ days: daysOf(weekly("squat-goblet", kgs.map(kg => ({ reps: 10, kg })))), today: TODAY });
  assert.equal(w([10, 10, 12, 12, 8]).kind, "poids");
  const down = w([12, 12, 10, 10, 10]);
  assert.notEqual(down.kind, "poids");
  assert.doesNotMatch(say(down), /plus|gagn/);
});

test("au poids du corps : des répétitions ; au chrono : des secondes", () => {
  const r = progressSaid({ days: daysOf(weekly("pompes", [8, 9, 11, 13].map(reps => ({ reps })))), today: TODAY });
  assert.equal(say(r), "Tu fais 5 répétitions de plus qu'en novembre.");
  const s = progressSaid({ days: daysOf(weekly("gainage-planche", [30, 35, 40, 45].map(sec => ({ sec })))), today: TODAY });
  assert.match(say(s), /^Tu tiens 15\s?s de plus qu'en novembre\.$/);
});

test("trop tôt, trop vieux ou grossesse : pas de comparaison de charges", () => {
  const twice = daysOf(weekly("squat-goblet", [{ reps: 10, kg: 10 }, { reps: 10, kg: 14 }]));
  assert.notEqual(progressSaid({ days: twice, today: TODAY }).kind, "poids", "2 fois : trop peu");
  const old = daysOf(weekly("squat-goblet", [10, 12, 14, 16].map(kg => ({ reps: 10, kg })), "2026-10-30"));
  const s = progressSaid({ days: old, today: TODAY });
  assert.equal(say(s), "Ta dernière séance date du 30 oct.", "sans séance depuis longtemps : la dernière, sans reproche");
  assert.equal(s.sub, "Tu reprends quand tu veux.");
  const good = daysOf(weekly("squat-goblet", [10, 12, 14, 16].map(kg => ({ reps: 10, kg }))));
  assert.equal(progressSaid({ days: good, today: TODAY }).kind, "poids");
  assert.notEqual(progressSaid({ days: good, today: TODAY, gentle: true }).kind, "poids");
});

test("rien qui monte : ce qui a été fait, sur les 4 dernières semaines finies", () => {
  const flat = daysOf(weekly("squat-goblet", [10, 10, 10, 10].map(kg => ({ reps: 10, kg }))));
  const adherence = [{ planned: 3, done: 3 }, { planned: 3, done: 2 }, { planned: 3, done: 3 }, { planned: 3, done: 2 }, { planned: 3, done: 3 }, { planned: 3, done: 1 }];
  const s = progressSaid({ days: flat, today: TODAY, adherence });
  assert.equal(say(s), "Tu as fait 10 séances en 4 semaines.", "la semaine en cours ne compte pas pour une entière");
  assert.equal(s.sub, "Sur 12 prévues.");
  assert.equal(say(progressSaid({ days: flat, today: TODAY })), "Déjà 4 séances depuis novembre.");
});
