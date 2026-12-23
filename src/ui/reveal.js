// @ts-check
/* Ce qui s'ouvre sous le doigt doit se voir. Sur un petit téléphone, la suite d'un « Oui », d'un « Ajuster » ou d'une section
   dépliée arrive sous le pli, derrière la barre du bas : on croit que rien ne se passe, et on retouche. */
import { useEffect, useLayoutEffect, useRef } from "../lib/html.js";
import { room, scrollInto, scrollerOf } from "../lib/scroll.js";

/** Un double toucher : le second suit de 60 à 300 ms, au même endroit. */
const TWICE_MS = 350, NEAR_PX = 32;
/** Dernier toucher, à l'heure de l'appareil (`timeStamp` : juste même si le téléphone a pris du retard). @type {{ x: number, y: number, at: number }|null} */
let last = null;
let listening = false;
/**
 * Un double toucher vaut un toucher : le second ne referme pas ce qui vient de s'ouvrir, et ne touche pas ce qui a pris la place
 * si l'écran a bougé. Ailleurs, ou plus tard, un toucher répond aussitôt : c'est un autre geste.
 */
export function skipSecondTap() {
  let from = last;
  if (!from) return;
  const stop = (/** @type {MouseEvent} */ e) => {
    if (!from || !e.detail || e.timeStamp - from.at > TWICE_MS || Math.hypot(e.clientX - from.x, e.clientY - from.y) > NEAR_PX) return;
    from = { ...from, at: e.timeStamp }; // un doigt nerveux touche trois fois
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  document.addEventListener("click", stop, true);
  setTimeout(() => document.removeEventListener("click", stop, true), 1200);
}

/**
 * Quand `open` devient vrai (ou passe d'une ligne à une autre), l'élément qui porte le `ref` renvoyé vient entièrement à
 * l'écran. Plus haut que la place : il se montre depuis son début, si on n'en voyait presque rien. Déjà visible : rien ne bouge.
 * Dans les deux sens, un double toucher ouvre (ou referme) une seule fois.
 * @param {unknown} open  vrai, ou l'identifiant de la ligne ouverte
 * @param {{ atMount?: boolean, keepField?: boolean }} [opts]  `atMount: false` : ouvert dès l'arrivée de l'écran, on ne bouge pas ;
 *   `keepField` : ce qui s'ouvre pendant qu'on écrit ne pousse jamais le champ hors de l'écran
 */
export function useReveal(open, { atMount = true, keepField = false } = {}) {
  const ref = useRef(/** @type {any} */ (null)), first = useRef(true);
  useEffect(() => {
    if (listening) return;
    listening = true;
    document.addEventListener("click", e => { if (e.detail) last = { x: e.clientX, y: e.clientY, at: e.timeStamp }; }, true);
  }, []);
  // Avant l'affichage : le second toucher peut suivre de 60 ms.
  useLayoutEffect(() => { if (!first.current || (open && atMount)) skipSecondTap(); }, [open]);
  useEffect(() => {
    const skip = first.current && !atMount;
    first.current = false;
    const el = /** @type {HTMLElement|null} */ (ref.current), sc = open && !skip && el ? scrollerOf(el) : null;
    if (!el || !sc) return;
    const a = el.getBoundingClientRect(), b = room(el, sc), size = b.bottom - b.top, tall = a.height > size;
    if (tall && a.top >= b.top - 1 && b.bottom - a.top >= size * .55) return;
    scrollInto(el, tall ? "start" : "nearest", false);
    const field = keepField ? document.activeElement : null;
    if (field && /^(TEXTAREA|INPUT)$/.test(field.tagName) && sc.contains(field)) scrollInto(field, "nearest", false);
  }, [open]);
  return ref;
}
