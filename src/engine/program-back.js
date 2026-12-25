// @ts-check
/**
 * Revenir au programme d'avant (VC-07) : un programme assigné par erreur, ou essayé puis arrêté, et le coach remet celui
 * d'avant avec ses réglages, à la semaine où il en était.
 * - Rien n'est recopié : la copie quittée est restée dans `world.programs`, avec sa date d'assignation, ses plannings d'avant et
 *   toute son histoire ; elle redevient `programId`. Les jours passés ailleurs deviennent un détour (detour.js) : comme une pause,
 *   ils ne lui comptent pas. Revenir le jour même rend exactement l'état d'avant.
 * - Le programme remplacé, si personne ne l'a commencé ni adapté, est retiré, comme un cycle prévu puis annulé. Sinon il rejoint
 *   les programmes d'avant : on peut y revenir aussi.
 * - Le cycle suivant qu'une assignation immédiate avait remplacé (`PastProgram.next`) revient avec lui ; prévu à la fin du
 *   programme, il la suit.
 * - L'élève le lit dans le fil, comme un changement de programme.
 * - Une séance avec le coach que le programme quitté avait prévue, et que personne n'a notée, attend toujours sa réponse : son jour la
 *   garde (rdv.js), et la copie qui la porte reste (V5C-01). Aucune autre question ne se pose pour ces jours-là.
 * Pur : tout vient des arguments.
 */
