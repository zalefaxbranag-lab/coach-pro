// Tests de la bibliothèque d'exercices (node:test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXERCISES, EQUIPMENT, getExercise, searchExercises, exerciseByName, alternativesFor, normText, defaultPrescription, exercisesFor } from "../../src/domain/exercises.js";
import { ZONE_IDS, ZONES, zoneLabel, isZone } from "../../src/domain/zones.js";

const REGIONS = new Set(["haut", "bas", "tronc", "cardio", "mobilite"]);
const EQUIP = new Set(EQUIPMENT.map(e => e.id));

test("zones : ids uniques, libellés, zoneLabel robuste", () => {
  for (const z of ["nuque", "epaule", "coude", "poignet", "haut_dos", "bas_dos", "hanche", "genou", "cheville", "pied", "abdos"]) assert.ok(ZONE_IDS.includes(z), z);
  assert.equal(new Set(ZONE_IDS).size, ZONES.length);
  assert.equal(zoneLabel("bas_dos"), "Bas du dos");
  assert.equal(zoneLabel("epaule"), "Épaule");
  assert.equal(zoneLabel("trapeze_gauche"), "Trapeze gauche");
  assert.equal(zoneLabel(undefined), "Zone");
  assert.equal(zoneLabel(42), "Zone");
  assert.ok(isZone("genou") && !isZone("tete"));
});

test("exercices : environ 150, ids uniques et stables (ascii kebab-case), noms uniques", () => {
  assert.ok(EXERCISES.length >= 140, `seulement ${EXERCISES.length}`);
  const ids = new Set();
  const names = new Set();
  for (const e of EXERCISES) {
    assert.match(e.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, e.id);
    assert.ok(!ids.has(e.id), `id en double ${e.id}`);
    ids.add(e.id);
    assert.ok(!names.has(e.name), `nom en double ${e.name}`);
    names.add(e.name);
    assert.equal(getExercise(e.id), e);
  }
});

test("exercices : champs valides", () => {
  for (const e of EXERCISES) {
    assert.ok(e.name && typeof e.name === "string", e.id);
    assert.ok(Array.isArray(e.aliases), e.id);
    assert.ok(REGIONS.has(e.region), `${e.id} région ${e.region}`);
    assert.ok(typeof e.pattern === "string" && e.pattern.length > 0, e.id);
    assert.ok(["reps", "sec", "m"].includes(e.unit), e.id);
    assert.ok(["charge", "poids_du_corps", "aucune"].includes(e.load), e.id);
    for (const z of e.zones) assert.ok(ZONE_IDS.includes(z), `${e.id} zone ${z}`);
    for (const q of e.equipment) assert.ok(EQUIP.has(q), `${e.id} matériel ${q}`);
    if (e.load === "charge") {
      assert.ok([1, 2, 2.5].includes(e.incrementKg), `${e.id} incrément ${e.incrementKg}`);
      if (e.region === "bas" && (e.equipment.includes("barre") || e.equipment.includes("machine"))) assert.equal(e.incrementKg, 2.5, e.id);
      if (e.region === "haut") assert.ok(e.incrementKg <= 2, e.id);
    } else assert.equal(e.incrementKg, 0, e.id);
    if (e.cue !== undefined) assert.ok(e.cue.length > 5 && e.cue.length <= 90, `${e.id} conseil trop long`);
  }
});

test("exercices : 2 à 4 alternatives existantes, dont une qui ménage la zone principale quand c'est possible", () => {
  for (const e of EXERCISES) {
    assert.ok(e.alternatives.length >= 2 && e.alternatives.length <= 4, `${e.id} : ${e.alternatives.length} alternatives`);
    assert.equal(new Set(e.alternatives).size, e.alternatives.length, `${e.id} doublon`);
    for (const a of e.alternatives) {
      assert.ok(getExercise(a), `${e.id} → ${a} inexistant`);
      assert.notEqual(a, e.id);
    }
    const main = e.zones[0];
    if (!main) continue;
    const possible = EXERCISES.some(x => x.id !== e.id && x.pattern === e.pattern && !x.zones.includes(main));
    if (possible) {
      assert.ok(e.alternatives.some(a => !getExercise(a).zones.includes(main)), `${e.id} : aucune alternative ne ménage « ${main} »`);
    }
  }
});

test("exercices : chaque nom et alias désigne un seul exercice", () => {
  const seen = new Map();
  for (const e of EXERCISES) {
    for (const t of [e.name, ...e.aliases]) {
      const k = normText(t).split(" ").map(w => (w.length > 3 && /[sx]$/.test(w) && !w.endsWith("ss") ? w.slice(0, -1) : w)).join(" ");
      const prev = seen.get(k);
      assert.ok(!prev || prev === e.id, `« ${t} » est à la fois ${prev} et ${e.id}`);
      seen.set(k, e.id);
    }
  }
  for (const e of EXERCISES) {
    assert.equal(exerciseByName(e.name)?.id, e.id, `nom ${e.name}`);
    for (const a of e.aliases) assert.equal(exerciseByName(a)?.id, e.id, `alias ${a} de ${e.id}`);
  }
});

