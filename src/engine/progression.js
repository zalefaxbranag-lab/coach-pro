// @ts-check
/**
 * Progression des charges selon la règle du coach, et records.
 * - double progression : toutes les séries en haut de la fourchette avec « correct/facile » (ou RIR ≥ 1) → charge +1 cran
 *   (incrément de l'exercice : 2,5 kg en bas du corps à la barre, 1 à 2 kg en haut du corps) et retour en bas de la
 *   fourchette ; sinon même charge et une répétition de plus ;
 * - linéaire : séance réussie → +1 cran ; deux échecs de suite → on redescend ;
 * - au ressenti : « facile » → +1 cran, « dur » → on garde.
 * Jamais de hausse quand l'appelant la bloque (douleur sur la zone ce jour-là, séance prudente, hausse non validée), ni la
 * première fois depuis une coupure : plus léger, puis une remontée à mi-chemin (engine/reprise.js, `backTarget`).
 * Un exercice nouveau dans le programme mais déjà fait ailleurs garde sa mémoire (`knownTarget`).
 * Une charge (ou une durée) changée à la main par le coach pour un élève est la cible de sa prochaine séance, même avec
 * un historique, jusqu'à ce qu'il l'ait faite (`coachSetting`) ; la progression repart ensuite de ce qui a été fait.
 * Une charge en « % du max » suit le plan du coach, pas la progression : pourcentage × max de l'élève (`pctTarget`,
 * engine/max.js) ; ses hausses sont celles du plan, elles n'attendent pas d'accord.
 */
import { getExercise } from "../domain/exercises.js";
import { diffPrograms } from "../domain/program.js";
import { fmtKg, num, secTxt, roundSec } from "./util.js";
import { normRules, isNum, isKey, round05, dn, logsOf, visitsOf, setsOf, countsForAgenda, logDays, clientOf, daysOf, rulesOf, todayOf, tzOf, shift, programStart, dayKeyOf, dayWord } from "./util.js";
import { painOn, zoneAu } from "./readiness.js";
import { strongPains } from "./exam.js";
import { careSince } from "./care.js";
import { MINUTE_MAX } from "./dose.js";
import { deNom } from "./words.js";
import { plural, pluralWord } from "../lib/format.js";
import { pausesOf } from "./pause.js";
import { breakFor, breakWords, choiceKnown, climbKg, lastBreak, repriseCut } from "./reprise.js";
import { byPercent, maxRef, missedReps, provenOf } from "./max.js";
import { BAR_KG, canLoad, firstLoad, minKg } from "./weights.js";

/** Entier à la française (« 1 200 »). @param {number} n */
const n0 = n => num(n, 0);
/** « 8 répétitions », « 1 répétition propre » @param {number} n @param {string} [adj] */
const repsTxt = (n, adj = "") => `${plural(n, "répétition")}${adj ? ` ${pluralWord(n, adj)}` : ""}`;

/** Consigne d'un exercice de mobilité, selon son type (jamais de conseil de progression). */
const MOBILITY_WHY = /** @type {Record<string, string>} */ ({
  mobilite: "En douceur, dans une amplitude confortable.",
  etirement: "Étire en douceur, sans douleur.",
  respiration: "Respire lentement, sans forcer.",
  equilibre: "Cherche la stabilité, un appui à portée de main.",
});

/** @typedef {import("../lib/types.js").Item} Item */
/** @typedef {import("../lib/types.js").SetLog} SetLog */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../domain/exercises.js").Exercise} Exercise */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Block} Block */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {{ date:string, logId:string, mode:string, by:string, sets:SetLog[], deload?:boolean, reprise?:boolean }} HistEntry
 * reprise : séance de reprise après une coupure (engine/reprise.js). */
/**
 * kind « choisie » : charge ou durée choisie à la main par le coach pour cet élève (`coachSetting`) ; « reprise » : première
 * fois depuis une coupure, plus léger que la dernière fois (`backTarget`) ; « pourcent » : pourcentage de son max
 * (`pctTarget`). `of` : le max retenu et le pourcentage du plan, quand la charge en vient. `say` : raison à dire même à un
 * débutant (Essentiel n'en montre pas d'ordinaire) : la charge change et il faut savoir pourquoi.
 * @typedef {{ kg?:number, reps?:number, sec?:number, m?:number, rir?:number, why:string,
 *   kind:'premiere'|'calibrage'|'hausse'|'maintien'|'reps'|'baisse'|'prevu'|'choisie'|'reprise'|'pourcent', increase:boolean, held?:boolean,
 *   lastKg?:number, last?:{date:string, sets:{kg?:number, reps?:number, sec?:number, m?:number}[]},
 *   of?:import("./max.js").MaxRef & { pct:number }, say?:boolean }} Target
 */

/** Cran de charge d'un exercice. @param {Exercise|undefined|null} ex */
export function incrementFor(ex) {
  if (ex && isNum(ex.incrementKg) && ex.incrementKg > 0) return ex.incrementKg;
  return ex && ex.region === "bas" ? 2.5 : 1;
}
/** « 2,5 kg » sans signe. @param {number} n */
const kgTxt = n => fmtKg(n);

/**
 * Historique d'un exercice de séance, du plus ancien au plus récent (au plus `max` séances, 6 mois en arrière ; les
 * séances de semaine allégée, marquées `deload`, sont rendues en plus et ne servent jamais de référence).
 * itemId null : toutes les séries de cet exercice, quel que soit l'item (exercice de remplacement).
 * @param {Record<string, Day>} days @param {string|null} itemId @param {string|null|undefined} exerciseId
 * @param {string} beforeKey  jour exclu (on regarde avant) @param {number} [max] @param {string} [itemExerciseId]
 * @returns {HistEntry[]}
 */
export function itemHistory(days, itemId, exerciseId, beforeKey, max = 3, itemExerciseId) {
  /** @type {HistEntry[]} */
  const out = [];
  const end = dn(beforeKey);
  let extra = 0; // séances de semaine allégée : rendues, mais hors du compte `max`
  for (const e of logDays(days)) {
    if (e.d >= end) continue;
    if (e.d < end - 180 || out.length - extra >= max) break;
    const idx = dayIndex(e.day);
    for (let i = idx.length - 1; i >= 0 && out.length - extra < max; i--) {
      const l = idx[i].log;
      const sets = pickSets(idx[i], itemId, exerciseId, itemExerciseId);
      if (!sets || !sets.length) continue;
      /** @type {HistEntry} */
      const h = { date: e.key, logId: l.id, mode: l.mode || "normale", by: l.by || "eleve", sets };
      if (l.deload === true) { h.deload = true; extra++; } // semaine allégée : gardée pour l'affichage, hors du compte
      if (l.reprise) h.reprise = true; // reprise après une coupure : prudente sans douleur, elle ne retient pas la suite
      out.push(h);
    }
  }
  const res = out.reverse();
  /** @type {any} */ (res)[HIST_SRC] = /** @type {HistSrc} */ ({ days, itemId, exerciseId, itemExerciseId, beforeKey });
  return res;
}

/**
 * D'où vient un historique rendu par `itemHistory` : pour relire, au-delà de ses trois dernières séances, tout ce qui a
 * été fait depuis un choix du coach (`coachSetting`). Noté sur le tableau rendu, sous une clé symbole (hors JSON, hors
 * itération) : plus léger qu'une WeakMap pour une fonction appelée des milliers de fois par calcul du monde de démo
 * (tests/demo/perf.test.js).
 * @typedef {{days:Record<string, Day>, itemId:string|null, exerciseId:string|null|undefined, itemExerciseId:string|undefined, beforeKey:string}} HistSrc
 */
const HIST_SRC = Symbol("itemHistory");

/**
 * Séries d'un journal pour un exercice de séance (itemId), ou pour un exercice quel que soit l'item (itemId null),
 * ou toutes (ni l'un ni l'autre). undefined : aucune.
 * @param {LogIndex} ix @param {string|null} itemId @param {string|null|undefined} exerciseId @param {string} [itemExerciseId]
 * @returns {SetLog[]|undefined}
 */
function pickSets(ix, itemId, exerciseId, itemExerciseId) {
  if (itemId) {
    const list = ix.byItem.get(itemId);
    if (!list) return undefined;
    return exerciseId ? list.filter(s => (s.exerciseId || itemExerciseId) === exerciseId) : list.slice();
  }
  if (exerciseId) {
    const list = ix.byEx.get(exerciseId);
    return list ? list.slice() : undefined;
  }
  return setsOf(ix.log);
}

/** @typedef {{ log:SessionLog, byItem:Map<string, SetLog[]>, byEx:Map<string, SetLog[]> }} LogIndex */
/** @type {WeakMap<object, LogIndex[]>} */
const DAY_INDEX = new WeakMap();
/**
 * Séries d'une journée regroupées par item et par exercice, journal par journal (séances qui comptent seulement).
 * Mémo par objet jour (immuable).
 * @param {Day} day @returns {LogIndex[]}
 */
function dayIndex(day) {
  let v = DAY_INDEX.get(day);
  if (v) return v;
  v = [];
  for (const l of visitsOf(day)) {
    if (!countsForAgenda(l)) continue;
    /** @type {Map<string, SetLog[]>} */
    const byItem = new Map();
    /** @type {Map<string, SetLog[]>} */
    const byEx = new Map();
    for (const s of setsOf(l)) {
      if (typeof s.itemId === "string") { const a = byItem.get(s.itemId); if (a) a.push(s); else byItem.set(s.itemId, [s]); }
      if (typeof s.exerciseId === "string" && s.exerciseId) { const a = byEx.get(s.exerciseId); if (a) a.push(s); else byEx.set(s.exerciseId, [s]); }
    }
    v.push({ log: l, byItem, byEx });
  }
  DAY_INDEX.set(day, v);
  return v;
}

/** @param {SetLog} s */
const feelOk = s => s.feel !== "dur" && (!isNum(s.rir) || s.rir >= 1);
/** @param {SetLog} s */
const isEasy = s => s.feel === "facile" || (isNum(s.rir) && s.rir >= 3);
/** @param {SetLog} s */
const isHard = s => s.feel === "dur" || (isNum(s.rir) && s.rir < 1);

/**
 * Premier poids, sans charge prévue par le coach (« calibrage »). Niveau Essentiel : un repère concret selon le matériel,
 * jamais une charge cible (EQ-05, ED-11) : commencer léger, et monter un peu à la série suivante si c'est facile. Autres
 * niveaux : la règle des deux dernières répétitions. `hold` : pas de poids en plus aujourd'hui (séance prudente,
 * douleur, semaine allégée) : le même premier poids pour toutes les séries, jamais « prends un peu plus » (EN-04).
 * Un exercice à la barre qui se fait aussi au sol, sans poids (hip thrust → pont fessier) le dit (EN-11).
 * @param {Exercise|null|undefined} ex @param {string} [level] @param {boolean} [hold]
 */
