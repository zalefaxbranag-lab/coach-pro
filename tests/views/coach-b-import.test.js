// Import d'un programme (src/views/coach/import-model.js) : résultat de callAI("import") → brouillon de relecture.
// Contrat de src/ai/README.md : repairProgram(program, { linkExercises: true }) avant la relecture et tout enregistrement.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateProgram } from "../../src/domain/program.js";
import { importDraft, restatedAs, stillUnmapped } from "../../src/views/coach/import-model.js";

/**
 * Vraie réponse du relais (v6) pour un programme de 2 pages (données de test synthétiques : Karim, 4 séances,
 * 29 exercices). Ses lignes non comprises sont le titre, la ligne des jours et « Séance C — Conditionnement (50 min) ».
 * @returns {{ program: any, lines: string[], unmapped: string[] }}
 */
const karim = () => JSON.parse(readFileSync(new URL("./coach-b-import-karim.json", import.meta.url), "utf8"));

/** Résultat au format renvoyé par le relais (ids `prg-imp-…`, exercices non reliés, lignes d'origine, lignes non comprises). */
function relayResult() {
  const pid = "prg-imp-test";
  const lines = ["PROGRAMME FORCE - 4 semaines", "Séance A", "Développé couché 4x8 repos 2 min", "Rowing haltère 3x10",
    "Exercice maison du club 3x12", "Séance B", "Squat barre 5x5", "Gainage planche 3x45 s", "Boire 2 L d'eau par jour"];
  return {
    program: {
      id: pid, name: "Programme force", goal: "force", level: "tous", schedule: { mode: "souple", perWeek: 2 }, version: 1, updatedAt: 0,
      source: { kind: "import", title: "force.pdf", lines },
      sessions: [
        { id: `${pid}-s1`, name: "Séance A", blocks: [{ id: `${pid}-s1-b1`, type: "series", items: [
          { id: `${pid}-s1-b1-i1`, name: "Développé couché", sets: 4, reps: [8, 8], restSec: 120, sourceText: lines[2] },
          { id: `${pid}-s1-b1-i2`, name: "Rowing haltère", sets: 3, reps: [10, 10], sourceText: lines[3] },
          { id: `${pid}-s1-b1-i3`, name: "Exercice maison du club", sets: 3, reps: [12, 12], sourceText: lines[4] },
        ] }] },
        { id: `${pid}-s2`, name: "Séance B", blocks: [{ id: `${pid}-s2-b1`, type: "series", items: [
          { id: `${pid}-s2-b1-i1`, name: "Squat barre", sets: 5, reps: [5, 5], sourceText: lines[6] },
          { id: `${pid}-s2-b1-i2`, name: "Gainage planche", sets: 3, sec: 45, sourceText: lines[7] },
        ] }] },
      ],
    },
    lines,
    unmapped: [lines[0], lines[8]],
  };
}

test("import : les exercices sont reliés à la bibliothèque avant la relecture, sans toucher au résultat reçu", () => {
  const res = relayResult();
  const before = JSON.stringify(res);
  const r = importDraft(/** @type {any} */ (res), "ia", "force.pdf");
  assert.equal(JSON.stringify(res), before, "le résultat de l'IA n'est pas modifié");
  const [a, b] = r.draft.sessions;
  assert.deepEqual(a.blocks[0].items.map(i => i.exerciseId), ["developpe-couche", "rowing-haltere", undefined]);
  assert.deepEqual(b.blocks[0].items.map(i => i.exerciseId), ["squat", "gainage-planche"]);
  // Les ids d'origine restent (le surlignage ligne ↔ exercice en dépend), l'exercice inconnu reste libre avec son nom.
  assert.equal(a.blocks[0].items[2].id, "prg-imp-test-s1-b1-i3");
  assert.equal(a.blocks[0].items[2].name, "Exercice maison du club");
  assert.deepEqual(validateProgram(r.draft), []);
  assert.equal(r.label, "ia");
  assert.equal(r.fileName, "force.pdf");
});

