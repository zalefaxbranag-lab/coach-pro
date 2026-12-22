// Lot ÉLÈVE-1, corrections de la V1 : exercice remplacé (S-P0-1), séance qui suit le direct (S-P0-4), ressenti de la
// carte de repos (S-P1-6), direct ×4 par défaut (C-P0-4), focus de la séance (P2-6), historique par exercice,
// malaise (K1), repas selon le mode nutrition (K6), pastille du cycle (K13), « Comment faire ? » et charge par haltère (K14).
// Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../../src/engine/index.js";
import { cloneForClient } from "../../src/domain/program.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { getExercise } from "../../src/domain/exercises.js";
import { tsAt } from "../../src/lib/dates.js";
import {
  nextValues, plannedValues, sameExercise, itemSets, setRank, beforeText, planChanges, followSet, feelLabel, buildSteps,
  alertView, setText, targetText, prescText, kgText, planRowSub, stepState,
} from "../../src/views/student/session-plan.js";
import { groupSets } from "../../src/views/student/sessions-sheets.js";
import { focusOf, cycleChipOn } from "../../src/views/student/today.js";
import { mealsSummary, mealSubline, macrosNote } from "../../src/views/student/today-parts.js";
import { alertWorld, ALERT_BUTTON, videoLabel } from "../../src/views/student/session-sheets.js";
import { liveSpeed, liveWhere, liveLogId } from "../../src/views/shared/live-controls.js";

const TZ = "Europe/Paris";
const TODAY = "2026-12-21"; // lundi
const NOW = tsAt(TODAY, 10, 0, TZ);

/** Monde minimal : Julie et un programme tiré d'un modèle. @param {any} tpl @returns {any} */
function worldWith(tpl) {
  const program = cloneForClient(tpl, { clientId: "julie", id: "prg-julie", now: 0 });
  return {
    v: 1, ns: "demo", createdAt: 0,
    coach: { id: "coach", firstName: "Léa", lastName: "Martin", brand: { color: "#6D5BFF" }, word: "élève", rules: { ...E.DEFAULT_RULES } },
    clients: [{
      id: "julie", firstName: "Julie", lastName: "Morel", hue: 200, birthYear: 1992, sex: "F", level: "complet",
      goal: { type: "remise_en_forme", label: "Me sentir en forme" }, since: TODAY, timezone: TZ, status: "actif", programId: "prg-julie",
      consent: { seances: true, forme: true, corps: true, nutrition: true, photos: false, cycle: "rien", grantedAt: 0 },
      health: { answers: {}, date: TODAY, flagged: false, zones: [] }, habits: [],
      billing: { formula: "mensuel", price: 120, start: TODAY, payments: [] }, notes: [], tags: [], weekly: { day: 1 },
    }],
    programs: [program], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "julie" },
  };
}

/** Un exercice chargé, avec au moins une alternative chargée, dans une séance d'un modèle. */
function findReplaceable() {
  for (const tpl of TEMPLATES) {
    const w = worldWith(tpl);
    for (const s of w.programs[0].sessions) {
      for (const b of s.blocks) {
        if (b.type !== "series") continue;
        for (const it of b.items) {
          const ex = getExercise(it.exerciseId);
          const alt = ex && ex.load === "charge" ? ex.alternatives.map(getExercise).find(a => a && a.load === "charge" && a.id !== ex.id) : null;
          if (ex && alt) return { w, session: s, it, ex, alt };
        }
      }
    }
  }
  return null;
}

/** Journal de séance en cours. @param {any} w */
const openLog = w => (w.days.julie[TODAY].sessions || []).find(l => l.status === "en_cours");

