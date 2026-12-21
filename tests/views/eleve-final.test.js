// @ts-check
// Finitions côté élève (rapport « élève novice », build figé) : les mêmes mots pour la même séance (P2-3), le mot du
// coach sur le programme hors séance légère (P2-2), la carte de dictée sans promesse (P2-12), une seule règle pour
// compter les séances de la semaine (P2-4), le prénom du mot d'accueil (P2-1), la douleur dictée sans note (EQ-11),
// « Ce qui a bougé » sans jugement ni contradiction (EQ-18, EQ-19), un dessin pour chaque exercice (ED-31).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { noSessionYet, sessionEyebrow, sessionsDoneText } from "../../src/views/student/session-plan.js";
import { dictateSub } from "../../src/views/student/today.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { decodeInvite, inviteWorld, defaultWelcome, welcomeFor, NO_TEMPLATE } from "../../src/views/shared/invite-link.js";
import { joinWorld } from "../../src/views/student/onboarding.js";
import { threadOf } from "../../src/views/student/thread-model.js";
import { painsToRate } from "../../src/ai/fallback.js";
import { validateActions } from "../../src/ai/actions.js";
import { painsLeft, PAIN_TO_RATE, PAIN_NOT_NOTED } from "../../src/views/student/dictation-text.js";
import { applyActionsReport } from "../../src/views/student/dictation-apply.js";
import { dicteeCtx } from "../../src/views/student/dictation-ctx.js";
import { receiptsShown, blockedToday } from "../../src/views/student/today-parts.js";
import { EXERCISES } from "../../src/domain/exercises.js";
import { DRAWING_IDS, drawingOf } from "../../src/domain/beginner.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const MIN = 60000;
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/** Nadia, programme débutant le lundi, le mercredi et le vendredi, arrivée le lundi 7 décembre 2026. */
function world() {
  const t = T("2026-12-07", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "nadia");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/** Commence la séance du jour et note `n` séries. @param {World} w @param {number} t0 @param {number} n */
function startWithSets(w, t0, n) {
  let x = E.startSession(w, { clientId: "nadia" }, t0);
  const plan = E.todayFor(x, "nadia", t0 + MIN);
  assert.ok(plan && plan.log);
  const it = plan.items.find(i => i.unit !== "sec" && i.unit !== "m") || plan.items[0];
  for (let k = 0; k < n; k++) x = E.logSet(x, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: 4 }, t0 + (2 + k) * MIN);
  return { w: x, logId: /** @type {any} */ (plan.log).id };
}

/* ---------------- P2-4 : une seule règle pour compter les séances ---------------- */

test("P2-4 séance arrêtée : Séances, Bilan et Progrès comptent pareil (1 sur 3), et « 0 séance », jamais « 0 séances »", () => {
  let w = world();
  const mon = "2026-12-14";
  const s = startWithSets(w, T(mon, 18), 2);
  w = E.abandonSession(s.w, { clientId: "nadia", logId: s.logId, why: "temps" }, T(mon, 18, 20));
  const wed = T("2026-12-16", 8);
  w = E.syncWorld(w, wed);
  const days = E.daysOf(w, "nadia");
  const today = E.todayOf(/** @type {any} */ (E.clientOf(w, "nadia")), wed);
  // Séances : la semaine de l'agenda (lundi « Arrêtée »).
  const ag = E.agendaFor(w, "nadia", wed);
  assert.ok(ag);
  const monDay = ag.week.find(d => d.date === mon);
  assert.ok(monDay && monDay.status === "faite" && monDay.abandoned, "lundi : arrêtée");
  const weekDone = E.sessionsCounted(days, ag.week[0].date, ag.week[ag.week.length - 1].date, today);
  assert.equal(weekDone, 1);
  // Bilan : la même semaine, jusqu'à aujourd'hui.
  assert.equal(E.sessionsCounted(days, mon, today, today), 1);
  // Progrès : la semaine du 14, comptée pareil (le moteur, vu par le coach, ne compte que les séances terminées).
  const adh = E.weeklyAdherence(/** @type {any} */ (E.clientOf(w, "nadia")), E.programFor(w, "nadia"), days, 1, today);
  assert.equal(adh[0].done, 0, "vue du coach : terminées seulement (inchangé)");
  assert.equal(E.sessionsCounted(days, adh[0].week, addDays(adh[0].week, 6), today), 1);
  // Les mots : les mêmes partout, accordés.
  assert.equal(sessionsDoneText(1, 3), "1 séance sur 3");
  assert.equal(sessionsDoneText(0, 3), "0 séance sur 3");
  assert.equal(sessionsDoneText(4, 3), "4 séances faites (3 prévues)");
  assert.equal(sessionsDoneText(1, 0), "1 séance faite");
  assert.equal(sessionsDoneText(2, 0), "2 séances faites");
  assert.equal(sessionsDoneText(0, 0), "Aucune séance faite");
  for (const [d, p] of [[0, 0], [0, 1], [0, 3], [1, 0], [2, 5]]) assert.doesNotMatch(sessionsDoneText(d, p), /^0 séances/);
});

