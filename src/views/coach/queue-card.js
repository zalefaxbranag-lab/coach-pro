// @ts-check
/* Carte de la file « À traiter » et ses actions (un geste, retour immédiat, annulable). « Plus tard » propose dans 2 h,
   ce soir ou demain matin ; pour une question, jamais au-delà d'une heure avant l'échéance promise. */
import { html, useState, useRef, useLayoutEffect } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtTime, fmtDM, dayKey } from "../../lib/dates.js";
import { clientOf, resolveCard, draftFor, todayFor, guardFor, programFor, coachTzOf, cardDone, tomorrow4h, absenceCharge, sessionCharge, leftLog, daysOf } from "../../engine/index.js";
import { alternativesFor } from "../../domain/exercises.js";
import { zoneLabel } from "../../domain/zones.js";
import { Avatar, Badge, Status, Notice, Empty } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { CallButton } from "../shared/call.js";
import { cardMeta, visibleActions, isWriting, actionToast, cut, questionDue, questionDeadline, laterChoices, ageText, keepUnits, deNom, sessionsIn, endDot } from "./queue-logic.js";
import { firstNameOf } from "./queue-data.js";
import { reducedMotion } from "../../lib/scroll.js";
import { ReplySheet } from "./queue-reply.js";
import { LogSessionSheet } from "./client-today.js";
import { RenewSheet, PaySheet } from "./client-admin.js";
import { RemindSheet, targetOfCard } from "./activity-remind.js";
import { keptText } from "./money-words.js";
import { leMot, motOf } from "../../lib/elision.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {Card["actions"][number]} CardAction */

/**
 * « tu réponds sous 24 h en semaine, il te reste 27 h » : une virgule plutôt qu'un point médian (sur iPhone la ligne se
 * coupe, et « · reste 27 h » commençait la deuxième ligne) ; le reste ne se coupe jamais. @param {string} t
 */
function dueText(t) {
  const i = t.lastIndexOf(" · ");
  if (i < 0) return keepUnits(t);
  return html`${keepUnits(t.slice(0, i))}, <span class="ca-nw">${keepUnits(t.slice(i + 3))}</span>`;
}

/** Décision liée à une carte (règle, données), ou null. @param {World} w @param {Card} card */
export function decisionOfCard(w, card) {
  const ref = card.ref || {};
  const id = ref.decisionId || (Array.isArray(ref.decisionIds) ? ref.decisionIds[0] : null);
  return id ? (w.decisions || []).find(d => d && d.id === id) || null : null;
}

/** Toutes les décisions d'une carte (une, ou plusieurs hausses). @param {World} w @param {Card} card */
export function decisionsOfCard(w, card) {
  const ref = card.ref || {};
  const ids = Array.isArray(ref.decisionIds) ? ref.decisionIds : ref.decisionId ? [ref.decisionId] : [];
  return (w.decisions || []).filter(d => d && ids.includes(d.id));
}

/**
 * « Nouveau cycle » d'une carte de fin de programme : l'écran d'assignation, élève présélectionné.
 * @param {World} w @param {Card} card @param {string} base @returns {string|null}
 */
