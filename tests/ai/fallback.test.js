// IA — replis locaux sans réseau (src/ai/fallback.js) : dictée, résumé, brouillons, import d'exemple, réponse automatique.
import { test } from "node:test";
import assert from "node:assert/strict";
import { localDictee, autoSummary, templateDraft, sampleImport, localAnswer } from "../../src/ai/fallback.js";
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
  assert.deepEqual(acts("mal au genou 6/10"), [{ type: "forme", pain: { zone: "genou", score: 6 } }]);
  const [meal] = acts("j'ai mangé 2 œufs et 150 g de riz");
  assert.equal(meal.type, "repas");
  assert.match(meal.label, /2 œufs, 150 g de riz/);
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
  assert.deepEqual(acts("douleur à l'épaule 3 sur 10"), [{ type: "forme", pain: { zone: "epaule", score: 3 } }]);
  assert.deepEqual(acts("dis à mon coach que je serai absente jeudi"), [{ type: "note_coach", text: "Je serai absente jeudi" }]);
  assert.deepEqual(acts("j'ai fait 9000 pas et bu mes 2 litres d'eau"), [{ type: "habitude", id: "8 000 pas", done: true }, { type: "habitude", id: "2 L d'eau", done: true }]);
  assert.deepEqual(acts("pas fait mes 8000 pas"), [{ type: "habitude", id: "8 000 pas", done: false }]);
});

test("dictée : prudence (rien d'inventé, négations, douleur sans note → message au coach)", () => {
  assert.deepEqual(acts("mal au genou"), [{ type: "note_coach", text: "Mal au genou." }], "sans note sur 10 : pas de douleur enregistrée");
  assert.deepEqual(acts("mal à la tête"), [{ type: "note_coach", text: "Mal à la tête." }]);
  for (const t of ["aucune douleur au genou", "pas mal dormi", "rien", "j'ai eu du mal à finir", "pas d'alcool", "squat 4 séries", ""]) {
    assert.deepEqual(acts(t), [], t);
  }
  assert.deepEqual(acts("mal au genou 6/10", { ...CTX, zones: ["epaule"] }), [{ type: "note_coach", text: "Mal au genou 6/10." }], "zone hors contexte");
  assert.equal(localDictee("rien", CTX).reply, "Je n'ai rien reconnu. Tu peux le saisir à la main.");
  assert.match(localDictee("squat 4x8 à 60 et le reste je sais plus", CTX).reply, /une partie n'a pas été comprise/);
});

test("dictée : repas reconnus seulement s'ils sont sûrs ; niveau essentiel sans calories", () => {
  assert.equal(acts("midi riz poulet brocolis")[0].type, "repas");
  assert.deepEqual(acts("dîner léger"), [{ type: "repas", label: "Dîner léger" }]);
  assert.deepEqual(acts("j'ai bu 2 litres d'eau", { ...CTX, habits: [] }), [], "l'eau n'est pas un repas");
  const [ess] = acts("j'ai mangé une pizza", { ...CTX, level: "essentiel" });
  assert.deepEqual(Object.keys(ess).sort(), ["label", "type"]);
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
  assert.match(r.text, /^Julie a fait 2 séances sur 3 prévues, avec 1 séance manquée\./);
  assert.match(r.text, /12\s450 kg soulevés au total \(\+13 % sur une semaine\), un record \(squat barre à 100 kg × 5\) et poids moyen 72,4 kg \(−0,5 kg\)\./);
  assert.match(r.text, /Forme moyenne 2,3\/3 ; une douleur au genou \(4\/10\) ; énergie 4\/5, sommeil 3\/5, stress 2\/5, faim 3\/5 ; victoire : « J'ai couru 5 km sans m'arrêter » ; difficulté : « Le travail »\.$/);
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

test("réponse automatique : propose de transmettre au coach ; en solo, rien n'est transmis", () => {
  assert.deepEqual(localAnswer("Je peux remplacer le rameur par du vélo ?", { coachFirstName: "Léa" }), {
    reply: "Je ne peux pas te répondre pour le moment. Transmets ta question à Léa : tu auras sa réponse dans le fil.",
    toCoach: true, label: "réponse automatique",
  });
  const solo = localAnswer("Je peux remplacer le rameur ?", {});
  assert.equal(solo.toCoach, false);
  assert.ok(!/coach|transmet/i.test(solo.reply), solo.reply);
  assert.deepEqual(localAnswer("j'ai une douleur à la poitrine", { coachFirstName: "Léa" }), { reply: "", toCoach: true, label: "réponse automatique", danger: true, kind: "coeur" });
  assert.equal(localAnswer(/** @type {any} */ (null), /** @type {any} */ (null)).toCoach, false);
});
