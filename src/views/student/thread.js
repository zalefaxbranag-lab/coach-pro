// @ts-check
/**
 * Fil avec le coach (démo) : aussi naturel qu'une messagerie, mais relié à la séance, au bilan et aux douleurs.
 * Bulles coach (gauche) / élève (droite) regroupées, séparateurs de jour, événements de l'app en petites lignes,
 * notes vocales, photos, réactions, « Vu ». Composer dans la colonne de l'écran (au-dessus des onglets).
 * Défilement : arrive en bas (ou sur « Nouveaux messages »), reste en bas si on y est quand un message arrive en
 * direct, sinon pastille « Nouveau message ». En solo (pas de coach) : l'assistant.
 */
import { html, useState, useEffect, useMemo, useRef, useLayoutEffect } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { calendarKey, fmtTime, addDays } from "../../lib/dates.js";
import { plural } from "../../lib/format.js";
import { Avatar, AiBadge, Empty, Button, Notice } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { threadOf, buildRows, reactionsByTarget, firstUnread, REACTIONS, frSpace, plainEvent, groupLabel } from "./thread-model.js";
import { VoicePlayer, PhotoThumb } from "./thread-voice.js";
import { Composer, seanceDe } from "./thread-composer.js";
import { coachUnreached, notReceivedLine, sentLabel, reachText, stillHere } from "./coach-reach.js";
import { useSync } from "../../sync/state.js";
import { ReachSheet } from "./reach-sheet.js";
import { EraseSheet } from "./thread-erase.js";
import { CallIcon } from "../shared/call.js";

/** @typedef {import("../../lib/types.js").Message} Message */
/** @typedef {import("./thread-model.js").Row} Row */
/** @typedef {import("./thread-model.js").ReactionPill} ReactionPill */

const PAGE = 60;
/** Durée pendant laquelle un envoi peut être annulé depuis sa bulle. */
const UNDO_MS = 8000;
/** Icône d'une référence (séance, alerte, bilan, série). @param {any} ref */
const refIcon = ref => (ref && { seance: "circle-check", alerte: "shield-alert", bilan: "clipboard-list", serie: "dumbbell" }[String(ref.type)]) || "info";
const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** @param {{ base: string, mode?: 'demo'|'suivi'|'solo' }} props */
export function ThreadView({ base, mode = "demo" }) {
  const w = useWorld();
  const nav = useNav();
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const coach = w.coach;
  if (!me || !coach || mode === "solo") return html`<${ToAssistant} to=${`${base}/assistant`} />`;
  return html`<${Thread} base=${base} me=${me} coach=${coach} prefill=${nav.params.texte || ""} />`;
}

/** Solo ou pas de coach : l'assistant tient le fil. @param {{ to: string }} p */
function ToAssistant({ to }) {
  const nav = useNav();
  useEffect(() => { nav.go(to, { replace: true }); }, [to]);
  return html`<div class="scroll"><div class="page top-safe"><${Empty} icon="sparkles" title="Ton assistant" text="Ouverture…" /></div></div>`;
}

/**
 * @param {{ base: string, me: import("../../lib/types.js").Client, coach: import("../../lib/types.js").Coach, prefill: string }} p
 */