export function calibrageWhy(ex, level, hold = false) {
  if (level !== "essentiel") {
    return hold ? "Première fois : choisis une charge légère, que tu soulèves sans forcer, et garde-la pour toutes tes séries."
      : "Première fois : choisis une charge où les deux dernières répétitions sont dures mais propres.";
  }
  const gear = new Set(ex ? ex.equipment : []);
  const then = hold ? "Garde ce poids pour toutes tes séries aujourd'hui." : "Si c'est facile jusqu'au bout, prends un peu plus à la série suivante.";
  if (gear.has("halteres") || gear.has("kettlebell")) {
    const each = ex && ex.perHand && gear.has("halteres") ? " par haltère" : "";
    return `Première fois : commence léger, 2 à 4 kg${each} (une bouteille d'eau d'1,5 L pèse 1,5 kg). ${then} Pas de poids ? Fais-le sans, c'est très bien aussi.`;
  }
  if (gear.has("barre")) {
    const floor = ex && ex.pattern === "pont" ? " Pas de barre ? Fais-le au sol, sans poids." : "";
    return `Première fois : commence avec la barre seule, sans disque. ${then}${floor}`;
  }
  if (gear.has("machine") || gear.has("poulie")) return `Première fois : commence par la plaque la plus légère. ${then}`;
  return `Première fois : commence léger. ${then}`;
}

/** Résumé d'une séance passée pour l'affichage. @param {HistEntry} h */
const summary = h => ({ date: h.date, sets: h.sets.map(s => { const o = {}; if (isNum(s.kg)) o.kg = s.kg; if (isNum(s.reps)) o.reps = s.reps; if (isNum(s.sec)) o.sec = s.sec; if (isNum(s.m)) o.m = s.m; return o; }) });

/* ---------------- Choix du coach pour un élève ---------------- */

/**
 * Séries faites après l'instant `at` (séances normales ou prudentes, hors semaine allégée), séance par séance : toutes
 * celles depuis `at`, pas seulement les trois dernières séances de l'historique, quand il vient de `itemHistory`.
 * Une série sans heure compte comme faite avant.
 * @param {HistEntry[]} hist @param {number} at @returns {SetLog[][]}
 */
function setsSince(hist, at) {
  /** @type {SetLog[][]} */
  const out = [];
  /** @type {HistSrc|undefined} */
  const src = Array.isArray(hist) ? /** @type {any} */ (hist)[HIST_SRC] : undefined;
  if (src) {
    const end = dn(src.beforeKey);
    const from = Math.floor(at / 864e5) - 1; // jour de `at`, à un fuseau près
    for (const e of logDays(src.days)) {
      if (e.d >= end) continue;
      if (e.d < from) break;
      for (const ix of dayIndex(e.day)) {
        if (ix.log.mode === "legere" || ix.log.deload === true) continue;
        const sets = (pickSets(ix, src.itemId, src.exerciseId, src.itemExerciseId) || []).filter(x => isNum(x.at) && x.at > at);
        if (sets.length) out.push(sets);
      }
    }
    return out;
  }
  for (const h of Array.isArray(hist) ? hist : []) {
    if (!h || h.mode === "legere" || h.deload || !Array.isArray(h.sets)) continue;
    const sets = h.sets.filter(x => x && isNum(x.at) && x.at > at);
    if (sets.length) out.push(sets);
  }
  return out;
}
/** Plus grande valeur notée d'un champ dans des séries (0 si aucune). @param {SetLog[]} sets @param {'kg'|'sec'} k */
const topOf = (sets, k) => Math.max(0, ...sets.map(x => (isNum(x[k]) ? /** @type {number} */ (x[k]) : 0)));

/**
 * Réglages choisis à la main par le coach pour cet élève, encore en vigueur : la charge `kg` (choisie à `kgAt`) et la
 * durée tenue `sec` (choisie à `secAt`). Chacun reste la cible tant que l'élève n'a pas fait une séance (normale ou
 * prudente) depuis ce choix à cette valeur ou en dessous ; ensuite la progression repart de ce qui a vraiment été
 * fait. Une séance faite au-dessus (plus lourd, plus long) ne l'efface pas : une baisse décidée par le coach n'est
 * jamais remplacée par une hausse automatique avant que l'élève ait fait la séance à cette charge.
 * @param {Item|null|undefined} item @param {HistEntry[]} hist  historique de cet exercice (`itemHistory`)
 * @returns {{ kg?:number, sec?:number }}
 */
export function coachSetting(item, hist) {
  /** @type {{ kg?:number, sec?:number }} */
  const out = {};
  if (!item) return out;
  const it = /** @type {Item} */ (item);
  if (isNum(it.kg) && it.kg >= 0 && isNum(it.kgAt)) {
    const k = it.kg, at = it.kgAt;
    if (!setsSince(hist, at).some(sets => topOf(sets, "kg") <= k)) out.kg = k;
  }
  if (isNum(it.sec) && it.sec > 0 && isNum(it.secAt)) {
    const k = it.sec, at = it.secAt;
    if (!setsSince(hist, at).some(sets => topOf(sets, "sec") <= k)) out.sec = k;
  }
  return out;
}

/**
 * Historique sans les séries d'avant le choix du coach dans la séance où il est tombé (séance en cours au moment du
 * changement) : la progression repart de ce qui a été fait depuis. Même tableau si rien ne change.
 * @param {HistEntry[]} hist @param {Item} item @returns {HistEntry[]}
 */
function sinceChoice(hist, item) {
  const at = Math.max(isNum(item.kgAt) ? item.kgAt : -Infinity, isNum(item.secAt) ? item.secAt : -Infinity);
  if (!Number.isFinite(at) || !Array.isArray(hist)) return hist;
  let changed = false;
  const out = hist.map(h => {
    if (!h || !Array.isArray(h.sets)) return h;
    const after = h.sets.filter(x => x && isNum(x.at) && x.at > at);
    if (!after.length || after.length === h.sets.length) return h;
    changed = true;
    return { ...h, sets: after };
  });
  return changed ? out : hist;
}

/** « par haltère » quand la charge se lit dans chaque main (même règle que la séance de l'élève). @param {Exercise|null|undefined} ex */
const handOf = ex => (ex && ex.perHand ? " par haltère" : "");

/** Séances qui servent de référence : normales ou prudentes, ni légères, ni de semaine allégée. @param {HistEntry[]} hist */
export const usableOf = hist => (Array.isArray(hist) ? hist : []).filter(h => h && h.mode !== "legere" && !h.deload && Array.isArray(h.sets) && h.sets.length);

/**
 * Coupure de l'exercice le jour de la séance (`breakFor`) : `days`, jours depuis la dernière fois ; `cut`, part de charge à
 * retirer ; `whole` : l'élève ne s'est pas entraîné du tout ; `chosen` : la charge choisie par le coach l'a été en
 * connaissance de cause (`choiceKnown`).
 * @typedef {{ days:number, cut:number, whole?:boolean, chosen:boolean }} Back
 */
/**
 * Ce que la séance du jour, la fiche et l'éditeur savent en plus de l'historique de la ligne (`targetHelp`) :
 * - `elsewhere()` : historique du même exercice hors de cette ligne (autre programme, autre séance, ligne changée
 *   d'exercice), lu seulement quand la ligne n'a pas d'historique ;
 * - `back(last, own)` : coupure depuis `last`, dernière fois de l'exercice (`own` : faite sur cette ligne) ; null sinon ;
 * - `goal(last)` : après une reprise récente, la charge d'avant la coupure, vers laquelle remonter ; 0 sinon ;
 * - `loaded()` : dernière séance de l'exercice faite avec du poids, quand la dernière l'a été sans, et les jours depuis ;
 * - `noLoad` : rien pour charger dans le matériel noté (engine/weights.js) : pas de cible en kilos ;
 * - `max(fixed)` : son max sur cet exercice (engine/max.js), lu seulement pour une charge en « % du max », et ses
 *   dernières séances ; `fixed` : max estimé figé au début du programme (« Avec mon accord »).
 * @typedef {{ elsewhere?: () => HistEntry[], back?: (last: string, own: boolean) => Back|null, goal?: (last: string) => number,
 *   loaded?: () => { entry: HistEntry, days: number }|null, noLoad?: boolean,
 *   max?: (fixed: boolean) => { ref: import("./max.js").MaxRef|null, recent: HistEntry[], lowOf: (itemId: string) => number|undefined } }} TargetHelp
 */

/** Toutes les séries en haut de la fourchette, au poids du corps : comment aller plus loin. */
const CORSER = " Pour plus de difficulté, descends plus lentement.";

/**
 * Cible de la prochaine fois pour un exercice.
 * @param {HistEntry[]} hist  séances passées de cet exercice (ordre chronologique)
 * @param {Item} item  prescription du coach
 * @param {CoachRules|null|undefined} rules
 * @param {{ exercise?:Exercise|null, hold?:string, ask?:boolean, same?:boolean, coachName?:string, block?:string, level?:string, help?:TargetHelp }} [opts]  hold : raison
 *   qui interdit une hausse aujourd'hui ; same : ni charge, ni répétition de plus (`afterStrong`) ; ask : cette raison est l'accord du coach, qu'un retour à une charge déjà faite
 *   n'attend pas ; coachName : qui a prévu la charge (sans lui, textes neutres : « Comme prévu
 *   dans ton programme. ») ; block : type du bloc (« mobilite » : échauffement, consigne de mobilité pour tout exercice) ;
 *   level : niveau de l'élève (« essentiel » : premier poids donné en repère concret, voir `calibrageWhy`) ; help : le
 *   même exercice fait ailleurs, et la coupure éventuelle (sans lui : la ligne seule, sans reprise)
 * @returns {Target}
 */
