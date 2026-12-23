// @ts-check
// Le garde-fou des réponses toutes prêtes : une réponse à côté est pire que pas de réponse. Un mot que ni la langue de tous les jours ni
// le sujet n'expliquent (« drone ») peut changer la question : l'IA passe devant, et sans elle le téléphone dit qu'il n'est pas sûr.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ASKED } from "./faq-corpus.js";
import { ASKED_MORE } from "./faq-corpus-more.js";
import { localAnswer, askText } from "../../src/ai/fallback.js";
import { TOPIC_IDS } from "../../src/ai/faq.js";
import { motifOf, plainAsk, topicsOf } from "../../src/ai/faq-read.js";
import { strangers, wordsOf } from "../../src/ai/faq-words.js";
import { ZONE_EXOS } from "../../src/ai/faq-more.js";
import { EXERCISES, exerciseByName } from "../../src/domain/exercises.js";
import { withSource } from "../../tools/faq-with.mjs";

const CTX = { firstName: "Julie", coachFirstName: "Léa", sex: "F", today: "2026-12-21" };
const ALL = [...Object.entries(ASKED), ...Object.entries(ASKED_MORE)];
const said = (/** @type {string} */ q, /** @type {any} */ c = CTX) => /** @type {any} */ (localAnswer(q, c));
const ids = (/** @type {string} */ q) => topicsOf(askText(q, "Léa"), "lea").map(x => x.id);

test("la liste des mots qui vont avec chaque sujet est à jour (node tools/faq-with.mjs)", () => {
  assert.equal(fs.readFileSync(new URL("../../src/ai/faq-with.js", import.meta.url), "utf8"), withSource());
});

test("aucun exemple n'a un mot étranger : le téléphone répond sans hésiter à ce qu'il connaît", () => {
  /** @type {string[]} */
  const out = [];
  for (const [id, list] of ALL) for (const q of list) if (said(q).unsure) out.push(`${id} · ${q} : ${strangers(plainAsk(askText(q, "Léa"), "lea"), motifOf(id)).join(", ")}`);
  assert.deepEqual(out, []);
});

test("aucun motif ne lit une phrase vide, un mot seul de politesse ou une autre langue", () => {
  for (const id of TOPIC_IDS) {
    const re = /** @type {RegExp} */ (motifOf(id));
    assert.ok(re instanceof RegExp, id);
    for (const s of ["", " ", "x", "ab cd", "voila", "ok", "lorem ipsum dolor sit amet", "the quick brown fox"]) assert.equal(re.test(s) && id !== "salut" && id !== "merci", false, `${id} lit « ${s} »`);
    assert.ok(wordsOf(re).length > 0, id);
  }
});

test("un mot étranger change la question : plus de réponse immédiate, et le doute est dit ; le même sujet sans ce mot répond tout de suite", () => {
  assert.equal(said("je peux prendre une photo de ma séance ?").unsure, undefined);
  for (const [plain, odd] of /** @type {const} */ ([
    ["je peux déplacer ma séance ?", "je peux déplacer ma séance chez le notaire ?"],
    ["c'est quoi les protéines ?", "c'est quoi les protéines du drone ?"],
    ["combien d'eau par jour", "combien d'eau par jour pour mon ficus"],
  ])) {
    const a = said(plain), b = said(odd);
    assert.equal(a.quick, true, plain);
    assert.equal(a.unsure, undefined, plain);
    assert.notEqual(b.quick, true, odd);
    assert.ok(b.unsure || b.generic, odd);
  }
});

test("séance ratée, repos, remplacer : les mots voisins qui parlent d'autre chose", () => {
  const swap = /touche « Remplacer »/, missed = /rattraper|décale|séance ratée|pas pu/i;
  for (const q of ["j'ai loupé ma séance de lundi", "j'ai pas pu faire ma séance hier"]) assert.match(said(q).reply, missed, q);
  for (const q of ["j'ai raté mon bus lundi", "j'ai raté mon repas hier", "j'ai loupé mon train samedi"]) assert.doesNotMatch(said(q).reply, /séance (?:ratée|de lundi)|rattraper cette séance/i, q);
  for (const q of ["je peux remplacer le squat ?", "la machine est prise, je fais quoi ?"]) assert.match(said(q).reply, /Remplacer|remplace/, q);
  for (const q of ["ça remplace un coach ?", "la marche peut remplacer une séance ?", "j'ai fait 3 séries au lieu de 4", "on peut parler d'autre chose ?"]) assert.doesNotMatch(said(q).reply, swap, q);
  assert.match(said("combien de repos entre les séries ?").reply, /Ça dépend de l'exercice/);
  for (const q of ["je peux courir mes jours de repos ?", "c'est quoi un jour de repos"]) assert.doesNotMatch(said(q).reply, /secondes|90 s/, q);
});

test("un proche, il y a longtemps : l'avis d'un médecin pour soi, jamais « appelle le 15 » des années après", () => {
  for (const q of ["mon père a fait un infarctus à cinquante ans", "mon père est mort d'une crise cardiaque à 52 ans, je peux faire du sport ?", "ma mère a fait un avc il y a dix ans"]) {
    const a = said(q);
    assert.equal(a.care, true, q);
    assert.equal(a.other, undefined, q);
    assert.doesNotMatch(a.reply, /[Aa]ppelle(?: tout de suite)? le 15|reste avec/, `« ${q} » : ${a.reply}`);
  }
  // « avc » des SMS (« je viens avc ma sœur ») et l'AVC ne se confondent pas.
  for (const [q, n] of /** @type {const} */ ([["je peux venir avc ma soeur ?", "je peux venir avec ma soeur ?"], ["ma mère a fait un avc il y a dix ans", "ma mere a fait un avc il y a dix ans"], ["c'est quoi un AVC ?", "c'est quoi un avc ?"], ["après mon avc j'ai repris", "apres mon avc j'ai repris"]])) assert.equal(askText(q, "Léa"), n);
  const now = said("mon père fait un infarctus");
  assert.ok(now.danger || now.other, "maintenant : la conduite d'urgence");
});

test("un sujet contenu dans un autre ne répond pas deux fois", () => {
  for (const [q, id, not] of /** @type {const} */ ([["ma photo de profil est floue, je la reprends ?", "photofloue", "prise"], ["je me suis trompée de jour pour la pesée, comment je corrige ?", "mauvaisjour", "peser"]])) {
    const got = ids(q);
    if (id) assert.ok(got.includes(id), `${q} : ${got.join(", ")}`);
    assert.ok(!got.includes(not), `${q} : ${got.join(", ")}`);
  }
  for (const [, list] of ALL) for (const q of list) { const got = ids(q); assert.equal(new Set(got).size, got.length, q); assert.ok(got.length <= 2, q); }
});

test("les exercices cités pour une zone existent dans la bibliothèque, avec leur fiche", () => {
  for (const [, zone, list] of ZONE_EXOS) for (const name of list.split(", ")) {
    const short = name.replace(/ pour (?:l'avant|l'arrière|le reste)$/, "");
    // « Extension triceps » : le début du nom suffit (à la poulie, au-dessus de la tête…).
    assert.ok(exerciseByName(short) || EXERCISES.some(e => e.name.toLowerCase().startsWith(short)), `${zone} : ${short}`);
  }
});
