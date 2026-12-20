// @ts-check
/* Messages de l'app entière, hors des vues :
   - « Ouvert dans un autre onglet » : un seul onglet écrit un espace à la fois (src/lib/store.js) ; un geste suffit
     pour reprendre la main ici ;
   - un problème de stockage, une nouvelle version prête : un toast dans l'écran courant (src/ui/screen.js). */
import { html, useEffect, useRef, useState } from "../lib/html.js";
import { store } from "../lib/store.js";
import { onUpdateReady, reloadNow } from "../lib/update.js";
import { APP_NAME } from "../config.js";
import { appToast } from "./screen.js";
import { Icon } from "./icons.js";

/** Cet onglet suit-il un autre onglet (lecture seule) ? Re-rend quand ça change. */
export function usePassive() {
  const [passive, setPassive] = useState(store.passive);
  useEffect(() => store.onTabs(() => setPassive(store.passive)), []);
  return passive;
}

/** Calque posé sur l'espace quand un autre onglet a la main : on voit ses changements, on reprend en un geste. */
export function TabGuard() {
  const btn = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const [busy, setBusy] = useState(false);
  useEffect(() => { try { btn.current?.focus({ preventScroll: true }); } catch { /* rien */ } }, []);
  const take = async () => {
    if (busy) return;
    setBusy(true);
    try { await store.reclaim(); } finally { setBusy(false); }
  };
  return html`<div class="tab-guard" role="alertdialog" aria-modal="true" aria-labelledby="tab-guard-t" aria-describedby="tab-guard-d">
    <div class="tab-guard-box">
      <div class="tab-guard-ico" aria-hidden="true"><${Icon} name="layers" /></div>
      <h2 class="h3" id="tab-guard-t">Ouvert dans un autre onglet</h2>
      <p class="small muted" id="tab-guard-d">Tu utilises ${APP_NAME} dans un autre onglet. Un seul onglet enregistre à la fois, pour ne rien perdre.</p>
      <button type="button" class="btn primary block" ref=${btn} onClick=${take} disabled=${busy}>Utiliser ici</button>
    </div>
  </div>`;
}

/** Début de tout message « stockage refusé » (`isUnavailable`, src/lib/idb.js) : la même phrase partout dans l'app. */
export const UNAVAILABLE_LEAD = "Ce navigateur n'enregistre rien ici (navigation privée ?)";
/** Textes des problèmes de stockage (sans jargon). */
export const STORAGE_TEXT = {
  write: "Pas pu enregistrer sur cet appareil (stockage plein ?). Ta dernière action n'est peut-être pas gardée.",
  unavailable: `${UNAVAILABLE_LEAD} : tes changements partiront à la fermeture.`,
  conflict: "Modifié aussi dans un autre onglet : ta dernière annulation n'a pas été gardée.",
};

/** Branche les avertissements de stockage et de mise à jour sur les toasts de l'écran courant. Une fois, au démarrage. */
export function installAppAlerts() {
  store.onError(e => {
    if (e.kind === "write") appToast(STORAGE_TEXT.write, { tone: "danger", duration: 9000 });
    else if (e.kind === "unavailable") appToast(STORAGE_TEXT.unavailable, { icon: "triangle-alert", duration: 9000 });
    else appToast(STORAGE_TEXT.conflict, { icon: "info", duration: 7000 });
  });
  onUpdateReady(() => appToast("Nouvelle version prête.", { icon: "rotate-ccw", duration: 15000, action: { label: "Recharger", onClick: reloadNow } }));
}
