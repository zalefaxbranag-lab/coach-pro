// @ts-check
// La touche Entrée fait ce qu'elle dit (src/ui/enter.js) : « suivant » va au champ d'après, « OK » range le clavier. Vu en vrai : sur
// « Crée ton espace », « suivant » après le prénom envoyait le formulaire vide, avec une erreur rouge.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { enterKey, hasMouse, readyToType } from "../../src/ui/enter.js";

/** Une page à trois champs. @param {{ values?: string[], says?: string[], form?: boolean }} [o] */
function page({ values = ["", "", ""], says = ["next", "next", "go"], form = true } = {}) {
  /** @type {any} */
  const box = { querySelectorAll: () => all }, log = /** @type {string[]} */ ([]);
  const all = values.map((value, i) => ({ tagName: "INPUT", type: "text", value, getAttribute: () => says[i], focus: () => log.push(`champ ${i + 1}`), blur: () => log.push("rangé"),
    closest: (/** @type {string} */ css) => (css === "form" ? (form ? box : null) : box), parentNode: box }));
  const press = (/** @type {number} */ i, more = {}) => { let sent = true; enterKey({ key: "Enter", target: all[i], defaultPrevented: false, preventDefault: () => { sent = false; }, ...more }); return [...log.splice(0), sent ? "envoyé" : ""].filter(Boolean).join(", "); };
  return { press, box, log };
}

test("« suivant » va au champ d'après, au lieu d'envoyer un formulaire à moitié vide", () => {
  assert.equal(page({ values: ["Samuel", "", ""] }).press(0), "champ 2");
  assert.equal(page({ values: ["Samuel", "s@exemple.fr", ""] }).press(1), "champ 3");
  assert.equal(page({ values: ["", "s@exemple.fr", ""] }).press(0), "champ 3", "le prochain champ vide");
});

test("tout est déjà rempli, ou dernier champ : Entrée envoie", () => {
  assert.equal(page({ values: ["Samuel", "s@exemple.fr", "motdepasse"] }).press(1), "envoyé");
  assert.equal(page({ values: ["Samuel", "s@exemple.fr", "motdepasse"] }).press(2), "envoyé");
});

test("hors d'un formulaire : le champ d'après, puis le clavier se range ; « OK » le range", () => {
  const p = page({ values: ["a", "b", "c"], says: ["next", "done", "next"], form: false });
  assert.equal(p.press(0), "champ 2");
  assert.equal(p.press(1), "rangé");
  assert.equal(p.press(2), "rangé");
});

test("une composition en cours (accents, clavier chinois) ou une autre touche : rien", () => {
  const p = page();
  assert.equal(p.press(0, { isComposing: true }), "envoyé");
  assert.equal(p.press(0, { key: "a" }), "envoyé");
});

afterEach(() => { delete /** @type {any} */ (globalThis).window; });
test("curseur prêt dans le premier champ vide sur un ordinateur, jamais sur un téléphone (le clavier cacherait la page)", () => {
  const on = (/** @type {boolean} */ mouse) => { /** @type {any} */ (globalThis).window = { matchMedia: () => ({ matches: mouse }) }; };
  const p = page({ values: ["Samuel", "", ""] });
  on(false); readyToType(p.box); assert.deepEqual([hasMouse(), p.log.splice(0)], [false, []]);
  on(true); readyToType(p.box); assert.deepEqual([hasMouse(), p.log.splice(0)], [true, ["champ 2"]]);
  readyToType(null);
});
