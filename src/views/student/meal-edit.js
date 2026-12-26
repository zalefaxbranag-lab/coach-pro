// @ts-check
/* Un repas, dans sa feuille : sa photo (ou son assiette), ce que l'app y a vu, et ses portions qu'on corrige d'un doigt. Chaque geste
   s'enregistre tout de suite : refermer ne perd rien. « Sans chiffres » : seulement les aliments. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { forgetBlob, store, useWorld } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { num } from "../../lib/format.js";
import { aiAvailable } from "../../ai/relay.js";
import { mealMacros } from "../../domain/plausible.js";
import * as E from "../../engine/index.js";
import { Button, Chip, IconButton, Input, Notice, Segmented, TextArea } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { useReveal } from "../../ui/reveal.js";
import { CountUp } from "../../ui/count-up.js";
import { useFile } from "../shared/use-file.js";
import { MacroChips, Plate, isAbout, mealName, perOf } from "../shared/food-ui.js";
import { FoodList, FoodSearch } from "../shared/food-edit.js";
import { readMeal, readingDone, useReading } from "./meal-reader.js";
import { useFieldSaid } from "./health-said.js";

/** @typedef {import("../../lib/types.js").Food} Food */
/** @typedef {import("../../lib/types.js").Meal} Meal */
/** @typedef {import("../../lib/types.js").Client} Client */

const NB = "\u00a0";
/** Ce que l'élève a mangé du plat. */
const PARTS = [{ value: 1, label: "Tout" }, { value: 0.75, label: "¾" }, { value: 0.5, label: "La moitié" }, { value: 0.25, label: "¼" }];

/** Pendant la lecture. @param {{ photo: boolean, slow: boolean }} p */
const Waiting = ({ photo, slow }) => html`<div class="nu-wait" role="status"><b>${photo ? "Je regarde ton plat…" : "Je lis ton repas…"}</b><span class="sub small">${slow ? "Encore un instant. Tu peux fermer, je continue." : "Quelques secondes."}</span><i></i><i></i><i></i></div>`;

/**
 * La feuille d'un repas. `mealId` null : la photo (`shot`) vient d'être prise, elle se range. `fresh` : il vient d'être noté ; `onAgain` :
 * reprendre une photo ; `onWrite` : l'écrire plutôt.
 * @param {{ me: Client, date: string, mealId: string|null, shot?: string, fresh?: boolean, onAgain: () => void, onWrite: () => void, onClose: (done?: boolean) => void }} p
 */
