// Dictée : application des actions validées au monde (src/views/student/dictation-apply.js). Pur, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { cloneForClient } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { applyActions, applyActionsReport, actionExerciseName } from "../../src/views/student/dictation-apply.js";
import { byKind, unclear, unclearLines } from "../../src/views/student/dictation-text.js";
import { validateActions } from "../../src/ai/actions.js";

const TZ = "Europe/Paris";
const TODAY = "2026-12-21"; // lundi
const NOW = tsAt(TODAY, 10, 0, TZ);

/**
 * Petit monde cohérent : une coach, une élève qui commence aujourd'hui (aucune séance en retard).
 * @param {{ template?: string, level?: 'essentiel'|'complet'|'expert', coach?: boolean }} [o]
 */
function world({ template = "tpl-force-5x5", level = "complet", coach = true } = {}) {
  const program = cloneForClient(getTemplate(template), { clientId: "julie", id: "prg-julie", now: 0 });
  return {
    v: 1, ns: coach ? "demo" : "solo", createdAt: 0,
    coach: coach ? { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#6D5BFF" }, word: "élève", rules: { ...E.DEFAULT_RULES } } : null,
    clients: [{
      id: "julie", firstName: "Julie", lastName: "Morel", hue: 200, birthYear: 1992, sex: "F", level,
      goal: { type: "remise_en_forme", label: "Me sentir en forme" }, since: TODAY, timezone: TZ, status: "actif",
      programId: "prg-julie", consent: { seances: true, forme: true, corps: true, nutrition: true, photos: false, cycle: "rien", grantedAt: 0 },
      health: { answers: {}, date: TODAY, flagged: false, zones: [] }, habits: ["8 000 pas", "2 L d'eau"],
      billing: { formula: "mensuel", price: 120, start: TODAY, payments: [] }, notes: [], tags: [], weekly: { day: 1 },
    }],
    programs: [program], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "julie" },
  };
}
const CTX = { clientId: "julie", date: TODAY };
/** @param {any} w */
const today = w => (w.days.julie || {})[TODAY] || null;
/** @param {any} w */
const logs = w => (today(w) || { sessions: [] }).sessions;
/** Gèle tout le monde : la moindre mutation lèverait (les modules sont en mode strict). @param {any} o */
function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

test("série avec itemId : la séance du jour commence et les séries sont notées", () => {
  const w = deepFreeze(world());
  const plan = E.todayFor(w, "julie", NOW);
  const squat = plan.items.find(i => i.exerciseId === "squat");
  assert.ok(squat, "le squat est dans la séance du jour");
  const r = applyActionsReport(w, CTX, [{ type: "serie", itemId: squat.itemId, exerciseId: "squat", exercise: "Squat", sets: 3, reps: 8, kg: 80 }], NOW);
  assert.equal(r.applied.length, 1);
  assert.equal(r.skipped.length, 0);
  assert.deepEqual(r.started, { name: plan.name });
  const [log] = logs(r.world);
  assert.equal(log.status, "en_cours");
  assert.equal(log.sets.length, 3);
  assert.deepEqual(log.sets.map(s => [s.itemId, s.set, s.reps, s.kg]), [1, 2, 3].map(n => [squat.itemId, n, 8, 80]));
  assert.equal(r.applied[0].link, "seance");
  assert.equal(logs(w).length, 0, "le monde d'origine n'a pas bougé");
});

test("série sans itemId : correspondance par exercice puis par nom", () => {
  const w = world();
  const byId = applyActionsReport(w, CTX, [{ type: "serie", exerciseId: "developpe-couche", exercise: "Développé couché", reps: 5, kg: 60 }], NOW);
  assert.equal(byId.applied.length, 1);
  assert.equal(logs(byId.world)[0].sets[0].exerciseId, "developpe-couche");
  const byName = applyActionsReport(w, CTX, [{ type: "serie", exercise: "rowing barre", sets: 2, reps: 5, kg: 50 }], NOW);
  assert.equal(byName.applied.length, 1);
  assert.deepEqual(logs(byName.world)[0].sets.map(s => s.exerciseId), ["rowing-barre", "rowing-barre"]);
});

test("série hors séance : rien n'est inventé, la séance n'est pas commencée", () => {
  const w = world();
  const r = applyActionsReport(w, CTX, [{ type: "serie", exerciseId: "course", exercise: "Course à pied", m: 5000 }], NOW);
  assert.equal(r.applied.length, 0);
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0].why, /^Course à pied : pas dans ta séance du jour\.$/);
  assert.equal(r.world, w, "monde inchangé (même référence)");
  assert.equal(r.started, null);
});

