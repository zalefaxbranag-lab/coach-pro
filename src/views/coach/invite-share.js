// @ts-check
/* Écran de partage d'une invitation : carte aux couleurs du coach avec le QR code (lien qui reconstruit la démo sur
   l'autre téléphone), WhatsApp, SMS, copie du lien, message modifiable, sa première séance (version découverte), et
   « Voir ce que reçoit {Prénom} » : un aperçu dans une feuille, par-dessus l'invitation, qu'on ferme d'un geste.
   L'état « arrivé » se met à jour tout seul dès que l'élève a fini son accueil ; en démo, « Simuler son arrivée »
   le montre sans deuxième téléphone. « {Prénom} a commencé : démarrer le suivi » (fiche) : `StartFollowButton`. */
import { html, useState, useSeeded, useMemo } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo } from "../../lib/dates.js";
import { TopBar, Card, Button, LinkButton, Badge, Notice, Empty, TextArea, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { QrCode } from "../../ui/qr.js";
import { useToast } from "../../ui/screen.js";
import { linksTo } from "../shared/outside-links.js";
import { ownPhone } from "../../lib/phone.js";
import { pickStudent } from "../shared/demo-bar.js";
import { LEVEL_INFO, goalLabel, inviteMessage, withLink, linkOf, markSent, sentWords, toSendOf, knownFirst, simulateArrival, DEMO_ARRIVAL_NAME, discoveryOf, discoveryText, startFollow } from "./invite-data.js";
import { nb } from "./activity-data.js";
import { deNom } from "./queue-logic.js";
import { InvitePeek } from "./invite-peek.js";

/** @param {{ base: string, id: string }} props */
export function InviteShare({ base, id }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useNow(15000);
  const c = w.clients.find(x => x.id === id) || null;
  const coach = w.coach;
  const presenting = nav.root !== "/";
  // Message réécrit par le coach pour CET élève ; null : celui de l'app, refait avec le lien (dès le premier affichage).
  const [own, setOwn] = useSeeded(id, () => /** @type {string|null} */ (null));
  const [showLink, setShowLink] = useState(false);
  const [looking, setLooking] = useState(false);
  // Aperçu de ce que reçoit l'élève : une feuille par-dessus l'invitation (« Fermer l'aperçu », geste retour).
  const [peek, setPeek] = useState(false);
  const word = coach?.word || "élève";
  const program = c ? E.programFor(w, c.id) : null;
  const first = c ? knownFirst(c) : "";
  const mine = ownPhone(coach);
  const link = c ? linkOf(w, c) : "";
  const msg = own ?? (c ? inviteMessage(first, link, !!program) : "");
  // Sa première séance, si c'est une version découverte : les chiffres que l'élève verra (moteur).
  const disco = useMemo(() => (c ? discoveryOf(w, c.id, now) : null), [w, c && c.id, Math.floor(now / 60000)]);

  if (!c || !coach) {
    return html`<div class="scroll">
      <${TopBar} title="Invitation" fallback=${`${base}/eleves`} />
      <div class="page"><${Empty} icon="user-plus" title="Cette invitation n'existe plus" text="Elle a peut-être été annulée."
        action=${html`<${Button} icon="user-plus" onClick=${() => nav.go(`${base}/inviter`, { replace: true })}>Nouvelle invitation<//>`} /></div>
    </div>`;
  }
  const name = `${c.firstName} ${c.lastName}`.trim();
  const who = first || `ton ${word}`;
  const joinedAt = c.invite?.joinedAt;
  const joined = typeof joinedAt === "number";
  const level = LEVEL_INFO.find(l => l.value === c.level);
  const text = withLink(msg, link), out = linksTo(w, c, text);
  const demo = w.ns === "demo";
  // Prête, mais pas encore partie ; et celles qui attendent aussi leur tour (liste collée).
  const fresh = !joined && !!c.invite?.toSend, others = toSendOf(w).filter(x => x.id !== c.id).length;
  /** L'app ne voit pas ce qui se passe dans WhatsApp : elle note le geste, et on peut revenir dessus. @param {import("./invite-data.js").SentBy|null} by */
  const sentBy = by => { haptic(by ? "success" : "tick"); store.update(by ? "Invitation envoyée" : "Invitation à envoyer", x => markSent(x, c.id, by, Date.now())); };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      sentBy("copie");
      toast("Lien copié.", { tone: "ok", icon: "copy" });
    } catch {
      setShowLink(true);
      requestAnimationFrame(() => {
        const el = /** @type {HTMLInputElement|null} */ (document.getElementById("cc-inv-link"));
        try { el?.focus(); el?.select(); } catch { /* rien */ }
      });
      toast(nb("Copie automatique impossible ici : le lien est sélectionné, copie-le."), { icon: "copy" });
    }
  };
  const viewAs = () => {
    haptic("tap");
    // Mode présentation : le téléphone de l'élève est déjà à droite. Sinon : l'aperçu, sans quitter l'invitation.
    if (presenting) { pickStudent(c.id); setLooking(true); } else setPeek(true);
  };
  const arrive = () => {
    const t = Date.now();
    const as = first || DEMO_ARRIVAL_NAME;
    const token = store.update(`Arrivée de ${as}`, x => simulateArrival(x, c.id, as, t));
    if (!token) { toast("L'arrivée n'a pas pu être simulée. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    toast(`${as} a rejoint ton suivi.`, { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="scroll">
    <${TopBar} title="Invitation" fallback=${`${base}/eleves`} />
    <div class="page wide cc-share">
      <div class="cc-share-grid">
        <div class="stack" style="--gap:12px">
          <div class="card hero pad-l cc-share-card">
            <div class="cc-share-head">
              <div class="stack" style="--gap:2px;min-width:0">
                <span class="eyebrow">Invitation pour</span>
                <span class="h2 clamp2">${name}</span>
                <span class="small cc-share-sub clamp2">${[level?.label, goalLabel(c.goal?.type || "remise_en_forme"), program?.name].filter(Boolean).join(" · ")}</span>
              </div>
            </div>
            <div class="cc-qr"><${QrCode} text=${link} size=${208} label=${`Code QR de l'invitation${first ? ` ${deNom(first)}` : ""}`} /></div>
            <p class="small cc-share-scan">${nb(`Scanne avec un autre téléphone : tu vois ce que reçoit ${who}.`)}</p>
          </div>
          <div class=${`cc-arrival${joined ? " ok" : ""}`} role="status" data-toast-clear>
            ${joined
              ? html`<div class="cc-arrival-line">
                  <${Status} tone="ok" label=${`A rejoint · ${fmtAgo(/** @type {number} */ (joinedAt), Math.max(now, /** @type {number} */ (joinedAt)))}`} />
                  <span class="small">${nb(`${c.firstName} est dans l'app. Ses premières saisies arriveront dans À traiter.`)}</span>
                </div>`
              : html`<div class="cc-arrival-line">
                  <${Status} tone=${fresh ? "info" : "neutral"} icon=${fresh ? "send" : "clock"} label=${fresh ? "À envoyer" : "En attente"} />
                  <span class="small">${fresh ? nb(`Envoie le lien à ${who}, ou fais scanner ce code.`)
                    : nb(`${c.invite && c.invite.by ? `${sentWords(c.invite)} ${fmtAgo(c.invite.sentAt, Math.max(now, c.invite.sentAt))}. ` : ""}En démo, rien ne passe entre ton app et son téléphone : tu ne vois pas d'ici quand ${who} ouvre le lien.`)}</span>
                </div>
                ${fresh ? html`<${Button} kind="secondary" size="s" icon="check" class="cc-arrival-sim" onClick=${() => sentBy("main")}>Code scanné : c'est donné<//>`
                  : c.invite && c.invite.by && html`<${Button} kind="ghost" size="s" icon="undo-2" class="cc-arrival-sim" onClick=${() => sentBy(null)}>Pas partie : à envoyer<//>`}
                ${demo && html`<${Button} kind="secondary" size="s" icon="play" class="cc-arrival-sim" onClick=${arrive}>Simuler son arrivée (démo)<//>`}`}
          </div>
          ${disco && html`<p class="small cc-disco"><${Icon} name="sparkles" size=${16} /><span>${nb(discoveryText(disco, who))}</span></p>`}
        </div>

        <div class="stack" style="--gap:14px">
          <div class="stack" style="--gap:8px" data-toast-clear>
            <${LinkButton} kind="primary" size="l" block icon="message-circle" href=${out.whatsapp} onClick=${() => sentBy("whatsapp")}>Envoyer par WhatsApp<//>
            <div class="grid2">
              <${Button} kind="secondary" icon="copy" onClick=${copy}>Copier le lien<//>
              <${LinkButton} kind="secondary" icon="message-square-text" href=${out.sms} onClick=${() => sentBy("sms")}>Par SMS<//>
            </div>
            ${showLink && html`<input id="cc-inv-link" class="input cc-link-input" readonly value=${link} aria-label="Lien d'invitation" />`}
          </div>

          <${Card}>
            <div class="field">
              <div class="between">
                <span class="label" aria-hidden="true">Message</span>
                <${Badge} icon="file-text" title="Texte type, à adapter si besoin">modèle<//>
              </div>
              <${TextArea} value=${msg} onInput=${v => setOwn(v)} rows=${4} maxLength=${1500} label="Message d'invitation" />
              <span class="hint">${nb("Modifie-le à ta façon : le lien est toujours ajouté.")}</span>
            </div>
          <//>

          <div class="stack" style="--gap:8px">
            <${Button} kind="soft" icon="eye" block onClick=${viewAs}><span class="clamp1">Voir ce que reçoit ${who}</span><//>
            ${looking && presenting && html`<p class="small cc-look" role="status">Regarde le téléphone à droite <${Icon} name="arrow-right" size=${16} /></p>`}
            ${joined && html`<${Button} kind="ghost" icon="user" block onClick=${() => nav.go(`${base}/eleve/${encodeURIComponent(c.id)}`)}>Voir sa fiche<//>`}
            ${others > 0 && html`<${Button} kind=${fresh ? "ghost" : "secondary"} icon="send" block onClick=${() => nav.go(`${base}/inviter?envoyer=1`)}>${others > 1 ? `Envoyer les ${others} autres` : "Envoyer la suivante"}<//>`}
            <${Button} kind="ghost" icon="user-plus" block onClick=${() => nav.go(`${base}/inviter`, { replace: true })}>Inviter quelqu'un d'autre<//>
          </div>

          <${Notice} icon="lock">${nb("En démo, il n'y a pas de serveur : le lien contient seulement son prénom, son niveau, son objectif, son programme de départ, son lieu d'entraînement, le suivi des repas, ton mot de bienvenue, ton nom, " + (mine ? "ton numéro, " : "") + "tes couleurs et le code de l'invitation.")}<//>
        </div>
      </div>
    </div>
    <${InvitePeek} open=${peek && !presenting} clientId=${c.id} who=${who} onClose=${() => setPeek(false)} />
  </div>`;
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
  return html`<${Button} kind="secondary" icon="play" onClick=${start} label=${label}><span class="clamp2">${label}</span><//>`;
}
