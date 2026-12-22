// @ts-check
/* « À traiter » sur grand écran : aperçu de l'élève de la carte choisie (état, séance en direct, semaine, deux
   tendances) et contexte de la carte (fil + réponse, détail d'une décision, d'un bilan ou d'un paiement). */
import { html, useMemo } from "../../lib/html.js";
import { motOf, leMot } from "../../lib/elision.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDM, fmtShort } from "../../lib/dates.js";
import { signed, eur } from "../../lib/format.js";
import { useWorld } from "../../lib/store.js";
import { clientOf, agendaFor, draftFor, todayFor, doneOf, programProgress, todayOf, decisionTitle, todayTitle, planWords, shownName, absenceKnown, freshCheckin, sessionsSaid, coachDecision } from "../../engine/index.js";
import { Avatar, Button, Status } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { LiveSession, WeekStrip, decIcon } from "./client-today.js";
import { MiniTrends } from "./client-trends.js";
import { ThreadList } from "./client-thread.js";
import { useReply, sendForCard, CardContext, undoSend, aiForCard, sentToast } from "./queue-reply.js";
import { useAskedDay } from "./reply-move.js";
import { stateOf, fullName, firstNameOf } from "./queue-data.js";
import { cardMeta, visibleActions, isWriting, intentOf, LEVEL_LABEL, withoutLabel, asSeenBy, detailWithout, progressText, withProgress, sameText, keepUnits, deNom, sessionsIn } from "./queue-logic.js";
import { decisionsOfCard, openPath, toCall } from "./queue-card.js";
import { CallButton } from "../shared/call.js";
import { phoneOf } from "../../lib/phone.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {Card["actions"][number]} CardAction */

/**
 * Aperçu de l'élève (colonne du milieu).
 * @param {{ w: World, card: Card, now: number, base: string }} props
 */
