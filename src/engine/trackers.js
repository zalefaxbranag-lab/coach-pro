// @ts-check
/**
 * Ce qu'on suit au jour le jour, choisi par l'élève ou par son coach : de l'eau, des cafés, des légumes, des pas, sa faim, n'importe quoi.
 * Un toucher par chose. `trackers` se partage comme les repas ; `ownTrackers` ne quitte jamais les appareils de l'élève (src/sync/proj.js),
 * et ses valeurs non plus (`day.own`). Un suivi retiré garde son historique. Pur.
 */
import { setClient, setDay } from "../lib/store.js";
import { clean, plural } from "../lib/format.js";
import { arr, newId } from "./ops.js";
import { clientOf, daysOf, dn, kn, isKey, isNum, num, todayOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Tracker} Tracker */
/** Un suivi, un jour donné : `share` part du but (0 à 1 ; un maximum dépassé reste à 1), `done` but atteint, `over` maximum dépassé.
 * @typedef {Tracker & { priv:boolean, value:number|null, share:number, done:boolean, over:boolean, txt:string }} Tracked */

/** Douze suivis au plus : au-delà, on ne remplit plus rien. */
export const TRACKERS_MAX = 12;
/** Au plus, une note de 1 à 5 ; un compte, 99 ; un nombre, 100 000 (des pas). */
const TOP = { note: 5, compte: 99, nombre: 100000 };
export const ICONS = ["droplet", "leaf", "coffee", "wine", "pill", "footprints", "smile", "apple", "moon", "heart", "flame", "sun", "bed", "target"];

/** Ce que l'app propose, d'un toucher. Le but reste modifiable. @type {readonly Omit<Tracker, "id"|"by">[]} */
export const TRACKER_IDEAS = Object.freeze([
  { name: "Eau", icon: "droplet", kind: "compte", unit: "verre", goal: 6 },
  { name: "Fruits et légumes", icon: "leaf", kind: "compte", unit: "portion", goal: 5 },
  { name: "Café", icon: "coffee", kind: "compte", unit: "tasse", goal: 3, max: true },
  { name: "Alcool", icon: "wine", kind: "compte", unit: "verre", goal: 2, max: true },
  { name: "Compléments", icon: "pill", kind: "compte", unit: "prise", goal: 1 },
  { name: "Pas", icon: "footprints", kind: "nombre", unit: "pas", goal: 8000, step: 1000 },
  { name: "Faim", icon: "apple", kind: "note" },
  { name: "Digestion", icon: "smile", kind: "note" },
]);

/** @param {string} t */
const flat = t => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Ses suivis en cours, ceux du coach d'abord ; `priv` : gardé pour l'élève. @param {Client|null|undefined} c @returns {(Tracker & { priv:boolean })[]} */
export function trackersOf(c) {
  const l = [...arr(c && c.trackers).map(t => ({ ...t, priv: false })), ...arr(c && c.ownTrackers).map(t => ({ ...t, priv: true }))].filter(t => t && t.id && t.name && !t.off);
  return l.sort((a, b) => Number(b.by === "coach") - Number(a.by === "coach"));
}
/** Les idées pas encore suivies. @param {Client|null|undefined} c */
export function ideasLeft(c) {
  const had = new Set(trackersOf(c).map(t => flat(t.name)));
  return TRACKER_IDEAS.filter(t => !had.has(flat(t.name)));
}
/** Pas d'un toucher. @param {Tracker} t */
export const stepFor = t => (t.kind === "nombre" ? t.step || 1 : 1);
const NOTE_WORDS = ["", "Très bas", "Bas", "Moyen", "Haut", "Très haut"];
/** « 4 verres », « 8 000 pas », « Moyen ». @param {Tracker} t @param {number|null} v */
export function saidValue(t, v) {
  if (t.kind === "note") return v ? NOTE_WORDS[v] : "";
  if (v === null) return "";
  return t.unit ? (t.unit === "pas" ? `${num(v, 0)} pas` : plural(v, t.unit)) : num(v, 0);
}
/** « 4 sur 6 », « 2 sur 3 max ». @param {Tracker} t @param {number|null} v */
function goalTxt(t, v) {
  if (t.kind === "note" || !t.goal) return saidValue(t, v);
  const n = v || 0;
  return t.max ? `${num(n, 0)} sur ${num(t.goal, 0)} max` : n >= t.goal ? saidValue(t, n) : `${num(n, 0)} sur ${num(t.goal, 0)}`;
}
/** @param {Tracker & { priv:boolean }} t @param {Day|undefined} day @returns {Tracked} */
function read(t, day) {
  const v = ((t.priv ? day && day.own : day && day.track) || {})[t.id], value = isNum(v) ? v : null, n = value || 0;
  const share = t.kind === "note" ? n / 5 : t.goal ? Math.min(1, n / t.goal) : n > 0 ? 1 : 0;
  return { ...t, value, share, done: t.kind === "note" ? n > 0 : t.max ? value !== null && n <= (t.goal || 0) : n > 0 && n >= (t.goal || 1), over: !!t.max && !!t.goal && n > t.goal, txt: goalTxt(t, value) };
}
/** Ses suivis d'un jour. @param {World} w @param {string} clientId @param {string} date @returns {Tracked[]} */
export function trackedOn(w, clientId, date) {
  const c = clientOf(w, clientId), day = daysOf(w, clientId)[date];
  return trackersOf(c).map(t => read(t, day));
}
/** Les `n` derniers jours d'un suivi, le plus ancien d'abord. @param {World} w @param {string} clientId @param {string} id @param {string} to @param {number} [n]
 * @param {Record<string, Day>} [seen] les journées à lire (celles que le coach voit) @returns {{ date:string, value:number|null }[]} */
