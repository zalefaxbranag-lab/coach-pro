// @ts-check
/* Les deux espaces de données : la démo (coach et élèves fictifs, régénérée chaque jour au nom choisi) et le mode solo
   (données réelles de l'utilisateur, sur son appareil). Un seul monde est chargé à la fois dans le store. */
import { html, useEffect, useState } from "../../lib/html.js";
import { store, logError, useWorld, clearBlobs } from "../../lib/store.js";
import { idbKeys } from "../../lib/idb.js";
import { DEMO_SEED, DEFAULT_TZ, LS_PREFIX, VERSION } from "../../config.js";
import { dayKey } from "../../lib/dates.js";
import { clean } from "../../lib/format.js";
import { simulate } from "../../demo/simulate.js";
import { applyAccent, isHex } from "../../ui/theme.js";
import { Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { WorldSync } from "./world-sync.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {{ firstName: string, lastName: string, color: string }} DemoProfile */

const PROFILE_KEY = `${LS_PREFIX}demo-profile`;
const SOLO_ACCENT_KEY = `${LS_PREFIX}solo-accent`;

/** Nom et couleur choisis pour la démo (ou null : Léa Martin). @returns {DemoProfile|null} */
export function demoProfile() {
  try {
    const v = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    if (v && typeof v === "object" && typeof v.firstName === "string" && v.firstName.trim()) {
      return { firstName: clean(v.firstName, 30), lastName: clean(v.lastName || "", 30), color: isHex(v.color) ? v.color : "" };
    }
  } catch { /* valeur illisible : on l'ignore */ }
  return null;
}
/** @param {DemoProfile|null} p */
export function saveDemoProfile(p) {
  try { if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); else localStorage.removeItem(PROFILE_KEY); } catch { /* rien */ }
}
export function soloAccent() { try { const c = localStorage.getItem(SOLO_ACCENT_KEY); return isHex(c) ? /** @type {string} */ (c) : ""; } catch { return ""; } }
/** @param {string} c */
export function saveSoloAccent(c) { try { if (isHex(c)) localStorage.setItem(SOLO_ACCENT_KEY, c); } catch { /* rien */ } }
/** Oublie la couleur choisie en solo. */
export function clearSoloAccent() { try { localStorage.removeItem(SOLO_ACCENT_KEY); } catch { /* rien */ } }
/** Efface tout le mode solo de cet appareil : monde, fichiers (vocaux, photos) et couleur. */
export async function wipeSolo() {
  await store.wipe("solo");
  clearSoloAccent();
}

/** Une démo existe-t-elle déjà sur cet appareil ? */
export async function hasDemo() {
  try { return (/** @type {any[]} */ (await idbKeys("worlds")) || []).includes("demo"); } catch { return false; }
}

/** Fabrique une démo neuve pour aujourd'hui et l'installe. @param {number} [now] */
export async function makeDemo(now = Date.now()) {
  const p = demoProfile();
  const coachName = p ? `${p.firstName} ${p.lastName}`.trim() : undefined;
  let w = simulate({ seed: DEMO_SEED, now, coachName, color: p?.color || undefined });
  if (!w.me?.clientId && w.clients.length) w = { ...w, me: { clientId: (w.clients.find(c => /julie/i.test(c.firstName)) || w.clients[0]).id } };
  await clearBlobs("demo"); // les vocaux et photos de l'ancienne démo ne servent plus
  await store.init({ ...w, appVersion: VERSION });
}

/** Charge la démo ; la régénère si elle date d'un autre jour ou d'une autre version de l'app. */
export async function openDemo() {
  if (store.has() && store.ns === "demo") return true;
  const ok = await store.load("demo");
  if (ok) {
    const w = store.get();
    const sameDay = dayKey(w.createdAt, DEFAULT_TZ) === dayKey(Date.now(), DEFAULT_TZ);
    if (sameDay && w.appVersion === VERSION && w.clients.length) return true;
  }
  await makeDemo();
  return true;
}
/** Charge l'espace solo ; false s'il n'existe pas encore. */
export async function openSolo() {
  if (store.has() && store.ns === "solo") return true;
  return store.load("solo");
}

/** Écran d'attente (le temps de charger ou de générer un monde). */
export function Boot() {
  return html`<div class="boot" aria-busy="true" aria-label="Chargement"><div class="app-logo" aria-hidden="true">é</div></div>`;
}

/**
 * Garantit que le monde de `ns` est chargé avant d'afficher `children`. Sans monde solo, affiche `fallback`.
 * @param {{ ns: 'demo'|'solo', fallback?: any, children?: any }} props
 */
export function Space({ ns, fallback = null, children }) {
  const ready0 = store.has() && store.ns === ns;
  const [state, setState] = useState(/** @type {'loading'|'ready'|'empty'|'error'} */ (ready0 ? "ready" : "loading"));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    if (store.has() && store.ns === ns) { setState("ready"); return undefined; }
    setState("loading");
    (ns === "demo" ? openDemo() : openSolo())
      .then(ok => { if (alive) setState(ok ? "ready" : "empty"); })
      .catch(e => { logError(`espace:${ns}`, e); if (alive) setState("error"); });
    return () => { alive = false; };
  }, [ns, attempt]);
  // Un monde installé ailleurs (fin de l'accueil solo, démo régénérée) rend l'espace prêt.
  useEffect(() => store.subscribe(w => { if (w.ns === ns) setState("ready"); }), [ns]);
  if (state === "loading") return html`<${Boot} />`;
  if (state === "empty") return fallback;
  if (state === "error") {
    return html`<div class="crash" role="alert"><div class="box">
      <div class="empty" style="padding:0"><div class="ico"><${Icon} name="triangle-alert" /></div></div>
      <div class="h2">Impossible d'ouvrir l'espace</div>
      <div class="sub">Le stockage de l'appareil n'a pas répondu. Réessaie ; si ça persiste, ferme puis rouvre l'app.</div>
      <${Button} icon="rotate-ccw" onClick=${() => setAttempt(a => a + 1)}>Réessayer<//>
    </div></div>`;
  }
  return html`<${AccentSync} /><${WorldSync} ns=${ns} />${children}`;
}

/** Applique la couleur du coach (ou celle choisie en solo) à toute l'interface. */
function AccentSync() {
  const w = useWorld();
  const color = w.coach?.brand?.color || (w.ns === "solo" ? soloAccent() : "");
  useEffect(() => { applyAccent(color); }, [color]);
  return null;
}
