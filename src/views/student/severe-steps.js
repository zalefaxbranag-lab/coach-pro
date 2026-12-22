// @ts-check
/* La conduite après une douleur forte (8/10 ou plus, ou blessure décrite) : la même, au même endroit du code, que l'élève la
   note maintenant (forme du jour), le lendemain (« Hier ») ou en dictant. Son coach lit « L'app lui a montré quoi faire » :
   c'est donc toujours vrai (RE-04). */
import { html } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { LinkButton } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { painWord } from "./session-plan.js";

/** @typedef {{ zone: string, score: number, note?: string }} Pain */

/** Les douleurs fortes d'une liste. @param {readonly Pain[]} list */
export const strongOf = list => list.filter(p => E.isSeverePain(p.score, p.note));

/** Les mêmes, prêtes pour le message au coach (`painDayText`). @param {readonly Pain[]} list */
export const painsToTell = list => list.map(p => ({ where: E.zoneAu(p.zone), score: p.score, note: p.note }));

/** Les gestes, une fois par conduite (un genou et la tête n'ont pas la même), et le 15. @param {{ pains: readonly Pain[] }} p */
export function SevereSteps({ pains }) {
  const acts = pains.filter((p, i) => pains.findIndex(x => E.painAdvice(x.zone) === E.painAdvice(p.zone)) === i);
  return html`<div class="card pad">${acts.map(p => html`<div key=${p.zone} class="sa-steps-of">
      ${acts.length > 1 && html`<div class="eyebrow sa-sheet-eyebrow">Pour ${E.zoneTon(p.zone)}</div>`}
      <ol class="sa-howto-steps">${E.painAdvice(p.zone).steps.map(t => html`<li key=${t}>${t}</li>`)}</ol></div>`)}
    <div class="mt12"><${LinkButton} href="tel:15" kind="danger-soft" block icon="phone" label="Appeler le 15">Appeler le 15<//></div></div>`;
}

/**
 * La même conduite, avec son titre : une douleur forte notée après coup, ou dictée. `aware` : ce que le coach en sait, déjà écrit ;
 * `children` : de quoi le prévenir soi-même, juste dessous.
 * @param {{ pains: readonly Pain[], when?: string, aware?: string, headRef?: any, children?: any }} p  when : « hier », « lundi » ; rien pour aujourd'hui
 */
export function SevereAdvice({ pains, when, aware, headRef, children }) {
  return html`<section class="stack sa-severe" style="--gap:10px" role="status" ref=${headRef}>
    <div class="hstack" style="--gap:12px;align-items:flex-start">
      <span class="tile danger" aria-hidden="true"><${Icon} name="shield-alert" /></span>
      <div class="grow stack" style="--gap:2px">
        <h3 class="strong sa-severe-t">${pains.map(p => `${painWord(p.score)} ${E.zoneAu(p.zone)}\u00a0· ${p.score}/10`).join(", ")}${when ? `, ${when}` : ""}</h3>
        <p class="small sub sa-p">Une douleur aussi forte est un signal d'arrêt. Ce que tu fais maintenant\u00a0:</p>
      </div>
    </div>
    <${SevereSteps} pains=${pains} />
    ${aware && html`<p class="small sub sa-p">${aware}</p>`}
    ${children}
  </section>`;
}
