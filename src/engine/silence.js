// @ts-check
/**
 * L'élève décroche-t-il ? UNE règle (C13), lue par la carte « Décrochage » de la file, la liste des élèves, la fiche et
 * « Tout roule » : ils ne peuvent plus se contredire.
 * - Jours fixes : trois jours sans rien noter et une séance prévue pas faite, ou deux séances d'affilée pas faites.
 * - Rythme libre : l'élève choisit ses jours, rien n'est manqué au jour le jour. On ne s'inquiète que si la semaine est en
 *   danger (`freeBase` jours sans séance, comptés après la semaine quand elle est complète) ET si c'est plus long que
 *   d'habitude pour cet élève (deux séances le lundi et le jeudi, ou le samedi et le dimanche : deux rythmes sains).
 * - Jamais : en présentiel (le coach voit l'élève), malade ces trois derniers jours, arrivé depuis moins de trois jours,
 *   en pause. Après une pause, le silence se compte depuis la reprise ; après un passage à distance ou en hybride, depuis
 *   ce jour-là (`aloneSince`, fiche.js) : avant, c'est le coach qui notait.
 * - Jamais pour un élève dont l'app est sur un autre téléphone (`studentAway`) : en V1, ce qu'il note n'arrive pas ici.
 * - Jamais non plus tant qu'un signe grave ou une douleur forte attend le coach (VE-01) : la carte Sécurité passe avant,
 *   aucune relance type. Une fois vue, ce contact laisse une semaine avant la carte (une seule : une douleur vue tous les
 *   quinze jours ne cache pas un élève qui ne s'entraîne plus).
 * - La cause est stable : `id` vient de la dernière séance faite (sinon l'arrivée, ou la reprise). Une pesée notée entre
 *   deux ne refait pas une carte le lendemain ; une séance refaite efface tout.
 * - Les nombres sont les vrais, sans plafond (C07) : jours de silence, jours sans séance, séances pas faites.
 */
import { plural, joinFr } from "../lib/format.js";
import { agenda, moveAt } from "./agenda.js";
import { lastEntryAt, plannedIn } from "./metrics.js";
import { resumedOn } from "./pause.js";
import { studentAway } from "./reach.js";
import { aloneSince, aloneWords } from "./fiche.js";
import { rulesOf, daysOf, programFor, programStart, todayOf, tzOf, dn, kn, gap, shift, mondayDn, logsOf, logDays, hasCounted, countsForAgenda, inPersonOn, isNum, isKey, dayKeyOf, dayWord, awaitingInvite, endDot, at, answersStudent, written } from "./util.js";
import { jourTxt } from "./words.js";
import { arr } from "./ops.js";
import { followOf, gesturesOf, gestureWords } from "./follow.js";
import { clearanceWait } from "./alerts.js";
import { careSessions } from "./care-plan.js";
import { activeAlerts, alertCardId, alertUnseen } from "./subjects.js";
import { severeDays, severeUnseen } from "./pains.js";
import { wroteUnwell } from "./said.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Message} Message */
/** @typedef {import("../lib/types.js").Follow} Follow */
/** @typedef {import("../lib/types.js").Gesture} Gesture */
/**
 * `quiet` : plus rien de noté depuis `days` jours (`from`) ; sinon l'élève donne des nouvelles, mais ne s'entraîne plus.
 * `missed` : séances prévues et pas faites (jours, dans l'ordre) ; `waiting` : celles d'entre elles que la fiche dit
 * « Avant la 1re séance » (son programme n'a pas encore commencé) ; `noSession` : jours sans séance ; `since` : depuis quand, en mots (« le
 * 1er janv. », « la reprise »). `last` : sa dernière nouvelle (`lastActivityAt`). `care` : un signe grave ou une douleur forte depuis sa dernière séance, signalés ou écrits (« la
 * tête qui tourne », said.js), ou des séances que l'app garde douces ou adaptées (avis d'un médecin attendu, grossesse que le coach
 * connaît, E5-05) : on prend des nouvelles, on ne relance pas. `resumed` : compté depuis la reprise ; `moved` : depuis « le passage à distance », sinon "".
 * @typedef {{ id:string, quiet:boolean, days:number, from:string, resumed:boolean, moved:string, last:number|null, lastDay:string|null,
 *   missed:string[], waiting:string[], noSession:number, since:string, free:number, care:boolean, at:number, follow:Follow }} Silence
 */

