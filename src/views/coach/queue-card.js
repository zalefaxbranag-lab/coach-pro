// @ts-check
/* Un sujet d'« Aujourd'hui » et ses gestes (retour immédiat, annulable). Fermé : une ligne (visage, nom, une phrase ; l'autre sujet de la
   même personne : sa phrase seule, en retrait). Ouvert : sa carte, deux lignes de détail, un bouton plein, un second discret, le reste dans « ⋯ ». « Plus tard » y propose dans 2 h, ce
   soir ou demain matin ; pour une question, jamais au-delà d'une heure avant l'échéance promise. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { useNav } from "../../lib/nav.js";
import { haptic } from "../../lib/haptics.js";
import { fmtTime, fmtDM, dayKey, phoneTz } from "../../lib/dates.js";
import { clientOf, resolveCard, draftFor, todayFor, guardFor, programFor, coachTzOf, cardDone, tomorrow4h, absenceCharge, sessionCharge, leftLog, daysOf, zoneLe } from "../../engine/index.js";
import { alternativesFor } from "../../domain/exercises.js";
import { isCareZone, zoneLabel } from "../../domain/zones.js";
import { codeOfTz, homePhone, phoneOf, showPhone, telHref } from "../../lib/phone.js";
import { Avatar, Badge, Button, Notice, Empty } from "../../ui/components.js";
import { More } from "../../ui/more.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { CallButton } from "../shared/call.js";
import { cardMeta, askOf, gesturesOf, gestureLabel, nameless, firstWords, toldIn, isWriting, actionToast, questionDue, questionDeadline, laterChoices, ageText, keepUnits, deNom, crowdIn, endDot, sameText } from "./queue-logic.js";
import { firstNameOf } from "./queue-data.js";
import { reducedMotion } from "../../lib/scroll.js";
import { ReplySheet } from "./queue-reply.js";
import { LogSessionSheet } from "./client-today.js";
import { RenewSheet, PaySheet } from "./client-admin.js";
import { RemindSheet, targetOfCard } from "./activity-remind.js";
import { keptText } from "./money-words.js";
import { tonMot } from "../../lib/elision.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {Card["actions"][number]} CardAction */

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
  const tab = card.type === "securite" && (ref.kind === "sante" || ref.kind === "feu_vert_dit") ? "?tab=sante" : card.type === "securite" && ref.kind === "perte" ? "?tab=tendances" : card.type === "question" ? "?tab=fil" : "";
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
    // Relancer un paiement ou un forfait : la même feuille que l'écran Paiements (dans l'app, WhatsApp ou SMS).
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
    // « Pas eu lieu », séance déjà payée : l'argent reste noté, et c'est dit (RC-02).
    const who = clientOf(w, card.clientId), left = card.ref && typeof card.ref.left === "string" ? leftLog(daysOf(w, card.clientId)[card.ref.date]) : null;
    const got = a.id !== "pas_la" || !card.ref || card.ref.kind !== "absence" ? null : left ? sessionCharge(who, left, card.ref.date) : absenceCharge(who, card.ref.date);
    leaveThen(card, () => { resolveNow(card, a.id, undefined, got && got.cashed > 0 ? `Noté : ${left ? "c'était sans toi" : "pas de séance ce jour-là"}. ${keptText(/** @type {any} */ (who), got.cashed, 0, "depuis sa fiche")}` : undefined); });
  };
  /** « Plus tard » : la carte s'en va, et le toast dit quand elle revient. @param {Card} card @param {number} until */
  const snooze = (card, until) => {
    haptic("tap");
    const tz = coachTzOf(w);
    const t = Date.now();
    const when = dayKey(until, tz) === dayKey(t, tz) ? `à ${fmtTime(until, tz)}` : `le ${fmtDM(dayKey(until, tz))} à ${fmtTime(until, tz)}`;
    leaveThen(card, () => { resolveNow(card, "plus_tard", { until }, `Reporté : ce sujet revient ${when}.`); });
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
    ${remind && html`<${RemindSheet} target=${remind} onClose=${() => setRemind(null)} />`}`;
  return { run, snooze, leaving, sheets };
}

/**
 * « Plus tard », dans « ⋯ » : un toucher suffit (« Revoir ce soir »). Une question revient au plus tard 1 h avant l'échéance
 * promise ; s'il reste moins d'une heure, la ligne le dit au lieu de proposer.
 * @param {World} w @param {Card} card @param {(card: Card, until: number) => void} snooze @returns {import("../../ui/screen.js").MenuItem[]}
 */
function laterItems(w, card, snooze) {
  const now = Date.now(), tz = coachTzOf(w);
  const deadline = questionDeadline(card, w.coach && /** @type {any} */ (w.coach).replyDelay, tz);
  const list = laterChoices(now, tz, deadline, tomorrow4h(w, now));
  if (!list.length) return [{ icon: "clock", tone: "neutral", disabled: true, label: "Pas de « plus tard »", sub: deadline !== null && deadline > now ? "Ta promesse de réponse tombe dans moins d'une heure." : "Ta promesse de réponse est déjà passée." }];
  return list.map(o => ({ icon: o.id === "promesse" ? "bell" : "clock", tone: "neutral", label: `Revoir ${o.label.charAt(0).toLowerCase()}${o.label.slice(1)}`, sub: o.sub, onClick: () => snooze(card, o.until) }));
}

/** Icône d'un geste rangé dans « ⋯ ». @type {Record<string, string>} */
const ACT_ICON = { vu: "check", repondre: "message-circle", relancer: "bell", feliciter: "thumbs-up", refuser: "x", remplacer: "repeat", ouvrir: "clipboard-list", prolonger: "calendar-clock", nouveau_cycle: "repeat",
  noter: "notebook-pen", decompter: "receipt", pas_la: "calendar-x", une_par_une: "list" };

/**
 * « ⋯ » d'un sujet : les autres gestes, l'appel, et « plus tard ».
 * @param {{ w: World, card: Card, first: string, g: ReturnType<typeof gesturesOf>, onAction: (card: Card, a: CardAction) => void, onLater: (card: Card, until: number) => void }} props
 */
export function CardMore({ w, card, first, g, onAction, onLater }) {
  const p = g.call ? phoneOf(clientOf(w, card.clientId)) : null;
  return html`<${More} title=${card.title} label=${crowdIn(card) ? "Autres gestes" : `Autres gestes pour ${first}`} items=${[
    ...g.rest.map(a => ({ icon: ACT_ICON[a.id] || "circle-dot", tone: /** @type {const} */ ("neutral"), label: gestureLabel(card, a, first), onClick: () => onAction(card, a) })),
    p && { icon: "phone", tone: "neutral", label: `Appeler ${first}`, sub: showPhone(homePhone(p, codeOfTz(phoneTz()))), href: telHref(p) },
    ...(g.later ? laterItems(w, card, onLater) : []),
  ]} />`;
}

/**
 * Feuille « Changer l'exercice » (douleur pendant une séance) : trois alternatives qui ménagent la zone, pour l'exercice concerné d'abord ;
 * les autres exercices à un toucher (RC1-42).
 * @param {{ w: World, card: Card, now: number, onClose: () => void, onPick: (p: {itemId: string, toExerciseId: string}) => void }} props
 */
export function SwapSheet({ w, card, now, onClose, onPick }) {
  const first = firstNameOf(w, card.clientId);
  const zone = card.ref && card.ref.zone;
  const plan = todayFor(w, card.clientId, now);
  const items = plan ? plan.items.filter(it => it.exerciseId && it.done < it.sets.length) : [];
  const hit = zone ? items.filter(it => Array.isArray(it.zones) && it.zones.includes(zone)) : [];
  // Plus rien ne sollicite la zone (l'app a déjà remplacé) : ces remplaçants d'abord, l'échauffement après le reste.
  const late = (/** @type {typeof items[number]} */ it) => (it.sub ? 0 : 2) + (it.blockType === "mobilite" ? 1 : 0);
  const all = (hit.length ? hit : [...items].sort((a, b) => late(a) - late(b))).slice(0, 4), { ban } = guardFor(clientOf(w, card.clientId), plan); // grossesse, séance douce (ELV-06)
  /** @param {typeof items[number]} it */
  const altsOf = it => alternativesFor(it.exerciseId, zone ? [zone] : [], ban ? 400 : 4).filter(e => !ban || !ban(e)).slice(0, 4);
  const [more, setMore] = useState(false), rest = all.length - 1, list = more ? all : all.slice(0, 1);
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Changer l'exercice ${deNom(first)}`}>
    <div class="stack ca-scope" style="--gap:14px">
      ${zone && html`<p class="small sub" style="margin:0">Alternatives qui ménagent ${zoneLe(zone)}. ${first} voit le changement tout de suite dans sa séance.</p>`}
      ${!list.length && html`<${Empty} icon="dumbbell" title="Plus d'exercice à changer" text="La séance est presque finie : écris-lui plutôt un mot." />`}
      ${list.map(it => {
        const alts = altsOf(it).slice(0, more ? 4 : 3);
        return html`<section key=${it.itemId} class="stack" style="--gap:8px">
          <div class="between"><span class="strong wrap-any">${it.sub ? it.sub.toName : it.name}</span><span class="xs muted">${it.done} ${it.done > 1 ? "séries faites" : "série faite"} sur ${it.sets.length}</span></div>
          ${alts.length ? html`<div class="list">
            ${alts.map(e => html`<button type="button" key=${e.id} class="row ca-swap" onClick=${() => { haptic("tap"); onPick({ itemId: it.itemId, toExerciseId: e.id }); }}>
              <span class="tile ok" aria-hidden="true"><${Icon} name="repeat" /></span>
              <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${e.name}</span>
                <span class="subline wrap-any">${(e.zones || []).length ? `Sollicite : ${e.zones.filter(isCareZone).map(z => zoneLabel(z).toLowerCase()).join(", ")}` : "Sans zone sensible"}</span></span>
              <${Icon} name="chevron-right" class="chev" />
            </button>`)}
          </div>` : html`<${Notice}>Aucune alternative connue pour cet exercice.<//>`}
        </section>`;
      })}
      ${!more && (rest > 0 || (rest === 0 && altsOf(all[0]).length > 3)) && html`<${Button} kind="ghost" block onClick=${() => { haptic("tap"); setMore(true); }}>${rest > 0 ? `Voir ${rest > 1 ? `${rest} autres exercices` : "un autre exercice"}` : "Voir plus"}<//>`}
    </div>
  <//>`;
}

/**
 * Qui, et quoi : le nom et UNE phrase (« Thomas » / « N'a rien noté depuis 3 jours »). Une question se dit avec les mots de
 * l'élève ; une hausse, avec ses chiffres ; une carte à plusieurs personnes, avec son sujet.
 * @param {World} w @param {Card} card @returns {{ name: string, say: string }}
 */
export function sayOf(w, card) {
  const c = clientOf(w, card.clientId), first = c ? firstNameOf(w, c.id) : tonMot(w), ref = card.ref || {};
  if (crowdIn(card)) return { name: card.title, say: firstWords(card.why, 1).short };
  if (card.type === "question" && ref.excerpt) return { name: first, say: `«\u00a0${ref.excerpt}\u00a0»` };
  const dec = card.type === "decision" && !Array.isArray(ref.decisionIds) ? decisionOfCard(w, card) : null;
  return { name: first, say: dec ? askOf(dec) : nameless(card.title, first) };
}

/** Le visage, et de quoi il s'agit : une petite icône posée dessus. @param {{ w: World, card: Card, live?: boolean, size?: 'm'|'l' }} props */
export function CardFace({ w, card, live = false, size = "m" }) {
  const meta = cardMeta(card);
  return html`<span class="ca-face">${crowdIn(card) ? html`<span class="ca-tileface" aria-hidden="true"><${Icon} name=${meta.icon} /></span>`
    : html`<${Avatar} person=${clientOf(w, card.clientId)} size=${size} presence=${live ? "live" : null} /><i class=${`ca-kind-dot t-${meta.tone}`} aria-hidden="true"><${Icon} name=${meta.icon} /></i>`}</span>`;
}

/** Une alerte porte toujours son mot, et son âge ; une question, son heure. @param {{ w: World, card: Card, now: number }} props */
export function CardWhen({ w, card, now }) {
  const meta = cardMeta(card), age = ageText(card.at, now, coachTzOf(w));
  if (card.type === "securite") return html`<span class="ca-when alert"><${Icon} name=${meta.icon} />${meta.label} · ${age}</span>`;
  const n = card.type === "question" && card.ref && Array.isArray(card.ref.messageIds) ? card.ref.messageIds.length : 0;
  return card.type === "question" ? html`<span class="ca-when">${n > 1 ? `${n} messages` : card.ref && card.ref.kind === "vocal" ? "Note vocale" : "Message"} · ${age}</span>` : null;
}

/**
 * Le détail d'un sujet : le début de l'explication, le reste derrière « voir plus » (avec la règle d'une proposition). Pour une
 * question, le conseil du moteur (« prends d'abord de ses nouvelles ») et la promesse de réponse, seulement quand elle presse.
 * @param {{ w: World, card: Card, now: number, full?: boolean }} props `full` : tout, tout de suite (grand écran)
 */
export function CardWhy({ w, card, now, full = false }) {
  const [more, setMore] = useState(false);
  if (card.type === "question") {
    const due = questionDue(card, w.coach && /** @type {any} */ (w.coach).replyDelay, now, coachTzOf(w));
    const said = card.ref && card.ref.excerpt ? "" : firstWords(card.why, 1).short, advice = /Prends d'abord de ses nouvelles\.|Un appel vaudra mieux qu'un message\./.exec(card.why);
    return html`${said && !sameText(said, card.title) && html`<p class="ca-why wrap-any">${said}</p>`}
      ${advice && html`<p class="ca-why ca-advice"><${Icon} name="heart" /><span>${advice[0]}</span></p>`}
      ${due && due.tone !== "neutral" && html`<p class=${`ca-due t-${due.tone}`}><${Icon} name=${due.tone === "danger" ? "triangle-alert" : "clock"} /><span>${endDot(keepUnits(due.text.replace(/^.* · /, "").replace(/^./, x => x.toUpperCase())))}</span></p>`}`;
  }
  const dec = card.type === "decision" ? decisionOfCard(w, card) : null, rule = dec && dec.rule ? dec.rule : "";
  const { told, rest: said } = card.type === "securite" ? toldIn(card.why, firstNameOf(w, card.clientId)) : { told: "", rest: card.why };
  const all = crowdIn(card) ? said.slice(firstWords(said, 1).short.length).trim() : said;
  const { short, more: next } = firstWords(all), clip = short.length > 130, rest = next || clip; // une première phrase très longue : deux lignes, puis « voir plus »
  const words = told ? html`<p class="ca-why ca-told wrap-any">${told}</p>` : null;
  if (!all) return words;
  const long = full || more, each = long && card.type === "decision" ? decisionsOfCard(w, card) : []; // plusieurs propositions d'un coup : chacune sa ligne
  return html`${words}${each.length > 1 ? html`<ul class="ca-raises">${each.map(d => html`<li key=${d.id} class="wrap-any">${d.title}</li>`)}</ul>` : null}
    <p class=${`ca-why wrap-any${clip && !long ? " clamp2" : ""}`}>${each.length > 1 ? all.slice(firstWords(all, 1).short.length).trim() : long ? all : short}</p>
    ${long && rule && html`<p class="ca-rule"><${Icon} name="sliders-horizontal" /><span>${rule}</span></p>`}
    ${!full && (rest || !!rule) && html`<button type="button" class="ca-link ca-more" aria-expanded=${String(more)} onClick=${() => { setMore(!more); haptic("tick"); }}>${more ? "voir moins" : "voir plus"}</button>`}`;
}

/**
 * Les boutons d'un sujet : le geste en plein, un second en discret.
 * @param {{ w: World, card: Card, first: string, g: ReturnType<typeof gesturesOf>, leaving?: boolean, onAction: (card: Card, a: CardAction) => void }} props
 */
export function CardButtons({ w, card, first, g, leaving = false, onAction }) {
  const { main, second } = g;
  if (!main) return null;
  return html`<div class="ca-acts" role="group" aria-label=${`Pour ${first}`}>
    <button type="button" class="btn primary ca-main" disabled=${leaving} onClick=${() => onAction(card, main)}>${gestureLabel(card, main, first)}</button>
    ${second === "appeler" ? html`<${CallButton} person=${clientOf(w, card.clientId)} name=${first} />`
      : second && html`<button type="button" class="btn secondary" disabled=${leaving} onClick=${() => onAction(card, second)}>${gestureLabel(card, second, first)}</button>`}
  </div>`;
}

/**
 * Un sujet d'« Aujourd'hui ». Fermé, une ligne : la toucher l'ouvre (et referme la précédente). Ouvert, sa carte : toucher le
 * nom ouvre la fiche. Grand écran (`compact`) : toujours une ligne, la carte est à droite. `next` : un autre sujet de la personne juste
 * au-dessus, en retrait, sans son visage ni son nom (RC1-17) ; ils restent dans son titre lu à voix haute.
 * @param {{ w: World, card: Card, now: number, open?: boolean, next?: boolean, live?: boolean, fresh?: boolean, leaving?: boolean, enter?: boolean, compact?: boolean,
 *   onPick: (card: Card, e: Event) => void, onFiche: (card: Card) => void, onAction: (card: Card, a: CardAction) => void, onLater: (card: Card, until: number) => void }} props
 */
export function QueueItem({ w, card, now, open = false, next = false, live = false, fresh = false, leaving = false, enter = false, compact = false, onPick, onFiche, onAction, onLater }) {
  const c = clientOf(w, card.clientId), first = c ? firstNameOf(w, c.id) : tonMot(w);
  const { name, say } = sayOf(w, card), group = crowdIn(card), shown = open && !compact, alert = card.type === "securite", H = next ? "h3" : "h2", meta = cardMeta(card);
  const g = gesturesOf(card, !!phoneOf(c));
  const more = html`${shown && !group && html`<${Icon} name="chevron-right" class="ca-go" />`}${fresh && html`<${Badge} tone="solid">Nouveau<//>`}`;
  const said = !(shown && group) && html`<span class=${`ca-item-say wrap-any${shown ? (card.type === "question" ? " clamp3" : "") : alert ? " clamp2" : " clamp1"}${alert && !shown ? " alert" : ""}`}>${alert && !shown && html`<span class="sr-only">Sécurité : </span>`}${say}</span>`;
  const text = html`<span class="ca-item-txt">
      ${shown && html`<${CardWhen} w=${w} card=${card} now=${now} />`}
      ${next ? html`<span class="ca-item-next">${said}${more}</span>`
        : html`<span class="ca-item-name"><span class=${`wrap-any${shown ? "" : " clamp1"}`}>${name}</span>${more}</span>${said}`}
    </span>`;
  const face = !next ? html`<${CardFace} w=${w} card=${card} live=${live && !(shown && group)} />` : shown ? null
    : html`<span class="ca-face sub" aria-hidden="true"><i class=${`ca-kind-dot t-${meta.tone}`}><${Icon} name=${meta.icon} /></i></span>`;
  const head = shown && group ? html`<div class="ca-hit">${face}${text}</div>`
    : html`<button type="button" class="ca-hit" onClick=${(/** @type {Event} */ e) => (shown ? onFiche(card) : onPick(card, e))}
        aria-expanded=${shown || compact ? undefined : "false"} aria-current=${compact && open ? "true" : undefined}
        aria-label=${shown ? `${endDot(card.title)} Ouvrir la fiche ${deNom(first)}` : endDot(card.title)}>
      ${face}${text}${!shown && !compact && html`<${Icon} name="chevron-down" class="chev" />`}
    </button>`;
  return html`<div class=${["ca-qwrap", enter && "ca-enter", leaving && "ca-leave", shown && "is-open"].filter(Boolean).join(" ")} data-card=${card.id}>
    <div class="ca-qclip"><article class=${`ca-item${shown ? " card open" : ""}${compact && open ? " selected" : ""}${alert ? " alert" : ""}`}>
      <div class="ca-item-head"><${H}>${head}<//>${shown && html`<${CardMore} w=${w} card=${card} first=${first} g=${g} onAction=${onAction} onLater=${onLater} />`}</div>
      ${shown && html`<div class="ca-item-body">
        ${group && html`<p class="ca-why wrap-any">${say}</p>`}
        <${CardWhy} w=${w} card=${card} now=${now} />
        <${CardButtons} w=${w} card=${card} first=${first} g=${g} leaving=${leaving} onAction=${onAction} />
      </div>`}
    </article></div>
  </div>`;
}
