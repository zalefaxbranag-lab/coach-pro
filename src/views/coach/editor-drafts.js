// @ts-check
/**
 * Brouillons de l'éditeur de programme (CP-02, CP-35). Les modifications non enregistrées d'un programme survivent à un
 * changement d'écran, à un rechargement et à la fermeture de l'app par iOS : gardées en mémoire pour la visite et
 * copiées dans IndexedDB (magasin « kv », clé `draft:<espace>:<id du programme>`) après une courte pause, et tout de
 * suite quand l'app passe en arrière-plan. Le monde n'est jamais touché : seul « Enregistrer » écrit le programme.
 *
 * Un brouillon retient le programme tel qu'il était au départ (`base`, `version`) et le monde où il est né
 * (`world`, son `createdAt`) : une démo recréée ne reprend jamais le brouillon d'une autre, et un programme enregistré
 * depuis (autre appareil, mise à jour du modèle) n'est jamais effacé : les deux se rejoignent (`E.joinDraft`, RC1-02).
 * Stockage refusé (navigation privée) : le brouillon reste en mémoire seulement, et l'éditeur garde l'alerte du
 * navigateur avant de quitter la page (`draftsAtRisk`).
 */
import { useEffect, useReducer } from "../../lib/html.js";
import { idbDel, idbGet, idbKeys, idbSet, isUnavailable } from "../../lib/idb.js";
import { logError, store } from "../../lib/store.js";
import { sameContent } from "./editor-model.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** Brouillon rangé ; `base` manque à ceux d'une version plus ancienne de l'app. @typedef {{ draft: Program, version: number, at: number, world?: number, base?: Program }} DraftRec */

const PREFIX = "draft:";
/** Pause (ms) avant d'écrire un brouillon modifié (une frappe au clavier n'écrit pas à chaque lettre). */
export const DRAFT_WAIT = 400;

/** Brouillons connus, par « espace:id ». @type {Map<string, DraftRec>} */
const mem = new Map();
/** Espace dont les brouillons rangés ont été lus ("" : pas encore). */
let loadedNs = "";
/** @type {Promise<void>|null} */
let loading = null;
/** Écritures en attente de la pause, par « espace:id ». @type {Map<string, any>} */
const timers = new Map();
/** Écritures lancées, pas encore confirmées. */
let inflight = 0;
/** Une écriture a échoué (quota, stockage refusé) : le brouillon n'est sûr qu'en mémoire. */
let failing = false;
/** @type {Set<() => void>} */
const subs = new Set();
const emit = () => { for (const f of [...subs]) f(); };

/** @param {string} ns @param {string} id */
const memKey = (ns, id) => `${ns}:${id}`;
/** @param {string} ns @param {string} id */
const dbKey = (ns, id) => `${PREFIX}${ns}:${id}`;
/** Identité du monde ouvert (sa date de création). @returns {number|undefined} */
function worldStamp() {
  if (!store.has()) return undefined;
  const at = store.get().createdAt;
  return typeof at === "number" ? at : undefined;
}

/**
 * Brouillon rangé lisible pour ce programme ? (forme abîmée ou d'un autre programme : non)
 * @param {any} r @param {string} id @returns {r is DraftRec}
 */
export function validDraft(r, id) {
  return !!r && typeof r === "object" && !!r.draft && typeof r.draft === "object" && r.draft.id === id
    && Array.isArray(r.draft.sessions) && typeof r.version === "number";
}

/** Le programme d'où part ce brouillon, s'il l'a gardé. @param {DraftRec} rec @returns {Program|null} */
export const startOf = rec => (rec.base && typeof rec.base === "object" && Array.isArray(rec.base.sessions) ? rec.base : null);

/**
 * Que faire d'un brouillon à l'ouverture du programme `saved` ?
 *  - `none` : rien à reprendre (pas de brouillon, ou identique à la version enregistrée) ;
 *  - `same` : on le reprend ; parti d'une version plus ancienne, ce qui a changé depuis s'y ajoute (`base`) ;
 *  - `stale` : le programme a été enregistré depuis, et ce brouillon (gardé par une version plus ancienne de l'app) ne sait pas
 *    d'où il part : on demande, car le reprendre remplacerait cette version.
 * @param {DraftRec|null|undefined} rec @param {Program} saved
 * @returns {{ kind: 'none'|'same'|'stale', rec: DraftRec|null }}
 */
export function restoreOf(rec, saved) {
  if (!rec || !validDraft(rec, saved.id) || sameContent(rec.draft, saved)) return { kind: "none", rec: null };
  return { kind: startOf(rec) || rec.version === (saved.version || 1) ? "same" : "stale", rec };
}

