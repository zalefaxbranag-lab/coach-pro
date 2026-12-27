// @ts-check
/* Aucune valeur nutritionnelle n'est écrite de tête : chaque aliment de la table et chaque mot précis se recalculent ici depuis la ligne de la
   table officielle Ciqual 2025 (Anses) qu'ils citent, ou depuis le mélange de ses lignes. */
import test from "node:test";
import assert from "node:assert/strict";
import { CIQUAL } from "../../src/domain/ciqual.js";
import { CIQUAL_OF, PRODUCTS, RECIPES, sourceOf } from "../../src/domain/food-sources.js";
import { FOODS, PRECISE, getFood, parseMeal } from "../../src/domain/nutrition.js";
import { LINES } from "../../src/domain/food-lines.js";
import { searchFoods, tableFood } from "../../src/engine/food.js";

const KEYS = /** @type {const} */ (["kcal", "protein", "carbs", "fat"]);
/** @type {Map<string, { name:string, kcal:number, protein:number, carbs:number, fat:number }>} */
const OFFICIAL = new Map(CIQUAL.split("\n").map(l => { const [code, name, kcal, protein, carbs, fat] = l.split("|"); return [code, { name, kcal: +kcal, protein: +protein, carbs: +carbs, fat: +fat }]; }));
/** @param {[string, number][]} parts un plat : des lignes officielles et leurs grammes */
const mix = parts => { const g = parts.reduce((s, x) => s + x[1], 0); return Object.fromEntries(KEYS.map(k => [k, parts.reduce((s, [c, q]) => s + /** @type {any} */ (OFFICIAL.get(c))[k] * q, 0) / g])); };
/** `mixed` : un plat calculé avant d'arrondir ses lignes, ici recalculé après. @param {any} got @param {any} want @param {string} who @param {boolean} [mixed] */
const same = (got, want, who, mixed) => { for (const k of KEYS) assert.ok(Math.abs(got[k] - want[k]) <= Math.max((k === "kcal" ? 0.51 : 0.11) * (mixed ? 2 : 1), want[k] * 0.006), `${who}, ${k} : ${got[k]} au lieu de ${want[k]}`); };

test("la table officielle est entière et propre : plus de 3 300 lignes, des énergies qui se tiennent", () => {
  assert.ok(OFFICIAL.size > 3300, String(OFFICIAL.size));
  for (const [code, x] of OFFICIAL) assert.ok(/^\d+$/.test(code) && x.name && KEYS.every(k => Number.isFinite(x[k]) && x[k] >= 0) && x.kcal <= 900 && x.protein + x.carbs + x.fat <= 101.5, `${code} ${x.name}`);
});

test("chaque aliment de la table recopie sa ligne officielle, ou se recalcule depuis les siennes", () => {
  let official = 0;
  for (const f of FOODS) {
    const code = CIQUAL_OF[f.id], recipe = RECIPES[f.id];
    assert.ok(sourceOf(f.id) || f.kcal === 0, `${f.id} n'a pas de source`);
    if (code) { assert.ok(OFFICIAL.has(code), `${f.id} : ligne ${code}`); same(f, OFFICIAL.get(code), f.id); official += 1; }
    else if (recipe) { same(f, mix(recipe), f.id, true); official += 1; }
    else if (f.kcal > 0) assert.ok(PRODUCTS[f.id] >= 30, `${f.id} : médiane de ${PRODUCTS[f.id]} produits`);
  }
  assert.ok(official >= 168, `${official} sur ${FOODS.length}`);
});

test("chaque mot précis cite sa source, et ses chiffres sont les siens", () => {
  const seen = new Set(); let labels = 0;
  for (const [id, word, name, kcal, protein, carbs, fat, from, portion] of LINES) {
    const v = { kcal: +kcal, protein: +protein, carbs: +carbs, fat: +fat }, who = `« ${word} »`;
    assert.ok(getFood(id), `${who} : aliment ${id}`); assert.ok(!seen.has(word), `${who} en double`); seen.add(word);
    assert.ok(name && word === word.toLowerCase() && !/[^a-z0-9 ]/.test(word), who);
    if (from[0] === "m") { labels += 1; assert.ok(+from.slice(1) >= 8, `${who} : ${from}`); assert.ok(Math.abs(4 * v.protein + 4 * v.carbs + 9 * v.fat - v.kcal) <= Math.max(20, v.kcal * 0.14), `${who} : ${JSON.stringify(v)}`); }
    else if (from[0] === "r") same(v, mix(/** @type {[string, number][]} */ (from.slice(1).split("+").map(p => { const [c, g] = p.split("*"); return [c, +g]; }))), who, true);
    else { assert.ok(OFFICIAL.has(from), `${who} : ligne ${from}`); same(v, OFFICIAL.get(from), who); }
    if (portion) assert.ok(+portion >= 20 && +portion <= 400, who);
  }
  assert.equal(PRECISE.size, LINES.length); assert.ok(LINES.length > 480 && labels < 60, `${LINES.length} mots, ${labels} médianes`);
});

test("le mot tapé prend sa ligne à lui, au gramme et à la calorie", () => {
  for (const [t, kcal, name] of /** @type {[string, number, string][]} */ ([["200 g de petits pois", 122, "Petits pois"], ["200 g de brocolis", 60, "Brocoli"], ["100 g de lentilles crues", 327, "Lentilles (crues)"],
    ["100 g de lentilles", 125, "Lentilles cuites"], ["150 g de cabillaud", 150, "Cabillaud"], ["un kiri", 51, "Kiri"], ["un snickers", 241, "Snickers"], ["50 g de comté", 207, "Comté"]])) {
    const i = /** @type {any} */ (parseMeal(t)).items; assert.deepEqual([i.length, i[0].name, i[0].kcal], [1, name, kcal], t);
  }
  assert.equal(searchFoods("petits pois")[0].name, "Petits pois");
  assert.equal(tableFood("Haricots verts")?.kcal, 29); assert.equal(tableFood("Légumes")?.kcal, 29); assert.equal(tableFood("Bidule"), undefined);
});