export function newCyclePath(w, card, base) {
  // Chemin du contrat (K7 : `ref.assignPath` = « #/coach/assigner/… ») ramené à la base de l'espace ; sinon, calculé ici.
  const ap = card.ref && typeof /** @type {any} */ (card.ref).assignPath === "string" ? /** @type {any} */ (card.ref).assignPath : "";
  const m = /^#?\/coach(\/assigner\/[^\s]+)$/.exec(ap);
  if (m) return `${base}${m[1]}`;
  const p = programFor(w, card.clientId);
  if (!p) return null;
  return `${base}/assigner/${encodeURIComponent(p.templateId || p.id)}?eleve=${encodeURIComponent(card.clientId)}&cycle=1`;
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
 * @param {{ w: World, now: number, base: string, onSplit?: (card: Card) => void }} o  onSplit : « Une par une » (séances en
 *   présentiel pas notées)
 */
export function useCardActions({ w, now, base, onSplit }) {
  const nav = useNav();
  const toast = useToast();
  const [reply, setReply] = useState(/** @type {{card: Card, actionId: string, draft: string}|null} */ (null));
  const [swap, setSwap] = useState(/** @type {Card|null} */ (null));
  const [logFor, setLogFor] = useState(/** @type {{card: Card, date: string}|null} */ (null));
  const [renew, setRenew] = useState(/** @type {Card|null} */ (null));
  const [paying, setPaying] = useState(/** @type {Card|null} */ (null));
  const [remind, setRemind] = useState(/** @type {import("./activity-remind.js").RemindTarget|null} */ (null));
  const [later, setLater] = useState(/** @type {Card|null} */ (null));
  const [leaving, setLeaving] = useState(/** @type {Set<string>} */ (new Set()));

  /** @param {string} id @param {boolean} on */
  const mark = (id, on) => setLeaving(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });

  /** @param {Card} card @param {string} actionId @param {any} [payload] @param {string} [said] texte du toast */
  const resolveNow = (card, actionId, payload, said) => {
    const t = Date.now();
    const first = firstNameOf(w, card.clientId);
    const decs = card.type === "decision" ? decisionsOfCard(w, card) : [];
    const token = store.update(`${cardMeta(card).label} : ${first}`, x => resolveCard(x, card.id, actionId, t, payload));
    if (!token) { toast("Cette carte vient de changer. Rien n'a été modifié.", { tone: "danger" }); return null; }
    haptic("success");
    toast(said || actionToast(card, actionId, first, decs), { tone: "ok", undo: () => store.revert(token) });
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
    // Relancer un paiement ou un forfait : la même feuille que l'écran Activité (dans l'app, WhatsApp ou SMS).
    if (a.id === "relancer") { const t = targetOfCard(w, card, Date.now()); if (t) { setRemind(t); return; } }
    if (isWriting(a.id)) { setReply({ card, actionId: a.id, draft: draftFor(w, card, Date.now()) }); return; }
    if (a.id === "remplacer") { setSwap(card); return; }
    if (a.id === "ouvrir") { nav.go(openPath(card, base)); return; }
    if (a.id === "une_par_une") { if (onSplit) onSplit(card); return; }
    if (a.id === "nouveau_cycle") { const to = newCyclePath(w, card, base); if (to) nav.go(to); else nav.go(`${base}/programmes`); return; }
    if (a.id === "noter") { setLogFor({ card, date: card.ref && typeof card.ref.date === "string" ? card.ref.date : "" }); return; }
    if (a.id === "renouveler") { setRenew(card); return; }
    // « Marquer payé » : le jour de l'encaissement et le mode de règlement d'abord (aujourd'hui par défaut).
    if (a.id === "paye" && card.ref && card.ref.paymentId) { setPaying(card); return; }
    if (a.id === "plus_tard") { setLater(card); return; }
    // « Pas eu lieu », séance déjà payée : l'argent reste noté, et c'est dit (RC-02).
    const who = clientOf(w, card.clientId), left = card.ref && typeof card.ref.left === "string" ? leftLog(daysOf(w, card.clientId)[card.ref.date]) : null;
    const got = a.id !== "pas_la" || !card.ref || card.ref.kind !== "absence" ? null : left ? sessionCharge(who, left, card.ref.date) : absenceCharge(who, card.ref.date);
    leaveThen(card, () => { resolveNow(card, a.id, undefined, got && got.cashed > 0 ? `Noté : ${left ? "c'était sans toi" : "pas de séance ce jour-là"}. ${keptText(/** @type {any} */ (who), got.cashed, 0, "depuis sa fiche")}` : undefined); });
  };
  /** @param {Card} card @param {number} until */
  const snooze = (card, until) => {
    setLater(null);
    const tz = coachTzOf(w);
    const t = Date.now();
    const when = dayKey(until, tz) === dayKey(t, tz) ? `à ${fmtTime(until, tz)}` : `le ${fmtDM(dayKey(until, tz))} à ${fmtTime(until, tz)}`;
    leaveThen(card, () => { resolveNow(card, "plus_tard", { until }, `Reporté : la carte revient ${when}.`); });
  };

  const renewing = renew ? clientOf(w, renew.clientId) : null;
  const payClient = paying ? clientOf(w, paying.clientId) : null;
  const payment = paying && payClient && payClient.billing ? (payClient.billing.payments || []).find(p => p && p.id === paying.ref.paymentId) || null : null;
  const sheets = html`
    ${reply && html`<${ReplySheet} key=${`${reply.card.id}:${reply.actionId}`} w=${w} card=${reply.card} actionId=${reply.actionId} now=${now}
      draft=${reply.draft} onClose=${() => setReply(null)} onDone=${() => setReply(null)} />`}
    ${swap && html`<${SwapSheet} w=${w} card=${swap} now=${now} onClose=${() => setSwap(null)}
      onPick=${(/** @type {{itemId: string, toExerciseId: string}} */ p) => { const c = swap; setSwap(null); leaveThen(c, () => { resolveNow(c, "remplacer", p); }); }} />`}
    ${logFor && html`<${LogSessionSheet} w=${w} clientId=${logFor.card.clientId} date=${logFor.date} now=${now} onClose=${() => setLogFor(null)}
      onDone=${() => setLogFor(null)} />`}
    ${renewing && html`<${RenewSheet} key=${renewing.id} w=${w} client=${renewing} now=${now} onClose=${() => setRenew(null)} />`}
    ${paying && payClient && payment && html`<${PaySheet} key=${paying.id} w=${w} client=${payClient} payment=${payment} mode="encaisser" now=${now}
      onClose=${() => setPaying(null)} andThen=${(/** @type {World} */ x, /** @type {number} */ t) => cardDone(x, { cardId: paying.ref.cardIds ? paying.ref.cardIds[0] : paying.id, how: "paye" }, t)} />`}
    ${remind && html`<${RemindSheet} target=${remind} onClose=${() => setRemind(null)} />`}
    ${later && html`<${LaterSheet} w=${w} card=${later} onClose=${() => setLater(null)} onPick=${(/** @type {number} */ u) => snooze(later, u)}
      onReply=${() => { const c = later; setLater(null); setReply({ card: c, actionId: "repondre", draft: draftFor(w, c, Date.now()) }); }} />`}`;
  return { run, leaving, sheets };
}

