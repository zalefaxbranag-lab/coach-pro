// @ts-check
/**
 * Opérations immuables de bas niveau sur le monde, partagées par les décisions et les commandes.
 * Identifiants toujours déterministes (préfixe + élève + instant, puis -2, -3…).
 */
import { pushMessage, pushDecision, setDecision } from "../lib/store.js";
import { ENGINE_VERSION, idBase, freeId, cleanId } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Message} Message */
/** @typedef {import("../lib/types.js").Decision} Decision */

/** Liste sûre (tableau du monde éventuellement absent). @template T @param {T[]|undefined|null} a @returns {T[]} */
export const arr = a => (Array.isArray(a) ? a : []);

/**
 * Identifiant libre pour un nouvel objet : `id` fourni s'il est propre et libre, sinon base dérivée.
 * @param {unknown} wanted @param {string} prefix @param {string} clientId @param {number} now @param {(id:string) => boolean} exists
 */
export function newId(wanted, prefix, clientId, now, exists) {
  const w = cleanId(wanted);
  if (w && !exists(w)) return w;
  return freeId(idBase(prefix, clientId, now), exists);
}

/**
 * Ajoute un message au fil (identifiant déterministe si absent).
 * @param {World} w @param {Omit<Message, "id"> & {id?:string}} m @param {number} now
 * @returns {World}
 */
export function addMessage(w, m, now) {
  const msgs = arr(w.messages);
  let id = cleanId(m.id);
  if (!id || msgs.some(x => x && x.id === id)) {
    const ids = new Set(msgs.map(x => x && x.id));
    id = newId(null, "m", m.clientId, now, x => ids.has(x));
  }
  return pushMessage({ ...w, messages: msgs }, /** @type {Message} */ ({ ...m, id }));
}

/** @param {World} w @param {string} id */
export const decisionOf = (w, id) => arr(w.decisions).find(d => d && d.id === id) || null;

/**
 * Ajoute une décision (le moteur signe `engine`). Rien si l'id existe déjà.
 * @param {World} w @param {Omit<Decision, "engine">} d @returns {World}
 */
export function addDecision(w, d) {
  if (decisionOf(w, d.id)) return w;
  return pushDecision({ ...w, decisions: arr(w.decisions) }, { ...d, engine: ENGINE_VERSION });
}

/** Change une décision existante. @param {World} w @param {string} id @param {Partial<Decision>} patch */
export function patchDecision(w, id, patch) {
  return decisionOf(w, id) ? setDecision(w, id, patch) : w;
}
