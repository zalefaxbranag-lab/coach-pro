// @ts-check
/* « Cacher mon poids » : ni chiffre, ni courbe, nulle part dans l'app de l'élève. Ses pesées restent notées, et ce que le coach voit ne
   change pas (engine/weight.js, `hideWeight`). Le même geste au même mot partout : Moi › Affichage, sous la courbe de Progrès, et sous
   une réponse de l'assistant. Les cartes elles-mêmes (Pesée, Poids) disent « caché », et comment l'afficher de nouveau. */
import { html } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { Toggle } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { coachReceives } from "./coach-reach.js";
import { weighPlace } from "./today-parts.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** Le coach reçoit-il les pesées de cet élève ? @param {World} w @param {Client} me */
const seenBy = (w, me) => (w.coach && coachReceives(w) && me.consent && me.consent.corps === true ? w.coach.firstName : "");

/** Ce que « caché » veut dire, en une phrase : ce qui reste, et pour qui. @param {World} w @param {Client} me */
export function hiddenText(w, me) {
  const name = seenBy(w, me);
  return `Tes pesées restent notées, sans chiffre ni courbe dans ton app.${name ? ` ${name} les voit toujours, et sait que tu préfères ne pas les voir.` : ""}`;
}

/** Le geste, avec « Annuler ». @param {Client} me @returns {(hide: boolean) => boolean} vrai si c'est fait */
export function useHideWeight(me) {
  const toast = useToast();
  return hide => {
    const token = store.update(hide ? "Poids caché" : "Poids affiché", x => E.hideWeight(x, { clientId: me.id, hide }));
    if (!token) { toast("Rien n'a changé : réessaie dans un instant.", { tone: "danger" }); return false; }
    haptic("tick");
    toast(hide ? "Ton poids est caché dans ton app." : "Ton poids s'affiche de nouveau.", { icon: hide ? "eye-off" : "eye", undo: () => store.revert(token) });
    return true;
  };
}

/** Lien discret « Cacher mon poids » ou « Afficher mon poids ». @param {{ me: Client, onDone?: () => void }} p */
export function HideWeightLink({ me, onDone }) {
  const flip = useHideWeight(me), hidden = E.hidesWeight(me);
  return html`<button type="button" class="sa-link sh-quiet" onClick=${() => { if (flip(!hidden) && onDone) onDone(); }}><${Icon} name=${hidden ? "eye" : "eye-off"} size=${16} />${hidden ? "Afficher mon poids" : "Cacher mon poids"}</button>`;
}

/**
 * Réglage de Moi › Affichage. Absent pour qui n'a rien à cacher : jamais de pesée, ni de carte Pesée (ED-04).
 * @param {{ me: Client, w: World, today: string }} p
 */
export function HideWeightRow({ me, w, today }) {
  const flip = useHideWeight(me), hidden = E.hidesWeight(me);
  if (!hidden && weighPlace(me, E.daysOf(w, me.id), today, !w.coach) === "lien") return null;
  return html`<div class="sc-set sc-set-hide" data-part="cacher">
    <div class="grow stack" style="--gap:2px"><span class="sc-set-l">Cacher mon poids</span><span class="small muted">${hidden ? hiddenText(w, me) : "Ni chiffre, ni courbe. Tes pesées restent notées."}</span></div>
    <${Toggle} checked=${hidden} label="Cacher mon poids" onChange=${(/** @type {boolean} */ v) => { flip(v); }} />
  </div>`;
}
