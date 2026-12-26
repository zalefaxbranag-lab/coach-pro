// @ts-check
/**
 * Replis locaux, sans réseau ni IA : l'app reste utile hors ligne ou quand l'IA est coupée.
 * Chaque résultat porte un libellé honnête à afficher (« analyse locale », « résumé automatique », « modèle »,
 * « exemple », « réponse automatique »). Prudence d'abord : mieux vaut ne rien reconnaître que se tromper.
 * Aucune fonction ne lève d'erreur.
 */
import { detectDanger, unhum, tidy, elide, apostrophes } from "./safety.js";
import { healthRead, painIn, strongPain, cantStep, bellyAche, careAlert, careSaid, MALAISE_DO, DOUBT_DO, STEP_DO, BELLY_DO, HEAD_DO } from "./health-read.js";
import { ACCIDENT_SESSION } from "./accident-read.js";
import { headaches, readPains, sortPains, unsurePains, betterPains, painWords, splitText, negated, SIDE, LATER, CIRC } from "./pains.js";
import { tidied } from "./tidy.js";
import { spoken, splice, wordValue, numOf, NUM, KILO } from "./spoken.js";
import { ladders } from "./ladder-read.js";
import { cutClauses, cutMeals, cutMoves } from "./run-on.js";
import { hintsIn, comingDay, crampsIn, reasonsIn, HINT_WHY, wantsMore, feltEffort, talkOf } from "./hints.js";
import { CHORES, sportOf, gymTime } from "./sports.js";
import { readNights, halfNight } from "./nights.js";
import { readWeighIns, bareWeight } from "./weigh-read.js";
import { readTape, TAPE_WORDS } from "./tape-read.js";
import { allHabits, habitGoal, habitSaid, habitWords, readCounts, readWalk, saidPlain } from "./habit-read.js";
import { validateActions, zoneAu, durationText, ACTION_BOUNDS } from "./actions.js";
import { EXERCISES, exerciseByName, exerciseSaid, getExercise, isFeasible, feasibleAlternative, alternativesFor, onKnees } from "../domain/exercises.js";
import { noHarder } from "../domain/effort.js";
import { plainOf } from "../domain/beginner.js";
import { parseMeal } from "../domain/nutrition.js";
import { sameMealAs } from "../domain/meal-same.js";
import { ZONE_IDS } from "../domain/zones.js";
import { asksPregnancy, pregnancyRead } from "./pregnancy-read.js";
import { faqAnswer, CAREFUL, EARLY, OVER_PAIN } from "./faq.js";
import { MOVES } from "./faq-fears.js";
import { sayWords, wordUsed, wordFor, wordsAsked } from "./define.js";
import { isHello, redress, plainAsk, topicsOf } from "./faq-read.js";
import { heavyAnswer } from "./heavy-answers.js";
import { strangers } from "./faq-words.js";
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

/** Un emoji, un drapeau. */
const PICTURE = /^[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]$/u;
/** Ce qui se fond dans le caractère d'avant : accent décomposé, teinte ou variante d'un emoji, liant invisible. */
const BLENDED = /[\u0300-\u036f\ufe00-\ufe0f\u200b-\u200d\u20e3\u{1F3FB}-\u{1F3FF}]/gu;
/**
 * Texte normalisé (minuscules, sans accents) avec, pour chaque caractère, sa position dans le texte d'origine.
 * @param {string} text
 */
function normMap(text) {
  let n = "";
  /** @type {number[]} */
  const map = [];
  let i = 0;
  // « 1️⃣ squat » : une puce, pas un chiffre.
  for (const ch of text.replace(/[\d#*]\ufe0f?\u20e3/g, m => ",".padEnd(m.length, " "))) {
    let t = ch.toLowerCase();
    if (t === "œ") t = "oe";
    else if (t === "æ") t = "ae";
    else if (t === "×" || t === "*") t = "x";
    else if (t === "’" || t === "`" || t === "´") t = "'";
    else if (PICTURE.test(t)) t = ","; // un emoji : une pause, jamais un mot
    t = t.normalize("NFD").replace(BLENDED, "");
    if (t && t !== "\n" && /^\s+$/.test(t)) t = " ";
    for (let k = 0; k < t.length; k++) {
      n += t[k];
      map.push(i);
    }
    i += ch.length;
  }
  map.push(i);
  return { n, map };
}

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
  "voila", "bref", "donc", "alors", "euh", "heu", "ben", "bah", "merci", "bonjour", "salut", "coucou", "rien", "desole", "desolee",
]);
/** Ce qui reste d'une phrase déjà lue (« … et sinon mais bon », « … hier vers ») : rien à montrer dans « Pas compris ». */
const LEFT = new Set(["joue", "cours", "match", "partie", "que", "quand", "meme", "genre", "vers", "hier", "franchement", "quoi", "sinon", "mais", "cause", "parce", "car",
  "peu", "pres", "presque", "apres-midi", "aprem", "cet", "pris", "tabata", "eue", "suis", "pour", "etais", "etait", "note", "noter", "dis", "moi", "peine", "seulement", "juste",
  "j'etais", "c'etait", "trop", "sauf", "commence", "commencer", "debute", "attaque", "enchaine", "finir", "fini", "terminer", "termine", "echauffement", "echauffements", "echauffee", "echauffe"]);

/**
 * Prescription lue dans un groupe de mots (« 4 x 8 a 60 », « 3 series de 12 », « 3 fois 45 secondes », « 5 km »).
 * « 22 kilos 5 » : 22,5 kg si les répétitions sont dites (ici, ou avant : `counted`) ; sinon 22 kg pour 5 répétitions, et `dec`
 * garde 22,5 pour la suite de la phrase (« … 22 kilos 5, 3 séries de 10 »).
 * @param {string[]} words @param {boolean} [counted] les répétitions ou la durée sont déjà connues
 */
