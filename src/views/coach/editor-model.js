// @ts-check
/**
 * Brouillon d'un programme (éditeur et relecture d'import) : opérations pures et immuables.
 * - Les ids des séances, blocs et exercices existants ne changent JAMAIS (la progression des élèves s'y accroche) ;
 *   seuls les éléments ajoutés ou dupliqués reçoivent un id neuf (fabrique `mkId`, injectable pour les tests).
 * - Une opération sans effet renvoie le même objet (même référence) : les composants mémorisés ne se redessinent pas.
 * - Contrôles lisibles du brouillon (`reviewDraft`) et rapprochement avec les lignes d'origine d'un document importé
 *   (`sourceIndex`, `keepUnmapped`).
 */
import { uid } from "../../lib/ids.js";
import { plural } from "../../lib/format.js";
import { validateProgram, newSession, newBlock, newItem, itemsOf, sessionMinutes, videoUrlOf } from "../../domain/program.js";
import { getExercise, defaultPrescription, normText } from "../../domain/exercises.js";
import { doseFor, scheduleOf } from "../../engine/index.js";
import { weekday } from "../../lib/dates.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Session} Session */
/** @typedef {import("../../lib/types.js").Block} Block */
/** @typedef {import("../../lib/types.js").Item} Item */
/** @typedef {Block["type"]} BlockType */
/** @typedef {(prefix: string) => string} MkId */
/** @typedef {{ session: Session, block?: Block, item?: Item, s: number, b: number, i: number }} Path */
/** @typedef {{ id: string, level: 'warn'|'error', sessionId?: string, blockId?: string, itemId?: string, text: string }} Issue */

/** @type {MkId} */
const defaultMkId = prefix => uid(prefix);

/* ================= Petits outils ================= */

/** Copie profonde (données JSON). @template T @param {T} v @returns {T} */
const deep = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/**
 * Applique un patch ; une valeur vide (undefined, null, "", NaN) retire la clé. Même objet si rien ne change.
 * @template T @param {T} obj @param {Record<string, any>} patch @returns {T}
 */
export function patchOf(obj, patch) {
  /** @type {any} */
  const out = { ...obj };
  let changed = false;
  for (const [k, v] of Object.entries(patch || {})) {
    const empty = v === undefined || v === null || v === "" || (typeof v === "number" && !Number.isFinite(v));
    if (empty) {
      if (k in out) { delete out[k]; changed = true; }
    } else if (out[k] !== v) {
      out[k] = v; changed = true;
    }
  }
  return changed ? out : obj;
}

/** map qui renvoie le même tableau si rien ne change. @template T @param {T[]} arr @param {(x: T, i: number) => T} fn @returns {T[]} */
function mapSame(arr, fn) {
  /** @type {T[]|null} */
  let out = null;
  for (let i = 0; i < arr.length; i++) {
    const n = fn(arr[i], i);
    if (n !== arr[i]) { if (!out) out = arr.slice(); out[i] = n; }
  }
  return out || arr;
}
/** @param {Program} p @param {(s: Session, i: number) => Session} fn @returns {Program} */
const withSessions = (p, fn) => { const sessions = mapSame(p.sessions, fn); return sessions === p.sessions ? p : { ...p, sessions }; };
/** @param {Session} s @param {(b: Block, i: number) => Block} fn @returns {Session} */
const withBlocks = (s, fn) => { const blocks = mapSame(s.blocks, fn); return blocks === s.blocks ? s : { ...s, blocks }; };
/** @param {Block} b @param {(it: Item, i: number) => Item} fn @returns {Block} */
const withItems = (b, fn) => { const items = mapSame(b.items, fn); return items === b.items ? b : { ...b, items }; };

/** Échange un élément avec son voisin. @template T @param {T[]} arr @param {number} i @param {number} dir */
function swap(arr, i, dir) {
  const j = i + dir;
  if (i < 0 || j < 0 || j >= arr.length) return arr;
  const out = arr.slice();
  const t = out[i]; out[i] = out[j]; out[j] = t;
  return out;
}
/** Insère après l'index i. @template T @param {T[]} arr @param {number} i @param {T} x */
const insertAfter = (arr, i, x) => [...arr.slice(0, i + 1), x, ...arr.slice(i + 1)];

/** Lettre de séance : A … Z puis 27, 28… @param {number} i */
export const letterOf = i => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));

/** Jours de la semaine (1 = lundi), abrégés et en entier. */
export const DAY_SHORT = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
export const DAY_LONG = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const ONE_IN = ["", "", "une semaine sur deux", "une semaine sur trois", "une semaine sur quatre"];

/**
 * Jours des séances en rythme fixe, placés comme le moteur les place (`scheduleOf`, agenda) : quand le programme a
 * autant de séances que de jours (ou un multiple), la séance i tombe le jour `days[i % days.length]`, quel que soit le
 * jour de départ (`kind: 'jours'`, `dayOf[i]`) ; sinon les séances tournent dans l'ordre de la liste et changent de
 * jour d'une semaine à l'autre (`kind: 'ordre'`). null en rythme souple ou sans séance.
 * `real` : la copie d'un élève, ses vrais jours (`realDays`, RC-14) ; null : on ne les sait pas, donc l'ordre sans jour.
 * @param {Program} p @param {Map<string, number>|null} [real]
 * @returns {{ kind: 'jours', days: number[], dayOf: number[], real?: boolean } | { kind: 'ordre', days: number[] } | null}
 */
export function weekPlan(p, real) {
  const sc = scheduleOf(p);
  if (sc.mode !== "fixe" || !p.sessions.length) return null;
  const days = sc.days;
  if (real === null || p.sessions.length % days.length) return { kind: "ordre", days };
  if (real) return { kind: "jours", days, dayOf: p.sessions.map(s => real.get(s.id) || 0), real: true };
  return { kind: "jours", days, dayOf: p.sessions.map((_, i) => days[i % days.length]) };
}

