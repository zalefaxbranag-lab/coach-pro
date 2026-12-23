// @ts-check
// « Ce qui a été dur » au bilan (engine/hard-replies.js) : chaque difficulté courante a sa vraie réponse, en deux tournures, jamais celle
// d'une autre (« les charges trop lourdes » recevait le conseil du manque de temps). Rien de sûr : une question, pas un conseil. « Rien »
// n'est pas une difficulté. Un élève à ménager ne reçoit rien sur ses repas ni sa balance.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { hardTopic, hardSays, HARD_TOPICS } from "../../src/engine/hard-replies.js";
import { checkVocabulary } from "../../src/ai/safety.js";

/** @typedef {import("../../src/lib/types.js").World} World */

const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
const flat = (/** @type {string} */ s) => s.replace(/[\u00a0\u202f]/g, " ");

/** La réponse prête au dernier bilan (`back` : à l'avant-dernier), avec cette difficulté. @param {string} id @param {string} hard @param {World} [w] @param {number} [back] */
function reply(id, hard, w = DEMO, back = 0) {
  const base = w.checkins.filter(c => c.clientId === id).sort((a, b) => (a.week < b.week ? 1 : -1))[back];
  assert.ok(base, id);
  const chk = /** @type {any} */ ({ ...base, status: "a_valider", answers: { energy: 4, sleep: 4, stress: 2, hunger: 2, win: "", hard } });
  return flat(E.draftFor({ ...w, checkins: [...w.checkins.filter(c => c.id !== chk.id), chk] }, /** @type {any} */ ({ type: "bilan", clientId: id, ref: { checkinId: chk.id } }), NOW));
}

/** Ce que des élèves écrivent vraiment, et le sujet lu. @type {Record<string, string>} */
const READ = {
  alcool: "l'alcool | les apéros | le vin", assis: "le télétravail | rester assise toute la journée", balance: "la balance ne bouge pas | je stagne | j'ai pris un kilo | j'ai pas perdu",
  bout: "finir la séance", cardio: "le cardio | les escaliers | courir dehors | les fractionnés | le souffle", charges: "les charges étaient trop lourdes | les poids trop lourds | la charge du squat | c'était trop lourd | le poids du sac",
  chaud: "la chaleur | il faisait trop chaud à la salle", choisir: "mettre les poids | trouver la bonne charge | savoir quel poids mettre", constipe: "je suis constipée",
  courbatures: "les courbatures | les jambes le lendemain | monter les escaliers après la séance | mal partout", crampes: "des crampes", demenage: "le déménagement | les cartons", deteste: "les burpees je déteste",
  digestion: "mon ventre gonflé | des ballonnements | mal digéré", eau: "boire assez d'eau | penser à boire", entourage: "la solitude | mon copain se moque", etirements: "les étirements | la souplesse | toucher mes pieds",
  exercice: "tenir aussi longtemps la planche | les pompes | j'ai pas réussi les pompes | le hip thrust | les fentes et le gainage | tractions !!!", faim: "la faim le soir | les grignotages | le sucre | le déficit | les fringales de 17 h",
  famille: "les enfants malades | mon fils était malade | bébé qui se réveille", fatigue: "la fatigue | trop fatiguée | le manque d'énergie", ferme: "la salle était fermée", fetes: "Noël | un mariage | les repas de famille",
  finir: "la dernière série | les trois dernières reps | J'ai eu du mal à finir les séries de squats", gene: "mal au genou | le genou qui tire | mon dos | les genoux au squat | une gêne à la hanche | mal au ventre toute la semaine",
  habitudes: "changer mes habitudes", insomnie: "les insomnies", legumes: "les légumes le soir", lourdes: "j'avais les jambes lourdes", malade: "j'étais malade | la grippe", marche: "la marche | les 10 000 pas | faire 8000 pas",
  materiel: "manque d'équipement | j'ai pas d'haltères", matin: "me lever tôt", meteo: "le froid du matin | la pluie pour courir", monde: "la salle bondée | les machines toujours prises | pas de place à la salle", moral: "une rupture | une dispute",
  motivation: "la motivation | j'avais pas envie", noter: "peser mes aliments | noter mes repas", nul: "je me sens nulle", oubli: "j'ai oublié", panne: "la voiture en panne | la grève", pesee: "me peser", plaisir: "j'ai craqué sur une pizza",
  programme: "le nouveau programme", progres: "j'ai pas réussi à progresser | pas de résultats", proteines: "manger assez de protéines", rate: "j'ai raté deux séances", regards: "le regard des autres à la salle | j'ai pas osé demander la machine",
  regles: "mes règles", repas: "manger le matin | cuisiner tous les soirs | la cantine", repos: "les temps de repos | l'enchaînement des exercices", reprise: "reprendre après une semaine d'arrêt", respirer: "respirer pendant l'effort",
  rythme: "la régularité | tenir sur la durée", sommeil: "mal dormi | les nuits", stress: "le stress au travail | tout gérer", tabac: "arrêter de fumer",
  technique: "la technique du soulevé de terre | comprendre les exercices | j'avais peur de mal faire | régler la machine", temps: "le manque de temps | Grosse semaine au boulot | la séance B est trop longue | mes partiels", tete: "mal au crâne lundi",
  trajet: "les transports | la route", voyage: "le déplacement à Lyon | les vacances",
};
/** Aucune difficulté, dite telle quelle. */
const NOTHING = ["rien", "Rien de spécial", "RAS", "aucune", "ça va", "tout s'est bien passé", "aucun problème cette semaine merci", "👍", "...", ""];
/** Rien de sûr. */
const ELSE = ["la capitale du Pérou", "mon chat", "la musique", "le casier", "les mains"];

