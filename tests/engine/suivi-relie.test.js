// Un vrai suivi sur deux téléphones : ce que l'app fait toute seule n'est écrit que par un seul des deux, et l'argent reste chez le coach.
import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import { syncWorld, startNextProgram } from "../../src/engine/commands.js";
import { settleArrived } from "../../src/engine/settle.js";
import { uncountedSessions } from "../../src/engine/charges.js";
import { studentAway, sessionsUnseen, linked } from "../../src/engine/reach.js";
import { shift } from "../../src/engine/util.js";
import * as E from "../../src/engine/index.js";

const DAY = 86400000, HOUR = 3600000, NOW = Date.UTC(2026, 11, 22, 11, 0); // un mardi, 12 h à Paris
const demo = simulate({ seed: 7, now: NOW }), cid = demo.me.clientId;
/** Le monde de Julie seule, dans un espace donné ; son app s'est ouverte la dernière fois à `autoAt`. */
function world(ns, autoAt, patch = {}) {
  const only = l => l.filter(x => x.clientId === cid);
  return { ...demo, ns, me: { clientId: ns === "suivi" ? cid : null }, live: undefined,
    clients: demo.clients.filter(c => c.id === cid).map(c => ({ ...c, invite: { code: "ABCDEF", sentAt: NOW - 90 * DAY, joinedAt: NOW - 80 * DAY }, ...(autoAt === undefined ? {} : { autoAt }), ...patch })),
    days: { [cid]: demo.days[cid] }, messages: only(demo.messages), checkins: only(demo.checkins), decisions: only(demo.decisions), programs: demo.programs };
}
const me = w => w.clients[0];
const without = (w, n) => { const days = Object.fromEntries(Object.entries(w.days[cid]).filter(([k]) => k < shift(E.todayOf(me(w), NOW), -n))); return { ...w, days: { [cid]: days } }; };

test("un vrai suivi : tout passe d'un téléphone à l'autre, même avant l'arrivée", () => {
  for (const ns of ["pro", "suivi"]) {
    const w = world(ns, undefined, { invite: { code: "A", sentAt: NOW } });
    assert.equal(linked(w), true);
    assert.equal(studentAway(w, me(w)), false);
    assert.equal(sessionsUnseen(w, me(w)), false);
  }
  assert.equal(linked(world("demo")), false);
  assert.equal(linked(null), false);
});

test("élève : son téléphone tient le suivi à jour et le dit au plus toutes les 6 h ; il ne touche jamais à l'argent", () => {
  const bill = { formula: "mensuel", price: 120, start: shift(E.todayOf(demo.clients.find(c => c.id === cid), NOW), -61), nextDue: shift(E.todayOf(demo.clients.find(c => c.id === cid), NOW), -1), payments: [] };
  const w = world("suivi", undefined, { billing: bill }), a = syncWorld(w, NOW);
  assert.equal(me(a).autoAt, NOW);
  assert.equal(me(a).billing, bill, "aucune échéance créée ici");
  assert.equal(syncWorld(a, NOW), a, "rien à refaire");
  assert.equal(me(syncWorld(a, NOW + 5 * HOUR)).autoAt, NOW);
  assert.equal(me(syncWorld(a, NOW + 7 * HOUR)).autoAt, NOW + 7 * HOUR);
  const c = syncWorld(world("pro", NOW, { billing: bill }), NOW);
  assert.ok(me(c).billing.payments.length > 0, "le coach, si");
  assert.equal(me(c).autoAt, NOW, "le coach ne marque jamais l'heure de l'élève");
});

test("coach : tant que l'élève ouvre son app, ni décision d'agenda ni séance close ici ; au-delà d'un jour et demi, le coach prend le relais", () => {
  const open = w => { const k = shift(E.todayOf(me(w), NOW), -9); return { ...w, days: { [cid]: { ...w.days[cid], [k]: { ...(w.days[cid][k] || { date: k }), sessions: [{ id: "oublie", sessionId: demo.programs.find(p => p.id === me(w).programId).sessions[0].id, status: "en_cours", startedAt: NOW - 9 * DAY, sets: [] }] } } } }; };
  const st = w => Object.values(w.days[cid]).flatMap(d => d.sessions || []).find(l => l.id === "oublie").status;
  const agenda = w => w.decisions.filter(d => E.AGENDA_KINDS.includes(d.kind)).length;
  const base = w => ({ ...open(without(w, 4)), decisions: [], checkins: [] });
  const seen = syncWorld(base(world("pro", NOW - 2 * HOUR)), NOW), late = syncWorld(base(world("pro", NOW - 40 * HOUR)), NOW), there = syncWorld(base(world("suivi", NOW - 7 * HOUR)), NOW);
  assert.equal(st(seen), "en_cours");
  assert.equal(agenda(seen), 0);
  assert.equal(st(late), "abandonnee");
  assert.equal(st(there), "abandonnee");
  assert.ok(agenda(there) > 0, "le téléphone de l'élève écrit ses décisions d'agenda");
  assert.deepEqual(late.decisions.map(d => d.id).sort(), there.decisions.map(d => d.id).sort(), "les deux écriraient les mêmes, au même nom");
  // Tout juste arrivé, rien d'ouvert encore : c'est quand même son téléphone qui s'en charge.
  const fresh = syncWorld(base(world("pro", undefined, { invite: { code: "A", sentAt: NOW - DAY, joinedAt: NOW - HOUR } })), NOW);
  assert.equal(st(fresh), "en_cours");
});

