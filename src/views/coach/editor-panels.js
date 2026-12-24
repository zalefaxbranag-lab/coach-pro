// @ts-check
/**
 * Panneaux d'édition de l'éditeur de programme : programme, séance, bloc, exercice.
 * Affichés dans la colonne de droite sur ordinateur, dans une feuille sur téléphone (mêmes composants).
 * Chaque champ écrit tout de suite dans le brouillon ; rien n'est enregistré dans le monde avant « Enregistrer ».
 */
import { html, useMemo, useState } from "../../lib/html.js";
import { haptic } from "../../lib/haptics.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { Button, IconButton, Field, Select, Segmented, TextArea, Chip, Notice } from "../../ui/components.js";
import { GOALS, BLOCK_TYPES, estimateMinutes, fmtSec } from "../../domain/program.js";
import { getExercise, searchExercises, alternativesFor, isPerHand, REGIONS, EQUIPMENT } from "../../domain/exercises.js";
import { plural, cap, num, kg as kgText } from "../../lib/format.js";
import { useWorld } from "../../lib/store.js";
import { clientOf, percentMaxes, percentKg, byPercent } from "../../engine/index.js";
import { NumField, DurationField, RepsField, DaysField, TextField, spreadDays } from "./editor-fields.js";
import { findPath, isChained, setsFromBlock, tempoOf, letterOf, itemMoves, demoLinkOf, weekPlan, weekPlanParts, DAY_LONG } from "./editor-model.js";
import { blockLabel, WeekText, useRealDays } from "./editor-plan.js";
import { KeptDays } from "./kept-days.js";
import { useWord, leMot, duMot, auMot, quote, deNom, queNom, LEVEL_OPTS, AUDIENCE_OPTS, levelHelp, goalLabel, levelFact, audienceLabel } from "./programs-bits.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Session} Session */
/** @typedef {import("../../lib/types.js").Block} Block */
/** @typedef {import("../../lib/types.js").Item} Item */
/** @typedef {import("./editor-workspace.js").Act} Act */
/** @typedef {import("./editor-workspace.js").Sel} Sel */

const REST_PRESETS = [30, 45, 60, 90, 120, 180];
/** Matériel d'un exercice, en clair (« haltères, banc », « sans matériel »). @param {import("../../domain/exercises.js").Exercise} e */
const gearText = e => e.equipment.map(q => (EQUIPMENT.find(x => x.id === q) || { label: "" }).label.toLowerCase()).filter(Boolean).slice(0, 2).join(", ") || "sans matériel";

/** Groupe de contrôles avec un intitulé (pas un <label> : il déclencherait le premier bouton). @param {{ label: any, hint?: any, children?: any, id?: string }} p */
function Group({ label, hint, children, id }) {
  return html`<div class="field cb-group" role="group" aria-labelledby=${id}>
    <span class="label" id=${id}>${label}</span>
    ${children}
    ${hint && html`<span class="hint">${hint}</span>`}
  </div>`;
}

/** « Plus d'options » ouverts : ils le restent d'un exercice à l'autre, le temps de la visite. @type {Set<string>} */
const OPENED = new Set();
/**
 * Les réglages rares, derrière une ligne. `says` : ce qui y est déjà réglé (rien n'est caché en silence), ou ce qu'on y trouve.
 * @param {{ id: 'programme'|'seance'|'exercice'|'import', says: string, children?: any }} p
 */
export function MoreOptions({ id, says, children }) {
  const [open, setOpen] = useState(OPENED.has(id));
  const box = useReveal(open, { atMount: false });
  const toggle = () => { haptic("tick"); if (open) OPENED.delete(id); else OPENED.add(id); setOpen(!open); };
  return html`<div class="cb-opts" ref=${box}>
    <button type="button" class="cb-opts-row" aria-expanded=${String(open)} onClick=${toggle}>
      <${Icon} name="sliders-horizontal" />
      <span class="grow stack" style="--gap:1px"><span class="strong">Plus d'options</span><span class="small sub wrap-any">${says}</span></span>
      <${Icon} name=${open ? "chevron-up" : "chevron-down"} class="chev" />
    </button>
    ${open && html`<div class="stack cb-fields cb-opts-in" style="--gap:18px">${children}</div>`}
  </div>`;
}

/** Titre d'un panneau. @param {Program} p @param {Sel} sel */
export function panelTitle(p, sel) {
  if (sel.kind === "program") return "Réglages du programme";
  const path = findPath(p, sel.id);
  if (!path) return "Élément retiré";
  if (sel.kind === "session") return path.session.name || `Séance ${letterOf(path.s)}`;
  if (sel.kind === "block" && path.block) return path.block.type === "texte" ? "Consigne" : `Bloc ${blockLabel(path.block.type)}`;
  if (sel.kind === "item" && path.item) return path.item.name;
  return "Modifier";
}

/**
 * Panneau de l'élément sélectionné.
 * @param {{ program: Program, sel: Sel, act: Act, wide: boolean }} props
 */
