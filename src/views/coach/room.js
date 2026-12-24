// @ts-check
/* L'espace coach au complet (données, bandeau de démo, écrans), chargé à la demande (src/app.js). */
import { html } from "../../lib/html.js";
import { Screen } from "../../ui/screen.js";
import { DemoTop } from "../shared/demo-bar.js";
import { Space, DemoAge } from "../shared/spaces.js";
import { LinkedSpace, LinkTop } from "../shared/linked.js";
import { CoachShell } from "./shell.js";

/** `real` : l'espace du coach qui a un compte ; sinon la démo. @param {{ real?: boolean }} props */
export function CoachRoom({ real = false }) {
  if (real) {
    return html`<${LinkedSpace} ns="pro"><${Screen}>
      <${LinkTop} ns="pro" />
      <div class="space-body"><${CoachShell} base="/pro" /></div>
    <//><//>`;
  }
  return html`<${Space} ns="demo"><${Screen}>
    <${DemoTop} where="coach" />
    <${DemoAge} where="coach" />
    <div class="space-body"><${CoachShell} base="/coach" /></div>
  <//><//>`;
}
