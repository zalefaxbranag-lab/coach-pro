// @ts-check
/* Envoyer les invitations prêtes, une par une : la personne suivante est toujours sous le pouce (WhatsApp, SMS, copie),
   l'app garde le compte et se souvient de qui reste, même si le téléphone referme l'app entre deux conversations. L'app ne
   voit pas ce qui se passe dans WhatsApp : elle note « envoyée » au toucher, et « Annuler » la remet à envoyer. Un seul
   message pour tout le monde, modifiable, avec le prénom et le lien de chacun. */
import { html, useState, useRef, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { plural } from "../../lib/format.js";
import { dayKey, fmtAgo } from "../../lib/dates.js";
import { phoneOf, showPhone } from "../../lib/phone.js";
import { haptic } from "../../lib/haptics.js";
import { mots } from "../../lib/elision.js";
import { TopBar, Button, LinkButton, Empty, ProgressBar, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast, useCloseToasts } from "../../ui/screen.js";
import { linksTo } from "../shared/outside-links.js";
import { isLinked } from "../../lib/link.js";
import { clientLink, useSync } from "../../sync/state.js";
import { NAME_SLOT, LINK_SLOT, alreadyPaid, fillMessage, goalLabel, dropInvite, inviteMessage, knownFirst, linkOf, markSent, priceLine, sentWords, toSendOf } from "./invite-data.js";
import { LIST_KEY } from "./invite-many.js";
import { loadDraft, saveDraft, clearDraft } from "./queue-drafts.js";
import { nb } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("./invite-data.js").SentBy} SentBy */

/** Brouillon du message commun. */
export const MESSAGE_KEY = "invitations";
/** Le lien touché s'ouvre d'abord ; la personne suivante arrive ensuite (sinon le doigt ouvrirait SA conversation). */
const NEXT_MS = 700;

/** Invitations envoyées aujourd'hui et pas encore acceptées, la dernière d'abord. @param {World} w @param {number} now @returns {Client[]} */
export function sentTodayOf(w, now) {
  const tz = E.coachTzOf(w), today = dayKey(now, tz);
  return w.clients.filter(c => c && c.status !== "termine" && c.invite && c.invite.by && !c.invite.toSend && E.awaitingInvite(c, E.daysOf(w, c.id)) && dayKey(c.invite.sentAt, tz) === today)
    .sort((a, b) => /** @type {any} */ (b.invite).sentAt - /** @type {any} */ (a.invite).sentAt);
}
/** @param {Client} c @param {string} word */
const nameOf = (c, word) => (knownFirst(c) ? `${c.firstName} ${c.lastName || ""}`.trim() : `Ton ${word}`);

