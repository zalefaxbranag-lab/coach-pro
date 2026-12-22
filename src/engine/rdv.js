// @ts-check
/**
 * Le rendez-vous d'un jour, gardé quand le planning change (V5C-01). Une séance avec le coach prévue un jour, et que personne n'a
 * notée, attend une réponse (presence.js). Un autre programme « tout de suite », « Revenir à… », d'autres jours : le planning
 * d'aujourd'hui ne dit plus rien de ce jour-là, la question se taisait et l'argent dû avec. Le jour garde donc lui-même ce qui y était
 * prévu : `day.rdv`, `{ programId, sessionId, name, or? }` (`or` : l'autre programme qui l'avait prévu aussi).
 * - `keepRdv` : celui d'aujourd'hui, quand un geste du coach le retire du planning. L'app l'annonçait depuis le matin : demain, la
 *   question se pose. Programme commencé aujourd'hui : rien à garder, un essai repris le jour même ne laisse aucune trace. Un autre
 *   format vaut, lui, dès aujourd'hui (C17) : la feuille le dit avant (« si elle a eu lieu, note-la d'abord »).
 * - `askedAside` : ceux des jours passés avec un programme quitté sans qu'aucune séance n'y ait été notée (program-back.js).
 * - Un jour où rien n'était prévu ne devient jamais une question.
 * - La séance se note avec le programme de ce jour-là (`programOn`), ou l'autre (`programsOn`), et la fiche montre « Pas notée »
 *   (`withRdv`), comme avant le changement.
 * Pur : tout vient des arguments.
 */
import { setDay } from "../lib/store.js";
import { AWAY_MAX, todayPlanned, unnotedOf } from "./presence.js";
import { moveAt, scheduleAt } from "./agenda.js";
import { excusedBy } from "./excused.js";
import { leftLog } from "./left-open.js";
import { clientOf, daysOf, dn, hasCounted, inPersonOn, isKey, programFor, programStart, rdvOf, shift, todayOf, wdn } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {NonNullable<Day["rdv"]>} Rdv */
/** @typedef {import("./agenda.js").Agenda} Agenda */
/** @typedef {import("./agenda.js").AgendaDay} AgendaDay */

/**
 * Pose le rendez-vous d'un jour ; null le retire, et le jour avec s'il ne contenait rien d'autre.
 * @param {World} w @param {string} clientId @param {string} date @param {Rdv|null} rdv @returns {World}
 */
export function putRdv(w, clientId, date, rdv) {
  if (rdv) return setDay(w, clientId, date, d => ({ ...d, rdv }));
  const day = daysOf(w, clientId)[date];
  if (!day || !day.rdv) return w;
  const { rdv: gone, ...rest } = day;
  if (Object.keys(rest).some(k => k !== "date" && k !== "sessions") || (rest.sessions || []).length) return setDay(w, clientId, date, () => rest);
  const { [date]: empty, ...days } = daysOf(w, clientId);
  return { ...w, days: { ...w.days, [clientId]: days } };
}

/**
 * La séance avec le coach que le planning en place met à aujourd'hui, celle que l'élève vient d'ouvrir dans son app comprise ; null : aucune.
 * @param {World} w @param {Client} c @param {number} now @returns {{ sessionId:string, name:string }|null}
 */
function metToday(w, c, now) {
  const plain = todayPlanned(w, c, now), days = daysOf(w, c.id), today = todayOf(c, now), going = leftLog(days[today]), p = programFor(w, c.id);
  if (plain || !going || !p || !(p.sessions || []).some(s => s.id === going.sessionId)) return plain;
  const m = moveAt(days, today), sc = scheduleAt(p, today), due = sc.mode === "fixe" && (m ? m.kind === "in" : sc.days.includes(wdn(dn(today))));
  return due && inPersonOn(c, today, m && m.kind === "in" ? m.from : null) ? { sessionId: going.sessionId, name: going.name || "Séance" } : null;
}

/**
 * Le planning d'un élève vient de changer (`w` avant, `n` après) : sa séance d'aujourd'hui avec le coach, pas notée et plus prévue,
 * reste gardée pour ce jour-là. De nouveau prévue : rien à garder, l'état d'avant revient tel quel.
 * @param {World} w @param {World} n @param {string} clientId @param {number} now @returns {World}
 */
