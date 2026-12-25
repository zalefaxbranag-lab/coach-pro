// @ts-check
/* « Mets Élan sur ton écran d'accueil » (ED-15, EL1-22 : partout la même phrase) : la retrouver demain sans chercher le message du coach.
   Android (Chrome, Edge, Samsung…) : le bouton « Installer » du navigateur, capté dès le chargement (`beforeinstallprompt`) ; ailleurs :
   le menu du navigateur. Rien à proposer quand l'app est déjà ouverte depuis l'écran d'accueil.
   iPhone et iPad : l'icône ouvre une app à part, qui ne voit rien de ce qui est rangé dans Safari (choix d'Apple).
   - Un vrai compte (coach, élève suivi) : l'icône reçoit de quoi s'ouvrir sur le même compte (lib/link.js). Trois gestes, rien à copier.
     Un autre navigateur, ou un iOS d'avant 17.2 : un lien de connexion à coller, qui ne sert qu'une fois.
   - Solo, démo : tout est sur l'appareil ; on copie son suivi, puis on le colle dans l'app de l'icône (shared/transfer.js).
   Sur Android, l'app installée partage le stockage du navigateur : rien à faire passer. */
import { html, useEffect, useState } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { copyText } from "../../lib/clipboard.js";
import { iconFollows, inAppBrowser } from "../../lib/device.js";
import { isLinked, passLink } from "../../lib/link.js";
import { iconPass } from "../../sync/state.js";
import { Button, Collapsible, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { APP_NAME } from "../../config.js";
import { deNom, mots } from "../../lib/elision.js";
import { CopySuivi } from "./transfer-ui.js";
import { hush } from "./hush.js";

const NB = "\u00a0";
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

/** La même phrase partout : la bande de l'accueil, Moi › Aide, cette feuille. */
export const INSTALL_TITLE = `Mets ${APP_NAME} sur ton écran d'accueil`;

/** Les trois gestes, sur iPhone et iPad (Safari). */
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
/** Ce que l'icône apporte : la raison avant les gestes. @param {string} ns @param {string|null} coach prénom du coach (élève suivi) @param {string} [word] mot du coach pour ses élèves */
export const installWhy = (ns, coach, word = "élève") => (coach ? `Pour recevoir les messages ${deNom(coach)}.` : ns === "pro" ? `Pour recevoir les messages de tes ${mots(word)}.` : "Pour le retrouver demain.");
/** @param {{ n: number, icon?: string, children?: any }} p */
const Step = ({ n, icon, children }) => html`<li><span class="install-n" aria-hidden="true">${n}</span>${children}${icon && html`<${Icon} name=${icon} class="install-ico" />`}</li>`;

/**
 * Feuille « Mets Élan sur ton écran d'accueil ». `coach` : prénom du coach (élève suivi), pour rappeler que son lien ramène
 * toujours ici ; null en solo et chez le coach.
 * @param {{ open: boolean, onClose: () => void, coach: string|null }} p
 */
export function InstallSheet({ open, onClose, coach }) {
  const way = useInstallWay(), ns = useWorld().ns, real = isLinked(ns);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Vue : le conseil du haut de l'accueil (link-tips.js) n'insiste pas avant trois jours.
  useEffect(() => { if (open) hush("icone", 3); }, [open]);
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
  const title = INSTALL_TITLE;
  if (real && way === "iphone") return html`<${Sheet} open=${open} onClose=${onClose} title=${title}>${open && html`<${RealIphone} ns=${ns} coach=${coach} />`}<//>`;
  const iphone = way === "iphone";
  const steps = iphone ? IPHONE_STEPS : way === "android" ? ANDROID_STEPS : null;
  // iPhone sans compte : 1 copier le suivi, 2 à 4 les gestes de Safari, 5 le coller dans l'app de l'icône.
  const first = iphone ? 1 : 0;
  return html`<${Sheet} open=${open} onClose=${onClose} title=${title}>
    <p class="sub install-lead">${way === "deja"
      ? `C'est déjà fait${NB}: tu as ouvert ${APP_NAME} depuis ton écran d'accueil.`
      : way === "ordi"
        ? `Sur un ordinateur, ajoute cette page à tes favoris pour la retrouver. Sur ton téléphone, ${ns === "pro" ? `ouvre ${APP_NAME}, touche «${NB}J'ai déjà un compte${NB}»` : "ouvre le même lien"} et ajoute ${APP_NAME} à ton écran d'accueil.`
        : iphone
          ? `Sur iPhone, l'icône ouvre une app à part${NB}: ton suivi n'y passe pas tout seul. Copie-le d'abord, ajoute l'icône, puis colle-le dedans. Deux minutes, une seule fois.`
          : `${installWhy(ns, coach)} Tu l'ouvres d'un geste, comme une app.`}</p>
    ${way === "bouton" && html`<${Button} kind="primary" size="l" block icon="smartphone" loading=${busy} onClick=${install}>Installer ${APP_NAME}<//>`}
    ${steps && html`<ol class="install-steps">
      ${iphone && html`<${Step} key="copier" n=${1}>
        <span class="grow stack" style="--gap:10px"><span>Copie ton suivi${NB}: tout ce que tu as noté ici.</span>${open && html`<${CopySuivi} />`}</span><//>`}
      ${steps.map((s, i) => html`<${Step} key=${i} n=${i + 1 + first} icon=${s.icon}><span class="grow">${s.text}</span><//>`)}
      ${iphone && html`<${Step} key="coller" n=${steps.length + 2} icon="download">
        <span class="grow">${`Ouvre ${APP_NAME} depuis l'icône, puis touche «${NB}Coller mon suivi${NB}».`}</span><//>`}
    </ol>`}
    ${iphone && html`<div class="mt12"><${Notice} tone="info" icon="info">
      ${`Ensuite, note tout depuis l'icône${NB}: ce que tu notes dans Safari n'y passe plus. Tant que ce n'est pas fait, ton suivi reste ici, dans Safari.`}<//></div>`}
    ${coach && way !== "deja" && html`<div class="mt12"><${Notice} tone="neutral" icon="info">
      ${iphone
        ? `Tu ne retrouves plus ton app${NB}? Rouvre le lien envoyé par ${coach}${NB}: ce que tu as noté dans Safari y est gardé.`
        : `Tu ne retrouves plus ton app${NB}? Rouvre le lien envoyé par ${coach}${NB}: tout ce que tu as noté est gardé${real ? "" : " sur ce téléphone"}.`}<//></div>`}
  <//>`;
}

/**
 * Sur un iPhone, avec un vrai compte : trois gestes, et tout est déjà dans l'icône. Le lien de connexion sert de secours (icône ouverte
 * vide), ou de premier geste quand le navigateur ne passe rien à l'icône. Il est préparé à l'ouverture : la copie, elle, doit partir du doigt.
 * @param {{ ns: 'pro'|'suivi', coach: string|null }} p
 */
function RealIphone({ ns, coach }) {
  const toast = useToast();
  const [link, setLink] = useState(/** @type {string|null} */ (null));
  const [shown, setShown] = useState(false);
  useEffect(() => { let on = true; void iconPass().then(s => { if (on) setLink(s ? passLink(s) : ""); }); return () => { on = false; }; }, [ns]);
  const app = inAppBrowser(), auto = iconFollows();
  const copy = async () => {
    if (!link) return;
    if (await copyText(link)) toast(`Lien copié${NB}: colle-le dans l'app de l'icône.`, { tone: "ok", icon: "copy" }); else setShown(true);
  };
  const give = html`<${Button} kind=${auto ? "secondary" : "primary"} size=${auto ? "s" : "m"} icon="copy" loading=${link === null} disabled=${link === ""} onClick=${copy}>Copier mon lien<//>
    ${link === "" && html`<span class="small muted">Il faut du réseau, une seconde. Referme cette page, puis réessaie.</span>`}
    ${shown && html`<span class="small wrap-any" style="user-select:all;-webkit-user-select:all">${link}</span>`}`;
  if (app) {
    return html`<p class="sub install-lead">${`${app === "cette app" ? "Tu n'es pas dans Safari." : `Tu es dans ${app}.`} L'icône s'ajoute depuis Safari${NB}: copie ton lien, ouvre Safari, colle-le dans la barre d'adresse.`}</p>
      <div class="stack" style="--gap:8px">${give}</div>`;
  }
  return html`
    <p class="sub install-lead">${`${installWhy(ns, coach)} ${auto ? `Trois gestes, une seule fois${NB}: ${ns === "pro" ? "ton espace" : "ton suivi"} sera déjà dedans.` : "Une seule fois : copie ton lien, ajoute l'icône, puis colle-le dedans."}`}</p>
    <ol class="install-steps">
      ${!auto && html`<${Step} key="lien" n=${1}><span class="grow stack" style="--gap:10px"><span>Copie ton lien.</span>${give}</span><//>`}
      ${IPHONE_STEPS.map((s, i) => html`<${Step} key=${i} n=${i + (auto ? 1 : 2)} icon=${s.icon}><span class="grow">${s.text}</span><//>`)}
      ${!auto && html`<${Step} key="coller" n=${IPHONE_STEPS.length + 2} icon="arrow-right"><span class="grow">${`Ouvre ${APP_NAME} depuis l'icône, puis colle ton lien.`}</span><//>`}
    </ol>
    ${/* Rare : l'icône s'ouvre sur l'accueil d'Élan. Replié : personne n'a à le comprendre avant. */ auto && html`<div class="mt12"><${Collapsible} title=${`L'icône s'ouvre sans ${ns === "pro" ? "ton espace" : "ton suivi"}${NB}?`}>
      ${ns === "pro" ? html`<p class="sub" style="margin:0">Dans l'icône, touche «${NB}J'ai déjà un compte${NB}», puis connecte-toi.</p>`
        : html`<div class="stack" style="--gap:10px"><p class="sub" style="margin:0">Copie ce lien. Dans l'icône, touche «${NB}J'ai un coach${NB}», puis colle-le.</p>${give}</div>`}<//></div>`}`;
}
