// @ts-check
/**
 * Notes vocales et photos du fil : lecteur (lecture/pause, durée, barre de progression qu'on peut toucher pour
 * avancer), vignette de photo (grande image en feuille). Les fichiers restent sur l'appareil (IndexedDB) :
 * `getBlob` + `urlFor`, et `release` au démontage.
 */
import { html, useState, useEffect, useRef } from "../../lib/html.js";
import { getBlob, logError } from "../../lib/store.js";
import { urlFor, release } from "../../lib/audio.js";
import { fmtClock } from "../../lib/dates.js";
import { Icon } from "../../ui/icons.js";
import { haptic } from "../../lib/haptics.js";
import { waveBars } from "./thread-model.js";
import { deNom } from "../../engine/words.js";

/** Un seul son à la fois dans l'app. @type {HTMLAudioElement|null} */
let playing = null;

/**
 * URL locale d'un fichier gardé sur l'appareil (null pendant la lecture, "" si absent).
 * @param {string|undefined} blobId
 * @returns {string|null}
 */
export function useBlobUrl(blobId) {
  const [url, setUrl] = useState(/** @type {string|null} */ (null));
  useEffect(() => {
    let alive = true;
    /** @type {string|null} */
    let made = null;
    setUrl(null);
    if (!blobId) { setUrl(""); return undefined; }
    getBlob(blobId)
      .then(b => {
        if (!alive) return;
        if (b instanceof Blob && b.size > 0) { made = urlFor(b); setUrl(made); } else setUrl("");
      })
      .catch(e => { logError("fil:blob", e); if (alive) setUrl(""); });
    return () => { alive = false; release(made); };
  }, [blobId]);
  return url;
}

/**
 * Lecteur de note vocale.
 * @param {{ blobId?: string, sec?: number, mine?: boolean, who?: string }} p  `who` : « Léa », « toi » (libellés)
 */
export function VoicePlayer({ blobId, sec, mine = false, who = "" }) {
  const url = useBlobUrl(blobId);
  const audio = useRef(/** @type {HTMLAudioElement|null} */ (null));
  const [on, setOn] = useState(false);
  const [pos, setPos] = useState(0);
  const total = Number.isFinite(sec) && /** @type {number} */ (sec) > 0 ? /** @type {number} */ (sec) : 0;
  const bars = waveBars(blobId || "vocal", 30);
  const missing = url === "";
  const ratio = total > 0 ? Math.min(1, pos / total) : 0;

  useEffect(() => () => {
    const a = audio.current;
    if (a) { try { a.pause(); } catch { /* rien */ } if (playing === a) playing = null; }
  }, []);

  const toggle = () => {
    const a = audio.current;
    if (!a || !url) return;
    haptic("tap");
    if (on) { a.pause(); return; }
    if (playing && playing !== a) { try { playing.pause(); } catch { /* rien */ } }
    playing = a;
    if (total > 0 && pos >= total - 0.05) { try { a.currentTime = 0; } catch { /* rien */ } setPos(0); }
    a.play().catch(e => { logError("fil:lecture", e); setOn(false); });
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
    <button type="button" class="sb-voice-play" onClick=${toggle} disabled=${!url}
      aria-label=${missing ? "Son indisponible" : on ? "Pause" : "Écouter"}>
      ${url === null ? html`<${Icon} name="loader-circle" class="spin" />` : html`<${Icon} name=${on ? "pause" : "play"} />`}
    </button>
    <div class="sb-voice-body">
      <div class="sb-wave" role="slider" tabindex=${url ? 0 : -1} aria-label="Position de lecture"
          aria-valuemin="0" aria-valuemax=${Math.round(total)} aria-valuenow=${Math.round(pos)} aria-valuetext=${fmtClock(pos)}
          onClick=${seek} onKeyDown=${onKey}>
        ${bars.map((h, i) => html`<i key=${i} class=${(i + 0.5) / bars.length <= ratio ? "on" : ""} style=${`height:${Math.round(h * 100)}%`}></i>`)}
      </div>
      <div class="sb-voice-meta">
        <span class="tnum">${fmtClock(shown)}</span>
        ${missing && html`<span class="clamp1">Son indisponible sur cet appareil</span>`}
      </div>
    </div>
    ${url ? html`<audio ref=${audio} src=${url} preload="metadata"
      onPlay=${() => setOn(true)} onPause=${() => setOn(false)}
      onEnded=${() => { setOn(false); setPos(total); if (playing === audio.current) playing = null; }}
      onTimeUpdate=${(/** @type {any} */ e) => setPos(Math.min(total || Infinity, e.currentTarget.currentTime || 0))}></audio>` : null}
  </div>`;
}

/**
 * Vignette de photo : boîte de taille fixe (la liste ne saute pas quand l'image arrive).
 * @param {{ blobId?: string, alt: string, onOpen: (url: string) => void }} p
 */
export function PhotoThumb({ blobId, alt, onOpen }) {
  const url = useBlobUrl(blobId);
  if (url === "") {
    return html`<div class="sb-photo missing" role="img" aria-label=${`${alt} (indisponible)`}>
      <${Icon} name="image" /><span class="xs">Photo indisponible sur cet appareil</span>
    </div>`;
  }
  return html`<button type="button" class="sb-photo" onClick=${() => url && onOpen(url)} aria-label=${`${alt} : agrandir`} disabled=${!url}>
    ${url ? html`<img src=${url} alt="" draggable="false" />` : html`<span class="skeleton sb-photo-sk" aria-hidden="true"></span>`}
  </button>`;
}

/**
 * Réduit une photo avant de la garder (≈ 1 600 px, JPEG) ; en cas d'échec, garde l'original.
 * @param {File|Blob} file @param {number} [max]
 * @returns {Promise<Blob>}
 */
export async function shrinkPhoto(file, max = 1600) {
  try {
    if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale >= 1 && file.size < 1_500_000) { bmp.close?.(); return file; }
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) { bmp.close?.(); return file; }
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const out = await new Promise(resolve => canvas.toBlob(b => resolve(b), "image/jpeg", 0.85));
    return out instanceof Blob && out.size > 0 ? out : file;
  } catch (e) {
    logError("fil:photo", e);
    return file;
  }
}
