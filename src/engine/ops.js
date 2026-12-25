// @ts-check
/**
 * Opérations immuables de bas niveau sur le monde, partagées par les décisions et les commandes.
 * Identifiants toujours déterministes (préfixe + élève + instant, puis -2, -3…).
 */
import { pushMessage, pushDecision, setDecision } from "../lib/store.js";
import { ENGINE_VERSION, idBase, freeId, cleanId, written } from "./util.js";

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
 * L'heure d'un mot que `from` écrit maintenant dans ce fil : après tout ce que l'autre y a mis, même si son téléphone avance sur le nôtre.
 * Sinon la question d'un élève dont le téléphone retarde passait avant le mot du coach, donc pour déjà répondue : aucune carte chez lui.
 * Chacun de ses mots a la sienne : ils restent dans l'ordre sur tous les appareils.
 * Une commande prend cette heure pour tout ce qu'elle écrit : une carte se rouvre par l'heure exacte du message repris (unsend.js).
 * @param {World} w @param {string} clientId @param {'coach'|'eleve'} from @param {number} now
 */
export function talkNow(w, clientId, from, now) {
  const talk = arr(w.messages).filter(m => m && m.clientId === clientId && m.at > now && written(m.at, now));
  const after = talk.reduce((t, m) => (m.from !== from && m.at >= t ? m.at + 1 : t), now);
  let t = after;
  if (t > now) for (const m of talk) if (m.from === from && m.at >= t) t = m.at + 1;
  return t;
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
