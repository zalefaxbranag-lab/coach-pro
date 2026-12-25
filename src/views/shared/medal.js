// @ts-check
/* Un palier, en image : la même médaille chez l'élève et chez le coach. */
import { html } from "../../lib/html.js";
import { num } from "../../lib/format.js";
import { Icon } from "../../ui/icons.js";
import { Ring } from "../../ui/ring.js";

/** @typedef {import("../../engine/game.js").Mark} Mark */

/** Un palier : sa médaille, pleine une fois gagnée ; avant, l'anneau dit la part faite. @param {{ m: Mark, size?: number }} p */
export function Medal({ m, size = 56 }) {
  if (m.won) return html`<span class=${`gm-medal ${m.tone}`} style=${`--sz:${size}px`} aria-hidden="true"><${Icon} name=${m.icon} size=${Math.round(size * 0.42)} /></span>`;
  return html`<${Ring} share=${m.share} size=${size} width=${5} tone=${m.tone}><${Icon} name=${m.icon} size=${Math.round(size * 0.38)} /><//>`;
}

/** « 31 sur 50 », « 67 sur 100 tonnes ». @param {Mark} m */
export const markSaid = m => (m.kind === "kilos" ? `${m.of >= 1000 ? num(m.n / 1000, m.n < 10000 ? 1 : 0) : m.n} sur ${num(m.of / 1000, 0)}` : `${num(m.n, 0)} sur ${num(m.of, 0)}`);

/** Les confettis d'un travail fini, autour d'un anneau : une seule fois, jamais en boucle. @param {{ children?: any }} p */
export const Burst = ({ children }) => html`<div class="gm-burst">
  ${Array.from({ length: 14 }, (_, i) => html`<i key=${i} style=${`--a:${Math.round((360 / 14) * i)}deg;--d:${(i % 3) * 14}px`} aria-hidden="true"></i>`)}${children}
</div>`;
