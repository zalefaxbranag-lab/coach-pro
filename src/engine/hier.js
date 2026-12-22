// @ts-check
/**
 * Hier et les jours d'avant (VE-12) : noter ou corriger après coup, sur les sept derniers jours.
 *
 * Une séance notée après coup passe par les MÊMES commandes qu'une séance faite avec l'app (commencer, noter, terminer),
 * jouées à la date de ce jour-là dans un monde qui s'arrête à ce jour-là (`cutWorld`) : la séance prévue alors, la version
 * découverte ou express, la reprise après une coupure, les zones à ménager, les records, la formule du coach sont donc
 * ceux de ce jour-là. On n'en garde que le journal, à son jour, avec `late` (noté après coup : son heure n'est pas connue,
 * on ne l'invente pas) ; ce que le monde avait déjà écrit depuis se remet d'accord (`settle`, settle.js). Rien n'est jamais
 * « en cours », et rien n'est noté aujourd'hui de ce qui s'est passé un autre jour.
 *
 * Pesée, mensurations, repas, forme, douleur, habitude : les commandes de tous les jours avec leur date, puis le même `settle`.
 * Pur : l'instant arrive en argument. Argument invalide ou rien à faire : même monde, jamais d'exception.
 */
import { isZone } from "../domain/zones.js";
import { MEASURES } from "../domain/measures.js";
import { setClient, setDay } from "../lib/store.js";
import { cleanText } from "../lib/format.js";
import { fmtLong } from "../lib/dates.js";
import { startSession, logSet, logSets, updateSet, removeSet, finishSession, logWeight, logMeal, removeMeal, setHabit, heard, heardPain } from "./commands.js";
import { todayFor, lastActivity, logSetCounts, setsWords, warmWord } from "./session.js";
import { recordsOfSets, recordsSentence } from "./records.js";
import { effortWordLow, deNom } from "./words.js";
import { painListOf, isSeverePain, limitOf, zoneAu } from "./readiness.js";
import { withPains } from "./hurt.js";
import { rapidLoss } from "./metrics.js";
import { MEAL_MOMENTS } from "./nutrition.js";
import { coachDays, coachSees } from "./shared.js";
import { halfCm } from "./measures.js";
import { patchLog, settle, settleWaist } from "./settle.js";
import { countSession, releaseSession } from "./charges.js";
import { moveCharge, sessionCharge } from "./charges.js";
import { excusedBy } from "./excused.js";
import { addMessage, arr, newId } from "./ops.js";
import { at, clientOf, countsForAgenda, daysOf, dayKeyOf, isKey, isNum, logDays, logsOf, LIVE_MS, programFor, programOn, programStart, roundTo, rulesOf, setsOf, shift, todayOf, tzAt, tzOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("./session.js").TodayPlan} TodayPlan */

/** Jours d'avant aujourd'hui qu'on peut encore noter ou corriger. */
export const BACK_DAYS = 7;

/**
 * Enveloppe des commandes : jamais d'exception, même monde si l'entrée n'a pas de sens.
 * @param {(w: World, a: any, now: number) => World} fn @returns {(w: World, a: any, now: number) => World}
 */
const safe = fn => (w, a, now) => {
  if (!w || typeof w !== "object" || !isNum(now) || now < 0) return w;
  try { return fn(w, a && typeof a === "object" ? a : {}, now) || w; } catch { return w; }
};

/* ================= Quels jours ================= */

/** Premier jour qu'on peut encore noter : il y a sept jours, jamais avant l'arrivée de l'élève. @param {Client} c @param {number} now */
export function backFrom(c, now) {
  const week = shift(todayOf(c, now), -BACK_DAYS), here = programStart(c, null).key;
  return here && here > week ? here : week;
}
/** Jours d'avant qu'on peut encore noter ou corriger, d'hier au plus ancien. @param {World} w @param {string} clientId @param {number} now @returns {string[]} */
export function backDays(w, clientId, now) {
  const c = clientOf(w, clientId);
  if (!c || !isNum(now)) return [];
  const from = backFrom(c, now), out = [];
  for (let k = shift(todayOf(c, now), -1); k >= from; k = shift(k, -1)) out.push(k);
  return out;
}
/** Un des sept jours d'avant, ou aujourd'hui (`today`) ? @param {Client} c @param {unknown} date @param {number} now @param {boolean} [today] */
const inWeek = (c, date, now, today = false) => {
  if (typeof date !== "string" || !isKey(date)) return false;
  const t = todayOf(c, now);
  return date === t ? today : date < t && date >= shift(t, -BACK_DAYS);
};
/** Le même, pour une séance : jamais avant l'arrivée de l'élève (une pesée d'avant, oui). @param {Client} c @param {unknown} date @param {number} now @param {boolean} [today] */
const dayOk = (c, date, now, today = false) => inWeek(c, date, now, today) && /** @type {string} */ (date) >= backFrom(c, now);

/** Programme que l'élève suivait ce jour-là (`programOn`) ; null avant le tout premier. @param {World} w @param {Client} c @param {string} date @returns {Program|null} */
function programThen(w, c, date) {
  const p = programOn(w, c.id, date), start = p && p.id === c.programId ? programStart(c, p).key : null;
  return start && date < start ? null : p;
}

