// @ts-check
/**
 * Les mensurations dictées (src/ai/tape-read.js) : un tour se note avec ses centimètres, en chiffres ou en lettres, dans n'importe quel
 * ordre ; jamais une hauteur (« taille 1 m 70 »), une taille de vêtement, une perte (« -2 cm ») ni un but (« objectif 75 »).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { localDictee } from "../../src/ai/fallback.js";

/** @type {any} */
const CTX = { level: "complet", firstName: "Julie", coachFirstName: "Léa", date: "2026-12-21", habits: [], session: { name: "Séance B", items: [
  { id: "i1", name: "Presse à cuisses", exerciseId: "presse-cuisses" }, { id: "i2", name: "Développé couché haltères", exerciseId: "developpe-couche-halteres" }, { id: "i3", name: "Curl biceps", exerciseId: "curl-biceps" }] } };

/**
 * Phrase, et ce qui est lu : « taille 82, hanches 98 » ; « - » : aucun tour ; « ! » : une carte dit quoi faire, « !autre », « !hauteur » :
 * laquelle ; « + repas » : le reste de la phrase. @type {[string, string][]}
 */
const SAID = [
  ["tour de taille 82", "taille 82"], ["Tour de taille : 82 cm", "taille 82"], ["tour de taille 82,5", "taille 82.5"], ["mon tour de taille est à 82 cm", "taille 82"], ["mon tour de taille est de 82", "taille 82"],
  ["mon tour de taille fait 82 centimètres", "taille 82"], ["mon tour de taille, 82", "taille 82"], ["tour de taille quatre-vingt-deux", "taille 82"], ["tour de taille quatre vingt deux centimètres", "taille 82"],
  ["tour de taille 82 et demi", "taille 82.5"], ["tour de taille 82 centimètres et demi", "taille 82.5"], ["tour de taille quatre-vingt-deux et demi", "taille 82.5"], ["tour de taille quatre-vingt-deux virgule cinq", "taille 82.5"],
  ["82 de tour de taille", "taille 82"], ["82 cm de tour de taille", "taille 82"], ["j'ai 82 de tour de taille", "taille 82"], ["je fais 82 cm de tour de taille", "taille 82"], ["82 au tour de taille", "taille 82"], ["82 cm pour le tour de taille", "taille 82"],
  ["tour de hanches 98", "hanches 98"], ["tour de hanche 98", "hanches 98"], ["tour des hanches : 98 cm", "hanches 98"], ["tour de fesses 98", "hanches 98"], ["tour de bassin 98 cm", "hanches 98"],
  ["tour de ventre 90", "taille 90"], ["tour abdominal 90", "taille 90"], ["tour de poitrine 95", "poitrine 95"], ["tour de buste 95", "poitrine 95"], ["tour de torse 104", "poitrine 104"], ["tour de pecs 104 cm", "poitrine 104"],
  ["tour de cuisse 58", "cuisse 58"], ["tour de cuisse droite 58 cm", "cuisse 58"], ["tour de bras 31", "bras 31"], ["tour de bras gauche 31,5", "bras 31.5"], ["tour de biceps 38", "bras 38"], ["tour de bras droit : 31", "bras 31"],
  ["mensurations : taille 82, hanches 98, cuisse 58, bras 31", "taille 82, hanches 98, cuisse 58, bras 31"], ["mes mensurations : taille 82 hanches 98 cuisse 58 bras 31 poitrine 95", "taille 82, hanches 98, cuisse 58, bras 31, poitrine 95"],
  ["taille 82, hanches 98", "taille 82, hanches 98"], ["taille 82 hanches 98", "taille 82, hanches 98"], ["taille 82, hanches 98, cuisses 58", "taille 82, hanches 98, cuisse 58"], ["taille 82 cm", "taille 82"], ["cuisse 58 cm, bras 31 cm", "cuisse 58, bras 31"],
  ["82 de taille, 98 de hanches, 58 de cuisse", "taille 82, hanches 98, cuisse 58"], ["82 cm de taille et 98 cm de hanches", "taille 82, hanches 98"], ["tour de taille 82, hanches 98, bras 31", "taille 82, hanches 98, bras 31"],
  ["tour de taille 82 tour de hanches 98", "taille 82, hanches 98"], ["tour de taille 82 et tour de hanches 98", "taille 82, hanches 98"], ["82 de tour de taille et 98 de tour de hanches", "taille 82, hanches 98"], ["82 de tour de taille 98 de tour de hanches", "taille 82, hanches 98"],
  ["tour de taille 82 cm, tour de hanches 1 m 02", "taille 82, hanches 102"], ["tour de hanches 1m02", "hanches 102"], ["tour de hanches un mètre deux", "hanches 102"], ["tour de hanches 1,02 m", "hanches 102"], ["tour de hanches cent deux", "hanches 102"], ["tour de hanches 102", "hanches 102"],
  ["tour de taille 34 pouces", "taille 86.5"], ["mon tour de taille est passé de 84 à 82", "taille 82"], ["tour de taille 82 contre 84 la semaine dernière", "taille 82"], ["tour de taille 82 ce matin", "taille 82"], ["ce matin tour de taille 82", "taille 82"],
  ["bien dormi, tour de taille 82, midi riz poulet", "taille 82 + forme, repas"], ["poids 68 tour de taille 82", "taille 82 + poids"], ["pesée 68,4 kg, tour de taille 82", "taille 82 + poids"], ["tour de taille 82 poids 68", "taille 82 + poids"], ["taille 82 cm, poids 68 kg", "taille 82 + poids"],
  ["je pèse 68 kilos et je fais 82 de tour de taille", "taille 82 + poids"], ["séance faite, tour de bras 31", "bras 31 + seance_faite"], ["squat 3 séries de 8 à 60 kg, tour de cuisse 58", "cuisse 58 + serie"], ["tour de cuisse 58, squat 3 séries de 8 à 60 kg", "cuisse 58 + serie"],
  ["tour de bras 31 curl biceps 3x12 à 10 kg", "bras 31 + serie"], ["j'ai pris mes mensurations : taille 82", "taille 82"], ["mes mesures : taille 82, hanches 98", "taille 82, hanches 98"], ["mes mesures taille 82", "taille 82"], ["mesuré ce matin, tour de taille 82", "taille 82"],
  ["mon tour de taille aujourd'hui 82", "taille 82"], ["tour de taille toujours 82", "taille 82"], ["tour de taille = 82", "taille 82"], ["tour de taille environ 82", "taille 82"], ["tour de taille descendu à 82", "taille 82"], ["tours de taille 82", "taille 82"], ["tour 2 taille 82", "taille 82"],
  // Une carte
  ["perdu 2 cm de tour de taille", "!"], ["j'ai perdu 2 cm de tour de taille", "!"], ["2 cm de moins au tour de taille", "!"], ["mon tour de taille a baissé de 2 cm", "!"], ["mon tour de taille a baissé", "!"], ["j'ai pris 1 cm de tour de bras", "!"], ["j'ai perdu 2 cm de taille", "!"],
  ["j'ai pris mes mensurations", "!"], ["mes mensurations", "!"], ["mon tour de taille", "!"], ["tour de taille", "!"], ["objectif tour de taille 75", "!"], ["je voudrais 75 de tour de taille", "!"], ["avant j'avais 90 de tour de taille", "!"], ["mon tour de taille était à 90 il y a un an", "!"],
  ["j'ai perdu 3 centimètres de tour de taille", "!"], ["moins 2 cm de tour de taille", "!"], ["-2 cm de tour de taille", "!"], ["j'ai perdu des centimètres", "!"], ["j'ai perdu 4 cm", "!"],
  ["tour de mollet 38", "!autre"], ["tour de cou 38 cm", "!autre"], ["tour de poignet 16", "!autre"], ["tour d'avant-bras 28", "!autre"], ["tour d'épaules 120", "!autre"], ["taille 170 cm", "!hauteur"], ["taille 1m70", "!hauteur"], ["taille : 1,70 m", "!hauteur"],
  ["tour de cuisse droite 58, tour de cuisse gauche 57", "cuisse 58 !deux"], ["bras droit 31 cm, bras gauche 30 cm", "bras 31 !deux"],
  // Pas des mensurations
  ["jean taille 40", "-"], ["j'ai acheté un pantalon taille 38", "-"], ["je mesure 1m70", "-"], ["je fais 1m70", "-"], ["hanches 5 sur 10", "-"], ["mal aux hanches 5/10", "-"], ["douleur hanche 6/10", "-"], ["curl bras 31 kg", "-"], ["bras 20 reps", "-"], ["cuisses 40, bras 30", "-"],
  ["presse à cuisses 4x12 à 80", "- + serie"], ["presse à cuisses 80 kilos", "-"], ["3 tours de circuit", "-"], ["2 tours de piste", "-"], ["un tour de vélo de 45 minutes", "-"], ["fais le tour du parc en courant 30 min", "-"], ["ma taille c'est du 38", "-"], ["je fais du 38", "-"], ["cuisse de poulet 150 g", "-"],
  ["midi : 1 cuisse de poulet et du riz", "- + repas"], ["deux cuisses de poulet", "- + repas"], ["abdos 3 séries de 20, bras 3 séries de 12", "-"], ["tour de rein", "-"], ["le tour de France 3 heures", "-"], ["mal au bras 6/10", "-"], ["gainage 45 secondes", "- + serie"],
  ["mal au ventre", "-"], ["hanches ouvertes 2 minutes", "-"], ["étirement hanches 30 secondes", "-"], ["tour de taille 82 kg", "!"], ["taille 82 kg", "-"],
];

