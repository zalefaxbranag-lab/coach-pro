// @ts-check
/**
 * L'état d'un espace : un « monde » immuable en mémoire, écrit dans IndexedDB par lots. Quatre espaces, un seul ouvert à la fois :
 * « demo » (coach et élèves fictifs), « solo » (quelqu'un qui s'entraîne sans coach), « pro » (un vrai coach) et « suivi » (un vrai
 * élève et son coach) ; ces deux derniers sont reliés aux autres téléphones par src/sync.
 * Règle : on ne modifie JAMAIS un objet du monde ; on en produit un nouveau (partage structurel), ce qui rend
 * l'annulation gratuite et sûre.
 *
 * Sûreté des données :
 * - une lecture en échec n'est jamais « pas de données » : `load` rejette (l'écran propose « Réessayer ») et rien
 *   n'est écrit ;
 * - chaque écriture vérifie la révision rangée (idb.js) : si un autre onglet a écrit depuis notre lecture, on relit
 *   son monde et on rejoue dessus nos changements pas encore écrits (comme l'annulation rejoue les suivants) ;
 * - un seul onglet écrit par espace : le dernier ouvert ou utilisé. Les autres suivent ses écritures en lecture seule
 *   et affichent « Ouvert dans un autre onglet » (src/ui/app-overlays.js) ; y revenir leur rend la main ;
 * - un échec d'écriture est signalé (`store.onError`) et retenté : ce qui est en mémoire n'est pas perdu.
 */
import { idbGet, idbSet, idbDel, idbKeys, idbReadWorld, idbReadRev, idbWriteWorld, idbTrim, isUnavailable, persist } from "./idb.js";
import { useEffect, useState, useReducer, useRef } from "./html.js";
import { uid } from "./ids.js";
import { LS_PREFIX } from "../config.js";

/** @typedef {import("./types.js").World} World */
/** @typedef {import("./types.js").Client} Client */
/** @typedef {import("./types.js").Day} Day */
/** @typedef {import("./types.js").Ns} Ns */
/**
 * Problème de stockage signalé aux écrans : `write` (écriture refusée, retentée), `unavailable` (stockage refusé :
 * l'espace tourne en mémoire), `conflict` (une annulation n'a pas pu être gardée face à un autre onglet).
 * @typedef {{ kind: 'write'|'unavailable'|'conflict', ns: Ns, error?: unknown }} StoreError
 */
/** Repère de `store.mark()` : le numéro de changement, le chargement et le monde de cet instant. @typedef {{ seq: number, gen: number, rebases: number, world: World|null }} StoreMark */

const HISTORY_MAX = 60;
/**
 * Écriture groupée : au plus tard SAVE_MS après le premier changement en attente. Court, pour qu'un geste suivi d'un
 * rechargement ou d'une fermeture (l'écriture lancée à `pagehide` n'aboutit pas toujours) ne se perde pas.
 */
const SAVE_MS = 50;
/** @type {World|null} */
let world = null;
/** @type {Ns} */
let ns = "demo";
/**
 * Historique des changements : chaque entrée garde l'état d'avant, celui d'après et la fonction pure qui l'a produit.
 * Annuler un changement qui n'est plus le dernier rejoue les suivants (le direct de la démo continue de tourner
 * pendant que le coach annule). `undoable:false` = changement que le bouton « Annuler » général ne vise pas.
 * @type {{label: string, prev: World, next: World, fn: (w: World) => World, undoable: boolean, seq: number}[]}
 */
