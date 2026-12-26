// @ts-check
/**
 * File « À traiter » du coach : cartes calculées (jamais stockées ; seul leur état l'est dans `world.cards`).
 * Rangs : 1 Sécurité, 2 Question sans réponse, 3 Bilan à valider, 4 Décrochage, 5 Décision à approuver,
 * 6 Bravo, 7 Activité. Chaque carte dit pourquoi elle est là. Identifiants stables, dérivés de la cause.
 * Consentements respectés : une donnée non partagée ne crée pas de carte.
 * - Une carte traitée dont la cause dure revient au rappel et dit ce qui a déjà été fait (`follow`, follow.js) ; d'ici
 *   là, le sujet est dans « À suivre » (`board`), jamais dans « Tout roule ».
 * - Un signe grave ou une douleur forte reste en tête tant que le coach ne l'a pas vu, sans limite de temps (VE-01).
 * - Un message, un mot de séance ou un bilan qui parle d'un signe (« la tête qui tourne ») : sa carte le dit, la réponse toute prête
 *   prend des nouvelles, aucun bravo à côté (ELV-02, ELV-03, said.js).
 * - Les règles vivent dans leurs modules, lus aussi par la liste et la fiche : silence.js, pains.js, subjects.js, presence.js.
 */
import { fmtDM } from "../lib/dates.js";
import { eur, plural, joinFr, cap as capFirst } from "../lib/format.js";
import { motOf, mots } from "../lib/elision.js";
import { polite } from "../lib/greet.js";
import { fmtKg, num } from "./util.js";
import { hash } from "../lib/rng.js";
import { scheduleOf, progressOf } from "./agenda.js";
import { zoneAu, zoneLe, limitOf, painAdvice } from "./readiness.js";
import { openLog } from "./util.js";
import { rulesOf, clientOf, daysOf, programFor, todayOf, tzOf, coachTzOf, at, shift, gap, dn, kn, logsOf, setsOf, countsForAgenda, isNum, isKey, variant, dayKeyOf, endDot, replyHoursOf, awaitingInvite, dayWord, helpWho } from "./util.js";
import { getExercise } from "../domain/exercises.js";
import { regularWeeks, clientState, openMessages, openProposals, isAck } from "./state.js";
import { deNom, deJour, lateTxt, latesTxt, momentTxt, whenTxt, setTxt, low, exName } from "./words.js";
import { arr } from "./ops.js";
import { freshCheckin, sessionsSaid, decisionTitle, deloadWeek } from "./checkin.js";
import { bilansReviewMinutes } from "./autopilot.js";
import { recordsOfDay, recordsWord, recordsSentence, recordsList } from "./records.js";
import { alertTitle, alertWhat, alertWhy, clearanceWait, stillTitle, betterTitle, unnamed, fromCare } from "./alerts.js";
import { zoneLabel } from "../domain/zones.js";
import { HEALTH_SHORT, JOINT_ID, flaggedAnswers, jointWhere, needsClearance, talkPending } from "../domain/health.js";
import { careSessions } from "./care-plan.js";
import { toldMother, careOf, NO_SCALE } from "./care.js";
import { hidesWeight } from "./weight.js";
import { measuresIn, measureWin, winFact, winSaid, WAIST_DOWN } from "./measures.js";
import { forfaitUsage, forfaitUsedText, forfaitEndFor } from "./forfait.js";
import { absenceCharge, receivedOn, sessionCharge } from "./charges.js";
import { fmtShort } from "../lib/dates.js";
import { shownName } from "./names.js";
import { gestureWords, hiddenAs } from "./follow.js";
import { silenceOf, silenceTitle, silenceWhy } from "./silence.js";
import { painsOf, painTitle, painOver } from "./pains.js";
import { coachDaysOf, swapSpares } from "./shared.js";
import { studentAway } from "./reach.js";
import { isErased } from "./erased.js";
import { alertsToSee, alertCardId, alertCovers, alertUnseen, healthOf, clearedOf, clearedTitle, clearanceOf, lossOf, latePaymentsOf, owedTogether, sickTitle, spentForfaitOf } from "./subjects.js";
import { unnotedOf, coachNotedSince } from "./presence.js";
import { rdvSaid } from "./rdv.js"; // un planning changé depuis : la question dit par quoi la séance était prévue (V5C-01)
import { LEFT_ACTS, leftCard } from "./left-open.js";
import { prepaidOf, prepaidText } from "./solde.js";
import { askedEarly, askedEarlyText } from "./solde.js";
import { swapAside, swapAsked, swapReply } from "./meal-plan.js";
import { beforeSession } from "./payments.js";
import { todayFor, careZonesOf, hasShort } from "./session.js";
import { careWords, checkinTold } from "./health-week.js";
import { careNow, checkinCareNow } from "./care-now.js";
import { newsFirst, saidAlarm, saidDark, saidHarm, newsReplies, darkNews, motherNews, fearNews, shameNews, noCheer } from "./said.js";
import { accidentNews } from "./accident-replies.js";
import { healthRead, worstOf, mustCare, stopFor, plainText, painIn, cantStep, bellyAche } from "../ai/health-read.js";
import { heavyIn, heavyRead } from "../ai/heavy-read.js";
import { heavyReplies, besidePain, aboutFood, bestSpoken, noCopilot, readFirst, HEAVY_WEEK } from "./heavy-replies.js";
import { asksAside, birthNews, birthReplies, toldNews } from "./birth-news.js";
import { moveAsk, moveReplies, dayHint, citedDay, isSick, sickReplies } from "./move-ask.js";
import { lacksTime, shortReplies } from "./short-ask.js";
import { dayReplies, knownReplies } from "./day-replies.js";
import { notAMove } from "./day-topics.js";
import { hardTopic, hardSays, endsThere } from "./hard-replies.js";
import { splitAsks } from "./bilan-asks.js";
import { painReplies, hurtSays, HARD_PAIN, HARD_SPARED } from "./pain-replies.js";
import { bilanOpen, bilanPains, leftLine, painAsk, weekFact, weekOver, SAME_PLAN, FRESH_START, PAIN_NEXT, sameHurt } from "./week-said.js";

export { proposalExpired } from "./state.js";

/**
 * Une séance faite depuis son arrivée : la toute première de son suivi, une autre (un suivi qui reprend, un historique apporté), ou aucune.
 * @param {Record<string, any>} days @param {number} from @returns {"premiere"|"autre"|""}
 */
function startedSince(days, from) {
  let since = false, before = false;
  for (const d of Object.values(days || {})) for (const l of logsOf(d)) if (l.status === "faite" && isNum(l.endedAt)) { if (l.endedAt >= from) since = true; else before = true; }
  return !since ? "" : before ? "autre" : "premiere";
}

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Card} Card */
/** @typedef {import("../lib/types.js").Message} Message */
/** @typedef {import("../lib/types.js").Checkin} Checkin */

/**
 * Cartes montrées d'emblée dans « À traiter » (N-01) : la vue replie les suivantes derrière « Encore N sujets », qui
 * dit ce qu'elles contiennent (paiements et montant compris). Le moteur, lui, ne coupe jamais la file : un plafond
 * silencieux cachait des impayés et faisait passer des élèves en retard pour « Tout roule ».
 */
export const MAX_CARDS = 12;
const RANK = { securite: 1, question: 2, bilan: 3, decrochage: 4, decision: 5, bravo: 6, activite: 7 };

/** @param {string} s @param {number} n */
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * @param {Client} c @param {Card["type"]} type @param {string} id @param {string} title @param {string} why @param {number} atTs
 * @param {Card["actions"]} actions @param {any} ref @param {import("../lib/types.js").Follow} [follow] carte qui revient tant que sa cause dure
 * @returns {Card}
 */
const card = (c, type, id, title, why, atTs, actions, ref, follow) => ({ id, clientId: c.id, type, rank: RANK[type], title, why, at: atTs, actions, ref, ...(follow ? { follow } : {}) });

/** Paliers d'une félicitation : un, deux et trois mois, six mois, un an, puis tous les six mois. @param {number} weeks */
const streakStep = weeks => weeks === 4 || weeks === 8 || weeks === 12 || (weeks > 0 && weeks % 26 === 0);

/** Relances ou rappels déjà partis pour cette carte. @param {import("../lib/types.js").Follow} f */
const sent = f => f.gestures.filter(g => g.how === "relancer" || g.how === "rappel").length;

/** Forfait « bientôt fini », même règle pour la file et l'écran Activité : au plus 3 séances restantes et fin dans les
 * 14 jours (dernière séance prévue par l'agenda, sinon estimée : `forfaitEndFor`). Terminé ou dépassé compte aussi. */
export const FORFAIT_SOON_LEFT = 3, FORFAIT_SOON_DAYS = 14;
/** @param {number} left séances restantes (0 ou moins : terminé) @param {number} daysToEnd jours jusqu'à la fin estimée */
export const forfaitSoon = (left, daysToEnd) => left <= 0 || (left <= FORFAIT_SOON_LEFT && daysToEnd <= FORFAIT_SOON_DAYS);

/** Boutons d'une séance en présentiel pas notée. */
const UNNOTED = Object.freeze({ noter: "Séance faite : la noter", pas_la: "Pas eu lieu" });

/**
 * Ce que devient la séance du jour après une douleur, lu dans la séance elle-même (VE-05) : ce que l'élève voit, jamais
 * « mode prudent » pour une séance légère ou un repos. "" : rien de prévu aujourd'hui (une séance possible n'est pas prévue).
 * @param {World} world @param {Client} c @param {number} now
 */
function sessionSays(world, c, now) {
  const plan = todayFor(world, c.id, now);
  if (!plan || !plan.sessionId || plan.kind !== "seance" || plan.optional) return "";
  if (plan.mode === "prudente") return "Sa séance du jour passe en mode prudent.";
  if (plan.mode === "legere") return `Sa séance du jour est légère : ${(plan.light || "marche, mobilité").replace(", ", " et ")}.`;
  return plan.mode === "repos" ? "Pas de séance aujourd'hui : repos." : "Sa séance du jour reste normale.";
}

/**
 * Carte d'une douleur (pains.js) : à partir du seuil du coach, un signal de sécurité transmis quel que soit le consentement
 * « forme » (comme les alertes K1 ; l'élève le lit dans « J'ai mal » et dans « Ce que {coach} voit ») ; plus légère, elle
 * n'est là que si elle dure, et si la forme est partagée.
 * @param {World} world @param {Client} c @param {number} now @param {import("./pains.js").PainSubject} p
 */
