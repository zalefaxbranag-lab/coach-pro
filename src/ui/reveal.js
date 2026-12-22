// @ts-check
/* Ce qui s'ouvre sous le doigt doit se voir. Sur un petit téléphone, la suite d'un « Oui », d'un « Ajuster » ou d'une section
   dépliée arrive sous le pli, derrière la barre du bas : on croit que rien ne se passe, et on retouche. */
import { useEffect, useRef } from "../lib/html.js";
import { room, scrollInto, scrollerOf } from "../lib/scroll.js";

/** Un double toucher dure 60 à 300 ms. */
const TWICE_MS = 350, NEAR_PX = 40;
/** Dernier toucher. @type {{ x: number, y: number }|null} */
let last = null;
let listening = false;
/** L'écran vient de bouger sous le doigt : le second toucher du même geste ne touche pas ce qui a pris la place. Ailleurs, un
 *  toucher répond aussitôt : c'est un autre geste. */
export function skipSecondTap() {
  const from = last;
  if (!from) return;
  const stop = (/** @type {MouseEvent} */ e) => { if (e.detail && Math.hypot(e.clientX - from.x, e.clientY - from.y) < NEAR_PX) { e.preventDefault(); e.stopImmediatePropagation(); } };
  document.addEventListener("click", stop, true);
  setTimeout(() => document.removeEventListener("click", stop, true), TWICE_MS);
}

/**
 * Quand `open` devient vrai (ou passe d'une ligne à une autre), l'élément qui porte le `ref` renvoyé vient entièrement à
 * l'écran. Plus haut que la place : il se montre depuis son début, si on n'en voyait presque rien. Déjà visible : rien ne bouge.
 * @param {unknown} open  vrai, ou l'identifiant de la ligne ouverte
 * @param {{ atMount?: boolean }} [opts]  `atMount: false` : ouvert dès l'arrivée de l'écran, on ne bouge pas
 */
export function useReveal(open, { atMount = true } = {}) {
  const ref = useRef(/** @type {any} */ (null)), first = useRef(true);
  useEffect(() => {
    if (listening) return;
    listening = true;
    document.addEventListener("click", e => { last = { x: e.clientX, y: e.clientY }; }, true);
  }, []);
  useEffect(() => {
    const skip = first.current && !atMount;
    first.current = false;
    const el = /** @type {HTMLElement|null} */ (ref.current), sc = open && !skip && el ? scrollerOf(el) : null;
    if (!el || !sc) return;
    const a = el.getBoundingClientRect(), b = room(el, sc), size = b.bottom - b.top, tall = a.height > size;
    if (tall && a.top >= b.top - 1 && b.bottom - a.top >= size * .55) return;
    const y = sc.scrollTop;
    scrollInto(el, tall ? "start" : "nearest", false);
    if (Math.abs(sc.scrollTop - y) > 2) skipSecondTap();
  }, [open]);
  return ref;
}
