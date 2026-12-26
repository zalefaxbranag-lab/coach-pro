// Contrôles statiques : service worker à jour, imports résolus, aucune API dangereuse, isolement de l'origine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { render, listFiles } from "../tools/sw-manifest.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const srcFiles = walk(join(ROOT, "src")).filter(p => p.endsWith(".js"));
const rel = p => relative(ROOT, p).split(sep).join("/");
/** Code sans les commentaires (pour ne pas signaler une règle citée en commentaire). */
const code = p => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

test("sw.js est à jour (liste des fichiers et empreinte)", () => {
  const { next, current } = render();
  assert.equal(current, next, "lance : node tools/sw-manifest.mjs");
});

test("index.html précharge les modules de l'accueil, app.js en premier ; chunks.js connaît le reste", () => {
  const { indexCurrent, indexNext, chunksCurrent, chunksNext } = render();
  assert.equal(indexCurrent, indexNext, "lance : node tools/sw-manifest.mjs");
  assert.equal(chunksCurrent, chunksNext, "lance : node tools/sw-manifest.mjs");
  const links = [...indexCurrent.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map(m => m[1]);
  assert.equal(links[0], "src/app.js");
  assert.ok(links.length > 20, `${links.length} modules préchargés seulement`);
  assert.ok(links.includes("vendor/preact.mjs"));
  assert.ok(!links.includes("src/lib/types.js"), "types.js n'a que des types JSDoc : inutile de le précharger");
  const cached = new Set(listFiles());
  for (const l of links) assert.ok(cached.has(l), `préchargé mais pas dans le cache hors ligne : ${l}`);
});

test("chaque import pointe vers un fichier existant et mis en cache", () => {
  const cached = new Set(listFiles());
  const seen = new Set();
  const queue = [join(ROOT, "src/boot.js")];
  while (queue.length) {
    const f = queue.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    assert.ok(existsSync(f), `fichier manquant : ${rel(f)}`);
    assert.ok(cached.has(rel(f)), `pas dans le cache hors ligne : ${rel(f)}`);
    const txt = readFileSync(f, "utf8");
    for (const m of txt.matchAll(/(?:^|[\s;])(?:import|export)\s[^"'`]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm)) {
      const spec = m[1] || m[2];
      assert.ok(spec.startsWith("."), `import non relatif interdit (${spec}) dans ${rel(f)}`);
      queue.push(join(dirname(f), spec));
    }
  }
  assert.ok(seen.size > 20, "graphe d'imports trop petit : le parcours a échoué");
});

test("aucune API dangereuse dans le code de l'app", () => {
  const banned = [/\.innerHTML\s*=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /dangerouslySetInnerHTML/, /\beval\s*\(/, /new\s+Function\s*\(/,
    /document\.write/, /srcdoc/, /["'`]javascript:/i, /setAttribute\(\s*["']on/i];
  for (const f of srcFiles) {
    const c = code(f);
    for (const re of banned) assert.ok(!re.test(c), `${rel(f)} : motif interdit ${re}`);
  }
});

// Vu en vrai (« Modifier la fiche ») : un texte caché plus bas que l'écran l'allongeait, un champ qui prenait le focus le faisait
// glisser, et il restait un vide en bas jusqu'au rechargement.
test("l'écran lui-même ne glisse jamais : ni `scrollIntoView`, ni texte caché qui l'allonge", () => {
  for (const f of srcFiles) assert.ok(!/\.scrollIntoView\s*\(/.test(code(f)), `${rel(f)} : passer par scrollInto (src/lib/scroll.js)`);
  const css = readFileSync(join(ROOT, "styles.css"), "utf8");
  assert.match(css, /\n\.screen \{[^}]*overflow: hidden; overflow: clip;/, "`.screen` coupe sans pouvoir défiler");
  assert.match(css, /\n\.sr-only \{[^}]*top: 0; left: 0;/, "un texte caché reste en haut de son parent");
});

test("isolement : stockage local et caches toujours préfixés elan1", () => {
  for (const f of srcFiles) {
    const c = code(f);
    for (const m of c.matchAll(/localStorage\.(?:setItem|getItem|removeItem)\(\s*([^,)]+)/g)) {
      const arg = m[1].trim();
      assert.ok(/^["'`]elan1\./.test(arg) || /^(KEY|PROFILE_KEY|SOLO_ACCENT_KEY|[A-Z_]+_KEY)$/.test(arg) || /^`\$\{LS_PREFIX\}/.test(arg),
        `${rel(f)} : clé localStorage non préfixée (${arg})`);
    }
    assert.ok(!/localStorage\.clear\(/.test(c), `${rel(f)} : localStorage.clear() interdit (autre app sur l'origine)`);
    assert.ok(!/indexedDB\.deleteDatabase/.test(c) || /elan1/.test(c), `${rel(f)} : suppression de base IndexedDB suspecte`);
    for (const m of c.matchAll(/caches\.delete\(([^)]*)\)/g)) {
      assert.ok(/startsWith\(\s*["']elan1-["']\s*\)/.test(c), `${rel(f)} : caches.delete sans filtre elan1-`);
      void m;
    }
  }
  const sw = readFileSync(join(ROOT, "sw.js"), "utf8");
  assert.match(sw, /key\.startsWith\("elan1-"\) && key !== CACHE/);
  assert.ok(!/caches\.delete\((?!key\))/.test(sw), "sw.js ne doit supprimer que ses propres caches");
  const idb = readFileSync(join(ROOT, "src/config.js"), "utf8");
  assert.match(idb, /IDB_NAME = "elan1-data"/);
});

test("aucune ressource tierce dans la page", () => {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(!/^(https?:)?\/\//.test(m[1]), `ressource externe : ${m[1]}`);
  assert.match(html, /script-src 'self';/);
  assert.ok(!/<script>(?!\s*<\/script>)/.test(html.replace(/<script [^>]*src=[^>]*><\/script>/g, "")), "script en ligne interdit");
});

/** Chaînes d'une expression qui peuvent en être le résultat (pas les opérandes d'une comparaison ni les clés d'objet). */
function resultStrings(expr) {
  const out = [];
  for (const x of expr.matchAll(/["']([a-z][a-z0-9-]+)["']/g)) {
    const before = expr.slice(Math.max(0, x.index - 4), x.index);
    const after = expr.slice(x.index + x[0].length);
    if (/[=!]=\s*$/.test(before) || /^\s*(?:[=!]==?|:(?!\s*["'`]?[a-z-]+["'`]?\s*[,}]))/.test(after) || /^\s*\)/.test(after) && /\.(?:includes|startsWith|test)\($/.test(expr.slice(0, x.index))) continue;
    out.push(x[1]);
  }
  return out;
}

test("chaque icône utilisée existe (sinon un « ? » s'affiche)", async () => {
  const { ICONS } = await import("../src/ui/icon-data.js");
  await import("../src/ui/icon-food.js"); // celles de la nutrition, ajoutées par les deux espaces
  const missing = [];
  for (const f of srcFiles) {
    const txt = code(f);
    // name="x" (Icon), icon="x" / icon: "x" (props), et icônes choisies par ternaire : icon=${a ? "x" : "y"}
    const found = [
      ...[...txt.matchAll(/<\$\{Icon\}[^>]*?\bname=["']([a-z0-9-]+)["']/g)].map(m => m[1]),
      ...[...txt.matchAll(/\bicon=["']([a-z0-9-]+)["']/g)].map(m => m[1]),
      ...[...txt.matchAll(/\bicon:\s*["']([a-z0-9-]+)["']/g)].map(m => m[1]),
      ...[...txt.matchAll(/(?:<\$\{Icon\}[^>]*?\bname|\bicon)=\$\{([^}]{0,200})\}/g)].flatMap(m => resultStrings(m[1])),
    ];
    for (const n of found) if (!Object.prototype.hasOwnProperty.call(ICONS, n)) missing.push(`${rel(f)} : ${n}`);
  }
  assert.deepEqual([...new Set(missing)], [], "icônes inconnues (voir src/ui/icon-data.js)");
});

test("chaque icône se dessine en entier (aucun trait sans attributs)", async () => {
  const { ICONS } = await import("../src/ui/icon-data.js");
  await import("../src/ui/icon-food.js");
  const need = { path: ["d"], line: ["x1", "x2", "y1", "y2"], circle: ["cx", "cy", "r"], rect: ["width", "height"], polyline: ["points"], polygon: ["points"], ellipse: ["cx", "cy", "rx", "ry"] };
  const bad = [];
  for (const [name, els] of Object.entries(ICONS)) {
    for (const [tag, attrs] of els) {
      const req = need[tag];
      if (!req) { bad.push(`${name} : élément inconnu <${tag}>`); continue; }
      for (const a of req) if (attrs?.[a] === undefined || attrs[a] === "") bad.push(`${name} : <${tag}> sans ${a}`);
    }
  }
  assert.deepEqual(bad, []);
});

// iOS n'affiche une image de lancement que si elle a exactement la taille de l'écran : une balise oubliée ou une image refaite à une
// autre taille, et l'app s'ouvre de nouveau sur un éclair blanc, sans aucune erreur.
test("écrans de lancement : une image par téléphone et par tablette, à sa vraie taille, jamais dans le cache hors ligne", async () => {
  const { launches, links } = await import("../tools/icons.mjs");
  const tags = readFileSync(join(ROOT, "index.html"), "utf8").match(/<link rel="apple-touch-startup-image"[^>]*>/g) || [];
  assert.deepEqual(tags, links(), "les balises d'index.html ne sont plus celles de tools/icons.mjs (`links()`)");
  assert.deepEqual(readdirSync(join(ROOT, "launch")).map(f => `launch/${f}`).sort(), launches().map(l => l.file).sort(), "lance : node tools/icons.mjs");
  const cached = new Set(listFiles());
  for (const l of launches()) {
    const png = readFileSync(join(ROOT, l.file));
    assert.equal(png.toString("latin1", 1, 4), "PNG", l.file);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [l.vw * l.r, l.vh * l.r], `${l.file} : iOS ignore une image d'une autre taille`);
    assert.ok(png.length < 60000, `${l.file} pèse ${png.length} octets`);
    assert.ok(!cached.has(l.file), `${l.file} : un téléphone n'en utilise qu'une, il ne les télécharge pas toutes`);
  }
  assert.equal(JSON.parse(readFileSync(join(ROOT, "manifest.webmanifest"), "utf8")).background_color, "#6D5BFF", "Android : le fond de lancement a la couleur de l'icône");
});

// Un iPhone resté sur iOS 15 ne sait pas lire les fichiers de l'app : sans ce contrôle, il affichait « L'app n'a pas pu démarrer »,
// avec un bouton « Réparer » qui ne pouvait rien réparer.
test("téléphone trop ancien : prévenu avant tout le reste, avec quoi faire, par un script qu'il sait lire", async () => {
  const { runInNewContext } = await import("node:vm");
  const src = readFileSync(join(ROOT, "src/theme-early.js"), "utf8"), bare = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  for (const re of [/=>/, /`/, /\b(?:const|let|class|import|export|async)\b/, /\?\./, /\?\?/]) assert.ok(!re.test(bare), `trop récent pour un vieux navigateur : ${re}`);
  /** @param {{ ua: string, pack?: boolean, mix?: boolean }} o */
  const run = o => {
    const attrs = /** @type {Record<string, string>} */ ({}), said = /** @type {string[]} */ ([]);
    const node = () => ({ set className(/** @type {string} */ _v) { /* rien */ }, set textContent(/** @type {string} */ v) { if (v) said.push(v); }, appendChild() { /* rien */ } });
    const window = /** @type {any} */ ({ matchMedia: () => ({ matches: false }) });
    if (o.pack !== false) window.DecompressionStream = class { /* rien */ };
    runInNewContext(src, { window, RegExp, CSS: { supports: () => o.mix !== false }, navigator: { userAgent: o.ua, maxTouchPoints: 5 }, localStorage: { getItem: () => null },
      document: { readyState: "complete", addEventListener() { /* rien */ }, documentElement: { setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs[k] = v; } }, getElementById: node, createElement: node } });
    return { old: "data-old" in attrs, theme: attrs["data-theme"], said: said.join(" ") };
  };
  const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) Version/15.6 Safari/604.1";
  assert.deepEqual(run({ ua: IOS }), { old: false, theme: "light", said: "" }, "un téléphone à jour ne voit rien");
  const ios = run({ ua: IOS, pack: false });
  assert.ok(ios.old && ios.theme === "light");
  assert.match(ios.said, /besoin d'une mise à jour.*Réglages, puis Général, puis Mise à jour logicielle.*iOS 16\.4/);
  assert.match(run({ ua: "Mozilla/5.0 (Linux; Android 9) Chrome/88.0", mix: false }).said, /Play Store/);
  assert.match(readFileSync(join(ROOT, "src/boot.js"), "utf8"), /hasAttribute\("data-old"\)/, "boot.js ne démarre pas l'app par-dessus");
});
