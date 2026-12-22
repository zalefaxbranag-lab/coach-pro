// @ts-check
/**
 * Dictée sans IA : les nombres dits à voix haute, la nuit, la pesée, les habitudes chiffrées, et ce qui se comprend sans se noter. Chaque
 * phrase a été dite (ou aurait pu l'être) par un vrai élève ; `null` : au moindre doute, rien.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spoken, wordValue, numOf } from "../../src/ai/spoken.js";
import { readNights } from "../../src/ai/nights.js";
import { readWeighIns, bareWeight } from "../../src/ai/weigh-read.js";
import { habitGoal, readCounts, readWalk, saidPlain } from "../../src/ai/habit-read.js";
import { hintsIn } from "../../src/ai/hints.js";
import { splitText, sortPains, readPains, unsurePains, betterPains } from "../../src/ai/pains.js";

/** Le texte normalisé, comme la dictée. @param {string} text */
function normMap(text) {
  let n = "", i = 0;
  /** @type {number[]} */
  const map = [];
  for (const ch of text) {
    const t = (ch === "œ" ? "oe" : ch === "’" ? "'" : ch.toLowerCase()).normalize("NFD").replace(/[\u0300-\u036f]/g, "") || " ";
    for (const c of t) { n += c; map.push(i); }
    i += ch.length;
  }
  map.push(i);
  return { n, map };
}
/** @param {string} t */
const heard = t => splitText(spoken(normMap(t)).n);
/** @param {string[]} bad */
const none = bad => assert.equal(bad.length, 0, `\n${bad.join("\n")}`);

test("les nombres dits en plusieurs mots n'en font plus qu'un", () => {
  const bad = [];
  for (const [t, want] of [
    ["22 kilos et demi", "22,5 kilos"], ["60 kg et demi", "60,5 kg"], ["soixante huit kilos", "68 kilos"], ["quatre vingt dix kilos", "90 kilos"], ["68 kg 400", "68,4 kg"], ["68 virgule 4", "68,4"],
    ["soixante-huit virgule quatre", "68,4"], ["soixante-huit kilos quatre", "68 kilos 4"], ["100 kg 110", "100 kg 110"], ["vélo une demi-heure", "velo 30 min"], ["trois quarts d'heure de vélo", "45 min de velo"],
    ["un quart d'heure", "15 min"], ["une heure et demie", "1 h 30"], ["1h et quart", "1 h 15"], ["deux heures moins le quart", "1 h 45"], ["minuit et demi", "0 h 30"], ["une minute et demie", "1 min 30"],
    ["5 km et demi", "5,5 km"], ["un litre et demi", "1,5 litre"], ["huit mille pas", "huit-mille pas"], ["un et demi", "un et demi"], ["dix sept", "dix-sept"], ["cinq heures et cinq minutes", "cinq heures et cinq minutes"],
  ]) { const { n } = spoken(normMap(t)); if (n !== want) bad.push(`« ${t} » → « ${n} » (attendu « ${want} »)`); }
  none(bad);
  for (const [w, v] of /** @type {[string, number][]} */ ([["huit-mille", 8000], ["douze-mille", 12000], ["mille-cinq-cents", 1500], ["quatre-vingt-dix-sept", 97], ["cent-vingt", 120], ["deux-cents", 200], ["soixante-et-onze", 71], ["vingt", 20]])) assert.equal(wordValue(w), v, w);
  assert.equal(numOf("72,5"), 72.5);
  assert.ok(Number.isNaN(wordValue("constructor")) && Number.isNaN(wordValue("toto")), "jamais un nombre pour un mot quelconque");
});

