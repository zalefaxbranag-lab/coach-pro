// @ts-check
// Le coach insupportable, passage 5 (V5C-01 à V5C-11) : l'argent, la santé et la semaine se disent une seule fois, et rien n'est dit fait
// qui ne l'est pas. Démo au lundi 21 décembre 2026, 9 h 30.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const TZ = "Europe/Paris", MON = "2026-12-21", TUE = "2026-12-22", FRI = "2026-12-25", SAT = "2026-12-26";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const START = E.syncWorld(simulate({ seed: 20261220, now: T(MON, 9, 30) }), T(MON, 9, 30));
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** Espaces insécables rendues simples. @param {unknown} s */
const sp = s => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
/** @param {any} s une série prévue @param {string} itemId */
const asDone = (s, itemId) => ({ itemId, ...(s.reps ? { reps: s.reps } : {}), ...(s.kg ? { kg: s.kg } : {}), ...(s.sec ? { sec: s.sec } : {}), ...(s.m ? { m: s.m } : {}) });
/** Ce qui se paie : paiements vivants, forfait. @param {World} w @param {string} id */
const money = (w, id) => { const b = /** @type {any} */ (C(w, id).billing); return { used: b.formula === "forfait" ? b.sessionsUsed : null, due: (b.payments || []).filter((/** @type {any} */ p) => p.status === "en_attente").map((/** @type {any} */ p) => sp(`${p.label} ${p.amount}`)) }; };
/** La carte de cette séance dans la file. @param {World} w @param {string} id @param {string} day @param {number} now */
const card = (w, id, day, now) => /** @type {any} */ (E.queue(w, now, { split: true }).find(k => k.clientId === id && k.ref && k.ref.kind === "absence" && k.ref.date === day));

/* ================= V5C-05 : commencée par l'élève, finie avec le coach ================= */

const MONTHLY = { formula: "mensuel", price: 200, start: "2026-09-28", nextDue: "2027-01-28", payments: [] };
/**
 * L'élève ouvre sa séance d'un jour prévu avec le coach, coche ses deux premiers exercices, et range son téléphone.
 * @param {string} id @param {string} day @param {any} [billing]
 */
function leftOpen(id, day, billing) {
  let w = billing ? { ...START, clients: START.clients.map(c => (c.id === id ? { ...c, billing } : c)) } : START;
  w = E.syncWorld(w, T(day, 7));
  for (const u of E.unnotedOpen(w, C(w, id), T(day, 7))) w = E.logSessionForClient(w, { clientId: id, date: u.date }, T(day, 7, 1));
  let at = T(day, 10), x = E.startSession(w, { clientId: id }, at);
  assert.notEqual(x, w, "séance ouverte");
  for (const it of /** @type {any} */ (E.todayFor(x, id, at)).items.slice(0, 2)) for (const s of it.sets) x = E.logSet(x, { clientId: id, ...asDone(s, it.itemId) }, (at += 60000));
  return { before: w, w: x, log: E.daysOf(x, id)[day].sessions.find(l => l.status === "en_cours") };
}
/** La suite, telle que la feuille la propose. @param {World} w @param {string} id @param {string} day @param {number} now */
const rest = (w, id, day, now) => { const said = E.notedLines(w, id, day, now), done = E.leftLog(E.daysOf(w, id)[day]); return said.lines.filter(l => l.planned).flatMap(l => l.sets.slice((done ? done.sets : []).filter(s => s.itemId === l.itemId).length).map(s => asDone(s, l.itemId))); };
/** @type {[string, string, any][]} */
const WHO = [["gerard", FRI, null], ["mehdi", SAT, null], ["sophie", SAT, null], ["gerard", FRI, MONTHLY]];

