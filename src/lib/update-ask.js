// @ts-check
/* « Y a-t-il plus récent ? », demandé par la personne (« Élan · version », shared/version-line.js). Les mises à jour de tous les jours se
   font seules : update.js. À part, parce que rien de ceci ne sert avant le premier écran. */
import { reloadNow, updateReady } from "./update.js";

/** L'inscription de l'app auprès du navigateur, ou null. */
const registered = async () => { try { return (await navigator.serviceWorker.getRegistration("./")) || null; } catch { return null; } };
/**
 * Y a-t-il plus récent ? « prete » : un rechargement suffit ; « a-jour » ; « inconnu » : pas de réseau, ou rien à qui le demander.
 * Une version qui arrive est attendue une minute au plus. @returns {Promise<'prete'|'a-jour'|'inconnu'>}
 */
export async function checkUpdate() {
  const reg = await registered();
  if (!reg) return "inconnu";
  if (updateReady() || (reg.waiting && navigator.serviceWorker.controller)) return "prete";
  if (navigator.onLine === false) return "inconnu";
  try { await reg.update(); } catch { return "inconnu"; }
  const next = reg.installing;
  // Première visite : la page vient d'arriver du serveur, ce qui s'installe est cette version-ci.
  if (!navigator.serviceWorker.controller) return "a-jour";
  if (reg.waiting) return "prete";
  if (!next) return "a-jour";
  return new Promise(res => {
    /** @param {'prete'|'inconnu'} v */
    const end = v => { clearTimeout(late); next.removeEventListener("statechange", on); res(v); };
    const on = () => { if (next.state !== "installing") end(next.state === "redundant" ? "inconnu" : "prete"); };
    const late = setTimeout(() => end("inconnu"), 60000);
    next.addEventListener("statechange", on);
    on();
  });
}
/** « Recharger », touché par la personne : la version prête prend la main, puis la page se recharge. */
export async function applyNow() {
  const reg = await registered(), next = reg && reg.waiting;
  if (next) await new Promise(res => {
    navigator.serviceWorker.addEventListener("controllerchange", () => res(0), { once: true });
    setTimeout(() => res(0), 4000); // jamais bloqué : au pire, la page se recharge telle qu'elle est
    next.postMessage({ type: "skip" });
  });
  await reloadNow();
}
/** Quand cette version a été mise en ligne (ms), ou 0 : la date donnée par le serveur avec la page de l'app, gardée hors ligne avec elle. */
export async function shippedAt() {
  try { return Date.parse((await fetch("./index.html")).headers.get("last-modified") || "") || 0; } catch { return 0; }
}
