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
].map(f => `src/views/student/${f}`);
const CLAIMS = [
  /est au courant/, /Alerte envoyée/, /envoyé à \$\{/, /Bilan envoyé à/, /verra (ta|pourquoi|que|dans)/, /la verra dans/,
  /le verra dans/, /voit ta séance/, /partie chez/, /prévient \$\{/, /s'en sert pour/, /te répond d'ici/, /En attente de \$\{/,
];
const GUARD = /\breach\b|coachReceives\(|\btold\b|awareLine\(|alertLine\(/;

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

test("EQ-15 : alertView ne dit plus rien du coach (la ligne vient d'alertLine, vraie seulement s'il reçoit)", async () => {
  const { alertView } = await import("../../src/views/student/session-plan.js");
  const v = alertView({ kind: "malaise", stopped: true, why: "Séance arrêtée : pas d'autre séance aujourd'hui." });
  assert.ok(!("sent" in v));
  assert.ok(!/envoy|courant/i.test(Object.values(v).join(" ")));
});
