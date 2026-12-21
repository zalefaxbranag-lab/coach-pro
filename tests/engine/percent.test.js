// @ts-check
// « % du max » (engine/max.js, `pctTarget`) : un plan de force écrit en pourcentages s'applique vraiment. Avant, l'éditeur
// disait lui-même « Le % du max ne se voit pas dans la séance » : le « S2 : 75 % » d'un document importé ne changeait rien.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { simulate } from "../../src/demo/simulate.js";
import { getExercise } from "../../src/domain/exercises.js";
import { describeItem } from "../../src/domain/program.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { provenMax, maxRef } from "../../src/engine/max.js";
import { pctHint, nextLoadHint } from "../../src/views/coach/editor-panels.js";
import { maxState, maxSummary } from "../../src/views/coach/client-maxes.js";
import { splitByWeek } from "../../src/views/coach/import-model.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
/** @param {string} k @param {number} h @param {number} [m] */
const T = (k, h, m = 0) => tsAt(k, h, m, TZ);
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
const D0 = "2026-10-05"; // un lundi
/** @param {any} [over] */
const squat = over => ({ id: "sq", exerciseId: "squat", name: "Squat barre", sets: 3, reps: [5, 5], pct: 75, restSec: 180, ...over });
/** Une séance, un exercice. @param {any[]} sessions */
const plan = sessions => ({ id: "prg-k", name: "Force en %", goal: "force", level: "expert", schedule: { mode: "fixe", days: [1, 3, 5] }, weeks: 12, version: 1, updatedAt: T(D0, 7), sessions });
/** @param {string} id @param {any} item @param {string} [name] */
const session = (id, item, name = "Force") => ({ id, name, blocks: [{ id: `b-${id}`, type: "series", items: [item] }] });

/** Karim, un programme en %, coach Léa. @param {any} [o] @returns {World} */
function base(o = {}) {
  let w = /** @type {any} */ ({ ns: "demo", version: 1, createdAt: T(D0, 7), coach: { id: "lea", firstName: "Léa", lastName: "Martin", brand: { color: "#2255aa" }, word: "élève", rules: { ...E.DEFAULT_RULES, ...o.rules } },
    clients: [], programs: [plan(o.sessions || [session("a", squat())])], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: null, assistant: {} });
  w = E.addClient(w, { firstName: "Karim", level: o.level || "expert", timezone: TZ, id: "karim", templateId: "prg-k", goal: "force" }, T(D0, 8));
  const c = /** @type {any} */ (E.clientOf(w, "karim"));
  return E.acceptInvite(w, { code: c.invite.code }, T(D0, 8, 30));
}
/** Fait la séance du jour. @param {World} w @param {string} k @param {{ kg?: number, reps?: number, feel?: string, rir?: number }} [o] sans kg : comme prévu */
function train(w, k, o = {}) {
  const at = T(k, 18);
  let x = E.syncWorld(w, at);
  x = E.startSession(x, { clientId: "karim", id: `s${k}` }, at);
  const p = E.todayFor(x, "karim", at + 1000);
  assert.ok(p && p.log && p.log.status === "en_cours", `séance du ${k}`);
  for (const it of p.items) {
    x = E.logSets(x, { clientId: "karim", sets: it.sets.map(s => ({ itemId: it.itemId, exerciseId: it.exerciseId, set: s.set, reps: o.reps ?? s.reps, kg: o.kg ?? s.kg ?? 60, feel: o.feel || "correct", ...(o.rir === undefined ? {} : { rir: o.rir }) })) }, at + 600000);
  }
  return E.finishSession(x, { clientId: "karim", rpe: 7 }, at + 3000000);
}
/** Cible du squat un jour donné. @param {World} w @param {string} k */
function target(w, k) {
  const p = E.todayFor(E.syncWorld(w, T(k, 17)), "karim", T(k, 17));
  assert.ok(p && p.items.length, k);
  return p.items[0].target;
}

