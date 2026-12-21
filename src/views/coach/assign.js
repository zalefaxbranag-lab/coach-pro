// @ts-check
/**
 * Assigner un modèle (bibliothèque ou « Mes programmes ») à des élèves actifs : cases à cocher, recherche,
 * « Tout sélectionner », ce que chacun remplace, quand il commence, aperçu de l'agenda du premier choisi (calculé sur
 * une copie simulée du monde, rien n'est écrit), puis `assignProgram` avec Annuler et retour aux programmes.
 * Contrat K7 : la source peut aussi être le programme d'un élève (dupliqué dans « Mes programmes », puis assigné) ;
 * `?eleve=<id>` coche cet élève d'emblée, `&cycle=1` titre « Nouveau cycle pour Julie ». Début différé : dès qu'un
 * élève coché a un programme en cours qui a une fin, « Quand ? » propose de commencer à la fin de ce programme (par
 * défaut) ou de le remplacer dès sa prochaine séance.
 */
import { html, useMemo, useRef, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { addDays, fmtDM, tsAt } from "../../lib/dates.js";
import { joinFr } from "../../lib/format.js";
import { APP_NAME } from "../../config.js";
import * as E from "../../engine/index.js";
import { programSummary } from "../../domain/program.js";
import { normText } from "../../domain/exercises.js";
import { Avatar, Button, Empty, Notice, SearchInput, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { uid } from "../../lib/ids.js";
import { goalIcon, goalLabel, levelLabel, isLibrary, programFacts, studentsLabel, quote, approxMin, dayLabel, deNom, dot } from "./programs-bits.js";
import { useWidth } from "./editor-fields.js";
import { duplicateProgram } from "./editor-model.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {{ date: string, name: string, today: boolean }} Upcoming */
/** @typedef {{ upcoming: Upcoming[], souple: boolean, startsOn: string|null }} Preview */
/** Quand commence le programme assigné (K7) : à la fin du programme actuel, ou tout de suite. @typedef {'apres'|'maintenant'} StartPick */
/** Élève dont le programme actuel a une fin à venir : il peut commencer le lendemain. @typedef {{ id: string, startsOn: string, endsOn: string, week: number, weeks: number }} Later */

/** Largeur (px) de la vue à partir de laquelle la liste et le résumé sont côte à côte. */
const WIDE = 860;
/** Recherche affichée au-delà de ce nombre d'élèves. */
const SEARCH_FROM = 7;

/** @param {string} path */
function idFromPath(path) {
  const seg = path.split("/").filter(Boolean).pop() || "";
  try { return decodeURIComponent(seg); } catch { return seg; }
}

/** Élève actif (le statut absent vaut « actif »). @param {Client|null|undefined} c */
const isActive = c => !!c && (!c.status || c.status === "actif");

/**
 * Source d'une assignation : un modèle (bibliothèque ou « Mes programmes »), sinon le programme d'un élève (K7).
 * @param {World} w @param {string} id @returns {Program|null}
 */
export function sourceOf(w, id) {
  return E.templateOf(w, id) || (w.programs || []).find(p => !!p && p.id === id && !!p.clientId) || null;
}

/**
 * Élèves (parmi `ids`) dont le programme en cours a une fin à venir (K7) : ils peuvent commencer le nouveau programme
 * le lendemain de cette fin. Même calcul que le moteur (`E.programProgress`) : un programme sans durée, déjà fini, ou
 * un invité pas encore arrivé n'en font pas partie (ils commencent tout de suite).
 * @param {World} w @param {string[]} ids @param {number} now @returns {Later[]}
 */
export function laterOf(w, ids, now) {
  /** @type {Later[]} */
  const out = [];
  for (const id of ids) {
    const pp = E.programProgress(w, id, now);
    if (pp && !pp.over) out.push({ id, startsOn: addDays(pp.endsOn, 1), endsOn: pp.endsOn, week: pp.week, weeks: pp.weeks });
  }
  return out;
}

/**
 * Assigne la source aux élèves choisis, en un seul changement rejouable (l'id de la copie vient de l'appelant).
 * Programme d'élève : d'abord dupliqué dans « Mes programmes » sous son nom, puis assigné comme un modèle ; son
 * élève garde son historique, la copie neuve remplace l'ancienne.
 * `later` (K7) : élèves qui commencent à la fin de leur programme actuel (`start: "apres_actuel"`), les autres tout
 * de suite. Ils viennent de `laterOf`, calculé avec le même `now`.
 * @param {World} w @param {Program} src @param {string[]} clientIds @param {string} copyId @param {number} now
 * @param {string[]} [later] @returns {World}
 */
export function assignFrom(w, src, clientIds, copyId, now, later = []) {
  const late = clientIds.filter(id => later.includes(id));
  const soon = clientIds.filter(id => !later.includes(id));
  /** @param {World} n @param {string} templateId */
  const give = (n, templateId) => {
    let r = n;
    if (soon.length) r = E.assignProgram(r, { templateId, clientIds: soon }, now);
    if (late.length) r = E.assignProgram(r, { templateId, clientIds: late, start: "apres_actuel" }, now);
    return r;
  };
  if (!src.clientId) return give(w, src.id);
  // duplicateProgram retire déjà le lien vers le modèle et les empreintes de la copie (templateItems, templateHead,
  // templateSessions).
  const copy = duplicateProgram(src, { id: copyId, now, name: src.name });
  const n = E.updateProgram(w, { program: copy }, now);
  if (n === w || !E.templateOf(n, copyId)) return w;
  const done = give(n, copyId);
  return done === n ? w : done;
}

/**
 * Où revenir après l'assignation. Nouveau cycle d'un élève (« Prévoir » ou « Lancer », venu de sa fiche) : l'onglet
 * Programme de sa fiche ; prévu pour plus tard (`planned`), la carte « Ensuite » y est montrée (`&suite=1`).
 * Sinon : la liste des programmes.
 * @param {string} base @param {boolean} isCycle @param {string[]} ids élèves assignés @param {string} [targetId] l'élève du cycle
 * @param {boolean} [planned] le cycle commence plus tard (début différé)
 */
export function afterAssign(base, isCycle, ids, targetId, planned = false) {
  return isCycle && ids.length === 1 && !!targetId && ids[0] === targetId
    ? `${base}/eleve/${encodeURIComponent(targetId)}?tab=programme${planned ? "&suite=1" : ""}` : `${base}/programmes`;
}

/**
 * Séances que verrait cet élève avec une copie neuve du modèle : on assigne sur une copie du monde (fonction pure,
 * rien n'est enregistré) puis on lit son agenda ; début différé (`late`) : l'agenda du jour où il commence.
 * @param {World} w @param {Program} t @param {Client} c @param {number} now @param {boolean} late
 * @returns {Preview|null}
 */
function previewFor(w, t, c, now, late) {
  const sim = assignFrom(w, t, [c.id], "prg_apercu", now, late ? [c.id] : []);
  if (sim === w) return null;
  const sc = E.clientOf(sim, c.id);
  const nx = sc && sc.nextProgram;
  const at = nx ? tsAt(nx.startsOn, 12, 0, E.tzOf(c)) : now;
  const ag = E.agendaFor(nx ? E.startNextProgram(sim, c.id, at) : sim, c.id, at);
  if (!ag) return null;
  const today = E.todayOf(c, now);
  const upcoming = ag.days
    .filter(d => d.date >= ag.date && d.kind === "seance" && !d.optional && (d.status === "prevue" || d.status === "aujourdhui"))
    .slice(0, 4)
    .map(d => ({ date: d.date, name: d.name || "Séance", today: d.date === today }));
  return { upcoming, souple: !!ag.schedule && ag.schedule.mode === "souple", startsOn: nx ? nx.startsOn : null };
}

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function AssignView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const t = sourceOf(w, idFromPath(nav.path));
  if (!t) {
    return html`<div class="scroll">
      <${TopBar} title="Assigner" fallback=${`${base}/programmes`} />
      <div class="page">
        <${Empty} icon="clipboard-list" title="Programme introuvable" text="Il a peut-être été supprimé. Choisis-en un autre dans tes programmes."
          action=${html`<${Button} kind="primary" icon="arrow-left" onClick=${() => nav.go(`${base}/programmes`)}>Voir les programmes<//>`} />
      </div>
    </div>`;
  }
  return html`<${Assign} key=${t.id} base=${base} t=${t} eleve=${nav.params.eleve || ""} cycle=${nav.params.cycle === "1"} />`;
}

/** @param {{ base: string, t: Program, eleve: string, cycle: boolean }} props */
function Assign({ base, t, eleve, cycle }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const tick = useNow(60000);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const width = useWidth(rootRef);
  const wide = width >= WIDE;
  const word = (w.coach && w.coach.word) || "élève";
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(/** @type {StartPick|null} */ (null));
  const owner = t.clientId ? E.clientOf(w, t.clientId) : null;

  const clients = useMemo(() => {
    const list = (w.clients || []).filter(isActive);
    /** @param {Client} c */
    const has = c => (E.programFor(w, c.id) ? 1 : 0);
    // Nouveau cycle : l'élève concerné en tête de liste, déjà coché.
    /** @param {Client} c */
    const head = c => (cycle && c.id === eleve ? 0 : 1);
    return list.sort((a, b) => head(a) - head(b) || has(a) - has(b) || a.firstName.localeCompare(b.firstName, "fr") || (a.lastName || "").localeCompare(b.lastName || "", "fr"));
  }, [w, cycle, eleve]);
  const target = eleve ? clients.find(c => c.id === eleve) || null : null;
  const [sel, setSel] = useState(/** @type {string[]} */ (target ? [target.id] : []));
  const isCycle = cycle && !!target;
  const away = (w.clients || []).filter(c => c && !isActive(c)).length;
  const current = useMemo(() => new Map(clients.map(c => [c.id, E.programFor(w, c.id)])), [w, clients]);
  // Fin du programme actuel de chaque élève (K7) : de quoi proposer « à la fin de son programme actuel ».
  const ends = useMemo(() => new Map(laterOf(w, clients.map(c => c.id), Date.now()).map(l => [l.id, l])), [w, clients, tick]);
  const nq = normText(q).trim();
  const shown = nq ? clients.filter(c => normText(`${c.firstName} ${c.lastName || ""} ${(c.tags || []).join(" ")}`).includes(nq)) : clients;
  const chosen = sel.map(id => clients.find(c => c.id === id)).filter(/** @returns {c is Client} */ c => !!c);
  const first = chosen[0] || null;
  /** @type {Later[]} */
  const later = chosen.map(c => ends.get(c.id)).filter(/** @returns {l is Later} */ l => !!l);
  const start = /** @type {StartPick} */ (later.length ? pick || "apres" : "maintenant");
  const late = start === "apres";
  const firstLate = late && !!first && ends.has(first.id);
  const preview = useMemo(() => (first ? previewFor(w, t, first, Date.now(), firstLate) : null), [w, t, first && first.id, tick, firstLate]);
  const again = chosen.filter(c => { const p = current.get(c.id); return !!p && (p.templateId === t.id || p.id === t.id); });
  const progress = useMemo(() => (isCycle && target ? E.programProgress(w, target.id, Date.now()) : null), [w, isCycle, target && target.id, tick]);
  const facts = programFacts(t);
  const lib = isLibrary(t);

  /** @param {string} id */
  const toggle = id => { haptic("tick"); setSel(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id])); };
  const allShown = shown.length > 0 && shown.every(c => sel.includes(c.id));
  const toggleAll = () => {
    haptic("tick");
    const ids = shown.map(c => c.id);
    setSel(s => (allShown ? s.filter(x => !ids.includes(x)) : [...s, ...ids.filter(x => !s.includes(x))]));
  };

  const assign = () => {
    const ids = chosen.map(c => c.id);
    if (!ids.length) return;
    const now = Date.now();
    const copyId = uid("prg");
    const token = store.update(`${isCycle ? "Nouveau cycle" : "Programme assigné"} : ${t.name}`,
      x => assignFrom(x, t, ids, copyId, now, late ? laterOf(x, ids, now).map(l => l.id) : []));
    if (!token) { toast("Rien n'a changé : réessaie dans un instant.", { tone: "info" }); return; }
    haptic("success");
    const one = ids.length === 1;
    const who = one && first ? first.firstName : studentsLabel(ids.length, word);
    // Jours réels relus dans le monde écrit : qui attend la fin de son programme actuel, et jusqu'à quand.
    const waits = ids.map(id => { const c = E.clientOf(token, id); return c && c.nextProgram ? c.nextProgram.startsOn : ""; }).filter(Boolean);
    const rest = ids.length - waits.length;
    const text = !waits.length
      ? `${isCycle && one ? "Nouveau cycle assigné" : "Programme assigné"} à ${who}. Il démarre à ${one ? "sa" : "leur"} prochaine séance.`
      : one ? dot(`${isCycle ? "Nouveau cycle prévu" : "Programme prévu"} pour ${who} : il commence le ${dayLabel(waits[0])}`)
      : !rest ? `Programme assigné à ${who}. Chacun le commence à la fin de son programme actuel.`
      : `Programme assigné à ${who} : ${waits.length > 1 ? `${waits.length} le commencent à la fin de leur programme actuel` : "1 le commence à la fin de son programme actuel"}, ${rest > 1 ? "les autres dès leur prochaine séance" : "l'autre dès sa prochaine séance"}.`;
    toast(text, { tone: "ok", undo: () => store.revert(token) });
    nav.go(afterAssign(base, isCycle, ids, target ? target.id : "", waits.length > 0), { replace: true });
  };

  const n = chosen.length;
  const cta = n ? (isCycle && n === 1 && first && target && first.id === target.id ? `${firstLate ? "Prévoir" : "Lancer"} le nouveau cycle ${deNom(first.firstName)}` : `Assigner à ${studentsLabel(n, word)}`) : "Assigner";
  // « Nouveau cycle pour Julie » quand il tient dans la barre (côtés de 104 px, ~9 px par caractère) ; sinon
  // « Nouveau cycle », et le prénom passe dans la première ligne de la page.
  const fullTitle = isCycle && target ? `Nouveau cycle pour ${target.firstName}` : "";
  const fits = !!fullTitle && width - 224 >= fullTitle.length * 9;
  const title = !isCycle ? "Assigner" : fits ? fullTitle : "Nouveau cycle";
  const lead = isCycle && target && !fits && html`<p class="cb-as-lead">Pour <strong>${target.firstName}</strong>${current.get(target.id)
    ? html`, à la suite de <span class="wrap-any">${quote(/** @type {Program} */ (current.get(target.id)).name)}</span>` : ""}.</p>`;

  const head = html`<section class="card cb-as-tpl" aria-labelledby="cb-as-name">
    <span class="tile cb-as-ico" aria-hidden="true"><${Icon} name=${goalIcon(t.goal)} /></span>
    <div class="grow stack cb-as-tpl-text" style="--gap:4px">
      <span class="eyebrow">${lib ? `Modèle ${APP_NAME}` : t.clientId ? `Programme ${owner ? deNom(owner.firstName) : `de ton ${word}`}` : "Mon programme"}</span>
      <h2 class="h3 clamp2 wrap-any" id="cb-as-name">${t.name}</h2>
      <span class="subline">${[programSummary(t), facts.minutes ? approxMin(facts.minutes) : "", goalLabel(t.goal), levelLabel(t.level)].filter(Boolean).join(" · ")}</span>
    </div>
    <${Button} kind="ghost" size="s" class="cb-as-see" iconRight="chevron-right" onClick=${() => nav.go(`${base}/programme/${encodeURIComponent(t.id)}`)}
      label=${`Voir le programme ${t.name}`}>Voir<//>
  </section>`;

  const list = clients.length
    ? html`<section class="stack cb-as-who" style="--gap:12px" aria-labelledby="cb-as-who-t">
        <div class="section-head">
          <h2 class="h3" id="cb-as-who-t">Pour qui ?</h2>
          <button type="button" class="link cb-as-all" onClick=${toggleAll} disabled=${!shown.length}>${allShown ? "Tout désélectionner" : "Tout sélectionner"}</button>
        </div>
        ${clients.length >= SEARCH_FROM && html`<${SearchInput} value=${q} onInput=${setQ} placeholder="Prénom, nom ou étiquette" label=${`Rechercher un ${word}`} />`}
        ${shown.length
          ? html`<div class="list cb-as-list" role="group" aria-labelledby="cb-as-who-t">
              ${shown.map(c => { const e = late ? ends.get(c.id) : null; return html`<${ClientCheck} key=${c.id} c=${c} on=${sel.includes(c.id)} prog=${current.get(c.id) || null} t=${t}
                onToggle=${toggle} cycle=${isCycle && !!target && c.id === target.id} after=${e ? e.startsOn : ""} />`; })}
            </div>`
          : html`<p class="cb-none">Aucun ${word} ne correspond à ${quote(q.trim())}.</p>`}
        ${away > 0 && html`<p class="xs muted cb-as-away">${away > 1 ? `Les ${studentsLabel(away, word)} en pause ou au suivi terminé n'apparaissent pas ici.` : `Un ${word} en pause ou au suivi terminé n'apparaît pas ici.`}</p>`}
      </section>`
    : html`<div class="card cb-empty-card"><${Empty} icon="users" title=${`Aucun ${word} actif pour l'instant`}
        text=${`Invite un ${word} : tu pourras lui assigner ce programme dès son arrivée.`}
        action=${html`<${Button} kind="primary" icon="plus" onClick=${() => nav.go(`${base}/inviter`)}>${`Inviter un ${word}`}<//>`} /></div>`;

  const when = later.length > 0 && html`<${WhenChoice} value=${start} onChange=${setPick} chosen=${chosen} later=${later} current=${current} />`;
  const others = chosen.slice(1);
  const othersLate = late ? others.filter(c => ends.has(c.id)).length : 0;
  const pending = first ? nextOf(w, first) : null;
  const summary = clients.length > 0 && html`<${Summary} t=${t} first=${first} n=${n} preview=${preview} prog=${first ? current.get(first.id) || null : null}
    again=${again} word=${word} cycle=${isCycle && !!first && !!target && first.id === target.id} progress=${progress}
    startsOn=${firstLate && preview ? preview.startsOn : null} othersLate=${othersLate} pending=${pending} />`;

  const button = html`<${Button} kind="primary" size="l" block icon="users" disabled=${!n} onClick=${assign}>${cta}<//>`;

  return html`<div class=${`scroll cb-assign${wide ? " is-wide" : ""}`} ref=${rootRef}>
    <${TopBar} title=${title} fallback=${`${base}/programmes`} />
    ${wide
      ? html`<div class="page wide cb-as-cols">
          <div class="stack cb-as-main" style="--gap:20px">${lead}${head}${list}</div>
          ${clients.length > 0 && html`<aside class="cb-as-side" aria-label="Résumé">
            <div class="stack" style="--gap:12px">${when}${summary}${button}
              ${!n && html`<p class="xs muted cb-as-hint">Coche au moins un ${word}.</p>`}</div>
          </aside>`}
        </div>`
      : html`<div class="page cb-as-page">
          <div class="stack" style="--gap:20px">${lead}${head}${list}${when}${summary}</div>
        </div>
        ${clients.length > 0 && html`<div class="cb-bar"><div class="cb-bar-in">${button}</div></div>`}`}
  </div>`;
}

/** Cycle déjà prévu pour cet élève (K7) : son nom et son jour, ou null. @param {World} w @param {Client} c */
function nextOf(w, c) {
  const nx = c.nextProgram;
  const p = nx ? (w.programs || []).find(x => !!x && x.id === nx.programId) : null;
  return nx && p ? { name: p.name, startsOn: nx.startsOn } : null;
}

/**
 * « Quand ? » (K7) : commencer à la fin du programme actuel (choix par défaut quand il a une fin) ou le remplacer dès
 * la prochaine séance. Plusieurs élèves : chacun à sa date ; ceux sans fin à venir commencent tout de suite.
 * @param {{ value: StartPick, onChange: (v: StartPick) => void, chosen: Client[], later: Later[], current: Map<string, Program|null> }} props
 */
function WhenChoice({ value, onChange, chosen, later, current }) {
  const one = chosen.length === 1;
  const c0 = chosen[0];
  const p0 = current.get(c0.id) || null;
  /** @param {string} id */
  const nameOf = id => (chosen.find(c => c.id === id) || { firstName: "" }).firstName;
  let lateSub = "";
  if (one && p0) lateSub = `${dot(`Le ${dayLabel(later[0].startsOn)}`)} ${c0.firstName} termine d'abord ${quote(p0.name)}.`;
  else {
    const shown = later.length > 3 ? later.slice(0, 2) : later;
    const more = later.length - shown.length;
    const dates = shown.map(l => `${nameOf(l.id)} le ${fmtDM(l.startsOn)}`);
    const rest = chosen.filter(c => !later.some(l => l.id === c.id));
    lateSub = dot(joinFr(more ? [...dates, `${more} autres, chacun à sa date`] : dates))
      + (rest.length === 1 ? ` ${rest[0].firstName} : dès sa prochaine séance.` : rest.length > 1 ? ` Les ${rest.length} autres : dès leur prochaine séance.` : "");
  }
  const opts = /** @type {{ v: StartPick, title: string, sub: string }[]} */ ([
    { v: "apres", title: `Commencer à la fin de ${one ? "son" : "leur"} programme actuel`, sub: lateSub },
    { v: "maintenant", title: `Remplacer dès ${one ? "sa" : "leur"} prochaine séance`,
      sub: one && p0 ? `${quote(p0.name)} s'arrête là. Son historique reste intact.` : "Les programmes en cours s'arrêtent là. L'historique de chacun reste intact." },
  ]);
  /** @param {StartPick} v */
  const choose = v => { if (v !== value) { haptic("tick"); onChange(v); } };
  /** Flèches : passer d'un choix à l'autre (groupe de boutons radio). @param {KeyboardEvent} e */
  const onKey = e => {
    const d = /** @type {Record<string, number>} */ ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 })[e.key];
    if (!d) return;
    e.preventDefault();
    const i = Math.max(0, opts.findIndex(o => o.v === value));
    const j = (i + d + opts.length) % opts.length;
    choose(opts[j].v);
    const btn = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.currentTarget).querySelectorAll('[role="radio"]')[j] || null);
    if (btn) btn.focus();
  };
  return html`<section class="stack cb-as-when" style="--gap:12px" aria-labelledby="cb-as-when-t">
    <h2 class="h3" id="cb-as-when-t">Quand ?</h2>
    <div class="list cb-when" role="radiogroup" aria-labelledby="cb-as-when-t" onKeyDown=${onKey}>
      ${opts.map(o => {
        const on = o.v === value;
        return html`<button type="button" key=${o.v} class=${`row cb-when-row${on ? " is-on" : ""}`} role="radio" aria-checked=${String(on)}
            tabIndex=${on ? 0 : -1} onClick=${() => choose(o.v)}>
          <span class="cb-radio" aria-hidden="true"></span>
          <span class="grow stack" style="--gap:2px">
            <span class="title wrap-any">${o.title}</span>
            <span class="subline wrap-any">${o.sub}</span>
          </span>
        </button>`;
      })}
    </div>
  </section>`;
}

