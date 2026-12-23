// @ts-check
/**
 * Quelqu'un qui va mal, sans idées noires (elles ouvrent déjà l'écran d'écoute) : des larmes qui durent, plus de goût à rien, « je suis
 * au bout du rouleau », une dépression. Ce n'est pas une question de sport : ni « bonne question », ni « rien à noter », ni « continue
 * comme ça ». La conduite (à qui le dire, le 3114) : health-read.js, `larmes`.
 * Enceinte ou après une naissance (`born`), il en faut moins : « je n'y arrive plus », « je ne ressens rien pour mon bébé » suffisent.
 * Ne comptent pas : les larmes de joie, un exercice qui « fait pleurer », un bébé qui pleure, une dépression finie ou celle d'un proche,
 * « je me sens nulle » d'un débutant (l'assistant l'encourage), « j'en peux plus » à la fin d'un circuit.
 * Pur. Phrases d'essai : tests/ai/low-read.test.js (une phrase mal lue s'y ajoute d'abord).
 */
import { flat, OTHER } from "./pregnancy-read.js";
import { tidy } from "./safety.js";

/** @param {string[]} l */
const any = (...l) => new RegExp(l.join("|"));

/** Des mots qui disent que ça dure. */
const LASTS = "(?:tout le temps|tous? les? (?:jours?|soirs?|matins?|nuits?|2 jours|deux jours)|toutes les nuits|toute la (?:journee|nuit)|chaque (?:jour|soir|nuit|matin)|sans (?:arret|cesse|raison|savoir pourquoi)|souvent|beaucoup|non stop|en ce moment|ces (?:temps ci|derniers (?:temps|jours))|depuis (?!le debut de la seance)|pour (?:un |des )?riens?)";
const VERY = "(?:(?:si|tres|trop|tellement|completement|vraiment|toute|toujours|tout le temps|souvent|hyper|super|grave|bien) )*";

