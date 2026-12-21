// @ts-check
/**
 * Progression des charges selon la règle du coach, et records.
 * - double progression : toutes les séries en haut de la fourchette avec « correct/facile » (ou RIR ≥ 1) → charge +1 cran
 *   (incrément de l'exercice : 2,5 kg en bas du corps à la barre, 1 à 2 kg en haut du corps) et retour en bas de la
 *   fourchette ; sinon même charge et une répétition de plus ;
 * - linéaire : séance réussie → +1 cran ; deux échecs de suite → on redescend ;
 * - au ressenti : « facile » → +1 cran, « dur » → on garde.
 * Jamais de hausse quand l'appelant la bloque (douleur sur la zone ce jour-là, séance prudente, hausse non validée).
 */
import { getExercise } from "../domain/exercises.js";
import { fmtKg, num, secTxt, roundSec } from "./util.js";
import { normRules, isNum, round05, dn, kn, logsOf, setsOf, countsForAgenda, logDays } from "./util.js";

/** Entier à la française (« 1 200 »). @param {number} n */
const n0 = n => num(n, 0);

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
/** @typedef {{ date:string, logId:string, mode:string, by:string, sets:SetLog[], deload?:boolean }} HistEntry */
/**
 * @typedef {{ kg?:number, reps?:number, sec?:number, m?:number, rir?:number, why:string,
 *   kind:'premiere'|'calibrage'|'hausse'|'maintien'|'reps'|'baisse'|'prevu', increase:boolean, held?:boolean,
 *   lastKg?:number, last?:{date:string, sets:{kg?:number, reps?:number, sec?:number, m?:number}[]} }} Target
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
      const { log: l, byItem, byEx } = idx[i];
      /** @type {SetLog[]|undefined} */
      let sets;
      if (itemId) {
        const list = byItem.get(itemId);
        if (!list) continue;
        sets = exerciseId ? list.filter(s => (s.exerciseId || itemExerciseId) === exerciseId) : list.slice();
      } else if (exerciseId) {
        const list = byEx.get(exerciseId);
        if (!list) continue;
        sets = list.slice();
      } else sets = setsOf(l);
      if (!sets.length) continue;
      /** @type {HistEntry} */
      const h = { date: e.key, logId: l.id, mode: l.mode || "normale", by: l.by || "eleve", sets };
      if (l.deload === true) { h.deload = true; extra++; } // semaine allégée : gardée pour l'affichage, hors du compte
      out.push(h);
    }
  }
  return out.reverse();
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
  for (const l of logsOf(day)) {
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
  if (gear.has("machine") || gear.has("poulie")) return `Première fois : commence avec un des plus petits poids de l'appareil. ${then}`;
  return `Première fois : commence léger. ${then}`;
}

/** Résumé d'une séance passée pour l'affichage. @param {HistEntry} h */
const summary = h => ({ date: h.date, sets: h.sets.map(s => { const o = {}; if (isNum(s.kg)) o.kg = s.kg; if (isNum(s.reps)) o.reps = s.reps; if (isNum(s.sec)) o.sec = s.sec; if (isNum(s.m)) o.m = s.m; return o; }) });

/**
 * Cible de la prochaine fois pour un exercice.
 * @param {HistEntry[]} hist  séances passées de cet exercice (ordre chronologique)
 * @param {Item} item  prescription du coach
 * @param {CoachRules|null|undefined} rules
 * @param {{ exercise?:Exercise|null, hold?:string, coachName?:string, block?:string, level?:string }} [opts]  hold : raison
 *   qui interdit une hausse aujourd'hui ; coachName : qui a prévu la charge (sans lui, textes neutres : « Comme prévu
 *   dans ton programme. ») ; block : type du bloc (« mobilite » : échauffement, consigne de mobilité pour tout exercice) ;
 *   level : niveau de l'élève (« essentiel » : premier poids donné en repère concret, voir `calibrageWhy`)
 * @returns {Target}
 */
