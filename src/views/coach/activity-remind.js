// @ts-check
/* Feuille « Relancer » (paiement en retard) et « Proposer le renouvellement » (forfait presque fini) : un message poli,
   prérempli par un modèle (jamais par l'IA : rien d'argent ne part vers l'IA), modifiable, envoyé dans le fil de
   discussion de l'élève, ou par WhatsApp / SMS. Suivi terminé : WhatsApp ou SMS d'abord, l'app ne s'ouvre plus tous les jours
   (RC1-05). La carte « Aujourd'hui » qui correspond est
   marquée faite, pour ne pas relancer deux fois. Un signe grave que le coach n'a pas encore vu : aucun rappel ne part d'ici, comme
   dans la file (`careFirst`, RC-07). */
import { html, useSeeded } from "../../lib/html.js";
import { store, useWorld, logError } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { eur, plural, cleanText } from "../../lib/format.js";
import { fmtDM } from "../../lib/dates.js";
import { haptic } from "../../lib/haptics.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, TextArea, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { nb, daysLate, forfaitOf } from "./activity-data.js";
import { endDot } from "./queue-logic.js";
import { keptHere, sentSaid, willRead } from "./away.js";
import { linksTo, outsideLinks } from "../shared/outside-links.js";

/** « 8 déc. », « 1er déc. » @param {string} key */
const dm = key => fmtDM(key).replace(/^1 /, "1er ");

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Payment} Payment */
/** @typedef {import("./activity-data.js").ForfaitInfo} ForfaitInfo */
/**
 * `many` : la carte de la file porte plusieurs paiements de cet élève, un seul rappel pour leur total (`payment` : le plus ancien).
 * @typedef {{ kind: 'paiement', client: Client, payment: Payment, daysLate: number, many?: { cardId: string, n: number, amount: number } }
 *   | { kind: 'forfait', client: Client, forfait: ForfaitInfo }} RemindTarget
 */

/**
 * Carte de la file qui parle de la même chose (masquée ou non), ou null.
 * @param {World} w @param {RemindTarget} t @param {number} now
 */
export function cardFor(w, t, now) {
  try {
    return E.queue(w, now, { all: !(t.kind === "paiement" && t.many) }).find(c => c.type === "activite" && c.clientId === t.client.id && c.ref
      && (t.kind === "forfait" ? c.ref.kind === "forfait" : t.many ? c.id === t.many.cardId : c.ref.kind === "paiement" && !c.ref.cardIds && c.ref.paymentId === t.payment.id)) || null;
  } catch { return null; }
}

/**
 * Relance d'une carte de la file (paiement en retard, forfait) : la même feuille que l'écran Paiements (dans l'app,
 * WhatsApp, SMS). Null si la carte ne parle ni d'un paiement ni d'un forfait connus.
 * @param {World} w @param {import("../../lib/types.js").Card} card @param {number} now @returns {RemindTarget|null}
 */
export function targetOfCard(w, card, now) {
  const c = card && card.type === "activite" && card.ref ? E.clientOf(w, card.clientId) : null;
  if (!c) return null;
  const today = E.todayOf(c, now);
  if (card.ref.kind === "paiement") {
    const p = (c.billing && Array.isArray(c.billing.payments) ? c.billing.payments : []).find(x => x && x.id === card.ref.paymentId);
    const many = Array.isArray(card.ref.cardIds) ? { many: { cardId: card.id, n: card.ref.cardIds.length, amount: card.ref.amount } } : {};
    return p && p.status !== "paye" ? { kind: "paiement", client: c, payment: p, daysLate: daysLate(p, today), ...many } : null;
  }
  if (card.ref.kind === "forfait") {
    const f = forfaitOf(w, c, today, now);
    return f ? { kind: "forfait", client: c, forfait: f } : null;
  }
  return null;
}

/**
 * Rappels de paiement déjà envoyés (le moteur marque la carte Activité « faite » quand on relance ou qu'on marque payé ;
 * un paiement encore en retard dont la carte est faite a donc été relancé). paymentId → date du rappel.
 * @param {World} w @param {number} now
 */
export function remindersSent(w, now) {
  /** @type {Record<string, number>} */
  const out = {};
  try {
    for (const c of E.queue(w, now, { all: true })) {
      const s = c.type === "activite" && c.ref && c.ref.kind === "paiement" && !c.ref.cardIds && w.cards ? w.cards[c.id] : null;
      if (s && typeof s.done === "number" && Number.isFinite(s.done)) out[c.ref.paymentId] = s.done;
    }
  } catch (e) { logError("activite", e); }
  return out;
}

