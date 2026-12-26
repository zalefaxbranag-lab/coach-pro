// @ts-check
/**
 * Nutrition d'un élève, selon son mode (`client.nutrition`, K6) :
 * - « macros », de base : cible du jour, mangé et reste, en calories, protéines, glucides et lipides ;
 * - « habitudes » : repas notés et suivis, aucun chiffre ;
 * - « calories » : total du jour et moyenne des 7 derniers jours face à la cible, ni « reste », ni verdict du jour ;
 * - « aucune », choisi exprès (`nutritionSet`) : pas d'espace nutrition.
 * Une alerte sur son alimentation (care.js) : ses repas, et plus aucun chiffre, quel que soit le mode.
 * Aucune cible chiffrée n'est inventée : elle est fixée par le coach (`client.targets`), ou calculée seulement si le
 * poids (la dernière pesée connue, avec sa date si elle a plus de deux mois), la taille, l'âge et le sexe (F ou M) sont
 * connus. Plancher non négociable : jamais de cible sous le métabolisme de base estimé (`floorKcal`). Et jamais de déficit
 * calculé quand manger moins n'a pas de sens (grossesse, poids déjà bas, feu vert attendu… : engine/care.js). Aucune
 * donnée de cycle n'entre ici.
 */
import { targets, parseMeal, splitMacros } from "../domain/nutrition.js";
import { apostrophes } from "../ai/safety.js";
import { mealMacros } from "../domain/plausible.js";
import { momentSaid } from "../domain/meal-same.js";
import { careOf, careWhy, careForCoach } from "./care.js";
import { lastWeighIn, hidesWeight } from "./weight.js";
import { coachClient, coachDays, coachSees } from "./shared.js";
import { joinFr } from "../lib/format.js";
import { queNom } from "../lib/elision.js";
import { partsIn, fmtDM } from "../lib/dates.js";
import { fmtKg, num, ageOfYear } from "./util.js";
import { scheduleOf } from "./agenda.js";
import { isNum, dn, kn, clientOf, daysOf, programFor, todayOf, isKey, DEFAULT_TZ } from "./util.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Meal} Meal */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {'aucune'|'habitudes'|'calories'|'macros'} NutritionMode */
/** @typedef {{ kcal:number, protein:number, carbs:number, fat:number }} Macros */
/**
 * Cible du jour. `protein`, `carbs`, `fat` : null si le coach n'a fixé que les calories et qu'elles ne sont pas calculables. `refKg`, `refDate` :
 * pesée qui sert au calcul (`refOld` : elle a plus de deux mois, l'élève lit sa date). `rest` : cible d'entretien, sans le
 * déficit de l'objectif (engine/care.js). `about` : arrondie pour le coach, qui ne voit pas le poids (`coachNutrition`). `byCoach` : fixée, pas
 * calculée ; `mine` : par l'élève, pas par son coach.
 * @typedef {{ kcal:number, protein:number|null, carbs:number|null, fat:number|null, floorKcal:number, byCoach:boolean, mine?:boolean, refKg?:number, refDate?:string,
 *   refOld?:boolean, rest?:boolean, about?:boolean }} NutritionTarget
 */
/**
 * @typedef {{ mode:NutritionMode, date:string, list:Meal[], meals:number, eaten:Macros,
 *   target:NutritionTarget|null, week:Week|null,
 *   left:Macros, over:number, missing:string[], why:string, shared:boolean|null,
 *   kcal:number, protein:number, floorKcal:number, byCoach:boolean, estimated:boolean, refKg?:number,
 *   care?:import("./care.js").Care, held?:number, coachNote?:string, kgOff?:boolean }} DayNutrition
 * `kgOff` (côté coach) : son poids n'est pas partagé, la pesée qui « manque » est peut-être dans son app.
 * `care` : pourquoi l'app ne vise aucun déficit (grossesse, feu vert attendu…) ; `held` : cible du coach, sous les besoins
 * de l'élève, qui ne lui est pas montrée ; `coachNote` : la même chose dite au coach, sans rien d'une donnée privée.
 * `left` et `over` (kcal au-dessus de la cible) : à n'afficher qu'en mode « macros ». `shared` : le coach voit-il les
 * repas (partage « nutrition » de l'élève) ? null sans coach. `kcal`, `protein`, `floorKcal`, `byCoach`, `estimated` :
 * anciens champs (0 sans cible), gardés pour la compatibilité.
 */

