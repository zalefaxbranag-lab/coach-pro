// @ts-check
// Rotation en rythme fixe (demande 7) : avec autant de séances que de jours (ou un multiple), la séance i tombe le jour
// days[i] dès la première semaine, quel que soit le jour où le programme commence. Autres cas : inchangé.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { getTemplate } from "../../src/domain/templates.js";
import { wdn, dn, programStart } from "../../src/engine/util.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const JOURS = ["", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

/**
 * Séances du programme de Karim (haut / bas) rangées comme l'import les range, dans l'ordre de la semaine :
 * « lundi A, mardi C, jeudi B, samedi D » → liste [A, C, B, D], jours [1, 2, 4, 6].
 * @param {string} [id] @returns {Program}
 */
function acbd(id = "tpl-acbd") {
  const t = /** @type {Program} */ (getTemplate("tpl-haut-bas"));
  const [a, b, c, d] = t.sessions;
  return /** @type {Program} */ ({ ...t, id, name: "Haut / bas de Karim", sessions: [{ ...a, name: "Séance A" }, { ...c, name: "Séance C" }, { ...b, name: "Séance B" }, { ...d, name: "Séance D" }], schedule: { mode: "fixe", days: [1, 2, 4, 6] } });
}

/**
 * Alex arrive le jour `start` (9 h), avec le programme donné (copie élève).
 * @param {string} start @param {(p:Program) => Program} [shape]
 */
function world(start, shape = p => ({ ...acbd(p.id), clientId: p.clientId, templateId: p.templateId })) {
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-haut-bas" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: shape(p) }, t);
}

/**
 * L'élève fait chaque séance prévue (une série notée), jour après jour ; renvoie « jour → séance » pour chaque séance faite.
 * @param {World} w @param {string} from @param {number} n
 * @returns {{w:World, done:[string, string, string][]}}  [date, jour, nom de séance]
 */
function follow(w, from, n) {
  /** @type {[string, string, string][]} */
  const done = [];
  for (let i = 0; i < n; i++) {
    const day = addDays(from, i);
    w = E.syncWorld(w, T(day, 6));
    const ag = E.agendaFor(w, "alex", T(day, 17));
    const today = ag && ag.days.find(d => d.date === day);
    if (!today || today.kind !== "seance" || today.status !== "aujourdhui") continue;
    let x = E.startSession(w, { clientId: "alex" }, T(day, 18));
    assert.notEqual(x, w, `séance du ${day}`);
    const plan = E.todayFor(x, "alex", T(day, 18, 1));
    assert.ok(plan);
    const it = plan.items.find(k => k.sets.length && k.unit === "reps") || plan.items.find(k => k.sets.length);
    assert.ok(it, day);
    x = E.logSet(x, { clientId: "alex", itemId: it.itemId, reps: 8, ...(it.sets[0].kg ? { kg: it.sets[0].kg } : { kg: 20 }), ...(it.unit === "sec" ? { sec: 30 } : {}) }, T(day, 18, 10));
    x = E.finishSession(x, { clientId: "alex", rpe: 7 }, T(day, 19));
    const log = /** @type {any} */ (E.daysOf(x, "alex")[day]).sessions.find((/** @type {any} */ l) => l.status === "faite");
    assert.ok(log, `séance faite le ${day}`);
    done.push([day, JOURS[wdn(dn(day))], log.name]);
    w = x;
  }
  return { w, done };
}

const WANTED = { lundi: "Séance A", mardi: "Séance C", jeudi: "Séance B", samedi: "Séance D" };

test("rythme fixe, 4 séances sur 4 jours : lundi A · mardi C · jeudi B · samedi D, quel que soit le jour d'attribution", () => {
  for (const start of ["2026-11-30", "2026-12-02", "2026-12-05"]) { // lundi, mercredi, samedi
    const { done } = follow(world(start), start, 21);
    assert.ok(done.length >= 11, `${start} : ${done.length} séances en 3 semaines`);
    for (const [day, jour, name] of done) assert.equal(name, /** @type {any} */ (WANTED)[jour], `${start} → ${day} (${jour})`);
  }
  // Attribué un mercredi : la première séance est celle du jeudi (B, la deuxième de la liste… à sa place, la troisième).
  const w = world("2026-12-02");
  const ag = E.agendaFor(w, "alex", T("2026-12-02", 12));
  assert.ok(ag && ag.next);
  assert.deepEqual([ag.next.date, ag.next.name], ["2026-12-03", "Séance B"]);
  assert.deepEqual(ag.days.filter(d => d.kind === "seance" && d.date > "2026-12-02").slice(0, 4).map(d => `${JOURS[wdn(dn(d.date))]} ${d.name}`),
    ["jeudi Séance B", "samedi Séance D", "lundi Séance A", "mardi Séance C"]);
});

