// @ts-check
/**
 * Petit accès IndexedDB, base « elan1-data » uniquement (jamais les bases de l'app perso).
 * Trois règles :
 * - une base qui ne répond pas fait échouer l'opération après OPEN_MS (l'écran propose alors « Réessayer ») ;
 * - « stockage refusé » (navigation privée, réglage du navigateur) se distingue d'une panne passagère : `isUnavailable` ;
 * - chaque monde a une révision (`kv` « rev:<espace> »), écrite dans la MÊME transaction que lui : un onglet sait
 *   ainsi si un autre a écrit depuis sa dernière lecture, et n'écrase jamais ce qu'il n'a pas vu.
 */
import { IDB_NAME } from "../config.js";
const STORES = ["worlds", "blobs", "log", "kv"];
/** Délai max d'ouverture de la base. */
export const OPEN_MS = 6000;
/** Délai max d'une lecture de monde (une écriture n'a jamais de délai : elle peut aboutir plus tard). */
const READ_MS = 8000;

/** Connexion ouverte. @type {IDBDatabase|null} */
let conn = null;
/** Ouverture en cours : une ouverture lente est reprise, pas empilée. @type {Promise<IDBDatabase>|null} */
let opening = null;
let openingAt = 0;

/** @param {string} message */
function unavailable(message) { const e = new Error(message); e.name = "StorageUnavailable"; return e; }
/** Le stockage est refusé ici (navigation privée, réglage) : réessayer ne sert à rien, l'app tourne en mémoire. @param {unknown} e */
export const isUnavailable = e => /** @type {any} */ (e)?.name === "StorageUnavailable";

/**
 * Rejette après `ms` si `p` n'a pas abouti (sans l'annuler). @template T
 * @param {Promise<T>} p @param {number} ms @param {string} message @returns {Promise<T>}
 */
function withTimeout(p, ms, message) {
  /** @type {any} */
  let t;
  const late = new Promise((_, reject) => { t = setTimeout(() => reject(new DOMException(message, "TimeoutError")), ms); });
  return /** @type {Promise<T>} */ (Promise.race([p, late]).finally(() => clearTimeout(t)));
}

/** @returns {Promise<IDBDatabase>} */
function rawOpen() {
  return new Promise((resolve, reject) => {
    const idb = typeof indexedDB === "undefined" ? null : indexedDB;
    if (!idb) { reject(unavailable("IndexedDB absente")); return; }
    /** @type {IDBOpenDBRequest} */
    let req;
    try { req = idb.open(IDB_NAME, 1); } catch (e) { reject(unavailable(`IndexedDB refusée (${/** @type {any} */ (e)?.name || e})`)); return; }
    req.onupgradeneeded = () => { const db = req.result; for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); drop(db); };
      db.onclose = () => drop(db); // iOS ferme parfois la base après une mise en veille : on rouvrira
      resolve(db);
    };
    req.onerror = () => {
      const e = req.error;
      // Firefox (navigation privée, anciennes versions) et WebKit (réglage) refusent l'ouverture elle-même.
      if (e && (e.name === "SecurityError" || e.name === "InvalidStateError")) reject(unavailable(`IndexedDB refusée (${e.name})`));
      else reject(e || new DOMException("ouverture impossible", "UnknownError"));
    };
    req.onblocked = () => { /* une autre version est ouverte ailleurs : on attend (délai OPEN_MS) */ };
  });
}
/** Oublie une connexion morte : la prochaine opération rouvre. @param {IDBDatabase} db */
function drop(db) {
  if (conn === db) conn = null;
  try { db.close(); } catch { /* déjà fermée */ }
}
/** Dernière ouverture restée sans réponse (délai dépassé). */
let hungAt = 0;
/**
 * Une ouverture restée sans réponse au-delà du délai est abandonnée au nouvel essai (« Réessayer ») : une seule
 * nouvelle demande par essai, jamais une pile. Le journal (`background`) n'en lance jamais une de lui-même après
 * une panne : sinon « Réessayer » retomberait sur la demande qu'il vient d'ouvrir, encore bloquée.
 * @param {boolean} [background] @returns {Promise<IDBDatabase>}
 */
