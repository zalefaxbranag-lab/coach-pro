// @ts-check
/* Élève invité dont l'app vit sur un AUTRE téléphone (`studentAway`, engine/reach.js). En V1, rien ne passe d'un appareil à
   l'autre : ce que le coach écrit ici n'arrive pas chez l'élève, ce que l'élève note n'arrive pas ici. Le pendant, côté
   coach, de src/views/student/coach-reach.js : jamais « envoyé » là où rien ne part ; le message se transmet par WhatsApp
   ou SMS, déjà écrit. */
import { html } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { studentAway } from "../../engine/index.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { outsideLinks } from "../shared/outside-links.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * « Lucas le lira dans votre fil. », ou, si son app est sur un autre téléphone, ce qu'il en est vraiment.
 * @param {World} w @param {Client|null|undefined} c @param {string} said phrase quand le fil arrive chez l'élève @param {string} first
 */
export const willRead = (w, c, said, first) => (studentAway(w, c) ? `En démo, ton fil n'arrive pas sur le téléphone de ton élève : préviens ${first} toi-même.` : said);

/**
 * Sous le fil d'un élève dont l'app est sur un autre téléphone : rien ne part d'ici, et le dernier message du coach se
 * transmet d'un geste. @param {{ first: string, text: string }} props `text` : dernier message écrit, "" sinon
 */
export function AwayBox({ first, text }) {
  const toast = useToast();
  const clean = text.trim(), links = outsideLinks(clean);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(clean);
      haptic("success");
      toast(`Message copié : colle-le dans ta conversation avec ${first}.`, { tone: "ok" });
    } catch { toast("Copie impossible ici : appuie longuement sur le message pour le copier.", { tone: "danger" }); }
  };
  return html`<div class="card pad flat stack ca-away" style="--gap:10px">
    <p class="small"><${Icon} name="smartphone" class="ca-inline" /><span class="strong">En démo, rien ne part d'ici vers le téléphone de ${first}.</span>
      ${" "}${clean ? "Envoie-lui ton dernier message toi-même :" : "Écris ton message : tu pourras l'envoyer par WhatsApp ou SMS."}</p>
    ${clean && html`<p class="small sub clamp2 ca-away-msg">« ${clean} »</p>
      <div class="ca-row-acts">
        <a class="btn secondary ca-tap" href=${links.whatsapp} target="_blank" rel="noopener noreferrer" onClick=${() => haptic("tap")} aria-label=${`Envoyer à ${first} par WhatsApp`}><${Icon} name="message-circle" />WhatsApp</a>
        <a class="btn secondary ca-tap" href=${links.sms} onClick=${() => haptic("tap")} aria-label=${`Envoyer à ${first} par SMS`}><${Icon} name="message-square-text" />SMS</a>
        <${Button} kind="ghost" icon="copy" class="ca-tap" onClick=${copy}>Copier<//>
      </div>`}
  </div>`;
}
