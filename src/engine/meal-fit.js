// @ts-check
/**
 * Des repas à la taille de la personne : une idée mise à l'échelle de ce qu'il reste, une journée type entière depuis la cible, un aliment
 * remplacé par un autre qui apporte pareil. Sans réseau, sans IA. Pur.
 */
import { IDEAS, SWAPS, dietOk } from "../domain/meal-ideas.js";
import { foodOfTable, resize, scaleAll, sumFoods } from "./food.js";
import { getFood, groupOf } from "../domain/nutrition.js";

/** @typedef {import("../lib/types.js").Food} Food */
/** @typedef {import("../lib/types.js").Diet} Diet */
/** @typedef {import("../lib/types.js").MealMoment} MealMoment */
/** @typedef {import("../lib/types.js").PlanMeal} PlanMeal */
/** @typedef {import("../domain/meal-ideas.js").Idea} Idea */
/** @typedef {{ kcal:number, protein:number|null, carbs?:number|null, fat?:number|null }} Want */

/** Aliments d'une idée, dans leurs portions d'origine. @param {Idea} idea @returns {Food[]} */
export const foodsOfIdea = idea => idea.f.split(" ").map(x => {
  const [id, g, name] = x.split(":"), f = foodOfTable(id, Number(g));
  return name ? { ...f, name: name.replace(/_/g, " ") } : f;
});
/** @param {Idea} idea @param {readonly Diet[]|undefined} diet */
const fits = (idea, diet) => idea.f.split(" ").every(x => dietOk(x.split(":")[0], diet));

/** Ce qui porte les protéines, l'énergie, le gras. */
const PROT = new Set(["proteine", "laitage", "legumineuse"]), STARCH = new Set(["feculent", "legumineuse"]), FAT = new Set(["gras"]);
/** Le plus qu'un aliment prenne dans une assiette, en grammes. */
const PLATE = 450;
/** Compte rond pour une cuisine : 5 g, 10 g au-delà de 100. @param {Food} f */
const round = f => { const s = f.g > 100 ? 10 : 5; return resize(f, Math.max(5, Math.round(f.g / s) * s)); };

/**
 * Met un repas à la taille voulue : les protéines d'abord, puis le gras, puis les féculents pour l'énergie. Chaque aliment reste entre 0,4 et
 * 2 fois sa portion de départ (1,6 pour les protéines) : une assiette reste une assiette. @param {Food[]} base @param {Want} want @returns {Food[]}
 */
export function fitMeal(base, want) {
  let now = base;
  /** @param {Set<string>} groups @param {"kcal"|"protein"|"fat"} key @param {number|null|undefined} goal */
  const tune = (groups, key, goal) => {
    if (!goal) return;
    const mine = now.filter(f => groups.has(f.group || "")).reduce((s, f) => s + f[key], 0), rest = now.reduce((s, f) => s + f[key], 0) - mine;
    if (mine <= 0) return;
    const k = Math.max(0, goal - rest) / mine;
    now = now.map((f, i) => (groups.has(f.group || "") ? resize(f, Math.min(Math.max(PLATE, base[i].g), base[i].g * (key === "protein" ? 1.6 : 2), Math.max(base[i].g * 0.4, f.g * k))) : f));
  };
  const starch = base.some(f => STARCH.has(f.group || "")) ? STARCH : new Set(["fruit", "gras", "sucre"]);
  for (let i = 0; i < 6; i++) { tune(PROT, "protein", want.protein); tune(FAT, "fat", want.fat); tune(starch, "kcal", want.kcal); }
  return now.map(round);
}

/** Part de la journée de chaque repas. @type {Record<number, [MealMoment, number][]>} */
const SHARES = {
  3: [["matin", 0.28], ["midi", 0.38], ["soir", 0.34]],
  4: [["matin", 0.25], ["midi", 0.32], ["gouter", 0.13], ["soir", 0.3]],
  5: [["matin", 0.21], ["midi", 0.28], ["gouter", 0.12], ["gouter", 0.12], ["soir", 0.27]],
};
/**
 * Une journée entière d'exemples de repas, à la taille de la cible. `seed` : une autre proposition à chaque fois. null sans cible.
 * @param {Want|null|undefined} target @param {{ diet?:readonly Diet[], meals?:number, seed?:number, without?:readonly string[] }} [o] @returns {PlanMeal[]|null}
 */
