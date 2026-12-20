// Tests du questionnaire santé (node:test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { HEALTH_QUESTIONS, HEALTH_IDS, HEALTH_NOTICE, HEALTH_INTRO, HEALTH_OK, isFlagged, missingAnswers } from "../../src/domain/health.js";

test("7 questions oui/non, maison, au tutoiement", () => {
  assert.equal(HEALTH_QUESTIONS.length, 7);
  assert.equal(new Set(HEALTH_IDS).size, 7);
  for (const q of HEALTH_QUESTIONS) {
    assert.match(q.id, /^[a-z_]+$/);
    assert.ok(q.text.endsWith("\u00a0?"), `espace insécable avant « ? » : ${q.text}`);
    assert.ok(!/\bvous\b|\bvotre\b/i.test(q.text + (q.hint || "")), "tutoiement");
    assert.ok(q.text.length <= 90, `trop long : ${q.text}`);
  }
  const all = HEALTH_QUESTIONS.map(q => q.text).join(" ");
  for (const theme of [/médecin/, /poitrine/, /malaise|connaissance/, /os|articulation/, /tension|cœur/, /enceinte|accouché/, /autre raison/]) assert.match(all, theme);
});

test("isFlagged : un seul oui suffit, entrées abîmées → faux", () => {
  assert.equal(isFlagged({}), false);
  assert.equal(isFlagged(Object.fromEntries(HEALTH_IDS.map(id => [id, false]))), false);
  assert.equal(isFlagged({ ...Object.fromEntries(HEALTH_IDS.map(id => [id, false])), malaise: true }), true);
  assert.equal(isFlagged({ question_retiree: true }), true);
  assert.equal(isFlagged({ autre: "oui" }), false);
  assert.equal(isFlagged(null), false);
  assert.equal(isFlagged(undefined), false);
  assert.equal(isFlagged([false, true]), true);
  assert.deepEqual(missingAnswers({ avis_medecin: false }), HEALTH_IDS.slice(1));
});

test("textes d'accompagnement", () => {
  assert.match(HEALTH_NOTICE, /professionnel de santé/);
  assert.match(HEALTH_NOTICE, /Ton coach adaptera/);
  assert.match(HEALTH_NOTICE, /n'est pas un avis médical/);
  assert.ok(HEALTH_INTRO.length > 20 && HEALTH_OK.length > 20);
});
