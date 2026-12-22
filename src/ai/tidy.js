// @ts-check
/**
 * La dictée, sans ce qui n'en dit rien : « euh », « du coup », « Salut Léa, », « note : », « voilà c'est tout, merci », les tirets d'une
 * liste, les emojis, les espaces en double, et le point que le téléphone met après un chiffre (« squat 80 3x8. »). Chaque caractère
 * gardé connaît sa place dans le texte de l'élève : « Pas compris » cite toujours ses mots.
 * Rien ici ne devine : ce qui pourrait dire quelque chose (« note 7/10 », « après ma séance ») reste.
 */
import { hums } from "./safety.js";
import { splice } from "./spoken.js";

/** @typedef {{ n: string, map: number[], ends: number[] }} Text `n` : normalisé (minuscules, sans accents) ; `map`, `ends` : où commence et finit chaque caractère dans l'original */

/** Au début d'une ligne : « - », « • », « 1) », « 2. ». Un « - » collé à un chiffre est un moins ; « * » est devenu « x ». */
const BULLET = /(?:^|(?<=\n)) *(?:[-–—](?= |[a-z])|[•·◦▪➤>]|x (?=[a-z])|(?:1?\d|20) ?\)|(?:1?\d|20)\. (?=[a-z\d])) */g;
/** « S'il te plaît », où qu'il soit. */
const PLEASE = /[ ,]*\b(?:s'il (?:te|vous) plait|stp|svp)\b/g;
/** « Note que… », « tu peux ajouter… », « enregistre : … » : demandé à l'app. Pas « note 7/10 », « note pour Léa », ni « ajoute 2 kg ». */
const ASKED = /(?:^|(?<=\n)) *(?:(?:est-ce que )?(?:tu|vous) (?:peux|peut|pourrais|pouvez) |(?:peux|pourrais)[- ]tu |(?:il )?faut |je (?:veux|voudrais) |j'aimerais )?(?:(?:me|m'|te) ?)?(?:note[rsz]?|ajoute[rsz]?|enregistre[rsz]?|inscri[srt]e?|marque[rsz]?|rentre[rsz]?)(?:[- ]moi)?(?! ?:? ?\d{1,2}(?:[.,]\d)? ?(?:\/|sur)|(?<=ajoute[rsz]?) ?:? ?\d{1,2}(?:[.,]\d)? ?(?:kg|kilos?)|(?<=note[rsz]?) (?:pour|a|au|de (?:la|ma|cette|mon|\d)|du (?:jour|matin|soir|coach)|sur|moyenne|globale|bonne|mauvaise|chez|tard|tot)\b)(?: que | qu'|(?: (?:ca|ceci))? ?[:,] ?| )(?=[a-z\d])/g;
/** « Et », « puis », « ensuite » en tête : la suite de rien. Pas « après », qui dit quand (« après ma séance »). */
const THEN = /(?:^|(?<=\n)) *(?:(?:et|puis|ensuite|enfin)[ ,]+)+(?=[a-z\d])/g;
/** « Bon squat 3x10 » : pour se lancer. Pas « bon sommeil », « bon repas » : là, il dit quelque chose. */
const WELL = /(?:^|(?<=\n)) *bon[ ,]+(?!(?:sommeil|moral|repas|appetit|petit|dej|dejeuner|diner|souper|gouter|plat|resto|courage|jour|debut|week|anniv\w*|rythme|etat|niveau|temps|feeling|ressenti|souvenir|retour|mood|coach)\b)(?=[a-z\d])/g;
/** Ce qui traîne au bout, une fois « voilà » parti : « séance faite et ». */
const LOOSE_END = /(?:[ ,]+(?:et|puis|ensuite|mais|donc)\b)*[\s,]*$/g;
/** « J'ai mal, au genou », « j'ai mal 😭 au genou » : une seule phrase. */
const ACHE = /(?<=\b(?:mal|douleurs?|gene|pointe)) ?, ?(?=(?:au|aux|a la|a l'|dans|derriere|sous|entre|vers)\b)/g;
/** Fin de phrase : un point qui n'est pas dans un nombre. */
const STOP = / ?(?:\.(?!\d)|!|…)+(?=\s|$)\s*/g;

/** « 1) squat… 2) presse… », d'une traite : une liste, dès qu'il y a un 1 et un 2. */
const LISTED = /(?:^|(?<=[\s,.;])) *\b1 ?\) ?(?=[a-z\d])[^\n]*[\s,.;]2 ?\) ?(?=[a-z\d])/;
const LISTED_AT = /[\s,.;]*(?<!\d)(?:1?\d|20) ?\) ?(?=[a-z\d])/g;

/** @param {string} s */
const re = s => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

/**
 * @param {{ n: string, map: number[] }} text `map` : une place de plus que `n`, la fin du texte
 * @param {string} [coach] prénom du coach, normalisé : « Salut Léa, »
 * @returns {Text}
 */
export function tidied({ n, map }, coach = "") {
  /** @type {Text} */
  let t = { n, map, ends: map.slice(1) };
  const cut = (/** @type {RegExp} */ x, by = "") => { t = splice(t, [...t.n.matchAll(x)].filter(m => m[0].length).map(m => ({ start: /** @type {number} */ (m.index), end: /** @type {number} */ (m.index) + m[0].length, by }))); };
  const who = `(?:coach|coache${coach ? `|${re(coach)}` : ""})`;
  cut(/ {2,}/g, " ");
  cut(/\br\.? ?p\.? ?e\.?(?= |\d|$)/g, "rpe"); // « R.P.E. 8 »
  cut(/ *\n[ \n]*/g, "\n");
  if (LISTED.test(t.n)) cut(LISTED_AT, "\n");
  cut(BULLET);
  cut(new RegExp(`^ *(?:salut|coucou|hello|bonjour|bonsoir|hey|yo|hi)[ ,]+${who}\\b(?: (?:c'est|ici) (?:[a-z-]+)(?= *[,.!:\\n]))?[ ,.!:]*`, "g"));
  cut(new RegExp(`[ ,.!]*\\b(?:merci|bises?|bisous?|a (?:demain|plus|bientot)|bonne (?:journee|soiree|nuit))[ ,]+${who}[ .!]*$`, "g"));
  cut(new RegExp(`^ *${who} ?[,!:]+ *`, "g"));
  cut(PLEASE);
  const all = hums(t.n);
  t = splice(t, all);
  cut(ASKED);
  cut(ACHE, " ");
  // « Note : euh, squat » : ce qui restait caché derrière.
  if (all.length) t = splice(t, hums(t.n));
  cut(THEN);
  cut(WELL);
  cut(STOP, "\n");
  cut(/(?: ?, ?){2,}/g, ", ");
  cut(LOOSE_END);
  cut(/^[\s,]+/g);
  cut(/ {2,}/g, " ");
  return t;
}
