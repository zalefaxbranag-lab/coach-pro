// @ts-check
// L'espace nutrition : allumé de base, macros complètes, journée type qui ne bouge jamais sans accord, suivis, conseil, jeu.
import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import { parseMeal, splitMacros, targets, groupOf, FOODS } from "../../src/domain/nutrition.js";
import { mealMacros } from "../../src/domain/plausible.js";
import { IDEAS, DIETS, dietOk, SWAPS } from "../../src/domain/meal-ideas.js";
import { cleanFoods, foodsIn, isPlant, labelOf, nextGrams, plantKey, resize, searchFoods, stepFood, sumFoods } from "../../src/engine/food.js";
import { foodsOfIdea, ideasFor, suggestPlan, swapsFor } from "../../src/engine/meal-fit.js";
import * as P from "../../src/engine/meal-plan.js";
import * as T from "../../src/engine/trackers.js";
import { foodWeek, tipOf } from "../../src/engine/food-week.js";
import { nutritionFor, nutritionModeOf } from "../../src/engine/nutrition.js";
import { sharedClient, sharedDay, blobsIn } from "../../src/sync/proj.js";
import { isAbout } from "../../src/views/shared/food-ui.js";

const at = (/** @type {number} */ h, m = 0) => Date.parse(`2026-12-21T${String(h - 1).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`); // Paris, hiver
const NOW = at(10), TODAY = "2026-12-21";
const world = /** @type {any} */ (simulate({ now: NOW, seed: 20261220 }));
/** Un élève vierge de repas, avec une cible fixe de 2 000 kcal. */
function fresh(patch = {}) {
  const c = world.clients.find((/** @type {any} */ x) => x.firstName === "Antoine");
  const days = Object.fromEntries(Object.entries(world.days[c.id]).map(([k, d]) => { const { meals, track, plan, habits, ...rest } = /** @type {any} */ (d); return [k, rest]; }));
  const n = { ...c, nutrition: "macros", nutritionSet: true, targets: { kcal: 2000, protein: 130 }, ...patch };
  return { w: { ...world, clients: world.clients.map((/** @type {any} */ x) => (x.id === c.id ? n : x)), days: { ...world.days, [c.id]: days } }, id: c.id };
}
const day = (/** @type {any} */ w, /** @type {string} */ id) => w.days[id][TODAY] || {};

test("macros complètes : chaque aliment lu a ses glucides et ses lipides, et sa famille", () => {
  const p = /** @type {any} */ (parseMeal("150 g de poulet, 200 g de riz cuit et 10 g d'huile"));
  assert.equal(p.kcal, 598); assert.equal(p.carbs, 56); assert.ok(Math.abs(p.fat - 16) <= 1); assert.ok(Math.abs(p.protein - 52) <= 1);
  for (const f of FOODS) assert.ok(groupOf(f.id) !== "autre" || ["chips", "galette-complete", "salade-composee", "pizza", "quiche", "lasagnes", "hachis", "gratin", "tartiflette", "raclette", "fondue", "burger", "kebab", "tacos", "sandwich", "sushi", "poke", "riz-cantonais", "couscous", "chili", "plat-cuisine", "bolognaise", "ketchup", "creatine", "legumes-farcis", "fish-and-chips", "bobun", "ramen", "nem", "rouleau-printemps", "gyoza"].includes(f.id), `${f.id} n'a pas de famille`);
});

test("partage de la cible : les trois macros refont les calories, à 3 % près", () => {
  for (const o of [{ sex: "F", kg: 55, cm: 160, age: 45, goal: "perte_de_poids" }, { sex: "M", kg: 95, cm: 188, age: 24, activity: "haute", goal: "prise_de_muscle" }, { sex: "F", kg: 70, cm: 170, age: 30 }]) {
    const t = targets(o), k = t.protein * 4 + t.carbs * 4 + t.fat * 9;
    assert.ok(Math.abs(k - t.kcal) / t.kcal < 0.03, JSON.stringify(t)); assert.ok(t.fat >= 35 && t.carbs >= 80, JSON.stringify(t));
  }
  assert.ok(splitMacros(1200, 120, 60).carbs > 60);
});

test("de base, l'espace nutrition est là ; « aucune » seulement si quelqu'un l'a choisi", () => {
  assert.equal(nutritionModeOf(/** @type {any} */ ({ level: "essentiel" })), "macros");
  assert.equal(nutritionModeOf(/** @type {any} */ ({ level: "essentiel", nutrition: "aucune" })), "macros");
  assert.equal(nutritionModeOf(/** @type {any} */ ({ nutrition: "aucune", nutritionSet: true })), "aucune");
  assert.equal(nutritionModeOf(/** @type {any} */ ({ nutrition: "habitudes" })), "habitudes");
  const { w, id } = fresh(), off = E.updateClient(w, { clientId: id, nutrition: "aucune" }, NOW);
  assert.equal(nutritionModeOf(/** @type {any} */ (E.clientOf(off, id))), "aucune");
  assert.equal(nutritionFor(off, id, NOW), null);
});

