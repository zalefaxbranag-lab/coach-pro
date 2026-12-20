// @ts-check
/* PROVISOIRE : écran en construction (remplacé par sa version complète). */
import { html } from "../../lib/html.js";
import { Empty, TopBar } from "../../ui/components.js";
/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function QueueView({ base }) {
  return html`<div class="scroll"><${TopBar} title="À traiter" fallback=${base} /><div class="page"><${Empty} icon="hourglass" title="À traiter" text="Écran en construction." /></div></div>`;
}
