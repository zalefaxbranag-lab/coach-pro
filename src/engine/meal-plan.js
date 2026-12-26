// @ts-check
/**
 * La journée type d'un élève : ses repas d'une journée normale, écrits par son coach, par lui, ou proposés par l'app depuis sa cible.
 *
 * Trois règles, sur lesquelles tout repose :
 * - rien n'est déduit. Un repas pas noté reste à dire (« mangé », « sauté », « autre chose ») : l'app n'en conclut rien ;
 * - rien ne bouge sans accord. Un repas sauté ou remplacé donne une proposition pour la suite du jour ; l'élève accepte ou garde ;
 * - seuls les féculents et le gras bougent, de moitié au plus, jamais les protéines ni les légumes, et jamais le lendemain.
 * Une prudence sur l'élève (care.js) : on peut lui proposer de manger plus, jamais moins. Pur.
 */
import { setClient, setDay } from "../lib/store.js";
import { clean, joinFr } from "../lib/format.js";
import { arr, addMessage, newId } from "./ops.js";
import { agenda } from "./agenda.js";
import { careOf } from "./care.js";
import { cleanFoods, foodsIn, labelOf, resize, sumFoods } from "./food.js";
import { fitMeal, suggestPlan, swapsFor } from "./meal-fit.js";
import { coachNutrition, mealMoment, nutritionFor, totalOf } from "./nutrition.js";
import { mealMacros } from "../domain/plausible.js";
import { coachSees } from "./shared.js";
import { clientOf, daysOf, isKey, isNum, num, programFor, rulesOf, shift, todayOf, tzOf } from "./util.js";
import { logMeal, removeMeal } from "./commands.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Food} Food */
/** @typedef {import("../lib/types.js").Meal} Meal */
/** @typedef {import("../lib/types.js").MealMoment} MealMoment */
/** @typedef {import("../lib/types.js").PlanMeal} PlanMeal */
/** @typedef {import("../lib/types.js").MealPlan} MealPlan */
/** Un repas prévu, un jour donné : `foods` ses portions du jour, `base` celles d'avant l'ajustement (`moved`), échanges du jour compris (`swapped`).
 * `attente` : l'élève n'en a rien dit.
 * @typedef {{ id:string, moment:MealMoment, name:string, foods:Food[], base:Food[], moved:boolean, swapped:boolean, state:'attente'|'mange'|'autre'|'saute', early:boolean, meal:Meal|null, kcal:number, protein:number, carbs:number, fat:number }} Planned */
/** Une proposition pour la suite du jour. `lines` : ce qui change. @typedef {{ key:string, more:boolean, kcal:number, why:string, lines:{ id:string, moment:MealMoment, foods:{ name:string, from:number, to:number }[] }[], adj:Record<string, Food[]> }} Offer */

export const MOMENTS = /** @type {const} */ (["matin", "midi", "gouter", "soir"]);
export const MOMENT_NAMES = Object.freeze({ matin: "Petit-déjeuner", midi: "Déjeuner", gouter: "Collation", soir: "Dîner" });
/** Heure jusqu'à laquelle un repas prévu peut encore changer. */
const ENDS = { matin: 11, midi: 15, gouter: 18.5, soir: 28 };
/** Ce qui bouge dans une portion. */
const MOVES = new Set(["feculent", "legumineuse", "gras"]);
/** Sous 150 kcal d'écart, ou 8 % de la journée, on ne dérange personne : c'est moins que ce qu'on se trompe en lisant un repas. */
const SMALL = 150, SHARE = 0.08;

/** @param {unknown} list @returns {PlanMeal[]} */
function cleanMeals(list) {
  const seen = new Set(), out = [];
  for (const m of arr(/** @type {any[]} */ (list)).slice(0, 8)) {
    const foods = cleanFoods(m && m.foods), moment = m && MOMENTS.includes(m.moment) ? m.moment : null;
    if (!foods.length || !moment) continue;
    let id = /^[a-z0-9_-]{1,24}$/i.test(String(m.id || "")) ? String(m.id) : `r${out.length + 1}`;
    while (seen.has(id)) id = `${id}b`;
    seen.add(id);
    const name = clean(m.name, 60);
    out.push({ id, moment, ...(name ? { name } : {}), foods });
  }
  return out.sort((a, b) => MOMENTS.indexOf(a.moment) - MOMENTS.indexOf(b.moment));
}
/** Sa journée type, ou null. @param {Client|null|undefined} c @returns {MealPlan|null} */
export const planOf = c => (c && c.mealPlan && Array.isArray(c.mealPlan.meals) && c.mealPlan.meals.length ? c.mealPlan : null);

