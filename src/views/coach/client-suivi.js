// @ts-check
/* Fiche élève, onglet « Suivi » : où en est cette personne (docs/SIMPLE.md). Sa semaine en sept pastilles et une phrase ; aujourd'hui, une
   ligne par chose notée ; puis ce qui a changé, ses progrès et ses séances passées, une ligne et une page chacun. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo, fmtShort } from "../../lib/dates.js";
import { cap, plural } from "../../lib/format.js";
import { absenceKnown, agendaFor, coachCycleView, coachSwap, decisionTitle, programFor, receiptsFor, todayFor, undoDecision, weekGoal } from "../../engine/index.js";
import { exName } from "../../engine/words.js";
import { Button, Empty } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { useReveal } from "../../ui/reveal.js";
import { Line, TodaySection, WeekStrip, decIcon } from "./client-today.js";
import { pastOf } from "./client-sessions.js";
import { trendsSay } from "./client-trends.js";
import { minuteOf } from "./queue-data.js";
import { asSeenBy } from "./queue-logic.js";
import { farAway } from "./away.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {ReturnType<typeof receiptsFor>[number]} Receipt */

/**
 * Ce qui a changé ces sept jours, le plus récent d'abord : les gestes de l'app (reçus), et avant eux les exercices que sa séance
 * d'aujourd'hui remplace déjà sans reçu (elle n'est pas commencée). Un remplacement n'y est qu'une fois.
 * @param {World} w @param {Client} client @param {number} now
 * @returns {{ key: string, title: string, icon: string, at: number|null, why: string, rule?: string, off?: boolean, undo?: Receipt["decision"] }[]}
 */
export function changesOf(w, client, now) {
  const list = receiptsFor(w, client.id, now, { by: "coach" }), plan = farAway(w, client) ? null : todayFor(w, client.id, now);
  const told = new Set(list.map(r => r.decision.data || {}).map(d => `${d.date} ${d.itemId} ${d.to}`));
  const ahead = (plan ? plan.substitutions : []).filter(s => plan && !told.has(`${plan.date} ${s.itemId} ${s.to}`));
  return [
    ...ahead.map(s => ({ key: `ahead-${s.itemId}`, title: `${exName(s.from)} → ${s.toName}`, icon: decIcon("exercice_remplace"), at: null, why: coachSwap(w, client, plan ? plan.date : "", s) })),
    ...list.map(({ decision: d, text, canUndo }) => ({ key: d.id, title: decisionTitle(d), icon: decIcon(d.kind), at: d.at, why: text, rule: d.rule, off: d.status === "annulee", ...(canUndo ? { undo: d } : {}) })),
  ];
}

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

/** Un changement : quoi, et quand. Le toucher dit pourquoi, et l'annule s'il se défait encore. @param {{ x: ReturnType<typeof changesOf>[number], first: string, now: number, onUndo: () => void }} p */
function Change({ x, first, now, onUndo }) {
  const [open, setOpen] = useState(false), box = useReveal(open, { atMount: false });
  return html`<li class=${`ca-did${x.off ? " off" : ""}`} ref=${box}>
    <button type="button" class="row" aria-expanded=${String(open)} onClick=${() => { haptic("tick"); setOpen(!open); }}>
      <span class="tile neutral" aria-hidden="true"><${Icon} name=${x.icon} /></span>
      <span class="grow stack" style="--gap:2px"><span class="title ca-dec-title wrap-any">${x.title}</span><span class="subline">${x.off ? "Annulé" : x.at === null ? "Dans sa séance d'aujourd'hui" : cap(fmtAgo(x.at, now))}</span></span>
      <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
    </button>
    ${open && html`<div class="ca-did-why">
      <p class="small sub wrap-any">${asSeenBy(x.why, first)}</p>
      ${x.rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${x.rule}</span></p>`}
      ${x.undo && html`<${Button} kind="secondary" size="s" icon="undo-2" label=${`Annuler ce changement : ${x.title}`} onClick=${onUndo}>Annuler ce changement<//>`}
    </div>`}
  </li>`;
}

/** La page derrière « 7 changements » : une ligne par changement, le pourquoi au toucher. @param {{ w: World, client: Client, now: number }} p */
export function Changes({ w, client, now }) {
  const toast = useToast();
  const list = useMemo(() => changesOf(w, client, now), [w, client.id, minuteOf(now)]);
  /** @param {import("../../lib/types.js").Decision} d */
  const undo = d => {
    const token = store.update(`Annuler : ${decisionTitle(d)}`, x => undoDecision(x, { decisionId: d.id, by: "coach" }, Date.now()));
    if (!token) { toast("Ce changement ne peut plus être annulé.", { tone: "danger" }); return; }
    haptic("success");
    toast("Changement annulé : tout est comme avant.", { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="ca-tabbody">
    <p class="small sub">${list.length ? "Ces 7 derniers jours. Touche une ligne pour savoir pourquoi." : "Rien n'a changé ces 7 derniers jours."}</p>
    ${list.length > 0 && html`<ul class="list">${list.map(x => html`<${Change} key=${x.key} x=${x} first=${client.firstName} now=${now} onUndo=${() => x.undo && undo(x.undo)} />`)}</ul>`}
  </div>`;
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
  // Remplacements et changements : une seule ligne, le dernier en exemple, le reste sur sa page.
  const moved = useMemo(() => (waiting ? [] : changesOf(w, client, now)), [w, client.id, k, waiting]);
  const today = html`<${TodaySection} w=${w} client=${client} now=${now} waiting=${waiting} onOpen=${onOpen} onPage=${onPage} />`;
  const more = (past.length > 0 || !!say || moved.length > 0) && html`<ul class="list ca-lines">
    ${moved.length > 0 && html`<${Line} icon="repeat" title=${plural(moved.length, "changement")} sub=${`Le dernier : ${(moved.find(x => !x.off) || moved[0]).title}`} onClick=${() => onPage("changements")} />`}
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
    ${more}
  </div>`;
}