/* ================= Séance faite et pas notée ================= */

/** Une séance vraiment en cours, là, maintenant. @param {SessionLog} l @param {number} now */
const isLive = (l, now) => l.status === "en_cours" && isNum(l.startedAt) && now - l.startedAt < LIVE_MS;
/** Notée après coup sans les chiffres : ils peuvent encore venir. @param {SessionLog} l */
const isBlank = l => l.status === "faite" && !!l.late && l.by !== "coach" && !setsOf(l).length;

/**
 * Le monde tel qu'il s'arrêtait ce jour-là : les jours d'après n'y sont pas, le programme et le fuseau sont ceux d'alors,
 * et aucune séance n'y est restée ouverte. `keep` : le journal à compléter, rouvert. `soft` : sans la forme ni les alertes
 * de ce jour-là, qui interdisent de COMMENCER une séance, pas de dire qu'elle a été faite.
 * @param {World} w @param {Client} c @param {string} date
 * @param {{ tz: string, programId: string, keep?: string, soft?: boolean }} o @returns {World}
 */
function cutWorld(w, c, date, o) {
  const days = daysOf(w, c.id);
  /** @type {Record<string, Day>} */
  const cut = {};
  for (const k in days) if (k < date) cut[k] = days[k];
  const y = shift(date, -1);
  /** Restée ouverte la veille : ses séries comptent, elle n'est plus « en cours ». @param {SessionLog} l @returns {SessionLog} */
  const shut = l => (l.status === "en_cours" ? { ...l, status: "abandonnee" } : l);
  if (logsOf(cut[y]).some(l => l.status === "en_cours")) cut[y] = { ...cut[y], sessions: logsOf(cut[y]).map(shut) };
  /** @type {any} */
  const day = { ...(days[date] || { date, sessions: [] }) };
  day.sessions = logsOf(days[date]).map(l => (l.id === o.keep ? /** @type {SessionLog} */ ({ ...l, status: "en_cours" }) : shut(l)));
  if (o.soft) { delete day.readiness; delete day.alerts; delete day.sick; }
  cut[date] = day;
  const n = setClient(w, c.id, x => { const { tzBefore, nextProgram, ...rest } = x; return { ...rest, timezone: o.tz, programId: o.programId }; });
  return { ...n, days: { ...n.days, [c.id]: cut } };
}

/** Fuseau de l'élève ce jour-là, à midi. @param {Client} c @param {string} date */
const zoneOn = (c, date) => tzAt(c, at(date, 12, 0, tzOf(c)));

/**
 * Instant donné à ce qui est noté après coup : midi, ce jour-là (l'heure vraie n'est pas connue) ; jamais avant le début du
 * programme, s'il a commencé ce jour-là. Aujourd'hui : à l'instant.
 * @param {Client} c @param {Program} p @param {string} date @param {number} now
 */
function instantOn(c, p, date, now) {
  const tz = zoneOn(c, date);
  if (date === todayOf(c, now)) return Math.max(now - 60000, at(date, 4, 0, tzOf(c)));
  const noon = at(date, 12, 0, tz), s = programStart(c, p);
  return s.key === date && s.at !== null && noon <= s.at ? s.at + 60000 : noon;
}

/**
 * Peut-on noter une séance ce jour-là, et laquelle ? `list` : les séances du programme d'alors ; `pick` : celle que l'app
 * proposait ce jour-là, sinon la suivante ; `planned` : elle était prévue ce jour-là ; `log` : le journal à compléter (séance
 * restée ouverte, ou notée sans les chiffres), ou celui qui est déjà là quand c'est non. `auto` : la séance que l'app
 * proposait d'elle-même (elle garde alors sa version de ce jour-là : découverte, express).
 * `logId` : compléter cette séance-là (terminée ou arrêtée, des exercices oubliés) ; jamais une séance arrêtée pour un signe
 * grave ou une douleur forte.
 * @param {World} w @param {string} clientId @param {string} date @param {number} now @param {unknown} [logId]
 * @returns {{ ok: boolean, why: string, list: { id: string, name: string }[], pick: string|null, auto: string|null, planned: boolean, log: SessionLog|null }}
 */
