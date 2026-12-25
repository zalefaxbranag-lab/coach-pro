// @ts-check
/* En pleine séance, « Je ne me sens pas bien » pour qui suit son cycle : trois visages, des signes, et la suite de la séance s'allège sous
   les yeux. Ce qui est déjà fait ne bouge pas. Une douleur a sa feuille à elle (« J'ai mal »). */
import { html, useRef } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { FeelPick, cycleSaid, logCycleNote } from "./cycle-note.js";
import { planChanges } from "./session-plan.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */

/**
 * Ce que la suite devient, une ligne par changement ; [] : rien ne change. @param {TodayPlan} was @param {TodayPlan} plan
 * @returns {{ icon: string, text: string }[]}
 */
export function easedLines(was, plan) {
  const sets = new Map(was.items.map(it => [it.itemId, it.sets.length]));
  const fewer = plan.items.some(it => it.done < it.sets.length && (sets.get(it.itemId) || 0) > it.sets.length), eased = plan.mode !== was.mode && plan.mode !== "normale";
  return [
    ...(fewer ? [{ icon: "layers", text: "Une série de moins par exercice" }] : []),
    ...(eased ? [{ icon: "dumbbell", text: "Les charges ne montent pas" }] : []),
    ...planChanges(was, plan).map(t => ({ icon: "repeat", text: t.replace(/^Cycle\s?: /, "") })),
  ];
}

/** @param {{ me: import("../../lib/types.js").Client, plan: TodayPlan, itemId?: string, onClose: () => void }} p  itemId : l'exercice en cours */
export function CycleSheet({ me, plan, itemId, onClose }) {
  const w = useWorld(), was = useRef(plan).current;
  const note = ((E.daysOf(w, me.id) || {})[plan.date] || {}).cycle, said = cycleSaid(note), lines = easedLines(was, plan);
  return html`<${Sheet} open=${true} onClose=${onClose} title="Comment tu te sens ?"
      footer=${html`<${Button} block kind=${said ? "primary" : "secondary"} icon=${said ? "arrow-right" : ""} onClick=${onClose}>${said ? "Continuer la séance" : "Fermer"}<//>`}>
    <div class="stack" style="--gap:16px">
      <${FeelPick} value=${note} onLog=${(/** @type {any} */ p) => logCycleNote(me.id, plan.date, { ...p, at: itemId })} />
      ${!said ? html`<p class="small sub sa-p">Ce qui reste de ta séance s'adapte à ta réponse. Ce que tu as fait ne bouge pas.</p>`
        : lines.length ? html`<div class="card flat pad sc-cy-fx eased" key=${lines.length} role="status">
            <div class="sc-cy-fx-top"><span class="tile rose" aria-hidden="true"><${Icon} name="wand-sparkles" /></span><h2 class="h3">La suite s'allège</h2></div>
            <ul class="sc-cy-fx-list">${lines.slice(0, 5).map(l => html`<li key=${l.text}><${Icon} name=${l.icon} /><span>${l.text}</span></li>`)}</ul>
          </div>` : html`<p class="small sub sa-p" role="status">${note && note.feel === 3 ? "Tant mieux ! La séance continue comme prévu." : "C'est noté. Garde de la réserve, et arrête quand tu veux."}</p>`}
    </div>
  <//>`;
}
