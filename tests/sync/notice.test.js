// Notifications : ce qu'elles disent, à qui, et leur chiffrement (src/sync/notice.js, seal-push.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { announce, newsOf, wordsOf } from "../../src/sync/notice.js";
import { sealPush } from "../../src/sync/seal-push.js";
import { b64u, concat, random, unb64u, utf8 } from "../../src/sync/bytes.js";

const EC = { name: "ECDH", namedCurve: "P-256" }, S = crypto.subtle;
/** Le navigateur visé : ses clés, et ce qu'il lit. */
async function browser() {
  const kp = await S.generateKey(EC, true, ["deriveBits"]), pub = new Uint8Array(await S.exportKey("raw", kp.publicKey)), auth = random(16);
  const hk = async (salt, ikm, info, n) => new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await S.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
  return { p: b64u(pub), a: b64u(auth), async read(b) {
    const x = unb64u(b), salt = x.subarray(0, 16), n = x[20], as = x.subarray(21, 21 + n), box = x.subarray(21 + n);
    const shared = new Uint8Array(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", as, EC, false, []) }, kp.privateKey, 256));
    const ikm = await hk(auth, shared, concat(utf8("WebPush: info\0"), pub, as), 32), cek = await hk(salt, ikm, utf8("Content-Encoding: aes128gcm\0"), 16), iv = await hk(salt, ikm, utf8("Content-Encoding: nonce\0"), 12);
    const y = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv }, await S.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), box));
    assert.equal(y[y.length - 1], 2, "dernier bloc");
    return new TextDecoder().decode(y.subarray(0, y.length - 1));
  } };
}

