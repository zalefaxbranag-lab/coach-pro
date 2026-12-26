// @ts-check
/* Rédaction d'une réponse du coach : modèle prérempli (« modèle »), réécriture par ton copilote (« Brouillon IA »,
   annulable, repli local), ou note vocale. Partagé par la file, la fiche élève et le parcours des bilans.
   Ce que le coach tape est gardé sur l'appareil (`draftKey`, un brouillon par élève) : tap à côté, retour, autre
   onglet ou rechargement ne perdent rien, et il revient avec l'étiquette « Brouillon ». S'il a écrit lui-même,
   « Améliorer » envoie son texte au copilote, qui le retouche sans en écrire un autre ; son texte est mis de côté :
   « Revenir à mon texte » le rend tel quel. Sans copilote, son texte reste tel quel.
   Bilans (`auto`) : le copilote écrit seulement si le coach l'a demandé (réglage « Copilote : préparer les bilans »),
   jamais par-dessus ce qu'il a tapé ; sinon le modèle du moteur. Un seul bouton « Réécrire ». */
import { html, useState, useEffect, useMemo, useRef } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo, fmtClock, dayKey } from "../../lib/dates.js";
import { FLAGS } from "../../config.js";
import { resolveCard, saysPregnant, sendMessage, shownName, studentAway, clientOf, todayOf, toldMother, tzOf, whenTxt, harmNote, helpWho } from "../../engine/index.js";
import { keptHere, sentSaid } from "./away.js";
import { Button, IconButton, Badge, AiBadge, Notice, TextArea } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { linked } from "../../ui/linked.js";
import { VoiceRecorder, VoicePlayer, canRecord } from "./client-voice.js";
import { Photo } from "./thread-photo.js";
import { healthRead } from "../../ai/health-read.js";
import { useCopilot, brouillonCtx, dangerIn, templateOr, copilotOn, readyCopilot, COACH_DANGER_NOTE, alertAside, asideNote } from "./queue-ai.js";
import { actionToast, intentOf, deNom, endDot } from "./queue-logic.js";
import { loadDraft, saveDraft, clearDraft, replyKey } from "./queue-drafts.js";
import { useAskedDay } from "./reply-move.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {{ text?: string, blobId?: string, sec?: number, ai?: boolean, photo?: boolean }} ReplyPayload `photo` : `blobId` est une photo, `text` sa légende */
/** @typedef {'modele'|'ia'|'libre'|'brouillon'} Origin */

/**
 * État et rendu d'une réponse. Renvoie le corps (champ, étiquettes, copilote) et le pied (micro, envoyer) séparément,
 * pour les placer dans une feuille ou en ligne.
 * @param {{ w: World, clientId: string, now: number, intent: 'repondre'|'relancer'|'feliciter'|'bilan', draft: string,
 *   card?: Card|null, aiAllowed?: boolean, sendLabel?: string, onSend: (p: ReplyPayload) => boolean,
 *   extraFacts?: string[], placeholder?: string, rows?: number, voice?: boolean, tool?: any, label?: string, submit?: () => void,
 *   hideDangerNote?: boolean, templateFacts?: string[], variant?: number, auto?: boolean, follow?: boolean, ctxKey?: string,
 *   draftKey?: string, news?: boolean, low?: any }} o
 * `submit` remplace l'envoi du raccourci ⌘/Ctrl+Entrée (bilans : « Valider et suivant »). `hideDangerNote` : l'écran
 * affiche déjà l'avertissement de signal grave plus haut (pas de doublon). `templateFacts` et `variant` : faits et
 * tournure du modèle local quand le copilote ne répond pas. `auto` : le copilote part seul (bilans, seulement si le
 * coach l'a demandé dans Moi), repli sur `draft` (modèle du moteur). `follow` : le brouillon suit le contexte (bilans).
 * `ctxKey` : ce qui change le contexte en cours de route (décisions validées d'un bilan) ; tant que le coach n'a rien
 * tapé, le brouillon se réécrit avec : le modèle, ou le copilote s'il part seul ou si le coach l'a déjà demandé. `draftKey` : où garder ce que le coach tape (par défaut, le
 * brouillon de l'élève, partagé par la file et le fil de sa fiche). `news` : `draft` prend des nouvelles après un signe (sinon lu
 * sur la carte, `takesNews`) : le modèle reste proposé, même devant un signe grave, et le copilote n'écrit pas (ELV-02). `low` : écran
 * bas (iPhone SE), le texte se lit en entier au-dessus de « Envoyer », puis ce contenu (s'il y en a), puis ses outils (V5C-11).
 */
