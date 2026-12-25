// @ts-check
/**
 * Fil avec le coach (démo) : aussi naturel qu'une messagerie, mais relié à la séance, au bilan et aux douleurs.
 * Bulles coach (gauche) / élève (droite) regroupées, séparateurs de jour, événements de l'app en petites lignes,
 * notes vocales, photos, réactions, « Vu ». Composer dans la colonne de l'écran (au-dessus des onglets).
 * Défilement : arrive en bas (ou sur « Nouveaux messages »), reste en bas si on y est quand un message arrive en
 * direct, sinon pastille « Nouveau message ». En solo (pas de coach) : l'assistant.
 * Suivi terminé (`over`) : tout se relit, plus rien ne s'écrit ici ; le coach se joint autrement (SMS, WhatsApp, appel).
 */
import { html, useState, useEffect, useMemo, useRef, useLayoutEffect } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { calendarKey, fmtTime, addDays } from "../../lib/dates.js";
import { plural } from "../../lib/format.js";
import { phoneOf } from "../../lib/phone.js";
import { Avatar, Empty, Button, Notice, TopBar } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { linked } from "../../ui/linked.js";
import { threadOf, buildRows, reactionsByTarget, firstUnread, frSpace, groupLabel } from "./thread-model.js";
import { RowView, useAbout } from "./thread-list.js";
import { Composer } from "./thread-composer.js";
import { coachUnreached, helperOf, notReceivedLine, sentLabel, reachText, stillHere } from "./coach-reach.js";
import { useSync } from "../../sync/state.js";
import { NB } from "./settings-words.js";
import { ReachSheet } from "./reach-sheet.js";
import { EraseSheet } from "./thread-erase.js";
import { ChangesSheet, toldReceipt } from "./today-parts.js";
import { CallIcon } from "../shared/call.js";

/** @typedef {import("../../lib/types.js").Message} Message */

const PAGE = 60;
/** Durée pendant laquelle un envoi peut être annulé depuis sa bulle. */
const UNDO_MS = 8000;
const reduced = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** @param {{ base: string, mode?: 'demo'|'suivi'|'solo', over?: boolean }} props `over` : suivi terminé, le fil se relit */
export function ThreadView({ base, mode = "demo", over = false }) {
  const w = useWorld();
  const nav = useNav();
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  const coach = w.coach;
  if (!me || !coach || mode === "solo") return html`<${ToAssistant} to=${`${base}/assistant`} />`;
  return html`<${Thread} base=${base} me=${me} coach=${coach} prefill=${nav.params.texte || ""} over=${over} />`;
}

/** Solo ou pas de coach : l'assistant tient le fil. @param {{ to: string }} p */
function ToAssistant({ to }) {
  const nav = useNav();
  useEffect(() => { nav.go(to, { replace: true }); }, [to]);
  return html`<div class="scroll"><div class="page top-safe"><${Empty} icon="sparkles" title="Assistant" text="Ouverture…" /></div></div>`;
}

/**
 * @param {{ base: string, me: import("../../lib/types.js").Client, coach: import("../../lib/types.js").Coach, prefill: string, over: boolean }} p
 */
