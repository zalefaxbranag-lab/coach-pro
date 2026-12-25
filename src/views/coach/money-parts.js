// @ts-check
/* Morceaux des feuilles d'argent de la fiche (client-admin.js) : ce qu'un paiement règle (C05), ce qui en reste dû ou ce qui
   dépasse (paiement partiel), les séances pas encore comptées (C04), et la fin d'une feuille, à l'abri d'un double toucher.
   Les phrases viennent de money-words.js, les calculs du moteur (charges.js) : la feuille écrit ce qui sera fait. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { eur, plural } from "../../lib/format.js";
import { billSession, billedLog, clientOf, offerSession, receivedFor, receivedOn, sessionCharge, uncountedSessions, forfaitUsage, leftCounts, metLeft, todayOf } from "../../engine/index.js";
import { Button, List, Notice, ToggleRow } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { useHold } from "./queue-data.js";
import { shortText, spillNames, spillsExactly, uncountedName, sessionMoneyText, receivedText, firstPaidText } from "./money-words.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("./money-words.js").PayPlan} PayPlan */

/** Temps pendant lequel un second toucher involontaire (60 à 300 ms) est absorbé, comme pour la feuille de pause. */
const TAP_MS = 400;

/**
 * Fin d'une feuille d'argent : ce qu'elle montre se fige et elle reste `TAP_MS` ms, boutons inactifs (`done`), puis elle se
 * ferme et dit ce qui a été fait. Un second toucher tombe ainsi sur elle, jamais sur l'écran dessous ni sur « Annuler » du
 * message. `shown` : ce que la feuille montre (`value`, figé dès que c'est fait : le monde vient de changer).
 * @template T @param {T} value @param {() => void} onClose
 * @returns {{ shown: T, done: boolean, finish: (say: () => void) => void }}
 */
export function useSheetEnd(value, onClose) {
  const [kept, setKept] = useState(/** @type {{ v: T }|null} */ (null));
  return {
    shown: kept ? kept.v : value, done: !!kept,
    finish: say => { setKept({ v: value }); setTimeout(() => { onClose(); say(); }, TAP_MS); },
  };
}

/**
 * Un choix parmi quelques-uns, chacun avec ce qu'il donne (mêmes cases que l'invitation), et son montant à droite. `then` : ce
 * qui se glisse sous un choix. @param {{ label: string, value: string, onChange: (v: string) => void,
 *   options: { value: string, label: string, sub?: string, right?: string, tone?: string, then?: any }[] }} p
 */
export function MoneyOptions({ label, value, onChange, options }) {
  return html`<div class="cc-options" role="group" aria-label=${label}>
    ${options.map(o => html`<button type="button" key=${o.value} class="cc-option ca-mopt" aria-pressed=${String(value === o.value)}
        onClick=${() => { if (value !== o.value) { haptic("tick"); onChange(o.value); } }}>
      <span class="cc-radio" aria-hidden="true"></span>
      <span class="grow stack" style="--gap:2px"><span class="ca-mopt-top"><span class="strong">${o.label}</span>${o.right && html`<span class="strong tnum">${o.right}</span>`}</span>
        ${o.sub && html`<span class=${`small ${o.tone === "danger" ? "ca-late" : "muted"}`}>${o.sub}</span>`}</span>
    </button>${o.then}`)}
  </div>`;
}

/**
 * Rangée à interrupteur d'une feuille d'argent : son titre et sa phrase se lisent en entier, même à 320 px.
 * @param {{ icon: string, tone?: string, title: string, sub: string, checked: boolean, onChange: (v: boolean) => void }} p
 */
export const MoneyRow = ({ icon, tone = "neutral", title, sub, checked, onChange }) =>
  html`<div class="ca-mrow"><${List}><${ToggleRow} icon=${icon} tone=${tone} title=${title} sub=${sub} checked=${checked} onChange=${onChange} /><//></div>`;
/** « Garder 50 € à payer ». @param {{ short: number, sub: string, keep: boolean, onKeep: (v: boolean) => void }} p `short` en centimes */
export const KeepRow = ({ short, sub, keep, onKeep }) => html`<${MoneyRow} icon="clock" tone="warn" title=${`Garder ${eur(short / 100)} à payer`} sub=${sub} checked=${keep} onChange=${onKeep} />`;

/**
 * Montant plus petit ou plus grand que ce qui est dû, dit avant de valider : « Garder 50 € à payer » (coché : le reste
 * n'est jamais oublié), « Compter 150 € pour la suite » (coché quand le compte tombe juste : deux mois d'un coup). Rien si
 * le montant est exact. @param {{ plan: PayPlan|null, waiting?: boolean, keep: boolean, onKeep: (v: boolean) => void,
 *   spill: boolean, onSpill: (v: boolean) => void }} p
 */