/**
 * Les jours où un élève fera vraiment chaque séance, lus dans son agenda (RC-14) : il a pu commencer un mercredi, décaler ou
 * rattraper une séance, et « la séance de lundi » du modèle est peut-être la sienne du vendredi. Une séance déplacée une
 * fois garde son jour habituel. null : une séance n'y est pas, ou y est deux fois (on ne devine pas).
 * @param {Program} p @param {readonly import("../../engine/agenda.js").AgendaDay[]} days @param {string} today @returns {Map<string, number>|null}
 */
export function realDays(p, days, today) {
  /** @type {Map<string, number>} */
  const out = new Map();
  const train = new Set(scheduleOf(p).days || []);
  for (const d of days) {
    if (d.date < today || d.kind !== "seance" || d.optional || !d.sessionId || d.status === "faite") continue;
    const wd = weekday(d.movedFrom || d.date);
    if (out.has(d.sessionId) || !train.has(wd)) return null;
    out.set(d.sessionId, wd);
    if (out.size === p.sessions.length) return p.sessions.every(s => out.has(s.id)) ? out : null;
  }
  return null;
}

/**
 * Nom de séance sans le jour qu'il répète, quand la séance tombe ce jour-là : « LUNDI – PUSH » sous « Lun » donne
 * « PUSH », « Mardi S2 » sous « Mar » donne « S2 ». Un autre jour, un mot qui commence seulement comme un jour
 * (« Lunges ») ou un nom réduit au jour restent tels quels.
 * @param {string} name @param {number} d jour (1 = lundi)
 */
function withoutDay(name, d) {
  const m = /^\s*([A-Za-zÀ-ÿ]+)\.?(?:\s*[-–—:·,/]\s*|\s+)(.+)$/.exec(name);
  if (!m) return name;
  const w = normText(m[1]);
  return w === normText(DAY_LONG[d - 1]) || w === normText(DAY_SHORT[d - 1]) ? m[2].trim() || name : name;
}

/**
 * Les versions d'une même séance découpée par semaine à l'import (« semaine 1 », « semaine 2 »…, « semaine 4 (allégée) »,
 * avec le même début) en une fois : « semaines 1 à 4 ». "" si ce n'est pas une suite de semaines.
 * @param {string[]} names
 */
function weekRun(names) {
  if (names.length < 2) return "";
  const m = names.map(x => /^(.*?)\bsemaine (\d+)(?: \(allégée\))?$/i.exec(x.trim()));
  const first = m[0];
  if (!first || m.some((x, i) => !x || x[1] !== first[1] || Number(x[2]) !== Number(first[2]) + i)) return "";
  return `${first[1]}semaines ${first[2]} à ${Number(first[2]) + names.length - 1}`;
}

/**
 * La semaine en une ligne, morceau par morceau : « Lun : Séance A », « Mar : Séance C »… (un multiple :
 * « Lun : Séance A / Séance E », avec `note` « une semaine sur deux ») ; sinon l'ordre de rotation sans jours :
 * « Séances enchaînées dans l'ordre : Séance A, Séance B, Séance C », `note` « 4 jours par semaine (lun · mer · ven · sam) ».
 * null en rythme souple. `real` : voir `weekPlan`.
 * @param {Program} p @param {Map<string, number>|null} [real] @returns {{ parts: string[], note: string, byDay: boolean }|null}
 */
export function weekPlanParts(p, real) {
  const plan = weekPlan(p, real);
  if (!plan) return null;
  /** @param {Session} s @param {number} i */
  const name = (s, i) => (s.name || "").trim() || `Séance ${letterOf(i)}`;
  const n = plan.days.length;
  if (plan.kind === "jours") {
    const names = plan.days.map(d => p.sessions.map(name).filter((_, i) => plan.dayOf[i] === d).map(x => withoutDay(x, d)));
    const runs = names.map(weekRun);
    const parts = plan.days.map((d, k) => `${DAY_SHORT[d - 1]} : ${runs[k] || names[k].join(" / ")}`);
    const every = p.sessions.length / n;
    // « semaines 1 à 4 » dit déjà qu'une version revient chaque semaine : pas de « une semaine sur quatre ».
    const note = every > 1 && !runs.every(Boolean) ? ONE_IN[every] || `en alternance sur ${every} semaines` : "";
    return { parts, note: [plan.real ? "d'après ses prochaines séances" : "", note].filter(Boolean).join(", "), byDay: true };
  }
  return {
    parts: [p.sessions.length > 1 ? `Séances enchaînées dans l'ordre : ${p.sessions.map(name).join(", ")}` : `Toujours la même séance : ${name(p.sessions[0], 0)}`],
    note: `${n} ${n > 1 ? "jours" : "jour"} par semaine (${plan.days.map(d => DAY_SHORT[d - 1].toLowerCase()).join(" · ")})`,
    byDay: false,
  };
}

/** La semaine en une ligne (`weekPlanParts`), « » en rythme souple. @param {Program} p */
export function weekPlanText(p) {
  const w = weekPlanParts(p);
  if (!w) return "";
  return w.byDay ? `${w.parts.join(" · ")}${w.note ? ` (${w.note})` : ""}` : `${w.parts[0]} — ${w.note}`;
}

/* ================= Lecture ================= */

/**
 * Où se trouve un élément (séance, bloc ou exercice) dans le programme.
 * @param {Program} p @param {string|null|undefined} id @returns {Path|null}
 */
export function findPath(p, id) {
  if (!p || !id) return null;
  for (let s = 0; s < p.sessions.length; s++) {
    const session = p.sessions[s];
    if (session.id === id) return { session, s, b: -1, i: -1 };
    for (let b = 0; b < session.blocks.length; b++) {
      const block = session.blocks[b];
      if (block.id === id) return { session, block, s, b, i: -1 };
      for (let i = 0; i < block.items.length; i++) if (block.items[i].id === id) return { session, block, item: block.items[i], s, b, i };
    }
  }
  return null;
}