/** @typedef {{ from:string, to:string, days:number, kcalAvg:number|null, proteinAvg:number|null, carbsAvg:number|null, fatAvg:number|null }} Week */

/** Modes, du moins au plus chiffré. */
export const NUTRITION_MODES = Object.freeze(/** @type {NutritionMode[]} */ (["aucune", "habitudes", "calories", "macros"]));
/** Plancher absolu quand le métabolisme de base n'est pas calculable (jamais affiché comme une cible). */
const MIN_FLOOR = 1200;
/** Ce qui manque pour calculer une cible, en clair. */
const MISSING_TXT = { poids: "une pesée récente", taille: "ta taille", "âge": "ton année de naissance", sexe: "ton sexe (pour le calcul)" };

/** @param {unknown} v @returns {v is NutritionMode} */
export const isNutritionMode = v => typeof v === "string" && /** @type {string[]} */ (NUTRITION_MODES).includes(v);

/**
 * Mode nutrition de l'élève : celui qu'on a choisi ; sinon l'ancien format (cible chiffrée rangée dans `nutrition`) vaut
 * « calories » ; sinon « macros », de base. « Aucune » sans que personne l'ait choisi (l'ancien défaut du formulaire d'invitation) ne
 * cache rien. @param {Client|null|undefined} client @returns {NutritionMode}
 */
export function nutritionModeOf(client) {
  if (!client) return "aucune";
  const v = /** @type {any} */ (client).nutrition;
  if (isNutritionMode(v) && (v !== "aucune" || client.nutritionSet)) return v;
  return v && typeof v === "object" && isNum(v.kcal) && v.kcal > 0 ? "calories" : "macros";
}

/**
 * Cible fixée (`client.targets`, ou l'ancien objet `client.nutrition`), sinon null. Par le coach, ou par l'élève (`by: "eleve"`).
 * @param {Client|null|undefined} client @returns {{kcal:number, protein:number|null, carbs:number|null, fat:number|null, by?:'eleve'}|null}
 */
