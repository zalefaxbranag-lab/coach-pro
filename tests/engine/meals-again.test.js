// @ts-check
/* Refaire un repas déjà noté (« je mange pareil tous les midis ») : ce qui revient à cette heure-ci, ce qu'on commence à taper,
   « comme hier midi » ; jamais un repas noté avec un mot dur envers soi. */
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { setDay } from "../../src/lib/store.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";

const NOON = Date.parse("2026-12-21T12:30:00+01:00"), EVE = Date.parse("2026-12-21T20:00:00+01:00");
const base = simulate({ now: NOON, seed: DEMO_SEED });
/** Le monde de la démo, avec les repas d'Émilie (aucun au départ) : [jour, heure, libellé, texte ?]. @param {[string, string, string, string?][]} list */
const meals = list => list.reduce((w, [date, h, label, text], i) => setDay(w, "emilie", date, d => ({ ...d, meals: [...((d && d.meals) || []), { id: `m${i}`, at: Date.parse(`${date}T${h}:00+01:00`), label, by: "eleve", kcal: 500, protein: 20, ...(text ? { text } : {}) }] })), base);
/** @param {any} w @param {any} [o] @param {number} [now] */
const labels = (w, o, now = NOON) => E.mealsAgain(w, "emilie", now, o).list.map(x => x.meal.label);

test("à midi : ce qui revient à midi d'abord, puis le dernier, et rien du soir", () => {
  const w = meals([["2026-12-14", "12:40", "Poulet, riz"], ["2026-12-16", "13:00", "Poulet, riz"], ["2026-12-20", "12:10", "Quiche, salade"], ["2026-12-20", "20:10", "Soupe"], ["2026-12-01", "12:00", "Vieux plat"]]);
  assert.deepEqual(labels(w), ["Poulet, riz", "Quiche, salade"]);
  const a = E.mealsAgain(w, "emilie", NOON).list[0];
  assert.equal(a.times, 2); assert.equal(a.last, "2026-12-16");
  assert.deepEqual(labels(w, {}, EVE), ["Soupe"]);
});

test("un repas de midi déjà noté : plus rien à refaire, sauf ce qu'on tape", () => {
  const w = meals([["2026-12-20", "12:10", "Quiche, salade"], ["2026-12-19", "12:10", "Poulet, riz"], ["2026-12-21", "12:05", "Quiche, salade"]]);
  assert.deepEqual(labels(w), []);
  assert.deepEqual(labels(w, { text: "poul" }), ["Poulet, riz"]);
  assert.deepEqual(labels(w, { text: "qui" }), ["Quiche, salade"], "le reste se mange le soir : on peut la redire");
});

test("ce qu'on tape : chaque mot commence un mot du repas, d'aussi loin que deux mois", () => {
  const w = meals([["2026-11-10", "20:10", "Chili con carne, riz cuit", "chili con carne et riz"], ["2026-12-18", "12:10", "Riz cuit, dinde"], ["2026-10-01", "12:00", "Riz au lait"]]);
  assert.deepEqual(labels(w, { text: "riz" }), ["Riz cuit, dinde", "Chili con carne, riz cuit"], "celui de cette heure-ci d'abord");
  assert.deepEqual(labels(w, { text: "Chili riz" }), ["Chili con carne, riz cuit"]);
  assert.deepEqual(labels(w, { text: "ri" }), [], "deux lettres : trop tôt");
  assert.deepEqual(labels(w, { text: "Riz cuit, dinde" }), [], "tapé en entier : « Noter » suffit");
});

