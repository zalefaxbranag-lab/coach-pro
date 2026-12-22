// @ts-check
/**
 * Une séance notée par le coach, reprise après coup (C17) : retirée (notée pour la mauvaise personne, le mauvais jour, ou
 * jamais faite), ou corrigée (une charge, des répétitions, une série de trop). Pur ; les commandes `removeSession` et
 * `fixSession` (commands.js) appellent ce module.
 * - Seulement une séance notée par le coach (`by: "coach"`). Celle que l'élève a faite dans son app reste dans son journal :
 *   ce sont ses chiffres, ses prochaines charges en partent, et l'élève seul sait ce qui a été fait. Le coach la lit, et lui
 *   écrit si quelque chose est faux.
 * - Retirée, elle disparaît de partout où elle avait compté : journal (donc rotation, semaine, assiduité, bilans pas encore
 *   validés, progression : tout se calcule dessus), records battus après elle, hausses de charge qui en venaient, fil,
 *   argent (`releaseSession` : un paiement déjà encaissé reste). Un bilan validé garde ses chiffres : il a été lu tel quel.
 * - Les hausses proposées avant elle, que cette séance avait fermées, reviennent.
 * - Commencée par l'élève dans son app, puis notée par le coach (`log.was`, left-open.js) : retirée, le journal de l'élève revient tel
 *   qu'il l'avait laissé ; seul ce que le coach y avait ajouté s'en va.
 */
import { getExercise } from "../domain/exercises.js";
import { setDay } from "../lib/store.js";
import { fmtLong } from "../lib/dates.js";
import { releaseSession } from "./charges.js";
import { theirSets } from "./left-open.js";
import { settle } from "./settle.js";
import { clientOf, daysOf, logDays, logsOf, setsOf, sessionOfLog, sessionItems, isNum, isKey } from "./util.js";
import { laSeance } from "./words.js";
import { arr, addMessage } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").SetLog} SetLog */

/** Une séance notée puis retirée dans la demi-heure, sans rien d'autre dans le fil : rien n'est dit (comme un déplacement annulé). */
const QUIET_MS = 30 * 60000;

/**
 * La séance d'un journal que le coach peut corriger ou retirer : notée par lui, et finie. null sinon.
 * @param {World} w @param {string} clientId @param {unknown} date @param {unknown} logId @returns {SessionLog|null}
 */
export function coachSession(w, clientId, date, logId) {
  if (typeof date !== "string" || !isKey(date) || typeof logId !== "string") return null;
  const log = logsOf(daysOf(w, clientId)[date]).find(l => l.id === logId);
  return log && log.by === "coach" && log.status !== "en_cours" ? log : null;
}

/**
 * Premier jour à revoir après un changement : ce jour-là, ou plus tôt, la dernière séance encore notée d'un exercice touché
 * (la hausse qu'elle avait proposée, fermée par une séance maintenant retirée, revient).
 * @param {World} w @param {string} clientId @param {string} date @param {SetLog[]} sets
 */
function sinceOf(w, clientId, date, sets) {
  const left = new Set(sets.map(s => s.itemId));
  let from = date;
  for (const e of logDays(daysOf(w, clientId))) {
    if (!left.size) break;
    for (const log of logsOf(e.day)) if (log.mode !== "legere" && log.deload !== true) for (const s of setsOf(log)) if (left.delete(s.itemId) && e.key < from) from = e.key;
  }
  return from;
}

/**
 * Ce que le monde garde d'écrit sur les séances de ce jour-là et d'après, remis d'accord (`settle`, le même travail que pour
 * une journée reprise par l'élève). `sets` : les séries ajoutées, retirées ou corrigées.
 * @param {World} before @param {World} after @param {string} clientId @param {string} date @param {SetLog[]} sets @param {number} now
 * @returns {World}
 */
const resettle = (before, after, clientId, date, sets, now) => settle(before, after, clientId, sinceOf(after, clientId, date, sets), now);

/**
 * La carte d'absence de ce jour-là, réglée quand la séance avait été notée, revient dans la file : le coach choisit de
 * nouveau (noter, décompter, ou rien). Absence déjà décomptée ou facturée : elle reste réglée.
 * @param {World} w @param {string} clientId @param {string} date @returns {World}
 */
function reopenDay(w, clientId, date) {
  const id = `c-act-abs-${clientId}-${date}`;
  if (!w.cards || !w.cards[id]) return w;
  const c = clientOf(w, clientId), b = /** @type {any} */ (c && c.billing) || {};
  if (arr(b.absences).includes(date) || arr(b.absencesBefore).includes(date) || arr(b.payments).some(p => p && String(p.id).startsWith(`pay_abs_${clientId}_${date}`))) return w;
  const { [id]: gone, ...cards } = w.cards;
  return { ...w, cards };
}

