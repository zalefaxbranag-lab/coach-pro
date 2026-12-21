// @ts-check
/* La première séance et les séances raccourcies, dites pareil partout (Bienvenue, Aujourd'hui, Séances).
   - Ce que contient une séance un jour donné : ce que le moteur construira ce jour-là (`E.todayFor`), jamais les chiffres
     de la séance entière du programme quand la version découverte, express ou douce est prévue (EN-07, EN-08).
   - La première séance proposée dès aujourd'hui un jour de repos (agenda : `today.first`) : une seule phrase, la même
     sur Aujourd'hui, dans Séances et à l'accueil (EN-06). */
import { tsAt } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { shortCount } from "./session.js";
import { lightWords, lowerFirst, sparedWords } from "./session-plan.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * « Ta première séance est prévue demain ; tu peux aussi la faire maintenant. » : la première séance proposée dès
 * aujourd'hui un jour de repos (agenda : `today.first`).
 * @param {string} date jour où elle est prévue @param {string} today
 */
export function firstOfferLine(date, today) {
  return `Ta première séance est prévue ${E.dayWord(date, today)}${NB}; tu peux aussi la faire maintenant.`;
}

/** Titre de la carte du jour quand la première séance est proposée un jour de repos. */
export const FIRST_OFFER_TITLE = "Repos prévu aujourd'hui";

/**
 * La séance un jour de repos où la première séance est proposée (pour un jour de la semaine, en peu de mots) : « ta 1re
 * séance possible dès aujourd'hui ».
 */
export const FIRST_OFFER_SHORT = "ta 1re séance possible dès aujourd'hui";

/**
 * Durée et exercices d'une séance telle que le moteur l'a construite : « 20 min · 3 exercices + échauffement ».
 * @param {TodayPlan} plan
 */
export function planCount(plan) {
  return [plan.minutes ? `${plan.minutes} min` : "", plan.items.length ? shortCount(plan) : ""].filter(Boolean).join(" · ");
}

/**
 * La version prévue quand ce n'est pas la séance entière : « Version découverte », « Version express », ou la séance
 * douce (feu vert attendu, forme du jour) ; "" pour la séance entière.
 * @param {TodayPlan} plan
 */
export function versionOf(plan) {
  if (plan.mode === "legere") return `${lightWords(plan)}, sans charge`;
  if (plan.discovery) return "Version découverte";
  if (plan.express) return "Version express";
  return "";
}

/**
 * En peu de mots, entre parenthèses après le nom : « version découverte, 20 min », « marche et mobilité, 30 min » ;
 * "" pour la séance entière.
 * @param {TodayPlan|null} plan
 */
export function shortWords(plan) {
  if (!plan) return "";
  const v = plan.mode === "legere" ? lowerFirst(lightWords(plan)) : plan.discovery ? "version découverte" : plan.express ? "version express" : "";
  return v && plan.minutes ? `${v}, ${plan.minutes} min` : v;
}

/**
 * Séance douce en attendant le feu vert d'un médecin : « Marche et mobilité, 30 min : tes séances restent douces
 * jusqu'au feu vert d'un médecin. » (EN-08). "" sinon.
 * @param {TodayPlan} plan
 */
export function clearanceLine(plan) {
  if (!plan.clearance || plan.mode !== "legere") return "";
  return `${lightWords(plan)}${plan.minutes ? `, ${plan.minutes} min` : ""}${NB}: tes séances restent douces jusqu'au feu vert d'un médecin.${sparedWords(plan) ? ` Rien n'y sollicite ${sparedWords(plan)}.` : ""}`;
}

/**
 * La séance prévue le jour `entry.date`, telle que le moteur la construira ce jour-là : celle d'aujourd'hui (séance du
 * jour, ou première séance proposée dès aujourd'hui pour la prochaine), sinon la journée vue depuis ce jour-là. Seulement
 * si c'est bien la même séance, dans la même version (découverte, express) ; sinon null (la vue dit alors la séance du
 * programme).
 * @param {World} w @param {Client} me @param {{ date: string, sessionId?: string, express?: boolean }} entry @param {number} now
 * @returns {TodayPlan|null}
 */
export function planOn(w, me, entry, now) {
  if (!entry || !entry.sessionId) return null;
  const today = E.todayOf(me, now);
  if (entry.date < today) return null;
  const cur = E.todayFor(w, me.id, now);
  if (cur && cur.kind === "seance" && !cur.log && cur.sessionId === entry.sessionId) {
    if (entry.date === today) return cur;
    const nx = cur.agenda.next;
    if (cur.agenda.today.first && nx && nx.date === entry.date) return cur;
  }
  if (entry.date === today) return null;
  const p = E.todayFor(w, me.id, tsAt(entry.date, 12, 0, E.tzOf(me)));
  if (!p || p.date !== entry.date || p.kind !== "seance" || p.log || p.sessionId !== entry.sessionId) return null;
  return !!p.agenda.today.express === !!entry.express ? p : null;
}
