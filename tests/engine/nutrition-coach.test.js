// @ts-check
// La nutrition vue par le coach : un échange demandé se règle sur le message même, les mots disent où il en est, la semaine se dit en une
// phrase juste, une journée type se reprend pour quelqu'un d'autre à sa taille.
import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import { DIETS, dietOk } from "../../src/domain/meal-ideas.js";
import { FOODS } from "../../src/domain/nutrition.js";
import { cleanFoods, foodOfTable, noDoses, plantName, sumFoods } from "../../src/engine/food.js";
import { swapsFor } from "../../src/engine/meal-fit.js";
import * as P from "../../src/engine/meal-plan.js";
import * as T from "../../src/engine/trackers.js";
import { foodSay, foodWeek } from "../../src/engine/food-week.js";
import { openQuestion } from "../../src/views/coach/queue-logic.js";

const NOW = Date.parse("2026-12-21T09:00:00Z"), TODAY = "2026-12-21";
const RAW = /** @type {any} */ (E.syncWorld(simulate({ now: NOW, seed: 20261220 }), NOW));
/** Antoine, une cible fixe de 2 000 kcal, une journée type du coach, plus aucune question en attente. @param {any} [patch] @param {boolean} [plan] */
function fresh(patch = {}, plan = true) {
  const c = RAW.clients.find((/** @type {any} */ x) => x.firstName === "Antoine"), id = c.id;
  const days = Object.fromEntries(Object.entries(RAW.days[id]).map(([k, d]) => { const { meals, track, plan: p, habits, ...rest } = /** @type {any} */ (d); return [k, rest]; }));
  const n = { ...c, nutrition: "macros", nutritionSet: true, targets: { kcal: 2000, protein: 130 }, mealPlan: undefined, trackers: undefined, ...patch };
  const w = { ...RAW, clients: RAW.clients.map((/** @type {any} */ x) => (x.id === id ? n : x)), days: { ...RAW.days, [id]: days }, messages: RAW.messages.filter((/** @type {any} */ m) => m.clientId !== id) };
  return { id, w: plan ? E.setMealPlan(w, { clientId: id, meals: MENU, by: "coach" }, NOW - 864e5) : w };
}
const f = (/** @type {string} */ id, /** @type {number} */ g) => foodOfTable(id, g);
const MENU = [
  { id: "p1", moment: "matin", name: "Porridge banane et amandes", foods: [f("avoine", 70), f("lait", 200), f("banane", 120), f("oleagineux", 15)] },
  { id: "p2", moment: "midi", name: "Poulet, riz et haricots verts", foods: [f("poulet", 130), f("riz", 220), f("legumes", 200), f("huile", 10)] },
  { id: "p3", moment: "soir", name: "Omelette et salade", foods: [f("oeuf", 165), f("pain-complet", 80), f("salade", 80), f("huile", 10)] },
];
const planOf = (/** @type {any} */ w, /** @type {string} */ id) => /** @type {any} */ (P.planOf(E.clientOf(w, id)));
const last = (/** @type {any} */ w, /** @type {string} */ id) => w.messages.filter((/** @type {any} */ m) => m.clientId === id).pop();
const oats = f("avoine", 70), bread = () => /** @type {any} */ (swapsFor(oats, [], "matin").find(x => x.name === "Pain complet"));

