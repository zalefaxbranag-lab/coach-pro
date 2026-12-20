// @ts-check
/**
 * Replis locaux, sans réseau ni IA : l'app reste utile hors ligne ou quand l'IA est coupée.
 * Chaque résultat porte un libellé honnête à afficher (« analyse locale », « résumé automatique », « modèle »,
 * « exemple », « réponse automatique »). Prudence d'abord : mieux vaut ne rien reconnaître que se tromper.
 * Aucune fonction ne lève d'erreur.
 */
import { detectDanger } from "./safety.js";
import { validateActions, zoneAu } from "./actions.js";
import { exerciseByName } from "../domain/exercises.js";
import { parseMeal } from "../domain/nutrition.js";
import { ZONE_IDS } from "../domain/zones.js";
import { num, plural, joinFr, cap, clean, signed } from "../lib/format.js";

/** @typedef {import("./actions.js").DicteeCtx} DicteeCtx */
/** @typedef {import("./actions.js").Action} Action */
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

/** Zones du corps dites à voix haute → identifiant (le plus précis d'abord). */
const ZONE_WORDS = /** @type {[string, string][]} */ ([
  ["haut_dos", String.raw`haut du dos|trapezes?|omoplates?`],
  ["bas_dos", String.raw`bas du dos|lombaires?|reins|dos`],
  ["ischios", String.raw`ischio-jambiers?|ischio jambiers?|ischios?|arriere (?:de la|des) cuisses?`],
  ["nuque", String.raw`nuque|cou`],
  ["epaule", String.raw`epaules?`],
  ["coude", String.raw`coudes?`],
  ["poignet", String.raw`poignets?`],
  ["abdos", String.raw`abdominaux|abdos?`],
  ["hanche", String.raw`hanches?|aine`],
  ["genou", String.raw`genoux|genou|rotules?`],
  ["mollet", String.raw`mollets?`],
  ["cheville", String.raw`chevilles?|tendon d'?achille|achille`],
  ["pied", String.raw`pieds?|talons?|voute plantaire`],
]);
const ZONE_ALT = ZONE_WORDS.map(([, re]) => re).join("|");
/** @param {string} words */
const zoneOf = words => ZONE_WORDS.find(([, re]) => new RegExp(`^(?:${re})$`).test(words))?.[0];

