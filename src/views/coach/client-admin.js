// @ts-check
/* Fiche élève : « Nutrition » (mode de suivi et cible), « Activité » (formule, séances du forfait, paiements ; feuilles
   « Formule et tarif », « Renouveler le forfait », « Ajouter un paiement ») et « Notes » privées du coach. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, fmtDM, fmtLong, dayKey, fmtAgo, isKey } from "../../lib/dates.js";
import { eur, parseNum, num, joinFr, plural } from "../../lib/format.js";
import { markPaid, addPayment, setBilling, renewForfait, syncBilling, awaitingInvite, daysOf, addNote, removeNote, todayOf, tzOf, updateClient, nutritionModeOf, coachTargetsOf, nutritionFor } from "../../engine/index.js";
import { Button, IconButton, Status, ProgressBar, Field, Input, TextArea, Segmented, Choices, Stepper, Notice, List, ToggleRow } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { FORMULA_LABEL, PAY_STATUS, deNom, queNom } from "./queue-logic.js";
import { forfaitCount, FORFAIT_SOON_LEFT } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

/** Modes de suivi nutrition (K6), du plus léger au plus précis. */
export const NUTRITION_CHOICES = /** @type {const} */ ([
  { value: "aucune", label: "Pas de suivi", sub: "Rien sur les repas", icon: "circle-x" },
  { value: "habitudes", label: "Habitudes", sub: "Repas et habitudes, sans chiffres", icon: "circle-check" },
  { value: "calories", label: "Calories", sub: "Total du jour, moyenne de la semaine", icon: "flame" },
  { value: "macros", label: "Macros", sub: "Calories, protéines, reste du jour", icon: "utensils" },
]);

/** Ce qui manque pour calculer une cible, côté coach. @type {Record<string, string>} */
const MISSING = { poids: "une pesée récente", taille: "sa taille", "âge": "son année de naissance", sexe: "son sexe" };

/**
 * Phrase de la cible nutrition, côté coach : fixée par toi, calculée (poids et objectif), ou ce qui manque.
 * Jamais de cible inventée : sans cible du moteur, on dit ce qui manque.
 * @param {any} nut résultat de `E.nutritionFor(world, clientId, now)` @param {string} mode
 */
export function targetLine(nut, mode) {
  if (mode !== "calories" && mode !== "macros") return "";
  const t = nut && nut.target;
  if (!t || !Number.isFinite(t.kcal)) {
    const miss = nut && Array.isArray(nut.missing) ? nut.missing.map((/** @type {string} */ k) => MISSING[k] || k) : [];
    return miss.length ? `Pas encore de cible : il manque ${joinFr(miss)}. Tu peux aussi la fixer toi-même.` : "Pas encore de cible : fixe-la toi-même.";
  }
  const what = mode === "macros" && Number.isFinite(t.protein) && t.protein > 0 ? `${num(t.kcal, 0)} kcal et ${num(t.protein, 0)} g de protéines par jour` : `${num(t.kcal, 0)} kcal par jour`;
  return t.byCoach ? `Cible fixée par toi : ${what}.` : `Cible calculée${Number.isFinite(t.refKg) ? ` pour ${num(t.refKg, 1)} kg` : ""} et son objectif : ${what}.`;
}

/**
 * Section « Nutrition » : le mode de suivi (ce que son appli montre) et la cible, fixée par le coach ou calculée.
 * @param {{ w: World, client: Client, now: number }} props
 */
