// @ts-check
/**
 * Commandes : transformations pures du monde, `(world, args, now) → World`.
 * - Immuables : le monde reçu n'est jamais modifié (partage structurel).
 * - Argument invalide ou rien à faire → le MÊME monde (même référence). Jamais d'exception.
 * - Identifiants déterministes (id fourni, sinon préfixe + élève + instant, jamais de hasard).
 */
import { getExercise } from "../domain/exercises.js";
import { isZone } from "../domain/zones.js";
import { HEALTH_IDS, isFlagged } from "../domain/health.js";
import { parseMeal } from "../domain/nutrition.js";
import { cloneForClient, repairProgram, diffPrograms, findItem } from "../domain/program.js";
import { getTemplate } from "../domain/templates.js";
import { setClient, setDay, upsertProgram, setCardState, upsertCheckin, setCoach as storeSetCoach } from "../lib/store.js";
import { clean, cleanText } from "../lib/format.js";
import { fmtDM } from "../lib/dates.js";
import { hash } from "../lib/rng.js";
import { sharedPlan, alternativeFor, zonesOf } from "./session.js";
import { bestsBeforeSet, beatsRecord, isRecordSet } from "./progression.js";
import { nutritionFor } from "./nutrition.js";
import { weeklyCheckin, currentCheckin, checkinId, dueOf } from "./checkin.js";
import { zoneAu, painOf } from "./readiness.js";
import { syncAgendaDecisions, progressionDecisions, substitutionDecision, dayRecalcDecision, proposalDecision, applyEffects, revertEffects } from "./decisions.js";
import { queue, draftFor } from "./queue.js";
import {
  normRules, rulesOf, isNum, clientOf, daysOf, programFor, todayOf, tzOf, coachTzOf, at, shift, gap, dn, wdn, isKey,
  cleanId, findSessionAny, sessionItems, logsOf, setsOf, openLog, countsForAgenda, validTz, dayKeyOf, logDays, num, LIVE_MS,
} from "./util.js";
import { arr, newId, addMessage, decisionOf, patchDecision } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").SetLog} SetLog */
/** @typedef {import("../lib/types.js").Message} Message */
/** @typedef {import("../lib/types.js").Checkin} Checkin */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Payment} Payment */

/* ================= Garde-fous ================= */

/**
 * Enveloppe commune : jamais d'exception, monde inchangé si l'entrée n'a pas de sens.
 * @param {(w: World, a: any, now: number) => World} fn
 * @returns {(w: World, a: any, now: number) => World}
 */
const cmd = fn => (w, a, now) => {
  if (!w || typeof w !== "object" || !isNum(now) || now < 0) return w;
  try {
    const r = fn(w, a && typeof a === "object" ? a : {}, now);
    return r && typeof r === "object" ? r : w;
  } catch {
    return w;
  }
};
/** @param {unknown} v @param {number} lo @param {number} hi @returns {v is number} */
const inRange = (v, lo, hi) => isNum(v) && v >= lo && v <= hi;
/** @param {unknown} v @param {number} lo @param {number} hi @returns {v is number} */
const intIn = (v, lo, hi) => Number.isInteger(v) && /** @type {number} */ (v) >= lo && /** @type {number} */ (v) <= hi;
/** @param {number} v @param {number} step */
const snap = (v, step) => Math.round(v / step) * step;
/** Jour visé : `date` (passé récent) sinon aujourd'hui. @param {Client} c @param {number} now @param {unknown} date @param {number} [back] */
function dateArg(c, now, date, back = 60) {
  const today = todayOf(c, now);
  if (date === undefined || date === null || date === "") return today;
  if (typeof date !== "string" || !isKey(date)) return null;
  const g = gap(date, today);
  return g >= 0 && g <= back ? /** @type {string} */ (date) : null;
}
/** Instant à mettre sur une saisie d'un jour passé (midi local), sinon now. @param {Client} c @param {string} date @param {number} now */
const stamp = (c, date, now) => (date === todayOf(c, now) ? now : Math.min(now, at(date, 12, 0, tzOf(c))));
/** Identifiant de journal de séance déjà pris chez cet élève ? @param {World} w @param {string} clientId @param {string} id */
function logIdTaken(w, clientId, id) {
  for (const e of logDays(daysOf(w, clientId))) for (const l of logsOf(e.day)) if (l.id === id) return true;
  return false;
}
/** Journal en cours (aujourd'hui, ou commencé hier soir il y a moins de 8 h). @param {World} w @param {Client} c @param {number} now @param {unknown} [logId] */
function findOpen(w, c, now, logId) {
  const days = daysOf(w, c.id);
  const today = todayOf(c, now);
  for (const date of [today, shift(today, -1)]) {
    const l = openLog(days[date]);
    if (!l) continue;
    if (logId && l.id !== logId) continue;
    if (date !== today && !(isNum(l.startedAt) && now - l.startedAt < LIVE_MS)) continue;
    return { date, log: l };
  }
  return null;
}
/** Remplace un journal dans une journée. @param {World} w @param {string} clientId @param {string} date @param {string} logId @param {(l: SessionLog) => SessionLog} fn */
function setLog(w, clientId, date, logId, fn) {
  return setDay(w, clientId, date, d => {
    const logs = logsOf(d);
    const i = logs.findIndex(l => l.id === logId);
    if (i < 0) return d;
    const next = fn(logs[i]);
    if (next === logs[i]) return d;
    const sessions = logs.slice();
    sessions[i] = next;
    return { ...d, sessions };
  });
}
/**
 * Prénom du coach (« ton coach » s'il n'en a pas) ; null en mode solo (`world.coach === null`) : aucun texte ne parle
 * alors d'un coach.
 * @param {World} w @returns {string|null}
 */
const coachName = w => (w.coach ? w.coach.firstName || "ton coach" : null);
/** « alternative prévue par Léa » / « … par le coach » / « … dans ton programme » (solo). @param {string|null} coach */
const altBy = coach => (coach ? `alternative prévue par ${coach === "ton coach" ? "le coach" : coach}` : "alternative prévue dans ton programme");
/** Règle affichée pour un remplacement sur douleur. @param {number} threshold @param {string|null} coach */
const painRule = (threshold, coach) => `Douleur au-dessus de ton seuil (${threshold}/10) : ${altBy(coach)}, sinon exercice retiré.`;
/** Pourquoi il n'y a pas encore de séance possible. @param {World} w */
const noProgramWhy = w => { const c = coachName(w); return c ? `Pas encore de programme : ${c} le prépare.` : "Pas encore de programme : choisis-en un dans Séances."; };

/* ================= Séries ================= */

/**
 * Série validée (ou null) à partir des arguments.
 * @param {any} s @param {number} now @returns {Omit<SetLog, "itemId"|"set"|"at">|null}
 */
function setFields(s, now) {
  /** @type {any} */
  const o = {};
  if (s.reps !== undefined) { if (!intIn(s.reps, 0, 1000)) return null; o.reps = s.reps; }
  if (s.kg !== undefined) { if (!inRange(s.kg, 0, 500)) return null; o.kg = snap(s.kg, 0.25); }
  if (s.sec !== undefined) { if (!inRange(s.sec, 0, 36000)) return null; o.sec = Math.round(s.sec); }
  if (s.m !== undefined) { if (!inRange(s.m, 0, 100000)) return null; o.m = Math.round(s.m); }
  if (o.reps === undefined && o.sec === undefined && o.m === undefined) return null;
  if (s.feel !== undefined) { if (!["facile", "correct", "dur"].includes(s.feel)) return null; o.feel = s.feel; }
  if (s.rir !== undefined) { if (!inRange(s.rir, 0, 10)) return null; o.rir = Math.round(s.rir); }
  return o;
}

/**
 * Ajoute des séries au journal en cours (records détectés au passage).
 * @param {World} w @param {Client} c @param {{date:string, log:SessionLog}} open @param {any[]} list @param {number} now
 */
function appendSets(w, c, open, list, now) {
  const { date, log } = open;
  const session = findSessionAny(w, c.id, log.sessionId);
  if (!session) return w;
  const items = new Map(sessionItems(session).map(it => [it.id, it]));
  const subs = new Map(arr(log.subs).map(s => [s.itemId, s]));
  const days = daysOf(w, c.id);
  /** @type {Map<string, any>} */
  const bests = new Map();
  const sets = setsOf(log).slice();
  let last = sets.reduce((m, s) => Math.max(m, isNum(s.at) ? s.at : 0), 0);
  for (const raw of list) {
    if (!raw || typeof raw !== "object" || typeof raw.itemId !== "string") return w;
    const it = items.get(raw.itemId);
    if (!it) return w;
    const sub = subs.get(it.id);
    if (sub && !sub.to) return w; // exercice retiré aujourd'hui
    let exId = sub ? sub.to : it.exerciseId;
    if (raw.exerciseId !== undefined) { if (!getExercise(raw.exerciseId)) return w; exId = raw.exerciseId; }
    const f = setFields(raw, now);
    if (!f) return w;
    let t = isNum(raw.at) && raw.at <= now + 60000 && raw.at >= (isNum(log.startedAt) ? log.startedAt - 60000 : 0) ? raw.at : now;
    if (t < last) t = last; // ordre chronologique
    last = t;
    /** @type {SetLog} */
    const s = { itemId: it.id, set: sets.filter(x => x.itemId === it.id).length + 1, at: t, ...f };
    if (exId) s.exerciseId = exId;
    if (exId && ((f.kg && f.reps) || f.reps || f.sec)) {
      let b = bests.get(exId);
      if (!b) { b = bestsBeforeSet(days, date, exId, t); bests.set(exId, b); }
      if (beatsRecord(s, b)) s.pr = true;
      const kg = s.kg || 0, reps = s.reps || 0, sec = s.sec || 0;
      if (kg > b.kg) { b.kg = kg; b.repsAtKg = reps; } else if (kg === b.kg && reps > b.repsAtKg) b.repsAtKg = reps;
      if (kg === 0 && reps > b.reps) b.reps = reps;
      if (sec > b.sec) b.sec = sec;
      b.logs.add(log.id);
    }
    sets.push(s);
  }
  return setLog(w, c.id, date, log.id, l => ({ ...l, sets }));
}

