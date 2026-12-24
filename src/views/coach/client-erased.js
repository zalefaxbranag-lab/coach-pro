// @ts-check
/* La fiche de quelqu'un qui a effacé son compte : ce qui venait de son app n'est plus là (engine/erased.js). Restent son nom, son numéro,
   ses paiements et les notes du coach. Un seul geste : l'ajouter à nouveau, avec un lien neuf. */
import { html } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { dayKey, fmtLong } from "../../lib/dates.js";
import { tzOf } from "../../engine/index.js";
import { Avatar, Button, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { CallButton } from "../shared/call.js";
import { ActivitySection, NotesSection } from "./client-admin.js";
import { fullName, longName } from "./queue-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** @param {{ w: World, client: Client, now: number, base: string }} props */
export function ErasedFiche({ w, client, now, base }) {
  const nav = useNav(), name = fullName(client), first = client.firstName || name;
  return html`<div class="scroll ca-scope ca-fiche ca-bar-name">
    <${TopBar} title=${name} fallback=${`${base}/eleves`} />
    <div class="page ca-erased">
      <header class="ca-fhead">
        <${Avatar} person=${client} size="l" />
        <div class="grow"><div class=${`h2 wrap-any ca-fname${longName(name) ? " long" : ""}`}>${name}</div>
          <p class="ca-fstate t-info"><${Icon} name="log-out" /><span class="wrap-any">${`Compte effacé le ${fmtLong(dayKey(client.erasedAt || now, tzOf(client)))}`}</span></p></div>
      </header>
      <p class="small sub ca-fnote">Ses séances, ses messages et ses mesures ne sont plus là. Tu gardes son nom, ses paiements et tes notes.</p>
      <div class="ca-fhead-acts">
        <${Button} kind="primary" icon="user-plus" onClick=${() => { haptic("tap"); nav.go(`${base}/inviter?comme=${encodeURIComponent(client.id)}`); }}>Ajouter à nouveau<//>
        ${client.phone && html`<${CallButton} person=${client} name=${first} kind="secondary" />`}
      </div>
      <section class="ca-sec" aria-label="Paiements"><${ActivitySection} w=${w} client=${client} now=${now} /></section>
      <section class="ca-sec" aria-label="Tes notes"><h2 class="ca-sec2-h">Tes notes</h2><${NotesSection} w=${w} client=${client} now=${now} /></section>
    </div>
  </div>`;
}