let history = [];
/** @type {Set<(w: World) => void>} */
const subs = new Set();
/** @type {any} */
let timer = null;
/** Le minuteur en cours est celui de l'écriture groupée (et pas un nouvel essai après un échec). */
let saving = false;
let dirty = false;
/** Révision rangée sur laquelle repose le monde en mémoire (idb.js). */
let rev = 0;
/** Numéro du dernier changement ; du dernier écrit ; de celui que l'écriture en cours emporte. */
let seq = 0, savedSeq = 0, writingSeq = 0;
/** Changements pas encore écrits, dans l'ordre : rejoués sur la version d'un autre onglet s'il a écrit entre-temps. */
/** @type {{seq: number, label: string, fn: (w: World) => World}[]} */
let pending = [];
/** Numéro de la dernière annulation d'un changement déjà écrit : celle-là ne se rejoue pas sur une autre version. */
let opaqueAt = 0;
/** Reprises sur la version d'un autre onglet (`rebase`) : un repère (`mark`) pris avant ne décrit plus ce qui est rangé. */
let rebases = 0;
/** Cet onglet tient l'espace `ns` (chargé, en chargement ou en création). */
let held = false;
/** Stockage refusé pour cet espace : il tourne en mémoire, rien n'est écrit (ni écrasé). */
let memoryOnly = false;
/** Un autre onglet a pris la main sur l'espace : celui-ci n'écrit plus et suit ses écritures. */
let passive = false;
/** Écritures à la file, une à la fois. @type {Promise<void>} */
let chain = Promise.resolve();
/** Échecs d'écriture d'affilée (délai du prochain essai). */
let failures = 0;
/** Plus haute révision annoncée par un autre onglet ; `stale` : à relire au retour dans l'onglet. */
let seenRev = 0, stale = false;
/** Numéro du dernier chargement (un chargement remplacé par un autre ne fait plus rien). */
let loads = 0;
/** @type {Set<(e: StoreError) => void>} */
const errorSubs = new Set();
/** @type {Set<() => void>} */
const tabSubs = new Set();