/**
 * Message prérempli : le brouillon du moteur (le même que « Préparer un rappel » dans Aujourd'hui), sinon un modèle local.
 * @param {World} w @param {RemindTarget} t @param {number} now
 */
export function draftOf(w, t, now) {
  const first = t.client.firstName || "";
  if (t.kind === "paiement") {
    const p = t.payment;
    const card = cardFor(w, t, now);
    const text = E.draftFor(w, card || { id: `c-act-pay-${p.id}`, type: "activite", clientId: t.client.id, ref: { kind: "paiement", paymentId: p.id, amount: p.amount, date: p.date, ...(p.restOf ? { rest: true } : {}) } }, now);
    return text || `Bonjour ${first}, petit rappel : le paiement de ${eur(p.amount)} du ${dm(p.date)} est toujours en attente. Dis-moi si tu as besoin d'un autre moyen de paiement.`;
  }
  // Forfait : le brouillon du moteur dit aussi la fin, et les séances décomptées au-delà (« 12 séances de plus ont été
  // décomptées » : une absence décomptée n'est pas une séance faite).
  const f = t.forfait;
  const card = cardFor(w, t, now);
  const start = t.client.billing && t.client.billing.start;
  const ref = { kind: "forfait", remaining: f.left, total: f.total, used: f.used, over: f.over || 0 };
  const text = E.draftFor(w, card || { id: `c-act-forfait-${t.client.id}-${start}${f.left <= 0 ? "-fin" : ""}`, type: "activite", clientId: t.client.id, ref }, now);
  if (text) return text;
  const of = `ton forfait de ${plural(f.total, "séance")}`;
  return f.over > 0 ? `Salut ${first}, ${of} est terminé, et ${plural(f.over, "séance")} de plus ${f.over > 1 ? "ont été décomptées" : "a été décomptée"} depuis. On en reprend un pour la suite ?`
    : f.left <= 0 ? `Salut ${first}, ${of} est terminé. On en reprend un pour continuer sur ta lancée ?`
    : `Salut ${first}, il te reste ${plural(f.left, "séance")} sur ${of}. On en reprend un pour la suite ?`;
}

/**
 * Envoie le message (commande pure, rejouable) : via la carte de la file si elle existe, sinon message simple. Un signe grave
 * attend le coach : rien ne part, même monde.
 * @param {World} w @param {RemindTarget} t @param {string} text @param {number} now @returns {World}
 */
export function sendRemind(w, t, text, now) {
  if (E.alertUnseen(w, t.client, now)) return w;
  const card = cardFor(w, t, now);
  if (card) {
    const n = E.resolveCard(w, card.id, "relancer", now, { text });
    if (n !== w) return n;
  }
  return E.sendMessage(w, { clientId: t.client.id, from: "coach", kind: "texte", text }, now);
}

/**
 * Relance envoyée hors de l'app (WhatsApp, SMS) : la carte de la file est marquée faite, comme une relance dans
 * l'app (« Relancé le … », pas de deuxième rappel). Même monde s'il n'y a pas de carte.
 * @param {World} w @param {RemindTarget} t @param {number} now @returns {World}
 */
export function markRemindedOutside(w, t, now) {
  const card = cardFor(w, t, now);
  if (!card) return w;
  const ids = card.ref && Array.isArray(card.ref.cardIds) ? card.ref.cardIds : [card.id];
  return ids.reduce((/** @type {World} */ x, /** @type {string} */ id) => E.cardDone(x, { cardId: id, how: "rappel", level: card.follow && card.follow.level }, now), w);
}

/** Liens WhatsApp et SMS avec le message : partagés avec l'élève (« Prévenir {coach} »). */
export { outsideLinks };

