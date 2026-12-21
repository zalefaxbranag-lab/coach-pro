// Lot E3 (Moi, Ce que mon coach voit, Cycle, Santé, accueils) : aucun mot interdit, pas de prédiction de fertilité,
// français soigné, tutoiement. Contrôle les textes écrits dans les fichiers du lot et ceux composés par les fonctions
// pures (reçus, résumés, observations, raisons). Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkVocabulary } from "../../src/ai/safety.js";
import { HEALTH_IDS, HEALTH_NOTICE, HEALTH_INTRO } from "../../src/domain/health.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { SCOPES, consentReceipt, seenText, sharedSummary, privateSummary } from "../../src/views/student/privacy-scopes.js";
import { cycleObservation, FLOWS, FEELS } from "../../src/views/student/cycle-insight.js";
import { recommendTemplates, equipmentOf, EXPERIENCE, EQUIP_CHOICES, SOLO_HEALTH_NOTICE } from "../../src/views/student/onboarding-solo.js";
import { validateSoloBackup } from "../../src/views/student/settings-data.js";
import { LEVEL_TEXT, fmtChrono } from "../../src/views/student/settings-words.js";

const FILES = [
  "settings.js", "settings-data.js", "settings-words.js", "privacy.js", "privacy-scopes.js", "privacy-rows.js", "cycle.js",
  "cycle-insight.js", "health.js", "health-questions.js", "onboarding.js", "onboarding-flow.js", "onboarding-solo.js",
].map(f => new URL(`../../src/views/student/${f}`, import.meta.url));

/** Même filtre strict que tests/domain/vocabulary.test.js (prescri… compris). */
const STRICT = /\b(trait(?:er|é|ée|és|ées|ement|ements|ons|ez|ent|e|es)?|soign\w*|guéri\w*|guerir|guerison|rééduc\w*|reeduc\w*|diagnost\w*|thérap\w*|therap\w*|patients?|patiente?s?|ordonnances?|prescri\w*)\b/i;
/** Jamais de prédiction de fertilité ni de vocabulaire d'ovulation. */
const FERTILITY = /ovul|fertil(?!ité\.)|f[ée]cond|lut[ée]al|folliculaire|fen[êe]tre/i;

/**
 * Morceaux de texte d'un fichier source : chaînes "…" / '…' et parties fixes des gabarits `…` (hors ${…}).
 * @param {string} src @returns {{kind: 'str'|'tpl', text: string}[]}
 */
function literals(src) {
  /** @type {{kind: 'str'|'tpl', text: string}[]} */
  const out = [];
  let i = 0;
  const n = src.length;
  /** @param {string} q */
  const str = q => { i++; let s = ""; while (i < n && src[i] !== q && src[i] !== "\n") { if (src[i] === "\\") { s += src[i + 1]; i += 2; continue; } s += src[i++]; } i++; return s; };
  /** @param {boolean} untilBrace */
  const code = untilBrace => {
    let depth = 0;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
      if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { out.push({ kind: "str", text: str(c) }); continue; }
      if (c === "`") { tpl(); continue; }
      if (c === "{") depth++;
      if (c === "}") { if (untilBrace && depth === 0) { i++; return; } depth--; }
      i++;
    }
  };
  const tpl = () => {
    i++;
    let s = "";
    while (i < n) {
      const c = src[i];
      if (c === "\\") { s += src[i + 1]; i += 2; continue; }
      if (c === "`") { i++; break; }
      if (c === "$" && src[i + 1] === "{") { out.push({ kind: "tpl", text: s }); s = ""; i += 2; code(true); continue; }
      s += c; i++;
    }
    out.push({ kind: "tpl", text: s });
  };
  code(false);
  return out;
}

/** Texte visible d'un morceau de gabarit : sans balises ni attributs. @param {string} t */
function visible(t) {
  let s = t.replace(/<[^<>]*>/g, " ");
  const gt = s.indexOf(">"), lt = s.indexOf("<");
  if (gt >= 0 && (lt < 0 || gt < lt)) s = s.slice(gt + 1);
  const open = s.lastIndexOf("<");
  if (open >= 0 && s.indexOf(">", open) < 0) s = s.slice(0, open);
  return s.replace(/\s+/g, " ").trim();
}

