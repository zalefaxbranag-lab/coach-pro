// @ts-check
/**
 * Les aliments d'un repas : propres, additionnés, changés de quantité, nommés. La photo d'un plat, une phrase et la journée type parlent
 * tous cette langue-là (`Food`, src/lib/types.js) ; les totaux d'un repas viennent toujours de ses aliments. Pur.
 */
import { clean } from "../lib/format.js";
import { FOODS, getFood, groupOf, parseMeal } from "../domain/nutrition.js";
import { apostrophes } from "../ai/safety.js";
import { isNum } from "./util.js";

/** @typedef {import("../lib/types.js").Food} Food */
/** @typedef {import("../lib/types.js").FoodGroup} FoodGroup */
/** @typedef {{ kcal:number, protein:number, carbs:number, fat:number }} Macros */

/** @type {FoodGroup[]} */
export const GROUPS = ["proteine", "feculent", "legumineuse", "legume", "fruit", "laitage", "gras", "sucre", "boisson", "autre"];
/** Un repas a trente aliments au plus, et aucun ne dépasse cinq kilos. */
const MAX_FOODS = 30, MAX_G = 5000;
/** @param {number} v */
const tenth = v => Math.round(v * 10) / 10;

/** @param {unknown} f @returns {Food|null} */
export function cleanFood(f) {
  const x = /** @type {any} */ (f);
  if (!x || typeof x !== "object") return null;
  const name = clean(x.name, 60), g = isNum(x.g) ? Math.round(x.g) : 0;
  if (!name || g < 1 || g > MAX_G) return null;
  const n = (/** @type {unknown} */ v, /** @type {number} */ max) => (isNum(v) && v > 0 ? Math.min(max, v) : 0);
  /** @type {Food} */
  const out = { name, g, kcal: Math.round(n(x.kcal, g * 9.5)), protein: tenth(n(x.protein, g)), carbs: tenth(n(x.carbs, g)), fat: tenth(n(x.fat, g)) };
  if (GROUPS.includes(x.group) && x.group !== "autre") out.group = x.group;
  return out;
}
/** @param {unknown} list @returns {Food[]} */
export const cleanFoods = list => (Array.isArray(list) ? /** @type {Food[]} */ (list.map(cleanFood).filter(Boolean)).slice(0, MAX_FOODS) : []);

/** Total d'une liste d'aliments. @param {Food[]} foods @returns {Macros} */
export function sumFoods(foods) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const f of foods) { t.kcal += f.kcal; t.protein += f.protein; t.carbs += f.carbs; t.fat += f.fat; }
  return { kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat) };
}
/** Le même aliment, en `g` grammes. @param {Food} f @param {number} g @returns {Food} */
export function resize(f, g) {
  const to = Math.max(1, Math.min(MAX_G, Math.round(g))), k = to / f.g;
  return { ...f, g: to, kcal: Math.round(f.kcal * k), protein: tenth(f.protein * k), carbs: tenth(f.carbs * k), fat: tenth(f.fat * k) };
}
/** Un repas entier, plus petit ou plus grand. @param {Food[]} foods @param {number} k @returns {Food[]} */
export const scaleAll = (foods, k) => foods.map(f => resize(f, f.g * k));

/** Le pas des boutons − et + : fin pour une cuillère d'huile, large pour une assiette de pâtes. @param {number} g */
export const stepOf = g => (g < 20 ? 5 : g < 60 ? 10 : g < 200 ? 20 : g < 500 ? 50 : 100);
/** Un cran de plus ou de moins, sur un compte rond ; 0 : l'aliment s'en va. @param {number} g @param {1|-1} dir */
export function nextGrams(g, dir) {
  const s = stepOf(dir < 0 ? g - 1 : g), at = dir > 0 ? Math.floor(g / s) * s + s : Math.ceil(g / s) * s - s;
  return Math.max(0, Math.min(MAX_G, at));
}

/** « Poulet, riz et brocolis » : les aliments qui comptent d'abord, trois au plus. @param {Food[]} foods */
export function labelOf(foods) {
  const names = [...foods].sort((a, b) => b.kcal - a.kcal).slice(0, 3).map(f => f.name.replace(/\s*\([^)]*\)/g, "").trim()).filter(Boolean);
  const low = names.map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x));
  return low.length > 1 ? `${low.slice(0, -1).join(", ")} et ${low[low.length - 1]}` : low[0] || "Repas";
}

/**
 * Un repas écrit, lu sur le téléphone, sans réseau : ses aliments, et si tout a été compris (`all` : chaque mot reconnu, avec sa quantité ou
 * sa portion usuelle). null : rien de connu, c'est à l'IA de lire. @param {string} text @returns {{ foods:Food[], all:boolean }|null}
 */
export function foodsIn(text) {
  const p = parseMeal(apostrophes(text));
  if (!p) return null;
  const foods = cleanFoods(p.items.map(i => ({ name: i.name, g: i.g || 100, kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat, group: groupOf(i.foodId) })));
  // Une énergie écrite sans aliment connu (« bobun 650 kcal ») : ses glucides et ses lipides manquent, l'IA les lit.
  return foods.length ? { foods, all: !p.unknown.length && p.items.every(i => !!i.foodId) } : null;
}

/** Un aliment de la table, en `g` grammes. @param {string} id @param {number} g @returns {Food} */
export function foodOfTable(id, g) {
  const f = getFood(id);
  if (!f) throw new Error(`aliment inconnu : ${id}`);
  const k = g / 100, group = groupOf(id);
  return { name: f.name, g, kcal: Math.round(f.kcal * k), protein: tenth(f.protein * k), carbs: tenth(f.carbs * k), fat: tenth(f.fat * k), ...(group !== "autre" ? { group } : {}) };
}

/** Texte à plat, sans accents ni pluriel, pour chercher et comparer. @param {string} t */
const flat = t => t.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** @type {{ f:import("../domain/nutrition.js").Food, k:string }[]|null} */
let INDEX = null;
/** Aliments dont un nom commence par ces lettres, six au plus : ajouter un aliment à la main. @param {string} text @returns {Food[]} */
export function searchFoods(text) {
  const t = flat(text);
  if (t.length < 2) return [];
  INDEX ||= FOODS.filter(f => f.kcal > 0).map(f => ({ f, k: ` ${[f.name, ...f.aliases].map(flat).join(" ")}` }));
  const hits = INDEX.filter(x => t.split(" ").every(w => x.k.includes(` ${w}`)));
  const first = (/** @type {{ k:string }} */ x) => (x.k.startsWith(` ${t}`) ? 0 : 1);
  return hits.sort((a, b) => first(a) - first(b)).slice(0, 6).map(({ f }) => foodOfTable(f.id, f.unit ? f.unit.g : f.portion));
}

/** Ce qui fait « un végétal » : « Brocolis cuits » et « brocoli » n'en font qu'un. @param {string} name */
export const plantKey = name => (flat(name).split(" ").find(w => w.length > 2 && !["petits", "petit", "melange", "feuilles", "feuille", "salade", "soupe", "puree", "compote"].includes(w)) || flat(name)).replace(/[sx]$/, "");
/** Un aliment est-il un végétal qui compte dans la semaine ? @param {Food} f */
export const isPlant = f => f.group === "legume" || f.group === "fruit" || f.group === "legumineuse";