test("chaque caractère réécrit garde sa place dans le texte de l'élève", () => {
  const src = "Squat, 3 séries de 10 à 22 kilos et demi. Vélo une demi-heure.";
  const { n, map, ends } = spoken(normMap(src));
  assert.equal(map.length, n.length + 1);
  assert.equal(ends.length, n.length);
  const said = (/** @type {string} */ w) => { const i = n.indexOf(w); return src.slice(map[i], ends[i + w.length - 1]); };
  assert.equal(said("22,5 kilos"), "22 kilos et demi");
  assert.equal(said("30 min"), "une demi-heure");
  assert.equal(said("squat"), "Squat");
  assert.equal(said("velo"), "Vélo");
  for (let i = 1; i < map.length; i++) assert.ok(map[i] >= map[i - 1], "les places ne reculent jamais");
});

/** Phrase, heures de sommeil lues (null : aucune durée sûre). @type {[string, number|null][]} */
const NIGHTS = [
  ["dormi 7h30", 7.5], ["j'ai dormi 7 heures", 7], ["dormi 5h et demie", 5.5], ["dormi cinq heures et demie", 5.5], ["dormi cinq heures", 5], ["nuit de huit heures", 8], ["nuit de 8h", 8],
  ["dormi 10h", 10], ["dormi à 23h", null], ["dormi vers 2h", null], ["dormi jusqu'à 10h", null], ["réveillée à 3h", null], ["dormi que 4 heures", 4], ["mal dormi 5h", 5], ["bien dormi 8 h", 8],
  ["dormi 7 à 8 heures", 7.5], ["dormi entre 6 et 7 heures", 6.5], ["6 ou 7 heures de sommeil", 6.5], ["dormi 7-8h", 7.5], ["8 heures de sommeil", 8], ["7h de sommeil cette nuit", 7],
  ["couché à minuit levé à 6h", 6], ["couché à 23h30, levé à 7h", 7.5], ["couché à 23h, réveil à 6h", 7], ["endormie vers minuit, réveillée à 5h", 5], ["dormi de 23h à 6h", 7], ["je me suis couchée à 1h du matin et levée à 9h", 8],
  ["levée à 7h, couchée à 23h", 8], ["couché à onze heures, levé à sept heures", 8], ["couché à 10h du soir, levé à 6h", 8], ["couché à minuit et demi, levé à 7h", 6.5], ["couché à 23:30 levé à 7:00", 7.5],
  ["mal dormi, cinq heures à peine", 5], ["bien dormi, 8h", 8], ["mal dormi. 5 heures.", 5], ["mal dormi, séance de 1h", null], ["sieste de 2 h", null], ["bien dormi, sieste, 2h", null],
  ["dormi 3h puis 4h", null], ["couchée à 23h, réveillée à 3h, rendormie à 5h", null], ["pas dormi 8h", null], ["j'ai pas dormi plus de 4h", 4], ["j'ai dormi environ 6h", 6], ["j'ai dormi à peu près 7h", 7],
  ["nuit : 7h", 7], ["cette nuit 6h", 6], ["petite nuit, 5h", 5], ["grosse nuit de 10h", 10], ["levée à 6h", null], ["couché à minuit", null], ["dormi comme un bébé 9h", 9], ["dormi de minuit à 8h", 8], ["dormi de 1h à 8h", 7],
  ["bien dormi, couru 1h", null], ["nuit blanche", null], ["dormi 7h, séance de 1h", 7], ["dormi une heure", null], ["dormi qu'une heure", 1], ["dormi 1h cet après-midi", null], ["j'ai dormi 6 heures et quart", 6.3], ["dormi de 23h30 à 7h15", 7.8], ["couchée tard, levée à 7h", null], ["7h de dodo", 7], ["dormi de 8h à 14h", 6], ["couchée à 8h du soir levée à 5h", 9], ["nuit de 7h30, réveillée à 3h", 7.5], ["couché à 23h, séance à 7h", null], ["j'ai mangé à 20h et dormi à 23h", null], ["j'ai besoin de 8h de sommeil", null], ["dormi 6h, 7h de boulot", 6], ["dormi 6h, vélo 1h", 6], ["j'ai fait une nuit de 6h30", 6.5], ["nuit d'une heure", 1], ["dormi 8h d'affilée", 8], ["j'ai eu 5h de sommeil", 5], ["couché vers 23h et levé vers 7h30", 8.5], ["couchée à 0h30, levée à 7h", 6.5], ["dormi 12h", 12], ["dormi 7 heures trente", 7.5], ["dormi sept heures trente", 7.5], ["dormi 6h30 7h", null],
  ["me suis couchée à 22h30 et levée à 6h15", 7.8], ["au lit à 22h debout à 6h", 8], ["couchée 23h levée 7h", 8], ["je me suis endormi à 2h du mat levé à 8h", 6], ["entraînement de 23h à 6h", null], ["travaillé de 22h à 6h", null],
  ["bien dormi, réveillée à 7h", null], ["dormi 8", null], ["dormi 7h15", 7.3], ["il me faut 8h de sommeil", null], ["dormi genre 5h", 5], ["j'ai dormi seulement 5h", 5], ["dormi 4h max", 4], ["mal dormi que 3h", 3], ["dormi de 10h à 6h", 8], ["une nuit de 9h", 9],
];
test("la nuit : sa durée, jamais une heure de la journée", () => {
  const bad = [];
  for (const [t, want] of NIGHTS) { const r = readNights(heard(t)), got = r ? r.h : null; if (got !== want) bad.push(`« ${t} » → ${got} (attendu ${want})`); }
  none(bad);
});

