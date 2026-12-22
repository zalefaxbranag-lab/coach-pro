// @ts-check
// Règles propres à un élève (CP-31) : seuil de douleur, montée des charges et séance manquée, fixés par le coach dans la
// fiche de l'élève, passent devant « Ma façon de coacher ». Et la toute première séance d'un élève Essentiel : une
// version découverte de 20 min (CB-13), la séance entière restant à un geste.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { DISCOVERY_WHY, EXPRESS_WHY } from "../../src/engine/agenda.js";
import { clientRules, cleanClientRules } from "../../src/engine/util.js";
import { agendaTexts } from "../../src/engine/decisions.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const MIN = 60000;
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const DAY = "2026-12-07"; // un lundi

/**
 * Nadia, programme « corps entier débutant » le lundi, le mercredi et le vendredi, arrivée le lundi `start` à 9 h.
 * @param {{ start?: string, level?: string, coach?: any, rules?: any, extra?: any }} [o]
 */
function world(o = {}) {
  const t = T(o.start || DAY, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(undefined, undefined, o.coach), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: o.level || "essentiel", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant", ...(o.extra || {}) }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "nadia");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  if (o.rules) {
    const n = E.updateClient(w, { clientId: "nadia", patch: { rules: o.rules } }, t);
    assert.notEqual(n, w, "règles propres enregistrées");
    w = n;
  }
  return w;
}

/**
 * Séance du jour, toutes les séries notées, finie 40 min après. `strong` : haut de la fourchette (15 répétitions, 20 kg
 * au calibrage), sinon 12 répétitions, 8 kg. `sessionId` : une séance choisie (la séance entière).
 * @param {World} w @param {string} day @param {{ strong?: boolean, sessionId?: string }} [o]
 */
function doSession(w, day, o = {}) {
  const t0 = T(day, 18);
  let n = E.startSession(w, { clientId: "nadia", ...(o.sessionId ? { sessionId: o.sessionId } : {}) }, t0);
  assert.notEqual(n, w, `séance du ${day}`);
  const plan = E.todayFor(n, "nadia", t0 + MIN);
  assert.ok(plan);
  let k = 0;
  for (const it of plan.items) for (const s of it.sets) {
    /** @type {any} */
    const a = { clientId: "nadia", itemId: it.itemId, feel: "correct" };
    if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = o.strong ? 15 : 12;
    if (s.kg) a.kg = s.kg; else if (it.target.kind === "calibrage") a.kg = o.strong ? 20 : 8;
    n = E.logSet(n, a, t0 + 2 * MIN + 30000 * k++);
  }
  return E.finishSession(n, { clientId: "nadia", rpe: 6 }, t0 + 40 * MIN);
}

/** Journal d'un jour. @param {World} w @param {string} day */
const logOf = (w, day) => /** @type {any} */ (E.daysOf(w, "nadia")[day]).sessions[0];

/* ---------------- CP-31 : règles propres à un élève ---------------- */

test("CP-31 rulesOf : sans règle propre, celles du coach (le même objet) ; avec, les siennes, sans toucher au coach", () => {
  const w = world();
  const base = E.rulesOf(w);
  assert.equal(E.rulesOf(w, "nadia"), base, "rien de propre : le même objet, aucun calcul de plus");
  assert.equal(E.rulesOf(w, "personne"), base);
  const r = world({ rules: { painThreshold: 3, autoProgression: false, missed: "sauter" } });
  const own = E.rulesOf(r, "nadia");
  assert.deepEqual([own.painThreshold, own.autoProgression, own.missed], [3, false, "sauter"]);
  assert.deepEqual([own.progression, own.deload, own.assistant], [base.progression, base.deload, base.assistant], "le reste vient du coach");
  const coach = E.rulesOf(r);
  assert.deepEqual([coach.painThreshold, coach.autoProgression, coach.missed], [4, true, "decaler"], "« Ma façon de coacher » ne bouge pas");
  assert.equal(E.rulesOf(r, "nadia"), own, "mémorisé : le même objet à chaque appel");
  // Mêmes valeurs que le coach : ses règles à lui, le même objet.
  const c = E.clientOf(w, "nadia");
  assert.ok(c);
  assert.equal(clientRules(base, { ...c, rules: { painThreshold: 4, missed: "decaler" } }), base);
  // Le coach change ses règles : l'élève suit, sauf pour ce qui lui est propre.
  const moved = E.setCoachRules(r, { rules: { painThreshold: 6, missed: "rattraper_weekend", autoProgression: true } }, T(DAY, 12));
  assert.deepEqual([E.rulesOf(moved).painThreshold, E.rulesOf(moved, "nadia").painThreshold, E.rulesOf(moved, "nadia").missed], [6, 3, "sauter"]);
  assert.deepEqual(cleanClientRules({ painThreshold: 12, autoProgression: "oui", missed: "x" }), null);
  assert.deepEqual(cleanClientRules({ painThreshold: 2.6, autoProgression: false }), { painThreshold: 3, autoProgression: false });
});

