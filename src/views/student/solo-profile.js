// @ts-check
/* « Mon profil » (sans coach) : ce qu'un coach règle d'habitude se change ici : prénom, niveau de l'app, objectif, suivi
   des repas et, avec des chiffres, de quoi calculer la cible. Sans cet écran, une élève qui continuait seule gardait pour
   toujours la cible fixée par son coach (VE-15). Un seul « Enregistrer », annulable. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { Button, Chip, Chips, Field, Input, Segmented } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";
import { num } from "../../lib/format.js";
import { GOALS } from "../../domain/program.js";
import { BodyFields, bodyErrors, bodyForm, bodyPatch } from "../shared/body-fields.js";
import { LEVEL_NAME, LEVEL_TEXT, NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").NutritionMode} NutritionMode */
/** @typedef {{ firstName: string, level: Level, goal: Client["goal"]["type"], meals: NutritionMode, keep: boolean, cm: string, year: string, sex: 'F'|'M'|'X' }} ProfileForm */

/** Suivi des repas, dit simplement. @type {Record<NutritionMode, { label: string, text: string }>} */
export const MEALS = {
  aucune: { label: "Rien", text: "Pas de suivi des repas." },
  habitudes: { label: "En mots", text: "Tu notes tes repas avec tes mots, sans aucun chiffre." },
  calories: { label: "Calories", text: "Le total du jour et la moyenne de la semaine, face à une cible. Jamais un verdict sur un repas." },
  macros: { label: "Détail", text: "Calories et protéines, avec ce qu'il reste dans la journée." },
};
/** Avec des chiffres ? @param {NutritionMode} m */
const withNumbers = m => m === "calories" || m === "macros";

/** Ce que l'écran montre au départ. @param {Client} me @returns {ProfileForm} */
export const formOf = me => ({
  firstName: me.firstName || "", level: me.level, goal: (me.goal && me.goal.type) || "remise_en_forme", meals: E.nutritionModeOf(me), keep: !!E.coachTargetsOf(me),
  ...bodyForm(me),
});

/**
 * Seulement ce qui change (`E.updateClient`). L'objectif garde sa phrase tant que son type ne change pas ; la cible du coach
 * ne s'efface que si l'élève le demande, ou si elle arrête les chiffres.
 * @param {ProfileForm} f @param {Client} me @param {string} [today] pour un âge tapé à la place de l'année (« 34 ans »)
 */
export function patchOf(f, me, today = "") {
  const was = formOf(me);
  /** @type {Record<string, any>} */
  const p = {};
  const first = f.firstName.trim();
  if (first && first !== was.firstName) p.firstName = first;
  if (f.level !== was.level) p.level = f.level;
  if (f.goal !== was.goal) p.goal = { type: f.goal, label: (GOALS.find(g => g.id === f.goal) || { label: "" }).label };
  // Le mode par défaut dépend du niveau : celui montré à l'écran est enregistré dès que l'un des deux change.
  if (f.meals !== was.meals || (f.level !== was.level && f.meals !== E.nutritionModeOf({ ...me, level: f.level }))) p.nutrition = f.meals;
  if (E.coachTargetsOf(me) && (!f.keep || !withNumbers(f.meals))) p.targets = null;
  if (withNumbers(f.meals)) Object.assign(p, bodyPatch(me, f, today));
  return p;
}

/**
 * La cible que donnerait ce profil, en une phrase.
 * @param {World} w @param {Client} me @param {ProfileForm} f @param {number} now
 */
export function targetLine(w, me, f, now) {
  if (!withNumbers(f.meals)) return "";
  const p = patchOf(f, me, E.todayOf(me, now)), next = E.clientOf(E.updateClient(w, { clientId: me.id, patch: p }, now), me.id) || me;
  const tf = E.targetFor(next, E.daysOf(w, me.id), E.todayOf(me, now), { program: E.programFor(w, me.id), seen: false, solo: true }), { target, missing, held } = tf;
  // Manger moins n'a pas de sens en ce moment (engine/care.js) : la phrase d'Aujourd'hui, jamais une cible en déficit.
  const careful = E.careLine(tf, f.meals);
  if (careful) return `${held ? `Ta cible de ${num(held, 0)} kcal n'est pas affichée en ce moment. ` : ""}${careful}`;
  if (target) return `${target.byCoach ? "Ta cible reste" : "Ta cible"}${NB}: ${num(target.kcal, 0)} kcal par jour, en moyenne sur la semaine.${target.byCoach ? "" : " Calculée d'après ton poids, elle suivra tes pesées."}`;
  const need = { poids: "une pesée récente (dans Aujourd'hui)", taille: "ta taille", "âge": "ton année de naissance", sexe: "ton sexe, pour le calcul" };
  const list = missing.map(m => /** @type {Record<string, string>} */ (need)[m] || m);
  return `Pour calculer une cible, il manque ${list.length > 1 ? `${list.slice(0, -1).join(", ")} et ${list[list.length - 1]}` : list[0]}. Sans ça, seulement tes totaux.`;
}

