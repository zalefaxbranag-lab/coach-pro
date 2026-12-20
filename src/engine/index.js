// @ts-check
/**
 * Moteur Élan : point d'entrée unique pour les écrans. Tout est pur (voir README.md).
 */
import { TEMPLATES } from "../domain/templates.js";
import { agenda } from "./agenda.js";
import { clientOf, daysOf, programFor, rulesOf } from "./util.js";
import { arr } from "./ops.js";

export { ENGINE_VERSION, DEFAULT_RULES, DEFAULT_TZ, normRules, rulesOf, clientOf, daysOf, programFor, todayOf, tzOf, coachTzOf, dayWord, secTxt } from "./util.js";
export { agenda, scheduleOf, AGENDA_KINDS, weekdayName } from "./agenda.js";
export { todayPlan, todayFor, sessionInProgress, alternativeFor, zonesOf } from "./session.js";
export { nextTarget, itemHistory, incrementFor, recordable, isRecordSet } from "./progression.js";
export { readinessMode, painOf, longPain, zoneAu, zoneLe, zoneDu } from "./readiness.js";
export { metrics, rapidLoss, plannedIn, exerciseSeries, weightSeries, weeklyAdherence, exercisesOf, recordsOf, sessionList, freeList, freeOf } from "./metrics.js";
export { nutritionFor, baseTargets } from "./nutrition.js";
export { weeklyCheckin, currentCheckin, dueOf, checkinId } from "./checkin.js";
export { queue, allClear, draftFor, MAX_CARDS } from "./queue.js";
export { clientState, lastActivityAt } from "./state.js";
export { receiptsFor, canUndo } from "./decisions.js";
export { autopilot } from "./autopilot.js";
export { cycleInfo, coachCycleView } from "./cycle.js";
export { doneOf } from "./words.js";
export {
  saveReadiness, setSick, startSession, logSet, logSets, updateSet, removeSet, substituteItem, reportPain, finishSession,
  abandonSession, logWeight, logMeal, removeMeal, setHabit, logCycle, setCycleSettings, sendMessage, react, markSeen,
  submitCheckin, validateCheckin, setConsent, coachViewed, answerHealth, ackHealth, addZone, removeZone, acceptInvite,
  approveDecision, refuseDecision, undoDecision, cardDone, cardLater, assignProgram, propagateTemplate, updateProgram,
  markPaid, addPayment, setBilling, addNote, removeNote, setClientStatus, updateClient, addClient, logSessionForClient,
  setCoachRules, setCoach, syncWorld, tick, resolveCard, COMMANDS, run, canStartSession, propagationPreview, templateOf,
  prepareCheckin, inviteCode, clearCycleDays, unreact, logFreeSet, removeFreeSet,
} from "./commands.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Checkin} Checkin */

/** Agenda d'un élève du monde (null si inconnu). @param {World} world @param {string} clientId @param {number} now */
export function agendaFor(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return null;
  const opts = { decisions: world.decisions, coachName: world.coach ? world.coach.firstName : undefined, solo: !world.coach };
  return agenda(c, programFor(world, clientId), daysOf(world, clientId), rulesOf(world), now, opts);
}

/** Bilans à valider, du plus ancien au plus récent. @param {World} world @param {number} [now] @returns {Checkin[]} */
export function pendingCheckins(world, now) {
  const active = new Set(arr(world && world.clients).filter(c => c && (!c.status || c.status === "actif")).map(c => c.id));
  return arr(world && world.checkins)
    .filter(c => c && c.status === "a_valider" && active.has(c.clientId))
    .sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : a.clientId < b.clientId ? -1 : 1));
}

/** Décisions proposées par un bilan. @param {World} world @param {Checkin} checkin */
export function checkinDecisions(world, checkin) {
  const ids = new Set(arr(checkin && checkin.proposals));
  return arr(world && world.decisions).filter(d => d && ids.has(d.id));
}

/** Modèles : bibliothèque intégrée puis programmes du coach (sans élève). @param {World} world */
export function templatesOf(world) {
  return [...TEMPLATES, ...arr(world && world.programs).filter(p => p && !p.clientId)];
}

/** Élèves dont le programme courant est une copie de ce modèle. @param {World} world @param {string} templateId */
export function assignedTo(world, templateId) {
  return arr(world && world.clients).filter(c => { const p = programFor(world, c.id); return !!p && p.templateId === templateId; });
}