export function PlanRows({ plan, waiting, keep, onKeep, spill, onSpill }) {
  if (!plan) return null;
  if (plan.short > 0) {
    const text = shortText(plan, keep, waiting);
    if (plan.picked > 1) return html`<p class="small sub" style="margin:0">${text}</p>`;
    return html`<${KeepRow} short=${plan.short} sub=${text} keep=${keep} onKeep=${onKeep} />`;
  }
  if (!(plan.over > 0) || !plan.next.length) return null;
  return html`<${MoneyRow} icon="calendar" title=${`Compter ${eur(plan.over / 100)} pour la suite`} checked=${spill} onChange=${onSpill}
    sub=${spill ? `${spillNames(plan.next, waiting)}.` : "Sinon, tout compte sur ce paiement."} />`;
}
/** Le surplus paie-t-il la suite ? Le choix du coach, sinon oui quand le compte tombe juste. @param {PayPlan|null} plan @param {boolean|null} pick */
export const spillOn = (plan, pick) => !!plan && plan.over > 0 && plan.next.length > 0 && (pick === null ? spillsExactly(plan) : pick);

/**
 * « Supprimer ce paiement » quand la dette partirait avec lui (RC-02) : « Pas encore payé » d'abord, puis « Supprimer », chacun
 * avec ce qu'il donne. Fermer la feuille ne change rien.
 * @param {{ title: string, keep: string, drop: string, onKeep: () => void, onDrop: () => void, onClose: () => void }} p
 */
export const DropSheet = ({ title, keep, drop, onKeep, onDrop, onClose }) => html`<div class="ca-over"><${Sheet} open=${true} onClose=${onClose} title=${title}
    footer=${html`<div class="ca-foot-wrap ca-drop-acts"><${Button} kind="danger-soft" icon="trash-2" onClick=${onDrop}>Supprimer<//><${Button} kind="primary" icon="clock" onClick=${onKeep}>Pas encore payé<//></div>`}>
    <dl class="ca-scope ca-drop">
      <div><dt>Il n'a pas été reçu ?</dt><dd>« Pas encore payé » : ${keep[0].toLowerCase()}${keep.slice(1)}</dd></div>
      <div><dt>Il ne devait pas être là ?</dt><dd>« Supprimer » : ${drop[0].toLowerCase()}${drop.slice(1)}</dd></div>
    </dl>
  <//></div>`;

/**
 * Le coach compte une séance (facturée, ou décomptée du forfait) : écrit, et donne le message à montrer, avec « Annuler ».
 * @param {ReturnType<typeof useToast>} toast @param {Client} client @param {{ date: string, log: SessionLog }} x @returns {() => void}
 */
function countIt(toast, client, x) {
  const f = forfaitUsage(client.billing), t = Date.now();
  const token = store.update(f ? "Séance décomptée" : "Séance facturée", y => billSession(y, { clientId: client.id, date: x.date, logId: x.log.id }, t));
  if (!token) return () => toast("Rien n'a changé.", { tone: "danger" });
  haptic("success");
  // Ce qui a vraiment été demandé : une séance payée d'avance, ou le jour même, ne l'est pas (RC-10).
  const ch = f ? null : sessionCharge(clientOf(store.get(), client.id), x.log, x.date), left = ch ? Math.round((ch.amount - ch.cashed) * 100) / 100 : 0;
  return () => toast(f ? `Séance décomptée du forfait (${f.used + 1} sur ${f.total}).` : ch && ch.cashed > 0 ? `${eur(ch.cashed)} déjà reçus pour cette séance${left ? `, ${eur(left)} en attente` : " : rien de plus n'est demandé"}.`
    : `${eur(client.billing.price)} en attente pour cette séance.`, { tone: "ok", undo: () => store.revert(token) });
}

/**
 * Séances en présentiel pas encore notées, dites avant une pause, la fin du suivi ou une autre formule (RC-08). `onLog` : le
 * bouton qui les ouvre (absent : la phrase seule).
 * @param {{ note: ReturnType<typeof import("./money-words.js").unnotedNote>, onLog?: (date: string) => void }} p
 */
export const UnnotedFirst = ({ note, onLog }) => note && html`<${Notice} tone="warn" icon="clock" title=${note.title}
    action=${onLog && html`<${Button} kind="secondary" size="s" icon="check" onClick=${() => { haptic("tap"); onLog(note.date); }}>${note.n > 1 ? "Les noter d'abord" : "La noter d'abord"}<//>`}>${note.text}<//>`;

