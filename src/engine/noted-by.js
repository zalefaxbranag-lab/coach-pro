// @ts-check
/**
 * Séance notée pour l'élève par son coach (« Faite avec moi »), ou par l'élève après coup : ni l'heure, ni la durée ne sont demandées,
 * donc ni l'une ni l'autre ne se dit, ne s'exporte, ne s'additionne (V5C-06) ; anciennes séances comprises, où l'app avait écrit
 * « 18 h 00 » et « 1 h » d'office. `startedAt` et `endedAt` n'y servent qu'à ranger la journée. À leur place, qui l'a notée, dans les
 * mêmes mots partout : l'accueil, la séance du jour, l'historique, sa feuille. Pur.
 */

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */

/** Son heure et sa durée sont-elles connues ? @param {SessionLog} log */
export const timeKnown = log => !log.late && log.by !== "coach";

/** « Léa », « ton coach » : à qui parler d'une séance que le coach a notée. @param {World} w */
export const coachWord = w => (w.coach && w.coach.firstName) || "ton coach";

/** « notée par Léa », « notée après coup », ou « » : son heure est connue. @param {World} w @param {SessionLog} log */
export const notedBy = (w, log) => (log.by === "coach" ? `notée par ${coachWord(w)}` : log.late ? "notée après coup" : "");