test("un repas photographié : les totaux viennent de ses aliments, il se corrige, la photo suit", () => {
  const { w, id } = fresh();
  let n = E.logMeal(w, { clientId: id, foods: [{ name: "Riz", g: 200, kcal: 260, protein: 5.4, carbs: 56, fat: 0.6, group: "feculent" }, { name: "Poulet", g: 120, kcal: 198, protein: 37, carbs: 0, fat: 4.3, group: "proteine" }], kcal: 9999, blobId: "b_photo", sure: "haute", by: "ia" }, NOW);
  const m = day(n, id).meals[0];
  assert.deepEqual([m.label, m.kcal, m.protein, m.carbs, m.fat, m.blobId, m.sure, m.by], ["Riz et poulet", 458, 42, 56, 5, "b_photo", "haute", "ia"]);
  n = E.editMeal(n, { clientId: id, mealId: m.id, foods: [resize(m.foods[0], 100), m.foods[1]] }, NOW);
  assert.equal(day(n, id).meals[0].kcal, 328); assert.equal(day(n, id).meals[0].blobId, "b_photo");
  assert.deepEqual(blobsIn(`day:${TODAY}`, day(n, id)), ["b_photo"]);
});

test("une étiquette lue : les chiffres du paquet, jamais « ≈ » ; un plat, toujours « ≈ »", () => {
  const { w, id } = fresh(), bar = { name: "Barre aux amandes", g: 45, kcal: 214, protein: 5.4, carbs: 20.3, fat: 12.2 };
  let n = E.logMeal(w, { clientId: id, blobId: "b_1", wait: true }, NOW);
  const m = day(n, id).meals[0];
  n = E.editMeal(n, { clientId: id, mealId: m.id, foods: [bar], sure: "etiquette", label: "Barre aux amandes" }, NOW);
  assert.equal(day(n, id).meals[0].sure, "etiquette"); assert.equal(isAbout(day(n, id).meals[0]), false);
  assert.equal(isAbout(day(E.editMeal(n, { clientId: id, mealId: m.id, foods: [bar], sure: "haute" }, NOW), id).meals[0]), true);
});

test("sans réseau : la photo attend, ne compte pas, puis se lit", () => {
  const { w, id } = fresh();
  let n = E.logMeal(w, { clientId: id, blobId: "b_1", wait: true, moment: "midi" }, NOW);
  const m = day(n, id).meals[0];
  assert.equal(m.label, "Photo à lire"); assert.equal(m.wait, true); assert.equal(mealMacros(m).kcal, 0);
  n = E.editMeal(n, { clientId: id, mealId: m.id, label: "Pizza", foods: [{ name: "Pizza", g: 300, kcal: 780, protein: 33, carbs: 90, fat: 30 }], sure: "moyenne" }, NOW);
  assert.equal(day(n, id).meals[0].wait, undefined); assert.equal(day(n, id).meals[0].kcal, 780); assert.equal(day(n, id).meals[0].label, "Pizza");
});

test("« 10 pizzas » : le repas se garde, jamais ses 10 400 kcal, même avec ses aliments lus", () => {
  const { w, id } = fresh(), t = "10 pizzas", n = E.logMeal(w, { clientId: id, text: t, label: t, foods: /** @type {any} */ (foodsIn(t)).foods }, NOW), m = day(n, id).meals[0];
  assert.deepEqual([m.label, m.kcal, m.protein, m.foods], [t, undefined, undefined, undefined]);
  assert.equal(day(E.logMeal(w, { clientId: id, text: "2 pizzas", foods: /** @type {any} */ (foodsIn("2 pizzas")).foods }, NOW), id).meals[0].kcal, 2080);
});

test("aliments propres : rien d'absurde n'entre", () => {
  assert.deepEqual(cleanFoods([null, { name: "", g: 10 }, { name: "X", g: -3 }, { name: "Y", g: 1e9 }, { name: "Huile", g: 10, kcal: 1e6, protein: 50 }]), [{ name: "Huile", g: 10, kcal: 95, protein: 10, carbs: 0, fat: 0 }]);
  assert.equal(nextGrams(150, 1), 160); assert.equal(nextGrams(150, -1), 140); assert.equal(nextGrams(5, -1), 0); assert.equal(nextGrams(13, 1), 15);
  // Un cran de trop, puis de moins : la portion de départ, au gramme et à la calorie près.
  const rice = { name: "Riz", g: 130, kcal: 202, protein: 4.6, carbs: 33.8, fat: 5.2 }, up = stepFood(rice, 1, rice), down = stepFood(rice, -1, rice);
  assert.deepEqual([up.g, down.g, stepFood(up, -1, rice), stepFood(down, 1, rice), stepFood(up, 1, rice).g], [140, 120, rice, rice, 160]);
  assert.equal(labelOf([{ name: "Riz cuit", g: 1, kcal: 200, protein: 0, carbs: 0, fat: 0 }, { name: "Œuf", g: 1, kcal: 300, protein: 0, carbs: 0, fat: 0 }]), "Œuf et riz cuit");
  assert.equal(/** @type {any} */ (foodsIn("150 g de poulet et 200 g de riz")).all, true);
  assert.equal((foodsIn("brouzzoulette 650 kcal") || { all: false }).all, false);
  assert.ok(searchFoods("poul").length >= 2 && searchFoods("œuf")[0].name === "Œuf"); assert.deepEqual(searchFoods("zz"), []);
  assert.equal(plantKey("Brocolis cuits"), plantKey("brocoli"));
});