/** Un espace où quelqu'un range sa vraie vie (pas la démo, qui se refait à volonté). @param {Ns} n */
const isReal = n => n === "solo" || n === "pro" || n === "suivi";
/** Monde vide et valide. @param {Ns} n @returns {World} */
export function emptyWorld(n) {
  return { v: 1, ns: n, createdAt: Date.now(), coach: null, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
}
/**
 * Répare une forme abîmée sans jamais tout jeter : chaque champ invalide reprend sa valeur vide.
 * @param {any} w @param {Ns} n @returns {World}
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

/** Change à chaque monde installé : une écriture ou une lecture lancée avant ne touche plus à rien. */
let gen = 0;
/** Chargement en cours (un second appel pour le même espace attend le premier). @type {{n: string, p: Promise<boolean>}|null} */
let inflight = null;

export const store = {
  get ns() { return ns; },
  /** @returns {World} */
  get() { if (!world) throw new Error("monde non chargé"); return world; },
  has() { return !!world; },
  /** Un autre onglet écrit cet espace : celui-ci le suit en lecture seule (`reclaim` lui rend la main). */
  get passive() { return passive && held; },
  /** Stockage refusé (navigation privée…) : l'espace tourne en mémoire, rien n'est gardé à la fermeture. */
  get memoryOnly() { return memoryOnly; },
  /**
   * Charge un espace. Renvoie false s'il n'existe pas encore (ou si le stockage est refusé : il tournera en mémoire).
   * Une lecture en échec REJETTE : ce n'est jamais « pas de données », et rien n'est écrit.
   * @param {Ns} n @returns {Promise<boolean>}
   */
  load(n) {
    if (inflight && inflight.n === n) return inflight.p;
    const p = loadNow(n).finally(() => { if (inflight && inflight.p === p) inflight = null; });
    inflight = { n, p };
    return p;
  },
  /**
   * Installe un monde neuf (démo générée, espace créé ou restauré) à la place de celui qui est rangé.
   * Vrais espaces (solo, coach, suivi) : rejette si l'écriture échoue, sans rien changer (l'accueil et la restauration le disent).
   * Démo : installée tout de suite ; si l'écriture échoue, elle tourne en mémoire, c'est signalé et retenté.
   * Venant de l'autre espace avec des changements qui n'ont pas pu être écrits : rejette `UnsavedChanges` (`settle`).
   * @param {World} w
   */
  async init(w) {
    const n = w.ns;
    const fresh = repair(w, n);
    await settle(ns !== n);
    loads++; inflight = null;
    const keepMemory = memoryOnly && ns === n;
    if (isReal(n)) {
      if (keepMemory) { const e = new Error("stockage refusé sur ce navigateur"); e.name = "StorageUnavailable"; throw e; }
      const run = chain.then(() => idbWriteWorld(n, fresh));
      chain = run.then(() => {}, () => {});
      let res;
      try { res = await run; } catch (e) { logError("idb-save", e); throw e; }
      install(n, fresh, res.rev);
      held = true; memoryOnly = false;
      claim(); post({ t: "wrote", ns: n, rev: res.rev });
      askPersist(); emit();
      return;
    }
    install(n, fresh, 0);
    held = true; memoryOnly = keepMemory; dirty = !keepMemory;
    claim(); emit();
    if (keepMemory) return;
    const g = gen, upto = seq;
    const run = chain.then(() => idbWriteWorld(n, fresh));
    chain = run.then(() => {}, () => {});
    try {
      const res = await run;
      if (g === gen) { saved(fresh, upto, res.rev); post({ t: "wrote", ns: n, rev: res.rev }); }
    } catch (e) { if (g === gen) failed(e); }
  },
  /**
   * Applique un changement pur. Renvoie le nouveau monde (jeton pour `revert`), ou null si rien n'a changé
   * (ou si un autre onglet a la main sur l'espace).
   * @param {string} label @param {(w: World) => World} fn @param {{undoable?: boolean}} [opts] @returns {World|null}
   */
  update(label, fn, opts = {}) {
    if (!world || passive) return null;
    const prev = world;
    let next;
    try { next = fn(prev); } catch (e) { logError(`update:${label}`, e); return null; } // une commande fautive ne casse rien
    if (!next || next === prev) return null;
    world = next;
    const s = ++seq;
    pending.push({ seq: s, label, fn });
    history.push({ label, prev, next, fn, undoable: opts.undoable !== false, seq: s });
    if (history.length > HISTORY_MAX) history.shift();
    if (opts.undoable !== false) askPersist();
    schedule(); emit();
    return next;
  },
  canUndo: () => !passive && history.some(h => h.undoable),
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
  /**
   * Repère de l'état présent, pour `rollback` : l'aperçu « Ce que reçoit Nadia » s'ouvre sur un repère et y revient à
   * la fermeture, pour que rien de ce qu'on y essaie ne reste.
   * @returns {StoreMark}
   */
  mark() { return { seq, gen, rebases, world }; },
  /**
   * Retire tous les changements faits depuis le repère, annulables ou non, comme s'ils n'avaient pas eu lieu (déjà
   * écrits : le monde du repère est réécrit). Les mises à jour automatiques (direct de la démo, jour qui change)
   * repartent du repère à leur passage suivant. false si c'est impossible (un autre onglet a la main, espace rechargé
   * ou repris sur la version d'un autre onglet depuis le repère) : rien n'est changé.
   * @param {StoreMark} m @returns {boolean}
   */
  rollback(m) {
    if (!m || !m.world || !world || passive || m.gen !== gen || m.rebases !== rebases || m.seq > seq) return false;
    if (world === m.world) return true;
    const written = Math.max(savedSeq, writingSeq) > m.seq;
    history = history.filter(h => h.seq <= m.seq);
    pending = pending.filter(p => p.seq <= m.seq);
    if (written) opaqueAt = ++seq;
    world = m.world; schedule(); emit();
    return true;
  },
  /** @param {(w: World) => void} fn */
  subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  /**
   * Avant de passer à l'espace `n` (lien d'invitation…) : écrit ce qui attend dans l'espace ouvert, et rejette
   * `UnsavedChanges` si ça ne part pas, sans rien toucher (voir `settle`). @param {Ns} n @returns {Promise<void>}
   */
  leaveFor(n) { return settle(ns !== n); },
  /** Écrit maintenant ce qui attend. Ne rejette jamais : un échec est signalé (`onError`) et retenté. @returns {Promise<void>} */
  flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    saving = false;
    chain = chain.then(write, write);
    return chain;
  },
  /**
   * Efface un espace (sans argument : les deux) : son monde et ses fichiers (notes vocales, photos).
   * Rejette si l'effacement n'a pas pu se faire : cet espace reste alors tel quel, ouvert s'il l'était (ses fichiers
   * aussi), pour que l'écran puisse le dire au lieu de faire croire que tout est effacé. @param {Ns} [n]
   */
  async wipe(n) {
    /** @type {Ns[]} */
    const list = n ? [n] : ["demo", "solo"];
    /** @type {unknown} */
    let err = null;
    for (const k of list) {
      const mine = k === ns, kept = mine ? world : null, keptRev = rev, waiting = mine && unsaved(), wasHeld = held;
      if (mine) { loads++; inflight = null; install(k, null, rev); held = false; }
      try {
        const res = await idbWriteWorld(k, undefined);
        if (k === ns) rev = res.rev;
        post({ t: "wrote", ns: k, rev: res.rev });
      } catch (e) {
        logError("idb-del", e);
        if (!isUnavailable(e)) {
          err = e;
          // Rien n'a été effacé : l'espace ouvert revient tel qu'il était (rien d'autre ne s'est installé entre-temps).
          if (mine && kept && ns === k && !world) {
            install(k, kept, keptRev); held = wasHeld;
            if (waiting) schedule();
            emit();
          }
          continue;
        }
      }
      await clearBlobs(k);
    }
    if (err) throw err;
  },
  /**
   * Prévient d'un problème de stockage (un seul avertissement par série d'échecs). Renvoie de quoi se désabonner.
   * @param {(e: StoreError) => void} fn @returns {() => void}
   */
  onError(fn) { errorSubs.add(fn); return () => { errorSubs.delete(fn); }; },
  /** Prévient quand cet onglet passe en lecture seule ou reprend la main (`passive`). @param {() => void} fn @returns {() => void} */
  onTabs(fn) { tabSubs.add(fn); return () => { tabSubs.delete(fn); }; },
  /**
   * « Utiliser ici » : cet onglet reprend la main sur l'espace. Il relit d'abord la version rangée par l'autre onglet,
   * puis rend la main à l'écran : on ne voit (ni ne modifie) jamais une version dépassée.
   */
  async reclaim() {
    if (!held) return;
    if (passive) claim(); // l'autre onglet s'arrête et range ses derniers changements
    await chain;
    await refresh(true);
    if (passive) takeBack();
  },
  /**
   * Range un monde dans un espace qui n'est pas ouvert ici (l'espace solo, préparé pendant un suivi) et prévient les autres onglets.
   * `expect` : la version qu'on vient de lire ; false si un autre onglet a écrit depuis : rien n'est rangé. Rejette si l'écriture échoue.
   * @param {Ns} n @param {World} w @param {number} expect @returns {Promise<boolean>}
   */
  async put(n, w, expect) {
    if (held && n === ns) throw new Error("cet espace est ouvert ici");
    const res = await idbWriteWorld(n, repair(w, n), { expect });
    if (res.ok) post({ t: "wrote", ns: n, rev: res.rev });
    return res.ok;
  },
  /** Relit le monde rangé s'il a changé depuis notre lecture (autre onglet). Renvoie true s'il a changé. */
  refresh() { return refresh(false); },
  /**
   * Écrit ce qui attend, et dit si TOUT est rangé sur l'appareil. La liaison (src/sync) n'avance son repère qu'après : un appareil qui
   * s'éteint entre les deux relit, il ne perd rien. Stockage refusé (l'espace tourne en mémoire) : rien de plus à garder, true.
   * @returns {Promise<boolean>}
   */
  async persisted() {
    for (let i = 0; i < 3; i++) {
      await store.flush();
      if (!world || passive) return false;
      if (memoryOnly || !unsaved()) return true;
    }
    return false;
  },
};

