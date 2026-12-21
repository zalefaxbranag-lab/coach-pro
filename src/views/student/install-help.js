// @ts-check
/* « Garde Élan sous la main » (ED-15) : mettre l'app sur l'écran d'accueil, pour la retrouver demain sans chercher le
   message du coach. Android (Chrome, Edge, Samsung…) : le bouton « Installer » du navigateur, capté dès le chargement
   (`beforeinstallprompt`, ce module est chargé au démarrage avec les accueils) ; ailleurs : le menu du navigateur. Rien
   à proposer quand l'app est déjà ouverte depuis l'écran d'accueil.
   iPhone et iPad : l'icône ouvre une app à part, qui ne voit rien de ce qui est rangé dans Safari (choix d'Apple). Les
   gestes sont donc : copier son suivi, les trois gestes de Safari, puis « Coller mon suivi » dans l'app de l'icône
   (voir shared/transfer.js). Sur Android, l'app installée partage le stockage du navigateur : rien à faire passer. */
import { html, useEffect, useState } from "../../lib/html.js";
import { Button, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { APP_NAME } from "../../config.js";
import { NB } from "./settings-words.js";
import { CopySuivi } from "../shared/transfer-ui.js";

/** @typedef {'deja'|'bouton'|'iphone'|'android'|'ordi'} InstallWay */

/** Proposition d'installation gardée pour plus tard (le navigateur ne la donne qu'une fois). @type {any} */
let offer = null;
/** @type {Set<() => void>} */
const watchers = new Set();
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); // pas de bandeau du navigateur au milieu du questionnaire : on propose au bon moment
    offer = e;
    watchers.forEach(f => f());
  });
  window.addEventListener("appinstalled", () => { offer = null; watchers.forEach(f => f()); });
}

/**
 * Comment mettre l'app sur l'écran d'accueil ici (pur). « deja » : ouverte depuis l'écran d'accueil ; « bouton » : le
 * navigateur propose d'installer ; « iphone » : iPhone ou iPad ; « android » : menu du navigateur ; « ordi » : le reste.
 * @param {{ standalone: boolean, ua: string, touch: number, offer: boolean }} env @returns {InstallWay}
 */
export function installWay({ standalone, ua, touch, offer: canOffer }) {
  if (standalone) return "deja";
  if (canOffer) return "bouton";
  // iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile.
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touch > 1)) return "iphone";
  if (/Android/i.test(ua)) return "android";
  return "ordi";
}

/** L'appareil, tel qu'il est maintenant. @returns {InstallWay} */
function wayHere() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "ordi";
  let standalone = false;
  try { standalone = !!window.matchMedia?.("(display-mode: standalone)").matches; } catch { /* rien */ }
  standalone = standalone || /** @type {any} */ (navigator).standalone === true;
  return installWay({ standalone, ua: navigator.userAgent || "", touch: navigator.maxTouchPoints || 0, offer: !!offer });
}

/** Le moyen d'installer, mis à jour si le navigateur fait sa proposition plus tard. */
export function useInstallWay() {
  const [way, setWay] = useState(wayHere);
  useEffect(() => {
    const f = () => setWay(wayHere());
    watchers.add(f);
    f();
    return () => { watchers.delete(f); };
  }, []);
  return way;
}

/** Les étapes sur iPhone et iPad (Safari). */
const IPHONE_STEPS = [
  { icon: "upload", text: `Touche Partager${NB}: le carré avec une flèche vers le haut, en bas de Safari (en haut sur iPad). Tu ne le vois pas${NB}? Touche d'abord «${NB}•••${NB}».` },
  { icon: "plus", text: `Choisis «${NB}Sur l'écran d'accueil${NB}». Fais glisser la liste vers le haut si tu ne le vois pas.` },
  { icon: "check", text: `Touche «${NB}Ajouter${NB}», en haut à droite. L'icône ${APP_NAME} rejoint tes autres apps.` },
];
const ANDROID_STEPS = [
  { icon: "ellipsis", text: `Ouvre le menu du navigateur${NB}: les trois petits points, en haut à droite.` },
  { icon: "plus", text: `Touche «${NB}Ajouter à l'écran d'accueil${NB}» ou «${NB}Installer l'application${NB}».` },
  { icon: "check", text: `Confirme. L'icône ${APP_NAME} rejoint tes autres apps.` },
];

