// @ts-check
/* « 12 invitations à envoyer » : le rappel, tant qu'il en reste (liste des élèves, À traiter). Une seule ligne pour toutes :
   la file du coach ne se remplit pas d'invitations. */
import { html } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { plural } from "../../lib/format.js";
import { haptic } from "../../lib/haptics.js";
import { Avatar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { toSendOf } from "./invite-data.js";

/** @param {{ w: import("../../lib/types.js").World, base: string }} props */
export function ToSendBar({ w, base }) {
  const nav = useNav(), list = toSendOf(w), n = list.length;
  if (!n) return null;
  const label = `${plural(n, "invitation")} à envoyer`;
  const go = () => { haptic("tap"); nav.go(n > 1 ? `${base}/inviter?envoyer=1` : `${base}/inviter?eleve=${encodeURIComponent(list[0].id)}`); };
  return html`<button type="button" class="card ca-bilans cc-tosend" onClick=${go} aria-label=${`${label}. Les envoyer`}>
    <span class="tile" aria-hidden="true"><${Icon} name="send" /></span>
    <span class="ca-bilans-txt" aria-hidden="true"><span class="strong tnum">${label}</span></span>
    <span class="ca-faces" aria-hidden="true">${list.slice(0, 3).map(c => html`<${Avatar} key=${c.id} person=${c} size="s" />`)}</span>
    <${Icon} name="chevron-right" class="chev" />
  </button>`;
}
