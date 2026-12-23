// @ts-check
/* Ce que voit d'abord la personne qui ouvre un lien d'invitation : son prénom et celui de son coach, tout de suite, pendant que son app se
   télécharge (un lien ouvert dans la rue ou dans une salle : plusieurs secondes). Léger exprès (ui/lazy.js) : il ne lit que ces deux noms
   dans l'adresse ; invite-link.js relit et contrôle tout le lien. */
import { html } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { clean } from "../../lib/format.js";
import { deNom } from "../../lib/elision.js";
import { WAIT_TEXT } from "../../ui/boot-view.js";

/** Les deux noms d'un lien (format 2, `v=2&c=…&n=…&p=…`) ; vides pour un lien d'avant. @param {Record<string, string>|undefined} params */
export function helloNames(params) {
  const get = (/** @type {string} */ k) => (params && params.v === "2" && typeof params[k] === "string" && params[k].length <= 200 ? clean(params[k], 30) : "");
  const coach = get("c");
  return { first: coach ? get("p") : "", coach: coach ? `${coach} ${get("n")}`.trim() : "" };
}

export function InviteHello() {
  const nav = useNav(), { first, coach } = helloNames(nav.params);
  return html`<div class="boot boot-hello" aria-busy="true"><div class="boot-in">
    <div class="app-logo" aria-hidden="true">é</div>
    <h1 class="h2">${first ? `Bonjour ${first}` : "Bienvenue"}</h1>
    <p class="sub">${coach ? `Voici l'invitation ${deNom(coach)}. Ton espace s'ouvre.` : "Ton invitation s'ouvre."}</p>
    <p class="boot-wait">${WAIT_TEXT}</p>
  </div></div>`;
}
