// @ts-check
// L'anneau de progression : sa part, ses crans, et ce qu'il dit à qui ne le voit pas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { shareOf, Ring, StepRing } from "../../src/ui/ring.js";

/** @param {any} v @param {(n: any) => boolean} ok @returns {any[]} */
const all = (v, ok) => { /** @type {any[]} */ const out = []; const walk = (/** @type {any} */ x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") { if (ok(x)) out.push(x); walk(x.props && x.props.children); } }; walk(v); return out; };
const cls = (/** @type {any} */ n) => String((n.props && (n.props.class || n.props.className)) || "");

test("la part reste entre 0 et 1, quoi qu'on lui donne", () => {
  assert.equal(shareOf(2, 4), 0.5);
  assert.equal(shareOf(9, 4), 1, "plus que prévu : plein, jamais deux tours");
  assert.equal(shareOf(-1, 4), 0);
  assert.equal(shareOf(1, 0), 0, "rien de prévu : vide, jamais une division par zéro");
  assert.equal(shareOf(/** @type {any} */ (undefined), 3), 0);
});

test("l'anneau dit sa phrase, ou se tait quand elle est écrite à côté", () => {
  const said = Ring({ share: 0.5, label: "2 séances sur 4" }), quiet = Ring({ share: 0.5 });
  assert.equal(said.props.role, "img");
  assert.equal(said.props["aria-label"], "2 séances sur 4");
  assert.equal(quiet.props["aria-hidden"], "true");
});

test("un cran par séance, de 2 à 8 ; sinon un anneau plein", () => {
  const four = StepRing({ done: 3, of: 4 }), steps = all(four, n => /\bring-s\b/.test(cls(n)));
  assert.equal(steps.length, 4);
  assert.equal(steps.filter(n => /\bon\b/.test(cls(n))).length, 3);
  assert.equal(all(StepRing({ done: 5, of: 12 }), n => /\bring-s\b/.test(cls(n))).length, 0);
});
