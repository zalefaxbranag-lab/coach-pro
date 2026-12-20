// @ts-check
/* Carte de la file « À traiter » et ses actions (un geste, retour immédiat, annulable). */
import { html, useState, useRef, useLayoutEffect } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtAgo } from "../../lib/dates.js";
import { clientOf, resolveCard, draftFor, todayFor } from "../../engine/index.js";
import { alternativesFor, getExercise } from "../../domain/exercises.js";
import { zoneLabel } from "../../domain/zones.js";
import { Avatar, Badge, Status, Notice, Empty } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { metaOf, visibleActions, isWriting, actionToast, cut } from "./queue-logic.js";
import { firstNameOf, reducedMotion } from "./queue-data.js";
import { ReplySheet } from "./queue-reply.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {Card["actions"][number]} CardAction */

/** Décision liée à une carte (règle, données), ou null. @param {World} w @param {Card} card */
export function decisionOfCard(w, card) {
  const ref = card.ref || {};
  const id = ref.decisionId || (Array.isArray(ref.decisionIds) ? ref.decisionIds[0] : null);
  return id ? (w.decisions || []).find(d => d && d.id === id) || null : null;
}

/** Lien de l'action « ouvrir » d'une carte. @param {Card} card @param {string} base */
export function openPath(card, base) {
  const ref = card.ref || {};
  if (card.type === "bilan") return ref.checkinId ? `${base}/bilans?id=${encodeURIComponent(ref.checkinId)}` : `${base}/bilans`;
  const tab = card.type === "securite" && ref.kind === "sante" ? "?tab=sante" : card.type === "securite" && ref.kind === "perte" ? "?tab=tendances" : card.type === "question" ? "?tab=fil" : "";
  return `${base}/eleve/${encodeURIComponent(card.clientId)}${tab}`;
}

/**
 * Actions des cartes : feuilles (répondre, changer l'exercice), sortie animée (≤ 180 ms), toast « Annuler ».
 * @param {{ w: World, now: number, base: string }} o
 */
export function useCardActions({ w, now, base }) {
  const nav = useNav();
  const toast = useToast();
  const [reply, setReply] = useState(/** @type {{card: Card, actionId: string, draft: string}|null} */ (null));
  const [swap, setSwap] = useState(/** @type {Card|null} */ (null));
  const [leaving, setLeaving] = useState(/** @type {Set<string>} */ (new Set()));

  /** @param {string} id @param {boolean} on */
  const mark = (id, on) => setLeaving(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });

  /** @param {Card} card @param {string} actionId @param {any} [payload] */
  const resolveNow = (card, actionId, payload) => {
    const t = Date.now();
    const first = firstNameOf(w, card.clientId);
    const token = store.update(`${metaOf(card.type).label} : ${first}`, x => resolveCard(x, card.id, actionId, t, payload));
    if (!token) { toast("Cette carte vient de changer. Rien n'a été modifié.", { tone: "danger" }); return null; }
    haptic("success");
    toast(actionToast(card, actionId, first), { tone: "ok", undo: () => store.revert(token) });
    return token;
  };
  /** Sortie de la carte puis écriture (sans animation si l'utilisateur préfère). @param {Card} card @param {() => void} fn */
  const leaveThen = (card, fn) => {
    if (reducedMotion()) { fn(); return; }
    mark(card.id, true);
    setTimeout(() => { fn(); mark(card.id, false); }, 170);
  };
  /** @param {Card} card @param {CardAction} a */
  const run = (card, a) => {
    haptic("tap");
    if (isWriting(a.id)) { setReply({ card, actionId: a.id, draft: draftFor(w, card, Date.now()) }); return; }
    if (a.id === "remplacer") { setSwap(card); return; }
    if (a.id === "ouvrir") { nav.go(openPath(card, base)); return; }
    leaveThen(card, () => { resolveNow(card, a.id); });
  };

  const sheets = html`
    ${reply && html`<${ReplySheet} key=${`${reply.card.id}:${reply.actionId}`} w=${w} card=${reply.card} actionId=${reply.actionId} now=${now}
      draft=${reply.draft} onClose=${() => setReply(null)} onDone=${() => setReply(null)} />`}
    ${swap && html`<${SwapSheet} w=${w} card=${swap} now=${now} onClose=${() => setSwap(null)}
      onPick=${(/** @type {{itemId: string, toExerciseId: string}} */ p) => { const c = swap; setSwap(null); leaveThen(c, () => { resolveNow(c, "remplacer", p); }); }} />`}`;
  return { run, leaving, sheets };
}

/**
 * Feuille « Changer l'exercice » (douleur pendant une séance) : alternatives qui ménagent la zone.
 * @param {{ w: World, card: Card, now: number, onClose: () => void, onPick: (p: {itemId: string, toExerciseId: string}) => void }} props
 */