test("remplacement : la charge de l'ancien exercice n'est jamais reprise, le nouveau repart de la série 1", () => {
  const f = findReplaceable();
  assert.ok(f, "un exercice remplaçable dans les modèles");
  const { session, it, ex, alt } = /** @type {NonNullable<ReturnType<typeof findReplaceable>>} */ (f);
  let w = E.startSession(f.w, { clientId: "julie", sessionId: session.id }, NOW);
  let log = openLog(w);
  assert.ok(log, "séance commencée");
  w = E.logSet(w, { clientId: "julie", logId: log.id, itemId: it.id, reps: 10, kg: 61 }, NOW + 60_000);
  w = E.substituteItem(w, { clientId: "julie", logId: log.id, itemId: it.id, toExerciseId: alt.id, why: "Machine prise." }, NOW + 120_000);
  const plan = E.todayFor(w, "julie", NOW + 130_000);
  const item = plan.items.find(i => i.itemId === it.id);
  assert.ok(item && item.exerciseId === alt.id && item.sub, "le plan porte le nouvel exercice");
  log = /** @type {any} */ (plan.log);

  const { cur, before, planned } = itemSets(log, item);
  assert.equal(cur.length, 0, "aucune série du nouvel exercice");
  assert.equal(before.length, 1, "la série de l'ancien exercice reste à part");
  assert.equal(planned, item.sets.length - 1, "les séries d'avant gardent leur place dans le plan");
  const v = nextValues(item, cur, before.length);
  assert.notEqual(v.kg, 61, "jamais 61 kg pré-remplis sur le nouvel exercice");
  assert.equal(v.kg, plannedValues(item, 1).kg, "la cible du nouvel exercice (ou rien en première fois)");
  assert.equal(beforeText(before, id => getExercise(id)?.name || "?"), `${ex.name} · 1 série`);
  // La cible annonce les séries qui restent sur le nouvel exercice (« 3 × … » quand 1 des 4 a été faite avant).
  assert.ok(targetText(item, null, planned).startsWith(`${planned} × `) || planned < 2, "cible : séries restantes");
  assert.equal(targetText(item, null, 0), targetText(item, null), "0 ou rien : tout le plan");

  // Première série du nouvel exercice : numéro 1 pour l'élève (le journal, lui, continue à 2).
  w = E.logSet(w, { clientId: "julie", logId: log.id, itemId: it.id, reps: 10, kg: 14 }, NOW + 180_000);
  const p2 = E.todayFor(w, "julie", NOW + 190_000);
  const l2 = /** @type {any} */ (p2.log);
  const item2 = /** @type {any} */ (p2.items.find(i => i.itemId === it.id));
  const s2 = itemSets(l2, item2);
  assert.equal(s2.cur.length, 1);
  assert.equal(s2.cur[0].set, 2, "numéro du journal");
  assert.equal(setRank(l2, s2.cur[0]), 1, "numéro montré à l'élève");
  assert.equal(nextValues(item2, s2.cur, s2.before.length).kg, 14, "la charge du nouvel exercice est gardée d'une série à l'autre");

  // Historique : deux groupes, un par exercice, sans charges mélangées.
  const groups = groupSets(l2.sets);
  assert.deepEqual(groups.map(g => [g.exerciseId, g.sets.length]), [[ex.id, 1], [alt.id, 1]]);
});

test("nextValues : la charge ne passe jamais d'un exercice à un autre", () => {
  const item = /** @type {any} */ ({ itemId: "a", exerciseId: "hip-thrust", unit: "reps", sets: [{ set: 1, reps: 10 }, { set: 2, reps: 10 }], target: {}, sub: { fromName: "Presse à cuisses" } });
  const old = /** @type {any} */ ({ itemId: "a", exerciseId: "presse-cuisses", set: 1, reps: 10, kg: 61, at: 1 });
  assert.equal(nextValues(item, [old]).kg, undefined, "« Première fois » : pas de charge pré-remplie");
  const mine = /** @type {any} */ ({ itemId: "a", exerciseId: "hip-thrust", set: 2, reps: 10, kg: 40, at: 2 });
  assert.equal(nextValues(item, [mine], 1).kg, 40);
  // Ancienne donnée sans exercice : d'avant le remplacement s'il y en a un, sinon le même exercice.
  assert.equal(sameExercise({}, item), false);
  assert.equal(sameExercise({}, { ...item, sub: undefined }), true);
  assert.equal(sameExercise({ exerciseId: "hip-thrust" }, item), true);
  assert.equal(sameExercise({ exerciseId: "presse-cuisses" }, item), false);
  assert.equal(beforeText([old, { ...old, set: 2 }], () => "Presse à cuisses"), "Presse à cuisses · 2 séries");
});