/**
 * Une rangée à cocher : avatar, nom, et ce que le programme remplace (ou, début différé, après quoi il vient).
 * @param {{ c: Client, on: boolean, prog: Program|null, t: Program, onToggle: (id: string) => void, cycle?: boolean, after?: string }} props
 */
function ClientCheck({ c, on, prog, t, onToggle, cycle, after }) {
  const name = `${c.firstName} ${c.lastName || ""}`.trim();
  const same = !!prog && (prog.templateId === t.id || prog.id === t.id);
  const sub = cycle
    ? (prog ? (after ? `Nouveau cycle après ${quote(prog.name)}, dès le ${fmtDM(after)}` : `Nouveau cycle, remplace ${quote(prog.name)}`) : "Nouveau cycle")
    : same ? "Suit déjà ce programme"
    : prog ? (after ? `Après ${quote(prog.name)}, dès le ${fmtDM(after)}` : `Remplace ${quote(prog.name)}`) : "Aucun programme";
  return html`<button type="button" class=${`row cb-check-row cb-as-row${on ? " is-on" : ""}`} role="checkbox" aria-checked=${String(on)}
      aria-label=${`${name}, ${sub}`} onClick=${() => onToggle(c.id)}>
    <span class="check" data-on=${String(on)} aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
    <${Avatar} person=${c} />
    <span class="grow stack" style="--gap:2px">
      <span class="title clamp1 wrap-any">${name}</span>
      <span class=${`subline clamp2 wrap-any${!prog ? " cb-as-free" : ""}`}>
        ${same && html`<${Icon} name="circle-check" size=${14} class="cb-as-same" />`}${sub}
      </span>
    </span>
  </button>`;
}