test("CP-31 updateClient rules : fusion, retour à la règle du coach, effacement, et refus de tout le reste", () => {
  let w = world();
  w = E.updateClient(w, { clientId: "nadia", patch: { rules: { painThreshold: 3 } } }, T(DAY, 10));
  assert.deepEqual(E.clientOf(w, "nadia")?.rules, { painThreshold: 3 });
  w = E.updateClient(w, { clientId: "nadia", patch: { rules: { missed: "sauter" } } }, T(DAY, 10, 1));
  assert.deepEqual(E.clientOf(w, "nadia")?.rules, { painThreshold: 3, missed: "sauter" }, "le patch se fond dans ses règles");
  w = E.updateClient(w, { clientId: "nadia", patch: { rules: { painThreshold: null } } }, T(DAY, 10, 2));
  assert.deepEqual(E.clientOf(w, "nadia")?.rules, { missed: "sauter" }, "null : la règle du coach reprend");
  assert.equal(E.rulesOf(w, "nadia").painThreshold, 4);
  for (const bad of [{ painThreshold: 11 }, { painThreshold: 0 }, { painThreshold: 2.5 }, { painThreshold: "3" }, { autoProgression: "non" }, { missed: "plus_tard" }, { seuil: 3 }, [1], "x", 3]) {
    assert.equal(E.updateClient(w, { clientId: "nadia", patch: { rules: /** @type {any} */ (bad) } }, T(DAY, 11)), w, JSON.stringify(bad));
  }
  assert.equal(E.updateClient(w, { clientId: "nadia", patch: { rules: { missed: "sauter" } } }, T(DAY, 11)), w, "rien ne change : le même monde");
  assert.equal(E.updateClient(w, { clientId: "personne", patch: { rules: { missed: "decaler" } } }, T(DAY, 11)), w);
  w = E.updateClient(w, { clientId: "nadia", patch: { rules: null } }, T(DAY, 12));
  assert.ok(!("rules" in /** @type {any} */ (E.clientOf(w, "nadia"))), "rules: null les efface toutes");
  assert.equal(E.rulesOf(w, "nadia"), E.rulesOf(w));
  // La dernière règle propre remise à null : plus de règles propres du tout.
  w = E.updateClient(w, { clientId: "nadia", patch: { rules: { autoProgression: false } } }, T(DAY, 13));
  assert.deepEqual(E.clientOf(w, "nadia")?.rules, { autoProgression: false });
  w = E.updateClient(w, { clientId: "nadia", patch: { rules: { autoProgression: null } } }, T(DAY, 13, 1));
  assert.ok(!("rules" in /** @type {any} */ (E.clientOf(w, "nadia"))));
});

