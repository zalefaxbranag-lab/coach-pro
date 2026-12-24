// @ts-check
/**
 * Ce que ce téléphone sait de la liaison : son compte, les clés de ses espaces, et la dernière version commune de chaque enregistrement
 * (« base »). Base IndexedDB « elan1-sync », à part du monde : l'effacer ne perd aucune donnée, tout se relit.
 */
export const SYNC_DB = "elan1-sync";
const STORES = ["kv", "rec"];

/** @typedef {{ k: string, id: string, o: string, v: number, b?: any, s?: boolean }} Rec `o` nom opaque, `v` version du serveur, `b` base (absent : effacé), `s` déjà vu dans le monde d'ici */

/** @type {Promise<IDBDatabase>|null} */
let opening = null;
/** @returns {Promise<IDBDatabase>} */
function open() {
  if (!opening) {
    const p = new Promise((/** @type {(db: IDBDatabase) => void} */ resolve, reject) => {
      /** @type {IDBOpenDBRequest} */
      let r;
      try { r = indexedDB.open(SYNC_DB, 1); } catch (e) { reject(e); return; }
      r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => {
        const db = r.result, drop = () => { if (opening === p) opening = null; };
        db.onversionchange = () => { db.close(); drop(); };
        db.onclose = drop;
        resolve(db);
      };
      r.onerror = () => reject(r.error);
    });
    opening = p;
    p.catch(() => { if (opening === p) opening = null; });
  }
  return opening;
}
/**
 * @template T @param {IDBTransactionMode} mode @param {(kv: IDBObjectStore, rec: IDBObjectStore) => (() => T)|void} fn @returns {Promise<T>}
 */
async function tx(mode, fn, retry = true) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORES, mode), out = fn(t.objectStore("kv"), t.objectStore("rec"));
      t.oncomplete = () => resolve(/** @type {any} */ (out ? out() : undefined));
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new DOMException("transaction annulée", "AbortError"));
    });
  } catch (e) {
    const n = /** @type {any} */ (e)?.name;
    if (retry && (n === "InvalidStateError" || n === "UnknownError")) { opening = null; try { db.close(); } catch { /* déjà fermée */ } return tx(mode, fn, false); }
    throw e;
  }
}

/** @param {string} key @returns {Promise<any>} */
export const kvGet = key => tx("readonly", kv => { const r = kv.get(key); return () => r.result; });
/** @param {string} key @param {any} value undefined : efface */
export const kvSet = (key, value) => tx("readwrite", kv => { if (value === undefined) kv.delete(key); else kv.put(value, key); });

/** Bornes des clés d'un espace de données (« pro| »…). @param {string} prefix */
const under = prefix => IDBKeyRange.bound(prefix, `${prefix}\uffff`);
/** Tout ce qu'on sait des enregistrements de cet espace de données : `[clé, Rec]`. @param {string} ns @returns {Promise<Rec[]>} */
export const readRecs = ns => tx("readonly", (_, rec) => { const r = rec.getAll(under(`${ns}|`)); return () => r.result || []; });
/**
 * Range bases et repères ensemble : tout ou rien.
 * @param {Rec[]} recs @param {Record<string, any>} [kvs] @returns {Promise<void>}
 */
export const saveRecs = (recs, kvs = {}) => tx("readwrite", (kv, rec) => {
  for (const r of recs) rec.put(r, r.k);
  for (const k in kvs) if (kvs[k] === undefined) kv.delete(k); else kv.put(kvs[k], k);
});
/** Oublie les bases d'un espace de données, ou d'un seul espace de liaison. @param {string} prefix « pro| » ou « pro|<espace>| » @param {Record<string, any>} [kvs] */
export const dropRecs = (prefix, kvs = {}) => tx("readwrite", (kv, rec) => {
  rec.delete(under(prefix));
  for (const k in kvs) if (kvs[k] === undefined) kv.delete(k); else kv.put(kvs[k], k);
});
