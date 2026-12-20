// @ts-check
// IndexedDB en mémoire, juste ce qu'utilise src/lib/idb.js, avec des pannes à la demande (tests Node).
// Ordre des événements comme dans les navigateurs : une requête en échec déclenche son `error` (qui remonte à la
// transaction, `tx.error` encore vide), puis la transaction est annulée avec cette erreur. Les transactions
// « readwrite » passent l'une après l'autre ; une écriture n'est visible qu'une fois la transaction terminée.

const later = (/** @type {() => void} */ fn) => setImmediate(fn);
const dom = (/** @type {string} */ name, /** @type {string} */ msg = name) => new DOMException(msg, name);

export function fakeIndexedDB() {
  /** @type {Map<string, Map<any, any>>} */
  const data = new Map();
  /** @type {any[]} */
  const rwQueue = [];
  const faults = {
    /** Prochaines lectures `get` de cette clé en échec (UnknownError, connexion perdue). */
    failGet: /** @type {Record<string, number>} */ ({}),
    /** Écritures refusées à la fin de la transaction (QuotaExceededError). */
    quota: false,
    /** `open` ne répond jamais. */
    hang: false,
    /** `open` refusé tout de suite (navigation privée) : SecurityError levée. */
    refuse: false,
    opens: 0,
  };

  class Request {
    constructor() { /** @type {any} */ this.result = undefined; /** @type {any} */ this.error = null; /** @type {any} */ this.onsuccess = null; /** @type {any} */ this.onerror = null; }
  }
  class Tx {
    /** @param {Db} db @param {string[]} names @param {string} mode */
    constructor(db, names, mode) {
      this.db = db; this.names = names; this.mode = mode;
      /** @type {Map<string, Map<any, any>>} */
      this.stage = new Map();
      this.pending = 0; this.finished = false; this.started = mode !== "readwrite";
      /** @type {(() => void)[]} */
      this.backlog = [];
      /** @type {any} */ this.error = null;
      /** @type {any} */ this.oncomplete = null; /** @type {any} */ this.onerror = null; /** @type {any} */ this.onabort = null;
      if (mode === "readwrite") { rwQueue.push(this); if (rwQueue[0] === this) this.started = true; }
      later(() => this.check());
    }
    /** @param {string} name */
    objectStore(name) {
      if (!this.names.includes(name)) throw dom("NotFoundError");
      return new Store(this, name);
    }
    /** @param {string} name */
    read(name) { return this.stage.get(name) || data.get(name) || new Map(); }
    /** @param {string} name */
    write(name) {
      if (this.mode !== "readwrite") throw dom("ReadOnlyError");
      if (!this.stage.has(name)) this.stage.set(name, new Map(data.get(name) || []));
      return /** @type {Map<any, any>} */ (this.stage.get(name));
    }
    /** @param {(req: Request) => any} op */
    request(op) {
      if (this.finished) throw dom("TransactionInactiveError");
      const req = new Request();
      this.pending++;
      const run = () => later(() => {
        if (this.finished) return;
        try { req.result = op(req); } catch (e) {
          req.error = e;
          const ev = { target: req, preventDefault() {} };
          try { req.onerror?.(ev); } catch { /* rien */ }
          try { this.onerror?.(ev); } catch { /* rien */ }
          this.pending--;
          this.abort(e);
          return;
        }
        try { req.onsuccess?.({ target: req }); } catch (e) { this.pending--; this.abort(e); return; }
        this.pending--;
        later(() => this.check());
      });
      if (this.started) run(); else this.backlog.push(run);
      return req;
    }
    check() {
      if (this.finished || this.pending > 0 || !this.started) return;
      if (this.mode === "readwrite" && faults.quota && this.stage.size > 0) { this.abort(dom("QuotaExceededError", "The quota has been exceeded.")); return; }
      this.finished = true;
      for (const [k, v] of this.stage) data.set(k, v);
      this.done();
      later(() => this.oncomplete?.({ target: this }));
    }
    /** @param {any} [err] */
    abort(err) {
      if (this.finished) throw dom("InvalidStateError");
      this.finished = true; this.error = err || null; this.stage.clear();
      this.done();
      later(() => this.onabort?.({ target: this }));
    }
    done() {
      if (this.mode !== "readwrite") return;
      rwQueue.splice(rwQueue.indexOf(this), 1);
      const next = rwQueue[0];
      if (next && !next.started) { next.started = true; for (const r of next.backlog.splice(0)) r(); later(() => next.check()); }
    }
  }
  class Store {
    /** @param {Tx} tx @param {string} name */
    constructor(tx, name) { this.tx = tx; this.name = name; }
    /** @param {any} key */
    get(key) {
      return this.tx.request(() => {
        if (faults.failGet[key] > 0) { faults.failGet[key]--; throw dom("UnknownError", "Connection to Indexed Database server lost. Refresh the page to try again"); }
        const v = this.tx.read(this.name).get(key);
        return v === undefined ? undefined : structuredClone(v);
      });
    }
    /** @param {any} value @param {any} key */
    put(value, key) { const v = structuredClone(value); return this.tx.request(() => { this.tx.write(this.name).set(key, v); return key; }); }
    /** @param {any} key */
    delete(key) { return this.tx.request(() => { this.tx.write(this.name).delete(key); }); }
    getAllKeys() { return this.tx.request(() => [...this.tx.read(this.name).keys()].sort()); }
  }
  class Db {
    constructor() { this.closed = false; /** @type {any} */ this.onversionchange = null; /** @type {any} */ this.onclose = null; }
    get objectStoreNames() { return { contains: (/** @type {string} */ s) => data.has(s) }; }
    /** @param {string} s */
    createObjectStore(s) { if (!data.has(s)) data.set(s, new Map()); }
    /** @param {string|string[]} stores @param {string} [mode] */
    transaction(stores, mode = "readonly") {
      if (this.closed) throw dom("InvalidStateError", "The database connection is closing.");
      return new Tx(this, Array.isArray(stores) ? stores : [stores], mode);
    }
    close() { this.closed = true; }
  }
  const indexedDB = {
    /** @param {string} _name @param {number} _v */
    open(_name, _v) {
      faults.opens++;
      if (faults.refuse) throw dom("SecurityError", "The operation is insecure.");
      /** @type {any} */
      const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      if (faults.hang) return req;
      later(() => {
        const db = new Db();
        req.result = db;
        if (!data.size) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
  return { indexedDB, data, faults };
}
