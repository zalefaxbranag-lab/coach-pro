// @ts-check
/* Rédaction d'une réponse du coach : modèle prérempli (« modèle »), réécriture par ton copilote (« Brouillon IA »,
   annulable, repli local), ou note vocale. Partagé par la file, la fiche élève et le parcours des bilans.
   Bilans (`auto`) : le copilote écrit tout seul dès l'ouverture, sans écraser ce que le coach a tapé ; hors IA, le
   modèle du moteur. Un seul bouton « Réécrire ». */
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
import { useCopilot, brouillonCtx, dangerIn, templateOr, copilotOn, readyCopilot, COACH_DANGER_NOTE } from "./queue-ai.js";
import { actionToast, intentOf, deNom } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {{ text?: string, blobId?: string, sec?: number, ai?: boolean }} ReplyPayload */

/**
 * État et rendu d'une réponse. Renvoie le corps (champ, étiquettes, copilote) et le pied (micro, envoyer) séparément,
 * pour les placer dans une feuille ou en ligne.
 * @param {{ w: World, clientId: string, now: number, intent: 'repondre'|'relancer'|'feliciter'|'bilan', draft: string,
 *   card?: Card|null, aiAllowed?: boolean, sendLabel?: string, onSend: (p: ReplyPayload) => boolean,
 *   extraFacts?: string[], placeholder?: string, rows?: number, voice?: boolean, label?: string, submit?: () => void,
 *   hideDangerNote?: boolean, templateFacts?: string[], variant?: number, auto?: boolean, ctxKey?: string }} o
 * `submit` remplace l'envoi du raccourci ⌘/Ctrl+Entrée (bilans : « Valider et suivant »). `hideDangerNote` : l'écran
 * affiche déjà l'avertissement de signal grave plus haut (pas de doublon). `templateFacts` et `variant` : faits et
 * tournure du modèle local quand le copilote ne répond pas. `auto` : le copilote part seul (bilans), repli sur `draft`
 * (modèle du moteur). `ctxKey` : ce qui change le contexte en cours de route (décisions validées d'un bilan) ; tant
 * que le coach n'a rien tapé, le brouillon se réécrit avec.
 */
