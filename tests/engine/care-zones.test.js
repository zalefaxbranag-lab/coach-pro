// @ts-check
// Zones à ménager du profil santé (P0-3, ED-07) : « Tes séances évitent de forcer dessus » doit être vrai. Et une
// douleur signalée en plein exercice (EQ-03) : les séries faites sur l'ancien exercice ne comptent pas pour le nouveau.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { HEALTH_RULE, careZonesOf, zoneSafeAlternative, equipmentAlternative, alternativeFor } from "../../src/engine/session.js";
import { getExercise, isFeasible, isEasy, isDemanding } from "../../src/domain/exercises.js";
import { buildSteps, planRowSub, itemSets } from "../../src/views/student/session-plan.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const MIN = 60000;
/** @param {string} day @param {number} h @param {number} [m] */
const T = (day, h, m = 0) => tsAt(day, h, m, TZ);
const DAY = "2026-12-07"; // un lundi
const KNEE = ex => !!getExercise(ex) && /** @type {any} */ (getExercise(ex)).zones.includes("genou");

/** Nadia, programme « corps entier débutant » le lundi, le mercredi et le vendredi. @param {string[]} [zones] */
function world(zones = []) {
  const t = T(DAY, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "nadia");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  for (const z of zones) w = E.addZone(w, { clientId: "nadia", zone: z }, t);
  return w;
}