export function QueuePreview({ w, card, now, base }) {
  const nav = useNav();
  const c = clientOf(w, card.clientId);
  const ag = useMemo(() => (c ? agendaFor(w, c.id, now) : null), [w, card.clientId, Math.floor(now / 60000)]);
  const plan = useMemo(() => (c ? todayFor(w, c.id, now) : null), [w, card.clientId, Math.floor(now / 60000)]);
  if (!c) return null;
  if (sessionsIn(card).length) return html`<div class="ca-nosel"><${Icon} name="calendar-x" /><span class="small sub">${card.title}. Règle-les d'un geste à droite, ou vois-les une par une pour ouvrir chaque ${motOf(w)}.</span></div>`;
  const st = stateOf(w, c.id, now);
  const live = st.label === "En séance";
  // Avancement du programme (« Semaine 1 sur 6 ») à la place du compteur du moteur, comme dans la fiche.
  const detail = keepUnits(withProgress(detailWithout(st.detail, st.sentence), progressText(programProgress(w, c.id, now), todayOf(c, now))));
  // L'état répète la carte choisie (même phrase à droite) : on ne garde que le statut et le détail.
  const sentence = withoutLabel(st.sentence, st.label);
  const same = sameText(sentence, card.title);
  const planIcon = !plan ? "dumbbell" : plan.kind === "faite" ? "circle-check" : plan.kind === "repos" ? "moon" : "dumbbell";
  const planTone = !plan ? "" : plan.kind === "repos" ? "neutral" : plan.kind === "faite" ? "ok" : "";
  return html`<div class="ca-prev stack" style="--gap:16px">
    <div class="ca-prev-head">
      <${Avatar} person=${c} size="l" presence=${live ? "live" : null} />
      <div class="grow stack" style="--gap:2px">
        <span class="h3 wrap-any">${fullName(c)}</span>
        <span class="small sub wrap-any">${[c.goal && c.goal.label, LEVEL_LABEL[c.level]].filter(Boolean).join(" · ")}</span>
      </div>
      <${Button} kind="secondary" iconRight="chevron-right" onClick=${() => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(c.id)}`); }}>Ouvrir la fiche<//>
    </div>
    <div class=${`card pad ca-state t-${st.tone}`}>
      <div class="between" style="align-items:flex-start">
        ${same ? html`<p class="small sub wrap-any ca-state-d">${detail || "Voir le détail à droite."}</p>` : html`<p class="ca-state-s wrap-any">${sentence}</p>`}
        <${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />
      </div>
      ${!same && detail && html`<p class="small sub wrap-any">${detail}</p>`}
    </div>
    ${live ? html`<div class="card pad"><${LiveSession} w=${w} client=${c} now=${now} limit=${5} /></div>`
      : plan && html`<div class="ca-plan">
          <span class=${`tile ${planTone}`} aria-hidden="true"><${Icon} name=${planIcon} /></span>
          <div class="grow stack" style="--gap:2px">
            <span class="strong wrap-any">${plan.kind === "faite" ? `Séance faite aujourd'hui : ${plan.name || "séance"}` : plan.kind === "seance" ? (plan.agenda.today.kind === "seance" ? todayTitle(plan.agenda.today, plan.date, plan.agenda.next) : `Prévu aujourd'hui : ${plan.name || "séance"}`) : plan.agenda.today.paused ? todayTitle(plan.agenda.today, plan.date, plan.agenda.next) : plan.sick ? "Malade : repos aujourd'hui" : "Repos aujourd'hui"}</span>
            ${plan.kind === "seance" && html`<span class="small sub">${plan.setsDone ? doneOf(plan.setsDone, plan.setsPlanned, "série") : planWords(plan) || `${plan.setsPlanned} ${plan.setsPlanned > 1 ? "séries prévues" : "série prévue"}`}</span>`}
          </div>
        </div>`}
    ${ag && html`<div class="stack" style="--gap:8px"><span class="ca-h4">Cette semaine</span><${WeekStrip} ag=${ag} known=${(/** @type {string} */ k) => absenceKnown(w, c.id, k)} /></div>`}
    <${MiniTrends} w=${w} client=${c} now=${now} />
  </div>`;
}

/**
 * Détail d'une décision à approuver (une ou plusieurs hausses).
 * @param {{ w: World, card: Card }} props
 */
function DecisionDetail({ w, card }) {
  const ids = card.ref && Array.isArray(card.ref.decisionIds) ? card.ref.decisionIds : card.ref && card.ref.decisionId ? [card.ref.decisionId] : [];
  const list = (w.decisions || []).filter(d => d && ids.includes(d.id)).map(d => coachDecision(w, d));
  if (!list.length) return null;
  return html`<ul class="list plain">
    ${list.map(d => html`<li key=${d.id} class="row ca-receipt">
      <span class="tile" aria-hidden="true"><${Icon} name=${decIcon(d.kind)} /></span>
      <span class="grow stack" style="--gap:3px"><span class="title wrap-any">${decisionTitle(d)}</span>
        <span class="subline wrap-any">${asSeenBy(d.why, firstNameOf(w, d.clientId))}</span>
        ${d.rule && html`<span class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${d.rule}</span></span>`}</span>
    </li>`)}
  </ul>`;
}

/**
 * Détail d'un bilan (chiffres clés) avant d'ouvrir le parcours.
 * @param {{ w: World, card: Card, now: number }} props
 */
function BilanDetail({ w, card, now }) {
  const ids = card.ref && Array.isArray(card.ref.checkinIds) ? card.ref.checkinIds : card.ref && card.ref.checkinId ? [card.ref.checkinId] : [];
  const list = (w.checkins || []).filter(x => x && ids.includes(x.id));
  return html`<ul class="list plain">
    ${list.slice(0, 8).map(chk => {
      const c = clientOf(w, chk.clientId);
      // Les mêmes chiffres que le bilan ouvert, sans ce que l'élève ne partage pas (VE-10, VE-13).
      const m = freshCheckin(w, chk, now).metrics || /** @type {any} */ ({});
      const k = (c && c.consent) || /** @type {any} */ ({});
      const bits = [sessionsSaid(m)];
      if (k.corps !== false && Number.isFinite(m.weightAvg) && Number.isFinite(m.weightPrevAvg)) bits.push(`poids ${signed(Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10)} kg`);
      if (Array.isArray(m.prs) && m.prs.length) bits.push(`${m.prs.length} record${m.prs.length > 1 ? "s" : ""}`);
      return html`<li key=${chk.id} class="row">
        <${Avatar} person=${c} size="s" />
        <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${firstNameOf(w, chk.clientId)} · semaine du ${fmtDM(chk.week)}</span>
          <span class="subline wrap-any">${bits.join(" · ")}${chk.answers ? " · réponses reçues" : ""}</span></span>
      </li>`;
    })}
  </ul>`;
}

/**
 * Contexte de la carte (colonne de droite) : réponse en ligne, détail, actions.
 * @param {{ w: World, card: Card, now: number, base: string, onAction: (card: Card, a: CardAction) => void }} props
 */
export function QueueContext({ w, card, now, base, onAction }) {
  const acts = visibleActions(card);
  const writer = acts.find(a => isWriting(a.id)) || null;
  const meta = cardMeta(card);
  const others = acts.filter(a => a !== writer);
  const c = clientOf(w, card.clientId);
  const first = shownName(w, card.clientId) || "ton élève";
  const held = sessionsIn(card);
  // Une décision : son « pourquoi » est dans le détail juste en dessous, une seule fois.
  const hasDetail = card.type === "decision" && decisionsOfCard(w, card).length > 0;
  return html`<div class="ca-ctxcol stack" style="--gap:14px">
    <div class="stack" style="--gap:6px">
      <div class="hstack" style="--gap:8px"><${Status} tone=${meta.tone} icon=${meta.icon} label=${meta.label} /></div>
      <h2 class="h3 wrap-any ca-ctx-title">${card.title}</h2>
      ${card.type !== "question" && !hasDetail && html`<p class="small sub wrap-any" style="margin:0">${card.why}</p>`}
    </div>
    ${card.type === "decision" && html`<${DecisionDetail} w=${w} card=${card} />`}
    ${card.type === "bilan" && html`<${BilanDetail} w=${w} card=${card} now=${now} />`}
    ${card.type === "question" && html`<${CardContext} w=${w} card=${card} now=${now} />`}
    ${held.length > 0 && html`<ul class="list plain">
      ${held.map(x => html`<li key=${x.id} class="row">
        <${Avatar} person=${clientOf(w, x.clientId)} size="s" />
        <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${firstNameOf(w, x.clientId)}</span><span class="subline">${fmtShort(x.date)}</span></span>
      </li>`)}
    </ul>`}
    ${(card.type === "securite" || card.type === "decrochage" || card.type === "bravo") && c && html`<div class="stack" style="--gap:8px">
      <span class="ca-h4">Derniers échanges</span>
      <div class="ca-thread-mini"><${ThreadList} w=${w} client=${c} now=${now} limit=${5} /></div>
    </div>`}
    ${writer && html`<${InlineReply} key=${`${card.id}:${writer.id}`} w=${w} card=${card} actionId=${writer.id} now=${now} first=${first} />`}
    ${(others.length > 0 || (toCall(card) && !!phoneOf(c))) && html`<div class="ca-acts">
      ${toCall(card) && html`<${CallButton} person=${c} name=${first} class="ca-act" />`}
      ${others.map(a => html`<button type="button" key=${a.id} class=${`btn ${a.primary ? "primary" : a.id === "plus_tard" ? "ghost" : "secondary"} ca-act`}
        onClick=${() => onAction(card, a)}>${a.label}</button>`)}
    </div>`}
    ${card.type === "activite" && card.ref && card.ref.kind === "paiement" && html`<p class="xs muted">${eur(card.ref.amount)}${card.ref.cardIds ? " au total" : ""} · ${card.ref.to && card.ref.to !== card.ref.date ? `échéances du ${fmtDM(card.ref.date)} au ${fmtDM(card.ref.to)}` : `échéance du ${fmtDM(card.ref.date)}`}</p>`}
    ${card.type !== "bilan" && !held.length && html`<button type="button" class="ca-link" onClick=${() => onAction(card, { id: "ouvrir", label: "Ouvrir" })}>
      ${openPath(card, base).includes("/bilans") ? "Ouvrir le bilan" : `Tout voir dans la fiche ${deNom(first)}`}</button>`}
  </div>`;
}

/**
 * Réponse en ligne liée à une carte (colonne de contexte).
 * @param {{ w: World, card: Card, actionId: string, now: number, first: string }} props
 */
function InlineReply({ w, card, actionId, now, first }) {
  const toast = useToast();
  const given = useMemo(() => draftFor(w, card, now), [card.id]);
  const aiAllowed = aiForCard(card), day = useAskedDay({ w, card, now, draft: given });
  const r = useReply({
    w, clientId: card.clientId, now, intent: intentOf(actionId), draft: day.draft, card, aiAllowed, follow: !!day.key, ctxKey: day.key, rows: 4,
    sendLabel: actionId === "feliciter" ? "Envoyer le bravo" : actionId === "relancer" ? "Envoyer la relance" : "Envoyer", label: `Message à ${first}`,
    onSend: p => {
      const token = sendForCard(card, actionId, p, first);
      if (!token) { toast("Rien n'a été envoyé : écris un message d'abord.", { tone: "danger" }); return false; }
      haptic("success");
      toast(sentToast(w, card, actionId, first, p), { tone: "ok", undo: () => undoSend(w, token, card.clientId, p) });
      return true;
    },
  });
  return html`<div class="card pad ca-composer stack" style="--gap:10px">
    ${!r.recording && day.body}
    ${r.body}
    ${r.footer}
  </div>${day.sheet}`;
}

/**
 * Repli : rien de sélectionné, ou file vide (seuls les bilans peuvent rester).
 * @param {{ empty?: boolean, bilans?: number }} props
 */
export function NothingSelected({ empty = false, bilans = 0 }) {
  const w = useWorld();
  if (!empty) return html`<div class="ca-nosel"><${Icon} name="inbox" /><span class="small sub">${`Choisis un sujet à gauche pour voir ${leMot(motOf(w))} et répondre sans quitter la file.`}</span></div>`;
  return html`<div class="ca-nosel"><${Icon} name="circle-check" />
    <span class="strong">${bilans ? "Plus aucun sujet en attente." : "Rien à ouvrir pour l'instant."}</span>
    <span class="small sub">${bilans ? `Il reste ${bilans > 1 ? `${bilans} bilans` : "un bilan"} à valider : ouvre le bandeau des bilans, à gauche.` : "Les nouveaux sujets arriveront ici, au fil de la journée."}</span></div>`;
}
