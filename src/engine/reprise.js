// @ts-check
/**
 * Reprise après une coupure : une seule règle pour la séance du jour, les charges montrées au coach (fiche, éditeur),
 * les décisions de progression et les textes.
 *
 * - Coupure : `BREAK_DAYS` jours ou plus sans séance d'entraînement, quelle qu'en soit la raison (pause du suivi,
 *   vacances, maladie, silence). Une séance légère (marche et mobilité : forme basse, feu vert médical attendu) n'en est
 *   pas une : trois semaines de marche n'entretiennent pas une charge.
 * - Au retour, chaque exercice repart plus bas que la dernière fois (`repriseCut` : −10 % après deux semaines, −20 % après
 *   quatre, −30 % après huit), jamais plus haut ; les séances de la première semaine (`REPRISE_DAYS`) sont prudentes : une
 *   série de moins, un peu plus de réserve. Ensuite la charge remonte vers celle d'avant, la moitié du chemin à chaque
 *   séance réussie, `CLIMB_MAX` de la charge d'avant au plus (`climbKg`), puis la progression normale reprend.
 * - Un exercice remplacé pendant deux semaines ou plus (douleur, matériel) suit la même règle quand il revient, même si
 *   l'élève s'est entraîné entre-temps.
 * - Une charge que le coach a choisie en connaissance de cause (pendant la pause, ou après deux semaines sans séance)
 *   passe telle quelle : c'est sa décision (`choiceKnown`).
 * - Réglable (`CoachRules.reprise`) : « meme » garde la charge d'avant, sans jamais la monter ce jour-là.
 * Pur : tout vient des arguments.
 */
import { dn, kn, isNum, isKey, num, round05, logDays, logsOf, countsForAgenda, dayKeyOf } from "./util.js";

/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("./pause.js").PauseSpan} PauseSpan */
/**
 * Reprise en cours : `days`, jours sans séance d'entraînement ; `last`, dernière séance d'avant ; `back`, jour de la
 * première séance d'après (ou le jour demandé, si elle n'a pas encore eu lieu) ; `soft` : des séances légères ont été
 * faites entre-temps (« après 3 semaines de séances douces », jamais « sans séance »).
 * @typedef {{ days:number, last:string, back:string, soft?:boolean }} Reprise
 */

/** Jours sans séance à partir desquels une séance est une reprise (deux semaines). */
export const BREAK_DAYS = 14;
/** Durée de la reprise, depuis la première séance d'après la coupure : une semaine. */
export const REPRISE_DAYS = 7;

/** Part de charge retirée au retour, selon la coupure (0 : pas une coupure). @param {number} days */
export const repriseCut = days => (days >= 56 ? 0.3 : days >= 28 ? 0.2 : days >= BREAK_DAYS ? 0.1 : 0);

/** Séance d'entraînement : elle compte (faite, ou commencée avec des séries) et n'est pas une séance légère. @param {SessionLog} l */
const trains = l => countsForAgenda(l) && l.mode !== "legere";
/** Journée avec au moins une séance d'entraînement ? (sans copie : appelée pour chaque exercice) @param {Day} day */
function trained(day) {
  const list = day.sessions;
  if (!Array.isArray(list)) return false;
  for (let i = 0; i < list.length; i++) { const l = list[i]; if (l && typeof l === "object" && trains(l)) return true; }
  return false;
}

/**
 * Reprise en cours le jour `key` : la dernière coupure s'arrête ce jour-là (aucune séance depuis), ou s'est arrêtée il y a
 * moins d'une semaine. null : pas de coupure récente, ou jamais de séance avant (une première séance n'est pas une reprise).
 * Les séances du jour `key` lui-même ne comptent pas : la réponse est la même avant, pendant et après la séance du jour.
 * @param {Record<string, Day>|undefined} days @param {string} key @returns {Reprise|null}
 */
export function repriseOf(days, key) {
  if (!isKey(key)) return null;
  const t = dn(key);
  let next = t, soft = false;
  for (const e of logDays(days)) {
    if (e.d >= t) continue;
    if (!trained(e.day)) { if (!soft && logsOf(e.day).some(countsForAgenda)) soft = true; continue; }
    if (next - e.d >= BREAK_DAYS) return { days: next - e.d, last: e.key, back: kn(next), ...(soft ? { soft } : {}) };
    next = e.d; soft = false;
    if (t - next >= REPRISE_DAYS) return null;
  }
  return null;
}

/** Dernières coupures déjà lues (le monde est immuable : même objet, même réponse). @type {WeakMap<object, Map<string, { last:string, back:string }|null>>} */
const LAST = new WeakMap();
/**
 * Dernière coupure terminée, si la reprise date de moins de huit semaines : `last`, dernière séance d'avant ; `back`,
 * première séance d'après. Sert à remonter vers la charge d'avant (`climbKg`). null sinon.
 * @param {Record<string, Day>} days @param {string} key  jour exclu (on regarde avant) @returns {{ last:string, back:string }|null}
 */
