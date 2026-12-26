// La liste de courses tirée de la journée type : des quantités à acheter, arrondies au-dessus, rangées par rayon.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

const NOW = tsAt("2026-12-21", 12, 20, "Europe/Paris"), W = E.syncWorld(simulate({ seed: 20261220, now: NOW }), NOW);
const F = (/** @type {string} */ name, /** @type {number} */ g, /** @type {string} */ group = "autre") => ({ name, g, kcal: 100, protein: 5, carbs: 10, fat: 2, group });
/** @param {any[]} foods @param {any[]} [rest] */
const with_ = (foods, rest) => /** @type {any} */ ({ ...W, clients: W.clients.map(c => (c.id === "julie" ? { ...c, mealPlan: { at: 1, by: "coach", meals: [{ id: "a", moment: "midi", foods }], ...(rest ? { rest: [{ id: "r", moment: "midi", foods: rest }] } : {}) } } : c)) });
/** @param {any} l @returns {Record<string, string>} */
const flat = l => Object.fromEntries(l.aisles.flatMap((/** @type {any} */ a) => a.items.map((/** @type {any} */ x) => [x.name, x.qty])));

test("liste de courses : le riz et les pâtes en poids sec, la viande en poids cru, les œufs et les fruits à la pièce, l'huile en centilitres", () => {
  const l = E.shoppingList(with_([F("Riz cuit", 200, "feculent"), F("Pâtes cuites", 100, "feculent"), F("Poulet", 100, "proteine"), F("Œuf", 110, "proteine"), F("Banane", 120, "fruit"), F("Huile d'olive", 10, "gras"), F("Lait demi-écrémé", 200, "laitage"), F("Eau", 500, "boisson")]), "julie", NOW, 7);
  assert.deepEqual(flat(l), { Bananes: "7", Poulet: "950 g", "Œufs": "14", "Lait demi-écrémé": "1,4 l", Riz: "550 g", "Pâtes": "350 g", "Huile d'olive": "7 cl" });
  assert.deepEqual(l?.aisles.map(a => a.name), ["Fruits et légumes", "Viandes, poissons, œufs", "Rayon frais", "Épicerie"]);
  assert.equal(l?.from, "2026-12-22"); assert.equal(l?.to, "2026-12-28"); assert.equal(l?.count, 7);
});

test("liste de courses : un même aliment ne fait qu'une ligne, un aliment inconnu y est aussi, et trois jours pèsent moins que sept", () => {
  const w = with_([F("Skyr", 150, "laitage"), F("skyr", 50, "laitage"), F("Kig ha farz", 300)]), a = flat(E.shoppingList(w, "julie", NOW, 7)), b = flat(E.shoppingList(w, "julie", NOW, 3));
  assert.deepEqual(a, { Skyr: "1,4 kg", "Kig ha farz": "2,1 kg" });
  assert.deepEqual(b, { Skyr: "600 g", "Kig ha farz": "900 g" });
});

test("liste de courses : les jours de repos suivent leur journée à eux ; sans journée type, pas de liste", () => {
  const w = with_([F("Riz cuit", 200, "feculent")], [F("Brocolis", 200, "legume")]), l = flat(E.shoppingList(w, "julie", NOW, 7));
  assert.ok(l.Riz && l.Brocolis, JSON.stringify(l));
  const me = E.clientOf(w, "julie"), days = Array.from({ length: 7 }, (_, i) => E.mealsFor(w, /** @type {any} */ (me), `2026-12-${22 + i}`, NOW)[0].foods[0].name), rest = days.filter(x => x === "Brocolis").length;
  assert.ok(rest > 0 && rest < 7, days.join());
  assert.equal(l.Brocolis, rest * 200 >= 950 ? `${(rest * 0.2).toFixed(1).replace(".", ",").replace(",0", "")} kg` : `${rest * 200} g`);
  assert.equal(E.shoppingList(W, "camille", NOW, 7), null);
});

test("liste de courses : une liste commencée garde ses jours ; le texte se colle dans des notes", () => {
  const w = with_([F("Riz cuit", 200, "feculent"), F("Pomme", 150, "fruit")]), l = E.shoppingList(w, "julie", NOW + 2 * 864e5, 3, "2026-12-22");
  assert.equal(l?.from, "2026-12-22"); assert.equal(l?.to, "2026-12-24");
  assert.equal(E.shoppingText(/** @type {any} */ (l)), "Fruits et légumes\n- Pommes : 3\n\nÉpicerie\n- Riz : 250 g");
  assert.ok(!/\d/.test(E.shoppingText(/** @type {any} */ (l), x => x.name)));
});