test("V5C-05 : la séance laissée ouverte se note faite ensemble, le jour même, le lendemain et une semaine après ; un seul compte ; retirée, tout revient", () => {
  for (const [id, day, billing] of WHO) for (const [k, h] of /** @type {[number, number][]} */ ([[0, 11], [0, 23], [1, 9], [6, 9], [8, 9], [13, 9]])) {
    const { w: left, log } = leftOpen(id, day, billing), now = T(addDays(day, k), h), w = E.syncWorld(left, now), what = `${id}, ${C(w, id).billing?.formula}, +${k} j`;
    assert.ok(log);
    const before = money(w, id), sets = rest(w, id, day, now), n = E.logSessionForClient(w, { clientId: id, date: day, sets }, now);
    assert.notEqual(n, w, `${what} : rien n'empêche de la noter`);
    const logs = E.daysOf(n, id)[day].sessions;
    assert.equal(logs.length, 1, `${what} : une seule séance`);
    assert.deepEqual([logs[0].id, logs[0].status, logs[0].by, logs[0].sets.length], [log.id, "faite", "coach", log.sets.length + sets.length], what);
    // Ce que l'élève a noté n'a pas bougé d'un chiffre.
    assert.deepEqual(logs[0].sets.slice(0, log.sets.length).map(s => [s.itemId, s.set, s.reps, s.kg, s.sec, s.m, s.at]), log.sets.map(s => [s.itemId, s.set, s.reps, s.kg, s.sec, s.m, s.at]), what);
    const after = money(n, id), f = C(w, id).billing?.formula;
    assert.equal(after.due.length, before.due.length + (f === "seance" ? 1 : 0), `${what} : un seul paiement`);
    assert.equal(after.used, before.used === null ? null : before.used + 1, `${what} : une seule séance de moins`);
    assert.deepEqual([E.uncountedSessions(n, C(n, id), E.todayOf(C(n, id), now)).length, E.unnotedOpen(n, C(n, id), now).filter(u => u.date === day).length], [0, 0], what);
    // Retirée : le journal de l'élève et l'argent d'avant, exactement.
    const r = E.removeSession(n, { clientId: id, date: day, logId: log.id }, now + 60000);
    assert.deepEqual(E.daysOf(r, id)[day], E.daysOf(w, id)[day], `${what} : retirée`);
    assert.deepEqual(C(r, id).billing, C(w, id).billing, `${what} : l'argent est rendu`);
    assert.deepEqual(r.decisions, w.decisions, what);
  }
});

test("V5C-05 : ses séries à lui ne se corrigent pas d'ici ; ce que le coach a ajouté, si", () => {
  const { w: left, log } = leftOpen("gerard", FRI), now = T(FRI, 11), sets = rest(left, "gerard", FRI, now), n = E.logSessionForClient(left, { clientId: "gerard", date: FRI, sets }, now);
  assert.ok(log);
  const mine = /** @type {any} */ (E.daysOf(n, "gerard")[FRI].sessions[0]), args = (/** @type {any[]} */ list) => ({ clientId: "gerard", date: FRI, logId: log.id, sets: list.map(s => ({ itemId: s.itemId, set: s.set, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m })) });
  assert.deepEqual(E.theirSets(mine).map(s => s.itemId), log.sets.map(s => s.itemId));
  const last = mine.sets.length - 1, up = mine.sets.map((/** @type {any} */ s, /** @type {number} */ i) => (i === last ? { ...s, ...(s.sec ? { sec: s.sec + 30 } : { reps: s.reps + 2 }) } : s));
  assert.notEqual(E.fixSession(n, args(up), now + 60000), n, "la série du coach se corrige");
  assert.equal(E.fixSession(n, args(mine.sets.map((/** @type {any} */ s, /** @type {number} */ i) => (i === 0 ? { ...s, reps: (s.reps || 0) + 5 } : s))), now + 60000), n, "celle de l'élève, non");
  assert.equal(E.fixSession(n, args(mine.sets.slice(1)), now + 60000), n, "ni retirée");
});

test("V5C-05 : une autre séance notée à la place : la sienne reste, comme arrêtée en route ; une seule compte, même déjà facturée", () => {
  for (const [id, day] of /** @type {[string, string][]} */ ([["gerard", FRI], ["mehdi", SAT], ["sophie", SAT]])) {
    const { w: left, log } = leftOpen(id, day), now = T(addDays(day, 1), 9), w = E.syncWorld(left, now);
    assert.ok(log);
    const other = /** @type {any} */ (E.programFor(w, id)).sessions.find((/** @type {any} */ s) => s.id !== log.sessionId).id, before = money(w, id);
    const sets = E.notedLines(w, id, day, now, other).lines.filter(l => l.planned).flatMap(l => l.sets.map(s => asDone(s, l.itemId)));
    const billed = E.resolveCard(w, card(w, id, day, now).id, "decompter", now), f = C(w, id).billing?.formula;
    assert.notEqual(billed, w);
    for (const from of [w, billed]) {
      const n = E.logSessionForClient(from, { clientId: id, date: day, sessionId: other, sets }, now + 60000);
      assert.deepEqual(E.daysOf(n, id)[day].sessions.map(l => [l.sessionId, l.status, l.by || "eleve"]), [[log.sessionId, "abandonnee", "eleve"], [other, "faite", "coach"]], id);
      assert.equal(money(n, id).due.length, before.due.length + (f === "seance" ? 1 : 0), `${id} : une seule à payer`);
      assert.equal(money(n, id).used, before.used === null ? null : before.used + 1, `${id} : une seule décomptée`);
      assert.equal(E.uncountedSessions(n, C(n, id), E.todayOf(C(n, id), now)).length, 0, `${id} : l'autre ne se redemande pas`);
      assert.equal(E.unnotedOpen(n, C(n, id), now + 120000).filter(u => u.date === day).length, 0);
    }
  }
});