test("P0-3 genou à ménager : aucun exercice de la séance ne sollicite le genou, et chaque remplacement le dit", () => {
  const base = E.todayFor(world(), "nadia", T(DAY, 18));
  assert.ok(base);
  const knee = base.items.filter(i => i.exerciseId && KNEE(i.exerciseId)).map(i => i.exerciseId);
  assert.ok(knee.includes("squat-goblet") && knee.includes("squat-pdc") && knee.includes("mobilite-hanches"), `séance de départ : ${knee}`);
  const w = world(["genou"]);
  assert.deepEqual(careZonesOf(E.clientOf(w, "nadia")), ["genou"]);
  const plan = E.todayFor(w, "nadia", T(DAY, 18));
  assert.ok(plan);
  assert.deepEqual(plan.items.filter(i => i.exerciseId && KNEE(i.exerciseId)).map(i => i.name), [], "plus rien sur le genou");
  assert.equal(plan.items.length + plan.removed.length, base.items.length, "chaque exercice est remplacé ou retiré, jamais oublié");
  const subs = new Map(plan.substitutions.map(s => [s.from, s]));
  for (const from of knee) {
    const s = subs.get(from);
    const r = plan.removed.find(x => base.items.find(i => i.itemId === x.itemId)?.exerciseId === from);
    assert.ok(s || r, from);
    if (s) {
      assert.match(s.why, /^Remplacé par l'app pour ménager ton genou : .+ → .+\.$/); // RC1-08 : jamais au nom de Léa, qui n'a rien choisi
      assert.equal(s.rule, HEALTH_RULE);
      assert.equal(new Set(plan.items.map(i => i.exerciseId)).size, plan.items.length, "jamais deux fois le même exercice");
    }
  }
  // Squat goblet → une variante qui épargne le genou, prévue par la bibliothèque (pont fessier, hip thrust…).
  assert.ok(["pont-fessier", "hip-thrust", "pont-fessier-une-jambe"].includes(/** @type {string} */ (subs.get("squat-goblet")?.to)), String(subs.get("squat-goblet")?.to));
});

test("P0-3 genou à ménager et « Rien de spécial » : jamais « Assis-debout sur chaise », tout se fait sans matériel", () => {
  const kit = ["tapis", "chaise", "box", "baton"];
  const w = E.updateClient(world(["genou"]), { clientId: "nadia", equipment: kit }, T(DAY, 10));
  const plan = E.todayFor(w, "nadia", T(DAY, 18));
  assert.ok(plan);
  const ids = plan.items.map(i => i.exerciseId).filter(Boolean);
  assert.ok(!ids.includes("assis-debout"), ids.join(", "));
  assert.deepEqual(ids.filter(id => KNEE(id)), []);
  assert.deepEqual(ids.filter(id => !isFeasible(id, kit)), [], "faisable avec ce qu'elle a");
  // La branche matériel elle-même n'en choisit jamais un qui sollicite la zone.
  const eq = equipmentAlternative(/** @type {any} */ ({ id: "x", name: "Presse à cuisses", exerciseId: "presse-cuisses" }), kit, new Set(), ["genou"]);
  assert.ok(!eq || !KNEE(eq.ex.id), String(eq && eq.ex.id));
});

test("P0-3 au départ de la séance : remplacements gardés dans le journal, décisions au coach avec la règle santé", () => {
  const w = world(["genou"]);
  const plan = E.todayFor(w, "nadia", T(DAY, 18));
  assert.ok(plan);
  const live = E.startSession(w, { clientId: "nadia" }, T(DAY, 18));
  const log = /** @type {any} */ (E.daysOf(live, "nadia")[DAY]).sessions[0];
  assert.deepEqual(log.subs.map(s => s.itemId).sort(), [...plan.substitutions, ...plan.removed].map(s => s.itemId).sort());
  const decs = live.decisions.filter(d => d.clientId === "nadia" && (d.kind === "exercice_remplace" || d.kind === "exercice_retire"));
  assert.equal(decs.length, plan.substitutions.length + plan.removed.length);
  assert.ok(decs.every(d => d.rule === HEALTH_RULE), "le coach voit pourquoi : la zone à ménager");
  // Zone retirée en pleine séance : la séance commencée garde ses variantes ; la suivante revient au programme.
  const off = E.removeZone(live, { clientId: "nadia", zone: "genou" }, T(DAY, 18, 5));
  const during = E.todayFor(off, "nadia", T(DAY, 18, 6));
  assert.deepEqual(during?.items.map(i => i.exerciseId), plan.items.map(i => i.exerciseId));
  const next = E.todayFor(world(), "nadia", T("2026-12-09", 18));
  assert.ok(next && next.items.some(i => i.exerciseId && KNEE(i.exerciseId)), "sans zone : le programme du coach tel quel");
});

test("P0-3 les alternatives du coach passent d'abord, si elles épargnent la zone", () => {
  const item = /** @type {any} */ ({ id: "i", name: "Squat goblet", exerciseId: "squat-goblet", alternatives: ["presse-cuisses", "hip-thrust"] });
  const a = zoneSafeAlternative(item, ["genou"], null, new Set());
  assert.deepEqual([a?.ex.id, a?.byCoach], ["hip-thrust", true], "la presse sollicite le genou : on passe à la suivante du coach");
  const noBench = zoneSafeAlternative(item, ["genou"], ["tapis"], new Set());
  assert.ok(noBench && !KNEE(noBench.ex.id) && isFeasible(noBench.ex.id, ["tapis"]), String(noBench && noBench.ex.id));
  // Jamais un exercice exigeant (sauts…) pour épargner une zone.
  const pogo = zoneSafeAlternative(/** @type {any} */ ({ id: "j", name: "Squat", exerciseId: "squat-pdc" }), ["genou", "hanche"], ["tapis"], new Set());
  assert.ok(!pogo || getExercise(pogo.ex.id)?.pattern !== "pliometrie", String(pogo && pogo.ex.id));
});

test("P0-3 douleur en pleine séance : le remplaçant n'est jamais sur une zone à ménager", () => {
  let w = world(["hanche"]);
  w = E.startSession(w, { clientId: "nadia" }, T(DAY, 18));
  w = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 5 }, T(DAY, 18, 2));
  const plan = E.todayFor(w, "nadia", T(DAY, 18, 3));
  assert.ok(plan);
  const bad = plan.items.filter(i => i.sub && i.exerciseId && /** @type {any} */ (getExercise(i.exerciseId)).zones.some(z => z === "genou" || z === "hanche"));
  assert.deepEqual(bad.map(i => i.name), []);
});