function open(background = false) {
  if (conn) return Promise.resolve(conn);
  const fresh = !opening || Date.now() - openingAt >= OPEN_MS;
  if (fresh && background && (opening || Date.now() - hungAt < 30000)) return Promise.reject(new DOMException("La base de données ne répond pas", "TimeoutError"));
  if (fresh) {
    /** @type {Promise<IDBDatabase>} */
    const p = rawOpen().then(
      db => {
        if (opening === p) opening = null;
        if (conn && conn !== db) { db.close(); return conn; } // une ouverture plus ancienne a fini par répondre
        conn = db;
        return db;
      },
      e => { if (opening === p) opening = null; throw e; },
    );
    opening = p;
    openingAt = Date.now();
  }
  return withTimeout(opening, OPEN_MS, "La base de données ne répond pas")
    .catch(e => { if (/** @type {any} */ (e)?.name === "TimeoutError") hungAt = Date.now(); throw e; });
}

/**
 * Une transaction. `fn` lance ses requêtes et renvoie la requête dont on veut le résultat, ou une fonction lue
 * à la fin de la transaction. Une connexion perdue (iOS après une mise en veille : `UnknownError`, ou fermée :
 * `InvalidStateError`) est rouverte une fois.
 * `fail(e)` annule la transaction depuis un gestionnaire (rien n'est écrit) et la fait rejeter avec `e`.
 * @param {string|string[]} stores @param {IDBTransactionMode} mode
 * @param {(t: IDBTransaction, fail: (e: unknown) => void) => IDBRequest|(() => any)|void} fn @returns {Promise<any>}
 */
async function tx(stores, mode, fn, retry = true) {
  const db = await open(stores === "log");
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(stores, mode);
      /** @type {unknown} */
      let failure = null;
      const fail = (/** @type {unknown} */ e) => { failure = e; try { t.abort(); } catch { /* déjà finie */ } };
      const out = fn(t, fail);
      t.oncomplete = () => resolve(typeof out === "function" ? out() : out ? out.result : undefined);
      // Erreur d'une requête (connexion perdue, quota…) : `t.error` n'est posé qu'à l'annulation qui suit ; l'erreur est
      // celle de la requête, cible de l'événement.
      t.onerror = ev => reject(failure || t.error || /** @type {any} */ (ev?.target)?.error || new DOMException("erreur de transaction", "UnknownError"));
      t.onabort = () => reject(failure || t.error || new DOMException("transaction annulée", "AbortError"));
    });
  } catch (e) {
    const name = /** @type {any} */ (e)?.name;
    if (retry && (name === "InvalidStateError" || name === "UnknownError" || name === "TransactionInactiveError")) {
      drop(db);
      return tx(stores, mode, fn, false);
    }
    throw e;
  }
}
/** @param {string|string[]} stores @param {IDBTransactionMode} mode @param {(s: IDBObjectStore) => IDBRequest|void} fn */
const one = (stores, mode, fn) => tx(stores, mode, t => fn(t.objectStore(/** @type {string} */ (stores))));

/**
 * Un fichier (photo, note vocale) se range en octets, avec son type : Safari refuse un fichier tel quel dans une fenêtre privée,
 * et rien ne s'enregistrait. Ceux déjà rangés tels quels se lisent toujours. @param {any} v
 */
const packed = async v => (typeof Blob !== "undefined" && v instanceof Blob ? { file: v.type, bytes: await v.arrayBuffer() } : v);
/** @param {any} v */
const unpacked = v => (v && typeof v.file === "string" && v.bytes ? new Blob([v.bytes], { type: v.file }) : v);
/** @param {string} store @param {string} key @returns {Promise<any>} */
export const idbGet = (store, key) => (store === "blobs" ? one(store, "readonly", s => s.get(key)).then(unpacked) : one(store, "readonly", s => s.get(key)));
/**
 * Écrit une valeur. Dans « worlds », passe par `idbWriteWorld` (révision suivante) : les autres onglets le voient.
 * @param {string} store @param {string} key @param {any} value @returns {Promise<any>}
 */