/** Résumé de la ligne « Mon profil » : « Essentiel · Remise en forme · repas en mots ». @param {Client} me */
export function profileSummary(me) {
  const meals = E.nutritionModeOf(me);
  return [LEVEL_NAME[me.level], (GOALS.find(g => g.id === me.goal?.type) || { label: "" }).label, meals === "aucune" ? "sans suivi des repas" : meals === "habitudes" ? "repas en mots" : "calories suivies"].filter(Boolean).join(" · ");
}

/**
 * Feuille « Mon profil », montée quand elle s'ouvre.
 * @param {{ w: World, me: Client, onClose: () => void }} props
 */
export function SoloProfileSheet({ w, me, onClose }) {
  const toast = useToast();
  const [f, setF] = useState(() => formOf(me));
  /** @param {Partial<ProfileForm>} x */
  const set = x => setF(v => ({ ...v, ...x }));
  const today = E.todayOf(me, Date.now()), patch = useMemo(() => patchOf(f, me, today), [f, me, today]);
  // « Enregistrer » touché avec une faute : elle s'affiche, jamais un bouton gris sans raison.
  const [tried, setTried] = useState(false);
  const line = useMemo(() => targetLine(w, me, f, Date.now()), [w, me, f]);
  const fixed = E.coachTargetsOf(me);
  const numbers = withNumbers(f.meals), err = bodyErrors(f, today), bad = numbers && !f.keep && !!(err.cm || err.year);
  const modes = /** @type {NutritionMode[]} */ (["aucune", "habitudes", "calories", ...(E.nutritionModeOf(me) === "macros" || f.level === "expert" ? ["macros"] : [])]);
  const save = () => {
    if (bad) { haptic("warn"); setTried(true); return; }
    const at = Date.now();
    const token = Object.keys(patch).length ? store.update("Mon profil", x => E.updateClient(x, { clientId: me.id, patch }, at)) : null;
    onClose();
    if (!token) return;
    haptic("success");
    toast("Profil enregistré.", { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title="Mon profil" size="full"
    footer=${html`<${Button} kind="primary" block disabled=${(!Object.keys(patch).length && !bad) || !f.firstName.trim()} onClick=${save}>Enregistrer<//>`}>
    <div class="stack" style="--gap:20px">
      <${Field} label="Prénom"><${Input} value=${f.firstName} label="Prénom" maxLength=${40} autoComplete="given-name" onInput=${(/** @type {string} */ v) => set({ firstName: v })} /><//>
      <div class="field">
        <span class="label">Ce que l'app montre</span>
        <${Segmented} label="Ce que l'app montre" value=${f.level} options=${/** @type {Level[]} */ (["essentiel", "complet", "expert"]).map(v => ({ value: v, label: LEVEL_NAME[v] }))}
          onChange=${(/** @type {Level} */ v) => set({ level: v })} />
        <p class="hint">${LEVEL_TEXT[f.level]}</p>
      </div>
      <div class="field">
        <span class="label">Ton objectif</span>
        <div class="sp-goals"><${Chips} label="Ton objectif">${GOALS.map(g => html`<${Chip} key=${g.id} pressed=${f.goal === g.id} onClick=${() => { haptic("tick"); set({ goal: /** @type {any} */ (g.id) }); }}>${g.label}<//>`)}<//></div>
        ${f.goal !== me.goal?.type && html`<p class="hint">Ton programme ne change pas tout seul${NB}: tu peux en choisir un autre juste en dessous, dans Moi.</p>`}
      </div>
      <div class="field">
        <span class="label">Tes repas</span>
        <${Segmented} label="Tes repas" value=${f.meals} options=${modes.map(v => ({ value: v, label: MEALS[v].label }))} onChange=${(/** @type {NutritionMode} */ v) => set({ meals: v })} />
        <p class="hint">${MEALS[f.meals].text}</p>
      </div>
      ${numbers && fixed && html`<div class="field">
        <span class="label">Ta cible</span>
        <${Segmented} label="Ta cible" value=${f.keep} options=${[{ value: true, label: "La garder" }, { value: false, label: "La recalculer" }]} onChange=${(/** @type {boolean} */ v) => set({ keep: v })} />
        <p class="hint">${num(fixed.kcal, 0)} kcal${NB}: c'est la cible fixée pendant ton suivi.</p>
      </div>`}
      ${numbers && !f.keep && html`<${BodyFields} mine f=${f} set=${set} today=${today} tried=${tried} />`}
      ${line && html`<p class="small" role="status">${line}</p>`}
    </div>
  <//>`;
}