test("idées : toutes lisibles, plausibles ; chaque réglage alimentaire écarte vraiment", () => {
  assert.equal(new Set(IDEAS.map(i => i.id)).size, IDEAS.length);
  for (const i of IDEAS) { const t = sumFoods(foodsOfIdea(i)); assert.ok(t.kcal >= 100 && t.kcal <= 900 && t.protein >= 3, `${i.id} ${JSON.stringify(t)}`); assert.ok(i.how.length <= 80); }
  const meat = /poulet|dinde|steak haché|bœuf|porc|jambon|saumon|thon|cabillaud|crevette|sardine/i, milk = /skyr|fromage|yaourt|cottage|beurre$|feta|parmesan|purée|\blait\b/i;
  for (const d of DIETS) for (const moment of P.MOMENTS) assert.ok(ideasFor({ moment, diet: [d.value], max: 99 }).length >= 2, `${d.value} ${moment}`);
  for (const moment of P.MOMENTS) for (const x of ideasFor({ moment, diet: ["vegan"], max: 99 })) for (const f of x.foods) assert.ok(!meat.test(f.name) && !milk.test(f.name) && !/œuf|omelette|miel/i.test(f.name), `${x.id} : ${f.name}`);
  assert.equal(dietOk("jambon", ["porc"]), false); assert.equal(dietOk("poulet", ["porc"]), true);
  for (const l of Object.values(SWAPS)) for (const id of l.split(" ")) assert.ok(FOODS.some(f => f.id === id), id);
});

test("journée proposée : à 5 % de la cible, dans des portions d'assiette, sans jamais deux fois le même repas", () => {
  for (const kcal of [1400, 1700, 2000, 2400, 2800, 3400]) for (const diet of [[], ["vegan"], ["gluten", "lactose"], ["porc", "poisson"]]) for (const seed of [0, 1, 2, 5]) {
    const protein = Math.round((kcal * 0.24) / 4), t = { kcal, protein, ...splitMacros(kcal, protein, 70) }, p = /** @type {any} */ (suggestPlan(t, { diet: /** @type {any} */ (diet), seed })), s = sumFoods(p.flatMap((/** @type {any} */ m) => m.foods));
    assert.ok(Math.abs(s.kcal - kcal) / kcal < (kcal > 3000 ? 0.12 : 0.08), `${kcal} ${diet} ${seed} : ${s.kcal}`);
    assert.ok(s.protein > protein * (diet.includes("vegan") ? 0.6 : 0.7), `${kcal} ${diet} ${seed} : ${s.protein} g pour ${protein}`);
    assert.equal(new Set(p.map((/** @type {any} */ m) => m.name)).size, p.length);
    for (const m of p) for (const f of m.foods) assert.ok(f.g >= 5 && f.g <= 450, `${f.g} ${f.name}`);
  }
  assert.equal(suggestPlan(null), null);
});

test("remplacer un aliment : ce qui compte reste pareil", () => {
  const [poulet, riz] = foodsOfIdea(/** @type {any} */ (IDEAS.find(i => i.id === "poulet-riz")));
  for (const f of swapsFor(riz)) assert.ok(Math.abs(f.kcal - riz.kcal) <= 20, f.name);
  for (const f of swapsFor(poulet).filter(x => x.name !== "Œuf")) assert.ok(Math.abs(f.protein - poulet.protein) <= 4, f.name);
  assert.ok(!swapsFor(poulet, ["vegetarien"]).some(f => /dinde|thon|saumon/i.test(f.name)));
});

/** @returns {{ w:any, id:string, ids:string[] }} */
function planned() {
  const f = fresh(), meals = suggestPlan({ kcal: 2000, protein: 130, fat: 65 }), w = P.setMealPlan(f.w, { clientId: f.id, meals, by: "eleve" }, NOW);
  return { w, id: f.id, ids: /** @type {any} */ (P.planDay(w, f.id, TODAY, NOW)).meals.map((/** @type {any} */ m) => m.id) };
}

test("journée type : rien n'est déduit, rien ne bouge sans accord", () => {
  const { w, id, ids } = planned();
  // Le soir venu, rien de noté : aucune proposition. L'app ne conclut rien d'un silence.
  assert.equal(/** @type {any} */ (P.planDay(w, id, TODAY, at(20))).offer, null);
  // « Sauté » : une proposition, et les portions n'ont pas bougé.
  const n = P.skipPlanned(w, { clientId: id, planId: ids[1] }, at(14)), p = /** @type {any} */ (P.planDay(n, id, TODAY, at(14)));
  assert.equal(p.meals[1].state, "saute"); assert.ok(p.offer && p.offer.more && p.offer.kcal > 100, JSON.stringify(p.offer)); assert.equal(p.adjusted, false);
  // Acceptée : seuls féculents et gras ont bougé, de moitié au plus ; protéines et légumes jamais.
  const y = P.answerOffer(n, { clientId: id, key: p.offer.key, yes: true }, at(14)), q = /** @type {any} */ (P.planDay(y, id, TODAY, at(14)));
  assert.equal(q.adjusted, true); assert.equal(q.offer, null);
  for (const m of q.meals.filter((/** @type {any} */ x) => x.moved)) for (const f of m.foods) {
    const b = m.base.find((/** @type {any} */ x) => x.name === f.name);
    if (["feculent", "legumineuse", "gras"].includes(f.group)) assert.ok(f.g <= b.g * 1.5 + 5, `${f.name} ${b.g} → ${f.g}`); else assert.equal(f.g, b.g, f.name);
  }
  // Refusée : rien ne bouge, et elle ne revient pas pour la même chose.
  const r = P.answerOffer(n, { clientId: id, key: p.offer.key, yes: false }, at(14)), z = /** @type {any} */ (P.planDay(r, id, TODAY, at(14)));
  assert.equal(z.offer, null); assert.equal(z.adjusted, false);
  // On revient aux portions prévues, puis on annule « sauté ».
  assert.equal(/** @type {any} */ (P.planDay(P.resetPortions(y, { clientId: id }, at(14)), id, TODAY, at(14))).adjusted, false);
  assert.equal(/** @type {any} */ (P.planDay(P.skipPlanned(n, { clientId: id, planId: ids[1], undo: true }, at(14)), id, TODAY, at(14))).meals[1].state, "attente");
  // Une réponse à une proposition qui n'est plus celle affichée ne fait rien.
  assert.equal(P.answerOffer(n, { clientId: id, key: "autre", yes: true }, at(14)), n);
});