export function useReply(o) {
  const ctx = useMemo(() => brouillonCtx(o.w, o.clientId, o.now, o.card || null, o.extraFacts), [o.clientId, o.card && o.card.id, o.ctxKey || ""]);
  // Message grave porté par la carte Sécurité, hors de la question à laquelle le coach répond (N-08) : on dit où il est.
  const aside = useMemo(() => alertAside(o.w, o.clientId, o.now, o.card || null), [o.clientId, o.card && o.card.id, o.ctxKey || ""]);
  const alarm = useMemo(() => dangerIn("brouillon", { intent: o.intent, ctx }), [ctx]);
  const harm = alarm && alarm.harm ? harmNote(alarm.harm, helpWho(clientOf(o.w, o.clientId), todayOf(clientOf(o.w, o.clientId), o.now))) : null;
  const news = !!o.news || takesNews(o.card);
  const aiOn = FLAGS.ai && o.aiAllowed !== false && !alarm && !news;
  const auto = !!o.auto && aiOn;
  const input = { intent: o.intent, ctx };
  const key = o.draftKey || replyKey(o.clientId);
  const toast = useToast();
  // Brouillon du coach gardé sur l'appareil : il passe avant tout (jamais écrasé). Sinon brouillon déjà prêt (préparé
  // en avance) : affiché tout de suite, sans attente ; sinon champ vide le temps que le copilote écrive ; hors IA, le
  // modèle.
  const init = useMemo(() => {
    const kept = loadDraft(o.w, key);
    if (kept) return { text: kept.text, origin: /** @type {Origin} */ ("brouillon"), ai: "", own: kept.own || "", at: kept.at };
    const ready = auto ? readyCopilot("brouillon", input) : "";
    const waits = auto && !ready && copilotOn();
    if (alarm && !news) return { text: "", origin: /** @type {Origin} */ ("libre"), ai: "", own: "", at: 0 };
    if (ready) return { text: ready, origin: /** @type {Origin} */ ("ia"), ai: ready, own: "", at: 0 };
    if (waits || !o.draft) return { text: "", origin: /** @type {Origin} */ ("libre"), ai: "", own: "", at: 0 };
    return { text: o.draft, origin: /** @type {Origin} */ ("modele"), ai: "", own: "", at: 0 };
  }, []);
  const [text, setText] = useState(init.text);
  const [origin, setOrigin] = useState(init.origin);
  const [aiText, setAiText] = useState(init.ai);
  // Texte du coach mis de côté avant une réécriture : « Revenir à mon texte ».
  const [own, setOwn] = useState(init.own);
  const [recording, setRecording] = useState(false);
  const touched = useRef(init.origin === "brouillon");
  /** Ce que le coach a écrit lui-même (gardé jusqu'à l'envoi). */
  const typed = useRef(init.origin === "brouillon");
  const asked = useRef(/** @type {'auto'|'user'|null} */ (null));
  /** La demande en cours améliore le texte du coach (au lieu d'écrire un nouveau message). */
  const improving = useRef(false);
  const cop = useCopilot();
  const wrapRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  /** Le lien touché disparaît : le focus revient au champ, curseur à la fin (Échap ferme toujours la feuille). */
  const focusField = () => requestAnimationFrame(() => {
    const ta = /** @type {HTMLTextAreaElement|null} */ (wrapRef.current && wrapRef.current.querySelector("textarea"));
    if (!ta) return;
    try { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* rien */ }
  });

  // Passage automatique : à l'ouverture, puis quand le contexte change (décision validée), tant que rien n'est tapé.
  // Le copilote ne repart que s'il part seul (réglage du coach) ou si le coach l'a déjà demandé pour ce bilan ; sinon
  // le modèle du moteur suit les mêmes changements.
  useEffect(() => {
    if (!(o.follow || o.auto) || (alarm && !news) || touched.current) return;
    const ready = auto ? readyCopilot("brouillon", input) : "";
    if (ready) { cop.cancel(); setText(ready); setOrigin("ia"); setAiText(ready); return; }
    const again = aiOn && asked.current === "user" && origin === "ia";
    if (!(auto || again) || !copilotOn()) { setText(o.draft || ""); setOrigin(o.draft ? "modele" : "libre"); return; }
    if (!again) asked.current = "auto";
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
      if (st.text) { setText(st.text); setOrigin(improving.current ? "libre" : "modele"); }
    } else if (st.status === "danger") {
      // Le texte du coach reste à l'écran ; seul un brouillon du copilote est retiré.
      if (!improving.current) setText("");
      setOrigin("libre");
    }
  }, [cop.st]);

  /** Texte du coach à améliorer : ce qu'il a écrit, sinon son texte mis de côté quand une version du copilote est
   * affichée (« Réécrire » en propose une autre). Vide : le copilote écrit un nouveau message. */
  const ownBase = typed.current && text.trim() && (origin === "libre" || origin === "brouillon") ? text
    : origin === "ia" && own.trim() ? own : "";

  const rewrite = () => {
    haptic("tap");
    touched.current = false;
    asked.current = "user";
    const base = ownBase;
    if (base.trim()) {
      // Le texte du coach n'est jamais perdu : il reste gardé (brouillon) et « Revenir à mon texte » le rend.
      setOwn(base); saveDraft(o.w, key, base, { own: base });
      improving.current = true;
      cop.run("brouillon", { ...input, own: base.trim() }, () => base);
      return;
    }
    improving.current = false;
    const intent = o.intent;
    const local = o.templateFacts && o.templateFacts.length ? { ...ctx, facts: o.templateFacts } : ctx;
    cop.run("brouillon", input, F => (o.auto ? o.draft || "" : templateOr(F, intent, local, o.draft || "", o.variant ?? 1)));
  };
  const backToModel = () => { cop.cancel(); touched.current = true; setText(o.draft || ""); setOrigin(o.draft ? "modele" : "libre"); setAiText(""); focusField(); };
  const backToOwn = () => {
    cop.cancel(); haptic("tap");
    touched.current = true; typed.current = true;
    setText(own); setOrigin("libre"); setAiText(""); setOwn("");
    saveDraft(o.w, key, own);
    focusField();
  };
  /** Un texte à remettre dans le champ (message retiré, mot d'excuse) : jamais par-dessus ce que le coach est en train d'écrire. @param {string} t */
  const put = t => {
    if (typed.current && text.trim()) return;
    cop.cancel();
    touched.current = true; typed.current = true;
    setText(t); setOrigin("brouillon"); setAiText(""); // « Effacer le brouillon » juste au-dessus : parti au mauvais élève, ce texte n'a rien à faire ici
    saveDraft(o.w, key, t);
    focusField();
  };
  /** « Effacer le brouillon » : retour au modèle (ou champ vide), plus rien de gardé. */
  const forget = () => {
    cop.cancel(); haptic("tap");
    clearDraft(o.w, key);
    typed.current = false; touched.current = false;
    setOwn(""); setAiText("");
    setText(o.draft || ""); setOrigin(o.draft ? "modele" : "libre");
    focusField();
  };
  /** Annuler l'écriture en cours : le modèle prend la place d'un champ resté vide. */
  const stop = () => {
    cop.cancel();
    if (!text.trim()) { setText(o.draft || ""); setOrigin(o.draft ? "modele" : "libre"); }
  };

  /** @param {ReplyPayload} p */
  const deliver = p => {
    const ok = o.onSend(p);
    if (ok) { clearDraft(o.w, key); typed.current = false; setRecording(false); setText(""); setOrigin("libre"); setAiText(""); setOwn(""); }
    return ok;
  };
  const sendText = () => {
    const t = text.trim();
    if (!t || cop.st.status === "loading") return;
    deliver({ text: t, ai: origin === "ia" && t === aiText.trim() });
  };

  const startVoice = () => { cop.cancel(); haptic("tap"); setRecording(true); };
  const loading = cop.st.status === "loading";
  const showDanger = alarm || cop.st.status === "danger";
  const badge = origin === "ia" ? html`<${AiBadge} label="Brouillon IA" />` : origin === "modele" ? html`<span class="small muted">Texte tout prêt</span>`
    : origin === "brouillon" ? html`<${Badge} icon="pencil">Brouillon<//>` : null;
  const showOwn = !loading && !!own.trim() && text.trim() !== own.trim();
  const waiting = loading && !text.trim();
  const aiLabel = ownBase.trim() ? (origin === "ia" ? "Réécrire" : "Améliorer") : text.trim() ? "Réécrire" : "Écrire avec ton copilote";
  const aiAria = ownBase.trim() ? "Améliorer mon texte avec ton copilote" : text.trim() ? "Réécrire avec ton copilote" : "Écrire avec ton copilote";

  const aiBtn = html`<button type="button" class="btn soft ca-tap ca-ai-btn" aria-label=${aiAria} onClick=${rewrite}><${Icon} name="sparkles" />${aiLabel}</button>`;
  /** @param {any} [more] un bouton de plus, devant celui du copilote */
  const toolRow = more => (badge || aiOn) && html`<div class="ca-reply-tools">
      <span class="hstack ca-reply-links" style="--gap:6px">${!loading && badge}
        ${showOwn && html`<button type="button" class="ca-link" onClick=${backToOwn}>Revenir à mon texte</button>`}
        ${!loading && !showOwn && origin === "ia" && o.draft && html`<button type="button" class="ca-link" onClick=${backToModel}>Revenir au texte tout prêt</button>`}
        ${!loading && origin === "brouillon" && html`<button type="button" class="ca-link" onClick=${forget}>Effacer le brouillon</button>`}</span>
      ${aiOn && (loading
        ? html`<span class="hstack ca-ai-wait" role="status"><${Icon} name="loader-circle" class="spin" /><span class="small">${improving.current ? "Ton copilote relit ton texte…" : "Ton copilote écrit…"}</span>
            <button type="button" class="btn ghost ca-tap" onClick=${stop}>Annuler</button></span>`
        : more ? html`<span class="hstack" style="--gap:6px">${more}${aiBtn}</span>` : aiBtn)}
      ${!aiOn && more}
    </div>`;
  const tools = toolRow();
  const notes = html`${showDanger && !o.hideDangerNote && (harm ? html`<${Notice} tone="danger" icon="heart" title=${harm.title}>${harm.text} Ton copilote ne lit pas ces messages.<//>`
        : html`<${Notice} tone="danger" icon="shield-alert">${COACH_DANGER_NOTE}<//>`)}
      ${!showDanger && aside.kinds.length > 0 && html`<${Notice} tone="info" icon="shield-alert">${asideNote(aside.kinds, aiOn)}<//>`}`;
  const tail = cop.st.status === "fallback" && asked.current !== "auto" && html`<p class="xs muted ca-note" role="status">${cop.st.note} ${cop.st.text ? (improving.current ? "Ton texte reste tel quel." : "Texte tout prêt à la place.") : ""}</p>`;
  const onType = (/** @type {string} */ v) => { touched.current = true; typed.current = true; if (loading) cop.cancel(); setText(v); if (origin !== "libre" && origin !== "brouillon") setOrigin("libre"); saveDraft(o.w, key, v, { own }); };
  const body = recording
    ? html`<${VoiceRecorder} onCancel=${() => setRecording(false)} onDone=${(/** @type {{blobId: string, sec: number}} */ r) => deliver({ blobId: r.blobId, sec: r.sec })}
        sendLabel=${o.sendLabel || "Envoyer"} />`
    : html`<div class="ca-reply stack" style="--gap:8px" ref=${wrapRef}>
      ${notes}
      ${!o.low && tools}
      <${TextArea} value=${text} rows=${o.rows || 5} label=${o.label || "Ton message"}
        placeholder=${waiting ? "Ton copilote prépare ta réponse…" : o.placeholder || "Écris ta réponse…"}
        onInput=${onType} onSubmit=${o.submit || sendText} />
      ${o.low}${o.low && tools}
      ${tail}
    </div>`;

  const footer = recording ? null : html`<div class="ca-reply-foot">
    ${o.tool || null}
    ${o.voice !== false && canRecord() && html`<${IconButton} icon="mic" kind="soft" label="Répondre par une note vocale" onClick=${startVoice} />`}
    <${Button} kind="primary" icon="send" disabled=${!text.trim() || loading} onClick=${sendText}>${o.sendLabel || "Envoyer"}<//>
  </div>`;
  // La même réponse en barre d'écriture, au bas de l'écran (fil d'un élève, sur téléphone) : une ligne, qui grandit avec le texte. Le copilote
  // est à un geste tant que rien n'est écrit ; dès qu'il y a un texte, ce qu'on peut en faire se lit juste au-dessus.
  const has = !!text.trim(), mic = o.voice !== false && canRecord();
  const micBtn = html`<${IconButton} icon="mic" kind="soft" label="Répondre par une note vocale" onClick=${startVoice} />`;
  // Un texte tout prêt, pas encore le sien : il peut toujours répondre de vive voix, sans l'effacer d'abord.
  const spoken = mic && has && !loading && !own.trim() && (origin === "modele" || origin === "ia");
  const dock = recording ? body : html`<div class="ca-dock-in" ref=${wrapRef}>
    ${notes}
    ${(loading || has || showOwn) && toolRow(spoken && micBtn)}
    ${tail}
    <div class="sb-inputrow">
      ${o.tool || null}
      <div class="sb-input"><${TextArea} value=${text} rows=${1} fit label=${o.label || "Ton message"}
        placeholder=${waiting ? "Ton copilote écrit…" : o.placeholder || "Écris ta réponse…"} onInput=${onType} onSubmit=${sendText} /></div>
      ${aiOn && !has && !loading && html`<${IconButton} icon="sparkles" label=${aiAria} onClick=${rewrite} />`}
      ${has || !mic ? html`<${IconButton} icon="send" kind="accent" label=${o.sendLabel || "Envoyer"} disabled=${!has || loading} onClick=${sendText} />`
        : micBtn}
    </div>
  </div>`;
  const ai = origin === "ia" && !!aiText.trim() && text.trim() === aiText.trim();
  /** En quittant (feuille fermée, tap à côté) : ce que le coach a tapé reste en brouillon, il le sait. @param {string} [who] */
  const leave = who => {
    if (!typed.current) return;
    const kept = loadDraft(o.w, key);
    if (!kept) return;
    toast(who ? endDot(`Brouillon gardé pour ${who}`) : "Brouillon gardé.", { icon: "pencil", action: { label: "Effacer", onClick: () => clearDraft(o.w, key) } });
  };
  return { body, footer, dock, recording, text, ai, busy: loading, startVoice, leave, put };
}

/**
 * Annule un envoi : le message repart, et son texte redevient le brouillon de l'élève (rien de perdu).
 * @param {World} w @param {World} token @param {string} clientId @param {ReplyPayload} p @returns {boolean}
 */
export function undoSend(w, token, clientId, p) {
  const ok = store.revert(token);
  if (ok && p.text) saveDraft(w, replyKey(clientId), p.text);
  return ok;
}

/**
 * Le copilote peut-il écrire pour cette carte ? Jamais pour un paiement ou une alerte de sécurité, ni pour prendre des
 * nouvelles après un signe grave ou une douleur forte (`ref.care`), ni pour accueillir une grossesse (`ref.news`) : le modèle du moteur,
 * ou les mots du coach.
 * @param {Card} card
 */
export const aiForCard = card => card.type !== "activite" && card.type !== "securite" && !(card.ref && (card.ref.care || card.ref.news));

/** Le modèle de cette carte prend-il des nouvelles de l'élève (signe grave signalé, ou écrit : `ref.care`) ? @param {Card|null|undefined} card */
export const takesNews = card => !!card && !!card.ref && ((card.type === "securite" && card.ref.kind === "alerte") || !!card.ref.care);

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
 * Ce que dit l'app après un envoi depuis la file. Élève dont l'app est sur un autre téléphone (V1) : rien n'est parti, et
 * elle le dit, comme dans le fil ; vrai suivi sans réseau : ça partira tout seul. @param {World} w @param {Card} card @param {string} actionId @param {string} first @param {ReplyPayload} p
 */
export const sentToast = (w, card, actionId, first, p) => (studentAway(w, clientOf(w, card.clientId))
  ? keptHere(first, !!p.blobId)
  : sentSaid(w, p.blobId ? endDot(`Note vocale de ${fmtClock(p.sec || 0)} envoyée à ${first}`) : actionToast(card, actionId, first)));

/**
 * Message qui parle de santé (la même lecture que chez l'élève), d'une grossesse, d'une inquiétude ou d'une attente (« j'attends ta
 * réponse ») : lu en premier. `who` : de sa fiche, pour lire une grossesse ; `mother` : son coach la sait enceinte. @param {unknown} text @param {{ sex?: string, today?: string, mother?: import("../../ai/health-read.js").Mother }} [who]
 */
export function isWorry(text, who) {
  if (healthRead(text, who ? who.mother : false) || saysPregnant(text, who)) return true;
  const t = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /(?<!pas )\bmal\b|douleur|bless|genou|\bdos\b|epaule|cheville|peur|inquiet|angoiss|attend\w* (?:ta|votre) reponse|avant de commencer/.test(t);
}

/**
 * Extrait du contexte : messages en attente (question) ou raison de la carte. Tous les messages sans réponse sont là :
 * ceux qui parlent d'une gêne ou d'une attente d'abord (épinglés), puis les 3 derniers ; « Voir les 10 messages »
 * déplie le reste, dans l'ordre. Un message d'hier ou d'avant dit son jour et son heure : « demain » se lit de là (V5C-11).
 * @param {{ w: World, card: Card, now: number }} props
 */
export function CardContext({ w, card, now }) {
  const [all, setAll] = useState(false), tz = tzOf(clientOf(w, card.clientId));
  const ids = card.ref && Array.isArray(card.ref.messageIds) ? new Set(card.ref.messageIds) : null;
  const msgs = ids ? (w.messages || []).filter(m => ids.has(m.id)).sort((a, b) => a.at - b.at) : [];
  if (msgs.length) {
    const c = clientOf(w, card.clientId), who = c ? { sex: c.sex, today: todayOf(c, now), mother: toldMother(c) } : undefined;
    const pinned = msgs.filter(m => isWorry(m.text, who));
    const others = msgs.filter(m => !pinned.includes(m));
    const tail = others.slice(-3);
    const hidden = msgs.length - pinned.length - tail.length;
    /** @param {import("../../lib/types.js").Message} m @param {boolean} [pin] */
    const quote = (m, pin = false) => html`<div key=${m.id} class=${`ca-quote${pin ? " ca-pin" : ""}`}>
      ${m.kind === "vocal" ? html`<${VoicePlayer} blobId=${m.blobId} sec=${m.sec} />` : m.kind === "photo" ? html`<${Photo} blobId=${m.blobId} alt="Photo envoyée" text=${m.text || ""} />` : null}
      ${m.text && html`<p class="pre wrap-any">${linked(m.text)}</p>`}
      <span class="xs muted">${pin ? html`<${Icon} name="triangle-alert" class="ca-inline" />À lire d'abord · ` : ""}${dayKey(m.at, tz) === dayKey(now, tz) ? fmtAgo(m.at, now) : whenTxt(m.at, now, tz)}</span>
    </div>`;
    return html`<div class="ca-ctx stack" style="--gap:8px">
      ${msgs.length > 1 && html`<p class="xs muted ca-ctx-head">${msgs.length} messages sans réponse${pinned.length ? ` · ${pinned.length > 1 ? `${pinned.length} à lire d'abord, en tête` : "1 à lire d'abord, en tête"}` : ""}</p>`}
      ${all ? msgs.map(m => quote(m, pinned.includes(m))) : html`
        ${pinned.map(m => quote(m, true))}
        ${hidden > 0 && html`<button type="button" class="ca-link ca-ctx-more" onClick=${() => setAll(true)}>Voir les ${msgs.length} messages</button>`}
        ${tail.map(m => quote(m))}`}
    </div>`;
  }
  return html`<p class="ca-ctx small sub wrap-any">${card.why}</p>`;
}

/**
 * Feuille « Répondre à {Prénom} » d'une carte (répondre, relancer, féliciter).
 * @param {{ w: World, card: Card, actionId: string, now: number, draft: string, onClose: () => void, onDone: (token: World) => void }} props
 */
export function ReplySheet({ w, card, actionId, now, draft, onClose, onDone }) {
  const first = shownName(w, card.clientId) || "ton élève";
  const [low] = useState(() => innerHeight < 640);
  const toast = useToast();
  const aiAllowed = aiForCard(card), day = useAskedDay({ w, card, now, draft, onAnswered: onDone });
  const r = useReply({
    w, clientId: card.clientId, now, intent: intentOf(actionId), draft: day.draft, card, aiAllowed, follow: !!day.key, ctxKey: day.key, low: low && (day.body || true),
    sendLabel: `Envoyer à ${first}`, label: `Message à ${first}`,
    onSend: p => {
      const token = sendForCard(card, actionId, p, first);
      if (!token) { toast("Rien n'a été envoyé : écris un message d'abord.", { tone: "danger" }); return false; }
      haptic("success");
      toast(sentToast(w, card, actionId, first, p), { tone: "ok", undo: () => undoSend(w, token, card.clientId, p) });
      onDone(token);
      return true;
    },
  });
  const busyRef = useRef(false);
  busyRef.current = r.recording;
  return html`<${Sheet} open=${true} onClose=${() => { if (!busyRef.current) { r.leave(first); onClose(); } }} title=${sheetTitle(actionId, first)} size="auto"
      dismissable=${!r.recording} footer=${r.footer}>
    <div class="stack" style="--gap:14px">
      <${CardContext} w=${w} card=${card} now=${now} />
      ${!low && !r.recording && day.body}
      ${r.body}
    </div>
  <//>${day.sheet}`;
}
