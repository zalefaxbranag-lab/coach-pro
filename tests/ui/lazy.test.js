// Morceaux chargés à la demande (src/ui/lazy.js) : l'attente, l'arrivée, l'ordre, et le poids de ce que l'accueil attend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { html } from "../../src/lib/html.js";
import { rendu } from "../rendu.js";
import { CHUNKS } from "../../src/ui/chunks.js";
import { WAIT_TEXT } from "../../src/ui/boot-view.js";
import { lazy, partsOf, preload, preloadRoute, ready, warm } from "../../src/ui/lazy.js";
import { chunkFiles, lazyParts, moduleOrder } from "../../tools/sw-manifest.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = f => readFileSync(`${ROOT}/${f}`, "utf8");

test("un morceau : le logo, ou ce qu'on a prévu, puis l'écran ; demandé une seule fois", async () => {
  let asked = 0;
  const load = async () => { asked++; return { Hello: ({ who }) => html`<p>Bonjour ${who}</p>` }; };
  const Plain = lazy("essai-a", load, m => m.Hello);
  const Told = lazy("essai-b", load, m => m.Hello, ({ who, failed }) => html`<p>${failed ? "raté" : `Un instant, ${who}`}</p>`);
  const a = rendu(() => html`<${Plain} who="Nadia" />`), b = rendu(() => html`<${Told} who="Nadia" />`);
  assert.match(a.text(), /Chargement/);
  assert.ok(a.text().includes(WAIT_TEXT), "l'attente dit ce qui se passe");
  assert.equal(b.text(), "Un instant, Nadia");
  assert.equal(asked, 0, "rien n'est demandé avant l'affichage ou `ready`");
  await Promise.all([ready("essai-a"), ready("essai-a"), ready("essai-b")]);
  await ready("essai-a");
  assert.equal(asked, 2, "une fois par morceau");
  for (const x of [a, b]) { await x.act(() => {}); assert.equal(x.text(), "Bonjour Nadia"); }
  assert.equal(rendu(() => html`<${Plain} who="Marc" />`).text(), "Bonjour Marc", "déjà là : aucune attente au second affichage");
});

test("un morceau qui ne vient pas ne lève pas, et se redemande", async () => {
  let n = 0;
  const Late = lazy("essai-c", async () => { if (++n === 1) throw new TypeError("réseau"); return { X: () => html`<p>là</p>` }; }, m => m.X);
  await ready("essai-c");
  assert.match(rendu(() => html`<${Late} />`).text(), /Chargement/);
  await ready("essai-c");
  assert.equal(n, 2);
  assert.equal(rendu(() => html`<${Late} />`).text(), "là");
  await ready("un-nom-inconnu");
});

test("le reste de l'app se charge derrière : ce qu'on demande d'abord, puis tout, morceaux d'un morceau compris ; une panne n'arrête rien", async () => {
  /** @type {string[]} */
  const seen = [];
  const part = (name, then) => lazy(name, async () => { seen.push(name); if (then) then(); return { X: () => null }; }, m => m.X);
  part("essai-1");
  part("essai-2", () => { throw new Error("réseau"); });
  part("essai-3", () => part("essai-4"));
  await warm(["essai-3", "un-nom-inconnu"]);
  assert.deepEqual(seen, ["essai-3", "essai-1", "essai-2", "essai-4"]);
});

test("l'accueil ne charge ni le moteur, ni la démo, ni les réponses toutes prêtes", () => {
  const base = moduleOrder();
  for (const f of ["src/engine/index.js", "src/engine/commands.js", "src/demo/simulate.js", "src/ai/fallback.js", "src/ai/safety.js", "src/domain/exercises.js", "src/views/shared/spaces.js", "src/views/coach/shell.js", "src/views/student/shell.js"]) {
    assert.ok(!base.includes(f), `${f} est revenu dans ce que l'accueil attend : l'importer à la demande (src/ui/lazy.js)`);
  }
  const ko = base.reduce((n, f) => n + gzipSync(read(f)).length, 0) / 1024;
  assert.ok(ko < 140, `${ko.toFixed(0)} Ko compressés avant le premier écran (140 au plus) : une barre de réseau, c'est environ 180 Ko par seconde`);
});

test("chaque morceau déclaré a sa liste de fichiers, et chaque adresse ses morceaux", () => {
  const parts = lazyParts();
  assert.deepEqual(Object.keys(CHUNKS).sort(), [...parts.keys()].sort());
  assert.deepEqual(CHUNKS, chunkFiles(), "lance : node tools/sw-manifest.mjs");
  const base = new Set(moduleOrder());
  for (const [name, { entry }] of parts) {
    assert.equal(CHUNKS[name][0], entry, name);
    assert.ok(!CHUNKS[name].some(f => base.has(f)), `${name} : un fichier de l'accueil demandé deux fois`);
  }
  const of = { "#/": [], "": [], "#/mentions": ["mentions"], "#/coach": ["coach"], "#/coach/eleves?x=1": ["coach"], "#/eleve/seances": ["eleve"], "#/solo": ["eleve"], "#/presentation": ["presentation"], "#/rejoindre?v=2&c=L%C3%A9a": ["rejoindre", "eleve"] };
  for (const [hash, want] of Object.entries(of)) {
    assert.deepEqual(partsOf(hash), want, hash);
    for (const name of want) assert.ok(CHUNKS[name], name);
  }
});

test("les fichiers d'un morceau sont tous demandés d'avance, une seule fois", () => {
  /** @type {string[]} */
  const links = [];
  const g = /** @type {any} */ (globalThis), before = g.document;
  g.document = { head: { append: l => links.push(`${l.rel} ${l.href}`) }, createElement: () => ({}) };
  try {
    preloadRoute("#/coach");
    preload("coach");
    preload("un-nom-inconnu");
    assert.deepEqual(links, CHUNKS.coach.map(f => `modulepreload ${f}`));
    const more = links.length;
    preloadRoute("#/eleve");
    assert.equal(new Set(links).size, links.length, "aucun doublon");
    assert.ok(links.length > more);
  } finally { g.document = before; }
});

test("index.html : la même phrase d'attente que l'app", () => {
  assert.ok(read("index.html").includes(`<p class="boot-wait">${WAIT_TEXT}</p>`));
  assert.match(read("styles.css"), /\.boot-wait \{[^}]*animation: boot-wait [^}]* 4s both/, "elle n'apparaît qu'après quatre secondes");
});
