// @ts-check
/**
 * Les nombres dits à voix haute (dictée sans IA). Pur : ni réseau, ni monde.
 * `spoken` : un nombre dit en plusieurs mots n'en fait plus qu'un (« 22 kilos et demi » → « 22,5 kilos », « une heure et demie » →
 * « 1 h 30 », « trois quarts d'heure » → « 45 min », « soixante huit kilos » → « 68 kilos »). Chaque caractère garde sa place dans
 * le texte de l'élève (`map`, `ends`) : ce qu'on lui montre reste ses mots.
 */

/** @type {Record<string, number>} */
const NUMBERS = {
  zero: 0, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
  treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50,
  soixante: 60, cent: 100, cents: 100, mille: 1000,
};
const known = (/** @type {string} */ w) => Object.prototype.hasOwnProperty.call(NUMBERS, w);

/** Valeur d'un nombre écrit en lettres (« douze », « vingt-cinq », « quatre-vingt-dix », « huit-mille »), sinon NaN. @param {string} w */
export function wordValue(w) {
  if (known(w)) return NUMBERS[w];
  const parts = w.replace(/quatre-vingts?/g, "80").split("-").filter(p => p && p !== "et");
  if (parts.length < 2 && parts[0] !== "80") return NaN;
  let total = 0, cur = 0;
  for (const p of parts) {
    const v = p === "80" ? 80 : p === "un" || p === "une" ? 1 : known(p) ? NUMBERS[p] : NaN;
    if (!Number.isFinite(v)) return NaN;
    if (v === 1000) { total += (cur || 1) * 1000; cur = 0; }
    else if (v === 100) cur = (cur || 1) * 100;
    else cur += v;
  }
  return total + cur;
}

/** De deux à seize, dits d'un seul mot. */
export const SMALL = "deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize";
const WORD = String.raw`(?:zero|${SMALL}|vingts?|trente|quarante|cinquante|soixante|cents?|mille)`;
export const NUM_WORDS_RE = String.raw`${WORD}(?:-(?:et-)?(?:${WORD}|une?))*`;
/** Nombre (chiffres « 72.5 » ou « 72,5 », ou lettres). @param {string} s */
export const numOf = s => (/^\d/.test(s) ? Number(s.replace(",", ".")) : /^une?$/.test(s) ? 1 : wordValue(s));
/** Un nombre, en chiffres (décimales avec un point) ou en lettres. */
export const NUM = String.raw`(\d{1,4}(?:\.\d{1,2})?|${NUM_WORDS_RE})`;
/** Le même, « un » et « une » compris, avec la virgule du texte d'origine. */
const ONE = String.raw`(\d{1,4}(?:[.,]\d{1,2})?|${NUM_WORDS_RE}|une?)`;

/** Unités de poids. */
export const KILO = String.raw`(?:kg|kilos?|kilogrammes?)`;
/** @param {number} v */
const fr = v => String(Math.round(v * 100) / 100).replace(".", ",");
/** Ce qui peut suivre un nombre fini : la fin de la phrase, une ponctuation, un moment. */
const END = String.raw`(?=\s*(?:$|[.,;!?\n]|(?:ce|cette|au|a|sur|hier|et|puis|mais|aujourd'hui)\b))`;

/** Un nombre dit en plusieurs mots (« soixante huit », « quatre vingt dix », « huit mille »), à longueur égale. @param {string} n */
const joined = n => n
  .replace(/\bquatre (?=vingts?\b)/g, "quatre-")
  .replace(new RegExp(String.raw`\b(?:vingt|trente|quarante|cinquante|soixante|quatre-vingt)(?: et)? (?=(?:une?|${SMALL})\b)`, "g"), m => m.replace(/ /g, "-"))
  .replace(/\bdix (?=(?:sept|huit|neuf)\b)/g, "dix-")
  .replace(/\b(deux|trois|quatre|cinq|six|sept|huit|neuf) (?=cents?\b)/g, "$1-")
  .replace(new RegExp(String.raw`\b(cents?) (?=${WORD}\b)`, "g"), "$1-")
  .replace(new RegExp(String.raw`\b(${NUM_WORDS_RE}) (?=mille\b)`, "g"), "$1-")
  .replace(new RegExp(String.raw`\bmille (?=${WORD}\b)`, "g"), "mille-");

/** « … et demie », « … et quart », « … moins le quart ». */
const PART = String.raw`(et demie?|et quart|(?:et )?(?:trois[ -]quarts|3\/4)|moins (?:le |un )?quart)`;
/** @param {number} h @param {string} part */
const clock = (h, part) => `${/^moins/.test(part) ? h - 1 : h} h ${/demie?/.test(part) ? 30 : /^et quart/.test(part) ? 15 : 45}`;