test("les mots qui renvoient à un repas : le jour, le moment, et rien d'autre à manger", () => {
  /** @type {[string, any][]} */
  const said = [
    ["Comme hier", { day: "hier", moment: null, to: null }],
    ["ce midi j'ai mangé comme hier", { day: "hier", moment: null, to: "midi" }],
    ["ce soir, pareil qu’hier midi", { day: "hier", moment: "midi", to: "soir" }],
    ["la même chose que lundi soir", { day: "lundi", moment: "soir", to: null }],
    ["idem avant-hier", { day: "avant", moment: null, to: null }],
    ["ce soir comme ce midi", { day: "jour", moment: "midi", to: "soir" }],
    ["Petit déj comme d'habitude", { day: null, moment: null, to: "matin", usual: true }],
    ["petit déjeuner habituel", { day: null, moment: null, to: "matin", usual: true }],
    ["comme la dernière fois", { day: null, moment: null, to: null, last: true }],
    ["j'ai fini les restes d'hier soir", { day: "hier", moment: "soir", to: null, rest: true }],
    ["ce midi restes d'hier", { day: "hier", moment: null, to: "midi", rest: true }],
    ["idem", { day: null, moment: null, to: null }],
    ["pareil", { day: null, moment: null, to: null }],
  ];
  for (const [t, want] of said) assert.deepEqual(E.sameMealAs(t), want, t);
  for (const t of ["comme hier avec du pain", "comme un goinfre", "j'ai mangé comme quatre", "hier", "pizza", "", "comme", "même", "j'ai fini les restes", "restes de pizza d'hier", "comme mon mari"]) assert.equal(E.sameMealAs(t), null, t);
  // En train de taper : le dernier mot n'est pas fini.
  for (const t of ["comme", "comme h", "comme hie", "pareil que lun", "comme d'hab"]) assert.ok(E.sameMealAs(t, { typing: true }), t);
  for (const t of ["comme x", "poulet", "com"]) assert.equal(E.sameMealAs(t, { typing: true }), null, t);
});

test("« comme hier midi », « pareil que samedi soir », « idem » : le bon jour, le bon moment", () => {
  const w = meals([["2026-12-20", "12:10", "Quiche, salade"], ["2026-12-20", "20:10", "Soupe"], ["2026-12-19", "20:10", "Pizza"], ["2026-12-18", "12:10", "Omelette"], ["2026-12-14", "12:10", "Gratin"]]);
  /** @param {string} text @param {number} [now] */
  const same = (text, now = NOON) => { const r = E.mealsAgain(w, "emilie", now, { text }); return [r.list.map(x => x.meal.label), r.day, r.moment, r.sure]; };
  assert.deepEqual(same("Comme hier"), [["Quiche, salade"], "2026-12-20", "midi", true]);
  assert.deepEqual(same("la même chose qu’hier soir"), [["Soupe"], "2026-12-20", "soir", true]);
  assert.deepEqual(same("pareil que samedi soir"), [["Pizza"], "2026-12-19", "soir", true]);
  assert.deepEqual(same("comme lundi"), [["Gratin"], "2026-12-14", "midi", true], "dit un lundi : celui d'avant");
  assert.deepEqual(same("les restes d'hier"), [["Soupe"], "2026-12-20", "soir", true], "les restes d'hier : le soir");
  assert.deepEqual(same("ce midi comme hier", EVE), [["Quiche, salade"], "2026-12-20", "midi", true], "dicté le soir : le midi dit compte");
  // Rien ce midi-là : les autres repas de ce jour-là, à l'élève de choisir ; rien du tout : c'est dit.
  assert.deepEqual(same("comme avant-hier"), [["Pizza"], "2026-12-19", null, false]);
  assert.deepEqual(same("comme jeudi"), [[], "2026-12-17", "midi", false]);
  // Sans jour : le dernier de ce moment-là, jamais noté d'office.
  assert.deepEqual(same("idem"), [["Quiche, salade"], null, "midi", false]);
  assert.deepEqual(same("comme la dernière fois"), [["Quiche, salade"], null, "midi", true]);
});

