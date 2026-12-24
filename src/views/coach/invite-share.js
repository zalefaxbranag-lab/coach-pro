// @ts-check
/* Le lien d'un élève : un bouton pour l'envoyer, un code à scanner s'il est à côté, et l'écran dit tout seul quand la personne est
   arrivée. Espace d'un vrai coach : le lien relie vraiment les deux téléphones (sync/live.js), et se refait (nouveau téléphone, lien
   parti chez quelqu'un d'autre). Démo : il montre l'app de l'élève sur un autre téléphone, sans rien relier, et c'est dit. */
import { html, useState, useSeeded } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { fmtAgo } from "../../lib/dates.js";
import { phoneOf } from "../../lib/phone.js";
import { copyText } from "../../lib/clipboard.js";
import { isLinked } from "../../lib/link.js";
import { haptic } from "../../lib/haptics.js";
import { APP_NAME } from "../../config.js";
import { TopBar, Button, Collapsible, LinkButton, Empty, TextArea, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { QrCode } from "../../ui/qr.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { pickStudent } from "../shared/demo-bar.js";
import { realHints } from "../shared/kept.js";
import { linksTo } from "../shared/outside-links.js";
import { clientLink, relink, useSync } from "../../sync/state.js";
import { isOffline } from "../../sync/api.js";
import { DEMO_ARRIVAL_NAME, dropInvite, inviteMessage, knownFirst, linkOf, markSent, sentWords, simulateArrival, startFollow, toSendOf, withLink } from "./invite-data.js";
import { InvitePeek } from "./invite-peek.js";
import { nb } from "./activity-data.js";
import { deNom } from "./queue-logic.js";

/** @param {{ base: string, id: string }} props */
export function InviteShare({ base, id }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useNow(15000);
  const sync = useSync();
  const c = w.clients.find(x => x.id === id) || null;
  const coach = w.coach, real = isLinked(w.ns);
  const presenting = nav.root !== "/";
  // Message réécrit par le coach pour CET élève ; null : celui de l'app, refait avec le lien (dès le premier affichage).
  const [own, setOwn] = useSeeded(id, () => /** @type {string|null} */ (null));
  const [showLink, setShowLink] = useState(false);
  const [looking, setLooking] = useState(false);
  // Aperçu de ce que reçoit l'élève : une feuille par-dessus l'invitation (« Fermer l'aperçu », geste retour).
  const [peek, setPeek] = useState(false);
  const word = coach?.word || "élève";
  if (!c || !coach) {
    return html`<div class="scroll">
      <${TopBar} title="Son lien" fallback=${`${base}/eleves`} />
      <div class="page"><${Empty} icon="user-plus" title="Ce lien n'existe plus" text="Cet ajout a été annulé."
        action=${html`<${Button} icon="user-plus" onClick=${() => nav.go(`${base}/inviter`, { replace: true })}>Ajouter un ${word}<//>`} /></div>
    </div>`;
  }
  const first = knownFirst(c), who = first || `ton ${word}`, link = linkOf(w, c);
  const joinedAt = c.invite?.joinedAt, joined = typeof joinedAt === "number";
  // Un vrai lien s'ouvre une fois déposé : une seconde de réseau. Jusque-là, il ne part pas.
  const made = real ? clientLink(c.id) : null, live = real ? !!made && made.live : true, cut = real && !live && sync.phase === "off";
  // Déjà arrivé : le lien ne sert plus, sauf refait exprès (nouveau téléphone).
  const [again, setAgain] = useSeeded(id, () => false), sending = !joined || again;
  const program = E.programFor(w, c.id);
  const msg = own ?? (again && joined ? `${first ? `${first}, ` : ""}${first ? "voici" : "Voici"} ton nouveau lien ${APP_NAME} : ${link}` : inviteMessage(first, link, !!program, real));
  const text = withLink(msg, link), out = linksTo(w, c, text), phone = !!phoneOf(c);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const others = toSendOf(w).filter(x => x.id !== c.id).length, fresh = !joined && !!c.invite?.toSend;
  /** L'app ne voit pas ce qui se passe dans WhatsApp : elle note le geste. @param {import("./invite-data.js").SentBy|null} by */
  const sentBy = by => { haptic(by ? "success" : "tick"); if (!joined) store.update(by ? "Lien envoyé" : "Lien à envoyer", x => markSent(x, c.id, by, Date.now())); };
  const copy = async () => {
    if (await copyText(link)) { sentBy("copie"); toast("Lien copié.", { tone: "ok", icon: "copy" }); return; }
    setShowLink(true);
    requestAnimationFrame(() => {
      const el = /** @type {HTMLInputElement|null} */ (document.getElementById("cc-inv-link"));
      try { el?.focus(); el?.select(); } catch { /* rien */ }
    });
    toast(nb("Copie automatique impossible ici : le lien est sélectionné, copie-le."), { icon: "copy" });
  };
  const share = async () => {
    haptic("tap");
    try { await navigator.share({ text }); sentBy("copie"); } catch (e) { if (/** @type {any} */ (e)?.name !== "AbortError") void copy(); }
  };
  const viewAs = () => {
    haptic("tap");
    // Mode présentation : le téléphone de l'élève est déjà à droite. Sinon : l'aperçu, sans quitter l'invitation.
    if (presenting) { pickStudent(c.id); setLooking(true); } else setPeek(true);
  };
  const arrive = () => {
    const t = Date.now(), as = first || DEMO_ARRIVAL_NAME;
    const token = store.update(`Arrivée de ${as}`, x => simulateArrival(x, c.id, as, t));
    if (!token) { toast("L'arrivée n'a pas pu être simulée. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    toast(`${as} a rejoint ton suivi.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const drop = () => {
    const token = store.update(`Ajout ${deNom(who)} annulé`, x => dropInvite(x, c.id, Date.now()));
    if (!token) return;
    haptic("tick");
    nav.go(`${base}/eleves`, { replace: true });
    toast(`${first || "Cet ajout"} : annulé.`, { undo: () => store.revert(token) });
  };
  const file = () => nav.go(`${base}/eleve/${encodeURIComponent(c.id)}`);
  const sent = c.invite && c.invite.by ? `${sentWords(/** @type {any} */ (c.invite))} ${fmtAgo(c.invite.sentAt, Math.max(now, c.invite.sentAt))}.` : "";
  const wait = joined ? "" : fresh ? (real ? `Cet écran te dit dès ${E.queNom(first || who)} arrive.` : "") : [sent, real ? `En attente ${deNom(who)}…` : ""].filter(Boolean).join(" ");
  return html`<div class="scroll">
    <${TopBar} title=${first ? `Le lien ${deNom(first)}` : "Son lien"} fallback=${`${base}/eleves`} />
    <div class="page li-send">
      ${joined ? html`<section class="card li-in" role="status" data-toast-clear>
          <span class="li-say-ico ok" aria-hidden="true"><${Icon} name="check" /></span>
          <h2 class="h2 wrap-any">${`${c.firstName} est là${"\u00a0"}!`}</h2>
          <p class="sub">${nb(real ? `Vos deux téléphones sont reliés. Ce ${E.queNom(first || who)} note arrive ici tout de suite.` : `Arrivée ${fmtAgo(/** @type {number} */ (joinedAt), Math.max(now, /** @type {number} */ (joinedAt)))}.`)}</p>
          <${Button} size="l" block iconRight="arrow-right" onClick=${file}>Ouvrir sa fiche<//>
        </section>`
        : html`<header class="li-send-head">
          <h2 class="h1 wrap-any">${first ? `Envoie ce lien à ${first}` : "Envoie ce lien"}</h2>
          <p class="sub">${nb(real ? `Un toucher dessus, et vos deux téléphones sont reliés.` : `${first || cap(who)} l'ouvre et découvre son app, à tes couleurs.`)}</p>
        </header>`}

      ${sending && html`<div class="stack" style="--gap:10px" data-toast-clear>
        ${cut && html`<${Notice} tone="warn" icon="wifi-off">Il faut du réseau, une seconde, pour préparer ce lien.<//>`}
        ${!live && !cut ? html`<${Button} size="l" block disabled icon="loader-circle">Un instant…<//>`
          : !live ? null
          : phone ? html`<${LinkButton} kind="primary" size="l" block icon="message-circle" href=${out.whatsapp} onClick=${() => sentBy("whatsapp")}>Envoyer par WhatsApp<//>`
          : canShare ? html`<${Button} size="l" block icon="send" onClick=${share}>Envoyer le lien<//>`
          : html`<${Button} size="l" block icon="copy" onClick=${copy}>Copier le lien<//>`}
        ${live && html`<div class="grid2">
          ${phone || !canShare ? html`<${LinkButton} kind="secondary" icon="message-square-text" href=${out.sms} onClick=${() => sentBy("sms")}>Par SMS<//>`
            : html`<${LinkButton} kind="secondary" icon="message-circle" href=${out.whatsapp} onClick=${() => sentBy("whatsapp")}>WhatsApp<//>`}
          ${phone || canShare ? html`<${Button} kind="secondary" icon="copy" onClick=${copy}>Copier le lien<//>`
            : html`<${LinkButton} kind="secondary" icon="message-circle" href=${out.whatsapp} onClick=${() => sentBy("whatsapp")}>WhatsApp<//>`}
        </div>`}
        ${showLink && html`<input id="cc-inv-link" class="input cc-link-input" readonly value=${link} aria-label="Lien d'invitation" />`}
        ${real && live && html`<p class="small muted text-center li-safe"><${Icon} name="lock" size=${14} />${nb(`Il ouvre son suivi : ne l'envoie qu'à ${first || "cette personne"}.`)}</p>`}
      </div>`}

      ${sending && live && html`<section class="card pad li-qr">
        <div class="cc-qr"><${QrCode} text=${link} size=${180} label=${`Code QR du lien${first ? ` ${deNom(first)}` : ""}`} /></div>
        <p class="small sub text-center">${nb(first ? `${first} est à côté de toi ? Fais scanner ce code.` : "La personne est à côté de toi ? Fais-lui scanner ce code.")}</p>
      </section>`}

      ${wait && html`<p class="small muted text-center li-wait" role="status">${nb(wait)}</p>`}
      ${!real && !joined && !presenting && html`<${Notice} tone="info" icon="info" action=${html`<${Button} kind="secondary" size="s" onClick=${() => { haptic("tap"); nav.go(realHints().pro ? "/pro" : "/creer"); }}>${realHints().pro ? "Ouvrir mon vrai espace" : "Créer mon vrai espace"}<//>`}>${nb(`Démo : ce lien montre l'app ${deNom(who)}, il ne relie pas vos téléphones.`)}<//>`}
      ${!real && !joined && html`<div class="stack" style="--gap:8px">
        <${Button} kind="soft" icon="eye" block onClick=${viewAs}>Voir ce que reçoit ${who}<//>
        ${looking && presenting && html`<p class="small cc-look" role="status">Regarde le téléphone à droite <${Icon} name="arrow-right" size=${16} /></p>`}
        <${Button} kind="secondary" icon="play" block onClick=${arrive}>Simuler son arrivée (démo)<//>
      </div>`}

      ${sending && live && html`<${Collapsible} title="Changer le message">
        <${TextArea} value=${msg} onInput=${(/** @type {string} */ v) => setOwn(v)} rows=${5} maxLength=${1500} label="Message d'invitation" />
        <p class="small muted" style="margin:8px 0 0">Le lien est toujours ajouté à la fin.</p>
      <//>`}
      <div class="stack" style="--gap:4px">
        ${others > 0 && html`<${Button} kind="ghost" icon="send" block onClick=${() => nav.go(`${base}/inviter?envoyer=1`)}>${others > 1 ? `Envoyer les ${others} autres` : "Envoyer le suivant"}<//>`}
        <${Button} kind="ghost" icon="user-plus" block onClick=${() => nav.go(`${base}/inviter`, { replace: true })}>Ajouter quelqu'un d'autre<//>
        ${!joined && !fresh && c.invite && c.invite.by && html`<${Button} kind="ghost" icon="undo-2" block onClick=${() => sentBy(null)}>Finalement pas envoyé<//>`}
        ${fresh && html`<${Button} kind="ghost" icon="x" block onClick=${drop}>Annuler cet ajout<//>`}
        ${real && joined && html`<${Relink} client=${c} first=${first} onDone=${() => { setOwn(null); setAgain(true); }} />`}
      </div>
    </div>
    ${!real && html`<${InvitePeek} open=${peek && !presenting} clientId=${c.id} who=${who} onClose=${() => setPeek(false)} />`}
  </div>`;
}
/** @param {string} s */
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Élève déjà relié : refaire son lien. Un nouveau téléphone (l'ancien garde l'accès), ou quelqu'un d'autre est entré (tout le monde
 * dehors, puis un lien neuf). @param {{ client: import("../../lib/types.js").Client, first: string, onDone: () => void }} props
 */
function Relink({ client, first, onDone }) {
  const confirm = useConfirm(), toast = useToast(), [busy, setBusy] = useState(false);
  const who = first || "cette personne";
  /** @param {boolean} cut */
  const make = async cut => {
    if (busy) return;
    if (cut && !(await confirm({ title: "Couper l'accès ?", text: nb(`Tous les téléphones entrés avec l'ancien lien perdent l'accès au suivi ${deNom(who)}, tout de suite. Ce qui est déjà noté reste chez toi.`), confirmLabel: "Couper l'accès", cancelLabel: "Annuler", danger: true }))) return;
    setBusy(true);
    try {
      const r = await relink(client.id, cut);
      if (r.error) throw new Error(r.error);
      haptic("success");
      onDone();
      toast(cut ? "Accès coupé. Voici un lien neuf." : "Voici un lien neuf.", { tone: "ok" });
    } catch (x) { toast(isOffline(x) ? "Pas de réseau : rien n'a changé. Réessaie." : "Ça n'a pas marché. Réessaie dans un instant.", { tone: "danger" }); }
    finally { setBusy(false); }
  };
  return html`<${Collapsible} title="Refaire son lien">
    <div class="stack" style="--gap:10px">
      <p class="small sub" style="margin:0">${nb(first ? `${first} change de téléphone, ou quelqu'un d'autre a ouvert le lien ?` : "Un nouveau téléphone, ou quelqu'un d'autre a ouvert le lien ?")}</p>
      <${Button} kind="secondary" block icon="smartphone" disabled=${busy} onClick=${() => make(false)}>Nouveau téléphone<//>
      <${Button} kind="secondary" block icon="lock" disabled=${busy} onClick=${() => make(true)}>Couper l'accès, puis un lien neuf<//>
    </div>
  <//>`;
}

/**
 * « {Prénom} a commencé : démarrer le suivi » (bloc « Invitation envoyée » de la fiche) : l'élève a ouvert son lien sur
 * son téléphone, mais rien ne remonte sans serveur (V1). Le programme démarre et la première échéance tombe ce jour-là
 * (`startFollow`) ; annulable.
 * @param {{ client: import("../../lib/types.js").Client, who: string }} props who : prénom, ou « ton élève »
 */
export function StartFollowButton({ client, who }) {
  const toast = useToast();
  const b = client.billing;
  const paid = !!b && b.price > 0 && (b.formula === "mensuel" || b.formula === "forfait");
  const start = () => {
    const t = Date.now();
    const token = store.update(`Suivi ${deNom(who)} démarré`, x => startFollow(x, client.id, t));
    if (!token) { toast("Le suivi n'a pas pu démarrer. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    const what = !paid ? "son programme commence aujourd'hui" : b && b.formula === "forfait" ? "programme et paiement du forfait aujourd'hui" : "programme et première échéance aujourd'hui";
    toast(`Suivi ${deNom(who)} démarré : ${what}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const label = `${who[0].toUpperCase()}${who.slice(1)} a commencé : démarrer le suivi`;
  return html`<${Button} kind="secondary" icon="play" onClick=${start}>${label}<//>`;
}
