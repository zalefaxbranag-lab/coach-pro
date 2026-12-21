// @ts-check
/* Affichage : thème (clair/sombre/auto), taille du texte et couleur d'accent du coach. Préférences dans localStorage
   « elan1.theme » et « elan1.text-size ». */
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
/** Thème, et taille du texte choisie (au démarrage de l'app). @param {ThemePref} [p] */
export function applyTheme(p = themePref()) {
  const dark = p === "sombre" || (p === "auto" && !!darkQuery()?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.setAttribute("content", dark ? "#0A0B0F" : "#F2F3F6");
  applyTextSize();
}

/* ---------- Taille du texte (ED-13) ----------
   Une fois l'app sur l'écran d'accueil, plus de menu « aA » du navigateur : l'agrandissement se règle dans Moi →
   Affichage. Tout l'écran de l'élève s'agrandit (`zoom` de .screen.text-scale, styles.css ; espaces élève, app.js) :
   textes, marges et cibles ensemble. */
/** @typedef {'normale'|'grande'|'tres-grande'} TextSizePref */
const TEXT_KEY = `${LS_PREFIX}text-size`;
/** Agrandissement de chaque taille. @type {Record<TextSizePref, number>} */
export const TEXT_SCALE = { normale: 1, grande: 1.12, "tres-grande": 1.25 };
/** Largeur utile minimale (px CSS) une fois agrandi : celle du plus petit téléphone pris en charge (iPhone SE 1re
 * génération). L'écran agrandi n'est jamais plus étroit : la mise en page tient comme sur ce téléphone. À 320 px, le
 * texte ne grandit donc pas (agrandi, l'écran de séance ne laisse plus voir la série pendant le repos) : Moi →
 * Affichage le dit tel quel (`textSizeNote`, P2-6). */
export const TEXT_MIN_WIDTH = 320;
/** @returns {TextSizePref} */
export function textSizePref() {
  try { const v = localStorage.getItem(TEXT_KEY); return v === "grande" || v === "tres-grande" ? v : "normale"; } catch { return "normale"; }
}
/** @param {TextSizePref} p */
export function setTextSizePref(p) {
  try { if (p === "normale") localStorage.removeItem(TEXT_KEY); else localStorage.setItem(TEXT_KEY, p); } catch { /* rien */ }
  applyTextSize(p);
}
/**
 * Agrandissement appliqué (pur) : celui de la taille choisie, plafonné pour garder au moins `TEXT_MIN_WIDTH` de largeur
 * utile (écran étroit : un peu moins d'agrandissement, jamais une mise en page qui déborde).
 * @param {string} pref @param {number} width largeur de la fenêtre (px CSS)
 */
export function textZoom(pref, width) {
  const want = TEXT_SCALE[/** @type {TextSizePref} */ (pref)] || 1;
  if (!(width > 0)) return want;
  return Math.max(1, Math.min(want, Math.floor((width / TEXT_MIN_WIDTH) * 100) / 100));
}
/**
 * Écran trop étroit pour tout agrandir : les textes à lire (consignes, fiches, cartes) grandissent quand même, de ce qui
 * manque pour atteindre la taille choisie (`--read-zoom`, styles des vues élève). Ils passent à la ligne : rien ne
 * déborde. 1 quand l'écran entier grandit déjà comme demandé.
 * @param {string} pref @param {number} width largeur de la fenêtre (px CSS)
 */
export function readZoom(pref, width) {
  const want = TEXT_SCALE[/** @type {TextSizePref} */ (pref)] || 1;
  const r = Math.round((want / textZoom(pref, width)) * 100) / 100;
  return r > 1.01 ? r : 1;
}
let followsWidth = false;
/** Applique la taille du texte (et la suit quand la fenêtre change de largeur : rotation, mode présentation). @param {TextSizePref} [p] */
export function applyTextSize(p = textSizePref()) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const width = typeof innerWidth === "number" ? innerWidth : 0;
  const z = textZoom(p, width);
  if (z > 1) root.style.setProperty("--ui-zoom", String(z)); else root.style.removeProperty("--ui-zoom");
  const r = readZoom(p, width);
  if (r > 1) root.style.setProperty("--read-zoom", String(r)); else root.style.removeProperty("--read-zoom");
  if (!followsWidth && typeof addEventListener === "function") {
    followsWidth = true;
    addEventListener("resize", () => applyTextSize());
  }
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
/** Contraste WCAG entre deux couleurs « #RRGGBB » (1 à 21). @param {string} a @param {string} b */
export function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Mélange sRGB, comme `color-mix(in srgb, a p, b)`. @param {string} a @param {string} b @param {number} p 0..1 */
export function mixHex(a, b, p) {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const ch = [16, 8, 0].map(s => Math.round(((x >> s) & 255) * p + ((y >> s) & 255) * (1 - p)));
  return `#${ch.map(v => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}
const INK_DARK = "#0E1117";
// Fonds de styles.css sur lesquels s'écrit le texte couleur d'accent (clair : --bg, --surface-3 ; sombre : --bg, --surface, --surface-3).
const LIGHT = ["#F2F3F6", "#EBEDF2"], DARK = ["#0A0B0F", "#14161C", "#252934"];
/**
 * Plus grande part d'accent (en %, de `from` vers le bas, par pas de 2) mélangée à `other` qui reste lisible
 * (≥ 4,5:1) sur tous les `grounds`.
 * @param {string} c @param {string} other @param {number} from @param {string[]} grounds
 */
export function readableMix(c, other, from, grounds) {
  for (let p = from; p > 20; p -= 2) {
    const t = mixHex(c, other, p / 100);
    if (grounds.every(g => contrast(t, g) >= 4.5)) return p;
  }
  return 20;
}
/**
 * Couleurs dérivées de l'accent, toutes lisibles (WCAG AA) :
 * - `--accent-ink` : texte sur l'accent, blanc ou presque noir, celui qui contraste le plus (Émeraude, Corail et Rose
 *   passent en encre sombre) ;
 * - `--accent-fill` : fond plein sous cette encre (boutons principaux, pastilles), ≥ 4,5:1 avec elle ;
 * - `--accent-deep` : fin des dégradés (cartes « héros », logo), plus sombre sous une encre blanche, l'accent même sous
 *   une encre sombre (sinon l'encre sombre se perd dans le coin foncé) ;
 * - `--accent-light` / `--accent-glow` : début du dégradé des cartes « héros » et halo de leur coin : éclaircis sous une
 *   encre sombre, ni l'un ni l'autre sous une encre blanche (le fond plein, aucun halo), qui y perdrait son contraste ;
 * - `--accent-veil` : voile des pastilles posées sur ces cartes, à l'opposé de l'encre (assombrit sous le blanc, éclaircit
 *   sous l'encre sombre) : le texte de la pastille garde au moins le contraste de la carte ;
 * - `--accent-mix` / `--accent-mix-d` : part d'accent du texte couleur d'accent (`--accent-text`), en clair et en
 *   sombre, pour qu'il reste ≥ 4,5:1 sur les fonds de l'app, accent pâle compris.
 * @param {string} c
 */
export function accentVars(c) {
  const white = contrast(c, "#FFFFFF") >= contrast(c, INK_DARK);
  const ink = white ? "#FFFFFF" : INK_DARK;
  // Fond plein sous l'encre (boutons, pastilles) : l'accent, foncé (ou éclairci) juste assez pour 4,5:1 si besoin
  // (Bleu : 4,499 → à peine foncé ; une couleur libre de valeur moyenne : un peu plus).
  let fill = c;
  for (let p = 98; contrast(fill, ink) < 4.5 && p >= 50; p -= 2) fill = mixHex(c, white ? "#000000" : "#FFFFFF", p / 100);
  return {
    "--accent-ink": ink,
    "--accent-fill": fill,
    "--accent-deep": white ? mixHex(c, "#000000", 0.72) : c,
    "--accent-light": white ? fill : mixHex(fill, "#FFFFFF", 0.86),
    "--accent-glow": white ? "transparent" : "rgba(255, 255, 255, .22)",
    "--accent-veil": white ? "rgba(0, 0, 0, .14)" : "rgba(255, 255, 255, .26)",
    "--accent-mix": `${readableMix(c, "#000000", 80, [...LIGHT, mixHex(c, LIGHT[0], 0.11)])}%`,
    "--accent-mix-d": `${readableMix(c, "#FFFFFF", 62, [...DARK, mixHex(c, DARK[1], 0.17)])}%`,
  };
}
/** Applique la couleur du coach et ses couleurs dérivées (`accentVars`). @param {string|null|undefined} color */
export function applyAccent(color) {
  const c = isHex(color) ? /** @type {string} */ (color) : DEFAULT_ACCENT;
  const root = document.documentElement.style;
  root.setProperty("--accent", c);
  for (const [k, v] of Object.entries(accentVars(c))) root.setProperty(k, v);
}
