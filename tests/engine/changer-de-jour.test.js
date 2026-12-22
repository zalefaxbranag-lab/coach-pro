// @ts-check
// Séance notée au mauvais jour (celle d'hier, faite « en direct » ce matin) : `movePastSession` doit donner exactement ce qu'on
// aurait eu en la notant au bon jour tout de suite (`logPastSession`), partout : agenda, semaine, série d'affilée, charges de la
// suite, records, hausses, argent, fil. Vérifié sur des histoires tirées au hasard. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";

const TZ = "Europe/Paris", ID = "n", START = "2026-11-30";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
/** @param {number} s */
function rng(s) {
  let a = s >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** @param {string} s */
const sp = s => s.replace(/[\u00a0\u202f]/g, " ");

/** Nadia, jours fixes ou libres, payée au forfait, à la séance ou au mois. @param {() => number} r @param {any} [billing] */
function world(r, billing) {
  const pick = (/** @type {any[]} */ l) => l[Math.floor(r() * l.length)], t0 = T(START, 7);
  /** @type {any} */
  let w = { v: 1, ns: "test", createdAt: t0, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: pick(["essentiel", "complet", "expert"]), timezone: TZ, id: ID, sex: "F", templateId: pick(["tpl-fullbody-debutant", "tpl-fullbody-progressif", "tpl-haut-bas"]) }, t0);
  w = E.setBilling(w, { clientId: ID, start: START, ...(billing || pick([{ formula: "forfait", price: 400, sessionsTotal: 10, nextDue: null }, { formula: "seance", price: 45, nextDue: null }, { formula: "mensuel", price: 90 }])) }, t0);
  w = E.acceptInvite(w, { code: w.clients[0].invite.code }, t0);
  const p = E.programFor(w, ID);
  return p ? E.updateProgram(w, { program: { ...p, schedule: r() < 0.25 ? { mode: "souple", perWeek: 3 } : { mode: "fixe", days: pick([[1, 3, 5], [2, 4, 6], [1, 2, 4, 5]]) } } }, t0) : w;
}
/** Une séance en direct, quelques séries. @param {any} w @param {string} day @param {() => number} r @param {number} [h] */
function live(w, day, r, h = 18) {
  let x = E.startSession(w, { clientId: ID }, T(day, h));
  if (x === w) return w;
  const plan = /** @type {any} */ (E.todayFor(x, ID, T(day, h, 1)));
  let i = 0;
  for (const it of plan.items.slice(0, 4)) for (const s of it.sets) {
    const v = it.unit === "sec" ? { sec: 20 + Math.floor(r() * 30) } : it.unit === "m" ? { m: 200 } : { reps: 6 + Math.floor(r() * 9), ...(s.kg || it.target.kind === "calibrage" ? { kg: s.kg || 10 + 2 * Math.floor(r() * 6) } : {}) };
    x = E.logSet(x, { clientId: ID, itemId: it.itemId, ...v, feel: ["facile", "correct", "dur"][Math.floor(r() * 3)] }, T(day, h, 2) + 60000 * i++);
  }
  return E.finishSession(x, { clientId: ID, rpe: 5 + Math.floor(r() * 4) }, T(day, h, 50));
}
/** Tout ce que l'app en dit, sans les heures. @param {any} w @param {string} today @param {string} logId */
function seen(w, today, logId) {
  const c = w.clients[0], now = T(today, 21), p = E.programFor(w, ID), ag = /** @type {any} */ (E.agendaFor(w, ID, now)), days = E.daysOf(w, ID);
  return {
    agenda: ag.days.filter((/** @type {any} */ d) => d.date <= addDays(today, 7)).map((/** @type {any} */ d) => [d.date, d.kind, d.status, d.sessionId || "", !!d.sick, d.movedTo || "", d.movedFrom || ""].join(" ")),
    today: ag.today.why, semaine: E.weekGoal(w, ID, now), serie: E.regularWeeks(w, ID, now),
    charges: [...E.nextTargets(w, ID, p, now)].map(([k, t]) => [k, t.kg, t.reps, t.sec, t.kind, sp(t.why)].join(" ")),
    records: Object.keys(days).sort().map(k => `${k} ${E.recordsOfDay(days[k]).map(x => `${x.exerciseId} ${x.kg || ""} ${x.reps || ""} ${x.sec || ""}`).join(", ")}`).filter(x => x.length > 11),
    chiffres: [0, -7].map(d => { const m = E.metrics(c, days, addDays(today, d - 6), addDays(today, d), { program: p, today, viewer: "coach" }); return [m.done, m.planned, m.missed.join(), m.tonnage, m.sets].join(" "); }),
    decisions: w.decisions.filter((/** @type {any} */ d) => d.clientId === ID).map((/** @type {any} */ d) => [d.kind, d.status, sp(d.title), sp(d.why)].join(" | ")).sort(),
    argent: { comptees: (c.billing.counted || []).length, fait: c.billing.sessionsUsed || 0, paiements: E.paymentsOf(c).map((/** @type {any} */ x) => [x.kind, x.amount, x.status, sp(x.label || "")].join(" ")).sort() },
    fil: w.messages.filter((/** @type {any} */ m) => m.clientId === ID && m.ref && m.ref.type === "seance" && m.ref.id === logId && /^Séance faite/.test(m.text || "")).map((/** @type {any} */ m) => sp(m.text)),
  };
}