test("planChanges : seulement ce qui change, avec les phrases du moteur", () => {
  const before = /** @type {any} */ ({ substitutions: [{ itemId: "a", to: "x", why: "A remplacé." }], removed: [] });
  const after = /** @type {any} */ ({
    substitutions: [{ itemId: "a", to: "x", why: "A remplacé." }, { itemId: "b", to: "y", why: "Douleur au genou (6/10) : exercice remplacé, B → Y." }],
    removed: [{ itemId: "c", why: "Retiré aujourd'hui." }],
  });
  assert.deepEqual(planChanges(before, after), ["Douleur au genou (6/10) : exercice remplacé, B → Y.", "Retiré aujourd'hui."]);
  assert.deepEqual(planChanges(after, after), []);
  assert.deepEqual(planChanges(before, null), []);
});

test("followSet : une série notée ailleurs fait passer à son étape, l'échauffement non fait est passé", () => {
  const it = (/** @type {string} */ id, /** @type {any} */ o = {}) => ({ itemId: id, name: id, unit: "reps", sets: [{ set: 1, reps: 10 }], target: {}, zones: [], done: 0, alternatives: [], ...o });
  const plan = /** @type {any} */ ({ blocks: [
    { id: "m", type: "mobilite", items: [it("mob1", { blockType: "mobilite" }), it("mob2", { blockType: "mobilite" })] },
    { id: "t", type: "texte", text: "Respire.", items: [] },
    { id: "s1", type: "series", items: [it("presse")] },
    { id: "s2", type: "series", items: [it("hip", { done: 1 })] },
  ] });
  plan.items = plan.blocks.flatMap((/** @type {any} */ b) => b.items);
  const steps = buildSteps(plan);
  const f = followSet(steps, { itemId: "hip" });
  assert.equal(steps[f.index].key, "i:hip");
  assert.deepEqual(f.skip, ["b:m", "t:t"], "échauffement et consigne passés, pas l'exercice resté à faire");
  assert.deepEqual(followSet(steps, { itemId: "presse" }, new Set(["b:m"])).skip, ["t:t"]);
  assert.equal(followSet(steps, { itemId: "inconnu" }).index, -1);
});

test("feelLabel : le ressenti porte sur la série qui vient d'être faite", () => {
  assert.equal(feelLabel(1, false, "complet"), "Série 1, c'était :");
  assert.equal(feelLabel(2, true, "essentiel"), "Tour 2, c'était :");
  assert.equal(feelLabel(3, false, "expert"), "Série 3, en réserve :");
  assert.equal(feelLabel(0, false, "complet"), "Série 1, c'était :");
  assert.equal(feelLabel(1, false, "complet", true), "Dernière série, c'était :", "déjà passé à l'exercice suivant");
});

