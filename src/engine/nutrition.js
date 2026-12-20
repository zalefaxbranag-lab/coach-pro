// @ts-check
/**
 * Nutrition d'un élève, selon le mode choisi par le coach (`client.nutrition`, K6) :
 * - « aucune » : rien (pas de carte nutrition) ;
 * - « habitudes » : repas notés et habitudes, aucun chiffre ;
 * - « calories » : total du jour et moyenne des 7 derniers jours face à la cible, ni « reste », ni verdict du jour ;
 * - « macros » : cible du jour, mangé et reste (le choix du coach pour un athlète).
 * Aucune cible chiffrée n'est inventée : elle est fixée par le coach (`client.targets`), ou calculée seulement si le
 * poids (pesée de moins de 60 jours), la taille, l'âge et le sexe (F ou M) sont connus. Plancher non négociable : jamais
 * de cible sous le métabolisme de base estimé (`floorKcal`). Aucune donnée de cycle n'entre ici.
 */
import { targets } from "../domain/nutrition.js";
import { joinFr } from "../lib/format.js";
import { fmtKg, num, ageOfYear } from "./util.js";
import { scheduleOf } from "./agenda.js";
import { isNum, dn, kn, clientOf, daysOf, programFor, todayOf, isKey } from "./util.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Meal} Meal */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {'aucune'|'habitudes'|'calories'|'macros'} NutritionMode */
/**
 * Cible du jour. `protein` : null si le coach n'a fixé que les calories et qu'elle n'est pas calculable.
 * @typedef {{ kcal:number, protein:number|null, floorKcal:number, byCoach:boolean, refKg?:number }} NutritionTarget
 */
/**
 * @typedef {{ mode:NutritionMode, date:string, list:Meal[], meals:number, eaten:{kcal:number, protein:number},
 *   target:NutritionTarget|null, week:{from:string, to:string, days:number, kcalAvg:number|null, proteinAvg:number|null}|null,
 *   left:{kcal:number, protein:number}, over:number, missing:string[], why:string,
 *   kcal:number, protein:number, floorKcal:number, byCoach:boolean, estimated:boolean, refKg?:number }} DayNutrition
 * `left` et `over` (kcal au-dessus de la cible) : à n'afficher qu'en mode « macros ». `kcal`, `protein`, `floorKcal`,
 * `byCoach`, `estimated` : anciens champs (0 sans cible), gardés pour la compatibilité.
 */

/** Modes, du moins au plus chiffré. */
export const NUTRITION_MODES = Object.freeze(/** @type {NutritionMode[]} */ (["aucune", "habitudes", "calories", "macros"]));
/** Plancher absolu quand le métabolisme de base n'est pas calculable (jamais affiché comme une cible). */
const MIN_FLOOR = 1200;
/** Ce qui manque pour calculer une cible, en clair. */
const MISSING_TXT = { poids: "une pesée récente", taille: "ta taille", "âge": "ton année de naissance", sexe: "ton sexe (pour le calcul)" };

/** @param {unknown} v @returns {v is NutritionMode} */
export const isNutritionMode = v => typeof v === "string" && /** @type {string[]} */ (NUTRITION_MODES).includes(v);

/**
 * Mode nutrition de l'élève : celui du coach ; sinon l'ancien format (cible chiffrée rangée dans `nutrition`) vaut
 * « calories » ; sinon « aucune » en niveau Essentiel, « habitudes » au-delà.
 * @param {Client|null|undefined} client @returns {NutritionMode}
 */
export function nutritionModeOf(client) {
  const v = client ? /** @type {any} */ (client).nutrition : undefined;
  if (isNutritionMode(v)) return v;
  if (v && typeof v === "object" && isNum(v.kcal) && v.kcal > 0) return "calories";
  return client && client.level !== "essentiel" ? "habitudes" : "aucune";
}

/**
 * Cible fixée par le coach (`client.targets`, ou l'ancien objet `client.nutrition`), sinon null.
 * @param {Client|null|undefined} client @returns {{kcal:number, protein:number|null}|null}
 */
