// @ts-check
/* Démarrage : thème, barrières d'erreur, routes, service worker. Routes :
   #/  accueil · #/pro/… l'espace d'un coach · #/suivi/… l'app de son élève (deux comptes reliés) · #/solo/… sans coach
   #/coach/… et #/eleve/… la démo · #/presentation  les deux côte à côte · #/mentions
   #/creer, #/connexion, #/secours, #/passage?k=…  le compte · #/rejoindre?k=…  le lien d'un coach (?v=… ou ?i=… : la démo) */
import { html, render, useEffect } from "./lib/html.js";
import { HashNav, useNav } from "./lib/nav.js";
import { logError } from "./lib/store.js";
import { applyTheme, watchSystemTheme } from "./ui/theme.js";
import { ErrorBoundary } from "./ui/components.js";
import { keepFullHeight } from "./ui/full-height.js";
import { Screen } from "./ui/screen.js";
import { Entry } from "./views/shared/entry.js";
import { rememberSpace } from "./views/shared/kept.js";
import { InviteHello } from "./views/shared/invite-hello.js";
import { ArrivalHello } from "./views/shared/arrival-hello.js";
import { realInvite } from "./lib/link.js";
import { lazy, partsOf, warm } from "./ui/lazy.js";
import { registerSW } from "./lib/update.js";
import { onPing } from "./lib/pings.js";
import { TabGuard, usePassive, installAppAlerts } from "./ui/app-overlays.js";

const CoachRoom = lazy("coach", () => import("./views/coach/room.js"), m => m.CoachRoom);
const StudentRoom = lazy("eleve", () => import("./views/student/room.js"), m => m.StudentRoom);
const InviteLanding = lazy("rejoindre", () => import("./views/shared/invite-link.js"), m => m.InviteLanding, InviteHello);
const Arrival = lazy("arrivee", () => import("./views/shared/arrival.js"), m => m.Arrival, ArrivalHello, { ownFail: true });
const AccountScreens = lazy("compte", () => import("./views/shared/account-screens.js"), m => m.AccountScreens);
const Presentation = lazy("presentation", () => import("./views/shared/presentation.js"), m => m.Presentation);
const Legal = lazy("mentions", () => import("./views/shared/legal.js"), m => m.Legal);

/** @param {HTMLElement} root */
export function start(root) {
  applyTheme();
  keepFullHeight();
  watchSystemTheme();
  installErrorLog();
  installAppAlerts();
  render(html`<${HashNav} root="/"><${App} /><//>`, root);
  // Première visite : tout le réseau va d'abord à ce qui s'affiche, puis au reste de l'app ; le hors-ligne s'installe après. Aux
  // suivantes, le service worker passe en premier : c'est lui qui applique une mise à jour au démarrage.
  const known = "serviceWorker" in navigator && !!navigator.serviceWorker.controller;
  if (known) registerSW();
  const first = partsOf(location.hash), late = new Promise(r => setTimeout(r, 60000)); // un téléchargement qui ne finit pas ne bloque pas le hors-ligne
  setTimeout(() => { Promise.race([warm(first.length ? first : ["coach", "eleve"]), late]).then(() => { if (!known) registerSW(); }); }, 60);
}

/** Routes qui affichent un espace : un seul onglet l'écrit à la fois (src/lib/store.js). */
const SPACE_ROUTES = new Set(["coach", "eleve", "solo", "presentation", "pro", "suivi"]);
const ACCOUNT_ROUTES = new Set(["creer", "connexion", "secours", "passage"]);

/** L'app ; figée sous « Ouvert dans un autre onglet » quand un autre onglet écrit l'espace affiché. */
function App() {
  const nav = useNav();
  const passive = usePassive();
  const lock = passive && SPACE_ROUTES.has(nav.path.split("/")[1] || "");
  return html`<div class="app-main" inert=${lock || undefined}><${Router} /></div>${lock && html`<${TabGuard} />`}`;
}

function Router() {
  const nav = useNav();
  const seg = nav.path.split("/")[1] || "";
  // Dernier espace ouvert : à la réouverture, l'accueil y ramène l'élève (lien d'invitation, solo) au lieu de la vitrine.
  useEffect(() => { rememberSpace(seg); }, [seg]);
  // Une notification touchée mène à ce qu'elle dit, app ouverte ou fermée.
  useEffect(() => onPing(to => nav.go(to)), []);
  /** @type {any} */
  let content;
  if (seg === "") content = html`<${Screen} noTabs><${Entry} /><//>`;
  else if (seg === "mentions") content = html`<${Screen} noTabs><${Legal} /><//>`;
  else if (seg === "presentation") content = html`<${Presentation} />`;
  else if (seg === "rejoindre") content = html`<${Screen} noTabs class="text-scale">${realInvite(nav.params) ? html`<${Arrival} key=${nav.params.k} />` : html`<${InviteLanding} />`}<//>`;
  else if (ACCOUNT_ROUTES.has(seg)) content = html`<${Screen} noTabs><${AccountScreens} page=${seg} /><//>`;
  else if (seg === "pro") content = html`<${CoachRoom} real />`;
  else if (seg === "suivi") content = html`<${StudentRoom} real />`;
  else if (seg === "coach") {
    content = html`<${CoachRoom} />`;
  } else if (seg === "eleve") {
    content = html`<${StudentRoom} />`;
  } else if (seg === "solo") {
    content = html`<${StudentRoom} solo />`;
  } else {
    content = html`<${Redirect} to="/" />`;
  }
  return html`<${ErrorBoundary} key=${seg} where=${seg || "accueil"} onReset=${() => nav.go("/", { replace: true })}>${content}<//>`;
}

/** @param {{ to: string }} props */
function Redirect({ to }) {
  const nav = useNav();
  useEffect(() => { nav.go(to, { replace: true }); }, []);
  return null;
}

/** Les erreurs hors rendu (gestionnaires, promesses) sont journalisées localement ; l'écran reste utilisable. */
function installErrorLog() {
  addEventListener("error", e => {
    const msg = String(e.message || "");
    if (/ResizeObserver loop/.test(msg)) return; // bénin
    if (e.filename && !e.filename.startsWith(location.origin)) return; // extension du navigateur
    logError("fenetre", e.error || msg);
  });
  addEventListener("unhandledrejection", e => { logError("promesse", e.reason); });
}
