// @ts-check
// Rapide : préparer la démo complète (18 élèves, 12 semaines) coûte au plus 3,6 fois un travail étalon, mesuré au même moment.
//
// Pourquoi un étalon et plus un nombre de millisecondes : la même version prenait 185 ms un jour et 250 ms le lendemain sur la même
// machine (partagée, plus ou moins chargée). Un budget en millisecondes accusait l'app quand c'était la machine. L'étalon fait le même
// genre de travail (copier des jours, ajouter des séries, trier, lire du texte), juste avant chaque essai : si la machine ralentit, les
// deux ralentissent. Le 22 décembre 2026, quinze essais sur trois versions : de 2,7 à 3,25 ; un calcul un quart plus lent dépasse 3,6.
// Dans le navigateur, processeur ralenti quatre fois, la démo se prépare en 1,8 s, une fois par jour, derrière l'écran d'attente.
//
// On compte le temps de calcul du fil principal (`process.threadCpuUsage`), pas le temps écoulé, qui grossit dès que le processeur sert
// quelqu'un d'autre (la suite complète lance plusieurs fichiers de test en parallèle).
import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";

const NOW = Date.parse("2026-12-20T09:30:00Z");
/** Combien de fois l'étalon, au plus : le meilleur essai, et l'essai du milieu. */
const BEST_MAX = 3.6, MEDIAN_MAX = 3.9;

/** Temps de calcul du fil principal en ms (repli : temps écoulé, si Node ne sait pas le mesurer). */
const cpuNow = typeof process.threadCpuUsage === "function"
  ? () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1000; }
  : () => performance.now();

/** L'étalon : des jours recopiés à chaque série, comme le moteur, puis relus. Il ne change jamais : c'est la règle graduée. */
function yardstick() {
  /** @type {Record<string, { date: string, sets: { reps: number, kg: number, at: number }[], note: string }>} */
  let days = {};
  let n = 0;
  for (let i = 0; i < 5200; i++) {
    const m = i % 12, key = `2026-${m < 9 ? "0" : ""}${m + 1}-${(i % 13) + 10}`, day = days[key] || { date: key, sets: [], note: "" };
    const sets = day.sets.length > 11 ? day.sets.slice(1) : day.sets;
    days = { ...days, [key]: { ...day, sets: [...sets, { reps: 5 + (i % 9), kg: 20 + (i % 61) / 2, at: i }], note: `série ${i} · ${key}` } };
    if (i % 26 === 0) for (const k of Object.keys(days).sort()) for (const x of days[k].sets.filter(y => y.kg > 30)) n += x.reps * x.kg + (/\b1\d\b/.test(days[k].note) ? 1 : 0);
  }
  return n;
}
/** @param {() => unknown} fn */
const cost = fn => { const c = cpuNow(); fn(); return cpuNow() - c; };
const sorted = (/** @type {number[]} */ l) => [...l].sort((a, b) => a - b);

/** `n` calculs complets, chacun à un instant différent (aucun cache ne peut servir), l'étalon juste avant. @param {number} n @param {number} base */
function batch(n, base) {
  /** @type {number[]} */
  const demo = [], ruler = [];
  for (let i = 0; i < n; i++) {
    ruler.push(cost(yardstick));
    demo.push(cost(() => assert.equal(simulate({ now: base + i * 60000 }).clients.length, 18)));
  }
  const d = sorted(demo), r = sorted(ruler);
  return { best: d[0] / r[0], median: d[n >> 1] / r[n >> 1], ms: d[0], ruler: r[0] };
}

test(`simulate() : au plus ${BEST_MAX} fois l'étalon (meilleur essai), ${MEDIAN_MAX} fois (essai du milieu)`, t => {
  const cold0 = performance.now();
  simulate({ now: NOW - 86400000 });
  const cold = performance.now() - cold0;
  for (let i = 0; i < 3; i++) { simulate({ now: NOW - (i + 2) * 3600000 }); yardstick(); } // échauffement du compilateur
  // Jusqu'à 4 séries de 9 essais : on s'arrête dès qu'une série tient les deux seuils. Refaire des essais ne cache pas
  // une régression : un calcul plus lent coûte plus de temps processeur à chaque essai, la chance n'y peut rien.
  /** @type {ReturnType<typeof batch>[]} */
  const runs = [];
  for (let k = 0; k < 4; k++) {
    runs.push(batch(9, NOW + k * 3600000));
    if (runs[k].best < BEST_MAX && runs[k].median < MEDIAN_MAX) break;
  }
  const best = Math.min(...runs.map(r => r.best)), median = Math.min(...runs.map(r => r.median));
  t.diagnostic(`simulate : ${best.toFixed(2)} fois l'étalon au mieux, ${median.toFixed(2)} au milieu (${runs.map(r => `${r.ms.toFixed(0)} ms pour ${r.ruler.toFixed(0)}`).join(", ")}) ; premier appel à froid ${cold.toFixed(0)} ms`);
  assert.ok(best < BEST_MAX, `meilleur essai : ${best.toFixed(2)} fois l'étalon, ${BEST_MAX} au plus`);
  assert.ok(median < MEDIAN_MAX, `essai du milieu : ${median.toFixed(2)} fois l'étalon, ${MEDIAN_MAX} au plus`);
});

test("file du coach, 18 fiches et 18 plans du jour : quelques millisecondes", t => {
  const w = simulate({ now: NOW });
  E.queue(w, NOW);
  const c0 = cpuNow();
  for (let i = 0; i < 5; i++) {
    const now = NOW + i * 1000;
    E.queue(w, now);
    E.allClear(w, now);
    for (const c of w.clients) { E.clientState(w, c.id, now); E.todayFor(w, c.id, now); }
  }
  const per = (cpuNow() - c0) / 5;
  t.diagnostic(`file + 18 fiches + 18 plans du jour : ${per.toFixed(1)} ms`);
  assert.ok(per < 100, `${per.toFixed(1)} ms`);
});