/** Séances pas comptées montrées d'un coup. */
const MAX_UNCOUNTED = 4;
/**
 * Séances que l'élève a faites et que rien n'a comptées (arrêtée en route, faite avant que l'app ne les compte) : le coach
 * décide, une par une : « Facturer 45 € » ou « Offrir », « Décompter » ou « Ne pas décompter ». Rien à montrer : rien. Commencée par l'élève et
 * finie avec le coach (V5C-05) : `onLog` la note.
 * @param {{ w: World, client: Client, today: string, onLog?: (date: string) => void }} props
 */
export function Uncounted({ w, client, today, onLog }) {
  const toast = useToast();
  const list = uncountedSessions(w, client, today);
  // La liste remonte d'une ligne à chaque geste : un second toucher ne décide jamais pour la séance suivante.
  const hold = useHold(list.map(x => x.log.id).join("|"), { atMount: false });
  if (!list.length) return null;
  const b = client.billing, f = forfaitUsage(b), many = list.length > 1;
  // Déjà payée d'avance, ou ce jour-là : la compter ne la redemande pas (RC-10). Plusieurs, et un seul paiement : dit une fois.
  const got = f ? [] : list.map(x => receivedText(client, x.date)), from = receivedFor(client, list[0].date);
  const once = many && !!got[0] && list.every(x => receivedFor(client, x.date) === from) ? receivedOn(client, list[0].date) : null;
  const no = f ? "Ne pas décompter" : "Offrir";
  /** @param {{ date: string, log: SessionLog }} x */
  const offer = x => {
    const token = store.update(f ? "Séance pas décomptée" : "Séance offerte", y => offerSession(y, { clientId: client.id, logId: x.log.id }, Date.now()));
    if (!token) return;
    haptic("tap");
    toast(f ? "Cette séance ne compte pas dans le forfait." : "Séance offerte : elle ne sera pas facturée.", { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class=${`card pad flat stack ca-uncounted${hold.held ? " held" : ""}`} style="--gap:10px" onClickCapture=${hold.swallow}>
    <div class="stack" style="--gap:2px"><span class="strong">${plural(list.length, "séance pas comptée", "séances pas comptées")}</span>
      <span class="small sub">${f ? `${many ? "Elles ne sont pas décomptées" : "Elle n'est pas décomptée"} du forfait. À toi de voir.` : `${many ? "Elles ne sont pas facturées" : "Elle n'est pas facturée"}. À toi de voir.`}${once ? ` ${firstPaidText(once)}` : ""}</span></div>
    ${list.slice(0, MAX_UNCOUNTED).map((x, i) => {
      const yes = f ? "Décompter" : got[i] ? "Compter" : `Facturer ${eur(b.price)}`;
      return html`<div key=${x.log.id} class="ca-uncounted-row">
      <span class="small wrap-any">${uncountedName(x)}${got[i] && !once && html`<span class="xs muted ca-got">${got[i]}</span>`}
        ${onLog && metLeft(w, client, x.date, x.log) && html`<button type="button" class="ca-link" onClick=${() => { haptic("tap"); onLog(x.date); }}>Finie avec moi : la noter</button>`}</span>
      <div class="ca-row-acts">
        <button type="button" class="btn secondary ca-tap" onClick=${() => countIt(toast, client, x)()} aria-label=${`${uncountedName(x)} : ${f ? "décompter du forfait" : yes.toLowerCase()}`}>${yes}</button>
        <button type="button" class="btn ghost ca-tap" onClick=${() => offer(x)} aria-label=${`${uncountedName(x)} : ${no.toLowerCase()}`}>${no}</button>
      </div>
    </div>`; })}
    ${list.length > MAX_UNCOUNTED && html`<span class="xs muted">Et ${list.length - MAX_UNCOUNTED} de plus.</span>`}
  </div>`;
}

/**
 * Où en est l'argent d'une séance déjà notée (« Son paiement de 45 € est en attente. »), et le geste qui la compte si rien
 * ne l'a fait (arrêtée en route ou laissée ouverte par l'élève, faite un autre jour que ceux prévus avec le coach). Abonnement : rien.
 * @param {{ w: World, client: Client, date: string, log: SessionLog, now: number, done: boolean, finish: (say: () => void) => void }} props
 */
export function SessionMoney({ w, client, date, log: read, now, done, finish }) {
  const toast = useToast(), log = billedLog(w, client, date, read); // notée des deux côtés : celui qui porte l'argent (RC1-14)
  const m = log.status === "en_cours" && !leftCounts(log, date, todayOf(client, now)) ? null : sessionMoneyText(client, log, date);
  return m && html`<div class="ca-smoney"><p class="xs muted"><${Icon} name="wallet" class="ca-inline" />${m.text}</p>
    ${m.act && html`<button type="button" class="btn secondary ca-tap" disabled=${done} onClick=${() => finish(countIt(toast, client, { date, log }))}>${m.act}</button>`}</div>`;
}