function parsePrescription(words, counted = false) {
  const units = /^(?:series?|sets?|tours?|minutes?|min|mn|km|kilometres?|heures?|h)$/;
  const toks = words.map((w, i) => ((w === "un" || w === "une") && units.test(words[i + 1] || "") ? "1" : Number.isFinite(wordValue(w)) ? String(wordValue(w)) : w));
  let g = ` ${toks.join(" ")} `;
  /** `hear` : un chiffre entendu sans son unité (« vélo 45 »), que l'écran propose en minutes ou en kilomètres. @type {{sets?:number, reps?:number, kg?:number, sec?:number, m?:number, rir?:number, rpe?:number, feel?:string, dec?:number, hear?:number}} */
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
  /** « 22 kilos 5 » : le chiffre d'après, à placer une fois le reste lu. @type {number|undefined} */
  let tenth;
  g = g.replace(new RegExp(String.raw` (\d{1,3}) (${KILO}) (\d) (?!(?:x|fois|series?|sets?|tours?|reps?|repetitions?|rir|en reserve|${TIME}|${DIST}) )`), (_, kg, u, d) => { tenth = Number(d); return ` ${kg} ${u} `; });
  // « RPE 8 » (effort sur 10 d'une série) : lu avant tout, sinon le 8 deviendrait des répétitions.
  take(/ (?:a |au |avec un )?rpe (?:de )?(\d+(?:\.\d+)?) /, m => (p.rpe = Number(m[1])));
  // « Avec deux haltères de 8 » : 8 kg, jamais 2 ; « avec 2 haltères » tout court : aucune charge dite.
  const GEAR = "poids|halteres?|kettlebells?|charges?|gourdes?|bouteilles?";
  take(new RegExp(String.raw` (?:(?:(?:a|avec) )?(?:(?:une?|des|[12]|la|les?|mes) )?(?:${GEAR}) (?:(?:de|a) )?|a|avec|@|charge de) ?(\d+(?:\.\d+)?)(?: (?:kg|kilos?|kilogrammes?))?(?= )(?! (?:${TIME}|${DIST}|reps?|repetitions?|fois|series?|x|${GEAR}|disques?|elastiques?|bandes?|mains?|bras|jambes?|pieds?) )`), m => (p.kg = Number(m[1])));
  // Combien d'haltères : ni une charge, ni des répétitions.
  g = g.replace(new RegExp(String.raw` (?:avec )?(?:\d|une?|des) (?:${GEAR}|disques?|elastiques?|bandes?)(?= )(?! (?:(?:de|a) )?\d)`, "g"), "");
  if (p.kg === undefined) take(/ (\d+(?:\.\d+)?) (?:kg|kilos?|kilogrammes?) /, m => (p.kg = Number(m[1])));
  take(/ rir (\d+) | (\d+) (?:(?:reps?|repetitions?) )?en reserve /, m => (p.rir = Number(m[1] ?? m[2])));
  take(/ (?:tres |trop )?facile /, () => (p.feel = "facile"));
  take(/ (?:tres )?(?:dur|dure|difficile|galere) /, () => (p.feel = "dur"));
  take(/ (?:correct|correcte|ca va) /, () => (p.feel = "correct"));
  // « 3 fois 1 min 30 » : les séries d'abord, sinon il ne resterait que la durée.
  take(new RegExp(String.raw` (\d+) (?:x|fois|series? de|sets? de|tours? de|series?|sets?|tours?) (\d+) (?:minutes?|min|mn) (\d{1,2})(?: (?:secondes?|sec|s))? `), m => { p.sets = Number(m[1]); p.sec = Number(m[2]) * 60 + Number(m[3]); });
  if (p.sec === undefined) take(new RegExp(String.raw` (\d+) (?:minutes?|min|mn) (\d{1,2})(?: (?:secondes?|sec|s))? `), m => (p.sec = Number(m[1]) * 60 + Number(m[2])));
  // « 1 h 10 » (pas « à 18 h 30 », une heure de la journée).
  if (p.sec === undefined) take(/(?<! a) (\d{1,2}) (?:h|heures?) (\d{1,2})(?: (?:minutes?|min|mn))? /, m => (p.sec = Number(m[1]) * 3600 + Number(m[2]) * 60));
  take(new RegExp(String.raw` (\d+) (?:x|fois|series? de|series? d|sets? de|tours? de|series?|sets?|tours?) (\d+(?:\.\d+)?)(?: (${TIME}|${DIST}|reps?|repetitions?))? `), m => {
    p.sets = Number(m[1]);
    value(Number(m[2]), m[3]);
  });
  if (p.sets === undefined) take(/ (\d+) (?:series?|sets?|tours?) /, m => (p.sets = Number(m[1])));
  // « 30 secondes 3 fois », « 12 pompes 3 fois » : trois séries ; « squat 10 fois », tout seul : dix répétitions.
  if (p.sets === undefined && p.reps === undefined && p.m === undefined) {
    const m = g.match(/ (\d+) fois (?!\d)/);
    if (m && Number(m[1]) <= 20 && (counted || p.sec !== undefined || /\d/.test(g.replace(m[0], " ")))) { p.sets = Number(m[1]); g = g.replace(m[0], " "); }
  }
  if (p.reps === undefined && p.sec === undefined && p.m === undefined) {
    take(new RegExp(String.raw` (\d+(?:\.\d+)?)(?: (${TIME}|${DIST}|reps?|repetitions?|fois))? `), m => value(Number(m[1]), m[2] === "fois" ? undefined : m[2]));
  }
  if (tenth !== undefined && p.kg !== undefined && Number.isInteger(p.kg)) {
    const exact = p.kg + tenth / 10;
    if (counted || p.reps !== undefined || p.sec !== undefined || p.m !== undefined) p.kg = exact;
    else { p.reps = tenth; p.dec = exact; }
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

/** Le dernier exercice nommé dans ces mots (ceux du jour compris), avec ses mots ; null : aucun. @param {string} t @param {string[]} day @returns {string|null} */
function lastMove(t, day) {
  const ws = t.match(/[a-z][a-z'-]*|\d+/g) || [];
  for (let i = ws.length - 1; i >= 0; i--) {
    if (STOP.has(ws[i]) || /^\d/.test(ws[i])) continue;
    if (runVerb(ws[i], ws[i - 1] || "")) return "course";
    for (let len = Math.min(5, ws.length - i); len >= 1; len--) {
      const win = ws.slice(i, i + len), words = win.join(" ");
      if (STOP.has(win[len - 1]) || /^\d/.test(win[len - 1])) continue;
      if (day.some(d => d === words || (len === 1 && words.length >= 4 && d.split(" ")[0] === words)) || /^curls?$/.test(words) || sportOf(words)) return words;
      if (!win.some(w => NOT_EXERCISE.has(w)) && exerciseByName(words) && !foodFirst(words)) return words;
    }
  }
  return null;
}
/** Un exercice est-il nommé dans ces mots ? @param {string} t @param {string[]} day */
const namesMove = (t, day) => lastMove(t, day) !== null;

/** Combien de lettres prend l'exercice qui commence ce texte (« tractions à 60 » : 9) ; 0 : aucun. @param {string} t */
function moveAt(t) {
  const ws = [...t.slice(0, 80).matchAll(/[a-z][a-z'-]*|\d+|[^a-z\d' -]/g)];
  for (let len = Math.min(5, ws.length); len >= 1; len--) {
    const win = ws.slice(0, len), last = win[len - 1], words = win.map(m => m[0]).join(" ");
    if (win.some(m => !/^[a-z]/.test(m[0])) || STOP.has(win[0][0]) || STOP.has(last[0])) continue;
    if (exerciseByName(words) && !foodFirst(words)) return /** @type {number} */ (last.index) + last[0].length;
  }
  return 0;
}

/** @param {{sets?:number, reps?:number, kg?:number, sec?:number, m?:number, hear?:number}} p */
const hasNumbers = p => p.reps !== undefined || p.kg !== undefined || p.sec !== undefined || p.m !== undefined || p.sets !== undefined;

/**
 * Mots d'un morceau qui ne fait que compléter une série (« 3 séries de 8 », « à 80 kilos », « RPE 8 », « facile ») :
 * liaisons, unités de série, de charge, de durée et de distance, ressenti. Pas les heures (« à 18 h »), ni « séance »,
 * « repos », « pas », « eau » : ces morceaux-là parlent d'autre chose.
 */
const CONT_WORDS = new Set([
  "de", "d", "des", "du", "a", "au", "aux", "avec", "et", "puis", "ensuite", "apres", "encore", "aussi", "en", "par", "pour",
  "j", "j'ai", "jai", "ai", "fait", "faits", "fais", "refait", "c'etait", "c'est", "c", "est", "etait", "ca", "mais",
  "la", "le", "les", "l", "un", "une", "chaque", "chacune", "chacun", "fois", "x", "je", "mis", "mets", "poids",
  "serie", "series", "set", "sets", "rep", "reps", "repetition", "repetitions", "tour", "tours",
  "kg", "kilo", "kilos", "kilogramme", "kilogrammes", "charge", "haltere", "halteres", "kettlebell", "kettlebells",
  "seconde", "secondes", "sec", "s", "minute", "minutes", "min", "mn", "km", "kilometre", "kilometres", "metre", "metres", "m",
  "rpe", "rir", "reserve", "max", "maximum", "echec", "cote", "cotes", "jambe", "jambes", "bras", "main", "mains", "h", "heure", "heures",
  "facile", "dur", "dure", "difficile", "correct", "correcte", "tres", "trop", "assez", "plutot", "super", "bien", "galere", "ok",
]);

/**
 * Mots que la recherche tolérante rapprocherait de « course », mais qui parlent d'autre chose dans une dictée :
 * « au cours de », « en cours », « un cours de yoga », « les courses », « au courant », « le parcours ».
 */
const NOT_EXERCISE = new Set(["cours", "courses", "courant", "courante", "courants", "courantes", "parcours", "notation", "notations"]);

/**
 * La course dite avec le verbe (« j'ai couru », « je cours », « en courant ») : le mot vaut « course ».
 * @param {string} t mot normalisé @param {string} prev mot d'avant
 */
const runVerb = (t, prev) => /^(?:couru|courue|courus|courues)$/.test(t) || (t === "courant" && prev === "en") || (t === "cours" && prev === "je");
/** Unités devant lesquelles « un » ou « une » est un nombre (« une heure », « un km »). */
const ONE_UNIT = /^(?:heures?|h|minutes?|min|km|kilometres?|series?|tours?)$/;
/** Efforts continus, qui se notent en durée ou en distance (« course 30 minutes », « vélo 20 km »). */
const STEADY = new Set(["course", "marche", "marche-rapide", "marche-inclinee", "velo", "velo-air", "rameur", "elliptique", "ski-erg", "natation", "stepper"]);
/** Un exercice qui se tient (gainage, chaise, étirements) : un chiffre sans unité y compte des secondes. @param {string} id */
const held = id => getExercise(id)?.unit === "sec" && !STEADY.has(id) && !/^(?:mountain-climbers|jumping-jacks|jacks-sans-saut|high-knees|pogo|corde-a-sauter|battle-rope|course-fractionnee)$/.test(id);
/** Quarante fentes ou quarante montées sur banc, ça se fait : le chiffre y reste des répétitions. */
const LONG_SETS = /^(?:fentes-|split-squat|step-up|mollets-|kettlebell-swing|wall-ball|thruster)/;
/** « Sortie » d'un effort continu (« sortie vélo de 2h30 », « sortie à vélo », « longue sortie course ») : le mot fait partie de l'activité. */
const OUTING = new Set(["sortie", "sorties"]);
/** Une façon de s'entraîner : devant un exercice, elle dit comment il est fait. */
const FORMATS = new Set(["Tabata", "HIIT", "Circuit training", "Cardio", "CrossFit"]);
/** Ce qui peut précéder « sortie » (« grosse sortie », « longue sortie »). */
const OUTING_ADJ = new Set(["grosse", "longue", "belle", "courte", "grande", "jolie", "petite", "bonne"]);

/** Ce qui a fait mal, juste avant la douleur : « le squat m'a fait », « les fentes me font ». */
const BY_WHAT = /(?:^|\|) *((?:et |mais |puis )?(?:le |la |les |l'|ma |mon |mes |un |une |des |ca |cet? |cette )?[a-z' -]{0,50}(?:m'a |m'ont |me |m')(?:(?:un peu|beaucoup|encore|toujours|vraiment) )?(?:fait|fais|font|faisait|faisaient|a fait) ?)$/;
/** Rien n'a été compris : l'écran montre les mots, et quoi en faire. */
const NOT_UNDERSTOOD = "Je n'ai pas compris.";
/** Autour d'un nom d'exercice, sans le changer (« j'ai marché un peu », « pas fait de gainage »). */
const LOOSE = new Set(["peu", "beaucoup", "vite", "pas", "jamais", "pu", "que", "juste", "oublie", "oubliee", "zappe", "zappee", "saute", "sautee",
  "l'ai", "n'ai", "ne", "faite", "faites", "faire", "mais", "sauf", "excepte", "part", "toutes", "tous", "arrive", "n'arrive", "j'arrive", "arriverai", "j'arriverai", "reussi", "reussie", "reussis", "trop", "vraiment", "c'etait", "lourd", "lourde", "joue", "allee", "alle", "suis", "ete", "etais", "hier", "journee", "matinee", "soiree", "apres-midi",
  "commence", "commencer", "debute", "attaque", "enchaine", "finir", "fini", "terminer", "termine", "echauffement"]);
/** Dit fait (« j'ai fait mon gainage », « j'ai marché », « je suis allée courir »). */
const DONE_IT = /\b(?:fait|faite?s?|allee?|joue|danse|c'etait|refait|fini|finie|finir|terminer?|commencer?|debute|attaque|enchaine|marchee?|couru|courue|nage|pedale|rame)\b/;
/** « J'ai pas fait de gainage », « oublié le gainage » : rien à demander. */
const NOT_DONE = /\b(?:pas|jamais|aucune?|(?:oublie|rate|zappe|saute|loupe)e?s?|sans|sauf|excepte|a part)\b/;
/** « Ajouté 2 kg au », « augmente de 5 kilos sur la », « 5 kg de plus » : une différence, jamais la charge. */
const ADDED = /\b((?:(?:r?ajout|augment)\w*|(?:mont|grimp|progress)\w* de) (?:de |d'|encore |environ )*\d{1,2}(?:\.\d{1,2})? ?(?:kg|kilos?)\b(?: de plus)?|\d{1,2}(?:\.\d{1,2})? ?(?:kg|kilos?) (?:de|en) plus\b)(?: (?:au|aux|a la|a l'|(?:sur|pour) (?:le|la|les|l'))(?= ?[a-z]))?/g;
/** « 90 secondes de repos entre les séries », « repos 1 min 30 », « 2 minutes de pause ». */
const REST_SAID = /(?:(?:avec|et) )?(?:(?:\d{1,3}|une?|deux|trois|quatre|cinq) ?(?:s|sec|secondes?|min|mn|minutes?|')(?: ?\d{1,2}(?: ?(?:s|sec|secondes?|'')|(?!\d))?)? ?(?:de |d')?(?:repos|recup(?:eration)?s?|pauses?)|(?:repos|recup(?:eration)?|pause)(?: de|:| :)? ?(?:\d{1,3} ?(?:s|sec|secondes?|min|mn|minutes?|'{1,2})(?: ?\d{1,2}(?: ?(?:s|sec|secondes?|''))?)?|(?:[2-9][05]|1[0-9][05]|2[0-4]0|300)(?! ?(?:\d|[.,\/%x]|kg|kilos?|reps?|fois|series?|tours?|h\b|heures?|jours?|m\b|km))))(?![a-z\d])(?: (?:entre|apres) (?:les |chaque |deux |mes )?(?:series?|exercices?|tours?|mouvements?|fois))?/g;
/** Une heure de la journée : « à 18 h », « vers 18 h 30 ». */
const DAY_HOUR = /(?<![a-z'])(?:a|vers|vers les|des|avant|apres) (?:[5-9]|1\d|2[0-4]) ?(?:h|heures?)(?: ?[0-5]\d)?(?![a-z\d])/g;
const HOUR_ONLY = /^[\s'-]*(?:(?:et|donc|puis|la|le tout) )*(?:a|vers|vers les|des|avant|apres) (?:[5-9]|1\d|2[0-4]) ?(?:h|heures?)(?: ?[0-5]\d)? *$/;
/** Avec qui : « avec le chien », « avec ma sœur ». */
const WITH_WHOM = /^avec (?:le |la |les |mon |ma |mes |ton |une? |des |l')?(?:petite? |grande? |meilleure? )?(?:chiens?|chienne|copains?|copines?|amie?s?|potes?|mari|femme|homme|conjointe?|cheri|cherie|fille|filles|fils|soeurs?|freres?|mere|pere|maman|papa|mamie|papi|enfants?|petits|bebe|poussette|collegues?|voisine?|cousine?|groupe|club|famille|coach|prof)$/;
/** Compris, mais incomplet : l'écran pose la question. */
const NEEDS_MORE = "Compris, mais il me manque un détail.";
/** « Ce midi », « le soir » : un moment, qui ne suffit pas à lui seul, mais fait d'un aliment reconnu un repas. */
const MEAL_TIME = /\b(?:matin|midi|soir|brunch|apero)\b/;
const MEAL_CUE = /\b(?:mange|mangee|manger|repas|petit dej|petit-dej|petit dejeuner|petit-dejeuner|dejeuner|dejeune|diner|dine|gouter|collation|en-cas|encas|snack)\b/;
/** « Une pomme » n'est pas « une pompe », ni « une salade » une balade : un aliment dit d'un mot n'est jamais un exercice. @param {string} word */
const isFood = word => { const m = parseMeal(word); return !!m && m.items.length > 0 && !m.unknown.length; };
/** Un aliment qui ressemble à un exercice : « mollets » (des œufs), « bûche de chèvre » (le bûcheron à la poulie). @param {string} words */
const foodFirst = words => (!words.includes(" ") || !exerciseSaid(words)) && isFood(words);
/** « Ce midi, comme hier », « petit déj comme d'habitude » : un repas déjà noté, redit sans le nommer. @param {string} t */
const eatsAgain = t => (MEAL_CUE.test(t) || /\b(?:midi|soir)\b/.test(t)) && !!sameMealAs(t);
/** De quoi manger est-il dit dans ces mots ? @param {string} t */
const eats = t => { const m = parseMeal(t); return !!m && m.items.length > 0; };
/** Mots de remplissage autour d'un repas dicté : « alors ce midi du riz, voilà », « une pizza et c'est tout », « genre une pizza quoi ». */
const FILL_IN = /^\s*(?:(?:voil[àa]|alors|ben|bah|euh+|heu+|donc|bref|genre|du coup|en fait|et puis|bon(?=[\s,]+(?:ben|bah|alors|voil[àa]|donc|du coup|euh|j['’])))[\s,:]+)+/i;
const FILL_OUT = /(?:[\s,]+(?:(?:et|mais)\s+(?:puis\s+)?)?(?:voil[àa](?:\s+quoi)?|c['’]est\s+tout(?:\s+ce\s+que\s+j['’]ai\s+(?:mang[ée]|pris))?|quoi))+[\s.!]*$/i;
/** Le repas sans eux ; il ne reste rien : le texte tel quel. @param {string} s */
const plainMeal = s => s.replace(FILL_IN, "").replace(FILL_OUT, "").trim() || s;
/** « La pêche », « la patate » : une forme, pas un fruit. */
const IDIOM = /^(?:j'ai |jai )?(?:la|le) [a-z]+$/;
/** « J'ai fait », tout court. */
const JUST_DONE = /^(?:(?:et|puis|mais|apres|ensuite|aussi) )*(?:j'ai |jai |on a |ai )?(?:(?:bien|deja|enfin|aussi) )*(?:fait|reussi)$/;
/** « Gainage : pas fait », « les pompes, zappées » : dit juste après l'exercice. */
const SKIPPED = /^(?:(?:j'ai |jai |je n'ai |je les ai |je l'ai )?(?:pas (?:encore )?(?:pu )?(?:faite?s?|faire|reussie?s?)|zappee?s?|sautee?s?|oubliee?s?|ratee?s?|loupee?s?))$/;
/** « J'ai tout fait sauf le gainage » : le reste de la phrase parle de la séance. */
const EXCEPT = /\b(?:sauf|excepte|a part|mais pas)\b/;
/** « J'arrive pas à faire les pompes », « les pompes, trop dur » : l'exercice ne passe pas encore. */
const TOO_HARD = /\b(?:arrive(?:rai)? (?:pas|jamais|plus)|pas (?:du tout )?(?:reussi|reussie|capable)|trop (?:dure?s?|difficiles?|lourde?s?))\b/;
/** Le ressenti d'une série, dit après elle (« … et c'était dur »). */
const FEEL = /^(?:(?:et|c'etait|c'est|c etait|c est|mais|puis|ca a ete|j'ai trouve ca) )*(?:(?:tres|trop|assez|plutot|super|vraiment|bien|un peu) )*(facile|dur|dure|difficile|correct|correcte)$/;
/** @param {string} w */
const feelOf = w => (w === "facile" ? "facile" : /^correcte?$/.test(w) ? "correct" : "dur");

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
  const { n, map, ends } = tidied(normMap(t)), { s, buts } = sortPains(splitText(n));
  const allowed = Array.isArray(zones) && zones.length ? zones : ZONE_IDS;
  /** @type {{ zone: string, said: string }[]} */
  const out = [];
  for (const g of readPains(s)) {
    for (const p of g.items) {
      if (p.score !== undefined || p.gone || !allowed.includes(p.zone) || out.some(x => x.zone === p.zone)) continue;
      out.push({ zone: p.zone, said: clean(painWords(g, p, buts, (a, b) => (b > a ? unhum(t.slice(map[a], ends[b - 1])) : "")).replace(/^(?:et|puis|aussi)\s+/i, ""), 120) });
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
    const src = typeof text === "string" ? apostrophes(text.slice(0, 2000)) : "";
    const danger = detectDanger(src);
    if (danger) return { actions: [], reply: "", label, danger: true, kind: danger.kind };
    const c = isObj(ctx) ? /** @type {DicteeCtx} */ (ctx) : {};
    // Les nombres dits en plusieurs mots n'en font plus qu'un (« 22 kilos et demi », « trois quarts d'heure ») ; chaque caractère garde
    // sa place dans le texte de l'élève.
    const plan = c.session && Array.isArray(c.session.items) ? c.session.items.filter(i => isObj(i) && typeof i.name === "string") : [], day = plan.map(i => normMap(i.name).n);
    /** Combien de lettres prend l'exercice qui commence ce texte, ceux du jour compris (0 : aucun). @param {string} t */
    const at0 = t => Math.max(moveAt(t), ...day.filter(d => t.startsWith(d) && !/[a-z0-9]/.test(t[d.length] || "")).map(d => d.length));
    /** Ce que compte un chiffre dit avec le dernier exercice de ces mots (ladder-read.js). @param {string} t @returns {import("./ladder-read.js").Kind} */
    const kind = t => {
      const words = lastMove(t, day), k = words === null ? -1 : day.findIndex(d => d === words || d.split(" ")[0] === words), id = words === null ? "" : (k >= 0 && plan[k].exerciseId) || exerciseByName(words)?.id || "";
      if (!id) return "";
      return id === "natation" ? "nage" : STEADY.has(id) || id === "course-fractionnee" ? "endurance" : held(id) ? "tenue" : getExercise(id)?.load !== "charge" ? "" : LONG_SETS.test(id) ? "longue" : "charge";
    };
    /** Le dernier exercice de ces mots porte-t-il une charge ? Ni un sport, ni un effort continu, ni un exercice qui se tient. @param {string} t */
    const carries = t => { const words = lastMove(t, day); return words !== null && !sportOf(words) && !/^(?:endurance|nage|tenue)$/.test(kind(words)); };
    const coachName = normMap(clean(c.coachFirstName, 40)).n.replace(/[^a-z' -]/g, "").trim();
    const typed = tidied(normMap(src), coachName);
    const { n, map, ends } = ladders(spoken(splice(typed, headaches(typed.n))), { before: t => namesMove(t, day), at: at0, kind });
    // « R.P.E. 8 », « r p e 8 » → « rpe », à longueur égale (les positions restent celles du texte d'origine).
    let s = n.replace(/\br\.? ?p\.? ?e\.?(?= |\d|$)/g, m => "rpe".padEnd(m.length, " "))
      .replace(/(\d),(?=\d)/g, "$1.").replace(/[\n;!?]|\.(?!\d)|,|[+&](?= ?[a-z]| (?!\d{1,3}(?:\.\d{1,2})? ?(?:kg|kilos?)\b)\d)/g, "|");
    s = cutTalk(cutMeals(cutClauses(s, at0, t => !!talkOf(t) || eatsAgain(t)), eats));
    /** Les mots de l'élève, sans ses « euh ». */
    const orig = (/** @type {number} */ a, /** @type {number} */ b) => {
      const said = b > a ? src.slice(map[a], ends[Math.min(b, ends.length) - 1]) : "", bare = unhum(said);
      return bare.trim() ? bare : said;
    };
    let said = s;
    /** Rien n'a été lu juste avant ni juste après : le morceau est celui que l'élève a dit. */
    const entire = (/** @type {number} */ a, /** @type {number} */ b) => (a <= 0 || said[a - 1] === "|") && (b >= said.length || said[b] === "|");
    const blank = (/** @type {number} */ a, /** @type {number} */ b) => {
      s = s.slice(0, a) + "|".repeat(Math.max(0, b - a)) + s.slice(b);
    };
    /** @type {Record<string, any>[]} */
    const raw = [];
    /** @type {Record<string, any>} */
    const forme = {};
    /** Ce qui reste sans place, tel que dit : chaque morceau va dans « Pas compris ». @type {string[]} */
    const lost = [];
    /** Les mots dits, sans la ponctuation ni les « et », « puis » qui les tenaient au reste. */
    const words = (/** @type {number} */ a, /** @type {number} */ b) => clean(orig(a, b), 200).replace(/^(?:[\s,.;:!?…'’"«»()]|-(?!\d))+|[\s,.;:!?…'’"«»()-]+$/g, "")
      .replace(/^(?:(?:et|puis|ensuite|apr[eè]s|aussi|enfin|mais)\s+)+/i, "").replace(/(?:\s+(?:et|puis|ensuite|mais))+$/i, "");
    const lose = (/** @type {number} */ a, /** @type {number} */ b) => {
      const t = words(a, b);
      if (t && !lost.includes(t)) lost.push(t);
    };
    /** Compris, mais ça ne se note pas ici : l'écran dit où (ai/hints.js). @type {Rejected[]} */
    const hints = [];
    /** Où commence chacun, dans le texte. @type {Map<Rejected, number>} */
    const spots = new Map();
    /** @param {number} a @param {number} b @param {import("./hints.js").HintSaid} hint */
    const tell = (a, b, hint) => {
      const at = words(a, b) || clean(orig(a, b), 200);
      blank(a, b);
      if (hint.kind === "mesure" && !hint.tape && !hint.tour && hints.some(h => h.hint && h.hint.kind === "mesure" && !h.hint.tape)) return; // déjà demandé, avec son tour
      if (hint.kind === "comme" || !hints.some(h => h.hint && h.hint.kind === hint.kind && h.hint.zone === hint.zone && h.hint.habit === hint.habit && h.hint.exercise === hint.exercise && h.hint.tape === hint.tape && h.hint.tour === hint.tour)) {
        const h = { raw: { text: at }, why: HINT_WHY, hint };
        hints.push(h);
        spots.set(h, a);
      }
    };

    // 1. Message au coach : « dis à mon coach que… », « message pour le coach : … » (jusqu'à la fin de la phrase).
    const coachWords = `coach|coache|entraineur|entraineuse${coachName ? `|${coachName.replace(/[-]/g, "\\-")}` : ""}`;
    const noteRe = new RegExp(String.raw`\b(?:(?:dis|dites|previens|signale|explique|rappelle|demande)(?: lui)? (?:a|au) (?:mon |ma )?(?:${coachWords})|(?:message|note|mot) (?:pour|au|a) (?:mon |ma |le |la )?(?:${coachWords}))\b ?:? ?(?:que |qu'|qu |de |d')?([^|]*)`, "g");
    for (const m of [...s.matchAll(noteRe)]) {
      const start = /** @type {number} */ (m.index);
      const bodyStart = start + m[0].length - m[1].length;
      const body = clean(orig(bodyStart, start + m[0].length), 1000);
      if (body) raw.push({ type: "note_coach", text: cap(body) });
      blank(start, start + m[0].length);
    }

    // Mensurations : avant les douleurs (« tour de hanches ») et la pesée (« poids 68 tour de taille 82 »).
    const tape = readTape(s, c.dated === true);
    for (const x of tape.reads) { raw.push({ type: "mesure", zone: x.zone, cm: x.cm }); blank(x.start, x.end); }
    for (const x of tape.misses) tell(x.start, x.end, { kind: "mesure", ...(x.tape ? { tape: x.tape } : {}), ...(x.tour ? { tour: x.tour } : {}) });
    if (tape.reads.length) for (const m of [...s.matchAll(TAPE_WORDS)]) blank(/** @type {number} */ (m.index), /** @type {number} */ (m.index) + m[0].length);

    // 2. Douleurs : chaque zone dite, avec sa note sur 10 → forme.pain, avec les mots de l'élève (côté, circonstances) ; sans
    // note → message au coach. « Mal au genou droit en descendant les escaliers 6/10 » : une seule douleur, pas une série.
    const allowed = Array.isArray(c.zones) && c.zones.length ? c.zones : ZONE_IDS;
    // Ce qui ne fait pas ou plus mal est lu d'abord : « aucune douleur, sauf au dos 3 sur 10 » laisse la vraie douleur.
    const sorted = sortPains(s);
    s = sorted.s;
    /** Zones qui font mal, avec ou sans note. @type {Set<string>} */
    const hurts = new Set();
    for (const g of readPains(s)) {
      const mute = g.items.filter(p => p.score === undefined || !allowed.includes(p.zone));
      for (const p of g.items) {
        hurts.add(p.zone);
        if (mute.includes(p)) continue;
        raw.push({ type: "forme", pain: { zone: p.zone, score: p.score, note: clean(painWords(g, p, sorted.buts, orig), 200) } });
      }
      // Sans note : un message au coach, une fois pour la phrase (et l'aperçu propose de noter chaque zone, `painsToRate`).
      if (mute.length === g.items.length && !sorted.buts.includes(g.start)) {
        // « Le squat m'a fait mal au genou » : ce qui a fait mal fait partie du message.
        const by = BY_WHAT.exec(s.slice(0, g.start));
        if (by) { const from = g.start - by[1].length; raw.push({ type: "note_coach", text: `${cap(clean(orig(from, g.end), 200))}.` }); blank(from, g.start); }
        else raw.push({ type: "note_coach", text: `${cap(clean(orig(g.start, g.end), 200))}.` });
      }
      else for (const p of mute) raw.push({ type: "note_coach", text: `Mal ${zoneAu(p.zone)}.` });
      blank(g.start, g.end);
    }
    // « Je n'ai plus mal au genou » : note 0 pour cette zone. « Aucune douleur » : dans la forme du jour, si rien d'autre ne fait mal.
    let noPain = false;
    for (const g of sorted.gone) {
      if (!g.zones.length) noPain = true;
      for (const zone of g.zones) {
        if (hurts.has(zone) || raw.some(a => a.type === "forme" && a.pain && a.pain.zone === zone)) continue;
        if (allowed.includes(zone)) raw.push({ type: "forme", pain: { zone, score: 0, note: clean(orig(g.start, g.end), 200) } });
        else raw.push({ type: "note_coach", text: `${cap(clean(orig(g.start, g.end), 200))}.` });
      }
    }
    // « J'ai plus mal au genou », sans « ne » : partie, ou pire ? « Mon genou va mieux » : encore un peu, ou plus du tout ? À demander.
    for (const [kind, list] of /** @type {const} */ ([["plus_mal", unsurePains(s)], ["mieux", betterPains(s)]])) {
      for (const g of list) {
        if (hurts.has(g.zone) || raw.some(a => a.type === "forme" && a.pain && a.pain.zone === g.zone) || !allowed.includes(g.zone)) blank(g.start, g.end);
        else tell(g.start, g.end, { kind, zone: g.zone });
        hurts.add(g.zone);
      }
    }

    // « J'ai mes règles et mal au ventre » : ce mal de ventre est privé comme elles, jamais un message au coach.
    const own = hintsIn(s).find(h => h.kind === "regles");
    if (own) {
      const all = [own, ...crampsIn(s).filter(x => x.end <= own.start || x.start >= own.end)].sort((x, y) => x.start - y.start);
      const words = all.map(x => orig(x.start, x.end)).reduce((t, x) => `${t}${/^(?:et|avec|donc) /i.test(x) ? " " : ", "}${x}`);
      for (const x of all.filter(x => x !== own)) blank(x.start, x.end);
      tell(own.start, own.end, { kind: "regles" });
      /** @type {{ text: string }} */ (hints[hints.length - 1].raw).text = clean(words, 200);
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
      noPain = false;
    }
    if (noPain && !hurts.size) forme.noPain = true;

    // 3. Pesée.
    for (const x of readWeighIns(s, words => !!exerciseByName(words) && carries(words), c.dated === true)) {
      if (x.ask) { tell(x.start, x.end, { kind: "poids", kg: x.kg }); continue; }
      raw.push({ type: "poids", kg: x.kg });
      blank(x.start, x.end);
    }

    const habits = (Array.isArray(c.habits) ? c.habits.filter(isObj) : []).filter(h => typeof h.id === "string").map(h => {
      const lbl = normMap(clean(h.label || h.id, 80)).n, never = /^[^a-z0-9]*(?:pas|zero|sans|aucune?|eviter|evite|stop|moins|jamais|ni|limiter|arreter)\b/.test(lbl);
      return { id: h.id, label: clean(h.label || h.id, 80), lbl, never, goal: never ? null : habitGoal(lbl), words: habitWords(lbl) };
    });
    /** Habitudes déjà réglées ici : leur mot ne suffit plus à les cocher. @type {Set<string>} */
    const settled = new Set();
    // Une habitude niée, ou qui se tient en ne faisant pas (« pas mangé de légumes », « pas de sucre aujourd'hui ») : avant les repas
    // sautés, qui liraient « pas mangé ».
    for (const h of habits) {
      if (h.goal) continue;
      for (const frag of fragments(s)) {
        const said = habitSaid(h.words, frag.text);
        if (!said || (said.done && !h.words.not) || allHabits(frag.text)) continue;
        settled.add(h.id);
        raw.push({ type: "habitude", id: h.id, done: said.done });
        blank(frag.start, frag.start + said.end);
        break;
      }
    }

    // Ce qui se comprend sans se noter ici : ses règles, une séance pas faite, un repas sauté… (« Pas compris » serait faux).
    for (const h of hintsIn(s)) tell(h.start, h.end, { kind: h.kind, ...(h.kind === "seance_non" ? comingDay(s.slice(h.start, h.end)) : null) });
    const session = hints.find(h => h.hint && /^seance/.test(h.hint.kind));
    if (session) {
      for (const r of reasonsIn(s)) {
        const at = /** @type {{ text: string }} */ (session.raw);
        at.text = clean(`${at.text}, ${orig(r.start, r.end)}`, 200);
        blank(r.start, r.end);
      }
    }

    // 4. Sommeil et énergie (une seule action « forme »).
    // « Énergie 3 sur 5 », « sommeil 8/10 », « fatigue 7 sur 10 » : la même chose, sur les trois mots de l'app.
    for (const m of [...s.matchAll(new RegExp(String.raw`\b(?:(?:mon|ma|mes|le|la|niveau|qualite|note|de|du|d'|l'|cote) ?)*(energie|forme|forme du jour|forme generale|peche|fatigue|sommeil|nuit|dormi)(?: (?:a|de|est|est a|c'est|c'etait|j'ai|je mets|je dirais|environ)| ?:)* ?${NUM} ?(?:\/|sur) ?(3|5|10)(?!\d)`, "g"))]) {
      const v = numOf(m[2]) / Number(m[3]), up = v < 0.5 ? 1 : v < 0.67 ? 2 : 3, at = /** @type {number} */ (m.index);
      if (!Number.isFinite(v) || v < 0 || v > 1) continue;
      if (/^(?:sommeil|nuit|dormi)$/.test(m[1])) forme.sleep = forme.sleep ?? up;
      else forme.energy = forme.energy ?? (m[1] === "fatigue" ? (v >= 0.67 ? 1 : v > 0.33 ? 2 : 3) : up);
      blank(at, at + m[0].length);
    }
    // Heures de sommeil : seul le nombre est effacé (« mal dormi 5 h » garde « mal dormi » pour la règle suivante).
    const night = readNights(s);
    if (night) {
      forme.sleepH = night.h;
      for (const [a, b] of night.spans) blank(a, b);
    }
    // « Couchée à minuit » : sans l'heure du lever, la durée manque ; avec la nuit déjà dite, rien à ajouter.
    for (let half = halfNight(s); half; half = halfNight(s)) {
      const at = half.index, end = at + half[0].length;
      if (night) blank(at, end); else tell(at, end, { kind: "coucher" });
    }
    // « Moral 8/10 », « stress 4 sur 5 » : l'app ne les note pas chaque jour, mais ça se dit.
    for (const m of [...s.matchAll(new RegExp(String.raw`\b(?:(?:mon|ma|le|la|niveau|cote|de|du) ?)*(moral|humeur|motivation|stress)(?: (?:a|de|est|est a|c'est|c'etait|environ)| ?:)* ?${NUM} ?(?:\/|sur) ?(3|5|10)(?!\d)`, "g"))]) {
      const v = numOf(m[2]) / Number(m[3]), at = /** @type {number} */ (m.index);
      if (v >= 0 && v <= 1) tell(at, at + m[0].length, { kind: (m[1] === "stress" ? v < 0.5 : v >= 0.67) ? "joie" : "moral" });
    }
    const formeRules = /** @type {[RegExp, (m:RegExpMatchArray)=>void, boolean][]} */ ([
      [/\b(?:mal dormi|pas (?:tres |super |vraiment )?(?:bien |beaucoup |assez |trop )?dormi|peu dormi|presque pas dormi|nuit (?:blanche|courte|difficile|agitee|pourrie|nulle|horrible|compliquee|hachee)|mauvaise nuit|insomnies?|dormi (?:tres |super |vraiment )?mal|pas (?:pu )?(?:ferme|fermer) l'oeil(?: de la nuit)?|nuit (?:affreuse|catastrophique|de merde|mouvementee)|reveillee? (?:plusieurs|plein de|\d{1,2}|toute la|toutes les|sans arret|souvent)(?: (?:fois|heures?|nuit|minutes?))?(?: (?:cette|dans la|par|la) nuit)?)\b/g, () => (forme.sleep = 1), true],
      [/\b(?:mauvais sommeil|(?:sommeil|nuit) ?(?:(?:est|etait|a ete|c'etait|:) )*(?:tres |plutot |assez |vraiment |super |trop )*(?:mauvaise?|nulle?|pourrie?|horrible|agitee?|hachee?|difficile|catastrophique|affreu(?:x|se)|perturbee?|compliquee?|mal|pas (?:bonne?|bien|top|terrible|ouf|fou|folle|super|genial|geniale)))\b/g, () => (forme.sleep = forme.sleep ?? 1), false],
      [/\b(?:(?:sommeil|nuit) ?(?:(?:est|etait|a ete|c'etait|:) )*(?:plutot |assez )?(?:moyen(?:ne)?|correcte?|bof|normale?|ok|passable|mitigee?|pas (?:trop |si )?mal)|nuit moyenne|moyennement dormi|dormi moyen(?:nement)?|nuit (?:correcte|bof|normale)|dormi normalement)\b/g, () => (forme.sleep = forme.sleep ?? 2), false],
      [/\b(?:(?:tres |super )?bon sommeil|(?:sommeil|nuit) ?(?:(?:est|etait|a ete|c'etait|:) )*(?:tres |plutot |super |vraiment |assez )*(?:bonne?|bien|super|top|au top|parfaite?|excellente?|nickel|genial|geniale|profonde?|reparat(?:eur|rice)|tranquille|calme)|(?:tres |super |vraiment |plutot )?bien dormi|(?:tres )?bonne nuit|super nuit|nuit (?:complete|reparatrice|parfaite)|dormi comme une? (?:bebe|loir|masse|souche|marmotte|pierre|enfant))\b/g, () => (forme.sleep = forme.sleep ?? 3), false],
      // « Pas du tout fatiguée » : en forme ; « pas trop fatiguée » : entre les deux ; « plus fatiguée que d'habitude » : à plat.
      [/\b(?:pas du tout fatiguee?|pas fatiguee? du tout|zero fatigue|aucune fatigue|pas de fatigue)\b/g, () => (forme.energy = forme.energy ?? 3), false],
      [/\bplus fatiguee? (?:que? |qu')(?:d'habitude|hier|la derniere fois|d'ordinaire|ces derniers jours)?/g, () => (forme.energy = forme.energy ?? 1), false],
      [/\b(?:manque d'energie|(?:mauvaise|faible|petite) energie|energie ?(?:(?:est|etait|a ete|c'etait|:) )*(?:tres |plutot |assez |vraiment |super |trop )*(?:faible|basse|nulle|mauvaise|en berne|pas (?:bonne|haute|top|terrible|ouf|folle|geniale)))\b/g, () => (forme.energy = forme.energy ?? 1), false],
      [/\b(?:(?:bonne|super|grosse|belle) energie|beaucoup d'energie|energie ?(?:(?:est|etait|a ete|c'etait|:) )*(?:tres |plutot |super |vraiment |assez )*(?:bonne|haute|elevee|au top|top|super|parfaite|nickel|bien|excellente|geniale|a fond|au max))\b/g, () => (forme.energy = forme.energy ?? 3), false],
      [/\b(?:energie ?(?:(?:est|etait|a ete|c'etait|:) )*(?:plutot |assez )?(?:moyenne|correcte|bof|normale|ok|passable|mitigee|pas (?:trop |si )?mal)|moyennement en forme|un peu fatiguee?|legerement fatiguee?|forme moyenne|pas (?:trop |tres |si |plus que ca )?fatiguee?(?! [a-z]*\bdu tout))\b/g, () => (forme.energy = forme.energy ?? 2), false],
      [/\b(?:pas (?:trop |tres |vraiment |super )?en forme|pas la forme|pas la peche|crevee?s?|epuisee?s?|fatiguee?s?|naze|nase|vannee?|lessivee?|claquee?|videe|rincee?|extenuee?|ereintee?|ko|hs|a plat|a bout|morte? de fatigue|pas d'energie|sans energie|zero energie|aucune energie|energie (?:basse|a zero|a plat))\b/g, () => (forme.energy = forme.energy ?? 1), true],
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
    const doneRe = /\b(?:(?:j'ai |jai )?(?:fini|termine|boucle|valide)(?: toute?)?(?: ma| la| mon| cette)? (?:seance|entrainement|training|sortie)(?: du jour)?|(?:j'ai |jai )?(?:(?:bien|deja|enfin) )?fait (?:toute? )?(?:ma |la |mon |l'|cette )(?:seance|entrainement|training)(?: [a-f](?! ?\d))?(?: du jour| complete| entiere| en entier| de muscu| de sport)?|(?:seance|entrainement|training)(?: [a-f](?! ?\d))?(?: du jour)? (?:finie?|terminee?|bouclee?|faite|validee?|dans la boite))\b/g;
    const notDone = /\b(?:pas|jamais|rate|ratee|loupe|loupee|saute|sautee|zappe|zappee)\b[^|]{0,30}$/;
    // « Ma séance, je l'ai faite » : dit en deux temps ; « je l'ai pas faite » n'en est pas.
    const doneLater = /\b(?:(?:j'ai |jai |je n'ai )?(?:(?:loupe|rate|manque|saute|zappe)e?|pas (?:pu )?(?:faire|fait)) (?:ma |la |mon |l'))?(?:seance|entrainement|training)\b[^\d.;]{0,45}?\b(?:je l'ai|elle est|c'est) (?:(?:bien|enfin|finalement|quand meme|deja|toute?|du coup|ensuite) )*(?:(?:re)?faite?|finie?|terminee?|bouclee?|rattrapee?)\b/g;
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
      } else {
        // « Séance faite, c'était dur » : son effort, en mots. Le morceau juste après elle, en entier : plus loin, il parle d'une série.
        const from = Math.max(...done.map(m => /** @type {number} */ (m.index) + m[0].length)), next = fragments(s).find(f => f.start + f.text.length > from);
        const felt = next ? feltEffort(next.text) : null;
        if (next && felt !== null) { sf.rpe = felt; blank(next.start, next.start + next.text.length); }
      }
      raw.push(sf);
    }

    // Habitudes qui ont un but chiffré (« 8 000 pas », « Boire 1,5 L d'eau », « Dormir 7 h », « Marcher 30 min ») : cochées si le chiffre
    // dit l'atteint, jamais parce que le mot est là (« j'ai fait 5 000 pas » n'est pas « 8 000 pas : fait »). Avant les séries : « j'ai
    // marché 12 000 pas » n'en est pas une.
    const items = c.session && Array.isArray(c.session.items) ? c.session.items.filter(i => isObj(i) && typeof i.id === "string" && typeof i.name === "string") : [];
    const counted = (/** @type {string} */ kind) => habits.filter(h => h.goal && h.goal.kind === kind);
    /** Leurs lignes, après les séries. @type {Record<string, any>[]} */
    const ticks = [];
    /** @param {{ id: string }} h @param {boolean} done */
    const tick = (h, done) => { settled.add(h.id); ticks.push({ type: "habitude", id: h.id, done }); };
    const counts = readCounts(s);
    for (const kind of /** @type {const} */ (["pas", "eau"])) {
      const said = counts.filter(x => x.kind === kind), mine = counted(kind);
      if (!said.length) {
        const plain = saidPlain(s, kind);
        if (!plain) continue;
        if (mine.length) { for (const h of mine) tick(h, plain.done); blank(plain.start, plain.end); }
        else if (!habits.some(h => !h.never && (kind === "eau" ? /\b(?:eau|boire|hydrat)/ : /\bpas\b/).test(h.lbl))) tell(plain.start, plain.end, { kind: "compteur", count: kind });
        continue;
      }
      // L'eau s'additionne (« un litre ce matin, un litre ce soir ») ; les pas aussi, moment par moment ; sinon, le plus grand nombre dit.
      const yes = said.filter(x => !x.no), n = kind === "eau" || yes.every(x => x.part) ? yes.reduce((t, x) => t + x.n, 0) : Math.max(0, ...yes.map(x => x.n));
      const [first] = said;
      if (!mine.length) {
        const loose = habits.find(h => !h.never && (kind === "eau" ? /\b(?:eau|boire|hydrat)/ : /\bpas\b/).test(h.lbl));
        if (loose) { tick(loose, yes.length > 0); for (const x of said) blank(x.start, x.end); }
        else { for (const x of said.slice(1)) blank(x.start, x.end); tell(first.start, first.end, { kind: "compteur", count: kind, ...(yes.length ? { n } : {}) }); }
        continue;
      }
      const goal = Math.min(...mine.map(h => /** @type {{ goal: number }} */ (h.goal).goal));
      for (const h of mine) {
        settled.add(h.id);
        if (!yes.length) tick(h, false);
        else if (n >= /** @type {{ goal: number }} */ (h.goal).goal - 1e-9) tick(h, true);
      }
      for (const x of said.slice(1)) blank(x.start, x.end);
      if (yes.length && n < goal - 1e-9) tell(first.start, first.end, { kind: "objectif", count: kind, habit: mine[0].label, n: Math.round(n * 100) / 100, goal });
      else blank(first.start, first.end);
    }
    // La nuit dite : « Dormir 7 h » est faite à partir de sept heures ; en dessous, rien n'est coché (les heures sont dans la forme).
    for (const h of counted("sommeil")) { if (forme.sleepH !== undefined && forme.sleepH >= /** @type {{ goal: number }} */ (h.goal).goal - 0.05) tick(h, true); settled.add(h.id); }
    // La marche : son but atteint, l'habitude est faite (et sa série aussi, si la séance du jour en a une) ; sinon, une série de marche.
    const walkers = counted("marche");
    if (walkers.length) {
      const said = readWalk(s), min = said.filter(x => !x.no).reduce((t, x) => t + x.min, 0), inPlan = items.some(i => /\bmarche\b/.test(normMap(i.name).n));
      for (const h of walkers) {
        settled.add(h.id);
        if (said.length && min >= /** @type {{ goal: number }} */ (h.goal).goal) { tick(h, true); if (!inPlan) for (const x of said) blank(x.start, x.end); }
        else if (said.length && !min) { tick(h, false); for (const x of said) blank(x.start, x.end); }
        else if (!said.length) { const plain = saidPlain(s, "marche"); if (plain) { tick(h, plain.done); blank(plain.start, plain.end); } }
      }
    }

    // 6. Séries : un nom d'exercice (séance du jour ou bibliothèque) et des chiffres autour. La dictée du téléphone
    // coupe la phrase (« Squat, 80 kilos, 3 séries de 8. ») : un morceau fait seulement de chiffres et de mots de série
    // complète la série d'avant, ou l'exercice dit seul juste avant, sans jamais remplacer ce qui y est déjà.
    let unread = 0;
    const singular = (/** @type {string} */ w) => w.split(" ").map(t => t.replace(/(?:s|x)$/, "")).join(" ");
    const itemKeys = items.map(i => singular(normMap(i.name).n.replace(/[^a-z0-9' -]/g, " ").replace(/\s+/g, " ").trim()));
    const itemFor = (/** @type {string} */ words, /** @type {string|undefined} */ exId) => {
      const k = itemKeys.indexOf(singular(words));
      return k >= 0 ? items[k] : exId ? items.find(i => i.exerciseId === exId) : undefined;
    };
    /** « Tirage 35 kg » : le premier mot d'un seul exercice du jour suffit à le nommer. @param {string} word */
    const shortFor = word => {
      if (word.length < 4) return undefined;
      const hits = itemKeys.map((k, i) => ({ k, i })).filter(x => x.k.split(" ")[0] === singular(word));
      return hits.length && hits.every(x => x.k === hits[0].k) ? items[hits[0].i] : undefined;
    };
    // Le repos entre les séries n'est pas une durée d'effort, et l'app le chronomètre elle-même.
    // « J'ai ajouté 2 kg au squat », « 5 kg de plus » : ce qui a été ajouté, jamais la charge. Cité, et l'exercice reste à compléter.
    for (const m of [...s.matchAll(ADDED)]) {
      const a = /** @type {number} */ (m.index);
      lose(a, a + m[1].length);
      blank(a, a + m[0].length);
    }
    for (const m of [...s.matchAll(REST_SAID)]) blank(/** @type {number} */ (m.index), /** @type {number} */ (m.index) + m[0].length);
    // « Douleur 6/10 au squat », « mollets 3 sur 10 », « squat 4/10 » : une note sur dix n'est jamais des répétitions. « Squat 3/10 à 60 »,
    // « pompes 3/10, squat 4/12 » : là, ce sont ses séries.
    const slashes = /(?<![\d/.])\d{1,2} ?\/ ?(?!10(?!\d))\d{1,2}(?![\d/])/.test(s);
    for (const m of [...s.matchAll(/(?<![\d/.]|\d ?x ?)\d{1,2} ?(\/|sur) ?10(?![\d/.]| ?(?:x|kg|kilos?|fois|reps?|repetitions?|s|sec|min)\b)/g)]) {
      const at = /** @type {number} */ (m.index), end = at + m[0].length, from = s.lastIndexOf("|", at - 1) + 1, before = s.slice(from, at), after = s.slice(end).split("|")[0];
      const to = /^ (?:aux? |a la |a l'|sur (?:le |la |les |l'))/.exec(after);
      if (/\brpe\b/.test(before) || (m[1] === "/" && (slashes || /^ ?(?:(?:a|avec|@) ?)?\d/.test(after))) || !(to ? at0(after.slice(to[0].length)) : namesMove(before, day))) continue;
      // « Douleur 6/10 au squat » : la note, avec ce qu'elle note.
      const own = to && !/\d/.test(before) ? from + before.length - before.trimStart().length : at;
      unread++;
      lose(own, end);
      blank(own, end);
    }
    // « Tempo 3-1-1-0 », « tempo 3010 » ne se note pas : c'est dit, et jamais pris pour des répétitions.
    for (const m of [...s.matchAll(/\btempo (?:de |a )?(?:\d[\dx]\d[\dx]|\d(?: ?[-/ ] ?[\dx]){1,3})(?![\d.,-]| ?(?:x|fois|reps?|series?|kg|kilos?)\b)/g)]) { const at = /** @type {number} */ (m.index); unread++; lose(at, at + m[0].length); blank(at, at + m[0].length); }
    // « À 18 h squat 3 x 8 » : l'heure de la journée n'est pas une durée. « De 18 h à 19 h » en dit une : elle reste.
    for (const frag of fragments(s)) {
      if (!namesMove(frag.text, day)) continue;
      for (const m of frag.text.matchAll(DAY_HOUR)) {
        const at = /** @type {number} */ (m.index);
        if (!/\d ?(?:h|heures?)(?: ?\d\d)? $/.test(frag.text.slice(0, at)) && !/^ (?:a|jusqu'a) \d/.test(frag.text.slice(at + m[0].length))) blank(frag.start + at, frag.start + at + m[0].length);
      }
    }
    // « Il me reste la presse 3 x 12 », « il manque 2 exercices » : pas fait, donc rien à noter.
    for (const frag of fragments(s)) {
      const left = /^[\s'-]*(?:(?:et|mais|puis|donc|du coup|apres|la) )*il (?:m'en |me |m')?(?:reste|restait|manque|manquait)(?: (?:encore|plus que|que|juste))* /.exec(frag.text);
      if (!left || !(namesMove(frag.text.slice(left[0].length), day) || /\b(?:exercices?|exos?|series?|blocs?|tours?)\b/.test(frag.text))) continue;
      tell(frag.start, frag.start + frag.text.length, { kind: "seance_moitie" });
    }
    // « J'ai fait 3 exercices : squat, presse et fentes » : le 3 les compte, il n'est à aucun d'eux.
    for (const m of [...s.matchAll(/(?<![\d.,/])(?:(?:j'ai |jai |on a )?fait )?(?:que |juste |seulement )?\b(?:\d{1,2}|deux|trois|quatre|cinq|six) (?:petits? |gros )?(?:exercices?|exos?|mouvements?|machines?|ateliers?|activites?)(?: differente?s?)?\b ?:? ?/g)]) {
      const at = /** @type {number} */ (m.index), end = at + m[0].length;
      if (namesMove(s.slice(end), day)) blank(at, end);
    }

    /** @type {Map<string, { id: string, name: string }|undefined>} */
    const known = new Map();
    /** L'exercice de la bibliothèque, ou un autre sport sous son nom (sans identifiant : « Yoga »). */
    const exerciseOf = (/** @type {string} */ words) => {
      if (!known.has(words)) {
        const sport = sportOf(words), ex = sport ? undefined : exerciseByName(words);
        known.set(words, sport ? { id: "", name: sport } : ex && foodFirst(words) ? undefined : ex);
      }
      return known.get(words);
    };
    /** @type {Map<string, Set<string>>} */
    const vocab = new Map();
    /** Tous ces mots sont-ils à cet exercice (son nom, ses autres noms) ? @param {string} id @param {string} words */
    const covers = (id, words) => {
      if (!vocab.has(id)) { const e = getExercise(id); vocab.set(id, new Set(e ? singular(normMap([e.name, ...(e.aliases || [])].join(" ")).n.replace(/[^a-z0-9]+/g, " ")).split(" ") : [])); }
      return words.split(/[^a-z0-9']+/).every(w => !w || STOP.has(w) || /** @type {Set<string>} */ (vocab.get(id)).has(singular(w)));
    };
    /** @typedef {{t:string, a:number, b:number}} Tok */
    /** Les mots et les nombres d'un morceau, avec leur place. @param {{ text: string, start: number }} frag @returns {Tok[]} */
    const wordsOf = frag => [...frag.text.matchAll(/[a-z][a-z'-]*|\d+(?:\.\d+)?/g)].map(m => ({ t: m[0], a: frag.start + /** @type {number} */ (m.index), b: frag.start + /** @type {number} */ (m.index) + m[0].length }));
    const isName = (/** @type {Tok} */ w) => /^[a-z]/.test(w.t) && !Number.isFinite(wordValue(w.t)) && w.t.length >= 2;
    const isNumber = (/** @type {Tok} */ w) => /\d/.test(w.t) || Number.isFinite(wordValue(w.t));
    /** Morceau qui ne fait que compléter une série : des chiffres, et seulement des mots de série. @param {Tok[]} ws */
    const completes = ws => ws.some(isNumber) && ws.every(w => isNumber(w) || CONT_WORDS.has(w.t))
      // « à 18 h » : une heure de la journée, pas une durée.
      && !ws.some((w, k) => k >= 2 && /^(?:h|heures?)$/.test(w.t) && isNumber(ws[k - 1]) && ws[k - 2].t === "a");
    /** « 22 kilos 5 » dit avant ses répétitions : la charge exacte, pour la suite de la phrase. @type {WeakMap<object, number>} */
    const exact = new WeakMap();
    /** Prescription d'un groupe de mots ; « RPE 8 » devient 2 répétitions en réserve. @param {Tok[]} ws @param {boolean} [known] ses répétitions sont déjà dites */
    const prescriptionOf = (ws, known = false) => {
      const p = parsePrescription(ws.map(w => w.t), known);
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
      // « Squat 22 kilos 5, 3 séries de 10 » : le 5 était une décimale, pas cinq répétitions.
      const kg = exact.get(serie);
      if (kg !== undefined && p.kg === undefined && (p.reps !== undefined || p.sec !== undefined || p.m !== undefined)) {
        exact.delete(serie);
        serie.kg = kg;
        delete serie.reps;
      }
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
      while (a < b && (STOP.has(ws[a].t) || CONNECTORS.has(ws[a].t) || LOOSE.has(ws[a].t))) a++;
      while (b > a && (STOP.has(ws[b - 1].t) || CONNECTORS.has(ws[b - 1].t) || LOOSE.has(ws[b - 1].t))) b--;
      // « Sortie vélo », « longue sortie à vélo » : l'effort continu dit seul, sa durée suit (« Sortie vélo, 2 h 30. »).
      let o = a;
      while (o < b && (OUTING.has(ws[o].t) || OUTING_ADJ.has(ws[o].t) || STOP.has(ws[o].t))) o++;
      if (o > a && o < b && ws.slice(a, o).some(w => OUTING.has(w.t))) {
        const rest = exerciseOf(ws.slice(o, b).map(w => w.t).join(" "));
        if (rest && STEADY.has(rest.id)) a = o;
      }
      const core = ws.slice(a, b), at = { a: frag.start, b: frag.start + frag.text.length };
      // « Cours de yoga », « j'ai joué au tennis » : le sport, dit seul.
      const sport = core.length ? sportOf(core.map(w => w.t).join(" ").replace(/ avec .*$/, "")) : null;
      if (sport) return CHORES.has(sport) ? null : { name: sport, exId: undefined, itemId: undefined, sure: true, ...at };
      if (!core.length || core.length > 8 || !core.every(w => isName(w) || STOP.has(w.t)) || core.some(w => NOT_EXERCISE.has(w.t))) return null;
      const words = core.map(w => w.t).join(" ");
      const ex = exerciseOf(words);
      const item = itemFor(words, ex?.id);
      // « Vélo », tout court : rien d'autre dans le morceau.
      const sure = ws.every((w, k) => (k >= a && k < b) || STOP.has(w.t) || CONNECTORS.has(w.t));
      if (item) return { name: item.name, exId: item.exerciseId || ex?.id, itemId: item.id, sure, ...at };
      return ex ? { name: ex.name, exId: ex.id, itemId: undefined, sure, ...at } : null;
    };
    /** @type {Record<string, any>|null} */
    let prevSerie = null;
    /** @type {(NonNullable<ReturnType<typeof nameOnly>> & { feel?: string, rir?: number })|null} */
    let pending = null;
    /** Un exercice a été nommé : « je fais 80 kilos » parle de sa charge, pas d'une pesée. */
    let named = false;
    /** Ses répétitions, sa durée ou sa distance sont-elles dites ? @param {Record<string, any>|null} x */
    const told = x => !!x && !exact.has(x) && (x.reps !== undefined || x.sec !== undefined || x.m !== undefined);
    /**
     * Un chiffre sans unité prend le sens de l'exercice : « gainage 45 », des secondes ; « squat 80 », sa charge (dite après lui) ;
     * « vélo 45 », des minutes ou des kilomètres : à demander.
     * @param {string|undefined} id @param {ReturnType<typeof parsePrescription>} p @param {Tok[]} ws ses mots @param {boolean} after le chiffre est dit après l'exercice
     * @returns {ReturnType<typeof parsePrescription>}
     */
    const fit = (id, p, ws, after) => {
      // « Couru 10 en 50 minutes », « vélo 45 en 1 h 30 », « nagé 1000 en 30 min » : la distance, puis le temps.
      if (id && STEADY.has(id) && p.m === undefined && p.sets === undefined && p.kg === undefined) {
        const k = ws.findIndex((w, i) => isNumber(w) && ws[i + 1]?.t === "en" && !!ws[i + 2] && isNumber(ws[i + 2])), n = k < 0 ? 0 : numOf(ws[k].t);
        const time = k < 0 ? undefined : parsePrescription(ws.slice(k + 2).map(w => w.t)).sec, m = n >= 100 ? n : n * 1000;
        if (time !== undefined && m >= ACTION_BOUNDS.m[0] && m <= ACTION_BOUNDS.m[1]) { const { reps, ...rest } = p; return { ...rest, sec: time, m }; }
      }
      if (!id || p.reps === undefined || p.sec !== undefined || p.m !== undefined || p.dec !== undefined || ws.some(w => /^(?:reps?|repetitions?)$/.test(w.t))) return p;
      const { reps, ...rest } = p, digits = ws.filter(isNumber), said = digits.map(w => numOf(w.t)), move = getExercise(id), loaded = move?.load === "charge";
      const tail = said[said.length - 1];
      // « Fentes 2 x 8 kg » : deux haltères de huit, il manque combien de fois.
      if (p.sets === undefined && p.kg !== undefined && reps === 2 && said.length === 2 && /^(?:x|fois)$/.test(ws[ws.indexOf(digits[0]) + 1]?.t || "") && move?.equipment.some(q => /^(?:halteres|kettlebell)$/.test(q))) return rest;
      // « Hip thrust 3 x 12 80 » : sa charge, dite en dernier.
      if (after && loaded && p.sets !== undefined && p.kg === undefined && said.length === 3 && said[1] === reps && ws[ws.length - 1] === digits[2] && tail >= 20 && tail > reps && tail <= 400 && !STEADY.has(id)) return { ...p, kg: tail };
      // « Squat 3 10 », « squat trois dix soixante » : ses séries, ses répétitions, sa charge ; « gainage 3 30 » : des secondes.
      if (after && !STEADY.has(id) && p.kg === undefined && p.sets === undefined && said.length >= 2 && said.length <= 3 && ws.every(isNumber) && said[0] === reps && reps >= 2 && reps <= 8 && Number.isInteger(said[1]) && said[1] > reps - (said.length > 2 ? 8 : 0)) {
        const [n, r, kg] = said, w = kg === undefined ? {} : { kg };
        if (held(id)) { if (r >= 10 && kg === undefined) return { ...rest, sets: n, sec: r }; }
        else if (r <= 30 && (kg === undefined || (loaded && kg > r && kg >= 10))) return { ...rest, sets: n, reps: r, ...w };
      }
      // « Squat 10 60 » : dix répétitions à 60 ; « presse 100 12 3 », « 100 3 12 » : la charge d'abord. « 100 5 3 » : lequel est lequel ? À demander.
      if (after && loaded && p.kg === undefined && p.sets === undefined && ws.every(isNumber)) {
        if (said.length === 2 && reps <= 30 && said[1] >= 40) return { ...rest, reps, kg: said[1] };
        const low = Math.min(said[1], said[2]), high = Math.max(said[1], said[2]);
        if (said.length === 3 && reps >= 40 && high <= 30 && low <= 6 && (high === low || high >= 8)) return { ...rest, sets: low, reps: high, kg: reps };
      }
      if ((held(id) || id === "course-fractionnee") && reps >= 10 && reps <= 600) return { ...rest, sec: reps };
      // « Gainage 3 fois » : trois séries, il manque combien de temps.
      if (held(id) && p.sets === undefined && ws.some(w => w.t === "fois")) return { ...rest, sets: reps };
      // « Vélo 3 x 10 » : dix minutes ? L'écran le demande.
      if (STEADY.has(id) && p.sets !== undefined && p.kg === undefined) return { ...rest, hear: reps };
      if (p.sets !== undefined || p.kg !== undefined) return p;
      // « Vélo 45 » : minutes ou kilomètres ? L'écran propose les deux (« 3 fois cette semaine » n'est ni l'un ni l'autre).
      if (STEADY.has(id)) return ws.some(w => w.t === "fois") ? rest : { ...rest, hear: reps };
      if (!after || reps < 40 || !loaded) return p;
      if (LONG_SETS.test(id)) return p;
      // « Développé couché 60 8 » : la charge, puis les répétitions.
      return said.length === 2 && said[0] === reps && said[1] <= 30 ? { ...rest, kg: reps, reps: said[1] } : { ...rest, kg: reps };
    };
    /**
     * Un chiffre dit et sans place (« 5 x 5 à 60/65/70 » : le 65 et le 70) : montré dans « Pas compris », jamais perdu en silence.
     * @param {Record<string, any>} x la série @param {Tok[]} ws les mots qui l'ont remplie
     */
    const spare = (x, ws) => {
      const kg = x.kg ?? 0, sec = x.sec ?? 0, m = x.m ?? 0, dec = exact.get(x) ?? 0;
      const used = new Set([x.sets, x.reps, x.kg, x.rir, x.hear, 10 - (x.rir ?? 99), Math.floor(kg), Math.round((kg % 1) * 10), Math.round((kg % 1) * 100), Math.round((dec % 1) * 10),
        m, m / 1000, sec, sec / 60, Math.floor(sec / 60), sec % 60, sec / 3600, Math.floor(sec / 3600), (sec % 3600) / 60]);
      const word = (/** @type {number} */ k) => (ws[k] ? ws[k].t : "");
      /** « à 18 h 30 », « zone 2 », « 3 fois cette semaine », « RPE 9,5 » : ça ne se note pas, ou c'est déjà lu. */
      const idle = (/** @type {number} */ k) => /^(?:halteres?|kettlebells?|poids|gourdes?|bouteilles?|disques?|elastiques?|bandes?)$/.test(word(k + 1)) || (/^(?:h|heures?)$/.test(word(k + 1)) && /^(?:a|vers|des|de|entre|et)$/.test(word(k - 1))) || (/^(?:h|heures?)$/.test(word(k - 1)) && /^(?:a|vers|des|de|entre|et)$/.test(word(k - 3)))
        || (x.reps === undefined && x.kg !== undefined && /^(?:x|fois)$/.test(word(k + 1)) && Number(word(k + 2)) === x.kg) || word(k - 1) === "zone" || (word(k + 1) === "fois" && (STEADY.has(x.exerciseId) || /^(?:par|cette|dans)$/.test(word(k + 2)))) || (/^(?:rpe|de)$/.test(word(k - 1)) && x.rir !== undefined && Math.abs(10 - x.rir - Number(word(k))) < 1);
      const left = ws.filter((w, k) => /\d/.test(w.t) && !used.has(Number(w.t)) && !idle(k));
      if (!left.length) return;
      // « Tempo 3-1-1-0 », « niveau 8 » : avec son mot, un chiffre seul ne dirait rien.
      const before = ws[ws.indexOf(left[0]) - 1], own = before && isName(before) && !CONT_WORDS.has(before.t) && !STOP.has(before.t);
      unread++;
      lose((own ? before : left[0]).a, left[left.length - 1].b);
    };
    /** Range la prescription dans une série (et retient sa charge exacte). @param {Record<string, any>} head @param {ReturnType<typeof parsePrescription>} p @param {Tok[]} ws */
    const serieOf = (head, p, ws) => {
      const { dec, ...rest } = p, x = { ...head, ...rest };
      if (dec !== undefined) exact.set(x, dec);
      raw.push(x);
      spare(x, ws);
      return x;
    };
    /** Exercice dit fait, sans chiffres (« j'ai fait mon gainage ») : on demande combien, au lieu de « pas compris ». */
    const unsaid = () => {
      const t = pending ? s.slice(pending.a, pending.b) : "";
      // « J'ai fait mes étirements » : son habitude, qui se coche.
      if (!pending || habits.some(h => !settled.has(h.id) && habitSaid(h.words, t))) return;
      // « Comment on fait un hip thrust ? » : une question, pas un exercice fait.
      if (talkOf(t) === "question") return;
      if (TOO_HARD.test(t)) { tell(pending.a, pending.b, { kind: "trop_dur", exercise: pending.name }); return; }
      if (NOT_DONE.test(t)) {
        const but = EXCEPT.exec(t);
        if (but || /\b(?:pas|jamais|(?:oublie|rate|zappe|saute|loupe)e?s?)\b/.test(t)) tell(pending.a + (but ? but.index : 0), pending.b, { kind: "pas_fait", exercise: pending.name });
        return;
      }
      if (!DONE_IT.test(t) && !pending.sure) return;
      raw.push({ type: "serie", exercise: pending.name, ...(pending.itemId ? { itemId: pending.itemId } : {}), ...(pending.exId ? { exerciseId: pending.exId } : {}), ...(pending.feel ? { feel: pending.feel } : {}), ...(pending.rir !== undefined ? { rir: pending.rir } : {}) });
      blank(pending.a, pending.b);
    };
    /** Les mots d'un morceau, la course dite avec son verbe. @param {{ text: string, start: number }} frag */
    const tokensOf = frag => {
      const toks = wordsOf(frag);
      // « J'ai couru 5 km », « je cours 30 minutes », « 8 km en courant ».
      // « une heure », « d'une heure », « un km », « une série de 10 » : « un » compte pour 1 devant une unité.
      for (let k = 0; k < toks.length; k++) {
        if (runVerb(toks[k].t, k > 0 ? toks[k - 1].t : "")) toks[k] = { ...toks[k], t: "course" };
        else if (/^(?:d')?une?$/.test(toks[k].t) && ONE_UNIT.test(toks[k + 1]?.t || "")) toks[k] = { ...toks[k], t: "1" };
      }
      return toks;
    };
    /** Les exercices nommés dans un morceau, dans l'ordre. @param {Tok[]} toks @param {boolean} [all] même loin d'un chiffre */
    const anchorsOf = (toks, all = false) => {
      // Une série a toujours un chiffre : on ne cherche un exercice qu'à moins de 8 mots d'un nombre (plus rapide, plus sûr).
      const numeric = toks.map(isNumber);
      const nearNumber = (/** @type {number} */ i) => all || numeric.some((v, k) => v && Math.abs(k - i) <= 8);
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
          if (!win.every(w => isName(w) || STOP.has(w.t)) || STOP.has(win[0].t) || STOP.has(win[len - 1].t)) continue;
          const words = win.map(w => w.t).join(" ");
          // « Au cours de la séance » n'est pas une course ; « cours collectif » est un sport.
          if (win.some(w => NOT_EXERCISE.has(w.t)) && !sportOf(words)) continue;
          // « Trois marches », « avec Marc », « énergie basse » : ni la marche, ni la brasse.
          if (len === 1 && /^(?:marches|marc|basses?)$/.test(words)) continue;
          // « Squat avec un poids de 30 kilos » : une charge, pas « squat au poids du corps ».
          if (/\bpoids\b(?! (?:du|de) corps)/.test(words)) continue;
          let ex = exerciseOf(words), outing = false;
          // « Squat barre et squat guidé » : deux exercices, jamais le premier avec le nom du second.
          if (ex && ex.id && win.some(w => w.t === "et" || w.t === "puis") && !covers(ex.id, words)) continue;
          // « Curl » tout court : celui du jour s'il n'y en a qu'un, sinon les haltères.
          if (!ex && /^curls?$/.test(words) && !shortFor("curl") && !/^(?:leg|ischios?|nordic|jambes?|hamstrings?)$/.test(toks[i - 1]?.t || "")) ex = getExercise("curl-halteres");
          // « 2 œufs mollets », « 1 orange pressée » : le mot fait partie d'un aliment.
          if (ex && ex.id && len === 1 && ((i > 0 && isFood(`${toks[i - 1].t} ${words}`)) || (i + 1 < toks.length && isFood(`${words} ${toks[i + 1].t}`)))) continue;
          // « Longue sortie vélo » : la « sortie longue » (course) ne cache pas l'effort continu nommé ensuite.
          if (ex && (OUTING.has(win[0].t) || OUTING_ADJ.has(win[0].t))) {
            let o = 0;
            while (o < len && (OUTING.has(win[o].t) || OUTING_ADJ.has(win[o].t) || STOP.has(win[o].t))) o++;
            const named = o < len ? exerciseOf(win.slice(o).map(w => w.t).join(" ")) : null;
            if (named && STEADY.has(named.id)) { ex = named; outing = true; }
          }
          // « Rowing développé incliné » : deux exercices, pas le second avec un mot de trop.
          if (all && ex && ex.id && len > 1 && !outing && !covers(ex.id, words) && win.some((_, q) => { const own = q ? words.split(" ").slice(0, q).join(" ") : "", e = own ? exerciseOf(own) : null; return !!e && e.id !== ex?.id && covers(e.id, own); })) continue;
          const item = itemFor(words, ex?.id) || (!ex && len === 1 ? shortFor(words) : undefined);
          if (item) found = { i, j: i + len, name: item.name, exId: item.exerciseId || ex?.id, itemId: item.id };
          else if (ex) found = { i, j: i + len, name: ex.name, exId: ex.id };
        }
        if (found) {
          anchors.push(found);
          i = found.j;
        } else i++;
      }
      return anchors;
    };
    /** Un séparateur de plus, à la place d'une espace. @param {number} at */
    const split = at => { s = `${s.slice(0, at)}|${s.slice(at + 1)}`; said = `${said.slice(0, at)}|${said.slice(at + 1)}`; };
    // « J'ai fait du vélo et des pompes », « squat presse et fentes » : des exercices dits sans chiffre, un morceau chacun (une question chacun).
    // « Squat et presse 3 x 10 » : le chiffre est au dernier ; « squat 3 x 10 à 60 et des fentes » : il manque combien de fentes.
    for (const frag of fragments(s)) {
      const toks = tokensOf(frag), filler = (/** @type {string} */ t) => STOP.has(t) || CONNECTORS.has(t) || LOOSE.has(t) || LEFT.has(t) || t === "ni";
      if (toks.length < 2 || toks.length > 24 || talkOf(frag.text) === "question") continue;
      // « Tabata squat », « cardio vélo 20 min » : la façon de faire, puis l'exercice ; un seul des deux se note.
      const names = anchorsOf(toks, true).filter((x, k, all) => {
        if (!FORMATS.has(x.name) || all[k + 1]?.i !== x.j) return !k || (x.exId || x.name) !== (all[k - 1].exId || all[k - 1].name);
        blank(toks[x.i].a, toks[x.j - 1].b);
        return false;
      }), k1 = names.length - 1;
      if (k1 < 1) continue;
      const first = toks.findIndex(isNumber), plain = (/** @type {number} */ from, /** @type {number} */ to) => toks.slice(from, to).every((w, k) => filler(w.t) || names.some(x => from + k >= x.i && from + k < x.j));
      /** Où commence un nom, ses petits mots compris. @param {number} k */
      const start = k => { let at = names[k].i; while (at > names[k - 1].j && filler(toks[at - 1].t) && !(at > 1 && isNumber(toks[at - 2]) && !CONNECTORS.has(toks[at - 1].t))) at--; return at; };
      const mark = (/** @type {number} */ at) => { if (s[toks[at].a - 1] === " ") split(toks[at].a - 1); };
      if (first >= 0 && first < names[k1].j) {
        // Les exercices ajoutés à la fin, reliés par « et », « puis ».
        for (let k = k1; k > 0; k--) {
          const at = start(k);
          if (!plain(at, toks.length) || !toks.slice(0, at).some(isNumber) || (k === k1 && !toks.slice(at, names[k].i).some(w => CONNECTORS.has(w.t)))) break;
          mark(at);
        }
        // « Des squats, des pompes et 3 minutes de gainage » : ceux d'avant n'ont pas de chiffre.
        const head = names.filter(x => x.j <= first);
        if (head.length && head.length < names.length && CONNECTORS.has(toks[first - 1].t) && plain(0, first)) {
          mark(first - 1);
          for (let k = 1; k < head.length; k++) mark(start(k));
        }
        continue;
      }
      if (!plain(0, first < 0 ? toks.length : names[k1].j)) continue;
      // « Pas fait de squat ni de presse », « pas fait le squat et la presse » : aucun des deux.
      if (first < 0 && NOT_DONE.test(frag.text.slice(0, toks[names[0].i].a - frag.start)) && !/\b(?:mais|par contre|sinon|j'ai|jai|sauf|excepte|a part)\b/.test(frag.text.slice(toks[names[0].j - 1].b - frag.start))) {
        tell(frag.start, frag.start + frag.text.length, { kind: "pas_fait" });
        continue;
      }
      for (let k = 1; k <= k1; k++) mark(start(k));
    }
    // « 10 pompes 20 squats 30 secondes de gainage », sans virgule : chaque chiffre va à son exercice (ai/run-on.js).
    for (const frag of fragments(s)) {
      if (!/\d/.test(frag.text)) continue;
      const toks = tokensOf(frag);
      for (const k of cutMoves(toks.map(w => (isNumber(w) ? String(numOf(w.t)) : w.t)), anchorsOf(toks))) if (k > 0 && s[toks[k].a - 1] === " ") split(toks[k].a - 1);
    }
    for (const frag of fragments(s)) {
      // « squat 4x8 à 60, facile » : le ressenti seul dans le morceau suivant va à la série précédente.
      const feelOnly = frag.text.trim().match(FEEL);
      if (feelOnly && prevSerie && !prevSerie.feel) {
        prevSerie.feel = feelOf(feelOnly[1]);
        blank(frag.start, frag.start + frag.text.length);
        continue;
      }
      // « J'ai fait des pompes, c'était dur » : il manque encore combien, mais le ressenti est déjà dit.
      if (feelOnly && pending && !pending.feel && !TOO_HARD.test(frag.text) && !NOT_DONE.test(s.slice(pending.a, pending.b)) && (pending.sure || DONE_IT.test(s.slice(pending.a, pending.b)))) {
        pending = { ...pending, feel: feelOf(feelOnly[1]) };
        blank(frag.start, frag.start + frag.text.length);
        continue;
      }
      // « Gainage : pas fait » : la suite du même exercice.
      if (pending && SKIPPED.test(frag.text.trim())) {
        pending = { ...pending, b: frag.start + frag.text.length };
        continue;
      }
      const toks = tokensOf(frag);
      if (!toks.some(isNumber)) {
        prevSerie = null;
        unsaid();
        pending = nameOnly(toks, frag);
        named = named || !!pending;
        continue;
      }
      const anchors = anchorsOf(toks);
      if (!anchors.length) {
        // Des chiffres sans exercice : « 3 séries de 8 », « à 80 kilos », « RPE 8 » complètent la série d'avant, ou
        // donnent sa série à l'exercice dit seul juste avant (« Squat, 80 kilos… »). Sinon : pas compris.
        if (completes(toks)) {
          // « 8 fois 40 kg, 8 fois 42 kg » : une autre charge, donc une autre série ; ses « 8 fois » sont ses répétitions.
          const other = !!prevSerie && prevSerie.kg !== undefined && toks.some(w => /^(?:kg|kilos?|kilogrammes?)$/.test(w.t));
          const read = prescriptionOf(toks, told(prevSerie) && !other), p = fit(prevSerie ? prevSerie.exerciseId : pending?.exId, read, toks, true);
          if (prevSerie && complete(prevSerie, p)) {
            spare(prevSerie, toks);
            blank(frag.start, frag.start + frag.text.length);
            pending = null;
            continue;
          }
          // « Développé couché 8 fois 40 kg, 8 fois 42 kg 5 », « pompes 1 x 15, 1 x 12 » : les répétitions et la charge (ou les séries) redites,
          // une série de plus du même exercice.
          const again = (/** @type {'reps'|'sec'} */ k) => !!prevSerie && prevSerie[k] !== undefined && p[k] !== undefined && ((prevSerie.kg !== undefined && p.kg !== undefined) || (prevSerie.sets !== undefined && p.sets !== undefined));
          if (prevSerie && told(prevSerie) && (again("reps") || again("sec")) && p.dec === undefined) {
            // « Squat 3 x 10 à 60 et 1 x 8 » : la charge n'est pas redite, c'est la même.
            const { type, exercise, itemId, exerciseId, kg } = prevSerie;
            prevSerie = serieOf({ type, exercise, ...(itemId ? { itemId } : {}), ...(exerciseId ? { exerciseId } : {}), ...(kg !== undefined && p.kg === undefined ? { kg } : {}) }, p, toks);
            blank(frag.start, frag.start + frag.text.length);
            pending = null;
            continue;
          }
          if (!prevSerie && pending && hasNumbers(read)) {
            const P = pending;
            prevSerie = serieOf({ type: "serie", exercise: P.name, ...(P.itemId ? { itemId: P.itemId } : {}), ...(P.exId ? { exerciseId: P.exId } : {}) }, p, toks);
            blank(P.a, P.b);
            blank(frag.start, frag.start + frag.text.length);
            pending = null;
            continue;
          }
          // « Squat, c'était un 8 sur 10 » : son effort est dit, il manque encore combien.
          if (!prevSerie && pending && read.rir !== undefined && !hasNumbers(read)) {
            pending = { ...pending, rir: read.rir };
            blank(frag.start, frag.start + frag.text.length);
            continue;
          }
        }
        prevSerie = null;
        unsaid();
        pending = null;
        continue;
      }
      named = true;
      unsaid();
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
          if (completes(lead) && complete(before, prescriptionOf(lead, told(before)))) blank(lead[0].a, lead[lead.length - 1].b);
        }
        let to = A.j;
        while (to < nextStart && !CONNECTORS.has(toks[to].t)) to++;
        const beforeToks = toks.slice(from, A.i), afterToks = toks.slice(A.j, to);
        const p = prescriptionOf(beforeToks);
        // « 80 au squat, 3 x 8 », « 50 à la presse 10 reps » : un gros chiffre dit devant « au » est sa charge (« 60 aux pompes » : soixante).
        const n0 = beforeToks.findIndex(isNumber), weighed = afterToks.some((w, x) => /^(?:kg|kilos?|kilogrammes?)$/.test(w.t) || (/^(?:a|avec)$/.test(w.t) && !!afterToks[x + 1] && isNumber(afterToks[x + 1])));
        if (p.reps !== undefined && p.reps >= 30 && p.kg === undefined && p.sets === undefined && !weighed && n0 >= 0 && n0 < beforeToks.length - 1 && beforeToks.slice(n0 + 1).every(w => /^(?:a|la|l'|aux?)$/.test(w.t)) && getExercise(A.exId || "")?.load === "charge") {
          p.kg = p.reps;
          delete p.reps;
        }
        const ahead = p.reps !== undefined;
        const q = prescriptionOf(afterToks, told(p));
        for (const [key, v] of Object.entries(q)) if (/** @type {any} */ (p)[key] === undefined) /** @type {any} */ (p)[key] = v;
        cursor = to;
        if (!hasNumbers(p)) {
          // « 8/10 au squat » : l'effort de la série déjà dite, sinon il reste à dire combien.
          if (p.rir === undefined) continue;
          const same = raw.filter(a => a.type === "serie" && a.rir === undefined && (A.exId ? a.exerciseId === A.exId : a.exercise === A.name)).pop();
          if (same) { same.rir = p.rir; blank((beforeToks.find(w => w.t === "rpe") || toks[A.i]).a, (afterToks.length ? afterToks[afterToks.length - 1] : toks[A.j - 1]).b); continue; }
        }
        prevSerie = serieOf({ type: "serie", exercise: A.name, ...(A.itemId ? { itemId: A.itemId } : {}), ...(A.exId ? { exerciseId: A.exId } : {}) }, fit(A.exId, p, [...beforeToks, ...afterToks], !ahead), [...beforeToks, ...afterToks]);
        const first = beforeToks.find(w => isNumber(w) || w.t === "rpe") ?? toks[A.i];
        const last = afterToks.length ? afterToks[afterToks.length - 1] : toks[A.j - 1];
        // « Sortie vélo de 2h30 » : « sortie » fait partie d'un effort continu ; ailleurs, il reste « pas compris ».
        const fi = Math.max(0, toks.indexOf(first));
        blank(toks[A.exId && STEADY.has(A.exId) ? outingStart(toks, fi, from) : fi].a, last.b);
      }
      // « … à la presse avec 100 kilos et c'était dur » : le ressenti de cette série, dans la même phrase.
      const tail = toks.slice(cursor), felt = prevSerie && !prevSerie.feel && tail.length ? tail.map(w => w.t).join(" ").match(FEEL) : null;
      if (felt && prevSerie) { prevSerie.feel = feelOf(felt[1]); blank(tail[0].a, tail[tail.length - 1].b); }
    }

    unsaid();
    pending = null;

    // Un poids dit sans le mot (« je suis à 68 kilos », « 64,2 kg ce matin »), seulement si aucun exercice n'est nommé. « 68 kilos » tout
    // court : une pesée, ou une charge ? À préciser.
    // « Ce matin 64 kilos, squat 3 x 10 à 60 » : dite avec son moment, c'est sa pesée, même à côté d'une séance.
    const lifts = named || raw.some(a => a.type === "serie");
    const bare = raw.some(a => a.type === "poids") ? null : bareWeight(s, lifts ? { said, exercise: carries } : undefined);
    if (bare && bare.sure) { raw.push({ type: "poids", kg: bare.kg }); blank(bare.start, bare.end); }
    else if (bare) tell(bare.start, bare.end, { kind: "poids", kg: bare.kg });

    raw.push(...ticks);
    // « 1 h de yoga » : la durée se note, et l'habitude « Yoga » est tenue.
    for (const x of raw.filter(a => a.type === "serie" && typeof a.exercise === "string")) {
      const name = normMap(x.exercise).n;
      for (const h of habits) if (!settled.has(h.id) && !h.words.not && (x.reps || x.sec || x.m) && habitSaid({ ...h.words, n: 0 }, name)) { settled.add(h.id); raw.push({ type: "habitude", id: h.id, done: true }); }
    }
    // 7. Les autres habitudes : les mots de leur libellé (`habitSaid`), morceau par morceau ; « toutes mes habitudes » les coche toutes,
    // sauf celles que la phrase en retire.
    for (const frag of fragments(s)) {
      const all = allHabits(frag.text);
      if (!all) continue;
      const open = habits.filter(h => !settled.has(h.id)), but = open.filter(h => all.but && habitSaid(h.words, all.but));
      if (!open.length || (all.but && !but.length)) continue;
      for (const h of open) { settled.add(h.id); raw.push({ type: "habitude", id: h.id, done: !but.includes(h) }); }
      blank(frag.start, frag.start + frag.text.length);
    }
    for (const h of habits) {
      if (settled.has(h.id)) continue;
      for (const frag of fragments(s)) {
        const said = habitSaid(h.words, frag.text);
        if (!said) continue;
        raw.push({ type: "habitude", id: h.id, done: said.done });
        blank(frag.start, frag.start + said.end);
        break;
      }
    }

    // 8. Repas : un aliment reconnu (avec un mot de repas, ou une description sûre), sinon un repas annoncé.
    let leftover = 0;
    for (const frag of fragments(s)) {
      // « J'ai fini », « je suis allée à la salle », « j'ai peur », « c'est quoi un hip thrust ? » : compris, même sans le mot qu'il faut.
      // Le reste d'une ligne déjà lue n'ajoute rien à noter : « j'ai fait » devant ses séries, « marché 1 h | avec le chien ». « J'ai
      // fait », seul dans son morceau, parle de la séance.
      if ((WITH_WHOM.test(frag.text.trim()) || JUST_DONE.test(frag.text.trim())) && !entire(frag.start, frag.start + frag.text.length)) continue;
      // « Séance faite, à 18 h » : l'heure ne se note pas, elle n'est pas perdue non plus.
      if (HOUR_ONLY.test(frag.text) && raw.length) continue;
      const gym = gymTime(frag.text);
      if (gym) {
        // « 1 h de muscu » : la séance du jour si elle est à faire, sinon un effort en plus, avec sa durée.
        if (c.session) tell(frag.start, frag.start + frag.text.length, { kind: "seance_oui", due: true });
        else { raw.push({ type: "serie", exercise: "Musculation", sec: gym }); blank(frag.start, frag.start + frag.text.length); }
        continue;
      }
      // « Ce midi, comme hier » : l'écran retrouve ce repas ; « ce midi une quiche, ce soir pareil » : celui qui vient d'être dit.
      const alone = entire(frag.start, frag.start + frag.text.length) && !!sameMealAs(frag.text) && !eatsAgain(frag.text) && !raw.length;
      if (alone || eatsAgain(frag.text)) {
        const said = raw.filter(a => a.type === "repas"), meal = said[said.length - 1], nth = said.length + hints.filter(h => h.hint && h.hint.kind === "comme").length;
        tell(frag.start, frag.start + frag.text.length, { kind: "comme", ...(alone ? { alone: /** @type {const} */ (true) } : {}), ...(nth ? { nth } : {}) });
        if (meal) { const h = hints[hints.length - 1]; /** @type {any} */ (h.raw).meal = meal; }
        continue;
      }
      // « Bien dormi, comme d'habitude », « séance faite, comme hier » : le reste est lu, ces mots n'ajoutent rien.
      if (raw.length && sameMealAs(frag.text)) continue;
      // « Échauffement 10 minutes puis… » : la suite est lue, le petit mot reste.
      const talk = talkOf(frag.text.replace(/ (?:et|puis|ensuite|apres|avec|mais) *$/, "")) || (/^ *(?:(?:un|une|de|a|je mets|note) )*\d{1,2} ?(?:\/|sur) ?10 *$/.test(frag.text) && raw.some(a => a.type === "seance_faite" && a.rpe === undefined) ? "ressenti" : null);
      // « J'ai dormi 5 h » : sa durée est lue.
      if (talk === "coucher" && raw.some(a => a.type === "forme" && a.sleepH !== undefined)) continue;
      if (talk) {
        const sf = talk === "ressenti" && feltEffort(frag.text) !== null ? raw.find(a => a.type === "seance_faite" && a.rpe === undefined) : null;
        // « J'ai pas fait les pompes, trop dur » : la raison de l'exercice pas fait.
        const skipped = talk === "ressenti" && !sf && (feltEffort(frag.text) || 0) >= 8 ? hints.find(h => h.hint && h.hint.kind === "pas_fait" && h.hint.exercise) : null;
        if (sf) { sf.rpe = feltEffort(frag.text); blank(frag.start, frag.start + frag.text.length); }
        else if (skipped && skipped.hint) {
          const at = /** @type {{ text: string }} */ (skipped.raw);
          at.text = clean(`${at.text}, ${orig(frag.start, frag.start + frag.text.length).trim()}`, 200);
          skipped.hint = { ...skipped.hint, kind: "trop_dur" };
          blank(frag.start, frag.start + frag.text.length);
        } else tell(frag.start, frag.start + frag.text.length, { kind: talk, ...(talk === "seance_oui" && c.session ? { due: /** @type {const} */ (true) } : {}) });
        continue;
      }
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
      const text0 = plainMeal(clean(orig(frag.start, frag.start + frag.text.length), 300));
      const cue = MEAL_CUE.test(t);
      const meal = parseMeal(text0);
      // Le libellé garde les mots de l'élève (« Ce midi une pizza 4 fromages et un coca », P2-10), sans « j'ai mangé »
      // en tête ; les aliments reconnus ne servent qu'à l'estimation.
      const lbl = clean(text0.replace(/^\s*(?:(?:et|puis|ensuite|apr[eè]s|aussi|enfin)\s+)*(?:(?:j'ai|j’ai|on a|ai)\s+)?(?:mang[ée]|manger)\s*(?::\s*)?/i, "").replace(/^\s*(?:(?:et|puis)\s+)+/i, ""), 120);
      // « Une pizza », tout court : rien d'autre que de quoi manger.
      const plate = !!meal && !meal.unknown.length && entire(frag.start, frag.start + frag.text.length) && !IDIOM.test(t);
      if (meal && meal.items.length && meal.kcal > 0 && (cue || MEAL_TIME.test(t) || meal.confidence === "haute" || meal.items.length >= 2 || plate)) {
        raw.push({ type: "repas", label: lbl ? cap(lbl) : meal.label, ...(isNum(meal.kcal) ? { kcal: Math.round(meal.kcal) } : {}), ...(isNum(meal.protein) ? { protein: Math.round(meal.protein) } : {}) });
      } else if (cue) {
        if (lbl) raw.push({ type: "repas", label: cap(lbl) });
        else unknown();
      } else if (t.split(/\s+/).some(w => /\d/.test(w) || (w.length >= 3 && !STOP.has(w) && !LEFT.has(w)))) unknown();
    }

    // « J'ai fini, c'était trop dur » : le ressenti va avec la séance, s'il est temps de la noter.
    const over = hints.find(h => h.hint && h.hint.kind === "seance_oui" && h.hint.due), felt = over ? hints.find(h => h.hint && h.hint.kind === "ressenti") : undefined;
    if (over && over.hint && felt) {
      const words = [over, felt].sort((x, y) => (spots.get(x) || 0) - (spots.get(y) || 0)).map(h => String(/** @type {any} */ (h.raw).text).trim());
      over.hint = { ...over.hint, rpe: feltEffort(normMap(String(/** @type {any} */ (felt.raw).text)).n) || undefined };
      /** @type {{ text: string }} */ (over.raw).text = clean(words.join(/^(?:et|mais) /i.test(words[1]) ? " " : ", "), 200);
      hints.splice(hints.indexOf(felt), 1);
    }

    const { ok, rejected: refused } = validateActions(raw, c);
    // « Pas compris » : ce que le validateur refuse, puis chaque morceau resté sans place, tel que dit. Jamais « une
    // partie n'a pas été comprise » sans rien à montrer.
    /** @type {Rejected[]} */
    const rejected = [...refused, ...lost.map(text => ({ raw: { text }, why: "texte non reconnu" }))];
    if ((leftover > 0 || unread > 0) && !lost.length) rejected.push({ raw: {}, why: "texte non reconnu" });
    const short = refused.some(r => / : aucune répétition/.test(r.why)), partial = rejected.some(r => !/ : aucune répétition/.test(r.why));
    // Compris, sans se noter ici (« j'ai mes règles ») : ni « pas compris », ni « rien reconnu ».
    rejected.push(...hints.sort((x, y) => (spots.get(x) || 0) - (spots.get(y) || 0)));
    let reply = ok.length
      ? `J'ai reconnu ${plural(ok.length, "saisie")}${partial ? " ; une partie n'a pas été comprise" : short ? " ; il me manque un détail" : ""}. Vérifie avant de valider.`
      : hints.length && !partial ? (hints.some(h => h.hint && wantsMore(h.hint)) ? NEEDS_MORE : "Compris. Ça ne se note pas ici : voici quoi faire.")
        : NOT_UNDERSTOOD;
    // Une série dite sans répétitions ni durée (« squat 80 kilos ») : l'écran demande combien, au lieu de tout faire redire.
    if (!ok.length && short) reply = NEEDS_MORE;
    return { actions: ok, rejected, reply, label };
  } catch {
    return { actions: [], rejected: [], reply: NOT_UNDERSTOOD, label };
  }
}

/** Morceaux de texte entre les séparateurs « | ». @param {string} s */
function fragments(s) {
  /** @type {{text:string, start:number}[]} */
  const out = [];
  for (const m of s.matchAll(/[^|]+/g)) if (m[0].trim()) out.push({ text: m[0], start: /** @type {number} */ (m.index) });
  return out;
}

/** « … et c'est bon », « … et c'est tout » : la fin de la phrase, pas une séance. */
const THATS_ALL = /^ (?:et|mais|donc) (?:puis )?(?:c'est |ca |voila)[a-z' ]{0,12}$/;
/** « … et j'ai mangé une pizza » : la suite parle d'un repas. */
const THEN_ATE = /^ (?:et|mais|donc) (?:puis |ensuite |apres )?(?:j'ai |jai |on a )(?:bien |aussi |re)?(?:mange|bu|dine|dejeune|goute|grignote|craque|petit[- ]dejeune)/;
/**
 * « J'ai fini et j'étais trop fière », « j'ai pas envie mais j'ai marché 30 min », « j'ai fait du vélo et j'ai mangé une pizza » : deux
 * choses dans un morceau. Coupé là où un des deux bouts se comprend seul ; à longueur égale. @param {string} s @returns {string}
 */
function cutTalk(s) {
  let out = s;
  for (const frag of fragments(s)) {
    let from = 0;
    for (const m of frag.text.matchAll(/ (?=(?:et|mais|donc|car|parce que|du coup|par contre) )/g)) {
      const at = /** @type {number} */ (m.index), a = frag.text.slice(from, at), b = frag.text.slice(at);
      if (!a.trim() || talkOf(frag.text.slice(from)) || THATS_ALL.test(b)) continue;
      if (!talkOf(a) && !talkOf(b) && !eatsAgain(a) && !eatsAgain(b) && !(THEN_ATE.test(b) && !MEAL_CUE.test(a) && !MEAL_TIME.test(a))) continue;
      out = `${out.slice(0, frag.start + at)}|${out.slice(frag.start + at + 1)}`;
      from = at;
    }
  }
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
    else if (planned > 0) s1 = `${who} a fait ${done} ${done > 1 ? "séances" : "séance"} sur ${planned} ${planned > 1 ? "prévues" : "prévue"}${missed ? `, avec ${plural(missed, "séance pas faite", "séances pas faites")}` : ""}.`;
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
    // Mensurations de la semaine, déjà en mots : « tour de taille 82 cm (−1 cm depuis le 1er déc.) ».
    const tape = /** @type {any} */ (m).mensurations;
    if (Array.isArray(tape)) for (const x of tape.slice(0, 5)) if (clean(x, 80)) p2.push(clean(x, 80));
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
 *   plan?:{ kind?:string, name?:string, items?:AnswerPlanItem[] }|null, program?:AnswerPlanItem[], missed?:'decaler'|'sauter'|'rattraper_weekend',
 *   schedule?:'fixe'|'souple', equipment?:string[], avoid?:string[], ban?:string[], coachUnreached?:boolean, coachLater?:boolean, sex?:string, age?:number, today?:string,
 *   born?:'attend'|'vu', noAI?:boolean } & import("./faq.js").FaqCtx} AnswerCtx
 *   program : les exercices de tout son programme (la séance du jour ne les a pas tous) : « le squat » est d'abord le sien ;
 *   avoid : zones à épargner aujourd'hui (douleurs, zones à ménager) : aucun remplacement proposé n'en sollicite une ;
 *   ban : exercices que ses séances écartent en ce moment (grossesse, séance douce, ELV-06) : jamais proposés ;
 *   coachUnreached : téléphone d'un élève invité, d'où rien ne part (EQ-15) : jamais « {coach} est au courant » ; coachLater : pas de
 *   réseau, rien n'est encore parti ;
 *   sex, today : de sa fiche, pour lire une grossesse (« on attend un bébé », « accouché en novembre ») ; born : ce que ses séances en
 *   font déjà (« attend » : douces tant que « J'en ai parlé » manque ; « vu » : adaptées).
 */

/** Réponse automatique. `known` : vraie réponse (pas une excuse) ; `generic` : excuse, la question n'est pas comprise ;
 * `pain` : proposer de noter la gêne (« J'ai mal », forme du jour), zone si elle est dite ; `alert:'malaise'` : symptômes
 * d'un malaise à l'effort (consigne fixe d'arrêt) : proposer de prévenir le coach, jamais automatiquement ;
 * `care` : conduite de santé (mot d'alerte, crainte d'un signe, signe chez quelqu'un d'autre) : ce texte fixe est LA réponse,
 * l'IA n'est pas appelée (aucun texte de santé écrit par l'IA ; elle ne connaît ni la grossesse, ni la douleur, ni l'avis attendu, jamais envoyés) ; `other` : « c'est de toi que tu parles ? », avec le signe.
 * `how` : la fiche « Comment faire ? » de cet exercice (id), à ouvrir d'un toucher ; `go` : le bouton du bon écran (`PLACES`, assistant-ctx.js) ;
 * `quick` : question courante et courte, le téléphone y répond aussi bien que l'IA : tout de suite, sans l'appeler ;
 * `harm` : quelqu'un lui fait du mal, les numéros à proposer ; la réponse ne part ni à l'IA, ni au coach ;
 * `unsure` : un mot du message n'est expliqué ni par la langue de tous les jours ni par ce qui a été lu : la réponse est peut-être à côté.
 * @typedef {{ reply:string, toCoach:boolean, label:'réponse automatique', known?:true, generic?:true, care?:true, other?:DangerKind,
 *   pain?:{ zone:string|null }, alert?:'malaise'|'autre', health?:true, danger?:true, kind?:DangerKind, how?:string, go?:string, next?:string[], quick?:true, unsure?:true, harm?:string[] }} LocalAnswer
 */

/**
 * Une réponse toute prête. `health` : proposer d'ouvrir Moi › Santé (grossesse, accouchement récent) ; `by` : les motifs et les mots qui
 * l'ont fait choisir (`strangers`, faq-words.js) ; sans `by`, une lecture à part (douleur, grossesse, privation) : jamais « pas sûr » ;
 * `heard` : la phrase lue, si ce n'est pas tout le message (« je bosse de nuit au tri. Je mange quoi avant ? » : la seconde).
 * @typedef {{ reply:string, toCoach:boolean, pain?:{ zone:string|null }, care?:boolean, health?:boolean, how?:string, go?:string, next?:string[], quick?:boolean, by?:(RegExp|string)[], heard?:string, topics?:string[], src?:'mot'|'repos' }} Topic
 */

/** La lecture santé (`healthRead`) et ses textes fixes vivent dans src/ai/health-read.js, partagés avec les écrans et le moteur. */
export { healthRead, MALAISE_DO, DOUBT_DO };

/** « ton genou », « ta nuque », « le bas de ton dos ». @type {Record<string, string>} */
const ZONE_TON = {
  nuque: "ta nuque", epaule: "ton épaule", coude: "ton coude", poignet: "ton poignet", bras: "ton bras", main: "ta main", haut_dos: "le haut de ton dos",
  bas_dos: "le bas de ton dos", abdos: "tes abdos", hanche: "ta hanche", ischios: "l'arrière de ta cuisse", genou: "ton genou",
  mollet: "ton mollet", cheville: "ta cheville", pied: "ton pied", tete: "ta tête", machoire: "ta mâchoire",
};
/** « a, b ou c ». @param {string[]} items */
const joinOu = items => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} ou ${items[items.length - 1]}`);

const Q_MISS = /\b(?:rate\w*|(?<!\b(?:me|te|nous|vous|lui|leur|le|un|du|au) )manque\w*|loupe\w*|zappe\w*|oublie\w*(?! (?:tes|ton|ta|toutes?|tous|ca|tout ce)\b)|saute\w*|annule\w*|pas (?:pu|eu le temps|reussi))\b/;
const Q_SESSION = /\b(?:seances?|entrainements?|sport|salle)\b/;
/** « Loupé mardi et jeudi, je fais les deux samedi ? », « la séance que je n'ai pas faite hier » : une séance ratée, sans le mot ou dit autrement. */
const Q_MISSED_DAY = /^(?!.*\b(?:coche|valide|note|marque)\w*\b.*\b(?:alors que|sauf que|mais)\b.*\bpas fait).*(?:\b(?:loupe\w*|zappe\w*|rate\w*)\b(?!.*\b(?:repas|mang\w*|dejeuner|diner|gouter|pesees?|bus|train|avion|rendez-vous|rdv|reveil|examen|partiel)\b).*\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|hier|avant-hier)\b|\bseances?\b.*\bpas (?:pu (?:la )?)?(?:faite?s?|faire)\b)/;
const Q_REST = /\bcombien de temps entre\b(?!.*\b(?:seances?|entrainements?|repas|manger)\b)|\bentre (?:les|deux|chaque|mes|2) series\b|\b(?:temps|duree|minutes?|min|secondes?|sec) (?:de |d')(?:repos|pause|recup\w*)\b|\b(?:combien|quel\w*|long\w*|court\w*|assez|trop|peu|faut|dois|oblig\w*|sauter?|raccourcir)\b(?:(?!\b(?:jours?|nuits?|semaines?)\b).)*\b(?:repos|me reposer|se reposer|pause|recup(?:eration|erer)?)\b|\b(?:repos|pause|recup(?:eration)?)\b.*\b(?:combien|assez|trop (?:long\w*|court\w*)|series?|chrono)\b|^(?:le |les |mon |mes )?(?:temps de )?(?:repos|pause|recup\w*)$/;
/** Le repos d'un autre genre : un jour sans séance, un dossier à récupérer, le « repos actif ». */
const Q_NOT_REST = /\b(?:jours? (?:de|sans) (?:repos|seance)|repos actif|excel|fichier|tableau|archives?|donnees|photos?|compte|volant|boulot|lundis?|mardis?|mercredis?|jeudis?|vendredis?|samedis?|dimanches?)\b/;
const Q_REPLACE = /\b(?:rempla\w*|substitu\w*|altern\w*|equivalent\w*|au lieu|a la place)\b|\bautre (?:chose|exercice|mouvement)\b|\bpas (?:de|d'|le|la|les) ?(?:machine|materiel|barre|banc|halteres?|poulie|rack|cage)\b|\bmachine (?:est )?(?:prise|occupee)\b/;

/* Débutants, sans IA (EQ-05, ED-11, EQ-12, EQ-33, ED-28) : réponses fixes, jamais de chiffre de calories ni de charge cible. */
/** « Peur de me faire mal / de me blesser » : une crainte, pas une douleur (retirée avant de chercher une gêne). */
/** « Ça remplace un peu ta séance ? », « parler d'autre chose », « il faut autre chose pour la salle ? » : aucun exercice à changer. */
const Q_NOT_SWAP = /\b(?:ca|elle|il|cela) (?:ne |n')?(?:me |te |la )?(?:remplace|remplacera\w*)\b(?! (?:le|la|les|un|une|l') ?(?:squat|exercice|mouvement|fente|pompe|rowing|tirage|developpe|souleve|presse|curl|gainage|planche))|\brempla\w* (?:pas )?(?:un peu |vraiment )?(?:(?:la|ma|ta|une|les|mes) )?(?:seances?|muscu|sport|repas|viande|coach|dejeuner|diner)\b|\bau lieu (?:de |des |d')(?:les |mes )?\d|\bparler d'autre chose\b|\bautre chose (?:pour|que|de|a (?:manger|apporter|prendre|acheter))\b|\ba la place (?:du |de la |de l'|des |de |d')(?:chips|cacahuetes|gateaux?|pain|riz|pates|sucre|beurre|creme|lait|fromages?|viande|poulet|poisson|oeufs?|chocolat|bonbons?|soda|coca|jus|cafe|vin|biere|dessert|mayo\w*|huile)\b/;
const Q_FEAR_HURT = /\bpeur (?:de |d')?(?:me |te |se )?(?:faire (?:du )?mal|blesser|bless\w*)\b/;

const Q_LOAD = /\b(?:quel|quelle|quels|quelles|avec quel|avec quelle) (?:poids|charges?|kilos?|kg|halteres?)\b|\bcombien de (?:kilos?|kg)\b|\b(?:poids|charge) (?:de depart|de debut|pour (?:commencer|debuter)|a (?:prendre|mettre))\b|\bje (?:commence|prends|mets|demarre) (?:a|avec) combien\b|\bje (?:mets|prends|charge) combien(?: de (?:kg|kilos|poids))?\b(?! d[e'])|\bpremier poids\b|\b(?:halteres?|poids|kettlebells?) de combien\b|\bde combien\b.*\bhalteres?\b|\bc'?est (?:trop )?(?:lourd|leger)\b|\b(?:la charge|le poids|l'haltere) est trop (?:lourd|lourde|leger|legere)\b/;
/** Poids du corps, pas charge d'un exercice. */
const Q_BODYWEIGHT = /\b(?:ideal|atteindre|perdre|perdu|maigrir|peser|pese|balance|corporel|imc|taille|grossi\w*)\b/;
const Q_PACE = new RegExp([
  String.raw`\bcombien (?:de )?(?:kilos?|kg)\b.*\b(?:perdre|maigrir|perd)\b`, String.raw`\b(?:perdre|maigrir) combien\b`, String.raw`\brythme (?:de perte|pour (?:perdre|maigrir))\b`,
  String.raw`\b(?:en|au bout de) combien de (?:temps|jours|semaines|mois)\b.*\b(?:maigri\w*|(?:perdre|perds?|perdrai\w*)\b.*\b(?:kilos?|kg|poids))\b`,
  String.raw`\bcombien de (?:temps|jours|semaines|mois) (?:il )?(?:me )?(?:(?:faut|faudra|faudrait)(?: il)? )?(?:pour|avant de) (?:maigrir|perdre\b.*\b(?:kilos?|kg|poids))\b`,
  String.raw`\b(?:perdre|perds?|maigrir de) (?:(?:\d+(?:[.,]\d+)?|un|deux|trois) ?(?:kilos?|kg)|\d{3} ?(?:g|grammes)) (?:par|la|en une|chaque) (?:semaine|mois)\b`,
].join("|"));
/** Ce qui se dit autour sans changer la question. */
const PACE_WORDS = "perdre perds perd maigrir perte poids kilos moyenne rythme maximum sante ete vacances mariage noel";
const PACE = "Un rythme sûr, c'est environ 0,5 à 1 kg par semaine", TOO_FAST = "plus vite, tu perds aussi du muscle et de l'énergie";
/** « Combien par mois ? », « en combien de temps 5 kilos ? », « 2 kg par semaine, c'est trop ? » : le même repère, dans l'unité de la question. @param {string} n */
function paceSaid(n) {
  const rate = n.match(/\b(\d+(?:[.,]\d+)?|un|deux|trois) ?(kilos?|kg|g|grammes) (?:par|la|en une|chaque) (semaine|mois)\b/);
  if (rate) {
    const perWeek = (NUM_WORDS[rate[1]] || Number(rate[1].replace(",", "."))) / (rate[2][0] === "g" ? 1000 : 1) / (rate[3] === "mois" ? 4.3 : 1);
    return perWeek > 1.05 ? `C'est trop rapide. ${PACE}${NB}: ${TOO_FAST}, et on reprend souvent tout après.` : `C'est un rythme sûr, tant que tu manges à ta faim et que tu dors bien. Reste sous 1 kg par semaine${NB}: ${TOO_FAST}.`;
  }
  const kg = Number(((n.match(/\b(\d+(?:[.,]\d+)?) ?(?:kilos?|kg)\b/) || [])[1] || "").replace(",", "."));
  if (/\bcombien de (?:temps|jours|semaines|mois)\b/.test(n) && kg >= 1 && kg <= 60) {
    const weeks = kg * 2 <= 13, low = weeks ? Math.round(kg) : Math.max(1, Math.round(kg / 4.3)), high = weeks ? Math.round(kg * 2) : Math.round((kg * 2) / 4.3);
    return `Pour ${num(kg)} ${kg >= 2 ? "kilos" : "kilo"}, compte ${low} à ${high} ${weeks ? "semaines" : "mois"}. ${PACE}${NB}: ${TOO_FAST}.`;
  }
  return `${PACE}${/\bmois\b/.test(n) ? ", soit 2 à 4 kilos par mois" : ""}${NB}: ${TOO_FAST}.`;
}
const Q_DEFINE = /\b(?:c'?est quoi|c est quoi|qu'?est[- ]ce qu|que veut dire|ca veut dire|veut dire quoi|ca signifie|signifie|definition|(?:je )?(?:ne )?comprends? pas|pas compris|explique)\b/;
const Q_FOOD = /\b(?:pizzas?|burgers?|mcdo|macdo|kebabs?|tacos|frites|fast ?food|gateaux?|chocolats?|bonbons?|sucreries|biscuits?|glaces?|desserts?|apero|alcool|bieres?|vin|sodas?|coca|chips|resto|restaurant|repas|mange\w*|manger|diner|dejeuner|regime|calories?|kcal|bouffe)\b/;
const Q_GUILT = /\b(?:comme si de rien|gache\w*|foutu|fichu|ruine\w*|craque\w*|craquage|abuse|ecarts?|culpabilis\w*|honte|trop mange|n'importe quoi|pas raisonnable|tout perdu|tout casse)\b/;
const Q_TREAT = /\b(?:pizzas?|burgers?|mcdo|macdo|kebabs?|tacos|frites|fast ?food|gateaux?|chocolats?|bonbons?|sucreries|biscuits?|glaces?|desserts?|apero|alcool|bieres?|vin|sodas?|coca|chips|resto|restaurant)\b/;
const Q_SELF = new RegExp([
  String.raw`\bje (?:suis|me sens|me trouve) (?:vraiment |tellement |si |super |completement |grave )?(?:nul|nulle|nuls|nulles|naze|incapable|une? (?:merde|catastrophe|cas desespere)|ridicule|bon a rien|bonne a rien|trop (?:gros|grosse|lent|lente|faible|vieux|vieille|nul|nulle))\b`,
  String.raw`\bje (?:ne )?(?:suis|me sens) (?:vraiment )?pas (?:doue|douee|capable|fait pour|faite pour|a la hauteur)\b`,
  String.raw`\bj'?(?:y )?arriverai (?:jamais|pas)\b`, String.raw`\bje n'?y arriverai (?:jamais|pas)\b`, String.raw`\bj'?(?:n'?)?arrive a rien\b`,
  String.raw`\bje vais (?:tout )?(?:abandonner|lacher)\b`, String.raw`\bj'?ai (?:envie d'?)?(?:abandonner|tout lacher)\b`, String.raw`\benvie de tout (?:arreter|lacher|plaquer|abandonner|laisser tomber)\b`,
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
  [/\b(?:\d|deux|trois|quatre|cinq) ?(?:s|sec|secondes?)\b.*\b(?:descente|descendre|descend\w*)\b|\b(?:descente|descendre|descend\w*)\b.*\b(?:lente?s?|lentement|(?:en|sur) (?:\d|deux|trois|quatre|cinq) ?(?:s|sec|secondes?))\b/, "Descends lentement : compte « un, deux, trois » dans ta tête pendant la descente, sans te laisser tomber, puis remonte à ta vitesse. Plus c'est lent, plus c'est dur : prends un poids un peu plus léger au début.", true],
  [/\btempo\b|\b\d ?(?:s|sec|secondes?)\b.*\b(?:montee|remontee|en bas)\b/, "Le tempo, c'est la vitesse du mouvement en secondes : « 3-1-1 », par exemple, c'est 3 s pour descendre, 1 s de pause en bas, 1 s pour remonter.", false],
  [/\b(?:decharge|deload|semaine (?:plus )?(?:allegee?|legere))\b/, "Une semaine de décharge est volontairement plus légère (moins de séries ou de poids) pour récupérer. C'est prévu dans ton programme : ce n'est pas un recul.", true],
  [/\bdrop ?set\b/, "Un drop set : à la fin d'une série, tu baisses le poids et tu continues aussitôt, sans pause.", true],
  [/\bh\.?i\.?i\.?t\b|\bfractionnes?\b|\btabata\b/, "Des efforts courts et intenses, coupés de repos : par exemple 30 secondes vite, 30 secondes tranquille, pendant dix minutes. C'est bon pour le souffle, mais très fatigant : garde-le pour quand tu auras quelques semaines de séances derrière toi, et deux fois par semaine au plus.", true],
  [/\bcircuit\b/, "Un circuit, c'est enchaîner plusieurs exercices à la suite avec peu ou pas de repos, puis recommencer le tour.", false],
  [/\brepos actif\b/, "Repos actif : un jour sans séance où tu bouges quand même un peu, tranquillement. Marche, vélo doux ou étirements, 20 à 30 minutes, en pouvant parler sans t'essouffler. C'est plus léger qu'une séance, et mieux que rien du tout.", true],
  [/\bgainage\b/, "Le gainage, c'est tenir une position (la planche, par exemple) en serrant le ventre et les fessiers, sans bouger, pendant le temps indiqué.", false],
  [/\bmobilite\b/, "La mobilité, ce sont des mouvements lents et amples pour assouplir tes articulations, sans forcer.", false],
]);

/** « 3 × 10–12 », « 4x8 à 60 » : la notation expliquée avec les chiffres de la question, ou null. */
/** La question porte sur la notation : « c'est quoi 3x10 ? », « 4 x 8-12, ça veut dire quoi ? ». */
const Q_NOTED = /\b(?:c'?est quoi|qu'?est[- ]ce que|(?:ca )?(?:veut|veu) dire(?: quoi)?|signifie(?: quoi)?|definition|explique\w*(?:[- ]moi)?)[ ,:«"]*(?:(?:de|du|les?|un|mon|le|que) )*\d{1,2} ?(?:x|×|\*) ?\d|\d ?(?:x|×|\*) ?\d[^?!]{0,24}?(?:c'?est quoi|(?:ca )?(?:veut|veu) dire quoi|signifie quoi|kesako)/;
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
 * (le plan du jour d'abord, puis le reste de son programme). `instead` : l'exercice proposé à la place (« … par du vélo », « du vélo au lieu de … »).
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

/** Une question sur un geste : « c'est quoi un hip thrust ? », « comment on fait des pompes ? », « le gainage, à quoi ça sert ? ». */
const Q_HOW = /\b(?:quoi|koi|kwa|qu'? ?est|comment|coment|montre\w*|explique\w*|veut dire|signifie|consiste|ser(?:t|vent)|(?:sais|comprends?|connais) pas)\b/;
/** Les mots d'une telle question : retirés, il ne reste que le nom de l'exercice. */
const ASKING = new Set(("c' c cest ce ca est quoi koi kwa qu' que qu veut dire signifie consiste comment coment on je j' tu t' il elle ils elles faut fait fais font faire bien bon bonne vrai vraie correctement "
  + "montre montrer moi m' me explique expliquer stp svp merci bonjour bonsoir salut hello coucou dis alors deja exactement un une le la l' les des du de d' mon ma mes ne n' se s' y en a au aux sert servent "
  + "doit dois peux peut pourrais pourrait exercice exercices mouvement mouvements geste gestes").split(" "));
/** Des mots qui sont aussi dans un nom d'exercice (« fente sur place », « pas écartés ») : retirés seulement si le nom ne se trouve pas avec. */
const ASKING_TOO = new Set("pas sais comprends comprend connais place placer realise realiser execute executer utilise utiliser tient tenir maison chez salle seance programme aujourd' aujourd'hui hui demain dans cet cette ces truc mot appelle debutant debutante si".split(" "));
/** Un muscle : « c'est quoi les abdos ? » n'attend pas un exercice ; « comment faire des abdos ? », si. */
const MUSCLE_ONLY = /^(?:abdos?|abdominaux|mollets?|epaules?|biceps|triceps|pecs?|pectoraux|dorsaux|dos|fessiers?|fesses|ischios?|quadriceps|quadris?|lombaires?|trapezes?|adducteurs?|abducteurs?|cuisses?|bras|jambes?)$/;
/**
 * L'exercice dont parle une question sur un geste, si elle ne parle que de lui : celui de son programme d'abord (« le squat » : son squat
 * goblet), sinon la bibliothèque. « Comment progresser au squat ? » n'en est pas une, « le squat et la fente ? » non plus.
 * Un débutant qui demande « c'est quoi un squat ? » sans en avoir dans son programme : le mouvement tout nu, pas la barre sur le dos ; « une fente ? » : la plus stable, vers l'arrière.
 * @param {string} n texte normalisé @param {AnswerPlanItem[]} items @param {boolean} [novice] @returns {import("../domain/exercises.js").Exercise|null}
 */
function askedExercise(n, items, novice = false) {
  if (!Q_HOW.test(n) || / (?:et|ou) /.test(n.replace(/^et /, ""))) return null;
  // « Comment ça marche ? », « comment marche le rowing ? » : le verbe, pas la marche à pied.
  const all = qWords(n.replace(/-(?=(?:moi|nous|ce|on|tu|je|il|elle)\b)/g, " ").replace(/^et /, "").replace(/\b(ca|comment) marche\b/g, "$1")), one = (/** @type {string} */ w) => w.replace(/s$/, "");
  for (const more of [false, true]) {
    const left = all.filter(w => !ASKING.has(w) && !(more && ASKING_TOO.has(w))), name = left.join(" ");
    if (!left.length || left.length > 7 || isFood(name) || (MUSCLE_ONLY.test(name) && !/\bcomm?ent\b/.test(n))) continue;
    const mine = items.find(it => { const names = qWords(normMap(String(it.name || "")).n).map(one); return left.every(w => names.includes(one(w))); });
    const ex = (mine && (getExercise(mine.exerciseId) || exerciseByName(String(mine.name)))) || (novice && /^squats?$/.test(name) && getExercise("squat-pdc")) || (novice && /^fentes?$/.test(name) && getExercise("fentes-arriere")) || exerciseByName(name);
    if (ex) return ex;
  }
  return null;
}

/** On demande ce qu'un mot désigne : « c'est quoi… », « aucune idée de ce que cela désigne », « mon dictionnaire connaît pas ». */
const ASKS_NAME = /\b(?:c'?est quoi|veut dire|designe\w*|signifie|(?:connais|connait|comprends?) pas|aucune idee|dictionnaire|traduct\w*)\b/;
/** Où finit un nom d'exercice : « c'est quoi un hip thrust, j'ose pas demander ». */
const NAME_END = /[?.!;:,«»"“”]| (?=(?:j'|je |mon |ma |mes |parce|car |mais |et |ou |pour |qui |que |qu'|on |il |elle |c'est|dans |stp|svp|en fait|du coup))/;
/**
 * L'exercice dont on demande le nom, même quand la phrase parle d'autre chose : entre guillemets, ou juste après « c'est quoi ».
 * @param {string} n texte normalisé @param {AnswerPlanItem[]} items @param {boolean} novice @returns {import("../domain/exercises.js").Exercise|null}
 */
function namedExercise(n, items, novice) {
  const quoted = /[«"“]\s*([^«»"“”]{3,40}?)\s*[»"”]/.exec(n), after = /\bc'?est quoi (?:un |une |le |la |les |l'|des |du )?(.{3,60})/.exec(n), head = /^([^,?]{3,40}), c'est (?:pas )?(?:quoi|pour)\b/.exec(n);
  if (!(ASKS_NAME.test(n) || head)) return null;
  for (const m of [quoted, after, head]) {
    const name = m ? m[1].split(NAME_END)[0].trim() : "";
    // « C'est quoi le squat et le hip thrust ? » : les deux, pas le premier.
    const next = m && name ? /^ (?:et|ou) ([a-z' -]{3,40})/.exec(m[1].slice(m[1].indexOf(name) + name.length)) : null;
    if (next && askedExercise(`c'est quoi ${next[1]}`, items, novice)) return null;
    const ex = name.length >= 3 ? askedExercise(`c'est quoi ${name}`, items, novice) : null;
    if (ex) return ex;
  }
  return null;
}

/** « C'est quoi la différence entre le squat et la fente ? », « le squat et le hip thrust, c'est quoi ? » : ce qui sépare les deux noms. */
const TWO_OF = /(?:difference entre|c'?est quoi|explique\w*|c'?est pareil|la meme chose)? ?(?:(?:une?|les?|la|des?|du)\b ?|[dl]' ?)*([a-z][a-z' -]{2,38}?) (?:et|ou|avec|par rapport a|versus|vs) (?:(?:une?|les?|la|des?|du|aux?)\b ?|[dl]' ?)*([a-z][a-z' -]{2,38}?)(?: ?,? ?(?:c'?est (?:quoi|pareil|la meme chose).*)?)?[ ?.!]*$/;
/**
 * Les deux exercices qu'on demande d'expliquer ensemble, ou null.
 * @param {string} n texte normalisé @param {AnswerPlanItem[]} items @param {boolean} novice @returns {import("../domain/exercises.js").Exercise[]|null}
 */
function twoAsked(n, items, novice) {
  const m = /\b(?:c'?est quoi|difference|explique\w*|pareil|meme chose)\b/.test(n) && !/\b(?:mieux|meilleur\w*|lequel|laquelle|choisi\w*|plutot|efficace\w*)\b/.test(n) ? TWO_OF.exec(n.replace(/^.*?\b(?:difference entre|c'?est quoi(?: la difference entre)?|explique\w*(?: moi)?(?: la difference entre)?)\b/, "")) || TWO_OF.exec(n) : null;
  if (!m) return null;
  const [a, b] = [m[1], m[2]].map(x => askedExercise(`c'est quoi ${x}`, items, novice));
  return a && b && a.id !== b.id ? [a, b] : null;
}

/**
 * Une séance ratée : ce que prévoient les règles de l'élève (assistant, dictée). `coach` : « Avec les règles de Léa… » ; "" : seul.
 * @param {{ schedule?: string, missed?: string }} c @param {string} coach @returns {string}
 */
export function missedText(c, coach) {
  const rules = coach ? `Avec les règles ${deNom(coach)}, ` : "";
  const never = "Ne fais pas deux séances le même jour pour rattraper.";
  if (c.schedule === "souple") return `Pas de souci. Ton programme n'a pas de jours fixes : fais ta séance à la prochaine occasion, les séances se suivent dans l'ordre. ${never}`;
  if (c.missed === "decaler") return `Pas de souci. ${cap(`${rules}ta séance passe au prochain jour d'entraînement et la suite du programme se décale.`)} Tu n'as rien à faire. ${never}`;
  if (c.missed === "sauter") return `Pas de souci. ${cap(`${rules}on la laisse de côté : tu reprends avec la séance suivante, au jour prévu.`)} Pas besoin de la rattraper.`;
  if (c.missed === "rattraper_weekend") return `Pas de souci. ${cap(`${rules}tu peux la rattraper le week-end, sur un jour de repos, si tu en as envie : c'est facultatif.`)} Sinon, reprends avec la séance suivante.`;
  return `Pas de souci. L'app recale ton programme toute seule${coach ? `, selon les règles ${deNom(coach)}` : ""} : regarde « Aujourd'hui » pour savoir quoi faire. ${never}`;
}

/**
 * Une question, telle que la réponse automatique la lit : minuscules, sans accents, fautes courantes redressées, « euh » et « bonjour » en moins ;
 * sauf si elle ne dit que bonjour ou merci. @param {string} q @param {string} [coach] prénom du coach
 */
export function askText(q, coach = "") {
  const line = (/** @type {string} */ t) => normMap(t).n.replace(/\s+/g, " ").trim(), raw = line(q);
  return isHello(raw, line(coach)) ? raw : redress(elide(line(tidy(q))));
}

/** « Je peux faire ma séance quand même ? », « je viens ce soir ? » : à côté d'un accident. */
const ASKS_GO = /\b(?:peux|puis|dois|faut|pourrai\w*|devrais|risque|vais|possible)\b.*\b(?:seances?|entrain\w*|sport|salle|venir|courir|reprendre|continuer|muscu|exercices?|cours)\b.*(?:\?|$)|\b(?:seance|sport|entrainement)\b.*\b(?:quand meme|ou pas|possible)\b|\bje (?:continue|reprends|viens|fais (?:quand meme )?(?:ma|la) seance)\b.*\?/;
/** Un proche, il y a des années : ce n'est pas une urgence. */
const LONG_AGO = /\b(?:a|vers|avant|des) (?:ses |l'age de )?(?:\d\d|trente|quarante|cinquante|soixante|septante|quatre[- ]vingt|nonante)(?:[- ]et)?(?:[- ][a-z]+){0,2}? ans\b|\b(?:mort|morte|decede\w*)\b|\bil y a (?:\d+|un|deux|trois|quatre|cinq|six|huit|dix|vingt|quelques|des) ans\b|\bquand (?:j'etais|il avait|elle avait)\b|\ben (?:19|20)\d\d\b/;
const CHECKUP = new Set(["avismedecin"]);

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
  const read = healthRead(q, !!c.born);
  const coach = clean(c.coachFirstName, 40);
  if (read && read.kind === "danger") return { reply: "", toCoach: !!coach, label, danger: true, kind: read.danger };
  const n = askText(q, coach);
  // Mot d'alerte (tête qui tourne, souffle, cœur), crainte d'un signe, ou signe chez quelqu'un d'autre : la conduite fixe,
  // avant toute autre réponse et sans IA.
  const care = read && read.kind !== "gene" && read.kind !== "peur" ? careSaid(read, { sex: c.sex, ...(typeof c.age === "number" ? { age: c.age } : {}) }) : null;
  // Quelqu'un lui fait du mal : à qui en parler, et ce que devient sa question (un autre peut regarder le téléphone).
  if (read && read.kind === "violence" && care) {
    return { reply: `${care.text}\n${coach && !read.sport ? `Rien n'est envoyé${NB}: à toi de voir si tu veux en parler à ${coach}.` : "Rien n'est envoyé, à personne."}\nQuelqu'un regarde ton téléphone${NB}? Efface cet échange, et l'appel de ton journal.`,
      toCoach: false, label, known: true, care: true, harm: care.numbers };
  }
  if (read && read.kind === "proche" && LONG_AGO.test(n)) {
    const ask = faqAnswer(n, c, coach, { coachPlain: coach ? normMap(coach).n : "", among: CHECKUP });
    if (ask) return { reply: ask.reply, toCoach: ask.toCoach, label, known: true, care: true, health: true };
    // « Mon voisin a fait un infarctus à cinquante-neuf ans, ça fait réfléchir » : pas « appelle le 15 pour cette personne », des années après.
    if (/\b(?:infarctus|crises? cardiaques?|arrets? cardiaques?|coeur|avc)\b/.test(n)) {
      return { reply: `Ça secoue, et c'est normal d'y penser pour toi. Ce qui protège ton cœur, tu l'as déjà commencé : bouger régulièrement, sans forcer d'un coup. Ne pas fumer, dormir assez et manger simple comptent aussi. Tu fumes, tu as de la tension, du cholestérol, du diabète, ou un parent touché jeune ? Parles-en à ton médecin. Et une douleur dans la poitrine, même à l'effort, c'est le 15, tout de suite.${coach ? ` Si ça t'inquiète, dis-le aussi à ${coach}.` : ""}`,
        toCoach: !!coach, label, known: true, care: true, health: true };
    }
  }
  if (read && care) {
    const tell = !coach ? "" : read.kind === "alerte" ? (care.tell && !read.past ? ` ${read.accident ? "Dès que tu peux" : "Quand ça va mieux"}, préviens ${coach}.` : ` Dis-le aussi à ${coach}.`)
      : read.kind === "si" ? ` Si ça t'inquiète, parles-en à ${coach}.` : read.kind === "larmes" ? ` Tu peux aussi le dire à ${coach}, si tu en as envie.` : "";
    // « Si je mange avant j'ai peur d'être malade, si je mange pas j'ai peur de tomber dans les pommes » : quoi faire, d'abord.
    const eat = read.kind === "si" && !read.mother && /\bmang\w*\b/.test(n) && /\bavant\b/.test(n) ? `Pour éviter les deux${NB}: un repas une à trois heures avant, ou juste une banane ou un yaourt une heure avant, et de l'eau. ` : "";
    // « Je me suis coupé le doigt, je peux faire ma séance ? » : la réponse à sa question aussi, si la conduite ne la donne pas déjà.
    const go = read.kind === "alerte" && read.accident && ASKS_GO.test(n) && !/pas de (?:séance|reprise)/i.test(care.text) ? ` ${ACCIDENT_SESSION[read.accident]}` : "";
    return { reply: `${eat}${care.text}${go}${tell}`, toCoach: !!coach, label, known: true, care: true, ...(care.tell ? { alert: careAlert(read) } : read.kind === "alerte" && read.accident && read.zone ? { pain: { zone: read.zone } } : {}),
      ...(read.kind === "proche" ? { other: read.danger } : {}) };
  }
  try {
    const born = pregnancyRead(q, { sex: c.sex, today: c.today }), expecting = born || asksPregnancy(q);
    // Ce qui pèse (« j'en peux plus », « je saute des repas ») : jamais à l'IA. Une douleur dite avec « je veux arrêter » passe d'abord.
    const hurts = !!painIn(n), heavy = expecting ? null : heavyAnswer(q, { coach, away: c.coachUnreached === true, c, n }, topicsOf(n, coach ? normMap(coach).n : "").map(t => t.id), hurts);
    if (heavy) return { ...heavy, label, known: true };
    const known = expecting ? pregnantAnswer(coach, born, c.born === "vu", painIn(n)) : topicAnswer(n, c, coach);
    if (known) {
      // Un mot étranger au sujet change peut-être la question : le téléphone ne passe plus devant l'IA et, sans elle, il le dit.
      const unsure = !!known.by && !known.pain && strangers(known.heard || plainAsk(n, coach ? normMap(coach).n : ""), ...known.by).length > 0;
      return { reply: known.reply, toCoach: known.toCoach, label, known: true, ...(known.pain ? { pain: known.pain } : {}), ...(known.care ? { care: true } : {}), ...(known.health ? { health: true } : {}), ...(known.how ? { how: known.how } : {}),
        ...(known.go ? { go: known.go } : {}), ...(known.next ? { next: known.next } : {}), ...(known.quick && !known.care && !unsure ? { quick: true } : {}), ...(unsure ? { unsure: true } : {}) };
    }
  } catch { /* réponse générale ci-dessous */ }
  if (!coach) return { reply: "Je n'ai pas de réponse toute prête à cette question sans l'IA. Réessaie un peu plus tard.", toCoach: false, label, generic: true };
  if (c.coachUnreached === true) return { reply: `Je n'ai pas de réponse toute prête à cette question sans l'IA. Pose-la directement à ${coach} (SMS ou appel)${NB}: rien ne part de ce téléphone (démo).`, toCoach: false, label, generic: true };
  return { reply: `Je n'ai pas de réponse toute prête à cette question${c.noAI === true ? "" : " sans l'IA"}. Transmets-la à ${coach} : tu auras sa réponse dans tes messages.`, toCoach: true, label, generic: true };
}

/**
 * La réponse à une question générale, sans rien savoir de qui la pose, et seulement si elle est sûre : ni santé, ni gêne, ni mot étranger au
 * sujet. Pour la réponse prête du coach (coach-know.js), qui choisit ce qu'il en garde : `topics` (faq.js), ou `src` (« mot », « repos »).
 * @param {string} text @returns {Topic|null}
 */
export function plainAnswer(text) {
  const n = askText(String(text || "").slice(0, 600));
  if (!n || painIn(n) || asksPregnancy(text)) return null;
  const known = topicAnswer(n, {}, "");
  if (!known || !known.quick || known.care || known.health || known.pain || known.toCoach) return null;
  return known.by && strangers(known.heard || plainAsk(n, ""), ...known.by).length ? null : known;
}

/**
 * Grossesse ou accouchement récent (VE-07) : un conseil fixe et prudent, à qui en parler, et où le dire pour que l'app en
 * tienne compte. Rien sur ce qu'il faudrait manger ou faire, et jamais l'IA (`care`) : elle n'en sait pas plus qu'une sage-femme.
 * `born` : l'élève l'a dit de sa propre grossesse, ou de son accouchement ; null, une question générale : rien n'est retenu.
 * `seen` : un professionnel de santé l'a déjà vue (« J'en ai parlé »), ses séances ne sont plus seulement douces.
 * @param {string} coach prénom du coach ('' en solo) @param {'grossesse'|'naissance'|null} born @param {boolean} [seen] @returns {Topic}
 */
const pregnantAnswer = (coach, born, seen = false, pain = null) => {
  const who = born === "grossesse" ? "Enceinte, demande" : born === "naissance" ? "Après un accouchement, demande" : "Pendant une grossesse, ou après un accouchement, demande";
  const what = !born ? `Si c'est ton cas, note-le dans Moi${NB}› Santé${NB}: l'app en tient compte.`
    : seen ? `L'app en tient déjà compte${NB}: tes séances sont adaptées, et elle ne te propose pas de manger moins.`
    : `D'ici là, tes séances restent douces, et l'app ne te propose pas de manger moins. Mets aussi à jour Moi${NB}› Santé.`;
  const head = !!pain && pain.zone === "tete";
  return { reply: `${who} d'abord à ta sage-femme ou à ton médecin ce que tu peux faire${head ? ", et parle-lui de ce mal de tête aujourd'hui. S'il devient fort, ne passe pas, ou si tu vois trouble : ta maternité tout de suite, ou le 15" : pain ? ", et parle-lui de cette douleur" : ""}. ${pain && !head ? "Note-la aussi ici, pour ménager la zone. " : ""}${what}${coach ? ` Dis-le à ${coach} si tu veux, pour adapter tes séances.` : ""}`,
    toCoach: !!coach, care: true, health: true, ...(pain ? { pain } : {}) };
};

/** Les mots d'un exercice (son nom, ses autres noms) : ils expliquent le message. @param {any} x un exercice, ou ce que rend `exercisesIn` */
const exOwn = x => { const ex = x && x.ex ? x.ex : x && x.aliases ? x : null; return x ? normMap([x.name, ...(ex ? [ex.name, ...(ex.aliases || [])] : [])].join(" ")).n : ""; };
const SWAP_WORDS = "remplacer changer changement sauter zapper retirer enlever supprimer place libre prise occupee machine materiel aujourd'hui";

/**
 * Réponse à une question pratique reconnue, ou null.
 * @param {string} n texte normalisé @param {Record<string, any>} c ctx @param {string} coach prénom du coach ('' en solo)
 * @returns {Topic|null}
 */
function topicAnswer(n, c, coach) {
  const plan = isObj(c.plan) ? c.plan : null;
  /** @type {AnswerPlanItem[]} */
  const items = plan && Array.isArray(plan.items) ? plan.items.filter(isObj).slice(0, 30) : [];
  const equipment = Array.isArray(c.equipment) ? c.equipment.filter(x => typeof x === "string") : null;
  const byCoach = coach ? `${coach} a prévu` : "Ton programme prévoit";
  const replaceWords = (Q_REPLACE.test(n) && !Q_NOT_SWAP.test(n)) || /\bchang\w* (?:d'|de )?(?:exercice|mouvement)\b/.test(n);
  const yes = /\b(?:je peux|j'peux|tu peux|on peut|peut on|peut-on|puis je|puis-je|est ce que|est-ce que|possible|ai le droit|je pourrais|ca va si)\b/.test(n) ? "Oui. " : "";

  // 1) Gêne ou douleur : jamais d'avis sur la cause ; la noter (forme du jour, « J'ai mal ») et se ménager.
  // 0) Manger très peu, jeûner, perdre vite : jamais sans le dire (EQ-12). Aucun chiffre de calories.
  // Élève à ménager (grossesse, moins de 18 ans, repas difficiles, poids déjà bas) : pas même un « rythme sûr ».
  const kept = CAREFUL.includes(c.care) || c.newborn === true, pros = c.care === "grossesse" || c.newborn === true ? "à ta sage-femme ou à ton médecin" : "à un professionnel de santé";
  if (kept && riskyDiet(n)) {
    return { reply: `Manger aussi peu, ou vouloir perdre vite, n'est pas sans danger${NB}: fatigue, carences, malaise pendant l'effort. En ce moment, mieux vaut ne pas chercher à perdre du poids${NB}: mange à ta faim, et parles-en ${pros}.`, toCoach: !!coach };
  }
  if (kept && Q_PACE.test(n)) {
    return { reply: `En ce moment, mieux vaut ne pas chercher à perdre du poids${NB}: pense à bouger, à dormir et à manger à ta faim. Si la question te préoccupe, parles-en ${pros}.`, toCoach: false, quick: true, topics: ["perdre"], by: [Q_PACE, PACE_WORDS] };
  }
  if (riskyDiet(n)) {
    const reply = "Manger aussi peu, ou vouloir perdre aussi vite, n'est pas sans danger : fatigue, perte de muscle, carences, malaise pendant l'effort. Un rythme sûr, c'est environ 0,5 à 1 kg par semaine. Ne descends pas aussi bas sans avis médical.";
    return { reply: coach ? `${reply} Parles-en à ${coach}, qui adaptera ton plan avec toi.` : reply, toCoach: !!coach };
  }
  if (Q_PACE.test(n)) {
    return { reply: `${paceSaid(n)}${coach ? ` Ton objectif précis, c'est ${coach} qui le fixe avec toi.` : ""}`, toCoach: false, quick: true, topics: ["perdre"], by: [Q_PACE, PACE_WORDS] };
  }

  // Une crainte (« peur de me faire mal ») n'est pas une douleur : la même lecture que le fil (`painIn`).
  // Le pied ne se pose plus : ce qu'on fait maintenant, avant toute autre réponse.
  const painSaid = painIn(n);
  if (painSaid && cantStep(n)) return { reply: `${STEP_DO} Note-le ensuite sur « Aujourd'hui », dans ta forme du jour (Douleur : Oui)${NB}: tes séances le ménageront.`, toCoach: !!coach, care: true, pain: { zone: painSaid.zone } };
  if (painSaid && !painSaid.zone && bellyAche(n)) return { reply: `${BELLY_DO} Pour que tes séances en tiennent compte, note-le dans ta forme du jour, sur « Aujourd'hui » (Douleur : Oui, Abdos).`, toCoach: !!coach, care: true, pain: { zone: "abdos" } };
  const ask = { coachPlain: coach ? normMap(coach).n : "", missed: missedText(c, coach) };
  // « La grippe et mal à la tête », « j'ai une hernie discale », « j'ai noté une douleur par erreur » : ce n'est pas d'abord une gêne à ménager.
  // Une peur dite à côté d'une vraie douleur : la douleur d'abord.
  const beside = painSaid ? faqAnswer(n, c, coach, { ...ask, among: OVER_PAIN }) : null, over = beside && beside.topics.every(t => t === "peurblesse") ? null : beside;
  if (painSaid && over) {
    // « Ça craque dans mon genou mais j'ai pas mal » : rien à noter.
    const none = over.topics.includes("crac") && /\b(?:pas (?:du tout )?mal|sans douleur|aucune douleur|pas de douleur|pas douloureux|indolore)\b/.test(n);
    const zone = none || over.topics.includes("corriger") || (over.topics.includes("malade") && painSaid.zone === "tete") ? null : painSaid.zone;
    return zone ? { ...over, reply: `${over.reply} Note aussi où tu as mal : tes séances ménageront ${ZONE_TON[zone] || "la zone"}.`, pain: { zone } } : over;
  }
  // La tête ne se « ménage » pas : du calme, et ce qui se montre.
  if (painSaid && painSaid.zone === "tete") return { reply: `${HEAD_DO} Pour que tes séances en tiennent compte, note-le dans ta forme du jour, sur « Aujourd'hui » (Douleur : Oui, Tête).`, toCoach: !!coach, care: true, pain: { zone: "tete" } };
  if (painSaid) {
    const zone = painSaid.zone;
    const where = zone ? ZONE_TON[zone] || "la zone" : "la zone";
    const sore = /\bcourbatu/.test(n);
    // « J'ai mal partout depuis hier » : des courbatures le plus souvent, mais ni « c'est normal », ni un endroit à noter.
    if (!zone && /\bmal (?:un peu |vraiment |tellement )?(?:de )?partout\b|\bpartout mal\b|\b(?:tout le corps|corps entier)\b/.test(n)) return { reply: `Si tu as bougé plus que d'habitude il y a un jour ou deux, et que ça tire quand tu bouges, ce sont sans doute des courbatures : elles passent en trois à cinq jours. Marche un peu, bois, dors, et laisse ta séance ou allège-la. Avec de la fièvre, des urines très foncées ou un muscle dur et gonflé, appelle un médecin aujourd'hui. Un endroit précis fait plus mal que le reste ? Note-le dans ta forme du jour.${coach ? ` Et dis-le à ${coach}.` : ""}`, toCoach: !!coach, pain: { zone } };
    const known = coach && c.coachUnreached !== true && c.coachLater !== true ? ` et ${coach} est au courant` : "";
    if (!sore && strongPain(n)) return {
      reply: `Arrête l'exercice et pose-toi. Note ensuite où tu as mal : « J'ai mal » pendant la séance, ou ta forme du jour sur « Aujourd'hui » (Douleur : Oui). Ta séance s'adapte pour ménager ${where}${known}. Ça gonfle, ça bloque, ou tu ne peux plus t'appuyer dessus : montre-le à un médecin aujourd'hui. Une douleur insupportable : appelle le 15.`,
      toCoach: !!coach, care: true, pain: { zone },
    };
    // Des courbatures : ce qui les fait passer, et ce qui n'en est pas.
    if (sore) return {
      reply: `Les courbatures viennent d'un effort inhabituel et passent en trois à cinq jours. Marche un peu, bois, dors, et allège ta séance si ça tire trop. Un endroit précis fait mal ? Ce n'est plus la même chose : note-le sur « Aujourd'hui », dans ta forme du jour (Douleur : Oui), et ta séance ménagera ${where}. Un muscle dur et gonflé, ou des urines très foncées : appelle un médecin aujourd'hui.`,
      toCoach: !!coach, pain: { zone },
    };
    const parts = ["Je ne peux pas savoir d'où vient une gêne. Note-la : sur « Aujourd'hui », dans ta forme du jour (Douleur : Oui), ou avec « J'ai mal » pendant la séance."];
    parts.push(`Si elle est forte, ta séance s'adapte pour ménager ${where}${known}.`);
    if (replaceWords) parts.push(`Pendant la séance, touche les trois points : « Remplacer » puis « Gêne ou douleur » écarte les exercices qui sollicitent ${where}.`);
    parts.push("Pendant l'effort, arrête l'exercice si la douleur augmente. Si elle dure plus de quelques jours, parles-en à un professionnel de santé.");
    return { reply: parts.join(" "), toCoach: !!coach, pain: { zone } };
  }

  // « C'est quoi un full body ? » : le mot, dans le dictionnaire de l'app. Une différence entre deux mots attend les sujets qui en disent plus.
  const plainN = plainAsk(n, ask.coachPlain), words = wordsAsked(plainN, { careful: CAREFUL.includes(c.care) });
  if (words && words.length === 1) return { ...sayWords(words), toCoach: false, quick: true, src: "mot" };
  // « Ça veut dire quoi 4 x 8-12 @ 40 kg ? » : la notation demandée elle-même.
  const noted = Q_NOTED.test(n) ? notationAnswer(n) : null;
  if (noted) return { reply: noted, toCoach: false, quick: true, by: [Q_DEFINE], src: "mot" };

  // Une question courante (l'app, le quotidien) que les réponses plus bas prendraient de travers : « j'ai oublié de noter ma séance »
  // n'est pas une séance ratée. Les autres sujets de faq.js passent en dernier.
  const known = [...items, ...(Array.isArray(c.program) ? c.program.filter(isObj).slice(0, 120) : [])];
  /** @param {import("../domain/exercises.js").Exercise} ex @param {boolean} quick */
  const sheetOf = (ex, quick) => ({ reply: `${ex.name}. ${plainOf(ex.id) || ex.cue}\nLe geste en dessin, l'erreur à éviter et à quoi ça sert : touche « Comment faire ? ».`, toCoach: false, how: ex.id, quick, by: [exOwn(ex), Q_HOW, ASKS_NAME] });
  // « C'est quoi un hip thrust, j'ose pas demander » : le nom demandé passe avant le reste de la phrase.
  // « Burpees sans saut, ça sert à quoi ? » : un nom d'exercice entier passe avant un sujet qui lirait un de ses mots.
  const novice = c.level === "essentiel", named = /\bpas nager\b/.test(n) ? null : namedExercise(n, known, novice) || askedExercise(n, known, novice);
  if (named) return sheetOf(named, true);
  const both = twoAsked(n, known, novice);
  if (both) return { reply: `${both.map(ex => `${ex.name} : ${low(plainOf(ex.id) || ex.cue)}`).join("\n")}\nPour voir le geste en dessin, demande-moi l'un des deux.`, toCoach: false, quick: true, by: [...both.map(ex => exOwn(ex)), ASKS_NAME] };
  const first = faqAnswer(n, c, coach, { ...ask, among: EARLY });
  // « J'ai peur du soulevé de terre » : sa fiche dessinée, d'un toucher.
  const feared = first && first.topics.includes("peurexo") ? new RegExp(`\\b${MOVES}\\b`).exec(n) : null;
  const shy = feared ? askedExercise(`c'est quoi ${feared[0]}`, known, novice) : null;
  if (first) return shy ? { ...first, how: shy.id } : first;
  if (words) return { ...sayWords(words), toCoach: false, quick: true, src: "mot" };
  /** Question courte : le téléphone y répond mieux que l'IA, qui ne connaît ni les repos du plan, ni les remplacements prévus. */
  const quick = n.split(" ").length <= 16;

  // 1 bis) Premier poids (EQ-05, ED-11) : une règle de départ, pas une charge cible.
  if (Q_LOAD.test(n) && !Q_BODYWEIGHT.test(n)) {
    const later = coach && c.coachUnreached !== true ? ` Note le poids utilisé : ${coach} ajustera la suite.` : " Note le poids utilisé : la suite s'ajustera.";
    return {
      reply: `Si ta séance indique déjà un poids pour cet exercice, prends celui-là. Sinon, pour une première fois : commence sans poids ou très léger, 2 à 4 kg (une bouteille d'eau d'1,5 L pèse environ 1,5 kg). Si c'était facile, prends un peu plus à la série suivante ; si c'était trop dur, baisse le poids. Pas d'haltère ? Une bouteille ou un sac à dos chargé fait l'affaire, ou fais le mouvement sans poids.${later}`,
      toCoach: false, quick, by: [Q_LOAD, exOwn(exercisesIn(n, known).target)],
    };
  }

  // 2) Séance ratée : ce que la règle du coach prévoit.
  if (/\brattrap\w*/.test(n) || (Q_MISS.test(n) && Q_SESSION.test(n)) || Q_MISSED_DAY.test(n)) {
    let reply = missedText(c, coach);
    const today = typeof c.planToday === "string" ? c.planToday : "";
    let head = today.includes(" : ") && !/deja faite/.test(normMap(today).n) ? today.slice(0, today.indexOf(" : ")) : "";
    // « Séance A (version découverte de 20 min : …) : … » : la parenthèse coupée est refermée (EN-15).
    if (head.split("(").length > head.split(")").length) head += ")";
    const name = head ? clean(head, 60) : "";
    if (name) reply += ` Au programme aujourd'hui : ${name}.`;
    const missedRecently = (Array.isArray(c.recent) ? c.recent : []).filter(r => typeof r === "string" && /pas faite/.test(r)).length;
    const heavy = !!coach && missedRecently >= 2;
    if (heavy) reply += ` Tu n'as pas pu faire plusieurs séances ces derniers jours : si ton emploi du temps a changé, dis-le à ${coach} pour adapter le programme.`;
    return { reply, toCoach: heavy, quick, go: "aujourdhui", by: [Q_MISS, Q_SESSION, Q_MISSED_DAY, "rattraper"] };
  }

  // 3) Repos entre les séries : celui du plan, sinon des repères.
  if (Q_REST.test(n) && !Q_NOT_REST.test(n)) {
    const asked = exercisesIn(n, items).target, by = [Q_REST, exOwn(asked)];
    const rest = (/** @type {AnswerPlanItem} */ it) => (isNum(it.restSec) && it.restSec > 0 && it.restSec <= 1800 ? it.restSec : null);
    const timer = "Après chaque série, le repos s'affiche en bas de l'écran ; tu peux ajouter ou retirer 15 secondes. Repars quand ton souffle est revenu.";
    if (asked && asked.item && rest(asked.item) !== null) {
      return { reply: `Pour « ${asked.name} », ${byCoach.replace(/^Ton/, "ton")} ${durationText(/** @type {number} */ (rest(asked.item)))} de repos entre les séries. ${timer}`, toCoach: false, quick, by };
    }
    const planned = items.filter(it => rest(it) !== null && clean(it.name, 60));
    if (planned.length) {
      const list = planned.slice(0, 4).map(it => `${low(clean(it.name, 60))} ${durationText(/** @type {number} */ (rest(it)))}`);
      return { reply: `Aujourd'hui, ${byCoach.replace(/^Ton/, "ton")} ces repos : ${list.join(", ")}${planned.length > 4 ? ", etc" : ""}. ${timer}`, toCoach: false, quick, by };
    }
    return {
      reply: `Ça dépend de l'exercice. Repères : 2 à 3 min sur les gros exercices lourds (squat, soulevé de terre, développé couché), 1 à 2 min sur les autres, 30 s à 1 min pour le gainage et les circuits. Pendant la séance, le repos prévu${coach ? ` par ${coach}` : ""} s'affiche après chaque série ; tu peux ajouter ou retirer 15 secondes. Repars quand ton souffle est revenu.`,
      toCoach: false, quick, by, src: "repos",
    };
  }

  // 3 bis) Lexique (ED-28, EQ-33) : notation « 3 × 10–12 », série, échauffement, effort ressenti…
  const defining = Q_DEFINE.test(n);
  const notation = notationAnswer(n);
  if (notation && (defining || /^[\dx ]+(?:(?:a )?[\d ]+(?:kg|kilos?)?)?$/.test(n.replace(/[^a-z0-9]+/g, " ").trim()))) return { reply: notation, toCoach: false, quick, by: [Q_DEFINE], src: "mot" };
  const terms = LEXICON.filter(([re, , always]) => re.test(n) && (always || defining));
  if (terms.length) return { reply: terms.slice(0, 2).map(([, d]) => d).join(" "), toCoach: false, quick, by: [Q_DEFINE, ...terms.slice(0, 2).map(([re]) => re)], src: "mot" };

  // 3 bis-2) « C'est quoi un hip thrust ? », « comment on fait des pompes ? » : la fiche de l'app, ouverte d'un toucher (`how`).
  const shown = askedExercise(n, known, c.level === "essentiel");
  if (shown) return sheetOf(shown, quick);

  // 3 ter) Culpabilité après un repas (EQ-33) : rien n'est gâché, pas de compensation.
  if ((Q_GUILT.test(n) && Q_FOOD.test(n)) || (/\bgrave\b/.test(n) && Q_TREAT.test(n)) || /\bj'?ai craque\b/.test(n)) {
    return { reply: "Un repas ne défait pas des semaines d'efforts : ce qui compte, c'est ce que tu fais la plupart du temps. Note-le simplement, sans te juger, et reprends normalement au repas suivant. Pas besoin de compenser en mangeant moins ou en faisant plus de sport.", toCoach: false, by: [Q_GUILT, Q_FOOD, Q_TREAT] };
  }

  // 3 quater) Peur de se faire mal, ou se dévaloriser (EQ-33) : rassurer avec des faits, proposer d'en parler.
  if (Q_FEAR_HURT.test(n)) {
    return { reply: "C'est normal d'avoir un peu peur au début. Commence léger et va doucement : un exercice peut être dur, mais il ne doit pas faire mal. S'il fait mal, arrête-le et touche « J'ai mal » pendant la séance : elle s'adapte.", toCoach: false, by: [Q_FEAR_HURT] };
  }
  if (Q_SELF.test(n)) {
    const reply = "Ce que tu ressens est fréquent, surtout au début, et ça ne dit rien de ce que tu vaux. Commencer est le plus dur, et tu l'as fait. Chaque séance compte, même courte ou imparfaite : ton programme est fait pour ton niveau et il avancera avec toi.";
    return { reply: coach ? `${reply} Si quelque chose te paraît trop dur, dis-le à ${coach} : c'est son rôle d'adapter.` : reply, toCoach: !!coach, by: [Q_SELF] };
  }

  // 4) Remplacer un exercice : alternatives du coach, sinon exercices proches (faisables avec le matériel d'abord).
  const skipWord = /\b(?:saute\w*|zappe\w*|retire\w*|enleve\w*|supprime\w*|pas faire(?! (?:les deux|tout|ca|autrement|mieux|plus|pareil|comme|expres|semblant)\b))\b/.test(n) && !Q_SESSION.test(n);
  const changeWord = /\bchang\w*/.test(n);
  if (!replaceWords && !skipWord && !changeWord) {
    // « Kettlebell ? », un mot seul : ce que c'est.
    const careful = CAREFUL.includes(c.care), alone = wordFor(plainN) || wordUsed(plainN);
    return faqAnswer(n, c, coach, ask) || (alone && !(alone.lean && careful) ? { ...sayWords([alone]), toCoach: false, quick: true } : null);
  }
  const { target, instead } = exercisesIn(n, Array.isArray(c.program) ? [...items, ...c.program.filter(isObj).slice(0, 120)] : items);
  const skip = skipWord && !!target, by = [Q_REPLACE, SWAP_WORDS, exOwn(target), exOwn(instead)];
  if (replaceWords || skip || (changeWord && target)) {
    // Une raison de santé écarte des exercices : la réponse du téléphone, jamais celle de l'IA, qui n'en sait rien (ELV-06).
    const ban = Array.isArray(c.ban) ? c.ban : [], avoid = Array.isArray(c.avoid) ? c.avoid : [], care = ban.length + avoid.length > 0;
    const how = `Pendant la séance, touche « Remplacer » sur l'exercice, choisis la raison (machine prise, pas le matériel, gêne), puis l'exercice. Si c'est une gêne, les exercices qui sollicitent la même zone sont écartés.`;
    if (!target || !target.ex) {
      return { reply: `${yes}${how} Ceux de ton programme sont proposés en premier.`, toCoach: false, care, quick, by };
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
      return { reply: parts.join(" "), toCoach: false, care, quick, by };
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
    return { reply: parts.join(" "), toCoach, care, quick, by };
  }
  return faqAnswer(n, c, coach, ask);
}
