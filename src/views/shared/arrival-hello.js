// @ts-check
/* La page qui s'ouvre quand un élève touche le lien de son coach. Son prénom est dans l'adresse : elle s'affiche tout de suite, même avec
   une barre de réseau, pendant que l'app arrive (ui/lazy.js). Léger exprès : arrival.js la reprend telle quelle, et la rend utilisable. */
import { html } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { realInvite } from "../../lib/link.js";
import { initials } from "../../lib/format.js";
import { APP_NAME } from "../../config.js";
import { EntryTop } from "../../ui/entry-top.js";
import { Button } from "../../ui/components.js";
import { Missing } from "../../ui/lazy.js";

/**
 * « Nadia, Léa t'invite sur Élan ». `back` : le lien a déjà servi, on y revient.
 * @param {{ coach: string, first?: string, busy?: boolean, back?: boolean, onStart?: () => void, note?: any, onLegal?: () => void }} p
 */
export function Welcome({ coach, first = "", busy, back, onStart, note, onLegal }) {
  const who = coach || "Ton coach";
  return html`<div class="scroll"><main class="entry" aria-busy=${busy ? "true" : undefined}>
    <${EntryTop} own mark=${initials(coach || "é", "")} title=${`${first ? `${first}, ${coach || "ton coach"}` : who} t'invite sur ${APP_NAME}`} />
    <div class="entry-body">
      <p class="li-say-text">${`Ton programme, tes séances et tes échanges avec ${coach || "ton coach"}, au même endroit.`}</p>
      ${note}
      <${Button} size="l" block iconRight="arrow-right" loading=${!!busy} disabled=${!onStart && !busy} onClick=${onStart}>${back ? "Continuer" : "Commencer"}<//>
      <div class="li-foot"><p class="li-small">2 minutes, sans e-mail ni mot de passe pour commencer.</p>
        <p class="li-small">Ce lien est à toi : ne le transfère à personne.</p>
        ${onLegal && html`<button type="button" class="li-link" onClick=${onLegal}>Ce que devient ce que tu notes</button>`}</div>
    </div>
  </main></div>`;
}

/** @param {{ failed?: boolean }} props */
export function ArrivalHello({ failed }) {
  const inv = realInvite(useNav().params);
  if (failed) return html`<${Missing} />`;
  return html`<${Welcome} coach=${inv ? inv.coach : ""} busy />`;
}
