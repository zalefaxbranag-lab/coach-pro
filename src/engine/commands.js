// @ts-check
/**
 * Commandes : transformations pures du monde, `(world, args, now) → World`.
 * - Immuables : le monde reçu n'est jamais modifié (partage structurel).
 * - Argument invalide ou rien à faire → le MÊME monde (même référence). Jamais d'exception.
 * - Identifiants déterministes (id fourni, sinon préfixe + élève + instant, jamais de hasard).
 */
import { getExercise, EQUIPMENT } from "../domain/exercises.js";
import { isZone, isCareZone } from "../domain/zones.js";
import { HEALTH_IDS, isFlagged, clearanceIds, jointWhere, talkIds, talkPending, formOf, healthWords } from "../domain/health.js";
import { PREGNANCY_RULE } from "../domain/pregnancy.js";
import { parseMeal } from "../domain/nutrition.js";
import { noMoment } from "../domain/meal-same.js";
import { apostrophes } from "../ai/safety.js";
import { cloneForClient, repairProgram, diffPrograms, findItem, mergeCopyDetail, fmtSec, fmtDist, GOALS as GOAL_LIST } from "../domain/program.js";
import { getTemplate } from "../domain/templates.js";
import { setClient, setDay, upsertProgram, setCardState, upsertCheckin, setCoach as storeSetCoach } from "../lib/store.js";
import { clean, cleanText, plural, properName } from "../lib/format.js";
import { fmtDM, fmtLong } from "../lib/dates.js";
import { cleanPhone } from "../lib/phone.js";
import { hash } from "../lib/rng.js";
import { guardOf, coachPicked, zoneSafeAlternative } from "./swap.js";
import { easeFor } from "./cycle.js";
import { CYCLE_RULE, cycleBar, cycleGone, cycleSwap, easeBars, isSign, signsOf } from "../domain/cycle-day.js";
import { sharedPlan, painAlternative, zonesOf, LIGHT_RULE, CALM_RULE, isDeloadWeek, activityEnd, activeMinutes, TAIL_MS, careZonesOf, HEALTH_RULE, equipmentOf, warmItemIds, logSetCounts, setsWords, warmWord } from "./session.js";
import { bestsBeforeSet, beatsRecord, mainItemsOf, addBestLog, studentChanges } from "./progression.js";
import { nutritionModeOf, isNutritionMode, mealEmpty, mealMoment, MEAL_MOMENTS } from "./nutrition.js";
import { cleanFoods, sumFoods, labelOf } from "./food.js";
import { weeklyCheckin, currentCheckin, checkinId, checkinOpen, freshCheckin } from "./checkin.js";
import { zoneAu, zoneLe, zoneTon, painListOf, isSeverePain, limitOf, strongPending } from "./readiness.js";
import { withPains, isSignal, alertToFollow } from "./hurt.js";
import { EXAM_ANSWERS, examPending, keepStrong } from "./exam.js";
import { notedMode, notedPlan } from "./noted-plan.js";
import { syncAgendaDecisions, progressionDecisions, pruneRaises, applyOpenRaises, substitutionDecision, proposalDecision, applyEffects, revertEffects, undoNotice, isSafetyAdaptation, doneOnReplacement, isSupersededReplacement } from "./decisions.js";
import { queue, draftFor, proposalExpired } from "./queue.js";
import { agenda, progressOf, scheduleOf, moveAt } from "./agenda.js";
import {
  normRules, rulesOf, cleanClientRules, isNum, clientOf, daysOf, programFor, todayOf, tzOf, coachTzOf, at, shift, gap, dn, wdn, isKey,
  cleanId, findSessionAny, sessionOf, sessionOfLog, sessionItems, logsOf, visitsOf, setsOf, openLog, countsForAgenda, validTz, dayKeyOf, logDays, num, LIVE_MS, endDot,
  programStart, awaitingInvite, hasCounted, inPersonOn, programWith, dayWord, written,
} from "./util.js";
import { laSeance, effortWordLow, deNom } from "./words.js";
import { arr, newId, addMessage, talkNow, decisionOf, patchDecision } from "./ops.js";
import { ALERT_LABELS, BUTTON_SIGNS, alertsOf, activeAlertsOf, alertEventText, isAlertKind, physicalAlert, withdrawable, withdrawEventText, pressedByMistake, mistakeEventText, nameable, namedEventText, clearanceWait } from "./alerts.js";
import { invitedPhone, linked, studentAway } from "./reach.js";
import { isErased } from "./erased.js";
import { cents, payFor, dueCovered, paymentsOfDue, duePaid, paidAhead, dueOnArrival, nextDueAfter, dueDayOf, onDueDay, deMoisOf, onDue, shiftDues, withRests, restPayment, correctionOf, onHold, PAY_KINDS } from "./payments.js";
import { AHEAD_LABEL, apartOf, familyOf, fitRests, onPaidDay, paymentsOf, withAmounts, withoutPayments } from "./payments.js";
import { forfaitCounted, renewPlan } from "./forfait.js";
import { pushPayment, withCount, forfaitMemory, forfaitUses, chargeAbsence, releaseAbsence, releaseSession, countSession, uncountedSessions, waiveSession, unwaiveSession, forgetCard, tidyMoney, dueItems, payPlan, unasked, overLabel, forfaitLabel, boughtLabel, billingWithout, settleAbsence } from "./charges.js";
import { recordsOfSets, recordsSentence } from "./records.js";
import { dueMoved } from "./pause.js";
import { formulaWas, withWas, keepPack, freshFormula, forgetFormula, recount, resumePack, settlePack } from "./formule.js";
import { pauseStart, pausesOf, offIn, breaksOf, MAX_BREAKS, dueSuspended, resumePlanned, nextStartOf, pauseEventText, pauseDateText, resumeEventText } from "./pause.js";
import { repriseOf } from "./reprise.js";
import { closeForgotten } from "./settle.js";
import { keepFiche, renameTexts, dropGoalProposals, tagsAfterFormat, tellFiche } from "./fiche.js";
import { cleanHabits } from "./habits.js";
import { takeBack, correctSession, settleAfter } from "./retrait.js";
import { startedOn, fromFirst } from "./arrival.js";
import { closeOthers, leftAt, leftLog, takenOver } from "./left-open.js";
import { leaveProgram, nextAside, takeProgramBack, worthKeeping } from "./program-back.js";
import { tellAdjusted } from "./program-words.js";
import { joinToSave, sameProgram } from "./program-join.js";
import { keepRdv } from "./rdv.js"; // la séance d'aujourd'hui avec le coach, pas notée, ne part pas avec l'ancien planning (V5C-01)
import { shownName } from "./names.js";
import { AWAY_MAX, unnotedId } from "./presence.js";
import { closedState, followById, reopenedState } from "./follow.js";
import { MEAL_MAX } from "../domain/plausible.js";
import { SHARE_SCOPES, shareOpen, shareScope, coachSees, privateCount, privateHabits, privateMeasures, swapSpares } from "./shared.js";
import { newThresholds } from "./seuil.js";
import { noteSaid, pregnancyCare, careHushed, careSince, talkCovered, talkNotedText } from "./care.js";
import { signOf } from "../ai/health-read.js";
import { pruneProposals, supersede, stillTrue } from "./proposals.js";
import { foodTalk, saysUnderEats } from "./food-talk.js";
import { repairDoses } from "./dose.js";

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
    if (!r || typeof r !== "object") return w;
    return r.programs !== w.programs || r.clients !== w.clients ? keepOpen(w, r, now) : r;
  } catch {
    return w;
  }
};
/**
 * Séance en cours pendant que le programme de l'élève change (modifié, remplacé, cycle suivant démarré, décision validée) :
 * elle garde son contenu jusqu'au bout (`log.session`, la séance d'avant). « La séance que tu as commencée ne change pas » est donc vrai :
 * jamais un exercice qui disparaît sous les doigts, ni une série refusée.
 * @param {World} w  monde d'avant @param {World} n  monde d'après @param {number} now @returns {World}
 */
export function keepOpen(w, n, now) {
  let out = n;
  for (const c of arr(n.clients)) {
    const was = clientOf(w, c.id);
    if (!was || (n.programs === w.programs && was.programId === c.programId)) continue;
    const p0 = programFor(w, c.id);
    if (!p0 || p0 === programFor(n, c.id)) continue;
    const open = findOpen(n, c, now);
    if (!open || open.log.session) continue;
    const s0 = sessionOf(p0, open.log.sessionId);
    const s1 = sessionOf(programFor(n, c.id), open.log.sessionId);
    if (!s0 || s0 === s1 || (s1 && JSON.stringify(s0) === JSON.stringify(s1))) continue;
    out = setLog(out, c.id, open.date, open.log.id, l => ({ ...l, session: s0 }));
  }
  return out;
}
/** @param {unknown} v @param {number} lo @param {number} hi @returns {v is number} */
const inRange = (v, lo, hi) => isNum(v) && v >= lo && v <= hi;
/** @param {unknown} v @param {number} lo @param {number} hi @returns {v is number} */
const intIn = (v, lo, hi) => Number.isInteger(v) && /** @type {number} */ (v) >= lo && /** @type {number} */ (v) <= hi;
/** @param {number} v @param {number} step */
const snap = (v, step) => Math.round(Math.round(v / step) * step * 1000) / 1000; // 63,8 reste 63.8 (pas 63.800000000000004)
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
/**
 * Règle affichée pour un remplacement sur douleur. `own` : prénom de l'élève quand son seuil lui est propre (CP-31).
 * `old` : le seuil d'alors, changé depuis (VC-08).
 * @param {number} threshold @param {string} [own] @param {boolean} [old]
 */
const painRule = (threshold, own, old = false) => `Douleur au-dessus ${old ? "du seuil d'alors" : own ? `du seuil fixé pour ${own}` : "de ton seuil"} (${threshold}/10) : exercice remplacé, ou retiré si rien ne convient.`;
/** Prénom de l'élève si son seuil de douleur lui est propre (CP-31), sinon undefined. @param {World} w @param {Client} c */
const ownPain = (w, c) => (rulesOf(w, c.id).painThreshold !== rulesOf(w).painThreshold ? c.firstName || "cet élève" : undefined);
/** La règle d'un exercice changé pour cette douleur, avec le seuil qui l'a jugée. @param {World} w @param {Client} c @param {import("./hurt.js").Pain|undefined} p */
const ruleOfPain = (w, c, p) => { const now = rulesOf(w, c.id).painThreshold, at = p ? limitOf(p, now) : now; return painRule(at, ownPain(w, c), at !== now); };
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
  const session = sessionOfLog(w, c.id, log);
  if (!session) return w;
  const items = new Map(sessionItems(session).map(it => [it.id, it]));
  const mains = mainItemsOf(session); // records : exercices principaux seulement
  const subs = new Map(arr(log.subs).map(s => [s.itemId, s]));
  const days = daysOf(w, c.id);
  /** @type {Map<string, any>} */
  const bests = new Map();
  const sets = setsOf(log).slice();
  let last = sets.reduce((m, s) => Math.max(m, isNum(s.at) ? s.at : 0), 0);
  /** Séries déjà notées par exercice de séance (numéro de la suivante). @type {Map<string, number>} */
  const nth = new Map();
  for (const x of sets) nth.set(x.itemId, (nth.get(x.itemId) || 0) + 1);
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
    const k = (nth.get(it.id) || 0) + 1;
    nth.set(it.id, k);
    /** @type {SetLog} */
    const s = { itemId: it.id, set: k, at: t, ...f };
    if (exId) s.exerciseId = exId;
    if (exId && ((f.kg && f.reps) || f.reps || f.sec)) {
      let b = bests.get(exId);
      if (!b) { b = bestsBeforeSet(days, date, exId, t); bests.set(exId, b); }
      if (mains.has(it.id) && beatsRecord(s, b)) s.pr = true;
      const kg = s.kg || 0, reps = s.reps || 0, sec = s.sec || 0;
      if (kg > b.kg) { b.kg = kg; b.repsAtKg = reps; } else if (kg === b.kg && reps > b.repsAtKg) b.repsAtKg = reps;
      if (kg === 0 && reps > b.reps) b.reps = reps;
      if (sec > b.sec) b.sec = sec;
      addBestLog(b.logs, log.id);
    }
    sets.push(s);
  }
  // Lignes de mobilité de la séance (échauffement, mobilité) : leurs séries ne sont pas des séries de travail, même si
  // le programme change ensuite (`setCounts`, NE-06).
  const warm = [...new Set([...(Array.isArray(log.warm) ? log.warm : []), ...warmItemIds(session)])];
  return setLog(w, c.id, date, log.id, l => ({ ...l, sets, warm }));
}

/* ================= Élève : forme du jour ================= */

/**
 * Forme du jour : `{ clientId, sleep, energy, sleepH?, pain?, pains? }`. Les douleurs se disent zone par zone (`pain`, ou
 * `pains` pour plusieurs : `{ zone, score, note? }`, 0 : elle n'a plus mal) ; une zone dont rien n'est dit garde sa douleur du
 * jour, même avec `pain: null` (VE-04 : la retirer demande un geste sur elle), et une douleur forte d'un jour d'avant garde
 * sa question (VE-01). Ni `pain` ni `pains` : rien n'est dit de la douleur (une nuit dictée), et la forme n'en dit rien non
 * plus ; « aucune douleur » se dit (`pain: null`, ou `pains: []`), même seule : le sommeil et l'énergie déjà notés restent. Au seuil du coach ou au-dessus : transmise et suivie d'effet, comme « J'ai mal » (`hurt`).
 */
export const saveReadiness = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  // Au moins l'un des trois ; le reste, jamais dit, reste à demander (dictée « j'ai mal dormi », « j'ai dormi 7 h », `formGiven`).
  const hasSleep = a.sleep !== undefined, hasEnergy = a.energy !== undefined, hasHours = inRange(a.sleepH, 0, 16);
  const none = a.pain === null || (Array.isArray(a.pains) && !a.pains.length), only = none && !hasSleep && !hasEnergy && !hasHours;
  if (!c || (!hasSleep && !hasEnergy && !hasHours && !only) || (hasSleep && !intIn(a.sleep, 1, 3)) || (hasEnergy && !intIn(a.energy, 1, 3))) return w;
  const list = [...(a.pain ? [a.pain] : []), ...arr(a.pains)];
  if (!list.every(p => p && isZone(p.zone) && inRange(p.score, 0, 10))) return w;
  const was = (daysOf(w, c.id)[todayOf(c, now)] || {}).readiness;
  /** @type {import("../lib/types.js").Readiness} */
  const r = { at: now, ...(hasSleep ? { sleep: a.sleep } : {}), ...(hasEnergy ? { energy: a.energy } : {}) };
  if (hasHours) r.sleepH = snap(a.sleepH, 0.25);
  if (only && was) for (const k of /** @type {const} */ (["sleep", "energy", "sleepH"])) if (was[k] !== undefined) /** @type {any} */ (r)[k] = was[k];
  // Ce que la journée a déjà : les douleurs notées, les réponses à « Tu vas mieux ? » (EQ-31) et « Comment ça va depuis ? ».
  if (was) for (const k of /** @type {const} */ (["pain", "pains", "noPain", "eased", "exams", "afterAlert", "afterAlertAt", "afterAlertId", "afterSickAt"])) if (was[k] !== undefined) /** @type {any} */ (r)[k] = was[k];
  if (was && (was.afterSick === "oui" || was.afterSick === "unpeu")) r.afterSick = was.afterSick;
  // La note de l'élève reste avec sa douleur (nouvelle note, sinon celle déjà notée aujourd'hui pour la même zone).
  const said = list.map(p => ({ zone: p.zone, score: Math.round(p.score), note: cleanText(p.note, 500) || undefined }));
  return heardPain(hurt(w, c, said, now, { base: r, silent: a.pain === undefined && a.pains === undefined }), c, said, now);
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

/**
 * « Tu vas mieux ? », le lendemain d'un jour malade (EQ-31) : `{ clientId, answer: "oui"|"unpeu"|"non" }`. « non » :
 * encore repos aujourd'hui (comme `setSick`) ; « unpeu » : séance légère aujourd'hui (`readinessMode`) ; « oui » :
 * séance normale (et la journée n'est plus « malade »). La réponse reste avec la forme du jour (`readiness.afterSick`,
 * gardée par `saveReadiness`) : la question n'est posée qu'une fois.
 */
export const answerRecovery = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !["oui", "unpeu", "non"].includes(a.answer)) return w;
  return setDay(w, c.id, todayOf(c, now), d => {
    const r = d.readiness || null;
    if (a.answer === "non") {
      if (d.sick && !(r && r.afterSick)) return d;
      /** @type {Day} */
      const n = { ...d, sick: true };
      if (r && r.afterSick) { const { afterSick, afterSickAt, ...rest } = r; n.readiness = rest; }
      return n;
    }
    if (!d.sick && r && r.afterSick === a.answer) return d;
    /** @type {Day} */
    const n = { ...d, readiness: { ...(r || /** @type {any} */ ({ at: now })), afterSick: a.answer, afterSickAt: now } };
    delete n.sick;
    return n;
  });
});

/* ================= Séance déplacée (rythme fixe) ================= */

/** Une séance se déplace d'aujourd'hui à 13 jours plus loin. */
export const MOVE_DAYS = 13;
/** Fenêtre où deux déplacements d'une même séance se fondent en un seul message (30 min). */
const MOVE_MERGE_MS = 30 * 60000;

/**
 * Présentiel ce jour-là : la règle commune (`inPersonOn`), avec le jour d'origine d'une séance déplacée ici.
 * @param {Client} c @param {Record<string, Day>} days @param {string} key @param {string} [today]
 */
function inPersonAt(c, days, key, today) {
  const m = moveAt(days, key, today);
  return inPersonOn(c, key, m && m.kind === "in" ? m.from : null);
}

/**
 * Où la séance prévue le jour `from` peut aller (rythme fixe) : les jours de repos d'aujourd'hui à 13 jours (ni séance
 * prévue, ni séance faite ou commencée, ni jour malade, pas avant le début du programme), sauf `from`. null si elle ne
 * peut pas bouger : jour passé ou trop loin, séance faite, en cours ou de rattrapage, rythme souple, élève pas actif ou
 * pas encore arrivé. Une séance en présentiel se déplace seulement par le coach (c'est un rendez-vous).
 * @param {World} w @param {string} clientId @param {string} from @param {number} now @param {'eleve'|'coach'} [by]
 * @returns {{from:string, sessionId:string, name:string, inPerson:boolean, to:string[]}|null}
 */
export function moveOptions(w, clientId, from, now, by = "eleve") {
  const c = clientOf(w, clientId);
  if (!c || (c.status && c.status !== "actif") || !isKey(from)) return null;
  const program = programFor(w, c.id);
  if (!program || scheduleOf(program).mode !== "fixe") return null;
  const days = daysOf(w, c.id);
  if (awaitingInvite(c, days)) return null;
  const today = todayOf(c, now);
  if (from < today || gap(today, from) > MOVE_DAYS || hasCounted(days[from])) return null;
  const inPerson = inPersonAt(c, days, from, today);
  if (inPerson && by !== "coach") return null;
  const ag = agenda(c, program, days, rulesOf(w, c.id), now, { decisions: w.decisions });
  const src = ag.days.find(d => d.date === from);
  if (!src || src.kind !== "seance" || !src.sessionId || src.optional || src.inProgress || (src.status !== "prevue" && src.status !== "aujourdhui")) return null;
  const start = programStart(c, program).key;
  // Séance déjà déplacée : son jour d'origine la reprend (le déplacement s'annule).
  const here = moveAt(days, from, today);
  const origin = here && here.kind === "in" ? here.from : null;
  /** @type {string[]} */
  const to = [];
  for (const d of ag.days) {
    if (d.date < today || gap(today, d.date) > MOVE_DAYS || d.date === from || d.kind !== "repos" || d.sick) continue;
    if ((start && d.date < start) || hasCounted(days[d.date])) continue;
    // Jour quitté par une autre séance déplacée : il reste le sien. Une séance faite ce jour-là défaisait ce
    // déplacement sans rien dire (la séance partie revenait, puis glissait plus loin).
    const m = moveAt(days, d.date, today);
    if (m && m.kind === "out" && d.date !== origin) continue;
    to.push(d.date);
  }
  return { from, sessionId: src.sessionId, name: src.name || "Séance", inPerson, to };
}

/** Jour d'un événement du fil, gardé tel quel (« jeudi 24 décembre »). @param {string} key */
const jourLong = key => fmtLong(key);

/**
 * Déplace la séance prévue un jour (rythme fixe) : `{ clientId, from, to, by: 'eleve'|'coach' }`, `to` parmi
 * `moveOptions(…).to`. Le jour de départ passe en repos, le jour d'arrivée reçoit cette séance-là (les autres jours
 * gardent les leurs, dans l'ordre du programme). Une séance déjà déplacée repart de son jour d'origine : la remettre à
 * ce jour-là annule le déplacement. Avec un coach : événement dans le fil (l'élève et le coach le voient).
 */
export const moveSession = cmd((w, a, now) => {
  const by = a.by === "coach" ? "coach" : "eleve";
  if (by === "coach" && !w.coach) return w;
  const opt = moveOptions(w, a.clientId, a.from, now, by);
  if (!opt || typeof a.to !== "string" || !opt.to.includes(a.to)) return w;
  const c = /** @type {Client} */ (clientOf(w, a.clientId));
  const days = daysOf(w, c.id);
  const sc = scheduleOf(programFor(w, c.id));
  const m = moveAt(days, a.from, todayOf(c, now));
  const origin = m && m.kind === "in" ? m.from : a.from;
  const sid = (m && m.kind === "in" && m.sessionId) || opt.sessionId;
  /** @param {Day} d @param {'moveIn'|'moveOut'} f @returns {Day} */
  const drop = (d, f) => { if (!d[f]) return d; const n = { ...d }; delete n[f]; return n; };
  // Le jour de départ était lui-même une arrivée : il redevient un jour comme les autres.
  let x = setDay(w, c.id, a.from, d => drop(d, "moveIn"));
  const back = a.to === origin;
  if (back) {
    x = setDay(x, c.id, origin, d => drop(d, "moveOut"));
    // Rythme changé depuis : le jour d'origine n'est plus un jour d'entraînement, la séance y revient quand même.
    if (sc.mode === "fixe" && !sc.days.includes(wdn(dn(origin)))) x = setDay(x, c.id, origin, d => ({ ...d, moveIn: { from: a.from, sessionId: sid, by, at: now } }));
  } else {
    x = setDay(x, c.id, origin, d => ({ ...d, moveOut: { to: a.to, by, at: now } }));
    x = setDay(x, c.id, a.to, d => ({ ...d, moveIn: { from: origin, sessionId: sid, by, at: now } }));
  }
  const coach = coachName(x);
  if (!coach) return x;
  const first = c.firstName || "Ton élève";
  const what = laSeance(opt.name);
  // Le fil est celui de l'élève : « Léa a déplacé la séance B… », sans « de Julie » (comme « Léa a validé : … »).
  const who = by === "coach" ? coach : first;
  // Déplacements d'une même séance faits à la suite, par la même personne (rien d'autre dans le fil entre-temps, moins
  // de 30 min) : un seul message, du jour d'origine au dernier jour choisi ; revenue à son jour d'origine, plus rien
  // n'est dit (CR-14 : une hésitation n'envoie pas trois messages à l'élève).
  const thread = arr(x.messages).filter(m => m && m.clientId === c.id);
  const last = thread[thread.length - 1];
  const prev = last && last.kind === "evenement" && last.from === "app" && last.move && last.move.from === origin
    && last.move.by === by && last.move.sessionId === sid && now - last.at >= 0 && now - last.at <= MOVE_MERGE_MS ? last : null;
  if (prev && back) return { ...x, messages: arr(x.messages).filter(m => m !== prev) };
  /** @type {Message['move']} */
  const move = { from: origin, to: a.to, sessionId: sid, by };
  if (prev) {
    /** @type {Message} */
    const merged = { ...prev, at: now, move, text: `${who} a déplacé ${what} du ${jourLong(origin)} au ${jourLong(a.to)}.` };
    delete merged.seenAt;
    return { ...x, messages: arr(x.messages).map(m => (m === prev ? merged : m)) };
  }
  const text = back ? `${who} a remis ${what} au ${jourLong(a.to)}.` : `${who} a déplacé ${what} du ${jourLong(a.from)} au ${jourLong(a.to)}.`;
  return addMessage(x, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ...(back ? {} : { move }) }, now);
});

/**
 * Jour d'origine d'une séance déplacée, si on peut l'y remettre : `date` est le jour d'arrivée ou le jour de départ.
 * null : pas de déplacement qui compte ce jour-là, jour d'origine passé, séance faite ou commencée au jour d'arrivée.
 * @param {World} w @param {string} clientId @param {string} date @param {number} now @param {'eleve'|'coach'} [by]
 * @returns {{from:string, to:string}|null}  from : jour d'arrivée (la séance y est) ; to : jour d'origine
 */
export function moveBack(w, clientId, date, now, by = "eleve") {
  const c = clientOf(w, clientId);
  if (!c || !isKey(date)) return null;
  const days = daysOf(w, c.id);
  const m = moveAt(days, date, todayOf(c, now));
  if (!m) return null;
  const from = m.kind === "in" ? date : m.to;
  const to = m.kind === "in" ? m.from : date;
  const opt = moveOptions(w, c.id, from, now, by);
  return opt && opt.to.includes(to) ? { from, to } : null;
}

/** Remet une séance déplacée à son jour d'origine : `{ clientId, date, by }` (voir `moveBack`). */
export const unmoveSession = cmd((w, a, now) => {
  const b = moveBack(w, a.clientId, a.date, now, a.by === "coach" ? "coach" : "eleve");
  return b ? moveSession(w, { clientId: a.clientId, from: b.from, to: b.to, by: a.by }, now) : w;
});

/* ================= Élève : séance ================= */

/**
 * Peut-on commencer une séance maintenant ? Une deuxième séance dans la journée est permise : elle est signalée
 * (`second: true`) pour que la vue demande « Deuxième séance aujourd'hui ? Léa le verra. ».
 * @param {World} w @param {string} clientId @param {number} now @param {string} [sessionId]
 * @returns {{ok:boolean, why:string, second?:true}}
 */
export function canStartSession(w, clientId, now, sessionId) {
  const c = clientOf(w, clientId);
  if (!c) return { ok: false, why: "Élève introuvable." };
  const p = programFor(w, clientId);
  if (!p || !arr(p.sessions).length) return { ok: false, why: noProgramWhy(w) };
  if (sessionId && !p.sessions.some(s => s && s.id === sessionId)) return { ok: false, why: "Séance introuvable dans ton programme." };
  if (findOpen(w, c, now)) return { ok: false, why: "Une séance est déjà en cours." };
  const day = daysOf(w, clientId)[todayOf(c, now)];
  if (activeAlertsOf(day).some(x => physicalAlert(x.kind))) return { ok: false, why: "Séance arrêtée après ton signalement : pas d'autre séance aujourd'hui." };
  // N'importe laquelle des douleurs du jour, si elle est forte (VE-04) : noter autre chose ne lève pas l'arrêt.
  if (painListOf(day && day.readiness).some(p => isSeverePain(p.score, p.note))) return { ok: false, why: "Douleur forte aujourd'hui : pas de séance. Repose-toi ; si ça ne passe pas, fais-toi examiner." };
  const done = visitsOf(day).filter(countsForAgenda).length;
  if (done) {
    const nth = done === 1 ? "Deuxième" : done === 2 ? "Troisième" : `${done + 1}e`;
    const coach = coachName(w);
    return { ok: true, second: true, why: coach ? `${nth} séance aujourd'hui ? ${coach === "ton coach" ? "Ton coach" : coach} le verra.` : `${nth} séance aujourd'hui ?` };
  }
  return { ok: true, why: "" };
}

