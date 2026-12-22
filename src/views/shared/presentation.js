// @ts-check
/* Mode présentation (écran large) : l'espace coach à gauche, le téléphone de l'élève à droite, un seul état partagé.
   Chaque volet a sa propre navigation (en mémoire) et son propre cadre pour les feuilles et les toasts. */
import { html, useState, useRef, useLayoutEffect } from "../../lib/html.js";
import { useNav, MemoryNav } from "../../lib/nav.js";
import { useWorld } from "../../lib/store.js";
import { APP_NAME } from "../../config.js";
import { deNom } from "../../engine/words.js";
import { Screen } from "../../ui/screen.js";
import { Icon } from "../../ui/icons.js";
import { ErrorBoundary, Button } from "../../ui/components.js";
import { CoachShell } from "../coach/shell.js";
import { StudentShell } from "../student/shell.js";
import { Space } from "./spaces.js";
import { LiveBar, LiveFollow, Presenting } from "./live-controls.js";
import { pickStudent } from "./demo-bar.js";
import { useWindowWidth } from "./window.js";

const PHONE_W = 417, PHONE_H = 876;

export function Presentation() {
  const width = useWindowWidth();
  const nav = useNav();
  if (width < 1100) {
    return html`<${Screen} noTabs><div class="scroll"><div class="entry narrow-note">
      <div class="app-logo" aria-hidden="true">é</div>
      <h1 class="h2">Le mode présentation demande un grand écran</h1>
      <p class="sub" style="margin:0">Sur un ordinateur (fenêtre d'au moins 1100 pixels de large), tu vois l'espace coach et le téléphone de l'élève côte à côte, en direct.</p>
      <div class="stack" style="--gap:10px">
        <${Button} kind="primary" icon="clipboard-list" block onClick=${() => nav.go("/coach", { replace: true })}>Ouvrir l'espace coach<//>
        <${Button} kind="secondary" icon="smartphone" block onClick=${() => nav.go("/eleve", { replace: true })}>Ouvrir l'app élève<//>
      </div>
    </div></div><//>`;
  }
  return html`<${Space} ns="demo"><${Stage} /><//>`;
}

function Stage() {
  const w = useWorld();
  const nav = useNav();
  const right = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [scale, setScale] = useState(0.8);
  useLayoutEffect(() => {
    const el = right.current;
    if (!el) return undefined;
    const fit = () => {
      const h = el.clientHeight - 28 - 120; // marges + légende + barre du direct
      const wv = el.clientWidth - 48;
      setScale(Math.max(0.5, Math.min(1, h / PHONE_H, wv / PHONE_W)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const student = w.clients.find(c => c.id === w.me.clientId) || w.clients[0];
  const coach = w.coach;
  const students = [...w.clients].filter(c => c.status !== "termine").sort((a, b) => a.firstName.localeCompare(b.firstName, "fr"));
  return html`<div class="present">
    <div class="present-left">
      <div class="present-head">
        <div class="brand"><span class="app-logo s" aria-hidden="true">é</span>${APP_NAME}
          <span class="demo-ribbon"><i aria-hidden="true"></i>Démo · données fictives</span></div>
        <div class="hstack" style="--gap:8px">
          <label class="sr-only" for="present-student">Élève affiché sur le téléphone</label>
          <select id="present-student" class="present-select" value=${student?.id || ""}
            onChange=${(/** @type {any} */ e) => pickStudent(e.currentTarget.value)}>
            ${students.map(c => html`<option key=${c.id} value=${c.id}>${c.firstName} ${c.lastName}</option>`)}
          </select>
          <button type="button" class="present-btn" onClick=${() => nav.go("/coach")}><${Icon} name="x" />Quitter</button>
        </div>
      </div>
      <div class="pane">
        <${Screen}>
          <${MemoryNav} start="/coach">
            <${ErrorBoundary} where="presentation:coach"><${CoachShell} base="/coach" /><//>
          <//>
        <//>
      </div>
    </div>
    <div class="present-right" ref=${right}>
      <div class="present-caption"><span class="live-dot" aria-hidden="true"></span>
        ${student ? `App ${deNom(student.firstName)}, élève ${deNom(coach?.firstName || "ton coach")}` : "App élève"} · même instant</div>
      <div class="phone-wrap" style=${`width:${Math.round(PHONE_W * scale)}px;height:${Math.round(PHONE_H * scale)}px`}>
        <div class="phone" style=${`transform:scale(${scale});transform-origin:top left`}>
          <div class="glass">
            <${Screen}>
              <${Presenting.Provider} value=${true}>
                <${MemoryNav} start="/eleve" key=${student?.id || "aucun"}>
                  <${LiveFollow} base="/eleve" />
                  <${ErrorBoundary} where="presentation:eleve"><${StudentShell} base="/eleve" mode="demo" /><//>
                <//>
              <//>
            <//>
          </div>
          <div class="island" aria-hidden="true"></div>
        </div>
      </div>
      <${LiveBar} />
    </div>
  </div>`;
}
