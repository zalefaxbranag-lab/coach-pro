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
 */
import { setDay } from "../lib/store.js";
import { fmtLong } from "../lib/dates.js";
import { AGENDA_KINDS } from "./agenda.js";
import { progressionDecisions } from "./decisions.js";
import { bestsBeforeSet, beatsRecord, mainItemsOf } from "./progression.js";
import { releaseSession } from "./refund.js";
import { clientOf, daysOf, hasCounted, logDays, logsOf, setsOf, sessionOfLog, sessionItems, isNum, isKey } from "./util.js";
import { laSeance } from "./words.js";
import { arr, addMessage } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Decision} Decision */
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

/** Exercices d'une liste de séries : lignes de la séance, et exercices de la bibliothèque. @param {SetLog[]} sets */
const touchedBy = sets => ({ items: new Set(sets.map(s => s.itemId)), exs: new Set(sets.flatMap(s => (s.exerciseId ? [s.exerciseId] : []))) });

/**
 * Records battus à partir du jour `from` sur ces exercices, après un changement du journal : une marque se refait seulement
 * si ce changement a changé la réponse (100 kg notés par erreur cachaient un vrai record à 62,5 kg). Les autres restent.
 * `own` : séance corrigée, dont les marques portaient sur d'autres chiffres (elles se refont toutes).
 * @param {World} before @param {World} after @param {string} clientId @param {string} from @param {Set<string>} exs
 * @param {string} [own] @returns {World}
 */
function remark(before, after, clientId, from, exs, own) {
  const A = daysOf(before, clientId), B = daysOf(after, clientId);
  let n = after;
  for (const e of logDays(B)) {
    if (e.key < from) break;
    let hit = false;
    const sessions = logsOf(e.day).map(log => {
      if (!setsOf(log).some(s => s.exerciseId && exs.has(s.exerciseId))) return log;
      const mains = mainItemsOf(sessionOfLog(after, clientId, log));
      let moved = false;
      const sets = setsOf(log).map(s => {
        if (!s.exerciseId || !exs.has(s.exerciseId) || !mains.has(s.itemId)) return s;
        const is = beatsRecord(s, bestsBeforeSet(B, e.key, s.exerciseId, s.at, s));
        if (is === (s.pr === true) || (log.id !== own && is === beatsRecord(s, bestsBeforeSet(A, e.key, s.exerciseId, s.at, s)))) return s;
        moved = true;
        const { pr, ...rest } = s;
        return is ? { ...rest, pr: true } : rest;
      });
      if (!moved) return log;
      hit = true;
      return { ...log, sets };
    });
    if (hit) n = setDay(n, clientId, e.key, d => ({ ...d, sessions }));
  }
  return n;
}

/** Même proposition de charge ? @param {Decision} a @param {Decision} b */
const sameStep = (a, b) => a.kind === b.kind && !!a.data && !!b.data && a.data.fromKg === b.data.fromKg && a.data.toKg === b.data.toKg;

/**
 * Hausses et baisses de charge après un changement du journal : pour chaque ligne touchée, celle de sa dernière séance
 * encore notée, refaite par la règle du moteur (`progressionDecisions`). Une décision inchangée garde sa réponse ; celle
 * d'une autre séance à laquelle le coach a déjà répondu ne bouge pas. `own` : séance corrigée, dont les décisions portaient
 * sur d'autres chiffres (elles se refont, réponse comprise).
 * @param {World} w @param {string} clientId @param {Set<string>} items @param {number} now @param {string} [own] @returns {World}
 */
