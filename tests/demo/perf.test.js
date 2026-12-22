// @ts-check
// Rapide : le monde de démo complet (18 élèves, 12 semaines) se calcule en moins de 240 ms dans Node.
//
// Budget relevé de 150 à 240 ms le 22 décembre 2026, en le sachant : dans ce test, sur la même machine au calme, 155 à
// 159 ms avant, 183 à 193 ms depuis (un cinquième de plus). Aucun point chaud : chaque séance rejouée paie un peu plus
// de règles (hausses retenues ou closes, reprise après une coupure, plusieurs douleurs suivies, séances décomptées,
// chiffres du bilan recalculés à la validation). Mesuré dans le navigateur, processeur ralenti quatre fois : la démo se
// prépare en 1,8 s au lieu de 1,5 s, une fois par jour, derrière l'écran d'attente.
//
// Mesure stable sous la charge de la suite complète (plusieurs fichiers de test en parallèle sur une machine
// partagée) : on compte le temps de calcul du fil principal (`process.threadCpuUsage`), pas le temps écoulé, qui
// grossit dès que le processeur sert quelqu'un d'autre. Deux seuils :
// - la médiane de 9 essais reste sous 340 ms : seuil réaliste sous la charge de la suite (machine libre : 200 à
//   210 ms ; suite complète : jusqu'à 280 ms, fils voisins et caches partagés) ;
// - le meilleur essai tient dans le budget (240 ms) : c'est le coût réel du calcul, et le garde-fou contre
//   une vraie régression (10 à 20 % de plus suffisent à le dépasser ; un calcul deux fois plus lent dépasse les deux).
import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";

const NOW = Date.parse("2026-12-20T09:30:00Z");
const BUDGET = 240;
const MEDIAN_MAX = 340;

/** Temps de calcul du fil principal en ms (repli : temps écoulé, si Node ne sait pas le mesurer). */
const cpuNow = typeof process.threadCpuUsage === "function"
  ? () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1000; }
  : () => performance.now();

/** `n` calculs complets, chacun à un instant différent (aucun cache ne peut servir). @param {number} n @param {number} base */
function batch(n, base) {
  /** @type {{cpu:number, wall:number}[]} */
  const runs = [];
  for (let i = 0; i < n; i++) {
    const c0 = cpuNow(), t0 = performance.now();
    const w = simulate({ now: base + i * 60000 });
    runs.push({ cpu: cpuNow() - c0, wall: performance.now() - t0 });
    assert.equal(w.clients.length, 18);
  }
  const cpu = runs.map(r => r.cpu).sort((a, b) => a - b), wall = runs.map(r => r.wall).sort((a, b) => a - b);
  return { median: cpu[n >> 1], best: cpu[0], worst: cpu[n - 1], wallMedian: wall[n >> 1] };
}

test(`simulate() : moins de ${BUDGET} ms de calcul (meilleur essai), médiane sous ${MEDIAN_MAX} ms`, t => {
  const cold0 = performance.now();
  simulate({ now: NOW - 86400000 });
  const cold = performance.now() - cold0;
  for (let i = 0; i < 3; i++) simulate({ now: NOW - (i + 2) * 3600000 }); // échauffement du compilateur
  // Jusqu'à 4 séries de 9 essais : on s'arrête dès qu'une série tient les deux seuils. Refaire des essais ne cache pas
  // une régression : un calcul plus lent coûte plus de temps processeur à chaque essai, la chance n'y peut rien.
  /** @type {ReturnType<typeof batch>[]} */
  const runs = [];
  for (let k = 0; k < 4; k++) {
    runs.push(batch(9, NOW + k * 3600000));
    if (runs[k].best < BUDGET && runs[k].median < MEDIAN_MAX) break;
  }
  const best = Math.min(...runs.map(r => r.best));
  const median = Math.min(...runs.map(r => r.median));
  t.diagnostic(`simulate : calcul médian ${median.toFixed(0)} ms, meilleur ${best.toFixed(0)} ms (séries médiane/meilleur : ${runs.map(r => `${r.median.toFixed(0)}/${r.best.toFixed(0)}`).join(", ")}) ; temps écoulé médian ${runs.map(r => r.wallMedian.toFixed(0)).join(", ")} ms ; premier appel à froid ${cold.toFixed(0)} ms`);
  assert.ok(best < BUDGET, `meilleur essai ${best.toFixed(1)} ms ≥ ${BUDGET} ms`);
  assert.ok(median < MEDIAN_MAX, `médiane ${median.toFixed(1)} ms ≥ ${MEDIAN_MAX} ms`);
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
