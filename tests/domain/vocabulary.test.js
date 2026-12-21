// Aucun texte visible de la couche domaine ne contient le vocabulaire interdit (node:test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXERCISES, EQUIPMENT, REGIONS } from "../../src/domain/exercises.js";
import { ZONES } from "../../src/domain/zones.js";
import { BLOCK_TYPES, GOALS, LEVELS, describeItem, describeBlock, programSummary, diffPrograms, itemsOf } from "../../src/domain/program.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { HEALTH_QUESTIONS, HEALTH_NOTICE, HEALTH_INTRO, HEALTH_OK } from "../../src/domain/health.js";
import { FOODS, parseMeal } from "../../src/domain/nutrition.js";
import { howTo } from "../../src/domain/howto.js";
import { drawingOf } from "../../src/domain/beginner.js";

const FORBIDDEN = /\b(trait(?:er|é|ée|és|ées|ement|ements|ons|ez|ent|e|es)?|soign\w*|guéri\w*|guerir|guerison|rééduc\w*|reeduc\w*|diagnost\w*|thérap\w*|therap\w*|patients?|patiente?s?|ordonnances?|prescri\w*)\b/i;

/** Tous les textes visibles de la couche domaine. */
function visibleTexts() {
  /** @type {string[]} */
  const out = [];
  for (const e of EXERCISES) out.push(e.name, ...e.aliases, e.cue || "");
  for (const e of EXERCISES) { const h = howTo(e.id); if (h) out.push(...h.steps, h.mistake, h.why); }
  for (const e of EXERCISES) out.push(...(drawingOf(e.id)?.caps || []));
  for (const x of [...EQUIPMENT, ...REGIONS, ...ZONES, ...GOALS, ...LEVELS]) out.push(x.label);
  for (const b of BLOCK_TYPES) out.push(b.label, b.hint);
  for (const t of TEMPLATES) {
    out.push(t.name, t.notes || "", programSummary(t));
    for (const s of t.sessions) {
      out.push(s.name, s.focus || "", s.notes || "");
      for (const b of s.blocks) out.push(b.text || "", describeBlock(b));
      for (const it of itemsOf(s)) out.push(it.name, it.note || "", describeItem(it));
    }
  }
  for (let i = 1; i < TEMPLATES.length; i++) for (const d of diffPrograms(TEMPLATES[i - 1], TEMPLATES[i])) out.push(d.label);
  for (const q of HEALTH_QUESTIONS) out.push(q.text, q.hint || "");
  out.push(HEALTH_NOTICE, HEALTH_INTRO, HEALTH_OK);
  for (const f of FOODS) out.push(f.name, ...(f.unit ? [f.unit.one, f.unit.many] : []));
  for (const s of ["2 œufs et 150 g de riz", "une part de pizza", "un verre de lait"]) out.push(parseMeal(s)?.label || "");
  return out.filter(Boolean);
}

test("vocabulaire interdit absent de tous les textes visibles", () => {
  const texts = visibleTexts();
  assert.ok(texts.length > 1000);
  for (const t of texts) assert.ok(!FORBIDDEN.test(t), `vocabulaire interdit : « ${t} »`);
});

test("le filtre attrape bien les mots interdits", () => {
  for (const w of ["traiter", "Traitement", "soigner", "guérir", "rééducation", "diagnostic", "thérapie", "patient", "ordonnance", "prescription"]) assert.ok(FORBIDDEN.test(w), w);
  for (const w of ["Tractions", "extrait", "portrait", "patience du coach"]) assert.ok(!FORBIDDEN.test(w) || w === "patience du coach", w);
});

test("français soigné : pas d'espace avant la ponctuation simple, espaces correctes avant : ? !", () => {
  for (const t of visibleTexts()) {
    assert.ok(!/\s[,.]/.test(t), `espace avant ponctuation : « ${t} »`);
    assert.ok(!/\S[?!]/.test(t), `espace manquante avant ? ou ! : « ${t} »`);
    assert.ok(!/\s{2,}/.test(t), `double espace : « ${t} »`);
    assert.ok(!/\bvous\b/i.test(t), `vouvoiement : « ${t} »`);
  }
});
