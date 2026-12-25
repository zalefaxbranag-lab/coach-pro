// @ts-check
/* « Aujourd'hui » sur grand écran : le sujet choisi, entier, avec sa réponse ou ses boutons (on ne quitte pas la liste), et
   à côté la semaine de l'élève, pour décider sans ouvrir sa fiche. */
import { html, useMemo } from "../../lib/html.js";
import { tonMot } from "../../lib/elision.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtDM, fmtShort } from "../../lib/dates.js";
import { signed, eur } from "../../lib/format.js";
import { clientOf, agendaFor, draftFor, todayFor, doneOf, programProgress, todayOf, decisionTitle, todayTitle, planWords, shownName, absenceKnown, freshCheckin, sessionsSaid, coachDecision } from "../../engine/index.js";
import { Avatar, Button } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { LiveSession, WeekStrip, decIcon } from "./client-today.js";
import { MiniTrends } from "./client-trends.js";
import { ThreadList } from "./client-thread.js";
import { useReply, sendForCard, CardContext, undoSend, aiForCard, sentToast } from "./queue-reply.js";
import { useAskedDay } from "./reply-move.js";
import { stateOf, firstNameOf } from "./queue-data.js";
import { cardMeta, gesturesOf, isWriting, intentOf, withoutLabel, asSeenBy, detailWithout, progressText, withProgress, sameText, keepUnits, sessionsIn, crowdIn } from "./queue-logic.js";
import { decisionsOfCard, sayOf, CardFace, CardWhen, CardWhy, CardButtons, CardMore } from "./queue-card.js";
import { CallButton } from "../shared/call.js";
import { phoneOf } from "../../lib/phone.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {Card["actions"][number]} CardAction */

/**
 * Où en est cette personne : sa séance en direct ou celle du jour, sa semaine, deux tendances. Son état n'est redit que
 * s'il ajoute quelque chose au sujet choisi.
 * @param {{ w: World, card: Card, now: number, base: string }} props
 */
