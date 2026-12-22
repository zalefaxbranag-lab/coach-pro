// @ts-check
// Français des prénoms : une seule règle d'élision (lib/elision.js), et aucun « de ${prénom} » ni « que ${prénom} » écrit à la
// main dans le code : « Fiche de Antoine », « ce que Inès voit », « le programme d'Yanis » se voient tout de suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deNom, queNom, leMot, duMot, auMot, mots, motOf, tonMot } from "../../src/lib/elision.js";

test("élision : voyelle, h muet, y devant une consonne ; jamais devant Yanis, Hamza ou Thomas", () => {
  for (const n of ["Antoine", "Inès", "Émilie", "Élodie", "Océane", "Œdipe", "Ulysse", "Hugo", "Hugues", "Hélène", "Helena", "Héloïse", "Henri", "Hervé", "Hubert", "Honoré", "Hortense", "Hadrien", "Hippolyte", "Hyacinthe", "Yves", "Yvonne", "Yvan", "Ysée"]) {
    assert.equal(deNom(n), `d'${n}`);
    assert.equal(queNom(n), `qu'${n}`);
  }
  for (const n of ["Thomas", "Julie", "Yanis", "Yann", "Yasmine", "Yohan", "Yoann", "Youssef", "Yaël", "Hamza", "Hakim", "Hassan", "Hicham", "Hind", "Houda", "Hana", "Hannah", "Harry", "Haroun", "Halima", "Hawa", "Wassim", "Ôzge".slice(1)]) {
    assert.equal(deNom(n), `de ${n}`);
    assert.equal(queNom(n), `que ${n}`);
  }
  assert.equal(deNom("  Inès "), "d'Inès");
  assert.equal(deNom("ton élève"), "de ton élève");
  assert.equal(queNom(undefined), "que ");
});

test("mot du coach : l'élève, le client, l'athlète, avec leur article", () => {
  assert.deepEqual(["élève", "client", "athlète"].map(leMot), ["l'élève", "le client", "l'athlète"]);
  assert.deepEqual(["élève", "client", "athlète"].map(duMot), ["de l'élève", "du client", "de l'athlète"]);
  assert.deepEqual(["élève", "client", "athlète"].map(auMot), ["à l'élève", "au client", "à l'athlète"]);
  assert.deepEqual([motOf({ coach: { word: "client" } }), motOf({ coach: {} }), motOf(null)], ["client", "élève", "élève"]);
  assert.deepEqual([mots("client"), mots("athlète"), mots()], ["clients", "athlètes", "élèves"]);
  assert.deepEqual([tonMot({ coach: { word: "client" } }), tonMot({})], ["ton client", "ton élève"]);
});

test("aucun « de » ou « que » suivi d'un prénom sans passer par deNom ou queNom", () => {
  const root = fileURLToPath(new URL("../../src/", import.meta.url));
  /** @type {string[]} */
  const files = [];
  const walk = (/** @type {string} */ d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith(".js") && f !== "icon-data.js") files.push(p); } };
  walk(root);
  // Un prénom : first, who, coach, coachName, x.firstName, shownName(…), nameOf(…), joinFr(names).
  const bad = /\b(?:de|que|lorsque|puisque) \$\{(?:first|who|coach|coachName|whoName|prenom|shownName\(|nameOf\(|joinFr\(name|[\w.]*\bfirstName)\b/i;
  const hits = [];
  for (const p of files) readFileSync(p, "utf8").split("\n").forEach((l, i) => { if (bad.test(l)) hits.push(`${p.slice(root.length)}:${i + 1} ${l.trim().slice(0, 120)}`); });
  assert.deepEqual(hits, []);
  // « de le client », « à le client » : du et au passent par duMot et auMot.
  const art = /\b(?:de|à) \$\{(?:leMot|theWord)\(/i, contracted = [];
  for (const p of files) readFileSync(p, "utf8").split("\n").forEach((l, i) => { if (art.test(l)) contracted.push(`${p.slice(root.length)}:${i + 1}`); });
  assert.deepEqual(contracted, []);
});
