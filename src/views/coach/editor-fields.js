// @ts-check
/**
 * Champs de l'éditeur de programme : nombre avec − / + (pas respecté : 2,5 kg reste 2,5 kg), durée en min + s,
 * fourchette de répétitions, jours de la semaine. Grandes cibles (44 px), saisie directe « 72,5 » acceptée.
 * La valeur est transmise dès qu'elle est lisible (rien n'est perdu si la feuille se ferme pendant la saisie).
 */
import { html, useState, useEffect, useRef, useLayoutEffect } from "../../lib/html.js";
import { Icon } from "../../ui/icons.js";
import { haptic } from "../../lib/haptics.js";
import { num, parseTyped } from "../../lib/format.js";
import { dayName } from "../../lib/dates.js";

/** Arrondi propre au pas (évite 0,30000000004). @param {number} v @param {number} step */
const snap = (v, step) => Math.round(Math.round(v / step) * step * 1000) / 1000;

/**
 * Nombre avec − / +. `onChange(nombre|null)` ; `null` seulement si `allowEmpty`.
 * `shown` : le nombre calculé que le champ vide affiche en gris (la durée d'une séance d'après ses exercices) ; − et + partent
 * de ce que le coach a sous les yeux.
 * @param {{ value: number|null|undefined, onChange: (v: number|null) => void, step?: number, min?: number, max?: number,
 *   unit?: string, label: string, decimals?: number, allowEmpty?: boolean, shown?: number|null, placeholder?: string, from?: number, id?: string }} p
 */
export function NumField({ value, onChange, step = 1, min = 0, max = 9999, unit, label, decimals = 1, allowEmpty = false, shown = null, placeholder = shown ? num(shown, decimals) : "—", from, id }) {
  const show = (/** @type {any} */ v) => (typeof v === "number" && Number.isFinite(v) ? num(v, decimals) : "");
  const [text, setText] = useState(show(value));
  const focused = useRef(false);
  // Hors saisie, le champ montre toujours la valeur gardée (même si elle a été corrigée à la sortie du champ :
  // un maximum remonté au minimum, une valeur hors limites).
  useEffect(() => { if (!focused.current && text !== show(value)) setText(show(value)); });
  const has = typeof value === "number" && Number.isFinite(value), base = has ? /** @type {number} */ (value) : shown || null;
  /** @param {number} d */
  const bump = d => {
    let v = base != null ? snap(base + d, step) : snap(from ?? (d > 0 ? Math.max(min, 0) : min), step);
    if (!has && d > 0 && v < min) v = min;
    v = Math.min(max, Math.max(min, v));
    haptic("tick");
    setText(show(v));
    if (v !== value) onChange(v);
  };
  /** @param {string} t */
  const typed = t => {
    setText(t);
    const s = t.trim();
    if (!s) { if (allowEmpty && has) onChange(null); return; }
    const n = parseTyped(s, unit);
    if (Number.isFinite(n) && n >= min && n <= max && n !== value) onChange(Math.round(n * 1000) / 1000);
  };
  const blur = () => {
    focused.current = false;
    const s = text.trim();
    if (!s) { if (!allowEmpty) setText(show(value)); return; }
    const n = parseTyped(s, unit);
    if (!Number.isFinite(n)) { setText(show(value)); return; }
    const v = Math.min(max, Math.max(min, Math.round(n * 1000) / 1000));
    setText(show(v));
    if (v !== value) onChange(v);
  };
  const canDown = base != null && base > min, canUp = base == null || base < max;
  return html`<div class="stepper cb-num" role="group" aria-label=${label}>
    <button type="button" class="icon-btn filled s" aria-label=${`${label} : moins`} disabled=${!canDown} onClick=${() => bump(-step)}><${Icon} name="minus" /></button>
    <input class="input num" inputmode="decimal" enterkeyhint="done" value=${text} aria-label=${label} placeholder=${placeholder} id=${id}
      onFocus=${(/** @type {any} */ e) => { focused.current = true; try { e.currentTarget.select(); } catch { /* rien */ } }}
      onInput=${(/** @type {any} */ e) => typed(e.currentTarget.value)} onBlur=${blur}
      onKeyDown=${(/** @type {KeyboardEvent} */ e) => {
        if (e.key === "Enter") { e.preventDefault(); /** @type {any} */ (e.currentTarget).blur(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); bump(step); }
        else if (e.key === "ArrowDown") { e.preventDefault(); if (canDown) bump(-step); }
      }} />
    <button type="button" class="icon-btn filled s" aria-label=${`${label} : plus`} disabled=${!canUp} onClick=${() => bump(step)}><${Icon} name="plus" /></button>
    ${unit && html`<span class="unit">${unit}</span>`}
  </div>`;
}

/**
 * Durée en minutes + secondes (repos, effort, course). `onChange(secondes|null)` ; 0 → null si `allowEmpty`.
 * @param {{ value: number|null|undefined, onChange: (v: number|null) => void, label: string, allowEmpty?: boolean, maxMin?: number, secStep?: number }} p
 */
