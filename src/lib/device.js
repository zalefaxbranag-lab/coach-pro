// @ts-check
/* L'appareil et la façon dont l'app est ouverte. Pur (lit seulement `navigator` et `matchMedia`). */

/** L'app est-elle ouverte depuis l'écran d'accueil (et non dans le navigateur) ? */
export function isStandalone() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  try { if (window.matchMedia?.("(display-mode: standalone)").matches) return true; } catch { /* rien */ }
  return /** @type {any} */ (navigator).standalone === true;
}

/**
 * L'app de l'écran d'accueil d'un iPhone ou d'un iPad : la seule à ne rien voir de ce qui est rangé dans le navigateur.
 * (Sur Android et sur ordinateur, l'app installée partage le stockage du navigateur : rien à y faire passer.)
 */
export function isIosHomeApp() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  // iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile.
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  return ios && isStandalone();
}
