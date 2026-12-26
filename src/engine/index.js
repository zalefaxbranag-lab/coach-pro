// @ts-check
/**
 * Moteur Élan : point d'entrée unique pour les écrans. Tout est pur (voir README.md).
 */
import { TEMPLATES } from "../domain/templates.js";
import { agenda, progressOf } from "./agenda.js";
import { clientOf, daysOf, programFor, rulesOf, todayOf, isNum, awaitingInvite } from "./util.js";
import { nextStartOf } from "./pause.js";
import { arr } from "./ops.js";

export { ENGINE_VERSION, DEFAULT_RULES, DEFAULT_TZ, normRules, rulesOf, clientOf, daysOf, programFor, programOfLog, todayOf, tzOf, coachTzOf, dayWord, secTxt, roundSec, replyHoursOf, awaitingInvite, inviteToSend, countsForAgenda, visitsOf, twinOf, inPersonOn, endDot, helpWho } from "./util.js";
export { agenda, scheduleOf, AGENDA_KINDS, weekdayName, progressOf, moveAt, aJour, deJour } from "./agenda.js";
export { todayPlan, todayFor, shortVersion, hasShort, coreSaid, sessionInProgress, alternativeFor, replacementItem, zonesOf, activeMs, activeMinutes, activityEnd, lastActivity, PAUSE_MS, TAIL_MS, equipmentOf, unfinishedSessions } from "./session.js";
// Ce qui compte dans une séance (NE-06, NE-07) : une seule règle, l'échauffement et la mobilité à part.
export { isWarmBlock, warmItemIds, warmWord, setCounts, logSetCounts, planCounts, lapsOf, timePart, sessionCounts, exercisesWords, planWords, setsWords, liveWords } from "./session.js";
// Libellés de blocs par niveau (S-P2-3) : EMOM et AMRAP en mots hors Expert. Définis avec les programmes.
export { blockLabel, describeBlock } from "../domain/program.js";
// La dose d'un remplaçant (même temps d'effort, jamais plus que son bloc), et la durée d'une séance construite (ELV-01).
export { doseFor, repairDoses, builtMinutes } from "./dose.js";
export { usualPlan, usualMinutes, programMinutes, careSwaps, careSessions, leads, guardFor } from "./care-plan.js";
export { nextTarget, itemHistory, incrementFor, recordable, isRecordSet, mainItemsOf, coachSetting, nextTargets, showLoads, settleLoads, studentChanges } from "./progression.js";
// Charges en « % du max » : le max de l'élève (noté par le coach ou estimé) et les kilos du plan.
export { percentMaxes, percentKg } from "./progression.js";
export { byPercent } from "./max.js";
export { readinessMode, painOf, painsNow, longPain, zoneAu, zoneLe, zoneDu, isSeverePain, severePainWhy, SEVERE_PAIN, PAIN_WATCH } from "./readiness.js";
export { formGiven, formDone, painAnswered, painToFollow, recoveryToFollow, PAIN_FOLLOW, PAIN_WORSE, AFTER_SICK_SOFT } from "./readiness.js";
// Plusieurs douleurs le même jour, une par zone (VE-04), et celles qui attendent des nouvelles (VE-01).
export { weekAlerts, checkinCare, careNotice, careWords, checkinTold, toldNotice, toldQuiet } from "./health-week.js";
export { careNow, checkinCareNow } from "./care-now.js";
// Ce que l'élève a écrit de sa santé (fil, mot de séance, bilan) : lu comme chez lui, pour les réponses toutes prêtes (ELV-02, ELV-03).
export { newsFirst, newsReplies, saidAlarm, saidHarm, harmNote, sessionWords, painWords, noCheer } from "./said.js";
export { excusedBy } from "./excused.js";
export { painListOf, painOn, painSaid, painsToFollow, strongPending, STRONG_DAYS, painAdvice, painsAu, zoneTon, zonesTon, askedText, severeText, lightSpares } from "./readiness.js";
export { withPains, isSignal, alertToFollow } from "./hurt.js";
export { thresholdTold } from "./seuil.js"; // seuil de douleur changé : qui le lit dans son fil (VC-08)
export { strongPains, examPending } from "./exam.js";
export { metrics, rapidLoss, plannedIn, exerciseSeries, weightSeries, weekTally, liftedBefore, weeklyAdherence, sessionsCounted, exercisesOf, recordsOf, sessionList, freeList, freeOf, PRS_MAX } from "./metrics.js";
// Ce que le coach voit (partages, périodes privées), poids, prudence sur les calories, propositions encore vraies.
export { coachDays, coachDaysOf, coachClient, coachPainDays, coachSees, shareOpen, coachWhy, hiddenCount, hiddenHabits, hiddenMeasures, privateCount, privateHabits, privateMeasures, SHARE_SCOPES } from "./shared.js";
export { formSeen, swapSpares, coachSwap, coachDecision, coachEvent } from "./shared.js";
// Sa journée, telle que la fiche du coach la dit : forme donnée à moitié, plusieurs douleurs, vraie raison d'une séance adaptée.
export { formOfDay, modeSaid, hiddenToday, nightSaid, energySaid } from "./coach-day.js";
// Habitudes cochées chaque jour : la liste propre, les sept derniers jours, ce qui change.
export { HABIT_MAX, HABIT_LEN, cleanHabits, habitsOf, habitWeek, habitsUsed, sameHabit } from "./habits.js";
export { measureLines, lastMeasures, measuresLine, measureParts, hasMeasure, halfCm, cmTxt, cmDiff, dateIn } from "./measures.js";
export { weightTrend, lastWeighIn, lowWeight, lossNotice, ackLoss, hidesWeight, hideWeight } from "./weight.js";
export { careOf, scaleAside, careForCoach, pregnancyCare, isMother, toldMother, careHushed, saysPregnant, noteSaid, clearSaid, leadPlan } from "./care.js";
export { stillTrue, pruneProposals } from "./proposals.js";
export { coachCheckin, sharedMetrics } from "./checkin.js";
export { nutritionFor, coachNutrition, baseTargets, nutritionModeOf, coachTargetsOf, targetFor, careLine, weekIntake, NUTRITION_MODES, mealCheck, mealEmpty, mealMoment, MEAL_MOMENTS } from "./nutrition.js";
export { mealsAgain, mealCopy } from "./meals-again.js";
// Nutrition : les aliments d'un repas, la journée type et ce que l'élève en dit, les idées, les suivis, la semaine et le conseil du jour.
export { cleanFoods, sumFoods, resize, scaleAll, nextGrams, stepFood, labelOf, noDoses, houseOf, foodsIn, searchFoods, isPlant, plantKey } from "./food.js";
export { ideasFor, mealRoom, swapsFor } from "./meal-fit.js";
export { MOMENTS, MOMENT_NAMES, planOf, planDay, nextPlanned, planTotal, mealsFor, draftPlan, fitPlan, planFromText, setMealPlan, eatPlanned, skipPlanned, answerOffer, resetPortions, swapFood, askSwap, answerSwap, swapAsked, swapNo, swapReply, oftenSkipped, dropPlanned, setDiet, mealsShared } from "./meal-plan.js";
export { TRACKERS_MAX, TRACKER_IDEAS, ICONS as TRACKER_ICONS, trackersOf, ideasLeft, stepFor, saidValue, trackedOn, trackSeries, addTracker, editTracker, removeTracker, setTrack } from "./trackers.js";
export { foodSay, foodWeek, mealsGoal, tipOf } from "./food-week.js";
export { shoppingList, shoppingText } from "./shopping.js";
export { mealsOf, totalOf } from "./nutrition.js";
export { flatWords, momentSaid, sameMealAs } from "../domain/meal-same.js";
export { alertsOf, activeAlertsOf, withdrawable, pressedByMistake, nameable, unnamed, alertWhat, physicalAlertsOf, clearanceWait, ALERT_LABELS, ALERT_KINDS } from "./alerts.js";
export { weeklyCheckin, currentCheckin, dueOf, checkinId, checkinOpen, autoSummary, recordsLine, deloadTitle, deloadWeek, decisionTitle } from "./checkin.js";
export { queue, board, allClear, draftFor, decisionSentence, bilanFirst, bilanHurt, MAX_CARDS, forfaitSoon, FORFAIT_SOON_LEFT, FORFAIT_SOON_DAYS, proposalExpired } from "./queue.js";
export { REMIND_DAYS } from "./follow.js";
export { shownName } from "./names.js";
export { silenceOf } from "./silence.js";
export { painsOf } from "./pains.js";
export { alertCovers } from "./subjects.js";
export { absenceKnown } from "./presence.js";
// L'élan de l'élève : points, niveau, semaines d'affilée et paliers, lus dans ce qui est déjà noté.
export { gameOf, sessionGain, levelOf, heavyAs, tonsTxt, liftedTxt, POINTS, HABITS_MAX } from "./game.js";
export { muscleWork, programMuscles, muscleSaid, musclesMissing } from "./muscles.js";
export { teamOf } from "./team.js";
export { clientState, lastActivityAt, regularWeeks, openProposals, unansweredOf, answersStudent, weekGoal, weekCount, todayTitle } from "./state.js";
// Pause du suivi (NC-07, NC-08) : jours neutres, échéances suspendues, historique des pauses, mots de la pause.
export { pauseStart, pausesOf, offIn, breaksOf, resumedOn, resumePlanned, nextStartOf, dueSuspended, monthlyDues, suspendedDues, nextAskedDue, paidWhileOff, pauseWhy } from "./pause.js";
export { BREAK_DAYS, REPRISE_DAYS, repriseOf, repriseCut, repriseWhy, breakWords, breakSaid } from "./reprise.js";
export { receiptsFor, canUndo, agendaTexts, isSafetyAdaptation, doneOnReplacement, isSupersededReplacement } from "./decisions.js";
export { autopilot, SAVED_MINUTES, BILAN_REVIEW_MINUTES, bilansReviewMinutes } from "./autopilot.js";
export { cycleInfo, coachCycleView, easeFor, loggedForCycle } from "./cycle.js";
export { cycleEffect } from "./cycle-effect.js";
export { doneOf, plannedWord, laSeance, EFFORT_WORDS, effortWord, effortWordLow, deEx, deNom, queNom, formWords, third, speaksToStudent } from "./words.js";
// Records d'une séance ou d'une journée, chacun cité : carte « Bravo », fiche et fil disent la même chose (NC-09).
export { recordsOfSets, recordsOfDay, recordsList, recordsSentence, recordsWord } from "./records.js";
// « Bonjour » ou « Bonsoir » selon l'heure, la même règle pour le coach et l'élève (NC-11).
export { greeting } from "./words.js";
// Un moment passé, toujours avec son heure : « hier soir, 20 h 15 », « jeudi à 20 h 15 ».
export { whenTxt } from "./words.js";
// Première séance d'un invité pas encore arrivé (version découverte comprise), calculée comme l'agenda.
export { firstSessionPreview } from "./preview.js";
// Forfait : compte (absences décomptées comprises) et fin (agenda, sinon estimation), les mêmes partout.
export { forfaitUsage, forfaitUsedText, forfaitEndFor } from "./forfait.js";
export {
  saveReadiness, setSick, answerRecovery, answerAlert, answerExam, startSession, logSet, logSets, updateSet, removeSet, substituteItem, reportPain, finishSession,
  abandonSession, END_REASONS, logWeight, logMeal, editMeal, cheerMeal, removeMeal, setHabit, logCycle, setCycleSettings, sendMessage, react, markSeen,
  submitCheckin, validateCheckin, archiveCheckins, setConsent, coachViewed, answerHealth, ackHealth, addZone, removeZone, acceptInvite,
  approveDecision, refuseDecision, undoDecision, cardDone, cardLater, assignProgram, propagateTemplate, updateProgram,
  markPaid, addPayment, setBilling, renewForfait, syncBilling, DUE_CATCHUP, addNote, removeNote, setClientStatus, updateClient, addClient, logSessionForClient,
  setCoachRules, setCoach, syncWorld, tick, resolveCard, COMMANDS, run, canStartSession, canFinishSession, propagationPreview, templateOf,
  prepareCheckin, inviteCode, clearCycleDays, unreact, logFreeSet, removeFreeSet,
  reportAlert, withdrawAlert, nameAlert, clearHealth, unclearHealth, clearanceEventText, talkHealth, talkEventText, stoppedToday, leaveCoach, rejoinCoach, soloWorldFrom, broadcast, startNextProgram, cancelNextProgram, startNextProgramNow, backToProgram,
  moveSession, unmoveSession, moveOptions, moveBack, MOVE_DAYS, setMax, removeSession, fixSession,
} from "./commands.js";
// Élève dont l'app vit sur un autre téléphone (V1, sans synchronisation) : rien n'y part d'ici, rien n'en arrive.
import { sessionsUnseen } from "./reach.js";
export { studentAway, sessionsUnseen } from "./reach.js";
export { eraseStudent, isErased } from "./erased.js";
// Fiche corrigée en route (C17) : format et niveau de chaque jour, silence compté depuis le changement, poids visé le plus bas.
export { aloneSince, withCoachSince, minTargetKg, renameIn } from "./fiche.js";
export { ficheAt, sessionOfLog, programOn } from "./util.js";
// Séance notée par le coach, retirée ou corrigée (C17) : `removeSession`, `fixSession` ; son argent : charges.js.
export { coachSession } from "./retrait.js";
export { unsend, unsendAll, unsendState, unseenCopies, hideMessage, shownMessages, quietWord } from "./unsend.js";
// Délai de réponse annoncé par le coach (C16) : le même dans le fil, le bilan envoyé et la carte « Question ».
export { replyWords, replyPromise, replyHours, replyDeadline, sameDayReply, REPLY_ASAP } from "./reply.js";
// Paiements corrigés ou supprimés, modes de règlement, notes privées modifiées (fiche élève, Activité).
export { editPayment, removePayment, PAY_METHODS, editNote, cardBack, tomorrow4h } from "./commands.js";
// Argent (C01 à C05) : ce que règle un paiement, ce qui est à payer et comment un montant reçu s'y répartit, ce que coûte
// une séance ou une absence (une seule fois), séances au-delà du forfait.
export { takePayment, billOver, billSession, offerSession, absenceOfCard } from "./commands.js";
export { payFor, dueCovered, duePaid, paidAhead, dueLeft, dueOnArrival, dueDayOf, lastDue, cents, paymentsOf, withRests, moisOf, deMoisOf } from "./payments.js";
export { monthsAhead, monthsText, missingMonths } from "./months.js";
export { coachWord, notedBy, timeKnown } from "./noted-by.js";
export { formulaSince } from "./arrival.js";
export { dueItems, payPlan, absenceCharge, sessionCharge, billedLog, countsAlone, uncountedSessions, countSession, releaseSession, releaseAbsence } from "./charges.js";
export { forfaitBought, forfaitUnit, renewPlan } from "./forfait.js";
// Corriger ou supprimer un paiement : ce que devient la dette, dit avant de valider (RC-01, RC-02) ; à la séance, l'argent déjà
// reçu (RC-10) ; ce que le coach doit encore à l'élève (RC-09).
export { correctionOf, onHold, aheadSessions, beforeSession, keptDays } from "./payments.js";
export { removalOf, receivedFor, receivedOn } from "./charges.js";
// Une séance d'avance payée en plusieurs fois est UNE séance (VC-02, VC-03) : ce qui est payé, ce qui en manque.
export { waitingSessions, missingIn, paidIn, familyOf, apartOf, priceOf } from "./payments.js";
export { askedAhead, unasked } from "./charges.js";
export { askedEarly, askedEarlyText } from "./solde.js";
export { prepaidOf, strandedOf, prepaidText, careFirst } from "./solde.js";
export { packOf, packRest, packMoney, packBilling, forfaitOf, freshFormula, resumePlan, dueBack } from "./formule.js";
export { changeFormula, closePack } from "./commands.js";
export { alertUnseen } from "./subjects.js";
// Séances en présentiel pas encore notées, avant une pause, la fin du suivi ou une autre formule (RC-08).
export { unnotedOpen, todayUnnoted, withoutUnsaid } from "./presence.js";
// Séance commencée par l'élève dans son app et pas terminée : le coach la note faite avec lui, l'argent ne s'oublie pas (V5C-05).
export { leftLog, leftCounts, leftDid, metLeft, theirSets } from "./left-open.js";
export { moneyAsks } from "./presence.js";
// « Je décale ma séance à dimanche, ok ? » : la demande, lue à la date du message, et où en est l'agenda (V5C-11).
export { moveAsk, moveFact, writtenOn } from "./move-ask.js";
// Une semaine en mots, le même compte partout, et le même mot pour une douleur (V5C-07 à V5C-09).
export { bilanAsks } from "./bilan-asks.js";
export { weekDone, stillAhead, unsaidSaid, weekOver, painWord, painsWord, bilanPains } from "./week-said.js";
// La séance que le coach note pour un jour : ses exercices d'avant ce qui l'a arrêté (VC-04).
export { notedPlan, notedLines } from "./noted-plan.js";
export { programsBefore, canComeBack, RETURN_DAYS } from "./program-back.js";
// Le même programme changé sur deux appareils du coach : tout est gardé, ou une question (RC1-02).
export { joinToSave, joinDraft, sameProgram } from "./program-join.js";
export { doneInstead } from "./program-instead.js";
export { coachPicked } from "./swap.js";
// L'espace solo d'avant et celui qui sort d'un suivi, réunis (E5-04).
export { joinSolo, soloSessions } from "./solo-merge.js";
// La séance avec le coach d'un jour, gardée quand le planning change (V5C-01).
import { withRdv } from "./rdv.js";
export { programsOn } from "./util.js";
// Noter ou corriger après coup, sept jours en arrière (VE-12) ; séance oubliée ouverte ; fuseau du téléphone de l'élève.
export { BACK_DAYS, backDays, backFrom, pastSessions, pastPlan, logPastSession, fixableLog, fixPastSet, addPastSet, dropPastSession, moveLogDays, movePastSession, setPastWeight, logMeasures, logPastMeal, dropPastMeal, setPastHabit, setPastForm, reportPastPain, missedDays } from "./hier.js";
export { settle, closeForgotten, FORGOTTEN_DAYS } from "./settle.js";
export { moveZone } from "./fuseau.js";
export { tzAt, written } from "./util.js";
// Bilan pas encore validé, chiffres recalculés sur les saisies du moment (écran du bilan, copilote).
export { freshCheckin, sessionsSaid } from "./checkin.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Checkin} Checkin */

