// @ts-check
/* Fiche élève : le fil (messages, notes vocales, photos, réactions, événements de l'app) et la réponse du coach
   (texte, copilote, note vocale). */
import { html, useState, useEffect, useLayoutEffect, useMemo, useRef } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto, scrollerOf, holdLast } from "../../lib/scroll.js";
import { fmtTime, fmtDayRel, fmtClock, dayKey } from "../../lib/dates.js";
import { eventForCoach } from "./event-words.js";
import { sendMessage, resolveCard, tzOf, todayOf, studentAway, coachEvent, written } from "../../engine/index.js";
import { AiBadge, Empty } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { linked } from "../../ui/linked.js";
import { VoicePlayer } from "./client-voice.js";
import { Photo, usePhotoPick } from "./thread-photo.js";
import { useReply, undoSend } from "./queue-reply.js";
import { useAskedDay } from "./reply-move.js";
import { groupBy, openQuestion } from "./queue-logic.js";
import { useWide } from "./queue-data.js";
import { AwayBox, keptHere, sentSaid, waitingLabel } from "./away.js";
import { useSync } from "../../sync/state.js";
import { UnsendSheet } from "./thread-unsend.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Message} Message */

const REF_ICON = { seance: "dumbbell", serie: "layers", bilan: "clipboard-list", alerte: "shield-alert" };

/**
 * Liste des messages d'un élève, regroupés par jour (les plus récents en bas).
 * `onUnsend` : retirer un message du coach (la corbeille se montre sur le dernier pas encore lu, et sur celui qu'on touche).
 * @param {{ w: World, client: Client, now: number, limit?: number, onUnsend?: ((m: Message) => void)|null }} props
 */
export function ThreadList({ w, client, now, limit = 14, onUnsend = null }) {
  const [n, setN] = useState(limit);
  const [picked, setPicked] = useState(/** @type {string|null} */ (null));
  const tz = tzOf(client);
  const today = todayOf(client, now);
  const all = useMemo(() => (w.messages || []).filter(m => m && m.clientId === client.id && written(m.at, now)).sort((a, b) => a.at - b.at), [w.messages, client.id, now]);
  const shown = all.slice(-n);
  const groups = groupBy(shown, m => dayKey(m.at, tz));
  const first = client.firstName || "Élève";
  useSync(); // « En attente du réseau » s'efface quand le message est parti
  const mine = onUnsend ? all.filter(m => m.from === "coach" && m.kind !== "reaction" && m.kind !== "evenement").pop() : null;
  if (!all.length) return html`<${Empty} icon="message-circle" title="Aucun message pour l'instant" text=${studentAway(w, client) ? "Ce que vous vous écrivez par WhatsApp ou SMS n'apparaît pas ici." : `Écris le premier mot à ${first} : ton message s'affichera dans son app.`} />`;
  return html`<div class="ca-thread">
    ${all.length > shown.length && html`<button type="button" class="btn ghost ca-tap ca-older" onClick=${() => setN(x => x + 30)}>Voir les messages précédents</button>`}
    ${groups.map(g => html`<div key=${g.key} class="ca-tday">
      <div class="ca-tsep"><span>${cap(fmtDayRel(g.key, today))}</span></div>
      ${g.items.map(m => html`<${Bubble} key=${m.id} m=${m} text=${m.from === "app" ? eventForCoach(coachEvent(client, m), (w.coach && w.coach.firstName) || "", first, m.change) : coachEvent(client, m)} tz=${tz} first=${first} wait=${m.from === "coach" && !m.seenAt ? waitingLabel(w, client.id, m.id) : ""} onUnsend=${onUnsend} bin=${m.id === picked || (!!mine && m.id === mine.id && !m.seenAt)}
        onPick=${onUnsend ? () => setPicked(p => (p === m.id ? null : m.id)) : null} />`)}
    </div>`)}
  </div>`;
}

/** @param {string} s */
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Une bulle du fil. `text` : ce que le coach peut en lire (`coachEvent`). `wait` : pas encore partie (« En attente du réseau »). `bin` : la
 * corbeille se montre ; `onPick` : la bulle est touchée.
 * @param {{ m: Message, text: string, tz: string, first: string, wait?: string, bin?: boolean, onPick?: (() => void)|null, onUnsend?: ((m: Message) => void)|null }} props
 */
