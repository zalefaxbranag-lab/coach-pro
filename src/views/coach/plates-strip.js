// @ts-check
/* « Dans leurs assiettes » : la dernière photo de plat de chaque élève, d'hier ou d'aujourd'hui, en bas de l'accueil du coach.
   En toucher une l'ouvre (meal-view.js), et un bravo part d'un toucher. Pas de photo récente : rien à l'écran. */
import { html, useMemo, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { addDays, fmtDayRel } from "../../lib/dates.js";
import { coachDaysOf, coachNutrition, mealsOf, mealsShared, nutritionModeOf, studentAway, todayOf } from "../../engine/index.js";
import { Icon } from "../../ui/icons.js";
import { Plate, mealName, perOf } from "../shared/food-ui.js";
import { useFile } from "../shared/use-file.js";
import { activeNowOf } from "./activity-data.js";
import { MealView } from "./meal-view.js";
import { firstNameOf, minuteOf } from "./queue-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Meal} Meal */
/** @typedef {{ client: Client, date: string, today: string, meal: Meal }} Shot */

/** Au-delà, on fait défiler sans jamais finir : les fiches ont tout. */
const MOST = 12;
/** La photo la plus récente de chacun, la dernière arrivée d'abord ; seulement ce que l'élève partage. @param {World} w @param {number} now @returns {Shot[]} */
export function platesOf(w, now) {
  /** @type {Shot[]} */
  const out = [];
  for (const client of w.clients || []) {
    if (!client || !activeNowOf(w, client) || nutritionModeOf(client) === "aucune" || !mealsShared(client) || studentAway(w, client)) continue;
    const today = todayOf(client, now), seen = coachDaysOf(w, client.id);
    const [last] = [today, addDays(today, -1)].flatMap(date => mealsOf(seen[date]).filter(m => m.blobId).map(meal => ({ client, date, today, meal }))).sort((a, b) => b.meal.at - a.meal.at);
    if (last) out.push(last);
  }
  return out.sort((a, b) => b.meal.at - a.meal.at).slice(0, MOST);
}

/** @param {{ w: World, shot: Shot, onOpen: () => void }} p */
function Snap({ w, shot, onOpen }) {
  const { url } = useFile(shot.meal.blobId), who = firstNameOf(w, shot.client.id), when = fmtDayRel(shot.date, shot.today).toLowerCase();
  return html`<li><button type="button" class="ca-snap" aria-label=${`${who}, ${when} : ${mealName(shot.meal, perOf(nutritionModeOf(shot.client)))}`} onClick=${() => { haptic("tap"); onOpen(); }}>
    <span class="ca-snap-p" aria-hidden="true">${url ? html`<img src=${url} alt="" draggable="false" />` : html`<${Plate} foods=${shot.meal.foods || []} size=${72} />`}${shot.meal.cheer && html`<span class="nu-bravo"><${Icon} name="thumbs-up" size=${15} /></span>`}</span>
    <span class="ca-snap-n">${who}</span><span class="ca-snap-w">${when}</span>
  </button></li>`;
}

/** @param {{ w: World, now: number, base: string, wide: boolean }} p */
export function PlatesStrip({ w, now, base, wide }) {
  const nav = useNav(), list = useMemo(() => platesOf(w, now), [w, minuteOf(now)]), [open, setOpen] = useState(""), at = list.find(s => s.meal.id === open);
  if (!list.length) return null;
  const nu = at ? coachNutrition(w, at.client.id, now) : null;
  const say = (/** @type {string} */ id, /** @type {string} */ text) => nav.go(`${base}/eleve/${encodeURIComponent(id)}?tab=${wide ? "nutrition" : "fil"}&texte=${encodeURIComponent(text)}`);
  return html`<section class="ca-plates" aria-label="Dans leurs assiettes"><h2 class="h3">Dans leurs assiettes</h2>
    <ul class="ca-snaps">${list.map(s => html`<${Snap} key=${s.client.id} w=${w} shot=${s} onOpen=${() => setOpen(s.meal.id)} />`)}</ul>
    ${at && html`<${MealView} key=${at.meal.id} client=${at.client} date=${at.date} today=${at.today} meal=${at.meal} per=${perOf(nu ? nu.mode : "")} first=${firstNameOf(w, at.client.id)} who onSay=${(/** @type {string} */ t) => say(at.client.id, t)} onClose=${() => setOpen("")} />`}</section>`;
}
