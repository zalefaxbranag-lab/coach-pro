// @ts-check
/* « Plus tard » : un conseil refermé se tait quelques jours. Rangé sur cet appareil, hors du suivi. */
import { LS_PREFIX } from "../../config.js";

const HUSH_KEY = `${LS_PREFIX}plus-tard`, DAY = 864e5;
/** @returns {Record<string, number>} */
function read() { try { const v = JSON.parse(localStorage.getItem(HUSH_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } }

/** Ce conseil se tait `days` jours (jamais moins que ce qui était déjà prévu). @param {string} kind @param {number} days */
export function hush(kind, days) {
  const all = read(), to = Math.max(Date.now() + days * DAY, typeof all[kind] === "number" ? all[kind] : 0);
  try { localStorage.setItem(HUSH_KEY, JSON.stringify({ ...all, [kind]: to })); } catch { /* stockage plein : il reviendra */ }
}
/** Se tait-il encore ? @param {string} kind */
export const hushed = kind => { const t = read()[kind]; return typeof t === "number" && t > Date.now(); };
