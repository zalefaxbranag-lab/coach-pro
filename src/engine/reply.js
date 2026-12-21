// @ts-check
/**
 * Délai de réponse annoncé par le coach (`coach.replyDelay`, « sous 24 h en semaine »), et ce qu'il promet à l'élève pour un
 * envoi précis (C16). Une seule lecture pour le fil, les mots de réconfort, le bilan envoyé (élève) et la carte « Question »
 * (coach) : ils disent tous la même chose. Pur : l'heure arrive en argument.
 * - Un délai en heures (ou « dans la journée ») donne une échéance, comptée depuis l'envoi : elle ne glisse pas d'un jour
 *   à l'autre. « en semaine » : samedi et dimanche ne comptent pas.
 * - Un délai libre (« au retour, le 4 janvier ») se dit tel quel, sans calcul. Rien d'annoncé : « dès que possible ».
 */
import { addDays, calendarKey, dayKey, diffDays, fmtDayRel, fmtLong, fmtTime, tsAt, weekday } from "../lib/dates.js";
import { replyHoursOf } from "./util.js";

/** @typedef {import("../lib/types.js").Coach} Coach */

const H = 3600000;

/** Le délai promis est-il « dans la journée » ? @param {unknown} text */
export const sameDayReply = text => typeof text === "string" && /dans la journ[ée]e/i.test(text);

/**
 * Heures promises dans « sous 24 h en semaine », « sous 2 jours », « dans la journée » (null si le texte n'en donne pas).
 * Même lecture que `replyHoursOf`, bornée à 2 semaines. @param {unknown} text
 */
export function replyHours(text) {
  const n = replyHoursOf(/** @type {any} */ ({ replyDelay: typeof text === "string" ? text : "" }));
  return typeof n === "number" && Number.isFinite(n) && n >= 1 && n <= 336 ? n : null;
}

/**
 * Échéance de réponse : `at` + les heures promises, sans compter samedi et dimanche quand le délai dit « en semaine ».
 * @param {number} at @param {string} text @param {string} tz @returns {number|null}
 */
export function replyDeadline(at, text, tz) {
  if (!Number.isFinite(at)) return null;
  // « dans la journée » : avant 21 h le jour même ; reçu après 18 h, le lendemain midi.
  if (sameDayReply(text)) {
    const day = dayKey(at, tz);
    const p = Number(fmtTime(at, tz).split(" ")[0]);
    // (Entre minuit et 4 h, la journée de l'app est encore la veille : l'échéance est le soir qui vient.)
    return p < 4 ? tsAt(addDays(day, 1), 21, 0, tz) : p >= 18 ? tsAt(addDays(day, 1), 12, 0, tz) : tsAt(day, 21, 0, tz);
  }
  const h = replyHours(text);
  if (!h) return null;
  if (!/semaine|ouvr/i.test(String(text))) return at + h * H;
  let t = at, left = h;
  for (let i = 0; left > 0 && i < 24 * 21; i++) {
    if (weekday(calendarKey(t, tz)) <= 5) left--;
    t += H;
  }
  return left > 0 ? null : t;
}

/**
 * Le délai annoncé, prêt pour « Léa répond … » : le texte du coach (60 caractères au plus), minuscule au début ; « » s'il
 * n'a rien annoncé. @param {Coach|null|undefined} coach
 */
export function replyWords(coach) {
  const v = coach && coach.replyDelay;
  if (typeof v !== "string") return "";
  const t = v.replace(/\s+/g, " ").trim().slice(0, 60);
  return t ? t[0].toLowerCase() + t.slice(1) : "";
}

/** Rien d'annoncé : ce qu'on dit à l'élève. */
export const REPLY_ASAP = "dès que possible";

/**
 * Ce que le délai annoncé promet pour un envoi (`at`), vu d'aujourd'hui : `text`, après « Léa te répond » (« d'ici ce soir »,
 * « d'ici demain », « d'ici lundi », « d'ici le lundi 4 janvier » ; délai libre : tel quel ; rien : « dès que possible ») ;
 * `by` : le jour promis (null sans heures dans le délai) ; `late` : ce jour est passé.
 * @param {Coach|null|undefined} coach @param {number|undefined} at @param {number} now @param {string} tz fuseau de l'élève
 * @returns {{ text:string, by:string|null, late:boolean }}
 */
export function replyPromise(coach, at, now, tz) {
  const words = replyWords(coach);
  const due = words && typeof at === "number" ? replyDeadline(at, words, tz) : null;
  if (due === null) return { text: words || REPLY_ASAP, by: null, late: false };
  const by = dayKey(due, tz), today = dayKey(now, tz), n = diffDays(today, by);
  return { text: n <= 0 ? "d'ici ce soir" : n < 7 ? `d'ici ${fmtDayRel(by, today)}` : `d'ici le ${fmtLong(by)}`, by, late: n < 0 };
}
