// @ts-check
/* Cycle : calculs purs pour l'écran « Mon cycle » (bande des 35 derniers jours, début des règles, observation
   personnelle, longue absence de règles). Aucune prévision d'ovulation ni de fertilité, aucune consigne : seulement
   ce que les notes de l'élève montrent. Même définition d'un début de règles que le moteur (src/engine/cycle.js) :
   un jour avec flux, précédé de deux jours sans flux. */
import { addDays, diffDays, weekday, mondayOf } from "../../lib/dates.js";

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
