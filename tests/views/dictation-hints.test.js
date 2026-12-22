// @ts-check
/**
 * Dictée : ce que l'app a compris sans pouvoir le noter (src/views/student/dictation-hints.js) : quelles cartes restent, ce qu'elles
 * disent, la relecture de l'IA. Sur la démo : « Séance B » prévue aujourd'hui (lundi), Léa coach.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt, addDays } from "../../src/lib/dates.js";
import { localDictee } from "../../src/ai/fallback.js";
import { dicteeCtx } from "../../src/views/student/dictation-ctx.js";
import { splitDays, joinReads } from "../../src/views/student/dictation-days.js";
import { spellNone, wasPain } from "../../src/views/student/dictation-text.js";
import { hintsOf, hintSaid, checkAI } from "../../src/views/student/dictation-hints.js";

const TODAY = "2026-12-21", NOW = tsAt(TODAY, 9, 30, "Europe/Paris");
const O = { today: TODAY, from: addDays(TODAY, -E.BACK_DAYS), hour: 9, coachName: "Léa" };
const W = /** @type {any} */ (simulate({ now: NOW, seed: DEMO_SEED }));
/** @param {string} id @param {any} [w] */
const of = (id, w = W) => E.clientOf(w, id);
/** Ce que la lecture du téléphone rend, comme dans l'aperçu. @param {string} text @param {any} [w] @param {string} [id] */
const read = (text, w = W, id = "julie") => { const r = localDictee(text, /** @type {any} */ (dicteeCtx(w, id, NOW, TODAY))); return { ...r, rejected: r.rejected || [] }; };
/** Les cartes, en mots. @param {string} text @param {{ w?: any, id?: string, coach?: string }} [o] */
const cards = (text, { w = W, id = "julie", coach = "Léa" } = {}) => { const r = read(text, w, id); return hintsOf(r).map(h => ({ kind: h.hint.kind, ...hintSaid(h, { w, me: of(id, w), coach, today: TODAY, now: NOW, actions: r.actions, base: "#/eleve" }) })); };
/** Espaces insécables lus comme des espaces. @param {string} s */
const flat = s => s.replace(/[\u00a0\u202f]/g, " ");

test("chaque phrase de débutante a sa carte, avec le bouton qui y mène", () => {
  const [done] = cards("j'ai fini");
  assert.equal(flat(done.title), "Ta séance d'aujourd'hui est faite ?");
  assert.equal(done.ask, true, "« Oui, la noter faite »");
  const [hard] = cards("j'arrive pas à faire les pompes");
  assert.equal(flat(hard.title), "Pompes : trop dur pour l'instant ?");
  assert.match(hard.text, /« Remplacer », puis « Trop difficile »/);
  const [ask] = cards("c'est quoi un hip thrust");
  assert.equal(ask.go && ask.go.to, "#/eleve/assistant?q=C'est%20quoi%20un%20hip%20thrust", "la question part déjà écrite");
  assert.equal(ask.ring, "Demander à Léa");
  assert.match(cards("je sais pas quoi dire")[0].text, /« séance faite »/);
  assert.equal(flat(cards("j'ai mangé")[0].title), "Tu as mangé quoi ?");
});

test("une peur, un coup de mou : jamais « c'est normal », et rien à côté d'une vraie carte de santé", () => {
  for (const t of ["j'ai peur", "j'ai peur de me faire mal", "j'ai pas envie", "je suis nulle"]) {
    const [c] = cards(t);
    assert.ok(c && c.tell, t);
    assert.doesNotMatch(`${c.title} ${c.text}`, /normal/, t);
  }
  const r = read("j'ai pas envie");
  assert.equal(hintsOf({ ...r, heard: { kind: "larmes" } }).length, 0, "à côté du 3114, pas de « ça arrive à tout le monde »");
  assert.equal(hintsOf({ ...r, heard: null }).length, 1);
});

test("un exercice sans son chiffre : une question, et sa réponse d'un toucher", () => {
  const [bike] = cards("j'ai fait du vélo");
  assert.equal(flat(bike.title), "Vélo : combien de temps ?");
  assert.deepEqual((bike.picks || []).map(p => [flat(p.label), p.patch.sec]), [["15 min", 900], ["20 min", 1200], ["30 min", 1800], ["45 min", 2700], ["1 h", 3600]]);
  const [yoga] = cards("cours de yoga");
  assert.equal(flat(yoga.title), "Yoga : combien de temps ?");
  // Un exercice de la séance du jour : « comme prévu », avec SA charge et SES répétitions, jamais celles d'un autre.
  const it = E.todayFor(W, "julie", NOW).items.find((/** @type {any} */ i) => i.exerciseId === "presse-cuisses");
  const [press] = cards("j'ai fait la presse à cuisses");
  assert.equal(press.picks && press.picks.length, 1);
  assert.deepEqual(press.picks && press.picks[0].patch, { sets: it.sets.length, reps: it.target.reps, kg: it.target.kg });
  // Hors de la séance du jour : rien de « prévu », et rien d'écrit d'avance.
  const [squat] = cards("squat 80 kilos");
  assert.equal(flat(squat.title), "Squat barre à 80 kg : combien ?");
  assert.equal(squat.picks, undefined);
  assert.equal(squat.fill && squat.fill.start.reps, undefined);
  assert.equal(squat.fill && squat.fill.start.kg, 80);
});