/** Phrase, pesée dite comme telle, pesée sans le mot (« 68? » : à préciser). @type {[string, number|null, (number|string|null)?][]} */
const WEIGH_INS = [
  ["pesée 72,5", 72.5], ["pesée ce matin 68,4", 68.4], ["pesée du matin à jeun : 68,4 kg", 68.4], ["je pèse 84 kilos 5", 84.5], ["je pèse 84 5", 84.5], ["je pèse 84", 84], ["je pèse 68 kg 400", 68.4],
  ["je pèse soixante-huit kilos", 68], ["je pèse soixante-huit", 68], ["je pèse soixante-huit virgule quatre", 68.4], ["je me suis pesée ce matin, 68,4", 68.4], ["je me suis pesé : 80,2 kg", 80.2], ["me suis pesée 61", 61],
  ["la balance affiche 68,4", 68.4], ["balance 68,4", 68.4], ["68,4 sur la balance", 68.4], ["63,9 à jeun", 63.9], ["64 ce matin à jeun", 64], ["mon poids est de 68,4 kg", 68.4], ["mon poids ce matin : 68", 68], ["poids 68,4", 68.4],
  ["poids : 68 kg", 68], ["poids ce matin 68,4", 68.4], ["poids du jour 68,4", 68.4], ["ce matin je pesais 68,4", 68.4], ["je pesais 80", null], ["je pesais 80 kilos il y a un an", null], ["il y a un an je pesais 80 kilos, je pèse 70", 70],
  ["la barre pèse 20 kg", null], ["il pèse 80 kilos", null], ["mon sac pèse 25 kg", null], ["ma fille pèse 25 kilos", null], ["squat avec un poids de 30 kilos 3 fois 10", null], ["avec des poids de 30 kg", null], ["poids objectif 60 kg", null],
  ["mon poids idéal est 60 kg", null], ["mon poids de forme c'est 62", null], ["je voudrais peser 60", null], ["squat 3x10 poids 60", null], ["je me suis pesé, 30 minutes de vélo", null], ["j'ai pris du poids", null], ["j'ai pesé 150 g de riz", null],
  ["je pèse mes aliments, 100 g de riz", null], ["gainage au poids du corps 45 secondes", null], ["pesée 680", 680], ["pesée 72,5, squat 3x8 à 60", 72.5], ["pesée 72,5 puis squat 4x8 à 60 kg", 72.5], ["pesée : pas faite", null],
  ["je suis à 68 kilos ce matin", null, 68], ["je suis à 68 kilos", null, 68], ["je fais 68 kilos", null, 68], ["j'en suis à 67,8", null, 67.8], ["descendue à 67,8 kg", null, 67.8], ["bien dormi, 68,4 kg", null, 68.4], ["68,4 kg", null, 68.4],
  ["68 kilos ce matin", null, 68], ["ce matin 68 kilos", null, 68], ["68 kilos", null, "68?"], ["68", null, null], ["squat, je fais 80 kilos", null, null], ["je suis à 68", null, null], ["au développé je fais 80 kilos", null, null],
  ["je fais 30 minutes de vélo", null, null], ["je suis à la salle", null, null], ["ce matin 68,4", null, 68.4], ["hip thrust poids 60", null], ["hip thrust, 3 fois 10, poids 60", null], ["squat 3 séries de 10 à 60, poids 68", 68], ["squat, 3 séries de 10, poids 68,4", 68.4], ["et mon poids 68", 68], ["ce matin poids 68", 68], ["70 kg 3 séries de 10", null, null], ["je suis passée à 64,5 kg", null, 64.5], ["objectif 65 kilos", null, null],
];
test("la pesée : jamais une charge, le poids d'autre chose, un but ni un vieux poids", () => {
  const bad = [];
  for (const [t, want, soft = null] of WEIGH_INS) {
    const s = heard(t), r = readWeighIns(s).filter(x => !x.ask), got = r.length ? r[0].kg : null;
    if (got !== want || r.length > 1) bad.push(`« ${t} » → ${JSON.stringify(r)} (attendu ${want})`);
    if (want !== null) continue;
    const b = bareWeight(s), g = b ? (b.sure ? b.kg : `${b.kg}?`) : null;
    if (g !== soft) bad.push(`sans le mot, « ${t} » → ${g} (attendu ${soft})`);
  }
  none(bad);
  // « Je pesais 80 » : un vieux poids, ou sa pesée d'hier ? À demander, sauf si le jour est dit ailleurs (« hier je pesais 80 »).
  assert.deepEqual([readWeighIns(heard("je pesais 80")), readWeighIns(heard("je pesais 80"), undefined, true), readWeighIns(heard("je pesais 64,3"))].map(r => r.map(x => [x.kg, !!x.ask])), [[[80, true]], [[80, false]], [[64.3, false]]]);
  // Un exercice nommé juste avant : « poids 60 » est sa charge.
  assert.deepEqual(readWeighIns(heard("fentes bulgares, poids 60"), w => /fentes/.test(w)), []);
});

