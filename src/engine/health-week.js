// @ts-check
/**
 * Ce que la santé fait passer avant le reste d'un bilan (RE-07, RE-13) : un signe grave signalé dans la semaine, ou une
 * douleur forte. Le résumé le dit en premier, la réponse toute prête commence par prendre des nouvelles (jamais « rien à
 * redire, continue »), et le copilote ne l'écrit pas. De même quand une réponse du bilan (« J'ai eu la tête qui tourne deux
 * fois ») parle d'un signe (ELV-03, said.js). Pur : tout vient des arguments.
 */
import { activeAlertsOf, alertWhat, clearanceWait } from "./alerts.js";
import { isSeverePain, zoneAu, zoneTon } from "./readiness.js";
import { dayWord, endDot, helpWho } from "./util.js";
import { cap, joinFr } from "../lib/format.js";
import { newsFirst, saidAlarm, saidDark, saidHarm, bilanNews, bilanNotice } from "./said.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {{ kind:string, date:string }} WeekAlert */

/** Signes graves signalés du jour `from` au jour `to` (pas ceux que l'élève a retirés), du plus ancien au plus récent. @param {Record<string, Day>} days @param {string} from @param {string} to @returns {WeekAlert[]} */
export const weekAlerts = (days, from, to) => Object.keys(days || {}).filter(k => k >= from && k <= to).sort()
  .flatMap(date => activeAlertsOf(days[date]).map(a => ({ kind: a.kind, date })));

/**
 * Première phrase du résumé : « Nadia a signalé un malaise mercredi : l'avis d'un médecin est attendu avant les séances
 * normales. » "" sans signe grave. @param {Client} c @param {readonly WeekAlert[]|undefined} alerts @param {Record<string, Day>|null} days  null : on ne sait plus (bilan déjà rangé) @param {string} today
 */
export function alertsLine(c, alerts, days, today) {
  if (!alerts || !alerts.length) return "";
  const said = joinFr([...new Set(alerts.map(a => `${alertWhat(/** @type {any} */ (a.kind))} ${dayWord(a.date, today)}`))]);
  const dark = alerts.some(a => a.kind === "idees_noires"), wait = !!days && !!clearanceWait(c, days);
  return endDot(`${c.firstName || "Ton élève"} a signalé ${said}${dark ? " : prends de ses nouvelles avant le reste" : wait ? " : l'avis d'un médecin est attendu avant les séances normales" : ""}`);
}

/** `dit` : une réponse du bilan (« Une victoire », « Ce qui a été dur ») parle d'un signe, ou de quelqu'un qui va mal.
 * @typedef {{ kind:'alerte', alert:WeekAlert } | { kind:'douleur', pain:{ zone:string, score:number, date:string, note?:string } } | { kind:'dit', said:import("./said.js").Said }} CheckinCare */
/**
 * Ce qui passe avant le reste dans ce bilan : des idées noires ou des violences écrites, le dernier signe grave signalé, sinon un signe
 * dit dans ses réponses, ou quelqu'un qui va mal (« je pleure tous les soirs »), sinon la plus forte des douleurs fortes, sinon quelqu'un
 * de son entourage qui va mal ; null : rien.
 * @param {{ alerts?:WeekAlert[], metrics?:any, answers?:any }|null|undefined} chk @param {import("../ai/health-read.js").Mother} [mother] son coach la sait enceinte (`toldMother`) @returns {CheckinCare|null}
 */
export function checkinCare(chk, mother) {
  const alerts = (chk && chk.alerts) || [], a = (chk && chk.answers) || {}, said = newsFirst([a.win, a.hard], mother);
  if (alerts.length && !(said && (saidDark(said) || saidHarm(said)))) return { kind: "alerte", alert: alerts[alerts.length - 1] };
  if (said && (saidAlarm(said) || saidHarm(said) || said.read.kind === "larmes")) return { kind: "dit", said };
  const pains = (chk && chk.metrics && Array.isArray(chk.metrics.pains) ? chk.metrics.pains : []).filter((/** @type {any} */ p) => p && isSeverePain(p.score, p.note));
  if (pains.length) return { kind: "douleur", pain: pains.reduce((/** @type {any} */ x, /** @type {any} */ b) => (b.score > x.score ? b : x)) };
  return said && said.read.kind === "proche" ? { kind: "dit", said } : null;
}

/**
 * Ce que dit l'écran du bilan avant tout le reste. @param {CheckinCare} care @param {Client} c @param {Record<string, Day>} days @param {string} today
 * @returns {{ title:string, text:string, tone?:'danger'|'info' }}
 */
export function careNotice(care, c, days, today) {
  if (care.kind === "dit") return bilanNotice(care.said, helpWho(c, today));
  const first = "Prends de ses nouvelles avant de parler du reste : la réponse prête commence par là.";
  if (care.kind === "douleur") return { title: `Douleur forte ${zoneAu(care.pain.zone)} (${care.pain.score}/10), ${dayWord(care.pain.date, today)}`, text: first };
  const wait = care.alert.kind !== "idees_noires" && !!clearanceWait(c, days);
  return { title: `${cap(alertWhat(/** @type {any} */ (care.alert.kind)))}, ${dayWord(care.alert.date, today)}`, text: `${wait ? "L'avis d'un médecin est attendu avant les séances normales. " : ""}${first}` };
}

/**
 * Début de la réponse à ce bilan : des nouvelles d'abord. @param {CheckinCare} care @param {Client} c @param {Record<string, Day>} days @param {string} today @param {boolean} odd  l'autre tournure
 */
export function careWords(care, c, days, today, odd) {
  const first = c.firstName || "";
  if (care.kind === "dit") return bilanNews(care.said, first, odd, helpWho(c, today));
  if (care.kind === "douleur") {
    const p = care.pain, when = dayWord(p.date, today), rest = p.zone === "tete" ? "pas d'effort" : "on ne force pas dessus";
    return odd ? `${endDot(`Avant ta semaine, ${first}, je reviens sur ${zoneTon(p.zone)} : tu as noté ${p.score}/10 ${when}`)} As-tu pu te faire examiner ? D'ici là, ${rest}.`
      : `${endDot(`${first}, d'abord ${zoneTon(p.zone)} : ${p.score}/10 ${when}${p.score >= 8 ? ", c'est beaucoup" : ""}`)} Comment ça va maintenant ? Si ce n'est pas nettement mieux, fais-toi examiner sans attendre. D'ici là, ${rest}.`;
  }
  const kind = care.alert.kind, when = dayWord(care.alert.date, today);
  if (kind === "idees_noires") return `${first}, avant tout : comment tu vas ? Ce que tu m'as dit ${when} compte pour moi. Dis-moi quand je peux t'appeler. Et à tout moment, le 3114 répond, jour et nuit, gratuitement.`;
  const what = alertWhat(/** @type {any} */ (kind)), wait = !!clearanceWait(c, days), now = care.alert.date === today ? "maintenant" : "aujourd'hui";
  return odd ? `${endDot(`Avant ta semaine, ${first} : tu as signalé ${what} ${when}`)} Ça va mieux ?${wait ? " Qu'en dit ton médecin ? D'ici son avis, les séances restent douces." : ""} Si ça recommence, c'est le 15, sans attendre.`
    : `${endDot(`${first}, d'abord toi : tu as signalé ${what} ${when}`)} Comment tu te sens ${now} ?${wait ? " As-tu pu voir un médecin ? D'ici son avis, on garde des séances douces." : ""} Si ça revient, appelle le 15 tout de suite.`;
}
