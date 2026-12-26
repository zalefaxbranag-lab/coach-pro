// @ts-check
/* « Mes suivis » : ce que l'élève choisit de suivre, en tuiles. Un toucher compte un de plus ; le reste (valeur exacte, deux semaines en
   un coup d'œil, but, retirer) est derrière les trois points. Tout peut se suivre : on part d'une idée, ou de rien. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap, num } from "../../lib/format.js";
import { fmtDayRel } from "../../lib/dates.js";
import * as E from "../../engine/index.js";
import { Button, Chip, Segmented, Stepper } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Ring } from "../../ui/ring.js";
import { Sheet } from "../../ui/sheet.js";
import { BarChart } from "../../ui/charts.js";
import { useToast } from "../../ui/screen.js";
import { AddTracker, TrackerForm, toneOf } from "../shared/track-edit.js";
import { Fly } from "./elan.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/trackers.js").Tracked} Tracked */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");
const NB = "\u00a0";
/** Une note de 1 à 5. */
const NOTES = [1, 2, 3, 4, 5].map(v => ({ value: v, label: String(v) }));

/**
 * Les tuiles d'un jour. `date` : aujourd'hui ou un des sept derniers. @param {{ w: World, me: Client, date: string, coach: string }} p
 */
export function Trackers({ w, me, date, coach }) {
  const toast = useToast(), list = E.trackedOn(w, me.id, date), [open, setOpen] = useState(""), [add, setAdd] = useState(false), [won, setWon] = useState("");
  const sel = list.find(t => t.id === open) || null;
  const tap = (/** @type {Tracked} */ t) => {
    if (t.kind !== "compte") { haptic("tap"); setOpen(t.id); return; }
    const first = t.value === null, v = (t.value || 0) + 1, reach = !t.max && !!t.goal && v === t.goal;
    haptic(reach ? "success" : "tick");
    store.update(`${t.name} noté`, x => E.setTrack(x, { clientId: me.id, id: t.id, value: v, date }, Date.now()));
    if (first && !t.priv) setWon(t.id);
  };
  const quick = E.ideasLeft(me).slice(0, 5);
  /** Une idée, suivie tout de suite. @param {typeof quick[number]} t */
  const start = t => {
    const token = store.update(`${t.name} suivi`, x => E.addTracker(x, { clientId: me.id, tracker: t }, Date.now()));
    if (token) { haptic("ok"); toast(`${t.name}${NB}: c'est suivi. Touche la tuile pour noter.`, { icon: t.icon, undo: () => store.revert(token) }); }
  };
  return html`<section class="section" aria-label="Mes suivis">
    <div class="section-head"><h2 class="h3">Mes suivis</h2></div>
    ${!list.length ? html`<div class="nu-card col"><p class="small sub">Touche ce que tu veux suivre. Tu notes d'un doigt, chaque jour.</p>
      <div class="nu-wrap">${quick.map(t => html`<${Chip} key=${t.name} icon=${t.icon} onClick=${() => start(t)}>${t.name}<//>`)}<${Chip} icon="plus" onClick=${() => { haptic("tap"); setAdd(true); }}>Autre chose<//></div></div>` : html`<div class="nu-tiles">
      ${list.map(t => html`<div class=${cx("nu-tile", toneOf(t.icon), t.done && !t.max && "done", t.over && "over")} key=${t.id}>
        <button type="button" class="nu-tile-b" onClick=${() => tap(t)} aria-label=${`${t.name}${NB}: ${t.txt || "rien de noté"}. ${t.kind === "compte" ? "Ajouter un" : "Noter"}`}>
          <${Ring} share=${t.max ? 0 : t.share} size=${46} width=${4.5} tone=${/** @type {any} */ (toneOf(t.icon))}><${Icon} name=${t.done && !t.max ? "check" : t.icon} size=${19} /><//>
          <span class="nu-tile-n clamp2">${t.name}</span><span class="nu-tile-v tnum">${t.txt || (t.kind === "compte" ? "0" : "Noter")}</span>
        </button>
        ${won === t.id && html`<${Fly} n=${E.POINTS.habitude} />`}
        <button type="button" class="nu-tile-m" aria-label=${`${t.name}${NB}: détail et réglages`} onClick=${() => { haptic("tap"); setOpen(t.id); }}><${Icon} name="ellipsis" size=${18} /></button>
      </div>`)}
      ${list.length < E.TRACKERS_MAX && html`<button type="button" class="nu-tile nu-tile-add" onClick=${() => { haptic("tap"); setAdd(true); }}><${Icon} name="plus" size=${22} /><span class="nu-tile-n">Ajouter</span></button>`}
    </div>`}
    ${sel && html`<${TrackerSheet} key=${sel.id} w=${w} me=${me} t=${sel} date=${date} coach=${coach} onClose=${() => setOpen("")} />`}
    ${add && html`<${AddTracker} me=${me} coach=${coach} onClose=${() => setAdd(false)} />`}
  </section>`;
}