/** Jours sans rien noter à partir desquels on parle de silence (jours fixes). */
const QUIET_DAYS = 3;
/** Rythme libre, élève qui donne des nouvelles : jours sans séance à partir desquels on le dit. */
const FREE_LONG = 10;
/** Rythme libre : semaines relues pour connaître les habitudes, et écart au-delà duquel ce n'est plus une habitude. */
const HABIT_DAYS = 42, HABIT_GAP = 10;

/** @param {string} a @param {string|null|undefined} b */
const later = (a, b) => (b && b > a ? b : a);


/**
 * Dernière nouvelle de l'élève dans une journée, 0 si rien : une saisie, une réponse (« Tu vas mieux ? », « Comment ça va depuis ? »,
 * l'examen), une photo, une séance déplacée, ou la séance que le coach a notée pour lui. « Je suis malade », une habitude, le cycle n'ont
 * pas d'heure : la journée compte, à midi. @param {Day|undefined} day @param {string} key @param {string} tz
 */
function activityOf(day, key, tz) {
  if (!day) return 0;
  const r = day.readiness, out = day.moveOut;
  const t = Math.max(0, ...[lastEntryAt(day), r && r.afterSickAt, r && r.afterAlertAt, out && out.by === "eleve" && out.at, ...arr(r && r.exams).map(x => x && x.at), ...arr(day.photos).map(x => x && x.at),
    ...logsOf(day).map(l => l.by === "coach" && countsForAgenda(l) && (l.endedAt || l.startedAt))].filter(isNum));
  return t || (day.sick || day.cycle || (day.habits && Object.keys(day.habits).length) ? at(key, 12, 0, tz) : 0);
}
/** Jours regardés un par un avant de lire tout le journal (un élève actif a noté quelque chose cette semaine). */
const RECENT = 14;

/**
 * Dernière nouvelle d'un élève, tout ce que son coach reçoit de lui (RC1-04) : ses saisies, ses messages, ses bilans, ses réponses au
 * questionnaire santé, le feu vert qu'il déclare, et les séances que le coach a notées pour lui (elles restent les siennes s'il passe
 * ensuite à distance). Tout le journal est lu : jamais « aucune saisie » après seize séances.
 * @param {World} world @param {Client} c @param {number} now @returns {number|null}
 */
export function lastActivityAt(world, c, now) {
  const days = daysOf(world, c.id), today = todayOf(c, now), t = dn(today), tz = tzOf(c), h = c.health;
  let last = 0;
  for (let d = t; d > t - RECENT && !last; d--) last = activityOf(days[kn(d)], kn(d), tz);
  if (!last) {
    let k0 = "";
    for (const k in days) if (k > k0 && k <= today && isKey(k)) { const x = activityOf(days[k], k, tz); if (x) { k0 = k; last = x; } }
  }
  last = Math.min(last, now);
  const up = (/** @type {unknown} */ x) => { if (isNum(x) && x <= now && x > last) last = x; };
  for (const m of arr(world.messages)) if (m && m.clientId === c.id && m.from === "eleve") up(m.at);
  for (const k of arr(world.checkins)) if (k && k.clientId === c.id && k.answers) up(k.submittedAt);
  if (h && isKey(h.date) && h.date <= today) up(Math.min(now, at(h.date, 12, 0, tz)));
  for (const go of [h && h.cleared, h && h.cleared && h.cleared.before]) if (go && go.by === "eleve") up(go.at);
  return last > 0 ? last : null;
}

/** Dernier jour avec une séance qui compte, aujourd'hui compris. @param {Record<string, Day>} days @param {string} today */
function lastTrained(days, today) {
  const e = logDays(days).find(x => x.key <= today && hasCounted(x.day));
  return e ? e.key : null;
}

