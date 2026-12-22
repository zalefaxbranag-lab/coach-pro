// @ts-check
// Défauts relevés par l'équipe E1 (séance guidée) : reçus annulables, records, consignes de mobilité, durées,
// remplacements en double, séance qui passe la frontière du jour, note de douleur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays, mondayOf } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Decision} Decision */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/**
 * Alex, programme « corps entier débutant » le lundi, le mercredi et le vendredi.
 * @param {string} start @param {any} [rules] @param {any} [extra]
 */
function world(start, rules = {}, extra = {}) {
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(undefined, undefined, rules), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant", ...extra }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/**
 * Séance du jour notée série par série ; `fields(item, set)` donne les valeurs (défaut : haut de fourchette, ressenti correct).
 * @param {World} w @param {string} day @param {(it:any, s:any) => any} [fields] @param {number} [hour] @param {string} [sessionId]
 */
function session(w, day, fields, hour = 18, sessionId) {
  const t0 = T(day, hour);
  let n = E.startSession(w, { clientId: "alex", sessionId }, t0);
  assert.notEqual(n, w, `séance du ${day}`);
  const plan = E.todayFor(n, "alex", t0 + 60000);
  assert.ok(plan);
  let k = 0;
  for (const it of plan.items) {
    for (const s of it.sets) {
      /** @type {any} */
      const a = { clientId: "alex", itemId: it.itemId, feel: "correct" };
      if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = 15;
      if (s.kg) a.kg = s.kg; else if (it.target.kind === "calibrage") a.kg = 20;
      n = E.logSet(n, { ...a, ...(fields ? fields(it, s) : {}) }, t0 + 120000 + 30000 * k++);
    }
  }
  return E.finishSession(n, { clientId: "alex", rpe: 6 }, t0 + 50 * 60000);
}
/** Une semaine complète (lundi, mercredi, vendredi). @param {World} w @param {string} monday */
const week = (w, monday) => [0, 2, 4].reduce((x, i) => session(x, addDays(monday, i)), w);

/* ---------------- 6. Reçus : « Annuler » seulement s'il défait vraiment quelque chose ---------------- */

/**
 * Ce que l'élève voit et qu'une annulation peut défaire : l'agenda d'aujourd'hui et des jours à venir, chaque séance du
 * programme telle qu'elle serait faite maintenant, demain et pendant la semaine visée (exercices, séries, charges),
 * l'objectif nutritionnel et les séries du programme. Indépendant du calcul de `canUndo`.
 * @param {World} w @param {string} id @param {number} now @param {Decision} d
 */
function effect(w, id, now, d) {
  const c = E.clientOf(w, id);
  const ag = E.agendaFor(w, id, now);
  assert.ok(c && ag);
  const p = E.programFor(w, id);
  const times = [now, T(addDays(ag.date, 1), 12)];
  const wk = d.data && typeof d.data.week === "string" ? d.data.week : null;
  if (wk && T(addDays(wk, 2), 12) > now) times.push(T(addDays(wk, 2), 12)); // semaine allégée à venir
  const plans = [];
  for (const t of times) {
    // Chaque séance du programme, sauf pendant une séance en cours (on ne regarde alors que celle-là).
    const sids = [undefined, ...(p && !E.sessionInProgress(w, id, t) ? p.sessions.map(s => s.id) : [])];
    for (const sid of sids) {
      const pl = E.todayFor(w, id, t, sid ? { sessionId: sid } : {});
      if (!pl) continue;
      // Séance déjà faite ce jour-là : plus rien à y défaire.
      if (pl.log && pl.log.status !== "en_cours") { plans.push(`${pl.kind}:${pl.sessionId}:faite`); continue; }
      plans.push(`${pl.kind}:${pl.sessionId}:${pl.items.map(i => `${i.itemId}=${i.exerciseId}:${i.sets.map(s => `${s.kg ?? ""}/${s.reps ?? ""}/${s.sec ?? ""}`).join(",")}`).join("|")}#${pl.removed.map(r => r.itemId).join(",")}`);
    }
  }
  return JSON.stringify({
    days: ag.days.filter(x => x.date >= ag.date).map(x => [x.date, x.status, x.sessionId, !!x.express, !!x.optional]),
    plans, nutrition: [c.nutrition || null, c.targets || null],
    sets: p ? p.sessions.map(s => s.blocks.map(b => b.items.map(i => i.sets))) : null,
  });
}

/**
 * Pour chaque reçu : `canUndo` vrai ⇔ l'annulation change ce que l'élève voit.
 * @param {World} w @param {string} id @param {number} now @param {'eleve'|'coach'} by @returns {Record<string, boolean[]>}
 */
function checkReceipts(w, id, now, by) {
  /** @type {Record<string, boolean[]>} */
  const seen = {};
  for (const r of E.receiptsFor(w, id, now, { by })) {
    const d = r.decision;
    const before = effect(w, id, now, d);
    const u = E.undoDecision(w, { decisionId: d.id, by }, now);
    const changed = u !== w && effect(u, id, now, d) !== before;
    assert.equal(r.canUndo, changed, `${by} · ${d.kind} (${d.status}) « ${d.title} » : canUndo ${r.canUndo}, l'annulation ${changed ? "change" : "ne change rien"}`);
    assert.equal(E.canUndo(w, d, now, by), r.canUndo);
    (seen[d.kind] = seen[d.kind] || []).push(r.canUndo);
  }
  return seen;
}

test("reçus : canUndo seulement si l'annulation change quelque chose (agenda, séance, charge, objectif, programme)", () => {
  /** @type {Record<string, Set<boolean>>} */
  const all = {};
  const note = (/** @type {Record<string, boolean[]>} */ s) => { for (const [k, v] of Object.entries(s)) for (const x of v) (all[k] = all[k] || new Set()).add(x); };
  const both = (/** @type {World} */ w, /** @type {number} */ now) => { note(checkReceipts(w, "alex", now, "eleve")); note(checkReceipts(w, "alex", now, "coach")); };

  // Séance ratée, selon la règle du coach : décalée, sautée, rattrapage le week-end.
  for (const missed of ["decaler", "sauter", "rattraper_weekend"]) {
    let w = session(world("2026-11-30", { missed }), "2026-11-30");
    w = E.syncWorld(w, T("2026-12-03", 8));
    assert.ok(w.decisions.some(d => d.family === "logistique"), missed);
    both(w, T("2026-12-03", 9));
  }
  // Niveau Essentiel : séance retirée et séance express après deux séances ratées.
  let ess = session(world("2026-11-30", {}, { level: "essentiel" }), "2026-11-30");
  ess = E.syncWorld(ess, T("2026-12-05", 8));
  assert.ok(ess.decisions.some(d => d.kind === "seance_express") && ess.decisions.some(d => d.kind === "seance_retiree"));
  both(ess, T("2026-12-05", 9));

  // Exercice remplacé ou retiré par l'élève pendant la séance : annulable tant que la séance est en cours.
  const w0 = week(world("2026-11-30", { autoProgression: true }), "2026-11-30");
  const mon = "2026-12-07";
  let live = E.startSession(w0, { clientId: "alex" }, T(mon, 18));
  const plan = E.todayFor(live, "alex", T(mon, 18, 1));
  assert.ok(plan);
  const sq = plan.items.find(i => i.exerciseId === "squat-goblet");
  const tir = plan.items.find(i => i.exerciseId === "tirage-horizontal");
  assert.ok(sq && tir);
  live = E.substituteItem(live, { clientId: "alex", itemId: sq.itemId, toExerciseId: "presse-cuisses" }, T(mon, 18, 2));
  live = E.substituteItem(live, { clientId: "alex", itemId: tir.itemId, toExerciseId: null }, T(mon, 18, 3));
  const subs = E.receiptsFor(live, "alex", T(mon, 18, 5)).filter(r => r.decision.kind.startsWith("exercice_"));
  assert.deepEqual(subs.map(r => [r.decision.kind, r.canUndo]).sort(), [["exercice_remplace", true], ["exercice_retire", true]]);
  both(live, T(mon, 18, 5));
  // Séance finie (une série notée : une séance vide ne se termine pas, voir canFinishSession) : plus rien à défaire.
  const pomp = plan.items.find(i => i.exerciseId === "pompes-inclinees");
  assert.ok(pomp);
  const noted = E.logSet(live, { clientId: "alex", itemId: pomp.itemId, reps: 10, feel: "correct" }, T(mon, 18, 30));
  assert.notEqual(noted, live);
  const done = E.finishSession(noted, { clientId: "alex", rpe: 7 }, T(mon, 19));
  assert.notEqual(done, noted);
  assert.ok(E.receiptsFor(done, "alex", T(mon, 19, 5)).filter(r => r.decision.kind.startsWith("exercice_")).every(r => !r.canUndo));
  both(done, T(mon, 19, 5));

  // Remplacement imposé par la douleur (au-dessus du seuil) : l'annuler ne rendrait pas l'exercice, pas de bouton.
  let hurt = E.saveReadiness(w0, { clientId: "alex", sleep: 3, energy: 3, pain: { zone: "genou", score: 6 } }, T(mon, 17));
  hurt = E.startSession(hurt, { clientId: "alex" }, T(mon, 18));
  const painSubs = E.receiptsFor(hurt, "alex", T(mon, 18, 5)).filter(r => r.decision.kind === "exercice_remplace");
  assert.ok(painSubs.length > 0 && painSubs.every(r => !r.canUndo));
  both(hurt, T(mon, 18, 5));

  // Journée recalculée (dès le deuxième repas, suivi « macros » avec une cible) : un simple reçu.
  const twoMeals = (/** @type {World} */ x) => E.logMeal(E.logMeal(x, { clientId: "alex", label: "Petit-déjeuner", kcal: 450, protein: 25 }, T(mon, 8)), { clientId: "alex", label: "Déjeuner", kcal: 650, protein: 35 }, T(mon, 13));
  assert.ok(!twoMeals(w0).decisions.some(d => d.kind === "journee_recalculee"), "suivi « habitudes » : pas de chiffres, pas de recalcul");
  const macros = E.updateClient(w0, { clientId: "alex", nutrition: "macros", targets: { kcal: 2200, protein: 120 } }, T(mon, 7));
  assert.notEqual(macros, w0);
  const meal = twoMeals(macros);
  const jr = E.receiptsFor(meal, "alex", T(mon, 13, 5)).filter(r => r.decision.kind === "journee_recalculee");
  assert.ok(jr.length === 1 && !jr[0].canUndo);
  both(meal, T(mon, 13, 5));

  // Hausses appliquées (progression automatique) : le coach peut les annuler, pas l'élève ; une hausse dépassée par
  // une séance plus récente du même exercice n'est plus annulable.
  const h = E.receiptsFor(w0, "alex", T("2026-12-05", 9), { by: "coach" }).filter(r => r.decision.kind === "hausse_charge");
  assert.ok(h.some(r => r.canUndo), "hausse récente annulable par le coach");
  assert.ok(E.receiptsFor(w0, "alex", T("2026-12-05", 9)).filter(r => r.decision.kind === "hausse_charge").every(r => !r.canUndo), "pas par l'élève");
  const twice = session(w0, mon, undefined, 8);
  const oldA = E.receiptsFor(twice, "alex", T(mon, 9), { by: "coach" }).filter(r => r.decision.kind === "hausse_charge" && r.decision.data.date === "2026-11-30");
  assert.ok(oldA.length > 0 && oldA.every(r => !r.canUndo), "hausse du 30 nov. dépassée par la séance A du 7 déc.");
  both(w0, T("2026-12-05", 9));
  both(twice, T(mon, 9));

  // Baisse après deux séances difficiles.
  let low = week(world("2026-11-30", { autoProgression: true }), "2026-11-30");
  const hard = (/** @type {any} */ it) => (it.exerciseId === "squat-goblet" ? { reps: 6, feel: "dur" } : {});
  for (const monday of ["2026-12-07", "2026-12-14"]) low = [0, 2, 4].reduce((x, i) => session(x, addDays(monday, i), hard), low);
  assert.ok(low.decisions.some(d => d.kind === "baisse_charge" && d.status === "appliquee"), "baisse");
  both(low, T("2026-12-19", 9));

  // Stratégie validée par le coach : calories, volume, semaine allégée.
  const t = T(mon, 10);
  const p = E.programFor(w0, "alex");
  assert.ok(p);
  const itemB = p.sessions[0].blocks[1].items[0];
  /** @param {string} kind @param {any} data @returns {Decision} */
  const dec = (kind, data) => /** @type {any} */ ({ id: `dec_alex_${kind}_test`, clientId: "alex", at: t - 60000, family: "strategie", kind, title: kind, why: "Pour le test.", rule: "Test.", status: "proposee", data, engine: E.ENGINE_VERSION });
  // Une proposition de calories ne s'approuve que si elle est encore vraie (C09) : suivi chiffré, cible et objectif d'alors.
  const wk = E.updateClient(w0, { clientId: "alex", nutrition: "calories", targets: { kcal: 2000, protein: 110 }, goal: { type: "perte_de_poids", label: "Perdre 4 kg" } }, T(mon, 9));
  let s = /** @type {World} */ ({ ...wk, decisions: [...wk.decisions,
    dec("calories", { from: 2000, to: 1850, floorKcal: 1300, before: { kcal: 2000, protein: 110 } }),
    dec("volume", { programId: p.id, items: [{ itemId: itemB.id, name: itemB.name, from: itemB.sets, to: (itemB.sets || 3) + 1 }] }),
    dec("semaine_allegee", { week: mondayOf(mon) }),
    { ...dec("semaine_allegee", { week: "2026-11-23" }), id: "dec_alex_semaine_allegee_old" },
  ] });
  // La semaine allégée du 23 nov. a été approuvée à temps (le 24) ; le 7 déc., elle ne s'approuverait plus.
  assert.equal(E.approveDecision(s, { decisionId: "dec_alex_semaine_allegee_old" }, t), s, "semaine passée : plus approuvable");
  s = E.approveDecision(s, { decisionId: "dec_alex_semaine_allegee_old" }, T("2026-11-24", 10));
  for (const d of s.decisions.filter(x => x.status === "proposee")) s = E.approveDecision(s, { decisionId: d.id }, t);
  const strat = E.receiptsFor(s, "alex", t + 60000, { by: "coach" }).filter(r => r.decision.family === "strategie");
  assert.deepEqual(strat.map(r => [r.decision.id, r.canUndo]).sort(), [
    ["dec_alex_calories_test", true], ["dec_alex_semaine_allegee_old", false], ["dec_alex_semaine_allegee_test", true], ["dec_alex_volume_test", true],
  ]);
  assert.ok(E.receiptsFor(s, "alex", t + 60000).filter(r => r.decision.family === "strategie").every(r => !r.canUndo), "l'élève n'annule pas une stratégie");
  both(s, t + 60000);

  // Tous les genres de reçus ont été vus, avec les deux réponses quand elles existent.
  for (const k of ["seance_decalee", "seance_sautee", "rattrapage_propose", "seance_retiree", "seance_express", "exercice_remplace", "exercice_retire", "journee_recalculee", "hausse_charge", "baisse_charge", "calories", "volume", "semaine_allegee"]) {
    assert.ok(all[k], `reçu ${k} non vu`);
  }
  assert.deepEqual([...all.journee_recalculee], [false]);
  assert.ok(all.exercice_remplace.has(true) && all.exercice_remplace.has(false));
  assert.ok(all.hausse_charge.has(true) && all.hausse_charge.has(false));
});

test("reçus de la démo : canUndo dit vrai pour chaque élève, vu de l'élève et du coach", () => {
  for (const iso of ["2026-12-20T09:30:00Z", "2026-12-23T19:00:00Z"]) {
    const now = Date.parse(iso);
    const w = simulate({ now });
    let n = 0;
    for (const c of w.clients) for (const by of /** @type {const} */ (["eleve", "coach"])) n += Object.values(checkReceipts(w, c.id, now, by)).flat().length;
    assert.ok(n > 50, `${iso} : ${n} reçus`);
  }
});

/* ---------------- 7. Records : seulement sur un exercice chargé ou compté ---------------- */

test("records : jamais sur la mobilité, le gainage tenu ou le cardio ; toujours sur la force", () => {
  let w = world("2026-11-30");
  const A = E.programFor(w, "alex")?.sessions[0].id;
  // Trois séances A de plus en plus fortes : charges, répétitions de mobilité, secondes de gainage.
  ["2026-11-30", "2026-12-07", "2026-12-14"].forEach((day, i) => {
    w = session(w, day, it => {
      if (it.exerciseId === "squat-goblet") return { kg: 20 + 2 * i, reps: 12 };
      if (it.exerciseId === "cercles-epaules" || it.exerciseId === "mobilite-hanches") return { reps: 10 + 3 * i };
      if (it.exerciseId === "gainage-planche") return { sec: 20 + 15 * i };
      return {};
    }, 18, A);
  });
  const sets = Object.values(E.daysOf(w, "alex")).flatMap(d => (d.sessions || []).flatMap(l => l.sets || []));
  const prs = sets.filter(s => s.pr).map(s => s.exerciseId);
  assert.ok(prs.includes("squat-goblet"), "record de charge");
  for (const ex of ["cercles-epaules", "mobilite-hanches", "gainage-planche", "squat-pdc"]) assert.ok(!prs.includes(ex), `pas de record sur ${ex}`);
  assert.equal(E.recordable("cercles-epaules"), false);
  assert.equal(E.recordable("respiration"), false);
  assert.equal(E.recordable("velo"), false);
  assert.equal(E.recordable(undefined), false, "consigne sans exercice");
  assert.equal(E.recordable("pompes"), true, "répétitions au poids du corps");
  assert.equal(E.recordable("squat-goblet"), true);
  // Un record ancien sur la mobilité (monde enregistré avant) n'apparaît plus nulle part.
  const days = E.daysOf(w, "alex");
  const key = "2026-12-14";
  const day = /** @type {any} */ (days[key]);
  const forged = { ...day, sessions: day.sessions.map((/** @type {any} */ l) => ({ ...l, sets: l.sets.map((/** @type {any} */ s) => (s.exerciseId === "cercles-epaules" ? { ...s, pr: true } : s)) })) };
  const D = { ...days, [key]: forged };
  assert.ok(!E.recordsOf(D).some(r => r.exerciseId === "cercles-epaules"));
  assert.ok(!E.exerciseSeries(D, "cercles-epaules").some(p => p.pr));
  const c = E.clientOf(w, "alex");
  assert.ok(c && !E.metrics(c, D, "2026-12-14", "2026-12-14").prs.some(p => p.exerciseId === "cercles-epaules"));
});

/* ---------------- 8. Mobilité : une consigne propre, jamais « Ralentis la descente » ---------------- */

test("mobilité : consigne de mobilité, sans conseil de force ni progression", () => {
  const top = (/** @type {number} */ reps) => [1, 2].map(i => ({ date: `2026-12-0${i}`, logId: `l${i}`, mode: "normale", by: "eleve", sets: [{ itemId: "i", set: 1, at: 0, reps }] }));
  const mob = E.nextTarget(/** @type {any} */ (top(10)), { id: "i", name: "Cercles d'épaules", exerciseId: "cercles-epaules", sets: 1, reps: [10, 10] }, null);
  assert.equal(mob.why, "En douceur, dans une amplitude confortable.");
  assert.equal(mob.reps, 10);
  assert.equal(mob.increase, false);
  const breath = E.nextTarget([], { id: "i", name: "Respiration lente", exerciseId: "respiration", sets: 1, sec: 120 }, null);
  assert.equal(breath.why, "Respire lentement, sans forcer.");
  assert.equal(breath.sec, 120);
  const stretch = E.nextTarget([], { id: "i", name: "Étirement arrière de cuisse", exerciseId: "etirement-ischios", sets: 2, sec: 30 }, null);
  assert.equal(stretch.why, "Étire en douceur, sans douleur.");
  // La force garde son conseil.
  const sq = E.nextTarget(/** @type {any} */ (top(12)), { id: "i", name: "Squat poids du corps", exerciseId: "squat-pdc", sets: 1, reps: [10, 12] }, null);
  assert.match(sq.why, /Pour plus de difficulté, descends plus lentement/);
  // Aucune consigne de mobilité de la démo ne parle de descente.
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  for (const c of w.clients) {
    const p = E.programFor(w, c.id);
    for (const s of p ? p.sessions : []) {
      const pl = E.todayFor(w, c.id, now, { sessionId: s.id });
      for (const it of pl ? pl.items : []) if (it.blockType === "mobilite" || /^(chat|cercles|mobilite|rotation|etirement|respiration|posture)/.test(it.exerciseId || "")) assert.doesNotMatch(it.target.why, /descente|corser/, `${c.id} · ${it.name}`);
    }
  }
});

/* ---------------- 9. Durées : en minutes dès 60 s ---------------- */

test("durées : « 45 s », « 1 min 30 », « 20 min » ; jamais « 1200 s »", () => {
  assert.deepEqual([45, 60, 65, 90, 600, 1200, 3600, 5400].map(E.secTxt), ["45 s", "1 min", "1 min 05", "1 min 30", "10 min", "20 min", "1 h", "1 h 30"]);
  const bike = E.nextTarget([], { id: "i", name: "Vélo", exerciseId: "velo", sets: 1, sec: 1200 }, null);
  assert.match(bike.why, /20 min/);
  assert.doesNotMatch(bike.why, /\d s\b/);
  const hist = [{ date: "2026-12-01", logId: "l1", mode: "normale", by: "eleve", sets: [1, 2, 3].map(set => ({ itemId: "i", set, at: 0, sec: 90, feel: "correct" })) }];
  const plank = E.nextTarget(/** @type {any} */ (hist), { id: "i", name: "Gainage planche", exerciseId: "gainage-planche", sets: 3, sec: 60 }, null);
  assert.equal(plank.why, "Tenu 1 min 30 à chaque série la dernière fois : vise 1 min 45.", "palier rond suivant (S-P2-7)");
  // Dans tous les textes de la démo : aucune durée de 60 s et plus écrite en secondes.
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  const texts = [...w.messages.map(m => m.text || ""), ...w.decisions.map(d => `${d.title} ${d.why}`)];
  for (const c of w.clients) {
    const p = E.todayFor(w, c.id, now);
    if (p) texts.push(...p.items.map(i => i.target.why));
  }
  for (const t of texts) {
    for (const m of t.matchAll(/(\d[\d\u202f]*) s\b/g)) assert.ok(Number(m[1].replace(/\u202f/g, "")) < 60, t);
  }
});

/* ---------------- 10. Remplacements : jamais deux fois le même exercice ---------------- */

test("douleur : jamais deux exercices remplacés par le même, repli sur une mobilité douce", () => {
  // Séance B : presse à cuisses et fentes arrière sollicitent le genou ; leur seule alternative libre est le hip thrust.
  let w = world("2026-11-30");
  w = session(w, "2026-11-30"); // A le lundi, B le mercredi
  const wed = "2026-12-02";
  w = E.saveReadiness(w, { clientId: "alex", sleep: 3, energy: 3, pain: { zone: "genou", score: 6 } }, T(wed, 8));
  const plan = E.todayFor(w, "alex", T(wed, 9));
  assert.ok(plan && plan.name === "Séance B" && plan.mode === "prudente");
  const ex = plan.items.map(i => i.exerciseId);
  assert.equal(new Set(ex).size, ex.length, `exercices en double : ${ex.join(", ")}`);
  assert.ok(!plan.items.some(i => i.zones.includes("genou")));
  const tos = plan.substitutions.map(s => s.to);
  assert.equal(new Set(tos).size, tos.length);
  assert.ok(plan.substitutions.some(s => s.to === "hip-thrust"));
  const soft = plan.substitutions.find(s => /mobilité douce/.test(s.why));
  assert.ok(soft, JSON.stringify(plan.substitutions));
  // Même règle en séance : la douleur signalée pendant la séance ne double rien.
  let live = E.startSession(world("2026-11-30"), { clientId: "alex", sessionId: plan.sessionId }, T(wed, 18));
  live = E.reportPain(live, { clientId: "alex", zone: "genou", score: 6 }, T(wed, 18, 5));
  const lp = E.todayFor(live, "alex", T(wed, 18, 6));
  assert.ok(lp);
  const lex = lp.items.map(i => i.exerciseId);
  assert.equal(new Set(lex).size, lex.length, `en séance, en double : ${lex.join(", ")}`);
  // L'alternative choisie par le coach, déjà prise par un autre exercice, cède la place.
  const item = { id: "x", name: "Fentes arrière", exerciseId: "fentes-arriere", alternatives: ["hip-thrust"] };
  assert.equal(E.alternativeFor(/** @type {any} */ (item), ["genou"], new Set())?.ex.id, "hip-thrust");
  const alt = E.alternativeFor(/** @type {any} */ (item), ["genou"], new Set(["hip-thrust"]));
  assert.ok(alt && alt.ex.id !== "hip-thrust" && !alt.ex.zones.includes("genou"));
  const last = E.alternativeFor(/** @type {any} */ (item), ["genou"], new Set(["hip-thrust", "chat-vache"]));
  assert.ok(last && last.soft && last.ex.region === "mobilite" && last.ex.id !== "chat-vache");
});

/* ---------------- 11. Séance commencée avant la frontière du jour ---------------- */

test("séance en cours : retrouvée le lendemain si elle a commencé il y a moins de 12 h", () => {
  let w = week(world("2026-11-30"), "2026-11-30");
  // Nuit du dimanche 6 au lundi 7 décembre, 3 h 40 : la journée du dimanche court jusqu'à 4 h.
  const start = T("2026-12-06", 3, 40);
  w = E.startSession(w, { clientId: "alex", sessionId: E.programFor(w, "alex")?.sessions[0].id }, start);
  const log = E.sessionInProgress(w, "alex", start + 60000);
  assert.ok(log && log.date === "2026-12-06");
  // 4 h 20 : nouvelle journée, la séance est toujours là.
  const after = T("2026-12-07", 4, 20);
  const live = E.sessionInProgress(w, "alex", after);
  assert.ok(live, "séance retrouvée après 4 h");
  assert.equal(live.date, "2026-12-06");
  assert.equal(live.log.id, log.log.id);
  const plan = E.todayFor(w, "alex", after);
  assert.ok(plan && plan.inProgress && plan.logId === log.log.id && plan.kind === "seance");
  assert.equal(plan.why, `Séance en cours : ${log.name}.`);
  assert.equal(E.canStartSession(w, "alex", after).ok, false);
  const first = plan.items[0];
  w = E.logSet(w, { clientId: "alex", itemId: first.itemId, reps: 10, feel: "correct" }, after + 60000);
  // La première ligne est de la mobilité : elle se compte à part, pas comme une série de travail (NE-06).
  assert.deepEqual([E.sessionInProgress(w, "alex", after + 120000)?.setsDone, E.sessionInProgress(w, "alex", after + 120000)?.warmDone], [0, 1]);
  assert.match(E.clientState(w, "alex", after + 120000).sentence, /est en séance/);
  w = E.finishSession(w, { clientId: "alex", rpe: 6 }, after + 30 * 60000);
  assert.equal(/** @type {any} */ (E.daysOf(w, "alex")["2026-12-06"]).sessions.at(-1).status, "faite");
  assert.equal(E.sessionInProgress(w, "alex", after + 31 * 60000), null);
  // Au-delà de 12 h, une séance oubliée n'est plus « en cours ».
  const old = E.startSession(week(world("2026-11-30"), "2026-11-30"), { clientId: "alex" }, T("2026-12-06", 20));
  assert.ok(E.sessionInProgress(old, "alex", T("2026-12-07", 7)), "11 h après");
  assert.equal(E.sessionInProgress(old, "alex", T("2026-12-07", 8, 30)), null, "12 h 30 après");
  assert.equal(E.todayFor(old, "alex", T("2026-12-07", 8, 30))?.inProgress, undefined);
});

/* ---------------- 12. Note de douleur ---------------- */

test("douleur : la note reste dans l'entrée, sous le seuil aussi ; le coach la voit selon les consentements", () => {
  const w0 = session(world("2026-11-30"), "2026-11-30");
  const mon = "2026-12-07";
  // Sous le seuil (2/10 < 4) : rien ne change dans la séance, mais la note est gardée.
  let w = E.reportPain(w0, { clientId: "alex", zone: "genou", score: 2, note: "Ça tire un peu en descente" }, T(mon, 9));
  const r = /** @type {any} */ (E.daysOf(w, "alex")[mon]).readiness;
  assert.deepEqual(r.pain, { zone: "genou", score: 2, note: "Ça tire un peu en descente" });
  assert.equal(E.painOf(r)?.note, "Ça tire un peu en descente");
  const c = E.clientOf(w, "alex");
  assert.ok(c);
  const m = E.metrics(c, E.daysOf(w, "alex"), mon, mon, { viewer: "coach", today: mon });
  assert.deepEqual(m.pains, [{ zone: "genou", score: 2, date: mon, note: "Ça tire un peu en descente" }]);
  const shy = /** @type {any} */ ({ ...c, consent: { ...c.consent, forme: false } });
  assert.deepEqual(E.metrics(shy, E.daysOf(w, "alex"), mon, mon, { viewer: "coach", today: mon }).pains, [], "forme non partagée : rien");
  // Le bilan de forme du même jour, sur la même zone, ne l'efface pas.
  w = E.saveReadiness(w, { clientId: "alex", sleep: 2, energy: 2, pain: { zone: "genou", score: 3 } }, T(mon, 10));
  assert.equal(/** @type {any} */ (E.daysOf(w, "alex")[mon]).readiness.pain.note, "Ça tire un peu en descente");
  // Au-dessus du seuil : la carte Sécurité la cite.
  w = E.reportPain(w, { clientId: "alex", zone: "genou", score: 6 }, T(mon, 11));
  const card = E.queue(w, T(mon, 11, 1)).find(x => x.type === "securite");
  assert.ok(card);
  assert.match(card.why, /Alex précise : « Ça tire un peu en descente »\./);
  assert.equal(/** @type {any} */ (card.ref).note, "Ça tire un peu en descente");
  // Consentement « forme » retiré : au seuil ou au-delà, la carte reste (sécurité, comme l'élève le lit dans
  // « J'ai mal ») avec sa note, et le statut de l'élève dit « Sécurité » ; sous le seuil, plus rien.
  const hidden = E.setConsent(w, { clientId: "alex", scope: "forme", value: false }, T(mon, 11, 2));
  const kept = E.queue(hidden, T(mon, 11, 3)).find(x => x.type === "securite" && x.ref && x.ref.kind === "douleur");
  assert.ok(kept, "forme non partagée : la douleur au-delà du seuil arrive quand même");
  assert.match(kept.why, /au-dessus de ton seuil \(4\/10\)\. .*Alex précise : « Ça tire un peu en descente »\./);
  assert.equal(E.clientState(hidden, "alex", T(mon, 11, 3)).label, "Sécurité");
  const below = E.reportPain(hidden, { clientId: "alex", zone: "genou", score: 2 }, T(mon, 12));
  assert.ok(!E.queue(below, T(mon, 12, 1)).some(x => x.type === "securite" && x.ref && /douleur/.test(x.ref.kind)), "sous le seuil : rien");
  // Pile au seuil : « à ton seuil », pas « au-dessus ».
  const at4 = E.reportPain(below, { clientId: "alex", zone: "genou", score: 4 }, T(mon, 12, 5));
  const c4 = E.queue(at4, T(mon, 12, 6)).find(x => x.type === "securite" && x.ref && x.ref.kind === "douleur");
  assert.ok(c4);
  assert.match(c4.why, /, à ton seuil \(4\/10\)\./);
});