test("import : les lignes non comprises restent en texte, à leur place (rien n'est perdu)", () => {
  const r = importDraft(/** @type {any} */ (relayResult()), "ia", "force.pdf");
  assert.equal(r.lines.length, 9);
  // Avant la première séance : dans les notes privées du coach (CP-05, CP-20), pas dans les consignes pour l'élève.
  assert.match(r.draft.coachNotes || "", /PROGRAMME FORCE - 4 semaines/);
  assert.doesNotMatch(r.draft.notes || "", /PROGRAMME FORCE/);
  const last = r.draft.sessions[1].blocks.at(-1);
  assert.equal(last && last.type, "texte");
  assert.equal(last && last.text, "Boire 2 L d'eau par jour");
  assert.deepEqual(r.kept.map(k => k.at), [[0], [8]]);
});

test("import : un résultat incomplet ne casse rien (lignes absentes, valeurs étrangères ignorées)", () => {
  const res = relayResult();
  const r = importDraft(/** @type {any} */ ({ program: res.program, lines: [1, null, "Séance A"], unmapped: [42, "  "] }), "ia", "x");
  assert.deepEqual(r.lines, ["Séance A"]);
  assert.deepEqual(r.kept, []);
  assert.equal(r.draft.sessions.length, 2);
});

test("import d'exemple : même chemin que l'IA, tous les exercices reliés", async () => {
  const { sampleImport } = await import("../../src/ai/fallback.js");
  const r = importDraft(sampleImport(Date.parse("2026-12-21T09:00:00Z")), "exemple", "Exemple de programme");
  let items = 0, linked = 0;
  for (const s of r.draft.sessions) for (const b of s.blocks) for (const it of b.items) { items++; if (it.exerciseId) linked++; }
  assert.ok(items >= 15);
  assert.equal(linked, items);
  assert.deepEqual(validateProgram(r.draft), []);
});

/* ---------- Garde-fou avant keepUnmapped : ce que le programme reprend déjà n'est pas gardé une seconde fois ---------- */

test("garde-fou, vrai résultat de l'IA : le titre, la ligne des jours et le titre de la séance C ne deviennent pas des consignes", () => {
  const r = karim();
  assert.deepEqual(r.unmapped.map(l => restatedAs(r.program, l)), ["titre", "planning", "seance"]);
  const d = importDraft(r, "ia", "programme-karim.pdf");
  assert.deepEqual(d.kept, [], "rien à garder en texte : tout est déjà repris");
  const [, b, c] = d.draft.sessions;
  assert.deepEqual(d.draft.sessions.map(s => s.name), ["Séance A", "Séance B", "Séance C", "Séance D"]);
  assert.equal(b.blocks.at(-1)?.type, "emom", "la séance B finit par son EMOM, pas par le titre de la séance C");
  assert.deepEqual(b.blocks.at(-1)?.items.map(i => i.name), ["Pompes", "Rowing TRX"], "majuscule au début des noms recopiés en minuscules");
  assert.equal(JSON.stringify(r), JSON.stringify(karim()), "le résultat de l'IA n'est pas modifié");
  assert.equal(c.blocks[0].type, "intervalles", "la séance C commence par le fractionné");
  const texts = d.draft.sessions.flatMap(s => s.blocks.filter(x => x.type === "texte").map(x => x.text));
  assert.deepEqual(texts, ["Vélo 20 min en zone 2 (on peut parler) —"], "seule la vraie consigne est en texte");
  assert.equal(d.draft.notes, r.program.notes, "notes intactes : ni le titre ni la ligne des jours n'y sont ajoutés");
  assert.deepEqual(validateProgram(d.draft), []);
  // Aucune ligne d'exercice du document n'est prise pour un titre, un planning ou une note.
  for (const l of r.lines) if (/×|^EMOM|^AMRAP|^Planche|^Dead bug|^Minutes|^Mobilité|^Rameur/.test(l)) assert.equal(restatedAs(r.program, l), null, l);
});

