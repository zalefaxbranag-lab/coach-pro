// @ts-check
/**
 * Ce que la santé fait passer avant le reste d'un bilan (RE-07, RE-13) : un signe grave signalé dans la semaine, ou une
 * douleur forte. Le résumé le dit en premier, la réponse toute prête commence par prendre des nouvelles (jamais « rien à
 * redire, continue »), et le copilote ne l'écrit pas. De même quand une réponse du bilan (« J'ai eu la tête qui tourne deux
 * fois ») parle d'un signe (ELV-03, said.js). Sans être un signe, une grossesse annoncée ou ce qui pèse (« j'en peux plus », « je
 * saute des repas ») se lit d'abord aussi (`checkinTold`). Pur : tout vient des arguments.
 */
import { activeAlertsOf, alertWhat, clearanceWait } from "./alerts.js";
import { isSeverePain, zoneAu, zoneTon } from "./readiness.js";
import { dayWord, endDot, helpWho } from "./util.js";
import { cap, joinFr } from "../lib/format.js";
import { newsFirst, saidAlarm, saidDark, saidHarm, bilanNews, bilanNotice, quoted } from "./said.js";
import { heavyIn } from "../ai/heavy-read.js";
import { aboutFood, bestSpoken, noCopilot } from "./heavy-replies.js";
import { birthNews, birthPending } from "./birth-news.js";
import { toldMother } from "./care.js";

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

/* ================= Ce qui pèse, sans être un signe ================= */

/** `text` : la réponse qui le dit, telle qu'écrite.
 * @typedef {{ kind:'naissance', text:string, news:import("./birth-news.js").BirthNews } | { kind:'lourd', text:string, heavy:import("../ai/heavy-read.js").Heavy }} CheckinTold */
/**
 * Ce que ses réponses demandent d'accueillir avant les chiffres : une grossesse qu'il vient d'annoncer, sinon ce qui pèse le plus.
 * `checkinCareNow` passe avant. @param {{ answers?:any }|null|undefined} chk @param {Client} c @param {string} today @returns {CheckinTold|null}
 */
export function checkinTold(chk, c, today) {
  const a = (chk && chk.answers) || {}, texts = [a.hard, a.win].filter(x => typeof x === "string" && x.trim());
  if (!texts.length) return null;
  const born = birthPending(c) ? texts.find(t => birthNews([t], c, today)) : undefined, news = born ? birthNews(texts, c, today) : null;
  if (born && news) return { kind: "naissance", text: born, news };
  const hit = heavyIn(texts, !!toldMother(c));
  return hit && { kind: "lourd", text: hit.text, heavy: hit.kind };
}

/** Le copilote ne lit ni n'écrit ce bilan : ces mots restent entre l'élève et son coach. @param {CheckinTold|null|undefined} told */
export const toldQuiet = told => !!told && (told.kind === "naissance" || noCopilot(told.heavy));

/** Ce que l'écran du bilan en dit au coach ; null : la réponse prête suffit. @param {CheckinTold} told @param {Client} c @returns {{ title:string, text:string }|null} */
export function toldNotice(told, c) {
  const first = c.firstName || "Ton élève";
  if (told.kind === "naissance") return { title: `${first} t'annonce ${told.news.kind === "naissance" ? "un accouchement" : "une grossesse"}`, text: "La réponse prête l'accueille d'abord. Ses séances restent douces en attendant l'avis d'un professionnel de santé." };
  return bestSpoken(told.heavy) ? { title: "Un appel vaudra mieux qu'un message", text: `${first} t'a écrit ${quoted(told.text)}. La réponse prête en parle d'abord${aboutFood(told.heavy) ? ", sans bravo ni chiffre de poids" : ""}.` } : null;
}
