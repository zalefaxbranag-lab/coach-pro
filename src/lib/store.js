// @ts-check
/**
 * L'état d'un espace (démo ou solo) : un « monde » immuable en mémoire, écrit dans IndexedDB par lots.
 * Règle : on ne modifie JAMAIS un objet du monde ; on en produit un nouveau (partage structurel), ce qui rend
 * l'annulation gratuite et sûre.
 */
import { idbGet, idbSet, idbDel, idbKeys } from "./idb.js";
import { useEffect, useState, useReducer } from "./html.js";
import { uid } from "./ids.js";

/** @typedef {import("./types.js").World} World */
/** @typedef {import("./types.js").Client} Client */
/** @typedef {import("./types.js").Day} Day */

const HISTORY_MAX = 60;
/** @type {World|null} */
let world = null;
/** @type {'demo'|'solo'} */
let ns = "demo";
/**
 * Historique des changements : chaque entrée garde l'état d'avant, celui d'après et la fonction pure qui l'a produit.
 * Annuler un changement qui n'est plus le dernier rejoue les suivants (le direct de la démo continue de tourner
 * pendant que le coach annule). `undoable:false` = changement que le bouton « Annuler » général ne vise pas.
 * @type {{label: string, prev: World, next: World, fn: (w: World) => World, undoable: boolean}[]}
 */
let history = [];
/** @type {Set<(w: World) => void>} */
const subs = new Set();
/** @type {any} */
let timer = null;
let dirty = false;
/** @type {((e: unknown) => void)|null} */
let onPersistError = null;