/* ================= Élève : forme du jour ================= */

export const saveReadiness = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !intIn(a.sleep, 1, 3) || !intIn(a.energy, 1, 3)) return w;
  /** @type {any} */
  let pain = null;
  if (a.pain) {
    if (!isZone(a.pain.zone) || !inRange(a.pain.score, 0, 10)) return w;
    if (a.pain.score > 0) {
      pain = { zone: a.pain.zone, score: Math.round(a.pain.score) };
      // La note de l'élève reste avec sa douleur (nouvelle note, sinon celle déjà notée aujourd'hui pour la même zone).
      const prev = painOf((daysOf(w, c.id)[todayOf(c, now)] || {}).readiness);
      const note = cleanText(a.pain.note, 500) || (prev && prev.zone === pain.zone ? prev.note : "");
      if (note) pain.note = note;
    }
  }
  /** @type {import("../lib/types.js").Readiness} */
  const r = { at: now, sleep: a.sleep, energy: a.energy, pain };
  if (a.sleepH !== undefined && inRange(a.sleepH, 0, 16)) r.sleepH = snap(a.sleepH, 0.25);
  return setDay(w, c.id, todayOf(c, now), d => ({ ...d, readiness: r }));
});

export const setSick = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || typeof a.sick !== "boolean") return w;
  return setDay(w, c.id, todayOf(c, now), d => {
    if (!!d.sick === a.sick) return d;
    const n = { ...d };
    if (a.sick) n.sick = true; else delete n.sick;
    return n;
  });
});

/* ================= Élève : séance ================= */

/**
 * Peut-on commencer une séance maintenant ? (une seule séance par jour)
 * @param {World} w @param {string} clientId @param {number} now @param {string} [sessionId]
 * @returns {{ok:boolean, why:string}}
 */
export function canStartSession(w, clientId, now, sessionId) {
  const c = clientOf(w, clientId);
  if (!c) return { ok: false, why: "Élève introuvable." };
  const p = programFor(w, clientId);
  if (!p || !arr(p.sessions).length) return { ok: false, why: noProgramWhy(w) };
  if (sessionId && !p.sessions.some(s => s && s.id === sessionId)) return { ok: false, why: "Séance introuvable dans ton programme." };
  if (findOpen(w, c, now)) return { ok: false, why: "Une séance est déjà en cours." };
  const day = daysOf(w, clientId)[todayOf(c, now)];
  if (logsOf(day).some(countsForAgenda)) return { ok: false, why: "Séance déjà faite aujourd'hui. Une seule par jour : repose-toi." };
  return { ok: true, why: "" };
}

export const startSession = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !canStartSession(w, c.id, now, a.sessionId).ok) return w;
  if (a.mode !== undefined && !["normale", "prudente", "legere"].includes(a.mode)) return w;
  const program = /** @type {Program} */ (programFor(w, c.id));
  const days = daysOf(w, c.id);
  const R = rulesOf(w);
  const base = { decisions: w.decisions, coachName: w.coach ? w.coach.firstName : undefined, solo: !w.coach };
  let plan = sharedPlan(c, program, days, R, now, { ...base, sessionId: a.sessionId, mode: a.mode });
  let sid = a.sessionId || plan.sessionId || (plan.agenda.next && plan.agenda.next.sessionId) || program.sessions[0].id;
  if (sid !== plan.sessionId || plan.mode === "repos") plan = sharedPlan(c, program, days, R, now, { ...base, sessionId: sid, mode: a.mode || (plan.mode === "repos" ? "legere" : undefined) });
  if (!plan.sessionId) return w;
  const today = todayOf(c, now);
  const id = newId(a.id, "log", c.id, now, x => logIdTaken(w, c.id, x));
  const items = new Map(sessionItems(findSessionAny(w, c.id, plan.sessionId)).map(it => [it.id, it]));
  const subs = [
    ...plan.substitutions.map(s => ({ itemId: s.itemId, from: s.from, to: s.to, why: s.why })),
    ...plan.removed.map(r => ({ itemId: r.itemId, from: (items.get(r.itemId) || {}).exerciseId || "", to: "", why: r.why })),
  ];
  const mode = plan.mode === "repos" ? "legere" : plan.mode;
  /** @type {SessionLog} */
  const log = { id, sessionId: plan.sessionId, name: plan.name || "Séance", mode, status: "en_cours", startedAt: now, sets: [], by: "eleve", subs };
  let n = setDay(w, c.id, today, d => ({ ...d, sessions: [...logsOf(d), log] }));
  const coach = coachName(w);
  for (const s of subs) {
    const it = items.get(s.itemId);
    n = substitutionDecision(n, {
      clientId: c.id, logId: id, date: today, itemId: s.itemId, from: s.from, fromName: it ? it.name : s.from, to: s.to || null,
      toName: s.to ? (getExercise(s.to) || { name: s.to }).name : undefined, why: s.why, rule: painRule(R.painThreshold, coach),
    }, now);
  }
  return n;
});

export const logSet = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  const open = findOpen(w, c, now, a.logId);
  return open ? appendSets(w, c, open, [a], now) : w;
});

export const logSets = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !Array.isArray(a.sets) || !a.sets.length || a.sets.length > 200) return w;
  const open = findOpen(w, c, now, a.logId);
  return open ? appendSets(w, c, open, a.sets, now) : w;
});

/** Journal (en cours ou fini) d'un jour récent. @param {World} w @param {Client} c @param {number} now @param {any} a */
function findLog(w, c, now, a) {
  const date = dateArg(c, now, a.date, 7);
  if (!date || typeof a.logId !== "string") return null;
  const days = daysOf(w, c.id);
  for (const k of a.date ? [date] : [date, shift(date, -1)]) {
    const log = logsOf(days[k]).find(l => l.id === a.logId);
    if (log) return { date: k, log };
  }
  return null;
}

export const updateSet = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || typeof a.itemId !== "string" || !intIn(a.set, 1, 200) || !a.patch || typeof a.patch !== "object") return w;
  const f = findLog(w, c, now, a);
  if (!f) return w;
  const sets = setsOf(f.log);
  const i = sets.findIndex(s => s.itemId === a.itemId && s.set === a.set);
  if (i < 0) return w;
  const cur = sets[i];
  const merged = { reps: cur.reps, kg: cur.kg, sec: cur.sec, m: cur.m, feel: cur.feel, rir: cur.rir, ...a.patch };
  for (const k of Object.keys(merged)) if (merged[k] === undefined || merged[k] === null) delete merged[k];
  const fields = setFields(merged, now);
  if (!fields) return w;
  /** @type {SetLog} */
  const s = { itemId: cur.itemId, set: cur.set, at: cur.at, ...fields };
  if (cur.exerciseId) s.exerciseId = cur.exerciseId;
  if (s.exerciseId) {
    const b = bestsBeforeSet(daysOf(w, c.id), f.date, s.exerciseId, s.at, cur);
    if (beatsRecord(s, b)) s.pr = true;
  }
  const next = sets.slice();
  next[i] = s;
  return setLog(w, c.id, f.date, f.log.id, l => ({ ...l, sets: next }));
});

export const removeSet = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || typeof a.itemId !== "string" || !intIn(a.set, 1, 200)) return w;
  const f = findLog(w, c, now, a);
  if (!f) return w;
  const sets = setsOf(f.log);
  if (!sets.some(s => s.itemId === a.itemId && s.set === a.set)) return w;
  let k = 0;
  const next = sets.filter(s => !(s.itemId === a.itemId && s.set === a.set)).map(s => (s.itemId === a.itemId ? { ...s, set: ++k } : s));
  return setLog(w, c.id, f.date, f.log.id, l => ({ ...l, sets: next }));
});