test("garde-fou : une vraie ligne non comprise reste en texte, à sa place", () => {
  const r = karim();
  const extra = "Prévoir une bande élastique pour les tractions";
  r.lines.splice(r.lines.findIndex(l => l.startsWith("Tractions lestées")) + 1, 0, extra);
  r.unmapped.push(extra);
  assert.deepEqual(stillUnmapped(r.program, r.unmapped), [extra]);
  const d = importDraft(r, "ia", "programme-karim.pdf");
  assert.deepEqual(d.kept.map(k => k.lines), [[extra]]);
  const b = d.draft.sessions[1];
  const i = b.blocks.findIndex(x => x.type === "texte");
  assert.equal(b.blocks[i].text, extra);
  assert.deepEqual(b.blocks[i - 1].items.map(x => x.name), ["Développé couché", "Tractions lestées"], "juste après le bloc des tractions");
});

test("garde-fou : seulement ce que le programme reprend déjà (casse, accents et ponctuation ignorés)", () => {
  const p = karim().program;
  // a) titre, b) titre de séance, c) planning, d) notes
  assert.equal(restatedAs(p, "FORCE & CONDITION 10 SEMAINES"), "titre");
  assert.equal(restatedAs(p, "SEANCE C - CONDITIONNEMENT - 50 MIN"), "seance");
  assert.equal(restatedAs(p, "Séance B"), "seance");
  assert.equal(restatedAs(p, "Séance D : hypertrophie corps complet, environ 1 h 05"), "seance");
  assert.equal(restatedAs(p, "lun. mar. mer. jeu. ven. sam. dim."), "planning");
  assert.equal(restatedAs(p, "Lundi : Séance A · Mardi : Séance C · Jeudi : Séance B · Samedi : Séance D · Dimanche : repos"), "planning");
  assert.equal(restatedAs(p, "dimanche : repos (marche 30 min)"), "notes", "déjà une ligne des notes");
  assert.equal(restatedAs(p, "Semaine 5 : décharge (volume réduit de 40 %, mêmes charges)"), "notes", "au milieu d'un paragraphe des notes");
  // Gardées : elles apportent quelque chose
  assert.equal(restatedAs(p, "Séance C — Conditionnement (45 min)"), null, "une autre durée que celle de la séance");
  assert.equal(restatedAs(p, "Séance C — Cardio (50 min)"), null, "un autre thème");
  assert.equal(restatedAs(p, "Lundi et jeudi : marche 30 min"), null, "un planning avec une consigne");
  assert.equal(restatedAs(p, "Lundi 18 h : séance en salle"), null);
  assert.equal(restatedAs(p, "Force & condition 10 semaines, version 2"), null, "un nombre que le programme ne reprend pas");
  assert.equal(restatedAs(p, "Séance A ou Séance B selon la fatigue"), null);
  // Séances nommées par leur thème : « Séance A … » reste une étiquette de planning.
  const themed = { ...p, sessions: p.sessions.map((/** @type {any} */ s) => ({ ...s, name: s.focus, focus: undefined })) };
  assert.equal(restatedAs(themed, "Séance A Séance C Repos Séance B Repos Séance D Repos"), "planning");
  assert.equal(restatedAs(themed, "Séance C — Conditionnement (50 min)"), "seance");
  // Titre : la durée du cycle doit être celle du programme ; un nom d'un seul mot demande « programme », « plan » ou « cycle ».
  const force = relayResult().program;
  assert.equal(restatedAs(force, "PROGRAMME FORCE - 4 semaines"), null, "sans durée de cycle, « 4 semaines » est gardé");
  assert.equal(restatedAs({ ...force, weeks: 4 }, "PROGRAMME FORCE - 4 semaines"), "titre");
  const short = { ...force, name: "Force" };
  assert.equal(restatedAs(short, "Force et souplesse"), null);
  assert.equal(restatedAs(short, "Programme force"), "titre");
});