test("à la place d'un aliment : ce qui se mange à cette heure-là, un verre pour un verre, et jamais ce que la personne écarte", () => {
  assert.deepEqual(swapsFor(oats, [], "matin").map(x => x.name), ["Pain complet", "Céréales", "Biscottes", "Galettes de riz", "Pain de mie"], "pas de riz dans un porridge");
  assert.ok(swapsFor(f("riz", 200), [], "midi").every(x => !/avoine|biscotte/i.test(x.name)), "pas de flocons à la place du riz du midi");
  assert.deepEqual(swapsFor(f("lait", 200), [], "matin").map(x => [x.name, x.g]), [["Lait écrémé", 200], ["Boisson au soja", 200], ["Boisson végétale", 200]]);
  assert.ok(swapsFor(f("skyr", 150), [], "gouter").every(x => !/^(Lait|Boisson)/.test(x.name)), "pas un demi-litre de lait pour un skyr");
  const ids = new Map(FOODS.map(x => [x.name, x.id]));
  for (const { value } of DIETS) for (const x of FOODS) for (const m of /** @type {const} */ (["matin", "midi", "gouter", "soir"])) {
    for (const s of swapsFor(f(x.id, 100), [value], m)) assert.ok(dietOk(/** @type {string} */ (ids.get(s.name)), [value]), `${value} : ${s.name} à la place de ${x.name}`);
  }
  assert.ok(!swapsFor(oats, ["noix"], "matin").some(x => /céréales/i.test(x.name)) && !swapsFor(f("lait", 200), ["noix"], "matin").some(x => /végétale/.test(x.name)), "fruits à coque : ni muesli, ni boisson à l'amande");
});

test("un aliment changé : le nom du repas suit, seulement quand il ne dit plus vrai", () => {
  const [m] = MENU, put = (/** @type {string} */ from, /** @type {any} */ to) => m.foods.map(x => (x.name === from ? to : x));
  assert.equal(P.nameOf(/** @type {any} */ (m), put(oats.name, bread())), "Pain complet, banane et lait demi-écrémé");
  assert.equal(P.nameOf(/** @type {any} */ (m), put("Banane", f("pomme", 150))).startsWith("Porridge"), false, "la banane est dans le nom");
  assert.equal(P.nameOf(/** @type {any} */ (m), put("Lait demi-écrémé", f("lait-soja", 200))), m.name, "le lait n'y est pas");
  assert.equal(P.nameOf(/** @type {any} */ (m), m.foods), m.name);
  const { w, id } = fresh(), day = E.swapFood(w, { clientId: id, planId: "p1", from: oats.name, to: bread() }, NOW);
  assert.match(/** @type {any} */ (P.planDay(day, id, TODAY, NOW)).meals[0].name, /^Pain complet/);
  assert.equal(planOf(day, id).meals[0].name, m.name, "pour aujourd'hui seulement");
});