export function pastSessions(w, clientId, date, now, logId) {
  const no = (/** @type {string} */ why, /** @type {SessionLog|null} */ log = null) => ({ ok: false, why, list: [], pick: null, auto: null, planned: false, log });
  const c = clientOf(w, clientId);
  if (!c || !isNum(now) || !dayOk(c, date, now, true)) return no("");
  const logs = logsOf(daysOf(w, c.id)[date]);
  const live = logs.find(l => isLive(l, now));
  if (live) return no("Une séance est en cours : note-la, puis termine-la.", live);
  const only = (/** @type {SessionLog} */ l) => ({ ok: true, why: "", list: [{ id: l.sessionId, name: l.name }], pick: l.sessionId, auto: null, planned: true, log: l });
  if (logId !== undefined) {
    const l = logs.find(x => x.id === logId);
    return l && l.by !== "coach" && !l.stopReason && l.endReason !== "douleur" ? only(l) : no("");
  }
  const had = logs.find(l => countsForAgenda(l) && l.status !== "en_cours" && !isBlank(l));
  if (had) return no("Une séance est déjà notée ce jour-là.", had);
  const p = programThen(w, c, date);
  if (!p || !arr(p.sessions).length) return no("Pas de programme ce jour-là.");
  const all = arr(p.sessions).filter(s => s && s.id).map(s => ({ id: s.id, name: s.name || "Séance" }));
  // Commencée et jamais terminée, ou notée sans les chiffres : c'est elle qu'on complète.
  const log = logs.find(l => isBlank(l)) || logs.find(l => l.status === "en_cours" && l.by !== "coach" && setsOf(l).length > 0) || null;
  if (log) return only(log);
  const plan = todayFor(cutWorld(w, c, date, { tz: zoneOn(c, date), programId: p.id, soft: true }), c.id, instantOn(c, p, date, now));
  const auto = plan && plan.kind === "seance" && plan.sessionId ? plan.sessionId : null;
  const next = plan && plan.agenda.next ? plan.agenda.next.sessionId : null;
  const pick = [auto, next].find(id => !!id && all.some(s => s.id === id)) || all[0].id;
  return { ok: true, why: "", list: all, pick, auto, planned: !!auto && !(plan && plan.optional), log: null };
}

/**
 * Ouvre la séance à la date de ce jour-là, dans le monde de ce jour-là : le journal à compléter, ou un nouveau.
 * @param {World} w @param {Client} c @param {{ date: string, sessionId?: string, logId?: unknown, mode?: any, id?: unknown }} a @param {number} now
 * @returns {{ world: World, logId: string, at: number, resumed: boolean }|null}
 */
function openPast(w, c, a, now) {
  const can = pastSessions(w, c.id, a.date, now, a.logId), p = programThen(w, c, a.date) || (can.log && programFor(w, c.id));
  if (!can.ok || !p || (a.sessionId !== undefined && !can.list.some(s => s.id === a.sessionId))) return null;
  const base = { tz: zoneOn(c, a.date), programId: p.id };
  if (can.log) return { world: cutWorld(w, c, a.date, { ...base, keep: can.log.id }), logId: can.log.id, at: lastActivity(can.log) + 1000, resumed: true };
  const t = instantOn(c, p, a.date, now);
  const taken = new Set(logDays(daysOf(w, c.id)).flatMap(e => logsOf(e.day).map(l => l.id)));
  const id = newId(a.id, "log", c.id, now, x => taken.has(x));
  const mode = ["normale", "prudente", "legere"].includes(a.mode) ? a.mode : undefined;
  // Celle que l'app proposait ce jour-là : sans la nommer, elle garde sa version (découverte, express).
  const wanted = a.sessionId !== undefined ? a.sessionId : can.pick;
  const sessionId = wanted && wanted !== can.auto ? wanted : undefined;
  const open = (/** @type {boolean} */ soft) => {
    const cut = cutWorld(w, c, a.date, { ...base, soft });
    const plan = soft ? null : todayFor(cut, c.id, t, { sessionId, mode });
    if (plan && plan.mode === "repos") return null; // malade, ou douleur forte ce jour-là
    const n = startSession(cut, { clientId: c.id, sessionId, mode, id }, t);
    return n === cut ? null : n;
  };
  const n = open(false);
  if (n) return { world: n, logId: id, at: t, resumed: false };
  if (a.date === todayOf(c, now)) return null; // aujourd'hui, une séance interdite le reste
  const s = open(true);
  // Faite quand même un jour où l'app disait repos : le fait est noté, il ne servira à monter aucune charge.
  return s ? { world: patchLog(s, c.id, a.date, id, l => ({ ...l, mode: "prudente" })), logId: id, at: t, resumed: false } : null;
}

/**
 * La séance à noter après coup, pour la feuille « Je l'ai faite mercredi » : ses exercices et ses séries avec les chiffres
 * prévus ce jour-là, le journal ouvert (ses remplacements, ses séries déjà notées). `{ clientId, date, sessionId?, logId?, mode? }`.
 * @param {World} w @param {{ clientId: string, date: string, sessionId?: string, logId?: string, mode?: string }} a @param {number} now
 * @returns {{ plan: TodayPlan, log: SessionLog, resumed: boolean }|null}
 */
export function pastPlan(w, a, now) {
  try {
    const c = clientOf(w, a.clientId), o = c && openPast(w, c, a, now);
    if (!c || !o) return null;
    const plan = todayFor(o.world, c.id, o.at), log = logsOf(daysOf(o.world, c.id)[a.date]).find(l => l.id === o.logId);
    return plan && log ? { plan, log, resumed: o.resumed } : null;
  } catch { return null; }
}

