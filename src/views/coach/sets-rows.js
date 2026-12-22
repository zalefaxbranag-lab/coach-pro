// @ts-check
/* Les séries d'une séance notée par le coach : les mêmes lignes pour noter (« Séance faite avec moi », client-today.js) et
   pour corriger (client-sessions.js, C17). Un exercice se règle d'un geste (séries, répétitions, charge, pour toutes les
   séries à la fois), ou série par série quand elles ne sont pas pareilles. L'effort ressenti (`EffortField`) n'est noté que si
   le coach le dit. */
import { html, useEffect, useRef, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { kg as fmtKg, num, parseNum, plural } from "../../lib/format.js";
import { fmtDist, fmtSec } from "../../domain/program.js";
import { getExercise, isPerHand } from "../../domain/exercises.js";
import { Check, IconButton, Stepper } from "../../ui/components.js";
import { skipSecondTap, useReveal } from "../../ui/reveal.js";
import { oddValues } from "../student/session-plan.js";
import { deEx, effortWordLow } from "../../engine/index.js";
import { useHold } from "./queue-data.js";

/**
 * Une série à noter ou à corriger. `set` : le numéro de la série déjà notée qu'elle corrige (absent : une série en plus).
 * @typedef {{ set?: number, reps: number|null, kg: number|null, sec: number|null, m: number|null }} SetDraft
 */
/** @typedef {{ on: boolean, sets: SetDraft[] }} RowDraft */
/** Une ligne : l'exercice, et ce qui était prévu (repère pour un chiffre étonnant). `planned` : false, mis de côté ce jour-là.
 * Remplacé ce jour-là (VC-04) : `other`, l'autre exercice possible (son remplaçant, ou celui du programme) ; `instead`, celui dont le
 * remplaçant montré prend la place. `more` : l'élève en a déjà noté des séries dans son app, celles-ci sont la suite (V5C-05).
 * @typedef {{ itemId: string, name: string, exerciseId?: string|null, ref?: { reps?: number, kg?: number, sec?: number }|null, planned?: boolean, other?: string, instead?: string, more?: boolean }} RowItem */

/** @param {unknown} v @returns {v is number} */
const isN = v => typeof v === "number" && Number.isFinite(v);
/** Séries au plus par exercice. */
const MAX_SETS = 20;

/** Brouillon d'une série prévue ou notée. @param {any} s @param {boolean} [noted] déjà notée : garde son numéro @returns {SetDraft} */
export const draftOf = (s, noted = false) => ({
  ...(noted && isN(s.set) ? { set: s.set } : {}),
  reps: isN(s.reps) ? s.reps : null, kg: isN(s.kg) && s.kg > 0 ? s.kg : null, sec: isN(s.sec) ? s.sec : null, m: isN(s.m) ? s.m : null,
});
/** Mêmes chiffres ? @param {SetDraft} a @param {SetDraft} b */
const same = (a, b) => a.reps === b.reps && (a.kg || 0) === (b.kg || 0) && a.sec === b.sec && a.m === b.m;
/** Toutes les séries pareilles ? @param {SetDraft[]} sets */
export const allSame = sets => sets.every(s => same(s, sets[0]));

/** Ce qu'une série mesure : « 8 », « 45 s », « 400 m ». @param {SetDraft} s */
const amount = s => (s.reps !== null ? num(s.reps, 0) : s.sec !== null ? fmtSec(s.sec) : s.m !== null ? fmtDist(s.m) : "—");
/** « 3 × 8 · 60 kg », « 8, 8 et 6 · 60 kg », « 3 séries · 55 à 60 kg ». @param {SetDraft[]} sets */
export function setsSummary(sets) {
  if (!sets.length) return "Aucune série";
  const kgs = sets.map(s => s.kg || 0), lo = Math.min(...kgs), hi = Math.max(...kgs);
  const load = !hi ? "" : lo === hi ? fmtKg(hi) : `${lo ? num(lo, 2) : "0"} à ${fmtKg(hi)}`;
  const evenly = sets.every(s => amount(s) === amount(sets[0]));
  const vol = evenly ? `${sets.length} × ${amount(sets[0])}` : sets.length <= 6 ? sets.map(amount).join(", ") : plural(sets.length, "série");
  return [vol, load].filter(Boolean).join(" · ");
}

/** Les séries cochées, telles que les commandes du moteur les prennent (`logSessionForClient`, `fixSession`). @param {RowItem[]} items @param {Record<string, RowDraft>} rows */
export function setsOfRows(items, rows) {
  /** @type {any[]} */
  const out = [];
  for (const it of items) {
    const r = rows[it.itemId];
    if (!r || !r.on) continue;
    for (const d of r.sets) {
      /** @type {any} */
      const s = { itemId: it.itemId };
      if (d.set !== undefined) s.set = d.set;
      if (d.reps !== null) s.reps = d.reps;
      if (d.kg) s.kg = d.kg;
      if (d.sec !== null) s.sec = d.sec;
      if (d.m !== null) s.m = d.m;
      if (s.reps === undefined && s.sec === undefined && s.m === undefined) s.reps = 1;
      out.push(s);
    }
  }
  return out;
}

/**
 * Les séries cochées, chacune avec l'exercice montré : remplacé ce jour-là (douleur, zone à ménager), c'est lui qui a été fait,
 * pas celui du programme (RE-15 : ni son nom, ni ses records, ni ses prochaines charges).
 * @param {RowItem[]} items @param {Record<string, RowDraft>} rows
 */
export function setsDone(items, rows) {
  const by = new Map(items.map(it => [it.itemId, getExercise(it.exerciseId || "") ? it.exerciseId : null]));
  return setsOfRows(items, rows).map(s => { const exerciseId = by.get(s.itemId); return exerciseId ? { ...s, exerciseId } : s; });
}

/**
 * Premier chiffre étonnant parmi les lignes cochées (140 kg au lieu de 14), avec la question à poser : la même que dans la
 * séance de l'élève, avant qu'il devienne un record et la charge de la prochaine fois. null : rien d'étonnant.
 * @param {RowItem[]} items @param {Record<string, RowDraft>} rows @param {Set<string>} [seen] déjà confirmés (ligne et chiffres)
 * @returns {{ item: RowItem, key: string, title: string, text: string }|null}
 */
export function oddRow(items, rows, seen) {
  for (const it of items) {
    const r = rows[it.itemId];
    if (!r || !r.on) continue;
    for (const d of r.sets) {
      const key = `${it.itemId}|${d.reps}|${d.kg}|${d.sec}`;
      if (seen && seen.has(key)) continue;
      const odd = oddValues({ reps: d.reps ?? undefined, kg: d.kg ?? undefined, sec: d.sec ?? undefined }, it.ref || {}, isPerHand(it.exerciseId || ""));
      if (odd) return { item: it, key, title: `${it.name} : ${odd.title}`, text: odd.text };
    }
  }
  return null;
}

/**
 * Un nombre à taper (« 72,5 » accepté), sans − ni + : trois tiennent sur une ligne d'un petit téléphone.
 * @param {{ value: number|null, onChange: (v: number) => void, min: number, max: number, unit: string, label: string, whole?: boolean }} p
 */
function Cell({ value, onChange, min, max, unit, label, whole = false }) {
  const show = (/** @type {number|null} */ v) => (isN(v) ? num(v, whole ? 0 : 2) : "");
  const [text, setText] = useState(show(value));
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setText(show(value)); }, [value]);
  /** @param {string} t */
  const take = t => {
    setText(t);
    const n = parseNum(t);
    if (isN(n) && n >= min && n <= max) onChange(whole ? Math.round(n) : n);
  };
  return html`<label class="ca-cell"><input class="input num" type="text" inputmode=${whole ? "numeric" : "decimal"} enterkeyhint="done" maxlength="7" value=${text} aria-label=${label}
      onFocus=${(/** @type {any} */ e) => { typing.current = true; try { e.currentTarget.select(); } catch { /* rien */ } }}
      onInput=${(/** @type {any} */ e) => take(e.currentTarget.value)}
      onBlur=${() => { typing.current = false; setText(show(value)); }}
      onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter") { e.preventDefault(); /** @type {any} */ (e.currentTarget).blur(); } }} />
    <span class="xs muted" aria-hidden="true">${unit}</span></label>`;
}

