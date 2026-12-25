// @ts-check
/* Version courte, faute de temps (moteur : `E.shortVersion`, puis `startSession` avec `short`) : l'échauffement et les trois premiers
   exercices, deux séries au plus, ou le bloc au chrono qui ouvre la séance. Deux entrées, un seul effet :
   - « Pas le temps ? 20 min », sous « Commencer » (today.js, EL1-23), et « Version courte » dans son « ⋯ » : la séance commence courte, et
     son en-tête le dit ;
   - dans l'aperçu de la séance, le choix « En entier / Courte » (`ShortPick`), réversible jusqu'à « Commencer ». Il se lit dans
     l'adresse (`?court=1`) : il survit au détour par la forme du jour et à un rechargement.
   Le coach peut ne pas la permettre (« Ma façon de coacher », ou pour un élève) : alors rien n'est proposé. */
import { html } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { Segmented } from "../../ui/components.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */

/** Adresse de l'aperçu ; `id` : une séance choisie dans Séances. @param {string} base @param {boolean} short @param {string} [id] */
export const previewPath = (base, short, id) => `${base}/seance/${id ? encodeURIComponent(id) : "aujourdhui"}${short ? "?court=1" : ""}`;

/** « l'échauffement, puis 3 exercices, deux séries au plus », « l'échauffement, puis 6 intervalles » @param {TodayPlan} s */
const whatIn = s => `l'échauffement, puis ${E.coreSaid(s)}${s.blocks.some(b => ["series", "superset", "circuit"].includes(b.type) && b.items.length > 0) ? ", deux séries au plus" : ""}`;

/**
 * Le choix de l'aperçu : la séance entière, ou la version courte, chacune avec sa durée.
 * @param {{ full: TodayPlan, brief: TodayPlan, on: boolean, seenBy: string|null, onPick: (on: boolean) => void }} p seenBy : le coach
 *   qui verra que c'est la version courte (null : personne ne reçoit ce qui est noté ici)
 */
export function ShortPick({ full, brief, on, seenBy, onPick }) {
  return html`<div class="stack" style="--gap:8px">
    <${Segmented} label="Durée de la séance" value=${on} onChange=${onPick}
      options=${[{ value: false, label: `En entier · ${full.minutes} min` }, { value: true, label: `Courte · ${brief.minutes} min` }]} />
    <p class="small sub sa-p" aria-live="polite">${on ? `Peu de temps${NB}: ${whatIn(brief)}. Elle compte comme ta séance du jour.${seenBy ? ` ${seenBy} verra que c'est la version courte.` : ""}` : ""}</p>
  </div>`;
}
