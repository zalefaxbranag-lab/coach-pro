// @ts-check
// Constats de la sonde « la vraie vie » d'un coach, côté programmes et séances :
// - C06 : changer les jours d'entraînement ne réécrit pas les semaines passées ;
// - C09, C10 : une seule hausse en attente par exercice, jamais périmée ni bloquante, et proposée aussi pour les séances
//   notées par le coach quand rien ne doit bouger sans lui ;
// - C11 : le cycle suivant suit la fin du cycle en cours quand sa durée change ;
// - C12 : une séance commencée garde son contenu quand le coach change le programme ;
// - C14 : l'élève vit à l'heure de son téléphone ;
// - C15 : une séance faite un autre jour de la semaine n'est pas « pas faite ».
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { pairMadeUp, scheduleAt } from "../../src/engine/agenda.js";
import { dayStatus } from "../../src/views/coach/client-today.js";
import { inviteWorld } from "../../src/views/shared/invite-link.js";
import { followPhone } from "../../src/views/shared/world-sync.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} k @param {number} h @param {number} [m] */
const T = (k, h, m = 0) => tsAt(k, h, m, TZ);
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
const D0 = "2026-10-05"; // un lundi

/** Coach Paul et Julie, full body lundi, mercredi, vendredi. @param {Record<string, any>} [rules] @param {any} [more] @returns {World} */
function base(rules = {}, more = {}) {
  let w = /** @type {any} */ ({ ns: "demo", version: 1, createdAt: T(D0, 7), coach: { id: "paul", firstName: "Paul", lastName: "Roy", brand: { color: "#2255aa" }, word: "élève", rules: { ...E.DEFAULT_RULES, ...rules } },
    clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: null, assistant: {} });
  w = E.addClient(w, { firstName: "Julie", level: "complet", timezone: TZ, id: "julie", templateId: "tpl-fullbody-debutant", goal: "remise_en_forme", ...more }, T(D0, 8));
  const c = E.clientOf(w, "julie");
  assert.ok(c && c.invite);
  w = E.acceptInvite(w, { code: c.invite.code }, T(D0, 8, 30));
  assert.deepEqual(/** @type {any} */ (E.programFor(w, "julie")).schedule, { mode: "fixe", days: [1, 3, 5] });
  return w;
}
/** Jour suivant. @param {string} k @param {number} n */
const plus = (k, n) => new Date(Date.parse(`${k}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/**
 * Fait une séance, toutes les séries en haut de la fourchette. @param {World} w @param {string} k
 * @param {{ kg?: number, reps?: "haut"|"bas", feel?: string, sessionId?: string, stop?: boolean }} [o]
 */
function train(w, k, o = {}) {
  const at = T(k, 18);
  let x = E.syncWorld(w, at);
  x = E.startSession(x, { clientId: "julie", id: `s${k.replace(/-/g, "")}`, ...(o.sessionId ? { sessionId: o.sessionId } : {}) }, at);
  const plan = E.todayFor(x, "julie", at + 1000);
  assert.ok(plan && plan.log && plan.log.status === "en_cours", `séance du ${k}`);
  const p = E.programFor(x, "julie");
  const items = new Map((p ? p.sessions : []).flatMap(s => s.blocks.flatMap(b => b.items)).map(i => [i.id, i]));
  let i = 0;
  for (const it of plan.items) {
    const r = items.get(it.itemId)?.reps;
    const sets = it.sets.map(s => ({ itemId: it.itemId, exerciseId: it.exerciseId, set: s.set, reps: s.reps ? (Array.isArray(r) ? r[o.reps === "bas" ? 0 : 1] : s.reps) : undefined, sec: s.sec, m: s.m,
      kg: s.kg ?? (it.unit === "reps" && it.target.kind === "calibrage" ? o.kg ?? 20 : undefined), feel: o.feel || "correct" }));
    x = E.logSets(x, { clientId: "julie", sets }, at + ++i * 120000);
  }
  return E.finishSession(x, { clientId: "julie", rpe: 6 }, at + 3000000);
}
/** Toutes les séances prévues de D0 à `to` (exclu), sauf celles de `skip`. @param {World} w @param {string} to @param {string[]} [skip] */
function live(w, to, skip = []) {
  for (let k = D0; k < to; k = plus(k, 1)) {
    const p = E.todayFor(E.syncWorld(w, T(k, 18)), "julie", T(k, 18));
    if (p && p.kind === "seance" && !p.optional && !skip.includes(k)) w = train(w, k);
  }
  return w;
}
/** Modifie le programme de Julie comme l'éditeur. @param {World} w @param {(p: any) => void} fn @param {number} now */
function edit(w, fn, now) {
  const p = E.programFor(w, "julie");
  assert.ok(p);
  const next = JSON.parse(JSON.stringify(E.showLoads(w, "julie", p, p, now)));
  fn(next);
  return E.updateProgram(w, { program: next }, now);
}
/** @param {World} w */
const thread = w => (w.messages || []).filter(m => m && m.clientId === "julie").map(m => sp(m.text || ""));
/** @param {World} w */
const raises = w => (w.decisions || []).filter(d => d.clientId === "julie" && d.family === "progression" && d.status === "proposee");

/* ================= C06 ================= */

test("C06 : jours changés un dimanche soir : les semaines d'avant gardent leurs jours, rien n'est manqué ni inventé", () => {
  const w = live(base(), "2026-11-16");
  const now = T("2026-11-15", 20);
  const before = E.regularWeeks(w, "julie", now).weeks;
  assert.equal(before, 5);
  const y = E.syncWorld(edit(w, p => { p.schedule = { mode: "fixe", days: [2, 4, 6] }; }, now), T("2026-11-16", 9));
  const p = E.programFor(y, "julie");
  assert.ok(p);
  assert.deepEqual(p.rhythms, [{ to: "2026-11-14", schedule: { mode: "fixe", days: [1, 3, 5] } }]);
  assert.deepEqual([scheduleAt(p, "2026-11-13").days, scheduleAt(p, "2026-11-15").days], [[1, 3, 5], [2, 4, 6]]);
  const ag = E.agendaFor(y, "julie", T("2026-11-16", 9));
  assert.ok(ag);
  assert.deepEqual(ag.days.filter(d => d.status === "manquee"), []);
  assert.ok(E.regularWeeks(y, "julie", T("2026-11-16", 9)).weeks >= before, "la série continue");
  assert.equal((y.decisions || []).filter(d => /^seance_/.test(d.kind)).length, 0, "aucun reçu inventé");
  assert.deepEqual(E.plannedIn(/** @type {any} */ (E.clientOf(y, "julie")), p, E.daysOf(y, "julie"), "2026-11-09", "2026-11-15", "2026-11-16"), { planned: 3, missed: [] });
  // Le nouveau planning vaut pour la suite.
  assert.deepEqual(ag.days.filter(d => d.date >= "2026-11-16" && d.date <= "2026-11-22" && d.kind === "seance").map(d => d.date), ["2026-11-17", "2026-11-19", "2026-11-21"]);
});

test("C06 : changé le jour même après la séance, deux fois dans la soirée, puis remis : l'historique reste juste", () => {
  const w = live(base(), "2026-11-12"); // lundi et mercredi faits
  const now = T("2026-11-11", 20);
  const set = (/** @type {World} */ x, /** @type {number[]} */ days, /** @type {number} */ t) => edit(x, p => { p.schedule = { mode: "fixe", days }; }, t);
  const a = set(w, [2, 4], now);
  assert.deepEqual(E.programFor(a, "julie")?.rhythms, [{ to: "2026-11-11", schedule: { mode: "fixe", days: [1, 3, 5] } }], "la séance de mercredi garde le planning de mercredi");
  const b = set(a, [2, 6], now + 60000);
  assert.equal(E.programFor(b, "julie")?.rhythms?.length, 1, "le planning de la minute n'a jamais servi");
  assert.equal(E.programFor(set(b, [1, 3, 5], now + 120000), "julie")?.rhythms, undefined, "remis comme avant : plus rien à garder");
  // Fixe vers libre : les jours passés restent jugés comme fixes.
  const c = edit(w, p => { p.schedule = { mode: "souple", perWeek: 2 }; }, now);
  const ag = E.agendaFor(c, "julie", now);
  assert.ok(ag && ag.schedule.mode === "souple");
  assert.deepEqual(ag.days.filter(d => d.status === "manquee"), []);
  // Un nouveau programme repart sans les plannings du précédent.
  const n = E.assignProgram(b, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"], id: "neuf" }, now + 180000);
  assert.equal(E.programFor(n, "julie")?.rhythms, undefined);
});

test("C06 : une vraie absence d'avant le changement reste une absence", () => {
  const w = live(base({ missed: "sauter" }), "2026-11-09", ["2026-11-04"]);
  const y = edit(w, p => { p.schedule = { mode: "fixe", days: [2, 4, 6] }; }, T("2026-11-08", 20));
  const ag = E.agendaFor(y, "julie", T("2026-11-09", 9));
  assert.deepEqual(ag?.days.filter(d => d.status === "manquee").map(d => d.date), ["2026-11-04"]);
});

/* ================= C15 ================= */

test("C15 : la séance du lundi faite le mardi compte : rien de « pas faite », la série tient, la fiche le dit", () => {
  const w0 = live(base(), "2026-11-16");
  let w = E.syncWorld(w0, T("2026-11-17", 12));
  assert.deepEqual(E.agendaFor(w, "julie", T("2026-11-17", 12))?.days.filter(d => d.status === "manquee").map(d => d.date), ["2026-11-16"], "mardi midi : pas encore faite");
  const a = E.todayFor(w0, "julie", T("2026-11-16", 18));
  w = train(w, "2026-11-17", { sessionId: a?.sessionId });
  w = train(train(w, "2026-11-18"), "2026-11-20");
  const now = T("2026-11-23", 9), ag = E.agendaFor(w, "julie", now);
  assert.ok(ag);
  const mon = ag.days.find(d => d.date === "2026-11-16"), tue = ag.days.find(d => d.date === "2026-11-17");
  assert.deepEqual([mon?.status, mon?.movedTo, mon?.madeUp, tue?.status, tue?.movedFrom], ["repos", "2026-11-17", true, "faite", "2026-11-16"]);
  assert.deepEqual(ag.days.filter(d => d.status === "manquee"), []);
  assert.deepEqual(dayStatus(/** @type {any} */ (mon)), { word: "Faite plus tard", icon: "circle-check", tone: "ok" });
  const c = E.clientOf(w, "julie"), p = E.programFor(w, "julie");
  assert.ok(c && p);
  assert.deepEqual(E.plannedIn(c, p, E.daysOf(w, "julie"), "2026-11-16", "2026-11-22", "2026-11-23"), { planned: 3, missed: [] });
  assert.ok(E.regularWeeks(w, "julie", T("2026-11-23", 9)).weeks >= 6);
  // Le compteur de la semaine, en cours de semaine : 2 sur 3, jamais « 2 séances faites (1 prévue) ».
  const thu = train(train(E.syncWorld(w0, T("2026-11-17", 12)), "2026-11-17", { sessionId: a?.sessionId }), "2026-11-18");
  assert.equal(E.weekGoal(thu, "julie", T("2026-11-19", 9)).text, "2 séances sur 3");
});

test("C15 : en avance aussi ; une semaine à deux séances sur trois garde sa séance pas faite ; une autre semaine ne rattrape rien", () => {
  // Lundi (4) et mercredi (6) manqués, une séance en plus le mardi (5) : lundi seulement. Dimanche (10), lundi suivant (11) : une autre semaine.
  assert.deepEqual([...pairMadeUp([4, 6], [5])], [[4, 5]]);
  assert.deepEqual([...pairMadeUp([10], [11])], []);
  assert.deepEqual([...pairMadeUp([4, 6], [5, 9])], [[4, 5], [6, 9]]);
  const w0 = live(base(), "2026-11-16");
  // Vendredi fait dès jeudi.
  let w = train(train(train(w0, "2026-11-16"), "2026-11-18"), "2026-11-19");
  let ag = E.agendaFor(w, "julie", T("2026-11-23", 9));
  assert.equal(ag?.days.find(d => d.date === "2026-11-20")?.madeUp, true);
  // Une seule séance en plus (jeudi) pour deux jours manqués (lundi, mercredi) : il en reste un.
  w = train(train(w0, "2026-11-19"), "2026-11-20");
  ag = E.agendaFor(w, "julie", T("2026-11-23", 9));
  assert.deepEqual(ag?.days.filter(d => d.date >= "2026-11-16" && d.status === "manquee").map(d => d.date), ["2026-11-18"]);
  const c = E.clientOf(w, "julie"), p = E.programFor(w, "julie");
  assert.deepEqual(E.plannedIn(/** @type {any} */ (c), p, E.daysOf(w, "julie"), "2026-11-16", "2026-11-22", "2026-11-23"), { planned: 3, missed: ["2026-11-18"] });
});

/* ================= C09, C10 ================= */

test("C09 : trois semaines sans réponse du coach : une hausse par exercice, la dernière ; une séance ratée la retire", () => {
  const w = live(base({ autoProgression: false }), "2026-10-26");
  const open = raises(w);
  assert.ok(open.length > 0);
  assert.equal(new Set(open.map(d => d.data?.itemId)).size, open.length, "jamais deux hausses pour le même exercice");
  const it = open.find(d => d.data?.sessionId === E.todayFor(w, "julie", T("2026-10-26", 18))?.sessionId);
  assert.ok(it);
  const bad = train(w, "2026-10-26", { reps: "bas", feel: "dur" });
  assert.equal(raises(bad).some(d => d.id === it.id), false, "refaite sans réussir : l'ancienne hausse n'est plus proposée");
});

test("C09 : passage à « Automatique » : les hausses en attente s'appliquent, rien ne reste bloqué ; règle d'un élève aussi", () => {
  const w = live(base({ autoProgression: false }), "2026-10-19");
  const open = raises(w);
  assert.ok(open.length);
  const now = T("2026-10-18", 20);
  const auto = E.setCoachRules(w, { rules: { autoProgression: true } }, now);
  assert.equal(raises(auto).length, 0);
  const p = E.todayFor(auto, "julie", T("2026-10-19", 18));
  const d = open.find(x => x.data?.sessionId === p?.sessionId);
  assert.ok(p && d);
  assert.equal(p.items.find(i => i.itemId === d.data?.itemId)?.target.kg, d.data?.toKg);
  const own = E.updateClient(w, { clientId: "julie", patch: { rules: { autoProgression: true } } }, now);
  assert.equal(raises(own).length, 0);
});

test("C09 : une hausse sans objet disparaît : exercice retiré du programme, ou deux semaines sans séance", () => {
  const w = live(base({ autoProgression: false }), "2026-10-19");
  const d = raises(w)[0];
  const cut = edit(w, p => { for (const s of p.sessions) for (const b of s.blocks) b.items = b.items.filter((/** @type {any} */ i) => i.id !== d.data?.itemId); }, T("2026-10-18", 20));
  assert.equal(raises(E.syncWorld(cut, T("2026-10-19", 9))).some(x => x.id === d.id), false);
  assert.ok(raises(E.syncWorld(w, T("2026-10-25", 9))).length > 0);
  assert.equal(raises(E.syncWorld(w, T("2026-11-02", 9))).length, 0, "elle reviendra plus léger");
});

test("C10 : « Avec mon accord » vaut aussi pour les séances que le coach note ; en automatique, rien à approuver", () => {
  for (const auto of [false, true]) {
    let w = base({ autoProgression: auto }, { format: "presentiel" });
    const k = "2026-10-05";
    const plan = E.todayFor(w, "julie", T(k, 18));
    const p = E.programFor(w, "julie");
    assert.ok(plan && p);
    const items = new Map(p.sessions.flatMap(s => s.blocks.flatMap(b => b.items)).map(i => [i.id, i]));
    const sets = plan.items.flatMap(it => it.sets.map(() => { const r = items.get(it.itemId)?.reps; return { itemId: it.itemId, ...(Array.isArray(r) ? { reps: r[1] } : { sec: 30 }), ...(it.target.kind === "calibrage" ? { kg: 20 } : {}) }; }));
    w = E.logSessionForClient(w, { clientId: "julie", sessionId: plan.sessionId, rpe: 6, sets, id: "p1" }, T(k, 19));
    assert.equal(raises(w).length > 0, !auto);
    const next = E.nextTargets(w, "julie", p, T("2026-10-06", 9));
    const it = plan.items.find(i => i.target.kind === "calibrage");
    assert.ok(it);
    assert.equal(next.get(it.itemId)?.increase, auto, auto ? "monte seule" : "rien ne bouge sans son accord");
  }
});

test("Accord annulé : l'élève est prévenu ; dans la demi-heure, le mot de l'accord est retiré", () => {
  const w0 = base();
  const w1 = E.assignProgram(w0, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"] }, T(D0, 9));
  const d = /** @type {any} */ ({ id: "dec1", clientId: "julie", at: T(D0, 9), family: "strategie", kind: "semaine_allegee", title: "x", why: "y", rule: "z", status: "proposee", data: { week: "2026-10-12" } });
  const ok = E.approveDecision({ ...w1, decisions: [d] }, { decisionId: "dec1" }, T(D0, 10));
  assert.match(String(thread(ok).pop()), /^Semaine allégée validée par Paul/);
  const quick = E.undoDecision(ok, { decisionId: "dec1", by: "coach" }, T(D0, 10, 5));
  assert.equal(thread(quick).length, thread(w1).length, "une hésitation : rien ne reste");
  const late = E.undoDecision(ok, { decisionId: "dec1", by: "coach" }, T(D0, 18));
  assert.equal(thread(late).pop(), "Semaine allégée annulée par Paul : tes séances reprennent comme prévu.");
});

/* ================= C11 ================= */

test("C11 : durée du cycle changée : le cycle suivant suit la nouvelle fin, et l'élève lit la date", () => {
  const w0 = base();
  const p0 = E.programFor(w0, "julie");
  assert.ok(p0 && p0.weeks);
  const end = E.programProgress(w0, "julie", T(D0, 9))?.endsOn;
  assert.ok(end);
  const tpl = E.templatesOf(w0).find(t => t.name === "Haut / Bas");
  assert.ok(tpl);
  const w = E.assignProgram(w0, { templateId: tpl.id, clientIds: ["julie"], start: "apres_actuel", id: "suite" }, T(D0, 9));
  assert.equal(E.clientOf(w, "julie")?.nextProgram?.startsOn, plus(end, 1));
  const now = T("2026-10-12", 9);
  const more = edit(w, p => { p.weeks += 4; }, now);
  assert.equal(E.clientOf(more, "julie")?.nextProgram?.startsOn, plus(end, 29));
  assert.equal(more.programs.find(p => p.id === "suite")?.assignedAt, T(plus(end, 29), 4));
  assert.match(String(thread(more).pop()), /Le programme suivant, Haut \/ Bas, commencera le /);
  assert.equal(E.clientOf(edit(w, p => { p.weeks -= 1; }, now), "julie")?.nextProgram?.startsOn, plus(end, -6));
  // Raccourci au point d'être déjà fini : la suite commence demain, jamais dans le passé.
  assert.equal(E.clientOf(edit(w, p => { p.weeks = 1; }, T("2026-10-19", 9)), "julie")?.nextProgram?.startsOn, "2026-10-20");
  // Placé ailleurs qu'à la fin (date choisie) : il ne bouge pas.
  const dated = E.assignProgram(w0, { templateId: tpl.id, clientIds: ["julie"], start: "2026-11-16", id: "suite" }, T(D0, 9));
  assert.equal(E.clientOf(edit(dated, p => { p.weeks += 4; }, now), "julie")?.nextProgram?.startsOn, "2026-11-16");
});

/* ================= C12 ================= */

test("C12 : le coach change le programme pendant la séance : elle va jusqu'au bout telle qu'elle a commencé", () => {
  const w0 = base(), at = T(D0, 18);
  let w = E.startSession(w0, { clientId: "julie", id: "s1" }, at);
  const plan = E.todayFor(w, "julie", at + 1000);
  assert.ok(plan);
  const first = plan.items.filter(i => i.unit === "reps")[0], second = plan.items.filter(i => i.unit === "reps")[1];
  w = E.logSet(w, { clientId: "julie", itemId: first.itemId, reps: 10, kg: 10 }, at + 60000);
  for (const [what, change] of /** @type {[string, (x: World) => World][]} */ ([
    ["séance retirée", x => edit(x, p => { p.sessions = p.sessions.filter((/** @type {any} */ s) => s.id !== plan.sessionId); }, at + 120000)],
    ["exercice retiré", x => edit(x, p => { for (const s of p.sessions) for (const b of s.blocks) b.items = b.items.filter((/** @type {any} */ i) => i.id !== second.itemId); }, at + 120000)],
    ["autre programme tout de suite", x => E.assignProgram(x, { templateId: "tpl-haut-bas", clientIds: ["julie"], id: "neuf" }, at + 120000)],
  ])) {
    const y = change(w);
    assert.notEqual(y, w, what);
    const p = E.todayFor(y, "julie", at + 180000);
    assert.deepEqual(p?.items.map(i => i.itemId), plan.items.map(i => i.itemId), `${what} : mêmes exercices`);
    assert.equal(p?.setsPlanned, plan.setsPlanned, what);
    const z = E.logSet(y, { clientId: "julie", itemId: second.itemId, reps: 10, kg: 10 }, at + 240000);
    assert.notEqual(z, y, `${what} : la série suivante est notée`);
    assert.match(E.clientState(z, "julie", at + 250000).sentence, new RegExp(`sur ${plan.setsPlanned}`), `${what} : le coach voit le vrai total`);
    const done = E.finishSession(z, { clientId: "julie", rpe: 6 }, at + 3000000);
    assert.equal(E.daysOf(done, "julie")[D0].sessions[0].status, "faite");
    const names = E.programOfLog(done, "julie", E.daysOf(done, "julie")[D0].sessions[0]);
    assert.ok(names?.sessions.some(s => s.blocks.some(b => b.items.some(i => i.id === second.itemId))), `${what} : l'historique garde les exercices`);
  }
  // Un changement qui ne touche pas la séance en cours n'y ajoute rien.
  const other = edit(w, p => { p.sessions.find((/** @type {any} */ s) => s.id !== plan.sessionId).name = "Autre"; }, at + 120000);
  assert.equal(E.daysOf(other, "julie")[D0].sessions[0].session, undefined);
});

