// @ts-check
// Charges possibles (engine/weights.js, VE-15) et suite en solo : douze semaines d'une élève qui rate tout, qui valide tout
// « sans poids », qui part en vacances sans matériel, puis qui continue sans son coach.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { EXERCISES, getExercise } from "../../src/domain/exercises.js";
import { minKg, firstLoad, canLoad } from "../../src/engine/weights.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} k @param {number} h @param {number} [m] */
const T = (k, h, m = 0) => tsAt(k, h, m, TZ);
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
const D0 = "2026-10-05"; // un lundi
/** @param {string} k @param {number} n */
const plus = (k, n) => new Date(Date.parse(`${k}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Léa et Nadia. @param {{ level?: string, tpl?: string, rules?: any, equipment?: string[] }} [o] @returns {World} */
function base({ level = "complet", tpl = "tpl-fullbody-debutant", rules = {}, equipment } = {}) {
  let w = /** @type {any} */ ({ ns: "demo", version: 1, createdAt: T(D0, 7), coach: { id: "lea", firstName: "Léa", lastName: "Martin", brand: { color: "#2255aa" }, word: "élève", rules: { ...E.DEFAULT_RULES, ...rules } },
    clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: null, assistant: {} });
  w = E.addClient(w, { firstName: "Nadia", level, timezone: TZ, id: "nadia", templateId: tpl, goal: "remise_en_forme" }, T(D0, 8));
  w = E.acceptInvite(w, { code: /** @type {any} */ (E.clientOf(w, "nadia")).invite.code }, T(D0, 8, 30));
  return equipment ? E.updateClient(w, { clientId: "nadia", patch: { equipment } }, T(D0, 9)) : w;
}
/**
 * Fait la séance du jour. @param {World} w @param {string} k
 * @param {(it: any, s: any, range: number[]|null) => any} how  valeurs notées pour une série
 */
function train(w, k, how) {
  const at = T(k, 18);
  let x = E.syncWorld(w, at);
  x = E.startSession(x, { clientId: "nadia", id: `s${k}` }, at);
  const plan = E.todayFor(x, "nadia", at + 1000);
  assert.ok(plan && plan.log && plan.log.status === "en_cours", `séance du ${k}`);
  const p = E.programFor(x, "nadia");
  const items = new Map((p ? p.sessions : []).flatMap(s => s.blocks.flatMap(b => b.items)).map(i => [i.id, i]));
  let i = 0;
  for (const it of plan.items) {
    const r = items.get(it.itemId)?.reps;
    const sets = it.sets.map(s => ({ itemId: it.itemId, exerciseId: it.exerciseId, set: s.set, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m, feel: "correct", ...how(it, s, Array.isArray(r) ? r : null) }));
    x = E.logSets(x, { clientId: "nadia", sets }, at + ++i * 60000);
  }
  return E.finishSession(x, { clientId: "nadia", rpe: 6 }, at + 3600000);
}
/** Vit `weeks` semaines, et rend les cibles vues par exercice. @param {World} w @param {string} from @param {number} weeks @param {(it: any, s: any, range: number[]|null) => any} how */
function live(w, from, weeks, how) {
  /** @type {Map<string, any[]>} */
  const seen = new Map();
  for (let k = from; k < plus(from, weeks * 7); k = plus(k, 1)) {
    const p = E.todayFor(E.syncWorld(w, T(k, 17)), "nadia", T(k, 17));
    if (!p || p.kind !== "seance" || p.optional) continue;
    for (const it of p.items) { const a = seen.get(it.name) || []; a.push({ k, ...it.target, id: it.exerciseId }); seen.set(it.name, a); }
    w = train(w, k, how);
  }
  return { w, seen };
}
/** Exercice qui se charge ? @param {any} it */
const loadable = it => { const ex = getExercise(it.exerciseId || it.id); return !!ex && ex.load === "charge" && ex.unit === "reps"; };

test("plus petite charge selon le matériel ; premier poids dit simplement", () => {
  const kg = (/** @type {string} */ id) => minKg(getExercise(id));
  assert.deepEqual([kg("squat"), kg("presse-cuisses"), kg("tirage-vertical"), kg("curl-halteres"), kg("squat-goblet"), kg("kettlebell-swing")], [20, 5, 5, 1, 2, 4]);
  for (const ex of EXERCISES.filter(e => e.load === "charge")) assert.ok(minKg(ex) >= 1 && firstLoad(ex).say.length > 3, ex.id);
  assert.equal(sp(firstLoad(/** @type {any} */ (getExercise("fentes-arriere"))).say), "2 kg par haltère (une bouteille d'eau d'1,5 L pèse 1,5 kg)");
  assert.deepEqual([canLoad(null), canLoad(/** @type {any} */ ({ equipment: [] })), canLoad(/** @type {any} */ ({ equipment: ["tapis", "chaise", "box"] })), canLoad(/** @type {any} */ ({ equipment: ["tapis", "halteres"] }))], [true, false, false, true]);
});

test("douze semaines où tout est raté : la barre ne pèse jamais moins que la barre, rien ne tombe à 0 kg, et l'app dit quoi faire", () => {
  const { seen } = live(base({ tpl: "tpl-haut-bas" }), D0, 11, (it, s, r) => {
    const ex = getExercise(it.exerciseId);
    if (!loadable(it) || it.blockType === "mobilite") return {};
    return { kg: s.kg ?? (ex && ex.equipment.includes("barre") ? 20 : 8), reps: r ? Math.max(1, r[0] - 3) : s.reps, feel: "dur" };
  });
  let floors = 0;
  for (const [name, list] of seen) {
    const ex = getExercise(list[0].id);
    if (!ex || !loadable(ex)) continue;
    for (const t of list.slice(1)) {
      if (t.kind === "prevu" || t.kg === undefined) continue;
      assert.ok(t.kg >= minKg(ex), `${name} : ${t.kg} kg (${t.why})`);
      assert.ok((t.reps || 1) >= 1);
      if (/^C'est déjà la plus petite charge/.test(t.why)) floors++;
    }
  }
  assert.ok(floors > 10, `la règle joue vraiment (${floors})`);
  const squat = /** @type {any[]} */ (seen.get("Squat barre")).slice(-1)[0];
  assert.deepEqual([squat.kg, squat.kind, squat.say], [20, "maintien", true]);
  assert.match(sp(squat.why), /^C'est déjà la plus petite charge \(la barre seule\) : vise \d répétitions?, une de plus à chaque fois\. Trop dur \? « Remplacer » te propose un exercice plus simple\.$/);
  assert.equal(squat.reps, 4, "3 répétitions faites : 4 la prochaine fois, pas les 6 du programme");
});

test("« sans poids » partout : au bout de deux séances qui passent, le premier poids, dit même à une débutante ; jamais un jour de douleur", () => {
  const { seen, w } = live(base({ level: "essentiel" }), D0, 4, (it, s, r) => (loadable(it) ? { kg: undefined, reps: r ? r[1] : s.reps, feel: "correct" } : {}));
  const t = /** @type {any[]} */ (seen.get("Tirage vertical"));
  assert.deepEqual(t.map(x => x.kg), [undefined, undefined, 5, 5], "deux fois sans, puis 5 kg (refusé par l'élève : proposé encore, jamais imposé)");
  assert.deepEqual([t[2].kind, t[2].say, sp(t[2].why)], ["hausse", true, "Tes séries passent bien sans poids : essaie le plus petit poids de l'appareil (souvent 5 kg)."]);
  const d = w.decisions.find(x => x.family === "progression" && /^Tirage vertical/.test(x.title));
  assert.equal(sp(d?.title), "Tirage vertical : sans poids → 5 kg");
  // Facile d'emblée : dès la deuxième fois.
  const easy = live(base({ level: "essentiel" }), D0, 2, (it, s, r) => (loadable(it) ? { kg: undefined, reps: r ? r[1] : s.reps, feel: "facile" } : {}));
  assert.deepEqual(/** @type {any[]} */ (easy.seen.get("Tirage vertical")).map(x => x.kg), [undefined, 5]);
  // Une douleur sur la zone ce jour-là : sans poids, comme la dernière fois.
  const day = /** @type {any[]} */ (seen.get("Tirage vertical"))[3].k;
  const hurt = E.saveReadiness(w, { clientId: "nadia", sleep: 2, energy: 2, pain: { zone: "epaule", score: 2 } }, T(plus(day, 7), 9));
  const it = E.todayFor(E.syncWorld(hurt, T(plus(day, 7), 17)), "nadia", T(plus(day, 7), 17))?.items.find(x => x.name === "Tirage vertical");
  if (it) assert.deepEqual([it.target.kg, it.target.held, it.target.say], [undefined, true, undefined]);
});

test("sans matériel : aucune cible en kilos ; de retour à la salle, la charge d'avant, allégée", () => {
  let { w, seen } = live(base(), D0, 4, (it, s, r) => (loadable(it) ? { kg: s.kg ?? 12, reps: r ? r[1] : s.reps } : {}));
  const before = /** @type {any[]} */ (seen.get("Montée sur banc")).slice(-1)[0].kg;
  assert.ok(before >= 14, String(before));
  const away = plus(D0, 28);
  w = E.updateClient(w, { clientId: "nadia", patch: { equipment: ["tapis", "chaise", "box"] } }, T(away, 8));
  ({ w, seen } = live(w, away, 3, () => ({})));
  for (const [name, list] of seen) for (const t of list) assert.equal(t.kg, undefined, `${name} : ${t.kg} kg sans rien pour charger`);
  const back = plus(away, 21);
  w = E.updateClient(w, { clientId: "nadia", patch: { equipment: null } }, T(back, 8));
  ({ w, seen } = live(w, back, 1, () => ({})));
  const t = /** @type {any[]} */ (seen.get("Montée sur banc"))[0];
  assert.ok(t.kg < before && t.kg >= 8, `${before} → ${t.kg}`);
  assert.match(sp(t.why), /^Avec du poids, il y a \d semaines : \d+ kg\. On reprend à \d+ kg, le temps de te réhabituer\.$/);
  // Un seul jour sans poids (oubli, chez soi) : la même charge la fois d'après, pas « Ralentis la descente » pour toujours.
  let y = live(base(), D0, 1, it => (loadable(it) ? { kg: 12 } : {})).w;
  y = live(y, plus(D0, 7), 1, it => (loadable(it) ? { kg: undefined } : {})).w;
  const goblet = /** @type {any[]} */ (live(y, plus(D0, 14), 1, () => ({})).seen.get("Squat goblet"))[0];
  assert.deepEqual([goblet.kg, sp(goblet.why)], [12, "Sans poids la dernière fois : on reprend à 12 kg."]);
});

test("« Avec mon accord » : une séance jamais terminée ne promet pas un accord que personne n'attend", () => {
  let w = base({ rules: { autoProgression: false } });
  const at = T(D0, 18);
  w = E.startSession(w, { clientId: "nadia", id: "s1" }, at);
  const plan = /** @type {any} */ (E.todayFor(w, "nadia", at + 1000));
  for (const it of plan.items) w = E.logSets(w, { clientId: "nadia", sets: it.sets.map((/** @type {any} */ s) => ({ itemId: it.itemId, exerciseId: it.exerciseId, set: s.set, reps: 12, kg: loadable(it) ? 10 : undefined, sec: s.sec, feel: "facile" })) }, at + 60000);
  const t = E.nextTargets(w, "nadia", E.programFor(w, "nadia"), T("2026-10-12", 9));
  const goblet = [...t.values()].find(x => x.held);
  assert.equal(sp(goblet?.why), "Même charge pour l'instant : avec Léa, une hausse se valide d'abord.");
  assert.equal(w.decisions.filter(d => d.status === "proposee").length, 0);
});

test("continuer sans son coach : la hausse qu'il a refusée ne passe pas dans son dos, son seuil de douleur reste, rien n'attend plus d'accord", () => {
  let w = base({ rules: { autoProgression: false, painThreshold: 3, missed: "sauter" } });
  w = train(w, D0, (it, s, r) => (loadable(it) ? { kg: 10, reps: r ? r[1] : s.reps } : {}));
  const open = w.decisions.filter(d => d.status === "proposee");
  assert.ok(open.length >= 2);
  w = E.refuseDecision(w, { decisionId: open[0].id }, T(D0, 20));
  const solo = /** @type {World} */ (E.soloWorldFrom(w, "nadia", T("2026-10-06", 9)));
  assert.deepEqual(E.clientOf(solo, "nadia")?.rules, { painThreshold: 3, missed: "sauter" });
  assert.equal(E.rulesOf(solo, "nadia").autoProgression, true);
  const targets = E.nextTargets(solo, "nadia", E.programFor(solo, "nadia"), T("2026-10-06", 9));
  const held = targets.get(/** @type {any} */ (open[0].data).itemId), free = targets.get(/** @type {any} */ (open[1].data).itemId);
  assert.deepEqual([held?.kg, held?.held, sp(held?.why)], [10, true, "Hausse écartée : même charge pour l'instant."]);
  assert.ok((free?.kg || 0) > 10, "la hausse qui attendait un accord s'applique : plus personne pour le donner");
  // Une règle « mon accord » propre à l'élève ne la bloque pas pour toujours une fois seule.
  const own = E.updateClient(base(), { clientId: "nadia", patch: { rules: { autoProgression: false } } }, T(D0, 9));
  assert.equal(E.rulesOf(/** @type {World} */ (E.soloWorldFrom(own, "nadia", T("2026-10-06", 9))), "nadia").autoProgression, true);
});