test("plan de la séance : mobilité en mouvements, étape passée sans rien noter = « Passée », jamais « Fait · 0 série »", () => {
  /** @param {string} id @param {number} n @param {number} done @returns {any} */
  const it = (id, n, done) => ({ itemId: id, name: id, unit: "reps", sets: Array.from({ length: n }, (_, i) => ({ set: i + 1, reps: 8 })),
    target: { kind: "prevu", why: "" }, zones: [], done, alternatives: [] });
  const mob = [it("m1", 1, 1), it("m2", 1, 0), it("m3", 1, 0)];
  const ser = it("s1", 4, 0);
  const steps = buildSteps(/** @type {any} */ ({ blocks: [
    { id: "mob", type: "mobilite", items: mob },
    { id: "ser", type: "series", items: [ser] },
    { id: "ser2", type: "series", items: [it("s2", 3, 1)] },
  ] }));
  assert.equal(planRowSub(steps[0], stepState(steps, 0)), "1 mouvement sur 3");
  const closed = new Set([steps[0].key, steps[1].key]);
  mob[0].done = 0;
  assert.equal(planRowSub(steps[0], stepState(steps, 0, closed)), "Passée", "mobilité passée");
  assert.equal(planRowSub(steps[1], stepState(steps, 1, closed)), "Passée", "exercice passé");
  assert.equal(planRowSub(steps[2], stepState(steps, 2, closed)), "1 série sur 3");
  assert.equal(planRowSub(/** @type {any} */ ({ kind: "texte", items: [] }), "fait"), "Consigne");
});

test("direct : ×4 par défaut, la vitesse choisie est gardée, mots de la pastille", () => {
  const w = /** @type {any} */ ({ clients: [], me: {} });
  assert.equal(liveSpeed(w), 4);
  assert.equal(liveSpeed({ ...w, live: { running: false, step: 0, startedAt: 0, speed: 1 } }), 1);
  assert.equal(liveSpeed({ ...w, live: { running: true, step: 2, startedAt: 0, speed: 4 } }), 4);
  assert.equal(liveWhere("Julie", 0), "Julie ouvre l'app");
  assert.equal(liveWhere("Julie", 2), "Julie en séance");
  assert.equal(liveWhere("Julie", 9), "Julie a fini sa séance");
  assert.equal(liveLogId(w, NOW), null, "pas de direct : rien à suivre");
});

test("focusOf : ce qu'on travaille sous le nom de la séance", () => {
  const plan = /** @type {any} */ ({ items: [
    { blockType: "mobilite", exerciseId: "chat-vache", name: "Chat-vache" },
    { blockType: "series", exerciseId: "squat", name: "Squat" }, { blockType: "series", exerciseId: "dc", name: "Développé couché" },
    { blockType: "series", exerciseId: "row", name: "Rowing" }, { blockType: "series", exerciseId: "curl", name: "Curl" },
  ] });
  assert.equal(focusOf(/** @type {any} */ ({ focus: "Bas du corps" }), plan), "Bas du corps");
  assert.equal(focusOf(undefined, plan), "Squat · développé couché · rowing");
});

test("malaise (K1) : alerte et séance arrêtée, jamais une douleur de zone ni un remplacement", () => {
  const f = findReplaceable();
  assert.ok(f);
  const { session } = /** @type {NonNullable<ReturnType<typeof findReplaceable>>} */ (f);
  let w = E.startSession(f.w, { clientId: "julie", sessionId: session.id }, NOW);
  const log = openLog(w);
  const before = E.todayFor(w, "julie", NOW + 1000);
  w = alertWorld(w, { clientId: "julie", kind: "malaise", logId: log.id }, NOW + 60_000);
  const day = w.days.julie[TODAY];
  assert.equal(E.alertsOf(day).length, 1, "une alerte rangée dans la journée");
  assert.equal(E.alertsOf(day)[0].kind, "malaise");
  const l = day.sessions.find((/** @type {any} */ x) => x.id === log.id);
  assert.equal(l.status, "abandonnee", "séance arrêtée");
  assert.equal(l.stopReason, "malaise");
  assert.ok(!(day.readiness && day.readiness.pain), "aucune douleur de zone");
  const after = E.todayFor(w, "julie", NOW + 70_000);
  assert.equal(after.substitutions.length, before.substitutions.length, "aucun remplacement d'exercice");
  assert.equal(after.agenda.today.alert, true, "l'agenda du jour le sait");
  assert.equal(E.canStartSession(w, "julie", NOW + 70_000).ok, false, "pas d'autre séance aujourd'hui");
  assert.ok(w.messages.some((/** @type {any} */ m) => m.ref && m.ref.type === "alerte"), "le coach a l'alerte dans le fil");
  // « Urgence » d'abord (NE-02) : le bouton dit ce qu'il déclenche.
  assert.equal(ALERT_BUTTON, "Urgence\u00a0: malaise, douleur dans la poitrine, souffle anormal");
});

