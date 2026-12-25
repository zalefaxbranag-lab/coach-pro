// @ts-check
/**
 * Plan du programme (colonne de gauche sur ordinateur, écran principal sur téléphone) : séances → blocs → exercices.
 * Chaque rangée est un bouton (sélection = panneau d'édition à droite, ou feuille sur téléphone).
 * Composants mémorisés : une frappe dans un exercice ne redessine que sa séance.
 */
import { html, useRef, useEffect, useLayoutEffect, useMemo, useState } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { Icon } from "../../ui/icons.js";
import { IconButton } from "../../ui/components.js";
import { useReveal } from "../../ui/reveal.js";
import { describeItem, describeBlock, sessionMinutes, BLOCK_TYPES } from "../../domain/program.js";
import { getExercise, isPerHand } from "../../domain/exercises.js";
import { cap, plural } from "../../lib/format.js";
import { sessionCounts, agenda, clientOf, daysOf, programFor, rulesOf, programMuscles, musclesMissing } from "../../engine/index.js";
import { letterOf, isChained, setsFromBlock, realDays, weekPlan, weekPlanParts, DAY_SHORT, DAY_LONG } from "./editor-model.js";
import { programSentence, memo, useWord, leMot } from "./programs-bits.js";
import { MuscleCard } from "../shared/muscle-card.js";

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
 * Les vrais jours de la copie d'un élève (`realDays`, RC-14), avec le planning en cours d'édition. undefined : un modèle ou
 * un cycle pas commencé, posé sur les jours du programme ; null : on ne sait pas dire quel jour tombe chaque séance.
 * @param {Program} p @returns {Map<string, number>|null|undefined}
 */
export function useRealDays(p) {
  const w = useWorld();
  const key = p.clientId ? JSON.stringify([p.schedule, p.sessions.map(s => s.id)]) : "";
  return useMemo(() => {
    const c = p.clientId ? clientOf(w, p.clientId) : null, live = c ? programFor(w, c.id) : null;
    if (!c || !live || live.id !== p.id) return undefined;
    const ag = agenda(c, p, daysOf(w, c.id), rulesOf(w, c.id), Date.now(), { decisions: w.decisions });
    return realDays(p, ag.days, ag.date);
  }, [w, p.id, key]);
}

/**
 * En-tête du programme : son nom (modifiable sur place), une phrase, et ses réglages. `say` : une ligne de plus (« Tes
 * changements ne touchent que Julie. »). La semaine ne s'écrit que si les séances ne la disent pas déjà (elles portent leur
 * jour) : un ordre qui tourne, ou une semaine sur deux.
 * @param {{ p: Program, act: Act, selected: boolean, nameRef?: any, say?: any }} props
 */
export function ProgramHead({ p, act, selected, nameRef, say }) {
  const week = weekPlanParts(p, useRealDays(p)), sc = p.schedule;
  const turns = !!week && (!week.byDay || (sc.mode === "fixe" && p.sessions.length > sc.days.length));
  return html`<div class=${`cb-phead${selected ? " is-sel" : ""}`}>
    <div class="cb-phead-row">
      <${TitleField} value=${p.name} act=${act} nameRef=${nameRef} />
      <button type="button" class="btn soft s cb-phead-btn" aria-current=${selected ? "true" : undefined}
        aria-label="Réglages du programme" title="Réglages du programme"
        onClick=${() => act.select("program", p.id)}><${Icon} name="sliders-horizontal" /><span class="cb-phead-btn-t">Réglages</span></button>
    </div>
    <p class="cb-ro-say">${programSentence(p)}</p>
    ${say}
    ${turns && html`<${WeekLine} week=${week} />`}
  </div>`;
}

/** Ce que ce programme fait travailler en une semaine, et ce qu'il laisse presque de côté : la carte suit chaque changement. @param {{ p: Program }} props */
export function ProgramMuscles({ p }) {
  const work = useMemo(() => programMuscles(p), [p]);
  return html`<${MuscleCard} work=${work} title="Ce qu'il fait travailler" when="par semaine" missing=${musclesMissing(work)} class="cb-muscles" />`;
}

