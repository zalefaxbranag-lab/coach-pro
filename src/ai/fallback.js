// @ts-check
/**
 * Replis locaux, sans réseau ni IA : l'app reste utile hors ligne ou quand l'IA est coupée.
 * Chaque résultat porte un libellé honnête à afficher (« analyse locale », « résumé automatique », « modèle »,
 * « exemple », « réponse automatique »). Prudence d'abord : mieux vaut ne rien reconnaître que se tromper.
 * Aucune fonction ne lève d'erreur.
 */
import { detectDanger } from "./safety.js";
import { readPains, wordsOf, splitText, negated, ZONE_WORDS, SIDE, LATER, CIRC } from "./pains.js";
import { validateActions, zoneAu, durationText, ACTION_BOUNDS } from "./actions.js";
import { EXERCISES, exerciseByName, getExercise, isFeasible, feasibleAlternative, alternativesFor, onKnees } from "../domain/exercises.js";
import { noHarder } from "../domain/effort.js";
import { parseMeal } from "../domain/nutrition.js";
import { ZONE_IDS } from "../domain/zones.js";
import { saysPregnant } from "../engine/care.js";
import { deNom, formWords } from "../engine/words.js";
import { num, plural, joinFr, cap, clean, signed } from "../lib/format.js";

/** @typedef {import("./actions.js").DicteeCtx} DicteeCtx */
/** @typedef {import("./actions.js").Action} Action */
/** @typedef {import("./actions.js").Rejected} Rejected */
/** @typedef {import("./safety.js").DangerKind} DangerKind */

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);

/* ═══════════════════════ Dictée : analyse locale ═══════════════════════ */

/**
 * Texte normalisé (minuscules, sans accents) avec, pour chaque caractère, sa position dans le texte d'origine.
 * @param {string} text
 */
function normMap(text) {
  let n = "";
  /** @type {number[]} */
  const map = [];
  let i = 0;
  for (const ch of text) {
    let t = ch.toLowerCase();
    if (t === "œ") t = "oe";
    else if (t === "æ") t = "ae";
    else if (t === "×" || t === "*") t = "x";
    else if (t === "’" || t === "`" || t === "´") t = "'";
    t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (!t) t = " ";
    for (const c of t) {
      n += c;
      map.push(i);
    }
    i += ch.length;
  }
  map.push(i);
  return { n, map };
}

/** @type {Record<string, number>} */
const NUMBERS = {
  zero: 0, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
  treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50,
  soixante: 60, cent: 100, cents: 100,
};
/** Valeur d'un nombre écrit en lettres (« douze », « vingt-cinq », « quatre-vingt-dix »), sinon NaN. @param {string} w */
function wordValue(w) {
  if (w in NUMBERS) return NUMBERS[w];
  const s = w.replace(/^quatre-vingts?/, "80");
  const parts = s.split("-").filter(p => p && p !== "et");
  if (parts.length < 2) return NaN;
  let total = 0;
  for (const p of parts) {
    const v = p === "80" ? 80 : NUMBERS[p];
    if (v === undefined) return NaN;
    total += v;
  }
  return total;
}
const NUM_WORDS_RE = String.raw`(?:zero|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|cents?)(?:-(?:et-)?(?:un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?))*`;
/** Nombre (chiffres « 72.5 » ou lettres). @param {string} s */
const numOf = s => (/^\d/.test(s) ? Number(s) : wordValue(s));
const NUM = String.raw`(\d{1,4}(?:\.\d{1,2})?|${NUM_WORDS_RE})`;

const CONNECTORS = new Set(["et", "puis", "ensuite", "apres", "aussi", "enfin", "plus"]);
const STOP = new Set([
  "de", "d", "du", "des", "la", "le", "les", "l", "a", "au", "aux", "en", "et", "puis", "avec", "sans", "pour", "par", "sur",
  "un", "une", "j", "je", "jai", "j'ai", "ai", "j'avais", "avais", "fait", "faits", "fais", "mes", "ma", "mon", "ce", "cette", "ces", "matin",
  "soir", "midi", "aujourd'hui", "aujourd", "hui", "serie", "series", "set", "sets", "fois", "x", "rep", "reps", "repetition",
  "repetitions", "kg", "kilo", "kilos", "seconde", "secondes", "sec", "s", "minute", "minutes", "min", "mn", "km", "m",
  "metre", "metres", "h", "heure", "heures", "tour", "tours", "plus", "encore", "tres", "bien", "super", "ensuite", "apres",
  "aussi", "enfin", "ok", "facile", "dur", "dure", "difficile", "correct", "rir", "reserve", "charge", "seance", "entrainement",
  "c'est", "c", "est", "y", "il", "on", "nous", "tout", "toute", "max", "maximum", "echec", "nuit", "dormi", "sommeil",
  "suis", "alle", "allee", "ete", "pendant", "environ", "petit", "petite", "bon", "bonne",
  // Mots de remplissage de la dictée : rien à noter, rien à montrer dans « Pas compris ».
  "voila", "bref", "donc", "alors", "euh", "heu", "ben", "bah", "merci", "bonjour", "salut", "coucou", "rien",
]);

/** Mots trop vagues pour reconnaître une habitude. */
const HABIT_STOP = new Set([
  "de", "des", "du", "la", "le", "les", "par", "pour", "une", "un", "avec", "sans", "pas", "plus", "moins", "mes", "mon", "ma",
  "ses", "son", "sa", "max", "min", "minimum", "maximum", "fois", "jour", "jours", "soir", "matin", "midi", "nuit", "semaine",
  "heure", "heures", "avant", "apres", "entre", "tous", "tout", "toutes", "chaque", "bien", "faire", "fait",
]);

/**
 * Prescription lue dans un groupe de mots (« 4 x 8 a 60 », « 3 series de 12 », « 3 fois 45 secondes », « 5 km »).
 * @param {string[]} words
 */
function parsePrescription(words) {
  const units = /^(?:series?|sets?|tours?|minutes?|min|mn|km|kilometres?|heures?|h)$/;
  const toks = words.map((w, i) => ((w === "un" || w === "une") && units.test(words[i + 1] || "") ? "1" : Number.isFinite(wordValue(w)) ? String(wordValue(w)) : w));
  let g = ` ${toks.join(" ")} `;
  /** @type {{sets?:number, reps?:number, kg?:number, sec?:number, m?:number, rir?:number, rpe?:number, feel?:string}} */
  const p = {};
  const take = (/** @type {RegExp} */ re, /** @type {(m:RegExpMatchArray)=>void} */ fn) => {
    const m = g.match(re);
    if (m) {
      fn(m);
      g = g.replace(m[0], " ");
    }
  };
  const TIME = String.raw`secondes?|sec|s|minutes?|min|mn|heures?|h`;
  const DIST = String.raw`km|kilometres?|metres?|m`;
  const value = (/** @type {number} */ v, /** @type {string|undefined} */ unit) => {
    const u = unit || "";
    if (/^(?:secondes?|sec|s)$/.test(u)) p.sec = v;
    else if (/^(?:minutes?|min|mn)$/.test(u)) p.sec = v * 60;
    else if (/^(?:heures?|h)$/.test(u)) p.sec = v * 3600;
    else if (/^(?:km|kilometres?)$/.test(u)) p.m = v * 1000;
    else if (/^(?:metres?|m)$/.test(u)) p.m = v;
    else p.reps = v;
  };
  // « RPE 8 » (effort sur 10 d'une série) : lu avant tout, sinon le 8 deviendrait des répétitions.
  take(/ (?:a |au |avec un )?rpe (?:de )?(\d+(?:\.\d+)?) /, m => (p.rpe = Number(m[1])));
  take(new RegExp(String.raw` (?:a|avec|@|charge de) (\d+(?:\.\d+)?)(?: (?:kg|kilos?|kilogrammes?))?(?= )(?! (?:${TIME}|${DIST}|reps?|repetitions?|fois|series?|x) )`), m => (p.kg = Number(m[1])));
  if (p.kg === undefined) take(/ (\d+(?:\.\d+)?) (?:kg|kilos?|kilogrammes?) /, m => (p.kg = Number(m[1])));
  take(/ rir (\d+) | (\d+) (?:(?:reps?|repetitions?) )?en reserve /, m => (p.rir = Number(m[1] ?? m[2])));
  take(/ (?:tres |trop )?facile /, () => (p.feel = "facile"));
  take(/ (?:tres )?(?:dur|dure|difficile|galere) /, () => (p.feel = "dur"));
  take(/ (?:correct|correcte|ca va) /, () => (p.feel = "correct"));
  take(new RegExp(String.raw` (\d+) (?:minutes?|min|mn) (\d{1,2})(?: (?:secondes?|sec|s))? `), m => (p.sec = Number(m[1]) * 60 + Number(m[2])));
  // « 1 h 10 » (pas « à 18 h 30 », une heure de la journée).
  if (p.sec === undefined) take(/(?<! a) (\d{1,2}) (?:h|heures?) (\d{1,2})(?: (?:minutes?|min|mn))? /, m => (p.sec = Number(m[1]) * 3600 + Number(m[2]) * 60));
  take(new RegExp(String.raw` (\d+) (?:x|fois|series? de|series? d|sets? de|tours? de|series?|sets?|tours?) (\d+(?:\.\d+)?)(?: (${TIME}|${DIST}|reps?|repetitions?))? `), m => {
    p.sets = Number(m[1]);
    value(Number(m[2]), m[3]);
  });
  if (p.sets === undefined) take(/ (\d+) (?:series?|sets?|tours?) /, m => (p.sets = Number(m[1])));
  if (p.reps === undefined && p.sec === undefined && p.m === undefined) {
    take(new RegExp(String.raw` (\d+(?:\.\d+)?)(?: (${TIME}|${DIST}|reps?|repetitions?|fois))? `), m => value(Number(m[1]), m[2] === "fois" ? undefined : m[2]));
  }
  // Un effort continu (course, vélo, rameur) se dit avec sa distance et sa durée : « 5 km en 30 minutes ».
  // Pas une heure de la journée (« à 18 h »), ni une valeur hors des bornes d'une série.
  if (p.sets === undefined && p.reps === undefined && (p.m === undefined) !== (p.sec === undefined)) {
    /** @type {number|undefined} */
    let v;
    let m = null;
    if (p.m !== undefined) {
      if ((m = g.match(/(?<! a) (\d{1,2}) (?:h|heures?) (\d{1,2})(?: (?:minutes?|min|mn))? /))) v = Number(m[1]) * 3600 + Number(m[2]) * 60;
      else if ((m = g.match(/(?<! a) (\d+) (?:minutes?|min|mn) (\d{1,2})(?: (?:secondes?|sec|s))? /))) v = Number(m[1]) * 60 + Number(m[2]);
      else if ((m = g.match(/(?<! a) (\d+(?:\.\d+)?) (secondes?|sec|s|minutes?|min|mn|heures?|h) /))) {
        v = Number(m[1]) * (/^(?:secondes?|sec|s)$/.test(m[2]) ? 1 : /^(?:minutes?|min|mn)$/.test(m[2]) ? 60 : 3600);
      }
      const [lo, hi] = ACTION_BOUNDS.sec;
      if (v !== undefined && v >= lo && v <= hi) p.sec = v;
    } else if ((m = g.match(/(?<! a) (\d+(?:\.\d+)?) (km|kilometres?|metres?|m) /))) {
      v = Number(m[1]) * (/^(?:km|kilometres?)$/.test(m[2]) ? 1000 : 1);
      const [lo, hi] = ACTION_BOUNDS.m;
      if (v >= lo && v <= hi) p.m = v;
    }
  }
  return p;
}

/** @param {{sets?:number, reps?:number, kg?:number, sec?:number, m?:number}} p */
const hasNumbers = p => p.reps !== undefined || p.kg !== undefined || p.sec !== undefined || p.m !== undefined || p.sets !== undefined;

/**
 * Mots d'un morceau qui ne fait que compléter une série (« 3 séries de 8 », « à 80 kilos », « RPE 8 », « facile ») :
 * liaisons, unités de série, de charge, de durée et de distance, ressenti. Pas les heures (« à 18 h »), ni « séance »,
 * « repos », « pas », « eau » : ces morceaux-là parlent d'autre chose.
 */
const CONT_WORDS = new Set([
  "de", "d", "des", "du", "a", "au", "aux", "avec", "et", "puis", "ensuite", "apres", "encore", "aussi", "en", "par", "pour",
  "j", "j'ai", "jai", "ai", "fait", "faits", "fais", "refait", "c'etait", "c'est", "c", "est", "etait", "ca", "mais",
  "la", "le", "les", "l", "un", "une", "chaque", "chacune", "chacun", "fois", "x",
  "serie", "series", "set", "sets", "rep", "reps", "repetition", "repetitions", "tour", "tours",
  "kg", "kilo", "kilos", "kilogramme", "kilogrammes", "charge",
  "seconde", "secondes", "sec", "s", "minute", "minutes", "min", "mn", "km", "kilometre", "kilometres", "metre", "metres", "m",
  "rpe", "rir", "reserve", "max", "maximum", "echec", "cote", "jambe", "bras", "h", "heure", "heures",
  "facile", "dur", "dure", "difficile", "correct", "correcte", "tres", "trop", "assez", "plutot", "super", "bien", "galere", "ok",
]);

/**
 * Mots que la recherche tolérante rapprocherait de « course », mais qui parlent d'autre chose dans une dictée :
 * « au cours de », « en cours », « un cours de yoga », « les courses », « au courant », « le parcours ».
 */
const NOT_EXERCISE = new Set(["cours", "courses", "courant", "courante", "courants", "courantes", "parcours"]);

/**
 * La course dite avec le verbe (« j'ai couru », « je cours », « en courant ») : le mot vaut « course ».
 * @param {string} t mot normalisé @param {string} prev mot d'avant
 */
const runVerb = (t, prev) => /^(?:couru|courue|courus|courues)$/.test(t) || (t === "courant" && prev === "en") || (t === "cours" && prev === "je");
/** Unités devant lesquelles « un » ou « une » est un nombre (« une heure », « un km »). */
const ONE_UNIT = /^(?:heures?|h|minutes?|min|km|kilometres?|series?|tours?)$/;
/** Efforts continus, qui se notent en durée ou en distance (« course 30 minutes », « vélo 20 km »). */
const STEADY = new Set(["course", "marche", "marche-rapide", "marche-inclinee", "velo", "velo-air", "rameur", "elliptique", "ski-erg", "natation", "stepper"]);
/** « Sortie » d'un effort continu (« sortie vélo de 2h30 », « sortie à vélo », « longue sortie course ») : le mot fait partie de l'activité. */
const OUTING = new Set(["sortie", "sorties"]);
/** Ce qui peut précéder « sortie » (« grosse sortie », « longue sortie »). */
const OUTING_ADJ = new Set(["grosse", "longue", "belle", "courte", "grande", "jolie", "petite", "bonne"]);

