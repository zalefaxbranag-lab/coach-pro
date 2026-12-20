// @ts-check
/* PROVISOIRE : écran en construction (remplacé par sa version complète). */
import { html } from "../../lib/html.js";
import { Empty, TopBar } from "../../ui/components.js";
/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function DictationView({ base }) {
  return html`<div class="scroll"><${TopBar} title="Dis-moi ce que tu as fait" fallback=${base} /><div class="page"><${Empty} icon="hourglass" title="Dis-moi ce que tu as fait" text="Écran en construction." /></div></div>`;
}
