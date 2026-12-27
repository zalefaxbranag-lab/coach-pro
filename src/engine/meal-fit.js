// @ts-check
/**
 * Des repas à la taille de la personne : une idée mise à l'échelle de ce qu'il reste, une journée type entière depuis la cible, un aliment
 * remplacé par un autre qui apporte pareil. Sans réseau, sans IA. Pur.
 */
import { IDEAS, SWAPS, SWAPS_DRINK, SWAPS_LIGHT, dietOk } from "../domain/meal-ideas.js";
import { foodOfTable, pieceOf, resize, scaleAll, sumFoods, tableFood } from "./food.js";
import { getFood, groupOf } from "../domain/nutrition.js";

/** @typedef {import("../lib/types.js").Food} Food */
/** @typedef {import("../lib/types.js").Diet} Diet */
/** @typedef {import("../lib/types.js").MealMoment} MealMoment */
/** @typedef {import("../lib/types.js").PlanMeal} PlanMeal */
/** @typedef {import("../domain/meal-ideas.js").Idea} Idea */
/** @typedef {{ kcal:number, protein:number|null, carbs?:number|null, fat?:number|null }} Want */

/** Aliments d'une idée, dans leurs portions d'origine. @param {Idea} idea @returns {Food[]} */
export const foodsOfIdea = idea => idea.f.split(" ").map(x => {
  const [id, g, name] = x.split(":"), said = (name || "").replace(/_/g, " "), own = said ? tableFood(said) : null;
  // « Cabillaud » a sa ligne officielle à lui, pas celle du « poisson blanc ».
  const f = foodOfTable(own && own.id === id ? own : id, Number(g));
  return said ? { ...f, name: said } : f;
});
/** @param {Idea} idea @param {readonly Diet[]|undefined} diet */
const fits = (idea, diet) => idea.f.split(" ").every(x => dietOk(x.split(":")[0], diet));

/** Ce qui porte les protéines, l'énergie, le gras. */
const PROT = new Set(["proteine", "laitage", "legumineuse"]), STARCH = new Set(["feculent", "legumineuse"]), FAT = new Set(["gras"]);
/** Le plus qu'un aliment prenne dans une assiette, en grammes. */
const PLATE = 450;
/** De combien chaque famille bouge autour de sa portion normale : une assiette reste une assiette. @type {Record<string, [number, number]>} */
const BEND = { proteine: [0.75, 1.5], laitage: [0.65, 1.5], legumineuse: [0.65, 1.35], feculent: [0.45, 1.5], gras: [0.5, 1.5], fruit: [0.65, 1.35], sucre: [0.5, 1.5], legume: [1, 1] };
/** `big` : un grand repas (trois par jour pour 3 400 kcal) a droit à de plus grandes portions. @param {Food} base @param {number} g @param {number} [big] */
const within = (base, g, big = 1) => { const [lo, hi] = BEND[base.group || ""] || [0.7, 1.3]; return Math.min(Math.max(PLATE, base.g), base.g * (hi > 1 ? hi * big : hi), Math.max(base.g * lo, g)); };
/** @param {number} kcal ce que ce repas doit apporter */
const bigOf = kcal => Math.max(1, Math.min(1.6, kcal / 800));
/** Compte rond pour une cuisine : à la pièce quand l'aliment se compte (un œuf, une pomme), sinon 5 g, 10 g au-delà de 100. @param {Food} f */
const round = f => { const p = pieceOf(f), s = p || (f.g > 100 ? 10 : 5); return resize(f, Math.max(s, Math.round(f.g / s) * s)); };

/**
 * Met un repas à la taille voulue : les protéines d'abord, puis le gras, puis les féculents pour l'énergie ; chaque aliment près de sa
 * portion normale. @param {Food[]} base @param {Want} want @returns {Food[]}
 */