test("P2-4 séance laissée ouverte : comptée dès qu'un jour est passé ; en cours aujourd'hui, pas encore ; sans série, jamais", () => {
  let w = world();
  const mon = "2026-12-14";
  w = startWithSets(w, T(mon, 18), 1).w; // jamais terminée
  // Le soir même : en cours, elle ne compte pas encore.
  assert.equal(E.sessionsCounted(E.daysOf(w, "nadia"), mon, mon, mon), 0);
  // Le lendemain : laissée ouverte avec une série, elle compte (comme « Pas finie » dans Séances).
  const tue = T("2026-12-15", 9);
  w = E.syncWorld(w, tue);
  assert.equal(E.sessionsCounted(E.daysOf(w, "nadia"), mon, "2026-12-15", "2026-12-15"), 1);
  const ag = E.agendaFor(w, "nadia", tue);
  assert.ok(ag);
  const d = ag.week.find(x => x.date === mon);
  assert.ok(d && d.status === "faite" && d.unfinished);
  // Commencée puis annulée sans rien noter : ne compte nulle part.
  let v = world();
  const s = E.startSession(v, { clientId: "nadia" }, T(mon, 18));
  const log = /** @type {any} */ (E.daysOf(s, "nadia")[mon]).sessions[0];
  v = E.abandonSession(s, { clientId: "nadia", logId: log.id }, T(mon, 18, 5));
  assert.equal(E.sessionsCounted(E.daysOf(v, "nadia"), mon, "2026-12-15", "2026-12-15"), 0);
  assert.equal(E.sessionsCounted({}, "x", "y", "z"), 0, "clés illisibles : 0");
});

/* ---------------- P2-3 et P2-2 : la même séance, les mêmes mots ; le mot du coach hors séance légère ---------------- */

test("P2-3 la première séance garde son titre de la carte d'Aujourd'hui à l'aperçu, même proposée en plus", () => {
  const plan = { optional: true, express: false };
  const today = sessionEyebrow(plan, { first: true, fallback: "Ta séance" });
  const preview = sessionEyebrow(plan, { first: true, chosen: false, fallback: "Aujourd'hui" });
  assert.equal(today, "Ta première séance, quand tu veux");
  assert.equal(preview, today);
  // Plus tard : une séance en plus dit la même chose aux deux endroits.
  assert.equal(sessionEyebrow(plan, { first: false, fallback: "Ta séance" }), "Séance en plus, si tu veux");
  assert.equal(sessionEyebrow(plan, { first: false, chosen: true, fallback: "Aujourd'hui" }), "Séance en plus, si tu veux");
  assert.equal(sessionEyebrow({ express: true }, { first: false, fallback: "Ta séance" }), "Version express");
  assert.equal(sessionEyebrow({}, { first: false, chosen: true, fallback: "Aujourd'hui" }), "Séance choisie");
  assert.equal(sessionEyebrow({}, { first: false, fallback: "Ta séance" }), "Ta séance");
  // CB-13 : la première séance d'un élève Essentiel est la version découverte, aux deux endroits ; une séance choisie
  // (« Faire la séance entière ») ne l'est plus.
  const disc = { express: true, optional: true, discovery: true };
  assert.equal(sessionEyebrow(disc, { first: true, fallback: "Ta séance" }), "Première séance · version découverte");
  assert.equal(sessionEyebrow(disc, { first: true, chosen: false, fallback: "Aujourd'hui" }), "Première séance · version découverte");
  assert.equal(sessionEyebrow(disc, { first: true, chosen: true, fallback: "Aujourd'hui" }), "Ta première séance, quand tu veux");
});