/** Durée moyenne des séances, arrondie à 5 min (0 si aucune). @param {Program} p */
export function averageMinutes(p) {
  const mins = (p && Array.isArray(p.sessions) ? p.sessions : []).map(s => sessionMinutes(s)).filter(m => m > 0);
  if (!mins.length) return 0;
  return Math.max(5, Math.round(mins.reduce((a, b) => a + b, 0) / mins.length / 5) * 5);
}

/** Nombre d'exercices (et reliés à la bibliothèque). @param {Program} p */
export function countItems(p) {
  let items = 0, linked = 0;
  for (const s of p.sessions) for (const it of itemsOf(s)) { items++; if (it.exerciseId && getExercise(it.exerciseId)) linked++; }
  return { items, linked };
}

/** Le bloc enchaîne-t-il ses exercices (pas de séries par exercice) ? @param {BlockType} t */
export const isChained = t => t === "superset" || t === "circuit" || t === "emom" || t === "amrap" || t === "intervalles";

/**
 * Les séries d'un exercice viennent-elles de son bloc ? Superset, circuit et intervalles avec des tours, EMOM avec
 * ses minutes, AMRAP : l'élève fait le nombre du bloc, celui de l'exercice ne compte pas (comme `plannedSets` du
 * moteur). Le plan écrit alors « 8 répétitions », pas « 1 × 8 » (CP-36).
 * @param {Block} b
 */
export const setsFromBlock = b => b.type === "amrap" || (b.type === "emom" && !!b.minutes)
  || ((b.type === "superset" || b.type === "circuit" || b.type === "intervalles") && !!b.rounds);

/**
 * Tempo lisible : quatre temps (chiffres ou X pour « explosif »), séparés ou non (« 31X1 », « 3-1-X-1 », « 3 1 x 1 »,
 * « 3/1/1/0 »), rendus sous la forme « 3-1-X-1 ». "" si ce n'est pas un tempo (CP-27).
 * @param {string|null|undefined} raw
 */
export function tempoOf(raw) {
  const s = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (!s) return "";
  const parts = /[\s\-–—/.:,]/.test(s) ? s.split(/[\s\-–—/.:,]+/).filter(Boolean) : s.split("");
  return parts.length === 4 && parts.every(x => /^(?:\d{1,2}|X)$/.test(x)) ? parts.join("-") : "";
}

/* ================= Programme ================= */

/** @param {Program} p @param {Record<string, any>} patch */
export const patchProgram = (p, patch) => patchOf(p, patch);

/* ================= Séances ================= */

/** Premier nom libre « Séance A », « Séance B »… @param {Program} p */
export function nextSessionName(p) {
  const used = new Set(p.sessions.map(s => s.name.trim().toLowerCase()));
  for (let i = 0; i < 60; i++) { const n = `Séance ${letterOf(i)}`; if (!used.has(n.toLowerCase())) return n; }
  return `Séance ${p.sessions.length + 1}`;
}
/** @param {Program} p @param {string} sid @param {Record<string, any>} patch */
export const patchSession = (p, sid, patch) => withSessions(p, s => (s.id === sid ? patchOf(s, patch) : s));
/** @param {Program} p @param {string} sid @param {-1|1} dir */
export function moveSession(p, sid, dir) {
  const sessions = swap(p.sessions, p.sessions.findIndex(s => s.id === sid), dir);
  return sessions === p.sessions ? p : { ...p, sessions };
}
/** @param {Program} p @param {string} sid */
export function removeSession(p, sid) {
  const sessions = p.sessions.filter(s => s.id !== sid);
  return sessions.length === p.sessions.length ? p : { ...p, sessions };
}
/** Séance vide ajoutée à la fin. @param {Program} p @param {MkId} [mkId] @returns {{program: Program, id: string}} */
export function addSession(p, mkId = defaultMkId) {
  const s = newSession({ id: mkId("ses"), name: nextSessionName(p) });
  return { program: { ...p, sessions: [...p.sessions, s] }, id: s.id };
}
/** Copie d'un bloc avec des ids neufs. @param {Block} b @param {MkId} mkId @returns {Block} */
function cloneBlock(b, mkId) {
  const c = deep(b);
  return { ...c, id: mkId("blk"), items: c.items.map(it => ({ ...it, id: mkId("itm") })) };
}
/** Duplique une séance (ids neufs), placée juste après. @param {Program} p @param {string} sid @param {MkId} [mkId] @returns {{program: Program, id: string|null}} */
export function duplicateSession(p, sid, mkId = defaultMkId) {
  const i = p.sessions.findIndex(s => s.id === sid);
  if (i < 0) return { program: p, id: null };
  const src = p.sessions[i];
  /** @type {Session} */
  const copy = { ...deep(src), id: mkId("ses"), name: `${src.name} (copie)`.slice(0, 80), blocks: src.blocks.map(b => cloneBlock(b, mkId)) };
  return { program: { ...p, sessions: insertAfter(p.sessions, i, copy) }, id: copy.id };
}

/* ================= Blocs ================= */

/** @param {Program} p @param {string} bid @param {Record<string, any>} patch */
export const patchBlock = (p, bid, patch) => withSessions(p, s => withBlocks(s, b => (b.id === bid ? patchOf(b, patch) : b)));
/** @param {Program} p @param {string} bid @param {-1|1} dir */
export function moveBlock(p, bid, dir) {
  return withSessions(p, s => {
    const blocks = swap(s.blocks, s.blocks.findIndex(b => b.id === bid), dir);
    return blocks === s.blocks ? s : { ...s, blocks };
  });
}
/**
 * Bloc placé tout en haut ou tout en bas de sa séance, d'un coup (CP-34 : plus cinq fois « Monter »).
 * @param {Program} p @param {string} bid @param {'haut'|'fin'} end
 */
