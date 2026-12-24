// @ts-check
/**
 * « J'ai que 20 minutes ce soir », « grosse semaine au boulot » : la réponse prête du coach quand c'est le temps qui manque. Elle ne
 * promet que ce que l'élève trouvera dans son app à cet instant : la version courte de sa séance du jour, avec sa durée ; sinon le
 * bouton des jours chargés ; sinon (le coach ne la permet pas) comment s'arrêter en route. En présentiel, la durée se décide à deux.
 * Pur : aucune horloge.
 */
import { plainAsk } from "./asks-day.js";
import { clientOf, programFor, todayOf, inPersonOn } from "./util.js";
import { shortVersion, hasShort, todayFor } from "./session.js";

/** @typedef {import("../lib/types.js").World} World */

/** Une durée courte : « 20 minutes », « une demi-heure », « 1/2 h ». Pas « 2 heures ». */
const BIT = "(?:(?:\\d{1,2}|dix|quinze|vingt|trente|quarante)(?: petites?)? ?(?:mn|min(?:ute)?s?|')|(?:une |1 |la |1/2|un )?(?:petite )?(?:demi|1/2)[- ]?h(?:eure)?|un quart d'heure|une (?:petite )?heure)(?![\\w'])";
/** Ce que « temps » veut dire d'autre : repos, chrono, « de temps en temps », ou le temps de faire autre chose que du sport (« de cuisiner »). */
const NOT_LACK = "(?! (?:de (?:repos|pause|recup\\w*|trajet|cuisson|midi)|sous tension|mort|en temps))"
  + "(?! (?:de |d'|pour )(?!(?:(?:la|le|ma|mes|bien|vraiment|tout) )*(?:faire (?:la |ma |mes |une |cette |tout|du |le )|finir|terminer|m'entrainer|entrainer|bouger|sport|seances?|venir|aller a la|tout|ca)))";