export function DurationField({ value, onChange, label, allowEmpty = true, maxMin = 600, secStep = 5 }) {
  const total = typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
  const mi = total == null ? null : Math.floor(total / 60);
  const se = total == null ? null : total % 60;
  /** @param {number|null} m @param {number|null} s */
  const set = (m, s) => {
    const t = (m || 0) * 60 + (s || 0);
    if (t <= 0) onChange(allowEmpty ? null : 0);
    else onChange(t);
  };
  return html`<div class="cb-dur" role="group" aria-label=${label}>
    <${NumField} label=${`${label}, minutes`} unit="min" value=${mi} min=${0} max=${maxMin} step=${1} decimals=${0}
      allowEmpty=${true} onChange=${v => set(v, se)} />
    <${NumField} label=${`${label}, secondes`} unit="s" value=${se} min=${0} max=${59} step=${secStep} decimals=${0}
      allowEmpty=${true} onChange=${v => set(mi, v)} />
  </div>`;
}

/**
 * Fourchette de répétitions « 8 à 12 » (deux nombres égaux = valeur fixe).
 * @param {{ value: [number, number]|undefined, onChange: (v: [number, number]|null) => void, label?: string }} p
 */
export function RepsField({ value, onChange, label = "Répétitions" }) {
  const lo = value ? value[0] : null, hi = value ? value[1] : null;
  // Un maximum tapé sous le minimum remonte au minimum (« 12 à 12 ») : le minimum tapé n'est jamais perdu, même
  // pendant la frappe (« 15 » passe par « 1 ») (CP-25).
  /** @param {number|null} a @param {number|null} b */
  const set = (a, b) => {
    if (a == null && b == null) { onChange(null); return; }
    const x = a ?? /** @type {number} */ (b), y = b ?? /** @type {number} */ (a);
    onChange([Math.round(x), Math.round(Math.max(x, y))]);
  };
  return html`<div class="cb-range" role="group" aria-label=${label}>
    <${NumField} label=${`${label}, minimum`} value=${lo} min=${1} max=${1000} step=${1} decimals=${0} allowEmpty=${true} from=${8}
      onChange=${v => set(v, hi)} />
    <span class="cb-range-to" aria-hidden="true">à</span>
    <${NumField} label=${`${label}, maximum`} value=${hi} min=${1} max=${1000} step=${1} decimals=${0} allowEmpty=${true} from=${12}
      onChange=${v => set(lo, v)} />
  </div>`;
}

const DAY_LETTERS = ["L", "M", "M", "J", "V", "S", "D"];
/**
 * Jours fixes de la semaine (1 = lundi … 7 = dimanche).
 * @param {{ value: number[], onChange: (v: number[]) => void, label?: string }} p
 */
export function DaysField({ value, onChange, label = "Jours d'entraînement" }) {
  const on = new Set(value);
  return html`<div class="cb-days" role="group" aria-label=${label}>
    ${DAY_LETTERS.map((l, i) => {
      const d = i + 1;
      const pressed = on.has(d);
      return html`<button type="button" key=${d} class="cb-day" aria-pressed=${String(pressed)} aria-label=${dayName(d)}
        onClick=${() => {
          haptic("tick");
          const next = pressed ? value.filter(x => x !== d) : [...value, d].sort((a, b) => a - b);
          onChange(next);
        }}>${l}</button>`;
    })}
  </div>`;
}

/** Jours répartis dans la semaine pour n séances (passage « souple » → « jours fixes »). @param {number} n */
export function spreadDays(n) {
  const k = Math.max(1, Math.min(7, Math.round(n) || 3));
  return /** @type {Record<number, number[]>} */ ({ 1: [3], 2: [2, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [1, 2, 3, 4, 5, 6, 7] })[k];
}

/**
 * Largeur d'un élément, mesurée avant l'affichage (pas de saut de mise en page). Ne pose aucune containment CSS :
 * les feuilles rendues dedans restent positionnées par rapport à l'écran.
 * @param {{ current: HTMLElement|null }} ref @returns {number}
 */
export function useWidth(ref) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setW(el.clientWidth);
    measure();
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return w;
}

/**
 * Champ texte qui ne fait remonter que du texte propre, sans perdre la position du curseur.
 * @param {{ value: string|undefined, onChange: (v: string) => void, label: string, placeholder?: string, maxLength?: number,
 *   class?: string, id?: string, onEnter?: () => void, inputRef?: any, autoComplete?: string }} p
 */
export function TextField({ value, onChange, label, placeholder, maxLength = 120, class: extra, id, onEnter, inputRef, autoComplete = "off" }) {
  return html`<input ref=${inputRef} id=${id} class=${`input${extra ? ` ${extra}` : ""}`} type="text" value=${value ?? ""} placeholder=${placeholder}
    maxlength=${maxLength} aria-label=${label} autocomplete=${autoComplete} enterkeyhint="done" spellcheck="true"
    onInput=${(/** @type {any} */ e) => onChange(e.currentTarget.value)}
    onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); onEnter ? onEnter() : /** @type {any} */ (e.currentTarget).blur(); } }} />`;
}
