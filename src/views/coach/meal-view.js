// @ts-check
/* Un repas d'élève, chez son coach : la photo, ce qu'il y a dedans, et un bravo d'un toucher. Ouvert depuis sa fiche (client-food.js)
   ou depuis « Dans leurs assiettes », sur l'accueil (plates-strip.js). */
import { html } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { addDays, fmtDayRel, fmtLong } from "../../lib/dates.js";
import { cap, num } from "../../lib/format.js";
import { mealMacros } from "../../domain/plausible.js";
import { MOMENT_NAMES, cheerMeal, mealMoment, noDoses, tzOf } from "../../engine/index.js";
import { AiBadge, Button, Chip } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import { MacroChips, Plate, isAbout, kcalTxt, mealName } from "../shared/food-ui.js";
import { useFile } from "../shared/use-file.js";
import { deNom } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Meal} Meal */
/** @typedef {import("../shared/food-ui.js").Per} Per */

const NB = "\u00a0";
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

/** Un repas de l'élève. `who` : hors de sa fiche, le titre dit de qui il s'agit. @param {{ client: Client, date: string, today: string, meal: Meal, per: Per, first: string, who?: boolean, onSay: (text: string) => void, onClose: () => void }} p */
export function MealView({ client, date, today, meal, per, first, who = false, onSay, onClose }) {
  const toast = useToast(), { url } = useFile(meal.blobId), tz = tzOf(client), n = mealMacros(meal), foods = meal.foods || [], about = isAbout(meal), its = yours(meal, tz, date, today), at = mealMoment(meal, tz), name = mealName(meal, per), words = per === "rien" ? noDoses(meal.text) : (meal.text || "").trim();
  const cheer = (/** @type {string} */ text) => {
    const token = store.update(`Bravo à ${first}`, x => cheerMeal(x, { clientId: client.id, date, mealId: meal.id, text, said: `${text} ${cap(its)} : ${name}.` }, Date.now()));
    if (!token) return;
    haptic("success");
    onClose();
    toast(`« ${text} » : envoyé à ${first}.`, { icon: "thumbs-up", undo: () => store.revert(token) });
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`${at ? MOMENT_NAMES[at] : "Repas"}${who ? ` ${deNom(first)}` : ""}, ${fmtDayRel(date, today).toLowerCase()}`} footer=${html`<${Button} kind="secondary" block icon="message-circle" onClick=${() => { onClose(); onSay(`À propos de ${its} (${name}) : `); }}>Lui écrire<//>`}>
    <div class="stack" style="--gap:18px">
      ${url ? html`<div class="nu-shot"><img src=${url} alt=${`Photo du repas${NB}: ${name}`} /></div>` : foods.length > 0 && html`<div class="nu-shot plate"><${Plate} foods=${foods} size=${132} /></div>`}
      <div class="nu-meal-head"><span class="h2 wrap-any">${name}</span>${per !== "rien" && n.kcal > 0 && html`<div class="nu-total"><span class="big-num tnum">${`${about ? `≈${NB}` : ""}${num(n.kcal, 0)}`}</span><span class="sub">kcal</span></div>${per === "macros" && html`<${MacroChips} m=${n} />`}`}</div>
      ${words && words.toLowerCase() !== name.trim().toLowerCase() && html`<blockquote class="ca-quote"><p class="pre wrap-any">${words}</p></blockquote>`}
      ${foods.length > 0 && html`<ul class="nu-foods">${foods.map((f, i) => html`<li key=${`${f.name}${i}`}><i class=${`nu-dot ${f.group || "autre"}`} aria-hidden="true"></i><span class="grow wrap-any">${f.name}</span>${per !== "rien" && html`<span class="small sub tnum">${`${num(f.g, 0)}${NB}g · ${kcalTxt(f.kcal)}`}</span>`}</li>`)}</ul>`}
      ${per !== "rien" && meal.by === "ia" && html`<p class="xs muted"><${AiBadge} /> Portions estimées${meal.blobId ? " sur la photo" : ""}.</p>`}
      ${meal.cheer ? html`<div class="nu-cheer"><${Icon} name="thumbs-up" size=${18} /><span>${`Tu as écrit${NB}: ${meal.cheer.text}`}</span></div>`
        : html`<div class="field"><span class="label">Féliciter d'un toucher</span><div class="nu-wrap">${PRAISE.map(x => html`<${Chip} key=${x} icon="thumbs-up" onClick=${() => cheer(x)}>${x}<//>`)}</div></div>`}
    </div>
  <//>`;
}