test("P2-3 / P2-2 première séance : une séance annulée sans rien ne compte pas ; une séance légère ne passe pas le mot du programme", () => {
  /** @type {any} */
  const days = {
    "2026-12-14": { date: "2026-12-14", sessions: [{ id: "a", status: "abandonnee", mode: "normale", sets: [] }] },
  };
  assert.equal(noSessionYet(days), true, "annulée sans rien : toujours la première");
  assert.equal(noSessionYet(null), true);
  days["2026-12-15"] = { date: "2026-12-15", sessions: [{ id: "b", status: "faite", mode: "legere", sets: [{ itemId: "m", set: 1, sec: 600 }] }] };
  assert.equal(noSessionYet(days), false, "une marche faite : plus la première séance");
  assert.equal(noSessionYet(days, true), true, "mais le mot du coach attend la première vraie séance du programme");
  days["2026-12-16"] = { date: "2026-12-16", sessions: [{ id: "c", status: "abandonnee", mode: "normale", sets: [{ itemId: "x", set: 1, reps: 8 }] }] };
  assert.equal(noSessionYet(days, true), false);
});

test("P2-12 « Dis-moi ce que tu as fait » : rien de promis avant « Tout noter », les repas seulement s'ils sont suivis", () => {
  const withMeals = dictateSub(true), without = dictateSub(false);
  for (const t of [withMeals, without]) {
    assert.doesNotMatch(t, /c'est noté|noté\b|c'est fait/i);
    assert.match(t, /relis/);
    assert.match(t, /\u00a0:/, "espace insécable avant « : »");
  }
  assert.match(withMeals, /repas/);
  assert.doesNotMatch(without, /repas/);
});

/* ---------------- P2-1 : le mot de bienvenue au prénom choisi ---------------- */

const NO = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const SHARE = { seances: true, forme: true, corps: false, nutrition: false, photos: false };
const NOW = T("2026-12-20", 10);

/** Lien du coach → téléphone de l'élève → arrivée sous le prénom `first`. @param {Record<string, string>} params @param {string} first */
function arrive(params, first) {
  const inv = decodeInvite(params);
  assert.ok(inv);
  const w = inv && inviteWorld(inv, NOW);
  assert.ok(w);
  if (!w) throw new Error("monde");
  const id = w.me.clientId;
  const j = joinWorld(w, { clientId: id, firstName: first, answers: NO, share: SHARE }, NOW + 3 * MIN);
  assert.notEqual(j, w, "arrivée enregistrée");
  return threadOf(j.messages, id).filter(m => m.from === "coach");
}

test("P2-1 lien pour « Nadia », prénom choisi « Sam » : le mot automatique dit « Bienvenue Sam ! »", () => {
  const coach = arrive({ v: "2", c: "Léa", n: "Martin", p: "Nadia" }, "Sam");
  assert.equal(coach.length, 1, "un seul mot du coach");
  assert.equal(coach[0].text, defaultWelcome("Sam", true));
  assert.match(coach[0].text || "", /^Bienvenue Sam\b/);
  assert.doesNotMatch(coach[0].text || "", /Nadia/);
  // Sans programme de départ : la même chose, avec le texte « je prépare ton programme ».
  const none = arrive({ v: "2", c: "Léa", n: "Martin", p: "Nadia", t: NO_TEMPLATE }, "Sam");
  assert.equal(none[0].text, defaultWelcome("Sam", false));
  // Même prénom : le mot ne change pas.
  assert.equal(arrive({ v: "2", c: "Léa", n: "Martin", p: "Nadia" }, "Nadia")[0].text, defaultWelcome("Nadia", true));
});

test("P2-1 un mot écrit par le coach reste tel quel, même si l'élève choisit un autre prénom", () => {
  const own = "Salut Nadia ! On commence lundi, écris-moi si tu as une question.";
  const coach = arrive({ v: "2", c: "Léa", n: "Martin", p: "Nadia", b: own }, "Sam");
  assert.equal(coach.length, 1);
  assert.equal(coach[0].text, own);
  assert.equal(welcomeFor(own, "Nadia", "Sam"), own);
  assert.equal(welcomeFor("", "Nadia", "Sam"), "", "pas de mot : aucun");
  assert.equal(welcomeFor(defaultWelcome("Nadia"), "Nadia", ""), defaultWelcome("Nadia"), "prénom vide : rien ne change");
  assert.equal(welcomeFor(defaultWelcome(""), "", "Sam"), defaultWelcome("Sam"), "lien sans prénom : le prénom choisi");
});