export const substituteItem = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || typeof a.itemId !== "string") return w;
  const open = findOpen(w, c, now, a.logId);
  if (!open) return w;
  const it = sessionItems(findSessionAny(w, c.id, open.log.sessionId)).find(x => x.id === a.itemId);
  if (!it) return w;
  const to = a.toExerciseId === null ? null : getExercise(a.toExerciseId);
  if (a.toExerciseId !== null && (!to || to.id === it.exerciseId)) return w;
  const coachAlt = !!to && arr(it.alternatives).includes(to.id);
  const solo = !w.coach;
  const why = clean(a.why, 200) || (to ? `Exercice remplacé : ${it.name} → ${to.name}${coachAlt ? (solo ? ", une alternative prévue dans ton programme" : ", une alternative prévue par ton coach") : ""}.` : `Exercice retiré pour aujourd'hui : ${it.name}.`);
  const sub = { itemId: it.id, from: it.exerciseId || "", to: to ? to.id : "", why };
  let n = setLog(w, c.id, open.date, open.log.id, l => ({ ...l, subs: [...arr(l.subs).filter(s => s && s.itemId !== it.id), sub] }));
  n = substitutionDecision(n, {
    clientId: c.id, logId: open.log.id, date: open.date, itemId: it.id, from: sub.from, fromName: it.name, to: to ? to.id : null,
    toName: to ? to.name : undefined, why, rule: coachAlt ? (solo ? "Alternative prévue dans ton programme." : "Alternative prévue par le coach.") : solo ? "Ton choix." : "Choix de l'élève.",
  }, now);
  return n;
});

export const reportPain = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !isZone(a.zone) || !inRange(a.score, 0, 10)) return w;
  const score = Math.round(a.score);
  const R = rulesOf(w);
  const today = todayOf(c, now);
  const note = cleanText(a.note, 500);
  // L'entrée douleur garde la note de l'élève, quel que soit le seuil (sans nouvelle note : celle déjà notée pour cette
  // zone aujourd'hui). Le coach la voit selon les consentements (forme) : `metrics().pains`, carte Sécurité.
  const prev = painOf((daysOf(w, c.id)[today] || {}).readiness);
  const keep = note || (prev && prev.zone === a.zone ? prev.note || "" : "");
  /** @type {any} */
  const entry = score > 0 ? { zone: a.zone, score, ...(keep ? { note: keep } : {}) } : null;
  let n = setDay(w, c.id, today, d => ({ ...d, readiness: d.readiness ? { ...d.readiness, pain: entry } : /** @type {any} */ ({ at: now, pain: entry }) }));
  if (score < R.painThreshold) return n;
  const coach = coachName(n);
  const changes = [];
  const open = findOpen(n, c, now);
  if (open) {
    n = setLog(n, c.id, open.date, open.log.id, l => ({ ...l, mode: "prudente" }));
    const plan = sharedPlan(c, programFor(n, c.id), daysOf(n, c.id), R, now, { decisions: n.decisions, coachName: n.coach ? n.coach.firstName : undefined, solo: !n.coach, sessionId: open.log.sessionId });
    const items = new Map(sessionItems(findSessionAny(n, c.id, open.log.sessionId)).map(it => [it.id, it]));
    const logNow = logsOf(daysOf(n, c.id)[open.date]).find(l => l.id === open.log.id);
    const subs = new Map(arr(logNow && logNow.subs).map(s => [s.itemId, s]));
    // Exercices de la séance tels qu'ils sont maintenant : un remplacement évite de les doubler.
    const taken = new Set([...items.values()].map(it => { const s = subs.get(it.id); return s ? s.to : it.exerciseId; }).filter(Boolean));
    for (const pi of plan.items) {
      const it = items.get(pi.itemId);
      if (!it) continue;
      const cur = subs.get(it.id);
      const curEx = cur ? cur.to : it.exerciseId;
      if (!curEx || !zonesOf(curEx).includes(a.zone)) continue;
      if (pi.done >= pi.sets.length && pi.sets.length > 0) continue; // déjà terminé
      const alt = alternativeFor(it, [a.zone], taken);
      if (alt) taken.add(alt.ex.id);
      const fromName = cur && cur.to ? (getExercise(cur.to) || { name: it.name }).name : it.name;
      const why = alt
        ? `Douleur ${zoneAu(a.zone)} (${score}/10) : exercice remplacé, ${fromName} → ${alt.ex.name}${alt.soft ? " (mobilité douce)" : alt.byCoach ? `, l'${altBy(coach)}` : ""}.`
        : `Douleur ${zoneAu(a.zone)} (${score}/10) : exercice retiré pour aujourd'hui (${fromName}), aucune alternative prévue.`;
      const sub = { itemId: it.id, from: it.exerciseId || "", to: alt ? alt.ex.id : "", why };
      n = setLog(n, c.id, open.date, open.log.id, l => ({ ...l, subs: [...arr(l.subs).filter(s => s && s.itemId !== it.id), sub] }));
      n = substitutionDecision(n, {
        clientId: c.id, logId: open.log.id, date: open.date, itemId: it.id, from: sub.from, fromName, to: alt ? alt.ex.id : null,
        toName: alt ? alt.ex.name : undefined, why, zone: a.zone, rule: painRule(R.painThreshold, coach),
      }, now);
      changes.push(alt ? `${fromName} → ${alt.ex.name}` : `${fromName} retiré`);
    }
  }
  const what = open ? (changes.length ? ` ${changes.join(", ")}.` : " Séance passée en mode prudent.") : " La séance du jour sera adaptée.";
  const text = `Douleur ${zoneAu(a.zone)} (${score}/10) signalée${open ? " pendant la séance" : ""}.${what}${note ? ` Note de ${c.firstName} : « ${note} »` : ""}`;
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ref: { type: "alerte", id: `pain_${today}_${a.zone}`, label: `Douleur ${zoneAu(a.zone)}` } }, now);
});

export const finishSession = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  const open = findOpen(w, c, now, a.logId);
  if (!open) return w;
  if (a.rpe !== undefined && a.rpe !== null && !inRange(a.rpe, 1, 10)) return w;
  const note = cleanText(a.note, 1000);
  let n = setLog(w, c.id, open.date, open.log.id, l => {
    /** @type {SessionLog} */
    const x = { ...l, status: "faite", endedAt: Math.max(now, l.startedAt || now) };
    if (isNum(a.rpe)) x.rpe = Math.round(a.rpe);
    if (note) x.note = note;
    return x;
  });
  n = progressionDecisions(n, c.id, open.date, open.log.id, now);
  const sets = setsOf(open.log);
  const min = Math.max(1, Math.round((now - (open.log.startedAt || now)) / 60000));
  const prs = sets.filter(isRecordSet).length;
  const text = `Séance faite : ${open.log.name}, ${num(sets.length, 0)} ${sets.length > 1 ? "séries" : "série"} en ${num(min, 0)} min${isNum(a.rpe) ? `, RPE ${Math.round(a.rpe)}` : ""}.${prs ? ` ${prs > 1 ? `${prs} records` : "Un record"} !` : ""}`;
  n = addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ref: { type: "seance", id: open.log.id, label: open.log.name } }, now);
  if (note) n = addMessage(n, { clientId: c.id, from: "eleve", at: now, kind: "texte", text: note, ref: { type: "seance", id: open.log.id, label: open.log.name } }, now);
  return n;
});

export const abandonSession = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  const open = findOpen(w, c, now, a.logId);
  if (!open) return w;
  return setLog(w, c.id, open.date, open.log.id, l => ({ ...l, status: "abandonnee", endedAt: Math.max(now, l.startedAt || now) }));
});

/* ================= Élève : séries hors programme ================= */

/** Série libre validée strictement (null si un champ est faux ou si rien n'est mesuré). @param {any} s */
function freeSetFields(s) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  /** @type {{reps?:number, kg?:number, sec?:number, m?:number}} */
  const o = {};
  if (s.reps !== undefined) { if (!intIn(s.reps, 1, 1000)) return null; o.reps = s.reps; }
  if (s.kg !== undefined) { if (!inRange(s.kg, 0, 500)) return null; o.kg = snap(s.kg, 0.25); }
  if (s.sec !== undefined) { if (!inRange(s.sec, 1, 36000)) return null; o.sec = Math.round(s.sec); }
  if (s.m !== undefined) { if (!inRange(s.m, 1, 100000)) return null; o.m = Math.round(s.m); }
  return o.reps === undefined && o.sec === undefined && o.m === undefined ? null : o;
}
/** Identifiant de série libre déjà pris chez cet élève ? @param {World} w @param {string} clientId @param {string} id */
function freeIdTaken(w, clientId, id) {
  const days = daysOf(w, clientId);
  for (const k in days) for (const e of arr(/** @type {any} */ (days[k] || {}).free)) if (e && e.id === id) return true;
  return false;
}

/**
 * Note des séries hors programme (dictée, exercice en plus) dans `day.free`, avec un événement dans le fil. Ne commence
 * ni ne termine aucune séance du programme : agenda, rotation, assiduité et progression ne bougent pas.
 * `{ clientId, date?, exerciseId?, name, sets: [{ reps?, kg?, sec?, m? }], by?, id? }` : nom de 1 à 60 caractères,
 * 1 à 10 séries, chaque série mesurée (reps 1–1000, sec 1–36000 ou m 1–100000 ; kg 0–500). Sinon : même monde.
 */
