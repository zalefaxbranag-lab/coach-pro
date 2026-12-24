// Ce que le coach reçoit vraiment (src/views/student/coach-reach.js) : tout dans la démo partagée, rien depuis le
// téléphone d'un élève invité (l'app le dit, sans « Envoyé » ni « Alerte envoyée »), aucune phrase en solo.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { decodeInvite, inviteWorld } from "../../src/views/shared/invite-link.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { setDoors, setState } from "../../src/sync/state.js";
import { coachReceives, coachUnreached, coachLater, coachAway, notReceivedLine, awareLine, alertLine, sentLabel, greet, reachText, alertReachText, painReachText, painDayText, sessionReachText, bilanReachText } from "../../src/views/student/coach-reach.js";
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

// Un vrai suivi : deux téléphones reliés. Tout part tout seul, sauf sans réseau, et l'app le dit.
test("vrai suivi : « Envoyé » quand c'est parti, et la vérité sans réseau, avec de quoi appeler", () => {
  const demo = simulate({ seed: DEMO_SEED, now: NOW });
  const w = { ...demo, ns: /** @type {const} */ ("suivi"), coach: { ...demo.coach, phone: "+33612345678" } };
  const waiting = new Set(["msg:m2"]), SEND = { phase: /** @type {const} */ ("live"), pending: 0, at: NOW, ready: true, heard: true, links: 1 };
  setDoors({ link: () => null, relink: async () => ({}), unsent: (_, id) => waiting.has(id), pass: async () => "", mail: () => "", codeless: async () => false });
  try {
    setState(SEND);
    assert.equal(coachReceives(w), true);
    assert.equal(coachUnreached(w), false);
    assert.equal(coachLater(w), false);
    assert.equal(coachAway(w), false);
    assert.equal(awareLine(w, "Léa"), "C'est envoyé à Léa. Ça presse\u00a0? Appelle.");
    assert.equal(awareLine({ ...w, coach: { ...w.coach, phone: undefined } }, "Léa"), "C'est envoyé à Léa.", "pas de numéro : on ne dit pas d'appeler");
    assert.equal(alertLine(w, "Léa"), "Alerte envoyée à Léa.");
    assert.equal(sentLabel(w, "m1"), "Envoyé");
    assert.equal(sentLabel(w, "m2"), "Envoi…");
    setState({ ...SEND, phase: "off", pending: 1 });
    assert.equal(coachUnreached(w), false, "ce n'est pas la démo : ça partira");
    assert.equal(coachAway(w), true);
    assert.match(awareLine(w, "Léa"), /^Pas de réseau\u00a0: ça partira tout seul/);
    assert.match(alertLine(w, "Léa"), /^Pas de réseau.*Préviens Léa toi-même\.$/);
    assert.equal(sentLabel(w, "m2"), "En attente du réseau");
    assert.equal(sentLabel(w, "m1"), "Envoyé");
    assert.equal(awareLine(demo, "Léa"), "Léa est au courant.", "la démo ne dépend pas du réseau");
  } finally { setDoors(null); }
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
  // Bouton rouge pas encore précisé : un signe, jamais la phrase des idées noires.
  assert.equal(alertReachText("signe", "Steeve", "Nadia"), alertReachText("autre", "Steeve", "Nadia"));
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

test("douleur du jour, ou d'un jour passé : une ou plusieurs zones, la note de l'élève, et ce qui en est fait", () => {
  assert.equal(painDayText("Steeve", "Nadia", { pains: [{ where: "au genou", score: 9, note: "ça a craqué" }], end: "J'ai arrêté ma séance." }),
    "Bonjour Steeve, c'est Nadia. J'ai mal au genou : 9/10. Ça a craqué. J'ai arrêté ma séance.");
  assert.equal(painDayText("Steeve", "Nadia", { pains: [{ where: "au genou", score: 9 }, { where: "à la nuque", score: 8 }], when: "hier" }),
    "Bonjour Steeve, c'est Nadia. Hier, j'ai eu mal au genou (9/10) et à la nuque (8/10).");
  assert.equal(painDayText("Steeve", undefined, { pains: [{ where: "à l'épaule", score: 6, note: " Depuis lundi ! " }] }), "Bonjour Steeve. J'ai mal à l'épaule : 6/10. Depuis lundi !");
});

test("résumé d'une séance : finie ou arrêtée en route, jamais un trou ni « undefined »", () => {
  assert.equal(sessionReachText("Steeve", "Nadia", { name: "Séance A", finished: true, facts: ["42 min", "14 séries + échauffement"], effort: "dur", records: "Un record : squat barre 40 kg × 8.", note: "Bien aimé" }),
    "Bonjour Steeve, c'est Nadia. J'ai fait ma séance (Séance A) : 42 min, 14 séries + échauffement. Effort ressenti : dur. Un record : squat barre 40 kg × 8. Bien aimé.");
  assert.equal(sessionReachText("Steeve", "Nadia", { name: "Séance A", finished: false, facts: ["", "3 séries"], why: "trop dur" }),
    "Bonjour Steeve, c'est Nadia. J'ai arrêté ma séance en route (Séance A) : 3 séries. Raison : trop dur.");
  assert.equal(sessionReachText("Steeve", "", { name: "Séance A", finished: true, facts: [] }), "Bonjour Steeve. J'ai fait ma séance (Séance A).");
});

test("bilan de la semaine : une ligne par réponse, les mots de l'élève à la fin", () => {
  assert.equal(bilanReachText("Steeve", "Nadia", { range: "du 14 au 20 déc.", lines: ["Énergie : haute (4/5)", "Sommeil : bon (4/5)"], win: "3 séances", hard: "" }),
    "Bonjour Steeve, c'est Nadia. Mon bilan de la semaine (du 14 au 20 déc.) :\nÉnergie : haute (4/5)\nSommeil : bon (4/5)\nMa victoire : 3 séances");
});

test("liens SMS et WhatsApp : le texte encodé, aucun numéro (l'élève choisit le contact)", () => {
  const l = outsideLinks("Bonjour Steeve, c'est Nadia. 7/10 & genou ?");
  assert.equal(l.sms, "sms:?&body=Bonjour%20Steeve%2C%20c'est%20Nadia.%207%2F10%20%26%20genou%20%3F");
  assert.equal(l.whatsapp, "https://wa.me/?text=Bonjour%20Steeve%2C%20c'est%20Nadia.%207%2F10%20%26%20genou%20%3F");
  assert.equal(decodeURIComponent(l.sms.slice("sms:?&body=".length)), "Bonjour Steeve, c'est Nadia. 7/10 & genou ?");
});
