// @ts-check
// Mises à jour : une nouvelle version activée par UN AUTRE onglet ne recharge jamais celui-ci en pleine séance ni
// sous les yeux de la personne : « Nouvelle version prête » quand il est calme, rechargement s'il est caché et calme.
// L'onglet qui a lui-même demandé la mise à jour (calme) se recharge tout de suite.
// Ne peut pas pendre : minuteurs simulés pour tout le fichier (update.js pose un setInterval de 30 s, qui, réel,
// garderait le processus de test en vie indéfiniment), attentes bornées, et 10 s au plus par test.
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";

/** Faux navigateur minimal pour update.js. */
function fakeBrowser({ waiting = false } = {}) {
  /** @type {Record<string, Function[]>} */
  const swOn = {}, docOn = {};
  const posted = /** @type {any[]} */ ([]);
  const env = {
    reloads: 0,
    visibility: "visible",
    sheetOpen: false,
    fire(/** @type {string} */ type) { for (const f of swOn[type] || []) f({}); },
    show(/** @type {string} */ v) { env.visibility = v; for (const f of docOn.visibilitychange || []) f({}); },
    posted,
  };
  const worker = { postMessage: (/** @type {any} */ m) => posted.push(m), addEventListener() {}, state: "installed" };
  const reg = { waiting: waiting ? worker : null, installing: null, addEventListener() {}, update: async () => {} };
  const sw = {
    controller: {},
    addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { (swOn[t] ||= []).push(f); },
    register: async () => reg,
    ready: Promise.resolve({ active: { postMessage() {} } }),
  };
  Object.defineProperty(globalThis, "navigator", { value: { serviceWorker: sw }, configurable: true });
  /** @type {any} */ (globalThis).location = { hostname: "localhost", protocol: "http:", search: "", reload: () => { env.reloads++; } };
  /** @type {any} */ (globalThis).document = {
    get visibilityState() { return env.visibility; },
    addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { (docOn[t] ||= []).push(f); },
    querySelector: (/** @type {string} */ s) => (env.sheetOpen && s.includes(".sheet") ? {} : null),
    activeElement: null, body: {},
  };
  return env;
}
const quiet = console.error;
before(() => { console.error = () => {}; mock.timers.enable({ apis: ["setInterval", "setTimeout"] }); });
after(() => {
  mock.timers.reset();
  console.error = quiet;
  delete (/** @type {any} */ (globalThis)).document; delete (/** @type {any} */ (globalThis)).location;
});
const T = { timeout: 10000 };
const flush = () => new Promise(r => setImmediate(r));
/** Laisse passer les promesses en cours (borné : jamais d'attente sans fin). @param {() => boolean} ok */
async function settled(ok) {
  for (let i = 0; i < 50 && !ok(); i++) await flush();
  return ok();
}
let n = 0;
const load = async () => {
  const upd = await import(`../../src/lib/update.js?t=${++n}`);
  const busy = await import("../../src/lib/busy.js");
  return { upd, busy };
};

test("mise à jour lancée ailleurs, séance en cours ici : pas de rechargement ; proposée une fois calme ; rechargée si cachée", T, async () => {
  const env = fakeBrowser();
  const { upd, busy } = await load();
  let offers = 0;
  upd.onUpdateReady(() => { offers++; });
  await upd.registerSW();
  busy.setBusy("seance", true);
  env.fire("controllerchange");
  await flush();
  assert.equal(env.reloads, 0, "pas de rechargement en pleine séance");
  assert.equal(offers, 0);
  busy.setBusy("seance", false);
  env.sheetOpen = true;
  mock.timers.tick(30000);
  assert.equal(offers, 0, "feuille ouverte : on attend encore");
  env.sheetOpen = false;
  mock.timers.tick(30000);
  await flush();
  assert.equal(offers, 1, "« Nouvelle version prête » proposé, une fois");
  assert.equal(env.reloads, 0, "visible : jamais rechargé sous les yeux");
  mock.timers.tick(30000);
  assert.equal(offers, 1);
  env.show("hidden");
  assert.equal(await settled(() => env.reloads > 0), true, "caché et calme : rechargé");
  assert.equal(env.reloads, 1);
});

test("l'onglet qui a demandé la mise à jour (calme) se recharge tout de suite", T, async () => {
  const env = fakeBrowser({ waiting: true });
  const { upd, busy } = await load();
  busy.setBusy("seance", false);
  await upd.registerSW();
  assert.deepEqual(env.posted, [{ type: "skip" }], "demande d'activation envoyée");
  env.fire("controllerchange");
  assert.equal(await settled(() => env.reloads > 0), true);
  assert.equal(env.reloads, 1);
});

test("isQuiet : séance, feuille ouverte ou champ en saisie = pas calme", T, async () => {
  const env = fakeBrowser();
  const { upd, busy } = await load();
  assert.equal(upd.isQuiet(), true);
  busy.setBusy("note", true);
  assert.equal(upd.isQuiet(), false);
  busy.setBusy("note", false);
  env.sheetOpen = true;
  assert.equal(upd.isQuiet(), false);
  env.sheetOpen = false;
  /** @type {any} */ (globalThis).document.activeElement = { matches: () => true };
  assert.equal(upd.isQuiet(), false, "champ en saisie");
});