export function moveBlockTo(p, bid, end) {
  return withSessions(p, s => {
    const i = s.blocks.findIndex(b => b.id === bid);
    if (i < 0 || (end === "haut" ? i === 0 : i === s.blocks.length - 1)) return s;
    const rest = s.blocks.filter(b => b.id !== bid);
    return { ...s, blocks: end === "haut" ? [s.blocks[i], ...rest] : [...rest, s.blocks[i]] };
  });
}
/** @param {Program} p @param {string} bid */
export function removeBlock(p, bid) {
  return withSessions(p, s => {
    const blocks = s.blocks.filter(b => b.id !== bid);
    return blocks.length === s.blocks.length ? s : { ...s, blocks };
  });
}
/** @param {Program} p @param {string} bid @param {MkId} [mkId] @returns {{program: Program, id: string|null}} */
export function duplicateBlock(p, bid, mkId = defaultMkId) {
  let id = null;
  const program = withSessions(p, s => {
    const i = s.blocks.findIndex(b => b.id === bid);
    if (i < 0) return s;
    const copy = cloneBlock(s.blocks[i], mkId);
    id = copy.id;
    return { ...s, blocks: insertAfter(s.blocks, i, copy) };
  });
  return { program, id };
}
/**
 * Nouveau bloc dans une séance : après `afterId`, sinon en tête (`first`), sinon à la fin.
 * @param {Program} p @param {string} sid @param {BlockType} type
 * @param {{afterId?: string|null, first?: boolean, patch?: Partial<Block>, mkId?: MkId}} [o]
 * @returns {{program: Program, id: string|null}}
 */
export function addBlock(p, sid, type, o = {}) {
  const mk = o.mkId || defaultMkId;
  const block = newBlock(type, { ...(o.patch || {}), id: mk("blk") });
  let hit = false;
  const program = withSessions(p, s => {
    if (s.id !== sid) return s;
    hit = true;
    const i = o.afterId ? s.blocks.findIndex(b => b.id === o.afterId) : -1;
    if (i >= 0) return { ...s, blocks: insertAfter(s.blocks, i, block) };
    return { ...s, blocks: o.first ? [block, ...s.blocks] : [...s.blocks, block] };
  });
  return hit ? { program, id: block.id } : { program: p, id: null };
}
/**
 * Change le type d'un bloc en gardant ses exercices ; ajoute les réglages par défaut du nouveau type s'ils manquent.
 * Sauf en « Texte libre » (CP-03) : une consigne ne montre que son texte, l'élève ne verrait plus ses exercices ni
 * ses réglages ; ils sont donc retirés, pour que rien ne reste caché (ni compté). L'éditeur le demande avant et
 * propose plutôt d'ajouter une consigne au-dessus du bloc (`addTextAbove`).
 * Un bloc devenu consigne alors qu'il gardait des exercices (programme plus ancien) les retrouve en changeant de type.
 * @param {Program} p @param {string} bid @param {BlockType} type
 */
export function setBlockType(p, bid, type) {
  const defaults = newBlock(type, { id: "x" });
  return withSessions(p, s => withBlocks(s, b => {
    if (b.id !== bid || b.type === type) return b;
    if (type === "texte") {
      /** @type {Block} */
      const text = { id: b.id, type, items: [], text: b.text || "" };
      if (b.sourceText) text.sourceText = b.sourceText;
      return text;
    }
    /** @type {Block} */
    const next = { ...b, type };
    for (const k of /** @type {const} */ (["rounds", "minutes", "restSec"])) if (next[k] === undefined && defaults[k] !== undefined) next[k] = defaults[k];
    return next;
  }));
}

/**
 * Nouvelle consigne (bloc « Texte libre » vide) juste au-dessus d'un bloc, qui garde son type et ses exercices (CP-03).
 * @param {Program} p @param {string} bid @param {MkId} [mkId] @returns {{program: Program, id: string|null}}
 */
export function addTextAbove(p, bid, mkId = defaultMkId) {
  const block = newBlock("texte", { id: mkId("blk"), text: "" });
  let hit = false;
  const program = withSessions(p, s => {
    const i = s.blocks.findIndex(b => b.id === bid);
    if (i < 0) return s;
    hit = true;
    return { ...s, blocks: [...s.blocks.slice(0, i), block, ...s.blocks.slice(i)] };
  });
  return hit ? { program, id: block.id } : { program: p, id: null };
}

/* ================= Exercices ================= */

/**
 * Consigne de départ d'un exercice ajouté à la main, adaptée au bloc : dans un superset, un circuit, un EMOM ou un AMRAP,
 * les tours et le repos se règlent sur le bloc ; dans des intervalles, un effort de 30 s.
 * @param {string|undefined} exerciseId @param {BlockType} blockType
 * @returns {Partial<Item>}
 */
export function startPrescription(exerciseId, blockType) {
  /** @type {Partial<Item>} */
  const pre = { ...defaultPrescription(exerciseId) };
  if (blockType === "intervalles") {
    const ex = getExercise(exerciseId);
    return ex && ex.unit === "m" ? { m: 200 } : { sec: 30 };
  }
  if (isChained(blockType)) { delete pre.sets; delete pre.restSec; }
  if (blockType === "mobilite") delete pre.restSec;
  return pre;
}
/**
 * Nouvel exercice : de la bibliothèque (id) ou libre (nom). Les alternatives prévues par la bibliothèque sont reprises.
 * @param {{ exerciseId?: string, name?: string }} what @param {BlockType} blockType @param {MkId} [mkId] @returns {Item}
 */
