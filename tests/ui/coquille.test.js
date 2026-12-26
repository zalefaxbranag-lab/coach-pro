// @ts-check
/* L'app tient tout l'écran : hauteur, clavier, feuilles qu'on tire, bas de page au-dessus de la barre. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingHeight } from "../../src/ui/full-height.js";
import { keyboardUnder } from "../../src/ui/keyboard.js";
import { letsGo } from "../../src/ui/sheet-move.js";
import { room } from "../../src/lib/scroll.js";

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

test("hauteur : corrigée seulement quand il manque exactement la barre d'état, depuis l'icône, téléphone droit", () => {
  const iphone = { standalone: true, width: 402, inner: 812, vh: 812, top: 62, screenW: 402, screenH: 874 };
  assert.equal(missingHeight(iphone), 874, "page annoncée trop courte de 62 px, et 100vh aussi");
  assert.equal(missingHeight({ ...iphone, vh: 874 }), 0, "100vh dit vrai : la feuille de style s'en charge");
  assert.equal(missingHeight({ ...iphone, inner: 874, vh: 874 }), 0, "rien ne manque");
  assert.equal(missingHeight({ ...iphone, standalone: false }), 0, "dans Safari, sa barre à lui compte");
  assert.equal(missingHeight({ ...iphone, width: 874, screenW: 402, inner: 340 }), 0, "téléphone tourné");
  assert.equal(missingHeight({ ...iphone, inner: 500, vh: 500 }), 0, "il manque autre chose (clavier) : on n'y touche pas");
  assert.equal(missingHeight({ ...iphone, top: 0 }), 0, "sous la barre d'état, rien à rattraper");
});

test("hauteur : dans un navigateur la page s'arrête à ce qu'il montre ; depuis l'icône elle va jusqu'au bord", () => {
  assert.match(css, /\nhtml \{[^}]*height: 100%;/);
  assert.match(css, /@media \(display-mode: standalone\) \{ html \{ height: var\(--app-h, min\(100vh, calc\(100% \+ env\(safe-area-inset-top, 0px\)\)\)\); \} \}/);
});

test("clavier : la place qu'il prend, jamais la barre du navigateur ni la hauteur oubliée", () => {
  const vv = { height: 538, offsetTop: 0, scale: 1 };
  assert.equal(keyboardUnder({ bottom: 874, typing: true, vv }), 336);
  assert.equal(keyboardUnder({ bottom: 874, typing: true, vv: { ...vv, offsetTop: 120 } }), 216, "page déjà glissée par le téléphone");
  assert.equal(keyboardUnder({ bottom: 874, typing: false, vv }), 0, "aucun champ : pas de clavier");
  assert.equal(keyboardUnder({ bottom: 874, typing: true, vv: { ...vv, height: 812 } }), 0, "62 px : la hauteur qu'un iPhone oublie");
  assert.equal(keyboardUnder({ bottom: 874, typing: true, vv: { ...vv, scale: 2 } }), 0, "zoom au doigt : on n'y touche pas");
});

test("feuille tirée : franchement ou d'un geste vif elle part, sinon elle revient", () => {
  assert.ok(letsGo(180, 0)); assert.ok(letsGo(40, 1.2));
  assert.ok(!letsGo(60, .1)); assert.ok(!letsGo(12, 3), "un effleurement ne ferme rien");
});

test("défiler jusqu'à un élément le pose au-dessus de la barre du bas (la place réservée compte)", () => {
  const g = /** @type {any} */ (globalThis), old = g.getComputedStyle;
  const el = {}, sc = { getBoundingClientRect: () => ({ top: 0, bottom: 874 }) };
  g.getComputedStyle = (/** @type {any} */ x) => (x === sc ? { scrollPaddingTop: "64px", scrollPaddingBottom: "86px" } : { scrollMarginTop: "0px", scrollMarginBottom: "0px" });
  try { assert.deepEqual(room(/** @type {any} */ (el), /** @type {any} */ (sc)), { top: 64, bottom: 874 - 8 - 86 }); } finally { g.getComputedStyle = old; }
});

test("sous le doigt, tout répond : la page écoute le toucher dès son premier script", () => {
  assert.match(readFileSync(new URL("../../src/theme-early.js", import.meta.url), "utf8"), /addEventListener\("touchstart", function \(\) \{\}, \{ passive: true \}\)/);
});

test("survol : jamais hors d'un appareil à souris (au doigt, il resterait collé après un toucher)", () => {
  const files = ["styles.css", "src/views/shared/nutrition.css", ...["a", "b", "c"].flatMap(x => [`src/views/coach/coach-${x}.css`, `src/views/student/student-${x}.css`])];
  for (const f of files) {
    const s = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const line of s.split("\n")) if (line.includes(":hover")) assert.match(line, /@media \(hover: hover\)/, `${f} : ${line.trim().slice(0, 100)}`);
  }
});
