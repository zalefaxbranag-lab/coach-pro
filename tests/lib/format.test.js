// @ts-check
// Typographie et arrondis : unités insécables au rendu, signe et pluriel d'après le nombre affiché, ancienneté au
// calendrier, CSV qui garde les nombres négatifs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { signed, plural, kg, pct, eur, parseEuros } from "../../src/lib/format.js";
import { fmtAgo, fmtTime, fmtDuration, tsAt } from "../../src/lib/dates.js";
import { toCSV } from "../../src/lib/csv.js";
import { frTypo } from "../../src/lib/html.js";

const NB = "\u00a0";

test("signe choisi d'après le nombre affiché : ±0 pour ce qui s'affiche 0", () => {
  assert.deepEqual([signed(0.04), signed(-0.04), signed(0), signed(-0)], ["±0", "±0", "±0", "±0"]);
  assert.deepEqual([signed(0.06), signed(-0.06), signed(1.24), signed(-2)], ["+0,1", "−0,1", "+1,2", "−2"]);
  assert.equal(signed(0.4, 0), "±0");
  assert.equal(signed(NaN), "—");
});

test("pluriel accordé au nombre affiché", () => {
  assert.equal(plural(1.4, "séance"), "1 séance");
  assert.equal(plural(1.5, "séance"), "2 séances");
  assert.equal(plural(0, "séance"), "0 séance", "zéro reste au singulier");
  assert.equal(plural(1, "séance"), "1 séance");
  assert.equal(plural(-3, "kilo"), "-3 kilos");
  assert.equal(plural(1234, "pas", "pas"), "1\u202f234 pas");
});

test("au rendu, aucune unité ne peut commencer une ligne (kg, g, km, m, cm, h, min, s, kcal, %, €)", () => {
  const cases = [
    [kg(72.456), `72,46${NB}kg`],
    [pct(0.85), `85${NB}%`],
    [`moyenne : ${kg(81.6)}/sem.`, `moyenne${NB}: 81,6${NB}kg/sem.`],
    ["Séance de 45 min, 3 km, 12 s, 2 100 kcal, 500 g, 10 m, 30 cm", `Séance de 45${NB}min, 3${NB}km, 12${NB}s, 2 100${NB}kcal, 500${NB}g, 10${NB}m, 30${NB}cm`],
    ["à 18 h 05 puis 1 h 10", `à 18${NB}h${NB}05 puis 1${NB}h${NB}10`],
    ["−1,5 % par semaine", `−1,5${NB}% par semaine`],
    ["bilan du 14 déc.", `bilan du 14${NB}déc.`], // un jour et son mois, d'un seul tenant
    ["depuis le 1er janvier 2026, puis le 5 mai", `depuis le 1er${NB}janvier 2026, puis le 5${NB}mai`],
    [" kg", `${NB}kg`], // nombre rendu dans un nœud à part : `${n} kg`
    [" %", `${NB}%`],
  ];
  for (const [src, want] of cases) assert.equal(frTypo(src), want, JSON.stringify(src));
  assert.equal(frTypo(eur(1250)), eur(1250), "déjà insécable");
});

test("au rendu, les mots ordinaires ne sont pas touchés", () => {
  for (const s of ["3 séances", "2 haltères", "il a 3 semaines", "10 mois", "4 sets", "Note 5 sur 10", "1 grand pas", "3 minutes", "2 heures", "3 marsouins", "2 maisons"]) {
    assert.equal(frTypo(s), s, s);
  }
  assert.equal(frTypo("Prêt ? Oui !"), `Prêt${NB}? Oui${NB}!`, "ponctuation inchangée");
  assert.equal(frTypo("« Bravo »"), `«${NB}Bravo${NB}»`);
});

test("fmtTime et fmtDuration rendus sans coupure", () => {
  const ts = tsAt("2026-12-21", 18, 5, "Europe/Paris");
  assert.equal(frTypo(fmtTime(ts, "Europe/Paris")), `18${NB}h${NB}05`);
  assert.equal(frTypo(fmtDuration(70)), `1${NB}h${NB}10`);
  assert.equal(frTypo(fmtDuration(45)), `45${NB}min`);
});