export function MealSheet({ me, date, mealId, shot = "", fresh = false, onAgain, onWrite, onClose }) {
  const w = useWorld(), toast = useToast(), said = useFieldSaid(me), day = (E.daysOf(w, me.id) || {})[date], meal = E.mealsOf(day).find(m => m.id === mealId) || null;
  const reading = useReading(mealId), file = useFile(meal ? meal.blobId : undefined);
  const nu = E.nutritionFor(w, me.id, Date.now(), date), per = perOf(nu ? nu.mode : "habitudes"), numbers = per !== "rien";
  const [open, setOpen] = useState(/** @type {''|'chercher'|'mots'|'nom'} */ ("")), [words, setWords] = useState(""), [name, setName] = useState(""), [slow, setSlow] = useState(false);
  /** Le plat entier, et la part mangée : changer de part deux fois ne perd pas de grammes. */
  const whole = useRef(/** @type {Food[]|null} */ (null)), [part, setPart] = useState(1);
  const lit = !mealId || (!!reading && reading.state === "lit"), box = useReveal(open, { atMount: false, keepField: true });
  useEffect(() => { if (!lit) { setSlow(false); return undefined; } const t = setTimeout(() => setSlow(true), 7000); return () => clearTimeout(t); }, [lit]);
  // Une nouvelle lecture repart du plat entier.
  useEffect(() => { whole.current = null; setPart(1); }, [lit]);
  // Retiré ailleurs (un autre onglet, « Annuler ») : la feuille s'en va.
  useEffect(() => { if (mealId && !meal) onClose(); }, [mealId, !meal]);
  if (!meal) {
    return mealId ? null : html`<${Sheet} open=${true} size="full" onClose=${() => onClose()} title="Mon repas" footer=${html`<${Button} kind="primary" loading>C'est bon<//>`}>
      <div class="nu-meal"><div class="nu-shot reading">${shot && html`<img src=${shot} alt="Ta photo" draggable="false" />`}<span class="nu-scan" aria-hidden="true"></span></div><${Waiting} photo slow=${false} /></div><//>`;
  }
  const foods = meal.foods || [], m = mealMacros(meal), about = isAbout(meal), at = E.mealMoment(meal, E.tzOf(me));
  const plan = E.planDay(w, me.id, date, Date.now()), held = plan ? plan.meals.find(p => p.meal && p.meal.id === meal.id) : null;
  /** Le repas prévu à cette heure-là : celui dont il tient la place, ou celui qui attend encore. */
  const slot = held ? (held.state === "autre" ? held : null) : plan ? plan.meals.find(p => p.state === "attente" && p.moment === at) : null;
  /** @param {any} patch @param {string} [said] */
  const save = (patch, said = "Repas corrigé") => store.update(said, x => E.editMeal(x, { clientId: me.id, date, mealId: meal.id, ...patch }, Date.now()));
  /** Le repas s'en va, et sa photo avec lui une fois « Annuler » passé. @param {string} said */
  const gone = said => { const t = store.update(said, x => E.removeMeal(x, { clientId: me.id, mealId: meal.id, date }, Date.now())); readingDone(meal.id); if (t) forgetBlob(meal.blobId); return t; };
  /** @param {Food[]} next */
  const put = next => { whole.current = part === 1 ? null : E.scaleAll(next, 1 / part); save({ foods: next, sure: meal.sure === "etiquette" && next.length > foods.length ? "haute" : meal.sure }); };
  const drop = (/** @type {number} */ i) => {
    const f = foods[i], token = foods.length > 1 ? (haptic("tick"), whole.current = null, save({ foods: foods.filter((_, j) => j !== i), sure: meal.sure })) : null;
    if (token) toast(`${f.name} : retiré.`, { icon: "trash-2", undo: () => store.revert(token) });
    else if (foods.length <= 1) remove();
  };
  const remove = () => {
    const token = gone("Repas retiré");
    if (!token) return;
    haptic("warn");
    onClose();
    toast(`Repas retiré : ${mealName(meal, per)}.`, { icon: "trash-2", undo: () => store.revert(token) });
  };
  const share = (/** @type {number} */ k) => {
    const full = whole.current || (part === 1 ? foods : E.scaleAll(foods, 1 / part));
    whole.current = full; setPart(k);
    save({ foods: k === 1 ? full : E.scaleAll(full, k), sure: meal.sure });
  };
  const again = () => { haptic("tap"); void readMeal({ clientId: me.id, date, mealId: meal.id, ...(meal.blobId ? {} : { text: meal.text || meal.label }) }); };
  const fix = () => {
    const t = words.trim();
    if (!t) return;
    haptic("tap"); setOpen(""); setWords("");
    if (said.check(t)) return; // un signe de santé : sa conduite, et ces mots ne partent pas
    if (foods.length) { void readMeal({ clientId: me.id, date, mealId: meal.id, text: t, before: foods }); return; }
    // Rien n'est encore lu : ses mots suffisent souvent, même sans réseau ; sinon ils aident à lire la photo.
    const read = E.foodsIn(t), enough = !!read && (read.all || !aiAvailable());
    save({ label: t.slice(0, 80), text: t, ...(enough && read ? { foods: read.foods, sure: "moyenne" } : {}) });
    if (enough) readingDone(meal.id); else void readMeal({ clientId: me.id, date, mealId: meal.id, text: t });
  };
  const answer = (/** @type {{ label: string, add?: Food }} */ o) => { haptic("tick"); if (o.add) put([...foods, o.add]); readingDone(meal.id); };
  const done = () => { if (!lit) readingDone(meal.id); onClose(true); };
  const none = !!reading && reading.state === "rien", bad = !!reading && reading.state === "panne", ask = reading && reading.state === "lu" ? reading.ask : null;
  const photo = !!meal.blobId;

  return html`<${Sheet} open=${true} size="full" onClose=${() => (none ? (gone("Photo retirée"), onClose()) : done())} title=${none ? "Pas de plat ici" : "Mon repas"}
      footer=${none ? html`<${Button} kind="secondary" icon="pencil" onClick=${() => { gone("Photo retirée"); onWrite(); }}>L'écrire<//>
          <${Button} kind="primary" icon="camera" onClick=${() => { gone("Photo retirée"); onAgain(); }}>Reprendre<//>`
        : html`<${Button} class="nu-del" kind="secondary" icon="trash-2" label="Retirer ce repas" onClick=${remove} /><${Button} kind="primary" icon="check" onClick=${done}>${lit ? "Continuer sans attendre" : "C'est bon"}<//>`}>
    <div class="nu-meal">
      ${photo ? html`<div class=${`nu-shot${lit ? " reading" : ""}`}>${file.url || shot ? html`<img src=${file.url || shot} alt=${mealName(meal, per)} draggable="false" />` : html`<${Icon} name="camera" size=${32} />`}<span class="nu-scan" aria-hidden="true"></span></div>`
        : html`<div class=${`nu-shot plate${lit ? " reading" : ""}`}><${Plate} foods=${foods} size=${132} /></div>`}

      ${lit && html`<${Waiting} photo=${photo && !foods.length} slow=${slow} />`}
      ${none && html`<p class="sub" role="status">${photo ? "Je ne vois pas de plat sur cette photo. Prends-la d'en haut, avec toute l'assiette dans le cadre." : "Je n'ai pas reconnu d'aliment."}</p>`}
      ${bad && html`<${Notice} tone=${reading.off ? "info" : "warn"} icon=${reading.off ? "cloud-off" : "triangle-alert"} title=${reading.msg} action=${reading.again && !reading.off ? html`<${Button} size="s" kind="secondary" icon="rotate-ccw" onClick=${again}>Réessayer<//>` : null} />`}
      ${meal.wait && !reading && html`<${Button} kind="soft" block icon="sparkles" onClick=${again}>Lire cette photo<//>`}

      ${!lit && !none && html`<div class="nu-meal-head">
        ${open === "nom" ? html`<div class="nu-find-in"><${Input} value=${name} onInput=${setName} label="Nom du repas" maxLength=${80} autoFocus=${true} onEnter=${() => { save({ label: name }); setOpen(""); }} /><${IconButton} icon="check" label="Garder ce nom" onClick=${() => { save({ label: name }); setOpen(""); }} /></div>`
          : html`<button type="button" class="nu-name" aria-label=${`${mealName(meal, per)} : changer le nom`} onClick=${() => { setName(meal.label); setOpen("nom"); }}><span class="h2 wrap-any">${mealName(meal, per)}</span><${Icon} name="pencil" size=${16} /></button>`}
        ${numbers && m.kcal > 0 && html`<div class="nu-total"><span class="big-num tnum">${about ? `≈${NB}` : ""}<${CountUp} to=${m.kcal} ms=${600} fmt=${(/** @type {number} */ v) => num(v, 0)} /></span><span class="sub">kcal</span></div>`}
        ${per === "macros" && m.kcal > 0 && html`<${MacroChips} m=${m} />`}
      </div>`}

      ${ask && !lit && html`<div class="nu-ask" role="group" aria-label=${ask.question}><b>${ask.question}</b><div class="nu-wrap">${ask.options.map(o => html`<${Chip} key=${o.label} onClick=${() => answer(o)}>${o.label}<//>`)}</div></div>`}

      ${!lit && !none && numbers && foods.length > 0 && html`<div class="field"><span class="label">J'ai mangé</span><${Segmented} label="J'ai mangé" value=${part} options=${PARTS} onChange=${share} /></div>`}

      ${!lit && foods.length > 0 && html`<${FoodList} foods=${foods} numbers=${numbers} onChange=${put} onDrop=${drop} />`}

      ${!lit && !none && html`<div ref=${box} class="stack" style="--gap:12px">
        ${open === "chercher" ? html`<${FoodSearch} numbers=${numbers} miss="Écris-le dans « Corriger avec mes mots »." onAdd=${(/** @type {Food} */ f) => put([...foods, f])} onClose=${() => setOpen("")} />`
          : open === "mots" ? html`<div class="nu-find nu-words"><${TextArea} value=${words} onInput=${setWords} label=${foods.length ? "Corriger avec mes mots" : "Dire ce que c'est"} placeholder=${foods.length ? "C'était du quinoa, pas du riz" : "2 œufs au plat, 80 g de pain"} rows=${2} maxLength=${300} autoFocus=${true} />
            <div class="nu-words-b"><${Button} size="s" kind="ghost" onClick=${() => { setOpen(""); setWords(""); }}>Annuler<//><${Button} size="s" kind="secondary" icon="check" disabled=${!words.trim()} onClick=${fix}>${foods.length ? "Corriger" : "Noter"}<//></div></div>`
          : html`<div class="nu-links"><button type="button" class="nu-link" onClick=${() => { haptic("tap"); setOpen("chercher"); }}><${Icon} name="plus" size=${18} />Ajouter un aliment</button>
            ${(aiAvailable() || !foods.length) && html`<button type="button" class="nu-link" onClick=${() => { haptic("tap"); setOpen("mots"); }}><${Icon} name="pencil" size=${18} />${foods.length ? "Corriger avec mes mots" : "Dire ce que c'est"}</button>`}</div>`}
        ${said.card}
        <div class="field"><span class="label">Quand</span><${Segmented} label="Quand" value=${at || ""} options=${E.MOMENTS.map(v => ({ value: v, label: E.MEAL_MOMENTS[v] }))} onChange=${(/** @type {string} */ v) => save({ moment: v })} /></div>
        ${slot && html`<div class="field"><span class="label">${`${E.MOMENT_NAMES[slot.moment]} prévu${slot.moment === "gouter" ? "e" : ""}${NB}: ${slot.name}`}</span><${Segmented} label="Ce repas" value=${held ? "place" : "plus"}
          options=${[{ value: "place", label: "À la place" }, { value: "plus", label: "En plus" }]} onChange=${(/** @type {string} */ v) => save({ planId: v === "place" ? slot.id : null })} /></div>`}
      </div>`}
      ${meal.cheer && html`<div class="nu-cheer"><${Icon} name="thumbs-up" size=${18} /><span>${meal.cheer.text || "Bravo"}</span></div>`}
      ${fresh && about && numbers && !lit && !none && foods.length > 0 && html`<p class="xs muted">Une estimation. L'huile et les sauces se voient mal : ajoute-les si besoin.</p>`}
    </div>
  <//>`;
}