export function makeItem(what, blockType, mkId = defaultMkId) {
  const ex = getExercise(what.exerciseId);
  const id = mkId("itm");
  if (ex) {
    const alts = ex.alternatives.slice(0, 3);
    return newItem(ex.id, { ...startPrescription(ex.id, blockType), ...(alts.length ? { alternatives: alts } : {}), id });
  }
  // Exercice libre : jamais relié d'office à la bibliothèque (le coach l'a voulu hors bibliothèque).
  return newItem("", { ...startPrescription(undefined, blockType), name: String(what.name || "").trim().slice(0, 120) || "Exercice", id });
}
/**
 * « Changer d'exercice » (RC1-21) : le nouveau arrive avec ses valeurs à lui, comme s'il était ajouté là. Rien de l'ancien ne le suit, ni ses
 * séries, ni sa charge, ni sa note (« Par jambe »), ni sa vidéo. Dans un bloc enchaîné ou au chrono, un long effort (20 min de vélo) se ramène
 * à celui qu'il remplace (engine/dose.js). @param {Item} it @param {{ exerciseId?: string, name?: string }} what @param {BlockType} type @returns {Item}
 */
export function swapItem(it, what, type) {
  const next = makeItem(what, type, () => it.id), ex = getExercise(next.exerciseId);
  if (!ex || type === "series" || type === "mobilite" || !((next.sec || 0) > 120 || (next.m || 0) > 400)) return next;
  const d = doseFor(it, ex, type) || it;
  return patchOf(next, { reps: d.reps, sec: d.sec, m: d.m });
}
/** Met cet exercice à la place de celui qui porte le même id. @param {Program} p @param {Item} item */
export const putItem = (p, item) => withSessions(p, s => withBlocks(s, b => withItems(b, it => (it.id === item.id ? item : it))));
/** @param {Program} p @param {string} iid @param {Record<string, any>} patch */
export const patchItem = (p, iid, patch) => withSessions(p, s => withBlocks(s, b => withItems(b, it => (it.id === iid ? patchOf(it, patch) : it))));
/** @param {Program} p @param {string} bid @param {Item} item @param {string|null} [afterId] */
export function addItem(p, bid, item, afterId = null) {
  return withSessions(p, s => withBlocks(s, b => {
    if (b.id !== bid) return b;
    const i = afterId ? b.items.findIndex(x => x.id === afterId) : -1;
    return { ...b, items: i >= 0 ? insertAfter(b.items, i, item) : [...b.items, item] };
  }));
}
/**
 * Remet un exercice à sa place (annulation d'une suppression). Faux si le bloc n'existe plus.
 * @param {Program} p @param {string} bid @param {number} index @param {Item} item @returns {Program|false}
 */
export function insertItemAt(p, bid, index, item) {
  if (findPath(p, item.id)) return p;
  let hit = false;
  const program = withSessions(p, s => withBlocks(s, b => {
    if (b.id !== bid) return b;
    hit = true;
    const i = Math.max(0, Math.min(b.items.length, index));
    return { ...b, items: [...b.items.slice(0, i), item, ...b.items.slice(i)] };
  }));
  return hit ? program : false;
}
/** @param {Program} p @param {string} iid */
export function removeItem(p, iid) {
  return withSessions(p, s => withBlocks(s, b => {
    const items = b.items.filter(x => x.id !== iid);
    return items.length === b.items.length ? b : { ...b, items };
  }));
}
/** @param {Program} p @param {string} iid @param {MkId} [mkId] @returns {{program: Program, id: string|null}} */
export function duplicateItem(p, iid, mkId = defaultMkId) {
  const path = findPath(p, iid);
  if (!path || !path.item || !path.block) return { program: p, id: null };
  const copy = { ...deep(path.item), id: mkId("itm") };
  return { program: addItem(p, path.block.id, copy, iid), id: copy.id };
}
/**
 * Monte ou descend un exercice. Au bord de son bloc, il passe dans le bloc voisin de la même séance (sauf un bloc de
 * texte) : au bout du bloc précédent, ou au début du suivant.
 * @param {Program} p @param {string} iid @param {-1|1} dir
 */
export function moveItem(p, iid, dir) {
  const path = findPath(p, iid);
  if (!path || !path.item || !path.block) return p;
  const { session, block, item, i } = path;
  const j = i + dir;
  if (j >= 0 && j < block.items.length) return withSessions(p, s => withBlocks(s, b => (b.id === block.id ? { ...b, items: swap(b.items, i, dir) } : b)));
  // Bloc voisin (on saute les blocs de texte)
  let k = path.b + dir;
  while (k >= 0 && k < session.blocks.length && session.blocks[k].type === "texte") k += dir;
  if (k < 0 || k >= session.blocks.length) return p;
  const target = session.blocks[k];
  return withSessions(p, s => {
    if (s.id !== session.id) return s;
    return {
      ...s,
      blocks: s.blocks.map(b => {
        if (b.id === block.id) return { ...b, items: b.items.filter(x => x.id !== iid) };
        if (b.id === target.id) return { ...b, items: dir < 0 ? [...b.items, /** @type {Item} */ (item)] : [/** @type {Item} */ (item), ...b.items] };
        return b;
      }),
    };
  });
}
/** Peut-on monter / descendre cet exercice ? @param {Program} p @param {string} iid */
export function itemMoves(p, iid) {
  const path = findPath(p, iid);
  if (!path || !path.block) return { up: false, down: false };
  const others = (/** @type {number} */ dir) => { for (let k = path.b + dir; k >= 0 && k < path.session.blocks.length; k += dir) if (path.session.blocks[k].type !== "texte") return true; return false; };
  return { up: path.i > 0 || others(-1), down: path.i < path.block.items.length - 1 || others(1) };
}

/* ================= Duplication d'un modèle ================= */