/** @param {Ns} n @returns {Promise<boolean>} */
async function loadNow(n) {
  await settle(true); // l'espace d'avant d'abord : écrit, sinon rien n'est remplacé
  const my = ++loads;
  install(n, null, 0);
  held = true; memoryOnly = false;
  claim();
  let r;
  try { r = await idbReadWorld(n); } catch (e) {
    logError("idb-load", e);
    if (my !== loads) throw superseded();
    if (isUnavailable(e)) { memoryOnly = true; report("unavailable", e); return false; } // rien de rangé ni d'écrit : la démo tourne en mémoire
    held = false;
    throw e; // jamais « pas de données » : l'écran propose « Réessayer »
  }
  if (my !== loads) throw superseded();
  rev = r.rev;
  if (r.world) { world = repair(r.world, n); emit(); }
  if (seenRev > rev) behind(seenRev); // un autre onglet a écrit pendant la lecture
  return !!world;
}
const superseded = () => new DOMException("chargement remplacé par un autre", "AbortError");

/**
 * Avant de remplacer le monde ouvert : tout ce qui attend est écrit (deux essais : un changement arrivé pendant la
 * première écriture part avec la seconde). `keep` (on quitte cet espace, ou on le relit) : si l'écriture ne passe pas
 * (stockage plein, refus), rejet `UnsavedChanges` et rien n'est remplacé ni perdu ; l'écran le dit et propose de
 * réessayer. Sans `keep` (même espace remplacé exprès : démo du jour, restauration) ou en mémoire seulement (stockage
 * refusé, déjà signalé) : rien de plus à garder.
 * @param {boolean} keep @returns {Promise<void>}
 */
async function settle(keep) {
  for (let i = 0; i < 2; i++) {
    await store.flush();
    if (!keep || !world || memoryOnly || !unsaved()) return;
  }
  const e = new Error("des changements de l'espace ouvert n'ont pas pu être enregistrés");
  e.name = "UnsavedChanges";
  throw e;
}

