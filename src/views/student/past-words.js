// @ts-check
/* Hier et les jours d'avant (VE-12) : les mots et les calculs des feuilles, sans interface (testés à part).
   Un jour passé se dit toujours sans doute possible : « hier », « mercredi », « jeudi dernier » (une semaine pile, quand
   on est jeudi), et en toutes lettres dans le titre (« Hier, mercredi 23 décembre »). */
import { cap } from "../../lib/format.js";
import { addDays, dayName, diffDays, fmtDayRel, fmtLong, weekday } from "../../lib/dates.js";
import { getExercise, isPerHand } from "../../domain/exercises.js";
import * as E from "../../engine/index.js";
import { amrapSet, oddValues, setText, setWords } from "./session-plan.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Day} Day */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {{ reps?: number, kg?: number, sec?: number, m?: number }} Vals */
/**
 * Un exercice de la séance à noter après coup : `n` séries à ces valeurs (`v`), déjà notées (`had`), et son nom ; `load` :
 * il se fait avec une charge.
 * @typedef {{ itemId: string, exerciseId?: string, name: string, warm: boolean, n: number, had: number, v: Vals, plan: Vals, hand: boolean, load: boolean }} LateRow
 */
/** Ce que l'élève change d'un exercice : pas fait, un autre nombre de séries, d'autres valeurs. @typedef {Vals & { off?: boolean, n?: number }} LateEdit */

/** « hier », « mercredi », « jeudi dernier » (il y a une semaine). @param {string} date @param {string} today */
export function pastWord(date, today) {
  const n = diffDays(date, today);
  return n <= 0 ? "aujourd'hui" : n === 1 ? "hier" : n >= 7 ? `${dayName(weekday(date))} dernier` : dayName(weekday(date));
}
/** « d'hier », « de mercredi », « d'aujourd'hui ». @param {string} date @param {string} today */
export const ofPast = (date, today) => { const w = pastWord(date, today); return /^[aeiouh]/.test(w) ? `d'${w}` : `de ${w}`; };
/** « Hier, mercredi 23 décembre », « Lundi 21 décembre ». @param {string} date @param {string} today */
export const pastTitle = (date, today) => (diffDays(date, today) === 1 ? `Hier, ${fmtLong(date)}` : cap(fmtLong(date)));
/** « Je l'ai faite hier », « Je l'ai faite mercredi ». @param {string} date @param {string} today */
export const didIt = (date, today) => `Je l'ai faite ${pastWord(date, today)}`;

/**
 * La pesée la plus proche d'un jour, sans compter celle de ce jour-là (on la corrige peut-être) : le repère de « 36,9 kg,
 * vraiment ? ». Celle d'avant (60 jours), sinon celle d'après. @param {Record<string, Day>} days @param {string} date @returns {number|null}
 */
export function weighNear(days, date) {
  const kg = (/** @type {string} */ k) => { const v = days && days[k] && days[k].weight; return v && typeof v.kg === "number" ? v.kg : null; };
  for (let i = 1; i <= 60; i++) { const v = kg(addDays(date, -i)); if (v !== null) return v; }
  for (let i = 1; i <= 7; i++) { const v = kg(addDays(date, i)); if (v !== null) return v; }
  return null;
}

/**
 * Les exercices de la séance, avec ce qui était prévu ce jour-là. Un exercice sans nombre de séries prévu (circuit au
 * temps) : une fois. Déjà notés (séance restée ouverte, ou à compléter) : seulement ce qui manque.
 * @param {TodayPlan} plan @param {SessionLog} log @param {(itemId: string) => import("../../lib/types.js").Item|null} progItem
 * @returns {LateRow[]}
 */
export function lateRows(plan, log, progItem) {
  return plan.items.map(it => {
    const first = it.sets[0], had = (log.sets || []).filter(s => s && s.itemId === it.itemId).length;
    /** @type {any} */
    const src = first || amrapSet(it, progItem(it.itemId)) || {};
    /** @type {Vals} */
    const v = {};
    for (const k of /** @type {const} */ (["reps", "kg", "sec", "m"])) if (typeof src[k] === "number") v[k] = src[k];
    if (!Object.keys(v).length) v.reps = 1;
    return {
      itemId: it.itemId, ...(it.exerciseId ? { exerciseId: it.exerciseId } : {}), name: it.name, warm: E.isWarmBlock(it.blockType),
      n: Math.max(0, (it.sets.length || 1) - had), had, v, plan: v, hand: isPerHand(it.exerciseId || ""),
      load: typeof v.kg === "number" || (getExercise(it.exerciseId || "") || { load: "" }).load === "charge",
    };
  });
}
/** Un exercice, avec ce que l'élève y a changé. @param {LateRow} r @param {LateEdit|undefined} e @returns {LateRow} */
export function editedRow(r, e) {
  if (!e) return r;
  const { off, n, ...v } = e;
  return { ...r, n: off ? 0 : typeof n === "number" ? n : r.n, v: { ...r.v, ...v } };
}
/** Les séries à noter, dans l'ordre de la séance. @param {LateRow[]} rows @returns {(Vals & { itemId: string })[]} */
export const lateSets = rows => rows.flatMap(r => Array.from({ length: r.n }, () => ({ itemId: r.itemId, ...r.v })));
/**
 * « 3 séries de 10 répétitions à 67,5 kg » (Essentiel), « 3 × 10 × 67,5 kg » ailleurs ; « Pas fait » sans série. Une
 * charge jamais choisie se dit : « 3 × 10 répétitions · poids pas noté ».
 * @param {LateRow} r @param {string} level
 */
export function rowText(r, level) {
  if (!r.n) return r.had ? "Déjà noté" : "Pas fait";
  const words = level === "essentiel", t = words ? setWords(r.v, r.hand) : setText(r.v, r.hand);
  const all = r.n < 2 ? t : !words ? `${r.n} × ${t}` : typeof r.v.reps === "number" ? `${r.n} séries de ${t}` : `${r.n} fois ${t}`;
  return r.load && !(typeof r.v.kg === "number" && r.v.kg > 0) ? `${all} · poids pas noté` : all;
}
/** Premier chiffre étonnant de la séance (« 200 kg, vraiment ? »), avec le nom de l'exercice. @param {LateRow[]} rows @returns {{ title: string, text: string }|null} */
export function lateOdd(rows) {
  for (const r of rows) {
    const q = r.n ? oddValues(r.v, r.plan, r.hand) : null;
    if (q) return { title: q.title, text: `${r.name}. ${q.text}` };
  }
  return null;
}

/** Ce qui vient ensuite, après une séance notée après coup : « Prochaine séance vendredi : Séance C. » ("" sans suite). @param {World} w @param {string} clientId @param {number} now */
export function nextLine(w, clientId, now) {
  const ag = E.agendaFor(w, clientId, now);
  if (!ag || ag.today.paused) return "";
  if (ag.today.kind === "seance" && ag.today.sessionId && !ag.today.optional && !ag.today.inProgress) return `Aujourd'hui : ${ag.today.name || "ta séance"}.`;
  return ag.next && ag.next.date > ag.date ? `Prochaine séance ${fmtDayRel(ag.next.date, ag.date)} : ${ag.next.name}.` : "";
}
