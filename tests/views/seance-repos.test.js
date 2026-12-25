// @ts-check
// La série et le repos, vus par une débutante essoufflée : un seul gros bouton, qui dit toujours la même chose.
// EL1-04 : le bouton d'une série dit « Série faite », jamais « Valider sans poids » (lu comme un choix de poids).
// EL1-05 : pendant le repos, le temps, « Facile / Correct / Dur » et « Reprendre : série 2 ». Vu en vrai : seize choses à toucher, et le
// gros bouton « Valider avec 4 kg » notait déjà la série 2.
// EL1-12 : « série » et « répétition » s'expliquent sur la toute première série, une fois.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { store } from "../../src/lib/store.js";
import * as E from "../../src/engine/index.js";
import { addDays } from "../../src/lib/dates.js";
import { closeReal, openReal, state } from "../lib/vrais-mondes.js";
import { A, clean, line, only, open, running, SS } from "../lib/seance-ouverte.js";

const g = /** @type {any} */ (globalThis), clock = Date.now;
/** L'heure du téléphone avance de `s` secondes. @param {number} s */
const later = s => { const t = Date.now() + s * 1000; Date.now = () => t; };
before(async () => { await openReal(); g.requestAnimationFrame = () => 0; state("ok"); });
after(() => { Date.now = clock; closeReal(); delete g.requestAnimationFrame; delete g.localStorage; });

/** Séries notées dans la séance en cours. */
const noted = () => /** @type {any} */ (E.todayFor(store.get(), "julie", Date.now())).log.sets.length;
/** Tout ce qui se touche dans la séance, sans l'en-tête (toujours là) ni le plan (à droite, sur ordinateur). @param {ReturnType<typeof open>} v */
const touch = v => v.nodes(n => n.type === "button" && !/\bsa-plan-row\b/.test(String(n.props.class || ""))).map(n => clean(String(n.props["aria-label"] || n.text)))
  .filter(t => !/^(?:Quitter|J'ai mal|Autres actions|Plan de la séance : .*|Terminer \(j'ai fini\)|Arrêter là)$/.test(t));
/** @param {any[]} blocks @param {string} [level] */
const begin = async (blocks, level) => { Date.now = clock; await store.init(running(blocks, level)); return open(); };
const goblet = { ...A, items: [line("i1", "squat-goblet", "Squat goblet", { sets: 2 })] };
const machine = { id: "bb", type: "series", items: [line("i2", "tirage-horizontal", "Tirage horizontal", { sets: 2 })] };
const plank = { id: "bc", type: "series", items: [line("i3", "gainage-planche", "Gainage", { sets: 2, reps: undefined, sec: 20 })] };

test("EL1-04 : une série se note toujours par « Série faite » : premier poids à choisir, machine sans poids noté, durée, valeur changée", async () => {
  for (const [b, name] of /** @type {[any, string][]} */ ([[goblet, "haltère"], [machine, "machine"], [plank, "durée"], [SS, "superset"]])) for (const level of ["essentiel", "complet", "expert"]) {
    const v = await begin([b], level);
    assert.equal(only(v, `${name}, ${level}`).label, "Série faite");
    const how = v.nodes(n => n.type === "button" && clean(n.text) === "Modifier");
    if (how.length) await v.tap("Modifier");
    const plus = v.nodes(n => n.type === "button" && /^Augmenter|^Plus|^Ajouter/.test(clean(String(n.props["aria-label"] || ""))));
    if (plus.length) await v.act(() => plus[0].props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {}, detail: 1 }));
    assert.equal(only(v, `${name}, ${level}, valeur changée`).label, "Série faite");
    assert.doesNotMatch(v.text(), /Valider/);
  }
  const v = await begin([goblet]);
  await v.tap("4 kg");
  assert.equal(only(v, "4 kg choisis").label, "Série faite");
  await only(v, "4 kg choisis").go();
  assert.equal(/** @type {any} */ (E.todayFor(store.get(), "julie", Date.now())).log.sets[0].kg, 4, "le poids choisi est noté");
});

