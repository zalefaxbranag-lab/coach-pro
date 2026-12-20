// @ts-check
/**
 * Assigner un modèle (bibliothèque ou « Mes programmes ») à des élèves actifs : cases à cocher, recherche,
 * « Tout sélectionner », ce que chacun remplace, aperçu de l'agenda du premier choisi (calculé sur une copie
 * simulée du monde, rien n'est écrit), puis `assignProgram` avec Annuler et retour aux programmes.
 */
import { html, useMemo, useRef, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld, useNow } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { dayName, diffDays, fmtDM, weekday } from "../../lib/dates.js";
import { joinFr } from "../../lib/format.js";
import { APP_NAME } from "../../config.js";
import * as E from "../../engine/index.js";
import { programSummary } from "../../domain/program.js";
import { normText } from "../../domain/exercises.js";
import { Avatar, Button, Empty, Notice, SearchInput, TopBar } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { goalIcon, goalLabel, levelLabel, isLibrary, programFacts, studentsLabel, quote, approxMin } from "./programs-bits.js";
import { useWidth } from "./editor-fields.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {{ date: string, name: string, today: boolean }} Upcoming */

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

/** « lundi 21 déc. » @param {string} key */
const dayLabel = key => `${dayName(weekday(key))} ${fmtDM(key)}`;

/**
 * Séances que verrait cet élève avec une copie neuve du modèle : on assigne sur une copie du monde
 * (fonction pure, rien n'est enregistré) puis on lit son agenda.
 * @param {World} w @param {Program} t @param {Client} c @param {number} now
 * @returns {{ upcoming: Upcoming[], souple: boolean }|null}
 */
function previewFor(w, t, c, now) {
  const sim = E.assignProgram(w, { templateId: t.id, clientIds: [c.id] }, now);
  if (sim === w) return null;
  const ag = E.agendaFor(sim, c.id, now);
  if (!ag) return null;
  const upcoming = ag.days
    .filter(d => d.date >= ag.date && d.kind === "seance" && !d.optional && (d.status === "prevue" || d.status === "aujourdhui"))
    .slice(0, 4)
    .map(d => ({ date: d.date, name: d.name || "Séance", today: diffDays(ag.date, d.date) === 0 }));
  return { upcoming, souple: !!ag.schedule && ag.schedule.mode === "souple" };
}

/** @param {{ base: string, mode?: 'demo'|'solo' }} props */
export function AssignView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const t = E.templateOf(w, idFromPath(nav.path));
  if (!t) {
    return html`<div class="scroll">
      <${TopBar} title="Assigner" fallback=${`${base}/programmes`} />
      <div class="page">
        <${Empty} icon="clipboard-list" title="Programme introuvable" text="Il a peut-être été supprimé. Choisis-en un autre dans tes programmes."
          action=${html`<${Button} kind="primary" icon="arrow-left" onClick=${() => nav.go(`${base}/programmes`)}>Voir les programmes<//>`} />
      </div>
    </div>`;
  }
  return html`<${Assign} key=${t.id} base=${base} t=${t} />`;
}

/** @param {{ base: string, t: Program }} props */
function Assign({ base, t }) {
  const w = useWorld();
  const nav = useNav();
  const toast = useToast();
  const tick = useNow(60000);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWidth(rootRef) >= WIDE;
  const word = (w.coach && w.coach.word) || "élève";
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(/** @type {string[]} */ ([]));

  const clients = useMemo(() => {
    const list = (w.clients || []).filter(isActive);
    /** @param {Client} c */
    const has = c => (E.programFor(w, c.id) ? 1 : 0);
    return list.sort((a, b) => has(a) - has(b) || a.firstName.localeCompare(b.firstName, "fr") || (a.lastName || "").localeCompare(b.lastName || "", "fr"));
  }, [w]);
  const away = (w.clients || []).filter(c => c && !isActive(c)).length;
  const current = useMemo(() => new Map(clients.map(c => [c.id, E.programFor(w, c.id)])), [w, clients]);
  const nq = normText(q).trim();
  const shown = nq ? clients.filter(c => normText(`${c.firstName} ${c.lastName || ""} ${(c.tags || []).join(" ")}`).includes(nq)) : clients;
  const chosen = sel.map(id => clients.find(c => c.id === id)).filter(/** @returns {c is Client} */ c => !!c);
  const first = chosen[0] || null;
  const preview = useMemo(() => (first ? previewFor(w, t, first, Date.now()) : null), [w, t, first && first.id, tick]);
  const again = chosen.filter(c => { const p = current.get(c.id); return !!p && p.templateId === t.id; });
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
    const token = store.update(`Programme assigné : ${t.name}`, x => E.assignProgram(x, { templateId: t.id, clientIds: ids }, now));
    if (!token) { toast("Rien n'a changé : réessaie dans un instant.", { tone: "info" }); return; }
    haptic("success");
    const who = ids.length === 1 && first ? first.firstName : studentsLabel(ids.length, word);
    toast(`Programme assigné à ${who}. Il démarre à ${ids.length === 1 ? "sa" : "leur"} prochaine séance.`, { tone: "ok", undo: () => store.revert(token) });
    nav.go(`${base}/programmes`, { replace: true });
  };

  const n = chosen.length;
  const cta = n ? `Assigner à ${studentsLabel(n, word)}` : "Assigner";

  const head = html`<section class="card cb-as-tpl" aria-labelledby="cb-as-name">
    <span class="tile cb-as-ico" aria-hidden="true"><${Icon} name=${goalIcon(t.goal)} /></span>
    <div class="grow stack cb-as-tpl-text" style="--gap:4px">
      <span class="eyebrow">${lib ? `Modèle ${APP_NAME}` : "Mon programme"}</span>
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
              ${shown.map(c => html`<${ClientCheck} key=${c.id} c=${c} on=${sel.includes(c.id)} prog=${current.get(c.id) || null} t=${t} onToggle=${toggle} />`)}
            </div>`
          : html`<p class="cb-none">Aucun ${word} ne correspond à ${quote(q.trim())}.</p>`}
        ${away > 0 && html`<p class="xs muted cb-as-away">${away > 1 ? `Les ${studentsLabel(away, word)} en pause ou au suivi terminé n'apparaissent pas ici.` : `Un ${word} en pause ou au suivi terminé n'apparaît pas ici.`}</p>`}
      </section>`
    : html`<div class="card cb-empty-card"><${Empty} icon="users" title=${`Aucun ${word} actif pour l'instant`}
        text=${`Invite un ${word} : tu pourras lui assigner ce programme dès son arrivée.`}
        action=${html`<${Button} kind="primary" icon="plus" onClick=${() => nav.go(`${base}/inviter`)}>${`Inviter un ${word}`}<//>`} /></div>`;

  const summary = clients.length > 0 && html`<${Summary} t=${t} first=${first} n=${n} preview=${preview} prog=${first ? current.get(first.id) || null : null}
    again=${again} word=${word} />`;

  const button = html`<${Button} kind="primary" size="l" block icon="users" disabled=${!n} onClick=${assign}>${cta}<//>`;

  return html`<div class=${`scroll cb-assign${wide ? " is-wide" : ""}`} ref=${rootRef}>
    <${TopBar} title="Assigner" fallback=${`${base}/programmes`} />
    ${wide
      ? html`<div class="page wide cb-as-cols">
          <div class="stack cb-as-main" style="--gap:20px">${head}${list}</div>
          ${clients.length > 0 && html`<aside class="cb-as-side" aria-label="Résumé">
            <div class="stack" style="--gap:12px">${summary}${button}
              ${!n && html`<p class="xs muted cb-as-hint">Coche au moins un ${word}.</p>`}</div>
          </aside>`}
        </div>`
      : html`<div class="page cb-as-page">
          <div class="stack" style="--gap:20px">${head}${list}${summary}</div>
        </div>
        ${clients.length > 0 && html`<div class="cb-bar"><div class="cb-bar-in">${button}</div></div>`}`}
  </div>`;
}

