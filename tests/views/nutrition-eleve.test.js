// @ts-check
// L'espace Nutrition de l'élève : allumé de base ; une photo devient des aliments et des macros, et n'est jamais perdue ; la journée type se
// suit, et rien ne bouge tant que l'élève ne l'a pas dit ET accepté ; ses suivis ; trois façons d'afficher. Vrais écrans, sans navigateur
// (tests/rendu.js), et le vrai client IA devant un faux relais.
import { test, mock, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { Screen } from "../../src/ui/screen.js";
import { ready } from "../../src/ui/lazy.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { readMeal, readWaiting, readingDone } from "../../src/views/student/meal-reader.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const DAY = "2026-12-21", TZ = "Europe/Paris", NOW = tsAt(DAY, 12, 20, TZ), ID = "julie";
const sp = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
const RAW = E.syncWorld(simulate({ now: NOW, seed: DEMO_SEED }), NOW);
/** Julie, sans journée type ni suivi (la démo lui en donne), sans repas noté aujourd'hui, dans un mode donné. @param {string} mode @returns {World} */
const julie = mode => {
  const w = E.updateClient(RAW, { clientId: ID, patch: { nutrition: mode } }, NOW), d = E.daysOf(w, ID)[DAY];
  return /** @type {any} */ ({ ...w, clients: w.clients.map(c => (c.id === ID ? { ...c, mealPlan: undefined, trackers: undefined, ownTrackers: undefined } : c)), days: { ...w.days, [ID]: { ...w.days[ID], [DAY]: { ...d, meals: [], plan: undefined, track: undefined, own: undefined } } } });
};
const me = () => /** @type {any} */ (E.clientOf(store.get(), ID));
const meals = (date = DAY) => E.mealsOf((E.daysOf(store.get(), ID) || {})[date]);
const open = (/** @type {World} */ w) => store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: ID } })).catch(() => {});
const at = (/** @type {string} */ path) => rendu(() => html`<${MemoryNav} start=${path}><${Screen}><${StudentShell} base="/eleve" mode="demo" /><//><//>`);
/** Un plan du coach, écrit hier. @param {World} w */
const planned = w => E.setMealPlan(w, { clientId: ID, meals: E.draftPlan(w, { clientId: ID, meals: 4, seed: 1 }, NOW), by: "coach" }, NOW - 864e5);

const realFetch = globalThis.fetch;
/** Ce que l'app a envoyé au relais. @type {any[]} */
let sent = [];
/** Le faux relais. @param {(input: any) => any} reply une réponse `{ ok, … }`, ou une erreur à lancer (réseau coupé) */
const relay = reply => { globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ _u, /** @type {any} */ o) => { const b = JSON.parse(o.body); sent.push(b); const r = reply(b.input); if (r instanceof Error) throw r; return new Response(JSON.stringify(r), { status: r.ok ? 200 : 502, headers: { "content-type": "application/json" } }); }); };
const PLATE = { ok: true, result: { kind: "repas", label: "Poulet, riz, brocolis", sure: "moyenne", foods: [
  { name: "Poulet", g: 130, kcal: 215, protein: 40, carbs: 0, fat: 5, group: "proteine" }, { name: "Riz cuit", g: 200, kcal: 260, protein: 5, carbs: 57, fat: 1, group: "feculent" }, { name: "Brocolis", g: 150, kcal: 51, protein: 4, carbs: 6, fat: 1, group: "legume" }],
  ask: { question: "De l'huile à la cuisson ?", options: [{ label: "Non" }, { label: "Une cuillère", add: { name: "Huile d'olive", g: 10, kcal: 90, protein: 0, carbs: 0, fat: 10, group: "gras" } }] } } };
const JPEG = () => new Blob([new Uint8Array([255, 216, 255, 224, 1, 2, 3])], { type: "image/jpeg" });
/** Une photo tout juste prise : le repas existe avant d'être lu. @param {string} id */
const shoot = id => store.update("Photo", w => E.logMeal(w, { clientId: ID, id, label: "Photo à lire", blobId: `blob-${id}`, wait: true, moment: "midi", date: DAY }, NOW));

/** Node n'a pas le lecteur de fichiers du navigateur : le même, en petit. */
class FileReader {
  /** @type {any} */ result = null; /** @type {any} */ onload = null; /** @type {any} */ onerror = null; error = null;
  /** @param {Blob} b */
  readAsDataURL(b) { void b.arrayBuffer().then(a => { this.result = `data:${b.type};base64,${Buffer.from(a).toString("base64")}`; this.onload(); }); }
}
/** @type {any} */ (globalThis).FileReader = FileReader;