function painCard(world, c, now, p) {
  const first = shownName(world, c) || "Ton élève", tz = tzOf(c), today = todayOf(c, now), R = rulesOf(world, c.id);
  const { date, zone, score, note, severe } = p.note;
  const day = daysOf(world, c.id)[date], logs = logsOf(day), isToday = date === today;
  const subs = logs.flatMap(l => arr(l.subs).filter(s => swapSpares(s, zone)).map(s => ({ ...s, logId: l.id }))); // ceux de CETTE douleur (RE-11)
  const stopped = logs.some(l => l.stopReason === "douleur");
  const said = [];
  // Notée un autre jour que le sien (« Hier », dictée) : l'app a montré la conduite à ce moment-là, pas « ce jour-là » (RE-04).
  const after = dayKeyOf(p.note.at, tz) > date;
  if (severe && after) {
    said.push(`Douleur forte notée après coup, ${whenTxt(p.note.at, now, tz)}. L'app lui a montré quoi faire : ${painAdvice(zone).told(dayKeyOf(p.note.at, tz) === today ? "aujourd'hui" : "le jour même")}.`);
  } else if (severe) {
    said.push(`Douleur forte signalée ${(p.note.during || stopped) && isToday ? "pendant la séance" : `${whenTxt(p.note.at, now, tz)}${p.note.during || stopped ? ", pendant la séance" : ""}`} : ${stopped ? "séance arrêtée, aucun exercice remplacé" : `pas ${logs.some(countsForAgenda) ? "d'autre séance" : "de séance"} ${isToday ? "aujourd'hui" : "ce jour-là"}`}. L'app lui a dit : ${painAdvice(zone).told(isToday ? "aujourd'hui" : "le jour même")}.`);
  } else if (p.note.signal) {
    // Seuil de douleur propre à cet élève (CP-31), ou changé depuis que la douleur est notée (VC-08) : la carte le dit, pour que
    // le coach sache quelle règle a joué.
    const limit = limitOf(p.note, R.painThreshold), then = limit !== R.painThreshold;
    const own = R.painThreshold !== rulesOf(world).painThreshold, over = score > limit;
    said.push(`Douleur ${after ? "notée après coup," : "signalée"} ${p.note.during && isToday ? "pendant la séance" : `${whenTxt(p.note.at, now, tz)}${p.note.during ? ", pendant la séance" : ""}`}, ${then ? `${over ? "au-dessus du" : "au"} seuil d'alors (${limit}/10)` : own ? `${over ? "au-dessus du" : "au"} seuil fixé pour ${first} (${R.painThreshold}/10)` : `${over ? "au-dessus de" : "à"} ton seuil (${R.painThreshold}/10)`}.`);
    const swaps = subs.filter(s => s.to);
    if (swaps.length) {
      // L'exercice en cours d'abord, sinon le premier hors échauffement.
      const doing = new Set(logs.flatMap(l => setsOf(l).map(x => x.itemId)));
      const s = swaps.find(x => doing.has(x.itemId)) || swaps.find(x => { const e = getExercise(x.from); return !e || e.region !== "mobilite"; }) || swaps[0];
      const swap = `${exName(s.from)} → ${low(exName(s.to))}${/prévue par/.test(s.why || "") ? ", l'alternative que tu as prévue" : ""}`;
      said.push(swaps.length > 1 ? `${swaps.length} exercices remplacés, dont ${swap}.` : `Exercice remplacé : ${swap}.`);
    } else if (subs.length) said.push("Exercice retiré, aucune alternative prévue.");
    else if (isToday && !logs.some(countsForAgenda)) said.push(sessionSays(world, c, now));
  }
  if (p.long && !p.past) said.push(`${p.note.signal ? "Cette douleur dure" : "Signalée"} depuis ${p.note.signal ? `${p.days} jours (${fmtDM(p.since)})` : `le ${fmtDM(p.since)}`}, jusqu'à ${p.max}/10. Au-delà de 7 jours, conseille d'en parler à un professionnel de santé.`);
  if (p.latest) said.push(p.latest.score ? endDot(`Depuis : ${p.latest.score}/10 ${dayWord(p.latest.date, today)}`) : endDot(`Depuis, plus de douleur : « aucune » notée ${dayWord(p.latest.date, today)}`));
  const unwell = note ? newsFirst([note], toldMother(c)) : null; // « ça me lance, et j'ai la tête qui tourne » : ses mots d'abord (ELV-02)
  if (note) { const t = cut(note.replace(/\s+/g, " "), 120); said[unwell ? "unshift" : "push"](`${first} précise : « ${t} »${/[.!?…]$/.test(t) ? "" : "."}`); }
  const done = gestureWords(world, p.follow, now, "relance", `Vu avec ${first}`);
  if (done && p.follow.news && !p.again) said.push(endDot(done)); else if (done) said.unshift(painOver(p) ? endDot(done) : `${done}, toujours là.`);
  const live = isToday ? openLog(day) : null;
  const seen = { id: "vu", label: `Vu avec ${first}` }, reply = { id: "repondre", label: "Répondre", primary: true };
  return card(c, "securite", p.id, painTitle(p, first, today), said.filter(Boolean).join(" "), Math.min(now, p.note.at),
    live && !severe && p.note.signal ? [reply, { id: "remplacer", label: "Changer l'exercice" }, seen] : [reply, seen, { id: "ouvrir", label: "Ouvrir la fiche" }],
    { kind: p.note.signal ? "douleur" : "douleur_longue", date, zone, score, severe, since: p.since, days: p.days, max: p.max, long: p.long, over: painOver(p),
      logId: live ? live.id : subs.length ? subs[0].logId : undefined, subs: subs.map(s => ({ itemId: s.itemId, from: s.from, to: s.to })), alertId: `pain_${date}_${zone}`, ...(note ? { note } : {}), ...(unwell ? { care: true } : {}) }, p.follow);
}

/** Feu vert d'un médecin dit par l'élève (EL1-07). */
const BACK_TO_NORMAL = "Ses séances redeviennent normales.", ASK_DOCTOR = "Demande-lui ce que le médecin a dit.";

/**
 * « Je suis malade » (EL1-18), aujourd'hui, ou hier si le coach ne l'a pas encore vu ; `since` : le premier jour de suite. null : l'élève va
 * mieux, ou c'est « Pas encore bien » après un signe grave (sa carte le dit). @param {Record<string, import("../lib/types.js").Day>} days @param {string} today
 * @returns {{ date: string, since: string }|null}
 */
function sickOf(days, today) {
  const ill = (/** @type {string} */ k) => { const d = days[k]; return !!d && !!d.sick && !(d.readiness && d.readiness.afterAlert === "non"); };
  const now = days[today], back = !!now && ((!!now.readiness && now.readiness.afterSick === "oui") || logsOf(now).length > 0);
  const date = ill(today) ? today : !back && ill(shift(today, -1)) ? shift(today, -1) : null;
  if (!date) return null;
  let since = date;
  while (ill(shift(since, -1))) since = shift(since, -1);
  return { date, since };
}

/**
 * Cartes d'un élève (avant tri, regroupement et masquage). Son nom y est celui que lit le coach (`shownName` : l'initiale
 * du nom quand deux élèves ont le même prénom).
 * @param {World} world @param {Client} c @param {number} now @param {Map<string, Message[]>} msgsBy @returns {Card[]}
 */
function cardsFor(world, c, now, msgsBy) {
  /** @type {Card[]} */
  const out = [];
  const first = shownName(world, c) || "Ton élève";
  const active = !c.status || c.status === "actif";
  const days = daysOf(world, c.id);
  const today = todayOf(c, now);
  const tz = tzOf(c);
  const coachWord = "Vu avec " + first;
  const cap = (/** @type {number} */ t) => Math.min(now, t);
  // Un signe grave attend le coach : aucune relance type à cet élève, pas même d'argent (VE-01).
  const alarmed = alertUnseen(world, c, now);
  // ---------- 7. Activité : paiements (même en pause)
  const b = c.billing;
  for (const { id, payment: p, late, follow } of latePaymentsOf(world, c, now)) {
    // Une seule formule partout : « Thomas : 150 € en retard de 12 jours ». Rangée avec les décisions (rang 5) :
    // de l'argent dû passe avant les bravos. Relancé et toujours dû : la carte revient et le dit (C08).
    const done = gestureWords(world, follow, now, "rappel");
    out.push({ ...card(c, "activite", id, `${first} : ${lateTxt(p.amount, late)}`,
      `${done ? `${done}, toujours rien reçu. ` : ""}${endDot(`${p.label ? `${p.label.charAt(0).toUpperCase()}${p.label.slice(1)}, échéance` : "Échéance"} du ${fmtDM(p.date)}`)}`,
      cap(at(shift(p.date, 7), 9, 0, tz)), [{ id: "paye", label: "Marquer payé", primary: true }, ...(alarmed ? [] : [{ id: "relancer", label: "Relancer" }]), { id: "plus_tard", label: "Plus tard" }],
      { kind: "paiement", paymentId: p.id, amount: p.amount, date: p.date, again: sent(follow), ...(p.restOf ? { rest: true } : {}) }, follow), rank: RANK.decision });
  }
  // ---------- 7. Activité : reprise prévue d'un suivi en pause, dès le jour dit (la reprise reste un geste du coach).
  // Rangée avec les décisions (rang 5), comme l'argent dû : la date promise au coach (« la file te le rappellera ce
  // jour-là ») ne passe pas derrière les bravos (N-03).
  if (c.status === "en_pause" && isKey(c.pausedUntil) && /** @type {string} */ (c.pausedUntil) <= today) {
    const day = /** @type {string} */ (c.pausedUntil);
    out.push({ ...card(c, "activite", `c-act-reprise-${c.id}-${day}`, `${first} : reprise prévue ${day === today ? "aujourd'hui" : `le ${fmtDM(day)}`}`,
      `Son suivi est ${day === today ? "en pause" : `toujours en pause, date de reprise passée (le ${fmtDM(day)})`}. Reprends-le : son programme et les rappels repartent, et un mot s'ajoute à vos messages. Pour repousser, change la date depuis sa fiche.`,
      cap(at(day, 8, 0, tz)), [{ id: "reprendre", label: "Reprendre le suivi", primary: true }, { id: "ouvrir", label: "Ouvrir la fiche" }, { id: "plus_tard", label: "Plus tard" }],
      { kind: "reprise", until: day }), rank: RANK.decision });
  }
  // ---------- 7. Activité : l'élève a arrêté son suivi (K2), pendant 14 jours
  if (c.status === "termine" && c.endedBy === "eleve" && isNum(c.endedAt) && c.endedAt <= now && now - c.endedAt < 14 * 86400000) {
    const pays = b ? arr(b.payments).filter(p => p && p.status !== "paye" && !beforeSession(p)).length : 0, early = askedEarlyText({ months: 0, sessions: askedEarly(c, now).sessions });
    const more = (forfaitUsage(b) || { over: 0 }).over; // séances au-delà du forfait : dues, même après son départ
    const gone = isErased(c); // compte effacé : tout ce qui venait de son app est parti avec (engine/erased.js)
    out.push(card(c, "activite", gone ? `c-act-gone-${c.id}` : `c-act-left-${c.id}-${c.endedAt}`, gone ? `${first} a effacé son compte` : `${first} a arrêté son suivi`,
      `${gone ? "Ses séances, ses messages et ses mesures ne sont plus là. Tu gardes son nom, ses paiements et tes notes." : `Arrêté ${whenTxt(c.endedAt, now, tz)}, depuis son app. Son historique reste dans sa fiche.`}${b && b.formula === "mensuel" && b.price > 0 ? " Pense à arrêter son abonnement." : ""}${pays ? ` ${pays > 1 ? `${pays} paiements` : "Un paiement"} encore en attente.` : ""}${early && ` ${early}`}${more ? ` ${plural(more, "séance")} au-delà du forfait, encore ${more > 1 ? "dues" : "due"}.` : ""} ${prepaidText(prepaidOf(c, now))}`.trim(),
      cap(c.endedAt), [{ id: "vu", label: "Vu", primary: true }, { id: "ouvrir", label: "Ouvrir la fiche" }], { kind: "depart", endedAt: c.endedAt }));
  }
  // ---------- 1. Sécurité : alerte signalée par l'élève (K1), quel que soit le consentement « forme », en tête de file,
  // tant que le coach ne l'a pas vue, avec sa date (VE-01) ; des idées noires reviennent une fois, une semaine après
  for (const { date, alert: al, still, better, follow } of alertsToSee(world, c, now)) {
    const well = !!better && better.how === "oui", since = better ? (better.at ? whenTxt(better.at, now, tz) : dayWord(better.date, today)) : "";
    const logs = logsOf(days[date]);
    const stopped = logs.some(l => l.id === al.logId && l.stopReason === al.kind) || logs.some(l => l.stopReason === al.kind && isNum(l.endedAt) && Math.abs(l.endedAt - al.at) < 60000);
    const again = !still && !!follow && follow.gestures.length > 0;
    // La date dans le titre dès le lendemain : deux signes de la même sorte ne se confondent pas.
    const dated = date === today ? alertTitle(al.kind, first) : `${alertTitle(al.kind, first)} ${dayWord(date, today)}`;
    const x = card(c, "securite", alertCardId(al), still ? (well ? betterTitle : stillTitle)(al.kind, first, date, today) : again ? `${first} : reprendre des nouvelles` : dated,
      still ? (well ? `${endDot(`« Pas encore bien » ${whenTxt(still, now, tz)}, puis « Je vais mieux » ${since}`)} Prends des nouvelles : l'avis d'un médecin reste attendu avant les séances normales.`
        : `Réponse à « Comment ça va depuis ? », ${whenTxt(still, now, tz)} : « Pas encore bien ». L'app lui a dit d'en parler à un médecin, et de se reposer.${better ? ` Depuis, ${since} : « Un peu mieux ».` : ""} Prends des nouvelles maintenant, par téléphone si tu peux.`)
      : again ? `${endDot(dated)} ${gestureWords(world, follow, now, "relance", `Vu avec ${first}`)} : une semaine après, un mot ou un appel compte.` : alertWhy(al.kind, whenTxt(al.at, now, tz), stopped, first, al.note, { unsure: isNum(al.namedAt), care: fromCare(al), mother: stopFor(al.kind, al.note, toldMother(c)) === "maternite" }), cap(still || al.at),
      [{ id: "repondre", label: "Écrire", primary: true }, { id: "vu", label: coachWord }, { id: "ouvrir", label: "Ouvrir la fiche" }],
      { kind: "alerte", alertId: al.id, alertKind: al.kind, date, ...(still ? { still, ...(well ? { better: true } : {}) } : {}), ...(again ? { again: true } : {}), ...(unnamed(al) ? { ask: true } : {}), ...(al.logId ? { logId: al.logId } : {}), ...(al.note ? { note: al.note } : {}) }, follow);
    x.top = true;
    out.push(x);
  }
  // Douleur forte : la même règle, même si le suivi vient de s'arrêter ou de se mettre en pause.
  const pains = painsOf(world, c, now);
  for (const p of pains) if (active || (p.note.severe && !p.follow.gestures.length)) out.push(painCard(world, c, now, p));
  if (!active) unnoted(); // séance d'avant la pause ou la fin du suivi : elle attend toujours le coach (RC-08)
  if (!active || awaitingInvite(c, days)) return out;
  const program = programFor(world, c.id);
  // ---------- 7. Activité : l'élève vient d'ouvrir son invitation (K11), pendant 3 jours
  const jAt = c.invite && isNum(c.invite.joinedAt) ? c.invite.joinedAt : null;
  if (jAt !== null && jAt <= now && now - jAt < 3 * 86400000 && world.coach) {
    const began = startedSince(days, jAt); // sa première séance est déjà faite : c'est la nouvelle, le nom du programme peut attendre
    out.push(card(c, "activite", `c-act-joined-${c.id}-${jAt}`, `${first} a rejoint ton suivi`,
      `${studentAway(world, c) ? "Suivi démarré" : "Lien ouvert"} ${momentTxt(jAt, now, tz)}.${began ? ` ${began === "premiere" ? "Première séance déjà faite" : "Une séance déjà faite depuis"}.` : program ? ` Programme : ${program.name}.` : " Pas encore de programme : prépare le sien."}`,
      cap(jAt), program ? [{ id: "repondre", label: "Lui écrire", primary: true }, { id: "vu", label: "Vu" }] : [{ id: "ouvrir", label: "Préparer son programme", primary: true }, { id: "vu", label: "Vu" }],
      { kind: "arrivee", joinedAt: jAt }));
  }
  // ---------- 4. « Je suis malade » (EL1-18) : une carte par maladie. Une séance en présentiel de ce jour-là attend déjà le coach : elle le dit.
  const ill = sickOf(days, today);
  if (ill && !(ill.date !== today && unnotedOf(world, c, now).some(u => u.date === ill.date))) {
    out.push({ ...card(c, "activite", `c-act-malade-${c.id}-${ill.since}`, ill.date === today ? sickTitle(first) : `${first} était malade hier`, "Son programme reprend quand ça va mieux.",
      cap(at(ill.date, 8, 0, tz)), [{ id: "repondre", label: "Prendre des nouvelles", primary: true }, { id: "vu", label: "Vu" }], { kind: "malade", date: ill.date, since: ill.since }), rank: RANK.decrochage });
  }
  // ---------- 7. Activité : fin de programme (K7), quand il reste 7 jours ou moins (ou c'est dépassé) ; rien si le cycle
  // suivant est déjà prévu (`nextProgram`)
  const pp = program && !c.nextProgram ? progressOf(c, program, today, days) : null;
  if (program && pp && (pp.over || pp.daysLeft <= 7)) {
    const since = gap(pp.endsOn, today);
    const prog = `Programme ${deNom(first)}`;
    const title = pp.over ? (since === 1 ? `${prog} terminé hier` : `${prog} terminé depuis ${since} jours`)
      : pp.daysLeft === 0 ? `${prog} se termine aujourd'hui` : pp.daysLeft === 1 ? `${prog} : fin demain` : `${prog} : fin dans ${pp.daysLeft} jours`;
    const src = program.templateId || program.id;
    out.push(card(c, "activite", `c-act-fin-${program.id}-${pp.endsOn}`, title,
      `${endDot(`${program.name} : semaine ${pp.week} sur ${pp.weeks}, ${pp.over ? "terminé le" : "fin le"} ${fmtDM(pp.endsOn)}`)} Prépare la suite : un nouveau cycle, ou 4 semaines de plus.`,
      cap(at(shift(pp.endsOn, -7), 8, 0, tz)),
      [{ id: "nouveau_cycle", label: "Nouveau cycle", primary: true }, { id: "prolonger", label: "Prolonger de 4 semaines" }, { id: "plus_tard", label: "Plus tard" }],
      { kind: "fin_programme", programId: program.id, ...(program.templateId ? { templateId: program.templateId } : {}), endsOn: pp.endsOn, daysLeft: pp.daysLeft, over: pp.over,
        week: pp.week, weeks: pp.weeks, assignPath: `#/coach/assigner/${encodeURIComponent(src)}?eleve=${encodeURIComponent(c.id)}&cycle=1` }));
  }
  // ---------- 7. Activité : séance en présentiel que personne n'a notée (K8). L'app ne sait pas si l'élève est venu, ni
  // si le coach était là : elle ne l'affirme pas (presence.js). Rien n'est décalé ni décompté, le coach décide.
  function unnoted() { for (const u of unnotedOf(world, c, now)) {
    if (u.cancelled && !isNum((world.cards && world.cards[u.id] || {}).done)) continue;
    // Déjà comptée (paiement encaissé, puis carte remise dans la file) : on le dit, et rien ne se compte deux fois (C01).
    // Payée en partie : ce qui manque se facture encore (RC-03). Payée d'avance, ou ce jour-là : la compter ne demande que ce qui
    // manque (RC-10).
    const own = u.left ? sessionCharge(c, u.left, u.date) : null;
    const ch = u.left ? own && { ...own, left: Math.round((own.amount - own.cashed) * 100) / 100 } : absenceCharge(c, u.date), paid = ch ? null : receivedOn(c, u.date);
    const miss = ch ? (ch.payments.some(p => p.kept) ? ch.left : 0) : paid ? paid.left : 0;
    const already = paid ? `${eur(paid.sum)} ${paid.how}${miss ? `, il en manque ${eur(miss)}` : ""}. ` : !ch ? "" : ch.by !== "paiement" ? "Déjà décomptée du forfait. "
      : ch.paid && ch.left > 0 ? `${eur(ch.cashed)} déjà payés, il en manque ${eur(ch.left)}. ` : `Déjà ${ch.paid ? "payée" : "facturée"} (${eur(ch.amount)}). `;
    const charge = miss ? `Facturer les ${eur(miss)}` : ch ? "" : b && b.formula === "forfait" ? "Décompter du forfait" : paid ? "Compter la séance" : b && b.formula === "seance" && b.price > 0 ? "Facturer la séance" : "";
    // Le même compte que la carte forfait, Activité et la fiche (forfait.js), absences déjà décomptées comprises.
    const fu = forfaitUsage(b);
    const rest = fu ? fu.total - fu.used : null;
    const left = rest === null ? "" : rest < 0 ? ` Déjà ${plural(-rest, "séance")} au-delà du forfait de ${b && b.sessionsTotal}.`
      : ` Forfait : ${plural(rest, "séance restante", "séances restantes")} sur ${b && b.sessionsTotal}.`;
    // Commencée par l'élève et pas terminée (V5C-05) : la noter faite ensemble, la compter telle quelle, ou dire que c'était sans lui.
    if (u.left) {
      const t = leftCard(world, /** @type {any} */ (u), first, today, `${already || (!charge ? "" : fu ? "Rien n'est encore décompté." : "Rien n'est encore facturé.")}${left}`.replace(/ {2,}/g, " ").trim());
      out.push(card(c, "activite", u.id, t.title, t.why, cap(at(shift(u.date, 1), 8, 0, tz)),
        [{ id: "noter", label: LEFT_ACTS.noter, primary: true }, ...(charge ? [{ id: "decompter", label: charge }] : []), { id: "pas_la", label: LEFT_ACTS.pas_la }],
        { kind: "absence", date: u.date, sessionId: u.sessionId, sessionName: u.name, left: u.left.id }));
      continue;
    }
    out.push(card(c, "activite", u.id, `${first} : séance ${deJour(u.date, today)} pas notée`,
      `${u.sick ? `${first} a noté « malade » ce jour-là. ` : ""}${already}${rdvSaid(world, c.id, u.date)} : ${u.name}. Rien n'est noté, et rien n'est décalé : tu choisis la suite.${left}`,
      cap(at(shift(u.date, 1), 8, 0, tz)),
      [{ id: "noter", label: UNNOTED.noter, primary: true }, ...(charge ? [{ id: "decompter", label: charge }] : []), { id: "pas_la", label: UNNOTED.pas_la }, ...(charge ? [] : [{ id: "vu", label: "Vu" }])],
      { kind: "absence", date: u.date, sessionId: u.sessionId, sessionName: u.name, ...(u.sick ? { sick: true } : {}) }));
  } }
  unnoted();
  // ---------- 1. Sécurité
  const asked = healthOf(world, c, now);
  if (asked) {
    // Chaque réponse telle qu'elle a été donnée (« oui », ou « je ne sais pas ») ; feu vert attendu : séances douces.
    const said = flaggedAnswers(c.health), words = said.yes.map(id => (c.health.words || {})[id]).filter(Boolean);
    // « Laquelle ? » (RC1-16) : les zones choisies sous « Où ? », sinon que l'élève ne l'a pas dit.
    const where = jointWhere(c.health), joint = where === "zones" ? joinFr(arr(c.health.zones).map(z => zoneLabel(z.zone).toLowerCase())) : where === "nsp" ? "sans savoir où" : "sans dire où";
    const names = (/** @type {string[]} */ ids) => `${joinFr(ids.slice(0, 3).map(id => HEALTH_SHORT[id] + (id === JOINT_ID && (where === "zones" || ids === said.yes) ? ` (${joint})` : "")))}${ids.length > 3 ? ` et ${plural(ids.length - 3, "autre")}` : ""}`;
    const list = [said.yes.length || !said.unsure.length ? `Oui à : ${said.yes.length ? names(said.yes) : "une question"}` : "", said.unsure.length ? `Ne sait pas pour : ${names(said.unsure)}` : ""].filter(Boolean).join(". ");
    const t = c.invite && isNum(c.invite.joinedAt) && dayKeyOf(c.invite.joinedAt, tz) === c.health.date ? c.invite.joinedAt : at(c.health.date || today, 9, 0, tz);
    // Feu vert attendu : la règle unique du moteur (questionnaire et signe grave signalé, NE-01).
    const wait = clearanceWait(c, days)
      ? "En attendant le feu vert d'un médecin, ses séances restent douces (marche et mobilité, sans charge) ; note-le dans sa fiche quand il arrive."
      : careSessions(c) ? `${careSessions(c)}.${talkPending(c.health).length ? " Quand c'est fait, note-le dans sa fiche." : ""}`
      : asked.cleared !== null ? BACK_TO_NORMAL
      : `Ses séances ne sont pas bloquées : son app lui a donné un conseil pour ${said.unsure.length ? "chaque réponse" : "chaque « oui »"}.`;
    // Le coach a déjà écrit, et rien de neuf depuis : la carte demande la suite, elle ne répète pas l'alerte (RC1-16).
    const done = gestureWords(world, asked.follow, now, "relance"), last = asked.follow.gestures[asked.follow.gestures.length - 1];
    const back = !!last && asked.shown && !asked.follow.news, talked = back && arr(world.messages).some(m => m && m.clientId === c.id && m.from === "eleve" && m.at > last.at);
    const cleared = !back && asked.cleared !== null; // le feu vert dit depuis passe devant : c'est lui, la nouvelle (EL1-07)
    const main = talked || cleared ? "vu" : "repondre";
    out.push(card(c, "securite", asked.id, talked ? `${first} : vous avez pu parler de sa santé ?` : back ? `${first} ne t'a pas encore répondu sur sa santé` : cleared ? clearedTitle(first) : `${first} a répondu « ${said.word} » au questionnaire santé`,
      `${words.length ? `${first} précise : « ${words.join(" ; ")} ». ` : ""}${done ? `${endDot(done)} ` : ""}${cleared ? `Questionnaire santé, ${low(list)}` : list}. ${wait} ${cleared ? ASK_DOCTOR : "Confirme que tu en as tenu compte."}`,
      cap(cleared && asked.cleared !== null ? asked.cleared : t), [{ id: "repondre", label: "Écrire", ...(main === "repondre" ? { primary: true } : {}) }, { id: "vu", label: coachWord, ...(main === "vu" ? { primary: true } : {}) }, { id: "ouvrir", label: "Voir les réponses" }],
      { kind: "sante", date: c.health.date, ...(cleared ? { cleared: true } : {}) }, asked.follow));
  }
  // Feu vert dit par l'élève, le questionnaire déjà vu (ou après un signe grave) : une nouvelle, une fois (EL1-07).
  const told = clearedOf(world, c, now);
  if (told) {
    out.push(card(c, "securite", told.id, clearedTitle(first), `Dit dans son app ${whenTxt(told.at, now, tz)}. ${careSessions(c) ? endDot(careSessions(c)) : BACK_TO_NORMAL} ${ASK_DOCTOR}`,
      cap(told.at), [{ id: "vu", label: coachWord, primary: true }, { id: "repondre", label: "Écrire" }, { id: "ouvrir", label: "Ouvrir la fiche" }], { kind: "feu_vert_dit", at: told.at }));
  }
  // Feu vert d'un médecin attendu : la carte d'origine est vue, ses séances restent douces, le coach ne l'oublie pas (C08).
  const go = clearanceOf(world, c, now);
  if (go) {
    const done = gestureWords(world, go.follow, now, "relance", `Vu avec ${first}`);
    out.push(card(c, "securite", go.id, go.talk ? `${first} : avis d'un professionnel de santé attendu` : `${first} attend toujours le feu vert d'un médecin`,
      `${done ? `${endDot(done)} ` : ""}${go.told ? `${first} t'a parlé d'une grossesse ou d'un accouchement récent. ` : ""}${endDot(`Ses séances restent douces (marche et mobilité, sans charge) depuis le ${fmtDM(go.since)}`)} ${go.talk ? `Quand ${first} en a parlé, note-le dans sa fiche.` : "Quand le feu vert arrive, note-le dans sa fiche."}`,
      cap(at(go.since, 9, 0, tz)), [{ id: "repondre", label: "Écrire", primary: true }, { id: "vu", label: coachWord }, { id: "ouvrir", label: "Ouvrir la fiche" }],
      { kind: "feu_vert", since: go.since, ...(go.talk ? { talk: true } : {}), ...(go.told && !go.follow.gestures.length ? { news: true } : {}) }, go.follow));
  }
  const lose = lossOf(world, c, now);
  if (lose) {
    const { loss, follow } = lose, done = gestureWords(world, follow, now, "relance");
    out.push(card(c, "securite", lose.id, `${first} perd du poids vite`,
      `${done ? `${done}, ça continue. ` : ""}−${num(loss.rate * 100, 1)} % par semaine sur 3 semaines (${fmtKg(loss.from)} → ${fmtKg(loss.to)}). Au-delà de 1 %, mieux vaut ralentir.`,
      cap(at(today, 7, 0, tz)), [{ id: "ouvrir", label: "Ouvrir la fiche", primary: true }, { id: "repondre", label: "Écrire" }, { id: "vu", label: "Vu" }],
      { kind: "perte", rate: loss.rate, from: loss.from, to: loss.to }, follow));
  }
  // ---------- 2. Question sans réponse (`openMessages`, la règle de la liste et de la fiche). Un message qui a levé une
  // alerte encore active est porté par la carte Sécurité (rang 1, sans « Plus tard » ni « Pas besoin de réponse ») : il ne
  // fait pas, en plus, une question ; retirée par l'élève, l'alerte rend le message à la file.
  const pending = openMessages(msgsBy.get(c.id) || [], now, alertCovers(world, c));
  const said = newsFirst(pending.map(m => m.text), toldMother(c)), alarm = saidAlarm(said) || saidHarm(said); // ce qu'ils disent de sa santé (ELV-02)
  const heavy = said ? null : heavyOf(pending.map(m => String(m.text || "")), c); // « j'en peux plus », « j'ai plus mes règles »
  if (pending.length) {
    const f = pending[0], l = pending[pending.length - 1];
    const kind = pending.some(m => m.kind === "texte") ? "texte" : f.kind;
    const title = f.toCoach ? `${first} : question transmise par l'assistant` : kind === "vocal" ? `${first} t'a envoyé une note vocale` : kind === "photo" ? `${first} t'a envoyé une photo` : `${first} t'a écrit`;
    // Extrait : le dernier message, de préférence une question ; un message qui parle d'un signe passe avant (ELV-02), puis une douleur
    // (EL1-09) : « J'ai mal au genou depuis hier » ne se perd pas derrière « C'est quoi une série ? ».
    const texts = pending.filter(m => m.text).reverse();
    const txt = said && alarm ? said.text : heavy ? heavy.text : hurtIn(texts.map(m => m.text), c) || (texts.find(m => /\?/.test(m.text || "")) || texts[0] || {}).text || "";
    const excerpt = txt ? `« ${cut(txt.replace(/\s+/g, " "), 90)} » ` : kind === "vocal" && isNum(f.sec) ? `Note vocale de ${Math.floor(f.sec / 60)}:${String(f.sec % 60).padStart(2, "0")}. ` : "";
    out.push(card(c, "question", `c-q-${l.id}`, pending.length > 1 ? `${title} (${pending.length} messages)` : title,
      `${excerpt}${alarm ? "Prends d'abord de ses nouvelles. " : (heavy && bestSpoken(heavy.kind)) || (said && said.read.kind === "larmes") ? "Un appel vaudra mieux qu'un message. " : ""}Sans réponse depuis ${momentTxt(f.at, now, tz)}.`, f.at,
      // « Pas besoin de réponse » (un « Merci ! », une info) : la carte s'en va, et c'est dit tel quel. Pour répondre plus
      // tard, « Plus tard » la fait revenir avant l'échéance promise.
      [{ id: "repondre", label: "Répondre", primary: true }, { id: "vu", label: "Pas besoin de réponse" }, { id: "plus_tard", label: "Plus tard" }],
      { messageIds: pending.map(m => m.id), excerpt: txt ? cut(txt, 200) : "", allText: cut(texts.slice().reverse().map(m => String(m.text).replace(/\s+/g, " ")).join(" / "), 1500),
        firstAt: f.at, kind, ...(said ? { care: true } : (heavy && noCopilot(heavy.kind)) || birthNews(pending.map(m => String(m.text || "")), c, today) ? { news: true } : {}), ...replyRef(world, f.at) }));
  }
  // ---------- 3. Bilans à valider, ceux que l'élève a envoyés (`props` : `openProposals`, ni périmées, ni fondées sur un poids qu'il garde pour lui)
  const props = openProposals(world, c, today);
  for (const chk of arr(world.checkins)) {
    if (!chk || chk.clientId !== c.id || chk.status !== "a_valider" || !chk.answers) continue;
    const m = freshCheckin(world, chk, now).metrics || /** @type {any} */ ({});
    const bits = [];
    if (isNum(m.done)) bits.push(sessionsSaid(m));
    if (isNum(m.weightAvg) && isNum(m.weightPrevAvg)) { const d = Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10; bits.push(`poids ${d > 0 ? "+" : d < 0 ? "−" : "±"}${num(Math.abs(d), 1)} kg`); }
    if (Array.isArray(m.prs) && m.prs.length) bits.push(plural(m.prs.length, "record"));
    const nProp = arr(chk.proposals).filter(id => props.some(d => d.id === id)).length;
    const sub = /** @type {any} */ (chk).submittedAt;
    const top = bilanFirst(chk, c, today);
    const hurt = top ? "" : bilanHurt(chk, c);
    const ans = hurt ? `« ${cut(hurt.replace(/\s+/g, " "), 90)} »` : top === "sante" ? "Ses réponses parlent de sa santé : à lire d'abord." : top ? "Ses réponses méritent un vrai mot : à lire d'abord." : "Réponses reçues.";
    out.push(card(c, "bilan", `c-bilan-${chk.id}`, `Bilan ${deNom(first)} à valider`,
      `Semaine du ${fmtDM(chk.week)} : ${bits.join(", ") || "rien de noté"}.${nProp ? ` ${nProp > 1 ? `${nProp} propositions` : "Une proposition"} à valider.` : ""} ${ans}`,
      cap(isNum(sub) ? sub : at(dueFor(c, chk.week), 8, 0, tz)), [{ id: "ouvrir", label: "Ouvrir le bilan", primary: true }, { id: "plus_tard", label: "Plus tard" }],
      { checkinId: chk.id, week: chk.week, due: dueFor(c, chk.week), ...(top === "sante" ? { care: true } : top === "violence" ? { care: true, told: true } : top ? { told: true } : {}) }));
  }
  // ---------- 4. Décrochage : la règle de la liste et de la fiche (silence.js). Déjà relancé et toujours silencieux : la
  // carte revient et dit ce qui a été fait ; jamais pendant qu'un signe grave ou une douleur forte attend le coach.
  const quiet = silenceOf(world, c, now);
  if (quiet) {
    out.push(card(c, "decrochage", quiet.id, silenceTitle(quiet, first), silenceWhy(world, quiet, first, today, now), cap(quiet.at),
      [{ id: "relancer", label: "Relancer", primary: true }, { id: "ouvrir", label: "Ouvrir la fiche" }, { id: "plus_tard", label: "Plus tard" }],
      { lastActivityAt: quiet.last, missed: quiet.missed, days: quiet.days, quiet: quiet.quiet, again: sent(quiet.follow), ...(quiet.care ? { care: true, from: quiet.from } : {}) }, quiet.follow));
  }
  // ---------- 5. Décisions à approuver : les mêmes
  const prog = props.filter(d => d.family === "progression");
  for (const d of props.filter(x => x.family !== "progression")) {
    out.push(card(c, "decision", `c-decision-${d.id}`, `${first} : ${low(decisionTitle(d))} ?`, d.why, cap(d.at),
      [{ id: "approuver", label: "Approuver", primary: true }, { id: "refuser", label: "Refuser" }, { id: "ouvrir", label: "Voir le détail" }], { decisionId: d.id, kind: d.kind }));
  }
  if (prog.length === 1) {
    const d = prog[0];
    out.push(card(c, "decision", `c-decision-${d.id}`, `Hausse de charge pour ${first}`, `${d.title}. ${d.why}`, cap(d.at),
      [{ id: "approuver", label: "Approuver", primary: true }, { id: "refuser", label: "Refuser" }, { id: "ouvrir", label: "Voir le détail" }], { decisionId: d.id, kind: d.kind }));
  } else if (prog.length > 1) {
    const ids = prog.map(d => d.id).sort();
    out.push(card(c, "decision", `c-prog-${c.id}-${hash(ids.join("|")).toString(36)}`, `${prog.length} hausses de charge pour ${first}`,
      `${joinFr([...prog.slice(0, 3).map(d => d.title), ...(prog.length > 3 ? [`${prog.length - 3} de plus`] : [])])}. Selon ta règle de progression.`, cap(Math.max(...prog.map(d => d.at))),
      [{ id: "approuver", label: "Tout approuver", primary: true }, { id: "refuser", label: "Tout refuser" }, { id: "ouvrir", label: "Voir le détail" }], { decisionIds: ids, kind: "hausse_charge" }));
  }
  // ---------- 6. Bravo : les records du jour (ou d'hier), chacun cité, comptés comme la fiche et le fil (records.js, NC-09).
  // Jamais tant qu'un signe grave ou une douleur forte passe avant (VC-05 : « Ça mérite d'être fêté » après un malaise), ni quand un signe
  // est écrit (« la tête qui tourne à la fin ») : des nouvelles, pas un bravo à côté (ELV-03).
  /** @type {boolean|undefined} */
  let held = alarmed || alarm ? true : undefined;
  const calm = () => !(held ??= !!careNow(world, c, now, pains));
  for (const date of [today, shift(today, -1)]) {
    const recs = recordsOfDay(days[date]);
    if (!recs.length || noCheer(world, c, date)) continue;
    if (!calm()) break;
    const r0 = recs[0];
    const recAt = recs.reduce((x, r) => Math.max(x, isNum(r.at) ? r.at : 0), 0) || at(date, 18, 0, tz);
    out.push(card(c, "bravo", `c-bravo-pr-${c.id}-${date}`, `${first} a battu ${recordsWord(recs.length)}`,
      recordsSentence(recs, date === today ? "aujourd'hui" : "hier"), cap(recAt),
      [{ id: "feliciter", label: "Féliciter", primary: true }, { id: "vu", label: "Vu" }],
      { kind: "record", date, exerciseId: r0.exerciseId, kg: r0.kg, reps: r0.reps, sec: r0.sec,
        records: recs.map(r => ({ exerciseId: r.exerciseId, kg: r.kg, reps: r.reps, sec: r.sec })) }));
    break;
  }
  // Régularité : une félicitation par palier, une seule fois (C07 : le vrai compte ne plafonne plus).
  if (program && scheduleOf(program).mode === "fixe") {
    const { weeks: st, last, broken } = regularWeeks(world, c.id, now);
    if (last && !broken && streakStep(st) && calm()) {
      out.push(card(c, "bravo", `c-bravo-streak-${c.id}-${st}w-${last}`, `${first} : ${st} semaines complètes d'affilée`,
        "Toutes ses séances prévues ont été faites.", cap(at(shift(last, 7), 6, 0, tz)),
        [{ id: "feliciter", label: "Féliciter", primary: true }, { id: "vu", label: "Vu" }], { kind: "regularite", weeks: st }));
    }
  }
  // ---------- 7. Activité : forfait qui se termine, terminé ou dépassé. Les séances faites au-delà du forfait sont dites
  // telles quelles (dues, jamais plafonnées). Terminé : autre carte que « bientôt fini » (un « Vu » sur l'une ne cache
  // pas l'autre), qui revient tant que rien n'est renouvelé (`spentForfaitOf`, C08) ; un renouvellement (nouveau `start`)
  // en fait de nouvelles.
  // Compte et fin du forfait : ceux de l'écran Activité et de la fiche (forfait.js). La fin vient de l'agenda quand il
  // place la dernière séance (« Dernière séance prévue sam. 26 déc. »), sinon d'une estimation (« fin vers le … »).
  const fu = forfaitUsage(b);
  if (b && fu) {
    const { total, used, over } = fu;
    const left = total - used;
    const fe = forfaitEndFor(world, c, now, left);
    const end = fe ? fe.date : today;
    if (forfaitSoon(left, gap(today, end))) {
      const counted = forfaitUsedText(fu);
      const usedTxt = `${counted[0].toUpperCase()}${counted.slice(1)}`;
      const title = `Forfait ${deNom(first)} : ${left > 0 ? plural(left, "séance restante", "séances restantes") : over > 0 ? `${plural(over, "séance")} au-delà` : "terminé"}`;
      const spent = left > 0 ? null : spentForfaitOf(world, c, now);
      const done = spent ? gestureWords(world, spent.follow, now, "rappel") : "";
      const why = left > 0 ? `${usedTxt}. ${endDot(fe && fe.planned ? `Dernière séance prévue ${fmtShort(end)}` : `À ce rythme, fin vers le ${fmtDM(end)}`)}`
        : `${done ? `${done}, toujours pas renouvelé. ` : ""}${over > 0 ? `${usedTxt} : ${plural(over, "séance")} au-delà du forfait, encore ${over > 1 ? "dues" : "due"}.` : `${usedTxt}.`}${done ? "" : " Pense au renouvellement."}`;
      out.push(card(c, "activite", spent ? spent.id : `c-act-forfait-${c.id}-${b.start}`, title, why, cap(at(today, 6, 0, tz)),
        [{ id: "renouveler", label: "Renouveler le forfait", primary: true }, ...(alarmed ? [] : [{ id: "relancer", label: "Préparer un rappel" }]), { id: "vu", label: "Vu" }],
        { kind: "forfait", remaining: Math.max(0, left), total, used, over, absences: fu.absences, endsAround: end, endPlanned: !!(fe && fe.planned), again: spent ? sent(spent.follow) : 0 }, spent ? spent.follow : undefined));
    }
  }
  return out;
}

/**
 * Délai de réponse annoncé par le coach (K5) : `replyDelay` (son texte) et `replyBy` (instant limite, si le texte donne
 * une durée), pour « tu réponds sous 24 h · il te reste 4 h ».
 * @param {World} world @param {number} firstAt
 */
function replyRef(world, firstAt) {
  const coach = /** @type {any} */ (world.coach);
  if (!coach || typeof coach.replyDelay !== "string" || !coach.replyDelay) return {};
  const h = replyHoursOf(coach);
  return h ? { replyDelay: coach.replyDelay, replyBy: firstAt + h * 3600000 } : { replyDelay: coach.replyDelay };
}

/** Date du bilan (copie locale pour éviter un import circulaire). @param {Client} c @param {string} week */
function dueFor(c, week) {
  const d = c && c.weekly && Number.isInteger(c.weekly.day) && c.weekly.day >= 1 && c.weekly.day <= 7 ? c.weekly.day : 1;
  return kn(dn(week) + (d >= 5 ? d - 1 : 7 + d - 1));
}

/** Cartes de tous les élèves, une par une (avant tri et regroupement), masquées comprises. @param {World} world @param {number} now */
function everyCard(world, now) {
  /** @type {Map<string, Message[]>} */
  const msgsBy = new Map();
  for (const m of arr(world.messages)) {
    if (!m || typeof m.clientId !== "string") continue;
    const l = msgsBy.get(m.clientId);
    if (l) l.push(m); else msgsBy.set(m.clientId, [m]);
  }
  for (const l of msgsBy.values()) l.sort((a, b) => a.at - b.at);
  /** @type {Card[]} */
  const cards = [];
  for (const c of world.clients) {
    if (!c || typeof c.id !== "string") continue;
    try { cards.push(...cardsFor(world, c, now, msgsBy)); } catch { /* une donnée abîmée ne casse pas la file */ }
  }
  return cards;
}

/**
 * Élèves d'une liste de cartes, chacun une fois, avec son nombre s'il en a plusieurs (VE-13) : « Nadia (4), Julie et
 * Karim » ; un seul élève : son nom, le nombre est déjà dans le titre. @param {World} world @param {Card[]} cards
 */
function whoIn(world, cards) {
  /** @type {Map<string, number>} */
  const by = new Map();
  for (const c of cards) by.set(c.clientId, (by.get(c.clientId) || 0) + 1);
  const names = [...by].map(([id, n]) => `${shownName(world, id) || "?"}${n > 1 && by.size > 1 ? ` (${n})` : ""}`);
  return joinFr(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} autres`] : names);
}

/** La carte est-elle une séance en présentiel pas notée ? @param {Card} c */
const isUnnoted = c => c.type === "activite" && !!c.ref && c.ref.kind === "absence";
/** Un paiement en retard, seul (pas un groupe) ? @param {Card} c */
const isOwed = c => c.type === "activite" && !!c.ref && c.ref.kind === "paiement" && !c.ref.cardIds;

/** Les paiements en retard de ces cartes, d'un bloc (`owedTogether`). @param {World} world @param {Client} c @param {Card[]} list @param {number} now */
const owedOf = (world, c, list, now) => { const ids = new Set(list.map(x => x.id)), all = latePaymentsOf(world, c, now).filter(x => ids.has(x.id)); return { ...owedTogether(all), all }; };

/**
 * Plusieurs paiements en retard d'un même élève (des séances à l'unité, deux mois d'abonnement) : une seule carte, leur
 * total, un seul rappel, au lieu de treize « Gérard : 55 € en retard ». Comme pour les séances, elle n'a pas d'état à elle :
 * le rappel et le report valent pour chaque paiement ; « Marquer payé » ouvre le plus ancien.
 * @param {World} world @param {Card[]} list cartes de cet élève, deux au moins @param {number} now @returns {Card}
 */
function owedCard(world, list, now) {
  const c = /** @type {Client} */ (clientOf(world, list[0].clientId)), today = todayOf(c, now);
  const { total, n, first, last, follow, all } = owedOf(world, c, list, now);
  const from = first.payment.date, to = last.payment.date, done = gestureWords(world, follow, now, "rappel");
  const dues = n > 3 ? `${from === to ? `Échéance du ${fmtDM(from)}` : `Échéances du ${fmtDM(from)} au ${fmtDM(to)}`}, ${plural(gap(from, today), "jour")} de retard pour la plus ancienne`
    : joinFr(all.map(x => `${eur(x.payment.amount)} du ${fmtDM(x.payment.date)}`));
  const { follow: _own, ...base } = list[0];
  return {
    ...base, id: `c-act-pays-${c.id}-${hash(all.map(x => x.id).sort().join("|")).toString(36)}`, title: `${shownName(world, c) || "Ton élève"} : ${latesTxt(total, n)}`,
    why: `${done ? `${done}, toujours rien reçu. ` : ""}${endDot(dues)}`, at: Math.max(...list.map(x => x.at)),
    ref: { kind: "paiement", paymentId: first.payment.id, amount: total, date: from, to, cardIds: all.map(x => x.id), again: sent(follow) },
  };
}

/** Cartes de même élève, par élève. @param {Card[]} list @returns {Card[][]} */
function byClient(list) {
  /** @type {Map<string, Card[]>} */
  const by = new Map();
  for (const c of list) { const l = by.get(c.clientId); if (l) l.push(c); else by.set(c.clientId, [c]); }
  return [...by.values()];
}

/**
 * Plusieurs séances en présentiel pas notées (deux élèves, ou trois séances) : une seule carte, avec un geste pour « Je
 * n'étais pas là ». Elle n'a pas d'état à elle : chaque séance garde le sien, et chacune se traite aussi une par une.
 * Le geste d'absence vient en premier seulement si le coach n'a noté personne depuis la première de ces séances.
 * @param {World} world @param {Card[]} list @param {number} now @returns {Card|null}
 */
function awayCard(world, list, now) {
  const clients = [...new Set(list.map(c => c.clientId))];
  if (clients.length < 2 && list.length < 3) return null;
  const items = list.map(c => ({ id: c.id, clientId: c.clientId, date: /** @type {string} */ (c.ref.date), ...(c.ref.left ? { left: true } : {}) })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  const from = items[0].date, to = items[items.length - 1].date;
  const today = dayKeyOf(now, coachTzOf(world));
  const away = !coachNotedSince(world, from);
  const when = from === to ? capFirst(dayWord(from, today)) : `Du ${fmtShort(from)} au ${fmtShort(to)}`;
  const n = plural(items.length, "séance"), what = items.some(x => x.left) ? "à noter" : "pas notées"; // l'une d'elles est commencée : « à noter » vaut pour toutes
  /** @type {Card["actions"]} */
  const acts = [{ id: "pas_la", label: "Je n'étais pas là" }, { id: "une_par_une", label: "Une par une" }];
  return {
    id: `c-act-abs-groupe-${hash(items.map(x => x.id).join("|")).toString(36)}`, clientId: items[items.length - 1].clientId, type: "activite", rank: RANK.activite,
    title: clients.length > 1 ? `${n} en présentiel ${what}` : `${shownName(world, clients[0])} : ${n} ${what}`,
    why: `${endDot(clients.length > 1 ? `${when} : ${whoIn(world, list)}` : when)} Si tu n'étais pas là, dis-le d'un geste : rien n'est décompté, et rien ne compte comme manqué pour ${clients.length > 1 ? `tes ${mots(motOf(world))}` : shownName(world, clients[0])}. Sinon, vois-les une par une.`,
    at: Math.max(...list.map(c => c.at)), actions: [...(away ? acts : [acts[1], acts[0]]).map((a, i) => (i ? a : { ...a, primary: true })), { id: "plus_tard", label: "Plus tard" }],
    ref: { kind: "absences", cardIds: items.map(x => x.id), clientIds: clients, items, from, to },
  };
}