/* ---------------- EQ-11 : une douleur dictée sans note n'est pas perdue en silence ---------------- */

test("EQ-11 douleur dictée sans note : à noter avant « Tout noter », sinon dite « pas notée » ; notée, elle va dans la forme du jour", () => {
  const w = world();
  const now = T("2026-12-07", 18);
  const ctx = dicteeCtx(w, "nadia", now);
  assert.ok(ctx);
  const text = "fentes 3 séries de 12 par jambe avec deux haltères de 8, j'ai un peu mal au genou gauche mais ça va";
  const pains = painsToRate(text, ctx.zones);
  assert.deepEqual(pains.map(p => p.zone), ["genou"]);
  // Ce que l'IA propose (une série, un message au coach) ne note pas la douleur : elle reste à noter.
  const proposed = validateActions([
    { type: "serie", exercise: "Fentes marchées", sets: 3, reps: 12, kg: 8 },
    { type: "note_coach", text: "J'ai un peu mal au genou gauche pendant les fentes, mais ça va." },
  ], /** @type {any} */ (ctx)).ok;
  assert.equal(proposed.length, 2);
  assert.deepEqual(painsLeft(pains, proposed).map(p => p.zone), ["genou"], "« Tout noter » demande d'abord la note");
  // Notée (3/10) : plus rien à demander, et elle arrive dans la forme du jour avec les mots de l'élève.
  const pain = validateActions([{ type: "forme", pain: { zone: "genou", score: 3, note: pains[0].said } }], /** @type {any} */ (ctx)).ok;
  assert.equal(pain.length, 1);
  const all = [...proposed, ...pain];
  assert.deepEqual(painsLeft(pains, all), []);
  const r = applyActionsReport(w, { clientId: "nadia", date: ctx.date, text }, all, now);
  assert.ok(r.applied.some(x => x.action.type === "forme"), "la douleur fait partie de ce qui est noté");
  const day = /** @type {any} */ (r.world.days.nadia || {})[ctx.date];
  assert.deepEqual(day && day.readiness && day.readiness.pain, { zone: "genou", score: 3, note: pains[0].said });
  // Laissée sans note : le reçu le dit, avec des mots simples.
  assert.equal(PAIN_NOT_NOTED, "Pas notée\u00a0: tu n'as pas donné de note de 1 à 10.");
  assert.match(PAIN_TO_RATE, /^Sans note de 1 à 10, elle ne sera pas notée\./);
  // Entrées bancales : jamais d'exception.
  assert.deepEqual(painsLeft(/** @type {any} */ (null), all), []);
  assert.deepEqual(painsLeft(pains, /** @type {any} */ (null)).length, 1);
});

/* ---------------- EQ-18 / EQ-19 : « Ce qui a bougé » ---------------- */

/** Nadia fait toutes ses séances jusqu'au lundi 21 décembre, puis ne fait pas celles du mercredi 23 et du vendredi 25. */
function twoMissed() {
  let w = world();
  for (const day of ["2026-12-07", "2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16", "2026-12-18", "2026-12-21"]) {
    const t0 = T(day, 18);
    w = E.syncWorld(w, t0);
    const s = startWithSets(w, t0, 1);
    w = E.finishSession(s.w, { clientId: "nadia", logId: s.logId, rpe: 6 }, t0 + 30 * MIN);
  }
  return w;
}
/** Reçus tels que l'élève les lit à l'instant `now`. @param {World} w @param {number} now */
function shownAt(w, now) {
  const x = E.syncWorld(w, now);
  const me = /** @type {any} */ (E.clientOf(x, "nadia"));
  return { w: x, rows: receiptsShown(E.receiptsFor(x, "nadia", now), E.todayOf(me, now), me) };
}

