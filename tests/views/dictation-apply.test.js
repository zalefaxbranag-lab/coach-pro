// Dictée : application des actions validées au monde (src/views/student/dictation-apply.js). Pur, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { cloneForClient } from "../../src/domain/program.js";
import { getTemplate } from "../../src/domain/templates.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { applyActions, applyActionsReport, actionExerciseName, NO_SETS } from "../../src/views/student/dictation-apply.js";
import { allRejected, byKind, unclear, unclearLines, painNote, mealFigures, showMealNumbers, MEAL_MARGIN, DUR_MAX, durScale, durField, durFromField, durHint, switchScale } from "../../src/views/student/dictation-text.js";
import { validateActions } from "../../src/ai/actions.js";
import { localDictee } from "../../src/ai/fallback.js";
import { dicteeCtx } from "../../src/views/student/dictation-ctx.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";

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

test("série hors séance : notée hors programme, la séance n'est pas commencée", () => {
  const w = deepFreeze(world());
  const r = applyActionsReport(w, CTX, [{ type: "serie", exerciseId: "course", exercise: "Course à pied", m: 5000 }], NOW);
  assert.equal(r.skipped.length, 0);
  assert.deepEqual(r.applied.map(a => [a.link, a.free]), [["seances", true]]);
  assert.equal(r.started, null);
  assert.equal(logs(r.world).length, 0, "aucune séance commencée pour rien");
  const [free] = today(r.world).free;
  assert.deepEqual([free.name, free.exerciseId, free.sets, free.by], ["Course à pied", "course", [{ m: 5000 }], "eleve"]);
  assert.equal(E.freeList(r.world.days.julie).length, 1);
  const ev = r.world.messages.filter(m => m.from === "app" && m.ref && m.ref.type === "serie");
  assert.equal(ev.length, 1, "un événement « Hors programme » dans le fil");
});

test("moment 5 : « squat 80 kilos, 3 séries de 8 » est noté même sans squat dans la séance (Julie)", () => {
  const w = deepFreeze(world({ template: "tpl-fullbody-debutant" }));
  assert.ok(!E.todayFor(w, "julie", NOW).items.some(i => i.exerciseId === "squat"), "pas de squat barre dans la séance");
  const r = applyActionsReport(w, CTX, [{ type: "serie", exerciseId: "squat", exercise: "Squat barre", sets: 3, reps: 8, kg: 80 }], NOW);
  assert.equal(r.skipped.length, 0, JSON.stringify(r.skipped));
  assert.equal(r.applied[0].free, true);
  const [free] = today(r.world).free;
  assert.equal(free.name, "Squat barre");
  assert.deepEqual(free.sets, [{ reps: 8, kg: 80 }, { reps: 8, kg: 80 }, { reps: 8, kg: 80 }]);
  assert.equal(logs(r.world).length, 0);
  // La courbe du squat voit la série (progrès)
  assert.equal(E.exerciseSeries(r.world.days.julie, "squat").length, 1);
  // Même chose un jour de repos, et le lendemain de la date d'analyse (série datée du jour dicté)
  const y = addDays(TODAY, -1);
  const r2 = applyActionsReport(w, { clientId: "julie", date: y }, [{ type: "serie", exercise: "Squat", sets: 3, reps: 8, kg: 80 }], NOW);
  assert.equal(r2.applied.length, 1);
  assert.equal(r2.world.days.julie[y].free.length, 1);
});

