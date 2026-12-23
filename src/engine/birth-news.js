// @ts-check
/**
 * Un élève annonce une grossesse, ou un accouchement récent, dans le fil (E5-05) : la réponse prête du coach. Jamais « Bonne
 * question ». « Félicitations » seulement si ses mots sont heureux : la nouvelle ne l'est pas toujours, et une peur se lit aussi.
 * Aucun conseil de santé : la sage-femme ou le médecin d'abord, et ce que l'app fait déjà de ses séances, pour que le coach ne
 * promette rien d'autre. Lu par la file (queue.js) après les signes et les nouvelles à prendre (said.js), qui passent avant.
 */
import { healthRead } from "../ai/health-read.js";
import { pregnancyRead } from "../ai/pregnancy-read.js";
import { talkPending } from "../domain/health.js";
import { pregnancyCare } from "./care.js";
import { arr } from "./ops.js";
import { todayOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** `ache` : la même personne dit aussi où elle a mal (« je suis enceinte et j'ai mal à la tête »). @typedef {{ kind: 'grossesse'|'naissance', joy: boolean, ache?: string }} BirthNews */

/** Des mots heureux, ou les émojis qui vont avec. */
const JOY = /\b(?:heureu(?:x|ses?)|contente?s?|ravie?s?|joie|excitee?|trop bien|trop cool|(?:super|bonne|belle|grande) nouvelle)\b/i, HEARTS = /[🎉🥳😍🥰❤💕💖😊🤩🎊👶🍼]/u;
/** Une crainte, une tristesse, ou une joie niée : pas de « Félicitations ». */
const HEAVY = /\b(?:pas (?:du tout |tres |trop |vraiment |super )?(?:heureu|content|ravi|prevu|voulu|bien)|peur|triste|perdue?|accident|pleure\w*|angoiss\w*|stress\w*|garder|avort\w*|paniqu\w*|catastrophe)/i;

/** Une autre demande dans le même message (jour, argent) : la réponse prête dit qu'elle est lue. */
const ASIDE = /\b(?:decal|deplac|repouss|report|annul|rembours|factur|forfait|horaire|pay(?:e|er|ement|ment)|virement)/i;
/** @param {string[]} words */
const bare = words => words.join(" . ").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** @param {string[]} words */
export const asksAside = words => ASIDE.test(bare(words));

/** Ce que disent ces messages, ou null. @param {string[]} words @param {Client} c @param {string} today @returns {BirthNews|null} */
export function birthNews(words, c, today) {
  const kind = words.map(t => pregnancyRead(t, { sex: c.sex, today })).find(Boolean);
  if (!kind) return null;
  const all = bare(words), hurt = words.map(t => healthRead(t)).find(r => r && r.kind === "gene" && r.zone);
  return { kind, joy: (JOY.test(all) || HEARTS.test(all)) && !HEAVY.test(all), ...(hurt && hurt.kind === "gene" && hurt.zone ? { ache: hurt.zone } : {}) };
}

/** Écart au plus entre la phrase retenue (`health.said`) et le message qui l'a dite. */
const SAME = 60000;
/**
 * La nouvelle que porte la carte « avis d'un professionnel de santé attendu » : le message du fil retenu par `noteSaid`. Dite dans un
 * bilan, ou message introuvable : une grossesse, sans rien supposer de plus. @param {World} world @param {Client} c @param {number} now @returns {BirthNews}
 */
export function toldNews(world, c, now) {
  const at = c.health && c.health.said ? c.health.said.at : NaN;
  const words = arr(world.messages).filter(m => m && m.clientId === c.id && m.from === "eleve" && typeof m.text === "string" && Math.abs(m.at - at) <= SAME).map(m => String(m.text));
  return birthNews(words, c, todayOf(c, now)) || { kind: "grossesse", joy: false };
}

/** Une nouvelle qui attend encore l'avis d'un professionnel ; dite depuis longtemps, elle n'est plus à accueillir. @param {Client} c */
export const birthPending = c => !pregnancyCare(c) || talkPending(c.health).includes("grossesse");

/**
 * Les réponses prêtes. `more` : le reste de ses messages attend une réponse. @param {BirthNews} news
 * @param {Client} c @param {string} first @param {boolean} more @returns {string[]}
 */
export function birthReplies(news, c, first, more) {
  const born = news.kind === "naissance", hello = news.joy ? `Félicitations ${first} ! Merci de me l'avoir dit.` : `Merci de me l'avoir dit, ${first}.`;
  // Ce que l'app fait vraiment de ses séances : douces tant que « J'en ai parlé » manque, adaptées ensuite.
  const waits = birthPending(c), rest = more ? " J'ai bien lu le reste, on en parle juste après." : "";
  // Une douleur dite dans la même phrase ne se perd pas ; un mal de tête, enceinte ou après une naissance, se dit le jour même.
  const strong = "s'il devient fort, ou si tu vois trouble : ta maternité tout de suite, ou le 15", hurt = "laisse tout exercice qui la réveille";
  const far = !news.ache ? "" : news.ache === "tete" ? ` Pour ton mal de tête, appelle ta sage-femme ou ton médecin aujourd'hui ; ${strong}.` : ` Parle aussi de ta douleur à ta sage-femme ou à ton médecin, et ${hurt}.`;
  if (!waits) return [
    `${hello} Comment tu te sens ? Tes séances sont déjà adaptées. Dis-moi ce que ta sage-femme ou ton médecin en pense, et si un exercice te gêne : on ajuste ensemble.${far}${rest}`,
    `${hello} Comment ça va de ton côté ? Tes séances sont adaptées : si quelque chose te gêne, ou si ta sage-femme ou ton médecin te conseille autre chose, dis-le-moi et on change.${far}${rest}`,
  ];
  const near = !news.ache ? "" : news.ache === "tete" ? ` Et parle-lui de ton mal de tête aujourd'hui ; ${strong}.` : ` Parle-lui aussi de ta douleur, et ${hurt}.`;
  const ask = born ? "La reprise se décide avec ta sage-femme ou ton médecin" : "Demande à ta sage-femme ou à ton médecin ce que tu peux faire";
  return [
    `${hello} Comment tu te sens ? ${ask}${near ? `.${near} D'ici là,` : " : d'ici là,"} tes séances restent douces (marche et mobilité), et on construit la suite ensemble.${rest}`,
    `${hello} Comment ça va de ton côté ? ${ask}.${near} En attendant, on garde de la marche et de la mobilité, sans charge. Dis-moi quand tu en as parlé, et on adapte tout ensemble.${rest}`,
  ];
}
