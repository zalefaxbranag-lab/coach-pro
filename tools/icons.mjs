// Dessine les icônes de l'app et ses écrans de lancement (iPhone, iPad) avec Chromium : le même « é » que le logo de l'interface.
// Usage : node tools/icons.mjs   (écrit icons/ et launch/ ; les balises des écrans de lancement sont dans index.html : `links()`)
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { inflateSync, deflateSync, crc32 } from "node:zlib";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Écrans à couvrir : largeur, hauteur (tenu droit), densité. iPhone d'iOS 16.4 et plus ; iPad, dans les deux sens. */
export const PHONES = [[375, 667, 2], [414, 736, 3], [375, 812, 3], [414, 896, 2], [414, 896, 3], [390, 844, 3], [428, 926, 3], [393, 852, 3], [430, 932, 3], [402, 874, 3], [420, 912, 3], [440, 956, 3]];
export const TABLETS = [[744, 1133, 2], [768, 1024, 2], [810, 1080, 2], [820, 1180, 2], [834, 1112, 2], [834, 1194, 2], [834, 1210, 2], [1024, 1366, 2], [1032, 1376, 2]];
/** Chaque image : l'écran visé, sa taille, son fichier. */
export const launches = () => [...PHONES.map(p => [...p, false]), ...TABLETS.flatMap(p => [[...p, false], [...p, true]])]
  .map(([w, h, r, flat]) => ({ w, h, r, flat, vw: flat ? h : w, vh: flat ? w : h, file: `launch/${(flat ? h : w) * r}x${(flat ? w : h) * r}.png` }));
/** Leurs balises, à l'identique dans index.html (tests/static.test.js). */
export const links = () => launches().map(l => `<link rel="apple-touch-startup-image" media="(device-width: ${l.w}px) and (device-height: ${l.h}px) and (-webkit-device-pixel-ratio: ${l.r}) and (orientation: ${l.flat ? "landscape" : "portrait"})" href="${l.file}">`);

/** Le dégradé des écrans de lancement, de haut en bas (styles.css : `--launch`). */
const STOPS = [[0, [0x7E, 0x6E, 0xFF]], [.46, [0x6D, 0x5B, 0xFF]], [1, [0x55, 0x47, 0xC7]]];
/** Sa couleur à cette hauteur (0 à 1). @param {number} t */
function shade(t) {
  const i = t < /** @type {number} */ (STOPS[1][0]) ? 0 : 1, [a, ca] = /** @type {[number, number[]]} */ (STOPS[i]), [b, cb] = /** @type {[number, number[]]} */ (STOPS[i + 1]);
  return ca.map((v, k) => Math.round(v + (cb[k] - v) * ((t - a) / (b - a))));
}
/** Un PNG de Chromium (8 bits, RVBA ou RVB) réécrit au plus court : sans transparence, chaque ligne avec le filtre qui lui va. `flat` :
 * le fond, tramé par le navigateur, reprend sa couleur exacte (dix fois plus léger, même image). @param {Buffer} png @param {boolean} flat */