/** Ce message du fil parle-t-il de cette séance ? @param {any} m @param {string} clientId @param {string} logId */
const aboutLog = (m, clientId, logId) => !!m && m.clientId === clientId && !!m.ref && m.ref.type === "seance" && m.ref.id === logId;
/** Fil : « Séance faite mercredi 30 décembre, notée après coup : Séance B, 14 séries + mobilité. ». @param {World} w @param {Client} c @param {string} date @param {SessionLog} log @param {number} now */
function lateText(w, c, date, log, now) {
  const did = setsWords(logSetCounts(w, c.id, log), warmWord(log)), recs = recordsOfSets(setsOf(log));
  const effort = !isNum(log.rpe) ? "" : c.level === "essentiel" ? `, effort ressenti : ${effortWordLow(log.rpe)}` : `, effort ${log.rpe}/10`;
  const day = date === todayOf(c, now) ? "" : ` ${fmtLong(date)}`;
  return `Séance faite${day}, notée après coup : ${log.name}, ${did || "sans les chiffres"}${effort}.${recs.length ? ` ${recordsSentence(recs).replace(/\.$/, " !")}` : ""}`;
}

/**
 * Séance faite et pas notée : `{ clientId, date, sessionId?, mode?, sets?, rpe?, note?, id? }`, `date` d'un des sept
 * derniers jours (ou aujourd'hui), `sets` comme `logSets`. Sans aucune série : « faite », sans les chiffres (elle compte
 * dans l'agenda et l'assiduité, pas dans les charges). Le journal se range à son jour, terminé.
 * `logId` : complète une séance de ce jour-là (exercices oubliés) : elle garde son heure, ses séries et son ressenti.
 */
export const logPastSession = safe((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const o = c && dayOk(c, a.date, now, true) ? openPast(w, c, a, now) : null;
  if (!c || !o) return w;
  const sets = arr(a.sets);
  if (sets.length > 200 || (a.sets !== undefined && !Array.isArray(a.sets))) return w;
  let n = o.world;
  const gapMs = Math.max(1, Math.min(1000, Math.floor(50000 / Math.max(1, sets.length)))), end = o.at + 60000;
  if (sets.length) {
    const m = logSets(n, { clientId: c.id, logId: o.logId, sets: sets.map((s, i) => ({ ...s, at: o.at + i * gapMs })) }, end);
    if (m === n) return w;
    n = m;
  }
  const logOf = (/** @type {World} */ x) => /** @type {SessionLog} */ (logsOf(daysOf(x, c.id)[a.date]).find(l => l.id === o.logId));
  const had = o.resumed ? setsOf(logOf(o.world)).length > 0 : false;
  const f = finishSession(n, { clientId: c.id, logId: o.logId, rpe: a.rpe, note: a.note, blank: !setsOf(logOf(n)).length }, end);
  if (f === n) return w;
  // Séance commencée avec l'app et complétée : elle garde son heure. Sinon, l'heure n'est pas connue.
  const before = o.resumed ? logsOf(daysOf(w, c.id)[a.date]).find(l => l.id === o.logId) : undefined;
  /** @type {SessionLog} */
  const log = { ...logOf(f), ...(had ? {} : { late: now }) };
  log.endedAt = had ? Math.max(lastActivity(log), (before && before.endedAt) || 0) : log.startedAt;
  let g = setDay(w, c.id, a.date, d => {
    // Lancée par erreur ce jour-là, sans rien de noté : elle n'est plus « en cours ».
    const list = logsOf(d).map(l => (l.id === log.id ? log : l.status === "en_cours" ? /** @type {SessionLog} */ ({ ...l, status: "abandonnee", endedAt: l.startedAt }) : l));
    return { ...d, sessions: list.includes(log) ? list : [...list, log] };
  });
  // Ce que la fin de séance a compté : le forfait, ou le paiement à la séance.
  const was = clientOf(n, c.id), is = clientOf(f, c.id);
  if (was && is && was.billing !== is.billing) g = setClient(g, c.id, x => ({ ...x, billing: is.billing }));
  if (n.cards !== f.cards) g = { ...g, cards: f.cards };
  // Notée d'abord sans les chiffres : la phrase d'avant laisse la place à la nouvelle. Déjà dite « faite » avec ses
  // chiffres : sa phrase se remet à jour (`settle`), et une seule ligne dit la correction.
  if (o.resumed && !had) g = { ...g, messages: arr(g.messages).filter(m => !(aboutLog(m, c.id, log.id) && m.from === "app")) };
  const said = arr(g.messages).some(m => aboutLog(m, c.id, log.id) && m.from === "app" && /^Séance faite/.test(String(m.text)));
  const old = new Set(arr(n.messages));
  let first = true;
  for (const m of arr(f.messages)) {
    if (old.has(m)) continue;
    const own = m.from === "app" && first;
    if (own) first = false;
    if (own && said) continue;
    const { id, ...rest } = m;
    g = addMessage(g, { ...rest, at: now, text: own ? lateText(g, c, a.date, log, now) : m.text }, now);
  }
  g = settle(w, g, c.id, a.date, now, { by: "eleve" });
  g = heard(g, c, cleanText(a.note, 1000), now);
  return said ? tellFixed(g, c, a.date, log, now) : g;
});

/* ================= Corriger une séance terminée ================= */

/**
 * Séance de l'élève qu'on peut encore corriger : la sienne (celle notée par le coach est à lui), terminée ou arrêtée, des
 * sept derniers jours ou d'aujourd'hui. @param {World} w @param {string} clientId @param {unknown} date @param {unknown} logId @param {number} now
 * @returns {SessionLog|null}
 */
