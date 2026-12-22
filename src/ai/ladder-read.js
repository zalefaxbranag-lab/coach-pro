// @ts-check
/**
 * Des séries qui changent d'une fois à l'autre, et des fourchettes (dictée sans IA). Pur : ni réseau, ni monde.
 * « Développé couché 10, 8, 6 à 60 kilos », « squat 12/10/8 à 60/70/80 », « 60 x 12, 70 x 10 », « 4 x 8 à 60, 60, 65, 65 »,
 * « 3 x 10 à 60, la dernière à 8 » : réécrites en séries simples, que la dictée sait lire (« 1 x 10 a 60 kg, 1 x 8 a 60 kg… »).
 * « 3 séries de 8 à 10 à 60 kg », « vélo 20 à 30 minutes » : le plus petit des deux, ce qui est sûr.
 * Rien n'est réécrit sans un exercice nommé juste avant (ou juste après : « 10, 8, 6 tractions ») : un tour, une date ou une note sur 10
 * restent ce qu'ils sont.
 */

import { splice } from "./spoken.js";

/** @typedef {{ v: number, from: number, end: number, sep: string, unit: string }} Num un nombre de la liste, et ce qui le sépare du précédent */

const KG = String.raw`(?:kg|kilos?|kilogrammes?)\b`;
/** Entre deux nombres d'une liste : « 10, 8 », « 10/8 », « 10-8 », « 10 puis 8 », « 10 et 8 », « 10 8 ». */
const SEP = /^(?: ?, ?(?:et |puis |et puis )?| ?\/ ?| ?- ?| (?:et|puis|et puis) (?:a )?| )(?=\d)/;
/** Ce qui peut suivre une liste finie : une fin, un moment, un ressenti ; jamais un nom (« 10, 8, 6 pompes » : le 6 est à elles). */
const AFTER = /^\s*(?:$|[,.;!?\n|()@]|(?:et|puis|mais|ce|cet|cette|hier|aujourd'hui|au|aux|sur|par|chaque|de chaque|sans|pour|en|avec|a|c'etait|c'est|facile|dure?|difficile|correcte?|tranquille|rpe|rir|j'ai|je|environ|en tout|sauf|dont|(?:la |ma )?derniere|tout)(?![a-z]))/;
/** Après une charge, « à la presse », « aux fentes » : un autre exercice. */
const ELSEWHERE = /^\s*(?:a (?!\d)|aux? |sur )/;
/** Une date écrite en chiffres : « 12/10/26 ». */
const DATE = /^\d{1,2} ?([/-]) ?\d{1,2} ?\1 ?(?:20)?(?:2[4-9]|3\d)(?!\d)/;

/** L'exercice d'après a ses propres chiffres : « tractions 8 6 5 développé couché 10 8 6 ». */
const OWN = /^ ?[:,]? ?(?:(?:a|avec|@) )?\d/;

/**
 * Les nombres dits à la suite, à partir de `i`. `at` : combien de lettres prend l'exercice qui commence un texte.
 * @param {string} s @param {number} i @param {{ max: number, dec: boolean, unit: RegExp, ratio: number, load?: boolean, open?: boolean }} o `open` : le nombre d'après touche l'exercice (« 10/8/6 tractions »)
 * @param {Moves["at"]} [at0]
 * @returns {Num[]}
 */
function listAt(s, i, o, at0) {
  /** @type {Num[]} */
  const out = [];
  // « 10,8,6 » sans espace : trois nombres, pas des décimales.
  const tight = /^\d{1,2}(?:,\d{1,2}){2,}(?![\d,])/.test(s.slice(i, i + 40));
  let at = i, sep = "";
  for (;;) {
    const m = (tight || !o.dec ? /^\d{1,3}(?![\d.]|,\d)/ : /^\d{1,3}(?:[.,]\d{1,2})?(?!\d)/).exec(tight ? s.slice(at, at + 4).replace(/,.*$/, "") : s.slice(at, at + 8));
    if (!m) break;
    const v = Number(m[0].replace(",", ".")), last = out[out.length - 1];
    if (!v || v > o.max || (last && Math.max(v, last.v) / Math.min(v, last.v) > (sep === " " && Math.max(v, last.v) > 6 ? Math.min(o.ratio, 1.5) : o.ratio))) break;
    let end = at + m[0].length;
    const u = o.unit.exec(s.slice(end)), unit = u ? u[1] : "";
    if (u) end += u[0].length;
    // « 2 x 10 », « 10 fois » : le début d'une autre série, pas la suite de la liste.
    if (/^ ?(?:x|×|\*|fois|series?|sets?|tours?)(?![a-z])/.test(s.slice(end))) break;
    out.push({ v, from: at, end, sep, unit });
    const next = SEP.exec(s.slice(end));
    if (!next) break;
    sep = next[0].trim() || " ";
    at = end + next[0].length;
  }
  // « 10, 8, 6, 12 pompes » : le dernier nombre est à ce qui suit ; « à 60 kilos tractions 8 6 5 », « 8 6 5 développé couché 10 8 6 » : non.
  const next = (/** @type {string} */ x) => { const size = at0 && /^ [a-z]/.test(x) ? at0(x.slice(1, 70)) : 0; return size > 0 && (!!o.load || OWN.test(x.slice(1 + size))); };
  const over = (/** @type {string} */ x) => (AFTER.test(x) || next(x) || (!!o.open && /^ ?[/-] ?\d{1,2}(?![\d.,])/.test(x))) && !(o.load && ELSEWHERE.test(x));
  while (out.length && !over(s.slice(out[out.length - 1].end))) out.pop();
  return out;
}

