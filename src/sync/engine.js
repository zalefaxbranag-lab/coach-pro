// @ts-check
/**
 * La liaison d'un espace ouvert : ce qui change ici part, ce qui change ailleurs arrive. Un moteur à la fois, dans l'onglet actif.
 *
 * Hors ligne d'abord : le monde de ce téléphone est la vérité de l'écran. Pour chaque enregistrement, on garde la dernière version
 * COMMUNE (« base », src/sync/db.js). Ce qui part est la différence entre la projection du monde et cette base ; aucune file d'envoi à
 * tenir, aucun ordre à rejouer. Ce qui arrive est fusionné à trois (base, d'ici, de là-bas), puis appliqué au monde par une rustine.
 *
 * Ordre, toujours : appliquer au monde → tout écrire → SEULEMENT ENSUITE avancer la base et le repère. Coupé entre les deux, le téléphone
 * relit la même chose et retombe sur ses pieds. L'inverse ferait passer un vieux monde pour un changement d'ici.
 *
 * Tout ou rien : ce qui arrive en plusieurs lots n'est appliqué qu'une fois complet, et rien ne part entre-temps. L'écran ne montre jamais
 * un suivi à moitié arrivé, et les réglages de partage de l'élève sont toujours connus AVANT ce qu'ils cachent. Sans cela, « ne plus
 * partager mon poids », fait sur un téléphone, passerait sur l'autre pour « effacer mon poids ». D'où l'ordre d'envoi d'un élève : ses
 * réglages, puis sa part privée, puis le reste ; et l'ordre de lecture : le privé d'abord (il ne peut pas être plus récent que les réglages).
 *
 * Effacements : une pierre tombale ne part que pour un objet déjà vu ici et qui n'y est plus. Beaucoup d'un coup (monde abîmé, stockage
 * vidé) : rien ne part, on relit tout.
 */
import { b64u, unb64u, random, uuid } from "./bytes.js";
import { linkSecret, opaque, openFile, openRecord, sealBox, sealFile, sealRecord, secretKeys, spaceKeys } from "./crypt.js";
import { eq, merge3 } from "./merge.js";
import { applyPrivate, applyShared, blobsIn, dropClient, entityOf, privateEntries, privateFor, privateOf, setEntity, sharedEntries, sharedOf, split } from "./proj.js";
import { isOffline } from "./api.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("./proj.js").Role} Role */
/** @typedef {import("./proj.js").Entry} Entry */
/** @typedef {import("./db.js").Rec} Rec */
/** @typedef {import("./crypt.js").SpaceKeys} SpaceKeys */
/**
 * Compte de cet appareil dans un espace de données (« pro » : coach ; « suivi » : élève).
 * @typedef {{ ns: 'pro'|'suivi', role: Role, state: 'pending'|'ok'|'out', token: string, space: string, master: string, account?: string, device?: string, mail?: string, since: number, label?: string, [k: string]: any }} Acct
 */
/**
 * Un espace de liaison. `cid` : l'élève dont il parle ; "" : l'espace privé de la personne. `side` : enregistrements qui ne viennent pas
 * du monde (clés des autres espaces, adresses de notification). `made` : créé sur le serveur.
 * @typedef {{ id: string, cid: string, raw: Uint8Array, keys: SpaceKeys|null, q: number, made: boolean, gone: boolean, recs: Map<string, Rec>, oids: Map<string, string>,
 *   side: Map<string, any>, last: Map<string, { ref: any, ctx: any }>, dirty: Map<string, any>, bad: Set<string>, touched: Set<string>, retryAt: number,
 *   inbox: Map<string, Came>, inq: number, more: boolean }} Space
 * `inbox` : arrivé, déchiffré, pas encore appliqué ; `inq` : jusqu'où on a lu ; `more` : il en reste à lire.
 */
/** Un enregistrement arrivé (`theirs` undefined : effacé). @typedef {{ id: string, o: string, v: number, theirs: any }} Came */
/**
 * Ce que l'écran peut dire. `ready` : ce téléphone a tout ce que son compte a déjà rangé ; `heard` : il a écouté au moins une fois depuis
 * l'ouverture (ou n'a pas pu : `phase` « off »). `links` : liens d'invitation déposés, prêts à être ouverts. `guest` : quelqu'un est
 * entré dans le suivi de cet élève avec son lien, depuis un autre appareil, et l'élève n'a pas encore dit si c'était bien sa main.
 * @typedef {{ phase: 'load'|'ok'|'send'|'off'|'full'|'out', pending: number, at: number, ready: boolean, heard: boolean, links: number, guest: Guest|null }} SyncState
 * @typedef {{ at: number, on: string }} Guest quand, et l'appareil (« Mac »)
 */

/** Effacements d'un coup au-delà desquels on ne croit plus le monde d'ici. */
const MASS = { n: 20, share: 0.3 };
const PUSH_ROWS = 200, PUSH_BYTES = 900000, ROW_MAX = 690000, FILE_MAX = 8.9e6;
const WAIT_MS = 25000, SETTLE_MS = 160, BACK_MAX = 30000;
/** Un lien refait pour un élève déjà arrivé (nouveau téléphone) reste déposé ce temps-là. */
const AGAIN_MS = 14 * 86400000;
/** Effacé d'un côté, changé de l'autre : l'effacement gagne. Pas pour une journée, où ce qui vient d'être noté passe avant. */
const REMOVED_WINS = ["msg", "decision", "program", "checkin", "assistant", "cards"];

/**
 * @param {{ acct: Acct, store: any, db: typeof import("./db.js"), api: { call: typeof import("./api.js").call, putFile: typeof import("./api.js").putFile, getFile: typeof import("./api.js").getFile },
 *   log: (where: string, e: unknown) => void, tell?: (s: SyncState) => void, onOut?: () => void, onGone?: (cid: string) => void, onCut?: () => void,
 *   blobs?: { get: (id: string) => Promise<Blob|undefined>, set: (id: string, b: Blob) => Promise<any>, drop: (id: string) => Promise<any> },
 *   after?: (before: World, after: World) => World, visible?: () => boolean, now?: () => number,
 *   announce?: (cid: string, rows: import("./notice.js").Going[]) => ReturnType<typeof import("./notice.js").announce> }} deps
 * `after` : ce qu'un appareil a calculé sans ce qui vient d'arriver se remet d'accord, dans le même changement (pur) ;
 * `announce` : la notification qui part avec cet envoi (src/sync/notice.js).
 */