function Thread({ base, me, coach, prefill }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const now = useNow(30000);
  useSync(); // « En attente du réseau », « L'alerte partira… » : la vérité à l'instant
  const tz = E.tzOf(me);
  const todayCal = calendarKey(now, tz);
  const today = E.todayOf(me, now);
  const list = useMemo(() => threadOf(w.messages, me.id), [w.messages, me.id]);
  const [unreadFrom] = useState(() => firstUnread(list, Date.now()));
  const [limit, setLimit] = useState(PAGE);
  const { rows, hidden, lastMine } = useMemo(() => buildRows(list, { tz, today: todayCal, unreadFrom, limit }), [list, tz, todayCal, unreadFrom, limit]);
  const reactions = useMemo(() => reactionsByTarget(list), [list]);
  const days = E.daysOf(w, me.id);
  /** Séances (journal) par id, pour « À propos de : séance de jeudi ». */
  const logs = useMemo(() => {
    /** @type {Map<string, {date: string, name: string}>} */
    const out = new Map();
    for (const [date, d] of Object.entries(days || {})) for (const l of (d && Array.isArray(d.sessions) ? d.sessions : [])) if (l && l.id) out.set(l.id, { date, name: l.name });
    return out;
  }, [days]);
  /** Séances récentes (14 jours) à rattacher. */
  const recent = useMemo(() => E.sessionList(days || {}, 30)
    .filter(s => s.log && s.log.status === "faite" && s.date >= addDays(today, -14))
    .slice(0, 8)
    .map(s => ({ id: s.log.id, date: s.date, name: s.name, sets: s.sets, warm: s.warm, express: !!s.log.express })), [days, today]);

  const [picker, setPicker] = useState(/** @type {string|null} */ (null));
  const [viewer, setViewer] = useState(/** @type {{ url: string, m: Message }|null} */ (null));
  const [fresh, setFresh] = useState(0);
  /** Dernier envoi, annulable quelques secondes depuis sa bulle (« Envoyé · Annuler ») : pas de toast sur le composer. */
  const [undo, setUndo] = useState(/** @type {{ id: string, token: any, text: string, ref: any }|null} */ (null));
  const [draftBack, setDraftBack] = useState(/** @type {{ text: string, ref: any, n: number }|null} */ (null));
  /** Téléphone d'un élève invité : message prêt à envoyer soi-même au coach (SMS, WhatsApp), feuille ouverte. */
  const [reach, setReach] = useState(/** @type {string|null} */ (null));
  /** Message à effacer (feuille ouverte), et le dernier parti de ce téléphone : sa carte de santé s'en va avec lui. */
  const [erase, setErase] = useState(/** @type {Message|null} */ (null));
  const [gone, setGone] = useState(/** @type {string|null} */ (null));
  const mine = useRef(/** @type {Map<string, any>} */ (new Map()));
  const scroller = useRef(/** @type {HTMLDivElement|null} */ (null));
  const atBottom = useRef(true);
  const lastId = useRef(list.length ? list[list.length - 1].id : null);
  const restore = useRef(/** @type {number|null} */ (null));

  // Lus : à l'ouverture et quand un message du coach arrive pendant que l'écran est ouvert.
  const seenBy = Math.max(now, Date.now());
  const unseen = list.filter(m => m.from === "coach" && !m.seenAt && m.at <= seenBy).map(m => m.id).join(",");
  useEffect(() => {
    if (!unseen) return;
    const t = Date.now();
    store.update("Messages lus", x => E.markSeen(x, { clientId: me.id, by: "eleve" }, t), { undoable: false });
  }, [unseen, me.id]);

  /** @param {boolean} smooth */
  const toBottom = smooth => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduced() ? "smooth" : "auto" });
    atBottom.current = true;
    setFresh(0);
  };
  // Ouverture : en bas, ou sur la ligne « Nouveaux messages » si elle serait hors de vue.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const mark = /** @type {HTMLElement|null} */ (el.querySelector(".sb-unread"));
    const top = mark ? mark.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 12 : Infinity;
    el.scrollTop = Math.min(top, el.scrollHeight);
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, []);
  // Nouveau message : on suit si on était en bas (ou si c'est le mien), sinon pastille.
  useLayoutEffect(() => {
    const last = list[list.length - 1];
    if (!last || last.id === lastId.current) return;
    const idx = list.findIndex(m => m.id === lastId.current);
    const added = idx >= 0 ? list.slice(idx + 1) : [last];
    lastId.current = last.id;
    if (added.some(m => m.from === "eleve" && m.kind !== "reaction") || atBottom.current) { toBottom(true); return; }
    const n = added.filter(m => m.from !== "eleve" && m.kind !== "reaction").length;
    if (n) setFresh(f => f + n);
  }, [list]);
  // Le composer grandit (texte sur plusieurs lignes, séance rattachée) ou le clavier s'ouvre : on reste collé en bas.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    let h = el.clientHeight;
    if (atBottom.current) el.scrollTop = el.scrollHeight; // le composer a pu grandir avant (texte repris)
    const ro = new ResizeObserver(() => {
      if (el.clientHeight !== h && atBottom.current) el.scrollTop = el.scrollHeight;
      h = el.clientHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Messages précédents : la lecture ne saute pas.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || restore.current === null) return;
    el.scrollTop = el.scrollHeight - restore.current;
    restore.current = null;
  }, [limit]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (atBottom.current && fresh) setFresh(0);
  };
  const older = () => {
    const el = scroller.current;
    if (el) restore.current = el.scrollHeight - el.scrollTop;
    setLimit(l => l + PAGE);
  };

  // Fermer le sélecteur de réaction : Échap ou toucher ailleurs.
  useEffect(() => {
    if (!picker) return undefined;
    /** @param {KeyboardEvent} e */
    const onKey = e => { if (e.key === "Escape") setPicker(null); };
    /** @param {Event} e */
    const onDown = e => { const t = /** @type {HTMLElement|null} */ (e.target); if (!t || !t.closest || !t.closest(".sb-row.picking")) setPicker(null); };
    addEventListener("keydown", onKey);
    addEventListener("pointerdown", onDown, true);
    return () => { removeEventListener("keydown", onKey); removeEventListener("pointerdown", onDown, true); };
  }, [picker]);

  useEffect(() => {
    if (!undo) return undefined;
    const t = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [undo]);
  /** @param {{ token: any, text: string, ref: any, undoable?: boolean }} sent */
  const onSent = sent => {
    // Message qui a levé une alerte (signe grave écrit) : parti avec l'alerte, rien à annuler.
    if (sent.undoable === false) { setUndo(null); requestAnimationFrame(() => toBottom(true)); return; }
    const msgs = sent.token && Array.isArray(sent.token.messages) ? sent.token.messages : [];
    let id = null;
    for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].clientId === me.id && msgs[i].from === "eleve") { id = msgs[i].id; break; }
    setUndo(id ? { id, token: sent.token, text: sent.text, ref: sent.ref } : null);
    requestAnimationFrame(() => toBottom(true));
  };
  const cancelSend = () => {
    const u = undo;
    setUndo(null);
    if (!u) return;
    if (!store.revert(u.token)) { toast("Impossible d'annuler : le message est déjà parti.", { tone: "danger" }); return; }
    haptic("tick");
    // Le texte revient dans la zone (avec sa séance) : c'est le retour visible, sans toast sur le composer.
    if (u.text) setDraftBack(r => ({ text: u.text, ref: u.ref, n: (r ? r.n : 0) + 1 }));
    else toast("Envoi annulé.", { duration: 2500 });
  };

  /** @param {Message} m @param {string} emoji */
  const react = (m, emoji) => {
    setPicker(null);
    const key = `${m.id}|${emoji}`;
    const pill = (reactions.get(m.id) || []).find(p => p.emoji === emoji && p.mine);
    if (pill) {
      // Toucher sa pastille la retire (même après un rechargement) ; la reposer se fait depuis le choix des réactions.
      const t = Date.now();
      const token = store.update("Réaction retirée", x => E.unreact(x, { clientId: me.id, messageId: m.id, emoji, from: "eleve" }, t));
      if (!token) { toast("Réaction impossible à retirer.", { tone: "danger" }); return; }
      mine.current.delete(key);
      haptic("tick");
      return;
    }
    const t = Date.now();
    const token = store.update("Réaction envoyée", x => E.react(x, { clientId: me.id, from: "eleve", emoji, messageId: m.id }, t));
    if (!token) { toast("Réaction impossible.", { tone: "danger" }); return; }
    // Retour : la pastille apparaît sous la bulle ; la toucher la retire (annulation sur place, rien ne masque le composer).
    mine.current.set(key, token);
    haptic("success");
  };

  /** Libellé « À propos de : … » d'une référence. @param {any} ref */
  const about = ref => {
    if (!ref) return "";
    if (ref.type === "seance") {
      const l = logs.get(ref.id);
      return l ? `${seanceDe(l.date, today)} · ${l.name}` : ref.label || "une séance";
    }
    const lbl = String(ref.label || "").trim();
    return lbl ? lbl[0].toLowerCase() + lbl.slice(1) : "";
  };

  const coachName = coach.firstName;
  /** Téléphone d'un élève invité (EQ-15) : rien ne part d'ici ; le fil le dit avant qu'on écrive, et après (« Gardé sur ce téléphone »). */
  const unreached = coachUnreached(w);
  /** « Envoyé » quand il est vraiment parti ; sinon, qu'il attend le réseau. */
  const sentTxt = sentLabel(w, lastMine || undefined);
  /** Délai de réponse annoncé par le coach (« sous 24 h en semaine ») : dit discrètement sous son nom, et sous le bilan. */
  const delay = E.replyWords(coach);
  /** Envoi groupé (K3) : dit en tête de la bulle. */
  const group = groupLabel(coach);
  /** Dernier message du coach : son bouton « Réagir » reste visible (sur mobile, toucher une bulle ouvre aussi le choix). */
  const lastCoach = useMemo(() => {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].from === "coach" && list[i].kind !== "reaction" && list[i].kind !== "evenement") return list[i].id;
    return null;
  }, [list]);

  return html`<div class="sb-thread">
    <header class="sb-chat-head">
      <div class="sb-chat-in">
        <${Avatar} person=${coach} size="m" />
        <div class="grow sb-chat-id">
          <h1 class="sb-chat-name clamp1">${`${coach.firstName} ${coach.lastName || ""}`.trim()}</h1>
          <div class="sb-chat-sub clamp2">${unreached
            ? html`<${Icon} name="smartphone" /><span>Démo · rien ne part d'ici</span>`
            : delay ? html`<${Icon} name="clock" /><span>Répond ${delay}</span>` : `Ton coach${coach.proCard ? ` · ${coach.proCard}` : ""}`}</div>
        </div>
        <${CallIcon} person=${coach} name=${coachName} />
      </div>
      <button type="button" class="sb-assist" onClick=${() => nav.go(`${base}/assistant`)}>
        <${Icon} name="sparkles" /><span class="grow clamp1"><b>L'assistant ${E.deNom(coachName)}</b> répond tout de suite</span><${Icon} name="chevron-right" class="sb-chev" />
      </button>
    </header>

    <div class="sb-msgs-wrap">
      <div class="scroll sb-scroll" ref=${scroller} onScroll=${onScroll}>
        <div class="sb-list">
          ${unreached && html`<div class="sb-reach stack" style="--gap:8px"><${Notice} tone="warn" icon="smartphone">${notReceivedLine(w, coachName)}<//>
            <${Button} kind="secondary" icon="send" onClick=${() => { haptic("tap"); setReach(reachText(coachName, me.firstName)); }}>${`Écrire à ${coachName} (SMS, WhatsApp)`}<//></div>`}
          ${hidden > 0 && html`<div class="sb-older"><${Button} kind="ghost" icon="chevron-up" onClick=${older}>Messages précédents<//></div>`}
          <div class="spacer"></div>
          ${list.length === 0 && html`<${Empty} icon="message-circle" title=${`Écris à ${coachName}`}
            text="Une question, une victoire, une gêne : c'est ici." />`}
          <div class="sb-rows" role="log" aria-label=${`Conversation avec ${coachName}`} aria-live="polite" aria-relevant="additions">
            ${rows.map(r => html`<${RowView} key=${r.key} r=${r} waits=${r.t === "event" && stillHere(w, r.m.at)} tz=${tz} coachName=${coachName} group=${group}
              reactions=${r.t === "msg" ? reactions.get(r.m.id) : undefined} picking=${r.t === "msg" && picker === r.m.id}
              lastMine=${lastMine} lastMsg=${lastCoach} about=${about} undoId=${undo ? undo.id : null} onUndo=${cancelSend} sentTxt=${sentTxt}
              onForward=${unreached ? (/** @type {Message} */ m) => { haptic("tap"); setReach(reachText(coachName, me.firstName, m.text || "")); } : null}
              onPick=${(/** @type {string|null} */ id) => setPicker(id)} onReact=${react} onErase=${(/** @type {Message} */ m) => { haptic("tap"); setPicker(null); setErase(m); }}
              onOpenPhoto=${(/** @type {string} */ url, /** @type {Message} */ m) => setViewer({ url, m })} />`)}
          </div>
        </div>
      </div>
      ${fresh > 0 && html`<button type="button" class="sb-fresh" onClick=${() => toBottom(true)}>
        <span>${fresh > 1 ? `${plural(fresh, "nouveau message", "nouveaux messages")}` : "Nouveau message"}</span><${Icon} name="chevron-down" />
      </button>`}
    </div>

    <${Composer} base=${base} clientId=${me.id} coachName=${coachName} today=${today} sessions=${recent} prefill=${prefill}
      onSent=${onSent} restore=${draftBack} gone=${gone} delay=${unreached ? "" : delay} unreached=${unreached}
      onAsk=${E.rulesOf(w).assistant === "saisies" ? null : (/** @type {string} */ q) => nav.go(`${base}/assistant?q=${encodeURIComponent(q)}`)} />

    <${ReachSheet} open=${reach !== null} coach=${coachName} text=${reach || ""} onClose=${() => setReach(null)} />
    <${EraseSheet} w=${w} m=${erase} coachName=${coachName} onClose=${() => setErase(null)} onGone=${(/** @type {string} */ id) => { setGone(id); setViewer(null); setUndo(u => (u && u.id === id ? null : u)); }} />

    <${Sheet} open=${!!viewer} onClose=${() => setViewer(null)} size="full"
      title=${viewer ? `Photo ${viewer.m.from === "coach" ? E.deNom(coachName) : "envoyée"} · ${fmtTime(viewer.m.at, tz)}` : "Photo"}
      footer=${viewer && html`<${Button} kind="ghost" icon="trash-2" onClick=${() => { const m = viewer.m; setViewer(null); setErase(m); }}>Effacer cette photo<//>`}>
      ${viewer && html`<div class="sb-viewer">
        <img src=${viewer.url} alt=${viewer.m.text ? viewer.m.text : "Photo"} />
        ${viewer.m.text && html`<p class="pre sub">${frSpace(viewer.m.text)}</p>`}
      </div>`}
    <//>
  </div>`;
}

/**
 * Ta séance faite : son nom suffit ici, ses chiffres sont dans Séances › Historique. Tout autre événement (une douleur, une alerte)
 * reste entier. Sans réseau, une alerte n'est pas encore partie (EL1-03) : `waits`. @param {Message} m @param {boolean} [waits]
 */
const eventText = (m, waits) => { const said = plainEvent(m.text), t = waits ? said.replace(/Alerte transmise à [^.]+\./, "L'alerte partira dès que tu as du réseau.") : said, r = /** @type {any} */ (m.ref); return r && r.type === "seance" ? t.replace(/^(Séance faite\s?: [^,]+), .*$/s, "$1") : t; };

/**
 * Une ligne du fil.
 * @param {{ r: Row, tz: string, coachName: string, group: string, reactions?: ReactionPill[], picking: boolean,
 *   lastMine: string|null, lastMsg: string|null, about: (ref: any) => string, onPick: (id: string|null) => void,
 *   onReact: (m: Message, emoji: string) => void, onOpenPhoto: (url: string, m: Message) => void, onErase: (m: Message) => void,
 *   waits?: boolean, undoId: string|null, onUndo: () => void, sentTxt?: string, onForward?: ((m: Message) => void)|null }} p
 */
function RowView({ r, waits = false, tz, coachName, group, reactions, picking, lastMine, lastMsg, about, onPick, onReact, onOpenPhoto, onErase, undoId, onUndo, sentTxt = "Envoyé", onForward = null }) {
  if (r.t === "day") return html`<div class="sb-day" role="separator"><span>${r.label}</span></div>`;
  if (r.t === "unread") return html`<div class="sb-unread" role="separator"><span>Nouveaux messages</span></div>`;
  if (r.t === "event") {
    const m = r.m;
    const ref = /** @type {any} */ (m.ref);
    const icon = refIcon(ref);
    return html`<div class=${`sb-event${ref && ref.type === "alerte" ? " warn" : ref && ref.type === "seance" ? " ok" : ""}`}>
      <span class="sb-event-ico" aria-hidden="true"><${Icon} name=${icon} /></span>
      <span class="sb-event-t wrap-any">${frSpace(eventText(m, waits))}<span class="sb-event-time"> · ${fmtTime(m.at, tz)}</span></span>
      ${m.ai && html`<${AiBadge} />`}
    </div>`;
  }
  if (r.t === "react") {
    const m = r.m;
    const who = m.from === "coach" ? coachName : m.from === "eleve" ? "Tu" : "";
    const ref = /** @type {any} */ (m.ref);
    const what = ref ? about(ref) : "";
    const tail = !what ? "" : ref.type === "seance" ? ` à ta ${what}` : ` (${what})`;
    return html`<div class="sb-event">
      <span class="sb-event-t">${who} ${m.from === "eleve" ? "as réagi" : "a réagi"} <span class="sb-emoji">${m.text}</span>${tail}<span class="sb-event-time"> · ${fmtTime(m.at, tz)}</span></span>
    </div>`;
  }
  const m = r.m;
  const mine = r.mine;
  const ref = /** @type {any} */ (m.ref);
  const pills = reactions || [];
  /** @param {MouseEvent} e */
  const onBubble = e => {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t && t.closest && t.closest("button, a, [role=slider], audio")) return;
    onPick(picking ? null : m.id);
  };
  /** @param {MouseEvent} e */
  const onMenu = e => { if (mine) return; e.preventDefault(); onPick(m.id); };
  const who = mine ? "toi" : coachName;
  const status = mine && m.id === lastMine ? (m.seenAt ? `Vu · ${fmtTime(m.seenAt, tz)}` : sentTxt) : "";
  return html`<div class=${`sb-row ${mine ? "mine" : "theirs"}${r.first ? " first" : ""}${r.last ? " last" : ""}${picking ? " picking" : ""}`}>
    ${mine && html`<button type="button" class=${`sb-react-btn${m.id === lastMine && !m.seenAt ? " show" : ""}`} onClick=${() => onErase(m)} aria-label="Effacer ce message"><${Icon} name="trash-2" /></button>`}
    <div class="sb-col">
      <div class=${`sb-bubble k-${m.kind}`} onClick=${onBubble} onContextMenu=${onMenu}>
        ${!mine && m.broadcast === true && html`<div class="sb-about sb-group"><${Icon} name="users" /><span>${group}</span></div>`}
        ${ref && html`<div class="sb-about"><${Icon} name=${refIcon(ref)} /><span>À propos de : ${about(ref)}</span></div>`}
        ${m.kind === "vocal" && html`<${VoicePlayer} blobId=${m.blobId} sec=${m.sec} mine=${mine} who=${who} />`}
        ${m.kind === "photo" && html`<${PhotoThumb} blobId=${m.blobId} alt=${mine ? "Ta photo" : `Photo ${E.deNom(coachName)}`} onOpen=${(/** @type {string} */ url) => onOpenPhoto(url, m)} />`}
        ${m.text && html`<div class="sb-text pre">${frSpace(m.text)}</div>`}
      </div>
      ${picking && !mine && html`<div class="sb-picker" role="group" aria-label="Réagir">
        ${REACTIONS.map(em => html`<button type="button" key=${em} onClick=${() => onReact(m, em)} aria-label=${`Réagir ${em}`}
          aria-pressed=${String(pills.some(p => p.emoji === em && p.mine))}>${em}</button>`)}
        <button type="button" class="sb-picker-del" onClick=${() => onErase(m)} aria-label="Effacer ce message"><${Icon} name="trash-2" /></button>
      </div>`}
      ${pills.length > 0 && html`<div class="sb-pills">
        ${pills.map(p => (p.mine
          ? html`<button type="button" key=${p.emoji} class="sb-pill mine" onClick=${() => onReact(m, p.emoji)}
              aria-label=${`Ta réaction ${p.emoji}${p.count > 1 ? `, ${p.count} au total` : ""} : toucher pour la retirer`}>${p.emoji}${p.count > 1 ? html`<span class="tnum">${p.count}</span>` : null}</button>`
          : html`<span key=${p.emoji} class="sb-pill" role="img" aria-label=${`Réaction ${p.coach ? E.deNom(coachName) : ""} ${p.emoji}`}>${p.emoji}${p.count > 1 ? html`<span class="tnum">${p.count}</span>` : null}</span>`))}
      </div>`}
      ${r.last && (() => {
        // L'heure et le statut d'abord, en entier ; les gestes (« Annuler », « Envoyer à … ») passent dessous quand la
        // ligne ne tient pas (iPhone SE : « Gardé sur ce téléphone » ne se coupe plus, EN-16).
        const undo = mine && m.id === undoId;
        const fwd = mine && m.id === lastMine && !!onForward && m.kind === "texte" && !!m.text;
        return html`<div class="sb-time"><span class="sb-time-t">${fmtTime(m.at, tz)}${status ? html` · <span class=${m.seenAt ? "sb-seen" : ""}>${status}</span>` : null}</span>${undo || fwd
          ? html`<span class="sb-time-acts">${undo ? html`<button type="button" class="sb-undo" onClick=${onUndo} aria-label="Annuler l'envoi">Annuler</button>` : null}${fwd
            ? html`<button type="button" class="sb-undo sb-fwd" onClick=${() => onForward(m)} aria-label=${`Envoyer ce message à ${coachName} par SMS ou WhatsApp`}>${`Envoyer à ${coachName}`}</button>` : null}</span>` : null}</div>`;
      })()}
    </div>
    ${!mine && html`<button type="button" class=${`sb-react-btn${m.id === lastMsg ? " show" : ""}`} onClick=${() => onPick(picking ? null : m.id)}
      aria-label=${`Réagir au message ${E.deNom(coachName)}`} aria-expanded=${String(picking)}><${Icon} name="smile" /></button>`}
  </div>`;
}
