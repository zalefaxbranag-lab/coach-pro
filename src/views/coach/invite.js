// @ts-check
/* PROVISOIRE : écran en construction (remplacé par sa version complète). */
import { html } from "../../lib/html.js";
import { Empty, TopBar } from "../../ui/components.js";
/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function InviteView({ base }) {
  return html`<div class="scroll"><${TopBar} title="Inviter un élève" fallback=${base} /><div class="page"><${Empty} icon="hourglass" title="Inviter un élève" text="Écran en construction." /></div></div>`;
}
