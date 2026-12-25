// @ts-check
/* Ce qui part vraiment vers l'élève : le pendant, côté coach, de src/views/student/coach-reach.js. Jamais « envoyé » là où rien
   ne part.
   - Démo, élève dont l'app vit sur un AUTRE téléphone (`studentAway`, engine/reach.js) : rien ne passe d'un appareil à l'autre ;
     le message se transmet par WhatsApp ou SMS, déjà écrit.
   - Vrai suivi (`linked`) sans réseau : c'est gardé, et ça partira tout seul (`sentSaid`, `waitingLabel`). */
import { html } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { cap, joinFr, oneDot } from "../../lib/format.js";
import { clientOf, daysOf, deNom, sessionsUnseen, shownName, studentAway } from "../../engine/index.js";
import { linked } from "../../engine/reach.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { linksTo } from "../shared/outside-links.js";
import { syncState, unsent } from "../../sync/state.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/**
 * « Lucas le lira dans votre fil. », ou, si son app est sur un autre téléphone, ce qu'il en est vraiment.
 * @param {World} w @param {Client|null|undefined} c @param {string} said phrase quand le fil arrive chez l'élève @param {string} first
 */
export const willRead = (w, c, said, first) => (studentAway(w, c) ? `En démo, rien ne part d'ici vers son téléphone : préviens ${first} toi-même.` : said);

/**
 * Suivi à distance d'un élève dont l'app est sur un autre téléphone, sans une séance notée ici : le coach ne voit rien de
 * ce qui s'y passe. Sa fiche et la liste ne montrent donc ni « Première séance demain », ni semaine, ni tendances.
 * @param {World} w @param {Client} c
 */
export const farAway = (w, c) => sessionsUnseen(w, c) && c.format === "distance"
  && !Object.values(daysOf(w, c.id)).some(d => !!d && Array.isArray(d.sessions) && d.sessions.length > 0);

/**
 * Ce qu'une fiche ne sait pas du jour (suivi en présentiel ou hybride) : « Forme, poids et repas : sur son téléphone. En démo,
 * rien n'en arrive ici. » Jamais « rien noté ». @param {string[]} parts
 */
export const phoneLine = parts => (parts.length ? `${cap(joinFr(parts))} : sur son téléphone. En démo, rien n'en arrive ici.` : "");

/** « le téléphone de Lucas », « les téléphones de Lucas et Zoé ». @param {string[]} names */
const phonesOf = names => (names.length === 1 ? `le téléphone ${deNom(names[0])}` : `les téléphones ${deNom(joinFr(names))}`);

/** Après « Envoyer » dans le fil, la file ou Activité : rien n'est parti, le message est gardé. @param {string} first @param {boolean|'photo'} [kind] true : une note vocale */
export const keptHere = (first, kind = false) => `${kind === "photo" ? "Photo gardée" : kind ? "Note vocale gardée" : "Message gardé"} ici : rien ne part vers ${phonesOf([first])}.`;

/** Un vrai suivi, mais pas de réseau en ce moment. @param {World|null|undefined} w */
export const noNetwork = w => linked(w) && syncState().phase === "off";

/**
 * Ce que l'app dit après un envoi : `said`, sauf sans réseau dans un vrai suivi, où rien n'est encore parti. `done` : ce qui est
 * fait tout de suite, réseau ou pas (« Bilan validé. »). @param {World} w @param {string} said @param {string} [done]
 */
export const sentSaid = (w, said, done = "") => (noNetwork(w) ? `${done ? `${done} ` : ""}Pas de réseau : ça partira tout seul, dès qu'il revient.` : said);

/** Sous un message du coach pas encore parti : « En attente du réseau », « Envoi… » ; "" sinon. @param {World} w @param {string} cid @param {string} id */
export const waitingLabel = (w, cid, id) => (!linked(w) || !unsent(cid, `msg:${id}`) ? "" : syncState().phase === "off" ? "En attente du réseau" : "Envoi…");