/** Les notes d'un programme : ce que lira l'élève, et celles que le coach garde pour lui (`own` : pas déjà montrées ailleurs). @param {{ p: Program, full?: boolean, own?: boolean }} props */
export function ProgramNotes({ p, full = false, own = true }) {
  const { word } = useWord();
  const notes = (p.notes || "").trim(), mine = (p.coachNotes || "").trim();
  return html`
    ${notes && html`<${NotesBox} id=${`cb-notes-${p.id}`} label=${`Ce que lira ${leMot(word)}`} icon="message-circle" text=${notes} full=${full} />`}
    ${mine && own && html`<${NotesBox} id=${`cb-mine-${p.id}`} label=${`Notes pour toi, ${leMot(word)} ne les voit pas`} icon="lock" text=${mine} full=${full} private=${true} />`}`;
}

/**
 * Notes de l'en-tête : un intitulé (pour qui elles sont), deux lignes et « Lire tout » quand elles sont longues.
 * `beside` : un texte à recopier, qui reste à côté pendant la saisie (RC1-39).
 * @param {{ id: string, label: string, icon: string, text: string, full: boolean, private?: boolean, beside?: boolean }} props
 */
export function NotesBox({ id, label, icon, text, full, private: own, beside = false }) {
  const [more, setMore] = useState(full);
  const long = text.length > 140 || text.split("\n").length > 2;
  return html`<div class=${`cb-phead-notes-box${own ? " is-private" : ""}${beside ? " is-beside" : ""}`}>
    <span class="xs cb-phead-lbl"><${Icon} name=${icon} size=${13} />${label}</span>
    <p class=${`small sub cb-phead-notes wrap-any${long && !more ? " clamp2" : ""}`} id=${id}>${text}</p>
    ${long && html`<button type="button" class="link small cb-more" aria-expanded=${String(more)} aria-controls=${id}
      onClick=${() => setMore(!more)}>${more ? "Réduire" : "Lire tout"}</button>`}
  </div>`;
}

/**
 * Semaine en rythme fixe : chaque « Lun : Séance A » reste d'un seul tenant (le retour à la ligne se fait entre eux).
 * @param {{ week: { parts: string[], note: string, byDay: boolean } }} props
 */
export function WeekLine({ week }) {
  return html`<p class="small cb-week">
    <${Icon} name="calendar" />
    <span class="cb-week-t"><${WeekText} week=${week} /></span>
  </p>`;
}

/**
 * Le texte de la semaine (`weekPlanParts`), morceau par morceau : chaque « Lun : Séance A » d'un seul tenant.
 * @param {{ week: { parts: string[], note: string, byDay: boolean } }} props
 */
export function WeekText({ week }) {
  // Des noms de séance longs : une ligne par jour, sans « · » qui se retrouverait seul sur la sienne.
  const lines = week.byDay && week.parts.some(x => x.length > 30);
  return html`${week.byDay
    ? week.parts.map((x, k) => html`${k && !lines ? " · " : ""}<span class=${`cb-week-p${lines ? " line" : ""}`}>${x}</span>`)
    : week.parts[0]}${week.note && html`<span class="sub">${week.byDay ? ` (${week.note})` : ` — ${week.note}`}</span>`}`;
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
  // Rythme fixe calé sur la semaine : chaque séance montre son jour à la place de sa lettre.
  const plan = weekPlan(program, useRealDays(program));
  const dayOf = plan && plan.kind === "jours" ? plan.dayOf : null;
  return html`<div class="cb-plan">
    ${program.sessions.map((s, i) => html`<${PlanSession} key=${s.id} s=${s} index=${i} act=${act} day=${dayOf ? dayOf[i] : 0}
      open=${open(s.id)} selId=${selSession === s.id ? selId : ""} extKey=${extKeys.get(s.id) || ""} readOnly=${!!readOnly} />`)}
    ${!readOnly && html`<button type="button" class="cb-add cb-add-ses" data-toast-clear onClick=${() => act.addSession()}>
      <${Icon} name="plus" />Ajouter une séance</button>`}
  </div>`;
}