/**
 * Ce que verra le premier élève coché, ce que ça remplace (ou après quoi ça vient), et ce qui se passe pour les autres.
 * `startsOn` : jour où il commence quand il attend la fin de son programme actuel ; `othersLate` : combien des autres
 * attendent aussi la fin du leur ; `pending` : cycle déjà prévu pour lui, que celui-ci remplace.
 * @param {{ t: Program, first: Client|null, n: number, preview: Preview|null, prog: Program|null,
 *   again: Client[], word: string, cycle?: boolean, progress?: { week: number, weeks: number, endsOn: string, daysLeft: number, over: boolean }|null,
 *   startsOn?: string|null, othersLate?: number, pending?: { name: string, startsOn: string }|null }} props
 */
function Summary({ t, first, n, preview, prog, again, word, cycle, progress, startsOn, othersLate = 0, pending }) {
  if (!first) {
    return html`<section class="card cb-as-sum is-empty" aria-labelledby="cb-as-sum-t">
      <h2 class="h3" id="cb-as-sum-t">Aperçu</h2>
      <p class="sub small">Coche un ${word} pour voir ses prochaines séances avec ce programme.</p>
    </section>`;
  }
  const up = preview ? preview.upcoming : [];
  const others = n - 1;
  const othersSoon = others - othersLate;
  const othersText = !othersLate ? `Et ${studentsLabel(others, word)} de plus, chacun à partir de sa prochaine séance.`
    : !othersSoon ? `Et ${studentsLabel(others, word)} de plus, chacun à la fin de son programme actuel.`
    : `Et ${studentsLabel(others, word)} de plus : ${othersLate} à la fin de ${othersLate > 1 ? "leur" : "son"} programme actuel, ${othersSoon} dès ${othersSoon > 1 ? "leur" : "sa"} prochaine séance.`;
  return html`<section class="card cb-as-sum" aria-labelledby="cb-as-sum-t" aria-live="polite">
    <div class="cb-as-sum-head">
      <${Avatar} person=${first} size="s" />
      <h2 class="h3 clamp1 wrap-any" id="cb-as-sum-t">${first.firstName} verra</h2>
    </div>
    ${up.length
      ? html`<ol class="cb-as-days">
          ${up.map((d, i) => html`<li key=${d.date + i} class="cb-as-day">
            <span class="cb-as-date tnum">${dayLabel(d.date)}${d.today && html`<span class="cb-as-today">aujourd'hui</span>`}</span>
            <span class="cb-as-ses clamp1 wrap-any">${d.name}</span>
          </li>`)}
        </ol>
        ${preview && preview.souple && html`<p class="xs muted cb-as-note">Jours libres : ${programSummary(t).replace(/, jours libres$/, "")}, les dates sont des propositions.</p>`}`
      : html`<p class="sub small">${programSummary(t)}, ${dot(startsOn ? `à partir du ${dayLabel(startsOn)}` : "à partir de sa prochaine séance")}</p>`}
    <ul class="cb-as-facts">
      ${cycle && progress && html`<li><${Icon} name="calendar-clock" size=${16} />
        <span>${progress.over
          ? `Son programme actuel est terminé depuis ${dayLabel(progress.endsOn)} (${progress.weeks} semaines).`
          : dot(`Son programme actuel en est à la semaine ${progress.week} sur ${progress.weeks} et se termine ${dayLabel(progress.endsOn)}`)}</span></li>`}
      <li><${Icon} name="repeat" size=${16} />
        <span>${prog
          ? startsOn
            ? html`Commence le ${dayLabel(startsOn)}, à la fin de <span class="wrap-any">${quote(prog.name)}</span>.`
            : html`Remplace <span class="wrap-any">${quote(prog.name)}</span> dès sa prochaine séance. Son historique reste intact.`
          : "Aucun programme en cours pour l'instant."}</span></li>
      ${pending && html`<li><${Icon} name="calendar-x" size=${16} />
        <span>Le cycle déjà prévu, <span class="wrap-any">${quote(pending.name)}</span> (${dayLabel(pending.startsOn)}), est remplacé.</span></li>`}
      <li><${Icon} name="message-circle" size=${16} /><span>Un message dans l'app lui annonce le changement.</span></li>
      ${others > 0 && html`<li><${Icon} name="users" size=${16} /><span>${othersText}</span></li>`}
    </ul>
    ${again.length > 0 && !(cycle && again.length === 1 && first && again[0].id === first.id) && html`<${Notice} tone="warn" icon="triangle-alert">
      ${joinFr(again.map(c => c.firstName))} ${again.length > 1 ? "suivent" : "suit"} déjà ce programme : une copie neuve remplacera la ${again.length > 1 ? "leur" : "sienne"}, réglages propres compris (charges, alternatives, jours).
    <//>`}
  </section>`;
}
