// @ts-check
/* Service worker : installation, mises à jour sans surprise. Une nouvelle version s'applique au démarrage, ou au retour
   dans l'app après 5 min d'absence, si rien n'est en cours : jamais au milieu d'une séance, d'un enregistrement, d'une
   feuille ouverte ou d'une saisie. Une mise à jour lancée par UN AUTRE onglet ne recharge pas celui-ci sous les yeux
   de la personne : il propose « Nouvelle version prête », ou se recharge quand il est caché et que rien n'est en cours. */
import { isBusy } from "./busy.js";
import { logError, store } from "./store.js";

let reloading = false;
/** @type {ServiceWorker|null} */
let waiting = null;
/** Cet onglet a lui-même demandé la mise à jour (il était calme). */
let asked = false;
/** Une nouvelle version contrôle la page : à appliquer au bon moment. */
let ready = false;
/** « Nouvelle version prête » déjà proposé depuis le dernier passage en arrière-plan. */
let offered = false;
/** @type {Set<() => void>} */
const readySubs = new Set();

/** Rien en cours : ni séance, ni enregistrement, ni feuille ou écran d'arrêt ouvert, ni champ en saisie. */
export function isQuiet() {
  if (isBusy()) return false;
  if (typeof document === "undefined") return true;
  if (document.querySelector(".sheet:not(.gone), .stop")) return false;
  const a = document.activeElement;
  return !(a && a !== document.body && a.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
}
/** Prévient quand une nouvelle version attend un rechargement que cet onglet ne fera pas seul. @param {() => void} fn */
export function onUpdateReady(fn) { readySubs.add(fn); return () => { readySubs.delete(fn); }; }
/** Une nouvelle version contrôle déjà la page. */
export const updateReady = () => ready;
/** Recharge maintenant, après avoir écrit ce qui attend. */
export async function reloadNow() {
  if (reloading) return;
  reloading = true;
  try { await store.flush(); } catch { /* rien */ }
  location.reload();
}
/** Nouvelle version active : se recharger si l'onglet est caché et calme ; sinon, une fois calme, le proposer. */
function settle() {
  if (!ready || reloading || !isQuiet()) return;
  if (document.visibilityState === "hidden") { reloadNow(); return; }
  if (offered) return;
  offered = true;
  for (const f of [...readySubs]) { try { f(); } catch (e) { logError("mise-a-jour", e); } }
}

let asking = /** @type {Promise<void>|null} */ (null);
/** Une seule fois par ouverture, qui que ce soit qui le demande (le démarrage, ou les notifications qui en ont besoin tout de suite). */
export const registerSW = () => (asking ||= install());
async function install() {
  if (!("serviceWorker" in navigator)) return;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (location.protocol !== "https:" && !local) return;
  if (new URLSearchParams(location.search).has("nosw")) return;
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  sw.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return; // première installation : rien à recharger
    if (!ready) setInterval(settle, 30000); // un moment calme viendra
    ready = true;
    if (asked && isQuiet()) { reloadNow(); return; } // l'onglet qui l'a demandée, toujours calme
    asked = false;
    settle();
  });
  /** @type {ServiceWorkerRegistration} */
  let reg;
  try { reg = await sw.register("./sw.js", { scope: "./", updateViaCache: "none" }); } catch (e) { logError("sw-register", e); return; }
  if (!reg) return; // navigateur ou mode qui bloque les service workers : l'app marche sans hors-ligne
  const take = () => {
    if (!waiting || !isQuiet()) return;
    const w = waiting; waiting = null;
    asked = true;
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
    if (document.visibilityState === "hidden") { hiddenAt = Date.now(); offered = false; settle(); return; }
    if (waiting && hiddenAt && Date.now() - hiddenAt > 5 * 60000) take();
    settle();
    if (Date.now() - lastCheck > 30 * 60000) { lastCheck = Date.now(); reg.update().catch(() => {}); }
  });
  // Une autre app de la même origine peut avoir vidé nos caches : on les remplit de nouveau, sans bloquer.
  sw.ready.then(r => r.active?.postMessage({ type: "warm" })).catch(() => {});
}
