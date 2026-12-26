// @ts-check
/* Corriger une liste d'aliments d'un doigt : moins, plus, retirer, ajouter. Le même geste dans un repas noté et dans une journée type,
   chez l'élève et chez son coach. « Sans chiffres » : les noms seulement. */
import { html, useRef, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { num } from "../../lib/format.js";
import { DIETS } from "../../domain/meal-ideas.js";
import * as E from "../../engine/index.js";
import { Chip, IconButton, Input } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";

/** @typedef {import("../../lib/types.js").Food} Food */
/** @typedef {import("../../lib/types.js").Diet} Diet */
/** @typedef {import("../../lib/types.js").Client} Client */
const NB = "\u00a0";

/** Un aliment et ses deux boutons. @param {{ f: Food, numbers: boolean, i: number, onStep: (dir: 1|-1) => void, onDrop: () => void }} p */
export function FoodRow({ f, numbers, i, onStep, onDrop }) {
  const last = E.nextGrams(f.g, -1) <= 0;
  return html`<div class="nu-food" style=${`--i:${i}`}>
    <i class=${`nu-dot ${f.group || "autre"}`} aria-hidden="true"></i>
    <span class="grow stack" style="--gap:0"><span class="nu-food-n wrap-any">${f.name}</span>${numbers && html`<span class="subline tnum">${`${num(f.g, 0)}${NB}g · ${num(f.kcal, 0)}${NB}kcal`}</span>`}</span>
    ${numbers ? html`<span class="nu-pm">
      <button type="button" aria-label=${last ? `Retirer ${f.name}` : `Moins de ${f.name}`} onClick=${() => (last ? onDrop() : onStep(-1))}><${Icon} name=${last ? "trash-2" : "minus"} size=${18} /></button>
      <button type="button" aria-label=${`Plus de ${f.name}`} onClick=${() => onStep(1)}><${Icon} name="plus" size=${18} /></button></span>`
      : html`<${IconButton} icon="x" label=${`Retirer ${f.name}`} onClick=${onDrop} />`}
  </div>`;
}

/** Une liste plus longue que ça se replie : les petits ingrédients d'une photo (gingembre, wasabi) ne poussent pas le reste hors de l'écran. */
const SHOWN = 6;
/** @param {Food[]} l */
const signOf = l => l.map(f => `${f.name}:${f.g}`).join("|");
/** Une liste d'aliments à corriger. @param {{ foods: Food[], numbers: boolean, onChange: (foods: Food[]) => void, onDrop: (i: number) => void }} p */
export function FoodList({ foods, numbers, onChange, onDrop }) {
  const [all, setAll] = useState(false), fold = !all && foods.length > SHOWN + 1, hid = fold ? foods.slice(SHOWN) : [];
  // Les portions de départ : une nouvelle lecture, une autre part mangée les remplacent ; un cran de trop y revient.
  const start = useRef({ foods, sign: signOf(foods) });
  if (start.current.sign !== signOf(foods)) start.current = { foods, sign: signOf(foods) };
  const step = (/** @type {number} */ i, /** @type {1|-1} */ d) => {
    const next = foods.map((x, j) => (j === i ? E.stepFood(x, d, start.current.foods[i]) : x));
    haptic("tick");
    start.current.sign = signOf(next);
    onChange(next);
  };
  return html`<div class="nu-foods">${(fold ? foods.slice(0, SHOWN) : foods).map((f, i) => html`<${FoodRow} key=${`${f.name}:${i}`} f=${f} i=${i} numbers=${numbers} onDrop=${() => onDrop(i)} onStep=${(/** @type {1|-1} */ d) => step(i, d)} />`)}
    ${fold && html`<button type="button" class="nu-food nu-more" onClick=${() => { haptic("tap"); setAll(true); }}><span class="nu-dots" aria-hidden="true">${hid.slice(0, 3).map((f, i) => html`<i class=${`nu-dot ${f.group || "autre"}`} key=${i}></i>`)}</span>
      <span class="grow stack" style="--gap:0"><span class="nu-food-n">${`Et ${hid.length} autres`}</span><span class="subline clamp1 tnum">${numbers ? `${num(E.sumFoods(hid).kcal, 0)}${NB}kcal en tout` : hid.map(f => f.name).join(", ")}</span></span><${Icon} name="chevron-down" size=${18} /></button>`}</div>`;
}

/** Chercher un aliment et l'ajouter. @param {{ numbers: boolean, onAdd: (f: Food) => void, onClose: () => void, focus?: boolean, miss?: string }} p `miss` : quoi faire quand il n'est pas dans la liste */
export function FoodSearch({ numbers, onAdd, onClose, focus = true, miss = "" }) {
  const [t, setT] = useState(""), hits = E.searchFoods(t);
  return html`<div class="nu-find">
    <div class="nu-find-in"><${Input} value=${t} onInput=${setT} label="Chercher un aliment" placeholder="Riz, yaourt, huile…" autoFocus=${focus} maxLength=${40} /><${IconButton} icon="x" label="Fermer la recherche" onClick=${onClose} /></div>
    ${hits.map(f => html`<button type="button" class="nu-hit" key=${f.name} onClick=${() => { haptic("ok"); onAdd(f); setT(""); }}>
      <i class=${`nu-dot ${f.group || "autre"}`} aria-hidden="true"></i><span class="grow">${f.name}${numbers && html`<span class="subline tnum">${`${num(f.g, 0)}${NB}g · ${num(f.kcal, 0)}${NB}kcal`}</span>`}</span><${Icon} name="plus" size=${20} /></button>`)}
    ${t.trim().length > 1 && !hits.length && html`<p class="small sub">${`Pas dans ma liste. ${miss}`.trim()}</p>`}
  </div>`;
}

/**
 * Ce que cette personne mange, ou pas : les idées, les échanges et la journée proposée en tiennent compte. `first` : c'est son coach qui règle.
 * @param {{ c: Client, big?: boolean, first?: string, coach?: string }} p `coach` : son prénom, quand l'élève règle et que son coach le lit aussi
 */
export function DietChips({ c, big = false, first = "", coach = "" }) {
  const has = c.diet || [], title = first ? `Ce que mange ${first}` : "Ce que je mange", box = useReveal(has.length > 0, { atMount: false }); // « vérifie l'étiquette » se lit dès le premier filtre
  const flip = (/** @type {Diet} */ d) => { haptic("tick"); store.update("Ce qui ne se mange pas", x => E.setDiet(x, { clientId: c.id, diet: has.includes(d) ? has.filter(v => v !== d) : [...has, d] }, Date.now())); };
  return html`<div class="field">${big ? html`<h2 class="h3">${title}</h2>` : html`<span class="label">${title}</span>`}<div class="nu-wrap">${DIETS.map(d => html`<${Chip} key=${d.value} pressed=${has.includes(d.value)} onClick=${() => flip(d.value)}>${d.label}<//>`)}</div>
    ${has.length > 0 && html`<p class="hint nu-diet-hint" ref=${box}>Un filtre pour les idées, pas une garantie. En cas d'allergie, vérifie toujours l'étiquette.${coach ? ` ${coach} le voit aussi.` : ""}</p>`}</div>`;
}
