// @ts-check
/* Ce que l'app dit à l'élève quand la santé passe avant l'objectif, en phrases fixes, sans jugement :
   - une perte de poids trop rapide, ou un poids déjà bas qui baisse encore (VE-09) : une carte sur Aujourd'hui, que
     « Compris » range pour une semaine, et la même phrase dans Progrès › Poids. Dite à l'élève seule comme à l'élève
     suivie : le coach ne voit pas toujours le poids. Aucun chiffre : un rythme de perte ne se félicite pas, et ne se
     compare pas ;
   - une grossesse ou un accouchement récent dit ailleurs qu'au questionnaire (VE-07) : l'app en tient déjà compte ; elle propose de
     mettre le questionnaire santé à jour, ou de dire « Ce n'est pas ça ». */
import { html } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { Button, Notice } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { coachReceives } from "./coach-reach.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

export const LOSS_TITLE = { vite: "Ton poids baisse vite", bas: "Ton poids continue de baisser" };
/**
 * La phrase : ce qui se passe, à qui en parler, quoi faire d'ici là, et si le coach le sait.
 * @param {'vite'|'bas'} kind @param {{ pregnant?: boolean, coach?: string|null, sees?: boolean }} [o] `sees` : le coach voit le poids
 */
export function lossText(kind, { pregnant = false, coach = null, sees = false } = {}) {
  const what = kind === "vite" ? "Depuis trois semaines, il descend plus vite que ce que le corps suit sans fatigue. Tu n'as rien fait de mal."
    : "L'app ne te propose pas de manger moins.";
  const who = pregnant ? "ta sage-femme ou à ton médecin" : "ton médecin ou à un autre professionnel de santé";
  const team = !coach ? "" : sees ? ` ${coach} le voit aussi.` : ` ${coach} ne voit pas ton poids${NB}: tu peux aussi en parler ensemble, si tu veux.`;
  return `${what} Parles-en à ${who}, même si tu te sens bien, et garde tous tes repas d'ici là.${team}`;
}

/** Ce que l'app dit à cet élève sur son poids aujourd'hui, avec la phrase ; null : rien. @param {World} w @param {Client} me @param {string} today */
export function lossOf(w, me, today) {
  const n = E.lossNotice(me, E.daysOf(w, me.id), today);
  if (!n) return null;
  return { ...n, title: LOSS_TITLE[n.kind], text: lossText(n.kind, {
    pregnant: !!E.pregnancyCare(me), coach: w.coach ? w.coach.firstName : null,
    sees: !!w.coach && coachReceives(w) && !!me.consent && me.consent.corps === true,
  }) };
}

/** Carte d'Aujourd'hui : « Compris » la range, elle revient au plus une fois par semaine. @param {{ me: Client, w: World, today: string }} p */
export function LossCard({ me, w, today }) {
  const toast = useToast();
  const n = lossOf(w, me, today);
  if (!n || n.quiet) return null;
  const seen = () => {
    const at = Date.now();
    const token = store.update("Compris", x => E.ackLoss(x, { clientId: me.id }, at));
    if (!token) return;
    haptic("tick");
    toast("Compris. Tu retrouves ce mot dans Progrès › Poids.", { icon: "heart", undo: () => store.revert(token) });
  };
  return html`<${Notice} tone="warn" icon="heart" title=${n.title} action=${html`<${Button} kind="secondary" size="s" onClick=${seen}>Compris<//>`}>${n.text}<//>`;
}

/** La même phrase dans Progrès › Poids, tant que ça dure. @param {{ me: Client, w: World, today: string }} p */
export function LossNote({ me, w, today }) {
  const n = lossOf(w, me, today);
  return n ? html`<${Notice} tone="warn" icon="heart" title=${n.title}>${n.text}<//>` : null;
}

/**
 * Grossesse dite ailleurs qu'au questionnaire : le mettre à jour, ou « Ce n'est pas ça ». Dite à l'assistant ou dans une
 * dictée (`priv`), le coach ne l'a pas lue : le dire. @param {{ me: Client, base: string, coach?: string|null }} p
 */
export function SaidNotice({ me, base, coach }) {
  const nav = useNav();
  const toast = useToast();
  const care = E.pregnancyCare(me);
  if (!care || !care.said) return null;
  const no = () => {
    const token = store.update("Ce n'est pas ça", x => E.clearSaid(x, { clientId: me.id }));
    if (!token) return;
    haptic("tick");
    toast("D'accord, l'app n'en tient plus compte.", { undo: () => store.revert(token) });
  };
  return html`<${Notice} tone="info" icon="heart" title="Une grossesse, ou un accouchement récent ?" action=${html`<div class="hstack wrap" style="--gap:8px">
      <${Button} kind="soft" size="s" icon="pencil" onClick=${() => nav.go(`${base}/sante`)}>Mettre à jour ma santé<//>
      <${Button} kind="ghost" size="s" onClick=${no}>Ce n'est pas ça<//>
    </div>`}>${`Tu en as parlé dans l'app${care.priv && coach ? ` (${coach} ne l'a pas lu)` : ""}. En attendant ta réponse au questionnaire santé, l'app ne te propose pas de manger moins.`}<//>`;
}
