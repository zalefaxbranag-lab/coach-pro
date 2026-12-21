// @ts-check
/* Morceaux des feuilles d'argent de la fiche (client-admin.js) : ce qu'un paiement règle (C05), ce qui en reste dû ou ce qui
   dépasse (paiement partiel), les séances pas encore comptées (C04), et la fin d'une feuille, à l'abri d'un double toucher.
   Les phrases viennent de money-words.js, les calculs du moteur (charges.js) : la feuille écrit ce qui sera fait. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { eur, plural } from "../../lib/format.js";
import { billSession, offerSession, uncountedSessions, forfaitUsage, daysOf, countsForAgenda } from "../../engine/index.js";
import { List, Notice, ToggleRow } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { useHold } from "./queue-data.js";
import { shortText, spillNames, spillsExactly, uncountedName, sessionMoneyText } from "./money-words.js";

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
 * Le coach compte une séance (facturée, ou décomptée du forfait) : écrit, et donne le message à montrer, avec « Annuler ».
 * @param {ReturnType<typeof useToast>} toast @param {Client} client @param {{ date: string, log: SessionLog }} x @returns {() => void}
 */
function countIt(toast, client, x) {
  const f = forfaitUsage(client.billing), t = Date.now();
  const token = store.update(f ? "Séance décomptée" : "Séance facturée", y => billSession(y, { clientId: client.id, date: x.date, logId: x.log.id }, t));
  if (!token) return () => toast("Rien n'a changé.", { tone: "danger" });
  haptic("success");
  return () => toast(f ? `Séance décomptée du forfait (${f.used + 1} sur ${f.total}).` : `${eur(client.billing.price)} en attente pour cette séance.`, { tone: "ok", undo: () => store.revert(token) });
}

/** Séances pas comptées montrées d'un coup. */
const MAX_UNCOUNTED = 4;
/**
 * Séances que l'élève a faites et que rien n'a comptées (arrêtée en route, faite avant que l'app ne les compte) : le coach
 * décide, une par une : « Facturer 45 € » ou « Offrir », « Décompter » ou « Ne pas décompter ». Rien à montrer : rien.
 * @param {{ w: World, client: Client, today: string }} props
 */
export function Uncounted({ w, client, today }) {
  const toast = useToast();
  const list = uncountedSessions(w, client, today);
  // La liste remonte d'une ligne à chaque geste : un second toucher ne décide jamais pour la séance suivante.
  const hold = useHold(list.map(x => x.log.id).join("|"), { atMount: false });
  if (!list.length) return null;
  const b = client.billing, f = forfaitUsage(b), many = list.length > 1;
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
      <span class="small sub">${f ? `${many ? "Elles ne sont pas décomptées" : "Elle n'est pas décomptée"} du forfait. À toi de voir.` : `${many ? "Elles ne sont pas facturées" : "Elle n'est pas facturée"}. À toi de voir.`}</span></div>
    ${list.slice(0, MAX_UNCOUNTED).map(x => html`<div key=${x.log.id} class="ca-uncounted-row">
      <span class="small wrap-any">${uncountedName(x)}</span>
      <div class="ca-row-acts">
        <button type="button" class="btn secondary ca-tap" onClick=${() => countIt(toast, client, x)()} aria-label=${`${uncountedName(x)} : ${f ? "décompter du forfait" : `facturer ${eur(b.price)}`}`}>${f ? "Décompter" : `Facturer ${eur(b.price)}`}</button>
        <button type="button" class="btn ghost ca-tap" onClick=${() => offer(x)} aria-label=${`${uncountedName(x)} : ${no.toLowerCase()}`}>${no}</button>
      </div>
    </div>`)}
    ${list.length > MAX_UNCOUNTED && html`<span class="xs muted">Et ${list.length - MAX_UNCOUNTED} de plus.</span>`}
  </div>`;
}

/** Séances déjà notées un jour (par l'élève ou par le coach), hors séance en cours. @param {World} w @param {string} clientId @param {string} date @returns {SessionLog[]} */
export function loggedOn(w, clientId, date) {
  const d = daysOf(w, clientId)[date];
  return (d && Array.isArray(d.sessions) ? d.sessions : []).filter(l => l && l.status !== "en_cours" && countsForAgenda(l));
}
/**
 * « Séance faite avec moi » un jour où une séance est déjà notée : où en est son argent (« Son paiement de 45 € est en
 * attente. »), et le geste qui la compte si rien ne l'a fait (arrêtée en route par l'élève). Rien de noté : rien.
 * @param {{ w: World, client: Client, date: string, onDone: () => void }} props
 */
export function LoggedMoney({ w, client: client0, date, onDone }) {
  const toast = useToast();
  const { shown: client, done, finish } = useSheetEnd(client0, onDone);
  return loggedOn(w, client.id, date).map(log => {
    const m = sessionMoneyText(client, log, date);
    return m && html`<${Notice} key=${log.id} icon="wallet" title=${`${uncountedName({ date, log })} : déjà notée`}
      action=${m.act ? html`<button type="button" class="btn secondary ca-tap" disabled=${done} onClick=${() => finish(countIt(toast, client, { date, log }))}>${m.act}</button>` : undefined}>${m.text}<//>`;
  });
}
