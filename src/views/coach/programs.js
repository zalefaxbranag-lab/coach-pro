// @ts-check
/**
 * Programmes (onglet racine du coach) : « Qu'est-ce que je donne à mes élèves ? ». Ceux que mes élèves suivent d'abord, les miens
 * comme les modèles prêts, puis le reste des miens, une phrase chacun ; « Ajouter » propose trois chemins (importer le mien, partir
 * d'un modèle, partir de zéro), les mêmes, en grand, tant que personne n'a de programme. Les modèles prêts à l'emploi ont leur page (`/programmes/modeles`), avec
 * la recherche et les filtres. Sur ordinateur, la liste devient un tableau lisible (requête de conteneur).
 */
import { html, useMemo, useState, useEffect } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { cap, plural } from "../../lib/format.js";
import { fmtAgo } from "../../lib/dates.js";
import { APP_NAME } from "../../config.js";
import { Button, IconButton, Chip, Chips, Empty, List, PageHead, Row, SearchInput, SectionHead, Badge, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { BodyMap } from "../../ui/body-map.js";
import { Sheet } from "../../ui/sheet.js";
import { useToast } from "../../ui/screen.js";
import * as E from "../../engine/index.js";
import { TEMPLATES, getTemplate } from "../../domain/templates.js";
import { newProgram, programSummary, itemsOf, GOALS, LEVELS, AUDIENCES } from "../../domain/program.js";
import { normText, exercisesNamed } from "../../domain/exercises.js";
import { goalIcon, goalLabel, levelLabel, levelFact, audienceLabel, programFacts, programLine, perWeek, AvatarStack, memo, approxMin, followersByTemplate, followText, followShort, NO_FOLLOW, nameOf, Way } from "./programs-bits.js";
import { wordPlural } from "./shell.js";
import { useDrafts } from "./editor-drafts.js";
import { loadKept } from "./import-keep.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */

/** Recherche dans la liste : à partir de ce nombre. En dessous, tout se voit d'un coup d'œil. */
const SEARCH_FROM = 10;

/** Texte de recherche d'un programme : nom, objectif, public, suivi, séances et exercices. @param {Program} p */
function haystack(p) {
  const parts = [p.name, goalLabel(p.goal), levelLabel(p.level), levelFact(p.level), audienceLabel(p.audience)];
  for (const s of p.sessions || []) {
    parts.push(s.name, s.focus || "");
    for (const it of itemsOf(s)) parts.push(it.name);
  }
  return ` ${normText(parts.join(" "))} `;
}

/** @param {{ base: string, page?: string, mode?: 'demo'|'solo' }} props */
export function ProgramsView({ base, page }) {
  const w = useWorld();
  const nav = useNav();
  const mine = useMemo(() => (w.programs || [])
    .filter(p => p && !p.clientId && !getTemplate(p.id))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)), [w.programs]);
  const followers = useMemo(() => followersByTemplate(w), [w]);
  // Donnés à quelqu'un, en cours ou à venir : les plus suivis d'abord, à égalité les miens (RC1-35).
  const given = useMemo(() => {
    const n = (/** @type {Program} */ p) => { const f = followers.get(p.id); return f ? f.following.length + f.upcoming.length : 0; };
    return [...mine, ...TEMPLATES].filter(p => n(p) > 0).sort((a, b) => n(b) - n(a));
  }, [mine, followers]);
  // Venu de la fiche d'un élève (CP-32, `?pour=<id>`) : chaque programme s'ouvre prêt à lui être donné.
  const pour = useMemo(() => {
    const id = nav.params.pour;
    return id ? (w.clients || []).find(c => !!c && c.id === id && (!c.status || c.status === "actif")) || null : null;
  }, [w.clients, nav.params.pour]);
  /** @param {Program} p */
  const open = p => {
    haptic("tap");
    nav.go(pour ? `${base}/assigner/${encodeURIComponent(p.id)}?eleve=${encodeURIComponent(pour.id)}` : `${base}/programme/${encodeURIComponent(p.id)}`);
  };
  const table = { followers, word: w.coach?.word, onOpen: open, pour: pour ? nameOf(pour) : "" };
  const For = pour ? html`<${ForWho} client=${pour} base=${base} />` : null;
  return page === "modeles"
    ? html`<${Models} base=${base} mine=${mine} table=${table} head=${For} />`
    : html`<${Mine} base=${base} mine=${mine} given=${given} table=${table} head=${For} pour=${pour} />`;
}