test("ancienneté au calendrier : hier, c'est la veille, pas « il y a 24 h ± 12 »", () => {
  const tz = "Europe/Paris";
  // Décembre 2026 à Paris = UTC+1.
  const at = (/** @type {number} */ day, /** @type {number} */ h, /** @type {number} */ mi = 0) => Date.UTC(2026, 11, day, h - 1, mi);
  const now = at(23, 8); // mercredi 23 à 8 h
  assert.equal(fmtAgo(now - 20000, now, tz), "à l'instant");
  assert.equal(fmtAgo(now - 12 * 60000, now, tz), "il y a 12 min");
  assert.equal(fmtAgo(at(23, 5), now, tz), "il y a 3 h");
  assert.equal(fmtAgo(at(23, 0, 10), now, tz), "il y a 8 h", "même jour");
  assert.equal(fmtAgo(at(22, 9), now, tz), "hier", "mardi 9 h (23 h avant)");
  assert.equal(fmtAgo(at(22, 0, 30), now, tz), "hier", "mardi 0 h 30 (31 h avant)");
  assert.equal(fmtAgo(at(21, 22), now, tz), "il y a 2 j", "lundi 22 h (34 h avant) : avant-hier");
  assert.equal(fmtAgo(at(20, 12), now, tz), "il y a 3 j");
  const night = at(23, 1); // 1 h du matin : la soirée d'hier reste en heures
  assert.equal(fmtAgo(at(22, 22), night, tz), "il y a 3 h");
  assert.equal(fmtAgo(at(22, 10), night, tz), "hier");
  assert.equal(fmtAgo(Date.UTC(2026, 9, 1, 10), now, tz), "il y a 3 mois");
  assert.equal(fmtAgo(now + 5000, now, tz), "à l'instant", "horloge en avance");
  assert.match(fmtAgo(now - 3 * 86400000, now), /^il y a [234] j$/, "fuseau de l'appareil par défaut");
});

test("CSV : un nombre négatif reste un nombre, un texte qui commence par - ou = est neutralisé", () => {
  const csv = toCSV([[-3.5, 72.5, "=SOMME(A1)", "-note", NaN, null]]);
  assert.equal(csv, "\uFEFF-3,5;72,5;'=SOMME(A1);'-note;;");
});

test("montants : séparateurs de milliers à la française comme à l'anglaise, jamais d'exposant", () => {
  /** @type {[string, number][]} */
  const ok = [
    ["1500", 1500], ["1 500", 1500], ["1\u00a0500", 1500], ["1\u202f500 €", 1500], ["1.500", 1500], ["21.000", 21000],
    ["1,500", 1500], ["1'500", 1500], ["1.500,50", 1500.5], ["1,500.50", 1500.5], ["1.000.000", 1000000],
    ["59,90", 59.9], ["59.9", 59.9], ["1,5", 1.5], ["1.5", 1.5], ["0,500", 0.5], [",5", 0.5], ["12,", 12],
    ["150 €", 150], ["€150", 150], ["150 euros", 150], ["150EUR", 150], ["0", 0], ["34,805", 34805],
  ];
  for (const [src, want] of ok) {
    if (Number.isNaN(want)) assert.ok(Number.isNaN(parseEuros(src)), src);
    else assert.equal(parseEuros(src), want, src);
  }
  for (const bad of ["1e3", "1E3", "-5", "1/2", "abc", "", " ", ".", "1.50.0", "1.5000", "1.5,5", "12 €50", "0x10", "Infinity", "1'5"]) {
    assert.ok(Number.isNaN(parseEuros(bad)), JSON.stringify(bad));
  }
  assert.equal(parseEuros(59.899), 59.9, "nombre : arrondi au centime");
  assert.ok(Number.isNaN(parseEuros(NaN)));
});
