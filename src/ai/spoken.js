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

const N90 = "(?:90|quatre-vingt-dix)";
/** Un effort d'endurance : « 30 30 » ou « 30-30 » y dit des secondes d'effort et de repos ; avec un « / », c'est vrai partout. */
const CARDIO = /\b(?:cours(?:e|es)|couru|courir|courant|fractionnee?s?|intervalles?|vma|footing|sprints?|velo|rameur|elliptique|tapis|corde a sauter|stairmaster|assault|air ?bike)\b/;
/**
 * « Fractionné 30/30, 10 fois » : 10 × 30 secondes, jamais « 30 répétitions » ; sans combien de fois, il reste à le dire.
 * @param {RegExpMatchArray} m @returns {string|null}
 */
function intervals(m) {
  const s = m.input || "", i = m.index || 0, from = Math.max(...["\n", ".", ";", "!", "?"].map(c => s.lastIndexOf(c, i - 1))) + 1, to = s.slice(i).search(/[\n.;!?]/);
  // « 30-30 » ailleurs : deux séries de 30 ; « 2 x 8 à 60/60 » : deux charges.
  if ((!m[2].includes("/") || /(?:^| )(?:a|avec|@) ?$/.test(s.slice(from, i))) && !CARDIO.test(s.slice(from, to < 0 ? s.length : i + to))) return null;
  const n = m[1] || m[3];
  return n ? `${n} x ${/^\d+/.exec(m[2])} secondes` : "";
}

