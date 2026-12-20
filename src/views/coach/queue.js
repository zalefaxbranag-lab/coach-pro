// @ts-check
/* « À traiter » : la file du jour du coach. Téléphone : une colonne, toucher une carte ouvre la fiche.
   Grand écran : file compacte à gauche (flèches haut/bas), aperçu de l'élève au centre, contexte et réponse à droite. */
import { html, useState, useEffect, useMemo, useRef } from "../../lib/html.js";
import { useWorld } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { dayKey, fmtLong, mondayOf, tsAt, fmtDuration } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { autopilot, allClear, sessionInProgress, clientOf, coachTzOf } from "../../engine/index.js";
import { PageHead, Avatar, Button, Empty, Collapsible } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { wordPlural } from "./shell.js";
import { useClock, queueOf, pendingOf, minuteOf, useWide } from "./queue-data.js";
import { effortOf, effortLabel, splitCount, roundMin, withoutLabel } from "./queue-logic.js";
import { QueueCard, useCardActions } from "./queue-card.js";
import { QueuePreview, QueueContext, NothingSelected } from "./queue-detail.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */

/** @param {{ base: string }} props */
export function QueueView({ base }) {
  const w = useWorld();
  const nav = useNav();
  const now = useClock(w);
  const k = minuteOf(now);
  const rootRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const wide = useWide(rootRef);
  const cards = queueOf(w, now);
  const pending = pendingOf(w, now);
  const hero = pending.length > 0;
  const list = hero ? cards.filter(c => c.type !== "bilan") : cards;
  const effort = effortOf(cards, pending.length);
  const tz = coachTzOf(w);
  const today = dayKey(now, tz);
  const auto = useMemo(() => autopilot(w, tsAt(mondayOf(today), 4, 0, tz), now), [w, k]);
  const clear = useMemo(() => allClear(w, now), [w, k]);
  const live = useMemo(() => new Set([...new Set([...cards.map(c => c.clientId), ...clear.map(x => x.clientId)])].filter(id => sessionInProgress(w, id, now))), [w, k]);
  const actions = useCardActions({ w, now, base });
  const coach = w.coach;
  const word = (coach && coach.word) || "élève";
  const active = (w.clients || []).filter(c => c && (!c.status || c.status === "actif")).length;

  // « Nouveau » : cartes arrivées pendant que l'écran est ouvert (pas au premier affichage, pas après une annulation).
  const seen = useRef(/** @type {Set<string>|null} */ (null));
  const [fresh, setFresh] = useState(/** @type {Set<string>} */ (new Set()));
  const timers = useRef(/** @type {number[]} */ ([]));
  const arriving = seen.current ? cards.filter(c => !(/** @type {Set<string>} */ (seen.current)).has(c.id)).map(c => c.id) : [];
  useEffect(() => {
    if (!seen.current) { seen.current = new Set(cards.map(c => c.id)); return; }
    if (!arriving.length) return;
    for (const id of arriving) seen.current.add(id);
    setFresh(s => new Set([...s, ...arriving]));
    timers.current.push(/** @type {any} */ (setTimeout(() => setFresh(s => { const n = new Set(s); for (const id of arriving) n.delete(id); return n; }), 6000)));
  }, [cards]);
  useEffect(() => () => { for (const t of timers.current) clearTimeout(t); }, []);
  const isFresh = (/** @type {string} */ id) => fresh.has(id) || arriving.includes(id);

  // Sélection (grand écran) : la carte choisie, sinon sa voisine quand elle disparaît.
  const [sel, setSel] = useState(/** @type {string|null} */ (null));
  const lastIdx = useRef(0);
  let selIdx = list.findIndex(c => c.id === sel);
  if (selIdx < 0 && list.length) selIdx = Math.min(lastIdx.current, list.length - 1);
  const selected = selIdx >= 0 ? list[selIdx] : null;
  useEffect(() => { if (selIdx >= 0) lastIdx.current = selIdx; }, [selIdx]);

  /** @param {Card} card */
  const open = card => {
    if (wide) { setSel(card.id); haptic("tick"); return; }
    haptic("tap");
    nav.go(`${base}/eleve/${encodeURIComponent(card.clientId)}`);
  };
  /** @param {KeyboardEvent} e */
  const onKey = e => {
    if (!wide || (e.key !== "ArrowDown" && e.key !== "ArrowUp") || !list.length) return;
    const t = /** @type {HTMLElement|null} */ (e.target);
    if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT")) return;
    e.preventDefault();
    const i = Math.max(0, Math.min(list.length - 1, selIdx + (e.key === "ArrowDown" ? 1 : -1)));
    const next = list[i];
    setSel(next.id);
    const el = /** @type {HTMLElement|null} */ (rootRef.current && rootRef.current.querySelector(`[data-card="${CSS.escape(next.id)}"] .ca-hit`));
    if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: "nearest" }); }
  };

  const long = cap(fmtLong(today));
  return [html`<div class="ca-q ca-scope" ref=${rootRef} key="q">
    <div class="scroll ca-q-list">
      <div class="page">
        <${PageHead} eyebrow=${long} title=${`Bonjour ${(coach && coach.firstName) || ""}`.trim()} />
        <p class="ca-effort tnum">${effortLabel(effort.subjects, effort.seconds)}</p>

        <${AutopilotCard} auto=${auto} onOpen=${() => { haptic("tap"); nav.go(`${base}/gere`); }} />

        ${hero && html`<${HeroBilans} w=${w} n=${pending.length} ids=${pending.map(p => p.clientId)} onStart=${() => { haptic("tap"); nav.go(`${base}/bilans`); }} />`}

        ${list.length ? html`<div class="ca-cards" role="list" aria-label="Sujets à traiter" onKeyDown=${onKey}>
          ${list.map(card => html`<div role="listitem" key=${card.id}><${QueueCard} w=${w} card=${card} now=${now} live=${live.has(card.clientId)}
            selected=${wide && selected !== null && selected.id === card.id} fresh=${isFresh(card.id)} enter=${isFresh(card.id)}
            leaving=${actions.leaving.has(card.id)} compact=${wide} onOpen=${open} onAction=${actions.run} /></div>`)}
        </div>`
        : !hero && html`<div class="card pad-l ca-done-all">
          <${Empty} icon="circle-check" title="Tout est à jour."
            text=${active ? `${active} ${active > 1 ? wordPlural(word) : word} ${active > 1 ? "suivent" : "suit"} leur plan.` : "Invite ton premier élève pour commencer."}
            action=${html`<button type="button" class="ca-link" onClick=${() => nav.go(`${base}/gere`)}>Voir ce que l'app a géré</button>`} />
        </div>`}

        ${clear.length > 0 && html`<div class="ca-clear">
          <${Collapsible} title="Tout roule" count=${clear.length} defaultOpen=${!list.length}>
            <div class="list">
              ${clear.map(x => {
                const c = clientOf(w, x.clientId);
                return html`<button type="button" key=${x.clientId} class="row" onClick=${() => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(x.clientId)}`); }}>
                  <${Avatar} person=${c} size="s" presence=${live.has(x.clientId) ? "live" : null} />
                  <span class="grow stack" style="--gap:2px"><span class="title clamp1">${c ? c.firstName : "Élève"}</span><span class="subline clamp2">${withoutLabel(x.sentence, "Tout roule")}</span></span>
                  <${Icon} name="chevron-right" class="chev" />
                </button>`;
              })}
            </div>
          <//>
        </div>`}
      </div>
    </div>
    ${wide && html`<div class="ca-q-side">
      <div class="scroll ca-q-prev">${selected ? html`<${QueuePreview} w=${w} card=${selected} now=${now} base=${base} />` : html`<${NothingSelected} empty=${!list.length} bilans=${hero ? pending.length : 0} />`}</div>
      ${selected && html`<div class="scroll ca-q-ctx"><${QueueContext} key=${selected.id} w=${w} card=${selected} now=${now} base=${base} onAction=${actions.run} /></div>`}
    </div>`}
  </div>`, html`<div key="sheets" class="ca-scope">${actions.sheets}</div>`];
}

/**
 * « Ce que l'app a géré pour toi » : trois chiffres et le temps gagné (estimation).
 * @param {{ auto: ReturnType<typeof autopilot>, onOpen: () => void }} props
 */
function AutopilotCard({ auto, onOpen }) {
  const figs = auto.byKind.slice(0, 3).map(b => ({ kind: b.kind, ...splitCount(b.label) }));
  const min = roundMin(auto.minutesSaved);
  return html`<button type="button" class="card ca-auto" onClick=${onOpen}
      aria-label=${`Ce que l'app a géré pour toi cette semaine : ${auto.count ? auto.text : "rien pour l'instant."}${min ? ` Environ ${fmtDuration(min)} gagnées, estimation.` : ""}`}>
    <span class="ca-auto-top">
      <span class="tile" aria-hidden="true"><${Icon} name="zap" /></span>
      <span class="grow stack" style="--gap:1px">
        <span class="strong">Ce que l'app a géré pour toi</span>
        <span class="xs muted">${auto.count ? "Cette semaine, sans toi" : "Rien à gérer pour l'instant cette semaine"}</span>
      </span>
      <${Icon} name="chevron-right" class="chev" />
    </span>
    ${min > 0 && html`<span class="ca-auto-saved" aria-hidden="true"><span class="ca-auto-min tnum">≈ ${fmtDuration(min)}</span><span class="small sub">gagnées</span><span class="badge">estimation</span></span>`}
    ${figs.length > 0 && html`<span class="ca-auto-figs" aria-hidden="true">
      ${figs.map(f => html`<span key=${f.kind} class="ca-fig"><span class="mid-num">${f.n}</span><span class="xs sub clamp2">${f.words}</span></span>`)}
    </span>`}
  </button>`;
}

/**
 * Carte héros : les bilans de la semaine à valider.
 * @param {{ w: World, n: number, ids: string[], onStart: () => void }} props
 */
function HeroBilans({ w, n, ids, onStart }) {
  const people = [...new Set(ids)].slice(0, 5).map(id => clientOf(w, id)).filter(Boolean);
  const min = Math.max(1, Math.round(n * 1.5));
  return html`<section class="card hero pad-l ca-hero" aria-labelledby="ca-hero-t">
    <div class="eyebrow" id="ca-hero-t">Bilans de la semaine</div>
    <div class="ca-hero-line"><span class="big-num">${n}</span><span class="ca-hero-txt">à valider · ≈ ${fmtDuration(min)}</span></div>
    <p class="sub ca-hero-p">Chiffres, résumé et brouillon de réponse sont prêts. Tu relis, tu ajustes, tu valides.</p>
    <div class="ca-hero-foot">
      <span class="ca-faces" aria-hidden="true">${people.map(c => html`<${Avatar} key=${c && c.id} person=${c} size="s" />`)}</span>
      <${Button} kind="inverse" size="l" iconRight="arrow-right" onClick=${onStart}>Commencer<//>
    </div>
  </section>`;
}