export function coachTargetsOf(client) {
  const c = /** @type {any} */ (client);
  const t = c && c.targets && typeof c.targets === "object" ? c.targets : c && c.nutrition && typeof c.nutrition === "object" ? c.nutrition : null;
  if (!t || !isNum(t.kcal) || t.kcal <= 0) return null;
  const g = (/** @type {unknown} */ v) => (isNum(v) && v > 0 ? Math.round(v) : null);
  return { kcal: Math.round(t.kcal), protein: g(t.protein), carbs: g(t.carbs), fat: g(t.fat), ...(t.by === "eleve" ? { by: /** @type {'eleve'} */ ("eleve") } : {}) };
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

/** Besoins d'une journée quand on ne sait pas les calculer (apport de référence d'un adulte, étiquetage européen). */
const MAINTAIN = 2000;

/**
 * Cible du jour d'un élève (avant les repas) : celle du coach, relevée au plancher s'il le faut, sinon le calcul ;
 * null si aucune n'est possible. `missing` : ce qui manque au calcul. `care` : manger moins n'a pas de sens (care.js) :
 * le calcul vise l'entretien, ou ne propose rien (grossesse, mineur, alimentation) ; une cible du coach sous les besoins
 * n'est alors pas montrée (`held`). `seen` : le coach voit-il le poids (défaut : oui) ? `solo` : l'élève continue sans
 * coach (défaut : non) : la cible d'un ancien coach n'a plus personne pour la revoir.
 * @param {Client} client @param {Record<string, Day>} days @param {string} today @param {{program?:Program|null, seen?:boolean, solo?:boolean}} [opts]
 * @returns {{ target:NutritionTarget|null, missing:string[], raised:boolean, care:import("./care.js").Care|null, held?:number }}
 */
export function targetFor(client, days, today, opts = {}) {
  const last = lastWeighIn(days || {}, today);
  const kg = last ? last.kg : undefined;
  const missing = missingFor(client, kg);
  const goal = client.goal && client.goal.type;
  let coach = coachTargetsOf(client);
  // Sans objectif de perte ni cible du coach, aucun déficit n'est en jeu : seulement les raisons sans cible du tout.
  const care = careOf(client, days || {}, today, { seen: opts.seen !== false, quick: goal !== "perte_de_poids" && !coach });
  const calcFor = (/** @type {string|undefined} */ g) => (missing.length ? null : targets({
    sex: client.sex, kg, cm: client.heightCm, age: ageOfYear(/** @type {number} */ (client.birthYear), today),
    activity: activityOf(opts.program), goal: g,
  }));
  const rest = !!care && goal === "perte_de_poids";
  const calc = care && care.none ? null : calcFor(rest ? "sante_bien_etre" : goal);
  /** @type {number|undefined} */
  let held;
  if (coach && care && (care.holds || opts.solo)) {
    const need = calcFor("sante_bien_etre");
    if (coach.kcal < (need ? need.kcal : MAINTAIN)) { held = coach.kcal; coach = null; }
  }
  if (!coach && !calc) return { target: null, missing: care && care.none ? [] : missing, raised: false, care, ...(held ? { held } : {}) };
  const floorKcal = calc && isNum(calc.floorKcal) && calc.floorKcal > 0 ? calc.floorKcal : MIN_FLOOR;
  const want = coach ? coach.kcal : /** @type {{kcal:number}} */ (calc).kcal;
  const kcal = Math.max(floorKcal, want), protein = coach && coach.protein !== null ? coach.protein : calc ? calc.protein : null;
  // Glucides et lipides : ceux du coach s'il a tout fixé, sinon partagés sur ce qui reste après les protéines.
  const rest3 = coach && coach.carbs !== null && coach.fat !== null && kcal === coach.kcal ? { carbs: coach.carbs, fat: coach.fat } : protein ? splitMacros(kcal, protein, Math.min(kg || 0, 90)) : { carbs: null, fat: null };
  /** @type {NutritionTarget} */
  const target = { kcal, protein, ...rest3, floorKcal, byCoach: !!coach };
  if (last) { target.refKg = last.kg; target.refDate = last.date; if (last.old) target.refOld = true; }
  if (rest && !coach) target.rest = true;
  if (coach && coach.by) target.mine = true;
  return { target, missing, raised: want < floorKcal, care, ...(held ? { held } : {}) };
}

/**
 * La phrase de l'élève quand manger moins n'a pas de sens (care.js), sinon "" : la cible se dit alors comme d'habitude. La
 * même dans Aujourd'hui et dans « Mon profil » (sans coach).
 * @param {ReturnType<typeof targetFor>} tf @param {NutritionMode} mode @returns {string}
 */
export function careLine({ target, care, held }, mode) {
  if (!care || (target && target.byCoach) || !(care.none || (target && target.rest) || held)) return "";
  return careWhy(care, { kcal: target ? target.kcal : null, protein: mode === "macros" && target ? target.protein : null, week: mode === "calories" });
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
export const mealsOf = day => (day && Array.isArray(day.meals) ? day.meals.filter(m => m && typeof m === "object") : []);
/** Total d'une liste de repas (`mealMacros` : un repas absurde enregistré avant ne compte plus). @param {Meal[]} meals @returns {Macros} */
export function totalOf(meals) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const m of meals) { const n = mealMacros(m); t.kcal += n.kcal; t.protein += n.protein; t.carbs += n.carbs; t.fat += n.fat; }
  return { kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat) };
}
/** Ce qui reste d'une cible, jamais négatif. @param {{ kcal:number, protein:number|null, carbs:number|null, fat:number|null }} t @param {Macros} e @returns {Macros} */
const leftOf = (t, e) => ({ kcal: Math.max(0, t.kcal - e.kcal), protein: Math.max(0, (t.protein || 0) - e.protein), carbs: Math.max(0, (t.carbs || 0) - e.carbs), fat: Math.max(0, (t.fat || 0) - e.fat) });
const NOTHING = { kcal: 0, protein: 0, carbs: 0, fat: 0 };

/**
 * Moyenne des 7 jours qui finissent la veille de `today` (jours avec au moins un repas chiffré).
 * @param {Record<string, Day>} days @param {string} today @returns {Week}
 */