const REPS = { max: 100, dec: false, unit: /^ ?(reps?|repetitions?)(?![a-z])/, ratio: 3 };
const TIMES = { max: 300, dec: false, unit: /^ ?(s|sec|secondes?|min|minutes?)(?![a-z])/, ratio: 3 };
const LOADS = { max: 400, dec: true, unit: new RegExp(`^ ?(${KG})`), ratio: 2, load: true };
const fr = (/** @type {number} */ v) => String(v).replace(".", ",");

/** Une liste, ou une fourchette ? « 8-10 » et « 8/10 » disent « entre 8 et 10 ». @param {Num[]} l */
const isList = l => (l.length >= 3 ? true : l.length === 2 && !(l[1].sep === " ") && !(/^[/-]$/.test(l[1].sep) && l[1].v >= l[0].v));

/**
 * Les séries égales à la suite n'en font qu'une : « 8, 8, 7 à 60 » → « 2 x 8 a 60 kg, 1 x 7 a 60 kg ».
 * @param {{ n: number, unit: string, kg: number|null }[]} sets
 */
function written(sets) {
  /** @type {{ n: number, unit: string, kg: number|null, times: number }[]} */
  const out = [];
  for (const x of sets) {
    const last = out[out.length - 1];
    if (last && last.n === x.n && last.unit === x.unit && last.kg === x.kg) last.times++;
    else out.push({ ...x, times: 1 });
  }
  return out.map(x => `${x.times} x ${x.n}${x.unit ? ` ${x.unit}` : ""}${x.kg === null ? "" : ` a ${fr(x.kg)} kg`}`).join(", ");
}

