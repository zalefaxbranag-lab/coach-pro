// @ts-check
/* Thème (clair/sombre/auto) et couleur d'accent du coach. Préférence dans localStorage « elan1.theme ». */
import { LS_PREFIX, DEFAULT_ACCENT } from "../config.js";

/** @typedef {'auto'|'clair'|'sombre'} ThemePref */
const KEY = `${LS_PREFIX}theme`;
/** @returns {ThemePref} */
export function themePref() {
  try { const v = localStorage.getItem(KEY); return v === "clair" || v === "sombre" ? v : "auto"; } catch { return "auto"; }
}
/** @param {ThemePref} p */
export function setThemePref(p) {
  try { if (p === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, p); } catch { /* rien */ }
  applyTheme(p);
}
const darkQuery = () => { try { return matchMedia("(prefers-color-scheme: dark)"); } catch { return null; } };
/** @param {ThemePref} [p] */
export function applyTheme(p = themePref()) {
  const dark = p === "sombre" || (p === "auto" && !!darkQuery()?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.setAttribute("content", dark ? "#0A0B0F" : "#F2F3F6");
}
/** Suit le réglage du système quand la préférence est « auto ». */
export function watchSystemTheme() {
  const q = darkQuery();
  q?.addEventListener?.("change", () => { if (themePref() === "auto") applyTheme("auto"); });
}
/** Couleur valide « #RRGGBB » ? @param {any} c */
export const isHex = c => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
/** Luminance relative (WCAG). @param {string} hex */
export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
/** Applique la couleur du coach ; l'encre (texte sur l'accent) est blanche ou presque noire selon le contraste. @param {string|null|undefined} color */
export function applyAccent(color) {
  const c = isHex(color) ? /** @type {string} */ (color) : DEFAULT_ACCENT;
  const root = document.documentElement.style;
  root.setProperty("--accent", c);
  // Contraste avec le blanc ≥ 3:1 (gros texte et boutons) → encre blanche, sinon encre sombre.
  root.setProperty("--accent-ink", (1.05 / (luminance(c) + 0.05)) >= 3 ? "#FFFFFF" : "#0E1117");
}
