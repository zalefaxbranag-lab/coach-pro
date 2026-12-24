import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../../src/sync/crypt.js";
import { b64u, random, unb64u, uuid } from "../../src/sync/bytes.js";

test("base64url et identifiants", () => {
  for (const n of [0, 1, 2, 3, 31, 32, 70000]) { const b = random(Math.min(n, 65536)); assert.deepEqual(unb64u(b64u(b)), b); }
  assert.throws(() => unb64u("a+b"));
  assert.match(uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("un enregistrement se relit, et rien d'autre ne l'ouvre", async () => {
  const raw = random(32), K = await C.spaceKeys(raw), K2 = await C.spaceKeys(random(32)), id = "day:2026-12-24";
  const o = await C.opaque(K, id);
  assert.match(o, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(await C.opaque(await C.spaceKeys(raw), id), o, "même clé, même nom sur tous les appareils");
  assert.notEqual(await C.opaque(K2, id), o);
  for (const data of [{ a: 1 }, null, { t: "é".repeat(3000), l: Array.from({ length: 200 }, (_, i) => ({ i })) }]) {
    const box = await C.sealRecord(K, "s1", o, id, data);
    assert.deepEqual(await C.openRecord(K, "s1", o, box), { id, data });
    await assert.rejects(C.openRecord(K2, "s1", o, box));
    await assert.rejects(C.openRecord(K, "s2", o, box), "déplacé dans un autre espace");
    await assert.rejects(C.openRecord(K, "s1", await C.opaque(K, "autre"), box), "rangé sous un autre nom");
    const bent = unb64u(box); bent[bent.length - 3] ^= 1;
    await assert.rejects(C.openRecord(K, "s1", o, b64u(bent)));
  }
});

test("un gros enregistrement voyage compressé", async () => {
  const K = await C.spaceKeys(random(32)), data = { sets: Array.from({ length: 60 }, (_, i) => ({ itemId: "squat", set: i, reps: 10, kg: 60 })) };
  const box = await C.sealRecord(K, "s", "o", "day:x", data);
  assert.ok(box.length < JSON.stringify(data).length / 3, `${box.length}`);
});

test("fichier : octets et type", async () => {
  const K = await C.spaceKeys(random(32)), bytes = random(5000), box = await C.sealFile(K, "s", "o", bytes, "audio/mp4");
  const y = await C.openFile(K, "s", "o", box);
  assert.equal(y.type, "audio/mp4");
  assert.deepEqual(new Uint8Array(y.bytes), bytes);
});

test("lien : 22 signes, une porte et une boîte ; un autre secret n'ouvre rien", async () => {
  const s = C.linkSecret();
  assert.match(s, C.SECRET_RE);
  const a = await C.secretKeys(s, "lien"), b = await C.secretKeys(s, "lien"), p = await C.secretKeys(s, "passage"), z = await C.secretKeys(C.linkSecret(), "lien");
  assert.equal(a.door, b.door);
  assert.notEqual(a.door, p.door);
  const box = await C.sealBox(a.key, "lien", { k: "v" });
  assert.deepEqual(await C.openBox(b.key, "lien", box), { k: "v" });
  await assert.rejects(C.openBox(z.key, "lien", box));
  await assert.rejects(C.openBox(a.key, "passage", box));
  await assert.rejects(C.secretKeys("court", "lien"));
});

test("e-mail : toujours la même empreinte, jamais l'adresse", async () => {
  assert.equal(await C.loginOf(" Coach@Exemple.FR "), await C.loginOf("coach@exemple.fr"));
  assert.match(await C.loginOf("a@b.fr"), /^[0-9a-f]{64}$/);
  for (const ok of ["a@b.fr", "prenom.nom+sport@mail.exemple.com"]) assert.ok(C.okMail(ok), ok);
  for (const no of ["", "a", "a@b", "a@b.", "@b.fr", "a b@c.fr".replace(" ", "@"), "a@.fr"]) assert.ok(!C.okMail(no), no);
});

test("mot de passe : même réglage, mêmes clés ; un signe de différence, rien ne s'ouvre", async () => {
  const kdf = { ...C.newKdf(), iter: 100000 }, a = await C.passwordKeys("Motdepasse 1", kdf), b = await C.passwordKeys("Motdepasse 1", kdf), z = await C.passwordKeys("motdepasse 1", kdf);
  assert.equal(a.auth, b.auth);
  assert.notEqual(a.auth, z.auth);
  const w = await C.sealBox(a.key, "mdp", "clé");
  assert.equal(await C.openBox(b.key, "mdp", w), "clé");
  await assert.rejects(C.openBox(z.key, "mdp", w));
  await assert.rejects(C.passwordKeys("x", { v: 1, iter: 10, salt: "aaaa" }), "un serveur ne peut pas demander un réglage faible");
});

test("code de secours : lisible, tolérant à la recopie", async () => {
  const c = C.newRecoveryCode();
  assert.match(c, /^(?:[0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/);
  const clean = C.cleanCode(c);
  assert.equal(clean.length, 25);
  assert.equal(C.cleanCode(` ${c.toLowerCase().replace(/-/g, " ")} `), clean);
  assert.equal(C.cleanCode(c.replace(/0/g, "O").replace(/1/g, "l")), clean);
  assert.equal(C.cleanCode("ABC"), "");
  assert.equal((await C.recoveryKeys(clean)).rec, (await C.recoveryKeys(clean)).rec);
});