function SwapSheet({ w, card, now, onClose, onPick }) {
  const first = firstNameOf(w, card.clientId);
  const zone = card.ref && card.ref.zone;
  const plan = todayFor(w, card.clientId, now);
  const items = plan ? plan.items.filter(it => it.exerciseId && it.done < it.sets.length) : [];
  const hit = zone ? items.filter(it => Array.isArray(it.zones) && it.zones.includes(zone)) : [];
  const list = (hit.length ? hit : items).slice(0, 4);
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Changer l'exercice de ${first}`}>
    <div class="stack ca-scope" style="--gap:14px">
      ${zone && html`<p class="small sub" style="margin:0">Alternatives qui ménagent ${zoneLabel(zone).toLowerCase()}. ${first} voit le changement tout de suite dans sa séance.</p>`}
      ${!list.length && html`<${Empty} icon="dumbbell" title="Plus d'exercice à changer" text="La séance est presque finie : écris-lui plutôt un mot." />`}
      ${list.map(it => {
        const alts = alternativesFor(it.exerciseId, zone ? [zone] : [], 4);
        return html`<section key=${it.itemId} class="stack" style="--gap:8px">
          <div class="between"><span class="strong clamp1">${it.sub ? it.sub.toName : it.name}</span><span class="xs muted">${it.done} ${it.done > 1 ? "séries faites" : "série faite"} sur ${it.sets.length}</span></div>
          ${alts.length ? html`<div class="list">
            ${alts.map(e => html`<button type="button" key=${e.id} class="row ca-swap" onClick=${() => { haptic("tap"); onPick({ itemId: it.itemId, toExerciseId: e.id }); }}>
              <span class="tile ok" aria-hidden="true"><${Icon} name="repeat" /></span>
              <span class="grow stack" style="--gap:2px"><span class="title clamp1">${e.name}</span>
                <span class="subline clamp1">${(e.zones || []).length ? `Sollicite : ${e.zones.map(z => zoneLabel(z).toLowerCase()).join(", ")}` : "Sans zone sensible"}</span></span>
              <${Icon} name="chevron-right" class="chev" />
            </button>`)}
          </div>` : html`<${Notice}>Aucune alternative connue pour cet exercice.<//>`}
        </section>`;
      })}
    </div>
  <//>`;
}

/**
 * Carte de la file. Toucher la carte (hors boutons) ouvre la fiche, ou la sélectionne sur grand écran.
 * @param {{ w: World, card: Card, now: number, live?: boolean, selected?: boolean, fresh?: boolean, leaving?: boolean,
 *   enter?: boolean, onOpen: (card: Card) => void, onAction: (card: Card, a: CardAction) => void, compact?: boolean }} props
 */
export function QueueCard({ w, card, now, live, selected, fresh, leaving, enter, onOpen, onAction, compact }) {
  const c = clientOf(w, card.clientId);
  const meta = metaOf(card.type);
  const [more, setMore] = useState(false);
  const [clipped, setClipped] = useState(false);
  const whyRef = useRef(/** @type {HTMLParagraphElement|null} */ (null));
  useLayoutEffect(() => {
    const el = whyRef.current;
    if (!el || more) return;
    setClipped(el.scrollHeight > el.clientHeight + 2);
  }, [card.why, more, compact]);
  const dec = card.type === "decision" ? decisionOfCard(w, card) : null;
  const acts = visibleActions(card);
  const titleId = `ca-q-${card.id}`;
  const cls = ["ca-qwrap", enter && "ca-enter", leaving && "ca-leave"].filter(Boolean).join(" ");
  const subject = (c && c.firstName) || "l'élève";
  return html`<div class=${cls} data-card=${card.id}>
    <div class="ca-qclip">
      <article class=${`card ca-qcard t-${card.type}${selected ? " selected" : ""}${compact ? " compact" : ""}`} aria-labelledby=${titleId}>
        <div class="ca-qgrid">
          <${Avatar} person=${c} size=${compact ? "s" : "m"} presence=${live ? "live" : null} />
          <div class="ca-qmain">
            <div class="ca-qtop">
              <${Status} tone=${meta.tone} icon=${meta.icon} label=${meta.label} />
              ${fresh && html`<${Badge} tone="solid">Nouveau<//>`}
              <span class="ca-qage xs tnum">${fmtAgo(card.at, now)}</span>
            </div>
            <h2 class="ca-qtitle" id=${titleId}>
              <button type="button" class="ca-hit" onClick=${() => onOpen(card)} aria-current=${selected ? "true" : undefined}
                aria-label=${`${card.title}. ${compact ? "Afficher le détail" : `Ouvrir la fiche de ${subject}`}`}>${card.title}</button>
            </h2>
            <p ref=${whyRef} class=${`ca-qwhy wrap-any${more ? "" : " clamp2"}`}>${card.why}</p>
            ${(clipped || more) && html`<button type="button" class="ca-link ca-more" aria-expanded=${String(more)}
              onClick=${() => { setMore(!more); haptic("tick"); }}>${more ? "voir moins" : "voir plus"}</button>`}
            ${dec && dec.rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${dec.rule}</span></p>`}
          </div>
        </div>
        ${acts.length > 0 && !compact && html`<div class="ca-acts" role="group" aria-label=${`Actions pour ${cut(card.title, 60)}`}>
          ${acts.map(a => (a.id === "plus_tard"
            // « Plus tard » en icône (comme le report d'un e-mail) : les actions tiennent sur une ligne.
            ? html`<button type="button" key=${a.id} disabled=${leaving} class="btn ghost ca-act ca-later"
                aria-label=${`${a.label} : revient demain`} title=${`${a.label} : revient demain`} onClick=${() => onAction(card, a)}><${Icon} name="clock" /></button>`
            : html`<button type="button" key=${a.id} disabled=${leaving}
                class=${`btn ${a.primary ? "primary" : "secondary"} ca-act`}
                onClick=${() => onAction(card, a)}>${a.label}</button>`))}
        </div>`}
      </article>
    </div>
  </div>`;
}

/** Nom d'un exercice (repli « Exercice »). @param {string|undefined} id */
export const exLabel = id => (getExercise(id) || { name: "Exercice" }).name;
