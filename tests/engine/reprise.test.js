// @ts-check
// Reprise après une coupure (engine/reprise.js), programme gelé pendant une pause (progressOf, moveNextCycle), et mémoire
// des charges d'un cycle à l'autre (knownTarget).
// Trois trous trouvés en jouant douze semaines de vraie vie :
// - après quatre semaines d'arrêt, l'app proposait +2 kg « parce que la dernière séance était réussie » ;
// - une pause de deux semaines mangeait deux semaines du programme, et le cycle suivant commençait pendant la pause ;
// - un nouveau cycle disait « Première fois : choisis une charge » pour un exercice fait depuis douze semaines.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { getExercise } from "../../src/domain/exercises.js";
import { breakFor, climbKg, lastBreak, choiceKnown } from "../../src/engine/reprise.js";
import { ruleTexts } from "../../src/views/coach/settings-rules.js";
import { comebackNote } from "../../src/views/coach/client-program.js";
import { nextCycleOf } from "../../src/views/coach/programs-bits.js";
import { modeWords, endModeLine } from "../../src/views/student/session-plan.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} k @param {number} h @param {number} [m] */
const T = (k, h, m = 0) => tsAt(k, h, m, TZ);
const T0 = T("2026-12-21", 9, 30);
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** @returns {World} */
const demo = () => simulate({ seed: 7, now: T0 });
/** Julie en pause le lundi 21 décembre, reprise à la date donnée. @param {World} w @param {string} back @param {string|null} [until] */
function pauseAndBack(w, back, until = back) {
  const p = E.setClientStatus(w, { clientId: "julie", status: "en_pause", until }, T("2026-12-21", 9, 40));
  assert.notEqual(p, w);
  const t = T(back, 9);
  const s = E.syncWorld(p, t);
  return E.syncWorld(E.setClientStatus(s, { clientId: "julie", status: "actif" }, t), t);
}
/** Séance du jour de Julie. @param {World} w @param {string} k */
const planOf = (w, k) => { const p = E.todayFor(w, "julie", T(k, 18)); assert.ok(p); return p; };
/** Cible d'un exercice du plan. @param {ReturnType<typeof planOf>} p @param {string} name */
const target = (p, name) => { const it = p.items.find(x => x.name === name); assert.ok(it, name); return { ...it.target, sets: it.sets.length }; };
/**
 * Fait la séance du jour comme prévu. @param {World} w @param {string} k @param {(it: any) => any} [how] champs en plus par série
 */
function doSession(w, k, how = () => ({})) {
  const at = T(k, 18);
  let x = E.syncWorld(w, at);
  const plan = E.todayFor(x, "julie", at);
  assert.ok(plan && plan.kind === "seance", k);
  x = E.startSession(x, { clientId: "julie", id: `log_${k}` }, at);
  let i = 0;
  for (const it of plan.items) {
    const sets = it.sets.map(s => ({ itemId: it.itemId, exerciseId: it.exerciseId, set: s.set, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m, feel: "correct", at: at + ++i * 60000, ...how(it) }));
    x = E.logSets(x, { clientId: "julie", sets }, at + i * 60000 + 1);
  }
  return E.finishSession(x, { clientId: "julie", rpe: 6 }, at + 3600000);
}
/** Journal d'un jour. @param {World} w @param {string} k */
const logOf = (w, k) => (E.daysOf(w, "julie")[k] || {}).sessions?.slice(-1)[0];

/* ================= Reprise : la règle ================= */