/** Une séance est-elle prévue, faite ou en cours ce jour-là ? @param {World} w @param {Client} c @param {string} date @param {number} now */
export function trainsOn(w, c, date, now) {
  const ag = agenda(c, programFor(w, c.id), daysOf(w, c.id), rulesOf(w, c.id), now, { decisions: w.decisions }), d = ag.days.find(x => x.date === date);
  return !!d && d.kind === "seance";
}
/** Repas de la journée type pour ce jour : `rest` les jours sans séance, si elle existe. @param {World} w @param {Client} c @param {string} date @param {number} now @returns {PlanMeal[]} */
export function mealsFor(w, c, date, now) {
  const p = planOf(c);
  return !p ? [] : p.rest && p.rest.length && !trainsOn(w, c, date, now) ? p.rest : p.meals;
}
/** Total d'une journée type. @param {PlanMeal[]} meals */
export const planTotal = meals => sumFoods(meals.flatMap(m => m.foods));

/** Heure du jour de l'élève : 1 h du matin est encore la veille, 25. @param {Client} c @param {number} now */
function hourOf(c, now) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tzOf(c), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now).split(":"), h = Number(p[0]) + Number(p[1]) / 60;
  return h < 4 ? h + 24 : h;
}

/**
 * Le nom d'un repas prévu, une fois un aliment changé : un porridge sans ses flocons d'avoine n'en est plus un ; une pomme à la place d'un kiwi
 * que le nom ne cite pas ne change rien. @param {PlanMeal} m @param {Food[]} foods
 */
export function nameOf(m, foods) {
  if (!m.name) return labelOf(foods);
  const gone = m.foods.filter(f => !foods.some(x => x.name === f.name)), all = sumFoods(m.foods).kcal, said = m.name.toLowerCase();
  return gone.some(f => f.kcal > all * 0.3 || said.includes(f.name.toLowerCase().split(" ")[0])) ? labelOf(foods) : m.name;
}

/** Le même repas, avec d'autres aliments et le nom qui va avec. @param {PlanMeal} m @param {Food[]} foods @returns {PlanMeal} */
const renamed = (m, foods) => ({ ...m, foods, ...(m.name ? { name: nameOf(m, foods) } : {}) });

/** @typedef {{ from:string, to:Food }} Swap */
/** Les aliments d'un repas prévu, une fois ses échanges du jour faits. @param {Food[]} foods @param {Swap[]|undefined} swaps */
const withSwaps = (foods, swaps) => arr(swaps).reduce((l, s) => (l.some(f => f.name === s.from) ? l.map(f => (f.name === s.from ? s.to : f)) : l), foods);

/**
 * Un repas noté à l'heure d'un repas prévu en tient la place, sans qu'on ait à le dire : « riz, poulet » à midi, c'est le déjeuner. Sauf s'il est
 * bien plus petit (un café à 10 h n'est pas le petit-déjeuner), ou si l'élève l'a dit « en plus ». @param {Meal} m @param {number} kcal ce qui était prévu
 */
const stands = (m, kcal) => { const k = mealMacros(m).kcal; return !m.plus && (!k || k >= kcal * 0.3); };

/**
 * La journée type d'un jour, avec ce que l'élève en a dit. null : pas de journée type.
 * @param {World} w @param {string} clientId @param {string} date @param {number} now
 * @returns {{ plan:MealPlan, meals:Planned[], extra:Meal[], total:import("./food.js").Macros, offer:Offer|null, adjusted:boolean }|null}
 */
export function planDay(w, clientId, date, now) {
  const c = clientOf(w, clientId), plan = planOf(c);
  if (!c || !plan) return null;
  const day = daysOf(w, clientId)[date], said = (day && day.plan) || {}, logged = arr(day && day.meals).filter(m => m && typeof m === "object"), base = mealsFor(w, c, date, now);
  /** @type {Set<string>} */
  const mine = new Set(), ids = new Set(base.map(p => p.id));
  // Sa journée type a pu changer depuis : un repas rattaché à un repas prévu qui n'existe plus se range de nouveau par son heure.
  const loose = (/** @type {Meal} */ m) => !m.planId || !ids.has(m.planId);
  // Un repas noté avant que la journée type existe (elle arrive à midi, le petit-déjeuner est mangé) : il tient sa place, sans rien proposer.
  const early = date === todayOf(c, now) ? logged.filter(m => loose(m) && typeof m.at === "number" && m.at < plan.at) : [];
  const meals = base.map(p => {
    const own = withSwaps(p.foods, said.swap && said.swap[p.id]), adj = said.adj && said.adj[p.id], foods = adj && adj.length ? adj : own, sums = sumFoods(foods);
    const at = (/** @type {Meal[]} */ l) => l.find(m => loose(m) && !mine.has(m.id) && mealMoment(m, tzOf(c)) === p.moment), before = at(early);
    // Dit sauté, puis un repas noté à cette heure-là : c'était autre chose, pas rien.
    const meal = logged.find(m => m.planId === p.id) || before || at(logged.filter(m => stands(m, sums.kcal))) || null;
    if (meal) mine.add(meal.id);
    /** @type {Planned} */
    const out = { id: p.id, moment: p.moment, name: nameOf(p, foods), foods, base: own, moved: foods !== own, swapped: own !== p.foods, early: !!meal && meal === before, state: meal ? (meal.other || meal.planId !== p.id ? "autre" : "mange") : said.skip && said.skip[p.id] ? "saute" : "attente", meal, ...sums };
    return out;
  });
  const extra = logged.filter(m => !mine.has(m.id));
  return { plan, meals, extra, total: planTotal(base), offer: offerFor(w, c, date, now, meals, extra), adjusted: meals.some(m => m.moved && m.state === "attente") };
}

