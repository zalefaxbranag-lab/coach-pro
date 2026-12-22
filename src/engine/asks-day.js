// @ts-check
/**
 * « Quel jour t'arrange ? » · « Ok samedi » : la question du coach, et la réponse de l'élève (V5C-11). « Ok samedi » est un simple
 * accusé de réception après « C'est fait : on se voit samedi » ; juste après une question sur le jour, c'est la réponse, et elle doit
 * revenir au coach : rien n'est encore déplacé. Même chose pour « oui » quand il vient de proposer un seul jour.
 * La file, l'état d'un élève et la lecture des demandes (move-ask.js) s'en servent.
 */
import { unhum } from "../ai/safety.js";

/** Sans accents, en minuscules, apostrophes droites, espaces simples. @param {unknown} s */
export const plain = s => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2019\u02bc]/g, "'").replace(/\s+/g, " ");
/** Le même, sans ses « euh », « du coup », « en fait » : « euh je peux, euh, samedi ? ». @param {unknown} s */
export const plainAsk = s => plain(unhum(String(s ?? ""))).trim();

export const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
export const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
export const WD = DAYS.join("|"), MO = MONTHS.join("|");

/** « Quel jour t'arrange ? », « samedi ou dimanche ? », « dis-moi si ce jour te va ». Pas « quel jour as-tu eu mal ? ». */
const ASKS = new RegExp(`\\bquels? (?:autre )?(?:jours?|moment|creneau) ?(?:\\?|t'|te |tu (?:peux|pref|veux|es|serais)|on |peux|pref|pour (?:ta|la|notre) |est-ce que tu (?:peux|pref|veux)|irait|ce serait)|\\b(?:un |d')autres? jours?\\b|\\bqu'est-ce qui t'arrange|\\bsi ce jour te va\\b|\\bje te propose\\b|\\bquand (?:peux-tu|tu peux|es-tu|tu es|est-ce que tu)`
  + `|\\b(?:${WD})(?: \\d{1,2})?(?: (?:${MO}))? ou (?:le |plutot )?(?:${WD})\\b[^.!]{0,30}\\?`);
/** Ce que le coach propose : « je te propose samedi 26 décembre. ». */
const OFFER = /\bje te propose ([^.?!]*)/;
const A_DAY = new RegExp(`\\b(?:${WD}|demain|apres[- ]?demain)\\b`, "g");
/** « Oui », « ça me va », « parfait », sans autre jour, ni « mais », ni question. */
const YES = /^(?:(?:oui|ok|okay|d'accord|yes|parfait|super|top|nickel|genial|cool|volontiers|merci|avec plaisir|ca marche|ca me va|c'est bon|c'est parfait|impec\w*|coach)[ ,!.]*)+$/;

/** Le coach demande-t-il un jour ? @param {string|undefined} text */
export const asksDay = text => ASKS.test(plain(text));
/** Les mots du seul jour que le coach propose (« samedi 26 decembre »), "" s'il en propose plusieurs, ou aucun. @param {string|undefined} text */
export function offersOne(text) {
  const m = OFFER.exec(plain(text));
  return m && (m[1].match(A_DAY) || []).length === 1 ? m[1] : "";
}
/** @param {string|undefined} text */
export const saysYes = text => YES.test(plain(text).trim());
/**
 * « Ok samedi », « oui » : une réponse à la question du coach, pas un accusé de réception. @param {string|undefined} question le dernier
 * message du coach @param {string|undefined} reply
 */
export const answersDay = (question, reply) => (asksDay(question) && (plainAsk(reply).match(A_DAY) || []).length > 0) || (saysYes(reply) && !!offersOne(question));
