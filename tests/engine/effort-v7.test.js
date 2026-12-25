// @ts-check
// Effort (ELV-01, ELV-08 a, P2) : ce que l'app fait faire est faisable, et annoncé pour ce que c'est. Un balayage par les vrais
// chemins de l'app (invitation, solo, douleur avant et pendant la séance), la dose des remplaçants, la durée affichée, les zones.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { EXERCISES, getExercise, alternativesFor } from "../../src/domain/exercises.js";
import { impactOf } from "../../src/domain/effort.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { CARE_ZONES } from "../../src/domain/zones.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { sessionMinutes } from "../../src/domain/program.js";
import { doseFor, shortItem, calmBlock, repairDoses, LASTS } from "../../src/engine/dose.js";
import { swapItem } from "../../src/views/coach/editor-model.js";
import { buildSoloWorld, equipmentOf } from "../../src/views/student/onboarding-solo.js";
import { joinWorld } from "../../src/views/student/onboarding.js";
import { createInvite } from "../../src/views/coach/invite-data.js";
import { replaceChoices } from "../../src/views/student/session-plan.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/engine/session.js").TodayPlan} TodayPlan */

const TZ = "Europe/Paris", T0 = tsAt("2026-12-21", 9, 0, TZ), T1 = T0 + 3600000;
const NON = Object.fromEntries(HEALTH_IDS.map(id => [id, false]));
const CARE = CARE_ZONES.map(z => z.id);
const PLACES = /** @type {const} */ (["salle", "halteres", "corps"]);
const LEVELS = /** @type {const} */ (["essentiel", "complet", "expert"]);
/** @param {string} id */
const template = id => /** @type {any} */ (TEMPLATES.find(t => t.id === id));