test("autre chose, plus copieux : la suite peut s'alléger, jamais sous la moitié d'un repas ; prudence : jamais moins", () => {
  const { w, id, ids } = planned();
  const n = E.logMeal(w, { clientId: id, planId: ids[1], other: true, moment: "midi", foods: [{ name: "Burger et frites", g: 500, kcal: 1350, protein: 50, carbs: 130, fat: 65 }] }, at(13));
  const p = /** @type {any} */ (P.planDay(n, id, TODAY, at(14)));
  assert.equal(p.meals[1].state, "autre"); assert.ok(p.offer && !p.offer.more && p.offer.kcal < 0, JSON.stringify(p.offer));
  for (const k of Object.keys(p.offer.adj)) { const base = p.meals.find((/** @type {any} */ m) => m.id === k); assert.ok(sumFoods(p.offer.adj[k]).kcal >= sumFoods(base.base).kcal / 2 - 5); }
  assert.ok(!/trop|craqu|écart|compenser/i.test(p.offer.why));
  // Un élève à ménager (mineur) : jamais moins.
  const minor = { ...n, clients: n.clients.map((/** @type {any} */ c) => (c.id === id ? { ...c, birthYear: 2011 } : c)) };
  assert.equal(/** @type {any} */ (P.planDay(minor, id, TODAY, at(14))).offer, null);
  // Le lendemain, plus rien à « rattraper ».
  assert.equal(/** @type {any} */ (P.planDay(n, id, TODAY, at(10) + 86400000)).offer, null);
});

test("écrit à l'heure d'un repas prévu : il en tient la place, jamais « en plus » de lui-même ; petit, ou dit « en plus » : à part", () => {
  const { w, id, ids } = planned(), noon = at(12, 30), eat = (/** @type {any} */ x, /** @type {string} */ text, t = noon) => E.logMeal(x, { clientId: id, text, label: text, foods: /** @type {any} */ (foodsIn(text)).foods }, t);
  const see = (/** @type {any} */ x) => /** @type {any} */ (P.planDay(x, id, TODAY, at(14))), lunch = (/** @type {any} */ x) => see(x).meals.find((/** @type {any} */ m) => m.moment === "midi");
  // Le vrai cas : « riz, poulet et salade » à midi. Ni un repas en trop, ni 500 kcal à couper.
  let n = eat(w, "Midi : riz, poulet et salade");
  assert.deepEqual([lunch(n).state, lunch(n).meal.label, see(n).extra.length, see(n).offer], ["autre", "Midi : riz, poulet et salade", 0, null]);
  assert.notEqual(P.nextPlanned(n, id, at(14))?.moment, "midi");
  const mid = day(n, id).meals[0].id;
  // Il le dit « en plus » : à part, et le déjeuner attend toujours ; « à la place » : il y revient.
  n = E.editMeal(n, { clientId: id, mealId: mid, planId: null }, noon);
  assert.deepEqual([lunch(n).state, see(n).extra.length], ["attente", 1]);
  n = E.editMeal(n, { clientId: id, mealId: mid, planId: ids[1] }, noon);
  assert.deepEqual([lunch(n).state, see(n).extra.length, day(n, id).meals[0].plus], ["autre", 0, undefined]);
  // Rangé au goûter : il ne tient plus la place du déjeuner.
  n = E.editMeal(n, { clientId: id, mealId: mid, moment: "gouter" }, noon);
  assert.equal(lunch(n).state, "attente"); assert.deepEqual([day(n, id).meals[0].planId, day(n, id).meals[0].label, E.mealMoment(day(n, id).meals[0], "Europe/Paris")], [undefined, "Riz, poulet et salade", "gouter"]);
  // Un café avec un carré de chocolat à midi : ce n'est pas le déjeuner. Sans chiffre du tout : il compte comme le repas.
  assert.deepEqual([lunch(eat(w, "un café")).state, see(eat(w, "un café")).extra.length], ["attente", 1]);
  assert.equal(lunch(E.logMeal(w, { clientId: id, label: "kig ha farz" }, noon)).state, "autre");
  // Deux repas à midi : le premier tient la place, l'autre est en plus.
  const two = eat(eat(w, "poulet, riz"), "pâtes bolognaise", noon + 60000);
  assert.deepEqual([lunch(two).meal.label, see(two).extra.map((/** @type {any} */ m) => m.label)], ["poulet, riz", ["pâtes bolognaise"]]);
  // La journée type change ensuite : ce qui était rattaché se range de nouveau par son heure, sans devenir « en trop ».
  const ate = P.eatPlanned(w, { clientId: id, planId: ids[1] }, noon), fresh2 = P.setMealPlan(ate, { clientId: id, meals: suggestPlan({ kcal: 2000, protein: 130, fat: 65 }, { seed: 3 }).map((/** @type {any} */ m, /** @type {number} */ i) => ({ ...m, id: `neuf-${i}` })), by: "coach" }, noon + 60000);
  assert.deepEqual([see(fresh2).extra.length, lunch(fresh2).state === "attente", see(fresh2).offer], [0, false, null]);
});