export const startSession = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !canStartSession(w, c.id, now, a.sessionId).ok) return w;
  if (a.mode !== undefined && !["normale", "prudente", "legere"].includes(a.mode)) return w;
  const program = /** @type {Program} */ (programFor(w, c.id));
  const days = daysOf(w, c.id);
  const R = rulesOf(w, c.id);
  const base = { decisions: w.decisions, coachName: w.coach ? w.coach.firstName : undefined, solo: !w.coach, short: a.short === true && (!w.coach || R.short) }; // `short` : version courte, faute de temps, si le coach la permet
  let plan = sharedPlan(c, program, days, R, now, { ...base, sessionId: a.sessionId, mode: a.mode });
  // Deuxième séance de la journée (K10) : la suivante du programme, pas celle déjà faite.
  const again = !a.sessionId && !!plan.log && plan.log.status !== "en_cours";
  let sid = a.sessionId || (again && plan.agenda.next ? plan.agenda.next.sessionId : plan.sessionId) || (plan.agenda.next && plan.agenda.next.sessionId) || program.sessions[0].id;
  // Une nouvelle séance part de zéro : rien n'est repris d'une séance déjà faite aujourd'hui, même la même (ses
  // remplacements, son mode et ses séries restent les siens ; recopiés, ils passaient pour des adaptations de douleur).
  const fresh = (/** @type {import("./readiness.js").Mode|undefined} */ m) => sharedPlan(c, program, days, R, now, { ...base, sessionId: sid, mode: m, fresh: true });
  if (sid !== plan.sessionId || plan.mode === "repos" || plan.log) {
    plan = fresh(a.mode);
    if (plan.mode === "repos") plan = fresh("legere");
  }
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
  if (plan.deload) log.deload = true; // semaine allégée : jamais une référence pour la suite
  if (plan.express) log.express = true; // séance express : elle le reste une fois commencée (EQ-07)
  if (plan.discovery) log.discovery = true; // version découverte de la première séance (CB-13)
  if (plan.short) log.short = true; // version courte, à la demande de l'élève : le coach le lit tel quel
  if (plan.reprise) log.reprise = { days: plan.reprise.days, ...(plan.reprise.soft ? { soft: true } : {}) }; // reprise après une coupure : la charge remontera
  const ruleOf = new Map([...plan.substitutions, ...plan.removed].map(s => [s.itemId, s.rule]));
  let n = setDay(w, c.id, today, d => ({ ...d, sessions: [...logsOf(d), log] }));
  const coach = coachName(w);
  for (const s of subs) {
    const it = items.get(s.itemId);
    // Sans règle à lui (ou `LIGHT_RULE`, séance légère), un remplacement d'avant la séance vient de la douleur du jour :
    // comme la zone à ménager, une adaptation de sécurité (jamais annulée d'un toucher, voir `isSafetyAdaptation`). Le
    // matériel, lui, reste annulable.
    const rule = ruleOf.get(s.itemId);
    n = substitutionDecision(n, {
      clientId: c.id, logId: id, date: today, itemId: s.itemId, from: s.from, fromName: it ? it.name : s.from, to: s.to || null,
      toName: s.to ? (getExercise(s.to) || { name: s.to }).name : undefined, why: s.why, rule: rule || ruleOfPain(w, c, painListOf(plan.readiness).find(p => swapSpares(s, p.zone))),
      safety: rule === HEALTH_RULE || rule === PREGNANCY_RULE || rule === CALM_RULE ? "zone" : rule && rule !== LIGHT_RULE ? undefined : "douleur",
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
  if (s.exerciseId && mainItemsOf(sessionOfLog(w, c.id, f.log)).has(s.itemId)) {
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
  const it = sessionItems(sessionOfLog(w, c.id, open.log)).find(x => x.id === a.itemId);
  if (!it) return w;
  const to = a.toExerciseId === null ? null : getExercise(a.toExerciseId);
  if (a.toExerciseId !== null && (!to || to.id === it.exerciseId)) return w;
  const coachAlt = !!to && coachPicked(it, to.id);
  const solo = !w.coach;
  const why = clean(a.why, 200) || (to ? `Exercice remplacé : ${it.name} → ${to.name}${coachAlt ? (solo ? ", une alternative prévue dans ton programme" : ", une alternative prévue par ton coach") : ""}.` : `Exercice retiré pour aujourd'hui : ${it.name}.`);
  const sub = { itemId: it.id, from: it.exerciseId || "", to: to ? to.id : "", why };
  // Le remplacement d'avant (variante pour une zone à ménager, douleur…) : l'annulation le remettra (EN-01).
  const prev = arr(open.log.subs).find(s => s && s.itemId === it.id);
  let n = setLog(w, c.id, open.date, open.log.id, l => ({ ...l, subs: [...arr(l.subs).filter(s => s && s.itemId !== it.id), sub] }));
  n = substitutionDecision(n, {
    clientId: c.id, logId: open.log.id, date: open.date, itemId: it.id, from: sub.from, fromName: it.name, to: to ? to.id : null,
    toName: to ? to.name : undefined, why, rule: a.by === "coach" ? "Choix du coach." : coachAlt ? (solo ? "Alternative prévue dans ton programme." : "Alternative prévue par le coach.") : solo ? "Ton choix." : "Choix de l'élève.",
    ...(prev ? { prev: { itemId: prev.itemId, from: prev.from, to: prev.to, why: prev.why } } : {}),
  }, now);
  return n;
});

/**
 * Douleur signalée : `{ clientId, zone, score 0–10, note?, at? }` (`at` : l'exercice en cours, pour n'adapter que ce qui
 * vient). Elle ne change que cette zone ; les autres douleurs du jour restent (VE-04). 0 : elle n'a plus mal. Suites : `hurt`.
 */
export const reportPain = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !isZone(a.zone) || !inRange(a.score, 0, 10)) return w;
  const said = [{ zone: a.zone, score: Math.round(a.score), note: cleanText(a.note, 500) || undefined, live: true }];
  return heardPain(hurt(w, c, said, now, { at: a.at, live: true }), c, said, now);
});

/**
 * Ce que l'élève dit de ses douleurs, zone par zone, par n'importe quel chemin (forme du jour, « J'ai mal », dictée, suivi
 * du lendemain) : la même chose se passe partout.
 * - Notées dans la forme du jour (`withPains`), avec les mots de l'élève, quel que soit le seuil : le coach les voit selon
 *   les consentements (`metrics().pains`).
 * - Une douleur forte (`isSeverePain` : 8/10 ou plus, blessure aiguë décrite) arrête la séance ouverte (`stopReason:
 *   "douleur"`), sans remplacement ; la journée passe en repos.
 * - Sinon, au seuil du coach ou au-dessus : la séance ouverte devient prudente (une séance légère reste légère), et ses
 *   exercices à venir qui sollicitent la zone sont remplacés ou retirés.
 * - Le coach reçoit un événement par zone : une douleur à son seuil ou au-dessus (ou forte), et sa baisse le même jour.
 * @param {World} w @param {Client} c @param {import("./hurt.js").Said[]} said @param {number} now
 * @param {{ base?: import("../lib/types.js").Readiness, silent?: boolean, at?: unknown, live?: boolean }} o  base : la forme du
 *   jour à garder ; silent : rien n'a été dit de la douleur, pas même « aucune » ;
 *   live : « J'ai mal » dit à l'instant (toujours transmis), sinon une forme validée deux fois ne le redit pas
 * @returns {World}
 */
function hurt(w, c, said, now, o) {
  const R = rulesOf(w, c.id), today = todayOf(c, now), days = daysOf(w, c.id);
  const old = (days[today] || {}).readiness;
  const r = keepStrong(o.base && o.silent ? o.base : withPains(o.base || old || { at: now }, said, days, today, R.painThreshold), old);
  let n = setDay(w, c.id, today, d => ({ ...d, readiness: r }));
  if (!said.length) return n; // rien de dit sur une douleur
  const before = painListOf(old), after = painListOf(r);
  const signal = (/** @type {import("./hurt.js").Pain|null} */ p) => !!p && isSignal(p, R.painThreshold);
  const told = said.map(s => {
    const is = after.find(p => p.zone === s.zone) || null, was = before.find(p => p.zone === s.zone) || null, note = s.note || "";
    // Du nouveau : une douleur de plus, plus forte, ou d'autres mots. Une forme validée deux fois n'en est pas.
    const news = !!o.live || !was || (!!is && (is.score > was.score || (isSeverePain(is.score, is.note) && !isSeverePain(was.score, was.note)))) || (!!note && note !== was.note);
    return { zone: s.zone, note, is, was, news };
  });
  const open = findOpen(n, c, now);
  const light = !!open && open.log.mode === "legere";
  const severe = told.some(t => t.is && isSeverePain(t.is.score, t.is.note));
  const hit = told.filter(t => t.is && t.news && (signal(t.is) || light)).map(t => /** @type {import("./hurt.js").Pain} */ (t.is));
  /** @type {string[]} */
  let changes = [];
  if (open && severe) {
    // Douleur forte : la séance s'arrête là, sans remplacement d'exercice (signal d'arrêt, voir isSeverePain).
    n = setLog(n, c.id, open.date, open.log.id, l => ({ ...l, status: "abandonnee", endedAt: Math.max(now, l.startedAt || now), stopReason: "douleur" }));
  } else if (open && hit.length) ({ world: n, changes } = spareOpen(n, w, c, open, hit, after, now, o.at));
  if (!told.some(t => signal(t.is) || signal(t.was))) return n; // rien que le coach doive savoir
  // Le fil : une zone, un événement. Ce que ça change à la séance ne se dit qu'une fois, avec la première.
  let what = severe ? (open ? " Séance arrêtée : douleur forte, aucun exercice remplacé." : " Pas de séance aujourd'hui : douleur forte.")
    : open ? (changes.length ? ` ${changes.join(", ")}.` : light ? " La séance légère continue." : " Séance passée en mode prudent.")
    : adaptsToday(n, c, now) ? " La séance du jour sera adaptée." : "";
  for (const t of told) {
    const forte = !!t.is && isSeverePain(t.is.score, t.is.note);
    const lower = !!t.was && signal(t.was) && (!t.is || t.is.score < t.was.score);
    if (signal(t.is) ? !(t.news || lower || !signal(t.was)) : !lower) continue;
    const mot = t.note ? ` Note ${deNom(c.firstName)} : « ${t.note} »` : "";
    const then = t.was && lower ? ` (${t.was.score}/10 plus tôt aujourd'hui)` : "";
    const p = t.is;
    const text = p && signal(p) ? `${forte ? "Douleur forte" : "Douleur"} ${zoneAu(t.zone)} (${p.score}/10) signalée${open ? " pendant la séance" : ""}${then}.${what}${mot}`
      : p ? `Douleur ${zoneAu(t.zone)} : ${p.score}/10 maintenant${then}.${mot}` : `${c.firstName || "Ton élève"} n'a plus mal ${zoneAu(t.zone)}${then}.${mot}`;
    if (signal(p)) what = "";
    n = addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ...(signal(p) ? { ref: { type: "alerte", id: `pain_${today}_${t.zone}`, label: `Douleur ${zoneAu(t.zone)}` } } : {}) }, now);
  }
  return n;
}

/**
 * Ce qui reste à faire dans une séance ouverte : à partir de l'exercice en cours (`itemAt`), sinon après le dernier déjà noté. Les
 * étapes passées (échauffement, exercices faits) ne sont jamais réécrites, un exercice terminé non plus.
 * @param {World} n le monde d'après (mode déjà changé) @param {World} was celui d'avant, pour ce que l'élève avait à l'écran @param {Client} c
 * @param {{ date:string, log:SessionLog }} open @param {number} now @param {unknown} itemAt
 */
function aheadOf(n, was, c, open, now, itemAt) {
  const R = rulesOf(n, c.id);
  const planOf = (/** @type {World} */ x) => sharedPlan(c, programFor(x, c.id), daysOf(x, c.id), R, now, { decisions: x.decisions, coachName: x.coach ? x.coach.firstName : undefined, solo: !x.coach, sessionId: open.log.sessionId });
  // Les lignes à l'écran, avec leurs séries d'après : une série de moins peut suffire à finir l'exercice en cours.
  const left = new Map(planOf(n).items.map(pi => [pi.itemId, pi])), shown = planOf(was).items;
  const lines = shown.map(pi => left.get(pi.itemId) || pi);
  const sess = sessionOfLog(n, c.id, open.log);
  const items = new Map(sessionItems(sess).map(it => [it.id, it]));
  // Exercices des blocs de mobilité (échauffement) : un remplaçant doux, jamais un renforcement plus dur.
  const mobility = new Set(arr(sess && sess.blocks).filter(b => b && b.type === "mobilite").flatMap(b => arr(b.items).map(it => it && it.id)));
  const subs = new Map(arr(open.log.subs).map(s => [s.itemId, s]));
  // Exercices que l'élève a vraiment aujourd'hui : un remplacement évite de les doubler. Version découverte ou courte : ceux qu'elle laisse
  // de côté restent libres (le pont fessier peut remplacer le squat, EL1-06).
  const taken = new Set(shown.map(pi => pi.exerciseId || "").filter(Boolean));
  const fromAt = typeof itemAt === "string" ? lines.findIndex(pi => pi.itemId === itemAt) : -1;
  let lastDone = -1;
  lines.forEach((pi, i) => { if (pi.done > 0) lastDone = i; });
  // Sans exercice désigné : l'exercice en cours s'il n'est pas fini (ses séries restantes changent), sinon le suivant.
  const last = lastDone >= 0 ? lines[lastDone] : null;
  const startAt = fromAt >= 0 ? fromAt : last && last.done < last.sets.length ? lastDone : lastDone + 1;
  const ahead = lines.slice(startAt).flatMap(pi => {
    const it = items.get(pi.itemId), cur = it && subs.get(it.id);
    return !it || (pi.done >= pi.sets.length && pi.sets.length > 0) ? [] : [{ it, cur, curEx: cur ? cur.to : it.exerciseId }]; // déjà terminé : rien
  });
  return { ahead, taken, mobility, kit: equipmentOf(c) };
}

/**
 * Séance ouverte, et l'élève vient de noter comment son cycle se passe : ce qui reste s'allège, ce qui est fait reste. Journée difficile, ou
 * moyenne avec un signe : une série de moins (`mode` « prudente », jamais « légère » en route : arrêter là reste possible, et compte).
 * Un signe écarte aussi ce qui le gênerait (`cycleBar`). Rien ne remonte tout seul : « Annuler » défait la note et ses effets.
 * @param {World} w @param {World} was @param {Client} c @param {{ date:string, log:SessionLog }} open @param {number} now @param {unknown} itemAt
 * @returns {World}
 */
function easeOpen(w, was, c, open, now, itemAt) {
  const day = daysOf(w, c.id)[open.date], ease = easeFor(c, day);
  if (!ease) return w;
  let n = ease.level && open.log.mode === "normale" ? setLog(w, c.id, open.date, open.log.id, l => ({ ...l, mode: "prudente" })) : w;
  if (!easeBars(ease)) return n;
  const { ahead, taken, mobility, kit } = aheadOf(n, was, c, open, now, itemAt), today = todayOf(c, now), days = daysOf(w, c.id), R = rulesOf(w, c.id);
  // À épargner aussi : ce qui fait mal aujourd'hui, les douleurs fortes sans nouvelles, les zones à ménager.
  const pains = painListOf(day && day.readiness), hard = [...pains.filter(p => open.log.mode === "legere" || isSignal(p, R.painThreshold)), ...strongPending(days, today), ...examPending(days, today)];
  const avoid = [...new Set([...hard.map(p => p.zone), ...careZonesOf(c), ...(ease.back ? ["bas_dos"] : [])])], sore = pains.map(p => p.zone).filter(z => !avoid.includes(z));
  const bare = c.level === "essentiel" && !kit, guard = guardOf({ mode: open.log.mode, novice: c.level === "essentiel", ease });
  const swaps = ahead.flatMap(({ it, cur, curEx }) => {
    const bar = cycleBar(curEx ? getExercise(curEx) : null, ease);
    return bar ? [{ it, cur, bar, alt: /** @type {ReturnType<typeof zoneSafeAlternative>} */ (null) }] : [];
  });
  for (const x of [...swaps.filter(s => !mobility.has(s.it.id)), ...swaps.filter(s => mobility.has(s.it.id))]) {
    x.alt = zoneSafeAlternative(x.it, avoid, kit, taken, { bare, gentle: mobility.has(x.it.id), sore, ...guard });
    if (x.alt) taken.add(x.alt.ex.id);
  }
  for (const { it, cur, bar, alt } of swaps) {
    const fromName = cur && cur.to ? (getExercise(cur.to) || { name: it.name }).name : it.name;
    const why = alt ? cycleSwap(fromName, alt.ex.name, bar, alt.soft ? " (mobilité douce)" : "") : cycleGone(fromName, bar);
    const sub = { itemId: it.id, from: it.exerciseId || "", to: alt ? alt.ex.id : "", why };
    n = setLog(n, c.id, open.date, open.log.id, l => ({ ...l, subs: [...arr(l.subs).filter(s => s && s.itemId !== it.id), sub] }));
    n = substitutionDecision(n, {
      clientId: c.id, logId: open.log.id, date: open.date, itemId: it.id, from: sub.from, fromName, to: alt ? alt.ex.id : null,
      toName: alt ? alt.ex.name : undefined, why, rule: CYCLE_RULE, ...(cur ? { prev: { itemId: it.id, from: cur.from, to: cur.to, why: cur.why } } : {}),
    }, now);
  }
  return n;
}

/** La séance d'aujourd'hui, pas encore commencée, change-t-elle avec ce qui est noté ? @param {World} w @param {Client} c @param {number} now */
function adaptsToday(w, c, now) {
  const p = sharedPlan(c, programFor(w, c.id), daysOf(w, c.id), rulesOf(w, c.id), now, { decisions: w.decisions, coachName: w.coach ? w.coach.firstName : undefined, solo: !w.coach });
  return p.kind === "seance" && !p.log && p.mode !== "normale";
}

/**
 * Séance ouverte et douleur sans arrêt : ce qui vient est ménagé, ce qui est fait reste. `hit` : douleurs à ménager
 * maintenant ; `all` : toutes celles du jour (un remplaçant n'en charge aucune à partir du seuil, et laisse aussi les gênes
 * tranquilles quand il a le choix) ; `was` : le monde d'avant cette douleur, pour ce que l'élève avait à l'écran.
 * @param {World} w @param {World} was @param {Client} c @param {{ date:string, log:SessionLog }} open @param {import("./hurt.js").Pain[]} hit
 * @param {import("./hurt.js").Pain[]} all @param {number} now @param {unknown} itemAt
 * @returns {{ world:World, changes:string[] }}
 */
function spareOpen(w, was, c, open, hit, all, now, itemAt) {
  const R = rulesOf(w, c.id), coach = coachName(w), light = open.log.mode === "legere";
  /** @type {string[]} */
  const changes = [];
  // Une séance légère reste légère (feu vert attendu, nuit difficile) : jamais une séance prudente complète à la place.
  let n = light ? w : setLog(w, c.id, open.date, open.log.id, l => ({ ...l, mode: "prudente" }));
  const { ahead, taken, mobility, kit } = aheadOf(n, was, c, open, now, itemAt);
  // À épargner : ce qui fait mal aujourd'hui, les douleurs fortes sans nouvelles (VE-01) ou pas encore examinées, les zones à ménager.
  const avoid = [...new Set([...[...hit, ...all.filter(p => light || isSignal(p, R.painThreshold)), ...strongPending(daysOf(w, c.id), todayOf(c, now)), ...examPending(daysOf(w, c.id), todayOf(c, now))].map(p => p.zone), ...careZonesOf(c)])];
  const sore = all.map(p => p.zone).filter(z => !avoid.includes(z));
  const swaps = ahead.flatMap(({ it, cur, curEx }) => {
    const p = curEx ? hit.find(x => zonesOf(curEx).includes(x.zone)) : undefined;
    return p ? [{ it, cur, p, alt: /** @type {ReturnType<typeof painAlternative>} */ (null) }] : [];
  });
  // Les exercices choisissent avant l'échauffement, qui prend ce qui reste (comme au départ d'une séance courte, EN-11).
  for (const x of [...swaps.filter(s => !mobility.has(s.it.id)), ...swaps.filter(s => mobility.has(s.it.id))]) {
    // Jamais un remplaçant qui sollicite une zone à ménager du profil santé ou une autre douleur du jour ; sans matériel
    // d'abord pour un débutant dont le matériel n'est pas connu (EN-11).
    x.alt = painAlternative(x.it, avoid, taken, { kit, bare: c.level === "essentiel" && !kit, gentle: mobility.has(x.it.id), sore, ...guardOf({ pregnant: !!pregnancyCare(c), mode: open.log.mode, novice: c.level === "essentiel", ease: easeFor(c, daysOf(w, c.id)[open.date]) }) });
    if (x.alt) taken.add(x.alt.ex.id);
  }
  for (const { it, cur, p, alt } of swaps) {
    const fromName = cur && cur.to ? (getExercise(cur.to) || { name: it.name }).name : it.name;
    const why = alt
      ? `Douleur ${zoneAu(p.zone)} (${p.score}/10) : exercice remplacé${alt.byCoach ? "" : " par l'app"}, ${fromName} → ${alt.ex.name}${alt.soft ? " (mobilité douce)" : alt.byCoach ? `, l'${altBy(coach)}` : ""}.`
      : `Douleur ${zoneAu(p.zone)} (${p.score}/10) : exercice retiré pour aujourd'hui (${fromName} sollicite ${zoneLe(p.zone)}, et rien d'assez doux ne le remplace).`;
    const sub = { itemId: it.id, from: it.exerciseId || "", to: alt ? alt.ex.id : "", why };
    n = setLog(n, c.id, open.date, open.log.id, l => ({ ...l, subs: [...arr(l.subs).filter(s => s && s.itemId !== it.id), sub] }));
    n = substitutionDecision(n, {
      clientId: c.id, logId: open.log.id, date: open.date, itemId: it.id, from: sub.from, fromName, to: alt ? alt.ex.id : null,
      toName: alt ? alt.ex.name : undefined, why, zone: p.zone, rule: isSignal(p, R.painThreshold) ? ruleOfPain(w, c, p) : LIGHT_RULE, safety: "douleur",
    }, now);
    changes.push(alt ? `${fromName} → ${alt.ex.name}` : `${fromName} retiré`);
  }
  return { world: n, changes };
}

/**
 * « Comment ça va depuis ton malaise de vendredi ? » (VE-01, `alertToFollow`) : `{ clientId, answer: "oui"|"non" }`, gardé
 * avec la forme du jour (`readiness.afterAlert`) : la question n'est posée qu'une fois. « non » : repos aujourd'hui (la
 * journée passe en « malade », « Tu vas mieux ? » prend la suite demain), et le coach l'apprend : sa carte Sécurité revient
 * en tête, même s'il avait déjà vu l'alerte (`notBetter`). Le feu vert d'un médecin reste demandé dans tous les cas
 * (`clearanceWait`).
 */
export const answerAlert = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || (a.answer !== "oui" && a.answer !== "non")) return w;
  const today = todayOf(c, now), days = daysOf(w, c.id);
  const al = alertToFollow(c, days, today);
  if (!al) return w;
  const n = setDay(w, c.id, today, d => ({ ...d, ...(a.answer === "non" ? { sick: true } : {}), readiness: { ...(d.readiness || { at: now }), afterAlert: a.answer, afterAlertAt: now, afterAlertId: al.id } }));
  const coach = coachName(n);
  if (a.answer === "oui" || !coach) return n;
  const first = c.firstName || "Ton élève";
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: `${first} ne va pas encore bien depuis son signalement (${ALERT_LABELS[al.kind].toLowerCase()}). Pas de séance aujourd'hui.`, ref: { type: "alerte", id: al.id, label: ALERT_LABELS[al.kind] } }, now);
});

/**
 * « As-tu pu faire examiner ton genou ? » (ELV-08, `examPending`) : `{ clientId, zone, answer }`, gardé avec la forme du jour
 * (`readiness.exams`). « oui » : examinée, la séance redevient normale, sans rien ajouter la première fois (`afterStrong`) ;
 * « zone » : examinée, et encore à ménager : elle rejoint ses zones à ménager ; « non » : rien ne change, la zone reste ménagée ;
 * « erreur » : la note était fausse. Le coach apprend ce qui change ses séances, pas un « pas encore ».
 */
export const answerExam = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !EXAM_ANSWERS.includes(a.answer) || (a.answer === "zone" && !isCareZone(a.zone))) return w;
  const today = todayOf(c, now), p = examPending(daysOf(w, c.id), today).find(x => x.zone === a.zone);
  if (!p || (a.answer === "non" && p.said)) return w;
  let n = setDay(w, c.id, today, d => {
    const r = d.readiness || /** @type {any} */ ({ at: now });
    return { ...d, readiness: { ...r, exams: [...arr(r.exams).filter(e => e && e.zone !== p.zone), { zone: p.zone, answer: a.answer, at: now }] } };
  });
  if (a.answer === "zone") n = addZone(n, { clientId: c.id, zone: p.zone }, now);
  if (a.answer === "non" || !coachName(n)) return n;
  const first = c.firstName || "Ton élève", when = p.date === today ? "plus tôt aujourd'hui" : dayWord(p.date, today), sa = zoneTon(p.zone).replace(/^t/, "s");
  const text = a.answer === "erreur" ? `La douleur forte ${zoneAu(p.zone)} (${p.score}/10) notée ${when} était une erreur, dit ${first}.`
    : `${first} a fait examiner ${sa} après la douleur forte notée ${when} (${p.score}/10)${a.answer === "zone" ? `, et ménage encore cette zone : elle rejoint ses zones à ménager.` : ", et peut reprendre. La première séance ne monte aucune charge sur cette zone."}`;
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text }, now);
});

/**
 * La séance en cours peut-elle être terminée (« faite ») ? Refus net quand rien n'est noté alors qu'il y avait des
 * exercices à noter (`reason: "empty"`) : une séance « faite » mais vide ne compterait pour rien. La vue propose alors
 * « Reprendre » (rien à faire) ou « Abandonner la séance » (`abandonSession` : elle ne compte ni dans l'assiduité, ni dans
 * le tonnage, ni dans les records, et la séance prévue reste à faire). Une séance légère sans exercice à noter (marche,
 * vélo) se termine sans série. `reason: "none"` : aucune séance en cours.
 * @param {World} w @param {string} clientId @param {number} now @param {string} [logId]
 * @returns {{ok:true, why:""} | {ok:false, reason:"none"|"empty", why:string}}
 */
export function canFinishSession(w, clientId, now, logId) {
  const c = clientOf(w, clientId);
  const open = c ? findOpen(w, c, now, logId) : null;
  if (!c || !open) return { ok: false, reason: "none", why: "Aucune séance en cours." };
  if (!setsOf(open.log).length && loggable(w, c.id, open.log)) {
    return { ok: false, reason: "empty", why: "Tu n'as noté aucune série. Reprends la séance pour les noter, ou abandonne-la : elle ne comptera pas." };
  }
  return { ok: true, why: "" };
}

export const finishSession = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  const open = findOpen(w, c, now, a.logId);
  if (!open) return w;
  if (a.rpe !== undefined && a.rpe !== null && !inRange(a.rpe, 1, 10)) return w;
  // Rien de noté alors qu'il y avait des exercices à noter : refus (même monde), voir `canFinishSession` ; sauf une séance
  // d'un jour passé dite faite, sans ses chiffres (`blank`, engine/hier.js).
  if (a.blank !== true && !canFinishSession(w, c.id, now, open.log.id).ok) return w;
  const note = cleanText(a.note, 1000);
  const sets = setsOf(open.log);
  let n = setLog(w, c.id, open.date, open.log.id, l => {
    /** @type {SessionLog} */
    const x = { ...l, status: "faite", endedAt: activityEnd(l, now) }; // oubliée ouverte : finie à sa dernière action
    if (isNum(a.rpe)) x.rpe = Math.round(a.rpe);
    if (note) x.note = note;
    return x;
  });
  n = countSession(n, c.id, open.date, open.log.id, now); // argent : forfait décompté, ou paiement à la séance (C04)
  n = progressionDecisions(n, c.id, open.date, open.log.id, now);
  const min = activeMinutes(open.log, now) || 1; // temps actif : les pauses (plus de 20 min sans rien noter) exclues
  const recs = recordsOfSets(sets); // un par exercice, chacun cité : même source que la carte « Bravo » et la fiche (NC-09)
  // Séries de travail, l'échauffement à part (« 6 séries + échauffement »), comme partout (NE-06).
  const did = setsWords(logSetCounts(w, c.id, open.log), warmWord(open.log));
  const done = did ? `${did} en ${num(min, 0)} min` : `${num(min, 0)} min`;
  // Effort ressenti : ce que l'élève a touché, tel quel (EN-05) : le mot de l'échelle unique (`effortWord`) en
  // Essentiel, le chiffre de 1 à 10 ailleurs.
  const rpe = isNum(a.rpe) ? Math.round(a.rpe) : null;
  const effort = rpe === null ? "" : c.level === "essentiel" ? `, effort ressenti : ${effortWordLow(rpe)}` : `, effort ${rpe}/10`;
  const text = `Séance faite : ${open.log.name}, ${done}${effort}.${recs.length ? ` ${recordsSentence(recs).replace(/\.$/, " !")}` : ""}`;
  const said = talkNow(n, c.id, "eleve", now); // le même instant pour les deux : c'est ce qui les relie (`sessionWords`)
  n = addMessage(n, { clientId: c.id, from: "app", at: said, kind: "evenement", text, ref: { type: "seance", id: open.log.id, label: open.log.name } }, said);
  if (note) n = addMessage(n, { clientId: c.id, from: "eleve", at: said, kind: "texte", text: note, ref: { type: "seance", id: open.log.id, label: open.log.name } }, said);
  return heard(n, c, note, now);
});

/**
 * La séance avait-elle des exercices à noter (blocs gardés selon le mode, exercices retirés exclus) ?
 * @param {World} w @param {string} clientId @param {SessionLog} log
 */
function loggable(w, clientId, log) {
  const session = sessionOfLog(w, clientId, log);
  if (!session) return true;
  const removed = new Set(arr(log.subs).filter(s => s && !s.to).map(s => s.itemId));
  return arr(session.blocks).some(b => b && (log.mode !== "legere" || b.type === "mobilite") && arr(b.items).some(it => it && !removed.has(it.id)));
}

/** Raisons d'un arrêt en route (EQ-13) : le mot transmis au coach. */
export const END_REASONS = Object.freeze({ douleur: "douleur", dur: "trop dur", peur: "peur de mal faire", temps: "plus le temps", autre: "autre raison" });
/** Jours relus pour retrouver une séance restée ouverte (oubliée) et la clore. */
const STALE_DAYS = 7;
/**
 * Séance restée ouverte un jour passé, plus vieille que la reprise possible (EQ-17) : retrouvée seulement par son id,
 * dans les 7 derniers jours. @param {World} w @param {Client} c @param {number} now @param {unknown} logId
 */
function findStale(w, c, now, logId) {
  if (typeof logId !== "string" || !logId) return null;
  const days = daysOf(w, c.id);
  const today = todayOf(c, now);
  for (let i = 0; i <= STALE_DAYS; i++) {
    const date = shift(today, -i);
    const l = logsOf(days[date]).find(x => x.id === logId && x.status === "en_cours");
    if (l) return { date, log: l };
  }
  return null;
}

/**
 * Arrêter la séance en route : `{ clientId, logId?, why?, note? }`. Les séries notées restent (la séance compte si elle en
 * a) ; sans série, elle ne compte pour rien (séance lancée par erreur, ED-20). `why` parmi `END_REASONS` (gardé dans
 * `endReason`, jamais `stopReason`, réservé aux alertes) et `note` (500 caractères) : transmis au coach dans le fil
 * (EQ-13). Avec `logId`, une séance oubliée ouverte (jusqu'à 7 jours) est close de la même façon, à sa dernière action.
 */
