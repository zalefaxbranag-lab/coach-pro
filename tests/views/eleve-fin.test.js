// Restes côté élève (séance, Aujourd'hui, dictée) : phrases vraies sur ce que le coach reçoit (EQ-15), durées au temps
// actif, carte du jour sans chiffre vide, progression en exercices en Essentiel (ED-26), saisie plafonnée dite, séries
// en mots, focus des séances (CP-29), dictée pas encore notée.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/* ================= A. EQ-15 : « est au courant », « envoyé », « verra » seulement si le coach reçoit ================= */

// Les vues élève qui parlent de ce que le coach reçoit. Chaque phrase qui l'affirme doit dépendre de ce que le coach
// reçoit vraiment (`reach`, `coachReceives`, `told`), ou passer par coach-reach.js (`awareLine`, `alertLine`).
const CLAIM_FILES = [
  "today.js", "session.js", "session-run.js", "session-end.js", "session-sheets.js", "readiness.js", "weekly.js", "clearance.js",
  "health.js", "health-questions.js", "onboarding.js", "today-parts.js", "progress-photos.js", "privacy.js", "cycle.js",
  "thread.js", "thread-composer.js", "which-sign.js", "emergency-mistake.js", "past-day.js", "danger-ask.js", "health-said.js",
].map(f => `src/views/student/${f}`);
const CLAIMS = [
  /est au courant/, /Alerte envoyée/, /envoyé à \$\{/, /Bilan envoyé à/, /verra (ta|pourquoi|que|dans|avec)/, /la verra dans/,
  /le verra dans/, /voit ta séance/, /partie chez/, /prévient \$\{/, /s'en sert pour/, /te répond d'ici/, /En attente de \$\{/,
  /Visible par \$\{/, /voit maintenant/,
];
const GUARD = /\breach\b|\bunreached\b|coachReceives\(|coachUnreached\(|coachHears\(|\btold\b|\bhears\b|awareLine\(|alertLine\(/;
// Ce qui se dit au présent (« est au courant », « a ton message ») n'est vrai qu'avec du réseau : `reach` seul ne le sait pas (EL1-03).
const NOW_CLAIMS = [/est au courant/, /Alerte envoyée/, /partie chez/, /prévient \$\{/, /a ton message/, /\} te répond \$\{delay/, /\} le lit\b/];
const NOW_GUARD = /coachHears\(|coachAway\(|onceSent\(|awareLine\(|alertLine\(|replyPromise|\bwaits\b|\bhears\b/;

test("EQ-15 : aucune phrase des vues élève n'affirme que le coach reçoit sans le vérifier", () => {
  /** @type {string[]} */
  const bad = [];
  for (const f of CLAIM_FILES) {
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      const code = line.trim();
      if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return; // commentaires
      if (CLAIMS.some(r => r.test(line)) && !GUARD.test(line)) bad.push(`${f}:${i + 1} ${code.slice(0, 120)}`);
    });
  }
  assert.deepEqual(bad, [], `phrases sans vérification de ce que le coach reçoit :\n${bad.join("\n")}`);
});

test("EL1-03 : ce qui se dit au présent du coach se vérifie aussi avec le réseau", () => {
  /** @type {string[]} */
  const bad = [];
  for (const f of CLAIM_FILES) readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    const code = line.trim();
    if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
    if (NOW_CLAIMS.some(r => r.test(line)) && !NOW_GUARD.test(line)) bad.push(`${f}:${i + 1} ${code.slice(0, 200)}`);
  });
  assert.deepEqual(bad, [], `phrases vraies seulement avec du réseau :\n${bad.join("\n")}`);
});

test("EQ-15 : alertView ne dit plus rien du coach (la ligne vient d'alertLine, vraie seulement s'il reçoit)", async () => {
  const { alertView } = await import("../../src/views/student/session-plan.js");
  const v = alertView({ kind: "malaise", stopped: true, why: "Séance arrêtée : pas d'autre séance aujourd'hui." });
  assert.ok(!("sent" in v));
  assert.ok(!/envoy|courant/i.test(Object.values(v).join(" ")));
});

/* ================= B. Durées : temps actif, séance restée ouverte ================= */

test("B : « En cours · depuis 25 min », puis au-delà de 3 h l'heure de début (« Commencée hier à 22 h 10 »)", async () => {
  const { openSince, LONG_OPEN_MS } = await import("../../src/views/student/today.js");
  const { tsAt } = await import("../../src/lib/dates.js");
  const tz = "Europe/Paris";
  const start = tsAt("2026-12-21", 18, 5, tz);
  assert.deepEqual(openSince(start, start + 25 * 60000, tz), { long: false, text: "En cours · depuis 25 min" });
  assert.deepEqual(openSince(start, start + LONG_OPEN_MS, tz), { long: false, text: "En cours · depuis 3 h" });
  const late = openSince(start, tsAt("2026-12-21", 22, 55, tz), tz);
  assert.deepEqual(late, { long: true, text: "Commencée à 18 h 05" }, "pas « depuis 4 h 50 »");
  const night = openSince(tsAt("2026-12-20", 22, 10, tz), tsAt("2026-12-21", 7, 0, tz), tz);
  assert.deepEqual(night, { long: true, text: "Commencée hier à 22 h 10" });
});

test("B : la durée d'une séance laissée ouverte la nuit est son temps actif, pas « 4 h 50 »", async () => {
  const E = await import("../../src/engine/index.js");
  const { tsAt } = await import("../../src/lib/dates.js");
  const t0 = tsAt("2026-12-21", 18, 0, "Europe/Paris");
  const sets = [1, 2, 3].map(i => ({ itemId: "i1", exerciseId: "squat_goblet", set: i, reps: 10, kg: 8, at: t0 + i * 3 * 60000 }));
  // Terminée à 22 h 50 (l'élève revient le soir) : le moteur la range à sa dernière série.
  const log = /** @type {any} */ ({ id: "l1", sessionId: "s1", name: "Séance A", status: "faite", startedAt: t0, sets, endedAt: E.activityEnd({ startedAt: t0, sets }, t0 + 290 * 60000) });
  const wall = Math.round((log.endedAt - log.startedAt) / 60000);
  assert.equal(E.activeMinutes(log), 9);
  assert.equal(wall, 9, "fin rangée à la dernière série");
  // Une pause de plus de 20 min entre deux séries ne compte pas (la séance quittée puis reprise).
  const resumed = { ...log, sets: [...sets, { ...sets[0], set: 4, at: t0 + 240 * 60000 }], endedAt: t0 + 241 * 60000 };
  assert.ok(/** @type {number} */ (E.activeMinutes(resumed)) <= 30, `temps actif : ${E.activeMinutes(resumed)} min`);
});

/* ================= C. Carte du jour : jamais de statistique vide ================= */

test("C : la carte « Séance faite / arrêtée » ne montre que des chiffres non vides (jamais « 0 série », « 0 record »)", async () => {
  const { recapOf } = await import("../../src/views/student/today.js");
  assert.deepEqual(recapOf(null, 0, 0), [], "rien à montrer : pas de rangée vide");
  assert.deepEqual(recapOf(12, 0, 0), [{ v: "12 min", k: "durée" }]);
  assert.deepEqual(recapOf(12, 4, 0), [{ v: "12 min", k: "durée" }, { v: "4", k: "séries" }], "séance arrêtée sans record : pas de « 0 record »");
  assert.deepEqual(recapOf(65, 1, 2), [{ v: "1 h 05", k: "durée" }, { v: "1", k: "série" }, { v: "2", k: "records" }]);
  for (const x of [recapOf(0, 0, 0), recapOf(5, 3, 0)]) assert.ok(x.every(i => !/^0\b/.test(i.v)));
});

/* ================= D. ED-26 : Essentiel, progression en exercices, séances dites en clair ================= */

test("D : en Essentiel, « exercice 2 sur 8 » (pas « série 4 sur 18 ») ; les autres niveaux gardent les séries", async () => {
  const { progressWords } = await import("../../src/views/student/session-plan.js");
  const it = (/** @type {number} */ n, /** @type {number} */ done) => ({ sets: Array.from({ length: n }, (_, i) => ({ set: i + 1 })), done });
  const plan = /** @type {any} */ ({ setsPlanned: 18, items: [it(3, 3), it(3, 1), it(3, 0), it(3, 0), it(2, 0), it(2, 0), it(1, 0), it(1, 0)] });
  assert.deepEqual(progressWords(plan, 4, true), { text: "exercice 2 sur 8", value: 1 / 8, label: "Exercices faits" });
  assert.deepEqual(progressWords(plan, 4, false), { text: "série 5 sur 18", value: 4 / 18, label: "Séries faites" });
  const all = /** @type {any} */ ({ setsPlanned: 2, items: [it(1, 1), it(1, 1)] });
  assert.equal(progressWords(all, 2, true).text, "exercice 2 sur 2", "jamais « exercice 3 sur 2 »");
  assert.equal(progressWords(/** @type {any} */ ({ setsPlanned: 0, items: [] }), 0, true).text, "série 1 sur 1", "sans exercice : pas de « sur 0 »");
});

test("D : une séance du programme dite en clair (ce qu'elle travaille, sa durée), le nom du coach gardé", async () => {
  const { sessionAbout, nameWithAbout } = await import("../../src/views/student/session-plan.js");
  const block = (/** @type {string} */ type, /** @type {string[]} */ names) => ({ id: type, type, items: names.map((n, i) => ({ id: `${type}${i}`, exerciseId: `x${i}`, name: n, sets: 3, reps: [10, 12], restSec: 60 })) });
  const withFocus = /** @type {any} */ ({ id: "a", name: "Séance A", focus: "Corps entier", minutes: 40, blocks: [block("series", ["Squat goblet"])] });
  assert.equal(sessionAbout(withFocus), "Corps entier · 40 min");
  assert.equal(nameWithAbout("Séance A", withFocus), "Séance A (corps entier · 40 min)");
  // Sans focus écrit : les premiers exercices hors échauffement, et la durée estimée.
  const noFocus = /** @type {any} */ ({ id: "b", name: "Séance B", blocks: [block("mobilite", ["Chat-vache"]), block("series", ["Fentes", "Pompes"])] });
  assert.match(sessionAbout(noFocus), /^Fentes · pompes · \d+ min$/);
  assert.equal(sessionAbout(undefined), "");
  assert.equal(nameWithAbout("Séance C", undefined), "Séance C", "rien de plus à dire : le nom seul");
});

/* ================= G. CP-29 : les sigles du coach ne passent pas en minuscule ================= */

test("G : focusOf garde « HT au sol », « SDT roumain », « DC incliné » ; « Développé couché » devient « développé couché »", async () => {
  const { focusOf, lowerFirst } = await import("../../src/views/student/session-plan.js");
  const item = (/** @type {string} */ name) => ({ blockType: "series", exerciseId: name, name });
  assert.equal(focusOf(undefined, { items: [item("Squat"), item("HT au sol"), item("SDT roumain")] }), "Squat · HT au sol · SDT roumain");
  assert.equal(focusOf(undefined, { items: [item("Rowing"), item("DC incliné"), item("Développé couché")] }), "Rowing · DC incliné · développé couché");
  assert.equal(lowerFirst("HT au sol"), "HT au sol");
  assert.equal(lowerFirst("McGill curl-up"), "McGill curl-up", "deux majuscules dans le premier mot : un nom propre ou un sigle");
  assert.equal(lowerFirst("Pompes"), "pompes");
  assert.equal(lowerFirst("L'haltère"), "l'haltère");
  assert.equal(lowerFirst(""), "");
});

/* ================= E. Saisie plafonnée dite, séries en mots ================= */

test("E : une saisie ramenée au plafond (ou au plancher) est dite, jamais en silence", async () => {
  const { clampNote } = await import("../../src/views/student/session-ui.js");
  assert.equal(clampNote(1200, 0, 500, "kg"), "Ramené à 500 kg : c'est le maximum ici.");
  assert.equal(clampNote(-3, 0, 999, "rép.", 0), "Ramené à 0 rép. : c'est le minimum ici.");
  assert.equal(clampNote(20, 0, 16, "h", 1), "Ramené à 16 h : c'est le maximum ici.");
  assert.equal(clampNote(42.5, 0, 500, "kg"), "", "dans les bornes : rien à dire");
  assert.equal(clampNote(500, 0, 500, "kg"), "", "le plafond lui-même n'est pas ramené");
  assert.equal(clampNote(NaN, 0, 500, "kg"), "");
});

test("E : en Essentiel, une série notée se lit « 10 répétitions à 4 kg » (au poids du corps : « 10 répétitions »)", async () => {
  const { setWords, setText } = await import("../../src/views/student/session-plan.js");
  assert.equal(setWords({ reps: 10, kg: 4 }), "10 répétitions à 4 kg");
  assert.equal(setWords({ reps: 1, kg: 4 }), "1 répétition à 4 kg");
  assert.equal(setWords({ reps: 10 }), "10 répétitions");
  assert.equal(setWords({ reps: 10, kg: 0 }), "10 répétitions", "0 kg : au poids du corps");
  assert.equal(setText({ reps: 10, kg: 4 }), "10 × 4 kg", "Complet et Expert gardent la notation courte");
  // La rangée d'une série notée et la série à faire passent par les mots en Essentiel (pas de « × » à décoder).
  const ui = readFileSync("src/views/student/session-ui.js", "utf8");
  assert.match(ui, /const v = words \? setWords\(s\) : setText\(s\);/);
  const run = readFileSync("src/views/student/session-run.js", "utf8");
  assert.match(run, /words \? setWords\(\{ \.\.\.v, kg: picks && !calm \? undefined : v\.kg \}, hand\) : setText\(v, hand\)/); // au repos, le poids choisi se lit (seance-repos.test.js)
});

/* ================= H. Dictée pas encore notée ================= */

test("H : un texte dicté pas encore noté attend l'élève (Aujourd'hui le rappelle) ; « Écarter » l'efface, annulable", async () => {
  /** @type {Map<string, string>} */
  const mem = new Map();
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (/** @type {string} */ k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { mem.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { mem.delete(k); },
  } });
  try {
    const { pendingDictation, pendingDictationText, dropDictation } = await import("../../src/views/student/dictation.js");
    assert.equal(pendingDictationText("c1"), "", "rien de dicté : pas de carte");
    // Le brouillon du téléphone (`elan1.dictee-brouillon.<élève>`), tel que la dictée l'écrit en partant sans noter.
    mem.set("elan1.dictee-brouillon.c1", JSON.stringify({ text: "pompes 2 séries de 10", at: Date.now() }));
    assert.equal(pendingDictationText("c1"), "pompes 2 séries de 10");
    assert.equal(pendingDictation("c1"), true);
    assert.equal(pendingDictationText("c2"), "", "le brouillon d'un autre élève ne compte pas");
    const undo = dropDictation("c1");
    assert.equal(pendingDictationText("c1"), "");
    assert.equal(mem.has("elan1.dictee-brouillon.c1"), false, "écarté : plus rien sur le téléphone");
    undo();
    assert.equal(pendingDictationText("c1"), "pompes 2 séries de 10", "« Annuler » remet le texte");
    // Trop vieux (plus de 18 h) : il ne revient pas.
    mem.set("elan1.dictee-brouillon.c1", JSON.stringify({ text: "vieux", at: Date.now() - 19 * 3600000 }));
    assert.equal(pendingDictationText("c1"), "");
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had);
    else delete (/** @type {any} */ (globalThis)).localStorage;
  }
});
