// @ts-check
/* Le premier message du coach : l'élève le lit à son arrivée, signé du coach. Il se voit donc en entier avant de partir, se change sur
   place, et se garde pour les suivants. Le même bloc pour une personne, pour toute une liste, et une feuille dans « Mon profil et ma marque ». */
import { html, useState, useSeeded, useRef, useEffect } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { mots } from "../../lib/elision.js";
import { Button, TextArea, ToggleRow, List } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { WELCOME_MAX, defaultWelcome } from "../shared/invite-link.js";
import { NAME_SLOT } from "./invite-data.js";
import { updateCoach } from "./settings-profile.js";
import { nb } from "./activity-data.js";

/**
 * Ce que l'élève lira en arrivant, et « Modifier » sur place.
 * @param {{ text: string, changed: boolean, onText: (v: string|null) => void, keep: boolean, onKeep: (v: boolean) => void, when: string }} props
 *   `text` : tel que tapé ; `changed` : ce n'est plus celui qui était proposé ; `when` : qui le lit, et quand ; `keep` : à garder pour les suivants
 */
export function FirstMessage({ text, changed, onText, keep, onKeep, when }) {
  const [writing, setWriting] = useState(false), box = useRef(/** @type {HTMLElement|null} */ (null));
  const empty = !text.trim();
  useEffect(() => { if (writing) { const el = box.current && box.current.querySelector("textarea"); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } } }, [writing]);
  return html`<section class="cc-hello" aria-labelledby="cc-hello-t" ref=${box}>
    <div class="between cc-hello-top">
      <h2 class="label" id="cc-hello-t">Ton premier message</h2>
      ${writing ? html`<span class="xs muted tnum">${`${text.length} / ${WELCOME_MAX}`}</span>`
        : html`<button type="button" class="ca-link" aria-label=${empty ? "Écrire ton premier message" : "Modifier ton premier message"} onClick=${() => { haptic("tap"); setWriting(true); }}>${empty ? "Écrire" : "Modifier"}</button>`}
    </div>
    ${writing ? html`<${TextArea} value=${text} onInput=${onText} rows=${5} maxLength=${WELCOME_MAX} label="Ton premier message" />
        <span class="hint">${nb(empty ? "Vide : aucun message ne partira." : when)}</span>
        ${changed && html`<${List}><${ToggleRow} title="Garder pour les prochains" sub=${empty ? "Aucun premier message, pour personne." : "Avec leur prénom à eux."} checked=${keep} onChange=${onKeep} /><//>
          <button type="button" class="ca-link" onClick=${() => { haptic("tick"); onText(null); onKeep(false); }}>Reprendre celui d'avant</button>`}`
      : empty ? html`<p class="small muted cc-hello-none">Aucun message ne partira.</p>`
      : html`<p class="cc-inv-bubble">${text}</p><span class="hint">${nb(when)}</span>`}
  </section>`;
}

/**
 * Le premier message pour tous, depuis « Mon profil et ma marque ».
 * @param {{ open: boolean, onClose: () => void, coach: import("../../lib/types.js").Coach }} props
 */
export function HelloSheet({ open, onClose, coach }) {
  const toast = useToast(), mine = typeof coach.hello === "string", app = defaultWelcome(NAME_SLOT);
  const [text, setText] = useSeeded(open, () => (mine ? /** @type {string} */ (coach.hello) : app));
  const save = () => {
    const v = text.trim(), undo = updateCoach("Premier message", { hello: v === app ? null : v });
    onClose();
    if (!undo) return;
    haptic("success");
    toast(v ? "Premier message gardé." : "Aucun premier message ne partira.", { tone: "ok", undo });
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title="Premier message"
    footer=${html`<${Button} kind="primary" size="l" block onClick=${save}>Enregistrer<//>`}>
    <div class="stack" style="--gap:10px">
      <p class="sub">${nb(`Tes nouveaux ${mots(coach.word)} le lisent en arrivant. Tu le revois avant chaque ajout.`)}</p>
      <${TextArea} value=${text} onInput=${setText} rows=${6} maxLength=${WELCOME_MAX} label="Premier message" />
      <span class="hint">${nb(text.trim() ? `${NAME_SLOT} se remplit tout seul.` : "Vide : aucun message ne partira.")}</span>
      ${text.trim() !== app && html`<button type="button" class="ca-link" onClick=${() => { haptic("tick"); setText(app); }}>Reprendre celui de l'app</button>`}
    </div>
  <//>`;
}