export function NodePanel({ program, sel, act, wide }) {
  // Copie d'un élève : son prénom, pour dire ce que ses charges et durées veulent dire à sa prochaine séance.
  const w = useWorld();
  const who = program.clientId ? (clientOf(w, program.clientId) || { firstName: "" }).firstName || "" : "";
  const real = useRealDays(program);
  if (sel.kind === "program") return html`<${Panel} wide=${wide} crumb="Programme" title="Réglages du programme"><${ProgramPanel} p=${program} act=${act} /><//>`;
  const path = findPath(program, sel.id);
  if (!path) return html`<div class="cb-panel"><p class="sub">Cet élément a été retiré.</p></div>`;
  const sName = path.session.name || `Séance ${letterOf(path.s)}`;
  if (sel.kind === "session") {
    const s = path.session;
    const n = program.sessions.length;
    // Rythme fixe calé sur la semaine : le jour de la séance (comme dans le plan) plutôt que sa lettre.
    const plan = weekPlan(program, real);
    const day = plan && plan.kind === "jours" ? plan.dayOf[path.s] : 0;
    return html`<${Panel} wide=${wide} crumb=${day ? DAY_LONG[day - 1] : `Séance ${letterOf(path.s)}`} title=${sName} issue=${act.issueOf(s.id)}
      place=${n > 1 ? `${nth(path.s, "re")} séance sur ${n}${day ? ` · ${DAY_LONG[day - 1].toLowerCase()}` : ""}` : ""}
      actions=${html`<${Actions} wide=${wide} what="la séance" up=${path.s > 0} down=${path.s < n - 1}
        onUp=${() => act.moveSession(s.id, -1)} onDown=${() => act.moveSession(s.id, 1)}
        onCopy=${() => act.duplicateSession(s.id)} onDelete=${() => act.removeSession(s.id)} />`}>
      <${SessionPanel} s=${s} act=${act} />
    <//>`;
  }
  if (sel.kind === "block" && path.block) {
    const b = path.block;
    const k = path.b, n = path.session.blocks.length;
    return html`<${Panel} wide=${wide} crumb=${sName} title=${b.type === "texte" ? "Consigne" : `Bloc ${blockLabel(b.type)}`} issue=${act.issueOf(b.id)}
      place=${n > 1 ? `${nth(k, "er")} bloc sur ${n}` : ""}
      actions=${html`<${Actions} wide=${wide} what="le bloc" up=${k > 0} down=${k < n - 1}
        onUp=${() => act.moveBlock(b.id, -1)} onDown=${() => act.moveBlock(b.id, 1)}
        onCopy=${() => act.duplicateBlock(b.id)} onDelete=${() => act.removeBlock(b.id)} />`}>
      <${BlockPanel} b=${b} act=${act} k=${k} n=${n} />
    <//>`;
  }
  if (sel.kind === "item" && path.item && path.block) {
    const it = path.item, b = path.block;
    const mv = itemMoves(program, it.id);
    // Copie d'un élève, charge en « % du max » : son max sur cet exercice, pour dire les kilos.
    const line = program.clientId && typeof it.pct === "number" ? percentMaxes(w, program.clientId, Date.now(), [program]).find(m => m.exerciseId === it.exerciseId) : null;
    return html`<${Panel} wide=${wide} crumb=${b.type === "series" ? sName : `${sName} · ${blockLabel(b.type)}`} title=${it.name} issue=${act.issueOf(it.id)}
      place=${mv.up || mv.down ? `${nth(path.i, "er")} exercice sur ${b.items.length}${path.session.blocks.length > 1 && b.type !== "series" ? ` · ${blockLabel(b.type)}` : ""}` : ""}
      actions=${html`<${Actions} wide=${wide} what="l'exercice" up=${mv.up} down=${mv.down}
        onUp=${() => act.moveItem(it.id, -1)} onDown=${() => act.moveItem(it.id, 1)}
        onCopy=${() => act.duplicateItem(it.id)} onDelete=${() => act.removeItem(it.id)} />`}>
      <${ItemPanel} it=${it} b=${b} act=${act} who=${who} max=${line ? line.ref : null} />
    <//>`;
  }
  return null;
}

/** « 1re », « 1er », « 3e ». @param {number} i rang, à partir de 0 @param {'er'|'re'} first */
const nth = (i, first) => `${i + 1}${i ? "e" : first}`;

/**
 * `place` : son rang, au-dessus des flèches. Sur téléphone la feuille couvre le plan : sans lui, « Monter » et « Descendre » ne
 * montrent rien de ce qu'ils font.
 * @param {{ wide: boolean, crumb: string, title: string, issue?: string, place?: string, actions?: any, children?: any }} p
 */