function Thread({ base, me, coach, prefill, over }) {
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
  const about = useAbout(w, me.id, today);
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
  /** Ce que le coach a changé dans le programme ce jour-là (RC1-10). */
  const [changed, setChanged] = useState(/** @type {Message|null} */ (null));
  const mine = useRef(/** @type {Map<string, any>} */ (new Map()));
  const scroller = useRef(/** @type {HTMLDivElement|null} */ (null));
  const atBottom = useRef(true);
  const lastId = useRef(list.length ? list[list.length - 1].id : null);
  const restore = useRef(/** @type {number|null} */ (null));

  // Lus : à l'ouverture et quand un message du coach arrive pendant que l'écran est ouvert.
  const unseen = list.filter(m => m.from === "coach" && !m.seenAt && E.written(m.at, now)).map(m => m.id).join(",");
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
    ${over ? html`<${TopBar} title="Messages" fallback=${base} right=${html`<${CallIcon} person=${coach} name=${coachName} />`} />` : html`<header class="sb-chat-head">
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
      ${E.rulesOf(w).assistant !== "saisies" && html`<button type="button" class="sb-assist" onClick=${() => nav.go(`${base}/assistant`)}>
        <${Icon} name="sparkles" /><span class="grow clamp1"><b>L'assistant ${helperOf(w, coachName)}</b> répond tout de suite</span><${Icon} name="chevron-right" class="sb-chev" />
      </button>`}
    </header>`}

    <div class="sb-msgs-wrap">
      <div class="scroll sb-scroll" ref=${scroller} onScroll=${onScroll}>
        <div class="sb-list">
          ${unreached && !over && html`<div class="sb-reach stack" style="--gap:8px"><${Notice} tone="warn" icon="smartphone">${notReceivedLine(w, coachName)}<//>
            <${Button} kind="secondary" icon="send" onClick=${() => { haptic("tap"); setReach(reachText(coachName, me.firstName)); }}>${`Écrire à ${coachName} (SMS, WhatsApp)`}<//></div>`}
          ${hidden > 0 && html`<div class="sb-older"><${Button} kind="ghost" icon="chevron-up" onClick=${older}>Messages précédents<//></div>`}
          <div class="spacer"></div>
          ${list.length === 0 && html`<${Empty} icon="message-circle" title=${over ? "Aucun message" : `Écris à ${coachName}`}
            text=${over ? "Vous ne vous êtes rien écrit ici." : "Une question, une victoire, une gêne : c'est ici."} />`}
          <div class="sb-rows" role="log" aria-label=${`Conversation avec ${coachName}`} aria-live="polite" aria-relevant="additions">
            ${rows.map(r => html`<${RowView} key=${r.key} r=${r} waits=${r.t === "event" && stillHere(w, r.m.at)} first=${me.firstName} tz=${tz} coachName=${coachName} group=${group}
              reactions=${r.t === "msg" ? reactions.get(r.m.id) : undefined} picking=${r.t === "msg" && picker === r.m.id}
              lastMine=${lastMine} lastMsg=${lastCoach} about=${about} undoId=${undo ? undo.id : null} onUndo=${cancelSend} sentTxt=${sentTxt}
              onForward=${unreached && !over ? (/** @type {Message} */ m) => { haptic("tap"); setReach(reachText(coachName, me.firstName, m.text || "")); } : null}
              onPick=${over ? null : (/** @type {string|null} */ id) => setPicker(id)} onReact=${react} onChange=${over ? null : (/** @type {Message} */ m) => { haptic("tap"); setChanged(m); }} onErase=${(/** @type {Message} */ m) => { haptic("tap"); setPicker(null); setErase(m); }}
              onOpenPhoto=${(/** @type {string} */ url, /** @type {Message} */ m) => setViewer({ url, m })} />`)}
          </div>
        </div>
      </div>
      ${fresh > 0 && html`<button type="button" class="sb-fresh" onClick=${() => toBottom(true)}>
        <span>${fresh > 1 ? `${plural(fresh, "nouveau message", "nouveaux messages")}` : "Nouveau message"}</span><${Icon} name="chevron-down" />
      </button>`}
    </div>

    ${over ? html`<div class="sc-over"><div class="sc-over-in">
      <p class="small sub">Suivi terminé : ici, tu peux tout relire.</p>
      <${Button} kind="secondary" block icon="send" onClick=${() => { haptic("tap"); setReach(reachText(coachName, me.firstName)); }}>${`Écrire à ${coachName}`}<//>
    </div></div>` : html`<${Composer} base=${base} clientId=${me.id} coachName=${coachName} today=${today} sessions=${recent} prefill=${prefill}
      onSent=${onSent} restore=${draftBack} gone=${gone} delay=${unreached ? "" : delay} unreached=${unreached}
      onAsk=${E.rulesOf(w).assistant === "saisies" ? null : (/** @type {string} */ q) => nav.go(`${base}/assistant?q=${encodeURIComponent(q)}`)} />`}

    ${changed && html`<${ChangesSheet} me=${me} w=${w} now=${now} list=${[toldReceipt(changed)]} onClose=${() => setChanged(null)} />`}
    <${ReachSheet} open=${reach !== null} coach=${coachName} text=${reach || ""} onClose=${() => setReach(null)} title=${over ? `Écrire à ${coachName}` : undefined} 
      lead=${over ? `Finis ton message, puis envoie-le par SMS ou WhatsApp${phoneOf(coach) ? "" : `${NB}: tu choisis ${coachName} dans tes contacts`}.` : undefined} />
    <${EraseSheet} w=${w} m=${erase} coachName=${coachName} onClose=${() => setErase(null)} onGone=${(/** @type {string} */ id) => { setGone(id); setViewer(null); setUndo(u => (u && u.id === id ? null : u)); }} />

    <${Sheet} open=${!!viewer} onClose=${() => setViewer(null)} size="full"
      title=${viewer ? `Photo ${viewer.m.from === "coach" ? E.deNom(coachName) : "envoyée"} · ${fmtTime(viewer.m.at, tz)}` : "Photo"}
      footer=${viewer && !over && html`<${Button} kind="ghost" icon="trash-2" onClick=${() => { const m = viewer.m; setViewer(null); setErase(m); }}>Effacer cette photo<//>`}>
      ${viewer && html`<div class="sb-viewer">
        <img src=${viewer.url} alt=${viewer.m.text ? viewer.m.text : "Photo"} />
        ${viewer.m.text && html`<p class="pre sub">${linked(viewer.m.text, frSpace)}</p>`}
      </div>`}
    <//>
  </div>`;
}