test("EQ-03 douleur après une série de squat : la série faite n'est pas comptée pour le remplaçant", () => {
  let w = world();
  const t0 = T(DAY, 18);
  w = E.startSession(w, { clientId: "nadia" }, t0);
  const p0 = E.todayFor(w, "nadia", t0 + MIN);
  assert.ok(p0);
  const sq = p0.items.find(i => i.exerciseId === "squat-goblet");
  assert.ok(sq && sq.sets.length >= 2);
  w = E.logSet(w, { clientId: "nadia", itemId: sq.itemId, reps: 10, kg: 8, feel: "correct" }, t0 + 5 * MIN);
  w = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 5, at: sq.itemId }, t0 + 6 * MIN);
  const plan = E.todayFor(w, "nadia", t0 + 7 * MIN);
  assert.ok(plan);
  const it = plan.items.find(i => i.itemId === sq.itemId);
  assert.ok(it && it.sub && it.exerciseId !== "squat-goblet", "le reste de la ligne passe sur un exercice qui épargne le genou");
  assert.equal(it.done, 1, "la ligne garde sa série faite");
  assert.equal(it.before, 1, "une série faite sur l'ancien exercice");
  const step = buildSteps(plan).find(s => s.items.some(x => x.itemId === it.itemId));
  assert.ok(step);
  const sub = planRowSub(step, "en_cours");
  assert.match(sub, new RegExp(`^0 série sur ${it.sets.length - 1} · après 1 série de Squat goblet$`), sub);
  assert.doesNotMatch(sub, /^1 série/, "jamais « 1 série sur 2 » pour un exercice pas encore fait");
  const log = /** @type {any} */ (E.daysOf(w, "nadia")[DAY]).sessions[0];
  const sets = itemSets(log, it);
  assert.deepEqual([sets.cur.length, sets.before.length, sets.planned], [0, 1, it.sets.length - 1]);
  // Une série sur le nouvel exercice : « 1 série sur N-1 ».
  w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 12, feel: "correct" }, t0 + 9 * MIN);
  const after = E.todayFor(w, "nadia", t0 + 10 * MIN);
  const it2 = after?.items.find(i => i.itemId === sq.itemId);
  assert.ok(it2);
  const step2 = buildSteps(/** @type {any} */ (after)).find(s => s.items.some(x => x.itemId === it2.itemId));
  assert.ok(step2);
  assert.match(planRowSub(step2, "en_cours"), new RegExp(`^1 série sur ${it2.sets.length - 1} · après 1 série de Squat goblet$`));
});

/**
 * Élève au programme `tpl`, une zone à ménager (`care`) et une douleur du jour (`pain`, 5/10 : séance prudente).
 * @param {string} tpl @param {string} level @param {string} pain @param {string[]} care
 */
