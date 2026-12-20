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
import { fmtKg, num, secTxt } from "./util.js";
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
/** @typedef {{ date:string, logId:string, mode:string, by:string, sets:SetLog[] }} HistEntry */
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
 * Historique d'un exercice de séance, du plus ancien au plus récent (au plus `max` séances, 6 mois en arrière).
 * itemId null : toutes les séries de cet exercice, quel que soit l'item (exercice de remplacement).
 * @param {Record<string, Day>} days @param {string|null} itemId @param {string|null|undefined} exerciseId
 * @param {string} beforeKey  jour exclu (on regarde avant) @param {number} [max] @param {string} [itemExerciseId]
 * @returns {HistEntry[]}
 */
export function itemHistory(days, itemId, exerciseId, beforeKey, max = 3, itemExerciseId) {
  /** @type {HistEntry[]} */
  const out = [];
  const end = dn(beforeKey);
  for (const e of logDays(days)) {
    if (e.d >= end) continue;
    if (e.d < end - 180 || out.length >= max) break;
    const idx = dayIndex(e.day);
    for (let i = idx.length - 1; i >= 0 && out.length < max; i--) {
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
      if (sets.length) out.push({ date: e.key, logId: l.id, mode: l.mode || "normale", by: l.by || "eleve", sets });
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

/** Résumé d'une séance passée pour l'affichage. @param {HistEntry} h */
const summary = h => ({ date: h.date, sets: h.sets.map(s => { const o = {}; if (isNum(s.kg)) o.kg = s.kg; if (isNum(s.reps)) o.reps = s.reps; if (isNum(s.sec)) o.sec = s.sec; if (isNum(s.m)) o.m = s.m; return o; }) });

/**
 * Cible de la prochaine fois pour un exercice.
 * @param {HistEntry[]} hist  séances passées de cet exercice (ordre chronologique)
 * @param {Item} item  prescription du coach
 * @param {CoachRules|null|undefined} rules
 * @param {{ exercise?:Exercise|null, hold?:string, coachName?:string, block?:string }} [opts]  hold : raison qui interdit
 *   une hausse aujourd'hui ; coachName : qui a prévu la charge (sans lui, textes neutres : « Comme prévu dans ton
 *   programme. ») ; block : type du bloc (« mobilite » : échauffement, consigne de mobilité pour tout exercice)
 * @returns {Target}
 */
export function nextTarget(hist, item, rules, opts = {}) {
  const t = rawTarget(hist, item, normRules(rules), opts.exercise === undefined ? getExercise(item && item.exerciseId) : opts.exercise, opts.coachName, opts.block);
  if (opts.hold && t.increase && isNum(t.lastKg)) {
    return { ...t, kg: t.lastKg, kind: "maintien", increase: false, held: true, why: opts.hold };
  }
  return t;
}

/**
 * @param {HistEntry[]} hist @param {Item} item @param {CoachRules} R @param {Exercise|null|undefined} ex
 * @param {string} [coachName]  prénom du coach ; absent : textes neutres (mode solo compris)
 * @param {string} [block]  type du bloc de l'exercice
 * @returns {Target}
 */
function rawTarget(hist, item, R, ex, coachName, block) {
  const it = item || /** @type {Item} */ ({ id: "", name: "" });
  const unit = ex ? ex.unit : isNum(it.sec) ? "sec" : isNum(it.m) ? "m" : "reps";
  const reps = Array.isArray(it.reps) && it.reps.length === 2 && isNum(it.reps[0]) && isNum(it.reps[1]) ? it.reps : null;
  const lo = reps ? Math.max(1, Math.min(reps[0], reps[1])) : undefined;
  const hi = reps ? Math.max(1, Math.max(reps[0], reps[1])) : undefined;
  const planned = isNum(it.sets) && it.sets >= 1 ? Math.round(it.sets) : 1;
  const usable = (Array.isArray(hist) ? hist : []).filter(h => h && h.mode !== "legere" && Array.isArray(h.sets) && h.sets.length);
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
    if (ok && minSec + 5 <= cap) return { ...base, sec: minSec + 5, kind: "reps", increase: false, why: `Tenu ${secTxt(minSec)} à chaque série la dernière fois : vise ${secTxt(minSec + 5)}.`, last: summary(last) };
    return { ...base, sec: Math.max(goal, Math.min(cap, minSec || goal)), kind: "maintien", increase: false, why: `Vise ${secTxt(Math.max(goal, Math.min(cap, minSec || goal)))} par série.`, last: summary(last) };
  }
  // Répétitions (avec ou sans charge)
  if (!last) {
    if (loadable && isNum(it.kg) && it.kg > 0) return { ...base, kg: it.kg, reps: lo, kind: "premiere", increase: false, why: coachName ? `Charge prévue par ${coachName} : ${kgTxt(it.kg)}.` : `Charge prévue : ${kgTxt(it.kg)}.` };
    if (loadable) return { ...base, reps: lo, kind: "calibrage", increase: false, why: "Première fois : choisis une charge où les deux dernières répétitions sont dures mais propres." };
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

/** @typedef {{ kg:number, repsAtKg:number, reps:number, sec:number, logs:Set<string> }} Best */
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
  b.logs.add(logId);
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
        for (const id of x.logs) b.logs.add(id);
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
/**
 * Un record n'a de sens que sur un exercice de la bibliothèque chargé ou compté en répétitions (force) : jamais sur la
 * mobilité, les étirements, la respiration, le cardio ou une consigne sans exercice.
 * @param {unknown} exerciseId
 */
export function recordable(exerciseId) {
  if (typeof exerciseId !== "string") return false;
  let ok = RECORDABLE.get(exerciseId);
  if (ok === undefined) {
    const ex = getExercise(exerciseId);
    ok = !!ex && ex.region !== "mobilite" && ex.region !== "cardio" && (ex.load === "charge" || ex.unit === "reps");
    RECORDABLE.set(exerciseId, ok);
  }
  return ok;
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