/**
 * Un bilan à lire avant les autres : « sante » (un signe, un pied qui ne se pose plus), « violence » (quelqu'un lui fait du mal), « mot »
 * (« je pleure tous les soirs », « je mange presque plus rien », « je veux arrêter », une grossesse annoncée) ; "" : un bilan ordinaire.
 * @param {Checkin} chk @param {Client} c @param {string} today @returns {""|"sante"|"violence"|"mot"}
 */
export function bilanFirst(chk, c, today) {
  const wrote = chk && chk.answers ? [chk.answers.win, chk.answers.hard].filter(t => typeof t === "string" && !!t.trim()) : [];
  if (!c || !wrote.length) return "";
  const ill = newsFirst(wrote, toldMother(c));
  if (saidHarm(ill)) return "violence";
  if (saidAlarm(ill) || wrote.some(t => cantStep(plainText(String(t))))) return "sante";
  const told = ill && ill.read.kind === "larmes" ? null : checkinTold(chk, c, today);
  return (ill && ill.read.kind === "larmes") || (told && (told.kind === "naissance" || readFirst(told.heavy))) ? "mot" : "";
}

/** Le premier de ces textes qui parle d'une douleur de l'élève ; "" sinon. @param {readonly unknown[]} texts @param {Client} c */
const hurtIn = (texts, c) => String(texts.find(t => { const r = healthRead(t, toldMother(c)); return !!r && r.kind === "gene"; }) || "");
/** Une douleur écrite dans un bilan (« mal au dos depuis mercredi »), sans autre signe : citée dès la liste (EL1-09). @param {Checkin} chk @param {Client} c */
export const bilanHurt = (chk, c) => (chk && chk.answers ? hurtIn([chk.answers.hard, chk.answers.win], c) : "");