/* ================= C14 ================= */

test("C14 : élève arrivé par un lien à La Réunion : sa journée suit son téléphone, à l'arrivée et en voyage", () => {
  const inv = /** @type {any} */ ({ coach: { firstName: "Léa", lastName: "Martin", color: "", word: "élève" }, student: { firstName: "Noé", level: "essentiel", goal: "remise_en_forme", templateId: "" }, code: "ABCDEF" });
  const now = Date.parse("2026-12-23T02:15:00Z"); // mercredi 6 h 15 à La Réunion, 3 h 15 à Paris
  const w = inviteWorld(inv, now, "Indian/Reunion");
  assert.ok(w && w.me);
  const me = E.clientOf(w, w.me.clientId);
  assert.equal(me?.timezone, "Indian/Reunion");
  assert.equal(E.todayOf(me, now), "2026-12-23");
  // Voyage : le téléphone passe à l'heure de Tokyo, l'app aussi ; un fuseau illisible ne change rien.
  const t = followPhone(w, "demo", "Asia/Tokyo", now);
  assert.equal(E.clientOf(t, w.me.clientId)?.timezone, "Asia/Tokyo");
  assert.equal(followPhone(w, "demo", undefined, now), w);
  assert.equal(followPhone(w, "demo", "Pas/Un_Fuseau", now), w);
  // Démo partagée (le téléphone du coach) : l'élève garde son fuseau.
  const shared = { ...base(), me: { clientId: "julie" } };
  assert.equal(followPhone(/** @type {any} */ (shared), "demo", "Asia/Tokyo", now), shared);
  assert.equal(E.clientOf(followPhone(/** @type {any} */ (shared), "solo", "Asia/Tokyo", now), "julie")?.timezone, "Asia/Tokyo");
});

test("Règle « séance manquée » changée après coup : ce qui a été annoncé à l'élève reste vrai, la règle vaut pour la suite", () => {
  const w0 = live(base(), "2026-11-16");
  const w = E.syncWorld(w0, T("2026-11-17", 9)); // lundi manqué, « la séance passe à mercredi »
  const told = (w.decisions || []).find(d => d.kind === "seance_decalee" && d.data?.date === "2026-11-16");
  assert.ok(told);
  const name = told.data?.name;
  for (const missed of ["sauter", "rattraper_weekend"]) {
    const y = E.syncWorld(E.setCoachRules(w, { rules: { missed } }, T("2026-11-17", 10)), T("2026-11-17", 10));
    assert.equal(E.agendaFor(y, "julie", T("2026-11-17", 10))?.days.find(d => d.date === "2026-11-18")?.name, name, missed);
  }
  // Manquée ensuite : la nouvelle règle.
  const y = E.syncWorld(E.setCoachRules(w, { rules: { missed: "sauter" } }, T("2026-11-17", 10)), T("2026-11-19", 9));
  assert.ok((y.decisions || []).some(d => d.kind === "seance_sautee" && d.data?.date === "2026-11-18"));
});