/** Installe l'état d'un espace (monde ou null) ; tout ce qui concernait le précédent est oublié. */
/** @param {Ns} n @param {World|null} w @param {number} r */
function install(n, w, r) {
  if (timer) { clearTimeout(timer); timer = null; }
  gen++;
  ns = n; world = w; rev = r;
  history = []; pending = []; seq = 0; savedSeq = 0; writingSeq = 0; opaqueAt = 0;
  dirty = false; failures = 0; seenRev = 0; stale = false;
  const was = passive;
  passive = false;
  if (was) notifyTabs();
}
/** Quelque chose attend d'être écrit. */
const unsaved = () => dirty || pending.length > 0 || opaqueAt > savedSeq;

/** Retire l'entrée i de l'historique en rejouant les suivantes sur l'état d'avant. @param {number} i */
function revertAt(i) {
  const e = history[i];
  if (!e || passive) return false;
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
  // Le changement annulé sort de la file d'écriture. S'il était déjà écrit, l'annulation n'est pas un changement
  // rejouable : si un autre onglet a écrit entre-temps, elle ne pourra pas être gardée (c'est signalé).
  pending = pending.filter(p => p.seq !== e.seq);
  if (e.seq <= Math.max(savedSeq, writingSeq)) opaqueAt = ++seq;
  world = w; schedule(); emit();
  return true;
}
function schedule() {
  dirty = true;
  if (memoryOnly || passive) return;
  // Déjà prévue : une suite de changements rapprochés (direct ×4, saisie) ne repousse pas l'écriture sans fin.
  if (timer && saving) return;
  if (timer) clearTimeout(timer); // un nouvel essai lointain (après échec) laisse la place à une écriture rapide
  saving = true;
  timer = setTimeout(() => { timer = null; saving = false; store.flush(); }, SAVE_MS);
}
/** Nouvel essai après un échec : 2 s, 4 s, 8 s… puis toutes les minutes. */
function retryLater() {
  if (timer || memoryOnly) return;
  const ms = Math.min(60000, 2000 * 2 ** Math.min(5, Math.max(0, failures - 1)));
  saving = false;
  timer = setTimeout(() => { timer = null; store.flush(); }, ms);
}
/** Une écriture (à la file, voir `flush`) : vérifie la révision, rejoue nos changements si un autre onglet a écrit. */
async function write() {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (!dirty || !world || memoryOnly) return;
    const g = gen, n = ns, w = world, upto = seq, base = rev;
    writingSeq = upto;
    /** @type {{ ok: boolean, rev: number }} */
    let res;
    try { res = await idbWriteWorld(n, w, { expect: base }); } catch (e) {
      if (g === gen) { writingSeq = savedSeq; failed(e); }
      return;
    }
    if (g !== gen) return;
    if (res.ok) { saved(w, upto, res.rev); post({ t: "wrote", ns: n, rev: res.rev }); return; }
    writingSeq = savedSeq;
    if (!(await rebase(g))) return;
  }
  failures++; retryLater(); // conflits en série : on laisse passer l'autre onglet, et on réessaie
}
/** @param {World} w monde écrit @param {number} upto dernier changement qu'il contient @param {number} r révision */
function saved(w, upto, r) {
  rev = r;
  savedSeq = Math.max(savedSeq, upto); writingSeq = savedSeq;
  pending = pending.filter(p => p.seq > upto);
  dirty = world !== w; // des changements sont arrivés pendant l'écriture
  failures = 0;
  if (dirty) schedule();
}
/** @param {unknown} e */
function failed(e) {
  dirty = true;
  logError(isUnavailable(e) ? "idb-refus" : "idb-save", e);
  if (isUnavailable(e)) { memoryOnly = true; report("unavailable", e); return; }
  failures++;
  report("write", e);
  retryLater();
}
/**
 * Un autre onglet a écrit depuis notre lecture : on prend sa version et on rejoue dessus nos changements pas encore
 * écrits. Monde remplacé là-bas (démo régénérée, restauration) : on prend le sien tel quel.
 * @param {number} g @returns {Promise<boolean>} true : il reste à écrire
 */
