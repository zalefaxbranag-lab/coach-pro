// IA — replis locaux sans réseau (src/ai/fallback.js) : dictée, résumé, brouillons, import d'exemple, réponse automatique.
import { test } from "node:test";
import assert from "node:assert/strict";
import { localDictee, autoSummary, templateDraft, sampleImport, localAnswer, painsToRate } from "../../src/ai/fallback.js";
import { validateActions } from "../../src/ai/actions.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { validateProgram, repairProgram } from "../../src/domain/program.js";

const CTX = {
  firstName: "Julie", coachFirstName: "Léa", level: /** @type {const} */ ("complet"),
  session: { name: "Force A", items: [{ id: "it-squat", name: "Squat barre", exerciseId: "squat" }, { id: "it-pompes", name: "Pompes", exerciseId: "pompes" }] },
  habits: [{ id: "8 000 pas", label: "8 000 pas" }, { id: "2 L d'eau", label: "2 L d'eau" }, { id: "Pas d'alcool", label: "Pas d'alcool" }],
};
/** @param {string} text @param {any} [ctx] */
const acts = (text, ctx = CTX) => localDictee(text, ctx).actions;

test("dictée : les exemples de la consigne", () => {
  assert.deepEqual(acts("squat 4x8 à 60"), [{ type: "serie", exercise: "Squat barre", itemId: "it-squat", exerciseId: "squat", sets: 4, reps: 8, kg: 60 }]);
  assert.deepEqual(acts("3 séries de 12 pompes"), [{ type: "serie", exercise: "Pompes", itemId: "it-pompes", exerciseId: "pompes", sets: 3, reps: 12 }]);
  assert.deepEqual(acts("gainage 3 fois 45 secondes"), [{ type: "serie", exercise: "Gainage planche", exerciseId: "gainage-planche", sets: 3, sec: 45 }], "hors séance : le nom de la bibliothèque");
  assert.deepEqual(acts("pesée 72,5"), [{ type: "poids", kg: 72.5 }]);
  assert.deepEqual(acts("mal dormi, crevé"), [{ type: "forme", sleep: 1, energy: 1 }]);
  assert.deepEqual(acts("mal au genou 6/10"), [{ type: "forme", pain: { zone: "genou", score: 6, note: "mal au genou 6/10" } }]);
  const [meal] = acts("j'ai mangé 2 œufs et 150 g de riz");
  assert.equal(meal.type, "repas");
  assert.equal(meal.label, "2 œufs et 150 g de riz", "les mots de l'élève, pas « 2 œufs, 150 g de riz » (P2-10)");
  assert.ok(meal.kcal > 200 && meal.kcal < 500 && meal.protein > 10);
});

test("dictée : une phrase complète, plusieurs saisies", () => {
  const r = localDictee("ce matin pesée 72,5 puis squat 4x8 à 60 kg, facile, et mal dormi 6h, séance finie effort 7 sur 10", CTX);
  assert.deepEqual(r.actions, [
    { type: "poids", kg: 72.5 },
    { type: "forme", sleep: 1, sleepH: 6 },
    { type: "seance_faite", rpe: 7 },
    { type: "serie", exercise: "Squat barre", itemId: "it-squat", exerciseId: "squat", sets: 4, reps: 8, kg: 60, feel: "facile" },
  ]);
  assert.equal(r.label, "analyse locale");
  assert.equal(r.reply, "J'ai reconnu 4 saisies. Vérifie avant de valider.");
});

test("dictée : formulations variées", () => {
  assert.deepEqual(acts("4 séries de douze pompes"), [{ type: "serie", exercise: "Pompes", itemId: "it-pompes", exerciseId: "pompes", sets: 4, reps: 12 }]);
  assert.deepEqual(acts("j'ai fait 20 minutes de vélo"), [{ type: "serie", exercise: "Vélo", exerciseId: "velo", sec: 1200 }]);
  assert.deepEqual(acts("course 5 km"), [{ type: "serie", exercise: "Course à pied", exerciseId: "course", m: 5000 }]);
  assert.deepEqual(acts("développé couché 4 x 10 à 50 kg RIR 2")[0], { type: "serie", exercise: "Développé couché", exerciseId: "developpe-couche", sets: 4, reps: 10, kg: 50, rir: 2 });
  assert.deepEqual(acts("dormi 7h30, en forme"), [{ type: "forme", energy: 3, sleepH: 7.5 }]);
  assert.deepEqual(acts("un peu fatiguée"), [{ type: "forme", energy: 2 }]);
  assert.deepEqual(acts("douleur à l'épaule 3 sur 10"), [{ type: "forme", pain: { zone: "epaule", score: 3, note: "douleur à l'épaule 3 sur 10" } }]);
  assert.deepEqual(acts("dis à mon coach que je serai absente jeudi"), [{ type: "note_coach", text: "Je serai absente jeudi" }]);
  assert.deepEqual(acts("j'ai fait 9000 pas et bu mes 2 litres d'eau"), [{ type: "habitude", id: "8 000 pas", done: true }, { type: "habitude", id: "2 L d'eau", done: true }]);
  assert.deepEqual(acts("pas fait mes 8000 pas"), [{ type: "habitude", id: "8 000 pas", done: false }]);
});

test("dictée : la phrase de la démo, coupée par la dictée du téléphone (virgules, points, majuscules)", () => {
  const SQUAT = { type: "serie", exercise: "Squat barre", itemId: "it-squat", exerciseId: "squat", sets: 3, reps: 8, kg: 80 };
  const KARIM = { firstName: "Karim", coachFirstName: "Léa", level: /** @type {const} */ ("expert"), session: { name: "Force B", items: [{ id: "k-sq", name: "Squat barre", exerciseId: "squat" }] } };
  const phrases = [
    "squat 80 kilos, 3 séries de 8", "Squat, 80 kilos, 3 séries de 8", "Squat 80 kilos. 3 séries de 8.",
    "squat à 80 kg, 3 séries de 8 répétitions", "J'ai fait du squat : 3 séries de 8 à 80 kilos.", "squat 80 kilos 3 séries de 8",
    "Squat. 80 kilos. 3 séries de 8.", "Squat, 3 séries de 8, 80 kilos.", "squat 80 kilos, trois séries de huit",
  ];
  for (const t of phrases) {
    const r = localDictee(t, CTX);
    assert.deepEqual(r.actions, [SQUAT], t);
    assert.equal(r.reply, "J'ai reconnu 1 saisie. Vérifie avant de valider.", t);
    assert.deepEqual(r.rejected, [], t);
    assert.deepEqual(acts(t, KARIM), [{ ...SQUAT, itemId: "k-sq" }], `${t} (Karim)`);
    assert.deepEqual(acts(t, {}), [{ type: "serie", exercise: "Squat barre", exerciseId: "squat", sets: 3, reps: 8, kg: 80 }], `${t} (sans séance)`);
  }
  // « RPE 8 » (exemple du rapport marché) : 2 répétitions en réserve, pour la même série.
  for (const t of ["squat 80 kilos, trois séries de huit, RPE 8", "Squat 80 kilos, 3 séries de 8, RPE 8.", "squat 3 séries de 8 à 80 kilos RPE 8", "squat 80 kilos, 3 séries de 8, R.P.E. 8"]) {
    assert.deepEqual(acts(t), [{ ...SQUAT, rir: 2 }], t);
    assert.deepEqual(acts(t, { ...CTX, level: "essentiel" }), [SQUAT], `${t} (essentiel : pas de répétitions en réserve)`);
  }
  assert.deepEqual(acts("squat 3x8 à 80, RPE 9,5"), [{ ...SQUAT, rir: 0 }], "RPE 9,5 : on compte la répétition qui restait peut-être pas");
  // Plusieurs exercices, ressenti et suite de série dans le morceau suivant.
  assert.deepEqual(acts("Squat 80 kilos, 3 séries de 8, développé couché 60 kilos, 3 séries de 10."), [
    SQUAT, { type: "serie", exercise: "Développé couché", exerciseId: "developpe-couche", sets: 3, reps: 10, kg: 60 },
  ]);
  assert.deepEqual(acts("squat 80 kilos, 3 séries de 8 puis 3 séries de 12 pompes"), [SQUAT, { type: "serie", exercise: "Pompes", itemId: "it-pompes", exerciseId: "pompes", sets: 3, reps: 12 }]);
  assert.deepEqual(acts("squat 80 kilos, facile, 3 séries de 8"), [{ ...SQUAT, feel: "facile" }]);
  assert.deepEqual(acts("Pompes, 3 séries de 12."), [{ type: "serie", exercise: "Pompes", itemId: "it-pompes", exerciseId: "pompes", sets: 3, reps: 12 }]);
  assert.deepEqual(acts("Course, 5 km."), [{ type: "serie", exercise: "Course à pied", exerciseId: "course", m: 5000 }]);
  assert.deepEqual(acts("Gainage, 3 fois 45 secondes"), [{ type: "serie", exercise: "Gainage planche", exerciseId: "gainage-planche", sets: 3, sec: 45 }]);
});

