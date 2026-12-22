// @ts-check
/**
 * Les habitudes d'un élève (« Boire 1,5 L d'eau », « Dormir 7 h ») : huit au plus, choisies par son coach, ou par l'élève qui
 * s'entraîne seul ; cochées d'un toucher, chaque jour. Ce module les range, les compte et dit ce qui change ; il n'écrit rien
 * (`updateClient`, `setHabit`). Une habitude retirée garde ses jours passés : remise, elle les retrouve.
 */
import { arr } from "./ops.js";
import { clientOf, daysOf, todayOf } from "./util.js";
import { coachDaysOf } from "./shared.js";
import { clean, joinFr } from "../lib/format.js";
import { addDays } from "../lib/dates.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */

/** Au-delà, plus personne ne les coche ; et un libellé tient sur deux lignes d'un petit téléphone. */
export const HABIT_MAX = 8, HABIT_LEN = 60;
/** Deux façons d'écrire la même habitude (« Dormir 7h », « dormir 7 h »). @param {string} h */
const sameKey = h => h.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
/** @param {string} a @param {string} b */
export const sameHabit = (a, b) => sameKey(a) === sameKey(b);

/** Une liste propre : textes courts, sans doublon, huit au plus. @param {unknown} list @returns {string[]} */
export function cleanHabits(list) {
  /** @type {string[]} */
  const out = [];
  for (const v of Array.isArray(list) ? list : []) {
    const h = typeof v === "string" ? clean(v, HABIT_LEN) : "";
    if (h && !out.some(x => sameHabit(x, h))) out.push(h);
  }
  return out.slice(0, HABIT_MAX);
}

/** @param {Client|null|undefined} c @returns {string[]} */
export const habitsOf = c => arr(c && c.habits).filter(h => typeof h === "string" && !!h.trim());

/**
 * Où en est chaque habitude : les sept derniers jours, du plus ancien à aujourd'hui (`days`), et combien sont cochés (`done`). `ever` :
 * cochée au moins une fois, un jour. `coach` : ce que son coach en voit (rien, si l'élève ne partage pas ses repas et ses habitudes).
 * @param {World} w @param {string} clientId @param {number} now @param {{ coach?: boolean }} [opts]
 * @returns {{ habit: string, days: boolean[], done: number, ever: boolean }[]}
 */
export function habitWeek(w, clientId, now, { coach = false } = {}) {
  const c = clientOf(w, clientId);
  if (!c) return [];
  const days = coach ? coachDaysOf(w, clientId) : daysOf(w, clientId), today = todayOf(c, now);
  const on = (/** @type {any} */ d, /** @type {string} */ h) => !!d && !!d.habits && d.habits[h] === true;
  return habitsOf(c).map(h => {
    const week = [6, 5, 4, 3, 2, 1, 0].map(k => on(days[addDays(today, -k)], h));
    return { habit: h, days: week, done: week.filter(Boolean).length, ever: Object.values(days).some(d => on(d, h)) };
  });
}

/**
 * Les habitudes d'une semaine en une phrase, pour le bilan : « Habitudes : « Boire 1,5 L d'eau » 5 jours, « Marcher 30 min » 3 jours. »,
 * et ce qui n'a pas été coché. @param {{ habit: string, days: number }[]} list
 */
export function habitsLine(list) {
  const on = arr(list).filter(h => h && h.days > 0), off = arr(list).filter(h => h && !h.days);
  if (!on.length) return "";
  const said = on.slice(0, 4).map(h => `« ${h.habit} » ${h.days} ${h.days > 1 ? "jours" : "jour"}`), more = on.length - said.length;
  return `Habitudes cochées : ${said.join(", ")}${more > 0 ? ` et ${more} ${more > 1 ? "autres" : "autre"}` : ""}.${off.length ? ` Pas ${off.length > 1 ? "cochées" : "cochée"} : ${off.slice(0, 4).map(h => `« ${h.habit} »`).join(", ")}.` : ""}`;
}

/**
 * Les habitudes que ce coach donne à d'autres élèves, de la plus donnée à la moins donnée : à proposer d'abord.
 * @param {World} w @param {string} [exceptId] l'élève dont on choisit les habitudes @returns {string[]}
 */
export function habitsUsed(w, exceptId) {
  /** @type {{ text: string, n: number }[]} */
  const list = [];
  for (const c of arr(w && w.clients)) {
    if (!c || c.id === exceptId) continue;
    for (const h of cleanHabits(habitsOf(c))) { const x = list.find(y => sameHabit(y.text, h)); if (x) x.n++; else list.push({ text: h, n: 1 }); }
  }
  return list.sort((a, b) => b.n - a.n).map(x => x.text);
}

/** Ce qui change dans la liste, en mots pour l'élève ; vide : rien. @param {string[]} was @param {string[]} next @returns {string[]} */
export function habitChanges(was, next) {
  const more = next.filter(h => !was.includes(h)), less = was.filter(h => !next.includes(h)), q = (/** @type {string[]} */ l) => joinFr(l.map(h => `« ${h} »`));
  return [
    ...(more.length ? [`${more.length > 1 ? "de nouvelles habitudes" : "une nouvelle habitude"} à cocher chaque jour, ${q(more)}`] : []),
    ...(less.length ? [`${q(less)} ${less.length > 1 ? "ne sont plus" : "n'est plus"} dans tes habitudes`] : []),
  ];
}
