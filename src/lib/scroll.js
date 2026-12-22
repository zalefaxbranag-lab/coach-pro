// @ts-check
/* Amener un élément sous les yeux en ne bougeant que la zone qui défile autour de lui. `scrollIntoView` décale aussi les
   parents qui coupent ce qui dépasse (`overflow: hidden`) : tout l'écran remonte, et il reste un vide en bas. */

/** Zone qui défile autour de cet élément (la plus proche), ou null. @param {Element} el @returns {HTMLElement|null} */
export function scrollerOf(el) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/** L'appareil demande-t-il moins de mouvement ? */
export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Amène `el` à l'écran. Ses marges (`scroll-margin`) comptent : la barre du haut et la barre « Enregistrer » ne le cachent
 * pas. `block` : « nearest » ne bouge que s'il n'est pas entièrement visible. `smooth` : défilement animé, sauf si
 * l'appareil demande moins de mouvement.
 * @param {Element|null|undefined} el @param {ScrollLogicalPosition} [block] @param {boolean} [smooth]
 */
export function scrollInto(el, block = "nearest", smooth = true) {
  const sc = el ? scrollerOf(el) : null;
  if (!el || !sc) return;
  const r = el.getBoundingClientRect(), box = sc.getBoundingClientRect(), cs = getComputedStyle(el);
  const top = box.top + (parseFloat(cs.scrollMarginTop) || 8), bottom = box.bottom - (parseFloat(cs.scrollMarginBottom) || 8);
  let d = 0;
  if (block === "center") d = r.top + r.height / 2 - (top + bottom) / 2;
  else if (block === "end") d = r.bottom - bottom;
  else if (block === "start" || r.top < top) d = r.top - top;
  else if (r.bottom > bottom) d = Math.min(r.bottom - bottom, r.top - top);
  if (Math.abs(d) < 2) return;
  try { sc.scrollBy({ top: d, behavior: smooth && !reducedMotion() ? "smooth" : "auto" }); } catch { sc.scrollTop += d; }
}