export const abandonSession = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  if (a.why !== undefined && a.why !== null && !Object.prototype.hasOwnProperty.call(END_REASONS, a.why)) return w;
  if (a.note !== undefined && a.note !== null && typeof a.note !== "string") return w;
  const open = findOpen(w, c, now, a.logId) || findStale(w, c, now, a.logId);
  if (!open) return w;
  const note = cleanText(a.note, 500);
  const why = typeof a.why === "string" ? /** @type {keyof typeof END_REASONS} */ (a.why) : null;
  let n = setLog(w, c.id, open.date, open.log.id, l => {
    /** @type {SessionLog} */
    const x = { ...l, status: "abandonnee", endedAt: activityEnd(l, now) };
    if (why) x.endReason = why;
    return x;
  });
  n = progressionDecisions(n, c.id, open.date, open.log.id, now); // ce qui a été fait compte pour la suite, et la hausse se dit
  n = heard(n, c, note, now);
  // Séries de travail, l'échauffement à part, comme partout (NE-06).
  const sc = logSetCounts(w, c.id, open.log);
  if (!coachName(n) || (!why && !note)) return n;
  const ref = { type: /** @type {"seance"} */ ("seance"), id: open.log.id, label: open.log.name };
  const word = warmWord(open.log);
  const sets = sc.work ? `${plural(sc.work, "série notée", "séries notées")}` : "aucune série notée";
  const did = sc.warm ? (sc.work ? `${sets} + ${word}` : `${word} ${word === "mobilité" ? "faite" : "fait"}, ${sets}`) : sets;
  const text = `Séance arrêtée en route : ${open.log.name}, ${did}.${why ? ` Raison : ${END_REASONS[why]}.` : ""}`;
  const said = talkNow(n, c.id, "eleve", now);
  n = addMessage(n, { clientId: c.id, from: "app", at: said, kind: "evenement", text, ref }, said);
  if (note) n = addMessage(n, { clientId: c.id, from: "eleve", at: said, kind: "texte", text: note, ref }, said);
  return n;
});

/* ================= Élève : alerte de sécurité (K1) ================= */

/**
 * L'élève signale un signe grave (bouton « J'ai un malaise, prévenir Léa ») : `{ clientId, kind, note?, logId?, id? }`,
 * `kind` parmi `coeur | malaise | respiration | idees_noires | autre | signe` (`signe` : le bouton rouge, sans savoir lequel de
 * ses trois signes, voir `nameAlert`), note de 500 caractères au plus.
 * - Range `{ id, at, kind, note?, logId? }` dans `day.alerts` du jour de l'élève.
 * - Arrête la séance ouverte (`status: "abandonnee"`, `stopReason: kind`), sans remplacement d'exercice ni douleur.
 * - Avec un coach : événement dans le fil (`ref.type: "alerte"`) ; la carte Sécurité et le statut « Sécurité » en
 *   découlent, quel que soit le consentement « forme ». Solo : l'alerte et l'arrêt de la séance seulement.
 */
/**
 * Alerte de sécurité (K1). `source: "texte"` : levée par un signe grave ÉCRIT (fil, bilan, note), retirable par
 * l'élève s'il ne parlait pas de lui ; `quoted: true` : le texte est déjà dans le fil (message de l'élève juste
 * avant) : l'événement ne le recopie pas, l'alerte le garde pour la carte du coach ; `msgId` : ce message.
 */
export const reportAlert = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !isAlertKind(a.kind)) return w;
  if (a.logId !== undefined && a.logId !== null && typeof a.logId !== "string") return w;
  if (a.note !== undefined && a.note !== null && typeof a.note !== "string") return w;
  if (a.source !== undefined && a.source !== null && a.source !== "texte" && a.source !== "bouton") return w;
  if (a.msgId !== undefined && a.msgId !== null && typeof a.msgId !== "string") return w;
  const note = cleanText(a.note, 500), kind = a.source === "texte" ? signOf(a.kind, note) : a.kind; // « mon cœur s'est emballé » : pas « une douleur à la poitrine »
  const today = todayOf(c, now);
  const days = daysOf(w, c.id);
  const open = findOpen(w, c, now); // la séance ouverte, quelle qu'elle soit : c'est elle qu'on arrête
  const known = (/** @type {string} */ id) => [today, shift(today, -1)].some(k => logsOf(days[k]).some(l => l.id === id));
  const logId = open ? open.log.id : typeof a.logId === "string" && known(a.logId) ? a.logId : "";
  const taken = (/** @type {string} */ id) => Object.values(days).some(d => alertsOf(d).some(x => x.id === id));
  const id = newId(a.id, "alert", c.id, now, taken);
  /** @type {import("../lib/types.js").Alert} */
  const alert = { id, at: now, kind };
  if (note) alert.note = note;
  if (logId) alert.logId = logId;
  if (a.source === "texte" || a.source === "bouton") alert.source = a.source;
  // Le message de l'élève qui a levé l'alerte : la carte Sécurité le porte (il ne refait pas une carte « Question »).
  if (typeof a.msgId === "string" && arr(w.messages).some(m => m && m.id === a.msgId && m.clientId === c.id && m.from === "eleve")) alert.msgId = a.msgId;
  let n = setDay(w, c.id, today, d => ({ ...d, alerts: [...alertsOf(d), alert] }));
  if (open) n = setLog(n, c.id, open.date, open.log.id, l => ({ ...l, status: "abandonnee", endedAt: Math.max(now, l.startedAt || now), stopReason: kind }));
  n = heard(n, c, note, now);
  const coach = coachName(n);
  if (!coach) return n;
  const text = alertEventText(kind, !!open, coach, c.firstName || "ton élève", a.quoted === true ? "" : note, !invitedPhone(n));
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ref: { type: "alerte", id, label: ALERT_LABELS[kind] } }, now);
});

/**
 * Lequel des trois signes du bouton rouge (ELV-10) : `{ clientId, id, kind }`, `kind` parmi `malaise | coeur | respiration`, ou
 * `signe` (« Je ne sais pas »). Demandé seulement après l'écran du 15, le jour même ou un jour suivant, et corrigeable. Ne change
 * que les mots : l'alerte, la raison de l'arrêt de la séance et la carte du coach disent le bon signe, et le fil le précise (une
 * seule ligne : une réponse corrigée la réécrit). Même monde : alerte retirée, levée autrement que par le bouton, ou déjà dite ainsi.
 */
export const nameAlert = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || typeof a.id !== "string" || !(a.kind === "signe" || BUTTON_SIGNS.includes(a.kind))) return w;
  const days = daysOf(w, c.id);
  const date = Object.keys(days).find(k => alertsOf(days[k]).some(x => x.id === a.id));
  const al = date ? alertsOf(days[date]).find(x => x.id === a.id) : null;
  if (!date || !al || al.at > now || !nameable(al) || (al.kind === a.kind && isNum(al.namedAt))) return w;
  let n = setDay(w, c.id, date, d => ({ ...d, alerts: alertsOf(d).map(x => (x.id === al.id ? { ...x, kind: a.kind, namedAt: now } : x)) }));
  // La séance arrêtée par cette alerte garde la même raison (elle peut encore reprendre : « J'ai appuyé par erreur »).
  const held = Object.keys(days).find(k => logsOf(days[k]).some(l => l.id === al.logId && l.stopReason === al.kind));
  if (held && al.logId) n = setLog(n, c.id, held, al.logId, l => ({ ...l, stopReason: a.kind }));
  if (!coachName(n)) return n;
  const text = namedEventText(a.kind, c.firstName || "Ton élève"), id = `${al.id}-lequel`, label = ALERT_LABELS[/** @type {import("./alerts.js").AlertKind} */ (a.kind)];
  if (arr(n.messages).some(m => m && m.id === id)) return { ...n, messages: arr(n.messages).map(m => (m && m.id === id ? { ...m, text, ref: { type: "alerte", id: al.id, label } } : m)) };
  return addMessage(n, { id, clientId: c.id, from: "app", at: now, kind: "evenement", text, ref: { type: "alerte", id: al.id, label } }, now);
});

/**
 * L'élève retire une alerte d'aujourd'hui : elle ne bloque plus la journée, sa carte Sécurité s'efface et elle ne
 * demande plus de feu vert (`clearanceWait`) ; l'alerte reste datée dans l'historique (`withdrawnAt`) et le fil garde
 * l'événement de l'alerte et celui du retrait. Deux cas, le même retrait :
 * - alerte ÉCRITE (« ce n'était pas un signe grave chez moi », `withdrawable`) : son message reste dans le fil ;
 * - bouton d'urgence touché par erreur (`mistake: true`, depuis l'écran d'urgence seulement, `pressedByMistake`) : la
 *   séance que l'alerte venait d'arrêter reprend telle qu'elle était (séries gardées, rien de réécrit).
 * Jamais les idées noires, ni une alerte d'un autre jour.
 */
export const withdrawAlert = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || typeof a.id !== "string") return w;
  const today = todayOf(c, now);
  const al = alertsOf(daysOf(w, c.id)[today]).find(x => x.id === a.id);
  const mistake = a.mistake === true;
  if (!al || al.at > now || !(mistake ? pressedByMistake(al) : withdrawable(al))) return w;
  let n = setDay(w, c.id, today, d => ({ ...d, alerts: alertsOf(d).map(x => (x.id === al.id ? { ...x, withdrawnAt: now } : x)) }));
  // Bouton touché par erreur en pleine séance : la séance arrêtée par CETTE alerte reprend, si aucune autre n'est ouverte.
  let resumed = false;
  if (mistake && al.logId && !findOpen(n, c, now)) {
    const days = daysOf(n, c.id);
    const date = [today, shift(today, -1)].find(k => logsOf(days[k]).some(l => l.id === al.logId));
    const log = date ? logsOf(days[date]).find(l => l.id === al.logId) : null;
    if (date && log && log.status === "abandonnee" && log.stopReason === al.kind && log.endedAt === Math.max(al.at, log.startedAt || al.at) && now - (log.startedAt || 0) < LIVE_MS) {
      n = setLog(n, c.id, date, log.id, l => { const { endedAt, stopReason, ...rest } = l; return { ...rest, status: "en_cours" }; });
      resumed = true;
    }
  }
  if (!coachName(n)) return n;
  const text = mistake ? mistakeEventText(c.firstName || "ton élève", resumed) : withdrawEventText(c.firstName || "ton élève");
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ref: { type: "alerte", id: al.id, label: ALERT_LABELS[al.kind] } }, now);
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
  // Une heure de yoga n'est pas « 1 série » : une seule série chronométrée ou mesurée dit sa durée, sa distance.
  const one = sets.length === 1 && !sets[0].reps ? [sets[0].m && fmtDist(sets[0].m), sets[0].sec && fmtSec(sets[0].sec)].filter(Boolean).join(" en ") : "";
  const text = `Hors programme${when} : ${name}, ${one || plural(sets.length, "série")}.`;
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

/** Ce que vaut la lecture d'un repas ; « etiquette » : les chiffres du paquet, pas une estimation. */
const SURE = ["haute", "moyenne", "basse", "etiquette"];
/** « un kebab » : « Un kebab ». @param {string} s */
const big = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const logMeal = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 7);
  if (!c || !date) return w;
  const text = cleanText(a.text, 1000);
  let label = clean(a.label, 160), kcal = a.kcal, protein = a.protein;
  let carbs = a.carbs, fat = a.fat;
  if (kcal !== undefined && !inRange(kcal, 0, MEAL_MAX)) return w;
  if ([protein, carbs, fat].some(v => v !== undefined && !inRange(v, 0, 1000))) return w;
  // Ses aliments sont connus (photo, journée type, repas refait) : les totaux en viennent, jamais d'ailleurs.
  // Au-delà de `MEAL_MAX` (« 10 pizzas »), le repas garde ses mots, sans aliments ni chiffres.
  const listed = cleanFoods(a.foods), foods = sumFoods(listed).kcal <= MEAL_MAX ? listed : [], wait = a.wait === true && typeof a.blobId === "string";
  if (foods.length) ({ kcal, protein, carbs, fat } = sumFoods(foods));
  else if (listed.length) kcal = protein = carbs = fat = undefined;
  else if (kcal === undefined && text && !wait) {
    // Chiffres estimés depuis le texte ; le libellé reste les mots de l'élève (« pizza entière », pas « 1 pizza », EQ-24).
    // Aucun repas ne dépasse `MEAL_MAX` : des mots mal lus gardent leur texte, jamais une énergie absurde (VE-11).
    const p = parseMeal(apostrophes(text));
    if (p && p.kcal <= MEAL_MAX) { kcal = p.kcal; protein = Math.min(1000, p.protein); carbs = p.carbs; fat = p.fat; }
  }
  if (!label) label = big(clean(text, 160)) || (foods.length ? labelOf(foods) : wait ? "Photo à lire" : "");
  // Rien qui ressemble à un repas (« 1 », « zzzzzz ») : refusé (même verdict que mealCheck, sans chercher d'aliment).
  if (!label || mealEmpty(label)) return w;
  const meals = arr((daysOf(w, c.id)[date] || {}).meals);
  const id = newId(a.id, "meal", c.id, now, x => meals.some(m => m && m.id === x));
  /** @type {import("../lib/types.js").Meal} */
  const meal = { id, at: stamp(c, date, now), label, by: a.by === "ia" ? "ia" : "eleve" };
  if (isNum(kcal)) meal.kcal = Math.round(kcal);
  if (isNum(protein)) meal.protein = Math.round(protein);
  if (isNum(carbs)) meal.carbs = Math.round(carbs);
  if (isNum(fat)) meal.fat = Math.round(fat);
  if (foods.length) meal.foods = foods;
  if (text && big(text) !== label) meal.text = text;
  if (typeof a.blobId === "string" && a.blobId) meal.blobId = a.blobId;
  if (wait) meal.wait = true;
  if (foods.length && SURE.includes(a.sure)) meal.sure = a.sure;
  if (typeof a.planId === "string" && a.planId) { meal.planId = a.planId; if (a.other === true) meal.other = true; }
  // Le moment dit à part (« ce midi, comme hier » dicté le soir) : gardé quand l'heure et les mots diraient autre chose. À la place du déjeuner prévu, c'est le déjeuner.
  const slot = meal.planId && c.mealPlan ? [...arr(c.mealPlan.meals), ...arr(c.mealPlan.rest)].find(p => p && p.id === meal.planId) : null, when = a.moment || (slot && slot.moment);
  if (Object.prototype.hasOwnProperty.call(MEAL_MOMENTS, when) && mealMoment(meal, tzOf(c)) !== when) meal.moment = when;
  return setDay(w, c.id, date, d => ({ ...d, meals: [...arr(d.meals), meal] }));
});

/** @type {Record<string, string>} */
const MEAL_NAMES = { matin: "Petit-déjeuner", midi: "Déjeuner", gouter: "Goûter", soir: "Dîner" };
/**
 * Corrige un repas : `{ clientId, date?, mealId, foods?, label?, moment?, sure?, text?, planId?: string|null }`. Les totaux suivent ses aliments ; une photo qui
 * attendait d'être lue ne l'attend plus. Un repas dont on retire tous les aliments garde ses mots, sans chiffre.
 */
export const editMeal = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 7);
  if (!c || !date || !arr((daysOf(w, c.id)[date] || {}).meals).some(m => m && m.id === a.mealId)) return w;
  return setDay(w, c.id, date, d => ({ ...d, meals: arr(d.meals).map(m => {
    if (!m || m.id !== a.mealId) return m;
    /** @type {any} */
    let n = { ...m };
    if (Array.isArray(a.foods)) {
      const foods = cleanFoods(a.foods), { kcal, protein, carbs, fat, foods: _f, wait: _w, sure: _s, ...rest } = n;
      n = foods.length ? { ...rest, ...sumFoods(foods), foods, ...(SURE.includes(a.sure) ? { sure: a.sure } : {}) } : rest;
    }
    const label = clean(a.label, 160), text = cleanText(a.text, 1000);
    if (label && !mealEmpty(label)) n.label = label;
    if (text) n.text = text;
    const said = (/** @type {any} */ add) => { const { planId: _p, other: _o, plus: _x, ...rest } = n; n = { ...rest, ...add }; };
    if (Object.prototype.hasOwnProperty.call(MEAL_MOMENTS, a.moment) && mealMoment(n, tzOf(c)) !== a.moment) {
      // Ses mots disaient un autre moment (« Midi : riz ») : ils passeraient devant, et le choix ne se verrait pas.
      n = { ...n, moment: a.moment, label: noMoment(n.label) || (n.foods && n.foods.length ? labelOf(n.foods) : MEAL_NAMES[a.moment]), ...(n.text ? { text: noMoment(n.text) || n.label } : {}) };
      if (n.other) said({}); // changé de moment : il ne remplace plus le même repas prévu
    }
    // À la place d'un repas de la journée type, ou en plus (`null`).
    if (a.planId === null) said({ plus: true });
    else if (typeof a.planId === "string" && a.planId) said({ planId: a.planId, other: true });
    return JSON.stringify(n) === JSON.stringify(m) ? m : n;
  }) }));
});

/**
 * Le coach félicite pour un repas : `{ clientId, date, mealId, text, said? }`. Une fois par repas ; ses mots partent dans le fil (`said` : les mêmes,
 * avec le repas cité), et le repas garde la marque.
 */
export const cheerMeal = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId), text = clean(a.text, 200), said = clean(a.said, 400) || text;
  const meal = c && isKey(a.date) ? arr((daysOf(w, c.id)[a.date] || {}).meals).find(m => m && m.id === a.mealId) : null;
  if (!c || !w.coach || !meal || meal.cheer || !text) return w;
  const n = setDay(w, c.id, a.date, d => ({ ...d, meals: arr(d.meals).map(m => (m && m.id === a.mealId ? { ...m, cheer: { at: now, text } } : m)) }));
  return addMessage(n, { clientId: c.id, from: "coach", at: now, kind: "texte", text: said }, now);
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

/**
 * Ce que l'élève note de son cycle pour un jour : `{ clientId, date?, flow?, feel?: 1|2|3, signs?: CycleSign[], at? }`. Ce qui n'est pas dit
 * reste comme il était ; `null` (ou `signs: []`) l'enlève. Aujourd'hui, la séance suit tout de suite (`easeFor`) : celle qui attend se
 * construit avec, celle qui est ouverte allège ce qui reste (`easeOpen`, `at` : l'exercice en cours).
 */
export const logCycle = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, 40);
  if (!c || !date || !c.cycle || !c.cycle.enabled) return w;
  const said = [a.flow, a.feel, a.signs].filter(x => x !== undefined);
  if (!said.length || (a.flow !== undefined && a.flow !== null && !["aucun", "leger", "moyen", "abondant"].includes(a.flow))
    || (a.feel !== undefined && a.feel !== null && !intIn(a.feel, 1, 3)) || (a.signs !== undefined && a.signs !== null && !(Array.isArray(a.signs) && a.signs.every(isSign)))) return w;
  const was = (daysOf(w, c.id)[date] || {}).cycle || {};
  /** @type {NonNullable<Day["cycle"]>} */
  const cy = {}, flow = a.flow === undefined ? was.flow : a.flow, feel = a.feel === undefined ? was.feel : a.feel, signs = signsOf({ signs: a.signs === undefined ? was.signs : a.signs });
  if (flow) cy.flow = flow;
  if (feel) cy.feel = feel;
  if (signs.length) cy.signs = signs;
  if (cy.flow === was.flow && cy.feel === was.feel && signs.join() === signsOf(was).join()) return w; // rien de neuf : même monde
  const n = setDay(w, c.id, date, d => { const { cycle, ...rest } = d; return Object.keys(cy).length ? { ...rest, cycle: cy } : rest; });
  const open = findOpen(n, c, now);
  return open && open.date === date ? easeOpen(n, w, c, open, now, a.at) : n;
});

/**
 * Réglages du suivi du cycle : `{ clientId, enabled?, regular?: boolean|'nsp', share?: 'rien'|'phase'|'ressenti', showOnHome?, adapt? }`.
 * `regular: 'nsp'` (« Je ne sais pas », ED-32) : pas d'estimation de date, comme « non », et la réponse reste « je ne
 * sais pas » (`unsure`) au lieu de devenir « non » ; oui ou non l'efface.
 * `showOnHome` (défaut false) : sa ligne sur l'accueil de l'élève. `share` : ce que lit son coach (engine/cycle.js). `adapt` (défaut
 * true) : ce qui est noté adapte la séance du jour. Rien ne change : même monde.
 */
export const setCycleSettings = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  const cur = c.cycle || { enabled: false, regular: true, share: /** @type {'rien'|'phase'} */ ("rien") };
  /** @type {NonNullable<Client["cycle"]>} */
  const next = { ...cur };
  if (a.enabled !== undefined) { if (typeof a.enabled !== "boolean") return w; next.enabled = a.enabled; }
  if (a.regular !== undefined) {
    if (a.regular === "nsp") { next.regular = false; next.unsure = true; }
    else if (typeof a.regular === "boolean") { next.regular = a.regular; delete next.unsure; }
    else return w;
  }
  if (a.share !== undefined) { if (!["rien", "phase", "ressenti"].includes(a.share)) return w; next.share = a.share; }
  if (a.adapt !== undefined) { if (typeof a.adapt !== "boolean") return w; if (a.adapt) delete next.adapt; else next.adapt = false; }
  if (a.showOnHome !== undefined) { if (typeof a.showOnHome !== "boolean") return w; next.showOnHome = a.showOnHome; }
  if (!next.enabled) next.share = "rien";
  const same = c.cycle && Object.keys({ ...cur, ...next }).every(k => /** @type {any} */ (cur)[k] === /** @type {any} */ (next)[k]);
  if (same && c.consent && c.consent.cycle === next.share) return w;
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

export const sendMessage = cmd((w, a, clock) => {
  const c = clientOf(w, a.clientId);
  if (!c || (a.from !== "coach" && a.from !== "eleve") || !["texte", "vocal", "photo"].includes(a.kind)) return w;
  const now = a.opens === true ? clock : talkNow(w, c.id, a.from, clock); // `opens` : le mot d'accueil du coach, daté exprès d'avant tout le fil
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
  // Relance, félicitations proposées par la file : le message part, mais une question de l'élève reste ouverte.
  if (a.from === "coach" && (a.card === "relance" || a.card === "felicitations")) m.card = a.card;
  const n = addMessage(w, m, now);
  // Grossesse ou accouchement récent dit dans un message : prudence sur les calories tout de suite (care.js, VE-07).
  // « Je ne mange presque plus rien » : une baisse déjà proposée au coach n'a plus de sens (food-talk.js).
  if (a.from !== "eleve" || !text) return n;
  const heardIt = noteSaid(n, { clientId: c.id, text }, now);
  return saysUnderEats(c, text) ? pruneProposals(heardIt, now, c.id) : careChanged(heardIt, n, c.id, now);
});
/** Une raison santé vient d'apparaître : les propositions qui n'ont plus de sens tombent. @param {World} n @param {World} was @param {string} id @param {number} now */
const careChanged = (n, was, id, now) => (n === was ? n : pruneProposals(n, now, id));
/**
 * Ce que l'élève écrit ailleurs que dans le fil : la note d'une séance, d'un arrêt en route, d'une douleur, d'un signe grave. Une
 * grossesse, un accouchement récent y commencent la même prudence que dits dans un message (VE-07). `priv` : aucun coach ne le lit.
 * @param {World} n @param {Client} c @param {unknown} text @param {number} now @param {boolean} [priv] @returns {World}
 */
export const heard = (n, c, text, now, priv = !n.coach) => (text ? careChanged(noteSaid(n, { clientId: c.id, text, priv }, now), n, c.id, now) : n);
/**
 * La note d'une douleur : le coach la lit s'il voit la forme du jour, ou si elle est partie dans le fil avec la douleur ; sinon elle
 * reste entre l'élève et l'app. @param {World} n le monde une fois la douleur notée @param {Client} c @param {{ note?: string }[]} said @param {number} now @returns {World}
 */
export function heardPain(n, c, said, now) {
  const notes = said.map(s => s.note || "").filter(Boolean);
  if (!notes.length) return n;
  const told = coachSees(c, "forme") || arr(n.messages).some(m => m && m.clientId === c.id && m.from === "app" && m.at === now && notes.some(x => String(m.text).includes(x)));
  return heard(n, c, notes.join(" . "), now, !n.coach || !told);
}

/**
 * Envoi groupé du coach (K3) : un message texte par élève actif, marqué `broadcast: true` (il ne vaut pas réponse à
 * une question en attente). `{ clientIds: string[] (1 à 200), text (1 à 2000 caractères) }`. Élèves inconnus, en pause
 * ou terminés : ignorés. Aucun destinataire actif, liste ou texte hors limites : même monde.
 */
