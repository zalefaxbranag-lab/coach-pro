// @ts-check
/**
 * La dictée d'une traite (sans IA) : le téléphone n'écrit pas toujours les virgules. « Ce matin 64 kilos taille 82 squat 3 fois 10 à
 * 60 », « 10 pompes 20 squats 30 secondes de gainage » : sans elles, un chiffre irait au voisin (la pesée au squat, les 30 secondes aux
 * squats). Ici, un « | » est posé là où une autre chose commence : un verbe, une pesée, des mensurations, l'exercice suivant.
 * Toujours à la place d'une espace : chaque caractère garde sa place dans le texte de l'élève. Dans le doute, rien n'est coupé. Pur.
 */

import { NOT_NOW } from "./tape-read.js";

const KG = "(?:kg|kilos?|kilogrammes?)";
const WHEN = "(?:ce matin|au reveil|a jeun|aujourd'hui|ce soir|ce midi|cet apres-midi)";
/** Ce qui suit un nombre et en fait autre chose qu'une décimale ou un tour. */
const UNITS = String.raw`(?:x|fois|series?|sets?|tours?|reps?|repetitions?|min|mn|minutes?|s|sec|secondes?|h|heures?|km|kilometres?|m|metres?|kg|kilos?|sur|%|\d)`;

/** Une phrase qui commence : « j'ai fait », « je pèse », avec ce qui la relie (« et j'ai », « ce matin j'ai »). */
const SAYS = new RegExp(String.raw` (?=(?:(?:et|puis|mais|donc|ensuite|apres|alors|sinon|aussi|enfin|du coup|${WHEN}) )*(?:j'ai|jai|j'en ai|je n'ai|j'etais|j'avais|on a|je (?:me |m')?(?:suis|sens|pese|fais|mange|marche|cours|dors|bois))(?![a-z'-]))`, "g");
/** « Quand j'ai », « ce que j'ai », « la dernière fois j'ai » : la même phrase continue. */
const GOES_ON = /(?:^|[\s'])(?:que?|qu|quand|si|ou|comme|car|lorsque|puisque|dont|parce|tandis|depuis|pendant|avant|fois|moment|tout|ce|celui|celle|ceux|exercices?|la|le|les|un|une|mes|mon|ma|de|d|du|des|a|au|aux|en|pas|plus|meme|c'est|crois|pense|dirais|et|puis|mais|donc|ensuite|apres|alors|sinon|aussi|enfin|coup|moi|sais|matin|midi|soir|reveil|jeun|aujourd'hui|hier|apres-midi)$/;

/** « Ce matin 64 kilos 5 », « je pèse 64 kilos 2 », « pesée 64,2 », « 64 kilos ce matin », puis autre chose. */
const WEIGHED = new RegExp(String.raw`(?<=^|\|| )((?:${WHEN} )*)((?:(?:je (?:me suis )?(?:pesee?|pese)|pesees?|mon poids|poids|balance)(?: (?:de|a|est de|est a|:))? ?)?)(\d{2,3}(?:\.\d{1,3})?)( ?${KG})?(?: (\d|\d{3})(?! ?${UNITS}(?![a-z])))?((?: ${WHEN})*)(?: (?=(?!(?:${KG}|${WHEN})(?![a-z'-]))([a-z][a-z'-]*))|(?=$|\|))`, "g");
/** Après un nombre de kilos : la charge d'un exercice (« 60 kilos au squat », « 8 kilos dans chaque main »). */
const LOADED = /^(?:au|aux|a|sur|de|d|du|des|en|par|pour|dans|chaque|de chaque|et|ou|x|fois|c'est|c'etait|qui|que|soit|facile|difficile|dur|lourd|leger)$/;

const PART = "(?:taille|ventre|nombril|hanches?|poitrine|buste|cuisses?|bras)";
/** « Taille 82 hanches 98 cuisse 56 » : des mensurations à la suite. */
const TAPE_RUN = new RegExp(String.raw`(?<=^|\|| )(?:(?:(?:mon|ma|mes|le|la|les) )?(?:tours? (?:(?:de|des|du) )?(?:(?:la|les|ma|mes|mon) )?)?${PART}(?: (?:est|a|de|fait|:))* ?\d{2,3}(?:\.\d)?(?: ?(?:cm|centimetres?|pouces?|inch(?:es)?))?(?! ?(?:${UNITS}(?![a-z])|cm|centimetres?|pouces?|inch|[\/.]))(?:(?: et| puis)? (?=(?:(?:mon|ma|mes|le|la|les) )?(?:tours? |${PART} ))|(?= |\||$)))+`, "g");
/** Un tour qui ne peut rien être d'autre : « tour de… », « taille 82 » (ni un vêtement, ni sa hauteur), « hanches 98 ». */
const SURE_TAPE = /\btours? |\btaille (?:(?:est|a|de|fait|:) )*(?:5[5-9]|[6-9]\d|1[0-3]\d)(?!\d)|\bhanches? (?:(?:sont|a|de|font|:) )*(?:6[5-9]|[7-9]\d|1\d\d)(?!\d)/;
/** Une taille de vêtement. */
const CLOTHES = /\b(?:jeans?|pantalons?|shorts?|leggings?|robes?|vestes?|ceintures?|maillots?|brassieres?|soutien-gorge|t-shirts?|culottes?|chemises?|pulls?|en|du) $/;

/** @param {string} s @param {number} at */
const cut = (s, at) => (s[at] === " " && s[at - 1] !== "|" && s[at + 1] !== "|" && s.slice(0, at).trim() && s.slice(at).trim() ? `${s.slice(0, at)}|${s.slice(at + 1)}` : s);
/** Ce qui est dit avant, dans le même morceau. @param {string} s @param {number} at */
const left = (s, at) => s.slice(s.lastIndexOf("|", at - 1) + 1, at);

/**
 * Coupe la phrase où commence un autre verbe, et autour d'une pesée ou de mensurations. À longueur égale.
 * @param {string} s texte normalisé, ponctuation déjà devenue « | » @param {(t: string) => number} moveAt combien de lettres prend
 * l'exercice qui commence ce texte (0 : aucun) @param {(t: string) => boolean} whole ce morceau se comprend tel quel @returns {string}
 */
export function cutClauses(s, moveAt, whole) {
  let out = s;
  for (const m of s.matchAll(TAPE_RUN)) {
    const at = /** @type {number} */ (m.index), end = at + m[0].length;
    // « 82 de tour de taille 98 de tour de hanches » : le chiffre est dit avant, chacun a déjà le sien.
    if (!SURE_TAPE.test(m[0]) || CLOTHES.test(s.slice(0, at)) || /\d(?: ?(?:cm|centimetres?))? (?:de|d'|en|au|pour(?: le| mon)?)(?: mon| le)? ?$/.test(s.slice(0, at)) || /^ ?(?:de|d'|en|au|pour)(?: le| mon)? ?(?:tours?|taille|hanches?)\b/.test(s.slice(end))) continue;
    // « Objectif tour de taille 75 » : un but, pas la mesure du jour ; il reste avec ses mots.
    if (NOT_NOW.test(left(s, at))) continue;
    out = cut(cut(out, m[0].endsWith(" ") ? end - 1 : end), at - 1);
  }
  for (const m of out.matchAll(WEIGHED)) {
    const [all, day, cue, , unit, dec, day2, next] = m, at = /** @type {number} */ (m.index), end = at + all.length - (next ? 1 : 0), rest = next ? out.slice(end + 1).split("|")[0] : "";
    const before = left(out, at), slept = /(?:\bheures?|\d ?h)(?: et demie?| ?\d{1,2})? $/.test(before);
    // « Dormi 8 heures 64 kilos 3 » : la pesée finit la phrase ; seulement après une nuit.
    if ((!unit && !cue) || (next ? LOADED.test(next) : !slept) || /(?:^| )(?:un|une|des|les?|de|au|avec|d|\d|a|charge) $/.test(before)) continue;
    const move = moveAt(rest), own = move > 0 && /(?:\b(?:a|avec) \d|\d ?(?:kg|kilos?)\b)/.test(rest.slice(move));
    // « 64 kilos 5 pompes » : cinq pompes ? Le chiffre n'est une décimale que si l'exercice a les siens.
    if (dec && dec.length === 1 && move && !/\d/.test(rest)) continue;
    // « 60 kilos squat 3 fois 10 » : sa charge ; « 64 kilos squat 3 fois 8 à 50 » : il a déjà la sienne.
    if (!cue && !day && !day2 && !slept && move && !(own && !before.trim())) continue;
    if (before.trim() && !cue && !slept && !(day2 && !/\d *$/.test(before))) continue;
    out = cut(cut(out, end), at - 1);
  }
  for (const m of out.matchAll(SAYS)) {
    const at = /** @type {number} */ (m.index), before = left(out, at), b = out.indexOf("|", at), part = `${before}${out.slice(at, b < 0 ? out.length : b)}`;
    if (GOES_ON.test(before.trimEnd()) || !(/\d/.test(before) || /(?:^| )(?:j'ai|jai|je|j'etais) /.test(before)) || whole(part)) continue;
    out = cut(out, at);
  }
  return out;
}

/** Le repas d'après commence : « … et du pain midi poulet riz soir soupe ». */
const MEAL_AT = / (?=(?:(?:et|puis|ensuite|apres) )?(?:(?:ce|le|a|au|pour le|pour) )?(?:midi|soir|gouter|diner|dejeuner|petit[- ]dej(?:euner)?|collation|encas|en-cas)(?![a-z'-]))/g;
const MEAL_SAID = /\b(?:matin|midi|soir|brunch|apero|mange|repas|petit[- ]dej(?:euner)?|dejeuner|dejeune|diner|dine|gouter|collation|en-?cas|snack)\b/;
/**
 * Trois repas dits d'une traite (« petit déjeuner 2 œufs midi poulet riz soir soupe ») : un morceau chacun. Seulement là où les deux
 * côtés disent de quoi manger. À longueur égale. @param {string} s @param {(t: string) => boolean} eats @returns {string}
 */
export function cutMeals(s, eats) {
  let out = s;
  for (const m of s.matchAll(MEAL_AT)) {
    const at = /** @type {number} */ (m.index), before = left(out, at), rest = s.slice(at).split("|")[0], again = [...rest.slice(1).matchAll(MEAL_AT)][0];
    const after = again ? rest.slice(0, 1 + /** @type {number} */ (again.index)) : rest;
    if (MEAL_SAID.test(before) && eats(before) && eats(after)) out = cut(out, at);
  }
  return out;
}

const N = String.raw`\d+(?:\.\d+)?`;
const TIME = "(?:s|sec|secondes?|min|mn|minutes?|h|heures?)";
const DIST = "(?:km|kilometres?|m|metres?)";
const GEAR = "(?:halteres?|kettlebells?|poids|disques?|elastiques?|bandes?|gourdes?|bouteilles?)";
/** Une charge, un effort : jamais combien. */
const LOAD = String.raw`(?:a|avec|@) ${N}(?: ${KG})?(?! (?:${TIME}|${DIST}|reps?|repetitions?|fois|series?|x) )|${N} ${KG}|(?:rpe|rir|effort|difficulte|intensite|ressenti)(?: (?:de|a))? ${N}(?: (?:sur )?10(?= ))?|(?:${GEAR}|charges?)(?: (?:de|a))? ${N}(?: ${KG})?|\d ${GEAR}(?: (?:de|a) ${N}(?: ${KG})?)?`;
/** Combien : « 3 fois 10 », « 3 séries de 30 secondes », « 1 minute 30 », « 5 km en 30 minutes », « 12 reps », « 20 ». */
const COUNT = String.raw`${N} (?:x|fois|(?:series?|sets?|tours?)(?: (?:de|d|a))?) ${N}(?: (?:reps?|repetitions?|${DIST}|${TIME}(?: \d{1,2}(?: (?:s|sec|secondes?))?)?))?|${N} ${DIST}(?: en ${N} ${TIME}(?: \d{1,2})?)?|${N} ${TIME}(?: (?:et demie?|\d{1,2}(?: (?:s|sec|secondes?|min|minutes?))?))?|${N} (?:reps?|repetitions?)(?: ${N} (?:fois|series?|sets?))?|${N} (?:fois|series?|sets?|tours?)|${N}(?: ${N}){0,3}(?: (?:fois|series?))?`;
const EITHER = new RegExp(`(?<= )(?:(${LOAD})|(${COUNT}))(?= )`, "g");
/** « 100 kilos à la » presse : la charge dite devant l'exercice. */
const LOAD_AHEAD = new RegExp(`(?<= )${N}(?: ${KG})? (?:aux?|a la|a l'|sur (?:la|le|les|l')) $`);

/** @typedef {{ i: number, j: number }} Span une place dans les mots : de `i` à `j` exclu */

/**
 * Où couper une phrase qui enchaîne plusieurs exercices : la place de chaque mot où commence le suivant. « 10 pompes 20 squats » :
 * devant 20 ; « squat 3 fois 10 à 60 presse 3 fois 12 » : devant presse. Vide : la phrase se lit déjà bien, ou il y a un doute.
 * @param {string[]} words mots et nombres (en chiffres) @param {Span[]} moves les exercices nommés, dans l'ordre @returns {number[]}
 */
export function cutMoves(words, moves) {
  const k = moves.length;
  if (k < 2) return [];
  const inName = (/** @type {number} */ i) => moves.some(m => i >= m.i && i < m.j);
  // Un nom d'exercice peut contenir un chiffre : il ne compte pas.
  const said = words.map((w, i) => (inName(i) ? "_" : w)), t = ` ${said.join(" ")} `;
  /** @type {number[]} */
  const starts = [];
  let p = 1;
  for (const w of said) { starts.push(p); p += w.length + 1; }
  const word = (/** @type {number} */ at) => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= at) i++; return i; };
  /** @type {(Span & { only: boolean })[]} */
  const counts = [];
  for (const m of t.matchAll(EITHER)) {
    if (!m[2]) continue;
    const at = /** @type {number} */ (m.index), i = word(at);
    counts.push({ i, j: word(at + m[2].length - 1) + 1, only: /^\S+ (?:fois|series?|sets?|tours?)$/.test(m[2]) && !/^ (?:de|d) /.test(t.slice(at + m[2].length)) });
  }
  const first = (/** @type {number} */ x) => {
    const load = LOAD_AHEAD.exec(t.slice(0, starts[moves[x].i]));
    return load ? word(load.index) : moves[x].i;
  };
  const lead = counts.some(c => c.i < moves[0].i), tail = counts.some(c => c.i >= moves[k - 1].j);
  const each = counts.length === k && counts.every((c, x) => !x || Math.min(c.i, moves[x].i) >= Math.max(counts[x - 1].j, moves[x - 1].j));
  if (each) return moves.slice(1).map((m, x) => Math.min(counts[x + 1].i, first(x + 1)));
  if (lead && !tail) {
    return moves.slice(1).map((m, x) => {
      const c = counts.find(c => !c.only && c.i >= moves[x].j && c.i < m.i);
      return c ? c.i : first(x + 1);
    });
  }
  if (!lead && tail) return moves.slice(1).map((m, x) => first(x + 1)).filter((at, x) => at !== moves[x + 1].i);
  return [];
}