const NEG_BEFORE = /(?:^|[\s|])(?:pas|plus|aucune?|sans|jamais|ni)(?: (?:du tout|trop|tres|vraiment|eu|de|d'|d))*\s*$/;
/** Le mot en `index` est-il nié juste avant (« pas », « plus », « aucune ») ? @param {string} s @param {number} index */
const negated = (s, index) => NEG_BEFORE.test(s.slice(Math.max(0, index - 24), index).replace(/\|/g, " "));

const CONNECTORS = new Set(["et", "puis", "ensuite", "apres", "aussi", "enfin", "plus"]);
const STOP = new Set([
  "de", "d", "du", "des", "la", "le", "les", "l", "a", "au", "aux", "en", "et", "puis", "avec", "sans", "pour", "par", "sur",
  "un", "une", "j", "je", "jai", "j'ai", "ai", "fait", "faits", "fais", "mes", "ma", "mon", "ce", "cette", "ces", "matin",
  "soir", "midi", "aujourd'hui", "aujourd", "hui", "serie", "series", "set", "sets", "fois", "x", "rep", "reps", "repetition",
  "repetitions", "kg", "kilo", "kilos", "seconde", "secondes", "sec", "s", "minute", "minutes", "min", "mn", "km", "m",
  "metre", "metres", "h", "heure", "heures", "tour", "tours", "plus", "encore", "tres", "bien", "super", "ensuite", "apres",
  "aussi", "enfin", "ok", "facile", "dur", "dure", "difficile", "correct", "rir", "reserve", "charge", "seance", "entrainement",
  "c'est", "c", "est", "y", "il", "on", "nous", "tout", "toute", "max", "maximum", "echec", "nuit", "dormi", "sommeil",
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
  /** @type {{sets?:number, reps?:number, kg?:number, sec?:number, m?:number, rir?:number, feel?:string}} */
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
  take(new RegExp(String.raw` (?:a|avec|@|charge de) (\d+(?:\.\d+)?)(?: (?:kg|kilos?|kilogrammes?))?(?= )(?! (?:${TIME}|${DIST}|reps?|repetitions?|fois|series?|x) )`), m => (p.kg = Number(m[1])));
  if (p.kg === undefined) take(/ (\d+(?:\.\d+)?) (?:kg|kilos?|kilogrammes?) /, m => (p.kg = Number(m[1])));
  take(/ rir (\d+) | (\d+) (?:(?:reps?|repetitions?) )?en reserve /, m => (p.rir = Number(m[1] ?? m[2])));
  take(/ (?:tres |trop )?facile /, () => (p.feel = "facile"));
  take(/ (?:tres )?(?:dur|dure|difficile|galere) /, () => (p.feel = "dur"));
  take(/ (?:correct|correcte|ca va) /, () => (p.feel = "correct"));
  take(new RegExp(String.raw` (\d+) (?:minutes?|min|mn) (\d{1,2})(?: (?:secondes?|sec|s))? `), m => (p.sec = Number(m[1]) * 60 + Number(m[2])));
  take(new RegExp(String.raw` (\d+) (?:x|fois|series? de|series? d|sets? de|tours? de|series?|sets?|tours?) (\d+(?:\.\d+)?)(?: (${TIME}|${DIST}|reps?|repetitions?))? `), m => {
    p.sets = Number(m[1]);
    value(Number(m[2]), m[3]);
  });
  if (p.sets === undefined) take(/ (\d+) (?:series?|sets?|tours?) /, m => (p.sets = Number(m[1])));
  if (p.reps === undefined && p.sec === undefined && p.m === undefined) {
    take(new RegExp(String.raw` (\d+(?:\.\d+)?)(?: (${TIME}|${DIST}|reps?|repetitions?|fois))? `), m => value(Number(m[1]), m[2] === "fois" ? undefined : m[2]));
  }
  return p;
}

/** @param {{sets?:number, reps?:number, kg?:number, sec?:number, m?:number}} p */
const hasNumbers = p => p.reps !== undefined || p.kg !== undefined || p.sec !== undefined || p.m !== undefined || p.sets !== undefined;

/**
 * Analyse locale d'une dictée (sans IA). Reconnaît : séries (« squat 4x8 à 60 », « 3 séries de 12 pompes »,
 * « gainage 3 fois 45 secondes », « course 5 km »), séance terminée (« séance finie, effort 7 »), pesée (« pesée 72,5 »),
 * sommeil et énergie (« mal dormi, crevé », « dormi 7h30 »), douleur notée (« mal au genou 6/10 » ; sans note :
 * message au coach), repas (via parseMeal), habitudes du contexte, message au coach (« dis à mon coach que… »).
 * Signal grave : `{ danger:true, kind }` et aucune action.
 * @param {unknown} text
 * @param {DicteeCtx} [ctx]
 * @returns {{ actions:Action[], reply:string, label:'analyse locale', danger?:true, kind?:DangerKind }}
 */
export function localDictee(text, ctx = {}) {
  const label = /** @type {'analyse locale'} */ ("analyse locale");
  try {
    const src = typeof text === "string" ? text.slice(0, 2000) : "";
    const danger = detectDanger(src);
    if (danger) return { actions: [], reply: "", label, danger: true, kind: danger.kind };
    const c = isObj(ctx) ? /** @type {DicteeCtx} */ (ctx) : {};
    const { n, map } = normMap(src);
    let s = n.replace(/(\d),(?=\d)/g, "$1.").replace(/[\n;!?]|\.(?!\d)|,/g, "|");
    const orig = (/** @type {number} */ a, /** @type {number} */ b) => src.slice(map[a], map[Math.min(b, map.length - 1)]);
    const blank = (/** @type {number} */ a, /** @type {number} */ b) => {
      s = s.slice(0, a) + "|".repeat(Math.max(0, b - a)) + s.slice(b);
    };
    /** @type {Record<string, any>[]} */
    const raw = [];
    /** @type {Record<string, any>} */
    const forme = {};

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

    // 2. Douleur : zone connue + note sur 10 → forme.pain ; sans note → message au coach.
    const painRe = new RegExp(String.raw`\b(?:(?:un peu |tres |trop |grave |super )?mal|douleurs?|gene|douloureux|douloureuse)(?: (\d{1,2}) ?(?:\/|sur) ?10)? (?:(?:au|aux|a la|a l'|a l|a|dans le|dans la|dans les|du|de la|de l'|des|le|la|les|l')\s?)?(${ZONE_ALT})\b`, "g");
    for (const m of [...s.matchAll(painRe)]) {
      const start = /** @type {number} */ (m.index);
      let end = start + m[0].length;
      if (negated(s, start)) continue;
      const zone = zoneOf(m[2]);
      let score = m[1] !== undefined ? Number(m[1]) : undefined;
      if (score === undefined) {
        const after = s.slice(end).match(/^[^|\d]{0,20}?\b(\d{1,2}|(?:zero|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)) ?(?:\/|sur) ?10\b/);
        if (after) {
          score = numOf(after[1]);
          end += after[0].length;
        }
      }
      const allowed = Array.isArray(c.zones) && c.zones.length ? c.zones : ZONE_IDS;
      if (zone && score !== undefined && allowed.includes(zone)) raw.push({ type: "forme", pain: { zone, score } });
      else raw.push({ type: "note_coach", text: `${cap(clean(orig(start, end), 200))}.` });
      blank(start, end);
    }

    // Autre douleur ou gêne (« mal à la tête », « mal aux jambes ») : message au coach, jamais une action de forme.
    const otherPain = /\b(?:(?:un peu |tres |trop |grave |super )?mal|douleurs?|gene)(?: \d{1,2} ?(?:\/|sur) ?10)? (?:(?:au|aux|a la|a l'|a l|a|dans le|dans la|dans les|de|du|des)\s?)?(?:tete|ventre|gorge|dents?|jambes?|bras|cuisses?|fesses?|pecs|pectoraux|muscles?|articulations?|partout|cotes?|mains?|doigts?|orteils?|tendons?|quadriceps|quadris?|biceps|triceps|adducteurs?)\b(?:[^|\d]{0,20}?\b\d{1,2} ?(?:\/|sur) ?10\b)?/g;
    for (const m of [...s.matchAll(otherPain)]) {
      const start = /** @type {number} */ (m.index);
      if (negated(s, start)) continue;
      raw.push({ type: "note_coach", text: `${cap(clean(orig(start, start + m[0].length), 200))}.` });
      blank(start, start + m[0].length);
    }

    // 3. Pesée.
    for (const m of [...s.matchAll(/\b(?:pesee|pese|poids(?! du corps)|balance)\b[^|\d]{0,15}?(\d{2,3}(?:\.\d{1,2})?)(?: ?(?:kg|kilos?|kilogrammes?))?/g)]) {
      raw.push({ type: "poids", kg: Number(m[1]) });
      blank(/** @type {number} */ (m.index), /** @type {number} */ (m.index) + m[0].length);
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

    // 5. Séance terminée (+ effort sur 10).
    const doneRe = /\b(?:(?:j'ai |jai )?(?:fini|termine|boucle|valide)(?: ma| la| mon| cette)? (?:seance|entrainement|training|sortie)(?: du jour)?|(?:seance|entrainement|training)(?: du jour)? (?:finie?|terminee?|bouclee?|faite|validee?|dans la boite))\b/g;
    const done = [...s.matchAll(doneRe)];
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

    // 6. Séries : un nom d'exercice (séance du jour ou bibliothèque) et des chiffres autour.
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
    /** @type {Record<string, any>|null} */
    let prevSerie = null;
    for (const frag of fragments(s)) {
      // « squat 4x8 à 60, facile » : le ressenti seul dans le morceau suivant va à la série précédente.
      const feelOnly = frag.text.trim().match(/^(?:(?:et|c'etait|c'est|c etait|c est|mais) )?(?:(?:tres|trop|assez|plutot|super) )?(facile|dur|dure|difficile|correct|correcte)$/);
      if (feelOnly && prevSerie && !prevSerie.feel) {
        prevSerie.feel = feelOnly[1] === "facile" ? "facile" : /^correcte?$/.test(feelOnly[1]) ? "correct" : "dur";
        blank(frag.start, frag.start + frag.text.length);
        prevSerie = null;
        continue;
      }
      prevSerie = null;
      const toks = [...frag.text.matchAll(/[a-z][a-z'-]*|\d+(?:\.\d+)?/g)].map(m => ({ t: m[0], a: frag.start + /** @type {number} */ (m.index), b: frag.start + /** @type {number} */ (m.index) + m[0].length }));
      const isName = (/** @type {{t:string}} */ w) => /^[a-z]/.test(w.t) && !Number.isFinite(wordValue(w.t)) && w.t.length >= 2;
      // Une série a toujours un chiffre : on ne cherche un exercice qu'à moins de 8 mots d'un nombre (plus rapide, plus sûr).
      const numeric = toks.map(w => /\d/.test(w.t) || Number.isFinite(wordValue(w.t)));
      if (!numeric.includes(true)) continue;
      const nearNumber = (/** @type {number} */ i) => numeric.some((v, k) => v && Math.abs(k - i) <= 8);
      /** @type {{i:number, j:number, name:string, exId?:string, itemId?:string}[]} */
      const anchors = [];
      for (let i = 0; i < toks.length;) {
        if (!nearNumber(i)) {
          i++;
          continue;
        }
        let found = null;
        for (let len = Math.min(4, toks.length - i); len >= 1 && !found; len--) {
          const win = toks.slice(i, i + len);
          if (!win.every(isName) || STOP.has(win[0].t) || STOP.has(win[len - 1].t)) continue;
          const words = win.map(w => w.t).join(" ");
          const ex = exerciseOf(words);
          const item = itemFor(words, ex?.id);
          if (item) found = { i, j: i + len, name: item.name, exId: item.exerciseId || ex?.id, itemId: item.id };
          else if (ex) found = { i, j: i + len, name: ex.name, exId: ex.id };
        }
        if (found) {
          anchors.push(found);
          i = found.j;
        } else i++;
      }
      let cursor = 0;
      for (let k = 0; k < anchors.length; k++) {
        const A = anchors[k];
        const nextStart = k + 1 < anchors.length ? anchors[k + 1].i : toks.length;
        let from = cursor;
        for (let x = cursor; x < A.i; x++) if (CONNECTORS.has(toks[x].t)) from = x + 1;
        let to = A.j;
        while (to < nextStart && !CONNECTORS.has(toks[to].t)) to++;
        const beforeToks = toks.slice(from, A.i), afterToks = toks.slice(A.j, to);
        const p = parsePrescription(beforeToks.map(w => w.t));
        const q = parsePrescription(afterToks.map(w => w.t));
        for (const [key, v] of Object.entries(q)) if (/** @type {any} */ (p)[key] === undefined) /** @type {any} */ (p)[key] = v;
        cursor = to;
        if (!hasNumbers(p)) continue;
        prevSerie = { type: "serie", exercise: A.name, ...(A.itemId ? { itemId: A.itemId } : {}), ...(A.exId ? { exerciseId: A.exId } : {}), ...p };
        raw.push(prevSerie);
        const first = beforeToks.find(w => /\d/.test(w.t) || Number.isFinite(wordValue(w.t))) ?? toks[A.i];
        const last = afterToks.length ? afterToks[afterToks.length - 1] : toks[A.j - 1];
        blank(first.a, last.b);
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
    const MEAL_CUE = /\b(?:mange|mangee|manger|repas|petit dej|petit-dej|petit dejeuner|petit-dejeuner|dejeuner|dejeune|diner|dine|gouter|collation|en-cas|encas|snack)\b/;
    let leftover = 0;
    for (const frag of fragments(s)) {
      const t = frag.text.replace(/^[\s'-]*(?:(?:et|puis|ensuite|apres|aussi|enfin|j'ai|jai|ai|j)\s+)+/, "").trim();
      if (!/[a-z]{3,}/.test(t)) continue;
      const text0 = clean(orig(frag.start, frag.start + frag.text.length), 300);
      const cue = MEAL_CUE.test(t);
      const meal = parseMeal(text0);
      if (meal && meal.items.length && meal.kcal > 0 && (cue || meal.confidence === "haute" || meal.items.length >= 2)) {
        raw.push({ type: "repas", label: meal.label, ...(isNum(meal.kcal) ? { kcal: Math.round(meal.kcal) } : {}), ...(isNum(meal.protein) ? { protein: Math.round(meal.protein) } : {}) });
      } else if (cue) {
        const lbl = clean(text0.replace(/^\s*(?:(?:et|puis|ensuite|apr[eè]s|aussi|enfin)\s+)*(?:(?:j'ai|j’ai|on a|ai)\s+)?(?:mang[ée]|manger)\s*(?::\s*)?/i, ""), 120);
        if (lbl) raw.push({ type: "repas", label: cap(lbl) });
        else leftover++;
      } else if (t.split(/\s+/).some(w => w.length >= 3 && !STOP.has(w))) leftover++;
    }

    const { ok, rejected } = validateActions(raw, c);
    const partial = leftover > 0 || rejected.length > 0;
    const reply = ok.length
      ? `J'ai reconnu ${plural(ok.length, "saisie")}${partial ? " ; une partie n'a pas été comprise" : ""}. Vérifie avant de valider.`
      : "Je n'ai rien reconnu. Tu peux le saisir à la main.";
    return { actions: ok, reply, label };
  } catch {
    return { actions: [], reply: "Je n'ai rien reconnu. Tu peux le saisir à la main.", label };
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

/**
 * Résumé du bilan de la semaine en 3 phrases, à partir des chiffres et des réponses (aucune interprétation).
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
    else s1 = `${who} n'avait pas de séance prévue cette semaine.`;

    const p2 = [];
    if (isNum(m.tonnage) && m.tonnage > 0) {
      let t = `${num(Math.round(m.tonnage), 0)} kg soulevés au total`;
      if (isNum(m.tonnagePrev) && m.tonnagePrev > 0) {
        const d = Math.round(((m.tonnage - m.tonnagePrev) / m.tonnagePrev) * 100);
        t += d === 0 ? " (stable sur une semaine)" : ` (${signed(d, 0)} % sur une semaine)`;
      }
      p2.push(t);
    }
    const prs = Array.isArray(m.prs) ? m.prs.filter(isObj) : [];
    if (prs.length) {
      const one = (/** @type {Record<string, any>} */ r) => `${low(clean(r.name, 60))}${isNum(r.kg) ? ` à ${num(r.kg, 2)} kg` : ""}${isNum(r.reps) ? ` × ${r.reps}` : ""}`;
      p2.push(`${prs.length > 1 ? `${prs.length} records` : "un record"} (${joinFr(prs.slice(0, 2).map(one))}${prs.length > 2 ? "…" : ""})`);
    }
    if (isNum(m.weightAvg)) {
      let t = `poids moyen ${num(m.weightAvg, 1)} kg`;
      if (isNum(m.weightPrevAvg)) {
        const d = Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10;
        t += d === 0 ? " (stable)" : ` (${signed(d, 1)} kg)`;
      }
      p2.push(t);
    }
    const s2 = p2.length ? `${cap(joinFr(p2))}.` : "Pas de charge ni de pesée enregistrée cette semaine.";

    const p3 = [];
    if (isNum(m.readinessAvg)) p3.push(`forme moyenne ${num(m.readinessAvg, 1)}/3`);
    const pains = Array.isArray(m.pains) ? m.pains.filter(p => isObj(p) && isNum(p.score) && typeof p.zone === "string") : [];
    if (pains.length) {
      const top = pains.reduce((x, y) => (y.score > x.score ? y : x));
      p3.push(pains.length === 1 ? `une douleur ${zoneAu(top.zone)} (${top.score}/10)` : `${pains.length} douleurs signalées, jusqu'à ${top.score}/10 ${zoneAu(top.zone)}`);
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
 * Réponse sans IA à une question de l'élève : elle propose de la transmettre au coach (`toCoach:true`, l'élève la transmet d'un geste).
 * Sans prénom de coach (mode solo), rien n'est transmis : `toCoach:false`.
 * Signal grave : `{ danger:true, kind }` (afficher l'écran d'arrêt).
 * @param {unknown} text
 * @param {{ coachFirstName?:string }} [ctx]
 * @returns {{ reply:string, toCoach:boolean, label:'réponse automatique', danger?:true, kind?:DangerKind }}
 */
export function localAnswer(text, ctx = {}) {
  const label = /** @type {'réponse automatique'} */ ("réponse automatique");
  const d = detectDanger(typeof text === "string" ? text : "");
  const coach = clean(isObj(ctx) ? ctx.coachFirstName : "", 40);
  if (d) return { reply: "", toCoach: !!coach, label, danger: true, kind: d.kind };
  if (!coach) return { reply: "Je ne peux pas te répondre pour le moment : l'IA n'est pas disponible. Réessaie un peu plus tard.", toCoach: false, label };
  return { reply: `Je ne peux pas te répondre pour le moment. Transmets ta question à ${coach} : tu auras sa réponse dans le fil.`, toCoach: true, label };
}
