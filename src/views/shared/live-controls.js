// @ts-check
/* Commandes du scénario en direct (provisoire : branché sur src/demo/live.js à l'intégration). */
import { html } from "../../lib/html.js";
import { Notice } from "../../ui/components.js";
export function LiveControls() {
  return html`<${Notice} tone="info" icon="circle-play">Le scénario en direct arrive dans un instant.<//>`;
}
export function LiveBar() { return null; }
export function LiveRunner() { return null; }
