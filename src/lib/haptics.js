// @ts-check
/** Retours haptiques discrets si disponibles (Android ; iOS les ignore sans erreur). @param {'tap'|'ok'|'warn'} [kind] */
export function haptic(kind = "tap") {
  try {
    const v = /** @type {any} */ (navigator).vibrate;
    if (typeof v === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches) v.call(navigator, kind === "ok" ? [12, 40, 12] : kind === "warn" ? [30, 50, 30] : 8);
  } catch { /* rien */ }
}