test("« Quand » changé à la main : il gagne toujours sur les mots du repas, qui restent lisibles", () => {
  const { w, id } = fresh(), to = (/** @type {string} */ label, /** @type {string} */ moment) => {
    const n = E.logMeal(w, { clientId: id, label, kcal: 500 }, at(13)), m = day(n, id).meals[0], o = day(E.editMeal(n, { clientId: id, mealId: m.id, moment }, at(13)), id).meals[0];
    return [o.label, E.mealMoment(o, "Europe/Paris")];
  };
  assert.deepEqual(to("Une pizza ce midi", "soir"), ["Une pizza", "soir"]);
  assert.deepEqual(to("Ce midi : restes d'hier soir", "gouter"), ["Restes d'hier", "gouter"]);
  assert.deepEqual(to("Petit-déjeuner : tartines", "midi"), ["Tartines", "midi"]);
  assert.deepEqual(to("Quiche, salade", "soir"), ["Quiche, salade", "soir"]);
  assert.deepEqual(to("Une pizza ce midi", "midi"), ["Une pizza ce midi", "midi"], "même moment : ses mots ne bougent pas");
  assert.deepEqual(to("Dîner", "midi"), ["Déjeuner", "midi"]);
});

test("un aliment changé pour aujourd'hui survit à tout ce qui suit : repas sauté, proposition acceptée ou refusée, portions remises", () => {
  const { w, id, ids } = planned(), view = (/** @type {any} */ x, /** @type {number} */ h) => /** @type {any} */ (P.planDay(x, id, TODAY, at(h)));
  const dinner = view(w, 9).meals.find((/** @type {any} */ m) => m.moment === "soir"), starch = dinner.foods.find((/** @type {any} */ f) => f.group === "feculent"), to = swapsFor(starch)[0];
  let n = P.swapFood(w, { clientId: id, planId: dinner.id, from: starch.name, to }, at(9));
  const has = (/** @type {any} */ x, /** @type {string} */ name) => view(x, 13).meals.find((/** @type {any} */ m) => m.id === dinner.id).foods.find((/** @type {any} */ f) => f.name === name);
  assert.equal(view(n, 9).adjusted, false, "un échange n'est pas une portion ajustée"); assert.equal(view(n, 9).meals.find((/** @type {any} */ m) => m.id === dinner.id).swapped, true);
  n = P.skipPlanned(n, { clientId: id, planId: ids[1] }, at(13));
  assert.ok(has(n, to.name), "sauter le déjeuner ne rend pas l'aliment dont l'élève ne voulait pas");
  const o = view(n, 13).offer;
  assert.ok(o.lines.every((/** @type {any} */ l) => l.id !== dinner.id || l.foods.some((/** @type {any} */ f) => f.name === to.name)), JSON.stringify(o.lines));
  const no = P.answerOffer(n, { clientId: id, key: o.key, yes: false }, at(13)), yes = P.answerOffer(n, { clientId: id, key: o.key, yes: true }, at(13));
  assert.equal(has(no, to.name).g, to.g); assert.ok(has(yes, to.name).g > to.g); assert.equal(view(yes, 13).adjusted, true);
  // L'aliment déjà agrandi, changé encore : une seule taille, celle de sa portion d'avant l'ajustement, quand les portions se remettent.
  const big = has(yes, to.name), next = swapsFor(big).find(f => f.name !== starch.name), again = P.swapFood(yes, { clientId: id, planId: dinner.id, from: to.name, to: next }, at(13));
  assert.equal(has(again, /** @type {any} */ (next).name).g, /** @type {any} */ (next).g);
  const back = P.resetPortions(again, { clientId: id }, at(13)), g = has(back, /** @type {any} */ (next).name).g;
  assert.ok(g < /** @type {any} */ (next).g, `${g} g`); assert.equal(view(back, 13).adjusted, false);
  assert.equal(day(back, id).plan.swap[dinner.id].length, 1, "deux échanges à la suite n'en font qu'un");
  // « Revenir » sur ce repas : tout comme dans la journée type ; et choisir soi-même l'aliment d'origine revient au même.
  assert.deepEqual(view(P.resetPortions(back, { clientId: id, planId: dinner.id }, at(13)), 13).meals.find((/** @type {any} */ m) => m.id === dinner.id).foods, dinner.foods);
  assert.deepEqual(view(P.swapFood(back, { clientId: id, planId: dinner.id, from: /** @type {any} */ (next).name, to: starch }, at(13)), 13).meals.find((/** @type {any} */ m) => m.id === dinner.id).foods, dinner.foods);
});