export const logFreeSet = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 7);
  if (!c || !date || typeof a.name !== "string") return w;
  const name = clean(a.name, 200);
  if (!name || name.length > 60) return w;
  const exId = a.exerciseId === undefined || a.exerciseId === null || a.exerciseId === "" ? null : a.exerciseId;
  if (exId !== null && (typeof exId !== "string" || !getExercise(exId))) return w;
  if (!Array.isArray(a.sets) || a.sets.length < 1 || a.sets.length > 10) return w;
  /** @type {{reps?:number, kg?:number, sec?:number, m?:number}[]} */
  const sets = [];
  for (const s of a.sets) { const f = freeSetFields(s); if (!f) return w; sets.push(f); }
  const id = newId(a.id, "libre", c.id, now, x => freeIdTaken(w, c.id, x));
  /** @type {any} */
  const entry = { id, at: stamp(c, date, now), name, sets, by: a.by === "coach" ? "coach" : "eleve" };
  if (exId) entry.exerciseId = exId;
  const n = setDay(w, c.id, date, d => ({ ...d, free: [.../** @type {any[]} */ (arr(/** @type {any} */ (d).free)), entry] }));
  const when = date === todayOf(c, now) ? "" : ` (${fmtDM(date)})`;
  const text = `Hors programme${when} : ${name}, ${sets.length} ${sets.length > 1 ? "séries" : "série"}.`;
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ref: { type: "serie", id, label: name } }, now);
});

/**
 * Retire une entrée hors programme (`{ clientId, date?, freeId }`) et son événement « Hors programme » du fil (avec les
 * réactions qui le visent). Rien à retirer : même monde.
 */
export const removeFreeSet = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 7);
  if (!c || !date || typeof a.freeId !== "string") return w;
  const n = setDay(w, c.id, date, d => {
    const list = arr(/** @type {any} */ (d).free);
    const next = list.filter(e => !e || e.id !== a.freeId);
    if (next.length === list.length) return d;
    const { free, ...rest } = /** @type {any} */ (d);
    return next.length ? { ...rest, free: next } : rest;
  });
  if (n === w) return w;
  const msgs = arr(n.messages);
  const gone = new Set(msgs.filter(m => m && m.clientId === c.id && m.from === "app" && m.kind === "evenement" && m.ref
    && m.ref.type === "serie" && m.ref.id === a.freeId).map(m => m.id));
  if (!gone.size) return n;
  return { ...n, messages: msgs.filter(m => !(m && (gone.has(m.id) || (m.kind === "reaction" && gone.has(/** @type {any} */ (m).replyTo))))) };
});

/* ================= Élève : corps, repas, habitudes, cycle ================= */

export const logWeight = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date);
  if (!c || !date || !inRange(a.kg, 25, 350)) return w;
  return setDay(w, c.id, date, d => ({ ...d, weight: { kg: snap(a.kg, 0.1), at: stamp(c, date, now) } }));
});

export const logMeal = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 7);
  if (!c || !date) return w;
  const text = cleanText(a.text, 1000);
  let label = clean(a.label, 160), kcal = a.kcal, protein = a.protein;
  if (kcal !== undefined && !inRange(kcal, 0, 10000)) return w;
  if (protein !== undefined && !inRange(protein, 0, 1000)) return w;
  if (kcal === undefined && text) {
    const p = parseMeal(text);
    if (p) { kcal = p.kcal; protein = p.protein; if (!label) label = p.label; }
  }
  if (!label) label = clean(text, 160);
  if (!label) return w;
  const meals = arr((daysOf(w, c.id)[date] || {}).meals);
  const id = newId(a.id, "meal", c.id, now, x => meals.some(m => m && m.id === x));
  /** @type {import("../lib/types.js").Meal} */
  const meal = { id, at: stamp(c, date, now), label, by: a.by === "ia" ? "ia" : "eleve" };
  if (isNum(kcal)) meal.kcal = Math.round(kcal);
  if (isNum(protein)) meal.protein = Math.round(protein);
  if (text && text !== label) meal.text = text;
  let n = setDay(w, c.id, date, d => ({ ...d, meals: [...arr(d.meals), meal] }));
  if ((c.level === "complet" || c.level === "expert") && date === todayOf(c, now) && isNum(meal.kcal)) {
    const nu = nutritionFor(c, daysOf(n, c.id), date, { program: programFor(n, c.id) });
    if (nu.meals >= 2 || nu.over > 0) n = dayRecalcDecision(n, c.id, date, nu, now);
  }
  return n;
});

export const removeMeal = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 7);
  if (!c || !date || typeof a.mealId !== "string") return w;
  return setDay(w, c.id, date, d => {
    const meals = arr(d.meals);
    const next = meals.filter(m => m && m.id !== a.mealId);
    return next.length === meals.length ? d : { ...d, meals: next };
  });
});

export const setHabit = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 7);
  const done = typeof a.done === "boolean" ? a.done : a.value;
  if (!c || !date || typeof a.habit !== "string" || !arr(c.habits).includes(a.habit) || typeof done !== "boolean") return w;
  return setDay(w, c.id, date, d => (d.habits && d.habits[a.habit] === done ? d : { ...d, habits: { ...(d.habits || {}), [a.habit]: done } }));
});

export const logCycle = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 40);
  if (!c || !date || !c.cycle || !c.cycle.enabled || !["aucun", "leger", "moyen", "abondant"].includes(a.flow)) return w;
  if (a.feel !== undefined && !intIn(a.feel, 1, 3)) return w;
  /** @type {NonNullable<Day["cycle"]>} */
  const cy = { flow: a.flow };
  if (a.feel !== undefined) cy.feel = a.feel;
  return setDay(w, c.id, date, d => ({ ...d, cycle: cy }));
});

export const setCycleSettings = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  const cur = c.cycle || { enabled: false, regular: true, share: /** @type {'rien'|'phase'} */ ("rien") };
  const next = { ...cur };
  if (a.enabled !== undefined) { if (typeof a.enabled !== "boolean") return w; next.enabled = a.enabled; }
  if (a.regular !== undefined) { if (typeof a.regular !== "boolean") return w; next.regular = a.regular; }
  if (a.share !== undefined) { if (a.share !== "rien" && a.share !== "phase") return w; next.share = a.share; }
  if (!next.enabled) next.share = "rien";
  return setClient(w, c.id, x => ({ ...x, cycle: next, consent: { ...x.consent, cycle: next.share, grantedAt: now } }));
});

/**
 * Efface toutes les saisies de cycle de l'élève (écran Cycle → « Désactiver le suivi → Tout effacer »). Le reste de
 * chaque journée est gardé ; une journée qui ne contenait que le cycle disparaît. Rien à effacer : même monde.
 */
export const clearCycleDays = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  const days = c && w.days ? w.days[c.id] : null;
  if (!c || !days || typeof days !== "object") return w;
  /** @type {Record<string, Day>} */
  const next = {};
  let changed = false;
  for (const [k, d] of Object.entries(days)) {
    if (d && typeof d === "object" && Object.prototype.hasOwnProperty.call(d, "cycle")) {
      const { cycle, ...rest } = d;
      changed = true;
      const empty = Object.keys(rest).every(f => f === "date" || (f === "sessions" && Array.isArray(rest.sessions) && !rest.sessions.length));
      if (!empty) next[k] = /** @type {Day} */ (rest);
    } else next[k] = d;
  }
  return changed ? { ...w, days: { ...w.days, [c.id]: next } } : w;
});

/* ================= Fil ================= */

/** @param {any} ref */
function cleanRef(ref) {
  if (ref === undefined || ref === null) return undefined;
  if (typeof ref !== "object" || !["seance", "serie", "bilan", "alerte"].includes(ref.type) || !cleanId(ref.id)) return null;
  return { type: ref.type, id: ref.id, label: clean(ref.label, 80) };
}

export const sendMessage = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || (a.from !== "coach" && a.from !== "eleve") || !["texte", "vocal", "photo"].includes(a.kind)) return w;
  const text = cleanText(a.text, 4000);
  const ref = cleanRef(a.ref);
  if (ref === null) return w;
  /** @type {any} */
  const m = { id: a.id, clientId: c.id, from: a.from, at: now, kind: a.kind };
  if (a.kind === "texte") { if (!text) return w; m.text = text; }
  else {
    if (typeof a.blobId !== "string" || !a.blobId || a.blobId.length > 120) return w;
    m.blobId = a.blobId;
    if (a.kind === "vocal") { if (!inRange(a.sec, 1, 120)) return w; m.sec = Math.round(a.sec); }
    if (text) m.text = text;
  }
  if (ref) m.ref = ref;
  if (a.ai === true && a.from === "coach") m.ai = true;
  if (a.toCoach === true && a.from === "eleve") m.toCoach = true;
  return addMessage(w, m, now);
});

export const react = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || (a.from !== "coach" && a.from !== "eleve") || typeof a.emoji !== "string" || !a.emoji.trim() || a.emoji.length > 16) return w;
  const ref = cleanRef(a.ref);
  if (ref === null) return w;
  if (a.messageId !== undefined && !arr(w.messages).some(m => m && m.id === a.messageId && m.clientId === c.id)) return w;
  /** @type {any} */
  const m = { id: a.id, clientId: c.id, from: a.from, at: now, kind: "reaction", text: a.emoji.trim() };
  if (ref) m.ref = ref;
  if (a.messageId) m.replyTo = a.messageId;
  return addMessage(w, m, now);
});