/**
 * Copie d'un modèle (bibliothèque ou programme du coach) qui devient un programme du coach : id neuf, version 1.
 * Les ids des séances, blocs et exercices sont gardés (un élève qui change de copie garde sa progression).
 * @param {Program} t @param {{ id: string, now: number, name?: string }} o @returns {Program}
 */
export function duplicateProgram(t, { id, now, name }) {
  const c = deep(t);
  // Une copie d'élève dupliquée devient un programme à part : sans lien vers son modèle ni empreintes de la copie.
  delete c.clientId; delete c.templateId; delete c.templateVersion;
  delete c.assignedAt; delete c.templateItems; delete c.templateHead; delete c.templateSessions;
  const library = !!(t.source && t.source.kind === "bibliotheque");
  c.source = library ? { kind: "bibliotheque", title: t.name } : { ...(t.source || { kind: "manuel" }) };
  return { ...c, id, name: (name || t.name).slice(0, 120), version: 1, updatedAt: now };
}

/* ================= Contrôles ================= */

const FIELD_TEXT = /** @type {Record<string, string>} */ ({
  name: "nom manquant", reps: "fourchette de répétitions à corriger", sets: "nombre de séries à corriger", sec: "durée à corriger",
  m: "distance à corriger", restSec: "repos à corriger", pct: "pourcentage à corriger", rpe: "RPE à corriger", "kg/rir": "charge ou RIR à corriger",
  alternatives: "alternatives à corriger", type: "type de bloc inconnu", nombres: "réglages du bloc à corriger", items: "exercices illisibles", blocks: "blocs illisibles",
});
/** @param {Session|undefined} s @param {number} i */
const sName = (s, i) => (s && s.name) || `Séance ${letterOf(i)}`;

/* ================= Lien vers la démo du coach (contrat K4) ================= */

/**
 * Lien de démo tel que le coach l'a collé, rendu valable si c'est possible : « youtu.be/… » ou « www.instagram.com/… »
 * reçoivent https://, « http:// » devient « https:// ». « » si le lien reste invalide (il serait retiré à l'enregistrement).
 * @param {unknown} raw @returns {string}
 */