async function rebase(g) {
  let r;
  try { r = await idbReadWorld(ns); } catch (e) { if (g === gen) failed(e); return false; }
  if (g !== gen) return false;
  rev = r.rev; history = []; rebases++; // l'historique portait sur l'ancienne version : on n'annule plus au travers
  if (!r.world) { gone(); return false; }
  const theirs = repair(r.world, ns);
  if (world && theirs.createdAt !== world.createdAt) {
    pending = []; savedSeq = seq; writingSeq = seq; opaqueAt = 0; dirty = false;
    world = theirs; emit();
    return false;
  }
  let w = theirs;
  for (const p of pending) {
    try { const x = p.fn(w); if (x) w = x; } catch (e) { logError(`rejeu:${p.label}`, e); }
  }
  const undoLost = opaqueAt > savedSeq;
  opaqueAt = 0;
  world = w; dirty = pending.length > 0;
  emit();
  if (undoLost) report("conflict");
  return dirty;
}
/** Le monde a été effacé dans un autre onglet : on repart de l'écran d'entrée de l'espace. */
function gone() {
  install(ns, null, rev);
  held = false;
  notifyTabs();
  if (inBrowser) location.reload();
}
/**
 * Relit la version rangée si elle a changé (autre onglet) et la prend si rien n'attend ici ; sinon écrit (nos
 * changements sont alors rejoués sur sa version). `force` : relit le monde sans regarder d'abord la révision.
 * @param {boolean} force @returns {Promise<boolean>}
 */
async function refresh(force) {
  if (!held || memoryOnly) return false;
  const g = gen;
  try {
    if (!force && world) { const r0 = await idbReadRev(ns); if (g !== gen || r0 <= rev) return false; }
    if (unsaved()) { await store.flush(); return true; }
    const r = await idbReadWorld(ns);
    if (g !== gen || unsaved()) return false;
    if (world && r.rev <= rev) return false;
    rev = r.rev;
    if (!r.world) { if (world) gone(); return false; }
    // La version d'un autre onglet remplace la nôtre : un repère pris avant (aperçu « Ce que reçoit… ») ne la décrit plus,
    // `rollback` le refusera au lieu d'écraser ce que l'autre onglet a écrit.
    world = repair(r.world, ns); history = []; stale = false; rebases++;
    emit();
    return true;
  } catch (e) { logError("idb-relecture", e); return false; }
}
/** @type {any} */
let mirrorTimer = null;
/** Un autre onglet a écrit la révision `r`. @param {number} r */
function behind(r) {
  seenRev = Math.max(seenRev, r);
  if (!held || memoryOnly || r <= rev) return;
  if (unsaved()) { if (timer) { clearTimeout(timer); timer = null; } store.flush(); return; } // rejoués sur sa version
  if (!isVisible()) { stale = true; return; } // relu au retour dans l'onglet
  if (!mirrorTimer) mirrorTimer = setTimeout(() => { mirrorTimer = null; refresh(false); }, 250);
}
function emit() { if (world) for (const f of [...subs]) { try { f(world); } catch (e) { logError("subscriber", e); } } }
/** @type {Set<() => void>} */
const drawSubs = new Set();
/** Les écrans qui lisent le monde se redessinent, sans qu'il ait changé : la liaison vient de perdre ou de retrouver le réseau. */
export const redraw = () => { for (const f of [...drawSubs]) { try { f(); } catch (e) { logError("redessin", e); } } };

