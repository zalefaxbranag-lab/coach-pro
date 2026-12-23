// « C'est quoi un superset ? » : la définition tout de suite, sans IA ni réseau (src/ai/define.js), et jamais à la place d'autre chose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_WORDS, SPORT_WORDS } from "../../src/domain/sport-words.js";
import { wordFor, wordsAsked, wordsIn, sayWords } from "../../src/ai/define.js";
import { plainAsk } from "../../src/ai/faq-read.js";
import { localAnswer, askText } from "../../src/ai/fallback.js";

const CTX = { firstName: "Julie", coachFirstName: "Léa", level: "complet", today: "2026-12-21" };
/** @param {string} q @param {{ careful?: boolean }} [o] */
const asked = (q, o) => (wordsAsked(plainAsk(askText(q, "Léa"), "lea"), o) || []).map(w => w.word);

test("chaque mot du dictionnaire se retrouve, de trois façons de le demander", () => {
  /** @type {string[]} */
  const wrong = [];
  for (const w of ALL_WORDS) {
    if (!w.re) continue;
    const name = w.word.replace(/ \([^)]*\)/, "");
    for (const q of [`c'est quoi ${name} ?`, `ça veut dire quoi ${name}`, `le ${name} c'est quoi ?`]) if (asked(q)[0] !== w.word) wrong.push(`« ${q} » : ${asked(q).join(", ") || "rien"}`);
  }
  assert.deepEqual(wrong, []);
});

test("les vraies tournures d'une débutante", () => {
  for (const [q, word] of [
    ["Léa a écrit AMRAP, c'est quoi ?", "AMRAP"], ["y a marqué superset dans mon programme c koi", "Superset"], ["c koi un drop set", "Drop set"], ["ischios c'est où ?", "Ischios"], ["les ischios c'est où exactement", "Ischios"], ["où sont les quadriceps ?", "Quadriceps"], ["c'est où les lombaires", "Lombaires"],
    ["une poulie ça sert à quoi ?", "Poulie"], ["je connais pas le mot excentrique", "Excentrique"], ["full body ça veut dire quoi", "Full body"],
  ]) assert.ok(asked(q)[0]?.startsWith(word), `« ${q} » : ${asked(q).join(", ") || "rien"}`);
  assert.deepEqual(asked("c'est quoi la différence entre une barre et un haltère ?"), ["Barre", "Haltère"]);
  assert.match(localAnswer("c'est quoi la différence entre une barre et un haltère ?", CTX).reply, /^Barre : [\s\S]+\nHaltère : /);
});

test("une question qui demande autre chose n'est jamais prise pour une définition", () => {
  for (const q of ["c'est quoi cette machine ?", "c'est quoi mon max ?", "c'est quoi un bon échauffement ?", "c'est quoi ma séance aujourd'hui ?", "c'est quoi le mieux pour maigrir ?", "c'est quoi le poids idéal ?", "la barre me fait mal aux mains",
    "je peux remplacer la barre ?", "quel haltère prendre ?", "c'est quoi ton prénom ?", "je fais mon échauffement où ?"]) assert.deepEqual(asked(q), [], q);
  assert.equal(wordFor(undefined), null);
  assert.equal(wordFor(""), null);
  assert.equal(wordsAsked("", {}), null);
});

test("un signe grave ou une douleur dans la même phrase passe d'abord", () => {
  const chest = localAnswer("c'est quoi un AMRAP, j'ai une douleur dans la poitrine", CTX);
  assert.equal(chest.danger, true);
  assert.ok(localAnswer("c'est quoi un superset ? j'ai mal au genou", CTX).pain, "la douleur se note");
});

test("prudence (alimentation, grossesse, mineur) : les mots pour manger moins ne sont pas définis", () => {
  const lean = ALL_WORDS.filter(w => w.lean);
  assert.ok(lean.length >= 3, String(lean.length));
  for (const w of lean) {
    assert.deepEqual(asked(`c'est quoi ${w.word} ?`, { careful: true }), [], w.word);
    for (const care of ["alimentaire", "grossesse", "mineur", "imc"]) assert.ok(!localAnswer(`c'est quoi ${w.word} ?`, { ...CTX, care }).reply.includes(w.text), `${care} : ${w.word}`);
  }
});

test("les mots savants d'un message entier ; pas les mots de base, ni « pour »", () => {
  assert.deepEqual(wordsIn("mon programme dit superset et drop set").map(w => w.word), ["Superset", "Drop set"]);
  assert.deepEqual(wordsIn("je fais des series avec un haltere pour le dos"), []);
  assert.deepEqual(wordsIn(""), []);
  for (const w of wordsIn("amrap emom superset drop set", 2)) assert.ok(!SPORT_WORDS.includes(w));
  assert.equal(wordsIn("amrap emom superset drop set", 2).length, 2);
});

test("la réponse : le texte du mot, sa suite et son écran ; rien à transmettre, et tout de suite", () => {
  for (const w of ALL_WORDS) assert.ok(sayWords([w]).reply.startsWith(w.text), w.word);
  const a = localAnswer("c'est quoi un superset ?", CTX);
  assert.deepEqual([a.toCoach, a.quick, a.generic], [false, true, undefined]);
  assert.equal(localAnswer("c'est quoi un superset ?", { ...CTX, coachFirstName: "" }).reply, a.reply, "pareil sans coach");
});
