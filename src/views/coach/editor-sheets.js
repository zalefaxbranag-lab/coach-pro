// @ts-check
/**
 * Feuilles de l'éditeur : choix d'un exercice (recherche tolérante, exercice libre possible), choix d'un type de
 * bloc (8 types expliqués), bloc d'exercices passé en texte, application d'un modèle modifié aux élèves qui le suivent.
 */
import { html, useSeeded, useState, useEffect, useRef, useMemo } from "../../lib/html.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { Button, Chip, Chips, Segmented } from "../../ui/components.js";
import { haptic } from "../../lib/haptics.js";
import { searchExercises, suggestExercise, GEAR_FILTERS, SPARE_FILTERS, REGIONS, EQUIPMENT } from "../../domain/exercises.js";
import { BLOCK_TYPES } from "../../domain/program.js";
import { plural, cap } from "../../lib/format.js";
import { BLOCK_ICON } from "./editor-plan.js";
import { studentsLabel, quote, propagationNote, movedBy, useWord, leMot, ChangeList, ConflictChoices } from "./programs-bits.js";
import { wordPlural } from "./shell.js";

/** @typedef {import("../../domain/exercises.js").Exercise} Exercise */
/** @typedef {import("../../domain/program.js").Change} Change */
/** @typedef {import("./programs-bits.js").Conflict} Conflict */
/** @typedef {import("./programs-bits.js").Take} Take */

const regionLabel = (/** @type {string} */ id) => (REGIONS.find(r => r.id === id) || { label: "" }).label;
const equipLabel = (/** @type {string} */ id) => (EQUIPMENT.find(e => e.id === id) || { label: "" }).label;

/** Sous-titre d'un exercice de la liste : région et matériel. @param {Exercise} e */
const pickSub = e => [regionLabel(e.region), e.equipment.map(equipLabel).filter(Boolean).slice(0, 2).join(", ") || "Sans matériel"].filter(Boolean).join(" · ");
/** @param {Exercise} e */
const pickIcon = e => (e.region === "cardio" ? "activity" : e.region === "mobilite" ? "person-standing" : "dumbbell");

/**
 * Choisir un exercice de la bibliothèque, ou en créer un libre. La recherche comprend les sigles des fiches de salle
 * (« HT », « DC », « PDC »), les fautes de frappe et le matériel ; des filtres (matériel, zone à ménager) affinent la
 * liste. Quand rien ne correspond, « Tu voulais dire… ? » passe avant l'exercice libre, qui dit ce qu'il n'aura pas.
 * @param {{ open: boolean, onClose: () => void, title: string, onPick: (what: { exerciseId?: string, name?: string }) => void,
 *   allowFree?: boolean, exclude?: string[], initial?: string }} props
 */
