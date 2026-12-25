// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { echoOf } from "../../src/ui/reveal.js";

const first = { x: 160, y: 302, at: 1000 };

test("double toucher : le second, au même endroit et aussitôt, n'agit pas ; ni le troisième d'un doigt nerveux", () => {
  const echo = echoOf(first);
  assert.equal(echo({ x: 158, y: 305, at: 1140 }), true);
  assert.equal(echo({ x: 163, y: 300, at: 1400 }), true, "260 ms après le second");
  assert.equal(echo({ x: 160, y: 302, at: 1800 }), false, "plus tard : un vrai geste");
});

test("un toucher ailleurs entre les deux : c'est un autre geste, et le suivant agit, même revenu au premier endroit", () => {
  const echo = echoOf(first);
  assert.equal(echo({ x: 116, y: 149, at: 1167 }), false);
  assert.equal(echo({ x: 143, y: 316, at: 1343 }), false, "« Choisir ses habitudes » répondait une fois sur deux à un robot pressé");
});
