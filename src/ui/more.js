// @ts-check
/* « ⋯ » : tout ce qui n'est pas LE geste de l'écran se range ici (règle de docs/SIMPLE.md), pareil partout.
   La feuille est celle de l'écran (`useMenu`) : elle se pose au bon endroit même ouverte depuis une carte. */
import { html } from "../lib/html.js";
import { IconButton } from "./components.js";
import { useMenu } from "./screen.js";

/**
 * Bouton « ⋯ » d'une carte, d'une ligne ou d'un en-tête. `items` : les gestes, du plus utile au plus rare ; un geste
 * absent s'écrit `cond && {…}`. Rien à ranger : pas de bouton.
 * @param {{ title?: string, label?: string, items: import("./screen.js").MenuOpts["items"], size?: 's'|'m'|'l', kind?: 'plain'|'filled'|'accent'|'soft', class?: string }} p
 */
export function More({ title, label = "Autres actions", items, size, kind, class: extra }) {
  const menu = useMenu();
  if (!items.some(Boolean)) return null;
  return html`<${IconButton} icon="ellipsis" label=${label} size=${size} kind=${kind} class=${extra} onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); menu({ title, items }); }} />`;
}
