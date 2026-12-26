// @ts-check
/**
 * Les lignes du fil : bulles, annonces de l'app, réactions. Le fil les affiche avec leurs gestes (thread.js) ; un suivi terminé les
 * relit (`onPick` absent : ni réaction, ni effacement), sur l'écran de fin (`LastWords`) comme dans tout le fil.
 */
import { html, useEffect, useLayoutEffect, useMemo, useRef } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { store } from "../../lib/store.js";
import { calendarKey, fmtTime } from "../../lib/dates.js";
import { scrollInto } from "../../lib/scroll.js";
import { AiBadge } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { linked } from "../../ui/linked.js";
import { threadOf, buildRows, REACTIONS, frSpace, plainEvent, groupLabel } from "./thread-model.js";
import { eventForStudent, alertForStudent } from "./thread-list-words.js";
import { VoicePlayer, PhotoThumb } from "./thread-voice.js";
import { seanceDe } from "./thread-composer.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Coach} Coach */
/** @typedef {import("../../lib/types.js").Message} Message */
/** @typedef {import("./thread-model.js").Row} Row */
/** @typedef {import("./thread-model.js").ReactionPill} ReactionPill */

/** Les réactions sous le message touché : en entier à l'écran, même sous le tout dernier. @param {{ children?: any }} p */
function Picker({ children }) {
  const box = useRef(/** @type {HTMLElement|null} */ (null));
  useLayoutEffect(() => { scrollInto(box.current); }, []);
  return html`<div class="sb-picker" ref=${box} role="group" aria-label="Réagir">${children}</div>`;
}

/** Icône d'une référence (séance, alerte, bilan, série). @param {any} ref */
const refIcon = ref => (ref && { seance: "circle-check", alerte: "shield-alert", bilan: "clipboard-list", serie: "dumbbell" }[String(ref.type)]) || "info";

/** « À propos de : … » : la séance (son jour, son nom), la douleur, le bilan dont parle un message. @param {World} w @param {string} cid @param {string} today @returns {(ref: any) => string} */
export function useAbout(w, cid, today) {
  const days = E.daysOf(w, cid);
  const logs = useMemo(() => {
    /** @type {Map<string, {date: string, name: string}>} */
    const out = new Map();
    for (const [date, d] of Object.entries(days || {})) for (const l of (d && Array.isArray(d.sessions) ? d.sessions : [])) if (l && l.id) out.set(l.id, { date, name: l.name });
    return out;
  }, [days]);
  return ref => {
    if (!ref) return "";
    if (ref.type === "seance") {
      const l = logs.get(ref.id);
      return l ? `${seanceDe(l.date, today)} · ${l.name}` : ref.label || "une séance";
    }
    if (ref.type === "alerte") return alertForStudent(ref.label);
    const lbl = String(ref.label || "").trim();
    return lbl ? lbl[0].toLowerCase() + lbl.slice(1) : "";
  };
}

/**
 * Ta séance faite : son nom suffit ici, ses chiffres sont dans Séances › Historique. Tout autre événement (une douleur, une alerte)
 * reste entier, et se dit à l'élève (« Tu as rejoint… », EL1-30). Sans réseau, une alerte n'est pas encore partie (EL1-03) : `waits`.
 * @param {Message} m @param {boolean} waits @param {string} first @param {string} coach
 */
const eventText = (m, waits, first, coach) => { const said = eventForStudent(plainEvent(m.text), first, coach), t = waits ? said.replace(/Alerte transmise à [^.]+\./, "L'alerte partira dès que tu as du réseau.") : said, r = /** @type {any} */ (m.ref); return r && r.type === "seance" ? t.replace(/^(Séance faite\s?: [^,]+), .*$/s, "$1") : t; };

/**
 * Une ligne du fil. Sans `onPick` : elle se relit seulement (suivi terminé), sans réaction ni corbeille.
 * @param {{ r: Row, tz: string, coachName: string, group: string, reactions?: ReactionPill[], picking?: boolean,
 *   lastMine?: string|null, lastMsg?: string|null, about: (ref: any) => string, onPick?: ((id: string|null) => void)|null,
 *   onReact?: (m: Message, emoji: string) => void, onOpenPhoto: (url: string, m: Message) => void, onErase?: (m: Message) => void,
 *   onChange?: ((m: Message) => void)|null, waits?: boolean, first?: string, undoId?: string|null, onUndo?: () => void, sentTxt?: string, onForward?: ((m: Message) => void)|null }} p
 */