/** Suite d'une gêne sans zone à ménager (« mal aux jambes ») : son côté, sa note, ses circonstances restent dans le message. */
const PAIN_TAIL = [new RegExp(`^${SIDE}`), LATER, CIRC];

/**
 * RPE (effort d'une série sur 10, échelle des répétitions en réserve) → répétitions en réserve : RPE 8 = 2 en réserve.
 * Au-dessous de 6, l'échelle ne dit plus combien il en restait : undefined.
 * @param {number} rpe
 */
const rirOfRpe = rpe => (rpe >= 6 && rpe <= 10 ? Math.floor(10 - rpe) : undefined);

/**
 * Douleurs dites sans note (« j'ai un peu mal au poignet ») : zone connue, aucune note sur 10 juste après, pas niée.
 * L'aperçu de la dictée les propose à noter (« À quel point ? »), comme « J'ai mal » (EQ-11) ; sans note, l'IA et
 * l'analyse locale n'en font qu'un message au coach. Toutes les zones d'une phrase, pas seulement la première
 * (`readPains`, VE-14).
 * @param {string} text @param {string[]} [zones] zones possibles (contexte de la dictée)
 * @returns {{ zone: string, said: string }[]} une entrée par zone, dans l'ordre du texte
 */
export function painsToRate(text, zones) {
  const t = typeof text === "string" ? text.slice(0, 2000) : "";
  const { n, map } = normMap(t);
  const allowed = Array.isArray(zones) && zones.length ? zones : ZONE_IDS;
  /** @type {{ zone: string, said: string }[]} */
  const out = [];
  for (const g of readPains(splitText(n))) {
    for (const p of g.items) {
      if (p.score !== undefined || p.gone || !allowed.includes(p.zone) || out.some(x => x.zone === p.zone)) continue;
      const [a, b] = wordsOf(g, p);
      out.push({ zone: p.zone, said: clean(t.slice(map[a], map[b]).replace(/^(?:et|puis|aussi)\s+/i, ""), 120) });
    }
  }
  return out;
}

/**
 * Analyse locale d'une dictée (sans IA). Reconnaît : séries (« squat 4x8 à 60 », « 3 séries de 12 pompes »,
 * « gainage 3 fois 45 secondes », « course 5 km »), séance terminée (« séance finie, effort 7 »), pesée (« pesée 72,5 »),
 * sommeil et énergie (« mal dormi, crevé », « dormi 7h30 »), douleur notée (« mal au genou 6/10 » ; sans note :
 * message au coach), repas (via parseMeal), habitudes du contexte, message au coach (« dis à mon coach que… »).
 * La dictée du téléphone coupe les phrases (« Squat, 80 kilos. 3 séries de 8, RPE 8. ») : un morceau fait de chiffres
 * et de mots de série complète la série d'avant (RPE 8 → 2 répétitions en réserve).
 * Actions déjà validées ; `rejected` : ce que le validateur a refusé (une série sans répétitions ni durée, par exemple),
 * puis chaque morceau resté sans place, tel que dit (`{ raw: { text }, why: "texte non reconnu" }`), à montrer comme
 * « pas compris » : une réponse « une partie n'a pas été comprise » a toujours de quoi le montrer. Une douleur notée
 * garde les mots de l'élève (`pain.note` : côté, circonstances).
 * Signal grave : `{ danger:true, kind }` et aucune action.
 * @param {unknown} text
 * @param {DicteeCtx} [ctx]
 * @returns {{ actions:Action[], rejected?:Rejected[], reply:string, label:'analyse locale', danger?:true, kind?:DangerKind }}
 */