/** Trois bilans ou plus : une seule carte. @param {World} world @param {Card[]} bilans @returns {Card} */
function bilansCard(world, bilans) {
  const ids = bilans.map(c => c.ref.checkinId).sort();
  const oldest = bilans.reduce((a, c) => (c.at < a.at ? c : a), bilans[0]), told = bilans.filter(c => c.ref.told), sick = bilans.filter(c => c.ref.care && !c.ref.told);
  const wrote = (/** @type {Card[]} */ list) => `Ce qu'${list.length > 1 ? "ont" : "a"} écrit ${joinFr(list.map(c => shownName(world, c.clientId) || "ton élève"))}`;
  return {
    id: `c-bilans-${hash(ids.join("|")).toString(36)}`, clientId: oldest.clientId, type: "bilan", rank: RANK.bilan, title: `${bilans.length} bilans à valider`,
    why: `${sick.length ? `${wrote(sick)} parle de santé : à lire d'abord. ` : ""}${told.length ? `${wrote(told)} mérite un vrai mot${sick.length ? "" : " : à lire d'abord"}. ` : ""}${whoIn(world, bilans)} : environ ${bilansReviewMinutes(bilans.length)} min avec le parcours des bilans.`,
    at: Math.max(...bilans.map(c => c.at)), actions: [{ id: "ouvrir", label: "Ouvrir les bilans", primary: true }, { id: "plus_tard", label: "Plus tard" }],
    ref: { checkinIds: ids, clientIds: bilans.map(c => c.clientId), ...(sick.length + told.length ? { careIds: [...sick, ...told].map(c => c.ref.checkinId) } : {}) },
  };
}

/** Dans la sécurité : un signe grave d'abord (K1), puis une douleur forte pas encore vue, puis le reste. @param {Card} c */
const lead = c => (c.top && !(c.ref && c.ref.again) ? 2 : c.ref && c.ref.severe && !(c.follow && c.follow.gestures.length) ? 1 : 0);

/**
 * Tri (rang, puis plus récent d'abord) et regroupement. @param {World} world @param {Card[]} list cartes une par une
 * @param {number} now @param {{ all?: boolean, split?: boolean }} opts @returns {Card[]}
 */
function arrange(world, list, now, opts) {
  let cards = opts.all ? list.slice() : list.filter(c => !hiddenAs(world, c, now));
  const bilans = cards.filter(c => c.type === "bilan");
  if (bilans.length >= 3) {
    const group = bilansCard(world, bilans);
    cards = cards.filter(c => c.type !== "bilan");
    if (opts.all || !hiddenAs(world, group, now)) cards.push(group);
  }
  // Séances en présentiel pas notées : le groupe remplace ses cartes ; avec `all`, les deux sont là (l'écran peut les
  // avoir dépliées, `split`).
  const open = cards.filter(c => isUnnoted(c) && !hiddenAs(world, c, now));
  const away = opts.split ? null : awayCard(world, open, now);
  if (away) cards = [...(opts.all ? cards : cards.filter(c => !isUnnoted(c))), away];
  // Paiements en retard : un élève, une carte, un rappel. Avec `all`, chacun reste à part : on peut additionner les montants.
  if (!opts.all) for (const due of byClient(cards.filter(isOwed))) {
    if (due.length > 1) cards = [...cards.filter(c => !due.includes(c)), owedCard(world, due, now)];
  }
  return cards.sort((a, b) => a.rank - b.rank || lead(b) - lead(a) || b.at - a.at || (a.id < b.id ? -1 : 1));
}

/**
 * File « À traiter » triée (rang, puis plus récent d'abord) et regroupée, ENTIÈRE : jamais coupée (N-01). C'est la vue
 * qui replie au-delà de `MAX_CARDS`, en disant ce qui est replié.
 * `opts.all` : les cartes reportées (« Plus tard »), déjà vues ou à suivre comprises (pour traiter une carte), et chaque
 * paiement en retard à part ;
 * `opts.split` : les séances en présentiel pas notées une par une (« Une par une »).
 * @param {World} world @param {number} now @param {{all?:boolean, split?:boolean}} [opts] @returns {Card[]}
 */
export function queue(world, now, opts = {}) {
  if (!world || !Array.isArray(world.clients) || !isNum(now)) return [];
  return arrange(world, everyCard(world, now), now, opts);
}

/** Élèves d'une carte (une carte groupée en a plusieurs). @param {Card} c @returns {string[]} */
const peopleOf = c => [c.clientId, ...(c.ref && Array.isArray(c.ref.clientIds) ? c.ref.clientIds : [])];

/**
 * Une ligne d'« À suivre » : `title` (le sujet), `sub` (ce qui a été fait, et quand la carte revient), `card` (sa carte).
 * @typedef {{ clientId:string, title:string, sub:string, card:Card|null }} FollowRow
 */
/** Une ligne de « Tout roule ». @typedef {{ clientId:string, sentence:string, tone:string, icon:string }} ClearRow */

