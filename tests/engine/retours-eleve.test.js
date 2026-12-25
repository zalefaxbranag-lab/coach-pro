// @ts-check
// Retours de la revue élève : prescription d'un exercice de remplacement (S-P2-9), durées rondes (S-P2-7), textes de
// la forme du jour (S-P2-4, S-P2-11).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { replacementItem } from "../../src/engine/session.js";
import { getExercise } from "../../src/domain/exercises.js";
import { getTemplate } from "../../src/domain/templates.js";
import { demoCoach, simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Item} Item */
/** @typedef {import("../../src/lib/types.js").Block} Block */

const TZ = "Europe/Paris";
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);

/** Alex, invité puis arrivé le lundi 7 décembre, sur un modèle de programme. @param {string} templateId */
function world(templateId) {
  const t = T("2026-12-07", 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Alex", level: "complet", timezone: TZ, id: "alex", templateId }, t);
  return E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
}
/** Exercice du programme d'Alex (première occurrence). @param {World} w @param {string} exerciseId */
function itemOf(w, exerciseId) {
  const p = E.programFor(w, "alex");
  assert.ok(p);
  for (const s of p.sessions) for (const b of s.blocks) for (const it of b.items || []) if (it.exerciseId === exerciseId) return { session: s, block: b, item: it };
  throw new Error(`${exerciseId} absent`);
}
/** @param {Partial<Block>} b @returns {Block} */
const blk = b => /** @type {Block} */ ({ id: "b", type: "series", items: [], ...b });

/* ---------------- S-P2-9 : la prescription du nouvel exercice ---------------- */

test("remplacement : même unité et même famille → la prescription du coach (sans charge ni consigne écrite)", () => {
  const it = /** @type {Item} */ ({ id: "i", exerciseId: "squat-goblet", name: "Squat goblet", sets: 3, reps: [10, 12], kg: 20, pct: 70, tempo: "3-0-1-0", restSec: 90, note: "Talons au sol.", rir: 2 });
  const r = replacementItem(it, exercise("hip-thrust"), blk({}));
  assert.deepEqual({ ...r }, { id: "i", exerciseId: "hip-thrust", name: "Hip thrust", sets: 3, reps: [10, 12], tempo: "3-0-1-0", restSec: 90, rir: 2 });
});

test("remplacement : autre unité ou autre famille → la prescription par défaut du nouvel exercice", () => {
  // L'étirement des mollets se tient : une durée, plus les « 8 répétitions · Par côté » de la mobilité des chevilles.
  const ankle = /** @type {Item} */ ({ id: "a", exerciseId: "mobilite-chevilles", name: "Mobilité des chevilles", sets: 1, reps: [8, 8], note: "Par côté." });
  assert.deepEqual({ ...replacementItem(ankle, exercise("etirement-mollets"), blk({ type: "mobilite", minutes: 5 })) }, { id: "a", exerciseId: "etirement-mollets", name: "Étirement des mollets", sets: 1, sec: 30 });
  // Un développé couché remplacé par une mobilité : 2 séries de 8 à 10, 30 s de repos, sans RIR.
  const bench = /** @type {Item} */ ({ id: "b", exerciseId: "developpe-couche", name: "Développé couché", sets: 4, reps: [6, 8], kg: 60, restSec: 150, rir: 2 });
  assert.deepEqual({ ...replacementItem(bench, exercise("chat-vache"), blk({})) }, { id: "b", exerciseId: "chat-vache", name: "Dos rond puis creux (chat-vache)", sets: 2, reps: [8, 10], restSec: 30 });
  // Gainage tenu ↔ gainage dynamique : les séries et le repos du coach, l'unité du nouvel exercice.
  const plank = /** @type {Item} */ ({ id: "p", exerciseId: "gainage-planche", name: "Gainage planche", sets: 2, sec: 40, restSec: 45 });
  assert.deepEqual({ ...replacementItem(plank, exercise("dead-bug"), blk({})) }, { id: "p", exerciseId: "dead-bug", name: "Insecte mort (dead bug)", sets: 2, reps: [8, 12], restSec: 45 });
  const bug = /** @type {Item} */ ({ id: "d", exerciseId: "dead-bug", name: "Insecte mort (dead bug)", sets: 3, reps: [8, 10], restSec: 45, note: "Par côté." });
  assert.deepEqual({ ...replacementItem(bug, exercise("gainage-planche-genoux"), blk({})) }, { id: "d", exerciseId: "gainage-planche-genoux", name: "Gainage planche sur les genoux", sets: 3, sec: 30, restSec: 45 });
  // Dans un circuit, les tours et le repos restent ceux du bloc.
  const jump = /** @type {Item} */ ({ id: "j", exerciseId: "sauts-lateraux", name: "Sauts latéraux", reps: [10, 10] });
  assert.deepEqual({ ...replacementItem(jump, exercise("cercles-epaules"), blk({ type: "circuit", rounds: 3, restSec: 60 })) }, { id: "j", exerciseId: "cercles-epaules", name: "Cercles d'épaules", sets: 2, reps: [8, 10], restSec: 60 });
});

test("remplacement d'un cardio par un autre : le même temps d'effort, en valeurs rondes", () => {
  const row = /** @type {Item} */ ({ id: "r", exerciseId: "rameur", name: "Rameur", m: 200 });
  const bike = replacementItem(row, exercise("velo"), blk({ type: "intervalles", rounds: 6, restSec: 90 }));
  assert.equal(bike.sec, 55, "200 m de rameur ≈ 55 s de vélo");
  assert.equal(bike.restSec, 90);
  assert.equal(bike.m, undefined);
  const sprint = /** @type {Item} */ ({ id: "v", exerciseId: "velo", name: "Vélo", sec: 30 });
  assert.equal(replacementItem(sprint, exercise("rameur"), blk({ type: "intervalles", rounds: 8 })).m, 100);
  const calm = /** @type {Item} */ ({ id: "c", exerciseId: "velo", name: "Vélo", sec: 600 });
  assert.equal(replacementItem(calm, exercise("rameur"), blk({})).m, 2100);
  const swim = /** @type {Item} */ ({ id: "n", exerciseId: "natation", name: "Natation", m: 1000 });
  assert.equal(replacementItem(swim, exercise("velo"), blk({})).sec, 1260, "1 000 m de nage ≈ 21 min de vélo");
});

test("séance du jour : l'exercice de remplacement porte sa propre prescription (douleur et choix de l'élève)", () => {
  // Douleur au genou (6/10) : la mobilité des chevilles devient un étirement des mollets de 30 s, sans « Par côté ».
  let w = world("tpl-fullbody-debutant");
  w = E.saveReadiness(w, { clientId: "alex", sleep: 2, energy: 2, pain: { zone: "genou", score: 6 } }, T("2026-12-07", 9, 30));
  const { session } = itemOf(w, "mobilite-chevilles");
  const plan = E.todayFor(w, "alex", T("2026-12-07", 10), { sessionId: session.id });
  assert.ok(plan);
  const calf = plan.items.find(i => i.exerciseId === "etirement-mollets");
  assert.ok(calf && calf.sub, "remplacé");
  assert.equal(calf.unit, "sec");
  assert.deepEqual(calf.sets, [{ set: 1, sec: 30 }]);
  assert.equal(calf.note, undefined);
  assert.equal(calf.target.sec, 30);
  // Choix de l'élève en séance : le développé couché remplacé par le chat-vache → 2 × 8, 30 s de repos, sans charge.
  let h = world("tpl-haut-bas");
  const bench = itemOf(h, "developpe-couche");
  const t0 = T("2026-12-07", 18);
  h = E.startSession(h, { clientId: "alex", sessionId: bench.session.id }, t0);
  h = E.substituteItem(h, { clientId: "alex", itemId: bench.item.id, toExerciseId: "chat-vache" }, t0 + 60000);
  const p2 = E.todayFor(h, "alex", t0 + 120000);
  assert.ok(p2);
  const cat = p2.items.find(i => i.itemId === bench.item.id);
  assert.ok(cat && cat.exerciseId === "chat-vache");
  assert.deepEqual(cat.sets, [{ set: 1, reps: 8 }, { set: 2, reps: 8 }]);
  assert.equal(cat.restSec, 30);
  assert.equal(cat.target.why, "En douceur, dans une amplitude confortable.");
  // Rameur 6 × 200 m remplacé par le vélo : 6 × 55 s.
  let c = world("tpl-perte-poids-circuit");
  const row = itemOf(c, "rameur");
  c = E.startSession(c, { clientId: "alex", sessionId: row.session.id }, t0);
  c = E.substituteItem(c, { clientId: "alex", itemId: row.item.id, toExerciseId: "velo" }, t0 + 60000);
  const p3 = E.todayFor(c, "alex", t0 + 120000);
  const bike = p3 && p3.items.find(i => i.itemId === row.item.id);
  assert.ok(bike && bike.unit === "sec");
  assert.equal(bike.sets.length, 6);
  assert.ok(bike.sets.every(s => s.sec === 55 && s.m === undefined), JSON.stringify(bike.sets));
  assert.equal(bike.target.why, "Tiens 55 s par série.");
});

/* ---------------- S-P2-7 : des durées rondes ---------------- */

test("durées rondes : pas de 5 s sous la minute, de 15 s jusqu'à 10 min, d'une minute au-delà", () => {
  assert.deepEqual([47, 58, 61, 68, 571, 1300].map(s => E.roundSec(s)), [45, 60, 60, 75, 570, 1320]);
  assert.deepEqual([46, 56, 59, 60, 590, 600].map(s => E.roundSec(s, "next")), [50, 60, 60, 75, 600, 660]);
  assert.deepEqual([68, 44, 3].map(s => E.roundSec(s, "down")), [60, 40, 5]);
});

test("gainage : « vise 50 s » après 46 s, « vise 1 min » après 56 s, jamais « 1 min 01 »", () => {
  /** @param {number[]} secs @param {string} [feel] */
  const hist = (secs, feel = "correct") => [{ date: "2026-12-01", logId: "l1", mode: "normale", by: "eleve", sets: secs.map((sec, i) => ({ itemId: "i", set: i + 1, at: 0, sec, feel })) }];
  /** @param {number} goal */
  const plank = goal => /** @type {Item} */ ({ id: "i", name: "Gainage planche", exerciseId: "gainage-planche", sets: 3, sec: goal });
  const t1 = E.nextTarget(/** @type {any} */ (hist([46, 48, 50])), plank(30), null);
  assert.equal(t1.why, "Tenu 46 s à chaque série la dernière fois : vise 50 s.");
  assert.equal(t1.sec, 50);
  const t2 = E.nextTarget(/** @type {any} */ (hist([56, 57, 60])), plank(45), null);
  assert.equal(t2.why, "Tenu 56 s à chaque série la dernière fois : vise 1 min.");
  assert.equal(t2.sec, 60);
  const t3 = E.nextTarget(/** @type {any} */ (hist([60, 62, 61])), plank(45), null);
  assert.equal(t3.why, "Tenu 1 min à chaque série la dernière fois : vise 1 min 15.");
  // Une série dure : on garde, en valeur ronde (58 s → 1 min, 1 min 01 → 1 min).
  const t4 = E.nextTarget(/** @type {any} */ (hist([58, 59, 61], "dur")), plank(45), null);
  assert.equal(t4.why, "Vise 1 min par série.");
  assert.equal(t4.sec, 60);
  const t5 = E.nextTarget(/** @type {any} */ (hist([61, 64, 63], "dur")), plank(45), null);
  assert.equal(t5.sec, 60);
  // Sous la durée prévue : celle du coach, telle quelle (même si elle n'est pas ronde).
  const t6 = E.nextTarget(/** @type {any} */ (hist([25, 30, 28])), plank(42), null);
  assert.equal(t6.why, "Vise 42 s par série.");
  assert.equal(E.nextTarget([], plank(42), null).why, "Tiens 42 s par série.");
});

test("une seule répétition se dit au singulier (séries lourdes d'un élève confirmé)", () => {
  const it = (/** @type {number[]} */ reps) => /** @type {any} */ ({ id: "x", name: "Tractions", exerciseId: "tractions", sets: 5, reps });
  assert.equal(E.nextTarget([], it([1, 3]), null).why, "Vise 1 répétition propre.");
  assert.equal(E.nextTarget([], it([5, 8]), null).why, "Vise 5 répétitions propres.");
});

test("démo : chaque durée visée par la séance du jour est ronde (5 s près sous la minute, sinon 15 s)", () => {
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  let seen = 0;
  for (const c of w.clients) {
    const p = E.programFor(w, c.id);
    for (const s of p ? p.sessions : []) {
      const plan = E.todayFor(w, c.id, now, { sessionId: s.id });
      for (const it of plan ? plan.items : []) {
        if (it.target.kind !== "reps" && it.target.kind !== "maintien") continue;
        if (it.unit !== "sec" || typeof it.target.sec !== "number") continue;
        seen++;
        const sec = it.target.sec;
        assert.ok(sec < 60 ? sec % 5 === 0 : sec % 15 === 0, `${c.id} · ${it.name} : ${it.target.why}`);
      }
    }
  }
  assert.ok(seen > 0, "au moins une durée visée dans la démo");
});

test("aucun nom de séance avec un sigle (« Circuit et gainage », plus « AMRAP et gainage »), dans la démo comme dans la bibliothèque", () => {
  const tpl = getTemplate("tpl-perte-poids-circuit");
  assert.ok(tpl);
  const names = tpl.sessions.map(s => s.name);
  const now = Date.parse("2026-12-20T09:30:00Z");
  const w = simulate({ now });
  for (const p of w.programs) for (const s of p.sessions) assert.doesNotMatch(s.name, /AMRAP|EMOM/, `${p.id} · ${s.name}`);
  for (const [id, days] of Object.entries(w.days)) for (const d of Object.values(days)) for (const l of d.sessions || []) assert.doesNotMatch(l.name || "", /AMRAP|EMOM/, `${id} · ${l.name}`);
  for (const m of w.messages) assert.doesNotMatch(m.text || "", /AMRAP|EMOM/, m.text);
  const ines = E.programFor(w, "ines");
  assert.ok(ines && ines.sessions.some(s => s.name === "Circuit et gainage"));
  // La bibliothèque non plus : un élève Essentiel ou Complet ne lit jamais « AMRAP » dans un titre, démo ou pas.
  for (const t of E.templatesOf(w)) for (const s of t.sessions) assert.doesNotMatch(s.name, /AMRAP|EMOM/, `${t.id} · ${s.name}`);
  // La démo ne modifie pas le modèle de la bibliothèque.
  assert.deepEqual(tpl.sessions.map(s => s.name), names);
  assert.deepEqual(/** @type {any} */ (E.templatesOf(w).find(t => t.id === "tpl-perte-poids-circuit")).sessions.map((/** @type {any} */ s) => s.name), names);
});

/* ---------------- S-P2-4, S-P2-11 : la forme du jour ---------------- */

test("forme du jour : « Remplis ta forme du jour (20 s) » ; séance légère : « Tu peux faire la séance normale quand même »", () => {
  assert.equal(E.readinessMode(null, null).why, "Séance normale. Remplis ta forme du jour (20 s) pour l'adapter à ta journée.");
  const light = E.readinessMode(/** @type {any} */ ({ sleep: 1, energy: 1 }), null);
  assert.equal(light.mode, "legere");
  assert.match(light.why, /Tu peux faire la séance normale quand même\.$/);
  for (const r of [null, { sleep: 1, energy: 1 }, { sleep: 3, energy: 3 }, { sleep: 1, energy: 2 }]) {
    assert.doesNotMatch(E.readinessMode(/** @type {any} */ (r), null).why, /passer outre|bilan/);
  }
});

/** Exercice de la bibliothèque. @param {string} id */
function exercise(id) {
  const ex = getExercise(id);
  assert.ok(ex, id);
  return ex;
}
