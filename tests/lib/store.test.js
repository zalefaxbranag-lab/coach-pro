// @ts-check
// Sûreté des données (store.js + idb.js) sur une IndexedDB en mémoire avec pannes à la demande :
// une lecture en échec n'est jamais « pas de données », un échec d'écriture est signalé et retenté, deux onglets ne
// s'écrasent pas, le journal reste borné.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fakeIndexedDB } from "./fake-idb.js";
/** Garde-fou : un test qui attendrait sans fin échoue en 10 s au lieu de bloquer la suite. */
const T = { timeout: 10000 };

const fake = fakeIndexedDB();
/** @type {any} */ (globalThis).indexedDB = fake.indexedDB;
const quiet = console.error;
/** Onglets ouverts par les tests. @type {typeof import("../../src/lib/store.js")[]} */
const tabs = [];
before(() => { console.error = () => {}; });
// Base réparée et tout écrit : aucun onglet ne garde un nouvel essai programmé (minuteur réel) qui ferait durer le
// processus de test après la fin, même si un test a échoué en pleine panne.
after(async () => {
  reset();
  for (const t of tabs) await t.store.flush();
  console.error = quiet;
});

let n = 0;
/** Nouvel « onglet » : une instance neuve de store.js (même base, comme deux onglets). */
const tab = async () => {
  const t = /** @type {typeof import("../../src/lib/store.js")} */ (await import(`../../src/lib/store.js?onglet=${++n}`));
  tabs.push(t);
  return t;
};
const worlds = () => fake.data.get("worlds") || new Map();
const reset = () => { fake.data.clear(); fake.faults.failGet = {}; fake.faults.quota = false; };
/** @param {'demo'|'solo'} ns @param {string} first @param {number} [createdAt] */
function world(ns, first, createdAt = Date.now()) {
  return /** @type {any} */ ({ v: 1, ns, createdAt, coach: null, clients: [{ id: "c1", firstName: first }], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "c1" } });
}
const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));

test("panne de lecture passagère (connexion perdue) : relue après reconnexion, transparente", T, async () => {
  reset();
  const a = await tab();
  await a.store.init(world("solo", "Camille"));
  const b = await tab();
  fake.faults.failGet = { solo: 1 };
  assert.equal(await b.store.load("solo"), true);
  assert.equal(b.store.get().clients[0].firstName, "Camille");
});

test("lecture en échec persistante : load rejette (jamais « pas d'espace »), rien n'est écrit ; « Réessayer » relit", T, async () => {
  reset();
  const a = await tab();
  await a.store.init(world("solo", "Camille"));
  const before = structuredClone(worlds().get("solo"));
  const b = await tab();
  fake.faults.failGet = { solo: 5 };
  await assert.rejects(b.store.load("solo"), { name: "UnknownError" });
  assert.equal(b.store.has(), false);
  await b.store.flush();
  assert.deepEqual(worlds().get("solo"), before, "base intacte");
  fake.faults.failGet = {};
  assert.equal(await b.store.load("solo"), true);
  assert.equal(b.store.get().clients[0].firstName, "Camille");
});

test("espace absent : load renvoie false (et seulement dans ce cas)", T, async () => {
  reset();
  const a = await tab();
  assert.equal(await a.store.load("solo"), false);
});

test("création du solo : init rejette si l'écriture échoue, sans rien installer ; réussit quand ça remarche", T, async () => {
  reset();
  const a = await tab();
  fake.faults.quota = true;
  await assert.rejects(a.store.init(world("solo", "Camille")), { name: "QuotaExceededError" });
  assert.equal(a.store.has(), false);
  assert.equal(worlds().get("solo"), undefined);
  fake.faults.quota = false;
  await a.store.init(world("solo", "Camille"));
  assert.equal(a.store.get().clients[0].firstName, "Camille");
  assert.equal(worlds().get("solo").clients[0].firstName, "Camille");
  assert.equal(fake.data.get("kv")?.get("rev:solo")?.n, 1, "révision écrite avec le monde");
});

test("écriture refusée : signalée une seule fois par série, gardée en mémoire, écrite dès que ça remarche", T, async () => {
  reset();
  const a = await tab();
  await a.store.init(world("solo", "Camille"));
  /** @type {any[]} */
  const errors = [];
  const off = a.store.onError(e => errors.push(e));
  fake.faults.quota = true;
  a.store.update("Une", w => ({ ...w, mark: 1 }));
  await a.store.flush();
  a.store.update("Deux", w => ({ ...w, mark: 2 }));
  await a.store.flush();
  assert.deepEqual(errors.map(e => [e.kind, e.ns]), [["write", "solo"]], "un seul avertissement");
  assert.equal(a.store.get().mark, 2, "rien de perdu en mémoire");
  assert.equal(worlds().get("solo").mark, undefined);
  fake.faults.quota = false;
  await a.store.flush();
  assert.equal(worlds().get("solo").mark, 2);
  off();
});

