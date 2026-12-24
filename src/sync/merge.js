// @ts-check
/**
 * Fusion de deux versions d'un même enregistrement, et rustines. Pur.
 *
 * - `merge3(base, mienne, leur)` : ce que chacun a changé depuis la dernière version commune est gardé. Objets : champ par
 *   champ. Listes d'éléments nommés (séries, repas, douleurs, blocs…) : élément par élément. Le même champ changé des deux côtés :
 *   le mien (il part ensuite au serveur, qui le donne à l'autre : tout le monde finit pareil), sauf ce qui ne va que dans un
 *   sens (« lu », « faite », « validé »).
 * - `patch(entier, de, vers)` : applique à l'objet entier de ce téléphone la différence entre deux versions PARTAGÉES, sans
 *   toucher à ce qui n'est pas partagé (un poids gardé privé, une note du coach).
 */

/** @param {any} v @returns {v is Record<string, any>} */
export const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/** Même contenu ? Un champ absent et un champ `undefined` se valent (JSON n'écrit pas le second). @param {any} a @param {any} b @returns {boolean} */
export function eq(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!eq(a[i] === undefined ? null : a[i], b[i] === undefined ? null : b[i])) return false;
    return true;
  }
  if (!isObj(a) || !isObj(b)) return Number.isNaN(a) && Number.isNaN(b);
  for (const k in a) if (a[k] !== undefined && !eq(a[k], b[k])) return false;
  for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false;
  return true;
}

/** Nom d'un élément dans sa liste, ou undefined. @param {any} x @returns {string|undefined} */
function nameOf(x) {
  if (!isObj(x)) return undefined;
  if (typeof x.id === "string") return x.id;
  if (typeof x.itemId === "string") return x.set !== undefined ? `${x.itemId}#${x.set}` : `${x.itemId}>${x.to ?? ""}`;
  if (typeof x.programId === "string" && typeof x.from === "string") return `${x.programId}@${x.from}`;
  if (typeof x.zone === "string") return `z:${x.zone}`;
  if (typeof x.kind === "string" && typeof x.date === "string") return `k:${x.kind}@${x.date}`;
  if (typeof x.exerciseId === "string" && x.sets === undefined) return `e:${x.exerciseId}`;
  if (x.from !== undefined && x.to !== undefined) return `f:${x.from}`;
  if (x.to !== undefined) return `t:${x.to}`;
  return undefined;
}
/** Liste rangée par nom ; null si un élément n'en a pas, ou si deux ont le même. @param {any} list @returns {Map<string, any>|null} */
function named(list) {
  if (!Array.isArray(list)) return null;
  /** @type {Map<string, any>} */
  const m = new Map();
  for (const x of list) { const n = nameOf(x); if (n === undefined || m.has(n)) return null; m.set(n, x); }
  return m;
}
/** @param {any} l */
const words = l => Array.isArray(l) && l.every(x => typeof x === "string") && new Set(l).size === l.length;

/** Rang d'un état qui ne recule pas : changé des deux côtés, le plus avancé gagne. @type {Record<string, number>} */
const RANK = { en_cours: 0, abandonnee: 1, faite: 2, a_valider: 0, archive: 1, valide: 2, proposee: 0, annulee: 1, refusee: 1, approuvee: 1, appliquee: 1 };

/** Un même champ simple changé des deux côtés. @param {string} key @param {any} mine @param {any} theirs */
function settle(key, mine, theirs) {
  if (key === "seenAt" && typeof mine === "number" && typeof theirs === "number") return Math.min(mine, theirs);
  if (key === "status" && typeof mine === "string" && typeof theirs === "string") { const a = RANK[mine], b = RANK[theirs]; if (a !== undefined && b !== undefined && b > a) return theirs; }
  if (key === "lastCoachView" || key === "at" || key === "autoAt") return typeof mine === "number" && typeof theirs === "number" ? Math.max(mine, theirs) : mine;
  return mine === undefined ? theirs : mine;
}

/**
 * @param {any} base dernière version commune (undefined : aucune) @param {any} mine @param {any} theirs @param {string} [key] nom du champ
 * @returns {any} undefined : effacé
 */
export function merge3(base, mine, theirs, key = "") {
  if (eq(mine, theirs)) return theirs;
  if (eq(base, mine)) return theirs;
  if (eq(base, theirs)) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {};
    /** @type {Record<string, any>} */
    const out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge3(b[k], mine[k], theirs[k], k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) return mergeLists(Array.isArray(base) ? base : [], mine, theirs);
  // Effacé d'un côté, changé de l'autre : ce qui a été changé reste.
  if (mine === undefined) return theirs;
  if (theirs === undefined) return mine;
  return settle(key, mine, theirs);
}

