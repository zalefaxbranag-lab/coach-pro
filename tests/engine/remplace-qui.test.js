// @ts-check
// RC1-08 : qui a choisi le remplaçant ? Les trois alternatives mises d'office avec chaque exercice viennent de la bibliothèque : c'est l'app
// qui remplace, et elle le dit, des deux côtés. Le nom du coach seulement quand il a lui-même choisi.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { getExercise } from "../../src/domain/exercises.js";
import { zoneSafeAlternative } from "../../src/engine/swap.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris", DAY = "2026-12-07"; // un lundi
/** @param {number} h @param {number} [m] */
const T = (h, m = 0) => tsAt(DAY, h, m, TZ);
/** @template T @param {T|null|undefined} x @returns {T} */
const ok = x => { assert.ok(x); return /** @type {T} */ (x); };

/** Nadia, « corps entier débutant », lundi, mercredi et vendredi. @param {string[]} zones @param {string[]} [alts] alternatives du squat goblet, si le coach les a changées */
function world(zones, alts) {
  const t = T(9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  const p = ok(E.programFor(w, "nadia"));
  const sessions = p.sessions.map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...b, items: b.items.map(it => (alts && it.exerciseId === "squat-goblet" ? { ...it, alternatives: alts } : it)) })) }));
  w = E.updateProgram(w, { program: { ...p, sessions, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t);
  for (const z of zones) w = E.addZone(w, { clientId: "nadia", zone: z }, t);
  return w;
}
/** Ce que l'élève et le coach lisent du squat goblet remplacé aujourd'hui. @param {World} w */
function squat(w) {
  const s = ok(ok(E.todayFor(w, "nadia", T(18))).substitutions.find(x => x.from === "squat-goblet"));
  return { ...s, coach: E.coachSwap(w, ok(E.clientOf(w, "nadia")), DAY, s) };
}

test("zone à ménager, remplaçant mis d'office : c'est l'app, dit pareil à l'élève et au coach ; le coach n'est pas nommé", () => {
  assert.deepEqual(ok(getExercise("squat-goblet")).alternatives.slice(0, 3), ["presse-cuisses", "squat-boite", "pont-fessier"], "les trois de la bibliothèque");
  const s = squat(world(["genou"]));
  assert.equal(s.why, "Remplacé par l'app pour ménager ton genou : Squat goblet → Pont fessier.");
  assert.equal(s.coach, "Remplacé par l'app pour ménager son genou : Squat goblet → Pont fessier.");
});

test("zone à ménager, remplaçant ajouté par le coach : son nom pour l'élève, « ton alternative » pour le coach", () => {
  const s = squat(world(["genou"], ["presse-cuisses", "abduction-allongee"]));
  assert.equal(s.why, "Genou à ménager : Squat goblet → Abduction sur le côté, l'alternative prévue par Léa.");
  assert.equal(s.coach, "Genou à ménager : Squat goblet → Abduction sur le côté, ton alternative.");
});

test("douleur dite en séance : « remplacé par l'app » ; la règle lue par le coach ne lui prête aucun choix", () => {
  let w = E.startSession(world([]), { clientId: "nadia" }, T(18));
  w = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 5 }, T(18, 1));
  const d = ok(w.decisions.find(x => x.kind === "exercice_remplace" && x.data && x.data.from === "squat-goblet"));
  assert.match(d.why, /^Douleur au genou \(5\/10\) : exercice remplacé par l'app, Squat goblet → [^,]+\.$/);
  assert.doesNotMatch(`${d.why} ${d.rule}`, /Léa|alternative/);
  const seen = E.coachDecision(w, d);
  assert.doesNotMatch(`${seen.why} ${seen.rule}`, /alternative/);
  assert.match(d.rule || "", /^Douleur au-dessus de ton seuil \(\d\/10\) : exercice remplacé, ou retiré si rien ne convient\.$/);
});