/** @returns {World} */
const blank = () => /** @type {any} */ ({ v: 1, ns: "test", createdAt: T0, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
/**
 * Nina, invitée par Léa, qui a rejoint : le même chemin que l'app. @param {{ t?: string, place?: string, level?: string, zone?: string }} [o]
 * @returns {{ w: World, id: string }}
 */
function invited({ t = "tpl-perte-poids-circuit", place = "corps", level = "complet", zone = "" } = {}) {
  const tpl = template(t);
  let w = createInvite(blank(), /** @type {any} */ ({ firstName: "Nina", lastName: "", goal: tpl.goal, level, format: "distance", formula: "mensuel", price: 50, sessions: 10, templateId: t, nutrition: "aucune", welcome: null, place }), "nina", T0);
  w = joinWorld(w, /** @type {any} */ ({ clientId: "nina", firstName: "Nina", answers: zone ? { ...NON, os_articulations: true } : NON, zones: zone ? [zone] : [], share: {} }), T0);
  return { w, id: "nina" };
}
/** Nora, seule. @param {{ t?: string, place?: string, level?: string, zone?: string }} [o] @returns {{ w: World, id: string }} */
function alone({ t = "tpl-perte-poids-circuit", place = "corps", level = "essentiel", zone = "" } = {}) {
  const w = buildSoloWorld(/** @type {any} */ ({ firstName: "Nora", goal: template(t).goal, level, days: 3, answers: zone ? { ...NON, os_articulations: true } : NON, zones: zone ? [zone] : [], templateId: t, timezone: TZ, equipment: equipmentOf(/** @type {any} */ (place)) }), T0);
  return { w: /** @type {World} */ (w), id: /** @type {any} */ (w).me.clientId };
}
/** @param {{ w: World, id: string }} x @param {number} [now] @param {any} [o] */
const plan = (x, now = T1, o = {}) => /** @type {TodayPlan} */ (E.todayFor(x.w, x.id, now, o));
/** @param {{ w: World, id: string }} x */
const sessions = x => /** @type {any} */ (E.programFor(x.w, x.id)).sessions;

/* ═════════════ ELV-01 : le balayage ═════════════ */

/** Allure (m/s), comptée ici à part du moteur : le balayage ne se vérifie pas avec la règle qu'il vérifie. @param {string|null|undefined} id */
function pace(id) {
  const e = getExercise(id);
  if (!e) return 3.3;
  return e.pattern === "porte" || e.region === "mobilite" ? 1 : e.id === "natation" ? 0.8 : e.id === "marche-rapide" ? 1.6 : e.id === "marche" ? 1.3 : e.id === "sprint" ? 6 : 3.3;
}
/** Effort d'une série, en secondes. @param {string|null|undefined} id @param {{ sec?:number, m?:number, reps?:number }} s */
const effort = (id, s) => s.sec || (s.m ? s.m / pace(id) : (s.reps || 10) * (id === "double-unders" ? 0.5 : 3.5));
/** Durée réelle de la séance construite, en minutes. @param {TodayPlan} p */
function realMinutes(p) {
  let sec = 0;
  for (const b of p.blocks) {
    const n = b.items.reduce((t, it) => t + it.sets.length, 0);
    if (b.type === "texte") sec += Number((/(\d{1,3})\s*min/.exec(b.text || "") || [0, 3])[1]) * 60;
    else if (b.type === "emom") sec += n * 60;
    else if (b.type === "amrap") sec += (b.minutes || 10) * 60;
    else if (b.type === "mobilite") sec += b.minutes ? b.minutes * 60 : b.items.reduce((t, it) => t + it.sets.reduce((u, s) => u + effort(it.exerciseId, s), 0) + 10, 0);
    else if (b.type === "series") for (const it of b.items) sec += 30 + it.sets.reduce((t, s) => t + effort(it.exerciseId, s) + 15 + (it.restSec ?? (effort(it.exerciseId, s) >= 300 ? 0 : 90)), 0);
    else sec += 60 + b.items.reduce((t, it) => t + it.sets.reduce((u, s) => u + effort(it.exerciseId, s) + 15, 0), 0) + Math.max(0, Math.max(...b.items.map(it => it.sets.length), 0) - 1) * (b.restSec ?? 60);
  }
  return sec / 60;
}
/**
 * Une séance tient-elle ce qu'elle annonce ? @param {TodayPlan} p @param {Map<string, any>} orig les lignes du modèle @param {number} top la plus
 * longue séance annoncée du programme @returns {string[]}
 */
function faults(p, orig, top) {
  /** @type {string[]} */
  const bad = [];
  const real = realMinutes(p), told = p.minutes || 0;
  if (told > top + 10 || real > top + 12) bad.push(`trop longue : ${told} min annoncées, ${Math.round(real)} vraies, programme de ${top} min`);
  if (p.mode !== "legere" && Math.abs(real - told) > (p.express ? 6 : Math.max(7, told * 0.2))) bad.push(`durée fausse : ${told} min annoncées, ${Math.round(real)} vraies`);
  if (!p.blocks.some(b => b.items.length || b.text) || (p.mode !== "legere" && !p.items.length)) bad.push("séance vide");
  for (const b of p.blocks) {
    // « Circuit · 4 tours » au-dessus de deux séries (P2) : le nombre de tours est celui qui se fera.
    if (b.rounds && ["circuit", "superset", "intervalles"].includes(b.type) && b.items.length && b.rounds !== Math.max(...b.items.map(it => it.sets.length))) bad.push(`${b.type} : ${b.rounds} tours annoncés, ${b.items[0].sets.length} à faire`);
    if (b.type === "emom" && b.items.length && b.minutes !== b.items.reduce((t, it) => t + it.sets.length, 0)) bad.push(`« Chaque minute » : ${b.minutes} min annoncées`);
    for (const it of b.items) {
      const e = it.sets[0] ? effort(it.exerciseId, it.sets[0]) : 0, ex = getExercise(it.exerciseId), o = orig.get(it.itemId);
      if (b.type === "emom" && e > 50) bad.push(`${it.name} : ${Math.round(e)} s d'effort par minute`);
      if (["circuit", "superset"].includes(b.type) && e > 240) bad.push(`${it.name} : ${Math.round(e)} s dans un tour`);
      if (it.sets.length > 1 && e >= 300 && (!o || o.exerciseId !== it.exerciseId)) bad.push(`${it.name} : ${it.sets.length} × ${Math.round(e)} s`);
      if (!o || !ex || o.exerciseId === it.exerciseId || !it.sets.length) continue;
      const was = effort(o.exerciseId, { sec: o.sec, m: o.m, reps: o.reps ? (o.reps[0] + o.reps[1]) / 2 : undefined });
      if (ex.region !== "mobilite" && e > Math.max(was * 1.35 + 6, 42)) bad.push(`${o.name} ${Math.round(was)} s → ${it.name} ${Math.round(e)} s`);
      if (e > 60 && !LASTS.has(ex.id) && ex.id !== "respiration") bad.push(`${o.name} → ${it.name} tenu ${Math.round(e)} s`);
      if (was >= 300 && e < 60 && it.sets.length < 2) bad.push(`${o.name} ${Math.round(was)} s → ${it.name} une seule fois ${Math.round(e)} s`);
    }
  }
  return bad;
}

/** Un cas : le même chemin que l'app, d'un bout à l'autre. @typedef {{ t:any, i:number, place:string, level:string, zone:string, how:string, hurts:string, score:number }} Case */
/** @returns {Case[]} */
function cases() {
  /** @type {Case[]} */
  const all = [];
  for (const t of TEMPLATES) for (let i = 0; i < /** @type {any} */ (t).sessions.length; i++) for (const place of PLACES) for (const level of LEVELS) {
    for (const zone of ["", ...CARE]) for (const how of ["invitation", "solo"]) all.push({ t, i, place, level, zone, how, hurts: "", score: 0 });
    for (const hurts of CARE) {
      for (const score of [5, 7]) all.push({ t, i, place, level, zone: "", how: "en séance", hurts, score });
      for (const score of [2, 5, 7]) all.push({ t, i, place, level, zone: "", how: "forme", hurts, score });
    }
  }
  return all;
}

test("ELV-01, balayage : programmes × matériel × zones × niveaux × douleurs, aucune séance infaisable ni plus longue qu'annoncé", () => {
  // `step`, premier : chaque cas une fois, dans un ordre mêlé. `least` cas toujours vus, même sur une machine chargée, puis
  // aussi loin que cinq secondes le permettent.
  const all = cases(), step = 15485863, least = 1500;
  /** @type {Map<string, { w: World, id: string }>} */
  const worlds = new Map();
  /** @type {Set<string>} */
  const bad = new Set(), seenT = new Set();
  let seen = 0, swaps = 0;
  const end = performance.now() + 5000;
  for (let k = 0; k < all.length && (k < least || performance.now() < end); k++) {
    const c = all[(k * step) % all.length], solo = c.how === "solo" || c.how === "forme";
    const key = [c.t.id, c.place, c.level, c.zone, solo].join("|");
    let x = worlds.get(key);
    if (!x) worlds.set(key, (x = (solo ? alone : invited)({ t: c.t.id, place: c.place, level: c.level, zone: c.zone })));
    const s = sessions(x)[c.i], where = [c.t.name, s.name, c.place, c.level, c.zone || c.hurts || "rien", c.how, c.score].join(" · ");
    let p;
    if (c.how === "en séance") {
      const run = E.startSession(x.w, { clientId: x.id, sessionId: s.id }, T1);
      if (run === x.w) { bad.add(`ne commence pas — ${where}`); continue; }
      p = plan({ w: E.reportPain(run, { clientId: x.id, zone: c.hurts, score: c.score }, T1 + 60000), id: x.id }, T1 + 61000);
    } else if (c.how === "forme") p = plan({ w: E.saveReadiness(x.w, { clientId: x.id, sleep: 3, energy: 3, pain: { zone: c.hurts, score: c.score } }, T0 + 60000), id: x.id }, T1, { sessionId: s.id });
    else p = plan(x, T1, { sessionId: s.id });
    seen++;
    seenT.add(c.t.id);
    swaps += p.items.filter(it => it.sub).length;
    const orig = new Map(c.t.sessions[c.i].blocks.flatMap((/** @type {any} */ b) => (b.items || []).map((/** @type {any} */ it) => [it.id, it])));
    for (const f of faults(p, orig, Math.max(...c.t.sessions.map(sessionMinutes)))) bad.add(`${f} — ${where}`);
  }
  assert.deepEqual([...bad].slice(0, 8), [], `${bad.size} défauts sur ${seen} séances`);
  assert.equal(seenT.size, TEMPLATES.length, "chaque programme de la bibliothèque");
  assert.ok(seen >= least, `${seen} séances vues sur ${all.length}`);
  assert.ok(swaps > seen, `${swaps} remplacements vus`); // le balayage remplace vraiment quelque chose
});

test("ELV-01 : les séances du constat, telles que Nina et Nora les lisent", () => {
  for (const x of [invited(), alone({ place: "halteres", level: "complet" }), invited({ zone: "bas_dos" })]) {
    const [a, , c] = sessions(x);
    const last = plan(x, T1, { sessionId: c.id });
    assert.equal(last.minutes, 55);
    assert.deepEqual(last.items.map(it => [it.name, it.sets.length, it.sets[0].sec]), [["Marche", 8, 30], ["Marche rapide", 6, 55], ["Marche rapide", 1, 1200]]);
    assert.deepEqual(last.items.map(it => it.target.why), ["Tiens 30 s par série.", "Tiens 55 s par série.", "Tiens 20 min d'affilée."]);
    const emom = plan(x, T1, { sessionId: a.id }).blocks.find(b => b.type === "emom");
    assert.equal(emom?.minutes, 10);
    assert.ok(emom?.items.every(it => it.sets.length === 5 && effort(it.exerciseId, it.sets[0]) <= 45), JSON.stringify(emom?.items.map(it => [it.name, it.sets[0]])));
    assert.deepEqual(E.programMinutes(x.w, x.id, /** @type {any} */ (E.programFor(x.w, x.id)), T1), sessions(x).map((/** @type {any} */ s) => plan(x, T1, { sessionId: s.id }).minutes));
  }
});

test("la dose d'un remplaçant : le temps d'effort de l'exercice prévu, dans son bloc", () => {
  const it = (/** @type {string} */ exerciseId, /** @type {any} */ o) => /** @type {any} */ ({ id: "i", exerciseId, name: exerciseId, ...o });
  const ex = (/** @type {string} */ id) => /** @type {any} */ (getExercise(id));
  assert.equal(doseFor(it("burpees", { reps: [8, 8] }), ex("marche-rapide"), "emom")?.sec, 30, "huit burpees : 30 s de marche");
  assert.equal(doseFor(it("rameur", { m: 200 }), ex("velo"), "intervalles")?.sec, 55);
  assert.equal(doseFor(it("rameur", { m: 200 }), ex("marche-rapide"), "intervalles")?.sec, 55);
  assert.equal(doseFor(it("rameur", { m: 2000 }), ex("marche-rapide"), "series")?.sec, 570, "un long effort le reste");
  assert.equal(doseFor(it("gainage-planche", { sec: 90 }), ex("jacks-sans-saut"), "emom")?.sec ?? 90, 90, "même mesure : la prescription du coach vaut telle quelle");
  assert.ok(/** @type {any} */ (doseFor(it("marche", { sec: 90 }), ex("gainage-planche"), "emom")).sec <= 45, "une minute, de quoi souffler comprise");
  // Dix minutes de vélo : ni dix minutes de planche, ni trente secondes en tout.
  const plank = /** @type {any} */ (doseFor(it("velo", { sec: 600 }), ex("gainage-planche")));
  assert.ok(plank.sec <= 60 && plank.sets > 1 && plank.split, JSON.stringify(plank));
  assert.deepEqual(doseFor(it("velo", { sec: 600 }), ex("respiration")), { sets: 1, sec: 120, split: true });
  assert.equal(doseFor(it("squat", { sets: 4, reps: [6, 8], kg: 60 }), ex("presse-cuisses")), null, "même famille : la prescription du coach vaut telle quelle");
  // Aucun couple de la bibliothèque ne dure plus que l'effort prévu, ni plus d'une minute s'il se tient.
  for (const e of EXERCISES) for (const a of alternativesFor(e.id)) for (const type of ["series", "circuit", "intervalles", "emom"]) {
    const row = it(e.id, e.unit === "reps" ? { reps: [8, 12] } : e.unit === "sec" ? { sec: 40 } : { m: 200 }), d = doseFor(row, a, type);
    if (!d || a.region === "mobilite") continue;
    const s = effort(a.id, { sec: d.sec, m: d.m, reps: d.reps ? (d.reps[0] + d.reps[1]) / 2 : undefined }), was = effort(e.id, { sec: row.sec, m: row.m, reps: 10 });
    assert.ok(s <= Math.max(was * 1.35 + 6, 42) && s <= (type === "emom" ? 50 : Infinity), `${e.name} ${Math.round(was)} s → ${a.name} ${Math.round(s)} s (${type})`);
  }
});

test("« Remplacer » pendant la séance : chaque choix montre la dose qu'il donnera", () => {
  const x = invited({ place: "salle" }), s = sessions(x)[2];
  const run = E.startSession(x.w, { clientId: "nina", sessionId: s.id }, T1), p = plan({ w: run, id: "nina" }, T1 + 1000);
  const me = /** @type {any} */ (E.clientOf(run, "nina"));
  let n = 0;
  for (const row of p.items) { const r = replaceChoices(row, me, p, "machine"); for (const c of [...r.coachAlts, ...r.others]) {
    n++;
    const q = plan({ w: E.substituteItem(run, { clientId: "nina", itemId: row.itemId, toExerciseId: c.id }, T1 + 2000), id: "nina" }, T1 + 3000);
    const now = q.items.find(it => it.itemId === row.itemId);
    assert.equal(now?.exerciseId, c.id);
    assert.ok(now && (now.sets.length === 1 || effort(c.id, now.sets[0]) < 300), `${row.name} → ${now?.name} : ${now?.sets.length} × ${now && effort(c.id, now.sets[0])} s`);
    assert.ok((q.minutes || 0) <= (p.minutes || 0) + 5, `${row.name} → ${now?.name} : ${q.minutes} min au lieu de ${p.minutes}`);
  } }
  assert.ok(n >= 6, `${n} choix`);
});

test("l'éditeur du coach : « Changer d'exercice » écrit une dose qui se tient", () => {
  const p = swapItem(/** @type {any} */ ({ id: "i", exerciseId: "burpees", name: "Burpees", reps: [8, 8], kg: 10 }), { exerciseId: "marche-rapide" }, "emom");
  assert.equal(p.sec, 30, "une demi-minute dans « chaque minute », pas les vingt minutes d'une marche");
  assert.ok(!("reps" in p) && !("kg" in p), "ni répétitions ni charge d'un autre exercice");
  // Dans une série ordinaire : les valeurs du nouveau (RC1-21), jamais les 4 × 6–8 à 60 kg du squat.
  const q = swapItem(/** @type {any} */ ({ id: "i", exerciseId: "squat", name: "Squat", sets: 4, reps: [6, 8], kg: 60 }), { exerciseId: "presse-cuisses" }, "series");
  assert.deepEqual([q.id, q.sets, q.reps, q.kg, q.restSec], ["i", 3, [8, 12], undefined, 90]);
});

test("une séance courte reste courte, un « max de tours » calmé tient dans le même temps", () => {
  assert.equal(shortItem(/** @type {any} */ ({ id: "i", exerciseId: "marche-rapide", name: "Marche", sec: 1200, restSec: 180 })).sec, 900);
  assert.equal(shortItem(/** @type {any} */ ({ id: "i", exerciseId: "squat", name: "Squat", reps: [5, 5], restSec: 180 })).restSec, 120);
  const row = /** @type {any} */ ({ id: "i", exerciseId: "squat-goblet", name: "Squat", reps: [10, 10] });
  assert.equal(shortItem(row), row);
  const amrap = /** @type {any} */ ({ id: "b", type: "amrap", minutes: 12, items: [row, { ...row, id: "j" }, { ...row, id: "k" }] }), calm = calmBlock(amrap);
  assert.equal(calm.type, "circuit");
  assert.ok(/** @type {number} */ (calm.rounds) >= 2 && calm.minutes === undefined && calm.restSec === 60);
  assert.equal(calmBlock(/** @type {any} */ (calm)), calm);
});

test("séance prudente : des tours à son rythme, jamais « le plus de tours possible » ; un bloc déjà commencé garde sa forme", () => {
  const x = invited({ place: "salle" }), s = sessions(x).find((/** @type {any} */ y) => y.blocks.some((/** @type {any} */ b) => b.type === "amrap"));
  const race = (/** @type {TodayPlan} */ p) => p.blocks.find(b => b.type === "amrap");
  const free = plan(x, T1, { sessionId: s.id }), block = race(free);
  assert.ok(block && free.mode === "normale", "sans douleur : le « max de tours » du programme");
  const hurt = E.reportPain(x.w, { clientId: "nina", zone: "genou", score: 5 }, T1), p = plan({ w: hurt, id: "nina" }, T1 + 1000, { sessionId: s.id });
  assert.equal(p.mode, "prudente");
  const calm = p.blocks.find(b => b.id === block.id);
  assert.ok(!race(p) && calm && calm.type === "circuit" && /** @type {number} */ (calm.rounds) >= 1 && calm.minutes === undefined, JSON.stringify(calm && { type: calm.type, rounds: calm.rounds }));
  assert.ok(Math.abs((p.minutes || 0) - realMinutes(p)) <= 7, `${p.minutes} min annoncées, ${Math.round(realMinutes(p))} vraies`);
  // Un tour déjà noté quand la douleur arrive : le bloc garde sa forme, ses tours s'y lisent.
  const T2 = T1 + 60000, run = E.startSession(x.w, { clientId: "nina", sessionId: s.id, id: "l1" }, T1), live = plan({ w: run, id: "nina" }, T2), b = race(live);
  assert.ok(b);
  let w = run;
  for (const it of b.items) w = E.logSet(w, { clientId: "nina", logId: "l1", itemId: it.itemId, exerciseId: it.exerciseId, set: 1, reps: 8 }, T2);
  w = E.reportPain(w, { clientId: "nina", zone: "genou", score: 5 }, T2 + 1000);
  assert.ok(race(plan({ w, id: "nina" }, T2 + 2000)), "le bloc commencé reste « le plus de tours possible »");
});

test("« Chaque minute » : une tenue qui progresse laisse toujours de quoi souffler", () => {
  const item = /** @type {any} */ ({ id: "i", exerciseId: "gainage-planche", name: "Gainage planche", sec: 30 });
  const hist = (/** @type {number} */ sec) => /** @type {any} */ ([{ date: "2026-12-14", logId: "l", mode: "normale", by: "eleve", sets: [1, 2, 3, 4, 5].map(set => ({ itemId: "i", set, at: 0, sec, feel: "facile" })) }]);
  assert.equal(E.nextTarget(hist(40), item, null, { block: "emom" }).sec, 45);
  assert.equal(E.nextTarget(hist(45), item, null, { block: "emom" }).sec, 45);
  assert.equal(E.nextTarget(hist(60), item, null, { block: "emom" }).sec, 45, "tenu une minute ailleurs : 45 s ici");
  assert.equal(E.nextTarget(hist(45), item, null, { block: "circuit" }).sec, 50);
  assert.equal(E.nextTarget(hist(50), { ...item, sec: 50 }, null, { block: "emom" }).sec, 50, "la durée écrite par le coach reste");
});

test("un programme déjà enregistré avec 6 × 20 min de marche retrouve la bonne dose, et lui seul", () => {
  const x = alone({ place: "corps" }), prog = /** @type {any} */ (E.programFor(x.w, x.id)), tpl = template("tpl-perte-poids-circuit");
  const by = new Map(tpl.sessions.flatMap((/** @type {any} */ s) => s.blocks.flatMap((/** @type {any} */ b) => b.items)).map((/** @type {any} */ it) => [it.id, it]));
  /** Comme avant : la durée par défaut de la marche à la place du rameur. @param {any} p */
  const old = p => ({ ...p, sessions: p.sessions.map((/** @type {any} */ s) => ({ ...s, blocks: s.blocks.map((/** @type {any} */ b) => ({ ...b, items: b.items.map((/** @type {any} */ it) => (b.type === "intervalles" && /** @type {any} */ (by.get(it.id)).m ? { ...it, sec: 1200 } : it)) })) })) });
  const w = { ...x.w, programs: x.w.programs.map(p => (p.id === prog.id ? old(p) : p)) }, find = (/** @type {string} */ id) => template(id) || null;
  assert.ok(plan({ w, id: x.id }, T1, { sessionId: prog.sessions[2].id }).minutes !== 55, "le monde d'avant montre bien le défaut");
  const fixed = repairDoses(w, find);
  assert.notEqual(fixed, w);
  assert.equal(plan({ w: fixed, id: x.id }, T1, { sessionId: prog.sessions[2].id }).minutes, 55);
  assert.deepEqual(sessions({ w: fixed, id: x.id }), prog.sessions);
  assert.equal(repairDoses(fixed, find), fixed, "une seule fois");
  assert.equal(E.syncWorld({ ...x.w }, T1).programs.find(p => p.id === prog.id), prog, "un programme sain ne bouge pas");
});

test("la durée affichée est celle de la séance construite, partout la même", () => {
  const x = invited({ zone: "bas_dos" });
  for (const s of sessions(x)) {
    const p = plan(x, T1, { sessionId: s.id });
    assert.equal(E.usualMinutes(x.w, x.id, s.id, T1), p.minutes, s.name);
    assert.ok(Math.abs((p.minutes || 0) - realMinutes(p)) <= 7, `${s.name} : ${p.minutes} min, ${Math.round(realMinutes(p))} vraies`);
  }
  // Une forme basse ou une douleur du jour ne changent pas ce que le programme annonce d'ordinaire.
  const tired = { w: E.saveReadiness(x.w, { clientId: x.id, sleep: 1, energy: 1, pain: { zone: "genou", score: 7 } }, T0 + 60000), id: x.id };
  assert.equal(E.usualMinutes(tired.w, x.id, sessions(x)[0].id, T1), E.usualMinutes(x.w, x.id, sessions(x)[0].id, T1));
  assert.equal(E.usualMinutes(x.w, x.id, "inconnue", T1), 0);
});

/* ═════════════ ELV-08 a : les zones ═════════════ */

test("ELV-08 : un saut, une course, une charge au-dessus de la tête ou au bout des bras comptent pour ce qu'ils sollicitent", () => {
  const zones = (/** @type {string} */ id) => /** @type {any} */ (getExercise(id)).zones;
  for (const e of EXERCISES) {
    if (impactOf(e.id) > 0) for (const z of ["genou", "cheville", "pied", "bas_dos"]) assert.ok(e.zones.includes(/** @type {any} */ (z)), `${e.name} : ${z}`);
    if (e.pattern === "poussee_verticale" && e.load === "charge") for (const z of ["epaule", "bas_dos"]) assert.ok(e.zones.includes(/** @type {any} */ (z)), `${e.name} : ${z}`);
    assert.equal(new Set(e.zones).size, e.zones.length, `${e.name} : une zone deux fois`);
  }
  for (const id of ["high-knees", "squat-saute", "box-jump", "jumping-jacks", "burpees", "thruster", "wall-ball", "kettlebell-swing", "corde-a-sauter", "course", "mountain-climbers"]) assert.ok(zones(id).includes("bas_dos"), id);
  for (const id of ["developpe-militaire", "developpe-epaules-halteres", "developpe-arnold", "thruster", "arrache"]) for (const z of ["epaule", "nuque", "bas_dos"]) assert.ok(zones(id).includes(z), `${id} : ${z}`);
  for (const id of ["tractions", "releve-jambes-suspendu", "toes-to-bar"]) for (const z of ["epaule", "poignet"]) assert.ok(zones(id).includes(z), `${id} : ${z}`);
  // Ce qui ménage reste ménagé : l'app garde de quoi remplacer.
  for (const id of ["marche", "velo", "squat-goblet", "squat-pdc", "rotation-thoracique", "gainage-planche-genoux"]) assert.ok(!zones(id).includes("bas_dos"), id);
});

test("ELV-08 : bas du dos à ménager, ou à 6/10 ce matin : plus de montées de genoux, de sauts ni de thruster", () => {
  const banned = ["high-knees", "jumping-jacks", "thruster", "burpees", "superman", "mountain-climbers"];
  const x = invited({ zone: "bas_dos" }), y = invited({ place: "halteres" });
  const sore = { w: E.saveReadiness(y.w, { clientId: "nina", sleep: 3, energy: 3, pain: { zone: "bas_dos", score: 6 } }, T0 + 60000), id: "nina" };
  for (const w of [x, sore]) for (const s of sessions(w)) {
    const p = plan(w, T1, { sessionId: s.id });
    for (const it of p.items) assert.ok(!banned.includes(String(it.exerciseId)) && !it.zones.includes("bas_dos"), `${s.name} : ${it.name}`);
    assert.ok(p.items.length >= 3, `${s.name} : il reste une séance`);
  }
});

test("après remplacement, il reste toujours une séance : chaque programme, chaque zone à ménager, avec ou sans matériel", () => {
  for (const t of TEMPLATES) for (const place of PLACES) for (const zone of CARE) {
    const x = invited({ t: t.id, place, zone });
    for (const s of sessions(x)) {
      const p = plan(x, T1, { sessionId: s.id }), main = p.items.filter(it => it.blockType !== "mobilite"), was = s.blocks.filter((/** @type {any} */ b) => b.type !== "mobilite").flatMap((/** @type {any} */ b) => b.items || []).length;
      assert.ok(p.items.length > 0 && (p.minutes || 0) >= 10, `${t.name} · ${s.name} · ${place} · ${zone} : ${p.minutes} min`);
      assert.ok(!was || main.length >= Math.min(2, was), `${t.name} · ${s.name} · ${place} · ${zone} : ${main.length} exercices`);
    }
  }
});
