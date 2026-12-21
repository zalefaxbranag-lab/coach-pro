// @ts-check
/* Notes vocales du coach : enregistreur (2 min au plus, pouce seul, écoute avant l'envoi) et lecteur. Le son reste
   sur l'appareil. */
import { html, useState, useEffect, useRef } from "../../lib/html.js";
import { putBlob, getBlob } from "../../lib/store.js";
import { startRecording, canRecord, urlFor, release } from "../../lib/audio.js";
import { setBusy } from "../../lib/busy.js";
import { haptic } from "../../lib/haptics.js";
import { fmtClock } from "../../lib/dates.js";
import { Icon } from "../../ui/icons.js";
import { Button } from "../../ui/components.js";

export const MAX_VOICE_SEC = 120;
export { canRecord };

let busySeq = 0;

/**
 * Enregistreur : démarre tout de suite, chrono, « Annuler » et « Arrêter » ; puis l'écoute avant d'envoyer
 * (▶ 0:04 · Supprimer · Réenregistrer · Envoyer). `onDone` reçoit l'identifiant du son gardé (IndexedDB) et sa durée.
 * @param {{ onDone: (r: {blobId: string, sec: number}) => any, onCancel: () => void, sendLabel?: string }} props
 */
export function VoiceRecorder({ onDone, onCancel, sendLabel = "Envoyer" }) {
  const [state, setState] = useState(/** @type {'starting'|'recording'|'stopping'|'review'|'saving'|'error'} */ ("starting"));
  const [sec, setSec] = useState(0);
  const [err, setErr] = useState("");
  const [limit, setLimit] = useState(false);
  // Chaque prise (« Réenregistrer » en relance une) : l'effet repart, l'ancienne prise est oubliée.
  const [take, setTake] = useState(0);
  const rec = useRef(/** @type {import("../../lib/audio.js").Recording|null} */ (null));
  const ready = useRef(/** @type {{blob: Blob, sec: number}|null} */ (null));
  const alive = useRef(true);
  const key = useRef(`ca-voice-${++busySeq}`);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let live = true;
    ready.current = null;
    setSec(0); setLimit(false); setState("starting");
    setBusy(key.current, true);
    startRecording({
      maxSec: MAX_VOICE_SEC,
      onTick: s => { if (live) setSec(s); },
      onAutoStop: r => {
        if (!live) return;
        rec.current = null;
        if (r) { ready.current = r; setSec(r.sec); setLimit(true); setState("review"); haptic("warn"); } else { setErr("L'enregistrement n'a rien capté."); setState("error"); }
      },
    }).then(r => {
      if (!live) { r.cancel(); return; }
      rec.current = r; setState("recording"); haptic("tap");
    }).catch(e => {
      if (!live) return;
      setErr(e && e.message ? String(e.message) : "Aucun micro disponible.");
      setState("error");
    });
    return () => { live = false; rec.current?.cancel(); rec.current = null; setBusy(key.current, false); };
  }, [take]);

  const cancel = () => { rec.current?.cancel(); rec.current = null; ready.current = null; haptic("tick"); onCancel(); };
  // « Arrêter » : la prise est gardée sur l'appareil, le coach l'écoute avant de l'envoyer.
  const stop = async () => {
    const cur = rec.current;
    if (state !== "recording" || !cur) return;
    rec.current = null;
    setState("stopping");
    const r = await cur.stop();
    if (!alive.current) return;
    if (!r || !r.blob) { setErr("L'enregistrement n'a rien capté. Réessaie."); setState("error"); return; }
    ready.current = r; setSec(r.sec); setState("review"); haptic("tick");
  };
  const again = () => { haptic("tick"); setTake(t => t + 1); };
  const send = async () => {
    const r = ready.current;
    if (state !== "review" || !r || !r.blob) return;
    setState("saving");
    try {
      const blobId = await putBlob(r.blob);
      if (!alive.current) return;
      haptic("success");
      onDone({ blobId, sec: Math.max(1, Math.min(MAX_VOICE_SEC, Math.round(r.sec))) });
    } catch {
      setErr("Impossible de garder la note vocale sur cet appareil.");
      setState("error");
    }
  };

  if (state === "error") {
    return html`<div class="ca-rec err" role="alert">
      <span class="ca-rec-ico"><${Icon} name="mic-off" /></span>
      <div class="grow small">${err}</div>
      <${Button} kind="secondary" onClick=${onCancel}>Écrire plutôt<//>
    </div>`;
  }
  if ((state === "review" || state === "saving") && ready.current) {
    return html`<div class="ca-rec ca-rec-review">
      <${TakePlayer} blob=${ready.current.blob} sec=${sec} />
      ${limit && html`<span class="xs muted ca-rec-note">Limite de 2 min atteinte.</span>`}
      <div class="ca-rec-acts">
        <button type="button" class="btn ghost ca-tap" onClick=${cancel} disabled=${state === "saving"}>Supprimer</button>
        <button type="button" class="btn secondary ca-tap" onClick=${again} disabled=${state === "saving"}><${Icon} name="rotate-ccw" />Réenregistrer</button>
        <${Button} kind="primary" icon="send" onClick=${send} loading=${state === "saving"}>${sendLabel}<//>
      </div>
    </div>`;
  }
  const left = Math.max(0, MAX_VOICE_SEC - sec);
  return html`<div class=${`ca-rec${state === "recording" ? " on" : ""}`}>
    <span class="ca-rec-ico" aria-hidden="true"><${Icon} name="mic" /></span>
    <div class="grow stack" style="--gap:2px">
      <span class="ca-rec-time tnum" aria-live="off">${fmtClock(sec)}</span>
      <span class="xs muted">${state === "starting" ? "Ouverture du micro…" : state === "stopping" ? "Un instant…" : `Encore ${fmtClock(left)} au plus`}</span>
    </div>
    <button type="button" class="btn ghost ca-tap" onClick=${cancel} disabled=${state === "stopping"}>Annuler</button>
    <${Button} kind="primary" icon="square" onClick=${stop} loading=${state === "stopping"} disabled=${state === "starting"}>Arrêter<//>
  </div>`;
}