/** @param {{ target: RemindTarget|null, onClose: () => void }} props */
export function RemindSheet({ target, onClose }) {
  const w = useWorld();
  const toast = useToast();
  const key = target ? `${target.kind}:${target.client.id}:${target.kind === "paiement" ? (target.many ? target.many.cardId : target.payment.id) : ""}` : "";
  const [text, setText] = useSeeded(key, () => (target ? draftOf(store.get(), target, Date.now()) : ""));
  if (!target) return html`<${Sheet} open=${false} onClose=${onClose} />`;
  const c = target.client;
  const who = E.shownName(w, c); // avec l'initiale du nom si deux élèves ont le même prénom
  const title = target.kind === "paiement" ? `Relancer ${who}` : nb(`Renouvellement : ${who}`);
  const ctx = target.kind === "paiement"
    ? target.many ? `${target.many.n} paiements en retard, ${eur(target.many.amount)} au total.` : `Paiement de ${eur(target.payment.amount)} du ${dm(target.payment.date)}, en retard de ${plural(target.daysLate, "jour")}.`
    : target.forfait.left <= 0
      ? `Forfait de ${plural(target.forfait.total, "séance")} terminé.`
      : `Forfait de ${plural(target.forfait.total, "séance")} : ${plural(target.forfait.left, "séance restante", "séances restantes")}.`;
  const clean = cleanText(text, 1000), care = E.careFirst(w, c, Date.now()); // l'alerte peut arriver pendant que la feuille est ouverte
  const over = c.status === "termine"; // plus de suivi : ses mots ne se lisent dans l'app que sur la page de fin, si elle est rouverte
  const send = () => {
    if (!clean || care) return;
    const now = Date.now();
    const t = target;
    const token = store.update(t.kind === "paiement" ? `Relance ${E.deNom(who)}` : `Renouvellement proposé à ${who}`, x => sendRemind(x, t, clean, now));
    if (!token) { toast("Le message n'est pas parti. Réessaie.", { tone: "danger" }); return; }
    haptic("success");
    onClose();
    // App sur un autre téléphone (V1) : rien ne part d'ici, on ne dit pas « envoyé ».
    toast(E.studentAway(w, c) ? keptHere(who) : sentSaid(w, over ? `Message envoyé : ${who} le verra en rouvrant l'app.` : endDot(`Message envoyé à ${who}`)), { tone: "ok", undo: () => store.revert(token) });
  };
  /** Le message part par WhatsApp ou SMS : la relance est notée (annulable). @param {string} via */
  const outside = via => {
    const now = Date.now();
    const t = target;
    const token = store.update(`Relance ${E.deNom(who)} par ${via}`, x => markRemindedOutside(x, t, now));
    haptic("tap");
    onClose();
    if (token) toast(`Relance ${E.deNom(who)} notée (${via}).`, { tone: "ok", undo: () => store.revert(token) });
  };
  const links = linksTo(w, c, clean); // la conversation de l'élève si son numéro est noté, sinon le coach choisit le contact
  // Le monde peut changer pendant que la feuille est ouverte (direct de la démo) : l'élève doit toujours exister.
  const exists = w.clients.some(x => x.id === c.id), ready = !!clean && exists && !care;
  // Le même message, déjà écrit, hors de l'app. Suivi terminé : c'est le chemin principal.
  const wa = ready ? html`<a class=${`btn ${over ? "primary" : "secondary"}`} href=${links.whatsapp} target="_blank" rel="noopener noreferrer" onClick=${() => outside("WhatsApp")}><${Icon} name="message-circle" />WhatsApp</a>`
    : html`<${Button} kind=${over ? "primary" : "secondary"} icon="message-circle" disabled=${true}>WhatsApp<//>`;
  const sms = ready ? html`<a class="btn secondary" href=${links.sms} onClick=${() => outside("SMS")}><${Icon} name="message-square-text" />SMS</a>`
    : html`<${Button} kind="secondary" icon="message-square-text" disabled=${true}>SMS<//>`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title}
    footer=${over ? [sms, wa] : html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//>
      <${Button} kind="primary" icon="send" disabled=${!ready} onClick=${send}>Envoyer<//>`}>
    <div class="stack" style="--gap:14px">
      ${care && html`<${Notice} tone="danger">${nb(care)}<//>`}
      <p class="small sub" style="margin:0">${ctx}</p>
      <div class="field">
        <span class="label" aria-hidden="true">Message</span>
        <${TextArea} value=${text} onInput=${setText} rows=${6} maxLength=${1000} label="Message" onSubmit=${send} />
        <span class="hint">${over ? "" : `${willRead(w, c, `Il arrive dans vos messages, dans l'app ${E.deNom(c.firstName)}.`, c.firstName)} `}Modifie-le à ta façon.</span>
      </div>
      ${!over ? html`<div class="stack cc-remind-out" style="--gap:8px">
        <span class="small muted">${nb("Ou envoie le même message hors de l'app :")}</span>
        <div class="grid2">${wa}${sms}</div>
      </div>` : !E.isErased(c) && !E.studentAway(w, c) && html`<div class="stack cc-remind-out" style="--gap:4px">
        <span class="small muted">${nb(`Suivi terminé : dans l'app, ${who} ne le verra qu'en la rouvrant.`)}</span>
        <${Button} kind="ghost" icon="send" disabled=${!ready} onClick=${send}>Envoyer dans l'app<//>
      </div>`}
    </div>
  <//>`;
}