test("une séance remise à son vrai jour = la même, notée au bon jour tout de suite (160 histoires)", () => {
  let moved = 0;
  /** @type {Set<string>} */
  const kinds = new Set();
  for (let seed = 1; seed <= 160; seed++) {
    const r = rng(seed);
    let w = world(r);
    const len = 8 + Math.floor(r() * 10), today = addDays(START, len);
    for (let i = 0; i < len; i++) {
      const k = addDays(START, i);
      w = E.syncWorld(w, T(k, 7));
      if (r() < 0.12) w = E.saveReadiness(w, { clientId: ID, sleep: 2, energy: 2, pain: { zone: "genou", score: 5 } }, T(k, 8));
      const ag = E.agendaFor(w, ID, T(k, 18));
      if (ag && ag.today.kind === "seance" && !ag.today.optional && r() < 0.6) w = live(w, k, r);
    }
    w = E.syncWorld(w, T(today, 7));
    const done = live(w, today, r, 10);
    const log = done !== w && /** @type {any} */ ((E.daysOf(done, ID)[today] || {}).sessions || []).find((/** @type {any} */ l) => l.status === "faite");
    if (!log) continue;
    const to = E.moveLogDays(done, ID, today, log.id, T(today, 12));
    if (!to.length) continue;
    const day = to[Math.floor(r() * to.length)];
    // Une douleur ce jour-là : la séance notée après coup aurait eu ses exercices adaptés, celle-ci garde les siens (mêmes charges
    // ensuite, autre raison) : pas de témoin exact.
    if ([day, today].some(k => E.painOf((E.daysOf(w, ID)[k] || {}).readiness))) continue;
    const a = E.movePastSession(done, { clientId: ID, date: today, logId: log.id, to: day }, T(today, 12));
    assert.notEqual(a, done, `n° ${seed} : rien n'a bougé`);
    const sets = log.sets.map((/** @type {any} */ s) => { const { at, set, pr, ...v } = s; return v; });
    const b = E.logPastSession(w, { clientId: ID, date: day, sessionId: log.sessionId, sets, rpe: log.rpe, id: log.id, mode: log.mode }, T(today, 12));
    // La version de ce jour-là n'aurait pas ces exercices, ou serait une autre (découverte, express, prudente) : pas de témoin.
    const twin = b !== w && /** @type {any} */ ((E.daysOf(b, ID)[day] || {}).sessions || []).find((/** @type {any} */ l) => l.id === log.id);
    if (!twin || !!twin.express !== !!log.express || twin.mode !== log.mode) continue;
    const x = seen(a, today, log.id), y = seen(b, today, log.id);
    assert.deepEqual(x.agenda, y.agenda, `n° ${seed}, ${today} → ${day} : agenda`);
    for (const k of /** @type {const} */ (["today", "semaine", "serie", "records", "chiffres", "charges", "decisions", "argent", "fil"])) assert.deepEqual(x[k], y[k], `n° ${seed}, ${today} → ${day} : ${k}`);
    moved++;
    kinds.add(done.clients[0].billing.formula);
  }
  assert.ok(moved > 60 && kinds.size === 3, `${moved} séances déplacées, ${[...kinds].join(", ")}`);
});

test("ce qui ne se change pas : un jour déjà pris, avant l'arrivée, trop vieux, une séance arrêtée pour une douleur ; annuler rend tout", () => {
  const r = rng(5);
  let w = E.syncWorld(world(r, { formula: "forfait", price: 400, sessionsTotal: 10, nextDue: null }), T(START, 8));
  w = live(w, START, r);
  const tue = addDays(START, 1), wed = addDays(START, 2);
  w = live(E.syncWorld(w, T(wed, 7)), wed, r, 10);
  const log = /** @type {any} */ (E.daysOf(w, ID)[wed]).sessions[0];
  assert.deepEqual(E.moveLogDays(w, ID, wed, log.id, T(wed, 12)), [tue], "lundi est pris, dimanche est avant l'arrivée");
  assert.equal(E.movePastSession(w, { clientId: ID, date: wed, logId: log.id, to: START }, T(wed, 12)), w);
  assert.equal(E.movePastSession(w, { clientId: ID, date: wed, logId: "autre", to: tue }, T(wed, 12)), w);
  const n = E.movePastSession(w, { clientId: ID, date: wed, logId: log.id, to: tue }, T(wed, 12));
  assert.match(sp(n.messages.filter((/** @type {any} */ m) => m.ref && m.ref.id === log.id).map((/** @type {any} */ m) => m.text).join(" ")), /^Séance faite mardi 1er décembre, notée après coup/);
  assert.deepEqual([E.clientOf(w, ID)?.billing.sessionsUsed, E.clientOf(n, ID)?.billing.sessionsUsed], [2, 2], "deux séances au forfait, toujours deux");
  // Un jour passé vers un autre : le coach, qui avait lu le premier, l'apprend.
  const thu = addDays(START, 3), back = E.movePastSession(E.syncWorld(n, T(thu, 8)), { clientId: ID, date: tue, logId: log.id, to: wed }, T(thu, 9));
  assert.ok(back.messages.some((/** @type {any} */ m) => /Nadia a remis sa séance du mardi 1er décembre à son vrai jour : mercredi 2 décembre\./.test(sp(m.text || ""))));
  assert.deepEqual(E.moveLogDays(w, ID, wed, log.id, T(addDays(START, 12), 9)), [], "plus de sept jours après : trop tard");
  const hurt = { ...w, days: { ...w.days, [ID]: { ...w.days[ID], [wed]: { ...w.days[ID][wed], sessions: [{ ...log, status: "abandonnee", endReason: "douleur" }] } } } };
  assert.deepEqual(E.moveLogDays(hurt, ID, wed, log.id, T(wed, 12)), []);
});
