// @ts-check
/* Choisir quoi suivre : les idées de l'app d'un toucher, ou un suivi sur mesure. Les mêmes feuilles chez l'élève et chez son coach, qui
   choisit alors pour lui (`first`, le prénom). */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap, num } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { Button, Field, Input, Segmented, ToggleRow } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Ring } from "../../ui/ring.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/trackers.js").Tracked} Tracked */

const cx = (/** @type {any[]} */ ...a) => a.filter(Boolean).join(" ");
/** Une couleur par chose : l'eau et le sommeil en bleu, les végétaux en vert, le reste à la couleur de l'app. @param {string} icon */
export const toneOf = icon => (icon === "droplet" || icon === "moon" || icon === "bed" ? "sky" : icon === "leaf" || icon === "apple" ? "leaf" : icon === "coffee" || icon === "sun" ? "gold" : icon === "flame" || icon === "footprints" ? "flame" : icon === "heart" || icon === "wine" ? "rose" : "accent");
/** Ce que lit le coach quand il en ajoute un. @param {string} name @param {string} first */
const added = (name, first) => `« ${name} » : ${first} le voit dans sa nutrition.`;

/**
 * « Suivre quelque chose » : les idées d'un toucher, ou le sien. `first` : c'est son coach qui choisit, pour cette personne.
 * @param {{ me: Client, coach: string, first?: string, onClose: () => void }} p
 */
export function AddTracker({ me, coach, first = "", onClose }) {
  const toast = useToast(), [mine, setMine] = useState(false), ideas = E.ideasLeft(me);
  const take = (/** @type {any} */ t) => {
    const token = store.update("Suivi ajouté", x => E.addTracker(x, { clientId: me.id, tracker: t, by: first ? "coach" : "eleve" }, Date.now()));
    if (!token) return;
    haptic("success");
    onClose();
    toast(first ? added(t.name, first) : `« ${t.name} » : un toucher par jour suffit.`, { icon: t.icon, undo: () => store.revert(token) });
  };
  if (mine) return html`<${TrackerForm} me=${me} coach=${coach} first=${first} old=${null} onClose=${(/** @type {boolean} */ done) => { setMine(false); if (done) onClose(); }} />`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${first ? `Un suivi pour ${first}` : "Suivre quelque chose"} footer=${html`<${Button} kind="secondary" block icon="plus" onClick=${() => { haptic("tap"); setMine(true); }}>${first ? "Autre chose" : "Créer le mien"}<//>`}>
    <div class="nu-tiles">${ideas.map(t => html`<button type="button" class=${`nu-tile ${toneOf(t.icon)}`} key=${t.name} onClick=${() => take(t)}>
      <${Ring} share=${0} size=${46} width=${4.5} tone=${/** @type {any} */ (toneOf(t.icon))}><${Icon} name=${t.icon} size=${19} /><//>
      <span class="nu-tile-n">${t.name}</span><span class="nu-tile-v tnum">${t.kind === "note" ? "de 1 à 5" : `${t.max ? "au plus " : ""}${num(t.goal || 0, 0)} ${t.unit === "pas" || !t.unit ? "" : `${t.unit}${(t.goal || 0) > 1 ? "s" : ""}`}`}</span></button>`)}</div>
  <//>`;
}

/**
 * Un suivi sur mesure : un nom, une façon de compter, un but si on veut. `first` : voir `AddTracker`.
 * @param {{ me: Client, coach: string, first?: string, old: Tracked|null, onClose: (done?: boolean) => void }} p
 */