export const broadcast = cmd((w, a, clock) => {
  if (!w.coach || !Array.isArray(a.clientIds) || !a.clientIds.length || a.clientIds.length > 200 || typeof a.text !== "string") return w;
  const text = cleanText(a.text, 4000);
  if (!text || text.length > 2000) return w;
  const now = a.clientIds.reduce((/** @type {number} */ t, /** @type {string} */ id) => talkNow(w, id, "coach", t), clock); // la même heure partout : « Retirer partout » les retrouve ainsi
  let n = w;
  const seen = new Set();
  for (const id of a.clientIds) {
    if (typeof id !== "string" || seen.has(id)) continue;
    seen.add(id);
    const c = clientOf(n, id);
    if (!c || (c.status && c.status !== "actif")) continue;
    n = addMessage(n, { clientId: c.id, from: "coach", at: now, kind: "texte", text, broadcast: true }, now);
  }
  return n;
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

/** Messages de l'autre, lus : `{ clientId, by, refId? }` ; `refId` : seulement ceux de ce sujet (la réponse lue sur la page du bilan). */
export const markSeen = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || (a.by !== "coach" && a.by !== "eleve")) return w;
  const other = a.by === "coach" ? "eleve" : "coach";
  let hit = false;
  const messages = arr(w.messages).map(m => {
    if (!m || m.clientId !== c.id || m.from !== other || m.seenAt || !written(m.at, now) || (typeof a.refId === "string" && !(m.ref && m.ref.id === a.refId))) return m;
    hit = true;
    return { ...m, seenAt: Math.max(now, m.at) }; // jamais « Vu · 9 h 30 » sous un message de 9 h 50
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
  if (!checkinOpen(c, week)) return w; // pas de semaine d'avant l'arrivée ; premier bilan après au moins 6 jours de suivi
  // Semaine entière en pause (pause.js) : rien n'était prévu, pas de bilan.
  const spans = pausesOf(c, daysOf(w, c.id), today);
  if (spans.length && [0, 1, 2, 3, 4, 5, 6].every(i => offIn(spans, shift(week, i)))) return w;
  const id = checkinId(c.id, week);
  if (arr(w.checkins).some(x => x && x.id === id)) return w;
  if (!weekArg && gap(cur.due, today) > 6) return w;
  // Les propositions encore ouvertes laissent la place au calcul de cette semaine (C09) : jamais une vieille qui bloque la
  // bonne. Un bilan rempli en retard (semaine d'avant) ne refait pas la proposition d'aujourd'hui.
  const latest = week >= cur.week;
  let n = latest ? supersede(w, c.id) : w;
  const wc = weeklyCheckin(c, program, daysOf(w, c.id), week, rulesOf(w, c.id), now, { decisions: n.decisions, talk: foodTalk(w, c, now) });
  const ids = [];
  for (const p of latest ? wc.proposals : []) {
    n = proposalDecision(n, c.id, p, week, now);
    ids.push(`dec_${c.id}_${p.kind}_${week}`);
  }
  /** @type {Checkin} */
  const chk = { id, clientId: c.id, week, metrics: wc.metrics, summary: wc.summary, proposals: ids, status: "a_valider" };
  if (wc.notes.length) chk.notes = wc.notes;
  if (wc.care) chk.care = wc.care;
  if (wc.alerts.length) chk.alerts = wc.alerts;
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
  const was = arr(n.checkins).find(x => x && x.id === id);
  if (!was || was.status === "valide") return w;
  // Bilan archivé sans réponse, puis envoyé (ou complété) par l'élève : il redevient à valider.
  const { archivedAt, ...chk } = was;
  chk.status = "a_valider";
  if (win || hard) n = careChanged(noteSaid(n, { clientId: c.id, text: `${win} . ${hard}` }, now), n, c.id, now);
  // « Je saute des repas » : la baisse de calories proposée avec ce bilan tombe tout de suite (food-talk.js).
  const send = (/** @type {World} */ x, /** @type {Checkin} */ k) => { const y = upsertCheckin(x, k); return saysUnderEats(c, hard) || saysUnderEats(c, win) ? pruneProposals(y, now, c.id) : y; };
  if (!existed) return send(n, /** @type {Checkin} */ ({ ...chk, answers, submittedAt: now })); // chiffres de l'instant
  const program = programFor(n, c.id);
  const wc = weeklyCheckin(c, program, daysOf(n, c.id), week, rulesOf(n, c.id), now, { decisions: n.decisions, talk: foodTalk(n, c, now) });
  // Réponses modifiées : l'heure du premier envoi reste, la promesse de réponse se compte depuis elle (engine/reply.js, C16).
  const sentAt = was.status === "a_valider" && was.answers && isNum(was.submittedAt) ? was.submittedAt : now;
  return send(n, /** @type {Checkin} */ ({ ...chk, answers, metrics: wc.metrics, summary: wc.summary, ...(wc.notes.length ? { notes: wc.notes } : {}), submittedAt: sentAt }));
});

export const validateCheckin = cmd((w, a, clock) => {
  const chk = arr(w.checkins).find(x => x && x.id === a.checkinId);
  if (!chk || chk.status !== "a_valider") return w;
  const now = a.reply ? talkNow(w, chk.clientId, "coach", clock) : clock;
  /** @type {Checkin["reply"]|undefined} */
  let reply;
  if (a.reply !== undefined && a.reply !== null) {
    const r = a.reply;
    if (r.kind === "texte") { const t = cleanText(r.text, 4000); if (!t) return w; reply = { kind: "texte", text: t }; }
    else if (r.kind === "vocal") { if (typeof r.blobId !== "string" || !inRange(r.sec, 1, 120)) return w; reply = { kind: "vocal", blobId: r.blobId, sec: Math.round(r.sec) }; }
    else return w;
  }
  // Chiffres figés à la validation, recalculés sur les saisies du moment : ceux que le coach a sous les yeux.
  /** @type {Checkin} */
  const next = { ...freshCheckin(w, chk, now), status: "valide", validatedAt: now };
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

/**
 * Bilans rangés sans réponse : `{ checkinIds }`. Archiver n'est ni lire, ni valider (C16) : `status: "archive"`, daté
 * (`archivedAt`), chiffres figés comme à la validation. L'élève ne lit jamais « a validé ton bilan », et aucune minute n'est
 * comptée comme gagnée (autopilot.js). Un bilan déjà validé, archivé ou inconnu ne bouge pas.
 */
export const archiveCheckins = cmd((w, a, now) => {
  const ids = new Set(Array.isArray(a.checkinIds) ? a.checkinIds : []);
  const pick = (/** @type {Checkin} */ k) => !!k && ids.has(k.id) && k.status === "a_valider";
  if (!arr(w.checkins).some(pick)) return w;
  return { ...w, checkins: w.checkins.map(k => (pick(k) ? { ...freshCheckin(w, k, now), status: /** @type {const} */ ("archive"), archivedAt: now } : k)) };
});

/* ================= Consentement, santé ================= */

/**
 * Partage d'un domaine : `{ clientId, scope: 'forme'|'corps'|'nutrition'|'photos', value: bool, past?: 'tout' }` ; cycle :
 * `value` « rien » ou « phase ». Couper retire tout de suite ce que le coach en voyait, propositions comprises (VE-10).
 * Redonner ne montre que la suite ; `past: "tout"` montre aussi ce qui a été noté sans partage (l'écran le demande, avec
 * le nombre de saisies : `privateCount`). Voir engine/shared.js. `said: true` avec `value: false` : « Garder pour moi », la question
 * ne revient pas (`shareOpen`).
 */
export const setConsent = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c) return w;
  if (a.scope === "cycle") {
    if (!["rien", "phase", "ressenti"].includes(a.value)) return w;
    return setClient(w, c.id, x => ({ ...x, consent: { ...x.consent, cycle: a.value, grantedAt: now }, cycle: x.cycle ? { ...x.cycle, share: a.value } : x.cycle }));
  }
  if (!SHARE_SCOPES.includes(a.scope) || typeof a.value !== "boolean") return w;
  const same = !!c.consent && /** @type {any} */ (c.consent)[a.scope] === a.value;
  if (same && !a.value && a.said === true) return shareOpen(c, a.scope) ? setClient(w, c.id, x => ({ ...x, consent: { ...x.consent, said: { ...x.consent.said, [a.scope]: now } } })) : w;
  const days = daysOf(w, c.id), hidden = a.value ? privateCount(c, days, a.scope, now) + (a.scope === "nutrition" ? privateHabits(c, days, now) : a.scope === "corps" ? privateMeasures(c, days, now) : 0) : 0;
  // Déjà partagé : seulement pour montrer aussi une période restée privée.
  if (same && !(hidden && a.past === "tout")) return w;
  return pruneProposals(setClient(w, c.id, x => ({ ...x, consent: shareScope(x.consent, a.scope, a.value, now, { past: a.past, hidden }) })), now, c.id);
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

/**
 * Questionnaire santé : `{ clientId, answers: {id: bool} (les 7), unsure?: string[], whereUnsure?: boolean }`.
 * `unsure` : questions répondues « je ne sais pas », enregistrées « oui » (une question à « non » ou inconnue y est
 * ignorée). `whereUnsure` : « je ne sais pas où » sous les os et articulations (gardé tel quel s'il n'est pas donné ;
 * seulement avec un « oui » à cette question). Le feu vert d'un médecin déjà déclaré garde sa date (il couvre les signes
 * graves signalés avant lui) et les questions qu'il couvrait et qui restent à « oui » ; un nouveau « oui » le redemande.
 * « J'en ai parlé » (`talked`) suit la même règle.
 * `words?: {id: texte}` : ce que l'élève précise sous ses « oui » (gardé tel quel s'il n'est pas donné).
 */
export const answerHealth = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !a.answers || typeof a.answers !== "object") return w;
  if (a.unsure !== undefined && !Array.isArray(a.unsure)) return w;
  if (a.whereUnsure !== undefined && typeof a.whereUnsure !== "boolean") return w;
  /** @type {Record<string, boolean>} */
  const answers = {};
  for (const id of HEALTH_IDS) { if (typeof a.answers[id] !== "boolean") return w; answers[id] = a.answers[id]; }
  const unsure = HEALTH_IDS.filter(id => answers[id] === true && (a.unsure || []).includes(id));
  const flagged = isFlagged(answers);
  // Le questionnaire fait foi : un mot écrit avant (`health.said`) n'est pas repris, sauf que l'enfant est né. Les propositions qu'une réponse rend
  // fausses (grossesse, feu vert attendu) tombent tout de suite.
  return pruneProposals(setClient(w, c.id, x => {
    const zones = x.health && Array.isArray(x.health.zones) ? x.health.zones : [];
    /** @type {import("../lib/types.js").Health} */
    const h = { answers, date: todayOf(x, now), flagged, zones };
    if (unsure.length) h.unsure = unsure;
    if (answers.grossesse === true && x.health && x.health.said && x.health.said.born) h.said = { at: x.health.said.at, born: true };
    // Le coach a déjà vu ces réponses : son « avis médical vu » reste, sauf si un nouveau « oui », ou une nouvelle précision, apparaît.
    const before = x.health && x.health.answers ? x.health.answers : {}, told = (x.health && x.health.words) || {};
    const words = healthWords(a.words === undefined ? told : a.words, formOf(h));
    if (Object.keys(words).length) h.words = words;
    const fresh = HEALTH_IDS.some(id => (answers[id] === true && before[id] !== true) || (!!words[id] && words[id] !== told[id]));
    if (x.health && x.health.coachAck && !fresh) h.coachAck = x.health.coachAck;
    if (x.health && x.health.date && (fresh || x.health.newsAt)) h.newsAt = fresh ? now : x.health.newsAt;
    // « Je ne sais pas où » : seulement sous un « oui » aux os et articulations.
    const where = a.whereUnsure === undefined ? !!(x.health && x.health.whereUnsure) : a.whereUnsure;
    if (where && answers.os_articulations === true) h.whereUnsure = true;
    // Grossesse, « je ne sais pas où » : depuis quand c'est dit (une charge que le coach règle ensuite est la sienne, `careSince`).
    const care = pregnancyCare(x), nsp = jointWhere(h) === "nsp", more = (answers.grossesse === true && !(care && !care.priv)) || (nsp && jointWhere(x.health) !== "nsp");
    if (answers.grossesse === true || nsp) h.careAt = more ? now : Math.min(now, careSince(x) ?? now);
    // Feu vert et « J'en ai parlé » déjà donnés : leur date reste ; ils couvrent encore les « oui » d'avant qui restent.
    const still = new Set([...clearanceIds(h), ...talkIds(h)]);
    const was = x.health && x.health.cleared;
    if (was && isNum(was.at)) h.cleared = { at: was.at, by: was.by, ids: arr(was.ids).filter(id => still.has(id)), ...(was.before ? { before: was.before } : {}) };
    const said = x.health && x.health.talked;
    if (said && isNum(said.at)) { const ids = arr(said.ids).filter(id => still.has(id)); if (ids.length) h.talked = { at: said.at, ids }; }
    // Grossesse déjà au questionnaire, exercices choisis par le coach : il garde la main.
    if (x.health && isNum(x.health.coachPlan) && answers.grossesse === true && before.grossesse === true) h.coachPlan = x.health.coachPlan;
    return { ...x, health: h };
  }), now, c.id);
});

export const ackHealth = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !c.health || !c.health.flagged || c.health.coachAck) return w;
  return setClient(w, c.id, x => ({ ...x, health: { ...x.health, coachAck: now } }));
});

/**
 * Événement du fil : feu vert d'un médecin déclaré par l'élève, ou noté par le coach. `tomorrow` : déclaré le jour
 * d'un signe grave (la journée reste au repos) : séances normales à partir de demain. `care` : les séances reprennent sans
 * redevenir tout à fait normales (grossesse, ELV-06) : l'événement ne le promet pas, et n'en dit pas la raison.
 * @param {'eleve'|'coach'} by @param {string} first @param {string} coach @param {boolean} [tomorrow] @param {boolean} [care]
 */
export const clearanceEventText = (by, first, coach, tomorrow = false, care = false) => {
  const when = `${care ? "les séances reprennent" : "séances normales"} à partir de ${tomorrow ? "demain" : "maintenant"}`;
  return by === "coach"
    ? `Feu vert médical ${deNom(first)} noté par ${coach} : ${when}.`
    : `${first} a eu le feu vert d'un médecin : ${when}.`;
};

/** Aujourd'hui, la journée est-elle au repos après un signe grave (alerte physique active) ? @param {World} w @param {Client} c @param {number} now */
export const stoppedToday = (w, c, now) => activeAlertsOf(daysOf(w, c.id)[todayOf(c, now)]).some(x => physicalAlert(x.kind));

/**
 * Feu vert d'un médecin (`clearanceWait` : questions du feu vert à « oui », ou signe grave signalé depuis le dernier
 * feu vert) : `{ clientId, by: 'eleve'|'coach' }`. Daté (il couvre les signes graves signalés avant lui), avec les
 * questions qu'il couvre (celles du feu vert, et « en parler avant » : un médecin a été vu) ; les séances redeviennent
 * normales (le jour d'un signe grave, à partir de demain : la journée reste au repos). Avec un coach : événement dans
 * le fil. Rien n'attend de feu vert : même monde.
 */
export const clearHealth = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || (a.by !== "eleve" && a.by !== "coach") || !clearanceWait(c, daysOf(w, c.id))) return w;
  if (a.by === "coach" && !w.coach) return w;
  const ids = [...clearanceIds(c.health), ...talkCovered(c, a.by)];
  /** @type {import("../lib/types.js").Health} */
  const base = c.health || { answers: {}, date: "", flagged: false, zones: [] };
  // Celui d'avant est gardé : repris, le nouveau lui rend la main (`unclearHealth`).
  const last = c.health && c.health.cleared, before = last && isNum(last.at) ? { at: last.at, by: last.by, ids: arr(last.ids) } : null;
  const n = setClient(w, c.id, x => ({ ...x, health: { ...(x.health || base), cleared: { at: now, by: a.by, ids, ...(before ? { before } : {}) } } }));
  const coach = coachName(n);
  if (!coach) return n;
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: clearanceEventText(a.by, c.firstName || "Ton élève", coach, stoppedToday(n, c, now), !!pregnancyCare(c)) }, now);
});

/**
 * Feu vert repris (ELV-07) : déclaré par erreur, ou sans avoir vu de médecin. `{ clientId, by: 'eleve'|'coach' }`. Les séances redeviennent
 * douces, comme avant lui ; un feu vert plus ancien garde ce qu'il couvrait. Avec un coach : événement dans le fil. Rien n'attendrait de
 * feu vert sans lui (alerte retirée, réponses changées) : même monde.
 */
export const unclearHealth = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId), was = c && c.health && c.health.cleared;
  if (!c || !was || (a.by !== "eleve" && a.by !== "coach") || (a.by === "coach" && !w.coach)) return w;
  const n = setClient(w, c.id, x => { const { cleared, ...h } = /** @type {import("../lib/types.js").Health} */ (x.health); return { ...x, health: { ...h, ...(was.before ? { cleared: was.before } : {}) } }; });
  if (!clearanceWait(/** @type {Client} */ (clientOf(n, c.id)), daysOf(n, c.id))) return w;
  const coach = coachName(n), first = c.firstName || "Ton élève";
  if (!coach) return n;
  const text = a.by === "coach" ? `Feu vert médical ${deNom(first)} retiré par ${coach} : séances douces en attendant l'avis d'un médecin.`
    : `${first} n'a pas encore vu de médecin : séances douces en attendant.`;
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text }, now);
});

/** Événement du fil : l'élève dit en avoir parlé à un professionnel de santé. @param {string} first */
export const talkEventText = first => `${first} dit en avoir parlé à un professionnel de santé (questionnaire santé).`;

/**
 * « J'en ai parlé » (EN-09) : l'élève dit avoir parlé à un professionnel de santé de ce que le questionnaire demande
 * d'aborder d'abord (grossesse, autre raison : `talkPending`) : `{ clientId, by?: 'coach' }`. Son coach peut le noter pour
 * lui, comme un feu vert. Daté, avec les questions qu'il couvre ; les séances ne sont plus seulement marche et mobilité
 * (ELV-06), et le rappel s'efface. Ne couvre jamais le feu vert d'un médecin. Avec un coach : événement dans le fil (rien
 * d'une grossesse dite dans un échange privé : le coach n'en sait rien). Rien à couvrir : même monde.
 */
export const talkHealth = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !c.health || (a.by !== undefined && a.by !== "coach" && a.by !== "eleve") || !talkPending(c.health).length) return w;
  const coach = coachName(w), hush = careHushed(c), first = c.firstName || "Ton élève";
  if (a.by === "coach" && (!coach || hush)) return w;
  const said = c.health.talked;
  const ids = [...new Set([...(said ? arr(said.ids) : []), ...talkCovered(c, a.by)])];
  const n = setClient(w, c.id, x => ({ ...x, health: { ...x.health, talked: { at: now, ids } } }));
  if (!coach || hush) return n;
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: a.by === "coach" ? talkNotedText(first, coach) : talkEventText(first) }, now);
});

export const addZone = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !isCareZone(a.zone)) return w;
  const zones = (c.health && Array.isArray(c.health.zones)) ? c.health.zones : [];
  if (zones.some(z => z && z.zone === a.zone)) return w;
  const z = { zone: a.zone, since: todayOf(c, now) };
  const note = clean(a.note, 200);
  if (note) z.note = note;
  // Une zone choisie répond à « Où ? » : plus de « je ne sais pas où » (NC-02).
  return setClient(w, c.id, x => { const { whereUnsure, ...h } = x.health || { answers: {}, date: "", flagged: false, zones: [] }; return { ...x, health: { ...h, zones: [...zones, z] } }; });
});

export const removeZone = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  if (!c || !c.health || !Array.isArray(c.health.zones) || !c.health.zones.some(z => z && z.zone === a.zone)) return w;
  return setClient(w, c.id, x => ({ ...x, health: { ...x.health, zones: x.health.zones.filter(z => z && z.zone !== a.zone) } }));
});

/**
 * L'élève ouvre son invitation : `{ code, firstName? }`. Pose `invite.joinedAt` (la première fois), remplace le nom
 * provisoire (« Nouvel élève ») par `firstName`, et `world.me.clientId` devient cet élève. À la première arrivée, son suivi
 * commence (`since`, engine/arrival.js) ; avec un coach : événement « Lucas a rejoint le suivi de Léa. » (la carte « Lucas a rejoint ton suivi » en découle).
 */
export const acceptInvite = cmd((w, a, now) => {
  const code = clean(a.code, 12).toUpperCase().replace(/\s/g, "");
  if (code.length !== 6) return w;
  if (a.firstName !== undefined && a.firstName !== null && typeof a.firstName !== "string") return w;
  const c = arr(w.clients).find(x => x && x.invite && x.invite.code === code);
  if (!c || !c.invite) return w;
  const first = properName(clean(a.firstName, 40));
  const rename = !!first && !!c.provisionalName;
  const fresh = !isNum(c.invite.joinedAt);
  let n = w;
  if (fresh || rename) {
    n = setClient(n, c.id, x => {
      /** @type {any} */
      const y = { ...x, invite: fresh ? { ...x.invite, joinedAt: now } : x.invite };
      if (fresh) y.since = startedOn(x, daysOf(n, x.id), todayOf(x, now)); // suivi depuis ce jour, pas depuis l'invitation
      if (rename) { y.firstName = first; delete y.provisionalName; }
      return y;
    });
  }
  // Sa toute première séance est la première du programme, même en arrivant un vendredi.
  const p = fresh ? programFor(n, c.id) : null, p2 = fromFirst(p, daysOf(n, c.id));
  if (p && p2 && p2 !== p) n = { ...n, programs: n.programs.map(x => (x === p ? p2 : x)) };
  if (fresh && n.coach) {
    const name = rename ? first : c.firstName;
    n = addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: `${name} a rejoint le suivi ${deNom(coachName(n))}.` }, now);
  }
  return n.me && n.me.clientId === c.id ? n : { ...n, me: { clientId: c.id } };
});

/* ================= Décisions ================= */

export const approveDecision = cmd((w, a, now) => {
  const d = decisionOf(w, a.decisionId);
  if (!d || d.status !== "proposee") return w;
  // Une proposition devenue sans objet (semaine allégée d'une semaine déjà finie) n'écrit jamais dans le passé, même
  // depuis un écran resté ouvert ou une carte groupée : on l'ignore, elle reste « proposée » et n'est plus montrée.
  const c = clientOf(w, d.clientId);
  if (c && proposalExpired(d, todayOf(c, now))) return w;
  // Calories, volume, semaine allégée, hausse : encore vraie à cet instant ? (C09) Sinon rien ne s'applique ni ne s'écrit à l'élève.
  if ((d.family === "strategie" || d.kind === "hausse_charge") && !stillTrue(w, d, now)) return w;
  const n = patchDecision(w, d.id, { status: "approuvee" });
  return applyEffects(n, /** @type {Decision} */ (decisionOf(n, d.id)), now);
});

export const refuseDecision = cmd((w, a) => {
  const d = decisionOf(w, a.decisionId);
  if (!d || d.status !== "proposee") return w;
  return patchDecision(w, d.id, { status: "refusee" });
});

export const undoDecision = cmd((w, a, now) => {
  const d = decisionOf(w, a.decisionId);
  if (!d || (d.status !== "appliquee" && d.status !== "approuvee")) return w;
  if (a.by === "eleve" && d.family !== "logistique") return w;
  // Une protection santé (zone à ménager, douleur) ne saute jamais d'un toucher, et une annulation ne réécrit jamais des
  // séries déjà faites sur un exercice de remplacement (voir `canUndo`).
  // Seul le remplacement en vigueur d'un exercice s'annule (`isSupersededReplacement`).
  if (isSafetyAdaptation(d, a.by === "coach" ? "coach" : "eleve") || doneOnReplacement(w, d) > 0 || isSupersededReplacement(w, d)) return w;
  const n = patchDecision(w, d.id, { status: "annulee" }), back = revertEffects(n, d);
  if (d.kind === "calories" && back === n) return w; // cible changée à la main depuis : rien à défaire, et rien à annoncer
  return undoNotice(back, d, now);
});

/* ================= Cartes ================= */

/** Remplace l'état d'une carte. @param {World} w @param {string} id @param {import("../lib/types.js").CardState} state @returns {World} */
const putCard = (w, id, state) => ({ ...w, cards: { ...(w.cards || {}), [id]: state } });

/**
 * Carte faite. `how` : le geste, pour une carte qui revient tant que sa cause dure (follow.js) : « relancer »,
 * « rappel » (relance partie hors de l'app), « vu », « paye » ; `level` : le cran vu (`card.follow.level`).
 */
export const cardDone = cmd((w, a, now) => {
  if (typeof a.cardId !== "string" || !a.cardId || a.cardId.length > 200) return w;
  const follow = followById(a.cardId, a.level);
  const how = ["relancer", "rappel", "vu", "repondre", "paye"].includes(a.how) ? a.how : (follow && follow.legacy) || "vu";
  return putCard(w, a.cardId, closedState(w.cards && w.cards[a.cardId], now, how, follow));
});

/** Demain 4 h, fuseau du coach. @param {World} w @param {number} now */
export const tomorrow4h = (w, now) => { const tz = coachTzOf(w); return at(shift(dayKeyOf(now, tz), 1), 4, 0, tz); };

export const cardLater = cmd((w, a, now) => {
  if (typeof a.cardId !== "string" || !a.cardId || a.cardId.length > 200) return w;
  const until = isNum(a.until) && a.until > now ? a.until : tomorrow4h(w, now);
  return setCardState({ ...w, cards: w.cards || {} }, a.cardId, { snoozedUntil: until });
});

/** Élève et jour d'une carte d'absence (« c-act-abs-<élève>-<AAAA-MM-JJ> »), ou null. @param {unknown} cardId @returns {{ clientId: string, date: string }|null} */
export function absenceOfCard(cardId) {
  const m = typeof cardId === "string" ? /^c-act-abs-(.+)-(\d{4}-\d{2}-\d{2})$/.exec(cardId) : null;
  return m && isKey(m[2]) ? { clientId: m[1], date: m[2] } : null;
}

/**
 * Remet dans la file une carte traitée ou reportée (« Traités aujourd'hui › Remettre »). Même monde si rien à remettre.
 * Une absence décomptée ou facturée est rendue du même geste (`releaseAbsence`, C01) : la carte revient avec ses choix, et
 * rien n'est compté deux fois. Une carte qui revient garde ce qui est vraiment parti (une relance envoyée reste dite,
 * `reopenedState`) ; une séance « pas eu lieu » redevient à noter.
 */
export const cardBack = cmd((w, a, now) => {
  if (typeof a.cardId !== "string" || !w.cards || !w.cards[a.cardId]) return w;
  const back = reopenedState(w.cards[a.cardId], now);
  const cards = { ...w.cards };
  delete cards[a.cardId];
  const abs = absenceOfCard(a.cardId), n = abs ? leftAgain(releaseAbsence(w, abs.clientId, abs.date), abs, w.cards[a.cardId]) : w;
  return heldAgain({ ...n, cards: back ? { ...cards, [a.cardId]: back } : cards }, abs);
});
/**
 * « Remettre » une séance commencée par l'élève et pas terminée, facturée ou dite « pas avec moi » : elle attend de nouveau le coach, et
 * ce qu'elle avait coûté est rendu (V5C-05). Seulement reportée : rien à rendre.
 * @param {World} w @param {{ clientId: string, date: string }} x @param {import("../lib/types.js").CardState} state
 */
function leftAgain(w, x, state) {
  const left = isNum(state.done) ? leftLog(daysOf(w, x.clientId)[x.date]) : null;
  return left ? unwaiveSession(releaseSession(w, x.clientId, left.id), x.clientId, left.id) : w;
}
/**
 * « Remettre » une séance en présentiel dite « pas eu lieu » : elle n'est plus neutre, et une journée qui ne portait que
 * cela disparaît (l'état d'avant, exactement). @param {World} w @param {ReturnType<typeof absenceOfCard>} x
 */
function heldAgain(w, x) {
  const day = x && daysOf(w, x.clientId)[x.date];
  if (!x || !day || !day.cancelled) return w;
  const { cancelled, ...rest } = day;
  const { [x.date]: gone, ...others } = w.days[x.clientId];
  const empty = Object.keys(rest).every(k => k === "date" || (k === "sessions" && !logsOf(rest).length));
  return { ...w, days: { ...w.days, [x.clientId]: empty ? others : { ...others, [x.date]: rest } } };
}

/* ================= Programmes ================= */

/** Modèle par id : bibliothèque intégrée, sinon modèle du coach (programme sans élève). @param {World} w @param {string} id */
export function templateOf(w, id) {
  const own = arr(w.programs).find(p => p && p.id === id && !p.clientId);
  return own || getTemplate(id) || null;
}

/** Un programme donné, tel qu'il se dit : « Haut / Bas (4 séances par semaine) ». @param {Program} p */
const givenAs = p => `${p.name} (${rythme(p)})`;
/** Texte du rythme d'un programme. @param {Program} p */
function rythme(p) {
  const sc = p.schedule;
  /** @param {number} n */
  const per = n => (n > 1 ? `${n} séances par semaine` : "1 séance par semaine");
  if (sc && sc.mode === "fixe") return per(sc.days.length);
  if (sc && sc.mode === "souple") return `${per(sc.perWeek)}, quand tu veux`;
  return "à ton rythme";
}

/**
 * Jour où commence un programme assigné avec `start` (K7) : null = tout de suite ; undefined = option invalide.
 * « apres_actuel » : le lendemain de la fin du programme en cours (tout de suite s'il n'a pas de fin connue ou est fini) ;
 * une date (AAAA-MM-JJ) : ce jour-là (tout de suite si elle n'est pas dans le futur).
 * @param {World} w @param {Client} c @param {unknown} start @param {number} now @returns {string|null|undefined}
 */
function startKeyOf(w, c, start, now) {
  if (start === undefined || start === null || start === "maintenant") return null;
  const today = todayOf(c, now);
  if (start === "apres_actuel") {
    const pp = progressOf(c, programFor(w, c.id), today, daysOf(w, c.id));
    return pp && !pp.over ? shift(pp.endsOn, 1) : null;
  }
  if (typeof start === "string" && isKey(start)) return start > today ? start : null;
  return undefined;
}

/**
 * Assigne un modèle à des élèves (copie datée pour chacun, message dans l'app).
 * `name` (facultatif, CP-17) : le nom que voient ces élèves, quand le nom du modèle est interne (« PROG FORCE – Karim »).
 * La copie le porte ; l'empreinte du modèle (`templateHead`) reste celle du modèle : ce nom compte comme un réglage
 * propre à l'élève, gardé quand le modèle change. Vide ou invalide : le nom du modèle.
 */
export const assignProgram = cmd((w, a, now) => {
  const t = typeof a.templateId === "string" ? templateOf(w, a.templateId) : null;
  if (!t || !Array.isArray(a.clientIds) || !a.clientIds.length) return w;
  let n = w;
  const coach = coachName(w);
  const shown = typeof a.name === "string" ? clean(a.name, 120) : "";
  for (const cid of a.clientIds) {
    const c = clientOf(n, cid), was = n;
    if (!c) continue;
    const startKey = startKeyOf(n, c, a.start, now);
    if (startKey === undefined) return w; // option de début inconnue : rien ne change
    const exists = (/** @type {string} */ x) => arr(n.programs).some(p => p && p.id === x);
    const wanted = cleanId(a.id) ? (a.clientIds.length > 1 ? `${a.id}_${cid}` : a.id) : null;
    const id = newId(wanted, "prg", cid, now, exists);
    // Copie datée : son planning commence à l'assignation (les jours d'avant ne sont jamais « manqués » pour elle).
    // Début différé : daté du jour choisi (4 h), et l'élève garde son programme jusque-là (`nextProgram`, voir syncWorld).
    const from = startKey ? at(startKey, 4, 0, tzOf(c)) : now;
    /** @type {Program} */
    let copy = /** @type {any} */ ({ ...cloneForClient(t, { clientId: cid, id, now }), assignedAt: from });
    delete copy.rhythms; // plannings d'avant : ceux d'une autre copie
    delete copy.fromFirst;
    if (shown) copy.name = shown;
    copy = fromFirst(copy, daysOf(n, cid)); // tout premier programme : par sa première séance, quel que soit le jour
    const today = todayOf(c, now), old = programFor(n, cid), keep = !startKey && !!old && worthKeeping(n, c, old);
    // Un cycle déjà en attente est remplacé : sa copie, jamais commencée, est retirée ; gardée de côté avec le programme
    // d'aujourd'hui tant que le coach peut y revenir (assignation par erreur, program-back.js).
    const queued = c.nextProgram && typeof c.nextProgram.programId === "string" ? c.nextProgram.programId : null;
    const programs = arr(n.programs).filter(p => !(queued && !keep && p && p.id === queued && p.id !== c.programId));
    n = upsertProgram({ ...n, programs }, copy);
    // Suivi en pause : le cycle garde ses jours de suivi d'avance, la reprise fixera son jour (`moveNextCycle`).
    const wait = startKey && isOff(c) ? { wait: Math.max(0, gap(resumePlanned(c, today) || shift(today, 1), startKey)) } : {};
    n = setClient(n, cid, x => {
      const { nextProgram, ...rest } = x;
      return startKey ? { ...x, nextProgram: { programId: id, startsOn: startKey, ...wait } }
        : { ...leaveProgram(rest, old, shift(today, -1), { keep, next: keep && old ? nextAside(n, x, old, today) : undefined }), programId: id };
    });
    const known = nextStartOf(clientOf(n, cid), today);
    const on = known ? ` le ${fmtDM(known)}` : ", après la reprise du suivi";
    const when = !startKey ? "Il commence à ta prochaine séance." : endDot(`${a.start === "apres_actuel" ? "Il prend la suite de ton programme actuel" : "Il commence"}${on}`);
    const text = coach ? `Nouveau programme ${deNom(coach)} : ${givenAs(copy)}. ${when}` : `Ton programme : ${givenAs(copy)}. ${when}`;
    n = addMessage(keepRdv(was, n, cid, now), { clientId: cid, from: "app", at: now, kind: "evenement", text, change: { program: id, at: now, given: true } }, now);
  }
  return n;
});

/**
 * Revient à un programme d'avant, quitté depuis moins de quatre semaines (VC-07 ; `{ clientId, programId }`, voir
 * `programsBefore`) : ses réglages, sa semaine, son histoire ; l'élève le lit dans le fil.
 */
export const backToProgram = cmd((w, a, now) => takeProgramBack(w, a, now, rythme));

/**
 * Cycle suivant (K7) : le jour venu, le programme en attente (`client.nextProgram`) devient le programme de l'élève.
 * Appelé par `syncWorld` ; sans effet avant le jour prévu, ni tant que le suivi est arrêté (le programme attend l'élève).
 * @param {World} w @param {string} clientId @param {number} now
 */
