// @ts-check
/* Démarrage : thème, barrières d'erreur, routes, service worker. Routes :
   #/  accueil · #/coach/… espace coach (démo) · #/eleve/… app élève (démo) · #/solo/… entraînement seul (réel)
   #/presentation  coach + téléphone côte à côte · #/mentions · #/rejoindre?i=…  lien d'invitation (QR code) */
import { html, render, useEffect } from "./lib/html.js";
import { HashNav, useNav } from "./lib/nav.js";
import { logError } from "./lib/store.js";
import { applyTheme, watchSystemTheme } from "./ui/theme.js";
import { ErrorBoundary } from "./ui/components.js";
import { Screen } from "./ui/screen.js";
import { Entry } from "./views/shared/entry.js";
import { Legal } from "./views/shared/legal.js";
import { Presentation } from "./views/shared/presentation.js";
import { DemoTop, TrialTop } from "./views/shared/demo-bar.js";
import { Space, DemoAge, rememberSpace } from "./views/shared/spaces.js";
import { CoachShell } from "./views/coach/shell.js";
import { StudentShell } from "./views/student/shell.js";
import { SoloOnboarding } from "./views/student/onboarding.js";
import { InviteLanding } from "./views/shared/invite-link.js";
import { registerSW } from "./lib/update.js";
import { TabGuard, usePassive, installAppAlerts } from "./ui/app-overlays.js";

/** @param {HTMLElement} root */
export function start(root) {
  applyTheme();
  watchSystemTheme();
  installErrorLog();
  installAppAlerts();
  render(html`<${HashNav} root="/"><${App} /><//>`, root);
  registerSW();
}

/** Routes qui affichent un espace : un seul onglet l'écrit à la fois (src/lib/store.js). */
const SPACE_ROUTES = new Set(["coach", "eleve", "solo", "presentation"]);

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
  /** @type {any} */
  let content;
  if (seg === "") content = html`<${Screen} noTabs><${Entry} /><//>`;
  else if (seg === "mentions") content = html`<${Screen} noTabs><${Legal} /><//>`;
  else if (seg === "presentation") content = html`<${Presentation} />`;
  else if (seg === "rejoindre") content = html`<${Screen} noTabs class="text-scale"><${InviteLanding} /><//>`;
  else if (seg === "coach") {
    content = html`<${Space} ns="demo"><${Screen}>
      <${DemoTop} where="coach" />
      <${DemoAge} where="coach" />
      <div class="space-body"><${CoachShell} base="/coach" /></div>
    <//><//>`;
  } else if (seg === "eleve") {
    // text-scale : taille du texte choisie par l'élève (Moi → Affichage, ED-13), espaces élève seulement.
    content = html`<${Space} ns="demo"><${Screen} class="text-scale">
      <${DemoTop} where="eleve" />
      <${DemoAge} where="eleve" />
      <div class="space-body"><${StudentShell} base="/eleve" mode="demo" /></div>
    <//><//>`;
  } else if (seg === "solo") {
    content = html`<${Space} ns="solo" fallback=${html`<${Screen} noTabs class="text-scale"><${SoloOnboarding} base="/solo" /><//>`}>
      <${Screen} class="text-scale">
        <${TrialTop} />
        <div class="space-body"><${StudentShell} base="/solo" mode="solo" /></div>
      <//>
    <//>`;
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
