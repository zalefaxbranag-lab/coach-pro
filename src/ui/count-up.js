// @ts-check
/* Un nombre qui monte jusqu'à sa valeur, une fois, à l'arrivée. Le vrai chiffre est lu tout de suite à voix haute, et s'affiche d'emblée
   quand l'appareil demande moins de mouvement. */
import { html, useEffect, useState } from "../lib/html.js";
import { reducedMotion } from "../lib/scroll.js";

/** @param {{ to: number, from?: number, ms?: number, delay?: number, fmt?: (v: number) => string }} p */
export function CountUp({ to, from = 0, ms = 900, delay = 0, fmt = String }) {
  const still = reducedMotion() || typeof requestAnimationFrame !== "function" || from === to;
  const [v, setV] = useState(still ? to : from);
  useEffect(() => {
    if (still) { setV(to); return; }
    let id = 0, start = 0;
    /** @param {number} t */
    const step = t => {
      start = start || t;
      const k = Math.min(1, Math.max(0, (t - start - delay) / ms));
      setV(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [to]);
  return html`<span class="tnum"><span class="sr-only">${fmt(to)}</span><span aria-hidden="true">${fmt(v)}</span></span>`;
}