/**
 * `day` : jour de la séance (1 = lundi) en rythme fixe calé sur la semaine, sinon 0 (sa lettre).
 * @param {{ s: Session, index: number, day: number, act: Act, open: boolean, selId: string, extKey: string, readOnly: boolean }} props
 */
const PlanSession = memo(function PlanSession({ s, index, day, act, open, selId, readOnly }) {
  const mins = sessionMinutes(s);
  const count = sessionCounts(s);
  // Une phrase courte : « 5 exercices, 40 min » ; ce qu'on y travaille d'abord quand le nom ne le dit pas (« Séance A »).
  const what = count.exercises ? plural(count.exercises, "exercice") : count.warm ? cap(count.warm) : "Encore vide";
  const facts = [/^s[ée]ance\s+\S{1,2}$/i.test(s.name) && s.focus ? s.focus : "", what, mins ? `${mins}\u00a0min` : ""].filter(Boolean).join(", ").replace(/(\d) exercice/, "$1\u00a0exercice");
  const issue = act.issueOf(s.id);
  const selected = selId === s.id;
  const bodyId = `cb-ses-${s.id}`, box = useReveal(open, { atMount: false });
  return html`<section ref=${box} class=${`card cb-ses${selected ? " is-sel" : ""}${act.isHl(s.id) ? " is-hl" : ""}`} aria-label=${s.name} data-node=${s.id}>
    <div class="cb-ses-head">
      <button type="button" class="cb-ses-toggle" aria-expanded=${String(open)} aria-controls=${bodyId}
        onClick=${() => act.toggle(s.id)} data-nav="1">
        <span class=${`cb-letter${day ? " is-day" : ""}`} aria-hidden="true">${day ? DAY_SHORT[day - 1] : letterOf(index)}</span>
        <span class="cb-ses-text">
          <span class="cb-ses-name wrap-any">${day ? html`<span class="sr-only">${DAY_LONG[day - 1]} : </span>` : null}${s.name}</span>
          <span class="cb-ses-facts">${facts}</span>
        </span>
        ${issue && html`<span class="cb-warn" title=${issue}><${Icon} name="triangle-alert" /><span class="sr-only">${issue}</span></span>`}
        <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
      </button>
      ${open && !readOnly && html`<${IconButton} icon="pencil" size="s" label=${`Modifier ${s.name}`} pressed=${selected} onClick=${() => act.select("session", s.id)} />`}
    </div>
    ${open && html`<div class="cb-ses-body" id=${bodyId}>
      ${s.notes && html`<p class="small sub cb-ses-notes wrap-any">${s.notes}</p>`}
      ${s.blocks.map((b, k) => html`<${PlanBlock} key=${b.id} b=${b} act=${act} selId=${selId} readOnly=${readOnly}
        last=${k === s.blocks.length - 1} issue=${act.issueOf(b.id)} mark=${act.markOf(b.id)} />`)}
      ${!s.blocks.length && readOnly && html`<p class="small muted cb-ses-empty">Séance vide.</p>`}
      ${!readOnly && html`<div class="cb-ses-add">
        <button type="button" class="cb-add" onClick=${() => act.addExercise(s.id)}><${Icon} name="plus" />Ajouter un exercice</button>
        <button type="button" class="link small cb-ses-more" onClick=${() => act.addBlock(s.id, s.blocks.length ? s.blocks[s.blocks.length - 1].id : null)}>Superset, circuit, consigne…</button>
      </div>`}
    </div>`}
  </section>`;
});

/**
 * `last` : le dernier bloc de sa séance (« Ajouter un exercice », en bas de la séance, y ajoute déjà si ce sont des séries).
 * @param {{ b: Block, act: Act, selId: string, readOnly: boolean, last: boolean, issue: string, mark: string }} props
 */