/* ---------- Plusieurs onglets ---------- */
const inBrowser = typeof window !== "undefined" && typeof document !== "undefined";
const isVisible = () => !inBrowser || document.visibilityState !== "hidden";
const TAB = Math.random().toString(36).slice(2, 10);
/** Repli sans BroadcastChannel : messages par l'événement `storage`. */
const TABS_KEY = `${LS_PREFIX}tabs`;
/** @type {BroadcastChannel|null} */
let channel = null;
/** Moment de notre dernière prise de main. */
let claimAt = 0;
/** @param {Record<string, any>} m */
function post(m) {
  if (!inBrowser) return;
  const msg = { ...m, tab: TAB };
  if (channel) { try { channel.postMessage(msg); } catch { /* canal fermé */ } return; }
  try { localStorage.setItem(TABS_KEY, JSON.stringify({ ...msg, k: Math.random() })); } catch { /* stockage local refusé */ }
}
/** Cet onglet prend la main sur l'espace : les autres passent en lecture seule. */
function claim() {
  claimAt = Date.now();
  post({ t: "claim", ns, at: claimAt, vis: isVisible() });
}
function takeBack() { passive = false; claim(); notifyTabs(); }
function goPassive() {
  passive = true;
  if (timer) { clearTimeout(timer); timer = null; }
  notifyTabs();
  store.flush(); // nos derniers changements partent avant (et se rejouent sur sa version si besoin)
}
function notifyTabs() { for (const f of [...tabSubs]) { try { f(); } catch (e) { logError("onglets", e); } } }
/** @param {any} m */
function onMessage(m) {
  if (!m || typeof m !== "object" || m.tab === TAB || m.ns !== ns || !held) return;
  if (m.t === "claim" && typeof m.at === "number") {
    if (passive) return;
    if (claimAt > m.at || (claimAt === m.at && TAB > String(m.tab))) return; // notre prise de main est la plus récente
    if (!m.vis && isVisible()) { claim(); return; } // un onglet en arrière-plan ne prend pas la main sur celui qu'on regarde
    goPassive();
  } else if (m.t === "wrote" && typeof m.rev === "number") {
    behind(m.rev);
  }
}
/** Retour dans l'onglet (visible, focus, page restaurée, navigation) : il reprend la main s'il l'avait perdue. */
function onReturn() {
  if (!held) return;
  if (passive) { store.reclaim(); return; }
  refresh(false);
}
if (inBrowser) {
  try {
    if (typeof BroadcastChannel === "function") { channel = new BroadcastChannel("elan1-store"); channel.onmessage = e => onMessage(e.data); }
  } catch { channel = null; }
  if (!channel) addEventListener("storage", e => { if (e.key === TABS_KEY && e.newValue) { try { onMessage(JSON.parse(e.newValue)); } catch { /* illisible */ } } });
  addEventListener("pagehide", () => { store.flush(); });
  addEventListener("pageshow", e => { if (/** @type {PageTransitionEvent} */ (e).persisted) onReturn(); });
  addEventListener("focus", () => { if (passive || stale) onReturn(); });
  // Une navigation (barre d'adresse, retour) dans un onglet passif vient de la personne : il reprend la main.
  addEventListener("hashchange", () => { if (passive && isVisible()) onReturn(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") store.flush(); else onReturn(); });
}

/* ---------- Avertissements et stockage persistant ---------- */
let warnedAt = 0, warnedUnavailable = false;
/** @param {StoreError['kind']} kind @param {unknown} [error] */
function report(kind, error) {
  const now = Date.now();
  if (kind === "write" && failures > 1 && now - warnedAt < 120000) return; // un avertissement par série d'échecs
  if (kind === "unavailable") { if (warnedUnavailable) return; warnedUnavailable = true; }
  warnedAt = now;
  /** @type {StoreError} */
  const ev = { kind, ns, error };
  for (const f of [...errorSubs]) { try { f(ev); } catch (e) { console.error(e); } }
}
const PERSIST_KEY = `${LS_PREFIX}persist-at`;
let persistAsked = false;
/**
 * Demande que le navigateur garde les données d'un vrai espace (Safari efface sinon après 7 jours sans visite) :
 * à la création et au premier vrai geste de la session, au plus une fois tous les 30 jours (Firefox pose la question).
 */
function askPersist() {
  if (persistAsked || !isReal(ns) || memoryOnly) return;
  persistAsked = true;
  try {
    const last = Number(localStorage.getItem(PERSIST_KEY) || 0);
    if (Date.now() - last < 30 * 86400000) return;
    localStorage.setItem(PERSIST_KEY, String(Date.now()));
  } catch { return; }
  persist();
}

/** Entrées gardées dans le journal local. */
const LOG_MAX = 200;
/** Dernière écriture de chaque erreur (où + message). @type {Map<string, number>} */
const logged = new Map();
let logWrites = 0;
/**
 * Journal local des erreurs (jamais envoyé). Une même erreur s'écrit au plus une fois par minute (le direct de la démo
 * tourne toutes les 500 ms) et le journal ne garde que les LOG_MAX dernières entrées.
 * @param {string} where @param {unknown} e
 */
export function logError(where, e) {
  try {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error(`[${where}]`, e);
    const now = Date.now(), k = `${where}|${msg}`;
    const last = logged.get(k);
    if (last !== undefined && now - last < 60000) return;
    if (logged.size >= 100) logged.clear();
    logged.set(k, now);
    const key = `${now}-${Math.random().toString(36).slice(2, 6)}`;
    idbSet("log", key, { at: now, where, msg: msg.slice(0, 500) })
      .then(() => { if (logWrites++ % 25 === 0) return idbTrim("log", LOG_MAX); })
      .catch(() => {});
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
/** Efface un échange avec l'assistant, ou tous (sans `id`). @param {World} w @param {string} clientId @param {string} [id] */
export function dropAssistant(w, clientId, id) {
  const all = w.assistant || {}, list = all[clientId] || [], kept = id ? list.filter(t => t.id !== id) : [];
  return kept.length === list.length ? w : { ...w, assistant: { ...all, [clientId]: kept } };
}
/** @param {World} w @param {Partial<import("./types.js").Coach>} patch */
export const setCoach = (w, patch) => ({ ...w, coach: w.coach ? { ...w.coach, ...patch } : w.coach });

/* ---------- Fichiers (notes vocales, photos), par espace ---------- */
/** @param {Blob} blob @returns {Promise<string>} */
export async function putBlob(blob) { const id = uid("b"); await idbSet("blobs", `${ns}:${id}`, blob); return id; }
/** Où chercher un fichier écrit sur un autre téléphone (src/sync/live.js) ; il se range ici en arrivant. @type {((id: string) => Promise<Blob|undefined>)|null} */
let farBlobs = null;
/** @param {typeof farBlobs} fn */
export const setBlobSource = fn => { farBlobs = fn; };
/** Un autre téléphone peut encore apporter un fichier absent d'ici (vrais comptes reliés). */
export const hasFar = () => !!farBlobs;
/** Le fichier d'une note vocale, d'une photo. Pas ici : demandé à l'autre téléphone (rejette sans réseau). @param {string} id @returns {Promise<Blob|undefined>} */
export async function getBlob(id) {
  const here = /** @type {Blob|undefined} */ (await idbGet("blobs", `${ns}:${id}`));
  if (!here && ns === "demo" && id.startsWith("plat:")) return demoPlate(id.slice(5)).catch(() => undefined);
  return here || !farBlobs ? here : farBlobs(id);
}
/** Une photo de repas de la démo : livrée avec l'app, pas rangée sur le téléphone. @param {string} name */
const demoPlate = async name => { const r = await fetch(new URL(`../demo/plats/${name.replace(/[^a-z]/g, "")}.jpg`, import.meta.url)); return r.ok ? r.blob() : undefined; };
/** Efface un fichier que plus rien ne cite (message retiré). @param {string} id @param {string} [n] l'espace @returns {Promise<void>} */
export async function dropBlob(id, n = ns) { try { await idbDel("blobs", `${n}:${id}`); } catch (e) { logError("idb-blobs", e); } }
/** Le fichier d'un message ou d'un repas retiré (photo, note vocale) : effacé une fois « Annuler » passé, si plus rien ne le cite. @param {string|undefined} id */
export function forgetBlob(id) {
  if (!id) return;
  const n = ns, t = setTimeout(() => {
    if (ns !== n || !world || world.messages.some(m => m.blobId === id) || world.checkins.some(k => k.reply && k.reply.blobId === id) || Object.values(world.days).some(l => Object.values(l || {}).some(d => (d.meals || []).some(m => m && m.blobId === id)))) return;
    void dropBlob(id, n);
  }, 15000);
  if (typeof t === "object" && t && "unref" in t) /** @type {any} */ (t).unref(); // hors navigateur (tests) : n'empêche pas de finir
}
/** Supprime tous les fichiers d'un espace (monde recréé ou effacé). @param {Ns} n */
export async function clearBlobs(n) {
  try {
    const keys = /** @type {unknown[]} */ ((await idbKeys("blobs")) || []);
    await Promise.all(keys.filter(k => typeof k === "string" && k.startsWith(`${n}:`)).map(k => idbDel("blobs", /** @type {string} */ (k))));
  } catch (e) { logError("idb-blobs", e); }
}

/* ---------- Hooks ---------- */
/**
 * Le monde courant ; re-rend à chaque changement. Un changement arrivé entre le rendu et l'abonnement (la mise à jour
 * du monde au chargement passe avant l'abonnement d'un écran qui vient de s'ouvrir) re-rend aussi : sinon l'écran
 * garderait des chiffres d'avant jusqu'au changement suivant.
 * @returns {World}
 */
export function useWorld() {
  const [, force] = useReducer(x => x + 1, 0);
  const w = store.get();
  const drawn = useRef(w);
  drawn.current = w;
  useEffect(() => {
    const again = () => force(0), off = store.subscribe(again);
    drawSubs.add(again);
    if (store.get() !== drawn.current) force(0);
    return () => { off(); drawSubs.delete(again); };
  }, []);
  return w;
}
/** Horloge qui avance (re-rend toutes les `ms`). @param {number} [ms] */
export function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
