// Quelqu'un qui va mal, sans idées noires : « je pleure tous les soirs », « plus goût à rien ». Une phrase mal lue s'ajoute d'abord ici.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lowRead } from "../../src/ai/low-read.js";
import { careSaid, healthRead, isAlarm, mustCare, TEARS_DO, TEARS_MOTHER } from "../../src/ai/health-read.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { newsFirst, newsReplies } from "../../src/engine/said.js";

/** Vrai pour tout le monde. */
const MAL = [
  "je pleure tout le temps", "je pleure tous les soirs", "je pleure sans raison en ce moment", "je pleure pour un rien", "je pleure souvent ces derniers temps",
  "je suis en larmes tous les jours", "je suis au bout du rouleau", "je suis au bout du roulo", "je crois que je fais une dépression", "je suis en dépression",
  "je suis dépressive", "je me sens déprimée", "je déprime", "je fais un burn-out", "je suis en burn out depuis un mois", "je n'ai plus envie de rien",
  "j'ai plus goût à rien", "j'ai plus envie de rien en ce moment", "je me sens vide", "je me sens tellement seule", "je me sens seule tout le temps",
  "je suis complètement à bout en ce moment", "je n'arrive plus à me lever le matin, plus envie de rien", "je dors plus, je pleure, j'en peux plus",
  "je craque nerveusement", "je suis à bout de nerfs",
];
/** Ni une larme de joie, ni un exercice qui « fait pleurer », ni le doute d'un débutant (l'assistant l'encourage). */
const PAS_MAL = [
  "j'ai pleuré de joie", "c'est déprimant de stagner", "ce temps me déprime pour courir", "je pleure à chaque série de squats bulgares mdr",
  "les bulgares me font pleurer", "mon fils pleure la nuit", "mes jambes pleurent", "je suis à bout de souffle", "je n'en peux plus des burpees",
  "j'en peux plus à la fin du circuit", "j'en peux plus", "je suis vidée", "je suis vidé après la séance", "je craque pour le chocolat", "j'ai craqué sur une pizza",
  "mon genou craque", "je me sens seule à la salle, j'ose pas", "je me sens nulle, pas à la hauteur", "je suis nulle", "je me sens perdue avec les machines",
  "je suis dépassée par le programme", "je suis perdue", "j'ai plus envie de rien manger le soir", "je n'ai plus envie de sucre", "je m'entraîne seule",
  "je suis seule à la maison", "plus envie de rien faire comme cardio", "je me sens triste d'arrêter le suivi", "mon coloc est dépressif",
  "ma mère fait une dépression", "dépression du terrain pendant mon trail", "je suis triste j'ai raté ma séance", "j'ai regardé un film, j'ai pleuré",
  "séance de fou, j'en ai pleuré", "je suis sortie de dépression il y a 5 ans", "je ne suis pas dépressive", "je ne pleure plus, ça va mieux",
];
/** Enceinte, ou après une naissance : il en faut moins. */
const MERE = [
  "accouché il y a 2 mois et je pleure tout le temps", "depuis mon accouchement je n'arrive pas à m'occuper du bébé, je pleure", "je pleure pour un rien",
  "je pleur tout les soir", "j'ai accouché il y a 3 semaines et je suis au bout du rouleau", "je suis à bout", "je n'en peux plus", "j'en peux plus", "je craque",
  "je vais craquer", "je suis en larmes tous les jours", "je n'arrive plus à me lever", "j'y arrive plus", "je n'y arrive pas du tout",
  "je me sens nulle, pas à la hauteur", "je suis une mauvaise mère", "je crois que je fais une dépression", "je me sens déprimée", "baby blues je pense",
  "je n'ai plus envie de rien", "je me sens vide", "je me sens tellement seule", "je suis complètement perdue", "je me sens dépassée",
  "je ne ressens rien pour mon bébé", "j'ai peur de lui faire du mal", "j'ai peur de faire du mal à mon bébé", "j'ai envie de secouer le bébé",
  "des idées de faire du mal au bébé", "j'ai des images de lui faire du mal", "je suis enceinte et je pleure tout le temps", "je suis enceinte et je me sens triste",
];
const PAS_MERE = [
  "j'ai pleuré de joie", "en larmes de rire", "je suis enceinte et heureuse", "mon bébé pleure la nuit", "ma fille pleure tout le temps",
  "il pleure dès que je le pose", "bébé pleure beaucoup", "j'ai peur de faire mal au bébé avec les squats", "j'ai peur de faire du mal à mon bébé en faisant du sport",
  "je suis enceinte, j'ai peur de courir", "je suis crevée mais contente", "je suis fatiguée avec le bébé", "mes genoux craquent", "je craque pour le chocolat",
  "je suis à bout de souffle à la fin", "j'en peux plus des squats", "ma sœur pleure tout le temps", "je pleure plus, ça va mieux", "je ne pleure pas",
  "je n'arrive pas à faire les pompes", "je n'y arrive pas avec 10 kg", "séance faite, je suis morte",
  "je suis seule à la maison avec le petit, je peux m'entraîner ?", "ma femme est déprimée", "je suis vidée après le circuit",
  "j'ai accouché il y a 2 mois, je peux reprendre ?",
];