/**
 * Tout l'écran « À traiter », d'un seul calcul. Chaque élève suivi est dans au moins une partie :
 * - `cards` : la file (`queue`) ;
 * - `seen` : cartes vues ou reportées depuis ce matin (« Déjà vus aujourd'hui », « Remettre ») ; plusieurs séances
 *   réglées d'un même geste y font une seule ligne ;
 * - `follow` : « À suivre » : sujets traités un autre jour, mais dont la cause dure (élève relancé et toujours silencieux,
 *   paiement rappelé et toujours dû, douleur vue et toujours là) ; la carte revient au jour dit (follow.js) ;
 * - `clear` : « Tout roule » : ni carte, ni sujet à suivre, ni état à surveiller. Un élève à relancer, un paiement en
 *   retard, un forfait dépassé ou une alerte de santé n'y sont jamais (C08).
 * @param {World} world @param {number} now @param {{split?:boolean}} [opts]
 * @returns {{ cards:Card[], seen:Card[], follow:FollowRow[], clear:ClearRow[] }}
 */
export function board(world, now, opts = {}) {
  if (!world || !Array.isArray(world.clients) || !isNum(now)) return { cards: [], seen: [], follow: [], clear: [] };
  const every = everyCard(world, now), tz = coachTzOf(world), today = dayKeyOf(now, tz);
  const cards = arrange(world, every, now, { split: opts.split });
  /** Pourquoi chaque carte masquée l'est (les bilans regroupés et reportés d'un bloc compris). @type {Map<Card, "plus_tard"|"vu"|"suivi">} */
  const why = new Map();
  for (const c of [...every, ...laterBilans(world, every, now)]) { const h = hiddenAs(world, c, now); if (h) why.set(c, h); }
  const doneToday = (/** @type {Card} */ c) => { const t = ((world.cards && world.cards[c.id]) || {}).done; return isNum(t) && dayKeyOf(t, tz) === today; };
  const away = [...why.keys()].filter(c => why.get(c) === "plus_tard" || doneToday(c));
  const lasting = [...why.keys()].filter(c => why.get(c) === "suivi");
  const rows = lasting.filter(c => !doneToday(c));
  /** @type {{ card:Card, f:import("../lib/types.js").Follow }[]} */
  const topics = rows.filter(c => !isOwed(c)).map(c => ({ card: c, f: /** @type {import("../lib/types.js").Follow} */ (c.follow) }));
  for (const due of byClient(rows.filter(isOwed))) topics.push(due.length > 1 ? { card: owedCard(world, due, now), f: owedOf(world, /** @type {Client} */ (clientOf(world, due[0].clientId)), due, now).follow } : { card: due[0], f: /** @type {import("../lib/types.js").Follow} */ (due[0].follow) });
  /** @type {FollowRow[]} */
  const follow = topics.sort((a, b) => ((a.f.back || "") < (b.f.back || "") ? -1 : 1)).map(({ card: c, f }) => {
    const did = gestureWords(world, f, now, c.type === "activite" ? "rappel" : "relance", c.type === "securite" || c.type === "decrochage" ? `Vu avec ${shownName(world, c.clientId)}` : "Vu");
    return { clientId: c.clientId, card: c, title: c.title, sub: `${did}${f.back ? ` · revient ${inDays(f.back, today)} si rien ne change` : ""}` };
  });
  // Un sujet ouvert, reporté ou à suivre : pas « Tout roule ».
  const busy = new Set([...cards, ...lasting, ...away.filter(c => why.get(c) === "plus_tard")].flatMap(peopleOf));
  /** @type {ClearRow[]} */
  const clear = [];
  for (const c of world.clients) {
    if (!c || (c.status && c.status !== "actif") || busy.has(c.id)) continue;
    const s = clientState(world, c.id, now);
    if (s.tone !== "danger" && s.tone !== "warn") clear.push({ clientId: c.id, sentence: s.sentence, tone: s.tone, icon: s.icon });
    // Un état à surveiller sans carte : dit ici, jamais perdu ni rangé dans « Tout roule ».
    else follow.push({ clientId: c.id, card: null, title: s.sentence.replace(/\.$/, ""), sub: s.label });
  }
  return { cards, seen: sameGesture(world, away, now), follow, clear };
}

/**
 * Dans combien de temps : « demain », « dans 5 jours ». Jamais le nom du jour : le rappel tombe une ou deux semaines après
 * le geste, donc le même jour (« Relance envoyée mardi · revient mardi »). @param {string} key @param {string} today
 */
const inDays = (key, today) => { const n = gap(today, key); return n <= 1 ? "demain" : `dans ${n} jours`; };

/** Bilans regroupés et reportés d'un bloc (« Plus tard ») : leur carte, absente de la file. @param {World} world @param {Card[]} every @param {number} now */
function laterBilans(world, every, now) {
  const bilans = every.filter(c => c.type === "bilan" && !hiddenAs(world, c, now));
  if (bilans.length < 3) return [];
  const g = bilansCard(world, bilans);
  return hiddenAs(world, g, now) ? [g] : [];
}

/**
 * Cartes vues ou reportées, la dernière d'abord ; des séances en présentiel réglées d'un même geste (« Je n'étais pas
 * là »), ou les paiements d'un élève rappelés d'un même message : une ligne, et un seul « Remettre » (`ref.cardIds`).
 * @param {World} world @param {Card[]} list @param {number} now
 */
function sameGesture(world, list, now) {
  const stamp = (/** @type {Card} */ c) => { const s = (world.cards && world.cards[(c.ref && c.ref.cardIds && c.ref.cardIds[0]) || c.id]) || {}; return isNum(s.done) ? s.done : 0; };
  /** @type {Map<string, Card[]>} */
  const by = new Map();
  /** @type {Card[]} */
  const out = [];
  for (const c of list) {
    const s = (world.cards && world.cards[c.id]) || {};
    if (!isUnnoted(c) && !isOwed(c)) { out.push(c); continue; }
    const k = `${isOwed(c) ? c.clientId : ""}|${s.done || ""}|${s.snoozedUntil || ""}`;
    const l = by.get(k);
    if (l) l.push(c); else by.set(k, [c]);
  }
  for (const l of by.values()) {
    if (l.length < 2) { out.push(...l); continue; }
    if (isOwed(l[0])) { out.push(owedCard(world, l, now)); continue; }
    const clients = [...new Set(l.map(c => c.clientId))];
    out.push({ ...l[0], id: `${l[0].id}+${l.length - 1}`, title: `${plural(l.length, "séance")} en présentiel : ${whoIn(world, l)}`, ref: { kind: "absences", cardIds: l.map(c => c.id), clientIds: clients } });
  }
  return out.sort((a, b) => stamp(b) - stamp(a) || (a.id < b.id ? -1 : 1));
}

/**
 * Élèves actifs pour qui « Tout roule » (voir `board`).
 * @param {World} world @param {number} now @returns {ClearRow[]}
 */
export const allClear = (world, now) => board(world, now).clear;

/* ================= Brouillons (modèles de phrases) ================= */

