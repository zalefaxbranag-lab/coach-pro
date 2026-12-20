// @ts-check
/**
 * Plan du programme (colonne de gauche sur ordinateur, écran principal sur téléphone) : séances → blocs → exercices.
 * Chaque rangée est un bouton (sélection = panneau d'édition à droite, ou feuille sur téléphone).
 * Composants mémorisés : une frappe dans un exercice ne redessine que sa séance.
 */
import { html, useRef, useEffect, useLayoutEffect } from "../../lib/html.js";
import { Icon } from "../../ui/icons.js";
import { IconButton } from "../../ui/components.js";
import { describeItem, describeBlock, sessionMinutes, itemsOf, programSummary, BLOCK_TYPES } from "../../domain/program.js";
import { getExercise } from "../../domain/exercises.js";
import { plural } from "../../lib/format.js";
import { letterOf, isChained } from "./editor-model.js";
import { goalLabel, levelLabel, memo, approxMin } from "./programs-bits.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Session} Session */
/** @typedef {import("../../lib/types.js").Block} Block */
/** @typedef {import("../../lib/types.js").Item} Item */
/** @typedef {import("./editor-workspace.js").Act} Act */

/** Icône de chaque type de bloc. */
export const BLOCK_ICON = /** @type {Record<string, string>} */ ({
  series: "list", superset: "layers", circuit: "repeat", emom: "clock", amrap: "hourglass",
  intervalles: "activity", mobilite: "person-standing", texte: "file-text",
});
/** @param {string} t */
export const blockLabel = t => (BLOCK_TYPES.find(b => b.type === t) || { label: "Bloc" }).label;

/**
 * En-tête du programme : nom (modifiable sur place), objectif, niveau, planning ; ouvre les réglages.
 * @param {{ p: Program, act: Act, selected: boolean, readOnly?: boolean, nameRef?: any }} props
 */
export function ProgramHead({ p, act, selected, readOnly, nameRef }) {
  const facts = [goalLabel(p.goal), levelLabel(p.level), programSummary(p), p.weeks ? plural(p.weeks, "semaine") : ""].filter(Boolean);
  return html`<div class=${`card cb-phead${selected ? " is-sel" : ""}`}>
    <div class="cb-phead-row">
      ${readOnly
        ? html`<h2 class="h2 wrap-any grow">${p.name}</h2>`
        : html`<${TitleField} value=${p.name} act=${act} nameRef=${nameRef} />`}
      ${!readOnly && html`<button type="button" class="btn soft s cb-phead-btn" aria-current=${selected ? "true" : undefined}
        aria-label="Réglages du programme" title="Réglages du programme"
        onClick=${() => act.select("program", p.id)}><${Icon} name="sliders-horizontal" /><span class="cb-phead-btn-t">Réglages</span></button>`}
    </div>
    <p class="sub small cb-facts">${facts.join(" · ")}</p>
    ${p.notes && html`<p class="small sub clamp2 cb-phead-notes wrap-any">${p.notes}</p>`}
  </div>`;
}

/**
 * Nom du programme modifiable sur place. Champ qui grandit avec le texte : un nom long reste lisible en entier
 * (pas de « … »). Entrée valide, les retours à la ligne collés deviennent des espaces.
 * @param {{ value: string, act: Act, nameRef?: any }} props
 */
