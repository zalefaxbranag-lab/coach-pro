// @ts-check
/* Le cycle et la séance du jour, côté écran : noter comment on se sent (trois visages, des signes), et voir aussitôt ce que la séance
   devient. Les mêmes morceaux servent « Mon cycle » et la forme du jour, avant de commencer : une seule façon de répondre. */
import { html, useLayoutEffect, useRef } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import { plural } from "../../lib/format.js";
import * as E from "../../engine/index.js";
import { SIGNS, signsOf } from "../../domain/cycle-day.js";
import { Button, Segmented } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { FLOWS, FEELS } from "./cycle-insight.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../domain/cycle-day.js").CycleSign} CycleSign */
/** @typedef {import("./cycle-insight.js").Flow} Flow */
/** @typedef {{ flow?: Flow, feel?: 1|2|3, signs?: CycleSign[] }} Note */
/** at : l'exercice en cours, quand la séance est ouverte. @typedef {{ flow?: Flow|null, feel?: 1|2|3|null, signs?: CycleSign[], at?: string }} Patch */

/** Couleur de chaque visage, la même dans la courbe et le calendrier. */
export const FEEL_TONE = /** @type {Record<number, string>} */ ({ 1: "rose", 2: "gold", 3: "leaf" });

/**
 * Enregistre un geste : il ne change que ce qu'il touche. Toucher la réponse déjà donnée la retire.
 * @param {string} clientId @param {string} date @param {Patch} patch
 */
export function logCycleNote(clientId, date, patch) {
  haptic("tick");
  return store.update("Cycle noté", x => E.logCycle(x, /** @type {any} */ ({ clientId, date, ...patch }), Date.now()));
}

/**
 * Trois visages, puis les signes (plusieurs). @param {{ value: Note|null|undefined, onLog: (p: Patch) => any, label?: string, small?: boolean }} p
 */
export function FeelPick({ value, onLog, label = "Comment tu te sens", small = false }) {
  const feel = (value && value.feel) || null, signs = signsOf(value), open = !!feel || signs.length > 0;
  const list = useRef(/** @type {HTMLElement|null} */ (null)), was = useRef(open);
  // Un visage touché ouvre les signes juste dessous : sur un petit téléphone, ils arrivaient cachés par le bouton du bas.
  useLayoutEffect(() => { if (open && !was.current) scrollInto(list.current); was.current = open; }, [open]);
  /** @param {CycleSign} id */
  const toggle = id => onLog({ signs: signs.includes(id) ? signs.filter(s => s !== id) : [...signs, id] });
  return html`<div class=${`sc-cy-feel${small ? " small" : ""}`}>
    <div class="sc-cy-faces" role="group" aria-label=${label}>
      ${FEELS.map(f => html`<button type="button" key=${f.value} class=${`sc-cy-face ${FEEL_TONE[f.value]}`} aria-pressed=${String(feel === f.value)}
          onClick=${() => onLog({ feel: feel === f.value ? null : f.value })}><${Icon} name=${f.icon} /><span>${f.label}</span></button>`)}
    </div>
    ${open && html`<div class="sc-cy-signs" ref=${list} role="group" aria-label="Des signes aujourd'hui">
      ${SIGNS.map(s => html`<button type="button" key=${s.id} class="chip sc-cy-sign" aria-pressed=${String(signs.includes(s.id))} onClick=${() => toggle(s.id)}>${s.label}</button>`)}
    </div>`}
  </div>`;
}

/**
 * L'élève suit son cycle, et veut que ses séances s'y adaptent : la question a sa place dans la forme du jour. Pas pendant une grossesse.
 * @param {import("../../lib/types.js").Client|null|undefined} me
 */
export const asksCycle = me => !!(me && me.cycle && me.cycle.enabled && me.cycle.adapt !== false && !E.pregnancyCare(me));
/** Déjà dit aujourd'hui (un visage ou un signe) ? @param {Note|null|undefined} note */
export const cycleSaid = note => !!(note && (note.feel || signsOf(note).length));

/** Le flux des règles : ce qui compte les jours du cycle. @param {{ value: Note|null|undefined, onLog: (p: Patch) => any }} p */
export function FlowPick({ value, onLog }) {
  return html`<div class="sc-cy-flow">
    <div class="sc-set-l">Flux des règles</div>
    <div class="sc-flow-seg seg-fit"><${Segmented} value=${(value && value.flow) || null} options=${FLOWS} label="Flux des règles" onChange=${(/** @type {Flow} */ f) => onLog({ flow: f })} /></div>
  </div>`;
}

/** « 15 → 10 » @param {{ from: number, to: number, unit: string }} p */
const Step = ({ from, to, unit }) => html`<div class="sc-cy-step">
  <span class="sc-cy-step-n tnum">${from !== to && html`<s>${from}</s><${Icon} name="arrow-right" size=${15} />`}<b>${to}</b></span>
  <span class="sc-cy-step-u">${unit}</span>
</div>`;

