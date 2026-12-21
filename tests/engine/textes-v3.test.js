// @ts-check
// Textes élève de la re-vérification v2 (élève débutante qui a peur de tout) : NE-09 (une seule consigne sur une ligne
// remplacée), NE-10 (« Moyen » et « Moyenne » ne deviennent jamais « Bonne forme »), NE-11 (Machine et Poulie dans
// « Les mots du sport »), NE-12 (pompes mains surélevées : table ou plan de travail, plus de chaise), NE-14 (Progrès
// avec les mots du glossaire, sans « passage », « mouvements » ni « la série démarre »).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { demoCoach } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { readinessMode, formWhy } from "../../src/engine/readiness.js";
import { getExercise, isFeasible, normText, EXERCISES } from "../../src/domain/exercises.js";
import { howTo } from "../../src/domain/howto.js";
import { SPORT_WORDS, prescText, targetText, progFor } from "../../src/views/student/session-plan.js";
import { readinessWords } from "../../src/views/student/today-parts.js";
import { gearOfPlan } from "../../src/views/student/session.js";
import { plainSet } from "../../src/views/student/progress.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const TZ = "Europe/Paris";
const DAY = "2026-12-07"; // un lundi
/** @param {string} day @param {number} h */
const T = (day, h) => tsAt(day, h, 0, TZ);

/** Nadia, « Full body débutant », genou à ménager si demandé. @param {string[]} [zones] */
function world(zones = []) {
  const t = T(DAY, 9);
  /** @type {World} */
  let w = { v: 1, ns: "test", createdAt: t, coach: demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
  w = E.addClient(w, { firstName: "Nadia", level: "essentiel", timezone: TZ, id: "nadia", templateId: "tpl-fullbody-debutant" }, t);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, t);
  for (const z of zones) w = E.addZone(w, { clientId: "nadia", zone: z }, t);
  return w;
}

test("NE-10 : la forme du jour reprend les mots de l'élève ; « Bonne forme » seulement pour bien dormi et énergie haute", () => {
  assert.equal(formWhy(2, 2), "Sommeil moyen, énergie moyenne : séance normale.");
  assert.equal(formWhy(3, 2), "Bien dormi, énergie moyenne : séance normale.");
  assert.equal(formWhy(2, 3), "Sommeil moyen, énergie haute : séance normale.");
  assert.equal(formWhy(3, 3), "Bonne forme : séance normale.");
  const r = readinessMode(/** @type {any} */ ({ sleep: 2, energy: 2, pain: null }), /** @type {any} */ ({}));
  assert.equal(r.mode, "normale");
  assert.equal(r.why, "Sommeil moyen, énergie moyenne : séance normale.");
  assert.doesNotMatch(r.why, /Bonne forme/);
  // Une nuit difficile ou une énergie basse : la consigne « forme moyenne » d'avant, inchangée.
  assert.match(readinessMode(/** @type {any} */ ({ sleep: 1, energy: 3, pain: null }), /** @type {any} */ ({})).why, /^Forme moyenne/);
  // Le résumé « Forme notée » : « Moyen » seul ne dit pas de quoi il s'agit.
  assert.equal(readinessWords(/** @type {any} */ ({ sleep: 2, energy: 2, pain: null })), "Sommeil moyen · énergie moyenne · pas de douleur");
  assert.equal(readinessWords(/** @type {any} */ ({ sleep: 3, energy: 3, pain: null })), "Bien dormi · énergie haute · pas de douleur");
});

test("NE-11 : « Les mots du sport » explique Machine et Poulie, avec la broche et la pile de poids", () => {
  const words = new Map(SPORT_WORDS.map(x => [x.word, x.text]));
  assert.match(words.get("Machine") || "", /broche/);
  assert.match(words.get("Poulie") || "", /câble.*poignée/);
  assert.equal(new Set(SPORT_WORDS.map(x => x.word)).size, SPORT_WORDS.length, "pas de mot en double");
});

