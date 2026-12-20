// @ts-check
// Couleurs dérivées de l'accent : texte et encre lisibles (≥ 4,5:1) pour les six couleurs proposées et pour une
// couleur libre ; --text-3 et l'encre du ✓ en thème sombre (lus dans styles.css).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { accentVars, contrast, mixHex, readableMix } from "../../src/ui/theme.js";
import { ACCENTS } from "../../src/config.js";

const CSS = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
const LIGHT = ["#F2F3F6", "#FFFFFF", "#EBEDF2"], DARK = ["#0A0B0F", "#14161C", "#252934"];
const pct = (/** @type {string} */ v) => Number(v.replace("%", "")) / 100;

test("mélange et contraste conformes à color-mix / WCAG", () => {
  assert.equal(mixHex("#FFFFFF", "#000000", 0.5), "#808080");
  assert.equal(mixHex("#6D5BFF", "#000000", 1), "#6D5BFF");
  assert.ok(Math.abs(contrast("#FFFFFF", "#000000") - 21) < 1e-9);
  assert.equal(readableMix("#000000", "#000000", 80, ["#FFFFFF"]), 80);
});

for (const color of [...ACCENTS.map(a => a.color), "#8A8A8A", "#33CCCC", "#FFD400", "#101010"]) {
  test(`accent ${color} : encre, fond plein et texte d'accent lisibles`, () => {
    const v = accentVars(color);
    assert.ok(contrast(v["--accent-fill"], v["--accent-ink"]) >= 4.5, `encre sur fond plein : ${contrast(v["--accent-fill"], v["--accent-ink"]).toFixed(2)}`);
    const light = mixHex(color, "#000000", pct(v["--accent-mix"]));
    for (const g of [...LIGHT, mixHex(color, "#F2F3F6", 0.11)]) assert.ok(contrast(light, g) >= 4.5, `texte d'accent (clair) sur ${g} : ${contrast(light, g).toFixed(2)}`);
    const dark = mixHex(color, "#FFFFFF", pct(v["--accent-mix-d"]));
    for (const g of [...DARK, mixHex(color, "#14161C", 0.17)]) assert.ok(contrast(dark, g) >= 4.5, `texte d'accent (sombre) sur ${g} : ${contrast(dark, g).toFixed(2)}`);
  });
}

test("les couleurs proposées gardent leur rendu quand il est déjà lisible", () => {
  const v = accentVars("#6D5BFF");
  assert.deepEqual([v["--accent-ink"], v["--accent-fill"], v["--accent-mix"], v["--accent-mix-d"]], ["#FFFFFF", "#6D5BFF", "80%", "62%"]);
  for (const name of ["Émeraude", "Corail", "Rose"]) {
    const a = /** @type {{color: string}} */ (ACCENTS.find(x => x.name === name));
    const v2 = accentVars(a.color);
    assert.equal(v2["--accent-ink"], "#0E1117", `${name} : encre sombre`);
    assert.equal(v2["--accent-deep"], a.color, `${name} : dégradé sans coin foncé sous l'encre sombre`);
  }
});

test("cartes « héros », six accents : encre ≥ 4,5:1 sur tout le dégradé, pastilles comprises ; aucun coin éclairci sous le blanc", () => {
  const hex2 = (/** @type {number} */ n) => n.toString(16).padStart(2, "0");
  for (const { name, color } of ACCENTS) {
    const v = accentVars(color);
    const ink = v["--accent-ink"];
    const stops = [v["--accent-light"], v["--accent-fill"], v["--accent-deep"]];
    for (const s of stops) assert.ok(contrast(ink, s) >= 4.5, `${name} : encre sur ${s} : ${contrast(ink, s).toFixed(2)}`);
    if (ink === "#FFFFFF") {
      assert.equal(v["--accent-light"], v["--accent-fill"], `${name} : pas de coin éclairci sous l'encre blanche`);
      assert.equal(v["--accent-glow"], "transparent", `${name} : pas de halo sous l'encre blanche`);
    }
    const m = /rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/.exec(v["--accent-veil"]);
    assert.ok(m, `${name} : voile en rgba()`);
    const veil = `#${[m[1], m[2], m[3]].map(x => hex2(Number(x))).join("")}`;
    for (const s of stops) {
      const under = mixHex(veil, s, Number(m[4]));
      assert.ok(contrast(ink, under) >= 4.5, `${name} : pastille sur ${s} : ${contrast(ink, under).toFixed(2)}`);
    }
  }
});

test("styles.css : --text-3, encre du ✓ et rouge plein lisibles dans les deux thèmes", () => {
  const vars = (/** @type {string} */ block) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]));
  const light = vars(CSS.slice(CSS.indexOf(":root {"), CSS.indexOf(':root[data-theme="dark"]')));
  const dark = vars(CSS.slice(CSS.indexOf(':root[data-theme="dark"]'), CSS.indexOf("*, *::before")));
  for (const g of LIGHT) assert.ok(contrast(light["--text-3"], g) >= 4.5, `--text-3 sur ${g}`);
  for (const g of DARK) assert.ok(contrast(dark["--text-3"], g) >= 4.5, `--text-3 sombre sur ${g}`);
  assert.ok(contrast(light["--ok-ink"], light["--ok"]) >= 4.5 && contrast(dark["--ok-ink"], dark["--ok"]) >= 4.5, "✓ sur --ok");
  assert.ok(contrast("#FFFFFF", light["--danger-fill"]) >= 4.5 && contrast("#FFFFFF", dark["--danger-fill"]) >= 4.5, "texte blanc sur --danger-fill");
  assert.match(CSS, /\.btn\.danger \{ background: var\(--danger-fill\); color: #fff; \}/);
  assert.match(CSS, /\.check\[aria-checked="true"\][^}]*color: var\(--ok-ink\)/);
});

test("styles.css : --text-3-on-soft lisible sur l'accent pâle (halo de l'accueil solo, choix coché), six accents", () => {
  const vars = (/** @type {string} */ block) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]));
  const light = vars(CSS.slice(CSS.indexOf(":root {"), CSS.indexOf(':root[data-theme="dark"]')));
  const dark = vars(CSS.slice(CSS.indexOf(':root[data-theme="dark"]'), CSS.indexOf("*, *::before")));
  for (const { color } of ACCENTS) {
    for (const g of LIGHT) assert.ok(contrast(light["--text-3-on-soft"], mixHex(color, g, 0.11)) >= 4.5, `clair, ${color} sur ${g}`);
    for (const g of DARK.slice(0, 2)) assert.ok(contrast(dark["--text-3-on-soft"], mixHex(color, g, 0.17)) >= 4.5, `sombre, ${color} sur ${g}`);
  }
  assert.match(CSS, /\.choice\[aria-pressed="true"\][^}]*--text-3: var\(--text-3-on-soft\)/);
});