/**
 * Agenda d'un élève du monde (null si inconnu). App sur un autre téléphone (`sessionsUnseen`) : une séance passée est
 * « pas notée » ici, jamais « manquée ». @param {World} world @param {string} clientId @param {number} now
 */
export function agendaFor(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return null;
  const opts = { decisions: world.decisions, coachName: world.coach ? world.coach.firstName : undefined, solo: !world.coach };
  const ag = withRdv(world, c, agenda(c, programFor(world, clientId), daysOf(world, clientId), rulesOf(world, clientId), now, opts), now);
  if (!sessionsUnseen(world, c)) return ag;
  const blind = (/** @type {import("./agenda.js").AgendaDay} */ d) => (d.status === "manquee" && !d.absent ? { ...d, absent: true } : d);
  return { ...ag, days: ag.days.map(blind), week: ag.week.map(blind) };
}

/**
 * Avancement du programme en cours d'un élève (K7) : `{ week, weeks, startedOn, endsOn, daysLeft, over, next? }`, ou
 * null (élève inconnu, pas de programme, programme sans durée, invitation pas encore ouverte). `next` : cycle suivant
 * déjà assigné avec un début différé, `{ programId, name, startsOn }` (`startsOn` vide : suivi en pause sans date de
 * reprise, il commencera après). `paused`, `open` : voir `progressOf`.
 * @param {World} world @param {string} clientId @param {number} now
 */
