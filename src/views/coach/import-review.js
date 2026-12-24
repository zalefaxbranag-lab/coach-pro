// @ts-check
/**
 * Relecture d'un import, côte à côte : à gauche les lignes du document d'origine (numérotées), à droite le programme
 * structuré (mêmes composants que l'éditeur, tout est modifiable). Toucher un exercice surligne sa ligne d'origine ;
 * toucher une ligne montre ce qu'elle est devenue. Les lignes non comprises restent en texte, à leur place.
 * Téléphone : onglets « Programme » / « Original ».
 */
import { html, useMemo, useRef, useState, useEffect, useSeeded } from "../../lib/html.js";
import { Button, IconButton, AiBadge, Badge, Notice, TopBar, Field, Select, Segmented, Tabs, ToggleRow } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { Sheet } from "../../ui/sheet.js";
import { useConfirm } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";
import { scrollInto } from "../../lib/scroll.js";
import { plural, joinFr, cap } from "../../lib/format.js";
import { GOALS, firstNamesIn } from "../../domain/program.js";
import { getExercise, linkDoubt, EQUIPMENT } from "../../domain/exercises.js";
import { sourceIndex, countItems } from "./editor-model.js";
import { useWidth, TextField } from "./editor-fields.js";
import { Plan, ProgramHead, ProgramNotes, IssuesBox } from "./editor-plan.js";
import { MoreOptions } from "./editor-panels.js";
import { useWorkspace, useLocal } from "./editor-workspace.js";
import { useWord, quote, deNom, leMot, LEVEL_OPTS, AUDIENCE_OPTS, levelHelp, goalLabel, levelFact, audienceLabel } from "./programs-bits.js";
import { splitByWeek, splitWeeks, withLibraryNames, libraryRenames } from "./import-model.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {{ id: string, lines: string[], at: number[], sessionId: string|null, blockId: string|null }} Kept */
/**
 * `auto` : exercice relié par son nom à l'import, par id d'exercice du programme ; `checked` : liaisons « à vérifier »
 * que le coach a confirmées ; `info` : ce que le tri des notes a rangé (`sortImportNotes`) ; `weekly` : charges semaine
 * par semaine lues dans le document ; `split` : une séance par semaine a été créée ; `libNames` : choix du coach pour
 * les noms de la bibliothèque chez l'élève (absent : selon le suivi choisi).
 * @typedef {{ draft: Program, lines: string[], kept: Kept[], label: 'ia'|'exemple', fileName: string, edited?: boolean,
 *   auto?: Record<string, string>, checked?: string[], info?: import("./import-model.js").SortInfo,
 *   weekly?: import("./import-model.js").Weekly, split?: boolean, libNames?: boolean }} Review
 */

const WIDE = 860;

/**
 * D'où partent les charges du programme (N-10) : « de la semaine 1 », ou « de S5, la première semaine de ton
 * document » pour un document qui commence en S5. @param {import("./import-model.js").Weekly|undefined} weekly
 */
export function firstWeekWords(weekly) {
  const { first } = splitWeeks(weekly || { weeks: [], deload: [], items: {} });
  return first > 1 ? `de S${first}, la première semaine de ton document` : "de la semaine 1";
}
/** Des charges en « % du max » dans les semaines suivantes ? @param {import("./import-model.js").Weekly} weekly */
export const percentWeeks = weekly => Object.values(weekly.items || {}).some(m => Object.values(m).some(l => typeof l.pct === "number"));
/**
 * Semaines créées par « Une séance par semaine » : « de la semaine 1 à la semaine 4 », suivi des semaines du document
 * quand elles diffèrent (« (S5 à S8 de ton document) »). @param {import("./import-model.js").Weekly} weekly
 */