/**
 * « Effort ressenti », facultatif : pas noté tant que le coach ne l'a pas dit (jamais 7/10 à sa place : un effort compte dans la
 * semaine allégée). « Ajouter » montre le réglage, « Retirer » l'enlève ; le second toucher d'un doigt pressé ne règle rien.
 * @param {{ value: number|null, onChange: (v: number|null) => void, disabled?: boolean }} p
 */
export function EffortField({ value, onChange, disabled = false }) {
  const said = value !== null, hold = useHold(said, { atMount: false });
  return html`<div class="ca-log-effort" onClickCapture=${hold.swallow}>
    <span class="stack" style="--gap:1px"><span class="small strong">Effort ressenti</span><span class="xs muted">${said ? `${value}/10 : ${effortWordLow(value)}` : "Pas noté"}</span></span>
    ${said ? html`<span class="ca-log-effort-set"><${Stepper} value=${value} min=${1} max=${10} step=${1} decimals=${0} label="Effort ressenti sur 10" onChange=${(/** @type {number} */ v) => onChange(Math.round(v))} />
        <button type="button" class="ca-link" disabled=${disabled} aria-label="Retirer l'effort ressenti" onClick=${() => { haptic("tick"); onChange(null); }}>Retirer</button></span>`
      : html`<button type="button" class="btn ghost ca-tap" disabled=${disabled} aria-label="Ajouter l'effort ressenti" onClick=${() => { haptic("tick"); onChange(7); }}>Ajouter</button>`}
  </div>`;
}

