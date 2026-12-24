// @ts-check
/* Une notification touchée : l'app va là où elle le dit. Le service worker prévient la page ouverte, et laisse aussi l'endroit dans une
   petite boîte : l'iPhone ouvre parfois l'accueil de l'icône, ou réveille une app qui n'a pas entendu. */
const BOX = "elan1-go", FRESH_MS = 60000;

/** Où aller, si une notification vient d'être touchée (une seule fois). @returns {Promise<string>} « » : rien */
export async function pickPing() {
  try {
    if (!("caches" in globalThis) || !(await caches.has(BOX))) return "";
    const box = await caches.open(BOX), hit = await box.match("./go");
    if (!hit) return "";
    await box.delete("./go");
    const v = await hit.json();
    return v && typeof v.to === "string" && /^\/(pro|suivi)/.test(v.to) && Date.now() - v.at < FRESH_MS ? v.to : "";
  } catch { return ""; }
}

/** @param {(to: string) => void} go @returns {() => void} */
export function onPing(go) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => {};
  const look = () => { void pickPing().then(to => { if (to) go(to); }); };
  const heard = (/** @type {MessageEvent} */ e) => { if (e.data && e.data.type === "go") look(); };
  const back = () => { if (document.visibilityState !== "hidden") look(); };
  navigator.serviceWorker.addEventListener("message", heard);
  document.addEventListener("visibilitychange", back);
  look();
  return () => { navigator.serviceWorker.removeEventListener("message", heard); document.removeEventListener("visibilitychange", back); };
}