export function startNextProgram(w, clientId, now) {
  const c = clientOf(w, clientId);
  const nx = c && c.nextProgram;
  if (!c || isOff(c) || !nx || typeof nx.programId !== "string" || !isKey(nx.startsOn) || !isNum(now) || todayOf(c, now) < nx.startsOn) return w;
  const prog = arr(w.programs).find(p => p && p.id === nx.programId);
  const old = programFor(w, c.id);
  let n = keepOpen(w, setClient(w, c.id, x => { const { nextProgram, ...rest } = x; return prog ? { ...leaveProgram(rest, old, shift(nx.startsOn, -1)), programId: prog.id } : rest; }), now);
  // Écrit quand l'app est ouverte, parfois des jours après : on dit alors quand il a commencé (jamais « aujourd'hui »).
  const when = todayOf(c, now) === nx.startsOn ? "commence aujourd'hui" : `a commencé le ${fmtLong(nx.startsOn)}`;
  // Le même identifiant sur le téléphone du coach et sur celui de l'élève : le premier ouvert l'écrit, l'autre ne le redit pas.
  const id = `m_${c.id}_debut_${nx.programId}_${nx.startsOn}`;
  if (prog && !arr(n.messages).some(m => m && m.id === id)) n = addMessage(n, { id, clientId: c.id, from: "app", at: now, kind: "evenement", text: `${prog.name} ${when}.` }, now);
  return n;
}

/** Suivi arrêté (pause ou fin) ? @param {Client} c */
const isOff = c => !!c.status && c.status !== "actif";

/**
 * Cycle suivant déjà prévu, quand le suivi s'arrête ou repart : il garde ses jours de suivi d'avance (`wait`, posé à
 * l'arrêt) et son premier jour suit la reprise prévue, puis la vraie reprise ; sa copie est datée du même jour. Sans
 * reprise prévue, le jour reste à fixer (`nextStartOf` : null). Rien de prévu : même monde.
 * @param {World} w  monde où le statut a déjà changé @param {Client} was  l'élève juste avant @param {string} today
 * @param {string|null} since  premier jour de l'arrêt en cours, avant ce changement (données d'avant `wait`)
 */
function moveNextCycle(w, was, today, since) {
  const c = clientOf(w, was.id), nx = c && c.nextProgram;
  if (!c || !nx || !isKey(nx.startsOn)) return w;
  const wait = isNum(nx.wait) ? nx.wait : !isOff(was) ? Math.max(0, gap(today, nx.startsOn))
    : since && since <= nx.startsOn ? gap(since, nx.startsOn) : null;
  if (wait === null) return w;
  const from = isOff(c) ? resumePlanned(c, today) : today;
  const startsOn = from ? shift(from, wait) : nx.startsOn;
  const n = setClient(w, c.id, x => ({ ...x, nextProgram: { programId: nx.programId, startsOn, ...(isOff(c) ? { wait } : {}) } }));
  if (startsOn === nx.startsOn) return n;
  const day = at(startsOn, 4, 0, tzOf(c));
  return { ...n, programs: arr(n.programs).map(p => (p && p.id === nx.programId ? { ...p, assignedAt: day } : p)) };
}

/** Cycle en attente d'un élève (K7) : l'élève et la copie, ou null. @param {World} w @param {unknown} clientId */
function queuedOf(w, clientId) {
  const c = typeof clientId === "string" ? clientOf(w, clientId) : null;
  const nx = c && c.nextProgram;
  if (!c || !nx || typeof nx.programId !== "string" || !isKey(nx.startsOn)) return null;
  const prog = arr(w.programs).find(p => p && p.id === nx.programId) || null;
  return { c, nx, prog };
}

/**
 * Annule le cycle en attente (K7) : `nextProgram` retiré, sa copie (jamais commencée) aussi ; l'élève est prévenu
 * (« Le programme Haut / Bas prévu le 28 déc. est annulé. »). Rien en attente : même monde.
 */
export const cancelNextProgram = cmd((w, a, now) => {
  const q = queuedOf(w, a.clientId);
  if (!q) return w;
  const { c, prog } = q;
  let n = setClient(w, c.id, x => { const { nextProgram, ...rest } = x; return rest; });
  if (prog && prog.id !== c.programId) n = { ...n, programs: arr(n.programs).filter(p => !(p && p.id === prog.id)) };
  const on = nextStartOf(c, todayOf(c, now));
  if (prog) n = addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: `Le programme ${prog.name} prévu ${on ? `le ${fmtDM(on)}` : "après la reprise du suivi"} est annulé.` }, now);
  return n;
});

/**
 * Lance tout de suite le cycle en attente (K7) : il devient le programme de l'élève, daté de maintenant (son planning
 * commence aujourd'hui, l'élève n'attend pas la date prévue) ; événement « Haut / Bas commence aujourd'hui. ».
 * Rien en attente (ou copie introuvable) : même monde.
 */
export const startNextProgramNow = cmd((w, a, now) => {
  const q = queuedOf(w, a.clientId);
  if (!q || !q.prog) return w;
  const { c, prog } = q;
  const old = programFor(w, c.id);
  let n = upsertProgram(w, /** @type {Program} */ ({ ...prog, assignedAt: now }));
  n = setClient(n, c.id, x => { const { nextProgram, ...rest } = x; const today = todayOf(x, now), keep = !!old && worthKeeping(w, c, old); return { ...leaveProgram(rest, old, shift(today, -1), { keep, next: keep && old ? nextAside(w, c, old, today) : undefined }), programId: prog.id }; });
  return addMessage(keepRdv(w, n, c.id, now), { clientId: c.id, from: "app", at: now, kind: "evenement", text: `${prog.name} commence aujourd'hui.`, change: { program: prog.id, at: now, given: true } }, now);
});

/**
 * Aperçu de l'application d'un modèle à ses copies : changements par élève, exactement ceux que `propagateTemplate`
 * fera (même fusion à trois voies, `mergeCopyDetail`, mêmes choix `take`). Seulement les copies en retard sur le modèle
 * (`modèle.version > copie.templateVersion`), et seulement ce que le modèle a changé depuis la copie : ce que le coach a
 * changé pour l'élève (exercice ajouté, retiré ou remplacé, séries, répétitions, note, charges, alternatives, séries
 * ajoutées par une décision validée…) n'est ni listé ni écrasé. Là où les deux ont changé la même chose, chacun à sa
 * façon : un conflit (`conflicts`), la version de l'élève par défaut ; `take[programId]` liste les clés des conflits à
 * trancher pour le modèle (le changement apparaît alors dans `changes`). Un élève pour qui rien ne change et sans
 * conflit n'a pas d'entrée.
 * Une entrée par élève : le programme en cours et la copie en attente (cycle suivant, K7) comptent, jamais un ancien
 * programme ; jamais non plus quelqu'un dont le suivi est terminé (VC-11). `copies` : chaque copie touchée, ses changements et ses conflits (programme en cours d'abord) ;
 * `programIds` : leurs ids ; `pending: true` : seule la copie en attente l'est ; `changes` : ceux de la première copie
 * touchée ; `conflicts` : ceux de toutes ses copies, chacun avec son `programId`.
 * Avec `now` (ce que voit le coach) : les changements dits en valeurs de la prochaine séance de chaque élève
 * (`studentChanges`) ; une charge du modèle que sa progression remplace ne change rien pour lui et
 * n'y est pas. Sans `now` : les changements de la copie, tels qu'enregistrés.
 * @param {World} w @param {string} templateId @param {Record<string, string[]>} [take] @param {number} [now]
 */
export function propagationPreview(w, templateId, take, now) {
  const t = templateOf(w, templateId);
  if (!t) return [];
  /** @typedef {ReturnType<typeof diffPrograms>} Changes */
  /** @typedef {import("../domain/program.js").MergeConflict & { programId:string }} Conflict */
  /** @type {{clientId:string, firstName:string, changes:Changes, conflicts:Conflict[], programIds:string[], copies:{programId:string, pending:boolean, changes:Changes, conflicts:Conflict[]}[], pending?:true}[]} */
  const out = [];
  for (const c of arr(w.clients)) {
    if (c.status === "termine") continue;
    // Programme en cours d'abord, puis la copie en attente (cycle suivant, K7) : une entrée par élève.
    const touched = copiesOf(w, c).filter(x => x.program.templateId === templateId && behind(t, x.program))
      .map(x => {
        const r = mergeTemplateDetail(t, x.program, 0, takeOf(take, x.program.id));
        const changes = isNum(now) ? studentChanges(w, w, c.id, x.program, r.program, now) : diffPrograms(x.program, r.program);
        return { programId: x.program.id, pending: x.pending, changes, conflicts: r.conflicts.map(k => ({ ...k, programId: x.program.id })) };
      })
      .filter(x => x.changes.length || x.conflicts.length);
    if (!touched.length) continue;
    /** @type {(typeof out)[number]} */
    const e = { clientId: c.id, firstName: shownName(w, c) || c.firstName, changes: touched[0].changes, conflicts: touched.flatMap(x => x.conflicts),
      programIds: touched.map(x => x.programId), copies: touched };
    if (touched.every(x => x.pending)) e.pending = true;
    out.push(e);
  }
  return out;
}
/** Clés des conflits tranchés pour le modèle, pour une copie. @param {unknown} take @param {string} programId @returns {string[]} */
function takeOf(take, programId) {
  const v = take && typeof take === "object" ? /** @type {any} */ (take)[programId] : null;
  return Array.isArray(v) ? v.filter(k => typeof k === "string") : [];
}

/**
 * Copies de programme d'un élève qu'un modèle peut toucher : le programme en cours, puis la copie en attente (cycle
 * suivant à début différé, K7). Jamais un ancien programme.
 * @param {World} w @param {Client} c @returns {{program:Program, pending:boolean}[]}
 */
function copiesOf(w, c) {
  /** @type {{program:Program, pending:boolean}[]} */
  const out = [];
  const cur = programFor(w, c.id);
  if (cur) out.push({ program: cur, pending: false });
  const nx = pendingOf(w, c);
  if (nx && (!cur || nx.id !== cur.id)) out.push({ program: nx, pending: true });
  return out;
}
/** Copie en attente d'un élève (cycle suivant, K7), ou null. @param {World} w @param {Client} c @returns {Program|null} */
function pendingOf(w, c) {
  const id = c && c.nextProgram && c.nextProgram.programId;
  return (id && arr(w.programs).find(p => p && p.id === id && p.clientId === c.id)) || null;
}
/**
 * « Samuel a ajusté ton programme. » : ce qui change se lit derrière, en mots simples (engine/program-words.js, RC1-10) ; « Samuel a ajusté ton
 * prochain programme (« Force », dès le 27 déc.). » pour un cycle en attente. @param {World} w @param {Client} c @param {Program} p @param {boolean} pending @param {number} now
 */
const adjustedText = (w, c, p, pending, now) => {
  const coach = coachName(w), on = pending ? nextStartOf(c, todayOf(c, now)) : null;
  const what = pending ? `ton prochain programme (« ${p.name} »${on ? `, dès le ${fmtDM(on)}` : ""})` : "ton programme";
  return coach ? `${coach} a ajusté ${what}.` : `T${what.slice(1)} a été mis à jour.`;
};

/**
 * Nouvelle version d'une copie élève à partir du modèle : fusion à trois voies (`mergeCopyDetail`, domain/program.js).
 * La copie ne reçoit que ce que le modèle a changé depuis la copie ou la dernière mise à jour ; ce que le coach a
 * changé pour l'élève reste, champ par champ (exercices ajoutés, retirés, remplacés ou modifiés, séances, blocs,
 * notes, charges, alternatives, jours ; nom, durée, consignes, objectif et niveau du programme). Là où les deux ont
 * changé la même chose : conflit, la version de l'élève sauf pour les clés de `take`. Empreintes remises à jour ;
 * date d'assignation gardée.
 * @param {Program} t @param {Program} old @param {number} now @param {string[]} [take]
 * @returns {{ program: Program, conflicts: import("../domain/program.js").MergeConflict[] }}
 */
function mergeTemplateDetail(t, old, now, take) {
  const r = mergeCopyDetail(t, old, now || old.updatedAt, take);
  return { program: keepAssigned(old, r.program), conflicts: r.conflicts };
}
/** Copie en retard sur son modèle ? (version du modèle plus récente que celle de la copie) @param {Program} t @param {Program} p */
const behind = (t, p) => (t.version || 1) > (isNum(p.templateVersion) ? p.templateVersion : 0);
/**
 * Garde la date d'assignation d'une copie quand elle est réécrite (modifiée ou mise à jour depuis son modèle).
 * @param {Program|null|undefined} old @param {Program} next @returns {Program}
 */
function keepAssigned(old, next) {
  const at = old ? /** @type {any} */ (old).assignedAt : undefined;
  const n = isNum(at) && !isNum(/** @type {any} */ (next).assignedAt) ? /** @type {any} */ ({ ...next, assignedAt: at }) : next;
  return old && old.fromFirst === true && n.fromFirst !== true ? { ...n, fromFirst: true } : n; // il a commencé par sa première séance (arrival.js)
}

/**
 * Planning d'une copie changé par le coach (C06) : l'ancien reste celui des jours passés (`program.rhythms`), jusqu'à
 * hier, ou aujourd'hui si une séance y est déjà faite ou commencée. Deux changements le même jour : seul le premier
 * planning a servi ; un retour en arrière le même jour ne laisse rien.
 * @param {Program|null|undefined} old @param {Program} next @param {Client|null} c @param {Record<string, Day>} days @param {number} now
 * @returns {Program}
 */
function keepRhythm(old, next, c, days, now) {
  const list = arr(old && old.rhythms).filter(r => r && isKey(r.to) && r.schedule);
  if (old && c && JSON.stringify(scheduleOf(old)) !== JSON.stringify(scheduleOf(next))) {
    const today = todayOf(c, now), start = programStart(c, old).key;
    const to = logsOf(days[today]).some(l => countsForAgenda(l) || l.status === "en_cours") ? today : shift(today, -1);
    const last = list[list.length - 1];
    if (last && last.to >= to) { if (JSON.stringify(scheduleOf(/** @type {any} */ (last))) === JSON.stringify(scheduleOf(next))) list.pop(); }
    else if (!start || to >= start) list.push({ to, schedule: /** @type {any} */ (scheduleOf(old)) });
  }
  const { rhythms, ...rest } = next;
  return list.length ? { ...rest, rhythms: list.slice(-12) } : rest;
}

/**
 * Cycle suivant prévu à la fin du programme en cours : il la suit encore quand cette fin bouge (durée du cycle changée par
 * le coach ou son modèle, C11) ; jamais avant demain. Placé à une autre date, ou programme sans fin : il ne bouge pas.
 * @param {World} w  monde d'avant @param {World} n  monde d'après @param {string} cid @param {number} now
 * @returns {{ world: World, on: string|null }}  `on` : son nouveau premier jour, s'il a bougé
 */
function followEnd(w, n, cid, now) {
  const c = clientOf(n, cid), nx = c && c.nextProgram;
  const none = { world: n, on: null };
  if (!c || !nx || !isKey(nx.startsOn)) return none;
  const today = todayOf(c, now), days = daysOf(n, cid);
  const a = progressOf(c, programFor(w, cid), today, days), b = progressOf(c, programFor(n, cid), today, days);
  if (!a || !b) return none;
  const follows = isNum(nx.wait) ? nx.wait === a.daysLeft : nx.startsOn === shift(a.endsOn, 1);
  if (!follows) return none;
  const wait = isOff(c) ? b.daysLeft : null;
  const startsOn = b.over || b.endsOn < today ? shift(today, 1) : shift(b.endsOn, 1);
  if (startsOn === nx.startsOn) return none;
  const day = at(startsOn, 4, 0, tzOf(c));
  const m = setClient(n, cid, x => ({ ...x, nextProgram: { programId: nx.programId, startsOn, ...(wait !== null ? { wait } : {}) } }));
  return { world: { ...m, programs: arr(m.programs).map(p => (p && p.id === nx.programId ? { ...p, assignedAt: day } : p)) }, on: nextStartOf(clientOf(m, cid), today) };
}
/** « Le programme suivant, Haut / Bas, commencera le lundi 25 janvier. » @param {World} w @param {string} cid @param {string|null} on */
function followText(w, cid, on) {
  const nx = (clientOf(w, cid) || /** @type {any} */ ({})).nextProgram;
  const p = nx && on ? arr(w.programs).find(x => x && x.id === nx.programId) : null;
  return p && on ? ` Le programme suivant, ${p.name}, commencera le ${fmtLong(on)}.` : "";
}

/**
 * Sa copie a changé (`a` → `b`, déjà rangée dans `n`) : le cycle suivant suit sa fin, et l'élève l'apprend, un message par jour (RC1-10).
 * @param {World} w  monde d'avant @param {World} n  monde d'après @param {Client} c @param {Program} a @param {Program} b @param {boolean} pending @param {number} now
 */
function tellChanged(w, n, c, a, b, pending, now) {
  const { world, on } = pending ? { world: n, on: null } : followEnd(w, n, c.id, now);
  const next = followText(world, c.id, on || nextStartOf(clientOf(world, c.id) || c, todayOf(c, now)));
  return tellAdjusted(w, world, c, a, b, now, { text: adjustedText(w, c, b, pending, now), coach: coachName(w), title: givenAs, next, moved: !!on });
}

/**
 * Applique la nouvelle version d'un modèle à ses copies (fusion à trois voies, `mergeTemplateDetail`) : élèves
 * `clientIds` (tous si absent), et seulement les copies `programIds` si fourni (la copie ouverte dans l'éditeur, le
 * programme en cours de la fiche). `take[programId]` : conflits tranchés pour le modèle (sinon la version de l'élève
 * reste). Une copie qui change : nouvelle version et un message à l'élève. Une copie dont rien ne change pour l'élève
 * mais qui avait des conflits (ses réglages gardés) ou des notes privées du coach changées est mise à jour sans
 * bruit : nouvelle base de fusion, même version, aucun message ; le même conflit ne revient pas à la mise à jour
 * suivante. Une autre copie que la fusion ne change pas n'est pas réécrite.
 */
export const propagateTemplate = cmd((w, a, now) => {
  const t = typeof a.templateId === "string" ? templateOf(w, a.templateId) : null;
  if (!t) return w;
  const only = Array.isArray(a.clientIds) ? new Set(a.clientIds) : null;
  const onlyP = Array.isArray(a.programIds) ? new Set(a.programIds) : null;
  let n = w;
  for (const c of arr(w.clients)) {
    if ((only && !only.has(c.id)) || c.status === "termine") continue;
    // Le programme en cours et la copie en attente (cycle suivant) ; jamais un ancien programme.
    for (const { program: p, pending } of copiesOf(n, c)) {
      if (p.templateId !== t.id || !behind(t, p) || (onlyP && !onlyP.has(p.id))) continue;
      const r = mergeTemplateDetail(t, p, now, takeOf(a.take, p.id));
      const next = keepRhythm(p, r.program, c, daysOf(w, c.id), now);
      const changes = diffPrograms(p, next);
      if (!changes.length) {
        // Rien ne change pour l'élève. Conflits tranchés pour lui, ou notes privées du coach changées : la nouvelle
        // base seulement, sans bruit (même version, aucun message). Sinon la copie reste telle quelle.
        if (r.conflicts.length || (next.coachNotes || "") !== (p.coachNotes || "")) n = upsertProgram(n, /** @type {Program} */ ({ ...next, version: p.version, updatedAt: p.updatedAt }));
        continue;
      }
      const prev = n;
      n = upsertProgram(n, { ...next, version: (p.version || 1) + 1, updatedAt: now });
      // Les changements réels de sa copie (fusion à trois voies), pas ceux du modèle, en valeurs de sa prochaine séance :
      // une charge du modèle qui ne change rien pour lui (sa progression la remplace) n'est pas annoncée.
      n = tellChanged(prev, n, c, p, next, pending, now);
    }
  }
  return n;
});

/**
 * Enregistre un programme (nouveau, modèle du coach ou copie d'un élève : nouvelle version). Copie d'un élève venue de
 * l'éditeur, qui montre ses charges de la prochaine séance (`showLoads`) : ce que le coach n'a pas touché reprend sa
 * valeur enregistrée (la progression continue) ; une charge ou une durée changée devient la cible de sa prochaine
 * séance, même avec un historique (`settleLoads`, `coachSetting`), et une hausse encore proposée pour cet exercice est
 * écartée (l'approuver annoncerait une charge qu'il ne fera pas). L'élève reçoit un message pour son programme en
 * cours ou son cycle prévu, seulement si quelque chose change pour lui : un par jour, qui se met à jour (`tellChanged`).
 * `base` : la version que le coach avait sous les yeux en commençant. Enregistrée ailleurs entre-temps (son autre appareil), les
 * deux se rejoignent (engine/program-join.js, RC1-02) ; `take` : ses réponses là où il avait changé la même chose des deux côtés.
 */
export const updateProgram = cmd((w, a, now) => {
  if (!a.program || typeof a.program !== "object") return w;
  const shown = /** @type {Program} */ (a.program);
  const before = typeof shown.id === "string" ? arr(w.programs).find(x => x && x.id === shown.id) : undefined;
  const p = repairProgram(joinToSave(shown, a.base, before, a.take, now).program);
  const old = arr(w.programs).find(x => x && x.id === p.id);
  if (a.base && old && sameProgram(p, old)) return w; // tout y est déjà, enregistré ailleurs
  if (old && old.clientId && p.clientId && old.clientId !== p.clientId) return w;
  const owner = old && old.clientId ? clientOf(w, old.clientId) : null;
  /** @type {Program} */
  const next = keepRhythm(old, keepAssigned(old, { ...p, version: old ? (old.version || 1) + 1 : Math.max(1, p.version || 1), updatedAt: now }), owner, owner ? daysOf(w, owner.id) : {}, now);
  if (old && old.clientId && !next.clientId) next.clientId = old.clientId;
  let n = upsertProgram({ ...w, programs: arr(w.programs) }, next);
  const c = old && next.clientId ? clientOf(n, next.clientId) : null;
  // Message à l'élève : pour son programme en cours, ou pour la copie en attente (cycle suivant, K7) ; rien pour un
  // ancien programme (gardé pour l'historique) ni pour une copie qui n'est plus la sienne.
  const pending = !!c && !!c.nextProgram && c.nextProgram.programId === next.id && c.programId !== next.id;
  if (old && c && (c.programId === next.id || pending)) {
    // Charges choisies à l'instant pour l'élève : ses hausses encore proposées sur ces exercices sont écartées.
    const chosen = new Set();
    for (const s of next.sessions) for (const it of sessionItems(s)) if (it.kgAt === now) chosen.add(it.id);
    for (const d of chosen.size ? arr(n.decisions) : []) {
      if (d && d.clientId === c.id && d.family === "progression" && d.status === "proposee" && d.data && chosen.has(d.data.itemId)) n = patchDecision(n, d.id, { status: "refusee" });
    }
    n = tellChanged(w, n, c, old, next, pending, now);
    if (!pending) n = keepRdv(w, n, c.id, now);
  }
  return n;
});

/* ================= Activité ================= */

/** Échéances mensuelles rattrapées en une fois, au plus (app restée fermée longtemps) : les plus récentes. */
export const DUE_CATCHUP = 12;

/** Jour du coach (fuseau du premier élève, comme la file) : celui des encaissements. @param {World} w @param {number} now */
const coachDay = (w, now) => dayKeyOf(now, coachTzOf(w));
/**
 * Jour d'encaissement : `paidOn` fourni (jamais après aujourd'hui pour le coach), sinon aujourd'hui ; null s'il n'a pas de sens.
 * @param {World} w @param {unknown} v @param {number} now @returns {string|null}
 */
function paidOnArg(w, v, now) {
  const today = coachDay(w, now);
  if (v === undefined || v === null || v === "") return today;
  return typeof v === "string" && isKey(v) && v <= today ? v : null;
}
/** Modes de règlement d'un paiement encaissé (`Payment.method`). */
export const PAY_METHODS = /** @type {const} */ (["virement", "especes", "cheque", "carte", "autre"]);
/**
 * Mode de règlement : absent (undefined), retiré (null ou ""), ou l'un de PAY_METHODS ; false s'il est invalide.
 * @param {unknown} v @returns {import("../lib/types.js").PayMethod|null|undefined|false}
 */
const methodArg = v => (v === undefined ? undefined : v === null || v === "" ? null : PAY_METHODS.includes(/** @type {any} */ (v)) ? /** @type {any} */ (v) : false);

/**
 * Paiement encaissé : `status: "paye"` et `paidOn`, jour de l'encaissement (aujourd'hui pour le coach, ou `paidOn`
 * fourni, jamais dans le futur), `method` (mode de règlement, facultatif : virement, espèces, chèque, carte, autre).
 * L'échéance (`date`) ne bouge pas : l'écran Activité compte l'argent au jour où il est encaissé. Déjà payé, inconnu,
 * date ou mode invalide : même monde.
 */
export const markPaid = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const pays = c && c.billing ? arr(c.billing.payments) : [];
  const paidOn = paidOnArg(w, a.paidOn, now);
  const method = methodArg(a.method);
  if (!c || !paidOn || method === false || !pays.some(p => p && p.id === a.paymentId && p.status !== "paye")) return w;
  return setClient(w, c.id, x => ({ ...x, billing: { ...x.billing, payments: pays.map(p => {
    if (p.id !== a.paymentId) return p;
    /** @type {Payment} */
    const n = { ...p, status: "paye", paidOn };
    if (method) n.method = method;
    else delete n.method;
    return onPaidDay(n);
  }) } }));
});

/**
 * Nouveau paiement : `date` (échéance ; aujourd'hui pour l'élève si absente), `amount` (0 à 100 000 €), `status`
 * (« en_attente » par défaut), `label`, `id`. Déjà payé (`status: "paye"`) : `paidOn` et `method`, comme pour markPaid
 * (le mode n'est gardé que pour un paiement payé). `kind` et `of` : ce qu'il règle (payments.js) ; `kind: "autre"` : un
 * paiement à part, qui ne tient lieu d'aucune échéance même daté du même jour (C03). Pour payer ce qui est dû, voir
 * `takePayment`.
 */
export const addPayment = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && (a.date === undefined ? todayOf(c, now) : isKey(a.date) ? a.date : null);
  if (!c || !date || !inRange(a.amount, 0, 100000)) return w;
  if (a.status !== undefined && !["paye", "en_attente", "en_retard"].includes(a.status)) return w;
  const paidOn = a.status === "paye" ? paidOnArg(w, a.paidOn, now) : null;
  const method = methodArg(a.method);
  if ((a.status === "paye" && !paidOn) || method === false) return w;
  if ((a.kind !== undefined && !PAY_KINDS.includes(a.kind)) || (a.of !== undefined && a.of !== null && !isKey(a.of))) return w;
  /** @type {Omit<Payment, "id"> & { id?: string }} */
  const p = { id: a.id, date, amount: Math.round(a.amount * 100) / 100, status: a.status || "en_attente", label: clean(a.label, 80) || `Paiement du ${fmtDM(date)}` };
  if (paidOn) p.paidOn = paidOn;
  if (paidOn && method) p.method = method;
  if (a.kind) p.kind = a.kind;
  if (a.kind && a.of) p.of = a.of;
  return pushPayment(w, c.id, p, now);
});

/**
 * Encaisse un montant pour ce qui est dû (C05, paiement partiel) : `{ clientId, key, amount, paidOn?, method?, rest?, spill? }`.
 * - `key` : ce que le coach a choisi (`dueItems`) : l'identifiant d'un paiement en attente, `ech:<date>` pour une échéance
 *   à venir payée d'avance (ce jour-là, rien de plus ne sera demandé), `avance` pour la prochaine séance (à la séance : elle ne
 *   sera pas redemandée, RC-10), `reste:<id>` pour ce qui manque à l'argent d'une séance retirée, `au_dela` pour les séances
 *   faites au-delà du forfait (elles s'ajoutent au forfait, plus rien n'est dû), « tout » pour tout ce qui est dû, du plus
 *   ancien au plus récent.
 * - Montant plus petit : ce qui manque reste dû (« Abonnement de décembre (reste) », même échéance ; séance d'avance : dû
 *   quand elle est notée, VC-02), sauf `rest: false`.
 * - Montant plus grand : avec `spill`, le surplus paie ce qui suit (autres paiements en attente, puis échéances à venir) ;
 *   sinon il compte sur ce paiement, et ce qui restait à payer de la même chose baisse d'autant.
 * La répartition est celle de `payPlan`, que la feuille écrit avant de valider. Rien à payer à cette clé : même monde.
 */
export const takePayment = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const paidOn = paidOnArg(w, a.paidOn, now);
  const method = methodArg(a.method);
  if (!c || !paidOn || method === false || typeof a.key !== "string" || !inRange(a.amount, 0, 100000)) return w;
  const today = todayOf(c, now);
  const plan = payPlan(c, { key: a.key, amount: a.amount, spill: a.spill === true }, today);
  if (!plan) return w;
  const keep = a.rest !== false || a.key === "tout";
  const how = { status: /** @type {const} */ ("paye"), paidOn, ...(method ? { method } : {}) };
  let n = w;
  for (const { item, paid, rest } of plan.lines) {
    if (item.payment) {
      const p = item.payment, others = familyOf(c, p).filter(q => q.id !== p.id && q.status !== "paye"), owed = others.reduce((k, q) => k + cents(q.amount), 0);
      // Payé plus que ce qui manquait : ce qui restait à payer de la même chose baisse d'autant.
      const to = paid > item.cents ? fitRests(others, Math.max(0, owed - (paid - item.cents))) : new Map();
      n = setClient(n, c.id, x => ({ ...x, billing: { ...x.billing, payments: withAmounts(arr(x.billing.payments).map(q => {
        if (!q || q.id !== p.id) return q;
        const { method: old, ...same } = q;
        return onPaidDay({ ...same, amount: paid / 100, ...how });
      }), to) } }));
      if (rest > 0 && keep) n = pushPayment(n, c.id, restPayment(c, p, rest), now);
      continue;
    }
    if (item.key.startsWith("reste:")) { n = completeKept(n, c, item.key.slice(6), { paid, left: keep ? rest : 0 }, how, now); continue; }
    const over = item.kind === "au_dela", ahead = item.kind === "seance";
    n = pushPayment(n, c.id, { id: over ? `pay_${c.id}_audela_${today}` : `pay_${c.id}_${ahead ? "avance_" : ""}${item.date}`, date: ahead ? paidOn : item.date, amount: paid / 100, ...how, label: item.label, kind: /** @type {any} */ (item.kind),
      ...(ahead ? { ahead: true } : { of: item.of || item.date }), ...(over ? { over: { n: item.count || 0, start: c.billing.start } } : {}) }, now);
    const p = arr(/** @type {Client} */ (clientOf(n, c.id)).billing.payments).slice(-1)[0]; // tel qu'il est écrit : son identifiant a pu changer
    if (over) n = topUp(n, c.id, item.count || 0);
    if (rest > 0 && keep) n = pushPayment(n, c.id, restPayment(c, p, rest), now);
  }
  return n;
});

