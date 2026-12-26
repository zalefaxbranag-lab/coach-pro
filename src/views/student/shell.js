// @ts-check
/* Coquille de l'app élève (démo et solo) : onglets, routes, barrière d'erreur par écran. Un élève invité qui n'a pas
   encore rejoint voit l'accueil (JoinFlow) ; un élève dont le suivi est terminé, l'écran de fin (EndedView) ;
   pendant une séance guidée, un bilan, la forme du jour ou une dictée, les onglets s'effacent. */
import { html, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { useWorld } from "../../lib/store.js";
import { ErrorBoundary, SideNav, TabBar, Empty } from "../../ui/components.js";
import { useLeaveToasts } from "../../ui/screen.js";
import { lazy } from "../../ui/lazy.js";
import "../../ui/icon-food.js";
import { initials } from "../../lib/format.js";
import { TodayView } from "./today.js";
import { ReadinessView } from "./readiness.js";
import { SessionsView } from "./sessions.js";
import { SessionRunner } from "./session.js";
import { ProgressView } from "./progress.js";
import { ThreadView } from "./thread.js";
import { WeeklyView } from "./weekly.js";
import { StudentSettings, EndedView } from "./settings.js";
import { PrivacyView } from "./privacy.js";
import { CycleView } from "./cycle.js";
import { HealthView } from "./health.js";
import { JoinFlow } from "./onboarding.js";
import { nutritionModeOf } from "../../engine/index.js";
import { useWaitingMeals } from "./meal-reader.js";

/* Les réponses toutes prêtes, la lecture d'une dictée et la nutrition pèsent lourd : à part du reste (ui/lazy.js). */
const AssistantView = lazy("assistant", () => import("./assistant.js"), m => m.AssistantView);
const DictationView = lazy("dictee", () => import("./dictation.js"), m => m.DictationView);
const NutritionView = lazy("nutrition", () => import("./nutrition.js"), m => m.NutritionView);

/** @param {{ base: string, mode: 'demo'|'suivi'|'solo' }} props */
export function StudentShell({ base, mode }) {
  const w = useWorld();
  const nav = useNav();
  // Un toast ne suit pas l'élève d'un écran à l'autre (EQ-21).
  useLeaveToasts(nav.path);
  const me = w.clients.find(c => c.id === w.me.clientId) || null;
  // Une photo de repas prise sans réseau se lit dès qu'il revient, quel que soit l'écran.
  useWaitingMeals(me ? me.id : "");
  if (!me) {
    return html`<div class="shell"><div class="shell-main"><div class="scroll"><div class="page top-safe">
      <${Empty} icon="user" title="Aucun profil élève" text="Choisis un élève dans le menu de la démo." />
    </div></div></div></div>`;
  }
  if (mode !== "solo" && me.invite && !me.invite.joinedAt) {
    return html`<div class="shell"><div class="shell-main">
      <${ErrorBoundary} key=${`join-${me.id}`} where="eleve:accueil"><${JoinFlow} base=${base} clientId=${me.id} /><//>
    </div></div>`;
  }
  const rest = nav.path.startsWith(base) ? nav.path.slice(base.length) : "";
  const [a = "", b = ""] = rest.split("/").filter(Boolean);
  // Suivi terminé (K2) : plus d'app de suivi, l'historique continue dans l'espace solo. Le fil, lui, se relit (une notification y mène).
  if (mode !== "solo" && me.status === "termine") {
    return html`<div class="shell"><div class="shell-main">
      <${ErrorBoundary} key=${`fin-${me.id}-${a}`} where="eleve:fin">${a === "fil" ? html`<${ThreadView} base=${base} mode=${mode} over />` : html`<${EndedView} base=${base} />`}<//>
    </div></div>`;
  }
  const p = { base, mode };
  /** @type {any} */
  let view = null;
  let tab = "today";
  let immersive = false, task = false; // `task` : on remplit quelque chose jusqu'au bout ; la barre du bas s'efface, « Retour » reste
  if (a === "") view = html`<${TodayView} ...${p} />`;
  else if (a === "forme") { task = true; view = html`<${ReadinessView} ...${p} />`; }
  else if (a === "dicter") { task = true; view = html`<${DictationView} ...${p} />`; }
  else if (a === "seances") { tab = "seances"; view = html`<${SessionsView} ...${p} part=${b} />`; }
  else if (a === "seance" && b) { tab = "seances"; immersive = true; view = html`<${SessionRunner} ...${p} key=${b} />`; }
  else if (a === "nutrition") { tab = "nutrition"; view = html`<${NutritionView} ...${p} part=${b} />`; }
  else if (a === "progres") { tab = "progres"; view = html`<${ProgressView} ...${p} part=${b} />`; }
  else if (a === "fil") { tab = "fil"; view = html`<${ThreadView} ...${p} />`; }
  else if (a === "assistant") { tab = "fil"; view = html`<${AssistantView} ...${p} />`; }
  else if (a === "bilan") { task = true; view = html`<${WeeklyView} ...${p} />`; }
  else if (a === "moi") { tab = "moi"; view = html`<${StudentSettings} ...${p} part=${b} />`; }
  else if (a === "confidentialite") { tab = "moi"; view = html`<${PrivacyView} ...${p} />`; }
  else if (a === "cycle") { tab = "moi"; view = html`<${CycleView} ...${p} />`; }
  else if (a === "sante") { tab = "moi"; view = html`<${HealthView} ...${p} />`; }
  else view = html`<${GoTo} to=${base} />`;
  const coach = w.coach;
  const unread = coach ? w.messages.filter(m => m.clientId === me.id && m.from === "coach" && !m.seenAt && !m.hiddenAt).length : 0;
  const tabs = /** @type {import("../../ui/components.js").TabDef[]} */ ([
    { id: "today", label: "Aujourd'hui", icon: "house" },
    { id: "seances", label: "Séances", icon: "dumbbell" },
    nutritionModeOf(me) !== "aucune" && { id: "nutrition", label: "Nutrition", icon: "utensils" },
    { id: "progres", label: "Progrès", icon: "trending-up" },
    coach ? { id: "fil", label: "Messages", icon: "message-circle", badge: unread || null } : { id: "fil", label: "Assistant", icon: "sparkles" },
  ].filter(Boolean));
  // « Moi » : dans la barre latérale sur un grand écran, en haut à droite des pages sur un téléphone (me-button.js).
  const side = [...tabs, { id: "moi", label: "Moi", icon: "user" }];
  /** @param {string} id */
  const select = id => {
    const to = id === "today" ? base : `${base}/${id === "fil" && !coach ? "assistant" : id}`;
    if (to !== nav.path) nav.go(to, { replace: true });
  };
  const brand = coach
    ? { mark: initials(coach.firstName, coach.lastName), name: `Avec ${coach.firstName}` }
    : { mark: initials(me.firstName, me.lastName), name: me.firstName };
  return html`<div class="shell">
    ${!immersive && html`<${SideNav} brand=${brand} tabs=${side} active=${tab} onSelect=${select} />`}
    <div class=${immersive || task ? "shell-main" : "shell-main tabbed"}>
      <${ErrorBoundary} key=${nav.path} where=${`eleve:${a || "aujourdhui"}`} onReset=${() => nav.go(base, { replace: true })}>${view}<//>
      ${!immersive && !task && html`<${TabBar} tabs=${tabs} active=${tab} onSelect=${select} />`}
    </div>
  </div>`;
}

/** @param {{ to: string }} props */
function GoTo({ to }) {
  const nav = useNav();
  useEffect(() => { nav.go(to, { replace: true }); }, [to]);
  return null;
}
