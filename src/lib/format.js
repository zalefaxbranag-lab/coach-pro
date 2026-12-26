// @ts-check
/** Nombres et mots à la française. */
const nf = new Map();
/** @param {number} min @param {number} max */
function fmt(min, max) {
  const k = `${min}-${max}`;
  let f = nf.get(k);
  if (!f) { f = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: min, maximumFractionDigits: max }); nf.set(k, f); }
  return f;
}
/** 1 234,5 @param {number} n @param {number} [dec] */
export const num = (n, dec = 1) => (Number.isFinite(n) ? fmt(0, dec).format(n) : "—");
/** 72,4 kg @param {number} n */
export const kg = n => (Number.isFinite(n) ? `${fmt(0, 2).format(Math.round(n * 100) / 100)} kg` : "—");
/** 1 250 € · 34,80 € (centimes à deux chiffres, espace insécable avant €) @param {number} n */
export const eur = n => {
  if (!Number.isFinite(n)) return "—";
  const c = Math.round(n * 100) / 100, d = Number.isInteger(c) ? 0 : 2;
  return `${fmt(d, d).format(c)}\u00a0€`;
};
/** 85 % @param {number} ratio 0..1 */
export const pct = ratio => (Number.isFinite(ratio) ? `${Math.round(ratio * 100)} %` : "—");
/** −0,4 / +1,2 / ±0 (signe typographique, choisi d'après le nombre affiché : 0,04 donne « ±0 ») @param {number} n @param {number} [dec] */
export const signed = (n, dec = 1) => {
  if (!Number.isFinite(n)) return "—";
  const t = fmt(0, dec).format(Math.abs(n));
  return `${!/[1-9]/.test(t) ? "±" : n > 0 ? "+" : "−"}${t}`;
};
/** pluriel simple : plural(3, "séance") → « 3 séances » ; zéro reste au singulier (« 0 séance ») ; accordé au nombre affiché (1,4 → « 1 séance »). @param {number} n @param {string} one @param {string} [many] */
export const plural = (n, one, many) => {
  const t = fmt(0, 0).format(n), v = Math.abs(Number(t.replace(/[^\d]/g, "")));
  return `${t} ${v > 1 ? many ?? `${one}s` : one}`;
};
/** Mot sans le nombre. @param {number} n @param {string} one @param {string} [many] */
export const pluralWord = (n, one, many) => (n > 1 ? many ?? `${one}s` : one);
/** Liste « a, b et c », ou « a, b ou c ». @param {string[]} items @param {string} [word] */
export function joinFr(items, word = "et") {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join("");
  return `${a.slice(0, -1).join(", ")} ${word} ${a[a.length - 1]}`;
}
/** Une phrase qui finit par une abréviation n'a qu'un point : « l'arrivée de Julie M.. », « le 21 déc.. ». Les points de suspension restent. @param {string} s */
export const oneDot = s => s.replace(/(?<!\.)\.\.(?!\.)/g, ".");
/** Première lettre en capitale. @param {string} s */
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** Un prénom tapé tout en minuscules (« samuel », « jean-marc ») prend ses majuscules ; tout autre reste comme il est écrit. @param {string} s */
export const properName = s => (s && s === s.toLowerCase() ? s.replace(/(^|[\s'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s);
/** Initiales « LM ». @param {string} first @param {string} [last] */
export const initials = (first, last) => `${(first || "?").trim()[0] || "?"}${(last || "").trim()[0] || ""}`.toUpperCase();
/** Texte sûr et borné (pour titres, noms). @param {unknown} v @param {number} [max] */
export function clean(v, max = 200) {
  return String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}
/** Texte multi-lignes sûr et borné. @param {unknown} v @param {number} [max] */
export function cleanText(v, max = 4000) {
  return String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}
/**
 * Lit un montant en euros tel qu'on le tape, à la française comme à l'anglaise : « 1500 », « 1 500 », « 1.500 »,
 * « 21.000 », « 1,500 », « 1'500 », « 1.500,50 », « 1,500.50 », « 59,90 », « 59.9 », « 1,5 », « 1 500 € ».
 * Un séparateur suivi d'exactement trois chiffres (en groupes réguliers) sépare les milliers ; suivi d'un ou deux
 * chiffres, c'est la virgule des centimes. Tout le reste est refusé (NaN) : lettres, exposant (« 1e3 »), signe moins,
 * fraction, plus de deux décimales, groupes irréguliers (« 1.50.0 »). Le résultat est arrondi au centime.
 * @param {unknown} v @returns {number}
 */
export function parseEuros(v) {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
  const s = String(v ?? "").trim().replace(/^€\s*/, "").replace(/\s*(€|eur|euros?)$/i, "")
    .replace(/[\s\u00a0\u202f\u2009]/g, "").replace(/(\d)['’](?=\d{3}(\D|$))/g, "$1");
  if (!s || !/^[\d.,]+$/.test(s) || !/\d/.test(s)) return NaN;
  const seps = s.replace(/\d/g, "");
  /** @param {string} int @param {string} [dec] */
  const make = (int, dec = "") => {
    const n = Number(`${int || "0"}.${dec || "0"}`);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
  };
  // Deux séparateurs différents : le dernier est celui des centimes, l'autre celui des milliers.
  if (seps.includes(".") && seps.includes(",")) {
    const decSep = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".", thou = decSep === "," ? "." : ",";
    const [int, dec, extra] = s.split(decSep);
    if (extra !== undefined || !/^\d{0,2}$/.test(dec)) return NaN;
    const groups = int.split(thou);
    if (!/^[1-9]\d{0,2}$/.test(groups[0]) || groups.slice(1).some(g => !/^\d{3}$/.test(g))) return NaN;
    return make(groups.join(""), dec);
  }
  if (!seps) return make(s);
  const sep = seps[0], parts = s.split(sep);
  // Milliers : « 1.500 », « 21.000 », « 1,500,000 » (premier groupe sans zéro devant, puis des groupes de trois).
  if (/^[1-9]\d{0,2}$/.test(parts[0]) && parts.length >= 2 && parts.slice(1).every(g => /^\d{3}$/.test(g))) return make(parts.join(""));
  // Centimes : « 59,90 », « 1.5 », « ,5 », « 12, » (saisie en cours) ; « 0,500 » se lit 0,50.
  if (parts.length === 2 && (/^\d{0,2}$/.test(parts[1]) || (/^0?$/.test(parts[0]) && /^\d{3}$/.test(parts[1])))) return make(parts[0], parts[1]);
  return NaN;
}
/** Lit un nombre écrit à la française (« 72,5 », « 1/2 »). @param {unknown} v */
export function parseNum(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const s = String(v ?? "").trim().replace(/\s/g, "").replace(",", ".");
  const fr = s.match(/^(\d+)\/(\d+)$/);
  if (fr) return Number(fr[2]) ? Number(fr[1]) / Number(fr[2]) : NaN;
  return s === "" ? NaN : Number(s);
}
/**
 * Nombre tapé dans un champ, avec ou sans son unité : « 66 kg », « 12 rép. », « 90 kcal » ; des heures (`unit: "h"`) :
 * « 7h30 », « 7 h », « 7:30 ». NaN si ce n'est pas un nombre. @param {unknown} v @param {string} [unit]
 */
export function parseTyped(v, unit = "") {
  if (typeof v === "number") return parseNum(v);
  const s = String(v ?? "").trim();
  if (unit === "h") {
    const m = s.match(/^(\d{1,2})\s*(?:h|:|heures?)\s*(\d{1,2})?\s*(?:min|mn|m)?$/i);
    if (m && Number(m[2] || 0) < 60) return Math.round((Number(m[1]) + Number(m[2] || 0) / 60) * 100) / 100;
  }
  const m = s.match(/^([-+]?\d[\d\s.,/]*?)\s*[a-zà-ÿ%°]+\.?$/i);
  return parseNum(m ? m[1] : s);
}
