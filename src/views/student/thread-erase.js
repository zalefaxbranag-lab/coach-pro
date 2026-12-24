// @ts-check
/**
 * Effacer un message du fil (#127) : seulement de son téléphone (quelqu'un peut le regarder, et le coach garde le sien), ou pour
 * les deux tant que le coach ne l'a pas ouvert (mot regretté, parti trop vite). Un message lu, ou qui a prévenu d'un signe grave,
 * reste chez le coach : c'est dit. Les règles sont celles du moteur (src/engine/unsend.js).
 */
import { html, useRef } from "../../lib/html.js";
import { store, forgetBlob } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { List, Row } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { frSpace } from "./thread-model.js";
import { coachUnreached } from "./coach-reach.js";

/** @typedef {import("../../lib/types.js").Message} Message */

/** Ce que l'effacement laisse au coach. @param {'ok'|'lu'|'alerte'|''} state @param {string} coach */
const keeps = (state, coach) => (state === "alerte" ? `Il a prévenu ${coach} d'un signe grave : ${coach} le garde.` : state === "lu" ? `${coach} l'a déjà lu et le garde.` : `${coach} le garde.`);

/**
 * @param {{ w: import("../../lib/types.js").World, m: Message|null, coachName: string, onClose: () => void, onGone: (id: string) => void }} p
 *   m : le message touché (null : feuille fermée) ; onGone : il n'est plus sur ce téléphone
 */
export function EraseSheet({ w, m, coachName, onClose, onGone }) {
  const toast = useToast();
  const kept = useRef(m);
  if (m) kept.current = m; // le temps de se fermer, la feuille garde ses mots
  const x = kept.current;
  const alone = coachUnreached(w), state = x ? E.unsendState(w, x, "eleve") : "";
  /** @param {string} label @param {(n: import("../../lib/types.js").World, now: number) => import("../../lib/types.js").World} fn @param {string} said @param {boolean} files le fichier part avec lui */
  const go = (label, fn, said, files) => {
    if (!m) return;
    const now = Date.now(), token = store.update(label, n => fn(n, now));
    onClose();
    if (!token) { toast("Impossible à effacer. Réessaie.", { tone: "danger" }); return; }
    haptic("tick");
    onGone(m.id);
    if (files) forgetBlob(m.blobId);
    toast(said, { icon: "trash-2", undo: () => store.revert(token) });
  };
  const id = x ? { clientId: x.clientId, messageId: x.id } : null;
  const hide = () => go("Message effacé", (n, now) => E.hideMessage(n, id, now), "Effacé de ton téléphone.", alone);
  const unsend = () => go("Message retiré", (n, now) => E.unsend(n, { ...id, by: "eleve" }, now), "Message retiré.", true);
  const said = x && (x.kind === "photo" ? "Photo" : x.kind === "vocal" ? "Note vocale" : "");
  return html`<${Sheet} open=${!!m} onClose=${onClose} title="Effacer ce message ?">
    ${x && html`<div class="stack" style="--gap:12px">
      <p class="small sub clamp2 wrap-any">${x.text ? `« ${frSpace(x.text)} »` : said}</p>
      <${List}>
        <${Row} icon="smartphone" title="De mon téléphone" onClick=${hide} chevron=${false}
          sub=${alone ? "Il n'est qu'ici : il disparaît pour de bon." : keeps(state, coachName)} />
        ${state === "ok" && !alone && html`<${Row} icon="trash-2" tone="danger" title="Pour nous deux" onClick=${unsend} chevron=${false}
          sub=${`${coachName} n'a pas encore ouvert vos messages.`} />`}
      <//>
      ${state === "ok" && !alone && html`<p class="xs muted">Le début de ton message a pu s'afficher dans sa liste.</p>`}
    </div>`}
  <//>`;
}
