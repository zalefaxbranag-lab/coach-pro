// @ts-check
/**
 * Contexte de la dictée envoyé à l'IA (src/ai/README.md §2) : le strict minimum. Prénoms seulement, niveau, date du
 * jour de l'élève, séance prévue aujourd'hui (exercices et identifiants), habitudes suivies, zones possibles.
 * JAMAIS : nom de famille, âge, santé, cycle, poids passés, notes du coach, paiements, identifiants d'élèves.
 * Pur (l'instant arrive en argument).
 */
import * as E from "../../engine/index.js";
import { findItem } from "../../domain/program.js";
import { ZONE_IDS } from "../../domain/zones.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {{ id:string, name:string, exerciseId?:string, sets?:number, reps?:[number,number], kg?:number }} SessionItemCtx */
/**
 * @typedef {{ firstName:string, coachFirstName:string, level:'essentiel'|'complet'|'expert', date:string,
 *   session?:{ name:string, items:SessionItemCtx[] }, habits:{ id:string, label:string }[], zones:string[] }} DicteeCtx
 */

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);

/**
 * `date` : le jour dont parle ce morceau de dictée (hier, lundi…, voir dictation-days.js) : la séance envoyée est celle de
 * ce jour-là. Absent : aujourd'hui.
 * @param {World} w @param {string} clientId @param {number} now @param {string} [date]
 * @returns {DicteeCtx|null}
 */
export function dicteeCtx(w, clientId, now, date) {
  const c = E.clientOf(w, clientId);
  if (!c) return null;
  const today = E.todayOf(c, now), past = typeof date === "string" && date < today ? date : null;
  /** @type {DicteeCtx} */
  const ctx = {
    firstName: String(c.firstName || "").trim(),
    coachFirstName: w.coach ? String(w.coach.firstName || "").trim() : "",
    level: c.level === "essentiel" || c.level === "expert" ? c.level : "complet",
    date: past || today,
    habits: (Array.isArray(c.habits) ? c.habits : []).filter(h => typeof h === "string" && h.trim()).map(h => ({ id: h, label: h })),
    zones: [...ZONE_IDS],
  };
  const late = past ? E.pastPlan(w, { clientId, date: past }, now) : null;
  const plan = past ? late && late.plan : E.todayFor(w, clientId, now);
  if (plan && plan.kind === "seance" && plan.sessionId && Array.isArray(plan.items) && plan.items.length) {
    const program = E.programOfLog(w, clientId, plan.log);
    ctx.session = { name: plan.name || "Séance du jour", items: plan.items.slice(0, 40).map(pi => itemCtx(pi, program)) };
  }
  return ctx;
}

/**
 * @param {any} pi  PlanItem du moteur @param {any} program
 * @returns {SessionItemCtx}
 */
function itemCtx(pi, program) {
  /** @type {SessionItemCtx} */
  const it = { id: pi.itemId, name: pi.name };
  if (typeof pi.exerciseId === "string" && pi.exerciseId) it.exerciseId = pi.exerciseId;
  const sets = Array.isArray(pi.sets) ? pi.sets : [];
  if (sets.length) it.sets = sets.length;
  const found = program ? findItem(program, pi.itemId) : null;
  const pr = found && found.item && Array.isArray(found.item.reps) && found.item.reps.length === 2 ? found.item.reps : null;
  if (pr && isNum(pr[0]) && isNum(pr[1])) it.reps = [Math.min(pr[0], pr[1]), Math.max(pr[0], pr[1])];
  else {
    const reps = sets.map(s => s && s.reps).filter(isNum);
    if (reps.length) it.reps = [Math.min(...reps), Math.max(...reps)];
  }
  const kg = pi.target && isNum(pi.target.kg) ? pi.target.kg : sets.map(s => s && s.kg).find(isNum);
  if (isNum(kg) && kg > 0) it.kg = kg;
  return it;
}
