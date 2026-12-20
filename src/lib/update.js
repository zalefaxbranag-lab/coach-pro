// @ts-check
/* Service worker : installation, mises à jour sans surprise. Une nouvelle version s'applique au démarrage, ou au retour
   dans l'app après 5 min d'absence si rien n'est en cours. Jamais au milieu d'une séance ou d'un enregistrement. */
import { isBusy } from "./busy.js";
import { logError } from "./store.js";

let reloading = false;
/** @type {ServiceWorker|null} */
let waiting = null;

export async function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (location.protocol !== "https:" && !local) return;
  if (new URLSearchParams(location.search).has("nosw")) return;
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  sw.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return; // première installation : rien à recharger
    reloading = true;
    location.reload();
  });
  /** @type {ServiceWorkerRegistration} */
  let reg;
  try { reg = await sw.register("./sw.js", { scope: "./", updateViaCache: "none" }); } catch (e) { logError("sw-register", e); return; }
  if (!reg) return; // navigateur ou mode qui bloque les service workers : l'app marche sans hors-ligne
  const take = () => {
    if (!waiting || isBusy()) return;
    const w = waiting; waiting = null;
    w.postMessage({ type: "skip" });
  };
  /** @param {ServiceWorker|null} worker */
  const track = worker => {
    if (!worker) return;
    worker.addEventListener("statechange", () => { if (worker.state === "installed" && sw.controller) waiting = worker; });
  };
  if (reg.waiting && hadController) { waiting = reg.waiting; take(); }
  reg.addEventListener("updatefound", () => track(reg.installing));
  let hiddenAt = 0;
  let lastCheck = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
    if (waiting && hiddenAt && Date.now() - hiddenAt > 5 * 60000) take();
    if (Date.now() - lastCheck > 30 * 60000) { lastCheck = Date.now(); reg.update().catch(() => {}); }
  });
  // Une autre app de la même origine peut avoir vidé nos caches : on les remplit de nouveau, sans bloquer.
  sw.ready.then(r => r.active?.postMessage({ type: "warm" })).catch(() => {});
}
