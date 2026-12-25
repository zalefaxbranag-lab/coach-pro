// @ts-check
/* Cycle : calculs purs pour l'écran « Mon cycle » (bande des 35 derniers jours, début des règles, d'un cycle à l'autre,
   observation personnelle, longue absence de règles). Aucune prévision d'ovulation ni de fertilité, aucune consigne :
   seulement ce que les notes de l'élève montrent. Même définition d'un début de règles que le moteur (src/engine/cycle.js) :
   un jour avec flux, précédé de deux jours sans flux. */
import { addDays, diffDays, weekday, mondayOf } from "../../lib/dates.js";
import { joinFr, plural } from "../../lib/format.js";

/** @typedef {import("../../lib/types.js").Day} Day */
/** @typedef {'aucun'|'leger'|'moyen'|'abondant'} Flow */
/**
 * @typedef {{ date: string, day: number, weekday: number, flow?: Flow, feel?: 1|2|3, period: boolean, logged: boolean,
 *   today: boolean, future: boolean, start: boolean }} StripDay
 */

export const FLOWS = /** @type {{ value: Flow, label: string }[]} */ ([
  { value: "aucun", label: "Aucun" },
  { value: "leger", label: "Léger" },
  { value: "moyen", label: "Moyen" },
  { value: "abondant", label: "Abondant" },
]);
export const FEELS = /** @type {{ value: 1|2|3, label: string, icon: string }[]} */ ([
  { value: 1, label: "Difficile", icon: "frown" },
  { value: 2, label: "Moyen", icon: "meh" },
  { value: 3, label: "Bien", icon: "smile" },
]);
/** @param {Flow|undefined} f */
export const flowLabel = f => (FLOWS.find(x => x.value === f)?.label || "");
/** @param {number|undefined} f */
export const feelLabel = f => (FEELS.find(x => x.value === f)?.label || "");

/** @param {Day|undefined} d */
const flowing = d => !!(d && d.cycle && d.cycle.flow && d.cycle.flow !== "aucun");

/**
 * Débuts de règles notés (du plus ancien au plus récent), sur tout l'historique.
 * @param {Record<string, Day>|undefined|null} days @returns {string[]}
 */
export function periodStarts(days) {
  const D = days || {};
  return Object.keys(D).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && flowing(D[k]) && !flowing(D[addDays(k, -1)]) && !flowing(D[addDays(k, -2)])).sort();
}

/**
 * Les 5 semaines (lundi → dimanche) qui finissent par la semaine en cours : 35 cases, les jours à venir sont marqués.
 * @param {Record<string, Day>|undefined|null} days @param {string} today @returns {StripDay[]}
 */
export function cycleStrip(days, today) {
  const D = days || {};
  const first = addDays(mondayOf(today), -28);
  const starts = new Set(periodStarts(D));
  /** @type {StripDay[]} */
  const out = [];
  for (let i = 0; i < 35; i++) {
    const date = addDays(first, i);
    const d = D[date];
    const cy = d && d.cycle;
    out.push({
      date, day: Number(date.slice(8, 10)), weekday: weekday(date),
      flow: cy ? cy.flow : undefined, feel: cy && cy.feel ? cy.feel : undefined,
      period: flowing(d), logged: !!cy, today: date === today, future: date > today, start: starts.has(date),
    });
  }
  return out;
}

/**
 * Séance « dure » : effort de séance noté 8/10 ou plus, ou au moins la moitié des séries notées « dur ».
 * @param {any} log
 */
export function isHardSession(log) {
  if (!log || log.status !== "faite") return false;
  if (typeof log.rpe === "number" && log.rpe >= 8) return true;
  const felt = (Array.isArray(log.sets) ? log.sets : []).filter((/** @type {any} */ s) => s && s.feel);
  if (felt.length < 2) return false;
  return felt.filter((/** @type {any} */ s) => s.feel === "dur").length / felt.length >= 0.5;
}

/**
 * Observation personnelle, seulement après au moins deux débuts de règles notés. Jamais une consigne.
 * - `pattern: 'dur_avant'` : les séances notées « dur » tombent plus souvent dans les 3 jours avant les règles ;
 * - `pattern: 'energie_regles'` : l'énergie notée le matin est plus basse pendant les règles ;
 * - `pattern: 'aucun'` : rien de net pour l'instant.
 * @param {Record<string, Day>|undefined|null} days @param {string} today
 * @returns {{ cycles: number, pattern: 'dur_avant'|'energie_regles'|'aucun', text: string } | null}
 */
export function cycleObservation(days, today) {
  const D = days || {};
  const starts = periodStarts(D).filter(s => s <= today);
  if (starts.length < 2) return null;
  const first = addDays(starts[0], -3);
  const pre = new Set();
  for (const s of starts) for (let i = 1; i <= 3; i++) pre.add(addDays(s, -i));
  let preN = 0, preHard = 0, otherN = 0, otherHard = 0;
  /** @type {number[]} */
  const eIn = [];
  /** @type {number[]} */
  const eOut = [];
  for (const k of Object.keys(D)) {
    if (k < first || k > today) continue;
    const d = D[k];
    for (const l of Array.isArray(d.sessions) ? d.sessions : []) {
      if (!l || l.status !== "faite") continue;
      const hard = isHardSession(l);
      if (pre.has(k)) { preN++; if (hard) preHard++; } else { otherN++; if (hard) otherHard++; }
    }
    const e = d.readiness && d.readiness.energy;
    if (typeof e === "number" && e >= 1 && e <= 3) (flowing(d) ? eIn : eOut).push(e);
  }
  const cycles = starts.length;
  const preRate = preN ? preHard / preN : 0, otherRate = otherN ? otherHard / otherN : 0;
  if (preHard >= 2 && preRate >= 0.5 && preRate >= 2 * otherRate) {
    return { cycles, pattern: "dur_avant", text: "Tes séances notées « dur » tombent plus souvent dans les 3 jours avant tes règles." };
  }
  const avg = (/** @type {number[]} */ a) => a.reduce((s, x) => s + x, 0) / a.length;
  if (eIn.length >= 3 && eOut.length >= 5 && avg(eOut) - avg(eIn) >= 0.4) {
    return { cycles, pattern: "energie_regles", text: "Pendant tes règles, ton énergie notée le matin est souvent plus basse." };
  }
  return { cycles, pattern: "aucun", text: "Pas de lien net, pour l'instant, entre ton cycle et la difficulté de tes séances." };
}