export function coachTargetsOf(client) {
  const c = /** @type {any} */ (client);
  const t = c && c.targets && typeof c.targets === "object" ? c.targets : c && c.nutrition && typeof c.nutrition === "object" ? c.nutrition : null;
  if (!t || !isNum(t.kcal) || t.kcal <= 0) return null;
  return { kcal: Math.round(t.kcal), protein: isNum(t.protein) && t.protein > 0 ? Math.round(t.protein) : null };
}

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
 * Ce qui manque pour calculer une cible : `"poids"`, `"taille"`, `"âge"`, `"sexe"` (liste vide : calculable).
 * @param {Client} client @param {number|undefined} kg
 */
export function missingFor(client, kg) {
  const out = [];
  if (!isNum(kg)) out.push("poids");
  if (!(isNum(client.heightCm) && client.heightCm >= 100 && client.heightCm <= 250)) out.push("taille");
  if (!(isNum(client.birthYear) && client.birthYear >= 1920 && client.birthYear <= 2015)) out.push("âge");
  if (client.sex !== "F" && client.sex !== "M") out.push("sexe");
  return out;
}

/**
 * Cible du jour d'un élève (avant les repas) : celle du coach, relevée au plancher s'il le faut, sinon le calcul ;
 * null si aucune n'est possible. `missing` : ce qui manque au calcul.
 * @param {Client} client @param {Record<string, Day>} days @param {string} today @param {{program?:Program|null}} [opts]
 * @returns {{ target:NutritionTarget|null, missing:string[], raised:boolean }}
 */
export function targetFor(client, days, today, opts = {}) {
  const kg = lastWeight(days || {}, today);
  const missing = missingFor(client, kg);
  const calc = missing.length ? null : targets({
    sex: client.sex, kg, cm: client.heightCm, age: ageOfYear(/** @type {number} */ (client.birthYear), today),
    activity: activityOf(opts.program), goal: client.goal && client.goal.type,
  });
  const coach = coachTargetsOf(client);
  if (!coach && !calc) return { target: null, missing, raised: false };
  const floorKcal = calc && isNum(calc.floorKcal) && calc.floorKcal > 0 ? calc.floorKcal : MIN_FLOOR;
  const want = coach ? coach.kcal : /** @type {{kcal:number}} */ (calc).kcal;
  /** @type {NutritionTarget} */
  const target = { kcal: Math.max(floorKcal, want), protein: coach && coach.protein !== null ? coach.protein : calc ? calc.protein : null, floorKcal, byCoach: !!coach };
  if (isNum(kg)) target.refKg = kg;
  return { target, missing, raised: want < floorKcal };
}

/**
 * Cibles de base (ancienne forme, pour les bilans et les décisions) ; null sans cible possible.
 * @param {Client} client @param {Record<string, Day>} days @param {string} today @param {{program?:Program|null}} [opts]
 * @returns {{kcal:number, protein:number, floorKcal:number, byCoach:boolean, estimated:boolean, refKg?:number}|null}
 */
export function baseTargets(client, days, today, opts = {}) {
  const { target } = targetFor(client, days, today, opts);
  if (!target) return null;
  /** @type {{kcal:number, protein:number, floorKcal:number, byCoach:boolean, estimated:boolean, refKg?:number}} */
  const out = { kcal: target.kcal, protein: target.protein || 0, floorKcal: target.floorKcal, byCoach: target.byCoach, estimated: false };
  if (isNum(target.refKg)) out.refKg = target.refKg;
  return out;
}

/** Repas valides d'une journée. @param {Day|undefined} day @returns {Meal[]} */
const mealsOf = day => (day && Array.isArray(day.meals) ? day.meals.filter(m => m && typeof m === "object") : []);
/** Total kcal et protéines d'une liste de repas. @param {Meal[]} meals */
function totalOf(meals) {
  let k = 0, p = 0;
  for (const m of meals) { if (isNum(m.kcal) && m.kcal > 0) k += m.kcal; if (isNum(m.protein) && m.protein > 0) p += m.protein; }
  return { kcal: Math.round(k), protein: Math.round(p) };
}

/**
 * Moyenne des 7 jours qui finissent la veille de `today` (jours avec au moins un repas chiffré).
 * @param {Record<string, Day>} days @param {string} today
 */
