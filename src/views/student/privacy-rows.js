// @ts-check
/* Rangée « ce que ton coach voit » : un périmètre, ce qu'il contient et pourquoi, l'interrupteur (ou le cadenas
   pour les séances) et le dernier accès du coach. Partagée par l'écran Confidentialité et l'accueil de l'élève invité. */
import { html } from "../../lib/html.js";
import { Toggle } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { haptic } from "../../lib/haptics.js";

/** @typedef {import("./privacy-scopes.js").Scope} Scope */

/**
 * @param {{ scope: Scope, on: boolean, onChange?: (v: boolean) => void, coach: string, seen?: string|null,
 *   what?: string, why?: string, right?: any, label?: string, tone?: string, children?: any }} p  `label` : l'interrupteur, quand il ne partage rien
 */
export function ScopeRow({ scope, on, onChange, coach, seen, what, why, right, label, tone = "", children }) {
  const ctl = right !== undefined ? right
    : scope.locked
      ? html`<span class="sc-locked"><${Icon} name="lock" />Toujours</span>`
      : html`<${Toggle} checked=${on} onChange=${(/** @type {boolean} */ v) => onChange && onChange(v)}
          label=${label || `Partager avec ${coach} : ${scope.title.toLowerCase()}`} />`;
  // ED-24 : toute la rangée bascule l'interrupteur (un doigt qui tape à côté le trouve) ; l'interrupteur reste le
  // contrôle accessible, et un bouton ou un lien de la rangée garde son propre geste.
  const toggles = right === undefined && !scope.locked && !!onChange;
  /** @param {MouseEvent} e */
  const tap = e => {
    if (!toggles || !onChange || (e.target instanceof Element && e.target.closest(".toggle, a, button, input, select, textarea"))) return;
    haptic("tick");
    onChange(!on);
  };
  return html`<div class=${`sc-scope${on ? " on" : ""}${toggles ? " tap" : ""}`} onClick=${toggles ? tap : undefined}>
    <span class=${`tile${on ? ` ${tone}` : " neutral"}`} aria-hidden="true"><${Icon} name=${scope.icon} /></span>
    <div class="grow stack sc-scope-body" style="--gap:2px">
      <div class="sc-scope-head">
        <span class="sc-scope-t">${scope.title}</span>
        ${ctl && html`<span class="sc-scope-ctl">${ctl}</span>`}
      </div>
      <div class="sc-scope-what">${what ?? scope.what}</div>
      ${(why ?? scope.why) && html`<div class="sc-scope-why">${why ?? scope.why}</div>`}
      ${seen && html`<div class="sc-seen"><${Icon} name=${on ? "eye" : "eye-off"} /><span>${seen}</span></div>`}
      ${children}
    </div>
  </div>`;
}