export function nextTarget(hist, item, rules, opts = {}) {
  const ex = opts.exercise === undefined ? getExercise(item && item.exerciseId) : opts.exercise;
  const t = rawTarget(hist, item, normRules(rules), ex, opts.coachName, opts.block, opts.level);
  if (opts.hold && t.increase && isNum(t.lastKg)) {
    return { ...t, kg: t.lastKg, kind: "maintien", increase: false, held: true, why: opts.hold };
  }
  // Premier poids un jour sans hausse (séance prudente, douleur, semaine allégée) : jamais « prends un peu plus ».
  if (opts.hold && t.kind === "calibrage") return { ...t, why: calibrageWhy(ex, opts.level, true) };
  return t;
}

/**
 * @param {HistEntry[]} hist @param {Item} item @param {CoachRules} R @param {Exercise|null|undefined} ex
 * @param {string} [coachName]  prénom du coach ; absent : textes neutres (mode solo compris)
 * @param {string} [block]  type du bloc de l'exercice
 * @param {string} [level]  niveau de l'élève
 * @returns {Target}
 */
function rawTarget(hist, item, R, ex, coachName, block, level) {
  const it = item || /** @type {Item} */ ({ id: "", name: "" });
  const unit = ex ? ex.unit : isNum(it.sec) ? "sec" : isNum(it.m) ? "m" : "reps";
  const reps = Array.isArray(it.reps) && it.reps.length === 2 && isNum(it.reps[0]) && isNum(it.reps[1]) ? it.reps : null;
  const lo = reps ? Math.max(1, Math.min(reps[0], reps[1])) : undefined;
  const hi = reps ? Math.max(1, Math.max(reps[0], reps[1])) : undefined;
  const planned = isNum(it.sets) && it.sets >= 1 ? Math.round(it.sets) : 1;
  // Référence : la dernière séance normale ou prudente (ni légère, ni de semaine allégée).
  const usable = (Array.isArray(hist) ? hist : []).filter(h => h && h.mode !== "legere" && !h.deload && Array.isArray(h.sets) && h.sets.length);
  const last = usable[usable.length - 1];
  const inc = incrementFor(ex);
  const loadable = ex ? ex.load === "charge" : isNum(it.kg);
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
    if (!last) return { ...base, sec: goal, kind: "premiere", increase: false, why: `Tiens ${secTxt(goal)} par série.` };
    const secs = last.sets.map(s => (isNum(s.sec) ? s.sec : 0));
    const minSec = Math.min(...secs);
    const ok = last.sets.length >= planned && minSec >= goal && last.sets.every(feelOk);
    const cap = Math.max(goal, Math.min(goal * 2, 180));
    // Cibles rondes (S-P2-7) : le palier suivant au-dessus du temps tenu (46 s → 50 s, 56 s → 1 min, 1 min → 1 min 15),
    // et en maintien le temps tenu arrondi ; la durée prévue par le coach reste telle quelle.
    const up = roundSec(minSec, "next");
    if (ok && up <= cap) return { ...base, sec: up, kind: "reps", increase: false, why: `Tenu ${secTxt(minSec)} à chaque série la dernière fois : vise ${secTxt(up)}.`, last: summary(last) };
    const held = Math.max(goal, Math.min(cap, minSec || goal));
    const near = roundSec(held);
    const keep = held === goal ? goal : Math.max(goal, near <= cap ? near : roundSec(held, "down"));
    return { ...base, sec: keep, kind: "maintien", increase: false, why: `Vise ${secTxt(keep)} par série.`, last: summary(last) };
  }
  // Répétitions (avec ou sans charge)
  if (!last) {
    if (loadable && isNum(it.kg) && it.kg > 0) return { ...base, kg: it.kg, reps: lo, kind: "premiere", increase: false, why: coachName ? `Charge prévue par ${coachName} : ${kgTxt(it.kg)}.` : `Charge prévue : ${kgTxt(it.kg)}.` };
    if (loadable) return { ...base, reps: lo, kind: "calibrage", increase: false, why: calibrageWhy(ex, level) };
    return { ...base, reps: lo, kind: "premiere", increase: false, why: lo ? `Vise ${n0(lo)} répétitions propres.` : "Fais-le proprement, à ton rythme." };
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
    if (!lo || !hi) return { ...out, reps: minReps || undefined, kind: "maintien", increase: false, why: minReps ? `Vise au moins ${n0(minReps)} répétitions.` : "Fais-le proprement, à ton rythme." };
    const r = Math.min(hi, Math.max(lo, minReps + 1));
    // « Ralentis la descente » : un conseil de force, pas de cardio (ni d'exercice inconnu).
    const force = !!ex && (ex.region === "haut" || ex.region === "bas" || ex.region === "tronc");
    if (minReps >= hi && countOk) return { ...out, reps: hi, kind: "maintien", increase: false, why: `Toutes tes séries à ${n0(hi)} répétitions : bravo !${force ? " Ralentis la descente pour corser." : ""}` };
    return { ...out, reps: r, kind: "reps", increase: false, why: `Vise ${n0(r)} répétitions à chaque série.` };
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
  const down = round05(Math.max(0, lastKg - inc));
  const hausse = (/** @type {string} */ why) => ({ ...out, kg: up, reps: low, lastKg, kind: /** @type {'hausse'} */ ("hausse"), increase: true, why });
  const baisse = () => ({ ...out, kg: down, reps: low, lastKg, kind: /** @type {'baisse'} */ ("baisse"), increase: false, why: `Deux séances difficiles à ${kgTxt(lastKg)} : on redescend à ${kgTxt(down)} pour repartir proprement.` });
  const garde = () => ({ ...out, kg: lastKg, reps: low, lastKg, kind: /** @type {'maintien'} */ ("maintien"), increase: false, why: `Séance dure la dernière fois : on garde ${kgTxt(lastKg)}, vise ${n0(low)} répétitions propres.` });
  if (R.progression === "lineaire") {
    const ok = countOk && minReps >= low && !atKg.some(s => isHard(s) && (isNum(s.reps) ? s.reps : 0) < low);
    if (ok) return hausse(`Séance réussie à ${kgTxt(lastKg)} : +${kgTxt(inc)} cette fois.`);
    if (failed(last) && failed(prev)) return baisse();
    return garde();
  }
  if (R.progression === "ressenti") {
    const easy = atKg.filter(isEasy).length, hard = atKg.filter(isHard).length;
    if (countOk && easy * 2 > atKg.length && minReps >= low) return hausse(`Séries faciles la dernière fois : +${kgTxt(inc)}.`);
    if (failed(last) && failed(prev)) return baisse();
    if (hard * 2 > atKg.length) return garde();
    if (minReps >= high && countOk && atKg.every(feelOk)) return hausse(`Toutes tes séries à ${n0(high)} répétitions, sans forcer : +${kgTxt(inc)}.`);
    const r = Math.min(high, Math.max(low, minReps + 1));
    return { ...out, kg: lastKg, reps: r, lastKg, kind: "reps", increase: false, why: `Même charge, vise ${n0(r)} répétitions à chaque série.` };
  }
  // double progression (par défaut)
  if (countOk && minReps >= high && atKg.every(feelOk)) return hausse(`Toutes tes séries à ${n0(high)} répétitions la dernière fois : +${kgTxt(inc)}.`);
  if (failed(last) && failed(prev)) return baisse();
  if (failed(last)) return garde();
  const r = Math.min(high, Math.max(low, minReps + 1));
  return { ...out, kg: lastKg, reps: r, lastKg, kind: "reps", increase: false, why: `Même charge, vise ${n0(r)} répétitions à chaque série.` };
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
