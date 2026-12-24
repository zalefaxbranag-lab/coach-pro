// @ts-check
/* La phrase forte de Progrès : une seule, vraie, calculée sur ce qui est noté. Dans l'ordre : plus lourd, plus de répétitions, plus
   longtemps, puis la régularité ; jamais une félicitation sans chiffre, jamais un progrès qui n'y est pas. Pur (ni DOM, ni horloge). */
import * as E from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { fmtSec } from "../../domain/program.js";
import { diffDays, fmtDM } from "../../lib/dates.js";
import { kg as fmtKg, plural } from "../../lib/format.js";
import { monthText, NB } from "./settings-words.js";

/** Se compare : un exercice fait au moins 3 fois, sur au moins 2 semaines, et encore il y a moins de 4 semaines. */
const TIMES = 3, SPREAD = 14, FRESH = 28;
/** « Plus lourd qu'en octobre » : la moyenne des seuls exercices commencés à la même époque (3 semaines). */
const TOGETHER = 21;
/** Sans séance depuis ce nombre de jours : on dit la dernière, pas un rythme. */
const QUIET = 21;

/** @typedef {{ name: string, from: string, to: string, share: number, since: string }} Gain un exercice, avant et maintenant ; `share` : la part d'avant sur maintenant (0 à 1) */
/** @typedef {{ kind: 'debut'|'poids'|'repetitions'|'duree'|'rythme'|'total'|'pause', lead: string, big: string, tail: string, sub: string, gain: Gain|null }} Said la phrase, son chiffre au milieu */
/** @typedef {{ name: string, metric: 'kg'|'reps'|'sec', a: number, b: number, start: string }} Track */

/** « en octobre », « en juin 2025 » ; le même mois : « le 2 déc. ». @param {string} key @param {string} today */
const thenOf = (key, today) => (key.slice(0, 7) === today.slice(0, 7) ? `le ${fmtDM(key)}` : `en ${monthText(key, today)}`);
/** « qu'en octobre », « que le 2 déc. ». @param {string} then */
const than = then => (then[0] === "e" ? `qu'${then}` : `que ${then}`);

/** Les exercices qui se comparent : première fois, et mieux des deux dernières (un jour léger n'efface pas un progrès). @param {Record<string, any>} days @param {string} today @returns {Track[]} */
function tracksOf(days, today) {
  /** @type {Track[]} */
  const out = [];
  for (const x of E.exercisesOf(days, id => getExercise(id)?.name || id)) {
    if (getExercise(x.exerciseId)?.region === "mobilite") continue;
    const s = E.exerciseSeries(days, x.exerciseId), has = (/** @type {'kg'|'reps'|'sec'} */ k) => s.some(p => (p[k] || 0) > 0);
    const metric = has("kg") ? "kg" : has("reps") ? "reps" : has("sec") ? "sec" : null;
    if (!metric) continue;
    const pts = s.filter(p => (p[metric] || 0) > 0), first = pts[0], last = pts[pts.length - 1];
    if (pts.length < TIMES || diffDays(last.date, today) > FRESH || diffDays(first.date, last.date) < SPREAD) continue;
    out.push({ name: x.name, metric, a: /** @type {number} */ (first[metric]), b: Math.max(...pts.slice(-2).map(p => /** @type {number} */ (p[metric]))), start: first.date });
  }
  return out;
}

/** @param {Track} t @param {string} today @returns {Gain} */
function gainOf(t, today) {
  const say = (/** @type {number} */ v) => (t.metric === "kg" ? fmtKg(v) : t.metric === "sec" ? fmtSec(v) : String(v));
  const then = thenOf(t.start, today);
  return { name: t.name, from: say(t.a), to: say(t.b), share: t.a / t.b, since: then[0] === "e" ? then.slice(3) : then };
}

/** Séances qui comptent, de la première à la dernière. @param {Record<string, any>} days */
function sessionsOf(days) {
  const keys = Object.keys(days || {}).sort();
  let n = 0, first = "", last = "";
  for (const k of keys) for (const l of days[k].sessions || []) if (l && E.countsForAgenda(l)) { n++; first = first || k; last = k; }
  return { n, first, last };
}