export function suggestPlan(target, o = {}) {
  if (!target || !(target.kcal > 0)) return null;
  const n = o.meals === 3 || o.meals === 5 || o.meals === 4 ? o.meals : target.kcal > 2900 ? 5 : 4, seed = Math.max(0, Math.floor(o.seed || 0));
  /** @type {Set<string>} */
  const used = new Set(o.without || []);
  /** @type {PlanMeal[]} */
  const out = [];
  SHARES[n].forEach(([moment, share], i) => {
    const part = (/** @type {number|null|undefined} */ v) => (v ? v * share : null), want = { kcal: target.kcal * share, protein: part(target.protein), fat: part(target.fat) };
    const ok = IDEAS.filter(x => x.at.includes(moment) && fits(x, o.diet) && (moment === "gouter" || moment === "matin" || !x.at.includes("gouter"))), fresh = ok.filter(x => !used.has(x.id));
    // Les plus justes d'abord : ce qui reste d'écart une fois les portions mises à la taille.
    const pool = (fresh.length ? fresh : ok).map(idea => {
      const foods = fitMeal(foodsOfIdea(idea), want), t = sumFoods(foods);
      return { idea, foods, off: Math.round((Math.abs(t.kcal - want.kcal) / want.kcal + (want.protein ? Math.max(0, want.protein - t.protein) / want.protein : 0) + (idea.at[0] === moment ? 0 : 0.2)) * 6) };
    }).sort((a, b) => a.off - b.off);
    if (!pool.length) return;
    // Une autre proposition tourne parmi celles qui tombent presque aussi juste.
    const near = pool.filter((x, j) => j < 2 || (j < 8 && x.off <= pool[0].off + 1)), pick = near[(seed * (i + 1) + (seed ? i : 0)) % near.length];
    used.add(pick.idea.id);
    out.push({ id: `r${i + 1}`, moment, name: pick.idea.name, foods: pick.foods });
  });
  if (!out.length) return null;
  // Le dernier écart se rattrape sur les féculents de toute la journée, jamais sur les protéines ni les légumes.
  const total = sumFoods(out.flatMap(m => m.foods)).kcal, starch = out.flatMap(m => m.foods).filter(f => STARCH.has(f.group || "")).reduce((s, f) => s + f.kcal, 0);
  const k = starch ? Math.min(1.25, Math.max(0.5, (starch + target.kcal - total) / starch)) : 1;
  return out.map(m => ({ ...m, foods: m.foods.map(f => (STARCH.has(f.group || "") ? round(resize(f, Math.min(Math.max(PLATE, f.g), f.g * k))) : f)) }));
}

/** Un repas proposé, déjà à la bonne taille. @typedef {{ id:string, name:string, how:string, moment:MealMoment, foods:Food[], kcal:number, protein:number, carbs:number, fat:number }} Proposal */
/** Part de ce qu'il reste que ce moment peut prendre, d'autres repas viendront. */
const PART = { matin: 0.28, midi: 0.45, gouter: 0.3, soir: 1 };
/**
 * Des idées pour le prochain repas, à la taille de ce qu'il reste ; celles qui tombent le plus juste d'abord. `day` fait tourner les idées d'un
 * jour à l'autre. Sans cible (`left` absent) : dans leurs portions d'origine. @param {{ moment:MealMoment, left?:Want|null, diet?:readonly Diet[], day?:number, max?:number }} o @returns {Proposal[]}
 */
export function ideasFor(o) {
  const l = o.left, small = !!l && l.kcal * PART[o.moment] < 330 && o.moment === "soir", moment = small ? "gouter" : o.moment;
  const want = l && l.kcal > 0 ? { kcal: Math.min(1100, l.kcal * PART[o.moment]), protein: l.protein ? Math.min(60, l.protein * PART[o.moment]) : null, fat: l.fat ? l.fat * PART[o.moment] : null } : null;
  if (want && want.kcal < 80) return [];
  const pool = IDEAS.filter(x => x.at.includes(moment) && fits(x, o.diet));
  const list = pool.map((x, i) => {
    const base = foodsOfIdea(x), foods = want ? fitMeal(base, want) : base, t = sumFoods(foods);
    const off = want ? Math.abs(t.kcal - want.kcal) / want.kcal + (want.protein ? Math.abs(t.protein - want.protein) / Math.max(15, want.protein) : 0) : 0;
    return { p: { id: x.id, name: x.name, how: x.how, moment: o.moment, foods, ...t }, off: Math.round(off * 5) / 5, turn: (i * 7 + (o.day || 0) * 5) % pool.length };
  });
  return list.filter(x => !want || x.p.kcal <= want.kcal * 1.25 + 60).sort((a, b) => a.off - b.off || a.turn - b.turn).slice(0, o.max || 3).map(x => x.p);
}

/** Ce qui doit rester pareil quand on remplace : les protéines d'une viande ou d'un laitage, l'énergie du reste, le poids d'un légume. @param {Food} f @returns {"protein"|"kcal"|"g"} */
const keep = f => (f.group === "proteine" || f.group === "laitage" ? "protein" : f.group === "legume" ? "g" : "kcal");
/**
 * De quoi remplacer un aliment, à la quantité qui apporte pareil. @param {Food} food @param {readonly Diet[]} [diet] @returns {Food[]}
 */
export function swapsFor(food, diet) {
  const ids = food.group && SWAPS[food.group];
  if (!ids) return [];
  const k = keep(food);
  return ids.split(" ").filter(id => dietOk(id, diet)).map(id => {
    const f = /** @type {import("../domain/nutrition.js").Food} */ (getFood(id)), per = k === "g" ? 1 : f[k] / 100;
    return round(foodOfTable(id, Math.min(id === "oeuf" ? 165 : f.portion * 2.2, Math.max(5, k === "g" ? food.g : food[k] / per))));
  }).filter(f => f.name !== food.name && !food.name.toLowerCase().startsWith(f.name.toLowerCase().split(" ")[0])).slice(0, 6);
}
/** Le repas en plus petit ou en plus grand, sur des comptes ronds. @param {Food[]} foods @param {number} k */
export const portion = (foods, k) => (k === 1 ? foods : scaleAll(foods, k).map(round));
export { groupOf };