/**
 * Retire la réaction `emoji` de `from` sur le message `messageId` (toutes ses copies). Aucune : même monde.
 * `{ clientId, messageId, emoji, from: 'coach'|'eleve' }`.
 */
export const unreact = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  if (!c || (a.from !== "coach" && a.from !== "eleve") || typeof a.messageId !== "string" || !a.messageId) return w;
  if (typeof a.emoji !== "string" || !a.emoji.trim() || a.emoji.length > 16) return w;
  const emoji = a.emoji.trim();
  const msgs = arr(w.messages);
  const next = msgs.filter(m => !(m && m.kind === "reaction" && m.clientId === c.id && m.from === a.from
    && /** @type {any} */ (m).replyTo === a.messageId && m.text === emoji));
  return next.length === msgs.length ? w : { ...w, messages: next };
});

export const markSeen = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || (a.by !== "coach" && a.by !== "eleve")) return w;
  const other = a.by === "coach" ? "eleve" : "coach";
  let hit = false;
  const messages = arr(w.messages).map(m => {
    if (!m || m.clientId !== c.id || m.from !== other || m.seenAt || m.at > now) return m;
    hit = true;
    return { ...m, seenAt: now };
  });
  return hit ? { ...w, messages } : w;
});

/* ================= Bilans ================= */

/**
 * Prépare le bilan de la semaine d'un élève s'il est dû (idempotent) avec ses propositions de stratégie.
 * @param {World} w @param {string} clientId @param {number} now @param {string} [weekArg]
 */
export function prepareCheckin(w, clientId, now, weekArg) {
  const c = clientOf(w, clientId);
  if (!c || (c.status && c.status !== "actif")) return w;
  const program = programFor(w, clientId);
  if (!program) return w;
  const today = todayOf(c, now);
  const cur = currentCheckin(c, today);
  const week = weekArg || cur.week;
  if (gap(week, today) < 0 || gap(week, today) > 20) return w;
  if (c.since && gap(week, c.since) > 6) return w;
  if (c.since && gap(c.since, dueOf(c, week)) < 6) return w; // premier bilan après au moins 6 jours de suivi
  const id = checkinId(c.id, week);
  if (arr(w.checkins).some(x => x && x.id === id)) return w;
  if (!weekArg && gap(cur.due, today) > 6) return w;
  const wc = weeklyCheckin(c, program, daysOf(w, c.id), week, rulesOf(w), now, { decisions: w.decisions });
  let n = w;
  const ids = [];
  for (const p of wc.proposals) {
    n = proposalDecision(n, c.id, p, week, now);
    ids.push(`dec_${c.id}_${p.kind}_${week}`);
  }
  /** @type {Checkin} */
  const chk = { id, clientId: c.id, week, metrics: wc.metrics, summary: wc.summary, proposals: ids, status: "a_valider" };
  return upsertCheckin({ ...n, checkins: arr(n.checkins) }, chk);
}

export const submitCheckin = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !a.answers || typeof a.answers !== "object") return w;
  const an = a.answers;
  for (const k of ["energy", "hunger", "stress", "sleep"]) if (!intIn(an[k], 1, 5)) return w;
  const answers = { energy: an.energy, hunger: an.hunger, stress: an.stress, sleep: an.sleep };
  const win = cleanText(an.win, 300), hard = cleanText(an.hard, 300);
  if (win) answers.win = win;
  if (hard) answers.hard = hard;
  const today = todayOf(c, now);
  const week = a.week !== undefined ? (isKey(a.week) && wdn(dn(a.week)) === 1 ? a.week : null) : currentCheckin(c, today).week;
  if (!week) return w;
  const id = checkinId(c.id, week);
  const existed = arr(w.checkins).some(x => x && x.id === id);
  let n = prepareCheckin(w, c.id, now, week);
  const chk = arr(n.checkins).find(x => x && x.id === id);
  if (!chk || chk.status === "valide") return w;
  if (!existed) return upsertCheckin(n, /** @type {Checkin} */ ({ ...chk, answers, submittedAt: now })); // chiffres de l'instant
  const program = programFor(n, c.id);
  const wc = weeklyCheckin(c, program, daysOf(n, c.id), week, rulesOf(n), now, { decisions: n.decisions });
  return upsertCheckin(n, /** @type {Checkin} */ ({ ...chk, answers, metrics: wc.metrics, summary: wc.summary, submittedAt: now }));
});

export const validateCheckin = cmd((w, a, now) => {
  const chk = arr(w.checkins).find(x => x && x.id === a.checkinId);
  if (!chk || chk.status !== "a_valider") return w;
  /** @type {Checkin["reply"]|undefined} */
  let reply;
  if (a.reply !== undefined && a.reply !== null) {
    const r = a.reply;
    if (r.kind === "texte") { const t = cleanText(r.text, 4000); if (!t) return w; reply = { kind: "texte", text: t }; }
    else if (r.kind === "vocal") { if (typeof r.blobId !== "string" || !inRange(r.sec, 1, 120)) return w; reply = { kind: "vocal", blobId: r.blobId, sec: Math.round(r.sec) }; }
    else return w;
  }
  /** @type {Checkin} */
  const next = { ...chk, status: "valide", validatedAt: now };
  if (reply) next.reply = reply;
  let n = upsertCheckin(w, next);
  if (reply) {
    /** @type {any} */
    const m = { clientId: chk.clientId, from: "coach", at: now, kind: reply.kind, ref: { type: "bilan", id: chk.id, label: `Bilan du ${fmtDM(chk.week)}` } };
    if (reply.text) m.text = reply.text;
    if (reply.blobId) { m.blobId = reply.blobId; m.sec = reply.sec; }
    if (a.ai === true) m.ai = true;
    n = addMessage(n, m, now);
  }
  return n;
});

/* ================= Consentement, santé ================= */

export const setConsent = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  if (a.scope === "cycle") {
    if (a.value !== "rien" && a.value !== "phase") return w;
    return setClient(w, c.id, x => ({ ...x, consent: { ...x.consent, cycle: a.value, grantedAt: now }, cycle: x.cycle ? { ...x.cycle, share: a.value } : x.cycle }));
  }
  if (!["forme", "corps", "nutrition", "photos"].includes(a.scope) || typeof a.value !== "boolean") return w;
  if (c.consent && c.consent[a.scope] === a.value) return w;
  return setClient(w, c.id, x => ({ ...x, consent: { ...x.consent, [a.scope]: a.value, grantedAt: now } }));
});

export const coachViewed = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  const all = ["seances", "forme", "corps", "nutrition", "photos", "cycle"];
  const scopes = Array.isArray(a.scopes) ? a.scopes.filter((/** @type {string} */ s) => all.includes(s)) : all;
  if (!scopes.length) return w;
  const view = { ...((c.consent && c.consent.lastCoachView) || {}) };
  for (const s of scopes) view[s] = now;
  return setClient(w, c.id, x => ({ ...x, consent: { ...x.consent, lastCoachView: view } }));
});

export const answerHealth = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !a.answers || typeof a.answers !== "object") return w;
  /** @type {Record<string, boolean>} */
  const answers = {};
  for (const id of HEALTH_IDS) { if (typeof a.answers[id] !== "boolean") return w; answers[id] = a.answers[id]; }
  const flagged = isFlagged(answers);
  return setClient(w, c.id, x => {
    const zones = x.health && Array.isArray(x.health.zones) ? x.health.zones : [];
    /** @type {import("../lib/types.js").Health} */
    const h = { answers, date: todayOf(x, now), flagged, zones };
    if (!flagged && x.health && x.health.coachAck) h.coachAck = x.health.coachAck;
    return { ...x, health: h };
  });
});

export const ackHealth = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !c.health || !c.health.flagged || c.health.coachAck) return w;
  return setClient(w, c.id, x => ({ ...x, health: { ...x.health, coachAck: now } }));
});

export const addZone = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !isZone(a.zone)) return w;
  const zones = (c.health && Array.isArray(c.health.zones)) ? c.health.zones : [];
  if (zones.some(z => z && z.zone === a.zone)) return w;
  const z = { zone: a.zone, since: todayOf(c, now) };
  const note = clean(a.note, 200);
  if (note) z.note = note;
  return setClient(w, c.id, x => ({ ...x, health: { ...(x.health || { answers: {}, date: "", flagged: false }), zones: [...zones, z] } }));
});

export const removeZone = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  if (!c || !c.health || !Array.isArray(c.health.zones) || !c.health.zones.some(z => z && z.zone === a.zone)) return w;
  return setClient(w, c.id, x => ({ ...x, health: { ...x.health, zones: x.health.zones.filter(z => z && z.zone !== a.zone) } }));
});

export const acceptInvite = cmd((w, a, now) => {
  const code = clean(a.code, 12).toUpperCase().replace(/\s/g, "");
  if (code.length !== 6) return w;
  const c = arr(w.clients).find(x => x && x.invite && x.invite.code === code);
  if (!c || !c.invite) return w;
  const joined = c.invite.joinedAt ? w : setClient(w, c.id, x => ({ ...x, invite: { ...x.invite, joinedAt: now } }));
  return joined.me && joined.me.clientId === c.id ? joined : { ...joined, me: { clientId: c.id } };
});

