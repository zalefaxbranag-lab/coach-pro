// @ts-check
// Séance côté élève (lot « élève séance ») : première séance après des jours sans rien (ED-18), séance express de
// reprise (EQ-07), temps actif et séance oubliée ouverte (EQ-17), arrêt avec une raison transmise au coach (EQ-13),
// premier poids en repère concret (EQ-05, ED-11), matériel sous la main (ED-12, EQ-06), textes sans culpabilité (EQ-18).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { EQUIP_RULE, equipmentAlternative } from "../../src/engine/session.js";
import { isFeasible } from "../../src/domain/exercises.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").SessionLog} SessionLog */

const TZ = "Europe/Paris";
const MIN = 60000;
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/**
 * Nadia, programme « corps entier débutant » le lundi, le mercredi et le vendredi, arrivée le jour `start` à 9 h.
 * @param {string} start @param {{ level?: string, missed?: string, solo?: boolean }} [o]
 */
function world(start, o = {}) {
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: o.level || "essentiel", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  if (o.missed) w = E.setCoachRules(w, { rules: { missed: o.missed } }, t);
  const p = E.programFor(w, "nadia");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/** Séance du jour, toutes les séries notées (12 répétitions, 8 kg au premier poids), finie 40 min après. @param {World} w @param {string} day */
function doSession(w, day) {
  const t0 = T(day, 18);
  let n = E.startSession(w, { clientId: "nadia" }, t0);
  assert.notEqual(n, w, `séance du ${day}`);
  const plan = E.todayFor(n, "nadia", t0 + MIN);
  assert.ok(plan);
  let k = 0;
  for (const it of plan.items) for (const s of it.sets) {
    /** @type {any} */
    const a = { clientId: "nadia", itemId: it.itemId, feel: "correct" };
    if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = 12;
    if (s.kg) a.kg = s.kg; else if (it.target.kind === "calibrage") a.kg = 8;
    n = E.logSet(n, a, t0 + 2 * MIN + 60000 * k++);
  }
  return E.finishSession(n, { clientId: "nadia", rpe: 6 }, t0 + 40 * MIN);
}

/** Journal d'un jour. @param {World} w @param {string} day @returns {SessionLog} */
const logOf = (w, day) => /** @type {any} */ (E.daysOf(w, "nadia")[day]).sessions[0];

/* ---------------- ED-18 : après des jours sans rien, la première séance reste la première ---------------- */

test("ED-18 jamais commencé : aucun jour « raté » compté, la séance A reste la première, même version partout", () => {
  for (const missed of ["decaler", "sauter", "rattraper_weekend"]) {
    let w = world("2026-12-07", { missed });
    const thu = T("2026-12-10", 20, 30);
    w = E.syncWorld(w, thu);
    const ag = E.agendaFor(w, "nadia", thu);
    assert.ok(ag);
    const past = ag.days.filter(d => d.date < ag.date && d.kind === "seance");
    assert.deepEqual(past.map(d => [d.date, d.status, d.name, !!d.before]), [["2026-12-07", "manquee", "Séance A", true], ["2026-12-09", "manquee", "Séance A", true]], missed);
    assert.deepEqual(ag.events, [], `${missed} : ni décalage, ni séance sautée, ni express`);
    assert.equal(w.decisions.filter(d => d.clientId === "nadia" && d.family === "logistique").length, 0, missed);
    assert.equal(ag.lag, 0);
    // Aujourd'hui (jeudi, repos) : la première séance proposée dès aujourd'hui, et vendredi la même. En Essentiel,
    // c'est la version découverte de 20 min (CB-13) ; jamais une reprise express.
    assert.equal(ag.today.first, true);
    assert.equal(ag.today.name, "Séance A");
    assert.deepEqual([!!ag.today.express, !!ag.today.discovery], [true, true]);
    const fri = ag.days.find(d => d.date === "2026-12-11");
    assert.deepEqual([fri?.name, !!fri?.express, !!fri?.discovery], ["Séance A", true, true]);
    const plan = E.todayFor(w, "nadia", thu);
    const friPlan = E.todayFor(w, "nadia", T("2026-12-11", 9));
    assert.ok(plan && friPlan);
    assert.deepEqual([plan.name, !!plan.express, !!plan.discovery, plan.minutes], [friPlan.name, !!friPlan.express, !!friPlan.discovery, friPlan.minutes], "même séance, même durée, même version");
    assert.equal(plan.minutes, 20);
    assert.doesNotMatch(plan.why, /pause/, "une découverte, pas une reprise");
    // En Complet : la séance entière d'emblée, sans express.
    let c = world("2026-12-07", { missed, level: "complet" });
    c = E.syncWorld(c, thu);
    const agC = E.agendaFor(c, "nadia", thu);
    assert.ok(agC);
    assert.deepEqual([agC.today.first, agC.today.name, !!agC.today.express, !!agC.today.discovery], [true, "Séance A", false, false], missed);
    const cPlan = E.todayFor(c, "nadia", thu);
    const cFri = E.todayFor(c, "nadia", T("2026-12-11", 9));
    assert.ok(cPlan && cFri);
    assert.deepEqual([cPlan.name, !!cPlan.express, cPlan.minutes], [cFri.name, !!cFri.express, cFri.minutes]);
    assert.ok(cPlan.minutes > 20);
  }
});

test("ED-18 une fois commencé, la règle du coach reprend (décaler, puis express en Essentiel)", () => {
  let w = doSession(world("2026-12-07"), "2026-12-11"); // séance A faite le vendredi
  const fri = T("2026-12-18", 9);
  w = E.syncWorld(w, fri);
  const ag = E.agendaFor(w, "nadia", fri);
  assert.ok(ag);
  assert.deepEqual(ag.days.filter(d => d.date > "2026-12-11" && d.date < ag.date && d.kind === "seance").map(d => [d.date, d.status, !!d.before]), [["2026-12-14", "manquee", false], ["2026-12-16", "manquee", false]]);
  assert.ok(ag.events.some(e => e.kind === "seance_decalee"));
  assert.equal(ag.today.express, true, "deux séances pas faites : reprise express");
});

/* ---------------- EQ-07 / EQ-18 : séance express de reprise ---------------- */

test("EQ-07 express : 5 min de mobilité gardées, puis 3 exercices de 2 séries, 20 min ; elle reste express une fois commencée", () => {
  let w = E.syncWorld(doSession(world("2026-12-07"), "2026-12-11"), T("2026-12-18", 9));
  const now = T("2026-12-18", 18);
  const plan = E.todayFor(w, "nadia", now);
  assert.ok(plan && plan.express);
  assert.equal(plan.blocks[0].type, "mobilite", "la mobilité du début est gardée");
  const main = plan.items.filter(it => it.blockType !== "mobilite");
  assert.equal(main.length, 3);
  assert.ok(main.every(it => it.sets.length <= 2));
  assert.equal(plan.minutes, 20);
  assert.match(plan.why, /^Tu as fait une pause : on reprend en douceur\. 5 min pour te dérouiller, puis 3 exercices/);
  assert.doesNotMatch(plan.why, /raté/);
  // Texte de l'agenda et reçu de la décision : jamais « ratées ».
  assert.equal(plan.agenda.today.why, "Tu as fait une pause : on reprend en douceur avec une séance courte de 20 min.");
  const dec = w.decisions.find(d => d.clientId === "nadia" && d.kind === "seance_express");
  assert.ok(dec);
  assert.match(dec.why, /^Tu as fait une pause : on reprend en douceur/);
  // Commencée : le journal la garde express, le plan en cours a les mêmes exercices.
  w = E.startSession(w, { clientId: "nadia" }, now);
  assert.equal(logOf(w, "2026-12-18").express, true);
  const live = E.todayFor(w, "nadia", now + MIN);
  assert.ok(live && live.inProgress && live.express);
  assert.deepEqual(live.items.map(i => [i.itemId, i.sets.length]), plan.items.map(i => [i.itemId, i.sets.length]));
  assert.equal(live.setsPlanned, plan.setsPlanned);
});

test("EQ-07 express d'une séance sans mobilité : un échauffement de 5 min est ajouté en tête", () => {
  let w = world("2026-12-07");
  const p = E.programFor(w, "nadia");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, sessions: p.sessions.map(s => ({ ...s, blocks: s.blocks.filter(b => b.type !== "mobilite") })) } }, T("2026-12-07", 10));
  w = E.syncWorld(doSession(w, "2026-12-11"), T("2026-12-18", 9));
  const plan = E.todayFor(w, "nadia", T("2026-12-18", 18));
  assert.ok(plan && plan.express);
  assert.equal(plan.blocks[0].type, "texte");
  assert.match(String(plan.blocks[0].text), /dérouiller/);
  assert.equal(plan.items.length, 3);
});

