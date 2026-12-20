// @ts-check
// Codes d'invitation : format, déterminisme, et parcours addClient → acceptInvite.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate, demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

const CODE = /^[A-Z2-9]{6}$/;
const NOW = tsAt("2026-12-20", 10, 30, "Europe/Paris");

/** Monde minimal avec un coach. @returns {import("../../src/lib/types.js").World} */
function blank() {
  return { v: 1, ns: "demo", createdAt: NOW, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
}

test("inviteCode : 10 000 graines, toujours 6 caractères valides, déterministe", () => {
  const seen = new Set();
  for (let i = 0; i < 10000; i++) {
    const seed = i % 3 ? `cli-${i}:${NOW + i * 7919}` : `demo:${i}`;
    const code = E.inviteCode(seed);
    assert.match(code, CODE, `graine ${seed} → ${code}`);
    assert.equal(E.inviteCode(seed), code, "même graine, même code");
    seen.add(code);
  }
  assert.ok(seen.size > 9990, `codes presque tous distincts (${seen.size})`);
  for (const odd of ["", " ", "é", "😀", "x".repeat(500)]) assert.match(E.inviteCode(odd), CODE);
});

test("addClient → acceptInvite({code}) pose joinedAt et ouvre l'espace élève", () => {
  for (let k = 0; k < 300; k++) {
    const now = NOW + k * 61_337;
    const w = E.addClient(blank(), { firstName: k % 2 ? "Lucas" : "Zoé", level: "complet" }, now);
    const c = w.clients[w.clients.length - 1];
    assert.ok(c && c.invite, "élève créé avec une invitation");
    assert.match(c.invite.code, CODE);
    assert.equal(c.invite.joinedAt, undefined);
    const spaced = `${c.invite.code.slice(0, 3).toLowerCase()} ${c.invite.code.slice(3)}`;
    const j = E.acceptInvite(w, { code: k % 3 ? c.invite.code : spaced }, now + 30_000);
    assert.notEqual(j, w);
    const joined = j.clients.find(x => x.id === c.id);
    assert.equal(joined && joined.invite.joinedAt, now + 30_000, "joinedAt posé");
    assert.equal(j.me.clientId, c.id);
    // Code inconnu ou mal formé : monde inchangé (même référence).
    assert.equal(E.acceptInvite(w, { code: "ZZZZZ" }, now), w);
    assert.equal(E.acceptInvite(w, { code: 42 }, now), w);
  }
});

test("addClient : deux élèves créés au même instant n'ont jamais le même code", () => {
  let w = blank();
  for (let i = 0; i < 40; i++) w = E.addClient(w, { firstName: "Camille" }, NOW);
  const codes = w.clients.map(c => c.invite.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) assert.match(code, CODE);
});

test("monde de démo : les 18 codes sont valides et distincts", () => {
  const w = simulate({ seed: 20261220, now: NOW });
  const codes = w.clients.map(c => c.invite && c.invite.code);
  assert.equal(codes.length, 18);
  for (const code of codes) assert.match(String(code), CODE);
  assert.equal(new Set(codes).size, 18);
});
