// IA — actions de dictée (src/ai/actions.js) : validation stricte contre le contexte et reçus en français.
import { test } from "node:test";
import assert from "node:assert/strict";
import { validateActions, describeAction, durationText, distanceText, zoneAu, ACTION_BOUNDS, MAX_ACTIONS, ACTION_TYPES } from "../../src/ai/actions.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { ZONE_IDS } from "../../src/domain/zones.js";

const CTX = {
  firstName: "Julie", coachFirstName: "Léa", level: /** @type {const} */ ("complet"),
  session: { name: "Force A", items: [{ id: "it-squat", name: "Squat barre", exerciseId: "squat" }, { id: "it-gain", name: "Gainage" }] },
  habits: [{ id: "eau", label: "2 L d'eau" }, { id: "pas", label: "8 000 pas" }],
  zones: ["genou", "epaule", "bas_dos"],
};
const ok1 = (a, ctx = CTX) => {
  const r = validateActions([a], ctx);
  assert.equal(r.rejected.length, 0, JSON.stringify(r.rejected));
  return r.ok[0];
};
const why1 = (a, ctx = CTX) => {
  const r = validateActions([a], ctx);
  assert.equal(r.ok.length, 0, JSON.stringify(r.ok));
  return r.rejected.map(x => x.why).join(" | ");
};

test("entrée illisible : jamais d'exception, raison en français", () => {
  assert.deepEqual(validateActions(undefined), { ok: [], rejected: [] });
  assert.deepEqual(validateActions(null), { ok: [], rejected: [] });
  assert.deepEqual(validateActions("serie").rejected.map(r => r.why), ["liste d'actions attendue"]);
  assert.deepEqual(validateActions([null, 3, { type: "inconnu" }, { type: "repas" }], CTX).rejected.map(r => r.why),
    ["action illisible", "action illisible", "type d'action inconnu", "repas sans description"]);
  assert.deepEqual([...ACTION_TYPES], ["serie", "seance_faite", "forme", "repas", "poids", "habitude", "note_coach"]);
});

test("série : reliée à l'exercice de la séance, nombres lus à la française", () => {
  assert.deepEqual(ok1({ type: "serie", itemId: "it-squat", exercise: "", sets: 4, reps: 8, kg: "60,5", feel: "facile", rir: 2 }), {
    type: "serie", exercise: "Squat barre", itemId: "it-squat", exerciseId: "squat", sets: 4, reps: 8, kg: 60.5, feel: "facile", rir: 2,
  });
  assert.deepEqual(ok1({ type: "serie", exercise: "Pompes", reps: 12, feel: "épuisant" }), { type: "serie", exercise: "Pompes", exerciseId: "pompes", reps: 12 },
    "hors séance : pas d'itemId ; ressenti inconnu ignoré");
  assert.deepEqual(ok1({ type: "serie", itemId: "inconnu", exercise: "Gainage", sec: 45, sets: 3 }).itemId, undefined, "itemId inconnu retiré");
  assert.equal(ok1({ type: "serie", exercise: "Pompes", exerciseId: "pas-un-id", reps: 10 }).exerciseId, "pompes", "id inconnu : retrouvé par le nom");
});

test("série : une valeur hors bornes refuse toute l'action (jamais ramenée dans les bornes)", () => {
  assert.match(why1({ type: "serie", exercise: "Squat", reps: 201 }), /Squat : répétitions hors limites/);
  assert.match(why1({ type: "serie", exercise: "Squat", sets: 21, reps: 5, kg: 501 }), /séries et charge hors limites/);
  assert.match(why1({ type: "serie", exercise: "Squat", reps: 8.5 }), /répétitions hors limites/);
  assert.match(why1({ type: "serie", exercise: "Course", m: 0 }), /distance hors limites/);
  assert.match(why1({ type: "serie", exercise: "Gainage", sec: 7201 }), /durée hors limites/);
  assert.match(why1({ type: "serie", exercise: "Squat", sets: 4 }), /aucune répétition, charge, durée ou distance/);
  assert.equal(why1({ type: "serie", reps: 5 }), "exercice manquant");
  assert.deepEqual(ACTION_BOUNDS.reps, [1, 200]);
});

test("niveau essentiel : ni kcal, ni protéines, ni répétitions en réserve", () => {
  const ess = { ...CTX, level: /** @type {const} */ ("essentiel") };
  assert.deepEqual(ok1({ type: "repas", label: "Bol de riz", kcal: 650, protein: 40 }, ess), { type: "repas", label: "Bol de riz" });
  assert.equal(ok1({ type: "serie", exercise: "Squat barre", reps: 5, rir: 2 }, ess).rir, undefined);
  assert.deepEqual(ok1({ type: "repas", label: "Bol de riz", kcal: 650, protein: 40 }), { type: "repas", label: "Bol de riz", kcal: 650, protein: 40 });
  const r = validateActions([{ type: "repas", label: "Pizza", kcal: 9000 }], CTX);
  assert.deepEqual(r.ok, [{ type: "repas", label: "Pizza" }], "le repas reste, la valeur aberrante part");
  assert.deepEqual(r.rejected.map(x => x.why), ["calories hors limites (0 à 5 000)"]);
});

