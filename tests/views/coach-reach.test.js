// Ce que le coach reçoit vraiment (src/views/student/coach-reach.js) : tout dans la démo partagée, rien depuis le
// téléphone d'un élève invité (l'app le dit, sans « Envoyé » ni « Alerte envoyée »), aucune phrase en solo.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { decodeInvite, inviteWorld } from "../../src/views/shared/invite-link.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { coachReceives, coachUnreached, notReceivedLine, awareLine, alertLine, sentLabel } from "../../src/views/student/coach-reach.js";

const NOW = tsAt("2026-12-20", 10, 0, "Europe/Paris");

test("démo partagée : le coach reçoit, les phrases le disent", () => {
  const demo = simulate({ seed: DEMO_SEED, now: NOW });
  assert.equal(coachReceives(demo), true);
  assert.equal(coachUnreached(demo), false);
  assert.equal(notReceivedLine(demo, "Léa"), "");
  assert.equal(awareLine(demo, "Léa"), "Léa est au courant.");
  assert.equal(alertLine(demo, "Léa"), "Alerte envoyée à Léa.");
  assert.equal(sentLabel(demo), "Envoyé");
});

test("téléphone d'un élève invité : rien ne part, l'app dit de prévenir le coach", () => {
  const inv = decodeInvite({ v: "2", c: "Steeve", p: "Nadia" });
  const w = inv ? inviteWorld(inv, NOW) : null;
  assert.ok(w);
  if (!w) return;
  assert.equal(coachReceives(w), false);
  assert.equal(coachUnreached(w), true);
  assert.match(notReceivedLine(w, "Steeve"), /^Démo\u00a0: Steeve ne reçoit pas ce que tu notes sur ce téléphone\. Préviens Steeve toi-même/);
  assert.equal(awareLine(w, "Steeve"), notReceivedLine(w, "Steeve"));
  assert.doesNotMatch(alertLine(w, "Steeve"), /envoyée/);
  assert.match(alertLine(w, "Steeve"), /Préviens Steeve toi-même/);
  assert.equal(sentLabel(w), "Gardé sur ce téléphone");
});

test("solo : pas de coach, aucune phrase sur un coach", () => {
  const demo = simulate({ seed: DEMO_SEED, now: NOW });
  const solo = E.soloWorldFrom(demo, demo.me.clientId, NOW);
  assert.equal(coachUnreached(solo), false);
  assert.equal(notReceivedLine(solo, "Léa"), "");
  assert.equal(awareLine(solo, "Léa"), "");
  assert.equal(alertLine(solo, "Léa"), "");
  assert.equal(sentLabel(solo), "Envoyé");
});