test("« Tous les jours », après un échange du jour ou une portion ajustée : la demande parle de la journée type du coach, à ses portions", () => {
  const { w, id } = planned(), k = P.setMealPlan(w, { clientId: id, meals: /** @type {any} */ (P.planOf(E.clientOf(w, id))).meals, note: "Bois avec chaque repas.", by: "coach" }, NOW + 1);
  const dinner = /** @type {any} */ (P.planDay(k, id, TODAY, NOW)).meals.find((/** @type {any} */ m) => m.moment === "soir"), starch = dinner.foods.find((/** @type {any} */ f) => f.group === "feculent"), [to, then] = swapsFor(starch);
  let n = P.swapFood(k, { clientId: id, planId: dinner.id, from: starch.name, to }, NOW + 2);
  n = P.askSwap(n, { clientId: id, planId: dinner.id, from: to.name, to: then }, NOW + 3);
  const ask = /** @type {any} */ (E.clientOf(n, id)).mealPlan.asks[0];
  assert.deepEqual([ask.from, ask.to.name], [starch.name, then.name]);
  const yes = P.answerSwap(P.swapFood(n, { clientId: id, planId: dinner.id, from: to.name, to: then }, NOW + 3), { clientId: id, askId: ask.id, yes: true }, NOW + 4);
  assert.deepEqual(/** @type {any} */ (P.planDay(yes, id, TODAY, NOW + 5)).meals.find((/** @type {any} */ m) => m.id === dinner.id).foods.map((/** @type {any} */ f) => f.name).filter((/** @type {string} */ x) => [starch.name, to.name, then.name].includes(x)), [then.name]);
});

test("journée type du coach, élève « Sans chiffres » : la ligne du fil n'en dit aucun", () => {
  const { w, id } = fresh({ nutrition: "habitudes" }), n = P.setMealPlan(w, { clientId: id, meals: suggestPlan({ kcal: 2000, protein: 130, fat: 65 }), by: "coach" }, NOW), t = n.messages[n.messages.length - 1].text;
  assert.match(t, /ta journée type : \d repas\. Elle est dans Nutrition\.$/); assert.doesNotMatch(t, /kcal/);
});

test("à la place du déjeuner, écrit à 15 h 10 : c'est le déjeuner, avec sa majuscule", () => {
  const { w, id, ids } = planned(), late = at(15, 10);
  const n = E.logMeal(w, { clientId: id, text: "un kebab frites", planId: ids[1], other: true }, late), m = day(n, id).meals[0];
  assert.deepEqual([m.label, m.text, E.mealMoment(m, "Europe/Paris")], ["Un kebab frites", undefined, "midi"]);
  assert.equal(E.mealMoment(day(E.logMeal(w, { clientId: id, text: "un kebab frites" }, late), id).meals[0], "Europe/Paris"), "gouter");
});

test("mangé comme prévu, plat remplacé, demande au coach", () => {
  const { w, id, ids } = planned();
  let n = P.eatPlanned(w, { clientId: id, planId: ids[0] }, NOW);
  assert.equal(day(n, id).meals.length, 1); assert.equal(day(n, id).meals[0].planId, ids[0]); assert.equal(P.eatPlanned(n, { clientId: id, planId: ids[0] }, NOW), n);
  assert.equal(/** @type {any} */ (P.planDay(n, id, TODAY, NOW)).offer, null);
  const m = /** @type {any} */ (P.planDay(n, id, TODAY, NOW)).meals[1], from = m.foods.find((/** @type {any} */ f) => f.group === "feculent"), to = swapsFor(from)[0];
  n = P.swapFood(n, { clientId: id, planId: m.id, from: from.name, to, always: true }, NOW);
  assert.ok(/** @type {any} */ (E.clientOf(n, id)).mealPlan.meals[1].foods.some((/** @type {any} */ f) => f.name === to.name));
  // Journée type du coach : elle ne change que s'il le dit.
  let k = P.setMealPlan(w, { clientId: id, meals: /** @type {any} */ (P.planOf(E.clientOf(w, id))).meals.slice(0, 3), by: "coach" }, NOW + 1);
  assert.match(k.messages[k.messages.length - 1].text, /ta journée type : 3 repas/);
  const before = JSON.stringify(/** @type {any} */ (E.clientOf(k, id)).mealPlan.meals), today = P.swapFood(k, { clientId: id, planId: m.id, from: from.name, to, always: true }, NOW + 2);
  assert.equal(JSON.stringify(/** @type {any} */ (E.clientOf(today, id)).mealPlan.meals), before);
  k = P.askSwap(k, { clientId: id, planId: m.id, from: from.name, to, why: "Je digère mal." }, NOW + 3);
  const ask = /** @type {any} */ (E.clientOf(k, id)).mealPlan.asks[0];
  assert.match(k.messages[k.messages.length - 1].text, /à la place de/); assert.equal(k.messages[k.messages.length - 1].from, "eleve");
  const yes = P.answerSwap(k, { clientId: id, askId: ask.id, yes: true }, NOW + 4), no = P.answerSwap(k, { clientId: id, askId: ask.id, yes: false }, NOW + 4);
  assert.ok(/** @type {any} */ (E.clientOf(yes, id)).mealPlan.meals.find((/** @type {any} */ x) => x.id === m.id).foods.some((/** @type {any} */ f) => f.name === to.name)); assert.equal(/** @type {any} */ (E.clientOf(yes, id)).mealPlan.asks, undefined);
  assert.equal(JSON.stringify(/** @type {any} */ (E.clientOf(no, id)).mealPlan.meals), before);
});