/** Pas du réglage d'une durée : 5 s pour un gainage, 1 min pour une marche. @param {number|null} sec */
const secStep = sec => ((sec || 0) >= 600 ? 60 : (sec || 0) >= 120 ? 15 : 5);
/** « 16 min 40 » à côté de « 1 000 s » : une durée longue se lit en minutes. @param {number|null} sec */
const readable = sec => ((sec || 0) >= 60 ? ` · ${fmtSec(/** @type {number} */ (sec))}` : "");

/**
 * Les exercices d'une séance, cochés, chacun avec ses séries. « Ajuster » ouvre une ligne à la fois. `onSwap` : dire, pour un
 * exercice remplacé ce jour-là, que c'est l'autre qui a été fait. `today` : la séance d'aujourd'hui.
 * @param {{ items: RowItem[], rows: Record<string, RowDraft>, onRow: (itemId: string, row: RowDraft) => void,
 *   open: string|null, onOpen: (itemId: string|null) => void, disabled?: boolean, onSwap?: (itemId: string) => void, today?: boolean }} p
 */
export function SetRows({ items, rows, onRow, open, onOpen, disabled = false, onSwap, today = false }) {
  // Lignes réglées série par série, à la demande (elles le sont d'office quand les séries diffèrent).
  const [apart, setApart] = useState(/** @type {string[]} */ ([]));
  const aside = `Pas prévu ${today ? "aujourd'hui" : "ce jour-là"}`;
  // Un exercice vient de changer sous le doigt : le second toucher ne le rechange pas (une ligne qui s'ouvre : `useReveal` ; « OK » a
  // pris la place d'« Ajuster » : le second toucher ne la referme pas, `skipSecondTap`).
  const hold = useHold(items.map(it => it.exerciseId || "").join("|"), { atMount: false }), shown = useReveal(open);
  return html`<ul class="ca-log-list" onClickCapture=${hold.swallow}>
    ${items.map(it => {
      const r = rows[it.itemId];
      if (!r) return null;
      const isOpen = open === it.itemId && r.on, s0 = r.sets[0] || draftOf({ reps: 1 });
      const each = apart.includes(it.itemId) || !allSame(r.sets);
      /** @param {Partial<SetDraft>} p */
      const all = p => onRow(it.itemId, { ...r, sets: r.sets.map(s => ({ ...s, ...p })) });
      /** @param {number} i @param {Partial<SetDraft>} p */
      const one = (i, p) => onRow(it.itemId, { ...r, sets: r.sets.map((s, k) => (k === i ? { ...s, ...p } : s)) });
      /** Nombre de séries : les nouvelles reprennent la dernière ; on retire par la fin. @param {number} n */
      const count = n => {
        const sets = r.sets.slice(0, n);
        while (sets.length < n) { const { set, ...copy } = sets[sets.length - 1] || s0; sets.push(copy); }
        onRow(it.itemId, { ...r, sets });
      };
      /** @param {number} i */
      const drop = i => { haptic("tick"); onRow(it.itemId, { ...r, sets: r.sets.filter((_, k) => k !== i) }); };
      const timed = s0.reps === null && s0.sec !== null, far = s0.reps === null && s0.sec === null && s0.m !== null;
      const did = [setsSummary(r.sets), it.more ? "la suite" : "", it.instead ? `à la place ${deEx(it.instead)}` : ""].filter(Boolean).join(" · ");
      const other = onSwap && it.other && html`<button type="button" class="ca-link" disabled=${disabled} onClick=${() => { haptic("tick"); onSwap(it.itemId); }}>C'était plutôt ${it.other}</button>`;
      return html`<li key=${it.itemId} ref=${isOpen ? shown : null} class=${`ca-log-item${r.on ? "" : it.planned === false ? " off aside" : " off"}`}>
        <div class="ca-log-row">
          <${Check} checked=${r.on} onChange=${(/** @type {boolean} */ v) => { if (!disabled) onRow(it.itemId, { ...r, on: v }); }} label=${`${it.name} : fait`} />
          <span class="grow stack" style="--gap:1px;min-width:0"><span class="small strong wrap-any">${it.name}</span><span class="xs sub tnum">${r.on ? did : it.planned === false ? aside : "Pas fait"}</span></span>
          ${r.on && html`<button type="button" class="btn ghost ca-tap" disabled=${disabled} aria-expanded=${String(isOpen)} aria-label=${`${isOpen ? "Fermer" : "Ajuster"} ${it.name}`}
            onClick=${() => { haptic("tick"); if (!isOpen) skipSecondTap(); onOpen(isOpen ? null : it.itemId); }}>${isOpen ? "OK" : "Ajuster"}</button>`}
        </div>
        ${isOpen && !each && html`<div class="ca-log-edit">
          <label class="ca-log-f"><span class="xs muted">Séries</span><${Stepper} value=${r.sets.length} min=${1} max=${MAX_SETS} step=${1} decimals=${0} label=${`${it.name} : séries`} onChange=${(/** @type {number} */ v) => count(Math.round(v))} /></label>
          ${s0.reps !== null && html`<label class="ca-log-f"><span class="xs muted">Répétitions</span><${Stepper} value=${s0.reps} min=${1} max=${100} step=${1} decimals=${0} label=${`${it.name} : répétitions`} onChange=${(/** @type {number} */ v) => all({ reps: Math.round(v) })} /></label>`}
          ${timed && html`<label class="ca-log-f"><span class="xs muted">Durée${readable(s0.sec)}</span><${Stepper} value=${s0.sec} min=${5} max=${36000} step=${secStep(s0.sec)} decimals=${0} unit="s" label=${`${it.name} : durée en secondes`} onChange=${(/** @type {number} */ v) => all({ sec: Math.round(v) })} /></label>`}
          ${far && html`<label class="ca-log-f"><span class="xs muted">Distance</span><${Stepper} value=${s0.m} min=${10} max=${50000} step=${50} decimals=${0} unit="m" label=${`${it.name} : distance en mètres`} onChange=${(/** @type {number} */ v) => all({ m: Math.round(v) })} /></label>`}
          ${s0.kg !== null && html`<label class="ca-log-f"><span class="xs muted">Charge</span><${Stepper} value=${s0.kg} min=${0} max=${500} step=${2.5} decimals=${2} unit="kg" label=${`${it.name} : charge en kilos`} onChange=${(/** @type {number} */ v) => all({ kg: v })} /></label>`}
          <div class="ca-log-more">
            ${s0.kg === null && !far && html`<button type="button" class="ca-link" onClick=${() => { haptic("tick"); all({ kg: 0 }); }}>Ajouter une charge</button>`}
            ${r.sets.length > 1 && html`<button type="button" class="ca-link" onClick=${() => { haptic("tick"); setApart(a => [...a, it.itemId]); }}>Régler série par série</button>`}
            ${other}
          </div>
        </div>`}
        ${isOpen && each && html`<div class="ca-each">
          ${r.sets.map((s, i) => {
            const who = `${it.name}, série ${i + 1}`;
            return html`<div key=${s.set ?? `n${i}`} class="ca-each-row">
              <span class="xs strong ca-each-n">Série ${i + 1}${s.reps === null ? readable(s.sec) : ""}</span>
              ${s.reps !== null && html`<${Cell} value=${s.reps} whole min=${0} max=${1000} unit="rép." label=${`${who} : répétitions`} onChange=${(/** @type {number} */ v) => one(i, { reps: v })} />`}
              ${s.reps === null && s.sec !== null && html`<${Cell} value=${s.sec} whole min=${1} max=${36000} unit="s" label=${`${who} : durée en secondes`} onChange=${(/** @type {number} */ v) => one(i, { sec: v })} />`}
              ${s.reps === null && s.sec === null && s.m !== null && html`<${Cell} value=${s.m} whole min=${1} max=${100000} unit="m" label=${`${who} : distance en mètres`} onChange=${(/** @type {number} */ v) => one(i, { m: v })} />`}
              ${s.kg !== null && html`<${Cell} value=${s.kg} min=${0} max=${500} unit="kg" label=${`${who} : charge en kilos`} onChange=${(/** @type {number} */ v) => one(i, { kg: v })} />`}
              ${r.sets.length > 1 && html`<${IconButton} icon="trash-2" label=${`Retirer la série ${i + 1}, ${it.name}`} onClick=${() => drop(i)} />`}
            </div>`;
          })}
          <div class="ca-log-more">
            ${r.sets.length < MAX_SETS && html`<button type="button" class="ca-link" onClick=${() => { haptic("tick"); count(r.sets.length + 1); }}>Ajouter une série</button>`}
            ${r.sets.length > 1 && html`<button type="button" class="ca-link" onClick=${() => { haptic("tick"); all({ reps: s0.reps, kg: s0.kg, sec: s0.sec, m: s0.m }); setApart(a => a.filter(x => x !== it.itemId)); }}>Toutes comme la première</button>`}
            ${other}
          </div>
        </div>`}
      </li>`;
    })}
  </ul>`;
}