/** Libellé d'habitude, son but. @type {[string, string][]} */
const GOALS = [["8 000 pas", "pas 8000"], ["10 000 pas", "pas 10000"], ["Boire 1,5 L d'eau", "eau 1.5"], ["2 L d'eau", "eau 2"], ["8 verres d'eau", "eau 2"], ["Dormir 7 h", "sommeil 7"], ["Marcher 30 min", "marche 30"], ["Étirements le soir", ""], ["Pas d'alcool", ""], ["5 fruits et légumes", ""], ["Dormir 7h30", "sommeil 7.5"], ["Marcher 1 h", "marche 60"], ["Boire de l'eau", ""], ["10k pas", "pas 10000"]];
/** Ce que la dictée chiffre. @type {[string, string][]} */
const COUNTS = [["j'ai fait 5000 pas", "pas 5000"], ["j'ai fait 12 000 pas", "pas 12000"], ["12.000 pas", "pas 12000"], ["huit mille pas", "pas 8000"], ["dix mille pas aujourd'hui", "pas 10000"], ["pas fait mes 8000 pas", "pas 8000 non"], ["plus de 8000 pas", "pas 8000"],
  ["même pas 3000 pas", "pas 3000"], ["j'ai marché 12000 pas", "pas 12000"], ["9k pas", "pas 9000"], ["j'ai pas fait 8000 pas", "pas 8000 non"], ["j'ai bu un litre d'eau", "eau 1"], ["j'ai bu 1,5 L d'eau", "eau 1.5"], ["bu 2L", "eau 2"], ["un litre et demi d'eau", "eau 1.5"],
  ["3 verres d'eau", "eau 0.75"], ["bu deux litres et demi", "eau 2.5"], ["bu 2 litres de coca", ""], ["bu 2 verres de vin", ""], ["50 cl d'eau", "eau 0.5"], ["bu 1500 ml", "eau 1.5"], ["j'ai bu mes 2 litres d'eau", "eau 2"], ["3 pas de fente", ""], ["pas de sport", ""], ["pas bu mes 2 litres", "eau 2 non"],
  ["squat 3x8 à 60, 9000 pas", "pas 9000"], ["100 g de riz", ""], ["une bouteille d'eau", ""], ["presque 2 L d'eau", "eau 2"], ["un verre d'eau", "eau 0.25"]];