test("série sans répétitions ni durée : rapportée, rien noté", () => {
  const w = world();
  const r = applyActionsReport(w, CTX, [{ type: "serie", exerciseId: "squat", exercise: "Squat", kg: 80 }], NOW);
  assert.equal(r.world, w);
  assert.match(r.skipped[0].why, /il manque les répétitions/);
});

test("séance faite : termine la séance en cours (effort et note), sinon la note comme faite", () => {
  const w = world();
  const r = applyActionsReport(w, CTX, [
    { type: "seance_faite", rpe: 8, note: "Dure mais bien." },
    { type: "serie", exerciseId: "squat", exercise: "Squat", sets: 2, reps: 5, kg: 80 },
  ], NOW);
  assert.equal(r.applied.length, 2);
  assert.equal(r.finished, true);
  const [log] = logs(r.world);
  assert.equal(log.status, "faite");
  assert.equal(log.rpe, 8);
  assert.equal(log.note, "Dure mais bien.");
  assert.equal(log.sets.length, 2, "les séries passent avant la fin de séance");
  const mine = r.world.messages.filter(m => m.from === "eleve");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].text, "Dure mais bien.");
  // Sans séance en cours : la séance du jour est notée comme faite
  const solo = applyActionsReport(w, CTX, [{ type: "seance_faite", rpe: 6 }], NOW);
  assert.equal(solo.applied.length, 1);
  assert.equal(logs(solo.world)[0].status, "faite");
  // Deuxième fois : déjà notée
  const again = applyActionsReport(solo.world, CTX, [{ type: "seance_faite", rpe: 6 }], NOW + 60000);
  assert.equal(again.world, solo.world);
  assert.match(again.skipped[0].why, /déjà notée/);
  // Une série après une séance finie : rapportée
  const late = applyActionsReport(solo.world, CTX, [{ type: "serie", exerciseId: "squat", exercise: "Squat", reps: 5, kg: 80 }], NOW + 60000);
  assert.equal(late.world, solo.world);
  assert.match(late.skipped[0].why, /déjà finie/);
});

test("forme : fusion avec la saisie du jour ; une douleur passe par reportPain", () => {
  const base = E.saveReadiness(world(), { clientId: "julie", sleep: 1, energy: 3, pain: null, sleepH: 6 }, NOW - 3600000);
  const r = applyActionsReport(base, CTX, [{ type: "forme", sleep: 3 }], NOW);
  assert.equal(r.applied.length, 1);
  const rd = today(r.world).readiness;
  assert.equal(rd.sleep, 3);
  assert.equal(rd.energy, 3, "énergie gardée");
  assert.equal(rd.sleepH, 6, "heures gardées");
  // Rien de connu : 2 par défaut
  const fresh = applyActionsReport(world(), CTX, [{ type: "forme", energy: 1 }], NOW);
  assert.deepEqual([today(fresh.world).readiness.sleep, today(fresh.world).readiness.energy], [2, 1]);
  // Douleur au-dessus du seuil : message de l'app au coach
  const hurt = applyActionsReport(world(), CTX, [{ type: "forme", sleep: 2, energy: 2, pain: { zone: "genou", score: 6 } }], NOW);
  assert.deepEqual(today(hurt.world).readiness.pain, { zone: "genou", score: 6 });
  assert.equal(today(hurt.world).readiness.sleep, 2);
  assert.equal(hurt.world.messages.filter(m => m.from === "app" && m.ref && m.ref.type === "alerte").length, 1);
  // La même douleur redite : pas de deuxième alerte
  const twice = applyActionsReport(hurt.world, CTX, [{ type: "forme", pain: { zone: "genou", score: 6 } }], NOW + 60000);
  assert.equal(twice.world, hurt.world);
  assert.equal(twice.skipped.length, 1);
});

test("douleur puis série de l'exercice remplacé : la série garde l'exercice fait", () => {
  const r = applyActionsReport(world(), CTX, [
    { type: "serie", exerciseId: "squat", exercise: "Squat", reps: 5, kg: 60 },
    { type: "forme", pain: { zone: "genou", score: 6 } },
  ], NOW);
  assert.equal(r.applied.length, 2, JSON.stringify(r.skipped));
  const [log] = logs(r.world);
  assert.equal(log.mode, "prudente");
  assert.equal(log.sets.length, 1);
  assert.equal(log.sets[0].exerciseId, "squat");
});

