// @ts-check
/**
 * Les heures de sommeil dites dans une dictée (sans IA) : « dormi 7 h 30 », « nuit de 8 heures », « dormi que 4 heures »,
 * « dormi entre 6 et 7 heures », « dormi de 23 h à 6 h », « couchée à 23 h 30, levée à 7 h », « mal dormi, cinq heures à peine ».
 * Une heure de la journée n'est jamais une durée (« dormi à 23 h », « réveillée à 3 h ») : au moindre doute, rien.
 * Travaille sur le texte normalisé dont la ponctuation est devenue « | », nombres déjà réécrits (`spoken`). Pur.
 */
import { NUM_WORDS_RE, numOf } from "./spoken.js";

/** Un nombre d'heures, en chiffres ou en lettres. */
const N = String.raw`(\d{1,2}(?:\.\d{1,2})?|${NUM_WORDS_RE}|une)`;
const H = String.raw`(?:h|heures?)`;
/** « 7 h », « 7h30 », « sept heures trente », « 7 h 30 min ». */
const HM = String.raw`${N} ?${H}(?: ?(\d{1,2}|quinze|trente|quarante-cinq)(?: ?(?:min|mn|minutes?))?)?\b`;
/** Une heure de la journée : « 23 h 30 », « 23:30 », « minuit », « onze heures », « minuit trente ». */
const CLOCK = String.raw`(minuit|midi|\d{1,2}(?=:\d\d)|${N}(?= ?(?:h(?![a-z])|heures?\b)))(?: ?(?:heures?|h|:) ?)?(\d{2}|quinze|trente|quarante-cinq)?\b(?: ?(?:min|mn|minutes?)\b)?(?: (du (?:soir|matin)))?`;

/** Petits mots permis entre « dormi » et la durée : jamais « à », « vers », « jusqu'à », « de » (une heure de la journée suit). */
const SMALLS = String.raw`(?:(?:environ|a peine|a peu pres|presque|que|qu'|seulement|juste|moins de|plus de|pendant|genre|au moins|au total|en tout|peut-etre|quand meme|tout juste|max|maximum|bien|mal|trop|peu|beaucoup|comme un (?:bebe|loir)|cette nuit|la nuit|la nuit derniere|hier soir|de merde|:|c'etait|c'est|j'ai fait|dans les)\s*)*`;
/** La fin d'une durée dite seule : « cinq heures à peine », « 5 h max ». */
const TAIL = String.raw`(?: (?:environ|a peine|a peu pres|max|maximum|grand max|seulement|en tout|au total|quand meme|pas plus|de sommeil|cette nuit|la nuit derniere))*`;
/** Ce qui parle d'une nuit. */
const SLEPT = String.raw`(?:dormie?|dormis|sommeil|dodo|nuits?)`;

/** Une durée simple. @param {string} h @param {string|undefined} mi */
const hours = (h, mi) => { const x = numOf(h), m = mi ? numOf(mi) : 0; return Number.isFinite(x) && m < 60 ? x + m / 60 : NaN; };
/** Minutes depuis minuit. @param {string} word @param {string|undefined} mi @param {string|undefined} half */
function minutes(word, mi, half) {
  const h = word === "minuit" ? 0 : word === "midi" ? 12 : numOf(word), m = mi ? numOf(mi) : 0;
  if (!Number.isFinite(h) || h > 24 || m > 59) return NaN;
  return ((h < 12 && half === "du soir" ? h + 12 : h) % 24) * 60 + m;
}
/**
 * De l'heure du coucher à celle du lever, en heures. « Onze heures » le soir se dit 11 ou 23 : quand la nuit dépasserait 14 h, le
 * coucher de 8 h à midi est celui du soir. NaN : pas une nuit. @param {number} from @param {number} to
 */
function between(from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return NaN;
  let d = (to - from + 1440) % 1440;
  if (d > 14 * 60 && from >= 8 * 60 && from <= 12 * 60 + 59) d = (to - from - 720 + 2880) % 1440;
  return d > 120 && d <= 14 * 60 ? d / 60 : NaN;
}