function Bubble({ m, text, tz, first, wait = "", bin = false, onPick = null, onUnsend = null }) {
  const time = fmtTime(m.at, tz);
  if (m.from === "app" || m.kind === "evenement") {
    return html`<div class="ca-event"><${Icon} name="info" /><span class="wrap-any">${text || "Mise à jour de l'app"}</span><span class="tnum">${time}</span></div>`;
  }
  if (m.kind === "reaction") {
    return html`<div class=${`ca-react ${m.from === "coach" ? "mine" : ""}`}><span>${m.from === "coach" ? "Tu as réagi" : `${first} a réagi`}</span><span class="ca-emo">${m.text || ""}</span><span class="tnum">${time}</span></div>`;
  }
  const mine = m.from === "coach";
  const ref = m.ref;
  const refIcon = ref ? /** @type {any} */ (REF_ICON)[ref.type] || "paperclip" : "";
  /** Toucher sa bulle montre la corbeille ; écouter une note, ouvrir un lien ou choisir du texte ne la montre pas. @param {MouseEvent} e */
  const pick = e => { const t = /** @type {HTMLElement} */ (e.target); if (onPick && !(t.closest && t.closest("button, a, [role=slider], audio")) && !String(getSelection() || "")) onPick(); };
  return html`<div class=${`ca-msg ${mine ? "mine" : "theirs"}`}>
    <div class="ca-bubble" onClick=${mine ? pick : undefined}>
      ${ref && html`<span class="ca-ref"><${Icon} name=${refIcon} /><span class="clamp2">À propos de : ${ref.label}</span></span>`}
      ${m.toCoach && html`<span class="ca-ref"><${Icon} name="bot" /><span>Transmis par l'assistant</span></span>`}
      ${m.kind === "vocal" && html`<${VoicePlayer} blobId=${m.blobId} sec=${m.sec} tone=${mine ? "mine" : "theirs"} />`}
      ${m.kind === "photo" && html`<${Photo} blobId=${m.blobId} alt=${mine ? "Photo envoyée" : `Photo envoyée par ${first}`} text=${m.text || ""} />`}
      ${m.text && html`<p class="pre wrap-any">${linked(m.text)}</p>`}
    </div>
    <div class="ca-meta">
      ${mine && m.broadcast && html`<span class="ca-bcast"><${Icon} name="users" />Message à plusieurs</span>`}
      ${mine && m.ai && html`<${AiBadge} label="Copilote" />`}
      <span class="tnum">${time}</span>
      ${mine && m.seenAt ? html`<span class="ca-seen"><${Icon} name="check" />Vu</span>` : wait ? html`<span class="ca-wait">${wait}</span>` : null}
      ${mine && onUnsend && html`<button type="button" class=${`ca-bin${bin ? " show" : ""}`} aria-label="Retirer ce message" onClick=${() => onUnsend(m)}><${Icon} name="trash-2" /></button>`}
    </div>
  </div>`;
}

/**
 * Fil + réponse. S'il y a une question en attente, la réponse part avec le modèle préparé et règle la carte.
 * `ready` : un mot déjà écrit (« Bravo Karim ! … », depuis « Mon élan »), à relire puis à envoyer.
 * @param {{ w: World, client: Client, now: number, focusKey?: number, ready?: string }} props
 */
export function ThreadSection({ w, client, now, focusKey = 0, ready = "" }) {
  const toast = useToast();
  const first = client.firstName || "ton élève";
  // Même question que la file, même remise à plus tard ou hors des 12 cartes ; « Pas besoin de réponse » la ferme.
  const pending = useMemo(() => openQuestion(w, client.id, now), [w, client.id, Math.floor(now / 60000)]);
  const day = useAskedDay({ w, card: pending, now });
  const boxRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const listRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  // Grand écran : le fil est une colonne qui défile seule, ouverte sur les derniers messages (CR-21).
  const wide = useWide(rootRef);
  const lastId = useMemo(() => {
    let last = null;
    for (const m of w.messages || []) if (m && m.clientId === client.id && written(m.at, now) && (!last || m.at >= last.at)) last = m;
    return last ? last.id : "";
  }, [w.messages, client.id, now]);
  // App sur un autre téléphone (V1) : rien ne part d'ici ; le dernier message écrit se transmet par WhatsApp ou SMS.
  const away = studentAway(w, client);
  const [unsend, setUnsend] = useState(/** @type {Message|null} */ (null));
  const mine = useMemo(() => (away ? (w.messages || []).filter(m => m && m.clientId === client.id && m.from === "coach" && m.kind === "texte" && m.text && written(m.at, now)).pop() : null), [away, w.messages, client.id, now]);
  /** @param {import("./queue-reply.js").ReplyPayload} p */
  const send = p => {
    const t = Date.now(), as = { clientId: client.id, from: "coach" };
    const token = store.update(`${p.photo ? "Photo" : "Message"} à ${first}`, x => {
      if (pending) { const n = resolveCard(x, pending.id, "repondre", t, p); if (n !== x) return n; }
      return sendMessage(x, p.photo ? { ...as, kind: "photo", blobId: p.blobId, text: p.text } : p.blobId ? { ...as, kind: "vocal", blobId: p.blobId, sec: p.sec } : { ...as, kind: "texte", text: p.text, ai: p.ai === true }, t);
    });
    if (!token) { toast("Rien n'a été envoyé.", { tone: "danger" }); return false; }
    haptic("success");
    const said = p.photo ? `Photo envoyée à ${first}.` : p.blobId ? `Note vocale de ${fmtClock(p.sec || 0)} envoyée.` : `Message envoyé à ${first}.`;
    toast(away ? keptHere(first, p.photo ? "photo" : !!p.blobId) : sentSaid(w, said), { tone: "ok", undo: () => (p.photo ? store.revert(token) : undoSend(w, token, client.id, p)) });
    return true;
  };
  const pick = usePhotoPick({ first, onSend: send });
  const r = useReply({
    w, clientId: client.id, now, intent: "repondre", draft: day.draft, card: pending, follow: !!day.key, ctxKey: day.key, label: `Message à ${first}`,
    placeholder: `Écris à ${first}…`, rows: 3, sendLabel: "Envoyer",
    onSend: send, tool: pick.button,
  });
  useEffect(() => { if (ready) r.put(ready); }, [ready]);
  // « Écrire à … », ou la fiche ouverte sur le fil : la réponse au centre, prête à écrire. Un instant après l'affichage : sur grand
  // écran, le fil devient une colonne juste après le premier rendu ; la réponse y est toujours à l'écran, la page ne bouge pas.
  useEffect(() => {
    if (!focusKey) return undefined;
    const go = setTimeout(() => { const s = boxRef.current && boxRef.current.closest(".screen"); if (s && s.clientWidth >= 900) scrollInto(boxRef.current, "nearest"); }, 120);
    const write = setTimeout(() => { const ta = boxRef.current && boxRef.current.querySelector("textarea"); if (ta) ta.focus({ preventScroll: true }); }, 250);
    return () => { clearTimeout(go); clearTimeout(write); };
  }, [focusKey]);
  // À l'ouverture et à chaque nouveau message (déplacement de séance compris) : le fil descend au dernier message.
  // « Voir les messages précédents » ne change pas le dernier : la lecture reste où elle est.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !wide) return;
    el.scrollTop = el.scrollHeight;
  }, [lastId, wide]);
  // Téléphone : la page est la conversation. Elle s'ouvre sur les derniers messages (les onglets restent collés en haut, la barre
  // d'écriture en bas), et y reste quand un message arrive, que le texte grandit ou que le clavier s'ouvre. Remonté dans la lecture : rien ne bouge.
  useLayoutEffect(() => {
    const pane = /** @type {HTMLElement|null} */ (rootRef.current && scrollerOf(rootRef.current)), screen = pane && pane.closest(".screen");
    if (!pane || !screen || screen.clientWidth >= 900) return undefined;
    pane.scrollTop = pane.scrollHeight;
    return holdLast(pane);
  }, [wide]);
  // « Écrire à … », un nouveau message : la fin de la conversation, sans perdre ce qu'on relisait plus haut.
  useLayoutEffect(() => {
    const pane = /** @type {HTMLElement|null} */ (rootRef.current && scrollerOf(rootRef.current)), screen = pane && pane.closest(".screen");
    if (focusKey && pane && screen && screen.clientWidth < 900) pane.scrollTop = pane.scrollHeight;
  }, [focusKey]);
  useEffect(() => (listRef.current && wide ? holdLast(listRef.current) : undefined), [wide, !lastId]); // fil encore vide : à refaire au premier message
  return html`<div class="stack ca-fil" style="--gap:14px" ref=${rootRef}>
    <div class=${`ca-thread-box${wide ? " wide" : ""}`} ref=${listRef} role=${wide ? "region" : undefined} tabindex=${wide ? "0" : undefined}
        aria-label=${wide ? `Messages avec ${first}` : undefined}>
      <${ThreadList} w=${w} client=${client} now=${now} onUnsend=${(/** @type {Message} */ m) => { haptic("tap"); setUnsend(m); }} />
    </div>
    ${away && html`<${AwayBox} w=${w} client=${client} first=${first} text=${(mine && mine.text) || ""} />`}
    ${wide ? html`<div class="card pad ca-composer" ref=${boxRef} key="carte">
      ${pending && html`<p class="xs muted ca-mb8"><${Icon} name="clock" class="ca-inline" />${first} attend ta réponse : un modèle est prêt.</p>`}
      ${!r.recording && day.body}
      ${r.body}
      ${r.footer}
    </div>` : html`${!r.recording && day.body && html`<div class=${day.bare ? "ca-dock-ask" : "card pad flat ca-dock-ask"}>${day.body}</div>`}
      <div class="ca-composer ca-dock" ref=${boxRef} key="barre">${r.dock}</div>`}
    ${day.sheet}${pick.sheet}
    <${UnsendSheet} w=${w} client=${client} m=${unsend} onClose=${() => setUnsend(null)} onWrite=${r.put} />
  </div>`;
}
