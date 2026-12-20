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
import { DemoTop } from "./views/shared/demo-bar.js";
import { LiveRunner } from "./views/shared/live-controls.js";
import { Space } from "./views/shared/spaces.js";
import { CoachShell } from "./views/coach/shell.js";
import { StudentShell } from "./views/student/shell.js";
import { SoloOnboarding } from "./views/student/onboarding.js";
import { InviteLanding } from "./views/shared/invite-link.js";
import { registerSW } from "./lib/update.js";

/** @param {HTMLElement} root */
export function start(root) {
  applyTheme();
  watchSystemTheme();
  installErrorLog();
  render(html`<${HashNav} root="/"><${Router} /><//>`, root);
  registerSW();
}

function Router() {
  const nav = useNav();
  const seg = nav.path.split("/")[1] || "";
  /** @type {any} */
  let content;
  if (seg === "") content = html`<${Screen} noTabs><${Entry} /><//>`;
  else if (seg === "mentions") content = html`<${Screen} noTabs><${Legal} /><//>`;
  else if (seg === "presentation") content = html`<${Presentation} />`;
  else if (seg === "rejoindre") content = html`<${Screen} noTabs><${InviteLanding} /><//>`;
  else if (seg === "coach") {
    content = html`<${Space} ns="demo"><${Screen}>
      <${LiveRunner} />
      <${DemoTop} where="coach" />
      <div class="space-body"><${CoachShell} base="/coach" /></div>
    <//><//>`;
  } else if (seg === "eleve") {
    content = html`<${Space} ns="demo"><${Screen}>
      <${LiveRunner} />
      <${DemoTop} where="eleve" />
      <div class="space-body"><${StudentShell} base="/eleve" mode="demo" /></div>
    <//><//>`;
  } else if (seg === "solo") {
    content = html`<${Space} ns="solo" fallback=${html`<${Screen} noTabs><${SoloOnboarding} base="/solo" /><//>`}>
      <${Screen}><div class="space-body"><${StudentShell} base="/solo" mode="solo" /></div><//>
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
