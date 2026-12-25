// @ts-check
/**
 * La journée d'un élève, dite à son coach (fiche, « Aujourd'hui »).
 * - `formOfDay` : sa forme telle qu'il l'a donnée, même à moitié (RC-04 : « j'ai mal dormi », dicté, ne se lit jamais « rien
 *   noté ») : ce qui est dit, puis ce qui ne l'est pas. Une ligne par douleur (RE-11). Une douleur forte d'un jour d'avant sans
 *   nouvelles passe avant tout (RE-03, la même règle que sa séance : `strongPending`), puis celle que personne n'a examinée
 *   (`examPending`), et « Aucune douleur » ne s'écrit que
 *   si l'élève l'a dit pour toutes (`pain: null`), jamais pour une seule zone qui va mieux.
 * - `modeSaid` : pourquoi sa séance est adaptée, la vraie raison (un feu vert de médecin attendu n'est pas une « forme basse »).
 * Seulement ce que l'élève partage (shared.js). Pur.
 */
import { zoneLabel } from "../domain/zones.js";
import { jointWhy } from "../domain/health.js";
import { cycleFeltShared } from "../domain/cycle-day.js";
import { joinFr } from "../lib/format.js";
import { fmtDuration } from "../lib/dates.js";
import { isNum, daysOf, todayOf, rulesOf, dayWord } from "./util.js";
import { painListOf, painOf, painAnswered, strongPending, HEAD_SOFT } from "./readiness.js";
import { isSignal } from "./hurt.js";
import { examPending } from "./exam.js";
import { careZonesOf } from "./session.js";
import { careHushed } from "./care.js";
import { breakSaid, breakWords } from "./reprise.js";
import { sessionsUnseen } from "./reach.js";
import { coachDays, coachSees, formSeen } from "./shared.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Readiness} Readiness */
/** Une ligne de la tuile (`tone` : "" sans couleur, "off" pour ce qui n'est pas dit). @typedef {{ key:string, icon:string, text:string, tone:""|"ok"|"warn"|"danger"|"off" }} DayLine */

const NIGHT = ["Mauvaise nuit", "Nuit correcte", "Bonne nuit"];
const ENERGY = ["Énergie basse", "Énergie moyenne", "Énergie haute"];

/** « Mauvaise nuit (5 h) », « Nuit de 7 h 15 » (jamais « 7,25 h » ; les heures seules ne disent pas si elle était bonne), ou "". @param {Readiness} r */
export function nightSaid(r) {
  const h = isNum(r.sleepH) ? fmtDuration(/** @type {number} */ (r.sleepH) * 60).replace(/ /g, "\u00a0") : "", word = NIGHT[Number(r.sleep) - 1] || "";
  return word ? `${word}${h ? ` (${h})` : ""}` : h ? `Nuit de ${h}` : "";
}
/** « Énergie basse », ou "". @param {Readiness} r */
export const energySaid = r => ENERGY[Number(r.energy) - 1] || "";

/**
 * La forme du jour, ligne par ligne. `said` : quelque chose est dit aujourd'hui (une réponse à « Tu vas mieux ? » seule n'est
 * pas une forme du jour). Rien à montrer (pas partagée, rien de dit et rien en attente) : aucune ligne.
 * @param {World} w @param {Client} c @param {number} now @returns {{ lines:DayLine[], said:boolean }}
 */
