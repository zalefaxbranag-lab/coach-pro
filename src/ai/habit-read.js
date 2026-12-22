// @ts-check
/**
 * Les habitudes qui ont un chiffre (« 8 000 pas », « Boire 1,5 L d'eau », « Dormir 7 h », « Marcher 30 min ») et ce que la dictée en
 * dit : l'habitude n'est cochée que si le chiffre dit l'atteint (« j'ai fait 5 000 pas » n'est pas « 8 000 pas : fait »).
 * Travaille sur le texte normalisé dont la ponctuation est devenue « | », nombres déjà réécrits (`spoken`). Pur.
 */
import { NUM_WORDS_RE, numOf } from "./spoken.js";

/** @typedef {'pas'|'eau'|'marche'|'sommeil'} CountKind pas ; litres ; minutes ; heures */

/** Un nombre écrit avec ses milliers : « 8 000 », « 10.000 », « 8000 ». @param {string} t */
const thousands = t => Number(t.replace(/[^\d]/g, ""));

/**
 * Le but d'une habitude chiffrée, lu dans son libellé ; null : pas de chiffre, ou un chiffre d'autre chose.
 * @param {string} label libellé normalisé (minuscules, sans accents) @returns {{ kind: CountKind, goal: number }|null}
 */
export function habitGoal(label) {
  const dec = (/** @type {string} */ x) => Number(x.replace(",", "."));
  let m = /(\d[\d .]*)\s*pas\b/.exec(label);
  if (m) return thousands(m[1]) >= 100 ? { kind: "pas", goal: thousands(m[1]) } : null;
  if ((m = /(\d+(?:[.,]\d+)?) ?k ?pas\b/.exec(label))) return { kind: "pas", goal: dec(m[1]) * 1000 };
  if (/\b(?:eau|boire|bois|hydrat\w*)\b/.test(label)) {
    if ((m = /(\d+(?:[.,]\d+)?) ?(?:l|litres?)\b/.exec(label))) return { kind: "eau", goal: dec(m[1]) };
    if ((m = /(\d+) ?(cl|ml)\b/.exec(label))) return { kind: "eau", goal: Number(m[1]) / (m[2] === "cl" ? 100 : 1000) };
    if ((m = /(\d+) (?:grands? )?verres?\b/.exec(label))) return { kind: "eau", goal: Number(m[1]) * 0.25 };
    return null;
  }
  if (/\b(?:dormir|dodo|sommeil|nuits?)\b/.test(label)) {
    if ((m = /(\d+(?:[.,]\d+)?) ?(?:h|heures?) ?(\d{2})?\b/.exec(label))) return { kind: "sommeil", goal: dec(m[1]) + Number(m[2] || 0) / 60 };
    return null;
  }
  if (/\b(?:march\w*|balade\w*|promen\w*)\b/.test(label)) {
    if ((m = /(\d+) ?(?:min|mn|minutes?)\b/.exec(label))) return { kind: "marche", goal: Number(m[1]) };
    if ((m = /(\d+(?:[.,]\d+)?) ?(?:h|heures?)\b/.exec(label))) return { kind: "marche", goal: dec(m[1]) * 60 };
  }
  return null;
}

