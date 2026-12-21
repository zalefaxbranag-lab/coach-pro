// @ts-check
/**
 * Records d'une séance ou d'une journée : la seule source de la carte « Bravo » de la file, de la phrase d'état de la
 * fiche, du message « Séance faite » du fil et du mot « Féliciter » (NC-09). Un record par exercice au plus : sa
 * meilleure série (la charge, puis les répétitions, puis la durée), dans l'ordre où ils ont été battus. Une série compte
 * si elle est marquée record sur un exercice où un record a du sens (`isRecordSet`, règle du moteur).
 * Pur : tout vient des arguments.
 */
import { joinFr } from "../lib/format.js";
import { isRecordSet } from "./progression.js";
import { logsOf, setsOf, countsForAgenda, isNum } from "./util.js";
import { exName, low, setTxt } from "./words.js";

/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").SetLog} SetLog */
/** Un record : l'exercice, sa valeur et l'heure de la série. @typedef {{ exerciseId: string, name: string, kg?: number, reps?: number, sec?: number, at?: number }} RecordLine */
/** Ce qu'il faut pour dire un record : le nom de l'exercice et sa valeur. @typedef {{ name: string, kg?: number, reps?: number, sec?: number }} RecordWords */

/** Meilleure série d'abord : la charge, puis les répétitions, puis la durée. @param {{kg?: number, reps?: number, sec?: number}} s */
const score = s => (isNum(s.kg) ? s.kg * 1e6 : 0) + (isNum(s.reps) ? s.reps * 1e3 : 0) + (isNum(s.sec) ? s.sec : 0);

/**
 * Records d'une liste de séries (une séance, ou les séances d'une journée mises bout à bout) : un par exercice, sa
 * meilleure série, dans l'ordre où le premier record de chaque exercice a été battu.
 * @param {unknown} sets @param {(id: string) => string} [names] nom affiché d'un exercice (par défaut, le catalogue)
 * @returns {RecordLine[]}
 */
export function recordsOfSets(sets, names = exName) {
  /** @type {Map<string, any>} */
  const best = new Map();
  for (const s of Array.isArray(sets) ? sets : []) {
    if (!s || typeof s !== "object" || !isRecordSet(s) || typeof s.exerciseId !== "string") continue;
    const cur = best.get(s.exerciseId);
    if (!cur || score(s) > score(cur)) best.set(s.exerciseId, s); // une clé déjà vue garde sa place : ordre des records
  }
  return [...best.values()].map(s => {
    /** @type {RecordLine} */
    const r = { exerciseId: s.exerciseId, name: names(s.exerciseId) };
    if (isNum(s.kg)) r.kg = s.kg;
    if (isNum(s.reps)) r.reps = s.reps;
    if (isNum(s.sec)) r.sec = s.sec;
    if (isNum(s.at)) r.at = s.at;
    return r;
  });
}

/**
 * Records d'une journée de l'élève : ses séances qui comptent (faites, ou commencées avec des séries), pas celles
 * notées par le coach en présentiel. La même règle pour la carte « Bravo » et la phrase d'état de la fiche.
 * @param {Day|undefined} day @param {(id: string) => string} [names] @returns {RecordLine[]}
 */
export function recordsOfDay(day, names) {
  return recordsOfSets(logsOf(day).filter(l => l.by !== "coach" && countsForAgenda(l)).flatMap(l => setsOf(l)), names);
}

/** « soulevé de terre 195 kg × 7 » : un record dans une phrase. @param {RecordWords} r */
export const recordTxt = r => `${low(r.name)} ${setTxt(r)}`;

/** « un record », « 2 records ». @param {number} n */
export const recordsWord = n => (n > 1 ? `${n} records` : "un record");

/**
 * Chaque record cité, jamais un nombre sans sa liste : « soulevé de terre 195 kg × 7 », « squat barre 147,5 kg × 6
 * et soulevé de terre 195 kg × 7 ». "" sans record.
 * @param {RecordWords[]} list
 */
export const recordsList = list => joinFr((Array.isArray(list) ? list : []).filter(Boolean).map(recordTxt));

/**
 * Les records en une phrase, chacun cité : « Un record hier : soulevé de terre 195 kg × 7. », « 2 records hier : squat
 * barre 147,5 kg × 6 et soulevé de terre 195 kg × 7. » ; `when` (« hier », « aujourd'hui ») facultatif. "" sans record.
 * @param {RecordWords[]} list @param {string} [when]
 */
export function recordsSentence(list, when = "") {
  const n = Array.isArray(list) ? list.filter(Boolean).length : 0;
  if (!n) return "";
  return `${n > 1 ? `${n} records` : "Un record"}${when ? ` ${when}` : ""} : ${recordsList(list)}.`;
}
