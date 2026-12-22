// @ts-check
/* Fiche élève : le fil (messages, notes vocales, photos, réactions, événements de l'app) et la réponse du coach
   (texte, copilote, note vocale). */
import { html, useState, useEffect, useLayoutEffect, useMemo, useRef } from "../../lib/html.js";
import { store, getBlob } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import { fmtTime, fmtDayRel, fmtClock, dayKey } from "../../lib/dates.js";
import { urlFor, release } from "../../lib/audio.js";
import { sendMessage, resolveCard, tzOf, todayOf, studentAway, coachEvent } from "../../engine/index.js";
import { AiBadge, Empty } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { VoicePlayer } from "./client-voice.js";
import { useReply, undoSend } from "./queue-reply.js";
import { useAskedDay } from "./reply-move.js";
import { groupBy, openQuestion } from "./queue-logic.js";
import { useWide } from "./queue-data.js";
import { AwayBox, keptHere } from "./away.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Message} Message */

const REF_ICON = { seance: "dumbbell", serie: "layers", bilan: "clipboard-list", alerte: "shield-alert" };

/**
 * Photo du fil, lue depuis l'appareil (libérée au démontage). Absente : un cadre sobre, sans casser l'écran.
 * @param {{ blobId?: string, alt: string }} props
 */
function PhotoThumb({ blobId, alt }) {
  const [url, setUrl] = useState(/** @type {string|null} */ (null));
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let alive = true;
    /** @type {string|null} */
    let u = null;
    if (!blobId) { setMissing(true); return undefined; }
    getBlob(blobId).then(b => {
      if (!alive) return;
      if (!b) { setMissing(true); return; }
      u = urlFor(b); setUrl(u);
    }).catch(() => { if (alive) setMissing(true); });
    return () => { alive = false; release(u); };
  }, [blobId]);
  if (url) return html`<img class="ca-photo" src=${url} alt=${alt} />`;
  return html`<span class="ca-photo ph" role="img" aria-label=${alt}><${Icon} name="image" />${missing ? html`<span class="xs">Photo absente de cet appareil</span>` : null}</span>`;
}

/**
 * Liste des messages d'un élève, regroupés par jour (les plus récents en bas).
 * @param {{ w: World, client: Client, now: number, limit?: number }} props
 */
export function ThreadList({ w, client, now, limit = 14 }) {
  const [n, setN] = useState(limit);
  const tz = tzOf(client);
  const today = todayOf(client, now);
  const all = useMemo(() => (w.messages || []).filter(m => m && m.clientId === client.id && m.at <= now).sort((a, b) => a.at - b.at), [w.messages, client.id, now]);
  const shown = all.slice(-n);
  const groups = groupBy(shown, m => dayKey(m.at, tz));
  const first = client.firstName || "Élève";
  if (!all.length) return html`<${Empty} icon="message-circle" title="Aucun message pour l'instant" text=${studentAway(w, client) ? "Ce que vous vous écrivez par WhatsApp ou SMS n'apparaît pas ici." : `Écris le premier mot à ${first} : ton message s'affichera dans son app.`} />`;
  return html`<div class="ca-thread">
    ${all.length > shown.length && html`<button type="button" class="btn ghost ca-tap ca-older" onClick=${() => setN(x => x + 30)}>Voir les messages précédents</button>`}
    ${groups.map(g => html`<div key=${g.key} class="ca-tday">
      <div class="ca-tsep"><span>${cap(fmtDayRel(g.key, today))}</span></div>
      ${g.items.map(m => html`<${Bubble} key=${m.id} m=${m} text=${coachEvent(client, m)} tz=${tz} first=${first} />`)}
    </div>`)}
  </div>`;
}

