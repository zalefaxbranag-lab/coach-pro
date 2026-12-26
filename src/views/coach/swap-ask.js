// @ts-check
/* « Pain complet à la place de flocons d'avoine » : l'échange qu'un élève demande dans la journée type de son coach. La même carte dans
   l'onglet Nutrition de sa fiche et partout où le coach répond à sa question : un oui change la journée type et part comme un message. */
import { html } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { num } from "../../lib/format.js";
import { answerSwap, nutritionModeOf, planOf, swapNo, MOMENT_NAMES } from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { perOf } from "../shared/food-ui.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

const NB = "\u00a0";
/** Les échanges sans réponse de sa journée type. @param {Client|null|undefined} client */
export const swapsOpen = client => { const p = client ? planOf(client) : null; return (p && p.asks) || []; };

/**
 * @param {{ client: Client, id: string, first: string, quiet?: boolean, onYes?: (token: World) => void, onNo?: (text: string) => void }} p
 *   `quiet` : un autre bouton plein est déjà à l'écran (« Envoyer ») ; `onNo` reçoit de quoi le dire gentiment
 */
export function SwapAsk({ client, id, first, quiet = false, onYes, onNo }) {
  const toast = useToast(), plan = planOf(client), a = swapsOpen(client).find(x => x.id === id), per = perOf(nutritionModeOf(client));
  const m = plan && a ? plan.meals.concat(plan.rest || []).find(x => x.id === a.planId) : null, from = m && a ? m.foods.find(f => f.name === a.from) : null;
  if (!a || !m || !from) return null;
  const dk = Math.round(a.to.kcal - from.kcal), dp = Math.round(a.to.protein - from.protein), sign = (/** @type {number} */ v) => `${v > 0 ? "+" : "−"}${NB}${num(Math.abs(v), 0)}`;
  const answer = (/** @type {boolean} */ yes) => {
    const token = store.update(yes ? "Échange accepté" : "Échange refusé", x => answerSwap(x, { clientId: client.id, askId: a.id, yes }, Date.now()));
    if (!token) return;
    haptic(yes ? "success" : "tick");
    if (yes) toast(`C'est changé dans sa journée type, et ${first} le lit dans vos messages.`, { tone: "ok", undo: () => store.revert(token) });
    if (yes && onYes) onYes(token);
    if (!yes && onNo) onNo(swapNo(m.moment, first));
  };
  const said = per === "rien" ? "" : [dk ? `${sign(dk)}${NB}kcal` : "", per === "macros" && dp ? `${sign(dp)}${NB}g de protéines` : ""].filter(Boolean).join(", ");
  return html`<section class="nu-offer" aria-label="Un échange demandé"><div class="nu-offer-h"><${Icon} name="repeat" size=${20} /><b class="wrap-any">${`${a.to.name} à la place de ${a.from.toLowerCase()}`}</b></div>
    <p class="wrap-any">${`${first} le demande pour ${m.moment === "gouter" ? "la collation" : `le ${MOMENT_NAMES[m.moment].toLowerCase()}`}.${a.why ? ` «${NB}${a.why}${NB}»` : ""}`}${said && html` <span class="tnum">${`${said}.`}</span>`}</p>
    <div class="nu-offer-a"><${Button} kind="secondary" onClick=${() => answer(false)}>Non<//><${Button} kind=${quiet ? "soft" : "primary"} icon="check" onClick=${() => answer(true)}>D'accord<//></div></section>`;
}
