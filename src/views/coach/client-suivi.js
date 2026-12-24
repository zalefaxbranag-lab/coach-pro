// @ts-check
/* Fiche élève, onglet « Suivi » : où en est cette personne (docs/SIMPLE.md). Sa semaine en sept pastilles et une phrase ; aujourd'hui, une
   ligne par chose notée ; ce que l'app a changé, trois lignes au plus ; puis ses progrès et ses séances passées, chacun sa page. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo, fmtShort } from "../../lib/dates.js";
import { cap, plural } from "../../lib/format.js";
import { absenceKnown, agendaFor, coachCycleView, decisionTitle, programFor, receiptsFor, undoDecision, weekGoal } from "../../engine/index.js";
import { Button, Empty } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { useReveal } from "../../ui/reveal.js";
import { Line, TodaySection, WeekStrip, decIcon } from "./client-today.js";
import { pastOf } from "./client-sessions.js";
import { trendsSay } from "./client-trends.js";
import { minuteOf } from "./queue-data.js";
import { asSeenBy } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {ReturnType<typeof receiptsFor>[number]} Receipt */

/** Les derniers changements montrés d'emblée. */
const FEW = 3;

/** La semaine en une carte : sept pastilles, le compte, et sa page au toucher. @param {{ w: World, client: Client, now: number, onPage: (page: string) => void }} p */
function WeekCard({ w, client, now, onPage }) {
  const k = minuteOf(now), ag = useMemo(() => agendaFor(w, client.id, now), [w, client.id, k]), goal = useMemo(() => weekGoal(w, client.id, now), [w, client.id, k]);
  if (!ag) return null;
  const resting = client.status === "en_pause" || client.status === "termine";
  // Rien de fait parce que tout est encore à venir : « 3 séances prévues », pas un zéro.
  const said = resting || !goal || !goal.text ? "" : !goal.done && goal.of && goal.ahead === goal.of ? `${plural(goal.of, "séance")} prévue${goal.of > 1 ? "s" : ""}` : goal.said;
  return html`<div class="card pad ca-week">
    <button type="button" class="ca-week-h" onClick=${() => { haptic("tap"); onPage("semaine"); }}>
      <span class="grow"><span class="title">Sa semaine</span>${said && html`<span class="subline tnum">${cap(said)}</span>`}</span><${Icon} name="chevron-right" class="chev" />
    </button>
    <${WeekStrip} ag=${ag} label="Sa semaine" known=${(/** @type {string} */ d) => absenceKnown(w, client.id, d)} />
  </div>`;
}

