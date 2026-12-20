// @ts-check
// Un programme commence à son assignation : les jours d'avant ne sont jamais « manqués » pour lui et ne font pas
// avancer sa rotation ; la première séance proposée est la séance A, au prochain jour d'entraînement.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate, demoCoach } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const NOW = Date.parse("2026-12-20T09:30:00Z"); // dimanche 20 décembre, 10 h 30 à Paris
/** @param {any} p */
const assignedAt = p => (p ? p.assignedAt : undefined);
/** Séances faites (date|journal) d'un agenda. @param {any} ag @returns {string[]} */
const doneOf = ag => ag.days.filter((/** @type {any} */ d) => d.status === "faite").map((/** @type {any} */ d) => `${d.date}|${d.logId}`);

test("Anne (démo du 20 déc.) : nouveau programme → rien de « manqué » avant l'assignation, séance A lundi", () => {
  const w = simulate({ seed: 20261220, now: NOW });
  const old = E.programFor(w, "anne");
  assert.ok(old);
  const before = E.agendaFor(w, "anne", NOW);
  assert.ok(before);
  const w2 = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["anne"] }, NOW);
  const p = E.programFor(w2, "anne");
  assert.ok(p && p.id !== old.id && p.templateId === "tpl-fullbody-debutant");
  assert.equal(assignedAt(p), NOW, "copie datée de son assignation");
  assert.ok(w2.programs.some(x => x.id === old.id), "l'ancienne copie reste (historique)");
  assert.deepEqual(p.schedule, { mode: "fixe", days: [1, 3, 5] });

  const ag = E.agendaFor(w2, "anne", NOW);
  assert.ok(ag);
  const fri = ag.days.find(d => d.date === "2026-12-18");
  assert.ok(fri);
  assert.notEqual(fri.status, "manquee", "le vendredi 18 précède l'assignation");
  assert.deepEqual(ag.days.filter(d => d.date < ag.date && d.status === "manquee"), [], "aucun jour manqué avant l'assignation");
  assert.deepEqual(ag.events, [], "aucun événement d'agenda pour l'ancien planning");
  assert.deepEqual(doneOf(ag), doneOf(before), "les séances faites restent faites");
  // Première séance : A, lundi 21 ; puis B, C, A.
  assert.equal(ag.today.kind, "repos");
  assert.deepEqual(ag.next, { date: "2026-12-21", sessionId: p.sessions[0].id, name: p.sessions[0].name });
  const coming = ag.days.filter(d => d.date >= "2026-12-21" && d.kind === "seance").slice(0, 4).map(d => `${d.date}:${d.name}`);
  assert.deepEqual(coming, [`2026-12-21:${p.sessions[0].name}`, `2026-12-23:${p.sessions[1].name}`, `2026-12-25:${p.sessions[2].name}`, `2026-12-28:${p.sessions[0].name}`]);
  // Le message promet « Il commence à ta prochaine séance » ; la synchro ne crée aucune décision pour l'ancien planning.
  assert.match(String(w2.messages[w2.messages.length - 1].text), /Il commence à ta prochaine séance\.$/);
  const synced = E.syncWorld(w2, NOW + 3600000);
  assert.equal(synced.decisions.filter(d => d.clientId === "anne").length, w2.decisions.filter(d => d.clientId === "anne").length);
  // Ni carte de décrochage, ni séance manquée dans les mesures, à cause du changement.
  assert.ok(!E.queue(w2, NOW).some(c => c.clientId === "anne" && c.type === "decrochage"));
  const c = E.clientOf(w2, "anne");
  assert.ok(c);
  const m = E.metrics(c, E.daysOf(w2, "anne"), "2026-12-07", "2026-12-20", { program: p, today: "2026-12-20" });
  assert.deepEqual(m.missed, []);
  // Lundi : la séance du jour est la A.
  assert.equal(E.todayFor(w2, "anne", tsAt("2026-12-21", 9, 0, TZ))?.sessionId, p.sessions[0].id);
});

/** Monde d'un élève, programme à jours fixes (lundi, mercredi, vendredi) assigné le `start` à 8 h. @param {string} start */
function world(start) {
  const t = tsAt(start, 6, 0, TZ);
  /** @type {World} */
  const w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  const added = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  return fixed(E.acceptInvite(added, { code: /** @type {any} */ (added.clients[0].invite).code }, t), t);
}
/** Jours fixes lundi, mercredi, vendredi. @param {World} w @param {number} t */
function fixed(w, t) {
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}
/** Séance du jour faite à h heures. @param {World} w @param {string} key @param {number} h */
function train(w, key, h) {
  let x = E.startSession(w, { clientId: "alex" }, tsAt(key, h, 0, TZ));
  assert.notEqual(x, w, `séance du ${key}`);
  const it = E.todayFor(x, "alex", tsAt(key, h, 5, TZ))?.items.find(i => i.sets.length);
  assert.ok(it);
  x = E.logSet(x, { clientId: "alex", itemId: it.itemId, reps: 10, kg: it.sets[0].kg }, tsAt(key, h, 10, TZ));
  return E.finishSession(x, { clientId: "alex", rpe: 7 }, tsAt(key, h, 50, TZ));
}

