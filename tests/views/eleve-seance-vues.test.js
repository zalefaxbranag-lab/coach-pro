// Séance élève, côté écrans (lot « eleve-seance ») : pour qui débute (phrase simple, version plus facile, dessin du
// geste), cibles et séries en mots au niveau Essentiel, chiffres étonnants vérifiés, premiers poids, matériel en un
// geste dans « Remplacer », statut des jours de la semaine, durée au temps actif dans l'historique.
// Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { cloneForClient } from "../../src/domain/program.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { EXERCISES, EQUIPMENT, getExercise, isFeasible } from "../../src/domain/exercises.js";
import { plainOf, easierFor, DRAWING_IDS, drawingOf } from "../../src/domain/beginner.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { tsAt } from "../../src/lib/dates.js";
import {
  SPORT_WORDS, kgPicks, modeWords, exerciseCount, setWords, setText, targetText, oddValues, replaceChoices,
  KIT_CHOICES, kitWords,
} from "../../src/views/student/session-plan.js";
import { dayStatus, histLine } from "../../src/views/student/sessions.js";

const TZ = "Europe/Paris";
const TODAY = "2026-12-21"; // lundi
const NOW = tsAt(TODAY, 10, 0, TZ);
const BAD = /undefined|null|NaN|\[object|Invalid Date/;
/** Mots qu'une débutante ne doit pas avoir à décoder dans une phrase simple. */
const JARGON = /\b(goblet|RIR|RPE|tempo|amplitude|excentrique|concentrique|isom[ée]tri)|×|–/i;

/** Monde minimal : Nadia, Essentiel, à distance ; programme tiré d'un modèle. @param {any} tpl @param {any} [o] @returns {any} */
function worldWith(tpl, o = {}) {
  const program = cloneForClient(tpl, { clientId: "nadia", id: "prg-nadia", now: 0 });
  /** @type {any} */
  const nadia = {
    id: "nadia", firstName: "Nadia", lastName: "B.", hue: 200, birthYear: 1985, sex: "F", level: "essentiel", format: "distance",
    goal: { type: "remise_en_forme", label: "Me sentir en forme" }, since: TODAY, timezone: TZ, status: "actif", programId: "prg-nadia",
    consent: { seances: true, forme: true, corps: false, nutrition: false, photos: false, cycle: "rien", grantedAt: 0 },
    health: { answers: {}, date: TODAY, flagged: false, zones: [] }, habits: [],
    billing: { formula: "mensuel", price: 120, start: TODAY, payments: [] }, notes: [], tags: [], weekly: { day: 1 }, ...o,
  };
  return {
    v: 1, ns: "demo", createdAt: 0,
    coach: { id: "coach", firstName: "Steeve", lastName: "R.", brand: { color: "#6D5BFF" }, word: "élève", rules: { ...E.DEFAULT_RULES } },
    clients: [nadia], programs: [program], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: "nadia" },
  };
}

/** Un exercice de plan minimal (forme d'un PlanItem du moteur). @param {string} id @param {any} [o] @returns {any} */
function planItem(id, o = {}) {
  return {
    itemId: "i1", exerciseId: id, name: getExercise(id)?.name || id, unit: "reps",
    sets: [{ set: 1, reps: 10 }, { set: 2, reps: 10 }, { set: 3, reps: 10 }], done: 0,
    target: { kind: "prevu" }, alternatives: [], ...o,
  };
}

test("pour qui débute : une phrase simple par exercice courant, sans jargon ni mot interdit", () => {
  const plain = EXERCISES.filter(e => plainOf(e.id));
  assert.ok(plain.length >= 50, `au moins 50 exercices expliqués (${plain.length})`);
  for (const e of plain) {
    const t = plainOf(e.id);
    assert.doesNotMatch(t, JARGON, `${e.id} : « ${t} »`);
    assert.doesNotMatch(t, BAD);
    assert.match(t, /[.]$/, `${e.id} : une phrase`);
    assert.ok(checkVocabulary(t).ok, `${e.id} : vocabulaire`);
  }
  // Les programmes pour débuter ou reprendre, remplacements compris : « Remplacer » ne montre jamais un nom tout seul (EL1-26).
  const easy = TEMPLATES.filter(t => /débutant|douceur/i.test(t.name));
  assert.ok(easy.length >= 2, "les programmes pour débuter");
  const mute = new Set(easy.flatMap(t => t.sessions.flatMap(x => x.blocks.flatMap(b => (b.items || []).flatMap(it => [it.exerciseId, ...(it.alternatives || [])])))).filter(id => id && !(plainOf(id) && drawingOf(id))));
  assert.deepEqual([...mute], [], "sans phrase ou sans dessin");
  for (const id of ["squat-goblet", "pompes", "gainage-planche", "tirage-horizontal", "pont-fessier"]) assert.ok(plainOf(id), id);
  assert.equal(plainOf("inconnu"), "");
  assert.equal(plainOf(undefined), "");
});

