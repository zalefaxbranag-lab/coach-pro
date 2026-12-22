// @ts-check
/* Appeler quelqu'un d'un geste : l'icône des barres du haut et le bouton des cartes. Sans numéro noté, rien ne s'affiche
   (jamais un bouton qui n'appelle personne). Le téléphone demande toujours avant de composer. */
import { html } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { codeOfTz, homePhone, phoneOf, showPhone, telHref } from "../../lib/phone.js";
import { phoneTz } from "../../lib/dates.js";
import { Icon } from "../../ui/icons.js";

/** Icône « Appeler Nadia ». @param {{ person: { phone?: unknown }|null|undefined, name: string, soft?: boolean }} p */
export function CallIcon({ person, name, soft = false }) {
  const p = phoneOf(person);
  return p ? html`<a class=${`icon-btn${soft ? " soft" : ""}`} href=${telHref(p)} aria-label=${`Appeler ${name}`} title=${`Appeler ${name}`} onClick=${() => haptic("tap")}><${Icon} name="phone" /></a>` : null;
}

/**
 * Bouton « Appeler Nadia ». `number` : son numéro écrit en dessous (lisible sur un ordinateur, d'où l'on n'appelle pas).
 * @param {{ person: { phone?: unknown }|null|undefined, name: string, class?: string, kind?: string, number?: boolean }} p
 */
export function CallButton({ person, name, class: extra = "", kind = "secondary", number = false }) {
  const p = phoneOf(person);
  return p ? html`<a class=${`btn ${kind}${extra ? ` ${extra}` : ""}`} href=${telHref(p)} onClick=${() => haptic("tap")}><${Icon} name="phone" /><span>Appeler ${name}${number && html` <span class="btn-note tnum">${showPhone(homePhone(p, codeOfTz(phoneTz())))}</span>`}</span></a>` : null;
}
