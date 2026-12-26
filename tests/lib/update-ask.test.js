// @ts-check
// « Y a-t-il plus récent ? », demandé par la personne : jamais « à jour » avant de le savoir, et « Recharger » recharge une fois.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyNow, checkUpdate, shippedAt } from "../../src/lib/update-ask.js";

const quiet = console.error;
/** Faux navigateur : une inscription, ce qui s'y installe, et ce qu'on lui envoie. */
function fake() {
  /** @type {Function[]} */
  const on = [];
  const env = { posted: /** @type {any[]} */ ([]), reloads: 0, take: () => { for (const f of on.splice(0)) f(); } };
  const reg = /** @type {any} */ ({ waiting: null, installing: null, update: async () => {} });
  const sw = /** @type {any} */ ({ controller: {}, getRegistration: async () => reg, addEventListener: (/** @type {string} */ _, /** @type {Function} */ f) => on.push(f) });
  const nav = /** @type {any} */ ({ onLine: true, serviceWorker: sw });
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
  /** @type {any} */ (globalThis).location = { hostname: "localhost", protocol: "http:", search: "", reload: () => { env.reloads++; } };
  return { env, reg, sw, nav };
}
const flush = () => new Promise(r => setImmediate(r));

test("à jour, pas de réseau, rien à qui le demander, première visite", async () => {
  const { reg, sw, nav } = fake();
  assert.equal(await checkUpdate(), "a-jour");
  nav.onLine = false;
  assert.equal(await checkUpdate(), "inconnu", "hors ligne : on ne sait pas");
  nav.onLine = true; reg.update = async () => { throw new TypeError("réseau"); };
  assert.equal(await checkUpdate(), "inconnu");
  sw.getRegistration = async () => undefined;
  assert.equal(await checkUpdate(), "inconnu");
  sw.getRegistration = async () => reg; sw.controller = null; reg.update = async () => { reg.installing = { state: "installing" }; };
  assert.equal(await checkUpdate(), "a-jour", "première visite : ce qui s'installe est cette version-ci");
});

test("une version arrive : attendue, puis « prête » ; abandonnée en route, on ne promet rien", async () => {
  for (const [end, said] of [["installed", "prete"], ["redundant", "inconnu"]]) {
    const { reg } = fake();
    /** @type {Function[]} */
    const on = [];
    const next = { state: "installing", addEventListener: (/** @type {string} */ _, /** @type {Function} */ f) => on.push(f), removeEventListener() {} };
    reg.update = async () => { reg.installing = next; };
    let v = "";
    const asked = checkUpdate().then(x => { v = x; });
    await flush(); await flush();
    assert.equal(v, "", "elle n'est pas encore arrivée");
    next.state = end; for (const f of on) f();
    await asked;
    assert.equal(v, said);
  }
});

test("« Recharger » : la version prête prend la main d'abord, puis la page se recharge, une fois", async () => {
  console.error = () => {}; // rien à enregistrer ici : le magasin peut le dire
  const { env, reg } = fake();
  reg.waiting = { postMessage: (/** @type {any} */ m) => env.posted.push(m) };
  assert.equal(await checkUpdate(), "prete");
  const going = applyNow();
  await flush(); await flush();
  assert.deepEqual([env.posted, env.reloads], [[{ type: "skip" }], 0]);
  env.take();
  await going;
  assert.equal(env.reloads, 1);
  console.error = quiet;
});

test("la date de mise en ligne vient du serveur ; sans elle, on n'en invente pas", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ (async () => ({ headers: new Headers({ "last-modified": "Sat, 26 Dec 2026 02:01:31 GMT" }) }));
  assert.equal(await shippedAt(), Date.parse("2026-12-26T02:01:31Z"));
  globalThis.fetch = /** @type {any} */ (async () => ({ headers: new Headers() }));
  assert.equal(await shippedAt(), 0);
  globalThis.fetch = /** @type {any} */ (async () => { throw new TypeError("réseau"); });
  assert.equal(await shippedAt(), 0);
  globalThis.fetch = real;
});