test("« Trop difficile » : le même mouvement en plus facile, jamais l'exercice lui-même", () => {
  assert.deepEqual(easierFor("pompes").map(e => e.id), ["pompes-genoux", "pompes-inclinees", "pompes-murales"]);
  assert.deepEqual(easierFor("squat-goblet").map(e => e.id), ["squat-pdc", "assis-debout"]);
  for (const e of EXERCISES) {
    for (const x of easierFor(e.id)) {
      assert.notEqual(x.id, e.id);
      assert.ok(getExercise(x.id), x.id);
    }
  }
  assert.deepEqual(easierFor("inconnu"), []);
});

test("dessin du geste : départ et arrivée dans le cadre, une légende par position, une copie à chaque appel", () => {
  assert.ok(DRAWING_IDS.length >= 20);
  for (const id of DRAWING_IDS) {
    assert.ok(getExercise(id), `${id} existe dans la bibliothèque`);
    const d = /** @type {import("../../src/domain/beginner.js").Drawing} */ (drawingOf(id));
    assert.ok(d.poses.length >= 1 && d.poses.length <= 2, id);
    assert.equal(d.caps.length, d.poses.length, `${id} : une légende par position`);
    for (const p of d.poses) {
      assert.ok(p.n.length > 0, `${id} : un corps`);
      const pts = [p.h, ...[...p.n, ...(p.f || [])].flatMap(s => s.trim().split(/\s+/).map(xy => xy.split(",").map(Number))),
        ...(p.w || []), ...(p.d || []), ...(p.g || [])];
      for (const [x, y] of pts) assert.ok(x >= 0 && x <= 120 && y >= 0 && y <= 100, `${id} : point ${x},${y} dans le cadre`);
    }
  }
  const a = /** @type {any} */ (drawingOf("squat-goblet"));
  a.poses[0].h[0] = -999;
  assert.notEqual(/** @type {any} */ (drawingOf("squat-goblet")).poses[0].h[0], -999, "modifier la copie ne change rien");
  assert.deepEqual(/** @type {any} */ (drawingOf("gainage-planche")).caps, ["Tiens la position"]);
  assert.equal(drawingOf("inconnu"), null);
});

test("Essentiel : la cible et la série en mots (« 3 séries de 10 à 12 répétitions »), Complet garde la notation courte", () => {
  const prog = { reps: [10, 12] };
  const it = planItem("squat-goblet", { sets: [{ set: 1, reps: 10, kg: 4 }, { set: 2, reps: 10, kg: 4 }, { set: 3, reps: 10, kg: 4 }] });
  assert.equal(targetText(it, /** @type {any} */ (prog), undefined, "essentiel"), "3 séries de 10 à 12 répétitions · 4 kg");
  assert.equal(targetText(it, /** @type {any} */ (prog), undefined, "complet"), "3 × 10–12 · 4 kg");
  const hold = planItem("gainage-planche", { unit: "sec", sets: [{ set: 1, sec: 20 }, { set: 2, sec: 20 }, { set: 3, sec: 20 }] });
  assert.equal(targetText(hold, null, undefined, "essentiel"), "3 fois 20 s");
  const one = planItem("pompes", { sets: [{ set: 1, reps: 1 }] });
  assert.equal(targetText(one, null, undefined, "essentiel"), "1 répétition");
  assert.equal(setWords({ reps: 10, kg: 4 }), "10 répétitions à 4 kg");
  assert.equal(setWords({ reps: 10, kg: 4 }, true), "10 répétitions à 4 kg par haltère");
  assert.equal(setWords({ reps: 12 }), "12 répétitions");
  assert.equal(setWords({ sec: 30 }), setText({ sec: 30 }));
  for (const w of SPORT_WORDS) {
    assert.ok(checkVocabulary(`${w.word} ${w.text}`).ok, w.word);
    assert.doesNotMatch(w.text, BAD);
  }
  assert.ok(SPORT_WORDS.some(w => w.word === "Série") && SPORT_WORDS.some(w => w.word === "Répétition"));
});

