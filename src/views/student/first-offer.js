// @ts-check
/* La première séance et les séances raccourcies, dites pareil partout (Bienvenue, Aujourd'hui, Séances).
   - Ce que contient une séance un jour donné : ce que le moteur construira ce jour-là (`E.todayFor`), jamais les chiffres
     de la séance entière du programme quand la version découverte, express ou douce est prévue (EN-07, EN-08).
   - La première séance proposée dès aujourd'hui un jour de repos (agenda : `today.first`) : une seule phrase, la même
     sur Aujourd'hui, dans Séances et à l'accueil (EN-06). */
import { tsAt } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { gearOfPlan, shortCount } from "./session.js";
import { lightSpared, lightWords, lowerFirst } from "./session-plan.js";
import { call15Now } from "./clearance.js";
import { NB } from "./settings-words.js";
import { talkPending, talkWho } from "../../domain/health.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * « Prévue demain ; tu peux aussi la faire maintenant. », sous « Ta première séance » : proposée dès aujourd'hui un jour
 * de repos (agenda : `today.first`).
 * @param {string} date jour où elle est prévue @param {string} today
 */
export function firstOfferLine(date, today) {
  return `Prévue ${E.dayWord(date, today)}${NB}; tu peux aussi la faire maintenant.`;
}

/**
 * Arrivée en milieu de semaine : chaque jour a sa séance (« lundi A, mercredi B »), la toute première n'est donc pas toujours la
 * première du programme. Pour qui débute, « Séance B » se lirait « j'ai raté la A » : « Rien de manqué : la séance A, c'est lundi. »
 * "" quand la première séance est bien la première du programme, ou après une séance.
 * @param {World} w @param {Client} me @param {{ date: string, sessionId?: string|null, agenda: { days: { date: string, sessionId?: string }[] } }} plan
 */
export function midWeekLine(w, me, plan) {
  const p = E.programFor(w, me.id), a = p && p.sessions[0];
  if (!a || !plan.sessionId || plan.sessionId === a.id || !p.sessions.some(s => s.id === plan.sessionId)) return "";
  const day = plan.agenda.days.find(d => d.date > plan.date && d.sessionId === a.id);
  return day ? `Rien de manqué${NB}: ${E.laSeance(a.name)}, c'est ${E.dayWord(day.date, plan.date)}.` : "";
}

/** Titre de la carte du jour quand la première séance est proposée un jour de repos : l'envie d'abord, le jour prévu dessous. */
export const FIRST_OFFER_TITLE = "Ta première séance";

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

/** Ce qui ne se trouve guère qu'en salle : la séance se dit alors « En salle ». */
const GYM = new Set(["barre", "rack", "machine", "poulie", "barres_paralleles", "landmine", "rameur", "elliptique", "tapis_course", "ski_erg", "battle_rope", "traineau"]);

/**
 * Où se fait la première séance, et avec quoi (EL1-13) : « En salle : haltères, poulie, tapis », « Chez toi ou en salle : tapis, table »,
 * d'après les exercices du jour, donc le matériel noté par l'élève. "" pour une séance douce (marche et mobilité), ou sans exercice.
 * @param {TodayPlan} plan
 */
export function placeLine(plan) {
  if (plan.mode === "legere" || !plan.items.length) return "";
  const gear = gearOfPlan(plan), gym = gear.some(g => GYM.has(g.id));
  const what = gear.filter(g => !gym || !g.home).map(g => lowerFirst(g.label.replace(/\s*\(.*\)$/, "")));
  const where = gear.some(g => g.id === "piscine") ? "À la piscine" : gym ? "En salle" : "Chez toi ou en salle";
  return what.length ? `${where}${NB}: ${what.join(", ")}` : `${where}, sans matériel`;
}

/** Sous la première séance, en version découverte : sa durée et ses exercices sont déjà dits juste au-dessus. */
export const WHOLE_NEXT = "La séance entière viendra la fois suivante.";

/**
 * La version prévue quand ce n'est pas la séance entière : « Version découverte », « Version courte », « Version express », ou la séance
 * douce (feu vert attendu, forme du jour) ; "" pour la séance entière.
 * @param {TodayPlan} plan
 */
export function versionOf(plan) {
  if (plan.mode === "legere") return `${lightWords(plan)}, sans charge`;
  if (plan.discovery) return "Version découverte";
  if (plan.short) return "Version courte";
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
  const v = plan.mode === "legere" ? lowerFirst(lightWords(plan)) : plan.discovery ? "version découverte" : plan.short ? "version courte" : plan.express ? "version express" : "";
  return v && plan.minutes ? `${v}, ${plan.minutes} min` : v;
}

/**
 * Séance douce en attendant le feu vert d'un médecin : « Marche et mobilité, 30 min : tes séances restent douces
 * jusqu'au feu vert d'un médecin. » (EN-08), ou d'en avoir parlé à un professionnel de santé (grossesse, autre raison de `me`,
 * ELV-06). Après un « oui » à la poitrine ou au malaise, le 15 d'abord (EL1-20) : la carte du feu vert, juste dessous, dit le reste. "" sinon.
 * @param {TodayPlan} plan @param {Client} [me]
 */
export function clearanceLine(plan, me) {
  if (!(plan.clearance || (plan.talk && me)) || plan.mode !== "legere") return "";
  const now = plan.clearance ? call15Now(me) : "";
  if (now) return `${lightWords(plan)}, sans charge.${lightSpared(plan).said} ${now}`;
  const until = plan.clearance ? "jusqu'au feu vert d'un médecin" : `tant que tu n'en as pas parlé ${talkWho(talkPending(me && me.health))}`;
  return `${lightWords(plan)}${plan.minutes ? `, ${plan.minutes} min` : ""}${NB}: tes séances restent douces ${until}.${lightSpared(plan).said}`;
}

/**
 * La séance prévue le jour `entry.date`, telle que le moteur la construira ce jour-là : celle d'aujourd'hui (séance du
 * jour, ou première séance proposée dès aujourd'hui pour la prochaine), sinon la journée vue depuis ce jour-là. Seulement
 * si c'est bien la même séance, dans la même version (découverte, express) ; sinon null (la vue dit alors la séance du
 * programme). Une séance d'avant reste à faire : celle-ci quand même, vue de ce jour-là (matériel, zones à ménager, avis
 * médical attendu, ELV-01).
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
  const at = tsAt(entry.date, 12, 0, E.tzOf(me)), p = E.todayFor(w, me.id, at);
  if (!p || p.date !== entry.date || p.kind !== "seance" || p.log) return null;
  if (p.sessionId === entry.sessionId && !!p.agenda.today.express === !!entry.express) return p;
  return entry.express ? null : E.todayFor(w, me.id, at, { sessionId: entry.sessionId });
}