/* ---------------- EQ-17 : temps actif, séance oubliée ouverte ---------------- */

test("EQ-17 temps actif : une pause de plus de 20 min entre deux séries ne compte que pour 20 min", () => {
  const log = /** @type {SessionLog} */ (/** @type {any} */ ({ id: "l", sessionId: "s", name: "S", status: "en_cours", startedAt: 0, by: "eleve", subs: [], sets: [{ itemId: "a", set: 1, reps: 10, at: 5 * MIN }, { itemId: "a", set: 2, reps: 10, at: 3 * 60 * MIN }] }));
  assert.equal(E.activeMs(log, 3 * 60 * MIN + 5 * MIN), (5 + 20 + 5) * MIN);
  assert.equal(E.activeMs(log, 3 * 60 * MIN + 45 * MIN, E.PAUSE_MS), (5 + 20 + 20) * MIN, "chrono en cours : en pause après 20 min");
  // Série chronométrée : sa durée s'ajoute à la marge.
  const timed = { ...log, sets: [{ itemId: "v", set: 1, sec: 1800, at: 35 * MIN }] };
  assert.equal(E.activeMs(timed, 35 * MIN), 35 * MIN);
  // Fin : plus d'une heure sans rien noter, la séance finit à sa dernière série ; sinon maintenant.
  assert.equal(E.activityEnd(log, 3 * 60 * MIN + 30 * MIN), 3 * 60 * MIN + 30 * MIN);
  assert.equal(E.activityEnd(log, 8 * 60 * MIN), 3 * 60 * MIN);
  const empty = { ...log, sets: [] };
  assert.equal(E.activityEnd(empty, 45 * MIN), 45 * MIN, "rien à noter (marche) : finie quand elle est terminée");
});

