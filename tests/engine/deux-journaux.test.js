// @ts-check
// La même séance, le même jour, notée des deux côtés (RC1-14) : l'élève dans son app, sans réseau, et le coach avec « Séance faite avec
// moi ». Elle a deux journaux, un par téléphone, et elle ne compte qu'une fois : semaine, historique, forfait, argent, suite du programme.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { merge3 } from "../../src/sync/merge.js";
import { sharedDay } from "../../src/sync/proj.js";
import { sessionsDone } from "../../src/views/coach/activity-data.js";
import { pastOf } from "../../src/views/coach/client-sessions.js";
import { clientDossier } from "../../src/views/coach/settings-backup.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris", DAY = "2027-01-14", MON = "2027-01-11"; // jeudi
/** @param {string} key @param {number} h @param {number} [m] */
const T = (key, h, m = 0) => tsAt(key, h, m, TZ);
const C = (/** @type {World} */ w) => /** @type {any} */ (E.clientOf(w, "marc"));
const P = (/** @type {World} */ w) => /** @type {any} */ (E.programFor(w, "marc"));
const pays = (/** @type {World} */ w) => C(w).billing.payments.map((/** @type {any} */ p) => `${p.kind} ${p.status} ${p.amount}`);

/** Marc, en présentiel et à distance, arrivé le lundi : le même suivi sur les deux téléphones. @param {any} billing @param {any} [more] @returns {{ coach: World, eleve: World }} */
function two(billing, more = {}) {
  const t = T(MON, 9);
  /** @type {World} */
  let w = /** @type {any} */ ({ v: 1, ns: "pro", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
  w = E.addClient(w, { firstName: "Marc", level: "complet", timezone: TZ, id: "marc", templateId: "tpl-fullbody-debutant", format: "hybride", ...more }, t);
  w = E.setBilling(w, { clientId: "marc", start: MON, nextDue: null, ...billing }, t);
  w = E.syncWorld(E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, T(MON, 9, 30)), T(MON, 10));
  return { coach: w, eleve: /** @type {any} */ ({ ...w, ns: "suivi", me: { clientId: "marc" } }) };
}
/** Toutes les séries d'une séance, comme prévu. @param {World} w @param {string} sid */
const sets = (w, sid) => P(w).sessions.find((/** @type {any} */ s) => s.id === sid).blocks.flatMap((/** @type {any} */ b) => b.items).flatMap((/** @type {any} */ it) => [1, 2].map(set => ({ itemId: it.id, set, reps: 10, kg: 20 })));
/** L'élève la fait dans son app, sans réseau. @param {World} w @param {string} sid @param {number} t @param {number} [n] nombre de séries */
function trains(w, sid, t, n = Infinity) {
  let x = E.startSession(w, { clientId: "marc", sessionId: sid }, t);
  for (const [i, s] of sets(w, sid).slice(0, n).entries()) x = E.logSet(x, { clientId: "marc", ...s }, t + (i + 1) * 60000);
  return E.finishSession(x, { clientId: "marc", rpe: 7, note: "Belle séance" }, t + 40 * 60000);
}
/** Ce que l'autre téléphone reçoit : la journée fusionnée, comme la liaison le fait. @param {World} base @param {World} coach @param {World} eleve @param {string} [day] */
function joined(base, coach, eleve, day = DAY) {
  const was = (base.days.marc || {})[day] || { date: day, sessions: [] }, mine = coach.days.marc[day], his = sharedDay(eleve, C(eleve), day);
  const d = /** @type {any} */ (merge3(was, mine, his));
  const put = (/** @type {World} */ w) => /** @type {World} */ ({ ...w, days: { ...w.days, marc: { ...w.days.marc, [day]: d } } });
  return { coach: put(coach), eleve: put(eleve) };
}
const logs = (/** @type {World} */ w, day = DAY) => w.days.marc[day].sessions.length;
const tally = (/** @type {World} */ w, now = T(DAY, 20)) => E.weekTally(C(w), P(w), E.daysOf(w, "marc"), MON, E.todayOf(C(w), now)).done;

test("notée par l'élève sans réseau et par le coach : une séance partout, sur les deux téléphones, et rien à trancher", () => {
  const { coach, eleve } = two({ formula: "forfait", price: 450, sessionsTotal: 10 }), sid = P(coach).sessions[1].id, now = T(DAY, 20);
  const did = trains(eleve, sid, T(DAY, 10)), noted = E.logSessionForClient(coach, { clientId: "marc", date: DAY, sessionId: sid, sets: sets(coach, sid) }, T(DAY, 12));
  assert.equal(E.forfaitUsage(C(noted).billing)?.used, 1);
  const both = joined(coach, noted, did), c = E.syncWorld(E.syncWorld(both.coach, now), now + 60000), e = E.syncWorld(both.eleve, now);
  for (const w of [c, e]) {
    assert.equal(logs(w), 2, "les deux journaux restent, chacun le sien");
    assert.equal(tally(w), 1, "la semaine");
    assert.deepEqual(E.sessionList(E.daysOf(w, "marc")).map(s => [s.log.by === "coach", s.log.rpe, s.log.note]), [[false, 7, "Belle séance"]], "l'historique, avec les mots de l'élève");
    const m = E.metrics(C(w), E.daysOf(w, "marc"), MON, addDays(MON, 6), { program: P(w), today: DAY });
    assert.deepEqual([m.done, m.byCoach, m.sets > 0], [1, 1, true]);
    const file = clientDossier(w, "marc", now);
    assert.match(file, /SÉANCES FAITES \(1\)/, "le dossier que le coach exporte la compte une fois");
    assert.match(file, /effort 7\/10, avec le coach/);
    assert.equal(m.tonnage, E.metrics(C(noted), E.daysOf(noted, "marc"), MON, addDays(MON, 6), { program: P(w), today: DAY }).tonnage, "le volume d'une séance, pas de deux");
    // La suite du programme : la même qu'avec un seul journal.
    const next = (/** @type {World} */ x) => { const n = E.agendaFor(x, "marc", now)?.next; return n && `${n.date} ${n.sessionId}`; };
    assert.equal(next(w), next(noted));
    assert.equal(E.canStartSession(w, "marc", now).why.startsWith("Deuxième"), true, "la prochaine d'aujourd'hui serait la deuxième, pas la troisième");
  }
  // L'argent : une seule décomptée, aucune question, ni sur la fiche ni dans « Aujourd'hui ».
  assert.equal(E.forfaitUsage(C(c).billing)?.used, 1);
  assert.deepEqual(E.uncountedSessions(c, C(c), DAY), []);
  assert.equal(E.moneyAsks(c, C(c), now).counted, 0);
  assert.equal(E.queue(c, now, { all: true }).some(x => /pas compt/.test(x.title)), false);
  // Le compte du coach, tous élèves ensemble, et « avec toi ».
  assert.deepEqual([sessionsDone(c, MON, DAY), sessionsDone(c, MON, DAY, undefined, true), pastOf(c, C(c), now).length], [1, 1, 1]);
  // Même demandé à la main, elle ne se compte pas deux fois.
  const his = c.days.marc[DAY].sessions.find(l => l.by !== "coach");
  assert.equal(E.billSession(c, { clientId: "marc", date: DAY, logId: /** @type {any} */ (his).id }, now), c);
});

test("à la séance : un seul paiement ; offerte par le coach, elle le reste ; retirée par lui, celle de l'élève compte une fois", () => {
  const { coach, eleve } = two({ formula: "seance", price: 45 }), sid = P(coach).sessions[0].id, now = T(DAY, 20);
  const did = trains(eleve, sid, T(DAY, 10)), noted = E.logSessionForClient(coach, { clientId: "marc", date: DAY, sessionId: sid, sets: sets(coach, sid) }, T(DAY, 12));
  const mine = noted.days.marc[DAY].sessions[0].id;
  assert.deepEqual(pays(noted), ["seance en_attente 45"]);
  const c = E.syncWorld(joined(coach, noted, did).coach, now);
  assert.deepEqual(pays(c), ["seance en_attente 45"]);
  assert.deepEqual(E.uncountedSessions(c, C(c), DAY), []);
  // Offerte : le journal de l'élève, arrivé après, ne la fait pas payer.
  const free = E.offerSession(E.removePayment(noted, { clientId: "marc", paymentId: C(noted).billing.payments[0].id }, now), { clientId: "marc", logId: mine });
  assert.deepEqual(pays(free), []);
  const f = E.syncWorld(joined(coach, free, did).coach, now);
  assert.deepEqual([pays(f), E.uncountedSessions(f, C(f), DAY)], [[], []]);
  // Le coach retire la sienne : l'élève l'a bien faite, elle se compte, une fois.
  const back = E.syncWorld(E.removeSession(c, { clientId: "marc", date: DAY, logId: mine }, now), now + 60000);
  assert.deepEqual([logs(back), pays(back), tally(back)], [1, ["seance en_attente 45"], 1]);
});

test("changer de formule ne la compte pas deux fois ; le journal le plus complet se lit", () => {
  const { coach, eleve } = two({ formula: "mensuel", price: 80 }), sid = P(coach).sessions[0].id, now = T(DAY, 20);
  const noted = E.logSessionForClient(coach, { clientId: "marc", date: DAY, sessionId: sid, sets: sets(coach, sid) }, T(DAY, 12));
  const part = joined(coach, noted, trains(eleve, sid, T(DAY, 10), 2)).coach;
  assert.deepEqual(E.sessionList(E.daysOf(part, "marc")).map(s => s.log.by), ["coach"], "deux séries chez l'élève, toute la séance chez le coach");
  const c = E.syncWorld(joined(coach, noted, trains(eleve, sid, T(DAY, 10))).coach, now);
  const f = E.freshFormula(c, C(c), now, "forfait");
  assert.equal(f?.visits.length, 1);
  // Prise par erreur : revenu à la séance, un seul paiement pour cette journée.
  const n = E.syncWorld(E.changeFormula(c, { clientId: "marc", formula: "seance", price: 45 }, now), now + 60000);
  assert.deepEqual(pays(n).filter((/** @type {string} */ p) => p.startsWith("seance")), ["seance en_attente 45"]);
});

test("deux séances différentes le même jour restent deux ; un vieux monde sans jumelles se lit comme avant", () => {
  const { coach, eleve } = two({ formula: "forfait", price: 450, sessionsTotal: 10 }), [a, b] = P(coach).sessions, now = T(DAY, 20);
  const noted = E.logSessionForClient(coach, { clientId: "marc", date: DAY, sessionId: a.id, sets: sets(coach, a.id) }, T(DAY, 12));
  const c = E.syncWorld(joined(coach, noted, trains(eleve, b.id, T(DAY, 10))).coach, now);
  assert.equal(tally(c), 2);
  assert.equal(E.uncountedSessions(c, C(c), DAY).length, 1, "là, le coach décide");
  // La démo n'a aucune séance en double : chaque jour se lit tel quel.
  const demo = simulate({ now: T("2026-12-21", 9, 30) });
  for (const id in demo.days) for (const k in demo.days[id]) { const d = demo.days[id][k]; assert.deepEqual(E.visitsOf(d), Array.isArray(d.sessions) ? d.sessions : []); }
});

test("« Avec mon accord » : la hausse que chaque téléphone a calculée se demande une fois", () => {
  const { coach, eleve } = two({ formula: "forfait", price: 450, sessionsTotal: 10 }), now = T(DAY, 20);
  const ask = (/** @type {World} */ w) => E.setCoachRules(w, { rules: { autoProgression: false } }, T(MON, 10));
  const c0 = ask(coach), e0 = ask(eleve), s = P(c0).sessions[0], sid = s.id;
  const all = s.blocks.flatMap((/** @type {any} */ b) => b.items).flatMap((/** @type {any} */ it) => Array.from({ length: it.sets || 3 }, (_, i) => ({ itemId: it.id, set: i + 1, reps: it.repsMax || 12, kg: 40 })));
  let did = E.startSession(e0, { clientId: "marc", sessionId: sid }, T(DAY, 10));
  for (const [i, x] of all.entries()) did = E.logSet(did, { clientId: "marc", ...x }, T(DAY, 10) + (i + 1) * 60000);
  did = E.finishSession(did, { clientId: "marc", rpe: 6 }, T(DAY, 11));
  const noted = E.logSessionForClient(c0, { clientId: "marc", date: DAY, sessionId: sid, sets: all }, T(DAY, 12));
  const asks = (/** @type {World} */ w, /** @type {number} */ t) => E.queue(w, t).filter(x => x.type === "decision").map(x => x.title);
  const alone = asks(noted, now);
  assert.equal(alone.length, 1, "des hausses à valider, avec un seul journal");
  // Les propositions des deux téléphones, comme la liaison les réunit.
  const ids = new Set(noted.decisions.map(d => d.id));
  const c = E.syncWorld({ ...joined(c0, noted, did).coach, decisions: [...noted.decisions, ...did.decisions.filter(d => !ids.has(d.id))] }, now);
  assert.ok(c.decisions.length > noted.decisions.length, "chaque journal a proposé les siennes");
  assert.deepEqual(asks(c, now), alone);
  // Validées : plus rien à valider, ni les jumelles.
  const card = E.queue(c, now).find(x => x.type === "decision");
  assert.deepEqual(asks(E.syncWorld(E.resolveCard(c, /** @type {any} */ (card).id, "approuver", now), now + 60000), now + 60000), []);
});
