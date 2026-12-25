// @ts-check
// NC-01 : une charge (ou une durée) changée à la main par le coach pour UN élève est la cible de sa prochaine séance,
// même avec un historique ; l'éditeur montre les charges de sa prochaine séance ; le message du fil dit le vrai
// changement ; rien ne change, ni ne s'annonce, quand le coach n'y touche pas.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { diffPrograms } from "../../src/domain/program.js";
import { getExercise } from "../../src/domain/exercises.js";
import { tsAt, addDays } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Program} Program */
/** @typedef {import("../../src/lib/types.js").Item} Item */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/**
 * Alex, programme « corps entier débutant » le lundi (A), le mercredi (B) et le vendredi (C).
 * @param {string} start @param {any} [rules]
 */
function world(start, rules = {}) {
  const t = T(start, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(undefined, undefined, rules), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "alex");
  assert.ok(p);
  return E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
}

/**
 * Séance du jour faite en entier, toutes les séries à `reps` répétitions (15 : en haut de toute fourchette), à la charge
 * prévue (20 kg au premier essai) sauf `kg(exerciseId)` donné.
 * @param {World} w @param {string} day @param {{ reps?:number, kg?:(exerciseId:string) => number|undefined, sec?:number }} [o]
 */
function session(w, day, o = {}) {
  const t0 = T(day, 18);
  let n = E.startSession(w, { clientId: "alex" }, t0);
  assert.notEqual(n, w, `séance du ${day}`);
  const plan = E.todayFor(n, "alex", t0 + 60000);
  assert.ok(plan);
  let k = 0;
  for (const it of plan.items) {
    for (const s of it.sets) {
      /** @type {any} */
      const a = { clientId: "alex", itemId: it.itemId, feel: "correct" };
      if (it.unit === "sec") a.sec = o.sec ?? (s.sec || 30); else if (it.unit === "m") a.m = s.m || 200; else a.reps = o.reps ?? 15;
      const mine = o.kg && it.exerciseId ? o.kg(it.exerciseId) : undefined;
      const kg = mine !== undefined ? mine : s.kg ? s.kg : it.target.kind === "calibrage" ? 20 : undefined;
      if (kg) a.kg = kg;
      n = E.logSet(n, a, t0 + 120000 + 30000 * k++);
    }
  }
  return E.finishSession(n, { clientId: "alex", rpe: 6 }, t0 + 50 * 60000);
}
/** Une semaine complète (A lundi, B mercredi, C vendredi). @param {World} w @param {string} monday */
const week = (w, monday) => [0, 2, 4].reduce((x, i) => session(x, addDays(monday, i)), w);

/**
 * Exercice dans la séance qui le contient, telle que l'élève la verrait ce jour-là.
 * @param {World} w @param {number} now @param {string} exerciseId @param {string} [clientId]
 */
function planned(w, now, exerciseId, clientId = "alex") {
  const p = /** @type {Program} */ (E.programFor(w, clientId));
  const s = p.sessions.find(x => x.blocks.some(b => b.items.some(i => i.exerciseId === exerciseId)));
  const it = E.todayFor(w, clientId, now, { sessionId: s && s.id })?.items.find(i => i.exerciseId === exerciseId);
  assert.ok(it, exerciseId);
  return it;
}
/** Exercices d'un programme. @param {Program} p @returns {(Item & { cur?: any })[]} */
const itemsOf = p => p.sessions.flatMap(s => s.blocks.flatMap(b => b.items));
/** Exercice tel que l'éditeur le montre (« Modifier pour Alex »). @param {World} w @param {number} now @param {string} exerciseId @param {string} [clientId] */
function shown(w, now, exerciseId, clientId = "alex") {
  const p = /** @type {Program} */ (E.programFor(w, clientId));
  const it = itemsOf(E.showLoads(w, clientId, p, p, now)).find(x => x.exerciseId === exerciseId);
  assert.ok(it, exerciseId);
  return it;
}
/**
 * Le coach ouvre « Modifier pour … », change ce qu'il veut dans l'éditeur, et enregistre.
 * @param {World} w @param {number} now @param {(it: any) => void} edit @param {string} [clientId]
 */