export function ExercisePicker({ open, onClose, title, onPick, allowFree = true, exclude = [], initial = "" }) {
  const [q, setQ] = useSeeded(open, () => initial);
  // Les filtres restent d'un ajout à l'autre tant que l'éditeur est ouvert (programme maison : « Sans matériel »).
  const [gear, setGear] = useState(/** @type {string|null} */ (null));
  const [spare, setSpare] = useState(/** @type {string[]} */ ([]));
  const inputRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const listRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  useEffect(() => {
    if (!open) return undefined;
    // La feuille prend le focus à l'ouverture ; on le donne ensuite au champ de recherche.
    const t = setTimeout(() => { try { inputRef.current?.focus({ preventScroll: true }); } catch { /* rien */ } }, 90);
    return () => clearTimeout(t);
  }, [open]);
  const filtered = !!gear || spare.length > 0;
  const filter = useMemo(() => ({ gear, spare }), [gear, spare]);
  const query = q.trim();
  // Avec un filtre et sans texte : toute la sélection (les plus courants d'abord).
  const results = useMemo(() => (open ? searchExercises(q, filtered && !query ? 200 : 40, filter).filter(e => !exclude.includes(e.id)) : []),
    [open, q, filter, exclude]);
  const suggestion = useMemo(() => {
    if (!open || results.length || !query) return undefined;
    const s = suggestExercise(q, filter);
    return s && !exclude.includes(s.id) ? s : undefined;
  }, [open, results, q, filter, exclude]);
  // Rien avec les filtres, mais quelque chose sans eux : le dire.
  const hiddenByFilter = useMemo(() => open && filtered && !!query && !results.length && searchExercises(q, 1).length > 0, [open, filtered, query, results, q]);
  const exact = !!query && results.some(e => e.name.toLowerCase() === query.toLowerCase());
  /** @param {{ exerciseId?: string, name?: string }} what */
  const pick = what => { haptic("tap"); onPick(what); };
  const clearFilters = () => { haptic("tick"); setGear(null); setSpare([]); };
  /** @param {KeyboardEvent} e */
  const onKey = e => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      if (results.length) pick({ exerciseId: results[0].id });
      else if (suggestion) /** @type {HTMLElement|null} */ (listRef.current?.querySelector("button"))?.focus();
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
  /** @param {Exercise} e @param {any} [lead] */
  const row = (e, lead) => html`<div role="listitem" key=${e.id}><button type="button" class="row cb-pick" onClick=${() => pick({ exerciseId: e.id })}>
    <span class="tile" aria-hidden="true"><${Icon} name=${pickIcon(e)} /></span>
    <span class="grow stack" style="--gap:2px">
      ${lead ? html`<span class="title wrap-any">${lead}</span>` : html`<span class="title wrap-any">${e.name}</span>`}
      <span class="subline wrap-any">${pickSub(e)}</span>
    </span>
    <${Icon} name="plus" class="chev" />
  </button></div>`;
  return html`<${Sheet} open=${open} onClose=${onClose} title=${title} size="full">
    <div class="cb-picker">
      <div class="search cb-picker-search">
        <${Icon} name="search" />
        <input ref=${inputRef} class="input" type="search" value=${q} placeholder="Squat, HT, tirage élastique…" aria-label="Chercher un exercice"
          enterkeyhint="go" autocomplete="off" spellcheck="false" onInput=${(/** @type {any} */ e) => setQ(e.currentTarget.value)} onKeyDown=${onKey} />
      </div>
      <${Chips} label="Filtrer les exercices">
        ${GEAR_FILTERS.map(f => html`<${Chip} key=${f.id} pressed=${gear === f.id}
          onClick=${() => { haptic("tick"); setGear(gear === f.id ? null : f.id); }}>${f.label}<//>`)}
        ${SPARE_FILTERS.map(f => html`<${Chip} key=${f.id} pressed=${spare.includes(f.id)}
          onClick=${() => { haptic("tick"); setSpare(spare.includes(f.id) ? spare.filter(x => x !== f.id) : [...spare, f.id]); }}>${f.label}<//>`)}
      <//>
      ${filtered && !query && html`<p class="xs muted cb-picker-count" aria-live="polite">${plural(results.length, "exercice")}${spare.length ? ` qui ${results.length > 1 ? "ménagent" : "ménage"} ${spare.map(z => (z === "genou" ? "les genoux" : "le bas du dos")).join(" et ")}` : ""}</p>`}
      ${!results.length && !!query && html`<div class="cb-picker-none">
        <p class="sub small">${hiddenByFilter ? `Rien ne correspond à ${quote(query)} avec ces filtres.` : `Aucun exercice de la bibliothèque ne s'appelle ${quote(query)}.`}</p>
        ${hiddenByFilter && html`<${Button} kind="ghost" size="s" icon="x" onClick=${clearFilters}>Retirer les filtres<//>`}
      </div>`}
      ${!results.length && !query && filtered && html`<div class="cb-picker-none">
        <p class="sub small">Aucun exercice avec ces filtres.</p>
        <${Button} kind="ghost" size="s" icon="x" onClick=${clearFilters}>Retirer les filtres<//>
      </div>`}
      <div class="cb-picker-list" ref=${listRef} onKeyDown=${onListKey} role="list" aria-label="Exercices">
        ${suggestion && row(suggestion, html`Tu voulais dire <span class="strong">${suggestion.name}</span> ?`)}
        ${results.map(e => row(e))}
        ${allowFree && query && !exact && html`<div role="listitem"><button type="button" class="row cb-pick cb-pick-free" onClick=${() => pick({ name: query })}>
          <span class="tile neutral" aria-hidden="true"><${Icon} name="pencil" /></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title wrap-any">Ajouter ${quote(query)} tel quel</span>
            <span class="subline">Hors bibliothèque : pas de suivi des charges, d'alternatives ni de fiche.</span>
          </span>
          <${Icon} name="plus" class="chev" />
        </button></div>`}
      </div>
    </div>
  <//>`;
}

/**
 * Choisir le type d'un nouveau bloc, et sa place quand la séance en a déjà (CP-34) : à la fin (par défaut) ou en haut
 * de la séance (un échauffement, une consigne de départ). `canTop` : la séance a déjà des blocs.
 * @param {{ open: boolean, onClose: () => void, canTop?: boolean,
 *   onPick: (type: import("../../lib/types.js").Block["type"], top: boolean) => void }} props
 */
export function BlockTypePicker({ open, onClose, onPick, canTop = false }) {
  const [where, setWhere] = useSeeded(open, () => /** @type {'fin'|'haut'} */ ("fin"));
  return html`<${Sheet} open=${open} onClose=${onClose} title="Ajouter un bloc" size="auto">
    ${canTop && html`<div class="cb-where">
      <span class="small strong" aria-hidden="true">Où ?</span>
      <${Segmented} value=${where} label="Où ajouter le bloc dans la séance ?" onChange=${setWhere}
        options=${[{ value: "fin", label: "À la fin" }, { value: "haut", label: "En haut" }]} />
    </div>`}
    <div class="list plain cb-types" role="list" aria-label="Types de bloc">
      ${BLOCK_TYPES.map(t => html`<div role="listitem" key=${t.type}><button type="button" class="row cb-type" onClick=${() => { haptic("tap"); onPick(t.type, canTop && where === "haut"); }}>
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
 * Passer en « Texte libre » un bloc qui a des exercices (CP-03) : une consigne ne montre que son texte. Deux choix
 * clairs, rien de caché : ajouter la consigne au-dessus (le bloc garde ses exercices, choix proposé en premier), ou
 * remplacer le bloc par une consigne (ses exercices sont retirés, nommés ici). Fermer ne change rien.
 * @param {{ open: boolean, onClose: () => void, names: string[], onAbove: () => void, onReplace: () => void }} props
 */
export function TextBlockSheet({ open, onClose, names, onAbove, onReplace }) {
  const { word } = useWord();
  const n = names.length;
  const listed = n > 3 ? `${names.slice(0, 3).join(", ")}… (${n})` : names.join(", ");
  return html`<${Sheet} open=${open} onClose=${onClose} title=${`Ce bloc a ${plural(n, "exercice")}`} size="auto"
    footer=${html`<${Button} kind="secondary" block onClick=${onClose}>Annuler<//>`}>
    <div class="stack" style="--gap:10px">
      <p class="sub small" style="margin:0">${`Une consigne ne montre que du texte : ${leMot(word)} ne verrait plus ${n > 1 ? "ces exercices" : "cet exercice"}.`}</p>
      <div class="list cb-totext" role="list" aria-label="Que faire des exercices ?">
        <div role="listitem"><button type="button" class="row cb-totext-row" onClick=${() => { haptic("tap"); onAbove(); }}>
          <span class="tile" aria-hidden="true"><${Icon} name="file-text" /></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title">Ajouter une consigne au-dessus</span>
            <span class="subline">${n > 1 ? `Les ${n} exercices restent dans ce bloc.` : "L'exercice reste dans ce bloc."}</span>
          </span>
          <${Icon} name="chevron-right" class="chev" />
        </button></div>
        <div role="listitem"><button type="button" class="row cb-totext-row" onClick=${() => { haptic("warn"); onReplace(); }}>
          <span class="tile danger" aria-hidden="true"><${Icon} name="trash-2" /></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title">Remplacer par une consigne</span>
            <span class="subline wrap-any">Retire ${listed}.</span>
          </span>
          <${Icon} name="chevron-right" class="chev" />
        </button></div>
      </div>
    </div>
  <//>`;
}

/**
 * Après l'enregistrement d'un modèle suivi : appliquer les changements aux élèves (cases à cocher). Chaque élève montre
 * tous ses changements (les suivants se déplient), ceux de la fusion qui sera faite, rien d'autre. `groups` : ses
 * changements par copie touchée (`propagationGroups`), avec `where` quand ce n'est pas seulement le programme en cours
 * (« Prochain programme, dès le lundi 28 déc. », K7) ; sans `groups`, `changes` et `where`.
 * Conflits (CP-01 : le modèle a changé ce que le coach avait aussi changé pour cet élève) : un choix par conflit,
 * « Garder » par défaut ou « Prendre » le modèle (`take`, `onTake`) ; l'écran parent recalcule l'aperçu avec ces choix.
 * Aperçu vide alors que la feuille est ouverte (enregistrement annulé depuis le toast, CP-30) : « Plus rien à
 * appliquer », un seul bouton pour fermer.
 * @param {{ open: boolean, onClose: () => void, preview: { clientId: string, firstName: string, changes: Change[],
 *   pending?: boolean, where?: string, groups?: { key: string, where: string, changes: Change[] }[], conflicts?: Conflict[] }[],
 *   word?: string, days?: string, onApply: (ids: string[]) => void, take?: Take, onTake?: (c: Conflict, theirs: boolean) => void }} props
 *   `days` : les jours du modèle viennent de changer, qui garde les siens (`keptText`)
 */
export function PropagateSheet({ open, onClose, preview, word, days = "", onApply, take = NO_TAKE, onTake }) {
  const [off, setOff] = useSeeded(open, () => /** @type {Set<string>} */ (new Set()));
  const ids = preview.map(p => p.clientId).filter(id => !off.has(id));
  const n = preview.length;
  /** @param {string} id */
  const toggle = id => { haptic("tick"); setOff(s => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; }); };
  if (!n) {
    // Plus rien à appliquer : l'enregistrement du modèle a été annulé pendant que la feuille était ouverte (CP-30).
    return html`<${Sheet} open=${open} onClose=${onClose} title="Plus rien à appliquer" size="auto"
      footer=${html`<${Button} kind="primary" block onClick=${onClose}>Fermer<//>`}>
      <p class="cb-prop-none">L'enregistrement a été annulé : les programmes de tes ${wordPlural(word || "élève")} ne changent pas.</p>
    <//>`;
  }
  // Un seul élève : son prénom (« Appliquer à Émilie ? »), jamais « ces 1 élève ».
  const who = n === 1 ? (preview[0].firstName || leMot(word || "élève")) : `ces ${studentsLabel(n, word)}`;
  // Rien que des réglages à garder ou non : le bouton dit ce qu'il fait (RC1-11), jamais « Appliquer » quand rien ne s'applique.
  const real = movedBy(preview, ids).length;
  return html`<${Sheet} open=${open} onClose=${onClose} title=${`Appliquer à ${who} ?`} size="auto"
    footer=${html`
      <${Button} kind="secondary" onClick=${onClose}>Plus tard<//>
      <${Button} kind="primary" disabled=${!ids.length} onClick=${() => onApply(ids)}>${!ids.length ? "Aucun choisi" : !real ? `Garder ${ids.length > 1 ? "leurs" : "ses"} réglages` : n === 1 ? "Appliquer" : `Appliquer à ${studentsLabel(real, word)}`}<//>`}>
    <div class="stack" style="--gap:12px">
      <p class="sub small" style="margin:0">${propagationNote(preview, word)}</p>
      ${days && html`<p class="small strong wrap-any" style="margin:0">${days}</p>`}
      <div class="list cb-prop" role="group" aria-label=${`${cap(wordPlural(word || "élève"))} concernés`}>
        ${preview.map(p => {
          const on = !off.has(p.clientId);
          const groups = (p.groups && p.groups.length ? p.groups : [{ key: "all", where: p.where || "", changes: p.changes }]).filter(g => g.changes.length);
          const total = groups.reduce((k, g) => k + g.changes.length, 0);
          const conflicts = p.conflicts || [];
          const sub = [total ? plural(total, "changement") : "", conflicts.length ? `${conflicts.length} choix à faire` : ""].filter(Boolean).join(" · ");
          return html`<div key=${p.clientId} class="cb-prop-item" data-on=${String(on)}>
            <button type="button" class="row cb-check-row" role="checkbox" aria-checked=${String(on)} onClick=${() => toggle(p.clientId)}>
              <span class="check" data-on=${String(on)} aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
              <span class="grow stack" style="--gap:2px">
                <span class="title wrap-any">${p.firstName}</span>
                <span class="subline">${sub}</span>
              </span>
            </button>
            <div class="cb-prop-body">
              ${groups.map(g => html`<div key=${g.key} class="stack" style="--gap:6px">
                ${g.where && html`<span class="cb-prop-when"><${Icon} name="calendar" /><span>${g.where}</span></span>`}
                <${ChangeList} changes=${g.changes} compact=${true} />
              </div>`)}
              ${conflicts.length > 0 && onTake && html`<${ConflictChoices} conflicts=${conflicts} take=${take} onPick=${onTake} first=${p.firstName || leMot(word || "élève")} />`}
            </div>
          </div>`;
        })}
      </div>
    </div>
  <//>`;
}
/** Aucun conflit tranché pour le modèle. @type {Take} */
const NO_TAKE = {};

/**
 * La même chose changée ici et ailleurs (RC1-02) : on demande avant d'enregistrer. Ce qui est écrit ici est choisi d'avance.
 * @param {{ open: boolean, onClose: () => void, conflicts: Conflict[], take: Take, onTake: (c: Conflict, theirs: boolean) => void, onSave: () => void }} props
 */
export function KeepSheet({ open, onClose, conflicts, take, onTake, onSave }) {
  return html`<${Sheet} open=${open} onClose=${onClose} title="Que gardes-tu ?" size="auto"
    footer=${html`<${Button} kind="primary" block onClick=${onSave}>Enregistrer<//>`}>
    <div class="stack" style="--gap:12px">
      <p class="sub small" style="margin:0">Tu as aussi changé ça ailleurs, sur un autre appareil par exemple.</p>
      <${ConflictChoices} conflicts=${conflicts} take=${take} onPick=${onTake} />
    </div>
  <//>`;
}
