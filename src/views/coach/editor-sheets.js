// @ts-check
/**
 * Feuilles de l'éditeur : choix d'un exercice (recherche tolérante, exercice libre possible), choix d'un type de
 * bloc (8 types expliqués), application d'un modèle modifié aux élèves qui le suivent.
 */
import { html, useSeeded, useEffect, useRef, useMemo } from "../../lib/html.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { Button } from "../../ui/components.js";
import { haptic } from "../../lib/haptics.js";
import { searchExercises, REGIONS, EQUIPMENT, getExercise } from "../../domain/exercises.js";
import { BLOCK_TYPES } from "../../domain/program.js";
import { plural, cap } from "../../lib/format.js";
import { BLOCK_ICON } from "./editor-plan.js";
import { studentsLabel, quote, propagationNote, leMot } from "./programs-bits.js";
import { wordPlural } from "./shell.js";

/** @typedef {import("../../domain/exercises.js").Exercise} Exercise */

const regionLabel = (/** @type {string} */ id) => (REGIONS.find(r => r.id === id) || { label: "" }).label;
const equipLabel = (/** @type {string} */ id) => (EQUIPMENT.find(e => e.id === id) || { label: "" }).label;

/**
 * Choisir un exercice de la bibliothèque, ou en créer un libre.
 * @param {{ open: boolean, onClose: () => void, title: string, onPick: (what: { exerciseId?: string, name?: string }) => void,
 *   allowFree?: boolean, exclude?: string[], initial?: string }} props
 */
export function ExercisePicker({ open, onClose, title, onPick, allowFree = true, exclude = [], initial = "" }) {
  const [q, setQ] = useSeeded(open, () => initial);
  const inputRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const listRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  useEffect(() => {
    if (!open) return undefined;
    // La feuille prend le focus à l'ouverture ; on le donne ensuite au champ de recherche.
    const t = setTimeout(() => { try { inputRef.current?.focus({ preventScroll: true }); } catch { /* rien */ } }, 90);
    return () => clearTimeout(t);
  }, [open]);
  const results = useMemo(() => (open ? searchExercises(q, 40).filter(e => !exclude.includes(e.id)) : []), [open, q, exclude]);
  const query = q.trim();
  const exact = !!query && results.some(e => e.name.toLowerCase() === query.toLowerCase());
  /** @param {{ exerciseId?: string, name?: string }} what */
  const pick = what => { haptic("tap"); onPick(what); };
  /** @param {KeyboardEvent} e */
  const onKey = e => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      if (results.length) pick({ exerciseId: results[0].id });
      else if (allowFree && query) pick({ name: query });
    } else if (e.key === "ArrowDown") {
      const first = /** @type {HTMLElement|null} */ (listRef.current?.querySelector("button"));
      if (first) { e.preventDefault(); first.focus(); }
    }
  };
  /** Flèches haut / bas dans la liste. @param {KeyboardEvent} e */
  const onListKey = e => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = /** @type {HTMLElement[]} */ ([...(listRef.current?.querySelectorAll("button") || [])]);
    const i = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (i < 0) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && i === 0) inputRef.current?.focus();
    else items[Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title=${title} size="full">
    <div class="cb-picker">
      <div class="search cb-picker-search">
        <${Icon} name="search" />
        <input ref=${inputRef} class="input" type="search" value=${q} placeholder="Squat, tirage, gainage…" aria-label="Chercher un exercice"
          enterkeyhint="go" autocomplete="off" spellcheck="false" onInput=${(/** @type {any} */ e) => setQ(e.currentTarget.value)} onKeyDown=${onKey} />
      </div>
      ${!results.length && html`<p class="sub small cb-picker-none">Aucun exercice de la bibliothèque ne ressemble à ${quote(query)}.${allowFree ? " Tu peux l'ajouter comme exercice libre." : ""}</p>`}
      <div class="cb-picker-list" ref=${listRef} onKeyDown=${onListKey} role="list" aria-label="Exercices">
        ${results.map(e => html`<div role="listitem" key=${e.id}><button type="button" class="row cb-pick" onClick=${() => pick({ exerciseId: e.id })}>
          <span class="tile" aria-hidden="true"><${Icon} name=${e.region === "cardio" ? "activity" : e.region === "mobilite" ? "person-standing" : "dumbbell"} /></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title clamp1">${e.name}</span>
            <span class="subline clamp1">${[regionLabel(e.region), e.equipment.map(equipLabel).filter(Boolean).slice(0, 2).join(", ") || "Sans matériel"].filter(Boolean).join(" · ")}</span>
          </span>
          <${Icon} name="plus" class="chev" />
        </button></div>`)}
        ${allowFree && query && !exact && html`<div role="listitem"><button type="button" class="row cb-pick cb-pick-free" onClick=${() => pick({ name: query })}>
          <span class="tile neutral" aria-hidden="true"><${Icon} name="pencil" /></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title clamp1">Ajouter ${quote(query)}</span>
            <span class="subline">Exercice libre, hors bibliothèque</span>
          </span>
          <${Icon} name="plus" class="chev" />
        </button></div>`}
      </div>
    </div>
  <//>`;
}

