// @ts-check
// Espaces rangés sur l'appareil (src/views/shared/spaces.js) : une panne du stockage n'est jamais lue comme « aucun
// espace » (l'accueil et l'arrêt du suivi proposeraient alors de créer une démo ou un espace solo par-dessus l'existant) ;
// un navigateur qui n'enregistre rien (navigation privée) n'a, lui, rien à cacher.
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import { fakeIndexedDB } from "../lib/fake-idb.js";
import { storedSpaces, hasDemo, soloSpace } from "../../src/views/shared/spaces.js";
import { OPEN_MS } from "../../src/lib/idb.js";

/** Garde-fou : un test qui attendrait sans fin échoue en 10 s au lieu de bloquer la suite. */
const T = { timeout: 10000 };
const fake = fakeIndexedDB();
const settle = () => new Promise(r => setImmediate(r));
const quiet = console.error;
before(() => { console.error = () => {}; });
after(() => { console.error = quiet; });

// Les tests se suivent : src/lib/idb.js garde sa connexion une fois la base ouverte (à la fin du troisième).

test("navigateur qui n'enregistre rien (navigation privée) : aucun espace, sans erreur", T, async () => {
  /** @type {any} */ (globalThis).indexedDB = fake.indexedDB;
  fake.faults.refuse = true;
  try {
    assert.deepEqual(await storedSpaces(), []);
    assert.equal(await hasDemo(), false);
    assert.equal(await soloSpace(), null);
  } finally {
    fake.faults.refuse = false;
  }
});

test("base en panne à l'ouverture : la lecture rejette, ce n'est pas une absence", T, async () => {
  /** @type {any} */ (globalThis).indexedDB = {
    open() {
      /** @type {any} */
      const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      setImmediate(() => { req.error = new DOMException("Internal error opening backing store", "UnknownError"); req.onerror?.({ target: req }); });
      return req;
    },
  };
  await assert.rejects(storedSpaces(), { name: "UnknownError" });
  await assert.rejects(hasDemo(), { name: "UnknownError" });
  await assert.rejects(soloSpace(), { name: "UnknownError" });
});

test("base qui ne répond pas : la lecture rejette après le délai, jamais « rien d'enregistré » ; « Réessayer » relit", T, async () => {
  /** @type {any} */ (globalThis).indexedDB = fake.indexedDB;
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  try {
    fake.faults.hang = true;
    const p = soloSpace();
    for (let i = 0; i < 20; i++) await settle();
    mock.timers.tick(OPEN_MS + 10);
    await assert.rejects(p, { name: "TimeoutError" });
    fake.faults.hang = false;
    const again = storedSpaces();
    for (let i = 0; i < 40; i++) await settle();
    assert.deepEqual(await again, [], "base ouverte cette fois, encore vide");
  } finally {
    fake.faults.hang = false;
    mock.timers.reset();
  }
});

test("base qui répond : absent puis présent, démo et solo chacun le sien", T, async () => {
  /** @type {any} */ (globalThis).indexedDB = fake.indexedDB;
  assert.deepEqual(await storedSpaces(), []);
  assert.equal(await hasDemo(), false);
  assert.equal(await soloSpace(), null);
  const worlds = /** @type {Map<any, any>} */ (fake.data.get("worlds"));
  worlds.set("solo", { v: 1, ns: "solo" });
  assert.equal(await soloSpace(), null, "un espace solo sans personne dedans n'est pas un espace à garder");
  worlds.set("solo", { v: 1, ns: "solo", clients: [{ id: "moi", firstName: "Nora" }], me: { role: "eleve", clientId: "moi" } });
  assert.deepEqual(await soloSpace(), { trial: false, sessions: 0 });
  assert.equal(await hasDemo(), false);
  worlds.set("demo", { v: 1, ns: "demo" });
  assert.deepEqual(await storedSpaces(), ["demo", "solo"]);
  assert.equal(await hasDemo(), true);
});
