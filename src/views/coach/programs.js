// @ts-check
/**
 * Programmes (onglet racine du coach) : importer un programme existant (action dominante), mes programmes,
 * bibliothèque intégrée. Recherche (nom, objectif, exercices) et filtres objectif / public / suivi dans l'app.
 * Sur ordinateur, la liste devient un tableau lisible (requête de conteneur sur la liste).
 */
import { html, useMemo, useState, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap, plural } from "../../lib/format.js";
import { fmtAgo } from "../../lib/dates.js";
import { APP_NAME } from "../../config.js";
import { Button, IconButton, Chip, Chips, Empty, PageHead, SearchInput, SectionHead, Badge, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import * as E from "../../engine/index.js";
import { TEMPLATES } from "../../domain/templates.js";
import { newProgram, programSummary, itemsOf, GOALS, LEVELS, AUDIENCES } from "../../domain/program.js";
import { getTemplate } from "../../domain/templates.js";
import { normText, exercisesNamed } from "../../domain/exercises.js";
import { goalIcon, goalLabel, levelLabel, levelFact, audienceLabel, programFacts, AvatarStack, memo, approxMin, followersByTemplate, followText, followShort, NO_FOLLOW, dot, nameOf } from "./programs-bits.js";
import { wordPlural } from "./shell.js";
import { useDrafts } from "./editor-drafts.js";
import { loadKept } from "./import-keep.js";

/** Espace insécable : « Remise en forme · Suivi Complet » ne se coupe qu'après le point médian (NC-10). */
const NB = "\u00a0";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */

/** Texte de recherche d'un programme : nom, objectif, public, suivi, séances et exercices. @param {Program} p */
function haystack(p) {
  const parts = [p.name, goalLabel(p.goal), levelLabel(p.level), levelFact(p.level), audienceLabel(p.audience)];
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
  const [audience, setAudience] = useState(/** @type {string|null} */ (null));
  const word = w.coach?.word;
  // Programmes modifiés sans être enregistrés (brouillon gardé, CP-35) : badge « Brouillon ».
  const drafts = useDrafts();
  // Relecture d'import pas encore enregistrée (rechargement, app fermée par iOS) : on peut la reprendre (CP-08).
  const [kept, setKept] = useState(/** @type {import("./import-keep.js").KeptReview|null} */ (null));
  useEffect(() => { let alive = true; loadKept().then(r => { if (alive) setKept(r); }); return () => { alive = false; }; }, []);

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
  // Public (niveau sportif) : seulement ceux que le coach a précisés sur ses programmes.
  const audiences = useMemo(() => AUDIENCES.filter(a => all.some(p => p.audience === a.id)), [all]);

  const words = normText(q).split(" ").filter(Boolean);
  // Les exercices que la recherche nomme, sigles compris (« DC », « HT », « SDT ») : un programme qui en contient un
  // correspond aussi (CP-21).
  const named = useMemo(() => exercisesNamed(q), [q]);
  const withNamed = useMemo(() => {
    const ids = new Set(named.map(e => e.id));
    /** @type {Set<string>} */
    const out = new Set();
    if (ids.size) for (const p of all) if ((p.sessions || []).some(s => itemsOf(s).some(it => !!it.exerciseId && ids.has(it.exerciseId)))) out.add(p.id);
    return out;
  }, [named, all]);
  /** @param {Program} p */
  const filters = p => (!goal || p.goal === goal) && (!level || p.level === level) && (!audience || p.audience === audience);
  /** @param {Program} p */
  const keep = p => filters(p) && (words.every(t => (index.get(p.id) || "").includes(t)) || withNamed.has(p.id));
  const shownMine = mine.filter(keep);
  const shownLib = TEMPLATES.filter(keep);
  const filtering = words.length > 0 || !!goal || !!level || !!audience;
  const nNamed = all.filter(p => filters(p) && withNamed.has(p.id)).length;

  // Venu de la fiche d'un élève (CP-32, `?pour=<id>`) : chaque programme s'ouvre prêt à lui être assigné.
  const pour = useMemo(() => {
    const id = nav.params.pour;
    return id ? (w.clients || []).find(c => !!c && c.id === id && (!c.status || c.status === "actif")) || null : null;
  }, [w.clients, nav.params.pour]);
  /** @param {Program} p */
  const open = p => {
    haptic("tap");
    nav.go(pour ? `${base}/assigner/${encodeURIComponent(p.id)}?eleve=${encodeURIComponent(pour.id)}` : `${base}/programme/${encodeURIComponent(p.id)}`);
  };

  const create = () => {
    const now = Date.now();
    const p = newProgram({ name: "Nouveau programme", source: { kind: "manuel" }, updatedAt: now });
    const token = store.update("Programme créé", x => E.updateProgram(x, { program: p }, now));
    if (!token) { toast("Impossible de créer le programme. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    nav.go(`${base}/programme/${encodeURIComponent(p.id)}?nouveau=1`);
  };
  const reset = () => { setQ(""); setGoal(null); setLevel(null); setAudience(null); };

  return html`<div class="scroll">
    <div class="page wide cb-programs">
      <${PageHead} title="Programmes"
        right=${html`<${IconButton} icon="plus" kind="accent" label="Créer un programme" onClick=${create} />`} />

      ${pour && html`<${Notice} tone="info" icon="user" title=${`Choisir un programme pour ${nameOf(pour)}`}
        action=${html`<${Button} kind="secondary" size="s" icon="arrow-left" onClick=${() => nav.go(`${base}/eleve/${encodeURIComponent(pour.id)}?tab=programme`, { replace: true })}>Retour à sa fiche<//>`}>
        ${dot(`Touche un programme : tu verras ses prochaines séances avant de l'assigner à ${nameOf(pour)}`)}
      <//>`}
      ${kept && html`<${Notice} tone="info" icon="file-text" title="Relecture en cours"
        action=${html`<${Button} kind="primary" size="s" icon="arrow-right" onClick=${() => { haptic("tap"); nav.go(`${base}/importer?reprendre=1`); }}>Reprendre la relecture<//>`}>
        <span class="wrap-any">${kept.review.fileName}</span> · ${fmtAgo(kept.at, Date.now())}. Tes corrections sont gardées.
      <//>`}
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
        <${SearchInput} value=${q} onInput=${setQ} placeholder="Nom, objectif ou exercice" label="Rechercher un programme" />
        <div class="cb-filter-rows">
          ${goals.length > 1 && html`<${Chips} label="Filtrer par objectif">
            ${goals.map(g => html`<${Chip} key=${g.id} icon=${goalIcon(g.id)} pressed=${goal === g.id}
              onClick=${() => setGoal(goal === g.id ? null : g.id)}>${g.label}<//>`)}
          <//>`}
          ${audiences.length > 0 && html`<${Chips} label="Filtrer par public">
            ${audiences.map(a => html`<${Chip} key=${a.id} icon="user" pressed=${audience === a.id}
              onClick=${() => setAudience(audience === a.id ? null : a.id)}>${a.label}<//>`)}
          <//>`}
          ${levels.length > 1 && html`<${Chips} label="Filtrer par suivi dans l'app">
            ${levels.map(l => html`<${Chip} key=${l.id} icon="smartphone" pressed=${level === l.id}
              onClick=${() => setLevel(level === l.id ? null : l.id)}>${levelFact(l.id)}<//>`)}
          <//>`}
        </div>
        ${nNamed > 0 && html`<p class="small sub cb-named" aria-live="polite">
          <${Icon} name="dumbbell" />
          <span>${plural(nNamed, "programme")} ${nNamed > 1 ? "contiennent" : "contient"} <span class="strong">${named[0].name}</span>${named.length > 1 ? " ou une variante" : ""}.</span>
        </p>`}
      </div>

      <section class="section" aria-labelledby="cb-mine">
        <${SectionHead} id="cb-mine" title=${html`Mes programmes <span class="muted tnum">${mine.length ? `(${mine.length})` : ""}</span>`} />
        ${!mine.length
          ? html`<div class="card cb-empty-card"><${Empty} icon="clipboard-list" title="Aucun programme à toi pour l'instant"
              text="Importe ton premier programme ou pars d'un modèle."
              action=${html`<${Button} kind="secondary" icon="plus" onClick=${create}>Créer un programme<//>`} /></div>`
          : !shownMine.length
            ? html`<p class="sub small cb-none">Aucun de tes programmes ne correspond.</p>`
            : html`<${ProgramTable} list=${shownMine} followers=${followers} word=${word} onOpen=${open} label="Mes programmes" draftOf=${drafts.has} pour=${pour ? nameOf(pour) : ""} />`}
      </section>

      <section class="section" aria-labelledby="cb-lib">
        <${SectionHead} id="cb-lib" title=${`Bibliothèque ${APP_NAME}`} />
        ${shownLib.length
          ? html`<${ProgramTable} list=${shownLib} followers=${followers} word=${word} onOpen=${open} lib=${true} label=${`Bibliothèque ${APP_NAME}`} pour=${pour ? nameOf(pour) : ""} />`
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
 * `pour` : prénom de l'élève à qui chaque programme sera assigné (CP-32), dit dans le nom accessible des rangées.
 * @param {{ list: Program[], followers: Map<string, import("./programs-bits.js").Follow>, word?: string, onOpen: (p: Program) => void, lib?: boolean, label: string, draftOf?: (id: string) => boolean, pour?: string }} props
 */
function ProgramTable({ list, followers, word, onOpen, lib, label, draftOf, pour }) {
  // La colonne dit « Utilisé par 2 élèves » ou « À venir pour 1 élève… » : son titre reste neutre (« Élèves »).
  const head = cap(wordPlural(word || "élève"));
  return html`<div class="cb-lib">
    <div class="list cb-table" role="list" aria-label=${label}>
      <div class="cb-thead" aria-hidden="true">
        <span>Programme</span><span>Planning</span><span>Durée</span><span>Suivi</span><span>${head}</span>
      </div>
      ${list.map(p => html`<${ProgramRow} key=${p.id} p=${p} follow=${followers.get(p.id) || NO_FOLLOW} word=${word} onOpen=${onOpen} lib=${!!lib} draft=${!!draftOf && draftOf(p.id)} pour=${pour} />`)}
    </div>
  </div>`;
}

/** @param {{ p: Program, follow: import("./programs-bits.js").Follow, word?: string, onOpen: (p: Program) => void, lib: boolean, draft?: boolean, pour?: string }} props */
const ProgramRow = memo(function ProgramRow({ p, follow, word, onOpen, lib, draft, pour }) {
  const f = programFacts(p);
  const summary = programSummary(p);
  // Suivi (programme en cours) et à venir (cycle suivant prévu, K7) : « Utilisé par 2 élèves · 1 à venir ».
  const who = followText(follow, word) || `Aucun ${word || "élève"}`;
  const anyone = follow.following.length + follow.upcoming.length > 0;
  const dur = f.minutes ? approxMin(f.minutes) : "—";
  // Suivi dans l'app (« Suivi Expert ») ≠ public visé (« Débutant ») : jamais un « Expert » tout seul sur téléphone (CP-12).
  const aud = audienceLabel(p.audience);
  const lvl = p.level === "tous" ? "" : levelFact(p.level);
  const aria = [p.name, draft ? "brouillon non enregistré" : "", lib ? `modèle ${APP_NAME}` : "", goalLabel(p.goal), aud, levelFact(p.level), summary, f.minutes ? `séance d'environ ${f.minutes} minutes` : "", who,
    pour ? `à assigner à ${pour}` : ""].filter(Boolean).join(", ");
  return html`<div role="listitem" class="cb-li">
    <button type="button" class="row cb-prow" onClick=${() => onOpen(p)} aria-label=${aria}>
      <span class="tile cb-prow-ico" aria-hidden="true"><${Icon} name=${goalIcon(p.goal)} /></span>
      <span class="cb-prow-name">
        <span class="title cb-prow-title wrap-any">${p.name}</span>
        <span class="subline clamp1 cb-prow-sub"><span class="cb-nw">${goalLabel(p.goal)}</span>${aud ? html`<span class="cb-only-wide"> · ${aud}</span>` : ""}${lvl ? html`<span class="cb-only-narrow">${NB}· <span class="cb-nw">${lvl}</span></span>` : ""}</span>
        ${draft && html`<span class="cb-draft-badge"><${Badge} tone="warn" icon="pencil">Brouillon<//></span>`}
      </span>
      <span class="cb-prow-plan subline">${summary}${f.minutes ? html`<span class="cb-only-narrow"> · ${dur}</span>` : ""}</span>
      <span class="cb-prow-dur tnum subline">${dur}</span>
      <span class="cb-prow-lvl">
        ${aud && html`<span class="cb-only-narrow"><${Badge}>${aud}<//></span>`}
        <span class="cb-only-wide"><${Badge}>${p.level === "tous" ? "Tout suivi" : levelLabel(p.level)}<//></span>
      </span>
      <span class=${`cb-prow-who subline${anyone ? "" : " muted"}`}>
        <${AvatarStack} people=${follow.following} later=${follow.upcoming} />
        <span class="clamp2">${anyone ? html`<span class="cb-only-narrow">${who}</span><span class="cb-only-wide">${followShort(follow, word)}</span>` : who}</span>
      </span>
      <${Icon} name="chevron-right" class="chev" />
    </button>
  </div>`;
});