test("changer d'espace avec des changements non écrits (stockage plein) : refusé, rien de perdu ; passe dès que ça remarche", T, async () => {
  reset();
  const a = await tab();
  await a.store.init(world("demo", "Julie"));
  await a.store.flush();
  fake.faults.quota = true;
  a.store.update("Séance notée", w => ({ ...w, mark: "séance du jour" }));
  await a.store.flush();
  await assert.rejects(a.store.load("solo"), { name: "UnsavedChanges" });
  assert.equal(a.store.ns, "demo", "l'espace ouvert reste celui d'avant");
  assert.equal(a.store.get().mark, "séance du jour", "le changement est toujours là");
  // Créer l'autre espace (démo → solo, ou l'inverse) : même refus ; le lien d'invitation demande la même chose avant de toucher à quoi que ce soit.
  await assert.rejects(a.store.init(world("solo", "Camille")), { name: "UnsavedChanges" });
  await assert.rejects(a.store.leaveFor("solo"), { name: "UnsavedChanges" });
  assert.equal(worlds().get("solo"), undefined, "rien d'écrit pour le solo");
  // Remplacer exprès le même espace (démo du jour) reste possible.
  await a.store.leaveFor("demo");
  fake.faults.quota = false;
  assert.equal(await a.store.load("solo"), false, "le stockage remarche : on passe (et le solo n'existe pas encore)");
  assert.equal(worlds().get("demo").mark, "séance du jour", "écrit avant de partir");
  assert.equal(await a.store.load("demo"), true);
  assert.equal(a.store.get().mark, "séance du jour");
});

test("deux onglets sur le même espace : l'écriture du premier ne fait pas disparaître celle du second", T, async () => {
  reset();
  const a = await tab(), b = await tab();
  await a.store.init(world("demo", "Julie", 1000));
  await a.store.flush();
  assert.equal(await b.store.load("demo"), true);
  // B : un élève arrive (lien d'invitation ouvert dans un 2e onglet).
  b.store.update("Arrivée", w => ({ ...w, clients: [...w.clients, { id: "sam", firstName: "Sam" }] }));
  await b.store.flush();
  // A : son monde en mémoire ne connaît pas Sam ; il écrit quand même.
  a.store.update("Marque", w => ({ ...w, mark: "A" }));
  await a.store.flush();
  const stored = worlds().get("demo");
  assert.deepEqual(stored.clients.map((/** @type {any} */ c) => c.id), ["c1", "sam"], "l'arrivée est gardée");
  assert.equal(stored.mark, "A", "et le changement de A aussi");
  assert.deepEqual(a.store.get().clients.map(c => c.id), ["c1", "sam"], "A voit l'arrivée");
});

test("monde remplacé dans l'autre onglet (démo régénérée) : on prend le sien, sans le mélanger", T, async () => {
  reset();
  const a = await tab(), b = await tab();
  await a.store.init(world("demo", "Julie", 1000));
  await b.store.load("demo");
  await b.store.init(world("demo", "Inès", 2000));
  a.store.update("Marque", w => ({ ...w, mark: "A" }));
  await a.store.flush();
  assert.equal(worlds().get("demo").createdAt, 2000);
  assert.equal(worlds().get("demo").mark, undefined);
  assert.equal(a.store.get().clients[0].firstName, "Inès");
});

test("annulation d'un changement déjà écrit, puis écriture d'un autre onglet : la perte est signalée (conflict)", T, async () => {
  reset();
  const a = await tab(), b = await tab();
  await a.store.init(world("demo", "Julie", 1000));
  /** @type {string[]} */
  const kinds = [];
  a.store.onError(e => kinds.push(e.kind));
  a.store.update("Marque", w => ({ ...w, mark: "A" }));
  await a.store.flush();
  await b.store.load("demo");
  b.store.update("B", w => ({ ...w, markB: "B" }));
  await b.store.flush();
  assert.equal(a.store.undo(), "Marque");
  await a.store.flush();
  assert.deepEqual(kinds, ["conflict"]);
  assert.equal(worlds().get("demo").markB, "B", "le changement de B reste");
});

test("effacer : sans argument, démo et solo ; rejette si l'effacement échoue", T, async () => {
  reset();
  const a = await tab();
  await a.store.init(world("demo", "Julie"));
  await a.store.flush();
  await a.store.init(world("solo", "Camille"));
  assert.ok(worlds().get("demo") && worlds().get("solo"));
  fake.faults.quota = true;
  await assert.rejects(a.store.wipe(), { name: "QuotaExceededError" });
  fake.faults.quota = false;
  await a.store.wipe();
  assert.equal(worlds().get("demo"), undefined);
  assert.equal(worlds().get("solo"), undefined);
  assert.equal(a.store.has(), false);
});