test("EQ-17 quittée le matin, terminée le soir : finie à sa dernière série, durée et message au temps actif", () => {
  let w = world("2026-12-07");
  const mon = "2026-12-07";
  w = E.startSession(w, { clientId: "nadia" }, T(mon, 9, 30));
  const plan = E.todayFor(w, "nadia", T(mon, 9, 31));
  assert.ok(plan);
  const it = plan.items.find(i => i.unit === "reps" && i.blockType !== "mobilite");
  assert.ok(it);
  for (const m of [35, 40, 45]) w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: 4 }, T(mon, 9, m));
  const fin = E.finishSession(w, { clientId: "nadia", rpe: 5 }, T(mon, 14, 20));
  const log = logOf(fin, mon);
  assert.equal(log.status, "faite");
  assert.equal(log.endedAt, T(mon, 9, 45), "pas à l'heure du retour");
  assert.equal(E.activeMinutes(log), 15);
  assert.equal(fin.messages[fin.messages.length - 1].text, "Séance faite : Séance A, 3 séries en 15 min, effort ressenti : correct.");
  // Reprise le soir avec une nouvelle série : la pause compte 20 min, pas 5 h.
  const more = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: 4 }, T(mon, 14, 50));
  const fin2 = E.finishSession(more, { clientId: "nadia", rpe: 5 }, T(mon, 14, 55));
  assert.equal(E.activeMinutes(logOf(fin2, mon)), 15 + 20 + 5);
});

test("EQ-17 séance oubliée ouverte : « pas finie » dans l'agenda, listée pour la carte, gardée telle quelle", () => {
  let w = world("2026-12-07");
  const mon = "2026-12-07";
  w = E.startSession(w, { clientId: "nadia" }, T(mon, 18));
  const plan = E.todayFor(w, "nadia", T(mon, 18, 1));
  const it = plan?.items.find(i => i.unit === "reps" && i.blockType !== "mobilite");
  assert.ok(it);
  w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: 4 }, T(mon, 18, 10));
  w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: 4 }, T(mon, 18, 13));
  // Mardi matin (moins de 12 h) : encore en cours, pas listée.
  assert.deepEqual(E.unfinishedSessions(w, "nadia", T("2026-12-08", 5)), []);
  assert.ok(E.sessionInProgress(w, "nadia", T("2026-12-08", 5)));
  // Mercredi : plus de reprise possible, « pas finie » (jamais « faite »), proposée sur la carte.
  const wed = T("2026-12-09", 10);
  const ag = E.agendaFor(w, "nadia", wed);
  const d = ag?.days.find(x => x.date === mon);
  assert.deepEqual([d?.unfinished, d?.abandoned, d?.inProgress], [true, undefined, undefined]);
  const list = E.unfinishedSessions(w, "nadia", wed);
  assert.deepEqual(list.map(x => [x.date, x.sets, x.log.name]), [[mon, 2, "Séance A"]]);
  // « Garder ce que j'ai fait » : arrêtée en route, finie à sa dernière série ; plus de carte.
  const kept = E.abandonSession(w, { clientId: "nadia", logId: list[0].log.id }, wed);
  assert.notEqual(kept, w);
  const log = logOf(kept, mon);
  assert.deepEqual([log.status, log.endedAt, log.stopReason, log.endReason], ["abandonnee", T(mon, 18, 13), undefined, undefined]);
  assert.deepEqual(E.unfinishedSessions(kept, "nadia", wed), []);
  assert.equal(E.agendaFor(kept, "nadia", wed)?.days.find(x => x.date === mon)?.abandoned, true);
  // Sans son id, rien n'est clos ; une séance de plus de 7 jours n'est plus retrouvée.
  assert.equal(E.abandonSession(w, { clientId: "nadia" }, wed), w);
  assert.equal(E.abandonSession(w, { clientId: "nadia", logId: list[0].log.id }, T("2026-12-16", 10)), w);
});