/** Un suivi : sa valeur du jour, ses deux semaines, son but. @param {{ w: World, me: Client, t: Tracked, date: string, coach: string, onClose: () => void }} p */
function TrackerSheet({ w, me, t, date, coach, onClose }) {
  const toast = useToast(), serie = E.trackSeries(w, me.id, t.id, date), noted = serie.filter(x => x.value !== null), mine = t.by !== "coach", today = E.todayOf(me, Date.now());
  const [edit, setEdit] = useState(false);
  const set = (/** @type {number|null} */ v) => store.update(`${t.name} noté`, x => E.setTrack(x, { clientId: me.id, id: t.id, value: v, date }, Date.now()));
  const mean = noted.length ? noted.reduce((s, x) => s + Number(x.value), 0) / noted.length : 0;
  const drop = () => {
    const token = store.update("Suivi retiré", x => E.removeTracker(x, { clientId: me.id, id: t.id }, Date.now()));
    if (!token) return;
    onClose();
    toast(`« ${t.name} » ne se suit plus. Ce que tu as noté reste.`, { icon: "trash-2", undo: () => store.revert(token) });
  };
  if (edit) return html`<${TrackerForm} me=${me} coach=${coach} old=${t} onClose=${() => setEdit(false)} />`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${t.name} footer=${html`<${Button} kind="primary" block icon="check" onClick=${onClose}>C'est bon<//>`}>
    <div class="stack" style="--gap:18px">
      ${t.kind === "note" ? html`<div class="field"><span class="label">De 1 (très bas) à 5 (très haut)</span><${Segmented} label=${t.name} value=${t.value || 0} options=${NOTES} onChange=${set} /></div>`
        : html`<${Stepper} value=${t.value || 0} onChange=${set} step=${E.stepFor(t)} min=${0} max=${t.kind === "nombre" ? 100000 : 99} unit=${t.unit ? (t.unit === "pas" ? "pas" : `${t.unit}${(t.value || 0) > 1 ? "s" : ""}`) : ""} label=${t.name} decimals=${0} />`}
      ${noted.length > 1 && html`<div class="stack" style="--gap:6px"><div class="between"><span class="small strong">Deux semaines</span><span class="small sub tnum">${`${num(mean, t.kind === "nombre" ? 0 : 1)} en moyenne`}</span></div>
        <${BarChart} bars=${serie.map(x => ({ label: String(Number(x.date.slice(8))), full: cap(fmtDayRel(x.date, today)), value: x.value || 0, tone: toneOf(t.icon) }))} goal=${t.goal && t.kind !== "note" ? t.goal : undefined} height=${110} label=${`${t.name}, deux semaines`} fmt=${(/** @type {number} */ v) => (v ? E.saidValue(t, v) : "Rien de noté")} /></div>`}
      ${(t.goal || t.priv) && html`<p class="small sub">${[!t.goal ? "" : t.max ? `Au plus ${num(t.goal, 0)} par jour. Au-dessus, c'est juste noté.` : `But${NB}: ${E.saidValue(t, t.goal)} par jour.`, t.priv ? "Personne d'autre que toi ne le voit." : ""].filter(Boolean).join(" ")}</p>`}
      ${mine ? html`<div class="nu-links"><button type="button" class="nu-link" onClick=${() => setEdit(true)}><${Icon} name="pencil" size=${18} />Changer le but ou le nom</button><button type="button" class="nu-link" onClick=${drop}><${Icon} name="trash-2" size=${18} />Ne plus suivre</button></div>`
        : html`<p class="small sub">${`Choisi par ${coach || "ton coach"}.`}</p>`}
    </div>
  <//>`;
}
