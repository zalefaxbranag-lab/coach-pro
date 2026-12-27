// Le lecteur de codes-barres : des codes dessinés (nets, tournés, flous, pâles, coupés), et surtout ce qui n'en est pas. Un mauvais code
// donnerait les calories d'un autre produit : dans le doute, il ne rend rien.
import test from "node:test";
import assert from "node:assert/strict";
import { checkDigit, readBarcode } from "../../src/lib/barcode.js";

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map(s => [...s].map(c => (c === "1" ? "0" : "1")).join("")), G = R.map(s => [...s].reverse().join(""));
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
/** Les modules d'un code, 1 = noir. */
const bars = code => {
  if (code.length === 8) return `101${[...code.slice(0, 4)].map(d => L[d]).join("")}01010${[...code.slice(4)].map(d => R[d]).join("")}101`;
  const set = FIRST[code[0]];
  return `101${[...code.slice(1, 7)].map((d, i) => (set[i] === "L" ? L : G)[d]).join("")}01010${[...code.slice(7)].map(d => R[d]).join("")}101`;
};
/** Un nombre au hasard, toujours le même d'un essai à l'autre. */
const dice = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
/**
 * Une photo dessinée : fond gris, étiquette blanche, code au milieu. `mod` : largeur d'un module en px ; `deg` : tourné ; `blur` : flou (px) ;
 * `dark`, `light` : gris des barres et du papier ; `noise` : grain ; `dirt` : une tache sur une part de la largeur.
 */
function photo(code, { mod = 3, deg = 0, blur = 0.6, dark = 40, light = 225, noise = 6, w = 560, h = 400, high = 60, dirt = null, seed = 7 } = {}) {
  const m = bars(code), a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), rnd = dice(seed), data = new Uint8Array(w * h), half = m.length / 2;
  const ink = u => { const k = Math.floor(u + half); return k >= 0 && k < m.length && m[k] === "1" ? 1 : 0; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - w / 2, dy = y - h / 2, u = (dx * ca + dy * sa) / mod, v = -dx * sa + dy * ca;
    let g = 150;
    if (Math.abs(u) < half + 11 && Math.abs(v) < high + 14) {
      g = light;
      if (Math.abs(v) < high) {
        // flou : moyenne de cinq points en travers des barres
        let s = 0;
        for (const t of [-1, -0.5, 0, 0.5, 1]) s += ink(u + t * blur / mod);
        g = light + (dark - light) * s / 5;
        if (dirt && u > dirt[0] && u < dirt[1]) g = 130;
      }
    }
    data[y * w + x] = Math.max(0, Math.min(255, g + (rnd() - 0.5) * noise));
  }
  return { data, w, h };
}
const read = im => { const r = readBarcode(im, { ms: 6000 }); return r ? r.code : null; };
const CODES = ["3017620422003", "3229820129488", "4006381333931", "0012345678905", "5449000000996", "9780201379624", "7613035833272", "8076800195057"];

test("clé de contrôle : EAN-13, EAN-8 et UPC-A justes, le reste refusé", () => {
  for (const c of [...CODES, "30005501", "012345678905"]) assert.equal(checkDigit(c), true, c);
  for (const c of ["3017620422004", "30005502", "", "301762042200", "30176204220031", "abc", "3017620422003 "]) assert.equal(checkDigit(c), false, c);
});

test("tous les premiers chiffres (l'alternance des deux jeux) et les deux tailles de code", () => {
  for (const c of CODES) assert.equal(read(photo(c)), c, c);
  assert.equal(read(photo("30005501", { mod: 4 })), "30005501");
  assert.equal(read(photo("96385074", { mod: 3 })), "96385074");
});

test("dans tous les sens : couché, debout, de biais, à l'envers", () => {
  for (const deg of [90, 180, 270, 17, -23, 45, 133]) assert.equal(read(photo(CODES[0], { deg })), CODES[0], `${deg}°`);
});

test("photo moyenne : petit, flou, pâle, plein de grain", () => {
  assert.equal(read(photo(CODES[1], { mod: 2, blur: 0.8 })), CODES[1], "petit");
  assert.equal(read(photo(CODES[2], { mod: 4, blur: 1.8 })), CODES[2], "flou");
  assert.equal(read(photo(CODES[3], { mod: 3, dark: 120, light: 170 })), CODES[3], "pâle");
  assert.equal(read(photo(CODES[4], { mod: 4, noise: 60 })), CODES[4], "grain");
  assert.equal(read(photo(CODES[5], { mod: 3, high: 9 })), CODES[5], "presque tout coupé en hauteur");
});

test("un code abîmé ne devient jamais un autre code", () => {
  for (const [i, c] of CODES.entries()) for (const dirt of i % 2 ? [[-34, -20], [6, 20]] : [[-12, -4], [25, 40]]) {
    const r = read(photo(c, { dirt }));
    assert.ok(r === null || r === "" || r === c, `${c} lu ${r}`);
  }
});

test("des barres vues mais trop petites pour être sûres : l'endroit est rendu, pas un code", () => {
  const r = readBarcode(photo(CODES[0], { mod: 1.15, blur: 1.1, noise: 20 }), { ms: 8000 });
  assert.ok(r === null || r.code === "" || r.code === CODES[0]);
  if (r && !r.code) { assert.ok(Math.abs(r.x - 280) < 60 && Math.abs(r.y - 200) < 90); assert.ok(r.len > 70 && r.len < 160); }
});

test("ce qui n'est pas un code n'en donne pas : rayures, texte, grillage, bruit, image vide", () => {
  const make = f => { const w = 480, h = 260, data = new Uint8Array(w * h), rnd = dice(3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y, rnd); return { data, w, h }; };
  const none = (im, what) => { const r = read(im); assert.ok(!r, `${what} : ${r}`); };
  none(make(x => (Math.floor(x / 4) % 2 ? 40 : 220)), "rayures égales");
  none(make((x, y, r) => r() * 255), "bruit");
  none(make((x, y) => (Math.floor(x / 9) % 2 ^ Math.floor(y / 9) % 2 ? 60 : 200)), "damier");
  none(make(() => 200), "vide");
  none({ data: new Uint8Array(9), w: 3, h: 3 }, "minuscule");
  // des traits de largeurs au hasard : la forme d'un code, sans en être un
  for (let k = 0; k < 6; k++) {
    const rnd = dice(100 + k), cut = []; let x = 30, on = 0;
    while (x < 450) { x += (1 + Math.floor(rnd() * 4)) * 3; cut.push(x); }
    none(make(px => { on = cut.findIndex(c => px < c); return on < 0 || px < 30 ? 220 : on % 2 ? 45 : 220; }), `traits au hasard ${k}`);
  }
});

test("le temps est tenu, même sans rien à lire", () => {
  let t = 0;
  const im = { data: new Uint8Array(1600 * 1200).map((_, i) => (i * 7919) % 256), w: 1600, h: 1200 };
  readBarcode(im, { ms: 50, now: () => (t += 0.2) });
  assert.ok(t < 200, `${t} ms comptés`);
});
