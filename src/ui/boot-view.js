// @ts-check
/* L'écran d'attente : le logo, comme au démarrage (index.html). Première ouverture avec peu de réseau (`long`) : au bout de quelques
   secondes, on dit ce qui se passe, et que ça n'arrivera qu'une fois. */
import { html } from "../lib/html.js";

/** Le même texte que dans index.html (tests/ui/lazy.test.js). */
export const WAIT_TEXT = "L'app se télécharge. Ensuite, elle s'ouvre même sans réseau.";

/** @param {{ long?: boolean }} [props] */
export function Boot({ long = false } = {}) {
  return html`<div class="boot" aria-busy="true" aria-label="Chargement"><div class="app-logo" aria-hidden="true">é</div>
    ${long && html`<p class="boot-wait">${WAIT_TEXT}</p>`}
  </div>`;
}
