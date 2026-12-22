// @ts-check
/* « Prévenir {coach} » : sur le téléphone d'un élève invité, rien ne part vers le coach (pas de synchronisation en V1).
   Le message est déjà écrit (et modifiable) : un toucher ouvre la conversation avec le coach, par SMS ou par WhatsApp (à
   son numéro s'il l'a donné, sinon l'élève choisit le contact dans l'app qui s'ouvre), ou le copie ; un autre l'appelle.
   `ReachSheet` : une feuille ; `ReachButtons` : les boutons, en ligne, sous un avertissement déjà affiché (résultat d'une
   douleur). */
import { html, useState, useEffect } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { store } from "../../lib/store.js";
import { linksTo } from "../shared/outside-links.js";
import { CallButton } from "../shared/call.js";
import { sendItSelf } from "./coach-reach.js";

/**
 * SMS et WhatsApp avec `text` déjà écrit, et « Appeler {coach} » s'il a donné son numéro. Texte vide : les deux premiers
 * sont grisés.
 * @param {{ coach: string, text: string }} p
 */
export function ReachButtons({ coach, text }) {
  const clean = String(text || "").trim(), w = store.get();
  const call = html`<${CallButton} person=${w.coach} name=${coach} class="sb-reach-call" number />`;
  if (!clean) {
    return html`<div class="grid2 sb-reach-btns">
      <${Button} kind="primary" icon="message-square-text" disabled=${true}>SMS<//>
      <${Button} kind="secondary" icon="message-circle" disabled=${true}>WhatsApp<//>
      ${call}
    </div>`;
  }
  const links = linksTo(w, w.coach, clean);
  return html`<div class="grid2 sb-reach-btns">
    <a class="btn primary" href=${links.sms} onClick=${() => haptic("tap")} aria-label=${`Envoyer à ${coach} par SMS`}><${Icon} name="message-square-text" />SMS</a>
    <a class="btn secondary" href=${links.whatsapp} target="_blank" rel="noopener noreferrer" onClick=${() => haptic("tap")}
      aria-label=${`Envoyer à ${coach} par WhatsApp`}><${Icon} name="message-circle" />WhatsApp</a>
    ${call}
  </div>`;
}

/**
 * Feuille « Prévenir {coach} » : le message (modifiable), SMS, WhatsApp, « Copier ». `back` : un geste de plus dans le
 * pied de la feuille, toujours visible (après un déplacement : « Finalement, je la fais aujourd'hui », EN-13).
 * @param {{ open: boolean, coach: string, text: string, onClose: () => void, title?: string, lead?: string,
 *   back?: { label: string, onClick: () => void }|null }} p
 */
export function ReachSheet({ open, coach, text, onClose, title, lead, back = null }) {
  const toast = useToast();
  const [msg, setMsg] = useState(text);
  // Chaque ouverture repart du message prévu (une feuille rouverte pour un autre message ne garde pas l'ancien).
  useEffect(() => { if (open) setMsg(text); }, [open, text]);
  const clean = msg.trim();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(clean);
      haptic("success");
      toast("Message copié : colle-le dans ta conversation avec " + coach + ".", { tone: "ok" });
    } catch {
      toast("Copie impossible ici : appuie longuement sur le message pour le copier.", { tone: "danger" });
    }
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title=${title || `Prévenir ${coach}`}
      footer=${html`${back && html`<${Button} kind="ghost" block icon="rotate-ccw" onClick=${back.onClick}>${back.label}<//>`}<${Button} kind="secondary" block onClick=${onClose}>Fermer<//>`}>
    <div class="stack sb-reach-sheet" style="--gap:12px">
      <p class="small sub" style="margin:0">${lead || `Cette app n'envoie rien à ${coach} depuis ce téléphone. ${sendItSelf(store.get(), coach)}`}</p>
      <${TextArea} value=${msg} onInput=${setMsg} rows=${4} maxLength=${1000} label=${`Message pour ${coach}`} />
      <${ReachButtons} coach=${coach} text=${msg} />
      <${Button} kind="ghost" icon="copy" disabled=${!clean} onClick=${copy}>Copier le message<//>
    </div>
  <//>`;
}
