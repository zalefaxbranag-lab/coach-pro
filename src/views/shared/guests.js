// @ts-check
/* Quelqu'un est entré dans le suivi d'un élève avec son lien, depuis un autre appareil. Souvent, c'est l'élève (le lien ouvert dans une
   messagerie, puis dans Safari). Parfois non : la question se pose dès son arrivée, et « Non » le met dehors sans attendre le coach. */
import { html, useState } from "../../lib/html.js";
import { logError, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { fmtAgo } from "../../lib/dates.js";
import { haptic } from "../../lib/haptics.js";
import { accountMail, cutGuests, knownGuest } from "../../sync/state.js";
import { Icon } from "../../ui/icons.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { onDevice, troubleOf } from "./account-words.js";

/**
 * Couper ceux qui sont entrés par un lien après l'élève, et fermer ce lien. @param {() => void} [after]
 * @returns {{ busy: boolean, cut: () => Promise<void> }}
 */
export function useCutGuests(after) {
  const nav = useNav(), confirm = useConfirm(), toast = useToast(), [busy, setBusy] = useState(false);
  const cut = async () => {
    if (busy) return;
    if (!(await confirm({ title: "Couper cet appareil ?", text: "Ton suivi s'efface de là-bas, et ton lien ne marche plus. Ici, rien ne change.", confirmLabel: "Couper", danger: true }))) return;
    setBusy(true);
    try {
      const r = await cutGuests();
      if (r.error) throw new Error(r.error);
      haptic("success");
      // Le lien est fermé : sans mot de passe, un téléphone perdu ne ramènerait plus ici.
      if (accountMail()) toast("C'est coupé. Ton lien ne marche plus.", { tone: "ok" });
      else toast("C'est coupé. Choisis un mot de passe pour pouvoir revenir.", { tone: "ok", action: { label: "Choisir", onClick: () => nav.go("/suivi/compte") } });
      if (after) after();
    } catch (e) { toast(troubleOf(e).text, { tone: "danger" }); }
    setBusy(false);
  };
  return { busy, cut };
}

/** La question, en haut de l'écran, et ses deux réponses. @param {{ guest: import("../../sync/engine.js").Guest }} props */
export function Stranger({ guest }) {
  const now = useNow(30000), { busy, cut } = useCutGuests();
  return html`<div class="link-top warn ask" role="alert"><${Icon} name="shield-alert" />
    <span class="grow">${`Ton suivi a été ouvert ${onDevice(guest.on)}, ${fmtAgo(guest.at, now)}. C'était toi ?`}</span>
    <span class="ask-2"><button type="button" disabled=${busy} onClick=${() => { haptic("tick"); void knownGuest().catch(e => logError("invité", e)); }}>Oui, c'était moi</button>
      <button type="button" disabled=${busy} onClick=${cut}>Non, couper</button></span></div>`;
}