export function useReply(o) {
  const ctx = useMemo(() => brouillonCtx(o.w, o.clientId, o.now, o.card || null, o.extraFacts), [o.clientId, o.card && o.card.id, o.ctxKey || ""]);
  const alarm = useMemo(() => !!dangerIn("brouillon", { intent: o.intent, ctx }), [ctx]);
  const aiOn = FLAGS.ai && o.aiAllowed !== false && !alarm;
  const auto = !!o.auto && aiOn;
  const input = { intent: o.intent, ctx };
  // Brouillon déjà prêt (préparé en avance) : affiché tout de suite, sans attente ; sinon champ vide le temps que
  // le copilote écrive ; hors IA, le modèle.
  const init = useMemo(() => {
    const ready = auto ? readyCopilot("brouillon", input) : "";
    const waits = auto && !ready && copilotOn();
    if (alarm) return { text: "", origin: /** @type {'modele'|'ia'|'libre'} */ ("libre"), ai: "" };
    if (ready) return { text: ready, origin: /** @type {'modele'|'ia'|'libre'} */ ("ia"), ai: ready };
    if (waits || !o.draft) return { text: "", origin: /** @type {'modele'|'ia'|'libre'} */ ("libre"), ai: "" };
    return { text: o.draft, origin: /** @type {'modele'|'ia'|'libre'} */ ("modele"), ai: "" };
  }, []);
  const [text, setText] = useState(init.text);
  const [origin, setOrigin] = useState(init.origin);
  const [aiText, setAiText] = useState(init.ai);
  const [recording, setRecording] = useState(false);
  const touched = useRef(false);
  const asked = useRef(/** @type {'auto'|'user'|null} */ (null));
  const cop = useCopilot();

  // Passage automatique : à l'ouverture, puis quand le contexte change (décision validée), tant que rien n'est tapé.
  // Hors IA, le modèle du moteur suit les mêmes changements.
  useEffect(() => {
    if (!o.auto || alarm || touched.current) return;
    const ready = auto ? readyCopilot("brouillon", input) : "";
    if (ready) { cop.cancel(); setText(ready); setOrigin("ia"); setAiText(ready); return; }
    if (!auto || !copilotOn()) { setText(o.draft || ""); setOrigin(o.draft ? "modele" : "libre"); return; }
    asked.current = "auto";
    cop.run("brouillon", input, () => o.draft || "", { shared: true });
  }, [ctx, o.draft]);

  useEffect(() => {
    const st = cop.st;
    if (st.status === "done") {
      if (asked.current === "auto" && touched.current) return;
      setText(st.text); setOrigin("ia"); setAiText(st.text);
      if (asked.current === "user") haptic("success");
    } else if (st.status === "fallback") {
      if (asked.current === "auto" && touched.current) return;
      if (st.text) { setText(st.text); setOrigin("modele"); }
    } else if (st.status === "danger") { setText(""); setOrigin("libre"); }
  }, [cop.st]);

  const rewrite = () => {
    haptic("tap");
    touched.current = false;
    asked.current = "user";
    const intent = o.intent;
    const local = o.templateFacts && o.templateFacts.length ? { ...ctx, facts: o.templateFacts } : ctx;
    cop.run("brouillon", input, F => (o.auto ? o.draft || "" : templateOr(F, intent, local, o.draft || "", o.variant ?? 1)));
  };
  const backToModel = () => { cop.cancel(); touched.current = true; setText(o.draft || ""); setOrigin(o.draft ? "modele" : "libre"); setAiText(""); };
  /** Annuler l'écriture en cours : le modèle prend la place d'un champ resté vide. */
  const stop = () => {
    cop.cancel();
    if (!text.trim()) { setText(o.draft || ""); setOrigin(o.draft ? "modele" : "libre"); }
  };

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
  const waiting = loading && !text.trim();

  const body = recording
    ? html`<${VoiceRecorder} onCancel=${() => setRecording(false)} onDone=${(/** @type {{blobId: string, sec: number}} */ r) => deliver({ blobId: r.blobId, sec: r.sec })}
        sendLabel=${o.sendLabel || "Envoyer"} />`
    : html`<div class="ca-reply stack" style="--gap:8px">
      ${showDanger && !o.hideDangerNote && html`<${Notice} tone="danger" icon="shield-alert">${COACH_DANGER_NOTE}<//>`}
      ${(badge || aiOn) && html`<div class="ca-reply-tools">
        <span class="hstack" style="--gap:6px">${!loading && badge}${!loading && origin === "ia" && o.draft && html`<button type="button" class="ca-link" onClick=${backToModel}>Revenir au modèle</button>`}</span>
        ${aiOn && (loading
          ? html`<span class="hstack ca-ai-wait" role="status"><${Icon} name="loader-circle" class="spin" /><span class="small">Ton copilote écrit…</span>
              <button type="button" class="btn ghost ca-tap" onClick=${stop}>Annuler</button></span>`
          : html`<button type="button" class="btn soft ca-tap ca-ai-btn" aria-label=${text.trim() ? "Réécrire avec ton copilote" : "Écrire avec ton copilote"} onClick=${rewrite}><${Icon} name="sparkles" />${text.trim() ? "Réécrire" : "Écrire avec ton copilote"}</button>`)}
      </div>`}
      <${TextArea} value=${text} rows=${o.rows || 5} label=${o.label || "Ton message"}
        placeholder=${waiting ? "Ton copilote prépare ta réponse…" : o.placeholder || "Écris ta réponse…"}
        onInput=${(/** @type {string} */ v) => { touched.current = true; if (loading && asked.current === "auto") cop.cancel(); setText(v); if (origin !== "libre") setOrigin("libre"); }} onSubmit=${o.submit || sendText} />
      ${cop.st.status === "fallback" && asked.current !== "auto" && html`<p class="xs muted ca-note" role="status">${cop.st.note} ${cop.st.text ? "Modèle proposé à la place." : ""}</p>`}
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
  const label = actionId === "relancer" ? `Relance ${deNom(first)}` : actionId === "feliciter" ? `Bravo à ${first}` : `Réponse à ${first}`;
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
  // Jamais de brouillon IA pour un paiement ou une alerte de sécurité : le modèle du moteur, ou les mots du coach.
  const aiAllowed = card.type !== "activite" && card.type !== "securite";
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