/** @typedef {{ followers: Map<string, import("./programs-bits.js").Follow>, word?: string, onOpen: (p: Program) => void, pour: string }} Shared Ce que partagent les listes */

/** Le programme cherché est pour quelqu'un : on le dit, et on peut revenir à sa fiche. @param {{ client: Client, base: string }} props */
function ForWho({ client, base }) {
  const nav = useNav();
  return html`<div class="cb-for">
    <p class="strong">Choisis un programme pour ${nameOf(client)}.</p>
    <button type="button" class="link small" onClick=${() => nav.go(`${base}/eleve/${encodeURIComponent(client.id)}?tab=programme`, { replace: true })}>Retour à sa fiche</button>
  </div>`;
}

/* ================= Mes programmes ================= */

/** @param {{ base: string, mine: Program[], given: Program[], table: Shared, head: any, pour: Client|null }} props `given` : ceux que des élèves suivent, à moi ou non */
function Mine({ base, mine, given, table, head, pour }) {
  const nav = useNav();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  // Programmes modifiés sans être enregistrés (brouillon gardé, CP-35) : badge « Brouillon ».
  const drafts = useDrafts();
  // Relecture d'import pas encore enregistrée (rechargement, app fermée par iOS) : on peut la reprendre (CP-08).
  const [kept, setKept] = useState(/** @type {import("./import-keep.js").KeptReview|null} */ (null));
  useEffect(() => { let alive = true; loadKept().then(r => { if (alive) setKept(r); }); return () => { alive = false; }; }, []);
  const all = useMemo(() => [...given, ...mine.filter(p => !given.includes(p))], [given, mine]);
  const f = useFinder(all), live = f.shown.filter(p => given.includes(p)), rest = f.shown.filter(p => !given.includes(p));

  const create = () => {
    const now = Date.now();
    const p = newProgram({ name: "Nouveau programme", source: { kind: "manuel" }, updatedAt: now });
    const token = store.update("Programme créé", x => E.updateProgram(x, { program: p }, now));
    if (!token) { toast("Impossible de créer le programme. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    nav.go(`${base}/programme/${encodeURIComponent(p.id)}?nouveau=1`);
  };
  const models = `${base}/programmes/modeles${pour ? `?pour=${encodeURIComponent(pour.id)}` : ""}`;
  /** @param {string} id */
  const start = id => {
    setAdding(false);
    if (id === "zero") { create(); return; }
    haptic("tap");
    nav.go(id === "modele" ? models : `${base}/importer`);
  };
  const mineTitle = mine.some(p => given.includes(p)) ? "Mes autres programmes" : "Mes programmes";
  const back = kept && html`<${List}>
    <${Row} icon="file-text" title="Reprendre ta relecture" sub=${`${kept.review.fileName}, ${fmtAgo(kept.at, Date.now())}`}
      onClick=${() => { haptic("tap"); nav.go(`${base}/importer?reprendre=1`); }} />
  <//>`;

  return html`<div class="scroll">
    <div class="page wide wrap-rows cb-programs">
      <${PageHead} title="Programmes" right=${all.length > 0 && html`<${Button} kind="soft" icon="plus" label="Ajouter un programme" onClick=${() => { haptic("tap"); setAdding(true); }}><span class="cb-add-t">Ajouter</span><//>`} />
      <div class="cb-stackpage">
        ${head}
        ${back}
        ${!all.length
          ? html`<section aria-labelledby="cb-first">
              <h2 class="h2 cb-first" id="cb-first">Par quoi commencer ?</h2>
              <${StartWays} big onPick=${start} />
            </section>`
          : html`
            ${all.length >= SEARCH_FROM && html`<${Finder} f=${f} all=${all} />`}
            ${live.length > 0 && html`<section aria-labelledby="cb-given">
              <${SectionHead} id="cb-given" title=${`Donnés à mes ${wordPlural(table.word || "élève")}`} />
              <${ProgramTable} ...${table} list=${live} label=${`Donnés à mes ${wordPlural(table.word || "élève")}`} draftOf=${drafts.has} />
            </section>`}
            ${rest.length > 0 && html`<section aria-labelledby="cb-mine">
              <${SectionHead} id="cb-mine" title=${mineTitle} />
              <${ProgramTable} ...${table} list=${rest} label=${mineTitle} draftOf=${drafts.has} />
            </section>`}
            ${!f.shown.length && html`<${NoMatch} reset=${f.reset} />`}
            <${List}>
              <${Row} icon="layers" title="Modèles prêts à l'emploi" sub=${`${plural(TEMPLATES.length, "programme")} à adapter`} onClick=${() => { haptic("tap"); nav.go(models); }} />
            <//>`}
      </div>
    </div>
    <${Sheet} open=${adding} onClose=${() => setAdding(false)} title="Ajouter un programme">
      <${StartWays} onPick=${start} />
    <//>
  </div>`;
}

/** Trois chemins pour avoir un programme ; celui du coach d'abord. @type {[string, string, string, string][]} */
const WAYS = [
  ["importer", "file-up", "Importer le mien", "Un PDF, une photo ou un texte."],
  ["modele", "layers", "Partir d'un modèle", "Un programme prêt, à ta façon."],
  ["zero", "pencil", "Partir de zéro", "Tu composes chaque séance."],
];
/** @param {{ onPick: (id: string) => void, big?: boolean }} props */
function StartWays({ onPick, big = false }) {
  return html`<div class=${`cb-ways${big ? " big" : ""}`}>
    ${WAYS.map(([id, icon, title, sub], i) => html`<${Way} key=${id} icon=${icon} title=${title} sub=${sub} first=${!i} onClick=${() => onPick(id)} />`)}
  </div>`;
}

/* ================= Modèles prêts à l'emploi ================= */

/** @param {{ base: string, mine: Program[], table: Shared, head: any }} props */
function Models({ base, mine, table, head }) {
  const f = useFinder(TEMPLATES);
  // Une recherche regarde aussi les programmes du coach : « lequel de mes programmes a un hip thrust ? ».
  const also = f.words.length ? mine.filter(f.keep) : [];
  return html`<div class="scroll">
    <${TopBar} title="Modèles" fallback=${`${base}/programmes`} />
    <div class="page wide wrap-rows cb-programs">
      <div class="cb-stackpage">
        ${head}
        <${Finder} f=${f} all=${TEMPLATES} goals />
        ${also.length > 0 && html`<section aria-labelledby="cb-also">
          <${SectionHead} id="cb-also" title="Dans mes programmes" />
          <${ProgramTable} ...${table} list=${also} label="Dans mes programmes" />
        </section>`}
        ${f.shown.length
          ? html`<section aria-label=${`Modèles ${APP_NAME}`}>
              ${also.length > 0 && html`<${SectionHead} title="Modèles" />`}
              <${ProgramTable} ...${table} list=${f.shown} lib label=${`Modèles ${APP_NAME}`} />
            </section>`
          : !also.length && html`<${NoMatch} reset=${f.reset} />`}
      </div>
    </div>
  </div>`;
}

/* ================= Recherche et filtres ================= */

/** @param {{ reset: () => void }} props */
const NoMatch = ({ reset }) => html`<${Empty} icon="search" title="Rien ne correspond" text="Essaie un autre mot, ou retire les filtres."
  action=${html`<${Button} kind="secondary" onClick=${reset}>Tout afficher<//>`} />`;

/**
 * Recherche (nom, objectif, exercice, sigles compris) et filtres (objectif, public, suivi dans l'app) d'une liste.
 * @param {Program[]} all
 */
function useFinder(all) {
  const [q, setQ] = useState("");
  const [goal, setGoal] = useState(/** @type {string|null} */ (null));
  const [level, setLevel] = useState(/** @type {string|null} */ (null));
  const [audience, setAudience] = useState(/** @type {string|null} */ (null));
  const words = useMemo(() => normText(q).split(" ").filter(Boolean), [q]);
  // Les exercices que la recherche nomme, sigles compris (« DC », « HT », « SDT ») : un programme qui en contient un
  // correspond aussi (CP-21).
  const named = useMemo(() => exercisesNamed(q), [q]);
  const ids = useMemo(() => new Set(named.map(e => e.id)), [named]);
  /** @param {Program} p */
  const has = p => ids.size > 0 && (p.sessions || []).some(s => itemsOf(s).some(it => !!it.exerciseId && ids.has(it.exerciseId)));
  /** @param {Program} p */
  const kind = p => (!goal || p.goal === goal) && (!level || p.level === level) && (!audience || p.audience === audience);
  /** @param {Program} p */
  const keep = p => { if (!kind(p)) return false; if (!words.length || has(p)) return true; const h = haystack(p); return words.every(t => h.includes(t)); };
  const shown = useMemo(() => all.filter(keep), [all, words, ids, goal, level, audience]);
  const nNamed = ids.size ? all.filter(p => kind(p) && has(p)).length : 0;
  const reset = () => { setQ(""); setGoal(null); setLevel(null); setAudience(null); };
  return { q, setQ, goal, setGoal, level, setLevel, audience, setAudience, words, named, nNamed, keep, shown, reset };
}

/**
 * Le champ de recherche ; les filtres derrière un bouton, sauf les objectifs quand on choisit un modèle (`goals`).
 * @param {{ f: ReturnType<typeof useFinder>, all: Program[], goals?: boolean }} props
 */
function Finder({ f, all, goals = false }) {
  const [more, setMore] = useState(false);
  const gs = GOALS.filter(g => all.some(p => p.goal === g.id)), ls = LEVELS.filter(l => all.some(p => p.level === l.id));
  // Public (niveau sportif) : seulement ceux que le coach a précisés sur ses programmes.
  const as = AUDIENCES.filter(a => all.some(p => p.audience === a.id));
  const n = (f.level ? 1 : 0) + (f.audience ? 1 : 0) + (!goals && f.goal ? 1 : 0);
  const goalChips = gs.length > 1 && html`<${Chips} label="Filtrer par objectif">
    ${gs.map(g => html`<${Chip} key=${g.id} icon=${goalIcon(g.id)} pressed=${f.goal === g.id} onClick=${() => f.setGoal(f.goal === g.id ? null : g.id)}>${g.label}<//>`)}
  <//>`;
  return html`<div class="cb-find">
    <div class="cb-find-top">
      <${SearchInput} value=${f.q} onInput=${f.setQ} placeholder="Nom, objectif ou exercice" label="Rechercher un programme" />
      <${IconButton} icon="sliders-horizontal" label=${more ? "Masquer les filtres" : "Plus de filtres"} pressed=${more} badge=${!more && n ? n : undefined} onClick=${() => { haptic("tick"); setMore(!more); }} />
    </div>
    ${goals && goalChips}
    ${more && html`<div class="cb-find-more">
      ${!goals && goalChips}
      ${as.length > 0 && html`<${Chips} label="Filtrer par public">
        ${as.map(a => html`<${Chip} key=${a.id} icon="user" pressed=${f.audience === a.id} onClick=${() => f.setAudience(f.audience === a.id ? null : a.id)}>${a.label}<//>`)}
      <//>`}
      ${ls.length > 1 && html`<${Chips} label="Filtrer par suivi dans l'app">
        ${ls.map(l => html`<${Chip} key=${l.id} icon="smartphone" pressed=${f.level === l.id} onClick=${() => f.setLevel(f.level === l.id ? null : l.id)}>${levelFact(l.id)}<//>`)}
      <//>`}
    </div>`}
    ${f.nNamed > 0 && html`<p class="small sub cb-named" aria-live="polite">
      <${Icon} name="dumbbell" />
      <span>${plural(f.nNamed, "programme")} ${f.nNamed > 1 ? "contiennent" : "contient"} <span class="strong">${f.named[0].name}</span>${f.named.length > 1 ? " ou une variante" : ""}.</span>
    </p>`}
  </div>`;
}

/* ================= La liste ================= */

/**
 * Liste des programmes, une phrase chacun ; tableau sur grand écran.
 * `pour` : prénom de l'élève à qui le programme sera donné (CP-32), dit dans le nom accessible des rangées.
 * @param {Shared & { list: Program[], lib?: boolean, label: string, draftOf?: (id: string) => boolean }} props
 */
function ProgramTable({ list, followers, word, onOpen, lib, label, draftOf, pour }) {
  return html`<div class="cb-lib">
    <div class="list cb-table" role="list" aria-label=${label}>
      <div class="cb-thead" aria-hidden="true">
        <span>Programme</span><span>Séances</span><span>Durée</span><span>${cap(wordPlural(word || "élève"))}</span>
      </div>
      ${list.map(p => html`<${ProgramRow} key=${p.id} p=${p} follow=${followers.get(p.id) || NO_FOLLOW} word=${word} onOpen=${onOpen} lib=${!!lib} draft=${!!draftOf && draftOf(p.id)} pour=${pour} />`)}
    </div>
  </div>`;
}

/** @param {{ p: Program, follow: import("./programs-bits.js").Follow, word?: string, onOpen: (p: Program) => void, lib: boolean, draft?: boolean, pour?: string }} props */
const ProgramRow = memo(function ProgramRow({ p, follow, word, onOpen, lib, draft, pour }) {
  const f = programFacts(p);
  const summary = programSummary(p), worked = E.programMuscles(p);
  // Suivi (programme en cours) et à venir (cycle suivant prévu, K7) : « Utilisé par 2 élèves · 1 à venir ».
  const who = followText(follow, word), short = followShort(follow, word);
  const aria = [p.name, draft ? "brouillon non enregistré" : "", lib ? `modèle ${APP_NAME}` : "", goalLabel(p.goal), audienceLabel(p.audience), levelFact(p.level), summary, f.minutes ? `séance d'environ ${f.minutes} minutes` : "", who || `Aucun ${word || "élève"}`,
    pour ? `à donner à ${pour}` : ""].filter(Boolean).join(", ");
  return html`<div role="listitem" class="cb-li">
    <button type="button" class="row cb-prow" onClick=${() => onOpen(p)} aria-label=${aria}>
      ${worked.total ? html`<span class="cb-prow-body" aria-hidden="true"><${BodyMap} share=${worked.share} size=${46} /></span>` : html`<span class="tile" aria-hidden="true"><${Icon} name=${goalIcon(p.goal)} /></span>`}
      <span class="cb-prow-name">
        <span class="title wrap-any">${p.name}</span>
        <span class="subline cb-only-narrow">${lib ? `${perWeek(p)}${f.minutes ? `, ${f.minutes}\u00a0min` : ""}` : programLine(p, follow, word)}</span>
        <span class="subline cb-only-wide">${goalLabel(p.goal)}</span>
      </span>
      <span class="cb-prow-draft">${draft && html`<${Badge} tone="warn" icon="pencil">Brouillon<//>`}</span>
      <span class="cb-prow-plan subline">${summary}</span>
      <span class="cb-prow-dur tnum subline">${f.minutes ? approxMin(f.minutes) : ""}</span>
      <span class="cb-prow-who subline"><${AvatarStack} people=${follow.following} later=${follow.upcoming} /><span class="clamp2">${short}</span></span>
      <${Icon} name="chevron-right" class="chev" />
    </button>
  </div>`;
});
