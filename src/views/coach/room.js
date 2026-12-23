// @ts-check
/* L'espace coach au complet (données, bandeau de démo, écrans), chargé à la demande (src/app.js). */
import { html } from "../../lib/html.js";
import { Screen } from "../../ui/screen.js";
import { DemoTop } from "../shared/demo-bar.js";
import { Space, DemoAge } from "../shared/spaces.js";
import { CoachShell } from "./shell.js";

export function CoachRoom() {
  return html`<${Space} ns="demo"><${Screen}>
    <${DemoTop} where="coach" />
    <${DemoAge} where="coach" />
    <div class="space-body"><${CoachShell} base="/coach" /></div>
  <//><//>`;
}