/** @param {string} s */
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Une bulle du fil. `text` : ce que le coach peut en lire (`coachEvent`). @param {{ m: Message, text: string, tz: string, first: string }} props */
function Bubble({ m, text, tz, first }) {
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
  return html`<div class=${`ca-msg ${mine ? "mine" : "theirs"}`}>
    <div class="ca-bubble">
      ${ref && html`<span class="ca-ref"><${Icon} name=${refIcon} /><span class="clamp2">À propos de : ${ref.label}</span></span>`}
      ${m.toCoach && html`<span class="ca-ref"><${Icon} name="bot" /><span>Transmis par l'assistant</span></span>`}
      ${m.kind === "vocal" && html`<${VoicePlayer} blobId=${m.blobId} sec=${m.sec} tone=${mine ? "mine" : "theirs"} />`}
      ${m.kind === "photo" && html`<${PhotoThumb} blobId=${m.blobId} alt=${mine ? "Photo envoyée" : `Photo envoyée par ${first}`} />`}
      ${m.text && html`<p class="pre wrap-any">${m.text}</p>`}
    </div>
    <div class="ca-meta">
      ${mine && m.broadcast && html`<span class="ca-bcast"><${Icon} name="users" />Message à plusieurs</span>`}
      ${mine && m.ai && html`<${AiBadge} label="Copilote" />`}
      <span class="tnum">${time}</span>
      ${mine && m.seenAt ? html`<span class="ca-seen"><${Icon} name="check" />Vu</span>` : null}
    </div>
  </div>`;
}

/**
 * Fil + réponse. S'il y a une question en attente, la réponse part avec le modèle préparé et règle la carte.
 * @param {{ w: World, client: Client, now: number, focusKey?: number }} props
 */
export function ThreadSection({ w, client, now, focusKey = 0 }) {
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
    for (const m of w.messages || []) if (m && m.clientId === client.id && m.at <= now && (!last || m.at >= last.at)) last = m;
    return last ? last.id : "";
  }, [w.messages, client.id, now]);
  // App sur un autre téléphone (V1) : rien ne part d'ici ; le dernier message écrit se transmet par WhatsApp ou SMS.
  const away = studentAway(w, client);
  const mine = useMemo(() => (away ? (w.messages || []).filter(m => m && m.clientId === client.id && m.from === "coach" && m.kind === "texte" && m.text && m.at <= now).pop() : null), [away, w.messages, client.id, now]);
  const r = useReply({
    w, clientId: client.id, now, intent: "repondre", draft: day.draft, card: pending, follow: !!day.key, ctxKey: day.key, label: `Message à ${first}`,
    placeholder: `Écris à ${first}…`, rows: 3, sendLabel: "Envoyer",
    onSend: p => {
      const t = Date.now();
      const token = store.update(`Message à ${first}`, x => {
        if (pending) { const n = resolveCard(x, pending.id, "repondre", t, p); if (n !== x) return n; }
        const args = p.blobId ? { clientId: client.id, from: "coach", kind: "vocal", blobId: p.blobId, sec: p.sec } : { clientId: client.id, from: "coach", kind: "texte", text: p.text, ai: p.ai === true };
        return sendMessage(x, args, t);
      });
      if (!token) { toast("Rien n'a été envoyé.", { tone: "danger" }); return false; }
      haptic("success");
      toast(away ? keptHere(first, !!p.blobId) : p.blobId ? `Note vocale de ${fmtClock(p.sec || 0)} envoyée.` : `Message envoyé à ${first}.`, { tone: "ok", undo: () => undoSend(w, token, client.id, p) });
      return true;
    },
  });
  // « Écrire à … », ou la fiche ouverte sur le fil : la réponse au centre, prête à écrire. Un instant après l'affichage :
  // sur grand écran, le fil devient une colonne bornée juste après le premier rendu, et la place calculée avant serait fausse.
  useEffect(() => {
    if (!focusKey) return undefined;
    const go = setTimeout(() => scrollInto(boxRef.current, "center"), 120);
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
  // Téléphone : l'onglet Fil s'ouvre aussi sur les derniers messages, juste au-dessus de la réponse (les onglets
  // restent collés en haut). « Écrire à … » (focusKey) centre déjà la réponse : rien à faire de plus.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const screen = box && box.closest(".screen");
    if (!box || !screen || screen.clientWidth >= 900 || focusKey) return;
    scrollInto(box, "end", false);
  }, []);
  return html`<div class="stack" style="--gap:14px" ref=${rootRef}>
    <div class=${`ca-thread-box${wide ? " wide" : ""}`} ref=${listRef} role=${wide ? "region" : undefined} tabindex=${wide ? "0" : undefined}
        aria-label=${wide ? `Messages avec ${first}` : undefined}>
      <${ThreadList} w=${w} client=${client} now=${now} />
    </div>
    ${away && html`<${AwayBox} w=${w} client=${client} first=${first} text=${(mine && mine.text) || ""} />`}
    <div class="card pad ca-composer" ref=${boxRef}>
      ${pending && html`<p class="xs muted ca-mb8"><${Icon} name="clock" class="ca-inline" />${first} attend ta réponse : un modèle est prêt.</p>`}
      ${!r.recording && day.body}
      ${r.body}
      ${r.footer}
    </div>
    ${day.sheet}
  </div>`;
}