/**
 * Écoute de la prise, avant l'envoi (le son n'a pas encore quitté la mémoire de la page).
 * @param {{ blob: Blob, sec: number }} props
 */
function TakePlayer({ blob, sec }) {
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const audio = useRef(/** @type {HTMLAudioElement|null} */ (null));
  useEffect(() => {
    const u = urlFor(blob);
    const el = new Audio(u);
    el.ontimeupdate = () => setPos(el.currentTime || 0);
    el.onended = () => { setPlaying(false); setPos(0); };
    audio.current = el;
    return () => { try { el.pause(); } catch { /* rien */ } el.onended = null; el.ontimeupdate = null; audio.current = null; release(u); };
  }, [blob]);
  const toggle = async () => {
    const a = audio.current;
    if (!a) return;
    if (playing) { a.pause(); setPlaying(false); return; }
    try { await a.play(); setPlaying(true); haptic("tick"); } catch { setPlaying(false); }
  };
  const total = Math.max(1, Math.round(sec));
  const ratio = Math.min(1, pos / total);
  return html`<div class="ca-vp theirs ca-rec-take">
    <button type="button" class="ca-vp-btn" onClick=${toggle} aria-label=${playing ? "Mettre en pause l'écoute" : `Écouter ta note de ${fmtClock(total)} avant de l'envoyer`}>
      <${Icon} name=${playing ? "pause" : "play"} />
    </button>
    <div class="grow stack" style="--gap:4px">
      <div class="ca-vp-track" aria-hidden="true"><i style=${`width:${Math.round(ratio * 100)}%`}></i></div>
      <span class="xs tnum ca-vp-time">${playing || pos > 0 ? `${fmtClock(pos)} / ${fmtClock(total)}` : `Ta note · ${fmtClock(total)} · écoute-la avant d'envoyer`}</span>
    </div>
  </div>`;
}

/**
 * Lecteur de note vocale : lecture/pause, durée, progression. Le son est lu depuis l'appareil ; s'il n'y est pas
 * (note d'une démo, autre appareil), on l'indique sans casser l'écran.
 * @param {{ blobId?: string, sec?: number, tone?: 'mine'|'theirs' }} props
 */
export function VoicePlayer({ blobId, sec, tone = "theirs" }) {
  const [state, setState] = useState(/** @type {'idle'|'loading'|'playing'|'paused'|'missing'} */ ("idle"));
  const [pos, setPos] = useState(0);
  const audio = useRef(/** @type {HTMLAudioElement|null} */ (null));
  const url = useRef(/** @type {string|null} */ (null));
  const total = Number.isFinite(sec) && /** @type {number} */ (sec) > 0 ? /** @type {number} */ (sec) : 0;

  useEffect(() => () => {
    const a = audio.current;
    if (a) { try { a.pause(); } catch { /* rien */ } a.onended = null; a.ontimeupdate = null; }
    release(url.current);
  }, []);

  const toggle = async () => {
    const a = audio.current;
    if (a && state === "playing") { a.pause(); setState("paused"); return; }
    if (a) { try { await a.play(); setState("playing"); } catch { setState("paused"); } return; }
    if (!blobId) { setState("missing"); return; }
    setState("loading");
    let blob;
    try { blob = await getBlob(blobId); } catch { blob = undefined; }
    if (!blob) { setState("missing"); return; }
    const u = urlFor(blob);
    url.current = u;
    const el = new Audio(u);
    el.ontimeupdate = () => setPos(el.currentTime || 0);
    el.onended = () => { setState("paused"); setPos(0); };
    audio.current = el;
    try { await el.play(); setState("playing"); haptic("tick"); } catch { setState("paused"); }
  };

  const ratio = total ? Math.min(1, pos / total) : 0;
  const missing = state === "missing";
  const busy = state === "loading";
  const glyph = busy ? "loader-circle" : state === "playing" ? "pause" : "play";
  return html`<div class=${`ca-vp ${tone}`}>
    <button type="button" class="ca-vp-btn" onClick=${toggle} disabled=${missing}
      aria-label=${state === "playing" ? "Mettre en pause la note vocale" : `Écouter la note vocale${total ? ` de ${fmtClock(total)}` : ""}`}>
      <${Icon} name=${glyph} class=${busy ? "spin" : undefined} />
    </button>
    <div class="grow stack" style="--gap:4px">
      <div class="ca-vp-track" aria-hidden="true"><i style=${`width:${Math.round(ratio * 100)}%`}></i></div>
      <span class="xs tnum ca-vp-time">${missing ? "Son disponible sur l'appareil qui l'a enregistré" : state === "playing" || pos > 0 ? `${fmtClock(pos)} / ${fmtClock(total)}` : `Note vocale · ${fmtClock(total)}`}</span>
    </div>
  </div>`;
}
