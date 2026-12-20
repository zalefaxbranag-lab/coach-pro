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
/** pluriel simple : plural(3, "séance") → « 3 séances » ; accordé au nombre affiché (1,4 → « 1 séance »). @param {number} n @param {string} one @param {string} [many] */
export const plural = (n, one, many) => {
  const t = fmt(0, 0).format(n), v = Math.abs(Number(t.replace(/[^\d]/g, "")));
  return `${t} ${v > 1 || v === 0 ? many ?? `${one}s` : one}`;
};
/** Mot sans le nombre. @param {number} n @param {string} one @param {string} [many] */
export const pluralWord = (n, one, many) => (n > 1 || n === 0 ? many ?? `${one}s` : one);
/** Liste « a, b et c ». @param {string[]} items */
export function joinFr(items) {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join("");
  return `${a.slice(0, -1).join(", ")} et ${a[a.length - 1]}`;
}
/** Première lettre en capitale. @param {string} s */
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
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
/** Lit un nombre écrit à la française (« 72,5 », « 1/2 »). @param {unknown} v */
export function parseNum(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  const s = String(v ?? "").trim().replace(/\s/g, "").replace(",", ".");
  const fr = s.match(/^(\d+)\/(\d+)$/);
  if (fr) return Number(fr[2]) ? Number(fr[1]) / Number(fr[2]) : NaN;
  return s === "" ? NaN : Number(s);
}