/** Rythme libre : jours sans séance qui mettent la semaine en danger (2 séances par semaine : 5 jours). @param {number} per */
const freeBase = per => Math.max(4, Math.ceil(7 / per) + 1);

/**
 * Écart habituel le plus long entre deux séances, sur les six semaines d'avant `trained` : le deuxième plus long (une
 * exception ne fait pas une habitude). 0 : pas assez de recul. @param {Record<string, Day>} days @param {string} trained
 */
function usualGap(days, trained) {
  const t = dn(trained);
  const list = logDays(days).filter(e => e.d <= t && e.d >= t - HABIT_DAYS && hasCounted(e.day)).map(e => e.d);
  const gaps = list.slice(1).map((d, i) => list[i] - d).filter(g => g <= HABIT_GAP).sort((a, b) => b - a);
  return gaps.length >= 3 ? gaps[1] : 0;
}

/**
 * Rythme libre : faut-il relancer ? (voir l'en-tête) @param {Record<string, Day>} days @param {string} today
 * @param {number} per séances par semaine @param {string} anchor dernière séance, sinon arrivée ou reprise
 * @param {string|null} trained dernière séance faite @param {number} silent jours sans rien noter
 */
function freeWorry(days, today, per, anchor, trained, silent) {
  let from = anchor;
  if (trained && trained === anchor) {
    // Semaine complète : le reste de la semaine est à l'élève, on ne compte qu'à partir du dimanche.
    const mon = mondayDn(dn(trained));
    let done = 0;
    for (let d = mon; d < mon + 7; d++) if (hasCounted(days[kn(d)])) done++;
    if (done >= per) from = kn(mon + 6);
    if (gap(trained, today) <= usualGap(days, trained)) return false;
  }
  return gap(from, today) >= freeBase(per) && (silent >= freeBase(per) || gap(anchor, today) >= FREE_LONG);
}

/**
 * Messages du coach écrits à un élève déjà silencieux (depuis le fil de sa fiche, sans passer par la carte) : ils valent
 * une relance, la carte le sait. @param {World} world @param {Client} c @param {string} anchor @param {number} now
 */
function reachedOut(world, c, anchor, now) {
  const tz = tzOf(c);
  /** @type {import("../lib/types.js").Gesture[]} */
  const out = [];
  for (const m of arr(world.messages)) {
    // Un mot envoyé à plusieurs compte aussi (RC-15) : l'élève l'a reçu dans son fil, on ne redemande pas de lui écrire.
    if (!m || m.clientId !== c.id || !(answersStudent(m) || (m.from === "coach" && m.broadcast)) || !written(m.at, now)) continue;
    const day = dayKeyOf(m.at, tz);
    if (gap(anchor, day) < QUIET_DAYS) continue;
    const last = lastActivityAt(world, c, m.at - 1);
    if (!last || gap(dayKeyOf(last, tz), day) >= QUIET_DAYS) out.push({ at: m.at, how: "message" });
  }
  return out;
}

/**
 * Ce que le coach a déjà fait d'un signe grave ou d'une douleur de l'élève depuis sa dernière séance (« Vu avec Nadia »,
 * réponse) : ils se sont parlé, on ne propose pas une relance type le lendemain.
 * @param {World} world @param {Client} c @param {string} anchor @returns {Gesture[]}
 */
function safetyContacts(world, c, anchor) {
  const cards = world.cards || {}, tz = tzOf(c);
  const ids = activeAlerts(daysOf(world, c.id)).filter(x => x.date >= anchor).map(x => alertCardId(x.alert));
  for (const id in cards) if (id.startsWith(`c-sec-pain-${c.id}-`)) ids.push(id);
  return ids.flatMap(id => gesturesOf(cards[id])).filter(g => dayKeyOf(g.at, tz) >= anchor);
}

/**
 * Séances prévues et pas faites, du lendemain de `from` à hier, dans l'ordre : le vrai compte, sans limite de temps
 * (`plannedIn`, comme les bilans : programmes d'avant, pauses, jours malades et déplacements compris). Sans celles en
 * présentiel (carte à part, presence.js), ni les jours où l'app a elle-même dit « pas de séance » (signe grave, douleur
 * forte). @param {Client} c @param {Program} program @param {Record<string, Day>} days @param {string} from @param {string} today
 */