export function demoLinkOf(raw) {
  let s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  if (/^http:\/\//i.test(s)) s = `https://${s.slice(7)}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]|$)/i.test(s)) s = `https://${s}`;
  return videoUrlOf(s);
}

/**
 * Brouillon prêt à enregistrer : chaque lien de démo complété (https://) ; un lien invalide est retiré, comme le
 * ferait le moteur (le point à vérifier l'a signalé avant). Même objet si rien ne change.
 * @param {Program} p @returns {Program}
 */
export function fixDemoLinks(p) {
  return withSessions(p, s => withBlocks(s, b => withItems(b, it => {
    if (it.videoUrl === undefined) return it;
    const v = demoLinkOf(it.videoUrl);
    if (v === it.videoUrl) return it;
    const { videoUrl, ...rest } = it;
    return v ? { ...rest, videoUrl: v } : rest;
  })));
}

/**
 * Même contenu, à la version et aux dates près : `assignedAt` (jour de début d'une copie d'élève) ne s'édite pas dans
 * l'éditeur, et « Démarrer maintenant » (K7) peut le changer pendant qu'un brouillon est ouvert.
 * @param {Program} a @param {Program} b
 */
export function sameContent(a, b) {
  if (a === b) return true;
  const strip = (/** @type {Program} */ p) => JSON.stringify({ ...p, version: 0, updatedAt: 0, assignedAt: 0 });
  return strip(a) === strip(b);
}

/**
 * Programme à enregistrer depuis le brouillon : nom par défaut, liens de démo complétés, et sans `assignedAt`, pour
 * que `updateProgram` garde le jour de début du monde, jamais celui, peut-être dépassé, du brouillon (K7).
 * @param {Program} draft @returns {Program}
 */
export function programToSave(draft) {
  /** @type {any} */
  const p = { ...fixDemoLinks({ ...draft, name: (draft.name || "").trim() || "Programme sans nom" }) };
  delete p.assignedAt;
  return p;
}

/** Champs que l'éditeur ne modifie jamais : lien et empreintes du modèle (base de la fusion), élève de la copie. */
const BOOKKEEPING = /** @type {const} */ (["clientId", "templateId", "templateVersion", "templateItems", "templateHead", "templateSessions"]);

/**
 * Brouillon recalé sur la version enregistrée pour ses champs de suivi (CP-02) : un brouillon repris après un
 * rechargement peut dater d'avant une mise à jour du modèle ; l'enregistrer ne doit jamais remettre d'anciennes
 * empreintes (la fusion suivante redemanderait des choix déjà faits).
 * @param {Program} draft @param {Program} saved @returns {Program}
 */
export function rebaseDraft(draft, saved) {
  /** @type {any} */
  const out = { ...draft };
  const from = /** @type {any} */ (saved);
  for (const k of BOOKKEEPING) {
    if (from[k] === undefined) delete out[k];
    else out[k] = from[k];
  }
  return out;
}

/**
 * Points à vérifier dans un brouillon, en français, rattachés à leur élément. Mélange la validation du domaine
 * (structure) et des contrôles de bon sens (séance vide, exercice sans consigne chiffrée…). Rien n'empêche
 * d'enregistrer : ce sont des signalements.
 * @param {Program} p @returns {Issue[]}
 */
export function reviewDraft(p) {
  /** @type {Issue[]} */
  const out = [];
  const seen = new Set();
  /** @param {Issue} x */
  const push = x => { if (!seen.has(x.id)) { seen.add(x.id); out.push(x); } };
  // 1) Validation structurelle (rare : l'éditeur garde la structure saine)
  for (const raw of validateProgram(p)) {
    const m = raw.match(/^séance (\d+)(?: bloc (\d+))?(?: exercice (\d+))?(?:\.(.+?))?(?: en double.*)?$/);
    if (m) {
      const si = Number(m[1]) - 1, bi = m[2] ? Number(m[2]) - 1 : -1, ii = m[3] ? Number(m[3]) - 1 : -1;
      const s = p.sessions[si], b = s && bi >= 0 ? s.blocks[bi] : undefined, it = b && ii >= 0 ? b.items[ii] : undefined;
      const field = m[4] || "";
      const what = it ? `${sName(s, si)}, ${it.name || `exercice ${ii + 1}`}` : b ? `${sName(s, si)}, bloc ${bi + 1}` : sName(s, si);
      push({ id: `v:${raw}`, level: "error", sessionId: s && s.id, blockId: b && b.id, itemId: it && it.id, text: `${what} : ${FIELD_TEXT[field] || "à corriger"}.` });
      continue;
    }
    if (raw === "name") push({ id: "v:name", level: "error", text: "Le programme n'a pas de nom." });
    else if (raw.startsWith("schedule")) push({ id: "v:schedule", level: "error", text: "Planning à corriger : choisis au moins un jour, ou un nombre de séances par semaine." });
    else if (raw === "goal" || raw === "level") push({ id: `v:${raw}`, level: "error", text: raw === "goal" ? "Choisis un objectif." : "Choisis un niveau." });
  }
  // 2) Bon sens
  if (!p.sessions.length) push({ id: "s:none", level: "warn", text: "Ajoute au moins une séance." });
  p.sessions.forEach((s, si) => {
    const sn = sName(s, si);
    if (!s.blocks.length) { push({ id: `s:${s.id}:vide`, level: "warn", sessionId: s.id, text: `${sn} est vide : ajoute un exercice.` }); return; }
    for (const b of s.blocks) {
      if (b.type === "texte") {
        // Consigne qui garde des exercices (programme plus ancien) : l'élève ne les voit pas (CP-03).
        if (b.items.length) push({ id: `b:${b.id}:cache`, level: "warn", sessionId: s.id, blockId: b.id, text: `${sn} : cette consigne cache ${plural(b.items.length, "exercice")}. Change le type du bloc pour ${b.items.length > 1 ? "les" : "le"} retrouver.` });
        else if (!(b.text || "").trim()) push({ id: `b:${b.id}:texte`, level: "warn", sessionId: s.id, blockId: b.id, text: `${sn} : consigne vide.` });
        continue;
      }
      if (!b.items.length) { push({ id: `b:${b.id}:vide`, level: "warn", sessionId: s.id, blockId: b.id, text: `${sn} : bloc sans exercice.` }); continue; }
      if (b.type === "superset" && b.items.length < 2) push({ id: `b:${b.id}:ss`, level: "warn", sessionId: s.id, blockId: b.id, text: `${sn} : un superset enchaîne au moins deux exercices.` });
      for (const it of b.items) {
        if (typeof it.videoUrl === "string" && it.videoUrl.trim() && !demoLinkOf(it.videoUrl)) {
          push({ id: `i:${it.id}:video`, level: "warn", sessionId: s.id, blockId: b.id, itemId: it.id, text: `${it.name} : lien de démo à corriger (copie-le en entier, il commence par https://).` });
        }
        if (typeof it.tempo === "string" && it.tempo.trim() && !tempoOf(it.tempo)) {
          push({ id: `i:${it.id}:tempo`, level: "warn", sessionId: s.id, blockId: b.id, itemId: it.id, text: `${it.name} : tempo à corriger (4 temps, chiffres ou X, ex. 3-1-X-0).` });
        }
        const volume = !!(it.sets || it.reps || it.sec || it.m);
        if (b.type === "mobilite" ? false : !volume) {
          push({ id: `i:${it.id}:vol`, level: "warn", sessionId: s.id, blockId: b.id, itemId: it.id, text: `${it.name} : ${isChained(b.type) ? "répétitions ou durée" : "séries et répétitions"} à préciser.` });
        }
      }
    }
  });
  return out;
}

/* ================= Import : lignes d'origine ================= */

/** @param {string} s */
const norm = s => normText(s);

/**
 * Lignes d'origine de chaque élément (séance, bloc, exercice) et éléments de chaque ligne, dans l'ordre du document
 * (une ligne répétée est rattachée à l'occurrence qui suit la précédente).
 * @param {Program} p @param {string[]} lines
 * @returns {{ byNode: Map<string, number[]>, byLine: Map<number, string[]> }}
 */
export function sourceIndex(p, lines) {
  const normLines = (Array.isArray(lines) ? lines : []).map(l => norm(l));
  /** @type {Map<string, number[]>} */
  const byNode = new Map();
  /** @type {Map<number, string[]>} */
  const byLine = new Map();
  let cursor = 0;
  /** Noms des séances (texte normalisé). */
  const others = p.sessions.map(s => norm(s.name)).filter(Boolean);
  /**
   * @param {string} id @param {string|undefined} text
   * @param {'loose'|'head'|'strict'} [mode] loose : la ligne contient le texte (ou l'inverse) ; head : la ligne commence
   *   par le texte (titre de séance « SÉANCE A - Force ») ; strict : égalité seulement.
   * @param {boolean} [keep] ne pas avancer dans le document (éléments du programme lui-même)
   */
  const link = (id, text, mode = "loose", keep = false) => {
    if (!text) return;
    for (const piece of String(text).split("\n")) {
      const n = norm(piece);
      if (!n) continue;
      let cands = [];
      for (let k = 0; k < normLines.length; k++) if (normLines[k] === n) cands.push(k);
      if (!cands.length && mode === "head") {
        for (let k = 0; k < normLines.length; k++) if (normLines[k].startsWith(`${n} `)) cands.push(k);
        // Pas une ligne de planning qui commence par ce nom (« Séance A Séance C Repos… ») : elle nomme d'autres séances.
        const titles = cands.filter(k => !others.some(o => o !== n && ` ${normLines[k]} `.includes(` ${o} `)));
        if (titles.length) cands = titles;
      }
      if (!cands.length && mode === "loose" && n.length >= 6) {
        for (let k = 0; k < normLines.length; k++) {
          const l = normLines[k];
          if (l.length >= 6 && (l.includes(n) || n.includes(l))) cands.push(k);
        }
      }
      if (!cands.length) continue;
      const k = cands.find(x => x >= cursor) ?? cands[0];
      if (!keep) cursor = k;
      const a = byNode.get(id) || [];
      if (!a.includes(k)) a.push(k);
      byNode.set(id, a);
      const b = byLine.get(k) || [];
      if (!b.includes(id)) b.push(id);
      byLine.set(k, b);
    }
  };
  // Le programme lui-même : ses notes (en-tête du document), sans avancer dans le document.
  link(p.id, p.notes, "strict", true);
  for (const s of p.sessions) {
    link(s.id, s.name, "head");
    for (const b of s.blocks) {
      link(b.id, b.sourceText);
      if (b.type === "texte") link(b.id, b.text);
      for (const it of b.items) link(it.id, it.sourceText || it.name, it.sourceText ? "loose" : "strict");
    }
  }
  return { byNode, byLine };
}

/**
 * Garde dans le programme les lignes que l'IA n'a pas comprises (« rien n'est inventé, rien n'est perdu ») : chaque
 * groupe de lignes devient un bloc de texte, placé dans la séance où il se trouvait dans le document (après l'élément
 * de la ligne précédente) ; ce qui précède la première séance rejoint les notes privées du coach (`coachNotes`).
 * @param {Program} p @param {string[]} lines @param {string[]} unmapped @param {MkId} [mkId]
 * @returns {{ program: Program, kept: { id: string, lines: string[], at: number[], sessionId: string|null, blockId: string|null }[] }}
 */
export function keepUnmapped(p, lines, unmapped, mkId = defaultMkId) {
  const src = Array.isArray(lines) ? lines : [];
  const list = (Array.isArray(unmapped) ? unmapped : []).filter(u => typeof u === "string" && u.trim());
  if (!list.length) return { program: p, kept: [] };
  const idx = sourceIndex(p, src);
  const normLines = src.map(l => norm(l));
  // Position de chaque ligne non comprise dans le document (dans l'ordre, une occurrence chacune)
  const used = new Set();
  /** @type {{ text: string, at: number }[]} */
  const located = [];
  let cursor = 0;
  for (const u of list) {
    const n = norm(u);
    let k = -1;
    for (let x = cursor; x < normLines.length; x++) if (!used.has(x) && normLines[x] === n) { k = x; break; }
    if (k < 0) for (let x = 0; x < normLines.length; x++) if (!used.has(x) && normLines[x] === n) { k = x; break; }
    if (k >= 0) { used.add(k); cursor = k; }
    located.push({ text: u.trim(), at: k });
  }
  // Élément d'ancrage : celui de la ligne rattachée la plus proche avant
  /** @param {number} at @returns {{ sessionId: string|null, blockId: string|null }} */
  const anchorOf = at => {
    if (at < 0) return { sessionId: p.sessions.length ? p.sessions[p.sessions.length - 1].id : null, blockId: null };
    for (let k = at - 1; k >= 0; k--) {
      const ids = idx.byLine.get(k);
      if (!ids) continue;
      const path = findPath(p, ids[ids.length - 1]);
      if (path) return { sessionId: path.session.id, blockId: path.block ? path.block.id : null };
    }
    return { sessionId: null, blockId: null };
  };
  // Regroupe les lignes consécutives qui ont le même ancrage
  /** @type {{ lines: string[], at: number[], sessionId: string|null, blockId: string|null }[]} */
  const groups = [];
  for (const u of located.sort((a, b) => (a.at < 0 ? 1e9 : a.at) - (b.at < 0 ? 1e9 : b.at))) {
    const a = anchorOf(u.at);
    const last = groups[groups.length - 1];
    if (last && last.sessionId === a.sessionId && last.blockId === a.blockId && (u.at < 0 || last.at[last.at.length - 1] === u.at - 1 || last.at[last.at.length - 1] < 0)) {
      last.lines.push(u.text); last.at.push(u.at);
    } else groups.push({ lines: [u.text], at: [u.at], ...a });
  }
  let program = p;
  /** @type {{ id: string, lines: string[], at: number[], sessionId: string|null, blockId: string|null }[]} */
  const kept = [];
  /** @type {string[]} */
  const notes = [];
  // Dernier bloc gardé pour un même ancrage : le groupe suivant se place après lui (ordre du document)
  /** @type {Map<string, string>} */
  const chain = new Map();
  for (const g of groups) {
    if (!g.sessionId) { notes.push(g.lines.join("\n")); kept.push({ id: `notes:${kept.length}`, ...g, blockId: null }); continue; }
    const key = `${g.sessionId}|${g.blockId || ""}|${g.at[0] < 0 ? "fin" : ""}`;
    const afterId = chain.get(key) || g.blockId;
    const text = g.lines.join("\n");
    const r = addBlock(program, g.sessionId, "texte", { afterId, first: !afterId && g.at[0] >= 0, patch: { text, sourceText: text }, mkId });
    if (!r.id) continue;
    program = r.program;
    chain.set(key, r.id);
    kept.push({ id: r.id, ...g, blockId: r.id });
  }
  // Lignes d'avant la première séance (titre, planning, « Client : … ») : dans les notes privées du coach, jamais
  // montrées à l'élève (CP-05, CP-20) ; le coach les retrouve dans les réglages du programme.
  if (notes.length) program = { ...program, coachNotes: [program.coachNotes || "", ...notes].filter(Boolean).join("\n").slice(0, 4000) };
  return { program, kept };
}
