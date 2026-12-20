// @ts-check
/**
 * Contexte d'une question à l'assistant (src/ai/README.md §2) : prénoms, niveau, objectif, plan du jour en une
 * phrase, au plus 10 faits courts des 7 derniers jours (séances faites ou manquées, effort ressenti).
 * JAMAIS : nom de famille, âge, santé, douleurs, cycle, poids, repas, notes du coach, paiements, identifiants.
 * Pur (l'instant arrive en argument).
 */
import * as E from "../../engine/index.js";
import { addDays, diffDays, weekday, dayName } from "../../lib/dates.js";
import { num } from "../../lib/format.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {{ firstName:string, coachFirstName:string, level:'essentiel'|'complet'|'expert', goal:string, planToday:string, recent:string[] }} QuestionCtx */

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);
/** « Développé couché » → « développé couché ». @param {string} s */
const low = s => (s && /^[A-ZÀ-Ý][a-zà-ÿ]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s || "");

/**
 * Jour relatif court pour un fait récent : « aujourd'hui », « hier », « mardi ».
 * @param {string} key @param {string} today
 */
export function recentDay(key, today) {
  const n = diffDays(key, today);
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "hier";
  return dayName(weekday(key));
}

/**
 * Plan du jour en une phrase : « Haut A : développé couché 4 × 6, rowing barre 4 × 8 » ou « Repos ».
 * @param {any} plan  TodayPlan du moteur
 */
export function planSentence(plan) {
  if (!plan || plan.kind === "repos" || !Array.isArray(plan.items) || !plan.items.length) return "Repos";
  const name = String(plan.name || "Séance du jour");
  if (plan.kind === "faite") return `${name} : séance déjà faite aujourd'hui`;
  const parts = [];
  for (const it of plan.items.slice(0, 10)) {
    const sets = Array.isArray(it.sets) ? it.sets : [];
    const n = sets.length;
    const first = sets[0] || {};
    const t = it.target || {};
    let vol = "";
    if (isNum(t.sec) || isNum(first.sec)) vol = `${n ? `${n} × ` : ""}${num(isNum(t.sec) ? t.sec : first.sec, 0)} s`;
    else if (isNum(t.m) || isNum(first.m)) vol = `${n ? `${n} × ` : ""}${num(isNum(t.m) ? t.m : first.m, 0)} m`;
    else if (isNum(t.reps) || isNum(first.reps)) vol = `${n ? `${n} × ` : ""}${num(isNum(t.reps) ? t.reps : first.reps, 0)}`;
    const kg = isNum(t.kg) && t.kg > 0 ? ` à ${num(t.kg, 2)} kg` : "";
    parts.push(`${low(String(it.name || ""))}${vol ? ` ${vol}` : ""}${kg}`.trim());
  }
  const s = `${name} : ${parts.filter(Boolean).join(", ")}`;
  return s.length > 580 ? `${s.slice(0, 577)}…` : s;
}

/**
 * @param {World} w @param {string} clientId @param {number} now
 * @returns {QuestionCtx|null}
 */
export function questionCtx(w, clientId, now) {
  const c = E.clientOf(w, clientId);
  if (!c) return null;
  const today = E.todayOf(c, now);
  const days = E.daysOf(w, clientId) || {};
  const from = addDays(today, -7);
  /** @type {{ date:string, text:string }[]} */
  const facts = [];
  for (const s of E.sessionList(days, 40)) {
    if (!s || s.date < from || s.date > today || !s.log) continue;
    const st = s.log.status;
    if (st !== "faite" && st !== "en_cours") continue;
    const effort = st === "faite" && isNum(s.log.rpe) ? `, effort ${s.log.rpe}/10` : "";
    const what = /^séance\b/i.test(String(s.name || "")) ? s.name : `séance ${s.name}`;
    facts.push({ date: s.date, text: `${recentDay(s.date, today)} : ${what} ${st === "faite" ? "faite" : "commencée"}${effort}` });
  }
  const program = E.programFor(w, clientId);
  if (program) {
    const m = E.metrics(c, days, from, addDays(today, -1), { program, today, viewer: "eleve" });
    for (const d of Array.isArray(m.missed) ? m.missed : []) facts.push({ date: d, text: `${recentDay(d, today)} : séance prévue, pas faite` });
  }
  facts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return {
    firstName: String(c.firstName || "").trim(),
    coachFirstName: w.coach ? String(w.coach.firstName || "").trim() : "",
    level: c.level === "essentiel" || c.level === "expert" ? c.level : "complet",
    goal: c.goal && typeof c.goal.label === "string" ? c.goal.label : "",
    planToday: planSentence(E.todayFor(w, clientId, now)),
    recent: facts.slice(0, 10).map(f => f.text),
  };
}