function missedSince(c, program, days, from, today) {
  const a = shift(from, 1), b = shift(today, -1);
  if (b < a) return [];
  // Depuis le lundi : une séance faite plus tôt dans la semaine peut avoir pris la place d'un jour d'après (C15).
  const list = plannedIn(c, program, days, kn(mondayDn(dn(a))), b, today).missed.filter(d => d >= a);
  if (!list.length) return [];
  const rest = new Set([...activeAlerts(days).map(x => x.date), ...severeDays(days)]);
  return list.filter(d => { const m = moveAt(days, d, today); return !rest.has(d) && !inPersonOn(c, d, m && m.kind === "in" ? m.from : null); });
}

/**
 * Décrochage d'un élève, ou null (tout va bien, ou rien à dire). Voir la règle en tête du fichier.
 * @param {World} world @param {Client|null|undefined} c @param {number} now @returns {Silence|null}
 */
export function silenceOf(world, c, now) {
  if (!c || (c.status && c.status !== "actif") || c.format === "presentiel" || studentAway(world, c)) return null;
  const days = daysOf(world, c.id);
  const program = programFor(world, c.id);
  if (!program || awaitingInvite(c, days)) return null;
  const today = todayOf(c, now), tz = tzOf(c);
  // Invitation ouverte un autre jour que l'envoi : le silence se compte depuis l'arrivée, jamais depuis l'invitation.
  const arrived = later(isKey(c.since) ? c.since : "", c.invite && isNum(c.invite.joinedAt) ? dayKeyOf(c.invite.joinedAt, tz) : "");
  if (!arrived || gap(arrived, today) < QUIET_DAYS) return null;
  if ([0, 1, 2].some(i => { const d = days[shift(today, -i)]; return !!(d && d.sick); })) return null;
  const last = lastActivityAt(world, c, now);
  const lastDay = last ? dayKeyOf(last, tz) : null;
  const back = resumedOn(c, today), alone = aloneSince(c), start0 = later(later(arrived, back), alone);
  const from = later(start0, lastDay);
  const resumed = !!back && back === from && back !== lastDay;
  const moved = !resumed && alone && alone === from && alone !== lastDay ? aloneWords(c) : "";
  const silent = gap(from, today);
  const trained = lastTrained(days, today);
  const anchor = later(start0, trained);
  const ag = agenda(c, program, days, rulesOf(world, c.id), now, { decisions: world.decisions });
  const free = ag.schedule.mode === "souple" ? ag.schedule.perWeek || 3 : 0;
  // Depuis sa dernière séance, et parmi elles depuis sa dernière saisie.
  const run = free ? [] : missedSince(c, program, days, anchor, today);
  const missed = run.filter(d => d > from);
  const quiet = free ? silent >= freeBase(free) : silent >= QUIET_DAYS && missed.length >= 1;
  if (!(free ? freeWorry(days, today, free, anchor, trained, silent) : quiet || run.length >= 2)) return null;
  if (alertUnseen(world, c, now) || severeUnseen(world, c, now)) return null;
  const list = quiet ? missed : run;
  // Programme pas encore commencé : les mêmes jours que la fiche (« Avant la 1re séance », agenda.js), et ceux d'avant sa
  // fenêtre si rien n'y a été fait non plus.
  const before = new Set(ag.days.filter(d => d.before).map(d => d.date)), first = ag.days.length ? ag.days[0].date : today;
  const start = programStart(c, program).key;
  const waiting = list.filter(d => (d >= first ? before.has(d) : !!start && d >= start && (!trained || trained < start)));
  const id = `c-dec-${c.id}-${anchor}`;
  // Carte d'avant (identifiant tiré de la dernière saisie) : la relance déjà envoyée compte.
  const legacy = lastDay && lastDay !== anchor && world.cards ? gesturesOf(world.cards[`c-dec-${c.id}-${lastDay}`], "relancer") : [];
  return {
    id, quiet, days: silent, from, resumed, moved, last, lastDay, missed: list, waiting, noSession: gap(anchor, today), free,
    since: anchor === trained ? dayWord(trained, today) : anchor === back ? "la reprise" : anchor === alone ? aloneWords(c) : "son arrivée",
    care: activeAlerts(days).some(x => x.date >= anchor) || severeDays(days).some(d => d >= anchor) || !!clearanceWait(c, days) || !!careSessions(c) || wroteUnwell(world, c, anchor, now),
    at: quiet ? last || at(from, 20, 0, tz) : at(list.length ? list[list.length - 1] : anchor, 20, 0, tz),
    follow: followOf(world, id, { legacy: "relancer", others: [...legacy, ...reachedOut(world, c, anchor, now)], contacts: safetyContacts(world, c, anchor) }),
  };
}