test("« Remplacer » par un exercice mis d'office : le choix de l'élève, pas une alternative du coach", () => {
  const w = E.startSession(world([]), { clientId: "nadia" }, T(18));
  const it = ok(ok(E.todayFor(w, "nadia", T(18))).items.find(x => x.exerciseId === "squat-goblet"));
  const own = E.substituteItem(w, { clientId: "nadia", itemId: it.itemId, toExerciseId: "presse-cuisses" }, T(18, 1));
  assert.equal(ok(own.decisions[own.decisions.length - 1] && own.decisions.find(d => d.data && d.data.to === "presse-cuisses")).rule, "Choix de l'élève.");
});

test("exercice changé par le coach pendant la séance : son nom chez l'élève, « ton alternative » chez lui", () => {
  let w = E.startSession(world([]), { clientId: "nadia" }, T(18));
  w = E.reportPain(w, { clientId: "nadia", zone: "genou", score: 5 }, T(18, 1));
  const plan = ok(E.todayFor(w, "nadia", T(18, 2))), it = ok(plan.items.find(x => x.sub && x.sub.from === "squat-goblet"));
  const card = ok(E.queue(w, T(18, 2)).find(c => c.ref && c.ref.zone === "genou"));
  const n = E.resolveCard(w, card.id, "remplacer", T(18, 3), { itemId: it.itemId, toExerciseId: "superman" });
  const sub = ok(ok(E.daysOf(n, "nadia")[DAY].sessions[0].subs).find(s => s.to === "superman"));
  assert.equal(sub.why, "Choisi par Léa.");
  assert.equal(E.coachSwap(n, ok(E.clientOf(n, "nadia")), DAY, sub), "Ton alternative.");
  const d = E.coachDecision(n, ok(n.decisions.find(x => x.data && x.data.to === "superman")));
  assert.deepEqual([d.why, d.rule], ["Ton alternative.", "Ton choix."], "jamais « Choix de l'élève »");
});

test("le coach a fait passer un remplaçant devant les autres : il l'a choisi, même s'il est de la bibliothèque", () => {
  const item = { exerciseId: "squat-goblet", alternatives: ["pont-fessier", "presse-cuisses", "squat-boite"] };
  assert.equal(E.coachPicked(item, "pont-fessier"), true);
  assert.equal(E.coachPicked(item, "presse-cuisses"), false);
  assert.equal(E.coachPicked({ ...item, alternatives: ["presse-cuisses", "squat-boite", "pont-fessier"] }, "pont-fessier"), false, "l'ordre de la bibliothèque");
  assert.equal(E.coachPicked({ ...item, alternatives: ["presse-cuisses", "squat-boite", "pont-fessier"] }, "hip-thrust"), false, "pas dans la liste");
  assert.equal(E.coachPicked({ exerciseId: "pont-fessier", sub: { from: "squat-goblet" }, alternatives: ["presse-cuisses", "squat-boite", "pont-fessier"] }, "pont-fessier"), false, "dans une séance déjà adaptée");
});

test("RC1-09 : pas deux quasi-jumeaux dans la même séance quand un autre exercice convient", () => {
  // Séance B : « Presse à cuisses » devient « Pont fessier », « Fentes arrière » ne devient donc pas « Pont fessier une jambe ».
  const w = world(["genou"]), p = ok(E.programFor(w, "nadia"));
  const plan = ok(E.usualPlan(w, "nadia", p.sessions[1].id, T(18))), ids = plan.items.map(i => i.exerciseId || "");
  assert.ok(ids.includes("pont-fessier"), ids.join());
  assert.ok(!ids.includes("pont-fessier-une-jambe"), ids.join());
  assert.equal(new Set(ids).size, ids.length);
  // Rien d'autre ne convient : la version proche plutôt que rien ; et jamais contre le choix du coach.
  const one = /** @type {any} */ ({ id: "x", name: "Fentes arrière", exerciseId: "fentes-arriere", alternatives: ["pont-fessier-une-jambe"] });
  assert.equal(zoneSafeAlternative(one, ["genou"], null, new Set(["pont-fessier"]))?.ex.id, "pont-fessier-une-jambe", "choisi par le coach");
});
