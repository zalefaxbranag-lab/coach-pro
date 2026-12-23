// @ts-check
/**
 * La dose d'un exercice de remplacement, et la durée de la séance vraiment construite (ELV-01). Une seule règle, partout où
 * un exercice prend la place d'un autre : matériel, zone à ménager, douleur, « Remplacer », programme adapté à l'accueil.
 * - Un remplaçant garde le temps d'effort de l'exercice remplacé : huit burpees deviennent 30 s de marche rapide, 200 m de
 *   rameur 55 s de vélo ; jamais vingt minutes à chaque série.
 * - Il tient dans son bloc : une minute par exercice dans un bloc « Chaque minute », de quoi souffler comprise.
 * - Seul un cardio tranquille dure (`LASTS`) : dix minutes de vélo ne deviennent ni dix minutes de planche ni de sauts.
 * - Une mobilité garde sa dose à elle, douce.
 * Pur : aucune horloge, aucun état.
 */
import { getExercise, defaultPrescription } from "../domain/exercises.js";
import { blockSec, execSec, sessionMinutes } from "../domain/program.js";
import { isNum, roundSec } from "./util.js";

/** @typedef {import("../lib/types.js").Item} Item */
/** @typedef {import("../lib/types.js").Block} Block */
/** @typedef {import("../lib/types.js").Session} Session */
/** @typedef {import("../domain/exercises.js").Exercise} Exercise */
/**
 * sets, restSec : ceux du nouvel exercice, quand l'exercice prévu n'en a pas ; split : un long effort unique devient des séries
 * courtes (le vélo de fin remplacé par une mobilité) : ses séries et son repos à lui, pas « 1 × 30 s ».
 * @typedef {{ reps?:[number, number], sec?:number, m?:number, sets?:number, restSec?:number, split?:boolean }} Dose
 */

/** Les cardios qui peuvent durer (le corps est porté, ou l'allure se règle) : les autres se font une minute au plus. */
export const LASTS = new Set(["marche", "marche-rapide", "marche-inclinee", "velo", "velo-air", "rameur", "elliptique", "ski-erg", "natation", "course", "stepper"]);
/** Un seul long effort (« Vélo · 10 min ») : à partir de cinq minutes. */
const LONG = 300;
/** Une tenue, des sauts, un gainage : une minute au plus par série quand l'app choisit. */
const HOLD_MAX = 60;
/** Dans un bloc « Chaque minute » : 45 s d'effort au plus, il faut le temps de souffler et de changer d'exercice. */
export const MINUTE_MAX = 45;
/** Allure (m/s) d'un exercice mesuré en mètres ; 3,5 m/s pour les autres, 1 m/s pour un porté ou une mobilité. */
const PACE = /** @type {Record<string, number>} */ ({ natation: 0.8, sprint: 6, marche: 1.3, "marche-rapide": 1.6 });
/** @param {Exercise|null|undefined} e */
const paceOf = e => (e ? PACE[e.id] || (e.pattern === "porte" || e.region === "mobilite" ? 1 : 3.5) : 3.5);
/** Distance ronde : à 10 m près pour un porté ; sinon à 50 m près, à 100 m près dès 1 km. @param {number} m @param {number} pace */
const roundM = (m, pace) => (pace <= 1 && m < 100 ? Math.max(10, Math.round(m / 10) * 10) : m < 1000 ? Math.max(50, Math.round(m / 50) * 50) : Math.round(m / 100) * 100);
/** Sauts à la corde : deux par seconde, pas 3,5 s chacun. */
const QUICK = "double-unders";

/** Temps d'effort d'une série écrite, en secondes ; null : rien de chiffré. @param {Item} it @returns {number|null} */
export function effortSec(it) {
  if (isNum(it.sec) && it.sec > 0) return it.sec;
  if (isNum(it.m) && it.m > 0) return it.m / paceOf(getExercise(it.exerciseId));
  if (!Array.isArray(it.reps)) return null;
  return it.exerciseId === QUICK ? (it.reps[0] + it.reps[1]) / 4 : execSec({ ...it, sec: undefined, m: undefined });
}

/**
 * Dose d'une série de `ex`, mis à la place de `it` dans un bloc de type `type`. null : même mesure et même famille
 * (mobilité ou non), la prescription de l'exercice prévu vaut telle quelle.
 * @param {Item} it @param {Exercise} ex @param {string} [type] @returns {Dose|null}
 */