/** La charge dite juste avant la liste (« 60 kg : 10, 10, 8 », « à 60 10/10/8 »). */
const LOAD_BEFORE = new RegExp(String.raw`(?:(?:^|[ ,:])(?:a|avec|@) ?(\d{1,3}(?:[.,]\d{1,2})?)(?: ?${KG})?|(?:^|[ ,:])(\d{1,3}(?:[.,]\d{1,2})?) ?${KG})(?: ?[:,])? ?$`);
/** Combien de séries, dit juste avant (« 3 séries de », « 3 x », « 3 fois »). */
const COUNT_BEFORE = /(?:^|[ ,:])(\d{1,2}) ?(?:x|×|\*|fois|(?:series?|sets?|tours?)(?: (?:de|d'|a))?)(?: ?[:,])? ?$/;

/** Ce que compte un chiffre dit avec un exercice : sa charge, une charge légère (fentes, mollets : quarante, ça se fait), des secondes, des mètres ; "" : rien de tout ça. @typedef {'charge'|'longue'|'tenue'|'endurance'|'nage'|''} Kind */
/** @typedef {{ before: (t: string) => boolean, at: (t: string) => number, kind: (t: string) => Kind }} Moves un exercice est-il nommé dans ces mots ? combien de lettres prend celui qui commence le texte (0 : aucun) ? que compte le dernier nommé ? */
/** « 10, 8, 6 tractions », « 10, 8 et 6 répétitions au développé couché » : l'exercice est dit après sa liste. */
const LINK_AFTER = /^(?: ?(?:reps?|repetitions?))? ?(?:(?:de|d'|du|des|a|au|aux|en)(?: (?:la|l'))? ?)?(?=[a-z])/;

/** @param {string} s @param {number} i @param {Moves} moves @returns {{ start: number, end: number, by: string }|null} */
function ladderBefore(s, i, moves) {
  // « Le 12/12 squat 3 x 10 » : une date.
  if (/\b(?:le|du|au) $/.test(s.slice(0, i)) && /^\d{1,2} ?[/-] ?\d{1,2}(?! ?[/-] ?\d)/.test(s.slice(i))) return null;
  // « 10 8 6 tractions », d'une traite : trois nombres voisins au moins.
  const run = /^\d{1,2}(?: \d{1,2}){2,5}(?= [a-z])/.exec(s.slice(i)), row = run ? run[0].split(" ").map(Number) : [];
  const flat = row.length > 0 && row.every((v, k) => v >= 3 && (!k || Math.max(v, row[k - 1]) / Math.min(v, row[k - 1]) <= 1.5));
  /** @type {Num[]} */
  const l = run && flat ? row.map((v, k) => ({ v, from: i, end: i + run[0].length, sep: k ? " " : "", unit: "x" })) : listAt(s, i, { ...REPS, max: 60, open: true });
  const count = COUNT_BEFORE.exec(s.slice(0, i));
  // Le dernier nombre touche l'exercice : `listAt` l'a laissé de côté.
  if (!l.length) return null;
  const last = l[l.length - 1], tail = /^(?: ?, ?(?:et |puis )?| ?\/ ?| ?- ?| (?:et|puis) )(\d{1,2})(?![\d.,])/.exec(s.slice(last.end)) || (l.length > 1 && last.unit ? [""] : null);
  if (!tail) return null;
  const reps = [...l.map(x => x.v), ...(tail[1] ? [Number(tail[1])] : [])], at = last.end + tail[0].length, link = LINK_AFTER.exec(s.slice(at));
  const size = link ? moves.at(s.slice(at + link[0].length)) : 0;
  if (!link || !size || reps.some((v, k) => k && Math.max(v, reps[k - 1]) / Math.min(v, reps[k - 1]) > 2) || (count && Number(count[1]) !== reps.length)) return null;
  // « 10-12 pompes » : une fourchette. « 15 abdos, 12 pompes » n'arrive pas ici.
  if (reps.length === 2 && (!/et|puis|[/-]/.test(tail[1] ? tail[0] : last.sep) || reps[1] >= reps[0])) return null;
  const from = at + link[0].length, name = s.slice(from, from + size), rest = from + size, to = /^,? ?(?:a|avec|@) ?(?=\d)/.exec(s.slice(rest)), loads = to ? listAt(s, rest + to[0].length, LOADS) : [];
  const each = loads.length === reps.length ? loads.map(x => x.v) : reps.map(() => (loads.length ? loads[0].v : null));
  return { start: count ? i - count[0].replace(/^[ ,:]/, "").length : i, end: loads.length ? loads[loads.length === reps.length ? loads.length - 1 : 0].end : rest, by: `${name} ${written(reps.map((n, k) => ({ n, unit: "", kg: each[k] })))}` };
}

/**
 * Ce que dit la liste qui commence en `i`, réécrit ; null : pas une liste de séries.
 * @param {string} s @param {number} i @param {Moves} moves @returns {{ start: number, end: number, by: string }|null}
 */
function ladderAt(s, i, moves) {
  const head = s.slice(0, i);
  // « à 14, 10 à 16 » : le 14 est une charge, pas une série ; « 8/10 » après une charge est une note.
  const count = COUNT_BEFORE.exec(head), kg = count ? null : LOAD_BEFORE.exec(head);
  if (!count && !kg && /(?:^|[ ,:])(?:a|avec|@|de|rpe|rir|effort|note|forme|niveau|semaine|jour|le|du|des|x|entre)(?: a| de)? ?$/.test(head)) return null;
  if (DATE.test(s.slice(i))) return null;
  const start = count ? i - count[0].replace(/^[ ,:]/, "").length : kg ? i - kg[0].replace(/^[ ,:]/, "").length : i;
  const n = count ? Number(count[1]) : 0;
  const times = listAt(s, i, TIMES, moves.at), unit = times.length ? times[times.length - 1].unit : "";
  if (unit && times.length > 1 && isList(times) && (!n || n === times.length)) {
    return { start, end: times[times.length - 1].end, by: written(times.map(t => ({ n: t.v, unit: t.unit || unit, kg: null }))) };
  }
  // « 4 x 8 60/60/65/65 » : une charge par série, sans « à ».
  const one = n > 1 ? /^(\d{1,2})(?: ?(?:reps?|repetitions?))? (?=\d)/.exec(s.slice(i)) : null, bare = one ? listAt(s, i + one[0].length, LOADS, moves.at) : [];
  if (one && bare.length === n && bare.some(l => l.v > Number(one[1]))) return { start, end: bare[n - 1].end, by: written(bare.map(l => ({ n: Number(one[1]), unit: "", kg: l.v }))) };
  const reps = listAt(s, i, REPS, moves.at);
  if (!reps.length) return null;
  const last = reps[reps.length - 1];
  // La charge, ou les charges, dites après.
  const link = /^(?: ?, ?)? ?(?:(?:le )?tout |chaque fois )?(?:a|avec|@) ?(?=\d)/.exec(s.slice(last.end)), loads = link ? listAt(s, last.end + link[0].length, LOADS, moves.at) : [];
  // « à 60, 10 à 70 » : le 10 est une série de plus, il a sa propre charge.
  while (loads.length > 1 && /^ (?:a|avec|@) ?\d/.test(s.slice(loads[loads.length - 1].end))) loads.pop();
  const only = loads.length ? loads[0] : null, before = kg ? Number(String(kg[1] ?? kg[2]).replace(",", ".")) : null;
  if (isList(reps) && (!n || n === reps.length)) {
    // Deux nombres seulement, sans charge ni compte : « pompes 15, 12 » reste à demander, sauf « 15 puis 12 ».
    if (reps.length === 2 && !n && !only && before === null && !/puis|^[/-]$/.test(reps[1].sep)) return null;
    // « Squat 80, 70, 60 » : des charges, sans doute ; à préciser.
    if (!only && before === null && !last.unit && reps.some(r => r.v > 30)) return null;
    const each = loads.length === reps.length ? loads.map(l => l.v) : reps.map(() => (only ? only.v : before));
    return { start, end: loads.length === reps.length ? loads[loads.length - 1].end : only ? only.end : last.end, by: written(reps.map((r, k) => ({ n: r.v, unit: "", kg: each[k] }))) };
  }
  // « 4 x 8 à 60, 60, 65, 65 » : une charge par série.
  if (n > 1 && reps.length === 1 && loads.length === n) return { start, end: loads[n - 1].end, by: written(loads.map(l => ({ n: reps[0].v, unit: "", kg: l.v }))) };
  // « 3 x 10 à 60, la dernière à 8 » : une série de moins, et la dernière.
  if (n > 1 && reps.length === 1 && loads.length <= 1) {
    const end = only ? only.end : last.end;
    const end2 = /^,? ?(?:(?:et|mais|sauf|dont) )?(?:(?:que|seulement) )?(?:(?:pour|sur) )?(?:la |ma |une )?derniere(?: serie)?(?: ?:|,)? ?(?:(?:a|de|avec|j'ai fait|fait|c'etait) )?(?:que |seulement )?(\d{1,2})(?: ?(?:reps?|repetitions?))?(?: (?:a|avec) (\d{1,3}(?:[.,]\d)?)(?: ?(?:kg|kilos?))?)?(?![\d.,]*\d| ?(?:kg|kilos?|min|sec|s|x)\b)/.exec(s.slice(end));
    if (end2) {
      const w = only ? only.v : null, all = Array.from({ length: n - 1 }, () => ({ n: reps[0].v, unit: "", kg: w }));
      return { start, end: end + end2[0].length, by: written([...all, { n: Number(end2[1]), unit: "", kg: end2[2] ? Number(end2[2].replace(",", ".")) : w }]) };
    }
  }
  return null;
}

/** Au-delà, le nombre de séries d'une séance s'arrête. */
const MAX_SETS = 20;
/**
 * « 60 x 12 », « 60 kg x 12 » : la charge d'abord ; « 12 x 60 », « 6 fois 80 » : ses répétitions, puis la charge. Seulement si l'exercice en
 * porte une : « gainage 45 x 3 » fait trois fois 45 secondes, « course 8 x 400 » huit fois 400 mètres.
 * @param {string} a @param {string|undefined} ua @param {string} b @param {string|undefined} ub @param {Kind} kind @returns {string|null}
 */
function byLoad(a, ua, b, ub, kind) {
  const x = Number(a.replace(",", ".")), y = Number(b.replace(",", "."));
  if (ua && !ub && Number.isInteger(y) && y <= 60) return `${y} reps a ${fr(x)} kg`;
  if (ua || ub) return null;
  if (kind === "charge" || kind === "longue") {
    if (x > MAX_SETS) return x <= 400 && Number.isInteger(y) && y <= 30 ? `${y} reps a ${fr(x)} kg` : null;
    return Number.isInteger(x) && y <= 400 && (kind === "longue" ? x >= 8 && y >= 40 : y >= (x >= 6 ? 40 : 60)) ? `${x} reps a ${fr(y)} kg` : null;
  }
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (kind === "tenue") return x > MAX_SETS && y <= 10 ? `${y} x ${x} secondes` : null;
  if (kind === "endurance" || kind === "nage") {
    const far = (/** @type {number} */ v) => v >= 100 || (kind === "nage" && (v === 25 || v === 50 || v === 75));
    return far(y) && x <= 40 ? `${x} x ${y} metres` : far(x) && y <= 40 ? `${y} x ${x} metres` : null;
  }
  return x > MAX_SETS && y <= 10 ? `${y} x ${x}` : null;
}

/** La même chose, dite en une phrase : « 3 x 10 à 60 et 1 x 8 à 70 », « … puis 10 à 70 kg ». */
const AND_THEN = /(?<=\d(?: ?(?:kg|kilos?|reps?|repetitions?|s|sec|secondes?|min|minutes?))?) (?:et|puis|et puis|ensuite|puis ensuite)(?: encore)? (?=\d{1,2} ?(?:(?:x|fois|series? de) ?\d|(?:reps?|repetitions?)(?![a-z])|a \d))/g;
/** « … à 60 kg @8 », « 3 x 5 à 100 @ 8-9 », « 3 x 8 @7 » : jusqu'à 10 et sans unité, c'est l'effort ; « 3 x 8 @60 » : sa charge. */
const AT_RPE = /(?<=(?:\d|\d ?(?:kg|kilos?|reps?))[ ,]*)@ ?([5-9]|10)(?:[.,]5)?(?: ?- ?(?:[5-9]|10)(?:[.,]5)?)?(?![\d.,]*\d| ?(?:kg|kilos?)\b)/g;
const AT_LOAD = / ?@ ?(?=\d)/g;
/** « … à 60 kg, 8/10 » : l'effort de la série (jamais une douleur : « 4/10 au genou »). */
const TEN = /(?<=(?:(?:a|avec|@) ?\d{1,3}(?:[.,]\d{1,2})?|\d ?(?:kg|kilos?))),? (?:(?:effort|difficulte|ressenti|intensite)(?: a| de)? )?([4-9]|10) ?(?:\/|sur) ?10(?![\d.,]*\d)(?!,? (?:au|aux|a la|a l'|dans|de (?:douleur|gene)|en douleur|la douleur))/g;
/** « La première à 60, la deuxième à 65 » : l'ordre se lit déjà. */
const ORDINAL = /(?<![a-z])(?:(?:la|ma|une) )?(?:premiere|1(?:re|ere)|deuxieme|seconde|2(?:e|eme|nde)|troisieme|3(?:e|eme)|quatrieme|4(?:e|eme)|cinquieme|5(?:e|eme))(?: serie)?(?: ?:| (?:de|a|avec))? (?=\d{1,2}(?!\d| ?(?:kg|kilos?)\b))/g;

const UNIT = "(minutes?|min|mn|secondes?|sec|s|kilometres?|km|metres?|m)";
/** @param {string} a @param {string} b @param {number} [max] */
const range = (a, b, max = 2) => { const x = Number(a.replace(",", ".")), y = Number(b.replace(",", ".")); return x > 0 && y > x && y <= x * max; };
const D = String.raw`(\d{1,3}(?:[.,]\d)?)`;
/** Les fourchettes : le plus petit des deux. @type {[RegExp, (m: RegExpMatchArray) => string|null][]} */
const RANGES = [
  // « 3 séries de 8 à 10 à 60 kg », « 3 x 10-12 », « 3 x 10/12 à 10 kg ».
  [/(?<=(?:x|×|\*|fois|(?:series?|sets?|tours?) (?:de|d')) ?)(\d{1,2}) ?(?:-|\/| a | ou ) ?(\d{1,2})(?= (?:a|avec|@) ?\d)/g, m => (range(m[1], m[2]) ? m[1] : null)],
  [/(?<=(?:x|×|\*|fois|(?:series?|sets?|tours?) (?:de|d')) ?)(\d{1,2}) ?(?:-|\/) ?(\d{1,2})(?![\d/-]| ?(?:kg|kilos?)\b)/g, m => (range(m[1], m[2]) ? m[1] : null)],
  [/(?<![\d/-])(?:entre )?(\d{1,3}) ?(?:-|\/| a | ou | et ) ?(\d{1,3}) (?=(?:reps?|repetitions?)(?![a-z]))/g, m => (range(m[1], m[2]) ? `${m[1]} ` : null)],
  // « 20 à 30 minutes », « 5-6 km », « 30/40 min » ; jamais un temps de repos ni une vitesse.
  [new RegExp(String.raw`(?<![\d/.,-])(?:entre )?${D} ?(?:-|\/| a | ou | et ) ?${D} ?${UNIT}(?![a-z]|\/| ?\/? ?h\b| (?:de |d')?(?:repos|recup|pause))`, "g"), m => (range(m[1], m[2], 3) ? `${m[1]} ${m[3]}` : null)],
  // « 1 à 2 heures », « 1 h à 1 h 30 » : la durée d'un effort, pas une heure de la journée ni une nuit.
  [/(?<![\d/.,-])(?:entre )?(\d) ?(?:(h|heures?)(?: ?(\d{2}))? ?)?(?:-|\/| a | ou | et |a |ou |et ) ?(\d) ?(h|heures?)(?: ?(\d{2}))?(?![a-z\d])/g, m => {
    const from = Number(m[1]) * 60 + Number(m[3] || 0), to = Number(m[4]) * 60 + Number(m[6] || 0);
    if (to > 240 || to <= from || /(?:dormi|sommeil|nuit|couche|reveil|leve|jeun|sieste)[a-z]*/.test(m.input || "")) return null;
    return `${m[1]} h${m[3] ? ` ${m[3]}` : ""}`;
  }],
  // « 60-65 kg », « entre 60 et 65 kg » ; « 10 à 12 kg » reste « 10, à 12 kg ».
  [new RegExp(String.raw`(?<![\d/.,-])(?:entre ${D} et ${D}|${D} ?(?:-|\/) ?${D}) ?(${KG})`, "g"), m => (range(m[1] || m[3], m[2] || m[4], 1.5) ? `${m[1] || m[3]} ${m[5]}` : null)],
  // « 2-3 séries de 10 ».
  [/(?<![\d/.,-])(\d) ?(?:-|\/| a | ou ) ?(\d) (?=(?:series?|sets?|tours?)(?![a-z]))/g, m => (range(m[1], m[2], 3) ? `${m[1]} ` : null)],
];

/** Une note sur dix dite après ces mots est celle d'une douleur, ou d'une forme, jamais un effort. */
const HURT = /\b(?:mal|douleurs?|douloureu(?:x|ses?)|genee?|gene|tire|tirait|pique|brule|lance|coince|bloque|raide|courbatures?|sommeil|dormi|nuit|energie|moral|humeur|stress|fatigue)\b/;

const TIMES_OF = String.raw`\d{1,2} ?(?:x|×|\*|fois|(?:series?|sets?|tours?)(?: (?:de|d'|a))?) ?\d{1,3}(?!\d)`, REPS_OF = String.raw`(?: ?(?:reps?|repetitions?)(?![a-z]))?`;
/**
 * Une série finie, une autre commence, sans virgule : « 12 à 40 10 à 45 8 à 50 », « 3 fois 10 à 40 3 fois 8 à 50 » ; et la charge
 * d'abord : « 60 kilos 10 reps 65 kilos 8 reps ». La place est celle de l'espace entre les deux.
 */
const NEXT_SET = [
  new RegExp(String.raw`(?<=\d${REPS_OF} ?(?:a|avec|@) ?\d{1,3}(?:[.,]\d{1,2})?(?: ?${KG})?) (?=${TIMES_OF}|\d{1,2}${REPS_OF} ?(?:a|avec|@) ?\d|\d{1,2} (?:reps?|repetitions?)(?![a-z]))`, "g"),
  new RegExp(String.raw`(?<=\d ?${KG} (?:${TIMES_OF}${REPS_OF}|\d{1,2} ?(?:reps?|repetitions?))) (?=\d{1,3}(?:[.,]\d{1,2})? ?${KG} (?:${TIMES_OF}|\d{1,2} ?(?:reps?|repetitions?)(?![a-z])))`, "g"),
];
/** « 3 x 10, 2 x 16 kg », « 3 séries de 10 à 2 fois 16 kilos » : deux haltères de seize, une fois ses répétitions dites. */
const TWO_BELLS = new RegExp(String.raw`(?<=${TIMES_OF}${REPS_OF})(?: ?, ?| )(?:(?:a|avec) )?2 ?(?:x|×|\*|fois) ?(\d{1,3}(?:[.,]\d{1,2})?) ?${KG}`, "g");
const GYM = /\b(?:muscu|musculation|sport|salle|gym|fitness|seance|entrainement|training|renfo)\b/;
/** « De 18 h à 19 h 30 », « 18h-19h ». */
const FROM_TO = /\b(?:de |entre )?(\d{1,2}) ?(?:h|heures?)(?: ?([0-5]\d))? ?(?:a|et|jusqu'a|-) ?(\d{1,2}) ?(?:h|heures?)(?: ?([0-5]\d))?(?![a-z\d])/g;
/** « Squat 5/5 » : cinq séries de cinq ; « squat 8/8 à 60 » : deux séries de huit ; « fentes 8/8 » : huit de chaque côté. */
const TWIN = /(?<![\d.,/-]|\b(?:a|le|du|sur|note|rpe|effort) )(\d{1,2}) ?[/-] ?\1(?! ?[\d/%-]|[.,]\d)/g;
/** Un exercice fait d'un côté, puis de l'autre. */
const SIDED = /\b(?:fentes?|split|bulgares?|step[- ]?ups?|montees? sur|bird[- ]?dogs?|laterale?s?|cotes?|unilaterale?|une jambe|un bras|un pied|pistols?|haltere|lunges?|cossack|abductions?|adductions?)\b[^|,.;]*$/;
/** « Squat 3/10 à 60 », « 4/8 60 kg » : ses séries et ses répétitions, puisque sa charge suit. */
const SLASHED = new RegExp(String.raw`(?<![\d/.,x-] ?|\d )([2-6]) ?\/ ?(\d{1,2})(?= (?:(?:a|avec|@) ?\d|\d{1,3}(?:[.,]\d{1,2})? ?${KG}))`, "g");
/** « Squat 3 x 10 8/10 » : l'effort, une fois ses répétitions dites. */
const TEN_AFTER = new RegExp(String.raw`(?<=${TIMES_OF}${REPS_OF})(?: ?, ?| )([5-9]|10) ?(?:\/|sur) ?10(?![\d.,/]*\d)(?!,? (?:au|aux|a la|a l'|dans|de (?:douleur|gene)|en douleur|la douleur))`, "g");
/** « Squat, c'était 8/10 », « … à 60, c'était un 8 sur 10 » : l'effort. */
const WAS_TEN = /(?: ?, ?| )(?:(?:et|mais) )?c'(?:etait|est) (?:(?:un|une|a|du|environ|bien) )*([4-9]|10) ?(?:\/|sur) ?10(?![\d.,]*\d)(?!,? (?:au|aux|a la|a l'|dans|de (?:douleur|gene)|en douleur|la douleur))/g;
/** « Squat 8 sur 10 » : l'effort, dit juste après l'exercice. « Mollets 8 sur 10 » : peut-être une douleur, rien n'est décidé. */
const MOVE_TEN = /(?<=[a-z] ?:? ?)(?<![a-z] (?:a|de|rpe) )([5-9]|10) ?sur ?10(?![\d.,]*\d| ?(?:kg|kilos?|reps?|repetitions?)\b)/g;
const BODY = /(?:mollets?|abdos?|abdominaux|epaules?|pecs?|pectoraux|dos|dorsaux|lombaires?|biceps|triceps|ischios?|fessiers?|cuisses?|jambes?|hanches?|bras|nuque|cou|genoux?|chevilles?|poignets?|coudes?|trapezes?|adducteurs?|abducteurs?|quadriceps|quadris?|ventre|poitrine) *:? *$/;

/** @typedef {{ n: string, map: number[], ends: number[] }} Said le texte normalisé, et la place de chaque caractère dans celui de l'élève */

/** @param {Said} t @param {Moves} moves @returns {Said} */
export function ladders(t, moves) {
  if (!/\d[^|]*\d/.test(t.n)) return t;
  /** Rien sans un exercice dit juste avant. @param {string} s @param {number} i */
  const near = (s, i) => moves.before(s.slice(Math.max(0, i - 90), i));
  /** @param {Said} x @param {RegExp} re @param {(m: RegExpMatchArray) => string|null} make @param {boolean} [after] l'exercice peut être dit après (« 20 à 30 minutes de vélo ») */
  const each = (x, re, make, after = false) => {
    /** @type {{ start: number, end: number, by: string }[]} */
    const cuts = [];
    for (const m of x.n.matchAll(re)) {
      const by = make(m), start = /** @type {number} */ (m.index);
      if (by !== null && (near(x.n, start) || (after && moves.before(x.n.slice(start + m[0].length, start + m[0].length + 60))))) cuts.push({ start, end: start + m[0].length, by });
    }
    return splice(x, cuts);
  };
  // « Vélo de 18 h à 19 h 30 » : une heure et demie de vélo.
  /** @param {RegExpMatchArray} m */
  const span = m => {
    const min = (Number(m[3]) - Number(m[1])) * 60 + Number(m[4] || 0) - Number(m[2] || 0), at = /** @type {number} */ (m.index);
    if (Number(m[1]) < 5 || min < 5 || min > 360 || /\b(?:dormi|nuit|couche|sommeil)/.test(t.n.slice(Math.max(0, at - 40), at))) return null;
    return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, "0")}` : ""}`;
  };
  // « Muscu de 18 h à 19 h » : du sport, sans dire lequel.
  let x = splice(t, [...t.n.matchAll(FROM_TO)].flatMap(m => {
    const start = /** @type {number} */ (m.index), end = start + m[0].length, by = span(m);
    return by && (near(t.n, start) || moves.before(t.n.slice(end, end + 60)) || GYM.test(t.n.slice(Math.max(0, start - 40), start)) || GYM.test(t.n.slice(end, end + 25))) ? [{ start, end, by }] : [];
  }));
  if ((x.n.match(ORDINAL) || []).length > 1) x = each(x, ORDINAL, () => "");
  for (const re of NEXT_SET) x = each(x, re, () => ", ");
  x = each(x, TWO_BELLS, m => ` a ${m[1]} kg`);
  x = each(x, TWIN, m => {
    const n = Number(m[1]), at = /** @type {number} */ (m.index), after = x.n.slice(at + m[0].length);
    if (!near(x.n, at)) return null;
    if (SIDED.test(x.n.slice(Math.max(0, at - 60), at))) return m[1];
    return n >= 3 && n <= 6 ? `${n} x ${n}` : n === 10 && !/^ ?(?:(?:a|avec|@) ?)?\d/.test(after) ? null : `2 x ${n}`;
  });
  x = each(x, SLASHED, m => (Number(m[2]) > Number(m[1]) ? `${m[1]} x ${m[2]}` : null));
  x = each(x, TEN_AFTER, m => ` rpe ${m[1]}`);
  x = each(x, new RegExp(String.raw`(?<![\d.,x])(\d{1,3}(?:[.,]\d{1,2})?)( ?${KG})? ?(?:x|×|\*|fois) ?(\d{1,4}(?:[.,]\d{1,2})?)( ?${KG}| ?(?:${UNIT.slice(1, -1)}|reps?|repetitions?)\b)?(?![\d.,]*\d| ?(?:x|×|\*|fois)(?![a-z]))`, "g"),
    m => { const at = /** @type {number} */ (m.index); return byLoad(m[1], m[2], m[3], m[4], moves.kind(x.n.slice(Math.max(0, at - 90), at))); });
  // « Développé couché 60 8 fois », « squat 80 3 x 8 » : la charge, puis les répétitions.
  x = each(x, /(?<![\d.,/x-]|[x×*] |\d ?(?:a|avec|@) ?)(\d{2,3}(?:[.,]\d{1,2})?) (?:(\d{1,2}) ?(?:fois|reps?|repetitions?)(?![a-z]| ?\d)|(\d{1,2}) ?(?:x|×|\*|fois|series? (?:de |d')?) ?(\d{1,2})(?![\d.,/-]| ?(?:kg|kilos?|s|sec|secondes?|min|minutes?)\b))/g,
    m => { const kg = Number(m[1].replace(",", ".")), reps = Number(m[2] || m[4]); return kg >= 20 && kg > reps && kg <= 400 ? `${m[3] ? `${m[3]} x ` : ""}${reps}${m[3] ? "" : " reps"} a ${fr(kg)} kg` : null; });
  // « 12 reps a 60 kg 10 reps a 70 kg » : deux séries, un morceau chacune.
  x = splice(x, [...x.n.matchAll(/(?<=\d reps a \d{1,3}(?:,\d{1,2})? kg) (?=\d{1,2} reps a \d)/g)].map(m => ({ start: /** @type {number} */ (m.index), end: /** @type {number} */ (m.index) + 1, by: ", " })));
  /** @type {{ start: number, end: number, by: string }[]} */
  const cuts = [];
  for (const m of x.n.matchAll(/(?<![\d.,/-]|[a-wyz])\d{1,3}/g)) {
    const i = /** @type {number} */ (m.index), done = cuts[cuts.length - 1];
    if (done && i < done.end) continue;
    const cut = ladderAt(x.n, i, moves), named = cut ? near(x.n, cut.start) : false;
    const own = cut && named ? cut : near(x.n, i) ? null : ladderBefore(x.n, i, moves);
    // « 8 6 5 développé couché 10 8 6 » : l'exercice d'après, ou une autre série, commence là.
    if (own && (!done || own.start >= done.end)) cuts.push(/^ (?=\d)/.test(x.n.slice(own.end)) || moves.at(x.n.slice(own.end + 1, own.end + 70)) > 0 ? { ...own, by: `${own.by},` } : own);
  }
  x = splice(x, cuts);
  for (const [re, make] of RANGES) x = each(x, re, make, true);
  // « 10-12 pompes », « 10 à 12 tractions » : dix, ce qui est sûr.
  x = splice(x, [...x.n.matchAll(/(?<![\d/.,x-]|\bx |\ble )(\d{1,3}) ?(?:-|\/| a | ou ) ?(\d{1,3}) (?:de |d')?(?=[a-z])/g)]
    .filter(m => range(m[1], m[2]) && moves.at(x.n.slice(/** @type {number} */ (m.index) + m[0].length)) > 0)
    .map(m => ({ start: /** @type {number} */ (m.index), end: /** @type {number} */ (m.index) + m[0].length, by: `${m[1]} ` })));
  // « 8/10 au squat » : son effort, quand rien d'autre n'est noté juste avant (« mal au genou 6/10 au squat » est une douleur).
  x = splice(x, [...x.n.matchAll(/(?<=(?:^|[|,.;:!?\n(]) *(?:(?:et|puis|c'etait|c'est|j'etais|effort|difficulte|intensite|ressenti|environ|a|de) )*)([4-9]|10) ?(?:\/|sur) ?10 (?=((?:aux? |a la |a l'|sur (?:le |la |les |l')))[a-z])/g)]
    .filter(m => !HURT.test(x.n.slice(Math.max(0, /** @type {number} */ (m.index) - 80), m.index)) && moves.at(x.n.slice(/** @type {number} */ (m.index) + m[0].length + m[2].length)) > 0)
    .map(m => ({ start: /** @type {number} */ (m.index), end: /** @type {number} */ (m.index) + m[0].length, by: `rpe ${m[1]} ` })));
  /** Rien de douloureux n'est dit juste avant. @param {number} i */
  const fine = i => !HURT.test(x.n.slice(Math.max(0, i - 80), i));
  x = each(x, WAS_TEN, m => (fine(/** @type {number} */ (m.index)) ? `${/^ ?,/.test(m[0]) ? "," : ""} rpe ${m[1]}` : null));
  x = each(x, MOVE_TEN, m => {
    const at = /** @type {number} */ (m.index), own = x.n.slice(0, at).split(/[|,.;!?\n]/).pop() || "";
    return !/\d/.test(own) && !BODY.test(own) && fine(at) && moves.before(own) ? `rpe ${m[1]}` : null;
  });
  x = each(each(each(x, AT_RPE, m => ` rpe ${m[1]}`), AT_LOAD, () => " a "), TEN, m => ` rpe ${m[1]}`);
  return each(x, AND_THEN, () => ", ");
}