/**
 * Le fil après un retrait : l'annonce « Séance en présentiel notée… » s'en va. Si elle vient d'être posée (moins de 30
 * minutes, rien d'autre dans le fil depuis), rien n'est dit ; sinon l'élève lit que le coach a retiré la séance, et laquelle. Ce que
 * l'élève avait dit de sa séance avant (« arrêtée en route », `log.was`) reste.
 * @param {World} w @param {string} clientId @param {SessionLog} log @param {string} date @param {number} now @returns {World}
 */
function tellRemoved(w, clientId, log, date, now) {
  const mine = arr(w.messages).filter(m => m && m.clientId === clientId);
  const said = mine.filter(m => m.kind === "evenement" && m.from === "app" && !!m.ref && m.ref.type === "seance" && m.ref.id === log.id && (!log.was || /^Séance en présentiel/.test(String(m.text))));
  const ids = new Set(said.map(m => m.id)), last = mine[mine.length - 1];
  const fresh = said.length > 0 && ids.has(last.id) && said.every(m => now - m.at >= 0 && now - m.at <= QUIET_MS);
  const n = ids.size ? { ...w, messages: w.messages.filter(m => !(m && (ids.has(m.id) || (m.kind === "reaction" && !!m.replyTo && ids.has(m.replyTo))))) } : w;
  if (fresh || !w.coach) return n;
  return addMessage(n, { clientId, from: "app", at: now, kind: "evenement", text: `${w.coach.firstName || "Ton coach"} a retiré ${laSeance(log.name)} du ${fmtLong(date)} : elle était notée par erreur.${log.was && setsOf(log.was).length ? " Ce que tu avais noté dans ton app est gardé." : ""}` }, now);
}

/**
 * Retire une séance notée par le coach (voir l'en-tête). Séance de l'élève, en cours ou inconnue : même monde.
 * @param {World} w @param {{ clientId:string, date:unknown, logId:unknown }} a @param {number} now @returns {World}
 */
export function takeBack(w, a, now) {
  const c = clientOf(w, a.clientId), log = c ? coachSession(w, c.id, a.date, a.logId) : null;
  if (!c || !log) return w;
  const id = c.id, date = /** @type {string} */ (a.date);
  let n = releaseSession(w, id, log.id); // l'argent d'abord : il se retrouve par le journal, encore là
  n = setDay(n, id, date, d => ({ ...d, sessions: log.was ? logsOf(d).map(l => (l.id === log.id ? /** @type {SessionLog} */ (log.was) : l)) : logsOf(d).filter(l => l.id !== log.id) }));
  // Commencée par l'élève : les exercices que l'app lui avait remplacés le restent, seules les hausses s'en vont.
  const gone = (/** @type {any} */ d) => !!d && d.clientId === id && !!d.data && d.data.logId === log.id && (!log.was || d.family === "progression");
  if (arr(n.decisions).some(gone)) n = { ...n, decisions: n.decisions.filter(d => !gone(d)) };
  n = resettle(w, n, id, date, setsOf(log), now);
  return tellRemoved(reopenDay(n, id, date), id, log, date, now);
}

/**
 * Séance oubliée, notée pour un jour passé : les records et les hausses de charge des séances faites depuis la prennent en
 * compte, comme si elle avait été notée le jour même (la hausse ouverte reste celle de la dernière séance de l'exercice).
 * Ce que l'app avait annoncé pour ce jour-là (« Pas faite lundi : la séance A passe à mercredi ») n'est plus vrai : retiré.
 * @param {World} before @param {World} after @param {string} clientId @param {string} date @param {string} logId @param {number} now
 * @returns {World}
 */
export function settleAfter(before, after, clientId, date, logId, now) {
  const log = logsOf(daysOf(after, clientId)[date]).find(l => l.id === logId);
  return log ? resettle(before, after, clientId, date, setsOf(log), now) : after;
}

/** Valeurs d'une série, pour savoir si elle a changé. @param {SetLog|null|undefined} s */
const valuesOf = s => (s ? [s.reps, s.kg, s.sec, s.m].map(v => (isNum(v) ? v : "")).join("|") : "");

