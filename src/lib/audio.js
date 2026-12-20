// @ts-check
/* Notes vocales : enregistrement (MediaRecorder) et lecture. iPhone : audio/mp4 ; ailleurs : webm/opus.
   Le son reste sur l'appareil (IndexedDB via putBlob) ; rien n'est envoyé. */

/** Ce navigateur sait-il enregistrer ? */
export function canRecord() {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && !!navigator.mediaDevices?.getUserMedia;
}
function pickMime() {
  const MR = /** @type {any} */ (window).MediaRecorder;
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]) {
    try { if (MR.isTypeSupported?.(t)) return t; } catch { /* rien */ }
  }
  return "";
}

/** @typedef {{ stop: () => Promise<{blob: Blob, sec: number, mime: string}|null>, cancel: () => void }} Recording */

/**
 * Démarre un enregistrement. Rejette avec un message en français si le micro est refusé ou absent.
 * @param {{ maxSec?: number, onTick?: (sec: number) => void, onAutoStop?: (r: {blob: Blob, sec: number, mime: string}|null) => void }} [opts]
 * @returns {Promise<Recording>}
 */
export async function startRecording({ maxSec = 120, onTick, onAutoStop } = {}) {
  if (!canRecord()) throw new Error("Ton navigateur ne permet pas d'enregistrer une note vocale ici.");
  /** @type {MediaStream} */
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    const name = /** @type {any} */ (e)?.name;
    throw new Error(name === "NotAllowedError" || name === "SecurityError"
      ? "Le micro est bloqué. Autorise-le dans les réglages du navigateur, puis réessaie."
      : "Aucun micro disponible.");
  }
  const mime = pickMime();
  const MR = /** @type {any} */ (window).MediaRecorder;
  const rec = mime ? new MR(stream, { mimeType: mime }) : new MR(stream);
  /** @type {Blob[]} */
  const chunks = [];
  const t0 = performance.now();
  let done = false;
  /** @type {((v: {blob: Blob, sec: number, mime: string}|null) => void)|null} */
  let resolveStop = null;
  rec.ondataavailable = (/** @type {BlobEvent} */ e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    for (const t of stream.getTracks()) t.stop();
    const sec = Math.max(1, Math.round((performance.now() - t0) / 1000));
    const type = rec.mimeType || mime || "audio/mp4";
    const out = chunks.length ? { blob: new Blob(chunks, { type }), sec: Math.min(sec, maxSec), mime: type } : null;
    resolveStop?.(cancelled ? null : out);
  };
  let cancelled = false;
  rec.start(1000);
  const tick = setInterval(() => {
    const sec = Math.floor((performance.now() - t0) / 1000);
    onTick?.(sec);
    if (sec >= maxSec && !done) { done = true; clearInterval(tick); new Promise(r => { resolveStop = r; rec.stop(); }).then(v => onAutoStop?.(/** @type {any} */ (v))); }
  }, 250);
  return {
    stop() {
      if (done) return Promise.resolve(null);
      done = true; clearInterval(tick);
      return new Promise(resolve => { resolveStop = resolve; try { rec.stop(); } catch { resolve(null); } });
    },
    cancel() {
      if (done) return;
      done = true; cancelled = true; clearInterval(tick);
      try { rec.stop(); } catch { for (const t of stream.getTracks()) t.stop(); }
    },
  };
}

/** URL de lecture d'un fichier, à libérer avec `release`. @param {Blob} blob */
export const urlFor = blob => URL.createObjectURL(blob);
/** @param {string|null|undefined} url */
export function release(url) { if (url) { try { URL.revokeObjectURL(url); } catch { /* rien */ } } }