/**
 * Feuille « Garde Élan sous la main ». `coach` : prénom du coach (élève suivi), pour rappeler que son lien ramène
 * toujours ici ; null en solo.
 * @param {{ open: boolean, onClose: () => void, coach: string|null }} p
 */
export function InstallSheet({ open, onClose, coach }) {
  const way = useInstallWay();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const install = async () => {
    const e = offer;
    if (!e || busy) return;
    setBusy(true);
    try {
      await e.prompt();
      const choice = await e.userChoice;
      offer = null;
      watchers.forEach(f => f());
      if (choice && choice.outcome === "accepted") {
        toast(`C'est fait${NB}: ${APP_NAME} est sur ton écran d'accueil.`, { tone: "ok" });
        onClose();
      }
    } catch { toast("L'installation n'a pas pu se faire. Essaie depuis le menu du navigateur.", { tone: "danger" }); }
    setBusy(false);
  };
  const iphone = way === "iphone";
  const steps = iphone ? IPHONE_STEPS : way === "android" ? ANDROID_STEPS : null;
  // iPhone : 1 copier le suivi, 2 à 4 les gestes de Safari, 5 le coller dans l'app de l'icône.
  const first = iphone ? 1 : 0;
  return html`<${Sheet} open=${open} onClose=${onClose} title=${`Garde ${APP_NAME} sous la main`}>
    <p class="sub sc-sheet-lead">${way === "deja"
      ? `C'est déjà fait${NB}: tu as ouvert ${APP_NAME} depuis ton écran d'accueil.`
      : way === "ordi"
        ? `Sur un ordinateur, ajoute cette page à tes favoris pour la retrouver. Sur ton téléphone, ouvre le même lien et ajoute ${APP_NAME} à ton écran d'accueil.`
        : iphone
          ? `Sur iPhone, l'icône ouvre une app à part${NB}: ton suivi n'y passe pas tout seul. Copie-le d'abord, ajoute l'icône, puis colle-le dedans. Deux minutes, une seule fois.`
          : `Mets ${APP_NAME} sur ton écran d'accueil${NB}: tu le retrouves en un geste, comme une app.`}</p>
    ${way === "bouton" && html`<${Button} kind="primary" size="l" block icon="smartphone" loading=${busy} onClick=${install}>Installer ${APP_NAME}<//>`}
    ${steps && html`<ol class="install-steps">
      ${iphone && html`<li key="copier"><span class="install-n" aria-hidden="true">1</span>
        <span class="grow stack" style="--gap:10px"><span>Copie ton suivi${NB}: tout ce que tu as noté ici.</span>${open && html`<${CopySuivi} />`}</span></li>`}
      ${steps.map((s, i) => html`<li key=${i}><span class="install-n" aria-hidden="true">${i + 1 + first}</span>
        <span class="grow">${s.text}</span><${Icon} name=${s.icon} class="install-ico" /></li>`)}
      ${iphone && html`<li key="coller"><span class="install-n" aria-hidden="true">${steps.length + 2}</span>
        <span class="grow">${`Ouvre ${APP_NAME} depuis l'icône, puis touche «${NB}Coller mon suivi${NB}».`}</span><${Icon} name="download" class="install-ico" /></li>`}
    </ol>`}
    ${iphone && html`<div class="mt12"><${Notice} tone="info" icon="info">
      ${`Ensuite, note tout depuis l'icône${NB}: ce que tu notes dans Safari n'y passe plus. Tant que ce n'est pas fait, ton suivi reste ici, dans Safari.`}<//></div>`}
    ${coach && way !== "deja" && html`<div class="mt12"><${Notice} tone="neutral" icon="info">
      ${iphone
        ? `Tu ne retrouves plus ton app${NB}? Rouvre le lien envoyé par ${coach}${NB}: ce que tu as noté dans Safari y est gardé.`
        : `Tu ne retrouves plus ton app${NB}? Rouvre le lien envoyé par ${coach}${NB}: tout ce que tu as noté est gardé sur ce téléphone.`}<//></div>`}
  <//>`;
}