/**
 * Choisir le type d'un nouveau bloc.
 * @param {{ open: boolean, onClose: () => void, onPick: (type: import("../../lib/types.js").Block["type"]) => void }} props
 */
export function BlockTypePicker({ open, onClose, onPick }) {
  return html`<${Sheet} open=${open} onClose=${onClose} title="Ajouter un bloc" size="auto">
    <div class="list plain cb-types" role="list" aria-label="Types de bloc">
      ${BLOCK_TYPES.map(t => html`<div role="listitem" key=${t.type}><button type="button" class="row cb-type" onClick=${() => { haptic("tap"); onPick(t.type); }}>
        <span class=${`tile${t.type === "texte" ? " neutral" : ""}`} aria-hidden="true"><${Icon} name=${BLOCK_ICON[t.type] || "list"} /></span>
        <span class="grow stack" style="--gap:2px">
          <span class="title">${t.label}</span>
          <span class="subline">${t.hint}</span>
        </span>
        <${Icon} name="chevron-right" class="chev" />
      </button></div>`)}
    </div>
  <//>`;
}

/**
 * Après l'enregistrement d'un modèle suivi : appliquer les changements aux élèves (cases à cocher). `where` dit quelle
 * copie change quand ce n'est pas seulement le programme en cours (« Prochain programme, dès le lundi 28 déc. », K7).
 * @param {{ open: boolean, onClose: () => void, preview: { clientId: string, firstName: string, changes: { kind: string, label: string }[],
 *   pending?: boolean, where?: string }[], word?: string, onApply: (ids: string[]) => void }} props
 */
export function PropagateSheet({ open, onClose, preview, word, onApply }) {
  const [off, setOff] = useSeeded(open, () => /** @type {Set<string>} */ (new Set()));
  const ids = preview.map(p => p.clientId).filter(id => !off.has(id));
  const n = preview.length;
  /** @param {string} id */
  const toggle = id => { haptic("tick"); setOff(s => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; }); };
  // Un seul élève : son prénom (« Appliquer à Émilie ? »), jamais « ces 1 élève ».
  const who = n === 1 ? (preview[0].firstName || leMot(word || "élève")) : `ces ${studentsLabel(n, word)}`;
  return html`<${Sheet} open=${open} onClose=${onClose} title=${`Appliquer à ${who} ?`} size="auto"
    footer=${html`
      <${Button} kind="secondary" onClick=${onClose}>Plus tard<//>
      <${Button} kind="primary" disabled=${!ids.length} onClick=${() => onApply(ids)}>${!ids.length ? "Aucun choisi" : n === 1 ? "Appliquer" : `Appliquer à ${studentsLabel(ids.length, word)}`}<//>`}>
    <div class="stack" style="--gap:12px">
      <p class="sub small" style="margin:0">${propagationNote(preview)}</p>
      <div class="list cb-prop" role="group" aria-label=${`${cap(wordPlural(word || "élève"))} concernés`}>
        ${preview.map(p => {
          const on = !off.has(p.clientId);
          const shown = p.changes.slice(0, 3);
          return html`<button type="button" key=${p.clientId} class="row cb-check-row" role="checkbox" aria-checked=${String(on)} onClick=${() => toggle(p.clientId)}>
            <span class="check" data-on=${String(on)} aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
            <span class="grow stack" style="--gap:2px">
              <span class="title clamp1">${p.firstName}</span>
              ${p.where && html`<span class="cb-prop-when"><${Icon} name="calendar" /><span>${p.where}</span></span>`}
              ${shown.map((c, i) => html`<span key=${i} class="subline clamp2 wrap-any">${c.label}</span>`)}
              ${p.changes.length > shown.length && html`<span class="xs muted">et ${plural(p.changes.length - shown.length, "autre changement")}</span>`}
            </span>
          </button>`;
        })}
      </div>
    </div>
  <//>`;
}

/** Nom lisible d'un exercice de la bibliothèque. @param {string} id */
export const exerciseName = id => getExercise(id)?.name || id;