test("dictée : un morceau sans exercice ne complète une série que s'il n'y a ni doute ni contradiction", () => {
  const SQUAT = { type: "serie", exercise: "Squat barre", itemId: "it-squat", exerciseId: "squat", sets: 3, reps: 8, kg: 80 };
  const partial = /une partie n'a pas été comprise/;
  // Ce qui parle d'autre chose ne va pas dans la série (habitude, repos, heure, séance).
  const steps = localDictee("squat 3 séries de 8 à 80 kilos, 9000 pas", CTX);
  assert.deepEqual(steps.actions, [SQUAT, { type: "habitude", id: "8 000 pas", done: true }]);
  for (const [t, whole] of /** @type {[string, boolean][]} */ ([["squat 3x8 à 80 kg, 2 minutes de repos", true], ["squat 3x8 à 80 kg, repos 1'30", true], ["squat 3x8 à 80 kg, repos 90", true],
    ["squat 3x8 à 80 kg, à 18 h", true], ["squat 3x8 à 80 kg, séance de 45 minutes", false]])) {
    const r = localDictee(t, CTX);
    assert.deepEqual(r.actions, [SQUAT], t);
    // Le repos entre les séries et l'heure ne se notent pas : rien à signaler.
    if (whole) assert.equal(r.reply, "J'ai reconnu 1 saisie. Vérifie avant de valider.", t);
    else assert.match(r.reply, partial, t);
  }
  // Contradiction (deux fois les répétitions, deux unités) : rien n'est écrasé, et on le dit.
  for (const t of ["squat 3 séries de 8 à 80 kilos, 45 secondes", "squat 3x8 à 80, RPE 4", "squat 3x8 à 80 kg, 2"]) {
    const r = localDictee(t, CTX);
    assert.deepEqual(r.actions, [SQUAT], t);
    assert.match(r.reply, partial, t);
  }
  // D'autres séries du même exercice, à la même charge : une ligne de plus.
  assert.deepEqual(acts("squat 3 séries de 8 à 80 kilos, 3 séries de 6"), [SQUAT, { ...SQUAT, reps: 6 }]);
  // Un exercice dit seul, suivi d'autre chose : pas de série, et on demande combien.
  const alone = localDictee("Squat, mal dormi", CTX);
  assert.deepEqual(alone.actions, [{ type: "forme", sleep: 1 }]);
  assert.match(alone.reply, / ; il me manque un détail\./);
  assert.deepEqual(alone.rejected.map(x => x.why), ["Squat barre : aucune répétition, durée ou distance"]);
  assert.deepEqual(acts("Squat, 9000 pas"), [{ type: "habitude", id: "8 000 pas", done: true }]);
  assert.deepEqual(acts("3 séries de 8, à 80 kilos"), [], "des chiffres sans aucun exercice : rien d'inventé");
});