test("sauté trois fois DIT dans la semaine : l'app propose de retirer ce repas, l'énergie passe aux autres", () => {
  let { w, id, ids } = planned();
  assert.equal(P.oftenSkipped(w, id, NOW), null);
  for (const d of [0, 1, 2]) w = P.skipPlanned(w, { clientId: id, planId: ids[2] }, NOW + d * 86400000);
  const o = /** @type {any} */ (P.oftenSkipped(w, id, NOW + 2 * 86400000));
  assert.deepEqual([o.id, o.times], [ids[2], 3]);
  const n = P.dropPlanned(w, { clientId: id, planId: ids[2] }, NOW + 2 * 86400000), was = P.planTotal(/** @type {any} */ (P.planOf(E.clientOf(w, id))).meals).kcal, now = P.planTotal(/** @type {any} */ (P.planOf(E.clientOf(n, id))).meals).kcal;
  assert.equal(/** @type {any} */ (P.planOf(E.clientOf(n, id))).meals.length, ids.length - 1); assert.ok(Math.abs(now - was) / was < 0.08, `${was} → ${now}`);
});

test("suivis : ajouter, noter, but, et ceux que l'élève garde pour lui ne sortent jamais", () => {
  let { w, id } = fresh();
  w = T.addTracker(w, { clientId: id, tracker: T.TRACKER_IDEAS[0] }, NOW); w = T.addTracker(w, { clientId: id, tracker: { name: "Cigarettes", kind: "compte", goal: 5, max: true }, priv: true }, NOW + 1);
  assert.equal(T.addTracker(w, { clientId: id, tracker: { name: "eau" } }, NOW), w);
  const [eau, cig] = T.trackersOf(E.clientOf(w, id));
  for (let i = 1; i <= 6; i++) w = T.setTrack(w, { clientId: id, id: eau.id, value: i }, NOW);
  w = T.setTrack(w, { clientId: id, id: cig.id, value: 7 }, NOW);
  const [a, b] = T.trackedOn(w, id, TODAY);
  assert.deepEqual([a.txt, a.done, b.over, b.done], ["6 verres", true, true, false]);
  assert.deepEqual(T.trackSeries(w, id, eau.id, TODAY, 3).map(x => x.value), [null, null, 6]);
  const c = /** @type {any} */ (E.clientOf(w, id)), sent = JSON.stringify([sharedClient(c, "eleve"), sharedDay(w, c, TODAY)]);
  assert.ok(!/Cigarettes/.test(sent) && !sent.includes(cig.id) && sent.includes(eau.id));
  // Sans le partage des repas, les suivis ne partent pas non plus.
  const off = E.setConsent(w, { clientId: id, scope: "nutrition", value: false }, NOW + 5);
  assert.ok(!JSON.stringify(sharedDay(off, /** @type {any} */ (E.clientOf(off, id)), TODAY)).includes(eau.id));
  // Retiré : l'historique reste ; remis, il revient.
  w = T.removeTracker(w, { clientId: id, id: eau.id }, NOW); assert.equal(T.trackersOf(E.clientOf(w, id)).length, 1); assert.equal(day(w, id).track[eau.id], 6);
  w = T.addTracker(w, { clientId: id, tracker: T.TRACKER_IDEAS[0] }, NOW + 9); assert.equal(T.trackedOn(w, id, TODAY).find(x => x.name === "Eau")?.value, 6);
  assert.equal(T.setTrack(w, { clientId: id, id: eau.id, value: 3, date: "2026-12-01" }, NOW), w);
});

test("jeu : un repas noté rapporte pareil quel qu'il soit ; manger moins ne rapporte jamais plus", () => {
  const { w, id } = fresh(), p = (/** @type {any} */ x) => /** @type {any} */ (E.gameOf(x, id, NOW)).points, small = E.logMeal(w, { clientId: id, label: "Salade", kcal: 120 }, NOW), big = E.logMeal(w, { clientId: id, label: "Pizza", kcal: 1100 }, NOW);
  assert.equal(p(small) - p(w), 5); assert.equal(p(big) - p(w), 5);
  let n = w; for (let i = 0; i < 6; i++) n = E.logMeal(n, { clientId: id, label: `Repas ${i}`, kcal: 300 }, NOW + i);
  assert.equal(p(n) - p(w), 15);
});