/**
 * Ce qui manquait à l'argent d'une séance retirée (`kept`) est payé, en tout ou en partie : il l'attend avec lui, et règlera la même
 * séance. @param {World} w @param {Client} c @param {string} id @param {{ paid: number, left: number }} m centimes
 * @param {Partial<Payment>} how @param {number} now @returns {World}
 */
function completeKept(w, c, id, { paid, left }, how, now) {
  const p = paymentsOf(c).find(q => q.id === id), mine = new Set(p ? familyOf(c, p).map(q => q.id) : []);
  if (!p) return w;
  const n = setClient(w, c.id, x => ({ ...x, billing: { ...x.billing, payments: arr(x.billing.payments).map(q => {
    if (!q || !mine.has(q.id) || (q.owing === undefined && q.id !== id)) return q;
    const { owing, ...same } = q;
    return q.id === id && left > 0 ? { ...same, owing: left / 100 } : same;
  }) } }));
  return pushPayment(n, c.id, /** @type {any} */ ({ ...restPayment(c, p, paid), kept: true, ...how }), now);
}

/** Séances en plus ajoutées au forfait, une fois réglées à part : 13 sur 10 devient 13 sur 13, plus rien n'est dû. @param {World} w @param {string} clientId @param {number} count */
const topUp = (w, clientId, count) => setClient(w, clientId, x => ({ ...x, billing: withCount(x.billing, k => { k.total += count; k.carried += count; }) }));

/**
 * Facture à part les séances faites au-delà du forfait (changement de formule, fin du suivi) : un paiement « en attente »
 * au prix de la séance du forfait, et le forfait complété d'autant (elles ne sont plus dues deux fois). `offer` : le coach les
 * offre, rien n'est demandé, et plus aucun écran ne les dit dues. Rien au-delà, ou forfait sans tarif : même monde.
 */
export const billOver = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const it = c ? dueItems(c, todayOf(c, now)).find(x => x.kind === "au_dela" && !x.payment) : null;
  if (!c || !it) return w;
  const n = it.count || 0;
  return topUp(a.offer === true ? w : pushPayment(w, c.id, { id: `pay_${c.id}_audela_${it.date}`, date: it.date, amount: it.cents / 100, status: "en_attente", label: it.label, kind: "au_dela", of: it.date, over: { n, start: c.billing.start } }, now), c.id, n);
});

/**
 * Corrige un paiement (fiche élève, « Paiement du 21 déc. ») : `amount` (0 à 100 000 €), `date` (échéance), `status`,
 * `paidOn` (jour de l'encaissement, jamais dans le futur), `method` (mode de règlement ; null le retire), `label`
 * (vide : gardé). Passé à « payé » sans jour : aujourd'hui ; déjà payé : son jour reste (un vieux paiement sans
 * `paidOn` reste compté à son échéance). Repassé « en attente » ou « en retard » : jour et mode d'encaissement
 * retirés, et ce qui était encore en attente de la même chose le rejoint (un seul paiement, comme avant) ; un autre montant
 * écrit en même temps : le tout ne change pas, ce qui restait à payer suit.
 * Payé avec un montant plus petit que ce qui était en attente : la différence reste due, « (reste) », même échéance
 * (paiement partiel), sauf `rest: false` (soldé). Déjà payé, puis corrigé (RC-01) : le tout ne change pas, le reste suit (100 €
 * sur 130 € corrigés à 130 €, les 30 € s'en vont ; à 80 €, il en reste 50) ; paiement à part : il n'en reste rien, sauf
 * `rest: true`. La feuille écrit ce calcul (`correctionOf`) avant de valider. D'une séance d'avance aussi (VC-03) : ce qui en
 * manque est en attente avec elle, corrigé et retiré comme le reste d'un autre paiement.
 * Échéance repoussée : il règle toujours la même chose (`of`), les échéances suivantes seront demandées aussi (C03).
 * Paiement inconnu, valeur invalide ou rien qui change : même monde.
 */
export const editPayment = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const pays = c && c.billing ? arr(c.billing.payments) : [];
  const old = pays.find(p => p && p.id === a.paymentId);
  const method = methodArg(a.method);
  if (!c || !old || method === false) return w;
  /** @type {Payment} */
  const p = { ...old };
  if (a.amount !== undefined) { if (!inRange(a.amount, 0, 100000)) return w; p.amount = Math.round(a.amount * 100) / 100; }
  if (a.date !== undefined) {
    if (!isKey(a.date)) return w;
    if (a.date !== old.date) Object.assign(p, fixedFor(c, old));
    p.date = a.date;
  }
  if (a.status !== undefined) { if (!["paye", "en_attente", "en_retard"].includes(a.status)) return w; p.status = a.status; }
  if (a.label !== undefined) { if (typeof a.label !== "string") return w; const l = clean(a.label, 80); if (l) p.label = l; }
  if (p.status === "paye") {
    if (a.paidOn !== undefined) { const d = paidOnArg(w, a.paidOn, now); if (!d) return w; p.paidOn = d; }
    else if (old.status !== "paye") p.paidOn = coachDay(w, now);
    if (method) p.method = method;
    else if (method === null) delete p.method;
    if (p.paidOn !== old.paidOn) p.date = onPaidDay(p).date;
  } else { delete p.paidOn; delete p.method; }
  const wasPaid = old.status === "paye", got = cents(p.amount), fix = correctionOf(c, old, got), kin = withRests(pays, old.id);
  let rests = fix.rests, left = fix.was; // ce qu'il en restera à payer
  /** Remis « en attente » : le premier de la suite, s'il l'est aussi, le reprend. @type {Payment|undefined} */
  let into;
  if (p.status === "paye") left = (typeof a.rest === "boolean" ? a.rest : fix.keep) ? fix.left : 0;
  else if (wasPaid && (got === cents(old.amount) || got === fix.whole)) {
    // Remis « en attente » : ce qui en restait dû le rejoint, au lieu de deux paiements pour la même échéance. Le coach a repoussé
    // l'un d'eux : ils restent à part.
    const up = rests.filter(q => !kin.includes(q)), apart = apartOf(c, old, p.date);
    p.amount = (fix.whole - apart) / 100;
    if (apart) rests = rests.filter(q => kin.includes(q));
    else if (up[0] && a.label === undefined) into = { ...up[0], amount: p.amount };
    left = 0;
  // Un autre montant écrit en même temps : le tout ne change pas, rien ne se perd.
  } else if (wasPaid) left = fix.was ? fix.left : 0;
  // Déjà en attente, montant monté : ce qui en restait à payer par ailleurs baisse d'autant.
  else if (got > cents(old.amount)) left = Math.max(0, fix.was - (got - cents(old.amount)));
  // Rien n'est demandé pour l'instant (`onHold`) : ce qui manque reste écrit avec l'argent, une seule fois.
  const holds = onHold(p), holder = (holds && familyOf(c, old).find(q => q.owing !== undefined)) || old;
  if (holds && holder === old && left > 0) p.owing = left / 100; else delete p.owing;
  /** @type {Set<string>} */
  const gone = new Set();
  // Payé en entier par ailleurs : remis « en attente », il ne réclame plus rien, il s'en va.
  if (wasPaid && p.status !== "paye" && !fix.whole) { gone.add(p.id); into = undefined; }
  let list = pays.map(q => (q === old ? p : holds && q === holder && cents(q.owing) !== left ? { ...q, owing: left / 100 } : q));
  if (old.kept && p.status !== "paye") { list = unkeep(c, old, p, left, list, gone); left = 0; }
  if (into) { const home = into; list = list.map(q => (q && q.id === home.id ? home : q)); gone.add(p.id); rests = rests.filter(q => q.id !== home.id); }
  const to = holds ? new Map() : fitRests(rests, left), more = left > 0 && !holds && !rests.length;
  if (!more && !gone.size && !to.size && JSON.stringify(list) === JSON.stringify(pays)) return w;
  const n = setClient(w, c.id, x => ({ ...x, billing: { ...x.billing, payments: withoutPayments(withAmounts(list, to), gone) } }));
  return more ? pushPayment(n, c.id, restPayment(c, p, left), now) : n;
});

/**
 * L'argent d'une séance retirée (`old`) n'est pas arrivé, finalement (`p`, remis « en attente ») : rien n'est dû pour elle. Une
 * autre partie en est payée : ce qui en manque l'attend avec elle, et sera demandé avec la prochaine séance. Sinon, c'est la
 * prochaine séance, demandée d'avance : jamais en retard tant qu'elle n'est pas faite.
 * @param {Client} c @param {Payment} old @param {Payment} p @param {number} left ce qui en manquait en plus (centimes)
 * @param {Payment[]} list @param {Set<string>} gone @returns {Payment[]}
 */
function unkeep(c, old, p, left, list, gone) {
  const all = (cents(p.amount) + left) / 100, other = familyOf(c, old).find(q => q.id !== old.id);
  if (other) { gone.add(p.id); return list.map(q => { if (!q || q.id === p.id || !q.kept || !familyOf(c, old).some(x => x.id === q.id)) return q; const { owing, ...same } = q; return q.id === other.id && all > 0 ? { ...same, owing: all } : same; }); }
  const { kept, of, ...same } = p;
  return list.map(q => (q === p ? { ...same, amount: all, kind: /** @type {const} */ ("seance"), ahead: true, label: p.label === old.label ? AHEAD_LABEL : p.label } : q));
}

/**
 * Ce que règle un paiement, écrit dans le paiement avant de déplacer son échéance : sans ça, un paiement d'avant `kind`
 * vaudrait l'échéance de sa nouvelle date (C03). Saisi à la main et daté d'une échéance : il réglait celle-là ; sinon,
 * c'est un paiement à part. @param {Client} c @param {Payment} p @returns {{ kind?: any, of?: string }}
 */
function fixedFor(c, p) {
  if (p.kind) return {};
  const f = payFor(c, p), b = c.billing;
  if (f.kind !== "libre") return f.of ? { kind: f.kind, of: f.of } : { kind: f.kind };
  return onDueDay(b, p.date) ? { kind: b.formula === "forfait" ? "forfait" : "abonnement", of: p.date } : { kind: "autre" };
}

/**
 * Supprime un paiement (saisi par erreur, en double) : il sort des revenus et de l'export. Ce que devient ce qu'il réglait est
 * dit avant (`removalOf`, charges.js, RC-02) : une échéance mensuelle déjà passée n'est pas recréée ; payée d'avance, elle sera
 * demandée le moment venu ; des séances au-delà du forfait redeviennent dues. Paiement d'une séance : elle est offerte, l'app
 * ne la refacture pas toute seule. Inconnu : même monde.
 */
export const removePayment = cmd((w, a) => {
  const c = clientOf(w, a.clientId);
  const gone = c && c.billing && typeof a.paymentId === "string" ? arr(c.billing.payments).find(p => p && p.id === a.paymentId) : null;
  if (!c || !gone) return w;
  const n = setClient(w, c.id, x => ({ ...x, billing: billingWithout(c, gone) }));
  return gone.logId && (!gone.restOf || !paymentsOf(clientOf(n, c.id)).some(p => p.logId === gone.logId)) ? waiveSession(n, c.id, gone.logId) : n;
});

/**
 * Formule de l'élève : `formula` (mensuel, forfait, seance), `price`, `sessionsTotal` et `sessionsUsed` (forfait),
 * `start`, `nextDue` (prochaine échéance ; `null` la retire). L'échéance garde son jour du mois (`dueDay`) : les
 * suivantes tombent le même jour, bornées à la fin du mois (voir syncBilling). Valeur invalide : même monde.
 * Autre formule (engine/formule.js, VC-09) : le prix de celle d'avant est gardé (`was`), et le forfait quitté aussi (`pack`), avec
 * son compte ; un nouveau forfait le remplace, avec `carry` séances de l'ancien reportées en plus. Le reprendre : `changeFormula`.
 * `unasked` : le prix arrive après l'élève (RC1-01), et ce qui avait commencé sans lui (`unasked`, charges.js) est à payer, déjà payé,
 * ou offert : `{ as: "en_attente"|"paye"|"offert", keys }`.
 */
export const setBilling = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId), late = a.unasked;
  if (!c || (late !== undefined && !(late && ["en_attente", "paye", "offert"].includes(late.as) && Array.isArray(late.keys)))) return w;
  const today = todayOf(c, now);
  /** @type {import("../lib/types.js").Billing} */
  const b = { ...(c.billing || { formula: "mensuel", price: 0, start: today, payments: [] }) };
  if (a.formula !== undefined) { if (!["mensuel", "forfait", "seance"].includes(a.formula)) return w; b.formula = a.formula; }
  if (a.price !== undefined) { if (!inRange(a.price, 0, 100000)) return w; b.price = a.price; }
  if (a.sessionsTotal !== undefined) {
    if (!intIn(a.sessionsTotal, 1, 500)) return w;
    if (a.sessionsTotal !== b.sessionsTotal) delete b.carried; // total redéfini à la main : plus de report à part
    b.sessionsTotal = a.sessionsTotal;
  }
  if (a.sessionsUsed !== undefined) { if (!intIn(a.sessionsUsed, 0, 500)) return w; b.sessionsUsed = a.sessionsUsed; }
  if (a.start !== undefined) { if (!isKey(a.start)) return w; b.start = a.start; }
  if (a.nextDue !== undefined) {
    if (a.nextDue !== null && !isKey(a.nextDue)) return w;
    if (a.nextDue) {
      // Les jours d'échéance d'avant restent connus, pour relire une pause passée (VC-10).
      if (b.formula === "mensuel") b.dueBefore = dueMoved(c.billing && c.billing.formula === "mensuel" ? { ...c.billing, start: b.start } : { start: b.start }, a.nextDue);
      b.payments = movedDue(c, b, a.nextDue);
      b.nextDue = a.nextDue; b.dueDay = Number(a.nextDue.slice(8, 10));
    } else { delete b.nextDue; delete b.dueDay; }
  }
  if (b.formula !== "mensuel" || !arr(b.dueBefore).length) delete b.dueBefore;
  if (a.carry !== undefined && !intIn(a.carry, 0, 500)) return w;
  if (c.billing && b.formula !== c.billing.formula) {
    b.was = formulaWas(c, today);
    const k = c.billing.formula === "forfait" ? keepPack(w, c, today) : null;
    if (k) b.pack = k; else if (c.billing.formula === "forfait" || b.formula === "forfait") delete b.pack;
    if (c.billing.formula === "forfait") { delete b.sessionsTotal; delete b.sessionsUsed; }
  }
  if (b.formula === "forfait" && !isNum(b.sessionsTotal)) b.sessionsTotal = 10;
  if (b.formula === "forfait" && !isNum(b.sessionsUsed)) b.sessionsUsed = 0;
  if (a.carry && b.formula === "forfait" && c.billing && c.billing.formula !== "forfait") { b.sessionsTotal = Math.min(500, /** @type {number} */ (b.sessionsTotal) + a.carry); b.carried = a.carry; }
  // Absences décomptées, chacune une fois (C01) : le compte écrit à la main vaut tel quel ; sinon, celui du forfait, doublons
  // en moins. Celles qui sortent du forfait (autre formule, début déplacé) restent en mémoire : jamais décomptées deux fois.
  const n = forfaitCounted(b);
  if (a.sessionsUsed === undefined && isNum(b.sessionsUsed) && arr(b.absences).length) b.sessionsUsed = n.used;
  /** @type {string[]} */
  let out = [], logs = [];
  if (b.formula !== "forfait") { out = n.absences; logs = arr(b.counted); delete b.carried; delete b.absences; delete b.counted; }
  else {
    // Compte corrigé à la main : les absences gardées sont celles du forfait en cours (depuis son début) et jamais plus
    // que les séances décomptées. Sinon « (dont 1 absence) » survit à une remise à zéro et revient à la séance suivante.
    const used = Math.max(0, Math.round(/** @type {number} */ (b.sessionsUsed)));
    const past = (/** @type {string} */ d) => isKey(b.start) && d < b.start;
    const keep = used > 0 ? n.absences.filter(d => !past(d)).sort().slice(-used) : [];
    out = used > 0 ? n.absences.filter(past) : [];
    if (keep.length) b.absences = keep; else delete b.absences;
    // Compte baissé à la main : les séances qui en sortent ne sont plus proposées ni recomptées (le coach l'a décidé).
    const room = used - keep.length, counted = room > 0 ? arr(b.counted).slice(-room) : [];
    const less = arr(b.counted).filter(id => !counted.includes(id));
    if (counted.length) b.counted = counted; else delete b.counted;
    if (less.length) b.waived = [...arr(b.waived), ...less].slice(-40);
  }
  const memory = forfaitMemory(b, out, logs, today);
  delete b.absencesBefore;
  delete b.countedBefore;
  const priced = setClient(w, c.id, { billing: withWas({ ...b, ...memory }, b.was) });
  return late ? settleUnasked(priced, c.id, late, now) : priced;
});

/** Mois et forfaits offerts gardés en mémoire (les plus récents). */
const KEEP_OFFERED = 24;
/**
 * Ce qui avait commencé sans prix : le même paiement que s'il y était (jamais un deuxième), encaissé à sa date s'il est déjà payé ; offert,
 * il n'est plus proposé. Seulement ce que `unasked` retrouve encore. @param {World} w @param {string} clientId
 * @param {{ as: 'en_attente'|'paye'|'offert', keys: string[] }} a @param {number} now @returns {World}
 */
function settleUnasked(w, clientId, a, now) {
  const c = clientOf(w, clientId), u = c ? unasked(w, c, todayOf(c, now)) : null, list = u ? u.items.filter(x => a.keys.includes(x.key)) : [];
  if (!c || !u || !list.length) return w;
  const b = c.billing, paid = a.as === "paye";
  if (a.as === "offert") return u.kind === "seance" ? list.reduce((n, x) => waiveSession(n, c.id, x.key), w) : setClient(w, c.id, { billing: { ...b, offered: [...arr(b.offered), ...list.map(x => x.key)].slice(-KEEP_OFFERED) } });
  return list.reduce((n, x) => {
    if (u.kind !== "seance") return addPayment(n, { clientId: c.id, amount: b.price, date: x.date, status: a.as, ...(paid ? { paidOn: x.date } : {}), label: u.kind === "forfait" ? boughtLabel(b) : `Abonnement ${deMoisOf(x.date)}`,
      id: `pay_${c.id}_${u.kind === "forfait" ? "forfait_" : ""}${x.date}`, kind: u.kind, of: x.date }, now);
    const m = countSession(n, c.id, x.date, x.key, now, { force: true }), own = paid ? paymentsOf(clientOf(m, c.id)).find(p => p.logId === x.key && p.status !== "paye") : null;
    return own ? markPaid(m, { clientId: c.id, paymentId: own.id, paidOn: x.date }, now) : m;
  }, w);
}

/**
 * Changer de formule depuis la fiche (VC-09) : `setBilling`, et ce qui va avec (engine/formule.js). `resume` : le forfait quitté reprend
 * où il en était, rien n'est redemandé, et les séances faites entre-temps, pas payées, s'en décomptent. `undo` : la formule quittée
 * était une erreur (`freshFormula`) : ce qu'elle demandait ne l'est plus, et les séances faites depuis comptent dans la nouvelle.
 * Rien à reprendre, ou valeur invalide : même monde.
 */
export const changeFormula = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId), b = c && c.billing, undo = a.undo === true;
  if (!c || !b) return w;
  // Une erreur ne laisse rien derrière elle : ni son prix, ni son échéance ; la formule d'avant garde son début.
  const memory = (/** @type {World} */ n, /** @type {import("../lib/types.js").Billing["was"]} */ was, /** @type {string|undefined} */ start) => setClient(n, c.id, x => ({ ...x, billing: withWas({ ...x.billing, ...(start ? { start } : {}) }, was) }));
  const fresh = undo && (a.resume === true || a.formula !== b.formula) ? freshFormula(w, c, now, a.formula) : null, back = fresh && a.formula !== "forfait" && b.was ? b.was[/** @type {"mensuel"|"seance"} */ (a.formula)] : null;
  if (a.resume === true) { const n = resumePack(w, c.id, now, { undo }); return n === w ? w : memory(n, fresh ? b.was : formulaWas(c, todayOf(c, now)), undefined); }
  const from = fresh ? forgetFormula(w, c.id, fresh) : w, n = setBilling(from, a, now);
  return n === from ? w : !fresh ? n : memory(a.formula === "seance" ? recount(n, c.id, fresh.visits, now) : n, b.was, back && isKey(back.start) ? back.start : undefined);
});
/** Le forfait quitté pour une autre formule est réglé (rendu, ou fait autrement) : la fiche ne le garde plus (VC-09). `{ clientId }`. Aucun : même monde. */
export const closePack = cmd((w, a) => (typeof a.clientId === "string" ? settlePack(w, a.clientId) : w));

/**
 * Échéance mensuelle déplacée au `to` : payée d'avance, son paiement la suit, ceux des mois suivants aussi (sinon ils
 * seraient demandés une deuxième fois). Repoussée d'un mois ou plus, c'est l'échéance suivante : chacun reste à la sienne.
 * @param {Client} c @param {import("../lib/types.js").Billing} b @param {string} to @returns {Payment[]}
 */
function movedDue(c, b, to) {
  const from = b.nextDue, was = c.billing && c.billing.formula === "mensuel" && b.formula === "mensuel";
  return was && isKey(from) && to !== from && to < nextDueAfter(/** @type {string} */ (from), dueDayOf(c.billing)) ? shiftDues(c, /** @type {string} */ (from), to) : arr(b.payments);
}

/**
 * Renouvelle le forfait (ou en démarre un) : début aujourd'hui pour l'élève, même nombre de séances et même prix par
 * défaut (`sessionsTotal`, `price` pour changer). Les séances faites au-delà du forfait précédent ne disparaissent jamais
 * (C02) : `over` dit ce qu'elles deviennent, `deduire` (par défaut : le nouveau forfait démarre avec elles), `facturer` (un
 * paiement « en attente » de plus, au prix de la séance de l'ancien forfait) ou `offrir` ; le calcul est celui de
 * `renewPlan`, que la feuille écrit avant de valider. `sessionsUsed` : séances décomptées au départ, fixées à la main ; ce
 * qu'elles ne reprennent pas des séances au-delà est facturé à part. `carry` : séances restantes de l'ancien forfait
 * reportées dans le nouveau (comptées en plus, pas facturées : le paiement reste « Forfait N séances »). `payment` :
 * « en_attente » ou « paye » enregistre le paiement du forfait, daté du début (payé : `paidOn`, comme markPaid) ; absent ou
 * null : aucun paiement. L'échéance (`nextDue`) est retirée : le forfait suivant se prend au renouvellement. Les séances reportées sont notées à part (`carried`) :
 * le renouvellement suivant repart du forfait acheté (10), pas du total gonflé par le report (12). Les absences décomptées
 * de l'ancien forfait restent en mémoire (`absencesBefore`) : remises dans la file, elles ne se décomptent pas deux fois.
 * Forfait déjà commencé ou renouvelé aujourd'hui : refusé (même monde), pour qu'un deuxième geste ne double jamais les
 * séances ; une correction passe par `setBilling`. Suivi terminé ou valeur invalide : même monde.
 */
export const renewForfait = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || c.status === "termine") return w;
  const b = c.billing;
  const was = !!b && b.formula === "forfait";
  const start = todayOf(c, now);
  if (was && b.start === start) return w;
  const base = was && isNum(b.sessionsTotal) ? b.sessionsTotal - (intIn(b.carried, 1, 500) ? /** @type {number} */ (b.carried) : 0) : 0;
  const total = a.sessionsTotal !== undefined ? a.sessionsTotal : intIn(base, 1, 500) ? base : 10;
  const price = a.price !== undefined ? a.price : b && inRange(b.price, 0, 100000) ? b.price : 0;
  const carry = a.carry !== undefined ? a.carry : 0;
  if (a.over !== undefined && !["deduire", "facturer", "offrir"].includes(a.over)) return w;
  if (!intIn(total, 1, 500) || !inRange(price, 0, 100000) || !intIn(carry, 0, 500) || total + carry > 500) return w;
  const plan = renewPlan(b, { total, carry, over: a.over, used: a.sessionsUsed });
  const used = plan.used;
  if (!intIn(used, 0, 500)) return w;
  const pay = a.payment === undefined || a.payment === null ? null : a.payment;
  if (pay !== null && pay !== "en_attente" && pay !== "paye") return w;
  const uses = was ? forfaitUses(w, c, plan.choice === "offrir" ? plan.over : 0) : { absences: [], logs: [] };
  const memory = forfaitMemory(b, uses.absences, uses.logs, start);
  let n = setClient(w, c.id, x => {
    /** @type {import("../lib/types.js").Billing} */
    const nb = { ...(x.billing || { payments: [] }), formula: "forfait", price, sessionsTotal: total + carry, sessionsUsed: used, start };
    delete nb.nextDue;
    delete nb.dueDay;
    delete nb.absences; // absences décomptées : celles de l'ancien forfait
    delete nb.counted;
    delete nb.absencesBefore;
    delete nb.countedBefore;
    delete nb.pack; // renouvelé depuis une autre formule : le nouveau forfait remplace l'ancien
    if (carry > 0) nb.carried = carry;
    else delete nb.carried;
    return { ...x, billing: { ...nb, ...memory } };
  });
  if (pay && price > 0) {
    const m = addPayment(n, { clientId: c.id, amount: price, date: start, status: pay, paidOn: a.paidOn, label: `Forfait ${plural(total, "séance")}`, id: `pay_${c.id}_forfait_${start}`, kind: "forfait", of: start }, now);
    if (m === n) return w;
    n = m;
  }
  // Séances de l'ancien forfait facturées à part : leur paiement, au prix de sa séance.
  if (plan.extra > 0) {
    n = pushPayment(n, c.id, { id: `pay_${c.id}_audela_${start}`, date: start, amount: plan.extra, status: "en_attente", label: overLabel(plan.billed), kind: "au_dela", of: start }, now);
  }
  return n;
});

/**
 * Facturation qui avance avec le temps (appelée par `syncWorld`), au jour du coach :
 * - mensuel : chaque échéance atteinte (`nextDue` ≤ aujourd'hui) devient un paiement « en attente » daté de
 *   l'échéance (« Abonnement de janvier », id `pay_<élève>_<date>`, comme la démo), puis `nextDue` passe au mois
 *   suivant, même jour (`dueDay`). App fermée longtemps : 12 échéances rattrapées au plus (DUE_CATCHUP), les plus récentes.
 * - forfait : l'échéance posée à l'invitation devient le paiement du forfait, puis `nextDue` est retiré (le forfait
 *   suivant se prend au renouvellement, `renewForfait`).
 * - Jamais de doublon, jamais d'oubli : une échéance déjà réglée d'avance, ou déjà demandée, l'est par SON paiement
 *   (`dueCovered`, payments.js) ; celui d'une autre échéance, repoussé au même jour, n'en tient pas lieu (C03). Prix à 0 :
 *   l'échéance avance, sans paiement.
 * - En pause (pause.js) : une échéance mensuelle qui tombe pendant la pause, avant la reprise prévue (sans date :
 *   toutes), avance sans paiement (abonnement suspendu), même rattrapée après la reprise ; celles d'après la reprise
 *   prévue sont demandées. Payée d'avance, l'échéance suspendue compte pour la première demandée ensuite. Le forfait
 *   attend la reprise. L'échéance suspendue du jour même n'avance que le lendemain : une reprise aujourd'hui la demande
 *   (VC-10). Suivi terminé, invitation pas encore ouverte : rien.
 * - Invité arrivé après sa première échéance (aucune autre échéance encore) : elle passe au jour de son arrivée, avec son
 *   paiement si elle est déjà réglée d'avance.
 * - Séances retirées ou rouvertes, doublons d'un ancien monde : remis au propre d'abord (`tidyMoney`, charges.js).
 * Idempotent : même monde s'il n'y a rien à faire.
 * @param {World} world @param {string} clientId @param {number} now @returns {World}
 */
export const syncBilling = (world, clientId, now) => advanceDues(tidyMoney(world, clientId, now), clientId, now);