/* ================= Décisions ================= */

export const approveDecision = cmd((w, a, now) => {
  const d = decisionOf(w, a.decisionId);
  if (!d || d.status !== "proposee") return w;
  const n = patchDecision(w, d.id, { status: "approuvee" });
  return applyEffects(n, /** @type {Decision} */ (decisionOf(n, d.id)), now);
});

export const refuseDecision = cmd((w, a) => {
  const d = decisionOf(w, a.decisionId);
  if (!d || d.status !== "proposee") return w;
  return patchDecision(w, d.id, { status: "refusee" });
});

export const undoDecision = cmd((w, a) => {
  const d = decisionOf(w, a.decisionId);
  if (!d || (d.status !== "appliquee" && d.status !== "approuvee")) return w;
  if (a.by === "eleve" && d.family !== "logistique") return w;
  const n = patchDecision(w, d.id, { status: "annulee" });
  return revertEffects(n, d);
});

/* ================= Cartes ================= */

export const cardDone = cmd((w, a, now) => {
  if (typeof a.cardId !== "string" || !a.cardId || a.cardId.length > 200) return w;
  return setCardState({ ...w, cards: w.cards || {} }, a.cardId, { done: now });
});

/** Demain 4 h, fuseau du coach. @param {World} w @param {number} now */
export const tomorrow4h = (w, now) => { const tz = coachTzOf(w); return at(shift(dayKeyOf(now, tz), 1), 4, 0, tz); };

export const cardLater = cmd((w, a, now) => {
  if (typeof a.cardId !== "string" || !a.cardId || a.cardId.length > 200) return w;
  const until = isNum(a.until) && a.until > now ? a.until : tomorrow4h(w, now);
  return setCardState({ ...w, cards: w.cards || {} }, a.cardId, { snoozedUntil: until });
});

/* ================= Programmes ================= */

/** Modèle par id : bibliothèque intégrée, sinon modèle du coach (programme sans élève). @param {World} w @param {string} id */
export function templateOf(w, id) {
  const own = arr(w.programs).find(p => p && p.id === id && !p.clientId);
  return own || getTemplate(id) || null;
}

/** Texte du rythme d'un programme. @param {Program} p */
function rythme(p) {
  const sc = p.schedule;
  if (sc && sc.mode === "fixe") return `${sc.days.length} séances par semaine`;
  if (sc && sc.mode === "souple") return `${sc.perWeek} séances par semaine, quand tu veux`;
  return "à ton rythme";
}

export const assignProgram = cmd((w, a, now) => {
  const t = typeof a.templateId === "string" ? templateOf(w, a.templateId) : null;
  if (!t || !Array.isArray(a.clientIds) || !a.clientIds.length) return w;
  let n = w;
  const coach = coachName(w);
  for (const cid of a.clientIds) {
    const c = clientOf(n, cid);
    if (!c) continue;
    const exists = (/** @type {string} */ x) => arr(n.programs).some(p => p && p.id === x);
    const wanted = cleanId(a.id) ? (a.clientIds.length > 1 ? `${a.id}_${cid}` : a.id) : null;
    const id = newId(wanted, "prg", cid, now, exists);
    // Copie datée : son planning commence à l'assignation (les jours d'avant ne sont jamais « manqués » pour elle).
    /** @type {Program} */
    const copy = /** @type {any} */ ({ ...cloneForClient(t, { clientId: cid, id, now }), assignedAt: now });
    n = upsertProgram({ ...n, programs: arr(n.programs) }, copy);
    n = setClient(n, cid, { programId: id });
    const text = coach ? `Nouveau programme de ${coach} : ${copy.name} (${rythme(copy)}). Il commence à ta prochaine séance.` : `Ton programme : ${copy.name} (${rythme(copy)}). Il commence à ta prochaine séance.`;
    n = addMessage(n, { clientId: cid, from: "app", at: now, kind: "evenement", text }, now);
  }
  return n;
});

/** Aperçu de l'application d'un modèle à ses copies : changements par élève. @param {World} w @param {string} templateId */
export function propagationPreview(w, templateId) {
  const t = templateOf(w, templateId);
  if (!t) return [];
  const out = [];
  for (const c of arr(w.clients)) {
    const p = programFor(w, c.id);
    if (!p || p.templateId !== templateId) continue;
    const next = mergeTemplate(t, p, 0);
    const changes = diffPrograms(p, next);
    if (changes.length) out.push({ clientId: c.id, firstName: c.firstName, changes });
  }
  return out;
}

/**
 * Nouvelle version d'une copie élève à partir du modèle, en gardant ses réglages propres (jours, charges, alternatives).
 * @param {Program} t @param {Program} old @param {number} now @returns {Program}
 */
function mergeTemplate(t, old, now) {
  const fresh = cloneForClient(t, { clientId: old.clientId || "", id: old.id, now: now || old.updatedAt });
  const sessions = fresh.sessions.map(s => ({
    ...s,
    blocks: s.blocks.map(b => ({
      ...b,
      items: b.items.map(it => {
        const f = findItem(old, it.id);
        if (!f) return it;
        const x = { ...it };
        if (isNum(f.item.kg)) x.kg = f.item.kg;
        if (Array.isArray(f.item.alternatives) && f.item.alternatives.length) x.alternatives = f.item.alternatives;
        return x;
      }),
    })),
  }));
  return keepAssigned(old, { ...fresh, sessions, schedule: old.schedule || fresh.schedule, version: old.version || 1, templateVersion: t.version });
}
/**
 * Garde la date d'assignation d'une copie quand elle est réécrite (modifiée ou mise à jour depuis son modèle).
 * @param {Program|null|undefined} old @param {Program} next @returns {Program}
 */
function keepAssigned(old, next) {
  const at = old ? /** @type {any} */ (old).assignedAt : undefined;
  return isNum(at) && !isNum(/** @type {any} */ (next).assignedAt) ? /** @type {any} */ ({ ...next, assignedAt: at }) : next;
}

export const propagateTemplate = cmd((w, a, now) => {
  const t = typeof a.templateId === "string" ? templateOf(w, a.templateId) : null;
  if (!t) return w;
  const only = Array.isArray(a.clientIds) ? new Set(a.clientIds) : null;
  let n = w;
  const coach = coachName(w);
  for (const c of arr(w.clients)) {
    if (only && !only.has(c.id)) continue;
    const p = programFor(n, c.id);
    if (!p || p.templateId !== t.id) continue;
    const next = mergeTemplate(t, p, now);
    const changes = diffPrograms(p, next);
    if (!changes.length) continue;
    n = upsertProgram(n, { ...next, version: (p.version || 1) + 1, updatedAt: now });
    const what = `${changes.length > 1 ? `${changes.length} changements` : "1 changement"} (${changes[0].label}). Effet à ta prochaine séance.`;
    n = addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: coach ? `Programme mis à jour par ${coach} : ${what}` : `Ton programme a été mis à jour : ${what}` }, now);
  }
  return n;
});

export const updateProgram = cmd((w, a, now) => {
  if (!a.program || typeof a.program !== "object") return w;
  const p = repairProgram(a.program);
  const old = arr(w.programs).find(x => x && x.id === p.id);
  if (old && old.clientId && p.clientId && old.clientId !== p.clientId) return w;
  /** @type {Program} */
  const next = keepAssigned(old, { ...p, version: old ? (old.version || 1) + 1 : Math.max(1, p.version || 1), updatedAt: now });
  if (old && old.clientId && !next.clientId) next.clientId = old.clientId;
  let n = upsertProgram({ ...w, programs: arr(w.programs) }, next);
  if (old && next.clientId && clientOf(n, next.clientId)) {
    const ch = diffPrograms(old, next);
    const coach = coachName(w);
    const text = coach ? `Ton programme a été modifié par ${coach} : ${ch.length > 1 ? `${ch.length} changements` : ch[0].label}. Effet à ta prochaine séance.` : "Ton programme a été mis à jour.";
    if (ch.length) n = addMessage(n, { clientId: next.clientId, from: "app", at: now, kind: "evenement", text }, now);
  }
  return n;
});

/* ================= Activité ================= */

export const markPaid = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  const pays = c && c.billing ? arr(c.billing.payments) : [];
  if (!c || !pays.some(p => p && p.id === a.paymentId && p.status !== "paye")) return w;
  return setClient(w, c.id, x => ({ ...x, billing: { ...x.billing, payments: pays.map(p => (p.id === a.paymentId ? { ...p, status: /** @type {const} */ ("paye") } : p)) } }));
});

export const addPayment = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && (a.date === undefined ? todayOf(c, now) : isKey(a.date) ? a.date : null);
  if (!c || !date || !inRange(a.amount, 0, 100000)) return w;
  if (a.status !== undefined && !["paye", "en_attente", "en_retard"].includes(a.status)) return w;
  const pays = c.billing ? arr(c.billing.payments) : [];
  const id = newId(a.id, "pay", c.id, now, x => pays.some(p => p && p.id === x));
  /** @type {Payment} */
  const p = { id, date, amount: Math.round(a.amount * 100) / 100, status: a.status || "en_attente", label: clean(a.label, 80) || `Paiement du ${fmtDM(date)}` };
  return setClient(w, c.id, x => ({ ...x, billing: { ...(x.billing || { formula: "mensuel", price: 0, start: date, payments: [] }), payments: [...pays, p] } }));
});