/** Lit une fois les brouillons rangés de l'espace ouvert ; retire ceux d'un autre monde ou d'un programme disparu. */
export function loadDrafts() {
  if (!store.has()) return Promise.resolve();
  const ns = store.ns;
  if (loadedNs === ns) return Promise.resolve();
  if (loading) return loading;
  const p = (async () => {
    try {
      const keys = /** @type {unknown[]} */ ((await idbKeys("kv")) || []);
      const start = `${PREFIX}${ns}:`;
      const w = store.get();
      const stamp = worldStamp();
      for (const k of keys) {
        if (typeof k !== "string" || !k.startsWith(start)) continue;
        const id = k.slice(start.length);
        if (mem.has(memKey(ns, id))) continue; // plus récent, déjà en mémoire
        const r = await idbGet("kv", k);
        const gone = !validDraft(r, id) || (stamp !== undefined && typeof r.world === "number" && r.world !== stamp)
          || !(w.programs || []).some(x => x && x.id === id);
        if (gone) { idbDel("kv", k).catch(() => {}); continue; }
        mem.set(memKey(ns, id), r);
      }
    } catch (e) { if (!isUnavailable(e)) logError("brouillons", e); }
    loadedNs = ns;
  })().finally(() => { loading = null; emit(); });
  loading = p;
  return p;
}

/** Brouillon connu d'un programme de l'espace ouvert. @param {string} id @returns {DraftRec|null} */
export const getDraft = id => mem.get(memKey(store.ns, id)) || null;

/**
 * Garde le brouillon d'un programme (mémoire tout de suite, IndexedDB après la pause).
 * @param {string} id @param {Program} draft @param {number} version version enregistrée d'où il part @param {Program} [base] cette version, entière
 */
export function putDraft(id, draft, version, base) {
  const ns = store.ns;
  const k = memKey(ns, id);
  const had = mem.has(k);
  const stamp = worldStamp();
  mem.set(k, { draft, version, at: Date.now(), ...(stamp !== undefined ? { world: stamp } : {}), ...(base ? { base } : {}) });
  clearTimeout(timers.get(k));
  timers.set(k, setTimeout(() => write(ns, id), DRAFT_WAIT));
  listen();
  if (!had) emit();
}

/** Oublie le brouillon d'un programme (enregistré, jeté, programme supprimé). @param {string} id */
export function dropDraft(id) {
  const ns = store.ns;
  const k = memKey(ns, id);
  clearTimeout(timers.get(k));
  timers.delete(k);
  const had = mem.delete(k);
  if (!store.memoryOnly) idbDel("kv", dbKey(ns, id)).catch(() => {});
  if (had) emit();
}

/** @param {string} ns @param {string} id */
function write(ns, id) {
  const k = memKey(ns, id);
  clearTimeout(timers.get(k));
  timers.delete(k);
  if (store.memoryOnly) return;
  const rec = mem.get(k);
  inflight++;
  (rec ? idbSet("kv", dbKey(ns, id), rec) : idbDel("kv", dbKey(ns, id)))
    .then(() => { failing = false; })
    .catch(e => { failing = true; if (!isUnavailable(e)) logError("brouillon", e); })
    .finally(() => { inflight--; });
}

/** Écrit tout de suite les brouillons en attente (l'app passe en arrière-plan, la page se ferme). */
export function flushDrafts() {
  for (const k of [...timers.keys()]) {
    const i = k.indexOf(":");
    write(k.slice(0, i), k.slice(i + 1));
  }
}

/** En quittant un programme pas enregistré (RC1-25). Rangement refusé : le brouillon tient tant que l'app reste ouverte, pas plus. */
export const draftKept = () => (store.memoryOnly || failing ? "Pas enregistré : brouillon gardé tant que l'app reste ouverte." : "Brouillon gardé, pas encore enregistré.");

/** Un brouillon pourrait se perdre en quittant la page maintenant (écriture pas encore confirmée, ou impossible). */
export const draftsAtRisk = () => store.memoryOnly || failing || timers.size > 0 || inflight > 0;

let listening = false;
/** Arrière-plan (iOS peut fermer l'app sans prévenir ensuite) ou fermeture : on écrit sans attendre la pause. */
function listen() {
  if (listening || typeof document === "undefined" || typeof addEventListener !== "function") return;
  listening = true;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushDrafts(); });
  addEventListener("pagehide", flushDrafts);
}

/**
 * Brouillons de l'espace ouvert, pour un écran (re-rend quand la liste change ; lit IndexedDB au premier usage).
 * `ready` : les brouillons rangés sont lus. `has(id)` : ce programme a un brouillon non enregistré.
 */
export function useDrafts() {
  const [, force] = useReducer(x => x + 1, 0);
  useEffect(() => {
    const f = () => force(0);
    subs.add(f);
    loadDrafts();
    return () => { subs.delete(f); };
  }, []);
  return {
    ready: loadedNs === store.ns,
    has: (/** @type {string} */ id) => mem.has(memKey(store.ns, id)),
  };
}