/* ---------------- EQ-13 / ED-20 : arrêter en route, avec une raison ---------------- */

test("EQ-13 arrêt avec une raison : gardée dans endReason (jamais une alerte), transmise au coach avec la note", () => {
  let w = world("2026-12-07");
  const mon = "2026-12-07";
  w = E.startSession(w, { clientId: "nadia" }, T(mon, 18));
  const plan = E.todayFor(w, "nadia", T(mon, 18, 1));
  const it = plan?.items.find(i => i.unit === "reps" && i.blockType !== "mobilite");
  assert.ok(it);
  for (const m of [5, 8, 11, 14]) w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: 4 }, T(mon, 18, m));
  assert.equal(E.abandonSession(w, { clientId: "nadia", why: "flemme" }, T(mon, 18, 20)), w, "raison inconnue : même monde");
  const n = E.abandonSession(w, { clientId: "nadia", why: "peur", note: "  J'avais peur de mal faire le squat.  " }, T(mon, 18, 20));
  const log = logOf(n, mon);
  assert.deepEqual([log.status, log.endReason, log.stopReason], ["abandonnee", "peur", undefined]);
  const [ev, note] = n.messages.slice(-2);
  assert.deepEqual([ev.from, ev.kind, ev.text, ev.ref?.type, ev.ref?.id], ["app", "evenement", "Séance arrêtée en route : Séance A, 4 séries notées. Raison : peur de mal faire.", "seance", log.id]);
  assert.deepEqual([note.from, note.kind, note.text], ["eleve", "texte", "J'avais peur de mal faire le squat."]);
  // Aujourd'hui : arrêtée en route (pas une alerte), ce qui est fait compte.
  const ag = E.agendaFor(n, "nadia", T(mon, 18, 30));
  assert.ok(ag && ag.today.abandoned && !ag.today.alert);
  assert.match(ag.today.why, /ce que tu as fait compte/);
  for (const [why, word] of Object.entries(E.END_REASONS)) {
    const x = E.abandonSession(w, { clientId: "nadia", why }, T(mon, 18, 20));
    assert.ok(String(x.messages[x.messages.length - 1].text).endsWith(`Raison : ${word}.`), why);
  }
});

test("ED-20 séance lancée par erreur : annulée sans rien noter, rien n'est envoyé, elle reste à faire", () => {
  const w0 = world("2026-12-07");
  const mon = "2026-12-07";
  const w = E.startSession(w0, { clientId: "nadia" }, T(mon, 18));
  const n = E.abandonSession(w, { clientId: "nadia", logId: logOf(w, mon).id }, T(mon, 18, 1));
  assert.equal(logOf(n, mon).status, "abandonnee");
  assert.equal(n.messages.length, w.messages.length, "rien dans le fil du coach");
  assert.ok(E.canStartSession(n, "nadia", T(mon, 18, 2)).ok, "elle peut être refaite");
  const ag = E.agendaFor(n, "nadia", T(mon, 18, 2));
  assert.ok(ag && ag.today.kind === "seance" && ag.today.name === "Séance A");
});

/* ---------------- EQ-05 / ED-11 : premier poids, un repère concret en Essentiel ---------------- */

