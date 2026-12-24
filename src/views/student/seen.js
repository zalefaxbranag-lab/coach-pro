// @ts-check
/* Ce que l'élève a déjà ouvert sur cet appareil : une nouvelle se dit une fois sur Aujourd'hui, puis se tait. Rien n'entre dans son
   espace, rien ne part. Un espace remis à neuf (`createdAt`) oublie ces marques avec le reste. */
import { LS_PREFIX } from "../../config.js";

/** @typedef {import("../../lib/types.js").World} World */

const KEY = `${LS_PREFIX}vu`;
/** @returns {Record<string, string[]>} */
const all = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
/** @param {World} w @param {string} clientId @param {string} what */
const slot = (w, clientId, what) => `${what}:${clientId}:${w.createdAt || 0}`;

/** Les nouvelles déjà ouvertes. @param {World} w @param {string} clientId @param {string} what  « change » : ce qui a changé dans son programme @returns {string[]} */
export function seenIds(w, clientId, what) {
  const v = all()[slot(w, clientId, what)];
  return Array.isArray(v) ? v : [];
}
/** @param {World} w @param {string} clientId @param {string} what @param {string[]} ids */
export function markSeenIds(w, clientId, what, ids) {
  const key = slot(w, clientId, what), old = Object.entries(all()).filter(([k]) => k !== key).slice(-11);
  try { localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(old), [key]: ids.slice(-80) })); } catch { /* stockage refusé : la ligne reviendra à la prochaine ouverture */ }
}
