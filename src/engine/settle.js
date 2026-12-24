// @ts-check
/**
 * Un jour passé vient de changer : séance notée après coup, série corrigée, pesée ou repas repris, séance oubliée close
 * (VE-12). Ce qui se calcule à chaque lecture suit tout seul : moyennes, tendance, cible de calories, alerte de perte
 * rapide, agenda, courbes, charges de la prochaine séance, chiffres des bilans pas encore validés (`freshCheckin`).
 * Reste ce que le monde GARDE, écrit d'après l'ancienne valeur ; `settle` le remet d'accord :
 * - les marques « record » des séries faites depuis (`pr`) ;
 * - les hausses et les baisses de charge décidées après ces séances (l'accord ou le refus du coach reste le sien) ;
 * - les décisions de l'agenda : « la séance B passe à vendredi » n'a plus lieu d'être si elle a été faite mercredi ;
 * - les propositions des bilans pas encore validés (calories, volume, semaine allégée) ;
 * - les chiffres cités dans le fil (« Séance faite : …, 14 séries. Un record : … »).
 * Un bilan validé ne bouge pas ; une décision que l'ancien monde n'expliquait déjà plus non plus. Pur : aucune horloge.
 */
import { setDay } from "../lib/store.js";
import { agenda, AGENDA_KINDS } from "./agenda.js";
import { weeklyCheckin } from "./checkin.js";
import { foodTalk } from "./food-talk.js";
import { progressionDecisions, syncAgendaDecisions, proposalDecision } from "./decisions.js";
import { mainItemsOf, beatsRecord, bestsBeforeSet } from "./progression.js";
import { recordsOfSets, recordsSentence } from "./records.js";
import { painListOf } from "./readiness.js";
import { activityEnd, logSetCounts, setsWords, warmWord } from "./session.js";
import { arr, decisionOf, patchDecision } from "./ops.js";
import { clientOf, daysOf, programFor, rulesOf, todayOf, sessionOfLog, logsOf, setsOf, logDays, gap, shift, dn, isKey } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").SetLog} SetLog */
/** @typedef {import("../lib/types.js").Decision} Decision */
/**
 * Ce qui a changé dans les séances entre deux mondes : lignes de programme et exercices touchés, journaux touchés.
 * @typedef {{ items: Set<string>, exercises: Set<string>, logs: Set<string> }} Touched
 */

/** Une séance restée ouverte se propose (« Garder ce que j'ai fait ») sept jours ; ensuite, elle se clôt seule. */
export const FORGOTTEN_DAYS = 7;

/** Patch d'un journal. @param {World} w @param {string} clientId @param {string} date @param {string} logId @param {(l: SessionLog) => SessionLog} fn */
export const patchLog = (w, clientId, date, logId, fn) => setDay(w, clientId, date, d => {
  const i = logsOf(d).findIndex(l => l.id === logId);
  if (i < 0) return d;
  const sessions = logsOf(d).slice();
  const next = fn(sessions[i]);
  if (next === sessions[i]) return d;
  sessions[i] = next;
  return { ...d, sessions };
});