test("EQ-19 deux séances pas faites : une entrée par séance (la dernière), pas de « décalée à lundi » sous « retirée », « Annuler » le jour même ou le lendemain seulement", () => {
  const w = twoMissed();
  // Samedi 26 : le moteur a décalé la séance B (mercredi), puis l'a retirée vendredi (jamais « décalée » et « retirée »
  // le même jour), avec une séance express lundi. L'élève ne lit que ce qui reste vrai.
  const sat = shownAt(w, T("2026-12-26", 9));
  const raw = E.receiptsFor(sat.w, "nadia", T("2026-12-26", 9)).map(r => r.decision.kind);
  assert.deepEqual(raw.filter(k => k === "seance_decalee").length, 1, "le moteur garde sa décision de mercredi");
  assert.deepEqual(sat.rows.map(r => r.decision.title), ["Séance B retirée", "Séance express lundi"]);
  assert.deepEqual(sat.rows.map(r => r.canUndo), [true, true], "décidé ce matin : annulable");
  // Lundi 28 : les mêmes entrées, vieilles de deux jours : plus de bouton « Annuler ».
  const mon = shownAt(w, T("2026-12-28", 9));
  assert.deepEqual(mon.rows.map(r => r.decision.title), ["Séance B retirée", "Séance express lundi"]);
  assert.deepEqual(mon.rows.map(r => r.canUndo), [false, false]);
  for (const r of mon.rows) assert.doesNotMatch(`${r.decision.title} ${r.text}`, /rat[ée]|Pas de dette/i);
  assert.equal(mon.rows[0].text, "Pour ne pas accumuler de retard, la séance B est retirée : on reprend avec la séance C.");
  // La séance retirée est annulée samedi : la séance B revient lundi, dit dans une entrée de ce moment-là (la dernière).
  const ret = /** @type {any} */ (sat.w.decisions.find(d => d.kind === "seance_retiree"));
  const undone = E.undoDecision(sat.w, { decisionId: ret.id, by: "eleve" }, T("2026-12-26", 9, 5));
  const after = shownAt(undone, T("2026-12-26", 10));
  assert.deepEqual(after.rows.map(r => `${r.decision.title}${r.decision.status === "annulee" ? " (annulée)" : ""}`),
    ["Séance B retirée (annulée)", "Séance express lundi", "Séance B décalée à lundi"]);
});

test("EQ-18 « Pas faite mercredi », jamais « Tu as raté », même pour une décision écrite avant", () => {
  const w = twoMissed();
  const thu = T("2026-12-24", 9);
  const x = E.syncWorld(w, thu);
  const dec = /** @type {any} */ (x.decisions.find(d => d.kind === "seance_decalee"));
  assert.equal(dec.why, "Pas faite mercredi : la séance B passe à vendredi.");
  assert.equal(E.agendaFor(x, "nadia", T("2026-12-25", 9))?.today.why, "Pas faite mercredi : la séance B passe à aujourd'hui.");
  // Une décision gardée avec l'ancienne phrase : l'élève lit la nouvelle.
  const old = { ...x, decisions: x.decisions.map(d => (d.id === dec.id ? { ...d, why: "Tu as raté mercredi : la séance B passe à vendredi." } : d)) };
  const { rows } = shownAt(old, thu);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].text, "Pas faite mercredi : la séance B passe à vendredi.");
  assert.equal(rows[0].decision.title, "Séance B décalée à vendredi");
  assert.equal(rows[0].canUndo, true, "décidé ce matin, vendredi pas encore passé");
  // Samedi : vendredi est passé, rien à annuler utilement.
  const sat = T("2026-12-26", 9);
  const me = /** @type {any} */ (E.clientOf(old, "nadia"));
  const late = receiptsShown([{ decision: dec, canUndo: true, text: dec.why }], E.todayOf(me, sat), me);
  assert.equal(late[0].canUndo, false);
  assert.deepEqual(receiptsShown(/** @type {any} */ (null), "2026-12-26", me), []);
});

