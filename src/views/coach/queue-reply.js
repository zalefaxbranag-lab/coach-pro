// @ts-check
/* Rédaction d'une réponse du coach : modèle prérempli (« modèle »), réécriture par ton copilote (« Brouillon IA »,
   annulable, repli local), ou note vocale. Partagé par la file, la fiche élève et le parcours des bilans. */
import { html, useState, useEffect, useMemo, useRef } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo, fmtClock } from "../../lib/dates.js";
import { FLAGS } from "../../config.js";
import { clientOf, resolveCard, sendMessage } from "../../engine/index.js";
import { Button, IconButton, Badge, AiBadge, Notice, TextArea } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { VoiceRecorder, VoicePlayer, canRecord } from "./client-voice.js";
import { useCopilot, brouillonCtx, dangerIn, templateOr, COACH_DANGER_NOTE } from "./queue-ai.js";
import { actionToast, intentOf } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {{ text?: string, blobId?: string, sec?: number, ai?: boolean }} ReplyPayload */

/**
 * État et rendu d'une réponse. Renvoie le corps (champ, étiquettes, copilote) et le pied (micro, envoyer) séparément,
 * pour les placer dans une feuille ou en ligne.
 * @param {{ w: World, clientId: string, now: number, intent: 'repondre'|'relancer'|'feliciter'|'bilan', draft: string,
 *   card?: Card|null, aiAllowed?: boolean, sendLabel?: string, onSend: (p: ReplyPayload) => boolean,
 *   extraFacts?: string[], placeholder?: string, rows?: number, voice?: boolean, label?: string, submit?: () => void,
 *   hideDangerNote?: boolean, templateFacts?: string[], variant?: number }} o
 * `submit` remplace l'envoi du raccourci ⌘/Ctrl+Entrée (bilans : « Valider et suivant »). `hideDangerNote` : l'écran
 * affiche déjà l'avertissement de signal grave plus haut (pas de doublon). `templateFacts` et `variant` : faits et
 * tournure du modèle local quand le copilote ne répond pas (bilans : point fort, point à surveiller).
 */
