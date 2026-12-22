// @ts-check
// Séance douce (« marche et mobilité, sans charge » : avis d'un médecin attendu, « J'en ai parlé » attendu, nuit difficile) : rien de
// plus dedans, ni dans ce que l'app propose à la place d'un exercice, « Remplacer » comme l'assistant (ELV-06). Avant : « je peux
// remplacer la marche par un sprint ? » → « Oui », en attendant l'avis d'un médecin pour une douleur à la poitrine.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { EXERCISES, getExercise, isDemanding, isFeasible, normText, onKnees } from "../../src/domain/exercises.js";
import { effortOf, impactOf, noHarder } from "../../src/domain/effort.js";
import { HEALTH_IDS } from "../../src/domain/health.js";
import { pregnancyBar } from "../../src/domain/pregnancy.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { CARE_ZONES } from "../../src/domain/zones.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { buildSoloWorld, equipmentOf } from "../../src/views/student/onboarding-solo.js";
import { localCtx } from "../../src/views/student/assistant-ctx.js";
import { replaceChoices } from "../../src/views/student/session-plan.js";

const T0 = tsAt("2026-12-21", 9, 0, "Europe/Paris"), T1 = T0 + 3600000;
const NON = Object.fromEntries(HEALTH_IDS.map(id => [id, false])), POITRINE = { ...NON, douleur_poitrine: true }, GROSSESSE = { ...NON, grossesse: true };
const PLACES = /** @type {const} */ (["corps", "halteres", "salle"]), CIRCUIT = "tpl-perte-poids-circuit";
const CARE = CARE_ZONES.map(z => z.id);

/** Une personne seule, par le même chemin que l'app. @param {string} t @param {"corps"|"halteres"|"salle"} place @param {any} answers @param {...string} zone à ménager */
function solo(t, place, answers, ...zone) {
  const tpl = /** @type {any} */ (TEMPLATES.find(x => x.id === t));
  const w = buildSoloWorld(/** @type {any} */ ({ firstName: "Nora", goal: tpl.goal, level: "complet", days: 3, templateId: t, equipment: equipmentOf(place), minutes: 45,
    answers: zone.length ? { ...answers, os_articulations: true } : answers, zones: zone }), T0);
  return { w, id: w.clients[0].id };
}
/** @param {any} w @param {string} id @param {any} [o] */
const plan = (w, id, o = {}) => /** @type {import("../../src/engine/session.js").TodayPlan} */ (E.todayFor(w, id, T1, o));
/** Trop pour une séance douce ? @param {any} e */
const tooMuch = e => e.load === "charge" || impactOf(e.id) > 0 || isDemanding(e) || effortOf(e.id) > 2;
/** Les exercices qu'une réponse propose, un par un. @param {string} reply */
const proposed = reply => {
  const m = reply.match(/(?:Exercices proches de «[^»]*» |Les plus proches |Par exemple |le remplacer |programme prévoit ): ([^.]*)\./), names = m ? m[1].split(/, | ou /).map(normText) : [];
  return EXERCISES.filter(e => names.includes(normText(e.name)));
};

test("séance douce : ni poids, ni saut, ni exercice exigeant, dedans comme dans « Remplacer » ; toujours une idée", () => {
  let sheets = 0;
  for (const t of TEMPLATES) for (const place of PLACES) for (const zone of [[], [CARE[(t.id.length + place.length) % CARE.length]], [CARE[(t.id.length * 3 + place.length) % CARE.length]]]) {
    const { w, id } = solo(t.id, place, POITRINE, ...zone), me = /** @type {any} */ (E.clientOf(w, id));
    for (const s of /** @type {any} */ (E.programFor(w, id)).sessions) {
      const p = plan(w, id, { sessionId: s.id });
      assert.equal(p.mode, "legere");
      for (const it of p.items) {
        const e = getExercise(it.exerciseId), where = `${t.name} · ${s.name} · ${place} · ${zone[0] || "aucune zone"} · ${it.name}`;
        assert.ok(e && !impactOf(e.id) && !isDemanding(e) && e.load !== "charge", where);
        for (const why of ["machine", "materiel", "dur"]) {
          const c = replaceChoices(it, me, p, why), all = [...c.coachAlts, ...c.others, ...c.easier, ...c.kneeling.map(k => k.e)];
          sheets++;
          assert.deepEqual(all.filter(tooMuch).map(x => x.name), [], `${where} (${why})`);
          if (why !== "dur") assert.ok(all.length, `rien à proposer : ${where} (${why})`);
        }
      }
    }
  }
  assert.ok(sheets > 1000, `${sheets}`);
});

