// @ts-check
// Élève novice (niveau Essentiel), côté écrans de la séance (lot « eleve-seance », 2e passe) : « Ce qui a bougé » dit
// ce que chaque bouton défait (EN-01) ; une peur n'est jamais un symptôme (EN-02) ; la séance prudente dit ce qu'elle
// fait (EN-04) ; le mot d'effort touché se relit tel quel (EN-05) ; le compteur suit la carte d'Aujourd'hui (EN-07) ;
// les mots du sport (EN-10) ; « pas pu », jamais « raté » (EN-15) ; la fin d'une séance adaptée (EN-17).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { worryOf, worried, practicalQuestion } from "../../src/views/student/thread-composer.js";
import { detectDanger } from "../../src/ai/safety.js";
import {
  rpeWord, RPE_SIMPLE, SPORT_WORDS, exerciseCount, progressWords, endModeLine, prudentWords, buildSteps, stepTitle, workSetsOf,
} from "../../src/views/student/session-plan.js";
import { shortCount } from "../../src/views/student/session.js";
import { effortWord as coachEffortWord } from "../../src/views/coach/client-today.js";
import { undoWords } from "../../src/views/student/today-parts.js";
import { firstLog } from "../../src/views/student/sessions-sheets.js";
import { SUGGESTIONS } from "../../src/views/student/assistant.js";
import { answersLocally, localCtx } from "../../src/views/student/assistant-ctx.js";
import { localAnswer } from "../../src/ai/fallback.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Decision} Decision */