export function trackSeries(w, clientId, id, to, n = 14, seen) {
  const t = trackersOf(clientOf(w, clientId)).find(x => x.id === id), days = seen || daysOf(w, clientId), end = dn(to);
  if (!t) return [];
  return Array.from({ length: n }, (_, i) => { const date = kn(end - n + 1 + i); return { date, value: read(t, days[date]).value }; });
}

/** @param {any} t @returns {Omit<Tracker, "id"|"by">|null} */
function cleanTracker(t) {
  const said = clean(t && t.name, 30), name = said.charAt(0).toUpperCase() + said.slice(1), kind = /** @type {Tracker["kind"]} */ (t && ["compte", "nombre", "note"].includes(t.kind) ? t.kind : "compte");
  if (!name || !/[\p{L}\d]/u.test(name)) return null;
  const unit = clean(t.unit, 12).toLowerCase(), goal = isNum(t.goal) && t.goal > 0 && t.goal <= TOP[kind] ? Math.round(t.goal) : 0, step = isNum(t.step) && t.step > 0 && t.step <= 10000 ? Math.round(t.step) : 0;
  return { name, kind, icon: ICONS.includes(t.icon) ? t.icon : "target", ...(unit && kind !== "note" ? { unit } : {}), ...(goal && kind !== "note" ? { goal } : {}), ...(goal && t.max === true && kind !== "note" ? { max: true } : {}), ...(step > 1 && kind === "nombre" ? { step } : {}) };
}
/** @param {(w:World, a:any, now:number, c:Client) => World} fn @returns {(w:World, a:any, now:number) => World} */
const cmd = fn => (w, a, now) => {
  const c = w && a && isNum(now) ? clientOf(w, a.clientId) : null;
  return c ? fn(w, a, now, c) : w;
};
/** Où vit un suivi. @param {Client} c @param {string} id @returns {'trackers'|'ownTrackers'|null} */
const homeOf = (c, id) => (arr(c.trackers).some(t => t && t.id === id) ? "trackers" : arr(c.ownTrackers).some(t => t && t.id === id) ? "ownTrackers" : null);

/** Suit une chose de plus : `{ clientId, tracker, by?: 'coach'|'eleve', priv? }`. Déjà suivie sous ce nom : rien. Retirée avant : elle revient, avec son historique. */
export const addTracker = cmd((w, a, now, c) => {
  const t = cleanTracker(a.tracker), by = a.by === "coach" ? "coach" : "eleve", home = a.priv === true && by === "eleve" ? "ownTrackers" : "trackers";
  if (!t || trackersOf(c).length >= TRACKERS_MAX || trackersOf(c).some(x => flat(x.name) === flat(t.name))) return w;
  const list = arr(c[home]), old = list.find(x => x && x.off && flat(x.name) === flat(t.name) && x.kind === t.kind);
  if (old) return setClient(w, c.id, x => ({ ...x, [home]: list.map(y => (y === old ? { ...t, id: old.id, by } : y)) }));
  const id = newId(a.id, "suivi", c.id, now, x => [...arr(c.trackers), ...arr(c.ownTrackers)].some(y => y && y.id === x));
  return setClient(w, c.id, x => ({ ...x, [home]: [...list, { ...t, id, by }] }));
});
/** Change le nom, le but ou l'unité : `{ clientId, id, patch }`. La sorte ne change pas : l'historique resterait illisible. */
export const editTracker = cmd((w, a, _now, c) => {
  const home = homeOf(c, a.id);
  if (!home) return w;
  const old = arr(c[home]).find(x => x.id === a.id), t = old && cleanTracker({ ...old, ...(a.patch || {}), kind: old.kind });
  if (!old || !t || trackersOf(c).some(x => x.id !== old.id && flat(x.name) === flat(t.name))) return w;
  const next = { ...t, id: old.id, by: old.by };
  return JSON.stringify(next) === JSON.stringify(old) ? w : setClient(w, c.id, x => ({ ...x, [home]: arr(c[home]).map(y => (y.id === old.id ? next : y)) }));
});
/** N'y pense plus : `{ clientId, id }`. Ce qui a été noté reste. */
export const removeTracker = cmd((w, a, _now, c) => {
  const home = homeOf(c, a.id);
  return home ? setClient(w, c.id, x => ({ ...x, [home]: arr(c[home]).map(t => (t.id === a.id ? { ...t, off: true } : t)) })) : w;
});
/** Note une valeur : `{ clientId, id, value, date? }` ; null l'efface. Jusqu'à sept jours en arrière. */
export const setTrack = cmd((w, a, now, c) => {
  const t = trackersOf(c).find(x => x.id === a.id), today = todayOf(c, now), date = a.date || today;
  if (!t || !isKey(date) || date > today || dn(today) - dn(date) > 7) return w;
  const f = t.priv ? "own" : "track", v = a.value === null ? null : isNum(a.value) ? Math.max(0, Math.min(TOP[t.kind], Math.round(a.value))) : undefined;
  if (v === undefined || (t.kind === "note" && v === 0)) return w;
  return setDay(w, c.id, date, d => {
    const { [t.id]: had, ...rest } = d[f] || {};
    if ((v === null && had === undefined) || had === v) return d;
    const all = v === null ? rest : { ...rest, [t.id]: v }, { [f]: _, ...day } = d;
    return /** @type {Day} */ (Object.keys(all).length ? { ...day, [f]: all } : day);
  });
});