export function nextTarget(hist, item, rules, opts = {}) {
  const R = normRules(rules);
  const ex = opts.exercise === undefined ? getExercise(item && item.exerciseId) : opts.exercise;
  const set = coachSetting(item, hist);
  const help = opts.help;
  let own = true;
  // Charge en « % du max » : le plan du coach, dès que le max est connu ; sinon la première fois sert à le trouver.
  let t = help && help.max && !help.noLoad && byPercent(item, ex) && !isNum(set.kg) && opts.block !== "mobilite" ? pctTarget(hist, item, /** @type {Exercise} */ (ex), R, help, opts) : null;
  if (t) own = usableOf(hist).length > 0;
  else t = rawTarget(item ? sinceChoice(hist, item) : hist, item, R, ex, opts.coachName, opts.block, opts.level, set, help && help.goal, !!help && help.noLoad);
  // Fait sans poids la dernière fois (oubli, vacances, chez soi) alors qu'il l'était avant : son poids revient.
  let known = false;
  if (help && help.loaded && !help.noLoad && !t.of && t.last && t.kind !== "choisie" && !isNum(set.kg)) {
    const k = loadedTarget(t, hist, item, ex, R, help);
    if (k) { t = k; known = true; }
  }
  if (help && help.elsewhere && !t.last && !t.of && (t.kind === "calibrage" || (t.kind === "premiere" && isNum(t.reps) && !isNum(t.kg)))) {
    const k = knownTarget(t, help.elsewhere(), item, ex);
    if (k) { t = k; own = false; }
  }
  // Première fois depuis une coupure : plus léger que la dernière fois, jamais plus lourd (sauf choix du coach).
  if (help && help.back && t.last && !known && (t.kind !== "prevu" || (isNum(t.m) && !(ex && ex.region === "mobilite") && opts.block !== "mobilite"))) {
    const back = help.back(t.last.date, own);
    if (back) return backTarget(t, item, ex, R, back);
  }
  // Hausse retenue aujourd'hui : la charge de la dernière fois (celle choisie par le coach au-dessus aussi, venue d'une
  // séance sans charge : sans charge).
  if (opts.hold && t.increase && (isNum(t.lastKg) || t.kind === "choisie") && !(opts.ask && known)) {
    const range = rangeOf(item);
    /** @type {Target} */
    const out = { ...t, kg: t.lastKg || undefined, kind: "maintien", increase: false, held: true, why: opts.hold };
    if (t.lastKg === 0 && range) out.reps = range[1]; // sans poids la dernière fois : comme la dernière fois
    delete out.say;
    return out;
  }
  // Sans charge, la hausse se compte en secondes ou en répétitions : un jour où l'on n'augmente rien (semaine allégée, séance
  // prudente, douleur), la cible reste celle de la dernière fois. L'accord du coach, lui, ne porte que sur les charges.
  if (opts.hold && !opts.ask && t.kind === "reps" && !isNum(t.kg)) {
    const last = usableOf(hist).pop(), range = rangeOf(item), day = opts.hold.split(" : ")[0];
    if (last && isNum(t.sec)) {
      const sec = Math.min(t.sec, keepSec(last, isNum(item.sec) ? item.sec : 30, opts.block));
      return { ...t, sec, kind: "maintien", held: true, why: `${day} : ${secTxt(sec)} ${eachOf(item, opts.block)}, comme la dernière fois.` };
    }
    if (last && isNum(t.reps) && range) {
      const reps = Math.min(t.reps, Math.max(range[0], bestSets(last).reps));
      return { ...t, reps, kind: "maintien", held: true, why: `${day} : ${repsTxt(reps)} par série, comme la dernière fois.` };
    }
  }
  // Première fois après une douleur forte (`afterStrong`) : la même charge, et pas une répétition de plus.
  if (opts.same && t.kind === "reps" && isNum(t.kg) && isNum(t.reps)) {
    const last = usableOf(hist).pop(), range = rangeOf(item);
    return { ...t, reps: last && range ? Math.min(t.reps, Math.max(range[0], bestSets(last).reps)) : t.reps, kind: "maintien", held: true, why: opts.hold || t.why };
  }
  // Premier poids un jour sans hausse (séance prudente, douleur, semaine allégée) : jamais « prends un peu plus ».
  if (opts.hold && t.kind === "calibrage") return { ...t, why: calibrageWhy(ex, opts.level, true) };
  // Plan en « % du max », max pas encore connu : cette première charge servira à le calculer.
  if (t.kind === "calibrage" && help && help.max && byPercent(item, ex) && opts.level !== "essentiel") {
    return { ...t, why: `${t.why} Tes ${num(/** @type {number} */ (item.pct))} % du max seront calculés d'après cette séance.` };
  }
  // Un jour où l'on n'augmente rien : « corser » n'a pas sa place non plus.
  if (opts.hold && !opts.ask && t.why.endsWith(CORSER)) return { ...t, why: t.why.slice(0, -CORSER.length) };
  return t;
}

/**
 * Exercice fait sans poids la dernière fois, avec avant (`TargetHelp.loaded`) : la charge d'avant, allégée comme après une
 * coupure si elle date (`repriseCut`). null : la dernière fois sans poids a été dure, le coach l'a voulue sans charge
 * depuis, ou jamais fait avec.
 * @param {Target} t @param {HistEntry[]} hist @param {Item} item @param {Exercise|null|undefined} ex @param {CoachRules} R
 * @param {TargetHelp} help @returns {Target|null}
 */
function loadedTarget(t, hist, item, ex, R, help) {
  if (!ex || ex.load !== "charge" || ex.unit !== "reps") return null;
  const last = usableOf(hist).pop();
  const range = rangeOf(item);
  if (!last || !range || topOf(last.sets, "kg") > 0 || bestSets(last).reps < range[0] || !last.sets.every(feelOk)) return null;
  const was = /** @type {NonNullable<TargetHelp["loaded"]>} */ (help.loaded)();
  if (!was || (isNum(item.kgAt) && was.entry.sets.every(s => !isNum(s.at) || s.at <= /** @type {number} */ (item.kgAt)))) return null;
  const from = topOf(was.entry.sets, "kg"), inc = incrementFor(ex), hand = handOf(ex);
  // Une semaine de plus qu'une vraie coupure : un exercice fait une fois par semaine, sans poids une seule fois, n'a rien perdu.
  const cut = R.reprise === "meme" ? 0 : repriseCut(was.days - 7);
  const kg = Math.max(Math.min(from, minKg(ex)), round05(from - Math.round((from * cut) / inc) * inc));
  const why = kg < from ? `Avec du poids, il y a ${breakWords(was.days)} : ${kgTxt(from)}${hand}. On reprend à ${kgTxt(kg)}, le temps de te réhabituer.`
    : `Sans poids la dernière fois : on reprend à ${kgTxt(kg)}${hand}.`;
  return { ...t, kg, reps: range[0], lastKg: 0, kind: kg < from ? "reprise" : "maintien", increase: true, why, say: true };
}

/**
 * Un pourcentage du max en kilos, au cran le plus proche ; une barre ne descend pas sous elle-même.
 * @param {number} maxKg @param {number} pct @param {Exercise} ex
 */
export function percentKg(maxKg, pct, ex) {
  const inc = incrementFor(ex);
  const kg = round05(Math.round((maxKg * pct) / 100 / inc) * inc) || inc;
  return ex.equipment.includes("barre") && maxKg > BAR_KG ? Math.max(BAR_KG, kg) : kg;
}

/**
 * Charge en « % du max » (« 5 × 5 à 75 % du max ») : le pourcentage du plan appliqué au max de l'élève (engine/max.js), au
 * cran le plus proche. Une séance ratée la dernière fois : pas plus lourd aujourd'hui ; après des séances ratées ou une
 * reprise, la charge remonte vers celle du plan, la moitié du chemin à la fois (`climbKg`). null : max inconnu.
 * @param {HistEntry[]} hist  séances de cette ligne @param {Item} item @param {Exercise} ex @param {CoachRules} R
 * @param {TargetHelp} help @param {{ coachName?:string, level?:string }} opts @returns {Target|null}
 */
function pctTarget(hist, item, ex, R, help, opts) {
  const found = /** @type {NonNullable<TargetHelp["max"]>} */ (help.max)(!R.autoProgression);
  const max = found.ref;
  if (!max) return null;
  const pct = /** @type {number} */ (item.pct), inc = incrementFor(ex), hand = handOf(ex);
  const last = usableOf(hist).pop() || found.recent[found.recent.length - 1];
  const lastKg = last ? topOf(last.sets, "kg") : 0;
  const plan = percentKg(max.kg, pct, ex);
  const range = rangeOf(item);
  /** @type {Target} */
  const t = { kg: plan, kind: "pourcent", increase: false, why: "", of: { ...max, pct } };
  if (range) t.reps = range[0];
  if (isNum(item.rir)) t.rir = item.rir;
  if (last) t.last = summary(last);
  const words = opts.level === "essentiel";
  const said = max.tired ? `Deux séances très dures : ton max est estimé plus bas pour l'instant (${kgTxt(Math.round(max.kg))}).`
    : max.by === "coach" ? `ton max${opts.coachName ? `, noté par ${opts.coachName}` : ""} (${kgTxt(max.kg)})` : `ton max, estimé à ${kgTxt(Math.round(max.kg))}`;
  t.why = words ? `Charge calculée pour toi : ${kgTxt(plan)}${hand}.`
    : max.tired ? `${said} ${num(pct)} % : ${kgTxt(plan)}${hand}.` : `${num(pct)} % de ${said} : ${kgTxt(plan)}${hand}.`;
  if (!(lastKg > 0)) return t;
  t.lastKg = lastKg;
  if (plan <= lastKg) return t;
  if (last && missedReps(last, found.lowOf)) {
    return { ...t, kg: lastKg, why: `Séance dure la dernière fois : on garde ${kgTxt(lastKg)}${hand}${range ? `, vise ${repsTxt(range[0], "propre")}` : ""}.` };
  }
  t.increase = true;
  if ((help.goal && last && help.goal(last.date) > lastKg) || found.recent.slice(-4).some(h => missedReps(h, found.lowOf))) {
    const kg = climbKg(lastKg, plan, inc);
    if (kg < plan) return { ...t, kg, why: words ? `Charge calculée pour toi : ${kgTxt(kg)}${hand}.` : `On remonte vers les ${num(pct)} % de ton max (${kgTxt(plan)}) : ${kgTxt(kg)}${hand} cette fois.` };
  }
  return t;
}

/** Fourchette de répétitions d'un exercice (`[bas, haut]`), ou null. @param {Item|null|undefined} it @returns {[number, number]|null} */
function rangeOf(it) {
  const r = it && it.reps;
  if (!Array.isArray(r) || !isNum(r[0]) || !isNum(r[1])) return null;
  return [Math.max(1, Math.min(r[0], r[1])), Math.max(1, Math.max(r[0], r[1]))];
}
/**
 * Durée la plus longue visée pour un exercice prévu à `goal` secondes. Dans un bloc « Chaque minute », il reste toujours de
 * quoi souffler et changer d'exercice (ELV-01). @param {number} goal @param {string} [block]
 */
