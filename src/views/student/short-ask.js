// @ts-check
/* Version courte, faute de temps (moteur : `E.shortVersion`, puis `startSession` avec `short`) : l'échauffement et les trois premiers
   exercices, deux séries au plus, ou le bloc au chrono qui ouvre la séance. Trois entrées, un seul effet :
   - sous « Commencer », sur la carte du jour (`ShortAsk`) ;
   - dans « Pas possible aujourd'hui ? », au moment où l'on allait renoncer (`ShortOffer`) ;
   - dans l'aperçu de la séance, le choix « En entier / Courte » (`ShortPick`), réversible jusqu'à « C'est parti ». Il se lit dans
     l'adresse (`?court=1`) : il survit au détour par la forme du jour et à un rechargement.
   Le coach peut ne pas la permettre (« Ma façon de coacher », ou pour un élève) : alors rien n'est proposé. */
import { html } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import * as E from "../../engine/index.js";
import { Button, Segmented } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */

/** Adresse de l'aperçu ; `id` : une séance choisie dans Séances. @param {string} base @param {boolean} short @param {string} [id] */
export const previewPath = (base, short, id) => `${base}/seance/${id ? encodeURIComponent(id) : "aujourdhui"}${short ? "?court=1" : ""}`;

/** « l'échauffement, puis 3 exercices, deux séries au plus », « l'échauffement, puis 6 intervalles » @param {TodayPlan} s */
const whatIn = s => `l'échauffement, puis ${E.coreSaid(s)}${s.blocks.some(b => ["series", "superset", "circuit"].includes(b.type) && b.items.length > 0) ? ", deux séries au plus" : ""}`;

/**
 * « Version courte : 20 min », sous « Commencer ». Rien quand il n'y en a pas aujourd'hui.
 * @param {{ w: World, me: Client, now: number, base: string }} p
 */
export function ShortAsk({ w, me, now, base }) {
  const nav = useNav();
  const s = E.shortVersion(w, me.id, now);
  if (!s) return null;
  return html`<${Button} kind="ghost" block icon="timer" class="sa-move-ask" onClick=${() => { haptic("tap"); nav.go(previewPath(base, true)); }}>Version courte${NB}: ${s.minutes} min<//>`;
}

/**
 * En tête de « Déplacer la séance », pour la séance d'aujourd'hui seulement : peut-être manque-t-il juste du temps.
 * @param {{ w: World, me: Client, now: number, base: string, onClose: () => void }} p
 */
export function ShortOffer({ w, me, now, base, onClose }) {
  const nav = useNav();
  const s = E.shortVersion(w, me.id, now);
  if (!s) return null;
  return html`<div class="list plain"><button type="button" class="row tap" onClick=${() => { haptic("tap"); onClose(); nav.go(previewPath(base, true)); }}>
    <span class="tile" aria-hidden="true"><${Icon} name="timer" /></span>
    <span class="grow stack" style="--gap:1px;min-width:0"><span class="title">Juste peu de temps${NB}?</span>
      <span class="subline">Fais la version courte${NB}: ${s.minutes} min, et elle compte</span></span>
    <${Icon} name="chevron-right" class="chev" />
  </button></div>`;
}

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
