// Génère les icônes PNG de l'app (même dessin que le logo de l'interface) avec Chromium.
// Usage : node tools/icons.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright"); // Playwright installé globalement
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const font = new URL("../fonts/inter-tight.woff2", import.meta.url).href;
const page = (size, glyph) => `<!doctype html><html><head><style>
@font-face { font-family: "Inter Tight"; src: url("${font}") format("woff2"); font-weight: 100 900; }
html, body { margin: 0; background: transparent; }
#i { width: ${size}px; height: ${size}px; display: grid; place-items: center;
  background: linear-gradient(150deg, #8A7CFF 0%, #6D5BFF 55%, #5547C7 100%);
  color: #fff; font-family: "Inter Tight"; font-weight: 820; font-size: ${Math.round(size * glyph)}px; letter-spacing: -.04em; line-height: 1; }
#i span { transform: translateY(-${Math.round(size * glyph * 0.05)}px); }
</style></head><body><div id="i"><span>é</span></div></body></html>`;

const out = [
  ["apple-touch-icon.png", 180, 0.62],
  ["icon-192.png", 192, 0.62],
  ["icon-512.png", 512, 0.62],
  ["maskable-512.png", 512, 0.46],
];
const browser = await chromium.launch();
const p = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, size, glyph] of out) {
  await p.setContent(page(size, glyph));
  await p.evaluate(() => document.fonts.ready);
  await p.locator("#i").screenshot({ path: join(ROOT, "icons", name), omitBackground: true });
  console.log("icône", name);
}
await browser.close();