/**
 * Jours depuis le dernier début de règles noté (tout l'historique) ; null si aucun.
 * @param {Record<string, Day>|undefined|null} days @param {string} today
 */
export function daysSinceLastPeriod(days, today) {
  const starts = periodStarts(days).filter(s => s <= today);
  if (!starts.length) return null;
  return diffDays(starts[starts.length - 1], today);
}

/**
 * Note douce : cycle déclaré régulier, mais aucune règle notée depuis plus de 90 jours.
 * @param {{enabled?: boolean, regular?: boolean}|undefined|null} cycle @param {Record<string, Day>|undefined|null} days @param {string} today
 */
export function longGap(cycle, days, today) {
  if (!cycle || !cycle.enabled || !cycle.regular) return false;
  const n = daysSinceLastPeriod(days, today);
  return n !== null && n > 90;
}

/**
 * D'un cycle à l'autre : pour chaque jour du cycle, comment l'élève s'est senti (moyenne de ses notes), et ses séances faites ce jour-là.
 * hard : jours notés « Difficile » au moins deux fois, et au moins une fois sur deux ; period : règles notées ce jour-là, au moins une fois sur deux.
 * @typedef {{ day: number, n: number, feel: number, bad: number, sessions: number, period: boolean, hard: boolean }} CurveDay
 * @typedef {{ days: CurveDay[], cycles: number, hard: number[], noted: number }} CycleCurve
 */
/**
 * @param {Record<string, Day>|undefined|null} days @param {string} today @param {number} [avg] durée moyenne du cycle (28 sinon)
 * @returns {CycleCurve|null} null : aucun début de règles noté
 */
export function cycleCurve(days, today, avg = 28) {
  const D = days || {}, starts = periodStarts(D).filter(s => s <= today);
  if (!starts.length) return null;
  const len = Math.min(40, Math.max(21, Math.round(avg)));
  const at = Array.from({ length: len }, () => ({ n: 0, sum: 0, bad: 0, sessions: 0, seen: 0, flow: 0 }));
  starts.forEach((s, i) => {
    const end = starts[i + 1] ? addDays(starts[i + 1], -1) : today;
    for (let k = 0; k < len; k++) {
      const date = addDays(s, k), d = D[date];
      if (date > end) break;
      at[k].seen++;
      if (flowing(d)) at[k].flow++;
      if (d && d.cycle && d.cycle.feel) { at[k].n++; at[k].sum += d.cycle.feel; if (d.cycle.feel === 1) at[k].bad++; }
      if (d && Array.isArray(d.sessions) && d.sessions.some((/** @type {any} */ l) => l && l.status === "faite")) at[k].sessions++;
    }
  });
  const out = at.map((x, i) => ({ day: i + 1, n: x.n, feel: x.n ? x.sum / x.n : 0, bad: x.bad, sessions: x.sessions, period: x.flow > 0 && x.flow * 2 >= x.seen, hard: x.bad >= 2 && x.bad * 2 >= x.n }));
  return { days: out, cycles: starts.length, hard: out.filter(x => x.hard).map(x => x.day), noted: out.reduce((t, x) => t + x.n, 0) };
}

/** Jours qui se suivent dits d'un bloc : « 1 et 2 », « 1 à 3 », « 1, 2 et 26 ». @param {readonly number[]} l */
const spanOf = l => (l.length > 2 && l[l.length - 1] - l[0] === l.length - 1 ? `${l[0]} à ${l[l.length - 1]}` : joinFr(l.map(String)));

/**
 * Ce que la courbe dit, en une phrase, et sur quoi elle s'appuie. `coach` : dite à son coach. @param {CycleCurve} c @param {boolean} [coach] @returns {{ title: string, sub: string }}
 */
export function curveSaid(c, coach = false) {
  const on = `D'après ${plural(c.cycles, "cycle noté", "cycles notés")}.`;
  if (c.hard.length) return { title: c.hard.length > 1 ? `${coach ? "Ses" : "Tes"} jours ${spanOf(c.hard)} sont souvent les plus durs.` : `${coach ? "Son" : "Ton"} jour ${c.hard[0]} est souvent le plus dur.`, sub: on };
  if (c.cycles < 2 || c.noted < 6) return coach ? { title: "La courbe se dessine avec ses notes.", sub: "Encore quelques jours notés, et tu verras lesquels sont plus durs." } : { title: "La courbe se dessine avec tes notes.", sub: "Note ton ressenti quelques jours par cycle : tu verras lesquels sont plus durs." };
  return { title: "Aucun jour n'est plus dur que les autres.", sub: on };
}
