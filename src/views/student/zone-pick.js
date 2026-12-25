// @ts-check
/* « Où ? » : la même question partout où l'on dit une douleur (« J'ai mal », la forme du jour, un jour passé).
   - L'endroit choisi, la liste se replie sur lui (EL1-35) : « À quel point ? » vient juste dessous, même en très grand texte ; « Changer »
     la rouvre.
   - Un bras, la mâchoire (EL1-31) : ça peut venir du cœur. Une question avant de noter quoi que ce soit ; « Oui » suit le chemin de
     « Poitrine » (écran d'arrêt, alerte), « Non » note la douleur comme une autre. */
import { html, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { zoneLabel } from "../../domain/zones.js";
import { zoneAu } from "../../engine/readiness.js";
import { Button, Chip } from "../../ui/components.js";
import { skipSecondTap, useReveal } from "../../ui/reveal.js";
import { NB } from "./settings-words.js";

/** Puce « Poitrine » : pas une zone du corps à ménager, un signe grave (écran d'arrêt, alerte). */
export const CHEST = "poitrine";
/** Une douleur ici peut venir du cœur. @param {string|null|undefined} zone */
export const mayBeHeart = zone => zone === "bras" || zone === "machoire";
/** @param {boolean} past un jour passé */
export const heartAsk = past => (past ? `Est-ce que ça serrait dans la poitrine, ou que tu respirais mal${NB}?` : `Est-ce que ça serre dans la poitrine, ou que tu respires mal${NB}?`);

/** « J'ai aussi mal au bras. » : le mot déjà écrit avec « Poitrine », que l'élève peut changer. @param {string} zone */
export const alsoWords = zone => `J'ai aussi mal ${zoneAu(zone)}.`;

/**
 * @param {{ zones: readonly { id: string, label: string }[], value: string|null, onPick: (zone: string|null, from?: string) => void, label?: string,
 *   past?: boolean, asking?: string|null }} p
 *   value : l'endroit choisi, `CHEST` compris ; onPick(null, from) : rien n'est choisi, la question du cœur attend sa réponse pour `from` ;
 *   onPick(CHEST, from) : « Oui » à cette question (`alsoWords(from)` : ce que lira le coach) ; asking : l'endroit déjà dit ailleurs (à
 *   l'assistant), dont la question reste à poser
 */
export function ZonePick({ zones, value, onPick, label = "Zone", past = false, asking = null }) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(asking);
  const box = useReveal(ask || false, { atMount: false });
  const at = ask || value;
  /** @param {string} id */
  const pick = id => {
    const heart = mayBeHeart(id) && id !== value;
    setOpen(false);
    setAsk(heart ? id : null);
    skipSecondTap(); // la suite prend la place de la liste, sous le doigt
    onPick(heart ? null : id, heart ? id : undefined);
  };
  const answer = (/** @type {boolean} */ yes) => { haptic(yes ? "warn" : "tick"); const z = ask; setAsk(null); skipSecondTap(); if (yes) onPick(CHEST, z || undefined); else onPick(z); };
  if (at && !open) {
    return html`<div class="sa-zones" role="group" aria-label=${label}>
        <${Chip} pressed=${true} onClick=${() => setOpen(true)}>${at === CHEST ? "Poitrine" : zoneLabel(at)}<//>
        <button type="button" class="sa-link sa-zone-more" onClick=${() => { haptic("tick"); setOpen(true); }}>Changer</button>
      </div>
      ${ask && html`<div class="sa-heart" role="group" aria-label=${heartAsk(past)} ref=${box}>
        <p class="sa-q">${heartAsk(past)}</p>
        <div class="sa-heart-a"><${Button} kind="secondary" onClick=${() => answer(true)}>Oui<//><${Button} kind="secondary" onClick=${() => answer(false)}>Non<//></div>
      </div>`}`;
  }
  return html`<div class="sa-zones" role="group" aria-label=${label}>
    <${Chip} key=${CHEST} pressed=${at === CHEST} onClick=${() => pick(CHEST)}>Poitrine<//>
    ${zones.map(z => html`<${Chip} key=${z.id} pressed=${at === z.id} onClick=${() => pick(z.id)}>${z.label}<//>`)}
  </div>`;
}