export function fixableLog(w, clientId, date, logId, now) {
  const c = clientOf(w, clientId);
  if (!c || !isNum(now) || !inWeek(c, date, now, true) || typeof logId !== "string") return null;
  const l = logsOf(daysOf(w, c.id)[/** @type {string} */ (date)]).find(x => x.id === logId);
  return l && l.by !== "coach" && !isLive(l, now) ? l : null;
}
/**
 * Une phrase au coach, une fois par jour et par sujet : « Julie a corrigé sa séance du mercredi 30 décembre. ». Rien en
 * solo, rien pour aujourd'hui (le coach lit la bonne valeur, il n'avait encore rien lu d'autre).
 * @param {World} w @param {Client} c @param {string} date @param {string} text @param {number} now @param {any} [ref]
 */
function tell(w, c, date, text, now, ref) {
  const today = todayOf(c, now);
  if (!w.coach || date === today || arr(w.messages).some(m => m && m.clientId === c.id && m.from === "app" && m.text === text && dayKeyOf(m.at, tzOf(c)) === today)) return w;
  return addMessage(w, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ...(ref ? { ref } : {}) }, now);
}
/** @param {World} w @param {Client} c @param {string} date @param {SessionLog} log @param {number} now */
const tellFixed = (w, c, date, log, now) => tell(w, c, date, `${c.firstName || "Ton élève"} a corrigé sa séance du ${fmtLong(date)}.`, now, { type: "seance", id: log.id, label: log.name });

/**
 * Corrige une série d'une séance terminée (`patch` : `{ reps?, kg?, sec?, m?, feel? }`), ou l'enlève (`patch: null`) :
 * `{ clientId, date, logId, itemId, set, patch }`. Records, charges de la suite, bilans pas encore validés : tout suit.
 */
export const fixPastSet = safe((w, a, now) => {
  const c = clientOf(w, a.clientId), log = c && fixableLog(w, c.id, a.date, a.logId, now);
  if (!c || !log || a.patch === undefined) return w;
  const ref = { clientId: c.id, date: a.date, logId: log.id, itemId: a.itemId, set: a.set };
  const n = a.patch === null ? removeSet(w, ref, now) : updateSet(w, { ...ref, patch: a.patch }, now);
  if (n === w) return w;
  const cur = logsOf(daysOf(n, c.id)[a.date]).find(l => l.id === log.id);
  if (!cur || JSON.stringify(setsOf(cur)) === JSON.stringify(setsOf(log))) return w; // même valeur : rien à dire
  return tellFixed(settle(w, n, c.id, a.date, now, { by: "eleve" }), c, a.date, log, now);
});

/** Ajoute une série oubliée à une séance terminée : `{ clientId, date, logId, itemId, reps?, kg?, sec?, m?, feel? }`. */
export const addPastSet = safe((w, a, now) => {
  const c = clientOf(w, a.clientId), log = c && fixableLog(w, c.id, a.date, a.logId, now), p = c && programFor(w, c.id);
  if (!c || !log) return w;
  const t = lastActivity(log) + 1000;
  const cut = cutWorld(w, c, a.date, { tz: zoneOn(c, a.date), programId: p ? p.id : "", keep: log.id });
  const { date, id, ...set } = a;
  const m = logSet(cut, { ...set, at: t }, t);
  const next = m === cut ? null : logsOf(daysOf(m, c.id)[a.date]).find(l => l.id === log.id);
  if (!next || !Array.isArray(next.sets)) return w;
  const n = patchLog(w, c.id, a.date, log.id, l => ({ ...l, sets: next.sets, ...(next.warm ? { warm: next.warm } : {}) }));
  return tellFixed(settle(w, n, c.id, a.date, now, { by: "eleve" }), c, a.date, log, now);
});

/**
 * Retire une séance notée après coup, par erreur : `{ clientId, date, logId }`, avec ce que le fil en disait et ce qu'elle
 * avait coûté (la séance revient au forfait, son paiement « en attente » s'en va ; un paiement encaissé reste).
 */
export const dropPastSession = safe((w, a, now) => {
  const c = clientOf(w, a.clientId), log = c && fixableLog(w, c.id, a.date, a.logId, now);
  if (!c || !log || !log.late) return w;
  let n = releaseSession(w, c.id, log.id); // l'argent d'abord : il se retrouve par le journal, encore là
  n = setDay(n, c.id, a.date, d => ({ ...d, sessions: logsOf(d).filter(l => l.id !== log.id) }));
  const about = (/** @type {any} */ m) => aboutLog(m, c.id, log.id);
  const gone = new Set(arr(n.messages).filter(m => about(m) && m.from === "app").map(m => m.id));
  // Le mot de l'élève reste dans le fil : il ne renvoie plus à une séance qui n'existe pas.
  n = { ...n, messages: arr(n.messages).filter(m => !(m && (gone.has(m.id) || (m.kind === "reaction" && gone.has(/** @type {any} */ (m).replyTo)))))
    .map(m => { if (!about(m)) return m; const { ref, ...rest } = m; return rest; }) };
  return settle(w, n, c.id, a.date, now, { by: "eleve" });
});

