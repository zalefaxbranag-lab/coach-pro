// @ts-check
// Nom vu par l'élève (CP-17, CP-20) : le titre d'un document ou d'un modèle sans prénom d'élève, sans remarque interne
// ni capitales ; prénoms repérés comme mots entiers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanProgramName, calmCaps, firstNamesIn } from "../../src/domain/program.js";

const FIRST = ["Nadia", "Karim", "Julie", "Anaïs", "Marie-Claire", "Paul"];
/** @param {string} n */
const clean = n => cleanProgramName(n, { firstNames: FIRST }).name;

test("cleanProgramName : prénoms, remarque « ⚠ », « (ma version) », « PROG » et capitales retirés", () => {
  assert.deepEqual(cleanProgramName("NADIA — reprise ⚠ genou G", { firstNames: FIRST }), { name: "Reprise", removed: ["genou G", "NADIA"] });
  assert.equal(clean("PROG FORCE – Karim – bloc 3"), "Force – bloc 3");
  assert.equal(clean("Full body progressif (ma version)"), "Full body progressif");
  assert.equal(clean("Programme de Julie"), "Programme");
  assert.equal(clean("Bloc d'Anaïs - S1 à S4"), "Bloc – S1 à S4");
  assert.equal(clean("Marie-Claire : remise en forme"), "Remise en forme");
  assert.equal(clean("FULL BODY DÉBUTANT"), "Full body débutant");
  assert.equal(clean("SÈCHE EMOM"), "Sèche EMOM", "sigles gardés en capitales");
  assert.equal(clean("Nadia"), "", "rien d'autre qu'un prénom : vide (l'appelant garde le sien)");
});

test("cleanProgramName : un nom propre ne bouge pas ; un prénom dans un autre mot n'est pas un prénom", () => {
  for (const n of ["Haut / Bas", "Full body débutant", "Force 5×5", "Reprise en douceur (50 ans et +)"]) assert.deepEqual(cleanProgramName(n, { firstNames: FIRST }), { name: n, removed: [] }, n);
  assert.equal(clean("Pauline force"), "Pauline force", "« Paul » n'est pas dans « Pauline »");
  assert.equal(cleanProgramName("PROG FORCE – Karim").name, "Force – Karim", "sans liste de prénoms : seulement la forme");
});

test("calmCaps : casse normale pour un nom en capitales, le reste inchangé", () => {
  assert.equal(calmCaps("LUNDI"), "Lundi");
  assert.equal(calmCaps("SÉANCE A"), "Séance A", "lettre de séance gardée");
  assert.equal(calmCaps("BLOC B - 4 SEMAINES"), "Bloc B - 4 semaines");
  assert.equal(calmCaps("PROGRAMME A LA MAISON"), "Programme à la maison", "« A » devant un mot : « à »");
  assert.equal(calmCaps("Séance A"), "Séance A");
  assert.equal(calmCaps("DC"), "DC", "un sigle court reste");
  assert.equal(calmCaps("Rowing 1 bras DM"), "Rowing 1 bras DM");
});

test("firstNamesIn : mots entiers, accents et casse ignorés", () => {
  assert.deepEqual(firstNamesIn("Force – KARIM", ["Karim", "Julie"]), ["Karim"]);
  assert.deepEqual(firstNamesIn("programme d'anais", ["Anaïs"]), ["Anaïs"]);
  assert.deepEqual(firstNamesIn("Pauline", ["Paul"]), []);
  assert.deepEqual(firstNamesIn("Haut / Bas", FIRST), []);
});
