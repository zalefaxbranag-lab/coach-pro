// @ts-check
/* Les mesures de cet écran, pour les dire à qui les demande. La hauteur elle-même se corrige dans full-height.js. */
import { isStandalone } from "../lib/device.js";

/** @typedef {{ icon: boolean, upright: boolean, screen: [number, number], view: [number, number], app: number, top: number, bottom: number }} ScreenAt */
/** Ce téléphone et la place que l'app y prend, en px : pour le dire à qui le demande (« Élan · version … »). @returns {ScreenAt} */
export function measureScreen() {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)";
  document.body.appendChild(probe);
  const at = getComputedStyle(probe), top = Math.round(parseFloat(at.paddingTop) || 0), bottom = Math.round(parseFloat(at.paddingBottom) || 0);
  probe.remove();
  return { icon: isStandalone(), upright: innerWidth === screen.width, screen: [screen.width, screen.height], view: [innerWidth, innerHeight],
    app: Math.round(document.documentElement.getBoundingClientRect().height), top, bottom };
}