/** Une douleur dite juste avant une note : « mal au genou », ou la zone seule en début de phrase (« genou droit »). */
const PAIN_BEFORE = /(?:\b(?:mal|douleurs?|douloureu(?:x|ses?)|genes?)\b[^\d|,.;!?\n]{0,40}|(?:^|[|,.;!?\n]) *(?:(?:et|mon|ma|mes|le|la|les|l'|au|a la|a l'|aux|j'ai) ?)*(?:genoux?|rotule|bas du dos|haut du dos|dos|lombaires|epaules?|coudes?|poignets?|hanches?|chevilles?|talons?|pieds?|nuque|cou|tete)(?: (?:droite?|gauche))? ?:? ?(?:a )?)$/;

/** Ce qui se réécrit : le motif, et ce qu'il devient (null : rien ne change). @type {[RegExp, (m: RegExpMatchArray) => string|null][]} */
const REWRITES = [
  // Le chiffre est dans le nom, il ne compte pas des répétitions : « mobilité des hanches 90/90 », « Concept2 », « figure 4 », « t2b ».
  [new RegExp(String.raw`\b(?:(?:mobilite|rotations?|ouvertures?|switchs?|etirements?) (?:(?:de|du|des) |d')?(?:la |les |l')?)?(?:hanches?|hips?) (?:en |du |de |au )?${N90} ?\/? ?${N90}\b`, "g"), () => "mobilite des hanches"],
  [new RegExp(String.raw`(^|[.,;\n] ?|\b(?:et|puis|les|des|du|fait) )${N90} ?\/ ?${N90}\b`, "g"), m => `${m[1]}mobilite des hanches`],
  [/\b(?:rameur (?:(?:sur|avec) )?(?:(?:le|un|la) )?)?concept ?2\b(?! ?(?:x|series?|fois)\b)/g, () => "rameur"],
  [/\b(?:etirements? (?:en |de la )?)?figure (?:4|quatre)\b/g, () => "etirement des fessiers"],
  [/\bt2b\b/g, () => "toes to bar"],
  // « La femme de ménage est venue 2 h » : pas son ménage à elle.
  [/\b(?:femmes?|hommes?|aides?|agents?|produits?|scene) de menage\b/g, () => "menagere"],
  // « J'ai promené le chien une heure », « je me suis promenée 2 h » : une marche. « Pas promené le chien » ne dit rien d'autre.
  [/(?<!\b(?:pas|jamais|plus|rien|peu|pas pu|pas eu le temps de) )\b(?:(?:re)?promenee?s?|baladee?s?|sortie?s?|sorti) (?:avec )?(?:le|la|les|mon|ma|mes|nos|notre) (?:(?:petite?s?|gros|grosse|vieux|vieille) )?(?:chiens?|chiennes?|toutous?|chiots?)\b/g, () => "marche"],
  [/(?<!\b(?:pas|jamais|plus|rien|peu|pas pu|pas eu le temps de) )\b(?:promenee?s?|baladee?s?) (?:avec )?(?:le |la |les |mon |ma |mes |nos |notre )(?:petite?s? )?(?:bebe|fils|fille|enfants?|petite?s?|gamin\w*|poussette|loulou\w*)\b(?: (?:en|avec (?:la|sa|une)|dans (?:la|sa)) poussette)?(?= [^|.!?]{0,20}\b(?:\d+|une?|deux|trois|vingt|trente|quarante) ?(?:h|heures?|min|minutes?|mn|km|kilometres?)\b)/g, () => "marche"],
  [/\bje me suis (?:bien |un peu )?(?:promenee?|baladee?)\b(?= [^|.!?]{0,30}\b(?:\d+|une?|deux|trois|vingt|trente|quarante) ?(?:h|heures?|min|minutes?|mn|km|kilometres?)\b)/g, () => "marche"],
  [/(?<![\d/.,-] ?)\b(?:(\d{1,2}) ?(?:x|fois|series? de|tours? de|blocs? de) ?(?:de |du |en )?)?(15 ?[/-] ?15|20 ?\/ ?(?:10|20|40)|30 ?[/-] ?30|30 30|30 ?\/ ?(?:15|60|90)|40 ?\/ ?20|45 ?\/ ?(?:15|30)|60 ?\/ ?(?:30|60))\b(?! ?(?:[/-] ?\d|min|mn|minutes?|h|heures?|km|kg|kilos?)\b)(?: ?(?:s|sec|secondes?)\b)?(?:,? ?(?:x ?|pendant )?(\d{1,2}) ?(?:fois|series?|tours?|reps?|repetitions?|blocs?)\b)?/g, intervals],
  // « 1'30 », « 8' », « 45'' » : des minutes et des secondes, comme sur une fiche.
  [/(?<![\d.,'])(\d{1,2}) ?' ?([0-5]\d)(?: ?(?:''|"|s\b))?(?![\d'"])/g, m => `${m[1]} min ${m[2]}`],
  [/(?<![\d.,'])(\d{1,3}) ?(?:''|")(?![\d'"])/g, m => `${m[1]} sec`],
  [/(?<![\d.,'])(\d{1,3}) ?'(?![\da-z'"])/g, m => `${m[1]} min`],
  // « Mal au genou 4/5 », « bas du dos 2 sur 5 » : l'app note une douleur sur dix.
  [/(?<![\d.,/])([0-5]) ?(?:\/|sur) ?(?:5|cinq)\b(?! ?[\d/.,]\d)/g, m => (PAIN_BEFORE.test(/** @type {string} */ (m.input).slice(0, m.index)) ? `${Number(m[1]) * 2}/10` : null)],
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
  // « 22 kilos et demi », « 82 centimètres et demi », « un litre et demi », « 22 et demi ».
  [new RegExp(String.raw`\b${ONE}( ?(?:${KILO}|km|kilometres?|cm|centimetres?|litres?|l|metres?))? et demie?\b`, "g"), m => (Number.isInteger(numOf(m[1])) && (m[2] || !/^une?$/.test(m[1])) ? `${fr(numOf(m[1]) + 0.5)}${m[2] || ""}` : null)],
  // « 68 kg 400 », « 22 kilos 500 grammes » : des grammes, jamais des répétitions (ni « 100 kg 110 », deux charges).
  [new RegExp(String.raw`\b(\d{1,3})( ?${KILO}) (\d{3})(?: ?(?:g|grammes?)\b|${END})`, "g"), m => (Number(m[3]) % 50 === 0 ? `${fr(Number(m[1]) + Number(m[3]) / 1000)}${m[2]}` : null)],
  // « Poids 64 kilos 400 tour de taille 82 » : la suite est dite d'une traite.
  [new RegExp(String.raw`(?<=\b(?:pese|pesees?|poids|balance|matin|reveil|jeun)\b[^\d|,.;!?\n]{0,16})(\d{2,3})( ?${KILO}) (\d{3})(?= [a-z])(?! (?:m|metres?|km|kilometres?|kg|kilos?|x|fois|reps?|repetitions?|pas|kcal|calories?|ml|millilitres?|series?)\b)`, "g"), m => (Number(m[3]) % 50 === 0 ? `${fr(Number(m[1]) + Number(m[3]) / 1000)}${m[2]}` : null)],
  // « soixante-huit kilos », « soixante-huit kilos quatre » (le chiffre finit la phrase).
  [new RegExp(String.raw`\b(${NUM_WORDS_RE})( ?${KILO})\b`, "g"), m => `${fr(numOf(m[1]))}${m[2]}`],
  [new RegExp(String.raw`(\d ?${KILO}) (deux|trois|quatre|cinq|six|sept|huit|neuf)${END}`, "g"), m => `${m[1]} ${numOf(m[2])}`],
];

/**
 * Des morceaux du texte remplacés ; chaque caractère garde sa place dans le texte d'origine (`map`, `ends` : où commence et où finit ce
 * que dit le caractère k ; tout le morceau s'il a été réécrit).
 * @param {{ n: string, map: number[], ends: number[] }} t @param {{ start: number, end: number, by: string }[]} cuts dans l'ordre, sans recouvrement
 * @returns {{ n: string, map: number[], ends: number[] }}
 */
export function splice(t, cuts) {
  if (!cuts.length) return t;
  let out = "", last = 0;
  /** @type {number[]} */
  const at = [];
  /** @type {number[]} */
  const to = [];
  const keep = (/** @type {number} */ a, /** @type {number} */ b) => { out += t.n.slice(a, b); for (let k = a; k < b; k++) { at.push(t.map[k]); to.push(t.ends[k]); } };
  for (const { start, end, by } of cuts) {
    keep(last, start);
    out += by;
    for (let k = 0; k < by.length; k++) { at.push(t.map[start]); to.push(t.ends[end - 1]); }
    last = end;
  }
  keep(last, t.n.length);
  at.push(t.map[t.n.length]);
  return { n: out, map: at, ends: to };
}

/**
 * Le texte normalisé (minuscules, sans accents), les nombres dits en plusieurs mots réécrits en chiffres.
 * @param {{ n: string, map: number[], ends?: number[] }} t `map` : une place de plus que `n`, la fin du texte ; `ends` : si un morceau
 *   a déjà été enlevé (tidy.js)
 * @returns {{ n: string, map: number[], ends: number[] }}
 */
export function spoken({ n, map, ends = map.slice(1) }) {
  let t = { n: joined(n), map, ends };
  for (const [re, make] of REWRITES) {
    const cuts = [];
    for (const m of t.n.matchAll(re)) {
      const by = make(m), start = /** @type {number} */ (m.index);
      if (by !== null) cuts.push({ start, end: start + m[0].length, by });
    }
    t = splice(t, cuts);
  }
  return t;
}