export function QueuePreview({ w, card, now }) {
  const c = clientOf(w, card.clientId);
  const ag = useMemo(() => (c ? agendaFor(w, c.id, now) : null), [w, card.clientId, Math.floor(now / 60000)]);
  const plan = useMemo(() => (c ? todayFor(w, c.id, now) : null), [w, card.clientId, Math.floor(now / 60000)]);
  if (!c || crowdIn(card)) return null;
  const st = stateOf(w, c.id, now), live = st.label === "En séance";
  // Avancement du programme (« Semaine 1 sur 6 ») à la place du compteur du moteur, comme dans la fiche.
  const detail = keepUnits(withProgress(detailWithout(st.detail, st.sentence), progressText(programProgress(w, c.id, now), todayOf(c, now))));
  // Le sujet choisi dit déjà cet état : on ne garde que le détail.
  const sentence = withoutLabel(st.sentence, st.label), same = sameText(sentence, card.title) || st.label === cardMeta(card).label || st.tone === "danger" || (st.tone === "warn" && card.type === "decrochage");
  const done = !!plan && plan.kind === "faite", off = !!plan && plan.kind === "repos";
  return html`<div class="ca-prev stack" style="--gap:20px">
    <div class="stack" style="--gap:4px">
      <h2 class="ca-h4">Sa semaine</h2>
      ${(!same || detail) && html`<p class="small sub wrap-any" style="margin:0">${same ? detail : sentence}</p>`}
    </div>
    ${ag && html`<${WeekStrip} ag=${ag} known=${(/** @type {string} */ k) => absenceKnown(w, c.id, k)} />`}
    ${live ? html`<${LiveSession} w=${w} client=${c} now=${now} limit=${5} />`
      : plan && html`<div class="ca-plan">
          <span class=${`tile ${done ? "ok" : off ? "neutral" : ""}`} aria-hidden="true"><${Icon} name=${done ? "circle-check" : off ? "moon" : "dumbbell"} /></span>
          <div class="grow stack" style="--gap:2px">
            <span class="strong wrap-any">${done ? `Séance faite aujourd'hui : ${plan.name || "séance"}` : plan.kind === "seance" ? (plan.agenda.today.kind === "seance" ? todayTitle(plan.agenda.today, plan.date, plan.agenda.next) : `Prévu aujourd'hui : ${plan.name || "séance"}`) : plan.agenda.today.paused ? todayTitle(plan.agenda.today, plan.date, plan.agenda.next) : plan.sick ? "Malade : repos aujourd'hui" : "Repos aujourd'hui"}</span>
            ${plan.kind === "seance" && html`<span class="small sub">${plan.setsDone ? doneOf(plan.setsDone, plan.setsPlanned, "série") : planWords(plan) || `${plan.setsPlanned} ${plan.setsPlanned > 1 ? "séries prévues" : "série prévue"}`}</span>`}
          </div>
        </div>`}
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
 * Le sujet choisi, entier : qui, quoi, le détail, et le geste (la réponse déjà prête s'il s'agit d'écrire).
 * @param {{ w: World, card: Card, now: number, base: string, onAction: (card: Card, a: CardAction) => void, onLater?: (card: Card, until: number) => void }} props
 */
export function QueueContext({ w, card, now, base, onAction, onLater = () => {} }) {
  const nav = useNav();
  const c = clientOf(w, card.clientId), first = shownName(w, card.clientId) || tonMot(w);
  const g = gesturesOf(card, !!phoneOf(c)), held = sessionsIn(card), { name, say } = sayOf(w, card);
  const writer = g.main && isWriting(g.main.id) ? g.main : null;
  // Une décision : son « pourquoi » est dans le détail juste en dessous, une seule fois.
  const hasDetail = card.type === "decision" && decisionsOfCard(w, card).length > 0;
  return html`<div class="ca-ctxcol stack" style="--gap:16px">
    <div class="ca-dhead">
      <${CardFace} w=${w} card=${card} size="l" />
      <div class="grow stack" style="--gap:3px">
        <${CardWhen} w=${w} card=${card} now=${now} />
        <h2 class="ca-dname wrap-any">${name}</h2>
        ${!(card.type === "question" && card.ref && card.ref.excerpt) && html`<p class="ca-dsay wrap-any">${say}</p>`}
      </div>
      ${!crowdIn(card) && html`<${Button} kind="secondary" iconRight="chevron-right" onClick=${() => { haptic("tap"); nav.go(`${base}/eleve/${encodeURIComponent(card.clientId)}`); }}>Voir sa fiche<//>`}
      <${CardMore} w=${w} card=${card} first=${first} g=${g} onAction=${onAction} onLater=${onLater} />
    </div>
    ${!hasDetail && html`<div class="stack" style="--gap:8px"><${CardWhy} w=${w} card=${card} now=${now} full=${true} /></div>`}
    ${card.type === "decision" && html`<${DecisionDetail} w=${w} card=${card} />`}
    ${card.type === "bilan" && html`<${BilanDetail} w=${w} card=${card} now=${now} />`}
    ${card.type === "question" && html`<${CardContext} w=${w} card=${card} now=${now} />`}
    ${held.length > 0 && html`<ul class="list plain">
      ${held.map(x => html`<li key=${x.id} class="row">
        <${Avatar} person=${clientOf(w, x.clientId)} size="s" />
        <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${firstNameOf(w, x.clientId)}</span><span class="subline">${fmtShort(x.date)}</span></span>
      </li>`)}
    </ul>`}
    ${card.type === "activite" && card.ref && card.ref.kind === "paiement" && html`<p class="small sub" style="margin:0">${eur(card.ref.amount)}${card.ref.cardIds ? " au total" : ""}, ${card.ref.to && card.ref.to !== card.ref.date ? `échéances du ${fmtDM(card.ref.date)} au ${fmtDM(card.ref.to)}` : `échéance du ${fmtDM(card.ref.date)}`}.</p>`}
    ${writer ? html`<${InlineReply} key=${`${card.id}:${writer.id}`} w=${w} card=${card} actionId=${writer.id} now=${now} first=${first} />
      ${g.second && html`<div class="ca-acts">${g.second === "appeler" ? html`<${CallButton} person=${c} name=${first} />`
        : html`<${Button} kind="secondary" onClick=${() => onAction(card, /** @type {CardAction} */ (g.second))}>${/** @type {CardAction} */ (g.second).label}<//>`}</div>`}`
      : html`<${CardButtons} w=${w} card=${card} first=${first} g=${g} onAction=${onAction} />`}
    ${/* Le geste d'abord : sur un portable, cinq messages le poussaient sous l'écran. */ ""}
    ${(card.type === "securite" || card.type === "decrochage" || card.type === "bravo") && c && html`<div class="stack" style="--gap:8px">
      <span class="ca-h4">Vos derniers messages</span>
      <div class="ca-thread-mini"><${ThreadList} w=${w} client=${c} now=${now} limit=${5} /></div>
    </div>`}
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
    sendLabel: `Envoyer à ${first}`, label: `Message à ${first}`,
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