export function keepRdv(w, n, clientId, now) {
  const c = clientOf(w, clientId), c2 = clientOf(n, clientId), old = programFor(w, clientId);
  if (n === w || !c || !c2) return n;
  const today = todayOf(c2, now), start = old ? programStart(c, old).key : null;
  if (metToday(n, c2, now)) return putRdv(n, clientId, today, null);
  const was = old && start && start < today && todayOf(c, now) === today ? metToday(w, c, now) : null;
  return was ? putRdv(n, clientId, today, { programId: /** @type {Program} */ (old).id, sessionId: was.sessionId, name: was.name }) : n;
}

/**
 * Les séances avec le coach que des programmes quittés avaient prévues pendant leurs jours (`spans`, jamais commencés), notées ou
 * non dites : jour → rendez-vous à garder. `own` : les questions que poserait le programme repris ; un jour prévu par les deux garde la
 * séance de celui-ci, l'autre reste au choix.
 * @param {World} w @param {Client} c @param {number} now @param {{ programId:string, from:string, to:string }[]} spans
 * @param {Map<string, { programId:string, sessionId:string, name:string }>} own @returns {Map<string, Rdv>}
 */
export function askedAside(w, c, now, spans, own) {
  /** @type {Map<string, Rdv>} */
  const out = new Map();
  if (!spans.length) return out;
  for (const u of unnotedOf(w, c, now)) {
    const s = spans.find(x => x.from <= u.date && u.date <= x.to), mine = own.get(u.date);
    if (s) out.set(u.date, mine ? { ...mine, or: s.programId } : { programId: s.programId, sessionId: u.sessionId, name: u.name });
  }
  return out;
}

/**
 * « Séance en présentiel prévue », et par quoi, quand le planning a changé depuis : le coach comprend pourquoi l'app la demande.
 * @param {World} w @param {string} clientId @param {string} date @returns {string}
 */
export function rdvSaid(w, clientId, date) {
  const r = rdvOf(daysOf(w, clientId)[date]), cur = programFor(w, clientId), p = r && (!cur || r.programId !== cur.id) ? w.programs.find(x => x && x.id === r.programId) : null;
  return `Séance en présentiel prévue${p ? ` avec « ${p.name} »` : r && !r.or ? " avant ton changement de planning" : ""}`;
}

/** Aucun programme quitté depuis assez peu pour qu'une question en vienne ? @param {Client} c @param {string} from */
const settled = (c, from) => !Array.isArray(c.pastPrograms) || !c.pastPrograms.some(e => e && isKey(e.to) && e.to >= from);

/**
 * L'agenda du programme en cours, avec les séances en présentiel des jours d'avant lui (ou passés avec un autre) que personne n'a
 * notées : la fiche et la file disent la même chose, « Pas notée », jamais « Repos ». Rien à ajouter : le même objet.
 * @param {World} world @param {Client} c @param {Agenda} ag @param {number} now @returns {Agenda}
 */
export function withRdv(world, c, ag, now) {
  const days = daysOf(world, c.id), today = todayOf(c, now), from = shift(today, -AWAY_MAX);
  /** @type {Map<string, AgendaDay>} */
  const put = new Map();
  /** @param {string} date @param {{ sessionId?:string, name?:string }} x */
  const add = (date, x) => {
    const day = days[date], who = { sessionId: x.sessionId || "", name: x.name || "Séance" };
    put.set(date, day && day.cancelled ? { date, kind: "repos", status: "repos", cancelled: true, ...who }
      : { date, kind: "seance", status: "manquee", absent: true, ...who, ...(excusedBy(day) ? { sick: true, ...(excusedBy(day) === "malade" ? {} : { stop: /** @type {string} */ (excusedBy(day)) }) } : {}) });
  };
  if (!settled(c, from)) for (const u of unnotedOf(world, c, now)) if (!u.left) add(u.date, u);
  for (const d of ag.days) { const r = d.date < today && !put.has(d.date) ? rdvOf(days[d.date]) : null; if (r && !hasCounted(days[d.date])) add(d.date, r); }
  if (!put.size) return ag;
  let same = true;
  /** @param {AgendaDay} d */
  const seen = d => { const x = d.kind === "repos" && !d.cancelled && !d.movedTo ? put.get(d.date) : undefined; if (x) same = false; return x || d; };
  const all = ag.days.map(seen), week = ag.week.map(seen);
  return same ? ag : { ...ag, days: all, week };
}