export function weekIntake(days, today) {
  const t = dn(today);
  let n = 0, k = 0, np = 0;
  const g = { protein: 0, carbs: 0, fat: 0 };
  for (let d = t - 7; d <= t - 1; d++) {
    const tot = totalOf(mealsOf(days[kn(d)]));
    if (!tot.kcal) continue;
    n++; k += tot.kcal;
    if (tot.protein > 0) { np++; g.protein += tot.protein; g.carbs += tot.carbs; g.fat += tot.fat; }
  }
  const avg = (/** @type {number} */ v) => (np ? Math.round(v / np) : null);
  return { from: kn(t - 7), to: kn(t - 1), days: n, kcalAvg: n ? Math.round(k / n) : null, proteinAvg: avg(g.protein), carbsAvg: avg(g.carbs), fatAvg: avg(g.fat) };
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
 * La nutrition du jour telle que le coach la voit (VE-10) : la cible, et seulement les repas que l'élève partage (ni ceux
 * d'une période restée privée). Sans la pesée qui sert au calcul, ni `why`, qui la cite et s'adresse à l'élève : le coach
 * lit `coachNote` (care.js) et sa propre phrase de cible. Poids pas partagé : la cible calculée est arrondie (`about`), sinon elle le
 * dirait, à côté de la taille et de l'âge que le coach a notés.
 * @param {World} w @param {string} clientId @param {number} now @returns {DayNutrition|null}
 */
export function coachNutrition(w, clientId, now) {
  const c = clientOf(w, clientId), read = c ? coachClient(c) : c, days = daysOf(w, clientId);
  const all = nutritionFor(read === c ? w : { ...w, clients: w.clients.map(x => (x === c ? /** @type {Client} */ (read) : x)) }, clientId, now);
  if (!all) return null;
  /** @type {DayNutrition} */
  const n = { ...all, why: "", target: all.target ? { ...all.target } : null };
  delete n.refKg;
  if (!coachSees(c, "corps")) n.kgOff = true;
  if (n.target) { delete n.target.refKg; delete n.target.refDate; delete n.target.refOld; }
  if (n.target && !n.target.byCoach && !coachSees(c, "corps")) {
    const t = n.target;
    const about = (/** @type {number|null} */ v) => (v === null ? null : Math.round(v / 20) * 20);
    n.target = { ...t, kcal: Math.round(t.kcal / 100) * 100, protein: about(t.protein), carbs: about(t.carbs), fat: t.fat === null ? null : Math.round(t.fat / 10) * 10, floorKcal: Math.floor(t.floorKcal / 100) * 100, about: true };
    n.kcal = n.target.kcal; n.protein = n.target.protein || 0; n.floorKcal = n.target.floorKcal;
    if (n.mode === "macros") { n.left = leftOf(n.target, n.eaten); n.over = Math.max(0, n.eaten.kcal - n.kcal); }
  }
  const seen = coachDays(c, days);
  if (seen === days) return n;
  const list = mealsOf(seen[n.date]), eaten = totalOf(list), macros = n.mode === "macros" && !!n.target;
  return {
    ...n, list, meals: list.length, eaten, week: n.week ? weekIntake(seen, n.date) : null,
    left: macros && n.target ? leftOf(n.target, eaten) : n.left,
    over: macros ? Math.max(0, eaten.kcal - n.kcal) : 0,
  };
}

/**
 * @param {Client} client @param {Record<string, Day>} days @param {string} today
 * @param {{program?:Program|null, coachName?:string}} opts
 * @returns {DayNutrition}
 */
function dayNutrition(client, days, today, opts) {
  const D = days || {};
  const asked = nutritionModeOf(client);
  const list = mealsOf(D[today]);
  const eaten = totalOf(list);
  const numbers = asked === "calories" || asked === "macros";
  const coach = opts.coachName;
  const tf = numbers ? targetFor(client, D, today, { program: opts.program, seen: !!coach && coachSees(client, "corps"), solo: !coach }) : null;
  // Manger est compliqué en ce moment (care.js) : ses repas, sans aucun chiffre, ni pour elle ou lui, ni pour son coach.
  const mode = tf && tf.care && tf.care.kind === "alimentaire" ? "habitudes" : asked;
  const target = tf && mode === asked ? tf.target : null, missing = tf ? tf.missing : [], raised = !!tf && tf.raised, care = tf ? tf.care : null;
  const week = mode === "calories" ? weekIntake(D, today) : null;
  // Le coach ne voit les repas que si l'élève les partage (EQ-09) : jamais « Léa suit tes repas » sans ce partage.
  const shared = coach ? !!(client.consent && client.consent.nutrition === true) : null;
  const careful = tf ? careLine(tf, mode) : ""; // manger moins n'a pas de sens en ce moment (care.js)
  let why;
  if (mode === "aucune") why = "";
  else if (mode !== asked) why = careful || "Tes repas, sans chiffres en ce moment.";
  else if (mode === "habitudes") why = !coach ? "Tes repas, sans chiffres." : shared ? `${coach} voit tes repas, sans chiffres.` : `Tes repas, sans chiffres. ${coach} ne les voit pas : c'est pour toi.`;
  else if (careful) why = careful;
  // Avec un coach, la cible est son affaire : jamais une liste de chiffres qu'aucun écran ne demande à l'élève (ELV-12).
  else if (!target) why = coach ? `Pas encore de cible chiffrée : ${coach} peut la fixer. En attendant, note tes repas : tu vois tes totaux.`
    : `Pas encore de cible chiffrée : il manque ${joinFr(missing.map(k => /** @type {any} */ (MISSING_TXT)[k] || k))}.`;
  else if (raised) why = `Cible relevée à ${num(target.kcal, 0)} kcal : c'est le plancher, ton métabolisme de base estimé.`;
  else {
    const what = mode === "macros" && target.protein ? `${num(target.kcal, 0)} kcal et ${num(target.protein, 0)} g de protéines par jour` : `${num(target.kcal, 0)} kcal par jour${mode === "calories" ? ", en moyenne sur la semaine" : ""}`;
    // Pas pesé depuis deux mois (P2) : la cible reste, avec la date de la pesée qui l'a donnée.
    // Poids caché dans son app (`hideWeight`) : la cible s'explique sans le citer.
    const ref = hidesWeight(client) ? "" : `${fmtKg(/** @type {number} */ (target.refKg))}${target.refOld ? ` (ta dernière pesée, le ${fmtDM(/** @type {string} */ (target.refDate))})` : ""}`;
    why = target.byCoach ? (coach && !target.mine ? `Cible fixée par ${coach} : ${what}.` : `Ta cible : ${what}.`) : ref ? `Cible calculée pour ${ref} et ton objectif : ${what}.` : `Cible calculée d'après tes pesées et ton objectif : ${what}.`;
  }
  const macros = mode === "macros" && !!target;
  /** @type {DayNutrition} */
  const out = {
    mode, date: today, list, meals: list.length, eaten, target, week,
    left: macros && target ? leftOf(target, eaten) : { ...NOTHING },
    over: macros && target ? Math.max(0, eaten.kcal - target.kcal) : 0,
    missing, why, shared,
    kcal: target ? target.kcal : 0, protein: target && target.protein ? target.protein : 0, floorKcal: target ? target.floorKcal : 0,
    byCoach: !!(target && target.byCoach), estimated: false,
  };
  if (target && isNum(target.refKg)) out.refKg = target.refKg;
  if (care) {
    out.care = care;
    const held = tf && tf.held;
    if (held) out.held = held;
    const mine = !!(coachTargetsOf(client) || { by: "" }).by;
    out.coachNote = `${careForCoach(client, care, D, today)}${held ? ` ${mine ? `La cible de ${num(held, 0)} kcal ${queNom(client.firstName || "ton élève")} s'est fixée` : `Ta cible de ${num(held, 0)} kcal`} n'est pas montrée dans son app : elle est sous ses besoins estimés.` : ""}`;
  }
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
  if (FOOD_EMOJI.test(raw) || parseMeal(apostrophes(raw))) return { status: "ok", feeling };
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
  const said = momentSaid(flat(`${meal.label || ""} ${meal.text || ""}`)) || meal.moment;
  if (said || meal.late) return said || null;
  if (!isNum(meal.at)) return null;
  const p = partsIn(meal.at, tz || DEFAULT_TZ);
  const h = p.h + p.mi / 60;
  if (h >= 4 && h < 10.5) return "matin";
  if (h >= 10.5 && h < 15) return "midi";
  if (h >= 15 && h < 18) return "gouter";
  return "soir";
}