before(async () => { await ready("nutrition"); mock.timers.enable({ apis: ["Date"], now: NOW }); });
after(() => { mock.timers.reset(); globalThis.fetch = realFetch; });
beforeEach(() => { sent = []; });

test("l'onglet Nutrition est là de base ; coupé, il disparaît, et se rallume depuis Moi", async () => {
  const bare = /** @type {any} */ ({ ...julie("macros") });
  bare.clients = bare.clients.map((/** @type {any} */ c) => { if (c.id !== ID) return c; const { nutrition: _n, nutritionSet: _s, ...rest } = c; return rest; });
  assert.equal(E.nutritionModeOf(E.clientOf(bare, ID)), "macros", "personne n'a rien choisi : allumé");
  await open(bare);
  const tabs = (/** @type {any} */ v) => v.nodes((/** @type {any} */ n) => n.type === "button" && /^(Aujourd'hui|Séances|Nutrition|Progrès|Messages|Moi)( |$)/.test(n.text.trim())).map((/** @type {any} */ n) => n.text.trim());
  assert.ok(tabs(at("/eleve")).includes("Nutrition"));
  await open(E.updateClient(julie("macros"), { clientId: ID, patch: { nutrition: "aucune" } }, NOW));
  assert.ok(!tabs(at("/eleve")).includes("Nutrition"), "coupée : plus d'onglet");
  assert.match(sp(at("/eleve/moi").text()), /Ma nutrition Coupée : touche pour la rallumer/);
  const off = at("/eleve/nutrition");
  assert.match(sp(off.text()), /La nutrition est coupée/);
  await off.tap("L'allumer");
  assert.equal(E.nutritionModeOf(me()), "macros");
  assert.match(sp(off.text()), /Prendre mon plat en photo/);
});

test("photo : notée avant d'être lue, puis ses aliments, ses macros et une seule question ; la photo part sans rien dire de la personne", async () => {
  await open(julie("macros"));
  shoot("p1");
  assert.equal(E.nutritionFor(store.get(), ID, NOW)?.eaten.kcal, 0);
  assert.match(sp(at("/eleve/nutrition").text()), /Photo à lire/);
  relay(() => PLATE);
  const r = await readMeal({ clientId: ID, date: DAY, mealId: "p1", file: JPEG() });
  assert.equal(r && r.state, "lu");
  assert.equal(r && r.ask && r.ask.options.length, 2);
  const m = meals()[0], n = /** @type {any} */ (E.nutritionFor(store.get(), ID, NOW));
  assert.deepEqual([m.label, m.kcal, m.protein, m.carbs, m.fat, m.wait, m.sure, m.blobId], ["Poulet, riz, brocolis", 526, 49, 63, 7, undefined, "moyenne", "blob-p1"]);
  assert.deepEqual([n.eaten.kcal, n.eaten.protein], [526, 49], "la journée compte aussitôt");
  assert.equal(sent.length, 1);
  assert.deepEqual(Object.keys(sent[0].input).sort(), ["data", "mediaType", "moment"], "ni prénom, ni poids, ni objectif");
  assert.doesNotMatch(JSON.stringify(sent[0]), /Julie|Moreau|Léa/);
});

test("photo : pas de plat, panne, sans réseau : rien n'est perdu", async () => {
  await open(julie("macros"));
  shoot("p2");
  relay(() => ({ ok: true, result: { kind: "rien", label: "", foods: [], sure: "basse" } }));
  assert.equal((await readMeal({ clientId: ID, date: DAY, mealId: "p2", file: JPEG() }))?.state, "rien");
  assert.equal(meals().length, 1, "c'est l'élève qui la retire");
  assert.match(sp(at("/eleve/nutrition").text()), /Aucun plat reconnu : touche pour l'écrire/);
  readingDone("p2");
  relay(() => new Error("réseau"));
  const off = await readMeal({ clientId: ID, date: DAY, mealId: "p2", file: JPEG() });
  assert.deepEqual([off?.state, off?.off, meals()[0].wait], ["panne", true, true]);
  assert.match(sp(off?.msg), /^Pas de réseau\. Ta photo est gardée/);
  readingDone("p2");
  // Une photo qui ne s'ouvre plus : on le dit, sans appeler personne, et le repas reste.
  sent = [];
  relay(() => PLATE);
  assert.equal((await readMeal({ clientId: ID, date: DAY, mealId: "p2" }))?.state, "panne");
  await readWaiting(ID);
  assert.equal(sent.length, 0);
  assert.equal(meals().length, 1);
});

test("photo : retirée pendant la lecture, elle ne revient pas ; ses mots suffisent, ou aident à la lire", async () => {
  await open(julie("macros"));
  shoot("p3");
  relay(() => { store.update("Retiré", w => E.removeMeal(w, { clientId: ID, mealId: "p3", date: DAY }, NOW)); return PLATE; });
  assert.equal(await readMeal({ clientId: ID, date: DAY, mealId: "p3", file: JPEG() }), null);
  assert.equal(meals().length, 0);
  shoot("p4");
  relay(() => PLATE);
  await readMeal({ clientId: ID, date: DAY, mealId: "p4", file: JPEG(), text: "poulet riz de la cantine" });
  assert.equal(sent.at(-1).input.text, "poulet riz de la cantine");
  assert.ok(sent.at(-1).input.data, "la photo et les mots, ensemble");
  // Corriger ce qui est déjà lu : ses mots et ce que l'app croyait, sans renvoyer la photo.
  await readMeal({ clientId: ID, date: DAY, mealId: "p4", text: "c'était du quinoa", before: meals()[0].foods });
  assert.equal(sent.at(-1).input.data, undefined);
  assert.equal(sent.at(-1).input.before.length, 3);
});

test("des mots graves dans un repas ne quittent pas le téléphone", async () => {
  await open(julie("macros"));
  store.update("Repas", w => E.logMeal(w, { clientId: ID, id: "p5", label: "Une soupe", text: "une soupe", date: DAY }, NOW));
  relay(() => PLATE);
  const r = await readMeal({ clientId: ID, date: DAY, mealId: "p5", text: "une soupe, et j'ai envie d'en finir avec la vie" });
  assert.equal(sent.length, 0, "rien n'est parti");
  assert.equal(r?.state, "panne");
  assert.equal(sp(r?.msg), "Ces mots restent sur ton téléphone.");
});

test("journée type : un repas prévu se note d'un toucher ; un repas non noté n'est jamais « sauté »", async () => {
  await open(planned(julie("macros")));
  const v = at("/eleve/nutrition");
  assert.match(sp(v.text()), /Maintenant/);
  assert.doesNotMatch(sp(v.text()), /On ajuste la suite|[Ss]auté/, "il est midi, le petit-déjeuner n'est pas noté : l'app ne suppose rien");
  const plan = /** @type {any} */ (E.planOf(me())), lunch = plan.meals.find((/** @type {any} */ m) => m.moment === "midi");
  await v.tap("Mangé");
  const m = meals()[0];
  assert.deepEqual([m.planId, m.foods?.length, E.mealMoment(m, TZ)], [lunch.id, lunch.foods.length, "midi"]);
  assert.match(sp(v.text()), /Prochain repas/);
  assert.doesNotMatch(sp(v.text()), /On ajuste la suite/, "mangé comme prévu : rien à proposer");
  await v.tap("Dîner : mangé");
  assert.equal(E.mealMoment(meals()[1], TZ), "soir", "coché à midi, c'est quand même le dîner");
});

test("journée type : « sauté » se dit, l'app propose, et rien ne bouge sans l'accord", async () => {
  for (const yes of [false, true]) {
    await open(planned(julie("macros")));
    const v = at("/eleve/nutrition"), dinner = () => /** @type {any} */ (E.planDay(store.get(), ID, DAY, NOW)).meals.find((/** @type {any} */ m) => m.moment === "soir");
    const base = dinner().kcal;
    await v.tap(/^Déjeuner : .*Voir le détail$/);
    await v.tap("Je l'ai sauté");
    assert.match(sp(v.text()), /On ajuste la suite \? Déjeuner sauté : la suite peut récupérer \d+ kcal\./);
    assert.equal(dinner().kcal, base, "une proposition, pas un changement");
    await v.tap(yes ? "D'accord" : "Je garde");
    assert.doesNotMatch(sp(v.text()), /On ajuste la suite/, "demandé une fois");
    if (yes) { assert.ok(dinner().kcal > base && dinner().kcal <= base * 1.36, `${base} → ${dinner().kcal}`); assert.match(sp(v.text()), /Tes portions sont ajustées pour aujourd'hui\./); }
    else assert.equal(dinner().kcal, base);
    // Demain, la journée type est intacte.
    const next = /** @type {any} */ (E.planDay(store.get(), ID, addDays(DAY, 1), NOW + 864e5));
    assert.equal(next.meals.find((/** @type {any} */ m) => m.moment === "soir").kcal, base);
  }
});

test("journée type du coach : changer un aliment vaut pour aujourd'hui ; pour tous les jours, c'est le coach qui dit oui", async () => {
  await open(planned(julie("macros")));
  const v = at("/eleve/nutrition"), lunch = () => /** @type {any} */ (E.planDay(store.get(), ID, DAY, NOW)).meals.find((/** @type {any} */ m) => m.moment === "midi"), from = lunch().foods[0].name;
  await v.tap(/^Déjeuner : .*Voir le détail$/);
  await v.tap(`Changer ${from}`);
  await v.tap("Tous les jours");
  assert.match(sp(v.text()), /C'est la journée type de Léa : ta demande part dans vos messages\./);
  const pick = v.nodes(n => n.type === "button" && n.props.class === "row")[0];
  await v.act(() => pick.props.onClick());
  assert.notEqual(lunch().foods[0].name, from, "changé pour aujourd'hui");
  assert.equal(/** @type {any} */ (E.planOf(me())).asks.length, 1, "la demande attend Léa");
  assert.equal(/** @type {any} */ (E.planOf(me())).meals.find((/** @type {any} */ m) => m.moment === "midi").foods[0].name, from, "sa journée type n'a pas bougé");
});

test("sans chiffres : ni calorie, ni gramme, ni macro sur aucune page ; « calories » ne dit jamais ce qu'il reste", async () => {
  const eat = (/** @type {World} */ w) => { let x = w; for (let n = 0; n < 6; n++) for (const [m, s] of [["matin", "60 g de flocons d'avoine, 150 g de skyr"], ["midi", "130 g de poulet, 200 g de riz cuit, 150 g de brocolis"], ["soir", "2 œufs, 80 g de pain, 200 g de courgettes"]]) x = E.logMeal(x, { clientId: ID, foods: /** @type {any} */ (E.foodsIn(s)).foods, moment: m, date: addDays(DAY, -n) }, NOW); return x; };
  await open(planned(eat(julie("habitudes"))));
  for (const p of ["", "/semaine", "/journee", "/idees", "/reglages"]) assert.doesNotMatch(sp(at(`/eleve/nutrition${p}`).text()).replace(/Calories, protéines, glucides, lipides|Le total du jour et la semaine|Calories et macros/g, ""), /\d ?kcal|\d ?g\b|restantes/, `page « ${p || "jour"} »`);
  assert.doesNotMatch(sp(at("/eleve").text()), /kcal/);
  await open(planned(eat(julie("calories"))));
  for (const p of ["", "/semaine"]) { const t = sp(at(`/eleve/nutrition${p}`).text()); assert.match(t, /kcal/); assert.doesNotMatch(t, /restantes|Reste \d|Glucides|Lipides/, p); }
  await open(planned(eat(julie("macros"))));
  assert.match(sp(at("/eleve/nutrition").text()), /restantes|Protéines \d+ \/ 105 g/);
});

test("« Refaire » : tous ses repas, ceux de cette heure-ci d'abord, même si le déjeuner est déjà noté ; un toucher note les mêmes aliments", async () => {
  let w = julie("macros");
  for (let n = 1; n <= 3; n++) for (const [m, s] of [["matin", "60 g de flocons d'avoine, 150 g de skyr"], ["midi", "130 g de poulet, 200 g de riz cuit"]]) w = E.logMeal(w, { clientId: ID, foods: /** @type {any} */ (E.foodsIn(s)).foods, moment: m, date: addDays(DAY, -n) }, NOW);
  await open(E.logMeal(w, { clientId: ID, foods: /** @type {any} */ (E.foodsIn("1 pomme")).foods, moment: "midi", date: DAY }, NOW));
  const v = at("/eleve/nutrition");
  await v.tap("Refaire");
  assert.match(sp(v.text()), /Refaire un repas/);
  await v.tap(/^Refaire ce repas : Riz cuit et poulet, .*3 fois$/);
  assert.equal(meals().length, 2);
  assert.deepEqual(meals()[1].foods?.map(f => f.g), [130, 200]);
  assert.equal(E.mealMoment(meals()[1], TZ), "midi");
});

test("suivre ce qu'on veut : l'eau d'un toucher, son propre suivi, gardé pour soi s'il le veut", async () => {
  await open(julie("macros"));
  const v = at("/eleve/nutrition");
  await v.tap("Eau");
  assert.match(sp(v.text()), /Eau 0 sur 6/);
  const water = E.trackedOn(store.get(), ID, DAY)[0];
  store.update("Verre", w => E.setTrack(w, { clientId: ID, id: water.id, value: 2 }, NOW));
  await v.act(() => {});
  assert.match(sp(v.text()), /Eau 2 sur 6/);
  store.update("Suivi", w => E.addTracker(w, { clientId: ID, tracker: { name: "Grignotage", kind: "compte", max: 2 }, by: "eleve", priv: true }, NOW));
  await v.act(() => {});
  assert.match(sp(v.text()), /Grignotage/);
  assert.equal(me().ownTrackers.length, 1, "à part : jamais envoyé au coach");
  assert.ok(!JSON.stringify(me().trackers).includes("Grignotage"));
});

test("ses repas ne partent pas chez son coach sans le lui demander : une question, après un premier repas noté, et une seule fois", async () => {
  const w0 = julie("macros"), c0 = E.clientOf(w0, ID), { joinedAt } = /** @type {any} */ (c0).invite;
  // Comme à l'arrivée par un lien : rien n'est coché d'avance, rien n'est noté.
  const fresh = /** @type {any} */ ({ ...w0, clients: w0.clients.map(c => (c.id === ID ? { ...c, consent: { ...c.consent, nutrition: false, off: { nutrition: joinedAt } } } : c)), days: { ...w0.days, [ID]: {} } });
  const meal = (/** @type {World} */ w, /** @type {string} */ s, /** @type {string} */ m) => E.logMeal(w, { clientId: ID, foods: /** @type {any} */ (E.foodsIn(s)).foods, moment: m, date: DAY }, NOW);
  const consent = () => /** @type {any} */ (me().consent);
  await open(fresh);
  for (const path of ["/eleve/nutrition", "/eleve"]) assert.doesNotMatch(sp(at(path).text()), /Montrer tes repas/, `${path} : rien de noté, rien à demander`);
  // « Garder pour moi ».
  await open(meal(fresh, "130 g de poulet, 200 g de riz cuit", "midi"));
  let v = at("/eleve/nutrition");
  assert.match(sp(v.text()), /Montrer tes repas à Léa \?/);
  assert.match(sp(v.text()), /Tes repas et leurs photos/);
  assert.doesNotMatch(sp(v.text()), /déjà notés/);
  await v.tap("Garder pour moi");
  assert.deepEqual([consent().nutrition, consent().said], [false, { nutrition: NOW }]);
  assert.doesNotMatch(sp(v.text()), /Montrer tes repas/, "c'est répondu");
  for (const path of ["/eleve/nutrition", "/eleve"]) assert.doesNotMatch(sp(at(path).text()), /Montrer tes repas/, `${path} : et ça le reste`);
  // Le plat photographié depuis l'accueil : la même question, là où l'élève vient de toucher.
  await open(meal(fresh, "130 g de poulet, 200 g de riz cuit", "midi"));
  v = at("/eleve");
  assert.match(sp(v.text()), /Ma journée.*Montrer tes repas à Léa \?/);
  await v.tap("Garder pour moi");
  assert.deepEqual(consent().said, { nutrition: NOW });
  assert.doesNotMatch(sp(v.text()), /Montrer tes repas/);
  // « Montrer » : ceux d'avant compris, c'est écrit.
  await open(meal(meal(fresh, "130 g de poulet, 200 g de riz cuit", "midi"), "150 g de skyr", "matin"));
  v = at("/eleve/nutrition");
  assert.match(sp(v.text()), /Les 2 déjà notés aussi\./);
  await v.tap("Montrer");
  assert.equal(consent().nutrition, true);
  assert.equal(E.mealsOf((E.coachDaysOf(store.get(), ID) || {})[DAY]).length, 2, "Léa a les deux");
  assert.doesNotMatch(sp(v.text()), /Montrer tes repas/);
});
