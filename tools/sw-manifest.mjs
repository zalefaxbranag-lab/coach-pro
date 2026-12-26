// Écrit la liste des fichiers à mettre en cache et l'empreinte de version dans sw.js, la liste des modules de l'accueil à
// précharger dans index.html (<link rel="modulepreload">) : le navigateur les demande tous dès le départ au lieu de
// les découvrir import par import (8 allers-retours sur un réseau mobile), et, pour la même raison, les fichiers de chaque
// morceau chargé à la demande (src/ui/lazy.js) dans src/ui/chunks.js.
// Usage : node tools/sw-manifest.mjs [--check]   (--check : échoue si sw.js ou index.html ne sont pas à jour)
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, sep, dirname, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const walk = dir => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const rel = p => relative(ROOT, p).split(sep).join("/");

export function listFiles() {
  const files = ["index.html", "manifest.webmanifest", "styles.css"];
  files.push(...walk(join(ROOT, "src")).filter(p => /\.(js|css|jpg)$/.test(p)).map(rel)); // .jpg : les plats de la démo
  files.push(...walk(join(ROOT, "vendor")).filter(p => p.endsWith(".mjs")).map(rel));
  files.push(...walk(join(ROOT, "fonts")).filter(p => p.endsWith(".woff2")).map(rel));
  files.push(...walk(join(ROOT, "icons")).filter(p => p.endsWith(".png")).map(rel));
  return ["./", ...files.sort()];
}
/** Imports statiques d'un module (lignes de code seulement : pas les types JSDoc ni les commentaires). @param {string} file */
function importsOf(file) {
  const txt = readFileSync(file, "utf8");
  /** @type {string[]} */
  const out = [];
  for (const m of txt.matchAll(/(?:^|[\s;])(?:import|export)\s[^"'`]*?from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm)) {
    const lineStart = txt.lastIndexOf("\n", m.index + (m[0].match(/^\s*/) || [""])[0].length) + 1;
    const line = txt.slice(lineStart, txt.indexOf("\n", lineStart) < 0 ? undefined : txt.indexOf("\n", lineStart)).trim();
    if (line.startsWith("*") || line.startsWith("//") || line.startsWith("/*")) continue;
    const spec = m[1] || m[2];
    if (spec.startsWith(".")) out.push(normalize(join(dirname(file), spec)));
  }
  return out;
}

/** Modules demandés par un fichier, dans l'ordre où le navigateur les découvre (largeur d'abord) ; sans les imports à la demande. */
export function moduleOrder(from = "src/app.js") {
  const first = join(ROOT, from);
  const seen = new Set([first]);
  const order = [first];
  for (let i = 0; i < order.length; i++) {
    for (const d of importsOf(order[i])) if (!seen.has(d) && existsSync(d)) { seen.add(d); order.push(d); }
  }
  return order.map(rel);
}

const CHUNKS_FILE = "src/ui/chunks.js";
/** Les morceaux déclarés dans le code (`lazy("nom", () => import("./fichier.js")…`) : où, et par quel module ils commencent. */
export function lazyParts() {
  /** @type {Map<string, { entry: string, by: string }>} */
  const out = new Map();
  for (const p of walk(join(ROOT, "src")).filter(p => p.endsWith(".js"))) {
    for (const m of readFileSync(p, "utf8").matchAll(/\blazy\("([\w-]+)", \(\) => import\("([^"]+)"\)/g)) {
      const to = normalize(join(dirname(p), m[2]));
      if (!existsSync(to)) throw new Error(`${rel(p)} : le morceau « ${m[1]} » demande ${m[2]}, introuvable`);
      if (out.has(m[1])) throw new Error(`deux morceaux s'appellent « ${m[1]} »`);
      out.set(m[1], { entry: rel(to), by: rel(p) });
    }
  }
  return out;
}
/** Fichiers de chaque morceau, sans ceux de l'accueil, ni ceux que son écran d'origine a forcément déjà chargés. @returns {Record<string, string[]>} */
export function chunkFiles() {
  const parts = lazyParts(), base = new Set(moduleOrder());
  const all = new Map([...parts].map(([name, { entry }]) => [name, moduleOrder(entry)]));
  /** @type {Record<string, string[]>} */
  const out = {};
  for (const [name, { by }] of parts) {
    const homes = base.has(by) ? [] : [...all].filter(([n, files]) => n !== name && files.includes(by)).map(([, files]) => new Set(files));
    out[name] = /** @type {string[]} */ (all.get(name)).filter(f => !base.has(f) && !(homes.length && homes.every(h => h.has(f))));
  }
  return out;
}
function renderChunks() {
  const path = join(ROOT, CHUNKS_FILE);
  if (!existsSync(path)) writeFileSync(path, "export const CHUNKS = {};\n"); // l'accueil l'importe : il doit exister pour être compté
  const chunks = chunkFiles(), files = [...new Set(Object.values(chunks).flat())], at = new Map(files.map((f, i) => [f, i]));
  const next = `// @ts-check
// Écrit par tools/sw-manifest.mjs : ne pas modifier à la main.
/* Fichiers de chaque morceau chargé à la demande (lazy.js), dans l'ordre où le navigateur les découvrirait. */
const F = \`${files.join("\\n")}\`.split("\\n");
/** @type {Record<string, string[]>} */
export const CHUNKS = {
${Object.entries(chunks).map(([name, list]) => `  ${JSON.stringify(name)}: [${list.map(f => at.get(f)).join(", ")}].map(i => F[i]),`).join("\n")}
};
`;
  return { chunksPath: path, chunksCurrent: readFileSync(path, "utf8"), chunksNext: next };
}

const P_START = "<!-- modulepreload -->", P_END = "<!-- /modulepreload -->";
/** index.html avec la liste des modules à précharger. */
export function renderIndex() {
  const indexPath = join(ROOT, "index.html");
  const html = readFileSync(indexPath, "utf8");
  const a = html.indexOf(P_START), b = html.indexOf(P_END);
  if (a < 0 || b < a) throw new Error("marqueurs <!-- modulepreload --> introuvables dans index.html");
  const links = moduleOrder().map(f => `<link rel="modulepreload" href="${f}">`).join("\n");
  const next = html.slice(0, a) + `${P_START}\n${links}\n` + html.slice(b);
  return { indexPath, indexCurrent: html, indexNext: next };
}

const START = "// <precache>", END = "// </precache>";
export function render() {
  const { chunksPath, chunksCurrent, chunksNext } = renderChunks();
  const files = listFiles();
  const { indexPath, indexCurrent, indexNext } = renderIndex();
  const swPath = join(ROOT, "sw.js");
  const sw = readFileSync(swPath, "utf8");
  const a = sw.indexOf(START), b = sw.indexOf(END);
  if (a < 0 || b < a) throw new Error("marqueurs <precache> introuvables dans sw.js");
  const h = createHash("sha256");
  h.update(sw.slice(0, a) + sw.slice(b)); // le reste du service worker compte aussi
  for (const f of files) if (f !== "./") { h.update(f); h.update(f === "index.html" ? Buffer.from(indexNext) : f === CHUNKS_FILE ? Buffer.from(chunksNext) : readFileSync(join(ROOT, f))); }
  const build = h.digest("hex").slice(0, 12);
  const block = `${START} (écrit par tools/sw-manifest.mjs : ne pas modifier à la main)\nconst BUILD = "${build}";\nconst FILES = ${JSON.stringify(files, null, 0).replace(/","/g, '",\n  "').replace(/^\[/, "[\n  ").replace(/\]$/, ",\n]")};\n`;
  const next = sw.slice(0, a) + block + sw.slice(b);
  return { next, current: sw, build, files, swPath, indexPath, indexCurrent, indexNext, chunksPath, chunksCurrent, chunksNext };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { next, current, build, files, swPath, indexPath, indexCurrent, indexNext, chunksPath, chunksCurrent, chunksNext } = render();
  const preload = (indexNext.match(/rel="modulepreload"/g) || []).length;
  if (process.argv.includes("--check")) {
    if (next !== current || indexNext !== indexCurrent || chunksNext !== chunksCurrent) { console.error("sw.js, index.html ou src/ui/chunks.js n'est pas à jour : lance node tools/sw-manifest.mjs"); process.exit(1); }
    console.log(`sw.js à jour (${build}, ${files.length} fichiers) ; index.html : ${preload} modules préchargés`);
  } else {
    writeFileSync(chunksPath, chunksNext);
    writeFileSync(indexPath, indexNext);
    writeFileSync(swPath, next);
    console.log(`sw.js : version ${build}, ${files.length} fichiers ; index.html : ${preload} modules préchargés`);
  }
}