/** Échéances atteintes (voir `syncBilling`). @param {World} world @param {string} clientId @param {number} now @returns {World} */
function advanceDues(world, clientId, now) {
  const c = clientOf(world, clientId);
  const b = c && c.billing;
  if (!c || !b || !isKey(b.nextDue) || c.status === "termine" || (b.formula !== "mensuel" && b.formula !== "forfait")) return world;
  const today = coachDay(world, now);
  let due = /** @type {string} */ (b.nextDue);
  if (due > today) return world;
  if (awaitingInvite(c, daysOf(world, c.id))) return holdRest(world, c, due, today);
  const paused = c.status === "en_pause";
  if (paused && b.formula === "forfait") return world;
  let w = world;
  let day = dueDayOf(b);
  const jAt = c.invite && isNum(c.invite.joinedAt) ? c.invite.joinedAt : null;
  // Première échéance d'un invité : le jour de son arrivée. Un paiement noté avant pour autre chose n'y change rien ; ceux
  // notés d'avance pour elle, et pour les mois suivants, la suivent (le premier au jour de l'arrivée, le suivant un mois après…).
  const past = jAt !== null && arr(b.payments).some(p => { const f = payFor(c, p); return ["abonnement", "forfait", "libre"].includes(f.kind) && !(f.of && f.of >= due); });
  if (jAt !== null && !past) {
    const jk = dayKeyOf(jAt, coachTzOf(world));
    if (jk > due && jk <= today) {
      if (arr(b.payments).length) { const list = shiftDues(c, due, jk); w = setClient(w, c.id, x => ({ ...x, billing: { ...x.billing, payments: list } })); }
      due = jk;
      day = Number(jk.slice(8, 10));
    }
  }
  /** @type {string[]} */
  const dues = [];
  let next = due;
  // Échéance du jour, suspendue par la pause en cours : une reprise aujourd'hui la demandera (VC-10).
  const waits = (/** @type {string} */ k) => paused && k === today && dueSuspended(c, k);
  if (b.formula === "forfait") dues.push(due);
  else for (let i = 0; next <= today && !waits(next) && i < 2400; i++) { dues.push(next); next = nextDueAfter(next, day); }
  if (next === b.nextDue && !dues.length) return world;
  const amount = inRange(b.price, 0, 100000) ? b.price : 0;
  for (const k of dues.slice(-DUE_CATCHUP)) {
    const cur = /** @type {Client} */ (clientOf(w, c.id));
    if (b.formula === "mensuel" && dueSuspended(c, k)) {
      // Payée d'avance, et le suivi est en pause ce jour-là : son paiement attend la première échéance demandée ensuite.
      if (duePaid(cur, k)) w = parkDue(w, c.id, paymentsOfDue(cur, k));
      continue;
    }
    if (dueCovered(cur, k)) continue;
    const [kept] = b.formula === "mensuel" ? paidAhead(cur) : [];
    if (kept) { w = unparkDue(w, c.id, kept, k, now); continue; }
    if (!(amount > 0)) continue;
    const label = b.formula === "forfait" ? forfaitLabel(b) : `Abonnement ${deMoisOf(k)}`;
    w = addPayment(w, { clientId: c.id, amount, date: k, status: "en_attente", label, id: `pay_${c.id}_${k}`, kind: b.formula === "forfait" ? "forfait" : "abonnement", of: k }, now);
  }
  return setClient(w, c.id, x => {
    const nb = { ...x.billing };
    if (b.formula === "forfait") { delete nb.nextDue; delete nb.dueDay; } else { nb.nextDue = next; nb.dueDay = day; }
    return { ...x, billing: nb };
  });
}

/**
 * Invitation pas encore ouverte : rien n'est dû avant l'arrivée. Ce qui reste de la première échéance, payée en partie
 * d'avance (un acompte), attend donc sans jamais être en retard. @param {World} w @param {Client} c @param {string} due @param {string} today @returns {World}
 */
function holdRest(w, c, due, today) {
  const ids = new Set(paymentsOfDue(c, due).filter(p => dueOnArrival(c, p) && p.date < today).map(p => p.id));
  if (!ids.size) return w;
  return setClient(w, c.id, x => ({ ...x, billing: { ...x.billing, payments: arr(x.billing.payments).map(p => (p && ids.has(p.id) ? { ...p, date: today } : p)) } }));
}

/**
 * Échéance suspendue par la pause et déjà payée d'avance : ses encaissements attendent la première demandée ensuite. Payée en
 * partie : ce qui en restait n'est pas demandé pendant la pause, son montant est gardé avec elle (`owing`).
 * @param {World} w @param {string} clientId @param {Payment[]} list ses paiements @returns {World}
 */
function parkDue(w, clientId, list) {
  const paid = list.filter(p => p.status === "paye"), open = new Set(list.filter(p => p.status !== "paye").map(p => p.id));
  const owing = list.reduce((n, p) => n + (open.has(p.id) ? cents(p.amount) : 0), 0) / 100, first = paid.find(p => !p.restOf) || paid[0];
  const n = moveDuePayments(w, clientId, paid, null);
  return !owing ? n : setClient(n, clientId, x => ({ ...x, billing: { ...x.billing, payments: arr(x.billing.payments).filter(p => !(p && open.has(p.id))).map(p => (p && p.id === first.id ? { ...p, owing } : p)) } }));
}
/** La première échéance demandée après la pause (`to`) prend le paiement d'avance `kept` ; ce qui en restait dû est demandé avec elle. @param {World} w @param {string} clientId @param {Payment} kept @param {string} to @param {number} now @returns {World} */
function unparkDue(w, clientId, kept, to, now) {
  const n = moveDuePayments(w, clientId, withRests(arr(/** @type {Client} */ (clientOf(w, clientId)).billing.payments), kept.id), to);
  if (!kept.owing) return n;
  const m = setClient(n, clientId, x => ({ ...x, billing: { ...x.billing, payments: arr(x.billing.payments).map(p => { if (!p || p.id !== kept.id) return p; const { owing, ...q } = p; return q; }) } }));
  const c = /** @type {Client} */ (clientOf(m, clientId));
  return pushPayment(m, clientId, restPayment(c, /** @type {Payment} */ (arr(c.billing.payments).find(p => p && p.id === kept.id)), cents(kept.owing)), now);
}

/** Ces paiements règlent désormais l'échéance du `to` (null : ils attendent la première demandée après la pause), voir `onDue`. @param {World} w @param {string} clientId @param {Payment[]} list @param {string|null} to @returns {World} */
function moveDuePayments(w, clientId, list, to) {
  const mine = new Set(list.map(p => p.id));
  return mine.size ? setClient(w, clientId, x => ({ ...x, billing: { ...x.billing, payments: arr(x.billing.payments).map(p => (p && mine.has(p.id) ? onDue(x.billing, p, to) : p)) } })) : w;
}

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

/** Modifie une note privée (`text`, 4 000 caractères) : `editedAt` posé, date de création gardée. Vide, inchangée ou inconnue : même monde. */
export const editNote = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const text = cleanText(a.text, 4000);
  const note = c ? arr(c.notes).find(n => n && n.id === a.noteId) : null;
  if (!c || !note || !text || note.text === text) return w;
  return setClient(w, c.id, { notes: arr(c.notes).map(n => (n === note ? { ...n, text, editedAt: now } : n)) });
});

/**
 * Statut du suivi : `actif`, `en_pause` (`until` : jour de reprise prévu, facultatif, après aujourd'hui), `termine`
 * (par le coach : `endedBy: "coach"`, `endedAt`). Reprise : la pause et la fin sont effacées. Même statut (sans
 * nouveau jour de reprise) ou valeur invalide : même monde.
 * Pause (pause.js, NC-07) : `pausedOn` est son premier jour ; une pause ou une fin qui se termine est gardée dans
 * `breaks` (`[premier jour, jour de la reprise)`) : jours neutres dans l'agenda et les bilans, échéances suspendues,
 * élèves actifs d'un mois passé. Le programme attend l'élève : ses semaines et le cycle suivant déjà prévu reculent
 * d'autant (`progressOf`, `moveNextCycle`). À la reprise, l'échéance du jour est demandée tout de suite, avec ce qui attendait
 * (`syncBilling`, VC-10). Avec un coach, le fil le dit (l'élève et le coach le voient) : la pause et sa
 * reprise prévue, une date de reprise changée, la reprise et la séance qui vient. Juste après la pause (rien d'autre dans le
 * fil, moins de 30 min), une date changée corrige ce message, une reprise le retire (une hésitation n'envoie pas trois
 * messages).
 */
export const setClientStatus = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !["actif", "en_pause", "termine"].includes(a.status) || isErased(c)) return w; // compte effacé : plus rien à reprendre
  const today = todayOf(c, now);
  const until = a.status === "en_pause" && a.until !== undefined && a.until !== null && a.until !== "" ? a.until : null;
  if (until !== null && (!isKey(until) || until <= today)) return w;
  if (c.status === a.status && (a.status !== "en_pause" || (c.pausedUntil || null) === until)) return w;
  const was = c.status || "actif";
  // Période sans suivi qui se termine : une pause (reprise, ou fin du suivi), ou une fin (reprise).
  const offFrom = was === "en_pause" && a.status !== "en_pause" ? pauseStart(c, daysOf(w, c.id), today)
    : was === "termine" && a.status !== "termine" && isNum(c.endedAt) ? dayKeyOf(/** @type {number} */ (c.endedAt), tzOf(c)) : null;
  const since = was === "en_pause" ? pauseStart(c, daysOf(w, c.id), today) : offFrom;
  const moved = moveNextCycle(setClient(w, c.id, x => {
    /** @type {Client} */
    const n = { ...x, status: a.status };
    if (until) n.pausedUntil = until;
    else delete n.pausedUntil;
    if (a.status !== "en_pause") delete n.pausedOn;
    else if (was !== "en_pause") n.pausedOn = today;
    if (offFrom && offFrom < today) n.breaks = [...breaksOf(x), { from: offFrom, to: today }].slice(-MAX_BREAKS);
    if (a.status === "termine") { n.endedBy = "coach"; n.endedAt = now; }
    else { delete n.endedBy; delete n.endedAt; }
    return n;
  }), c, today, since);
  const n = a.status === "actif" ? syncBilling(moved, c.id, now) : moved;
  const coach = coachName(n);
  if (!coach || a.status === "termine") return n;
  const thread = arr(n.messages).filter(m => m && m.clientId === c.id);
  const last = thread[thread.length - 1];
  const fresh = last && last.kind === "evenement" && last.from === "app" && last.pause && now - last.at >= 0 && now - last.at <= MOVE_MERGE_MS ? last : null;
  // `start` : le mot du début de la pause (« Léa a mis le suivi en pause… »), pas celui d'une date changée.
  const freshStart = !!(fresh && fresh.pause && fresh.pause.start);
  if (a.status === "en_pause") {
    const start = fresh ? freshStart : was !== "en_pause";
    const text = start ? pauseEventText(coach, until) : pauseDateText(coach, until);
    if (fresh) {
      /** @type {Message} */
      const m = { ...fresh, at: now, text, pause: start ? { until, start: true } : { until } };
      delete m.seenAt;
      return { ...n, messages: arr(n.messages).map(x => (x === fresh ? m : x)) };
    }
    return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, pause: start ? { until, start: true } : { until } }, now);
  }
  // Reprise juste après le début de la pause : le mot de la pause est retiré, rien d'autre (une hésitation). Juste
  // après une date changée : ce mot-là est retiré, et la reprise est dite (le début de la pause reste dans le fil).
  if (freshStart) return { ...n, messages: arr(n.messages).filter(x => x !== fresh) };
  const back = fresh ? { ...n, messages: arr(n.messages).filter(x => x !== fresh) } : n;
  // Reprise : la séance qui vient, d'après l'agenda (aujourd'hui, ou la prochaine).
  const program = programFor(back, c.id);
  const ag = program ? agenda(/** @type {Client} */ (clientOf(back, c.id)), program, daysOf(back, c.id), rulesOf(back, c.id), now, { decisions: back.decisions }) : null;
  const td = ag ? ag.today : null;
  const next = !ag || !td ? null : td.kind === "seance" && !td.optional && !td.inProgress && td.name ? { date: today, name: td.name } : ag.next;
  // Deux semaines ou plus sans séance : les premières sont allégées (engine/reprise.js), on le dit aux deux.
  const rep = next && rulesOf(back, c.id).reprise !== "meme" ? repriseOf(daysOf(back, c.id), next.date) : null;
  const soft = !!rep && !!next && rep.back === next.date;
  const nx = /** @type {Client} */ (clientOf(back, c.id)).nextProgram;
  const np = nx && nx.startsOn > today ? arr(back.programs).find(p => p && p.id === nx.programId) : null;
  const cycle = nx && np ? { name: np.name, startsOn: nx.startsOn } : null;
  return addMessage(back, { clientId: c.id, from: "app", at: now, kind: "evenement", text: resumeEventText(coach, next, { soft, cycle }) }, now);
});

/**
 * L'élève arrête son suivi (K2) : `status: "termine"`, `endedBy: "eleve"`, `endedAt`, événement « Julie a arrêté son
 * suivi. » dans le fil ; la carte Activité du coach en découle. Déjà terminé, ou pas de coach : même monde.
 * Pour continuer seul, l'app construit ensuite son monde solo avec `soloWorldFrom`.
 */
export const leaveCoach = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !w.coach || c.status === "termine") return w;
  // Partie pendant une pause : la pause finit là, et reste une période sans suivi (`breaks`, comme `setClientStatus`).
  const today = todayOf(c, now), off = pauseStart(c, daysOf(w, c.id), today);
  const n = setClient(w, c.id, x => {
    const { pausedOn, pausedUntil, ...rest } = x;
    /** @type {Client} */
    const y = { ...rest, status: /** @type {const} */ ("termine"), endedBy: /** @type {const} */ ("eleve"), endedAt: now };
    if (off && off < today) y.breaks = [...breaksOf(x), { from: off, to: today }].slice(-MAX_BREAKS);
    return y;
  });
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: `${c.firstName || "L'élève"} a arrêté son suivi.` }, now);
});

/**
 * L'élève reprend un suivi arrêté par erreur (ELV-11) : `{ clientId }`. Les mêmes règles qu'une reprise par le coach (jours sans suivi neutres,
 * reprise allégée), dit dans le fil comme le geste de l'élève. Suivi terminé par le coach, ou en cours : même monde.
 */
export const rejoinCoach = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !w.coach || c.status !== "termine" || c.endedBy !== "eleve") return w;
  const n = setClientStatus(w, { clientId: c.id, status: "actif" }, now);
  if (n === w) return w;
  const said = new Set(arr(w.messages));
  return addMessage({ ...n, messages: arr(n.messages).filter(m => said.has(m)) }, { clientId: c.id, from: "app", at: now, kind: "evenement", text: `${c.firstName || "L'élève"} reprend son suivi : l'arrêt était une erreur.` }, now);
});

/**
 * Monde solo d'un élève qui continue sans coach (K2) : son profil, son programme courant (qui devient le sien), toutes
 * ses journées (séances, séries, repas, poids, forme, cycle), ses réponses santé et ses échanges privés avec
 * l'assistant. Jamais : notes du coach, paiements, facturation, autres élèves, fil avec le coach, bilans, décisions,
 * cartes, brouillons, invitation. Fonction pure ; null si l'élève est inconnu.
 * @param {World} world @param {string} clientId @param {number} now @returns {World|null}
 */
export function soloWorldFrom(world, clientId, now) {
  const c = world && clientOf(world, clientId);
  if (!c || !isNum(now)) return null;
  const today = todayOf(c, now);
  const p = programFor(world, c.id);
  /** @type {Program|null} */
  let program = null;
  if (p) {
    const { templateId, templateVersion, templateItems, templateHead, templateSessions, ...own } = /** @type {any} */ (p);
    program = { ...own, clientId: c.id };
  }
  const { invite, notes, billing, tags, endedBy, endedAt, provisionalName, coachDays, format, formats, targets, ...rest } = /** @type {any} */ (c);
  const h = c.health || { answers: {}, date: "", flagged: false, zones: [] };
  /** @type {any} */
  const health = { answers: { ...(h.answers || {}) }, date: h.date || "", flagged: !!h.flagged, zones: arr(h.zones).map(z => ({ ...z })) };
  // Ce que l'élève a dit de sa santé la suit (feu vert et sa date, « J'en ai parlé », « je ne sais pas », une grossesse écrite dans le fil).
  for (const k of ["unsure", "words", "cleared", "talked", "whereUnsure", "said", "careAt"]) if (/** @type {any} */ (h)[k] !== undefined) health[k] = JSON.parse(JSON.stringify(/** @type {any} */ (h)[k]));
  const { lastCoachView, ...consent } = /** @type {any} */ (c.consent || {});
  /** @type {any} */
  const me = {
    ...rest, status: "actif", format: "distance", programId: program ? program.id : "", health, consent: { ...consent, grantedAt: now },
    billing: { formula: "mensuel", price: 0, start: today, payments: [] }, notes: [], tags: [],
  };
  // Les jours en pause, ou depuis la fin du suivi, restent des jours sans suivi, comme à une reprise par le coach
  // (`setClientStatus`) : rien n'y est manqué, et le programme reprend là où l'élève l'a laissé (l'app le lui a dit).
  const offFrom = c.status === "en_pause" ? pauseStart(c, daysOf(world, c.id), today)
    : c.status === "termine" && isNum(c.endedAt) ? dayKeyOf(/** @type {number} */ (c.endedAt), tzOf(c)) : null;
  delete me.pausedOn;
  delete me.pausedUntil;
  if (offFrom && offFrom < today) me.breaks = [...breaksOf(c), { from: offFrom, to: today }].slice(-MAX_BREAKS);
  // Cible chiffrée fixée par le coach : elle reste à l'élève, qui la voit déjà.
  if (targets) me.targets = { ...targets };
  // Les réglages prudents du coach restent (seuil de douleur plus bas, séance manquée). La montée des charges redevient
  // automatique : plus personne pour donner un accord ; les hausses qu'il a écartées le restent jusqu'à la prochaine fois
  // que l'exercice est fait (VE-15).
  const R = rulesOf(world, c.id), std = normRules(null);
  const rules = cleanClientRules({ ...(R.painThreshold < std.painThreshold ? { painThreshold: R.painThreshold } : {}), ...(R.missed !== std.missed ? { missed: R.missed } : {}) });
  if (rules) me.rules = rules; else delete me.rules;
  const refused = arr(world.decisions).filter(d => d && d.clientId === c.id && d.family === "progression" && (d.status === "refusee" || d.status === "annulee")).map(d => ({ ...d }));
  const mine = world.assistant && Array.isArray(world.assistant[c.id]) ? world.assistant[c.id].filter(t => t && typeof t.id === "string").map(t => ({ ...t })) : [];
  /** @type {World} */
  const out = {
    v: 1, ns: "solo", createdAt: now, coach: null, clients: [me], programs: program ? [program] : [],
    days: { [c.id]: ownDays(daysOf(world, c.id)) }, messages: [], checkins: [], decisions: refused, cards: {}, me: { clientId: c.id },
  };
  if (mine.length) out.assistant = { [c.id]: mine };
  if (world.appVersion) out.appVersion = world.appVersion;
  if (world.ns === "suivi") out.real = true;
  return out;
}

/**
 * Journées de l'élève pour son monde solo : tout est gardé, sauf la note écrite par le coach sur une séance qu'il a
 * notée en présentiel. @param {Record<string, Day>} days @returns {Record<string, Day>}
 */
function ownDays(days) {
  /** @type {Record<string, Day>} */
  const out = {};
  for (const [k, d] of Object.entries(days || {})) {
    if (!d || typeof d !== "object") continue;
    const { rdv, ...own } = d, logs = logsOf(d), day = rdv ? own : d; // un rendez-vous gardé attend la réponse d'un coach (rdv.js) : plus de coach, plus de question
    out[k] = logs.some(l => l.by === "coach" && l.note) ? { ...day, sessions: logs.map(l => { if (l.by !== "coach" || !l.note) return l; const { note, ...x } = l; return x; }) } : day;
  }
  return out;
}

const GOALS = ["remise_en_forme", "perte_de_poids", "prise_de_muscle", "force", "course", "sante_bien_etre", "performance"];
/** Nom d'un objectif (« Prise de muscle »). @param {string} type */
const goalName = type => (GOAL_LIST.find(g => g.id === type) || { label: "Remise en forme" }).label;

/**
 * Fiche de l'élève, par le coach : `{ clientId, patch: { … } }`, ou les mêmes champs directement à côté de `clientId`
 * (`{ clientId, nutrition: "macros" }`). Champs : firstName, lastName, level, goal, weekly, habits, tags, timezone,
 * heightCm et birthYear (null les efface), format, sex, `phone` (numéro, écrit comme on veut ; null ou "" l'efface), `equipment` (matériel : ids de EQUIPMENT, null l'efface), `nutrition` (mode K6 : « aucune » | « habitudes » | « calories » | « macros » ;
 * null : défaut du niveau), `targets` (cible fixée par le coach, ou par l'élève avec `by: "eleve"` : `{ kcal 800–8000, protein 0–500 }`, null l'efface),
 * `coachDays` (hybride : jours 1–7 des séances en présentiel, K8 ; null l'efface). Une valeur invalide : même monde.
 * Ce qui change en route ne réécrit pas le passé (engine/fiche.js) : format, jours avec le coach et niveau valent dès
 * aujourd'hui, les jours d'avant gardent les leurs ; un nouveau prénom passe dans tout ce que l'app a écrit ; un niveau
 * changé garde le suivi des repas tel qu'il était. `goal` : `{ type, label?, targetKg? }`, `targetKg: null` retire le poids
 * visé (absent : gardé si le type ne change pas). `habits` : la liste entière (habits.js : huit au plus, sans doublon). `tell: true`,
 * à côté de `patch` : l'élève lit dans le fil ce qui change pour lui (format, niveau, objectif, habitudes, taille, âge, sexe).
 */
export const updateClient = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const p = a.patch && typeof a.patch === "object" ? a.patch : a;
  if (!c || !p || typeof p !== "object") return w;
  /** @type {any} */
  const o = {};
  /** @type {string[]} */
  const drop = [];
  if (p.firstName !== undefined) { const v = properName(clean(p.firstName, 40)); if (!v) return w; o.firstName = v; if (/** @type {any} */ (c).provisionalName) drop.push("provisionalName"); }
  if (p.lastName !== undefined) o.lastName = clean(p.lastName, 60);
  if (p.phone !== undefined) { if (p.phone === null || p.phone === "") drop.push("phone"); else { const v = cleanPhone(p.phone); if (!v) return w; o.phone = v; } }
  if (p.level !== undefined) { if (!["essentiel", "complet", "expert"].includes(p.level)) return w; o.level = p.level; }
  if (p.goal !== undefined) {
    if (!p.goal || !GOALS.includes(p.goal.type)) return w;
    const was = c.goal || /** @type {any} */ ({}), kept = p.goal.type === was.type, kg = p.goal.targetKg;
    o.goal = { type: p.goal.type, label: clean(p.goal.label, 120) || (kept && was.label) || goalName(p.goal.type) };
    if (inRange(kg, 30, 300)) o.goal.targetKg = kg;
    else if (kg === undefined && kept && isNum(was.targetKg)) o.goal.targetKg = was.targetKg;
  }
  if (p.weekly !== undefined) { if (!p.weekly || !intIn(p.weekly.day, 1, 7)) return w; o.weekly = { day: p.weekly.day }; }
  if (p.habits !== undefined) { if (!Array.isArray(p.habits)) return w; o.habits = cleanHabits(p.habits); }
  /** @param {any} t */
  const targetsOf = t => {
    const ok = (/** @type {unknown} */ v, /** @type {number} */ hi) => v === undefined || v === null || inRange(v, 0, hi);
    if (!inRange(t && t.kcal, 800, 8000) || !ok(t.protein, 500) || !ok(t.carbs, 1200) || !ok(t.fat, 500)) return null;
    return { kcal: Math.round(t.kcal), protein: isNum(t.protein) ? Math.round(t.protein) : 0, ...(t.carbs > 0 ? { carbs: Math.round(t.carbs) } : {}), ...(t.fat > 0 ? { fat: Math.round(t.fat) } : {}), ...(t.by === "eleve" ? { by: "eleve" } : {}) };
  };
  if (p.nutrition !== undefined) {
    if (p.nutrition === null) drop.push("nutrition", "nutritionSet");
    else if (isNutritionMode(p.nutrition)) { o.nutrition = p.nutrition; o.nutritionSet = true; }
    else if (typeof p.nutrition === "object") {
      // Ancienne forme : une cible chiffrée. Elle devient `targets`, et le mode passe aux chiffres s'il n'y était pas.
      const t = targetsOf(p.nutrition);
      if (!t) return w;
      o.targets = t;
      const m = nutritionModeOf(c);
      o.nutrition = m === "macros" ? "macros" : "calories";
    } else return w;
  }
  if (p.targets !== undefined) {
    if (p.targets === null) drop.push("targets");
    else { const t = targetsOf(p.targets); if (!t) return w; o.targets = t; }
  }
  if (p.coachDays !== undefined) {
    if (p.coachDays === null) drop.push("coachDays");
    else {
      if (!Array.isArray(p.coachDays) || p.coachDays.some((/** @type {unknown} */ d) => !intIn(d, 1, 7))) return w;
      o.coachDays = [...new Set(/** @type {number[]} */ (p.coachDays))].sort((x, y) => x - y);
    }
  }
  if (p.tags !== undefined) { if (!Array.isArray(p.tags)) return w; o.tags = p.tags.map((/** @type {unknown} */ t) => clean(t, 30)).filter(Boolean).slice(0, 12); }
  if (p.timezone !== undefined) { if (!validTz(p.timezone)) return w; o.timezone = p.timezone; }
  if (p.heightCm !== undefined) { if (p.heightCm === null) drop.push("heightCm"); else { if (!inRange(p.heightCm, 100, 250)) return w; o.heightCm = Math.round(p.heightCm); } }
  if (p.format !== undefined) { if (!["distance", "presentiel", "hybride"].includes(p.format)) return w; o.format = p.format; }
  if (p.birthYear !== undefined) { if (p.birthYear === null) drop.push("birthYear"); else { if (!intIn(p.birthYear, 1920, 2015)) return w; o.birthYear = p.birthYear; } }
  if (p.sex !== undefined) { if (!["F", "M", "X"].includes(p.sex)) return w; o.sex = p.sex; }
  // Matériel sous la main (ids de EQUIPMENT ; liste vide : rien, le poids du corps). Dit par l'élève dans « Remplacer ».
  if (p.equipment !== undefined) {
    if (p.equipment === null) drop.push("equipment");
    else {
      if (!Array.isArray(p.equipment) || p.equipment.length > EQUIPMENT.length || p.equipment.some((/** @type {unknown} */ x) => !EQUIPMENT.some(e => e.id === x))) return w;
      o.equipment = EQUIPMENT.map(e => e.id).filter(id => p.equipment.includes(id));
    }
  }
  // Règles propres à cet élève (CP-31) : seuil de douleur, montée des charges, séance manquée, version courte. Le patch se fond dans les
  // règles qu'il a déjà ; une clé à null revient à la règle du coach ; `rules: null` les efface toutes. Un seuil de douleur
  // changé ne vaut que pour la suite, et l'élève le lit dans le fil (seuil.js).
  if (p.rules !== undefined) {
    if (p.rules === null) drop.push("rules");
    else {
      if (typeof p.rules !== "object" || Array.isArray(p.rules)) return w;
      for (const [k, v] of Object.entries(p.rules)) {
        if (v === null) continue;
        if (k === "painThreshold" && !intIn(v, 1, 10)) return w;
        if ((k === "autoProgression" || k === "short") && typeof v !== "boolean") return w;
        if (k === "missed" && !["decaler", "sauter", "rattraper_weekend"].includes(/** @type {any} */ (v))) return w;
        if (!["painThreshold", "autoProgression", "missed", "short"].includes(k)) return w;
      }
      /** @type {any} */
      const merged = { ...(/** @type {any} */ (c).rules || {}) };
      for (const [k, v] of Object.entries(p.rules)) { if (v === null) delete merged[k]; else merged[k] = v; }
      const r = cleanClientRules(merged);
      if (r) o.rules = r; else drop.push("rules");
    }
  }
  const cur = /** @type {any} */ (c);
  const changed = Object.keys(o).some(k => JSON.stringify(cur[k]) !== JSON.stringify(o[k])) || drop.some(k => k in cur);
  if (!changed) return w;
  // Le suivi des repas ne dépend pas du niveau : celui d'avant reste, même s'il venait du niveau par défaut.
  if (o.level && o.level !== c.level && p.nutrition === undefined && cur.nutrition === undefined) o.nutrition = nutritionModeOf(c);
  if (o.format && o.format !== c.format && p.tags === undefined && arr(c.tags).length) o.tags = tagsAfterFormat(c.tags);
  let n = setClient(w, c.id, x => {
    const n = /** @type {any} */ ({ ...x, ...o });
    for (const k of drop) delete n[k];
    return keepFiche(x, n, todayOf(x, now), awaitingInvite(x, daysOf(w, x.id)));
  });
  if (o.firstName && o.firstName !== c.firstName) n = renameTexts(n, c.id, c.firstName, o.firstName);
  if (o.goal && c.goal && o.goal.type !== c.goal.type) n = dropGoalProposals(n, c.id);
  // Objectif, suivi des repas, cible, ou ce qui la calcule (taille, âge, sexe) changés : une proposition de calories faite avec les anciens tombe (C09).
  if (isNum(now) && (p.goal !== undefined || p.nutrition !== undefined || p.targets !== undefined || p.birthYear !== undefined || p.heightCm !== undefined || p.sex !== undefined)) n = pruneProposals(n, now, c.id);
  if (a.tell === true && !awaitingInvite(c, daysOf(w, c.id))) n = tellFiche(n, c, now);
  // D'autres jours avec le coach. Un autre format vaut dès aujourd'hui (C17) : la feuille demande avant si la séance du jour a eu lieu.
  if (p.coachDays !== undefined && !(o.format && o.format !== c.format)) n = keepRdv(w, n, c.id, now);
  return p.rules !== undefined ? applyOpenRaises(newThresholds(w, n, now)) : n;
});

/**
 * Max (une répétition) d'un élève sur un exercice, noté par son coach : `{ clientId, exerciseId, kg }` ; `kg: null`
 * l'oublie (le max redevient une estimation d'après ses séries). Ses charges en « % du max » le suivent (engine/max.js).
 */
export const setMax = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const ex = getExercise(a.exerciseId);
  if (!c || !ex || ex.load !== "charge") return w;
  const maxes = { ...(c.maxes && typeof c.maxes === "object" ? c.maxes : {}) };
  if (a.kg === null) {
    if (!maxes[ex.id]) return w;
    delete maxes[ex.id];
  } else {
    if (!inRange(a.kg, 1, 1000)) return w;
    maxes[ex.id] = { kg: snap(a.kg, 0.5), at: now };
  }
  return setClient(w, c.id, x => { const n = { ...x, maxes }; if (!Object.keys(maxes).length) delete n.maxes; return n; });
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

/**
 * Nouvel élève invité. Prénom vide : nom neutre provisoire (« Nouvel élève », « Nouvel élève 2 »… selon le mot du
 * coach), marqué `provisionalName: true`, remplacé quand l'élève ouvre son invitation (`acceptInvite`).
 * Rien n'est inventé : sans année de naissance ni sexe donnés, les champs restent vides (sexe « X » = non précisé).
 */