test("effacer l'espace ouvert : en échec, il reste ouvert et intact (fichiers compris), rien ne prétend l'avoir effacé", T, async () => {
  reset();
  const a = await tab();
  await a.store.init(world("solo", "Camille"));
  a.store.update("Séance", w => ({ ...w, mark: "à garder" }));
  await a.store.flush();
  const photo = await a.putBlob(new Blob(["x"]));
  fake.faults.quota = true;
  await assert.rejects(a.store.wipe("solo"), { name: "QuotaExceededError" });
  assert.equal(a.store.has(), true, "l'espace est toujours ouvert");
  assert.equal(a.store.ns, "solo");
  assert.equal(a.store.get().mark, "à garder");
  assert.equal(worlds().get("solo").mark, "à garder", "rangé, intact");
  assert.ok(await a.getBlob(photo), "ses fichiers aussi");
  // Il reste utilisable : un changement s'écrit dès que le stockage remarche.
  fake.faults.quota = false;
  a.store.update("Après", w => ({ ...w, mark2: 1 }));
  await a.store.flush();
  assert.equal(worlds().get("solo").mark2, 1);
  await a.store.wipe("solo");
  assert.equal(a.store.has(), false);
  assert.equal(worlds().get("solo"), undefined);
});

test("journal d'erreurs borné : une entrée par message et par minute, 200 entrées au plus", T, async () => {
  reset();
  const a = await tab();
  await a.store.load("demo"); // ouvre la base
  for (let i = 0; i < 10; i++) a.logError("direct", new Error("toujours la même"));
  for (let i = 0; i < 260; i++) a.logError("essai", new Error(`erreur ${i}`));
  for (let i = 0; i < 100; i++) await tick(1);
  const log = fake.data.get("log") || new Map();
  assert.ok(log.size <= 225, `${log.size} entrées`);
  assert.equal([...log.values()].filter(e => e.msg === "Error: toujours la même").length <= 1, true);
});

test("aperçu : retour au repère, rien de ce qui s'y est fait ne reste (même écrit, même non annulable)", T, async () => {
  reset();
  const a = await tab();
  await a.store.init(world("demo", "Nadia"));
  a.store.update("Avant", w => ({ ...w, clients: [{ ...w.clients[0], lastName: "Benali" }] }));
  await a.store.flush();
  const m = a.store.mark();
  const kept = a.store.get();
  a.store.update("Arrivée essayée", w => ({ ...w, clients: [{ ...w.clients[0], invite: { joinedAt: 1 } }] }));
  await a.store.flush();
  a.store.update("Changer d'élève", w => ({ ...w, me: { clientId: "x" } }), { undoable: false });
  assert.equal(a.store.rollback(m), true);
  assert.equal(a.store.get(), kept, "le monde du repère, tel quel");
  assert.equal(a.store.lastLabel(), "Avant", "l'historique d'après le repère est retiré");
  await a.store.flush();
  const b = await tab();
  assert.equal(await b.store.load("demo"), true);
  assert.equal(b.store.get().clients[0].invite, undefined, "relu ailleurs : l'arrivée essayée n'a pas été gardée");
  assert.equal(b.store.get().clients[0].lastName, "Benali");
  assert.equal(b.store.get().me.clientId, "c1");
  // Repère d'un autre chargement : refusé, rien ne change.
  const old = { ...m, gen: m.gen - 1 };
  a.store.update("Après", w => ({ ...w, clients: [{ ...w.clients[0], lastName: "B." }] }));
  assert.equal(a.store.rollback(old), false);
  assert.equal(a.store.get().clients[0].lastName, "B.");
});

test("aperçu : après la relecture de la version d'un autre onglet, le retour au repère est refusé (rien n'est écrasé)", T, async () => {
  reset();
  const a = await tab();
  await a.store.init(world("demo", "Nadia"));
  await a.store.flush();
  // Onglet A : le coach ouvre l'aperçu « Ce que reçoit Nadia » (repère).
  const m = a.store.mark();
  // Onglet B : un vrai changement, écrit (paiement noté).
  const b = await tab();
  assert.equal(await b.store.load("demo"), true);
  b.store.update("Paiement noté", w => ({ ...w, clients: [{ ...w.clients[0], paid: "oui" }] }));
  await b.store.flush();
  // Onglet A relit la version de B (retour dans l'onglet), puis ferme l'aperçu.
  assert.equal(await a.store.refresh(), true);
  assert.equal(a.store.get().clients[0].paid, "oui");
  assert.equal(a.store.rollback(m), false, "le repère ne décrit plus ce qui est rangé");
  await a.store.flush();
  assert.equal(a.store.get().clients[0].paid, "oui");
  assert.equal(worlds().get("demo").clients[0].paid, "oui", "le paiement noté dans l'autre onglet est gardé");
});