test("reprise : quatre semaines d'arrêt : charges −20 %, une série de moins, jamais de hausse, et la séance le dit", () => {
  const before = target(planOf(demo(), "2026-12-21"), "Développé couché haltères");
  assert.equal(before.kind, "hausse");
  assert.equal(before.kg, 16, "avant la pause : une hausse méritée");
  const w = pauseAndBack(demo(), "2027-01-18");
  const p = planOf(w, "2027-01-18");
  assert.equal(p.mode, "prudente");
  assert.equal(p.modeBy, "reprise");
  assert.equal(sp(p.modeWhy), "Tu reprends après 4 semaines sans séance : une série de moins et des objectifs plus légers cette semaine, le temps de te réhabituer.");
  const t = target(p, "Développé couché haltères");
  assert.deepEqual([t.kg, t.reps, t.kind, t.increase, t.sets, before.sets], [12, 10, "reprise", false, 2, 3]);
  assert.equal(sp(t.why), "Reprise : 12 kg au lieu de 14 kg par haltère, le temps de te réhabituer.");
  assert.equal(target(p, "Presse à cuisses").kg, 55, "67,5 kg − 20 %, au cran de 2,5 kg");
  for (const it of p.items) assert.equal(it.target.increase, false, it.name);
  // Ce que l'élève lit : « reprise », jamais « prudente » (rien ne fait mal).
  assert.equal(modeWords(p), "Séance de reprise : un peu plus légère que d'habitude");
  assert.match(endModeLine(p), /^Séance de reprise faite/);
  // Le journal garde la reprise ; la fiche du coach l'explique et montre les mêmes charges.
  const done = doSession(w, "2027-01-18");
  assert.deepEqual(logOf(done, "2027-01-18")?.reprise, { days: 31 }, "31 jours depuis la séance du 18 décembre");
  const julie = E.clientOf(w, "julie");
  assert.ok(julie);
  assert.match(sp(comebackNote(w, julie, T("2027-01-18", 9))), /^Au retour de Julie, après 4 semaines sans séance, la première semaine est allégée \(une série de moins, des charges environ 20 % plus basses\)/);
  const shown = E.nextTargets(w, "julie", E.programFor(w, "julie"), T("2027-01-18", 9));
  const item = p.items.find(x => x.name === "Développé couché haltères");
  assert.equal(shown.get(/** @type {any} */ (item).itemId)?.kg, 12);
});

