// @ts-check
/**
 * Détour (VC-07) : des jours passés avec un autre programme avant de reprendre celui d'avant (« Revenir à « Full body
 * débutant » », program-back.js). Le programme repris garde sa date d'assignation, donc toute son histoire ; les jours passés
 * ailleurs sont des entrées de `client.pastPrograms`, après son premier jour. Pour lui, ils se lisent comme une pause : ils ne
 * comptent pas dans ses semaines (`progressOf`), rien n'y est prévu ni manqué et le retard repart de zéro (agenda.js).
 * - `aside` : l'autre programme a servi. Ses jours restent les siens (`programOn`), et l'assiduité les juge avec son rythme, dès
 *   la première séance faite (`plannedIn`).
 * - `idle` : personne ne l'avait commencé (assigné par erreur). L'entrée est au nom du programme repris : une séance en
 *   présentiel que personne n'a notée attend toujours sa réponse (presence.js), une séance oubliée se note avec ses exercices. `rdv` : les
 *   séances que l'autre programme avait prévues avec le coach sont gardées jour par jour (rdv.js), ces jours-là et aucun autre (V5C-01).
 * Pur : tout vient des arguments.
 */
import { isKey, programStart } from "./util.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").PastProgram} PastProgram */

/** Dans l'ordre des jours. @param {PastProgram} x @param {PastProgram} y */
export const byFrom = (x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0);

/** @type {PastProgram[]} */
const NONE = [];

/** Un détour de ce programme ? @param {PastProgram} e @param {string} programId */
export const isDetour = (e, programId) => (e.programId === programId ? !!e.idle : !!e.aside);

/**
 * Détours d'un programme depuis son premier jour, dans l'ordre. Presque toujours vide.
 * @param {Client|null|undefined} client @param {Program|null|undefined} program @returns {PastProgram[]}
 */
export function detoursOf(client, program) {
  const list = client && Array.isArray(client.pastPrograms) ? client.pastPrograms : NONE;
  if (!program || !list.some(e => !!e && isDetour(e, program.id))) return NONE;
  const start = programStart(client, program).key;
  // Ses rendez-vous gardés ailleurs (`rdv`) : pour l'agenda, des jours comme les autres d'un détour, sans question à lui.
  return list.filter(e => !!e && isDetour(e, program.id) && isKey(e.from) && isKey(e.to) && e.from <= e.to && (!start || e.from >= start)).map(e => (e.idle && e.rdv ? { ...e, idle: false } : e)).sort(byFrom);
}

/** Le détour où tombe ce jour, s'il y en a un. @param {PastProgram[]} detours @param {string} key */
export const detourOn = (detours, key) => detours.find(e => e.from <= key && key <= e.to);
