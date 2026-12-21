// @ts-check
/**
 * « % du max » : la charge d'un exercice prescrit en pourcentage (« 5 × 5 à 75 % du max »), en kilos, pour chaque élève.
 *
 * - Son max (une répétition) : celui que le coach a noté (`client.maxes`, commande `setMax`), sinon estimé d'après ses
 *   séries des six derniers mois sur cet exercice, dans n'importe quelle séance (`provenMax` : formule d'Epley, avec les
 *   répétitions gardées en réserve). Plutôt bas que haut : au-delà de douze répétitions, une série n'en dit pas plus, et
 *   une série sans ressenti compte comme menée au bout.
 * - Une séance isolée, loin au-dessus de toutes les autres (virgule oubliée), n'est pas un max (`SPIKE`).
 * - Deux dernières séances ratées (la plupart des séries sous les répétitions prévues) : le max redescend à ce qu'elles
 *   valent (`tired`), qu'il soit noté ou estimé ; un plan en pourcentage n'écrase personne.
 * - « Avec mon accord » : le max estimé reste celui du début du programme ; la charge ne bouge qu'avec les pourcentages du
 *   plan, jamais seule. `live` : ce que disent ses séances depuis, que le coach peut noter s'il veut que la charge suive.
 * Pur : tout vient des arguments. La charge elle-même : `pctTarget` (engine/progression.js).
 */
import { isNum, shift } from "./util.js";

/** @typedef {import("../lib/types.js").Item} Item */
/** @typedef {import("../lib/types.js").SetLog} SetLog */
/** @typedef {import("../domain/exercises.js").Exercise} Exercise */
/** @typedef {import("./progression.js").HistEntry} HistEntry */
/** @typedef {{ kg:number, at:number }} NotedMax */
/**
 * Max retenu : `kg` ; `by`, noté par le coach ou estimé ; `tired` : abaissé après deux séances ratées ; `live` : ce que
 * ses séances donnent maintenant, quand c'est différent (max noté, ou figé au début du programme).
 * @typedef {{ kg:number, by:'coach'|'estime', tired?:boolean, live?:number }} MaxRef
 */

/** La charge de cet exercice suit-elle un pourcentage du max ? Un exercice chargé de la bibliothèque, en répétitions.
 * @param {Item|null|undefined} it @param {Exercise|null|undefined} ex */
export const byPercent = (it, ex) => !!it && isNum(it.pct) && /** @type {number} */ (it.pct) > 0 && !!ex && ex.load === "charge" && ex.unit === "reps";

/** Répétitions au-delà desquelles une série n'en dit pas plus sur le max. */
const REPS_CAP = 12;
/** Une séance plus de quatre fois au-dessus de la deuxième meilleure : une erreur de saisie, pas un max. */
const SPIKE = 4;
/** Jours d'observation quand l'exercice n'avait jamais été fait avant le programme (« Avec mon accord »). */
const FIRST_DAYS = 14;

/** Répétitions gardées en réserve à la fin d'une série. @param {SetLog} s */
const reserveOf = s => (isNum(s.rir) ? Math.max(0, Math.min(4, /** @type {number} */ (s.rir))) : s.feel === "facile" ? 2 : s.feel === "correct" ? 1 : 0);
/** Formule d'Epley, une répétition étant le max lui-même. @param {number} kg @param {number} reps */
const epley = (kg, reps) => (reps <= 1 ? kg : kg * (1 + Math.min(REPS_CAP, reps) / 30));
/** Max qu'une série prouve, en kg (0 : elle n'en dit rien). @param {SetLog} s */
export const provenMax = s => (s && isNum(s.kg) && /** @type {number} */ (s.kg) > 0 && isNum(s.reps) && /** @type {number} */ (s.reps) >= 1
  ? epley(/** @type {number} */ (s.kg), /** @type {number} */ (s.reps) + reserveOf(s)) : 0);

/**
 * Séance ratée sur cet exercice : au poids le plus lourd, la plupart des séries sont sous les répétitions prévues.
 * @param {HistEntry} h @param {(itemId: string) => number|undefined} lowOf  bas de la fourchette prévue pour une ligne
 */
export function missedReps(h, lowOf) {
  const top = Math.max(0, ...h.sets.map(s => (isNum(s.kg) ? /** @type {number} */ (s.kg) : 0)));
  if (!(top > 0)) return false;
  const at = h.sets.filter(s => s.kg === top);
  const bad = at.filter(s => { const lo = lowOf(s.itemId); return isNum(lo) && (isNum(s.reps) ? /** @type {number} */ (s.reps) : 0) < /** @type {number} */ (lo); }).length;
  return bad * 2 > at.length;
}
/** Ce que vaut une séance ratée : sa meilleure série, une répétition de marge. @param {HistEntry} h */
const worthOf = h => Math.max(0, ...h.sets.map(s => (isNum(s.kg) && isNum(s.reps) ? epley(/** @type {number} */ (s.kg), /** @type {number} */ (s.reps) + 1) : 0)));

/** Meilleur max prouvé par ces séances (0 : aucune), sans la valeur isolée d'une erreur de saisie. @param {HistEntry[]} list */
export function provenOf(list) {
  const v = list.map(h => Math.max(0, ...h.sets.map(provenMax))).filter(x => x > 0).sort((a, b) => b - a);
  return v.length > 1 && v[0] > v[1] * SPIKE ? v[1] : v[0] || 0;
}

/**
 * Max de l'élève sur un exercice, ou null (jamais fait avec une charge, rien de noté).
 * @param {NotedMax|null|undefined} noted  max noté par le coach
 * @param {HistEntry[]} hist  séances de référence de cet exercice, toutes lignes confondues, dans l'ordre
 * @param {{ start?: string|null, lowOf?: (itemId: string) => number|undefined }} [opts]  start : premier jour du
 *   programme, quand le max estimé ne doit plus bouger ensuite (« Avec mon accord »)
 * @returns {MaxRef|null}
 */
export function maxRef(noted, hist, opts = {}) {
  const lowOf = opts.lowOf || (() => undefined);
  const live = provenOf(hist);
  const own = !!noted && isNum(noted.kg) && noted.kg > 0;
  let kg = own ? /** @type {NotedMax} */ (noted).kg : live;
  if (!own && opts.start) {
    const start = opts.start;
    const before = provenOf(hist.filter(h => h.date < start));
    if (before) kg = before;
    else {
      const first = hist.find(h => h.sets.some(s => provenMax(s) > 0));
      if (first) { const until = shift(first.date, FIRST_DAYS); kg = provenOf(hist.filter(h => h.date < until)); }
    }
  }
  if (!(kg > 0)) return null;
  /** @type {MaxRef} */
  const out = { kg, by: own ? "coach" : "estime" };
  // Un max noté par le coach l'a été en connaissance de cause : seules les séances d'après comptent contre lui.
  const since = own ? hist.filter(h => h.sets.some(s => isNum(s.at) && s.at > /** @type {NotedMax} */ (noted).at)) : hist;
  const [b, a] = [since[since.length - 1], since[since.length - 2]];
  if (a && b && missedReps(a, lowOf) && missedReps(b, lowOf)) {
    const w = Math.max(worthOf(a), worthOf(b));
    if (w > 0 && w < kg) { out.kg = w; out.tired = true; }
  }
  if (live > 0 && Math.abs(live - kg) >= 1) out.live = live;
  return out;
}
