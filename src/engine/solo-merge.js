// @ts-check
/**
 * Deux historiques d'une même personne réunis (E5-04) : ce qu'elle a noté sans coach, puis ce qu'elle a noté pendant un suivi. Avant,
 * « Arrêter mon suivi » posait le suivi à la place de l'espace solo : ce qui y était disparaissait.
 * - Le profil, le programme et les réglages sont ceux du suivi, les plus récents. Un fait que le suivi ne connaît pas (taille, année
 *   de naissance, matériel, cycle, max notés) vient de l'espace d'avant.
 * - Chaque jour garde ce que les deux ont noté. Une entrée déjà copiée à un premier arrêt ne compte qu'une fois (son identifiant) ;
 *   une pesée et une forme par jour : la dernière notée.
 * - Le programme d'avant rejoint `pastPrograms` : ses jours se jugent avec son rythme, et on peut y revenir (program-back.js). Un
 *   suivi sans programme : c'est lui qui reprend.
 * Pur : tout vient des arguments.
 */
import { byFrom } from "./detour.js";
import { checkinId } from "./checkin.js";
import { arr } from "./ops.js";
import { breaksOf, MAX_BREAKS } from "./pause.js";
import { leaveProgram, MAX_PAST } from "./program-back.js";
import { scheduleOf } from "./agenda.js";
import { at, countsForAgenda, hasCounted, isKey, isNum, logDays, logsOf, programStart, shift, todayOf, tzOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").PastProgram} PastProgram */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Readiness} Readiness */

/** L'élève d'un espace solo. @param {World|null|undefined} w @returns {Client|null} */
const meOf = w => { const l = arr(w && w.clients); return l.find(c => c && w && w.me && c.id === w.me.clientId) || l[0] || null; };
/** @param {World|null|undefined} w @param {string} id @returns {Program|null} */
const programOf = (w, id) => arr(w && w.programs).find(p => p && p.id === id && arr(p.sessions).length > 0) || null;

/**
 * Deux listes d'entrées, sans doublon : à identifiant égal, celle de `b`. Dans l'ordre des heures.
 * @template {{ id: string }} T @param {T[]|undefined} a @param {T[]|undefined} b @param {(x: T) => unknown} when @returns {T[]}
 */
function both(a, b, when) {
  const mine = arr(b).filter(Boolean), ids = new Set(mine.map(x => x.id));
  const n = (/** @type {T} */ x) => { const v = when(x); return isNum(v) ? v : 0; };
  return [...arr(a).filter(x => x && !ids.has(x.id)), ...mine].sort((x, y) => n(x) - n(y));
}
/** La dernière notée des deux. @template {{ at?: number }} T @param {T|undefined} a @param {T|undefined} b @returns {T|undefined} */
const last = (a, b) => (!a || !b ? b || a : (a.at || 0) > (b.at || 0) ? a : b);

/** Une seule forme par jour : la dernière, complétée par ce que la première seule disait (nuit, énergie, douleur). @param {Readiness} a @param {Readiness} b @returns {Readiness} */
function oneForm(a, b) {
  const end = /** @type {Readiness} */ (last(a, b)), first = end === a ? b : a;
  /** @type {any} */
  const f = { ...end };
  for (const k of ["sleepH", "sleep", "energy"]) if (f[k] === undefined && /** @type {any} */ (first)[k] !== undefined) f[k] = /** @type {any} */ (first)[k];
  if (f.pain === undefined && first.pain !== undefined) { f.pain = first.pain; if (first.pains) f.pains = first.pains; }
  return f;
}

/** Un jour noté des deux côtés. @param {Day} a avant @param {Day} b le suivi @returns {Day} */
function oneDay(a, b) {
  /** @type {any} */
  const d = { ...a, ...b, sessions: both(logsOf(a), logsOf(b), l => l.startedAt) };
  for (const k of /** @type {("meals"|"photos"|"free"|"alerts")[]} */ (["meals", "photos", "free", "alerts"])) {
    if (a[k] || b[k]) d[k] = both(/** @type {any} */ (a)[k], /** @type {any} */ (b)[k], (/** @type {any} */ x) => x.at);
  }
  if (a.weight || b.weight) d.weight = last(a.weight, b.weight);
  if (a.measures && b.measures) { d.measures = { ...a.measures }; for (const [k, v] of Object.entries(b.measures)) d.measures[k] = last(/** @type {any} */ (a.measures)[k], v); }
  if (a.readiness && b.readiness) d.readiness = oneForm(a.readiness, b.readiness);
  if (a.habits && b.habits) { d.habits = { ...a.habits }; for (const [k, v] of Object.entries(b.habits)) d.habits[k] = v || !!a.habits[k]; }
  if (a.sick || b.sick) d.sick = true;
  for (const k of /** @type {("steps"|"backAt")[]} */ (["steps", "backAt"])) if (isNum(a[k]) || isNum(b[k])) d[k] = Math.max(a[k] || 0, b[k] || 0);
  return d;
}

/** Périodes sans suivi des deux, sans se chevaucher (`progressOf` additionne leurs jours). @param {{from:string, to:string}[]} list */
function spans(list) {
  /** @type {{from:string, to:string}[]} */
  const out = [];
  for (const b of list.slice().sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0))) {
    const p = out[out.length - 1];
    if (p && b.from <= p.to) { if (b.to > p.to) p.to = b.to; } else out.push({ from: b.from, to: b.to });
  }
  return out.slice(-MAX_BREAKS);
}

/**
 * Programmes d'avant, une fois les deux réunis. @param {World} before @param {Client} o l'élève d'avant @param {Client} n l'élève du suivi
 * @param {Program|null} old le programme d'avant @param {Program|null} cur celui du suivi @returns {PastProgram[]}
 */
