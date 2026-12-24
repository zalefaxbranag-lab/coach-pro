// « Ce que ton coach voit » : périmètres, résumés, reçus, dernier accès (src/views/student/privacy-scopes.js). Pur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tsAt } from "../../src/lib/dates.js";
import {
  SCOPES, TOGGLE_SCOPES, scopeOf, isShared, sharedSummary, seenLine, consentPreset, consentReceipt, seenText, laterAsk, restPrivate, healthSeen,
} from "../../src/views/student/privacy-scopes.js";

const TZ = "Europe/Paris";
const NOW = tsAt("2026-12-20", 10, 30, TZ); // dimanche 20 décembre, 10 h 30

test("sept périmètres ; séances et questionnaire santé verrouillés, toujours partagés (E5-06)", () => {
  assert.deepEqual(SCOPES.map(s => s.id), ["seances", "sante", "forme", "corps", "nutrition", "photos", "cycle"]);
  assert.deepEqual(SCOPES.filter(s => s.locked).map(s => s.id), ["seances", "sante"]);
  assert.equal(isShared({}, "sante"), true);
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

test("résumés : ce qui est partagé, et la ligne de Moi", () => {
  const c = { forme: true, corps: true, nutrition: false, photos: false, cycle: /** @type {const} */ ("rien") };
  assert.equal(sharedSummary(c), "Séances, questionnaire santé, forme, poids et mensurations");
  assert.equal(seenLine(c, true), "Séances, questionnaire santé, forme, poids et mensurations", "beaucoup de privé : ce qui est partagé");
  assert.equal(seenLine({ ...c, nutrition: true }, true), "Tout, sauf photos et cycle", "presque tout : ce qui ne l'est pas");
  assert.equal(seenLine({ ...c, nutrition: true }, false), "Tout, sauf photos", "un cycle pas suivi n'est pas « caché »");
  assert.equal(seenLine({ ...c, corps: false, nutrition: true, photos: true }, false, true), "Tout, sauf poids et mensurations");
  assert.equal(sharedSummary({ forme: false, corps: false, nutrition: false, photos: false }), "Séances et questionnaire santé");
  assert.equal(sharedSummary({ forme: true, corps: true, nutrition: true, photos: true, cycle: "phase" }, true), "Séances, questionnaire santé, forme, poids, mensurations, repas, photos et phase du cycle");
  assert.equal(seenLine({ forme: true, corps: true, nutrition: true, photos: true, cycle: "phase" }, true), "Tout ce que tu notes");
});

test("réglages proposés à l'accueil : poids, repas et photos privés à tous les niveaux (ED-04)", () => {
  for (const level of /** @type {const} */ (["essentiel", "complet", "expert", undefined])) {
    assert.deepEqual(consentPreset(level), { forme: true, corps: false, nutrition: false, photos: false }, String(level));
  }
  assert.equal(laterAsk("Steeve"), "Steeve te proposera peut-être de partager ton poids plus tard. Tu décides.");
});

test("reçus clairs après un changement", () => {
  assert.equal(consentReceipt("corps", false, "Léa"), "Léa ne voit plus ton poids ni tes mensurations.");
  assert.equal(consentReceipt("corps", true, "Léa"), "Léa voit maintenant ton poids et tes mensurations.");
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
  assert.equal(consentReceipt("corps", true, "Léa", true), `Partage de ton poids et de tes mensurations accepté. Démo${NB}: Léa ne reçoit rien de ce téléphone.`);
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

test("« Le reste est privé » : vrai, ou dit avec son exception (E5-06)", () => {
  assert.equal(restPrivate({ forme: true }), "Le reste est privé.");
  assert.equal(restPrivate({ forme: false }), "Le reste est privé, sauf une alerte de santé.");
  assert.equal(restPrivate(null), "Le reste est privé, sauf une alerte de santé.");
});

test("questionnaire : l'app dit ce qu'elle sait, jamais « pas encore vues » (E5-12)", () => {
  assert.equal(healthSeen(null, "Léa", TZ), "");
  assert.equal(healthSeen({ date: "2026-12-19", flagged: false }, "Léa", TZ), "", "tout est « Non » : rien à relire");
  assert.equal(healthSeen({ date: "2026-12-19", flagged: true }, "Léa", TZ), "Léa n'a pas encore confirmé les avoir lues");
  assert.equal(healthSeen({ date: "2026-12-19", flagged: true, coachAck: NOW }, "Léa", TZ), "Tes réponses, vues par Léa le 20 déc.");
});