test("V5C-05 : le lendemain, la file la demande ; facturée, « pas avec moi », remise : l'argent et le journal d'avant, exactement", () => {
  for (const [id, day] of /** @type {[string, string][]} */ ([["gerard", FRI], ["mehdi", SAT], ["sophie", SAT]])) for (const k of [1, 5, 8, 20]) {
    const { w: left, log } = leftOpen(id, day), now = T(addDays(day, k), 9), w = E.syncWorld(left, now), what = `${id}, +${k} j`;
    assert.ok(log);
    const k0 = card(w, id, day, now), f = C(w, id).billing?.formula;
    assert.ok(k0, `${what} : la file la demande`);
    assert.match(sp(k0.title), /: séance .+ pas terminée$/);
    assert.deepEqual(k0.actions.filter((/** @type {any} */ a) => a.id !== "ouvrir").map((/** @type {any} */ a) => sp(a.label)), ["Faite avec moi : la noter", f === "seance" ? "Facturer la séance" : "Décompter du forfait", "Pas avec moi"]);
    // Jamais « à jour » tant qu'elle attend.
    assert.equal(E.moneyAsks(w, C(w, id), now).counted, 1, what);
    const billed = E.resolveCard(w, k0.id, "decompter", now);
    assert.equal(money(billed, id).due.length, money(w, id).due.length + (f === "seance" ? 1 : 0));
    assert.equal(money(billed, id).used, f === "forfait" ? money(w, id).used + 1 : null);
    const lived = E.syncWorld(billed, now + 86400000);
    assert.deepEqual(money(lived, id), money(billed, id), `${what} : facturée, elle le reste`);
    assert.equal(E.resolveCard(billed, k0.id, "decompter", now + 500), billed, "le second toucher ne compte pas deux fois");
    const no = E.resolveCard(w, k0.id, "pas_la", now);
    assert.deepEqual(money(no, id), money(w, id), `${what} : pas avec le coach, rien ne se compte`);
    assert.deepEqual(E.daysOf(no, id)[day], E.daysOf(w, id)[day], `${what} : ce qui est noté reste`);
    assert.deepEqual([E.moneyAsks(no, C(no, id), now).counted, E.unnotedOpen(no, C(no, id), now).filter(u => u.date === day).length], [0, 0]);
    for (const [how, x] of /** @type {[string, World][]} */ ([["facturée", billed], ["pas avec moi", no]])) {
      const back = E.cardBack(x, { cardId: k0.id }, now + 60000);
      assert.deepEqual(C(back, id).billing, C(w, id).billing, `${what}, ${how} puis remise : l'argent`);
      assert.deepEqual(E.daysOf(back, id), E.daysOf(w, id), `${what}, ${how} puis remise : le journal`);
      assert.ok(card(back, id, day, now + 120000), `${what}, ${how} puis remise : la question revient`);
      // Finalement faite avec lui, puis retirée : la question se repose aussi.
      const n = E.logSessionForClient(x, { clientId: id, date: day, sets: rest(x, id, day, now) }, now + 60000), r = E.removeSession(n, { clientId: id, date: day, logId: log.id }, now + 120000);
      assert.equal(money(n, id).due.length, money(w, id).due.length + (f === "seance" ? 1 : 0), `${what}, ${how} puis notée : un seul compte`);
      assert.deepEqual(E.daysOf(r, id)[day], E.daysOf(w, id)[day]);
      assert.ok(card(r, id, day, now + 180000), `${what}, ${how}, notée puis retirée : la question revient`);
    }
  }
});

test("V5C-05 : à distance ou un jour sans le coach, l'élève s'arrête quand il veut : rien n'est demandé", () => {
  for (const [id, day] of /** @type {[string, string][]} */ ([["julie", "2026-12-23"], ["mehdi", TUE]])) {
    const { w: left } = leftOpen(id, day), now = T(addDays(day, 1), 9), w = E.syncWorld(left, now);
    assert.equal(card(w, id, day, now), undefined, id);
    assert.deepEqual(E.moneyAsks(w, C(w, id), now).counted, 0, id);
    // Mais le coach passé ce jour-là peut toujours la noter.
    assert.notEqual(E.logSessionForClient(w, { clientId: id, date: day, sets: rest(w, id, day, now) }, now), w, id);
  }
});