test("NE-12 : pompes mains surélevées sur une table ou un plan de travail, jamais une chaise exigée", () => {
  const ex = getExercise("pompes-inclinees");
  assert.ok(ex);
  assert.deepEqual(ex.equipment, [], "aucun matériel : une table ou un plan de travail suffit");
  assert.equal(ex.setup, "Table ou plan de travail (stable)");
  assert.equal(isFeasible("pompes-inclinees", []), true);
  const steps = normText((howTo("pompes-inclinees")?.steps || []).join(" "));
  assert.match(steps, /table/);
  assert.doesNotMatch(steps, /chaise/, "plus de chaise, plus basse et qui peut glisser");
  // « Ce qu'il te faut » : la table est dite, la chaise n'apparaît plus pour cet exercice.
  const gear = gearOfPlan(/** @type {any} */ ({ items: [{ exerciseId: "pompes-inclinees" }, { exerciseId: "tirage-horizontal" }, { exerciseId: "pompes-inclinees" }] }));
  assert.deepEqual(gear.map(g => g.label), ["Poulie", "Table ou plan de travail (stable)"]);
  assert.equal(gear[1].home, true, "toujours là à la maison : pas « Pas ce matériel ? »");
  // Seul « setup » de la bibliothèque : une phrase courte, qui tient dans une puce.
  for (const e of EXERCISES) if (e.setup) assert.ok(e.setup.length <= 40, e.id);
});

test("NE-09 : une ligne remplacée garde une seule consigne (« 30 s », pas « 8 répétitions » à côté d'un minuteur de 30 s)", () => {
  const w = world(["genou"]);
  const p = E.programFor(w, "nadia");
  assert.ok(p);
  const b = p.sessions.find(s => s.name === "Séance B");
  assert.ok(b);
  const plan = E.todayFor(w, "nadia", T(DAY, 18), { sessionId: b.id });
  assert.ok(plan);
  const it = plan.items.find(i => i.sub && i.sub.from === "mobilite-chevilles");
  assert.ok(it, `remplaçant de la mobilité des chevilles : ${plan.items.map(i => i.exerciseId).join(", ")}`);
  const prog = b.blocks.flatMap(x => x.items).find(x => x.id === it.itemId);
  assert.ok(prog && Array.isArray(prog.reps), "le programme disait des répétitions");
  const ex = getExercise(it.exerciseId || "");
  assert.ok(ex);
  const text = prescText(it, prog);
  if (ex.unit === "sec") {
    assert.equal(it.unit, "sec");
    assert.match(text, /^\d+ s$/, text);
    assert.equal(text, `${it.sets[0].sec} s`, "la ligne dit la durée de son minuteur");
  }
  assert.doesNotMatch(text, /répétition/, text);
  assert.doesNotMatch(targetText(it, prog, undefined, "essentiel"), /répétition/);
  // Sans remplacement, la prescription du programme reste lue telle quelle.
  const plain = /** @type {any} */ ({ itemId: "x", blockId: "b", blockType: "mobilite", exerciseId: "mobilite-chevilles", name: "Mobilité des chevilles", unit: "reps", sets: [{ set: 1, reps: 8 }], target: { why: "" }, zones: [], done: 0, alternatives: [] });
  assert.equal(prescText(plain, /** @type {any} */ ({ id: "x", exerciseId: "mobilite-chevilles", sets: 1, reps: [8, 8] })), "8 répétitions");
  assert.equal(progFor(plain, null), null);
  // Idempotent : la prescription du remplaçant, relue, ne change plus.
  const once = progFor(it, prog);
  assert.ok(once);
  assert.deepEqual(progFor(it, once), once);
});

test("NE-14 : Progrès parle avec les mots du glossaire (répétitions, série)", () => {
  assert.equal(plainSet({ reps: 10 }), "10 répétitions");
  assert.equal(plainSet({ reps: 1, kg: 4 }), "1 répétition à 4 kg");
  assert.doesNotMatch(plainSet({ reps: 12, kg: 20 }), /mouvement|passage/);
});