/** Monde vide et valide. @param {'demo'|'solo'} n @returns {World} */
export function emptyWorld(n) {
  return { v: 1, ns: n, createdAt: Date.now(), coach: null, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
}
/**
 * Répare une forme abîmée sans jamais tout jeter : chaque champ invalide reprend sa valeur vide.
 * @param {any} w @param {'demo'|'solo'} n @returns {World}
 */
export function repair(w, n) {
  const e = emptyWorld(n);
  if (!w || typeof w !== "object") return e;
  const arr = (/** @type {any} */ v) => (Array.isArray(v) ? v.filter(x => x && typeof x === "object") : []);
  const obj = (/** @type {any} */ v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  /** @type {Record<string, Record<string, Day>>} */
  const days = {};
  for (const [cid, byDay] of Object.entries(obj(w.days))) {
    days[cid] = {};
    for (const [k, d] of Object.entries(obj(byDay))) if (d && typeof d === "object" && /^\d{4}-\d{2}-\d{2}$/.test(k)) days[cid][k] = { ...d, date: k, sessions: arr(/** @type {any} */ (d).sessions) };
  }
  return {
    ...e, ...w, v: 1, ns: n,
    coach: w.coach && typeof w.coach === "object" ? w.coach : null,
    clients: arr(w.clients).filter(c => typeof c.id === "string"),
    programs: arr(w.programs).filter(p => typeof p.id === "string" && Array.isArray(p.sessions)),
    days, messages: arr(w.messages), checkins: arr(w.checkins), decisions: arr(w.decisions),
    cards: obj(w.cards), me: { clientId: typeof w.me?.clientId === "string" ? w.me.clientId : null },
    assistant: Object.fromEntries(Object.entries(obj(w.assistant)).map(([cid, list]) => [cid, arr(list).filter(t => typeof t.id === "string" && typeof t.q === "string")])),
  };
}

export const store = {
  get ns() { return ns; },
  /** @returns {World} */
  get() { if (!world) throw new Error("monde non chargé"); return world; },
  has() { return !!world; },
  /** Charge un espace. Renvoie false s'il n'existe pas encore. @param {'demo'|'solo'} n */
  async load(n) {
    await store.flush();
    ns = n; history = [];
    let raw = null;
    try { raw = await idbGet("worlds", n); } catch (e) { logError("idb-load", e); }
    if (!raw) { world = null; return false; }
    world = repair(raw, n);
    emit();
    return true;
  },
  /** Installe un monde neuf (démo générée, solo créé). @param {World} w */
  async init(w) {
    ns = w.ns; world = repair(w, w.ns); history = [];
    dirty = true; await store.flush(); emit();
  },
  /**
   * Applique un changement pur. Renvoie le nouveau monde (jeton pour `revert`), ou null si rien n'a changé.
   * @param {string} label @param {(w: World) => World} fn @param {{undoable?: boolean}} [opts] @returns {World|null}
   */
  update(label, fn, opts = {}) {
    if (!world) return null;
    const prev = world;
    let next;
    try { next = fn(prev); } catch (e) { logError(`update:${label}`, e); return null; } // une commande fautive ne casse rien
    if (!next || next === prev) return null;
    world = next;
    history.push({ label, prev, next, fn, undoable: opts.undoable !== false });
    if (history.length > HISTORY_MAX) history.shift();
    schedule(); emit();
    return next;
  },
  canUndo: () => history.some(h => h.undoable),
  lastLabel: () => [...history].reverse().find(h => h.undoable)?.label || "",
  /** Annule le dernier changement annulable. Renvoie son libellé, ou "" si impossible. */
  undo() {
    for (let i = history.length - 1; i >= 0; i--) {
      if (!history[i].undoable) continue;
      const label = history[i].label;
      return revertAt(i) ? label : "";
    }
    return "";
  },
  /**
   * Annule le changement qui a produit `token` (valeur renvoyée par `update`), même si d'autres ont suivi :
   * ceux-ci sont rejoués. Renvoie false si ce n'est plus possible (changement trop ancien, ou rejeu impossible).
   * @param {World|null|undefined} token
   */
  revert(token) {
    if (!token) return false;
    const i = history.findIndex(h => h.next === token);
    return i >= 0 && revertAt(i);
  },
  /** @param {(w: World) => void} fn */
  subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  async flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!dirty || !world) return;
    dirty = false;
    try { await idbSet("worlds", ns, world); } catch (e) { dirty = true; logError("idb-save", e); onPersistError?.(e); }
  },
  /** Efface l'espace : son monde et ses fichiers (notes vocales, photos). @param {'demo'|'solo'} n */
  async wipe(n) {
    if (n === ns) { world = null; history = []; dirty = false; if (timer) clearTimeout(timer); }
    try { await idbDel("worlds", n); } catch (e) { logError("idb-del", e); }
    await clearBlobs(n);
  },
  /** @param {(e: unknown) => void} fn */
  onError(fn) { onPersistError = fn; },
};
/** Retire l'entrée i de l'historique en rejouant les suivantes sur l'état d'avant. @param {number} i */
function revertAt(i) {
  const e = history[i];
  if (!e) return false;
  let w = e.prev;
  /** @type {typeof history} */
  const kept = [];
  for (const later of history.slice(i + 1)) {
    let n;
    try { n = later.fn(w); } catch (err) { logError(`replay:${later.label}`, err); return false; }
    if (!n) return false;
    if (n !== w) kept.push({ ...later, prev: w, next: n });
    w = n;
  }
  history = [...history.slice(0, i), ...kept];
  world = w; schedule(); emit();
  return true;
}
function schedule() {
  dirty = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { store.flush(); }, 300);
}
function emit() { if (world) for (const f of [...subs]) { try { f(world); } catch (e) { logError("subscriber", e); } } }
if (typeof addEventListener === "function") {
  addEventListener("pagehide", () => { store.flush(); });
  addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") store.flush(); });
}

/** Journal local des erreurs (jamais envoyé). @param {string} where @param {unknown} e */
export function logError(where, e) {
  try {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`[${where}]`, e);
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    idbSet("log", key, { at: Date.now(), where, msg: msg.slice(0, 500) }).catch(() => {});
  } catch { /* rien */ }
}

/* ---------- Assistants immuables ---------- */
/** @param {World} w @param {string} id @param {Partial<Client>|((c: Client) => Client)} patch @returns {World} */
export function setClient(w, id, patch) {
  let hit = false;
  const clients = w.clients.map(c => { if (c.id !== id) return c; hit = true; return typeof patch === "function" ? patch(c) : { ...c, ...patch }; });
  return hit ? { ...w, clients } : w;
}
/** @param {World} w @param {Client} c */
export const addClient = (w, c) => ({ ...w, clients: [...w.clients, c] });
/**
 * @param {World} w @param {string} clientId @param {string} date
 * @param {(d: Day) => Day} fn  reçoit le jour existant ou un jour vide
 * @returns {World}
 */