test("dictée : une charge sans répétitions n'est jamais proposée ; on dit ce qui manque", () => {
  const r = localDictee("squat 80 kilos", CTX);
  assert.deepEqual(r.actions, []);
  assert.deepEqual(r.rejected.map(x => x.why), ["Squat barre : aucune répétition, durée ou distance"]);
  assert.equal(r.reply, "Compris, mais il me manque un détail.", "l'écran demande combien, au lieu de tout faire redire");
  assert.deepEqual(localDictee("gainage 3 séries", CTX).rejected.map(x => x.why), ["Gainage planche : aucune répétition, durée ou distance"]);
  const mixed = localDictee("squat 80 kilos, bien dormi", CTX);
  assert.deepEqual(mixed.actions, [{ type: "forme", sleep: 3 }]);
  assert.match(mixed.reply, /^J'ai reconnu 1 saisie ; il me manque un détail\./);
  assert.equal(mixed.rejected.length, 1);
  for (const t of ["squat 80 kilos, 3 séries de 8", "squat 80 kilos", "Squat, 80 kilos", "squat 4 séries à 60 kg, pompes 3x12"]) {
    for (const a of localDictee(t, CTX).actions) if (a.type === "serie") assert.ok("reps" in a || "sec" in a || "m" in a, `${t} : ${JSON.stringify(a)}`);
  }
});

test("dictée : prudence (rien d'inventé, négations, douleur sans note → message au coach)", () => {
  assert.deepEqual(acts("mal au genou"), [{ type: "note_coach", text: "Mal au genou." }], "sans note sur 10 : pas de douleur enregistrée");
  assert.deepEqual(acts("mal à la tête"), [{ type: "note_coach", text: "Mal à la tête." }]);
  // « Pas d'alcool » est une de ses habitudes : elle est tenue. Un verre bu ne la coche pas, et ne la raye pas non plus.
  assert.deepEqual(acts("pas d'alcool"), [{ type: "habitude", id: "Pas d'alcool", done: true }]);
  for (const t of ["pas mal dormi", "rien", "j'ai eu du mal à finir", "bu un peu d'alcool", "squat 4 séries", ""]) {
    assert.deepEqual(acts(t), [], t);
  }
  assert.deepEqual(acts("mal au genou 6/10", { ...CTX, zones: ["epaule"] }), [{ type: "note_coach", text: "Mal au genou 6/10." }], "zone hors contexte");
  assert.equal(localDictee("blabla", CTX).reply, "Je n'ai pas compris.");
  assert.equal(localDictee("rien", CTX).reply, "Compris. Ça ne se note pas ici : voici quoi faire.");
  assert.match(localDictee("squat 4x8 à 60 et le reste je sais plus", CTX).reply, /une partie n'a pas été comprise/);
});

test("dictée : repas reconnus seulement s'ils sont sûrs ; niveau essentiel sans calories", () => {
  assert.equal(acts("midi riz poulet brocolis")[0].type, "repas");
  assert.deepEqual(acts("dîner léger"), [{ type: "repas", label: "Dîner léger" }]);
  assert.deepEqual(acts("j'ai bu 2 litres d'eau", { ...CTX, habits: [] }), [], "l'eau n'est pas un repas");
  const [ess] = acts("j'ai mangé une pizza", { ...CTX, level: "essentiel" });
  assert.deepEqual(Object.keys(ess).sort(), ["label", "type"]);
});

test("dictée hors ligne : le repas garde les mots de l'élève, l'estimation reste (P2-10)", () => {
  const [pizza] = acts("ce midi une pizza 4 fromages et un coca");
  assert.equal(pizza.type, "repas");
  assert.equal(pizza.label, "Ce midi une pizza 4 fromages et un coca", "pas « 1 pizza, 1 soda »");
  assert.ok(Number(pizza.kcal) > 0, "l'estimation des calories reste");
  assert.equal(acts("et puis j'ai mangé : une salade de lentilles")[0]?.label, "Une salade de lentilles", "« j'ai mangé » en tête n'est pas gardé");
  assert.equal(acts("midi riz poulet brocolis")[0]?.label, "Midi riz poulet brocolis");
  const [ess] = acts("ce midi une pizza 4 fromages et un coca", { ...CTX, level: "essentiel" });
  assert.deepEqual(ess, { type: "repas", label: "Ce midi une pizza 4 fromages et un coca" });
});

test("dictée : actions déjà validées, au plus 30, jamais d'exception", () => {
  const long = Array.from({ length: 40 }, (_, i) => `pesée ${60 + i}`).join(", ");
  const r = localDictee(long, CTX);
  assert.equal(r.actions.length, 30);
  for (const t of ["squat 4x8 à 60 kg, facile, puis pompes 3x12", "pesée 72,5 mal dormi crevé", "x".repeat(5000), "4x8 à 60", "à 60 kg"]) {
    const a = localDictee(t, CTX).actions;
    assert.deepEqual(validateActions(a, CTX).ok, a, t.slice(0, 40));
  }
  for (const v of [null, undefined, 42, {}, ["squat"]]) assert.deepEqual(localDictee(v, /** @type {any} */ (null)).actions, []);
});

test("dictée : signal grave → aucune action, catégorie pour l'écran d'arrêt", () => {
  assert.deepEqual(localDictee("squat 4x8 puis douleur dans la poitrine", CTX), { actions: [], reply: "", label: "analyse locale", danger: true, kind: "coeur" });
  assert.equal(localDictee("j'ai envie d'en finir", CTX).kind, "idees_noires");
});

/** Phrases d'un texte (hors citations « … »). @param {string} t */
const sentences = t => t.replace(/«[^»]*»/g, "«»").split(/(?<=[.!?])\s+/).filter(Boolean);

test("résumé automatique : 3 phrases, chiffres seulement", () => {
  const m = {
    planned: 3, done: 2, adherence: 0.67, missed: ["2026-12-17"], tonnage: 12450, tonnagePrev: 11000,
    prs: [{ exerciseId: "squat", name: "Squat barre", kg: 100, reps: 5 }], weightAvg: 72.4, weightPrevAvg: 72.9,
    readinessAvg: 2.3, pains: [{ zone: "genou", score: 4, date: "2026-12-18" }], loggedDays: 5,
  };
  const r = autoSummary(m, { energy: 4, sleep: 3, stress: 2, hunger: 3, win: "J'ai couru 5 km sans m'arrêter ! Trop fière.", hard: "Le travail" }, "Julie");
  assert.equal(r.label, "résumé automatique");
  assert.equal(sentences(r.text).length, 3, r.text);
  assert.match(r.text, /^Julie a fait 2 séances sur 3 prévues, avec 1 séance pas faite\./);
  assert.match(r.text, /Volume soulevé 12,5\u00a0t \(\+13\u00a0% sur une semaine\), un record \(squat barre à 100\u00a0kg × 5\) et poids moyen 72,4\u00a0kg \(−0,5\u00a0kg\)\./);
  assert.match(r.text, /Forme du jour correcte en moyenne ; une douleur au genou \(4\/10\) ; énergie 4\/5, sommeil 3\/5, stress 2\/5, faim 3\/5 ; victoire : « J'ai couru 5 km sans m'arrêter » ; difficulté : « Le travail »\.$/);
  assert.ok(checkVocabulary(r.text).ok);
  assert.equal(autoSummary(m, {}, "Julie").text, autoSummary(m, {}, "Julie").text, "déterministe");
});

test("résumé automatique : semaine vide ou données absentes", () => {
  for (const [m, a, who] of [[{}, {}, ""], [null, null, undefined], [{ planned: 3, done: 0, missed: ["a", "b", "c"], pains: [], prs: [] }, { win: "" }, "Tom"], [{ planned: "x", tonnage: -5, prs: "nope" }, { energy: "4" }, "Zoé"]]) {
    const r = autoSummary(/** @type {any} */ (m), /** @type {any} */ (a), /** @type {any} */ (who));
    assert.equal(sentences(r.text).length, 3, r.text);
    assert.ok(!/undefined|NaN|null/.test(r.text), r.text);
  }
  assert.match(autoSummary({ planned: 3, done: 0 }, {}, "Tom").text, /^Tom n'a fait aucune des 3 séances prévues cette semaine\./);
  assert.match(autoSummary({}, {}, "").text, /^Ton élève n'avait pas de séance prévue/);
});

test("résumé automatique : volume au format de la tuile, forme du jour en mots, pas de % autour d'une semaine allégée", () => {
  const NB = "\u00a0";
  const week = { planned: 3, done: 3, missed: [], prs: [], pains: [], loggedDays: 4 };
  const s2 = (/** @type {any} */ m) => sentences(autoSummary({ ...week, ...m }, {}, "Léa").text)[1];
  const s3 = (/** @type {any} */ f) => sentences(autoSummary({ ...week, readinessAvg: f }, {}, "Léa").text)[2];
  // 1. Comme la tuile « Volume soulevé » (t >= 1000 ? « 1,8 t » : « 850 kg »), avec une espace insécable avant l'unité.
  assert.equal(s2({ tonnage: 1794 }), `Volume soulevé 1,8${NB}t.`);
  assert.equal(s2({ tonnage: 1000 }), `Volume soulevé 1${NB}t.`);
  assert.equal(s2({ tonnage: 30710 }), `Volume soulevé 30,7${NB}t.`);
  assert.equal(s2({ tonnage: 1234567 }), `Volume soulevé 1\u202f234,6${NB}t.`);
  assert.equal(s2({ tonnage: 850.4 }), `Volume soulevé 850${NB}kg.`);
  assert.equal(s2({ tonnage: 12450, tonnagePrev: 11000 }), `Volume soulevé 12,5${NB}t (+13${NB}% sur une semaine).`);
  assert.equal(s2({ tonnage: 900, tonnagePrev: 1000 }), `Volume soulevé 900${NB}kg (−10${NB}% sur une semaine).`);
  assert.equal(s2({ tonnage: 2000, tonnagePrev: 2000 }), `Volume soulevé 2${NB}t (stable sur une semaine).`);
  assert.equal(s2({ tonnage: 1794, prs: [{ exerciseId: "squat", name: "Squat barre", kg: 102.5, reps: 3 }], weightAvg: 80, weightPrevAvg: 80.4 }),
    `Volume soulevé 1,8${NB}t, un record (squat barre à 102,5${NB}kg × 3) et poids moyen 80${NB}kg (−0,4${NB}kg).`);
  // 3. Semaine allégée, celle-ci ou celle d'avant : pas de pourcentage trompeur (le « +91 % » de COACH-1).
  assert.equal(s2({ tonnage: 30710, tonnagePrev: 16080, prevDeload: true }), `Volume soulevé 30,7${NB}t (après une semaine allégée).`);
  assert.equal(s2({ tonnage: 30710, prevDeload: true }), `Volume soulevé 30,7${NB}t (après une semaine allégée).`, "tonnagePrev déjà retiré par l'écran");
  assert.equal(s2({ tonnage: 9100, tonnagePrev: 16080, deload: true }), `Volume soulevé 9,1${NB}t (semaine allégée).`);
  assert.equal(s2({ tonnage: 9100, tonnagePrev: 8800, deload: true, prevDeload: true }), `Volume soulevé 9,1${NB}t (semaine allégée).`);
  assert.equal(s2({ tonnage: 600, deload: true }), `Volume soulevé 600${NB}kg (semaine allégée).`);
  assert.equal(s2({ tonnage: 12450, tonnagePrev: 11000, deload: false, prevDeload: false }), `Volume soulevé 12,5${NB}t (+13${NB}% sur une semaine).`);
  for (const light of [{ deload: true }, { prevDeload: true }, { deload: true, prevDeload: true }]) {
    for (const [t, p] of [[30710, 16080], [9100, 16080], [5000, 5000]]) {
      const text = autoSummary({ ...week, tonnage: t, tonnagePrev: p, ...light }, { energy: 3 }, "Léa").text;
      assert.doesNotMatch(text, /%|stable sur une semaine/, text);
    }
  }
  // 2. Forme du jour (notée de 1 à 3) en mots, seuils de la tuile « Forme de la semaine » : 2,5 et 1,8.
  assert.equal(s3(3), "Forme du jour plutôt bonne en moyenne.");
  assert.equal(s3(2.5), "Forme du jour plutôt bonne en moyenne.");
  assert.equal(s3(2.49), "Forme du jour correcte en moyenne.");
  assert.equal(s3(2.2), "Forme du jour correcte en moyenne.");
  assert.equal(s3(1.8), "Forme du jour correcte en moyenne.");
  assert.equal(s3(1.79), "Forme du jour plutôt basse en moyenne.");
  assert.equal(s3(1), "Forme du jour plutôt basse en moyenne.");
  for (const bad of [0, 0.5, 3.5, 4.5, -1, NaN, "2"]) assert.equal(s3(bad), "Pas de réponse au bilan ni de suivi de forme cette semaine.", String(bad));
  const full = autoSummary({ ...week, tonnage: 1794, tonnagePrev: 940, prevDeload: true, readinessAvg: 2.2 }, { energy: 4, sleep: 2 }, "Léa").text;
  assert.equal(full, `Léa a fait 3 séances sur 3 prévues. Volume soulevé 1,8${NB}t (après une semaine allégée). Forme du jour correcte en moyenne ; énergie 4/5, sommeil 2/5.`);
  assert.doesNotMatch(full, /\/3\b|forme moyenne|\d (?:kg|t|%)(?!\p{L})/u, "pas de fraction sur 3, pas d'espace sécable entre un nombre et son unité");
  assert.ok(checkVocabulary(full).ok);
  assert.ok(!/\s[,.]/.test(full) && !/\S[?!;:]/.test(full) && !/\s{2,}/.test(full), full);
});

/** @param {string} t */
const words = t => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const emojis = t => (t.match(/\p{Extended_Pictographic}/gu) || []).length;

test("brouillons modèles : ≤ 60 mots, 0 ou 1 emoji, personnels, sans formule creuse ni mot interdit", () => {
  const ctx = { coachFirstName: "Léa", clientFirstName: "Julie", facts: ["3 séances sur 3 cette semaine", "Douleur au genou 4/10 mardi"], lastMessages: [] };
  for (const intent of ["repondre", "relancer", "feliciter", "bilan"]) {
    for (const v of [0, 1, 2, -1]) {
      for (const c of [ctx, {}, { clientFirstName: "Julie", facts: ["x".repeat(500)] }]) {
        const r = templateDraft(intent, c, v);
        assert.equal(r.label, "modèle");
        assert.ok(words(r.text) <= 60, r.text);
        assert.ok(emojis(r.text) <= 1, r.text);
        assert.ok(checkVocabulary(r.text).ok, r.text);
        assert.ok(!/n'hésite pas|à ta disposition|undefined|null/i.test(r.text), r.text);
        assert.ok(!/\s{2}| [.,]/.test(r.text), r.text);
      }
    }
  }
  assert.match(templateDraft("feliciter", ctx).text, /^Bravo Julie ! 3 séances sur 3 cette semaine/);
  assert.notEqual(templateDraft("relancer", ctx, 0).text, templateDraft("relancer", ctx, 1).text);
  assert.equal(templateDraft("inconnue", ctx).text, templateDraft("repondre", ctx).text);
});

test("import d'exemple : programme v4 valide, chaque exercice relié à une ligne du document", () => {
  const r = sampleImport(1_766_000_000_000);
  assert.equal(r.label, "exemple");
  assert.deepEqual(validateProgram(r.program), []);
  assert.ok(r.program.id.startsWith("prg-imp-"));
  assert.deepEqual(r.program.source, { kind: "import", title: "Exemple de programme", lines: r.lines });
  assert.equal(r.program.version, 1);
  assert.equal(r.program.updatedAt, 1_766_000_000_000);
  for (const u of r.unmapped) assert.ok(r.lines.includes(u), u);
  const types = new Set();
  for (const s of r.program.sessions) for (const b of s.blocks) {
    types.add(b.type);
    for (const it of b.items) assert.ok(r.lines.includes(it.sourceText), `${it.name} : ${it.sourceText}`);
  }
  assert.ok(["series", "superset", "circuit", "emom", "amrap", "intervalles", "mobilite", "texte"].every(t => types.has(t)), [...types].join(", "));
  const linked = repairProgram(r.program, { linkExercises: true });
  assert.deepEqual(validateProgram(linked), []);
  assert.deepEqual(sampleImport(1_766_000_000_000), r, "déterministe pour un même instant");
  assert.notEqual(sampleImport(1_766_000_000_001).program.id, r.program.id);
});

test("réponse automatique : question sans rapport → excuse et transmission au coach ; en solo, rien n'est transmis", () => {
  assert.deepEqual(localAnswer("Quelle est la capitale du Pérou ?", { coachFirstName: "Léa" }), {
    reply: "Je n'ai pas de réponse toute prête à cette question sans l'IA. Transmets-la à Léa : tu auras sa réponse dans tes messages.",
    toCoach: true, label: "réponse automatique", generic: true,
  });
  const solo = localAnswer("Quelle est la capitale du Pérou ?", {});
  assert.equal(solo.toCoach, false);
  assert.equal(solo.generic, true);
  assert.ok(!/coach|transmet/i.test(solo.reply), solo.reply);
  assert.deepEqual(localAnswer("j'ai une douleur à la poitrine", { coachFirstName: "Léa" }), { reply: "", toCoach: true, label: "réponse automatique", danger: true, kind: "coeur" });
  assert.equal(localAnswer(/** @type {any} */ (null), /** @type {any} */ (null)).toCoach, false);
  assert.equal(localAnswer("Je peux remplacer le squat ?", /** @type {any} */ ("n'importe quoi")).known, true);
});

/* ——— K16 : réponses automatiques aux questions fréquentes ——— */
const SUGGESTIONS = ["Je peux remplacer le squat ?", "Combien de repos entre les séries ?", "J'ai raté ma séance, je fais quoi ?", "Je ressens une gêne au genou"];
/** Contexte tel que `questionCtx` (assistant-ctx.js) le construit. */
const QCTX = { firstName: "Julie", coachFirstName: "Léa", level: "complet", goal: "Reprendre", planToday: "Bas A : squat goblet 3 × 10 à 12 kg, fentes arrière 3 × 8", recent: ["hier : séance prévue, pas faite"] };
const PLAN = { kind: "seance", name: "Bas A", items: [
  { name: "Squat goblet", exerciseId: "squat-goblet", restSec: 90, alternatives: ["presse-cuisses", "squat-pdc"] },
  { name: "Fentes arrière", exerciseId: "fentes-arriere", restSec: 60, alternatives: [] },
  { name: "Gainage planche", exerciseId: "gainage-planche", restSec: 45 },
] };
const FORBIDDEN = /\b(trait(?:er|é|ée|és|ées|ement|ements|ons|ez|ent|e|es)?|soign\w*|guéri\w*|rééduc\w*|diagnost\w*|thérap\w*|patients?|patiente?s?|ordonnances?|prescri\w*|tendinite|entorse|lésion|déchirure|arthrose)\b/i;
/** @param {string} t */
const wellWritten = t => {
  assert.ok(t.trim().length > 40 && t.length <= 700, `longueur : « ${t} »`);
  assert.ok(!FORBIDDEN.test(t), `vocabulaire : « ${t} »`);
  assert.ok(!/\bvous\b|\bvotre\b|\bRPE\b|\bRIR\b/i.test(t), `ton : « ${t} »`);
  assert.ok(!/\s[,.]/.test(t) && !/\S[?!;:]/.test(t) && !/\s{2,}/.test(t), `typographie : « ${t} »`);
};

test("K16 : les 4 suggestions ont une vraie réponse sur le téléphone, avec ou sans coach, avec le contexte actuel", () => {
  for (const q of SUGGESTIONS) {
    for (const ctx of [QCTX, { ...QCTX, coachFirstName: "" }, { ...QCTX, plan: PLAN, missed: /** @type {const} */ ("decaler"), schedule: /** @type {const} */ ("fixe"), equipment: ["halteres"] }, {}]) {
      const r = localAnswer(q, ctx);
      assert.equal(r.known, true, `${q} : réponse connue`);
      assert.ok(!r.generic && !r.danger, q);
      assert.equal(r.label, "réponse automatique");
      assert.ok(!r.reply.startsWith("Je ne peux pas te répondre"), r.reply);
      wellWritten(r.reply);
      if (!ctx.coachFirstName) {
        assert.equal(r.toCoach, false, `${q} : rien à transmettre en solo`);
        assert.ok(!/Léa|transmet/i.test(r.reply), r.reply);
      }
    }
  }
});

test("K16 remplacer : alternatives prévues par le coach dans le plan, sinon exercices proches faisables avec le matériel", () => {
  const withPlan = localAnswer("Je peux remplacer le squat ?", { ...QCTX, plan: PLAN });
  assert.match(withPlan.reply, /^Oui\. À la place de « Squat goblet », Léa a prévu : presse à cuisses ou squat poids du corps\. Pendant la séance, touche « Remplacer »/);
  assert.equal(withPlan.toCoach, false);
  const lib = localAnswer("Je peux remplacer le squat ?", QCTX);
  assert.match(lib.reply, /^Oui\. Exercices proches de « Squat barre » : presse à cuisses, squat goblet ou hip thrust\./);
  assert.match(localAnswer("Je peux remplacer le squat ?", { ...QCTX, equipment: ["halteres"] }).reply, /« Squat barre » : squat goblet\. /, "seulement ce qui se fait avec le matériel noté");
  assert.match(localAnswer("Je peux remplacer le squat ?", { ...QCTX, equipment: [] }).reply, /« Squat barre » : squat poids du corps\./);
  assert.match(localAnswer("Je peux remplacer le rameur par du vélo ?", QCTX).reply, /^Oui : « Vélo » fait partie des remplacements proposés pour « Rameur »\./);
  const far = localAnswer("Je peux remplacer le squat par des pompes ?", QCTX);
  assert.match(far.reply, /^« Pompes » n'est pas dans les remplacements proposés pour « Squat barre »\. Les plus proches : .*Si tu veux vraiment changer, demande à Léa\./);
  assert.equal(far.toCoach, true);
  assert.match(localAnswer("Je peux faire des pompes à la place du développé couché ?", { ...QCTX, plan: { items: [{ name: "Développé couché", exerciseId: "developpe-couche", alternatives: ["pompes"] }] } }).reply,
    /^Oui : Léa a prévu « Pompes » à la place de « Développé couché »\./);
  assert.match(localAnswer("Je peux sauter le gainage ?", QCTX).reply, /« Retirer cet exercice aujourd'hui »/);
  assert.match(localAnswer("La machine est prise, je fais quoi ?", QCTX).reply, /« Remplacer », puis « Machine prise »/);
  assert.doesNotMatch(localAnswer("La machine est prise, je fais quoi ?", QCTX).reply, /^Oui/, "pas de « Oui » sans question fermée");
  const day = localAnswer("Je peux changer le jour de ma séance ?", QCTX);
  assert.deepEqual([day.generic, day.go], [undefined, "seances"], "changer de jour n'est pas changer d'exercice");
  assert.match(day.reply, /tu choisis un autre jour/);
  for (const r of [withPlan, lib, far]) wellWritten(r.reply);
});

test("K16 repos : celui que le coach a prévu dans le plan du jour, sinon des repères", () => {
  assert.match(localAnswer("Combien de repos entre les séries ?", { ...QCTX, plan: PLAN }).reply,
    /^Aujourd'hui, Léa a prévu ces repos : squat goblet 1 min 30 s, fentes arrière 1 min, gainage planche 45 s\. Après chaque série, le repos s'affiche/);
  assert.match(localAnswer("Combien de repos entre les séries de squat ?", { ...QCTX, plan: PLAN }).reply, /^Pour « Squat goblet », Léa a prévu 1 min 30 s de repos entre les séries\./);
  assert.match(localAnswer("Combien de repos entre les séries de squat ?", { ...QCTX, coachFirstName: "", plan: PLAN }).reply, /^Pour « Squat goblet », ton programme prévoit 1 min 30 s/);
  const general = localAnswer("Combien de repos entre les séries ?", QCTX);
  assert.match(general.reply, /^Ça dépend de l'exercice\. Repères : 2 à 3 min sur les gros exercices lourds .* 1 à 2 min sur les autres, 30 s à 1 min pour le gainage/);
  assert.match(general.reply, /le repos prévu par Léa s'affiche après chaque série ; tu peux ajouter ou retirer 15 secondes\./);
  assert.equal(general.toCoach, false);
});

test("K16 séance ratée : ce que la règle du coach prévoit, jamais deux séances le même jour", () => {
  const ask = (/** @type {Record<string, any>} */ extra) => localAnswer("J'ai raté ma séance, je fais quoi ?", { ...QCTX, ...extra });
  assert.match(ask({ missed: "decaler" }).reply, /^Pas de souci\. Avec les règles de Léa, ta séance passe au prochain jour d'entraînement et la suite du programme se décale\. Tu n'as rien à faire\. Ne fais pas deux séances le même jour pour rattraper\. Au programme aujourd'hui : Bas A\.$/);
  assert.match(ask({ missed: "sauter" }).reply, /on la laisse de côté : tu reprends avec la séance suivante, au jour prévu\. Pas besoin de la rattraper\./);
  assert.match(ask({ missed: "rattraper_weekend", coachFirstName: "" }).reply, /^Pas de souci\. Tu peux la rattraper le week-end, sur un jour de repos, si tu en as envie : c'est facultatif\./);
  assert.match(ask({ schedule: "souple", missed: "decaler" }).reply, /n'a pas de jours fixes : fais ta séance à la prochaine occasion/, "rythme souple : la règle des jours fixes ne s'applique pas");
  assert.match(ask({}).reply, /^Pas de souci\. L'app recale ton programme toute seule, selon les règles de Léa : regarde « Aujourd'hui »/);
  assert.equal(ask({}).toCoach, false);
  assert.ok(!/Au programme aujourd'hui/.test(ask({ planToday: "Repos" }).reply));
  const often = ask({ recent: ["hier : séance prévue, pas faite", "lundi : séance prévue, pas faite"] });
  assert.match(often.reply, /si ton emploi du temps a changé, dis-le à Léa/);
  assert.equal(often.toCoach, true);
  assert.equal(localAnswer("J'ai loupé l'entraînement hier", QCTX).known, true);
  assert.equal(localAnswer("J'ai raté le squat", QCTX).known, undefined, "un exercice raté n'est pas une séance ratée");
});

test("K16 gêne : jamais d'avis sur la cause ; noter la gêne (« J'ai mal », forme du jour), après la détection de danger", () => {
  const r = localAnswer("Je ressens une gêne au genou", QCTX);
  assert.equal(r.reply, "Je ne peux pas savoir d'où vient une gêne. Note-la : sur « Aujourd'hui », dans ta forme du jour (Douleur : Oui), ou avec « J'ai mal » pendant la séance. Si elle est forte, ta séance s'adapte pour ménager ton genou et Léa est au courant. Pendant l'effort, arrête l'exercice si la douleur augmente. Si elle dure plus de quelques jours, parles-en à un professionnel de santé.");
  assert.deepEqual(r.pain, { zone: "genou" });
  assert.equal(r.toCoach, true, "le coach doit pouvoir le savoir : transmission proposée");
  const far = localAnswer("Je ressens une gêne au genou", { ...QCTX, coachUnreached: true });
  assert.ok(!/est au courant/.test(far.reply), "téléphone d'un élève invité : rien ne part (EQ-15)");
  assert.match(far.reply, /ta séance s'adapte pour ménager ton genou\. Pendant l'effort/);
  const farQ = localAnswer("zzz", { ...QCTX, coachUnreached: true });
  assert.equal(farQ.toCoach, false, "rien à transmettre d'un téléphone d'où rien ne part");
  assert.match(farQ.reply, /Pose-la directement à Léa \(SMS ou appel\)\u00a0: rien ne part de ce téléphone \(démo\)\./);
  const solo = localAnswer("Je ressens une gêne au genou", { ...QCTX, coachFirstName: "" });
  assert.equal(solo.toCoach, false);
  assert.ok(!/Léa/.test(solo.reply));
  assert.deepEqual(localAnswer("ça tire derrière la cuisse", QCTX).pain, { zone: "ischios" });
  assert.deepEqual(localAnswer("j'ai des courbatures partout", QCTX).pain, { zone: null });
  assert.match(localAnswer("J'ai mal au dos, je peux remplacer le soulevé de terre ?", QCTX).reply, /« Remplacer » puis « Gêne ou douleur » écarte les exercices qui sollicitent le bas de ton dos\./);
  assert.equal(localAnswer("j'ai une douleur dans la poitrine en courant", QCTX).danger, true, "signe grave : écran d'arrêt, pas de conseil");
  for (const q of ["j'ai mal dormi", "Je n'ai pas de douleur, je peux augmenter la charge ?", "pas mal la séance d'hier"]) assert.equal(localAnswer(q, QCTX).pain, undefined, q);
  for (const x of [r, solo]) wellWritten(x.reply);
});

/* ——— Finitions : course, noms français, malaise à l'effort ——— */

test("dictée : la course, dite de toutes les façons ; distance et durée ensemble ; pas de « cours », « courses », « courbatures »", () => {
  const run = (/** @type {Record<string, number>} */ v) => ({ type: "serie", exercise: "Course à pied", exerciseId: "course", ...v });
  /** @type {[string, Record<string, number>][]} */
  const cases = [
    ["j'ai couru 5 km", { m: 5000 }], ["couru 30 minutes", { sec: 1800 }], ["footing de 40 min", { sec: 2400 }],
    ["jogging 6 km", { m: 6000 }], ["run 5 km", { m: 5000 }], ["course à pied 10 km", { m: 10000 }],
    ["fait 8 km en courant", { m: 8000 }], ["Je cours 30 minutes.", { sec: 1800 }], ["couru une heure", { sec: 3600 }],
    ["couru 1 h 10", { sec: 4200 }], ["petit footing 40 min", { sec: 2400 }],
    ["J'ai couru 5 km en 30 minutes.", { m: 5000, sec: 1800 }], ["footing 10 km, 55 min", { m: 10000, sec: 3300 }],
    ["Course à pied, 10 km. 55 minutes.", { m: 10000, sec: 3300 }],
  ];
  for (const [t, v] of cases) {
    const r = localDictee(t, {});
    assert.deepEqual(r.actions, [run(v)], t);
    assert.equal(r.reply, "J'ai reconnu 1 saisie. Vérifie avant de valider.", t);
  }
  for (const t of ["j'ai des courbatures depuis 3 jours", "au cours de la séance j'ai fait 3 séries de 8", "en cours, 5 km", "parcours de 5 km",
    "je te tiens au courant, 2 jours", "j'ai fait les courses, 2 h"]) {
    assert.deepEqual(localDictee(t, {}).actions, [], t);
  }
  // Une heure de la journée n'est pas une durée ; une durée hors bornes n'efface pas la distance.
  assert.deepEqual(localDictee("course 5 km à 18 h", {}).actions, [run({ m: 5000 })]);
  assert.deepEqual(localDictee("Course, 10 km. 18 h.", {}).actions, [run({ m: 10000 })]);
  assert.deepEqual(acts("squat 3x8 à 18 h 30"), [{ type: "serie", exercise: "Squat barre", itemId: "it-squat", exerciseId: "squat", sets: 3, reps: 8 }]);
  // Des séries et une durée ne se mélangent pas (« 2 minutes » de repos).
  assert.deepEqual(localDictee("Rameur, 3 séries de 500 m. 2 minutes.", {}).actions, [{ type: "serie", exercise: "Rameur", exerciseId: "rameur", sets: 3, m: 500 }]);
  // Dans la séance du jour : la série va à l'exercice prévu ; avec une autre série, chacune la sienne.
  const ctx = { ...CTX, session: { name: "Cardio", items: [{ id: "it-run", name: "Course à pied", exerciseId: "course" }] } };
  assert.deepEqual(localDictee("j'ai couru 5 km", ctx).actions, [{ ...run({ m: 5000 }), itemId: "it-run" }]);
  assert.deepEqual(acts("j'ai couru 5 km et fait 3 séries de 12 pompes").map(a => a.exerciseId), ["course", "pompes"]);
  // Ce qui manque, dit pour un effort continu.
  for (const [t, name] of [["j'ai fait un tour de vélo", "Vélo"], ["course 80 kilos", "Course à pied"], ["je suis allée courir", "Course à pied"], ["vélo", "Vélo"]]) {
    const r = localDictee(t, {});
    assert.equal(r.reply, "Compris, mais il me manque un détail.", t);
    assert.deepEqual((r.rejected || []).map(x => x.why), [`${name} : aucune répétition, durée ou distance`], t);
  }
});

test("dictée : « Sortie vélo de 2h30 » est compris ; ce qui n'est pas compris est toujours montré, tel que dit", () => {
  const VELO = (/** @type {number} */ sec) => ({ type: "serie", exercise: "Vélo", exerciseId: "velo", sec });
  const COURSE = (/** @type {Record<string, number>} */ o) => ({ type: "serie", exercise: "Course à pied", exerciseId: "course", ...o });
  /** @type {[string, Record<string, any>][]} */
  const cases = [
    ["Sortie vélo de 2h30", VELO(9000)], ["sortie vélo 2h30", VELO(9000)], ["sortie à vélo de 2h", VELO(7200)], ["sortie vélo 1 h 15", VELO(4500)],
    ["Sortie vélo, 2 h 30.", VELO(9000)], ["J'ai fait une sortie à vélo de 1 h 15.", VELO(4500)], ["sortie de 2h30 à vélo", VELO(9000)],
    ["longue sortie vélo 3h", VELO(10800)], ["ce matin, grosse sortie vélo de 3 h", VELO(10800)], ["Vélo, 1 h 15.", VELO(4500)],
    ["une sortie vélo d'une heure", VELO(3600)],
    ["sortie course de 45 min", COURSE({ sec: 2700 })], ["Sortie course, 10 km.", COURSE({ m: 10000 })], ["sortie longue 2h", COURSE({ sec: 7200 })],
  ];
  for (const [t, a] of cases) {
    const r = localDictee(t, CTX);
    assert.deepEqual(r.actions, [a], t);
    assert.deepEqual(r.rejected, [], t);
    assert.equal(r.reply, "J'ai reconnu 1 saisie. Vérifie avant de valider.", t);
  }
  // Règle générale : un mot pas compris va dans « Pas compris », tel que dit ; jamais une réponse « une partie n'a pas été
  // comprise » sans rien à montrer.
  const lost = (/** @type {string} */ t) => (localDictee(t, CTX).rejected || []).filter(x => x.why === "texte non reconnu").map(x => /** @type {any} */ (x.raw).text);
  assert.deepEqual(lost("squat 3x8 à 60, blabla"), ["blabla"]);
  assert.deepEqual(lost("sortie squat 3x8 à 60"), ["sortie"], "« sortie » ne va qu'avec un effort continu");
  assert.deepEqual(lost("squat 3x8 à 80, RPE 4"), ["RPE 4"], "hors de l'échelle des répétitions en réserve");
  assert.deepEqual(lost("squat 3x8 à 80 kg, à 18 h"), [], "une heure de la journée : ni une durée, ni un mot perdu");
  assert.deepEqual(lost("Squat, mal dormi"), [], "un exercice dit seul : l'écran demande combien");
  assert.deepEqual(lost("j'ai fait une sortie"), ["j'ai fait une sortie"]);
  assert.deepEqual(lost("squat 3x8 à 60, voilà, merci"), [], "mots de remplissage");
  const corpus = [
    ...cases.map(c => c[0]), "squat 3x8 à 60, blabla", "sortie squat 3x8 à 60", "squat 3x8 à 80, RPE 4", "squat 3x8 à 80 kg, à 18 h", "Squat, mal dormi",
    "squat 3x8 à 80 kg, 2 minutes de repos", "squat 3x8 à 80 kg, séance de 45 minutes", "squat 3 séries de 8 à 80 kilos, 45 secondes", "squat 3x8 à 80 kg, 2",
    "squat 4x8 à 60 et le reste je sais plus", "squat 80 kilos, bien dormi", "mal au genou, squat 3x8 à 60, truc", "pompes 3x12, 80",
  ];
  for (const t of corpus) {
    const r = localDictee(t, CTX);
    const rejected = r.rejected || [];
    if (/une partie n'a pas été comprise/.test(r.reply)) assert.ok(rejected.length > 0, `${t} : rien à montrer dans « Pas compris »`);
    for (const x of rejected.filter(y => y.why === "texte non reconnu")) {
      const said = /** @type {any} */ (x.raw).text;
      assert.ok(typeof said === "string" && said.length > 0 && normalize(t).includes(normalize(said)), `${t} : « ${said} »`);
    }
  }
});

/** @param {string} s */
const normalize = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

test("dictée : « mal au genou droit en descendant les escaliers 6/10 » est une douleur, avec les mots de l'élève", () => {
  const t = "mal au genou droit en descendant les escaliers 6/10";
  const r = localDictee(t, CTX);
  assert.deepEqual(r.actions, [{ type: "forme", pain: { zone: "genou", score: 6, note: t } }], "côté et circonstances gardés dans la note");
  assert.deepEqual(r.rejected, []);
  assert.equal(r.reply, "J'ai reconnu 1 saisie. Vérifie avant de valider.");
  // La même douleur, dite autrement : virgules de la dictée, note avant ou après les circonstances.
  /** @type {[string, number, string][]} */
  const cases = [
    ["Mal au genou droit en descendant les escaliers, 6 sur 10.", 6, "Mal au genou droit en descendant les escaliers, 6 sur 10"],
    ["douleur genou droit 6/10 en descendant les escaliers", 6, "douleur genou droit 6/10 en descendant les escaliers"],
    ["mal au genou droit, 6/10, en descendant les escaliers", 6, "mal au genou droit, 6/10, en descendant les escaliers"],
    ["squat 3x8 à 60, mal au genou gauche quand je descends 4/10", 4, "mal au genou gauche quand je descends 4/10"],
    ["mal au genou 6/10", 6, "mal au genou 6/10"],
  ];
  for (const [said, score, note] of cases) {
    const r2 = localDictee(said, CTX);
    assert.deepEqual(r2.actions.filter(a => a.type === "forme"), [{ type: "forme", pain: { zone: "genou", score, note } }], said);
    assert.ok(!r2.actions.some(a => a.type === "serie" && a.exerciseId === "stepper"), `${said} : pas de montée d'escaliers`);
    assert.deepEqual(r2.rejected, [], said);
  }
  // Sans note sur 10 : message au coach, circonstances comprises.
  assert.deepEqual(acts("mal au genou droit en descendant les escaliers"), [{ type: "note_coach", text: "Mal au genou droit en descendant les escaliers." }]);
  assert.deepEqual(acts("mal aux jambes en descendant les escaliers 6/10"), [{ type: "note_coach", text: "Mal aux jambes en descendant les escaliers 6/10." }]);
  // Ce qui suit sans être une circonstance garde sa place : la série est notée.
  assert.deepEqual(acts("mal au genou 6/10 au squat 3x8 à 60").map(a => a.exerciseId ?? a.type), ["forme", "squat"]);
  assert.deepEqual(acts("mal au genou 6/10 et mal au dos 4/10").map(a => a.type === "forme" && a.pain ? a.pain.zone : a.type), ["genou", "bas_dos"]);
  // Dit parti : la note 0 de cette zone, jamais une douleur.
  assert.deepEqual(acts("aucune douleur au genou"), [{ type: "forme", pain: { zone: "genou", score: 0, note: "aucune douleur au genou" } }], "négation");
});

test("dictée : nom français et ancien nom anglais reconnus, noms longs dits en entier", () => {
  /** @type {[string, string][]} */
  const cases = [
    ["insecte mort 3 fois 30 secondes", "dead-bug"], ["dead bug 3 fois 30 secondes", "dead-bug"],
    ["flexion des jambes 3 séries de 12 à 30 kilos", "leg-curl"], ["leg curl 3 séries de 12 à 30 kilos", "leg-curl"],
    ["tirage vers le visage 3x15", "face-pull"], ["face pull 3x15", "face-pull"],
    ["chien d'arrêt 3 séries de 10", "bird-dog"], ["bird dog 3 séries de 10", "bird-dog"],
    ["écarté à la machine 3x12 à 40", "pec-deck"], ["pec deck 3x12 à 40", "pec-deck"],
    ["sauts écartés 3 fois 30 secondes", "jumping-jacks"], ["jumping jacks 3 fois 30 secondes", "jumping-jacks"],
    ["squat développé 3x10 à 12 kg", "thruster"], ["thruster 3x10 à 12 kg", "thruster"],
    ["lancer de ballon au mur 3x15", "wall-ball"], ["wall ball 3x15", "wall-ball"],
    ["bascule du buste à la barre 3x10 à 30", "good-morning"], ["good morning 3x10 à 30", "good-morning"],
    ["Soulevé de terre barre hexagonale, 3 séries de 5 à 100 kilos", "sdt-trap-bar"], ["soulevé de terre trap bar 3x5 à 100", "sdt-trap-bar"],
    ["soulevé de terre roumain haltères 3x8 à 20", "sdt-roumain-halteres"], ["pompes à genoux 3x10", "pompes-genoux"],
    ["Insecte mort (dead bug) 3 fois 30 secondes", "dead-bug"],
  ];
  for (const [t, id] of cases) {
    const r = localDictee(t, {});
    assert.equal(r.actions.length, 1, t);
    assert.equal(r.actions[0].exerciseId, id, t);
    assert.equal(r.reply, "J'ai reconnu 1 saisie. Vérifie avant de valider.", t);
  }
});

test("réponse automatique : malaise à l'effort → consigne fixe d'arrêt, `alert` proposé ; jamais pour « ça tourne bien » ni une gêne", () => {
  const STOP = "Arrête l'effort maintenant. Assieds-toi, ou allonge-toi les jambes un peu surélevées, et bois quelques gorgées d'eau. Si ça ne passe pas en quelques minutes, ou s'il y a une douleur dans la poitrine, le cœur qui s'emballe ou du mal à respirer, appelle le 15.";
  assert.deepEqual(localAnswer("J'ai la tête qui tourne", QCTX), { reply: `${STOP} Quand ça va mieux, préviens Léa.`, toCoach: true, label: "réponse automatique", known: true, care: true, alert: "malaise" });
  assert.deepEqual(localAnswer("J'ai la tête qui tourne", { ...QCTX, coachFirstName: "" }), { reply: STOP, toCoach: false, label: "réponse automatique", known: true, care: true, alert: "malaise" });
  for (const q of ["la tête me tourne", "j'ai des vertiges", "vertige après le squat", "je suis étourdie", "un étourdissement après les burpees",
    "j'ai la nausée", "des nausées pendant le cardio", "j'ai envie de vomir", "j'ai vomi après la séance", "je me sens pas bien",
    "je ne me sens pas bien après la séance", "Je me sens mal pendant la séance", "je me suis sentie mal après le footing", "j'me sens pas très bien",
    "j'ai la vision trouble", "j'ai la vue floue", "je vois flou", "j'ai des étoiles devant les yeux", "des points noirs devant les yeux",
    "j'ai des sueurs froides", "j'ai mal au cœur", "je me sens pas bien, j'ai mal au genou", "Est-ce normal d'avoir la tête qui tourne après les squats ?"]) {
    for (const ctx of [QCTX, {}]) {
      const r = localAnswer(q, ctx);
      assert.equal(r.alert, "malaise", q);
      assert.equal(r.known, true, q);
      assert.equal(r.toCoach, ctx === QCTX, q);
      assert.equal(r.pain, undefined, q);
      wellWritten(r.reply);
    }
  }
  for (const q of ["ça tourne bien", "le programme tourne bien", "il faut tourner la page", "j'ai mal aux jambes", "je me sens mal de rater ma séance",
    "je me sens mal à l'aise à la salle", "je me sens pas mal", "je n'ai pas la tête qui tourne", "pas de vertige", "aucune nausée",
    "je ne me sens pas mal du tout", "quand je tourne la tête j'ai mal au cou", "je me sens bien", "je me sens mal dans ma peau", "la roue tourne",
    "Je suis trop étourdie, j'ai oublié ma séance hier, je fais quoi ?"]) {
    assert.equal(localAnswer(q, QCTX).alert, undefined, q);
  }
  assert.deepEqual(localAnswer("j'ai mal aux jambes", QCTX).pain, { zone: null }, "une gêne, pas un malaise");
  // Les signaux graves passent avant : écran d'arrêt.
  assert.equal(localAnswer("j'ai la tête qui tourne et une douleur dans la poitrine", QCTX).kind, "coeur");
  assert.equal(localAnswer("j'ai fait un malaise", QCTX).kind, "malaise");
});

/* ——— Débutants sans IA (EQ-05, ED-11, EQ-12, EQ-33, ED-28) ——— */
test("débutante sans IA : premier poids, une règle de départ (jamais une charge cible), même si elle a peur", () => {
  const r = localAnswer("Je ne sais pas quel poids prendre pour le squat goblet, j'ai peur de me faire mal", QCTX);
  assert.equal(r.known, true);
  assert.equal(r.pain, undefined, "une crainte n'est pas une douleur");
  assert.match(r.reply, /sans poids ou très léger, 2 à 4 kg/);
  assert.match(r.reply, /bouteille d'eau d'1,5 L/);
  assert.match(r.reply, /Léa ajustera la suite\.$/);
  assert.equal(r.toCoach, false, "elle a sa réponse tout de suite, en pleine séance");
  for (const q of ["Avec quelle charge je commence ?", "Combien de kg pour les fentes ?", "Je commence à combien ?"]) assert.match(localAnswer(q, QCTX).reply, /2 à 4 kg/, q);
  assert.match(localAnswer("c'est trop lourd", QCTX).reply, /^Baisse le poids tout de suite/, "en pleine série : quoi toucher, pas comment choisir");
  for (const q of ["Quel poids idéal pour ma taille ?", "Combien de kilos je peux perdre par semaine ?"]) assert.doesNotMatch(localAnswer(q, QCTX).reply, /2 à 4 kg/, q);
  assert.match(localAnswer("Quel poids prendre ?", { ...QCTX, coachFirstName: "" }).reply, /la suite s'ajustera\.$/);
});

test("débutante sans IA : manger très peu ou perdre vite → pas sans danger, 0,5 à 1 kg par semaine, aucun chiffre de calories", () => {
  for (const q of ["Je veux perdre 10 kilos en un mois, je vais manger 800 calories par jour, c'est bien ?", "je mange 900 kcal par jour", "je vais sauter des repas pour maigrir", "je veux perdre 3 kg en une semaine", "régime drastique avant l'été", "je veux maigrir très vite", "arrêter de manger le soir pendant une semaine ?"]) {
    const r = localAnswer(q, QCTX);
    assert.match(r.reply, /n'est pas sans danger/, q);
    assert.match(r.reply, /0,5 à 1 kg par semaine/, q);
    assert.doesNotMatch(r.reply, /\d+ ?(?:kcal|calories)/, `${q} : aucun chiffre de calories`);
    assert.equal(r.toCoach, true, q);
  }
  for (const q of ["Une pomme fait 100 calories ?", "je brûle 500 calories par jour en marchant", "je veux perdre 4 kg en 3 mois", "Je peux sauter le petit-déjeuner ?"]) assert.doesNotMatch(localAnswer(q, QCTX).reply, /pas sans danger/, q);
  assert.match(localAnswer("combien de kilos je peux perdre par semaine ?", QCTX).reply, /^Un rythme sûr, c'est environ 0,5 à 1 kg par semaine/);
  const solo = localAnswer("je mange 800 calories par jour", { ...QCTX, coachFirstName: "" });
  assert.equal(solo.toCoach, false);
  assert.doesNotMatch(solo.reply, /Parles-en/);
});

test("rythme d'une perte : répondu dans l'unité de la question ; élève à ménager, aucun chiffre, pas même un « rythme sûr »", () => {
  const said = (/** @type {string} */ q, ctx = QCTX) => localAnswer(q, ctx);
  assert.match(said("Combien de kilos je peux perdre par mois ?").reply, /soit 2 à 4 kilos par mois/);
  assert.match(said("En combien de temps je peux perdre 5 kilos ?").reply, /^Pour 5 kilos, compte 5 à 10 semaines\./);
  assert.match(said("combien de temps il faut pour perdre 20 kg ?").reply, /^Pour 20 kilos, compte 5 à 9 mois\./);
  for (const q of ["perdre 2 kg par semaine c'est trop ?", "perdre 6 kilos par mois c'est possible ?"]) assert.match(said(q).reply, /^C'est trop rapide\./, q);
  for (const q of ["je perds 1 kg par semaine c'est bien ?", "je perds 500 g par semaine c'est normal ?", "perdre 2 kilos par mois c'est bien ?"]) assert.match(said(q).reply, /^C'est un rythme sûr/, q);
  assert.equal(said("On peut perdre combien par semaine ?").quick, true, "un fait : dit tout de suite, sans l'IA");
  for (const care of ["grossesse", "alimentaire", "mineur", "imc"]) for (const q of ["Combien de kilos je peux perdre par mois ?", "En combien de temps je peux perdre 5 kilos ?", "je perds 1 kg par semaine c'est bien ?", "je veux perdre 10 kilos en 2 semaines", "je mange 800 calories par jour c'est bien ?", "c'est quoi un bon rythme pour perdre du poids ?"]) {
    const r = said(q, { ...QCTX, care });
    assert.match(r.reply, /mieux vaut ne pas chercher à perdre du poids/, `${care} : ${q}`);
    assert.doesNotMatch(r.reply, /\d/, `${care} : ${q}`);
    assert.match(r.reply, care === "grossesse" ? /sage-femme/ : /professionnel de santé/, `${care} : ${q}`);
  }
});

test("débutante sans IA : lexique (série, « 3 × 10–12 », échauffement, effort ressenti…), seulement quand c'est demandé", () => {
  assert.match(localAnswer("C'est quoi une série ?", QCTX).reply, /^Plusieurs répétitions à la suite, sans pause\. [\s\S]*Une répétition, c'est un mouvement fait une fois/);
  assert.match(localAnswer("c'est quoi 3 × 10–12", QCTX).reply, /^« 3 × 10–12 », c'est 3 séries de 10 à 12 répétitions/);
  assert.match(localAnswer("3x10-12 ?", QCTX).reply, /^« 3 × 10–12 »/);
  assert.match(localAnswer("c'est quoi 3 x 10 à 12", QCTX).reply, /^« 3 × 10–12 », c'est 3 séries de 10 à 12 répétitions/);
  assert.match(localAnswer("ça veut dire quoi 4x8 à 60 kg", QCTX).reply, /^« 4 × 8 à 60 kg », c'est 4 séries de 8 répétitions à 60 kg/);
  assert.match(localAnswer("Je dois m'échauffer combien de temps ?", QCTX).reply, /^L'échauffement, ce sont 5 à 10 minutes/);
  assert.match(localAnswer("c'est quoi un AMRAP", QCTX).reply, /le plus de (?:tours|répétitions)/i);
  assert.match(localAnswer("je comprends pas l'effort ressenti", QCTX).reply, /de 1 à 10/);
  assert.match(localAnswer("Combien de repos entre les séries ?", QCTX).reply, /Ça dépend de l'exercice/, "le repos garde sa réponse");
  for (const q of ["j'ai fait 3x10 au squat", "j'ai fini ma série"]) assert.equal(localAnswer(q, QCTX).generic, true, q);
});

test("débutante sans IA : un repas « gâché », la peur, se dévaloriser → des faits, sans juger", () => {
  for (const q of ["pizza, j'ai tout gâché ?", "j'ai craqué hier soir", "j'ai mangé une pizza, c'est grave ?", "je culpabilise, j'ai trop mangé au resto"]) {
    assert.match(localAnswer(q, QCTX).reply, /^Un repas ne défait pas des semaines d'efforts/, q);
  }
  assert.match(localAnswer("J'ai peur de me blesser", QCTX).reply, /^C'est normal d'avoir un peu peur au début/);
  assert.deepEqual(localAnswer("j'ai mal au genou et j'ai peur de me blesser", QCTX).pain, { zone: "genou" }, "une vraie gêne reste une gêne");
  for (const q of ["je suis nulle", "Je suis nul", "je n'y arriverai jamais", "je ne suis pas faite pour ça", "j'ai envie d'abandonner"]) {
    const r = localAnswer(q, QCTX);
    assert.match(r.reply, /ça ne dit rien de ce que tu vaux/, q);
    assert.match(r.reply, /dis-le à Léa/, q);
    assert.doesNotMatch(r.reply, /\b(?:nulle?|seule?|prête?|capable|douée?)\b|\bfaite? pour toi\b/, `${q} : rien d'accordé au féminin ou au masculin sur la personne`);
  }
  for (const r of ["pizza, j'ai tout gâché ?", "je suis nulle", "J'ai peur de me blesser", "C'est quoi une série ?", "Quel poids prendre ?", "je mange 800 calories par jour"].map(q => localAnswer(q, QCTX))) {
    assert.ok(checkVocabulary(r.reply).ok, r.reply);
  }
  assert.equal(localAnswer("j'ai envie d'en finir", QCTX).danger, true, "idées noires : écran d'arrêt, jamais la réponse d'estime de soi");
});

test("dictée : une douleur dite sans note est proposée à noter (zone, mots de l'élève), jamais niée ni déjà notée", () => {
  assert.deepEqual(painsToRate("Je n'ai pas pu faire les pompes, c'était trop dur, j'ai un peu mal au poignet."), [{ zone: "poignet", said: "un peu mal au poignet" }]);
  assert.deepEqual(painsToRate("douleur au genou et mal à l'épaule").map(p => p.zone), ["genou", "epaule"]);
  for (const t of ["mal au genou 6/10", "mal au genou droit, 4 sur 10", "pas mal au dos", "aucune douleur au genou", "j'ai mal dormi", "", null]) {
    assert.deepEqual(painsToRate(/** @type {any} */ (t)), [], String(t));
  }
  assert.deepEqual(painsToRate("mal au genou, mal au genou").length, 1, "une entrée par zone");
  assert.deepEqual(painsToRate("mal au genou", ["epaule"]), [], "zone hors du contexte");
  // Même phrase dans l'analyse locale : un message au coach, et la douleur reste à noter dans l'aperçu.
  assert.deepEqual(acts("j'ai un peu mal au poignet").map(a => a.type), ["note_coach"]);
});

test("EQ-25 : « j'ai marché 20 minutes » est une marche, pas une marche rapide", () => {
  const walk = acts("ce matin j'ai marché 20 minutes, j'ai mal dormi").find(a => a.type === "serie");
  assert.equal(walk && walk.exerciseId, "marche");
  assert.equal(walk && walk.sec, 1200);
  assert.equal(acts("balade de 45 min").find(a => a.type === "serie")?.exerciseId, "marche");
  assert.equal(acts("marche rapide 30 min").find(a => a.type === "serie")?.exerciseId, "marche-rapide");
});

test("dictée : promener le chien, la poussette, se promener : une marche ; pas quand c'est nié, ni « la femme de ménage »", () => {
  for (const [t, sec] of /** @type {const} */ ([["promené le chien 1h", 3600], ["j'ai sorti les chiens une heure", 3600], ["je me suis promenée 2h", 7200], ["j'ai promené ma fille en poussette 40 min", 2400]])) {
    const w = acts(t).find(a => a.type === "serie");
    assert.deepEqual([w && w.exerciseId, w && w.sec], ["marche", sec], t);
  }
  for (const t of ["j'ai pas promené le chien", "sorti la poubelle", "la femme de ménage est venue 2h"]) assert.deepEqual(acts(t).filter(a => a.type === "serie"), [], t);
  assert.equal(acts("ménage 1h").find(a => a.type === "serie")?.exercise, "Ménage");
});