function redecide(w, clientId, items, now, own) {
  /** `latest` : lignes dont c'est la dernière séance. @type {Map<string, { date:string, log:SessionLog, items:Set<string>, latest:Set<string> }>} */
  const last = new Map();
  const left = new Set(items);
  for (const e of logDays(daysOf(w, clientId))) {
    for (const log of logsOf(e.day).slice().reverse()) {
      const mine = log.id === own;
      // Une séance légère ou allégée ne refait pas l'exercice : la proposition d'avant tient toujours.
      if ((log.status !== "faite" && log.status !== "abandonnee") || (!mine && (log.mode === "legere" || log.deload === true))) continue;
      const here = new Set(setsOf(log).map(s => s.itemId).filter(id => left.has(id)));
      for (const id of here) left.delete(id);
      if (here.size || mine) last.set(log.id, { date: e.key, log, items: mine ? items : here, latest: here });
    }
    if (!left.size && (!own || last.has(own))) break;
  }
  // Une seule hausse ouverte par exercice : celle de sa dernière séance.
  const stale = (/** @type {Decision} */ d) => !!d && d.clientId === clientId && d.family === "progression" && d.status === "proposee" && !!d.data
    && items.has(d.data.itemId) && !((last.get(d.data.logId) || { latest: new Set() }).latest.has(d.data.itemId));
  let n = arr(w.decisions).some(stale) ? { ...w, decisions: w.decisions.filter(d => !stale(d)) } : w;
  for (const [logId, x] of last) {
    const ids = new Set([...x.items].map(id => `dec_${clientId}_prog_${logId}_${id}`));
    const bare = { ...n, decisions: arr(n.decisions).filter(d => !(d && ids.has(d.id))) };
    const redone = progressionDecisions(bare, clientId, x.date, logId, isNum(x.log.endedAt) ? x.log.endedAt : now);
    const fresh = new Map(arr(redone.decisions).filter(d => d && ids.has(d.id)).map(d => [d.id, d]));
    let hit = false;
    /** @type {Decision[]} */
    const list = [];
    for (const d of arr(n.decisions)) {
      const f = d ? fresh.get(d.id) : undefined;
      if (!d || !ids.has(d.id)) { list.push(d); continue; }
      fresh.delete(d.id);
      const answered = d.status !== "proposee" && d.status !== "appliquee";
      if ((f && sameStep(d, f)) || (answered && logId !== own)) { list.push(d); continue; }
      hit = true;
      if (f) list.push(f);
    }
    if (fresh.size) { hit = true; list.push(...fresh.values()); }
    if (hit) n = { ...n, decisions: list };
  }
  return n;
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
 * Ce que le monde garde d'écrit sur les séances de ce jour-là et d'après, remis d'accord après un changement du journal :
 * records, hausses de charge, et ce que l'app avait annoncé pour ce jour (« Pas faite lundi : la séance A passe à mercredi »)
 * si une séance y est maintenant notée. `sets` : les séries ajoutées, retirées ou corrigées ; `own` : la séance corrigée.
 *
 * POINT D'ACCROCHE. Le lot « hier » a écrit `settle` (src/engine/settle.js), qui fait cela pour toute journée reprise, et un
 * peu plus (propositions des bilans, chiffres cités dans le fil). À la fusion, cette fonction devient une ligne :
 * `settle(before, after, clientId, sinceOf(after, clientId, date, sets), now)`, et `remark` et `redecide` s'en vont.
 * @param {World} before @param {World} after @param {string} clientId @param {string} date @param {SetLog[]} sets @param {number} now
 * @param {string} [own] @returns {World}
 */
function resettle(before, after, clientId, date, sets, now, own) {
  const { items, exs } = touchedBy(sets);
  const told = (/** @type {Decision} */ d) => !!d && d.clientId === clientId && d.status === "appliquee" && AGENDA_KINDS.includes(d.kind) && !!d.data && d.data.date === date;
  const n = hasCounted(daysOf(after, clientId)[date]) && arr(after.decisions).some(told) ? { ...after, decisions: after.decisions.filter(d => !told(d)) } : after;
  return redecide(remark(before, n, clientId, sinceOf(after, clientId, date, sets), exs, own), clientId, items, now, own);
}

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
 * minutes, rien d'autre dans le fil depuis), rien n'est dit ; sinon l'élève lit que le coach a retiré la séance, et laquelle.
 * @param {World} w @param {string} clientId @param {SessionLog} log @param {string} date @param {number} now @returns {World}
 */
function tellRemoved(w, clientId, log, date, now) {
  const mine = arr(w.messages).filter(m => m && m.clientId === clientId);
  const said = mine.filter(m => m.kind === "evenement" && m.from === "app" && !!m.ref && m.ref.type === "seance" && m.ref.id === log.id);
  const ids = new Set(said.map(m => m.id)), last = mine[mine.length - 1];
  const fresh = said.length > 0 && ids.has(last.id) && said.every(m => now - m.at >= 0 && now - m.at <= QUIET_MS);
  const n = ids.size ? { ...w, messages: w.messages.filter(m => !(m && (ids.has(m.id) || (m.kind === "reaction" && !!m.replyTo && ids.has(m.replyTo))))) } : w;
  if (fresh || !w.coach) return n;
  return addMessage(n, { clientId, from: "app", at: now, kind: "evenement", text: `${w.coach.firstName || "Ton coach"} a retiré ${laSeance(log.name)} du ${fmtLong(date)} : elle était notée par erreur.` }, now);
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
  n = setDay(n, id, date, d => ({ ...d, sessions: logsOf(d).filter(l => l.id !== log.id) }));
  if (arr(n.decisions).some(d => d && d.clientId === id && d.data && d.data.logId === log.id)) n = { ...n, decisions: n.decisions.filter(d => !(d && d.clientId === id && d.data && d.data.logId === log.id)) };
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
 * kg?, sec?, m? }` (`set` : la série notée qu'elle corrige ; sans lui, une série en plus) ; une série absente de la liste est
 * retirée. `rpe` : effort (1 à 10). Records, hausses de charge et cibles suivent les nouveaux chiffres. Série inconnue,
 * valeur impossible, plus aucune série (c'est alors un retrait) ou rien qui change : même monde.
 * @param {World} w @param {{ clientId:string, date:unknown, logId:unknown, sets?:unknown, rpe?:unknown }} a @param {number} now
 * @param {(s: any, now: number) => any} read  série validée, ou null (`setFields`, commands.js)
 * @returns {World}
 */
export function correctSession(w, a, now, read) {
  const c = clientOf(w, a.clientId), log = c ? coachSession(w, c.id, a.date, a.logId) : null;
  if (!c || !log) return w;
  const id = c.id, date = /** @type {string} */ (a.date), was = setsOf(log);
  if (a.rpe !== undefined && !(isNum(a.rpe) && a.rpe >= 1 && a.rpe <= 10)) return w;
  const rpe = isNum(a.rpe) ? Math.round(a.rpe) : log.rpe;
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
      const ex = mate ? mate.exerciseId : line && line.exerciseId;
      if (ex) s.exerciseId = ex;
      if (cur && valuesOf(cur) === valuesOf(s)) { next.push(cur.set === k ? cur : { ...cur, set: k }); continue; }
      next.push(s);
      changed.push(s);
    }
    for (const s of was) if (!used.has(s)) changed.push(s);
    next = next.map((s, i) => ({ s, i })).sort((x, y) => (x.s.at || 0) - (y.s.at || 0) || x.i - y.i).map(x => x.s);
  }
  if (!changed.length && rpe === log.rpe) return w;
  const n = setDay(w, id, date, d => ({ ...d, sessions: logsOf(d).map(l => (l.id === log.id ? { ...l, sets: next, ...(rpe === undefined ? {} : { rpe }) } : l)) }));
  return changed.length ? resettle(w, n, id, date, changed, now, log.id) : n;
}
