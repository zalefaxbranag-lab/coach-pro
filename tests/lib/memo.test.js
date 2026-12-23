// @ts-check
// Les lectures gardées (src/lib/memo.js) : une seule par texte, la même réponse, et les plus anciennes s'en vont.
import { test } from "node:test";
import assert from "node:assert/strict";
import { remember } from "../../src/lib/memo.js";
import { heavyRead } from "../../src/ai/heavy-read.js";
import { hardTopic } from "../../src/engine/hard-replies.js";
import { pregnancyRead } from "../../src/ai/pregnancy-read.js";

test("remember : un texte n'est lu qu'une fois, même quand il ne donne rien ; au-delà du nombre gardé, le plus ancien s'en va", () => {
  let n = 0;
  const read = remember(t => { n++; return t === "rien" ? null : t.length; }, 2);
  assert.deepEqual([read("rien"), read("rien"), read("abc"), read("abc")], [null, null, 3, 3]);
  assert.equal(n, 2);
  read("abcd"); // « rien » s'en va
  assert.equal(read("rien"), null);
  assert.equal(n, 4);
});

test("lu deux fois, dans n'importe quel ordre : la même réponse ; la grossesse dépend toujours du jour et de la personne", () => {
  const TEXTS = ["je mange presque plus rien", "les charges trop lourdes", "je suis enceinte", "rien", "", "j'ai accouché en novembre 2026", "je veux arrêter"];
  const all = () => TEXTS.map(t => [heavyRead(t), hardTopic(t)]);
  const first = all();
  TEXTS.reverse(); all(); TEXTS.reverse();
  assert.deepEqual(all(), first);
  assert.equal(pregnancyRead("j'ai accouché en novembre 2026", { sex: "F", today: "2026-12-21" }), "naissance");
  assert.equal(pregnancyRead("j'ai accouché en novembre 2026", { sex: "F", today: "2028-12-21" }), null);
  assert.equal(heavyRead(`${"x".repeat(1500)} je veux arrêter`), null, "seul le début d'un très long texte est lu");
});
