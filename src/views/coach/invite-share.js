// @ts-check
/* Écran de partage d'une invitation : carte aux couleurs du coach avec le QR code (lien qui reconstruit la démo sur
   l'autre téléphone), le code à 6 caractères, WhatsApp, SMS, copie du lien, message modifiable, et « Voir ce que
   reçoit {Prénom} ». L'état « arrivé » se met à jour tout seul dès que l'élève a fini son accueil. */
import { html, useState, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { useWorld, logError } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { haptic } from "../../lib/haptics.js";
import { TopBar, Card, Button, LinkButton, Badge, Notice, Empty, TextArea, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { QrCode } from "../../ui/qr.js";
import { useToast } from "../../ui/screen.js";
import { inviteLink } from "../shared/invite-link.js";
import { pickStudent } from "../shared/demo-bar.js";
import { LEVEL_INFO, goalLabel, inviteMessage, withLink, spacedCode, isCode } from "./invite-data.js";
import { nb } from "./activity-data.js";

/** @param {{ base: string, id: string }} props */
export function InviteShare({ base, id }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const c = w.clients.find(x => x.id === id) || null;
  const coach = w.coach;
  const presenting = nav.root !== "/";
  const [msg, setMsg] = useState("");
  const [edited, setEdited] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [looking, setLooking] = useState(false);
  const word = coach?.word || "élève";
  const program = c ? E.programFor(w, c.id) : null;
  const link = c && coach ? inviteLink({
    coach: { firstName: coach.firstName, lastName: coach.lastName, color: coach.brand?.color || "", word },
    student: { firstName: c.firstName, level: c.level, goal: c.goal?.type || "remise_en_forme", templateId: program?.templateId || "" },
    code: isCode(c.invite?.code) ? /** @type {string} */ (c.invite?.code) : "",
  }) : "";
  useEffect(() => { if (!edited && c) setMsg(inviteMessage(c.firstName, link)); }, [link, edited]);
  // Code abîmé (jamais affiché) : l'invitation reste partageable par le QR code et le lien.
  const badCode = !!c && !isCode(c.invite?.code);
  useEffect(() => { if (badCode) logError("invitation", new Error("code d'invitation illisible : QR code et lien sans le code")); }, [id, badCode]);

  if (!c || !coach) {
    return html`<div class="scroll">
      <${TopBar} title="Invitation" fallback=${`${base}/eleves`} />
      <div class="page"><${Empty} icon="user-plus" title="Cette invitation n'existe plus" text="Elle a peut-être été annulée."
        action=${html`<${Button} icon="user-plus" onClick=${() => nav.go(`${base}/inviter`, { replace: true })}>Nouvelle invitation<//>`} /></div>
    </div>`;
  }
  const name = `${c.firstName} ${c.lastName}`.trim();
  const code = c.invite?.code || "";
  const joined = !!c.invite?.joinedAt;
  const level = LEVEL_INFO.find(l => l.value === c.level);
  const text = withLink(msg, link);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      haptic("success");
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
    pickStudent(c.id);
    if (presenting) setLooking(true);
    else nav.go("/eleve");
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
            <div class="cc-qr"><${QrCode} text=${link} size=${208} label=${`Code QR de l'invitation de ${c.firstName}`} /></div>
            <p class="small cc-share-scan">Scanne avec ton téléphone pour voir son arrivée.</p>
            ${isCode(code) && html`<div class="cc-code-row">
              <span class="xs cc-code-k">Code</span>
              <span class="cc-code tnum" role="img" aria-label=${`Code d'invitation : ${code.split("").join(" ")}`}>${spacedCode(code)}</span>
            </div>`}
          </div>
          <div class=${`cc-arrival${joined ? " ok" : ""}`} role="status">
            ${joined
              ? html`<${Status} tone="ok" label="A rejoint" /><span class="small">${c.firstName} est dans l'app. Ses premières saisies arriveront dans À traiter.</span>`
              : html`<${Status} tone="neutral" icon="clock" label="En attente" /><span class="small">${c.firstName} n'a pas encore ouvert le lien.</span>`}
          </div>
        </div>

        <div class="stack" style="--gap:14px">
          <div class="stack" style="--gap:8px">
            <${LinkButton} kind="primary" size="l" block icon="message-circle" href=${`https://wa.me/?text=${encodeURIComponent(text)}`}>Envoyer par WhatsApp<//>
            <div class="grid2">
              <${Button} kind="secondary" icon="copy" onClick=${copy}>Copier le lien<//>
              <${LinkButton} kind="secondary" icon="message-square-text" href=${`sms:?&body=${encodeURIComponent(text)}`}>Par SMS<//>
            </div>
            ${showLink && html`<input id="cc-inv-link" class="input cc-link-input" readonly value=${link} aria-label="Lien d'invitation" />`}
          </div>

          <${Card}>
            <div class="field">
              <div class="between">
                <span class="label" aria-hidden="true">Message</span>
                <${Badge} icon="file-text" title="Texte type, à adapter si besoin">modèle<//>
              </div>
              <${TextArea} value=${msg} onInput=${v => { setEdited(true); setMsg(v); }} rows=${4} maxLength=${1500} label="Message d'invitation" />
              <span class="hint">${nb("Modifie-le à ta façon : le lien est toujours ajouté.")}</span>
            </div>
          <//>

          <div class="stack" style="--gap:8px">
            <${Button} kind="soft" icon="eye" block onClick=${viewAs}><span class="clamp1">Voir ce que reçoit ${c.firstName}</span><//>
            ${looking && presenting && html`<p class="small cc-look" role="status">Regarde le téléphone à droite <${Icon} name="arrow-right" size=${16} /></p>`}
            <${Button} kind="ghost" icon="user-plus" block onClick=${() => nav.go(`${base}/inviter`, { replace: true })}>Inviter quelqu'un d'autre<//>
          </div>

          <${Notice} icon="lock">${nb("En démo, rien ne quitte les appareils : le lien contient seulement son prénom, son niveau, son objectif, son programme de départ, ton nom et tes couleurs.")}<//>
        </div>
      </div>
    </div>
  </div>`;
}
