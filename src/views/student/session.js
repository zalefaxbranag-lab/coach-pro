// @ts-check
/* PROVISOIRE : écran en construction (remplacé par sa version complète). */
import { html } from "../../lib/html.js";
import { Empty, TopBar } from "../../ui/components.js";
/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function SessionRunner({ base }) {
  return html`<div class="scroll"><${TopBar} title="Séance" fallback=${base} /><div class="page"><${Empty} icon="hourglass" title="Séance" text="Écran en construction." /></div></div>`;
}