/** @param {Record<string, Day>} a @param {Record<string, Day>} b @returns {Touched} */
function touchedBy(a, b) {
  /** @type {Touched} */
  const t = { items: new Set(), exercises: new Set(), logs: new Set() };
  /** @param {SetLog} s */
  const add = s => { t.items.add(s.itemId); if (s.exerciseId) t.exercises.add(s.exerciseId); };
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[k] === b[k]) continue;
    // Douleur signalée après coup : une séance faite ce jour-là ne monte plus les exercices de la zone.
    if (JSON.stringify(painListOf(a[k] && a[k].readiness)) !== JSON.stringify(painListOf(b[k] && b[k].readiness))) for (const l of logsOf(b[k])) { t.logs.add(l.id); setsOf(l).forEach(add); }
    if (a[k] && b[k] && a[k].sessions === b[k].sessions) continue;
    const was = new Map(logsOf(a[k]).map(l => [l.id, l])), is = new Map(logsOf(b[k]).map(l => [l.id, l]));
    for (const id of new Set([...was.keys(), ...is.keys()])) {
      const x = was.get(id), y = is.get(id);
      if (x === y || (x && y && x.sets === y.sets && x.status === y.status)) continue;
      t.logs.add(id);
      const sx = x ? setsOf(x) : [], sy = y ? setsOf(y) : [];
      // Journal ajouté, retiré ou clos : toutes ses séries ; sinon, celles qui diffèrent.
      const whole = !x || !y || x.status !== y.status;
      const seen = new Set(sx.map(s => JSON.stringify(s))), now = new Set(sy.map(s => JSON.stringify(s)));
      for (const s of sx) if (whole || !now.has(JSON.stringify(s))) add(s);
      for (const s of sy) if (whole || !seen.has(JSON.stringify(s))) add(s);
    }
  }
  return t;
}

/**
 * Marques « record » des séries faites depuis `from` sur les exercices touchés : une charge corrigée de 200 à 20 kg n'est
 * plus un record, et n'en cache plus un autre. Une série déjà marquée reste jugée comme principale, même si le programme
 * a changé depuis. @param {World} w @param {string} clientId @param {string} from @param {Touched} t @returns {World}
 */
function settleRecords(w, clientId, from, t) {
  const days = daysOf(w, clientId);
  let out = w;
  for (const e of logDays(days)) {
    if (e.key < from) break;
    for (const l of logsOf(e.day)) {
      if (!setsOf(l).some(s => s.exerciseId && t.exercises.has(s.exerciseId))) continue;
      const mains = mainItemsOf(sessionOfLog(w, clientId, l));
      let hit = false;
      const sets = setsOf(l).map(s => {
        if (!s.exerciseId || !t.exercises.has(s.exerciseId)) return s;
        const pr = (mains.has(s.itemId) || s.pr === true) && beatsRecord(s, bestsBeforeSet(days, e.key, s.exerciseId, s.at, s));
        if (pr === (s.pr === true)) return s;
        hit = true;
        const { pr: _, ...rest } = s;
        return pr ? { ...rest, pr: true } : rest;
      });
      if (hit) out = patchLog(out, clientId, e.key, l.id, x => ({ ...x, sets }));
    }
  }
  return out;
}

/** Le coach (ou l'élève) s'est prononcé sur cette décision. @param {Decision} d */
const decided = d => d.status === "approuvee" || d.status === "refusee" || d.status === "annulee";
/** Même changement de charge ? @param {Decision} a @param {Decision} b */
const sameMove = (a, b) => a.title === b.title && a.why === b.why && a.kind === b.kind;

/**
 * Hausses et baisses de charge décidées après les séances faites depuis `from`, refaites pour les exercices touchés :
 * comme si la bonne valeur avait été notée tout de suite. Un avis déjà donné reste (« Léa préfère garder la même
 * charge »), sur les nouveaux chiffres ; une hausse que plus rien n'explique s'en va.
 * @param {World} w @param {string} clientId @param {string} from @param {Touched} t @param {number} now @returns {World}
 */