export function lastBreak(days, key) {
  let memo = LAST.get(days);
  if (!memo) { memo = new Map(); LAST.set(days, memo); }
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const t = dn(key);
  /** @type {{ last:string, back:string }|null} */
  let res = null;
  let newer = 0;
  for (const e of logDays(days)) {
    if (e.d >= t || !trained(e.day)) continue;
    if (newer && newer - e.d >= BREAK_DAYS) { res = { last: e.key, back: kn(newer) }; break; }
    if (t - e.d > 56) break;
    newer = e.d;
  }
  memo.set(key, res);
  return res;
}

/** Remontée au plus d'une séance à l'autre, en part de la charge d'avant la coupure. */
const CLIMB_MAX = 0.125;
/**
 * Charge suivante d'une remontée : la moitié du chemin de `kg` vers `goal` (la charge d'avant), au cran le plus proche, un
 * cran au moins, jamais au-delà. @param {number} kg @param {number} goal @param {number} inc
 */
export const climbKg = (kg, goal, inc) => Math.min(goal, round05(kg + Math.max(1, Math.round(Math.min((goal - kg) / 2, goal * CLIMB_MAX) / inc)) * inc));

/**
 * Coupure d'un exercice entre la dernière fois qu'il a été fait (`from`) et le jour `key`, ou null : `days`, jours depuis
 * cette dernière fois ; `cut`, part de charge à retirer ; `since`, premier jour de la coupure ; `whole` : l'élève ne
 * s'est pas entraîné du tout (la séance le dit déjà), et pas seulement cet exercice.
 * - La plus longue période sans séance d'entraînement entre les deux, si elle fait `BREAK_DAYS` jours ou plus.
 * - Sinon, l'exercice remplacé ou retiré (douleur, zone, matériel) à au moins une séance depuis, et plus fait depuis
 *   `BREAK_DAYS` jours : toute la durée. Un exercice qui revient seulement toutes les trois semaines dans la rotation n'a
 *   pas de coupure.
 * - Sinon, `itemId` null (exercice de remplacement, ou repris d'un autre programme) : l'élève s'est entraîné, mais pas à
 *   cet exercice ; la baisse vient deux semaines plus tard (−10 % après quatre semaines, −20 % après six…).
 * @param {Record<string, Day>} days @param {string|null} itemId @param {string} from @param {string} key
 * @returns {{ days:number, cut:number, since:string, whole?:boolean }|null}
 */
export function breakFor(days, itemId, from, key) {
  if (!isKey(from) || !isKey(key)) return null;
  const t = dn(key), f = dn(from), n = t - f;
  if (n < BREAK_DAYS) return null;
  let next = t, max = 0, since = f, swapped = false;
  for (const e of logDays(days)) {
    if (e.d >= t) continue;
    if (e.d <= f) break;
    if (itemId !== null && !swapped && logsOf(e.day).some(l => trains(l) && Array.isArray(l.subs) && l.subs.some(s => s && s.itemId === itemId))) swapped = true;
    if (!trained(e.day)) continue;
    if (next - e.d > max) { max = next - e.d; since = e.d; }
    next = e.d;
  }
  if (next - f > max) { max = next - f; since = f; }
  if (max >= BREAK_DAYS) return { days: n, cut: repriseCut(max), since: kn(since), whole: true };
  const cut = swapped ? repriseCut(n) : itemId === null ? repriseCut(n - BREAK_DAYS) : 0;
  return cut ? { days: n, cut, since: from } : null;
}

/**
 * Une charge choisie par le coach à l'instant `at` l'a-t-elle été en connaissance de cause ? Oui pendant une pause du
 * suivi, ou au moins deux semaines après le début de la coupure (`since`) : elle passe telle quelle au retour. Choisie
 * juste après la dernière séance, avant une coupure que personne n'avait prévue : la reprise l'allège.
 * @param {unknown} at @param {string} since @param {PauseSpan[]} spans  pauses du suivi (`pausesOf`) @param {string} tz
 */
export function choiceKnown(at, since, spans, tz) {
  if (!isNum(at) || !isKey(since)) return false;
  const day = dayKeyOf(/** @type {number} */ (at), tz);
  if (dn(day) - dn(since) >= BREAK_DAYS) return true;
  return spans.some(s => day >= s.from && (s.to === null || day <= s.to));
}

/** Durée d'une coupure, en mots : « 2 semaines », « 4 semaines », « 3 mois » (dès dix semaines). @param {number} days */
export const breakWords = days => (days >= 70 ? `${num(Math.round(days / 30.4), 0)} mois` : `${Math.max(2, Math.floor(days / 7))} semaines`);
/** « 4 semaines sans séance », « 3 semaines de séances douces ». @param {{ days:number, soft?:boolean }} r */
export const breakSaid = r => `${breakWords(r.days)} ${r.soft ? "de séances douces" : "sans séance"}`;

/**
 * Pourquoi la séance est allégée, pour l'élève : ce qui change, et que c'est normal. `short` : séance courte (express),
 * qui garde ses séries.
 * @param {{ days:number, soft?:boolean }} r @param {boolean} [short]
 */
export const repriseWhy = (r, short = false) =>
  `Tu reprends après ${breakSaid(r)} : ${short ? "" : "une série de moins et "}des objectifs plus légers cette semaine, le temps de te réhabituer.`;