test("chiffres étonnants : 999 répétitions ou 200 kg au lieu de 20 sont vérifiés, un écart normal passe", () => {
  assert.deepEqual(oddValues({ reps: 999 }, { reps: 10 }), { title: "999 répétitions, vraiment ?", text: "Il en était prévu 10. Vérifie avant de noter." });
  assert.equal(oddValues({ reps: 15 }, { reps: 10 }), null, "5 de plus : possible");
  assert.equal(oddValues({ reps: 8 }, { reps: 3 }), null, "au moins 5 de plus avant de demander");
  assert.ok(oddValues({ reps: 9 }, { reps: 3 }));
  assert.ok(oddValues({ reps: 120 }, {}), "sans repère : au-delà de 100");
  assert.deepEqual(oddValues({ reps: 10, kg: 200 }, { reps: 10, kg: 20 }), { title: "200 kg, vraiment ?", text: "Il était prévu 20 kg. Vérifie avant de noter." });
  assert.equal(oddValues({ reps: 10, kg: 25 }, { reps: 10, kg: 20 }), null);
  assert.match(/** @type {any} */ (oddValues({ reps: 10, kg: 40 }, { reps: 10, kg: 12 }, true)).title, /^40 kg par haltère, vraiment \?$/);
  assert.ok(oddValues({ sec: 5000 }, {}), "plus d'une heure sans repère");
  // Le repère se dit pour ce qu'il est.
  assert.equal(oddValues({ reps: 10, kg: 200 }, { reps: 10, kg: 20 }, false, "note")?.text, "Tu avais noté 20 kg. Vérifie avant de noter.");
  assert.equal(oddValues({ reps: 999 }, { reps: 10 }, false, "avant")?.text, "La dernière fois, c'était 10. Vérifie avant de noter.");
  assert.equal(oddValues({ sec: 60 }, { sec: 30 }), null);
});

test("premier poids : des choix visibles selon ce que l'exercice tient en main, aucun pour une barre ou le poids du corps", () => {
  assert.deepEqual(kgPicks(getExercise("squat-goblet")), [2, 4, 6]);
  assert.deepEqual(kgPicks(getExercise("kettlebell-swing")), [4, 6, 8]);
  assert.equal(kgPicks(getExercise("squat")), null, "barre : la saisie s'ouvre");
  assert.equal(kgPicks(getExercise("pompes")), null);
  assert.equal(kgPicks(undefined), null);
});

test("séance adaptée en clair, avancement en exercices", () => {
  const p = /** @type {any} */ ({ mode: "prudente", readiness: { pain: { zone: "genou", score: 4 } } });
  assert.equal(modeWords(p), "Séance prudente aujourd'hui, pour ménager ton genou");
  assert.equal(modeWords(/** @type {any} */ ({ mode: "prudente", readiness: { pain: { zone: "epaule", score: 4 } } })), "Séance prudente aujourd'hui, pour ménager ton épaule");
  assert.equal(modeWords(/** @type {any} */ ({ mode: "prudente", readiness: null })), "Séance prudente aujourd'hui");
  assert.equal(modeWords(/** @type {any} */ ({ mode: "legere" })), "Séance légère aujourd'hui");
  assert.equal(modeWords(/** @type {any} */ ({ mode: "normale" })), "");
  const items = [planItem("squat-goblet", { done: 3 }), planItem("pompes", { done: 1 }), planItem("pont-fessier")];
  const ec = exerciseCount(/** @type {any} */ ({ items }));
  assert.deepEqual({ done: ec.done, total: ec.total, warmup: ec.warmup }, { done: 1, total: 3, warmup: false });
});

