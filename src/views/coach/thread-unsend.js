// @ts-check
/**
 * Retirer un message du fil, côté coach (#127) : pas le bon élève, une faute, un message groupé parti trop vite. Tant que l'élève
 * n'a pas ouvert le fil, il disparaît de son app, et ce qu'il avait réglé revient (question, relance, bilan à valider). Lu, il
 * reste : un mot d'excuse est prêt. Les règles sont celles du moteur (src/engine/unsend.js).
 */
import { html, useRef } from "../../lib/html.js";
import { store, forgetBlob } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { deNom } from "../../lib/elision.js";
import * as E from "../../engine/index.js";
import { Button, List, Row } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Message} Message */

/** Le mot prêt quand l'élève a déjà lu. Ni « désolé », ni « désolée ». */
export const SORRY = "Oublie mon dernier message, il ne t'était pas destiné. Pardon pour ça !";

/**
 * @param {{ w: World, client: Client, m: Message|null, onClose: () => void, onWrite: (text: string) => void }} p
 *   m : le message touché (null : feuille fermée) ; onWrite : un texte à remettre dans la réponse (celui qui vient d'être retiré,
 *   ou le mot d'excuse)
 */
export function UnsendSheet({ w, client, m, onClose, onWrite }) {
  const toast = useToast();
  const kept = useRef(m);
  if (m) kept.current = m; // le temps de se fermer, la feuille garde ses mots
  const x = kept.current, first = client.firstName || "ton élève";
  const state = x ? E.unsendState(w, x, "coach") : "", away = E.studentAway(w, client);
  const copies = E.unseenCopies(w, x).length, bilan = !!x && !!x.ref && x.ref.type === "bilan";
  /** @param {(n: World, now: number) => World} fn @param {string} said */
  const go = (fn, said) => {
    if (!m) return;
    const now = Date.now(), token = store.update("Message retiré", n => fn(n, now));
    onClose();
    if (!token) { toast(`Trop tard : ${first} vient de le lire.`, { tone: "danger" }); return; }
    haptic("tick");
    forgetBlob(m.blobId);
    if (m.text) onWrite(m.text);
    toast(said, { icon: "trash-2", undo: () => store.revert(token) });
  };
  const id = x ? { clientId: x.clientId, messageId: x.id } : null;
  const what = x && (x.text ? `« ${x.text} »` : x.kind === "vocal" ? "Note vocale" : "Photo");
  return html`<${Sheet} open=${!!m} onClose=${onClose} title="Retirer ce message ?"
    footer=${state === "lu" ? html`<${Button} kind="primary" block icon="pencil" onClick=${() => { haptic("tap"); onClose(); onWrite(SORRY); }}>Préparer un mot d'excuse<//>` : null}>
    ${x && html`<div class="stack" style="--gap:12px">
      <p class="small sub clamp2 wrap-any">${what}</p>
      ${state === "lu" ? html`<p>${first} l'a déjà lu : il reste dans ses messages.</p>` : html`<${List}>
        <${Row} icon="trash-2" tone="danger" title=${copies > 1 ? `Pour ${first} seulement` : "Le retirer"} chevron=${false}
          onClick=${() => go((n, now) => E.unsend(n, { ...id, by: "coach" }, now), bilan ? "Message retiré : son bilan est de nouveau à valider." : "Message retiré.")}
          sub=${away ? "Il n'est que dans ton espace." : "Pas encore lu : il disparaît de son app."} />
        ${copies > 1 && html`<${Row} icon="users" tone="danger" title="Pour tout le monde" chevron=${false}
          onClick=${() => go((n, now) => E.unsendAll(n, id, now), `Message retiré chez ${copies} personnes.`)} sub=${`Chez les ${copies} qui ne l'ont pas encore lu.`} />`}
      <//>
      <p class="xs muted">${away ? "Parti aussi par WhatsApp ou SMS ? Là-bas, il reste." : `Le début a pu s'afficher sur l'accueil ${deNom(first)}.`}</p>`}
    </div>`}
  <//>`;
}