function coachEdits(w, now, edit, clientId = "alex") {
  const p = /** @type {Program} */ (E.programFor(w, clientId));
  /** @type {Program} */
  const draft = JSON.parse(JSON.stringify(E.showLoads(w, clientId, p, p, now)));
  for (const it of itemsOf(draft)) edit(it);
  return E.updateProgram(w, { program: draft }, now);
}
/** Messages du fil d'un élève. @param {World} w @param {string} [clientId] */
const thread = (w, clientId = "alex") => w.messages.filter(m => m.clientId === clientId).map(m => m.text);
/** Ce que son dernier message dit de changé, une phrase simple par ligne (RC1-10). @param {World} w */
const changes = w => w.messages.filter(m => m.clientId === "alex").slice(-1)[0].change?.lines;

test("charge du coach plus forte que l'historique : la cible de la prochaine séance, même en « Mon accord »", () => {
  let w = week(world("2026-11-30", { autoProgression: false }), "2026-11-30");
  const sat = T("2026-12-05", 10);
  // Hausse proposée, pas encore validée : l'éditeur montre la charge de sa prochaine séance (20 kg), pas une autre.
  const prop = w.decisions.find(d => d.kind === "hausse_charge" && d.title.startsWith("Squat goblet"));
  assert.equal(prop?.status, "proposee");
  assert.equal(shown(w, sat, "squat-goblet").kg, 20);
  assert.equal(planned(w, T("2026-12-07", 17), "squat-goblet").sets[0].kg, 20);
  const said = thread(w).length;
  w = coachEdits(w, sat, it => { if (it.exerciseId === "squat-goblet") it.kg = 30; });
  // Sa prochaine séance : 30 kg, le choix du coach (son accord : jamais retenu par la hausse en attente).
  const sq = planned(w, T("2026-12-07", 17), "squat-goblet");
  assert.deepEqual(sq.sets.map(s => s.kg), [30, 30, 30]);
  assert.equal(sq.target.kind, "choisie");
  assert.equal(sq.target.why, "Charge choisie par Léa : 30 kg.");
  // La hausse proposée n'a plus d'objet : écartée (l'approuver annoncerait 22,5 kg).
  assert.equal(w.decisions.find(d => d.id === prop?.id)?.status, "refusee");
  assert.equal(E.approveDecision(w, { decisionId: /** @type {string} */ (prop?.id) }, sat + 60000), w);
  // Le fil dit le vrai changement : de sa charge actuelle à la nouvelle.
  assert.deepEqual([thread(w).slice(said), changes(w)], [["Léa a ajusté ton programme."], ["Squat goblet : 30 kg au lieu de 20 kg"]]);
  // Rouvert dans l'éditeur : 30 kg.
  assert.equal(shown(w, sat + 60000, "squat-goblet").kg, 30);
  // Douleur au genou ce jour-là : pas de hausse sur cet exercice, même choisie (la sécurité d'abord).
  const hurt = E.saveReadiness(w, { clientId: "alex", sleep: 3, energy: 3, pain: { zone: "genou", score: 2 } }, T("2026-12-07", 8));
  const held = planned(hurt, T("2026-12-07", 17), "squat-goblet");
  assert.equal(held.sets[0].kg, 20);
  assert.match(held.target.why, /^Douleur au genou aujourd'hui/);
});

test("baisse puis séance faite à cette charge : la progression repart de ce qui a été fait", () => {
  let w = week(world("2026-11-30"), "2026-11-30");
  const sat = T("2026-12-05", 10);
  // Fentes arrière (haltères) : 20 kg la dernière fois, toutes les séries en haut → 22 kg la prochaine fois.
  const before = planned(w, T("2026-12-09", 17), "fentes-arriere");
  const up = before.sets[0].kg;
  assert.ok(typeof up === "number" && up > 20);
  assert.equal(shown(w, sat, "fentes-arriere").kg, up, "l'éditeur montre la charge de sa prochaine séance");
  const said = thread(w).length;
  w = coachEdits(w, sat, it => { if (it.exerciseId === "fentes-arriere") it.kg = 4; });
  assert.deepEqual([thread(w).slice(said), changes(w)], [["Léa a ajusté ton programme."], [`Fentes arrière : 4 kg par haltère au lieu de ${String(up).replace(".", ",")} kg`]]);
  const fe = planned(w, T("2026-12-09", 17), "fentes-arriere");
  assert.deepEqual(fe.sets.map(s => s.kg), [4, 4]);
  assert.equal(fe.target.why, "Charge choisie par Léa : 4 kg par haltère.");
  // Séance A du lundi : rien ne change pour le squat (pas touché).
  w = session(w, "2026-12-07");
  // Séance B faite à 4 kg, toutes les séries en haut de la fourchette : la suite part de 4 kg, jamais de l'ancienne charge.
  w = session(w, "2026-12-09");
  const next = planned(w, T("2026-12-16", 17), "fentes-arriere");
  const inc = E.incrementFor(getExercise("fentes-arriere"));
  assert.deepEqual(next.sets.map(s => s.kg), [4 + inc, 4 + inc]);
  assert.equal(next.target.kind, "hausse");
  const dec = w.decisions.find(d => d.kind === "hausse_charge" && d.title.startsWith("Fentes arrière") && d.data && d.data.fromKg === 4);
  assert.ok(dec, "la hausse suivante part de la séance faite (4 kg)");
  assert.equal(shown(w, T("2026-12-10", 10), "fentes-arriere").kg, 4 + inc);
  // Trois semaines plus tard, la progression suit toujours ce qui a été fait : jamais de retour à 4 kg.
  for (const mon of ["2026-12-14", "2026-12-21", "2026-12-28"]) w = week(w, mon);
  const later = planned(w, T("2027-01-06", 17), "fentes-arriere");
  assert.ok(/** @type {number} */ (later.sets[0].kg) > 4 + inc, `toujours en progression : ${later.sets[0].kg}`);
  assert.notEqual(later.target.kind, "choisie");
});

test("une baisse du coach n'est jamais remplacée par une hausse automatique avant la séance à cette charge", () => {
  let w = week(world("2026-11-30"), "2026-11-30");
  w = coachEdits(w, T("2026-12-05", 10), it => { if (it.exerciseId === "fentes-arriere") it.kg = 4; });
  w = session(w, "2026-12-07");
  // Séance B faite à 20 kg (au-dessus de la charge choisie) : 4 kg reste la cible, aucune hausse proposée ni appliquée.
  const n0 = w.decisions.length;
  w = session(w, "2026-12-09", { kg: id => (id === "fentes-arriere" ? 20 : undefined) });
  assert.ok(!w.decisions.slice(n0).some(d => d.family === "progression" && d.title.startsWith("Fentes arrière")));
  const fe = planned(w, T("2026-12-16", 17), "fentes-arriere");
  assert.deepEqual(fe.sets.map(s => s.kg), [4, 4]);
  assert.equal(fe.target.kind, "choisie");
  assert.equal(shown(w, T("2026-12-10", 10), "fentes-arriere").kg, 4);
  // Faite ensuite à 4 kg : la progression reprend.
  w = session(w, "2026-12-11");
  w = session(w, "2026-12-14");
  w = session(w, "2026-12-16");
  assert.notEqual(planned(w, T("2026-12-23", 17), "fentes-arriere").target.kind, "choisie");
});

test("durée tenue baissée par le coach : la cible, puis la progression repart du temps tenu", () => {
  // Gainage latéral : 40 s tenues à chaque série → la prochaine fois, au moins autant. Le coach le baisse à 15 s (reprise).
  let w = [0, 2, 4].reduce((x, i) => session(x, addDays("2026-11-30", i), { sec: 40 }), world("2026-11-30"));
  const fri = T("2026-12-11", 17);
  assert.ok(/** @type {number} */ (planned(w, fri, "gainage-lateral").sets[0].sec) >= 40);
  assert.equal(shown(w, T("2026-12-05", 9), "gainage-lateral").sec, planned(w, fri, "gainage-lateral").sets[0].sec, "l'éditeur montre la durée de sa prochaine séance");
  w = coachEdits(w, T("2026-12-05", 10), it => { if (it.exerciseId === "gainage-lateral") it.sec = 15; });
  const g = planned(w, fri, "gainage-lateral");
  assert.deepEqual(g.sets.map(s => s.sec), [15, 15]);
  assert.equal(g.target.why, "Durée choisie par Léa : 15 s par série.");
  assert.equal(shown(w, T("2026-12-05", 11), "gainage-lateral").sec, 15);
  w = session(w, "2026-12-07");
  w = session(w, "2026-12-09");
  w = session(w, "2026-12-11", { sec: 15 });
  const next = planned(w, T("2026-12-18", 17), "gainage-lateral");
  assert.notEqual(next.target.kind, "choisie");
  assert.ok(/** @type {number} */ (next.sets[0].sec) <= 20, `repart de 15 s tenues : ${next.sets[0].sec}`);
});

test("aucune modification : rien ne change, rien n'est annoncé ; une autre modification garde la charge de l'élève", () => {
  const w0 = week(world("2026-11-30"), "2026-11-30");
  const sat = T("2026-12-05", 10);
  const p0 = /** @type {Program} */ (E.programFor(w0, "alex"));
  const plan0 = E.todayFor(w0, "alex", T("2026-12-09", 17));
  // Enregistré tel que montré : mêmes valeurs enregistrées, aucun message, même séance.
  const w1 = coachEdits(w0, sat, () => {});
  assert.deepEqual(thread(w1), thread(w0));
  assert.deepEqual(itemsOf(/** @type {Program} */ (E.programFor(w1, "alex"))), itemsOf(p0));
  assert.deepEqual(E.todayFor(w1, "alex", T("2026-12-09", 17))?.items.map(i => i.sets), plan0?.items.map(i => i.sets));
  // Seul le repos change : la charge reste celle de la progression (aucun choix noté), le message ne parle que du repos.
  const w2 = coachEdits(w0, sat, it => { if (it.exerciseId === "fentes-arriere") it.restSec = 90; });
  const fe = itemsOf(/** @type {Program} */ (E.programFor(w2, "alex"))).find(x => x.exerciseId === "fentes-arriere");
  assert.equal(fe?.kgAt, undefined);
  assert.equal(fe?.kg, itemsOf(p0).find(x => x.exerciseId === "fentes-arriere")?.kg);
  assert.deepEqual([thread(w2).slice(-1)[0], changes(w2)], ["Léa a ajusté ton programme.", ["Fentes arrière : repos de 1 min 30 au lieu de 1 min"]]);
  assert.deepEqual(planned(w2, T("2026-12-09", 17), "fentes-arriere").sets.map(s => s.kg), planned(w0, T("2026-12-09", 17), "fentes-arriere").sets.map(s => s.kg));
});

test("modèle (sans élève) : ses charges restent les siennes, jamais de choix noté ; un nouvel élève part de sa charge", () => {
  let w = world("2026-11-30");
  const t = T("2026-12-01", 9);
  const tpl = /** @type {Program} */ (E.templateOf(w, "tpl-fullbody-debutant") || null);
  // Copie du modèle dans « Mes programmes », charge écrite par le coach ; une marque de choix venue d'ailleurs est ignorée.
  /** @type {any} */
  const mine = JSON.parse(JSON.stringify(E.programFor(w, "alex")));
  mine.id = "prg-mien"; delete mine.clientId; delete mine.templateId;
  for (const it of itemsOf(mine)) if (it.exerciseId === "fentes-arriere") { it.kg = 8; it.kgAt = t; }
  w = E.updateProgram(w, { program: mine }, t);
  const saved = /** @type {Program} */ (w.programs.find(p => p.id === "prg-mien"));
  const fe = itemsOf(saved).find(x => x.exerciseId === "fentes-arriere");
  assert.equal(fe?.kg, 8);
  assert.equal(fe?.kgAt, undefined, "un modèle ne garde jamais de choix fait pour un élève");
  assert.ok(tpl === null || tpl);
  // Assigné à Bea, sans historique : la charge du modèle, comme avant.
  w = E.addClient(w, { firstName: "Bea", level: "complet", timezone: TZ, id: "bea", templateId: "prg-mien" }, t);
  const copy = E.programFor(w, "bea");
  assert.ok(copy);
  const it = E.nextTargets(w, "bea", copy, t).get(/** @type {string} */ (itemsOf(copy).find(x => x.exerciseId === "fentes-arriere")?.id));
  assert.equal(it?.kg, 8);
  assert.equal(it?.why, "Charge prévue par Léa : 8 kg par haltère.");
});

test("propagation du modèle : une charge du modèle qui ne change rien pour l'élève n'est pas annoncée ; un choix du coach reste", () => {
  let w = week(world("2026-11-30"), "2026-11-30");
  const sat = T("2026-12-05", 10);
  // Le coach a choisi 4 kg pour Alex aux fentes.
  w = coachEdits(w, sat, it => { if (it.exerciseId === "fentes-arriere") it.kg = 4; });
  // Le coach copie le modèle pour l'éditer : Alex suit « prg-base ».
  const p = /** @type {Program} */ (E.programFor(w, "alex"));
  assert.ok(p.templateId);
  const tpl = /** @type {Program} */ (E.templateOf(w, /** @type {string} */ (p.templateId)));
  assert.ok(tpl);
  // Le modèle change la charge des fentes (12 kg) et celle de la presse (40 kg) : rien ne change pour Alex.
  /** @type {any} */
  const t2 = JSON.parse(JSON.stringify(tpl));
  t2.version = (tpl.version || 1) + 1; // une nouvelle version du modèle : la copie d'Alex est en retard
  for (const it of itemsOf(t2)) { if (it.exerciseId === "fentes-arriere") it.kg = 12; if (it.exerciseId === "presse-cuisses") it.kg = 40; }
  const said = thread(w).length;
  const presse = planned(w, T("2026-12-09", 17), "presse-cuisses").sets.map(s => s.kg);
  w = E.updateProgram(w, { program: t2 }, sat + 60000);
  // Ce que voit le coach avant d'appliquer (« Appliquer à… ? ») : rien ne change pour Alex, sa presse suit sa
  // progression ; tels qu'enregistrés, les changements de la copie, eux, existent bien.
  const seen = E.propagationPreview(w, tpl.id, undefined, sat + 90000).find(e => e.clientId === "alex");
  assert.deepEqual(seen ? seen.changes : [], []);
  const raw = E.propagationPreview(w, tpl.id).find(e => e.clientId === "alex");
  assert.ok(raw && raw.changes.some(c => /Presse à cuisses/.test(c.label)), JSON.stringify(raw));
  w = E.propagateTemplate(w, { templateId: tpl.id }, sat + 120000);
  const copy = itemsOf(/** @type {Program} */ (E.programFor(w, "alex")));
  assert.equal(copy.find(i => i.exerciseId === "presse-cuisses")?.kg, 40, "la copie a bien reçu la charge du modèle");
  assert.deepEqual(thread(w).slice(said), [], "rien n'est annoncé : sa prochaine séance ne change pas");
  assert.deepEqual(planned(w, T("2026-12-09", 17), "fentes-arriere").sets.map(s => s.kg), [4, 4], "le choix du coach pour Alex reste");
  assert.deepEqual(planned(w, T("2026-12-09", 17), "presse-cuisses").sets.map(s => s.kg), presse, "sa presse suit sa progression");
});

test("libellé d'un changement de charge seule : « Fentes arrière 14 kg → 4 kg par haltère »", () => {
  /** @param {number|undefined} kg @param {string} ex @param {string} name */
  const prog = (kg, ex, name) => /** @type {any} */ ({ id: "p", name: "P", sessions: [{ id: "s", name: "Séance B", blocks: [{ id: "b", type: "series", items: [{ id: "i", exerciseId: ex, name, sets: 2, reps: [8, 10], restSec: 60, ...(kg === undefined ? {} : { kg }) }] }] }] });
  assert.deepEqual(diffPrograms(prog(14, "fentes-arriere", "Fentes arrière"), prog(4, "fentes-arriere", "Fentes arrière")).map(c => c.label), ["Séance B : Fentes arrière 14 kg → 4 kg par haltère"]);
  assert.deepEqual(diffPrograms(prog(32, "tirage-vertical", "Tirage vertical"), prog(30, "tirage-vertical", "Tirage vertical")).map(c => c.label), ["Séance B : Tirage vertical 32 kg → 30 kg"]);
  assert.deepEqual(diffPrograms(prog(14, "fentes-arriere", "Fentes arrière"), prog(undefined, "fentes-arriere", "Fentes arrière")).map(c => c.label), ["Séance B : Fentes arrière 14 kg par haltère → sans charge"]);
});

test("une seule vérité : l'éditeur montre exactement les charges et durées de la prochaine séance de chaque élève de la démo", () => {
  const now = Date.parse("2026-12-21T09:30:00+01:00");
  const w = simulate({ seed: 20261220, now });
  let n = 0;
  for (const c of w.clients) {
    const p = E.programFor(w, c.id);
    if (!p) continue;
    const T2 = E.nextTargets(w, c.id, p, now);
    const shownP = E.showLoads(w, c.id, p, p, now);
    for (const s of p.sessions) {
      const plan = E.todayFor(w, c.id, now, { sessionId: s.id });
      // Un jour ordinaire seulement (ni séance du jour déjà commencée, ni mode adapté, ni semaine allégée) : c'est ce que montre l'éditeur.
      if (!plan || plan.log || plan.mode !== "normale" || plan.deload || plan.express || plan.sessionId !== s.id) continue;
      for (const it of plan.items) {
        if (it.sub) continue;
        const t = T2.get(it.itemId);
        assert.ok(t, `${c.id} ${it.name}`);
        assert.deepEqual({ kg: t.kg, reps: t.reps, sec: t.sec, why: t.why, kind: t.kind }, { kg: it.target.kg, reps: it.target.reps, sec: it.target.sec, why: it.target.why, kind: it.target.kind }, `${c.id} ${it.name}`);
        const sh = itemsOf(shownP).find(x => x.id === it.itemId);
        if (sh && sh.cur && "kg" in sh.cur) assert.equal(sh.cur.kg, typeof it.target.kg === "number" && it.target.kg > 0 ? it.target.kg : null, `${c.id} ${it.name} (éditeur)`);
        if (sh && sh.cur && "sec" in sh.cur && typeof it.target.sec === "number") assert.equal(sh.cur.sec, it.target.sec, `${c.id} ${it.name} (éditeur)`);
        n++;
      }
    }
  }
  assert.ok(n > 50, `exercices comparés : ${n}`);
});

test("un élève dont le coach n'a pas touché la charge : rien ne change (progression, « Mon accord », hausses proposées)", () => {
  const now = Date.parse("2026-12-21T09:30:00+01:00");
  const w = simulate({ seed: 20261220, now });
  // Le coach baisse une charge de Julie ; les séances des autres élèves restent identiques.
  const after = coachEdits(w, now, it => { if (it.exerciseId === "fentes-arriere") it.kg = 4; }, "julie");
  for (const c of w.clients) {
    if (c.id === "julie") continue;
    assert.deepEqual(E.todayFor(after, c.id, now)?.items.map(i => i.sets), E.todayFor(w, c.id, now)?.items.map(i => i.sets), c.id);
  }
  assert.deepEqual(after.decisions.filter(d => d.clientId !== "julie"), w.decisions.filter(d => d.clientId !== "julie"));
});