const capSec = (goal, block) => Math.max(goal, Math.min(goal * 2, block === "emom" ? MINUTE_MAX : 180));
/** « par série », ou « d'affilée » quand il n'y en a qu'une (vingt minutes de marche). @param {Item} it @param {string} [block] */
const eachOf = (it, block) => (block === "series" && !(isNum(it.sets) && it.sets > 1) ? "d'affilée" : "par série");
/** Le temps tenu la dernière fois, arrondi à une cible ronde, jamais sous la durée prévue. @param {HistEntry} last @param {number} goal @param {string} [block] */
function keepSec(last, goal, block) {
  const cap = capSec(goal, block), min = Math.min(...last.sets.map(s => (isNum(s.sec) ? s.sec : 0)));
  const held = Math.max(goal, Math.min(cap, min || goal)), near = roundSec(held);
  return held === goal ? goal : Math.max(goal, near <= cap ? near : roundSec(held, "down"));
}
/** Répétitions du meilleur poids d'une séance : ce poids, et le plus petit nombre fait avec lui. @param {HistEntry} h */
function bestSets(h) {
  const kg = topOf(h.sets, "kg");
  const reps = (kg > 0 ? h.sets.filter(x => (isNum(x.kg) ? x.kg : 0) === kg) : h.sets).map(x => (isNum(x.reps) ? x.reps : 0));
  return { kg, reps: reps.length ? Math.min(...reps) : 0 };
}

/**
 * Exercice nouveau sur cette ligne, mais déjà fait ailleurs (nouveau cycle, exercice remis, autre séance) : l'app s'en
 * souvient, jamais « Première fois : choisis une charge » pour un exercice fait depuis trois mois. Même charge si la
 * fourchette est à sa portée ; fourchette plus longue : une charge plus légère, estimée pour le haut de la fourchette
 * (formule d'Epley : charge × (1 + répétitions / 30), bornée à 15 répétitions). Jamais plus lourd que la dernière fois :
 * une hausse suit la progression, et l'accord du coach s'il l'a demandé. null : rien à reprendre.
 * @param {Target} t  cible sans mémoire (premier poids, ou répétitions du bas de la fourchette)
 * @param {HistEntry[]} other @param {Item} item @param {Exercise|null|undefined} ex @returns {Target|null}
 */
function knownTarget(t, other, item, ex) {
  const last = usableOf(other).pop();
  if (!last) return null;
  const best = bestSets(last);
  const range = rangeOf(item);
  if (!range) return null;
  const [lo, hi] = range;
  if (t.kind === "calibrage") {
    if (!(best.kg > 0)) return null;
    let kg = best.kg;
    if (best.reps > 0 && best.reps < lo) {
      const inc = incrementFor(ex);
      const able = (best.kg * (1 + Math.min(best.reps, 15) / 30)) / (1 + hi / 30);
      kg = Math.max(Math.min(best.kg, inc), round05(best.kg - Math.ceil((best.kg - able) / inc - 1e-9) * inc));
    }
    const did = `Déjà fait avec ${kgTxt(best.kg)}${handOf(ex)}${best.reps > 0 ? ` pour ${repsTxt(best.reps)}` : ""}`;
    const why = kg < best.kg ? `${did} : ${kgTxt(kg)} cette fois, pour en faire ${lo === hi ? n0(lo) : `${n0(lo)} à ${n0(hi)}`}.`
      : `${did} : on repart de là, vise ${repsTxt(lo)}.`;
    return { ...t, kg, reps: lo, lastKg: best.kg, kind: "maintien", increase: false, why, last: summary(last) };
  }
  // Sans charge : la dernière fois, dans la fourchette du jour.
  if (best.kg > 0 || best.reps <= lo) return null;
  const reps = Math.min(hi, best.reps);
  return { ...t, reps, kind: "maintien", increase: false, why: `Déjà fait : ${repsTxt(best.reps)} la dernière fois. Vise ${n0(reps)}.`, last: summary(last) };
}

/**
 * Première fois depuis une coupure (engine/reprise.js) : la charge, les répétitions ou la durée de la dernière fois, moins
 * la part de la coupure, au cran le plus proche (un poids déjà minuscule ne bouge pas ; une barre ne descend pas sous
 * elle-même). Une charge choisie par le coach en connaissance de cause passe telle quelle. Règle « meme » : comme la
 * dernière fois, sans hausse.
 * @param {Target} t @param {Item} item @param {Exercise|null|undefined} ex @param {CoachRules} R @param {Back} back @returns {Target}
 */
function backTarget(t, item, ex, R, back) {
  if (t.kind === "choisie" && back.chosen) return t;
  const cut = R.reprise === "meme" ? 0 : back.cut;
  // Coupure de tout l'entraînement : la séance dit déjà sa durée (« Tu reprends après 4 semaines sans séance »).
  const since = back.whole ? "Reprise" : `Première fois depuis ${breakWords(back.days)}`;
  const last = /** @type {NonNullable<Target["last"]>} */ (t.last);
  /** @type {Target} */
  const out = { ...t, kind: "reprise", increase: false };
  delete out.held;
  const from = t.kind === "choisie" ? (isNum(t.kg) ? t.kg : 0) : isNum(t.kg) && isNum(t.lastKg) ? Math.min(t.kg, t.lastKg) : isNum(t.lastKg) ? t.lastKg : 0;
  if (from > 0) {
    const inc = incrementFor(ex);
    let kg = round05(from - Math.round((from * cut) / inc) * inc);
    kg = Math.max(Math.min(from, minKg(ex)), kg); // jamais sous la barre seule, le premier poids de l'appareil…
    out.kg = kg;
    if (!back.whole) out.say = true;
    const range = rangeOf(item);
    if (range) out.reps = range[0];
    out.why = kg < from ? `${since} : ${kgTxt(kg)} au lieu de ${kgTxt(from)}${handOf(ex)}, le temps de te réhabituer.` : `${since} : on garde ${kgTxt(from)}${handOf(ex)}, sans forcer.`;
    return out;
  }
  const reps = last.sets.map(x => x.reps).filter(isNum), secs = last.sets.map(x => x.sec).filter(isNum);
  if (isNum(t.reps) && reps.length) {
    out.reps = Math.max(1, Math.round(Math.min(...reps) * (1 - cut)));
    out.why = `${since} : vise ${repsTxt(out.reps)}, sans forcer.`;
    return out;
  }
  if (isNum(t.sec) && secs.length) {
    const held = Math.min(t.sec, ...secs);
    out.sec = cut ? roundSec(held * (1 - cut)) : held;
    out.why = `${since} : vise ${secTxt(out.sec)}, sans forcer.`;
    return out;
  }
  if (isNum(t.m) && cut) {
    out.m = Math.max(Math.min(t.m, 100), Math.round((t.m * (1 - cut)) / 100) * 100);
    out.why = `${since} : un peu moins loin que prévu, sans forcer.`;
    return out;
  }
  return t;
}
/**
 * Charge d'un exercice juste avant une coupure récente (`lastBreak`), s'il a été refait depuis (`last`) ; 0 sinon.
 * @param {Record<string, Day>} D @param {string|null} itemId @param {string|null|undefined} exId @param {string} last
 * @param {string} before  jour exclu @param {string} [itemExerciseId]
 */
export function goalKg(D, itemId, exId, last, before, itemExerciseId) {
  const br = lastBreak(D, before);
  if (!br || last < br.back) return 0;
  const was = usableOf(itemHistory(D, itemId, exId, shift(br.last, 1), 1, itemExerciseId)).pop();
  return was ? topOf(was.sets, "kg") : 0;
}

/**
 * Dernière séance d'un exercice faite avec du poids, avant le jour `before`, et les jours jusqu'à `key` ; null : jamais.
 * @param {Record<string, Day>} D @param {string|null} itemId @param {string|null|undefined} exId @param {string} before
 * @param {string} key @param {string} [itemExerciseId]
 */
export function loadedBefore(D, itemId, exId, before, key, itemExerciseId) {
  const list = usableOf(itemHistory(D, itemId, exId, before, 60, itemExerciseId)).filter(h => topOf(h.sets, "kg") > 0);
  const entry = list[list.length - 1];
  return entry ? { entry, days: dn(key) - dn(entry.date) } : null;
}

/**
 * Ce que la séance du jour, la fiche et l'éditeur savent d'un exercice en plus de sa ligne, le jour `key` (`TargetHelp`).
 * @param {Client} c @param {Record<string, Day>} D @param {Item} it @param {string|null} itemId  null : exercice de remplacement
 * @param {string|null|undefined} exId  exercice vraiment fait @param {string} key  jour de la séance
 * @param {string} before  jour exclu de l'historique (le jour même, ou le lendemain)
 * @param {Program|null|undefined} [program]  programme de la ligne (début et répétitions prévues, pour un « % du max »)
 * @returns {TargetHelp}
 */
export const targetHelp = (c, D, it, itemId, exId, key, before, program) => ({
  elsewhere: () => (itemId && exId ? itemHistory(D, null, exId, before, 3) : []),
  back: (last, own) => {
    const br = breakFor(D, own ? itemId : null, last, key);
    if (!br) return null;
    return { ...br, chosen: isNum(it.kgAt) && choiceKnown(it.kgAt, br.since, pausesOf(c, D, key), tzOf(c)) };
  },
  goal: last => goalKg(D, itemId, exId, last, before, it.exerciseId),
  loaded: () => loadedBefore(D, itemId, exId, before, key, it.exerciseId),
  noLoad: !canLoad(c),
  max: fixed => {
    const recent = exId ? usableOf(itemHistory(D, null, exId, before, 90)) : [];
    const lows = program ? itemsById(program) : new Map();
    const lowOf = (/** @type {string} */ id) => { const r = rangeOf(lows.get(id)); return r ? r[0] : undefined; };
    const noted = exId && c.maxes && typeof c.maxes === "object" ? c.maxes[exId] : null;
    return { ref: maxRef(noted, recent, { lowOf, start: fixed ? programStart(c, program).key : null }), recent, lowOf };
  },
});

/**
 * @param {HistEntry[]} hist @param {Item} item @param {CoachRules} R @param {Exercise|null|undefined} ex
 * @param {string} [coachName]  prénom du coach ; absent : textes neutres (mode solo compris)
 * @param {string} [block]  type du bloc de l'exercice
 * @param {string} [level]  niveau de l'élève
 * @param {{ kg?:number, sec?:number }} [set]  réglages choisis par le coach encore en vigueur (`coachSetting`)
 * @param {(last: string) => number} [goalOf]  charge d'avant une coupure récente (`TargetHelp.goal`)
 * @param {boolean} [noLoad]  rien pour charger : répétitions seulement
 * @returns {Target}
 */
