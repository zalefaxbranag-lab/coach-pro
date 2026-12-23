// @ts-check
// « Les mots du sport » : les mots de base d'office, tous les autres en les tapant ; un mot inconnu : rien d'inventé, et la question
// part à l'assistant d'un toucher (sauf si le coach a coupé les questions).
import { test } from "node:test";
import assert from "node:assert/strict";
import { html } from "../../src/lib/html.js";
import { MemoryNav, useNav } from "../../src/lib/nav.js";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { Screen } from "../../src/ui/screen.js";
import { WordsSheet, askAbout } from "../../src/views/student/session-sheets.js";
import { ALL_WORDS, SPORT_WORDS } from "../../src/domain/sport-words.js";
import { rendu } from "../rendu.js";

const NOW = Date.parse("2026-12-21T09:30:00+01:00"), DEMO = simulate({ now: NOW, seed: 20261 });
/** Où l'app est allée. */
let at = "";
const Where = () => { const nav = useNav(); at = `${nav.path}?${new URLSearchParams(nav.params)}`; return null; };
const sheet = (w = DEMO) => rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${Where} /><${WordsSheet} onClose=${() => {}} w=${w} base="/eleve" /><//><//>`);
/** Taper un mot dans la recherche. @param {ReturnType<typeof sheet>} v @param {string} word */
const type = (v, word) => v.act(() => {
  const [input] = v.nodes(n => n.type === "input");
  assert.equal(input.props["aria-label"], "Chercher un mot du sport");
  input.props.onInput({ target: { value: word }, currentTarget: { value: word } });
});
const words = (/** @type {ReturnType<typeof sheet>} */ v) => v.nodes(n => n.type === "dt").map(n => n.text.trim());

test("les mots de base sont là sans rien taper, et la feuille dit comment trouver les autres", () => {
  const v = sheet();
  assert.deepEqual(words(v), SPORT_WORDS.map(w => w.word));
  assert.match(v.text(), /Les mots de base\. Tape le tien pour les autres/);
});

test("un mot tapé, même au pluriel, sans accent ou à moitié écrit, donne sa définition ; effacé, les mots de base reviennent", async () => {
  const v = sheet();
  for (const [said, word] of /** @type {const} */ ([["ischios", "Ischios"], ["POULIE", "Poulie"], ["superset", "Superset"], ["proteine", "Protéines"], ["kettle", "Kettlebell"]])) {
    await type(v, said);
    assert.ok(words(v).some(w => w.toLowerCase().startsWith(word.toLowerCase().slice(0, 6))), `${said} : ${words(v).join(", ")}`);
    assert.doesNotMatch(v.text(), /n'est pas dans la liste/, said);
  }
  await type(v, "");
  assert.deepEqual(words(v), SPORT_WORDS.map(w => w.word));
});

test("un mot inconnu : rien d'inventé, et la question part à l'assistant d'un toucher", async () => {
  const v = sheet();
  for (const said of ["clavicorde", "zzz", "🏋️"]) {
    await type(v, said);
    assert.deepEqual(words(v), [], said);
    assert.match(v.text(), /Ce mot n'est pas dans la liste\./, said);
  }
  await type(v, " trampoline ");
  await v.tap("Demander à l'assistant");
  assert.equal(at, `/eleve/assistant?${new URLSearchParams({ q: "C'est quoi « trampoline » ?" })}`);
  assert.equal(askAbout("comment on fait un squat"), "Comment on fait un squat");
  assert.equal(askAbout("fente   bulgare sautée"), "C'est quoi « fente bulgare sautée » ?");
});

test("le coach a coupé les questions : pas de bouton, c'est à lui de le dire", async () => {
  const v = sheet(E.setCoachRules(DEMO, { rules: { assistant: "saisies" } }, NOW));
  await type(v, "clavicorde");
  assert.match(v.text(), /Ce mot n'est pas dans la liste\. Demande à Léa ce qu'il veut dire\./);
  assert.doesNotMatch(v.text(), /Demander à l'assistant/);
});

test("chaque mot du dictionnaire se trouve en tapant son nom", async () => {
  const v = sheet();
  /** @type {string[]} */
  const lost = [];
  for (const w of ALL_WORDS) {
    await type(v, w.word);
    if (!words(v).includes(w.word)) lost.push(w.word);
  }
  assert.deepEqual(lost, []);
});
