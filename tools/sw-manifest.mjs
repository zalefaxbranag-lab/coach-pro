// Écrit la liste des fichiers à mettre en cache et l'empreinte de version dans sw.js.
// Usage : node tools/sw-manifest.mjs [--check]   (--check : échoue si sw.js n'est pas à jour)
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const walk = dir => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const rel = p => relative(ROOT, p).split(sep).join("/");

export function listFiles() {
  const files = ["index.html", "manifest.webmanifest", "styles.css"];
  files.push(...walk(join(ROOT, "src")).filter(p => p.endsWith(".js") || p.endsWith(".css")).map(rel));
  files.push(...walk(join(ROOT, "vendor")).filter(p => p.endsWith(".mjs")).map(rel));
  files.push(...walk(join(ROOT, "fonts")).filter(p => p.endsWith(".woff2")).map(rel));
  files.push(...walk(join(ROOT, "icons")).filter(p => p.endsWith(".png")).map(rel));
  return ["./", ...files.sort()];
}
const START = "// <precache>", END = "// </precache>";
export function render() {
  const files = listFiles();
  const swPath = join(ROOT, "sw.js");
  const sw = readFileSync(swPath, "utf8");
  const a = sw.indexOf(START), b = sw.indexOf(END);
  if (a < 0 || b < a) throw new Error("marqueurs <precache> introuvables dans sw.js");
  const h = createHash("sha256");
  h.update(sw.slice(0, a) + sw.slice(b)); // le reste du service worker compte aussi
  for (const f of files) if (f !== "./") { h.update(f); h.update(readFileSync(join(ROOT, f))); }
  const build = h.digest("hex").slice(0, 12);
  const block = `${START} (écrit par tools/sw-manifest.mjs : ne pas modifier à la main)\nconst BUILD = "${build}";\nconst FILES = ${JSON.stringify(files, null, 0).replace(/","/g, '",\n  "').replace(/^\[/, "[\n  ").replace(/\]$/, ",\n]")};\n`;
  const next = sw.slice(0, a) + block + sw.slice(b);
  return { next, current: sw, build, files, swPath };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { next, current, build, files, swPath } = render();
  if (process.argv.includes("--check")) {
    if (next !== current) { console.error("sw.js n'est pas à jour : lance node tools/sw-manifest.mjs"); process.exit(1); }
    console.log(`sw.js à jour (${build}, ${files.length} fichiers)`);
  } else {
    writeFileSync(swPath, next);
    console.log(`sw.js : version ${build}, ${files.length} fichiers`);
  }
}