const ABOUT = String.raw`(?:(?:environ|a peu pres|presque|plus de|moins de|au moins|genre|seulement|que|mes|les|tous mes|un total de|total|meme pas) )*`;
const COUNT = String.raw`(\d{1,3}(?:[ .]\d{3})+|\d{3,6}|${NUM_WORDS_RE})`;
const STEPS = new RegExp(String.raw`\b(?:(?:j'ai |jai )?(?:re)?(?:fait|marche|parcouru|atteint|depasse|couru)e? )?${ABOUT}(?:${COUNT}|(\d{1,2}(?:\.\d)?) ?k)(?: petits)? ?pas\b(?: (?:aujourd'hui|en tout|au total))?`, "g");
const AMOUNT = String.raw`(\d{1,4}(?:\.\d{1,2})?|${NUM_WORDS_RE}|une?)`;
const WATER = [
  // « Un litre et demi d'eau », « 3 verres d'eau », « 50 cl d'eau ».
  new RegExp(String.raw`\b(?:(?:j'ai |jai )?(?:bue?|pris) )?${ABOUT}${AMOUNT} ?(l|litres?|cl|ml|(?:grands? |petits? )?verres?) d'? ?eau\b`, "g"),
  // « Bu 2 L » : de l'eau, sauf si c'est dit (« bu 2 L de coca »).
  new RegExp(String.raw`\bbue? ${ABOUT}${AMOUNT} ?(l|litres?|cl|ml)\b(?! ?(?:de|d'|du)\b)`, "g"),
];
/** « Pas » qui n'est pas une négation. */
const STEP_WORDS = new RegExp(String.raw`\bmeme pas\b|(?:\d ?k?|\b${NUM_WORDS_RE}|\bmes) ?pas\b`, "g");
/** Un oubli ou une négation juste avant (« pas fait mes 8 000 pas ») ; « plus de 8 000 pas » n'en est pas une. */
const NOT = /\b(?:pas|jamais|oublie|oubliee|rate|ratee|zappe|zappee|loupe|loupee|manque)\b[^|]*$/;