export function RowView({ r, waits = false, first = "", tz, coachName, group, reactions, picking = false, lastMine = null, lastMsg = null, about, onPick = null, onReact = () => {}, onOpenPhoto, onErase = () => {}, undoId = null, onUndo, sentTxt = "Envoyé", onForward = null, onChange = null }) {
  if (r.t === "day") return html`<div class="sb-day" role="separator"><span>${r.label}</span></div>`;
  if (r.t === "unread") return html`<div class="sb-unread" role="separator"><span>Nouveaux messages</span></div>`;
  if (r.t === "event") {
    const m = r.m;
    const ref = /** @type {any} */ (m.ref);
    const icon = refIcon(ref);
    return html`<div class=${`sb-event${ref && ref.type === "alerte" ? " warn" : ref && ref.type === "seance" ? " ok" : ""}`}>
      <span class="sb-event-ico" aria-hidden="true"><${Icon} name=${icon} /></span>
      <span class="sb-event-t wrap-any">${frSpace(eventText(m, waits, first, coachName))}<span class="sb-event-time"> · ${fmtTime(m.at, tz)}</span>${onChange && m.change && m.change.lines && m.change.lines.length ? html` <button type="button" class="sa-link" onClick=${() => onChange(m)}>Voir ce qui change</button>` : null}</span>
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
    if (!onPick) return;
    const t = /** @type {HTMLElement} */ (e.target);
    if (t && t.closest && t.closest("button, a, [role=slider], audio")) return;
    onPick(picking ? null : m.id);
  };
  /** @param {MouseEvent} e */
  const onMenu = e => { if (mine || !onPick) return; e.preventDefault(); onPick(m.id); };
  const who = mine ? "toi" : coachName;
  const status = mine && m.id === lastMine ? (m.seenAt ? `Vu · ${fmtTime(m.seenAt, tz)}` : sentTxt) : "";
  return html`<div class=${`sb-row ${mine ? "mine" : "theirs"}${r.first ? " first" : ""}${r.last ? " last" : ""}${picking ? " picking" : ""}`}>
    ${mine && onPick && html`<button type="button" class=${`sb-react-btn${m.id === lastMine && !m.seenAt ? " show" : ""}`} onClick=${() => onErase(m)} aria-label="Effacer ce message"><${Icon} name="trash-2" /></button>`}
    <div class="sb-col">
      <div class=${`sb-bubble k-${m.kind}`} onClick=${onBubble} onContextMenu=${onMenu}>
        ${!mine && m.broadcast === true && html`<div class="sb-about sb-group"><${Icon} name="users" /><span>${group}</span></div>`}
        ${ref && html`<div class="sb-about"><${Icon} name=${refIcon(ref)} /><span>À propos de : ${about(ref)}</span></div>`}
        ${m.kind === "vocal" && html`<${VoicePlayer} blobId=${m.blobId} sec=${m.sec} mine=${mine} who=${who} />`}
        ${m.kind === "photo" && html`<${PhotoThumb} blobId=${m.blobId} alt=${mine ? "Ta photo" : `Photo ${E.deNom(coachName)}`} onOpen=${(/** @type {string} */ url) => onOpenPhoto(url, m)} />`}
        ${m.text && html`<div class="sb-text pre">${linked(m.text, frSpace)}</div>`}
      </div>
      ${picking && !mine && html`<${Picker}>
        ${REACTIONS.map(em => html`<button type="button" key=${em} onClick=${() => onReact(m, em)} aria-label=${`Réagir ${em}`}
          aria-pressed=${String(pills.some(p => p.emoji === em && p.mine))}>${em}</button>`)}
        <button type="button" class="sb-picker-del" onClick=${() => onErase(m)} aria-label="Effacer ce message"><${Icon} name="trash-2" /></button>
      <//>`}
      ${pills.length > 0 && html`<div class="sb-pills">
        ${pills.map(p => (p.mine && onPick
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
    ${!mine && onPick && html`<button type="button" class=${`sb-react-btn${m.id === lastMsg ? " show" : ""}`} onClick=${() => onPick(picking ? null : m.id)}
      aria-label=${`Réagir au message ${E.deNom(coachName)}`} aria-expanded=${String(picking)}><${Icon} name="smile" /></button>`}
  </div>`;
}

/* ---------- Suivi terminé : ses derniers mots ---------- */

/** Ce qui se lit dans un message du coach (ni réaction, ni annonce). @param {Message} m */
const isWord = m => m.from === "coach" && m.kind !== "reaction" && m.kind !== "evenement";
/**
 * D'où partent les derniers mots : le mot de la fin (écrit avec elle, ou juste avant), ou plus tôt, le premier jamais lu. À retenir
 * à l'ouverture de l'écran : un message lu là y reste. @param {World} w @param {Client} c
 */
export const wordsFrom = (w, c) => Math.min(typeof c.endedAt === "number" ? c.endedAt - 600000 : Date.now(), ...threadOf(w.messages, c.id).filter(m => isWord(m) && !m.seenAt).map(m => m.at));
/**
 * Ce que l'écran de fin montre sans rien toucher : ces mots-là, puis ce que le coach écrit ensuite ; trois messages au plus.
 * `left` : il en reste d'autres pas lus, seul tout le fil les montre.
 * @param {World} w @param {Client} c @param {number} from @returns {{ words: Message[], left: number, any: boolean }} `any` : il y a un fil à relire
 */
export function lastWords(w, c, from) {
  const list = threadOf(w.messages, c.id), words = list.filter(m => isWord(m) && m.at >= from).slice(-3);
  return { words, left: list.filter(m => isWord(m) && !m.seenAt && !words.includes(m)).length, any: list.some(m => m.from !== "app" && m.kind !== "evenement") };
}

/** Ces mots-là, comme dans le fil. Lus ici : le coach le voit. @param {{ w: World, me: Client, coach: Coach, now: number, from: number, onAll: () => void }} p `onAll` : ouvrir tout le fil */
export function LastWords({ w, me, coach, now, from, onAll }) {
  const tz = E.tzOf(me), about = useAbout(w, me.id, E.todayOf(me, now)), { words, left } = lastWords(w, me, from);
  const unseen = left ? "" : words.filter(m => !m.seenAt && E.written(m.at, now)).map(m => m.id).join();
  useEffect(() => {
    if (unseen) store.update("Messages lus", x => E.markSeen(x, { clientId: me.id, by: "eleve" }, Date.now()), { undoable: false });
  }, [unseen, me.id]);
  if (!words.length) return null;
  const { rows } = buildRows(words, { tz, today: calendarKey(now, tz) });
  return html`<div class="sb-rows sc-last" role="log" aria-label=${`Derniers messages ${E.deNom(coach.firstName)}`}>
    ${rows.map(r => html`<${RowView} key=${r.key} r=${r} first=${me.firstName} tz=${tz} coachName=${coach.firstName} group=${groupLabel(coach)} about=${about} onOpenPhoto=${onAll} />`)}
  </div>`;
}
