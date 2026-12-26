// @ts-check
/* Fiche élève, onglet « Nutrition » : ce que mange cette personne, en un coup d'œil. D'abord ce qui attend une réponse (un échange demandé, swap-ask.js),
   puis sa semaine en couleurs et les repas du jour touché, avec leurs photos ; ensuite sa journée type. Ses repères, ce que montre son app
   et ses suivis sont chacun derrière une ligne. Un repas pas noté ne dit rien : jamais « sauté » sans que l'élève l'ait dit. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { addDays, fmtDM, fmtDayRel, fmtLong } from "../../lib/dates.js";
import { cap, joinFr, num, parseTyped, plural } from "../../lib/format.js";
import { weighCheck, mealMacros } from "../../domain/plausible.js";
import { splitMacros } from "../../domain/nutrition.js";
import { DIETS } from "../../domain/meal-ideas.js";
import { cheerMeal, clientOf, coachDaysOf, coachNutrition, coachSees, coachTargetsOf, draftPlan, fitPlan, foodSay, foodWeek, logMeasures, mealMoment, mealsOf, mealsShared, nutritionModeOf, oftenSkipped, planOf, planTotal, removeTracker, saidValue, setMealPlan, studentAway, todayOf, trackSeries, trackersOf, tzOf, updateClient, MOMENT_NAMES } from "../../engine/index.js";
import { AiBadge, Button, Choices, Empty, Field, IconButton, Input, Notice, Segmented, Stepper, Chip } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { BarChart } from "../../ui/charts.js";
import { useConfirm, useToast } from "../../ui/screen.js";
import { BodyFields, bodyErrors, bodyForm, bodyPatch, bodySaid } from "../shared/body-fields.js";
import { MacroChips, MealShot, Plate, PlanList, PlanTotal, WeekCard, isAbout, kcalTxt, perOf } from "../shared/food-ui.js";
import { DietChips } from "../shared/food-edit.js";
import { PlanEditor } from "../shared/plan-editor.js";
import { AddTracker } from "../shared/track-edit.js";
import { useFile } from "../shared/use-file.js";
import { willRead } from "./away.js";
import { Line } from "./client-today.js";
import { NUTRITION_INFO } from "./invite-data.js";
import { SwapAsk, swapsOpen } from "./swap-ask.js";
import { deNom, queNom } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Meal} Meal */
/** @typedef {import("../../lib/types.js").PlanMeal} PlanMeal */
/** @typedef {import("../../engine/nutrition.js").DayNutrition} DayNutrition */
/** @typedef {import("../shared/food-ui.js").Per} Per */
/** @typedef {import("../shared/plan-editor.js").PlanDraft} PlanDraft */
/** Ce que reçoivent les parties de l'onglet. `onSay` : ouvre les messages, ce mot déjà écrit. @typedef {{ w: World, client: Client, now: number, nu: DayNutrition|null, per: Per, first: string, onSay: (text: string) => void }} Part */

const NB = "\u00a0";
/** Les quatre façons de suivre, les mêmes mots qu'à l'invitation. */
export const NUTRITION_CHOICES = NUTRITION_INFO.map(x => ({ ...x, icon: { macros: "utensils", calories: "flame", habitudes: "camera", aucune: "circle-x" }[x.value] }));

/** Ce qui manque pour calculer une cible, côté coach. @type {Record<string, string>} */
const MISSING = { poids: "une pesée récente", taille: "sa taille", "âge": "son année de naissance", sexe: "son sexe" };
/** « sa taille et son sexe » : ce qui manque au calcul, "" si tout y est. @param {any} nut */
const missSaid = nut => joinFr(nut && Array.isArray(nut.missing) ? nut.missing.map((/** @type {string} */ k) => MISSING[k] || k) : []);
/** Ce que la fiche peut porter : le coach le note lui-même (« Compléter sa fiche »). La pesée, elle, vient d'une balance. */
const ON_FICHE = ["taille", "âge", "sexe"];

/**
 * Phrase de la cible nutrition, côté coach : fixée par toi, calculée (poids et objectif), ou ce qui manque.
 * Jamais de cible inventée : sans cible du moteur, on dit ce qui manque.
 * @param {any} nut résultat de `E.coachNutrition(world, clientId, now)` @param {string} mode
 */