export function localDictee(text, ctx = {}) {
  const label = /** @type {'analyse locale'} */ ("analyse locale");
  try {
    const src = typeof text === "string" ? text.slice(0, 2000) : "";
    const danger = detectDanger(src);
    if (danger) return { actions: [], reply: "", label, danger: true, kind: danger.kind };
    const c = isObj(ctx) ? /** @type {DicteeCtx} */ (ctx) : {};
    const { n, map } = normMap(src);
    // « R.P.E. 8 », « r p e 8 » → « rpe », à longueur égale (les positions restent celles du texte d'origine).
    let s = n.replace(/\br\.? ?p\.? ?e\.?(?= |\d|$)/g, m => "rpe".padEnd(m.length, " "))
      .replace(/(\d),(?=\d)/g, "$1.").replace(/[\n;!?]|\.(?!\d)|,/g, "|");
    const orig = (/** @type {number} */ a, /** @type {number} */ b) => src.slice(map[a], map[Math.min(b, map.length - 1)]);
    const blank = (/** @type {number} */ a, /** @type {number} */ b) => {
      s = s.slice(0, a) + "|".repeat(Math.max(0, b - a)) + s.slice(b);
    };
    /** @type {Record<string, any>[]} */
    const raw = [];
    /** @type {Record<string, any>} */
    const forme = {};
    /** Ce qui reste sans place, tel que dit : chaque morceau va dans « Pas compris ». @type {string[]} */
    const lost = [];
    const lose = (/** @type {number} */ a, /** @type {number} */ b) => {
      const t = clean(orig(a, b), 200).replace(/^[\s,.;:!?…'’"«»()-]+|[\s,.;:!?…'’"«»()-]+$/g, "")
        .replace(/^(?:(?:et|puis|ensuite|apr[eè]s|aussi|enfin|mais)\s+)+/i, "");
      if (t && !lost.includes(t)) lost.push(t);
    };

    // 1. Message au coach : « dis à mon coach que… », « message pour le coach : … » (jusqu'à la fin de la phrase).
    const coachName = normMap(clean(c.coachFirstName, 40)).n.replace(/[^a-z' -]/g, "").trim();
    const coachWords = `coach|coache|entraineur|entraineuse${coachName ? `|${coachName.replace(/[-]/g, "\\-")}` : ""}`;
    const noteRe = new RegExp(String.raw`\b(?:(?:dis|dites|previens|signale|explique|rappelle|demande)(?: lui)? (?:a|au) (?:mon |ma )?(?:${coachWords})|(?:message|note|mot) (?:pour|au|a) (?:mon |ma |le |la )?(?:${coachWords}))\b ?:? ?(?:que |qu'|qu |de |d')?([^|]*)`, "g");
    for (const m of [...s.matchAll(noteRe)]) {
      const start = /** @type {number} */ (m.index);
      const bodyStart = start + m[0].length - m[1].length;
      const body = clean(orig(bodyStart, start + m[0].length), 1000);
      if (body) raw.push({ type: "note_coach", text: cap(body) });
      blank(start, start + m[0].length);
    }

    // 2. Douleurs : chaque zone dite, avec sa note sur 10 → forme.pain, avec les mots de l'élève (côté, circonstances) ; sans
    // note → message au coach. « Mal au genou droit en descendant les escaliers 6/10 » : une seule douleur, pas une série.
    const allowed = Array.isArray(c.zones) && c.zones.length ? c.zones : ZONE_IDS;
    for (const g of readPains(s)) {
      const mute = g.items.filter(p => p.score === undefined || !allowed.includes(p.zone));
      for (const p of g.items) {
        if (mute.includes(p)) continue;
        const [a, b] = wordsOf(g, p);
        raw.push({ type: "forme", pain: { zone: p.zone, score: p.score, note: clean(orig(a, b), 200) } });
      }
      // Sans note : un message au coach, une fois pour la phrase (et l'aperçu propose de noter chaque zone, `painsToRate`).
      if (mute.length === g.items.length) raw.push({ type: "note_coach", text: `${cap(clean(orig(g.start, g.end), 200))}.` });
      else for (const p of mute) raw.push({ type: "note_coach", text: `Mal ${zoneAu(p.zone)}.` });
      blank(g.start, g.end);
    }

    // Autre douleur ou gêne (« mal à la tête », « mal aux jambes ») : message au coach, jamais une action de forme.
    const otherPain = /\b(?:(?:un peu |tres |trop |grave |super )?mal|douleurs?|gene)(?: \d{1,2} ?(?:\/|sur) ?10)? (?:(?:au|aux|a la|a l'|a l|a|dans le|dans la|dans les|de|du|des)\s?)?(?:tete|ventre|gorge|dents?|jambes?|bras|cuisses?|fesses?|pecs|pectoraux|muscles?|articulations?|partout|cotes?|mains?|doigts?|orteils?|tendons?|quadriceps|quadris?|biceps|triceps|adducteurs?)\b(?:[^|\d]{0,20}?\b\d{1,2} ?(?:\/|sur) ?10\b)?/g;
    for (const m of [...s.matchAll(otherPain)]) {
      const start = /** @type {number} */ (m.index);
      if (negated(s, start)) continue;
      let end = start + m[0].length;
      for (const re of PAIN_TAIL) { const x = re === LATER && /(?:\/|sur) ?10$/.test(m[0]) ? null : s.slice(end).match(re); if (x) end += x[0].length; }
      raw.push({ type: "note_coach", text: `${cap(clean(orig(start, end), 200))}.` });
      blank(start, end);
    }

    // 3. Pesée.
    for (const m of [...s.matchAll(/\b(?:pesee|pese|pesais|poids(?! du corps)|balance)\b[^|\d]{0,15}?(\d{2,3}(?:\.\d{1,2})?)(?: ?(?:kg|kilos?|kilogrammes?))?/g)]) {
      raw.push({ type: "poids", kg: Number(m[1]) });
      blank(/** @type {number} */ (m.index), /** @type {number} */ (m.index) + m[0].length);
    }
    // « 63,9 sur la balance », « 64,1 à jeun » ; ou un poids tout seul, à la virgule près (« 64,2 kg »).
    const onScale = s.match(/\b(\d{2,3}(?:\.\d{1,2})?)(?: ?(?:kg|kilos?|kilogrammes?))? (?:(?:ce matin|au reveil|ce soir) )?(?:sur (?:la|ma) balance|a la (?:balance|pesee)|a jeun)\b/) || s.match(/^[\s|]*(\d{2,3}\.\d{1,2}) ?(?:kg|kilos?|kilogrammes?)[\s|]*$/);
    if (onScale && !raw.some(a => a.type === "poids")) {
      raw.push({ type: "poids", kg: Number(onScale[1]) });
      blank(/** @type {number} */ (onScale.index), /** @type {number} */ (onScale.index) + onScale[0].length);
    }

    // 4. Sommeil et énergie (une seule action « forme »).
    // Heures de sommeil : seul le nombre est effacé (« mal dormi 5 h » garde « mal dormi » pour la règle suivante).
    for (const m of [...s.matchAll(new RegExp(String.raw`\b((?:dormi|sommeil|nuit de|nuit)\b[^|\d]{0,12}?)${NUM} ?(?:h|heures?) ?(\d{1,2})?\b|\b${NUM} ?(?:h|heures?) ?(\d{1,2})? (?:de sommeil|de nuit|dormies?)\b`, "g"))]) {
      const h = numOf(m[2] ?? m[4]), mi = Number(m[3] ?? m[5] ?? 0);
      if (!Number.isFinite(h) || mi >= 60) continue;
      forme.sleepH = Math.round((h + mi / 60) * 10) / 10;
      const at = /** @type {number} */ (m.index) + (m[1] ? m[1].length : 0);
      blank(at, /** @type {number} */ (m.index) + m[0].length);
    }
    const formeRules = /** @type {[RegExp, (m:RegExpMatchArray)=>void, boolean][]} */ ([
      [/\b(?:mal dormi|pas (?:tres |super |vraiment )?(?:bien |beaucoup |assez |trop )?dormi|peu dormi|presque pas dormi|nuit (?:blanche|courte|difficile|agitee|pourrie|nulle|horrible|compliquee|hachee)|mauvaise nuit|insomnies?|dormi (?:tres |super |vraiment )?mal)\b/g, () => (forme.sleep = 1), true],
      [/\b(?:nuit moyenne|moyennement dormi|dormi moyen(?:nement)?|nuit (?:correcte|bof))\b/g, () => (forme.sleep = forme.sleep ?? 2), false],
      [/\b(?:(?:tres |super |vraiment |plutot )?bien dormi|(?:tres )?bonne nuit|super nuit|nuit (?:complete|reparatrice|parfaite)|dormi comme un (?:bebe|loir))\b/g, () => (forme.sleep = forme.sleep ?? 3), false],
      [/\b(?:energie moyenne|moyennement en forme|un peu fatiguee?|legerement fatiguee?|forme moyenne)\b/g, () => (forme.energy = 2), false],
      [/\b(?:pas (?:trop |tres |vraiment |super )?en forme|pas la forme|pas la peche|crevee?s?|epuisee?s?|fatiguee?s?|naze|nase|vannee?|lessivee?|claquee?|ko|hs|a plat|a bout|morte? de fatigue|pas d'energie|sans energie|zero energie|aucune energie|energie (?:basse|a zero|a plat))\b/g, () => (forme.energy = forme.energy ?? 1), true],
      [/\b(?:en pleine forme|pleine forme|en forme|super forme|grande forme|bonne forme|plein d'energie|pleine d'energie|au top|la peche|la patate|la frite|bien reposee?)\b/g, () => (forme.energy = forme.energy ?? 3), false],
    ]);
    for (const [re, apply, checkNeg] of formeRules) {
      for (const m of [...s.matchAll(re)]) {
        const start = /** @type {number} */ (m.index);
        if (checkNeg && !m[0].startsWith("pas") && negated(s, start)) continue;
        if (/^pas mal dormi/.test(s.slice(Math.max(0, start - 4), start + 9)) && m[0] === "mal dormi") continue;
        apply(m);
        blank(start, start + m[0].length);
      }
    }
    if (Object.keys(forme).length) raw.push({ type: "forme", ...forme });

    // 5. Séance terminée (+ effort sur 10), ou « j'ai fait ma séance » ; jamais « je n'ai pas fait ma séance ».
    const doneRe = /\b(?:(?:j'ai |jai )?(?:fini|termine|boucle|valide)(?: ma| la| mon| cette)? (?:seance|entrainement|training|sortie)(?: du jour)?|(?:j'ai |jai )?fait (?:ma |la |mon |l'|cette )(?:seance|entrainement|training)(?: [a-f])?(?: du jour| complete| entiere| en entier| de muscu| de sport)?|(?:seance|entrainement|training)(?: du jour)? (?:finie?|terminee?|bouclee?|faite|validee?|dans la boite))\b/g;
    const notDone = /\b(?:pas|jamais|rate|ratee|loupe|loupee|saute|sautee|zappe|zappee)\b[^|]{0,30}$/;
    // « Ma séance, je l'ai faite » : dit en deux temps ; « je l'ai pas faite » n'en est pas.
    const doneLater = /\b(?:seance|entrainement|training)\b[^\d.;]{0,45}?\b(?:je l'ai|elle est|c'est) (?:bien |enfin |quand meme |deja |toute? )?(?:faite?|finie?|terminee?|bouclee?)\b/g;
    const done = [...s.matchAll(doneRe)].filter(m => !notDone.test(s.slice(Math.max(0, /** @type {number} */ (m.index) - 45), m.index)));
    if (!done.length) done.push(...s.matchAll(doneLater));
    if (done.length) {
      for (const m of done) blank(/** @type {number} */ (m.index), /** @type {number} */ (m.index) + m[0].length);
      /** @type {Record<string, any>} */
      const sf = { type: "seance_faite" };
      const rpe = s.match(new RegExp(String.raw`\b(?:effort|rpe|difficulte|intensite|ressenti)\b[^|\d]{0,6}?${NUM}(?: ?(?:\/|sur) ?10)?`));
      if (rpe) {
        sf.rpe = numOf(rpe[1]);
        blank(/** @type {number} */ (rpe.index), /** @type {number} */ (rpe.index) + rpe[0].length);
      }
      raw.push(sf);
    }

    // 6. Séries : un nom d'exercice (séance du jour ou bibliothèque) et des chiffres autour. La dictée du téléphone
    // coupe la phrase (« Squat, 80 kilos, 3 séries de 8. ») : un morceau fait seulement de chiffres et de mots de série
    // complète la série d'avant, ou l'exercice dit seul juste avant, sans jamais remplacer ce qui y est déjà.
    let unread = 0;
    const items = c.session && Array.isArray(c.session.items) ? c.session.items.filter(i => isObj(i) && typeof i.id === "string" && typeof i.name === "string") : [];
    const singular = (/** @type {string} */ w) => w.split(" ").map(t => t.replace(/(?:s|x)$/, "")).join(" ");
    const itemKeys = items.map(i => singular(normMap(i.name).n.replace(/[^a-z0-9' -]/g, " ").replace(/\s+/g, " ").trim()));
    const itemFor = (/** @type {string} */ words, /** @type {string|undefined} */ exId) => {
      const k = itemKeys.indexOf(singular(words));
      return k >= 0 ? items[k] : exId ? items.find(i => i.exerciseId === exId) : undefined;
    };
    /** @type {Map<string, ReturnType<typeof exerciseByName>>} */
    const known = new Map();
    const exerciseOf = (/** @type {string} */ words) => {
      if (!known.has(words)) known.set(words, exerciseByName(words));
      return known.get(words);
    };
    /** @typedef {{t:string, a:number, b:number}} Tok */
    const isName = (/** @type {Tok} */ w) => /^[a-z]/.test(w.t) && !Number.isFinite(wordValue(w.t)) && w.t.length >= 2;
    const isNumber = (/** @type {Tok} */ w) => /\d/.test(w.t) || Number.isFinite(wordValue(w.t));
    /** Morceau qui ne fait que compléter une série : des chiffres, et seulement des mots de série. @param {Tok[]} ws */
    const completes = ws => ws.some(isNumber) && ws.every(w => isNumber(w) || CONT_WORDS.has(w.t))
      // « à 18 h » : une heure de la journée, pas une durée.
      && !ws.some((w, k) => k >= 2 && /^(?:h|heures?)$/.test(w.t) && isNumber(ws[k - 1]) && ws[k - 2].t === "a");
    /** Prescription d'un groupe de mots ; « RPE 8 » devient 2 répétitions en réserve. @param {Tok[]} ws */
    const prescriptionOf = ws => {
      const p = parsePrescription(ws.map(w => w.t));
      if (p.rpe !== undefined) {
        const rir = rirOfRpe(p.rpe);
        if (rir === undefined) {
          // « RPE 4 » : hors de l'échelle des répétitions en réserve, montré tel quel dans « Pas compris ».
          unread++;
          const k = ws.findIndex(w => w.t === "rpe");
          const v = k >= 0 ? ws.slice(k + 1).find(isNumber) : undefined;
          if (k >= 0) lose(ws[k].a, (v || ws[k]).b);
        } else if (p.rir === undefined) p.rir = rir;
        delete p.rpe;
      }
      return p;
    };
    /**
     * Début d'un effort continu, « sortie » comprise (« longue sortie à vélo », « sortie de 2 h à vélo ») : on remonte
     * les petits mots jusqu'à « sortie », sans passer `lo`.
     * @param {Tok[]} ws @param {number} i premier mot retenu @param {number} lo @returns {number}
     */
    const outingStart = (ws, i, lo) => {
      let at = i, seen = false;
      for (let x = i - 1; x >= lo; x--) {
        const t = ws[x].t;
        if (OUTING.has(t)) {
          at = x;
          seen = true;
        } else if (seen && OUTING_ADJ.has(t)) at = x;
        else if (!STOP.has(t)) break;
      }
      return at;
    };
    /**
     * Complète une série avec ce qu'un morceau ajoute, si rien ne se contredit (même champ déjà rempli, ou deux unités :
     * répétitions et durée). Seule exception : la distance et la durée d'un effort continu, sans séries ni répétitions
     * (« Course, 10 km. 55 minutes. »), dans les bornes d'une série. Sinon, rien ne change.
     * @param {Record<string, any>} serie @param {Record<string, any>} p @returns {boolean}
     */
    const complete = (serie, p) => {
      const keys = Object.keys(p);
      if (!keys.length || keys.some(k => serie[k] !== undefined)) return false;
      const units = ["reps", "sec", "m"].filter(k => serie[k] !== undefined || p[k] !== undefined);
      if (units.length > 1) {
        const both = units.length === 2 && !units.includes("reps") && serie.sets === undefined && p.sets === undefined;
        const inBounds = (/** @type {'sec'|'m'} */ k) => p[k] === undefined || (p[k] >= ACTION_BOUNDS[k][0] && p[k] <= ACTION_BOUNDS[k][1]);
        if (!both || !inBounds("sec") || !inBounds("m")) return false;
      }
      Object.assign(serie, p);
      return true;
    };
    /**
     * Exercice dit seul dans son morceau (« Squat », « j'ai fait du squat », « et des pompes ») : les chiffres du morceau
     * suivant seront à lui.
     * @param {Tok[]} ws @param {{text:string, start:number}} frag
     */
    const nameOnly = (ws, frag) => {
      let a = 0, b = ws.length;
      while (a < b && (STOP.has(ws[a].t) || CONNECTORS.has(ws[a].t))) a++;
      while (b > a && (STOP.has(ws[b - 1].t) || CONNECTORS.has(ws[b - 1].t))) b--;
      // « Sortie vélo », « longue sortie à vélo » : l'effort continu dit seul, sa durée suit (« Sortie vélo, 2 h 30. »).
      let o = a;
      while (o < b && (OUTING.has(ws[o].t) || OUTING_ADJ.has(ws[o].t) || STOP.has(ws[o].t))) o++;
      if (o > a && o < b && ws.slice(a, o).some(w => OUTING.has(w.t))) {
        const rest = exerciseOf(ws.slice(o, b).map(w => w.t).join(" "));
        if (rest && STEADY.has(rest.id)) a = o;
      }
      const core = ws.slice(a, b);
      if (!core.length || core.length > 6 || !core.every(w => isName(w) || STOP.has(w.t)) || core.some(w => NOT_EXERCISE.has(w.t))) return null;
      const words = core.map(w => w.t).join(" ");
      const ex = exerciseOf(words);
      const item = itemFor(words, ex?.id);
      const at = { a: frag.start, b: frag.start + frag.text.length };
      if (item) return { name: item.name, exId: item.exerciseId || ex?.id, itemId: item.id, ...at };
      return ex ? { name: ex.name, exId: ex.id, itemId: undefined, ...at } : null;
    };
    /** @type {Record<string, any>|null} */
    let prevSerie = null;
    /** @type {ReturnType<typeof nameOnly>} */
    let pending = null;
    for (const frag of fragments(s)) {
      // « squat 4x8 à 60, facile » : le ressenti seul dans le morceau suivant va à la série précédente.
      const feelOnly = frag.text.trim().match(/^(?:(?:et|c'etait|c'est|c etait|c est|mais) )?(?:(?:tres|trop|assez|plutot|super) )?(facile|dur|dure|difficile|correct|correcte)$/);
      if (feelOnly && prevSerie && !prevSerie.feel) {
        prevSerie.feel = feelOnly[1] === "facile" ? "facile" : /^correcte?$/.test(feelOnly[1]) ? "correct" : "dur";
        blank(frag.start, frag.start + frag.text.length);
        continue;
      }
      /** @type {Tok[]} */
      const toks = [...frag.text.matchAll(/[a-z][a-z'-]*|\d+(?:\.\d+)?/g)].map(m => ({ t: m[0], a: frag.start + /** @type {number} */ (m.index), b: frag.start + /** @type {number} */ (m.index) + m[0].length }));
      // La course dite avec le verbe : « j'ai couru 5 km », « je cours 30 minutes », « 8 km en courant ».
      // « une heure », « d'une heure », « un km », « une série de 10 » : « un » compte pour 1 devant une unité.
      for (let k = 0; k < toks.length; k++) {
        if (runVerb(toks[k].t, k > 0 ? toks[k - 1].t : "")) toks[k] = { ...toks[k], t: "course" };
        else if (/^(?:d')?une?$/.test(toks[k].t) && ONE_UNIT.test(toks[k + 1]?.t || "")) toks[k] = { ...toks[k], t: "1" };
      }
      // Une série a toujours un chiffre : on ne cherche un exercice qu'à moins de 8 mots d'un nombre (plus rapide, plus sûr).
      const numeric = toks.map(isNumber);
      if (!numeric.includes(true)) {
        prevSerie = null;
        pending = nameOnly(toks, frag);
        continue;
      }
      const nearNumber = (/** @type {number} */ i) => numeric.some((v, k) => v && Math.abs(k - i) <= 8);
      /** @type {{i:number, j:number, name:string, exId?:string, itemId?:string}[]} */
      const anchors = [];
      for (let i = 0; i < toks.length;) {
        if (!nearNumber(i)) {
          i++;
          continue;
        }
        let found = null;
        for (let len = Math.min(6, toks.length - i); len >= 1 && !found; len--) {
          const win = toks.slice(i, i + len);
          // Petits mots permis à l'intérieur du nom (« écarté à la machine », « pompes à genoux »), jamais au bord.
          if (!win.every(w => isName(w) || STOP.has(w.t)) || STOP.has(win[0].t) || STOP.has(win[len - 1].t) || win.some(w => NOT_EXERCISE.has(w.t))) continue;
          const words = win.map(w => w.t).join(" ");
          let ex = exerciseOf(words);
          // « Longue sortie vélo » : la « sortie longue » (course) ne cache pas l'effort continu nommé ensuite.
          if (ex && (OUTING.has(win[0].t) || OUTING_ADJ.has(win[0].t))) {
            let o = 0;
            while (o < len && (OUTING.has(win[o].t) || OUTING_ADJ.has(win[o].t) || STOP.has(win[o].t))) o++;
            const named = o < len ? exerciseOf(win.slice(o).map(w => w.t).join(" ")) : null;
            if (named && STEADY.has(named.id)) ex = named;
          }
          const item = itemFor(words, ex?.id);
          if (item) found = { i, j: i + len, name: item.name, exId: item.exerciseId || ex?.id, itemId: item.id };
          else if (ex) found = { i, j: i + len, name: ex.name, exId: ex.id };
        }
        if (found) {
          anchors.push(found);
          i = found.j;
        } else i++;
      }
      if (!anchors.length) {
        // Des chiffres sans exercice : « 3 séries de 8 », « à 80 kilos », « RPE 8 » complètent la série d'avant, ou
        // donnent sa série à l'exercice dit seul juste avant (« Squat, 80 kilos… »). Sinon : pas compris.
        if (completes(toks)) {
          const p = prescriptionOf(toks);
          if (prevSerie && complete(prevSerie, p)) {
            blank(frag.start, frag.start + frag.text.length);
            pending = null;
            continue;
          }
          if (!prevSerie && pending && hasNumbers(p)) {
            const P = pending;
            prevSerie = { type: "serie", exercise: P.name, ...(P.itemId ? { itemId: P.itemId } : {}), ...(P.exId ? { exerciseId: P.exId } : {}), ...p };
            raw.push(prevSerie);
            blank(P.a, P.b);
            blank(frag.start, frag.start + frag.text.length);
            pending = null;
            continue;
          }
        }
        prevSerie = null;
        pending = null;
        continue;
      }
      pending = null;
      /** Série du morceau précédent : le début de celui-ci peut la finir (« 3 séries de 8 puis développé couché… »). */
      const before = prevSerie;
      prevSerie = null;
      let cursor = 0;
      for (let k = 0; k < anchors.length; k++) {
        const A = anchors[k];
        const nextStart = k + 1 < anchors.length ? anchors[k + 1].i : toks.length;
        let from = cursor;
        for (let x = cursor; x < A.i; x++) if (CONNECTORS.has(toks[x].t)) from = x + 1;
        if (k === 0 && before && from > 0) {
          const lead = toks.slice(0, from);
          if (completes(lead) && complete(before, prescriptionOf(lead))) blank(lead[0].a, lead[lead.length - 1].b);
        }
        let to = A.j;
        while (to < nextStart && !CONNECTORS.has(toks[to].t)) to++;
        const beforeToks = toks.slice(from, A.i), afterToks = toks.slice(A.j, to);
        const p = prescriptionOf(beforeToks);
        const q = prescriptionOf(afterToks);
        for (const [key, v] of Object.entries(q)) if (/** @type {any} */ (p)[key] === undefined) /** @type {any} */ (p)[key] = v;
        cursor = to;
        if (!hasNumbers(p)) continue;
        prevSerie = { type: "serie", exercise: A.name, ...(A.itemId ? { itemId: A.itemId } : {}), ...(A.exId ? { exerciseId: A.exId } : {}), ...p };
        raw.push(prevSerie);
        const first = beforeToks.find(isNumber) ?? toks[A.i];
        const last = afterToks.length ? afterToks[afterToks.length - 1] : toks[A.j - 1];
        // « Sortie vélo de 2h30 » : « sortie » fait partie d'un effort continu ; ailleurs, il reste « pas compris ».
        const fi = Math.max(0, toks.indexOf(first));
        blank(toks[A.exId && STEADY.has(A.exId) ? outingStart(toks, fi, from) : fi].a, last.b);
      }
    }

    // 7. Habitudes du contexte : un mot du libellé (« eau », « étirements », « 8 000 pas ») ; les libellés négatifs
    // (« Pas d'alcool ») sont ignorés ; une négation ou un oubli avant le mot, dans le même morceau → pas fait.
    for (const h of Array.isArray(c.habits) ? c.habits.filter(isObj) : []) {
      if (typeof h.id !== "string") continue;
      const lbl = normMap(clean(h.label || h.id, 80)).n;
      if (/^[^a-z0-9]*(?:pas|zero|sans|aucune?|eviter|evite|stop|moins|jamais|ni|limiter|arreter)\b/.test(lbl)) continue;
      const alts = (lbl.match(/[a-z]{3,}/g) || []).filter(w => !HABIT_STOP.has(w)).map(w => (w.length >= 5 ? `${w.slice(0, 5)}[a-z]*` : `${w}s?`));
      if (/\d[\d .]*\s*pas\b/.test(lbl)) alts.push(String.raw`\d[\d .]{2,}\s?pas`);
      if (!alts.length) continue;
      const m = s.match(new RegExp(String.raw`\b(?:${alts.join("|")})\b`));
      if (!m) continue;
      const at = /** @type {number} */ (m.index), from = s.lastIndexOf("|", at) + 1;
      const no = /\b(?:pas|plus|jamais|aucune?|sans|oublie|oubliee|rate|ratee|zappe|zappee|loupe|loupee|manque)\b/.test(s.slice(from, at));
      raw.push({ type: "habitude", id: h.id, done: !no });
      blank(from, at + m[0].length);
    }

    // 8. Repas : un aliment reconnu (avec un mot de repas, ou une description sûre), sinon un repas annoncé.
    // « Ce midi », « le soir » : un moment, qui ne suffit pas à lui seul, mais fait d'un aliment reconnu un repas.
    const MEAL_TIME = /\b(?:matin|midi|soir|brunch|apero)\b/;
    const MEAL_CUE = /\b(?:mange|mangee|manger|repas|petit dej|petit-dej|petit dejeuner|petit-dejeuner|dejeuner|dejeune|diner|dine|gouter|collation|en-cas|encas|snack)\b/;
    let leftover = 0;
    for (const frag of fragments(s)) {
      const t = frag.text.replace(/^[\s'-]*(?:(?:et|puis|ensuite|apres|aussi|enfin|j'ai|jai|ai|j)\s+)+/, "").trim();
      // Ce qui reste sans place (« 3 séries de 8 » sans exercice, un mot inconnu) : montré dans « Pas compris ».
      const unknown = () => {
        leftover++;
        lose(frag.start, frag.start + frag.text.length);
      };
      if (!/[a-z]{3,}/.test(t)) {
        if (/\d/.test(t)) unknown();
        continue;
      }
      const text0 = clean(orig(frag.start, frag.start + frag.text.length), 300);
      const cue = MEAL_CUE.test(t);
      const meal = parseMeal(text0);
      // Le libellé garde les mots de l'élève (« Ce midi une pizza 4 fromages et un coca », P2-10), sans « j'ai mangé »
      // en tête ; les aliments reconnus ne servent qu'à l'estimation.
      const lbl = clean(text0.replace(/^\s*(?:(?:et|puis|ensuite|apr[eè]s|aussi|enfin)\s+)*(?:(?:j'ai|j’ai|on a|ai)\s+)?(?:mang[ée]|manger)\s*(?::\s*)?/i, ""), 120);
      if (meal && meal.items.length && meal.kcal > 0 && (cue || MEAL_TIME.test(t) || meal.confidence === "haute" || meal.items.length >= 2)) {
        raw.push({ type: "repas", label: lbl ? cap(lbl) : meal.label, ...(isNum(meal.kcal) ? { kcal: Math.round(meal.kcal) } : {}), ...(isNum(meal.protein) ? { protein: Math.round(meal.protein) } : {}) });
      } else if (cue) {
        if (lbl) raw.push({ type: "repas", label: cap(lbl) });
        else unknown();
      } else if (t.split(/\s+/).some(w => /\d/.test(w) || (w.length >= 3 && !STOP.has(w)))) unknown();
    }

    const { ok, rejected: refused } = validateActions(raw, c);
    // « Pas compris » : ce que le validateur refuse, puis chaque morceau resté sans place, tel que dit. Jamais « une
    // partie n'a pas été comprise » sans rien à montrer.
    /** @type {Rejected[]} */
    const rejected = [...refused, ...lost.map(text => ({ raw: { text }, why: "texte non reconnu" }))];
    if ((leftover > 0 || unread > 0) && !lost.length) rejected.push({ raw: {}, why: "texte non reconnu" });
    const partial = rejected.length > 0;
    let reply = ok.length
      ? `J'ai reconnu ${plural(ok.length, "saisie")}${partial ? " ; une partie n'a pas été comprise" : ""}. Vérifie avant de valider.`
      : "Je n'ai rien reconnu. Tu peux le saisir à la main.";
    // Une série dite sans répétitions ni durée (« squat 80 kilos ») : on dit ce qui manque, avec un exemple à redire.
    const short = ok.length ? null : refused.find(r => / : aucune répétition/.test(r.why) && isObj(r.raw));
    if (short) {
      const a = /** @type {Record<string, any>} */ (short.raw);
      const ex = getExercise(a.exerciseId);
      const steady = !!ex && STEADY.has(ex.id);
      const how = steady ? "30 minutes" : ex && ex.unit === "sec" ? "3 fois 30 secondes" : ex && ex.unit === "m" ? "3 fois 20 m" : "3 séries de 8";
      const kg = !steady && isNum(a.kg) && a.kg > 0 ? ` à ${num(a.kg, 2)} kg` : "";
      const lead = steady ? "Il manque la durée ou la distance." : "Il manque les répétitions ou la durée.";
      reply = `${lead} Redis-le en entier, par exemple : « ${low(clean(a.exercise, 60))} ${how}${kg} ».`;
    }
    return { actions: ok, rejected, reply, label };
  } catch {
    return { actions: [], rejected: [], reply: "Je n'ai rien reconnu. Tu peux le saisir à la main.", label };
  }
}

/** Morceaux de texte entre les séparateurs « | ». @param {string} s */
function fragments(s) {
  /** @type {{text:string, start:number}[]} */
  const out = [];
  for (const m of s.matchAll(/[^|]+/g)) if (m[0].trim()) out.push({ text: m[0], start: /** @type {number} */ (m.index) });
  return out;
}

/* ═══════════════════════ Bilan : résumé automatique ═══════════════════════ */

/** « Squat barre » → « squat barre » (sauf sigle). @param {string} s */
const low = s => (s && /^[A-ZÀ-Ý][a-zà-ÿ]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s || "");

/** Espace insécable, entre un nombre et son unité (« 72,4 kg », « +13 % »). */
const NB = "\u00a0";

/**
 * Résumé du bilan de la semaine en 3 phrases, à partir des chiffres et des réponses (aucune interprétation).
 * Volume soulevé au format de la tuile du bilan (en tonnes avec une décimale à partir de 1 000 kg), sans variation
 * en % quand la semaine ou celle d'avant était allégée (`deload`, `prevDeload`) ; forme du jour en mots (sur 3),
 * pour ne garder qu'une échelle chiffrée à l'écran, celle des réponses (sur 5).
 * @param {Partial<import("../lib/types.js").CheckinMetrics>|null|undefined} metrics
 * @param {{energy?:number, hunger?:number, stress?:number, sleep?:number, win?:string, hard?:string}|null|undefined} answers  notes de 1 à 5
 * @param {string} [firstName]
 * @returns {{ text:string, label:'résumé automatique' }}
 */
export function autoSummary(metrics, answers, firstName) {
  const label = /** @type {'résumé automatique'} */ ("résumé automatique");
  try {
    const m = isObj(metrics) ? metrics : {};
    const a = isObj(answers) ? answers : {};
    const who = clean(firstName, 40) || "Ton élève";
    const int = (/** @type {unknown} */ v) => (isNum(v) && v >= 0 ? Math.round(v) : 0);
    const planned = int(m.planned), done = int(m.done), missed = Array.isArray(m.missed) ? m.missed.length : 0;

    let s1;
    if (planned > 0 && done === 0) s1 = planned === 1 ? `${who} n'a pas fait la séance prévue cette semaine.` : `${who} n'a fait aucune des ${planned} séances prévues cette semaine.`;
    else if (planned > 0) s1 = `${who} a fait ${done} ${done > 1 ? "séances" : "séance"} sur ${planned} ${planned > 1 ? "prévues" : "prévue"}${missed ? `, avec ${plural(missed, "séance manquée", "séances manquées")}` : ""}.`;
    else if (done > 0) s1 = `${who} a fait ${plural(done, "séance")} cette semaine, sans séance prévue.`;
    else if (int(m.waiting) > 0) s1 = `${who} n'a pas encore commencé son programme (${plural(int(m.waiting), "séance prévue", "séances prévues")} cette semaine).`;
    else if (Array.isArray(m.unnoted) && m.unnoted.length) s1 = `${who}${NB}: ${plural(m.unnoted.length, "séance en présentiel pas notée", "séances en présentiel pas notées")} cette semaine.`;
    else s1 = `${who} n'avait pas de séance prévue cette semaine.`;

    const p2 = [];
    if (isNum(m.tonnage) && m.tonnage > 0) {
      const tn = m.tonnage;
      // Même format que la tuile « Volume soulevé » : « 1,8 t » à partir de 1 000 kg, « 850 kg » en dessous.
      let t = `volume soulevé ${tn >= 1000 ? `${num(tn / 1000, 1)}${NB}t` : `${num(tn, 0)}${NB}kg`}`;
      // Semaine allégée, d'un côté ou de l'autre : un « +91 % » ne dirait rien de la progression.
      if (m.deload === true) t += " (semaine allégée)";
      else if (m.prevDeload === true) t += " (après une semaine allégée)";
      else if (isNum(m.tonnagePrev) && m.tonnagePrev > 0) {
        const d = Math.round(((tn - m.tonnagePrev) / m.tonnagePrev) * 100);
        t += d === 0 ? " (stable sur une semaine)" : ` (${signed(d, 0)}${NB}% sur une semaine)`;
      }
      p2.push(t);
    }
    const prs = Array.isArray(m.prs) ? m.prs.filter(isObj) : [];
    if (prs.length) {
      const one = (/** @type {Record<string, any>} */ r) => `${low(clean(r.name, 60))}${isNum(r.kg) ? ` à ${num(r.kg, 2)}${NB}kg` : ""}${isNum(r.reps) ? ` × ${r.reps}` : ""}`;
      p2.push(`${prs.length > 1 ? `${prs.length} records` : "un record"} (${joinFr(prs.slice(0, 2).map(one))}${prs.length > 2 ? "…" : ""})`);
    }
    if (isNum(m.weightAvg)) {
      let t = `poids moyen ${num(m.weightAvg, 1)}${NB}kg`;
      if (isNum(m.weightPrevAvg)) {
        const d = Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10;
        t += d === 0 ? " (stable)" : ` (${signed(d, 1)}${NB}kg)`;
      }
      p2.push(t);
    }
    const s2 = p2.length ? `${cap(joinFr(p2))}.` : "Pas de charge ni de pesée enregistrée cette semaine.";

    const p3 = [];
    // Forme du jour notée de 1 à 3 : en mots, ceux du résumé et de la tuile (`formWords`) ; `forme` : dite à moitié, déjà en mots.
    const f = m.readinessAvg, said = isNum(f) ? (f >= 1 && f <= 3 ? formWords(m) : "") : clean(/** @type {any} */ (m).forme, 120);
    if (said) p3.push(said);
    const pains = Array.isArray(m.pains) ? m.pains.filter(p => isObj(p) && isNum(p.score) && typeof p.zone === "string") : [];
    if (pains.length) {
      const top = pains.reduce((x, y) => (y.score > x.score ? y : x));
      p3.push(pains.length === 1 ? `une douleur ${top.score >= 8 ? "forte " : ""}${zoneAu(top.zone)} (${top.score}/10)` : `${pains.length} douleurs signalées, jusqu'à ${top.score}/10 ${zoneAu(top.zone)}`);
    }
    const scores = /** @type {[string, string][]} */ ([["energy", "énergie"], ["sleep", "sommeil"], ["stress", "stress"], ["hunger", "faim"]])
      .filter(([k]) => isNum(a[k]))
      .map(([k, w]) => `${w} ${num(a[k], 1)}/5`);
    if (scores.length) p3.push(scores.join(", "));
    const win = quote(a.win), hard = quote(a.hard);
    if (win) p3.push(`victoire : « ${win} »`);
    if (hard) p3.push(`difficulté : « ${hard} »`);
    const s3 = p3.length ? `${cap(p3.join(" ; "))}.` : "Pas de réponse au bilan ni de suivi de forme cette semaine.";
    return { text: `${s1} ${s2} ${s3}`, label };
  } catch {
    return { text: "Résumé indisponible : consulte les chiffres de la semaine.", label };
  }
}

/** Réponse libre citée dans le résumé : sa première phrase, sans ponctuation finale, 120 caractères au plus. @param {unknown} v */
function quote(v) {
  let t = clean(v, 400).split(/(?<=[.!?…])\s/)[0].replace(/[\s.!?…;:,]+$/, "");
  if (t.length > 120) t = `${t.slice(0, 120).replace(/\s+\S*$/, "")}…`;
  return t;
}

/* ═══════════════════════ Brouillons : modèles ═══════════════════════ */

/** Fait court pour un brouillon (≤ 80 caractères, coupé à un mot, sans point final). @param {unknown} f */
function shortFact(f) {
  let t = clean(f, 200).replace(/[.!?…]+$/, "");
  if (t.length > 80) t = `${t.slice(0, 80).replace(/\s+\S*$/, "")}…`;
  return t;
}

/** @typedef {{ name:string, hi:(w:string)=>string, fact:string, fact2:string }} DraftParts */
/** @type {Record<string, ((p:DraftParts)=>string)[]>} */
const DRAFTS = {
  repondre: [
    p => `Merci pour ton message${p.name ? `, ${p.name}` : ""}. Je regarde ça de près et je te réponds en détail aujourd'hui.`,
    p => `Bien reçu${p.name ? `, ${p.name}` : ""}. Je prends le temps de regarder et je reviens vers toi dans la journée.`,
  ],
  relancer: [
    p => `${p.hi("Salut")}, comment ça va ? Je n'ai pas eu de nouvelles ces derniers jours. Dis-moi ce qui coince, on adapte la suite ensemble.`,
    p => `${p.hi("Coucou")}, tout va bien de ton côté ? Une séance courte cette semaine pour reprendre le fil, ça te dirait ?`,
  ],
  feliciter: [
    p => `${p.hi("Bravo")} ! ${p.fact ? `${cap(p.fact)}, c'est du solide.` : "Ta régularité cette semaine, c'est du solide."} On continue sur cette lancée.`,
    p => `${p.hi("Chapeau")} ! ${p.fact ? `${cap(p.fact)}, ton travail paie.` : "Ton travail paie."} Garde ce rythme.`,
  ],
  bilan: [
    p => `Merci pour ton bilan${p.name ? `, ${p.name}` : ""}.${p.fact ? ` Point fort : ${p.fact}.` : ""}${p.fact2 ? ` À surveiller : ${p.fact2}.` : ""} On garde le cap pour la semaine qui vient.`,
    p => `Bilan reçu${p.name ? `, ${p.name}` : ""}, merci.${p.fact ? ` Je retiens : ${p.fact}.` : ""} On en reparle si besoin, et on garde le cap.`,
  ],
};

/**
 * Brouillon de message à partir d'un modèle (sans IA), à relire et modifier par le coach.
 * @param {'repondre'|'relancer'|'feliciter'|'bilan'|string} intent
 * @param {{ coachFirstName?:string, clientFirstName?:string, facts?:string[], lastMessages?:{from:string, text:string}[] }} [ctx]
 * @param {number} [variant]  choisit une autre formulation
 * @returns {{ text:string, label:'modèle' }}
 */
export function templateDraft(intent, ctx = {}, variant = 0) {
  const label = /** @type {'modèle'} */ ("modèle");
  try {
    const c = isObj(ctx) ? ctx : {};
    const list = DRAFTS[typeof intent === "string" && intent in DRAFTS ? intent : "repondre"];
    const name = clean(c.clientFirstName, 40);
    const facts = Array.isArray(c.facts) ? c.facts.map(shortFact).filter(Boolean) : [];
    const k = Math.abs(Math.floor(Number(variant) || 0)) % list.length;
    const text = list[k]({ name, hi: w => (name ? `${w} ${name}` : w), fact: facts[0] || "", fact2: facts[1] || "" });
    return { text: text.replace(/\s{2,}/g, " ").trim(), label };
  } catch {
    return { text: "Merci pour ton message. Je te réponds en détail aujourd'hui.", label };
  }
}

/* ═══════════════════════ Import : programme d'exemple ═══════════════════════ */

const SAMPLE_LINES = [
  "PROGRAMME FULL BODY - 3 séances par semaine (6 semaines)",
  "Objectif : force et condition physique",
  "Échauffement commun : 5 min de rameur + mobilité épaules et hanches",
  "SÉANCE A - Force",
  "Mobilité : rotations d'épaules 2 x 10, ouverture de hanches 2 x 8 par côté",
  "Squat barre 4 x 6 à 75 % - repos 2 min",
  "A1 Développé couché 3 x 8-10 RPE 8",
  "A2 Rowing barre 3 x 10",
  "Finisher : 3 tours - kettlebell swing x15, burpees x10, gainage 40 s - repos 1 min entre les tours",
  "SÉANCE B - Bas du corps et gainage",
  "Soulevé de terre roumain 3 x 8 tempo 3-1-1-0",
  "Fentes marchées 3 x 10 par jambe",
  "Tractions 3 x max",
  "EMOM 10 min : 5 pompes + 10 squats sautés",
  "Retour au calme : 5 min de marche et étirements libres",
  "SÉANCE C - Cardio",
  "Intervalles vélo : 8 x 30 s vite / 30 s lent",
  "AMRAP 12 min : 10 fentes sautées, 10 pompes, 200 m rameur",
  "Étirements : ischios 2 x 30 s, mollets 2 x 30 s",
  "Semaine 4 : décharge, -30 % de volume",
  "Bien s'hydrater et dormir 7 h minimum",
];

/**
 * Programme d'exemple réaliste, au format d'un import (pour la démo et quand l'IA est indisponible).
 * Même forme que le résultat de `callAI('import')` : passer par repairProgram(program, { linkExercises:true }).
 * @param {number} [now]
 * @returns {{ program:import("../lib/types.js").Program, lines:string[], unmapped:string[], label:'exemple' }}
 */
export function sampleImport(now = Date.now()) {
  const at = isNum(now) && now > 0 ? Math.floor(now) : Date.now();
  const pid = `prg-imp-ex${at.toString(36)}`;
  const L = SAMPLE_LINES;
  /** @type {[string, string|undefined, any[][]][]} */
  const plan = [
    ["Séance A", "Force", [
      ["mobilite", { sourceText: L[4] }, [
        { name: "Rotations d'épaules", sets: 2, reps: [10, 10], sourceText: L[4] },
        { name: "Ouverture de hanches", sets: 2, reps: [8, 8], note: "par côté", sourceText: L[4] },
      ]],
      ["series", {}, [{ name: "Squat barre", sets: 4, reps: [6, 6], pct: 75, restSec: 120, sourceText: L[5] }]],
      ["superset", {}, [
        { name: "Développé couché", sets: 3, reps: [8, 10], rpe: 8, sourceText: L[6] },
        { name: "Rowing barre", sets: 3, reps: [10, 10], sourceText: L[7] },
      ]],
      ["circuit", { rounds: 3, restSec: 60, sourceText: L[8] }, [
        { name: "Kettlebell swing", reps: [15, 15], sourceText: L[8] },
        { name: "Burpees", reps: [10, 10], sourceText: L[8] },
        { name: "Gainage", sec: 40, sourceText: L[8] },
      ]],
    ]],
    ["Séance B", "Bas du corps et gainage", [
      ["series", {}, [
        { name: "Soulevé de terre roumain", sets: 3, reps: [8, 8], tempo: "3-1-1-0", sourceText: L[10] },
        { name: "Fentes marchées", sets: 3, reps: [10, 10], note: "par jambe", sourceText: L[11] },
        { name: "Tractions", sets: 3, note: "max", sourceText: L[12] },
      ]],
      ["emom", { minutes: 10, sourceText: L[13] }, [
        { name: "Pompes", reps: [5, 5], sourceText: L[13] },
        { name: "Squats sautés", reps: [10, 10], sourceText: L[13] },
      ]],
      ["texte", { text: L[14] }, []],
    ]],
    ["Séance C", "Cardio", [
      ["intervalles", { rounds: 8, restSec: 30, sourceText: L[16] }, [{ name: "Vélo", sec: 30, note: "vite, puis 30 s lent", sourceText: L[16] }]],
      ["amrap", { minutes: 12, sourceText: L[17] }, [
        { name: "Fentes sautées", reps: [10, 10], sourceText: L[17] },
        { name: "Pompes", reps: [10, 10], sourceText: L[17] },
        { name: "Rameur", m: 200, sourceText: L[17] },
      ]],
      ["mobilite", { sourceText: L[18] }, [
        { name: "Étirement des ischios", sets: 2, sec: 30, sourceText: L[18] },
        { name: "Étirement des mollets", sets: 2, sec: 30, sourceText: L[18] },
      ]],
    ]],
  ];
  const sessions = plan.map(([name, focus, blocks], si) => {
    const sid = `${pid}-s${si + 1}`;
    return {
      id: sid, name, ...(focus ? { focus } : {}),
      blocks: blocks.map(([type, extra, items], bi) => {
        const bid = `${sid}-b${bi + 1}`;
        return { id: bid, type, ...extra, items: items.map((it, ii) => ({ id: `${bid}-i${ii + 1}`, ...it })) };
      }),
    };
  });
  const program = /** @type {import("../lib/types.js").Program} */ ({
    id: pid, name: "Full body - 3 séances par semaine", goal: "force", level: "tous",
    schedule: { mode: "souple", perWeek: 3 }, weeks: 6, sessions,
    notes: `${L[1]}\n${L[2]}`,
    source: { kind: "import", title: "Exemple de programme", lines: [...L] },
    version: 1, updatedAt: at,
  });
  return { program, lines: [...L], unmapped: [L[19], L[20]], label: "exemple" };
}

/* ═══════════════════════ Question : réponse automatique ═══════════════════════ */

/**
 * Ce que la réponse automatique sait du plan et des règles. Les champs de `QuestionCtx` (assistant-ctx.js) plus,
 * pour le téléphone seulement (jamais envoyés à l'IA), le plan du jour, la règle de séance ratée, le rythme du programme
 * et le matériel de l'élève. Chaque champ est facultatif : sans lui, la réponse reste générale.
 * @typedef {{ name?:string, exerciseId?:string, restSec?:number, alternatives?:string[] }} AnswerPlanItem
 *   alternatives : ids d'exercice prévus par le coach (comme `PlanItem.alternatives`)
 * @typedef {{ coachFirstName?:string, firstName?:string, level?:string, goal?:string, planToday?:string, recent?:string[],
 *   plan?:{ kind?:string, name?:string, items?:AnswerPlanItem[] }|null, missed?:'decaler'|'sauter'|'rattraper_weekend',
 *   schedule?:'fixe'|'souple', equipment?:string[], avoid?:string[], ban?:string[], coachUnreached?:boolean }} AnswerCtx
 *   avoid : zones à épargner aujourd'hui (douleurs, zones à ménager) : aucun remplacement proposé n'en sollicite une ;
 *   ban : exercices que ses séances écartent en ce moment (grossesse, séance douce, ELV-06) : jamais proposés ;
 *   coachUnreached : téléphone d'un élève invité, d'où rien ne part (EQ-15) : jamais « {coach} est au courant ».
 */

/** Réponse automatique. `known` : vraie réponse (pas une excuse) ; `generic` : excuse, la question n'est pas comprise ;
 * `pain` : proposer de noter la gêne (« J'ai mal », forme du jour), zone si elle est dite ; `alert:'malaise'` : symptômes
 * d'un malaise à l'effort (consigne fixe d'arrêt) : proposer de prévenir le coach, jamais automatiquement ; `care` : l'IA
 * n'est pas appelée (elle ne connaît ni la grossesse, ni la douleur, ni l'avis attendu, jamais envoyés).
 * @typedef {{ reply:string, toCoach:boolean, label:'réponse automatique', known?:true, generic?:true, care?:true,
 *   pain?:{ zone:string|null }, alert?:'malaise', danger?:true, kind?:DangerKind }} LocalAnswer
 */

/**
 * Symptômes d'un malaise pendant ou après l'effort, moins nets que les signaux graves de safety.js (qui passent avant) :
 * tête qui tourne, vertiges, étourdissement, nausée, envie de vomir, vision trouble, étoiles devant les yeux, sueurs
 * froides, « je me sens pas bien ». Pas « ça tourne bien », « le programme tourne », « tourner la page », ni « je me
 * sens mal de rater », « mal à l'aise » ; « mal aux jambes » est une gêne.
 */
const Q_MALAISE = new RegExp([
  String.raw`\b(?:(?:la|ma) )?tete (?:qui (?:me |m')?|me |m'|lui )?tourn(?:e|ait|ent|er)\b`,
  String.raw`\btout (?:me )?tourn(?:e|ait) autour\b`,
  String.raw`\bvertiges?\b`,
  String.raw`\betourdi(?:e|es|s|ssements?)?\b`,
  String.raw`\b(?:des |la |une )?nausee?s?\b|\bnauseeu(?:x|se)\b`,
  String.raw`\b(?:envie|besoin) de vomir\b|\bvomi(?:s|t|r|ssements?)?\b`,
  String.raw`\bmal au coeur\b`,
  String.raw`\bme (?:suis )?sen(?:s|t|tais|tait|ti|tie)(?: (?:vraiment|tres|un peu|super|trop))? (?:pas (?:(?:tres|trop|super|vraiment|du tout) )?(?:bien|top)|mal)\b(?! (?:de|d'|que|qu'|pour|avec|envers|vis|par rapport|dans ma peau|a l'aise|a l'idee|a cause)\b)`,
  String.raw`\b(?:vision|vue) (?:trouble|floue|brouillee)\b|\b(?:vois|voyais|vu|voir) (?:trouble|flou)\b`,
  String.raw`\b(?:des )?etoiles devant les yeux\b|\bpoints? (?:noirs?|blancs?|lumineux) devant les yeux\b`,
  String.raw`\bsueurs? froides?\b`,
].join("|"), "g");

/** La conduite fixe devant ces symptômes, la même pour l'assistant et pour la dictée (VE-14). */
export const MALAISE_DO = "Arrête l'effort maintenant. Assieds-toi, ou allonge-toi les jambes un peu surélevées, et bois quelques gorgées d'eau. Si ça ne passe pas en quelques minutes, ou s'il y a une douleur dans la poitrine, le cœur qui s'emballe ou du mal à respirer, appelle le 15.";
/** Un autre mot d'alerte (souffle court, urgences), sans malaise dit : le même repère que dans le fil. */
export const DOUBT_DO = "Un doute sur ta santé maintenant\u00a0? Appelle ton médecin, ou le 15 en cas d'urgence.";

/** Symptôme de malaise dit (et pas nié : « pas de vertige », « aucune nausée ») ? @param {string} n texte normalisé */
function malaiseIn(n) {
  for (const m of n.matchAll(Q_MALAISE)) {
    if (negated(n, m.index || 0)) continue;
    // « Je suis étourdie, j'ai oublié ma séance » : tête en l'air, pas un malaise.
    if (/^etourdi(?:e|es|s)?$/.test(m[0]) && /\b(?:oubli\w*|distrait\w*|tete en l'air)/.test(n)) continue;
    return true;
  }
  return false;
}

/** « ton genou », « ta nuque », « le bas de ton dos ». @type {Record<string, string>} */
const ZONE_TON = {
  nuque: "ta nuque", epaule: "ton épaule", coude: "ton coude", poignet: "ton poignet", haut_dos: "le haut de ton dos",
  bas_dos: "le bas de ton dos", abdos: "tes abdos", hanche: "ta hanche", ischios: "l'arrière de ta cuisse", genou: "ton genou",
  mollet: "ton mollet", cheville: "ta cheville", pied: "ton pied", tete: "ta tête",
};
/** « a, b ou c ». @param {string[]} items */
const joinOu = items => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} ou ${items[items.length - 1]}`);

const Q_PAIN = /\b(?:genes?|douleurs?|douloureu\w*|bless\w*|courbatu\w*|tendin\w*|entorse|claquage|elongation|contracture|crampes?|gonfl\w*)\b|\b(?:fait|fais|font) mal\b|\bmal (?:a|au|aux|dans|partout|quand|en|sous|derriere|devant)\b|\bj'?ai mal\b(?! (?:dormi|mange|fait|compris|lu|vu|entendu|choisi|calcule|note|dit|ecrit|regle|joue)\b)/;
const Q_MISS = /\b(?:rate\w*|manque\w*|loupe\w*|zappe\w*|oublie\w*|saute\w*|annule\w*|pas (?:pu|eu le temps|reussi))\b/;
const Q_SESSION = /\b(?:seances?|entrainements?|sport|salle)\b/;
const Q_REST = /\b(?:repos|recup\w*|pause|souffler)\b|\bcombien de temps entre\b|\bentre (?:les|deux|chaque) series\b/;
const Q_REPLACE = /\b(?:rempla\w*|substitu\w*|altern\w*|equivalent\w*|au lieu|a la place)\b|\bautre (?:chose|exercice|mouvement)\b|\bpas (?:de|d'|le|la|les) ?(?:machine|materiel|barre|banc|halteres?|poulie|rack|cage)\b|\bmachine (?:est )?(?:prise|occupee)\b/;

/* Débutants, sans IA (EQ-05, ED-11, EQ-12, EQ-33, ED-28) : réponses fixes, jamais de chiffre de calories ni de charge cible. */
/** « Peur de me faire mal / de me blesser » : une crainte, pas une douleur (retirée avant de chercher une gêne). */
const Q_FEAR_HURT = /\bpeur (?:de |d')?(?:me |te |se )?(?:faire (?:du )?mal|blesser|bless\w*)\b/;

/* ═══════════ Ce que dit un message sur la santé : UNE lecture, pour l'assistant et pour le fil (NE-08) ═══════════ */

/** Peur de se faire mal, de mal faire, de se blesser : une crainte, pas une douleur (retirée avant de chercher une gêne). */
const Q_FEAR_HARM = /\b(?:peur|crainte|angoisse|stresse?) (?:de |d'|d )?(?:ne pas |pas )?(?:me |te |se |m'|t'|s'|m |t |s )?(?:faire (?:du )?mal|mal faire|avoir mal|blesser|bless\w*|faire une erreur)\b|\b(?:veux|voudrais|veut) pas (?:me |m'|m |te |t'|t )?(?:faire (?:du )?mal|blesser)\b/g;
/** « du mal à suivre » (difficulté), « pas mal », « mal dormi », « mal compris », « je craque » : pas une douleur. */
const Q_NOT_PAIN = /\b(?:du mal a|pas mal|mal faire|mal fait|mal dormi|mal compris|mal explique|je craque)\b/g;
/** Autres gênes, sans signe d'alerte : ça saigne, ça enfle, un gros bleu, ça craque, ça bloque, ça coince. */
const Q_GENE_MORE = /\b(?:saign\w*|enfl\w*|bleu enorme|hematome|craqu\w*|bloque[es]?|coince[es]?)\b/;
/** Souffle (« essoufflée », « souffle court ») : un mot d'alerte, comme le malaise. */
const Q_BREATH = /\b(?:e?ss?ou?ff?l\w*|souffle (?:court|coupe))\b/;
/** Peur, stress, crainte de décevoir (« j'ai peur de mal faire », « je ne veux pas te décevoir »). */
const Q_FEAR = /\b(?:peur|crainte|angoiss\w*|stress\w*|inquie\w*|anxi\w*|panique\w*|decevoir|decu[es]?|deception|honte|trouille|flipp?\w*|je craque|pas a la hauteur|pas capable)\b/;

/** Le premier mot de `re` dans `s`, s'il n'est pas nié juste avant. @param {string} s @param {RegExp} re */
function saidIn(s, re) {
  const g = new RegExp(re.source, "g");
  for (const m of s.matchAll(g)) if (!negated(s, m.index || 0)) return true;
  return false;
}

/**
 * Gêne ou douleur dite (et pas niée), après avoir retiré les peurs de se faire mal et ce qui n'est pas une douleur ;
 * avec la zone, si elle est nommée. La même lecture pour la réponse de l'assistant et pour le fil.
 * @param {string} n texte normalisé (`normMap`) @returns {{ zone: string|null }|null}
 */
function painIn(n) {
  const np = n.replace(Q_FEAR_HARM, " ").replace(Q_NOT_PAIN, " ");
  const zoneHit = ZONE_WORDS.find(([, re]) => new RegExp(`\\b(?:${re})\\b`).test(np));
  const painHit = np.match(Q_PAIN);
  if ((painHit && !negated(np, painHit.index || 0)) || (zoneHit && /\b(?:mal|tire|tiraille|craque|coince|lance)\b/.test(np))) {
    return { zone: zoneHit ? zoneHit[0] : null };
  }
  return null;
}

/**
 * @typedef {{ kind: 'danger', danger: DangerKind }|{ kind: 'alerte', malaise: boolean }|{ kind: 'gene', zone: string|null }
 *   |{ kind: 'peur' }} HealthRead
 */

/**
 * Ce qu'un message dit de la santé : UNE lecture, pour l'assistant (`localAnswer`), pour le fil (repère sous le message
 * envoyé) et pour la dictée (en tête de l'aperçu, VE-14), pour que les trois disent la même chose (NE-08) :
 * - `danger` : signe grave (src/ai/safety.js) → écran d'arrêt et alerte ;
 * - `alerte` : mot d'alerte sans signe grave net : malaise à l'effort (tête qui tourne, nausée, « je me sens pas
 *   bien »… : `malaise`), souffle (« essoufflée »), ou « urgences » sans autre symptôme → arrêter l'effort, et le 15 ;
 * - `gene` : gêne ou douleur d'une zone, ça gonfle, ça saigne, « c'est grave ? »… sans mot d'alerte → la noter (forme
 *   du jour, « J'ai mal ») et ce qui doit alerter ; jamais le 15 ;
 * - `peur` : peur de se faire mal, stress, crainte de décevoir, sans symptôme → rassurer ;
 * - null : rien de tout ça.
 * @param {unknown} text @returns {HealthRead|null}
 */
export function healthRead(text) {
  const q = typeof text === "string" ? text.slice(0, 1500) : "";
  if (!q.trim()) return null;
  const d = detectDanger(q);
  if (d) return { kind: "danger", danger: d.kind };
  const n = normMap(q).n.replace(/\s+/g, " ");
  if (malaiseIn(n)) return { kind: "alerte", malaise: true };
  const calm = n.replace(/\b(?:pas|rien de) (?:si |trop |tres )?grave\b/g, " ");
  const free = calm.replace(Q_FEAR_HARM, " ");
  if (saidIn(free, Q_BREATH)) return { kind: "alerte", malaise: false };
  const pain = painIn(calm);
  if (pain) return { kind: "gene", zone: pain.zone };
  if (saidIn(free.replace(Q_NOT_PAIN, " "), Q_GENE_MORE) || /\bgrave\b/.test(free)) return { kind: "gene", zone: null };
  if (saidIn(free, /\burgences?\b/)) return { kind: "alerte", malaise: false };
  if (free !== calm || Q_FEAR.test(calm)) return { kind: "peur" };
  return null;
}
const Q_LOAD = /\b(?:quel|quelle|quels|quelles|avec quel|avec quelle) (?:poids|charges?|kilos?|kg|halteres?)\b|\bcombien de (?:kilos?|kg)\b|\b(?:poids|charge) (?:de depart|de debut|pour (?:commencer|debuter)|a (?:prendre|mettre))\b|\bje (?:commence|prends|mets|demarre) (?:a|avec) combien\b|\bpremier poids\b|\bc'?est (?:trop )?(?:lourd|leger)\b|\b(?:la charge|le poids|l'haltere) est trop (?:lourd|lourde|leger|legere)\b/;
/** Poids du corps, pas charge d'un exercice. */
const Q_BODYWEIGHT = /\b(?:ideal|atteindre|perdre|perdu|maigrir|peser|pese|balance|corporel|imc|taille|grossi\w*)\b/;
const Q_PACE = /\bcombien (?:de )?(?:kilos?|kg)\b.*\b(?:perdre|maigrir|perd)\b|\b(?:perdre|maigrir) combien\b|\brythme (?:de perte|pour (?:perdre|maigrir))\b/;
const Q_DEFINE = /\b(?:c'?est quoi|c est quoi|qu'?est[- ]ce qu|que veut dire|ca veut dire|veut dire quoi|ca signifie|signifie|definition|(?:je )?(?:ne )?comprends? pas|pas compris|explique)\b/;
const Q_FOOD = /\b(?:pizzas?|burgers?|mcdo|macdo|kebabs?|tacos|frites|fast ?food|gateaux?|chocolats?|bonbons?|sucreries|biscuits?|glaces?|desserts?|apero|alcool|bieres?|vin|sodas?|coca|chips|resto|restaurant|repas|mange\w*|manger|diner|dejeuner|regime|calories?|kcal|bouffe)\b/;
const Q_GUILT = /\b(?:gache\w*|foutu|fichu|ruine\w*|craque\w*|craquage|abuse|ecarts?|culpabilis\w*|honte|trop mange|n'importe quoi|pas raisonnable|tout perdu|tout casse)\b/;
const Q_TREAT = /\b(?:pizzas?|burgers?|mcdo|macdo|kebabs?|tacos|frites|fast ?food|gateaux?|chocolats?|bonbons?|sucreries|biscuits?|glaces?|desserts?|apero|alcool|bieres?|vin|sodas?|coca|chips|resto|restaurant)\b/;
const Q_SELF = new RegExp([
  String.raw`\bje (?:suis|me sens|me trouve) (?:vraiment |tellement |si |super |completement |grave )?(?:nul|nulle|nuls|nulles|naze|incapable|une? (?:merde|catastrophe|cas desespere)|ridicule|bon a rien|bonne a rien|trop (?:gros|grosse|lent|lente|faible|vieux|vieille|nul|nulle))\b`,
  String.raw`\bje (?:ne )?(?:suis|me sens) (?:vraiment )?pas (?:doue|douee|capable|fait pour|faite pour|a la hauteur)\b`,
  String.raw`\bj'?(?:y )?arriverai (?:jamais|pas)\b`, String.raw`\bje n'?y arriverai (?:jamais|pas)\b`, String.raw`\bj'?(?:n'?)?arrive a rien\b`,
  String.raw`\bje vais (?:tout )?(?:abandonner|lacher)\b`, String.raw`\bj'?ai (?:envie d'?)?(?:abandonner|tout lacher)\b`,
  String.raw`\bpeur (?:de |d')?(?:mal faire|ne pas y arriver|me ridiculiser|etre ridicule)\b`,
].join("|"));
const NUM_WORDS = /** @type {Record<string, number>} */ ({ un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, dix: 10, quinze: 15 });

/** Manger très peu, jeûner, sauter des repas ou viser plus d'environ 1 kg par semaine (texte normalisé). */
function riskyDiet(/** @type {string} */ n) {
  if (/\b(?:ne (?:plus|rien) manger|arreter de manger|sauter (?:des|les|mes|tous les|plusieurs) repas|un seul repas par jour|jeun\w* (?:de |pendant )?(?:\d+|deux|trois|quatre|cinq|plusieurs) jours|(?:regime|diete) (?:drastique|extreme|express|tres strict)|que de l'eau|maigrir (?:tres |super |le plus )?(?:vite|rapidement)|perdre (?:du poids )?(?:tres |super |le plus )?(?:vite|rapidement))\b/.test(n)) return true;
  const kcal = n.match(/\b(\d{3,4}) ?(?:kcal|calories?|cal)\b/);
  if (kcal && Number(kcal[1]) >= 300 && Number(kcal[1]) <= 1200 && /\bpar (?:jour|24 ?h)\b|\/ ?j(?:our)?\b|\bla journee\b|\bquotidien\w*\b|\bje (?:vais |veux )?(?:mange\w*|manger)\b/.test(n)
    && !/\b(?:brul\w*|depens\w*|deficit|en moins|de moins|perd\w* \d+ ?(?:kcal|calories?))\b/.test(n)) return true;
  const loss = n.match(/\b(?:perdre|maigrir de|enlever) (\d+(?:[.,]\d+)?|\w+) ?(?:kg|kilos?)\b.*?\ben (\d+|\w+) (jours?|semaines?|mois)\b/);
  if (loss) {
    const kg = Number(String(loss[1]).replace(",", ".")) || NUM_WORDS[loss[1]] || 0;
    const k = Number(loss[2]) || NUM_WORDS[loss[2]] || 0;
    const weeks = /^jour/.test(loss[3]) ? k / 7 : /^semaine/.test(loss[3]) ? k : k * 4.3;
    if (kg > 0 && weeks > 0 && kg / weeks > 1.05) return true;
  }
  return false;
}

/** Lexique des débutants : [motif (texte normalisé), définition, toujours (sans « c'est quoi »)]. */
const LEXICON = /** @type {[RegExp, string, boolean][]} */ ([
  [/\b(?:series?|repetitions?|reps?)\b/, "Une répétition, c'est un mouvement complet : au squat, descendre puis remonter. Une série, c'est un groupe de répétitions faites d'affilée, sans pause ; entre deux séries, tu te reposes.", false],
  [/\bechauff\w*/, "L'échauffement, ce sont 5 à 10 minutes de mouvements faciles avant la séance (marche, mobilité, premières séries très légères) pour préparer ton corps. Ne le saute pas.", true],
  [/\b(?:rpe|effort ressenti|effort sur 10|note d'effort)\b/, "L'effort ressenti se note de 1 à 10 : 1, c'est très facile ; 10, c'est le maximum possible. Vers 7 ou 8, c'est dur, mais tu pourrais encore faire 2 ou 3 répétitions.", true],
  [/\b(?:rir|en reserve|repetitions? en reserve)\b/, "Les répétitions en réserve, c'est le nombre de répétitions que tu aurais encore pu faire à la fin d'une série. « 2 en réserve » : tu t'arrêtes quand tu pourrais encore en faire 2.", true],
  [/\b(?:superset|super set|bi-?set|a1)\b/, "Un superset, c'est enchaîner deux exercices sans repos entre eux (par exemple A1 puis A2), puis te reposer avant de recommencer.", false],
  [/\bamrap\b/, "AMRAP : le plus de répétitions (ou de tours) possible dans le temps donné, en gardant un mouvement propre.", true],
  [/\bemom\b/, "EMOM : au début de chaque minute, tu fais les répétitions prévues ; le reste de la minute, tu récupères.", true],
  [/\btempo\b/, "Le tempo, c'est la vitesse du mouvement en secondes : « 3-1-1 », par exemple, c'est 3 s pour descendre, 1 s de pause en bas, 1 s pour remonter.", false],
  [/\b(?:decharge|deload)\b/, "Une semaine de décharge est volontairement plus légère (moins de séries ou de poids) pour récupérer. C'est prévu dans ton programme : ce n'est pas un recul.", true],
  [/\bdrop ?set\b/, "Un drop set : à la fin d'une série, tu baisses le poids et tu continues aussitôt, sans pause.", true],
  [/\bcircuit\b/, "Un circuit, c'est enchaîner plusieurs exercices à la suite avec peu ou pas de repos, puis recommencer le tour.", false],
  [/\bgainage\b/, "Le gainage, c'est tenir une position (la planche, par exemple) en serrant le ventre et les fessiers, sans bouger, pendant le temps indiqué.", false],
  [/\bmobilite\b/, "La mobilité, ce sont des mouvements lents et amples pour assouplir tes articulations, sans forcer.", false],
]);

/** « 3 × 10–12 », « 4x8 à 60 » : la notation expliquée avec les chiffres de la question, ou null. */
function notationAnswer(/** @type {string} */ n) {
  const m = n.match(/\b(\d{1,2}) ?x ?(\d{1,3})(?: ?(?:-|–|—) ?(\d{1,3}))?(?: (?:a|@) ?(\d{1,3}(?:[.,]\d+)?)( ?(?:kg|kilos?)\b)?)?/);
  if (!m) return null;
  const sets = Number(m[1]), lo = Number(m[2]);
  let hi = m[3] ? Number(m[3]) : 0;
  let load = m[4] || "";
  // « 3 × 10 à 12 » : une fourchette de répétitions ; « 4 × 8 à 60 (kg) » : une charge.
  if (!hi && load && !m[5] && Number(load.replace(",", ".")) > lo && Number(load.replace(",", ".")) <= 30) { hi = Number(load); load = ""; }
  if (!sets || !lo || (hi && hi <= lo)) return null;
  const kg = load ? ` à ${load.replace(".", ",")} kg` : "";
  const quoted = `« ${sets} × ${lo}${hi ? `–${hi}` : ""}${kg} »`;
  const reps = hi ? `${lo} à ${hi} répétitions` : `${lo} répétition${lo > 1 ? "s" : ""}`;
  return `${quoted}, c'est ${sets} série${sets > 1 ? "s" : ""} de ${reps}${kg}, avec un repos entre les séries. Une répétition, c'est un mouvement complet ; une série, un groupe de répétitions faites d'affilée.`;
}
/** Mots qui ferment le nom d'un exercice dans une question (« remplacer le squat par… »). */
const EX_END = new Set(["par", "pour", "avec", "car", "parce", "si", "quand", "aujourd'", "aujourd", "demain", "ce", "cette", "mais", "alors", "je", "j'", "j", "qu'", "c'", "s'", "stp", "svp", "ou", "et", "aussi", "sinon", "vu", "comme"]);
/** Petits mots qui ne suffisent pas à reconnaître un exercice du plan (« à » dans « Curl à la poulie »). */
const EX_WEAK = new Set(["a", "au", "aux", "la", "le", "les", "l'", "de", "d'", "des", "du", "en", "et", "sur", "sous", "avec", "sans", "pour", "par", "un", "une"]);
/** Articles et petits mots en tête du nom (« le squat », « mes pompes », « du rameur »). */
const EX_LEAD = new Set(["le", "la", "les", "l", "l'", "un", "une", "des", "du", "de", "d", "d'", "mon", "ma", "mes", "ton", "ta", "tes", "ce", "cet", "cette", "ces", "faire", "fais", "exercice", "exercices"]);

/** Mots d'un texte normalisé (apostrophe gardée dans « l' », « d' »). @param {string} n */
const qWords = n => n.replace(/[^a-z0-9'\s-]/g, " ").replace(/'/g, "' ").split(/\s+/).filter(Boolean);
/** @type {Set<string>|null} */
let EX_WORDS = null;
/** Mots des noms et alias d'exercices (calculés une fois) : un nom d'exercice ne commence que par l'un d'eux. */
const exWords = () => EX_WORDS || (EX_WORDS = new Set(EXERCISES.flatMap(e => [e.name, ...e.aliases])
  .flatMap(t => qWords(normMap(t).n)).filter(w => w.length >= 3 && !EX_WEAK.has(w))));

/**
 * Exercice nommé au début de `words` (« le squat par du vélo » → squat). `lib` faux : seulement un exercice du plan
 * du jour (« squat » → « Squat goblet » s'il est prévu aujourd'hui) ; vrai : la bibliothèque.
 * @param {string[]} words @param {AnswerPlanItem[]} items @param {boolean} lib
 * @returns {{ ex:import("../domain/exercises.js").Exercise|null, item:AnswerPlanItem|null, name:string }|null}
 */
function exerciseAt(words, items, lib) {
  let i = 0;
  while (i < words.length && EX_LEAD.has(words[i])) i++;
  /** @type {string[]} */
  const core = [];
  for (; i < words.length && core.length < 6 && !EX_END.has(words[i]); i++) core.push(words[i]);
  for (let k = core.length; k >= 1; k--) {
    const phrase = core.slice(0, k);
    if (EX_WEAK.has(phrase[0]) || !phrase.some(w => w.length >= 3 && !EX_WEAK.has(w))) continue;
    if (lib) {
      if (!exWords().has(phrase[0])) return null;
      const ex = exerciseByName(phrase.join(" "));
      if (ex) return { ex, item: null, name: ex.name };
      continue;
    }
    for (const it of items) {
      const nameWords = qWords(normMap(String(it.name || "")).n);
      if (nameWords.length && phrase.every(w => nameWords.includes(w))) {
        const ex = getExercise(it.exerciseId) || exerciseByName(String(it.name || "")) || null;
        return { ex, item: it, name: String(it.name || (ex ? ex.name : "")) };
      }
    }
  }
  return null;
}

/**
 * Exercice nommé dans la question : après le verbe (« remplacer le squat »), après « au lieu de », sinon n'importe où
 * (le plan du jour d'abord). `instead` : l'exercice proposé à la place (« … par du vélo », « du vélo au lieu de … »).
 * @param {string} n texte normalisé @param {AnswerPlanItem[]} items
 */
function exercisesIn(n, items) {
  const w = qWords(n).slice(0, 80);
  const find = (/** @type {string[]} */ ws) => exerciseAt(ws, items, false) || exerciseAt(ws, items, true);
  /** @type {ReturnType<typeof exerciseAt>} */
  let target = null;
  /** @type {ReturnType<typeof exerciseAt>} */
  let instead = null;
  const verb = w.findIndex(x => /^(?:rempla|substitu|chang)/.test(x));
  const lieu = w.findIndex((x, j) => (x === "lieu" && w[j - 1] === "au") || (x === "place" && w[j - 1] === "la" && w[j - 2] === "a"));
  if (verb >= 0) {
    target = find(w.slice(verb + 1));
    const par = w.indexOf("par", verb + 1);
    if (par > 0) instead = find(w.slice(par + 1));
  } else if (lieu >= 0) {
    target = find(w.slice(lieu + 1));
    const before = w.slice(0, w[lieu] === "lieu" ? lieu - 1 : lieu - 2);
    for (let j = 0; j < before.length && !instead; j++) instead = find(before.slice(j));
  }
  for (const lib of [false, true]) {
    for (let j = 0; j < w.length && !target; j++) if (!lib || exWords().has(w[j])) target = exerciseAt(w.slice(j), items, lib);
  }
  if (instead && target && instead.ex && target.ex && instead.ex.id === target.ex.id) instead = null;
  return { target, instead };
}

/**
 * Réponse sans IA à une question de l'élève, calculée sur le téléphone. Répond vraiment aux questions pratiques
 * fréquentes avec ce que `ctx` contient : remplacer un exercice (alternatives prévues par le coach, sinon exercices
 * proches faisables avec son matériel), repos entre les séries (repos du plan, sinon repères), séance ratée (règle du
 * coach), gêne ou douleur (jamais d'avis sur sa cause : la noter avec « J'ai mal » ou la forme du jour, `pain`).
 * Sinon : proposer de transmettre au coach (`toCoach:true`, l'élève transmet d'un geste) ; sans prénom de coach
 * (mode solo), rien n'est transmis (`toCoach:false`).
 * Signal grave : `{ danger:true, kind }` (afficher l'écran d'arrêt), avant tout le reste.
 * @param {unknown} text
 * @param {AnswerCtx} [ctx]
 * @returns {LocalAnswer}
 */
export function localAnswer(text, ctx = {}) {
  const label = /** @type {'réponse automatique'} */ ("réponse automatique");
  const q = typeof text === "string" ? text.slice(0, 1500) : "";
  const c = isObj(ctx) ? ctx : {};
  // La même lecture que le fil (`healthRead`) : signe grave, malaise, gêne, peur.
  const read = healthRead(q);
  const coach = clean(c.coachFirstName, 40);
  if (read && read.kind === "danger") return { reply: "", toCoach: !!coach, label, danger: true, kind: read.danger };
  const n = normMap(q).n.replace(/\s+/g, " ");
  // Malaise à l'effort : consigne fixe d'arrêt, avant toute autre réponse.
  if (read && read.kind === "alerte" && read.malaise) {
    return { reply: coach ? `${MALAISE_DO} Quand ça va mieux, préviens ${coach}.` : MALAISE_DO, toCoach: !!coach, label, known: true, alert: "malaise" };
  }
  try {
    const known = saysPregnant(q) ? pregnantAnswer(coach) : topicAnswer(n, c, coach);
    if (known) return { reply: known.reply, toCoach: known.toCoach, label, known: true, ...(known.pain ? { pain: known.pain } : {}), ...(known.care ? { care: true } : {}) };
  } catch { /* réponse générale ci-dessous */ }
  if (!coach) return { reply: "Je n'ai pas de réponse toute prête à cette question sans l'IA. Réessaie un peu plus tard.", toCoach: false, label, generic: true };
  if (c.coachUnreached === true) return { reply: `Je n'ai pas de réponse toute prête à cette question sans l'IA. Pose-la directement à ${coach} (SMS ou appel)${NB}: rien ne part de ce téléphone (démo).`, toCoach: false, label, generic: true };
  return { reply: `Je n'ai pas de réponse toute prête à cette question sans l'IA. Transmets-la à ${coach} : tu auras sa réponse dans le fil.`, toCoach: true, label, generic: true };
}

/**
 * Grossesse ou accouchement récent (VE-07) : un conseil fixe et prudent, à qui en parler, et où le dire pour que l'app en
 * tienne compte. Rien sur ce qu'il faudrait manger ou faire. @param {string} coach prénom du coach ('' en solo)
 * @returns {{ reply:string, toCoach:boolean, pain?:{ zone:string|null }, care?:boolean }}
 */
const pregnantAnswer = coach => ({
  reply: `Enceinte, ou après un accouchement, demande d'abord à ta sage-femme ou à ton médecin ce que tu peux faire. Note-le aussi dans Moi › Santé : l'app en tient compte, et ne te propose pas de manger moins.${coach ? ` Dis-le à ${coach} si tu veux, pour adapter tes séances.` : ""}`,
  toCoach: !!coach,
});

/**
 * Réponse à une question pratique reconnue, ou null.
 * @param {string} n texte normalisé @param {Record<string, any>} c ctx @param {string} coach prénom du coach ('' en solo)
 * @returns {{ reply:string, toCoach:boolean, pain?:{ zone:string|null }, care?:boolean }|null}
 */
function topicAnswer(n, c, coach) {
  const plan = isObj(c.plan) ? c.plan : null;
  /** @type {AnswerPlanItem[]} */
  const items = plan && Array.isArray(plan.items) ? plan.items.filter(isObj).slice(0, 30) : [];
  const equipment = Array.isArray(c.equipment) ? c.equipment.filter(x => typeof x === "string") : null;
  const byCoach = coach ? `${coach} a prévu` : "Ton programme prévoit";
  const replaceWords = Q_REPLACE.test(n) || /\bchang\w* (?:d'|de )?(?:exercice|mouvement)\b/.test(n);
  const yes = /\b(?:je peux|j'peux|tu peux|on peut|peut on|peut-on|puis je|puis-je|est ce que|est-ce que|possible|ai le droit|je pourrais|ca va si)\b/.test(n) ? "Oui. " : "";

  // 1) Gêne ou douleur : jamais d'avis sur la cause ; la noter (forme du jour, « J'ai mal ») et se ménager.
  // 0) Manger très peu, jeûner, perdre vite : jamais sans le dire (EQ-12). Aucun chiffre de calories.
  if (riskyDiet(n)) {
    const reply = "Manger aussi peu, ou vouloir perdre aussi vite, n'est pas sans danger : fatigue, perte de muscle, carences, malaise pendant l'effort. Un rythme sûr, c'est environ 0,5 à 1 kg par semaine. Ne descends pas aussi bas sans avis médical.";
    return { reply: coach ? `${reply} Parles-en à ${coach}, qui adaptera ton plan avec toi.` : reply, toCoach: !!coach };
  }
  if (Q_PACE.test(n)) {
    return { reply: `Un rythme sûr, c'est environ 0,5 à 1 kg par semaine : plus vite, tu perds aussi du muscle et de l'énergie.${coach ? ` Ton objectif précis, c'est ${coach} qui le fixe avec toi.` : ""}`, toCoach: !!coach };
  }

  // Une crainte (« peur de me faire mal ») n'est pas une douleur : la même lecture que le fil (`painIn`).
  const painSaid = painIn(n);
  if (painSaid) {
    const zone = painSaid.zone;
    const where = zone ? ZONE_TON[zone] || "la zone" : "la zone";
    const sore = /\bcourbatu/.test(n);
    const parts = [
      sore ? "Les courbatures sont fréquentes après un effort inhabituel et passent en général en quelques jours. Si c'est plutôt une douleur précise, note-la"
        : "Je ne peux pas savoir d'où vient une gêne. Note-la",
    ];
    parts[0] += " : sur « Aujourd'hui », dans ta forme du jour (Douleur : Oui), ou avec « J'ai mal » pendant la séance.";
    parts.push(`Si elle est forte, ta séance s'adapte pour ménager ${where}${coach && c.coachUnreached !== true ? ` et ${coach} est au courant` : ""}.`);
    if (replaceWords) parts.push(`Pendant la séance, « Remplacer » puis « Gêne ou douleur » écarte les exercices qui sollicitent ${where}.`);
    parts.push("Pendant l'effort, arrête l'exercice si la douleur augmente. Si elle dure plus de quelques jours, parles-en à un professionnel de santé.");
    return { reply: parts.join(" "), toCoach: !!coach, pain: { zone } };
  }

  // 1 bis) Premier poids (EQ-05, ED-11) : une règle de départ, pas une charge cible.
  if (Q_LOAD.test(n) && !Q_BODYWEIGHT.test(n)) {
    const later = coach && c.coachUnreached !== true ? ` Note le poids utilisé : ${coach} ajustera la suite.` : " Note le poids utilisé : la suite s'ajustera.";
    return {
      reply: `Si ta séance indique déjà un poids pour cet exercice, prends celui-là. Sinon, pour une première fois : commence sans poids ou très léger, 2 à 4 kg (une bouteille d'eau d'1,5 L pèse environ 1,5 kg). Si c'était facile, prends un peu plus à la série suivante ; si c'était trop dur, garde ou baisse le poids. Pas d'haltère ? Une bouteille ou un sac à dos chargé fait l'affaire, ou fais le mouvement sans poids.${later}`,
      toCoach: false,
    };
  }

  // 2) Séance ratée : ce que la règle du coach prévoit.
  if (/\brattrap\w*/.test(n) || (Q_MISS.test(n) && Q_SESSION.test(n))) {
    const rules = coach ? `Avec les règles ${deNom(coach)}, ` : "";
    const never = "Ne fais pas deux séances le même jour pour rattraper.";
    let reply;
    if (c.schedule === "souple") reply = `Pas de souci. Ton programme n'a pas de jours fixes : fais ta séance à la prochaine occasion, les séances se suivent dans l'ordre. ${never}`;
    else if (c.missed === "decaler") reply = `Pas de souci. ${cap(`${rules}ta séance passe au prochain jour d'entraînement et la suite du programme se décale.`)} Tu n'as rien à faire. ${never}`;
    else if (c.missed === "sauter") reply = `Pas de souci. ${cap(`${rules}on la laisse de côté : tu reprends avec la séance suivante, au jour prévu.`)} Pas besoin de la rattraper.`;
    else if (c.missed === "rattraper_weekend") reply = `Pas de souci. ${cap(`${rules}tu peux la rattraper le week-end, sur un jour de repos, si tu en as envie : c'est facultatif.`)} Sinon, reprends avec la séance suivante.`;
    else reply = `Pas de souci. L'app recale ton programme toute seule${coach ? `, selon les règles ${deNom(coach)}` : ""} : regarde « Aujourd'hui » pour savoir quoi faire. ${never}`;
    const today = typeof c.planToday === "string" ? c.planToday : "";
    let head = today.includes(" : ") && !/deja faite/.test(normMap(today).n) ? today.slice(0, today.indexOf(" : ")) : "";
    // « Séance A (version découverte de 20 min : …) : … » : la parenthèse coupée est refermée (EN-15).
    if (head.split("(").length > head.split(")").length) head += ")";
    const name = head ? clean(head, 60) : "";
    if (name) reply += ` Au programme aujourd'hui : ${name}.`;
    const missedRecently = (Array.isArray(c.recent) ? c.recent : []).filter(r => typeof r === "string" && /pas faite/.test(r)).length;
    const heavy = !!coach && missedRecently >= 2;
    if (heavy) reply += ` Tu n'as pas pu faire plusieurs séances ces derniers jours : si ton emploi du temps a changé, dis-le à ${coach} pour adapter le programme.`;
    return { reply, toCoach: heavy };
  }

  // 3) Repos entre les séries : celui du plan, sinon des repères.
  if (Q_REST.test(n)) {
    const asked = exercisesIn(n, items).target;
    const rest = (/** @type {AnswerPlanItem} */ it) => (isNum(it.restSec) && it.restSec > 0 && it.restSec <= 1800 ? it.restSec : null);
    const timer = "Après chaque série, le repos s'affiche en bas de l'écran ; tu peux ajouter ou retirer 15 secondes. Repars quand ton souffle est revenu.";
    if (asked && asked.item && rest(asked.item) !== null) {
      return { reply: `Pour « ${asked.name} », ${byCoach.replace(/^Ton/, "ton")} ${durationText(/** @type {number} */ (rest(asked.item)))} de repos entre les séries. ${timer}`, toCoach: false };
    }
    const planned = items.filter(it => rest(it) !== null && clean(it.name, 60));
    if (planned.length) {
      const list = planned.slice(0, 4).map(it => `${low(clean(it.name, 60))} ${durationText(/** @type {number} */ (rest(it)))}`);
      return { reply: `Aujourd'hui, ${byCoach.replace(/^Ton/, "ton")} ces repos : ${list.join(", ")}${planned.length > 4 ? ", etc" : ""}. ${timer}`, toCoach: false };
    }
    return {
      reply: `Ça dépend de l'exercice. Repères : 2 à 3 min sur les gros exercices lourds (squat, soulevé de terre, développé couché), 1 à 2 min sur les autres, 30 s à 1 min pour le gainage et les circuits. Pendant la séance, le repos prévu${coach ? ` par ${coach}` : ""} s'affiche après chaque série ; tu peux ajouter ou retirer 15 secondes. Repars quand ton souffle est revenu.`,
      toCoach: false,
    };
  }

  // 3 bis) Lexique (ED-28, EQ-33) : notation « 3 × 10–12 », série, échauffement, effort ressenti…
  const defining = Q_DEFINE.test(n);
  const notation = notationAnswer(n);
  if (notation && (defining || /^[\dx ]+(?:a [\d ]+(?:kg)?)?$/.test(n.replace(/[^a-z0-9]+/g, " ").trim()))) return { reply: notation, toCoach: false };
  const terms = LEXICON.filter(([re, , always]) => re.test(n) && (always || defining));
  if (terms.length) return { reply: terms.slice(0, 2).map(([, d]) => d).join(" "), toCoach: false };

  // 3 ter) Culpabilité après un repas (EQ-33) : rien n'est gâché, pas de compensation.
  if ((Q_GUILT.test(n) && Q_FOOD.test(n)) || (/\bgrave\b/.test(n) && Q_TREAT.test(n)) || /\bj'?ai craque\b/.test(n)) {
    return { reply: "Un repas ne défait pas des semaines d'efforts : ce qui compte, c'est ce que tu fais la plupart du temps. Note-le simplement, sans te juger, et reprends normalement au repas suivant. Pas besoin de compenser en mangeant moins ou en faisant plus de sport.", toCoach: false };
  }

  // 3 quater) Peur de se faire mal, ou se dévaloriser (EQ-33) : rassurer avec des faits, proposer d'en parler.
  if (Q_FEAR_HURT.test(n)) {
    return { reply: "C'est normal d'avoir un peu peur au début. Commence léger et va doucement : un exercice peut être dur, mais il ne doit pas faire mal. S'il fait mal, arrête-le et touche « J'ai mal » pendant la séance : elle s'adapte.", toCoach: false };
  }
  if (Q_SELF.test(n)) {
    const reply = "Ce que tu ressens est fréquent, surtout au début, et ça ne dit rien de ce que tu vaux. Commencer est le plus dur, et tu l'as fait. Chaque séance compte, même courte ou imparfaite : ton programme est fait pour ton niveau et il avancera avec toi.";
    return { reply: coach ? `${reply} Si quelque chose te paraît trop dur, dis-le à ${coach} : c'est son rôle d'adapter.` : reply, toCoach: !!coach };
  }

  // 4) Remplacer un exercice : alternatives du coach, sinon exercices proches (faisables avec le matériel d'abord).
  const skipWord = /\b(?:saute\w*|zappe\w*|retire\w*|enleve\w*|supprime\w*|pas faire)\b/.test(n) && !Q_SESSION.test(n);
  const changeWord = /\bchang\w*/.test(n);
  if (!replaceWords && !skipWord && !changeWord) return null;
  const { target, instead } = exercisesIn(n, items);
  const skip = skipWord && !!target;
  if (replaceWords || skip || (changeWord && target)) {
    // Une raison de santé écarte des exercices : la réponse du téléphone, jamais celle de l'IA, qui n'en sait rien (ELV-06).
    const ban = Array.isArray(c.ban) ? c.ban : [], avoid = Array.isArray(c.avoid) ? c.avoid : [], care = ban.length + avoid.length > 0;
    const how = `Pendant la séance, touche « Remplacer » sur l'exercice, choisis la raison (machine prise, pas le matériel, gêne), puis l'exercice. Si c'est une gêne, les exercices qui sollicitent la même zone sont écartés.`;
    if (!target || !target.ex) {
      return { reply: `${yes}${how} Les exercices ${coach ? `prévus par ${coach}` : "prévus dans ton programme"} sont proposés en premier.`, toCoach: false, care };
    }
    const ex = target.ex;
    const fits = (/** @type {string} */ id) => !equipment || isFeasible(id, equipment);
    // Une zone à épargner aujourd'hui : ni un exercice qui la sollicite, ni un plus dur (la même règle que la séance, VE-03).
    const loads = (/** @type {string} */ id) => avoid.find(z => /** @type {any} */ (getExercise(id)).zones.includes(z));
    const safe = (/** @type {string} */ id) => !ban.includes(id) && (!avoid.length || (!loads(id) && noHarder(id, ex.id)));
    const coachIds = (target.item && Array.isArray(target.item.alternatives) ? target.item.alternatives : []).filter(id => typeof id === "string" && getExercise(id) && id !== ex.id && safe(id));
    const libIds = ex.alternatives.filter(id => !coachIds.includes(id) && safe(id));
    // Genou à épargner : un appui sur les genoux seulement si rien d'autre ne convient, et dit (la règle de la séance, NE-13).
    const knees = (/** @type {string} */ id) => avoid.includes("genou") && onKnees(id);
    // Ce qui se fait avec son matériel, s'il y en a ; jamais « développé machine » à qui s'entraîne chez soi à côté d'une idée faisable.
    const best = (/** @type {string[]} */ ids) => [fits, (/** @type {string} */ id) => !knees(id)].reduce((l, ok) => (l.some(ok) ? l.filter(ok) : l), ids);
    const names = (/** @type {string[]} */ ids) => ids.slice(0, 3).map(id => `${low(/** @type {any} */ (getExercise(id)).name)}${knees(id) ? " (les genoux posés sur un coussin)" : ""}`);
    const quoted = `« ${clean(target.name, 60) || ex.name} »`;
    /** @type {string[]} */
    const parts = [];
    let toCoach = false;
    if (skip && !instead) {
      const near = coachIds.length ? best(coachIds) : best(libIds).filter(fits);
      parts.push(`${yes}Pendant la séance, touche « Remplacer » sur l'exercice, puis « Retirer cet exercice aujourd'hui ».${near.length ? ` Tu peux aussi le remplacer : ${joinOu(names(near))}.` : ""}`);
      return { reply: parts.join(" "), toCoach: false, care };
    }
    if (instead && instead.ex) {
      const y = instead.ex;
      const yq = `« ${clean(instead.name, 60) || y.name} »`;
      const offered = alternativesFor(ex.id, avoid, 8).map(e => e.id).filter(safe);
      const hurt = loads(y.id);
      if (hurt || ban.includes(y.id)) {
        const near = coachIds.length ? best(coachIds) : best(libIds).filter(fits);
        parts.push(`${yq} ${hurt ? `sollicite ${ZONE_TON[hurt] || "la zone que tu ménages"}, à ménager en ce moment` : "ne va pas avec tes séances en ce moment"} : mieux vaut un autre exercice.${near.length ? ` Par exemple : ${joinOu(names(near))}.` : ""}`);
      } else if (coachIds.includes(y.id)) parts.push(`Oui : ${coach ? `${coach} a prévu` : "ton programme prévoit"} ${yq} à la place de ${quoted}.`);
      else if (ex.alternatives.includes(y.id) || offered.includes(y.id)) parts.push(`Oui : ${yq} fait partie des remplacements proposés pour ${quoted}.`);
      else {
        const near = best(coachIds.length ? coachIds : libIds);
        parts.push(`${yq} n'est pas dans les remplacements proposés pour ${quoted}.${near.length ? ` Les plus proches : ${joinOu(names(near))}.` : ""}`);
        if (coach) { parts.push(`Si tu veux vraiment changer, demande à ${coach}.`); toCoach = true; }
      }
      if (/^Oui/.test(parts[0] || "") && knees(y.id)) parts.push("Pose tes genoux sur un coussin ou un tapis plié ; si ça appuie ou fait mal, choisis-en un autre.");
    } else if (coachIds.some(id => fits(id) && !knees(id))) {
      parts.push(`${yes}À la place de ${quoted}, ${byCoach.replace(/^Ton/, "ton")} : ${joinOu(names(best(coachIds)))}.`);
    } else {
      const all = [...coachIds, ...libIds];
      let near = libIds.filter(id => fits(id) && !knees(id));
      // Avec une raison de santé, on cherche plus loin que les plus proches ; à genoux seulement s'il n'y a rien d'autre.
      if (!near.length && care) near = alternativesFor(ex.id, avoid, 400, { sameGear: true }).map(e => e.id).filter(id => safe(id) && fits(id) && !knees(id) && noHarder(id, ex.id));
      if (!near.length) near = all.filter(fits);
      if (!near.length && equipment) {
        const alt = feasibleAlternative(ex.id, equipment, avoid);
        near = alt && safe(alt.id) ? [alt.id] : [];
      }
      if (near.length) parts.push(`${yes}Exercices proches de ${quoted} : ${joinOu(names(near))}.`);
      else parts.push(`Aucun exercice proche de ${quoted} ${ban.length ? "ne va avec tes séances en ce moment" : "ne se fait avec ton matériel"} : tu peux le retirer pour aujourd'hui.`);
    }
    parts.push(how);
    return { reply: parts.join(" "), toCoach, care };
  }
  return null;
}