export function fitMeal(base, want) {
  const big = bigOf(want.kcal);
  let now = base;
  /** @param {Set<string>} groups @param {"kcal"|"protein"|"fat"} key @param {number|null|undefined} goal */
  const tune = (groups, key, goal) => {
    if (!goal) return;
    const mine = now.filter(f => groups.has(f.group || "")).reduce((s, f) => s + f[key], 0), rest = now.reduce((s, f) => s + f[key], 0) - mine;
    if (mine <= 0) return;
    const k = Math.max(0, goal - rest) / mine;
    now = now.map((f, i) => (groups.has(f.group || "") ? resize(f, within(base[i], f.g * k, big)) : f));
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
/** Ce qui complète un repas trop léger plutôt qu'une montagne de riz : un fruit, un laitage, du pain, un carré de chocolat. @type {Record<MealMoment, string[]>} */
const SIDES = {
  midi: ["pomme:150", "yaourt:125", "orange:150", "pain-complet:40", "chocolat-noir:10"], soir: ["skyr:150", "kiwi:150", "pain-complet:40", "yaourt:125", "orange:150", "chocolat-noir:10"],
  matin: ["orange:150", "lait-soja:200", "yaourt:125", "pomme:150"], gouter: ["pomme:150", "oleagineux:15:Amandes", "lait-soja:200", "chocolat-noir:20"],
};
/** Poudres : des idées à choisir, jamais une journée proposée d'office. */
const POWDER = /\b(whey|proteine-vegetale):/;
/**
 * Une journée entière d'exemples de repas, à la taille de la cible. `seed` : une autre proposition à chaque fois. null sans cible.
 * @param {Want|null|undefined} target @param {{ diet?:readonly Diet[], meals?:number, seed?:number, without?:readonly string[] }} [o] @returns {PlanMeal[]|null}
 */
export function suggestPlan(target, o = {}) {
  if (!target || !(target.kcal > 0)) return null;
  const n = o.meals === 3 || o.meals === 5 || o.meals === 4 ? o.meals : target.kcal > 2900 ? 5 : 4, seed = Math.max(0, Math.floor(o.seed || 0));
  /** @type {Set<string>} */
  const used = new Set(o.without || []);
  /** `base` : la portion normale de chaque aliment, pour ne jamais s'en éloigner. @type {(PlanMeal & { base:Food[], big:number })[]} */
  const out = [];
  SHARES[n].forEach(([moment, share], i) => {
    const part = (/** @type {number|null|undefined} */ v) => (v ? v * share : null), want = { kcal: target.kcal * share, protein: part(target.protein), fat: part(target.fat) };
    const ok = IDEAS.filter(x => x.at.includes(moment) && !POWDER.test(x.f) && fits(x, o.diet) && (moment === "gouter" || moment === "matin" || !x.at.includes("gouter"))), fresh = ok.filter(x => !used.has(x.id));
    // Les plus justes d'abord : ce qui reste d'écart une fois les portions mises à la taille ; il manque se complète, trop ne se retire pas.
    const pool = (fresh.length ? fresh : ok).map(idea => {
      const base = foodsOfIdea(idea), foods = fitMeal(base, want), t = sumFoods(foods), gap = t.kcal - want.kcal;
      return { idea, base, foods, off: Math.round(((gap > 0 ? gap : -gap * 0.5) / want.kcal + (want.protein ? Math.max(0, want.protein - t.protein) / want.protein : 0) + (idea.at[0] === moment ? 0 : 0.2)) * 6) };
    }).sort((a, b) => a.off - b.off);
    if (!pool.length) return;
    // Une autre proposition tourne parmi celles qui tombent presque aussi juste.
    const near = pool.filter((x, j) => j < 2 || (j < 8 && x.off <= pool[0].off + 1)), pick = near[(seed * (i + 1) + (seed ? i : 0)) % near.length];
    used.add(pick.idea.id);
    out.push({ id: `r${i + 1}`, moment, name: pick.idea.name, foods: pick.foods, base: pick.base, big: bigOf(want.kcal) });
  });
  if (!out.length) return null;
  const day = () => sumFoods(out.flatMap(m => m.foods));
  const plain = out.map(m => m.foods.length);
  // Il manque de l'énergie : le repas le plus loin de sa part prend un accompagnement, deux au plus.
  for (let turn = 0; turn < 10; turn++) {
    const t = day(), miss = target.kcal - t.kcal, low = target.protein ? target.protein - t.protein : 0;
    if (miss < 45) break;
    const need = out.map((m, i) => ({ m, i, gap: target.kcal * SHARES[n][i][1] - sumFoods(m.foods).kcal })).sort((a, b) => b.gap - a.gap);
    /** @type {{ m:typeof out[number], f:Food }|null} */
    let add = null;
    for (const { m, i } of need) {
      if (add || m.foods.length > plain[i] + (m.big > 1 ? 2 : 1)) continue;
      const list = SIDES[m.moment].filter(x => dietOk(x.split(":")[0], o.diet)).map(x => foodsOfIdea(/** @type {Idea} */ ({ f: x })) [0]).filter(f => !m.foods.some(y => y.name === f.name || (f.group !== "feculent" && y.group === f.group && f.group !== "gras")));
      const turned = list.map((f, j) => ({ f, at: (j + seed + i) % Math.max(1, list.length) })).sort((a, b) => a.at - b.at).map(x => x.f), fit = turned.filter(f => f.kcal <= miss * 1.35);
      const best = (low > 6 ? fit.slice().sort((a, b) => b.protein - a.protein) : fit)[0];
      if (best) add = { m, f: best };
    }
    if (!add) break;
    add.m.foods = [...add.m.foods, add.f]; add.m.base = [...add.m.base, add.f];
  }
  // Le dernier écart se règle sur les féculents et le gras de toute la journée, jamais sur les protéines ni les légumes. Petite cible et
  // féculents déjà au plus bas : le lait et les fruits reviennent à leur portion.
  let moves = new Set([...STARCH, ...FAT]);
  for (let i = 0; i < 6; i++) {
    const miss = target.kcal - day().kcal, free = out.flatMap(m => m.foods.map((f, j) => ({ f, b: m.base[j], big: m.big }))).filter(x => moves.has(x.f.group || ""));
    const room = free.reduce((s, x) => s + Math.max(0, miss > 0 ? resize(x.f, within(x.b, 1e4, x.big)).kcal - x.f.kcal : x.f.kcal - resize(x.f, within(x.b, 0)).kcal), 0);
    if (room < 40 && miss < -0.04 * target.kcal && !moves.has("laitage")) { moves = new Set([...moves, "laitage", "fruit", "sucre"]); continue; }
    if (Math.abs(miss) < 25 || room < 10) break;
    const k = Math.min(1, Math.abs(miss) / room);
    for (const m of out) m.foods = m.foods.map((f, j) => {
      if (!moves.has(f.group || "")) return f;
      return round(resize(f, f.g + (within(m.base[j], miss > 0 ? 1e4 : 0, m.big) - f.g) * k));
    });
  }
  return out.map(({ base: _b, big: _g, ...m }) => m);
}

/** Un repas proposé, déjà à la bonne taille. @typedef {{ id:string, name:string, how:string, moment:MealMoment, foods:Food[], kcal:number, protein:number, carbs:number, fat:number }} Proposal */
/**
 * La taille d'un repas : sa part habituelle de la journée, ajustée à ce qui est déjà noté. Un repas d'avant dont on ne sait rien compte pour sa
 * part normale : il n'est jamais « sauté » parce qu'il n'est pas noté. Et un repas reste un repas : ni miette, ni montagne.
 * @param {Want} target @param {Want} eaten @param {readonly (string|null)[]} noted les moments déjà notés @param {MealMoment} moment @returns {Want}
 */
export function mealRoom(target, eaten, noted, moment) {
  const day = SHARES[4], at = day.findIndex(x => x[0] === moment), mine = day[at][1], sum = (/** @type {[MealMoment, number][]} */ l) => l.reduce((s, x) => s + x[1], 0);
  const unsaid = sum(day.slice(0, at).filter(x => !noted.includes(x[0]))), todo = sum(day.slice(at).filter(x => x[0] === moment || !noted.includes(x[0])));
  const size = (/** @type {number|null|undefined} */ t, /** @type {number|null|undefined} */ e) => (t ? Math.min(t * mine * 1.3, Math.max(t * mine * 0.65, ((t * (1 - unsaid) - (e || 0)) * mine) / todo)) : null);
  return { kcal: size(target.kcal, eaten.kcal) || 0, protein: size(target.protein, eaten.protein), fat: size(target.fat, eaten.fat) };
}
/**
 * Des idées pour un repas, à sa taille (`want`, voir `mealRoom`) ; celles qui tombent le plus juste d'abord. `day` fait tourner les idées d'un
 * jour à l'autre. Sans `want` : dans leurs portions d'origine. @param {{ moment:MealMoment, want?:Want|null, diet?:readonly Diet[], day?:number, max?:number }} o @returns {Proposal[]}
 */
export function ideasFor(o) {
  const want = o.want && o.want.kcal > 0 ? o.want : null, pool = IDEAS.filter(x => x.at.includes(o.moment) && fits(x, o.diet));
  const list = pool.map((x, i) => {
    const base = foodsOfIdea(x), foods = want ? fitMeal(base, want) : base, t = sumFoods(foods);
    const off = want ? Math.abs(t.kcal - want.kcal) / want.kcal + (want.protein ? Math.max(0, want.protein - t.protein) / Math.max(15, want.protein) : 0) : 0;
    return { p: { id: x.id, name: x.name, how: x.how, moment: o.moment, foods, ...t }, off: Math.round(off * 5) / 5, turn: (i * 7 + (o.day || 0) * 5) % pool.length };
  });
  return list.filter(x => !want || x.p.kcal <= want.kcal * 1.25 + 60).sort((a, b) => a.off - b.off || a.turn - b.turn).slice(0, o.max || 3).map(x => x.p);
}

/** Ce qui doit rester pareil quand on remplace : les protéines d'une viande ou d'un laitage, l'énergie du reste, le poids d'un légume, le verre d'une boisson. @param {Food} f @returns {"protein"|"kcal"|"g"} */
const keep = f => (isDrink(f) ? "g" : f.group === "proteine" || f.group === "laitage" ? "protein" : f.group === "legume" ? "g" : "kcal");
/** Du lait ou une boisson au soja. @param {Food} f */
const isDrink = f => f.group === "laitage" && /^(lait|boisson)/i.test(f.name);
/**
 * De quoi remplacer un aliment, à la quantité qui apporte pareil, et à sa place à ce moment du jour.
 * @param {Food} food @param {readonly Diet[]} [diet] @param {"matin"|"midi"|"gouter"|"soir"} [moment] @returns {Food[]}
 */
export function swapsFor(food, diet, moment) {
  const drink = isDrink(food), ids = food.group && ((drink && SWAPS_DRINK) || ((moment === "matin" || moment === "gouter") && SWAPS_LIGHT[food.group]) || SWAPS[food.group]);
  if (!ids) return [];
  const k = keep(food);
  return ids.split(" ").filter(id => dietOk(id, diet)).map(id => {
    const f = /** @type {import("../domain/nutrition.js").Food} */ (getFood(id)), per = k === "g" ? 1 : f[k] / 100;
    return round(foodOfTable(id, Math.min(id === "oeuf" ? 165 : f.portion * 2.2, Math.max(5, k === "g" ? food.g : food[k] / per))));
  }).filter(f => f.name !== food.name && (drink || !food.name.toLowerCase().startsWith(f.name.toLowerCase().split(" ")[0]))).slice(0, 6);
}
/** Le repas en plus petit ou en plus grand, sur des comptes ronds. @param {Food[]} foods @param {number} k */
export const portion = (foods, k) => (k === 1 ? foods : scaleAll(foods, k).map(round));
export { groupOf };