import { setClient } from "../lib/store.js";
import { fmtLong } from "../lib/dates.js";
import { progressOf, scheduleOf } from "./agenda.js";
import { byFrom, isDetour } from "./detour.js";
import { nextStartOf, resumePlanned } from "./pause.js";
import { progressionDecisions } from "./decisions.js";
import { arr, addMessage } from "./ops.js";
import { withCoachSince } from "./fiche.js";
import { unnotedOf, unnotedOpen } from "./presence.js";
import { askedAside, keepRdv, putRdv } from "./rdv.js";
import { at, clientOf, countsForAgenda, daysOf, gap, isKey, isNum, logDays, logsOf, programFor, programStart, rulesOf, shift, todayOf, tzOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").PastProgram} PastProgram */
/** @typedef {NonNullable<Client["nextProgram"]>} NextProgram */
/**
 * Un programme auquel le coach peut revenir. `leftOn` : jour où il a été quitté ; `week`, `weeks` : là où il reprendra (null :
 * programme sans durée) ; `over` : il était terminé ; `replaces` : ce que devient celui d'aujourd'hui ; `next` : le cycle suivant
 * qui revient avec lui ; `asked` : jours dont la séance avec le coach, prévue par un programme qui s'en va, attend encore une réponse.
 * @typedef {{ programId:string, name:string, leftOn:string, week:number|null, weeks:number|null, over:boolean, asked?:string[],
 *   replaces:{ name:string, kept:boolean }|null, next:{ name:string, startsOn:string }|null }} ProgramBefore
 */

/** Jours pendant lesquels un programme quitté se reprend d'un geste (au-delà, c'est un nouveau cycle). */
export const RETURN_DAYS = 28;
/** Entrées gardées dans `client.pastPrograms` (les plus récentes). */
export const MAX_PAST = 8;
/** Fin de programme : l'app propose elle-même un nouveau cycle (carte « Programme … : fin dans 7 jours »). */
const END_DAYS = 7;

/** Suivi arrêté (pause ou fin) ? @param {Client} c */
const isOff = c => !!c.status && c.status !== "actif";
/** @param {World} w @param {string} id */
const copyOf = (w, id) => arr(w.programs).find(p => p && p.id === id && arr(p.sessions).length > 0) || null;

/**
 * Une séance a-t-elle été commencée avec ce programme depuis son assignation ? Le jour même, celle du matin a été faite avec
 * le programme d'avant (deux copies d'un même modèle ont les mêmes séances). @param {World} w @param {Client} c @param {Program} p
 */
function begun(w, c, p) {
  const s = programStart(c, p), key = s.key, ids = new Set(arr(p.sessions).map(x => x && x.id));
  /** @param {import("../lib/types.js").SessionLog} l */
  const since = l => { const t = l.by === "coach" ? l.endedAt : l.startedAt; return s.at === null || !isNum(t) || t >= s.at; };
  return !!key && logDays(daysOf(w, c.id)).some(e => e.key >= key && logsOf(e.day).some(l => ids.has(l.sessionId) && (e.key > key || since(l))));
}
/** Y a-t-il quelque chose à retrouver dans ce programme : une séance commencée, ou une copie adaptée par le coach ? @param {World} w @param {Client} c @param {Program} p */
export const worthKeeping = (w, c, p) => (isNum(p.version) && p.version > 1) || begun(w, c, p);

/** Le cycle suivant est-il prévu à la fin de ce programme ? @param {Client} c @param {Program|null} p @param {NextProgram} nx @param {World} w @param {string} today */
function followsEnd(c, p, nx, w, today) {
  const pp = progressOf(c, p, today, daysOf(w, c.id));
  return !!pp && (isNum(nx.wait) ? nx.wait === pp.daysLeft : nx.startsOn === shift(pp.endsOn, 1));
}

/**
 * Programme quitté (K7) : ses jours suivis, de son premier à `lastDay`, et son rythme rejoignent `client.pastPrograms` (8
 * au plus). Ses détours gardent leur place, ses jours s'écrivent autour. Aucun jour suivi (assigné aujourd'hui) : rien, sauf
 * `keep` (quelque chose à retrouver) : une entrée sans jour (`to` avant `from`). `next` : le cycle prévu qui part avec lui.
 * @param {Client} c @param {Program|null} old @param {string} lastDay @param {{ keep?:boolean, next?:PastProgram["next"] }} [o] @returns {Client}
 */
export function leaveProgram(c, old, lastDay, o = {}) {
  const from = old ? programStart(c, old).key : null;
  if (!old || !from || !isKey(lastDay) || (lastDay < from && !o.keep)) return c;
  const others = arr(c.pastPrograms).filter(e => e && isKey(e.from) && isKey(e.to) && (e.programId !== old.id || e.idle));
  const aside = others.filter(e => isDetour(e, old.id) && e.from >= from && e.to >= e.from).sort(byFrom);
  const me = { programId: old.id, schedule: scheduleOf(old) };
  /** @type {PastProgram[]} */
  const mine = [];
  let x = from;
  for (const e of aside) {
    if (e.from > x) mine.push({ ...me, from: x, to: shift(e.from, -1) });
    if (e.to >= x) x = shift(e.to, 1);
  }
  if (x <= lastDay || !mine.length) mine.push({ ...me, from: x, to: lastDay });
  if (o.next) mine[mine.length - 1].next = o.next;
  return { ...c, pastPrograms: [...others.filter(e => e.to < from || aside.includes(e)), ...mine].sort(byFrom).slice(-MAX_PAST) };
}

/** Cycle suivant prévu, mis de côté avec le programme que le coach remplace tout de suite. @param {World} w @param {Client} c @param {Program} old @param {string} today @returns {PastProgram["next"]} */
export const nextAside = (w, c, old, today) => (c.nextProgram ? { ...c.nextProgram, ...(followsEnd(c, old, c.nextProgram, w, today) ? { follows: true } : {}) } : undefined);

/**
 * L'élève, revenu à ce programme (sans son cycle suivant) ; `drop` : copies retirées, jamais commencées ni adaptées ; `spans` : les jours
 * passés avec elles. @param {World} w @param {Client} c @param {Program} p @param {string} today
 * @returns {{ client:Client, drop:Set<string>, spans:{ programId:string, from:string, to:string }[] }}
 */
function resumed(w, c, p, today) {
  const cur = programFor(w, c.id), start = programStart(c, p).key, drop = new Set();
  const { nextProgram, ...rest } = c;
  const { pastPrograms, ...left } = leaveProgram(/** @type {Client} */ (rest), cur, shift(today, -1), { keep: !!cur && worthKeeping(w, c, cur) });
  if (cur && !worthKeeping(w, c, cur)) drop.add(cur.id);
  /** @type {{ programId:string, from:string, to:string }[]} */
  const spans = [], met = !!start && withCoachSince(c, start);
  const list = arr(pastPrograms).filter(e => e && (e.programId !== p.id || e.idle)).map(e => {
    if (e.aside || e.idle || !start || e.from < start || e.to < e.from) return e;
    const q = copyOf(w, e.programId);
    if (q && !worthKeeping(w, c, q)) drop.add(q.id);
    if (q && begun(w, c, q)) return { ...e, aside: true };
    if (q && met) spans.push({ programId: q.id, from: e.from, to: e.to });
    return { programId: p.id, from: e.from, to: e.to, schedule: scheduleOf(p), idle: true };
  });
  return { client: /** @type {Client} */ (list.length ? { ...left, pastPrograms: list, programId: p.id } : { ...left, programId: p.id }), drop, spans };
}

/**
 * Les séances avec le coach de ces jours-là, à garder (rdv.js). Un jour que le programme repris prévoyait aussi : la sienne, celle de
 * l'autre reste au choix. @param {World} w @param {Client} c @param {Program} p @param {ReturnType<typeof resumed>} r @param {number} now
 */
function asksOf(w, c, p, r, now) {
  if (!r.spans.length) return askedAside(w, c, now, [], new Map());
  const own = unnotedOf(setClient(w, c.id, () => r.client), r.client, now).map(u => /** @type {[string, { programId:string, sessionId:string, name:string }]} */ ([u.date, { programId: p.id, sessionId: u.sessionId, name: u.name }]));
  return askedAside(w, c, now, r.spans, new Map(own));
}

/**
 * Cycle suivant après le retour : celui que le coach a prévu depuis, sinon celui d'avant. Prévu à la fin du programme, il suit
 * celle du programme repris ; sinon il garde sa date, jamais avant demain. Suivi en pause : ses jours d'avance (`wait`).
 * @param {World} w @param {Client} was  l'élève avant @param {Client} c  l'élève revenu à `p` @param {Program} p @param {string} today @returns {NextProgram|null}
 */
function nextAfter(w, was, c, p, today) {
  const old = arr(was.pastPrograms).filter(e => e && e.programId === p.id && e.next).pop();
  const nx = was.nextProgram || (old && old.next);
  if (!nx || !isKey(nx.startsOn) || !copyOf(w, nx.programId)) return null;
  const follows = was.nextProgram ? followsEnd(was, programFor(w, c.id), was.nextProgram, w, today) : !!(old && old.next && old.next.follows);
  const pp = follows ? progressOf(c, p, today, daysOf(w, c.id)) : null, tomorrow = shift(today, 1);
  const startsOn = pp ? (pp.over ? tomorrow : shift(pp.endsOn, 1)) : nx.startsOn > today ? nx.startsOn : tomorrow;
  const wait = !isOff(c) ? null : pp ? pp.daysLeft : isNum(nx.wait) ? nx.wait : Math.max(0, gap(resumePlanned(c, today) || tomorrow, startsOn));
  return { programId: nx.programId, startsOn, ...(wait !== null ? { wait } : {}) };
}

/**
 * Programmes auxquels le coach peut revenir, du dernier quitté au plus ancien, deux au plus : quittés depuis moins de quatre
 * semaines, avec quelque chose à retrouver (`worthKeeping`). Terminé, ou dans ses sept derniers jours : seulement tant que le
 * suivant n'est pas commencé (le changement était attendu).
 * @param {World} w @param {string} clientId @param {number} now @returns {ProgramBefore[]}
 */
export function programsBefore(w, clientId, now) {
  const c = clientOf(w, clientId);
  if (!c || !isNum(now) || c.status === "termine" || !Array.isArray(c.pastPrograms) || !c.pastPrograms.length) return [];
  const today = todayOf(c, now), cur = programFor(w, c.id);
  let since = !!cur && begun(w, c, cur); // un programme quitté après lui, ou celui d'aujourd'hui, a été commencé
  /** @type {ProgramBefore[]} */
  const out = [], seen = new Set([c.programId, c.nextProgram && c.nextProgram.programId]);
  for (const e of c.pastPrograms.filter(x => x && isKey(x.from) && isKey(x.to)).sort((x, y) => (x.to < y.to ? 1 : x.to > y.to ? -1 : 0))) {
    if (seen.has(e.programId)) continue;
    seen.add(e.programId);
    const p = copyOf(w, e.programId), leftOn = shift(e.to, 1), next = since;
    if (gap(leftOn, today) > RETURN_DAYS) break;
    if (!p) continue;
    since = since || begun(w, c, p);
    if (!worthKeeping(w, c, p)) continue;
    const r = resumed(w, c, p, today), { client, drop } = r, pp = progressOf(client, p, today, daysOf(w, c.id));
    if (next && pp && (pp.over || pp.daysLeft <= END_DAYS)) continue;
    const nx = nextAfter(w, c, client, p, today), np = nx && copyOf(w, nx.programId);
    if (np) drop.delete(np.id);
    const asks = asksOf(w, c, p, r, now), open = asks.size ? unnotedOpen(w, c, now).filter(u => asks.has(u.date)).map(u => u.date) : [];
    out.push({ programId: p.id, name: p.name, leftOn, week: pp ? pp.week : null, weeks: pp ? pp.weeks : null, over: !!pp && pp.over, ...(open.length ? { asked: open } : {}),
      replaces: cur ? { name: cur.name, kept: !drop.has(cur.id) } : null, next: nx && np ? { name: np.name, startsOn: nextStartOf({ ...client, nextProgram: nx }, today) || "" } : null });
  }
  return out.slice(0, 2);
}

/**
 * Après un changement (`w` : le monde d'après), le programme quitté se reprend-il pendant quatre semaines ? Terminé, ou dans ses
 * sept derniers jours, il ne se reprend que jusqu'à la première séance du suivant : on ne le promet pas.
 * @param {World} w @param {string} clientId @param {string} programId  celui qui vient d'être quitté @param {number} now
 */
export function canComeBack(w, clientId, programId, now) {
  const c = clientOf(w, clientId), p = copyOf(w, programId);
  if (!c || !p || !programsBefore(w, clientId, now).some(x => x.programId === programId)) return false;
  const today = todayOf(c, now), pp = progressOf(resumed(w, c, p, today).client, p, today, daysOf(w, c.id));
  return !pp || (!pp.over && pp.daysLeft > END_DAYS);
}

/**
 * Revient à un programme d'avant (`programsBefore`) : `{ clientId, programId }`. Même monde s'il ne s'y trouve pas.
 * @param {World} w @param {any} a @param {number} now @param {(p: Program) => string} rythme  « 3 séances par semaine » @returns {World}
 */
export function takeProgramBack(w, a, now, rythme) {
  const c = typeof a.clientId === "string" ? clientOf(w, a.clientId) : null;
  const to = c && programsBefore(w, c.id, now).find(x => x.programId === a.programId), p = to && copyOf(w, to.programId);
  if (!c || !to || !p) return w;
  const today = todayOf(c, now), r = resumed(w, c, p, today), { client, drop } = r, nx = nextAfter(w, c, client, p, today), asks = asksOf(w, c, p, r, now);
  // Un cycle prévu depuis prend la place de celui d'avant : la copie de celui-ci, jamais commencée, s'en va.
  for (const e of arr(c.pastPrograms)) if (e && e.programId === p.id && e.next) drop.add(e.next.programId);
  if (nx) drop.delete(nx.programId); // « Démarrer maintenant » par erreur : il redevient le cycle suivant
  const day = nx ? at(nx.startsOn, 4, 0, tzOf(c)) : 0;
  // Les séances pas notées des jours passés ailleurs, et celle d'aujourd'hui, restent à dire (V5C-01).
  const kept = r.spans.length ? { ...client, pastPrograms: arr(client.pastPrograms).map(e => (e.idle && r.spans.some(s => s.from === e.from) ? { ...e, rdv: true } : e)) } : client;
  let n = setClient(w, c.id, () => (nx ? { ...kept, nextProgram: nx } : kept));
  for (const [date, rdv] of asks) n = putRdv(n, c.id, date, rdv);
  n = keepRdv(w, n, c.id, now);
  for (const d of Object.values(daysOf(n, c.id))) if (d && d.rdv) { drop.delete(d.rdv.programId); if (d.rdv.or) drop.delete(d.rdv.or); }
  n = { ...n, programs: n.programs.filter(x => !(x && drop.has(x.id))).map(x => (nx && x && x.id === nx.programId && x.assignedAt !== day ? { ...x, assignedAt: day } : x)) };
  n = raisesBack(n, c.id, p, now);
  const week = to.over || !to.week ? "" : `, là où tu en étais (semaine ${to.week} sur ${to.weeks})`;
  const then = to.next && to.next.startsOn ? ` Le programme suivant, ${to.next.name}, commencera le ${fmtLong(to.next.startsOn)}.` : "";
  return addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement",
    text: `${w.coach ? `${w.coach.firstName || "Ton coach"} te remet ton programme d'avant` : "Ton programme d'avant est de retour"} : ${p.name} (${rythme(p)}). Tu le reprends à ta prochaine séance${week}.${then}`, change: { program: p.id, at: now, given: true } }, now);
}

/**
 * « Avec mon accord » : les hausses qui attendaient une réponse étaient parties avec le programme (`pruneRaises`) ; le dernier
 * passage de chacune de ses séances les repropose. @param {World} w @param {string} clientId @param {Program} p @param {number} now
 */
function raisesBack(w, clientId, p, now) {
  if (rulesOf(w, clientId).autoProgression) return w;
  let n = w;
  for (const s of arr(p.sessions)) {
    // `logDays` : du plus récent au plus ancien.
    for (const e of logDays(daysOf(w, clientId))) {
      const l = logsOf(e.day).filter(x => x.sessionId === s.id && countsForAgenda(x)).pop();
      if (!l) continue;
      n = progressionDecisions(n, clientId, e.key, l.id, now);
      break;
    }
  }
  return n;
}