test("EL1-05 : pendant le repos, le temps, le ressenti et un seul bouton, qui ne note rien", async () => {
  const v = await begin([goblet]);
  await v.tap("4 kg");
  await only(v, "série 1").go();
  assert.equal(noted(), 1);
  assert.match(v.text(), /Repos 1:00/);
  assert.match(v.text(), /Ensuite : série 2 sur 2 10 répétitions à 4 kg/, "la suite s'annonce, avec le poids choisi");
  assert.deepEqual(touch(v), ["Comment faire : Squat goblet", "Série 1 : 10 répétitions à 4 kg. Modifier", "Facile", "Correct", "Dur", "Reprendre : série 2"]);
  assert.doesNotMatch(v.text(), /\+15 s|Passer |Masquer|Première fois|Sans poids|Série faite/);
  await v.tap("Correct");
  assert.equal(/** @type {any} */ (E.todayFor(store.get(), "julie", Date.now())).log.sets[0].feel, "correct");
  await only(v, "repos").go();
  assert.equal(noted(), 1, "reprendre ne note rien");
  assert.equal(only(v, "repos fini").label, "Série faite");
  assert.doesNotMatch(v.text(), /Repos 0:/);
  await only(v, "série 2").go();
  assert.equal(noted(), 2);
});

test("EL1-05 : le repos finit tout seul ; un doigt parti au même instant ne note pas une série", async () => {
  const v = await begin([goblet]);
  await only(v, "série 1").go();
  later(61);
  await v.tick();
  assert.match(v.text(), /C'est reparti : série 2/);
  assert.equal(only(v, "fini").label, "Série faite");
  await only(v, "le doigt déjà parti").go();
  assert.equal(noted(), 1);
  later(1);
  await only(v, "la vraie série 2").go();
  assert.equal(noted(), 2);
});

test("EL1-05 : superset (« Reprendre : tour 2 »), et l'exercice d'après (« Commencer : série 1 »)", async () => {
  let v = await begin([SS, plank]);
  await only(v, "A du tour 1").go();
  assert.equal(only(v, "pas de repos dans un tour").label, "Série faite");
  await only(v, "B du tour 1").go();
  assert.equal(only(v, "repos du tour").label, "Reprendre : tour 2");
  assert.match(v.text(), /Ensuite : tour 2 sur 2/);
  v = await begin([A, plank]);
  await only(v, "seule série").go();
  assert.equal(only(v, "fini, au repos").label, "Suivant : Gainage");
  assert.match(v.text(), /Repos 1:00/);
  await only(v, "au suivant").go();
  assert.equal(only(v, "gainage, encore au repos").label, "Commencer : série 1");
  await only(v, "on y va").go();
  assert.equal(only(v, "gainage").label, "Série faite");
  assert.equal(noted(), 1);
});

test("EL1-05 : hors niveau Essentiel, la charge se règle en soufflant, et « 15 secondes de repos en plus » est dans « ⋯ »", async () => {
  const v = await begin([goblet], "complet");
  await only(v, "série 1").go();
  assert.equal(only(v, "repos").label, "Reprendre : série 2");
  await v.tap("Autres actions");
  await v.tap("15 secondes de repos en plus");
  assert.match(v.text(), /Repos 1:15/);
  await v.tap("Modifier");
  assert.match(v.text(), /Répétitions/);
  assert.equal(only(v, "réglée au repos").label, "Reprendre : série 2");
  assert.equal(noted(), 1);
});

test("EL1-12 : « série » et « répétition » en une phrase, sur la toute première série, une seule fois", async () => {
  const said = /10 répétitions, c'est une série/;
  const v = await begin([goblet, machine]);
  assert.match(v.text(), said);
  await only(v, "série 1").go();
  assert.doesNotMatch(v.text(), said);
  await only(v, "repos").go();
  assert.doesNotMatch(v.text(), said);
  // Une durée se dit en durée.
  assert.match((await begin([plank])).text(), /Tiens 20 secondes : c'est une série/);
  // Qui a déjà fait une séance, ou choisi un autre niveau : rien.
  assert.doesNotMatch((await begin([goblet], "complet")).text(), said);
  const w = running([goblet]), y = addDays(/** @type {any} */ (E.todayFor(w, "julie", Date.now())).date, -3);
  const old = { id: "vieux", sessionId: "sA", name: "Séance A", status: "fait", startedAt: Date.now() - 3 * 86400000, endedAt: Date.now() - 3 * 86400000 + 1800000, sets: [{ itemId: "i1", exerciseId: "squat-goblet", set: 1, reps: 10, at: Date.now() - 3 * 86400000 }] };
  await store.init(/** @type {any} */ ({ ...w, days: { julie: { ...w.days.julie, [y]: { sessions: [old] } } } }));
  assert.doesNotMatch(open().text(), said);
});