function PlanBlock({ b, act, selId, readOnly, last, issue, mark }) {
  const selected = selId === b.id;
  const chained = isChained(b.type);
  const head = b.type === "series" ? (cardioOnly(b) ? "Cardio" : "Exercices") : describeBlock(b);
  // Un superset d'un seul exercice attend le second : le bouton s'écrit. Ensuite, un « + » suffit.
  const short = b.items.length < (chained ? 2 : 1), adds = !readOnly && !(last && b.type === "series");
  const hl = act.isHl(b.id) ? " is-hl" : "";
  if (b.type === "texte") {
    return html`<div class=${`cb-blk cb-blk-texte${selected ? " is-sel" : ""}${hl}`} data-node=${b.id}>
      ${readOnly
        ? html`<div class="cb-text-row"><${Icon} name="file-text" /><span class="pre wrap-any">${b.text || ""}</span></div>`
        : html`<button type="button" class="cb-text-row" aria-current=${selected ? "true" : undefined} data-nav="1"
            onClick=${() => act.select("block", b.id)} aria-label=${`Consigne : ${b.text || "vide"}`}>
            <${Icon} name="file-text" />
            <span class="cb-text-body"><span class=${`pre wrap-any${b.text ? "" : " muted"}`}>${b.text || "Consigne vide : touche pour l'écrire."}</span>
              ${mark && html`<span class="cb-mark">${mark}</span>`}</span>
            ${issue && html`<span class="cb-warn" title=${issue}><${Icon} name="triangle-alert" /><span class="sr-only">${issue}</span></span>`}
          </button>`}
    </div>`;
  }
  return html`<div class=${`cb-blk${chained ? " is-chain" : ""}${selected ? " is-sel" : ""}${hl}`} data-type=${b.type} data-node=${b.id}>
    ${readOnly
      ? html`<div class="cb-blk-head"><${Icon} name=${BLOCK_ICON[b.type] || "list"} /><span class="cb-blk-t">${head}</span></div>`
      : html`<div class="cb-blk-top">
          <button type="button" class="cb-blk-head" aria-current=${selected ? "true" : undefined} data-nav="1"
            onClick=${() => act.select("block", b.id)} aria-label=${`Bloc ${head}, modifier`}>
            <${Icon} name=${BLOCK_ICON[b.type] || "list"} /><span class="cb-blk-t">${head}</span>
            ${mark && !b.items.some(it => act.markOf(it.id)) && html`<span class="cb-mark">${mark}</span>`}
            ${issue && html`<span class="cb-warn" title=${issue}><${Icon} name="triangle-alert" /><span class="sr-only">${issue}</span></span>`}
          </button>
          ${adds && !short && html`<${IconButton} icon="plus" size="s" label=${`Ajouter un exercice : ${head}`} onClick=${() => act.addItem(b.id)} />`}
        </div>`}
    ${b.items.length > 0 && html`<div class="cb-items">
      ${b.items.map(it => html`<${PlanItem} key=${it.id} it=${it} act=${act} selected=${selId === it.id} readOnly=${readOnly}
        free=${b.type === "mobilite"} fromBlock=${setsFromBlock(b)} issue=${act.issueOf(it.id)} mark=${act.markOf(it.id)} hl=${act.isHl(it.id)} />`)}
    </div>`}
    ${adds && short && html`<button type="button" class="cb-add cb-add-item" onClick=${() => act.addItem(b.id)}>
      <${Icon} name="plus" />Ajouter un exercice ici</button>`}
  </div>`;
}

/**
 * Bloc de séries fait seulement de cardio en durée ou en distance (« Vélo · 10 min » de retour au calme) : son
 * en-tête dit « Cardio », pas « Séries » (CP-36).
 * @param {Block} b
 */
export const cardioOnly = b => b.items.length > 0 && b.items.every(it => {
  const ex = getExercise(it.exerciseId);
  return !!ex && ex.region === "cardio" && !Array.isArray(it.reps) && (typeof it.sec === "number" || typeof it.m === "number");
});

/**
 * Charge d'un exercice aux haltères : « 12 kg par haltère », les mots de la séance de l'élève. Seule la partie
 * « 12 kg » du résumé change.
 * @param {string} desc résumé de `describeItem` (« 3 × 10 · 12 kg · repos 1 min 30 ») @param {string|undefined} exerciseId
 */