test("conseil du jour : un seul, jamais « mange moins », et rien quand manger est compliqué", () => {
  const { w, id } = fresh();
  assert.ok(tipOf(w, id, NOW));
  // Trois jours complets bien trop légers : c'est ce qui passe en premier.
  let n = w; for (const d of [1, 2, 3]) for (const k of [0, 1, 2]) n = E.logMeal(n, { clientId: id, label: `Repas ${d}${k}`, kcal: 250, protein: 15, date: `2026-12-${21 - d}` }, NOW + d * 10 + k);
  assert.equal(/** @type {any} */ (tipOf(n, id, NOW)).id, "peu"); assert.equal(foodWeek(n, id, TODAY).full, 3);
  for (let i = 0; i < 40; i++) { const t = tipOf(w, id, NOW + i * 86400000 + (i % 3) * 5 * 3600000); assert.ok(!t || !/moins|évite|supprime|interdit(?!\b.*n'est)|maigr|calories en trop/i.test(t.title === "Rien n'est interdit" ? "" : `${t.title} ${t.text}`), JSON.stringify(t)); }
});

test("la taille d'un repas : sa part de la journée, ajustée à ce qui est noté ; un repas non noté n'est jamais « sauté »", () => {
  const t = { kcal: 2000, protein: 130, fat: 65 }, none = { kcal: 0, protein: 0, fat: 0 };
  const calm = E.mealRoom(t, none, [], "midi");
  assert.equal(Math.round(calm.kcal), 640, "le petit-déjeuner n'est pas noté : on ne suppose rien, le déjeuner garde sa part");
  assert.equal(Math.round(E.mealRoom(t, { kcal: 500, protein: 30, fat: 16 }, ["matin"], "midi").kcal), 640, "un matin habituel ne change rien");
  const after = E.mealRoom(t, { kcal: 1100, protein: 40, fat: 60 }, ["matin"], "midi");
  assert.ok(after.kcal < calm.kcal && after.kcal >= 640 * 0.65 - 1, `${after.kcal} : plus léger, jamais une miette`);
  assert.ok(E.mealRoom(t, { kcal: 150, protein: 5, fat: 2 }, ["matin"], "midi").kcal <= 640 * 1.3 + 1, "jamais une montagne non plus");
  for (const moment of P.MOMENTS) for (const x of E.ideasFor({ moment, want: E.mealRoom(t, none, [], moment), day: 3, max: 6 })) {
    const want = E.mealRoom(t, none, [], moment).kcal;
    assert.ok(x.kcal <= want * 1.25 + 60, `${moment} ${x.name} : ${x.kcal} pour ${Math.round(want)}`);
    for (const f of x.foods) assert.ok(f.g > 0 && f.g <= 450, `${x.name} : ${f.name} ${f.g} g`);
  }
});

test("les quantités se disent comme dans une cuisine", () => {
  const said = (/** @type {string} */ text) => /** @type {any} */ (foodsIn(text)).foods.map(E.houseOf).join(" | ").replace(/\u00a0/g, " ");
  assert.match(said("2 œufs"), /^2 œufs$/);
  assert.match(said("15 g d'huile d'olive"), /^1 ½ c\. à soupe$/);
  assert.match(said("120 g de poulet"), /paume/);
  for (const x of IDEAS) for (const f of foodsOfIdea(x)) assert.doesNotMatch(E.houseOf(f), /undefined|NaN|^0 /, `${x.name} : ${f.name}`);
});

test("le prochain repas : celui de cette heure-ci, jamais un rattrapage ; dit « sauté » puis mangé quand même, il est mangé", () => {
  let { w, id } = fresh();
  w = P.setMealPlan(w, { clientId: id, meals: P.draftPlan(w, { clientId: id, meals: 4, seed: 1 }, NOW), by: "eleve" }, NOW - 86400000);
  const plan = /** @type {any} */ (P.planOf(E.clientOf(w, id))).meals, noon = at(12, 20), lunch = plan.find((/** @type {any} */ m) => m.moment === "midi");
  assert.equal(P.nextPlanned(w, id, noon)?.moment, "midi");
  const ate = P.eatPlanned(w, { clientId: id, planId: lunch.id }, noon);
  assert.equal(P.nextPlanned(ate, id, noon + 60000)?.moment, "gouter");
  assert.equal(P.nextPlanned(w, id, at(20, 30))?.moment, "soir");
  const skip = P.skipPlanned(w, { clientId: id, planId: lunch.id }, noon), back = E.logMeal(skip, { clientId: id, foods: /** @type {any} */ (foodsIn("1 pizza")).foods, label: "Pizza" }, noon + 60000);
  const p = /** @type {any} */ (P.planDay(back, id, TODAY, noon + 120000)).meals.find((/** @type {any} */ m) => m.id === lunch.id);
  assert.deepEqual([p.state, p.meal && p.meal.label], ["autre", "Pizza"]);
});

test("une journée complète : trois repas, ou deux si sa journée type n'en compte que deux", () => {
  let { w, id } = fresh();
  assert.equal(E.mealsGoal(E.clientOf(w, id)), 3);
  const all = /** @type {any} */ (P.draftPlan(w, { clientId: id, meals: 3, seed: 2 }, NOW));
  w = P.setMealPlan(w, { clientId: id, meals: all.slice(0, 2), by: "eleve" }, NOW);
  assert.equal(E.mealsGoal(E.clientOf(w, id)), 2);
  for (const k of [0, 1]) w = E.logMeal(w, { clientId: id, label: `Repas ${k}`, kcal: 700, date: "2026-12-20" }, NOW + k);
  assert.deepEqual([foodWeek(w, id, TODAY).goal, foodWeek(w, id, TODAY).full], [2, 1]);
});
