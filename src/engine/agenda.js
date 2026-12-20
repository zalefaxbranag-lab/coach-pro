// @ts-check
/**
 * Agenda : ce que chaque jour est pour un élève. Une seule source pour l'app élève, la fiche du coach, les bilans
 * et le simulateur. Logique reprise de v15 :
 * - les séances se font dans l'ordre du programme, par « tours » (une séance refaite avant la fin d'un tour en ouvre un
 *   nouveau ; une séance n'est jamais perdue en changeant d'ordre) ;
 * - une séance ratée suit la règle du coach (décaler, sauter, rattraper le week-end) ;
 * - niveau Essentiel : jamais plus d'une séance de retard, et après deux séances ratées, une séance express ;
 * - jamais deux séances le même jour ; une séance faite un jour de repos met en avance.
 * Pur : tout vient des arguments. Les décisions annulées par le coach ou l'élève (`opts.decisions`) inversent l'effet
 * de la règle pour le jour concerné.
 */
import { dayName } from "../lib/dates.js";
import { dn, kn, wdn, mondayDn, todayOf, normRules, dayWord, sessionOf, activeLog, countsForAgenda, isKey, clamp, isNum, programStart } from "./util.js";
import { laSeance } from "./words.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Session} Session */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").Decision} Decision */

/**
 * @typedef {{ date:string, kind:'seance'|'repos', status:'faite'|'manquee'|'prevue'|'repos'|'aujourdhui',
 *   sessionId?:string, name?:string, optional?:boolean, catchup?:boolean, express?:boolean, sick?:boolean,
 *   logId?:string, inProgress?:boolean, abandoned?:boolean, by?:'eleve'|'coach' }} AgendaDay
 */
/**
 * @typedef {{ kind:'seance_decalee'|'seance_sautee'|'rattrapage_propose'|'seance_retiree'|'seance_express',
 *   date:string, sessionId?:string, name?:string, nextId?:string, nextName?:string, toDate?:string|null,
 *   sick?:boolean }} AgendaEvent
 */
/**
 * @typedef {{ kind:'seance'|'repos'|'faite', why:string, session?:Session, sessionId?:string, name?:string,
 *   express?:boolean, optional?:boolean, inProgress?:boolean, logId?:string, sick?:boolean, paused?:boolean,
 *   abandoned?:boolean }} AgendaToday
 */
/**
 * @typedef {{ date:string, today:AgendaToday, week:AgendaDay[], next:{date:string, sessionId:string, name:string}|null,
 *   lag:number, days:AgendaDay[], events:AgendaEvent[], schedule:{mode:'fixe'|'souple', days?:number[], perWeek?:number} }} Agenda
 */
/**
 * @typedef {{ decisions?: Decision[], overrides?: Set<string>, coachName?: string, solo?: boolean }} AgendaOpts
 * coachName : prénom du coach pour les textes ; solo : mode sans coach (aucun texte ne parle d'un coach).
 */

/** Jours d'historique relus (9 semaines) et jours projetés. */
export const WINDOW = 63;
export const HORIZON = 14;
/** Types de décisions logistiques produites par l'agenda. */
export const AGENDA_KINDS = ["seance_decalee", "seance_sautee", "rattrapage_propose", "seance_retiree", "seance_express"];

/**
 * Tour de séances en cours : `a` = position de départ du tour, `done` = séances déjà faites dans ce tour (bits, par
 * position dans `ids` ; au-delà de 30 séances, les positions suivantes partagent le dernier bit, sans effet pratique).
 * @typedef {{ a:number, done:number, n:number }} Round
 */
/** @param {number} i */
const bit = i => 2 ** Math.min(i, 30);
/** @param {number} m */
const count = m => { let c = 0; for (let x = m; x > 0; x = Math.floor(x / 2)) if (x % 2) c++; return c; };
/** @param {Round|null} round @param {string} id @param {string[]} ids @returns {Round} */
function step(round, id, ids) {
  const i = ids.indexOf(id);
  const b = bit(Math.max(0, i));
  const has = !!round && Math.floor(round.done / b) % 2 === 1;
  /** @type {Round} */
  const r = !round || has ? { a: Math.max(0, i), done: b, n: 1 } : { a: round.a, done: round.done + b, n: round.n + 1 };
  if (r.n >= Math.min(ids.length, 31) || count(r.done) >= Math.min(ids.length, 31)) return { a: r.a, done: 0, n: 0 };
  return r;
}
/** @param {Round|null} round @param {string[]} ids */
function pending(round, ids) {
  const n = ids.length, a = round ? round.a : 0;
  for (let i = 0; i < n; i++) { const j = (a + i) % n; if (!round || Math.floor(round.done / bit(j)) % 2 === 0) return ids[j]; }
  return ids[a % n];
}