export function setDay(w, clientId, date, fn) {
  const byDay = w.days[clientId] || {};
  const cur = byDay[date] || { date, sessions: [] };
  const next = fn(cur);
  if (next === cur) return w;
  return { ...w, days: { ...w.days, [clientId]: { ...byDay, [date]: { ...next, date } } } };
}
/** @param {World} w @param {import("./types.js").Message} m */
export const pushMessage = (w, m) => ({ ...w, messages: [...w.messages, { ...m, id: m.id || uid("m") }] });
/** @param {World} w @param {string} id @param {Partial<import("./types.js").Message>} patch */
export const setMessage = (w, id, patch) => ({ ...w, messages: w.messages.map(m => (m.id === id ? { ...m, ...patch } : m)) });
/** @param {World} w @param {import("./types.js").Program} p */
export function upsertProgram(w, p) {
  const i = w.programs.findIndex(x => x.id === p.id);
  const programs = i < 0 ? [...w.programs, p] : w.programs.map(x => (x.id === p.id ? p : x));
  return { ...w, programs };
}
/** @param {World} w @param {string} id */
export const removeProgram = (w, id) => ({ ...w, programs: w.programs.filter(p => p.id !== id) });
/** @param {World} w @param {import("./types.js").Decision} d */
export const pushDecision = (w, d) => ({ ...w, decisions: [...w.decisions, d] });
/** @param {World} w @param {string} id @param {Partial<import("./types.js").Decision>} patch */
export const setDecision = (w, id, patch) => ({ ...w, decisions: w.decisions.map(d => (d.id === id ? { ...d, ...patch } : d)) });
/** @param {World} w @param {string} cardId @param {{done?: number, snoozedUntil?: number}} patch */
export const setCardState = (w, cardId, patch) => ({ ...w, cards: { ...w.cards, [cardId]: { ...(w.cards[cardId] || {}), ...patch } } });
/** @param {World} w @param {import("./types.js").Checkin} c */
export function upsertCheckin(w, c) {
  const i = w.checkins.findIndex(x => x.id === c.id);
  return { ...w, checkins: i < 0 ? [...w.checkins, c] : w.checkins.map(x => (x.id === c.id ? c : x)) };
}
/** Ajoute un échange avec l'assistant (privé). @param {World} w @param {string} clientId @param {import("./types.js").AssistantTurn} t */
export function pushAssistant(w, clientId, t) {
  const all = w.assistant || {};
  const list = (all[clientId] || []).concat({ ...t, id: t.id || uid("as") }).slice(-200);
  return { ...w, assistant: { ...all, [clientId]: list } };
}
/** @param {World} w @param {string} clientId @param {string} id @param {Partial<import("./types.js").AssistantTurn>} patch */
export function setAssistant(w, clientId, id, patch) {
  const all = w.assistant || {};
  const list = all[clientId] || [];
  if (!list.some(t => t.id === id)) return w;
  return { ...w, assistant: { ...all, [clientId]: list.map(t => (t.id === id ? { ...t, ...patch } : t)) } };
}
/** @param {World} w @param {Partial<import("./types.js").Coach>} patch */
export const setCoach = (w, patch) => ({ ...w, coach: w.coach ? { ...w.coach, ...patch } : w.coach });

/* ---------- Fichiers (notes vocales, photos), par espace ---------- */
/** @param {Blob} blob @returns {Promise<string>} */
export async function putBlob(blob) { const id = uid("b"); await idbSet("blobs", `${ns}:${id}`, blob); return id; }
/** @param {string} id @returns {Promise<Blob|undefined>} */
export const getBlob = id => /** @type {Promise<Blob|undefined>} */ (idbGet("blobs", `${ns}:${id}`));
/** Supprime tous les fichiers d'un espace (monde recréé ou effacé). @param {'demo'|'solo'} n */
export async function clearBlobs(n) {
  try {
    const keys = /** @type {unknown[]} */ ((await idbKeys("blobs")) || []);
    await Promise.all(keys.filter(k => typeof k === "string" && k.startsWith(`${n}:`)).map(k => idbDel("blobs", /** @type {string} */ (k))));
  } catch (e) { logError("idb-blobs", e); }
}

/* ---------- Hooks ---------- */
/** Le monde courant ; re-rend à chaque changement. @returns {World} */
export function useWorld() {
  const [, force] = useReducer(x => x + 1, 0);
  useEffect(() => store.subscribe(() => force(0)), []);
  return store.get();
}
/** Horloge qui avance (re-rend toutes les `ms`). @param {number} [ms] */
export function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