/* ================= Le max ================= */

test("max prouvé par une série : une répétition vaut elle-même, la réserve compte, douze répétitions au plus", () => {
  const S = (/** @type {any} */ x) => Math.round(provenMax({ itemId: "x", set: 1, at: 1, ...x }) * 10) / 10;
  assert.equal(S({ kg: 140, reps: 1 }), 140);
  assert.equal(S({ kg: 120, reps: 5 }), 140, "5 répétitions : 120 × 35 / 30");
  assert.equal(S({ kg: 120, reps: 5, rir: 2 }), 148);
  assert.equal(S({ kg: 120, reps: 5, feel: "correct" }), 144);
  assert.equal(S({ kg: 50, reps: 20 }), 70, "une série de 20 n'en dit pas plus que 12");
  assert.equal(S({ kg: 0, reps: 10 }), 0);
  assert.equal(S({ sec: 40 }), 0);
});

test("max retenu : la virgule oubliée ne compte pas, deux séances ratées l'abaissent, « Avec mon accord » le fige au départ", () => {
  let n = 0;
  const H = (/** @type {string} */ date, /** @type {number} */ kg, /** @type {number} */ reps, /** @type {any} */ x = {}) => (/** @type {any} */ ({ date, logId: `l${++n}`, mode: "normale", by: "eleve", sets: [1, 2, 3].map(set => ({ itemId: "sq", exerciseId: "squat", set, kg, reps, at: T(date, 18), ...x })) }));
  const lowOf = () => 5;
  assert.equal(maxRef(null, []), null);
  assert.equal(maxRef(null, [H("2026-10-05", 100, 5), H("2026-10-07", 1000, 5)])?.kg.toFixed(1), "116.7", "1 000 kg notés pour 100");
  assert.equal(maxRef(null, [H("2026-10-05", 20, 5), H("2026-10-07", 60, 5)])?.kg, 70, "partie trop léger, puis la vraie charge : pas une erreur");
  const good = H("2026-10-05", 120, 5), bad = H("2026-10-07", 110, 3), worse = H("2026-10-09", 110, 2);
  assert.equal(maxRef(null, [good, bad], { lowOf })?.kg, 140, "une séance ratée ne dit rien du max");
  const tired = maxRef(null, [good, bad, worse], { lowOf });
  assert.deepEqual([Math.round(tired?.kg || 0), tired?.tired], [125, true], "deux de suite : ce que vaut la meilleure (110 kg, 3 répétitions + 1)");
  const noted = maxRef({ kg: 150, at: T("2026-10-08", 9) }, [good, bad, worse], { lowOf });
  assert.deepEqual([noted?.kg, noted?.by, noted?.tired], [150, "coach", undefined], "noté après la première séance ratée : une seule depuis");
  // Figé au début du programme : ses progrès se disent à côté (`live`), la charge ne bouge pas seule.
  const fixed = maxRef(null, [H("2026-09-20", 120, 5), H("2026-10-07", 126, 5)], { start: "2026-10-05" });
  assert.deepEqual([fixed?.kg, fixed?.live], [140, 147]);
  // Jamais fait avant le programme : ses deux premières semaines servent de repère.
  const fresh = maxRef(null, [H("2026-10-05", 90, 5), H("2026-10-12", 96, 5), H("2026-10-26", 120, 5)], { start: "2026-10-05" });
  assert.deepEqual([fresh?.kg, fresh?.live], [112, 140]);
});

/* ================= La séance ================= */

