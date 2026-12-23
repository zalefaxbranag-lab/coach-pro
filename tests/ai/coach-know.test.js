// @ts-check
// Les questions générales d'un élève à son coach (ai/coach-know.js) : la réponse écrite pour l'assistant ne passe dans la bouche du coach que
// si elle y a un sens. Ni la voix de l'assistant, ni santé, ni mot interdit ; rien de reconnu, rien d'affirmé.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coachKnows, COACH_KNOWS } from "../../src/ai/coach-know.js";
import { plainAnswer } from "../../src/ai/fallback.js";
import { TOPIC_IDS, sayOf } from "../../src/ai/faq.js";
import { checkVocabulary } from "../../src/ai/safety.js";

const flat = (/** @type {string} */ s) => s.replace(/\u00a0/g, " ");
const ALL = Object.values(COACH_KNOWS).flat();

test("chaque sujet retenu existe vraiment dans la FAQ, et une seule fois", () => {
  const ids = new Set(TOPIC_IDS);
  assert.deepEqual(ALL.filter(id => !ids.has(id)), []);
  assert.deepEqual(ALL.filter((id, i) => ALL.indexOf(id) !== i), []);
});

test("aucune de ces réponses n'a la voix de l'assistant, ne parle de santé à surveiller, ni n'emploie un mot interdit", () => {
  const bad = [];
  for (const id of ALL) {
    const say = sayOf(id);
    const s = say && say({ s: "", all: "", coach: "", away: false, careful: false, c: {} });
    if (!s) { bad.push(`${id} : pas de réponse`); continue; }
    const t = flat(s.t);
    if (s.care || s.health) bad.push(`${id} : conduite à tenir`);
    if (/demande-moi|pose-moi|je (?:te )?réponds ici|je ne suis pas|je suis l'assistant|dans cette conversation|repose ta question/i.test(t)) bad.push(`${id} : voix de l'assistant : ${t.slice(0, 160)}`);
    if (!checkVocabulary(t).ok) bad.push(`${id} : ${checkVocabulary(t).found}`);
    if (/\bton coach\b/i.test(t)) bad.push(`${id} : « ton coach » dans la bouche du coach : ${t.slice(0, 160)}`);
  }
  assert.deepEqual(bad, []);
});

test("une question générale a sa réponse ; un récit, une question de santé, un mot étranger au sujet n'en ont pas", () => {
  for (const [q, re] of /** @type {[string, RegExp][]} */ ([
    ["Je dois mettre des gants ?", /Pas besoin pour débuter/],
    ["À 52 ans, c'est trop tard pour commencer ?", /trop tard|jamais|âge/i],
    ["Combien de temps je me repose entre les séries ?", /seconde|minute/],
    ["Je dois faire du cardio ?", /marche rapide|vélo/],
    ["La créatine, ça sert à quoi ?", /3 g par jour/],
  ])) assert.match(flat(coachKnows(q)), re, q);
  for (const q of ["J'ai mangé une banane avant ma séance", "Mon genou me fait mal quand je cours, c'est grave ?", "C'est quoi la capitale du Pérou ?", "J'ai la tête qui tourne pendant les squats, c'est normal ?", "Je suis enceinte, je peux faire des abdos ?",
    "J'ai plus mes règles depuis quatre mois, c'est normal ?", "Je prends la pilule, je peux prendre de la créatine ?", "Tu fais quoi ce week-end ?", ""]) assert.equal(coachKnows(q), "", q);
});

test("les limites d'un élève à ménager : ni repas ni poids, puis rien sur l'effort ; avec son coach, rien à déplacer dans l'app", () => {
  for (const q of ["Je dois prendre de la whey ?", "Combien de kilos je peux perdre par mois ?", "Je peux m'entraîner à jeun ?"]) {
    assert.ok(coachKnows(q), q);
    assert.equal(coachKnows(q, { food: true }), "", q);
    assert.equal(coachKnows(q, { calm: true }), "", q);
  }
  assert.ok(coachKnows("Je dois faire du cardio ?", { food: true }));
  assert.equal(coachKnows("Je dois faire du cardio ?", { calm: true }), "");
  assert.ok(coachKnows("Je dois mettre des gants ?", { food: true, calm: true }), "la tenue reste bonne à dire à tous");
  assert.equal(coachKnows("Comment je déplace ma séance ?", { met: true }), "");
});

test("la réponse ne dépend que du message : aucun fait de l'élève ne peut s'y glisser", () => {
  const said = plainAnswer("Je dois prendre de la whey ?");
  assert.ok(said && said.quick && (said.topics || []).includes("whey"));
  assert.equal(plainAnswer("J'ai mal au genou, je fais quoi ?"), null);
  assert.equal(plainAnswer(""), null);
  for (const id of ALL) {
    const say = sayOf(id), s = say && say({ s: "", all: "", coach: "", away: false, careful: false, c: {} });
    assert.ok(s && !/\d+ ?kcal/.test(flat(s.t)), `${id} : aucun chiffre de calories sans connaître l'élève`);
  }
});