function settleRaises(w, clientId, from, t, now) {
  /** @type {{ date: string, log: SessionLog }[]} */
  const logs = [];
  for (const e of logDays(daysOf(w, clientId))) {
    if (e.key < from) break;
    logs.unshift(...logsOf(e.day).filter(l => l.status === "faite" || l.status === "abandonnee").map(log => ({ date: e.key, log })));
  }
  const ids = new Set([...logs.map(x => x.log.id), ...t.logs]);
  const touches = (/** @type {Decision} */ d) => t.items.has(d.data.itemId) || (!!d.data.exerciseId && t.exercises.has(d.data.exerciseId));
  const isRaise = (/** @type {Decision} */ d) => !!d && d.clientId === clientId && d.family === "progression" && !!d.data;
  const mine = (/** @type {Decision} */ d) => isRaise(d) && ids.has(d.data.logId) && touches(d);
  const old = arr(w.decisions);
  let x = { ...w, decisions: old.filter(d => !mine(d)) };
  for (const l of logs) x = progressionDecisions(x, clientId, l.date, l.log.id, now);
  const next = new Map(x.decisions.map(d => [d.id, d])), had = new Set(old.map(d => d && d.id));
  /** L'exercice refait depuis : sa décision n'est plus une nouvelle. @param {Decision} d */
  const outdated = d => { const i = logs.findIndex(l => l.log.id === d.data.logId); return logs.slice(i + 1).some(l => setsOf(l.log).some(s => s.itemId === d.data.itemId)); };
  /** @type {Decision[]} */
  const out = [];
  for (const d of old) {
    if (!isRaise(d) || !touches(d)) { out.push(d); continue; }
    const n = next.get(d.id);
    if (!n) continue; // plus de hausse, ou proposition d'avant close par une séance refaite depuis
    out.push(!mine(d) || sameMove(n, d) ? d : { ...n, at: d.at, status: decided(d) || n.kind === d.kind ? d.status : n.status });
  }
  for (const d of x.decisions) if (!had.has(d.id) && touches(d) && !outdated(d)) out.push(d);
  return out.length === old.length && out.every((d, i) => d === old[i]) ? w : { ...w, decisions: out };
}

/** @param {World} w @param {string} clientId @param {number} now @returns {Set<string>} */
function agendaEvents(w, clientId, now) {
  const c = clientOf(w, clientId), p = programFor(w, clientId);
  if (!c || !p || (c.status && c.status !== "actif")) return new Set();
  return new Set(agenda(c, p, daysOf(w, clientId), rulesOf(w, clientId), now, { decisions: w.decisions }).events.map(e => `${e.date}|${e.kind}|${e.sessionId || ""}`));
}
/**
 * Décisions de l'agenda : celles qu'un jour repris rend fausses s'en vont (« Pas faite mercredi : la séance B passe à
 * vendredi »), les nouvelles arrivent. @param {World} before @param {World} w @param {string} clientId @param {number} now
 */
function settleAgenda(before, w, clientId, now) {
  const was = agendaEvents(before, clientId, now), is = agendaEvents(w, clientId, now);
  const gone = (/** @type {Decision} */ d) => {
    if (!d || d.clientId !== clientId || d.status !== "appliquee" || !AGENDA_KINDS.includes(d.kind) || !d.data) return false;
    const k = `${d.data.date}|${d.kind}|${d.data.sessionId || ""}`;
    return was.has(k) && !is.has(k);
  };
  const n = arr(w.decisions).some(gone) ? { ...w, decisions: w.decisions.filter(d => !gone(d)) } : w;
  return syncAgendaDecisions(n, clientId, now);
}

/**
 * Propositions des bilans pas encore validés : celles que la bonne valeur ne justifie plus s'en vont (« −150 kcal, poids
 * stable » sur une pesée fausse), les autres prennent les bons chiffres. Déjà tranchée par le coach : elle reste. `from` : le jour
 * qui a changé ; null : tous les bilans ouverts (`settleWaist`). `only` : seulement ces bilans-là.
 * @param {World} before @param {World} w @param {string} clientId @param {string|null} from @param {number} now
 * @param {(chk: import("../lib/types.js").Checkin) => boolean} [only] @returns {World}
 */