export function weekIntake(days, today) {
  const t = dn(today);
  let n = 0, k = 0, p = 0, np = 0;
  for (let d = t - 7; d <= t - 1; d++) {
    const ms = mealsOf(days[kn(d)]).filter(m => isNum(m.kcal) && m.kcal > 0);
    if (!ms.length) continue;
    const tot = totalOf(ms);
    n++; k += tot.kcal;
    if (tot.protein > 0) { p += tot.protein; np++; }
  }
  return { from: kn(t - 7), to: kn(t - 1), days: n, kcalAvg: n ? Math.round(k / n) : null, proteinAvg: np ? Math.round(p / np) : null };
}

/**
 * Nutrition d'un jour pour l'élève (et le coach), selon le mode. Deux formes d'appel :
 * `nutritionFor(world, clientId, now, date?)` ou `nutritionFor(client, days, today, { program, coachName })`.
 * Retourne null en mode « aucune » (forme monde) ; la forme interne renvoie toujours un objet.
 * @param {World|Client} a @param {any} b @param {any} c @param {any} [d]
 * @returns {DayNutrition|null}
 */
export function nutritionFor(a, b, c, d) {
  if (a && Array.isArray(/** @type {any} */ (a).clients)) {
    const w = /** @type {World} */ (a);
    const client = clientOf(w, b);
    if (!client || !isNum(c)) return null;
    const date = isKey(d) ? d : todayOf(client, c);
    const r = dayNutrition(client, daysOf(w, client.id), date, { program: programFor(w, client.id), coachName: w.coach ? w.coach.firstName : undefined });
    return r.mode === "aucune" ? null : r;
  }
  return dayNutrition(/** @type {Client} */ (a), b, c, d || {});
}

/**
 * @param {Client} client @param {Record<string, Day>} days @param {string} today
 * @param {{program?:Program|null, coachName?:string}} opts
 * @returns {DayNutrition}
 */
function dayNutrition(client, days, today, opts) {
  const D = days || {};
  const mode = nutritionModeOf(client);
  const list = mealsOf(D[today]);
  const eaten = totalOf(list);
  const numbers = mode === "calories" || mode === "macros";
  const { target, missing, raised } = numbers ? targetFor(client, D, today, opts) : { target: null, missing: [], raised: false };
  const week = mode === "calories" ? weekIntake(D, today) : null;
  const coach = opts.coachName;
  let why;
  if (mode === "aucune") why = "";
  else if (mode === "habitudes") why = coach ? `${coach} suit tes repas et tes habitudes, sans chiffres.` : "Tes repas et tes habitudes, sans chiffres.";
  else if (!target) why = `Pas encore de cible chiffrée : il manque ${joinFr(missing.map(k => /** @type {any} */ (MISSING_TXT)[k] || k))}.${coach ? ` ${coach} peut aussi la fixer.` : ""}`;
  else if (raised) why = `Cible relevée à ${num(target.kcal, 0)} kcal : c'est le plancher, ton métabolisme de base estimé.`;
  else {
    const what = mode === "macros" && target.protein ? `${num(target.kcal, 0)} kcal et ${num(target.protein, 0)} g de protéines par jour` : `${num(target.kcal, 0)} kcal par jour${mode === "calories" ? ", en moyenne sur la semaine" : ""}`;
    why = target.byCoach ? (coach ? `Cible fixée par ${coach} : ${what}.` : `Ta cible : ${what}.`) : `Cible calculée pour ${fmtKg(/** @type {number} */ (target.refKg))} et ton objectif : ${what}.`;
  }
  const macros = mode === "macros" && !!target;
  /** @type {DayNutrition} */
  const out = {
    mode, date: today, list, meals: list.length, eaten, target, week,
    left: macros && target ? { kcal: Math.max(0, target.kcal - eaten.kcal), protein: Math.max(0, (target.protein || 0) - eaten.protein) } : { kcal: 0, protein: 0 },
    over: macros && target ? Math.max(0, eaten.kcal - target.kcal) : 0,
    missing, why,
    kcal: target ? target.kcal : 0, protein: target && target.protein ? target.protein : 0, floorKcal: target ? target.floorKcal : 0,
    byCoach: !!(target && target.byCoach), estimated: false,
  };
  if (target && isNum(target.refKg)) out.refKg = target.refKg;
  return out;
}