function pastOf(before, o, n, old, cur) {
  let list = arr(o.pastPrograms).filter(e => e && isKey(e.from) && isKey(e.to));
  if (old && cur && old.id !== cur.id) {
    const start = programStart(n, cur).key, from = programStart(o, old).key;
    if (start && from && from < start) list = arr(leaveProgram(o, old, shift(start, -1)).pastPrograms);
    else if (from) {
      // Commencé en solo après un premier arrêt, puis le suivi a repris : un détour, jusqu'à sa dernière séance (detour.js).
      const ids = new Set(old.sessions.map(s => s.id));
      const done = logDays(before.days[o.id]).find(e => e.key >= from && logsOf(e.day).some(l => ids.has(l.sessionId) && countsForAgenda(l)));
      if (done) list = [...list, { programId: old.id, from, to: done.key, schedule: scheduleOf(old), aside: true }];
    }
  }
  const seen = new Set(), all = [...arr(n.pastPrograms), ...list].filter(e => {
    const k = `${e.programId}|${e.from}|${e.to}`;
    return !seen.has(k) && !!seen.add(k) && !(cur && e.programId === cur.id && !e.idle);
  });
  return all.sort(byFrom).slice(-MAX_PAST);
}

/**
 * L'espace solo d'avant et celui qui sort du suivi (`soloWorldFrom`), réunis. Rien à réunir : celui du suivi, tel quel.
 * @param {World|null|undefined} before @param {World} after @param {number} now @returns {World}
 */
export function joinSolo(before, after, now) {
  const o = meOf(before), n = meOf(after);
  if (!before || !o || !n) return after;
  const old = programOf(before, o.programId), cur = programOf(after, n.programId), today = todayOf(n, now);
  // Le premier jour des deux. Le programme du suivi garde le sien : sans date d'assignation (vieille copie), l'arrivée chez le coach.
  const since = isKey(o.since) && (!isKey(n.since) || o.since < n.since) ? o.since : n.since;
  const kept = cur && !isNum(cur.assignedAt) && since !== n.since ? { ...cur, assignedAt: at(n.since, 4, 0, tzOf(n)) } : cur;
  /** @type {any} */
  const me = { ...n, since };
  for (const k of ["birthYear", "heightCm", "equipment", "phone", "hideWeight"]) if (me[k] === undefined && /** @type {any} */ (o)[k] !== undefined) me[k] = /** @type {any} */ (o)[k];
  if ((!n.sex || n.sex === "X") && o.sex) me.sex = o.sex;
  if (!(n.cycle && n.cycle.enabled) && o.cycle && o.cycle.enabled) me.cycle = o.cycle;
  if (o.maxes) me.maxes = { ...o.maxes, ...(n.maxes || {}) };
  if (Array.isArray(o.tzBefore)) me.tzBefore = [...new Map([...o.tzBefore, ...arr(n.tzBefore)].map(z => [`${z.to}`, z])).values()].sort((x, y) => x.to - y.to);
  const past = pastOf(before, o, n, old, cur);
  if (past.length) me.pastPrograms = past; else delete me.pastPrograms;
  const off = [...breaksOf(o), ...breaksOf(n)];
  if (!cur && old) {
    // Le coach n'avait pas encore donné de programme : celui d'avant reprend, les jours chez le coach n'y sont ni prévus ni manqués.
    me.programId = old.id;
    if (isKey(n.since) && n.since < today) off.push({ from: n.since, to: today });
  }
  if (off.length) me.breaks = spans(off);

  /** @type {Record<string, Day>} */
  const days = { ...(before.days[o.id] || {}) };
  for (const [k, d] of Object.entries(after.days[n.id] || {})) days[k] = days[k] ? oneDay(days[k], d) : d;
  const mine = (/** @type {any} */ x) => ({ ...x, clientId: n.id });
  const decisions = both(arr(before.decisions).filter(d => d && d.clientId === o.id && d.status !== "proposee").map(mine), after.decisions, d => d.at);
  const known = new Set(decisions.map(d => d.id));
  const checkins = both(arr(before.checkins).filter(k => k && k.clientId === o.id)
    .map(k => ({ ...mine(k), id: checkinId(n.id, k.week), proposals: arr(k.proposals).filter(id => known.has(id)) })), after.checkins, k => k.submittedAt);
  const ids = new Set(after.programs.map(p => p.id));
  const programs = [...arr(before.programs).filter(p => p && !ids.has(p.id)).map(p => (p.clientId === o.id ? mine(p) : p)), ...after.programs.map(p => (p === cur && kept ? kept : p))];
  const chat = both(before.assistant && before.assistant[o.id], after.assistant && after.assistant[n.id], t => t.at);
  /** @type {World} */
  const out = { ...after, createdAt: before.createdAt || after.createdAt, clients: [me], programs, days: { [n.id]: days }, decisions, checkins,
    messages: both(arr(before.messages).filter(m => m && m.clientId === o.id).map(mine), after.messages, m => m.at), me: { clientId: n.id } };
  if (chat.length) out.assistant = { [n.id]: chat };
  return out;
}

/** Séances qui comptent dans l'historique d'un espace solo (ce qui serait perdu, ou réuni). @param {World|null|undefined} w */
export function soloSessions(w) {
  const me = meOf(w), days = (me && w && w.days && w.days[me.id]) || {};
  let n = 0;
  for (const k in days) if (hasCounted(days[k])) n += logsOf(days[k]).filter(countsForAgenda).length;
  return n;
}