test("CP-31 seuil propre : une douleur à 3/10 met la séance en prudent et envoie la carte Sécurité « au seuil fixé pour Nadia »", () => {
  const t0 = T(DAY, 18);
  // Seuil du coach (4) : une douleur à 3 reste une gêne, aucune carte, la séance continue telle quelle.
  let c = E.startSession(world(), { clientId: "nadia" }, t0);
  c = E.reportPain(c, { clientId: "nadia", zone: "genou", score: 3 }, t0 + 5 * MIN);
  assert.ok(!E.queue(c, t0 + 6 * MIN).some(q => q.type === "securite"));
  assert.notEqual(E.todayFor(c, "nadia", t0 + 6 * MIN)?.mode, "prudente");
  // Seuil propre (3) : prudent, exercices du genou remplacés, carte Sécurité qui dit de quel seuil il s'agit.
  let w = E.startSession(world({ rules: { painThreshold: 3 } }), { clientId: "nadia" }, t0);
  w = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 3 }, t0 + 5 * MIN);
  const plan = E.todayFor(w, "nadia", t0 + 6 * MIN);
  assert.ok(plan);
  assert.equal(plan.mode, "prudente");
  const card = E.queue(w, t0 + 6 * MIN).find(q => q.type === "securite");
  assert.ok(card, "carte Sécurité");
  assert.match(card.why, /au seuil fixé pour Nadia \(3\/10\)/);
  assert.doesNotMatch(card.why, /ton seuil/);
  const SUB = ["exercice_remplace", "exercice_retire"];
  const subs = w.decisions.filter(d => d.clientId === "nadia" && SUB.includes(d.kind));
  assert.ok(subs.length > 0, "au moins un exercice du genou remplacé");
  for (const d of subs) assert.match(String(d.rule), /^Douleur au-dessus du seuil fixé pour Nadia \(3\/10\)/);
  // Le seuil du coach seul : « ton seuil ».
  let k = E.startSession(world(), { clientId: "nadia" }, t0);
  k = E.reportPain(k, { clientId: "nadia", zone: "genou", score: 4 }, t0 + 5 * MIN);
  const kc = E.queue(k, t0 + 6 * MIN).find(q => q.type === "securite");
  assert.ok(kc);
  assert.match(kc.why, /à ton seuil \(4\/10\)/);
  const kSubs = k.decisions.filter(d => SUB.includes(d.kind));
  assert.ok(kSubs.length > 0);
  for (const d of kSubs) assert.match(String(d.rule), /^Douleur au-dessus de ton seuil \(4\/10\)/);
});

test("CP-31 montée des charges : automatique chez le coach, à valider pour Nadia (et l'inverse)", () => {
  /** @param {World} w */
  const strongWeek = w => [DAY, addDays(DAY, 2), addDays(DAY, 4), addDays(DAY, 7), addDays(DAY, 9), addDays(DAY, 11)].reduce((x, d) => doSession(x, d, { strong: true }), w);
  const hausses = (/** @type {World} */ w) => w.decisions.filter(d => d.clientId === "nadia" && d.kind === "hausse_charge");
  const own = hausses(strongWeek(world({ rules: { autoProgression: false } })));
  assert.ok(own.length >= 1, "des hausses");
  assert.ok(own.every(d => d.status === "proposee"), "proposées au coach, rien ne bouge sans son accord");
  const coachAuto = hausses(strongWeek(world()));
  assert.ok(coachAuto.length >= 1 && coachAuto.every(d => d.status === "appliquee"), "règle du coach : appliquées");
  const inverse = hausses(strongWeek(world({ coach: { autoProgression: false }, rules: { autoProgression: true } })));
  assert.ok(inverse.length >= 1 && inverse.every(d => d.status === "appliquee"), "le coach valide d'habitude, mais pas pour Nadia");
});