test("forme : échelles 1 à 3, sommeil 0 à 16 h, douleur avec zone du contexte et note 0 à 10", () => {
  assert.deepEqual(ok1({ type: "forme", sleep: 1, energy: "3", sleepH: 7.5, pain: { zone: "genou", score: 6 } }),
    { type: "forme", sleep: 1, energy: 3, sleepH: 7.5, pain: { zone: "genou", score: 6 } });
  assert.match(why1({ type: "forme", pain: { zone: "cheville", score: 4 } }), /zone inconnue/, "zone hors contexte");
  assert.match(why1({ type: "forme", pain: { zone: "genou", score: 11 } }), /note hors limites/);
  assert.match(why1({ type: "forme", sleep: 4 }), /sommeil : valeur inconnue/);
  assert.equal(why1({ type: "forme" }), "forme : rien à enregistrer");
  const partial = validateActions([{ type: "forme", sleep: 2, sleepH: 30 }], CTX);
  assert.deepEqual(partial.ok, [{ type: "forme", sleep: 2 }]);
  assert.deepEqual(partial.rejected.map(x => x.why), ["heures de sommeil hors limites (0 à 16)"]);
  const anyZone = validateActions([{ type: "forme", pain: { zone: "cheville", score: 2 } }], { ...CTX, zones: [] });
  assert.equal(anyZone.ok.length, 1, "sans zones dans le contexte : toutes les zones connues");
  assert.ok(ZONE_IDS.includes("cheville"));
});

test("poids, habitude, séance faite, note au coach", () => {
  assert.deepEqual(ok1({ type: "poids", kg: "72,5" }), { type: "poids", kg: 72.5 });
  assert.match(why1({ type: "poids", kg: 20 }), /25 à 350/);
  assert.deepEqual(ok1({ type: "habitude", id: "eau", done: false }), { type: "habitude", id: "eau", done: false });
  assert.equal(why1({ type: "habitude", id: "alcool", done: true }), "habitude inconnue");
  assert.match(why1({ type: "habitude", id: "eau", done: "oui" }), /fait ou pas fait/);
  assert.deepEqual(ok1({ type: "seance_faite", rpe: 7, note: "  Dure mais bien  " }), { type: "seance_faite", rpe: 7, note: "Dure mais bien" });
  const r = validateActions([{ type: "seance_faite", rpe: 12 }], CTX);
  assert.deepEqual(r.ok, [{ type: "seance_faite" }]);
  assert.deepEqual(ok1({ type: "note_coach", text: "x".repeat(1500) }).text.length, 1000);
  assert.equal(why1({ type: "note_coach", text: "   " }), "message vide");
});

test(`au plus ${MAX_ACTIONS} actions par dictée`, () => {
  const many = Array.from({ length: MAX_ACTIONS + 5 }, () => ({ type: "poids", kg: 70 }));
  const r = validateActions(many, CTX);
  assert.equal(r.ok.length, MAX_ACTIONS);
  assert.equal(r.rejected.length, 5);
  assert.equal(r.rejected[0].why, "trop d'actions dans une seule dictée");
});

test("describeAction : reçus lisibles, sans vocabulaire interdit", () => {
  const cases = [
    [{ type: "serie", exercise: "Squat barre", sets: 4, reps: 8, kg: 60, feel: "facile", rir: 2 }, "Squat barre : 4 × 8 à 60 kg (facile, 2 en réserve)"],
    [{ type: "serie", exercise: "Gainage", sets: 3, sec: 45 }, "Gainage : 3 × 45 s"],
    [{ type: "serie", exercise: "Course à pied", m: 5000 }, "Course à pied : 5 km"],
    [{ type: "serie", exercise: "Vélo", sec: 5400 }, "Vélo : 1 h 30"],
    [{ type: "serie", exercise: "Pompes", reps: 20 }, "Pompes : 20 répétitions"],
    [{ type: "serie", exercise: "Squat", kg: 100 }, "Squat : 100 kg"],
    [{ type: "seance_faite", rpe: 7 }, "Séance terminée · effort 7/10"],
    [{ type: "forme", sleep: 1, sleepH: 7.5, energy: 1, pain: { zone: "genou", score: 6 } }, "Forme : mal dormi (7 h 30), énergie basse, douleur au genou : 6/10"],
    [{ type: "forme", sleepH: 8 }, "Forme : 8 h de sommeil"],
    [{ type: "repas", label: "Bol de riz poulet", kcal: 650, protein: 45 }, "Repas : Bol de riz poulet · 650 kcal · 45 g de protéines"],
    [{ type: "poids", kg: 72.5 }, "Poids : 72,5 kg"],
    [{ type: "habitude", id: "eau", done: true }, "2 L d'eau : fait"],
    [{ type: "note_coach", text: "Absente jeudi" }, "Message pour Léa : « Absente jeudi »"],
    [{ type: "autre" }, "Saisie non reconnue"],
    [null, "Saisie non reconnue"],
  ];
  for (const [a, want] of cases) {
    const got = describeAction(/** @type {any} */ (a), CTX);
    assert.equal(got, want);
    assert.ok(checkVocabulary(got).ok, got);
  }
  assert.equal(describeAction({ type: "note_coach", text: "x" }, {}), "Message pour ton coach : « x »");
});

test("unités : durées, distances, zones", () => {
  assert.deepEqual([45, 60, 90, 3600, 3900].map(durationText), ["45 s", "1 min", "1 min 30 s", "1 h", "1 h 05"]);
  assert.deepEqual([800, 5000, 2500].map(distanceText), ["800 m", "5 km", "2,5 km"]);
  assert.equal(zoneAu("epaule"), "à l'épaule");
  for (const z of ZONE_IDS) assert.ok(!zoneAu(z).startsWith("("), `zone sans tournure : ${z}`);
});