test("« comme d'habitude » : ce qui revient ; un seul, « Noter » suffit ; deux, à choisir", () => {
  const one = meals([["2026-12-14", "12:40", "Poulet, riz"], ["2026-12-16", "13:00", "Poulet, riz"], ["2026-12-20", "12:10", "Quiche"]]);
  const r = E.mealsAgain(one, "emilie", NOON, { text: "comme d'habitude" });
  assert.deepEqual([r.list.map(x => x.meal.label), r.sure], [["Poulet, riz"], true]);
  const two = meals([["2026-12-14", "12:40", "Poulet, riz"], ["2026-12-16", "13:00", "Poulet, riz"], ["2026-12-18", "12:10", "Quiche"], ["2026-12-20", "12:10", "Quiche"]]);
  assert.equal(E.mealsAgain(two, "emilie", NOON, { text: "comme d'habitude" }).sure, false);
});

test("jamais proposé : un repas noté avec un mot dur envers soi, « pizza d'hier », « comme hier »", () => {
  const w = meals([["2026-12-20", "12:10", "J'ai craqué, une pizza", "j'ai craqué, une pizza"], ["2026-12-19", "12:10", "Pizza d'hier"], ["2026-12-18", "12:10", "Comme hier"], ["2026-12-17", "12:10", "Quiche"]]);
  assert.deepEqual(labels(w), ["Quiche"]);
  assert.deepEqual(labels(w, { text: "pizza" }), []);
});

test("refait : les mêmes mots, les mêmes chiffres, et il compte aujourd'hui", () => {
  const w = meals([["2026-12-20", "12:10", "Quiche, salade", "quiche lorraine et salade"]]), m = E.mealsAgain(w, "emilie", NOON).list[0].meal;
  const n = E.logMeal(w, { clientId: "emilie", ...E.mealCopy(m) }, NOON), got = (E.daysOf(n, "emilie")["2026-12-21"].meals || [])[0];
  assert.deepEqual([got.label, got.text, got.kcal, got.protein, got.at, got.moment], ["Quiche, salade", "quiche lorraine et salade", 500, 20, NOON, undefined]);
  assert.notEqual(got.id, m.id);
  // « Ce midi, comme hier », dit le soir : il reste un repas de midi.
  const late = (E.daysOf(E.logMeal(w, { clientId: "emilie", ...E.mealCopy(m), moment: "midi" }, EVE), "emilie")["2026-12-21"].meals || [])[0];
  assert.equal(E.mealMoment(late, "Europe/Paris"), "midi");
  // Une énergie absurde d'autrefois n'est pas recopiée : elle se relit dans les mots.
  assert.equal(E.mealCopy({ id: "x", at: 0, label: "Pizza", by: "eleve", kcal: 936000 }).kcal, undefined);
});

test("un jour passé : au moment choisi, avec les jours d'avant ce jour-là", () => {
  const w = meals([["2026-12-20", "12:10", "Quiche, salade"], ["2026-12-19", "12:10", "Omelette"], ["2026-12-19", "20:10", "Soupe"]]);
  assert.deepEqual(labels(w, { date: "2026-12-20", moment: "soir" }), ["Soupe"]);
  assert.deepEqual(labels(w, { date: "2026-12-20" }), [], "aucun moment choisi : rien à deviner");
  assert.deepEqual(labels(w, { date: "2026-12-19", moment: "midi" }), []);
  assert.deepEqual(labels(w, { date: "2026-12-20", moment: "soir", text: "comme hier" }), ["Soupe"], "« hier », vu de ce jour-là");
  assert.deepEqual(labels(w, { date: "2026-12-20", text: "comme hier" }), ["Omelette", "Soupe"], "sans moment : tous ceux de ce jour-là");
});

test("sans élève, sans repas : une liste vide, jamais une erreur", () => {
  assert.deepEqual(E.mealsAgain(base, "personne", NOON).list, []);
  assert.deepEqual(labels(base), []);
  assert.deepEqual(labels(base, { text: "comme hier" }), []);
});