test("série hors programme : nom inconnu gardé tel quel, plus de 10 séries en deux entrées", () => {
  const w = world();
  const r = applyActionsReport(w, CTX, [{ type: "serie", exercise: "Slackline", sets: 12, sec: 30 }], NOW);
  assert.equal(r.applied.length, 1);
  const list = today(r.world).free;
  assert.deepEqual(list.map(e => [e.name, e.sets.length, e.exerciseId]), [["Slackline", 10, undefined], ["Slackline", 2, undefined]]);
  const long = applyActionsReport(w, CTX, [{ type: "serie", exercise: "x".repeat(80), reps: 5 }], NOW);
  assert.equal(today(long.world).free[0].name.length, 60, "nom coupé à 60 caractères");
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
  // Sans aucune série et rien en cours, « j'ai fait ma séance » : elle est notée faite, sans ses chiffres (VE-12).
  const blank = applyActionsReport(w, CTX, [{ type: "seance_faite", rpe: 6 }], NOW);
  assert.deepEqual(logs(blank.world).map(l => [l.status, l.sets.length, l.rpe]), [["faite", 0, 6]]);
  assert.deepEqual(blank.past, [{ date: TODAY, name: logs(blank.world)[0].name, blank: true }]);
  assert.equal(blank.applied[0].link, "seances");
  // Séance ouverte sans série : jamais « Séance arrêtée » quand l'élève dit l'avoir faite ; on dit ce qui manque.
  const opened = E.startSession(w, { clientId: "julie" }, NOW);
  const stillOpen = applyActionsReport(opened, CTX, [{ type: "seance_faite", rpe: 6 }], NOW + 60000);
  assert.equal(stillOpen.world, opened);
  assert.equal(stillOpen.skipped[0].why, NO_SETS);
  assert.equal(logs(stillOpen.world)[0].status, "en_cours");
  // Deuxième fois : déjà notée
  const again = applyActionsReport(r.world, CTX, [{ type: "seance_faite", rpe: 6 }], NOW + 60000);
  assert.equal(again.world, r.world);
  assert.match(again.skipped[0].why, /déjà notée/);
  // Une série après une séance finie : une série en plus (hors programme), jamais une deuxième séance
  const late = applyActionsReport(r.world, CTX, [{ type: "serie", exerciseId: "squat", exercise: "Squat", reps: 5, kg: 80 }], NOW + 60000);
  assert.equal(late.skipped.length, 0);
  assert.equal(late.applied[0].free, true);
  assert.equal(logs(late.world).length, 1, "pas de deuxième séance");
  assert.deepEqual(logs(late.world)[0], logs(r.world)[0], "séance finie inchangée");
  assert.equal(today(late.world).free.length, 1);
});

