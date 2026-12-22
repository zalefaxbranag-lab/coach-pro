// @ts-check
/**
 * Le second toucher d'un double toucher (NE-05), pour une carte qui apparaît ou change sous le doigt (la conduite après un
 * message, « C'était quoi ? » sous l'écran du 15) : au même endroit et moins de TWICE_MS après le premier, il ne touche rien. Un
 * vrai geste, ailleurs ou plus tard, répond tout de suite. À poser en capture sur la carte : `onClickCapture=${stopEcho}`.
 */
import { TWICE_MS } from "./session-ui.js";

/** Même endroit, comme pendant la séance (session-ui.js). */
const NEAR_PX = 40;
/** @typedef {{ x:number, y:number, at:number }} Press */
/** Les deux derniers appuis sur la page, où qu'ils soient. @type {[Press|null, Press|null]} */
let presses = [null, null];
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", e => { presses = [presses[1], { x: e.clientX, y: e.clientY, at: performance.now() }]; }, { capture: true, passive: true });
}

/** Ces deux appuis sont-ils un double toucher ? @param {Press|null} a @param {Press|null} b */
export const twice = (a, b) => !!a && !!b && b.at - a.at < TWICE_MS && Math.hypot(b.x - a.x, b.y - a.y) < NEAR_PX;

/** Ignore le toucher s'il est le second d'un double toucher (jamais au clavier : `detail` vaut 0). @param {MouseEvent} e */
export function stopEcho(e) {
  if (e.detail === 0 || !twice(presses[0], presses[1])) return;
  e.preventDefault();
  e.stopPropagation();
}