test("CP-31 séance manquée : sa règle propre (sauter) passe devant celle du coach (décaler), et le reçu le dit", () => {
  // Séance A faite le lundi (la séance entière), rien le mercredi : vendredi matin, la synchronisation applique la règle.
  const full = (/** @type {World} */ w) => doSession(w, DAY, { sessionId: /** @type {string} */ (E.agendaFor(w, "nadia", T(DAY, 9))?.today.sessionId) });
  const fri = T(addDays(DAY, 4), 8);
  const coach = E.syncWorld(full(world()), fri);
  assert.ok(coach.decisions.some(d => d.kind === "seance_decalee"));
  const decal = coach.decisions.find(d => d.kind === "seance_decalee");
  assert.equal(decal?.rule, "Séance manquée : décaler (ta règle).");
  const w = E.syncWorld(full(world({ rules: { missed: "sauter" } })), fri);
  assert.ok(!w.decisions.some(d => d.kind === "seance_decalee"), "pas décalée");
  const saut = w.decisions.find(d => d.kind === "seance_sautee");
  assert.ok(saut, "sautée");
  assert.equal(saut.rule, "Séance manquée : passer à la suivante (règle fixée pour Nadia).");
  assert.equal(E.agendaFor(w, "nadia", fri)?.today.name, "Séance C", "on passe directement à la suivante");
  // Les textes sans prénom restent ceux du coach.
  assert.equal(agendaTexts({ kind: "seance_sautee", date: DAY, sessionId: "s", name: "Séance B", nextId: "c", nextName: "Séance C" }).rule, "Séance manquée : passer à la suivante (ta règle).");
});

/* ---------------- CB-13 : première séance découverte d'un élève Essentiel ---------------- */

test("CB-13 nouvel élève Essentiel : la première séance est une découverte de 20 min, sans décision ni reprise", () => {
  const now = T(DAY, 10);
  let w = E.syncWorld(world(), now);
  const ag = E.agendaFor(w, "nadia", now);
  assert.ok(ag);
  assert.deepEqual([ag.today.kind, ag.today.name, !!ag.today.express, !!ag.today.discovery], ["seance", "Séance A", true, true]);
  assert.equal(ag.today.why, DISCOVERY_WHY);
  assert.notEqual(ag.today.why, EXPRESS_WHY);
  assert.deepEqual(ag.events, [], "aucun événement : ce n'est pas une reprise");
  assert.equal(w.decisions.filter(d => d.clientId === "nadia" && d.kind === "seance_express").length, 0);
  // Seule la première séance prévue est en découverte : mercredi, la séance entière.
  const wed = ag.days.find(d => d.date === addDays(DAY, 2));
  assert.deepEqual([wed?.name, !!wed?.express, !!wed?.discovery], ["Séance B", false, false]);
  const plan = E.todayFor(w, "nadia", now);
  assert.ok(plan);
  assert.deepEqual([!!plan.express, !!plan.discovery, plan.minutes], [true, true, 20]);
  assert.equal(plan.blocks[0].type, "mobilite", "l'échauffement d'abord");
  const main = plan.items.filter(it => it.blockType !== "mobilite");
  assert.equal(main.length, 3);
  assert.ok(main.every(it => it.sets.length <= 2));
  assert.match(plan.why, /^Ta première séance, en version découverte : 5 min pour te dérouiller, puis 3 exercices/);
  assert.match(plan.why, /La séance entière viendra la fois suivante\.$/);
  assert.doesNotMatch(plan.why, /pause|raté/);
  // La séance choisie explicitement (« Faire la séance entière ») : la séance entière.
  const whole = E.todayFor(w, "nadia", now, { sessionId: /** @type {string} */ (ag.today.sessionId) });
  assert.ok(whole);
  assert.deepEqual([!!whole.express, !!whole.discovery], [false, false]);
  assert.ok(whole.minutes > 20 && whole.items.length > plan.items.length);
  // Commencée : le journal garde la découverte jusqu'au bout.
  w = E.startSession(w, { clientId: "nadia" }, T(DAY, 18));
  const log = logOf(w, DAY);
  assert.deepEqual([log.express, log.discovery], [true, true]);
  const live = E.todayFor(w, "nadia", T(DAY, 18, 1));
  assert.ok(live && live.inProgress && live.express && live.discovery);
  assert.deepEqual(live.items.map(i => [i.itemId, i.sets.length]), plan.items.map(i => [i.itemId, i.sets.length]));
});