test("forme : fusion avec la saisie du jour ; une douleur passe par reportPain", () => {
  const base = E.saveReadiness(world(), { clientId: "julie", sleep: 1, energy: 3, pain: null, sleepH: 6 }, NOW - 3600000);
  const r = applyActionsReport(base, CTX, [{ type: "forme", sleep: 3 }], NOW);
  assert.equal(r.applied.length, 1);
  const rd = today(r.world).readiness;
  assert.equal(rd.sleep, 3);
  assert.equal(rd.energy, 3, "énergie gardée");
  assert.equal(rd.sleepH, 6, "heures gardées");
  // Rien de connu : l'app n'invente pas la nuit, elle la demandera encore (forme pas complète).
  const fresh = applyActionsReport(world(), CTX, [{ type: "forme", energy: 1 }], NOW);
  assert.deepEqual([today(fresh.world).readiness.sleep, today(fresh.world).readiness.energy], [undefined, 1]);
  assert.ok(!E.formGiven(today(fresh.world).readiness) && E.formGiven(rd));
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

test("douleur dictée : les mots de l'élève sur la zone sont gardés avec elle (note)", () => {
  const text = "Squat 3 séries de 5 à 60, bien dormi, mal au genou droit en descendant les escaliers 6/10, midi riz poulet";
  const r = applyActionsReport(world(), { ...CTX, text }, [{ type: "forme", pain: { zone: "genou", score: 6 } }], NOW);
  assert.deepEqual(today(r.world).readiness.pain, { zone: "genou", score: 6, note: "mal au genou droit en descendant les escaliers 6/10" });
  // Une note venue de l'action passe avant le texte
  const r2 = applyActionsReport(world(), { ...CTX, text }, [{ type: "forme", pain: { zone: "genou", score: 6, note: "Ça tire" } }], NOW);
  assert.equal(today(r2.world).readiness.pain.note, "Ça tire");
  // Sans texte : pas de note
  const r3 = applyActionsReport(world(), CTX, [{ type: "forme", pain: { zone: "genou", score: 3 } }], NOW);
  assert.deepEqual(today(r3.world).readiness.pain, { zone: "genou", score: 3 });
});

test("mots de la douleur : la phrase qui nomme la zone, de préférence avec « mal », jamais « mal dormi »", () => {
  assert.equal(painNote("Mal dormi. Le dos tire un peu, 4 sur 10. Rowing pour le dos 3x10", "bas_dos"), "Le dos tire un peu");
  assert.equal(painNote("rowing dos 3x10, dos raide 6,5 sur 10", "bas_dos"), "dos raide 6,5 sur 10", "décimale gardée");
  assert.equal(painNote("Épaule gauche sensible au développé", "epaule"), "Épaule gauche sensible au développé");
  assert.equal(painNote("mal dormi, genou ok", "genou"), "genou ok", "zone nommée sans mot de douleur : gardée");
  assert.equal(painNote("rien à voir", "genou"), "");
  assert.equal(painNote("mal au genou", "orteil"), "", "zone inconnue");
  assert.equal(painNote(/** @type {any} */ (null), "genou"), "");
  assert.ok(painNote(`mal au genou ${"très ".repeat(80)}`, "genou").length <= 200);
});

test("repas estimé : chiffres avec leur marge, seulement si l'élève voit les chiffres", () => {
  assert.equal(mealFigures({ kcal: 237.4, protein: 15 }, true), `≈ 237 kcal · 15 g de protéines · ${MEAL_MARGIN}`);
  assert.equal(mealFigures({ kcal: 1240 }, true), `≈ 1\u202f240 kcal · ${MEAL_MARGIN}`);
  assert.equal(mealFigures({ kcal: 240, protein: 15 }, true, false), "≈ 240 kcal · 15 g de protéines", "un repas refait : pas de marge à redire");
  assert.equal(mealFigures({ kcal: 240 }, false), "");
  assert.equal(mealFigures({}, true), "");
  assert.equal(mealFigures(null, true), "");
  // Mode nutrition (K6) : chiffres en « calories » et « macros » seulement ; sans réglage, tout est là.
  assert.equal(showMealNumbers({ level: "complet" }), true);
  assert.equal(showMealNumbers({ level: "essentiel" }), true);
  assert.equal(showMealNumbers({ level: "essentiel", nutrition: "calories" }), true);
  assert.equal(showMealNumbers({ level: "expert", nutrition: "macros" }), true);
  assert.equal(showMealNumbers({ level: "expert", nutrition: "habitudes" }), false);
  assert.equal(showMealNumbers({ level: "expert", nutrition: "aucune", nutritionSet: true }), false);
  assert.equal(showMealNumbers({ level: "complet", nutrition: { kcal: 2000, protein: 120 } }), true, "ancienne cible chiffrée");
  assert.equal(showMealNumbers(null), false);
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
  assert.equal(unclear({ raw: { type: "habitude", id: "h-eau" }, why: "habitude inconnue" }), "« eau » (pas dans tes habitudes)", "identifiant technique lu comme des mots");
  assert.equal(unclear({ raw: { type: "habitude", id: "sommeil_8h" }, why: "habitude inconnue" }), "« sommeil 8h » (pas dans tes habitudes)");
  assert.equal(unclear({ raw: { type: "habitude", id: "Boire 2 L d'eau" }, why: "habitude inconnue" }), "« Boire 2 L d'eau » (pas dans tes habitudes)", "un libellé reste tel quel");
  assert.equal(unclear({ raw: { type: "x", text: "a".repeat(200) }, why: "type d'action inconnu" }).length <= 66, true, "texte venu de l'IA coupé");
  assert.deepEqual(unclearLines([{ why: "type d'action inconnu" }, { why: "action illisible" }]), ["une partie de ton texte"], "sans doublon");
});

test("démo de Julie : une série dictée d'un exercice absent de sa séance (squat) est notée hors programme", () => {
  const now = tsAt("2026-12-21", 18, 0, TZ);
  const w = deepFreeze(simulate({ seed: DEMO_SEED, now }));
  const id = w.me.clientId;
  const plan = E.todayFor(w, id, now);
  assert.ok(!(plan.items || []).some(i => i.exerciseId === "squat"), "pas de squat barre dans la séance du jour");
  const ctx = /** @type {any} */ (dicteeCtx(w, id, now));
  // Chaîne réelle sans IA : analyse locale → validateur → application.
  const text = "squat 80 kilos, 3 séries de 8";
  const l = localDictee(text, ctx);
  const v = validateActions(l.actions, ctx);
  assert.deepEqual(v.ok.map(a => a.type), ["serie"]);
  const r = applyActionsReport(w, { clientId: id, date: ctx.date, text }, v.ok, now);
  assert.equal(r.skipped.length, 0, JSON.stringify(r.skipped));
  assert.deepEqual(r.applied.map(a => [a.link, a.free]), [["seances", true]]);
  const day = r.world.days[id][ctx.date];
  assert.equal(day.free.length, 1);
  assert.deepEqual([day.free[0].name, day.free[0].exerciseId, day.free[0].sets.length], ["Squat barre", "squat", 3]);
  assert.ok(!(day.sessions || []).some(s => s.status === "en_cours"), "aucune séance commencée pour rien");

  // Séance du jour en cours : le squat est noté à part, la séance ne bouge pas.
  const started = E.startSession(w, { clientId: id }, now);
  const log0 = started.days[id][ctx.date].sessions.find(s => s.status === "en_cours");
  assert.ok(log0);
  const r2 = applyActionsReport(started, { clientId: id, date: ctx.date, text }, v.ok, now + 60_000);
  const day2 = r2.world.days[id][ctx.date];
  assert.equal(day2.free.length, 1);
  assert.equal(day2.sessions.find(s => s.id === log0.id).sets.length, log0.sets.length, "séries de la séance inchangées");
});

test("analyse locale : ce qu'elle écarte elle-même s'affiche dans « Pas compris »", () => {
  const ctx = { firstName: "Julie", coachFirstName: "Léa", level: "complet", date: TODAY, habits: [], zones: ["genou"] };
  const l = localDictee("squat barre 3 séries", /** @type {any} */ (ctx));
  const v = validateActions(l.actions, /** @type {any} */ (ctx));
  assert.deepEqual(v.ok, []);
  assert.deepEqual(unclearLines(allRejected(l, v)), ["Squat barre (répétitions ou durée ?)"]);
  assert.deepEqual(allRejected({ rejected: [{ why: "a" }, null, { raw: 1 }] }, { rejected: [{ why: "b" }] }).map(x => x.why), ["a", "b"]);
  assert.deepEqual(allRejected(null, undefined), []);
});

test("durée d'une série : saisie en secondes pour un effort court, en minutes au-delà, lisible (« 2 h 30 »)", () => {
  // Échelle proposée : gainage en secondes, footing et vélo en minutes.
  assert.equal(durScale(45), "s");
  assert.equal(durScale(150), "s");
  assert.equal(durScale(180), "min");
  assert.equal(durScale(9000), "min");
  assert.equal(durScale(undefined), "s");
  // Nombre du champ : jamais 9000 secondes à lire.
  assert.equal(durField(9000, "min"), 150);
  assert.equal(durField(2700, "min"), 45);
  assert.equal(durField(45, "s"), 45);
  assert.equal(durField(20, "min"), 1, "1 min au moins");
  assert.equal(durField(NaN, "s"), 30);
  // Retour en secondes, borné de 1 s à 6 h (la validation des actions accepte jusqu'à 21600 s).
  assert.equal(DUR_MAX, 21600);
  assert.equal(durFromField(165, "min"), 9900);
  assert.equal(durFromField(400, "min"), DUR_MAX);
  assert.equal(durFromField(0, "s"), 1);
  assert.equal(durFromField(40, "s"), 40);
  assert.equal(validateActions([{ type: "serie", exercise: "Vélo", sets: 1, sec: DUR_MAX }], /** @type {any} */ ({ date: TODAY })).ok.length, 1);
  // Rappel lisible seulement quand le nombre seul ne suffit pas.
  assert.equal(durHint(9000, "min"), "2 h 30");
  assert.equal(durHint(2700, "min"), "");
  assert.equal(durHint(615, "min"), "10 min 15 s");
  assert.equal(durHint(90, "s"), "1 min 30 s");
  assert.equal(durHint(40, "s"), "");
  assert.equal(durHint(undefined, "s"), "");
  // Changer d'échelle garde le nombre lu (« 10 » en secondes → 10 minutes), et revient en arrière sans perte.
  assert.deepEqual(switchScale(10, "s"), { scale: "min", sec: 600 });
  assert.deepEqual(switchScale(600, "min"), { scale: "s", sec: 10 });
  assert.deepEqual(switchScale(switchScale(9000, "min").sec, "s"), { scale: "min", sec: 9000 });
  assert.deepEqual(switchScale(21600, "s"), { scale: "min", sec: DUR_MAX }, "borné à 6 h");
});

test("forme repliée : ce qui est déjà noté se relit, jamais « Une mauvaise nuit ? » à qui vient de le dicter", async () => {
  const { halfWords } = await import("../../src/views/student/today-parts.js");
  const w = (/** @type {any} */ r) => halfWords(r).replace(/\u00a0/g, " ");
  assert.equal(w(null), "Une mauvaise nuit, une douleur ? Note-le ici.");
  assert.equal(w({ at: 1, sleep: 1 }), "Mal dormi : c'est noté. Et ton énergie ?");
  assert.equal(w({ at: 1, energy: 1 }), "Énergie basse : c'est noté. Et ta nuit ?");
  assert.equal(w({ at: 1, sleepH: 7.5 }), "7 h 30 de sommeil : c'est noté. Bien ou mal dormi ?");
  assert.equal(w({ at: 1, sleep: 2, pain: { zone: "genou", score: 6 } }), "Nuit moyenne, douleur au genou 6/10 : c'est noté. Et ton énergie ?");
  assert.equal(w({ at: 1, pain: { zone: "genou", score: 6 } }), "Douleur au genou 6/10 : c'est noté. Et ta nuit ?");
  // « Comment tu te sens ? » montre déjà touché ce qui est dit ; le reste se demande encore.
  const left = (/** @type {any} */ r) => [r && r.sleep ? "" : "sommeil", r && r.energy ? "" : "énergie", E.painAnswered(r) ? "" : "douleur"].filter(Boolean).join(", ");
  assert.equal(left(null), "sommeil, énergie, douleur");
  assert.equal(left({ at: 1, sleep: 1 }), "énergie, douleur");
  assert.equal(left({ at: 1, sleep: 1, pain: null }), "énergie");
  assert.equal(E.formDone(/** @type {any} */ ({ at: 1, sleep: 1 })), false, "une nuit dictée ne ferme pas la question");
});

test("« J'ai dormi 7 h » dicté tout seul : noté, avec un reçu, et rien d'inventé (RB-02)", () => {
  const r = applyActionsReport(world(), CTX, [{ type: "forme", sleepH: 7 }], NOW);
  assert.equal(r.applied.length, 1);
  assert.equal(r.skipped.length, 0);
  const rd = today(r.world).readiness;
  assert.deepEqual([rd.sleepH, rd.sleep, rd.energy, rd.pain], [7, undefined, undefined, undefined]);
});

test("« Aucune douleur » dicté tout seul : noté aujourd'hui comme hier, sans jamais effacer une douleur déjà notée", () => {
  const NONE = /** @type {any} */ ({ type: "forme", noPain: true }), YESTERDAY = addDays(TODAY, -1);
  const now = applyActionsReport(world(), CTX, [NONE], NOW);
  assert.deepEqual([now.applied.length, now.skipped.length, today(now.world).readiness.pain], [1, 0, null]);
  const before = applyActionsReport(world(), CTX, [{ ...NONE, date: YESTERDAY }], NOW), past = before.world.days.julie[YESTERDAY];
  assert.deepEqual([before.applied.length, past.readiness.pain], [1, null]);
  // Une douleur est notée : « aucune douleur » ne la fait pas disparaître, et l'app dit comment faire.
  const hurt = E.reportPain(world(), { clientId: "julie", zone: "genou", score: 6 }, NOW), kept = applyActionsReport(hurt, CTX, [NONE], NOW);
  assert.deepEqual([kept.applied.length, kept.skipped.length], [0, 1]);
  assert.match(kept.skipped[0].why, /douleur est notée aujourd'hui/);
  assert.equal(E.painListOf(today(kept.world).readiness)[0].score, 6);
});

test("un sport hors bibliothèque se note sous son nom, avec sa durée", () => {
  const r = applyActionsReport(world(), CTX, [{ type: "serie", exercise: "Yoga", sec: 3600 }], NOW);
  assert.deepEqual([r.applied.length, r.skipped.length, r.started], [1, 0, null]);
  const [free] = today(r.world).free;
  assert.deepEqual([free.name, free.exerciseId, free.sets], ["Yoga", undefined, [{ sec: 3600 }]]);
  const foot = applyActionsReport(world(), CTX, [{ type: "serie", exercise: "Foot", sec: 5400 }], NOW);
  assert.equal(today(foot.world).free[0].exerciseId, undefined, "le foot n'est jamais rangé avec la course");
});