test("repas, poids, habitude : rangés au bon jour", () => {
  const w = world();
  const r = applyActionsReport(w, CTX, [
    { type: "repas", label: "Riz poulet", kcal: 650, protein: 45 },
    { type: "poids", kg: 72.5 },
    { type: "habitude", id: "8 000 pas", done: true },
  ], NOW);
  assert.equal(r.applied.length, 3);
  const d = today(r.world);
  assert.equal(d.meals.length, 1);
  assert.deepEqual([d.meals[0].label, d.meals[0].kcal, d.meals[0].protein, d.meals[0].by], ["Riz poulet", 650, 45, "ia"]);
  assert.equal(d.weight.kg, 72.5);
  assert.equal(d.habits["8 000 pas"], true);
  assert.deepEqual(r.applied.map(a => a.link), ["jour", "progres", "jour"]);
  // Pesée datée d'hier (jour de l'analyse)
  const y = addDays(TODAY, -1);
  const r2 = applyActionsReport(w, { clientId: "julie", date: y }, [{ type: "poids", kg: 73 }], NOW);
  assert.equal(r2.world.days.julie[y].weight.kg, 73);
});

test("repas : estimation du moteur en Complet, aucun chiffre en Essentiel", () => {
  const complet = applyActionsReport(world(), CTX, [{ type: "repas", label: "2 œufs et une tartine" }], NOW);
  assert.ok(today(complet.world).meals[0].kcal > 0, "estimé localement");
  const essentiel = applyActionsReport(world({ level: "essentiel", template: "tpl-fullbody-debutant" }), CTX, [{ type: "repas", label: "2 œufs et une tartine" }], NOW);
  assert.equal(today(essentiel.world).meals[0].kcal, undefined);
});

test("habitude inconnue ou déjà cochée : rapportée sans rien changer", () => {
  const w = world();
  const unknown = applyActionsReport(w, CTX, [{ type: "habitude", id: "méditer", done: true }], NOW);
  assert.equal(unknown.world, w);
  assert.match(unknown.skipped[0].why, /pas dans ton suivi/);
  const once = applyActions(w, CTX, [{ type: "habitude", id: "2 L d'eau", done: true }], NOW);
  const twice = applyActionsReport(once, CTX, [{ type: "habitude", id: "2 L d'eau", done: true }], NOW);
  assert.equal(twice.world, once);
  assert.match(twice.skipped[0].why, /Déjà noté/);
});

test("note au coach : message de l'élève marqué transmis ; en solo, rien n'est envoyé", () => {
  const r = applyActionsReport(world(), CTX, [{ type: "note_coach", text: "Genou un peu sensible ce matin." }], NOW);
  assert.equal(r.applied.length, 1);
  const m = r.world.messages[0];
  assert.deepEqual([m.from, m.kind, m.text, m.toCoach], ["eleve", "texte", "Genou un peu sensible ce matin.", true]);
  const solo = world({ coach: false });
  const s = applyActionsReport(solo, CTX, [{ type: "note_coach", text: "Coucou" }], NOW);
  assert.equal(s.world, solo);
  assert.match(s.skipped[0].why, /Pas de coach/);
});

test("actions invalides ou vides : monde inchangé (même référence)", () => {
  const w = world();
  /** @type {any[]} */
  const junk = [null, 42, "squat", { type: "inconnu" }, { kg: 80 }, { type: "poids", kg: 3 }, { type: "repas", label: "" }, { type: "note_coach", text: "   " }];
  const r = applyActionsReport(w, CTX, junk, NOW);
  assert.equal(r.world, w);
  assert.equal(r.applied.length, 0);
  assert.equal(r.skipped.length, junk.length);
  assert.equal(applyActions(w, CTX, [], NOW), w);
  assert.equal(applyActions(w, CTX, /** @type {any} */ (null), NOW), w);
  assert.equal(applyActions(w, { clientId: "personne" }, [{ type: "poids", kg: 70 }], NOW), w);
  assert.equal(applyActions(w, CTX, [{ type: "poids", kg: 70 }], NaN), w);
});

test("pur et déterministe : même entrée, même sortie ; l'entrée n'est jamais modifiée", () => {
  const w = deepFreeze(world());
  const before = JSON.stringify(w);
  const actions = deepFreeze([
    { type: "note_coach", text: "Super séance" },
    { type: "serie", exerciseId: "squat", exercise: "Squat", sets: 3, reps: 5, kg: 80 },
    { type: "forme", sleep: 3, energy: 2 },
    { type: "repas", label: "Riz poulet", kcal: 650 },
    { type: "seance_faite", rpe: 7 },
  ]);
  const a = applyActionsReport(w, CTX, actions, NOW);
  const b = applyActionsReport(w, CTX, actions, NOW);
  assert.equal(JSON.stringify(a.world), JSON.stringify(b.world));
  assert.equal(JSON.stringify(w), before);
  assert.deepEqual(a.applied.map(x => x.index), [0, 1, 2, 3, 4], "reçus dans l'ordre de la dictée");
  assert.equal(a.skipped.length, 0);
});