function Panel({ wide, crumb, title, issue, place = "", actions, children }) {
  return html`<div class="cb-panel">
    ${wide && html`<div class="cb-panel-head">
      <div class="grow">
        <div class="eyebrow clamp1">${crumb}</div>
        <h2 class="h2 wrap-any cb-panel-title">${title}</h2>
      </div>
      ${actions && html`<div class="cb-panel-acts">${actions}</div>`}
    </div>`}
    <div class="cb-panel-body">
      ${issue && html`<div class="cb-panel-issue"><${Notice} tone="warn" icon="triangle-alert">${issue}<//></div>`}
      ${children}
    </div>
    ${!wide && actions && html`<div class="cb-panel-foot">
      ${place && html`<p class="small strong cb-rank" role="status">${place}</p>`}
      ${actions}
    </div>`}
  </div>`;
}

/**
 * Monter, descendre, dupliquer, supprimer.
 * @param {{ wide: boolean, what: string, up: boolean, down: boolean, onUp: () => void, onDown: () => void, onCopy: () => void, onDelete: () => void }} p
 */
function Actions({ wide, what, up, down, onUp, onDown, onCopy, onDelete }) {
  return html`<div class="cb-acts" role="group" aria-label="Actions">
    <${IconButton} icon="chevron-up" kind="filled" label=${`Monter ${what}`} disabled=${!up} onClick=${onUp} />
    <${IconButton} icon="chevron-down" kind="filled" label=${`Descendre ${what}`} disabled=${!down} onClick=${onDown} />
    <${IconButton} icon="copy" kind="filled" label=${`Dupliquer ${what}`} onClick=${onCopy} />
    ${wide
      ? html`<${IconButton} icon="trash-2" kind="filled" class="cb-del" label=${`Supprimer ${what}`} onClick=${onDelete} />`
      : html`<${Button} kind="danger-soft" size="s" icon="trash-2" class="cb-del-btn" onClick=${onDelete}>Supprimer<//>`}
  </div>`;
}

/* ================= Programme ================= */

/** @param {{ p: Program, act: Act }} props */
function ProgramPanel({ p, act }) {
  const { word } = useWord();
  const sc = p.schedule;
  const fixe = sc.mode === "fixe";
  const week = weekPlanParts(p, useRealDays(p));
  const src = p.source;
  return html`<div class="stack cb-fields" style="--gap:18px">
    <${Field} label="Nom du programme">
      <${TextField} value=${p.name} label="Nom du programme" maxLength=${120} onChange=${v => act.patchProgram({ name: v })} />
    <//>
    <${Group} label="Quand ?" id="cb-g-plan" hint=${html`${fixe ? (week ? html`<${WeekText} week=${week} />` : "Les séances tombent ces jours-là, dans l'ordre.") : `${cap(leMot(word))} choisit ses jours ; l'app garde le rythme.`}<${KeptDays} p=${p} word=${word} />`}>
      <${Segmented} value=${sc.mode} label="Type de planning"
        options=${[{ value: "fixe", label: "Jours fixes", icon: "calendar" }, { value: "souple", label: "Jours libres", icon: "repeat" }]}
        onChange=${v => act.patchProgram({ schedule: v === "fixe"
          ? { mode: "fixe", days: spreadDays(sc.mode === "souple" ? sc.perWeek : 3) }
          : { mode: "souple", perWeek: sc.mode === "fixe" ? Math.max(1, sc.days.length) : 3 } })} />
      <div class="mt8">
        ${sc.mode === "fixe"
          ? html`<${DaysField} value=${sc.days} onChange=${days => act.patchProgram({ schedule: { mode: "fixe", days } })} />`
          : html`<${NumField} label="Séances par semaine" unit="par semaine" value=${sc.perWeek} min=${1} max=${7} step=${1} decimals=${0}
              onChange=${v => act.patchProgram({ schedule: { mode: "souple", perWeek: v || 1 } })} />`}
      </div>
    <//>
    <${Group} label="Pendant combien de temps ?" id="cb-g-weeks" hint=${p.weeks ? null : "Laisse vide pour un programme sans fin prévue."}>
      <${NumField} label="Durée du cycle en semaines" unit="semaines" value=${p.weeks} min=${1} max=${104} step=${1} decimals=${0}
        allowEmpty=${true} from=${8} onChange=${v => act.patchProgram({ weeks: v })} />
    <//>
    <${Field} label=${`Consignes pour ${leMot(word)}`} hint=${count(p.notes, 4000)}>
      <${TextArea} value=${p.notes || ""} rows=${3} maxLength=${4000} label=${`Consignes pour ${leMot(word)}`}
        placeholder="Échauffement, sécurité, conseils…" onInput=${v => act.patchProgram({ notes: v })} />
    <//>
    <${MoreOptions} id="programme" says=${[goalLabel(p.goal), p.level === "tous" ? "" : levelFact(p.level), audienceLabel(p.audience), (p.coachNotes || "").trim() ? "notes pour toi" : ""].filter(Boolean).join(", ")}>
      <${Field} label="Objectif">
        <${Select} value=${p.goal} label="Objectif" options=${GOALS.map(g => ({ value: g.id, label: g.label }))} onChange=${v => act.patchProgram({ goal: v })} />
      <//>
      <${Group} label="Suivi dans l'app" id="cb-g-level" hint=${levelHelp(p.level, word)}>
        <${Segmented} value=${p.level} options=${LEVEL_OPTS} label="Suivi dans l'app" onChange=${v => act.patchProgram({ level: v })} />
      <//>
      <${Field} label="Public" hint="Le niveau sportif visé, pour t'y retrouver.">
        <${Select} value=${p.audience || ""} label="Public" options=${AUDIENCE_OPTS} onChange=${v => act.patchProgram({ audience: /** @type {any} */ (v || undefined) })} />
      <//>
      <${Field} label="Notes pour toi" hint=${count(p.coachNotes, 4000, `${cap(leMot(word))} ne les voit jamais.`)}>
        <${TextArea} value=${p.coachNotes || ""} rows=${3} maxLength=${4000} label="Notes pour toi"
          placeholder="Doutes, idées, ce que tu veux surveiller…" onInput=${v => act.patchProgram({ coachNotes: v })} />
      <//>
      ${src && src.kind !== "manuel" && html`<p class="xs muted cb-source">
        <${Icon} name=${src.kind === "import" ? "file-up" : "clipboard-list"} />
        <span class="wrap-any">${src.kind === "import" ? `Importé de ${quote(src.title || "document")}` : `Copie du modèle ${quote(src.title || p.name)}`}</span>
      </p>`}
    <//>
  </div>`;
}

/** Place restante d'un texte, dite seulement quand elle compte. @param {string|undefined} text @param {number} max @param {string} [say] */
const count = (text, max, say = "") => [say, (text || "").length > max * .8 ? `${(text || "").length} / ${max.toLocaleString("fr-FR")}` : ""].filter(Boolean).join(" ") || null;

/* ================= Séance ================= */

/** @param {{ s: Session, act: Act }} props */
function SessionPanel({ s, act }) {
  const est = estimateMinutes(s);
  const set = typeof s.minutes === "number" && s.minutes > 0;
  return html`<div class="stack cb-fields" style="--gap:18px">
    <${Field} label="Nom de la séance">
      <${TextField} value=${s.name} label="Nom de la séance" maxLength=${80} onChange=${v => act.patchSession(s.id, { name: v })} />
    <//>
    <${Field} label="Notes de la séance" hint=${count(s.notes, 2000)}>
      <${TextArea} value=${s.notes || ""} rows=${3} maxLength=${2000} label="Notes de la séance" placeholder="Échauffement, conseils…"
        onInput=${v => act.patchSession(s.id, { notes: v })} />
    <//>
    <${MoreOptions} id="seance" says=${[s.focus || "Objectif", set ? `durée fixée à ${s.minutes} min` : "durée"].join(", ")}>
      <${Field} label="Objectif de la séance">
        <${TextField} value=${s.focus || ""} label="Objectif de la séance" maxLength=${80} placeholder="Haut du corps"
          onChange=${v => act.patchSession(s.id, { focus: v })} />
      <//>
      <${Group} label="Durée" id="cb-g-smin" hint=${set ? (est ? `Fixée par toi. D'après les exercices : ${est} min.` : "Fixée par toi.") : est ? `D'après les exercices : ${est} min. Tu peux la fixer.` : "Calculée d'après les exercices, ou fixée par toi."}>
        <${NumField} label="Durée de la séance en minutes" unit="min" value=${set ? s.minutes : null} placeholder=${est ? String(est) : "—"}
          min=${5} max=${600} step=${5} decimals=${0} allowEmpty=${true} from=${est || 45} onChange=${v => act.patchSession(s.id, { minutes: v })} />
      <//>
    <//>
  </div>`;
}

/* ================= Bloc ================= */

/** `k`, `n` : place du bloc dans sa séance et nombre de blocs. @param {{ b: Block, act: Act, k?: number, n?: number }} props */
function BlockPanel({ b, act, k = 0, n = 1 }) {
  const t = BLOCK_TYPES.find(x => x.type === b.type);
  const rounds = (/** @type {string} */ label, /** @type {string} */ hint) => html`<${Group} label=${label} id="cb-g-rounds" hint=${hint}>
    <${NumField} label=${label} value=${b.rounds} min=${1} max=${100} step=${1} decimals=${0} allowEmpty=${true} from=${3}
      onChange=${v => act.patchBlock(b.id, { rounds: v })} />
  <//>`;
  const rest = (/** @type {string} */ label) => html`<${Group} label=${label} id="cb-g-brest">
    <${DurationField} label=${label} value=${b.restSec} onChange=${v => act.patchBlock(b.id, { restSec: v })} />
    <${RestPresets} value=${b.restSec} onPick=${v => act.patchBlock(b.id, { restSec: v })} />
  <//>`;
  const minutes = (/** @type {string} */ label, /** @type {boolean} */ empty) => html`<${Group} label=${label} id="cb-g-bmin">
    <${NumField} label=${label} unit="min" value=${b.minutes} min=${1} max=${180} step=${1} decimals=${1} allowEmpty=${empty} from=${10}
      onChange=${v => act.patchBlock(b.id, { minutes: v })} />
  <//>`;
  return html`<div class="stack cb-fields" style="--gap:18px">
    ${b.type === "texte" && html`<${Field} label="Consigne" hint=${`${(b.text || "").length} / 4 000`}>
      <${TextArea} value=${b.text || ""} rows=${6} maxLength=${4000} label="Consigne" placeholder="Écris la consigne telle que tu la donnerais."
        onInput=${v => act.patchBlock(b.id, { text: v })} />
    <//>`}
    ${(b.type === "superset" || b.type === "circuit") && html`${rounds("Tours", "Nombre de passages sur tous les exercices du bloc.")}${rest("Repos après chaque tour")}`}
    ${b.type === "intervalles" && html`${rounds("Répétitions", "L'effort se règle sur chaque exercice (durée ou distance).")}${rest("Récupération entre deux efforts")}`}
    ${(b.type === "emom" || b.type === "amrap") && minutes("Durée totale", false)}
    ${b.type === "mobilite" && html`${minutes("Durée (facultative)", true)}`}
    ${b.type !== "texte" && html`<${Button} kind="secondary" icon="plus" onClick=${() => act.addItem(b.id)}>Ajouter un exercice<//>`}
    <${Field} label="Type de bloc" hint=${t ? t.hint : ""}>
      <${Select} value=${b.type} label="Type de bloc" options=${BLOCK_TYPES.map(x => ({ value: x.type, label: x.label }))}
        onChange=${v => act.setBlockType(b.id, v)} />
    <//>
    ${n > 2 && html`<div class="cb-place" role="group" aria-label="Place dans la séance">
      <span class="small strong">Place dans la séance : ${nth(k, "er")} bloc sur ${n}</span>
      <div class="cb-place-btns">
        <${Button} kind="secondary" size="s" icon="chevron-up" disabled=${k === 0} onClick=${() => act.placeBlock(b.id, "haut")}>Tout en haut<//>
        <${Button} kind="secondary" size="s" icon="chevron-down" disabled=${k === n - 1} onClick=${() => act.placeBlock(b.id, "fin")}>Tout en bas<//>
      </div>
    </div>`}
    ${b.sourceText && html`<${Origin} text=${b.sourceText} />`}
  </div>`;
}

/** @param {{ value: number|undefined, onPick: (v: number) => void }} p */
function RestPresets({ value, onPick }) {
  return html`<div class="cb-presets" role="group" aria-label="Repos courants">
    ${REST_PRESETS.map(v => html`<button type="button" key=${v} class="cb-preset tnum" aria-pressed=${String(value === v)}
      onClick=${() => onPick(v)}>${fmtSec(v)}</button>`)}
  </div>`;
}

/** @param {{ text: string }} p */
function Origin({ text }) {
  return html`<div class="cb-origin">
    <div class="xs muted strong">Ligne d'origine</div>
    <div class="small pre wrap-any">${text}</div>
  </div>`;
}

/* ================= Exercice ================= */

/** @param {Item} it */
const volumeMode = it => (typeof it.m === "number" ? "m" : typeof it.sec === "number" && !Array.isArray(it.reps) ? "sec" : "reps");
/** @param {Item} it */
const loadMode = it => (typeof it.pct === "number" ? "pct" : typeof it.kg === "number" ? "kg" : "none");
/** @param {Item} it */
const effortMode = it => (typeof it.rpe === "number" ? "rpe" : typeof it.rir === "number" ? "rir" : "none");

/**
 * Lien vers la démo du coach (contrat K4) : « youtu.be/… » est complété à l'enregistrement ; un lien qui ne peut pas
 * l'être est signalé quand le coach quitte le champ (pas pendant qu'il tape).
 * @param {{ value: string, word: string, onChange: (v: string) => void }} p
 */
function DemoLinkField({ value, word, onChange }) {
  const [left, setLeft] = useState(false);
  const bad = !!value.trim() && !demoLinkOf(value);
  return html`<div class="cb-demo" onFocusIn=${() => setLeft(false)} onFocusOut=${() => setLeft(true)}>
    <${Field} label="Lien vers ta démo (YouTube, Instagram…)"
      error=${bad && left ? "Ce lien est incomplet : copie-le en entier depuis l'app, il commence par https://" : undefined}
      hint=${`${cap(leMot(word))} l'ouvre depuis sa séance, sous l'exercice.`}>
      <${TextField} value=${value} label="Lien vers ta démo" maxLength=${300} placeholder="https://youtu.be/…" onChange=${onChange} />
    <//>
  </div>`;
}

/**
 * Tempo : quatre temps, chiffres ou X (CP-27). Un tempo écrit autrement est signalé quand le coach quitte le champ ;
 * un tempo lisible y est remis en forme (« 31X1 » → « 3-1-X-1 »).
 * @param {{ value: string, onChange: (v: string) => void }} p
 */
function TempoField({ value, onChange }) {
  const [left, setLeft] = useState(false);
  const bad = !!value.trim() && !tempoOf(value);
  const out = () => {
    setLeft(true);
    const t = tempoOf(value);
    if (t && t !== value) onChange(t);
  };
  return html`<div class="cb-tempo" onFocusIn=${() => setLeft(false)} onFocusOut=${out}>
    <${Field} label="Tempo" error=${bad && left ? "Tempo : 4 chiffres (ou X), par exemple 3-1-X-0." : undefined}
      hint="4 temps : descente, pause, montée, pause ; X : le plus vite possible.">
      <${TextField} value=${value} label="Tempo" maxLength=${16} placeholder="3-1-X-0" onChange=${onChange} />
    <//>
  </div>`;
}

/**
 * Dernières valeurs tapées pour chaque exercice (par id), le temps de la visite : repasser de « % du max » à « kg »
 * rend les kilos tapés (pas 5 kg), de « Durée » à « Répétitions » la fourchette tapée (CP-25).
 * @type {Map<string, Record<string, any>>}
 */
const LAST = new Map();
/** Garde les valeurs actuelles de ces champs et renvoie tout ce qui est gardé. @param {Item} it @param {string[]} keys */
function remember(it, keys) {
  const m = { ...(LAST.get(it.id) || {}) };
  for (const k of keys) { const v = /** @type {any} */ (it)[k]; if (v !== undefined && v !== null) m[k] = v; }
  LAST.set(it.id, m);
  return m;
}

/** « Répétitions », ou « Reps » sur un écran étroit (iPhone SE) où le mot serait coupé (CP-37). */
const REPS_LABEL = html`<span class="cb-l-long">Répétitions</span><span class="cb-l-short">Reps</span>`;

/**
 * Ce que veut dire la charge montrée d'un exercice d'élève (`E.showLoads` : celle de sa prochaine séance, notée dans
 * `cur`) : la sienne d'après sa progression, celle que le coach a choisie, ou ce qui changera à sa prochaine séance.
 * "" : rien à dire.
 * @param {Item & { cur?: any }} it @param {string} who @param {boolean} hand
 */
export function nextLoadHint(it, who, hand) {
  const cur = it.cur;
  if (!who || !cur || !("kg" in cur)) return "";
  const txt = (/** @type {unknown} */ v) => (typeof v === "number" && v > 0 ? `${kgText(v)}${hand ? " par haltère" : ""}` : "sans charge");
  const kg = typeof it.kg === "number" ? it.kg : null, pct = typeof it.pct === "number" ? it.pct : null;
  if (kg === (cur.kg ?? null) && pct === (cur.pct ?? null)) {
    if (pct !== null) return "";
    if (cur.kg === null || cur.kg === undefined) return cur.chosen ? `Sans charge à la prochaine séance ${deNom(who)}, comme tu l'as choisi. Ensuite, sa progression repartira de ce ${queNom(who)} aura fait.` : "";
    return cur.chosen ? `Charge que tu as choisie pour la prochaine séance ${deNom(who)}. Ensuite, sa progression repartira de ce ${queNom(who)} aura fait.`
      : `Charge de la prochaine séance ${deNom(who)}, d'après sa progression.`;
  }
  if (pct !== null && kg === null) return ""; // les kilos d'un « % du max » : `pctHint`
  const from = typeof cur.kg === "number" && cur.kg > 0 ? cur.kg : cur.of ? cur.of.kg : 0;
  const was = from > 0 ? `, au lieu de ${txt(from)}` : "";
  const then = `Ensuite, sa progression repartira de ce ${queNom(who)} aura fait.`;
  return kg !== null && kg > 0 ? `${who} fera ${txt(kg)} à sa prochaine séance${was}. ${then}` : `${who} le fera sans charge à sa prochaine séance${was}. ${then}`;
}
/**
 * Ce que devient un « % du max » : la charge en kilos de la prochaine séance de l'élève, et sur quel max ; pour un modèle,
 * que chaque élève aura la sienne ; ou pourquoi il ne peut pas en donner une (NC-01, jamais un réglage sans effet).
 * @param {Item & { cur?: any }} it @param {string} who  prénom de l'élève ; "" : un modèle
 * @param {import("../../engine/max.js").MaxRef|null} max @param {string} word
 */