/**
 * @param {{ days: Record<string, any>, today: string, adherence?: { planned: number, done: number }[], sinceArrival?: boolean, gentle?: boolean }} p
 *   `adherence` : semaines de la plus ancienne à celle d'aujourd'hui ; `sinceArrival` : la première est celle de l'arrivée ; `gentle` :
 *   grossesse ou accouchement récent, porter plus lourd n'est pas le but : la régularité seulement
 * @returns {Said}
 */
export function progressSaid({ days, today, adherence = [], sinceArrival = false, gentle = false }) {
  const { n, first, last } = sessionsOf(days);
  /** @param {Said['kind']} kind @param {string} lead @param {string} big @param {string} tail @param {string} [sub] @param {Gain|null} [gain] @returns {Said} */
  const say = (kind, lead, big, tail, sub = "", gain = null) => ({ kind, lead, big, tail, sub, gain });
  if (n < 2) return n ? say("debut", "Encore ", "une séance", ", et tes premiers progrès arrivent.") : say("debut", "Tes premiers progrès arrivent après ", "2 séances", ".");
  if (diffDays(last, today) > QUIET) return say("pause", "Ta dernière séance date du ", fmtDM(last).replace(/\.$/, ""), ".", "Tu reprends quand tu veux.");
  const tracks = gentle ? [] : tracksOf(days, today);
  const kgs = tracks.filter(t => t.metric === "kg");
  if (kgs.length) {
    const from = kgs.reduce((m, t) => (t.start < m ? t.start : m), kgs[0].start);
    const group = kgs.filter(t => diffDays(from, t.start) <= TOGETHER);
    const pct = Math.round(100 * group.reduce((s, t) => s + (t.b / t.a - 1), 0) / group.length);
    // L'exemple : la plus belle progression, de préférence commencée le même mois que ce que dit la phrase.
    const same = group.filter(t => t.b > t.a && t.start.slice(0, 7) === from.slice(0, 7)), best = (same.length ? same : group).reduce((m, t) => (t.b / t.a > m.b / m.a ? t : m));
    if (pct >= 3 && pct < 100) return say("poids", "Tu portes ", `${pct}${NB}%`, ` plus lourd ${than(thenOf(from, today))}.`, group.length > 1 ? `En moyenne, sur ${group.length} exercices.` : "", gainOf(best, today));
    const more = kgs.reduce((m, t) => (t.b - t.a > m.b - m.a ? t : m), kgs[0]);
    if (more.b > more.a) return say("poids", "Tu portes ", `${fmtKg(more.b - more.a)} de plus`, ` ${than(thenOf(more.start, today))}.`, "", gainOf(more, today));
  }
  const reps = tracks.filter(t => t.metric === "reps" && t.b - t.a >= 2);
  if (reps.length) {
    const best = reps.reduce((m, t) => (t.b - t.a > m.b - m.a ? t : m), reps[0]);
    return say("repetitions", "Tu fais ", `${plural(best.b - best.a, "répétition")} de plus`, ` ${than(thenOf(best.start, today))}.`, "", gainOf(best, today));
  }
  const secs = tracks.filter(t => t.metric === "sec" && t.b - t.a >= 5 && t.b / t.a >= 1.1);
  if (secs.length) {
    const best = secs.reduce((m, t) => (t.b / t.a > m.b / m.a ? t : m), secs[0]);
    return say("duree", "Tu tiens ", `${fmtSec(best.b - best.a)} de plus`, ` ${than(thenOf(best.start, today))}.`, "", gainOf(best, today));
  }
  // Pas de chiffre qui monte : ce qui a été fait. Les 4 dernières semaines finies, comme sur la page « Ma régularité ».
  const weeks = sinceArrival && adherence.length <= 4 ? [] : adherence.slice(-5, -1);
  const done = weeks.reduce((s, a) => s + a.done, 0), planned = weeks.reduce((s, a) => s + a.planned, 0);
  if (done >= 2) return say("rythme", "Tu as fait ", plural(done, "séance"), " en 4 semaines.", planned > done ? `Sur ${planned} prévues.` : planned ? "Toutes celles prévues." : "");
  return say("total", "Déjà ", plural(n, "séance"), ` depuis ${first.slice(0, 7) === today.slice(0, 7) ? `le ${fmtDM(first).replace(/\.$/, "")}` : monthText(first, today)}.`);
}