export function TrackerForm({ me, coach, first = "", old, onClose }) {
  const toast = useToast();
  const [f, setF] = useState(() => ({ name: old ? old.name : "", kind: old ? old.kind : /** @type {'compte'|'nombre'|'note'} */ ("compte"), unit: old && old.unit ? old.unit : "", goal: old && old.goal ? String(old.goal) : "", max: !!(old && old.max), icon: old ? old.icon : "target", priv: !!(old && old.priv) }));
  const set = (/** @type {Partial<typeof f>} */ p) => setF(x => ({ ...x, ...p })), goal = Number(f.goal.replace(/\s/g, "").replace(",", ".")), okGoal = !f.goal.trim() || (goal > 0 && goal <= (f.kind === "nombre" ? 100000 : 99));
  const save = () => {
    const tracker = { name: f.name.trim(), kind: f.kind, unit: f.unit.trim(), icon: f.icon, ...(f.goal.trim() && okGoal ? { goal: Math.round(goal), max: f.max } : { goal: 0 }) };
    const token = store.update(old ? "Suivi changé" : "Suivi ajouté", x => (old ? E.editTracker(x, { clientId: me.id, id: old.id, patch: tracker }, Date.now()) : E.addTracker(x, { clientId: me.id, tracker, by: first ? "coach" : "eleve", priv: !first && f.priv }, Date.now())));
    if (!token && !old) { haptic("warn"); toast(first ? "Un suivi porte déjà ce nom." : "Tu suis déjà quelque chose à ce nom.", { tone: "danger" }); return; }
    haptic("success");
    onClose(true);
    if (token && !old) toast(first ? added(cap(tracker.name), first) : `« ${cap(tracker.name)} » : c'est parti.`, { icon: f.icon, undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${() => onClose()} title=${old ? "Changer ce suivi" : first ? "Un suivi sur mesure" : "Mon suivi à moi"} footer=${html`<${Button} kind="primary" block icon="check" disabled=${!f.name.trim() || !okGoal} onClick=${save}>${old ? "Enregistrer" : first ? "Ajouter" : "Commencer"}<//>`}>
    <div class="stack" style="--gap:18px">
      <${Field} label=${first ? "Quoi suivre" : "Ce que je suis"}><${Input} value=${f.name} onInput=${(/** @type {string} */ v) => set({ name: v })} label=${first ? "Quoi suivre" : "Ce que je suis"} placeholder="Tisanes, grignotage, humeur…" maxLength=${30} autoFocus=${!old} /><//>
      ${!old && html`<div class="field"><span class="label">Comment</span><${Segmented} label="Comment" value=${f.kind} onChange=${(/** @type {any} */ v) => set({ kind: v })} options=${[{ value: "compte", label: first ? "À compter" : "Je compte" }, { value: "nombre", label: "Un nombre" }, { value: "note", label: "De 1 à 5" }]} /></div>`}
      ${f.kind !== "note" && html`<div class="nu-two"><${Field} label="Unité"><${Input} value=${f.unit} onInput=${(/** @type {string} */ v) => set({ unit: v })} label="Unité" placeholder=${f.kind === "nombre" ? "minute" : "tasse"} maxLength=${12} /><//>
        <${Field} label="But par jour" error=${okGoal ? null : "Un nombre, par exemple 3."}><${Input} value=${f.goal} onInput=${(/** @type {string} */ v) => set({ goal: v })} label="But par jour" inputMode="numeric" placeholder="Facultatif" maxLength=${7} /><//></div>
        ${f.goal.trim() && okGoal && html`<div class="field"><span class="label">Ce but, c'est</span><${Segmented} label="Ce but, c'est" value=${f.max ? "max" : "min"} onChange=${(/** @type {string} */ v) => set({ max: v === "max" })} options=${[{ value: "min", label: "Au moins" }, { value: "max", label: "Au plus" }]} /></div>`}`}
      <div class="field"><span class="label">Son dessin</span><div class="nu-icons" role="group" aria-label="Son dessin">${E.TRACKER_ICONS.map(i => html`<button type="button" key=${i} class=${cx("nu-icon", toneOf(i))} aria-pressed=${String(f.icon === i)} aria-label=${ICON_NAMES[i] || i} onClick=${() => { haptic("tick"); set({ icon: i }); }}><${Icon} name=${i} size=${20} /></button>`)}</div></div>
      ${!old && coach && !first && html`<${ToggleRow} title="Juste pour moi" sub=${f.priv ? `${coach} ne le voit pas, et il ne quitte pas tes appareils.` : `${coach} le voit si tu partages ta nutrition.`} checked=${f.priv} onChange=${(/** @type {boolean} */ v) => set({ priv: v })} />`}
    </div>
  <//>`;
}
/** @type {Record<string, string>} */
const ICON_NAMES = { droplet: "Goutte", leaf: "Feuille", coffee: "Tasse", wine: "Verre", pill: "Gélule", footprints: "Pas", smile: "Sourire", apple: "Pomme", moon: "Lune", heart: "Cœur", flame: "Flamme", sun: "Soleil", bed: "Lit", target: "Cible" };