/** @param {any[]} base @param {any[]} mine @param {any[]} theirs @returns {any[]} */
function mergeLists(base, mine, theirs) {
  if (words(mine) && words(theirs) && words(base)) {
    const b = new Set(base), t = new Set(theirs), m = new Set(mine);
    return [...theirs.filter(x => m.has(x) || !b.has(x)), ...mine.filter(x => !t.has(x) && !b.has(x))];
  }
  const b = named(base), m = named(mine), t = named(theirs);
  if (!b || !m || !t) return mine;
  /** @type {any[]} */
  const out = [];
  for (const [n, y] of t) {
    const v = m.has(n) ? merge3(b.get(n), m.get(n), y) : b.has(n) && eq(b.get(n), y) ? undefined : y; // retiré ici, et pas changé là-bas
    if (v !== undefined) out.push(v);
  }
  // Ajoutés ici (ou retirés là-bas mais changés ici) : à leur heure s'ils en ont une, sinon après celui qui les précède chez moi.
  let prev = "";
  for (const [n, x] of m) {
    if (!t.has(n) && !(b.has(n) && eq(b.get(n), x))) insertAfter(out, prev, x);
    prev = n;
  }
  return out;
}
/** Range `x` après l'élément `prev` (à défaut : à son heure, sinon à la fin). @param {any[]} list @param {string} prev @param {any} x */
function insertAfter(list, prev, x) {
  const i = prev ? list.findIndex(y => nameOf(y) === prev) : -1;
  if (i >= 0) { list.splice(i + 1, 0, x); return; }
  if (isObj(x) && typeof x.at === "number" && list.every(y => isObj(y) && typeof y.at === "number")) {
    const j = list.findIndex(y => y.at > x.at);
    if (j >= 0) { list.splice(j, 0, x); return; }
  } else if (!prev) { list.unshift(x); return; }
  list.push(x);
}

/**
 * L'objet entier de ce téléphone, après le passage de sa version partagée de `from` à `to`.
 * @param {any} full @param {any} from @param {any} to @returns {any} undefined : effacé
 */
export function patch(full, from, to) {
  if (eq(from, to)) return full;
  if (to === undefined || to === null) return to === null ? null : undefined;
  if (isObj(to) && isObj(full)) {
    const f = isObj(from) ? from : {};
    /** @type {Record<string, any>} */
    const out = { ...full };
    let hit = false;
    for (const k of new Set([...Object.keys(f), ...Object.keys(to)])) {
      if (eq(f[k], to[k])) continue;
      const v = patch(full[k], f[k], to[k]);
      if (v === full[k]) continue;
      hit = true;
      if (v === undefined) delete out[k]; else out[k] = v;
    }
    return hit ? out : full;
  }
  if (Array.isArray(to) && Array.isArray(full)) {
    const f = Array.isArray(from) ? from : [], a = named(full), b = named(f), c = named(to);
    if (a && b && c) {
      const out = [...c].map(([n, y]) => (a.has(n) ? patch(a.get(n), b.get(n), y) : y));
      // Gardés pour soi (jamais partagés) : à leur place, après celui qui les précède.
      let prev = "";
      for (const [n, x] of a) { if (!c.has(n) && !b.has(n)) insertAfter(out, prev, x); prev = n; }
      return eq(out, full) ? full : out;
    }
    if (words(full) && words(f) && words(to)) {
      const out = [...to, ...full.filter(x => !to.includes(x) && !f.includes(x))];
      return eq(out, full) ? full : out;
    }
  }
  return eq(full, to) ? full : to;
}

/**
 * Ce que l'objet entier a de plus que sa version partagée : ce qui reste privé. undefined : rien.
 * @param {any} full @param {any} shared @returns {any}
 */
export function extra(full, shared) {
  if (eq(full, shared)) return undefined;
  if (!isObj(full) || !isObj(shared)) return full;
  /** @type {Record<string, any>} */
  const out = {};
  for (const k in full) { if (full[k] === undefined) continue; const v = extra(full[k], shared[k]); if (v !== undefined) out[k] = v; }
  return Object.keys(out).length ? out : undefined;
}
/** Les deux réunis. @param {any} shared @param {any} priv @returns {any} */
export function overlay(shared, priv) {
  if (priv === undefined) return shared;
  if (!isObj(shared) || !isObj(priv)) return priv;
  /** @type {Record<string, any>} */
  const out = { ...shared };
  for (const k in priv) out[k] = overlay(shared[k], priv[k]);
  return out;
}
