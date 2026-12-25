// @ts-check
/**
 * Ce que l'élève a fait travailler, et ce qu'un programme fait travailler : des séries par zone du corps (domain/muscles.js), pour la carte
 * du corps. Les séries d'échauffement et de mobilité ne comptent pas ; le cardio se dit à part, en minutes. Pur.
 */
import { musclesOf, MUSCLES, THE_MUSCLE } from "../domain/muscles.js";
import { getExercise } from "../domain/exercises.js";
import { joinFr } from "../lib/format.js";
import { warmItemIds, isWarmBlock } from "./session.js";
import { freeOf } from "./metrics.js";
import { clientOf, daysOf, programFor, todayOf, visitsOf, countsForAgenda, setsOf, isNum, dn, kn } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../domain/muscles.js").Muscle} Muscle */
/** @typedef {{ list:{ id:Muscle, name:string, sets:number, share:number }[], share:Record<string, number>, total:number, cardio:number }} Work
 *   `list` : du plus au moins travaillé, sans les zones à zéro ; `share` : 0 à 1, par rapport à la première ; `cardio` : minutes */

const ORDER = /** @type {Muscle[]} */ (Object.keys(MUSCLES));

/** @param {Record<string, number>} sets @param {number} sec @returns {Work} */
function work(sets, sec) {
  const max = Math.max(0, ...Object.values(sets));
  const list = ORDER.filter(id => sets[id] > 0).map(id => ({ id, name: MUSCLES[id], sets: Math.round(sets[id]), share: sets[id] / max })).filter(x => x.sets > 0).sort((a, b) => b.share - a.share);
  return { list, share: Object.fromEntries(list.map(x => [x.id, x.share])), total: list.reduce((n, x) => n + x.sets, 0), cardio: Math.round(sec / 60) };
}

/** Ajoute `n` séries d'un exercice (ou ses secondes de cardio). @param {Record<string, number>} sets @param {string} exerciseId @param {number} n */
const add = (sets, exerciseId, n) => { for (const [m, part] of musclesOf(exerciseId)) sets[m] = (sets[m] || 0) + n * part; };
/** @param {string} exerciseId */
const isCardio = exerciseId => getExercise(exerciseId)?.region === "cardio";

/** Ce que l'élève a travaillé ces `days` derniers jours (hors programme compris). @param {World} world @param {string} clientId @param {number} now @param {number} [days] @returns {Work} */
export function muscleWork(world, clientId, now, days = 28) {
  const c = clientOf(world, clientId), all = c ? daysOf(world, clientId) || {} : {}, end = c ? dn(todayOf(c, now)) : 0;
  const sessions = c ? (programFor(world, clientId)?.sessions || []) : [];
  /** @type {Record<string, number>} */
  const sets = {};
  let sec = 0;
  for (let d = end - days + 1; c && d <= end; d++) {
    const day = all[kn(d)];
    if (!day) continue;
    /** @param {any} s */
    const one = s => { if (isCardio(s.exerciseId) && isNum(s.sec)) sec += s.sec; add(sets, s.exerciseId, 1); };
    for (const l of visitsOf(day)) {
      if (!countsForAgenda(l) && l.status !== "en_cours") continue;
      const warm = new Set([...(Array.isArray(l.warm) ? l.warm : []), ...warmItemIds(sessions.find(s => s && s.id === l.sessionId))]);
      for (const s of setsOf(l)) if (!warm.has(s.itemId)) one(s);
    }
    for (const f of freeOf(day)) for (const s of f.sets) if (s) one({ ...s, exerciseId: f.exerciseId });
  }
  return work(sets, sec);
}

/** Ce qu'un programme fait travailler en une semaine ordinaire : chaque séance une fois, ou autant de fois qu'elle revient. @param {Program|null|undefined} program @returns {Work} */
export function programMuscles(program) {
  const sessions = (program && Array.isArray(program.sessions) ? program.sessions : []).filter(s => s && Array.isArray(s.blocks));
  const sc = program && program.schedule, perWeek = !sc ? sessions.length : sc.mode === "souple" ? sc.perWeek : sc.days.length;
  const times = sessions.length ? Math.max(1, perWeek || 0) / sessions.length : 0;
  /** @type {Record<string, number>} */
  const sets = {};
  let sec = 0;
  for (const s of sessions) for (const b of s.blocks) {
    if (!b || isWarmBlock(b.type) || !Array.isArray(b.items)) continue;
    const rounds = isNum(b.rounds) && b.rounds > 0 ? b.rounds : 0;
    for (const it of b.items) {
      if (!it || !it.exerciseId) continue;
      const n = rounds || (isNum(it.sets) && it.sets > 0 ? it.sets : 1);
      if (isCardio(it.exerciseId)) sec += (isNum(it.sec) ? it.sec : 0) * n * times;
      add(sets, it.exerciseId, n * times);
    }
  }
  return work(sets, sec);
}

/** « Surtout l'avant des cuisses et le dos. », « Tout le corps, bien réparti. » ; "" quand il n'y a pas assez à dire. @param {Work} m */
export function muscleSaid(m) {
  if (m.total < 6) return "";
  const high = m.list.filter(x => x.share >= .6);
  return high.length >= 6 ? "Tout le corps, bien réparti." : `Surtout ${joinFr(high.slice(0, 3).map(x => THE_MUSCLE[x.id]))}.`;
}

/** Pour le coach : les grandes zones presque absentes (« Presque rien pour la poitrine et le ventre. »), jamais dites à l'élève. @param {Work} m */
export function musclesMissing(m) {
  const low = m.total < 12 ? [] : ORDER.filter(id => id !== "mollets" && id !== "bras" && (m.share[id] || 0) < .15);
  return low.length && low.length <= 3 ? `Presque rien pour ${joinFr(low.map(id => THE_MUSCLE[id]))}.` : "";
}
