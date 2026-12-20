// @ts-check
/** Petit accès IndexedDB, base « elan1-data » uniquement (jamais les bases de l'app perso). */
import { IDB_NAME } from "../config.js";
const STORES = ["worlds", "blobs", "log", "kv"];
/** @type {Promise<IDBDatabase>|null} */
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => { const db = req.result; for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbp = null; };
      db.onclose = () => { dbp = null; }; // iOS ferme parfois la base après une mise en veille : on rouvrira
      resolve(db);
    };
    req.onerror = () => { dbp = null; reject(req.error); };
    req.onblocked = () => { /* une autre version est ouverte ailleurs : on attend */ };
  });
  return dbp;
}
/** @param {string} store @param {IDBTransactionMode} mode @param {(s: IDBObjectStore) => IDBRequest|void} fn */
async function tx(store, mode, fn, retry = true) {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => resolve(r ? r.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("transaction annulée"));
    });
  } catch (e) {
    if (retry && /** @type {any} */ (e)?.name === "InvalidStateError") { dbp = null; return tx(store, mode, fn, false); }
    throw e;
  }
}
/** @param {string} store @param {string} key */
export const idbGet = (store, key) => tx(store, "readonly", s => s.get(key));
/** @param {string} store @param {string} key @param {any} value */
export const idbSet = (store, key, value) => tx(store, "readwrite", s => { s.put(value, key); });
/** @param {string} store @param {string} key */
export const idbDel = (store, key) => tx(store, "readwrite", s => { s.delete(key); });
/** @param {string} store */
export const idbKeys = store => tx(store, "readonly", s => s.getAllKeys());
/** Demande un stockage persistant (iOS/Chrome) ; sans effet si refusé. */
export async function persist() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* rien */ }
}