/** Un changement fait par l'app : quoi, et quand. Le toucher dit pourquoi, et l'annule s'il se défait encore. @param {{ r: Receipt, first: string, now: number, onUndo: () => void }} p */
function Change({ r, first, now, onUndo }) {
  const [open, setOpen] = useState(false), box = useReveal(open, { atMount: false });
  const d = r.decision, off = d.status === "annulee";
  return html`<li class=${`ca-did${off ? " off" : ""}`} ref=${box}>
    <button type="button" class="row" aria-expanded=${String(open)} onClick=${() => { haptic("tick"); setOpen(!open); }}>
      <span class="tile neutral" aria-hidden="true"><${Icon} name=${decIcon(d.kind)} /></span>
      <span class="grow stack" style="--gap:2px"><span class="title ca-dec-title wrap-any">${decisionTitle(d)}</span><span class="subline">${off ? "Annulé" : cap(fmtAgo(d.at, now))}</span></span>
      <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
    </button>
    ${open && html`<div class="ca-did-why">
      <p class="small sub wrap-any">${asSeenBy(r.text, first)}</p>
      ${d.rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${d.rule}</span></p>`}
      ${r.canUndo && html`<${Button} kind="secondary" size="s" icon="undo-2" label=${`Annuler ce changement : ${decisionTitle(d)}`} onClick=${onUndo}>Annuler ce changement<//>`}
    </div>`}
  </li>`;
}

/** « Ce qui a changé » : les gestes de l'app depuis sept jours. Aucun : rien. @param {{ w: World, client: Client, now: number }} p */
export function Changes({ w, client, now }) {
  const toast = useToast();
  const [all, setAll] = useState(false);
  const list = useMemo(() => receiptsFor(w, client.id, now, { by: "coach" }), [w, client.id, minuteOf(now)]);
  if (!list.length) return null;
  /** @param {import("../../lib/types.js").Decision} d */
  const undo = d => {
    const token = store.update(`Annuler : ${decisionTitle(d)}`, x => undoDecision(x, { decisionId: d.id, by: "coach" }, Date.now()));
    if (!token) { toast("Ce changement ne peut plus être annulé.", { tone: "danger" }); return; }
    haptic("success");
    toast("Changement annulé : tout est comme avant.", { tone: "ok", undo: () => store.revert(token) });
  };
  const shown = all ? list : list.slice(0, FEW);
  return html`<section class="ca-sec2">
    <h2 class="ca-sec2-h">Ce qui a changé</h2>
    <ul class="list">${shown.map(r => html`<${Change} key=${r.decision.id} r=${r} first=${client.firstName} now=${now} onUndo=${() => undo(r.decision)} />`)}</ul>
    ${list.length > shown.length && html`<button type="button" class="btn ghost ca-more-btn" onClick=${() => { haptic("tick"); setAll(true); }}>Voir les ${list.length} changements</button>`}
  </section>`;
}

/**
 * L'onglet « Suivi ». `waiting` : invitation pas encore ouverte ; `far` : son app est sur un autre téléphone, rien n'en arrive.
 * `busy` : le haut de la fiche a déjà son bouton plein.
 * @param {{ w: World, client: Client, now: number, base: string, waiting: boolean, far: boolean, busy?: boolean, onOpen: (date: string, logId: string) => void, onPage: (page: string) => void }} props
 */
export function SuiviTab({ w, client, now, base, waiting, far, busy = false, onOpen, onPage }) {
  const nav = useNav();
  const first = client.firstName || "Ton élève", k = minuteOf(now);
  const past = useMemo(() => pastOf(w, client, now), [w, client.id, k]), cycle = coachCycleView(w, client.id, now);
  const say = useMemo(() => (waiting || far ? "" : trendsSay(w, client, now)), [w, client.id, k, waiting, far]);
  const today = html`<${TodaySection} w=${w} client=${client} now=${now} waiting=${waiting} onOpen=${onOpen} onPage=${onPage} />`;
  const more = (past.length > 0 || !!say) && html`<ul class="list ca-lines">
    ${say && html`<${Line} icon="trending-up" title="Ses progrès" sub=${say} onClick=${() => onPage("tendances")} />`}
    ${past.length > 0 && html`<${Line} icon="calendar-check" title="Séances passées" sub=${`${plural(past.length, "séance")}, la dernière ${fmtShort(past[0].date)}`} onClick=${() => onPage("passees")} />`}
  </ul>`;
  // Pas encore de programme : une phrase, et le seul geste utile. Suivi terminé : son historique suffit.
  if (!programFor(w, client.id)) return html`<div class="ca-tabbody">
    ${client.status !== "termine" && html`<${Empty} icon="clipboard-list" title=${`${first} n'a pas encore de programme`} text=${waiting ? "Choisis-en un : sa première séance l'attendra à son arrivée." : "Choisis-en un : sa semaine s'affichera ici."}
      action=${html`<${Button} kind=${busy ? "soft" : "primary"} icon="plus" onClick=${() => nav.go(`${base}/programmes?pour=${encodeURIComponent(client.id)}`)}>Choisir un programme<//>`} />`}
    ${!waiting && today}${more}
  </div>`;
  return html`<div class="ca-tabbody">
    ${!waiting && !far && client.status !== "termine" && html`<${WeekCard} w=${w} client=${client} now=${now} onPage=${onPage} />`}
    ${today}
    ${cycle && !waiting && html`<p class="small muted ca-cycle"><${Icon} name="circle-dot" class="ca-inline" />${cycle.label}</p>`}
    ${!waiting && html`<${Changes} w=${w} client=${client} now=${now} />`}
    ${more}
  </div>`;
}