export function splitRange(weekly) {
  const { first, last, count } = splitWeeks(weekly);
  return `de la semaine 1 à la semaine ${count}${first > 1 ? ` (S${first} à S${last} de ton document)` : ""}`;
}
/**
 * Semaines allégées, numérotées comme les séances créées : « (semaine 4 allégée) » pour un « S8 (décharge) » d'un
 * document qui commence en S5. @param {import("./import-model.js").Weekly} weekly
 */
export function lightWeeks(weekly) {
  const { first, count } = splitWeeks(weekly);
  const ws = weekly.deload.map(d => d - first + 1).filter(w => w >= 1 && w <= count);
  return ws.length ? ` (semaine${ws.length > 1 ? "s" : ""} ${joinFr(ws.map(String))} allégée${ws.length > 1 ? "s" : ""})` : "";
}

/** « ligne 4 », « lignes 4 à 6 » du document. @param {number[]} at */
function lineLabel(at) {
  if (!at.length) return "";
  const a = Math.min(...at) + 1, b = Math.max(...at) + 1;
  return a === b ? `ligne ${a}` : `lignes ${a} ${b - a > 1 ? "à" : "et"} ${b}`;
}

/**
 * `banner` : bandeau de la lecture qui continue pendant que le coach regarde l'exemple ; `sent` : où en est l'envoi du
 * vrai document (« reading » en cours, « done » lu ou interrompu, absent : rien n'est parti).
 * `onMeta` : ce que le coach a décidé en relisant, gardé avec la relecture (liaisons confirmées, une séance par semaine,
 * noms de la bibliothèque). `firstNames` : prénoms de ses élèves (alerte si le nom du programme en contient un).
 * @param {{ review: Review, onChange: (draft: Program) => void, onSave: (program: Program) => void, onRestart: () => void, back: () => void,
 *   banner?: any, sent?: 'reading'|'done'|null, onMeta?: (patch: Partial<Review>) => void, firstNames?: string[] }} props
 */