test("un échange demandé : la question ouverte le reconnaît, et le texte prêt ne dit jamais oui à la place du bouton", () => {
  const { w, id } = fresh(), n = E.askSwap(w, { clientId: id, planId: "p1", from: oats.name, to: bread() }, NOW), q = /** @type {any} */ (openQuestion(n, id, NOW + 60000));
  assert.match(last(n, id).text, /^Petit-déjeuner, dans ma journée type : pain complet à la place de flocons d'avoine, ça te va \?$/);
  assert.ok(q, "la question attend une réponse");
  const s = /** @type {any} */ (E.swapAsked(n, q));
  assert.deepEqual([s.state, s.from, s.to, s.moment, s.others], ["open", oats.name, "Pain complet", "matin", []]);
  const said = E.draftFor(n, q, NOW + 60000);
  assert.match(said, /J'ai vu ta demande, Antoine : pain complet à la place de flocons d'avoine\. Je regarde ta journée type et je te dis\./);
  assert.doesNotMatch(said, /bien sûr|comme tu veux|pommes de terre/i);
  // « Non » : rien ne change, et le texte prêt le dit gentiment.
  const no = E.answerSwap(n, { clientId: id, askId: s.id, yes: false }, NOW + 60000);
  assert.deepEqual(planOf(no, id).meals, planOf(w, id).meals);
  assert.equal(/** @type {any} */ (E.swapAsked(no, q)).state, "kept");
  assert.match(E.draftFor(no, q, NOW + 60000), /je préfère garder ton petit-déjeuner comme ça pour l'instant\. Dis-moi ce qui te gêne/);
  assert.equal(E.swapNo("gouter", "Antoine"), "Antoine, je préfère garder ta collation comme ça pour l'instant. Dis-moi ce qui te gêne : on trouvera autre chose qui te plaît.");
  // « D'accord » : la journée type change pour de bon, son nom aussi, le mot part, la question est réglée.
  const yes = E.answerSwap(n, { clientId: id, askId: s.id, yes: true }, NOW + 60000);
  assert.deepEqual(planOf(yes, id).meals[0].foods.map((/** @type {any} */ x) => x.name), ["Pain complet", "Lait demi-écrémé", "Banane", "Fruits à coque"]);
  assert.match(planOf(yes, id).meals[0].name, /^Pain complet/);
  assert.equal(last(yes, id).from, "coach");
  assert.equal(openQuestion(yes, id, NOW + 120000), null);
  assert.equal(planOf(yes, id).asks, undefined);
  // Le coach a changé le plan lui-même entre-temps : le texte dit « c'est fait ».
  const by = E.setMealPlan(n, { clientId: id, meals: planOf(yes, id).meals, by: "coach" }, NOW + 60000);
  assert.equal(/** @type {any} */ (E.swapAsked(by, q)).state, "done");
  assert.match(E.draftFor(by, q, NOW + 60000), /C'est fait, Antoine : pain complet à la place de flocons d'avoine dans ta journée type\./);
});

test("un échange et une autre question à la suite : les deux ont leur réponse, une douleur passe devant", () => {
  const { w, id } = fresh();
  const ask = (/** @type {string} */ text) => { const a = E.askSwap(w, { clientId: id, planId: "p1", from: oats.name, to: bread() }, NOW), b = E.sendMessage(a, { clientId: id, from: "eleve", kind: "texte", text }, NOW + 1000), q = /** @type {any} */ (openQuestion(b, id, NOW + 60000)); return [E.draftFor(b, q, NOW + 60000), E.swapAsked(b, q)]; };
  const [both, s] = /** @type {[string, any]} */ (ask("Je dois mettre des gants pour le tirage ?"));
  assert.equal(s.others.length, 1);
  assert.match(both, /Et pour l'échange dans ta journée type, je regarde et je te dis\.$/);
  assert.ok(both.length > 90, both);
  const [hurt] = /** @type {[string, any]} */ (ask("J'ai une douleur dans la poitrine quand je monte les escaliers"));
  assert.match(hurt, /15|112|médecin/, "un signe grave : lui d'abord");
});

test("sa semaine en une phrase : juste, sans reproche, et rien quand on ne sait pas", () => {
  const { w, id } = fresh();
  /** Sept jours de trois repas. @param {(i: number) => any[]} meal @param {number} [n] */
  const eat = (meal, n = 6) => { let x = w; for (let i = 1; i <= n; i++) for (const m of ["matin", "midi", "soir"]) x = E.logMeal(x, { clientId: id, date: E.todayOf(E.clientOf(w, id), NOW - i * 864e5), moment: m, foods: meal(i) }, NOW - i * 864e5); return x; };
  assert.equal(foodSay(w, id, NOW), null, "rien de noté : rien à dire");
  const VEG = ["Carottes", "Courgettes", "Brocolis", "Épinards", "Poivrons", "Tomates", "Aubergine", "Concombre", "Chou"];
  const good = (/** @type {number} */ i) => cleanFoods([f("poulet", 130), f("riz", 200), { ...f("legumes", 150), name: VEG[i] }, f("huile", 8), f("skyr", 60)]);
  const say = (/** @type {any} */ x) => /** @type {any} */ (foodSay(x, id, NOW) || {}).id;
  assert.equal(foodSay(eat(good, 2), id, NOW), null, "deux journées : trop peu pour une moyenne");
  assert.equal(say(eat(good)), "vegetaux", "six légumes différents en six jours");
  assert.equal(say(eat(i => [...good(i), { ...f("fruit", 80), name: ["Pomme", "Kiwi", "Poire", "Raisin", "Mangue", "Orange", "Prune"][i] }])), "bien");
  assert.equal(say(eat(() => cleanFoods([f("skyr", 200), f("banane", 100)]))), "peu");
  assert.equal(say(eat(() => cleanFoods([f("pates", 380), f("beurre", 20)]))), "proteines");
  assert.equal(say(eat(i => [...good(i), f("huile", 35)])), "beaucoup");
  for (const x of [eat(good), eat(() => cleanFoods([f("skyr", 200)])), eat(i => [...good(i), f("huile", 30)])]) assert.doesNotMatch(JSON.stringify(foodSay(x, id, NOW)), /trop mang|craqu|écart|triche|mauvais/i);
  // Aliments inconnus (repas écrits en un mot) : pas de leçon sur les légumes.
  let blind = w; for (let i = 1; i <= 6; i++) for (const m of ["matin", "midi", "soir"]) blind = E.logMeal(blind, { clientId: id, date: E.todayOf(E.clientOf(w, id), NOW - i * 864e5), moment: m, label: "Plat du jour", kcal: 660, protein: 42 }, NOW - i * 864e5);
  assert.equal(foodWeek(blind, id, TODAY).known, 0);
  assert.equal(say(blind), "bien");
});

test("la journée d'aujourd'hui, pas finie, n'entre pas dans la moyenne ; une semaine passée se lit en entier", () => {
  let { w, id } = fresh();
  for (const [d, k] of /** @type {[number, number][]} */ ([[1, 700], [2, 700], [0, 300]])) for (const m of ["matin", "midi", "soir"]) w = E.logMeal(w, { clientId: id, date: E.todayOf(E.clientOf(w, id), NOW - d * 864e5), moment: m, label: "Repas", kcal: k, protein: 30 }, NOW - d * 864e5);
  const now = foodWeek(w, id, TODAY);
  assert.deepEqual([now.full, now.avg.kcal], [2, 2100]);
  assert.deepEqual([foodWeek(w, id, TODAY, undefined, "").full, foodWeek(w, id, "2026-12-20", undefined, TODAY).full], [3, 2]);
  assert.equal(plantName("Brocoli rôti"), "Brocoli");
  assert.equal(plantName("Tomates cerises rôties"), "Tomates cerises");
  assert.equal(plantName("Haricots verts"), "Haricots verts");
});

test("la journée d'un autre, à la bonne taille : mêmes plats, le repère de la personne", () => {
  const big = P.fitPlan(/** @type {any} */ (MENU), { kcal: 2700, protein: 170, fat: 80 }), t = P.planTotal(big);
  assert.ok(Math.abs(t.kcal - 2700) / 2700 < 0.08, `${t.kcal} kcal`);
  assert.deepEqual(big.map(m => m.foods.map(x => x.name)), MENU.map(m => m.foods.map(x => x.name)));
  assert.deepEqual(P.fitPlan(/** @type {any} */ (MENU), null), MENU);
  assert.ok(big.every(m => sumFoods(m.foods).kcal > sumFoods(/** @type {any} */ (MENU.find(x => x.id === m.id)).foods).kcal));
});

test("un repère choisi par l'élève est à son nom, le coach peut le reprendre, et il se recalcule", () => {
  const { w, id } = fresh({ targets: undefined }, false), who = E.clientOf(w, id), at = (/** @type {any} */ x) => /** @type {any} */ (E.nutritionFor(x, id, NOW)), app = at(w).target.kcal;
  const n = E.updateClient(w, { clientId: id, patch: { targets: { kcal: 2300, protein: 150, by: "eleve" } } }, NOW), say = (/** @type {any} */ x) => at(x).why.replace(/[\u00a0\u202f]/g, " ");
  assert.deepEqual([at(n).target.kcal, at(n).target.byCoach, at(n).target.mine], [2300, true, true]);
  assert.match(say(n), /^Ta cible : 2 300 kcal/);
  assert.equal(/** @type {any} */ (E.coachNutrition(n, id, NOW)).target.mine, true, "le coach le sait");
  const c = E.updateClient(n, { clientId: id, targets: { kcal: 2400, protein: 160 } }, NOW);
  assert.equal(at(c).target.mine, undefined); assert.match(say(c), /^Cible fixée par Léa : 2 400 kcal/);
  const back = E.updateClient(n, { clientId: id, patch: { targets: null } }, NOW);
  assert.deepEqual([at(back).target.kcal, at(back).target.byCoach], [app, false]);
  assert.ok(who && E.coachSees(who, "corps") && !(/** @type {any} */ (E.coachNutrition(w, id, NOW)).kgOff));
});

test("repas gardés pour soi : le coach ne lit ni le repère choisi ni la journée type de l'élève ; les siens, si", () => {
  const { w, id } = fresh({ targets: undefined }, false), n0 = E.updateClient(w, { clientId: id, patch: { targets: { kcal: 2347, protein: 111, by: "eleve" } } }, NOW);
  const n1 = P.setMealPlan(n0, { clientId: id, meals: MENU, by: "eleve" }, NOW), n = T.addTracker(n1, { clientId: id, tracker: { name: "Café", kind: "compte" }, by: "eleve" }, NOW);
  const off = E.setConsent(n, { clientId: id, scope: "nutrition", value: false }, NOW + 1), whole = /** @type {any} */ (E.clientOf(off, id)), seen = /** @type {any} */ (E.coachClient(whole));
  assert.equal(E.coachClient(/** @type {any} */ (E.clientOf(n, id))), E.clientOf(n, id), "partagés : le même objet");
  assert.deepEqual([seen.mealPlan, seen.targets, seen.trackers], [undefined, undefined, undefined]);
  assert.equal(E.coachClient(whole), seen, "une fois lue, la même");
  const nut = /** @type {any} */ (E.coachNutrition(off, id, NOW)); assert.ok(!nut.target || (nut.target.kcal !== 2347 && !nut.target.byCoach));
  assert.equal(/** @type {any} */ (E.nutritionFor(off, id, NOW)).target.kcal, 2347, "l'élève garde le sien");
  // Écrits par le coach : il les lit toujours.
  const his = P.setMealPlan(E.updateClient(off, { clientId: id, targets: { kcal: 2100, protein: 120 } }, NOW), { clientId: id, meals: MENU.slice(0, 2), by: "coach" }, NOW + 2), c = /** @type {any} */ (E.coachClient(/** @type {any} */ (E.clientOf(his, id))));
  assert.equal(c.targets.kcal, 2100); assert.equal(c.mealPlan.meals.length, 2);
});

test("« Sans chiffres » : les grammes écrits dans le nom d'un repas ne s'affichent pas, le reste ne bouge pas", () => {
  for (const [a, b] of [["1 skyr, 80 g de céréales, 1 banane, 20 g de fruits à coque", "1 skyr, céréales, 1 banane, fruits à coque"], ["150g de poulet, 200 g de riz", "Poulet, riz"], ["un steak de 150 g et des frites", "Un steak et des frites"],
    ["riz (200 g) et poulet (150 g)", "Riz et poulet"], ["environ 150 grammes de pâtes", "Pâtes"], ["2 x 125 g de yaourt", "Yaourt"], ["33 cl de bière", "Bière"], ["1,5 l d'eau", "Eau"], ["200ml de lait + 40 g d'avoine", "Lait + avoine"]]) assert.equal(noDoses(a), b);
  for (const x of ["fromage blanc 0 %", "pizza 4 fromages", "1 galette bretonne", "2 grandes tartines", "un gâteau", "glace 2 boules", "80 g", ""]) assert.equal(noDoses(x), x);
});

test("un bravo sur un repas : une fois, avec le nom du plat dans le message", () => {
  let { w, id } = fresh();
  w = E.logMeal(w, { clientId: id, id: "m1", moment: "midi", foods: [f("saumon", 130), f("riz", 180)] }, NOW);
  const a = E.cheerMeal(w, { clientId: id, date: TODAY, mealId: "m1", text: "Belle assiette !", said: "Belle assiette ! Ton déjeuner d'aujourd'hui : Saumon et riz cuit." }, NOW);
  assert.equal(E.mealsOf(E.daysOf(a, id)[TODAY])[0].cheer?.text, "Belle assiette !");
  assert.equal(last(a, id).text, "Belle assiette ! Ton déjeuner d'aujourd'hui : Saumon et riz cuit.");
  assert.equal(E.cheerMeal(a, { clientId: id, date: TODAY, mealId: "m1", text: "Bien joué !" }, NOW), a, "un seul");
  assert.equal(E.cheerMeal(a, { clientId: id, date: TODAY, mealId: "inconnu", text: "Bien joué !" }, NOW), a);
});

test("deux semaines d'un suivi : seulement ce que le coach peut voir", () => {
  let { w, id } = fresh();
  w = E.addTracker(w, { clientId: id, tracker: { name: "Eau", icon: "droplet", kind: "compte", goal: 6, unit: "verres" }, by: "coach" }, NOW);
  const t = T.trackersOf(E.clientOf(w, id))[0];
  w = E.setTrack(w, { clientId: id, id: t.id, value: 4 }, NOW);
  const s = T.trackSeries(w, id, t.id, TODAY);
  assert.equal(s.length, 14);
  assert.equal(s[13].value, 4);
  assert.equal(T.trackSeries(w, id, t.id, TODAY, 14, {})[13].value, null, "pas partagé : rien");
  assert.deepEqual(T.trackSeries(w, id, "inconnu", TODAY), []);
});

test("montrer ses repas à son coach : la question attend sa réponse, une fois ; décidé plus tard, elle ne se pose pas", () => {
  const { w, id } = fresh(), c = E.clientOf(w, id), joined = c.invite.joinedAt, open = (/** @type {any} */ x) => E.shareOpen(E.clientOf(x, id), "nutrition");
  const arrive = (/** @type {any} */ consent) => ({ ...w, clients: w.clients.map((/** @type {any} */ x) => (x.id === id ? { ...x, consent: { ...x.consent, nutrition: false, ...consent } } : x)) });
  assert.equal(open(w), false, "déjà partagés : rien à demander");
  const w0 = arrive({ off: { nutrition: joined } });
  assert.equal(open(w0), true, "à l'arrivée, rien n'est coché d'avance : ce n'est pas une réponse");
  const kept = E.setConsent(w0, { clientId: id, scope: "nutrition", value: false, said: true }, NOW), k = E.clientOf(kept, id).consent;
  assert.deepEqual([open(kept), k.nutrition, k.off.nutrition, k.said], [false, false, joined, { nutrition: NOW }], "« Garder pour moi » : retenu, sans bouger la date de la coupure");
  assert.equal(E.setConsent(kept, { clientId: id, scope: "nutrition", value: false, said: true }, NOW + 1), kept, "une seule fois");
  assert.equal(E.setConsent(w0, { clientId: id, scope: "nutrition", value: false }, NOW), w0, "sans le dire : rien ne change");
  const cut = E.setConsent(E.setConsent(w0, { clientId: id, scope: "nutrition", value: true }, NOW - 9e5), { clientId: id, scope: "nutrition", value: false }, NOW);
  assert.equal(open(cut), false, "montrés puis coupés dans les réglages : c'est décidé");
  assert.equal(E.shareOpen(E.clientOf(RAW, "emilie"), "nutrition"), false, "la démo : Émilie a choisi il y a longtemps");
});