export function formOfDay(w, c, now) {
  /** @type {DayLine[]} */
  const lines = [];
  if (!coachSees(c, "forme")) return { lines, said: false };
  const days = daysOf(w, c.id), today = todayOf(c, now), threshold = rulesOf(w, c.id).painThreshold;
  const r = (coachDays(c, days)[today] || {}).readiness || null;
  const asked = strongPending(days, today);
  for (const p of asked) lines.push({ key: `ask-${p.zone}`, icon: "triangle-alert", tone: "danger", text: `${zoneLabel(p.zone)} : pas de nouvelles depuis ${dayWord(p.date, today)} (${p.score}/10)` });
  for (const p of examPending(days, today, careZonesOf(c))) lines.push({ key: `exam-${p.zone}`, icon: "triangle-alert", tone: "warn", text: `${zoneLabel(p.zone)} : pas encore d'avis médical ${p.date === today ? `(${p.score}/10 plus tôt aujourd'hui)` : `depuis ${dayWord(p.date, today)} (${p.score}/10)`}` });
  const night = r ? nightSaid(r) : "", energy = r ? energySaid(r) : "", pains = painListOf(r), aches = painAnswered(r);
  if (!r || !(night || energy || aches)) return { lines, said: false };
  if (night) lines.push({ key: "nuit", icon: "moon", tone: r.sleep === 1 ? "warn" : "", text: night });
  if (energy) lines.push({ key: "energie", icon: "zap", tone: r.energy === 1 ? "warn" : "", text: energy });
  for (const p of pains) lines.push({ key: `mal-${p.zone}`, icon: "triangle-alert", tone: isSignal(p, threshold) ? "danger" : "warn", text: `Douleur : ${zoneLabel(p.zone).toLowerCase()}, ${p.score}/10` });
  // « Je n'ai plus mal » ne vaut que pour sa zone (une note 0, dans les anciennes journées, aussi).
  const zero = painOf(r), over = [...(Array.isArray(r.noPain) ? r.noPain : []), ...(zero && !zero.score ? [zero.zone] : [])];
  if (r.pain === null) lines.push({ key: "aucune", icon: "circle-check", tone: "ok", text: "Aucune douleur" });
  else for (const z of new Set(over)) if (!pains.some(p => p.zone === z)) lines.push({ key: `fini-${z}`, icon: "circle-check", tone: "ok", text: `${zoneLabel(z)} : plus de douleur` });
  const rest = [night ? "" : "nuit", energy ? "" : "énergie", aches ? "" : "douleur"].filter(Boolean);
  if (rest.length) lines.push({ key: "reste", icon: "circle-help", tone: "off", text: `Pas dit : ${joinFr(rest)}` });
  return { lines, said: true };
}

/** Ce que l'élève ressent de son cycle, en mots pour son coach ; "" : pas partagé (il lit « adaptée », sans raison). @param {Client} c @param {import("./session.js").TodayPlan} plan */
const cycleSaid = (c, plan) => (cycleFeltShared(c) && plan.ease ? plan.ease.said || "journée difficile" : "");

/**
 * Pourquoi la séance du jour est adaptée, à la suite de sa durée : « version légère (forme basse) », « mode prudent (douleur
 * signalée) », "" pour une séance normale. Dans l'ordre où la séance se décide (`buildPlan`, session.js) : le feu vert d'un médecin
 * d'abord. Une raison que l'élève ne partage pas ne se dit pas : « version adaptée aujourd'hui ».
 * @param {World} w @param {Client} c @param {import("./session.js").TodayPlan} plan
 */
export function modeSaid(w, c, plan) {
  const { mode } = plan, days = daysOf(w, c.id), seen = formSeen(c, days, plan.date);
  if (mode === "legere") {
    const why = (/** @type {string} */ t) => `version légère (${t})`;
    if (plan.clearance) return why("feu vert d'un médecin attendu"); // dit au coach quel que soit le partage, comme sa carte
    // « En parler d'abord » (ELV-06) : le questionnaire, que le coach lit toujours ; une grossesse dite en privé, jamais.
    if (plan.talk) return why(careHushed(c) ? "adaptée aujourd'hui" : "avis d'un professionnel de santé attendu");
    if (plan.modeBy === "cycle") return why(cycleSaid(c, plan) || "adaptée aujourd'hui");
    const r = seen ? plan.readiness : null, head = painListOf(r).find(p => p.zone === "tete");
    if (!r) return why("adaptée aujourd'hui");
    return r.afterSick === "unpeu" ? why("se remet d'un jour malade") : r.sleep === 1 && r.energy === 1 ? why("forme basse")
      : head && head.score >= HEAD_SOFT ? why("mal de tête") : "version légère";
  }
  if (mode !== "prudente") return "";
  // App sur un autre téléphone, séances sans le coach : on sait ce qui est noté ici, pas ce qui a été fait (RC-06).
  if (plan.modeBy === "reprise" && plan.reprise) return sessionsUnseen(w, c) ? `séance de reprise (rien de noté ici depuis ${breakWords(plan.reprise.days)})` : `séance de reprise (après ${breakSaid(plan.reprise)})`;
  // Questionnaire santé, que le coach lit toujours : « os ou articulation », sans savoir où.
  if (plan.modeWhy === jointWhy() || plan.modeWhy === jointWhy(true)) return "mode prudent (os ou articulation, sans savoir où)";
  if (plan.modeBy === "cycle") { const said = cycleSaid(c, plan); return said ? `version adaptée (${said})` : "version adaptée aujourd'hui"; }
  if (plan.modeBy === "grossesse") return careHushed(c) ? "version adaptée aujourd'hui" : "mode prudent (grossesse ou accouchement récent)";
  if (!seen) return "version adaptée aujourd'hui";
  const threshold = rulesOf(w, c.id).painThreshold;
  if (painListOf(plan.readiness).some(p => isSignal(p, threshold))) return "mode prudent (douleur signalée)";
  return plan.ask && plan.ask.length ? "mode prudent (douleur forte, sans nouvelles)"
    : plan.exam && plan.exam.length ? "mode prudent (douleur forte, pas encore examinée)" : "mode prudent";
}

/** Ce qui, de cette journée, a été noté mais ne se lit pas (période restée privée) : ni « noté », ni « rien noté ». @param {World} w @param {Client} c @param {string} date @returns {Set<string>} */
export function hiddenToday(w, c, date) {
  const raw = daysOf(w, c.id)[date] || /** @type {any} */ ({}), seen = coachDays(c, daysOf(w, c.id))[date] || /** @type {any} */ ({});
  /** @type {Set<string>} */
  const out = new Set();
  if (raw !== seen) for (const [f, word] of [["readiness", "forme"], ["weight", "poids"], ["measures", "mensurations"], ["meals", "repas"], ["habits", "habitudes"]]) if (raw[f] && !seen[f]) out.add(word);
  return out;
}
