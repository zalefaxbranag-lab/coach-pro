// @ts-check
/* La forme du jour en trois rangées (sommeil, énergie, douleur), et une quatrième pour qui suit son cycle : « Commencer » les demande une fois par jour (start.js), « Comment tu
   te sens ? » les jours de repos. Chaque réponse est gardée dès qu'elle est touchée, et se change en touchant une autre. « Oui » à la
   douleur ouvre l'écran complet (zone, intensité, signes graves : readiness.js). */
import { html } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { cap } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { SLEEP, ENERGY } from "./today-parts.js";
import { FeelPick, asksCycle, logCycleNote } from "./cycle-note.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */

/**
 * @param {{ base: string, me: Client, plan: TodayPlan, next?: string }} p next : la suite de l'adresse de l'écran complet (« &suite=… » :
 *   une fois la douleur notée, la séance commence de là)
 */
export function FormRows({ base, me, plan, next = "" }) {
  const nav = useNav();
  const toast = useToast();
  const r = plan.readiness || null;
  const sleep = (r && r.sleep) || null, energy = (r && r.energy) || null;
  // Une douleur, ou « aucune », déjà dite aujourd'hui (ici, « J'ai mal », le suivi d'une douleur) : elle ne se redemande pas.
  const pains = E.painListOf(r), pain = pains[0] || null, none = !pain && E.painAnswered(r);
  /** @param {{ sleep?: number, energy?: number, none?: boolean }} a */
  const save = a => {
    const s = a.sleep || sleep, e = a.energy || energy, no = !pain && (a.none || none);
    const said = s && e && pain ? { pain: { zone: pain.zone, score: pain.score } } : no ? { pain: null } : {};
    const hours = r && typeof r.sleepH === "number" ? { sleepH: r.sleepH } : {}; // dictées
    haptic("tick");
    const token = store.update("Forme du jour", x => E.saveReadiness(x, { clientId: me.id, ...(s ? { sleep: s } : {}), ...(e ? { energy: e } : {}), ...hours, ...said }, Date.now()));
    if (!token && !((a.sleep && a.sleep === sleep) || (a.energy && a.energy === energy) || (a.none && none))) toast("Réponse non enregistrée. Réessaie.", { tone: "danger" });
  };
  const day = asksCycle(me) ? (E.daysOf(store.get(), me.id) || {})[plan.date] : null;
  const more = () => { haptic("tick"); nav.go(`${base}/forme?sommeil=${sleep || ""}&energie=${energy || ""}&douleur=1${pain ? `&zone=${pain.zone}` : ""}${next}`); };
  /** @param {{ label: string, opts: { value: number, label: string, icon: string }[], value: number|null, onPick: (v: number) => void }} q */
  const row = q => html`<div class="sa-qrow">
    <span class="sa-qrow-k">${q.label}</span>
    <div class="sa-qrow-opts" role="group" aria-label=${q.label}>
      ${q.opts.map(o => html`<button type="button" key=${o.value} aria-pressed=${String(q.value === o.value)} onClick=${() => q.onPick(o.value)}>
        <${Icon} name=${o.icon} /><span>${o.label}</span></button>`)}
    </div>
  </div>`;
  return html`<div class="sa-quick">
    ${row({ label: "Sommeil", opts: SLEEP, value: sleep, onPick: v => save({ sleep: v }) })}
    ${row({ label: "Énergie", opts: ENERGY, value: energy, onPick: v => save({ energy: v }) })}
    <div class="sa-qrow">
      <span class="sa-qrow-k">Douleur</span>
      <div class="sa-qrow-opts two" role="group" aria-label="Douleur">
        ${pain
          ? html`<button type="button" aria-pressed="true" onClick=${more}><${Icon} name="hand" /><span>${pains.length > 1 ? `${pains.length} douleurs notées` : `${cap(E.zoneLe(pain.zone))} · ${pain.score}/10`}</span></button>
            <button type="button" aria-pressed="false" onClick=${more}><${Icon} name="pencil" /><span>Changer</span></button>`
          : html`<button type="button" aria-pressed=${String(none)} onClick=${() => save({ none: true })}><${Icon} name="circle-check" /><span>Aucune</span></button>
            <button type="button" aria-pressed="false" onClick=${more}><${Icon} name="hand" /><span>Oui</span></button>`}
      </div>
    </div>
    ${asksCycle(me) && html`<div class="sa-qrow top">
      <span class="sa-qrow-k">Cycle</span>
      <${FeelPick} small value=${day && day.cycle} label="Ton cycle : comment tu te sens" onLog=${(/** @type {any} */ p) => logCycleNote(me.id, plan.date, p)} />
    </div>`}
  </div>`;
}

/**
 * « Ta forme du jour », sans séance derrière (jour de repos, « Noter quelque chose »).
 * @param {{ base: string, me: Client, plan: TodayPlan, onClose: () => void }} p
 */
export function FormSheet({ base, me, plan, onClose }) {
  const nav = useNav();
  const said = E.formDone(plan.readiness);
  return html`<${Sheet} open=${true} onClose=${onClose} title="Ta forme du jour"
      footer=${html`<${Button} kind=${said ? "primary" : "secondary"} block onClick=${onClose}>${said ? "C'est noté" : "Fermer"}<//>`}>
    <${FormRows} base=${base} me=${me} plan=${plan} />
    <div class="sa-form-more"><button type="button" class="sa-link" onClick=${() => nav.go(`${base}/forme`)}>Préciser, ou dire que je suis malade<${Icon} name="chevron-right" size=${16} /></button></div>
  <//>`;
}