/** Dit sans chiffre : fait, pas fait, ou rien (null). @type {[string, import("../../src/ai/habit-read.js").CountKind, boolean|null][]} */
const PLAIN = [["bu assez d'eau", "eau", true], ["pas assez bu", "eau", false], ["j'ai pas bu assez d'eau", "eau", false], ["j'ai bien bu", "eau", true], ["bu mon eau", "eau", true], ["pas beaucoup bu", "eau", false], ["j'ai fait mes pas", "pas", true], ["pas fait mes pas", "pas", false], ["bien hydratée", "eau", true], ["j'ai bu un café", "eau", null], ["bu un coca", "eau", null], ["j'ai trop bu", "eau", null]];
test("les habitudes chiffrées : leur but, ce qui est dit, et la négation", () => {
  const bad = [];
  for (const [l, want] of GOALS) { const g = habitGoal(normMap(l).n), got = g ? `${g.kind} ${g.goal}` : ""; if (got !== want) bad.push(`but « ${l} » → ${got} (attendu ${want})`); }
  for (const [t, want] of COUNTS) { const got = readCounts(heard(t)).map(x => `${x.kind} ${Math.round(x.n * 100) / 100}${x.no ? " non" : ""}`).join(", "); if (got !== want) bad.push(`« ${t} » → ${got} (attendu ${want})`); }
  for (const [t, k, want] of PLAIN) { const r = saidPlain(heard(t), k), got = r ? r.done : null; if (got !== want) bad.push(`« ${t} » → ${got} (attendu ${want})`); }
  none(bad);
  assert.deepEqual(readCounts(heard("j'ai fait 9000 pas et bu mes 2 litres d'eau")).map(x => [x.kind, x.n, x.no]), [["pas", 9000, false], ["eau", 2, false]], "« 9000 pas » n'est pas une négation");
});

test("la marche : le temps marché, dit dans un sens ou dans l'autre", () => {
  const bad = [];
  for (const [t, want] of /** @type {[string, string][]} */ ([["j'ai marché 45 minutes", "45"], ["une heure de marche", "60"], ["marche de 1h30", "90"], ["marché avec le chien pendant 30 min", "30"], ["balade de 2 heures", "120"], ["pas marché 30 minutes", "30 non"], ["marché", ""], ["squat 3 fois 30 secondes", ""], ["marche rapide 20 min", "20"], ["j'ai marché un peu et couru 30 min", ""]])) {
    const got = readWalk(heard(t)).map(x => `${x.min}${x.no ? " non" : ""}`).join(", ");
    if (got !== want) bad.push(`« ${t} » → ${got} (attendu ${want})`);
  }
  none(bad);
  assert.equal(saidPlain(heard("j'ai marché"), "marche")?.done, true);
  assert.equal(saidPlain(heard("j'ai un peu marché"), "marche"), null, "un peu : on ne sait pas");
  assert.equal(saidPlain(heard("pas marché aujourd'hui"), "marche")?.done, false);
});

