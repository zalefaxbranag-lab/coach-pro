// @ts-check
// La semaine d'un élève, un seul compte : « 2 séances sur 3 » sur sa fiche et dans Séances (`weekGoal`), au bilan
// (`freshCheckin`) et dans Progrès (`weeklyAdherence`). Des semaines tirées au hasard, avec tout ce qui bouge en route :
// programme ou jours changés un mercredi, rythme libre, maladie, douleur forte, pause, séance déplacée ou en plus, arrivée un
// jeudi. Node:test, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { TEMPLATES } from "../../src/domain/templates.js";

const TZ = "Europe/Paris", ID = "n", MON = "2026-12-07", SUN = addDays(MON, 6), NEXT = addDays(MON, 7);
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
/** Tirages répétables. @param {number} s */
function rng(s) {
  let a = s >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const EVENTS = ["", "", "", "", "", "prog", "jours", "libre", "malade", "douleur", "pause", "reprise", "extra", "deplace"];
const RHYTHMS = [[1, 3, 5], [2, 4, 6], [1, 4], [2, 5, 7], [1, 2, 4, 5]];

/** Une vie de deux ou trois semaines ; la dernière est mouvementée. @param {number} seed @param {(w: any, day: string) => void} [each] chaque soir de la dernière semaine */
function life(seed, each) {
  const r = rng(seed), pick = (/** @type {any[]} */ l) => l[Math.floor(r() * l.length)];
  const start = pick(["2026-11-23", "2026-11-23", "2026-11-23", addDays(MON, Math.floor(r() * 6))]), t0 = T(start, 7);
  /** @type {any} */
  let w = { v: 1, ns: "test", createdAt: t0, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "complet", timezone: TZ, id: ID, sex: "F", templateId: pick(/** @type {any[]} */ (TEMPLATES)).id }, t0);
  w = E.acceptInvite(w, { code: w.clients[0].invite.code }, t0);
  const plan = Array.from({ length: 7 }, () => pick(EVENTS)), skip = r() < 0.5 ? 0 : 0.35, log = start >= MON ? [`arrivée ${start}`] : [];
  let paused = false;
  for (let k = start; k <= SUN; k = addDays(k, 1)) {
    w = E.syncWorld(w, T(k, 7));
    const i = k < MON ? -1 : Math.round((Date.parse(k) - Date.parse(MON)) / 864e5), ev = i >= 0 ? plan[i] : "", at = T(k, 9), before = w;
    const p = E.programFor(w, ID);
    if (ev === "prog") w = E.assignProgram(w, { templateId: pick(/** @type {any[]} */ (TEMPLATES)).id, clientIds: [ID], start: pick(["maintenant", addDays(k, 1), addDays(k, 2)]) }, at);
    if ((ev === "jours" || ev === "libre") && p) w = E.updateProgram(w, { program: { ...p, schedule: ev === "libre" ? { mode: "souple", perWeek: pick([1, 2, 3, 4]) } : { mode: "fixe", days: pick(RHYTHMS) } } }, at);
    if (ev === "malade") w = E.setSick(w, { clientId: ID, sick: true }, at);
    if (ev === "douleur") w = E.saveReadiness(w, { clientId: ID, sleep: 2, energy: 2, pain: { zone: "genou", score: 9 } }, at);
    if (ev === "pause" && !paused) { w = E.setClientStatus(w, { clientId: ID, status: "en_pause" }, at); paused = w !== before; }
    if (ev === "reprise" && paused) { w = E.setClientStatus(w, { clientId: ID, status: "actif" }, at); paused = false; }
    if (ev === "deplace") { const o = E.moveOptions(w, ID, k, at); if (o && o.to.length) w = E.moveSession(w, { clientId: ID, from: k, to: pick(o.to) }, at); }
    if (ev && w !== before) log.push(`${ev} ${k.slice(8)}`);
    const ag = E.agendaFor(w, ID, T(k, 18)), due = !!ag && ag.today.kind === "seance" && (!ag.today.optional || r() < 0.3);
    if ((due && r() >= skip) || (ev === "extra" && ag && ag.today.kind !== "faite")) {
      let x = E.startSession(w, { clientId: ID }, T(k, 18));
      const cur = E.programFor(w, ID);
      if (x === w && ev === "extra" && cur) x = E.startSession(w, { clientId: ID, sessionId: pick(/** @type {any[]} */ (cur.sessions)).id }, T(k, 18));
      const today = x !== w ? /** @type {any} */ (E.todayFor(x, ID, T(k, 18, 1))) : null, it = today && today.items[0];
      if (it) { x = E.logSet(x, { clientId: ID, itemId: it.itemId, reps: 8 }, T(k, 18, 5)); w = E.finishSession(x, { clientId: ID, rpe: 6 }, T(k, 18, 40)); if (i >= 0) log.push(`séance ${k.slice(8)}`); }
    }
    if (each && i >= 0 && !paused) each(w, k);
  }
  if (paused) w = E.setClientStatus(w, { clientId: ID, status: "actif" }, T(SUN, 21));
  return { w, log };
}