/** Les charges, une séance adaptée : à la toute première, aucune n'a encore de quoi monter. @param {{ discovery?: boolean }} plan */
export const loadsSaid = plan => (plan.discovery ? "Des charges légères" : "Les charges ne montent pas");

/** Ce que la note change : séries, minutes, échanges d'exercices. Les mêmes chiffres chez l'élève et chez son coach. @param {{ fx: import("../../engine/cycle-effect.js").CycleEffect }} p */
export function EffectBody({ fx }) {
  const { plan, by, swaps, sets, minutes } = fx, light = plan.mode === "legere", eased = by && plan.mode !== "normale";
  const brief = eased && (plan.discovery || plan.short) && sets.from === sets.to; // déjà courte : ses séries restent, et ça se dit
  return html`<div class="sc-cy-steps">
      ${light ? html`<div class="sc-cy-step wide"><span class="sc-cy-step-n"><b>Marche et mobilité</b></span><span class="sc-cy-step-u">à la place des charges</span></div>`
        : html`<${Step} from=${sets.from} to=${sets.to} unit="séries" />`}
      ${minutes.to > 0 && html`<${Step} from=${minutes.from} to=${minutes.to} unit="minutes" />`}
    </div>
    ${!light && (swaps.length > 0 || eased) && html`<ul class="sc-cy-fx-list">
      ${swaps.slice(0, 3).map((s, i) => html`<li key=${`${i}-${s.from}`}><${Icon} name="repeat" /><span>${s.to ? html`${s.from} <b>→ ${s.to}</b>${s.tail ? `, ${s.tail}` : ""}` : `${s.from} : retiré aujourd'hui`}</span></li>`)}
      ${swaps.length > 3 && html`<li key="plus"><${Icon} name="repeat" /><span>Et ${plural(swaps.length - 3, "autre exercice plus doux", "autres exercices plus doux")}</span></li>`}
      ${brief && html`<li key="courte"><${Icon} name="timer" /><span>Déjà en version courte</span></li>`}
      ${eased && html`<li key="charges"><${Icon} name="dumbbell" /><span>${loadsSaid(plan)}</span></li>`}
    </ul>`}`;
}

/**
 * La séance du jour, avant et après ce qui vient d'être noté. Sans séance à faire, une seule phrase.
 * @param {{ fx: import("../../engine/cycle-effect.js").CycleEffect|null, noted: boolean, off?: boolean, rest?: string, onStart: (o?: { mode?: string }) => void }} p
 *   off : l'élève a coupé le lien avec ses séances ; rest : la phrase d'un jour sans séance
 */
export function SessionEffect({ fx, noted, off = false, rest = "", onStart }) {
  if (!noted) return null;
  if (off) return html`<p class="sc-hint">Ta séance ne change pas${NB}: tu as coupé ce lien dans les réglages.</p>`;
  if (!fx) return rest ? html`<p class="sc-hint">${rest}</p>` : null;
  const { plan, by, swaps, sets } = fx, light = plan.mode === "legere", eased = by && plan.mode !== "normale";
  const key = `${plan.mode}-${sets.to}-${swaps.length}`;
  if (!eased && !swaps.length) {
    // Une douleur, un avis attendu ou une reprise décide déjà : la carte le dit avec ses mots à elle, pas avec un « tout va bien ».
    return html`<div class="card pad sc-cy-fx" key=${key} role="status">
      <div class="sc-cy-fx-top"><span class=${`tile ${plan.mode === "normale" ? "leaf" : "warn"}`} aria-hidden="true"><${Icon} name=${plan.mode === "normale" ? "circle-check" : "shield-alert"} /></span>
        <div class="grow stack" style="--gap:2px"><h2 class="h3">${plan.name}</h2><p class="small sub sa-p">${plan.modeWhy || "Séance normale."}</p></div></div>
      <${Button} block kind="secondary" icon="play" onClick=${() => onStart()}>Commencer<//>
    </div>`;
  }
  return html`<div class="card pad sc-cy-fx eased" key=${key} role="status">
    <div class="sc-cy-fx-top"><span class="tile rose" aria-hidden="true"><${Icon} name=${light ? "footprints" : "wand-sparkles"} /></span>
      <div class="grow stack" style="--gap:2px">
        <span class="sc-cy-fx-k">${light ? "Séance douce" : "Ta séance s'adapte"}</span>
        <h2 class="h3 wrap-any">${plan.name}</h2>
      </div></div>
    <${EffectBody} fx=${fx} />
    <div class="stack" style="--gap:2px">
      <${Button} block icon="play" onClick=${() => onStart()}>${light ? "Commencer en douceur" : "Commencer"}<//>
      ${!plan.firm && !plan.clearance && !plan.talk && html`<${Button} kind="ghost" block onClick=${() => onStart({ mode: "normale" })}>Garder la séance normale<//>`}
    </div>
  </div>`;
}