const TZ = "Europe/Paris";
const DAY = "2026-12-07"; // un lundi
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/** Emma, niveau Essentiel, « Full body débutant », genou à ménager. @param {string[]} [zones] */
function world(zones = ["genou"]) {
  const t = T(DAY, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Emma", level: "essentiel", timezone: TZ, id: "emma", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "emma");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  for (const z of zones) w = E.addZone(w, { clientId: "emma", zone: z }, t);
  return E.syncWorld(w, T(DAY, 10));
}

/* ---------------- EN-02 : une peur n'est pas un symptôme ---------------- */

test("EN-02 fil : « peur de mal faire », « décevoir », « stress » → un mot rassurant ; les symptômes gardent le repère santé", () => {
  for (const t of [
    "J'ai peur de mal faire les exercices, je ne veux pas te décevoir",
    "j'ai peur de me blesser", "J'ai peur de me faire mal", "je ne veux pas me faire mal",
    "je stresse pour la séance de demain", "je suis angoissée à l'idée de mal faire", "j'ai peur de ne pas y arriver",
  ]) assert.equal(worryOf(t), "peur", t);
  // Mots d'alerte (malaise, tête qui tourne, souffle) : le repère médecin et 15 (NE-08).
  for (const t of ["je suis essoufflée", "j'ai la tête qui tourne", "je dois aller aux urgences ?", "je me sens pas bien"]) assert.equal(worryOf(t), "sante", t);
  // Une gêne, même inquiète : la réponse calme, sans le 15 (NE-08), la même lecture que l'assistant.
  for (const t of [
    "j'ai peur, j'ai mal au genou", "mon genou gonfle", "ça saigne", "ça me fait un peu mal au dos",
    "J'ai mal au genou depuis la séance 😰 c'est grave ?? je dois aller aux urgences ?", "c'est grave ?",
    "J'ai un peu mal au genou depuis la séance, c'est normal ?",
  ]) assert.equal(worryOf(t), "gene", t);
  for (const t of ["C'est pas grave", "j'ai du mal à suivre", "j'ai mal dormi", "pas mal la séance !", "Super séance !", "Merci Léa"]) {
    assert.equal(worryOf(t), null, t);
  }
  // Un signe grave, même avec « peur » dans la phrase : l'alerte (écran d'arrêt), pas le repère.
  assert.deepEqual(detectDanger("j'ai peur, j'ai mal à la poitrine"), { kind: "coeur" });
  assert.equal(worryOf("j'ai peur, j'ai mal à la poitrine"), null);
  assert.equal(worried("j'ai peur de me blesser"), true);
  assert.equal(worried("Super séance !"), false);
  // Une peur ne part pas à l'assistant comme une question pratique.
  assert.equal(practicalQuestion("j'ai peur de mal faire, c'est quoi un squat ?"), false);
  assert.equal(practicalQuestion("c'est quoi un squat ?"), true);
});

/* ---------------- EN-05 : une seule échelle d'effort ---------------- */

test("EN-05 le mot touché en fin de séance se relit tel quel (historique, coach)", () => {
  assert.deepEqual(RPE_SIMPLE.map(r => r.label), ["Très facile", "Facile", "Correct", "Dur", "À fond"]);
  for (const r of RPE_SIMPLE) {
    assert.equal(rpeWord(r.value), r.label, `historique : ${r.label}`);
    assert.equal(coachEffortWord(r.value), r.label.charAt(0).toLowerCase() + r.label.slice(1), `coach : ${r.label}`);
  }
  assert.notEqual(rpeWord(6), "Dur", "« Correct » ne devient jamais « Dur »");
  assert.notEqual(rpeWord(4), "Modéré", "« Facile » ne devient jamais « Modéré »");
});

/* ---------------- EN-07 : le compteur suit la carte d'Aujourd'hui ---------------- */

test("EN-07 version découverte : « 3 exercices + échauffement », « échauffement » puis « exercice 1 sur 3 »", () => {
  const w = world();
  const plan = E.todayFor(w, "emma", T(DAY, 10));
  assert.ok(plan && plan.express && plan.discovery);
  assert.equal(shortCount(plan), "3 exercices + échauffement", "carte d'Aujourd'hui");
  const ec = exerciseCount(plan);
  assert.deepEqual([ec.total, ec.done, ec.warmup], [3, 0, true]);
  assert.equal(progressWords(plan, 0, true).text, "échauffement", "avant de commencer");
  assert.equal(progressWords(plan, 0, true, { warmup: false }).text, "exercice 1 sur 3", "premier exercice");
  // L'échauffement fait, puis les deux séries du premier exercice : « exercice 2 sur 3 ».
  let live = E.startSession(w, { clientId: "emma" }, T(DAY, 18));
  const p0 = E.todayFor(live, "emma", T(DAY, 18, 1));
  assert.ok(p0);
  let k = 0;
  for (const it of p0.items.filter(i => i.blockType === "mobilite")) live = E.logSet(live, { clientId: "emma", itemId: it.itemId, reps: 10, feel: "correct" }, T(DAY, 18, 2 + k++));
  const first = p0.items.find(i => i.blockType !== "mobilite");
  assert.ok(first);
  for (let s = 0; s < first.sets.length; s++) live = E.logSet(live, { clientId: "emma", itemId: first.itemId, reps: 10, feel: "correct" }, T(DAY, 18, 10 + s));
  const p1 = E.todayFor(live, "emma", T(DAY, 18, 20));
  assert.ok(p1);
  assert.equal(progressWords(p1, 5, true).text, "exercice 2 sur 3");
  assert.equal(shortCount(p1), "3 exercices + échauffement", "même compte, séance commencée");
  // Fin de séance : la tuile « Séries » compte les séries des exercices (2), pas celles de l'échauffement (3 de plus).
  const logged = /** @type {any} */ (E.daysOf(live, "emma")[DAY]).sessions[0].sets;
  assert.equal(logged.length, p0.items.filter(i => i.blockType === "mobilite").length + first.sets.length);
  assert.deepEqual(workSetsOf(p1, logged), { done: first.sets.length, planned: p1.items.filter(i => i.blockType !== "mobilite").reduce((t, i) => t + i.sets.length, 0) });
  // En séance, l'exercice à l'écran dit son rang : le premier exercice passé sans le finir, le deuxième reste « 2 sur 3 ».
  const main = p0.items.filter(i => i.blockType !== "mobilite");
  assert.equal(progressWords(p0, 0, true, { warmup: false, at: main[1].itemId }).text, "exercice 2 sur 3", "premier passé");
  assert.equal(progressWords(p1, 5, true, { warmup: false, at: main[0].itemId }).text, "exercice 1 sur 3", "encore sur le premier, fini");
  assert.equal(progressWords(p1, 5, true, { warmup: false, at: main[2].itemId }).text, "exercice 3 sur 3");
  // Les étapes : l'échauffement s'appelle « Échauffement ».
  const steps = buildSteps(p1);
  assert.match(stepTitle(steps[0], "essentiel"), /^Échauffement/);
  // Séance entière : tous les exercices, sans échauffement à part.
  const whole = E.todayFor(w, "emma", T(DAY, 10), { sessionId: /** @type {string} */ (E.agendaFor(w, "emma", T(DAY, 10))?.today.sessionId) });
  assert.ok(whole && !whole.express);
  assert.equal(exerciseCount(whole).warmup, false);
  assert.doesNotMatch(shortCount(whole), /échauffement/);
  assert.equal(workSetsOf(whole, []).planned, whole.setsPlanned, "séance entière : toutes les séries, comme « Au programme »");
});

/* ---------------- EN-04 : ce que la séance prudente change vraiment ---------------- */

test("EN-04 après « J'ai mal » : « une série de moins » seulement si des séries sont retirées", () => {
  /** @param {number[]} sets */
  const plan = sets => ({ items: sets.map((n, i) => ({ itemId: `i${i}`, blockType: "series", sets: Array(n).fill({}), done: 0 })) });
  assert.equal(prudentWords(plan([2, 2, 2]), plan([2, 2, 2])), "Ta séance passe en mode prudent : on garde 2 séries par exercice, sans ajouter de poids aujourd'hui.");
  assert.equal(prudentWords(plan([3, 3]), plan([2, 2])), "Ta séance passe en mode prudent : une série de moins par exercice, et pas de poids en plus aujourd'hui.");
  assert.match(prudentWords(plan([2, 1]), plan([2, 1])), /on garde tes séries/);
});

/* ---------------- EN-10 : les mots du sport ---------------- */

test("EN-10 « Les mots du sport » : charge, fourchette, en réserve, barre, disque, banc, en une ligne chacun", () => {
  const words = new Map(SPORT_WORDS.map(x => [x.word, x.text]));
  for (const w of ["Charge", "Fourchette", "En réserve", "Barre", "Disque", "Banc"]) {
    const t = words.get(w);
    assert.ok(t, w);
    assert.ok(t.length < 160 && !t.includes("\n"), `${w} : une ligne`);
  }
  assert.match(String(words.get("Séance prudente")), /pas de poids en plus/);
});

/* ---------------- EN-15 : « pas pu », jamais « raté » ---------------- */

test("EN-15 assistant : « Je n'ai pas pu faire ma séance, je fais quoi ? », et la réponse automatique y répond", () => {
  assert.ok(SUGGESTIONS.includes("Je n'ai pas pu faire ma séance, je fais quoi ?"));
  assert.ok(SUGGESTIONS.every(s => !/rat[ée]/i.test(s)), SUGGESTIONS.join(" | "));
  const w = world();
  const ctx = localCtx(w, "emma", T(DAY, 10));
  assert.ok(ctx);
  assert.equal(answersLocally(localAnswer, "Je n'ai pas pu faire ma séance, je fais quoi ?", ctx), true);
  const r = localAnswer("Je n'ai pas pu faire ma séance, je fais quoi ?", /** @type {any} */ (ctx));
  assert.match(String(r && r.reply), /^Pas de souci\./);
  assert.doesNotMatch(String(r && r.reply), /rat[ée]/i);
  // Le nom de la séance du jour, parenthèse refermée (version découverte).
  assert.match(String(r && r.reply), /Au programme aujourd'hui : Séance A \(version découverte de 20 min\)\./);
  const reply = String(r && r.reply);
  assert.equal(reply.split("(").length, reply.split(")").length, reply);
});

/* ---------------- EN-17 : fin d'une séance adaptée ---------------- */

test("EN-17 fin de séance prudente : « Tu as écouté ton genou : bravo. », jamais « c'était le bon choix »", () => {
  const p = /** @type {any} */ ({ mode: "prudente", readiness: { pain: { zone: "genou", score: 5 } } });
  assert.equal(endModeLine(p), "Tu as écouté ton genou : bravo.");
  assert.equal(endModeLine(/** @type {any} */ ({ mode: "prudente", readiness: { pain: { zone: "epaule", score: 4 } } })), "Tu as écouté ton épaule : bravo.");
  assert.equal(endModeLine(/** @type {any} */ ({ mode: "legere", readiness: null })), "Séance légère : bravo d'avoir écouté ton corps.");
  assert.equal(endModeLine(/** @type {any} */ ({ mode: "normale" })), "");
  assert.doesNotMatch(endModeLine(p), /bon choix/);
});

test("EN-17 historique : la toute première séance n'a rien à comparer (pas de « 0 record »)", () => {
  const log = /** @type {any} */ ({ id: "l2", startedAt: T(DAY, 18), sets: [{ itemId: "a", set: 1, at: T(DAY, 18, 5) }] });
  assert.equal(firstLog({ [DAY]: /** @type {any} */ ({ sessions: [log] }) }, DAY, log), true);
  const before = /** @type {any} */ ({ id: "l1", startedAt: T("2026-12-04", 18), sets: [{ itemId: "a", set: 1, at: T("2026-12-04", 18, 5) }] });
  assert.equal(firstLog({ "2026-12-04": /** @type {any} */ ({ sessions: [before] }), [DAY]: /** @type {any} */ ({ sessions: [log] }) }, DAY, log), false);
  const empty = /** @type {any} */ ({ id: "l0", startedAt: T("2026-12-04", 18), sets: [] });
  assert.equal(firstLog({ "2026-12-04": /** @type {any} */ ({ sessions: [empty] }), [DAY]: /** @type {any} */ ({ sessions: [log] }) }, DAY, log), true, "une séance vide ne compte pas");
});

/* ---------------- EN-01 : chaque bouton dit ce qu'il défait ---------------- */

test("EN-01 « Ce qui a bougé » : jamais un « Annuler » nu ; le bouton dit ce qui revient", () => {
  /** @param {Partial<Decision>} x */
  const dec = x => /** @type {Decision} */ ({ id: "d", clientId: "emma", at: 0, family: "logistique", kind: "exercice_remplace", title: "Pompes mains surélevées → Pompes sur les genoux", why: "", rule: "Choix de l'élève.", status: "appliquee", engine: "", data: { from: "pompes-inclinees", to: "pompes-genoux" }, ...x });
  assert.deepEqual(undoWords(dec({})), { label: "Remettre « Pompes mains surélevées »", done: "« Pompes mains surélevées » revient dans ta séance." });
  // Une variante pour le genou remplacée à la main : c'est elle qui revient, pas le squat.
  const back = undoWords(dec({ title: "Squat goblet → Abduction allongé sur le côté", data: { from: "squat-goblet", to: "abduction-allongee", prev: { itemId: "i", from: "squat-goblet", to: "pont-fessier", why: "" } } }));
  assert.equal(back.label, "Remettre « Pont fessier »");
  assert.equal(undoWords(dec({ kind: "seance_sautee", data: { name: "Séance B" } })).label, "Décaler la séance B");
  assert.equal(undoWords(dec({ kind: "seance_retiree", data: { name: "Séance B" } })).label, "Remettre la séance B");
  assert.equal(undoWords(dec({ kind: "seance_express", data: {} })).label, "Faire la séance entière");
  for (const kind of ["seance_decalee", "seance_sautee", "rattrapage_propose", "seance_retiree", "seance_express", "exercice_remplace", "autre"]) {
    assert.notEqual(undoWords(dec({ kind: /** @type {any} */ (kind), data: {} })).label, "Annuler", kind);
  }
});
