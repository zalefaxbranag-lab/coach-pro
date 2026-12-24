import { test } from "node:test";
import assert from "node:assert/strict";
import { eq, extra, merge3, overlay, patch } from "../../src/sync/merge.js";

test("eq : un champ absent et un champ undefined se valent", () => {
  assert.ok(eq({ a: 1, b: undefined }, { a: 1 }));
  assert.ok(eq({ a: 1 }, { a: 1, b: undefined }));
  assert.ok(!eq({ a: 1 }, { a: 1, b: null }));
  assert.ok(eq([1, { a: [2] }], [1, { a: [2] }]));
  assert.ok(!eq([1, 2], [2, 1]));
  assert.ok(!eq({}, []));
});

test("merge3 : chacun a changé un champ différent, les deux restent", () => {
  assert.deepEqual(merge3({ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 1, b: 3 }), { a: 2, b: 3 });
  assert.deepEqual(merge3({ a: { x: 1, y: 1 } }, { a: { x: 2, y: 1 } }, { a: { x: 1, y: 2 } }), { a: { x: 2, y: 2 } });
  assert.deepEqual(merge3({ a: 1, b: 1 }, { b: 1 }, { a: 1, b: 2 }), { b: 2 }, "effacé ici, pas touché là-bas : reste effacé");
  assert.deepEqual(merge3({ a: 1 }, { a: 1, c: 1 }, { a: 1, d: 1 }), { a: 1, d: 1, c: 1 });
});

test("merge3 : le même champ des deux côtés, le mien ; effacé d'un côté et changé de l'autre, il reste", () => {
  assert.equal(merge3({ t: "a" }, { t: "b" }, { t: "c" }).t, "b");
  assert.deepEqual(merge3({ t: "a" }, {}, { t: "c" }), { t: "c" });
  assert.deepEqual(merge3({ t: "a" }, { t: "c" }, {}), { t: "c" });
});

test("merge3 : lu, faite, validé ne reculent jamais", () => {
  assert.equal(merge3({ seenAt: null }, { seenAt: 50 }, { seenAt: 30 }).seenAt, 30);
  assert.equal(merge3({ status: "en_cours", n: 0 }, { status: "abandonnee", n: 1 }, { status: "faite", n: 0 }).status, "faite");
  assert.equal(merge3({ status: "en_cours" }, { status: "faite" }, { status: "abandonnee" }).status, "faite");
  assert.equal(merge3({ status: "a_valider" }, { status: "archive" }, { status: "valide" }).status, "valide");
  assert.equal(merge3({ status: "proposee" }, { status: "approuvee" }, { status: "proposee" }).status, "approuvee");
});

test("merge3 : séries notées sur deux appareils, aucune perdue", () => {
  const s = (itemId, set, kg) => ({ itemId, set, kg });
  const base = { sessions: [{ id: "l1", status: "en_cours", sets: [s("a", 1, 60)] }] };
  const mine = { sessions: [{ id: "l1", status: "en_cours", sets: [s("a", 1, 60), s("a", 2, 62)] }] };
  const theirs = { sessions: [{ id: "l1", status: "en_cours", sets: [s("a", 1, 60), s("b", 1, 20)] }], weight: { kg: 70 } };
  const out = merge3(base, mine, theirs);
  assert.deepEqual(out.sessions[0].sets.map(x => `${x.itemId}${x.set}`).sort(), ["a1", "a2", "b1"]);
  assert.equal(out.weight.kg, 70);
});

test("merge3 : liste nommée, retiré ici et pas touché là-bas : reste retiré ; touché là-bas : reste", () => {
  const x = (id, v) => ({ id, v });
  assert.deepEqual(merge3([x("a", 1), x("b", 1)], [x("b", 1)], [x("a", 1), x("b", 2)]), [x("b", 2)]);
  assert.deepEqual(merge3([x("a", 1), x("b", 1)], [x("b", 1)], [x("a", 5), x("b", 1)]), [x("a", 5), x("b", 1)]);
  assert.deepEqual(merge3([], [x("a", 1)], [x("b", 1)]).map(y => y.id).sort(), ["a", "b"]);
});

test("merge3 : étiquettes (listes de mots), ajouts et retraits des deux côtés", () => {
  assert.deepEqual(merge3(["a", "b"], ["b", "c"], ["a", "b", "d"]), ["b", "d", "c"]);
});

test("merge3 : deux téléphones qui fusionnent à tour de rôle finissent pareil", () => {
  const base = { a: 1, l: [{ id: "x", n: 1 }] }, A = { a: 2, l: [{ id: "x", n: 2 }, { id: "y", n: 1 }] }, B = { a: 3, l: [{ id: "x", n: 1 }, { id: "z", n: 1 }], q: 1 };
  // A est au serveur ; B le reçoit, fusionne, renvoie ; A reçoit le résultat.
  const atB = merge3(base, B, A), atA = merge3(A, A, atB);
  assert.deepEqual(atA, atB);
  assert.deepEqual(atB.l.map(x => x.id).sort(), ["x", "y", "z"]);
});

test("patch : ce qui n'est pas partagé ne bouge pas", () => {
  const full = { date: "d", weight: { kg: 70 }, meals: [{ id: "m1", t: "a" }], sessions: [] };
  const shared = { date: "d", sessions: [] };
  const next = patch(full, shared, { date: "d", sessions: [{ id: "l1" }] });
  assert.deepEqual(next, { date: "d", weight: { kg: 70 }, meals: [{ id: "m1", t: "a" }], sessions: [{ id: "l1" }] });
  assert.equal(patch(full, shared, { ...shared }), full, "rien de neuf : le même objet");
  assert.deepEqual(patch({ a: 1, p: 9 }, { a: 1 }, {}), { p: 9 });
});

test("patch : une liste filtrée garde ses éléments privés à leur place", () => {
  const m = (id, t = 0) => ({ id, t });
  const out = patch([m("a"), m("secret"), m("b")], [m("a"), m("b")], [m("a"), m("b", 1), m("c")]);
  assert.deepEqual(out.map(x => x.id), ["a", "secret", "b", "c"]);
  assert.equal(out[2].t, 1);
});

test("extra et overlay : le partagé et le privé refont l'entier", () => {
  const full = { a: 1, k: { x: 1, y: 2 }, l: [1, 2], z: "secret" }, shared = { a: 1, k: { x: 1 }, l: [1] };
  const priv = extra(full, shared);
  assert.deepEqual(priv, { k: { y: 2 }, l: [1, 2], z: "secret" });
  assert.deepEqual(overlay(shared, priv), full);
  assert.equal(extra(full, full), undefined);
});
