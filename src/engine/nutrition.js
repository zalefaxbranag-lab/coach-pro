// @ts-check
/**
 * Cibles nutrition du jour (niveaux Complet et Expert) : calories, protéines, ce qui est mangé et ce qui reste.
 * Plancher non négociable : jamais de cible sous le métabolisme de base estimé (`floorKcal`), même si le coach en
 * a fixé une plus basse. Aucune donnée de cycle n'entre ici.
 */
import { targets } from "../domain/nutrition.js";
import { fmtKg, num } from "./util.js";
import { scheduleOf } from "./agenda.js";
import { isNum, dn, kn, ageAt } from "./util.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/**
 * @typedef {{ kcal:number, protein:number, floorKcal:number, eaten:{kcal:number, protein:number},
 *   left:{kcal:number, protein:number}, over:number, why:string, meals:number, byCoach:boolean, estimated:boolean,
 *   refKg?:number }} DayNutrition
 */

/** Dernière pesée connue au plus tard ce jour-là (60 jours en arrière). @param {Record<string, Day>} days @param {string} today */
export function lastWeight(days, today) {
  const t = dn(today);
  for (let d = t; d >= t - 60; d--) {
    const w = days[kn(d)] && days[kn(d)].weight;
    if (w && isNum(w.kg) && w.kg > 0) return w.kg;
  }
  return undefined;
}

/** Niveau d'activité déduit du rythme du programme. @param {Program|null|undefined} program @returns {'faible'|'moyenne'|'haute'} */
export function activityOf(program) {
  const sc = scheduleOf(program);
  const n = sc.mode === "fixe" ? sc.days.length : sc.perWeek;
  return n <= 2 ? "faible" : n >= 5 ? "haute" : "moyenne";
}

/**
 * Cibles de base d'un élève (avant repas du jour) : calories, protéines et plancher.
 * @param {Client} client @param {Record<string, Day>} days @param {string} today @param {{program?:Program|null}} [opts]
 * @returns {{kcal:number, protein:number, floorKcal:number, byCoach:boolean, estimated:boolean, refKg?:number}}
 */
export function baseTargets(client, days, today, opts = {}) {
  const w = lastWeight(days || {}, today);
  const t = targets({
    sex: client.sex, kg: w, cm: client.heightCm, age: ageAt(client, today), activity: activityOf(opts.program), goal: client.goal && client.goal.type,
  });
  const floorKcal = isNum(t.floorKcal) && t.floorKcal > 0 ? t.floorKcal : 1200;
  const set = client.nutrition;
  const byCoach = !!(set && isNum(set.kcal) && set.kcal > 0);
  const kcal = Math.max(floorKcal, byCoach ? Math.round(set.kcal) : t.kcal);
  const protein = set && isNum(set.protein) && set.protein > 0 ? Math.round(set.protein) : t.protein;
  /** @type {{kcal:number, protein:number, floorKcal:number, byCoach:boolean, estimated:boolean, refKg?:number}} */
  const out = { kcal, protein, floorKcal, byCoach, estimated: !isNum(w) };
  if (isNum(w)) out.refKg = w;
  return out;
}

/**
 * Nutrition du jour : cibles, mangé, reste. `why` dit toujours d'où viennent les chiffres.
 * @param {Client} client @param {Record<string, Day>} days @param {string} today
 * @param {{program?:Program|null, coachName?:string}} [opts]  coachName : qui a fixé les cibles (sans lui : « Tes cibles du jour »)
 * @returns {DayNutrition}
 */
export function nutritionFor(client, days, today, opts = {}) {
  const D = days || {};
  const b = baseTargets(client, D, today, opts);
  const meals = (D[today] && Array.isArray(D[today].meals) ? D[today].meals : []).filter(m => m && typeof m === "object");
  let ek = 0, ep = 0;
  for (const m of meals) { if (isNum(m.kcal) && m.kcal > 0) ek += m.kcal; if (isNum(m.protein) && m.protein > 0) ep += m.protein; }
  ek = Math.round(ek); ep = Math.round(ep);
  const floorTxt = `Jamais sous ${num(b.floorKcal, 0)} kcal : c'est ton métabolisme de base estimé.`;
  let why;
  if (b.byCoach) why = opts.coachName ? `Cibles fixées par ${opts.coachName}. ${floorTxt}` : `Tes cibles du jour. ${floorTxt}`;
  else if (b.estimated) why = `Cibles estimées sans pesée récente : pèse-toi pour les affiner. ${floorTxt}`;
  else why = `Cibles calculées pour ${fmtKg(/** @type {number} */ (b.refKg))} et ton objectif. ${floorTxt}`;
  if (client.nutrition && isNum(client.nutrition.kcal) && client.nutrition.kcal < b.floorKcal) why = `Cible relevée à ${num(b.floorKcal, 0)} kcal : c'est le plancher, ton métabolisme de base estimé.`;
  /** @type {DayNutrition} */
  const out = {
    kcal: b.kcal, protein: b.protein, floorKcal: b.floorKcal, eaten: { kcal: ek, protein: ep },
    left: { kcal: Math.max(0, b.kcal - ek), protein: Math.max(0, b.protein - ep) }, over: Math.max(0, ek - b.kcal),
    why, meals: meals.length, byCoach: b.byCoach, estimated: b.estimated,
  };
  if (isNum(b.refKg)) out.refKg = b.refKg;
  return out;
}