// La ligne « Alerte envoyée à Léa » vient de `alertLine` (coach-reach.js), vraie seulement si le coach la reçoit
// (EQ-15) : voir tests/views/eleve-fin.test.js.
test("alertView : « Séance arrêtée », l'écran d'arrêt à rouvrir, jamais « Continuer »", () => {
  const why = "Séance arrêtée : pas d'autre séance aujourd'hui. Avant de reprendre, demande l'avis d'un médecin.";
  const v = alertView({ kind: "malaise", stopped: true, why });
  assert.equal(v.title, "Séance arrêtée");
  assert.equal(v.text, "Pas d'autre séance aujourd'hui. Avant de reprendre, demande l'avis d'un médecin.");
  assert.equal(v.screen, "autre");
  const solo = alertView({ kind: "coeur", stopped: true, why });
  assert.ok(!/envoy/i.test(Object.values(solo).join(" ")), "aucune phrase sur le coach ici");
  assert.equal(alertView({ kind: "coeur", stopped: false, why }).title, "Pas de séance aujourd'hui");
  const mum = alertView({ kind: "autre", stopped: false, why, mother: true });
  assert.match(mum.text, /^Appelle ta maternité aujourd'hui/);
  assert.equal(alertView({ kind: "idees_noires", stopped: false, why: "", mother: true }).title, "Prends soin de toi", "l'écoute d'abord");
  const listen = alertView({ kind: "idees_noires", stopped: false, why: "Pas de séance à faire aujourd'hui." });
  assert.equal(listen.screen, "idees_noires");
  assert.equal(listen.again, "Revoir les numéros d'écoute");
  for (const x of [v, solo, listen]) assert.ok(!/Continuer/.test(Object.values(x).join(" ")));
});

test("repas selon le mode nutrition (K6) : aucun chiffre en habitudes, moyenne de la semaine en calories, reste en macros", () => {
  const base = { date: TODAY, list: [], meals: 2, eaten: { kcal: 1450, protein: 80 }, left: { kcal: 0, protein: 0 }, over: 0, missing: [],
    kcal: 0, protein: 0, floorKcal: 0, byCoach: false, estimated: false };
  const target = { kcal: 2200, protein: 120, floorKcal: 1400, byCoach: true };
  const week = { from: "2026-12-14", to: "2026-12-20", days: 3, kcalAvg: 2100, proteinAvg: 95 };
  const txt = (/** @type {any} */ m) => JSON.stringify(m);

  const hab = mealsSummary(/** @type {any} */ ({ ...base, mode: "habitudes", target: null, week: null, why: "Léa suit tes repas et tes habitudes, sans chiffres." }), 2);
  assert.equal(hab.perMeal, "rien");
  assert.deepEqual([hab.lines, hab.bars, hab.note], [[], [], ""]);
  assert.ok(!/\d/.test(txt({ ...hab, why: "" })), "aucun chiffre");

  const cal = mealsSummary(/** @type {any} */ ({ ...base, mode: "calories", target, week, why: "Cible fixée par Léa." }), 2);
  assert.deepEqual(cal.lines.map(l => l.label), ["Aujourd'hui"], "total du jour");
  assert.match(cal.lines[0].value, /^1.450 kcal$/);
  assert.equal(cal.bars.length, 1);
  assert.equal(cal.bars[0].label, "Moyenne de la semaine");
  assert.match(cal.bars[0].value, /^2.100 \/ 2.200 kcal$/);
  assert.match(cal.note, /3 jours notés/);
  assert.ok(!/Reste|rien de grave|demain est un autre jour/.test(txt(cal)), "jamais de reste ni de verdict du jour");

  const calNoTarget = mealsSummary(/** @type {any} */ ({ ...base, mode: "calories", target: null, week: null, why: "Pas encore de cible chiffrée." }), 0);
  assert.equal(calNoTarget.bars.length, 0, "aucune cible inventée");
  assert.equal(calNoTarget.lines.length, 0, "rien à additionner sans repas");

  const mac = mealsSummary(/** @type {any} */ ({ ...base, mode: "macros", target, week: null, left: { kcal: 750, protein: 40 }, why: "" }), 2);
  assert.deepEqual(mac.bars.map(b => b.label), ["Énergie", "Protéines"]);
  assert.match(mac.note, /^Reste 750 kcal et 40 g de protéines aujourd'hui\.$/);
  const over = mealsSummary(/** @type {any} */ ({ ...base, mode: "macros", target, week: null, over: 150, why: "" }), 2);
  assert.equal(over.note, "150 kcal au-dessus de ta cible du jour.");
  assert.ok(!/rien de grave|demain est un autre jour/.test(txt(over)));
  // Une cible déjà atteinte n'affiche jamais « 0 g de protéines ».
  const m2 = (/** @type {any} */ left) => macrosNote(/** @type {any} */ ({ ...base, mode: "macros", target, left, over: 0 }));
  assert.equal(m2({ kcal: 2, protein: 0 }), "Reste 2 kcal aujourd'hui. Protéines : cible atteinte.");
  assert.equal(m2({ kcal: 0, protein: 30 }), "Énergie : cible atteinte. Reste 30 g de protéines aujourd'hui.");
  assert.equal(m2({ kcal: 0, protein: 0 }), "Cibles du jour atteintes.");
  assert.equal(macrosNote(/** @type {any} */ ({ ...base, mode: "macros", target: { ...target, protein: null }, left: { kcal: 300, protein: 0 }, over: 0 })), "Reste 300 kcal aujourd'hui.");

  const meal = /** @type {any} */ ({ id: "m", at: tsAt(TODAY, 12, 30, TZ), label: "Poulet riz", kcal: 650, protein: 40, by: "ia" });
  // Le moment du repas d'abord (EQ-24), puis l'heure.
  assert.equal(mealSubline(meal, "rien", TZ), "Midi · 12 h 30", "habitudes : le moment et l'heure, sans chiffres");
  assert.match(mealSubline(meal, "kcal", TZ), /^Midi · 12 h 30 · 650 kcal · estimé$/);
  assert.match(mealSubline(meal, "macros", TZ), /^Midi · 12 h 30 · 650 kcal · 40 g de protéines · estimé$/);
  assert.equal(mealSubline({ ...meal, kcal: undefined, protein: undefined }, "kcal", TZ), "Midi · 12 h 30 · sans estimation");
  assert.equal(mealSubline({ ...meal, label: "Dîner : soupe", at: tsAt(TODAY, 12, 30, TZ) }, "rien", TZ), "Soir · 12 h 30", "le moment écrit l'emporte sur l'heure");
});

test("repas (K6) : la forme réelle de E.nutritionFor passe telle quelle", () => {
  const f = findReplaceable();
  assert.ok(f);
  let w = /** @type {any} */ (f.w);
  for (const mode of ["habitudes", "calories", "macros"]) {
    const ww = E.updateClient(w, { clientId: "julie", nutrition: mode }, NOW);
    const n = E.nutritionFor(ww, "julie", NOW);
    assert.ok(n, mode);
    const sum = mealsSummary(/** @type {any} */ (n), 0);
    assert.equal(sum.perMeal, mode === "habitudes" ? "rien" : mode === "calories" ? "kcal" : "macros");
    assert.ok(!/NaN|undefined|null/.test(JSON.stringify(sum)), mode);
  }
  assert.equal(E.nutritionFor(E.updateClient(w, { clientId: "julie", nutrition: "aucune" }, NOW), "julie", NOW), null, "aucune : pas de carte");
});

test("pastille du cycle (K13) : seulement si l'élève l'a demandée, jamais en mode présentation", () => {
  const me = /** @type {any} */ ({ cycle: { enabled: true, regular: true, share: "rien" } });
  assert.equal(cycleChipOn(me, false), false, "par défaut : rien sur l'accueil");
  const on = { ...me, cycle: { ...me.cycle, showOnHome: true } };
  assert.equal(cycleChipOn(on, false), true);
  assert.equal(cycleChipOn(on, true), false, "écran projeté : jamais");
  assert.equal(cycleChipOn({ ...on, cycle: { ...on.cycle, enabled: false } }, false), false);
});

test("charge par haltère (K14) : « 12 kg par haltère » sur les exercices tenus dans chaque main", () => {
  assert.equal(kgText(12, true), "12 kg par haltère");
  assert.equal(setText({ reps: 10, kg: 12 }, true), "10 × 12 kg par haltère");
  assert.equal(setText({ reps: 10, kg: 12 }), "10 × 12 kg");
  const it = (/** @type {string} */ id) => /** @type {any} */ ({ itemId: "a", exerciseId: id, name: id, unit: "reps", sets: [{ set: 1, reps: 10, kg: 12 }, { set: 2, reps: 10, kg: 12 }], target: { kg: 12 }, zones: [], done: 0, alternatives: [] });
  assert.equal(targetText(it("curl-halteres")), "2 × 10 · 12 kg par haltère");
  assert.equal(targetText(it("squat-goblet")), "2 × 10 · 12 kg", "un seul haltère à deux mains : pas « par haltère »");
  assert.match(prescText(it("elevations-laterales"), /** @type {any} */ ({ reps: [12, 15] })), /par haltère$/);
});

test("« Comment faire ? » (K14) : fiche chargée à la demande, jamais au démarrage ; démo du coach", async () => {
  const { howTo } = await import("../../src/domain/howto.js");
  const h = howTo("squat-goblet");
  assert.ok(h && h.steps.length >= 2 && h.steps.length <= 3 && h.mistake && h.why);
  // Aucun module du lot ne l'importe statiquement : seule la feuille fait `import("…/howto.js")`.
  const files = ["today", "today-parts", "readiness", "session", "session-blocks", "session-end", "session-plan", "session-run",
    "session-sheets", "session-ui", "sessions", "sessions-sheets", "progress"].map(n => `src/views/student/${n}.js`);
  for (const f of files) {
    const src = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
    assert.ok(!/^import[^;]*howto\.js/m.test(src), `${f} n'importe pas howto.js au démarrage`);
  }
  assert.equal(videoLabel("Léa"), "Voir la démo de Léa");
  assert.equal(videoLabel(null), "Voir la démo");
});

test("fin d'AMRAP : moins de tours que ceux notés → les tours en trop sont retirés, exercice par exercice", async () => {
  const { amrapDrop } = await import("../../src/views/student/session-blocks.js");
  const log = /** @type {any} */ ({ sets: [
    { itemId: "a", set: 1 }, { itemId: "b", set: 1 }, { itemId: "a", set: 2 }, { itemId: "b", set: 2 }, { itemId: "a", set: 3 }, { itemId: "b", set: 3 },
  ] });
  const items = /** @type {any} */ ([{ itemId: "a" }, { itemId: "b" }]);
  assert.deepEqual(amrapDrop(log, items, 2), [{ itemId: "a", set: 3 }, { itemId: "b", set: 3 }]);
  assert.deepEqual(amrapDrop(log, items, 0).length, 6);
  assert.deepEqual(amrapDrop(log, items, 3), []);
});