function prudent(tpl, level, pain, care) {
  const t = T(DAY, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level, timezone: TZ, id: "n", templateId: tpl }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = E.programFor(w, "n");
  assert.ok(p);
  w = E.updateProgram(w, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  for (const z of care) w = E.addZone(w, { clientId: "n", zone: z }, t);
  return E.saveReadiness(w, { clientId: "n", sleep: 2, energy: 2, pain: { zone: pain, score: 5 } }, T(DAY, 8));
}
/** @param {string} id @param {string[]} zs */
const hits = (id, zs) => !!getExercise(id) && /** @type {any} */ (getExercise(id)).zones.some(/** @param {string} z */ z => zs.includes(z));

test("Séance prudente : aucun remplaçant (zone à ménager, matériel) ne sollicite la zone douloureuse du jour", () => {
  for (const [tpl, level, pain, care] of /** @type {[string, string, string, string[]][]} */ ([
    ["tpl-perte-poids-circuit", "essentiel", "genou", ["bas_dos"]],
    ["tpl-fullbody-debutant", "complet", "poignet", ["genou"]],
    ["tpl-fullbody-debutant", "essentiel", "epaule", ["genou"]],
    ["tpl-haut-bas", "complet", "coude", ["epaule"]],
  ])) {
    const plan = E.todayFor(prudent(tpl, level, pain, care), "n", T(DAY, 18));
    assert.ok(plan && plan.mode === "prudente", `${tpl} : ${plan && plan.mode}`);
    const bad = plan.items.filter(i => i.sub && i.exerciseId && hits(i.exerciseId, [pain, ...care])).map(i => `${i.sub?.from} → ${i.exerciseId}`);
    assert.deepEqual(bad, [], `${tpl} (${level}), douleur ${pain}, à ménager ${care}`);
  }
});

test("Douleur du jour sur un exercice d'échauffement : un mouvement doux, jamais un renforcement plus dur", () => {
  for (const [tpl, level, pain, care] of /** @type {[string, string, string, string[]][]} */ ([
    ["tpl-fullbody-debutant", "essentiel", "genou", []],
    ["tpl-fullbody-debutant", "complet", "genou", []],
    ["tpl-perte-poids-circuit", "essentiel", "genou", ["bas_dos"]],
  ])) {
    const plan = E.todayFor(prudent(tpl, level, pain, care), "n", T(DAY, 18));
    assert.ok(plan);
    const warm = plan.blocks.filter(b => b.type === "mobilite").flatMap(b => b.items).filter(i => i.sub);
    for (const i of warm) {
      const id = /** @type {string} */ (i.exerciseId);
      const e = getExercise(id);
      assert.ok(e && !hits(id, [pain, ...care]), id);
      assert.ok(e.region === "mobilite" || (isEasy(id) && isFeasible(id, []) && !isDemanding(e)), `${tpl} (${level}) : ${i.sub?.from} → ${id}`);
      assert.notEqual(id, "pont-fessier-une-jambe");
    }
  }
});

test("Douleur signalée à l'échauffement, en pleine séance : le remplaçant reste un mouvement doux", () => {
  let w = world();
  const t0 = T(DAY, 18);
  w = E.startSession(w, { clientId: "nadia" }, t0);
  const p0 = E.todayFor(w, "nadia", t0 + MIN);
  assert.ok(p0);
  const first = p0.blocks.find(b => b.type === "mobilite" && b.items.some(i => i.exerciseId && KNEE(i.exerciseId)));
  const kneeWarm = first && first.items.find(i => i.exerciseId && KNEE(i.exerciseId));
  assert.ok(kneeWarm, "l'échauffement du programme sollicite le genou");
  w = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 5, at: kneeWarm.itemId }, t0 + 2 * MIN);
  const plan = E.todayFor(w, "nadia", t0 + 3 * MIN);
  const it = plan && plan.items.find(i => i.itemId === kneeWarm.itemId);
  assert.ok(it && it.sub && it.exerciseId, "remplacé");
  const id = /** @type {string} */ (it.exerciseId);
  const e = getExercise(id);
  assert.ok(e && !KNEE(id));
  assert.ok(e.region === "mobilite" || (isEasy(id) && isFeasible(id, []) && !isDemanding(e)), `${kneeWarm.exerciseId} → ${id}`);
});

test("Remplaçant pour une douleur : faisable avec le matériel noté d'abord", () => {
  const item = /** @type {any} */ ({ id: "p", name: "Pompes mains surélevées", exerciseId: "pompes-inclinees", alternatives: ["developpe-machine"] });
  const any = alternativeFor(item, ["poignet"], new Set());
  assert.equal(any?.ex.id, "developpe-machine", "matériel inconnu : l'alternative du coach");
  const home = alternativeFor(item, ["poignet"], new Set(), { kit: ["halteres", "tapis"] });
  assert.ok(home && !hits(home.ex.id, ["poignet"]) && isFeasible(home.ex.id, ["halteres", "tapis"]), String(home && home.ex.id));
});