export function createEngine(deps) {
  const { acct, store, db, log } = deps, { ns, role } = acct;
  const now = deps.now || Date.now, visible = deps.visible || (() => true);
  /** @type {Map<string, Space>} */
  const spaces = new Map();
  /** Fichiers déjà envoyés, par espace. @type {Record<string, Record<string, 1>>} */
  let files = {};
  /** Ce qui a servi à sceller le lien en ligne de chaque élève. @type {Record<string, string>} */
  let links = {};
  /** Espaces à quitter sur le serveur : élève retiré avant d'être arrivé. @type {string[]} */
  let leaving = [];
  /** Élève : le dernier entré par un lien après cette personne. Le serveur ne le dit que quand le suivi bouge, donc gardé ici. @type {Guest|null} */
  let guest = null;
  /** Élèves pas encore arrivés dont l'espace a disparu : ils en ont un neuf, avec un nouveau lien. @type {Set<string>} */
  const redo = new Set();
  let alive = false, ready = false, heard = false, stopped = false, paused = false;
  /** Le monde a bougé depuis le dernier balayage. */
  let stale = false;
  /** @type {AbortController|null} */
  let waiting = null;
  /** @type {any} */
  let timer = null, back = 0;
  let phase = /** @type {SyncState['phase']} */ ("load"), okAt = 0;
  /** @type {(() => void)[]} */
  let wakers = [];
  /** Une chose à la fois : appliquer et envoyer ne se croisent jamais. @type {Promise<any>} */
  let chain = Promise.resolve();
  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  const serial = fn => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
  const call = (/** @type {string} */ op, /** @type {Record<string, any>} */ a = {}, /** @type {any} */ o = {}) => deps.api.call(op, { t: acct.token, ...a }, o);

  const pending = () => { let n = 0; for (const S of spaces.values()) n += S.dirty.size; return n || (stale ? 1 : 0); };
  /** Reconnu (« c'était moi ») sur n'importe lequel de ses appareils : on n'en reparle plus. */
  const stranger = () => (guest && mine() && !(mine().side.get("x-guest")?.at >= guest.at) ? guest : null);
  /** @returns {SyncState} */
  const state = () => ({ phase, pending: pending(), at: okAt, ready, heard, links: Object.keys(links).length, guest: stranger() });
  /** Une lecture est en cours : on ne balaie, on n'envoie rien avant d'avoir tout. */
  const behind = () => { for (const S of spaces.values()) if (!S.gone && (S.more || S.inbox.size)) return true; return false; };
  /** @param {SyncState['phase']} [p] */
  function tell(p) {
    if (p) phase = p;
    if (phase === "ok") okAt = now();
    if (deps.tell) deps.tell(state());
  }

  /* ---------- Espaces ---------- */

  /** @param {string} id @param {string} cid @param {Uint8Array} raw @param {boolean} made @returns {Space} */
  function space(id, cid, raw, made) {
    let S = spaces.get(id);
    if (!S) {
      S = { id, cid, raw, keys: null, q: 0, made, gone: false, recs: new Map(), oids: new Map(), side: new Map(), last: new Map(), dirty: new Map(), bad: new Set(), touched: new Set(), retryAt: 0, inbox: new Map(), inq: 0, more: false };
      spaces.set(id, S);
    }
    return S;
  }
  const mine = () => /** @type {Space} */ (spaces.get(acct.space));
  /** @param {string} cid @returns {Space|undefined} */
  const ofClient = cid => { for (const S of spaces.values()) if (S.cid === cid && !S.gone) return S; return undefined; };
  /** @param {Space} S */
  const keysOf = async S => (S.keys ||= await spaceKeys(S.raw));
  /** Repères et enregistrements à part, à ranger avec les bases. */
  const marks = () => ({
    [`cur:${ns}`]: Object.fromEntries([...spaces.values()].map(S => [S.id, S.q])),
    [`side:${ns}`]: Object.fromEntries([...spaces.values()].filter(S => S.side.size).map(S => [S.id, Object.fromEntries(S.side)])),
    ...(role === "eleve" ? { [`guest:${ns}`]: guest || undefined } : {}),
  });

  /** Les espaces dont on tient la clé (enregistrements « x-space:<élève> » de l'espace privé). true : il y en a de nouveaux. */
  function openSpaces() {
    let fresh = false;
    for (const [id, v] of mine().side) {
      if (!id.startsWith("x-space:") || !v || v.gone || typeof v.id !== "string" || typeof v.key !== "string") continue;
      const S = spaces.get(v.id);
      if (S && (S.made || !v.made)) continue;
      if (S) S.made = true; // annoncé par un autre appareil avant d'exister sur le serveur : maintenant, il s'écoute
      else space(v.id, id.slice(8), unb64u(v.key), v.made === true);
      fresh = true;
    }
    return fresh;
  }
  /** Un élève sans espace en a un, dès son ajout, même hors ligne ; un ajout annulé avant l'arrivée de l'élève ferme le sien, et son lien. */
  function makeSpaces() {
    if (role !== "coach" || !ready || behind()) return;
    const P = mine(), here = new Set(store.get().clients.map((/** @type {any} */ c) => c && c.id));
    let hit = false;
    for (const cid of redo) { const S = [...spaces.values()].find(x => x.cid === cid && x.gone); if (S && here.has(cid)) { spaces.delete(S.id); delete links[S.id]; P.side.delete(`x-space:${cid}`); const id = S.id; void serial(() => db.dropRecs(`${ns}|${id}|`, { ...marks(), [`links:${ns}`]: links })).catch(e => log("liaison-refaire", e)); } }
    redo.clear();
    for (const S of [...spaces.values()]) {
      if (!S.cid || S.gone || here.has(S.cid)) continue;
      const k = `x-space:${S.cid}`, v = P.side.get(k), r = S.recs.get("client");
      if (!v || v.id !== S.id) continue;
      // Jamais un élève arrivé (son suivi se termine, il ne disparaît pas), ni celui qu'un autre appareil est en train d'ajouter.
      if (r ? !r.s || !r.b || !r.b.invite || typeof r.b.invite.joinedAt === "number" : v.by !== acct.device) continue;
      P.side.delete(k); if (P.recs.get(k)?.b !== undefined) P.dirty.set(k, undefined);
      S.gone = true; spaces.delete(S.id); delete links[S.id];
      if (S.made) leaving = [...leaving, S.id];
      P.touched.add("");
      void serial(() => db.dropRecs(`${ns}|${S.id}|`, { ...marks(), [`leave:${ns}`]: leaving, [`links:${ns}`]: links })).catch(e => log("liaison-retrait", e));
    }
    for (const c of store.get().clients) {
      if (!c || P.side.has(`x-space:${c.id}`)) continue;
      P.side.set(`x-space:${c.id}`, { id: uuid(), key: b64u(random(32)), link: linkSecret(), at: now(), by: acct.device });
      hit = true;
    }
    if (hit) { openSpaces(); P.touched.add(""); }
  }
  /** @param {Space} S @returns {Promise<boolean>} l'espace existe sur le serveur */
  async function provision(S) {
    if (S.made) return true;
    const r = await call("new_space", { id: S.id });
    if (r.error) { await refused(S, r.error); return false; }
    S.made = true;
    if (!spaces.has(S.id)) { leaving = [...leaving, S.id]; await db.kvSet(`leave:${ns}`, leaving); return false; } // l'ajout a été annulé pendant ce temps
    const P = mine(), k = `x-space:${S.cid}`, v = P.side.get(k);
    if (v && v.id === S.id) { P.side.set(k, { ...v, made: true }); P.touched.add(""); await db.saveRecs([], marks()); }
    return true;
  }

  /* ---------- Ce qui a changé ici ---------- */

  /** @param {Space} S */
  function scan(S) {
    if (S.gone) return;
    const w = /** @type {World} */ (store.get()), list = S.cid ? sharedEntries(w, S.cid, role) : privateEntries(w, role);
    const ids = new Set();
    for (const e of list) {
      ids.add(e.id);
      const r = S.recs.get(e.id), was = S.last.get(e.id);
      if (r && !r.s) { r.s = true; S.touched.add(e.id); }
      if (was && was.ref === e.ref && was.ctx === e.ctx) continue;
      S.last.set(e.id, { ref: e.ref, ctx: e.ctx });
      if (S.bad.has(e.id)) continue;
      const v = e.get();
      if (eq(v, r && r.b)) S.dirty.delete(e.id); else S.dirty.set(e.id, v);
    }
    for (const [id, v] of S.side) { ids.add(id); const r = S.recs.get(id); if (eq(v, r && r.b)) S.dirty.delete(id); else S.dirty.set(id, v); }
    // Disparus d'ici. L'élève lui-même absent (pas encore arrivé, ou retiré par son coach) : rien ne se déduit de son absence.
    if (S.cid && !ids.has("client")) return;
    const lost = [];
    for (const [id, r] of S.recs) {
      if (r.b === undefined || !r.s || ids.has(id)) continue;
      const [kind] = split(id);
      if (kind === "coach" || kind === "client" && S.cid || kind === "moi") continue;
      lost.push(id);
    }
    const fresh = lost.filter(id => !(S.dirty.has(id) && S.dirty.get(id) === undefined));
    if (fresh.length > MASS.n && fresh.length > S.recs.size * MASS.share) { log("liaison-effacement", new Error(`${fresh.length} effacements sur ${S.recs.size} : on relit`)); reread(S); return; }
    for (const id of lost) { S.last.delete(id); S.dirty.set(id, undefined); }
  }
  /** Tout relire de cet espace, sans rien effacer. @param {Space} S */
  function reread(S) {
    S.recs.clear(); S.oids.clear(); S.last.clear(); S.dirty.clear(); S.inbox.clear(); S.q = S.inq = 0; S.more = true;
    void serial(() => db.dropRecs(`${ns}|${S.id}|`, marks())).catch(e => log("liaison-relire", e));
    wake();
  }
  function scanAll() { stale = false; makeSpaces(); for (const S of spaces.values()) scan(S); }

  /* ---------- Envoyer ---------- */

  /** Un réglage de l'élève change la façon de lire ses journées : partages, cycle, santé. @param {Space} S */
  function readingMoved(S) {
    if (role !== "eleve" || !S.dirty.has("client")) return false;
    const v = S.dirty.get("client") || {}, b = S.recs.get("client")?.b || {};
    return ["consent", "cycle", "health"].some(k => !eq(v[k], b[k]));
  }
  /**
   * @param {Space} S @param {boolean} [first] seulement la fiche (ses réglages passent avant tout le reste)
   * @returns {Promise<boolean>} tout est parti
   */
  async function pushSpace(S, first = false) {
    const K = await keysOf(S);
    for (let round = 0; round < 60; round++) {
      if (stopped || paused || S.gone || behind()) return false;
      scan(S);
      if (S.touched.size) { const t = [...S.touched]; S.touched.clear(); await db.saveRecs(/** @type {Rec[]} */ (t.map(id => S.recs.get(id)).filter(Boolean)), marks()); }
      if (first && !readingMoved(S)) return true;
      if (!S.dirty.size || S.retryAt > now()) return !S.dirty.size;
      // Ce qui part est d'abord gardé ici : le serveur n'en sait jamais plus que ce téléphone.
      if (!(await store.persisted())) return false;
      if (!(await provision(S))) return false;
      /** @type {{ id: string, o: string, v: number, val: any, b: string }[]} */
      const rows = [];
      let size = 0;
      for (const [id, val] of first ? [...S.dirty].filter(([id]) => id === "client") : [...S.dirty].sort((x, y) => rank(x[0]) - rank(y[0]))) {
        const r = S.recs.get(id), o = r ? r.o : await opaque(K, id), b = val === undefined ? "" : await sealRecord(K, S.id, o, id, val);
        if (b.length > ROW_MAX) { S.bad.add(id); S.dirty.delete(id); log("liaison-taille", new Error(`${split(id)[0]} trop lourd (${b.length})`)); continue; }
        if (rows.length && (size + b.length > PUSH_BYTES || rows.length >= PUSH_ROWS)) break;
        rows.push({ id, o, v: r ? r.v : 0, val, b });
        size += b.length;
      }
      if (!rows.length) continue;
      // Prévenir l'autre téléphone part dans le même envoi : verrouillé juste après, celui-ci n'a rien de plus à faire.
      const say = deps.announce && S.cid ? await deps.announce(S.cid, rows.map(x => { const r = S.recs.get(x.id); return { id: x.id, val: x.val, base: r && r.b, fresh: !r }; })).catch(e => { log("prévenir", e); return null; }) : null;
      const about = say && rows.find(x => x.id === say.id);
      const res = await call("push", { s: S.id, r: rows.map(x => (x.val === undefined ? { i: x.o, v: x.v, d: true } : { i: x.o, v: x.v, b: x.b })), ...(say && about ? { n: { i: about.o, to: say.to, urg: say.urg, ttl: say.ttl } } : {}) });
      if (res.error) { await refused(S, res.error); return false; }
      const by = new Map(rows.map(x => [x.o, x]));
      /** @type {Rec[]} */
      const kept = [];
      /** @type {any[]} */
      const clash = [];
      /** @type {string[]} */
      const orphan = [];
      for (const x of res.r || []) {
        const row = by.get(x.i);
        if (!row) continue;
        if (x.c) { clash.push(x); continue; }
        const old = S.recs.get(row.id), cited = new Set(blobsIn(row.id, row.val));
        for (const f of blobsIn(row.id, old && old.b)) if (!cited.has(f)) orphan.push(f);
        kept.push(note(S, row.id, row.o, x.v, row.val, true));
        if (eq(S.dirty.get(row.id), row.val)) S.dirty.delete(row.id);
      }
      // Rien d'un autre appareil entre-temps : notre propre écho n'est pas à relire.
      if (typeof res.q === "number" && res.q === S.q + kept.length && S.inq === S.q) S.q = S.inq = res.q;
      await db.saveRecs(kept, marks());
      if (clash.length && !(await reconcile(S, clash, by))) return false;
      for (const f of orphan) await dropFile(S, f);
    }
    return !S.dirty.size;
  }
  /**
   * Un autre appareil est passé avant nous sur ces enregistrements : on relit TOUT ce qui est neuf (jamais ce seul morceau, ses réglages
   * de partage peuvent avoir bougé aussi), on fusionne, et l'envoi repart de là.
   * @param {Space} S @param {any[]} clash @param {Map<string, { id: string }>} by @returns {Promise<boolean>}
   */
  async function reconcile(S, clash, by) {
    for (let i = 0; i < 200; i++) { if (stopped) return false; const r = await call("pull", { s: listened() }); if (r.error) { await refused(S, r.error); return false; } if (!(await take(r))) break; }
    if (behind()) return false;
    /** @type {Rec[]} */
    const kept = [];
    for (const x of clash) {
      const row = /** @type {{ id: string }} */ (by.get(x.i)), r = S.recs.get(row.id);
      if (r && r.v === x.v) { if (x.v === 0) continue; if (r.b !== undefined || x.d) continue; }
      if (r && r.v > x.v && x.v > 0) continue;
      // Inconnu là-bas (il repart de zéro), ou effacé là-bas sans qu'on l'ait su : le nôtre est neuf, il part avec le bon numéro.
      if (x.v === 0 || x.d) { kept.push(note(S, row.id, x.i, x.v, undefined, false)); S.last.delete(row.id); continue; }
      S.bad.add(row.id); S.dirty.delete(row.id); // là-bas, mais illisible ici : on n'écrase pas
      log("liaison-illisible", new Error(split(row.id)[0]));
    }
    if (kept.length) await db.saveRecs(kept, marks());
    return true;
  }
  /** Les effacements et le profil d'abord : l'autre ne voit jamais un message avant l'élève dont il parle. @param {string} id */
  const rank = id => (id === "coach" ? 0 : id === "client" || id === "moi" ? 1 : id.startsWith("x-") ? 2 : id.startsWith("program:") ? 3 : id.startsWith("day:") ? 4 : 5);
  /** La version commune d'un enregistrement. @param {Space} S @param {string} id @param {string} o @param {number} v @param {any} b @param {boolean} s @returns {Rec} */
  function note(S, id, o, v, b, s) {
    /** @type {Rec} */
    const r = { k: `${ns}|${S.id}|${o}`, id, o, v, s };
    if (b !== undefined) r.b = b;
    S.recs.set(id, r); S.oids.set(o, id);
    return r;
  }

  /* ---------- Recevoir ---------- */

  /** Déchiffre ce qui arrive et le met de côté. @param {Space} S @param {{ i: string, v: number, d?: boolean, b?: string }[]} rows */
  async function open(S, rows) {
    const K = await keysOf(S);
    for (const x of rows) {
      const id = S.oids.get(x.i), r = id === undefined ? undefined : S.recs.get(id), was = S.inbox.get(x.i);
      if ((r && x.v <= r.v) || (was && x.v <= was.v)) continue; // notre propre écho, ou déjà lu
      if (x.d) { const name = id === undefined ? was && was.id : id; if (name !== undefined) S.inbox.set(x.i, { id: name, o: x.i, v: x.v, theirs: undefined }); continue; }
      try {
        const y = await openRecord(K, S.id, x.i, x.b || "");
        S.inbox.set(x.i, { id: y.id, o: x.i, v: x.v, theirs: y.data });
        if (!S.cid && y.id.startsWith("x-")) sideIn(S, y.id, y.data, r); // les clés des autres espaces : tout de suite
      } catch (e) { log("liaison-illisible", e); }
    }
  }
  /** Un enregistrement qui ne vient pas du monde. @param {Space} S @param {string} id @param {any} theirs @param {Rec|undefined} r */
  function sideIn(S, id, theirs, r) {
    const cur = S.side.get(id), next = theirs === undefined ? undefined : cur === undefined || !r || eq(cur, theirs) ? theirs : merge3(r.b, cur, theirs);
    if (next === undefined) S.side.delete(id); else S.side.set(id, next);
  }
  /** Rang d'application : le profil du coach et la fiche d'abord, ils changent la lecture du reste. @param {string} id */
  const first = id => (id === "coach" ? 0 : id === "client" || id.startsWith("client:") || id === "moi" ? 1 : 2);
  /**
   * Tout ce qui est arrivé, appliqué au monde d'un coup, écrit, puis noté. @returns {Promise<boolean>} false : rien n'est avancé, à refaire
   */
  async function settle() {
    if (paused) return false;
    const P = mine(), full = [...spaces.values()].filter(S => S.inbox.size || S.inq !== S.q);
    if (!full.length) return true;
    // L'élève : son suivi (et ses réglages) avant sa part privée. Le coach : sa part privée avant ses élèves.
    const order = role === "eleve" ? [...full.filter(S => S.cid), ...full.filter(S => !S.cid)] : full;
    const plan = order.map(S => ({ S, list: [...S.inbox.values()].filter(p => !p.id.startsWith("x-")).sort((a, b) => first(a.id) - first(b.id)).map(p => ({ ...p, r: S.recs.get(p.id) })) }));
    const priv = new Map([...P.inbox.values()].map(p => [p.id, p.theirs]));
    const base = (/** @type {string} */ id) => (priv.has(id) ? priv.get(id) : P.recs.get(id)?.b);
    /** @type {Set<Came>} */
    const failed = new Set();
    let ran = !plan.some(x => x.list.length);
    if (!ran) {
      const fn = (/** @type {World} */ w0) => {
        if (w0.ns !== ns) return w0; // l'app vient de changer d'espace
        ran = true; failed.clear();
        let w = w0;
        for (const { S, list } of plan) {
          if (S.cid && role === "eleve" && !w.me.clientId) w = { ...w, me: { clientId: S.cid } };
          for (const p of list) { try { w = S.cid ? mergeShared(w, S.cid, p, base) : mergePrivate(w, p); } catch (e) { failed.add(p); log(`liaison:${split(p.id)[0]}`, e); } }
        }
        return deps.after && w !== w0 ? deps.after(w0, w) : w;
      };
      store.update("Liaison", fn, { undoable: false });
    }
    if (!ran || !(await store.persisted()) || stopped || store.ns !== ns) return false;
    const w = /** @type {World} */ (store.get());
    /** @type {Rec[]} */
    const kept = [];
    /** @type {string[]} */
    const loose = [];
    for (const { S, list } of plan) {
      for (const p of S.inbox.values()) if (p.id.startsWith("x-")) { if (S.cid || p.theirs === undefined) sideIn(S, p.id, p.theirs, S.recs.get(p.id)); kept.push(note(S, p.id, p.o, p.v, p.theirs, S.side.has(p.id))); S.dirty.delete(p.id); }
      for (const p of list) {
        if (failed.has(p)) continue;
        const here = S.cid ? entityOf(w, S.cid, p.id) !== undefined : privateOf(w, p.id, role) !== undefined;
        for (const f of blobsIn(p.id, p.r && p.r.b)) if (S.cid && !blobsIn(p.id, p.theirs).includes(f) && !blobsIn(p.id, entityOf(w, S.cid, p.id)).includes(f)) loose.push(f);
        kept.push(note(S, p.id, p.o, p.v, p.theirs, here || (!!p.r && !!p.r.s)));
        S.last.delete(p.id); // à relire : ce qu'on a gardé d'ici repart
        S.dirty.delete(p.id);
      }
      S.inbox.clear(); S.q = S.inq;
    }
    await db.saveRecs(kept, marks());
    if (deps.blobs) for (const f of loose) void deps.blobs.drop(f).catch(() => {});
    return true;
  }
  /** @param {World} w @param {string} cid @param {{ id: string, theirs: any, r: Rec|undefined }} p @param {(id: string) => any} priv @returns {World} */
  function mergeShared(w, cid, p, priv) {
    const cur = entityOf(w, cid, p.id), [kind] = split(p.id), base = p.r && p.r.b, known = !!p.r;
    if (cur === undefined) {
      if (p.theirs === undefined || (known && p.r?.s && base !== undefined && REMOVED_WINS.includes(kind))) return w; // retiré ici, pas encore dit : il le reste
      return applyShared(w, cid, p.id, undefined, p.theirs, role, privateFor(p.id, cid, role, priv));
    }
    const mineV = sharedOf(w, cid, p.id, cur, role);
    if (p.theirs === undefined) return base === undefined || kind === "coach" || kind === "client" || (!REMOVED_WINS.includes(kind) && !eq(mineV, base)) ? w : setEntity(w, cid, p.id, undefined);
    // Le profil du coach est à lui ; sans version commune, la leur passe (et ce qui n'est qu'ici reste).
    const next = kind === "coach" && role === "eleve" ? p.theirs : known && base !== undefined ? merge3(base, mineV, p.theirs) : merge3(undefined, p.theirs, mineV);
    return applyShared(w, cid, p.id, mineV, next, role);
  }
  /** @param {World} w @param {{ id: string, theirs: any, r: Rec|undefined }} p @returns {World} */
  function mergePrivate(w, p) {
    const mineV = privateOf(w, p.id, role), base = p.r && p.r.b, [kind] = split(p.id);
    if (p.theirs === undefined) {
      if (mineV === undefined || (!REMOVED_WINS.includes(kind) && !eq(mineV, base))) return w;
      return applyPrivate(w, p.id, mineV, undefined, role);
    }
    if (mineV === undefined && p.r && p.r.s && base !== undefined && (kind === "assistant" || kind === "cards")) return w;
    const next = mineV === undefined ? p.theirs : p.r && base !== undefined ? merge3(base, mineV, p.theirs) : merge3(undefined, p.theirs, mineV);
    return applyPrivate(w, p.id, mineV, next, role);
  }

  /** Une réponse de `pull` ou de `wait`. @param {any} res @returns {Promise<boolean>} true : il en reste à lire */
  async function take(res) {
    for (const x of res.s || []) {
      const S = spaces.get(x.id);
      if (!S) continue;
      if (x.gone) { await gone(S, x.cut === true); if (stopped) return false; continue; }
      if (typeof x.q !== "number" || x.q < S.inq) continue; // réponse partie avant une lecture plus récente
      await open(S, x.r || []);
      S.inq = x.q; S.more = x.more === true;
      if (role === "eleve" && S.cid) guest = x.g && typeof x.g.at === "number" ? { at: x.g.at, on: String(x.g.on || "") } : null;
    }
    const fresh = openSpaces();
    if (fresh || [...spaces.values()].some(S => S.more && !S.gone)) return true;
    if (!(await settle())) return false;
    if (role === "coach") dropLost();
    return false;
  }
  /** Retiré sur un autre appareil du coach : son espace n'a plus de clé, il disparaît d'ici aussi. */
  function dropLost() {
    const P = mine();
    for (const S of [...spaces.values()]) {
      if (!S.cid) continue;
      const v = P.side.get(`x-space:${S.cid}`);
      if (v && v.id === S.id) continue;
      S.gone = true; spaces.delete(S.id); redo.delete(S.cid);
      if (!v) store.update("Liaison", (/** @type {World} */ w) => dropClient(w, S.cid), { undoable: false });
      void serial(() => db.dropRecs(`${ns}|${S.id}|`, marks())).catch(e => log("liaison-oubli", e));
    }
  }
  /**
   * L'espace n'existe plus pour nous. Chez l'élève : son coach a fermé l'accès (ce qui est ici y reste). Chez le coach : l'élève a effacé
   * son compte, et rien de ce qui venait de lui ne reste sur cet appareil ; pas encore arrivé, il a un espace et un lien neufs.
   * @param {Space} S @param {boolean} [cut] entré par le lien d'un élève, qui ne l'a pas reconnu : cet appareil n'a rien à garder
   */
  async function gone(S, cut) {
    if (S.gone) return;
    if (!S.cid) { out(); return; }
    if (cut && role === "eleve") { stop(); if (deps.onCut) deps.onCut(); return; }
    if (!S.made) return; // pas encore créé là-bas : rien d'étonnant
    S.gone = true; S.more = false; S.inbox.clear(); S.dirty.clear();
    const c = role === "coach" && store.has() && store.ns === ns ? store.get().clients.find((/** @type {any} */ x) => x && x.id === S.cid) : undefined;
    if (c && c.invite && typeof c.invite.joinedAt !== "number") { redo.add(S.cid); stale = true; return; }
    if (deps.onGone) deps.onGone(S.cid);
    if (!(await store.persisted())) return;
    if (role !== "coach") { await db.saveRecs([], marks()); return; }
    const P = mine(), k = `x-space:${S.cid}`;
    if (P.side.has(k)) { P.side.set(k, { ...P.side.get(k), gone: true }); P.touched.add(""); }
    if (deps.blobs) for (const r of S.recs.values()) for (const f of blobsIn(r.id, r.b)) void deps.blobs.drop(f).catch(() => {});
    S.recs.clear(); S.oids.clear(); S.last.clear(); delete links[S.id]; delete files[S.id];
    await db.dropRecs(`${ns}|${S.id}|`, { ...marks(), [`links:${ns}`]: links, [`files:${ns}`]: files });
  }
  /** Ce téléphone n'est plus relié (déconnecté depuis un autre appareil, compte effacé). */
  function out() { if (stopped) return; tell("out"); stop(); if (deps.onOut) deps.onOut(); }
  /** @param {Space} S @param {string} why */
  async function refused(S, why) {
    if (why === "device") { out(); return; }
    // Chez l'élève, la prochaine lecture dit pourquoi (fermé par le coach, ou coupé par l'élève elle-même).
    if (why === "space") { if (S.made && role === "coach") await gone(S); else { S.retryAt = now() + 5000; if (S.made) wake(); } return; }
    S.retryAt = now() + 60000;
    log("liaison-refus", new Error(why));
    if (why === "full") tell("full");
  }

  /* ---------- Fichiers ---------- */

  /** @param {Space} S @param {string} f */
  const fileId = async (S, f) => opaque(await keysOf(S), `f:${f}`);
  /** Envoie les fichiers cités par ce qui est parti, un par un. */
  async function pushFiles() {
    if (!deps.blobs) return;
    for (const S of spaces.values()) {
      if (S.gone || !S.made && S.cid) continue;
      const done = (files[S.id] ||= {});
      for (const r of S.recs.values()) for (const f of blobsIn(r.id, r.b)) {
        if (done[f] || stopped) continue;
        const blob = await deps.blobs.get(f).catch(() => undefined);
        if (!blob) continue; // pas à nous : il viendra de l'autre
        if (blob.size <= FILE_MAX) {
          const o = await fileId(S, f), body = await sealFile(await keysOf(S), S.id, o, new Uint8Array(await blob.arrayBuffer()), blob.type);
          const res = await deps.api.putFile({ t: acct.token, s: S.id, i: o }, body);
          if (res.error === "device") { out(); return; }
          if (res.error) { log("liaison-fichier", new Error(res.error)); continue; }
        }
        done[f] = 1;
        await db.kvSet(`files:${ns}`, files);
      }
    }
  }
  /** @param {Space} S @param {string} f */
  async function dropFile(S, f) {
    for (const r of S.recs.values()) if (blobsIn(r.id, r.b).includes(f)) return; // encore cité
    try { await call("file_del", { s: S.id, i: await fileId(S, f) }); if (files[S.id]) { delete files[S.id][f]; await db.kvSet(`files:${ns}`, files); } } catch (e) { if (!isOffline(e)) log("liaison-fichier", e); }
  }
  /**
   * Un fichier écrit sur l'autre téléphone (note vocale, photo). undefined : personne ne le cite. Rejette hors ligne.
   * @param {string} f @returns {Promise<Blob|undefined>}
   */
  async function fetchBlob(f) {
    for (const S of spaces.values()) {
      if (S.gone || ![...S.recs.values()].some(r => blobsIn(r.id, r.b).includes(f))) continue;
      const o = await fileId(S, f), box = await deps.api.getFile({ t: acct.token, s: S.id, i: o });
      if (!box) continue;
      const y = await openFile(await keysOf(S), S.id, o, box), blob = new Blob([/** @type {any} */ (y.bytes)], { type: y.type });
      (files[S.id] ||= {})[f] = 1;
      if (deps.blobs) await deps.blobs.set(f, blob).catch(e => log("liaison-fichier", e));
      return blob;
    }
    return undefined;
  }

  /* ---------- Liens d'invitation (coach) ---------- */

  /** Vide puis quitte, sur le serveur, les espaces dont l'élève a été retiré ici : il n'en reste rien, leur lien ne marche plus. */
  async function leave() {
    while (leaving.length && !stopped) {
      const id = leaving[0], k = await call("kick", { id }), r = k.error ? k : await call("leave_space", { id });
      if (r.error === "device") { out(); return; }
      if (r.error && r.error !== "space") log("liaison-retrait", new Error(r.error));
      leaving = leaving.slice(1);
      await db.kvSet(`leave:${ns}`, leaving);
    }
  }
  /** Le lien de chaque invité pas encore arrivé est déposé d'avance, et suit le nom et la couleur du coach. */
  async function pushLinks() {
    if (role !== "coach") return;
    const w = /** @type {World} */ (store.get()), k = w.coach;
    if (!k) return;
    for (const c of w.clients) {
      if (!c || !c.invite) continue;
      const S = ofClient(c.id), v = mine().side.get(`x-space:${c.id}`);
      if (!S || !v || typeof v.link !== "string" || S.retryAt > now()) continue;
      const joined = typeof c.invite.joinedAt === "number";
      if (joined && !(v.again > now() - AGAIN_MS)) continue;
      if (c.status === "termine") {
        // Suivi fini avant d'avoir commencé : le lien déjà envoyé n'ouvre plus rien.
        if (joined || !links[S.id]) continue;
        const res = await call("drop_link", { id: S.id });
        if (res.error) { await refused(S, res.error); continue; }
        delete links[S.id]; await db.kvSet(`links:${ns}`, links); tell();
        continue;
      }
      const box = { s: S.id, k: b64u(S.raw), c: c.id, n: c.provisionalName ? "" : c.firstName || "", by: { firstName: k.firstName, lastName: k.lastName, brand: k.brand, word: k.word } };
      const sig = JSON.stringify([v.link, box.n, box.by]);
      if (links[S.id] === sig) continue;
      if (!(await provision(S))) continue;
      const { door, key } = await secretKeys(v.link, "lien"), res = await call("new_link", { id: S.id, door, sealed: await sealBox(key, "lien", box), again: joined });
      if (res.error) { await refused(S, res.error); continue; }
      links[S.id] = sig;
      await db.kvSet(`links:${ns}`, links);
      tell();
    }
  }

  /* ---------- Boucles ---------- */

  /** Tout ce qui attend part, dans l'ordre : l'espace privé (les clés), puis chaque élève. */
  async function send() {
    if (stopped || paused || !store.has() || store.ns !== ns || store.passive) return;
    if (behind() && !(await settle())) return;
    scanAll();
    const list = [mine(), ...[...spaces.values()].filter(S => S.cid)];
    if (phase !== "off" && list.some(S => S.dirty.size)) tell("send"); // sans réseau, un nouvel essai ne change rien à ce qui se dit
    for (const S of list) if (S.cid && !S.gone && readingMoved(S)) await pushSpace(S, true);
    for (const S of list) if (!S.gone && !stopped) await pushSpace(S);
    if (stopped) return;
    await leave();
    await pushLinks();
    await pushFiles();
    if (!stopped && phase !== "full") tell("ok");
  }
  let sending = false, again = false;
  async function flush() {
    if (sending) { again = true; return; }
    sending = true;
    try {
      do { again = false; await serial(send); } while (again && !stopped);
      back = 0;
    } catch (e) { offline(e); }
    finally { sending = false; }
  }
  /** @param {unknown} e */
  function offline(e) {
    if (stopped) return;
    if (!isOffline(e)) log("liaison", e);
    tell("off");
    const w = isOffline(e) ? /** @type {any} */ (e).wait * 1000 : 0;
    back = Math.max(w, Math.min(BACK_MAX, back ? back * 2 : 1000));
    soon(back);
  }
  /** Prochain envoi dans `ms`. @param {number} ms */
  function soon(ms) {
    if (stopped) return;
    if (timer) clearTimeout(timer.id);
    timer = { id: setTimeout(() => { timer = null; void flush(); }, ms), ms };
  }
  /** Le monde a changé : on regroupe un geste et ses suites. */
  function changed() { stale = true; if (alive && !stopped && (!timer || timer.ms > SETTLE_MS)) soon(back && phase === "off" ? Math.min(back, 2000) : SETTLE_MS); }

  /** Réveille la boucle de réception tout de suite (retour sur l'app, réseau revenu, espace neuf). */
  function wake() { if (waiting) waiting.abort(); const l = wakers; wakers = []; for (const f of l) f(); }
  /** @param {number} ms @returns {Promise<void>} */
  const nap = ms => new Promise(r => { const t = setTimeout(r, ms); wakers.push(() => { clearTimeout(t); r(); }); });
  const listened = () => [...spaces.values()].filter(S => !S.gone && S.made).map(S => ({ id: S.id, q: S.inq }));

  async function receive() {
    let quick = true, wait = 1000;
    while (!stopped) {
      if (!visible() || store.passive) { await nap(60000); quick = true; continue; }
      const before = listened().map(x => x.id).join();
      try {
        waiting = new AbortController();
        const res = quick ? await call("pull", { s: listened() }, { signal: waiting.signal }) : await call("wait", { s: listened(), ms: WAIT_MS }, { signal: waiting.signal, ms: WAIT_MS + 10000 });
        waiting = null;
        if (stopped) return;
        if (res.error === "device") { out(); return; }
        if (res.error) throw new Error(res.error);
        const more = await serial(() => take(res));
        if (stopped) return;
        // Arrivé, mais pas encore rangé (aperçu ouvert, stockage plein) : on y revient, et rien n'est dit « à jour ».
        if (!more && behind()) { await nap(paused ? 60000 : wait); wait = Math.min(BACK_MAX, wait * 2); quick = true; continue; }
        wait = 1000;
        quick = more || listened().map(x => x.id).join() !== before;
        if (!quick && !heard) { heard = true; tell(); }
        if (!quick && !ready) { ready = true; tell("ok"); void flush(); }
        else if (phase === "off") { back = 0; void flush(); }
        if (!quick) changedAfter();
      } catch (e) {
        waiting = null;
        if (stopped) return;
        if (isOffline(e) && /** @type {Error} */ (e).message === "arrêté") { quick = true; continue; } // réveillé exprès
        if (!isOffline(e)) log("liaison-écoute", e);
        if (phase !== "send") tell("off");
        await nap(Math.max(wait, isOffline(e) ? /** @type {any} */ (e).wait * 1000 : 0));
        wait = Math.min(BACK_MAX, wait * 2); quick = true;
      }
    }
  }
  /** Une fusion a pu garder un changement d'ici : il repart. */
  function changedAfter() { scanAll(); if (pending()) changed(); else tell(phase === "off" ? "ok" : undefined); }

  /** @type {(() => void)[]} */
  let offs = [];
  /** Relit ce qu'on savait, puis écoute et envoie. @returns {Promise<void>} */
  async function start() {
    if (alive) return;
    alive = true;
    const [recs, cur, side, sid, f, l, lv, g] = await Promise.all([db.readRecs(ns), db.kvGet(`cur:${ns}`), db.kvGet(`side:${ns}`), db.kvGet(`sid:${ns}`), db.kvGet(`files:${ns}`), db.kvGet(`links:${ns}`), db.kvGet(`leave:${ns}`), db.kvGet(`guest:${ns}`)]);
    if (stopped) return;
    files = f || {}; links = l || {}; leaving = lv || []; guest = g || null;
    const P = space(acct.space, "", unb64u(acct.master), true);
    for (const id in side || {}) { const S = id === P.id ? P : null; if (S) for (const k in side[id]) S.side.set(k, side[id][k]); }
    openSpaces();
    for (const id in side || {}) { const S = spaces.get(id); if (S && S !== P) for (const k in side[id]) S.side.set(k, side[id][k]); }
    // Le monde d'ici est-il celui dont on garde les versions ? Remplacé depuis : tout se relit, rien ne se déduit.
    let w = /** @type {World & { sid?: string }} */ (store.get());
    if (!w.sid) { const s = uuid(); store.update("Liaison", (/** @type {World} */ x) => ({ ...x, sid: /** @type {any} */ (x).sid || s }), { undoable: false }); w = store.get(); }
    if (sid && sid === w.sid) {
      for (const S of spaces.values()) S.q = S.inq = (cur && cur[S.id]) || 0;
      for (const r of recs) {
        const [, id] = r.k.split("|"), S = spaces.get(id);
        if (S) { S.recs.set(r.id, r); S.oids.set(r.o, r.id); }
      }
    } else {
      if (!(await store.persisted())) { alive = false; return; }
      await db.dropRecs(`${ns}|`, { ...marks(), [`sid:${ns}`]: w.sid });
    }
    if (stopped) return;
    ready = recs.length > 0 && sid === w.sid;
    offs.push(store.subscribe(changed));
    tell(ready ? "ok" : "load");
    void receive().catch(e => log("liaison-écoute", e));
    if (ready) void flush();
  }
  /** S'arrête net : plus rien ne part ni n'arrive. */
  function stop() {
    if (stopped) return;
    stopped = true;
    for (const f of offs) f();
    offs = [];
    if (timer) { clearTimeout(timer.id); timer = null; }
    wake();
  }

  return {
    start, stop, wake, flush, fetchBlob,
    get state() { return state(); },
    get stopped() { return stopped; },
    /** Attend la fin de ce qui est en cours. */
    idle: () => chain,
    /** Compare le monde à ce qui est connu là-bas (les tests en mesurent la durée). */
    scan: scanAll,
    /** L'espace de liaison d'un élève. @param {string} cid */
    spaceOf: cid => ofClient(cid),
    /** Le secret du lien d'un élève (coach), et s'il marche déjà. @param {string} cid @returns {{ secret: string, live: boolean }|null} */
    link(cid) {
      const v = mine() && mine().side.get(`x-space:${cid}`);
      return v && !v.gone && typeof v.link === "string" ? { secret: v.link, live: !!links[v.id] } : null;
    },
    /** Enregistrements à part d'un espace (« x-… »). @param {string} cid "" : espace privé @param {string} prefix @returns {[string, any][]} */
    side(cid, prefix) { const S = cid ? ofClient(cid) : mine(); return S ? [...S.side].filter(([k]) => k.startsWith(prefix)) : []; },
    /** @param {string} cid @param {string} id @param {any} value undefined : retiré */
    async setSide(cid, id, value) {
      const S = cid ? ofClient(cid) : mine();
      if (!S || !id.startsWith("x-")) return false;
      if (value === undefined) { S.side.delete(id); if (S.recs.get(id)?.b !== undefined) S.dirty.set(id, undefined); } else S.side.set(id, value);
      if (id.startsWith("x-space:")) { openSpaces(); dropLost(); }
      await db.saveRecs([], marks());
      changed(); wake();
      return true;
    },
    /** Le même enregistrement à part dans chaque suivi (de quoi prévenir cet appareil). Déjà partout : rien ne bouge. @param {string} id @param {any} value undefined : retiré */
    async share(id, value) {
      if (!id.startsWith("x-") || stopped || !ready || behind()) return false;
      let hit = false;
      for (const S of spaces.values()) {
        if (!S.cid || S.gone || eq(S.side.get(id), value)) continue;
        if (value === undefined) { S.side.delete(id); if (S.recs.get(id)?.b !== undefined) S.dirty.set(id, undefined); } else S.side.set(id, value);
        hit = true;
      }
      if (hit) { await db.saveRecs([], marks()); changed(); }
      return hit;
    },
    /** L'aperçu d'un écran change le monde puis le remet : pendant ce temps, rien ne part ni n'arrive. @param {boolean} on */
    hold(on) { if (paused === on) return; paused = on; if (!on) { changed(); wake(); } },
    /** Un lien neuf, qui ferme l'ancien ; il marche aussi pour un élève déjà arrivé (nouveau téléphone). @param {string} cid */
    async newLink(cid) {
      const P = mine(), k = `x-space:${cid}`, v = P.side.get(k);
      if (!v || v.gone) return false;
      P.side.set(k, { ...v, link: linkSecret(), again: now() }); delete links[v.id];
      await db.saveRecs([], { ...marks(), [`links:${ns}`]: links });
      tell(); changed();
      return true;
    },
    /** Coupe l'accès de tous les téléphones entrés par le lien de cet élève. Rejette hors ligne. @param {string} cid @returns {Promise<{ error?: string }>} */
    async kick(cid) {
      const S = ofClient(cid);
      if (role !== "coach" || !S || !S.made) return { error: "space" };
      const r = await call("kick", { id: S.id });
      return r.error ? { error: r.error } : {};
    },
    /** « C'était moi » : l'appareil entré par le lien est le sien ; retenu pour tous ses appareils. */
    async known() { if (guest) await this.setSide("", "x-guest", { at: guest.at }); tell(); },
    /** « Ce n'était pas moi » : ceux qui sont entrés par un lien après cet élève n'y ont plus accès, et le lien est fermé. Rejette hors ligne. @returns {Promise<{ error?: string }>} */
    async cutOthers() {
      const S = [...spaces.values()].find(x => x.cid && !x.gone);
      if (role !== "eleve" || !S) return { error: "space" };
      const r = await call("cut_others", { id: S.id });
      if (r.error) return { error: r.error };
      guest = null;
      await db.saveRecs([], marks());
      tell();
      return {};
    },
    /** Écrit ici, pas encore parti ? @param {string} cid "" : espace privé @param {string} id */
    unsent(cid, id) { const S = cid ? ofClient(cid) : mine(), r = S && S.recs.get(id); return !!S && (S.dirty.has(id) || !r || r.b === undefined); },
  };
}
