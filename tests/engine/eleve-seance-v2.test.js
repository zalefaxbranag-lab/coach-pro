// @ts-check
// Élève novice, niveau Essentiel, genou à ménager (lot « eleve-seance », 2e passe) : une protection santé ne saute
// jamais d'un toucher et une annulation ne réécrit jamais des séries faites (EN-01) ; la séance prudente dit ce
// qu'elle fait vraiment (EN-04) ; une seule échelle de mots pour l'effort ressenti (EN-05) ; des mots simples pour la
// forme du jour (EN-10) ; un remplaçant sans matériel pour un débutant (EN-11).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { getExercise, isFeasible, isEasy } from "../../src/domain/exercises.js";
import { HEALTH_RULE, zoneSafeAlternative, alternativeFor } from "../../src/engine/session.js";
import { calibrageWhy } from "../../src/engine/progression.js";
import { readinessMode, AVERAGE_FORM, prudentWhy } from "../../src/engine/readiness.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Decision} Decision */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const DAY = "2026-12-07"; // un lundi
/** @param {string|undefined} id */
const KNEE = id => !!id && !!getExercise(id) && /** @type {any} */ (getExercise(id)).zones.includes("genou");

/**
 * Emma, niveau Essentiel (ou un autre niveau), programme « Full body débutant » le lundi, le mercredi et le vendredi,
 * genou à ménager par défaut, matériel jamais noté (« Je ne sais pas »).
 * @param {{ level?: string, zones?: string[] }} [o]
 */
