// Le dictionnaire du sport (src/domain/sport-words.js) : des mots simples, une seule source pour la feuille « Les mots du sport » et l'assistant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_WORDS, SPORT_WORDS, findWords } from "../../src/domain/sport-words.js";
import { PLACES } from "../../src/views/student/assistant-ctx.js";

/** @param {unknown} t */
const flat = t => String(t).toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9%/]+/g, " ").trim();
const FORBIDDEN = /\b(trait(?:er|é|ée|és|ées|ement|ements|ons|ez|ent|e|es)?|soign\w*|guéri\w*|rééduc\w*|diagnost\w*|thérap\w*|patients?|patiente?s?|ordonnances?|prescri\w*|tendinite|entorse|lésion|déchirure|arthrose)\b/i;

test("chaque mot a une explication courte, simple, tutoyée, sans mot médical ni calories", () => {
  assert.ok(SPORT_WORDS.length >= 18 && SPORT_WORDS.length <= 25, "les mots de base tiennent dans la feuille");
  assert.ok(ALL_WORDS.length > 140, String(ALL_WORDS.length));
  for (const w of ALL_WORDS) for (const t of [w.text, w.more].filter(x => x !== undefined)) {
    const at = `${w.word} : « ${t} »`;
    assert.ok(typeof t === "string" && t.length >= 20 && t.length <= 260, `longueur ${at}`);
    assert.match(t, /[.!…]$/, at);
    assert.ok(!FORBIDDEN.test(t), `mot médical ${at}`);
    assert.ok(!/\bvous\b|\bvotre\b|\bvos\b/i.test(t), `ton ${at}`);
    assert.ok(!/\d+ ?k?cal\b/i.test(t), `calories ${at}`);
    assert.ok(!/\s[,.]/.test(t) && !/[^\s][?!;:](?!\d)/.test(t) && !/ {2,}/.test(t), `typographie ${at}`);
    if (w.go) assert.ok(Object.prototype.hasOwnProperty.call(PLACES, w.go), `${w.word} → ${w.go}`);
  }
});

test("aucun mot en double, et chaque façon de le dire ne désigne que lui", () => {
  const names = ALL_WORDS.map(w => flat(w.word));
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
  /** @type {string[]} */
  const clash = [];
  for (const w of ALL_WORDS) {
    if (!w.re) continue;
    const re = new RegExp(`^(?:${w.re})$`);
    assert.ok(!re.test(""), `${w.word} lit une phrase vide`);
    for (const o of ALL_WORDS) if (o !== w && re.test(flat(o.word))) clash.push(`${w.word} lit aussi « ${o.word} »`);
  }
  assert.deepEqual(clash, []);
});

test("chercher un mot : lui d'abord, puis ce qui commence pareil, puis ce qui en parle ; jamais une liste sans fin", () => {
  for (const w of ALL_WORDS) assert.equal(findWords(w.word)[0], w, w.word);
  assert.equal(findWords("c'est quoi un superset")[0].word, "Superset");
  assert.equal(findWords("  SUPERSET ")[0].word, "Superset");
  const legs = findWords("cuisses").map(w => w.word);
  for (const x of ["Ischios", "Quadriceps"]) assert.ok(legs.some(n => n.startsWith(x)), `${x} : ${legs.join(", ")}`);
  for (const q of ["", "   ", "zzzz", "?!"]) assert.deepEqual(findWords(q), [], q);
  for (const q of ["a", "e", "un", "muscle", "poids"]) assert.ok(findWords(q).length <= 12, q);
});
