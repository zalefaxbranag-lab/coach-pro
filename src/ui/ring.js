// @ts-check
/* Anneau : une part d'un tout, lue d'un coup d'œil (séances de la semaine, jour du cycle, argent du mois). Un seul dessin pour toute
   l'app ; il se remplit une fois, à l'arrivée. Le chiffre se lit au milieu : la couleur et la longueur ne sont jamais seules à parler. */
import { html } from "../lib/html.js";

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");
/** Part entre 0 et 1. @param {number} v @param {number} max */
export const shareOf = (v, max) => (max > 0 && Number.isFinite(v) ? Math.min(1, Math.max(0, v / max)) : 0);

/**
 * @param {{ share: number, size?: number, width?: number, tone?: 'accent'|'rose'|'gold'|'flame'|'sky'|'leaf', label?: string, class?: string, children?: any }} p
 *   label : la phrase lue à voix haute (sinon, le texte d'à côté suffit)
 */
export function Ring({ share, size = 72, width = 8, tone = "accent", label, class: extra, children }) {
  const mid = size / 2, r = mid - width / 2, c = 2 * Math.PI * r, s = shareOf(share, 1);
  return html`<span class=${cx("ring", tone, extra)} style=${`width:${size}px;height:${size}px`} role=${label ? "img" : undefined} aria-label=${label} aria-hidden=${label ? undefined : "true"}>
    <svg width=${size} height=${size} viewBox=${`0 0 ${size} ${size}`} aria-hidden="true">
      <circle class="ring-t" cx=${mid} cy=${mid} r=${r} stroke-width=${width} />
      ${s > 0 && html`<circle class="ring-v" cx=${mid} cy=${mid} r=${r} stroke-width=${width} stroke-dasharray=${c.toFixed(1)}
        style=${`--c:${c.toFixed(1)}px;stroke-dashoffset:${(c * (1 - s)).toFixed(1)}px`} transform=${`rotate(-90 ${mid} ${mid})`} />`}
    </svg>
    ${children && html`<span class="ring-in">${children}</span>`}
  </span>`;
}

/**
 * Anneau en crans : une part par chose à faire (3 séances prévues, 2 faites). Au-delà de huit, un anneau plein se lit mieux.
 * @param {{ done: number, of: number, size?: number, width?: number, tone?: 'accent'|'rose'|'gold'|'flame'|'sky'|'leaf', label?: string, class?: string, children?: any }} p
 */
export function StepRing({ done, of, size = 72, width = 8, tone = "accent", label, class: extra, children }) {
  if (!(of >= 2 && of <= 8)) return html`<${Ring} share=${shareOf(done, of)} size=${size} width=${width} tone=${tone} label=${label} class=${extra}>${children}<//>`;
  const mid = size / 2, r = mid - width / 2, gap = (width + 5) / r, each = (2 * Math.PI) / of;
  /** @param {number} i */
  const arc = i => {
    const a = -Math.PI / 2 + i * each + gap / 2, b = a + each - gap;
    const p = (/** @type {number} */ t) => `${(mid + r * Math.cos(t)).toFixed(2)} ${(mid + r * Math.sin(t)).toFixed(2)}`;
    return `M${p(a)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b)}`;
  };
  return html`<span class=${cx("ring", tone, extra)} style=${`width:${size}px;height:${size}px`} role=${label ? "img" : undefined} aria-label=${label} aria-hidden=${label ? undefined : "true"}>
    <svg width=${size} height=${size} viewBox=${`0 0 ${size} ${size}`} aria-hidden="true">
      ${Array.from({ length: of }, (_, i) => html`<path key=${i} class=${i < done ? "ring-s on" : "ring-s"} d=${arc(i)} stroke-width=${width} style=${i < done ? `--i:${i}` : undefined} />`)}
    </svg>
    ${children && html`<span class="ring-in">${children}</span>`}
  </span>`;
}