export function NutritionSection({ w, client, now }) {
  const toast = useToast();
  const first = client.firstName || "ton élève";
  const mode = nutritionModeOf(client);
  const nut = nutritionFor(w, client.id, now);
  const mine = coachTargetsOf(client);
  const t0 = nut && nut.target;
  const [edit, setEdit] = useState(false);
  const [kcal, setKcal] = useState(/** @type {number} */ (mine ? mine.kcal : t0 && Number.isFinite(t0.kcal) ? t0.kcal : 2000));
  const [prot, setProt] = useState(/** @type {number} */ (mine && mine.protein ? mine.protein : t0 && Number.isFinite(t0.protein) && t0.protein > 0 ? t0.protein : 120));
  const label = (/** @type {string} */ m) => (NUTRITION_CHOICES.find(c => c.value === m) || NUTRITION_CHOICES[0]).label.toLowerCase();

  /** @param {string} m */
  const setMode = m => {
    if (m === mode) return;
    const t = Date.now();
    const token = store.update(`Nutrition ${deNom(first)}`, x => updateClient(x, { clientId: client.id, nutrition: m }, t));
    if (!token) { toast("Rien n'a changé.", { tone: "danger" }); return; }
    haptic("success");
    toast(`Nutrition ${deNom(first)} : ${label(m)}. Son appli s'adapte tout de suite.`, { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {{kcal:number, protein:number}|null} targets */
  const saveTargets = targets => {
    const t = Date.now();
    const token = store.update(`Cible nutrition ${deNom(first)}`, x => updateClient(x, { clientId: client.id, targets }, t));
    if (!token) { toast("Cible hors limites : entre 800 et 8 000 kcal.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    setEdit(false);
    toast(targets ? `Cible ${deNom(first)} : ${num(targets.kcal, 0)} kcal par jour.` : `Cible ${deNom(first)} : calculée par l'app.`, { tone: "ok", undo: () => store.revert(token) });
  };
  const numbers = mode === "calories" || mode === "macros";
  const line = targetLine(nut, mode);
  const shared = !client.consent || client.consent.nutrition !== false;
  return html`<div class="card pad flat stack" style="--gap:12px">
    <p class="small sub" style="margin:0">Ce ${queNom(first)} voit de ses repas dans son appli. Tu peux changer quand tu veux.</p>
    <${Choices} label="Suivi nutrition" value=${mode} onChange=${setMode} cols=${2}
      options=${NUTRITION_CHOICES.map(c => ({ value: c.value, label: c.label, sub: c.sub, icon: c.icon }))} />
    ${numbers && !edit && html`<div class="ca-nut-target">
      <p class="small wrap-any" style="margin:0">${line}</p>
      <div class="ca-row-acts">
        <${Button} kind="secondary" icon="pencil" onClick=${() => { haptic("tap"); setEdit(true); }}>${mine ? "Changer la cible" : "Fixer la cible"}<//>
        ${mine && html`<button type="button" class="btn ghost ca-tap" onClick=${() => saveTargets(null)}>Laisser l'app calculer</button>`}
      </div>
    </div>`}
    ${numbers && edit && html`<div class="stack ca-nut-edit" style="--gap:10px">
      <div class="ca-log-f"><span class="small">Calories par jour</span><${Stepper} value=${kcal} onChange=${(/** @type {number} */ v) => setKcal(v)} step=${50} min=${800} max=${8000} unit="kcal" label="Calories par jour" decimals=${0} /></div>
      ${mode === "macros" && html`<div class="ca-log-f"><span class="small">Protéines par jour</span><${Stepper} value=${prot} onChange=${(/** @type {number} */ v) => setProt(v)} step=${5} min=${0} max=${500} unit="g" label="Protéines par jour" decimals=${0} /></div>`}
      <div class="ca-row-acts">
        <${Button} kind="primary" icon="check" onClick=${() => saveTargets({ kcal, protein: mode === "macros" ? prot : (mine && mine.protein) || 0 })}>Enregistrer<//>
        <button type="button" class="btn ghost ca-tap" onClick=${() => setEdit(false)}>Annuler</button>
      </div>
    </div>`}
    ${!shared && mode !== "aucune" && html`<${Notice} icon="lock">${first} ne partage pas ses repas avec toi : son appli les suit, tu ne vois pas ses saisies.<//>`}
  </div>`;
}

/** « le 20 de chaque mois », « le 1er de chaque mois », « le 31 de chaque mois (ou son dernier jour) ». @param {number} d */
const everyMonth = d => `le ${d === 1 ? "1er" : d} de chaque mois${d >= 29 ? " (ou son dernier jour)" : ""}`;
/** Jour du mois d'une clé « AAAA-MM-JJ ». @param {string} key */
const domOf = key => Number(String(key).slice(8, 10));
/** Point final, sauf après une abréviation (« 20 déc. ») : jamais « déc.. ». @param {string} s */
const dot = s => (/[.!?…]$/.test(s) ? s : `${s}.`);
/** Séances du forfait (le compte de l'écran Activité) ; zéros hors forfait. @param {any} b */
const forfaitNums = b => forfaitCount(b) || { total: 0, used: 0, left: 0, over: 0 };
/** Montant saisi (« 59,90 ») en euros, de 0 à 100 000 ; sinon null. @param {string} s */
const euros = s => { const n = parseNum(String(s).replace(/[\s€]/g, "")); return n !== null && Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : null; };
/** Montant dans un champ (« 59,9 »), vide s'il n'y en a pas. @param {unknown} v */
const priceField = v => (typeof v === "number" && Number.isFinite(v) && v > 0 ? String(v).replace(".", ",") : "");

/**
 * Champ date du navigateur (« AAAA-MM-JJ »), même style et même hauteur que les autres champs.
 * @param {{ value: string, onInput: (v: string) => void, min?: string, max?: string, label: string }} p
 */
function DateInput({ value, onInput, min, max, label }) {
  /** @param {any} e */
  const on = e => onInput(e.currentTarget.value);
  return html`<input class="input" type="date" value=${value} min=${min} max=${max} aria-label=${label} onInput=${on} onChange=${on} />`;
}

/**
 * Section « Activité » : formule et tarif, prochaine échéance, séances du forfait (celles faites au-delà, dites telles
 * quelles), paiements (échéance, et jour de l'encaissement), et les gestes « Renouveler le forfait », « Formule et
 * tarif », « Ajouter un paiement », « Marquer payé ». Tout est annulable.
 * @param {{ w: World, client: Client, now: number }} props
 */
export function ActivitySection({ w, client, now }) {
  const toast = useToast();
  const [sheet, setSheet] = useState(/** @type {''|'paiement'|'formule'|'forfait'} */ (""));
  const b = client.billing || /** @type {any} */ ({ formula: "mensuel", price: 0, start: "", payments: [] });
  const first = client.firstName || "ton élève";
  const pays = [...(b.payments || [])].sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
  const per = b.formula === "mensuel" ? " par mois" : b.formula === "forfait" ? " le forfait" : " la séance";
  const f = forfaitCount(b);
  const due = pays.filter(p => p.status !== "paye").reduce((s, p) => s + (Number.isFinite(p.amount) ? p.amount : 0), 0);
  const closed = client.status === "termine";
  const next = !closed && b.price > 0 && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : "";
  const waiting = !!next && awaitingInvite(client, daysOf(w, client.id));
  const day = Number.isInteger(b.dueDay) && b.dueDay >= 1 && b.dueDay <= 31 ? b.dueDay : next ? domOf(next) : 0;
  const later = waiting ? `, ou le jour où ${first} rejoint ton suivi si c'est plus tard` : "";
  const nextLine = !next ? ""
    : b.formula === "forfait" ? `${dot(`Paiement du forfait : ${fmtShort(next)}${later}`)} Il s'ajoute « en attente » ce jour-là.`
    : b.formula !== "mensuel" ? ""
    : waiting ? `${dot(`Première échéance : ${fmtShort(next)}${later}`)} Puis chaque mois.`
    : `Prochaine échéance : ${fmtShort(next)}, puis ${everyMonth(day)}.${client.status === "en_pause" ? " Rien n'est dû pendant la pause." : ""}`;
  const forfaitText = !f ? "" : f.left > 0 ? plural(f.left, "séance restante", "séances restantes")
    : f.over > 0 ? `${plural(f.over, "séance")} au-delà du forfait, encore ${f.over > 1 ? "dues" : "due"}. Renouvelle-le, ou ajoute un paiement.`
    : "Forfait terminé : pense au renouvellement.";
  const close = () => setSheet("");
  /** @param {''|'paiement'|'formule'|'forfait'} s */
  const open = s => { haptic("tap"); setSheet(s); };
  /** @param {import("../../lib/types.js").Payment} p */
  const paid = p => {
    const t = Date.now();
    const token = store.update(`Paiement ${deNom(first)} marqué payé`, x => markPaid(x, { clientId: client.id, paymentId: p.id }, t));
    if (!token) return;
    haptic("success");
    toast(`${eur(p.amount)} marqués payés, encaissés aujourd'hui.`, { tone: "ok", undo: () => store.revert(token) });
  };
  /** Montant et échéance ; payé un autre jour : aussi le jour de l'encaissement. @param {import("../../lib/types.js").Payment} p */
  const payLine = p => (p.status !== "paye" ? `${eur(p.amount)} · échéance ${fmtShort(p.date)}`
    : isKey(p.paidOn) && p.paidOn !== p.date ? `${eur(p.amount)} · échéance ${fmtDM(p.date)} · encaissé le ${fmtDM(/** @type {string} */ (p.paidOn))}`
    : `${eur(p.amount)} · ${fmtShort(p.date)}`);
  return html`<div class="stack" style="--gap:14px">
    ${client.format === "hybride" && html`<${CoachDays} client=${client} />`}
    <div class="card pad flat stack" style="--gap:10px">
      <div class="between" style="align-items:flex-start">
        <div class="stack" style="--gap:2px"><span class="strong">${f ? `Forfait de ${plural(f.total, "séance")}` : FORMULA_LABEL[b.formula] || "Formule"}</span>
          <span class="small sub tnum">${b.price > 0 ? `${eur(b.price)}${per}` : "Tarif non renseigné"}${b.start ? ` · depuis le ${fmtShort(b.start)}` : ""}</span></div>
        ${due > 0 ? html`<${Status} tone="warn" icon="clock" label=${`${eur(due)} à recevoir`} />`
          : f && f.over > 0 ? html`<${Status} tone="warn" icon="triangle-alert" label="Forfait dépassé" />`
          : html`<${Status} tone="ok" icon="circle-check" label="À jour" />`}
      </div>
      ${nextLine && html`<span class="xs muted">${nextLine}</span>`}
      ${f && html`<div class="stack" style="--gap:6px">
        <div class="between xs"><span>Séances du forfait</span><span class="tnum strong">${f.used} sur ${f.total}</span></div>
        <${ProgressBar} value=${f.used / f.total} tone=${f.left <= 1 ? "warn" : "accent"}
          label=${`${plural(f.used, "séance faite", "séances faites")} sur ${f.total}${f.over ? `, dont ${f.over} au-delà du forfait` : ""}`} />
        <span class=${f.over ? "xs strong" : "xs muted"}>${forfaitText}</span>
      </div>`}
      <div class="ca-row-acts">
        ${f && !closed && html`<${Button} kind=${f.left <= FORFAIT_SOON_LEFT ? "primary" : "secondary"} icon="repeat" onClick=${() => open("forfait")}>Renouveler le forfait<//>`}
        <${Button} kind="secondary" icon="pencil" onClick=${() => open("formule")}>Formule et tarif<//>
      </div>
    </div>
    <div class="between"><h3 class="ca-h4">Paiements</h3>
      <button type="button" class="btn ghost ca-tap" onClick=${() => open("paiement")}><${Icon} name="plus" />Ajouter un paiement</button></div>
    ${pays.length ? html`<ul class="list plain">
      ${pays.slice(0, 12).map(p => {
        const st = PAY_STATUS[p.status] || PAY_STATUS.en_attente;
        return html`<li key=${p.id} class="row ca-pay">
          <span class="grow stack" style="--gap:2px"><span class="title clamp1">${p.label || `Paiement du ${fmtShort(p.date)}`}</span>
            <span class="subline tnum">${payLine(p)}</span></span>
          ${p.status === "paye" ? html`<${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />`
            : html`<span class="ca-paycol"><${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />
                <button type="button" class="btn secondary ca-tap" onClick=${() => paid(p)}>Marquer payé</button></span>`}
        </li>`;
      })}
    </ul>` : html`<p class="small muted">Aucun paiement enregistré.</p>`}
    ${pays.length > 12 && html`<p class="xs muted">Les 12 derniers sur ${pays.length}. L'export CSV de l'écran Activité les donne tous, année par année.</p>`}
    ${sheet === "paiement" && html`<${PaymentSheet} client=${client} now=${now} onClose=${close} />`}
    ${sheet === "formule" && html`<${BillingSheet} client=${client} now=${now} onClose=${close} />`}
    ${sheet === "forfait" && html`<${RenewSheet} client=${client} now=${now} onClose=${close} />`}
  </div>`;
}

const DAY_SHORT = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const DAY_LONG = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

/**
 * Jours des séances avec le coach d'un élève hybride (K8 : `client.coachDays`, 1 = lundi). Ces jours-là, une séance
 * prévue n'est jamais décalée ; non notée, elle devient une carte « Absence » dans la file.
 * @param {{ client: Client }} props
 */
function CoachDays({ client }) {
  const toast = useToast();
  const first = client.firstName || "ton élève";
  const days = Array.isArray(client.coachDays) ? client.coachDays.filter(d => Number.isInteger(d) && d >= 1 && d <= 7) : [];
  /** @param {number} d */
  const toggle = d => {
    const next = days.includes(d) ? days.filter(x => x !== d) : [...days, d].sort((a, b) => a - b);
    const t = Date.now();
    const token = store.update(`Jours avec ${first}`, x => updateClient(x, { clientId: client.id, coachDays: next.length ? next : null }, t));
    if (!token) { toast("Rien n'a changé.", { tone: "danger" }); return; }
    haptic("tick");
    toast(next.length ? `Séances avec toi : ${joinFr(next.map(n => DAY_LONG[n - 1]))}.` : `Plus de jour fixe avec ${first} : tout se fait à distance.`, { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="card pad flat stack" style="--gap:10px">
    <div class="stack" style="--gap:2px"><span class="strong">Séances avec toi</span>
      <span class="small sub">${days.length ? `Ces jours-là, une séance non notée n'est jamais décalée : tu choisis la suite.` : `Choisis les jours où ${first} s'entraîne avec toi. Les autres jours, tout se fait à distance.`}</span></div>
    <div class="ca-days" role="group" aria-label="Jours des séances avec toi">
      ${DAY_SHORT.map((l, i) => html`<button type="button" key=${l} class="ca-day" aria-pressed=${String(days.includes(i + 1))} aria-label=${DAY_LONG[i]} onClick=${() => toggle(i + 1)}>${l}</button>`)}
    </div>
  </div>`;
}

/**
 * Feuille « Ajouter un paiement ». Échéance à venir (mensuel) : le paiement peut être daté de cette échéance (payé
 * d'avance) ; ce jour-là, rien de plus ne sera demandé. Déjà payé : encaissé aujourd'hui.
 * @param {{ client: Client, now: number, onClose: () => void }} props
 */
function PaymentSheet({ client, now, onClose }) {
  const toast = useToast();
  const b = client.billing || /** @type {any} */ ({});
  const today = todayOf(client, now);
  const ahead = client.status !== "termine" && isKey(b.nextDue) && b.nextDue > today ? /** @type {string} */ (b.nextDue) : "";
  const [amount, setAmount] = useState(priceField(b.price));
  const [status, setStatus] = useState(/** @type {'paye'|'en_attente'} */ ("paye"));
  const [when, setWhen] = useState(/** @type {'today'|'due'} */ ("today"));
  const [label, setLabel] = useState("");
  const n = euros(amount);
  const ok = n !== null && n > 0;
  const first = client.firstName || "ton élève";
  const date = when === "due" && ahead ? ahead : undefined;
  const save = () => {
    if (!ok) return;
    const t = Date.now();
    const token = store.update(`Paiement ajouté pour ${first}`, x => addPayment(x, { clientId: client.id, amount: n, status, date, label: label.trim() || undefined }, t));
    if (!token) { toast("Ce paiement n'a pas pu être ajouté.", { tone: "danger" }); return; }
    haptic("success");
    toast(dot(`Paiement de ${eur(/** @type {number} */ (n))} ajouté${date ? ` pour l'échéance du ${fmtDM(date)}` : ""}${status === "paye" ? ", encaissé aujourd'hui" : ""}`), { tone: "ok", undo: () => store.revert(token) });
    onClose();
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title="Ajouter un paiement"
      footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!ok} onClick=${save}>Ajouter<//>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <${Field} label="Montant (€)" error=${amount && !ok ? "Indique un montant, par exemple 60 ou 59,90." : null}>
        <${Input} value=${amount} onInput=${setAmount} inputMode="decimal" placeholder="60" label="Montant en euros" onEnter=${save} autoFocus=${true} />
      <//>
      ${ahead && html`<div class="field"><span class="label">Date du paiement</span>
        <${Segmented} label="Date du paiement" value=${when} onChange=${(/** @type {'today'|'due'} */ v) => setWhen(v)}
          options=${[{ value: "today", label: "Aujourd'hui" }, { value: "due", label: `Échéance du ${fmtDM(ahead)}` }]} />
      </div>`}
      <${Field} label="Libellé (facultatif)" hint=${date ? `Daté de l'échéance du ${fmtShort(date)} : ce jour-là, rien de plus ne sera demandé.` : dot(`Daté d'aujourd'hui, ${fmtShort(today)}`)}>
        <${Input} value=${label} onInput=${setLabel} placeholder="Séance du 12 déc., forfait 10 séances…" maxLength=${80} label="Libellé du paiement" />
      <//>
      <${Segmented} label="Statut" value=${status} onChange=${(/** @type {'paye'|'en_attente'} */ v) => setStatus(v)}
        options=${[{ value: "paye", label: "Déjà payé", icon: "circle-check" }, { value: "en_attente", label: "En attente", icon: "clock" }]} />
    </div>
  <//>`;
}

/** @typedef {'mensuel'|'forfait'|'seance'} Formula */

/**
 * Feuille « Formule et tarif » : formule (mensuel, forfait, à la séance), prix ; forfait : séances prévues, déjà faites,
 * début ; mensuel : prochaine échéance (puis le même jour chaque mois, le paiement s'ajoutant « en attente »). Passer au
 * forfait peut enregistrer son paiement (coché). Les paiements déjà notés ne changent pas. Annulable.
 * @param {{ client: Client, now: number, onClose: () => void }} props
 */
export function BillingSheet({ client, now, onClose }) {
  const toast = useToast();
  const b = client.billing || /** @type {any} */ ({});
  const first = client.firstName || "ton élève";
  const today = todayOf(client, now);
  const cur = /** @type {Formula} */ (b.formula === "forfait" || b.formula === "seance" ? b.formula : "mensuel");
  const f0 = forfaitNums(b);
  const [formula, setFormula] = useState(cur);
  const [price, setPrice] = useState(priceField(b.price));
  const [total, setTotal] = useState(f0.total || 10);
  const [used, setUsed] = useState(f0.used);
  const [start, setStart] = useState(cur === "forfait" && isKey(b.start) ? /** @type {string} */ (b.start) : today);
  const [due, setDue] = useState(cur === "mensuel" && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : today);
  const [record, setRecord] = useState(true);
  const [status, setStatus] = useState(/** @type {'en_attente'|'paye'} */ ("en_attente"));
  const n = euros(price);
  const startOk = isKey(start) && start <= today;
  const dueOk = isKey(due) && (due >= today || due === b.nextDue);
  const ok = n !== null && (formula !== "forfait" || startOk) && (formula !== "mensuel" || dueOk);
  const over = Math.max(0, used - total);
  const toForfait = formula === "forfait" && cur !== "forfait";
  const pays = toForfait && record && n !== null && n > 0;
  const save = () => {
    if (!ok || n === null) return;
    /** @type {any} */
    const args = { clientId: client.id, formula, price: n };
    if (formula === "forfait") {
      Object.assign(args, { sessionsTotal: total, sessionsUsed: used, start });
      if (toForfait) args.nextDue = null;
    } else {
      if (formula !== cur) args.start = today;
      if (formula === "seance") args.nextDue = null;
      else if (cur !== "mensuel" || due !== b.nextDue) args.nextDue = due;
    }
    const t = Date.now();
    const pay = { clientId: client.id, amount: n, date: start, status, label: `Forfait ${plural(total, "séance")}`, id: `pay_${client.id}_forfait_${start}` };
    const token = store.update(`Formule ${deNom(first)}`, x => {
      let y = setBilling(x, args, t);
      if (y === x) return x;
      if (pays) { const z = addPayment(y, pay, t); if (z === y) return x; y = z; }
      return syncBilling(y, client.id, t); // échéance d'aujourd'hui : son paiement « en attente » tout de suite
    });
    if (!token) { toast("Rien n'a changé.", { tone: "danger" }); return; }
    haptic("success");
    const what = formula === "mensuel" ? `${eur(n)} par mois` : formula === "forfait" ? `forfait de ${plural(total, "séance")} à ${eur(n)}` : `${eur(n)} la séance`;
    const then = pays ? (status === "paye" ? ", encaissé aujourd'hui" : ", paiement en attente")
      : args.nextDue ? `, échéance ${due === today ? "aujourd'hui" : `le ${fmtDM(due)}`}` : "";
    toast(dot(`Formule ${deNom(first)} : ${what}${then}`), { tone: "ok", undo: () => store.revert(token) });
    onClose();
  };
  const priceLabel = formula === "mensuel" ? "Prix par mois (€)" : formula === "forfait" ? "Prix du forfait (€)" : "Prix par séance (€)";
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Formule et tarif ${deNom(first)}`}
      footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!ok} onClick=${save}>Enregistrer<//>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <div class="field"><span class="label">Formule</span>
        <${Segmented} label="Formule" value=${formula} onChange=${(/** @type {Formula} */ v) => setFormula(v)}
          options=${[{ value: "mensuel", label: "Mensuel" }, { value: "forfait", label: "Forfait" }, { value: "seance", label: "À la séance" }]} />
      </div>
      <${Field} label=${priceLabel} error=${price && n === null ? "Indique un montant, par exemple 120 ou 59,90." : null}>
        <${Input} value=${price} onInput=${setPrice} inputMode="decimal" placeholder="120" label=${priceLabel.replace(" (€)", " en euros")} onEnter=${save} />
      <//>
      ${formula === "forfait" && html`
        <div class="ca-log-f"><span class="small">Séances dans le forfait</span>
          <${Stepper} value=${total} onChange=${(/** @type {number|null} */ v) => setTotal(Math.max(1, Math.round(v || 1)))} min=${1} max=${100} step=${1} decimals=${0} label="Séances dans le forfait" /></div>
        <div class="ca-log-f"><span class="small">Séances déjà faites</span>
          <${Stepper} value=${used} onChange=${(/** @type {number|null} */ v) => setUsed(Math.max(0, Math.round(v || 0)))} min=${0} max=${500} step=${1} decimals=${0} label="Séances déjà faites" />
          ${over > 0 && html`<span class="xs strong">${plural(over, "séance")} au-delà du forfait, encore ${over > 1 ? "dues" : "due"}.</span>`}</div>
        <${Field} label="Début du forfait" error=${startOk ? null : "Choisis aujourd'hui ou un jour passé."} hint=${`Le ${fmtLong(start)}.`}>
          <${DateInput} value=${start} onInput=${setStart} max=${today} label="Début du forfait" />
        <//>
        ${toForfait && html`<${List}>
          <${ToggleRow} icon="euro" tone="neutral" title="Noter le paiement" checked=${record && n !== null && n > 0} onChange=${setRecord}
            disabled=${n === null || n <= 0} sub=${n !== null && n > 0 ? `Forfait de ${eur(n)}, daté de son début.` : "Indique d'abord son prix."} />
        <//>`}
        ${pays && html`<${Segmented} label="Paiement du forfait" value=${status} onChange=${(/** @type {'en_attente'|'paye'} */ v) => setStatus(v)}
          options=${[{ value: "en_attente", label: "En attente", icon: "clock" }, { value: "paye", label: "Déjà payé", icon: "circle-check" }]} />`}`}
      ${formula === "mensuel" && html`<${Field} label="Prochaine échéance" error=${dueOk ? null : "Choisis aujourd'hui ou un jour à venir."}
          hint=${`${due === today ? "Aujourd'hui" : `Le ${fmtLong(due)}`}, puis ${everyMonth(domOf(due))} : à chaque échéance, le paiement s'ajoute « en attente ».`}>
        <${DateInput} value=${due} onInput=${setDue} min=${today} label="Prochaine échéance" />
      <//>`}
      ${formula === "seance" && html`<p class="small sub" style="margin:0">Chaque séance notée devient un paiement « en attente ». Tu le suis dans Activité.</p>`}
      ${formula !== cur && html`<${Notice}>Les paiements déjà enregistrés ne changent pas.<//>`}
    </div>
  <//>`;
}

/**
 * Feuille « Renouveler le forfait » : nouveau forfait dès aujourd'hui, 0 séance faite, même nombre de séances et même
 * prix par défaut (modifiables). Séances faites au-delà de l'ancien : dites telles quelles ; le coach peut les déduire
 * du nouveau. Paiement du nouveau forfait enregistré par défaut : en attente, ou déjà payé (encaissé aujourd'hui).
 * @param {{ client: Client, now: number, onClose: () => void }} props
 */
export function RenewSheet({ client, now, onClose }) {
  const toast = useToast();
  const b = client.billing || /** @type {any} */ ({});
  const first = client.firstName || "ton élève";
  const today = todayOf(client, now);
  const f0 = forfaitNums(b);
  // Forfait acheté, sans les séances reportées au renouvellement précédent (12 = 10 + 2 reportées → 10).
  const bought = f0.total - (Number.isInteger(b.carried) && b.carried > 0 && b.carried < f0.total ? b.carried : 0);
  // Déjà commencé ou renouvelé aujourd'hui : le moteur refuse un deuxième renouvellement (il doublerait les séances).
  const renewedToday = b.formula === "forfait" && b.start === today;
  const [total, setTotal] = useState(bought || 10);
  const [price, setPrice] = useState(priceField(b.price));
  const [carry, setCarry] = useState(false);
  const [keep, setKeep] = useState(true);
  const [record, setRecord] = useState(true);
  const [status, setStatus] = useState(/** @type {'en_attente'|'paye'} */ ("en_attente"));
  const n = euros(price);
  const ok = n !== null;
  const used = carry ? Math.min(500, f0.over) : 0;
  // Renouvelé avant la fin : les séances restantes (déjà payées) passent dans le nouveau forfait, en plus.
  const left = f0.left > 0 && keep ? Math.min(500 - total, f0.left) : 0;
  const pays = record && n !== null && n > 0;
  const save = () => {
    if (!ok || n === null || renewedToday) return;
    const t = Date.now();
    const args = { clientId: client.id, sessionsTotal: total, price: n, sessionsUsed: used, carry: left, payment: pays ? status : null };
    const token = store.update(`Forfait ${deNom(first)} renouvelé`, x => renewForfait(x, args, t));
    if (!token) { toast("Le forfait n'a pas pu être renouvelé.", { tone: "danger" }); return; }
    haptic("success");
    toast(dot(`Forfait ${deNom(first)} renouvelé : ${plural(total, "séance")}${left ? ` + ${plural(left, "reportée", "reportées")}` : ""}, ${eur(n)}${pays ? (status === "paye" ? ", encaissé aujourd'hui" : ", paiement en attente") : ""}`), { tone: "ok", undo: () => store.revert(token) });
    onClose();
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Renouveler le forfait ${deNom(first)}`}
      footer=${renewedToday ? html`<${Button} kind="primary" onClick=${onClose}>Fermer<//>`
        : html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="repeat" disabled=${!ok} onClick=${save}>Renouveler<//>`}>
    ${renewedToday ? html`<div class="stack ca-scope" style="--gap:10px">
      <p style="margin:0"><strong>Forfait déjà pris aujourd'hui.</strong> ${dot(`Le forfait ${deNom(first)} (${plural(f0.total, "séance")}${b.price > 0 ? `, ${eur(b.price)}` : ""}) a commencé aujourd'hui`)}</p>
      <p class="small sub" style="margin:0">Le renouveler une deuxième fois aujourd'hui doublerait les séances. Pour corriger un chiffre, passe par « Formule et tarif » ; pour un paiement, par « Paiements ».</p>
    </div>` : html`<div class="stack ca-scope" style="--gap:14px">
      <p class="small sub" style="margin:0">${f0.total > 0 ? `${dot(`Forfait actuel : ${plural(f0.used, "séance faite", "séances faites")} sur ${f0.total}${isKey(b.start) ? `, depuis le ${fmtShort(b.start)}` : ""}${f0.over ? `, dont ${f0.over} au-delà` : ""}`)} ` : ""}Le nouveau commence aujourd'hui, ${fmtLong(today)}.</p>
      <div class="ca-log-f"><span class="small">Séances dans le nouveau forfait</span>
        <${Stepper} value=${total} onChange=${(/** @type {number|null} */ v) => setTotal(Math.max(1, Math.round(v || 1)))} min=${1} max=${100} step=${1} decimals=${0} label="Séances dans le nouveau forfait" /></div>
      <${Field} label="Prix du forfait (€)" error=${price && !ok ? "Indique un montant, par exemple 450 ou 59,90." : null}>
        <${Input} value=${price} onInput=${setPrice} inputMode="decimal" placeholder="450" label="Prix du forfait en euros" onEnter=${save} />
      <//>
      <${List}>
        ${f0.over > 0 && html`<${ToggleRow} icon="repeat" tone="warn" title=${f0.over > 1 ? `Déduire les ${f0.over} séances` : "Déduire la séance en plus"} checked=${carry} onChange=${setCarry}
          sub=${carry ? (used > total ? `Il démarre à ${used} sur ${total} : ${used - total} déjà au-delà.` : `Le nouveau forfait démarre à ${used} sur ${total}.`)
            : `Sinon, ${f0.over > 1 ? "elles restent dues" : "elle reste due"} à part.`} />`}
        ${f0.left > 0 && html`<${ToggleRow} icon="repeat" tone="ok" title=${f0.left > 1 ? `Reporter les ${f0.left} séances` : "Reporter 1 séance"} checked=${keep} onChange=${setKeep}
          sub=${keep ? `Le nouveau forfait compte ${total + left} séances : ${total} + ${left}.` : `Sinon, ${f0.left > 1 ? "elles ne comptent plus" : "elle ne compte plus"}.`} />`}
        <${ToggleRow} icon="euro" tone="neutral" title="Noter le paiement" checked=${pays} onChange=${setRecord}
          disabled=${n === null || n <= 0} sub=${n !== null && n > 0 ? `Forfait de ${eur(n)}, daté d'aujourd'hui.` : "Prix à 0 : aucun paiement."} />
      <//>
      ${pays && html`<${Segmented} label="Paiement du forfait" value=${status} onChange=${(/** @type {'en_attente'|'paye'} */ v) => setStatus(v)}
        options=${[{ value: "en_attente", label: "En attente", icon: "clock" }, { value: "paye", label: "Déjà payé", icon: "circle-check" }]} />`}
    </div>`}
  <//>`;
}

/**
 * Section « Notes » privées.
 * @param {{ w: World, client: Client, now: number }} props
 */
export function NotesSection({ client, now }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const first = client.firstName || "ton élève";
  const notes = [...(client.notes || [])].sort((a, b) => b.at - a.at);
  const add = () => {
    const t0 = text.trim();
    if (!t0) return;
    const t = Date.now();
    const token = store.update(`Note sur ${first}`, x => addNote(x, { clientId: client.id, text: t0 }, t));
    if (!token) return;
    haptic("success");
    setText("");
    toast("Note ajoutée.", { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {import("../../lib/types.js").Note} n */
  const del = n => {
    const token = store.update(`Note supprimée (${first})`, x => removeNote(x, { clientId: client.id, noteId: n.id }, Date.now()));
    if (!token) return;
    haptic("tap");
    toast("Note supprimée.", { undo: () => store.revert(token) });
  };
  return html`<div class="stack" style="--gap:12px">
    <p class="ca-private"><${Icon} name="lock" /><span>Visibles par toi seulement. ${first} ne les voit jamais, ton copilote non plus.</span></p>
    <div class="stack" style="--gap:8px">
      <${TextArea} value=${text} onInput=${setText} rows=${3} label=${`Nouvelle note sur ${first}`} placeholder="Ce que tu veux retenir : contexte, préférences, objectifs…" onSubmit=${add} />
      <div class="ca-row-acts"><${Button} kind="secondary" icon="plus" disabled=${!text.trim()} onClick=${add}>Ajouter la note<//></div>
    </div>
    ${notes.length ? html`<ul class="ca-notes">
      ${notes.map(n => html`<li key=${n.id} class="ca-note-item">
        <div class="grow stack" style="--gap:4px">
          <span class="xs muted">${fmtShort(dayKey(n.at, tzOf(client)))} · ${fmtAgo(n.at, now)}</span>
          <p class="small pre wrap-any">${n.text}</p>
        </div>
        <${IconButton} icon="trash-2" label="Supprimer cette note" onClick=${() => del(n)} />
      </li>`)}
    </ul>` : html`<p class="small muted">Aucune note pour l'instant.</p>`}
  </div>`;
}