/**
 * Jours annulés : « AAAA-MM-JJ|type » pour chaque décision d'agenda annulée de cet élève.
 * @param {Decision[]|undefined} decisions @param {string} clientId @returns {Set<string>}
 */
export function overridesFrom(decisions, clientId) {
  const s = new Set();
  if (Array.isArray(decisions)) {
    for (const d of decisions) {
      if (d && d.clientId === clientId && d.status === "annulee" && d.data && typeof d.data.date === "string" && AGENDA_KINDS.includes(d.kind)) s.add(`${d.data.date}|${d.kind}`);
    }
  }
  return s;
}

/** Rythme lu dans le programme (repli sûr : souple, 3 par semaine). @param {Program|null|undefined} program */
export function scheduleOf(program) {
  const sc = program && program.schedule;
  if (sc && sc.mode === "fixe" && Array.isArray(sc.days)) {
    const days = [...new Set(sc.days.filter(d => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b);
    if (days.length) return { mode: /** @type {'fixe'} */ ("fixe"), days };
  }
  if (sc && sc.mode === "souple" && Number.isInteger(sc.perWeek)) return { mode: /** @type {'souple'} */ ("souple"), perWeek: clamp(sc.perWeek, 1, 7) };
  return { mode: /** @type {'souple'} */ ("souple"), perWeek: 3 };
}

/**
 * Parcourt les jours de la fenêtre (9 semaines avant aujourd'hui → 2 semaines après).
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} rules
 * @param {string} today @param {Set<string>} overrides
 */
function walk(client, program, days, rules, today, overrides) {
  /** @type {AgendaDay[]} */
  const out = [];
  /** @type {AgendaEvent[]} */
  const events = [];
  const sessions = (program && Array.isArray(program.sessions) ? program.sessions : []).filter(s => s && typeof s.id === "string");
  const ids = sessions.map(s => s.id);
  const nameOf = (/** @type {string} */ id) => { const s = sessions.find(x => x.id === id); return (s && s.name) || "Séance"; };
  const n = ids.length;
  const sc = scheduleOf(program);
  const fixed = sc.mode === "fixe";
  const trainSet = new Set(sc.mode === "fixe" ? sc.days : []);
  const perWeek = sc.mode === "souple" ? sc.perWeek : 0;
  const todayDn = dn(today);
  const sinceDn = isKey(client.since) ? Math.min(dn(client.since), todayDn + HORIZON) : todayDn;
  const startDn = Math.max(sinceDn, todayDn - WINDOW);
  // Le programme commence à son assignation : avant, rien n'est jugé avec lui (jours neutres, rotation intacte).
  const ps = programStart(client, program);
  const progDn = ps.key ? Math.min(Math.max(sinceDn, dn(ps.key)), todayDn + HORIZON) : sinceDn;
  /** Journal fait avec le programme en cours (depuis son assignation) ? @param {number} d @param {SessionLog} l */
  const ofProgram = (d, l) => d > progDn || (d === progDn && (ps.at === null || !isNum(l.startedAt) || l.startedAt >= ps.at));
  const endDn = todayDn + HORIZON;
  const active = !client.status || client.status === "actif";
  const essentiel = client.level === "essentiel";
  const hasWeekendRest = fixed && (!trainSet.has(6) || !trainSet.has(7));
  /** @param {number} d */
  const nextTrain = d => { for (let x = d + 1; x <= d + 14; x++) if (trainSet.has(wdn(x))) return kn(x); return null; };
  /** @param {number} from @param {number} until */
  const firstWeekendRest = (from, until) => { for (let x = from; x <= until; x++) if (wdn(x) >= 6 && !trainSet.has(wdn(x))) return kn(x); return null; };

  // Tour en cours avant la fenêtre : rejoué depuis les séances faites (au plus un an).
  /** @type {Round|null} */
  let round = null;
  if (n) {
    for (let d = Math.max(progDn, startDn - 366); d < startDn; d++) {
      const l = activeLog(days[kn(d)]);
      if (l && countsForAgenda(l) && ids.includes(l.sessionId) && ofProgram(d, l)) round = step(round, l.sessionId, ids);
    }
  }
  let lag = 0, miss = 0, express = false, lagToday = 0, prevSession = false, weekDn = -1, doneWeek = 0;
  /** @type {{sid:string, until:number}|null} */
  let catchup = null;
  for (let d = startDn; d <= endDn; d++) {
    const key = kn(d), day = days[key], wd = wdn(d);
    const past = d < todayDn, isToday = d === todayDn;
    if (mondayDn(d) !== weekDn) { weekDn = mondayDn(d); doneWeek = 0; }
    if (catchup && d > catchup.until) catchup = null;
    if (isToday) {
      lagToday = fixed ? lag : Math.max(0, perWeek - doneWeek - (8 - wd));
    }
    if (!active || !n) { out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false; continue; }
    const log = past || isToday ? activeLog(day) : null;
    const train = fixed && trainSet.has(wd);
    if (log && (countsForAgenda(log) || (isToday && log.status === "en_cours"))) {
      const mine = ofProgram(d, log);
      const sid = ids.includes(log.sessionId) ? log.sessionId : null;
      const inProgress = log.status === "en_cours" && isToday;
      /** @type {AgendaDay} */
      const e = { date: key, kind: "seance", status: inProgress ? "aujourdhui" : "faite", sessionId: log.sessionId, name: log.name || (sid ? nameOf(sid) : "Séance"), logId: log.id, by: log.by === "coach" ? "coach" : "eleve" };
      if (inProgress) e.inProgress = true;
      if (log.status === "abandonnee") e.abandoned = true;
      out.push(e);
      // Séance d'avant l'assignation (ancien programme) : elle reste faite, sans compter pour le nouveau.
      if (mine) {
        if (fixed) {
          if (catchup && !train && sid === catchup.sid) catchup = null;
          else if (!train) lag -= 1;
        }
        if (sid) round = step(round, sid, ids);
        miss = 0; express = false;
      }
      doneWeek++; prevSession = true;
      continue;
    }
    if (d < progDn) { out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false; continue; }
    if (fixed) {
      const catchDay = !!catchup && !train && wd >= 6 && d <= catchup.until;
      if (past) {
        if (!train) { out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false; continue; }
        const pid = pending(round, ids), pname = nameOf(pid);
        const sick = !!(day && day.sick);
        /** @type {AgendaDay} */
        const e = { date: key, kind: "seance", status: "manquee", sessionId: pid, name: pname };
        if (sick) e.sick = true;
        let rule = rules.missed;
        if (overrides.has(`${key}|seance_decalee`)) rule = "sauter";
        else if (overrides.has(`${key}|seance_sautee`)) rule = "decaler";
        else if (overrides.has(`${key}|rattrapage_propose`)) rule = "sauter";
        if (rule === "rattraper_weekend" && (!hasWeekendRest || catchup)) rule = "sauter";
        const toDate = nextTrain(d);
        if (rule === "decaler") {
          lag += 1;
          events.push({ kind: "seance_decalee", date: key, sessionId: pid, name: pname, toDate, sick });
          if (essentiel && lag > 1 && !overrides.has(`${key}|seance_retiree`)) {
            round = step(round, pid, ids);
            lag = 1;
            const nid = pending(round, ids);
            events.push({ kind: "seance_retiree", date: key, sessionId: pid, name: pname, nextId: nid, nextName: nameOf(nid), toDate });
          }
        } else if (rule === "sauter") {
          round = step(round, pid, ids);
          const nid = pending(round, ids);
          events.push({ kind: "seance_sautee", date: key, sessionId: pid, name: pname, nextId: nid, nextName: nameOf(nid), toDate, sick });
        } else {
          round = step(round, pid, ids);
          const until = wd >= 6 ? mondayDn(d) + 13 : mondayDn(d) + 6;
          catchup = { sid: pid, until };
          events.push({ kind: "rattrapage_propose", date: key, sessionId: pid, name: pname, toDate: firstWeekendRest(d + 1, until), sick });
        }
        if (!sick) {
          miss += 1;
          if (essentiel && miss >= 2 && !express && !overrides.has(`${key}|seance_express`)) {
            express = true;
            events.push({ kind: "seance_express", date: key, toDate: nextTrain(d), sessionId: pending(round, ids), name: nameOf(pending(round, ids)) });
          }
        }
        out.push(e); prevSession = false; continue;
      }
      // Aujourd'hui (rien de commencé) ou jours à venir : projection, chaque séance prévue est supposée faite.
      if (train || catchDay) {
        if (isToday && day && day.sick) { out.push({ date: key, kind: "repos", status: "repos", sick: true }); prevSession = false; continue; }
        if (catchDay && catchup) {
          out.push({ date: key, kind: "seance", status: isToday ? "aujourdhui" : "prevue", sessionId: catchup.sid, name: nameOf(catchup.sid), optional: true, catchup: true });
          catchup = null; // proposé une seule fois dans la projection
          prevSession = true; continue;
        }
        const pid = pending(round, ids);
        /** @type {AgendaDay} */
        const e = { date: key, kind: "seance", status: isToday ? "aujourdhui" : "prevue", sessionId: pid, name: nameOf(pid) };
        if (express) e.express = true;
        out.push(e);
        round = step(round, pid, ids); express = false; prevSession = true; doneWeek++;
        continue;
      }
      out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false; continue;
    }
    // Rythme souple : « n séances par semaine, quand tu peux ». Rien n'est « raté » au jour le jour.
    if (past) { out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false; continue; }
    if (isToday && day && day.sick) { out.push({ date: key, kind: "repos", status: "repos", sick: true }); prevSession = false; continue; }
    const left = mondayDn(d) + 7 - d, r = perWeek - doneWeek;
    if (r > 0 && (r >= left || !prevSession)) {
      const pid = pending(round, ids);
      out.push({ date: key, kind: "seance", status: isToday ? "aujourdhui" : "prevue", sessionId: pid, name: nameOf(pid) });
      round = step(round, pid, ids); doneWeek++; prevSession = true;
    } else {
      out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false;
    }
  }
  return { out, events, lag: lagToday, sc, startDn, sessions };
}

/**
 * Agenda d'un élève à l'instant now (dans son fuseau, journée à 4 h).
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} rules
 * @param {number} now @param {AgendaOpts} [opts]
 * @returns {Agenda}
 */
export function agenda(client, program, days, rules, now, opts = {}) {
  const R = normRules(rules);
  const today = todayOf(client, now);
  const overrides = opts.overrides || overridesFrom(opts.decisions, client.id);
  // Mémo : mêmes objets (élève, programme, journal) et mêmes réglages → même agenda (le monde est immuable).
  const key = `${client.id}|${today}|${R.missed}|${[...overrides].sort().join(",")}`;
  const memo = days && typeof days === "object" ? memoOf(days) : null;
  const hit = memo && memo.get(key);
  if (hit && hit.client === client && hit.program === (program || null)) return voiced(copyAgenda(hit.result), opts);
  const result = compute(client, program, days, R, today, overrides);
  if (memo) { if (memo.size > 16) memo.clear(); memo.set(key, { client, program: program || null, result }); }
  return voiced(copyAgenda(result), opts);
}

const NO_PROGRAM = "Pas encore de programme.";
/**
 * Textes qui dépendent de qui suit l'élève : le coach (prénom connu), personne (solo), ou inconnu (neutre).
 * @param {Agenda} a @param {AgendaOpts} opts
 */
function voiced(a, opts) {
  if (a.today.why === NO_PROGRAM) {
    if (opts.solo) a.today.why = "Pas encore de programme : choisis-en un dans Séances.";
    else if (opts.coachName) a.today.why = `Pas encore de programme : ${opts.coachName} le prépare.`;
  }
  return a;
}

/** @type {WeakMap<object, Map<string, {client:Client, program:Program|null, result:Agenda}>>} */
const MEMO = new WeakMap();
/** @param {object} days */
function memoOf(days) {
  let m = MEMO.get(days);
  if (!m) { m = new Map(); MEMO.set(days, m); }
  return m;
}
/** Copie de surface : l'appelant peut trier ou compléter les listes sans toucher au mémo. @param {Agenda} a @returns {Agenda} */
const copyAgenda = a => ({ ...a, today: { ...a.today }, week: a.week.slice(), days: a.days.slice(), events: a.events.slice(), schedule: { ...a.schedule }, next: a.next ? { ...a.next } : null });

/**
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} R
 * @param {string} today @param {Set<string>} overrides @returns {Agenda}
 */
function compute(client, program, days, R, today, overrides) {
  const w = walk(client, program || null, days || {}, R, today, overrides);
  const todayDn = dn(today);
  // Une entrée par jour, de startDn à la fin de l'horizon : le jour d se lit à l'indice d − startDn.
  /** @param {number} d */
  const at = d => { const e = d >= w.startDn ? w.out[d - w.startDn] : undefined; return e && e.date === kn(d) ? e : undefined; };
  const monday = mondayDn(todayDn);
  /** @type {AgendaDay[]} */
  const week = [];
  for (let d = monday; d < monday + 7; d++) week.push(at(d) || { date: kn(d), kind: "repos", status: "repos" });
  const nextE = w.out.find(e => e.date > today && e.kind === "seance" && !e.optional && e.sessionId);
  const next = nextE && nextE.sessionId ? { date: nextE.date, sessionId: nextE.sessionId, name: nextE.name || "Séance" } : null;
  const td = at(todayDn) || { date: today, kind: "repos", status: "repos" };
  const active = !client.status || client.status === "actif";
  const nSessions = w.sessions.length;
  /** @type {AgendaToday} */
  let t;
  if (!active) {
    t = { kind: "repos", paused: true, why: client.status === "termine" ? "Suivi terminé. Ton historique reste à toi." : "Suivi en pause : rien de prévu pour l'instant." };
  } else if (!nSessions) {
    t = { kind: "repos", why: NO_PROGRAM };
  } else if (td.inProgress) {
    t = { kind: "seance", inProgress: true, sessionId: td.sessionId, name: td.name, logId: td.logId, why: `Séance en cours : ${td.name}.` };
  } else if (td.status === "faite") {
    t = td.abandoned
      ? { kind: "faite", abandoned: true, sessionId: td.sessionId, name: td.name, logId: td.logId, why: "Séance arrêtée en route aujourd'hui. Repose-toi, on reprend à la prochaine." }
      : { kind: "faite", sessionId: td.sessionId, name: td.name, logId: td.logId, why: `Séance faite aujourd'hui : ${td.name}. Bravo !` };
  } else if (td.sick) {
    const nx = next ? ` Prochaine séance ${dayWord(next.date, today)} : ${next.name}.` : "";
    t = { kind: "repos", sick: true, why: `Tu es malade : repos aujourd'hui, on reprend quand ça va mieux.${nx}` };
  } else if (td.kind === "seance") {
    const name = td.name || "Séance";
    let why = `Séance du jour : ${name}.`;
    if (td.optional) {
      const ev = [...w.events].reverse().find(e => e.kind === "rattrapage_propose" && e.sessionId === td.sessionId);
      why = ev ? `Tu as raté ${dayWord(ev.date, today)} : tu peux rattraper ${laSeance(name)} aujourd'hui, si tu veux.` : `Rattrapage possible aujourd'hui : ${name}, si tu veux.`;
    } else if (td.express) {
      why = "Deux séances ratées : on reprend en douceur avec une séance express de 20 min.";
    } else {
      const ev = [...w.events].reverse().find(e => e.kind === "seance_decalee" && e.sessionId === td.sessionId && e.date >= kn(todayDn - 7));
      if (ev) why = `Tu as raté ${dayWord(ev.date, today)} : ${laSeance(name)} passe à aujourd'hui.`;
    }
    t = { kind: "seance", sessionId: td.sessionId, name, why };
    if (td.express) t.express = true;
    if (td.optional) t.optional = true;
  } else {
    let why = next ? `Repos aujourd'hui. Prochaine séance ${dayWord(next.date, today)} : ${next.name}.` : "Repos aujourd'hui.";
    if (w.sc.mode === "souple") {
      const done = week.filter(e => e.date < today && e.status === "faite").length;
      if (done >= (w.sc.perWeek || 3)) why = `Tes ${w.sc.perWeek} séances de la semaine sont faites : repos !`;
      else if (next && next.date === kn(todayDn + 1)) why = "Récupération aujourd'hui. Prochaine séance demain.";
    }
    t = { kind: "repos", why };
  }
  if (t.sessionId) {
    const s = sessionOf(program, t.sessionId);
    if (s) t.session = s;
  }
  return { date: today, today: t, week, next, lag: w.lag, days: w.out, events: w.events, schedule: w.sc };
}

/** Nom de jour d'une clé (« mardi »). @param {string} key */
export const weekdayName = key => dayName(wdn(dn(key)));