export function targetLine(nut, mode) {
  if (mode !== "calories" && mode !== "macros") return "";
  const t = nut && nut.target;
  // Manger moins n'a pas de sens en ce moment (grossesse, feu vert attendu…) : le moteur dit pourquoi au coach.
  const note = nut && nut.coachNote ? ` ${nut.coachNote}` : "";
  if ((!t || !Number.isFinite(t.kcal)) && note) return note.trim();
  if (!t || !Number.isFinite(t.kcal)) {
    const miss = missSaid(nut);
    return miss ? `Pas encore de cible : il manque ${miss}. Tu peux aussi la fixer toi-même.` : "Pas encore de cible : fixe-la toi-même.";
  }
  const what = `${t.about ? "environ " : ""}${mode === "macros" && Number.isFinite(t.protein) && t.protein > 0 ? `${num(t.kcal, 0)} kcal et ${num(t.protein, 0)} g de protéines par jour` : `${num(t.kcal, 0)} kcal par jour`}`;
  // Jamais son poids ici : l'élève ne le partage peut-être pas (VE-10).
  return `${t.byCoach ? `Cible fixée par toi : ${what}.` : t.rest ? `Cible d'entretien calculée par l'app : ${what}.` : `Cible calculée pour son poids et son objectif : ${what}.`}${t.about ? " Arrondie ici, parce que son poids n'est pas partagé avec toi : son app a le chiffre exact." : ""}${note}`;
}

/**
 * « Compléter sa fiche », sur place : taille, année de naissance, sexe, et une pesée si elle manque et que l'élève partage son
 * poids. La cible se calcule pendant qu'on remplit, un geste enregistre tout, et tout s'annule.
 * @param {{ w: World, client: Client, now: number, first: string, mode: string, missing: string[], onClose: () => void }} props
 */