export function pctHint(it, who, max, word) {
  if (typeof it.pct !== "number") return "";
  const ex = getExercise(it.exerciseId);
  if (!ex) return "Relie cet exercice à la bibliothèque : sans ça, ce pourcentage ne donne pas de charge en kilos.";
  if (!byPercent(it, ex)) return "Cet exercice se fait sans charge en kilos : ce pourcentage reste une indication.";
  if (!who) return `${cap(leMot(word))} aura sa charge en kilos, calculée sur son max : estimé d'après ses séries, ou noté par toi dans sa fiche.`;
  if (!max) return `Le max ${deNom(who)} n'est pas encore connu : sa première séance servira à l'estimer. Tu le connais ? Note-le.`;
  const cur = it.cur;
  const next = cur && cur.of && cur.pct === it.pct ? cur.of.kg : percentKg(max.kg, it.pct, ex);
  const src = max.tired ? "abaissé après deux séances ratées" : max.by === "coach" ? "noté par toi" : "estimé";
  return `${num(it.pct)} % de son max (${kgText(Math.round(max.kg * 2) / 2)}, ${src}) : ${kgText(next)}${isPerHand(it.exerciseId) ? " par haltère" : ""} à la prochaine séance ${deNom(who)}.`;
}
/**
 * Même chose pour une durée tenue (gainage…). "" : rien à dire.
 * @param {Item & { cur?: any }} it @param {string} who
 */
