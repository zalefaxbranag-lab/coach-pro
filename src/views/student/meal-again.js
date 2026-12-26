// @ts-check
/* Refaire un repas déjà noté, d'un toucher : sous le champ « Noter un repas », aujourd'hui comme un jour passé. Ce qui revient à
   cette heure-ci, ce que l'élève commence à taper, ou « comme hier midi » (engine/meals-again.js). La dictée dit les mêmes mots. */
import { html } from "../../lib/html.js";
import { cap, num } from "../../lib/format.js";
import { diffDays, fmtDM } from "../../lib/dates.js";
import { mealNums } from "../../domain/plausible.js";
import * as E from "../../engine/index.js";
import { Icon } from "../../ui/icons.js";
import { stopEcho } from "./echo.js";
import { pastWord } from "./past-words.js";
import { MealThumb, mealName } from "../shared/food-ui.js";

/** @typedef {import("../../engine/meals-again.js").AgainList} AgainList */
/** @typedef {import("../../lib/types.js").Meal} Meal */

/** « hier midi », « lundi au goûter ». @type {Record<string, string>} */
const AT = { matin: "matin", midi: "midi", gouter: "au goûter", soir: "soir" };
/** « aujourd'hui », « hier », « mardi », « le 4 déc. ». @param {string} date @param {string} today */
const dayWord = (date, today) => (diffDays(date, today) <= 7 ? pastWord(date, today) : `le ${fmtDM(date)}`);
/** « hier midi », « ce midi », « d'habitude ». @param {AgainList} a @param {string} today */
export const sameWhen = (a, today) => (!a.day ? "d'habitude" : !a.moment ? dayWord(a.day, today)
  : a.day === today && a.moment !== "gouter" ? `ce ${AT[a.moment]}` : `${dayWord(a.day, today)} ${AT[a.moment]}`);
/** Rien à refaire : pourquoi. @param {AgainList} a @param {string} today */
export const nothingSame = (a, today) => (a.day ? `Rien de noté ${sameWhen(a, today)}` : "Aucun repas ne revient à cette heure-ci");

/**
 * `asked` : « Noter » vient d'être touché, sans savoir lequel.
 * @param {{ again: AgainList, per: 'rien'|'kcal'|'macros', today: string, tz: string, asked?: boolean, onPick: (m: Meal) => void }} p
 */
export function MealAgain({ again, per, today, tz, asked = false, onPick }) {
  const { kind, list, day, moment } = again;
  if (!list.length) {
    if (kind !== "comme") return null;
    const t = `${nothingSame(again, today)} : écris-le avec tes mots.`;
    return asked ? html`<div class="sc-mealcheck" role="alert" data-toast-avoid><span>${t}</span></div>` : html`<div class="small sub" role="status">${t}</div>`;
  }
  const every = kind === "tout", title = every ? "Mes repas à refaire" : asked ? "Lequel ? Touche-le, il est noté." : kind === "comme" ? (day && !moment ? `${cap(dayWord(day, today))}, tu avais noté` : `Comme ${sameWhen(again, today)} ?`)
    : kind === "lettres" ? "Déjà noté" : "Refaire d'un toucher";
  return html`<div class="sa-again" role="group" aria-label=${title} onClickCapture=${stopEcho}>
    ${!every && html`<div class=${asked ? "small strong" : "xs muted"} role=${asked ? "alert" : undefined}>${title}</div>`}
    ${list.map(({ meal, times, last }) => {
      const n = per !== "rien" && typeof meal.kcal === "number" ? mealNums(meal) : null, m = E.mealMoment(meal, tz);
      const often = day ? (!moment && m ? E.MEAL_MOMENTS[m] : "") : times > 1 ? (every ? `${times} fois` : `${times} fois en deux ${kind === "lettres" ? "mois" : "semaines"}`) : dayWord(last, today);
      const sub = [n && n.kcal ? `${num(n.kcal, 0)} kcal` : "", n && n.kcal && per === "macros" ? `${num(n.protein, 0)} g de protéines` : "", often].filter(Boolean).join(" · ");
      return html`<button type="button" class="sa-again-b" key=${meal.id} aria-label=${`Refaire ce repas : ${mealName(meal, per)}${sub ? `, ${sub}` : ""}`} onClick=${() => onPick(meal)}>
        ${every ? html`<${MealThumb} meal=${meal} size=${44} />` : html`<${Icon} name="repeat" size=${18} />`}
        <span class="grow"><span class="clamp2 wrap-any">${mealName(meal, per)}</span>${sub && html`<span class="subline tnum">${cap(sub)}</span>`}</span>
        <${Icon} name="plus" size=${20} />
      </button>`;
    })}
  </div>`;
}