/** Phrase, ce qui se comprend sans se noter, ce qui reste à lire. @type {[string, string, string][]} */
const HINTS = [
  ["j'ai mes règles", "regles", ""], ["j'ai mes règles depuis hier et j'ai couru 5 km", "regles", "et j'ai couru 5 km"], ["je suis en période de règles", "regles", ""], ["mal au ventre à cause de mes règles", "regles", "mal au ventre"], ["j'ai suivi mes règles", "", "j'ai suivi mes regles"],
  ["mes règles de vie", "", "mes regles de vie"], ["les règles du jeu", "", "les regles du jeu"], ["j'ai eu mes règles ce matin", "regles", ""], ["premier jour de mes règles", "regles", "premier"], ["syndrome prémenstruel", "regles", ""],
  ["j'ai pas fait ma séance", "seance_non", ""], ["je n'ai pas pu faire ma séance aujourd'hui", "seance_non", ""], ["j'ai raté ma séance", "seance_non", ""], ["pas de sport aujourd'hui", "seance_non", ""], ["j'ai pas pu aller à la salle", "seance_non", ""], ["j'ai pas eu le temps de faire ma séance", "seance_non", ""],
  ["séance reportée à demain", "seance_non", ""], ["j'ai décalé ma séance à demain", "seance_non", ""], ["j'ai pas aimé ma séance", "", "j'ai pas aime ma seance"], ["j'ai fait ma séance", "", "j'ai fait ma seance"], ["pas fait de sport", "seance_non", ""], ["j'ai zappé l'entraînement hier", "seance_non", ""],
  ["j'ai fait la moitié de ma séance", "seance_moitie", ""], ["j'ai arrêté ma séance au milieu", "seance_moitie", ""], ["je n'ai pas fini ma séance", "seance_moitie", ""], ["j'ai fait ma séance à moitié", "seance_moitie", ""], ["séance pas terminée", "seance_moitie", ""], ["j'ai dû arrêter ma séance", "seance_moitie", ""], ["j'ai fini ma séance", "", "j'ai fini ma seance"],
  ["j'ai pris 2 kilos", "kilos", ""], ["j'ai perdu 1 kilo cette semaine", "kilos", ""], ["perdu 500 g", "kilos", ""], ["pris 30 g de whey", "", "pris 30 g de whey"], ["j'ai pris 2 kilos de pâtes", "", "j'ai pris 2 kilos de pates"], ["squat j'ai pris 20 kilos", "", "squat j'ai pris 20 kilos"], ["j'ai pris deux kilos en une semaine", "kilos", ""], ["j'ai pris 2 kilos de trop", "kilos", ""],
  ["rien mangé ce matin", "jeun", ""], ["j'ai pas mangé", "jeun", ""], ["j'ai sauté le petit-déjeuner", "jeun", ""], ["j'ai pas dîné", "jeun", ""], ["j'ai sauté le repas de midi", "jeun", ""], ["pas mangé de pain ce midi", "jeun", "ce midi"], ["pas mangé de pain ce midi juste une salade", "jeun", "ce midi juste une salade"], ["j'ai rien mangé à part une pomme", "", "j'ai rien mange a part une pomme"],
  ["j'ai pas mangé de la journée", "jeun", ""], ["encore à jeun", "jeun", ""], ["j'ai pas eu le temps de manger", "jeun", ""], ["j'ai trop mangé", "", "j'ai trop mange"], ["j'ai pas beaucoup mangé ce midi", "", "j'ai pas beaucoup mange ce midi"], ["j'ai pas mangé grand chose", "", "j'ai pas mange grand chose"], ["j'ai rien mangé depuis hier", "jeun", ""], ["j'ai pas petit-déjeuné", "jeun", ""], ["pas de petit déj", "jeun", ""],
  ["j'ai pas mangé ce midi mais une pomme à 16h", "", "j'ai pas mange ce midi mais une pomme a 16h"], ["j'ai pas bu d'alcool", "jeun", ""], ["j'ai mangé une salade sans pain", "", "j'ai mange une salade sans pain"],
  ["sieste 20 minutes", "sieste", ""], ["j'ai fait une sieste d'une heure", "sieste", ""], ["petite sieste cet après-midi", "sieste", "cet apres-midi"], ["tour de taille 78", "mesure", ""], ["taille 78 cm", "mesure", ""], ["mon tour de hanches fait 95 cm", "mesure", ""], ["un tour de vélo 20 min", "", "un tour de velo 20 min"], ["3 tours de piste", "", "3 tours de piste"],
  ["squat 3x8 à 60, pas fini ma séance", "seance_moitie", "squat 3x8 a 60"], ["j'ai pas fait ma séance mais j'ai marché 30 min", "seance_non", "mais j'ai marche 30 min"],
];
test("ce qui se comprend sans se noter ici : ni « pas compris », ni une fausse saisie", () => {
  const bad = [];
  for (const [t, want, left] of HINTS) {
    let s = heard(t);
    const r = hintsIn(s), got = [...new Set(r.map(x => x.kind))].join(",");
    for (const h of r) s = s.slice(0, h.start) + "|".repeat(h.end - h.start) + s.slice(h.end);
    const rest = s.replace(/\|+/g, " ").replace(/ +/g, " ").trim();
    if (got !== want || rest !== left) bad.push(`« ${t} » → ${got || "—"} · reste « ${rest} » (attendu ${want || "—"} · « ${left} »)`);
  }
  none(bad);
});

