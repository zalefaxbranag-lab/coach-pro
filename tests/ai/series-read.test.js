// @ts-check
/**
 * Les séries qui changent et la dictée d'une traite, module par module : src/ai/ladder-read.js (« 10, 8, 6 à 60 », « 20 à 30 minutes »,
 * « 80 3x8 ») et src/ai/run-on.js (« 64 kilos taille 82 squat 3 fois 10 »). Bout à bout : dictee-corpus.test.js.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spoken } from "../../src/ai/spoken.js";
import { ladders } from "../../src/ai/ladder-read.js";
import { cutClauses, cutMeals, cutMoves } from "../../src/ai/run-on.js";

const KINDS = /** @type {Record<string, import("../../src/ai/ladder-read.js").Kind>} */ ({ "squat": "charge", "developpe couche": "charge", "presse": "charge", "mollets": "longue", "gainage": "tenue", "velo": "endurance", "natation": "nage", "pompes": "", "tractions": "" });
const NAMES = Object.keys(KINDS), end = (/** @type {string} */ t) => !/[a-z0-9]/.test(t || "");
const at = (/** @type {string} */ t) => Math.max(0, ...NAMES.filter(n => t.startsWith(n) && end(t[n.length])).map(n => n.length));
const last = (/** @type {string} */ t) => NAMES.map(n => ({ n, i: t.lastIndexOf(n) })).filter(x => x.i >= 0).sort((a, b) => b.i - a.i)[0]?.n;
const moves = { at, before: (/** @type {string} */ t) => !!last(t), kind: (/** @type {string} */ t) => KINDS[last(t) || ""] || "" };
/** @param {string} t */
const heard = t => { const n = t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); return ladders(spoken({ n, map: Array.from({ length: n.length + 1 }, (_, i) => i) }), moves); };
/** @param {[string, string][]} rows @param {(t: string) => string} f */
const each = (rows, f) => { const bad = rows.filter(([t, want]) => f(t) !== want).map(([t, want]) => `« ${t} » → « ${f(t)} » (attendu « ${want} »)`); assert.equal(bad.length, 0, `\n${bad.join("\n")}`); };

test("des séries qui changent : une par nombre, avec la charge de chacune", () => each([
  ["squat 10, 8, 6 à 60", "squat 1 x 10 a 60 kg, 1 x 8 a 60 kg, 1 x 6 a 60 kg"], ["pompes 12 10 8", "pompes 1 x 12, 1 x 10, 1 x 8"], ["squat 80 3x8", "squat 3 x 8 a 80 kg"],
], t => heard(t).n));

test("une fourchette : le plus petit nombre, celui qui est sûr", () => each([["vélo 20 à 30 minutes", "velo 20 minutes"], ["squat 3x8 à 10 à 60", "squat 3x8 a 60"]], t => heard(t).n));

test("ce qui n'est pas une suite ne bouge pas", () => { for (const t of ["squat 3x10 a 60", "gainage 3 x 45", "ce matin 64 kilos", "velo 45 min", "tour de taille 82", "dormi 8 h", "midi riz poulet"]) assert.equal(heard(t).n, t); });

test("chaque caractère réécrit garde sa place dans le texte de l'élève", () => {
  const t = "squat 10, 8, 6 à 60 puis pompes 12 10 8", { n, map, ends } = heard(t);
  assert.deepEqual([map.length, ends.length], [n.length + 1, n.length]);
  for (let i = 1; i < map.length; i++) assert.ok(map[i] >= map[i - 1], `${i}`);
  assert.equal(t.slice(map[n.indexOf("pompes")], ends[n.length - 1]), "pompes 12 10 8");
});

test("d'une traite : une barre là où autre chose commence, à longueur égale", () => {
  const cut = (/** @type {string} */ t) => cutClauses(t, at, () => false);
  each([
    ["ce matin 64 kilos taille 82 squat 3 fois 10 a 60", "ce matin 64 kilos|taille 82|squat 3 fois 10 a 60"], ["taille 82 hanches 98 squat 3x10", "taille 82 hanches 98|squat 3x10"], ["squat 3x10 a 60 j'ai dormi 8 h", "squat 3x10 a 60|j'ai dormi 8 h"],
  ], cut);
  // Dans le doute, rien n'est coupé.
  for (const t of ["60 kilos au squat", "squat 3x10 a 60 kilos", "82 de tour de taille", "quand j'ai fait mon squat", "un jean taille 82"]) assert.equal(cut(t), t);
  for (const t of ["ce matin 64 kilos taille 82 squat 3 fois 10 a 60", "squat 3x10 a 60 j'ai dormi 8 h"]) assert.equal(cut(t).length, t.length);
});

test("trois repas dits d'une traite : un morceau chacun, seulement s'il y a de quoi manger des deux côtés", () => {
  const eats = (/** @type {string} */ t) => /riz|soupe|oeufs?|poulet|pain/.test(t);
  assert.equal(cutMeals("petit dejeuner 2 oeufs midi poulet riz soir soupe", eats), "petit dejeuner 2 oeufs|midi poulet riz|soir soupe");
  for (const t of ["mange du riz ce midi", "matin riz soir rien", "squat midi riz"]) assert.equal(cutMeals(t, eats), t);
});

test("plusieurs exercices sans virgule : coupé devant le suivant ; un seul exercice, ou un doute, rien", () => {
  const w = "10 pompes 20 squats 30 secondes gainage".split(" "), names = (/** @type {number[]} */ ...is) => is.map(i => ({ i, j: i + 1 }));
  assert.deepEqual(cutMoves(w, names(1, 3, 6)), [2, 4]);
  assert.deepEqual(cutMoves("squat 3 fois 10 a 60 presse 3 fois 12 a 100".split(" "), names(0, 6)), [6]);
  assert.deepEqual(cutMoves("squat 3 fois 10".split(" "), names(0)), []);
});
