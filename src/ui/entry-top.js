// @ts-check
/* Le haut d'un premier écran (l'accueil, l'invitation d'un coach) : une couleur pleine, trois anneaux qui se remplissent, une phrase en
   grand. Il prend la hauteur libre : les gestes tombent sous le pouce. Léger exprès : il s'affiche avant que l'app soit arrivée. */
import { html, useState } from "../lib/html.js";

/** Rayon, part remplie, rang. Un décor, comme ceux qui se remplissent dans l'app : rien à lire. */
const RINGS = [[148, 78, "a"], [112, 56, "b"], [76, 88, "c"]];

/** L'écran d'attente et la vraie page se suivent : les anneaux ne se remplissent qu'une fois. */
let drawn = -Infinity;

/**
 * @param {{ mark: string, name?: string, title: any, own?: boolean }} p
 *   mark : le « é » de l'app, ou les initiales du coach ; own : à la couleur du coach, pas à celles d'Élan
 */
export function EntryTop({ mark, name, title, own }) {
  const [still] = useState(() => { const t = Date.now(), again = t - drawn < 4000; if (!again) drawn = t; return again; });
  return html`<header class=${`entry-top${own ? " own" : ""}${still ? " still" : ""}`}>
    <div class="entry-air">
      <svg class="entry-rings" viewBox="0 0 320 320" aria-hidden="true">${RINGS.map(([r, v, k]) => html`<g key=${k} class=${k}>
        <circle cx="160" cy="160" r=${r} /><circle class="v" cx="160" cy="160" r=${r} pathLength="100" stroke-dasharray=${`${v} 100`} transform="rotate(-90 160 160)" /></g>`)}</svg>
      <div class="entry-brand"><div class="app-logo" aria-hidden="true">${mark}</div>${name && html`<div class="h2">${name}</div>`}</div>
    </div>
    <h1>${title}</h1>
  </header>`;
}
