// @ts-check
/* « Prévenir {coach} » : sur le téléphone d'un élève invité, rien ne part vers le coach (pas de synchronisation en V1).
   Le message est déjà écrit (et modifiable) : un toucher l'envoie par SMS ou par WhatsApp (l'élève choisit le contact
   dans l'app qui s'ouvre), ou le copie. `ReachSheet` : une feuille ; `ReachButtons` : les deux boutons, en ligne, sous
   un avertissement déjà affiché (résultat d'une douleur). */
import { html, useState, useEffect } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { outsideLinks } from "../shared/outside-links.js";

/**
 * SMS et WhatsApp avec `text` déjà écrit. Texte vide : boutons grisés.
 * @param {{ coach: string, text: string }} p
 */
export function ReachButtons({ coach, text }) {
  const clean = String(text || "").trim();
  if (!clean) {
    return html`<div class="grid2 sb-reach-btns">
      <${Button} kind="primary" icon="message-square-text" disabled=${true}>SMS<//>
      <${Button} kind="secondary" icon="message-circle" disabled=${true}>WhatsApp<//>
    </div>`;
  }
  const links = outsideLinks(clean);
  return html`<div class="grid2 sb-reach-btns">
    <a class="btn primary" href=${links.sms} onClick=${() => haptic("tap")} aria-label=${`Envoyer à ${coach} par SMS`}><${Icon} name="message-square-text" />SMS</a>
    <a class="btn secondary" href=${links.whatsapp} target="_blank" rel="noopener noreferrer" onClick=${() => haptic("tap")}
      aria-label=${`Envoyer à ${coach} par WhatsApp`}><${Icon} name="message-circle" />WhatsApp</a>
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
      <p class="small sub" style="margin:0">${lead || `Cette app n'envoie rien à ${coach} depuis ce téléphone. Envoie-lui ce message toi-même : tu choisis ${coach} dans tes contacts.`}</p>
      <${TextArea} value=${msg} onInput=${setMsg} rows=${4} maxLength=${1000} label=${`Message pour ${coach}`} />
      <${ReachButtons} coach=${coach} text=${msg} />
      <${Button} kind="ghost" icon="copy" disabled=${!clean} onClick=${copy}>Copier le message<//>
    </div>
  <//>`;
}