test("chaque difficulté courante est lue pour ce qu'elle est", () => {
  const wrong = Object.entries(READ).flatMap(([id, list]) => list.split(" | ").flatMap(t => (hardTopic(t) === id ? [] : [`${t} : « ${hardTopic(t)} » au lieu de « ${id} »`])));
  assert.deepEqual(wrong, []);
  assert.deepEqual(NOTHING.filter(t => hardTopic(t) !== "rien"), []);
  assert.deepEqual(ELSE.filter(t => hardTopic(t)), []);
});

test("deux tournures par sujet, à distance ou en salle : bien écrites, sans mot interdit, sans genre supposé", () => {
  const bad = [];
  for (const topic of HARD_TOPICS) for (const solo of [true, false]) for (const short of [true, false]) {
    const two = hardSays(topic, { solo, short, careful: false }), said = two.map(flat);
    if (two.length !== 2 || said[0] === said[1]) bad.push(`${topic} : une seule tournure`);
    for (const s of said) {
      const why = !s || /undefined|null|NaN|\[object/.test(s) ? "trou" : /[.\s]$| {2}|\.\./.test(s) ? "ponctuation" : s.length > 220 ? `trop longue (${s.length})` : !checkVocabulary(s).ok ? "mot interdit" : /\b(?:content|contente|désolé|désolée|ravi|ravie|fier|fière)\b/.test(s) ? "genre supposé"
        : !short && /Version courte|version courte/.test(s) ? "version courte interdite par le coach" : !solo && /« (?:Remplacer|Comment faire|Pas possible)/.test(s) ? "bouton d'une séance qu'il ne fait pas sans son coach" : "";
      if (why) bad.push(`${topic} · ${why} : ${s}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("dans la vraie réponse au bilan : la difficulté est citée, puis sa réponse", () => {
  const want = /** @type {[string, RegExp][]} */ ([
    ["les charges trop lourdes", /répétitions propres|un cran plus léger/], ["le manque de temps", /20 minutes au plus/], ["la voiture en panne", /« Remplacer », puis « Pas le matériel »|déplace-la/], ["le déménagement", /cartons|séances courtes/],
    ["je dors 3 heures par nuit", /lève le pied|vise léger/], ["mon ventre gonflé", /boissons gazeuses|ce que tu as mangé/], ["les courbatures", /marche un peu|trois à cinq jours/], ["la faim le soir", /protéines|repas/],
  ]);
  for (const [hard, re] of want) for (const back of [0, 1]) {
    const said = reply("julie", hard, DEMO, back);
    assert.match(said, new RegExp(`Tu m'as écrit « ${hard} »`), hard);
    assert.match(said, re, `${hard} ⇒ ${said}`);
    assert.doesNotMatch(said, /dis-m'en un peu plus/, hard);
  }
  assert.match(reply("julie", "mon chat"), /dis-m'en un peu plus|raconte-moi/);
});

test("« rien », « RAS » : jamais cités, jamais « bravo pour rien »", () => {
  for (const hard of NOTHING) assert.doesNotMatch(reply("julie", hard), /Tu m'as écrit|dis-m'en|Bravo pour «/, hard);
});

test("mal au ventre : repos et médecin, jamais un conseil de cheville ni « on garde le même plan »", () => {
  const said = reply("julie", "mal au ventre toute la semaine");
  assert.match(said, /pas de séance.*petites gorgées.*médecin/);
  assert.doesNotMatch(said, /froid dans un linge|même plan/);
});

test("la version courte interdite par le coach n'est jamais promise", () => {
  const off = E.setCoachRules(DEMO, { rules: { short: false } }, NOW);
  for (const back of [0, 1]) assert.doesNotMatch(reply("julie", "le manque de temps", off, back), /ersion courte|20 minutes/);
});

test("à seize ans : rien de tout fait sur les repas ni la balance", () => {
  const w = E.updateClient(DEMO, { clientId: "julie", patch: { birthYear: 2010 } }, NOW);
  for (const hard of ["la faim le soir", "peser mes aliments", "la balance ne bouge pas", "l'alcool", "me peser"]) for (const back of [0, 1]) {
    const said = reply("julie", hard, w, back);
    assert.doesNotMatch(said, /protéines|collation|grignot|sans rien peser|paliers|calories|kcal|un vrai repas avant|au réveil/, `${hard} ⇒ ${said}`);
  }
});