/**
 * Séance notée au mauvais jour (celle d'hier, faite « en direct » ce matin) : les jours où elle peut aller, d'aujourd'hui au plus
 * ancien. Un des sept derniers jours sans autre séance, où l'élève suivait le même programme. Jamais une séance arrêtée pour un
 * signe grave ou une douleur : c'est ce jour-là que ça s'est passé.
 * @param {World} w @param {string} clientId @param {string} date @param {string} logId @param {number} now @returns {string[]}
 */
export function moveLogDays(w, clientId, date, logId, now) {
  const c = clientOf(w, clientId), log = c && fixableLog(w, c.id, date, logId, now);
  if (!c || !log || log.status === "en_cours" || log.stopReason || log.endReason === "douleur") return [];
  const days = daysOf(w, c.id), was = programThen(w, c, date);
  return [todayOf(c, now), ...backDays(w, c.id, now)].filter(k => {
    if (k === date || logsOf(days[k]).some(l => countsForAgenda(l) || isLive(l, now))) return false;
    const p = programThen(w, c, k);
    return !!p && !!was && p.id === was.id;
  });
}

/**
 * Change le jour d'une séance notée : `{ clientId, date, logId, to }` (`moveLogDays`). Elle garde ses séries, son ressenti et son
 * mot ; elle est « notée après coup » (son heure vraie n'est pas connue). Les deux jours, les records, les charges de la suite, la
 * semaine, les bilans pas validés, ce qu'elle a coûté et le fil sont comme si elle avait été notée au bon jour tout de suite.
 */
export const movePastSession = safe((w, a, now) => {
  const c = clientOf(w, a.clientId), log = c && fixableLog(w, c.id, a.date, a.logId, now);
  if (!c || !log || !moveLogDays(w, c.id, a.date, log.id, now).includes(a.to)) return w;
  // Déjà payée, même en partie : son paiement la suit tel quel (`moveCharge`). Sinon elle est rendue, puis comptée à son vrai jour.
  const cost = sessionCharge(c, log, a.date), follows = !!cost && (cost.paid || cost.by === "avant");
  const free = follows ? w : releaseSession(w, c.id, log.id), billed = free !== w;
  const shiftMs = at(a.to, 12, 0, zoneOn(c, a.to)) - at(a.date, 12, 0, zoneOn(c, a.date));
  const then = daysOf(w, c.id)[a.to], stopped = excusedBy(then);
  /** @type {SessionLog} */
  const moved = {
    ...log, startedAt: log.startedAt + shiftMs, ...(isNum(log.endedAt) ? { endedAt: log.endedAt + shiftMs } : {}), late: now,
    // Faite un jour où l'app disait repos : elle compte, elle ne fera monter aucune charge.
    ...(stopped && log.mode !== "legere" ? { mode: /** @type {const} */ ("prudente") } : {}),
    sets: setsOf(log).map(s => (isNum(s.at) ? { ...s, at: s.at + shiftMs } : s)),
  };
  // En deux temps, chacun remis d'accord : elle n'a pas eu lieu ce jour-là, puis elle a eu lieu l'autre jour.
  const gone = settle(w, setDay(free, c.id, a.date, d => ({ ...d, sessions: logsOf(d).filter(l => l.id !== log.id) })), c.id, a.date, now, { by: "eleve" });
  let n = settle(gone, setDay(gone, c.id, a.to, d => ({ ...d, sessions: [...logsOf(d), moved] })), c.id, a.to, now, { by: "eleve" });
  if (billed) n = countSession(n, c.id, a.to, log.id, now, { force: true });
  if (follows) n = moveCharge(n, c.id, log.id, a.date, a.to);
  const text = lateText(n, c, a.to, logsOf(daysOf(n, c.id)[a.to]).find(l => l.id === log.id) || moved, now);
  n = { ...n, messages: arr(n.messages).map(m => (aboutLog(m, c.id, log.id) && m.from === "app" && m.kind === "evenement" && /^Séance faite/.test(String(m.text)) ? { ...m, text } : m)) };
  return tell(n, c, a.date, `${c.firstName || "Ton élève"} a remis sa séance du ${fmtLong(a.date)} à son vrai jour : ${fmtLong(a.to)}.`, now, { type: "seance", id: log.id, label: log.name });
});

/* ================= Pesée, repas, forme, douleur, habitude d'un jour passé ================= */

/** Le journal d'un jour passé vient de changer. @param {World} w @param {World} n @param {Client} c @param {string} date @param {number} now */
const back = (w, n, c, date, now) => (n === w ? w : settle(w, n, c.id, date, now, { by: "eleve" }));

/**
 * Pesée d'un jour passé, notée ou corrigée : `{ clientId, date, kg }` ; `kg: null` : la retirer. Le coach n'en est averti
 * que si ce qu'il avait sous les yeux change (une alerte, une proposition), et si le poids est partagé.
 */