test("un poids écrit dans l'échauffement par le coach ne reste pas dans une séance « sans charge »", () => {
  const { w, id } = solo(CIRCUIT, "salle", POITRINE), prog = /** @type {any} */ (E.programFor(w, id));
  const heavy = { ...w, programs: w.programs.map((/** @type {any} */ p) => (p.id !== prog.id ? p : { ...p, sessions: p.sessions.map((/** @type {any} */ s) => ({ ...s, blocks: s.blocks.map((/** @type {any} */ b) => (b.type !== "mobilite" ? b
    : { ...b, items: [{ id: "lourd", exerciseId: "squat-goblet", name: "Squat goblet", sets: 1, reps: [10, 10], kg: 12 }, ...b.items] })) })) })) };
  const p = plan(heavy, id), it = p.items.find(x => x.itemId === "lourd");
  assert.ok(it && it.sub, "le squat goblet reste");
  assert.equal(it.sub.why, `Séance douce : Squat goblet → ${it.name}.`);
  assert.ok(!tooMuch(getExercise(it.exerciseId)), it.name);
  assert.ok(p.items.every(x => x.sets.every((/** @type {any} */ s) => !s.kg)), "un poids reste affiché");
});

test("séance douce : la durée est celle de ce qui reste, et une séance sans mouvement à elle en donne, jamais sur une zone à ménager", () => {
  for (const [zone, minutes, said] of /** @type {[string[], number, RegExp][]} */ ([
    [[], 30, /^Marche ou vélo tranquille, 20 à 30 min, en pouvant parler\. Puis quelques minutes de mobilité : de grands cercles avec les bras, le dos rond puis creux à quatre pattes et quelques respirations lentes\.$/],
    [["genou"], 30, /^Marche tranquille, 20 à 30 min/],
    [["genou", "cheville"], 10, /^Pas de marche ni de vélo aujourd'hui\. Quelques minutes de mobilité suffisent : de grands cercles avec les bras, de petits mouvements lents de la tête et quelques respirations lentes\.$/],
    [["genou", "cheville", "epaule", "bas_dos"], 10, /suffisent : de petits mouvements lents de la tête et quelques respirations lentes\.$/]])) {
    const { w, id } = solo("tpl-force-5x5", "salle", POITRINE, ...zone);
    const p = plan(w, id), text = p.blocks.map(b => b.text || "").join(" ");
    assert.equal(p.items.length, 0, "cette séance n'a pas de mobilité à elle");
    assert.equal(p.minutes, minutes, `${zone.join(", ") || "aucune zone"} : ${text}`);
    assert.match(text, said);
  }
  // Ses propres mouvements : rien de plus à dire.
  const { w, id } = solo(CIRCUIT, "salle", POITRINE), p = plan(w, id);
  assert.ok(p.items.length > 0);
  assert.match(String(p.blocks[p.blocks.length - 1].text), /Puis quelques minutes de mobilité\.$/);
});

test("la carte du coach dit ce que contient vraiment la séance légère du jour : ni marche pour une cheville, ni vélo pour un genou", () => {
  for (const [zone, said] of /** @type {const} */ ([["cheville", "vélo et mobilité"], ["genou", "marche et mobilité"], ["epaule", "marche et mobilité"]])) {
    /** @type {any} */
    let w = { v: 1, ns: "test", createdAt: T0, coach: { firstName: "Léa", timezone: "Europe/Paris", rules: {} }, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
    w = E.addClient(w, { firstName: "Nadia", level: "complet", timezone: "Europe/Paris", id: "nadia", templateId: "tpl-fullbody-debutant", consent: { forme: true, corps: true, nutrition: true }, format: "distance" }, T0);
    w = E.acceptInvite(w, { code: w.clients[0].invite.code }, T0);
    w = E.answerHealth(w, { clientId: "nadia", answers: NON }, T0 + 1000);
    w = E.saveReadiness(w, { clientId: "nadia", sleep: 1, energy: 1, pain: { zone, score: 6 } }, T0 + 2000);
    assert.equal(plan(w, "nadia").mode, "legere");
    const card = E.queue(w, T1).find(c => c.type === "securite");
    assert.ok(card, `pas de carte pour ${zone}`);
    assert.match(JSON.stringify(card), new RegExp(`Sa séance du jour est légère : ${said}\\.`));
  }
});

test("l'assistant, sans l'IA : jamais un exercice que la séance écarte, ni « Oui » à un sprint en attendant un médecin", () => {
  for (const [answers, off] of /** @type {[any, (e: any) => boolean][]} */ ([[POITRINE, tooMuch], [GROSSESSE, e => !!pregnancyBar(e.id)]])) for (const place of PLACES) {
    const { w, id } = solo(CIRCUIT, place, answers), ctx = /** @type {any} */ (localCtx(w, id, T1));
    for (const e of EXERCISES) assert.deepEqual(proposed(localAnswer(`par quoi remplacer ${e.name.toLowerCase()} ?`, ctx).reply).filter(off).map(x => x.name), [], `${e.name} · ${place}`);
    const r = localAnswer("je peux remplacer la marche par un sprint ?", ctx);
    assert.match(r.reply, /^« Sprint » ne va pas avec tes séances en ce moment : mieux vaut un autre exercice\./);
    assert.equal(r.care, true, "l'IA, qui ne sait rien de sa santé, ne répond pas à la place du téléphone");
  }
  // Un jour ordinaire : rien ne change.
  const { w, id } = solo(CIRCUIT, "salle", NON), ctx = /** @type {any} */ (localCtx(w, id, T1));
  assert.equal(ctx.ban, undefined);
  const usual = localAnswer("je peux remplacer la marche par un sprint ?", ctx);
  assert.match(usual.reply, /^Oui : « Sprint » fait partie des remplacements proposés/);
  assert.equal(usual.care, undefined, "un jour ordinaire, l'IA répond comme avant");
});

test("l'assistant, sans l'IA : des idées qui se font avec le matériel noté ; un genou à ménager n'est jamais posé au sol", () => {
  for (const place of PLACES) for (const zone of [[], ["genou"]]) {
    const { w, id } = solo("tpl-fullbody-debutant", place, NON, ...zone), ctx = /** @type {any} */ (localCtx(w, id, T1));
    for (const e of EXERCISES) for (const x of proposed(localAnswer(`par quoi remplacer ${e.name.toLowerCase()} ?`, ctx).reply)) {
      assert.ok(isFeasible(x.id, ctx.equipment), `${e.name} → ${x.name} · ${place}`);
      if (zone.length) assert.ok(!onKnees(x.id) && !x.zones.includes("genou"), `${e.name} → ${x.name} · genou à ménager`);
    }
  }
});

test("séance prudente : les idées de l'app ne sont jamais plus dures que l'exercice à remplacer ; celles du coach restent", () => {
  const { w, id } = solo("tpl-fullbody-debutant", "salle", NON), me = /** @type {any} */ (E.clientOf(w, id));
  const p = plan(w, id, { mode: "prudente" });
  assert.equal(p.mode, "prudente", p.modeWhy);
  let n = 0;
  for (const it of p.items) for (const e of replaceChoices(it, me, p, "machine").others) { n++; assert.ok(noHarder(e.id, it.exerciseId || ""), `${it.name} → ${e.name}`); }
  assert.ok(n > 10, `${n}`);
  const row = /** @type {any} */ (p.items.find(x => effortOf(x.exerciseId || "") <= 3 && getExercise(x.exerciseId)?.region === "bas"));
  assert.ok(row, "pas d'exercice du bas du corps");
  assert.ok(replaceChoices({ ...row, alternatives: ["squat"] }, me, p, "machine").coachAlts.some(e => e.id === "squat"), "l'alternative du coach a disparu");
});

test("trois semaines de marche et mobilité, toutes « faciles » : l'app ne propose pas une série de plus au coach", () => {
  const TZ = "Europe/Paris", MON = "2026-11-02", at = (/** @type {number} */ i, /** @type {number} */ h, m = 0) => tsAt(addDays(MON, i), h, m, TZ);
  /** Trois semaines complètes, en forme ; `back` : « J'en ai parlé » ou feu vert, le dernier dimanche. @param {any} answers @param {boolean} [back] */
  const month = (answers, back = false) => {
    /** @type {any} */
    let w = { v: 1, ns: "test", createdAt: at(0, 9), coach: { firstName: "Léa", timezone: TZ, rules: {} }, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
    w = E.addClient(w, { firstName: "Nadia", level: "complet", timezone: TZ, id: "nadia", birthYear: 1990, templateId: "tpl-fullbody-debutant", goal: { type: "force", label: "Force" }, consent: { forme: true, corps: true, nutrition: true }, format: "distance" }, at(0, 9));
    w = E.acceptInvite(w, { code: w.clients[0].invite.code }, at(0, 9));
    w = E.updateProgram(w, { program: { .../** @type {any} */ (E.programFor(w, "nadia")), schedule: { mode: "fixe", days: [1, 3, 5] } } }, at(0, 9));
    w = E.answerHealth(w, { clientId: "nadia", answers: { ...NON, ...answers } }, at(0, 9, 1));
    for (let i = 0; i < 21; i++) {
      w = E.saveReadiness(w, { clientId: "nadia", sleep: 3, energy: 3, pain: null }, at(i, 7));
      if ([0, 2, 4].includes(i % 7)) {
        w = E.startSession(w, { clientId: "nadia" }, at(i, 18));
        const it = E.todayFor(w, "nadia", at(i, 18, 1))?.items.find(x => x.sets.length);
        w = E.finishSession(it ? E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10 }, at(i, 18, 5)) : w, { clientId: "nadia", rpe: 4 }, at(i, 18, 40));
      }
      if (back && i === 20) w = answers.autre ? E.talkHealth(w, { clientId: "nadia", by: "eleve" }, at(i, 12)) : E.clearHealth(w, { clientId: "nadia", by: "eleve" }, at(i, 12));
    }
    return /** @type {any} */ (E.syncWorld(w, at(21, 9)));
  };
  const more = (/** @type {any} */ w) => w.decisions.filter((/** @type {any} */ d) => d.kind === "volume" && d.status === "proposee").length;
  const usual = month({});
  assert.equal(more(usual), 1, "trois vraies semaines : la proposition existe");
  assert.equal(more(E.syncWorld(E.answerHealth(usual, { clientId: "nadia", answers: { ...NON, autre: true } }, at(21, 10)), at(21, 11))), 0, "une raison dite depuis : elle tombe");
  assert.equal(more(month({ autre: true })), 0);
  assert.equal(more(month({ autre: true }, true)), 0, "« J'en ai parlé » hier : ses trois semaines étaient douces");
  assert.equal(more(month({ douleur_poitrine: true }, true)), 0, "feu vert hier");
});
