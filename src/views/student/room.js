// @ts-check
/* L'app élève au complet (démo ou élève invité, et solo), chargée à la demande (src/app.js).
   text-scale : taille du texte choisie par l'élève (Moi → Affichage, ED-13), espaces élève seulement. */
import { html } from "../../lib/html.js";
import { Screen } from "../../ui/screen.js";
import { DemoTop, TrialTop } from "../shared/demo-bar.js";
import { Space, DemoAge } from "../shared/spaces.js";
import { LinkedSpace, LinkTop } from "../shared/linked.js";
import { StudentShell } from "./shell.js";
import { SoloOnboarding } from "./onboarding.js";

/** `real` : l'app d'un élève relié à son coach ; `solo` : sans coach ; sinon la démo. @param {{ solo?: boolean, real?: boolean }} props */
export function StudentRoom({ solo = false, real = false }) {
  if (real) {
    return html`<${LinkedSpace} ns="suivi"><${Screen} class="text-scale">
      <${LinkTop} ns="suivi" />
      <div class="space-body"><${StudentShell} base="/suivi" mode="suivi" /></div>
    <//><//>`;
  }
  if (solo) {
    return html`<${Space} ns="solo" fallback=${html`<${Screen} noTabs class="text-scale"><${SoloOnboarding} base="/solo" /><//>`}>
      <${Screen} class="text-scale">
        <${TrialTop} />
        <div class="space-body"><${StudentShell} base="/solo" mode="solo" /></div>
      <//>
    <//>`;
  }
  return html`<${Space} ns="demo"><${Screen} class="text-scale">
    <${DemoTop} where="eleve" />
    <${DemoAge} where="eleve" />
    <div class="space-body"><${StudentShell} base="/eleve" mode="demo" /></div>
  <//><//>`;
}
