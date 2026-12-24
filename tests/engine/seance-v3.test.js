// @ts-check
// Lot « seance » (3e passe) : une seule règle pour compter une séance (NE-06, NE-07, NC-06) — les blocs d'échauffement
// et de mobilité ne sont ni des exercices ni des séries de travail, ils se disent à part (« 3 exercices +
// échauffement », « 6 séries + échauffement », « 5 exercices + mobilité ») ; et l'appui sur les genoux quand le genou
// est à ménager (NE-13).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { zoneSafeAlternative, alternativeFor, equipmentAlternative } from "../../src/engine/session.js";
import { onKnees, KNEELING } from "../../src/domain/exercises.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { exerciseCount, progressWords, workSetsOf, replaceChoices } from "../../src/views/student/session-plan.js";
import { shortCount } from "../../src/views/student/session.js";
import { keptWords } from "../../src/views/student/session-sheets.js";
import { histLine } from "../../src/views/student/sessions.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const DAY = "2026-12-07"; // un lundi
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/** Emma, « Full body débutant », lundi, mercredi, vendredi. @param {string[]} [zones] @param {string} [level] */
function world(zones = [], level = "essentiel") {
  const t = T(DAY, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Emma", level: /** @type {any} */ (level), timezone: TZ, id: "emma", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "emma");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  for (const z of zones) w = E.addZone(w, { clientId: "emma", zone: z }, t);
  return E.syncWorld(w, T(DAY, 10));
}

/** Note toutes les séries prévues de ces lignes. @param {World} w @param {E.TodayPlan["items"]} items @param {number} at */
function logAll(w, items, at) {
  let k = 0;
  for (const it of items) for (let s = 0; s < it.sets.length; s++) w = E.logSet(w, { clientId: "emma", itemId: it.itemId, reps: 10, feel: "correct" }, at + 60000 * k++);
  return w;
}
const isWarm = (/** @type {{ blockType: string }} */ it) => E.isWarmBlock(it.blockType);
const logOf = (/** @type {World} */ w) => /** @type {any} */ (E.daysOf(w, "emma")[DAY]).sessions[0];

test("NE-06 découverte : 3 exercices + échauffement, 6 séries + échauffement partout (fin, fil, historique, Progrès, coach)", () => {
  const w = world();
  const plan = E.todayFor(w, "emma", T(DAY, 10));
  assert.ok(plan && plan.discovery && plan.express);
  // Prévu : les mêmes mots pour l'élève (Aujourd'hui, aperçu) et pour le coach (fiche, file).
  assert.equal(E.planWords(plan), "3 exercices + échauffement");
  assert.equal(shortCount(plan), E.planWords(plan));
  assert.equal(plan.setsPlanned, 6, "3 exercices de deux séries, sans l'échauffement");
  // Toute la séance : l'échauffement (3 mouvements), puis 3 × 2 séries.
  let live = E.startSession(w, { clientId: "emma" }, T(DAY, 18));
  const p0 = E.todayFor(live, "emma", T(DAY, 18, 1));
  assert.ok(p0);
  live = logAll(live, p0.items.filter(isWarm), T(DAY, 18, 2));
  // Pendant l'échauffement : rien de « fait » côté séries de travail.
  const during = E.sessionInProgress(live, "emma", T(DAY, 18, 6));
  assert.ok(during);
  assert.deepEqual([during.setsDone, during.setsPlanned, during.warmDone], [0, 6, 3]);
  assert.equal(E.liveWords(during).text, "0 série sur 6");
  live = logAll(live, p0.items.filter(it => !isWarm(it)), T(DAY, 18, 10));
  const log = logOf(live);
  assert.equal(log.sets.length, 9, "9 lignes notées en tout");
  assert.deepEqual(E.setCounts(log), { work: 6, warm: 3 });
  assert.equal(log.warm.length, 3, "les lignes de l'échauffement sont gardées dans la séance notée");
  assert.equal(E.setsWords(E.setCounts(log), E.warmWord(log)), "6 séries + échauffement");
  const p1 = E.todayFor(live, "emma", T(DAY, 18, 30));
  assert.ok(p1);
  assert.deepEqual([p1.setsDone, p1.setsPlanned], [6, 6]);
  assert.deepEqual(workSetsOf(p1, log.sets), { done: 6, planned: 6 }, "tuile « Séries » de la fin de séance");
  assert.deepEqual([exerciseCount(p1).touched, exerciseCount(p1).total], [3, 3], "tuile « Exercices »");
  // Fil (le coach le lit), historique (l'échauffement y est dans le détail), Progrès : le même nombre.
  const fin = E.finishSession(live, { clientId: "emma", rpe: 5 }, T(DAY, 18, 40));
  assert.match(/** @type {string} */ (fin.messages[fin.messages.length - 1].text), /^Séance faite : Séance A, 6 séries \+ échauffement en \d+ min/);
  const [h] = E.sessionList(E.daysOf(fin, "emma"), 5);
  assert.deepEqual([h.sets, h.warm], [6, 3]);
  assert.match(histLine(h, DAY), /· 6 séries$/);
  const c = E.clientOf(fin, "emma");
  assert.ok(c);
  assert.equal(E.metrics(c, E.daysOf(fin, "emma"), DAY, DAY, { program: E.programFor(fin, "emma"), today: DAY }).sets, 6);
  assert.deepEqual(E.logSetCounts(fin, "emma", logOf(fin)), { work: 6, warm: 3 });
});

test("NE-07 séance entière (Séance B) : 5 exercices + mobilité ; « mobilité », puis « exercice 1 sur 5 » ; Complet : « série 1 sur 14 »", () => {
  const w = world();
  const program = E.programFor(w, "emma");
  assert.ok(program);
  const b = program.sessions[1];
  assert.deepEqual(E.sessionCounts(b), { exercises: 5, warm: "mobilité" }, "Séances, fiche du coach");
  assert.equal(E.exercisesWords(E.sessionCounts(b)), "5 exercices + mobilité");
  const whole = E.todayFor(w, "emma", T(DAY, 10), { sessionId: b.id });
  assert.ok(whole && !whole.express);
  assert.equal(E.planWords(whole), "5 exercices + mobilité");
  assert.equal(shortCount(whole), "5 exercices + mobilité", "aperçu, Aujourd'hui : le même compte que Séances");
  const work = whole.items.filter(it => !isWarm(it)).reduce((t, it) => t + it.sets.length, 0);
  assert.equal(whole.setsPlanned, work, "séries prévues : sans la mobilité");
  // Essentiel : la mobilité se dit « mobilité », jamais « exercice 1 sur 8 » ; puis le premier vrai exercice est le 1er.
  assert.equal(progressWords(whole, 0, true).text, "mobilité");
  assert.equal(progressWords(whole, 0, true, { warmup: true }).text, "mobilité");
  assert.equal(progressWords(whole, 0, true, { warmup: false }).text, "exercice 1 sur 5");
  const main = whole.items.filter(it => !isWarm(it));
  assert.equal(progressWords(whole, 0, true, { warmup: false, at: main[3].itemId }).text, "exercice 4 sur 5");
  // La mobilité faite, puis une série du premier exercice : la carte d'Aujourd'hui dit l'exercice, pas la mobilité.
  let live = E.startSession(w, { clientId: "emma", sessionId: b.id }, T(DAY, 18));
  const p0 = E.todayFor(live, "emma", T(DAY, 18, 1));
  assert.ok(p0);
  live = logAll(live, p0.items.filter(isWarm), T(DAY, 18, 2));
  live = E.logSet(live, { clientId: "emma", itemId: main[0].itemId, reps: 10, feel: "correct" }, T(DAY, 18, 10));
  const p1 = E.todayFor(live, "emma", T(DAY, 18, 11));
  assert.ok(p1);
  assert.equal(p1.setsDone, 1, "une série de travail, la mobilité à part");
  assert.equal(progressWords(p1, p1.setsDone, true).text, "exercice 1 sur 5");
  // Niveau Complet (démo Julie) : on garde le compte par série, sans la mobilité.
  const wc = world([], "complet");
  const pc = E.todayFor(wc, "emma", T(DAY, 10), { sessionId: b.id });
  assert.ok(pc);
  assert.equal(pc.setsPlanned, 14);
  assert.equal(progressWords(pc, 0, false).text, "mobilité");
  assert.equal(progressWords(pc, 0, false, { warmup: false }).text, "série 1 sur 14");
});

test("NE-06 séance arrêtée en route : l'échauffement seul n'est pas « 1 série » ; les séries de travail notées, l'échauffement à part", () => {
  const w = world();
  let live = E.startSession(w, { clientId: "emma" }, T(DAY, 18));
  const p0 = E.todayFor(live, "emma", T(DAY, 18, 1));
  assert.ok(p0);
  live = logAll(live, p0.items.filter(isWarm).slice(0, 1), T(DAY, 18, 2));
  // Un seul mouvement d'échauffement coché : « échauffement fait », jamais « 1 série ».
  assert.deepEqual(E.setCounts(logOf(live)), { work: 0, warm: 1 });
  const stop1 = E.abandonSession(live, { clientId: "emma", why: "temps" }, T(DAY, 18, 5));
  assert.equal(stop1.messages[stop1.messages.length - 1].text, "Séance arrêtée en route : Séance A, échauffement fait, aucune série notée. Raison : plus le temps.");
  assert.equal(keptWords(0, "échauffement"), "Ton échauffement reste noté");
  // Tout l'échauffement et le pont fessier (2 séries) : « 2 séries notées + échauffement ».
  live = logAll(live, p0.items.filter(isWarm).slice(1), T(DAY, 18, 6));
  const first = p0.items.find(it => !isWarm(it));
  assert.ok(first);
  live = logAll(live, [first], T(DAY, 18, 10));
  const stop2 = E.abandonSession(live, { clientId: "emma", why: "dur" }, T(DAY, 18, 20));
  assert.match(/** @type {string} */ (stop2.messages[stop2.messages.length - 1].text), /^Séance arrêtée en route : Séance A, 2 séries notées \+ échauffement\./);
  assert.equal(keptWords(2, "échauffement"), "Tes 2 séries restent notées, ton échauffement aussi");
  const [h] = E.sessionList(E.daysOf(stop2, "emma"), 5);
  assert.match(histLine(h, DAY), /arrêtée en route · .*2 séries$/);
  // Restée ouverte jusqu'au lendemain : la carte « pas terminée » compte pareil.
  const left = E.unfinishedSessions(live, "emma", T("2026-12-08", 9));
  assert.equal(left.length, 1);
  assert.deepEqual([left[0].sets, left[0].warm], [2, 3]);
});

test("NE-06 journée légère (marche et mobilité) : jamais « 0 série sur 0 » ni « exercice 1 sur 0 »", () => {
  const w = world();
  const legere = E.todayFor(w, "emma", T(DAY, 10), { mode: "legere" });
  assert.ok(legere && legere.mode === "legere");
  assert.equal(legere.setsPlanned, 0);
  assert.equal(E.planWords(legere), "marche et mobilité");
  assert.equal(progressWords(legere, 0, true).text, "mobilité");
  let live = E.startSession(w, { clientId: "emma", mode: "legere" }, T(DAY, 18));
  const p0 = E.todayFor(live, "emma", T(DAY, 18, 1));
  assert.ok(p0);
  live = E.logSet(live, { clientId: "emma", itemId: p0.items[0].itemId, reps: 10 }, T(DAY, 18, 5));
  const lv = E.sessionInProgress(live, "emma", T(DAY, 18, 6));
  assert.ok(lv);
  assert.equal(E.liveWords(lv).text, "mobilité en cours", "le coach");
  const p1 = E.todayFor(live, "emma", T(DAY, 18, 7));
  assert.ok(p1);
  const pw = progressWords(p1, p1.setsDone, true);
  assert.equal(pw.text, "mobilité");
  assert.ok(pw.value > 0 && pw.value < 1, "la barre avance avec la mobilité");
  const fin = E.finishSession(live, { clientId: "emma", rpe: 3 }, T(DAY, 18, 30));
  assert.match(/** @type {string} */ (fin.messages[fin.messages.length - 1].text), /^Séance faite : Séance A, mobilité faite en 30 min/);
});

test("NE-06 séance notée avant cette règle (sans `warm`) : retrouvée par sa séance du programme, sinon par l'exercice", () => {
  const w = world();
  let live = E.startSession(w, { clientId: "emma" }, T(DAY, 18));
  const p0 = E.todayFor(live, "emma", T(DAY, 18, 1));
  assert.ok(p0);
  live = logAll(live, p0.items, T(DAY, 18, 2));
  const log = { ...logOf(live) };
  delete log.warm;
  const program = E.programFor(live, "emma");
  assert.ok(program);
  const session = program.sessions.find(s => s.id === log.sessionId) || null;
  assert.deepEqual(E.setCounts(log, session), { work: 6, warm: 3 }, "par la séance du programme");
  // Sans séance (introuvable) : un mouvement rangé en mobilité dans la bibliothèque compte à part ; le « Squat poids du
  // corps » de l'échauffement, un renforcement, compte comme une série.
  assert.deepEqual(E.setCounts(log), { work: 7, warm: 2 });
});

test("NE-13 genou à ménager : un exercice en appui sur les genoux n'est jamais le premier choix, et le dit", () => {
  assert.ok(onKnees("pompes-genoux") && onKnees("chat-vache") && onKnees("bird-dog") && !onKnees("pompes-murales"));
  assert.ok(KNEELING.every(id => onKnees(id)));
  // « Remplacer » les pompes mains surélevées : « Pompes contre le mur » d'abord ; les pompes sur les genoux de Léa à
  // part, en dernier (« En appui sur les genoux »).
  const w = world(["genou"]);
  const plan = E.todayFor(w, "emma", T(DAY, 10));
  assert.ok(plan);
  const me = E.clientOf(w, "emma");
  assert.ok(me);
  const it = plan.items.find(i => i.exerciseId === "pompes-inclinees");
  assert.ok(it);
  for (const why of ["materiel", "machine", "dur"]) {
    const r = replaceChoices(it, me, plan, why);
    const listed = [...r.easier, ...r.coachAlts, ...r.others].map(e => e.id);
    assert.ok(!listed.some(onKnees), `${why} : ${listed.join(", ")}`);
    assert.deepEqual(r.kneeling.map(k => [k.e.id, k.byCoach]), [["pompes-genoux", true]], why);
  }
  assert.equal(replaceChoices(it, me, plan, "materiel").coachAlts[0].id, "pompes-murales");
  // Sans genou à ménager : l'ordre de Léa, inchangé.
  const w0 = world([]);
  const plan0 = E.todayFor(w0, "emma", T(DAY, 10));
  assert.ok(plan0);
  const it0 = plan0.items.find(i => i.exerciseId === "pompes-inclinees");
  const me0 = E.clientOf(w0, "emma");
  assert.ok(it0 && me0);
  const r0 = replaceChoices(it0, me0, plan0, "materiel");
  assert.equal(r0.coachAlts[0].id, "pompes-genoux");
  assert.equal(r0.kneeling.length, 0);
  // Les choix d'office du moteur : à quatre pattes (« Chat-vache ») seulement si rien d'autre ne convient.
  const hips = { id: "x", exerciseId: "mobilite-hanches", alternatives: ["fente-basse", "etirement-fessiers", "chat-vache"] };
  assert.equal(zoneSafeAlternative(/** @type {any} */ (hips), ["genou"], null, new Set(), { gentle: true })?.ex.id, "rotation-thoracique");
  assert.equal(zoneSafeAlternative(/** @type {any} */ ({ ...hips, alternatives: ["chat-vache"] }), ["hanche"], null, new Set(), { gentle: true })?.ex.id, "chat-vache", "sans genou : inchangé");
  const plank = { id: "z", exerciseId: "gainage-planche", alternatives: ["gainage-planche-genoux", "dead-bug", "bird-dog"] };
  assert.equal(alternativeFor(/** @type {any} */ (plank), ["genou"], new Set())?.ex.id, "dead-bug");
  assert.equal(alternativeFor(/** @type {any} */ (plank), [], new Set())?.ex.id, "gainage-planche-genoux", "sans genou : l'alternative de Léa");
  const bench = { id: "q", exerciseId: "developpe-couche", alternatives: ["pompes-genoux", "pompes-murales"] };
  assert.equal(equipmentAlternative(/** @type {any} */ (bench), [], new Set(), ["genou"])?.ex.id, "pompes-murales");
  assert.equal(equipmentAlternative(/** @type {any} */ (bench), [], new Set(), [])?.ex.id, "pompes-genoux");
  // La découverte d'Emma (genou à ménager) : aucun exercice à genoux ou à quatre pattes choisi d'office.
  assert.ok(!plan.substitutions.some(s => onKnees(s.to)), plan.substitutions.map(s => s.why).join(" | "));
});
