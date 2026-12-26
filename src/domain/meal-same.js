// @ts-check
/**
 * « Comme hier midi », « pareil que lundi », « petit déj comme d'habitude », « les restes d'hier soir » : un repas déjà noté, redit sans
 * le nommer. Tapé dans « Noter un repas » ou dicté, le même sens. Un aliment en plus (« comme hier, avec du pain »), et c'est un repas à
 * lire comme les autres. Pur.
 */

/** @typedef {'matin'|'midi'|'gouter'|'soir'} Moment */
/**
 * `day` : le jour dit (« hier », « avant » pour avant-hier, « jour » pour « comme ce midi », ou un jour de la semaine), null s'il n'est
 * pas dit ; `moment` : celui du repas à refaire ; `to` : celui du repas à noter (« ce soir, pareil qu'hier midi ») ; `usual` : « comme
 * d'habitude » ; `last` : « comme la dernière fois » ; `rest` : « les restes d'hier ».
 * @typedef {{ day: string|null, moment: Moment|null, to: Moment|null, usual?: true, last?: true, rest?: true }} Same
 */

/** @param {unknown} t minuscules, sans accents ni ponctuation */
export const flatWords = t => String(t ?? "").toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Le moment de la journée dit dans ces mots, ou null. @param {string} t texte à plat (`flatWords`) @returns {Moment|null} */
export function momentSaid(t) {
  return /\b(?:petit dej\w*|matin|matinee)\b/.test(t) ? "matin" : /\b(?:midi|dejeuner|dej)\b/.test(t) ? "midi"
    : /\b(?:gouter|collation|en cas|encas)\b/.test(t) ? "gouter" : /\b(?:soir|diner|souper)\b/.test(t) ? "soir" : null;
}

const SOME_TIME = "(?:(?:ce|le|du|au) (?:matin|midi|soir)|[àa] midi|matin|midi|soir|(?:au |le |mon |ton )?(?:petit[- ]?)?d[ée]j(?:euner|eun[ée])?|(?:au |le |mon |pour le )?(?:d[îi]ner|go[ûu]ter|souper)|(?:en |pour la |ma )?collation)";
const AHEAD = new RegExp(`^\\s*${SOME_TIME}(?![a-zà-ÿ])\\s*(?:[—–:,-]+\\s*)?(?:(?:j['’]ai|on a|ai)\\s+(?:mang[ée]|pris)\\s+)?`, "i");
/** Le repas sans son moment dit en tête : « Ce midi une quiche » → « Une quiche ». Rien d'autre à dire : tel quel. @param {string} label */
export function withoutMoment(label) {
  const t = label.replace(AHEAD, "").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : label;
}

const INSIDE = new RegExp(`(^|[\\s,(])${SOME_TIME}(?![a-zà-ÿ])`, "gi");
/** Le même, où que le moment soit dit (« une pizza ce midi » → « une pizza ») : il vient d'être changé à la main. "" : il ne disait que ça. @param {string} label */
export const noMoment = label => withoutMoment(label).replace(INSIDE, "$1").replace(/\s{2,}/g, " ").replace(/^[\s,:;–—-]+|[\s,:;–—-]+$/g, "");

export const WEEK_DAYS = Object.freeze(["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]);
const SAME = /\b(?:memes?|pareil(?:le)?s?|idem|comme|rebelote|habituel(?:le)?s?|restes?)\b/;
/** Un seul mot qui se suffit : « idem ». */
const ALONE = /^(?:idem|pareil|rebelote)$/;
/** Les seuls mots d'une telle phrase. */
const WORDS = new Set((`j ai je on a mange mangee mangeais pris prends reprends repris refait refais fait fini finis finir eu c est etait ca la le les un l d de du des au aux a ce cette cet mon ma mes que qu qui et
  meme memes chose choses repas plat pareil pareille pareils idem comme rebelote encore toujours aussi exactement tout tous toute toutes chaque jour jours fois habitude habitudes hab dab habituel habituelle habituels reste restes
  hier avant ${WEEK_DAYS.join(" ")} matin matins midi midis soir soirs gouter dejeuner dej diner petit p tit collation dernier derniere passe`).split(/\s+/));

/**
 * Ces mots renvoient-ils à un repas déjà noté ? `typing` : l'élève est en train d'écrire, le dernier mot peut manquer de lettres.
 * @param {string} text @param {{ typing?: boolean }} [o] @returns {Same|null}
 */
export function sameMealAs(text, { typing = false } = {}) {
  const t = flatWords(text), words = t.split(" ");
  if (!SAME.test(t) || (words.length < 2 && !ALONE.test(t) && !typing)) return null;
  if (words.some((w, i) => !WORDS.has(w) && !(typing && i > 0 && i === words.length - 1 && [...WORDS].some(x => x.startsWith(w))))) return null;
  // Après « comme », « pareil que », « les restes de » : le repas à refaire ; avant : celui à noter.
  const cut = t.match(/^(.*?)\b(?:comme|pareil(?:le)?s?(?: que?)?|idem(?: que?)?|rebelote|memes?(?: chose| repas| plat)?(?: que?)?|restes?|habituel\w*)\b(.*)$/);
  const before = cut ? cut[1] : "", after = cut ? cut[2] : t;
  const day = /\bavant hier\b/.test(after) ? "avant" : /\bhier\b/.test(after) ? "hier" : WEEK_DAYS.find(d => new RegExp(`\\b${d}\\b`).test(after)) || (/\bce (?:matin|midi|soir)\b/.test(after) ? "jour" : null);
  const usual = !day && /\b(?:habitudes?|hab|dab|habituel\w*|toujours|tous les (?:jours|matins|midis|soirs)|chaque (?:jour|fois|matin|midi|soir))\b/.test(t);
  const last = !day && !usual && /\bderniere fois\b/.test(t), rest = /\brestes?\b/.test(t);
  if (rest && !day) return null; // « j'ai fini les restes » : lesquels ?
  return { day, moment: momentSaid(after), to: momentSaid(before), ...(usual ? { usual: /** @type {const} */ (true) } : {}), ...(last ? { last: /** @type {const} */ (true) } : {}), ...(rest ? { rest: /** @type {const} */ (true) } : {}) };
}