export const addClient = cmd((w, a, now) => {
  // `firstName` est attendu (chaîne, vide permise : nom provisoire) ; sans lui, l'appel est invalide (même monde).
  if (typeof a.firstName !== "string") return w;
  let first = properName(clean(a.firstName, 40));
  const provisional = !first;
  if (provisional) {
    const word = w.coach && w.coach.word === "client" ? "Nouveau client" : w.coach && w.coach.word === "athlète" ? "Nouvel athlète" : "Nouvel élève";
    const names = new Set(arr(w.clients).map(x => x && x.firstName));
    first = word;
    for (let k = 2; names.has(first); k++) first = `${word} ${k}`;
  }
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
    sex: ["F", "M", "X"].includes(a.sex) ? a.sex : "X",
    format: ["distance", "presentiel", "hybride"].includes(a.format) ? a.format : "distance",
    invite: { code, sentAt: now }, level, goal: { type: goalType, label: clean(a.goal && a.goal.label, 120) || "Reprendre en douceur" },
    since: today, timezone: tz, status: "actif", programId: "",
    consent: { seances: true, forme: true, corps: true, nutrition: true, photos: false, cycle: "rien", grantedAt: now },
    health: { answers: {}, date: "", flagged: false, zones: [] },
    billing: { formula: "mensuel", price: 0, start: today, payments: [] }, notes: [], tags: [], weekly: { day: 1 },
  };
  const phone = cleanPhone(a.phone);
  if (phone) c.phone = phone;
  if (inRange(a.heightCm, 100, 250)) c.heightCm = Math.round(a.heightCm);
  if (intIn(a.birthYear, 1920, 2015)) c.birthYear = a.birthYear;
  if (isNutritionMode(a.nutrition)) { c.nutrition = a.nutrition; c.nutritionSet = true; }
  const habits = cleanHabits(a.habits);
  if (habits.length) c.habits = habits;
  if (Array.isArray(a.coachDays) && a.coachDays.length && a.coachDays.every((/** @type {unknown} */ d) => intIn(d, 1, 7))) c.coachDays = [...new Set(/** @type {number[]} */ (a.coachDays))].sort((x, y) => x - y);
  if (provisional) /** @type {any} */ (c).provisionalName = true;
  let n = { ...w, clients: [...arr(w.clients), c] };
  if (typeof a.templateId === "string" && templateOf(n, a.templateId)) n = assignProgram(n, { templateId: a.templateId, clientIds: [id] }, now);
  return n;
});

/**
 * « Séance faite avec moi » : `{ clientId, date?, sessionId?, sets?, rpe?, minutes?, note?, startedAt? }`. `date` : aujourd'hui,
 * ou un jour passé (30 jours au plus) ; une séance par jour. Sans `sessionId`, celle prévue ce jour-là. Une séance oubliée
 * compte comme si elle avait été notée le jour même : records et hausses des séances faites depuis suivent (retrait.js).
 * Un jour arrêté (douleur forte, signe grave, malade), elle se note aussi : le fait compte, sans proposer de hausse (VC-04,
 * `notedMode`). Commencée par l'élève dans son app et pas terminée : c'est elle qui est notée, ses séries restent, `sets` ne dit que la
 * suite (left-open.js, V5C-05). Ni son heure ni sa durée ne sont demandées : aucune n'est inventée (noted-by.js, V5C-06). Elle se range à
 * l'heure où le coach la note, ou à 18 h un jour passé, sans rien durer.
 */
export const logSessionForClient = cmd((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const date = c && dateArg(c, now, a.date, AWAY_MAX);
  const program = c && date ? programWith(w, c.id, date, typeof a.sessionId === "string" ? a.sessionId : undefined) : null; // un jour d'avant le cycle en cours : le programme d'alors
  if (!c || !date || !program || !arr(program.sessions).length) return w;
  const days = daysOf(w, c.id), left = leftLog(days[date]); // commencée par l'élève, pas terminée : jamais un obstacle (V5C-05)
  if (!left && logsOf(days[date]).some(countsForAgenda)) return w;
  let sid = a.sessionId;
  if (sid !== undefined && !program.sessions.some(s => s.id === sid)) return w;
  if (!sid) {
    const plan = notedPlan(w, c.id, date, now);
    sid = (plan && (plan.sessionId || (plan.agenda.next && plan.agenda.next.sessionId))) || program.sessions[0].id;
  }
  const session = program.sessions.find(s => s.id === sid);
  if (!session) return w;
  if (a.rpe !== undefined && !inRange(a.rpe, 1, 10)) return w;
  const span = (inRange(a.minutes, 5, 240) ? Math.round(a.minutes) : 0) * 60000;
  // La même séance, ou rien n'y est noté : le coach la reprend. Une autre : la sienne se note à côté, celle de l'élève se ferme.
  const joined = left && (left.sessionId === session.id || !setsOf(left).length) ? left : null, from = joined ? leftAt(joined, now) : null;
  const start = from !== null ? from : isNum(a.startedAt) && a.startedAt <= now ? a.startedAt : Math.min(now - span, at(date, 18, 0, tzOf(c)));
  const id = joined ? joined.id : newId(a.id, "log", c.id, now, x => logIdTaken(w, c.id, x));
  /** @type {SessionLog} */
  const log = joined ? takenOver(joined, session, notedMode(c, days, date)) : { id, sessionId: session.id, name: session.name, mode: notedMode(c, days, date), status: "en_cours", startedAt: start, sets: [], by: "coach", subs: [] };
  if (isDeloadWeek(w.decisions, c.id, date)) log.deload = true;
  // Reprise après une coupure, même notée par le coach : sans elle, la charge plus légère passerait pour une baisse.
  const back = rulesOf(w, c.id).reprise !== "meme" ? repriseOf(days, date) : null;
  if (back) log.reprise = { days: back.days, ...(back.soft ? { soft: true } : {}) };
  if (isNum(a.rpe)) log.rpe = Math.round(a.rpe);
  const note = cleanText(a.note, 1000);
  if (note) log.note = note;
  // Retiré ce jour-là, puis fait quand même avec le coach : le retrait n'est plus vrai.
  if (joined && Array.isArray(a.sets)) log.subs = log.subs.filter(s => s.to || !a.sets.some((/** @type {any} */ x) => x && x.itemId === s.itemId));
  let n = setDay(w, c.id, date, d => ({ ...d, sessions: closeOthers(joined ? logsOf(d).map(l => (l.id === id ? log : l)) : [...logsOf(d), log], id, now) }));
  // Reprise : ouverte dans l'app de l'élève, une heure au plus après sa dernière série ; une douleur dite alors reste « pendant la séance ».
  const end = Math.max(start, Math.min(now, start + (span || (joined ? TAIL_MS : 0))));
  if (Array.isArray(a.sets) && a.sets.length) {
    const step = Math.max(1, Math.floor((joined ? end - start : span) / (a.sets.length + 1)));
    const list = a.sets.map((/** @type {any} */ s, /** @type {number} */ i) => ({ ...s, at: isNum(s.at) ? s.at : start + step * (i + 1) }));
    const m = appendSets(n, c, { date, log }, list, Math.max(now, start + span));
    if (m === n) return w;
    n = m;
  }
  n = setLog(n, c.id, date, id, l => ({ ...l, status: "faite", endedAt: end }));
  n = progressionDecisions(n, c.id, date, id, now); // « Avec mon accord » : ses hausses aussi sont proposées (C10)
  const past = date !== todayOf(c, now); // séance oubliée : le fil dit de quel jour, ce qui a suivi la prend en compte (C17)
  if (past || left) n = settleAfter(w, n, c.id, date, id, now);
  // La sienne, facturée telle quelle, ou celle qu'il vient de remplacer : ce qu'elle avait coûté est rendu d'abord (V5C-05).
  if (left && !joined) n = releaseSession(n, c.id, left.id);
  if (left) n = forgetCard(n, unnotedId(c.id, date)); // sa carte aussi : retirée ensuite, la séance se redemande
  n = countSession(n, c.id, date, id, now, { force: true }); // argent : une séance, un seul décompte (C01, C04)
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text: w.coach ? `Séance en présentiel${past ? ` du ${fmtLong(date)}` : ""} notée par ${coachName(w)} : ${session.name}.` : `Séance notée : ${session.name}.`, ref: { type: "seance", id, label: session.name } }, now);
});

/** Le coach ne compte pas une séance (`{ clientId, logId }`) : offerte, elle n'est plus proposée. Déjà fait : même monde. */
export const offerSession = cmd((w, a) => (typeof a.clientId === "string" && typeof a.logId === "string" ? waiveSession(w, a.clientId, a.logId) : w));

/**
 * Le coach compte lui-même une séance que l'élève a notée dans son app (arrêtée en route, faite un autre jour que ceux
 * prévus avec lui…) : `{ clientId, date, logId }`. Une séance de moins au forfait, ou un paiement « en attente » à la
 * séance. Déjà comptée, ou rien à compter dans cette formule : même monde (`countSession`).
 */
export const billSession = cmd((w, a, now) => (typeof a.clientId === "string" && isKey(a.date) && typeof a.logId === "string" ? countSession(w, a.clientId, a.date, a.logId, now, { force: true }) : w));

/**
 * Séance notée par le coach, retirée (C17) : `{ clientId, date, logId }`. Elle disparaît du journal, du fil, des records, de
 * la rotation, des hausses de charge ; l'argent est rendu, un paiement déjà encaissé reste (retrait.js). Une séance faite
 * par l'élève ne se retire pas : même monde.
 */
export const removeSession = cmd((w, a, now) => takeBack(w, a, now));
/**
 * Séance notée par le coach, corrigée (C17) : `{ clientId, date, logId, sets, rpe? }`, `sets` : la liste entière des séries,
 * telle qu'elle doit être (`{ itemId, set?, reps?, kg?, sec?, m? }`, voir `correctSession`) ; `rpe: null` retire l'effort.
 */
export const fixSession = cmd((w, a, now) => correctSession(w, a, now, setFields));

/** Règles du coach : `{ rules }`, tout ou partie. Un seuil de douleur changé ne vaut que pour la suite ; chaque élève qu'il concerne le lit dans son fil (seuil.js). */
export const setCoachRules = cmd((w, a, now) => {
  if (!w.coach || !a.rules || typeof a.rules !== "object") return w;
  const cur = normRules(w.coach.rules);
  const r = { ...cur, ...a.rules, deload: { ...cur.deload, ...(a.rules.deload || {}) } };
  const next = normRules(r);
  if (JSON.stringify(next) === JSON.stringify(w.coach.rules)) return w;
  return applyOpenRaises(newThresholds(w, storeSetCoach(w, { rules: next }), now));
});

/**
 * Profil du coach : `{ firstName?, lastName?, color?, word?, phone?, proCard?, replyDelay?, hello?, revenueBefore? }`.
 * - `phone` : son numéro, que ses élèves voient (l'appeler, lui écrire) ; `null` ou "" l'efface.
 * - `replyDelay` : délai de réponse annoncé aux élèves, 1 à 60 caractères (« sous 24 h en semaine ») ; `null` ou "" l'efface.
 * - `hello` : son premier message à chaque nouvel élève, 280 caractères (« [prénom] » se remplit) ; « » : aucun ; `null` : celui de l'app.
 * - `revenueBefore` : € déjà encaissés dans l'année avant Élan, par année (`{ "2026": 21000 }`, 0 à 1 000 000) ; une
 *   année à `null` est effacée, les autres années sont gardées.
 * Une valeur invalide : même monde.
 */
export const setCoach = cmd((w, a) => {
  if (!w.coach) return w;
  /** @type {any} */
  const o = {};
  if (a.firstName !== undefined) { const v = properName(clean(a.firstName, 40)); if (!v) return w; o.firstName = v; }
  if (a.lastName !== undefined) o.lastName = clean(a.lastName, 60);
  if (a.color !== undefined) { if (typeof a.color !== "string" || !/^#[0-9a-f]{6}$/i.test(a.color)) return w; o.brand = { ...(w.coach.brand || {}), color: a.color }; }
  if (a.word !== undefined) { if (!["élève", "client", "athlète"].includes(a.word)) return w; o.word = a.word; }
  if (a.phone !== undefined) { const v = a.phone === null || a.phone === "" ? "" : cleanPhone(a.phone); if (v === null) return w; o.phone = v || undefined; }
  if (a.proCard !== undefined) o.proCard = clean(a.proCard, 40);
  if (a.replyDelay !== undefined) {
    if (a.replyDelay === null || a.replyDelay === "") o.replyDelay = undefined;
    else { if (typeof a.replyDelay !== "string") return w; const v = clean(a.replyDelay, 200); if (!v || v.length > 60) return w; o.replyDelay = v; }
  }
  if (a.hello !== undefined) o.hello = typeof a.hello === "string" ? a.hello.trim().slice(0, 280) : undefined;
  if (a.revenueBefore !== undefined) {
    if (!a.revenueBefore || typeof a.revenueBefore !== "object" || Array.isArray(a.revenueBefore)) return w;
    /** @type {Record<string, number>} */
    const rev = { ...(/** @type {any} */ (w.coach).revenueBefore || {}) };
    const entries = Object.entries(a.revenueBefore);
    if (!entries.length) return w;
    for (const [y, v] of entries) {
      if (!/^\d{4}$/.test(y) || +y < 2000 || +y > 2100) return w;
      if (v === null) { delete rev[y]; continue; }
      if (!inRange(v, 0, 1000000)) return w;
      rev[y] = Math.round(/** @type {number} */ (v) * 100) / 100;
    }
    o.revenueBefore = rev;
  }
  const keys = Object.keys(o);
  if (!keys.length) return w;
  const cur = /** @type {any} */ (w.coach);
  if (keys.every(k => JSON.stringify(cur[k]) === JSON.stringify(o[k]))) return w;
  const n = storeSetCoach(w, o);
  // Effacé : le champ disparaît, il ne reste pas « undefined ».
  const gone = ["replyDelay", "phone", "hello"].filter(k => k in o && o[k] === undefined);
  if (!gone.length || !n.coach) return n;
  const coach = /** @type {any} */ ({ ...n.coach });
  for (const k of gone) delete coach[k];
  return { ...n, coach };
});


/* ================= Synchronisation ================= */

/** Le téléphone de l'élève tient son suivi à jour : au-delà, l'appareil du coach prend le relais. */
const AUTO_AWAY_MS = 36 * 3600000, AUTO_MARK_MS = 6 * 3600000;
/**
 * Vrai suivi (`linked`) : un seul des deux téléphones écrit ce que l'app fait toute seule, celui de l'élève tant qu'il s'ouvre
 * (`client.autoAt`, posé par lui). Ici, chez le coach : est-ce lui qui le fait ? @param {World} w @param {Client} c @param {number} now
 */
const doneThere = (w, c, now) => w.ns === "pro" && !!c.invite && isNum(c.invite.joinedAt) && now - Math.max(c.invite.joinedAt, isNum(c.autoAt) ? c.autoAt : 0) < AUTO_AWAY_MS;
/**
 * Séances terminées sur le téléphone de l'élève et arrivées chez le coach : décomptées une fois, comme `finishSession` le fait quand
 * les deux partagent le même monde (l'argent reste chez le coach). Celles que le coach a notées sans prix attendent sa réponse (RC1-01).
 * @param {World} w @param {Client} c @param {number} now
 */
const billArrived = (w, c, now) => uncountedSessions(w, c, todayOf(c, now)).filter(x => x.log.status === "faite" && x.log.by !== "coach").reverse().reduce((n, x) => countSession(n, c.id, x.date, x.log.id, now), w);

/**
 * Met le monde à jour pour `now` : échéances de paiement atteintes (syncBilling, même en pause), séances oubliées ouvertes
 * (`closeForgotten`), décisions logistiques de l'agenda, bilans hebdomadaires dus (et leurs propositions). Dans un vrai suivi, l'argent
 * est l'affaire du coach, et le reste celle du téléphone de l'élève (`doneThere`) ; un bilan dû n'attend pas qu'il l'ouvre.
 * Idempotent : renvoie le même monde s'il n'y a rien à faire.
 * @param {World} world @param {number} now @returns {World}
 */
export function syncWorld(world, now) {
  if (!world || typeof world !== "object" || !isNum(now)) return world;
  try {
    let w = repairDoses(world, id => templateOf(world, id)); // 6 × 20 min de marche déjà enregistrées (ELV-01)
    // « samuel », tapé vite sur un ordinateur : ses élèves liraient « Nouveau programme de samuel » (RC1-33).
    if (w.ns === "pro" && w.coach && properName(w.coach.firstName) !== w.coach.firstName) w = { ...w, coach: { ...w.coach, firstName: properName(w.coach.firstName) } };
    /** @type {Set<string>} */
    const there = new Set();
    for (const c of arr(world.clients)) {
      if (!c) continue;
      if (world.ns !== "suivi") w = syncBilling(w, c.id, now);
      if (world.ns === "pro") w = billArrived(w, /** @type {Client} */ (clientOf(w, c.id)), now);
      if (doneThere(w, c, now)) there.add(c.id);
      else w = closeForgotten(w, c.id, now); // laissée ouverte plus de sept jours : close à son jour (settle.js)
      if (c.status && c.status !== "actif") continue;
      w = startNextProgram(w, c.id, now);
      if (studentAway(w, clientOf(w, c.id))) continue; // app sur un autre téléphone : rien n'en arrive, ni reçu ni bilan à inventer
      if (linked(w) && awaitingInvite(clientOf(w, c.id), daysOf(w, c.id))) continue; // lien pas encore ouvert : aucune semaine à juger
      if (!there.has(c.id)) w = syncAgendaDecisions(w, c.id, now);
      if (!there.has(c.id) || dayKeyOf(isNum(c.autoAt) ? c.autoAt : 0, tzOf(c)) < todayOf(c, now)) w = prepareCheckin(w, c.id, now);
      if (world.ns === "suivi" && c.invite && isNum(c.invite.joinedAt) && !(now - (isNum(c.autoAt) ? c.autoAt : 0) < AUTO_MARK_MS)) w = setClient(w, c.id, x => ({ ...x, autoAt: now }));
    }
    if (!there.size) return pruneProposals(pruneRaises(w, now), now);
    w = pruneRaises(w, now, id => !there.has(id));
    return arr(w.clients).reduce((n, c) => (c && !there.has(c.id) ? pruneProposals(n, now, c.id) : n), w);
  } catch {
    return world;
  }
}
export const tick = syncWorld;

/* ================= Cartes : traiter une action ================= */

/**
 * Traite l'action d'une carte de la file. Monde inchangé si la carte n'est pas dans la file ou si l'action ne s'applique pas.
 * @param {World} world @param {string} cardId @param {string} actionId @param {number} clock maintenant, sur ce téléphone @param {any} [payload]
 * @returns {World}
 */
export function resolveCard(world, cardId, actionId, clock, payload) {
  if (!world || !isNum(clock)) return world;
  try {
    const card = queue(world, clock, { all: true }).find(c => c.id === cardId) || queue(world, clock).find(c => c.id === cardId); // la 2e : paiements regroupés
    if (!card) return world;
    const now = talkNow(world, card.clientId, "coach", clock); // la carte et le message à la même heure
    const p = payload && typeof payload === "object" ? payload : {};
    const ref = card.ref || {};
    // Carte de plusieurs paiements : elle n'a pas d'état à elle, le geste s'écrit sur chacun (« Marquer payé » : le plus
    // ancien, celui qu'il encaisse).
    const owed = ref.kind === "paiement" && Array.isArray(ref.cardIds) ? /** @type {string[]} */ (ref.cardIds).slice(0, actionId === "paye" ? 1 : undefined) : null;
    const done = (/** @type {World} */ w) => (owed ? owed.reduce((x, id) => cardDone(x, { cardId: id, how: actionId }, now), w) : putCard(w, card.id, closedState(w.cards && w.cards[card.id], now, actionId, card.follow)));
    /**
     * Message du coach (texte, note vocale ou photo) ; brouillon si demandé. `card` : relance ou félicitations proposées par la carte
     * (ne vaut pas réponse à une question de l'élève, comme une réponse de bilan).
     * @param {World} w @param {boolean} useDraft @param {'relance'|'felicitations'} [cardKind]
     */
    const say = (w, useDraft, cardKind) => {
      const text = typeof p.text === "string" && p.text.trim() ? p.text : useDraft ? draftFor(world, card, now) : "";
      /** @type {any} */
      const args = { clientId: card.clientId, from: "coach", ai: p.ai === true };
      if (typeof p.blobId === "string" && p.blobId) Object.assign(args, p.photo ? { kind: "photo", blobId: p.blobId, text: p.text } : { kind: "vocal", blobId: p.blobId, sec: p.sec, text: p.text });
      else Object.assign(args, { kind: "texte", text });
      // L'étiquette se lit aussi côté élève : son prénom, jamais l'initiale que le coach voit (homonymes, names.js).
      if (card.type === "securite") args.ref = { type: "alerte", id: ref.alertId || card.id.slice(0, 80), label: card.title.replace(shownName(world, card.clientId), (clientOf(world, card.clientId) || { firstName: "" }).firstName).slice(0, 80) };
      if (card.type === "bilan" && ref.checkinId) {
        const chk = (w.checkins || []).find(k => k && k.id === ref.checkinId);
        args.ref = { type: "bilan", id: ref.checkinId, label: chk ? `Bilan du ${fmtDM(chk.week)}` : "Bilan" };
      }
      if (cardKind) args.card = cardKind;
      return sendMessage(w, args, now);
    };
    switch (actionId) {
      case "ouvrir":
      case "une_par_une": // la vue déplie les séances du groupe
        return world;
      case "plus_tard":
        return (Array.isArray(ref.cardIds) ? /** @type {string[]} */ (ref.cardIds) : [card.id]).reduce((w, id) => cardLater(w, { cardId: id, until: p.until }, now), world);
      case "pas_la":
        // Séances en présentiel qui n'ont pas eu lieu (« Je n'étais pas là ») : jours neutres, rien n'est décompté.
        return (ref.kind === "absences" ? /** @type {{id:string, clientId:string, date:string}[]} */ (ref.items) : ref.kind === "absence" ? [{ id: card.id, clientId: card.clientId, date: ref.date }] : [])
          .reduce((w, x) => notHeld(w, x, now), world);
      case "repondre": {
        const w = say(world, false);
        if (w === world) return world;
        return done(card.type === "question" ? markSeen(w, { clientId: card.clientId, by: "coach" }, now) : w);
      }
      case "relancer":
      case "feliciter": {
        // Rappel d'argent pendant qu'un signe grave attend le coach : la carte ne le propose pas, il ne part pas non plus (RC-07).
        if (card.type === "activite" && !card.actions.some(x => x.id === actionId)) return world;
        const w = say(world, true, actionId === "relancer" ? "relance" : "felicitations");
        return w === world ? world : done(w);
      }
      case "vu": {
        let w = world;
        if (card.type === "securite" && ref.kind === "sante") w = ackHealth(w, { clientId: card.clientId }, now);
        if (card.type === "question") w = markSeen(w, { clientId: card.clientId, by: "coach" }, now);
        // Absence déjà payée : « Vu », l'argent la règle, il ne vaut plus pour la séance suivante (RC-10).
        if (ref.kind === "absence" && typeof ref.date === "string") w = settleAbsence(w, card.clientId, ref.date, now);
        return done(w);
      }
      case "approuver":
      case "refuser": {
        const ids = ref.decisionIds || (ref.decisionId ? [ref.decisionId] : []);
        let w = world;
        for (const id of ids) w = (actionId === "approuver" ? approveDecision : refuseDecision)(w, { decisionId: id }, now);
        return w === world ? world : done(w);
      }
      case "prolonger": {
        // Fin de programme (K7) : 4 semaines de plus, l'élève est prévenu dans le fil.
        if (ref.kind !== "fin_programme") return world;
        const prog = programFor(world, card.clientId);
        if (!prog || prog.id !== ref.programId || !isNum(prog.weeks)) return world;
        const weeks = Math.min(104, Math.round(prog.weeks) + 4);
        if (weeks === prog.weeks) return world;
        let w = upsertProgram(world, { ...prog, weeks, version: (prog.version || 1) + 1, updatedAt: now });
        const c = clientOf(w, card.clientId);
        const pp = c ? progressOf(c, programFor(w, card.clientId), todayOf(c, now), daysOf(w, c.id)) : null;
        const coach = coachName(world);
        const end = pp ? ` : fin le ${fmtDM(pp.endsOn)}` : "";
        w = addMessage(w, { clientId: card.clientId, from: "app", at: now, kind: "evenement", text: endDot(coach ? `${prog.name} prolongé de 4 semaines par ${coach}${end}` : `${prog.name} prolongé de 4 semaines${end}`) }, now);
        return done(w);
      }
      case "nouveau_cycle":
      case "noter":
        // La vue ouvre l'écran voulu (nouveau cycle à assigner, « Séance faite avec moi ») : rien ne change ici.
        return world;
      case "decompter": {
        // Absence en présentiel (K8) : séance décomptée du forfait, ou facturée à la séance ; une date, une fois (C01).
        if (ref.kind !== "absence" || typeof ref.date !== "string") return world;
        const st = world.cards && world.cards[card.id];
        if (st && isNum(st.done)) return world;
        // Commencée par l'élève et pas terminée (V5C-05) : c'est la séance qui se compte, pas une absence.
        const w = typeof ref.left === "string" ? countSession(world, card.clientId, ref.date, ref.left, now, { force: true }) : chargeAbsence(world, card.clientId, ref.date, now);
        return w === world ? world : done(w);
      }
      case "reprendre": {
        // Reprise prévue d'un suivi en pause (carte du jour dit) : le suivi repart.
        if (ref.kind !== "reprise") return world;
        const w = setClientStatus(world, { clientId: card.clientId, status: "actif" }, now);
        return w === world ? world : done(w);
      }
      case "paye": {
        // `payload.paidOn` et `payload.method` : jour et mode de l'encaissement (feuille « Marquer payé »).
        if (!ref.paymentId) return world;
        const w = markPaid(world, { clientId: card.clientId, paymentId: ref.paymentId, paidOn: p.paidOn, method: p.method }, now);
        return w === world ? world : done(w);
      }
      case "renouveler": {
        // Forfait terminé ou bientôt fini : nouveau forfait (mêmes séances et même prix par défaut, `payload` pour
        // changer, voir renewForfait). La vue ouvre d'abord la feuille « Renouveler le forfait ».
        if (ref.kind !== "forfait") return world;
        const w = renewForfait(world, { clientId: card.clientId, sessionsTotal: p.sessionsTotal, price: p.price, sessionsUsed: p.sessionsUsed, carry: p.carry, payment: p.payment, paidOn: p.paidOn }, now);
        return w === world ? world : done(w);
      }
      case "remplacer": {
        if (typeof p.itemId !== "string" || !getExercise(p.toExerciseId)) return world;
        const c = clientOf(world, card.clientId);
        if (!c) return world;
        let w = substituteItem(world, { clientId: c.id, itemId: p.itemId, toExerciseId: p.toExerciseId, why: world.coach ? `Choisi par ${coachName(world)}.` : "Ton choix.", ...(world.coach ? { by: "coach" } : {}) }, now);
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

/**
 * La séance en présentiel de ce jour-là n'a pas eu lieu (`day.cancelled`, presence.js). Même monde si elle est déjà
 * tranchée (décomptée, vue) ou si une séance y est notée. Commencée par l'élève et pas terminée (V5C-05) : c'était sans le coach ; ce
 * qui est noté reste, rien ne se compte.
 * @param {World} w @param {{ id:string, clientId:string, date:string }} x @param {number} now
 */
function notHeld(w, x, now) {
  const st = w.cards && w.cards[x.id], day = daysOf(w, x.clientId)[x.date], left = leftLog(day);
  if (left && setsOf(left).length && !(st && isNum(st.done))) return putCard(waiveSession(releaseSession(w, x.clientId, left.id, true), x.clientId, left.id), x.id, { done: now });
  if ((st && isNum(st.done)) || hasCounted(day)) return w;
  return putCard(setDay(releaseAbsence(w, x.clientId, x.date), x.clientId, x.date, d => ({ ...d, cancelled: { by: "coach", at: now } })), x.id, { done: now });
}

/* ================= Dispatcher (actions de l'IA) ================= */

/** Toutes les commandes `(world, args, now) → World`, par nom. */
export const COMMANDS = Object.freeze({
  saveReadiness, setSick, answerRecovery, answerAlert, answerExam, startSession, logSet, logSets, updateSet, removeSet, substituteItem, reportPain, finishSession,
  abandonSession, logWeight, logMeal, editMeal, cheerMeal, removeMeal, setHabit, logCycle, setCycleSettings, sendMessage, react, unreact, markSeen,
  submitCheckin, validateCheckin, archiveCheckins, setConsent, coachViewed, answerHealth, ackHealth, clearHealth, unclearHealth, talkHealth, addZone, removeZone, acceptInvite, clearCycleDays,
  logFreeSet, removeFreeSet,
  approveDecision, refuseDecision, undoDecision, cardDone, cardLater, assignProgram, propagateTemplate, updateProgram,
  markPaid, addPayment, setBilling, renewForfait, addNote, removeNote, setClientStatus, updateClient, addClient, logSessionForClient,
  editPayment, removePayment, takePayment, billOver, billSession, offerSession, editNote, cardBack,
  setCoachRules, setCoach, reportAlert, withdrawAlert, nameAlert, leaveCoach, rejoinCoach, broadcast, cancelNextProgram, startNextProgramNow, backToProgram,
  moveSession, unmoveSession, setMax, removeSession, fixSession,
  changeFormula, closePack,
});

/**
 * Exécute une commande par son nom (inconnue → monde inchangé).
 * @param {World} world @param {string} name @param {any} args @param {number} now
 */
export function run(world, name, args, now) {
  const f = Object.prototype.hasOwnProperty.call(COMMANDS, name) ? /** @type {any} */ (COMMANDS)[name] : null;
  return f ? f(world, args, now) : world;
}

