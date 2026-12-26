// L'assistant et l'espace Nutrition : la réponse suit les réglages, le programme de repas et la prudence de chacun (src/ai/faq-food.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { localAnswer } from "../../src/ai/fallback.js";
import { sheetFor } from "../../src/views/student/assistant-ctx.js";
import { ASKED_FOOD } from "./faq-corpus-food.js";

const BASE = { firstName: "Julie", coachFirstName: "Léa", sex: "F", today: "2026-12-21", seen: { nutrition: true } };
const FULL = { mode: "macros", kcal: 2110, protein: 105, plan: "coach", eaten: 1290, meals: 2, left: 820, leftProtein: 44, over: false };
/** @param {string} q @param {any} [food] @param {any} [more] */
const ask = (q, food = FULL, more = {}) => /** @type {any} */ (localAnswer(q, { ...BASE, ...(food ? { food } : {}), ...more }));
const LEFT = "il me reste combien de calories ?";

test("« il me reste combien ? » : les nombres de l'onglet, selon ce qu'il affiche", () => {
  assert.match(ask(LEFT).reply, /environ 820\s?kcal et 44\s?g de protéines aujourd'hui, d'après 2 repas notés/);
  assert.equal(ask(LEFT).go, "idees");
  assert.match(ask(LEFT, { ...FULL, meals: 1 }).reply, /d'après 1 repas noté\./);
  assert.match(ask(LEFT, { ...FULL, eaten: 0, meals: 0, left: 2110, leftProtein: 105 }).reply, /^Tout ton repère : environ 2\s?110 kcal/);
  assert.match(ask(LEFT, { ...FULL, left: 0, over: true }).reply, /Rien à rattraper et rien à sauter/);
  assert.match(ask(LEFT, { mode: "calories", kcal: 2110, eaten: 1290, meals: 2 }).reply, /noté environ 1\s?290 kcal[\s\S]*moyenne de ta semaine/);
  assert.match(ask(LEFT, { mode: "macros" }).reply, /« Combien te faut-il \? »/);
  for (const [f, more] of [[{ mode: "habitudes" }, {}], [FULL, { care: "alimentaire" }], [FULL, { care: "mineur" }]]) assert.doesNotMatch(ask(LEFT, f, more).reply, /\d|kcal|calorie/i, JSON.stringify([f, more]));
});

test("ses calories ne partent jamais vers l'IA avec la question", () => {
  const c = /** @type {any} */ ({ ...BASE, food: FULL });
  assert.equal(sheetFor(ask(LEFT), c), "");
  assert.match(sheetFor(ask("je peux prendre mon plat en photo ?"), c), /Prendre mon plat en photo/);
});

test("journée type : celle du coach, la sienne, ou comment en avoir une", () => {
  const q = "où est mon plan de repas ?";
  assert.match(ask(q).reply, /^Ce sont les repas que Léa t'a écrits/);
  assert.match(ask(q, { ...FULL, plan: "moi" }).reply, /^Ce sont tes exemples de repas/);
  const none = ask(q, { ...FULL, plan: undefined });
  assert.match(none.reply, /l'app t'en propose une[\s\S]*Léa peut aussi t'en écrire une/);
  assert.equal(none.go, "journee");
  assert.match(ask(q, { mode: "habitudes" }, { care: "alimentaire" }).reply, /ton médecin ou un diététicien/);
  assert.match(ask("j'ai sauté le déjeuner je mange quoi maintenant ?").reply, /« Je l'ai sauté » : l'app te propose/);
  assert.doesNotMatch(ask("j'ai sauté le déjeuner je mange quoi maintenant ?", { mode: "macros" }).reply, /Je l'ai sauté/);
});

test("un aliment à remplacer n'est pas un exercice à remplacer, et l'inverse", () => {
  for (const q of ASKED_FOOD.changealiment) assert.doesNotMatch(ask(q).reply, /exercice|séance/i, q);
  assert.match(ask("je peux remplacer le squat ?").reply, /« Remplacer »|squat/i);
  assert.doesNotMatch(ask("je peux remplacer le riz ?", { mode: "macros" }).reply, /journée type/);
});

test("photo : ni promesse ni nombre là où ils n'ont pas leur place", () => {
  assert.match(ask("les calories sont justes ?").reply, /^C'est une estimation : en moyenne 20 % d'écart sur un plat/);
  assert.doesNotMatch(ask("l'app s'est trompée sur ma photo", { mode: "habitudes" }).reply, /calorie|%/);
  assert.doesNotMatch(ask("je peux prendre mon plat en photo ?", { mode: "habitudes" }).reply, /calorie/);
  assert.match(ask("qui voit mes photos de repas ?").reply, /^Léa voit tes repas et leurs photos, et personne d'autre/);
  assert.match(ask("qui voit mes photos de repas ?", FULL, { seen: { nutrition: false } }).reply, /^Personne, pas même Léa/);
  assert.match(ask("qui voit mes photos de repas ?", FULL, { coachFirstName: "" }).reply, /^Personne d'autre que toi/);
  // Rien n'oblige personne à photographier son assiette devant les autres.
  assert.match(ask("je dois prendre mon assiette en photo à la cantine ?").reply, /^Non, rien ne t'y oblige/);
});

test("nutrition coupée : la réponse dit où elle se rallume, jamais un écran qui n'est pas là", () => {
  for (const [id, list] of Object.entries(ASKED_FOOD)) {
    if (id === "changealiment") continue;
    const a = ask(list[0], null), solo = ask(list[0], null, { coachFirstName: "" });
    assert.match(a.reply, /est coupé chez toi\. Dis à Léa/, id);
    assert.equal(a.toCoach, true, id);
    assert.match(solo.reply, /« Tes repas »/, id);
    assert.equal(solo.go, "profil", id);
  }
});
