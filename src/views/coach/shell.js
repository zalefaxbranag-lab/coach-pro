// @ts-check
/* Coquille de l'espace coach : barre latérale (large) ou onglets du bas (téléphone), routes, barrière d'erreur
   par écran (un écran en panne n'empêche jamais de changer d'onglet). */
import { html, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { useWorld } from "../../lib/store.js";
import { useLeaveToasts } from "../../ui/screen.js";
import { initials, cap } from "../../lib/format.js";
import { ErrorBoundary, SideNav, TabBar, Empty } from "../../ui/components.js";
import { lazy } from "../../ui/lazy.js";
import "../../ui/icon-food.js";
import { useCoachBadges } from "./badges.js";
import { QueueView } from "./queue.js";
import { ClientsView } from "./clients.js";
import { ClientView } from "./client.js";
import { CheckinFlow } from "./checkin.js";
import { AutopilotView } from "./autopilot.js";
import { ProgramsView } from "./programs.js";
import { ProgramEditor } from "./editor.js";
import { AssignView } from "./assign.js";
import { ActivityView } from "./activity.js";
import { CoachSettings } from "./settings.js";
import { InviteView } from "./invite.js";
import { CoachElan } from "./elan.js";

const ImportView = lazy("importer", () => import("./import.js"), m => m.ImportView);

/** Plusieurs élèves : « élèves », « clients », « athlètes ». @param {string|undefined} word */
export const wordPlural = word => `${word || "élève"}s`;

/** @param {{ base: string }} props */
export function CoachShell({ base }) {
  const w = useWorld();
  const nav = useNav();
  const badges = useCoachBadges();
  // Un message ne suit pas le coach d'un écran à l'autre (RC1-24), comme chez l'élève.
  useLeaveToasts(nav.path);
  const rest = nav.path.startsWith(base) ? nav.path.slice(base.length) : "";
  const segs = rest.split("/").filter(Boolean);
  const [a = "", b = ""] = segs;
  /** @type {any} */
  let view = null;
  let tab = "queue";
  // On fabrique ou on envoie quelque chose : son bouton prend le bas de l'écran, la barre d'onglets s'efface, « Retour » reste.
  const task = ["bilans", "inviter", "importer", "programme", "assigner"].includes(a);
  if (a === "") view = html`<${QueueView} base=${base} />`;
  else if (a === "eleves") { tab = "eleves"; view = html`<${ClientsView} base=${base} />`; }
  else if (a === "eleve" && b) { tab = "eleves"; view = html`<${ClientView} base=${base} key=${b} />`; }
  else if (a === "inviter") { tab = "eleves"; view = html`<${InviteView} base=${base} />`; }
  else if (a === "bilans") view = html`<${CheckinFlow} base=${base} />`;
  else if (a === "gere") view = html`<${AutopilotView} base=${base} />`;
  else if (a === "elan") view = html`<${CoachElan} base=${base} />`;
  else if (a === "programmes") { tab = "programmes"; view = html`<${ProgramsView} base=${base} page=${b} />`; }
  else if (a === "programme" && b) { tab = "programmes"; view = html`<${ProgramEditor} base=${base} key=${b} />`; }
  else if (a === "importer") { tab = "programmes"; view = html`<${ImportView} base=${base} />`; }
  else if (a === "assigner" && b) { tab = "programmes"; view = html`<${AssignView} base=${base} key=${b} />`; }
  else if (a === "activite") { tab = "activite"; view = html`<${ActivityView} base=${base} page=${b} />`; }
  else if (a === "moi") { tab = "moi"; view = html`<${CoachSettings} base=${base} page=${b} />`; }
  else view = html`<${GoTo} to=${base} />`;
  const coach = w.coach;
  const tabs = [
    { id: "queue", label: "Aujourd'hui", icon: "house", badge: badges.queue || null },
    { id: "eleves", label: cap(wordPlural(coach?.word)), icon: "users" },
    { id: "programmes", label: "Programmes", icon: "clipboard-list" },
    { id: "activite", label: "Paiements", icon: "wallet", badge: badges.activity || null },
    { id: "moi", label: "Moi", icon: "user" },
  ];
  /** @param {string} id */
  const select = id => {
    const to = id === "queue" ? base : `${base}/${id}`;
    if (to !== nav.path) nav.go(to, { replace: true });
  };
  if (!coach) return html`<div class="shell"><div class="shell-main"><${Empty} icon="user" title="Aucun coach dans cet espace" /></div></div>`;
  return html`<div class="shell ca-shell">
    <${SideNav} brand=${{ mark: initials(coach.firstName, coach.lastName), name: `${coach.firstName} ${coach.lastName}`.trim() }}
      tabs=${tabs} active=${tab} onSelect=${select} />
    <div class=${task ? "shell-main" : "shell-main tabbed"}>
      <${ErrorBoundary} key=${nav.path} where=${`coach:${a || "a-traiter"}`} onReset=${() => nav.go(base, { replace: true })}>${view}<//>
      ${!task && html`<${TabBar} tabs=${tabs} active=${tab} onSelect=${select} />`}
    </div>
  </div>`;
}

/** @param {{ to: string }} props */
function GoTo({ to }) {
  const nav = useNav();
  useEffect(() => { nav.go(to, { replace: true }); }, [to]);
  return null;
}