/** @param {any} l */
const read = l => {
  const tours = l.actions.filter((/** @type {any} */ a) => a.type === "mesure").map((/** @type {any} */ a) => `${a.zone} ${a.cm}`).join(", ");
  const rest = [...new Set(l.actions.filter((/** @type {any} */ a) => a.type !== "mesure").map((/** @type {any} */ a) => a.type))].sort().join(",");
  const card = l.rejected.filter((/** @type {any} */ r) => r.hint && r.hint.kind === "mesure").map((/** @type {any} */ r) => `!${r.hint.tape || ""}`).join(" ");
  return { base: [tours, card].filter(Boolean).join(" ") || "-", rest };
};

test(`mensurations dictées : ${SAID.length} façons de le dire`, () => {
  assert.ok(SAID.length > 140);
  /** @type {string[]} */
  const wrong = [];
  for (const [t, want] of SAID) {
    const got = read(localDictee(t, CTX)), [base, more] = want.split(" + ");
    if (got.base !== base || (more ? more.split(", ").sort().join() !== got.rest : base !== "-" && !!got.rest)) wrong.push(`« ${t} » → ${got.base}${got.rest ? ` + ${got.rest}` : ""} (attendu ${want})`);
  }
  assert.equal(wrong.length, 0, `\n${wrong.join("\n")}`);
});