function settleProposals(before, w, clientId, from, now, only) {
  const c = clientOf(w, clientId), p = programFor(w, clientId);
  if (!c || !p) return w;
  let n = w;
  // Calories et volume : une seule proposition de chaque, celle du dernier bilan (`supersede`, proposals.js).
  const last = arr(w.checkins).reduce((m, k) => (k && k.clientId === clientId && isKey(k.week) && k.week > m ? k.week : m), "");
  for (const chk of arr(w.checkins)) {
    if (!chk || chk.clientId !== clientId || chk.status !== "a_valider" || !isKey(chk.week)) continue;
    // Une proposition lit la semaine revue et les trois d'avant (tendance du poids, semaines complètes).
    if (from && (from > shift(chk.week, 6) || gap(from, chk.week) > 28)) continue;
    if (only && !only(chk)) continue;
    const idOf = (/** @type {string} */ kind) => `dec_${clientId}_${kind}_${chk.week}`;
    const kinds = ["calories", "semaine_allegee", "volume"];
    const decisions = arr(n.decisions).filter(d => d && !kinds.some(k => d.id === idOf(k)));
    const read = (/** @type {World} */ x) => weeklyCheckin(c, p, daysOf(x, clientId), chk.week, rulesOf(x, clientId), now, { decisions, talk: foodTalk(x, c, now) }).proposals;
    const was = read(before), is = read(n);
    let ids = arr(chk.proposals);
    for (const kind of kinds) {
      const a = was.find(x => x.kind === kind), b = is.find(x => x.kind === kind);
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      const id = idOf(kind), cur = decisionOf(n, id);
      if (cur && cur.status !== "proposee") continue;
      if (!b) { n = { ...n, decisions: arr(n.decisions).filter(d => d.id !== id) }; ids = ids.filter(x => x !== id); }
      else if (cur) n = patchDecision(n, id, { title: b.title, why: b.why, rule: b.rule, data: b.data });
      else if (chk.week === last || kind === "semaine_allegee") { n = proposalDecision(n, clientId, b, chk.week, now); ids = [...ids, id]; }
    }
    if (ids !== chk.proposals) n = { ...n, checkins: arr(n.checkins).map(x => (x === chk ? { ...chk, proposals: ids } : x)) };
  }
  return n;
}

/**
 * Un tour de taille vient de changer, quel que soit son jour : « −150 kcal, poids stable » s'en va si la taille baisse, et revient si le
 * chiffre était faux (`waistShift`). @param {World} before @param {World} w @param {string} clientId @param {number} now
 */
export const settleWaist = (before, w, clientId, now) => settleProposals(before, w, clientId, null, now);

/**
 * Des journées d'un élève arrivent de son téléphone, resté sans réseau (src/sync) : le bilan préparé ici sans elles prend les bonnes
 * propositions. Un bilan qui arrive avec ses journées a déjà les siennes ; records, hausses, agenda et fil aussi (`settle`, là-bas).
 * @param {World} before @param {World} after @param {string} clientId @param {number} now @returns {World}
 */
export function settleArrived(before, after, clientId, now) {
  const a = daysOf(before, clientId), b = daysOf(after, clientId);
  if (a === b || !clientOf(before, clientId)) return after;
  let from = "";
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k] && (!from || k < from)) from = k;
  const here = new Set(arr(before.checkins).map(k => k && k.id));
  return from ? settleProposals(before, after, clientId, from, now, chk => here.has(chk.id)) : after;
}

/** Records d'une séance, dits comme dans le fil. @param {SessionLog} l */
const recordsSaid = l => recordsSentence(recordsOfSets(setsOf(l))).replace(/\.$/, " !");
/**
 * Fil : les événements d'une séance dont les séries ou les records ont changé citent les bons chiffres.
 * @param {World} before @param {World} w @param {string} clientId @returns {World}
 */
