// @ts-check
/**
 * Ce que la santé fait passer avant le reste d'un bilan (RE-07, RE-13) : un signe grave signalé dans la semaine, ou une
 * douleur forte. Le résumé le dit en premier, la réponse toute prête commence par prendre des nouvelles (jamais « rien à
 * redire, continue »), et le copilote ne l'écrit pas. Pur : tout vient des arguments.
 */
import { activeAlertsOf, alertWhat, clearanceWait } from "./alerts.js";
import { isSeverePain, zoneAu, zoneTon } from "./readiness.js";
import { dayWord, endDot } from "./util.js";
import { cap, joinFr } from "../lib/format.js";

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

/** @typedef {{ kind:'alerte', alert:WeekAlert } | { kind:'douleur', pain:{ zone:string, score:number, date:string, note?:string } }} CheckinCare */
/**
 * Ce qui passe avant le reste dans ce bilan : le dernier signe grave, sinon la plus forte des douleurs fortes ; null : rien.
 * @param {{ alerts?:WeekAlert[], metrics?:any }|null|undefined} chk @returns {CheckinCare|null}
 */
export function checkinCare(chk) {
  const alerts = (chk && chk.alerts) || [];
  if (alerts.length) return { kind: "alerte", alert: alerts[alerts.length - 1] };
  const pains = (chk && chk.metrics && Array.isArray(chk.metrics.pains) ? chk.metrics.pains : []).filter((/** @type {any} */ p) => p && isSeverePain(p.score, p.note));
  return pains.length ? { kind: "douleur", pain: pains.reduce((/** @type {any} */ a, /** @type {any} */ b) => (b.score > a.score ? b : a)) } : null;
}

/**
 * Ce que dit l'écran du bilan avant tout le reste. @param {CheckinCare} care @param {Client} c @param {Record<string, Day>} days @param {string} today
 * @returns {{ title:string, text:string }}
 */
export function careNotice(care, c, days, today) {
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
