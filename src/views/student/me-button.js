// @ts-check
/* « Moi », en haut à droite des pages principales, sur téléphone : la barre du bas garde sa place pour ce qui sert tous les jours. Sur un
   grand écran, la barre latérale le montre déjà : le bouton s'efface (styles : `.nu-me`). */
import { html } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { Avatar } from "../../ui/components.js";

/** @param {{ base: string }} p */
export function MeButton({ base }) {
  const w = useWorld(), nav = useNav(), me = w.clients.find(c => c.id === w.me.clientId) || null;
  return me && html`<button type="button" class="nu-me" aria-label="Moi" onClick=${() => { haptic("tap"); nav.go(`${base}/moi`); }}><${Avatar} person=${me} /></button>`;
}
