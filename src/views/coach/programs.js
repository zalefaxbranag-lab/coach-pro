// @ts-check
/**
 * Programmes (onglet racine du coach) : importer un programme existant (action dominante), mes programmes,
 * bibliothèque intégrée. Recherche (nom, objectif, exercices) et filtres objectif / niveau.
 * Sur ordinateur, la liste devient un tableau lisible (requête de conteneur sur la liste).
 */
import { html, useMemo, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { APP_NAME } from "../../config.js";
import { Button, IconButton, Chip, Chips, Empty, PageHead, SearchInput, SectionHead, Badge } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import * as E from "../../engine/index.js";
import { TEMPLATES } from "../../domain/templates.js";
import { newProgram, programSummary, itemsOf, GOALS, LEVELS } from "../../domain/program.js";
import { getTemplate } from "../../domain/templates.js";
import { normText } from "../../domain/exercises.js";
import { goalIcon, goalLabel, levelLabel, programFacts, AvatarStack, studentsLabel, memo, approxMin } from "./programs-bits.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */

/**
 * Élèves (non terminés) qui suivent une copie de chaque modèle.
 * @param {World} w @returns {Map<string, Client[]>}
 */
function followersByTemplate(w) {
  /** @type {Map<string, Client[]>} */
  const out = new Map();
  for (const c of w.clients || []) {
    if (!c || c.status === "termine") continue;
    const p = E.programFor(w, c.id);
    if (!p || !p.templateId) continue;
    const list = out.get(p.templateId) || [];
    list.push(c);
    out.set(p.templateId, list);
  }
  return out;
}

/** Texte de recherche d'un programme : nom, objectif, niveau, séances et exercices. @param {Program} p */
function haystack(p) {
  const parts = [p.name, goalLabel(p.goal), levelLabel(p.level)];
  for (const s of p.sessions || []) {
    parts.push(s.name, s.focus || "");
    for (const it of itemsOf(s)) parts.push(it.name);
  }
  return ` ${normText(parts.join(" "))} `;
}

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function ProgramsView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [goal, setGoal] = useState(/** @type {string|null} */ (null));
  const [level, setLevel] = useState(/** @type {string|null} */ (null));
  const word = w.coach?.word;

  const mine = useMemo(() => (w.programs || [])
    .filter(p => p && !p.clientId && !getTemplate(p.id))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)), [w.programs]);
  const followers = useMemo(() => followersByTemplate(w), [w]);
  const index = useMemo(() => {
    /** @type {Map<string, string>} */
    const m = new Map();
    for (const p of [...mine, ...TEMPLATES]) m.set(p.id, haystack(p));
    return m;
  }, [mine]);

  const all = useMemo(() => [...mine, ...TEMPLATES], [mine]);
  const goals = useMemo(() => GOALS.filter(g => all.some(p => p.goal === g.id)), [all]);
  const levels = useMemo(() => LEVELS.filter(l => all.some(p => p.level === l.id)), [all]);

  const words = normText(q).split(" ").filter(Boolean);
  /** @param {Program} p */
  const keep = p => (!goal || p.goal === goal) && (!level || p.level === level)
    && words.every(t => (index.get(p.id) || "").includes(t));
  const shownMine = mine.filter(keep);
  const shownLib = TEMPLATES.filter(keep);
  const filtering = words.length > 0 || !!goal || !!level;

  /** @param {Program} p */
  const open = p => { haptic("tap"); nav.go(`${base}/programme/${encodeURIComponent(p.id)}`); };

  const create = () => {
    const now = Date.now();
    const p = newProgram({ name: "Nouveau programme", source: { kind: "manuel" }, updatedAt: now });
    const token = store.update("Programme créé", x => E.updateProgram(x, { program: p }, now));
    if (!token) { toast("Impossible de créer le programme. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    nav.go(`${base}/programme/${encodeURIComponent(p.id)}?nouveau=1`);
  };
  const reset = () => { setQ(""); setGoal(null); setLevel(null); };

  return html`<div class="scroll">
    <div class="page wide cb-programs">
      <${PageHead} title="Programmes"
        right=${html`<${IconButton} icon="plus" kind="accent" label="Créer un programme" onClick=${create} />`} />

      <section class="card cb-hero" aria-labelledby="cb-hero-t">
        <span class="cb-hero-ico" aria-hidden="true"><${Icon} name="file-up" /></span>
        <div class="cb-hero-text">
          <h2 class="h2" id="cb-hero-t">Apporte ton programme</h2>
          <p class="sub">PDF, photo ou texte collé : ton copilote le met en forme, tu relis, c'est prêt.</p>
        </div>
        <div class="cb-hero-go">
          <${Button} kind="primary" icon="file-up" onClick=${() => { haptic("tap"); nav.go(`${base}/importer`); }}>Importer<//>
        </div>
      </section>

      <div class="cb-filters">
        <${SearchInput} value=${q} onInput=${setQ} placeholder="Programme, objectif ou exercice" label="Rechercher un programme" />
        <div class="cb-filter-rows">
          ${goals.length > 1 && html`<${Chips} label="Filtrer par objectif">
            ${goals.map(g => html`<${Chip} key=${g.id} icon=${goalIcon(g.id)} pressed=${goal === g.id}
              onClick=${() => setGoal(goal === g.id ? null : g.id)}>${g.label}<//>`)}
          <//>`}
          ${levels.length > 1 && html`<${Chips} label="Filtrer par niveau">
            ${levels.map(l => html`<${Chip} key=${l.id} pressed=${level === l.id}
              onClick=${() => setLevel(level === l.id ? null : l.id)}>${l.label}<//>`)}
          <//>`}
        </div>
      </div>

      <section class="section" aria-labelledby="cb-mine">
        <${SectionHead} id="cb-mine" title=${html`Mes programmes <span class="muted tnum">${mine.length ? `(${mine.length})` : ""}</span>`} />
        ${!mine.length
          ? html`<div class="card cb-empty-card"><${Empty} icon="clipboard-list" title="Aucun programme à toi pour l'instant"
              text="Importe ton premier programme ou pars d'un modèle."
              action=${html`<${Button} kind="secondary" icon="plus" onClick=${create}>Créer un programme<//>`} /></div>`
          : !shownMine.length
            ? html`<p class="sub small cb-none">Aucun de tes programmes ne correspond.</p>`
            : html`<${ProgramTable} list=${shownMine} followers=${followers} word=${word} onOpen=${open} label="Mes programmes" />`}
      </section>

      <section class="section" aria-labelledby="cb-lib">
        <${SectionHead} id="cb-lib" title=${`Bibliothèque ${APP_NAME}`} />
        ${shownLib.length
          ? html`<${ProgramTable} list=${shownLib} followers=${followers} word=${word} onOpen=${open} lib=${true} label=${`Bibliothèque ${APP_NAME}`} />`
          : html`<p class="sub small cb-none">Aucun modèle de la bibliothèque ne correspond.</p>`}
      </section>

      ${filtering && !shownMine.length && !shownLib.length && html`<div class="mt16">
        <${Empty} icon="search" title="Rien ne correspond" text="Essaie un autre mot, ou retire les filtres."
          action=${html`<${Button} kind="secondary" onClick=${reset}>Tout afficher<//>`} />
      </div>`}
    </div>
  </div>`;
}

/**
 * Liste des programmes ; tableau sur grand écran.
 * @param {{ list: Program[], followers: Map<string, Client[]>, word?: string, onOpen: (p: Program) => void, lib?: boolean, label: string }} props
 */
function ProgramTable({ list, followers, word, onOpen, lib, label }) {
  return html`<div class="cb-lib">
    <div class="list cb-table" role="list" aria-label=${label}>
      <div class="cb-thead" aria-hidden="true">
        <span>Programme</span><span>Planning</span><span>Durée</span><span>Niveau</span><span>Suivi par</span>
      </div>
      ${list.map(p => html`<${ProgramRow} key=${p.id} p=${p} people=${followers.get(p.id) || NONE} word=${word} onOpen=${onOpen} lib=${!!lib} />`)}
    </div>
  </div>`;
}
/** @type {Client[]} */
const NONE = [];

/** @param {{ p: Program, people: Client[], word?: string, onOpen: (p: Program) => void, lib: boolean }} props */
const ProgramRow = memo(function ProgramRow({ p, people, word, onOpen, lib }) {
  const f = programFacts(p);
  const summary = programSummary(p);
  const who = people.length ? `Suivi par ${studentsLabel(people.length, word)}` : `Aucun ${word || "élève"}`;
  const dur = f.minutes ? approxMin(f.minutes) : "—";
  const aria = [p.name, lib ? `modèle ${APP_NAME}` : "", goalLabel(p.goal), levelLabel(p.level), summary, f.minutes ? `séance d'environ ${f.minutes} minutes` : "", who].filter(Boolean).join(", ");
  return html`<div role="listitem" class="cb-li">
    <button type="button" class="row cb-prow" onClick=${() => onOpen(p)} aria-label=${aria}>
      <span class="tile cb-prow-ico" aria-hidden="true"><${Icon} name=${goalIcon(p.goal)} /></span>
      <span class="cb-prow-name">
        <span class="title cb-prow-title wrap-any">${p.name}</span>
        <span class="subline clamp1">${goalLabel(p.goal)}</span>
      </span>
      <span class="cb-prow-plan subline">${summary}${f.minutes ? html`<span class="cb-only-narrow"> · ${dur}</span>` : ""}</span>
      <span class="cb-prow-dur tnum subline">${dur}</span>
      <span class="cb-prow-lvl"><${Badge}>${levelLabel(p.level)}<//></span>
      <span class=${`cb-prow-who subline${people.length ? "" : " muted"}`}>
        <${AvatarStack} people=${people} />
        <span class="clamp1">${who}</span>
      </span>
      <${Icon} name="chevron-right" class="chev" />
    </button>
  </div>`;
});