export const setBilling = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  const b = { ...(c.billing || { formula: "mensuel", price: 0, start: todayOf(c, now), payments: [] }) };
  if (a.formula !== undefined) { if (!["mensuel", "forfait", "seance"].includes(a.formula)) return w; b.formula = a.formula; }
  if (a.price !== undefined) { if (!inRange(a.price, 0, 100000)) return w; b.price = a.price; }
  if (a.sessionsTotal !== undefined) { if (!intIn(a.sessionsTotal, 1, 500)) return w; b.sessionsTotal = a.sessionsTotal; }
  if (a.sessionsUsed !== undefined) { if (!intIn(a.sessionsUsed, 0, 500)) return w; b.sessionsUsed = a.sessionsUsed; }
  if (a.start !== undefined) { if (!isKey(a.start)) return w; b.start = a.start; }
  if (a.nextDue !== undefined) { if (a.nextDue !== null && !isKey(a.nextDue)) return w; if (a.nextDue) b.nextDue = a.nextDue; else delete b.nextDue; }
  if (b.formula === "forfait" && !isNum(b.sessionsTotal)) b.sessionsTotal = 10;
  if (b.formula === "forfait" && !isNum(b.sessionsUsed)) b.sessionsUsed = 0;
  return setClient(w, c.id, { billing: b });
});

/* ================= Élèves, notes, coach ================= */

export const addNote = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const text = cleanText(a.text, 4000);
  if (!c || !text) return w;
  const notes = arr(c.notes);
  const id = newId(a.id, "note", c.id, now, x => notes.some(n => n && n.id === x));
  return setClient(w, c.id, { notes: [...notes, { id, at: now, text }] });
});

export const removeNote = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  if (!c || !arr(c.notes).some(n => n && n.id === a.noteId)) return w;
  return setClient(w, c.id, { notes: arr(c.notes).filter(n => n && n.id !== a.noteId) });
});

export const setClientStatus = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  if (!c || !["actif", "en_pause", "termine"].includes(a.status) || c.status === a.status) return w;
  return setClient(w, c.id, { status: a.status });
});

const GOALS = ["remise_en_forme", "perte_de_poids", "prise_de_muscle", "force", "course", "sante_bien_etre", "performance"];

export const updateClient = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  const p = a.patch;
  if (!c || !p || typeof p !== "object") return w;
  /** @type {any} */
  const o = {};
  if (p.firstName !== undefined) { const v = clean(p.firstName, 40); if (!v) return w; o.firstName = v; }
  if (p.lastName !== undefined) o.lastName = clean(p.lastName, 60);
  if (p.level !== undefined) { if (!["essentiel", "complet", "expert"].includes(p.level)) return w; o.level = p.level; }
  if (p.goal !== undefined) {
    if (!p.goal || !GOALS.includes(p.goal.type)) return w;
    o.goal = { type: p.goal.type, label: clean(p.goal.label, 120) || c.goal.label };
    if (p.goal.targetKg !== undefined && inRange(p.goal.targetKg, 30, 300)) o.goal.targetKg = p.goal.targetKg;
  }
  if (p.weekly !== undefined) { if (!p.weekly || !intIn(p.weekly.day, 1, 7)) return w; o.weekly = { day: p.weekly.day }; }
  if (p.habits !== undefined) { if (!Array.isArray(p.habits)) return w; o.habits = p.habits.map((/** @type {unknown} */ h) => clean(h, 60)).filter(Boolean).slice(0, 8); }
  if (p.nutrition !== undefined) {
    if (p.nutrition === null) o.nutrition = undefined;
    else { if (!inRange(p.nutrition.kcal, 800, 8000) || !inRange(p.nutrition.protein, 0, 500)) return w; o.nutrition = { kcal: Math.round(p.nutrition.kcal), protein: Math.round(p.nutrition.protein) }; }
  }
  if (p.tags !== undefined) { if (!Array.isArray(p.tags)) return w; o.tags = p.tags.map((/** @type {unknown} */ t) => clean(t, 30)).filter(Boolean).slice(0, 12); }
  if (p.timezone !== undefined) { if (!validTz(p.timezone)) return w; o.timezone = p.timezone; }
  if (p.heightCm !== undefined) { if (!inRange(p.heightCm, 100, 250)) return w; o.heightCm = Math.round(p.heightCm); }
  if (p.format !== undefined) { if (!["distance", "presentiel", "hybride"].includes(p.format)) return w; o.format = p.format; }
  if (p.birthYear !== undefined) { if (!intIn(p.birthYear, 1920, 2015)) return w; o.birthYear = p.birthYear; }
  if (p.sex !== undefined) { if (!["F", "M", "X"].includes(p.sex)) return w; o.sex = p.sex; }
  if (!Object.keys(o).length) return w;
  return setClient(w, c.id, x => { const n = { ...x, ...o }; if ("nutrition" in o && o.nutrition === undefined) delete n.nutrition; return n; });
});

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Code d'invitation (6 caractères, sans caractères ambigus), déterministe. @param {string} seed */
export function inviteCode(seed) {
  const s = String(seed);
  // `^` rend un entier signé 32 bits : `>>> 0` le ramène dans [0, 2^32[ (sinon index négatif → « undefined »).
  let h = hash(s) >>> 0, out = "";
  for (let i = 0; i < 6; i++) {
    out += CODE_CHARS[h % CODE_CHARS.length];
    h = (Math.floor(h / CODE_CHARS.length) ^ hash(`${s}:${i}`)) >>> 0;
  }
  return out;
}

export const addClient = cmd((w, a, now) => {
  const first = clean(a.firstName, 40);
  if (!first) return w;
  const tz = validTz(a.timezone) ? a.timezone : coachTzOf(w);
  const slug = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "eleve";
  const id = newId(a.id, "cli", slug, now, x => arr(w.clients).some(c => c && c.id === x));
  const today = dayKeyOf(now, tz);
  const level = ["essentiel", "complet", "expert"].includes(a.level) ? a.level : "essentiel";
  const goalType = a.goal && GOALS.includes(a.goal.type) ? a.goal.type : "remise_en_forme";
  let code = inviteCode(`${id}:${now}`);
  for (let i = 1; arr(w.clients).some(c => c && c.invite && c.invite.code === code); i++) code = inviteCode(`${id}:${now}:${i}`);
  /** @type {Client} */
  const c = {
    id, firstName: first, lastName: clean(a.lastName, 60), hue: hash(id) % 360,
    birthYear: intIn(a.birthYear, 1920, 2015) ? a.birthYear : 1990, sex: ["F", "M", "X"].includes(a.sex) ? a.sex : "X",
    format: ["distance", "presentiel", "hybride"].includes(a.format) ? a.format : "distance",
    invite: { code, sentAt: now }, level, goal: { type: goalType, label: clean(a.goal && a.goal.label, 120) || "Reprendre en douceur" },
    since: today, timezone: tz, status: "actif", programId: "",
    consent: { seances: true, forme: true, corps: true, nutrition: level !== "essentiel", photos: false, cycle: "rien", grantedAt: now },
    health: { answers: {}, date: "", flagged: false, zones: [] },
    billing: { formula: "mensuel", price: 0, start: today, payments: [] }, notes: [], tags: [], weekly: { day: 1 },
  };
  if (inRange(a.heightCm, 100, 250)) c.heightCm = Math.round(a.heightCm);
  let n = { ...w, clients: [...arr(w.clients), c] };
  if (typeof a.templateId === "string" && templateOf(n, a.templateId)) n = assignProgram(n, { templateId: a.templateId, clientIds: [id] }, now);
  return n;
});