test("rythme fixe, 6 séances sur 3 jours (un multiple) : la séance i tombe le jour days[i] la première semaine", () => {
  const six = (/** @type {Program} */ p) => {
    const base = acbd(p.id);
    const s = base.sessions;
    const sessions = ["S1", "S2", "S3", "S4", "S5", "S6"].map((name, i) => ({ ...s[i % 4], id: `${s[i % 4].id}-${i}`, name }));
    return /** @type {Program} */ ({ ...base, clientId: p.clientId, templateId: p.templateId, sessions, schedule: { mode: "fixe", days: [1, 3, 5] } });
  };
  const { done } = follow(world("2026-12-02", six), "2026-12-02", 21); // mercredi
  assert.deepEqual(done.slice(0, 6).map(([, j, nm]) => `${j} ${nm}`), ["mercredi S2", "vendredi S3", "lundi S4", "mercredi S5", "vendredi S6", "lundi S1"]);
});

test("début différé un jeudi (K7) : la première séance du nouveau programme est celle du jeudi", () => {
  let w = world("2026-11-30", p => ({ ...p, schedule: { mode: "fixe", days: [1, 3, 5] } })); // 4 séances sur 3 jours : non aligné
  w = E.updateProgram(w, { program: acbd() }, T("2026-11-30", 10)); // modèle du coach
  w = E.assignProgram(w, { templateId: "tpl-acbd", clientIds: ["alex"], start: "2026-12-10" }, T("2026-12-02", 20));
  const c = E.clientOf(w, "alex");
  assert.ok(c && c.nextProgram && c.nextProgram.startsOn === "2026-12-10");
  const r = follow(w, "2026-12-03", 21);
  const after = r.done.filter(([day]) => day >= "2026-12-10");
  assert.equal(after[0][0], "2026-12-10");
  assert.equal(after[0][2], "Séance B", "jeudi : la séance du jeudi");
  for (const [day, jour, name] of after) assert.equal(name, /** @type {any} */ (WANTED)[jour], `${day} (${jour})`);
});

test("nombre de séances différent du nombre de jours : la rotation commence toujours à la première séance", () => {
  // 4 séances sur 3 jours (lundi, mercredi, vendredi), attribué un mercredi : A, C, B, D dans l'ordre de la liste.
  const { done } = follow(world("2026-12-02", p => ({ ...acbd(p.id), clientId: p.clientId, templateId: p.templateId, schedule: { mode: "fixe", days: [1, 3, 5] } })), "2026-12-02", 14);
  assert.deepEqual(done.slice(0, 5).map(([, j, nm]) => `${j} ${nm}`), ["mercredi Séance A", "vendredi Séance C", "lundi Séance B", "mercredi Séance D", "vendredi Séance A"]);
  // Rythme souple : inchangé (la première séance de la liste d'abord).
  const souple = world("2026-12-02", p => ({ ...acbd(p.id), clientId: p.clientId, templateId: p.templateId, schedule: { mode: "souple", perWeek: 4 } }));
  const ag = E.agendaFor(souple, "alex", T("2026-12-02", 12));
  assert.ok(ag);
  assert.deepEqual(ag.days.filter(d => d.kind === "seance" && d.date >= "2026-12-02").slice(0, 4).map(d => d.name), ["Séance A", "Séance C", "Séance B", "Séance D"]);
});

test("démo : le premier jour d'entraînement de chaque programme reçoit la séance de son jour", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  let checked = 0;
  for (const c of w.clients) {
    const p = E.programFor(w, c.id);
    const sc = p && E.scheduleOf(p);
    if (!p || !sc || sc.mode !== "fixe" || !sc.days || p.sessions.length % sc.days.length !== 0) continue;
    const days = /** @type {number[]} */ (sc.days);
    const start = programStart(c, p).key;
    const ag = E.agendaFor(w, c.id, now);
    assert.ok(ag && start);
    const first = ag.days.find(d => d.date >= start && days.includes(wdn(dn(d.date))));
    if (!first || first.date === ag.days[0].date) continue; // début avant la fenêtre relue
    assert.equal(first.kind, "seance", `${c.id} ${first.date}`);
    const i = p.sessions.findIndex(s => s.id === first.sessionId);
    assert.equal(days[i % days.length], wdn(dn(first.date)), `${c.id} : ${first.date} ${first.name}`);
    checked++;
  }
  assert.ok(checked >= 3, `${checked} programmes vérifiés`);
});