test("assignation un jour où une séance est déjà faite : la journée reste faite, la A vient au prochain jour d'entraînement", () => {
  let w = world("2026-11-02"); // lundi
  for (const key of ["2026-11-02", "2026-11-04", "2026-11-06", "2026-11-09"]) w = train(w, key, 7);
  const oldDone = E.daysOf(w, "alex")["2026-11-09"]?.sessions?.[0];
  assert.ok(oldDone && oldDone.status === "faite");
  // Lundi 9, 18 h : nouveau programme, alors que la séance du matin (ancien programme) est faite.
  const at = tsAt("2026-11-09", 18, 0, TZ);
  w = fixed(E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["alex"] }, at), at);
  const p = E.programFor(w, "alex");
  assert.ok(p && p.templateId === "tpl-haut-bas");
  assert.equal(assignedAt(p), at, "updateProgram garde la date d'assignation");
  const ag = E.agendaFor(w, "alex", at + 60000);
  assert.ok(ag);
  assert.equal(ag.today.kind, "faite", "la séance du matin reste faite");
  assert.equal(ag.today.logId, oldDone.id);
  assert.equal(E.canStartSession(w, "alex", at + 60000).second, true, "une deuxième séance est signalée (K10)");
  assert.deepEqual(ag.next, { date: "2026-11-11", sessionId: p.sessions[0].id, name: p.sessions[0].name });
  assert.deepEqual(ag.days.filter(d => d.status === "manquee"), []);
  assert.equal(ag.days.filter(d => d.status === "faite").length, 4, "l'historique reste celui de l'ancien programme");
  // Mercredi : séance A du nouveau programme ; vendredi : la B.
  assert.equal(E.todayFor(w, "alex", tsAt("2026-11-11", 9, 0, TZ))?.sessionId, p.sessions[0].id);
  w = train(w, "2026-11-11", 9);
  assert.equal(E.todayFor(w, "alex", tsAt("2026-11-13", 9, 0, TZ))?.sessionId, p.sessions[1].id);
});

test("assignation le matin d'un jour d'entraînement, rien de fait : la séance A, aujourd'hui", () => {
  let w = world("2026-11-02");
  w = train(w, "2026-11-02", 7);
  const at = tsAt("2026-11-04", 6, 0, TZ); // mercredi 6 h
  w = fixed(E.assignProgram(w, { templateId: "tpl-haut-bas", clientIds: ["alex"] }, at), at);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  const ag = E.agendaFor(w, "alex", at);
  assert.ok(ag);
  assert.equal(ag.today.kind, "seance");
  assert.equal(ag.today.sessionId, p.sessions[0].id);
  assert.equal(E.todayFor(w, "alex", at)?.sessionId, p.sessions[0].id);
  assert.equal(ag.days.find(d => d.date === "2026-11-02")?.status, "faite");
});

test("réassignation du même programme : nouvelle copie, la rotation repart de la séance du jour, l'historique reste fait", () => {
  let w = world("2026-11-02");
  const first = E.programFor(w, "alex");
  assert.ok(first);
  for (const key of ["2026-11-02", "2026-11-04", "2026-11-06", "2026-11-09"]) w = train(w, key, 7);
  const at = tsAt("2026-11-10", 9, 0, TZ); // mardi
  // Rotation en cours : A, B, C, A → la prochaine serait la B.
  assert.equal(E.agendaFor(w, "alex", at)?.next?.sessionId, first.sessions[1].id);
  const w2 = fixed(E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["alex"] }, at), at);
  const p = E.programFor(w2, "alex");
  assert.ok(p && p.id !== first.id && p.templateId === first.templateId);
  assert.equal(assignedAt(p), at);
  const ag = E.agendaFor(w2, "alex", at);
  assert.ok(ag);
  assert.equal(ag.next?.date, "2026-11-11");
  // Rythme fixe, 3 séances sur 3 jours (lundi, mercredi, vendredi) : le premier jour d'entraînement reçoit la séance de
  // son jour (demande 7) ; mercredi → la deuxième de la liste, puis vendredi la troisième, lundi la première.
  assert.equal(ag.next?.sessionId, p.sessions[1].id, "mercredi : la séance du mercredi");
  assert.deepEqual(ag.days.filter(d => d.kind === "seance" && d.date >= "2026-11-11").slice(0, 3).map(d => d.sessionId), [p.sessions[1].id, p.sessions[2].id, p.sessions[0].id]);
  assert.equal(ag.days.filter(d => d.status === "faite").length, 4);
  assert.deepEqual(ag.days.filter(d => d.status === "manquee"), []);
  // Même instant, deux fois : deux copies distinctes, la dernière est la bonne.
  const w3 = E.assignProgram(w2, { templateId: "tpl-fullbody-debutant", clientIds: ["alex"] }, at);
  assert.notEqual(E.programFor(w3, "alex")?.id, p.id);
  assert.equal(new Set(w3.programs.map(x => x.id)).size, w3.programs.length);
});

