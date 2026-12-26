// @ts-check
/* Écrire une journée type : la même feuille pour le coach (« la journée de Julie ») et pour l'élève qui se la fait seul. Trois façons de
   partir : une proposition de l'app, un plan collé (« Petit-déjeuner : 80 g de flocons d'avoine… »), ou un repas après l'autre. Chaque
   repas s'ouvre d'un toucher, ses portions se corrigent d'un doigt ; le total se lit en bas, face au repère. */
import { html, useRef, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { num } from "../../lib/format.js";
import { deNom } from "../../lib/elision.js";
import * as E from "../../engine/index.js";
import { Button, Chip, Segmented, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm } from "../../ui/screen.js";
import { useReveal } from "../../ui/reveal.js";
import { Plate, kcalTxt } from "./food-ui.js";
import { FoodList, FoodSearch } from "./food-edit.js";

/** @typedef {import("../../lib/types.js").Food} Food */
/** @typedef {import("../../lib/types.js").PlanMeal} PlanMeal */
/** @typedef {import("../../lib/types.js").MealMoment} MealMoment */
/** @typedef {import("../../lib/types.js").Diet} Diet */
/** @typedef {{ meals: PlanMeal[], rest: PlanMeal[]|null, note: string }} PlanDraft */

const NB = "\u00a0";
const MOMENTS = E.MOMENTS.map(v => ({ value: v, label: E.MEAL_MOMENTS[v] }));

/** Un repas de la journée. @param {{ m: PlanMeal, open: boolean, numbers: boolean, diet?: Diet[], want: { kcal: number, protein: number|null }|null, onOpen: () => void, onChange: (m: PlanMeal) => void, onDrop: () => void }} p */
function MealCard({ m, open, numbers, diet, want, onOpen, onChange, onDrop }) {
  const t = E.sumFoods(m.foods), [find, setFind] = useState(false), box = useReveal(open, { atMount: false }), empty = !m.foods.length;
  // Un aliment de plus ou de moins : le nom suit le contenu.
  const foods = (/** @type {Food[]} */ l, renamed = false) => { const { name: _, ...x } = m; onChange(renamed ? { ...x, foods: l } : { ...m, foods: l }); };
  const ideas = open && empty ? E.ideasFor({ moment: m.moment, want, diet, max: 4 }) : [];
  return html`<div class=${`nu-emeal${open ? " open" : ""}`} ref=${box}>
    <button type="button" class="nu-emeal-h" aria-expanded=${String(open)} onClick=${() => { haptic("tap"); onOpen(); }}><${Plate} foods=${m.foods} size=${48} />
      <span class="grow stack" style="--gap:1px"><b>${E.MOMENT_NAMES[m.moment]}</b><span class="subline clamp2 tnum">${empty ? "À remplir" : [m.name || E.labelOf(m.foods), numbers ? kcalTxt(t.kcal) : ""].filter(Boolean).join(" · ")}</span></span><${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" /></button>
    ${open && html`<div class="nu-emeal-b">
      <${Segmented} label="Quand" value=${m.moment} options=${MOMENTS} onChange=${(/** @type {MealMoment} */ v) => onChange({ ...m, moment: v })} />
      ${ideas.length > 0 && !find && html`<div class="nu-ideas"><span class="xs muted">Une idée d'un toucher</span>${ideas.map(i => html`<button type="button" class="nu-hit" key=${i.id} onClick=${() => { haptic("ok"); onChange({ ...m, name: i.name, foods: i.foods }); }}><${Plate} foods=${i.foods} size=${36} /><span class="grow">${i.name}${numbers && html`<span class="subline tnum">${kcalTxt(i.kcal)}</span>`}</span><${Icon} name="plus" size=${20} /></button>`)}</div>`}
      ${!empty && html`<${FoodList} foods=${m.foods} numbers=${numbers} onChange=${(/** @type {Food[]} */ l) => foods(l)} onDrop=${(/** @type {number} */ i) => { haptic("tick"); foods(m.foods.filter((_, j) => j !== i), true); }} />`}
      ${find ? html`<${FoodSearch} numbers=${numbers} onAdd=${(/** @type {Food} */ f) => foods([...m.foods, f], true)} onClose=${() => setFind(false)} />`
        : html`<div class="nu-links"><button type="button" class="nu-link" onClick=${() => { haptic("tap"); setFind(true); }}><${Icon} name="plus" size=${18} />Ajouter un aliment</button><button type="button" class="nu-link" onClick=${() => { haptic("warn"); onDrop(); }}><${Icon} name="trash-2" size=${18} />Retirer ce repas</button></div>`}
    </div>`}
  </div>`;
}

/**
 * La feuille. `draft(seed)` : une proposition de l'app, null si elle n'a pas de quoi la calculer. `first` : le prénom de l'élève, côté coach ;
 * `others` : les journées qu'il a déjà écrites pour d'autres.
 * @param {{ title: string, start: PlanDraft, numbers: boolean, diet?: Diet[], target?: { kcal: number, protein: number|null }|null, first?: string,
 *   draft?: (seed: number) => PlanMeal[]|null, others?: { id: string, name: string, meals: PlanMeal[] }[], saveLabel?: string, onSave: (d: PlanDraft) => void, onClose: () => void }} p
 */
export function PlanEditor({ title, start, numbers, diet, target = null, first = "", draft, others = [], saveLabel = "Enregistrer", onSave, onClose }) {
  const confirm = useConfirm(), [from, setFrom] = useState(false), [d, setD] = useState(start), [open, setOpen] = useState(""), [rest, setRest] = useState(false), [paste, setPaste] = useState(/** @type {{ text: string, left: string[] }|null} */ (null));
  const seed = useRef(0), n = useRef(0), onRest = rest && !!d.rest, meals = onRest ? /** @type {PlanMeal[]} */ (d.rest) : d.meals, t = E.planTotal(meals);
  const put = (/** @type {PlanMeal[]} */ l) => setD(x => (onRest ? { ...x, rest: l } : { ...x, meals: l }));
  const add = () => {
    const free = E.MOMENTS.find(m => !meals.some(x => x.moment === m)) || "gouter", id = `n${Date.now().toString(36)}${n.current++}`;
    haptic("tap");
    put([...meals, { id, moment: free, foods: [] }].sort((a, b) => E.MOMENTS.indexOf(a.moment) - E.MOMENTS.indexOf(b.moment)));
    setOpen(id);
  };
  const propose = () => {
    // Jamais la même journée deux fois de suite : celle qu'on a sous les yeux ne compte pas pour « une autre ».
    const saidOf = (/** @type {PlanMeal[]} */ l) => l.map(m => `${m.moment}:${m.name || E.labelOf(m.foods)}`).join("|"), was = saidOf(meals);
    let got = draft ? draft(seed.current++) : null;
    for (let i = 0; i < 6 && draft && got && saidOf(got) === was; i++) got = draft(seed.current++);
    if (!got) return;
    haptic("success");
    put(got); setOpen("");
  };
  /** La journée de quelqu'un d'autre, remise à la taille de ce repère. @param {{ meals: PlanMeal[] }} o */
  const take = o => {
    haptic("success");
    put(E.fitPlan(o.meals, target).map((m, i) => ({ ...m, id: `c${Date.now().toString(36)}${i}` }))); setOpen(""); setFrom(false);
  };
  const read = () => {
    if (!paste) return;
    const got = E.planFromText(paste.text);
    if (!got.meals.length) { haptic("warn"); setPaste({ ...paste, left: got.left.length ? got.left : ["tout"] }); return; }
    haptic("success");
    put(got.meals); setOpen("");
    setPaste(got.left.length ? { text: "", left: got.left } : null);
  };
  const full = d.meals.filter(m => m.foods.length), ready = full.length > 0, moved = JSON.stringify(d) !== JSON.stringify(start);
  const shut = async () => {
    if (moved && ready && !await confirm({ title: `Quitter sans enregistrer${NB}?`, text: "Ce que tu viens de changer sera perdu.", confirmLabel: "Quitter", cancelLabel: "Continuer" })) return;
    onClose();
  };
  const two = useReveal(!!d.rest, { atMount: false }); // demandée tout en bas, la seconde journée se choisit tout en haut
  const left = target ? { kcal: Math.max(0, target.kcal - t.kcal), protein: target.protein ? Math.max(0, target.protein - t.protein) : null } : null, many = Math.max(1, meals.filter(m => !m.foods.length).length);
  const want = left && left.kcal > 150 ? { kcal: Math.min(900, left.kcal / many), protein: left.protein ? left.protein / many : null } : null;
  return html`<${Sheet} open=${true} size="full" onClose=${shut} title=${title} footer=${html`${numbers ? html`<div class="nu-sum"><b class="tnum">${kcalTxt(t.kcal)}${target ? html`<span class="sub">${` / ${num(target.kcal, 0)}`}</span>` : ""}</b><span class="xs sub tnum">${`${num(t.protein, 0)}${NB}g P · ${num(t.carbs, 0)}${NB}g G · ${num(t.fat, 0)}${NB}g L`}</span></div>` : null}<${Button} kind="primary" icon="check" disabled=${!ready} onClick=${() => onSave({ meals: full, rest: d.rest && d.rest.some(m => m.foods.length) ? d.rest.filter(m => m.foods.length) : null, note: d.note.trim() })}>${saveLabel}<//>`}>
    <div class="stack" style="--gap:14px">
      ${d.rest && html`<div ref=${two}><${Segmented} label="Quel jour" value=${onRest ? "repos" : "seance"} options=${[{ value: "seance", label: "Jours de séance" }, { value: "repos", label: "Jours de repos" }]} onChange=${(/** @type {string} */ v) => { setRest(v === "repos"); setOpen(""); }} /></div>`}
      ${(draft || !meals.length) && html`<div class="nu-add-3 two">
        ${draft && html`<button type="button" onClick=${propose}><${Icon} name="wand-sparkles" size=${20} /><span>${meals.length ? "Une autre idée" : "Une idée"}</span></button>`}
        <button type="button" onClick=${() => { haptic("tap"); setPaste(paste ? null : { text: "", left: [] }); }} aria-expanded=${String(!!paste)}><${Icon} name="copy" size=${20} /><span>Coller un plan</span></button></div>`}
      ${others.length > 0 && html`<div class="nu-from"><button type="button" class="nu-link" aria-expanded=${String(from)} onClick=${() => { haptic("tap"); setFrom(!from); }}><${Icon} name="users" size=${18} />Repartir d'une autre journée</button>
        ${from && html`<div class="nu-wrap">${others.slice(0, 12).map(o => html`<${Chip} key=${o.id} onClick=${() => take(o)}>${`Celle ${deNom(o.name)}`}<//>`)}</div>`}</div>`}
      ${paste && html`<div class="nu-find">
        ${paste.left.length > 0 && !paste.text && meals.length > 0 ? html`<p class="small sub">${`Pas reconnu${NB}: ${paste.left.join(", ")}. Ajoute-le à la main dans le bon repas.`}</p>`
          : html`<${TextArea} value=${paste.text} onInput=${(/** @type {string} */ v) => setPaste({ text: v, left: [] })} label="Le plan à coller" rows=${5} maxLength=${4000} autoFocus=${true} placeholder=${"Petit-déjeuner : 80 g de flocons d'avoine, 1 banane\nDéjeuner : 150 g de poulet, 200 g de riz\nDîner : 2 œufs, 80 g de pain"} />
            ${paste.left.length > 0 && html`<p class="small sub" role="status">Je n'y trouve pas d'aliment. Une ligne par repas, avec les quantités.</p>`}<${Button} kind="soft" block disabled=${!paste.text.trim()} onClick=${read}>Lire ce plan<//>`}</div>`}
      ${meals.map(m => html`<${MealCard} key=${m.id} m=${m} open=${open === m.id} numbers=${numbers} diet=${diet} want=${want} onOpen=${() => setOpen(open === m.id ? "" : m.id)}
        onChange=${(/** @type {PlanMeal} */ x) => put(meals.map(y => (y.id === m.id ? x : y)))} onDrop=${() => put(meals.filter(y => y.id !== m.id))} />`)}
      ${meals.length < 8 && html`<button type="button" class="nu-dash" onClick=${add}><${Icon} name="plus" size=${20} />Ajouter un repas</button>`}
      ${full.length > 0 && html`<div class="nu-links">${!d.rest ? html`<button type="button" class="nu-link" onClick=${() => { haptic("tap"); setD(x => ({ ...x, rest: x.meals })); setRest(true); setOpen(""); }}><${Icon} name="moon" size=${18} />Une autre journée pour les jours de repos</button>`
        : onRest && html`<button type="button" class="nu-link" onClick=${() => { haptic("tick"); setD(x => ({ ...x, rest: null })); setRest(false); }}><${Icon} name="trash-2" size=${18} />La même journée tous les jours</button>`}</div>`}
      ${first && full.length > 0 && html`<${TextArea} value=${d.note} onInput=${(/** @type {string} */ v) => setD(x => ({ ...x, note: v }))} label=${`Un mot pour ${first}`} placeholder=${`Un mot pour ${first} (facultatif)`} rows=${2} maxLength=${400} />`}
    </div>
  <//>`;
}