test("searchExercises : casse, accents, ordre des mots, pluriels", () => {
  assert.equal(searchExercises("developpe couche")[0].id, "developpe-couche");
  assert.equal(searchExercises("DÉVELOPPÉ COUCHÉ")[0].id, "developpe-couche");
  assert.equal(searchExercises("couché développé")[0].id, "developpe-couche");
  assert.equal(searchExercises("Squat")[0].id, "squat");
  assert.ok(searchExercises("Squat").length >= 8);
  assert.ok(searchExercises("squat").every(e => /squat/i.test(normText([e.name, ...e.aliases].join(" ")))));
  assert.equal(searchExercises("gainage")[0].id, "gainage-planche");
  assert.ok(searchExercises("gainage").some(e => e.id === "gainage-lateral"));
  assert.equal(searchExercises("fentes marchées")[0].id, "fentes-marchees");
  assert.equal(searchExercises("tractions")[0].id, "tractions");
  assert.equal(searchExercises("rameur")[0].id, "rameur");
  assert.equal(searchExercises("burpee")[0].id, "burpees");
  assert.equal(searchExercises("tirage vertical")[0].id, "tirage-vertical");
  assert.equal(searchExercises("souleve terre")[0].id, "souleve-de-terre");
  assert.equal(searchExercises("dc")[0].id, "developpe-couche");
  assert.equal(searchExercises("elevation laterale")[0].id, "elevations-laterales");
  assert.equal(searchExercises("dévloppé couché")[0]?.id, "developpe-couche", "faute de frappe tolérée");
  assert.equal(searchExercises("squat", 3).length, 3);
  assert.equal(searchExercises("").length, 20);
  assert.deepEqual(searchExercises("zzzz introuvable"), []);
  assert.deepEqual(searchExercises(null, 5).length, 5);
});

test("exerciseByName : correspondance floue, undefined en cas de doute", () => {
  assert.equal(exerciseByName("squats")?.id, "squat");
  assert.equal(exerciseByName("dc")?.id, "developpe-couche");
  assert.equal(exerciseByName("développé-couché barre")?.id, "developpe-couche");
  assert.equal(exerciseByName("Développé couché")?.id, "developpe-couche");
  assert.equal(exerciseByName("développé couché haltères")?.id, "developpe-couche-halteres");
  assert.equal(exerciseByName("pompes")?.id, "pompes");
  assert.equal(exerciseByName("Tractions 4x8")?.id, "tractions");
  assert.equal(exerciseByName("fentes marchées")?.id, "fentes-marchees");
  assert.equal(exerciseByName("Hip Thrust")?.id, "hip-thrust");
  assert.equal(exerciseByName("RDL")?.id, "sdt-roumain");
  assert.equal(exerciseByName("soulevé de terre")?.id, "souleve-de-terre");
  assert.equal(exerciseByName("gainage")?.id, "gainage-planche");
  assert.equal(exerciseByName("planche")?.id, "gainage-planche");
  assert.equal(exerciseByName("course fractionnée")?.id, "course-fractionnee");
  assert.equal(exerciseByName("squat")?.id, "squat");
  assert.equal(exerciseByName("leg-curl")?.id, "leg-curl");
  assert.equal(exerciseByName("développé"), undefined, "trop vague");
  assert.equal(exerciseByName("machin truc"), undefined);
  assert.equal(exerciseByName(""), undefined);
  assert.equal(exerciseByName(null), undefined);
  assert.equal(exerciseByName("x".repeat(500)), undefined);
});

test("alternativesFor : listées d'abord, aucune zone à éviter", () => {
  const all = alternativesFor("squat");
  assert.deepEqual(all.slice(0, 3).map(e => e.id), getExercise("squat").alternatives);
  const knee = alternativesFor("squat", ["genou"]);
  assert.ok(knee.length > 0);
  for (const e of knee) assert.ok(!e.zones.includes("genou"), e.id);
  assert.equal(knee[0].id, "hip-thrust");
  for (const e of EXERCISES) {
    for (const z of e.zones) {
      const alts = alternativesFor(e.id, [z]);
      for (const a of alts) {
        assert.ok(!a.zones.includes(z), `${e.id} / ${z} → ${a.id}`);
        assert.notEqual(a.id, e.id);
      }
    }
  }
  assert.deepEqual(alternativesFor("inconnu"), []);
  assert.ok(alternativesFor("developpe-couche", ["epaule"], 3).length <= 3);
});

test("defaultPrescription et exercisesFor", () => {
  assert.deepEqual(defaultPrescription("squat"), { sets: 3, reps: [8, 12], restSec: 90 });
  assert.deepEqual(defaultPrescription("gainage-planche"), { sets: 3, sec: 30, restSec: 45 });
  assert.ok(defaultPrescription("course").sec >= 600);
  const home = exercisesFor(["elastique"]);
  assert.ok(home.length >= 30);
  assert.ok(home.every(e => e.equipment.every(q => ["elastique", "tapis", "chaise"].includes(q))));
});