test("Journée bloquée (douleur forte) : aucun reçu n'annonce la séance pour aujourd'hui, la carte du jour disant « repos »", () => {
  const w = twoMissed();
  // Vendredi 25 : douleur forte notée le matin ; le reçu de mercredi annonçait « passe à vendredi ».
  const fri = T("2026-12-25", 9);
  const f = E.syncWorld(E.reportPain(E.syncWorld(w, T("2026-12-25", 8)), { clientId: "nadia", zone: "genou", score: 9 }, T("2026-12-25", 8, 30)), fri);
  const me = /** @type {any} */ (E.clientOf(f, "nadia"));
  const agF = /** @type {any} */ (E.agendaFor(f, "nadia", fri));
  assert.equal(agF.today.painStop, true);
  assert.equal(blockedToday(agF), true);
  const rawF = receiptsShown(E.receiptsFor(f, "nadia", fri), E.todayOf(me, fri), me);
  assert.deepEqual(rawF.map(r => r.decision.title), ["Séance B décalée à vendredi"], "sans blocage : le jour reste");
  const rowsF = receiptsShown(E.receiptsFor(f, "nadia", fri), E.todayOf(me, fri), me, { blocked: true });
  assert.deepEqual(rowsF.map(r => r.decision.title), ["Séance B décalée"]);
  assert.equal(rowsF[0].text, "Pas faite mercredi : la séance B passe à ta prochaine séance.");
  assert.equal(rowsF[0].canUndo, true);
  // Lundi 28 : la séance express visait lundi ; douleur forte le matin : « Séance express », sans jour.
  const mon = T("2026-12-28", 9);
  const m = E.syncWorld(E.reportPain(E.syncWorld(w, T("2026-12-28", 8)), { clientId: "nadia", zone: "epaule", score: 9 }, T("2026-12-28", 8, 30)), mon);
  const agM = /** @type {any} */ (E.agendaFor(m, "nadia", mon));
  assert.equal(blockedToday(agM), true);
  const rowsM = receiptsShown(E.receiptsFor(m, "nadia", mon), E.todayOf(me, mon), me, { blocked: true });
  assert.deepEqual(rowsM.map(r => r.decision.title), ["Séance B retirée", "Séance express"]);
  assert.equal(rowsM[1].text, "Tu as fait une pause : on reprend en douceur avec une séance courte de 20 min.");
  // Un jour sans blocage, ou un reçu qui visait un autre jour : rien ne change.
  const ok = /** @type {any} */ (E.agendaFor(w, "nadia", T("2026-12-24", 9)));
  assert.equal(blockedToday(ok), false);
  assert.equal(blockedToday(null), false);
  assert.equal(blockedToday(/** @type {any} */ ({ today: { kind: "repos", sick: true } })), true);
  assert.equal(blockedToday(/** @type {any} */ ({ today: { kind: "repos", paused: true } })), true);
  assert.equal(blockedToday(/** @type {any} */ ({ today: { kind: "repos" } })), false, "simple repos : pas de blocage");
  const thu = T("2026-12-24", 9);
  const rowsT = receiptsShown(E.receiptsFor(E.syncWorld(w, thu), "nadia", thu), E.todayOf(me, thu), me, { blocked: true });
  assert.deepEqual(rowsT.map(r => r.decision.title), ["Séance B décalée à vendredi"], "le reçu vise vendredi, pas aujourd'hui");
});

test("ED-31 chaque exercice de la bibliothèque a un dessin, échauffements compris, avec des légendes courtes et propres", () => {
  const drawn = new Set(DRAWING_IDS);
  assert.deepEqual(EXERCISES.filter(e => !drawn.has(e.id)).map(e => e.id), [], "aucun exercice sans dessin");
  for (const id of ["cercles-epaules", "rotation-thoracique", "passage-baton", "marche", "respiration", "squat", "pompes-diamant"]) {
    assert.ok(drawn.has(id), id);
  }
  // Les dessins faits à la main restent tels quels ; les pompes diamant reprennent celui des pompes.
  assert.deepEqual(drawingOf("pompes-diamant"), drawingOf("pompes"));
  assert.deepEqual(/** @type {any} */ (drawingOf("cercles-epaules")).caps, ["Monte les épaules", "Fais-les tourner vers l'arrière"]);
  const forbidden = /\b(trait\w*|soign\w*|guéri\w*|rééduc\w*|diagnost\w*|thérap\w*|patiente?s?|ordonnance|prescri\w*)\b/i;
  for (const id of DRAWING_IDS) {
    const d = /** @type {import("../../src/domain/beginner.js").Drawing} */ (drawingOf(id));
    for (const c of d.caps) {
      assert.ok(c.length > 0 && c.length <= 40, `${id} : légende courte « ${c} »`);
      assert.match(c, /^[A-ZÀ-Ý]/, `${id} : « ${c} » commence par une majuscule (lue après « Dessin de … : »)`);
      assert.doesNotMatch(c, /^Puis\b/, `${id} : le lecteur d'écran dit déjà « puis » entre deux positions`);
      assert.doesNotMatch(c, forbidden, `${id} : « ${c} »`);
      assert.doesNotMatch(c, /\b(assise?|allongée?|couchée?|debout seule?)\b/i, `${id} : pas d'accord au féminin ou au masculin dans « ${c} »`);
    }
  }
});