/** Prénoms, parmi ces élèves, de ceux dont l'app est sur un autre téléphone. @param {World} w @param {string[]} ids */
export const awayNames = (w, ids) => ids.map(id => clientOf(w, id)).filter(c => studentAway(w, c)).map(c => shownName(w, /** @type {Client} */ (c)) || "ton élève");

/**
 * À la suite d'un message qui parle de plusieurs élèves (programme assigné, modèle appliqué) : « En démo, rien ne part vers le
 * téléphone de Lucas : préviens Lucas toi-même. » "" quand personne n'est dans ce cas. @param {World} w @param {string[]} ids
 */
export function awayTail(w, ids) {
  const far = awayNames(w, ids);
  return far.length ? `En démo, rien ne part vers ${phonesOf(far)} : préviens${far.length > 1 ? "-les" : ` ${far[0]}`} toi-même.` : "";
}

/**
 * Message à plusieurs : ce qui part vraiment. `done` : après l'envoi ; `hint` : avant, sous le texte ("" : tout part).
 * @param {World} w @param {string[]} ids destinataires @param {string} word « élève » @param {string} words « élèves »
 */
export function groupWords(w, ids, word, words) {
  const far = awayNames(w, ids), n = ids.length - far.length, who = `${n} ${n > 1 ? words : word}`;
  const sent = sentSaid(w, `Message envoyé à ${who}, ${n > 1 ? "chacun " : ""}dans ses messages.`);
  return {
    who, far: far.length,
    done: !far.length ? sent : !n ? `Message gardé ici : rien ne part vers ${phonesOf(far)}.` : `${sent} Rien ne part vers ${phonesOf(far)}.`,
    hint: !far.length ? "" : `${oneDot(`En démo, ce message n'arrive pas sur ${phonesOf(far)}.`)} Envoie-le aussi par WhatsApp ou SMS, depuis ${far.length > 1 ? "leurs messages" : "ses messages"}.`,
  };
}

/**
 * Sous le fil d'un élève dont l'app est sur un autre téléphone : rien ne part d'ici, et le dernier message du coach se
 * transmet d'un geste, à son numéro s'il est noté. @param {{ w: World, client: Client, first: string, text: string }} props `text` : dernier message écrit, "" sinon
 */
export function AwayBox({ w, client, first, text }) {
  const toast = useToast();
  const clean = text.trim(), links = linksTo(w, client, clean);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(clean);
      haptic("success");
      toast(`Message copié : colle-le dans ta conversation avec ${first}.`, { tone: "ok" });
    } catch { toast("Copie impossible ici : appuie longuement sur le message pour le copier.", { tone: "danger" }); }
  };
  return html`<div class="card pad flat stack ca-away" style="--gap:10px">
    <p class="small"><${Icon} name="smartphone" class="ca-inline" /><span class="strong">${oneDot(`En démo, rien ne part d'ici vers ${phonesOf([first])}.`)}</span>
      ${" "}${clean ? "Envoie-lui ton dernier message toi-même :" : "Écris ton message : tu pourras l'envoyer par WhatsApp ou SMS."}</p>
    ${clean && html`<p class="small sub clamp2 ca-away-msg">« ${clean} »</p>
      <div class="ca-row-acts">
        <a class="btn secondary ca-tap" href=${links.whatsapp} target="_blank" rel="noopener noreferrer" onClick=${() => haptic("tap")} aria-label=${`Envoyer à ${first} par WhatsApp`}><${Icon} name="message-circle" />WhatsApp</a>
        <a class="btn secondary ca-tap" href=${links.sms} onClick=${() => haptic("tap")} aria-label=${`Envoyer à ${first} par SMS`}><${Icon} name="message-square-text" />SMS</a>
        <${Button} kind="ghost" icon="copy" class="ca-tap" onClick=${copy}>Copier<//>
      </div>`}
  </div>`;
}