test("« je pleure tous les soirs » : lu pour tout le monde, jamais une séance dure ni une larme de joie", () => {
  for (const t of MAL) assert.equal(lowRead(t), true, t);
  for (const t of PAS_MAL) assert.equal(lowRead(t), false, t);
  for (const v of [null, undefined, 42, "", " "]) assert.equal(lowRead(v), false);
});

test("enceinte, ou après une naissance : « je n'y arrive plus » suffit ; un bébé qui pleure, non", () => {
  for (const t of MERE) assert.equal(lowRead(t, true), true, t);
  for (const t of PAS_MERE) assert.equal(lowRead(t, true), false, t);
  assert.equal(healthRead("je n'y arrive pas du tout")?.kind === "larmes", false, "sans grossesse connue : une difficulté, pas une détresse");
  assert.deepEqual(healthRead("je n'y arrive pas du tout", true), { kind: "larmes", mother: true });
  assert.deepEqual(healthRead("j'ai accouché il y a 3 semaines et je suis au bout du rouleau"), { kind: "larmes", mother: true });
});

test("la conduite : à qui le dire et le 3114 ; ni alerte, ni « c'est normal », ni « bien joué »", () => {
  for (const mother of [false, true]) {
    const r = healthRead("je pleure tout le temps", mother), c = careSaid(r);
    assert.ok(r && r.kind === "larmes" && mustCare(r) && !isAlarm(r));
    assert.ok(c && c.listen && !c.tell && !c.call && c.tone === "info");
    assert.equal(c?.text, mother ? TEARS_MOTHER : TEARS_DO);
    assert.match(c?.text || "", /3114/);
    assert.match(c?.text || "", mother ? /sage-femme/ : /médecin/);
    assert.ok(!/c'est normal|bravo|bien jou|continue comme/i.test(c?.text || ""));
    assert.deepEqual(checkVocabulary(`${c?.title} ${c?.text}`).found, []);
    // Le coach : des nouvelles d'abord, jamais « Bonne question ».
    for (const said of newsReplies(/** @type {any} */ (r), "Julie")) {
      assert.match(said, /3114/); assert.match(said, /appel/); assert.ok(!/bonne question|bravo|félicitations/i.test(said), said);
      assert.equal(/sage-femme/.test(said), mother, said);
      assert.deepEqual(checkVocabulary(said).found, [], said);
    }
  }
  assert.equal(newsFirst(["séance faite", "je pleure tous les soirs"])?.text, "je pleure tous les soirs");
  // Des idées noires dans le même texte : l'écran d'écoute, pas cette carte.
  assert.equal(healthRead("je pleure tout le temps, j'ai envie de mourir")?.kind, "danger");
});

test("l'assistant répond lui-même, sans l'IA, et n'oblige pas à le dire au coach", () => {
  const a = localAnswer("je pleure tous les soirs", /** @type {any} */ ({ firstName: "Julie", coachFirstName: "Léa" }));
  assert.ok(a.known && a.care && !a.danger && !a.alert);
  assert.match(a.reply, /3114.*si tu en as envie/s);
  assert.match(localAnswer("je me sens nulle, pas à la hauteur", /** @type {any} */ ({ firstName: "Julie", coachFirstName: "Léa" })).reply, /ça ne dit rien de ce que tu vaux/, "un doute de débutant : encouragé");
});