test("bilan dû : le coach l'a même si l'élève n'a pas ouvert l'app aujourd'hui ; sinon, il attend celui de l'élève", () => {
  const bare = w => ({ ...w, checkins: [], decisions: [] }), prep = w => syncWorld(w, NOW).checkins.length;
  assert.equal(prep(bare(world("pro", NOW - 2 * HOUR))), 0, "ouverte ce matin : son téléphone le prépare");
  assert.equal(prep(bare(world("pro", NOW - 20 * HOUR))), 1, "pas ouverte aujourd'hui : le coach n'attend pas");
  assert.equal(prep(bare(world("suivi", NOW - 2 * HOUR))), 1);
  const a = syncWorld(bare(world("pro", NOW - 20 * HOUR)), NOW).checkins[0], b = syncWorld(bare(world("suivi", NOW - 20 * HOUR)), NOW).checkins[0];
  assert.equal(a.id, b.id);
  assert.deepEqual(a.proposals, b.proposals);
});

test("séances terminées sur le téléphone de l'élève : décomptées du forfait à leur arrivée chez le coach, une seule fois", () => {
  const today = E.todayOf(demo.clients.find(c => c.id === cid), NOW), pack = { formula: "forfait", price: 400, total: 20, used: 3, start: shift(today, -30), payments: [] };
  const w = world("pro", NOW, { billing: pack, format: "presentiel" }), n = uncountedSessions(w, me(w), today).filter(x => x.log.status === "faite").length;
  assert.ok(n > 0, "des séances à compter");
  const a = syncWorld(w, NOW);
  assert.equal(uncountedSessions(a, me(a), today).filter(x => x.log.status === "faite").length, 0);
  assert.equal(me(syncWorld(a, NOW)).billing, me(a).billing, "jamais deux fois");
  // En démo, `finishSession` l'a déjà fait : rien ne change à l'ouverture.
  assert.equal(me(syncWorld({ ...w, ns: "demo" }, NOW)).billing.used, pack.used);
});

test("« ton nouveau programme commence » : les deux téléphones écrivent le même message, jamais deux", () => {
  const today = E.todayOf(demo.clients.find(c => c.id === cid), NOW), next = demo.programs.find(p => p.id !== demo.clients.find(c => c.id === cid).programId);
  const w = ns => world(ns, NOW, { nextProgram: { programId: next.id, startsOn: today } }), start = x => startNextProgram(x, cid, NOW);
  const added = x => start(x).messages.filter(m => !x.messages.includes(m));
  assert.deepEqual(added(w("pro")).map(m => m.id), added(w("suivi")).map(m => m.id));
  const done = start(w("pro")), back = start({ ...w("suivi"), messages: done.messages });
  assert.equal(back.messages.length, done.messages.length, "déjà écrit par l'autre");
});

test("élève pas encore arrivé : rien d'inventé, même dix jours après l'envoi du lien", () => {
  const w = { ...world("pro", undefined, { invite: { code: "A", sentAt: NOW - 10 * DAY }, since: shift(E.todayOf(demo.clients.find(c => c.id === cid), NOW), -10) }), days: {}, messages: [], checkins: [], decisions: [] };
  const a = syncWorld(w, NOW);
  assert.deepEqual([a.decisions.length, a.checkins.length, a.messages.length], [0, 0, 0]);
  assert.deepEqual(E.queue(a, NOW).filter(k => k.clientId === cid).map(k => k.kind), []);
});

test("journées restées hors ligne : le bilan préparé sans elles se remet d'accord, et seulement lui", () => {
  const full = syncWorld({ ...world("pro", NOW - 20 * HOUR), checkins: [], decisions: [] }, NOW);
  const bare = syncWorld({ ...without(world("pro", NOW - 20 * HOUR), 9), checkins: [], decisions: [] }, NOW);
  const arrived = settleArrived(bare, { ...bare, days: full.days }, cid, NOW);
  const props = w => w.decisions.filter(d => /calories|volume|semaine_allegee/.test(d.kind)).map(d => [d.id, d.title, d.why, d.status]).sort();
  assert.deepEqual(props(arrived), props(full));
  assert.deepEqual([...arrived.checkins[0].proposals].sort(), [...full.checkins[0].proposals].sort());
  assert.equal(settleArrived(full, full, cid, NOW), full);
  // Premier envoi reçu sur un nouvel appareil : rien à recalculer, ce qui arrive est déjà juste.
  const empty = { ...full, clients: [], days: {}, checkins: [], decisions: [] };
  assert.equal(settleArrived(empty, full, cid, NOW), full);
  const news = { ...bare, checkins: [], decisions: [] }, both = { ...news, days: full.days, checkins: full.checkins, decisions: [] };
  assert.equal(settleArrived(news, both, cid, NOW), both, "un bilan arrivé avec ses journées a déjà ses propositions");
});