test("max inconnu : la première séance sert à le trouver, la suivante est à 75 % ; elle le dit à l'élève", () => {
  let w = base();
  const first = target(w, D0);
  assert.equal(first.kind, "calibrage");
  assert.match(sp(first.why), /^Première fois : choisis une charge où les deux dernières répétitions sont dures mais propres\. Tes 75 % du max seront calculés d'après cette séance\.$/);
  w = train(w, D0, { kg: 100, reps: 5, feel: "correct" });
  const t = target(w, "2026-10-07");
  assert.deepEqual([t.kind, t.kg, t.reps, t.increase], ["pourcent", 90, 5, false], "100 kg × 5, une en réserve : max 120, 75 % = 90");
  assert.equal(sp(t.why), "75 % de ton max, estimé à 120 kg : 90 kg.");
  // Débutant (Essentiel) : pas de jargon.
  let e = base({ level: "essentiel" });
  e = train(e, D0, { kg: 100, reps: 5 });
  assert.equal(sp(target(e, "2026-10-07").why), "Charge calculée pour toi : 90 kg.");
});

test("plan semaine par semaine (« S2 : 80 % ») : chaque semaine a sa charge, sans accord à demander, même « Avec mon accord »", () => {
  const p = /** @type {any} */ ({ id: "imp", name: "Force", goal: "force", level: "expert", schedule: { mode: "souple", perWeek: 1 }, version: 1, updatedAt: 1, weeks: 3, sessions: [session("a", squat({ pct: 70 }))] });
  const weekly = { weeks: [2, 3], deload: [], items: { sq: { 2: { pct: 80, text: "80 %" }, 3: { pct: 87.5, text: "87,5 %" } } }, first: 1 };
  const split = splitByWeek(p, weekly);
  assert.deepEqual(split.sessions.map(s => /** @type {any} */ (s.blocks[0].items[0]).pct), [70, 80, 87.5]);
  let w = base({ sessions: split.sessions, rules: { autoProgression: false } });
  w = E.setMax(w, { clientId: "karim", exerciseId: "squat", kg: 140 }, T(D0, 9));
  /** @type {number[]} */
  const kgs = [];
  for (const k of [D0, "2026-10-07", "2026-10-09"]) { kgs.push(target(w, k).kg || 0); w = train(w, k); }
  assert.deepEqual(kgs, [97.5, 112.5, 122.5], "70, 80 et 87,5 % de 140, au cran de 2,5 kg");
  assert.equal(w.decisions.filter(d => d.status === "proposee").length, 0, "le plan du coach n'attend pas son accord");
});

test("max noté par le coach : la séance le suit, le dit, et le vider rend l'estimation", () => {
  let w = train(base(), D0, { kg: 100, reps: 5 });
  const noted = E.setMax(w, { clientId: "karim", exerciseId: "squat", kg: 130 }, T(D0, 20));
  const t = target(noted, "2026-10-07");
  assert.deepEqual([t.kg, t.kind], [97.5, "pourcent"]);
  assert.equal(sp(t.why), "75 % de ton max, noté par Léa (130 kg) : 97,5 kg.");
  assert.equal(target(E.setMax(noted, { clientId: "karim", exerciseId: "squat", kg: null }, T(D0, 21)), "2026-10-07").kg, 90);
  // Entrées refusées : même monde.
  for (const a of [{ clientId: "karim", exerciseId: "squat", kg: 0 }, { clientId: "karim", exerciseId: "squat", kg: 5000 }, { clientId: "karim", exerciseId: "nimporte", kg: 100 }, { clientId: "karim", exerciseId: "gainage-planche", kg: 100 }, { clientId: "x", exerciseId: "squat", kg: 100 }, { clientId: "karim", exerciseId: "squat" }]) {
    assert.equal(E.setMax(noted, a, T(D0, 21)), noted, JSON.stringify(a));
  }
  assert.equal(E.clientOf(E.setMax(noted, { clientId: "karim", exerciseId: "squat", kg: null }, 1), "karim")?.maxes, undefined, "plus rien de noté : pas de champ vide");
});

test("séance ratée : pas plus lourd ensuite ; deux de suite : plus léger ; puis la charge remonte par étapes", () => {
  let w = E.setMax(base(), { clientId: "karim", exerciseId: "squat", kg: 140 }, T(D0, 9));
  assert.equal(target(w, D0).kg, 105);
  w = train(w, D0, { kg: 100, reps: 3, feel: "dur" });
  let t = target(w, "2026-10-07");
  assert.deepEqual([t.kg, t.increase], [100, false]);
  assert.equal(sp(t.why), "Séance dure la dernière fois : on garde 100 kg, vise 5 répétitions propres.");
  w = train(w, "2026-10-07", { kg: 100, reps: 2, feel: "dur" });
  t = target(w, "2026-10-09");
  assert.equal(t.kg, 85, "100 kg × 3 au mieux : max 113 pour l'instant, 75 % = 85");
  assert.match(sp(t.why), /^Deux séances très dures : ton max est estimé plus bas pour l'instant \(113 kg\)\. 75 % : 85 kg\.$/);
  w = train(w, "2026-10-09");
  t = target(w, "2026-10-12");
  assert.deepEqual([t.kg, t.increase], [95, true], "85 → 105 : la moitié du chemin");
  assert.equal(sp(t.why), "On remonte vers les 75 % de ton max (105 kg) : 95 kg cette fois.");
  // Décision dite au coach, déjà appliquée : c'est son plan.
  const d = w.decisions.filter(x => x.family === "progression").pop();
  assert.deepEqual([d?.kind, d?.status, sp(d?.title), d?.rule], ["hausse_charge", "appliquee", "Squat barre : 85 kg → 95 kg", "Charge en pourcentage du max (ton programme)."]);
});

test("douleur, séance prudente, semaine allégée, reprise : les protections passent avant le pourcentage", () => {
  let w = E.setMax(base(), { clientId: "karim", exerciseId: "squat", kg: 140 }, T(D0, 9));
  w = train(w, D0, { kg: 80, reps: 5 });
  assert.equal(target(w, "2026-10-07").kg, 105);
  const slow = E.saveReadiness(w, { clientId: "karim", sleep: 2, energy: 2, pain: { zone: "epaule", score: 6 } }, T("2026-10-07", 9));
  const p = /** @type {any} */ (E.todayFor(slow, "karim", T("2026-10-07", 17)));
  const knee = E.saveReadiness(w, { clientId: "karim", sleep: 2, energy: 2, pain: { zone: "genou", score: 2 } }, T("2026-10-07", 9));
  const hurt = target(knee, "2026-10-07");
  assert.deepEqual([hurt.kg, hurt.held], [80, true], "genou 2/10 : pas de hausse au squat");
  assert.ok(p.items[0].target.kg <= 105);
  // Quatre semaines sans séance : plus léger que la dernière fois, jamais le pourcentage d'un coup.
  const back = target(w, "2026-11-02");
  assert.equal(back.kind, "reprise");
  assert.ok((back.kg || 0) < 80, String(back.kg));
  const after = train(w, "2026-11-02");
  assert.equal(target(after, "2026-11-04").kg, back.kg, "première semaine : la même charge");
  const climb = target(after, "2026-11-09");
  assert.ok((climb.kg || 0) > (back.kg || 0) && (climb.kg || 0) < 105, `remontée : ${back.kg} → ${climb.kg}`);
});

test("une charge en kilos choisie par le coach passe avant ; un exercice au poids du corps ou libre garde l'ancien comportement", () => {
  let w = E.setMax(base(), { clientId: "karim", exerciseId: "squat", kg: 140 }, T(D0, 9));
  const p = /** @type {any} */ (E.programFor(w, "karim"));
  const d = JSON.parse(JSON.stringify(E.showLoads(w, "karim", p, p, T(D0, 9))));
  Object.assign(d.sessions[0].blocks[0].items[0], { kg: 90, pct: undefined });
  const x = E.updateProgram(w, { program: E.settleLoads(d, p, T(D0, 10)) }, T(D0, 10));
  const t = target(x, D0);
  assert.deepEqual([t.kg, t.kind], [90, "choisie"]);
  const free = base({ sessions: [session("a", { id: "f", name: "Presse maison", sets: 3, reps: [8, 8], pct: 70 })] });
  assert.equal(target(free, D0).of, undefined);
  assert.equal(E.byPercent({ id: "t", name: "Tractions", exerciseId: "tractions", pct: 80 }, getExercise("tractions")), false);
});

/* ================= Ce que le coach voit ================= */

test("fiche et éditeur : le pourcentage reste, ses kilos se lisent à côté ; ouvrir et enregistrer ne change rien", () => {
  let w = train(base(), D0, { kg: 100, reps: 5 });
  const now = T("2026-10-06", 9);
  const p = /** @type {any} */ (E.programFor(w, "karim"));
  const shown = E.showLoads(w, "karim", p, p, now);
  const it = /** @type {any} */ (shown.sessions[0].blocks[0].items[0]);
  assert.deepEqual([it.pct, it.kg, it.cur.kg, it.cur.pct, it.cur.of.kg, it.cur.of.max.kg], [75, undefined, null, 75, 90, 120]);
  assert.equal(sp(describeItem(it)), "3 × 5 · 75 % du max (90 kg) · repos 3 min");
  assert.equal(sp(describeItem(p.sessions[0].blocks[0].items[0])), "3 × 5 · 75 % du max · repos 3 min", "un modèle : pas de kilos");
  const [line] = E.percentMaxes(w, "karim", now);
  assert.equal(sp(pctHint(it, "Karim", line.ref, "élève")), "75 % de son max (120 kg, estimé) : 90 kg à la prochaine séance de Karim.");
  assert.equal(nextLoadHint(it, "Karim", false), "", "une seule phrase pour la charge");
  // Rien touché : même programme. Un autre pourcentage : le plan change, pas une charge « choisie ».
  assert.deepEqual(E.settleLoads(shown, p, now), p);
  const d = JSON.parse(JSON.stringify(shown));
  d.sessions[0].blocks[0].items[0].pct = 80;
  assert.equal(sp(pctHint(d.sessions[0].blocks[0].items[0], "Karim", line.ref, "élève")), "80 % de son max (120 kg, estimé) : 95 kg à la prochaine séance de Karim.");
  assert.doesNotMatch(describeItem(d.sessions[0].blocks[0].items[0]), /kg/, "les kilos d'avant ne restent pas à côté du nouveau pourcentage");
  const saved = /** @type {any} */ (E.settleLoads(d, p, now)).sessions[0].blocks[0].items[0];
  assert.deepEqual([saved.pct, saved.kg, saved.kgAt, saved.cur], [80, undefined, undefined, undefined]);
  // Modèle, max inconnu, exercice sans charge ou libre : toujours une phrase vraie.
  assert.equal(sp(pctHint({ ...it, cur: undefined }, "", null, "élève")), "L'élève aura sa charge en kilos, calculée sur son max : estimé d'après ses séries, ou noté par toi dans sa fiche.");
  assert.match(sp(pctHint(it, "Karim", null, "élève")), /^Le max de Karim n'est pas encore connu/);
  assert.match(pctHint({ id: "z", name: "Truc", pct: 70 }, "Karim", null, "élève"), /^Relie cet exercice à la bibliothèque/);
  assert.match(pctHint({ id: "z", name: "Tractions", exerciseId: "tractions", pct: 70 }, "Karim", null, "élève"), /reste une indication/);
});

test("ses max au même endroit : chaque exercice en %, d'où vient le max, et ce que donnent ses séries", () => {
  const two = [session("a", squat()), session("b", { id: "dc", exerciseId: "developpe-couche", name: "DC", sets: 3, reps: [5, 5], pct: 80 }), session("c", squat({ id: "sq2", pct: 60 }))];
  let w = train(base({ sessions: two }), D0, { kg: 100, reps: 5 });
  const now = T("2026-10-06", 9);
  let rows = E.percentMaxes(w, "karim", now);
  assert.deepEqual(rows.map(r => [r.exerciseId, r.pcts, r.ref && Math.round(r.ref.kg)]), [["squat", [75, 60], 120], ["developpe-couche", [80], null]]);
  assert.equal(sp(maxSummary(rows)), "Squat barre : ≈ 120 kg · Développé couché : à trouver");
  assert.equal(sp(maxState(rows[1], TZ)), "Pas encore connu : sa première séance servira à l'estimer.");
  w = E.setMax(w, { clientId: "karim", exerciseId: "squat", kg: 150 }, now);
  rows = E.percentMaxes(w, "karim", now);
  assert.equal(sp(maxSummary(rows)), "Squat barre : 150 kg · Développé couché : à trouver");
  assert.equal(sp(maxState(rows[0], TZ)), "Noté par toi le mar. 6 oct. Ses séries donnent plutôt 120 kg.");
  assert.deepEqual(E.percentMaxes(simulate({ seed: 7, now: T("2026-12-21", 9, 30) }), "julie", T("2026-12-21", 9, 30)), [], "aucun exercice en % : rien à montrer");
});

test("modèle « Force 5×5 » : la charge monte à chaque séance réussie, sans pourcentage qui la figerait", () => {
  const t = /** @type {any} */ (TEMPLATES.find(x => x.id === "tpl-force-5x5"));
  for (const s of t.sessions) for (const b of s.blocks) for (const it of b.items) assert.equal(it.pct, undefined, it.name);
  const w = simulate({ seed: 7, now: T("2026-12-21", 9, 30) });
  const p = /** @type {any} */ (E.programFor(w, "karim"));
  const kinds = [...E.nextTargets(w, "karim", p, T("2026-12-21", 9, 30)).values()].map(x => x.kind);
  assert.ok(!kinds.includes("pourcent"));
});

test("modèle « Force : 4 semaines en % du max » assigné à Karim : chaque semaine ses kilos, sans rien saisir", () => {
  const now = T("2026-12-21", 9, 30);
  const w = E.assignProgram(simulate({ seed: 7, now }), { templateId: "tpl-force-pourcent", clientIds: ["karim"] }, now);
  const p = /** @type {any} */ (E.programFor(w, "karim"));
  const T0 = E.nextTargets(w, "karim", p, now);
  const squats = p.sessions.filter((/** @type {any} */ s) => /^Séance A/.test(s.name)).map((/** @type {any} */ s) => T0.get(s.blocks[1].items[0].id));
  const max = squats[0].of.kg;
  assert.ok(max > 150, `max estimé : ${max}`);
  assert.deepEqual(squats.map((/** @type {any} */ t) => t.kind), ["pourcent", "pourcent", "pourcent", "pourcent"]);
  squats.forEach((/** @type {any} */ t, /** @type {number} */ i) => assert.ok(Math.abs(t.kg - (max * [70, 77.5, 85, 60][i]) / 100) <= 1.25, `semaine ${i + 1} : ${t.kg} kg pour un max de ${max}`));
  // Et sur le papier : « 5 × 5 · 70 % du max (130 kg) ».
  const line = /** @type {any} */ (E.showLoads(w, "karim", p, p, now)).sessions[0].blocks[1].items[0];
  assert.match(sp(describeItem(line)), /^5 × 5 · 70 % du max \([\d,]+ kg\) · repos 3 min$/);
});

test("document importé en pourcentages : la relecture dit ce qui se passe si on ne sépare pas les semaines", async () => {
  const { percentWeeks } = await import("../../src/views/coach/import-review.js");
  const W = (/** @type {any} */ l) => /** @type {any} */ ({ weeks: [2], deload: [], items: { x: { 2: l } } });
  assert.equal(percentWeeks(W({ pct: 80, text: "80 %" })), true);
  assert.equal(percentWeeks(W({ kg: 80, text: "80 kg" })), false);
});
