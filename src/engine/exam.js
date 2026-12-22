// @ts-check
/**
 * Après une douleur forte (8/10 ou plus, ou une blessure décrite : `isSeverePain`), ELV-08. « Aucune douleur » le lendemain d'un
 * « ça a craqué » ne dit pas que tout est réglé : elle ne rend pas la séance normale à elle seule.
 * - `strongPains` : la dernière douleur forte de chaque zone, sur `STRONG_DAYS` jours, et ce qui s'est dit depuis ;
 * - `examPending` : celles dont la zone a eu des nouvelles (sinon « Ton genou aujourd'hui ? » attend encore, `strongPending`) et
 *   que personne n'a examinées : « As-tu pu faire examiner ton genou ? » avant de commencer. Sans réponse, ou « Pas encore », la
 *   zone reste ménagée et la séance prudente ; rien n'est bloqué ;
 * - ensuite, la première fois que l'exercice revient, la même charge : `afterStrong` (progression.js).
 * Fin : une réponse (`answerExam`), vingt-huit jours, ou trois « aucune douleur » de suite si rien ne décrivait une blessure. Pur.
 */
import { isSeverePain, painListOf, painSaid, PAIN_CLEARS, STRONG_DAYS } from "./readiness.js";
import { dn, kn } from "./util.js";

/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Readiness} Readiness */
/** @typedef {import("./readiness.js").Pain} Pain */
/**
 * Une douleur forte récente. `injury` : une blessure y était décrite ; `news` : la zone a eu des nouvelles depuis ; `clears` :
 * « aucune douleur » de suite ; `answer` : la dernière réponse à la question ("" : aucune).
 * @typedef {{ zone:string, score:number, date:string, note?:string, injury:boolean, news:boolean, clears:number, answer:ExamAnswer|"" }} Strong
 */
/** oui : examinée, reprise possible ; zone : examinée, à ménager encore ; non : pas encore ; erreur : la note était fausse. @typedef {'oui'|'zone'|'non'|'erreur'} ExamAnswer */
/** Une question qui attend. `said` : « Pas encore » est déjà dit. @typedef {Pain & { date:string, severe:true, exam:true, said:boolean }} Exam */

export const EXAM_ANSWERS = Object.freeze(/** @type {ExamAnswer[]} */ (["oui", "zone", "non", "erreur"]));
/** @type {readonly any[]} */
const NONE = Object.freeze([]);
/** Une blessure est décrite, quelle que soit la note (la même lecture que l'arrêt de la séance). @param {Pain} p */
const injured = p => isSeverePain(Math.min(p.score, 7), p.note);
/** @param {Pain} p */
const strong = p => isSeverePain(p.score, p.note);

/**
 * Les douleurs fortes récentes, la dernière de chaque zone, aujourd'hui compris (sauf une note dite fausse).
 * @param {Record<string, Day>|null|undefined} days @param {string} today @returns {readonly Strong[]}
 */
export function strongPains(days, today) {
  const D = days || {}, t = dn(today);
  /** @type {Map<string, Strong>|null} */
  let all = null;
  for (let d = t - STRONG_DAYS; d <= t; d++) {
    const key = kn(d), day = D[key], r = day && day.readiness;
    if (!r || !(all || r.pain || r.eased)) continue;
    const now = painListOf(r).filter(strong);
    for (const [z, s] of all || []) {
      const said = now.some(p => p.zone === z) ? null : painSaid(r, z);
      if (said !== null) { s.news = true; s.clears = said > 0 ? 0 : s.clears + 1; }
    }
    for (const p of [...now, ...(Array.isArray(r.eased) ? r.eased.filter(e => e && !now.some(x => x.zone === e.zone)) : [])]) {
      const was = all && all.get(p.zone);
      (all = all || new Map()).set(p.zone, {
        zone: p.zone, score: p.score, date: key, ...(p.note ? { note: p.note } : {}), injury: injured(p) || (!!was && was.injury && !closed(was)),
        news: !now.includes(p), clears: 0, answer: "",
      });
    }
    for (const e of all && Array.isArray(r.exams) ? r.exams : []) { const s = e && /** @type {Map<string, Strong>} */ (all).get(e.zone); if (s) s.answer = e.answer; }
  }
  return all ? [...all.values()].filter(s => s.answer !== "erreur").sort((a, b) => b.score - a.score) : NONE;
}

/** Plus rien à demander : examinée, ou passée. @param {Strong} s */
const closed = s => s.answer === "oui" || s.answer === "zone" || (!s.injury && s.clears >= PAIN_CLEARS);

/**
 * Celles que personne n'a encore examinées. `busy` : zones que la séance ménage déjà pour une autre raison (douleur du jour au
 * seuil du coach, zone à ménager du profil) ; elles n'attendent rien de plus. @param {readonly Strong[]} list @param {readonly string[]} [busy]
 * @returns {readonly Exam[]}
 */
export function examsOf(list, busy = NONE) {
  if (!list.length) return NONE;
  return list.filter(s => s.news && !closed(s) && !busy.includes(s.zone))
    .map(s => ({ zone: s.zone, score: s.score, date: s.date, ...(s.note ? { note: s.note } : {}), severe: true, exam: true, said: s.answer === "non" }));
}
/** La même chose, depuis le journal. @param {Record<string, Day>|null|undefined} days @param {string} today @param {readonly string[]} [busy] */
export const examPending = (days, today, busy) => examsOf(strongPains(days, today), busy);

/**
 * La forme du jour garde une douleur forte baissée le même jour (`eased` : « 2/10 » le soir d'un 9/10 ne l'efface pas) ; et une
 * zone de nouveau très douloureuse n'est plus « examinée » par une réponse d'avant.
 * @param {Readiness} r @param {Readiness|null|undefined} was la forme juste avant @returns {Readiness}
 */
export function keepStrong(r, was) {
  const now = painListOf(r).filter(strong), before = painListOf(was).filter(strong);
  const eased = [...(Array.isArray(r.eased) ? r.eased : []).filter(e => !before.some(p => p.zone === e.zone)), ...before].filter(p => !now.some(x => x.zone === p.zone));
  const exams = Array.isArray(r.exams) ? r.exams.filter(e => !now.some(p => p.zone === e.zone)) : [];
  if (!eased.length && !r.eased && exams.length === (r.exams || []).length) return r;
  const { eased: _, exams: __, ...rest } = r;
  return { ...rest, ...(eased.length ? { eased } : {}), ...(exams.length ? { exams } : {}) };
}