/** Le temps manque : dit tel quel, ou par la durée qu'il lui reste. */
const LACK = new RegExp([
  `\\b(?:pas|plus|jamais|manque\\w*|peu|trop peu) (?:eu |trouve |vraiment |trop |toujours |beaucoup |assez )*(?:le |de |du )?temps\\b${NOT_LACK}`,
  "\\b(?:pas|jamais) (?:une (?:minute|seconde)|deux minutes) a moi\\b",
  `\\b(?:que|qu'|seulement|juste|max\\w*|a peine|moins de)(?: (?:genre|environ|peut-etre))? ?${BIT}`,
  `\\b${BIT} (?:max\\w*|a tout casser|pas plus|devant moi|top chrono|chrono)\\b`,
  "\\b(?:seances?|entrainements?|la faire|faire court|ca) (?:\\w+ ){0,2}(?:trop long(?:ue)?s?|plus court\\w*|plus rapides?|moins long(?:ue)?s?)\\b",
  "\\b(?:raccourci\\w*|ecourt\\w*|version (?:courte|express|rapide)|seance (?:courte|express|rapide))\\b",
  "\\b(?:je suis|suis|trop|super|hyper) (?:\\w+ )?(?:presse|speed|a la bourre|charrette|deborde)\\w*\\b",
  "\\b(?:grosse|sacree|dure|longue|enorme) (?:semaine|journee|periode) (?:au|de) (?:boulot|taf|travail|bureau)\\b",
  "\\b(?:semaines?|journees?|planning|agenda|emploi du temps|mois) (?:\\w+ )?(?:charge|blinde|rempli|surcharge)\\w*\\b",
].join("|"));
/** Le repos, la planche trop longs : pas une question de temps libre. */
const NOT_THIS = /\b(?:repos|recup\w*|gainage|planche|pauses?|series?|cardio)\b[^.!?;]{0,18}\btrop (?:long|court)|\btrop (?:long|court)\w* (?:le |la |les )?(?:repos|gainage|planche|pauses?|recup\w*)\b/;
/** Ça dure : « en ce moment », « toutes les semaines », « les séances sont trop longues ». */
const OFTEN = /\b(?:en ce moment|souvent|toujours|tout le temps|toutes? les (?:semaines|jours)|chaque (?:semaine|jour|fois)|ces temps-ci|ces derniers temps|de plus en plus|a chaque fois|en general|cette semaine|semaines?|periode|mois)\b|\b(?:seances?|entrainements?) (?:est|sont|c'est) trop long/;
/** C'est passé : « j'ai pas eu le temps hier ». */
const OVER = /\bpas eu (?:du tout |vraiment |trop )?(?:le |de |du )?temps\b|\b(?:hier|avant-hier)\b/;
/** « Pas le temps ce soir », sans dire combien il lui reste : peut-être rien. */
const NONE = /\bpas (?:du tout |vraiment |trop )?(?:le|de) temps\b[^.!?;]{0,16}\b(?:ce soir|aujourd'?hui|ce matin|ce midi)\b/;

/** L'élève dit-il que le temps lui manque, dans un de ses messages en attente ? @param {string[]} texts */
export const lacksTime = texts => texts.some(x => { const t = plainAsk(x); return LACK.test(t) && !NOT_THIS.test(t); });

/**
 * Deux tournures, d'après ce que son app lui montre à cet instant. null : pas de programme, rien de précis à dire.
 * @param {World} world @param {string} clientId @param {string} first @param {string[]} texts @param {number} now
 * @param {string} [sorry] il attend une réponse depuis trop longtemps : la phrase d'excuse, à la place du bonjour @returns {[string, string]|null}
 */
export function shortReplies(world, clientId, first, texts, now, sorry = "") {
  const c = clientOf(world, clientId), p = c && programFor(world, clientId);
  if (!c || !p || !(p.sessions || []).length) return null;
  const t = texts.map(plainAsk), often = t.some(x => OFTEN.test(x)), over = t.some(x => OVER.test(x)), none = !often && t.some(x => NONE.test(x));
  const hi = sorry || `Salut ${first}, pas de souci.`, yo = sorry || `Bien reçu, ${first}.`;
  const last = often ? " Si ça dure, dis-le-moi : on allège tes séances pour de bon." : "";
  if (c.format === "presentiel" || inPersonOn(c, todayOf(c, now))) return [
    `${hi} On fait plus court ces jours-là, et on garde l'essentiel.${last || " Dis-moi de combien de temps tu disposes."}`,
    `${yo} On adapte la durée ensemble : dis-moi de combien de temps tu disposes.${last}`,
  ];
  const brief = hasShort(world, clientId);
  if (over) return [
    `${hi} On ne rattrape rien : tu prends la prochaine séance, simplement.${brief ? " Et quand c'est serré, touche les trois points de ta séance, puis « Version courte » : 20 minutes au plus, et elle compte." : last}`,
    `${yo} Une séance qui saute, ce n'est pas grave : la suivante t'attend.${brief ? " Les jours serrés, la version courte est là, dans les trois points de ta séance : 20 minutes au plus." : last}`,
  ];
  const s = shortVersion(world, clientId, now);
  if (s) return [
    `${hi} Touche les trois points de ta séance, puis « Version courte » : ${s.minutes} minutes, l'essentiel de ta séance, et elle compte.${none ? " Même ça, c'est trop ? « Pas possible aujourd'hui ? » te la met un autre jour." : last}`,
    `${yo} Fais la version courte : elle est dans les trois points de ta séance, ${s.minutes} minutes en tout, et elle compte comme ta séance.${none ? " Et si c'est encore trop, « Pas possible aujourd'hui ? » change le jour." : last}`,
  ];
  // Déjà courte aujourd'hui (découverte, reprise, trop brève pour y gagner) : le dire, au lieu d'un bouton qu'il ne trouvera pas.
  const d = todayFor(world, clientId, now);
  if (!often && d && d.kind === "seance" && d.sessionId && !d.log && d.minutes && d.minutes <= 25) return [
    `${hi} Ça tombe bien : ta séance d'aujourd'hui tient en ${d.minutes} minutes. Fais-la dans l'ordre, et si le temps te manque, arrête-toi : ce qui est fait compte.`,
    `${yo} Ta séance du jour dure ${d.minutes} minutes environ : commence par les premiers exercices, ce que tu fais compte.`,
  ];
  if (brief) return [
    `${hi} Les jours où le temps manque, touche les trois points de ta séance, puis « Version courte » : 20 minutes au plus, et elle compte.${last}`,
    `${yo} Quand c'est serré, fais la version courte de ta séance : elle est dans les trois points, 20 minutes au plus, et elle compte.${last}`,
  ];
  return [
    `${hi} Fais les exercices dans l'ordre, et arrête-toi quand ton temps est écoulé : ce que tu as fait compte.${last}`,
    `${yo} Commence, et arrête-toi quand il le faut : les trois points en haut, « Arrêter là », puis « Plus le temps ». Ce que tu as fait compte.${last}`,
  ];
}
