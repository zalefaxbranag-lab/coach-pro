// « Ce que ton coach voit » : périmètres, résumés, reçus, dernier accès (src/views/student/privacy-scopes.js). Pur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsAt } from "../../src/lib/dates.js";
import {
  SCOPES, TOGGLE_SCOPES, scopeOf, isShared, sharedSummary, privateSummary, consentPreset, consentReceipt, seenText, laterAsk,
} from "../../src/views/student/privacy-scopes.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-20", 10, 30, TZ); // dimanche 20 décembre, 10 h 30

test("six périmètres, séances verrouillées et toujours partagées", () => {
  assert.deepEqual(SCOPES.map(s => s.id), ["seances", "forme", "corps", "nutrition", "photos", "cycle"]);
  assert.equal(scopeOf("seances").locked, true);
  assert.deepEqual(TOGGLE_SCOPES, ["forme", "corps", "nutrition", "photos"]);
  assert.equal(isShared({}, "seances"), true);
  assert.equal(isShared(null, "seances"), true);
  for (const s of SCOPES) assert.ok(s.title && s.what && s.why && s.noun && s.short, s.id);
});

test("cycle partagé seulement en « phase » ET si le suivi est activé", () => {
  assert.equal(isShared({ cycle: "phase" }, "cycle", true), true);
  assert.equal(isShared({ cycle: "phase" }, "cycle", false), false);
  assert.equal(isShared({ cycle: "rien" }, "cycle", true), false);
});

test("résumés : partagé et privé", () => {
  const c = { forme: true, corps: true, nutrition: false, photos: false, cycle: /** @type {const} */ ("rien") };
  assert.equal(sharedSummary(c), "Séances, forme et poids");
  assert.equal(privateSummary(c, true), "repas, photos et cycle");
  assert.equal(sharedSummary({ forme: false, corps: false, nutrition: false, photos: false }), "Séances");
  assert.equal(sharedSummary({ forme: true, corps: true, nutrition: true, photos: true, cycle: "phase" }, true), "Séances, forme, poids, repas, photos et phase du cycle");
  assert.equal(privateSummary({ forme: true, corps: true, nutrition: true, photos: true, cycle: "phase" }, true), "");
});

test("réglages proposés à l'accueil : poids, repas et photos privés à tous les niveaux (ED-04)", () => {
  for (const level of /** @type {const} */ (["essentiel", "complet", "expert", undefined])) {
    assert.deepEqual(consentPreset(level), { forme: true, corps: false, nutrition: false, photos: false }, String(level));
  }
  assert.equal(laterAsk("Steeve"), "Steeve te proposera peut-être de partager ton poids plus tard. Tu décides.");
});

test("reçus clairs après un changement", () => {
  assert.equal(consentReceipt("corps", false, "Léa"), "Léa ne voit plus ton poids.");
  assert.equal(consentReceipt("corps", true, "Léa"), "Léa voit maintenant ton poids.");
  assert.equal(consentReceipt("photos", false, "Sam"), "Sam ne voit plus tes photos.");
  assert.equal(consentReceipt("cycle", "phase", "Léa"), "Léa voit la phase de ton cycle, jamais les dates.");
  assert.equal(consentReceipt("cycle", "rien", "Léa"), "Léa ne voit plus rien de ton cycle.");
});

test("téléphone d'un élève invité (EQ-15) : la sécurité ne promet pas d'alerte transmise", async () => {
  const { formeSafety } = await import("../../src/views/student/privacy-scopes.js");
  assert.match(formeSafety("Léa", 4), /sont transmises à Léa, pour ta sécurité\.$/);
  const far = formeSafety("Léa", 4, true);
  assert.doesNotMatch(far, /transmis/);
  assert.match(far, /^Une douleur à partir de 4\/10 ou un malaise\u00A0: préviens Léa toi-même \(SMS ou appel\)\. Démo\u00A0: rien ne part de ce téléphone\.$/);
});

test("téléphone d'un élève invité (EQ-15) : le reçu dit le choix, jamais « Léa voit maintenant »", () => {
  const NB = "\u00A0";
  assert.equal(consentReceipt("corps", true, "Léa", true), `Partage de ton poids accepté. Démo${NB}: Léa ne reçoit rien de ce téléphone.`);
  assert.equal(consentReceipt("nutrition", false, "Léa", true), "Partage de tes repas retiré.");
  assert.equal(consentReceipt("cycle", "phase", "Léa", true), `Partage de la phase de ton cycle accepté. Démo${NB}: Léa ne reçoit rien de ce téléphone.`);
  assert.equal(consentReceipt("cycle", "rien", "Léa", true), "Partage de ton cycle retiré.");
  for (const id of /** @type {const} */ (["forme", "corps", "nutrition", "photos"])) {
    for (const v of [true, false]) assert.doesNotMatch(consentReceipt(id, v, "Léa", true), /\bvoit\b/, `${id} ${v}`);
  }
});

test("dernier accès du coach, en mots", () => {
  assert.equal(seenText(undefined, NOW, TZ, "Léa"), "Pas encore consulté");
  assert.equal(seenText(0, NOW, TZ, "Léa"), "Pas encore consulté");
  assert.equal(seenText(NaN, NOW, TZ, "Léa"), "Pas encore consulté");
  assert.equal(seenText(NOW - 20000, NOW, TZ, "Léa"), "Vu par Léa à l'instant");
  assert.equal(seenText(tsAt("2026-12-20", 9, 5, TZ), NOW, TZ, "Léa"), "Vu par Léa aujourd'hui à 9 h 05");
  assert.equal(seenText(tsAt("2026-12-19", 18, 12, TZ), NOW, TZ, "Léa"), "Vu par Léa hier à 18 h 12");
  assert.equal(seenText(tsAt("2026-12-16", 7, 40, TZ), NOW, TZ, "Léa"), "Vu par Léa mercredi à 7 h 40");
  assert.equal(seenText(tsAt("2026-12-03", 12, 0, TZ), NOW, TZ, "Léa"), "Vu par Léa le 3 déc.");
  // Horodatage dans le futur (horloges décalées) : jamais « dans 3 h ».
  assert.equal(seenText(NOW + 3 * 3600000, NOW, TZ, "Léa"), "Vu par Léa à l'instant");
});