/** « Rien », « aucune », « bof » sous « Ta victoire » : jamais « bravo pour « rien » ». */
const NO_WIN = /^(?:(?:euh|bah|ben|bof|non|franchement|honnetement)[ ,.!:]*)*(?:(?:rien|aucune?|zero|neant|nada|bof|non|r\.?a\.?s\.?|pas (?:grand[- ]?chose|vraiment|trop|de victoire|d'idee|cette fois|cette semaine)|(?:j'(?:en )?ai |je n'en ai )?pas (?:eu )?(?:de victoires?)?|(?:je )?(?:n'en |j'en )?(?:vois|sais|ai) pas|[-/.x0]+)(?: (?:du tout|de special|de particulier|cette semaine|victoire|a signaler|trop|en vue))*)?[ .!…]*$/;
/** Une victoire qui parle de kilos ou de repas : pas de bravo à quelqu'un qui ne mange plus, ou qui ne supporte plus son corps. */
const KILOS = /\bkg\b|\bkilos?\b|\bpoids\b|\bbalance\b|\bmaigr\w*|\bminc\w*|\bmang\w*|\brepas\b|\bcalori\w*|\btaille\b|\bpantalon\b|\bventre\b|\bjeun\w*/;
/** La balance qui ne bouge pas, quand le coach a validé un ajustement, repris juste après (`decisionSentence`) : « {adj} » devient « on ajuste une seule chose ». */
const HARD_SCALE_ADJ = ["c'est fréquent à ce stade, {adj}", "la balance bouge par paliers, et {adj}"];
/** Une crainte (« j'ai eu peur de faire un malaise ») : rien n'est arrivé, mais elle s'écoute, et on dit quoi faire (ELV-03). */
const HARD_IF = ["dis-moi si ça t'est déjà arrivé. Si ça t'arrive pendant une séance : arrête-toi, assieds-toi, et appelle le 15 si ça ne passe pas en quelques minutes", "on en parle avant ta prochaine séance. Et si ça t'arrive : arrête l'effort, assieds-toi, et appelle le 15 si ça ne passe pas en quelques minutes"];
/** Une question sur ce que fait l'effort (« c'est normal d'être essoufflée au cardio ? »). */
const HARD_EFFORT = ["à l'effort, le souffle est plus court et le cœur bat plus vite, puis ça redescend quand tu te poses. Si un jour ça ne redescend pas en quelques minutes, appelle le 15. On en parle avant ta prochaine séance"];
/** Une peur sans aucun signe (« peur de mal faire les squats ») : jamais « on ne force pas dessus ». */
const HARD_FEAR = ["on avance à ton rythme, et on regarde ça ensemble avant ta prochaine séance", "dis-moi ce qui t'inquiète le plus, on adapte la séance avec ça en tête"];
/** Une vraie peur, pas le stress du travail. */
const AFRAID = /\b(?:peur|trouille|flipp\w*|angoiss\w*|decevoir|pas a la hauteur|pas capable)\b/;
const FEARS = /\b(?:peur|trouille|flipp\w*|angoiss\w*|honte|decevoir|pas a la hauteur|pas capable)\b/;
/** Un message qui parle de ce qui se mange. */
const FOOD_ASK = /manger|repas|calorie|prot|faim|regime/;
/** « Du coup samedi ça te va ? » : la suite de la demande de changement, pas une autre question. */
const DAYISH = /\b(?:demain|apres-demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|ce soir|cet aprem|week-?end|semaine prochaine|decal\w*|report\w*|deplac\w*|repouss\w*)\b/;
/** L'élève attend depuis trop longtemps (« pourquoi tu m'as pas répondu ? ») : jamais « Bonne question ». */
const WAITED = /\b(?:tu |t'|vous )(?:ne |n'|me |m'|nous )*(?:(?:as|a|avez) )?(?:toujours |encore )?(?:pas|jamais|rien) (?:encore |toujours )?(?:repondu|lu|vu mon)\b|\btu (?:ne |me )*repond\w* (?:pas|plus|jamais)\b|\b(?:toujours|encore) (?:pas|aucune?) (?:eu |recu )?(?:de |ta )?(?:reponse|nouvelles?)\b|\bj'attends (?:toujours |encore )?(?:ta|une|de tes|tes) (?:reponse|nouvelles)\b(?! avant)|\b(?:tu as|t'as|as[- ]tu) (?:bien )?(?:vu|lu|recu) mon (?:dernier )?message\b/;
/** Ce qui ne fait plus mal (« je n'ai plus mal au genou », « mon dos va mieux ») : une bonne nouvelle, pas une gêne. */
const HEALED = /\bplus (?:du tout )?(?:mal\b(?! (?:que|qu'|quand|au reveil|le soir))|(?:de |aucune )?(?:douleurs?|genes?)\b)|\b(?<!\b(?:si|quand|que|qu') (?:[\w']+ ){0,3})(?:genoux?|dos|epaules?|chevilles?|poignets?|coudes?|hanches?|nuque|je) v(?:a|ont|ais) (?:beaucoup |bien |nettement |deja )?mieux\b|\b(?:douleurs?|genes?) (?:(?:est|a|sont|ont|s'est|se sont|completement|enfin) )*(?:parties?|disparu\w*|finies?|passees?|envolees?)\b/;
/** Sans accents, en minuscules (pour les mots-clés). @param {string} s */
const plain = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Citation sans ponctuation finale (point, deux-points, virgule…). @param {string} s */
const quote = s => `« ${s.trim().replace(/[.!…:;,\s]+$/, "")} »`;
/** Une question citée garde son point d'interrogation. @param {string} s */
const quoteAsk = s => `« ${s.trim().replace(/[\s?!.…]+$/, "")} ? »`;
/**
 * Ses questions, chacune avec sa réponse quand on la connaît (deux au plus) ; pour les autres, le coach la doit : « je te réponds vite ».
 * @param {string[]} asked @param {(ask: string) => string} says
 */
function answerAsks(asked, says) {
  const got = asked.map(q => ({ q, a: says(q) })), known = got.filter(x => x.a).slice(0, 2), left = got.filter(x => !known.includes(x)).map(x => quoteAsk(x.q));
  const out = known.map((x, i) => (/ : /.test(x.a) ? `${i ? "Et tu" : "Tu"} me demandes ${quoteAsk(x.q)}. ${capFirst(x.a)}` : `${i ? "Et pour" : "Pour ta question,"} ${quoteAsk(x.q)} : ${x.a.charAt(0).toLowerCase()}${x.a.slice(1)}`));
  if (left.length) out.push(`${known.length ? "Et pour" : left.length > 1 ? "Pour tes questions," : "Pour ta question,"} ${joinFr(left)}, je regarde et je te réponds vite.`);
  return out.join(" ");
}
/** Ses mots, puis la réponse ; jamais deux « : » dans la même phrase. @param {string} said @param {string} reply sans majuscule ni point final */
const replyTo = (said, reply) => endDot(/ : /.test(reply) ? `Tu m'as écrit ${quote(said)}. ${capFirst(reply)}` : `Tu m'as écrit ${quote(said)} : ${reply}`);

/**
 * Phrase des décisions validées par le coach pour un bilan (« » si aucune) : nouvelle cible de calories, semaine
 * allégée ou série en plus. Deux décisions : une seule phrase (« …, et la semaine du 21 décembre sera allégée (…). »).
 * @param {World} world @param {Checkin} chk @returns {string}
 */
export function decisionSentence(world, chk) {
  return sentenceOf(decisionParts(world, chk));
}
/** Les morceaux en une phrase (« » si aucun). @param {string[]} parts */
function sentenceOf(parts) {
  if (!parts.length) return "";
  const txt = parts.join(", et ");
  return `${txt[0].toUpperCase()}${txt.slice(1)}.`;
}

/**
 * Ajustements validés par le coach pour un bilan, un morceau de phrase chacun (0, 1 ou 2).
 * @param {World} world @param {Checkin} chk @returns {string[]}
 */
function decisionParts(world, chk) {
  const ids = arr(chk && chk.proposals);
  if (!ids.length) return [];
  const all = arr(world && world.decisions);
  const decs = ids.map(id => all.find(d => d && d.id === id)).filter(d => d && (d.status === "approuvee" || d.status === "appliquee"));
  /** @type {any} */
  const cal = decs.find(d => d && d.kind === "calories" && d.data && isNum(d.data.from) && isNum(d.data.to) && Math.round(d.data.to) !== Math.round(d.data.from));
  /** @type {any} */
  const del = decs.find(d => d && d.kind === "semaine_allegee");
  const vol = decs.some(d => d && d.kind === "volume");
  const parts = [];
  if (cal) {
    const to = num(cal.data.to, 0), diff = Math.round(cal.data.to - cal.data.from);
    parts.push(diff < 0 ? `je baisse ta cible à ${to} kcal par jour (−${num(-diff, 0)}) à partir de demain` : `j'augmente ta cible à ${to} kcal par jour (+${num(diff, 0)}) à partir de demain`);
  }
  // Semaine allégée : sa semaine en date absolue (« la semaine du 21 décembre »), jamais « la semaine prochaine » :
  // un bilan validé en retard annoncerait une autre semaine que celle décidée (CR-07).
  if (del) {
    const wk = deloadWeek(del.data && del.data.week) || "ta prochaine semaine";
    parts.push(parts.length ? `${wk} sera allégée (une série de moins, charges −10 %)` : `${wk} sera allégée : une série de moins et des charges −10 %, pour bien récupérer`);
  }
  // Série en plus : le programme change dès l'accord, donc dès sa prochaine séance (comme le reçu du coach).
  else if (vol) parts.push("j'ajoute une série sur tes exercices principaux dès ta prochaine séance");
  return parts;
}

/**
 * Des exercices ont-ils vraiment changé pour ménager cette zone, la semaine du bilan ? Zone à ménager du profil, ou
 * exercice remplacé pour une douleur dans une séance de la semaine. @param {World} world @param {Client} c @param {string} week @param {string} zone
 */
function sparedIn(world, c, week, zone) {
  if (careZonesOf(c).includes(zone)) return true;
  const days = daysOf(world, c.id);
  return [0, 1, 2, 3, 4, 5, 6].some(i => logsOf(days[shift(week, i)]).some(l => arr(l.subs).some(s => s && s.to && swapSpares(s, zone))));
}

/**
 * Réponse au bilan en trois temps : le fait marquant chiffré (avec la victoire citée), la réponse à la difficulté
 * citée, la décision. Deux semaines de suite, jamais la même tournure. La semaine, son compte et ses douleurs : week-said.js. Pas de mot sur le poids si l'objectif n'est
 * pas le poids, si le corps n'est pas partagé ou si l'élève cache son poids ; même arrondi que l'écran (jamais « remonte » face à « stable »).
 * Un signe grave ou une douleur forte dans la semaine passe avant : des nouvelles d'abord, jamais « rien à redire, continue »
 * (RE-07, RE-13). Une question posée dans ses réponses a la sienne, à la fin (RC1-06). @param {World} world @param {Client} c
 * @param {Checkin} chk @param {number} now @param {import("./day-replies.js").Knows} [know]
 */
function bilanDraft(world, c, chk, now, know) {
  const first = c.firstName || "";
  const m = chk.metrics || /** @type {any} */ ({});
  const today = todayOf(c, now), care = checkinCareNow(world, chk, now), told = care ? null : checkinTold(chk, c, today);
  // Des nouvelles à prendre, une grossesse à accueillir : ses mots restent entiers. Sinon, ses questions à part.
  const given = chk.answers || null, whole = !!care || (!!told && told.kind === "naissance"), askedWin = splitAsks(whole ? "" : given && given.win), askedHard = splitAsks(whole ? "" : given && given.hard);
  // « Est-ce que je dois te payer maintenant ? » n'est pas une victoire. Seule dans « ce qui a été dur », une question dont le sujet est lu
  // (« c'est normal, les courbatures ? ») garde la réponse de ce sujet.
  const alone = askedHard.asks.length > 0 && !askedHard.rest && !!hardTopic(String(given && given.hard)) && hardTopic(String(given && given.hard)) !== "rien";
  const asked = [...askedWin.asks, ...(alone ? [] : askedHard.asks)];
  const an = given && asked.length ? { ...given, win: askedWin.asks.length ? askedWin.rest : given.win, hard: alone ? given.hard : askedHard.asks.length ? askedHard.rest : given.hard } : given;
  const wk = Math.round(dn(chk.week) / 7) + (hash(c.id) % 7);
  /** @template T @param {T[]} list @returns {T} */
  const pickW = list => list[((wk % list.length) + list.length) % list.length];
  // Bilan lu avant la fin de sa semaine : ce qui reste à faire n'est pas manqué (V5C-07). Finie, elle s'appelle par sa date (V5C-08).
  const ahead = m.ahead || 0, gone = (m.planned || 0) - ahead - (m.done || 0), lost = gone > 0, name = weekOver(chk.week, today) ? deloadWeek(chk.week) : "";
  const good = m.done > 0 && !lost;
  // 1. Le fait marquant, chiffré
  const facts = [];
  // Une grossesse annoncée, « j'en peux plus », « je mange presque plus rien » : ni fête, ni record, ni séances manquées comptées, ni un mot
  // sur la balance quand il s'agit de manger ou de son corps ; et rien ne « continue pareil ».
  const heavy = told && told.kind === "lourd" ? told.heavy : null, food = !!told && (!heavy || aboutFood(heavy));
  const week = told && lost ? "" : weekFact(m);
  if (week) facts.push(week);
  // De quoi parle la difficulté citée. « J'ai plus mes règles » d'une élève enceinte : rien de tout fait.
  const goal = c.goal && c.goal.type, topic = an && an.hard ? (heavyRead(an.hard) && hardTopic(an.hard) !== "gene" ? "" : hardTopic(an.hard)) : "";
  // Un signe grave ou une douleur forte attend : on ne fête pas les records de quelqu'un qui n'allait pas bien (VC-05).
  // Un gonflement, une torsion, un pied qui ne se pose plus : à montrer sans attendre ; ni record, ni « rien à redire » devant.
  const injured = !care && topic === "gene" ? hurtSays(an.hard) : null;
  const prs = Array.isArray(m.prs) && !care && !told && !injured ? m.prs : [];
  // Chaque record cité jusqu'à 3, jamais un nombre avec un seul exemple (NC-09, même règle que `recordsLine`).
  if (prs.length) facts.push(prs.length > 3 ? `${prs.length} records (dont ${recordsList(prs.slice(0, 2))})` : `${recordsWord(prs.length)} (${recordsList(prs)})`);
  const body = (c.consent || /** @type {any} */ ({})).corps !== false && (goal === "perte_de_poids" || goal === "prise_de_muscle") && !food;
  if (body && !hidesWeight(c) && isNum(m.weightAvg) && isNum(m.weightPrevAvg)) {
    const d = Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10;
    facts.push(d === 0 ? "poids stable" : `poids ${d > 0 ? "+" : "−"}${num(Math.abs(d), 1)} kg`);
  }
  // Un tour qui va dans le sens de l'objectif, pris dans la semaine ou depuis, tant que le bilan attend ; jamais à quelqu'un dont l'app
  // surveille le poids, une grossesse ou l'alimentation.
  const tours = chk.status === "a_valider" ? measuresIn(coachDaysOf(world, c.id), chk.week, today) : m.measures;
  const tape = body && !care && tours && !careOf(c, daysOf(world, c.id), today) ? measureWin(tours, goal) : null;
  // « Le poids ne bouge plus » : ce tour-là est la réponse (plus bas), pas un chiffre de plus dans la liste.
  const proof = !!tape && Math.abs(tape.diff) >= WAIST_DOWN && !!an && !!an.hard && !decisionParts(world, chk).length && topic === "balance";
  if (tape && !proof) facts.push(winFact(tape, today));
  const fear = an && an.hard ? newsFirst([an.hard]) : null, scared = !!fear && fear.read.kind === "si";
  // Une douleur que le coach a reçue, dans la semaine ou depuis : ni fête, ni « rien ne change » (V5C-09).
  const sore = care ? [] : bilanPains(world, c, chk.week, now), hurts = sore.some(p => !p.gone);
  // Une grossesse annoncée : l'accueillir, puis la semaine en une phrase. Ses séances sont douces : ni charge, ni calories qui changent.
  if (told && told.kind === "naissance") {
    const other = [an.hard, an.win].filter(x => x && x !== told.text && hardTopic(x) !== "rien");
    return `${pickW(birthReplies(told.news, c, first, false))}${facts.length ? ` Pour ${name || "ta semaine"} : ${joinFr(facts)}.` : ""}${other.length ? ` J'ai bien lu ${joinFr(other.map(quote))}, on en parle ensemble.` : ""}`;
  }
  // Ce qui pèse vraiment passe devant : ni « bien reçu : 3 séances sur 3 », ni bravo avant. Ce qu'il a réussi se dit après, et sans féliciter
  // quand il s'agit de manger ou de son corps (tenir ses séances le ventre vide n'est pas une victoire).
  const leads = !!heavy && (food || readFirst(heavy));
  const open = pickW(bilanOpen(!an ? (facts.length ? "chiffres" : "rien") : leads ? "toi" : good && !scared && !hurts && !heavy && !injured && topic !== "silence" && topic !== "gene" ? "belle" : "merci", first, name));
  const win = an && an.win && !NO_WIN.test(plain(an.win).trim()) && !(told && an.win === told.text) && !(food && KILOS.test(plain(an.win))) ? an.win : "";
  const qw = win ? quote(win) : "";
  const winTxt = win ? pickW([`, avec en prime ${qw}`, `, et bravo pour ${qw}`, `, et ${qw}, ça fait plaisir`]) : "";
  // Aucune séance faite : « 0 séance sur 2, et bravo pour… » se contredirait. Sa victoire a sa propre phrase (RC1-06).
  const apart = !!win && !!week && !(m.done > 0);
  // Avec la victoire citée à la suite (« , et bravo pour… »), les chiffres se suivent sans « et » : une seule liaison.
  const s1 = leads ? `${open}.` : apart ? `${open} : ${joinFr(facts)}. ${pickW([`Et bravo pour ${qw}.`, `Et ${qw}, ça fait plaisir.`])}` : facts.length ? `${open} : ${winTxt ? facts.join(", ") : joinFr(facts)}${winTxt}.` : `${open}${winTxt}.`;
  // Ajustements validés par le coach (dits en 3e phrase) : la 2e phrase ne doit pas annoncer qu'on ne change rien.
  const adjusts = decisionParts(world, chk);
  const adj = adjusts.length > 1 ? "on ajuste deux choses" : "on ajuste une seule chose";
  // Une proposition de l'app attend encore la décision du coach : jamais « rien ne change » à côté d'elle.
  const waits = !adjusts.length && openProposals(world, c, today).length > 0;
  // 2. La réponse à la difficulté citée (ou ce que montrent les chiffres)
  let s2 = "";
  // « Rien », « RAS » : aucune difficulté, donc rien à y répondre.
  const hard = an && an.hard && topic !== "rien" ? an.hard : "", hardRead = hard ? healthRead(hard) : null;
  const afraid = !!hardRead && hardRead.kind === "peur" && FEARS.test(plain(hard));
  if (care) {
    const days = daysOf(world, c.id), out = [careWords(care, c, days, today, Math.abs(wk) % 2 === 1)];
    // La santé mentale : rien d'autre dans ce message. Sinon la semaine, en une phrase, puis ce que le coach a validé.
    if (care.kind !== "alerte" || care.alert.kind !== "idees_noires") {
      // Aucune séance faite : on n'en parle pas à quelqu'un qui n'allait pas bien. Un signe dit dans ses réponses : ni chiffres, ni
      // bravo, et jamais « bravo pour « j'ai fini malgré la tête qui tourne » » (ELV-03).
      const said = m.done > 0 ? facts : facts.filter(x => !/séance/.test(x));
      if (care.kind !== "dit") {
        if (said.length) out.push(`Pour ${name || "ta semaine"} : ${joinFr(said)}.`);
        const talk = hard && topic !== "gene" ? quote(hard) : "", read = [qw, talk].filter(Boolean);
        if (read.length) out.push(`J'ai bien lu ${joinFr(read)}${talk || (win && mustCare(healthRead(win))) ? ", on en parle ensemble" : ""}.`);
      } else if (saidDark(care.said) || !saidAlarm(care.said)) return out[0]; // idées noires, un proche qui va mal, un deuil : rien d'autre
      // L'avis d'un médecin est attendu : ses séances restent douces, une charge qui change n'a pas encore de sens.
      if (care.kind !== "alerte" || !clearanceWait(c, days)) out.push(sentenceOf(adjusts));
      if (care.kind === "dit") out.push("Le reste de ton bilan, on le regarde ensemble juste après.");
    }
    return out.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }
  // Une douleur que le coach a reçue passe avant le reste, avec les mots de l'élève s'il en parle ; finie, elle ne se dit que s'il n'y a
  // rien d'autre à répondre (V5C-09).
  const ask = sore.length ? painAsk(sore, sore.every(p => p.gone || sparedIn(world, c, chk.week, p.zone)), Math.abs(wk) % 2 === 1) : "";
  if (fear && scared) s2 = `${replyTo(hard, pickW(fear.read.kind === "si" && fear.read.effort ? HARD_EFFORT : HARD_IF))}${hurts ? ` ${ask}` : ""}`;
  else if (hard || heavy) {
    const ph = plain(hard);
    const sore1 = !afraid && topic === "gene";
    // Gêne notée dans la semaine : la zone par son nom (« qui ménagent le genou »), si c'est bien d'elle que l'élève parle.
    const pz = (Array.isArray(m.pains) ? m.pains : []).filter((/** @type {any} */ p) => sameHurt(ph, [p])).reduce((/** @type {any} */ a, /** @type {any} */ b) => (a && a.score >= b.score ? a : b), null);
    const spared = pz ? sparedIn(world, c, chk.week, pz.zone) : careZonesOf(c).some(z => sameHurt(ph, [{ zone: z }]));
    const kind = careOf(c, daysOf(world, c.id), today), how = { solo: c.format !== "presentiel", short: hasShort(world, c.id), careful: !!kind && NO_SCALE.includes(kind.kind) };
    const named = sore1 ? painIn(plainText(hard)) : null, zoned = pz ? pz.zone : named && named.zone;
    const said = afraid ? pickW(HARD_FEAR) : injured ? pickW(injured) : sore1 ? pickW(spared ? HARD_SPARED : HARD_PAIN)
      : topic === "balance" && adjusts.length && !how.careful ? pickW(HARD_SCALE_ADJ).replace("{adj}", adj) : pickW(hardSays(topic, how));
    const reply = proof ? pickW([`la balance ne dit pas tout, ${winSaid(tape, today)}`, `${winSaid(tape, today)}, ça avance même si la balance ne le montre pas encore`])
      : said.replace("la zone", zoned ? zoneLe(zoned) : "la zone");
    // La citation introduite par l'élève lui-même : correct quel que soit le texte cité.
    // Ce qui pèse d'abord ; dit dans la même phrase qu'une douleur (« mal au dos, j'en peux plus »), la douleur d'abord.
    const beside = heavy && told && told.text === hard && sore1 ? besidePain(heavy) : "";
    const first1 = heavy && told && !beside ? replyTo(told.text, pickW(HEAVY_WEEK[heavy])) : "", more = !!hard && !(first1 && told && told.text === hard);
    const talk = !more ? "" : ask && sore1 && !injured && sameHurt(ph, sore) ? `Tu m'as écrit ${quote(hard)}. ${ask}` : `${hurts ? `${ask} ` : ""}${first1 ? endDot(`Et pour ${quote(hard)}, ${reply}`) : replyTo(hard, reply)}`;
    s2 = `${first1 && !more && hurts ? `${ask} ` : ""}${[first1, talk].filter(Boolean).join(" ")}${beside}`;
  } else if (ask) s2 = ask;
  else if (Array.isArray(m.pains) && m.pains.length) {
    const p = m.pains.reduce((/** @type {any} */ a, /** @type {any} */ b) => (b.score > a.score ? b : a));
    const au = zoneAu(p.zone), le = zoneLe(p.zone);
    // « Ménagent » seulement si des exercices ont vraiment changé pour cette zone (VE-14) ; sous le seuil, rien n'est remplacé.
    s2 = sparedIn(world, c, chk.week, p.zone) ? pickW([`Ta gêne ${au} (${p.score}/10) : on garde des exercices qui ménagent ${le}, dis-moi si elle revient.`, `J'ai vu ta gêne ${au} (${p.score}/10) : tes exercices ménagent ${le}, préviens-moi si elle revient.`])
      : pickW([`Ta gêne ${au} (${p.score}/10) : garde les mouvements sans douleur, et dis-moi si elle revient.`, `J'ai vu ta gêne ${au} (${p.score}/10) : on ne force pas dessus, préviens-moi si elle revient.`]);
  } else if (!an) s2 = pickW(["Dis-moi en deux mots comment ça va : ça m'aide à adapter tes séances.", "Un petit mot sur ta semaine quand tu peux : je m'adapte à toi."]);
  // Présentiel que personne n'a noté : on ne reproche rien, on ne sait pas (le coach n'était peut-être pas là).
  else if (!good && (m.unnoted || []).length && !(m.missed || []).length) s2 = pickW(["On se retrouve à notre prochaine séance.", "On reprend ensemble à la prochaine séance."]);
  // Programme pas commencé : rien de « manqué », la première séance attend (comme la fiche et la carte de la file).
  else if (!good && m.waiting && !(m.missed || []).length) s2 = pickW(["Ta première séance t'attend : dis-moi si un autre jour te va mieux.", "On démarre à ton rythme : dis-moi ce qui t'aiderait à lancer ta première séance."]);
  else if (!good && !lost) s2 = ahead ? "" : pickW(["Rien n'était prévu, tu n'as rien manqué.", "Pas de séance prévue : rien à rattraper."]); // rien de fait, rien de manqué
  else if (!good) s2 = pickW(gone > 1 ? ["Les séances manquées, on les oublie : c'est la régularité sur le mois qui compte.", `${gone} séances de moins, ce n'est pas grave : on reprend au prochain créneau.`]
    : ["La séance manquée, on l'oublie : c'est la régularité sur le mois qui compte.", "Une séance de moins, ce n'est pas grave : on reprend au prochain créneau."]);
  else if (adjusts.length) s2 = pickW([`Tu es exactement sur le bon rythme : ${adj}.`, `C'est la régularité qui paie, et ${adj}.`]);
  else s2 = pickW([waits ? "Garde ce rythme." : "Rien à corriger de mon côté.", "Tu es exactement sur le bon rythme.", "C'est la régularité qui paie, continue."]);
  // Ce qui reste d'ici dimanche, sauf à quelqu'un qui a mal ou qui a peur.
  if (ahead && !scared && !hurts && !heavy && !(m.waiting && !m.done)) s2 = [s2, leftLine(ahead, today, !m.done)].filter(Boolean).join(" ");
  // 3. La décision : ce que le coach a validé (approuvé ou appliqué), les deux s'il y en a deux ; sinon le cap.
  const s3 = sentenceOf(adjusts) || (waits && pickW(["Je te dis vite si on change quelque chose.", "Pour la suite, je regarde et je te dis vite.", "Si on ajuste quelque chose, je te le dis vite."])) || (heavy || scared || (hard && (topic === "gene" || afraid || endsThere(topic))) ? "" : pickW(hurts ? PAIN_NEXT : m.done > 0 || !lost ? SAME_PLAN : FRESH_START));
  // Espaces normalisées (citations de l'élève, espace fine des milliers) ; sans rien à changer, pas de remplacement.
  // Ses questions, avec la réponse qu'on connaît ; sinon le coach la doit, et son écran la lui montre.
  const s4 = asked.length ? answerAsks(asked, ask1 => (dayReplies(world, c, [ask1], now, { first, know, after: true }) || knownReplies(world, c, [ask1], now, { first, know, after: true }) || [])[0] || "") : "";
  const after = !leads ? "" : win ? (food ? `J'ai aussi lu ${qw} : on y revient juste après.` : pickW([`Et ${qw}, ça compte.`, `J'ai aussi lu ${qw}, et ça compte.`])) : !food && good && week && !/ Et pour «/.test(s2) ? `Et ${week}, ça compte.` : "";
  const out = [s1, s2, after, s3, s4].filter(Boolean).join(" ");
  return (/[^\S ]| {2}/.test(out) ? out.replace(/\s+/g, " ") : out).trim();
}

/**
 * Brouillon déterministe pour répondre, relancer ou féliciter (à afficher avec l'étiquette « modèle »).
 * Bilan : `draftFor(world, {type:'bilan', clientId, ref:{checkinId}}, now)`. `know` : ce que l'écran sait répondre à une question générale
 * (ai/coach-know.js, trop lourd pour le moteur) ; sans lui, « je regarde, et je te réponds vite ».
 * @param {World} world @param {{type:string, clientId:string, id?:string, ref?:any}} cardLike @param {number} now
 * @param {import("./day-replies.js").Knows} [know] @returns {string}
 */
export const draftFor = (world, cardLike, now, know) => polite(draftText(world, cardLike, now, know));

/** Ce qui pèse dans ces messages. « Je suis malade, j'en peux plus » : le repos répond déjà. @param {string[]} words @param {Client} c */
function heavyOf(words, c) {
  const hit = heavyIn(words, !!toldMother(c));
  return hit && hit.kind === "trop" && isSick(words) ? null : hit;
}
/** « Je veux arrêter, ça me coûte trop cher » : le prix d'abord. */
const COSTS = /\b(?:trop cher\w*|prix|tarifs?|budget|argent|moyens|cout\w*|payer|fins? de mois|financi\w*)\b/;
/** Une séance l'attend-elle aujourd'hui dans son app, à faire sans son coach à côté ? @param {World} world @param {Client} c @param {number} now */
function awaitsToday(world, c, now) {
  if (c.format === "presentiel") return false;
  const plan = todayFor(world, c.id, now);
  return !!plan && plan.kind === "seance";
}

/** @param {World} world @param {{type:string, clientId:string, id?:string, ref?:any}} cardLike @param {number} now @param {import("./day-replies.js").Knows} [know] @returns {string} */
function draftText(world, cardLike, now, know) {
  const c = cardLike && clientOf(world, cardLike.clientId);
  if (!c) return "";
  const first = c.firstName || "";
  const ref = cardLike.ref || {};
  const key = `${cardLike.id || cardLike.type}:${c.id}`;
  const pick = (/** @type {string[]} */ list) => variant(list, key);
  switch (cardLike.type) {
    case "securite": {
      // Feu vert à demander, ou simple précision : le message suit ce que l'app fait vraiment de ses séances.
      if (ref.kind === "sante" && !needsClearance(c.health) && careSessions(c) && talkPending(c.health).length) return pick([
        `Bonjour ${first}, j'ai bien vu tes réponses au questionnaire santé. Parles-en à un professionnel de santé, et dis-moi quand c'est fait : d'ici là, tes séances restent douces, et on construira la suite ensemble.`,
        `Merci pour tes réponses au questionnaire santé, ${first}. Prends l'avis d'un professionnel de santé avant les vraies séances, et tiens-moi au courant. D'ici là, on reste sur la marche et la mobilité.`,
      ]);
      if (ref.kind === "feu_vert_dit" || ref.cleared) return pick([
        `Bonjour ${first}, j'ai vu que tu as le feu vert d'un médecin : bonne nouvelle ! Qu'est-ce qu'on t'a conseillé pour l'effort ? On reprend avec ça en tête.`,
        `Merci de me l'avoir dit, ${first} : on peut reprendre. Que t'a dit ton médecin, et y a-t-il des mouvements à éviter ?`,
      ]);
      if (ref.kind === "sante") return needsClearance(c.health) ? pick([
        `Bonjour ${first}, j'ai bien vu tes réponses au questionnaire santé. Avant les séances normales, parles-en à ton médecin et dis-moi son avis : j'adapterai le programme en conséquence.`,
        `Merci pour tes réponses au questionnaire santé, ${first}. Prends l'avis d'un médecin avant les séances normales, et tiens-moi au courant. On construira la suite ensemble.`,
      ]) : pick([
        `Bonjour ${first}, j'ai bien vu tes réponses au questionnaire santé. Dis-m'en un peu plus quand tu peux : depuis quand, ce qui te gêne, ce qu'en dit ton médecin. J'adapterai ton programme en conséquence.`,
        `Merci pour tes réponses au questionnaire santé, ${first}. Raconte-moi ce qui te gêne au quotidien et pendant l'effort : on ajuste ton programme ensemble.`,
      ]);
      if (ref.kind === "perte") return pick([
        `${first}, tu perds du poids plus vite que prévu ces dernières semaines. On va remonter un peu les apports pour aller à un rythme plus durable. Comment tu te sens en ce moment ?`,
        `Salut ${first}, la balance descend vite depuis trois semaines. Pas besoin d'aller aussi vite : je te propose de manger un peu plus. Tu as faim en ce moment ?`,
      ]);
      // Signe grave signalé par l'élève (K1) : prendre des nouvelles et proposer un appel, jamais une phrase d'exercice.
      if (ref.kind === "alerte") {
        if (ref.alertKind === "idees_noires") return ref.again ? pick([
          `${first}, je pense à toi. Comment ça va depuis notre dernier échange ? Je peux t'appeler quand tu veux. Et le 3114 répond à toute heure, gratuitement.`,
          `Salut ${first}, je prends de tes nouvelles. Comment tu te sens ces jours-ci ? Dis-moi quand t'appeler. Le 3114 reste là aussi, jour et nuit.`,
        ]) : pick(darkNews(first));
        const day = todayOf(c, now), when = isKey(ref.date) && ref.date !== day ? ` ${dayWord(ref.date, day)}` : "";
        if (ref.still && ref.better) return pick([
          `Bonne nouvelle, ${first} : je lis que ça va mieux. As-tu pu parler à un médecin ? On attend son avis avant les séances normales. Si ça revient, appelle le 15 tout de suite.`,
          `Bonjour ${first}, tu me dis que ça va mieux, tant mieux ! Raconte-moi : qu'en dit ton médecin ? D'ici son avis, on garde des séances douces. Si ça recommence, c'est le 15, sans attendre.`,
        ]);
        if (ref.still) return pick([
          `${first}, j'ai vu que tu ne vas pas encore bien. As-tu pu parler à un médecin ? Si ça empire, appelle le 15 tout de suite. Quand est-ce que je peux t'appeler ?`,
          `Bonjour ${first}, tu me dis que ça ne va pas encore. Repose-toi, et vois un médecin aujourd'hui si tu peux. Si ça empire, c'est le 15, sans attendre. Je peux t'appeler quand ?`,
        ]);
        // Ses mots parlent d'une grossesse, ou le coach la sait enceinte (E5-05) : la maternité, comme sur l'écran de l'élève.
        if (stopFor(ref.alertKind, ref.note, toldMother(c)) === "maternite") return pick(motherNews(first));
        // Ses mots racontent un accident (« la barre m'est tombée sur la tête ») : la question qui compte pour celui-là.
        const hurt = ref.alertKind === "signe" ? null : accidentNews(healthRead(ref.note), first, "j'ai vu ton alerte");
        if (hurt) return pick(hurt);
        // Le bouton rouge a trois signes (ELV-10) : tant que personne n'a dit lequel, on le demande.
        const which = ref.alertKind !== "signe" ? "" : ref.ask ? " C'était lequel des trois ?" : " Raconte-moi ce que tu as ressenti.";
        return pick([
          `${endDot(`${first}, j'ai bien vu que tu as signalé ${alertWhat(ref.alertKind)}${when}`)} Comment tu te sens maintenant ?${which} Si ça revient, appelle le 15 tout de suite. Avant de reprendre, demande l'avis d'un médecin. Quand est-ce que je peux t'appeler ?`,
          `${endDot(`Bonjour ${first}, je prends de tes nouvelles : tu as signalé ${alertWhat(ref.alertKind)}${when}`)} Ça va mieux ?${which} Si ça recommence, c'est le 15, sans attendre. Vois un médecin avant ta prochaine séance, et dis-moi quand t'appeler.`,
        ]);
      }
      // Écrit dans le fil, et le coach n'a encore rien répondu (E5-05) : d'abord accueillir la nouvelle, pas « je fais le point ».
      if (ref.kind === "feu_vert" && ref.news) return pick(birthReplies(toldNews(world, c, now), c, first, false));
      if (ref.kind === "feu_vert" && ref.talk) return pick([
        `Bonjour ${first}, as-tu pu en parler à un professionnel de santé ? D'ici là, on garde des séances douces. Dis-moi où tu en es.`,
        `Salut ${first}, je fais le point : as-tu pu en parler à un professionnel de santé ? Dès que c'est fait, dis-le-moi, et on reprend ensemble.`,
      ]);
      if (ref.kind === "feu_vert") return pick([
        `Bonjour ${first}, as-tu pu voir un médecin ? D'ici son feu vert, on garde des séances douces. Dis-moi où tu en es.`,
        `Salut ${first}, je fais le point : as-tu l'avis de ton médecin ? Dès que tu l'as, dis-le-moi, et on reprend les séances normales.`,
      ]);
      const z = ref.zone ? zoneLe(ref.zone) : "la zone";
      // Sa note parle aussi d'un signe : des nouvelles d'abord, le genou ensuite (ELV-02).
      const unwell = ref.care ? newsFirst([ref.note], toldMother(c)) : null;
      if (unwell) return `${pick(newsReplies(unwell.read, first, helpWho(c, todayOf(c, now))))}${saidDark(unwell) || !ref.zone || ref.zone === "tete" ? "" : ` Et pour ${z}, rien qui fait mal d'ici là.`}`;
      const sub = Array.isArray(ref.subs) && ref.subs.find((/** @type {any} */ s) => s.to);
      const subTxt = sub ? ` L'exercice de remplacement (${low(exName(sub.to))}) ménage ${z}.` : "";
      if (ref.kind === "douleur_longue" || (ref.long && !ref.severe && !ref.over)) {
        // Ce que l'app fait vraiment de cette zone (VE-14) : « ménagent » seulement si c'est le cas.
        const spare = sub || careZonesOf(c).includes(ref.zone) ? `En attendant, on garde des exercices qui ménagent ${z}.` : "En attendant, garde seulement les mouvements sans douleur.";
        const lasts = isNum(ref.days) ? `depuis ${ref.days} jours` : "depuis plus d'une semaine";
        return pick([
          `${first}, ta gêne ${zoneAu(ref.zone)} dure ${lasts}. Prends rendez-vous avec un professionnel de santé pour en avoir le cœur net. ${spare}`,
          `Salut ${first}, je vois que ${z} te gêne ${lasts}. Ce serait bien d'en parler à un professionnel de santé. ${spare}`,
        ]);
      }
      if (ref.severe) return pick([
        `${first}, j'ai vu ta douleur ${zoneAu(ref.zone)} (${ref.score}/10). Comment ça va maintenant ? Si ce n'est pas nettement mieux, fais-toi examiner sans attendre. On ne force pas dessus, et on adapte la suite ensemble.`,
        `Bonjour ${first}, je prends de tes nouvelles pour ${z} : ${ref.score}/10, c'est beaucoup. As-tu pu te faire examiner ? Dis-moi quand je peux t'appeler, et on voit la suite ensemble.`,
      ]);
      return pick([
        `Bien reçu pour ${z}, ${first}. Tu as bien fait de le signaler.${subTxt} Si ça tire encore demain, dis-le-moi et on adapte la suite ensemble.`,
        `Merci de me l'avoir signalé, ${first}.${subTxt} Écoute tes sensations, et note ta douleur demain matin : on verra comment ça évolue.`,
        `${first}, pas de risque inutile avec ${z}.${subTxt} Garde des mouvements sans douleur et tiens-moi au courant après la séance.`,
      ]);
    }
    case "question": {
      // Tous les messages en attente (pas seulement l'extrait) : une douleur écrite au 3e message sur 10 compte.
      const t = plain(String(ref.allText || ref.excerpt || ""));
      const many = Array.isArray(ref.messageIds) && ref.messageIds.length > 1;
      // Un signe, une crainte pour sa santé, quelqu'un qui va mal : des nouvelles d'abord, et rien d'autre (ELV-02). Lus en
      // entier dans le fil, message par message, avec la même lecture que chez l'élève.
      const ids = new Set(arr(ref.messageIds)), sent = arr(world.messages).filter(m => m && ids.has(m.id) && typeof m.text === "string").map(m => String(m.text));
      const words = sent.length ? sent : String(ref.allText || ref.excerpt || "").split(" / "), mum = toldMother(c), said = newsFirst(words, mum), worst = said || worstOf(words, mum);
      if (said) {
        const rest = !saidDark(said) && !saidHarm(said) && words.some(x => x.trim() && x !== said.text && !isAck(x) && !mustCare(healthRead(x, mum)));
        return `${pick(newsReplies(said.read, first, helpWho(c, todayOf(c, now))))}${rest ? " J'ai bien lu le reste, on en parle juste après." : ""}`;
      }
      // Une grossesse, un accouchement récent (E5-05) : ni « Bonne question », ni félicitations d'office.
      const news = birthNews(words, c, todayOf(c, now));
      if (news) return pick(birthReplies(news, c, first, asksAside(words) || words.some(x => x.trim() && !isAck(x) && !birthNews([x], c, todayOf(c, now)) && !healthRead(x))));
      // Un échange demandé dans sa journée type : la réponse dit où il en est (jamais « bien sûr » sans que rien ne change). Puis le reste.
      const swap = swapAsked(world, { clientId: c.id, ref });
      if (swap) {
        const others = arr(world.messages).filter(m => m && swap.others.includes(m.id) && typeof m.text === "string" && m.text.trim() && !isAck(m.text)), text = others.map(m => String(m.text)).join(" / ");
        return text ? `${draftText(world, { .../** @type {any} */ (cardLike), ref: { ...ref, messageIds: others.map(m => m.id), allText: text, excerpt: text } }, now, know)} ${swapAside(swap)}` : swapReply(swap, first);
      }
      const waits = /attend\w* (?:ta|votre) reponse|avant de commencer/.test(t);
      const food = FOOD_ASK.test(t);
      const late = WAITED.test(t), sorry = `Pardon pour l'attente, ${first}.`;
      const heavy = heavyOf(words, c), hurting = !!worst && worst.read.kind === "gene", sick = isSick(words);
      // Séance à changer de jour (avant les repas : « je décale à dimanche, et pour les repas ? ») : la réponse dit ce que l'agenda
      // montre à cet instant, jamais « c'est noté » avant que la séance ait bougé (V5C-11). Puis le reste du message.
      const day = moveAsk(world, { clientId: c.id, ref }, now);
      // Ce qui pèse (`heavyRead`) passe avant le planning et les questions du quotidien. « J'en peux plus » de quelqu'un qui a mal, ou qui est
      // malade : la douleur, ou le repos, d'abord. Perdue dans l'app : seulement si rien de plus précis n'est demandé, plus bas.
      if (heavy && heavy.kind !== "perdue" && !(hurting && ["trop", "arreter"].includes(heavy.kind))) {
        const ask = day && day.state !== "past" ? pick(moveReplies(day, first)).replace(/^(?:Bonjour|Salut) [^,!]{1,40}(?: !|,) /, "") : "";
        const rest = !ask && words.some(x => x.trim() && x !== heavy.text && !isAck(x) && !heavyIn([x], !!mum));
        return `${pick(heavyReplies(heavy.kind, first, { sorry: late ? sorry : "", why: heavy.kind !== "arreter" ? "" : COSTS.test(t) ? "prix" : lacksTime(words) ? "temps" : "" }))}${ask ? ` ${capFirst(ask)}` : rest ? " J'ai bien lu le reste, on en parle juste après." : ""}`;
      }
      // « Je suis malade » : le repos d'abord. Un jour plus tard déjà demandé garde sa réponse, avec un mot de plus.
      const later = !!day && !!day.to && day.to > day.today && !["there", "past", "clear", "hour"].includes(day.state);
      if (sick && !later && !(day && day.state === "made")) return pick(sickReplies(first));
      // Les messages de tous les jours (day-replies.js) : « séance faite ! », « on se voit à quelle heure demain ? », « tu as reçu mon
      // paiement ? ». Un jour cité sans vouloir déplacer une séance n'est pas une demande de changement.
      const everyday = () => dayReplies(world, c, words, now, { first, sorry: late ? sorry : "", know });
      const aside = !sick && !worst && notAMove(words) ? everyday() : null;
      if (aside) return pick(aside);
      if (day) {
        // Ses autres messages ne se perdent pas : leur réponse suit, sinon elle est annoncée.
        const apart = ids.size < 2 ? [] : arr(world.messages).filter(m => m && ids.has(m.id) && typeof m.text === "string" && m.text.trim() && !isAck(m.text) && (/\?/.test(m.text) || m.text.trim().split(/\s+/).length > 5)
          && !moveAsk(world, { clientId: c.id, ref: { ...ref, messageIds: [m.id], allText: m.text, excerpt: m.text } }, now) && !(DAYISH.test(plain(m.text)) && !dayReplies(world, c, [m.text], now, { first }))).map(m => String(m.text));
        const more = apart.length ? (dayReplies(world, c, apart, now, { first, know, after: true }) || knownReplies(world, c, apart, now, { first, know, after: true }) || [""])[0] : "";
        const also = !apart.length ? "" : more && more.length <= 320 ? ` Et pour ton autre message : ${more.charAt(0).toLowerCase()}${more.slice(1)}` : ` J'ai bien lu ${apart.length > 1 ? "tes autres messages" : "ton autre message"} : je te réponds juste après.`;
        const eat = !food || apart.some(x => FOOD_ASK.test(plain(x))) ? "" : day.cited ? ` Pour les repas de ${citedDay(day.cited)}, profite : garde des protéines aux autres repas, et on reprend normalement le lendemain.`
          : " Côté repas, garde une source de protéines à chaque repas, c'est le plus important.";
        const sore = !worst || worst.read.kind !== "gene" ? "" : !worst.read.zone && bellyAche(plainText(worst.text)) ? " D'ici là, repos, et de l'eau par petites gorgées. Si ton ventre ne se calme pas, ou avec de la fièvre, vois un médecin aujourd'hui."
          : worst.read.zone === "tete" ? " D'ici là, du calme et de l'eau. Si ta tête ne se calme pas, vois un médecin ; et le 15 si c'est soudain et très fort."
          : " Pour ta gêne : rien qui fait mal d'ici là, et dis-moi comment ça évolue.";
        const wish = !day.cited ? "" : /mariage|anniv|fete|soiree/.test(t) ? " Bonne fête !" : /\bnoel\b|reveillon|jour de l'an|nouvel an/.test(t) ? " Bonnes fêtes !" : "";
        const rest = sick ? " Repose-toi bien d'ici là : si ça ne va pas mieux, on attend encore." : "";
        return `${pick(moveReplies(day, first))}${sore}${rest}${eat}${wish}${also}`;
      }
      let hint = "";
      const afraid = !!worst && worst.read.kind === "peur" && FEARS.test(t);
      // Une gêne : jamais « on en reparle à ta prochaine séance » ; une réponse claire, tout de suite (pain-replies.js).
      if (worst && worst.read.kind === "gene") return `${pick(painReplies(worst, { first, many, session: waits, sorry: late ? sorry : "" }))}${heavy ? besidePain(heavy.kind) : ""}`;
      if (heavy && !day) return pick(heavyReplies(heavy.kind, first, { today: awaitsToday(world, c, now), sorry: late ? sorry : "" }));
      // Une peur sans aucun signe (« j'ai peur de mal faire ») : l'écouter, pas « Bonne question ». Le stress du travail et les
      // questions de jours ont leurs réponses plus bas.
      // La honte seule : « j'ai mis 85 au lieu de 58, c'est la honte » attend d'abord sa vraie réponse.
      const ashamed = afraid && !AFRAID.test(t), plainly = ashamed ? everyday() : null;
      if (plainly) return pick(plainly);
      if (afraid && !/decal|deplac|repouss|report|horaire/.test(t)) return ashamed ? `${pick(shameNews(first))}${/\?/.test(words.join(" ")) ? " Et pour ta question, je regarde et je te réponds vite." : ""}` : pick(fearNews(first, words.join(" "), c.format !== "presentiel"));
      // Le temps qui manque : la version courte, si son app la propose à cet instant (short-ask.js).
      const short = lacksTime(words) ? shortReplies(world, c.id, first, words, now, late ? sorry : "") : null;
      if (short) return pick(short);
      const known = sick ? null : everyday();
      if (known) return pick(known);
      // Une question générale (« Je dois mettre des gants ? ») : la réponse que l'écran sait donner (ai/coach-know.js), pas « je regarde ».
      const told = sick || afraid ? null : knownReplies(world, c, words, now, { first, sorry: late ? sorry : "", know });
      if (told) return pick(told);
      // Une question de jours : ce que cet élève peut vraiment faire (son app, ses jours libres, ou son coach). « Demain », « la semaine »
      // tout seuls n'en sont pas une, « machine » ou « salle » non plus : un conseil à côté est pire que rien.
      if (/mes seances|decal|deplac|planning|horaire/.test(t) || (/demain|semaine/.test(t) && /\b(?:peux|pourrai|peut) (?:pas|plus)\b|\b(?:pas|plus) (?:possible|dispo\w*|libre)\b|\bempech/.test(t))) hint = dayHint(world, c);
      else if (/proteine|mes repas|je mange/.test(t)) hint = " Côté repas, garde une source de protéines à chaque repas, c'est le plus important.";
      else if (/fatigu|creve|sommeil|dormi/.test(t)) hint = " Si la fatigue est là, fais ta séance en mode léger : c'est mieux que rien.";
      if (late) return pick([
        `${sorry} J'ai bien lu ${many ? "tes messages" : "ton message"}.${hint || " Dis-moi ce qui presse le plus, on s'en occupe d'abord."}${hint ? " Dis-moi si ça te va." : ""}`,
        `Tu as raison de me relancer, ${first}, et pardon pour l'attente.${hint}${hint ? " Dis-moi si ça te va." : " Je reprends tes questions une par une, maintenant."}`,
      ]);
      // Ce qui ne fait plus mal : s'en réjouir, et reprendre léger.
      if (!hint && !food && HEALED.test(t)) return pick([
        `Bonne nouvelle, ${first} ! On reprend léger, et on remonte petit à petit. Si ça revient, arrête l'exercice et dis-le-moi.`,
        `Tant mieux, ${first} ! On remonte en douceur, sans se presser. Au moindre retour, tu me préviens et on adapte.`,
      ]);
      // Rien à lui proposer : « Dis-moi si ça te va » ne parlerait de rien. Et « Bonne question » ne répond qu'à une question.
      const end = hint ? " Dis-moi si ça te va." : " Je regarde, et je te réponds vite.", asks = /\?/.test(words.join(" "));
      if (many || waits) return pick([
        `Salut ${first}, j'ai bien lu tes messages.${hint}${end}`,
        `Merci pour tes messages, ${first}.${hint} Je reprends tes questions une par une juste après.`,
      ]);
      return pick(asks ? [
        `Bonne question, ${first} !${hint}${end}`,
        `Salut ${first}, merci pour ta question.${hint}${hint ? " Dis-moi si ça te va." : " Je vérifie, et je te dis ça très vite."}`,
      ] : [
        `Bien reçu, ${first}, merci de me le dire.${hint}${hint ? " Dis-moi si ça te va." : " Je reviens vers toi très vite."}`,
        `Merci pour ton message, ${first}.${hint}${hint ? " Dis-moi si ça te va." : " Dis-m'en un peu plus, et on voit ça ensemble."}`,
      ]);
    }
    case "decrochage": {
      const missed = Array.isArray(ref.missed) && ref.missed.length ? ref.missed[ref.missed.length - 1] : null;
      const today = todayOf(c, now);
      // Après un signe grave ou une douleur forte : des nouvelles d'abord, jamais « tu as manqué ta séance » (VE-01).
      if (ref.care) return pick([
        `${first}, je prends de tes nouvelles. Comment tu te sens ? Les séances peuvent attendre : dis-moi d'abord comment tu vas.`,
        `Bonjour ${first}, je pense à toi. Comment ça va depuis ${isKey(ref.from) ? dayWord(ref.from, today) : "l'autre jour"} ? Rien ne presse pour l'entraînement, un mot suffit.`,
      ]);
      // Déjà relancé, toujours silencieux : un autre message, avec une porte de sortie, jamais un reproche (C08).
      if (isNum(ref.again) && ref.again > 0) return pick([
        `Salut ${first}, je reviens vers toi. Si le programme ne te va plus en ce moment, dis-le-moi simplement : on l'allège, on change les jours, ou on fait une pause.`,
        `Bonjour ${first}, je n'ai pas eu de réponse à mon dernier message, et c'est sans reproche. Tu préfères reprendre doucement, changer quelque chose, ou faire une pause ? Un mot suffit.`,
      ]);
      const m = missed ? ` ${endDot(`Je n'ai pas vu passer ta séance ${deJour(missed, today)}`)}` : " Je n'ai pas eu de nouvelles ces derniers jours.";
      return pick([
        `Salut ${first} !${m} Tout va bien ? Si la semaine est chargée, on peut faire une séance plus courte : dis-moi ce qui t'arrange.`,
        `Coucou ${first},${m.toLowerCase().replace(/^ /, " ")} Pas de souci si c'est une période compliquée : réponds-moi juste pour qu'on adapte ton programme.`,
        `Bonjour ${first} !${m} On reprend tranquillement cette semaine ? Même 20 minutes, ça compte.`,
      ]);
    }
    case "bravo": {
      if (ref.kind === "regularite") return pick([
        `Bravo ${first} : ${ref.weeks} semaines sans manquer une séance ! C'est cette régularité qui fait les résultats.`,
        `${ref.weeks} semaines d'affilée, ${first} ! Chapeau pour la régularité, continue comme ça.`,
      ]);
      // Plusieurs records le même jour : chacun cité, comme sur la carte (NC-09).
      const recs = Array.isArray(ref.records) ? ref.records.filter(r => r && typeof r.exerciseId === "string") : [];
      if (recs.length > 1) {
        const list = recordsList(recs.map(r => ({ ...r, name: exName(r.exerciseId) })));
        return pick([
          `Bravo ${first} ! ${recs.length} records : ${list}. Le travail paie, continue comme ça.`,
          `${recs.length} records battus, ${first} ! ${capFirst(list)}. Ça mérite d'être fêté.`,
          `Énorme, ${first} ! ${recs.length} records dans la journée : ${list}. On garde cet élan pour la suite.`,
        ]);
      }
      const ex = ref.exerciseId ? exName(ref.exerciseId) : "Exercice";
      const perf = setTxt(ref);
      return pick([
        `Bravo ${first} ! ${ex} : ${perf}, c'est ton meilleur résultat. Le travail paie, continue comme ça.`,
        `Record battu, ${first} ! ${ex} : ${perf}. Ça mérite d'être fêté.`,
        `Énorme, ${first} ! ${ex} : ${perf}. On garde cet élan pour la suite.`,
      ]);
    }
    case "activite": {
      // Plusieurs paiements dus : un seul message, leur total, jamais treize rappels de 55 €.
      if (ref.kind === "paiement" && Array.isArray(ref.cardIds) && ref.cardIds.length > 1) {
        const n = plural(ref.cardIds.length, "paiement"), when = ref.to && ref.to !== ref.date ? `du ${fmtDM(ref.date)} au ${fmtDM(ref.to)}` : `du ${fmtDM(ref.date)}`;
        return isNum(ref.again) && ref.again > 0 ? pick([
          `Bonjour ${first}, je reviens vers toi pour tes ${n} en attente (${when}) : ${eur(ref.amount)} au total, que je n'ai pas encore reçus. Si c'est compliqué en ce moment, dis-le-moi, on trouve un arrangement.`,
          `Salut ${first}, il reste ${n} en attente (${when}), ${eur(ref.amount)} au total. Peux-tu me dire quand tu penses pouvoir les régler ? Merci !`,
        ]) : pick([
          `Bonjour ${first}, petit rappel : ${n} sont toujours en attente (${when}), pour ${eur(ref.amount)} au total. Dis-moi si tu as besoin d'un autre moyen de paiement.`,
          `Salut ${first}, je crois que ${n} m'ont échappé (${when}), ${eur(ref.amount)} au total. Tu peux regarder quand tu as un moment ? Merci !`,
        ]);
      }
      // Reste d'un paiement incomplet : on remercie pour ce qui est reçu, on dit ce qui manque, jamais le montant entier.
      if (ref.kind === "paiement" && ref.rest) return pick([
        `${endDot(`Bonjour ${first}, merci pour ton paiement. Il reste ${eur(ref.amount)} à régler sur celui du ${fmtDM(ref.date)}`)} Dis-moi si tu as besoin d'un autre moyen de paiement.`,
        `Salut ${first}, j'ai bien reçu une partie du règlement du ${fmtDM(ref.date)}, merci. Il manque ${eur(ref.amount)} : tu peux regarder quand tu as un moment ?`,
      ]);
      if (ref.kind === "paiement") return isNum(ref.again) && ref.again > 0 ? pick([
        `Bonjour ${first}, je reviens vers toi pour le paiement de ${eur(ref.amount)} du ${fmtDM(ref.date)} : je ne l'ai pas encore reçu. Si c'est compliqué en ce moment, dis-le-moi, on trouve un arrangement.`,
        `Salut ${first}, le règlement du ${fmtDM(ref.date)} (${eur(ref.amount)}) est toujours en attente. Peux-tu me dire quand tu penses pouvoir le faire ? Merci !`,
      ]) : pick([
        `Bonjour ${first}, petit rappel : le paiement de ${eur(ref.amount)} du ${fmtDM(ref.date)} est toujours en attente. Dis-moi si tu as besoin d'un autre moyen de paiement.`,
        `Salut ${first}, je crois que le règlement du ${fmtDM(ref.date)} (${eur(ref.amount)}) m'a échappé. Tu peux regarder quand tu as un moment ? Merci !`,
      ]);
      if (ref.kind === "malade") return pick(sickReplies(first));
      // Arrivée (« a rejoint ton suivi ») : son mot de bienvenue est déjà le premier message de son fil ; on enchaîne.
      if (ref.kind === "arrivee") {
        const prog = programFor(world, c.id), began = startedSince(daysOf(world, c.id), isNum(ref.joinedAt) ? ref.joinedAt : 0);
        if (prog && began) return pick([
          `Salut ${first}, j'ai vu ta ${began === "premiere" ? "première " : ""}séance. Comment tu te sens après ?`,
          `Bienvenue dans ton suivi, ${first} ! Ta ${began === "premiere" ? "première " : ""}séance est déjà faite : raconte-moi comment ça s'est passé.`,
        ]);
        if (!prog) return `Bienvenue dans ton suivi, ${first} ! Je prépare ton programme et je te fais signe dès qu'il est prêt.`;
        return pick([
          `Salut ${first}, ça y est, ton suivi commence ! Fais ta première séance quand tu veux et dis-moi comment elle s'est passée.`,
          `Bienvenue dans ton suivi, ${first} ! Ton programme « ${prog.name} » t'attend. Si tu as une question avant ta première séance, écris-moi ici.`,
        ]);
      }
      if (ref.kind === "forfait") {
        const of = isNum(ref.total) && ref.total > 0 ? `ton forfait de ${plural(ref.total, "séance")}` : "ton forfait";
        const left = isNum(ref.remaining) ? Math.max(0, ref.remaining) : 0;
        const over = isNum(ref.over) ? Math.max(0, ref.over) : 0;
        if (over > 0) return pick([
          `Salut ${first}, ${of} est terminé, et ${plural(over, "séance")} de plus ${over > 1 ? "ont été décomptées" : "a été décomptée"} depuis. On en reprend un pour la suite ?`,
          `Bonjour ${first}, ${of} est bouclé depuis ${plural(over, "séance")}. Je te prépare le suivant ?`,
        ]);
        if (left <= 0) return pick([
          `Salut ${first}, ${of} est terminé. On en reprend un pour continuer sur ta lancée ?`,
          `Bonjour ${first}, ${of} est bouclé, bravo pour la régularité ! Je te prépare le suivant ?`,
        ]);
        return pick([
          `Salut ${first}, il te reste ${plural(left, "séance")} sur ${of}. On en reprend un pour la suite ?`,
          `Bonjour ${first}, ${of} arrive bientôt au bout (${plural(left, "séance restante", "séances restantes")}). Je te prépare le suivant ?`,
        ]);
      }
      // Autres sujets (absence, fin de programme, départ) : un mot neutre, jamais un rappel d'argent.
      return `Salut ${first} !`;
    }
    case "bilan": {
      const chk = arr(world.checkins).find(x => x && x.id === ref.checkinId);
      if (!chk) return `Merci pour ton bilan, ${first} !`;
      return bilanDraft(world, c, freshCheckin(world, chk, now), now, know);
    }
    default:
      return `Salut ${first} !`;
  }
}