/**
 * Feuille « Plus tard » : dans 2 h, ce soir, demain matin ; pour une question, au plus tard 1 h avant l'échéance promise
 * (et rien si elle tombe dans moins d'une heure : mieux vaut répondre).
 * @param {{ w: World, card: Card, onClose: () => void, onPick: (until: number) => void, onReply: () => void }} props
 */
function LaterSheet({ w, card, onClose, onPick, onReply }) {
  const now = Date.now();
  const tz = coachTzOf(w);
  const deadline = questionDeadline(card, w.coach && /** @type {any} */ (w.coach).replyDelay, tz);
  const choices = laterChoices(now, tz, deadline, tomorrow4h(w, now));
  return html`<${Sheet} open=${true} onClose=${onClose} title="Plus tard">
    <div class="stack ca-scope" style="--gap:12px">
      ${deadline !== null && html`<p class="small sub" style="margin:0">${deadline > now ? `Ta promesse de réponse tombe ${dayKey(deadline, tz) === dayKey(now, tz) ? "" : `le ${fmtDM(dayKey(deadline, tz))} `}à ${fmtTime(deadline, tz)} : la carte revient avant.` : "Ta promesse de réponse est déjà passée."}</p>`}
      ${choices.length ? html`<div class="list">
        ${choices.map(o => html`<button type="button" key=${o.id} class="row" onClick=${() => { haptic("tap"); onPick(o.until); }}>
          <span class="tile neutral" aria-hidden="true"><${Icon} name=${o.id === "promesse" ? "bell" : "clock"} /></span>
          <span class="grow stack" style="--gap:2px"><span class="title">${o.label}</span><span class="subline">${o.sub}</span></span>
          <${Icon} name="chevron-right" class="chev" />
        </button>`)}
      </div>` : html`<${Notice} tone="warn" icon="clock">Moins d'une heure avant ta promesse : réponds maintenant, même en deux mots.<//>`}
      ${deadline !== null && html`<button type="button" class="btn secondary ca-act" onClick=${onReply}>Répondre maintenant</button>`}
    </div>
  <//>`;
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
  const list = (hit.length ? hit : items).slice(0, 4), { ban } = guardFor(clientOf(w, card.clientId), plan); // grossesse, séance douce (ELV-06)
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Changer l'exercice ${deNom(first)}`}>
    <div class="stack ca-scope" style="--gap:14px">
      ${zone && html`<p class="small sub" style="margin:0">Alternatives qui ménagent ${zoneLabel(zone).toLowerCase()}. ${first} voit le changement tout de suite dans sa séance.</p>`}
      ${!list.length && html`<${Empty} icon="dumbbell" title="Plus d'exercice à changer" text="La séance est presque finie : écris-lui plutôt un mot." />`}
      ${list.map(it => {
        const alts = alternativesFor(it.exerciseId, zone ? [zone] : [], ban ? 400 : 4).filter(e => !ban || !ban(e)).slice(0, 4);
        return html`<section key=${it.itemId} class="stack" style="--gap:8px">
          <div class="between"><span class="strong wrap-any">${it.sub ? it.sub.toName : it.name}</span><span class="xs muted">${it.done} ${it.done > 1 ? "séries faites" : "série faite"} sur ${it.sets.length}</span></div>
          ${alts.length ? html`<div class="list">
            ${alts.map(e => html`<button type="button" key=${e.id} class="row ca-swap" onClick=${() => { haptic("tap"); onPick({ itemId: it.itemId, toExerciseId: e.id }); }}>
              <span class="tile ok" aria-hidden="true"><${Icon} name="repeat" /></span>
              <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${e.name}</span>
                <span class="subline wrap-any">${(e.zones || []).length ? `Sollicite : ${e.zones.map(z => zoneLabel(z).toLowerCase()).join(", ")}` : "Sans zone sensible"}</span></span>
              <${Icon} name="chevron-right" class="chev" />
            </button>`)}
          </div>` : html`<${Notice}>Aucune alternative connue pour cet exercice.<//>`}
        </section>`;
      })}
    </div>
  <//>`;
}

/** Cartes où le plus simple est d'appeler : une alerte de santé, un élève qui décroche. @param {{ type: string }} card */
export const toCall = card => card.type === "securite" || card.type === "decrochage";

/**
 * Carte de la file. Toucher la carte (hors boutons) ouvre la fiche, ou la sélectionne sur grand écran.
 * @param {{ w: World, card: Card, now: number, live?: boolean, selected?: boolean, fresh?: boolean, leaving?: boolean,
 *   enter?: boolean, onOpen: (card: Card) => void, onAction: (card: Card, a: CardAction) => void, compact?: boolean }} props
 */
export function QueueCard({ w, card, now, live, selected, fresh, leaving, enter, onOpen, onAction, compact }) {
  const c = clientOf(w, card.clientId);
  const meta = cardMeta(card);
  const [more, setMore] = useState(false);
  const [clipped, setClipped] = useState(false);
  const whyRef = useRef(/** @type {HTMLParagraphElement|null} */ (null));
  useLayoutEffect(() => {
    const el = whyRef.current;
    if (!el || more) return;
    setClipped(el.scrollHeight > el.clientHeight + 2);
  }, [card.why, more, compact]);
  const dec = card.type === "decision" ? decisionOfCard(w, card) : null;
  const all = visibleActions(card);
  const later = !compact ? all.find(a => a.id === "plus_tard") || null : null;
  const acts = all.filter(a => a !== later);
  const due = card.type === "question" ? questionDue(card, w.coach && /** @type {any} */ (w.coach).replyDelay, now, coachTzOf(w)) : null;
  const titleId = `ca-q-${card.id}`;
  const cls = ["ca-qwrap", enter && "ca-enter", leaving && "ca-leave"].filter(Boolean).join(" ");
  const subject = c ? firstNameOf(w, c.id) : leMot(motOf(w));
  // Plusieurs élèves dans une carte (séances en présentiel pas notées) : pas l'avatar d'un seul, et toucher la déplie.
  const group = sessionsIn(card).length > 0;
  const button = (/** @type {typeof acts[0]} */ a) => html`<button type="button" key=${a.id} disabled=${leaving}
    class=${`btn ${a.primary ? "primary" : "secondary"} ca-act`} onClick=${() => onAction(card, a)}>${a.label}</button>`;
  return html`<div class=${cls} data-card=${card.id}>
    <div class="ca-qclip">
      <article class=${`card ca-qcard t-${card.type}${selected ? " selected" : ""}${compact ? " compact" : ""}`} aria-labelledby=${titleId}>
        <div class="ca-qgrid">
          ${group ? html`<span class=${`tile neutral ca-qtile${compact ? " s" : ""}`} aria-hidden="true"><${Icon} name=${meta.icon} /></span>`
            : html`<${Avatar} person=${c} size=${compact ? "s" : "m"} presence=${live ? "live" : null} />`}
          <div class="ca-qmain">
            <div class="ca-qtop">
              <${Status} tone=${meta.tone} icon=${meta.icon} label=${meta.label} />
              ${fresh && html`<${Badge} tone="solid">Nouveau<//>`}
              <span class="ca-qage xs tnum">${ageText(card.at, now, coachTzOf(w))}</span>
              ${later && html`<button type="button" disabled=${leaving} class="ca-later"
                aria-label=${`${later.label} : choisir quand la carte revient`} onClick=${() => onAction(card, later)}><${Icon} name="clock" /></button>`}
            </div>
            <h2 class="ca-qtitle" id=${titleId}>
              <button type="button" class="ca-hit" onClick=${() => onOpen(card)} aria-current=${selected ? "true" : undefined}
                aria-label=${`${endDot(card.title)} ${compact ? "Afficher le détail" : group ? "Les voir une par une" : `Ouvrir la fiche ${deNom(subject)}`}`}>${card.title}</button>
            </h2>
            <p ref=${whyRef} class=${`ca-qwhy wrap-any${more ? "" : " clamp2"}`}>${card.why}</p>
            ${(clipped || more) && html`<button type="button" class="ca-link ca-more" aria-expanded=${String(more)}
              onClick=${() => { setMore(!more); haptic("tick"); }}>${more ? "voir moins" : "voir plus"}</button>`}
            ${dec && dec.rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${dec.rule}</span></p>`}
            ${due && html`<p class=${`ca-due t-${due.tone}`}><${Icon} name=${due.tone === "danger" ? "triangle-alert" : "clock"} /><span>${dueText(due.text)}</span></p>`}
          </div>
        </div>
        ${acts.length > 0 && !compact && html`<div class="ca-acts" role="group" aria-label=${`Actions pour ${cut(card.title, 60)}`}>
          ${acts.slice(0, 1).map(button)}${toCall(card) && html`<${CallButton} person=${c} name=${subject} class="ca-act" />`}${acts.slice(1).map(button)}
        </div>`}
      </article>
    </div>
  </div>`;
}