function pack(png, flat) {
  let at = 8, w = 0, h = 0, n = 4;
  /** @type {Buffer[]} */
  const parts = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at), type = png.toString("latin1", at + 4, at + 8), data = png.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); n = data[9] === 6 ? 4 : 3; }
    if (type === "IDAT") parts.push(data);
    at += len + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)), wide = w * n, px = Buffer.alloc(wide * h), out = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (wide + 1)];
    for (let x = 0; x < wide; x++) {
      const v = raw[y * (wide + 1) + 1 + x], a = x < n ? 0 : px[y * wide + x - n], b = y ? px[(y - 1) * wide + x] : 0, c = x < n || !y ? 0 : px[(y - 1) * wide + x - n];
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      px[y * wide + x] = v + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0);
    }
  }
  const rgb = Buffer.alloc(w * 3 * h);
  for (let y = 0; y < h; y++) {
    const s = shade((y + .5) / h);
    for (let x = 0; x < w; x++) {
      const i = y * wide + x * n, o = (y * w + x) * 3, near = flat && s.every((v, k) => Math.abs(v - px[i + k]) <= 3);
      for (let k = 0; k < 3; k++) rgb[o + k] = near ? s[k] : px[i + k];
    }
  }
  const row = w * 3;
  for (let y = 0; y < h; y++) {
    let best = Infinity;
    for (const f of [1, 2, 4]) {
      const line = Buffer.alloc(row);
      let sum = 0;
      for (let x = 0; x < row; x++) {
        const v = rgb[y * row + x], a = x < 3 ? 0 : rgb[y * row + x - 3], b = y ? rgb[(y - 1) * row + x] : 0, c = x < 3 || !y ? 0 : rgb[(y - 1) * row + x - 3];
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        line[x] = v - (f === 1 ? a : f === 2 ? b : pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
        sum += line[x] < 128 ? line[x] : 256 - line[x];
      }
      if (sum < best) { best = sum; out[y * (row + 1)] = f; line.copy(out, y * (row + 1) + 1); }
    }
  }
  const chunk = (/** @type {string} */ type, /** @type {Buffer} */ data) => {
    const b = Buffer.concat([Buffer.alloc(4), Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
    b.writeUInt32BE(data.length, 0); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([png.subarray(0, 8), chunk("IHDR", head), chunk("IDAT", deflateSync(out, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { chromium } = createRequire(import.meta.url)("playwright"); // Playwright installé globalement
  // La police est donnée dans la page elle-même : une page vide n'a pas le droit de lire un fichier du disque, et dessinait l'icône
  // avec une autre police, en silence.
  const font = readFileSync(join(ROOT, "fonts/inter-tight.woff2")).toString("base64");
  const page = (w, h, glyph, ground) => `<!doctype html><html><head><style>
@font-face { font-family: "Inter Tight"; src: url("data:font/woff2;base64,${font}") format("woff2"); font-weight: 100 900; }
html, body { margin: 0; background: transparent; }
#i { width: ${w}px; height: ${h}px; display: grid; place-items: center; background: ${ground}; overflow: hidden;
  color: #fff; font-family: "Inter Tight"; font-weight: 820; font-size: ${glyph}px; line-height: 1; }
#i span { width: ${Math.round(glyph * 1.12)}px; height: ${Math.round(glyph * 1.12)}px; display: grid; place-items: center; }
</style></head><body><div id="i"><span>é</span></div></body></html>`;
  const TILE = "linear-gradient(150deg, #8A7CFF 0%, #6D5BFF 55%, #5547C7 100%)", FULL = "linear-gradient(#7E6EFF, #6D5BFF 46%, #5547C7)"; // FULL : `STOPS`

  const browser = await chromium.launch();
  const draw = async (/** @type {string} */ file, w, h, dpr, glyph, ground) => {
    const p = await browser.newPage({ deviceScaleFactor: dpr, viewport: { width: w, height: h } });
    await p.setContent(page(w, h, glyph, ground));
    const ok = await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('820 40px "Inter Tight"') && [...document.fonts].every(f => f.status === "loaded"); });
    if (!ok) throw new Error("la police du logo n'est pas chargée");
    writeFileSync(join(ROOT, file), pack(await p.locator("#i").screenshot(), ground === FULL));
    await p.close();
  };
  rmSync(join(ROOT, "launch"), { recursive: true, force: true });
  mkdirSync(join(ROOT, "launch"), { recursive: true });
  for (const [name, size, share] of [["apple-touch-icon.png", 180, .74], ["icon-192.png", 192, .74], ["icon-512.png", 512, .74], ["maskable-512.png", 512, .56]]) await draw(`icons/${name}`, size, size, 1, Math.round(size * share), TILE);
  for (const l of launches()) await draw(l.file, l.vw, l.vh, l.r, 118, FULL);
  console.log("icônes et", launches().length, "écrans de lancement");
  await browser.close();
}
