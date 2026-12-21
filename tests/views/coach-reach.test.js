// Ce que le coach reçoit vraiment (src/views/student/coach-reach.js) : tout dans la démo partagée, rien depuis le
// téléphone d'un élève invité (l'app le dit, sans « Envoyé » ni « Alerte envoyée »), aucune phrase en solo.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { decodeInvite, inviteWorld } from "../../src/views/shared/invite-link.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { coachReceives, coachUnreached, notReceivedLine, awareLine, alertLine, sentLabel, greet, reachText, alertReachText, painReachText } from "../../src/views/student/coach-reach.js";
import { outsideLinks } from "../../src/views/shared/outside-links.js";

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

// P2-8 : l'élève invité prévient son coach lui-même ; le message est déjà écrit, sans genre supposé ni seconde salutation.
test("message à envoyer soi-même : salutation, texte tel quel, jamais deux « Bonjour »", () => {
  assert.equal(greet("Steeve", "Nadia"), "Bonjour Steeve, c'est Nadia.");
  assert.equal(greet("Steeve"), "Bonjour Steeve.");
  assert.equal(reachText("Steeve", "Nadia"), "Bonjour Steeve, c'est Nadia. ");
  assert.equal(reachText("Steeve", "Nadia", "  J'ai décalé ma séance à jeudi.  "), "Bonjour Steeve, c'est Nadia. J'ai décalé ma séance à jeudi.");
  assert.equal(reachText("Steeve", "Nadia", "Salut ! Tu peux m'appeler ?"), "Salut ! Tu peux m'appeler ?");
  assert.equal(reachText("Steeve", "Nadia", "Bonsoir Steeve"), "Bonsoir Steeve");
  // « Yoga » commence par « yo » : pas une salutation.
  assert.equal(reachText("Steeve", "Nadia", "Yoga demain ?"), "Bonjour Steeve, c'est Nadia. Yoga demain ?");
});

test("alerte : ce qui s'est passé et une demande d'appel ; idées noires : rien n'est écrit à la place de l'élève", () => {
  assert.equal(alertReachText("coeur", "Steeve", "Nadia"), "Bonjour Steeve, c'est Nadia. J'ai eu une douleur à la poitrine. Peux-tu m'appeler ?");
  assert.equal(alertReachText("malaise", "Steeve", "Nadia"), "Bonjour Steeve, c'est Nadia. J'ai eu un malaise. Peux-tu m'appeler ?");
  assert.equal(alertReachText("respiration", "Steeve"), "Bonjour Steeve. J'ai eu du mal à respirer. Peux-tu m'appeler ?");
  assert.equal(alertReachText("autre", "Steeve", "Nadia"), "Bonjour Steeve, c'est Nadia. J'ai eu un signe qui m'inquiète. Peux-tu m'appeler ?");
  for (const k of ["idees", "detresse", "", "inconnu"]) {
    assert.equal(alertReachText(k, "Steeve", "Nadia"), "Bonjour Steeve, c'est Nadia. J'ai besoin de te parler. Peux-tu m'appeler ?");
  }
});

test("douleur : zone, note sur 10, séance, arrêt et note de l'élève", () => {
  assert.equal(painReachText("Steeve", "Nadia", { where: "au genou", score: 7, session: "Séance B" }),
    "Bonjour Steeve, c'est Nadia. Pendant ma séance (Séance B), j'ai eu mal au genou : 7/10.");
  assert.equal(painReachText("Steeve", undefined, { where: "aux épaules", score: 5, note: "  Depuis le développé.  ", stopped: true }),
    "Bonjour Steeve. Pendant ma séance, j'ai eu mal aux épaules : 5/10. J'ai arrêté la séance. Depuis le développé.");
});

test("liens SMS et WhatsApp : le texte encodé, aucun numéro (l'élève choisit le contact)", () => {
  const l = outsideLinks("Bonjour Steeve, c'est Nadia. 7/10 & genou ?");
  assert.equal(l.sms, "sms:?&body=Bonjour%20Steeve%2C%20c'est%20Nadia.%207%2F10%20%26%20genou%20%3F");
  assert.equal(l.whatsapp, "https://wa.me/?text=Bonjour%20Steeve%2C%20c'est%20Nadia.%207%2F10%20%26%20genou%20%3F");
  assert.equal(decodeURIComponent(l.sms.slice("sms:?&body=".length)), "Bonjour Steeve, c'est Nadia. 7/10 & genou ?");
});