const RANGE = String.raw`(?:entre )?${N} ?(?:a|ou|et|-|\/) ?${N} ?${H}\b`;
/** « Dormi 7 à 8 heures », « entre 6 et 7 heures », « 6 ou 7 heures de sommeil ». */
const IN_RANGE = [new RegExp(String.raw`\b${SLEPT}\b ?(?:de )?${SMALLS}${RANGE}`, "g"), new RegExp(String.raw`\b${RANGE} de sommeil\b`, "g")];
/** « Dormi de 23 h à 6 h », « nuit de minuit à 7 h ». */
const FROM_TO = new RegExp(String.raw`\b${SLEPT}\b(?: (?:cette nuit|environ))? (?:de|d'|entre) ?${CLOCK} ?(?:a|jusqu'a|et) ?${CLOCK}`, "g");
const BED = String.raw`(?:couchee?s?|au lit|endormie?s?|au dodo|dodo|coucher|coucher?e?)`;
const UP = String.raw`(?:levee?s?|reveillee?s?|debout|reveil|lever)`;
const AT = String.raw`(?: (?:ce matin|hier soir|cette nuit|hier|tot|tard))?(?: ?:)? (?:a|vers|vers les|a peu pres a|autour de|environ a|des)? ?`;
/** « Couchée à 23 h 30, levée à 7 h » ; dans l'autre sens aussi. */
const BED_UP = new RegExp(String.raw`\b${BED}${AT}${CLOCK}[^\d]{0,45}?\b${UP}${AT}${CLOCK}`, "g");
const UP_BED = new RegExp(String.raw`\b${UP}${AT}${CLOCK}[^\d]{0,45}?\b${BED}${AT}${CLOCK}`, "g");
/** « Dormi 7 h 30 », « nuit de 8 heures », « dormi que 4 heures » ; « 8 h de sommeil ». */
const SAID = [
  new RegExp(String.raw`\b(?:(?:dormie?|dormis)\b ?|(?:sommeil|dodo|nuits?)\b ?(?:de |d')?)${SMALLS}${HM}`, "g"),
  new RegExp(String.raw`\b${HM} (?:de (?:sommeil|dodo|nuit)|dormies?)\b`, "g"),
];
/** Une durée seule dans son morceau, juste après une phrase de sommeil : « mal dormi, cinq heures à peine ». */
const ALONE = new RegExp(String.raw`^[\s|]*(?:(?:environ|a peine|a peu pres|genre|seulement|juste|que|soit|en gros|et|mais) )*${HM}${TAIL}[\s|]*$`);
const NIGHT = new RegExp(String.raw`\b(?:${SLEPT}|insomnies?)\b`);
/** Une nuit en morceaux : on ne compte pas à sa place. */
const BROKEN = /\b(?:rendormie?|recouchee?|re-?dormi)\b/;
/** Pas la nuit dernière : un besoin, un but, une sieste. */
const NOT_FACT = /\b(?:faut|faudrait|besoin|objectif|but|devrais|voudrais|aimerais|essaye?r?|siestes?|aprem|apres-midi|apres midi)\b/;
/** « Pas dormi 8 h » ne dit pas combien ; « pas dormi plus de 4 h » le dit. */
const NOT_SLEPT = /\b(?:pas|jamais)(?: (?:trop|tres|vraiment|assez|beaucoup|bien))* $/;
/** Deux durées qui s'ajoutent : « dormi 3 h puis 4 h ». */
const PLUS_MORE = new RegExp(String.raw`^ ?(?:\| ?)?(?:(?:puis|et|plus|\+) ?)?(?:encore )?${N} ?${H}\b(?! ?(?:de|d')(?! ?(?:sommeil|dodo)))`);

/**
 * La nuit dite : ses heures (au dixième), et les morceaux du texte qui la disent. « Mal dormi 5 h » ne rend que « 5 h » : le reste se
 * lit ensuite. null : aucune durée sûre.
 * @param {string} s @returns {{ h: number, spans: [number, number][] }|null}
 */
export function readNights(s) {
  const broken = BROKEN.test(s);
  /** @param {number} h @param {number} a @param {number} b @returns {{ h: number, spans: [number, number][] }|null} */
  const got = (h, a, b) => (Number.isFinite(h) && h > 0 && h <= 16 ? { h: Math.round(h * 10) / 10, spans: [[a, b]] } : null);
  if (!broken) {
    for (const [re, back] of /** @type {[RegExp, boolean][]} */ ([[FROM_TO, false], [BED_UP, false], [UP_BED, true]])) {
      for (const m of s.matchAll(re)) {
        // CLOCK : heure, nombre lu dedans, minutes, « du soir ».
        const x = minutes(m[1], m[3], m[4]), y = minutes(m[5], m[7], m[8]), r = got(back ? between(y, x) : between(x, y), m.index || 0, (m.index || 0) + m[0].length);
        if (r) return r;
      }
    }
  }
  for (const re of IN_RANGE) {
    for (const m of s.matchAll(re)) {
      if (NOT_FACT.test(around(s, m.index || 0))) continue;
      const x = numOf(m[1]), y = numOf(m[2]);
      if (y > x && y - x <= 2) { const r = got((x + y) / 2, (m.index || 0) + m[0].length - rangeLen(m[0]), (m.index || 0) + m[0].length); if (r) return r; }
    }
  }
  for (const re of SAID) {
    for (const m of s.matchAll(re)) {
      const at = m.index || 0, end = at + m[0].length;
      if (NOT_FACT.test(around(s, at))) continue;
      if (broken || PLUS_MORE.test(s.slice(end))) return null;
      if (NOT_SLEPT.test(s.slice(Math.max(0, at - 30), at)) && !/\b(?:plus|moins) de\b|\bque\b/.test(m[0])) continue;
      const from = at + m[0].search(new RegExp(HM));
      const h = hours(m[1], m[2]);
      // « Dormi une heure » : une sieste, sauf si c'est dit comme une nuit (« dormi qu'une heure », « nuit d'une heure »).
      const r = h >= 2 || /\b(?:nuit|que|qu'|a peine|seulement)/.test(m[0]) ? got(h, from, end) : null;
      if (r) return r;
    }
  }
  let slept = false, at = 0;
  for (const part of s.split("|")) {
    const m = slept && !broken ? ALONE.exec(part) : null;
    if (m) { const h = hours(m[1], m[2]), r = h >= 2 && h <= 14 ? got(h, at, at + part.length) : null; if (r) return r; }
    if (part.trim()) slept = NIGHT.test(part) && !NOT_FACT.test(part);
    at += part.length + 1;
  }
  return null;
}
/** Le morceau de phrase autour d'un endroit du texte. @param {string} s @param {number} at */
function around(s, at) { const a = s.lastIndexOf("|", at - 1) + 1, b = s.indexOf("|", at); return s.slice(a, b < 0 ? s.length : b); }
/** Longueur de « entre 6 et 7 heures » à la fin d'un morceau. @param {string} t */
function rangeLen(t) { const m = new RegExp(`${RANGE}(?: de sommeil)?$`).exec(t); return m ? m[0].length : t.length; }
/** Le coucher sans le lever, ou l'inverse : la durée manque. @param {string} s */
export const halfNight = s => new RegExp(String.raw`\b(?:${BED}|${UP})${AT}${CLOCK}`).exec(s);