export const logSessionForClient = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 30);
  const program = c && programFor(w, c.id);
  if (!c || !date || !program || !arr(program.sessions).length) return w;
  const days = daysOf(w, c.id);
  if (logsOf(days[date]).some(l => countsForAgenda(l) || l.status === "en_cours")) return w;
  let sid = a.sessionId;
  if (sid !== undefined && !program.sessions.some(s => s.id === sid)) return w;
  if (!sid) {
    const plan = sharedPlan(c, program, days, rulesOf(w), date === todayOf(c, now) ? now : at(date, 12, 0, tzOf(c)), { decisions: w.decisions, coachName: w.coach ? w.coach.firstName : undefined, solo: !w.coach });
    sid = plan.sessionId || (plan.agenda.next && plan.agenda.next.sessionId) || program.sessions[0].id;
  }
  const session = program.sessions.find(s => s.id === sid);
  if (!session) return w;
  if (a.rpe !== undefined && !inRange(a.rpe, 1, 10)) return w;
  const minutes = inRange(a.minutes, 5, 240) ? Math.round(a.minutes) : 60;
  const start = isNum(a.startedAt) && a.startedAt <= now ? a.startedAt : Math.min(now - minutes * 60000, at(date, 18, 0, tzOf(c)));
  const id = newId(a.id, "log", c.id, now, x => logIdTaken(w, c.id, x));
  /** @type {SessionLog} */
  const log = { id, sessionId: session.id, name: session.name, mode: "normale", status: "en_cours", startedAt: start, sets: [], by: "coach", subs: [] };
  if (isNum(a.rpe)) log.rpe = Math.round(a.rpe);
  const note = cleanText(a.note, 1000);
  if (note) log.note = note;
  let n = setDay(w, c.id, date, d => ({ ...d, sessions: [...logsOf(d), log] }));
  if (Array.isArray(a.sets) && a.sets.length) {
    const step = Math.max(1, Math.floor((minutes * 60000) / (a.sets.length + 1)));
    const list = a.sets.map((/** @type {any} */ s, /** @type {number} */ i) => ({ ...s, at: isNum(s.at) ? s.at : start + step * (i + 1) }));
    const m = appendSets(n, c, { date, log }, list, Math.max(now, start + minutes * 60000));
    if (m === n) return w;
    n = m;
  }
  n = setLog(n, c.id, date, id, l => ({ ...l, status: "faite", endedAt: Math.min(now, start + minutes * 60000) }));
  const b = c.billing;
  if (b && b.formula === "forfait") n = setClient(n, c.id, x => ({ ...x, billing: { ...x.billing, sessionsUsed: (x.billing.sessionsUsed || 0) + 1 } }));
  if (b && b.formula === "seance" && b.price > 0) n = addPayment(n, { clientId: c.id, amount: b.price, date, label: `Séance du ${fmtDM(date)}`, id: `pay_${id}` }, now);
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: w.coach ? `Séance en présentiel notée par ${coachName(w)} : ${session.name}.` : `Séance notée : ${session.name}.`, ref: { type: "seance", id, label: session.name } }, now);
});

export const setCoachRules = cmd((w, a) => {
  if (!w.coach || !a.rules || typeof a.rules !== "object") return w;
  const cur = normRules(w.coach.rules);
  const r = { ...cur, ...a.rules, deload: { ...cur.deload, ...(a.rules.deload || {}) } };
  const next = normRules(r);
  if (JSON.stringify(next) === JSON.stringify(w.coach.rules)) return w;
  return storeSetCoach(w, { rules: next });
});

export const setCoach = cmd((w, a) => {
  if (!w.coach) return w;
  /** @type {any} */
  const o = {};
  if (a.firstName !== undefined) { const v = clean(a.firstName, 40); if (!v) return w; o.firstName = v; }
  if (a.lastName !== undefined) o.lastName = clean(a.lastName, 60);
  if (a.color !== undefined) { if (typeof a.color !== "string" || !/^#[0-9a-f]{6}$/i.test(a.color)) return w; o.brand = { ...(w.coach.brand || {}), color: a.color }; }
  if (a.word !== undefined) { if (!["élève", "client", "athlète"].includes(a.word)) return w; o.word = a.word; }
  if (a.proCard !== undefined) o.proCard = clean(a.proCard, 40);
  return Object.keys(o).length ? storeSetCoach(w, o) : w;
});

/* ================= Synchronisation ================= */

/**
 * Met le monde à jour pour `now` : décisions logistiques de l'agenda, bilans hebdomadaires dus (et leurs propositions).
 * Idempotent : renvoie le même monde s'il n'y a rien à faire.
 * @param {World} world @param {number} now @returns {World}
 */
export function syncWorld(world, now) {
  if (!world || typeof world !== "object" || !isNum(now)) return world;
  try {
    let w = world;
    for (const c of arr(world.clients)) {
      if (!c || (c.status && c.status !== "actif")) continue;
      w = syncAgendaDecisions(w, c.id, now);
      w = prepareCheckin(w, c.id, now);
    }
    return w;
  } catch {
    return world;
  }
}
export const tick = syncWorld;

/* ================= Cartes : traiter une action ================= */

/**
 * Traite l'action d'une carte de la file. Monde inchangé si la carte n'est pas dans la file ou si l'action ne s'applique pas.
 * @param {World} world @param {string} cardId @param {string} actionId @param {number} now @param {any} [payload]
 * @returns {World}
 */
export function resolveCard(world, cardId, actionId, now, payload) {
  if (!world || !isNum(now)) return world;
  try {
    const card = queue(world, now, { all: true }).find(c => c.id === cardId);
    if (!card) return world;
    const p = payload && typeof payload === "object" ? payload : {};
    const done = (/** @type {World} */ w) => setCardState({ ...w, cards: w.cards || {} }, card.id, { done: now });
    const ref = card.ref || {};
    /** Message du coach (texte ou vocal) ; brouillon si demandé. @param {boolean} useDraft */
    const say = (w, useDraft) => {
      const text = typeof p.text === "string" && p.text.trim() ? p.text : useDraft ? draftFor(world, card, now) : "";
      /** @type {any} */
      const args = { clientId: card.clientId, from: "coach", ai: p.ai === true };
      if (typeof p.blobId === "string" && p.blobId) Object.assign(args, { kind: "vocal", blobId: p.blobId, sec: p.sec, text: p.text });
      else Object.assign(args, { kind: "texte", text });
      if (card.type === "securite") args.ref = { type: "alerte", id: ref.alertId || card.id.slice(0, 80), label: card.title.slice(0, 80) };
      if (card.type === "bilan" && ref.checkinId) args.ref = { type: "bilan", id: ref.checkinId, label: "Bilan" };
      return sendMessage(w, args, now);
    };
    switch (actionId) {
      case "ouvrir":
        return world;
      case "plus_tard":
        return cardLater(world, { cardId: card.id, until: p.until }, now);
      case "repondre": {
        const w = say(world, false);
        if (w === world) return world;
        return done(card.type === "question" ? markSeen(w, { clientId: card.clientId, by: "coach" }, now) : w);
      }
      case "relancer":
      case "feliciter": {
        const w = say(world, true);
        return w === world ? world : done(w);
      }
      case "vu": {
        let w = world;
        if (card.type === "securite" && ref.kind === "sante") w = ackHealth(w, { clientId: card.clientId }, now);
        if (card.type === "question") w = markSeen(w, { clientId: card.clientId, by: "coach" }, now);
        return done(w);
      }
      case "approuver":
      case "refuser": {
        const ids = ref.decisionIds || (ref.decisionId ? [ref.decisionId] : []);
        let w = world;
        for (const id of ids) w = (actionId === "approuver" ? approveDecision : refuseDecision)(w, { decisionId: id }, now);
        return w === world ? world : done(w);
      }
      case "paye": {
        if (!ref.paymentId) return world;
        const w = markPaid(world, { clientId: card.clientId, paymentId: ref.paymentId }, now);
        return w === world ? world : done(w);
      }
      case "remplacer": {
        if (typeof p.itemId !== "string" || !getExercise(p.toExerciseId)) return world;
        const c = clientOf(world, card.clientId);
        if (!c) return world;
        let w = substituteItem(world, { clientId: c.id, itemId: p.itemId, toExerciseId: p.toExerciseId, why: world.coach ? `Alternative choisie par ${coachName(world)}.` : "Alternative choisie." }, now);
        if (w === world) {
          const prog = programFor(world, c.id);
          const f = prog && findItem(prog, p.itemId);
          if (!prog || !f || f.item.exerciseId === p.toExerciseId) return world;
          const alts = [p.toExerciseId, ...arr(f.item.alternatives).filter(x => x !== p.toExerciseId)];
          w = upsertProgram(world, {
            ...prog, version: (prog.version || 1) + 1, updatedAt: now,
            sessions: prog.sessions.map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...b, items: b.items.map(it => (it.id === p.itemId ? { ...it, alternatives: alts } : it)) })) })),
          });
        }
        return done(w);
      }
      default:
        return world;
    }
  } catch {
    return world;
  }
}

/* ================= Dispatcher (actions de l'IA) ================= */

/** Toutes les commandes `(world, args, now) → World`, par nom. */
export const COMMANDS = Object.freeze({
  saveReadiness, setSick, startSession, logSet, logSets, updateSet, removeSet, substituteItem, reportPain, finishSession,
  abandonSession, logWeight, logMeal, removeMeal, setHabit, logCycle, setCycleSettings, sendMessage, react, unreact, markSeen,
  submitCheckin, validateCheckin, setConsent, coachViewed, answerHealth, ackHealth, addZone, removeZone, acceptInvite, clearCycleDays,
  logFreeSet, removeFreeSet,
  approveDecision, refuseDecision, undoDecision, cardDone, cardLater, assignProgram, propagateTemplate, updateProgram,
  markPaid, addPayment, setBilling, addNote, removeNote, setClientStatus, updateClient, addClient, logSessionForClient,
  setCoachRules, setCoach,
});

/**
 * Exécute une commande par son nom (inconnue → monde inchangé).
 * @param {World} world @param {string} name @param {any} args @param {number} now
 */
export function run(world, name, args, now) {
  const f = Object.prototype.hasOwnProperty.call(COMMANDS, name) ? /** @type {any} */ (COMMANDS)[name] : null;
  return f ? f(world, args, now) : world;
}