/**
 * Une rangée à cocher : avatar, nom, et ce que le programme remplace.
 * @param {{ c: Client, on: boolean, prog: Program|null, t: Program, onToggle: (id: string) => void }} props
 */
function ClientCheck({ c, on, prog, t, onToggle }) {
  const name = `${c.firstName} ${c.lastName || ""}`.trim();
  const same = !!prog && prog.templateId === t.id;
  const sub = same ? "Suit déjà ce programme" : prog ? `Remplace ${quote(prog.name)}` : "Aucun programme";
  return html`<button type="button" class=${`row cb-check-row cb-as-row${on ? " is-on" : ""}`} role="checkbox" aria-checked=${String(on)}
      aria-label=${`${name}, ${sub}`} onClick=${() => onToggle(c.id)}>
    <span class="check" data-on=${String(on)} aria-hidden="true"><${Icon} name="check" stroke=${3} /></span>
    <${Avatar} person=${c} />
    <span class="grow stack" style="--gap:2px">
      <span class="title clamp1 wrap-any">${name}</span>
      <span class=${`subline clamp1 wrap-any${!prog ? " cb-as-free" : ""}`}>
        ${same && html`<${Icon} name="circle-check" size=${14} class="cb-as-same" />`}${sub}
      </span>
    </span>
  </button>`;
}

/**
 * Ce que verra le premier élève coché, ce que ça remplace, et ce qui se passe pour les autres.
 * @param {{ t: Program, first: Client|null, n: number, preview: { upcoming: Upcoming[], souple: boolean }|null, prog: Program|null,
 *   again: Client[], word: string }} props
 */
function Summary({ t, first, n, preview, prog, again, word }) {
  if (!first) {
    return html`<section class="card cb-as-sum is-empty" aria-labelledby="cb-as-sum-t">
      <h2 class="h3" id="cb-as-sum-t">Aperçu</h2>
      <p class="sub small">Coche un ${word} pour voir ses prochaines séances avec ce programme.</p>
    </section>`;
  }
  const up = preview ? preview.upcoming : [];
  const others = n - 1;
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
      : html`<p class="sub small">${programSummary(t)}, à partir de sa prochaine séance.</p>`}
    <ul class="cb-as-facts">
      <li><${Icon} name="repeat" size=${16} />
        <span>${prog ? html`Remplace <span class="wrap-any">${quote(prog.name)}</span>. Son historique reste intact.` : "Aucun programme en cours pour l'instant."}</span></li>
      <li><${Icon} name="message-circle" size=${16} /><span>Un message dans l'app lui annonce le changement.</span></li>
      ${others > 0 && html`<li><${Icon} name="users" size=${16} /><span>Et ${studentsLabel(others, word)} de plus, chacun à partir de sa prochaine séance.</span></li>`}
    </ul>
    ${again.length > 0 && html`<${Notice} tone="warn" icon="triangle-alert">
      ${joinFr(again.map(c => c.firstName))} ${again.length > 1 ? "suivent" : "suit"} déjà ce programme : une copie neuve remplacera la ${again.length > 1 ? "leur" : "sienne"}, réglages propres compris (charges, alternatives, jours).
    <//>`}
  </section>`;
}