test("le chiffrement est celui de la norme : l'exemple du RFC 8291, octet pour octet", async () => {
  const pub = unb64u("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"), x = b64u(pub.subarray(1, 33)), y = b64u(pub.subarray(33));
  const jwk = { kty: "EC", crv: "P-256", x, y };
  const pair = { publicKey: await S.importKey("jwk", jwk, EC, true, []), privateKey: await S.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, EC, true, ["deriveBits"]) };
  const got = await sealPush("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "BTBZMqHH6r4Tts7J_aSIgg", "When I grow up, I want to be a watermelon", { pair, salt: unb64u("DGv6ra1nlYgDCS1FRnbzlw") });
  assert.equal(got, "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

const NOW = Date.UTC(2026, 11, 24, 18, 0), cid = "cli_1";
const w = { coach: { firstName: "Léa" }, clients: [{ id: cid, firstName: "Nadia", lastName: "" }], messages: [] };
const msg = (id, o) => ({ id: `msg:${id}`, fresh: true, val: { id, clientId: cid, at: NOW - 1000, kind: "texte", ...o } });
const lines = (role, rows, world = w) => newsOf({ role, w: world, cid, rows, now: NOW }).map(n => [n.kind, n.line]);

test("de l'élève au coach : message, séance, bilan, arrivée, arrêt ; le reste ne dérange personne", () => {
  assert.deepEqual(lines("eleve", [
    msg("m1", { from: "eleve", text: "Je peux décaler  à demain ?" }),
    msg("m2", { from: "eleve", kind: "vocal", sec: 65 }),
    msg("m3", { from: "app", kind: "evenement", text: "Séance arrêtée en route : Full body A, 2 séries notées. Raison : douleur.", ref: { type: "seance", id: "s", label: "Full body A" } }),
    msg("m4", { from: "app", kind: "evenement", text: "Nadia a déplacé la séance A du lundi au mardi." }),
    msg("m5", { from: "eleve", kind: "reaction", text: "👍" }),
    { id: "checkin:k", fresh: false, base: { status: "a_valider" }, val: { status: "a_valider", answers: { energy: 3 } } },
    { id: "checkin:k2", fresh: false, base: { status: "a_valider", answers: { energy: 3 } }, val: { status: "a_valider", answers: { energy: 4 } } },
    { id: "client", fresh: false, base: { id: cid, invite: { code: "x" } }, val: { id: cid, invite: { code: "x", joinedAt: NOW } } },
    { id: "day:2026-12-24", fresh: true, val: { weight: 60 } },
  ]), [["msg", "Je peux décaler à demain ?"], ["msg", "Note vocale (1:05)"], ["bilan", "Bilan de la semaine envoyé."], ["bilan", "Vient d'arriver dans ton suivi."], ["seance", "Séance arrêtée en route : Full body A, 2 séries notées."]]);
  assert.deepEqual(lines("eleve", [{ id: "client", fresh: false, base: { id: cid, status: "actif", invite: { joinedAt: 1 } }, val: { id: cid, status: "termine", invite: { joinedAt: 1 } } }]), [["bilan", "A arrêté son suivi."]]);
});

test("la santé ne s'affiche jamais sur un écran verrouillé", () => {
  const al = { type: "alerte", id: "al1", label: "Malaise" }, pain = { type: "alerte", id: "pain_2026-12-24_genou", label: "Douleur genou" };
  const first = msg("a1", { from: "app", kind: "evenement", text: "Nadia a signalé un malaise pendant sa séance.", ref: al });
  assert.deepEqual(lines("eleve", [first, msg("a2", { from: "app", kind: "evenement", text: "Douleur genou 7/10", ref: pain })]).map(x => x[1]), ["A besoin de toi. Ouvre son suivi dès que tu peux.", "Signale une douleur. Ouvre son suivi."]);
  // La suite d'une alerte déjà connue n'affole pas.
  const later = { ...w, messages: [{ ...first.val, at: NOW - 9000 }] };
  assert.deepEqual(lines("eleve", [msg("a3", { from: "app", kind: "evenement", text: "Nadia va mieux depuis son malaise.", ref: al })], later), [["alerte", "Donne de ses nouvelles. Ouvre son suivi."]]);
  assert.deepEqual(lines("coach", [msg("c1", { from: "app", kind: "evenement", text: "Feu vert médical de Nadia noté par Léa." }), msg("c2", { from: "app", kind: "evenement", text: "Léa a déplacé la séance A du lundi au mardi." })]).map(x => x[1]), ["Du nouveau dans ton suivi.", "Léa a déplacé la séance A du lundi au mardi."]);
});

test("rien de vieux, sauf un message ; rien de déjà parti", () => {
  const old = { at: NOW - 5 * 86400000 };
  assert.deepEqual(lines("coach", [msg("v1", { ...old, from: "coach", text: "Bravo" }), msg("v2", { ...old, from: "app", kind: "evenement", text: "Programme prêt." }), { ...msg("v3", { from: "coach", text: "Déjà vu" }), fresh: false }]), [["msg", "Bravo"]]);
});

test("chaque appareil ne reçoit que ce qu'il a choisi, chiffré pour lui", async () => {
  const phone = await browser(), desk = await browser(), hers = await browser();
  const rows = [msg("m1", { from: "eleve", text: "C'est fait !" }), msg("m2", { from: "app", kind: "evenement", text: "Séance faite : Full body A.", ref: { type: "seance", id: "s", label: "" } })];
  const devices = [["x-push:d1", { r: "coach", p: phone.p, a: phone.a, at: 2 }], ["x-push:d2", { r: "coach", p: desk.p, a: desk.a, at: 1, off: ["msg"] }], ["x-push:d3", { r: "eleve", p: hers.p, a: hers.a, at: 3 }], ["x-push:d4", { r: "coach", p: "abîmé", a: "?", at: 4 }]];
  const n = await announce({ role: "eleve", w, cid, rows, devices, now: NOW });
  assert.deepEqual([n.id, n.urg, n.to.map(x => x.d)], ["msg:m1", "high", ["d1", "d2"]]);
  assert.deepEqual(JSON.parse(await phone.read(n.to[0].b)), { t: "Nadia", b: "C'est fait !\nSéance faite : Full body A.", u: "/pro/eleve/cli_1?tab=fil", g: "msg:m1", k: "msg" });
  assert.deepEqual(JSON.parse(await desk.read(n.to[1].b)), { t: "Nadia", b: "Séance faite : Full body A.", u: "/pro/eleve/cli_1", g: "msg:m2", k: "seance" });
  assert.equal(await announce({ role: "eleve", w, cid, rows, devices: [devices[2]], now: NOW }), null, "jamais soi-même");
  assert.equal(await announce({ role: "eleve", w, cid, rows: [], devices, now: NOW }), null);
});

test("beaucoup d'un coup : trois lignes, et le compte du reste", () => {
  const news = [1, 2, 3, 4, 5].map(i => ({ id: `msg:${i}`, kind: "msg", line: `Message ${i}`, to: "/suivi/fil" }));
  assert.equal(wordsOf("Léa", news).b, "Message 1\nMessage 2\nMessage 3\nEt 2 autres.");
  assert.equal(wordsOf("Léa", news.slice(0, 4)).b.split("\n")[3], "Et 1 autre.");
  assert.equal(wordsOf("Léa", news, ["msg"]), null);
});
