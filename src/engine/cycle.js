// @ts-check
/**
 * Cycle menstruel : privé par défaut. Trois partages, au choix de l'élève : « rien » ; « phase » (le jour du cycle et « règles »,
 * jamais le détail) ; « ressenti » (en plus, comment l'élève se sent, ses signes, et ce que sa séance en a fait). Jamais le flux.
 * Aucune prédiction d'ovulation ni de fertilité ; seule une estimation de la date des prochaines règles, par simple moyenne, si le
 * cycle est régulier (pour l'élève seulement).
 * Le lien avec les séances (`easeFor`, domain/cycle-day.js) : ce que l'élève NOTE aujourd'hui adapte la séance du jour, tout de suite ;
 * le calendrier seul ne change rien, et son programme non plus. L'élève peut garder la séance normale, ou couper ce lien.
 * Grossesse ou accouchement récent (engine/care.js) : le compte des jours et l'estimation se taisent (`paused`). L'absence
 * de règles y est normale ; annoncer « vers le 18 janv. » ou s'en étonner n'aurait pas de sens, et peut faire mal.
 */
import { clientOf, daysOf, todayOf, dn, kn, mean, clamp } from "./util.js";
import { pregnancyCare } from "./care.js";
import { painListOf } from "./readiness.js";
import { easeOf, signsOf, cycleShared, cycleFeltShared } from "../domain/cycle-day.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").World} World */
/**
 * @typedef {{ enabled:boolean, regular:boolean, day?:number, inPeriod:boolean, lastStart?:string, avgLength?:number,
 *   nextPeriod?:string, bled?:number, feel?:1|2|3, signs?:import("../domain/cycle-day.js").CycleSign[], paused?:'grossesse'|'nsp', bleeding?:boolean }} CycleInfo
 * bled : jours de règles de ce cycle, du premier au dernier noté (à aujourd'hui, si elles sont en cours).
 * paused : pas de compte des jours (« nsp » : l'élève ne sait pas encore si elle attend un enfant) ; bleeding : des
 * saignements notés aujourd'hui ou hier pendant ce temps-là, à signaler à un professionnel de santé.
 */

/** Des règles notées ce jour-là. @param {Day|undefined} d */
export const flowing = d => !!(d && d.cycle && d.cycle.flow && d.cycle.flow !== "aucun");

/** Tout le monde ne note pas chaque jour : moins de dix jours après un début, des règles notées sont les mêmes ; et sans autre note, des
 *  règles commencées sont dites en cours jusqu'au cinquième jour. */
const SAME_PERIOD = 10, USUAL_PERIOD = 5;

/**
 * Débuts de règles notés, du plus ancien au plus récent : un jour de règles après deux jours sans, et pas les mêmes qu'au début d'avant.
 * @param {Record<string, Day>|undefined|null} days @returns {string[]}
 */
export function periodStarts(days) {
  const D = days || {};
  /** @type {string[]} */
  const out = [];
  let last = -Infinity;
  for (const k of Object.keys(D).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x) && flowing(D[x])).sort()) {
    const d = dn(k);
    if (flowing(D[kn(d - 1)]) || flowing(D[kn(d - 2)]) || d - last < SAME_PERIOD) continue;
    out.push(k);
    last = d;
  }
  return out;
}

/**
 * Où en est le cycle (vu par l'élève).
 * @param {Client} client @param {Record<string, Day>} days @param {string} today @returns {CycleInfo}
 */
