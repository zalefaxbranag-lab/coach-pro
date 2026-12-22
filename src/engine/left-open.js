// @ts-check
/**
 * Séance commencée par l'élève dans son app et jamais terminée (V5C-05) : laissée ouverte (le téléphone rangé, la séance finie avec le
 * coach), ou arrêtée en route. Ce qu'elle devient un jour où le coach était là, en un seul endroit :
 * - elle n'empêche jamais le coach de noter la séance faite ensemble. C'est la même séance (`takenOver`) : ce que l'élève a noté reste,
 *   tel quel, le coach ajoute la suite. Son journal d'avant est gardé (`log.was`) : la séance retirée, il revient exactement ;
 * - elle ne fait jamais disparaître l'argent dû : le jour passé, elle se compte comme une séance arrêtée en route (`leftCounts`,
 *   charges.js), sans toucher à son journal : l'élève peut encore la compléter dans son app, rien n'est compté deux fois ;
 * - la file la demande le lendemain (presence.js), avec trois réponses : faite avec lui, facturée, ou pas avec lui.
 * Pur.
 */
import { activityEnd, lastActivity, logSetCounts, setsWords, warmWord } from "./session.js";
import { deJour, moveAt } from "./agenda.js";
import { daysOf, endDot, inPersonOn, isNum, logsOf, setsOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Session} Session */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */

/** Ouverte avec des séries, puis arrêtée avec des séries, puis ouverte sans rien. @param {SessionLog} l */
const rank = l => (setsOf(l).length ? 2 : 0) + (l.status === "en_cours" ? 1 : 0);

/**
 * La séance que l'élève a commencée ce jour-là et pas terminée ; null : aucune, ou une séance y est déjà faite (par l'élève, ou notée
 * par le coach). Lancée puis annulée sans rien de noté, elle ne compte pour rien. @param {Day|null|undefined} day @returns {SessionLog|null}
 */
export function leftLog(day) {
  const logs = logsOf(day || undefined);
  if (logs.some(l => l.status === "faite" || l.by === "coach")) return null;
  return logs.filter(l => rank(l) > 0).reduce((a, l) => (!a || rank(l) >= rank(a) ? l : a), /** @type {SessionLog|null} */ (null));
}

/** Restée ouverte un jour passé, avec quelque chose de noté : pour l'argent, elle vaut une séance arrêtée en route. @param {SessionLog} l @param {string} date @param {string} today */
export const leftCounts = (l, date, today) => l.status === "en_cours" && date < today && setsOf(l).length > 0;

/**
 * La séance de l'élève, reprise par le coach : même identifiant (l'argent ne se compte qu'une fois), mêmes séries, mêmes remplacements,
 * et ce qui l'avait arrêtée pour sa santé (aucune hausse n'en part). Sans aucune série, le coach a pu en donner une autre. `mode` :
 * celui d'une séance notée par le coach ce jour-là, sauf si l'élève la faisait déjà en douceur.
 * @param {SessionLog} left @param {Session} session @param {SessionLog["mode"]} mode @returns {SessionLog}
 */
export function takenOver(left, session, mode) {
  const { note, endReason, endedAt, session: then, ...kept } = left, same = left.sessionId === session.id;
  return { ...kept, ...(same ? (then ? { session: then } : {}) : { sessionId: session.id, name: session.name }), subs: same && Array.isArray(left.subs) ? left.subs : [],
    mode: left.mode && left.mode !== "normale" ? left.mode : mode, status: "en_cours", by: "coach", ...(endReason === "douleur" ? { endReason } : {}), was: left };
}

/**
 * Celle-ci, commencée par l'élève et pas terminée un jour prévu avec le coach : « l'avez-vous finie ensemble ? » se demande. Un jour où
 * l'élève s'entraîne sans lui, jamais. @param {World} w @param {Client} c @param {string} date @param {SessionLog} log
 */
export function metLeft(w, c, date, log) {
  const days = daysOf(w, c.id), left = leftLog(days[date]), m = moveAt(days, date);
  return !!left && left.id === log.id && inPersonOn(c, date, m && m.kind === "in" ? m.from : null);
}

/** Dans une séance reprise par le coach, les séries que l'élève avait notées : elles ne se corrigent pas d'ici. @param {SessionLog} log */
export const theirSets = log => (log.was ? setsOf(log).filter(s => setsOf(/** @type {SessionLog} */ (log.was)).some(x => x.itemId === s.itemId && x.set === s.set)) : []);

/** L'heure où l'élève s'est arrêté : la suite se range après. @param {SessionLog} left @param {number} now */
export const leftAt = (left, now) => Math.min(now, lastActivity(left));

/**
 * Les autres séances restées ouvertes ce jour-là se ferment à leur dernière série : le coach vient de noter celle du jour.
 * @param {SessionLog[]} logs @param {string} id celle du coach @param {number} now @returns {SessionLog[]}
 */
export const closeOthers = (logs, id, now) => logs.map(l => (l.id === id || l.status !== "en_cours" ? l
  : { ...l, status: /** @type {const} */ ("abandonnee"), endedAt: setsOf(l).length ? activityEnd(l, now) : isNum(l.startedAt) ? l.startedAt : now }));

/** « 2 séries + échauffement » : ce que l'élève y a noté, dans les mots de tous les écrans. @param {World} w @param {string} clientId @param {SessionLog} log */
export const leftDid = (w, clientId, log) => setsWords(logSetCounts(w, clientId, log), warmWord(log));

/** Boutons de la carte « pas terminée ». */
export const LEFT_ACTS = Object.freeze({ noter: "Faite avec moi : la noter", pas_la: "Pas avec moi" });

/**
 * La carte d'une séance commencée par l'élève et pas terminée, le lendemain : ce que l'app sait, et la question. `money` : ce que la
 * séance a déjà coûté ou coûtera (queue.js).
 * @param {World} w @param {{ clientId: string, date: string, name: string, left: SessionLog }} u @param {string} first @param {string} today @param {string} money
 * @returns {{ title: string, why: string }}
 */
export function leftCard(w, u, first, today, money) {
  const did = leftDid(w, u.clientId, u.left), how = u.left.status === "en_cours" ? "l'a commencée dans son app, sans la terminer" : "l'a arrêtée en route dans son app";
  return { title: `${first} : séance ${deJour(u.date, today)} pas terminée`,
    why: `${endDot(`${first} ${how} : ${u.name}${did ? ` (${did})` : ""}`)} Vous l'avez faite ensemble ? Note-la : ce qui est déjà noté reste.${money ? ` ${money}` : ""}` };
}