test("la réponse donnée, sa carte s'en va ; celle d'un autre jour reste", () => {
  const r = read("j'ai fait du vélo, 68 kg");
  assert.deepEqual(hintsOf(r).map(h => h.hint.kind).sort(), ["combien"], "« 68 kg » à côté d'un exercice nommé : pas une pesée");
  assert.equal(hintsOf({ ...r, actions: [{ type: "serie", exercise: "Vélo", exerciseId: "velo", sec: 1800 }] }).length, 0);
  const w = read("je suis allée à la salle, squat 3x8 à 40 kg");
  assert.deepEqual(hintsOf(w).map(h => h.hint.kind), [], "les séries disent déjà la séance");
  const day = { date: addDays(TODAY, -1), sure: true, options: [] };
  const late = { rejected: [{ hint: { kind: "poids", kg: 68 }, raw: { text: "68 kg" }, day }], actions: [{ type: "poids", kg: 68, day: { date: TODAY, sure: true, options: [] } }] };
  assert.equal(hintsOf(late).length, 1);
});

test("séance pas faite, ou à venir : ce que prévoient les règles, jamais un reproche", () => {
  const [missed] = cards("j'ai pas fait ma séance");
  assert.equal(missed.title, "Pas de souci, rien à noter.");
  assert.ok(missed.move, "la mettre un autre jour");
  const [next] = cards("je pourrai pas faire ma séance mercredi");
  assert.match(flat(next.title), /^Ta séance de mercredi peut changer de jour\.$/);
  assert.equal(next.move && next.move.date, "2026-12-23");
  // Le jour à venir n'est pas un jour à noter.
  assert.equal(splitDays("je pourrai pas faire ma séance demain", O).plain, true);
});

test("ses règles : la carte mène à « Mon cycle » et ne propose jamais de les dire au coach", () => {
  for (const t of ["j'ai mes règles", "j'ai mes règles depuis hier"]) {
    const [c] = cards(t);
    assert.equal(c.kind, "regles");
    assert.ok(!c.tell && !c.move, t);
    assert.equal(c.go && c.go.to, "#/eleve/cycle");
  }
});

test("la lecture de l'IA est relue : un but pas atteint, « plus mal », et un message qui parlerait des règles", () => {
  const local = (/** @type {string} */ t) => read(t).rejected;
  const steps = checkAI([{ type: "habitude", id: "Boire 1,5 L d'eau", done: true }], local("j'ai bu un litre d'eau"));
  assert.deepEqual(steps.actions, [], "un litre n'est pas 1,5 L");
  assert.deepEqual(steps.hints.map(h => h.hint.kind), ["objectif"]);
  const pain = checkAI([{ type: "forme", sleep: 3, pain: { zone: "genou", score: 0 } }], local("bien dormi, j'ai plus mal au genou"));
  assert.deepEqual(pain.actions, [{ type: "forme", sleep: 3 }], "la nuit reste, la douleur se demande");
  const told = checkAI([{ type: "note_coach", text: "J'ai mes règles. J'ai couru 5 km." }], local("j'ai mes règles, j'ai couru 5 km"));
  assert.deepEqual(told.actions, [{ type: "note_coach", text: "J'ai couru 5 km." }]);
  assert.deepEqual(checkAI([{ type: "note_coach", text: "J'ai mes règles." }], local("j'ai mes règles")).actions, []);
});

test("« aucune douleur » s'écrit zone par zone quand une douleur est notée aujourd'hui, et dit ce qu'elle était", () => {
  const hurt = E.reportPain(W, { clientId: "julie", zone: "genou", score: 6 }, NOW);
  assert.notEqual(hurt, W);
  const r = read("aucune douleur", hurt), lines = spellNone(hurt, "julie", r.actions[0], r.actions, TODAY);
  const knee = lines.find(a => a.type === "forme" && a.pain && a.pain.zone === "genou");
  assert.ok(knee && knee.pain.score === 0, JSON.stringify(lines));
  assert.match(flat(wasPain(hurt, "julie", knee, TODAY)), /^Notée 6\/10 aujourd'hui$/);
  assert.equal(wasPain(hurt, "julie", { type: "forme", pain: { zone: "epaule", score: 0 } }, TODAY), "", "rien n'était noté à l'épaule");
});

test("plusieurs jours : la carte garde le jour de ses mots", () => {
  const text = "hier j'ai fait du vélo, aujourd'hui bien dormi", { parts } = splitDays(text, O);
  const reads = parts.map(p => { const r = localDictee(p.text, /** @type {any} */ (dicteeCtx(W, "julie", NOW, p.date))); return { ...r, rejected: r.rejected || [], ai: false }; });
  const all = joinReads(text, /** @type {any} */ (dicteeCtx(W, "julie", NOW, TODAY)), parts, /** @type {any} */ (reads), false);
  const [h] = hintsOf(/** @type {any} */ (all));
  assert.equal(h && h.hint.kind, "combien");
  assert.equal(h && h.day && h.day.date, addDays(TODAY, -1), "la durée ira à hier");
});
