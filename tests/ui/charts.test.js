// @ts-check
// Les barres et leurs étiquettes : jamais l'une sur l'autre, jamais coupées au bord, et la dernière toujours écrite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { BarChart } from "../../src/ui/charts.js";

const WIDTH = 320; // sans navigateur, la largeur de départ de useWidth
/** @param {string[]} labels */
const texts = labels => {
  const v = rendu(() => html`<${BarChart} label="Essai" bars=${labels.map((label, i) => ({ label, value: i + 1 }))} />`);
  return v.nodes(n => n.type === "text").map(n => ({ x: Number(n.props.x), s: String([n.props.children].flat(9).join("")) }));
};
/** Largeur approchée en 11 px. @param {string} s */
const wide = s => s.length * 5.7;

test("quatorze jours en chiffres : tous écrits", () => {
  assert.deepEqual(texts(Array.from({ length: 14 }, (_, i) => String(8 + i))).map(t => t.s), Array.from({ length: 14 }, (_, i) => String(8 + i)));
});

test("des étiquettes trop larges : moins nombreuses, la dernière toujours là, aucune ne touche sa voisine ni ne sort du graphique", () => {
  for (const n of [5, 8, 12, 14, 30]) {
    const labels = Array.from({ length: n }, (_, i) => `${i + 1} déc.`), l = texts(labels);
    assert.equal(l[l.length - 1].s, `${n} déc.`, "la dernière");
    if (n > 8) assert.ok(l.length < n, `${n} barres : une partie seulement`);
    for (let i = 0; i < l.length; i++) {
      assert.ok(l[i].x - wide(l[i].s) / 2 >= -1 && l[i].x + wide(l[i].s) / 2 <= WIDTH + 1, `${l[i].s} sort`);
      if (i) assert.ok(l[i].x - l[i - 1].x >= (wide(l[i].s) + wide(l[i - 1].s)) / 2 - 1, `${l[i - 1].s} touche ${l[i].s} (${n} barres)`);
    }
  }
});