function TitleField({ value, act, nameRef }) {
  const own = useRef(/** @type {HTMLTextAreaElement|null} */ (null));
  /** @param {HTMLTextAreaElement|null} el */
  const fit = el => { if (!el) return; el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; };
  useLayoutEffect(() => { fit(own.current); }, [value]);
  useEffect(() => {
    const el = own.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; fit(el); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return html`<textarea ref=${(/** @type {HTMLTextAreaElement|null} */ el) => { own.current = el; if (nameRef) nameRef.current = el; }}
    class="cb-title-input" rows="1" value=${value} maxlength="120" aria-label="Nom du programme"
    placeholder="Nom du programme" spellcheck="true" autocomplete="off" enterkeyhint="done"
    onInput=${(/** @type {any} */ e) => { const v = e.currentTarget.value; act.patchProgram({ name: /[\r\n]/.test(v) ? v.replace(/[\r\n]+/g, " ") : v }); }}
    onBlur=${(/** @type {any} */ e) => { if (!e.currentTarget.value.trim()) act.patchProgram({ name: "Programme sans nom" }); }}
    onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === "Enter") { e.preventDefault(); /** @type {any} */ (e.currentTarget).blur(); } }}></textarea>`;
}

/**
 * Le plan : toutes les séances. `extKeys` : par séance, une empreinte de ce qu'elle lit via `act` (points à vérifier,
 * lignes d'origine, surlignage) ; une séance ne se redessine que si son contenu ou son empreinte change.
 * @param {{ program: Program, act: Act, selId: string, selSession: string, open: (id: string) => boolean,
 *   extKeys: Map<string, string>, readOnly?: boolean }} props
 */
export function Plan({ program, act, selId, selSession, open, extKeys, readOnly }) {
  const n = program.sessions.length;
  return html`<div class="cb-plan">
    ${program.sessions.map((s, i) => html`<${PlanSession} key=${s.id} s=${s} index=${i} act=${act}
      open=${open(s.id)} selId=${selSession === s.id ? selId : ""} extKey=${extKeys.get(s.id) || ""} readOnly=${!!readOnly} />`)}
    ${!n && html`<div class="card cb-empty-plan"><p class="sub small">Ce programme n'a pas encore de séance.</p></div>`}
    ${!readOnly && html`<button type="button" class="cb-add cb-add-ses" onClick=${() => act.addSession()}>
      <${Icon} name="plus" />Ajouter une séance</button>`}
  </div>`;
}

/**
 * @param {{ s: Session, index: number, act: Act, open: boolean, selId: string, extKey: string, readOnly: boolean }} props
 */
const PlanSession = memo(function PlanSession({ s, index, act, open, selId, readOnly }) {
  const mins = sessionMinutes(s);
  const count = itemsOf(s).length;
  const facts = [s.focus || "", mins ? approxMin(mins) : "", plural(count, "exercice")].filter(Boolean).join(" · ");
  const issue = act.issueOf(s.id);
  const selected = selId === s.id;
  const bodyId = `cb-ses-${s.id}`;
  return html`<section class=${`card cb-ses${selected ? " is-sel" : ""}${act.isHl(s.id) ? " is-hl" : ""}`} aria-label=${s.name} data-node=${s.id}>
    <div class="cb-ses-head">
      <button type="button" class="cb-ses-toggle" aria-expanded=${String(open)} aria-controls=${bodyId}
        onClick=${() => act.toggle(s.id)} data-nav="1">
        <span class="cb-letter" aria-hidden="true">${letterOf(index)}</span>
        <span class="cb-ses-text">
          <span class="cb-ses-name clamp1">${s.name}</span>
          <span class="cb-ses-facts clamp1">${facts}</span>
        </span>
        ${issue && html`<span class="cb-warn" title=${issue}><${Icon} name="triangle-alert" /><span class="sr-only">${issue}</span></span>`}
        <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
      </button>
      ${!readOnly && html`<${IconButton} icon="pencil" size="s" label=${`Modifier ${s.name}`} pressed=${selected} onClick=${() => act.select("session", s.id)} />`}
    </div>
    ${open && html`<div class="cb-ses-body" id=${bodyId}>
      ${s.notes && html`<p class="small sub cb-ses-notes wrap-any clamp2">${s.notes}</p>`}
      ${s.blocks.map((b, k) => html`<${PlanBlock} key=${b.id} b=${b} act=${act} selId=${selId} readOnly=${readOnly}
        sessionId=${s.id} index=${k} issue=${act.issueOf(b.id)} mark=${act.markOf(b.id)} />`)}
      ${!s.blocks.length && html`<p class="small muted cb-ses-empty">Séance vide.${readOnly ? "" : " Ajoute un bloc d'exercices ou une consigne."}</p>`}
      ${!readOnly && html`<button type="button" class="cb-add" onClick=${() => act.addBlock(s.id, s.blocks.length ? s.blocks[s.blocks.length - 1].id : null)}>
        <${Icon} name="plus" />Ajouter un bloc</button>`}
    </div>`}
  </section>`;
});

/**
 * @param {{ b: Block, act: Act, selId: string, readOnly: boolean, sessionId: string, index: number, issue: string, mark: string }} props
 */
function PlanBlock({ b, act, selId, readOnly, issue, mark }) {
  const selected = selId === b.id;
  const chained = isChained(b.type);
  const head = b.type === "series" ? "Séries" : describeBlock(b);
  const hl = act.isHl(b.id) ? " is-hl" : "";
  if (b.type === "texte") {
    return html`<div class=${`cb-blk cb-blk-texte${selected ? " is-sel" : ""}${hl}`} data-node=${b.id}>
      ${readOnly
        ? html`<div class="cb-text-row"><${Icon} name="file-text" /><span class="pre wrap-any">${b.text || ""}</span></div>`
        : html`<button type="button" class="cb-text-row" aria-current=${selected ? "true" : undefined} data-nav="1"
            onClick=${() => act.select("block", b.id)} aria-label=${`Consigne : ${b.text || "vide"}`}>
            <${Icon} name="file-text" />
            <span class=${`pre wrap-any cb-text-body${b.text ? "" : " muted"}`}>${b.text || "Consigne vide : touche pour l'écrire."}</span>
            ${mark && html`<span class="cb-mark">${mark}</span>`}
            ${issue && html`<span class="cb-warn" title=${issue}><${Icon} name="triangle-alert" /><span class="sr-only">${issue}</span></span>`}
          </button>`}
    </div>`;
  }
  return html`<div class=${`cb-blk${chained ? " is-chain" : ""}${selected ? " is-sel" : ""}${hl}`} data-type=${b.type} data-node=${b.id}>
    ${readOnly
      ? html`<div class="cb-blk-head"><${Icon} name=${BLOCK_ICON[b.type] || "list"} /><span class="clamp1">${head}</span></div>`
      : html`<button type="button" class="cb-blk-head" aria-current=${selected ? "true" : undefined} data-nav="1"
          onClick=${() => act.select("block", b.id)} aria-label=${`Bloc ${head}, modifier`}>
          <${Icon} name=${BLOCK_ICON[b.type] || "list"} /><span class="clamp1">${head}</span>
          ${mark && html`<span class="cb-mark">${mark}</span>`}
          ${issue && html`<span class="cb-warn" title=${issue}><${Icon} name="triangle-alert" /><span class="sr-only">${issue}</span></span>`}
        </button>`}
    <div class="cb-items">
      ${b.items.map(it => html`<${PlanItem} key=${it.id} it=${it} act=${act} selected=${selId === it.id} readOnly=${readOnly}
        issue=${act.issueOf(it.id)} mark=${act.markOf(it.id)} hl=${act.isHl(it.id)} />`)}
    </div>
    ${!readOnly && html`<button type="button" class="cb-add cb-add-item" onClick=${() => act.addItem(b.id)}>
      <${Icon} name="plus" />Ajouter un exercice</button>`}
  </div>`;
}

/**
 * @param {{ it: Item, act: Act, selected: boolean, readOnly: boolean, issue: string, mark: string, hl: boolean }} props
 */
function PlanItem({ it, act, selected, readOnly, issue, mark, hl }) {
  const desc = describeItem(it);
  const linked = !!(it.exerciseId && getExercise(it.exerciseId));
  const alts = readOnly && Array.isArray(it.alternatives) ? it.alternatives.map(a => getExercise(a)?.name).filter(Boolean) : [];
  const body = html`
    <span class="cb-item-main">
      <span class="cb-item-name clamp1">${it.name}</span>
      <span class=${`cb-item-desc clamp1${desc ? "" : " muted"}`}>${desc || (readOnly ? "Libre" : "À préciser")}</span>
      ${alts.length > 0 && html`<span class="cb-item-alts xs muted clamp1">ou : ${alts.join(", ")}</span>`}
    </span>
    ${mark && html`<span class="cb-mark">${mark}</span>`}
    ${!linked && !readOnly && html`<span class="cb-free" title="Exercice libre, hors bibliothèque">libre</span>`}
    ${issue && html`<span class="cb-warn" title=${issue}><${Icon} name="triangle-alert" /><span class="sr-only">${issue}</span></span>`}`;
  if (readOnly) return html`<div class="cb-item is-ro" data-node=${it.id}>${body}</div>`;
  return html`<button type="button" class=${`cb-item${hl ? " is-hl" : ""}`} aria-current=${selected ? "true" : undefined} data-node=${it.id} data-nav="1"
    onClick=${() => act.select("item", it.id)} aria-label=${`${it.name}${desc ? ` : ${desc}` : ""}`}>
    ${body}
    <${Icon} name="chevron-right" class="chev" />
  </button>`;
}

/**
 * Points à vérifier (validation douce, l'enregistrement reste possible).
 * @param {{ issues: import("./editor-model.js").Issue[], act: Act }} props
 */
export function IssuesBox({ issues, act }) {
  if (!issues.length) return null;
  const shown = issues.slice(0, 6);
  return html`<div class="notice warn cb-issues" role="group" aria-label="Points à vérifier">
    <${Icon} name="triangle-alert" />
    <div class="grow stack" style="--gap:6px">
      <div class="strong">${issues.length > 1 ? `${issues.length} points à vérifier` : "1 point à vérifier"}</div>
      <ul class="cb-issue-list">
        ${shown.map(x => html`<li key=${x.id}>
          ${x.itemId || x.blockId || x.sessionId
            ? html`<button type="button" class="link cb-issue-link" onClick=${() => act.reveal(x.itemId || x.blockId || x.sessionId || "")}>${x.text}</button>`
            : html`<span>${x.text}</span>`}
        </li>`)}
      </ul>
      ${issues.length > shown.length && html`<div class="xs muted">et ${plural(issues.length - shown.length, "autre point")}</div>`}
      <div class="xs muted">Tu peux enregistrer quand même.</div>
    </div>
  </div>`;
}