test("reprise : ensuite, la charge remonte de séance en séance vers celle d'avant, puis la progression normale", () => {
  let w = pauseAndBack(demo(), "2027-01-18");
  /** @type {(number|undefined)[]} */
  const press = [];
  for (const k of ["2027-01-18", "2027-01-20", "2027-01-22", "2027-01-25", "2027-01-27", "2027-01-29", "2027-02-01", "2027-02-03", "2027-02-05", "2027-02-08"]) {
    const p = planOf(E.syncWorld(w, T(k, 18)), k);
    const it = p.items.find(x => x.name === "Presse à cuisses");
    if (it) press.push(it.target.kg);
    assert.equal(p.mode, k < "2027-01-25" ? "prudente" : "normale", `${k} : une semaine de reprise, pas plus`);
    w = doSession(w, k);
  }
  assert.deepEqual(press, [55, 62.5, 65, 67.5]);
  const dec = (w.decisions || []).filter(d => d.clientId === "julie" && /^Presse à cuisses/.test(d.title) && d.at > T("2027-01-18", 6)).sort((a, b) => a.at - b.at).map(d => sp(`${d.title} | ${d.why}`));
  assert.equal(dec[0], "Presse à cuisses : 55 kg → 62,5 kg | Reprise réussie à 55 kg : 62,5 kg cette fois, en route vers tes 67,5 kg d'avant.");
  assert.match(dec[2], /67,5 kg cette fois, ta charge d'avant\.$/);
});

test("reprise ratée ou dure : la charge ne remonte pas ; une grande coupure remonte par paliers, jamais d'un bond", () => {
  let w = pauseAndBack(demo(), "2027-01-18");
  w = doSession(w, "2027-01-18", it => (it.name === "Presse à cuisses" ? { feel: "dur" } : {}));
  for (const k of ["2027-01-20", "2027-01-22"]) w = doSession(w, k);
  assert.equal(target(planOf(E.syncWorld(w, T("2027-01-25", 18)), "2027-01-25"), "Presse à cuisses").kg, 55);
  // 135 kg d'avant, reprise à 95 : 112,5, puis 125, 130, 132,5, 135.
  const seen = [95];
  while (seen[seen.length - 1] < 135) seen.push(climbKg(seen[seen.length - 1], 135, 2.5));
  assert.deepEqual(seen, [95, 112.5, 125, 130, 132.5, 135]);
  assert.equal(climbKg(4, 6, 2), 6);
  assert.equal(climbKg(133, 135, 2.5), 135, "jamais au-dessus de la charge d'avant");
});

test("reprise : « Avec mon accord » : la remontée est proposée au coach, rien ne monte sans lui", () => {
  let w = E.setCoachRules(demo(), { rules: { autoProgression: false } }, T0);
  w = doSession(pauseAndBack(w, "2027-01-18"), "2027-01-18");
  const prop = (w.decisions || []).filter(d => d.clientId === "julie" && d.status === "proposee" && /^Presse à cuisses : 55/.test(d.title));
  assert.equal(prop.length, 1);
  for (const k of ["2027-01-20", "2027-01-22"]) w = doSession(w, k);
  const held = target(planOf(E.syncWorld(w, T("2027-01-25", 18)), "2027-01-25"), "Presse à cuisses");
  assert.deepEqual([held.kg, held.increase], [55, false]);
  const ok = E.approveDecision(w, { decisionId: prop[0].id }, T("2027-01-24", 12));
  assert.equal(target(planOf(E.syncWorld(ok, T("2027-01-25", 18)), "2027-01-25"), "Presse à cuisses").kg, 62.5);
});

test("reprise : règle « Comme avant » : les charges d'avant, sans aucune hausse ; séance normale", () => {
  const w0 = E.setCoachRules(demo(), { rules: { reprise: "meme" } }, T0);
  assert.equal(E.rulesOf(w0).reprise, "meme");
  const w = pauseAndBack(w0, "2027-01-18");
  const p = planOf(w, "2027-01-18");
  assert.equal(p.mode, "normale");
  assert.equal(p.reprise, undefined);
  const t = target(p, "Développé couché haltères");
  assert.deepEqual([t.kg, t.increase, t.sets], [14, false, 3]);
  assert.equal(sp(t.why), "Reprise : on garde 14 kg par haltère, sans forcer.");
  assert.doesNotMatch(thread(w).pop() || "", /en douceur/);
  assert.equal(comebackNote(w, /** @type {any} */ (E.clientOf(w, "julie")), T("2027-01-18", 9)), "");
  // Réglage expliqué, valeur abîmée ramenée au défaut, anciens mondes (sans ce champ) en douceur.
  assert.match(ruleTexts(E.rulesOf(w0), "élève").reprise, /reprend les charges d'avant, sans les monter/);
  assert.match(sp(ruleTexts(E.DEFAULT_RULES, "élève").reprise), /charges −10 % \(−20 % après quatre semaines, −30 % après huit\)/);
  assert.equal(E.normRules({ reprise: "n'importe quoi" }).reprise, "douceur");
});
/** @param {World} w */
const thread = w => (w.messages || []).filter(m => m && m.clientId === "julie").map(m => m.text || "");

test("reprise : la charge choisie par le coach pendant la pause passe telle quelle ; choisie avant une coupure imprévue, elle est allégée", () => {
  const set = (/** @type {World} */ w, /** @type {number} */ kg, /** @type {number} */ at) => {
    const p = E.programFor(w, "julie");
    assert.ok(p);
    const next = JSON.parse(JSON.stringify(E.showLoads(w, "julie", p, p, at)));
    for (const s of next.sessions) for (const b of s.blocks) for (const it of b.items) if (it.name === "Presse à cuisses") it.kg = kg;
    const n = E.updateProgram(w, { program: next }, at);
    assert.notEqual(n, w);
    return n;
  };
  const paused = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause", until: "2027-01-18" }, T("2026-12-21", 9, 40));
  const t = T("2027-01-18", 9);
  const chosen = E.setClientStatus(E.syncWorld(set(paused, 60, T("2026-12-22", 10)), t), { clientId: "julie", status: "actif" }, t);
  const a = target(planOf(chosen, "2027-01-18"), "Presse à cuisses");
  assert.deepEqual([a.kg, a.kind], [60, "choisie"], "le coach savait : son choix passe");
  // Choix du lundi 21 décembre, puis quatre semaines de silence que personne n'avait prévues : allégé.
  const silent = E.syncWorld(set(demo(), 60, T("2026-12-21", 10)), T("2027-01-18", 9));
  const b = target(planOf(silent, "2027-01-18"), "Presse à cuisses");
  assert.deepEqual([b.kg, b.kind], [47.5, "reprise"]);
  assert.equal(choiceKnown(T("2026-12-30", 10), "2026-12-14", [], TZ), true, "deux semaines après la dernière séance : en connaissance de cause");
  assert.equal(choiceKnown(T("2026-12-20", 10), "2026-12-14", [], TZ), false);
});

test("reprise : les seuils (13 jours : non, 14 : oui), les séances douces ne sont pas de l'entraînement, une première séance n'est pas une reprise", () => {
  /** @param {string[]} keys @param {string} [mode] */
  const days = (keys, mode = "normale") => Object.fromEntries(keys.map(k => [k, { sessions: [{ id: k, sessionId: "a", name: "A", mode, status: "faite", startedAt: T(k, 18), sets: [], by: "eleve", subs: [] }] }]));
  const d = /** @type {any} */ (days(["2026-12-01"]));
  assert.equal(E.repriseOf(d, "2026-12-14"), null);
  assert.deepEqual(E.repriseOf(d, "2026-12-15"), { days: 14, last: "2026-12-01", back: "2026-12-15" });
  assert.equal(E.repriseOf({}, "2026-12-15"), null);
  // La semaine de reprise : sept jours depuis la première séance d'après.
  const back = /** @type {any} */ (days(["2026-12-01", "2026-12-20", "2026-12-23"]));
  assert.equal(E.repriseOf(back, "2026-12-26")?.back, "2026-12-20");
  assert.equal(E.repriseOf(back, "2026-12-27"), null);
  assert.deepEqual(lastBreak(back, "2026-12-27"), { last: "2026-12-01", back: "2026-12-20" });
  // Trois semaines de séances douces (feu vert attendu) : la reprise le dit ainsi.
  const soft = /** @type {any} */ ({ ...days(["2026-12-01"]), ...days(["2026-12-08", "2026-12-15"], "legere") });
  const r = E.repriseOf(soft, "2026-12-22");
  assert.deepEqual(r, { days: 21, last: "2026-12-01", back: "2026-12-22", soft: true });
  assert.equal(E.breakSaid(/** @type {any} */ (r)), "3 semaines de séances douces");
  assert.deepEqual([13, 14, 27, 28, 55, 56, 200].map(E.repriseCut), [0, 0.1, 0.1, 0.2, 0.2, 0.3, 0.3]);
  assert.deepEqual([14, 20, 28, 63, 70, 90, 200].map(E.breakWords), ["2 semaines", "2 semaines", "4 semaines", "9 semaines", "2 mois", "3 mois", "7 mois"]);
});

test("reprise d'un exercice remplacé pendant quatre semaines ; un exercice rare dans la rotation n'est pas une reprise", () => {
  /** @param {string} k @param {any[]} [subs] */
  const log = (k, subs = []) => ({ sessions: [{ id: k, sessionId: "a", name: "A", mode: "normale", status: "faite", startedAt: T(k, 18), sets: [], by: "eleve", subs }] });
  const swapped = /** @type {any} */ ({ "2026-12-01": log("2026-12-01") });
  for (const k of ["2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26"]) swapped[k] = log(k, [{ itemId: "squat", from: "squat-barre", to: "hip-thrust", why: "Douleur" }]);
  assert.deepEqual(breakFor(swapped, "squat", "2026-12-01", "2026-12-29"), { days: 28, cut: 0.2, since: "2026-12-01" });
  const rare = /** @type {any} */ ({ "2026-12-01": log("2026-12-01"), "2026-12-08": log("2026-12-08"), "2026-12-15": log("2026-12-15") });
  assert.equal(breakFor(rare, "squat", "2026-12-01", "2026-12-22"), null, "une séance par semaine, trois séances : normal");
  // Exercice d'un autre programme : l'élève s'est entraîné entre-temps, la baisse vient plus tard et plus doucement.
  const more = /** @type {any} */ ({ ...rare, ...Object.fromEntries(["2026-12-22", "2026-12-29", "2027-01-05"].map(k => [k, log(k)])) });
  assert.deepEqual([breakFor(more, null, "2026-12-01", "2026-12-22"), breakFor(more, null, "2026-12-01", "2026-12-29")?.cut, breakFor(more, null, "2026-12-01", "2027-01-12")?.cut], [null, 0.1, 0.2]);
  // La coupure commence à la dernière séance, pas à la dernière fois de l'exercice.
  assert.deepEqual(breakFor(more, "squat", "2026-12-01", "2027-01-26"), { days: 56, cut: 0.1, since: "2027-01-05", whole: true });
});

test("reprise : poids minuscule, barre seule, répétitions, durée, distance", () => {
  /** @param {string} exId @param {any} item @param {any} set @param {number} days */
  const back = (exId, item, set, days) => {
    const ex = getExercise(exId);
    assert.ok(ex, exId);
    const hist = /** @type {any} */ ([{ date: "2026-12-01", logId: "l", mode: "normale", by: "eleve", sets: [1, 2, 3].map(n => ({ itemId: "x", exerciseId: exId, set: n, feel: "correct", ...set })) }]);
    return E.nextTarget(hist, { id: "x", name: ex.name, exerciseId: exId, sets: 3, ...item }, E.DEFAULT_RULES, { exercise: ex, help: { back: () => ({ days, cut: E.repriseCut(days), chosen: false }) } });
  };
  const db = back("developpe-couche-halteres", { reps: [10, 12] }, { kg: 2, reps: 12 }, 28);
  assert.deepEqual([db.kg, db.kind, db.increase], [2, "reprise", false], "un haltère de 2 kg reste à 2 kg");
  assert.match(sp(db.why), /on garde 2 kg/);
  assert.equal(back("squat", { reps: [5, 5] }, { kg: 22.5, reps: 5 }, 60).kg, 20, "jamais moins que la barre");
  const pdc = back("pompes", { reps: [8, 15] }, { reps: 15 }, 28);
  assert.deepEqual([pdc.reps, pdc.kg], [12, undefined]);
  assert.equal(sp(pdc.why), "Première fois depuis 4 semaines : vise 12 répétitions, sans forcer.");
  const plank = back("gainage-planche", { sec: 45 }, { sec: 50 }, 28);
  assert.deepEqual([plank.sec, sp(plank.why)], [40, "Première fois depuis 4 semaines : vise 40 s, sans forcer."]);
});

/* ================= Le programme attend pendant la pause ================= */

test("pause : la semaine du programme ne bouge pas, sa fin recule d'autant de jours", () => {
  const w = demo();
  const p0 = E.programProgress(w, "julie", T0);
  assert.ok(p0);
  assert.deepEqual([p0.week, p0.weeks, p0.endsOn], [6, 10, "2027-01-19"]);
  const paused = E.setClientStatus(w, { clientId: "julie", status: "en_pause", until: "2027-01-18" }, T("2026-12-21", 9, 40));
  for (const k of ["2026-12-21", "2027-01-04", "2027-01-17"]) {
    const p = E.programProgress(paused, "julie", T(k, 12));
    assert.deepEqual([p?.week, p?.endsOn, p?.paused, p?.open, p?.over], [6, "2027-02-16", true, undefined, false], k);
  }
  // Reprise plus tôt, à l'heure, plus tard : la fin suit la vraie reprise.
  for (const [k, end] of [["2027-01-11", "2027-02-09"], ["2027-01-18", "2027-02-16"], ["2027-01-25", "2027-02-23"]]) {
    const p = E.programProgress(pauseAndBack(w, k, "2027-01-18"), "julie", T(k, 12));
    assert.deepEqual([p?.week, p?.endsOn, p?.paused], [6, end, undefined], k);
  }
  // Sans date de reprise : la fin n'est pas annoncée (`open`).
  const open = E.setClientStatus(w, { clientId: "julie", status: "en_pause" }, T("2026-12-21", 9, 40));
  assert.equal(E.programProgress(open, "julie", T("2027-01-04", 12))?.open, true);
  // Une pause posée après la fin du programme ne le ressuscite pas.
  const over = E.setClientStatus(w, { clientId: "julie", status: "en_pause" }, T("2027-01-25", 12));
  assert.equal(E.programProgress(over, "julie", T("2027-02-08", 12))?.over, true);
});

test("pause : le cycle suivant déjà prévu recule avec elle, ne commence jamais pendant, et l'élève lit la nouvelle date", () => {
  const tpl = E.templatesOf(demo()).find(t => t.name === "Haut / Bas");
  assert.ok(tpl);
  let w = E.assignProgram(demo(), { templateId: tpl.id, clientIds: ["julie"], start: "apres_actuel", id: "suite" }, T0);
  assert.equal(E.clientOf(w, "julie")?.nextProgram?.startsOn, "2027-01-20");
  const paused = E.syncWorld(E.setClientStatus(w, { clientId: "julie", status: "en_pause", until: "2027-02-01" }, T("2026-12-21", 9, 40)), T("2027-01-25", 9));
  assert.notEqual(E.programFor(paused, "julie")?.id, "suite", "le 20 janvier est passé : rien ne bascule pendant la pause");
  assert.equal(E.programProgress(paused, "julie", T("2027-01-25", 9))?.next?.startsOn, "2027-03-03");
  // Reprise une semaine plus tôt : il recule d'autant, sa copie est datée du même jour, et le fil le dit.
  const back = pauseAndBack(w, "2027-01-25", "2027-02-01");
  assert.deepEqual(E.clientOf(back, "julie")?.nextProgram, { programId: "suite", startsOn: "2027-02-24" });
  assert.equal((back.programs.find(p => p.id === "suite") || {}).assignedAt, T("2027-02-24", 4));
  assert.equal(sp(thread(back).pop()), "Léa a repris le suivi. Prochaine séance : Séance B, lundi 25 janvier. On reprend en douceur : la première semaine est plus légère. Le programme suivant, Haut / Bas, commencera le mercredi 24 février.");
  const on = E.syncWorld(back, T("2027-02-24", 9));
  assert.equal(E.programFor(on, "julie")?.id, "suite");
  assert.deepEqual([E.programProgress(on, "julie", T("2027-02-24", 9))?.week, E.programProgress(on, "julie", T("2027-02-24", 9))?.startedOn], [1, "2027-02-24"]);
  // Sans date de reprise : « après la reprise du suivi », jamais une date fausse ; une date donnée ensuite le replace.
  const open = E.setClientStatus(w, { clientId: "julie", status: "en_pause" }, T("2026-12-21", 9, 40));
  assert.equal(nextCycleOf(open, "julie", T("2027-01-04", 9))?.when, "après la reprise du suivi");
  assert.equal(E.programProgress(open, "julie", T("2027-01-04", 9))?.next?.startsOn, "");
  const dated = E.setClientStatus(open, { clientId: "julie", status: "en_pause", until: "2027-01-18" }, T("2027-01-04", 9));
  assert.equal(nextCycleOf(dated, "julie", T("2027-01-04", 9))?.when, "dès le mercredi 17 févr.");
  // Pause puis reprise dans la minute : tout est comme avant.
  w = E.setClientStatus(E.setClientStatus(w, { clientId: "julie", status: "en_pause" }, T0 + 60000), { clientId: "julie", status: "actif" }, T0 + 120000);
  assert.deepEqual(E.clientOf(w, "julie")?.nextProgram, { programId: "suite", startsOn: "2027-01-20" });
});

test("pause : un cycle prévu pendant la pause garde le bon jour à la reprise (jamais décalé deux fois)", () => {
  const tpl = E.templatesOf(demo()).find(t => t.name === "Haut / Bas");
  assert.ok(tpl);
  const paused = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause", until: "2027-01-18" }, T("2026-12-21", 9, 40));
  const w = E.assignProgram(paused, { templateId: tpl.id, clientIds: ["julie"], start: "apres_actuel", id: "suite" }, T("2027-01-04", 9));
  assert.equal(E.clientOf(w, "julie")?.nextProgram?.startsOn, "2027-02-17");
  const t = T("2027-01-18", 9);
  const on = E.setClientStatus(E.syncWorld(w, t), { clientId: "julie", status: "actif" }, t);
  assert.deepEqual(E.clientOf(on, "julie")?.nextProgram, { programId: "suite", startsOn: "2027-02-17" });
  const open = E.setClientStatus(demo(), { clientId: "julie", status: "en_pause" }, T("2026-12-21", 9, 40));
  const o = E.assignProgram(open, { templateId: tpl.id, clientIds: ["julie"], start: "apres_actuel", id: "suite" }, T("2027-01-04", 9));
  assert.match(sp(thread(o).pop()), /Il prend la suite de ton programme actuel, après la reprise du suivi\.$/);
  assert.equal(E.clientOf(E.setClientStatus(o, { clientId: "julie", status: "actif" }, t), "julie")?.nextProgram?.startsOn, "2027-02-17");
});

/* ================= Un nouveau cycle se souvient ================= */

test("nouveau cycle : un exercice déjà fait repart de sa charge, jamais « Première fois : choisis une charge »", () => {
  const w0 = demo();
  const tpl = E.templatesOf(w0).find(t => t.name === "Haut / Bas");
  assert.ok(tpl);
  const w = E.assignProgram(w0, { templateId: tpl.id, clientIds: ["julie"], id: "neuf" }, T0);
  const p = E.programFor(w, "julie");
  assert.ok(p && p.id === "neuf");
  const T1 = E.nextTargets(w, "julie", p, T0);
  /** @param {string} name */
  const at = name => { for (const s of p.sessions) for (const b of s.blocks) for (const it of b.items) if (it.name === name) return { item: it, t: T1.get(it.id) }; return null; };
  const press = at("Presse à cuisses");
  assert.ok(press && press.t);
  assert.equal(press.t.increase, false);
  assert.ok(press.t.kg && press.t.kg <= 67.5 && press.t.kg >= 55, `${press.t.kg} kg`);
  assert.match(sp(press.t.why), /^Déjà fait avec 67,5 kg pour \d+ répétitions : /);
  // L'éditeur et la fiche montrent la même charge.
  const shown = E.showLoads(w, "julie", p, p, T0);
  const it = shown.sessions.flatMap(s => s.blocks.flatMap(b => b.items)).find(x => x.id === press.item.id);
  assert.equal(it?.kg, press.t.kg);
  // Une charge écrite par le coach dans le programme passe devant la mémoire.
  const kg = { ...tpl, id: "tpl-perso", name: "Perso", sessions: tpl.sessions.map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...b, items: b.items.map(x => (x.name === "Presse à cuisses" ? { ...x, kg: 50 } : x)) })) })) };
  const own = E.assignProgram({ ...w0, programs: [...w0.programs, /** @type {any} */ (kg)] }, { templateId: "tpl-perso", clientIds: ["julie"], id: "neuf2" }, T0);
  const p2 = E.programFor(own, "julie");
  const x = p2?.sessions.flatMap(s => s.blocks.flatMap(b => b.items)).find(i => i.name === "Presse à cuisses");
  assert.equal(E.nextTargets(own, "julie", p2, T0).get(/** @type {any} */ (x).id)?.kg, 50);
});

