// @ts-check
/**
 * Relecture d'un import gardée jusqu'à « Enregistrer » ou « Abandonner » (CP-08) : un rechargement, un appel qui
 * interrompt, ou iOS qui ferme l'app ne font plus relancer une lecture (lente et payante). Copiée dans IndexedDB
 * (magasin « kv », clé `import:<espace>`) après une courte pause, et tout de suite quand l'app passe en arrière-plan.
 * Le monde n'est jamais touché : seul « Enregistrer » écrit le programme.
 *
 * Seule une lecture faite par l'IA est gardée (l'exemple se rouvre en un geste). Une relecture née dans un autre
 * monde (démo recréée) n'est jamais reprise. Stockage refusé (navigation privée) : rien n'est gardé, comme avant.
 */
import { idbDel, idbGet, idbSet, isUnavailable } from "../../lib/idb.js";
import { logError, store } from "../../lib/store.js";

/** @typedef {import("./import-review.js").Review} Review */
/** Relecture rangée : la relecture, son heure, le monde où elle est née. @typedef {{ review: Review, at: number, world?: number }} KeptReview */

/** Pause (ms) avant d'écrire (une frappe au clavier n'écrit pas à chaque lettre). */
export const KEEP_WAIT = 400;

/** @param {string} ns */
const keyOf = ns => `import:${ns}`;
/** Écriture en attente : l'espace et la relecture (null : à effacer). @type {{ ns: string, rec: KeptReview|null }|null} */
let pending = null;
/** @type {any} */
let timer = null;

/** Identité du monde ouvert (sa date de création). @returns {number|undefined} */
function worldStamp() {
  if (!store.has()) return undefined;
  const at = store.get().createdAt;
  return typeof at === "number" ? at : undefined;
}

/**
 * Relecture rangée lisible ? (forme abîmée : non)
 * @param {any} r @returns {r is KeptReview}
 */
export function validKept(r) {
  const v = r && typeof r === "object" ? r.review : null;
  return !!v && typeof v === "object" && typeof r.at === "number" && !!v.draft && typeof v.draft === "object"
    && typeof v.draft.id === "string" && Array.isArray(v.draft.sessions) && Array.isArray(v.lines) && Array.isArray(v.kept)
    && (v.label === "ia" || v.label === "exemple") && typeof v.fileName === "string";
}

/**
 * La relecture en cours rangée pour l'espace ouvert, ou null (rien, forme abîmée, autre monde : effacée).
 * @returns {Promise<KeptReview|null>}
 */
export async function loadKept() {
  if (!store.has() || store.memoryOnly) return null;
  const ns = store.ns;
  if (pending && pending.ns === ns) return pending.rec;
  try {
    const r = await idbGet("kv", keyOf(ns));
    if (r === undefined || r === null) return null;
    const stamp = worldStamp();
    if (!validKept(r) || (stamp !== undefined && typeof r.world === "number" && r.world !== stamp)) {
      idbDel("kv", keyOf(ns)).catch(() => {});
      return null;
    }
    return r;
  } catch (e) {
    if (!isUnavailable(e)) logError("relecture", e);
    return null;
  }
}

/**
 * Garde la relecture en cours (après la pause). Une relecture d'exemple n'est pas gardée.
 * @param {Review} review
 */
export function keepReview(review) {
  if (!store.has() || store.memoryOnly || !review || review.label !== "ia") return;
  const stamp = worldStamp();
  schedule({ ns: store.ns, rec: { review, at: Date.now(), ...(stamp !== undefined ? { world: stamp } : {}) } });
}

/** Oublie la relecture rangée (enregistrée, abandonnée). */
export function dropKept() {
  if (!store.has() || store.memoryOnly) return;
  schedule({ ns: store.ns, rec: null }, true);
}

/** @param {{ ns: string, rec: KeptReview|null }} p @param {boolean} [now] */
function schedule(p, now = false) {
  pending = p;
  clearTimeout(timer);
  listen();
  if (now) flushKept(); else timer = setTimeout(flushKept, KEEP_WAIT);
}

/** Écrit tout de suite ce qui attend la pause (l'app passe en arrière-plan, la page se ferme). */
export function flushKept() {
  clearTimeout(timer);
  timer = null;
  const p = pending;
  if (!p) return;
  pending = null;
  (p.rec ? idbSet("kv", keyOf(p.ns), p.rec) : idbDel("kv", keyOf(p.ns)))
    .catch(e => { if (!isUnavailable(e)) logError("relecture", e); });
}

let listening = false;
function listen() {
  if (listening || typeof document === "undefined" || typeof addEventListener !== "function") return;
  listening = true;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushKept(); });
  addEventListener("pagehide", flushKept);
}