test("fiche, bilan et Progrès : le même « fait sur prévu », quoi qu'il arrive pendant la semaine", () => {
  let bilans = 0, busy = 0;
  for (let seed = 1; seed <= 220; seed++) {
    const { w, log } = life(seed), p = E.programFor(w, ID);
    if (!p) continue;
    const goal = E.weekGoal(w, ID, T(SUN, 23)), W = E.syncWorld(w, T(NEXT, 9)), c = W.clients[0], P = /** @type {any} */ (E.programFor(W, ID)), days = E.daysOf(W, ID), today = E.todayOf(c, T(NEXT, 9));
    const chk = W.checkins.find(x => x.clientId === ID && x.week === MON), m = chk && /** @type {any} */ (E.freshCheckin(W, chk, T(NEXT, 9))).metrics;
    const progres = E.weeklyAdherence(c, P, days, 2, today)[0], story = `n° ${seed} : ${log.join(", ")}`;
    const x = E.metrics(c, days, MON, SUN, { program: P, today, viewer: "eleve", begun: true });
    assert.deepEqual([x.done, x.planned], [progres.done, progres.planned], `bilan de l'élève et Progrès, ${story}`);
    if (log.length > 2) busy++;
    if (m) { bilans++; assert.deepEqual([m.done, m.planned], [progres.done, progres.planned], `bilan et Progrès, ${story}`); }
    // Programme en cours pas encore commencé : dimanche soir, sa première séance est encore possible ; lundi, elle attend.
    const all = E.plannedIn(c, P, days, MON, SUN, today).planned, begun = E.plannedIn(c, P, days, MON, SUN, today, { begun: true }).planned;
    if (P.id === p.id && all === begun && goal.done) assert.deepEqual([goal.done, goal.of], [progres.done, progres.planned], `fiche et Progrès, ${story}`);
  }
  assert.ok(bilans > 100 && busy > 100, `${bilans} bilans, ${busy} semaines mouvementées`);
});

test("chaque soir de la semaine, le même total et le même reste : fiche, bilan, Progrès et Tendances (V5C-07)", () => {
  let seen = 0, open = 0;
  for (let seed = 1; seed <= 160; seed++) {
    life(seed, (w, k) => {
      const P = E.programFor(w, ID), now = T(k, 23), c = w.clients[0], today = E.todayOf(c, now);
      if (!P) return;
      const days = E.daysOf(w, ID), a = E.withoutUnsaid(w, c, E.weeklyAdherence(c, P, days, 1, today)[0]), g = E.weekGoal(w, ID, now), what = `n° ${seed}, ${k}`;
      if (g.possible) return; // première séance proposée dès l'arrivée : « 0 séance sur 2 possibles », pas encore de bilan
      assert.deepEqual([g.done, g.of, g.ahead || 0], [a.done, a.planned, a.ahead || 0], `fiche et Progrès, ${what}`);
      // Le bilan de cette semaine, lu ce soir-là (le coach peut l'ouvrir dès le vendredi).
      const m = E.freshCheckin(w, /** @type {any} */ ({ id: `chk_${ID}_${MON}`, clientId: ID, week: MON, status: "a_valider", metrics: {}, proposals: [] }), now).metrics;
      assert.deepEqual([m.done, m.planned, m.ahead || 0], [a.done, a.planned, a.ahead || 0], `bilan et Progrès, ${what}`);
      // Ce qui reste tient dans le total : jamais « 3 séances sur 3, une encore prévue ».
      assert.ok(m.done + (m.ahead || 0) <= Math.max(m.planned, m.done), `le compte est rond, ${what} : ${JSON.stringify(m)}`);
      // Rien de dû et pas fait : l'assiduité est entière, même s'il en reste.
      if (m.planned - (m.ahead || 0) <= m.done) assert.equal(m.adherence, 1, what);
      seen++; if (a.ahead) open++;
    });
  }
  assert.ok(seen > 600 && open > 300, `${seen} soirs, dont ${open} avec une séance encore prévue`);
});

test("rythme libre : une semaine partagée entre deux programmes à « 2 par semaine » demande deux séances, pas trois", () => {
  const start = "2026-11-23";
  /** @type {any} */
  let w = { v: 1, ns: "test", createdAt: T(start, 7), coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "complet", timezone: TZ, id: ID, sex: "F", templateId: "tpl-fullbody-debutant" }, T(start, 7));
  w = E.acceptInvite(w, { code: w.clients[0].invite.code }, T(start, 7));
  const free = (/** @type {any} */ x, /** @type {string} */ day) => E.updateProgram(x, { program: { .../** @type {any} */ (E.programFor(x, ID)), schedule: { mode: "souple", perWeek: 2 } } }, T(day, 7, 30));
  const train = (/** @type {any} */ x, /** @type {string} */ day) => { let y = E.startSession(E.syncWorld(x, T(day, 8)), { clientId: ID }, T(day, 18)); y = E.logSet(y, { clientId: ID, itemId: /** @type {any} */ (E.todayFor(y, ID, T(day, 18, 1))).items[0].itemId, reps: 8 }, T(day, 18, 5)); return E.finishSession(y, { clientId: ID, rpe: 6 }, T(day, 18, 40)); };
  w = train(train(free(w, start), MON), addDays(MON, 1));
  w = free(E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: [ID], start: "maintenant" }, T(addDays(MON, 3), 9)), addDays(MON, 3));
  assert.deepEqual([E.weekGoal(w, ID, T(addDays(MON, 4), 9)).done, E.weekGoal(w, ID, T(addDays(MON, 4), 9)).of], [2, 2]);
  w = train(w, addDays(MON, 5));
  const g = E.weekGoal(w, ID, T(SUN, 9));
  assert.equal(g.of, 2);
  assert.equal(g.text.replace(/\s/g, " "), "3 séances faites (2 prévues)");
});