/** Un litre de plus, sans « eau », une fois qu'il en est question (« un litre d'eau ce matin et un litre ce soir »). */
const MORE_WATER = new RegExp(String.raw`\b${AMOUNT} ?(l|litres?|cl)\b(?! ?(?:de|d'|du)\b)`, "g");
/** Le moment d'un nombre de pas : « 5 000 pas ce matin et 4 000 cet après-midi » s'additionnent. */
const MOMENT = /^ ?(?:ce matin|ce midi|cet apres-midi|cet aprem|ce soir|a midi|le (?:matin|midi|soir)|l'(?:apres-midi|aprem))\b/;

/**
 * Ce que la dictée chiffre : des pas, de l'eau. `n` : pas, ou litres. `no` : nié (« pas fait mes 8 000 pas »).
 * `part` : le compte d'un moment de la journée (« ce matin »), qui s'ajoute aux autres.
 * @param {string} s @returns {{ kind: 'pas'|'eau', n: number, no: boolean, part: boolean, start: number, end: number }[]}
 */
export function readCounts(s) {
  /** @type {{ kind: 'pas'|'eau', n: number, no: boolean, part: boolean, start: number, end: number }[]} */
  const out = [];
  /** @param {'pas'|'eau'} kind @param {number} n @param {RegExpMatchArray} m */
  const add = (kind, n, m) => {
    const start = m.index || 0, end = start + m[0].length;
    if (!Number.isFinite(n) || n <= 0 || out.some(x => start < x.end && end > x.start)) return;
    // Ce qui précède le chiffre, dans la même phrase ; « même pas 5 000 pas », « 9 000 pas et bu 2 L » : pas une négation.
    const before = s.slice(s.lastIndexOf("|", start - 1) + 1, start + m[0].indexOf(m[1] || m[2])).replace(STEP_WORDS, "");
    const when = MOMENT.exec(s.slice(end));
    out.push({ kind, n, no: NOT.test(before), part: !!when, start, end: when ? end + when[0].length : end });
  };
  for (const m of s.matchAll(STEPS)) { const n = m[2] ? Number(m[2]) * 1000 : /^\d/.test(m[1]) ? thousands(m[1]) : numOf(m[1]); if (n >= 100) add("pas", n, m); }
  for (const re of [...WATER, MORE_WATER]) {
    if (re === MORE_WATER && !out.some(x => x.kind === "eau")) break;
    for (const m of s.matchAll(re)) {
      const v = numOf(m[1]), u = m[2];
      add("eau", /verre/.test(u) ? v * 0.25 : u === "cl" ? v / 100 : u === "ml" ? v / 1000 : v, m);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

const WALK = String.raw`(?:marchee?s?|marche[rz]|balade[a-z]*|promen[a-z]*)`;
const TIME = String.raw`(?:(\d{1,2}|une) ?(?:heures?|h)(?![a-z]) ?(?:(\d{1,2})(?: ?(?:minutes?|min|mn))?\b)?|(\d{1,3}) ?(?:minutes?|min|mn)\b)`;
const WALKS = [
  new RegExp(String.raw`\b(?:(?:j'ai |jai )?(?:re)?fait )?(?:une |de la |la |ma )?(?:petite |grande |bonne |longue )?${WALK}(?: (?!(?:et|puis|mais|j'ai|je)\b)[a-z'-]+){0,4}?(?: ?:)? ${TIME}(?: (?:de marche|a pied|dehors))?`, "g"),
  new RegExp(String.raw`\b(?:(?:j'ai |jai )?(?:re)?fait )?(?:mes |les )?${TIME} (?:de |d'|a )(?:la )?${WALK}(?: (?:active|rapide|nordique|tranquille|dehors))?`, "g"),
];
/**
 * Du temps marché : « marché 45 minutes », « une heure de marche ». @param {string} s
 * @returns {{ min: number, no: boolean, start: number, end: number }[]}
 */
export function readWalk(s) {
  /** @type {{ min: number, no: boolean, start: number, end: number }[]} */
  const out = [];
  for (const re of WALKS) {
    for (const m of s.matchAll(re)) {
      const start = m.index || 0, end = start + m[0].length, min = m[3] ? Number(m[3]) : (m[1] === "une" ? 1 : Number(m[1])) * 60 + Number(m[2] || 0);
      if (min > 0 && !out.some(x => start < x.end && end > x.start)) out.push({ min, no: NOT.test(s.slice(s.lastIndexOf("|", start - 1) + 1, start)), start, end });
    }
  }
  return out;
}

/** De l'eau sans chiffre : « bu assez d'eau », « bien bu » (fait) ; « pas assez bu » (pas fait). Des pas : « j'ai fait mes pas ». */
const SAID = /** @type {[ 'pas'|'eau'|'marche', RegExp, boolean ][]} */ ([
  ["eau", /\b(?:pas|peu)(?: \w+)? (?:assez |beaucoup |suffisamment |bien )?bue?\b(?: (?:assez|beaucoup|suffisamment)(?: d'eau)?)?|\bbue? (?:pas|trop peu)(?: (?:assez|beaucoup))?(?: d'eau)?/, false],
  ["eau", /\bbue? (?:assez|suffisamment|bien|toute?|beaucoup)(?: (?:d'|mon |l')eau)?\b|\bbien (?:bue?|hydratee?)\b|\bbue? mon eau\b/, true],
  ["pas", /\bpas (?:fait|atteint|eu)(?: tous)? mes pas\b/, false],
  ["pas", /\b(?:fait|atteint|eu)(?: tous)? mes pas\b(?! \w)/, true],
  ["marche", /\b(?:pas|jamais|oubliee? de|pas pu|pas eu le temps de) (?:marchee?|marcher|fait ma marche|fait ma balade|(?:allee? )?me promener)\b/, false],
  // « Un peu marché », « marché 2 km » : pas de quoi dire que c'est fait.
  ["marche", /(?<!\b(?:un peu|a peine|vite fait|tres peu|peu) )\b(?:j'ai (?:bien |beaucoup )?marchee?|(?:bien|beaucoup) marchee?|fait ma (?:marche|balade|promenade)|me suis (?:bien )?promenee?)\b(?! (?:un peu|a peine|vite fait|tres peu|pas|\d))/, true],
]);
/**
 * La même chose sans chiffre. @param {string} s @param {CountKind} kind @returns {{ done: boolean, start: number, end: number }|null}
 */
export function saidPlain(s, kind) {
  for (const [k, re, done] of SAID) {
    const m = k === kind ? re.exec(s) : null;
    if (m) return { done, start: m.index, end: m.index + m[0].length };
  }
  return null;
}

/* ---------------- Les autres habitudes : les mots de leur libellé ---------------- */

/** Mots d'un libellé qui ne disent pas de quelle habitude il s'agit (« manger », « chaque », « le soir »). */
const VAGUE = new Set([
  "des", "les", "par", "pour", "une", "avec", "sans", "pas", "plus", "moins", "mes", "mon", "ses", "son", "ton", "tes", "aux", "dans", "sur", "chez", "que", "qui", "peu", "trop", "max",
  "min", "minimum", "maximum", "minutes", "minute", "fois", "jour", "jours", "journee", "soir", "matin", "midi", "nuit", "semaine", "heure", "heures", "avant", "apres", "entre", "pendant", "tous", "tout",
  "toutes", "toute", "chaque", "bien", "faire", "fait", "fais", "manger", "mange", "boire", "bois", "prendre", "prends", "mettre", "avoir", "aller", "etre", "garder", "essayer", "penser", "petit", "petite",
  "grand", "grande", "bon", "bonne", "vraie", "vrai", "moi", "deux", "trois", "aucun", "aucune", "zero", "jamais", "stop", "eviter", "evite", "limiter", "arreter", "ete",
]);
/** Verbes dont le participe ne commence pas comme l'infinitif : « Lire dix pages » se dit « j'ai lu ». @type {Record<string, string>} */
const SAID_AS = { lire: "lire|lue?s?", courir: "cour[iu][a-z]*", ecrire: "ecri[a-z]*", finir: "fini[a-z]*" };
/** Ce qui s'ajoute à « pas de sucre » sans rien changer : « j'ai pas mangé de sucre aujourd'hui ». */
const FILL = /^(?:j'ai|jai|je|j'|n'ai|n'|j'en|ai|en|et|de|d'|du|des|la|le|les|l'|un|une|mon|ma|mes|ce|cet|cette|pas|plus|zero|aucune?|jamais|ni|sans|rien|toute?|bue?|mangee?|prise?|fait|eue?|touchee?|fumee?|regardee?|aujourd'hui|soir|matin|midi|apres-midi|aprem|nuit|journee|hier|apres|avant|a|\d+(?:h\d*)?|h|heures?)$/;

/**
 * De quoi reconnaître une habitude dans une phrase. `n`, `unit` : son compte (« Lire 10 pages », « Méditer 10 min »). `not` : elle se
 * tient en ne faisant pas (« Pas de sucre »).
 * @typedef {{ lbl: string, words: RegExp[], n: number, unit: string, not: boolean }} HabitWords
 */
/** @param {string} lbl libellé normalisé (minuscules, sans accents) @returns {HabitWords} */
export function habitWords(lbl) {
  const list = [...new Set((lbl.match(/[a-z]{3,}/g) || []).filter(w => !VAGUE.has(w)))];
  const words = list.map(w => new RegExp(String.raw`\b(?:${SAID_AS[w] || (w.length < 5 ? `${w}s?` : `${(/er$/.test(w) ? w.slice(0, -1) : w).slice(0, 5)}[a-z]*`)})(?![a-z])`));
  const n = /(\d+) ?([a-z]+)/.exec(lbl);
  return { lbl: lbl.trim(), words, n: n ? Number(n[1]) : 0, unit: n ? (/^(?:min|mn)/.test(n[2]) ? "(?:min|mn)" : n[2].slice(0, 4)) : "", not: /^[^a-z0-9]*(?:pas|zero|sans|aucune?|jamais|ni)\b/.test(lbl) };
}

/** « Moins de sel », « éviter le pain » : rien ne dit que c'est tenu. */
const LESS = /^[^a-z0-9]*(?:eviter|evite|stop|moins|limiter|arreter)\b/;
/** Une négation ou un oubli avant l'habitude ; elle s'arrête à « mais », à « et j'ai » : « pas mangé de pain mais j'ai médité ». */
const MISSED = /\b(?:pas|plus|jamais|aucune?|sans|sauf|oublie|oubliee|rate|ratee|zappe|zappee|loupe|loupee|manque)\b/;
const near = (/** @type {string} */ t) => t.split(/ (?:mais|puis|donc|par contre) | et (?=(?:j'ai|jai|je|on a) )/).pop() || "";

/**
 * L'habitude est-elle dite dans ce morceau de phrase, faite ou pas ? Son libellé, ou TOUS ses mots : « repas : poulet » n'est pas
 * « Préparer mes repas ». Un compte dit suffit avec un seul de ses mots (« 5 légumes » pour « 5 fruits et légumes »), et en dessous
 * rien n'est dit (« 2 fruits »). null : autre chose, ou pas assez sûr. @param {HabitWords} h @param {string} t
 * @returns {{ start: number, end: number, done: boolean }|null}
 */
export function habitSaid(h, t) {
  const at = h.lbl.length > 2 ? new RegExp(String.raw`(?<![a-z\d])${h.lbl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z\d])`).exec(t) : null;
  if (at) return { start: at.index, end: at.index + at[0].length, done: !MISSED.test(near(t.slice(0, at.index))) };
  if (!h.words.length || LESS.test(h.lbl)) return null;
  const hits = h.words.map(re => re.exec(t)), some = hits.filter(m => !!m);
  if (!some.length) return null;
  const start = Math.min(...some.map(m => /** @type {RegExpExecArray} */ (m).index)), end = Math.max(...some.map(m => /** @type {RegExpExecArray} */ (m).index + /** @type {RegExpExecArray} */ (m)[0].length));
  const lead = t.slice(0, start);
  // Son compte : « 2 fruits », « 3 pages », « 5 min ». Devant un de ses mots, ou devant son unité.
  const before = h.n ? some.map(m => new RegExp(String.raw`\b(\d+|${NUM_WORDS_RE}) (?:(?:portions?|parts?) (?:de |d'))?$`).exec(t.slice(0, /** @type {RegExpExecArray} */ (m).index))) : [];
  const counts = [...before.map(m => (m ? numOf(m[1]) : NaN)), ...(h.n ? [...t.matchAll(new RegExp(String.raw`\b(\d+|${NUM_WORDS_RE}) ?${h.unit}`, "g"))].map(m => numOf(m[1])) : [])].filter(Number.isFinite);
  const count = counts.length ? Math.max(...counts) : NaN;
  if (count < h.n) return null;
  if (some.length < h.words.length && !(count >= h.n)) return null;
  if (!h.not) return { start, end, done: !MISSED.test(near(lead)) };
  // « Pas de sucre » : dite tenue seulement par une phrase qui ne dit que ça (« un café sans sucre » n'en est pas une).
  const rest = t.replace(/[^a-z\d' -]/g, " ").split(/\s+/).filter(w => w && !h.words.some(re => re.test(w)) && !FILL.test(w));
  return !rest.length && /\b(?:pas|zero|aucune?|jamais|ni|sans)\b/.test(lead) ? { start: 0, end: t.length, done: true } : null;
}

/**
 * « J'ai fait toutes mes habitudes » : toutes ; `but` : ce que la phrase en retire (« sauf l'eau »). null : elle ne le dit pas, ou le nie.
 * @param {string} t @returns {{ but: string }|null}
 */
export function allHabits(t) {
  const m = /\b(?:toutes?|tous) (?:mes |les )?habitudes?\b/.exec(t);
  if (!m || /\b(?:pas|presque|jamais|quasi\w*)\b/.test(t)) return null;
  const but = /\b(?:sauf|a part|sans)\b(.*)$/.exec(t);
  return { but: but ? but[1].trim() || "?" : "" };
}
