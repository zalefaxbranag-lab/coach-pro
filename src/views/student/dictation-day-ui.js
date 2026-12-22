// @ts-check
/* Dictée : le jour de chaque groupe de lignes, dans l'aperçu (VE-12). Sûr : « Hier, mercredi 23 décembre », et « Changer ».
   Pas sûr : la question et les jours possibles ; « Tout noter » la repose dans une feuille avant de noter quoi que ce soit.
   Une dictée qui ne parle que d'aujourd'hui ne montre rien de tout ça. */
import { html } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { cap } from "../../lib/format.js";
import { addDays, dayName, fmtLong, weekday } from "../../lib/dates.js";
import { Button, Chip } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { pastTitle, pastWord } from "./past-words.js";

/** @typedef {import("./dictation-days.js").ActionDay} ActionDay */

/** La question, quand le jour n'est pas sûr. */
export const DAY_ASK = Object.freeze({ nuit: "C'était quelle nuit ?", seance: "Tu l'as faite quel jour ?", jour: "C'était quel jour ?" });

/** « Aujourd'hui, jeudi 24 décembre », « Hier, mercredi 23 décembre ». @param {string} date @param {string} today */
export const dayTitle = (date, today) => (date === today ? `Aujourd'hui, ${fmtLong(date)}` : pastTitle(date, today));

/** Un jour possible, en un mot ; une nuit se dit avec ses deux jours. @param {string} date @param {string} today @param {string|undefined} ask */
export function dayChoice(date, today, ask) {
  if (ask !== "nuit") return cap(pastWord(date, today));
  if (date === today) return "La nuit dernière";
  return date === addDays(today, -1) ? "La nuit d'avant" : `De ${dayName(weekday(addDays(date, -1)))} à ${dayName(weekday(date))}`;
}

/**
 * L'en-tête d'un groupe. `onDay` : le jour choisi d'une puce ; `onAsk` : tous les jours (feuille `DayAsk`).
 * @param {{ day: ActionDay, today: string, count: string, onDay: (date: string) => void, onAsk: () => void }} p
 */
export function DayHead({ day, today, count, onDay, onAsk }) {
  if (day.sure) {
    return html`<div class="section-head"><h2 class="h3 wrap-any">${dayTitle(day.date, today)}</h2>
      <button type="button" class="sa-link" onClick=${() => { haptic("tick"); onAsk(); }}>Changer</button></div>`;
  }
  return html`<div class="sh-ask" role="group" aria-label=${DAY_ASK[day.ask || "jour"]}>
    <div class="between"><h2 class="h3">${DAY_ASK[day.ask || "jour"]}</h2><span class="small muted tnum">${count}</span></div>
    <div class="sa-zones">
      ${day.options.map(d => html`<${Chip} key=${d} onClick=${() => { haptic("tick"); onDay(d); }}>${dayChoice(d, today, day.ask)}<//>`)}
      <${Chip} icon="calendar" onClick=${() => { haptic("tick"); onAsk(); }}>${day.options.length ? "Un autre jour" : "Choisir le jour"}<//>
    </div>
  </div>`;
}

/**
 * Choisir le jour d'un groupe : les jours possibles d'abord, puis tous ceux qu'on peut encore noter.
 * @param {{ day: ActionDay, today: string, days: string[], lines: string[], onDay: (date: string) => void, onClose: () => void, onSkip?: (() => void)|null }} p
 *   `days` : aujourd'hui et les sept jours d'avant ; `onSkip` : ne pas noter ces lignes
 */
export function DayAsk({ day, today, days, lines, onDay, onClose, onSkip = null }) {
  const first = day.sure ? [] : day.options, rest = days.filter(d => !first.includes(d));
  const row = (/** @type {string} */ d, /** @type {boolean} */ top) => html`<button type="button" class="row" key=${d} aria-pressed=${String(day.sure && d === day.date)} onClick=${() => { haptic("tick"); onDay(d); }}>
    <span class=${`tile${top ? "" : " neutral"}`} aria-hidden="true"><${Icon} name=${d === today ? "circle-play" : "calendar"} /></span>
    <span class="grow stack" style="--gap:2px"><span class="title">${top ? dayChoice(d, today, day.ask) : cap(pastWord(d, today))}</span><span class="subline">${cap(fmtLong(d))}</span></span>
    ${day.sure && d === day.date && html`<${Icon} name="check" class="chev" />`}
  </button>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${DAY_ASK[day.sure ? "jour" : day.ask || "jour"]}
    footer=${onSkip ? html`<${Button} block kind="secondary" onClick=${onSkip}>Ne pas noter<//>` : null}>
    <div class="stack" style="--gap:14px">
      <ul class="sa-list small sub">${lines.slice(0, 5).map(t => html`<li key=${t}>${t}</li>`)}${lines.length > 5 ? html`<li>et ${lines.length - 5} de plus</li>` : null}</ul>
      ${first.length > 0 && html`<div class="list">${first.map(d => row(d, true))}</div>`}
      ${first.length > 0 && html`<div class="small muted">Un autre jour</div>`}
      <div class="list">${rest.map(d => row(d, false))}</div>
    </div>
  <//>`;
}