export function doseFor(it, ex, type = "series") {
  const old = getExercise(it.exerciseId);
  const unit = old ? old.unit : isNum(it.sec) && !it.reps ? "sec" : isNum(it.m) && !it.reps ? "m" : "reps";
  const mob = ex.region === "mobilite", lasts = LASTS.has(ex.id), t = effortSec(it);
  // Trop long pour le nouvel exercice : un cardio tranquille qui devient une tenue, une corde, un gainage.
  const tooLong = !lasts && t !== null && t > HOLD_MAX && !!old && LASTS.has(old.id);
  if (unit === ex.unit && mob === (!!old && old.region === "mobilite") && it.exerciseId !== QUICK && !tooLong
    && (unit !== "m" || paceOf(old) === paceOf(ex))) return null;
  const d = defaultPrescription(ex.id);
  /** @type {Dose} */
  const out = {};
  if (isNum(d.sets)) out.sets = d.sets;
  if (isNum(d.restSec)) out.restSec = d.restSec;
  if (t !== null && t >= LONG && !lasts) out.split = true;
  const cap = type === "emom" ? MINUTE_MAX : lasts ? Infinity : HOLD_MAX;
  if (mob) {
    // Respirer lentement à la place d'un long effort : deux minutes d'un coup, pas trente secondes.
    if (ex.id === "respiration" && out.split) return { sets: 1, sec: 120, split: true };
    if (d.reps) out.reps = d.reps;
    if (isNum(d.sec)) out.sec = Math.min(d.sec, cap);
    if (isNum(d.m)) out.m = d.m;
    return out;
  }
  // Rien de chiffré : le long effort par défaut d'un cardio à la place d'un cardio tranquille, sinon une série ordinaire.
  const alone = !!old && LASTS.has(old.id) && !(isNum(it.sets) && it.sets > 1) && type === "series";
  const sec = Math.min(t === null ? (lasts && alone ? 1200 : 40) : t >= LONG && !lasts ? 30 : t, cap);
  if (ex.unit === "m") out.m = roundM(sec * paceOf(ex), paceOf(ex));
  // Une tenue est plus dure qu'un mouvement : jamais plus que sa durée de départ (30 s), jamais plus que l'effort prévu.
  else if (ex.unit === "sec") out.sec = Math.max(ex.region === "cardio" ? 20 : 10, roundSec(ex.region === "cardio" ? sec : Math.min(sec, isNum(d.sec) ? d.sec : 30)));
  else {
    const n = Math.max(4, Math.round(sec / 3.5)), [lo, hi] = d.reps || [8, 12];
    out.reps = n >= lo ? [lo, hi] : [Math.max(4, n - 2), n];
  }
  return out;
}

/** Dans une séance courte : un quart d'heure au plus pour un long effort, deux minutes au plus de repos. */
const SHORT_SEC = 900, SHORT_REST = 120;
/**
 * Prescription d'une ligne dans une séance courte (express, version découverte) : « 20 min en tout » doit rester vrai avec
 * vingt minutes de marche ou des repos de trois minutes. Même objet s'il n'y a rien à raccourcir.
 * @param {Item} it @returns {Item}
 */
export function shortItem(it) {
  const t = isNum(it.sec) || isNum(it.m) ? effortSec(it) : null;
  const long = t !== null && t > SHORT_SEC, slow = isNum(it.restSec) && it.restSec > SHORT_REST;
  if (!long && !slow) return it;
  const pace = paceOf(getExercise(it.exerciseId));
  return { ...it, ...(slow ? { restSec: SHORT_REST } : {}), ...(long ? (isNum(it.sec) ? { sec: SHORT_SEC } : { m: roundM(SHORT_SEC * pace, pace) }) : {}) };
}

/** Les blocs au chrono : leur durée se compte en minutes ou en tours, pas en séries. */
export const TIMED = new Set(["amrap", "emom", "intervalles"]);
/** Dans une séance courte, un bloc au chrono tient en douze minutes (une de plus pour s'installer, comme `blockSec`). */
const SHORT_BLOCK = 12;
/**
 * Un bloc au chrono dans une séance courte : le même, en douze minutes au plus (moins de minutes, ou moins d'intervalles, aussi longs).
 * Même objet s'il n'y a rien à raccourcir. @param {Block} b @returns {Block}
 */
export function shortBlock(b) {
  if (!TIMED.has(b.type) || blockSec(b) <= (SHORT_BLOCK + 1) * 60) return b;
  if (b.type !== "intervalles") {
    const per = b.type === "emom" ? Math.max(1, (b.items || []).length) : 1; // « Chaque minute » : des tours entiers
    return { ...b, minutes: Math.max(per, Math.floor(SHORT_BLOCK / per) * per) };
  }
  const { minutes: _m, ...rest } = b, it = (b.items || [])[0], n = isNum(b.rounds) && b.rounds >= 1 ? Math.round(b.rounds) : it && isNum(it.sets) && it.sets >= 1 ? Math.round(it.sets) : 6;
  const sec = (/** @type {number} */ r) => blockSec(/** @type {Block} */ ({ ...rest, rounds: r }));
  let r = n;
  while (r > 1 && sec(r) > (SHORT_BLOCK + 1) * 60) r--;
  return r < n ? /** @type {Block} */ ({ ...rest, rounds: r }) : b;
}

/**
 * « Le plus de tours possible » devient des tours à son rythme, avec une minute pour souffler, dans le même temps (grossesse,
 * séance prudente : jamais contre la montre). Tout autre bloc : le même objet. @param {Block} b @returns {Block}
 */
