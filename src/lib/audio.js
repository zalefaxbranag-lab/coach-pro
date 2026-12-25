// @ts-check
/* Notes vocales : enregistrement (MediaRecorder) et lecture, dans un format que tous les téléphones lisent (voir `readable`).
   Le son est gardé sur l'appareil (IndexedDB via putBlob). */

/** Ce navigateur sait-il enregistrer ? */
export function canRecord() {
  return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && !!navigator.mediaDevices?.getUserMedia;
}
function pickMime() {
  const MR = /** @type {any} */ (window).MediaRecorder;
  for (const t of ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]) {
    try { if (MR.isTypeSupported?.(t)) return t; } catch { /* rien */ }
  }
  return "";
}

const RATE = 16000;
/** Un son en WAV, une seule voie. @param {Float32Array[]} ways @param {number} [rate] @returns {Blob} */
export function wav(ways, rate = RATE) {
  const n = ways.length ? ways[0].length : 0, d = new DataView(new ArrayBuffer(44 + n * 2));
  const word = (/** @type {number} */ at, /** @type {string} */ s) => { for (let i = 0; i < s.length; i++) d.setUint8(at + i, s.charCodeAt(i)); };
  word(0, "RIFF"); d.setUint32(4, 36 + n * 2, true); word(8, "WAVEfmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); word(36, "data"); d.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const w of ways) v += w[i];
    d.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v / ways.length)) * 32767), true);
  }
  return new Blob([d.buffer], { type: "audio/wav" });
}
/**
 * Une note enregistrée sur Android se lit sur l'iPhone d'en face. L'AAC (iPhone, Android récents) passe partout ; l'Opus de Chrome
 * reste muet sur bien des iPhone : il part en WAV, 32 Ko la seconde. Ce navigateur ne sait pas le relire : il part tel quel.
 * @param {Blob} b @returns {Promise<Blob>}
 */
export async function readable(b) {
  if (/^audio\/(?:mp4|aac|wav)/i.test(b.type) && !/opus/i.test(b.type)) return new Blob([b], { type: b.type.split(";")[0] });
  try {
    const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await b.arrayBuffer());
    return a.length ? wav(Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i))) : b;
  } catch { return b; }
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
  rec.onstop = async () => {
    for (const t of stream.getTracks()) t.stop();
    const sec = Math.max(1, Math.round((performance.now() - t0) / 1000));
    if (cancelled || !chunks.length) { resolveStop?.(null); return; }
    const blob = await readable(new Blob(chunks, { type: rec.mimeType || mime || "audio/mp4" }));
    resolveStop?.({ blob, sec: Math.min(sec, maxSec), mime: blob.type });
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
/** @type {HTMLAudioElement|null} */
let playing = null;
/** Lance un son ; celui d'avant se tait : un seul à la fois dans l'app. @param {HTMLAudioElement} a @returns {Promise<void>} */
export function playAlone(a) {
  if (playing && playing !== a) { try { playing.pause(); } catch { /* rien */ } }
  playing = a;
  return a.play();
}
/** Cet appareil ne sait pas lire ce son (à dire, plutôt qu'un bouton sans effet). @param {any} e refus de `play()`, ou erreur d'un lecteur @returns {boolean} */
export const unreadable = e => !!e && (e.name === "NotSupportedError" || e.code === 3 || e.code === 4);
/** @param {string|null|undefined} url */
export function release(url) { if (url) { try { URL.revokeObjectURL(url); } catch { /* rien */ } } }