/** Ce qui se réécrit : le motif, et ce qu'il devient (null : rien ne change). @type {[RegExp, (m: RegExpMatchArray) => string|null][]} */
const REWRITES = [
  // « 68 virgule 4 », « soixante-huit virgule quatre ».
  [new RegExp(String.raw`\b(\d{1,3}|${NUM_WORDS_RE}) virgule (\d{1,2}|${NUM_WORDS_RE})\b`, "g"), m => {
    const a = numOf(m[1]), b = numOf(m[2]);
    return Number.isInteger(a) && a <= 999 && Number.isInteger(b) && b < 100 ? `${a},${/^\d/.test(m[2]) ? m[2] : b}` : null;
  }],
  // Des durées sans chiffre, ou à moitié : « une petite demi-heure », « 1/2 heure », « trois quarts d'heure », « un quart d'heure ».
  [/\b(?:(?:une? )?(?:bonne |petite |grosse )?demie?[ -]heure|1\/2 ?(?:heure|h))\b/g, () => "30 min"],
  [/\b(?:(?:trois|3)[ -]quarts?|3\/4) d'heures?\b/g, () => "45 min"],
  [/\b(?:un |1 )?(?:petit |bon |gros )?(?:quart|1\/4) d'heure\b/g, () => "15 min"],
  [new RegExp(String.raw`\b(minuit|midi) ${PART}(?![a-z])`, "g"), m => { const h = m[1] === "midi" ? 12 : 0; return h || !/^moins/.test(m[2]) ? clock(h, m[2]) : "23 h 45"; }],
  [new RegExp(String.raw`\b${ONE} ?(?:h|heures?) ${PART}(?![a-z])`, "g"), m => { const h = numOf(m[1]); return Number.isInteger(h) && h >= 1 ? clock(h, m[2]) : null; }],
  [new RegExp(String.raw`\b${ONE} ?(?:min|mn|minutes?) et demie?\b`, "g"), m => (Number.isInteger(numOf(m[1])) ? `${numOf(m[1])} min 30` : null)],
  // « 22 kilos et demi », « 5 km et demi », « un litre et demi », « 22 et demi ».
  [new RegExp(String.raw`\b${ONE}( ?(?:${KILO}|km|kilometres?|litres?|l|metres?))? et demie?\b`, "g"), m => (Number.isInteger(numOf(m[1])) && (m[2] || !/^une?$/.test(m[1])) ? `${fr(numOf(m[1]) + 0.5)}${m[2] || ""}` : null)],
  // « 68 kg 400 », « 22 kilos 500 grammes » : des grammes, jamais des répétitions (ni « 100 kg 110 », deux charges).
  [new RegExp(String.raw`\b(\d{1,3})( ?${KILO}) (\d{3})(?: ?(?:g|grammes?)\b|${END})`, "g"), m => (Number(m[3]) % 50 === 0 ? `${fr(Number(m[1]) + Number(m[3]) / 1000)}${m[2]}` : null)],
  // « soixante-huit kilos », « soixante-huit kilos quatre » (le chiffre finit la phrase).
  [new RegExp(String.raw`\b(${NUM_WORDS_RE})( ?${KILO})\b`, "g"), m => `${fr(numOf(m[1]))}${m[2]}`],
  [new RegExp(String.raw`(\d ?${KILO}) (deux|trois|quatre|cinq|six|sept|huit|neuf)${END}`, "g"), m => `${m[1]} ${numOf(m[2])}`],
];

/**
 * Le texte normalisé (minuscules, sans accents), les nombres dits en plusieurs mots réécrits en chiffres. `map[k]`, `ends[k]` : où
 * commence et où finit, dans le texte d'origine, ce que dit le caractère k (tout le morceau d'origine s'il a été réécrit).
 * @param {{ n: string, map: number[] }} t `map` : une place de plus que `n`, la fin du texte
 * @returns {{ n: string, map: number[], ends: number[] }}
 */
export function spoken({ n, map }) {
  let s = joined(n), at = map, to = map.slice(1);
  for (const [re, make] of REWRITES) {
    let out = "", last = 0;
    /** @type {number[]} */
    const a = [];
    /** @type {number[]} */
    const b = [];
    for (const m of s.matchAll(re)) {
      const by = make(m), i = /** @type {number} */ (m.index), end = i + m[0].length;
      if (by === null) continue;
      out += s.slice(last, i) + by;
      for (let k = last; k < i; k++) { a.push(at[k]); b.push(to[k]); }
      for (let k = 0; k < by.length; k++) { a.push(at[i]); b.push(to[end - 1]); }
      last = end;
    }
    if (!last) continue;
    out += s.slice(last);
    for (let k = last; k < s.length; k++) { a.push(at[k]); b.push(to[k]); }
    a.push(at[s.length]);
    s = out;
    at = a;
    to = b;
  }
  return { n: s, map: at, ends: to };
}