function settleThread(before, w, clientId) {
  const a = daysOf(before, clientId), b = daysOf(w, clientId);
  /** @type {Map<string, (t: string) => string>} */
  const fix = new Map();
  for (const k of Object.keys(b)) {
    if (a[k] === b[k]) continue;
    for (const y of logsOf(b[k])) {
      const x = logsOf(a[k]).find(l => l.id === y.id);
      // Reprise par le coach (`was`, left-open.js) : ce que l'élève en avait dit à ce moment-là reste vrai.
      if (!x || x === y || x.sets === y.sets || x.was || y.was) continue;
      const did = (/** @type {World} */ m, /** @type {SessionLog} */ l) => setsWords(logSetCounts(m, clientId, l), warmWord(l));
      const d0 = did(before, x), d1 = did(w, y), r0 = recordsSaid(x), r1 = recordsSaid(y);
      if (d0 === d1 && r0 === r1) continue;
      fix.set(y.id, t => {
        let s = d0 && d1 ? t.replace(d0, d1) : t;
        if (r0 && s.includes(` ${r0}`)) s = s.replace(` ${r0}`, r1 ? ` ${r1}` : "");
        else if (!r0 && r1 && s.includes(d1)) s = `${s} ${r1}`;
        return s;
      });
    }
  }
  if (!fix.size) return w;
  const old = new Set(arr(before.messages)); // un message qui vient d'être écrit a déjà les bons chiffres
  let hit = false;
  const messages = arr(w.messages).map(m => {
    const f = m && old.has(m) && m.clientId === clientId && m.from === "app" && m.kind === "evenement" && m.ref && m.ref.type === "seance" ? fix.get(m.ref.id) : undefined;
    const text = f && typeof m.text === "string" ? f(m.text) : m && m.text;
    if (!f || text === m.text) return m;
    hit = true;
    return { ...m, text };
  });
  return hit ? { ...w, messages } : w;
}

/**
 * Remet d'accord ce que le monde garde après un changement dans une journée passée de cet élève.
 * `by` : l'élève vient de le faire (il a noté quelque chose aujourd'hui : `day.backAt`, lu par la dernière activité, sinon
 * « n'a rien noté depuis 4 jours » le jour même où tout est repris) ; absent : c'est l'app (séance oubliée close).
 * @param {World} before  monde d'avant @param {World} after  monde où la journée a changé
 * @param {string} clientId @param {string} from  premier jour changé @param {number} now @param {{ by?: 'eleve' }} [opts]
 * @returns {World}
 */
export function settle(before, after, clientId, from, now, opts = {}) {
  if (after === before) return before;
  const c = clientOf(after, clientId);
  if (!c) return after;
  const t = touchedBy(daysOf(before, clientId), daysOf(after, clientId));
  let w = after;
  if (t.exercises.size) w = settleRecords(w, clientId, from, t);
  if (t.logs.size) w = settleRaises(w, clientId, from, t, now);
  w = settleAgenda(before, w, clientId, now);
  w = settleProposals(before, w, clientId, from, now);
  w = settleThread(before, w, clientId);
  const today = todayOf(c, now);
  return opts.by === "eleve" && from < today ? setDay(w, clientId, today, d => ({ ...d, backAt: now })) : w;
}

/**
 * Séances laissées ouvertes depuis plus de sept jours (synchronisation) : elles ne sont plus « En cours » pour toujours.
 * Chacune se clôt à sa dernière série, à son jour, comme « Garder ce que j'ai fait » (ses séries comptent) ; sans aucune
 * série, elle ne compte pour rien. Rien à clore : même monde.
 * @param {World} world @param {string} clientId @param {number} now @returns {World}
 */
export function closeForgotten(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return world;
  const limit = dn(todayOf(c, now)) - FORGOTTEN_DAYS;
  let w = world, first = "";
  for (const e of logDays(daysOf(world, clientId))) {
    if (e.d >= limit) continue;
    const list = /** @type {SessionLog[]} */ (e.day.sessions);
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      if (!l || l.status !== "en_cours") continue;
      const endedAt = setsOf(l).length ? activityEnd(l, now) : l.startedAt;
      w = patchLog(w, clientId, e.key, l.id, x => ({ ...x, status: "abandonnee", endedAt }));
      first = e.key; // du plus récent au plus ancien : le dernier vu est le premier jour changé
    }
  }
  return first ? settle(world, w, clientId, first, now) : world;
}