/** Pour tout le monde : jamais un mot seul, une phrase qui dit que ça ne va pas. */
const LOW = any(
  `\\bje pleur[es]? (?:\\w+ ){0,2}?${LASTS}`, `\\b(?:suis|je finis|je termine) (?:\\w+ )?en larmes ${LASTS}`, "\\bje (?:n ?)?arrete pas de pleurer\\b", "\\bje pleure\\b.*\\ben peu[xt] plus\\b", "\\ben peu[xt] plus\\b.*\\bje pleure\\b(?! de)",
  "\\bau bout du roul\\w*\\b(?! (?:avec|apres|a cause) (?:le|la|les|mon|ma|mes|un|une|ce|cette) (?:demenagement|travaux|boulot|travail|seance|circuit|cardio|semaine|journee|rush|entrainement)\\b)", "\\ba bout de nerfs?\\b", `\\b(?:suis|me sens) ${VERY}a bout\\b(?! (?:de (?:souffle|bras)|a la fin|apres|avec|sur))(?=.*\\b(?:en ce moment|depuis|moralement|psychologiquement|mentalement|nerveusement|ces (?:temps|derniers))\\b)`,
  "\\b(?:je (?:suis|fais|refais|tombe|retombe|crois|pense|sombre|vis|traverse)|j ai|c est) (?:\\w+ ){0,4}?(?:depression|burn ?out)\\b", "\\b(?:ma|en pleine|en) depression\\b", `\\bje (?:suis|me sens) ${VERY}(?:depressi(?:f|ve)|deprimee?)\\b`, "\\bje (?:re)?deprime\\b(?! (?:pas|plus)\\b)",
  "\\bplus (?:du tout )?(?:envie|gout) (?:de|a) rien(?: faire)?(?=$| (?:en ce moment|depuis|du tout|ces|je|j|et|mais|meme)\\b)", "\\brien (?:ne )?me fait plus (?:plaisir|envie)\\b",
  `\\bje me sens ${VERY}(?:vraiment |tellement |tres |si )seule?\\b(?! (?:a|dans|devant|avec|face)\\b)`, `\\bje me sens ${VERY}seule? ${LASTS}`, "\\bje craque (?:nerveusement|psychologiquement|mentalement|moralement|completement)\\b",
);
/** « Je me sens vide » : à lire avec l'accent, « vidé » est une fin de séance. */
const EMPTY = /\bje me sens (?:(?:si|très|trop|tellement|complètement|vraiment|toute|toujours|tout le temps|souvent) )*vide\b(?! (?:après|à la fin|de sa|de mes|d'énergie))/;
/** Fini, ou il y a longtemps. */
const OVER = /\b(?:sortie? (?:de|d)|sors (?:de|d)|guerie?|finie?|terminee?|derriere moi|ancienne?|apres (?:ma|une|la)|ete (?:en |depressi|deprim)|j avais|j etais|(?:il y a|y a) (?:\\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quelques|plusieurs|des) an(?:s|nees?)?)\b/;
const DENIED = /\b(?:pas|plus|jamais) (?:\w+ ){0,2}(?:depress\w*|deprim\w*|en larmes|a bout|au bout|burn)|\bpleure (?:plus|pas)\b/;

/** Enceinte ou après une naissance : la même chose dite plus doucement. */
const TEARS = any(
  "\\b(?:pleur(?:e|es|er|s|ais|ait|ant|nich\\w*)|(?<=\\bje )pleur|(?:en|de|mes|des|les) larmes)\\b(?! (?:de (?:joie|rire|bonheur)|de voir))", "\\bje (?:vais |suis en train de |vais finir par )?craquer?\\b(?! (?:du|des|de|pour|sur|au|le))",
  "\\b(?:au )?bout du roul\\w+\\b", "\\b(?:je suis|suis|me sens|sens) (?:\\w+ ){0,2}a bout\\b(?! de souffle)", "\\b(?:j ?|je )(?:n )?en (?:peux|peut|peu) plus\\b(?! (?:du|des|de|quand|a la fin))",
  "\\b(?:n |ne |y |j ?|je )arrive (?:plus|pas) a (?:m occuper|me lever|faire face|gerer (?:le|la|mon|ma|tout))\\b", "\\b(?:j y|je n y|n y|y) arrive (?:plus|pas)(?:$| (?:avec (?:le|la|mon|ma|lui|elle)|toute seule|tout court|du tout))",
  "\\bpas (?:etre )?(?:a la hauteur|une bonne (?:mere|maman))\\b", "\\bmauvaise (?:mere|maman)\\b", "\\bdepress(?:ion|ive)\\b|\\bdeprim\\w*\\b", "\\bbaby ?blues?\\b|\\bbebe blues?\\b", "\\bplus (?:envie|gout) (?:de|a) rien\\b",
  "\\b(?:me sens|suis) (?:(?:si|tres|trop|tellement|completement|vraiment|toute|toujours|tout le temps|souvent|hyper) )*(?:triste|vide|seule|perdue|submergee|depassee|nulle(?! (?:en (?!tant que|mere|maman|ce moment)|aux? ))|desesperee|isolee)\\b(?! (?:avec|dans|a (?:la|ma) (?:salle|maison)))",
  "\\b(?:je )?(?:ne |n )?(?:ressens|sens|eprouve) rien (?:pour|avec|envers)\\b|\\bn aime pas (?:mon|ma|ce|le) (?:bebe|bb|fils|fille|enfant)\\b",
  "\\b(?:peur|envie|idees?|pensees?|images?) (?:\\w+ )?(?:de |d )?(?:lui faire (?:du )?mal|(?:faire (?:du )?mal a|faire du mal au|secouer|jeter|frapper|blesser) (?:mon|ma|le|la|bebe|bb))\\b",
);
/** Ce qui fait de « peur de faire mal au bébé » une question de sport. */
const MOVES = /\b(?:sport|seances?|exercices?|squats?|gainage|abdos?|courir|cours|course|velo|charges?|poids|muscu\w*|entrain\w*|bouger|soulev\w*|port(?:er|ant)|yoga|pilates|sauts?|saut\w*)\b/;

/** @param {string} t texte à plat */
function mumLow(t) {
  const m = t.match(TEARS);
  if (!m || OTHER.test(t.slice(Math.max(0, (m.index || 0) - 40), m.index))) return false;
  if (/\b(?:ne |n |j ai |je )?(?:pleure|craque|deprime) (?:plus|pas)\b/.test(t.slice(m.index)) || (/\b(?:bebe|bb|fils|fille|petite?|il|elle) (?:\w+ ){0,2}$/.test(t.slice(0, m.index)) && /^pleur/.test(m[0]))) return false;
  return !(/^(?:peur|envie|idee|pensee|image)/.test(m[0]) && MOVES.test(t));
}

/** Ce texte dit-il que son auteur va mal ? @param {unknown} text @param {boolean} [born] enceinte, ou après une naissance @returns {boolean} */
export function lowRead(text, born = false) {
  if (typeof text !== "string") return false;
  const raw = tidy(text.slice(0, 1500)), t = flat(raw);
  if (born && mumLow(t)) return true;
  if (DENIED.test(t)) return false;
  return (LOW.test(t) && !OVER.test(t)) || EMPTY.test(raw.toLowerCase());
}
