// @ts-check
/* « Prévenir {coach} » : sur le téléphone d'un élève invité, rien ne part vers le coach (pas de synchronisation en V1).
   Le message est déjà écrit (et modifiable) : un toucher ouvre la conversation avec le coach, par SMS ou par WhatsApp (à
   son numéro s'il l'a donné, sinon l'élève choisit le contact dans l'app qui s'ouvre), ou le copie ; un autre l'appelle.
   Un message réécrit qui parle d'un signe (« j'ai fait un malaise hier ») a sa conduite, comme dans le fil (health-said.js,
   ELV-02). `ReachSheet` : une feuille ; `ReachButtons` : les boutons, en ligne, sous un avertissement déjà affiché
   (résultat d'une douleur) ; `TellCoach` : un seul bouton, qui ouvre la feuille, là où l'app dit de prévenir soi-même. */
import { html, useState, useLayoutEffect } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { store, useWorld } from "../../lib/store.js";
import { linksTo } from "../shared/outside-links.js";
import { CallButton } from "../shared/call.js";
import { coachAway, coachLater, sendItSelf } from "./coach-reach.js";
import { linked } from "../../engine/reach.js";
import { NB } from "./settings-words.js";
import { useFieldSaid } from "./health-said.js";

/**
 * SMS et WhatsApp avec `text` déjà écrit, et « Appeler {coach} » s'il a donné son numéro. Texte vide : les deux premiers
 * sont grisés. `onSend` : au toucher, avant que l'autre app s'ouvre ; `soft` : l'écran a déjà son bouton plein (« Continuer la séance »).
 * @param {{ coach: string, text: string, onSend?: () => void, soft?: boolean }} p
 */
export function ReachButtons({ coach, text, onSend, soft = false }) {
  const clean = String(text || "").trim(), w = store.get();
  const call = html`<${CallButton} person=${w.coach} name=${coach} class="sb-reach-call" number />`;
  if (!clean) {
    return html`<div class="grid2 sb-reach-btns">
      <${Button} kind="primary" icon="message-square-text" disabled=${true}>SMS<//>
      <${Button} kind="secondary" icon="message-circle" disabled=${true}>WhatsApp<//>
      ${call}
    </div>`;
  }
  const links = linksTo(w, w.coach, clean), sent = () => { haptic("tap"); if (onSend) onSend(); };
  return html`<div class="grid2 sb-reach-btns">
    <a class=${`btn ${soft ? "secondary" : "primary"}`} href=${links.sms} onClick=${sent} aria-label=${`Envoyer à ${coach} par SMS`}><${Icon} name="message-square-text" />SMS</a>
    <a class="btn secondary" href=${links.whatsapp} target="_blank" rel="noopener noreferrer" onClick=${sent}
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
  // Chaque ouverture repart du message prévu, avant d'être peinte : l'ancien ne se lit pas, et ne part pas, même un instant.
  useLayoutEffect(() => { if (open) setMsg(text); }, [open, text]);
  const clean = msg.trim();
  // Seulement ses mots à lui : le message prévu dit déjà ce que l'app sait (une alerte levée plus tôt).
  const w = store.get(), said = useFieldSaid(w.clients.find(c => c.id === w.me.clientId));
  const read = () => { if (clean !== text.trim()) said.check(clean); };
  const copy = async () => {
    read();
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
      <p class="small sub" style="margin:0">${lead || (coachLater(w) ? `Pas de réseau${NB}: ça partira tout seul plus tard. Un SMS ou un appel passe souvent quand même.` : `Cette app n'envoie rien à ${coach} depuis ce téléphone. ${sendItSelf(w, coach)}`)}</p>
      <${TextArea} value=${msg} onInput=${setMsg} rows=${4} maxLength=${1000} label=${`Message pour ${coach}`} />
      ${said.card}
      <${ReachButtons} coach=${coach} text=${msg} onSend=${read} />
      <${Button} kind="ghost" icon="copy" disabled=${!clean} onClick=${copy}>Copier le message<//>
    </div>
  <//>`;
}

/**
 * « Prévenir {coach} » : le bouton posé sous « Préviens Léa toi-même », et sa feuille avec le message déjà écrit. Une consigne sans
 * bouton laissait l'élève chercher comment faire, juste après un malaise. Vrai suivi : c'est parti tout seul, reste « Appeler {coach} »
 * s'il a donné son numéro (`call` false : rien ne presse, un bilan) ; sans réseau, tout le message à envoyer autrement. Rien dans la
 * démo partagée (il reçoit tout), ni en solo.
 * @param {{ coach: string|null|undefined, text: string, label?: string, kind?: 'primary'|'secondary'|'soft'|'ghost', icon?: string, class?: string, call?: boolean }} p
 */
export function TellCoach({ coach, text, label, kind = "secondary", icon = "send", class: extra = "", call = true }) {
  const [open, setOpen] = useState(false), w = useWorld();
  if (!coach) return null;
  // Le réseau revient pendant que la feuille est ouverte : elle reste, le message est peut-être en cours d'écriture.
  if (!open && !coachAway(w)) return call && linked(w) ? html`<${CallButton} person=${w.coach} name=${coach} class=${`block ${extra}`.trim()} />` : null;
  const name = label || `Prévenir ${coach}`;
  return html`<${Button} kind=${kind} block icon=${icon} class=${extra} onClick=${() => setOpen(true)}>${name}<//>
    <${ReachSheet} open=${open} coach=${coach} text=${text} title=${name} onClose=${() => setOpen(false)} />`;
}