export function programProgress(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c || !isNum(now) || awaitingInvite(c, daysOf(world, clientId))) return null;
  const today = todayOf(c, now);
  const pp = progressOf(c, programFor(world, clientId), today, daysOf(world, clientId));
  // Cycle suivant déjà assigné, en attente de son jour (K7) : son nom et sa date de début ("" : après la reprise du suivi).
  const nx = c.nextProgram;
  const np = nx ? arr(world.programs).find(p => p && p.id === nx.programId) : null;
  return pp && nx && np ? { ...pp, next: { programId: np.id, name: np.name, startsOn: nextStartOf(c, today) || "" } } : pp;
}

/** Bilans à valider, du plus ancien au plus récent : ceux que l'élève a envoyés (RC1-40). Préparé par l'app et resté sans réponse, un bilan
 * n'attend rien du coach : le silence a sa carte, ses propositions aussi. @param {World} world @param {number} [now] @returns {Checkin[]} */
export function pendingCheckins(world, now) {
  const active = new Set(arr(world && world.clients).filter(c => c && (!c.status || c.status === "actif")).map(c => c.id));
  return arr(world && world.checkins)
    .filter(c => c && c.status === "a_valider" && !!c.answers && active.has(c.clientId))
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

/**
 * Élèves dont le programme en cours, ou la copie en attente (cycle suivant à début différé, K7), est une copie de ce
 * modèle. Jamais pour un ancien programme, ni pour un suivi terminé (VC-11).
 * @param {World} world @param {string} templateId
 */
export function assignedTo(world, templateId) {
  return arr(world && world.clients).filter(c => {
    if (c.status === "termine") return false;
    const p = programFor(world, c.id);
    if (p && p.templateId === templateId) return true;
    const id = c.nextProgram && c.nextProgram.programId;
    return !!id && arr(world.programs).some(x => x && x.id === id && x.clientId === c.id && x.templateId === templateId);
  });
}
