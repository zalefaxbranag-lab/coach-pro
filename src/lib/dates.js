// @ts-check
/**
 * Dates sans surprise. Une « journée » commence à 4 h (une saisie à 1 h du matin compte pour la veille).
 * Les clés de jour sont 'AAAA-MM-JJ' dans le fuseau de l'élève ; l'arithmétique sur les clés se fait en UTC
 * (calendrier pur, donc insensible aux changements d'heure).
 */
export const DAY_START = 4;
const MS_DAY = 86400000;
/** @type {Map<string, Intl.DateTimeFormat>} */
const fmtCache = new Map();
function partsFmt(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  return f;
}
/** Composantes locales d'un instant dans un fuseau. @param {number} ts @param {string} tz */
export function partsIn(ts, tz) {
  /** @type {Record<string, number>} */
  const o = {};
  for (const p of partsFmt(tz).formatToParts(new Date(ts))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour === 24 ? 0 : o.hour, mi: o.minute, s: o.second };
}
/** Décalage du fuseau en minutes à cet instant (Paris en hiver : 60). @param {number} ts @param {string} tz */
export function tzOffset(ts, tz) {
  const p = partsIn(ts, tz);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ts / 1000) * 1000) / 60000);
}
const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
/** @param {number} y @param {number} m @param {number} d */
export const keyOfYMD = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
/** Clé de la journée (qui commence à 4 h) contenant l'instant ts. @param {number} ts @param {string} tz */
export function dayKey(ts, tz) {
  const p = partsIn(ts, tz);
  const k = keyOfYMD(p.y, p.m, p.d);
  return p.h < DAY_START ? addDays(k, -1) : k;
}
/** Clé calendaire (sans la règle des 4 h). @param {number} ts @param {string} tz */
export function calendarKey(ts, tz) {
  const p = partsIn(ts, tz);
  return keyOfYMD(p.y, p.m, p.d);
}
/** @param {string} key */
export function keyToUTC(key) {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}
/** @param {number} ms */
function utcToKey(ms) {
  const d = new Date(ms);
  return keyOfYMD(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}
/** @param {string} key @param {number} n */
export const addDays = (key, n) => utcToKey(keyToUTC(key) + n * MS_DAY);
/** Nombre de jours de a à b (b - a). @param {string} a @param {string} b */
export const diffDays = (a, b) => Math.round((keyToUTC(b) - keyToUTC(a)) / MS_DAY);
/** 1 = lundi … 7 = dimanche. @param {string} key */
export function weekday(key) {
  const w = new Date(keyToUTC(key)).getUTCDay();
  return w === 0 ? 7 : w;
}
/** Lundi de la semaine de cette clé. @param {string} key */
export const mondayOf = key => addDays(key, 1 - weekday(key));
/** Liste des clés de a à b inclus. @param {string} a @param {string} b */
export function range(a, b) {
  const out = [];
  for (let k = a; k <= b; k = addDays(k, 1)) out.push(k);
  return out;
}
/** @param {string} key */
export const isKey = key => typeof key === "string" && /^\d{4}-\d{2}-\d{2}$/.test(key) && utcToKey(keyToUTC(key)) === key;
/**
 * Instant correspondant à une heure murale locale de la journée `key` (journée à 4 h : 1 h 30 = le lendemain
 * calendaire). Gère les changements d'heure (heure inexistante → décalée d'une heure).
 * @param {string} key @param {number} h @param {number} mi @param {string} tz
 */
export function tsAt(key, h, mi, tz) {
  const cal = h < DAY_START ? addDays(key, 1) : key;
  const [y, m, d] = cal.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let ts = guess - tzOffset(guess, tz) * 60000;
  const off2 = tzOffset(ts, tz);
  ts = guess - off2 * 60000;
  return ts;
}
/** Âge en années pleines à la date du jour. @param {number} birthYear @param {string} todayKey */
export const age = (birthYear, todayKey) => Number(todayKey.slice(0, 4)) - birthYear;

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const JOURS_C = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
/** @param {number} wd 1..7 */
export const dayName = wd => JOURS[wd - 1];
/** @param {number} wd 1..7 */
export const dayShort = wd => JOURS_C[wd - 1];
/** « lundi 21 décembre » @param {string} key */
export function fmtLong(key) {
  const [, m, d] = key.split("-").map(Number);
  return `${JOURS[weekday(key) - 1]} ${d === 1 ? "1er" : d} ${MOIS[m - 1]}`;
}
/** « lun. 21 déc. » @param {string} key */
export function fmtShort(key) {
  const [, m, d] = key.split("-").map(Number);
  return `${JOURS_C[weekday(key) - 1]} ${ord(d)} ${MOIS_C[m - 1]}`;
}
/** « 1er » pour le premier du mois, sinon le nombre. @param {number} d */
function ord(d) { return d === 1 ? "1er" : String(d); }
/** « 21 déc. » @param {string} key */
export function fmtDM(key) {
  const [, m, d] = key.split("-").map(Number);
  return `${ord(d)} ${MOIS_C[m - 1]}`;
}
/** Jour relatif : « aujourd'hui », « hier », « demain », « jeudi », sinon « lun. 21 déc. ». @param {string} key @param {string} today */
export function fmtDayRel(key, today) {
  const n = diffDays(today, key);
  if (n === 0) return "aujourd'hui";
  if (n === -1) return "hier";
  if (n === 1) return "demain";
  if (n > 1 && n < 7) return JOURS[weekday(key) - 1];
  if (n < -1 && n > -7) return `${JOURS[weekday(key) - 1]} dernier`;
  return fmtShort(key);
}
/** « 18 h 05 » @param {number} ts @param {string} tz */
export function fmtTime(ts, tz) {
  const p = partsIn(ts, tz);
  return `${p.h} h ${pad(p.mi)}`;
}
/** Fuseau du téléphone à cet instant (il change en voyage), ou undefined s'il est illisible. @returns {string|undefined} */
export function phoneTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch { return undefined; } }
/** @type {{ tz: string, at: number }|undefined} */
let devTz;
/** Fuseau de l'appareil (repli : Paris), relu au plus une fois par minute : en voyage, il change sans recharger l'app. */
function deviceTz() {
  const t = Date.now();
  if (!devTz || Math.abs(t - devTz.at) > 60000) devTz = { tz: phoneTz() || "Europe/Paris", at: t };
  return devTz.tz;
}
/**
 * Ancienneté : « à l'instant », « il y a 12 min », « il y a 3 h », « hier », « il y a 4 j ». Les jours se comptent au
 * calendrier (fuseau `tz`, celui de l'appareil par défaut) : lundi 20 h vu mercredi 8 h, c'est « il y a 2 j », pas
 * « hier ». La veille reste en heures tant qu'il y a moins de 12 h (« il y a 3 h » à 1 h du matin).
 * @param {number} ts @param {number} now @param {string} [tz]
 */
export function fmtAgo(ts, now, tz) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return "à l'instant";
  const mi = Math.round(s / 60);
  if (mi < 60) return `il y a ${mi} min`;
  const h = Math.min(23, Math.round(mi / 60));
  const zone = tz || deviceTz();
  const d = diffDays(calendarKey(ts, zone), calendarKey(now, zone));
  if (d <= 0 || (d === 1 && mi < 12 * 60)) return `il y a ${h} h`;
  if (d === 1) return "hier";
  if (d < 30) return `il y a ${d} j`;
  return `il y a ${Math.round(d / 30)} mois`;
}
/** Durée « 45 min », « 1 h 10 ». @param {number} min */
export function fmtDuration(min) {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${pad(r)}` : `${h} h`;
}
/** Chrono « 1:05 » @param {number} sec */
export function fmtClock(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}