test("nouveau cycle : fourchette plus longue, charge plus légère ; plus courte, jamais plus lourd d'office ; rien de fait, premier poids", () => {
  const ex = getExercise("tirage-vertical");
  assert.ok(ex);
  const hist = /** @type {any} */ ([{ date: "2026-12-14", logId: "l", mode: "normale", by: "eleve", sets: [1, 2, 3].map(n => ({ itemId: "vieux", exerciseId: "tirage-vertical", set: n, kg: 32, reps: 12, feel: "correct" })) }]);
  /** @param {[number, number]} reps @param {any[]} [other] */
  const first = (reps, other = hist) => E.nextTarget([], { id: "neuf", name: "Tirage vertical", exerciseId: "tirage-vertical", sets: 3, reps }, E.DEFAULT_RULES, { exercise: ex, help: { elsewhere: () => other } });
  assert.deepEqual([first([10, 12]).kg, first([10, 12]).reps], [32, 10]);
  const long = first([15, 20]);
  assert.deepEqual([long.kg, long.reps], [26, 15]);
  assert.equal(sp(long.why), "Déjà fait avec 32 kg pour 12 répétitions : 26 kg cette fois, pour en faire 15 à 20.");
  assert.equal(first([6, 8]).kg, 32, "une hausse suit la progression, jamais un calcul");
  assert.equal(first([10, 12], []).kind, "calibrage");
  // Fait il y a deux mois : la mémoire et la reprise se combinent.
  const old = E.nextTarget([], { id: "neuf", name: "Tirage vertical", exerciseId: "tirage-vertical", sets: 3, reps: [10, 12] }, E.DEFAULT_RULES, { exercise: ex, help: { elsewhere: () => hist, back: () => ({ days: 60, cut: 0.3, chosen: false }) } });
  assert.deepEqual([old.kg, old.kind], [22, "reprise"]);
});
