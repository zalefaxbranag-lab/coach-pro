// @ts-check
/* PROVISOIRE : écran en construction (remplacé par sa version complète). */
import { html } from "../../lib/html.js";
import { Empty, TopBar } from "../../ui/components.js";
/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function ClientView({ base }) {
  return html`<div class="scroll"><${TopBar} title="Fiche élève" fallback=${base} /><div class="page"><${Empty} icon="hourglass" title="Fiche élève" text="Écran en construction." /></div></div>`;
}
