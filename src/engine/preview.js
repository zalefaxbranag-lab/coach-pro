// @ts-check
/**
 * Première séance d'un élève invité qui n'a pas encore ouvert son lien (K11) : ce qu'il trouvera en arrivant, calculé
 * comme l'agenda et la séance du jour (`agenda`, `todayPlan`), comme s'il arrivait maintenant. La version découverte
 * d'un élève Essentiel (CB-13) en sort telle quelle : durée et exercices viennent du moteur, jamais d'un chiffre écrit
 * à la main. Pur : rien n'est écrit dans le monde.
 */
import { todayPlan } from "./session.js";
import { usualMinutes } from "./care-plan.js";
import { fromFirst } from "./arrival.js";
import { clientOf, daysOf, programFor, rulesOf, awaitingInvite, sessionOf, isNum } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */

/**
 * @typedef {{ sessionId:string, name:string, minutes:number|null, fullMinutes:number|null, exercises:number,
 *   discovery:boolean, express:boolean }} FirstSession
 * minutes : durée annoncée de cette première séance (version courte comprise) ; fullMinutes : durée de la séance
 * entière, un jour ordinaire ; exercises : exercices principaux d'une version courte (l'échauffement en
 * plus), sinon tous les exercices.
 */

/**
 * Première séance d'un invité pas encore arrivé. null : élève inconnu, déjà arrivé, sans programme, ou sans séance
 * le jour de son arrivée (rendez-vous en présentiel un jour sans séance, par exemple).
 * @param {World} world @param {string} clientId @param {number} now @returns {FirstSession|null}
 */
export function firstSessionPreview(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c || !c.invite || !isNum(now)) return null;
  const days = daysOf(world, c.id);
  if (!awaitingInvite(c, days)) return null;
  const program = fromFirst(programFor(world, c.id), days);
  if (!program || !Array.isArray(program.sessions) || !program.sessions.length) return null;
  // Arrivée simulée maintenant : un autre objet élève, le monde n'est pas touché.
  const arrived = { ...c, invite: { ...c.invite, joinedAt: now } };
  const coachName = world.coach ? world.coach.firstName : undefined;
  const plan = todayPlan(arrived, program, days, rulesOf(world, c.id), now, { decisions: world.decisions, coachName, solo: !world.coach });
  if (!plan.sessionId) return null;
  const session = sessionOf(program, plan.sessionId);
  const short = !!plan.express;
  const full = usualMinutes(world, c.id, plan.sessionId, now); // telle qu'elle se fera, avec son matériel (ELV-01)
  return {
    sessionId: plan.sessionId,
    name: plan.name || (session && session.name) || "Séance",
    minutes: isNum(plan.minutes) ? /** @type {number} */ (plan.minutes) : null,
    fullMinutes: full > 0 ? full : null,
    exercises: short ? plan.items.filter(it => it.blockType !== "mobilite").length : plan.items.length,
    discovery: !!plan.discovery,
    express: short,
  };
}