/**
 * Corrige une séance notée par le coach : `sets` est la liste entière, telle qu'elle doit être : `{ itemId, set?, reps?,
 * kg?, sec?, m?, exerciseId? }` (`set` : la série notée qu'elle corrige ; sans lui, une série en plus ; `exerciseId` : l'exercice
 * fait, pour un exercice oublié ce jour-là) ; une série absente de la liste est
 * retirée. `rpe` : effort (1 à 10), ou null pour l'enlever. Records, hausses de charge et cibles suivent les nouveaux chiffres. Série inconnue,
 * valeur impossible, plus aucune série (c'est alors un retrait) ou rien qui change : même monde.
 * @param {World} w @param {{ clientId:string, date:unknown, logId:unknown, sets?:unknown, rpe?:unknown }} a @param {number} now
 * @param {(s: any, now: number) => any} read  série validée, ou null (`setFields`, commands.js)
 * @returns {World}
 */
export function correctSession(w, a, now, read) {
  const c = clientOf(w, a.clientId), log = c ? coachSession(w, c.id, a.date, a.logId) : null;
  if (!c || !log) return w;
  const id = c.id, date = /** @type {string} */ (a.date), was = setsOf(log);
  if (a.rpe !== undefined && a.rpe !== null && !(isNum(a.rpe) && a.rpe >= 1 && a.rpe <= 10)) return w;
  const rpe = isNum(a.rpe) ? Math.round(a.rpe) : a.rpe === null ? undefined : log.rpe;
  const session = sessionOfLog(w, id, log), lines = new Map(sessionItems(session).map(it => [it.id, it]));
  /** @type {SetLog[]} */
  let next = was;
  /** Séries corrigées, ajoutées ou retirées. @type {SetLog[]} */
  const changed = [];
  if (a.sets !== undefined) {
    if (!Array.isArray(a.sets) || !a.sets.length || a.sets.length > 200) return w;
    const old = new Map(was.map(s => [`${s.itemId}|${s.set}`, s])), used = new Set(), nth = new Map();
    const end = was.reduce((t, s) => Math.max(t, isNum(s.at) ? s.at : 0), isNum(log.startedAt) ? log.startedAt : 0);
    next = [];
    for (const raw of a.sets) {
      if (!raw || typeof raw !== "object" || typeof raw.itemId !== "string") return w;
      const cur = raw.set === undefined ? undefined : old.get(`${raw.itemId}|${raw.set}`);
      if (raw.set !== undefined && (!cur || used.has(cur))) return w;
      used.add(cur);
      const mate = cur || next.filter(s => s.itemId === raw.itemId).pop() || was.find(s => s.itemId === raw.itemId), line = lines.get(raw.itemId);
      if (!mate && !line) return w;
      /** @type {any} */
      const v = {};
      for (const k of ["reps", "kg", "sec", "m"]) if (raw[k] !== undefined && raw[k] !== null) v[k] = raw[k];
      if (cur) for (const k of /** @type {const} */ (["feel", "rir"])) if (cur[k] !== undefined) v[k] = cur[k];
      const f = read(v, now);
      if (!f) return w;
      const k = (nth.get(raw.itemId) || 0) + 1;
      nth.set(raw.itemId, k);
      // Une série en plus se range juste après la précédente du même exercice.
      /** @type {SetLog} */
      const s = { itemId: raw.itemId, set: k, at: cur ? cur.at : (mate && isNum(mate.at) ? mate.at : end) + 1, ...f };
      // Exercice oublié : celui que la feuille montrait (remplacé ce jour-là), sinon celui du programme.
      const ex = mate ? mate.exerciseId : typeof raw.exerciseId === "string" && getExercise(raw.exerciseId) ? raw.exerciseId : line && line.exerciseId;
      if (ex) s.exerciseId = ex;
      if (cur && valuesOf(cur) === valuesOf(s)) { next.push(cur.set === k ? cur : { ...cur, set: k }); continue; }
      next.push(s);
      changed.push(s);
    }
    for (const s of was) if (!used.has(s)) changed.push(s);
    next = next.map((s, i) => ({ s, i })).sort((x, y) => (x.s.at || 0) - (y.s.at || 0) || x.i - y.i).map(x => x.s);
  }
  if (theirSets(log).some(s => !next.includes(s))) return w; // commencée par l'élève : ses séries à lui restent telles quelles (left-open.js)
  if (!changed.length && rpe === log.rpe) return w;
  const { rpe: _, ...kept } = log;
  const n = setDay(w, id, date, d => ({ ...d, sessions: logsOf(d).map(l => (l.id === log.id ? { ...kept, sets: next, ...(rpe === undefined ? {} : { rpe }) } : l)) }));
  return changed.length ? resettle(w, n, id, date, changed, now) : n;
}