export const setPastWeight = safe((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !inWeek(c, a.date, now, true)) return w;
  const today = todayOf(c, now), was = (daysOf(w, c.id)[a.date] || {}).weight;
  let n = w;
  if (a.kg === null) {
    if (!was) return w;
    n = setDay(w, c.id, a.date, d => { const { weight, ...rest } = d; return rest; });
  } else {
    n = logWeight(w, { clientId: c.id, date: a.date, kg: a.kg }, now);
    const is = (daysOf(n, c.id)[a.date] || {}).weight;
    if (n === w || !is || (was && was.kg === is.kg)) return w;
    if (a.date < today) n = setDay(n, c.id, a.date, d => ({ ...d, weight: { ...is, late: now } }));
  }
  const r = back(w, n, c, a.date, now);
  // Ce que le coach avait sous les yeux : jamais une pesée privée, ni celle d'une période restée privée (VE-10).
  if (!c.consent || !(coachDays(c, daysOf(w, c.id))[a.date] || {}).weight) return r;
  const seen = (/** @type {World} */ x) => JSON.stringify([rapidLoss(coachDays(c, daysOf(x, c.id)), today), arr(x.decisions).filter(d => d && d.clientId === c.id && d.kind === "calories" && d.status === "proposee").map(d => [d.id, d.title])]);
  return seen(w) === seen(r) ? r : tell(r, c, a.date, `${c.firstName || "Ton élève"} a corrigé sa pesée du ${fmtLong(a.date)}.`, now);
});

/**
 * Mensurations d'aujourd'hui ou d'un des sept derniers jours : `{ clientId, date?, values: { taille: 82, bras: null }, kg?, by? }`, en
 * centimètres, au demi près ; `null` : retirer ce tour ; les autres tours du jour restent. Hors bornes : ignoré (l'écran a demandé
 * avant, `measureCheck`). `by: "coach"` : prises par le coach, avec sa balance aussi (`kg`), seulement si l'élève partage son corps ;
 * ce que l'élève a noté de sa main ce jour-là reste comme il l'a écrit. L'élève, lui, corrige tout : ce sont ses mesures. Un tour de
 * taille qui change refait les propositions de calories des bilans à valider (`settleWaist`).
 */
export const logMeasures = safe((w, a, now) => {
  const c = clientOf(w, a.clientId), today = c && todayOf(c, now), date = a.date || today, coach = a.by === "coach";
  if (!c || !today || !inWeek(c, date, now, true) || (coach && !coachSees(c, "corps"))) return w;
  const day = daysOf(w, c.id)[date] || /** @type {Partial<Day>} */ ({}), values = a.values && typeof a.values === "object" ? a.values : {};
  const mark = { at: date === today ? now : Math.min(now, at(date, 12, 0, tzOf(c))), ...(date === today ? {} : { late: now }), ...(coach ? { by: /** @type {const} */ ("coach") } : {}) };
  /** @type {any} */
  const tours = { ...(day.measures || {}) };
  let weight = day.weight, changed = false;
  const theirs = (/** @type {{ by?: 'coach' }|undefined} */ x) => coach && !!x && x.by !== "coach";
  for (const m of MEASURES) {
    const v = values[m.id], old = tours[m.id];
    if (theirs(old)) continue;
    if (v === null && old) { delete tours[m.id]; changed = true; }
    else if (isNum(v) && v >= m.min && v <= m.max && !(old && old.cm === halfCm(v))) { tours[m.id] = { cm: halfCm(v), ...mark }; changed = true; }
  }
  if (theirs(weight)) { /* sa pesée à lui */ }
  else if (a.kg === null && weight) { weight = undefined; changed = true; }
  else if (isNum(a.kg) && a.kg >= 25 && a.kg <= 350 && !(weight && weight.kg === roundTo(a.kg, 1))) { weight = { kg: roundTo(a.kg, 1), ...mark }; changed = true; }
  if (!changed) return w;
  const n = setDay(w, c.id, date, ({ measures: _m, weight: _w, ...rest }) => ({ ...rest, ...(weight ? { weight } : {}), ...(Object.keys(tours).length ? { measures: tours } : {}) }));
  const s = date === today && weight === day.weight ? n : settle(w, n, c.id, date, now, coach ? {} : { by: "eleve" });
  return (day.measures || {}).taille === tours.taille ? s : settleWaist(w, s, c.id, now);
});

/**
 * Repas d'un jour passé : les champs de `logMeal`, avec `date`, et `moment` (« matin », « midi », « gouter », « soir ») s'il
 * est connu : l'heure, elle, ne l'est pas.
 */
export const logPastMeal = safe((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !inWeek(c, a.date, now)) return w;
  const had = new Set(arr((daysOf(w, c.id)[a.date] || {}).meals).map(m => m && m.id));
  const n = logMeal(w, a, now);
  if (n === w) return w;
  const moment = Object.prototype.hasOwnProperty.call(MEAL_MOMENTS, a.moment) ? { moment: a.moment } : {};
  return back(w, setDay(n, c.id, a.date, d => ({ ...d, meals: arr(d.meals).map(m => (m && !had.has(m.id) ? { ...m, late: now, ...moment } : m)) })), c, a.date, now);
});
/** Retire un repas d'un jour passé : `{ clientId, date, mealId }`. */
export const dropPastMeal = safe((w, a, now) => {
  const c = clientOf(w, a.clientId);
  return c && inWeek(c, a.date, now) ? back(w, removeMeal(w, a, now), c, a.date, now) : w;
});
/** Habitude d'un jour passé, faite ou pas : `{ clientId, date, habit, done }`. */
export const setPastHabit = safe((w, a, now) => {
  const c = clientOf(w, a.clientId);
  return c && inWeek(c, a.date, now) ? back(w, setHabit(w, a, now), c, a.date, now) : w;
});

