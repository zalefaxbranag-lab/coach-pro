// @ts-check
/* PROVISOIRE : écran en construction (remplacé par sa version complète). */
import { html } from "../../lib/html.js";
import { Empty, TopBar } from "../../ui/components.js";
/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function StudentSettings({ base }) {
  return html`<div class="scroll"><${TopBar} title="Moi" fallback=${base} /><div class="page"><${Empty} icon="hourglass" title="Moi" text="Écran en construction." /></div></div>`;
}