/** Un repas à `k` fois ses féculents et son gras ; jamais sous la moitié de sa taille. @param {Food[]} foods @param {number} k */
function bend(foods, k) {
  const full = sumFoods(foods).kcal, at = (/** @type {number} */ x) => foods.flatMap(f => {
    if (!MOVES.has(f.group || "")) return [f];
    const g = Math.round((f.g * x) / 5) * 5;
    return g < 5 ? [] : [g === f.g ? f : resize(f, g)];
  });
  let x = k, out = at(x);
  while (x < 1 && (!out.length || sumFoods(out).kcal < full / 2)) out = at(x = Math.min(1, x + 0.05));
  return out;
}

/**
 * Ce que l'app propose pour la suite, après ce que l'élève a DIT de sa journée : un repas sauté, autre chose, un repas en plus. null : rien
 * à proposer (rien de dit, écart petit, plus de repas à venir, déjà répondu, ou pas de chiffres pour cette personne).
 * @param {World} w @param {Client} c @param {string} date @param {number} now @param {Planned[]} meals @param {Meal[]} extra @returns {Offer|null}
 */
function offerFor(w, c, date, now, meals, extra) {
  const days = daysOf(w, c.id), said = (days[date] && days[date].plan) || {};
  if (date !== todayOf(c, now)) return null; // jamais le lendemain, jamais après coup
  const skipped = meals.filter(m => m.state === "saute"), other = meals.filter(m => m.meal && !m.early && (m.state === "autre" || Math.abs(mealMacros(m.meal).kcal - m.kcal) > Math.max(40, m.kcal * 0.08)));
  if (!skipped.length && !other.length && !extra.length) return null;
  // Une photo pas encore lue, un repas sans chiffre : on ne sait pas de combien, on ne propose rien.
  if ([...other.map(m => /** @type {Meal} */ (m.meal)), ...extra].some(m => !mealMacros(m).kcal)) return null;
  const nu = nutritionFor(w, c.id, now, date);
  if (!nu || (nu.mode !== "macros" && nu.mode !== "calories")) return null;
  const key = [...skipped.map(m => `s:${m.id}`), ...[...other.map(m => /** @type {Meal} */ (m.meal)), ...extra].map(m => `m:${m.id}:${mealMacros(m).kcal}`)].sort().join("|");
  if (said.no === key || said.yes === key) return null;
  const h = hourOf(c, now), ahead = meals.filter(m => m.state === "attente" && h < ENDS[m.moment]);
  if (!ahead.length) return null;
  // Écart entre ce qui était prévu et ce qui est dit ; un repas dont on ne sait rien compte comme prévu.
  const gap = skipped.reduce((s, m) => s + sumFoods(m.base).kcal, 0) + meals.filter(m => m.meal && !m.early).reduce((s, m) => s + sumFoods(m.base).kcal - mealMacros(/** @type {Meal} */ (m.meal)).kcal, 0) - totalOf(extra).kcal;
  const ref = meals.reduce((s, m) => s + sumFoods(m.base).kcal, 0);
  if (Math.abs(gap) < Math.max(SMALL, ref * SHARE)) return null;
  // Manger moins : jamais proposé à qui l'app doit être prudente, ni sous le plancher.
  if (gap < 0 && (careOf(c, days, date, { quick: false }) || (nu.target && ref <= nu.target.floorKcal))) return null;
  const want = ahead.reduce((s, m) => s + sumFoods(m.base).kcal, 0) + gap;
  const sum = (/** @type {number} */ k) => ahead.reduce((s, m) => s + sumFoods(bend(m.base, k)).kcal, 0);
  let lo = 0.5, hi = 1.35;
  if (sum(hi) <= want) lo = hi; else if (sum(lo) >= want) hi = lo;
  for (let i = 0; i < 18 && hi - lo > 0.005; i++) { const mid = (lo + hi) / 2; if (sum(mid) < want) lo = mid; else hi = mid; }
  const k = (lo + hi) / 2;
  /** @type {Record<string, Food[]>} */
  const adj = {};
  /** @type {Offer["lines"]} */
  const lines = [];
  for (const m of ahead) {
    const foods = bend(m.base, k), moved = m.base.flatMap(f => {
      const n = foods.find(x => x.name === f.name), to = n ? n.g : 0;
      return to === f.g ? [] : [{ name: f.name, from: f.g, to }];
    });
    if (!moved.length || Math.abs(sumFoods(foods).kcal - sumFoods(m.base).kcal) < sumFoods(m.base).kcal * 0.04) continue;
    adj[m.id] = foods;
    lines.push({ id: m.id, moment: m.moment, foods: moved });
  }
  if (!lines.length) return null;
  const more = gap > 0, change = Math.round(Object.keys(adj).reduce((s, id) => s + sumFoods(adj[id]).kcal - sumFoods(/** @type {Planned} */ (meals.find(m => m.id === id)).base).kcal, 0) / 10) * 10;
  const names = [...skipped.map(m => MOMENT_NAMES[m.moment])], what = skipped.length && more
    ? `${joinFr(names.map((x, i) => (i ? low(x) : x)))} ${names.length > 1 ? "sautés" : names[0] === "Collation" ? "sautée" : "sauté"} : la suite peut récupérer ${num(Math.abs(change), 0)} kcal.`
    : more ? `Tu as mangé moins que prévu : la suite peut récupérer ${num(Math.abs(change), 0)} kcal.` : `Plus copieux que prévu, et ça arrive. Si tu veux, la suite s'allège de ${num(Math.abs(change), 0)} kcal.`;
  return { key, more, kcal: change, why: what, lines, adj };
}
/** @param {string} s */
const low = s => (/^[A-ZÀ-Ý][a-zà-ÿœ']/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/* ================= Commandes ================= */

/** @param {(w:World, a:any, now:number, c:Client) => World} fn @returns {(w:World, a:any, now:number) => World} */
const cmd = fn => (w, a, now) => {
  const c = w && a && isNum(now) ? clientOf(w, a.clientId) : null;
  return c ? fn(w, a, now, c) : w;
};
/** Un jour où l'on peut encore dire quelque chose : aujourd'hui ou les sept derniers. @param {Client} c @param {unknown} date @param {number} now */
const dayFor = (c, date, now) => {
  const t = todayOf(c, now);
  return date === undefined || date === t ? t : typeof date === "string" && isKey(date) && date < t && date >= shift(t, -7) ? date : null;
};
/** @param {World} w @param {string} id @param {string} date @param {(p:import("../lib/types.js").DayPlan) => import("../lib/types.js").DayPlan} fn */
const setPlan = (w, id, date, fn) => setDay(w, id, date, d => {
  const { plan, ...day } = d, next = fn(plan || {}), keep = Object.fromEntries(Object.entries(next).filter(([, v]) => v && (typeof v !== "object" || Object.keys(v).length)));
  return /** @type {Day} */ (Object.keys(keep).length ? { ...day, plan: keep } : day);
});

/**
 * Écrit la journée type : `{ clientId, meals, rest?, note?, by? }` ; `meals: null` la retire. Elle vaut dès aujourd'hui : les portions déjà
 * ajustées pour ce jour repartent d'elle. Écrite par le coach, l'élève le lit dans le fil.
 */
export const setMealPlan = cmd((w, a, now, c) => {
  const by = a.by === "coach" || a.by === "app" ? a.by : "eleve";
  if (a.meals === null) return !planOf(c) ? w : setClient(w, c.id, x => { const { mealPlan: _, ...y } = x; return /** @type {Client} */ (y); });
  const meals = cleanMeals(a.meals), rest = cleanMeals(a.rest), note = clean(a.note, 400), had = planOf(c);
  if (!meals.length) return w;
  /** @type {MealPlan} */
  const plan = { at: now, by, meals, ...(rest.length ? { rest } : {}), ...(note ? { note } : {}) };
  const same = had && JSON.stringify([had.meals, had.rest || [], had.note || ""]) === JSON.stringify([meals, rest, note]);
  if (same) return w;
  let n = setPlan(setClient(w, c.id, x => ({ ...x, mealPlan: plan })), c.id, todayOf(c, now), p => { const { adj: _a, no: _n, yes: _y, ...q } = p; return q; });
  // « Sans chiffres », ou un signe alimentaire : la ligne n'en dit aucun non plus.
  const nu = by === "coach" ? nutritionFor(w, c.id, now) : null, kcal = nu && (nu.mode === "macros" || nu.mode === "calories") ? `, ${num(planTotal(meals).kcal, 0)} kcal` : "";
  if (by === "coach" && w.coach) n = addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: `${w.coach.firstName || "Ton coach"} a ${had ? "mis à jour" : "écrit"} ta journée type : ${plural(meals.length)}${kcal}. Elle est dans Nutrition.` }, now);
  return n;
});
/** Le moment écrit en tête d'une ligne. @type {[RegExp, MealMoment][]} */
const HEADS = [[/^(collations?|gouter|en-?cas|snack)\b/, "gouter"], [/^(petits?[- ]dej(euner)?|matin|reveil)\b/, "matin"], [/^(dejeuner|midi)\b/, "midi"], [/^(diner|soir|souper)\b/, "soir"]];
/**
 * Un plan écrit ou collé, ligne par ligne : « Petit-déjeuner : 80 g de flocons d'avoine, 1 banane ». Une ligne sans moment complète le repas
 * d'avant ; ce qui n'est pas reconnu revient dans `left`, mot pour mot. @param {string} text @returns {{ meals:PlanMeal[], left:string[] }}
 */