/** Rien de son programme n'a encore été fait ? @param {Silence} s */
const notStarted = s => s.missed.length > 0 && s.waiting.length === s.missed.length;

/**
 * Le décrochage en une phrase, la même sur la carte, dans la liste et sur la fiche (sans point final) : « Tom n'a rien noté
 * depuis 11 jours » quand plus rien n'arrive ; sinon ce qui manque vraiment, « Julie : pas de séance depuis le 1er janv. » (le nombre de
 * séances est dans le pourquoi). @param {Silence} s @param {string} first
 */
export function silenceTitle(s, first) {
  if (s.quiet) return s.resumed || s.moved ? `${first} n'a rien noté depuis ${s.moved || "la reprise"}, il y a ${s.days} jours` : `${first} n'a rien noté depuis ${s.days} jours`;
  if (notStarted(s)) return `${first} n'a pas encore commencé son programme`;
  return `${first} : pas de séance depuis ${s.since}`;
}

/** Ce que le coach a déjà fait pour ce silence, en mots (« Relance envoyée mardi », « Vu avec Nadia lundi ») ; "" si rien.
 * @param {World} world @param {Silence} s @param {string} first @param {number} now */
export const silenceDone = (world, s, first, now) => gestureWords(world, s.follow, now, "relance", `Vu avec ${first}`);

/**
 * Le pourquoi : ce que le coach a déjà fait d'abord, puis la dernière saisie et ce qui était prévu. Programme pas encore commencé (nouveau
 * cycle, ou élève qui n'a rien fait) : on dit ça, comme la fiche ; rien n'est « manqué ».
 * @param {World} world @param {Silence} s @param {string} first @param {string} today @param {number} now
 */
export function silenceWhy(world, s, first, today, now) {
  const day = (/** @type {string} */ k) => jourTxt(k, today);
  const missed = s.missed.filter(d => !s.waiting.includes(d)), n = missed.length, w = s.waiting.length;
  const done = silenceDone(world, s, first, now);
  return [
    done ? `${done}, ${s.quiet ? "toujours rien" : "toujours pas de séance"}.` : "",
    s.last && s.lastDay ? endDot(`Dernière saisie ${dayWord(s.lastDay, today)}${s.resumed ? `, avant la pause ; suivi repris ${day(s.from)}` : s.moved ? ", avant ce changement" : ""}`) : "Aucune saisie pour l'instant.",
    n > 3 ? endDot(`${n} séances manquées, les dernières ${joinFr(missed.slice(-3).map(day))}`)
      : n ? endDot(`${n > 1 ? "Séances manquées" : "Séance manquée"} : ${joinFr(missed.map(day))}`) : "",
    w ? endDot(`${!s.quiet && notStarted(s) ? "" : `Son ${n ? "nouveau " : ""}programme n'est pas encore commencé : `}${w > 1 ? `${w} séances prévues depuis ${day(s.waiting[0])}` : `1re séance prévue ${day(s.waiting[0])}`}`) : "",
    s.free ? `Rythme libre : ${plural(s.free, "séance")} par semaine, quand ça l'arrange.` : "",
  ].filter(Boolean).join(" ");
}