test("la date d'assignation survit aux modifications et aux mises à jour du modèle", () => {
  let w = world("2026-11-02");
  const p0 = E.programFor(w, "alex");
  assert.ok(p0);
  const at0 = assignedAt(p0);
  assert.equal(typeof at0, "number");
  // Modification par le coach : le programme arrive sans le champ, comme depuis l'éditeur.
  /** @type {any} */
  const edit = { ...p0 };
  delete edit.assignedAt;
  w = E.updateProgram(w, { program: { ...edit, name: "Full body d'Alex" } }, at0 + 86400000);
  assert.equal(assignedAt(E.programFor(w, "alex")), at0);
  // Modèle du coach assigné, puis modifié et propagé : la copie de l'élève garde sa date.
  /** @type {any} */
  const tpl = { ...edit, id: "tpl_coach_alex", name: "Mon full body" };
  delete tpl.clientId;
  w = E.updateProgram(w, { program: tpl }, at0 + 2 * 86400000);
  const at1 = at0 + 3 * 86400000;
  w = E.assignProgram(w, { templateId: "tpl_coach_alex", clientIds: ["alex"] }, at1);
  assert.equal(assignedAt(E.programFor(w, "alex")), at1);
  const t2 = w.programs.find(x => x.id === "tpl_coach_alex");
  assert.ok(t2);
  w = E.updateProgram(w, { program: { ...t2, sessions: t2.sessions.map((s, i) => (i === 0 ? { ...s, name: "Séance A bis" } : s)) } }, at1 + 3600000);
  w = E.propagateTemplate(w, { templateId: "tpl_coach_alex" }, at1 + 7200000);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  assert.equal(p.sessions[0].name, "Séance A bis", "mise à jour appliquée");
  assert.equal(assignedAt(p), at1, "date d'assignation gardée");
});

test("mondes enregistrés sans date d'assignation : repli sur l'arrivée de l'élève (même agenda qu'avant)", () => {
  const w = simulate({ seed: 20261220, now: NOW });
  /** @type {World} */
  const legacy = { ...w, programs: w.programs.map(p => { /** @type {any} */ const x = { ...p }; delete x.assignedAt; return x; }) };
  // Élèves dont le programme date de l'arrivée (les autres en sont à leur deuxième cycle, commencé plus tard).
  const first = w.clients.filter(c => !c.pastPrograms);
  assert.ok(first.length >= 5, `${first.length} élèves`);
  for (const c of first) {
    for (const t of [NOW, NOW + 3 * 86400000]) {
      assert.deepEqual(E.agendaFor(legacy, c.id, t), E.agendaFor(w, c.id, t), c.id);
      assert.deepEqual(E.todayFor(legacy, c.id, t), E.todayFor(w, c.id, t), c.id);
    }
  }
  // Une nouvelle assignation dans un monde ancien pose la date.
  const w2 = E.assignProgram(legacy, { templateId: "tpl-fullbody-debutant", clientIds: ["anne"] }, NOW);
  assert.equal(assignedAt(E.programFor(w2, "anne")), NOW);
});

test("démo : programmes datés de l'invitation ou du début du cycle, simulate déterministe", () => {
  const a = simulate({ seed: 20261220, now: NOW });
  const b = simulate({ seed: 20261220, now: NOW });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  let cycles = 0;
  for (const c of a.clients) {
    const p = E.programFor(a, c.id);
    assert.ok(p, c.id);
    const at = assignedAt(p);
    assert.equal(typeof at, "number", `${c.id} : date d'assignation`);
    assert.ok(at <= NOW);
    const past = c.pastPrograms || [];
    if (!past.length) { assert.ok(E.todayOf(c, at) <= c.since, `${c.id} : programme assigné au plus tard à l'arrivée`); continue; }
    // Deuxième cycle : le premier, assigné avec l'invitation, a été suivi de l'arrivée à la veille du nouveau.
    cycles++;
    assert.equal(past.length, 1, c.id);
    const prev = a.programs.find(x => x.id === past[0].programId);
    assert.ok(prev && prev.clientId === c.id && E.todayOf(c, assignedAt(prev)) <= c.since, `${c.id} : premier cycle dès l'arrivée`);
    assert.equal(past[0].from, c.since, c.id);
    assert.equal(addDays(past[0].to, 1), E.todayOf(c, at), `${c.id} : le cycle en cours prend la suite`);
  }
  assert.ok(cycles >= 8, `${cycles} élèves à leur deuxième cycle`);
  const t2 = NOW + 5 * 86400000 + 3 * 3600000;
  assert.equal(JSON.stringify(simulate({ seed: 7, now: t2 })), JSON.stringify(simulate({ seed: 7, now: t2 })));
});