function world(o = {}) {
  const t = T(DAY, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Emma", level: o.level || "essentiel", timezone: TZ, id: "emma", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "emma");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  for (const z of o.zones || ["genou"]) w = E.addZone(w, { clientId: "emma", zone: z }, t);
  return E.syncWorld(w, T(DAY, 10));
}
/** @param {World} w */
const subDecisions = w => w.decisions.filter(d => d.clientId === "emma" && (d.kind === "exercice_remplace" || d.kind === "exercice_retire"));
/** @param {World} w @param {string} day */
const logOf = (w, day) => /** @type {any} */ (E.daysOf(w, "emma")[day]).sessions[0];

/* ---------------- EN-01 : une protection santé ne s'annule pas d'un toucher ---------------- */

test("EN-01 genou à ménager : les remplacements du départ sont des adaptations de sécurité, jamais annulables (élève ni coach)", () => {
  const w = E.startSession(world(), { clientId: "emma" }, T(DAY, 18));
  const decs = subDecisions(w);
  assert.ok(decs.length >= 2, `${decs.length} remplacements`);
  const goblet = decs.find(d => d.data.from === "squat-goblet");
  assert.ok(goblet, "le squat goblet est remplacé");
  for (const d of decs) {
    assert.equal(d.data.safety, "zone", d.title);
    assert.equal(d.rule, HEALTH_RULE);
    assert.equal(E.isSafetyAdaptation(d), true, d.title);
    assert.equal(E.canUndo(w, d, T(DAY, 18, 1)), false, `élève : ${d.title}`);
    assert.equal(E.canUndo(w, d, T(DAY, 18, 1), "coach"), false, `coach : ${d.title}`);
    assert.equal(E.undoDecision(w, { decisionId: d.id, by: "eleve" }, T(DAY, 18, 1)), w, `le moteur refuse (élève) : ${d.title}`);
    assert.equal(E.undoDecision(w, { decisionId: d.id, by: "coach" }, T(DAY, 18, 1)), w, `le moteur refuse (coach) : ${d.title}`);
  }
  assert.ok(E.receiptsFor(w, "emma", T(DAY, 18, 2)).every(r => !r.canUndo), "aucun reçu n'a de bouton");
  const plan = E.todayFor(w, "emma", T(DAY, 18, 2));
  assert.ok(plan);
  assert.deepEqual(plan.items.filter(i => KNEE(i.exerciseId)).map(i => i.name), [], "rien sur le genou");
});

test("EN-01 les décisions écrites avant `safety` se lisent à leur règle (zone, douleur)", () => {
  /** @param {Partial<Decision>} x */
  const dec = x => /** @type {Decision} */ ({ id: "d", clientId: "emma", at: 0, family: "logistique", kind: "exercice_remplace", title: "A → B", why: "", rule: "", status: "appliquee", engine: "", data: { from: "squat-goblet", to: "hip-thrust" }, ...x });
  assert.equal(E.isSafetyAdaptation(dec({ rule: HEALTH_RULE })), true);
  assert.equal(E.isSafetyAdaptation(dec({ rule: "Douleur au-dessus de 4/10 (seuil de Léa) : exercice remplacé." })), true);
  assert.equal(E.isSafetyAdaptation(dec({ data: { zone: "genou" } })), true);
  assert.equal(E.isSafetyAdaptation(dec({ rule: "Choix de l'élève." })), false);
  assert.equal(E.isSafetyAdaptation(dec({ kind: "seance_decalee", rule: HEALTH_RULE })), false, "seulement les exercices");
});

test("EN-01 douleur en pleine séance : le remplacement protège, il ne s'annule pas", () => {
  let w = E.startSession(world({ zones: [] }), { clientId: "emma" }, T(DAY, 18));
  w = E.reportPain(w, { clientId: "emma", zone: "genou", score: 5 }, T(DAY, 18, 3));
  const decs = subDecisions(w);
  assert.ok(decs.length >= 1);
  for (const d of decs) {
    assert.equal(d.data.safety, "douleur", d.title);
    assert.equal(E.canUndo(w, d, T(DAY, 18, 4)), false, d.title);
    assert.equal(E.undoDecision(w, { decisionId: d.id, by: "eleve" }, T(DAY, 18, 4)), w);
  }
});

test("EN-01 remplacement choisi par l'élève : annulable tant que rien n'est noté dessus, jamais après", () => {
  let w = E.startSession(world({ zones: [] }), { clientId: "emma" }, T(DAY, 18));
  const plan = E.todayFor(w, "emma", T(DAY, 18, 1));
  const push = plan?.items.find(i => i.exerciseId === "pompes-inclinees");
  assert.ok(push, "pompes mains surélevées au programme");
  w = E.substituteItem(w, { clientId: "emma", itemId: push.itemId, toExerciseId: "pompes-genoux" }, T(DAY, 18, 2));
  const d = subDecisions(w).find(x => x.data.itemId === push.itemId);
  assert.ok(d && !E.isSafetyAdaptation(d));
  assert.equal(E.canUndo(w, d, T(DAY, 18, 3)), true, "rien de noté : on peut revenir en arrière");
  // Une série sur le remplaçant : l'annuler rangerait cette série sous « Pompes mains surélevées ».
  const done = E.logSet(w, { clientId: "emma", itemId: push.itemId, reps: 8, feel: "correct" }, T(DAY, 18, 5));
  assert.equal(E.doneOnReplacement(done, d), 1);
  assert.equal(E.canUndo(done, d, T(DAY, 18, 6)), false);
  assert.equal(E.undoDecision(done, { decisionId: d.id, by: "eleve" }, T(DAY, 18, 6)), done, "le moteur refuse");
  assert.equal(E.undoDecision(done, { decisionId: d.id, by: "coach" }, T(DAY, 18, 6)), done, "le coach non plus");
  const after = E.todayFor(done, "emma", T(DAY, 18, 7));
  const it = after?.items.find(i => i.itemId === push.itemId);
  assert.deepEqual([it?.exerciseId, it?.done], ["pompes-genoux", 1], "la série reste sur l'exercice fait");
  // Sans série : l'annulation remet l'exercice prévu.
  const undone = E.undoDecision(w, { decisionId: d.id, by: "eleve" }, T(DAY, 18, 3));
  assert.notEqual(undone, w);
  assert.equal(E.todayFor(undone, "emma", T(DAY, 18, 4))?.items.find(i => i.itemId === push.itemId)?.exerciseId, "pompes-inclinees");
});

test("EN-01 remplacer à la main la variante du genou, puis annuler : la variante revient, jamais le squat", () => {
  let w = E.startSession(world(), { clientId: "emma" }, T(DAY, 18));
  const plan = E.todayFor(w, "emma", T(DAY, 18, 1));
  const it = plan?.items.find(i => i.sub && i.sub.from === "squat-goblet");
  assert.ok(it && it.exerciseId && !KNEE(it.exerciseId), "variante du squat goblet");
  const safe = it.exerciseId;
  w = E.substituteItem(w, { clientId: "emma", itemId: it.itemId, toExerciseId: "abduction-allongee" }, T(DAY, 18, 2));
  const manual = subDecisions(w).find(d => d.data.itemId === it.itemId && d.data.to === "abduction-allongee");
  assert.ok(manual && E.canUndo(w, manual, T(DAY, 18, 3)));
  assert.equal(manual.data.prev?.to, safe, "la décision garde la variante qu'elle remplace");
  const undone = E.undoDecision(w, { decisionId: manual.id, by: "eleve" }, T(DAY, 18, 3));
  const back = E.todayFor(undone, "emma", T(DAY, 18, 4))?.items.find(x => x.itemId === it.itemId);
  assert.equal(back?.exerciseId, safe, "la variante pour le genou revient");
  assert.ok(!KNEE(back?.exerciseId));
});

test("Deux remplacements à la main du même exercice : seul le dernier s'annule, et toujours dans l'ordre", () => {
  let w = E.startSession(world(), { clientId: "emma" }, T(DAY, 18));
  const it = E.todayFor(w, "emma", T(DAY, 18, 1))?.items.find(i => i.sub && i.sub.from === "squat-goblet");
  assert.ok(it && it.exerciseId);
  const safe = it.exerciseId;
  const taken = new Set(E.todayFor(w, "emma", T(DAY, 18, 1))?.items.map(i => i.exerciseId));
  const [y, z] = ["pont-fessier", "hip-thrust", "pont-fessier-une-jambe", "abduction-allongee", "superman"].filter(x => x !== safe && !taken.has(x) && !KNEE(x));
  w = E.substituteItem(w, { clientId: "emma", itemId: it.itemId, toExerciseId: y }, T(DAY, 18, 2));
  w = E.substituteItem(w, { clientId: "emma", itemId: it.itemId, toExerciseId: z }, T(DAY, 18, 3));
  const d2 = /** @type {Decision} */ (subDecisions(w).find(d => d.data.itemId === it.itemId && d.data.to === y));
  const d3 = /** @type {Decision} */ (subDecisions(w).find(d => d.data.itemId === it.itemId && d.data.to === z));
  const now = T(DAY, 18, 4);
  const cur = (/** @type {World} */ x) => E.todayFor(x, "emma", now)?.items.find(i => i.itemId === it.itemId)?.exerciseId;
  assert.equal(cur(w), z);
  // L'ancien choix n'est plus en vigueur : « Annuler » n'est pas proposé, et le moteur refuse.
  assert.equal(E.isSupersededReplacement(w, d2), true);
  assert.equal(E.canUndo(w, d2, now), false);
  assert.equal(E.undoDecision(w, { decisionId: d2.id, by: "eleve" }, now), w);
  assert.equal(E.receiptsFor(w, "emma", now).filter(r => r.canUndo && r.decision.data.itemId === it.itemId).length, 1, "un seul « Annuler » pour cet exercice");
  // Dans l'ordre : le dernier remet le précédent, puis le précédent remet la variante pour le genou.
  w = E.undoDecision(w, { decisionId: d3.id, by: "eleve" }, now);
  assert.equal(cur(w), y);
  const dec = (/** @type {World} */ x, /** @type {string} */ id) => /** @type {Decision} */ (x.decisions.find(d => d.id === id));
  assert.equal(E.canUndo(w, dec(w, d2.id), now), true);
  w = E.undoDecision(w, { decisionId: d2.id, by: "eleve" }, now);
  assert.equal(cur(w), safe, "les deux choix annulés : la variante du genou, jamais le squat");
  assert.deepEqual([dec(w, d2.id).status, dec(w, d3.id).status], ["annulee", "annulee"]);
});

test("Séries notées sur le dernier remplaçant : aucun remplacement de cet exercice ne s'annule (ni le dernier, ni l'ancien)", () => {
  let w = E.startSession(world({ zones: [], level: "complet" }), { clientId: "emma" }, T(DAY, 18));
  const it = E.todayFor(w, "emma", T(DAY, 18, 1))?.items.find(i => i.exerciseId === "squat-goblet");
  assert.ok(it);
  w = E.substituteItem(w, { clientId: "emma", itemId: it.itemId, toExerciseId: "squat-pdc" }, T(DAY, 18, 2));
  w = E.substituteItem(w, { clientId: "emma", itemId: it.itemId, toExerciseId: "fentes-arriere" }, T(DAY, 18, 3));
  w = E.logSet(w, { clientId: "emma", itemId: it.itemId, reps: 10, kg: 0, feel: "correct" }, T(DAY, 18, 5));
  w = E.logSet(w, { clientId: "emma", itemId: it.itemId, reps: 10, kg: 0, feel: "correct" }, T(DAY, 18, 7));
  const now = T(DAY, 18, 8);
  for (const d of subDecisions(w).filter(x => x.data.itemId === it.itemId)) {
    assert.equal(E.canUndo(w, d, now), false, d.title);
    assert.equal(E.undoDecision(w, { decisionId: d.id, by: "eleve" }, now), w, d.title);
  }
  const after = E.todayFor(w, "emma", now)?.items.find(i => i.itemId === it.itemId);
  assert.deepEqual([after?.exerciseId, after?.done], ["fentes-arriere", 2], "les séries restent sur l'exercice fait");
});

/* ---------------- EN-04 : la séance prudente dit ce qu'elle fait ---------------- */

test("EN-04 version découverte en séance prudente : 2 séries gardées, dit tel quel, et jamais « prends un peu plus »", () => {
  const w = E.saveReadiness(world({ zones: [] }), { clientId: "emma", sleep: 2, energy: 2, pain: { zone: "genou", score: 5 } }, T(DAY, 17));
  const plan = E.todayFor(w, "emma", T(DAY, 17, 1));
  assert.ok(plan && plan.express && plan.discovery);
  assert.equal(plan.mode, "prudente");
  const main = plan.items.filter(i => i.blockType !== "mobilite");
  assert.ok(main.length === 3 && main.every(i => i.sets.length === 2), main.map(i => `${i.name} ${i.sets.length}`).join(", "));
  assert.equal(plan.modeWhy, "Douleur au genou (5/10) : séance prudente. On garde 2 séries par exercice, sans ajouter de poids, et les exercices qui sollicitent le genou sont remplacés.");
  assert.doesNotMatch(plan.modeWhy, /une série de moins/);
  for (const i of plan.items) assert.doesNotMatch(i.target.why || "", /prends un peu plus|monte|ajoute/i, i.name);
  const cal = plan.items.find(i => i.target.kind === "calibrage");
  assert.ok(cal, "un premier poids à choisir");
  assert.match(cal.target.why, /Garde ce poids pour toutes tes séries aujourd'hui\./);
  // Séance entière prudente : une série de moins, comme avant.
  const whole = E.todayFor(w, "emma", T(DAY, 17, 1), { sessionId: /** @type {string} */ (E.agendaFor(w, "emma", T(DAY, 17))?.today.sessionId) });
  assert.ok(whole && !whole.express);
  assert.match(whole.modeWhy, /Une série de moins/);
});

test("EN-04 textes : séance prudente et premier poids un jour sans hausse", () => {
  assert.equal(prudentWhy("genou", 5), "Douleur au genou (5/10) : séance prudente. Une série de moins, et les exercices qui sollicitent le genou sont remplacés.");
  assert.match(prudentWhy("epaule", 4, 1), /On garde une série par exercice, sans ajouter de poids/);
  assert.match(prudentWhy("epaule", 4, 0), /On garde tes séries, sans ajouter de poids/);
  const goblet = getExercise("squat-goblet");
  assert.match(calibrageWhy(goblet, "essentiel"), /prends un peu plus à la série suivante/);
  assert.doesNotMatch(calibrageWhy(goblet, "essentiel", true), /prends un peu plus/);
  assert.match(calibrageWhy(goblet, "essentiel", true), /Garde ce poids pour toutes tes séries aujourd'hui/);
  assert.doesNotMatch(calibrageWhy(goblet, "complet", true), /dures/, "hors Essentiel aussi : pas de charge dure un jour prudent");
});

/* ---------------- EN-05 : une seule échelle de mots pour l'effort ---------------- */

test("EN-05 effort ressenti : cinq mots, le mot touché se relit tel quel", () => {
  assert.deepEqual(E.EFFORT_WORDS.map(e => [e.value, e.word]), [[2, "Très facile"], [4, "Facile"], [6, "Correct"], [8, "Dur"], [10, "À fond"]]);
  for (const e of E.EFFORT_WORDS) assert.equal(E.effortWord(e.value), e.word, `${e.value}`);
  assert.deepEqual([1, 3, 5, 7, 9].map(E.effortWord), ["Très facile", "Facile", "Correct", "Dur", "À fond"]);
  assert.equal(E.effortWord(0), "Très facile");
  assert.equal(E.effortWord(42), "À fond");
  assert.equal(E.effortWordLow(6), "correct");
  assert.equal(E.effortWordLow(10), "à fond");
});

test("EN-05 fin de séance : le fil dit le mot touché en Essentiel, le chiffre ailleurs", () => {
  /** @param {string} level @param {number} rpe */
  const finish = (level, rpe) => {
    let w = E.startSession(world({ level, zones: [] }), { clientId: "emma" }, T(DAY, 18));
    const plan = E.todayFor(w, "emma", T(DAY, 18, 1));
    const it = plan?.items.find(i => i.blockType !== "mobilite");
    assert.ok(it);
    w = E.logSet(w, { clientId: "emma", itemId: it.itemId, reps: 10, kg: it.target.kind === "calibrage" ? 4 : undefined, feel: "correct" }, T(DAY, 18, 5));
    w = E.finishSession(w, { clientId: "emma", rpe }, T(DAY, 18, 20));
    const ev = w.messages.filter(m => m.clientId === "emma" && m.from === "app" && m.kind === "evenement").pop();
    return String(ev && ev.text);
  };
  const ess = finish("essentiel", 6);
  assert.match(ess, /, effort ressenti : correct\.$/);
  assert.doesNotMatch(ess, /\/10|dur/);
  assert.match(finish("essentiel", 4), /effort ressenti : facile\./);
  assert.match(finish("complet", 7), /, effort 7\/10\.$/);
});

/* ---------------- EN-10 : forme moyenne en mots simples ---------------- */

test("EN-10 forme moyenne : « arrête chaque série quand tu pourrais encore en faire 2 ou 3 », sans jargon", () => {
  const r = readinessMode(/** @type {any} */ ({ sleep: 1, energy: 2, pain: null }), {});
  assert.equal(r.mode, "normale");
  assert.equal(r.why, AVERAGE_FORM);
  assert.match(r.why, /quand tu pourrais encore en faire 2 ou 3/);
  assert.doesNotMatch(r.why, /mouvements avant de ne plus pouvoir|échec|RIR|réserve/);
});

/* ---------------- EN-11 : un remplaçant sans matériel pour un débutant ---------------- */

test("EN-11 version découverte, Essentiel, genou à ménager, matériel inconnu : pont fessier au sol, rien sur le genou", () => {
  const w = world();
  const plan = E.todayFor(w, "emma", T(DAY, 10));
  assert.ok(plan && plan.discovery);
  const goblet = plan.substitutions.find(s => s.from === "squat-goblet");
  assert.equal(goblet?.to, "pont-fessier", "l'exercice principal prend le pont fessier, pas l'échauffement");
  assert.equal(goblet?.rule, HEALTH_RULE);
  const ids = plan.items.map(i => i.exerciseId);
  assert.deepEqual(ids.filter(KNEE), [], "rien qui sollicite le genou");
  assert.ok(!ids.includes("hip-thrust"), "pas de hip thrust (barre, banc) pour une débutante sans matériel connu");
  for (const s of plan.substitutions) assert.ok(s.to && isFeasible(s.to, []), `${s.from} → ${s.to} : faisable sans matériel`);
  assert.equal(new Set(ids).size, ids.length, "jamais deux fois le même exercice");
  // Avec une douleur au genou ce jour-là : même choix, toujours sans matériel.
  const sore = E.saveReadiness(w, { clientId: "emma", sleep: 2, energy: 2, pain: { zone: "genou", score: 5 } }, T(DAY, 17));
  const p2 = E.todayFor(sore, "emma", T(DAY, 17, 1));
  assert.ok(p2);
  assert.equal(p2.substitutions.find(s => s.from === "squat-goblet")?.to, "pont-fessier");
  assert.deepEqual(p2.items.map(i => i.exerciseId).filter(KNEE), []);
  assert.ok(p2.substitutions.every(s => s.to && isFeasible(s.to, [])), p2.substitutions.map(s => s.to).join(", "));
});

test("EN-11 séance entière et douleur en séance : toujours sûr pour le genou, sans matériel d'abord en Essentiel", () => {
  const w = world();
  const sid = /** @type {string} */ (E.agendaFor(w, "emma", T(DAY, 10))?.today.sessionId);
  const whole = E.todayFor(w, "emma", T(DAY, 10), { sessionId: sid });
  assert.ok(whole && !whole.express);
  assert.deepEqual(whole.items.map(i => i.exerciseId).filter(KNEE), []);
  assert.ok(whole.substitutions.every(s => s.to && isFeasible(s.to, [])), whole.substitutions.map(s => `${s.from} → ${s.to}`).join(", "));
  // Douleur en pleine séance, sans zone notée : le remplaçant se fait sans matériel.
  let live = E.startSession(world({ zones: [] }), { clientId: "emma" }, T(DAY, 18));
  live = E.reportPain(live, { clientId: "emma", zone: "genou", score: 5 }, T(DAY, 18, 1));
  const now = E.todayFor(live, "emma", T(DAY, 18, 2));
  assert.ok(now);
  const subs = now.items.filter(i => i.sub);
  assert.ok(subs.length >= 1);
  for (const i of subs) assert.ok(!KNEE(i.exerciseId) && isFeasible(/** @type {string} */ (i.exerciseId), []), `${i.sub?.from} → ${i.exerciseId}`);
});

test("EN-11 hors Essentiel ou matériel connu : le choix habituel ; le hip thrust dit qu'il se fait au sol, sans barre", () => {
  const item = /** @type {any} */ ({ id: "i", name: "Squat goblet", exerciseId: "squat-goblet", alternatives: ["hip-thrust"] });
  const taken = new Set(["pont-fessier"]);
  assert.equal(zoneSafeAlternative(item, ["genou"], null, taken)?.ex.id, "hip-thrust", "l'alternative du coach d'abord");
  const bare = zoneSafeAlternative(item, ["genou"], null, taken, { bare: true });
  assert.ok(bare && isFeasible(bare.ex.id, []) && !KNEE(bare.ex.id), String(bare && bare.ex.id));
  assert.equal(zoneSafeAlternative(item, ["genou"], ["barre", "banc", "tapis"], taken, { bare: true })?.ex.id, "hip-thrust", "matériel connu : la règle du matériel");
  const plain = { id: "j", name: "Squat goblet", exerciseId: "squat-goblet" };
  const usual = alternativeFor(/** @type {any} */ (plain), ["genou"], taken);
  assert.equal(usual?.ex.id, "hip-thrust");
  const novice = alternativeFor(/** @type {any} */ (plain), ["genou"], taken, { bare: true });
  assert.ok(novice && isFeasible(novice.ex.id, []) && !KNEE(novice.ex.id), String(novice && novice.ex.id));
  const ht = getExercise("hip-thrust");
  assert.match(calibrageWhy(ht, "essentiel"), /Pas de barre \? Fais-le au sol, sans poids\.$/);
  assert.doesNotMatch(calibrageWhy(getExercise("rowing-barre"), "essentiel"), /au sol/);
});

test("EN-11 la séance commencée garde la variante choisie avant le départ", () => {
  const w = world();
  const before = E.todayFor(w, "emma", T(DAY, 17));
  const live = E.startSession(w, { clientId: "emma" }, T(DAY, 18));
  const during = E.todayFor(live, "emma", T(DAY, 18, 1));
  assert.deepEqual(during?.items.map(i => i.exerciseId), before?.items.map(i => i.exerciseId));
  assert.ok(logOf(live, DAY).subs.some((/** @type {any} */ s) => s.from === "squat-goblet" && s.to === "pont-fessier"));
});

test("Échauffement avec un genou à ménager : un remplaçant simple et sans matériel, jamais un renforcement plus dur", () => {
  const w = world();
  const plan = E.todayFor(w, "emma", T(DAY, 10));
  assert.ok(plan && plan.discovery);
  const warm = plan.items.filter(i => i.blockType === "mobilite");
  assert.ok(warm.length >= 2, "l'échauffement est gardé");
  const squat = plan.substitutions.find(s => s.from === "squat-pdc");
  assert.ok(squat, "le squat de l'échauffement est remplacé");
  assert.notEqual(squat.to, "pont-fessier-une-jambe", "pas un pont fessier sur une jambe pour se dérouiller");
  const e = /** @type {any} */ (getExercise(squat.to));
  assert.ok(e && !e.zones.includes("genou") && isFeasible(e.id, []), `${squat.to}`);
  assert.ok(isEasy(e.id), `${e.id} : un exercice simple`);
  // Même règle pour une séance entière (bloc de mobilité du début), et sans rien de libre : une mobilité douce.
  const sid = /** @type {string} */ (E.agendaFor(w, "emma", T(DAY, 10))?.today.sessionId);
  const whole = E.todayFor(w, "emma", T(DAY, 10), { sessionId: sid });
  assert.ok(whole);
  const s2 = whole.substitutions.find(s => s.from === "squat-pdc");
  assert.ok(s2 && s2.to !== "pont-fessier-une-jambe", String(s2 && s2.to));
  const item = /** @type {any} */ ({ id: "w", name: "Squat poids du corps", exerciseId: "squat-pdc" });
  const all = new Set(["pont-fessier", "abduction-allongee"]);
  const soft = zoneSafeAlternative(item, ["genou", "hanche"], null, all, { gentle: true });
  assert.ok(soft && soft.soft, `mobilité douce : ${soft && soft.ex.id}`);
});

test("Même séance refaite le jour même : elle repart de zéro, rien de la première ne devient une adaptation de douleur", () => {
  let w = world({ level: "complet", zones: [] });
  w = E.updateClient(w, { clientId: "emma", equipment: ["tapis"] }, T(DAY, 10));
  w = E.startSession(w, { clientId: "emma" }, T(DAY, 10, 5));
  const first = logOf(w, DAY);
  assert.ok(first.subs.length >= 1, "matériel : au moins un remplacement d'office");
  // Un remplacement à la main pendant la première séance : il reste à elle.
  const pl = E.todayFor(w, "emma", T(DAY, 10, 6));
  const it = /** @type {any} */ (pl.items.find(i => i.sets.length && i.unit === "reps" && !first.subs.some(/** @param {any} s */ s => s.itemId === i.itemId)));
  assert.ok(it, "un exercice sans remplacement");
  w = E.logSet(w, { clientId: "emma", itemId: it.itemId, reps: 8, kg: 10 }, T(DAY, 10, 10));
  w = E.finishSession(w, { clientId: "emma", rpe: 6 }, T(DAY, 11));
  w = E.startSession(w, { clientId: "emma", sessionId: first.sessionId }, T(DAY, 18));
  const second = /** @type {any} */ (E.daysOf(w, "emma")[DAY]).sessions[1];
  assert.ok(second && second.status === "en_cours", "la deuxième séance est commencée");
  assert.equal(second.sessionId, first.sessionId);
  assert.deepEqual(second.sets, [], "aucune série reprise");
  assert.deepEqual(second.subs.map(/** @param {any} s */ s => `${s.itemId}:${s.to}`).sort(), first.subs.map(/** @param {any} s */ s => `${s.itemId}:${s.to}`).sort(), "les mêmes variantes faisables, recalculées");
  const decs = subDecisions(w).filter(d => d.data.logId === second.id);
  assert.equal(decs.length, second.subs.length);
  for (const d of decs) {
    assert.equal(d.data.safety, undefined, `${d.title} : pas une adaptation de douleur`);
    assert.equal(E.isSafetyAdaptation(d), false, d.title);
    assert.equal(E.canUndo(w, d, T(DAY, 18, 1)), true, d.title);
  }
});
