// @ts-check
// Après l'écran d'écoute (E5-07) : les mots ne reviennent plus, la porte reste ouverte un jour, et ce qui était à noter à côté n'est pas perdu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeListen, darkText, heardDark, listenState, withoutGrave } from "../../src/views/student/listen.js";

/** Un stockage de navigateur, sans navigateur. */
function memory() {
  /** @type {Map<string, string>} */
  const m = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (/** @type {string} */ k) => m.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { m.set(k, String(v)); }, removeItem: (/** @type {string} */ k) => { m.delete(k); } } });
  return m;
}
const H = 3600000, T0 = Date.UTC(2026, 11, 21, 9, 30);

test("L'écoute dure un jour, pour cet élève seulement ; « Masquer » la range pour le même temps", () => {
  const m = memory();
  assert.equal(listenState("julie", T0), "");
  heardDark("julie", T0);
  assert.equal(listenState("julie", T0), "ouverte");
  assert.equal(listenState("julie", T0 + 23 * H), "ouverte");
  assert.equal(listenState("julie", T0 + 24 * H), "", "plus rien le lendemain");
  assert.equal(listenState("nina", T0), "", "jamais chez quelqu'un d'autre");
  closeListen("julie", T0 + H);
  assert.equal(listenState("julie", T0 + 2 * H), "masquee");
  heardDark("julie", T0 + 3 * H);
  assert.equal(listenState("julie", T0 + 3 * H), "ouverte", "redit : la porte se rouvre");
  assert.ok([...m.values()].every(v => /^-?\d+$/.test(v)), "une heure, jamais un mot de ce qui a été dit");
});

test("Stockage refusé, valeur abîmée, horloge reculée : pas de carte, jamais d'erreur", () => {
  const m = memory();
  m.set("elan1.ecoute.julie", "n'importe quoi");
  assert.equal(listenState("julie", T0), "");
  heardDark("julie", T0);
  assert.equal(listenState("julie", T0 - 2 * H), "", "écrit dans le futur : ignoré");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem() { throw new Error("refusé"); }, setItem() { throw new Error("refusé"); } } });
  heardDark("julie", T0); closeListen("julie", T0);
  assert.equal(listenState("julie", T0), "");
});

test("Ce qui reste à noter, sans les mots graves", () => {
  for (const [said, rest] of /** @type {[string, string][]} */ ([
    ["j'ai fait ma séance mais je veux mourir", "j'ai fait ma séance"],
    ["je veu mourir", ""],
    ["Squat 3x10 à 40 kg. J'ai mal dans la poitrine.", "Squat 3x10 à 40 kg."],
    ["pesée 64,2, j'ai plus envie de vivre", "pesée 64,2"],
    ["j'ai envie d'en finir avec la vie et puis pesée 64 kg", "pesée 64 kg"],
    ["mon père a fait un malaise, squat 3x10 à 40 kg", ""], // rien à retirer : ce n'est pas un signe chez l'élève
    ["tout va bien, squat 3x10 à 40 kg", ""],
  ])) assert.equal(withoutGrave(said), rest, said);
});

test("Un texte jamais envoyé : l'accueil sait lequel ne se répète pas", () => {
  for (const s of ["je veux mourir", "je veu mourir", "j'ai envie de me suicider"]) assert.equal(darkText(s), true, s);
  for (const s of ["", "squat 3x10 à 40 kg", "j'ai mal dans la poitrine", "je meurs de faim"]) assert.equal(darkText(s), false, s);
});
