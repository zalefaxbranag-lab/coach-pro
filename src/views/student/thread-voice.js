// @ts-check
/**
 * Notes vocales et photos du fil : lecteur (lecture/pause, durée, barre de progression qu'on peut toucher pour
 * avancer), vignette de photo (grande image en feuille). Les fichiers sont gardés sur l'appareil (IndexedDB), voir `useFile`.
 */
import { html, useState, useEffect, useRef } from "../../lib/html.js";
import { logError } from "../../lib/store.js";
import { playAlone, unreadable } from "../../lib/audio.js";
import { useFile } from "../shared/use-file.js";
import { fmtClock } from "../../lib/dates.js";
import { Icon } from "../../ui/icons.js";
import { haptic } from "../../lib/haptics.js";
import { waveBars } from "./thread-model.js";
import { deNom } from "../../engine/words.js";

/**
 * Lecteur de note vocale.
 * @param {{ blobId?: string, sec?: number, mine?: boolean, who?: string }} p  `who` : « Léa », « toi » (libellés)
 */
export function VoicePlayer({ blobId, sec, mine = false, who = "" }) {
  const { url, state } = useFile(blobId);
  const audio = useRef(/** @type {HTMLAudioElement|null} */ (null));
  const [on, setOn] = useState(false);
  const [bad, setBad] = useState(false);
  const [pos, setPos] = useState(0);
  const total = Number.isFinite(sec) && /** @type {number} */ (sec) > 0 ? /** @type {number} */ (sec) : 0;
  const bars = waveBars(blobId || "vocal", 30);
  const missing = bad || state === "late" || state === "none";
  const why = bad ? "Cet appareil ne lit pas ce son" : state === "late" ? "Pas encore arrivée" : "Son indisponible sur cet appareil";
  const ratio = total > 0 ? Math.min(1, pos / total) : 0;

  useEffect(() => () => {
    const a = audio.current;
    if (a) { try { a.pause(); } catch { /* rien */ } }
  }, []);

  const toggle = () => {
    const a = audio.current;
    if (!a || !url) return;
    haptic("tap");
    if (on) { a.pause(); return; }
    if (total > 0 && pos >= total - 0.05) { try { a.currentTime = 0; } catch { /* rien */ } setPos(0); }
    playAlone(a).catch(e => { logError("fil:lecture", e); setOn(false); if (unreadable(e)) setBad(true); });
  };
  /** Toucher la vague avance la lecture. @param {MouseEvent} e */
  const seek = e => {
    const a = audio.current;
    if (!a || !url || total <= 0) return;
    const box = /** @type {HTMLElement} */ (e.currentTarget).getBoundingClientRect();
    const r = Math.min(1, Math.max(0, (e.clientX - box.left) / Math.max(1, box.width)));
    try { a.currentTime = r * total; } catch { /* rien */ }
    setPos(r * total);
  };
  /** Clavier : flèches pour avancer ou reculer de 5 s. @param {KeyboardEvent} e */
  const onKey = e => {
    const a = audio.current;
    if (!a || !url || total <= 0) return;
    const d = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0;
    if (!d) return;
    e.preventDefault();
    const t = Math.min(total, Math.max(0, pos + d));
    try { a.currentTime = t; } catch { /* rien */ }
    setPos(t);
  };
  const shown = on || (pos > 0 && pos < total) ? pos : total;
  const label = `Note vocale${who ? ` ${deNom(who)}` : ""}, ${fmtClock(total)}`;
  return html`<div class=${`sb-voice${mine ? " mine" : ""}${missing ? " missing" : ""}`} role="group" aria-label=${label}>
    <button type="button" class="sb-voice-play" onClick=${toggle} disabled=${!url || bad}
      aria-label=${missing ? why : on ? "Pause" : "Écouter"}>
      ${state === "load" ? html`<${Icon} name="loader-circle" class="spin" />` : html`<${Icon} name=${on ? "pause" : "play"} />`}
    </button>
    <div class="sb-voice-body">
      <div class="sb-wave" role="slider" tabindex=${url ? 0 : -1} aria-label="Position de lecture"
          aria-valuemin="0" aria-valuemax=${Math.round(total)} aria-valuenow=${Math.round(pos)} aria-valuetext=${fmtClock(pos)}
          onClick=${seek} onKeyDown=${onKey}>
        ${bars.map((h, i) => html`<i key=${i} class=${(i + 0.5) / bars.length <= ratio ? "on" : ""} style=${`height:${Math.round(h * 100)}%`}></i>`)}
      </div>
      <div class="sb-voice-meta">
        <span class="tnum">${fmtClock(shown)}</span>
        ${missing && html`<span class="clamp2">${why}</span>`}
      </div>
    </div>
    ${url ? html`<audio ref=${audio} src=${url} preload="metadata"
      onPlay=${() => setOn(true)} onPause=${() => setOn(false)}
      onEnded=${() => { setOn(false); setPos(total); }} onError=${(/** @type {any} */ e) => { if (unreadable(e.currentTarget.error)) setBad(true); }}
      onTimeUpdate=${(/** @type {any} */ e) => setPos(Math.min(total || Infinity, e.currentTarget.currentTime || 0))}></audio>` : null}
  </div>`;
}

/**
 * Vignette de photo : boîte de taille fixe (la liste ne saute pas quand l'image arrive).
 * @param {{ blobId?: string, alt: string, onOpen: (url: string) => void }} p
 */
export function PhotoThumb({ blobId, alt, onOpen }) {
  const { url, state } = useFile(blobId);
  if (state === "late" || state === "none") {
    const why = state === "late" ? "Photo pas encore arrivée" : "Photo indisponible sur cet appareil";
    return html`<div class="sb-photo missing" role="img" aria-label=${`${alt}. ${why}`}>
      <${Icon} name="image" /><span class="xs">${why}</span>
    </div>`;
  }
  return html`<button type="button" class="sb-photo" onClick=${() => url && onOpen(url)} aria-label=${`${alt} : agrandir`} disabled=${!url}>
    ${url ? html`<img src=${url} alt="" draggable="false" />` : html`<span class="skeleton sb-photo-sk" aria-hidden="true"></span>`}
  </button>`;
}
