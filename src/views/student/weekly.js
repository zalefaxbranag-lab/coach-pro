// @ts-check
/* PROVISOIRE : écran en construction (remplacé par sa version complète). */
import { html } from "../../lib/html.js";
import { Empty, TopBar } from "../../ui/components.js";
/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function WeeklyView({ base }) {
  return html`<div class="scroll"><${TopBar} title="Bilan de la semaine" fallback=${base} /><div class="page"><${Empty} icon="hourglass" title="Bilan de la semaine" text="Écran en construction." /></div></div>`;
}