export const idbSet = (store, key, value) => (store === "worlds" ? idbWriteWorld(key, value)
  : store === "blobs" ? packed(value).then(v => one(store, "readwrite", s => { s.put(v, key); }))
    : one(store, "readwrite", s => { s.put(value, key); }));
/** @param {string} store @param {string} key */
export const idbDel = (store, key) => (store === "worlds" ? idbWriteWorld(key, undefined) : one(store, "readwrite", s => { s.delete(key); }));
/** @param {string} store */
export const idbKeys = store => one(store, "readonly", s => s.getAllKeys());

/** @param {any} v @returns {number} */
const revOf = v => (v && typeof v.n === "number" ? v.n : 0);
/**
 * Lit un monde et sa révision, dans la même transaction. Rejette en cas d'échec : une erreur n'est JAMAIS « absent ».
 * @param {string} ns @returns {Promise<{ world: any, rev: number }>}
 */
export function idbReadWorld(ns) {
  return withTimeout(tx(["worlds", "kv"], "readonly", t => {
    const w = t.objectStore("worlds").get(ns);
    const r = t.objectStore("kv").get(`rev:${ns}`);
    return () => ({ world: w.result, rev: revOf(r.result) });
  }), READ_MS, "La lecture des données ne répond pas");
}
/** Révision seule (vérification rapide au retour dans l'onglet). @param {string} ns @returns {Promise<number>} */
export const idbReadRev = ns => withTimeout(one("kv", "readonly", s => s.get(`rev:${ns}`)).then(revOf), READ_MS, "La lecture des données ne répond pas");
/**
 * Écrit (ou efface, `world` undefined) un monde et passe à la révision suivante, dans une seule transaction.
 * Avec `expect` : n'écrit rien si la révision rangée n'est plus celle-là (un autre onglet a écrit) → `{ ok: false }`.
 * `wid` identifie l'écriture : si sa réponse s'est perdue alors qu'elle a abouti, la reprise le voit et n'écrit pas deux fois.
 * @param {string} ns @param {any} world @param {{ expect?: number|null, wid?: string }} [opts]
 * @returns {Promise<{ ok: boolean, rev: number }>}
 */
export function idbWriteWorld(ns, world, opts = {}) {
  const wid = opts.wid || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const expect = opts.expect;
  return tx(["worlds", "kv"], "readwrite", (t, fail) => {
    const kv = t.objectStore("kv"), worlds = t.objectStore("worlds");
    let res = { ok: false, rev: 0 };
    const g = kv.get(`rev:${ns}`);
    g.onsuccess = () => {
      try {
        const cur = g.result, n = revOf(cur);
        if (cur && cur.wid === wid) { res = { ok: true, rev: n }; return; } // déjà écrite (reprise après connexion perdue)
        if (expect != null && n !== expect) { res = { ok: false, rev: n }; return; }
        if (world === undefined) worlds.delete(ns); else worlds.put(world, ns);
        kv.put({ n: n + 1, wid, at: Date.now() }, `rev:${ns}`);
        res = { ok: true, rev: n + 1 };
      } catch (e) { fail(e); } // ex. QuotaExceededError, DataCloneError : rien n'est écrit
    };
    return () => res;
  });
}
/** Ne garde que les `keep` dernières entrées d'un magasin (clés triées). @param {string} store @param {number} keep */
export function idbTrim(store, keep) {
  return tx(store, "readwrite", (t, fail) => {
    const s = t.objectStore(store);
    const r = s.getAllKeys();
    r.onsuccess = () => {
      try {
        const keys = /** @type {IDBValidKey[]} */ (r.result || []);
        if (keys.length > keep) for (const k of keys.slice(0, keys.length - keep)) s.delete(k);
      } catch (e) { fail(e); }
    };
  });
}
/** Demande un stockage persistant (iOS/Chrome/Firefox) ; sans effet si refusé ou déjà accordé. */
export async function persist() {
  try {
    const st = typeof navigator === "undefined" ? null : navigator.storage;
    if (st?.persist && !(await st.persisted())) await st.persist();
  } catch { /* rien */ }
}
