// Tests de la bibliothèque d'exercices (node:test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXERCISES, EQUIPMENT, getExercise, searchExercises, exerciseByName, gearIn, alternativesFor, normText, defaultPrescription, exercisesFor, isPerHand, isFeasible, feasibleAlternative, suggestExercise, exercisesNamed, exerciseSaid, linkDoubt, GEAR_FILTERS, SPARE_FILTERS } from "../../src/domain/exercises.js";
import { ZONE_IDS, ZONES, zoneLabel, isZone } from "../../src/domain/zones.js";
import { howTo, HOWTO_IDS } from "../../src/domain/howto.js";
import { exerciseIn } from "../../src/engine/hard-replies.js";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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
  // La tête se note comme douleur (« J'ai mal »), jamais comme zone à ménager ni comme zone d'un exercice.
  assert.ok(isZone("genou") && isZone("tete") && !isZone("trapeze"));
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

test("noms : le français d'abord, l'ancien nom anglais entre parenthèses ; l'ancien et le nouveau nom sont reconnus", () => {
  /** Ancien nom affiché (anglais ou anglicisme peu connu d'une débutante), par id. */
  const OLD = {
    "sdt-trap-bar": "Soulevé de terre trap bar", "good-morning": "Good morning", "kickback-poulie": "Kickback fessier à la poulie",
    "leg-extension": "Leg extension", "leg-curl": "Leg curl", "leg-curl-ballon": "Leg curl au ballon", nordic: "Nordic curl",
    "pec-deck": "Pec deck", "reverse-pec-deck": "Pec deck inversé", "face-pull": "Face pull", "rowing-t": "Rowing T-bar",
    "kickback-triceps": "Kickback triceps", "dead-bug": "Dead bug", "bird-dog": "Bird dog", pallof: "Pallof press",
    "russian-twist": "Russian twist", thruster: "Thruster", "wall-ball": "Wall ball", "mountain-climbers": "Mountain climbers",
    "jumping-jacks": "Jumping jacks", "jacks-sans-saut": "Jumping jacks sans saut", "medecine-ball-slam": "Slam ball",
  };
  assert.equal(getExercise("dead-bug")?.name, "Insecte mort (dead bug)");
  for (const [id, old] of Object.entries(OLD)) {
    const e = getExercise(id);
    assert.ok(e, id);
    const m = e.name.match(/^([^()]+) \(([^()]+)\)$/);
    assert.ok(m, `${id} : « ${e.name} » n'est pas « nom français (nom anglais) »`);
    assert.equal(exerciseByName(old)?.id, id, `ancien nom « ${old} »`);
    assert.equal(exerciseByName(m[1])?.id, id, `nom français « ${m[1]} »`);
    assert.equal(searchExercises(old)[0]?.id, id, `recherche « ${old} »`);
    assert.equal(searchExercises(m[1])[0]?.id, id, `recherche « ${m[1]} »`);
  }
  const ENGLISH_FIRST = /^(?:leg|dead|bird|face|pec|nordic|russian|wall|mountain|jumping|slam|good|kickback|pallof|thruster|reverse|single|cable|lat|chest|shoulder|incline|front|rear|hanging|bench|bent|seated|overhead|hammer|preacher|skull|step|walking|bulgarian|pistol|split|calf|farmer|suitcase|woodchop|ab|plank|side|wrist|push|pull up|chin|deadlift|romanian)\b/i;
  for (const e of EXERCISES) {
    assert.ok(!ENGLISH_FIRST.test(e.name), `nom anglais en premier : ${e.name}`);
    if (/[()]/.test(e.name)) assert.match(e.name, /^[^()]+ \([^()]+\)$/, `une seule parenthèse, à la fin : ${e.name}`);
    assert.ok(e.name.length <= 45, `nom trop long : ${e.name}`);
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
  // replis sur les fiches réelles de coachs : abréviations, précisions, matériel en plus, noms anglais en « -ups »
  const real = {
    "DC barre": "developpe-couche", "DI haltères": "developpe-incline-halteres", "HT": "hip-thrust", "Swing KB": "kettlebell-swing",
    "Squat PDC": "squat-pdc", "Dips PDC": "dips", "Tirage vertical prise neutre": "tirage-vertical", "Tractions prise neutre": "tractions",
    "Tirage vertical prise serrée": "tirage-vertical-serre", "Fentes marchées haltères": "fentes-marchees", "Pompes poids du corps": "pompes",
    "pull-ups": "tractions", "kipping pull-ups": "tractions", "chin-ups": "tractions-supination", "push-ups": "pompes",
    "toes-to-bar": "toes-to-bar", "T2B": "toes-to-bar", "double-unders": "double-unders", "DU": "double-unders", "hollow rocks": "hollow",
    "relevé de jambes suspendu": "releve-jambes-suspendu", "Relevé de jambes": "releve-jambes",
  };
  for (const [n, id] of Object.entries(real)) assert.equal(exerciseByName(n)?.id, id, n);
  assert.notEqual(exerciseByName("Squat haltères")?.id, "squat", "le matériel nommé n'est jamais ignoré pour un exercice qui ne l'utilise pas");
  assert.equal(exerciseByName("Squat élastique"), undefined, "squat barre n'utilise pas d'élastique : doute");
  assert.equal(exerciseByName("Curl HT"), undefined, "une abréviation d'exercice ne compte qu'en premier mot");
  assert.equal(exerciseByName("Développé prise large"), undefined, "sans la précision, reste trop vague");
  assert.equal(exerciseByName("DM incliné haltères"), undefined, "militaire ou incliné : doute");
  assert.deepEqual(gearIn("Fentes marchées haltères"), ["halteres"]);
  assert.deepEqual(gearIn("Rowing DB + KB"), ["halteres", "kettlebell"]);
  assert.deepEqual(gearIn("Squats"), []);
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

test("perHand : la charge se lit par haltère seulement quand chaque main tient la sienne", () => {
  for (const id of ["developpe-couche-halteres", "elevations-laterales", "curl-halteres", "fentes-marchees", "sdt-roumain-halteres", "rowing-haltere", "farmer-walk"]) {
    assert.equal(isPerHand(id), true, id);
    assert.equal(getExercise(id).perHand, true, id);
  }
  for (const id of ["squat-goblet", "squat-sumo", "kettlebell-swing", "pullover-haltere", "extension-triceps-nuque", "squat", "developpe-couche", "pompes", "course"]) {
    assert.equal(isPerHand(id), false, id);
    assert.equal(getExercise(id).perHand, undefined, id);
  }
  for (const v of ["inconnu", undefined, null, 42]) assert.equal(isPerHand(v), false);
  for (const e of EXERCISES.filter(x => x.perHand)) {
    assert.equal(e.load, "charge", `${e.id} : une charge`);
    assert.ok(e.equipment.includes("halteres") || e.equipment.includes("kettlebell"), `${e.id} : haltères ou kettlebell`);
  }
  // Tous les exercices chargés aux haltères ou à la kettlebell ont été tranchés : la liste des « une seule charge » est courte et voulue.
  const single = EXERCISES.filter(e => !e.perHand && e.load === "charge" && (e.equipment.includes("halteres") || e.equipment.includes("kettlebell"))).map(e => e.id).sort();
  assert.deepEqual(single, ["extension-triceps-nuque", "kettlebell-swing", "pullover-haltere", "souleve-de-terre-kettlebell", "squat-goblet", "squat-sumo"]);
});

test("feasibleAlternative : première alternative faisable avec le matériel, puis même mouvement ; jamais l'exercice lui-même", () => {
  assert.equal(feasibleAlternative("squat", ["halteres"])?.id, "squat-goblet", "alternative listée d'abord");
  assert.equal(feasibleAlternative("tirage-horizontal", ["halteres", "banc"])?.id, "rowing-haltere");
  assert.equal(feasibleAlternative("tirage-horizontal", ["elastique"])?.id, "rowing-elastique");
  assert.equal(feasibleAlternative("presse-cuisses", [])?.id, "squat-pdc", "même mouvement, à défaut d'alternative listée");
  assert.equal(feasibleAlternative("developpe-couche", ["halteres"])?.id, "pompes");
  assert.equal(feasibleAlternative("leg-curl", ["swiss_ball"])?.id, "leg-curl-ballon");
  assert.equal(feasibleAlternative("tractions", []), null, "rien de faisable");
  assert.equal(feasibleAlternative("inconnu", ["barre"]), null);
  assert.equal(feasibleAlternative("squat", /** @type {any} */ (null))?.id, "squat-pdc", "sans matériel : poids du corps");
  const knee = feasibleAlternative("squat", ["halteres", "barre", "banc", "machine"], ["genou"]);
  assert.ok(knee && !knee.zones.includes("genou"), knee?.id);
  for (const e of EXERCISES) {
    for (const eq of [[], ["halteres"], ["elastique", "tapis"], ["barre", "banc", "rack"], EQUIPMENT.map(q => q.id)]) {
      const a = feasibleAlternative(e.id, eq);
      if (!a) continue;
      assert.notEqual(a.id, e.id, e.id);
      assert.ok(isFeasible(a.id, eq), `${e.id} → ${a.id} avec ${eq.join(", ")}`);
      assert.ok(e.alternatives.includes(a.id) || a.pattern === e.pattern, `${e.id} → ${a.id}`);
    }
  }
  assert.equal(isFeasible("pompes", []), true);
  assert.equal(isFeasible("pont-fessier", []), true, "le tapis compte toujours comme disponible");
  assert.equal(isFeasible("squat", ["barre"]), false, "il manque le rack");
  assert.equal(isFeasible("inconnu", ["barre"]), false);
});

test("Comment faire ? : une fiche pour chacun des exercices, ni plus ni moins", () => {
  assert.equal(EXERCISES.length, 187);
  assert.deepEqual([...HOWTO_IDS].sort(), EXERCISES.map(e => e.id).sort());
  for (const e of EXERCISES) assert.ok(howTo(e.id), e.id);
  for (const x of ["inconnu", "", null, undefined, 42, "toString", "__proto__", "constructor"]) assert.equal(howTo(/** @type {any} */ (x)), null, String(x));
});

test("Comment faire ? : 2 ou 3 consignes courtes, une erreur fréquente, à quoi ça sert", () => {
  for (const e of EXERCISES) {
    const h = /** @type {NonNullable<ReturnType<typeof howTo>>} */ (howTo(e.id));
    assert.ok(h.steps.length >= 2 && h.steps.length <= 3, `${e.id} : ${h.steps.length} consignes`);
    assert.equal(new Set(h.steps).size, h.steps.length, `${e.id} : consigne en double`);
    for (const s of h.steps) assert.ok(s.length <= 90, `${e.id} : consigne de ${s.length} caractères : « ${s} »`);
    assert.ok(h.mistake.length <= 100, `${e.id} : erreur de ${h.mistake.length} caractères`);
    assert.ok(h.why.length <= 100, `${e.id} : « pourquoi » de ${h.why.length} caractères`);
    for (const t of [...h.steps, h.mistake, h.why]) {
      assert.ok(t.length >= 15 && t === t.trim(), `${e.id} : texte vide ou mal coupé : « ${t} »`);
      assert.match(t, /^[A-ZÀÂÉÈÊÎÔÛÇ0-9]/, `${e.id} : majuscule au début : « ${t} »`);
      assert.match(t, /\.$/, `${e.id} : point final : « ${t} »`);
      assert.ok(!/\b(RPE|RIR|EMOM|AMRAP|reps?|core|fitness|stretching|warm-?up)\b/i.test(t.replace(/repère/g, "")), `${e.id} : jargon : « ${t} »`);
    }
    assert.notEqual(h.mistake, h.why, e.id);
  }
});

test("Comment faire ? : renvoie une copie, et le module n'est importé par rien au démarrage", () => {
  const a = /** @type {NonNullable<ReturnType<typeof howTo>>} */ (howTo("squat"));
  a.steps.push("Modifié.");
  a.steps[0] = "Modifié.";
  assert.equal(howTo("squat")?.steps.length, 3);
  assert.notEqual(howTo("squat")?.steps[0], "Modifié.");
  const src = fileURLToPath(new URL("../../src", import.meta.url));
  const walk = (/** @type {string} */ d) => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  for (const f of walk(src).filter(p => p.endsWith(".js"))) {
    const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
    assert.ok(!/(?:^|[\s;])(?:import|export)\s[^"'`]*?from\s*["'][^"']*howto\.js["']/m.test(code), `${f} importe howto.js au démarrage : utilise await import(...)`);
  }
  const howtoCode = readFileSync(join(src, "domain/howto.js"), "utf8");
  assert.ok(!/^\s*import\s/m.test(howtoCode), "howto.js n'importe rien");
});

test("matériel : un appui facultatif n'est jamais exigé (rowing haltère buste penché, ou une main sur une chaise)", () => {
  assert.deepEqual(getExercise("rowing-haltere")?.equipment, ["halteres"], "haltère(s) seulement : le banc est facultatif");
  for (const id of ["rowing-haltere", "developpe-epaules-halteres", "developpe-arnold", "fentes-bulgares"]) {
    assert.equal(isFeasible(id, ["halteres"]), true, `${id} : des haltères suffisent`);
    assert.ok(exercisesFor(["halteres"]).some(e => e.id === id), id);
  }
  for (const id of ["dips-banc", "pompes-inclinees", "pompes-pieds-sureleves", "copenhague", "squat-une-jambe"]) {
    assert.equal(isFeasible(id, []), true, `${id} : une chaise suffit`);
  }
  assert.equal(feasibleAlternative("tirage-horizontal", ["halteres"])?.id, "rowing-haltere");
  // Le banc reste exigé quand il fait l'exercice : allongé, incliné, poitrine ou dos appuyés.
  for (const id of ["developpe-couche-halteres", "developpe-incline-halteres", "ecarte-halteres", "pullover-haltere", "rowing-poitrine-appuyee", "curl-incline", "hip-thrust", "extension-lombaires"]) {
    assert.ok(getExercise(id)?.equipment.includes("banc"), id);
  }
  // Ce que la consigne ou la fiche dit faisable sur une chaise n'exige ni banc ni box.
  for (const e of EXERCISES) {
    const h = howTo(e.id);
    const text = normText([/** @type {any} */ (e).cue || "", ...(h ? h.steps : [])].join(" "));
    if (/\bchaise\b/.test(text)) assert.ok(!e.equipment.includes("banc") && !e.equipment.includes("box"), `${e.id} : ${e.equipment.join(", ")}`);
  }
  assert.match(howTo("rowing-haltere")?.steps[0] || "", /buste penché.*banc ou une chaise/i);
});

test("recherche du coach : sigles, fautes de frappe, mots collés et matériel comme à l'import (CP-10, CP-19)", () => {
  const first = (/** @type {string} */ q) => searchExercises(q, 5)[0]?.id;
  const cases = {
    "HT": "hip-thrust", "hipthrust": "hip-thrust", "DM": "developpe-militaire", "DC incliné": "developpe-incline",
    "squat PDC": "squat-pdc", "pompes PDC": "pompes", "KB goblet": "squat-goblet", "tirage élastik": "rowing-elastique",
    "HT au sol": "pont-fessier", "SDT KB": "souleve-de-terre-kettlebell", "rowing 1 bras DM": "rowing-haltere",
    "presse militaire": "developpe-militaire", "Dév. militaire": "developpe-militaire", "squatte": "squat", "squat maison": "squat-pdc",
  };
  for (const [q, id] of Object.entries(cases)) assert.equal(first(q), id, q);
  // le matériel nommé écarte ce qui ne l'utilise pas
  assert.ok(searchExercises("squat PDC", 40).every(e => isFeasible(e.id, []) || e.load === "poids_du_corps"), "squat PDC");
  assert.ok(searchExercises("KB", 40).every(e => e.equipment.includes("kettlebell") || /kettlebell/.test(normText(e.aliases.join(" ")))), "KB");
  assert.ok(searchExercises("élastique", 40).length >= 6);
  // « sans matériel », « maison » : tout ce qui se fait sans matériel, les plus courants d'abord
  for (const q of ["sans matériel", "maison", "à la maison"]) {
    const r = searchExercises(q, 200);
    assert.ok(r.length >= 40, q);
    assert.ok(r.every(e => isFeasible(e.id, [])), q);
    assert.equal(r[0].id, "pompes", q);
  }
  // une faute de deux lettres n'est tolérée qu'entre mots longs : « traîneau » trouve le traîneau, jamais un vélo
  // (« home trainer ») (CP-33)
  for (const q of ["traîneau", "traineau", "Traîneaux", "sled", "prowler"]) {
    const r = searchExercises(q);
    assert.equal(r[0]?.id, "poussee-traineau", q);
    assert.ok(r.every(e => e.equipment.includes("traineau")), `${q} : ${r.map(e => e.id).join(", ")}`);
  }
  assert.deepEqual(searchExercises("traîneau").map(e => e.id), ["poussee-traineau", "tirage-traineau"]);
  assert.equal(searchExercises("sled pull")[0]?.id, "tirage-traineau");
  assert.equal(searchExercises("tirage traîneau")[0]?.id, "tirage-traineau");
  assert.equal(exerciseByName("Poussée de traîneau")?.id, "poussee-traineau");
  // « Tu voulais dire… ? » quand rien ne correspond
  assert.deepEqual(searchExercises("step up bas"), []);
  assert.equal(suggestExercise("step up bas")?.id, "step-up");
  assert.equal(suggestExercise("traîneau")?.id, "poussee-traineau");
  assert.deepEqual(searchExercises("parachute"), []);
  assert.equal(suggestExercise("parachute"), undefined);
  assert.equal(suggestExercise(""), undefined);
});

test("filtres du choix d'exercice : matériel et zone à ménager (CP-11)", () => {
  assert.deepEqual(GEAR_FILTERS.map(f => f.id), ["aucun", "elastique", "halteres", "kettlebell", "chaise", "machine"]);
  const none = searchExercises("", 500, { gear: "aucun" });
  assert.ok(none.length >= 50 && none.every(e => isFeasible(e.id, [])));
  assert.equal(none[0].id, "pompes", "les plus courants d'abord");
  const band = searchExercises("", 500, { gear: "elastique" });
  assert.ok(band.length >= 6 && band.every(e => e.equipment.includes("elastique") || /elastique/.test(normText([e.name, ...e.aliases].join(" ")))));
  assert.ok(searchExercises("", 500, { gear: "kettlebell" }).some(e => e.id === "squat-goblet"), "le squat goblet se fait aussi à la kettlebell");
  assert.ok(searchExercises("", 500, { gear: "chaise" }).every(e => e.equipment.some(q => ["chaise", "banc", "box"].includes(q))));
  assert.ok(searchExercises("", 500, { gear: "machine" }).every(e => e.equipment.some(q => q === "machine" || q === "poulie")));
  assert.deepEqual(SPARE_FILTERS.map(f => f.id), ["genou", "bas_dos"]);
  const knees = searchExercises("squat", 500, { spare: ["genou"] });
  assert.ok(knees.every(e => !e.zones.includes("genou")));
  const both = searchExercises("", 500, { gear: "aucun", spare: ["genou", "bas_dos"] });
  assert.ok(both.length > 10 && both.every(e => isFeasible(e.id, []) && !e.zones.includes("genou") && !e.zones.includes("bas_dos")));
  assert.equal(searchExercises("pompes", 5, { gear: "aucun" })[0].id, "pompes");
});

test("import : le matériel précisé n'est jamais ignoré, une liaison devinée est à vérifier (CP-04, CP-19)", () => {
  const cases = {
    "HT au sol": "pont-fessier", "SDT KB": "souleve-de-terre-kettlebell", "SDT KB 12kg": "souleve-de-terre-kettlebell",
    "Soulevé de terre kettlebell": "souleve-de-terre-kettlebell", "Tirage élastik": "rowing-elastique", "Dév. militaire": "developpe-militaire",
    "DVP couché": "developpe-couche", "Presse militaire": "developpe-militaire", "KB goblet": "squat-goblet", "Hipthrust": "hip-thrust",
    "Squat maison": "squat-pdc", "Gainage au sol": "gainage-planche", "Rowing 1 bras DM": "rowing-haltere", "Curl DM": "curl-halteres",
  };
  for (const [n, id] of Object.entries(cases)) assert.equal(exerciseByName(n)?.id, id, n);
  // un matériel que l'exercice trouvé n'utilise pas : libre plutôt qu'un autre exercice
  for (const n of ["Rowing KB", "Hip thrust élastique", "Développé couché kettlebell"]) assert.equal(exerciseByName(n), undefined, n);
  assert.deepEqual(gearIn("DM"), [], "DM en premier mot : développé militaire, pas des haltères");
  assert.deepEqual(gearIn("Rowing 1 bras DM"), ["halteres"]);
  // à vérifier : seulement quand le nom ne désigne pas l'exercice mot pour mot
  for (const [n, id] of [["HT au sol", "pont-fessier"], ["SDT KB", "souleve-de-terre-kettlebell"], ["DC haltères", "developpe-couche-halteres"], ["Pompes au mur", "pompes-murales"], ["squats", "squat"]]) {
    assert.equal(linkDoubt(n, id), null, n);
  }
  assert.equal(linkDoubt("Rowing 1 bras DM", "rowing-haltere"), null, "alias « rowing un bras » + des haltères : sûr");
  assert.equal(linkDoubt("Squat chaise PDC", "assis-debout"), null);
  assert.deepEqual(linkDoubt("Step up bas", "step-up"), { gear: [] }, "« bas » n'est dans aucun nom : à vérifier");
  assert.deepEqual(linkDoubt("Rowing 1 bras DM", "rowing-barre"), { gear: ["halteres"] });
  assert.deepEqual(linkDoubt("SDT KB", "souleve-de-terre"), { gear: ["kettlebell"] });
  assert.equal(linkDoubt("Squat", "inconnu"), null);
  assert.equal(linkDoubt("", "squat"), null);
});

test("programmes par exercice : ce que la requête nomme vraiment (CP-21)", () => {
  assert.deepEqual(exercisesNamed("DC").map(e => e.id), ["developpe-couche", "developpe-couche-halteres", "developpe-couche-serre"]);
  assert.deepEqual(exercisesNamed("HT").map(e => e.id), ["hip-thrust"]);
  assert.equal(exercisesNamed("PDC")[0]?.id, "squat-pdc");
  assert.ok(exercisesNamed("squat").length >= 8);
  assert.deepEqual(exercisesNamed("dévloppé"), [], "rien d'approché");
  assert.deepEqual(exercisesNamed(""), []);
});

test("alternatives dans l'éditeur : même matériel d'abord pour un exercice fait hors de la salle (CP-28)", () => {
  const home = alternativesFor("assis-debout", [], 8, { sameGear: true });
  const fit = (/** @type {import("../../src/domain/exercises.js").Exercise} */ e) => isFeasible(e.id, ["chaise"]);
  assert.deepEqual(home.slice(0, 3).map(e => e.id), ["squat-pdc", "pont-fessier", "chaise-murale"]);
  // plus facile d'abord : les exercices exigeants (pistol, Copenhague, sauts) viennent après les autres
  assert.deepEqual(home.slice(3, 6).map(e => e.id), ["presse-cuisses", "pont-fessier-une-jambe", "abduction-allongee"]);
  assert.ok(!home.some(e => ["squat", "squat-avant"].includes(e.id)), home.map(e => e.id).join(", "));
  const firstMiss = home.findIndex(e => !fit(e));
  assert.ok(firstMiss < 0 || home.slice(firstMiss).every(e => !fit(e) || !getExercise("assis-debout")?.alternatives.includes(e.id)));
  // un exercice de salle garde l'ordre choisi (alternatives listées d'abord)
  assert.deepEqual(alternativesFor("squat", [], 3, { sameGear: true }).map(e => e.id), getExercise("squat")?.alternatives);
  // un exercice à l'élastique garde ses alternatives listées avant les exercices d'un autre mouvement
  assert.deepEqual(alternativesFor("rowing-elastique", [], 3, { sameGear: true }).map(e => e.id), ["rowing-haltere", "tirage-horizontal", "rowing-trx"]);
  // sans l'option : inchangé
  assert.deepEqual(alternativesFor("assis-debout", [], 3).map(e => e.id), getExercise("assis-debout")?.alternatives);
});

test("bibliothèque : les exercices de base qui manquaient (CP-33)", () => {
  const cases = {
    "soulevé de terre kettlebell": "souleve-de-terre-kettlebell", "épaulé": "power-clean", "power clean": "power-clean",
    "arraché": "arrache", "snatch": "arrache", "rowing menton": "rowing-menton", "presse militaire": "developpe-militaire",
    "oblique": "crunch-oblique", "périnée": "contraction-perinee",
  };
  for (const [q, id] of Object.entries(cases)) assert.equal(searchExercises(q)[0]?.id, id, q);
  assert.equal(isPerHand("souleve-de-terre-kettlebell"), false, "une seule kettlebell, à deux mains");
  assert.equal(getExercise("contraction-perinee")?.load, "aucune");
  assert.equal(isFeasible("contraction-perinee", []), true);
});

test("recherche « débutant », « facile », « doux » : des exercices simples, jamais rien (CP-11)", () => {
  const ids = (/** @type {string} */ q, /** @type {any} */ f) => searchExercises(q, 40, f).map(e => e.id);
  // seul : une séance complète de base, renforcement d'abord, puis cardio doux et mobilité
  for (const q of ["débutant", "Débutante", "débutants", "facile", "exercices faciles", "novice", "simple", "débuter"]) {
    const r = ids(q);
    assert.equal(r.length, 40, q);
    assert.ok(r.includes("squat-pdc") && r.includes("pompes-inclinees") && r.includes("marche-rapide") && r.includes("chat-vache"), q);
    for (const id of ["burpees", "souleve-de-terre", "squat", "nordic", "tractions", "box-jump", "double-unders"]) assert.ok(!r.includes(id), `${q} : ${id}`);
  }
  assert.equal(ids("débutant")[0], "squat-pdc");
  // avec un mot : le même mouvement, en version simple
  assert.deepEqual(new Set(ids("pompes débutant")), new Set(["pompes-genoux", "pompes-inclinees", "pompes-murales"]));
  assert.deepEqual(new Set(ids("pompes faciles")), new Set(["pompes-genoux", "pompes-inclinees", "pompes-murales"]));
  assert.ok(ids("squat débutant").includes("squat-pdc") && !ids("squat débutant").includes("squat"));
  // un nom qui contient le mot reste devant ; « doux » ne remonte pas « double-unders »
  assert.equal(ids("gainage facile")[0], "gainage-planche-genoux");
  assert.deepEqual(ids("burpees doux"), ["burpees-sans-saut"]);
  assert.equal(ids("doux")[0], "burpees-sans-saut");
  assert.ok(!ids("doux").includes("double-unders"));
  // zone, matériel et filtres du choix d'exercice s'ajoutent à la condition
  assert.ok(ids("débutant cardio").length >= 5 && ids("débutant cardio").every(id => getExercise(id)?.region === "cardio"));
  assert.ok(ids("débutant mobilité").length >= 5 && ids("débutant mobilité").every(id => getExercise(id)?.region === "mobilite"));
  assert.ok(ids("débutant élastique").every(id => getExercise(id)?.equipment.includes("elastique")));
  assert.ok(ids("débutant maison").every(id => isFeasible(id, [])));
  assert.ok(ids("débutant", { gear: "aucun" }).every(id => isFeasible(id, [])));
  assert.ok(ids("débutant", { spare: ["genou"] }).every(id => !getExercise(id)?.zones.includes("genou")));
  // sans le mot, rien ne change
  assert.equal(searchExercises("pompes")[0]?.id, "pompes");
  assert.equal(searchExercises("squat")[0]?.id, "squat");
});

test("exerciseSaid : un exercice nommé dans une phrase, pas un mot de tous les jours à une lettre près", () => {
  for (const [said, id] of [["squat goblet", "squat-goblet"], ["fentes", "fentes-marchees"], ["développé couché", "developpe-couche"], ["tirage vertical", "tirage-vertical"], ["pompes", "pompes"], ["planche", "gainage-planche"], ["presse", "presse-cuisses"], ["vélo", "velo"], ["hip thrust", "hip-thrust"], ["soulevé de terre roumain", "sdt-roumain"]])
    assert.equal(exerciseSaid(said)?.id, id, said);
  for (const said of ["super", "salade", "écart", "plan", "carte", "les courses", "une chaise", "ça marche pas", "selle vélo", "match", "nuage", "pente"]) assert.equal(exerciseSaid(said), undefined, said);
  // Dans la phrase entière : le premier exercice nommé, ou rien.
  for (const [said, id] of [["trop dur les fentes", "fentes-marchees"], ["les pompes et le gainage", "pompes"], ["j'ai fait la presse a cuisses", "presse-cuisses"]]) assert.equal(exerciseIn(said)?.id, id, said);
  for (const said of ["c'etait super dur", "j'ai fait les courses", "mon plan de la semaine", "une salade et du pain", "le match etait long"]) assert.equal(exerciseIn(said), null, said);
});