export function calmBlock(b) {
  if (b.type !== "amrap") return b;
  const { minutes, ...rest } = b, all = (isNum(minutes) && minutes > 0 ? minutes : 10) * 60;
  const tours = (/** @type {number} */ n) => /** @type {Block} */ ({ ...rest, type: "circuit", rounds: n, restSec: 60 });
  let n = 1;
  while (n < 6 && blockSec(tours(n + 1)) <= all) n++;
  return tours(n);
}

/**
 * L'exercice changé par le coach dans l'éditeur (« Changer d'exercice ») : ce qui change avec lui dans la ligne écrite. {} : la
 * prescription vaut telle quelle. Dix minutes de vélo ne deviennent pas dix minutes de planche, ni huit burpees « 8 marches ».
 * @param {Item} it @param {Exercise} ex @param {string} [type] @returns {Record<string, any>}
 */
export function dosePatch(it, ex, type = "series") {
  const d = doseFor(it, ex, type);
  if (!d) return {};
  return { reps: d.reps, sec: d.sec, m: d.m, kg: undefined, pct: undefined, tempo: undefined, ...(d.split || !isNum(it.sets) ? { sets: d.sets } : {}), ...(d.split && !isNum(it.restSec) ? { restSec: d.restSec } : {}) };
}

/* ---------- Programmes déjà adaptés avant cette règle ---------- */

/** Programmes déjà relus. @type {WeakSet<object>} */
const READ = new WeakSet();
/** L'effort par défaut d'un cardio, que l'ancienne adaptation au matériel écrivait à chaque intervalle. @param {Item} it */
const byDefault = it => it.sec === 1200 || it.m === 2000;
/**
 * Un programme adapté au matériel avant ELV-01 et enregistré ainsi : 6 × 200 m de rameur y sont devenus 6 × 20 min de marche. Ces
 * lignes-là, et elles seules, retrouvent le temps d'effort du modèle ; ce que le coach a écrit lui-même reste. Même monde s'il n'y a rien
 * à réparer (chaque programme n'est relu qu'une fois). @template {{ programs?: any[] }} W
 * @param {W} world @param {(id: string) => { sessions?: Session[] }|null} templateOf @returns {W}
 */
export function repairDoses(world, templateOf) {
  let hit = false;
  const list = Array.isArray(world.programs) ? world.programs : [];
  const programs = list.map(p => {
    if (!p || READ.has(p) || !p.clientId || !p.templateId || !Array.isArray(p.sessions)) return p;
    READ.add(p);
    const odd = p.sessions.some((/** @type {Session} */ s) => ((s && s.blocks) || []).some(b => ((b && b.items) || []).some(it => it && byDefault(it))));
    const t = odd ? templateOf(p.templateId) : null;
    if (!t) return p;
    const was = new Map((t.sessions || []).flatMap(s => (s.blocks || []).flatMap(b => (b.items || []).map(it => /** @type {[string, Item]} */ ([it.id, it])))));
    let mine = false;
    const sessions = p.sessions.map((/** @type {Session} */ s) => ({ ...s, blocks: (s.blocks || []).map(b => ({ ...b, items: (b.items || []).map(it => {
      const o = byDefault(it) && was.get(it.id), ex = o && o.exerciseId !== it.exerciseId ? getExercise(it.exerciseId) : null, sec = o ? effortSec(o) : null;
      const d = o && ex && sec !== null && sec < LONG ? doseFor(o, ex, b.type) : null;
      if (!d) return it;
      mine = true;
      const { reps, sec: long, m, ...rest } = it;
      void reps; void long; void m;
      return { ...rest, ...(d.reps ? { reps: d.reps } : {}), ...(d.sec ? { sec: d.sec } : {}), ...(d.m ? { m: d.m } : {}) };
    }) })) }));
    if (!mine) return p;
    hit = true;
    return { ...p, sessions };
  });
  return hit ? { ...world, programs } : world;
}

/* ---------- La durée de la séance vraiment construite ---------- */

/** Durée écrite d'une séance du programme, en secondes (une séance ne change jamais : gardée en mémoire). @type {WeakMap<object, number>} */
const WRITTEN = new WeakMap();
/** @param {Block[]|undefined} blocks */
const secsOf = blocks => (Array.isArray(blocks) ? blocks : []).reduce((t, b) => t + (b && typeof b === "object" ? blockSec(b) : 0), 0);

/**
 * Durée d'une séance telle qu'elle est construite aujourd'hui, en minutes, à 5 près : les mêmes règles que celle du
 * programme (`blockSec`), sur les blocs qui se feront vraiment (exercices remplacés ou retirés, une série de moins). Une
 * durée fixée par le coach bouge dans la même proportion.
 * @param {Session} session @param {Block[]} built @returns {number}
 */
export function builtMinutes(session, built) {
  let was = WRITTEN.get(session);
  if (was === undefined) WRITTEN.set(session, (was = secsOf(session.blocks)));
  const now = secsOf(built);
  const fixed = isNum(session.minutes) && session.minutes > 0 && was > 0;
  return Math.max(5, Math.round((fixed ? sessionMinutes(session) * now / was : now / 60) / 5) * 5);
}