test("EQ-05 premier poids : en Essentiel un repère concret selon le matériel, jamais « dures mais propres »", () => {
  const ess = E.todayFor(world("2026-12-07"), "nadia", T("2026-12-07", 18));
  const sq = ess?.items.find(i => i.exerciseId === "squat-goblet");
  assert.ok(sq);
  assert.equal(sq.target.kind, "calibrage");
  assert.match(sq.target.why, /^Première fois : commence léger, 2 à 4 kg \(une bouteille d'eau d'1,5 L pèse 1,5 kg\)\. Si c'est facile jusqu'au bout, prends un peu plus à la série suivante\. Pas de poids \? Fais-le sans, c'est très bien aussi\.$/);
  assert.doesNotMatch(sq.target.why, /charge|dures mais propres/);
  const tir = ess?.items.find(i => i.exerciseId === "tirage-horizontal");
  assert.match(String(tir?.target.why), /commence par la plaque la plus légère/);
  const comp = E.todayFor(world("2026-12-07", { level: "complet" }), "nadia", T("2026-12-07", 18));
  assert.match(String(comp?.items.find(i => i.exerciseId === "squat-goblet")?.target.why), /dures mais propres/);
});

/* ---------------- ED-12 / EQ-06 : le matériel sous la main ---------------- */

test("ED-12 matériel : noté une fois, chaque séance propose d'office une variante faisable (le coach le voit)", () => {
  const w0 = world("2026-12-07");
  const t = T("2026-12-07", 17);
  assert.equal(E.updateClient(w0, { clientId: "nadia", equipment: ["licorne"] }, t), w0, "matériel inconnu : même monde");
  assert.equal(E.updateClient(w0, { clientId: "nadia", equipment: "tapis" }, t), w0);
  const two = E.updateClient(w0, { clientId: "nadia", equipment: ["tapis", "halteres", "tapis"] }, t);
  assert.deepEqual(E.clientOf(two, "nadia")?.equipment, ["halteres", "tapis"]);
  assert.equal(E.clientOf(E.updateClient(two, { clientId: "nadia", equipment: null }, t), "nadia")?.equipment, undefined);
  // Rien chez elle : le squat goblet et le tirage à la poulie deviennent faisables.
  const w = E.updateClient(w0, { clientId: "nadia", equipment: [] }, t);
  assert.deepEqual(E.equipmentOf(E.clientOf(w, "nadia")), []);
  assert.equal(E.equipmentOf(E.clientOf(w0, "nadia")), null, "jamais dit : rien n'est filtré");
  const plan = E.todayFor(w, "nadia", T("2026-12-07", 18));
  assert.ok(plan);
  const byFrom = new Map(plan.substitutions.map(s => [s.from, s]));
  for (const from of ["squat-goblet", "tirage-horizontal"]) {
    const s = byFrom.get(from);
    assert.ok(s, from);
    assert.equal(s.rule, EQUIP_RULE);
    assert.match(s.why, /^Avec ton matériel : .+ à la place de .+\.$/);
  }
  assert.deepEqual(plan.items.filter(i => i.exerciseId && !isFeasible(i.exerciseId, [])).map(i => i.exerciseId), [], "tout se fait sans matériel");
  const live = E.startSession(w, { clientId: "nadia" }, T("2026-12-07", 18));
  const log = logOf(live, "2026-12-07");
  assert.deepEqual(log.subs.map(s => s.from).sort(), [...byFrom.keys()].sort());
  const decs = live.decisions.filter(d => d.clientId === "nadia" && d.kind === "exercice_remplace");
  assert.equal(decs.length, byFrom.size);
  assert.ok(decs.every(d => d.rule === EQUIP_RULE), "le coach voit pourquoi : le matériel de l'élève");
  const inProgress = E.todayFor(live, "nadia", T("2026-12-07", 18, 1));
  assert.deepEqual(inProgress?.items.map(i => i.exerciseId), plan.items.map(i => i.exerciseId), "la séance commencée garde ses variantes");
});

test("ED-12 variante sans matériel : le même mouvement d'abord, un repli proche pour les tirages", () => {
  const taken = new Set(["mobilite-hanches"]);
  const sq = equipmentAlternative(/** @type {any} */ ({ id: "i1", name: "Squat goblet", exerciseId: "squat-goblet", alternatives: ["presse-cuisses"] }), [], taken);
  assert.equal(sq?.ex.id, "squat-pdc");
  const tir = equipmentAlternative(/** @type {any} */ ({ id: "i2", name: "Tirage horizontal", exerciseId: "tirage-horizontal" }), [], new Set());
  assert.equal(tir?.ex.id, "superman");
  const el = equipmentAlternative(/** @type {any} */ ({ id: "i2", name: "Tirage horizontal", exerciseId: "tirage-horizontal", alternatives: ["rowing-elastique"] }), ["elastique"], new Set());
  // Celui de sa séance d'abord ; mis d'office depuis la bibliothèque, il n'est pas dit « choisi par le coach » (RC1-08).
  assert.deepEqual([el?.ex.id, el?.byCoach], ["rowing-elastique", false]);
});