test("idempotence raisonnable : redire forme, poids, habitude ne duplique rien ; une seule séance", () => {
  const w = world();
  const acts = [{ type: "forme", sleep: 3, energy: 2 }, { type: "poids", kg: 72.4 }, { type: "habitude", id: "8 000 pas", done: true }];
  const one = applyActions(w, CTX, acts, NOW);
  const two = applyActions(one, CTX, acts, NOW + 60000);
  const d1 = today(one), d2 = today(two);
  assert.deepEqual([d2.readiness.sleep, d2.readiness.energy, d2.weight.kg, d2.habits["8 000 pas"]], [d1.readiness.sleep, d1.readiness.energy, d1.weight.kg, true]);
  assert.equal(two.messages.length, 0);
  const serie = [{ type: "serie", exerciseId: "squat", exercise: "Squat", sets: 2, reps: 5, kg: 80 }];
  const s1 = applyActions(w, CTX, serie, NOW);
  const s2 = applyActions(s1, CTX, serie, NOW + 60000);
  assert.equal(logs(s2).length, 1, "pas de deuxième séance");
  assert.deepEqual(logs(s2)[0].sets.map(s => s.set), [1, 2, 3, 4]);
});

test("nom d'exercice affichable", () => {
  assert.equal(actionExerciseName({ exerciseId: "squat" }), "Squat barre");
  assert.equal(actionExerciseName({ exercise: " Gainage " }), "Gainage");
  assert.equal(actionExerciseName({}), "Cet exercice");
});

test("aperçu : ordre de la journée, tri stable (la fin de séance après les séries)", () => {
  const acts = /** @type {any[]} */ ([
    { type: "note_coach", text: "a" }, { type: "seance_faite", rpe: 7 }, { type: "repas", label: "x" },
    { type: "serie", exercise: "Squat", reps: 5 }, { type: "forme", sleep: 3 }, { type: "serie", exercise: "Tractions", reps: 6 },
  ]);
  assert.deepEqual(byKind(acts).map(a => a.type + (a.exercise ? `:${a.exercise}` : "")),
    ["serie:Squat", "serie:Tractions", "seance_faite", "forme", "repas", "note_coach"]);
  assert.deepEqual(byKind(/** @type {any} */ (null)), []);
});

test("« Pas compris » : des mots simples, jamais le jargon du validateur", () => {
  const ctx = { firstName: "Julie", coachFirstName: "Léa", level: "complet", date: TODAY, habits: [{ id: "8 000 pas", label: "8 000 pas" }], zones: ["genou"] };
  const raw = [
    { type: "yoga", text: "yoga 30 min" }, "n'importe quoi", { type: "serie", exercise: "Squat", reps: 900 },
    { type: "serie", exercise: "Gainage" }, { type: "forme", pain: { zone: "orteil", score: 3 } }, { type: "repas" },
    { type: "poids", kg: 1200 }, { type: "habitude", id: "méditer", done: true }, { type: "note_coach", text: "" },
    { type: "seance_faite", rpe: 42 },
  ];
  const v = validateActions(raw, /** @type {any} */ (ctx));
  assert.deepEqual(v.ok, [{ type: "seance_faite" }], "effort hors limites : la fin de séance reste, sans note");
  const lines = unclearLines(v.rejected);
  assert.deepEqual(lines, [
    "« yoga 30 min »", "une partie de ton texte", "Squat (répétitions à vérifier)", "Gainage (répétitions ou durée ?)",
    "l'endroit de la douleur", "le repas", "la pesée (poids à vérifier)", "« méditer » (pas dans tes habitudes)",
    "la note d'effort (1 à 10)",
  ]);
  for (const l of lines) assert.doesNotMatch(l, /action|inconnu|illisible|hors limites|undefined|null|NaN/);
  assert.equal(unclear({ why: "pas de coach à prévenir : rien n'est envoyé" }), "le message pour un coach (en solo, rien n'est envoyé)");
  assert.equal(unclear({ why: "message vide" }), "", "rien à montrer");
  assert.equal(unclear({ raw: { type: "x", text: "a".repeat(200) }, why: "type d'action inconnu" }).length <= 66, true, "texte venu de l'IA coupé");
  assert.deepEqual(unclearLines([{ why: "type d'action inconnu" }, { why: "action illisible" }]), ["une partie de ton texte"], "sans doublon");
});
