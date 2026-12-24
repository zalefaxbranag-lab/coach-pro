// @ts-check
/* Un écran entier qui dit une seule chose, et le geste qui en sort (compte, lien d'un coach, attente, appareil déconnecté). */
import { html } from "../lib/html.js";
import { Icon } from "./icons.js";

/**
 * `mark` : les initiales de la personne qui parle, à la place du logo. `busy` : quelque chose arrive.
 * @param {{ icon?: string, mark?: string, title: any, text?: any, role?: string, busy?: boolean, foot?: any, children?: any }} props
 */
export function Say({ icon, mark, title, text, role, busy, foot, children }) {
  return html`<div class="scroll"><main class="li-say" role=${role} aria-busy=${busy ? "true" : undefined}>
    <div class="li-say-top">
      ${icon ? html`<div class="li-say-ico" aria-hidden="true"><${Icon} name=${icon} /></div>`
        : html`<div class=${mark ? "li-say-mark" : "app-logo l"} aria-hidden="true">${mark || "é"}</div>`}
      <h1 class="h1">${title}</h1>
      ${text && html`<p class="li-say-text">${text}</p>`}
    </div>
    ${children && html`<div class="li-say-acts">${children}</div>`}
    ${foot && html`<div class="li-foot">${foot}</div>`}
  </main></div>`;
}