/** Ressemble à une phrase française affichée (et pas à une classe, un chemin, un sélecteur). @param {string} t */
const isSentence = t => /[a-zà-ÿ]{2,} [a-zà-ÿ]/i.test(t) && !/^[\w.-]+(?: [\w.-]+)*$/.test(t.trim()) && !/[{};=]|\(prefers|\.js$|^#|input, |^\[/.test(t);

/** Textes du lot : écrits dans les fichiers + composés par les fonctions pures. */
function texts() {
  /** @type {string[]} */
  const all = [];
  for (const f of FILES) {
    for (const l of literals(readFileSync(f, "utf8"))) {
      const t = l.kind === "tpl" ? visible(l.text) : l.text.trim();
      if (t && isSentence(t)) all.push(t);
    }
  }
  const TZ = "Europe/Paris", NOW = tsAt("2026-12-20", 10, 0, TZ);
  for (const s of SCOPES) {
    all.push(s.title, s.what, s.why);
    if (s.id !== "seances") all.push(consentReceipt(s.id, true, "Léa"), consentReceipt(s.id, false, "Léa"), consentReceipt(s.id, true, "Léa", true), consentReceipt(s.id, false, "Léa", true));
  }
  all.push(consentReceipt("cycle", "phase", "Léa"), consentReceipt("cycle", "rien", "Léa"), consentReceipt("cycle", "phase", "Léa", true), consentReceipt("cycle", "rien", "Léa", true));
  for (const ts of [undefined, NOW - 1000, tsAt("2026-12-20", 8, 2, TZ), tsAt("2026-12-19", 18, 12, TZ), tsAt("2026-12-16", 7, 0, TZ), tsAt("2026-11-02", 7, 0, TZ)]) all.push(seenText(ts, NOW, TZ, "Léa"));
  all.push(sharedSummary({ forme: true, corps: true, nutrition: true, photos: true, cycle: "phase" }, true), privateSummary({ forme: false, corps: false, nutrition: false, photos: false, cycle: "rien" }, true));
  const days = {};
  for (const s of ["2026-10-05", "2026-11-02", "2026-11-30"]) for (let i = 0; i < 4; i++) { const k = addDays(s, i); days[k] = { date: k, sessions: [], cycle: { flow: "moyen" } }; }
  all.push(cycleObservation(days, "2026-12-20")?.text || "");
  for (const goal of ["remise_en_forme", "perte_de_poids", "prise_de_muscle", "force", "course", "sante_bien_etre", "performance"]) {
    for (const p of recommendTemplates({ goal: /** @type {any} */ (goal), level: "complet", days: 3, equipment: equipmentOf("halteres") })) all.push(...p.reasons, p.summary);
  }
  for (const x of [...EXPERIENCE, ...EQUIP_CHOICES]) all.push(x.label, x.sub);
  for (const x of [...FLOWS, ...FEELS]) all.push(x.label);
  all.push(...Object.values(LEVEL_TEXT), SOLO_HEALTH_NOTICE, HEALTH_NOTICE.replace("Ton coach", "Léa"), HEALTH_INTRO.replace("ton coach", "Léa"), fmtChrono(23), fmtChrono(75));
  for (const raw of [null, { format: "elan1-mes-donnees" }, { format: "elan1-solo", world: { v: 1, ns: "demo" } }]) {
    const r = /** @type {any} */ (validateSoloBackup(raw));
    all.push(r.why);
  }
  void HEALTH_IDS;
  return all.filter(Boolean);
}

test("le lot a bien des textes à contrôler", () => {
  assert.ok(texts().length > 250, `seulement ${texts().length} textes`);
});

test("aucun mot interdit (filtre de l'app et filtre strict du domaine)", () => {
  for (const t of texts()) {
    const v = checkVocabulary(t);
    assert.ok(v.ok, `mot interdit (${v.found.join(", ")}) : « ${t} »`);
    assert.ok(!STRICT.test(t), `vocabulaire médical : « ${t} »`);
  }
  // Les fichiers entiers aussi (commentaires compris) : rien ne doit s'y glisser.
  for (const f of FILES) {
    const v = checkVocabulary(readFileSync(f, "utf8"));
    assert.ok(v.ok, `${f.pathname} : ${v.found.join(", ")}`);
  }
});

test("aucune prédiction de fertilité ni vocabulaire d'ovulation", () => {
  for (const t of texts()) assert.ok(!FERTILITY.test(t) || /aucune prévision de fertilité/i.test(t), `« ${t} »`);
});

test("français soigné : tutoiement, espaces avant ? ! : et pas avant , .", () => {
  for (const t of texts()) {
    assert.ok(!/\bvous\b|\bvotre\b|\bvos\b/i.test(t), `vouvoiement : « ${t} »`);
    assert.ok(!/[^\s\u00A0\u202F][?!]/.test(t), `espace manquante avant ? ou ! : « ${t} »`);
    assert.ok(!/[A-Za-zÀ-ÿ0-9»)]:(?:\s|$)/.test(t), `espace manquante avant « : » : « ${t} »`);
    assert.ok(!/ [,.](?:\s|$)/.test(t), `espace avant une virgule ou un point : « ${t} »`);
    assert.ok(!/\b(undefined|null|NaN)\b|\[object/.test(t), `valeur brute : « ${t} »`);
  }
});
