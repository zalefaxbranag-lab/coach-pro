// @ts-check
import { useState, useEffect } from "../../lib/html.js";
import { getBlob, hasFar, logError } from "../../lib/store.js";
import { urlFor, release } from "../../lib/audio.js";

/** Un message arrive en une seconde ; sa photo ou sa note vocale suit, plus tard si le réseau est faible. */
const AGAIN = [800, 1500, 3000, 6000, 12000, 30000];

/**
 * Le fichier d'un message (photo, note vocale), prêt avant qu'on le touche : sur iPhone, un son demandé au moment du toucher est refusé.
 * Écrit sur l'autre téléphone et pas encore là : redemandé tout seul, tant que l'écran est ouvert.
 * @param {string|undefined} blobId
 * @returns {{ url: string, state: 'load'|'ok'|'late'|'none' }} late : il doit encore arriver ; none : absent de cet appareil
 */
export function useFile(blobId) {
  const [file, setFile] = useState(/** @type {{ url: string, state: 'load'|'ok'|'late'|'none' }} */ ({ url: "", state: blobId ? "load" : "none" }));
  useEffect(() => {
    let alive = true, url = "", n = 0;
    /** @type {any} */ let t = 0;
    setFile({ url: "", state: blobId ? "load" : "none" });
    if (!blobId) return undefined;
    const ask = async () => {
      clearTimeout(t);
      const b = await getBlob(blobId).catch(e => { if (!n) logError("fil:fichier", e); return undefined; });
      if (!alive || url) return;
      if (b instanceof Blob && b.size > 0) { url = urlFor(b); setFile({ url, state: "ok" }); return; }
      if (!hasFar()) { setFile({ url: "", state: "none" }); return; }
      setFile({ url: "", state: "late" });
      clearTimeout(t);
      t = setTimeout(ask, AGAIN[Math.min(n++, AGAIN.length - 1)]);
    };
    void ask();
    addEventListener("online", ask);
    return () => { alive = false; clearTimeout(t); removeEventListener("online", ask); release(url); };
  }, [blobId]);
  return file;
}