export function useReply(o) {
  const ctx = useMemo(() => brouillonCtx(o.w, o.clientId, o.now, o.card || null, o.extraFacts), [o.clientId, o.card && o.card.id]);
  const alarm = useMemo(() => !!dangerIn("brouillon", { intent: o.intent, ctx }), [ctx]);
  const [text, setText] = useState(alarm ? "" : o.draft || "");
  const [origin, setOrigin] = useState(/** @type {'modele'|'ia'|'libre'} */ (alarm || !o.draft ? "libre" : "modele"));
  const [aiText, setAiText] = useState("");
  const [recording, setRecording] = useState(false);
  const cop = useCopilot();
  const aiOn = FLAGS.ai && o.aiAllowed !== false && !alarm;

  useEffect(() => {
    if (cop.st.status === "done") { setText(cop.st.text); setOrigin("ia"); setAiText(cop.st.text); haptic("success"); }
    else if (cop.st.status === "fallback" && cop.st.text) { setText(cop.st.text); setOrigin("modele"); }
    else if (cop.st.status === "danger") { setText(""); setOrigin("libre"); }
  }, [cop.st]);

  const rewrite = () => {
    haptic("tap");
    const intent = o.intent;
    const local = o.templateFacts && o.templateFacts.length ? { ...ctx, facts: o.templateFacts } : ctx;
    cop.run("brouillon", { intent, ctx }, F => templateOr(F, intent, local, o.draft || "", o.variant ?? 1));
  };
  const backToModel = () => { cop.cancel(); setText(o.draft || ""); setOrigin(o.draft ? "modele" : "libre"); setAiText(""); };

  /** @param {ReplyPayload} p */
  const deliver = p => {
    const ok = o.onSend(p);
    if (ok) { setRecording(false); setText(""); setOrigin("libre"); setAiText(""); }
    return ok;
  };
  const sendText = () => {
    const t = text.trim();
    if (!t || cop.st.status === "loading") return;
    deliver({ text: t, ai: origin === "ia" && t === aiText.trim() });
  };

  const loading = cop.st.status === "loading";
  const showDanger = alarm || cop.st.status === "danger";
  const badge = origin === "ia" ? html`<${AiBadge} label="Brouillon IA" />` : origin === "modele" ? html`<${Badge} icon="file-text">modèle<//>` : null;

  const body = recording
    ? html`<${VoiceRecorder} onCancel=${() => setRecording(false)} onDone=${(/** @type {{blobId: string, sec: number}} */ r) => deliver({ blobId: r.blobId, sec: r.sec })}
        sendLabel=${o.sendLabel || "Envoyer"} />`
    : html`<div class="ca-reply stack" style="--gap:8px">
      ${showDanger && !o.hideDangerNote && html`<${Notice} tone="danger" icon="shield-alert">${COACH_DANGER_NOTE}<//>`}
      ${(badge || aiOn) && html`<div class="ca-reply-tools">
        <span class="hstack" style="--gap:6px">${badge}${origin === "ia" && html`<button type="button" class="ca-link" onClick=${backToModel}>Revenir au modèle</button>`}</span>
        ${aiOn && (loading
          ? html`<span class="hstack ca-ai-wait" role="status"><${Icon} name="loader-circle" class="spin" /><span class="small">Ton copilote écrit…</span>
              <button type="button" class="btn ghost ca-tap" onClick=${cop.cancel}>Annuler</button></span>`
          : html`<button type="button" class="btn soft ca-tap ca-ai-btn" onClick=${rewrite}><${Icon} name="sparkles" />${text.trim() ? "Réécrire avec le copilote" : "Écrire avec le copilote"}</button>`)}
      </div>`}
      <${TextArea} value=${text} rows=${o.rows || 5} label=${o.label || "Ton message"} placeholder=${o.placeholder || "Écris ta réponse…"}
        onInput=${(/** @type {string} */ v) => { setText(v); if (origin !== "libre") setOrigin("libre"); }} onSubmit=${o.submit || sendText} />
      ${cop.st.status === "fallback" && html`<p class="xs muted ca-note" role="status">${cop.st.note} ${cop.st.text ? "Modèle proposé à la place." : ""}</p>`}
    </div>`;

  const startVoice = () => { cop.cancel(); haptic("tap"); setRecording(true); };
  const footer = recording ? null : html`<div class="ca-reply-foot">
    ${o.voice !== false && canRecord() && html`<${IconButton} icon="mic" kind="soft" label="Répondre par une note vocale" onClick=${startVoice} />`}
    <${Button} kind="primary" icon="send" disabled=${!text.trim() || loading} onClick=${sendText}>${o.sendLabel || "Envoyer"}<//>
  </div>`;
  const ai = origin === "ia" && !!aiText.trim() && text.trim() === aiText.trim();
  return { body, footer, recording, text, ai, busy: loading, startVoice };
}

/** Titre de la feuille selon l'action. @param {string} actionId @param {string} first */
const sheetTitle = (actionId, first) => (actionId === "relancer" ? `Relancer ${first}` : actionId === "feliciter" ? `Féliciter ${first}` : `Répondre à ${first}`);

/**
 * Envoie la réponse d'une carte : `resolveCard` (la carte disparaît), sinon simple message si la carte a déjà changé.
 * @param {Card} card @param {string} actionId @param {ReplyPayload} p @param {string} first @returns {World|null}
 */
export function sendForCard(card, actionId, p, first) {
  const now = Date.now();
  const label = actionId === "relancer" ? `Relance de ${first}` : actionId === "feliciter" ? `Bravo à ${first}` : `Réponse à ${first}`;
  return store.update(label, w => {
    const n = resolveCard(w, card.id, actionId, now, p);
    if (n !== w) return n;
    const args = p.blobId ? { clientId: card.clientId, from: "coach", kind: "vocal", blobId: p.blobId, sec: p.sec } : { clientId: card.clientId, from: "coach", kind: "texte", text: p.text, ai: p.ai === true };
    return sendMessage(w, args, now);
  });
}

/**
 * Extrait du contexte : messages en attente (question) ou raison de la carte.
 * @param {{ w: World, card: Card, now: number }} props
 */
export function CardContext({ w, card, now }) {
  const ids = card.ref && Array.isArray(card.ref.messageIds) ? new Set(card.ref.messageIds) : null;
  const msgs = ids ? (w.messages || []).filter(m => ids.has(m.id)).slice(-3) : [];
  if (msgs.length) {
    return html`<div class="ca-ctx stack" style="--gap:8px">
      ${msgs.map(m => html`<div key=${m.id} class="ca-quote">
        ${m.kind === "vocal" ? html`<${VoicePlayer} blobId=${m.blobId} sec=${m.sec} />` : m.kind === "photo" ? html`<span class="hstack small"><${Icon} name="image" />Photo envoyée</span>` : null}
        ${m.text && html`<p class="pre wrap-any">${m.text}</p>`}
        <span class="xs muted">${fmtAgo(m.at, now)}</span>
      </div>`)}
    </div>`;
  }
  return html`<p class="ca-ctx small sub wrap-any">${card.why}</p>`;
}

/**
 * Feuille « Répondre à {Prénom} » d'une carte (répondre, relancer, féliciter).
 * @param {{ w: World, card: Card, actionId: string, now: number, draft: string, onClose: () => void, onDone: (token: World) => void }} props
 */
export function ReplySheet({ w, card, actionId, now, draft, onClose, onDone }) {
  const c = clientOf(w, card.clientId);
  const first = (c && c.firstName) || "ton élève";
  const toast = useToast();
  const aiAllowed = card.type !== "activite" && !(card.ref && card.ref.kind === "sante");
  const r = useReply({
    w, clientId: card.clientId, now, intent: intentOf(actionId), draft, card, aiAllowed,
    sendLabel: "Envoyer", label: `Message à ${first}`,
    onSend: p => {
      const token = sendForCard(card, actionId, p, first);
      if (!token) { toast("Rien n'a été envoyé : écris un message d'abord.", { tone: "danger" }); return false; }
      haptic("success");
      toast(p.blobId ? `Note vocale de ${fmtClock(p.sec || 0)} envoyée à ${first}.` : actionToast(card, actionId, first), { tone: "ok", undo: () => store.revert(token) });
      onDone(token);
      return true;
    },
  });
  const busyRef = useRef(false);
  busyRef.current = r.recording;
  return html`<${Sheet} open=${true} onClose=${() => { if (!busyRef.current) onClose(); }} title=${sheetTitle(actionId, first)} size="auto"
      dismissable=${!r.recording} footer=${r.footer}>
    <div class="stack" style="--gap:14px">
      <${CardContext} w=${w} card=${card} now=${now} />
      ${r.body}
    </div>
  <//>`;
}
