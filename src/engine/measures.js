// @ts-check
/**
 * Les mensurations d'un élève (`day.measures`), par tour et par jour : ce qui a été noté, la première et la dernière fois, et l'écart,
 * dit sans le juger. Elles suivent le partage du poids (« Corps ») : son coach ne lit que ce que l'élève partage (`coachDays`).
 * Ce module lit et met en mots ; il n'écrit rien (`logMeasures`, hier.js).
 */
import { MEASURES, measureOf } from "../domain/measures.js";
import { cap, joinFr, num, signed } from "../lib/format.js";
import { fmtDM } from "../lib/dates.js";
import { arr } from "./ops.js";
import { isKey, isNum } from "./util.js";

/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../domain/measures.js").Measure} Measure */
/** @typedef {import("../domain/measures.js").MeasureId} MeasureId */
/** @typedef {{ date: string, cm: number, at: number, by?: 'coach' }} MeasurePoint */
/** Un tour déjà noté : `points` du plus ancien au plus récent. @typedef {Measure & { points: MeasurePoint[], first: MeasurePoint, last: MeasurePoint, diff: number|null }} MeasureLine */

/** Un pas de mètre de couture. @param {number} v */
export const halfCm = v => Math.round(v * 2) / 2;
const NB = "\u00a0";
/** « 82,5 cm ». @param {number} v */
export const cmTxt = v => `${num(v, 1)}${NB}cm`;
/** « −2 cm », « +0,5 cm », « stable ». @param {number} d */
export const cmDiff = d => (Math.abs(d) < 0.25 ? "stable" : `${signed(halfCm(d), 1)}${NB}cm`);
/** « 12 nov. », avec son année si ce n'est pas celle de l'autre date. @param {string} key @param {string} now une autre date */
export const dateIn = (key, now) => (key.slice(0, 4) === now.slice(0, 4) ? fmtDM(key) : `${fmtDM(key)} ${key.slice(0, 4)}`);

/** Une journée porte-t-elle une mesure ? `own` : notée par l'élève (un signe de vie), pas par son coach. @param {Day|undefined} d @param {boolean} [own] */
export const hasMeasure = (d, own = false) => !!d && !!d.measures && Object.values(d.measures).some(m => m && isNum(m.cm) && (!own || m.by !== "coach"));

/** Les tours déjà notés, dans l'ordre de la liste. @param {Record<string, Day>|undefined} days @returns {MeasureLine[]} */
export function measureLines(days) {
  const keys = Object.keys(days || {}).filter(k => isKey(k) && hasMeasure(/** @type {any} */ (days)[k])).sort();
  return MEASURES.flatMap(m => {
    const points = keys.flatMap(date => {
      const v = (/** @type {any} */ (days)[date].measures || {})[m.id];
      return v && isNum(v.cm) ? [{ date, cm: v.cm, at: v.at, ...(v.by === "coach" ? { by: /** @type {const} */ ("coach") } : {}) }] : [];
    });
    if (!points.length) return [];
    const first = points[0], last = points[points.length - 1];
    return [{ ...m, points, first, last, diff: points.length > 1 ? halfCm(last.cm - first.cm) : null }];
  });
}

/** Dernière mesure de chaque tour avant ce jour-là (`date` exclu). @param {Record<string, Day>|undefined} days @param {string} date @returns {Partial<Record<MeasureId, MeasurePoint>>} */
export function lastMeasures(days, date) {
  /** @type {Partial<Record<MeasureId, MeasurePoint>>} */
  const out = {};
  for (const l of measureLines(days)) { const p = l.points.filter(x => x.date < date).pop(); if (p) out[l.id] = p; }
  return out;
}

/**
 * Ce qui a été mesuré dans la semaine d'un bilan : la dernière valeur de chaque tour, et celle d'avant cette semaine (`was`, `since`).
 * Rien de mesuré : liste vide, sans parcourir tout le journal. @param {Record<string, Day>|undefined} days @param {string} from @param {string} to
 * @returns {{ id: MeasureId, cm: number, was?: number, since?: string }[]}
 */
export function measuresIn(days, from, to) {
  if (!days || !Object.keys(days).some(k => k >= from && k <= to && hasMeasure(days[k]))) return [];
  return measureLines(days).flatMap(l => {
    const now = l.points.filter(p => p.date >= from && p.date <= to).pop(), was = l.points.filter(p => p.date < from).pop();
    return now ? [{ id: l.id, cm: now.cm, ...(was ? { was: was.cm, since: was.date } : {}) }] : [];
  });
}

/** Les mesures d'une semaine (`measuresIn`). @typedef {{ id: string, cm: number, was?: number, since?: string }[]} WeekMeasures */
/** Une par une : « tour de taille 82 cm (−1 cm depuis le 1er déc.) », « tour de hanches 98 cm ». @param {WeekMeasures|undefined} list @param {string} to fin de la semaine @returns {string[]} */
export const measureParts = (list, to) => arr(list).flatMap(m => {
  const k = measureOf(m && m.id);
  if (!k || !isNum(m.cm)) return [];
  const d = isNum(m.was) && m.since ? ` (${cmDiff(m.cm - m.was)} depuis le ${dateIn(m.since, to)})` : "";
  return [`${k.low} ${cmTxt(m.cm)}${d}`];
});
/** Les mêmes en une phrase : « Tour de taille 82 cm (−1 cm depuis le 1er déc.) et tour de hanches 98 cm. » ; vide : rien. @param {WeekMeasures|undefined} list @param {string} to */
export function measuresLine(list, to) {
  const parts = measureParts(list, to);
  return parts.length ? `${cap(joinFr(parts))}.` : "";
}

/** Ce qui va dans le sens de l'objectif : la taille qui baisse, ou le bras, la poitrine, la cuisse qui montent. @type {Record<string, { ids: string[], sign: number }>} */
const GOOD_NEWS = { perte_de_poids: { ids: ["taille", "hanches"], sign: -1 }, prise_de_muscle: { ids: ["bras", "poitrine", "cuisse"], sign: 1 } };
/**
 * La bonne nouvelle à citer dans la réponse au bilan : « tour de taille −1 cm depuis le 1er déc. ». Seulement si elle va dans le sens de
 * l'objectif : un tour qui stagne ou qui part dans l'autre sens ne s'annonce pas dans une réponse toute prête ; le coach, lui, le lit.
 * @param {WeekMeasures|undefined} list @param {string|undefined} goal type d'objectif @param {string} to
 */
export function measureNews(list, goal, to) {
  const g = GOOD_NEWS[goal || ""];
  if (!g) return "";
  for (const id of g.ids) {
    const m = arr(list).find(x => x && x.id === id), k = measureOf(id);
    if (m && k && isNum(m.cm) && isNum(m.was) && m.since && halfCm(m.cm - m.was) * g.sign >= 0.5) return `${k.low} ${cmDiff(m.cm - m.was)} depuis le ${dateIn(m.since, to)}`;
  }
  return "";
}