export const perHandText = (desc, exerciseId) =>
  exerciseId && isPerHand(exerciseId) ? desc.split(" · ").map(p => (/^\d+(?:[.,]\d+)?\s?kg$/.test(p) ? `${p} par haltère` : p)).join(" · ") : desc;

/**
 * Résumé d'un exercice en morceaux insécables (« tempo 3-1-1-0 », « repos 1 min 30 ») : le retour à la ligne se fait
 * entre deux morceaux, jamais au milieu.
 * @param {{ desc: string }} props
 */
function Chunks({ desc }) {
  return desc.split(" · ").map((x, k) => html`${k ? " · " : ""}<span class="cb-chunk">${x}</span>`);
}

/**
 * `free` : exercice d'un bloc de mobilité (la durée est celle du bloc : rien « à préciser »). `fromBlock` : les séries
 * viennent du bloc (tours d'un circuit…) : « 8 répétitions » comme chez l'élève, pas « 1 × 8 » (CP-36).
 * @param {{ it: Item, act: Act, selected: boolean, readOnly: boolean, free?: boolean, fromBlock?: boolean, issue: string, mark: string, hl: boolean }} props
 */
function PlanItem({ it, act, selected, readOnly, free, fromBlock, issue, mark, hl }) {
  const desc = perHandText(describeItem(fromBlock ? { ...it, sets: undefined } : it), it.exerciseId);
  const linked = !!(it.exerciseId && getExercise(it.exerciseId));
  // Relecture d'un import : liaison faite par devinette (« Step up bas » → Montée sur banc).
  const doubt = act.doubtOf(it.id);
  // La note se lit dans le plan : « par jambe », « Minutes impaires », « max », « 2 × 14 kg »… ; une longue note
  // s'arrête à deux lignes (« … »), elle se lit en entier dans l'exercice (CP-27).
  const note = typeof it.note === "string" ? it.note.trim() : "";
  const instead = act.insteadOf(it.id);
  const body = html`
    <span class="cb-item-main">
      <span class="cb-item-name">${it.name}</span>
      ${desc
        ? html`<span class="cb-item-desc"><${Chunks} desc=${desc} /></span>`
        : !free && html`<span class="cb-item-desc muted">${readOnly ? "Libre" : "À préciser"}</span>`}
      ${note && html`<span class="cb-item-note wrap-any">${note}</span>`}
      ${instead && html`<span class="cb-instead"><${Icon} name="repeat" />${instead}</span>`}
    </span>
    ${mark && html`<span class="cb-mark">${mark}</span>`}
    ${!linked && !readOnly && html`<span class="cb-free" title="Exercice libre, hors bibliothèque">libre</span>`}
    ${linked && !readOnly && doubt && html`<span class="cb-check" title=${doubt}>à vérifier</span>`}
    ${issue && html`<span class="cb-warn" title=${issue}><${Icon} name="triangle-alert" /><span class="sr-only">${issue}</span></span>`}`;
  if (readOnly) {
    // Bibliothèque en lecture seule : toucher un exercice relié ouvre la fiche que lit l'élève (CP-22).
    return linked
      ? html`<button type="button" class="cb-item is-ro is-tap" data-node=${it.id} onClick=${() => act.howto(it)}
          aria-label=${`${it.name}${desc ? ` : ${desc}` : ""}. Voir sa fiche`}>${body}<${Icon} name="eye" class="chev" /></button>`
      : html`<div class="cb-item is-ro" data-node=${it.id}>${body}</div>`;
  }
  return html`<button type="button" class=${`cb-item${hl ? " is-hl" : ""}`} aria-current=${selected ? "true" : undefined} data-node=${it.id} data-nav="1"
    onClick=${() => act.select("item", it.id)} aria-label=${`${it.name}${desc ? ` : ${desc}` : ""}${note ? `. ${note}` : ""}${instead ? `. ${instead}` : ""}${doubt ? ". Exercice à vérifier" : ""}`}>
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
      ${issues.length > shown.length && html`<div class="xs muted">et ${plural(issues.length - shown.length, "autre point", "autres points")}</div>`}
      <div class="xs muted">Tu peux enregistrer quand même.</div>
    </div>
  </div>`;
}
