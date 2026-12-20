// @ts-check
/* PROVISOIRE : accueil de l'élève invité (JoinFlow) et accueil solo (SoloOnboarding). */
import { html } from "../../lib/html.js";
import { Empty } from "../../ui/components.js";
/** @param {{ base: string, clientId: string }} props */
export function JoinFlow({ base, clientId }) {
  return html`<div class="scroll"><div class="page top-safe"><${Empty} icon="party-popper" title="Bienvenue" text=${`Invitation ${clientId} · ${base}`} /></div></div>`;
}
/** @param {{ base: string }} props */
export function SoloOnboarding({ base }) {
  return html`<div class="scroll"><div class="page top-safe"><${Empty} icon="dumbbell" title="Je m'entraîne seul" text=${base} /></div></div>`;
}