export function cycleInfo(client, days, today) {
  const cy = client && client.cycle;
  const enabled = !!(cy && cy.enabled), regular = !!(cy && cy.regular);
  /** @type {CycleInfo} */
  const out = { enabled, regular, inPeriod: false };
  if (!enabled) return out;
  const D = days || {};
  const t = dn(today);
  const starts = periodStarts(D).map(dn).filter(d => d <= t && d >= t - 120);
  const td = D[today];
  if (td && td.cycle && td.cycle.feel) out.feel = td.cycle.feel;
  const signs = signsOf(td && td.cycle);
  if (signs.length) out.signs = signs;
  const care = pregnancyCare(client);
  if (care) {
    out.paused = care.unsure ? "nsp" : "grossesse";
    if (flowing(td) || flowing(D[kn(t - 1)])) out.bleeding = true;
    return out;
  }
  if (!starts.length) return out;
  const last = starts[starts.length - 1];
  out.lastStart = kn(last);
  out.day = t - last + 1;
  let noted = t, bled = t;
  while (!(D[kn(noted)] && D[kn(noted)].cycle && D[kn(noted)].cycle.flow)) noted--;
  while (!flowing(D[kn(bled)])) bled--;
  // Le dernier flux noté dit si elles sont finies ; sans note depuis, elles durent le temps habituel.
  out.inPeriod = noted === bled && (noted === t || out.day <= USUAL_PERIOD || (noted === t - 1 && out.day <= 7));
  out.bled = out.inPeriod ? out.day : bled - last + 1;
  const gaps = starts.slice(1).map((s, i) => s - starts[i]).filter(g => g >= 18 && g <= 45);
  const avg = mean(gaps);
  if (avg !== undefined) out.avgLength = Math.round(clamp(avg, 21, 40));
  if (regular && out.avgLength) out.nextPeriod = kn(last + out.avgLength);
  return out;
}

/**
 * Ce que la note de cycle de cette journée demande à la séance (`easeOf`) ; null : rien. Suivi éteint, lien coupé par l'élève, ou
 * grossesse et accouchement récent (la séance y est déjà prudente, pour une autre raison) : null aussi.
 * @param {Client|null|undefined} client @param {Day|null|undefined} day @returns {import("../domain/cycle-day.js").Ease|null}
 */
export function easeFor(client, day) {
  const cy = client && client.cycle;
  if (!cy || !cy.enabled || cy.adapt === false || !day || !day.cycle || pregnancyCare(client)) return null;
  return easeOf(day.cycle, day.readiness && day.readiness.energy);
}

/**
 * Séance faite, allégée pour ce que l'élève avait noté de son cycle ce jour-là (et pas pour une douleur) ? Pour la relire telle qu'elle était dite.
 * @param {Client|null|undefined} client @param {Day|null|undefined} day @param {{ mode?: string, reprise?: unknown }|null|undefined} log
 */
export function loggedForCycle(client, day, log) {
  const ease = log && !log.reprise && (log.mode === "prudente" || log.mode === "legere") ? easeFor(client, day) : null;
  return !!ease && ease.level > 0 && !painListOf(day && day.readiness).length;
}

/**
 * Ce que le coach voit du cycle : rien si l'élève ne partage pas ; sinon le jour (« Jour 3 du cycle, règles » ou « Jour 12 du
 * cycle »), et, si l'élève partage son ressenti, celui d'aujourd'hui (`feel`, `signs`). Jamais le flux ni la date estimée.
 * @param {World} world @param {string} clientId @param {number} now
 * @returns {{ label:string, feel?:1|2|3, signs?:import("../domain/cycle-day.js").CycleSign[] }|null}
 */
export function coachCycleView(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c || !c.cycle || !c.cycle.enabled || !cycleShared(c)) return null;
  // Suivi terminé : le compte des jours ne continue pas sous les yeux de son ancien coach.
  if (c.status === "termine") return null;
  // Dit seulement à l'assistant : rien ne change ici, sinon ce silence soudain le dirait au coach.
  const care = pregnancyCare(c), h = care && care.priv && c.health ? { ...c.health, said: undefined } : c.health;
  const info = cycleInfo(h === c.health ? c : { ...c, health: h }, daysOf(world, clientId), todayOf(c, now));
  // Sans dire pourquoi : la réponse au questionnaire a sa propre carte.
  if (info.paused) return { label: "Pas de compte des jours en ce moment." };
  const felt = cycleFeltShared(c) ? { ...(info.feel ? { feel: info.feel } : {}), ...(info.signs ? { signs: info.signs } : {}) } : {};
  if (!info.day) return { label: "Cycle partagé, pas de saisie récente.", ...felt };
  return { label: `Jour ${info.day} du cycle${info.inPeriod ? ", règles" : ""}`, ...felt };
}
