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
import { targets, parseMeal } from "../domain/nutrition.js";
import { joinFr } from "../lib/format.js";
import { partsIn } from "../lib/dates.js";
import { fmtKg, num, ageOfYear } from "./util.js";
import { scheduleOf } from "./agenda.js";
import { isNum, dn, kn, clientOf, daysOf, programFor, todayOf, isKey, DEFAULT_TZ } from "./util.js";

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
 *   left:{kcal:number, protein:number}, over:number, missing:string[], why:string, shared:boolean|null,
 *   kcal:number, protein:number, floorKcal:number, byCoach:boolean, estimated:boolean, refKg?:number }} DayNutrition
 * `left` et `over` (kcal au-dessus de la cible) : à n'afficher qu'en mode « macros ». `shared` : le coach voit-il les
 * repas (partage « nutrition » de l'élève) ? null sans coach. `kcal`, `protein`, `floorKcal`, `byCoach`, `estimated` :
 * anciens champs (0 sans cible), gardés pour la compatibilité.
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
  // Le coach ne voit les repas que si l'élève les partage (EQ-09) : jamais « Léa suit tes repas » sans ce partage.
  const shared = coach ? !!(client.consent && client.consent.nutrition === true) : null;
  let why;
  if (mode === "aucune") why = "";
  else if (mode === "habitudes") why = !coach ? "Tes repas et tes habitudes, sans chiffres." : shared ? `${coach} voit tes repas, sans chiffres.` : `Tes repas, sans chiffres. ${coach} ne les voit pas : c'est pour toi.`;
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
    missing, why, shared,
    kcal: target ? target.kcal : 0, protein: target && target.protein ? target.protein : 0, floorKcal: target ? target.floorKcal : 0,
    byCoach: !!(target && target.byCoach), estimated: false,
  };
  if (target && isNum(target.refKg)) out.refKg = target.refKg;
  return out;
}

/* ================= Repas écrits à la main (EQ-24) ================= */

/** Texte à plat : minuscules, sans accents, ponctuation → espace. @param {unknown} t */
const flat = t => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Émojis d'aliments et de boissons : « 🍕 » seul est un repas. */
const FOOD_EMOJI = /[\u{1F32D}-\u{1F330}\u{1F336}\u{1F33D}\u{1F344}-\u{1F37F}\u{1F950}-\u{1F96F}\u{1F9C0}-\u{1F9CB}\u{1FAD0}-\u{1FADB}\u2615]/u;
/** L'élève dit avoir craqué, culpabiliser, avoir honte. */
const FEELING = /\b(?:craqu\w*|culpabilis\w*|honte\w*|m en veux|abuse|trop mange|regrett?\w*)\b/;
/** Émojis de tristesse ou de dépit. */
const SAD_EMOJI = /[\u{1F622}\u{1F62D}\u{1F61E}\u{1F614}\u{1F629}\u{1F616}\u{1F623}\u{1F62B}\u{1F641}\u{1F972}\u2639]/u;

/**
 * Un repas écrit à la main (EQ-24). `status` : « ok » (au moins un aliment reconnu, ou un émoji d'aliment), « inconnu »
 * (des mots, mais aucun aliment connu : « bobun », « je sais pas compter » ; la vue fait confirmer), « vide » (rien qui
 * ressemble à un repas : « 1 », « zzzzzz », « ?? » ; refusé, aussi par `logMeal`). `feeling` : l'élève dit avoir craqué,
 * culpabiliser (« j'ai craqué 😭 ») ; la vue répond sans juger.
 * @param {unknown} text @returns {{status:'ok'|'inconnu'|'vide', feeling:boolean}}
 */
export function mealCheck(text) {
  const raw = typeof text === "string" ? text.slice(0, 1000) : "";
  const t = flat(raw);
  const feeling = FEELING.test(t) || SAD_EMOJI.test(raw);
  if (FOOD_EMOJI.test(raw) || parseMeal(raw)) return { status: "ok", feeling };
  return { status: noWords(t) ? "vide" : "inconnu", feeling };
}

/**
 * Rien qui ressemble à un repas (« 1 », « zzzzzz », « ?? »), sans chercher d'aliment : le refus rapide de `logMeal`
 * (même verdict « vide » que `mealCheck`). @param {unknown} text
 */
export function mealEmpty(text) {
  const raw = typeof text === "string" ? text.slice(0, 1000) : "";
  return !FOOD_EMOJI.test(raw) && noWords(flat(raw));
}

/** Moins de deux lettres, une seule lettre répétée, ou une longue suite sans voyelle (« qsdfgh ») : pas des mots.
 * @param {string} t texte à plat */
function noWords(t) {
  const letters = t.replace(/[^a-z]/g, "");
  return letters.length < 2 || /^(.)\1+$/.test(letters) || (letters.length >= 5 && !/[aeiouy]/.test(letters));
}

/** Les moments d'un repas, dans l'ordre de la journée, et leur nom. */
export const MEAL_MOMENTS = Object.freeze({ matin: "Matin", midi: "Midi", gouter: "Goûter", soir: "Soir" });

/**
 * Moment d'un repas (EQ-24) : celui que l'élève a écrit (« ce midi », « au dîner »), sinon celui de l'heure où il a été
 * noté : avant 10 h 30, matin ; avant 15 h, midi ; avant 18 h, goûter ; ensuite, soir (jusqu'à 4 h, début de la journée).
 * Repas noté un autre jour (`late`, engine/hier.js) : le moment choisi, sinon aucun, l'heure n'est pas connue.
 * @param {Meal} meal @param {string} [tz] @returns {keyof typeof MEAL_MOMENTS|null}
 */
export function mealMoment(meal, tz) {
  if (!meal) return null;
  const t = flat(`${meal.label || ""} ${meal.text || ""}`);
  if (/\b(?:petit dej\w*|matin|matinee)\b/.test(t)) return "matin";
  if (/\b(?:midi|dejeuner|dej)\b/.test(t)) return "midi";
  if (/\b(?:gouter|collation|en cas|encas)\b/.test(t)) return "gouter";
  if (/\b(?:soir|diner|souper)\b/.test(t)) return "soir";
  if (meal.late) return meal.moment || null;
  if (!isNum(meal.at)) return null;
  const p = partsIn(meal.at, tz || DEFAULT_TZ);
  const h = p.h + p.mi / 60;
  if (h >= 4 && h < 10.5) return "matin";
  if (h >= 10.5 && h < 15) return "midi";
  if (h >= 15 && h < 18) return "gouter";
  return "soir";
}