test("matériel : choix alignés sur le mode solo, mots courts", () => {
  const ids = new Set(EQUIPMENT.map(e => e.id));
  for (const c of KIT_CHOICES) {
    assert.ok(c.kit.every(id => ids.has(id)), c.id);
    assert.equal(kitWords(c.kit), c.label, `${c.id} se relit`);
  }
  assert.ok(!KIT_CHOICES[0].kit.includes("halteres"));
  assert.equal(kitWords([]), "Rien de spécial");
  assert.equal(kitWords(["halteres", "banc", "tapis"]), "Haltères, Banc");
});

test("Remplacer : « Pas le matériel » sans profil met le sans-matériel en tête ; avec le matériel noté, seulement le faisable ; « Trop difficile » propose le même mouvement plus facile", () => {
  const w = worldWith(TEMPLATES[0]);
  const p = E.todayFor(w, "nadia", NOW);
  const it = /** @type {any} */ (p.items.find(x => x.exerciseId === "squat-goblet") || planItem("squat-goblet"));
  const me = w.clients[0];
  const a = replaceChoices(it, me, p, "materiel");
  assert.equal(a.kit, null);
  assert.ok(a.others.length > 0);
  const gear = (/** @type {any} */ e) => e.equipment.filter((/** @type {string} */ x) => x !== "tapis" && x !== "chaise").length;
  assert.equal(gear(a.others[0]), 0, `d'abord sans matériel (${a.others[0].id})`);
  for (let i = 1; i < a.others.length; i++) assert.ok(gear(a.others[i - 1]) <= gear(a.others[i]), "le moins de matériel d'abord");
  const kit = KIT_CHOICES[0].kit;
  const b = replaceChoices(it, { ...me, equipment: kit }, p, "materiel");
  for (const e of [...b.coachAlts, ...b.others]) assert.ok(isFeasible(e.id, kit), `${e.id} se fait avec « Rien de spécial »`);
  const c = replaceChoices(it, me, p, "dur");
  assert.deepEqual(c.easier.map(e => e.id), ["squat-pdc", "assis-debout"]);
  assert.deepEqual(c.others, [], "pas d'autres idées, souvent plus dures");
});

test("semaine : un jour sans séance est « Pas faite » en gris, jamais une croix ; arrêtée ou restée ouverte n'est pas « Faite »", () => {
  const missed = dayStatus({ status: "manquee" });
  assert.deepEqual(missed, { icon: "circle-dot", word: "Pas faite", tone: "rest" });
  assert.equal(dayStatus({ status: "faite" }).word, "Faite");
  assert.equal(dayStatus({ status: "faite", abandoned: true }).word, "Arrêtée");
  assert.equal(dayStatus({ status: "faite", unfinished: true }).word, "Pas finie");
  assert.equal(dayStatus({ status: "aujourdhui", inProgress: true }).word, "En cours");
  assert.equal(dayStatus({ status: "manquee", sick: true }).word, "Malade");
  assert.equal(dayStatus({ status: "inconnu" }).word, "Repos");
});

test("historique : la durée est le temps actif, une séance restée ouverte un jour passé est « pas terminée »", () => {
  const start = tsAt("2026-12-18", 8, 0, TZ);
  /** @type {any} */
  const log = { id: "l1", name: "Séance A", status: "faite", startedAt: start, endedAt: start + 9 * 3_600_000,
    sets: [{ at: start + 10 * 60_000, reps: 10 }, { at: start + 9 * 3_600_000 - 5 * 60_000, reps: 10 }] };
  const [h] = E.sessionList({ "2026-12-18": /** @type {any} */ ({ sessions: [log] }) }, 5);
  assert.equal(h.minutes, 35, "10 min + 20 min de pause comptée + 5 min, pas 9 h");
  assert.equal(histLine(h, TODAY), "Vendredi dernier · 35 min · 2 séries");
  /** @type {any} */
  const open = { ...log, id: "l2", status: "en_cours", endedAt: undefined };
  const [o] = E.sessionList({ "2026-12-18": /** @type {any} */ ({ sessions: [open] }) }, 5);
  assert.equal(histLine(o, TODAY), "Vendredi dernier · pas terminée · 2 séries");
  const [t] = E.sessionList({ [TODAY]: /** @type {any} */ ({ sessions: [{ ...open, id: "l3" }] }) }, 5);
  assert.equal(histLine(t, TODAY), "Aujourd'hui · en cours · 2 séries");
});