test("« aucune douleur », « plus mal » : ce qui ne fait plus mal part du texte, la vraie douleur y reste", () => {
  const pains = (/** @type {string} */ t) => { const { s, gone } = sortPains(heard(t)); return { gone: gone.map(g => g.zones.join("+") || "*").join(","), hurts: readPains(s).flatMap(g => g.items).map(p => `${p.zone}${p.score === undefined ? "" : ` ${p.score}`}`).join(",") }; };
  const bad = [];
  for (const [t, gone, hurts] of /** @type {[string, string, string][]} */ ([
    ["aucune douleur", "*", ""], ["aucune douleur, sauf au dos 3 sur 10", "*", "bas_dos 3"], ["aucune douleur à part un peu au genou", "*", "genou"], ["je n'ai mal nulle part sauf à l'épaule", "*", "epaule"],
    ["je n'ai plus mal au genou ni au dos", "genou+bas_dos", ""], ["je n'ai plus mal au genou mais mal à l'épaule 4/10", "genou", "epaule 4"], ["j'ai pas mal", "*", ""], ["j'ai pas mal de courbatures", "", ""], ["j'ai pas mal mangé", "", ""],
    ["je n'ai plus mal au ventre", "", ""], ["aucune douleur au réveil", "*", ""], ["la douleur au genou a disparu", "genou", ""], ["squat 3x8 sans douleur", "*", ""], ["plus de douleur au dos", "bas_dos", ""], ["mal au genou 6,5 sur 10", "", "genou 7"],
  ])) { const r = pains(t); if (r.gone !== gone || r.hurts !== hurts) bad.push(`« ${t} » → parties ${r.gone || "—"}, reste ${r.hurts || "—"} (attendu ${gone || "—"}, ${hurts || "—"})`); }
  none(bad);
  assert.deepEqual(unsurePains(heard("j'ai plus mal au genou droit")).map(x => x.zone), ["genou"], "parti, ou pire ? à demander");
  assert.deepEqual(unsurePains(sortPains(heard("je n'ai plus mal au genou")).s), [], "« ne » tranche");
  assert.equal(betterPains(heard("mon genou va beaucoup mieux")).length, 1);
  assert.equal(betterPains(heard("ça va mieux")).length, 0, "sans zone : on ne sait pas de quoi il s'agit");
});