/**
 * Nuit et énergie d'un jour passé : `{ clientId, date, sleep?, energy?, sleepH? }` (1 à 3 ; heures de 0 à 16). Ce qui n'est
 * pas donné reste. Une douleur notée ce jour-là ne s'efface jamais ici.
 */
export const setPastForm = safe((w, a, now) => {
  const c = clientOf(w, a.clientId);
  const note = (/** @type {unknown} */ v) => v === 1 || v === 2 || v === 3;
  if (!c || !inWeek(c, a.date, now)) return w;
  if ((a.sleep !== undefined && !note(a.sleep)) || (a.energy !== undefined && !note(a.energy))) return w;
  if (a.sleepH !== undefined && !(isNum(a.sleepH) && a.sleepH >= 0 && a.sleepH <= 16)) return w;
  /** @type {any} */
  const patch = {};
  if (a.sleep !== undefined) patch.sleep = a.sleep;
  if (a.energy !== undefined) patch.energy = a.energy;
  if (a.sleepH !== undefined) patch.sleepH = Math.round(a.sleepH * 4) / 4;
  const r = /** @type {any} */ ((daysOf(w, c.id)[a.date] || {}).readiness);
  if (!Object.keys(patch).some(k => !r || r[k] !== patch[k])) return w;
  // Forme déjà remplie ce jour-là : on la corrige. Sinon : notée après coup (elle ne dit rien d'une douleur).
  const next = r && isNum(r.sleep) && !r.late ? { ...r, ...patch } : { at: r && isNum(r.at) ? r.at : at(a.date, 12, 0, zoneOn(c, a.date)), ...(r || {}), ...patch, late: now };
  return back(w, setDay(w, c.id, a.date, d => ({ ...d, readiness: next })), c, a.date, now);
});

/**
 * Douleur d'un jour passé : `{ clientId, date, zone, score, note? }`. Elle s'ajoute à celles de ce jour-là (une par zone, la
 * plus forte d'abord) et ne baisse jamais une douleur déjà notée : c'est l'élève qui dira aujourd'hui comment ça va (la
 * douleur se suit les jours d'après, `painToFollow`). Rien n'est adapté : la séance de ce jour-là est passée. `score: 0` :
 * « aucune », seulement si rien n'était noté.
 */
export const reportPastPain = safe((w, a, now) => {
  const c = clientOf(w, a.clientId);
  if (!c || !inWeek(c, a.date, now) || !isNum(a.score) || a.score < 0 || a.score > 10) return w;
  const score = Math.round(a.score), day = daysOf(w, c.id)[a.date] || /** @type {any} */ ({}), r = /** @type {any} */ (day.readiness), threshold = rulesOf(w, c.id).painThreshold;
  const stamp = { at: r && isNum(r.at) ? r.at : at(a.date, 12, 0, zoneOn(c, a.date)) };
  if (score === 0) return r && r.pain !== undefined ? w : back(w, setDay(w, c.id, a.date, d => ({ ...d, readiness: { late: now, ...stamp, ...(r || {}), pain: null } })), c, a.date, now);
  if (!isZone(a.zone)) return w;
  const note = cleanText(a.note, 500), cur = painListOf(r).find(p => p.zone === a.zone) || null;
  if (cur && cur.score >= score && (!note || cur.note === note)) return w;
  const one = /** @type {import("./readiness.js").Pain} */ ({ zone: a.zone, score: Math.max(score, cur ? cur.score : 0), ...(note ? { note } : {}) });
  const next = withPains(/** @type {any} */ ({ ...(r ? {} : { late: now }), ...stamp, ...(r || {}) }), [one], daysOf(w, c.id), a.date, threshold);
  let n = setDay(w, c.id, a.date, d => ({ ...d, readiness: next }));
  const severe = isSeverePain(one.score, note || (cur && cur.note));
  if (score >= limitOf(painListOf(next).find(p => p.zone === a.zone) || one, threshold) || severe) {
    const text = `${severe ? "Douleur forte" : "Douleur"} ${zoneAu(a.zone)} (${one.score}/10) signalée pour ${fmtLong(a.date)}.${note ? ` Note ${deNom(c.firstName)} : « ${note} »` : ""}`;
    n = addMessage(n, { clientId: c.id, from: "app", at: now, kind: "evenement", text, ref: { type: "alerte", id: `pain_${a.date}_${a.zone}`, label: `Douleur ${zoneAu(a.zone)}` } }, now);
  }
  return back(w, heardPain(n, c, [{ note }], now), c, a.date, now);
});

/** Séances prévues et pas faites, qu'on peut encore dire « faites » : d'hier au plus ancien (en présentiel, c'est le coach qui note). @param {World} w @param {string} clientId @param {number} now @param {{ days: any[] }} ag agenda de l'élève */
export function missedDays(w, clientId, now, ag) {
  const open = new Set(backDays(w, clientId, now));
  return (ag && Array.isArray(ag.days) ? ag.days : []).filter(d => d && open.has(d.date) && d.kind === "seance" && d.status === "manquee" && (!d.sick || d.stop) && !d.absent && !d.before && !d.madeUp).reverse();
}