function rawTarget(hist, item, R, ex, coachName, block, level, set = {}, goalOf, noLoad = false) {
  const it = item || /** @type {Item} */ ({ id: "", name: "" });
  const unit = ex ? ex.unit : isNum(it.sec) ? "sec" : isNum(it.m) ? "m" : "reps";
  const reps = Array.isArray(it.reps) && it.reps.length === 2 && isNum(it.reps[0]) && isNum(it.reps[1]) ? it.reps : null;
  const lo = reps ? Math.max(1, Math.min(reps[0], reps[1])) : undefined;
  const hi = reps ? Math.max(1, Math.max(reps[0], reps[1])) : undefined;
  const planned = isNum(it.sets) && it.sets >= 1 ? Math.round(it.sets) : 1;
  // Référence : la dernière séance normale ou prudente (ni légère, ni de semaine allégée).
  const usable = usableOf(hist);
  const last = usable[usable.length - 1];
  const inc = incrementFor(ex);
  const loadable = !noLoad && (ex ? ex.load === "charge" : isNum(it.kg));
  /** @type {Partial<Target>} */
  const base = {};
  if (isNum(it.rir)) base.rir = it.rir;
  // Mobilité, étirement, respiration, équilibre (ou tout exercice d'un bloc de mobilité, l'échauffement) : la consigne
  // du programme, sans progression ni conseil de force.
  if ((ex && ex.region === "mobilite") || block === "mobilite") {
    /** @type {Target} */
    const t = { ...base, kind: "prevu", increase: false, why: (ex && ex.region === "mobilite" && MOBILITY_WHY[ex.pattern]) || MOBILITY_WHY.mobilite };
    if (unit === "reps" && lo) t.reps = lo;
    if (isNum(it.sec) || unit === "sec") t.sec = isNum(it.sec) ? it.sec : 30;
    if (isNum(it.m)) t.m = it.m;
    if (last) t.last = summary(last);
    return t;
  }
  if (unit === "m" || (unit !== "reps" && !reps && !isNum(it.sec))) {
    return { ...base, m: isNum(it.m) ? it.m : undefined, sec: isNum(it.sec) ? it.sec : undefined, kind: "prevu", increase: false, why: coachName ? `Comme prévu par ${coachName}.` : "Comme prévu dans ton programme.", ...(last ? { last: summary(last) } : {}) };
  }
  if (unit === "sec" && !reps) {
    const goal = isNum(it.sec) ? it.sec : 30;
    // Durée choisie par le coach pour cet élève : la cible, même avec un historique (`coachSetting`).
    if (isNum(set.sec)) {
      const why = coachName ? `Durée choisie par ${coachName} : ${secTxt(set.sec)} ${eachOf(it, block)}.` : `Durée choisie dans ton programme : ${secTxt(set.sec)} ${eachOf(it, block)}.`;
      return { ...base, sec: set.sec, kind: "choisie", increase: false, why, ...(last ? { last: summary(last) } : {}) };
    }
    if (!last) return { ...base, sec: goal, kind: "premiere", increase: false, why: `Tiens ${secTxt(goal)} ${eachOf(it, block)}.` };
    const secs = last.sets.map(s => (isNum(s.sec) ? s.sec : 0));
    const minSec = Math.min(...secs);
    const ok = last.sets.length >= planned && minSec >= goal && last.sets.every(feelOk);
    const cap = capSec(goal, block);
    // Cibles rondes (S-P2-7) : le palier suivant au-dessus du temps tenu (46 s → 50 s, 56 s → 1 min, 1 min → 1 min 15),
    // et en maintien le temps tenu arrondi ; la durée prévue par le coach reste telle quelle.
    const up = roundSec(minSec, "next");
    if (ok && up <= cap) return { ...base, sec: up, kind: "reps", increase: false, why: `Tenu ${secTxt(minSec)} à chaque série la dernière fois : vise ${secTxt(up)}.`, last: summary(last) };
    const keep = keepSec(last, goal, block);
    return { ...base, sec: keep, kind: "maintien", increase: false, why: `Vise ${secTxt(keep)} ${eachOf(it, block)}.`, last: summary(last) };
  }
  // Répétitions (avec ou sans charge)
  // Charge choisie par le coach pour cet élève : la cible, même avec un historique (`coachSetting`). Au-dessus de la
  // dernière charge faite, c'est une hausse (retenue un jour de douleur, de séance prudente ou de semaine allégée).
  if (loadable && isNum(set.kg)) {
    const k = set.kg;
    const prevKg = last ? Math.max(0, ...last.sets.map(s => (isNum(s.kg) ? s.kg : 0))) : undefined;
    const why = k > 0
      ? (coachName ? `Charge choisie par ${coachName} : ${kgTxt(k)}${handOf(ex)}.` : `Charge choisie dans ton programme : ${kgTxt(k)}${handOf(ex)}.`)
      : (coachName ? `Sans charge cette fois, à la demande ${deNom(coachName)}.` : "Sans charge cette fois, comme prévu dans ton programme.");
    /** @type {Target} */
    const t = { ...base, reps: lo, kind: "choisie", increase: isNum(prevKg) && k > prevKg, why, say: true };
    if (k > 0) t.kg = k;
    if (isNum(prevKg) && prevKg > 0) t.lastKg = prevKg;
    if (last) t.last = summary(last);
    return t;
  }
  if (!last) {
    if (loadable && isNum(it.kg) && it.kg > 0) return { ...base, kg: it.kg, reps: lo, kind: "premiere", increase: false, why: coachName ? `Charge prévue par ${coachName} : ${kgTxt(it.kg)}${handOf(ex)}.` : `Charge prévue : ${kgTxt(it.kg)}${handOf(ex)}.` };
    if (loadable) return { ...base, reps: lo, kind: "calibrage", increase: false, why: calibrageWhy(ex, level) };
    return { ...base, reps: lo, kind: "premiere", increase: false, why: lo ? `Vise ${repsTxt(lo, "propre")}.` : "Fais-le proprement, à ton rythme." };
  }
  const kgs = last.sets.map(s => (isNum(s.kg) ? s.kg : 0));
  const lastKg = Math.max(0, ...kgs);
  const atKg = lastKg > 0 ? last.sets.filter(s => (isNum(s.kg) ? s.kg : 0) === lastKg) : last.sets;
  const repsAt = atKg.map(s => (isNum(s.reps) ? s.reps : 0));
  const minReps = repsAt.length ? Math.min(...repsAt) : 0;
  const need = last.mode === "prudente" ? Math.max(1, planned - 1) : planned;
  const countOk = atKg.length >= need;
  const out = { ...base, last: summary(last) };
  if (!(lastKg > 0) || !loadable) {
    // Poids du corps : on progresse en répétitions.
    if (!lo || !hi) return { ...out, reps: minReps || undefined, kind: "maintien", increase: false, why: minReps ? `Vise au moins ${repsTxt(minReps)}.` : "Fais-le proprement, à ton rythme." };
    const r = Math.min(hi, Math.max(lo, minReps + 1));
    // Exercice à charge fait sans poids, toutes les séries en haut de la fourchette : le premier poids, dès que c'est facile
    // ou à la deuxième séance (VE-15).
    if (loadable && ex && minReps >= hi && countOk && atKg.every(feelOk)) {
      const before = usable[usable.length - 2];
      const again = !!before && topOf(before.sets, "kg") === 0 && bestSets(before).reps >= hi;
      if (again || atKg.filter(isEasy).length * 2 > atKg.length) {
        const first = firstLoad(ex);
        return { ...out, kg: first.kg, reps: lo, lastKg: 0, kind: "hausse", increase: true, why: `Tes séries passent bien sans poids : essaie ${first.say}.`, say: true };
      }
    }
    // « Ralentis la descente » : un conseil de force, pas de cardio (ni d'exercice inconnu).
    const force = !!ex && (ex.region === "haut" || ex.region === "bas" || ex.region === "tronc");
    if (minReps >= hi && countOk) return { ...out, reps: hi, kind: "maintien", increase: false, why: `Toutes tes séries à ${repsTxt(hi)} : bravo !${force ? CORSER : ""}` };
    return { ...out, reps: r, kind: "reps", increase: false, why: `Vise ${repsTxt(r)} à chaque série.` };
  }
  const low = lo || minReps || 1, high = hi || low;
  const failed = (/** @type {HistEntry|undefined} */ h) => {
    if (!h) return false;
    const top = Math.max(0, ...h.sets.map(s => (isNum(s.kg) ? s.kg : 0)));
    const at = h.sets.filter(s => (isNum(s.kg) ? s.kg : 0) === top);
    const bad = at.filter(s => (isNum(s.reps) ? s.reps : 0) < low).length;
    return top === lastKg && bad * 2 > at.length;
  };
  const prev = usable[usable.length - 2];
  const up = round05(lastKg + inc);
  const floor = Math.min(lastKg, minKg(ex)); // la barre seule, le plus petit haltère… : on ne descend pas en dessous
  const down = round05(Math.max(floor, lastKg - inc));
  const hausse = (/** @type {string} */ why) => ({ ...out, kg: up, reps: low, lastKg, kind: /** @type {'hausse'} */ ("hausse"), increase: true, why });
  const baisse = () => ({ ...out, kg: down, reps: low, lastKg, kind: /** @type {'baisse'} */ ("baisse"), increase: false, why: `Deux séances difficiles à ${kgTxt(lastKg)} : on redescend à ${kgTxt(down)} pour repartir proprement.`, say: true });
  // Déjà la plus petite charge, et encore ratée : moins de répétitions, une de plus que la dernière fois, puis on remonte.
  const least = (/** @type {boolean} */ twice) => {
    const r = Math.max(1, Math.min(low, minReps + 1));
    return { ...out, kg: lastKg, reps: r, lastKg, kind: /** @type {'maintien'} */ ("maintien"), increase: false, say: true,
      why: `C'est déjà la plus petite charge${ex && ex.equipment.includes("barre") ? " (la barre seule)" : ""} : vise ${repsTxt(r)}, une de plus à chaque fois.${twice ? " Trop dur ? « Remplacer » te propose un exercice plus simple." : ""}` };
  };
  const garde = () => ({ ...out, kg: lastKg, reps: low, lastKg, kind: /** @type {'maintien'} */ ("maintien"), increase: false, why: `Séance dure la dernière fois : on garde ${kgTxt(lastKg)}, vise ${repsTxt(low, "propre")}.` });
  // Remontée après une coupure (`climbKg`) : tant que la séance passe (bas de la fourchette tenu, sans série dure) et que
  // la charge d'avant n'est pas retrouvée ; ensuite, la progression normale.
  const goal = goalOf && countOk && minReps >= low && atKg.every(feelOk) ? goalOf(last.date) : 0;
  if (goal > lastKg) {
    const kg = climbKg(lastKg, goal, inc);
    return { ...hausse(`Reprise réussie à ${kgTxt(lastKg)} : ${kgTxt(kg)} cette fois, ${kg < goal ? `en route vers tes ${kgTxt(goal)} d'avant` : "ta charge d'avant"}.`), kg };
  }
  if (R.progression === "lineaire") {
    const ok = countOk && minReps >= low && !atKg.some(s => isHard(s) && (isNum(s.reps) ? s.reps : 0) < low);
    if (ok) return hausse(`Séance réussie à ${kgTxt(lastKg)} : +${kgTxt(inc)} cette fois.`);
    if (failed(last) && down === lastKg) return least(failed(prev));
    if (failed(last) && failed(prev)) return baisse();
    return garde();
  }
  if (R.progression === "ressenti") {
    const easy = atKg.filter(isEasy).length, hard = atKg.filter(isHard).length;
    if (countOk && easy * 2 > atKg.length && minReps >= low) return hausse(`Séries faciles la dernière fois : +${kgTxt(inc)}.`);
    if (failed(last) && down === lastKg) return least(failed(prev));
    if (failed(last) && failed(prev)) return baisse();
    if (hard * 2 > atKg.length) return garde();
    if (minReps >= high && countOk && atKg.every(feelOk)) return hausse(`Toutes tes séries à ${repsTxt(high)}, sans forcer : +${kgTxt(inc)}.`);
    const r = Math.min(high, Math.max(low, minReps + 1));
    return { ...out, kg: lastKg, reps: r, lastKg, kind: "reps", increase: false, why: `Même charge, vise ${repsTxt(r)} à chaque série.` };
  }
  // double progression (par défaut)
  if (countOk && minReps >= high && atKg.every(feelOk)) return hausse(`Toutes tes séries à ${repsTxt(high)} la dernière fois : +${kgTxt(inc)}.`);
  if (failed(last) && down === lastKg) return least(failed(prev));
  if (failed(last) && failed(prev)) return baisse();
  if (failed(last)) return garde();
  const r = Math.min(high, Math.max(low, minReps + 1));
  return { ...out, kg: lastKg, reps: r, lastKg, kind: "reps", increase: false, why: `Même charge, vise ${repsTxt(r)} à chaque série.` };
}

/* ---------------- Prochaine séance d'un élève, exercice par exercice ---------------- */

/** Décisions de progression par élève, item et séance (la plus récente l'emporte) ; mémo par tableau (immuable). @type {WeakMap<object, Map<string, Decision>>} */
const PROG_DECISIONS = new WeakMap();
/**
 * Hausse de charge en attente, refusée ou annulée par le coach pour ce dernier passage ? (même lecture que la séance du
 * jour, engine/session.js)
 * @param {Decision[]|undefined} decisions @param {string} clientId @param {string} itemId @param {string} logId
 * @returns {Decision|null}
 */
function progressionDecision(decisions, clientId, itemId, logId) {
  if (!Array.isArray(decisions)) return null;
  let idx = PROG_DECISIONS.get(decisions);
  if (!idx) {
    idx = new Map();
    for (const d of decisions) {
      if (d && d.family === "progression" && d.data && typeof d.data.itemId === "string" && typeof d.data.logId === "string") idx.set(`${d.clientId}|${d.data.itemId}|${d.data.logId}`, d);
    }
    PROG_DECISIONS.set(decisions, idx);
  }
  return idx.get(`${clientId}|${itemId}|${logId}`) || null;
}

/**
 * Raison qui retient une hausse d'après les séances passées (mêmes règles et mêmes mots que la séance du jour,
 * engine/session.js) : dernière séance adaptée, douleur sur la zone la dernière fois, hausse en attente de l'accord du
 * coach, refusée ou annulée. Rien quand une charge choisie par le coach est en vigueur : son choix, fait après ces
 * séances, est l'accord. `why` vide : aucune ; `ask` : c'est l'accord du coach qui manque, rien d'autre.
 * @param {Record<string, Day>} D @param {string} clientId @param {Item} it @param {Exercise|null|undefined} ex
 * @param {HistEntry[]} hist @param {Decision[]|undefined} decisions @param {CoachRules} R
 * @param {string|null} coach  prénom du coach (« ton coach » s'il est inconnu) ; null en solo
 * @returns {{ why:string, ask?:boolean }}
 */
export function historyHold(D, clientId, it, ex, hist, decisions, R, coach) {
  const lastH = usableOf(hist).pop();
  if (!lastH || isNum(coachSetting(it, hist).kg)) return { why: "" };
  const lastPain = ex ? painOn(D[lastH.date] && D[lastH.date].readiness, ex.zones) : null;
  if (lastH.mode && lastH.mode !== "normale" && !lastH.reprise) return { why: "Dernière séance adaptée : on garde la même charge." };
  if (lastPain) return { why: `Douleur ${zoneAu(lastPain.zone)} la dernière fois : on garde la même charge.` };
  const dec = progressionDecision(decisions, clientId, it.id, lastH.logId);
  const ask = (/** @type {string} */ why) => ({ why, ask: true });
  if (byPercent(it, ex) && (!dec || dec.status === "proposee")) return { why: "" }; // le plan du coach en « % du max » : rien à valider
  // Seule la règle d'aujourd'hui compte : en automatique, une hausse restée « proposée » ne bloque plus rien.
  if (dec && dec.status === "proposee" && !R.autoProgression) return ask(coach ? `Hausse proposée à ${coach} : même charge en attendant son accord.` : "Hausse en attente : même charge pour l'instant.");
  if (dec && dec.status === "refusee") return ask(coach ? `${coach === "ton coach" ? "Ton coach préfère" : `${coach} préfère`} garder la même charge pour l'instant.` : "Hausse écartée : même charge pour l'instant.");
  if (dec && dec.status === "annulee") return ask("Hausse annulée : même charge.");
  // Aucune hausse dans la file du coach (séance jamais terminée) : ne pas annoncer un accord que personne n'attend.
  if (!dec && !R.autoProgression && lastH.by !== "coach") return ask(coach ? `Même charge pour l'instant : avec ${coach}, une hausse se valide d'abord.` : "Même charge pour l'instant.");
  return { why: "" };
}

/**
 * La première fois qu'un exercice revient après une douleur forte sur une de ses zones (`strongPains`, exam.js), quel que soit le
 * mode de la séance : même charge, jamais plus (ELV-08), remplaçant compris. Une charge choisie par le coach les jours
 * d'après est la sienne. "" : rien à retenir.
 * @param {readonly import("./exam.js").Strong[]} strong @param {Item} it @param {Exercise|null|undefined} ex
 * @param {HistEntry[]} hist @param {string} tz @param {string} today
 */
export function afterStrong(strong, it, ex, hist, tz, today) {
  const last = strong.length && ex ? usableOf(hist).pop() : null;
  const p = ex ? strong.find(s => ex.zones.includes(s.zone) && !(last && last.date > s.date)) : null;
  const at = isNum(it.kg) ? it.kgAt : it.pctAt;
  if (!p || (isNum(at) && dayKeyOf(at, tz) > p.date)) return "";
  return `Douleur forte ${zoneAu(p.zone)} ${p.date === today ? "aujourd'hui" : dayWord(p.date, today)} (${p.score}/10) : même charge pour reprendre.`;
}

/** Une séance prudente n'ajoute rien, quelle qu'en soit la raison. */
export const PRUDENT_HOLD = "Séance prudente : on garde la même charge.";
/**
 * Grossesse ou accouchement récent (ELV-06), « je ne sais pas où » (NC-02) : tant que ça dure, l'app n'ajoute jamais de poids d'elle-même,
 * qu'elle adapte les séances ou que le coach choisisse les exercices. La raison, ou "" : rien à retenir, ou une charge que le coach a
 * réglée en le sachant (`careSince`), en kilos ou en « % du max » : celle-là est la sienne. Faite une fois, elle ne monte plus toute seule.
 * @param {import("../lib/types.js").Client} c @param {Item} it @param {HistEntry[]} hist @param {string|null} coach
 */
export function careHold(c, it, hist, coach) {
  const since = careSince(c);
  if (since === null) return "";
  if (isNum(it.kgAt) && it.kgAt > since && isNum(coachSetting(it, hist).kg)) return "";
  if (isNum(it.pctAt) && it.pctAt > since && !setsSince(hist, it.pctAt).length) return "";
  return coach && c.health && isNum(c.health.coachPlan) ? `On garde la même charge : c'est ${coach} qui choisit la suite.` : PRUDENT_HOLD;
}

/**
 * Cible de la prochaine séance d'un élève pour chaque exercice d'un programme (le sien, son cycle prévu, ou un
 * brouillon de l'éditeur), telle que sa séance l'affichera un jour ordinaire : mêmes règles que la séance du jour
 * (historique jusqu'à aujourd'hui compris, hausse retenue d'après les séances passées : `historyHold`), sans ce qui ne
 * vaut que pour un jour (douleur du jour, séance prudente ou légère, semaine allégée, exercice remplacé).
 * @param {World} world @param {string} clientId @param {Program|null|undefined} program @param {number} now
 * @returns {Map<string, Target>}  par id d'exercice de séance
 */
export function nextTargets(world, clientId, program, now) {
  /** @type {Map<string, Target>} */
  const out = new Map();
  const c = clientOf(world, clientId);
  if (!c || !program || !Array.isArray(program.sessions)) return out;
  const D = daysOf(world, clientId);
  const R = rulesOf(world, clientId);
  const today = todayOf(c, now), before = shift(today, 1);
  // Suivi en pause avec un jour de reprise : la prochaine séance ne vient qu'après, la coupure se compte jusque-là.
  const next = c.status === "en_pause" && isKey(c.pausedUntil) && /** @type {string} */ (c.pausedUntil) > today ? /** @type {string} */ (c.pausedUntil) : today;
  // Comme la séance du jour : le prénom du coach, « ton coach » s'il est inconnu, aucun en solo.
  const coach = world.coach ? world.coach.firstName || "ton coach" : null;
  const strong = strongPains(D, today), known = Number.isFinite(careSince(c)); // grossesse dite en privé : rien ne la laisse deviner au coach
  for (const s of program.sessions) {
    for (const b of s && Array.isArray(s.blocks) ? s.blocks : []) {
      for (const it of b && Array.isArray(b.items) ? b.items : []) {
        if (!it || typeof it.id !== "string") continue;
        const ex = getExercise(it.exerciseId);
        const hist = itemHistory(D, it.id, it.exerciseId || null, before, 3, it.exerciseId);
        const since = afterStrong(strong, it, ex, hist, tzOf(c), today), kept = since || (known ? careHold(c, it, hist, coach) : "");
        const { why: hold, ask } = kept ? { why: kept, ask: false } : historyHold(D, c.id, it, ex, hist, world.decisions, R, coach);
        const help = targetHelp(c, D, it, it.id, it.exerciseId || null, next, before, program);
        out.set(it.id, nextTarget(hist, it, R, { exercise: ex || null, hold, ask, same: !!since, coachName: coach || undefined, block: b.type, level: c.level, help }));
      }
    }
  }
  return out;
}

/**
 * Ce que l'éditeur montre d'un exercice d'élève, noté dans l'exercice (`cur`) : sa charge (kg, ou % du max) et sa
 * durée tenue, telles que sa prochaine séance les affichera (null : rien) ; `chosen` : c'est un choix du coach encore en
 * vigueur ; `of` : pour un « % du max », les kilos de sa prochaine séance (`kg`) et le max retenu (`max`), null si son max
 * n'est pas encore connu. À l'enregistrement, une valeur restée telle quelle n'est pas un nouveau choix du coach
 * (`settleLoads`).
 * @typedef {{ kg?:number|null, pct?:number|null, sec?:number|null, chosen?:boolean,
 *   of?:{ kg:number, max:import("./max.js").MaxRef }|null }} Shown
 */
/** @typedef {Item & { cur?: Shown }} ShownItem */

/** Nombre, ou null. @param {unknown} v @returns {number|null} */
const nOrNull = v => (isNum(v) ? /** @type {number} */ (v) : null);
/** Un exercice montré a-t-il gardé les valeurs montrées ? @param {ShownItem} it @param {Shown} cur */
const asShown = (it, cur) => ("kg" in cur ? nOrNull(it.kg) === cur.kg && nOrNull(it.pct) === (cur.pct ?? null) : true)
  && ("sec" in cur ? nOrNull(it.sec) === cur.sec : true);
/** Champs `fields` repris de `from` (retirés s'ils y manquent). @param {any} out @param {any} from @param {string[]} fields */
function takeFields(out, from, fields) {
  for (const f of fields) {
    if (from[f] === undefined) delete out[f];
    else out[f] = from[f];
  }
}
/** Exercices d'un programme par id. @param {Program|null|undefined} p @returns {Map<string, Item>} */
function itemsById(p) {
  /** @type {Map<string, Item>} */
  const m = new Map();
  for (const s of p && Array.isArray(p.sessions) ? p.sessions : []) {
    for (const b of s && Array.isArray(s.blocks) ? s.blocks : []) for (const it of b && Array.isArray(b.items) ? b.items : []) if (it && typeof it.id === "string") m.set(it.id, it);
  }
  return m;
}
/**
 * Programme avec chaque exercice passé par `fn` (même programme si rien ne change).
 * @param {Program} p @param {(it: ShownItem, b: Block) => ShownItem} fn @returns {Program}
 */
function mapItems(p, fn) {
  let changed = false;
  const sessions = p.sessions.map(s => {
    if (!s || !Array.isArray(s.blocks)) return s;
    let sc = false;
    const blocks = s.blocks.map(b => {
      if (!b || !Array.isArray(b.items)) return b;
      let bc = false;
      const items = b.items.map(it => {
        if (!it || typeof it !== "object") return it;
        const x = fn(it, b);
        if (x !== it) bc = true;
        return x;
      });
      if (!bc) return b;
      sc = true;
      return { ...b, items };
    });
    if (!sc) return s;
    changed = true;
    return { ...s, blocks };
  });
  return changed ? { ...p, sessions } : p;
}

/**
 * Programme d'un élève prêt à enregistrer, depuis ce que l'éditeur a montré (`showLoads`) : une valeur restée telle
 * qu'elle était montrée reprend sa valeur enregistrée (la progression continue, rien ne change pour l'élève) ; une
 * charge ou une durée changée devient le choix du coach pour sa prochaine séance (`kgAt`, `secAt` : `coachSetting`).
 * « Aucune » charge là où une charge était montrée : sans charge (0 kg). Un exercice ajouté, ou changé d'exercice, garde
 * ce qui est écrit. Les marques `cur` sont retirées. Même programme s'il n'en a aucune.
 * @param {Program} program @param {Program|null|undefined} saved  version enregistrée @param {number} now
 * @returns {Program}
 */
export function settleLoads(program, saved, now) {
  if (!program || !Array.isArray(program.sessions)) return program;
  const olds = itemsById(saved);
  return mapItems(program, it => {
    const cur = it.cur;
    if (!cur || typeof cur !== "object") return it;
    /** @type {any} */
    const out = { ...it };
    delete out.cur;
    const o = olds.get(it.id);
    if (!o || (o.exerciseId || "") !== (it.exerciseId || "")) {
      delete out.kgAt;
      delete out.secAt;
      delete out.pctAt;
      return out;
    }
    if ("kg" in cur) {
      delete out.pctAt;
      if (nOrNull(it.kg) === cur.kg && nOrNull(it.pct) === (cur.pct ?? null)) takeFields(out, o, ["kg", "pct", "kgAt", "pctAt"]);
      else if (isNum(it.kg)) { out.kgAt = now; delete out.pct; }
      else if (isNum(it.pct)) { delete out.kgAt; out.pctAt = now; }
      else { out.kg = 0; out.kgAt = now; }
    }
    if ("sec" in cur) {
      if (nOrNull(it.sec) === cur.sec) takeFields(out, o, ["sec", "secAt"]);
      else if (isNum(it.sec)) out.secAt = now;
      else delete out.secAt;
    }
    return out;
  });
}

/**
 * Programme d'un élève tel que l'éditeur le montre : chaque charge et chaque durée tenue sont celles de sa prochaine
 * séance (`nextTargets`), et non celles du modèle ou d'une séance déjà passée ; un exercice chargé « par haltère » se
 * lit comme dans sa séance. Ce qui est montré est noté dans l'exercice (`cur`, voir `settleLoads`).
 * Pour un brouillon (`program` ≠ `saved`) : une valeur que le coach a changée reste telle qu'il l'a écrite ; les autres
 * suivent les changements du brouillon (une autre fourchette de répétitions peut changer la charge de la prochaine
 * séance). Un brouillon sans marques (gardé avant elles) : une charge différente de celle enregistrée compte comme changée.
 * @param {World} world @param {string} clientId @param {Program} program @param {Program} saved @param {number} now
 * @returns {Program}
 */
export function showLoads(world, clientId, program, saved, now) {
  if (!program || !Array.isArray(program.sessions)) return program;
  const T = nextTargets(world, clientId, settleLoads(program, saved, now), now);
  const olds = program === saved ? null : itemsById(saved);
  /** @type {Map<string, Item>|null} */
  let savedShown = null;
  return mapItems(program, (it, b) => {
    const t = T.get(it.id);
    if (!t || t.kind === "prevu") return it;
    const ex = getExercise(it.exerciseId);
    const unit = ex ? ex.unit : isNum(it.sec) && !it.reps ? "sec" : isNum(it.m) && !it.reps ? "m" : "reps";
    const load = unit === "reps" && (ex ? ex.load === "charge" : isNum(it.kg) || isNum(it.pct));
    const dur = unit === "sec" && !Array.isArray(it.reps) && b.type !== "mobilite";
    if (!load && !dur) return it;
    if (it.cur && typeof it.cur === "object") {
      if (!asShown(it, it.cur)) return it; // changé par le coach : tel qu'il l'a écrit
    } else if (olds) {
      const o = olds.get(it.id);
      if (o && (o.exerciseId || "") === (it.exerciseId || "") && (nOrNull(it.kg) !== nOrNull(o.kg) || nOrNull(it.pct) !== nOrNull(o.pct) || nOrNull(it.sec) !== nOrNull(o.sec))) {
        if (!savedShown) savedShown = itemsById(showLoads(world, clientId, saved, saved, now));
        const so = /** @type {ShownItem|undefined} */ (savedShown.get(it.id));
        return so && so.cur ? { ...it, cur: so.cur } : it;
      }
    }
    /** @type {any} */
    const out = { ...it };
    delete out.kgAt;
    delete out.secAt;
    delete out.pctAt;
    /** @type {Shown} */
    const cur = {};
    if (load && byPercent(it, ex) && (t.of || !isNum(t.kg))) {
      // « % du max » : le pourcentage reste ce que le coach règle ; les kilos qu'il donne se lisent à côté.
      delete out.kg;
      cur.kg = null;
      cur.pct = nOrNull(out.pct);
      cur.of = t.of && isNum(t.kg) ? { kg: /** @type {number} */ (t.kg), max: { kg: t.of.kg, by: t.of.by, ...(t.of.tired ? { tired: true } : {}), ...(t.of.live ? { live: t.of.live } : {}) } } : null;
    } else if (load) {
      const kg = isNum(t.kg) && /** @type {number} */ (t.kg) > 0 ? /** @type {number} */ (t.kg) : null;
      if (kg !== null) { out.kg = kg; delete out.pct; } else delete out.kg;
      cur.kg = kg;
      cur.pct = nOrNull(out.pct);
    }
    if (dur) {
      if (isNum(t.sec)) out.sec = t.sec;
      cur.sec = nOrNull(out.sec);
    }
    if (t.kind === "choisie") cur.chosen = true;
    out.cur = cur;
    return out;
  });
}

/**
 * Ce qui change pour l'élève entre deux versions de son programme, en valeurs de sa prochaine séance (`showLoads`) : une
 * charge enregistrée qui ne change rien pour lui n'y est pas ; une charge choisie par le coach s'y lit de sa charge
 * actuelle à la nouvelle (« Fentes arrière 14 kg → 4 kg par haltère »).
 * @param {World} before  monde avant le changement @param {World} after  monde après
 * @param {string} clientId @param {Program} a  version d'avant @param {Program} b  version d'après @param {number} now
 * @returns {import("../domain/program.js").Change[]}
 */
export function studentChanges(before, after, clientId, a, b, now) {
  return diffPrograms(showLoads(before, clientId, a, a, now), showLoads(after, clientId, b, b, now));
}

/**
 * Exercices en « % du max » du programme d'un élève (et de son cycle suivant), avec son max sur chacun, pour que le coach
 * les voie et les note au même endroit : `ref`, le max retenu aujourd'hui (engine/max.js) ; `noted`, celui qu'il a noté ;
 * `proven`, ce que donnent ses séries ; `pcts`, les pourcentages du plan. Vide : aucun exercice en « % du max ».
 * @param {World} world @param {string} clientId @param {number} now @param {(Program|null|undefined)[]} [programs]
 * @returns {{ exerciseId:string, name:string, pcts:number[], ref:import("./max.js").MaxRef|null, noted:{kg:number, at:number}|null, proven:number }[]}
 */
export function percentMaxes(world, clientId, now, programs) {
  const c = clientOf(world, clientId);
  if (!c) return [];
  const own = Array.isArray(world.programs) ? world.programs : [];
  const next = c.nextProgram ? own.find(p => p && p.id === /** @type {any} */ (c.nextProgram).programId) : null;
  const program = own.find(p => p && p.id === c.programId) || null;
  const D = daysOf(world, clientId), before = shift(todayOf(c, now), 1), fixed = !rulesOf(world, clientId).autoProgression;
  /** @type {Map<string, { exerciseId:string, name:string, pcts:number[], ref:import("./max.js").MaxRef|null, noted:{kg:number, at:number}|null, proven:number }>} */
  const out = new Map();
  for (const p of programs || [program, next]) {
    for (const it of itemsById(p).values()) {
      const ex = getExercise(it.exerciseId);
      if (!ex || !byPercent(it, ex)) continue;
      const pct = /** @type {number} */ (it.pct);
      const seen = out.get(ex.id);
      if (seen) { if (!seen.pcts.includes(pct)) seen.pcts.push(pct); continue; }
      const found = /** @type {NonNullable<TargetHelp["max"]>} */ (targetHelp(c, D, it, null, ex.id, before, before, p).max)(fixed);
      const noted = c.maxes && c.maxes[ex.id] ? c.maxes[ex.id] : null;
      out.set(ex.id, { exerciseId: ex.id, name: ex.name, pcts: [pct], ref: found.ref, noted, proven: provenOf(found.recent) });
    }
  }
  return [...out.values()];
}

/* ---------------- Records ---------------- */

/**
 * Marques d'un exercice. `logs` : séances où il a été fait, deux au plus (`beatsRecord` demande seulement s'il y en a
 * deux) ; garder plus d'ids ne changerait aucune réponse et ferait grossir chaque copie avec l'historique.
 * @typedef {{ kg:number, repsAtKg:number, reps:number, sec:number, logs:Set<string> }} Best
 */
/** Ajoute une séance à `logs` (deux au plus, voir `Best`). @param {Set<string>} logs @param {string} id */
export const addBestLog = (logs, id) => { if (logs.size < 2) logs.add(id); };
/** @type {WeakMap<Day, Map<string, Best>>} */
const dayBests = new WeakMap();
/** Meilleures marques d'une journée, par exercice (mémo par objet jour, immuable). @param {Day} day */
function bestsOfDay(day) {
  let m = dayBests.get(day);
  if (m) return m;
  m = new Map();
  for (const l of logsOf(day)) {
    for (const s of setsOf(l)) if (typeof s.exerciseId === "string") addBest(m, s.exerciseId, s, l.id);
  }
  dayBests.set(day, m);
  return m;
}
/** @param {Map<string, Best>} m @param {string} ex @param {SetLog} s @param {string} logId */
function addBest(m, ex, s, logId) {
  let b = m.get(ex);
  if (!b) { b = { kg: 0, repsAtKg: 0, reps: 0, sec: 0, logs: new Set() }; m.set(ex, b); }
  const kg = isNum(s.kg) ? s.kg : 0, reps = isNum(s.reps) ? s.reps : 0, sec = isNum(s.sec) ? s.sec : 0;
  if (kg > b.kg) { b.kg = kg; b.repsAtKg = reps; } else if (kg === b.kg && reps > b.repsAtKg) b.repsAtKg = reps;
  if (kg === 0 && reps > b.reps) b.reps = reps;
  if (sec > b.sec) b.sec = sec;
  addBestLog(b.logs, logId);
}
/**
 * Meilleures marques d'un exercice avant le jour `beforeKey` (exclu).
 * @param {Record<string, Day>} days @param {string} exerciseId @param {string} beforeKey
 * @returns {Best}
 */
export function bestsBefore(days, exerciseId, beforeKey) {
  const x = allBestsBefore(days, beforeKey).get(exerciseId);
  return x ? { kg: x.kg, repsAtKg: x.repsAtKg, reps: x.reps, sec: x.sec, logs: new Set(x.logs) } : { kg: 0, repsAtKg: 0, reps: 0, sec: 0, logs: new Set() };
}
/** @type {WeakMap<object, Map<string, Map<string, Best>>>} */
const BESTS_MEMO = new WeakMap();
/**
 * Marques cumulées jusqu'à un jour inclus, en chaîne : pour chaque objet jour (immuable), le cumul d'avant (`prev`) et
 * celui d'après (`out`). Un nouveau jour ne recalcule que lui-même ; les jours anciens sont repris tels quels.
 * @type {WeakMap<Day, {prev:Map<string, Best>, out:Map<string, Best>}>}
 */
const BESTS_CHAIN = new WeakMap();
/** @type {Map<string, Best>} */
const NO_BESTS = new Map();
/**
 * Meilleures marques de tous les exercices avant un jour (mémo par objet `days`, immuable). Le résultat est partagé :
 * ne pas le modifier.
 * @param {Record<string, Day>} days @param {string} beforeKey @returns {Map<string, Best>}
 */
function allBestsBefore(days, beforeKey) {
  if (!days || typeof days !== "object") return NO_BESTS;
  let m = BESTS_MEMO.get(days);
  if (!m) { m = new Map(); BESTS_MEMO.set(days, m); }
  let r = m.get(beforeKey);
  if (r) return r;
  const list = logDays(days); // du plus récent au plus ancien
  let acc = NO_BESTS;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (e.key >= beforeKey) break;
    const hit = BESTS_CHAIN.get(e.day);
    if (hit && hit.prev === acc) { acc = hit.out; continue; }
    const day = bestsOfDay(e.day);
    let out = acc;
    if (day.size) {
      out = new Map(acc);
      for (const [ex, x] of day) {
        const p = acc.get(ex);
        /** @type {Best} */
        const b = p ? { kg: p.kg, repsAtKg: p.repsAtKg, reps: p.reps, sec: p.sec, logs: new Set(p.logs) } : { kg: 0, repsAtKg: 0, reps: 0, sec: 0, logs: new Set() };
        if (x.kg > b.kg) { b.kg = x.kg; b.repsAtKg = x.repsAtKg; } else if (x.kg === b.kg && x.repsAtKg > b.repsAtKg) b.repsAtKg = x.repsAtKg;
        if (x.reps > b.reps) b.reps = x.reps;
        if (x.sec > b.sec) b.sec = x.sec;
        for (const id of x.logs) addBestLog(b.logs, id);
        out.set(ex, b);
      }
    }
    BESTS_CHAIN.set(e.day, { prev: acc, out });
    acc = out;
  }
  r = acc;
  if (m.size > 8) m.clear();
  m.set(beforeKey, r);
  return r;
}
/** @type {Map<string, boolean>} */
const RECORDABLE = new Map();
/** Mouvements principaux (polyarticulaires) : les seuls où un record a du sens. */
const MAIN_PATTERNS = new Set(["squat", "charniere", "pont", "fente", "complet", "poussee_horizontale", "poussee_verticale", "tirage_horizontal", "tirage_vertical"]);
/** Exceptions dans ces familles : balistique, isolation, extension du dos. */
const NOT_MAIN = new Set(["kettlebell-swing", "extension-lombaires", "kickback-poulie", "pullover-poulie", "pullover-haltere"]);
/**
 * Un record n'a de sens que sur un exercice principal de la bibliothèque (squat, charnière, pont, fente, poussées,
 * tirages), chargé ou compté en répétitions : jamais sur le gainage, la mobilité, le cardio, l'isolation (curl,
 * élévations, face pull, abduction, Pallof…) ni une consigne sans exercice.
 * @param {unknown} exerciseId
 */
export function recordable(exerciseId) {
  if (typeof exerciseId !== "string") return false;
  let ok = RECORDABLE.get(exerciseId);
  if (ok === undefined) {
    const ex = getExercise(exerciseId);
    ok = !!ex && (ex.region === "haut" || ex.region === "bas") && MAIN_PATTERNS.has(ex.pattern) && !NOT_MAIN.has(ex.id) && (ex.load === "charge" || ex.unit === "reps");
    RECORDABLE.set(exerciseId, ok);
  }
  return ok;
}
/** Grands mouvements à la barre : toujours principaux dans un bloc de séries. */
const BIG_LIFTS = new Set(["squat", "souleve-de-terre", "developpe-couche", "developpe-militaire"]);
/**
 * Exercices principaux d'une séance, les seuls où une série peut être un record : dans les blocs de séries (jamais un
 * circuit, un superset, un AMRAP, un EMOM, des intervalles ni la mobilité, où la fatigue fausse la comparaison), les
 * deux premiers exercices à record (voir `recordable`), plus les grands mouvements à la barre (squat, soulevé de terre,
 * développés couché et militaire). Un exercice d'appoint (presse, tirage, fentes… en troisième position) n'en fait pas.
 * @param {import("../lib/types.js").Session|null|undefined} session @returns {Set<string>}  identifiants d'élément
 */
export function mainItemsOf(session) {
  /** @type {Set<string>} */
  const out = new Set();
  let n = 0;
  for (const b of session && Array.isArray(session.blocks) ? session.blocks : []) {
    if (!b || b.type !== "series" || !Array.isArray(b.items)) continue;
    for (const it of b.items) {
      if (!it || typeof it.id !== "string" || !recordable(it.exerciseId)) continue;
      if (n < 2 || BIG_LIFTS.has(/** @type {string} */ (it.exerciseId))) out.add(it.id);
      n++;
    }
  }
  return out;
}
/** Série marquée record, sur un exercice où un record a du sens (les marques anciennes sont filtrées à la lecture). @param {{pr?:boolean, exerciseId?:string}|null|undefined} s */
export const isRecordSet = s => !!s && s.pr === true && recordable(s.exerciseId);
/**
 * Vrai si la série bat les marques précédentes (il faut au moins deux séances passées avec cet exercice, et un exercice
 * où un record a du sens : voir `recordable`).
 * @param {SetLog} set @param {Best} best  marques avant la série (séries plus anciennes du jour comprises)
 */
export function beatsRecord(set, best) {
  if (best.logs.size < 2 || !recordable(set.exerciseId)) return false;
  const kg = isNum(set.kg) ? set.kg : 0, reps = isNum(set.reps) ? set.reps : 0, sec = isNum(set.sec) ? set.sec : 0;
  if (kg > 0) return reps >= 1 && (kg > best.kg || (kg === best.kg && reps > best.repsAtKg));
  if (reps > 0 && best.kg === 0) return reps > best.reps;
  if (sec > 0 && !reps) return sec > best.sec;
  return false;
}
/**
 * Marques avant une série précise : jours précédents + séries plus anciennes du même jour.
 * @param {Record<string, Day>} days @param {string} dayKeyStr @param {string} exerciseId @param {number} atTs @param {SetLog} [self]
 */
export function bestsBeforeSet(days, dayKeyStr, exerciseId, atTs, self) {
  const b = bestsBefore(days, exerciseId, dayKeyStr);
  const m = new Map([[exerciseId, b]]);
  const today = days[dayKeyStr];
  if (today) {
    for (const l of logsOf(today)) for (const s of setsOf(l)) {
      if (s === self || s.exerciseId !== exerciseId || !(isNum(s.at) && s.at < atTs)) continue;
      addBest(m, exerciseId, s, l.id);
    }
  }
  return /** @type {Best} */ (m.get(exerciseId));
}
