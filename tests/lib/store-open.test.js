// @ts-check
// Ouverture de la base : stockage refusé (navigation privée) → l'espace tourne en mémoire, signalé une fois ;
// base qui ne répond jamais → échec après OPEN_MS, et « Réessayer » fait une vraie nouvelle demande (le journal
// d'erreurs n'en relance pas une de lui-même).
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import { fakeIndexedDB } from "./fake-idb.js";
/** Garde-fou : un test qui attendrait sans fin échoue en 10 s au lieu de bloquer la suite. */
const T = { timeout: 10000 };

const fake = fakeIndexedDB();
/** @type {any} */ (globalThis).indexedDB = fake.indexedDB;
const quiet = console.error;
before(() => { console.error = () => {}; });
after(() => { console.error = quiet; });
let n = 0;
const tab = async () => /** @type {typeof import("../../src/lib/store.js")} */ (await import(`../../src/lib/store.js?ouverture=${++n}`));
const settle = () => new Promise(r => setImmediate(r));
/** @param {'demo'|'solo'} ns */
const world = ns => /** @type {any} */ ({ v: 1, ns, createdAt: 1, coach: null, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });

test("stockage refusé : load renvoie false, la démo tourne en mémoire, un seul avertissement ; le solo refuse de se créer", T, async () => {
  fake.faults.refuse = true;
  const { store } = await tab();
  /** @type {string[]} */
  const kinds = [];
  store.onError(e => kinds.push(e.kind));
  assert.equal(await store.load("demo"), false);
  assert.equal(store.memoryOnly, true);
  await store.init(world("demo"));
  assert.ok(store.update("Change", w => ({ ...w, mark: 1 })));
  await store.flush();
  assert.equal(store.get().mark, 1);
  assert.deepEqual(kinds, ["unavailable"]);
  const { isUnavailable } = await import("../../src/lib/idb.js");
  const s2 = (await tab()).store;
  await assert.rejects(s2.init(world("solo")), e => isUnavailable(e), "jamais un solo « créé » qui disparaîtra");
  fake.faults.refuse = false;
});

test("base qui ne répond jamais : échec après le délai, « Réessayer » rouvre vraiment", T, async () => {
  const { OPEN_MS } = await import("../../src/lib/idb.js");
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  try {
    fake.faults.hang = true;
    const opens0 = fake.faults.opens;
    const { store } = await tab();
    const p = store.load("demo");
    for (let i = 0; i < 20; i++) await settle();
    mock.timers.tick(OPEN_MS + 10);
    await assert.rejects(p, { name: "TimeoutError" });
    for (let i = 0; i < 20; i++) await settle();
    assert.equal(fake.faults.opens - opens0, 1, "le journal d'erreurs n'a pas relancé d'ouverture");
    fake.faults.hang = false;
    const again = store.load("demo");
    for (let i = 0; i < 40; i++) await settle();
    assert.equal(await again, false, "base ouverte, espace encore vide");
    assert.equal(fake.faults.opens - opens0, 2);
  } finally {
    mock.timers.reset();
  }
});