export function nextSecHint(it, who) {
  const cur = it.cur;
  if (!who || !cur || !("sec" in cur) || typeof cur.sec !== "number") return "";
  if (it.sec === cur.sec) {
    return cur.chosen ? `Durée que tu as choisie pour la prochaine séance ${deNom(who)}. Ensuite, sa progression repartira du temps tenu.`
      : `Durée de la prochaine séance ${deNom(who)}, d'après sa progression.`;
  }
  if (typeof it.sec !== "number") return "";
  return `${who} tiendra ${fmtSec(it.sec)} à sa prochaine séance, au lieu de ${fmtSec(cur.sec)}. Ensuite, sa progression repartira du temps tenu.`;
}

/** @param {{ it: Item, b: Block, act: Act, who?: string, max?: import("../../engine/max.js").MaxRef|null }} props
 *   who : prénom de l'élève (copie d'un élève) ; max : son max sur cet exercice (charge en « % du max ») */
function ItemPanel({ it, b, act, who = "", max = null }) {
  const { word } = useWord();
  const ex = getExercise(it.exerciseId);
  const doubt = ex ? act.doubtOf(it.id) : "";
  const chained = isChained(b.type);
  // Séries réglées par le bloc (tours d'un circuit…) : celles de l'exercice ne comptent pas, on ne les montre pas.
  const fromBlock = setsFromBlock(b);
  const vm = volumeMode(it), lm = loadMode(it), em = effortMode(it);
  const showSets = !chained || (typeof it.sets === "number" && !fromBlock);
  const showRest = b.type === "series" || b.type === "mobilite" || typeof it.restSec === "number";
  const region = ex ? (REGIONS.find(r => r.id === ex.region) || { label: "" }).label : "";
  // Un exercice au poids du corps n'a pas de charge à régler : elle attend dans « Plus d'options ».
  const bare = lm === "none" && !!ex && ex.load !== "charge";
  const suggestions = useMemo(() => (ex ? [] : searchExercises(it.name, 3)), [ex, it.name]);
  const alts = Array.isArray(it.alternatives) ? it.alternatives : [];
  // Même matériel d'abord pour un exercice fait hors de la salle (CP-28) ; le matériel de chacune est écrit.
  const altSugg = useMemo(() => (ex ? alternativesFor(ex.id, [], 12, { sameGear: true }).filter(a => !alts.includes(a.id)).slice(0, 4) : []), [ex, alts]);
  const kgStep = ex && ex.incrementKg ? Math.max(0.5, ex.incrementKg) : 2.5;
  const hand = isPerHand(it.exerciseId);
  const loadHint = nextLoadHint(it, who, hand);
  const pctSays = lm === "pct" ? pctHint(it, who, max, word) : "";
  const secHint = vm === "sec" ? nextSecHint(it, who) : "";
  /** @param {Record<string, any>} patch */
  const patch = patch => act.patchItem(it.id, patch);
  const load = html`<${Group} label="Charge" id="cb-g-load" hint=${loadHint || null}>
    <${Segmented} value=${lm} label="Type de charge"
      options=${[{ value: "none", label: "Aucune" }, { value: "kg", label: "kg" }, { value: "pct", label: "% du max" }]}
      onChange=${v => {
        const m = remember(it, ["kg", "pct"]);
        patch(v === "none" ? { kg: undefined, pct: undefined }
          : v === "kg" ? { kg: it.kg ?? m.kg ?? /** @type {any} */ (it).cur?.of?.kg ?? (ex && ex.load !== "charge" ? 5 : 20), pct: undefined }
          : { pct: it.pct ?? m.pct ?? 70, kg: undefined });
      }} />
    ${lm === "kg" && html`<${NumField} label=${hand ? "Charge en kilos, par haltère" : "Charge en kilos"} unit=${hand ? "kg par haltère" : "kg"} value=${it.kg} min=${0} max=${1000} step=${kgStep} decimals=${2}
      onChange=${v => patch({ kg: v ?? 0 })} />`}
    ${lm === "pct" && html`<${NumField} label="Pourcentage du maximum" unit="%" value=${it.pct} min=${1} max=${150} step=${2.5} decimals=${1}
      onChange=${v => patch({ pct: v ?? 70 })} />`}
    ${pctSays && html`<p class="xs muted cb-next-hint">${pctSays}</p>`}
    ${lm === "pct" && who && ex && byPercent(it, ex) && html`<button type="button" class="link xs cb-link-act" onClick=${() => act.maxes()}>
      <${Icon} name="trending-up" size=${14} />${max ? `Voir les max ${deNom(who)}` : `Noter les max ${deNom(who)}`}</button>`}
  <//>`;
  // Ce qui est réglé derrière « Plus d'options » se lit sur sa ligne ; sinon, ce qu'on y trouve.
  const set = [em === "rir" ? `RIR ${num(it.rir ?? 0)}` : em === "rpe" ? `RPE ${num(it.rpe ?? 0)}` : "", it.tempo ? `tempo ${it.tempo}` : "", it.note ? "une note" : "",
    it.videoUrl ? "ta démo" : "", alts.length ? plural(alts.length, "remplaçant") : ""].filter(Boolean).join(", ");
  return html`<div class="stack cb-fields" style="--gap:18px">
    ${ex
      ? html`<div class=${`cb-link is-on${doubt ? " is-doubt" : ""}`}>
          <${Icon} name=${doubt ? "triangle-alert" : "dumbbell"} />
          <div class="grow stack" style="--gap:2px">
            ${ex.name !== it.name && html`<span class="small strong">${ex.name}</span>`}
            <span class="small sub">${[region, gearText(ex)].filter(Boolean).join(", ")}</span>
            ${doubt && html`<span class="xs cb-link-doubt">${doubt}</span>`}
            ${doubt && html`<span class="cb-link-btns">
              <${Button} kind="secondary" size="s" icon="check" onClick=${() => act.confirmLink(it.id)}>C'est le bon<//>
            </span>`}
          </div>
          <${Button} kind="soft" size="s" onClick=${() => act.pickExercise("replace", it.id)}>Changer<//>
        </div>`
      : html`<div class="stack" style="--gap:8px">
          <${Field} label="Exercice">
            <${TextField} value=${it.name} label="Nom de l'exercice" maxLength=${120} onChange=${v => patch({ name: v })} />
          <//>
          <div class="cb-link">
            <${Icon} name="circle-help" />
            <div class="grow stack" style="--gap:6px">
              <span class="small">Exercice à toi. Relié à la bibliothèque, il profite du suivi des charges et des remplaçants.</span>
              <div class="cb-sugg" role="group" aria-label="Relier à la bibliothèque">
                ${suggestions.map(s => html`<${Chip} key=${s.id} icon="plus" onClick=${() => patch({ exerciseId: s.id })} label=${`Relier à ${s.name}`}>${s.name}<//>`)}
                <${Chip} icon="search" onClick=${() => act.pickExercise("link", it.id)}>Chercher<//>
              </div>
            </div>
          </div>
        </div>`}

    ${showSets && html`<${Group} label="Séries" id="cb-g-sets">
      <${NumField} label="Séries" value=${it.sets} min=${1} max=${20} step=${1} decimals=${0} allowEmpty=${true} from=${3} onChange=${v => patch({ sets: v })} />
    <//>`}
    ${vm === "reps" && html`<${Group} label="Répétitions" id="cb-g-vol" hint=${chained && !showSets ? "Les tours se règlent sur le bloc." : null}>
      <${RepsField} value=${it.reps} onChange=${v => patch({ reps: v })} />
    <//>`}
    ${vm === "sec" && html`<${Group} label="Durée" id="cb-g-vol" hint=${secHint || (chained && !showSets ? "Les tours se règlent sur le bloc." : null)}>
      <${DurationField} label="Durée de l'effort" value=${it.sec} onChange=${v => patch({ sec: v })} />
    <//>`}
    ${vm === "m" && html`<${Group} label="Distance" id="cb-g-vol">
      <${NumField} label="Distance en mètres" unit="m" value=${it.m} min=${1} max=${100000} step=${50} decimals=${0}
        allowEmpty=${true} from=${200} onChange=${v => patch({ m: v })} />
    <//>`}

    ${!bare && load}

    ${showRest && html`<${Group} label="Repos entre les séries" id="cb-g-rest">
      <${DurationField} label="Repos entre les séries" value=${it.restSec} onChange=${v => patch({ restSec: v })} />
      <${RestPresets} value=${it.restSec} onPick=${v => patch({ restSec: v })} />
    <//>`}

    <${MoreOptions} id="exercice" says=${set || "Durée ou distance, effort, tempo, note, vidéo, remplaçants"}>
      <${Group} label="Compter en" id="cb-g-mode">
        <${Segmented} value=${vm} label="Type de volume"
          options=${[{ value: "reps", label: REPS_LABEL }, { value: "sec", label: "Durée" }, { value: "m", label: "Distance" }]}
          onChange=${v => {
            const m = remember(it, ["reps", "sec", "m"]);
            patch(v === "reps" ? { reps: it.reps || m.reps || [8, 12], sec: undefined, m: undefined }
              : v === "sec" ? { sec: it.sec || m.sec || 30, reps: undefined, m: undefined }
              : { m: it.m || m.m || 200, reps: undefined, sec: undefined });
          }} />
      <//>
      ${bare && load}

      <${Group} label="Effort" id="cb-g-eff" hint=${em === "rir" ? "RIR : répétitions gardées en réserve à la fin de la série." : em === "rpe" ? "RPE : effort ressenti, de 1 (très facile) à 10 (maximal)." : null}>
        <${Segmented} value=${em} label="Repère d'effort"
          options=${[{ value: "none", label: "Aucun" }, { value: "rir", label: "RIR" }, { value: "rpe", label: "RPE" }]}
          onChange=${v => {
            const m = remember(it, ["rir", "rpe"]);
            patch(v === "none" ? { rir: undefined, rpe: undefined } : v === "rir" ? { rir: it.rir ?? m.rir ?? 2, rpe: undefined } : { rpe: it.rpe ?? m.rpe ?? 8, rir: undefined });
          }} />
        ${em === "rir" && html`<${NumField} label="RIR" value=${it.rir} min=${0} max=${10} step=${1} decimals=${0} onChange=${v => patch({ rir: v ?? 0 })} />`}
        ${em === "rpe" && html`<${NumField} label="RPE" value=${it.rpe} min=${1} max=${10} step=${0.5} decimals=${1} onChange=${v => patch({ rpe: v ?? 8 })} />`}
      <//>

      <${TempoField} value=${it.tempo || ""} onChange=${v => patch({ tempo: v.trim() ? v : undefined })} />

      <${Field} label=${`Note pour ${leMot(word)}`} hint=${count(it.note, 500)}>
        <${TextArea} value=${it.note || ""} rows=${2} maxLength=${500} label=${`Note pour ${leMot(word)}`} placeholder="Un repère technique, une sensation à chercher…"
          onInput=${v => patch({ note: v })} />
      <//>

      <${DemoLinkField} value=${it.videoUrl || ""} word=${word} onChange=${v => patch({ videoUrl: v.trim() ? v : undefined })} />

      <${Group} label="Pour le remplacer" id="cb-g-alt" hint=${`Proposés ${auMot(word)} si le matériel manque ou si une zone est à ménager.`}>
        ${alts.length > 0 && html`<div class="cb-alts">
          ${alts.map(a => html`<span class="cb-alt" key=${a}>
            <span class="clamp1">${getExercise(a)?.name || a}${getExercise(a) && html`<span class="cb-chip-gear">${gearText(/** @type {any} */ (getExercise(a)))}</span>`}</span>
            <button type="button" class="cb-alt-x" aria-label=${`Retirer ${getExercise(a)?.name || a}`}
              onClick=${() => patch({ alternatives: alts.filter(x => x !== a).length ? alts.filter(x => x !== a) : undefined })}><${Icon} name="x" /></button>
          </span>`)}
        </div>`}
        <div class="cb-sugg">
          ${alts.length < 10 && altSugg.map(a => html`<${Chip} key=${a.id} icon="plus" label=${`Ajouter ${a.name} (${gearText(a)}) en alternative`}
            onClick=${() => patch({ alternatives: [...alts, a.id] })}><span>${a.name}<span class="cb-chip-gear">${gearText(a)}</span></span><//>`)}
          ${alts.length < 10 && html`<${Chip} icon="search" onClick=${() => act.pickExercise("alt", it.id)}>Chercher<//>`}
        </div>
      <//>

      ${ex && html`<div class="stack" style="--gap:8px">
        <${Field} label="Nom affiché">
          <${TextField} value=${it.name} label="Nom de l'exercice" maxLength=${120} onChange=${v => patch({ name: v })} />
        <//>
        ${ex.name !== it.name && html`<button type="button" class="link small cb-link-act" onClick=${() => patch({ name: ex.name })}>Reprendre le nom ${quote(ex.name)}</button>`}
        <button type="button" class="link small cb-link-act" onClick=${() => act.howto(it)}><${Icon} name="eye" size=${14} />Voir la fiche ${duMot(word)}</button>
      </div>`}
    <//>

    ${it.sourceText && html`<${Origin} text=${it.sourceText} />`}
  </div>`;
}