export function planFromText(text) {
  /** @type {{ moment:MealMoment, foods:Food[] }[]} */
  const list = [];
  /** @type {string[]} */
  const left = [];
  for (const raw of String(text || "").slice(0, 4000).split(/\n+/)) {
    let line = raw.replace(/^\s*(?:[-–—•*·>]+|\d{1,2}[.)])\s*(?=\S)/, "").replace(/^repas\s+(?:du\s+|de\s+|d['’])?(?=\p{L})/iu, "").trim();
    if (!line) continue;
    const bare = line.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), head = HEADS.find(([r]) => r.test(bare));
    if (head) {
      const cut = line.search(/[:=]/), said = /** @type {RegExpMatchArray} */ (bare.match(head[0]))[0].length;
      list.push({ moment: head[1], foods: [] });
      line = line.slice(cut >= said && cut < said + 24 ? cut + 1 : said).replace(/^[\s\-–:]+/, "");
    }
    if (!line) continue;
    if (!list.length) list.push({ moment: "matin", foods: [] });
    for (const bit of line.split(/\s*(?:,(?!\d)|;|\+|\bpuis\b)\s*/)) {
      const got = bit.trim() ? foodsIn(bit) : null;
      if (got) list[list.length - 1].foods.push(...got.foods);
      else if (bit.trim().length > 1) left.push(bit.trim().slice(0, 60));
    }
  }
  return { meals: cleanMeals(list.map((m, i) => ({ id: `t${i + 1}`, ...m }))), left: left.slice(0, 12) };
}
/** @param {number} n */
const plural = n => (n > 1 ? `${n} repas` : "un repas");

/**
 * L'app propose une journée type depuis la cible : `{ clientId, seed?, meals?, coach? }`. `coach` : pour lui, la cible qu'il voit (arrondie quand
 * le poids n'est pas partagé). Rien sans cible.
 * @param {World} w @param {{ clientId:string, seed?:number, meals?:number, coach?:boolean }} a @param {number} now @returns {PlanMeal[]|null}
 */
export function draftPlan(w, a, now) {
  const c = clientOf(w, a.clientId), nu = c && (a.coach ? coachNutrition(w, c.id, now) : nutritionFor(w, c.id, now));
  return c && nu && nu.target ? suggestPlan(nu.target, { diet: c.diet, seed: a.seed, meals: a.meals }) : null;
}
/**
 * La même journée type, à la taille d'un autre repère (celle d'un autre élève, ou une cible qui a bougé) : chaque repas garde sa part.
 * @param {PlanMeal[]} meals @param {{ kcal:number, protein?:number|null, fat?:number|null }|null|undefined} target @returns {PlanMeal[]}
 */
export function fitPlan(meals, target) {
  const t = planTotal(meals);
  if (!target || !target.kcal || !t.kcal) return meals;
  const k = target.kcal / t.kcal, part = (/** @type {number} */ had, /** @type {number|null|undefined} */ to) => (to && had ? to / had : k);
  const p = part(t.protein, target.protein), f = part(t.fat, target.fat);
  return meals.map(m => { const s = sumFoods(m.foods); return { ...m, foods: fitMeal(m.foods, { kcal: s.kcal * k, protein: s.protein * p, fat: s.fat * f }) }; });
}

/** « Mangé » : le repas prévu entre dans la journée, à ses portions du jour. `{ clientId, planId, date?, id? }`. */
export const eatPlanned = cmd((w, a, now, c) => {
  const date = dayFor(c, a.date, now), p = date && planDay(w, c.id, date, now), m = p && p.meals.find(x => x.id === a.planId);
  if (!date || !m || m.meal) return w;
  const n = m.state === "saute" ? skipPlanned(w, { clientId: c.id, planId: m.id, date, undo: true }, now) : w;
  return logMeal(n, { clientId: c.id, id: a.id, label: m.name, foods: m.foods, moment: m.moment, planId: m.id, ...(date === todayOf(c, now) ? {} : { date }), by: "eleve" }, now);
});
/** « Sauté », ou non : `{ clientId, planId, date?, undo? }`. */
export const skipPlanned = cmd((w, a, now, c) => {
  const date = dayFor(c, a.date, now), p = date && planDay(w, c.id, date, now), m = p && p.meals.find(x => x.id === a.planId);
  if (!date || !m || (a.undo ? m.state !== "saute" : m.state === "saute")) return w;
  const n = !a.undo && m.meal ? removeMeal(w, { clientId: c.id, mealId: m.meal.id, date }, now) : w;
  // Une proposition acceptée avant ne vaut plus : elle partait d'une autre journée.
  return setPlan(n, c.id, date, x => { const { [m.id]: _, ...rest } = x.skip || {}, { adj: _a, yes: _y, no: _n, ...q } = x; return { ...q, skip: a.undo ? rest : { ...rest, [m.id]: now } }; });
});
/** Répond à la proposition : `{ clientId, key, yes }`. `key` : celle que l'élève a sous les yeux ; une autre depuis, rien ne bouge. */
export const answerOffer = cmd((w, a, now, c) => {
  const date = todayOf(c, now), p = planDay(w, c.id, date, now), o = p && p.offer;
  if (!o || o.key !== a.key) return w;
  return setPlan(w, c.id, date, x => { const { yes: _y, no: _n, adj: _a, ...q } = x; return a.yes === true ? { ...q, adj: o.adj, yes: o.key } : { ...q, no: o.key }; });
});
/** Revient aux portions de la journée type pour aujourd'hui : `{ clientId }`. Ses échanges du jour restent ; `planId` : ce repas-là, échanges compris. */
export const resetPortions = cmd((w, a, now, c) => {
  const date = todayOf(c, now), d = daysOf(w, c.id)[date], had = (d && d.plan) || {}, less = (/** @type {any} */ o) => { const { [a.planId]: _, ...rest } = o || {}; return rest; };
  if (typeof a.planId === "string") return (had.adj || {})[a.planId] || (had.swap || {})[a.planId] ? setPlan(w, c.id, date, x => ({ ...x, adj: less(x.adj), swap: less(x.swap) })) : w;
  return had.adj ? setPlan(w, c.id, date, x => { const { adj: _a, yes, ...q } = x; return { ...q, ...(yes ? { no: yes } : {}) }; }) : w;
});
/**
 * Un échange tel que l'élève l'a sous les yeux, ramené à sa journée type : le riz d'aujourd'hui y est encore des pommes de terre, et une portion
 * ajustée ce matin y a sa taille d'avant. null : ce repas ou cet aliment n'est pas dans sa journée.
 * @param {World} w @param {Client} c @param {any} a @param {number} now
 */
function swapIn(w, c, a, now) {
  const date = todayOf(c, now), p = planDay(w, c.id, date, now), m = p && p.meals.find(x => x.id === a.planId), to = cleanFoods([a.to])[0], shown = m && m.foods.find(f => f.name === a.from);
  if (!p || !m || !to || !shown) return null;
  const own = m.base.find(f => f.name === a.from) || shown, said = (daysOf(w, c.id)[date] || {}).plan, had = arr(said && said.swap && said.swap[m.id]), prev = had.find(s => s.to.name === a.from);
  const g = (to.g * own.g) / shown.g;
  return { date, p, m, shown: to, to: own.g === shown.g ? to : resize(to, g < 20 ? g : Math.round(g / 5) * 5), from: prev ? prev.from : /** @type {string} */ (a.from), had };
}
/**
 * Un aliment par un autre : `{ clientId, planId, from, to:Food, always? }`. Pour aujourd'hui ; `always` : dans la journée type aussi, si elle est à
 * l'élève. Celle du coach ne change pas sans lui : la demande part dans ses messages (`askSwap`).
 */
export const swapFood = cmd((w, a, now, c) => {
  const s = swapIn(w, c, a, now);
  if (!s) return w;
  const { p, m, from, to } = s, put = (/** @type {Food[]} */ l, /** @type {string} */ was, /** @type {Food} */ by) => l.map(f => (f.name === was ? by : f));
  const list = [...s.had.filter(x => x.from !== from), ...(from === to.name ? [] : [{ from, to }])];
  const n = m.meal ? w : setPlan(w, c.id, s.date, x => {
    const { [m.id]: _, ...swap } = x.swap || {};
    return { ...x, swap: list.length ? { ...swap, [m.id]: list } : swap, ...(x.adj && x.adj[m.id] ? { adj: { ...x.adj, [m.id]: put(m.foods, a.from, s.shown) } } : {}) };
  });
  if (a.always !== true || p.plan.by === "coach") return n;
  const all = (/** @type {PlanMeal[]|undefined} */ l) => arr(l).map(x => (x.id === m.id && x.foods.some(f => f.name === from) ? renamed(x, put(x.foods, from, to)) : x));
  return setClient(n, c.id, x => ({ ...x, mealPlan: /** @type {MealPlan} */ ({ ...p.plan, at: now, meals: all(p.plan.meals), ...(p.plan.rest ? { rest: all(p.plan.rest) } : {}) }) }));
});
/**
 * Ce que l'élève veut changer pour de bon dans la journée type de son coach : `{ clientId, planId, from, to, why? }`. Une demande par aliment ;
 * le coach dit oui ou non (`answerSwap`). Le mot part aussi dans le fil, pour qu'il le voie. À demander avant l'échange du jour (`swapFood`).
 */
export const askSwap = cmd((w, a, now, c) => {
  const s = swapIn(w, c, a, now), from = s ? s.from : a.from, to = s ? s.to : cleanFoods([a.to])[0], why = clean(a.why, 120);
  const plan = planOf(c), m = plan && plan.meals.concat(plan.rest || []).find(x => x.id === a.planId);
  if (!plan || plan.by !== "coach" || !w.coach || !m || !to || !m.foods.some(f => f.name === from) || arr(plan.asks).some(x => x.planId === m.id && x.from === from && x.to.name === to.name)) return w;
  const id = newId(a.id, "envie", c.id, now, x => arr(plan.asks).some(y => y.id === x));
  const n = setClient(w, c.id, x => ({ ...x, mealPlan: { ...plan, asks: [...arr(plan.asks).filter(y => !(y.planId === m.id && y.from === from)), { id, at: now, planId: m.id, from, to, ...(why ? { why } : {}) }].slice(-6) } }));
  return addMessage(n, { clientId: c.id, from: "eleve", at: now, kind: "texte", swap: { id, planId: m.id, from, to: to.name }, text: `${MOMENT_NAMES[m.moment]}, dans ma journée type : ${low(to.name)} à la place de ${low(from)}, ça te va ?${why ? ` ${why}` : ""}` }, now);
});
/**
 * L'échange demandé dans une question encore sans réponse, et où il en est. `open` : le coach n'a dit ni oui ni non ; `done` : c'est dans la
 * journée type ; `kept` : l'aliment reste. `others` : ses autres messages en attente. null : rien de tout ça dans la question.
 * @param {World} w @param {{ clientId?: string|null, ref?: any }|null|undefined} card
 * @returns {{ id:string, state:'open'|'done'|'kept', from:string, to:string, moment:import("../lib/types.js").MealMoment|null, others:string[] }|null}
 */
export function swapAsked(w, card) {
  const ids = new Set(arr(card && card.ref && card.ref.messageIds)), sent = arr(w.messages).filter(m => m && ids.has(m.id)).sort((a, b) => a.at - b.at), last = sent.filter(m => m.swap && typeof m.swap === "object").pop();
  if (!last || !card || !card.clientId) return null;
  const s = last.swap, plan = planOf(clientOf(w, card.clientId)), m = plan && plan.meals.concat(plan.rest || []).find(x => x.id === s.planId), has = (/** @type {string} */ n) => !!m && m.foods.some(f => f.name === n);
  return { id: s.id, state: plan && arr(plan.asks).some(a => a.id === s.id) ? "open" : has(s.to) && !has(s.from) ? "done" : "kept", from: s.from, to: s.to, moment: m ? m.moment : null, others: sent.filter(x => !x.swap).map(x => x.id) };
}
/** Ce que le coach peut répondre à cet échange : vrai à l'instant où il l'envoie. @param {NonNullable<ReturnType<typeof swapAsked>>} s @param {string} first */
export const swapReply = (s, first) => (s.state === "open" ? `J'ai vu ta demande, ${first} : ${low(s.to)} à la place de ${low(s.from)}. Je regarde ta journée type et je te dis.`
  : s.state === "done" ? `C'est fait, ${first} : ${low(s.to)} à la place de ${low(s.from)} dans ta journée type.`
    : swapNo(s.moment, first));
const MINE = { matin: "ton petit-déjeuner", midi: "ton déjeuner", gouter: "ta collation", soir: "ton dîner" };
/** « Non » : rien ne change, et la porte reste ouverte. @param {import("../lib/types.js").MealMoment|null} moment @param {string} first */
export const swapNo = (moment, first) => `${first}, je préfère garder ${(moment && MINE[moment]) || "ta journée type"} comme ça pour l'instant. Dis-moi ce qui te gêne : on trouvera autre chose qui te plaît.`;
/** La même chose en une phrase, à la suite d'une autre réponse. @param {NonNullable<ReturnType<typeof swapAsked>>} s */
export const swapAside = s => (s.state === "open" ? "Et pour l'échange dans ta journée type, je regarde et je te dis."
  : s.state === "done" ? `Et c'est changé dans ta journée type : ${low(s.to)} à la place de ${low(s.from)}.` : "Et pour ta journée type, je préfère la garder comme ça pour l'instant.");

/** Le coach répond à une demande : `{ clientId, askId, yes }`. Oui : la journée type change, et sa réponse part dans le fil. Non : il l'explique lui-même. */
export const answerSwap = cmd((w, a, now, c) => {
  const plan = planOf(c), ask = plan && arr(plan.asks).find(x => x.id === a.askId);
  if (!plan || !ask) return w;
  const asks = arr(plan.asks).filter(x => x !== ask), { asks: _, ...rest } = plan, put = (/** @type {PlanMeal[]} */ l) => l.map(m => (m.id === ask.planId ? renamed(m, m.foods.map(f => (f.name === ask.from ? ask.to : f))) : m));
  const next = a.yes === true ? { ...rest, at: now, meals: put(plan.meals), ...(plan.rest ? { rest: put(plan.rest) } : {}) } : rest;
  const n = setClient(w, c.id, x => ({ ...x, mealPlan: asks.length ? { ...next, asks } : next }));
  return a.yes === true && w.coach ? addMessage(n, { clientId: c.id, from: "coach", at: now, kind: "texte", text: `D'accord : ${low(ask.to.name)} à la place de ${low(ask.from)}, c'est changé dans ta journée type.` }, now) : n;
});

/**
 * Un repas prévu que l'élève a DIT sauter au moins trois fois sur les sept derniers jours : peut-être de trop dans sa journée type.
 * @param {World} w @param {string} clientId @param {number} now @returns {{ id:string, name:string, times:number }|null}
 */
export function oftenSkipped(w, clientId, now) {
  const c = clientOf(w, clientId), plan = planOf(c);
  if (!c || !plan || plan.meals.length < 3) return null;
  const today = todayOf(c, now), days = daysOf(w, clientId);
  /** @type {Record<string, number>} */
  const n = {};
  for (let i = 0; i < 7; i++) { const d = days[shift(today, -i)]; for (const id of Object.keys((d && d.plan && d.plan.skip) || {})) if (/** @type {any} */ (d).plan.skip[id] >= plan.at) n[id] = (n[id] || 0) + 1; }
  const id = Object.keys(n).sort((a, b) => n[b] - n[a])[0], m = id && n[id] >= 3 ? plan.meals.find(x => x.id === id) : null;
  return m ? { id: m.id, name: MOMENT_NAMES[m.moment], times: n[id] } : null;
}
/** Retire un repas de sa journée type ; son énergie passe dans les autres : `{ clientId, planId }`. Jamais dans celle du coach. */
export const dropPlanned = cmd((w, a, now, c) => {
  const plan = planOf(c), gone = plan && plan.meals.find(m => m.id === a.planId);
  if (!plan || plan.by === "coach" || !gone || plan.meals.length < 2) return w;
  const spread = (/** @type {PlanMeal[]} */ l) => {
    const left = l.filter(m => m.id !== gone.id), k = planTotal(l).kcal / Math.max(1, planTotal(left).kcal);
    return left.map(m => ({ ...m, foods: m.foods.map(f => (f.group === "legume" ? f : resize(f, Math.round((f.g * Math.min(1.5, k)) / 5) * 5 || 5))) }));
  };
  return setClient(w, c.id, x => ({ ...x, mealPlan: { ...plan, at: now, meals: spread(plan.meals), ...(plan.rest ? { rest: spread(plan.rest) } : {}) } }));
});

/** Ce que l'élève ne mange pas : `{ clientId, diet }`. */
export const setDiet = cmd((w, a, _now, c) => {
  const all = ["vegetarien", "vegan", "porc", "poisson", "lactose", "gluten", "noix"], diet = all.filter(d => arr(a.diet).includes(d));
  return JSON.stringify(diet) === JSON.stringify(arr(c.diet)) ? w : setClient(w, c.id, x => { const { diet: _, ...y } = x; return /** @type {Client} */ (diet.length ? { ...y, diet } : y); });
});
/** Le coach voit-il les repas de cet élève ? @param {Client} c */
export const mealsShared = c => coachSees(c, "nutrition");
export { swapsFor };

/** Le prochain repas de la journée type : le premier dont on ne sait rien, à partir de cette heure-ci. null : aucun. @param {World} w @param {string} clientId @param {number} now @returns {Planned|null} */
export function nextPlanned(w, clientId, now) {
  const c = w.clients.find(x => x.id === clientId), d = c ? planDay(w, clientId, todayOf(c, now), now) : null;
  if (!c || !d) return null;
  const rank = (/** @type {any} */ m) => { const i = MOMENTS.indexOf(m); return i < 0 ? 9 : i; }, at = rank(mealMoment(/** @type {any} */ ({ id: "", at: now, label: "" }), tzOf(c)));
  return d.meals.find(m => m.state === "attente" && rank(m.moment) >= at) || null;
}