export function ReviewStep({ review, onChange, onSave, onRestart, back, banner, sent, onMeta, firstNames = [] }) {
  const confirm = useConfirm();
  const { word } = useWord();
  const rootRef = useRef(/** @type {HTMLElement|null} */ (null));
  const width = useWidth(rootRef);
  const wide = width >= WIDE;
  const [draft, local] = useLocal(review.draft);
  const draftApi = useMemo(() => ({
    get: () => local.get(),
    set: (/** @type {Program} */ p) => local.set(p),
    edit: (/** @type {(p: Program) => Program} */ fn) => { const cur = local.get(); const n = fn(cur); if (n && n !== cur) local.set(n); return n; },
  }), []);
  useEffect(() => { if (draft !== review.draft) onChange(draft); }, [draft]);

  const lines = review.lines;
  const idx = useMemo(() => sourceIndex(draft, lines), [draft, lines]);
  /** Ligne → id du bloc où elle est gardée telle quelle (ou « notes:… »). */
  const keptAt = useMemo(() => {
    /** @type {Map<number, string>} */
    const m = new Map();
    for (const k of review.kept) for (const a of k.at) if (a >= 0) m.set(a, k.id);
    return m;
  }, [review.kept]);
  const keptIds = useMemo(() => new Set(review.kept.map(k => k.id)), [review.kept]);
  const marks = useMemo(() => {
    /** @type {Map<string, string>} */
    const m = new Map();
    for (const [id, at] of idx.byNode) if (id !== draft.id) m.set(id, keptIds.has(id) ? `gardé tel quel, ${lineLabel(at)}` : lineLabel(at));
    for (const id of keptIds) if (!m.has(id) && !id.startsWith("notes:")) m.set(id, "gardé tel quel");
    return m;
  }, [idx, keptIds, draft.id]);

  // Liaisons devinées à l'import (« Step up bas » → Montée sur banc) : pastille « à vérifier » jusqu'à ce que le coach
  // confirme, change l'exercice ou reprenne le nom de la bibliothèque (CP-04, CP-19).
  const [checked, setChecked] = useState(() => new Set(review.checked || []));
  const doubts = useMemo(() => {
    /** @type {Map<string, string>} */
    const m = new Map();
    const auto = review.auto || {};
    for (const s of draft.sessions) for (const b of s.blocks) for (const it of b.items) {
      if (!it.exerciseId || auto[it.id] !== it.exerciseId || checked.has(it.id)) continue;
      const d = linkDoubt(it.name, it.exerciseId);
      if (d) m.set(it.id, doubtText(it.name, it.exerciseId, d.gear));
    }
    return m;
  }, [draft, checked, review.auto]);
  /** « C'est le bon » : vaut pour cet exercice partout où le même nom est relié au même exercice. @param {string} id */
  const confirmLink = id => {
    haptic("tick");
    const it = findItem(draft, id);
    setChecked(c => {
      const n = new Set(c).add(id);
      if (it) for (const s of draft.sessions) for (const b of s.blocks) for (const x of b.items) if (x.name === it.name && x.exerciseId === it.exerciseId) n.add(x.id);
      if (onMeta) onMeta({ checked: [...n] });
      return n;
    });
  };

  // Charges semaine par semaine (CP-07) : une séance par semaine, à la demande ; « Revenir » tant que la relecture est ouverte.
  const [split, setSplit] = useState(!!review.split);
  const beforeSplit = useRef(/** @type {Program|null} */ (null));
  const weekly = review.weekly;
  const canSplit = !!weekly && !split && splitByWeek(draft, weekly) !== draft;
  const doSplit = async () => {
    if (!weekly) return;
    const next = splitByWeek(draft, weekly);
    if (next === draft) return;
    const ok = await confirm({
      title: "Une séance par semaine ?",
      text: `Tes ${plural(draft.sessions.length, "séance")} deviennent ${next.sessions.length} : ${splitRange(weekly)}, chacune avec les charges de ton document. Une modification se fera ensuite semaine par semaine.`,
      confirmLabel: "Créer les séances", cancelLabel: "Annuler",
    });
    if (!ok) return;
    haptic("success");
    beforeSplit.current = draft;
    draftApi.set(next);
    setSplit(true);
    if (onMeta) onMeta({ split: true });
  };
  const undoSplit = () => {
    const prev = beforeSplit.current;
    if (!prev) return;
    haptic("tick");
    beforeSplit.current = null;
    draftApi.set(prev);
    setSplit(false);
    if (onMeta) onMeta({ split: false });
  };

  const [focus, setFocus] = useState(/** @type {{ lines: number[], ids: string[] }|null} */ (null));
  const hl = useMemo(() => (focus ? new Set(focus.ids) : null), [focus]);
  const ws = useWorkspace({ program: draft, draft: draftApi, wide: false, marks, hl, rootRef, doubts, onConfirm: confirmLink });
  /** Les liaisons à vérifier passent en tête des points à vérifier. */
  const issues = useMemo(() => [
    ...[...doubts.keys()].map(id => {
      const it = findItem(draft, id);
      return { id: `doubt:${id}`, level: /** @type {'warn'} */ ("warn"), itemId: id, text: `${it ? quote(it.name) : "Un exercice"} : relié à ${getExercise(it?.exerciseId)?.name || "un exercice"}, à vérifier.` };
    }),
    ...ws.issues,
  ], [doubts, ws.issues, draft]);
  const [tab, setTab] = useState(/** @type {'structure'|'original'} */ ("structure"));
  const [saveOpen, setSaveOpen] = useState(false);

  // Un élément choisi dans la structure → ses lignes d'origine.
  const selId = ws.sel && ws.sel.kind !== "program" ? ws.sel.id : "";
  useEffect(() => { if (selId) setFocus({ lines: idx.byNode.get(selId) || [], ids: [selId] }); }, [selId]);

  /** Les notes, sous les séances : celles que lira l'élève, ou les tiennes. @param {'notes'|'mine'} which */
  const showNotes = which => {
    if (!wide) setTab("structure");
    setTimeout(() => scrollInto(document.getElementById(`cb-${which}-${draft.id}`), "center"), 30);
  };
  /** Une ligne touchée → ce qu'elle est devenue. @param {number} k */
  const onLine = k => {
    haptic("tick");
    const kept = keptAt.get(k);
    const ids = kept && !kept.startsWith("notes:") ? [kept] : (idx.byLine.get(k) || []).filter(id => id !== draft.id);
    setFocus({ lines: [k], ids });
    if (kept && kept.startsWith("notes:") || (!ids.length && (idx.byLine.get(k) || []).includes(draft.id))) {
      const said = lines[k].trim(), own = !!said && (draft.coachNotes || "").includes(said);
      if (own || (said && (draft.notes || "").includes(said))) showNotes(own ? "mine" : "notes"); else ws.act.select("program", draft.id);
      return;
    }
    if (!ids.length) return;
    if (!wide) setTab("structure");
    const target = ids[ids.length - 1];
    setTimeout(() => ws.act.show(target), 30);
  };

  // Ce qui reste à vérifier et ce qui est resté en texte se lisent plus bas, chacun à sa place.
  const nKept = review.kept.reduce((n, k) => n + k.lines.length, 0);
  const c = countItems(draft), free = c.items - c.linked;
  const stats = `${plural(draft.sessions.length, "séance")}, ${plural(c.items, "exercice")}${free > 0 ? `, dont ${free} hors bibliothèque` : ""}`;

  const leave = async () => {
    const ok = await confirm({ title: "Abandonner cet import ?", text: "Le programme lu n'est pas encore enregistré.", confirmLabel: "Abandonner", cancelLabel: "Rester", danger: true });
    if (ok) back();
  };
  const restart = async () => {
    const ok = await confirm({ title: "Recommencer avec un autre document ?", text: "Ce programme lu sera oublié.", confirmLabel: "Recommencer", cancelLabel: "Rester", danger: true });
    if (ok) onRestart();
  };

  const privateText = useMemo(() => privateNote(review.info, word), [review.info, word]);
  const head = html`<div class="cb-rv-head">
    ${banner || null}
    <div class="hstack wrap" style="--gap:8px">
      ${review.label === "exemple" ? html`<${Badge} tone="info" icon="sparkles">Exemple<//>` : html`<${AiBadge} label="Rédigé par l'IA, à relire" />`}
      <span class="small sub">${stats}</span>
    </div>
    ${review.label === "exemple"
      ? html`<${Notice} tone="info" icon="info">Programme d'exemple : il montre ce que ton copilote fait d'un document.${sent === "reading" ? " Ton document est lu pendant ce temps." : sent ? "" : " Rien n'a été envoyé."}<//>`
      : nKept > 0 && html`<${Notice} tone="ai" icon="sparkles">${nKept > 1 ? `${nKept} lignes n'ont pas été comprises : elles restent en texte, à leur place.` : "1 ligne n'a pas été comprise : elle reste en texte, à sa place."} Rien n'est inventé.<//>`}
    ${privateText && html`<${Notice} tone="neutral" icon="lock" title="Pour toi seulement"
      action=${html`<${Button} kind="secondary" size="s" onClick=${() => { haptic("tap"); showNotes("mine"); }}>Voir mes notes<//>`}>${privateText}<//>`}
    ${canSplit && weekly && html`<${Notice} tone="warn" icon="calendar" title=${`Charges différentes chaque semaine (${joinFr(weekly.weeks.map(x => `S${x}`))})`}
      action=${html`<${Button} kind="secondary" size="s" icon="layers" onClick=${doSplit}>Une séance par semaine<//>`}>
      ${`${percentWeeks(weekly) ? `Sans ça, les pourcentages ${firstWeekWords(weekly)} valent pour tout le programme.` : `L'app part des charges ${firstWeekWords(weekly)}, puis les ajuste d'après les séances.`} La suite de ton document est gardée dans tes notes privées.`}
    <//>`}
    ${split && html`<${Notice} tone="ok" icon="check" title="Une séance par semaine"
      action=${beforeSplit.current ? html`<${Button} kind="ghost" size="s" icon="undo-2" onClick=${undoSplit}>Revenir<//>` : null}>
      ${`${plural(draft.sessions.length, "séance")}, chacune avec les charges de sa semaine${weekly ? lightWeeks(weekly) : ""}.`}
    <//>`}
  </div>`;

  const original = html`<${OriginalPane} lines=${lines} focusLines=${focus ? focus.lines : NO_LINES} keptAt=${keptAt}
    linked=${idx.byLine} onLine=${onLine} visible=${wide || tab === "original"} title=${review.fileName} />`;
  const structure = html`<div class="cb-rv-struct" onKeyDown=${ws.onPlanKey}>
    <${ProgramHead} p=${draft} act=${ws.act} selected=${false} />
    <${IssuesBox} issues=${issues} act=${ws.act} />
    <${Plan} ...${ws.planProps} />
    <${ProgramNotes} p=${draft} full=${true} />
  </div>`;

  return html`
    <div class=${`scroll cb-rv${wide ? " is-wide" : ""}`} ref=${rootRef}>
      <${TopBar} title="Relecture" onBack=${leave}
        right=${!wide && html`<${IconButton} icon="rotate-ccw" label="Recommencer avec un autre document" onClick=${restart} />`} />
      ${wide
        ? html`<div class="cb-rv-top">${head}</div>
          <div class="cb-rv-cols">
            <section class="cb-rv-col cb-rv-orig" aria-label="Document d'origine">${original}</section>
            <section class="cb-rv-col" aria-label="Programme structuré"><div class="cb-rv-col-in">${structure}</div></section>
          </div>`
        : html`<div class="page cb-rv-page">
            ${head}
            <div class="cb-rv-tabs">
              <${Tabs} label="Vue" active=${tab} onSelect=${(/** @type {any} */ t) => setTab(t)}
                tabs=${[{ id: "structure", label: "Programme" }, { id: "original", label: "Original" }]} />
            </div>
            ${tab === "structure" ? structure : original}
          </div>`}
      <div class="cb-bar">
        <div class="cb-bar-in">
          ${wide && html`<${Button} kind="ghost" icon="rotate-ccw" onClick=${restart}>Recommencer<//>`}
          <${Button} kind="primary" icon="check" onClick=${() => setSaveOpen(true)}>Enregistrer ce programme<//>
        </div>
      </div>
    </div>
    ${ws.sheets}
    <${SaveSheet} open=${saveOpen} onClose=${() => setSaveOpen(false)} draft=${draft} firstNames=${firstNames} libNames=${review.libNames}
      onLibNames=${(/** @type {boolean} */ v) => { if (onMeta) onMeta({ libNames: v }); }}
      onSave=${(/** @type {Program} */ p) => { setSaveOpen(false); onSave(p); }} />`;
}
/** @type {number[]} */
const NO_LINES = [];

/**
 * Ce que le rangement des notes a mis à l'abri de l'élève (CP-05, CP-06) : remarques rangées dans les notes privées,
 * prénoms retirés du nom du programme ou gardés dans les notes privées. Vide s'il n'y a rien à dire.
 * @param {import("./import-model.js").SortInfo|undefined} info @param {string|undefined} word
 */
export function privateNote(info, word) {
  if (!info) return "";
  const inTitle = info.title ? info.names.filter(n => firstNamesIn(info.title || "", [n]).length > 0) : [];
  const rest = info.names.filter(n => !inTitle.includes(n));
  return [
    info.moved > 0 ? `${info.moved > 1 ? `${info.moved} remarques de ton document sont rangées` : "1 remarque de ton document est rangée"} dans tes notes privées (doutes, ratures, suite des charges…) : ${leMot(word)} ne ${info.moved > 1 ? "les" : "la"} voit pas.` : "",
    inTitle.length ? `${inTitle.length > 1 ? `Les prénoms ${joinFr(inTitle)} ne sont plus` : `Le prénom ${inTitle[0]} n'est plus`} dans le nom du programme.` : "",
    rest.length ? `${rest.length > 1 ? `Les prénoms ${joinFr(rest)} restent` : `Le prénom ${rest[0]} reste`} dans tes notes privées.` : "",
  ].filter(Boolean).join(" ");
}

/** @param {Program} p @param {string} id */
function findItem(p, id) {
  for (const s of p.sessions) for (const b of s.blocks) for (const it of b.items) if (it.id === id) return it;
  return null;
}

/**
 * Pourquoi vérifier une liaison faite à l'import.
 * @param {string} name  le nom écrit par le coach @param {string} exerciseId @param {string[]} gear  matériel nommé que l'exercice n'utilise pas
 */
export function doubtText(name, exerciseId, gear) {
  const ex = getExercise(exerciseId);
  const label = (/** @type {string} */ q) => (EQUIPMENT.find(x => x.id === q) || { label: q }).label.toLowerCase();
  if (ex && gear.length) {
    const uses = ex.equipment.map(label).join(", ") || "sans matériel";
    return `Ton texte dit ${quote(name)} (${gear.map(label).join(", ")}), mais ${ex.name} se fait avec : ${uses}. Vérifie l'exercice.`;
  }
  return `Relié d'après ton texte ${quote(name)} : vérifie que c'est bien cet exercice.`;
}

/**
 * Lignes du document d'origine.
 * @param {{ lines: string[], focusLines: number[], keptAt: Map<number, string>, linked: Map<number, string[]>, onLine: (k: number) => void, visible: boolean, title: string }} props
 */
function OriginalPane({ lines, focusLines, keptAt, linked, onLine, visible, title }) {
  const listRef = useRef(/** @type {HTMLOListElement|null} */ (null));
  const first = focusLines.length ? Math.min(...focusLines) : -1;
  useEffect(() => {
    if (!visible || first < 0) return;
    scrollInto(listRef.current?.querySelector(`[data-line="${first}"]`), "center");
  }, [first, visible]);
  const on = new Set(focusLines);
  return html`<div class="cb-src-wrap">
    <div class="cb-src-head">
      <${Icon} name="file-text" />
      <span class="clamp1 strong small">${title || "Document"}</span>
      <span class="xs muted tnum none">${plural(lines.length, "ligne")}</span>
    </div>
    ${lines.length
      ? html`<ol class="cb-src" ref=${listRef}>
          ${lines.map((l, k) => {
            const kept = keptAt.has(k);
            const has = kept || linked.has(k);
            const cls = `cb-src-line${on.has(k) ? " is-hl" : ""}${kept ? " is-kept" : has ? " is-linked" : ""}`;
            const body = html`<span class="cb-src-n tnum" aria-hidden="true">${k + 1}</span>
              <span class="cb-src-t wrap-any">${l}</span>
              ${kept && html`<span class="cb-src-tag">gardé tel quel</span>`}`;
            return html`<li key=${k} data-line=${k}>
              ${has
                ? html`<button type="button" class=${cls} aria-current=${on.has(k) ? "true" : undefined} aria-label=${`Ligne ${k + 1} : ${l}`} onClick=${() => onLine(k)}>${body}</button>`
                : html`<div class=${cls}>${body}</div>`}
            </li>`;
          })}
        </ol>`
      : html`<p class="sub small cb-src-none">Le texte d'origine n'est pas disponible pour ce document.</p>`}
  </div>`;
}

/**
 * Dernière vérification avant d'enregistrer : nom (que tes élèves voient, alerte s'il contient le prénom d'un de tes
 * élèves, CP-17), objectif, suivi dans l'app et public (CP-12), noms de la bibliothèque chez l'élève (CP-05 : activé
 * par défaut, sauf en suivi Expert, tant que le coach ne l'a pas changé).
 * @param {{ open: boolean, onClose: () => void, draft: Program, onSave: (p: Program) => void, firstNames: string[],
 *   libNames?: boolean, onLibNames: (v: boolean) => void }} props
 */
function SaveSheet({ open, onClose, draft, onSave, firstNames, libNames, onLibNames }) {
  const { word, words } = useWord();
  const [name, setName] = useSeeded(open, () => draft.name);
  const [goal, setGoal] = useSeeded(open, () => draft.goal);
  const [level, setLevel] = useSeeded(open, () => draft.level);
  const [audience, setAudience] = useSeeded(open, () => draft.audience || "");
  const [lib, setLib] = useSeeded(open, () => (typeof libNames === "boolean" ? libNames : null));
  // Activé d'office pour le suivi Essentiel (CP-05) ; ailleurs, au choix du coach.
  const libOn = lib === null ? level === "essentiel" : lib;
  const renames = useMemo(() => (open ? libraryRenames(draft) : []), [open, draft]);
  const named = firstNamesIn(name, firstNames);
  const submit = () => {
    const p = /** @type {Program} */ ({ ...draft, name: name.trim() || "Programme importé", goal, level, audience: audience || undefined });
    if (!p.audience) delete p.audience;
    onSave(libOn && renames.length ? withLibraryNames(p) : p);
  };
  const example = renames.slice(0, 2).map(r => `${quote(r.from)} → ${r.to}`).join(" ; ");
  return html`<${Sheet} open=${open} onClose=${onClose} title="Enregistrer ce programme"
    footer=${html`<${Button} kind="secondary" onClick=${onClose}>Retour<//><${Button} kind="primary" icon="check" onClick=${submit}>Enregistrer<//>`}>
    <div class="stack cb-sv" style="--gap:16px">
      <${Field} label="Nom du programme" hint=${`Tes ${words} voient ce nom.`}
        error=${named.length ? `Ce nom contient le prénom ${deNom(joinFr(named))} : tes autres ${words} le verraient.` : null}>
        <${TextField} value=${name} label="Nom du programme" maxLength=${120} onChange=${setName} onEnter=${submit} />
      <//>
      <${MoreOptions} id="import" says=${[goalLabel(goal), level === "tous" ? "" : levelFact(level), audienceLabel(audience || undefined), renames.length && libOn ? "noms de la bibliothèque" : ""].filter(Boolean).join(", ")}>
      <${Field} label="Objectif">
        <${Select} value=${goal} label="Objectif" options=${GOALS.map(g => ({ value: g.id, label: g.label }))} onChange=${setGoal} />
      <//>
      <div class="field" role="group" aria-labelledby="cb-sv-level">
        <span class="label" id="cb-sv-level">Suivi dans l'app</span>
        <${Segmented} value=${level} options=${LEVEL_OPTS} label="Suivi dans l'app" onChange=${setLevel} />
        <span class="hint">${levelHelp(level, word)}</span>
      </div>
      <${Field} label="Public" hint="Le niveau sportif visé.">
        <${Select} value=${audience} label="Public" options=${AUDIENCE_OPTS} onChange=${setAudience} />
      <//>
      ${renames.length > 0 && html`<${ToggleRow} title="Noms de la bibliothèque" checked=${libOn}
        sub=${libOn ? `${cap(leMot(word))} lit le nom de la bibliothèque : ${example}.` : `${cap(leMot(word))} lit tes noms tels quels (${quote(renames[0].from)}).`}
        onChange=${(/** @type {boolean} */ v) => { setLib(v); onLibNames(v); }} />`}
      <//>
    </div>
  <//>`;
}