test("CB-13 après la découverte, la séance entière ; une fois la séance entière faite d'emblée, plus de découverte", () => {
  let w = doSession(world(), DAY);
  assert.equal(logOf(w, DAY).discovery, true);
  const wed = T(addDays(DAY, 2), 10);
  w = E.syncWorld(w, wed);
  const ag = E.agendaFor(w, "nadia", wed);
  assert.ok(ag);
  assert.deepEqual([ag.today.name, !!ag.today.express, !!ag.today.discovery], ["Séance B", false, false]);
  const plan = E.todayFor(w, "nadia", wed);
  assert.ok(plan && !plan.express && !plan.discovery && plan.minutes > 20);
  // « Faire la séance entière » dès la première fois : séance A entière, et mercredi la B entière aussi.
  const v0 = world();
  const sid = /** @type {string} */ (E.agendaFor(v0, "nadia", T(DAY, 9))?.today.sessionId);
  let v = doSession(v0, DAY, { sessionId: sid });
  const vLog = logOf(v, DAY);
  assert.deepEqual([!!vLog.express, !!vLog.discovery], [false, false]);
  v = E.syncWorld(v, wed);
  const vAg = E.agendaFor(v, "nadia", wed);
  assert.deepEqual([vAg?.today.name, !!vAg?.today.express, !!vAg?.today.discovery], ["Séance B", false, false]);
});

test("CB-13 jamais en Complet, jamais en présentiel, jamais pour un élève qui a déjà une séance comptée", () => {
  const now = T(DAY, 10);
  const complet = E.agendaFor(world({ level: "complet" }), "nadia", now);
  assert.deepEqual([!!complet?.today.express, !!complet?.today.discovery], [false, false]);
  const pres = E.agendaFor(world({ extra: { format: "presentiel" } }), "nadia", now);
  assert.ok(pres);
  assert.ok(!pres.days.some(d => d.discovery), "le coach mène la séance en présentiel");
  // Hybride, le lundi avec le coach : la découverte ne glisse pas au mercredi (seule la première séance prévue la reçoit).
  const hyb = E.agendaFor(world({ extra: { format: "hybride", coachDays: [1] } }), "nadia", now);
  assert.ok(hyb);
  assert.ok(!hyb.days.some(d => d.discovery));
  // Une séance comptée, même d'un ancien programme : plus de découverte.
  let w = doSession(world({ level: "complet" }), DAY);
  w = E.updateClient(w, { clientId: "nadia", patch: { level: "essentiel" } }, T(DAY, 20));
  assert.equal(E.clientOf(w, "nadia")?.level, "essentiel");
  const later = E.agendaFor(w, "nadia", T(addDays(DAY, 2), 10));
  assert.ok(later);
  assert.ok(!later.days.some(d => d.discovery));
});

test("CB-13 inscrit un jeudi (repos) : la première séance proposée dès aujourd'hui et vendredi, toujours en découverte", () => {
  const thu = addDays(DAY, 3);
  const w = world({ start: thu });
  const ag = E.agendaFor(w, "nadia", T(thu, 10));
  assert.ok(ag);
  // Jeudi (repos) : la première séance (celle du vendredi, selon les jours du programme) est proposée dès aujourd'hui,
  // en découverte, et vendredi la même.
  assert.deepEqual([ag.today.first, !!ag.today.express, !!ag.today.discovery], [true, true, true]);
  assert.match(ag.today.why || "", /Ta première séance : une version découverte de 20 min/);
  const fri = ag.days.find(d => d.date === addDays(thu, 1));
  assert.deepEqual([fri?.name, !!fri?.discovery], [ag.today.name, true]);
  assert.ok(!ag.days.some(d => d.discovery && d.date > addDays(thu, 1)), "une seule découverte");
  const plan = E.todayFor(w, "nadia", T(thu, 10));
  const friPlan = E.todayFor(w, "nadia", T(addDays(thu, 1), 10));
  assert.ok(plan && friPlan);
  assert.deepEqual([plan.minutes, !!plan.discovery], [friPlan.minutes, !!friPlan.discovery], "même version partout");
});