/** @param {{ base: string }} props */
export function InviteSend({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast(), closeToasts = useCloseToasts();
  const now = useNow(30000);
  const word = w.coach?.word || "élève";
  const [held, setHeld] = useState(/** @type {string|null} */ (null));
  const [later, setLater] = useState(/** @type {string[]} */ ([]));
  const [own, setOwn] = useState(() => { const d = loadDraft(store.get(), MESSAGE_KEY); return d ? d.text : null; });
  const [writing, setWriting] = useState(false), msgBox = useReveal(writing);
  const [copyBox, setCopyBox] = useState("");
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const real = isLinked(w.ns), sync = useSync(); // un vrai lien s'ouvre une fois déposé : jusque-là, il ne part pas
  const waiting = toSendOf(w), sent = sentTodayOf(w, now), total = waiting.length + sent.length;
  const line = [...waiting.filter(c => !later.includes(c.id)), ...later.map(id => waiting.find(c => c.id === id)).filter(c => !!c)];
  const c = (held && w.clients.find(x => x.id === held)) || line[0] || null;
  const more = loadDraft(w, LIST_KEY);

  /** Le message de cette personne : celui du coach s'il en a écrit un, sinon celui de l'app. @param {Client} x */
  const messageFor = x => {
    const link = linkOf(w, x), first = knownFirst(x);
    return own !== null ? fillMessage(own, first, link) : inviteMessage(first, link, !!E.programFor(w, x.id), real);
  };
  /** @param {Client} x @param {SentBy} by */
  const sentBy = (x, by) => {
    closeToasts(); // « 12 invitations prêtes. Annuler » : trop tard dès que l'une est partie
    setHeld(x.id); setCopyBox("");
    store.update(`Lien ${E.deNom(nameOf(x, word))} envoyé`, y => markSent(y, x.id, by, Date.now()));
    haptic("success");
    clearTimeout(timer.current);
    timer.current = /** @type {any} */ (setTimeout(() => setHeld(null), NEXT_MS));
  };
  /** @param {Client} x */
  const copy = async x => {
    const text = messageFor(x);
    try { await navigator.clipboard.writeText(text); } catch {
      setCopyBox(text);
      toast(nb("Copie automatique impossible ici : le message est affiché, copie-le."), { icon: "copy" });
      return;
    }
    sentBy(x, "copie");
    toast(`Message copié : colle-le dans ta conversation avec ${nameOf(x, word)}.`, { tone: "ok", icon: "copy" });
  };
  /** @param {Client} x */
  const back = x => { haptic("tick"); store.update(`Lien ${E.deNom(nameOf(x, word))} à envoyer`, y => markSent(y, x.id, null, Date.now())); };
  /** @param {Client} x */
  const drop = x => {
    const token = store.update(`Ajout ${E.deNom(nameOf(x, word))} annulé`, y => dropInvite(y, x.id, Date.now()));
    if (!token) return;
    haptic("tick"); clearTimeout(timer.current); setHeld(null);
    toast(`${nameOf(x, word)} : ajout annulé.${alreadyPaid(x) ? " Ce qui est déjà payé reste dans Paiements." : ""}`, { undo: () => store.revert(token) });
  };
  /** @param {Client} x */
  const page = x => { haptic("tap"); nav.go(`${base}/inviter?eleve=${encodeURIComponent(x.id)}`); };
  const again = more && html`<${Button} kind="secondary" icon="clipboard-list" block onClick=${() => nav.go(`${base}/inviter?liste=1`)}>Continuer ta liste<//>`;

  if (!c) {
    return html`<div class="scroll"><${TopBar} title="Liens à envoyer" fallback=${`${base}/eleves`} />
      <div class="page"><div class="card pad-l">
        <${Empty} icon=${sent.length ? "circle-check" : "send"} title=${sent.length ? "Tout est envoyé." : "Aucun lien à envoyer"}
          text=${nb(!sent.length ? "Ceux que tu prépares et qui ne sont pas encore partis arrivent ici." : real ? "Dès que quelqu'un ouvre son lien, tu le vois ici." : "Démo : ces liens montrent l'app, ils ne relient pas vos téléphones.")}
          action=${html`<div class="stack" style="--gap:8px;width:100%">
            <${Button} kind="primary" icon="users" block onClick=${() => nav.go(`${base}/eleves`)}>Voir mes ${mots(word)}<//>
            ${again || html`<${Button} kind="ghost" icon="user-plus" block onClick=${() => nav.go(`${base}/inviter`)}>Ajouter quelqu'un d'autre<//>`}
          </div>`} />
      </div>${sent.length > 0 && html`<${SentList} list=${sent} now=${now} word=${word} onBack=${back} onOpen=${page} />`}</div>
    </div>`;
  }
  const phone = phoneOf(c), out = linksTo(w, c, messageFor(c)), program = E.programFor(w, c.id), name = nameOf(c, word), done = !c.invite?.toSend;
  const rest = line.filter(x => x.id !== c.id), made = real ? clientLink(c.id) : null, live = !real || (!!made && made.live);
  return html`<div class="scroll cc-send-scroll">
    <${TopBar} title="Envoyer" fallback=${`${base}/eleves`} />
    <div class="page wide cc-inv cc-send">
      <div class="cc-send-count">
        <p class="strong tnum" role="status">${sent.length ? `${plural(sent.length, "envoyé")} sur ${total}` : `${plural(total, "lien")} à envoyer`}</p>
        <${ProgressBar} value=${total ? sent.length / total : 0} tone="ok" label="Liens envoyés" />
      </div>
      <div class="cc-send-grid">
        <div class="stack" style="--gap:12px">
          <section class=${`card pad-l cc-send-card${done ? " done" : ""}`} aria-label=${`Lien ${E.deNom(name)}`} key=${c.id}>
            <div class="stack" style="--gap:4px" data-toast-avoid>
              <span class="eyebrow">${done ? "Envoyé" : "À envoyer"}</span>
              <h2 class="h2 wrap-any">${name}</h2>
              <p class="small sub wrap-any">${[phone ? showPhone(phone) : "", c.billing && c.billing.price > 0 ? priceLine({ formula: /** @type {any} */ (c.billing.formula), price: c.billing.price, sessions: c.billing.sessionsTotal || 0 }) : ""].filter(Boolean).join(" · ") || goalLabel(c.goal?.type || "remise_en_forme")}</p>
              <p class="small muted wrap-any">${program ? program.name : "Programme à choisir plus tard"}</p>
            </div>
            <div class="stack" style="--gap:8px">
              ${!live ? html`<${Button} size="l" block disabled icon=${sync.phase === "off" ? "wifi-off" : "loader-circle"}>${sync.phase === "off" ? "Prêt dès que tu auras du réseau" : "Un instant…"}<//>`
              : html`<${LinkButton} kind="primary" size="l" block icon="message-circle" href=${out.whatsapp} onClick=${() => sentBy(c, "whatsapp")}>Envoyer par WhatsApp<//>
              <div class="grid2">
                <${LinkButton} kind="secondary" icon="message-square-text" href=${out.sms} onClick=${() => sentBy(c, "sms")}>Par SMS<//>
                <${Button} kind="secondary" icon="copy" onClick=${() => copy(c)}>Copier<//>
              </div>`}
              ${!phone && html`<p class="small muted cc-send-hint">${nb("Pas de numéro noté : WhatsApp te demande à qui l'envoyer.")}</p>`}
              ${copyBox && html`<${TextArea} value=${copyBox} onInput=${() => {}} rows=${4} label="Message à copier" />`}
            </div>
            <div class="cc-send-more">
              <${Button} kind="ghost" size="s" label=${`QR code ${E.deNom(name)}`} onClick=${() => page(c)}>QR code<//>
              ${!done && html`<${Button} kind="ghost" size="s" label=${`Annuler l'ajout ${E.deNom(name)}`} onClick=${() => drop(c)}>Annuler l'ajout<//>`}
              ${rest.length > 0 && html`<${Button} kind="ghost" size="s" onClick=${() => { haptic("tick"); clearTimeout(timer.current); setHeld(null); setLater([...later.filter(x => x !== c.id), c.id]); }}>Plus tard<//>`}
            </div>
          </section>
          <div class=${`card cc-more${writing ? " is-open" : ""}`} ref=${msgBox}>
            <button type="button" class="cc-more-head" aria-expanded=${String(writing)} aria-controls="cc-send-msg" onClick=${() => { haptic("tick"); setWriting(!writing); }}>
              <span class="grow stack" style="--gap:2px"><span class="strong">Message</span>
                <span class="small muted cc-more-sum">${own !== null ? "Le tien, avec le prénom et le lien de chacun" : "Celui de l'app, avec le prénom et le lien de chacun"}</span></span>
              <${Icon} name=${writing ? "chevron-up" : "chevron-down"} class="chev" />
            </button>
            ${writing && html`<div class="stack cc-more-body" id="cc-send-msg" style="--gap:10px">
              <${TextArea} value=${own ?? inviteMessage(NAME_SLOT, LINK_SLOT, waiting.every(x => !!E.programFor(w, x.id)), real)} rows=${4} maxLength=${1500} label="Message pour tous"
                onInput=${(/** @type {string} */ v) => { setOwn(v); saveDraft(store.get(), MESSAGE_KEY, v); }} />
              <p class="small muted cc-many-hint">${nb(`${NAME_SLOT} et ${LINK_SLOT} se remplissent tout seuls. Le lien est toujours ajouté.`)}</p>
              <p class="small cc-send-preview wrap-any"><span class="muted">${`${name} lira :`}</span> ${messageFor(c)}</p>
              ${own !== null && html`<button type="button" class="ca-link" onClick=${() => { setOwn(null); clearDraft(store.get(), MESSAGE_KEY); }}>Reprendre celui de l'app</button>`}
            </div>`}
          </div>
        </div>
        <div class="stack" style="--gap:16px">
          ${rest.length > 0 && html`<section class="stack" style="--gap:8px">
            <h3 class="strong cc-send-h">${`Ensuite (${rest.length})`}</h3>
            <ul class="list cc-list" aria-label="Liens à envoyer ensuite">${rest.map(x => html`<li key=${x.id}>
              <button type="button" class="row" onClick=${() => { haptic("tick"); clearTimeout(timer.current); setLater(later.filter(y => y !== x.id)); setHeld(x.id); }} aria-label=${`Envoyer maintenant à ${nameOf(x, word)}`}>
                <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${nameOf(x, word)}</span><span class="subline">${phoneOf(x) ? showPhone(/** @type {string} */ (phoneOf(x))) : "Pas de numéro noté"}</span></span>
                <${Icon} name="chevron-right" class="chev" />
              </button></li>`)}</ul>
          </section>`}
          ${sent.length > 0 && html`<${SentList} list=${sent} now=${now} word=${word} onBack=${back} onOpen=${page} />`}
          ${again}
        </div>
      </div>
    </div>
  </div>`;
}

/**
 * Déjà parties aujourd'hui : par où, quand, et « Annuler » si finalement rien n'est parti.
 * @param {{ list: Client[], now: number, word: string, onBack: (c: Client) => void, onOpen: (c: Client) => void }} props
 */
function SentList({ list, now, word, onBack, onOpen }) {
  return html`<section class="stack" style="--gap:8px">
    <h3 class="strong cc-send-h">Envoyés aujourd'hui</h3>
    <ul class="list cc-list" aria-label="Liens envoyés aujourd'hui">${list.map(c => { const i = /** @type {NonNullable<Client["invite"]>} */ (c.invite); return html`<li class="row cc-send-sent" key=${c.id}>
      <button type="button" class="cc-many-who" onClick=${() => onOpen(c)} aria-label=${`Revoir le lien ${E.deNom(nameOf(c, word))}`}>
        <${Icon} name="check" class="cc-send-ok" />
        <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${nameOf(c, word)}</span><span class="subline wrap-any">${`${sentWords(i)} ${fmtAgo(i.sentAt, Math.max(now, i.sentAt))}`}</span></span>
      </button>
      <${Button} kind="ghost" size="s" label=${`Pas parti : remettre le lien ${E.deNom(nameOf(c, word))} à envoyer`} onClick=${() => onBack(c)}>Annuler<//>
    </li>`; })}</ul>
  </section>`;
}