function FicheFill({ w, client, now, first, mode, missing, onClose }) {
  const toast = useToast(), today = todayOf(client, now);
  const [f, setF] = useState(() => bodyForm(client));
  const [kg, setKg] = useState("");
  const [tried, setTried] = useState(false);
  const weigh = missing.includes("poids") && coachSees(client, "corps");
  const n = parseTyped(kg, "kg"), doubt = !weigh || !kg.trim() ? "" : Number.isFinite(n) ? (weighCheck(n, null) || { msg: "" }).msg : "Un poids en kilos, par exemple 64,5.";
  const err = bodyErrors(f, today), bad = !!(err.cm || err.year || doubt), patch = bodyPatch(client, f, today), any = Object.keys(patch).length > 0 || (weigh && !!kg.trim());
  /** Tout ce qui est rempli, d'un seul geste. @param {World} x @param {number} t */
  const apply = (x, t) => {
    const y = Object.keys(patch).length ? updateClient(x, { clientId: client.id, patch, tell: true }, t) : x;
    return weigh && kg.trim() && !doubt ? logMeasures(y, { clientId: client.id, values: {}, kg: Math.round(n * 10) / 10, by: "coach" }, t) : y;
  };
  const next = useMemo(() => (bad ? w : apply(w, now)), [w, JSON.stringify(patch), kg, bad]), seen = coachNutrition(next, client.id, now), lack = seen && !seen.target && !seen.coachNote ? missSaid(seen) : "";
  const line = lack ? `Il manque encore ${lack}.` : targetLine(seen, mode);
  const save = () => {
    if (bad) { haptic("warn"); setTried(true); return; }
    const t = Date.now(), token = store.update(`Fiche ${deNom(first)} complétée`, x => apply(x, t));
    if (!token) { onClose(); return; }
    haptic("success");
    onClose();
    const nut = coachNutrition(store.get(), client.id, t), kcal = nut && nut.target && !nut.target.byCoach ? nut.target : null;
    toast(`Fiche ${deNom(first)} : ${bodySaid(clientOf(store.get(), client.id), today) || "à jour"}. ${kcal ? `Cible calculée : ${kcal.about ? "environ " : ""}${num(kcal.kcal, 0)} kcal par jour. ` : ""}${willRead(w, client, "", first)}`.trim(), { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="stack ca-nut-edit" style="--gap:12px">
    <${BodyFields} f=${f} set=${(/** @type {any} */ p) => setF(x => ({ ...x, ...p }))} today=${today} tried=${tried} />
    ${weigh && html`<${Field} label="Son poids aujourd'hui (facultatif)" error=${tried && doubt ? doubt : null} hint=${`En kilos. Sinon, sa cible se calcule à sa prochaine pesée.`}>
      <${Input} value=${kg} label="Son poids aujourd'hui" inputMode="decimal" maxLength=${12} placeholder="64,5" onInput=${setKg} /><//>`}
    <p class="small wrap-any" role="status" style="margin:0">${line}</p>
    <div class="ca-row-acts">
      <${Button} kind="primary" icon="check" disabled=${!any && !bad} onClick=${save}>Enregistrer<//>
      <button type="button" class="btn ghost ca-tap" onClick=${onClose}>Annuler</button>
    </div>
  </div>`;
}

/* ================= Réglages : ce que montre son app, et ses repères ================= */

/**
 * Le mode de suivi (ce que son app montre), la cible, fixée par le coach ou calculée, et ce que cette personne ne mange pas.
 * @param {{ w: World, client: Client, now: number }} props
 */
export function NutritionSection({ w, client, now }) {
  const toast = useToast();
  const first = client.firstName || "ton élève";
  const mode = nutritionModeOf(client);
  const nut = coachNutrition(w, client.id, now);
  const mine = coachTargetsOf(client);
  const t0 = nut && nut.target;
  const [edit, setEdit] = useState(/** @type {{ kcal: number, protein: number, fat: number|null }|null} */ (null)), [fill, setFill] = useState(false);
  const label = (/** @type {string} */ m) => (NUTRITION_CHOICES.find(c => c.value === m) || NUTRITION_CHOICES[0]).label.toLowerCase();

  /** @param {string} m */
  const setMode = m => {
    if (m === mode) return;
    const t = Date.now();
    const token = store.update(`Nutrition ${deNom(first)}`, x => updateClient(x, { clientId: client.id, nutrition: m }, t));
    if (!token) { toast("Rien n'a changé.", { tone: "danger" }); return; }
    haptic("success");
    toast(`Nutrition ${deNom(first)} : ${label(m)}. ${willRead(w, client, "Son app s'adapte tout de suite.", first)}`, { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {{ kcal: number, protein: number, carbs?: number, fat?: number }|null} targets */
  const saveTargets = targets => {
    const t = Date.now();
    const token = store.update(`Cible nutrition ${deNom(first)}`, x => updateClient(x, { clientId: client.id, targets }, t));
    if (!token) { toast("Cible hors limites : entre 800 et 8 000 kcal.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    setEdit(null);
    toast(`Cible ${deNom(first)} : ${targets ? `${num(targets.kcal, 0)} kcal par jour` : "calculée par l'app"}. ${willRead(w, client, "", first)}`.trim(), { tone: "ok", undo: () => store.revert(token) });
  };
  const open = () => { haptic("tap"); setEdit({ kcal: mine ? mine.kcal : t0 && Number.isFinite(t0.kcal) ? t0.kcal : 2000, protein: (mine && mine.protein) || (t0 && t0.protein) || 120, fat: mine && mine.carbs !== null ? mine.fat : null }); };
  const numbers = mode === "calories" || mode === "macros";
  const line = targetLine(nut, mode);
  // Ce qui manque au calcul et que la fiche peut porter : le coach le note ici ; déjà là, il voit avec quoi l'app calcule.
  const missing = nut && Array.isArray(nut.missing) ? nut.missing : [], gap = missing.some(k => ON_FICHE.includes(k)), none = !(nut && nut.target);
  const said = !gap && nut && nut.target && !mine ? bodySaid(client, todayOf(client, now)) : "";
  // Glucides : ce qui reste des calories, protéines et lipides posés. Lipides laissés à l'app : elle répartit.
  const auto = edit ? splitMacros(edit.kcal, edit.protein) : null, fat = edit && auto ? edit.fat ?? auto.fat : 0, carbs = edit && auto ? (edit.fat === null ? auto.carbs : Math.round((edit.kcal - edit.protein * 4 - fat * 9) / 20) * 5) : 0;
  const save = () => { if (edit) saveTargets({ kcal: edit.kcal, protein: mode === "macros" ? edit.protein : (mine && mine.protein) || 0, ...(mode === "macros" && edit.fat !== null ? { carbs, fat } : {}) }); };
  return html`<div class="stack" style="--gap:20px">
    <div class="field"><p class="small sub" style="margin:0">${studentAway(w, client) ? `En démo, ton choix reste ici : il ne change rien sur son téléphone, et les repas ${deNom(first)} n'arrivent pas ici.` : `Ce ${queNom(first)} voit de ses repas dans son app. Tu peux changer quand tu veux.`}</p>
      <${Choices} label="Suivi nutrition" value=${mode} onChange=${setMode} cols=${2} options=${NUTRITION_CHOICES} /></div>
    ${numbers && !edit && !fill && html`<div class="ca-nut-target">
      <p class="small wrap-any" style="margin:0">${line}</p>
      ${mode === "macros" && t0 && t0.carbs !== null && t0.fat !== null && html`<${MacroChips} m=${/** @type {any} */ (t0)} />`}
      ${said && html`<p class="xs muted wrap-any" style="margin:0">Avec sa fiche : ${said}. <button type="button" class="link" onClick=${() => { haptic("tap"); setFill(true); }}>Corriger</button></p>`}
      <div class="ca-row-acts">
        ${gap && none && html`<${Button} kind="primary" icon="user" onClick=${() => { haptic("tap"); setFill(true); }}>Compléter sa fiche<//>`}
        <${Button} kind="secondary" icon="pencil" onClick=${open}>${mine ? "Changer la cible" : "Fixer la cible"}<//>
        ${mine && html`<button type="button" class="btn ghost ca-tap" onClick=${() => saveTargets(null)}>Laisser l'app calculer</button>`}
      </div>
    </div>`}
    ${numbers && fill && html`<${FicheFill} w=${w} client=${client} now=${now} first=${first} mode=${mode} missing=${missing} onClose=${() => setFill(false)} />`}
    ${numbers && edit && html`<div class="stack ca-nut-edit" style="--gap:12px">
      <div class="ca-log-f"><span class="small">Calories par jour</span><${Stepper} value=${edit.kcal} onChange=${(/** @type {number} */ v) => setEdit({ ...edit, kcal: v })} step=${50} min=${800} max=${8000} unit="kcal" label="Calories par jour" decimals=${0} /></div>
      ${mode === "macros" && html`<div class="ca-log-f"><span class="small">Protéines par jour</span><${Stepper} value=${edit.protein} onChange=${(/** @type {number} */ v) => setEdit({ ...edit, protein: v })} step=${5} min=${0} max=${500} unit="g" label="Protéines par jour" decimals=${0} /></div>
        ${edit.fat !== null && html`<div class="ca-log-f"><span class="small">Lipides par jour</span><${Stepper} value=${fat} onChange=${(/** @type {number} */ v) => setEdit({ ...edit, fat: v })} step=${5} min=${20} max=${400} unit="g" label="Lipides par jour" decimals=${0} /></div>`}
        <p class="small sub tnum" role="status" style="margin:0">${carbs < 0 ? "Protéines et lipides dépassent déjà les calories." : edit.fat === null ? html`${`Le reste, réparti par l'app${NB}: ${carbs}${NB}g de glucides et ${fat}${NB}g de lipides.`} <button type="button" class="link" onClick=${() => { haptic("tap"); setEdit({ ...edit, fat: auto ? auto.fat : 70 }); }}>Régler</button>` : `Ce qui reste${NB}: ${carbs}${NB}g de glucides.`}</p>`}
      <div class="ca-row-acts">
        <${Button} kind="primary" icon="check" disabled=${mode === "macros" && carbs < 0} onClick=${save}>Enregistrer<//>
        <button type="button" class="btn ghost ca-tap" onClick=${() => setEdit(null)}>Annuler</button>
      </div>
    </div>`}
    ${mode !== "aucune" && html`<${DietChips} c=${client} first=${first} />`}
  </div>`;
}

/* ================= Sa semaine, et les repas du jour touché ================= */

/** @type {Record<string, string>} */
const MINE = { matin: "ton petit-déjeuner", midi: "ton déjeuner", gouter: "ta collation", soir: "ton dîner" };
const WEEKDAY = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
/** « ton déjeuner de lundi », « ta collation d'hier » : un repas, dit à qui l'a mangé. @param {Meal} m @param {string} tz @param {string} date @param {string} today */
function yours(m, tz, date, today) {
  const at = mealMoment(m, tz), rel = date === today ? "d'aujourd'hui" : date === addDays(today, -1) ? "d'hier" : date > addDays(today, -7) ? `de ${WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()]}` : `du ${fmtLong(date).replace(/^\p{L}+ /u, "")}`;
  return `${(at && MINE[at]) || "ton repas"} ${rel}`;
}
/** Un mot d'un toucher, sous un repas. */
const PRAISE = ["Belle assiette !", "Bien joué !", "Top, continue comme ça !"];

/** @param {Part} p */
function Week({ w, client, now, nu, per, first, onSay }) {
  const today = todayOf(client, now), seen = coachDaysOf(w, client.id), tz = tzOf(client), [back, setBack] = useState(0), to = addDays(today, -7 * back);
  const wk = foodWeek(w, client.id, to, seen, today), t = per !== "rien" && nu ? nu.target : null, say = back ? null : foodSay(w, client.id, now);
  const older = useMemo(() => Object.keys(seen).some(k => k < wk.days[0].date && mealsOf(seen[k]).length > 0), [seen, to]);
  const [pick, setPick] = useState(""), had = wk.days.filter(d => d.meals > 0), at = wk.days.find(d => d.date === pick) || had[had.length - 1] || wk.days[6], meals = mealsOf(seen[at.date]);
  const [open, setOpen] = useState(""), sel = meals.find(m => m.id === open) || null;
  if (!had.length && !older && !back) return html`<section class="nu-card plain" aria-label="Sa semaine"><${Plate} size=${84} /><h2 class="h3">Aucun repas noté pour l'instant</h2>
    <p class="small sub">${per === "rien" ? `${first} prend son plat en photo ou l'écrit, tu le vois ici.` : `${first} prend son plat en photo, l'app compte les calories, tu vois tout ici.`}</p>
    <${Button} kind="soft" icon="message-circle" onClick=${() => onSay(`Prends ton prochain repas en photo, dans l'onglet Nutrition${per === "rien" ? "" : " : les calories se comptent toutes seules"}. Je regarde ça avec toi.`)}>Lui proposer<//></section>`;
  const move = (/** @type {number} */ n) => { haptic("tick"); setBack(back + n); setPick(""); };
  const side = older || back ? html`<span class="nu-weeknav"><${IconButton} icon="chevron-left" label="La semaine d'avant" disabled=${!older} onClick=${() => move(1)} /><span class="small sub tnum">${back ? `${fmtDM(wk.days[0].date)} au ${fmtDM(to)}` : "sept jours"}</span><${IconButton} icon="chevron-right" label="La semaine d'après" disabled=${!back} onClick=${() => move(-1)} /></span>` : null;
  return html`${say && html`<div class=${`nu-say ${say.tone}`}><${Icon} name=${say.icon} size=${20} /><p class="grow wrap-any">${say.text}</p><${Button} size="s" kind="secondary" onClick=${() => { haptic("tap"); onSay(say.ask); }}>${say.id === "bien" ? "Féliciter" : "Lui écrire"}<//></div>`}
    <${WeekCard} title="Sa semaine" side=${side} wk=${wk} per=${per} target=${t} value=${at.date} today=${today} onPick=${setPick} />
    <section aria-label="Les repas de ce jour"><div class="between nu-dayhead"><h2 class="h3">${cap(fmtDayRel(at.date, today))}</h2>${per !== "rien" && at.kcal > 0 && html`<span class="small sub tnum">${[kcalTxt(at.kcal), per === "macros" ? `${num(at.protein, 0)}${NB}g de protéines` : ""].filter(Boolean).join(" · ")}</span>`}</div>
      ${meals.length ? html`<div class="nu-pics">${meals.map(m => html`<${MealShot} key=${m.id} meal=${m} per=${per} tz=${tz} onOpen=${() => setOpen(m.id)} />`)}</div>` : html`<p class="small sub">Rien de noté ce jour-là.</p>`}</section>
    ${sel && html`<${MealView} key=${sel.id} client=${client} date=${at.date} today=${today} meal=${sel} per=${per} first=${first} onSay=${onSay} onClose=${() => setOpen("")} />`}`;
}

/** Un repas de l'élève, chez son coach : la photo, ce qu'il y a dedans, et un bravo d'un toucher. @param {{ client: Client, date: string, today: string, meal: Meal, per: Per, first: string, onSay: (text: string) => void, onClose: () => void }} p */
function MealView({ client, date, today, meal, per, first, onSay, onClose }) {
  const toast = useToast(), { url } = useFile(meal.blobId), tz = tzOf(client), n = mealMacros(meal), foods = meal.foods || [], about = isAbout(meal), its = yours(meal, tz, date, today), at = mealMoment(meal, tz);
  const cheer = (/** @type {string} */ text) => {
    const token = store.update(`Bravo à ${first}`, x => cheerMeal(x, { clientId: client.id, date, mealId: meal.id, text, said: `${text} ${cap(its)} : ${meal.label}.` }, Date.now()));
    if (!token) return;
    haptic("success");
    onClose();
    toast(`« ${text} » : envoyé à ${first}.`, { icon: "thumbs-up", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${[at ? MOMENT_NAMES[at] : "Repas", fmtDayRel(date, today).toLowerCase()].join(", ")} footer=${html`<${Button} kind="secondary" block icon="message-circle" onClick=${() => { onClose(); onSay(`À propos de ${its} (${meal.label}) : `); }}>Lui écrire<//>`}>
    <div class="stack" style="--gap:18px">
      ${url ? html`<div class="nu-shot"><img src=${url} alt=${`Photo du repas${NB}: ${meal.label}`} /></div>` : foods.length > 0 && html`<div class="nu-shot plate"><${Plate} foods=${foods} size=${132} /></div>`}
      <div class="nu-meal-head"><span class="h2 wrap-any">${meal.label}</span>${per !== "rien" && n.kcal > 0 && html`<div class="nu-total"><span class="big-num tnum">${`${about ? `≈${NB}` : ""}${num(n.kcal, 0)}`}</span><span class="sub">kcal</span></div>${per === "macros" && html`<${MacroChips} m=${n} />`}`}</div>
      ${meal.text && meal.text.trim().toLowerCase() !== meal.label.trim().toLowerCase() && html`<blockquote class="ca-quote"><p class="pre wrap-any">${meal.text}</p></blockquote>`}
      ${foods.length > 0 && html`<ul class="nu-foods">${foods.map((f, i) => html`<li key=${`${f.name}${i}`}><i class=${`nu-dot ${f.group || "autre"}`} aria-hidden="true"></i><span class="grow wrap-any">${f.name}</span>${per !== "rien" && html`<span class="small sub tnum">${`${num(f.g, 0)}${NB}g · ${kcalTxt(f.kcal)}`}</span>`}</li>`)}</ul>`}
      ${per !== "rien" && meal.by === "ia" && html`<p class="xs muted"><${AiBadge} /> Portions estimées${meal.blobId ? " sur la photo" : ""}.</p>`}
      ${meal.cheer ? html`<div class="nu-cheer"><${Icon} name="thumbs-up" size=${18} /><span>${`Tu as écrit${NB}: ${meal.cheer.text}`}</span></div>`
        : html`<div class="field"><span class="label">Féliciter d'un toucher</span><div class="nu-wrap">${PRAISE.map(x => html`<${Chip} key=${x} icon="thumbs-up" onClick=${() => cheer(x)}>${x}<//>`)}</div></div>`}
    </div>
  <//>`;
}

/* ================= Sa journée type ================= */

/** Un repas de plus ou de moins de 8 % : la journée type ne suit plus le repère. */
const APART = 0.08;
/** @param {Part & { seen: boolean }} p */
function PlanCard({ w, client, now, nu, per, first, seen }) {
  const toast = useToast(), confirm = useConfirm(), plan = planOf(client), [rest, setRest] = useState(false), [edit, setEdit] = useState(/** @type {PlanDraft|null} */ (null));
  const t = per !== "rien" && nu ? nu.target : null, often = seen ? oftenSkipped(w, client.id, now) : null, mine = !!plan && plan.by === "coach";
  const others = useMemo(() => (w.clients || []).flatMap(c => { const p = c && c.id !== client.id ? planOf(c) : null; return p && p.by === "coach" ? [{ id: c.id, name: c.firstName || "Sans prénom", meals: p.meals }] : []; }), [w.clients]);
  const draft = (/** @type {number} */ s) => draftPlan(w, { clientId: client.id, seed: s, coach: true }, Date.now());
  /** @param {PlanDraft} d @param {string} [said] */
  const save = (d, said = "") => {
    const token = store.update(`Journée type ${deNom(first)}`, x => setMealPlan(x, { clientId: client.id, meals: d.meals, rest: d.rest, note: d.note, by: "coach" }, Date.now()));
    setEdit(null);
    if (!token) return;
    haptic("success");
    toast(`${said || `Journée type ${deNom(first)} enregistrée.`} ${willRead(w, client, `${first} la trouve dans sa nutrition.`, first)}`, { tone: "ok", undo: () => store.revert(token) });
  };
  const drop = async () => {
    if (!await confirm({ title: `Retirer sa journée type${NB}?`, text: "Ses repas déjà notés restent.", confirmLabel: "Retirer", cancelLabel: "La garder" })) return;
    const token = store.update(`Journée type ${deNom(first)} retirée`, x => setMealPlan(x, { clientId: client.id, meals: null }, Date.now()));
    if (token) toast("Journée type retirée.", { icon: "trash-2", undo: () => store.revert(token) });
  };
  const start = (/** @type {PlanMeal[]} */ meals) => { haptic("tap"); setEdit(plan ? { meals: plan.meals, rest: plan.rest || null, note: mine ? plan.note || "" : "" } : { meals, rest: null, note: "" }); };
  const editor = edit && html`<${PlanEditor} title=${`Journée type ${deNom(first)}`} start=${edit} numbers=${per !== "rien"} diet=${client.diet} target=${t} first=${first} draft=${t ? draft : undefined} others=${others} saveLabel="Enregistrer" onSave=${(/** @type {PlanDraft} */ d) => save(d)} onClose=${() => setEdit(null)} />`;
  if (!plan) return html`<section class="nu-card col" aria-label="Sa journée type"><h2 class="h3">Sa journée type</h2>
    <p class="small sub">${`Des repas prêts à suivre. ${first} coche, saute ou échange, et l'app propose d'ajuster la suite.`}</p>
    ${t ? html`<${Button} kind="soft" block icon="wand-sparkles" onClick=${() => start(draft(0) || [])}>Proposer une journée<//><div class="nu-links"><button type="button" class="nu-link" onClick=${() => start([])}><${Icon} name="pencil" size=${18} />L'écrire moi-même</button></div>`
      : html`<${Button} kind="soft" block icon="pencil" onClick=${() => start([])}>L'écrire<//>`}${editor}</section>`;
  const list = rest && plan.rest ? plan.rest : plan.meals, has = planTotal(list), apart = t && has.kcal ? Math.abs(has.kcal - t.kcal) / t.kcal : 0;
  const fit = t && apart > APART ? fitPlan(list, t) : null, closer = fit && t ? Math.abs(planTotal(fit).kcal - t.kcal) / t.kcal < apart / 2 : false;
  return html`<section class="nu-card col" aria-label="Sa journée type">
    <div class="between"><h2 class="h3">Sa journée type</h2><span class="small sub">${mine ? `depuis le ${fmtDM(todayOf(client, plan.at)).replace(/\.$/, "")}` : `faite par ${first}`}</span></div>
    ${plan.rest && html`<${Segmented} label="Quel jour" value=${rest ? "repos" : "seance"} options=${[{ value: "seance", label: "Jours de séance" }, { value: "repos", label: "Jours de repos" }]} onChange=${(/** @type {string} */ v) => setRest(v === "repos")} />`}
    <${PlanTotal} meals=${list} per=${per} target=${t} />
    ${closer && fit && html`<div class="nu-links"><button type="button" class="nu-link" onClick=${() => save(rest && plan.rest ? { meals: plan.meals, rest: fit, note: plan.note || "" } : { meals: fit, rest: plan.rest || null, note: plan.note || "" }, "Portions ajustées au repère.")}><${Icon} name="target" size=${18} />Ajuster les portions au repère</button></div>`}
    <${PlanList} meals=${list} per=${per} tags=${often ? { [often.id]: `« Sauté » ${plural(often.times, "fois", "fois")} en sept jours` } : {}} />
    <div class="nu-links"><button type="button" class="nu-link" onClick=${() => start([])}><${Icon} name="pencil" size=${18} />Modifier</button><button type="button" class="nu-link" onClick=${drop}><${Icon} name="trash-2" size=${18} />Retirer</button></div>
    ${editor}</section>`;
}

/* ================= Ses suivis ================= */

/** Ce que cette personne suit chaque jour, deux semaines en un coup d'œil. Ce qu'elle garde pour elle n'arrive jamais ici. @param {Part & { onClose: () => void }} p */
function Tracks({ w, client, now, first, onClose }) {
  const toast = useToast(), today = todayOf(client, now), seen = coachDaysOf(w, client.id), list = trackersOf(client).filter(t => !t.priv), [add, setAdd] = useState(false);
  const drop = (/** @type {{ id: string, name: string }} */ t) => {
    const token = store.update("Suivi retiré", x => removeTracker(x, { clientId: client.id, id: t.id }, Date.now()));
    if (token) toast(`« ${t.name} » ne se suit plus. Ce qui a été noté reste.`, { icon: "trash-2", undo: () => store.revert(token) });
  };
  if (add) return html`<${AddTracker} me=${client} coach="" first=${first} onClose=${() => { setAdd(false); if (!list.length) onClose(); }} />`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Ce que suit ${first}`} footer=${html`<${Button} kind="secondary" block icon="plus" onClick=${() => { haptic("tap"); setAdd(true); }}>Ajouter un suivi<//>`}>
    <div class="stack" style="--gap:22px">${list.map(t => {
      const serie = trackSeries(w, client.id, t.id, today, 14, seen), noted = serie.filter(x => x.value !== null), mean = noted.length ? noted.reduce((s, x) => s + Number(x.value), 0) / noted.length : 0;
      return html`<section key=${t.id} class="stack" style="--gap:6px" aria-label=${t.name}><div class="between"><h3 class="h3 hstack"><${Icon} name=${t.icon} size=${19} />${t.name}</h3><span class="small sub tnum">${noted.length ? `${t.kind === "note" ? `${num(mean, 1)} sur 5` : saidValue(t, Math.round(mean))} en moyenne` : "Pas encore noté"}</span></div>
        ${noted.length > 0 && html`<${BarChart} bars=${serie.map(x => ({ label: String(new Date(`${x.date}T12:00:00Z`).getUTCDate()), full: cap(fmtDayRel(x.date, today)), value: x.value || 0 }))} goal=${t.goal && t.kind !== "note" ? t.goal : undefined} height=${104} label=${`${t.name}, deux semaines`} fmt=${(/** @type {number} */ v) => (v ? saidValue(t, v) : "Rien de noté")} />`}
        <div class="between"><span class="small sub">${t.goal ? `${t.max ? "Au plus" : "But"}${NB}: ${saidValue(t, t.goal)} par jour` : t.kind === "note" ? "De 1 à 5" : ""}</span>${t.by === "coach" ? html`<button type="button" class="nu-link" onClick=${() => drop(t)}><${Icon} name="trash-2" size=${18} />Retirer</button>` : html`<span class="small sub">${`Choisi par ${first}`}</span>`}</div></section>`;
    })}</div>
  <//>`;
}

/* ================= L'onglet ================= */

/**
 * @param {{ w: World, client: Client, now: number, waiting: boolean, asked?: string, onSay: (text: string) => void }} props `waiting` : invitation pas
 *   encore ouverte ; `asked` : l'échange déjà posé à côté, dans la colonne des messages (grand écran)
 */
export function FoodTab({ w, client, now, waiting, asked = "", onSay }) {
  const toast = useToast(), first = (!client.provisionalName && client.firstName) || "ton élève", mode = nutritionModeOf(client), nu = coachNutrition(w, client.id, now), per = perOf(nu ? nu.mode : "");
  const [sheet, setSheet] = useState(/** @type {''|'reglages'|'suivis'} */ ("")), away = studentAway(w, client), shared = mealsShared(client), seen = shared && !away && !waiting;
  const setup = sheet === "reglages" && html`<${Sheet} open=${true} onClose=${() => setSheet("")} title=${`Nutrition ${deNom(first)}`} footer=${html`<${Button} kind="secondary" block onClick=${() => setSheet("")}>Fermer<//>`}><${NutritionSection} w=${w} client=${client} now=${now} /><//>`;
  if (mode === "aucune") {
    const on = () => {
      const token = store.update(`Nutrition ${deNom(first)}`, x => updateClient(x, { clientId: client.id, nutrition: "macros" }, Date.now()));
      if (!token) return;
      haptic("success");
      toast(`Nutrition allumée pour ${first}. ${willRead(w, client, "L'onglet arrive dans son app.", first)}`, { tone: "ok", undo: () => store.revert(token) });
    };
    return html`<${Empty} icon="utensils" title=${`Pas de nutrition avec ${first}`} text="Allume-la : son app gagne un onglet, avec la photo du plat, les calories et une journée type." action=${html`<${Button} kind="primary" icon="check" onClick=${on}>L'allumer<//>`} />`;
  }
  const p = { w, client, now, nu, per, first, onSay }, t = per !== "rien" && nu ? nu.target : null, label = (NUTRITION_CHOICES.find(c => c.value === mode) || NUTRITION_CHOICES[0]).label, diet = DIETS.filter(d => (client.diet || []).includes(d.value)).map(d => d.label.toLowerCase());
  const tracks = trackersOf(client).filter(x => !x.priv), asks = swapsOpen(client).filter(a => a.id !== asked);
  return html`<div class="ca-tabbody ca-food">
    ${away && html`<p class="small sub">${`En démo, les repas ${deNom(first)} restent sur son téléphone.`}</p>`}
    ${!shared && !away && html`<${Notice} icon="lock" title=${`${cap(first)} garde ses repas pour soi`} action=${html`<${Button} size="s" kind="secondary" onClick=${() => onSay("Si tu veux, partage-moi tes repas : onglet Nutrition, puis les réglages en haut. Je pourrai mieux t'aider.")}>Lui en parler<//>`}>Son app les suit, tu ne les vois pas.<//>`}
    ${nu && nu.coachNote && html`<${Notice} tone="warn" icon="heart">${nu.coachNote}<//>`}
    ${asks.map(a => html`<${SwapAsk} key=${a.id} client=${client} id=${a.id} first=${first} onNo=${onSay} />`)}
    ${seen && html`<${Week} ...${p} />`}
    <${PlanCard} ...${p} seen=${seen} />
    <ul class="list">
      <${Line} icon="target" tone="accent" title="Repères et affichage" sub=${cap([label.toLowerCase(), t ? `${t.about ? "environ " : ""}${num(t.kcal, 0)} kcal${per === "macros" && t.protein ? ` et ${num(t.protein, 0)} g de protéines` : ""}` : per !== "rien" && !(nu && nu.coachNote) ? "cible à compléter" : "", ...diet].filter(Boolean).join(", "))} onClick=${() => setSheet("reglages")} />
      ${(seen || tracks.length > 0) && html`<${Line} icon="droplet" tone="sky" title="Ses suivis" sub=${tracks.length ? cap(joinFr(tracks.map(x => x.name.toLowerCase()))) : "Eau, légumes, café… à toi de choisir"} onClick=${() => setSheet("suivis")} />`}
    </ul>
    ${setup}${sheet === "suivis" && html`<${Tracks} ...${p} onClose=${() => setSheet("")} />`}
  </div>`;
}
