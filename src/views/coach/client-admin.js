// @ts-check
/* Fiche élève : « Nutrition » (mode de suivi et cible), « Activité » (formule, séances du forfait, paiements ; feuilles
   « Formule et tarif », « Renouveler le forfait », « Ajouter un paiement ») et « Notes » privées du coach. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, fmtDM, fmtLong, dayKey, fmtAgo, isKey } from "../../lib/dates.js";
import { eur, parseEuros, num, joinFr, plural } from "../../lib/format.js";
import { editPayment, removePayment, addPayment, setBilling, renewForfait, syncBilling, awaitingInvite, daysOf, addNote, removeNote, editNote, todayOf, tzOf, coachTzOf, updateClient, nutritionModeOf, coachTargetsOf, nutritionFor, PAY_METHODS, forfaitUsedText } from "../../engine/index.js";
import { Button, IconButton, Status, ProgressBar, Field, Input, TextArea, Segmented, Choices, Stepper, Notice, List, ToggleRow, Chip, Chips } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { FORMULA_LABEL, PAY_STATUS, deNom, queNom } from "./queue-logic.js";
import { forfaitCount, FORFAIT_SOON_LEFT, statusOf, isLate, payStatusText, PAY_METHOD_LABEL, methodPhrase, amountDoubt, cents, pauseMoneyText, pastPauseDues } from "./activity-data.js";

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
  // Manger moins n'a pas de sens en ce moment (grossesse, feu vert attendu…) : le moteur dit pourquoi au coach.
  const note = nut && nut.coachNote ? ` ${nut.coachNote}` : "";
  if ((!t || !Number.isFinite(t.kcal)) && note) return note.trim();
  if (!t || !Number.isFinite(t.kcal)) {
    const miss = nut && Array.isArray(nut.missing) ? nut.missing.map((/** @type {string} */ k) => MISSING[k] || k) : [];
    return miss.length ? `Pas encore de cible : il manque ${joinFr(miss)}. Tu peux aussi la fixer toi-même.` : "Pas encore de cible : fixe-la toi-même.";
  }
  const what = mode === "macros" && Number.isFinite(t.protein) && t.protein > 0 ? `${num(t.kcal, 0)} kcal et ${num(t.protein, 0)} g de protéines par jour` : `${num(t.kcal, 0)} kcal par jour`;
  // Jamais son poids ici : l'élève ne le partage peut-être pas (VE-10).
  return `${t.byCoach ? `Cible fixée par toi : ${what}.` : t.rest ? `Cible d'entretien calculée par l'app : ${what}.` : `Cible calculée pour son poids et son objectif : ${what}.`}${note}`;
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
const forfaitNums = b => forfaitCount(b) || { total: 0, used: 0, left: 0, over: 0, absences: 0 };
/**
 * Montant saisi en euros, de 0 à 100 000 ; sinon null. « 1.500 » et « 1 500 » font 1 500 €, « 59,90 » 59,90 €,
 * « 1e3 » est refusé (voir parseEuros). @param {string} s
 */
export const euros = s => { const n = parseEuros(s); return Number.isFinite(n) && n >= 0 && n <= 100000 ? n : null; };
/** Aide sous un champ de montant : ce que l'app a compris (« Montant lu : 1 500 € »), ou l'erreur. @param {string} text */
export function amountHelp(text) {
  const t = String(text || "").trim();
  if (!t) return { hint: null, error: null };
  const n = euros(t);
  if (n === null) return { hint: null, error: Number.isFinite(parseEuros(t)) ? `Au plus ${eur(100000)}.` : "Écris 1500 ou 59,90." };
  return { hint: `Montant lu : ${eur(n)}`, error: null };
}
/** Montant dans un champ (« 59,9 »), vide s'il n'y en a pas. @param {unknown} v */
const priceField = v => (typeof v === "number" && Number.isFinite(v) && v > 0 ? String(v).replace(".", ",") : "");

/**
 * Champ date du navigateur (« AAAA-MM-JJ »), même style et même hauteur que les autres champs.
 * @param {{ value: string, onInput: (v: string) => void, min?: string, max?: string, label: string }} p
 */
export function DateInput({ value, onInput, min, max, label }) {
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
  const [sheet, setSheet] = useState(/** @type {''|'paiement'|'formule'|'forfait'} */ (""));
  const [edit, setEdit] = useState(/** @type {{id: string, mode: 'encaisser'|'modifier'}|null} */ (null));
  const b = client.billing || /** @type {any} */ ({ formula: "mensuel", price: 0, start: "", payments: [] });
  const first = client.firstName || "ton élève";
  const pays = [...(b.payments || [])].filter(p => p && typeof p.id === "string" && isKey(p.date)).sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
  const per = b.formula === "mensuel" ? " par mois" : b.formula === "forfait" ? " le forfait" : " la séance";
  const f = forfaitCount(b);
  const ctoday = todayOf(client, now);
  // Même règle que la file et l'écran Activité : en attente depuis plus de 7 jours, c'est en retard.
  const due = pays.filter(p => p.status !== "paye").reduce((s, p) => s + cents(p.amount), 0) / 100;
  const late = pays.filter(p => isLate(p, ctoday)).reduce((s, p) => s + cents(p.amount), 0) / 100;
  const closed = client.status === "termine";
  const next = !closed && b.price > 0 && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : "";
  const waiting = !!next && awaitingInvite(client, daysOf(w, client.id));
  const day = Number.isInteger(b.dueDay) && b.dueDay >= 1 && b.dueDay <= 31 ? b.dueDay : next ? domOf(next) : 0;
  // Invitation pas encore ouverte : rien n'est dû avant l'arrivée ; l'échéance tombe le jour où l'élève commence
  // (ou à la date prévue, si elle est plus tard).
  const arrival = `le jour où ${first} commence`;
  const when = waiting ? (next > ctoday ? `${fmtShort(next)}, ou ${arrival} si c'est plus tard` : arrival) : fmtShort(next);
  const nextLine = !next ? ""
    // En pause : les mêmes mots que la feuille de pause et qu'Activité (échéances suspendues, la suivante demandée).
    : client.status === "en_pause" && !waiting && (b.formula === "mensuel" || b.formula === "forfait") ? pauseMoneyText(client, ctoday, { pending: false })
    : b.formula === "forfait" ? `${dot(`Paiement du forfait : ${when}`)} Il s'ajoute « en attente » ce jour-là.`
    : b.formula !== "mensuel" ? ""
    : waiting ? `${dot(`Première échéance : ${when}`)} Puis chaque mois.`
    : `Prochaine échéance : ${fmtShort(next)}, puis ${everyMonth(day)}.`;
  const forfaitText = !f ? "" : f.left > 0 ? `${plural(f.left, "séance restante", "séances restantes")}${f.absences ? ` · ${plural(f.absences, "absence décomptée", "absences décomptées")}` : ""}`
    : f.over > 0 ? `${plural(f.over, "séance")} au-delà du forfait, encore ${f.over > 1 ? "dues" : "due"}. Renouvelle-le, ou ajoute un paiement.`
    : "Forfait terminé : pense au renouvellement.";
  const close = () => setSheet("");
  /** @param {''|'paiement'|'formule'|'forfait'} s */
  const open = s => { haptic("tap"); setSheet(s); };
  /** @param {import("../../lib/types.js").Payment} p @param {'encaisser'|'modifier'} mode */
  const openPay = (p, mode) => { haptic("tap"); setEdit({ id: p.id, mode }); };
  const editing = edit ? pays.find(p => p.id === edit.id) || null : null;
  /** Montant et échéance ; payé : le jour de l'encaissement et le mode s'il est noté. @param {import("../../lib/types.js").Payment} p */
  const payLine = p => {
    if (p.status !== "paye") return `${eur(p.amount)} · échéance ${fmtShort(p.date)}`;
    const how = PAY_METHOD_LABEL[String(p.method)] || "";
    const on = isKey(p.paidOn) && p.paidOn !== p.date ? `échéance ${fmtDM(p.date)} · encaissé le ${fmtDM(/** @type {string} */ (p.paidOn))}` : fmtShort(p.date);
    return `${eur(p.amount)} · ${on}${how ? ` · ${how.toLowerCase()}` : ""}`;
  };
  return html`<div class="stack" style="--gap:14px">
    ${client.format === "hybride" && html`<${CoachDays} client=${client} />`}
    <div class="card pad flat stack" style="--gap:10px">
      <div class="between" style="align-items:flex-start">
        <div class="stack" style="--gap:2px"><span class="strong">${f ? `Forfait de ${plural(f.total, "séance")}` : FORMULA_LABEL[b.formula] || "Formule"}</span>
          <span class="small sub tnum">${b.price > 0 ? `${eur(b.price)}${per}` : "Tarif non renseigné"}${b.start ? ` · depuis le ${fmtShort(b.start)}` : ""}</span></div>
        ${late > 0 ? html`<${Status} tone="danger" icon="triangle-alert" label=${`${eur(late)} en retard`} />`
          : due > 0 ? html`<${Status} tone="warn" icon="clock" label=${`${eur(due)} à recevoir`} />`
          : f && f.over > 0 ? html`<${Status} tone="warn" icon="triangle-alert" label="Forfait dépassé" />`
          : html`<${Status} tone="ok" icon="circle-check" label="À jour" />`}
      </div>
      ${nextLine && html`<span class="xs muted">${nextLine}</span>`}
      ${f && html`<div class="stack" style="--gap:6px">
        <div class="between xs"><span>Séances décomptées</span><span class="tnum strong">${f.used} sur ${f.total}</span></div>
        <${ProgressBar} value=${f.used / f.total} tone=${f.left <= 1 ? "warn" : "accent"}
          label=${`${forfaitUsedText(f)}${f.over ? `, soit ${f.over} au-delà du forfait` : ""}`} />
        <span class=${f.over ? "xs strong" : "xs muted"}>${forfaitText}</span>
      </div>`}
      <div class="ca-row-acts">
        ${f && !closed && html`<${Button} kind=${f.left <= FORFAIT_SOON_LEFT ? "primary" : "secondary"} icon="repeat" onClick=${() => open("forfait")}>Renouveler le forfait<//>`}
        <${Button} kind="secondary" icon="pencil" onClick=${() => open("formule")}>Formule et tarif<//>
      </div>
    </div>
    <div class="between"><h3 class="ca-h4">Paiements</h3>
      <button type="button" class="btn ghost ca-tap" onClick=${() => open("paiement")}><${Icon} name="plus" />Ajouter un paiement</button></div>
    ${pays.length ? html`<ul class="list plain ca-pays">
      ${pays.slice(0, 12).map(p => {
        const st = PAY_STATUS[statusOf(p, ctoday)] || PAY_STATUS.en_attente;
        const label = p.label || `Paiement du ${fmtShort(p.date)}`;
        const status = payStatusText(p, ctoday);
        return html`<li key=${p.id} class="row ca-pay">
          <button type="button" class="ca-pay-main" onClick=${() => openPay(p, "modifier")}
              aria-label=${`${label}, ${eur(p.amount)}, ${status.toLowerCase()} : corriger ou supprimer`}>
            <span class="grow stack" style="--gap:2px"><span class="title clamp1">${label}</span>
              <span class="subline tnum">${payLine(p)}</span></span>
            <${Status} tone=${st.tone} icon=${st.icon} label=${status} />
            <${Icon} name="chevron-right" class="chev" />
          </button>
          ${p.status !== "paye" && html`<button type="button" class="btn secondary ca-tap ca-pay-act" onClick=${() => openPay(p, "encaisser")}>Marquer payé</button>`}
        </li>`;
      })}
    </ul>
    <p class="xs muted">Touche un paiement pour le corriger ou le supprimer.</p>` : html`<p class="small muted">Aucun paiement enregistré.</p>`}
    ${pays.length > 12 && html`<p class="xs muted">Les 12 derniers sur ${pays.length}. L'export CSV de l'écran Activité les donne tous, année par année.</p>`}
    ${pastPauseDues(client, ctoday).map(t => html`<p key=${t} class="xs muted">${t}</p>`)}
    ${editing && edit && html`<${PaySheet} key=${editing.id} w=${w} client=${client} payment=${editing} mode=${edit.mode} now=${now} onClose=${() => setEdit(null)} />`}
    ${sheet === "paiement" && html`<${PaymentSheet} w=${w} client=${client} now=${now} onClose=${close} />`}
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

/** Jour du coach (celui des encaissements dans le moteur). @param {World} w @param {number} now */
const coachDayOf = (w, now) => dayKey(now, coachTzOf(w));

/**
 * Jour et mode d'un encaissement : « Encaissé le » (aujourd'hui par défaut, un jour passé possible, jamais le futur)
 * et le mode de règlement (facultatif ; toucher le mode choisi le retire).
 * @param {{ paidOn: string, onPaidOn: (v: string) => void, method: string, onMethod: (v: string) => void, today: string }} p
 */
function PaidFields({ paidOn, onPaidOn, method, onMethod, today }) {
  const ok = isKey(paidOn) && paidOn <= today;
  return html`<${Field} label="Encaissé le" error=${ok ? null : "Choisis aujourd'hui ou un jour passé."}
      hint=${ok ? (paidOn === today ? "Aujourd'hui." : `Le ${fmtLong(paidOn)}.`) : null}>
      <${DateInput} value=${paidOn} onInput=${onPaidOn} max=${today} label="Encaissé le" />
    <//>
    <div class="field"><span class="label">Mode de règlement (facultatif)</span>
      <div class="ca-methods"><${Chips} label="Mode de règlement">
        ${PAY_METHODS.map(m => html`<${Chip} key=${m} pressed=${method === m} onClick=${() => { haptic("tick"); onMethod(method === m ? "" : m); }}>${PAY_METHOD_LABEL[m]}<//>`)}
      <//></div>
    </div>`;
}

/**
 * Montant à vérifier avant d'enregistrer (au-delà de 3 fois le tarif) : true si le coach confirme, ou s'il n'y a
 * rien à vérifier. @param {(o: any) => Promise<boolean>} confirm @param {number} n @param {any} billing
 */
async function amountOk(confirm, n, billing) {
  const doubt = amountDoubt(n, billing);
  if (!doubt) return true;
  return confirm({ title: doubt, text: "Vérifie le montant : il compte dans tes revenus, tes seuils et ton export.", confirmLabel: `Oui, ${eur(n)}`, cancelLabel: "Corriger" });
}

/**
 * Feuille d'un paiement de la fiche, de l'écran Activité ou de la file. « encaisser » (Marquer payé) : jour de
 * l'encaissement (aujourd'hui par défaut) et mode de règlement, montant corrigeable. « modifier » (toucher une ligne,
 * « Paiement du 21 déc. ») : montant, payé ou pas, encaissement, échéance, libellé, et « Supprimer ce paiement ».
 * Montant au-delà de 3 fois le tarif : une question avant d'enregistrer. Tout est annulable.
 * `andThen` : geste ajouté dans la même écriture (la carte de la file est réglée du même geste).
 * @param {{ w: World, client: Client, payment: import("../../lib/types.js").Payment, mode?: 'encaisser'|'modifier', now: number,
 *   onClose: () => void, onDone?: () => void, andThen?: (w: World, t: number) => World }} props
 */
export function PaySheet({ w, client, payment: p, mode = "modifier", now, onClose, onDone, andThen }) {
  const toast = useToast();
  const confirm = useConfirm();
  const first = client.firstName || "ton élève";
  const today = coachDayOf(w, now);
  const cash = mode === "encaisser";
  const [amount, setAmount] = useState(priceField(p.amount));
  const [paid, setPaid] = useState(cash || p.status === "paye");
  const [paidOn, setPaidOn] = useState(isKey(p.paidOn) && /** @type {string} */ (p.paidOn) <= today ? /** @type {string} */ (p.paidOn) : p.status === "paye" && p.date <= today ? p.date : today);
  const [method, setMethod] = useState(/** @type {string} */ (p.method || ""));
  const [due, setDue] = useState(p.date);
  const [label, setLabel] = useState(p.label || "");
  const [busy, setBusy] = useState(false);
  const n = euros(amount);
  const help = amountHelp(amount);
  const ok = n !== null && n > 0 && (!paid || (isKey(paidOn) && paidOn <= today)) && isKey(due);
  const save = async () => {
    if (!ok || n === null || busy) return;
    setBusy(true);
    try {
      if (n !== p.amount && !(await amountOk(confirm, n, client.billing))) return;
      /** @type {any} */
      const args = { clientId: client.id, paymentId: p.id, amount: n, date: due, label };
      if (paid) Object.assign(args, { status: "paye", paidOn, method: method || null });
      else args.status = p.status === "paye" ? "en_attente" : p.status;
      const t = Date.now();
      const token = store.update(cash ? `Paiement ${deNom(first)} marqué payé` : `Paiement ${deNom(first)} modifié`, x => {
        const y = editPayment(x, args, t);
        return y !== x && andThen ? andThen(y, t) : y;
      });
      if (!token) { toast(cash ? "Ce paiement est déjà noté comme payé." : "Rien n'a changé.", { tone: "info" }); onClose(); return; }
      haptic("success");
      const how = methodPhrase(method);
      const when = paidOn === today ? "aujourd'hui" : `le ${fmtShort(paidOn)}`;
      toast(cash || (paid && p.status !== "paye")
        ? dot(`${eur(n)} ${deNom(first)} : payé ${when}${how ? ` ${how}` : ""}`)
        : dot(`Paiement modifié : ${eur(n)}, ${paid ? `payé ${when}${how ? ` ${how}` : ""}` : "pas encore payé"}`), { tone: "ok", undo: () => store.revert(token) });
      onClose();
      if (onDone) onDone();
    } finally { setBusy(false); }
  };
  const del = async () => {
    const yes = await confirm({ title: `Supprimer ce paiement de ${eur(p.amount)} ?`, text: "Il sort de tes revenus et de l'export. Tu pourras annuler juste après.", confirmLabel: "Supprimer", danger: true });
    if (!yes) return;
    const token = store.update(`Paiement ${deNom(first)} supprimé`, x => removePayment(x, { clientId: client.id, paymentId: p.id }, Date.now()));
    onClose();
    if (!token) return;
    haptic("tap");
    toast(`Paiement de ${eur(p.amount)} supprimé.`, { undo: () => store.revert(token) });
  };
  const title = cash ? `Marquer payé : ${eur(p.amount)}` : `Paiement du ${fmtDM(p.date)}`;
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title}
      footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!ok} loading=${busy} onClick=${save}>${cash ? "Marquer payé" : "Enregistrer"}<//>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <p class="small sub" style="margin:0">${p.label || "Paiement"} ${deNom(first)} · échéance ${fmtShort(p.date)} · ${payStatusText(p, todayOf(client, now)).toLowerCase()}.</p>
      <${Field} label="Montant (€)" error=${help.error} hint=${help.hint}>
        <${Input} value=${amount} onInput=${setAmount} inputMode="decimal" placeholder="60" label="Montant en euros" onEnter=${save} />
      <//>
      ${!cash && html`<div class="field"><span class="label">Statut</span>
        <${Segmented} label="Statut" value=${paid ? "paye" : "attente"} onChange=${(/** @type {string} */ v) => setPaid(v === "paye")}
          options=${[{ value: "paye", label: "Payé", icon: "circle-check" }, { value: "attente", label: "Pas encore payé", icon: "clock" }]} />
      </div>`}
      ${paid && html`<${PaidFields} paidOn=${paidOn} onPaidOn=${setPaidOn} method=${method} onMethod=${setMethod} today=${today} />`}
      ${!cash && html`
        <${Field} label="Échéance" hint=${isKey(due) ? `Le ${fmtLong(due)}.` : null} error=${isKey(due) ? null : "Choisis une date."}>
          <${DateInput} value=${due} onInput=${setDue} label="Échéance" />
        <//>
        <${Field} label="Libellé">
          <${Input} value=${label} onInput=${setLabel} placeholder="Abonnement de décembre…" maxLength=${80} label="Libellé du paiement" />
        <//>
        <div class="ca-pay-del"><button type="button" class="btn ghost ca-tap ca-danger-link" onClick=${del}><${Icon} name="trash-2" />Supprimer ce paiement</button></div>`}
    </div>
  <//>`;
}

/**
 * Feuille « Ajouter un paiement ». Échéance à venir (mensuel) : le paiement peut être daté de cette échéance (payé
 * d'avance) ; ce jour-là, rien de plus ne sera demandé. Déjà payé : jour de l'encaissement (aujourd'hui par défaut) et
 * mode de règlement. Montant au-delà de 3 fois le tarif : une question avant d'ajouter.
 * @param {{ w: World, client: Client, now: number, onClose: () => void }} props
 */
function PaymentSheet({ w, client, now, onClose }) {
  const toast = useToast();
  const confirm = useConfirm();
  const b = client.billing || /** @type {any} */ ({});
  const today = todayOf(client, now);
  const cday = coachDayOf(w, now);
  const ahead = client.status !== "termine" && isKey(b.nextDue) && b.nextDue > today ? /** @type {string} */ (b.nextDue) : "";
  const [amount, setAmount] = useState(priceField(b.price));
  const [status, setStatus] = useState(/** @type {'paye'|'en_attente'} */ ("paye"));
  const [when, setWhen] = useState(/** @type {'today'|'due'} */ ("today"));
  const [label, setLabel] = useState("");
  const [paidOn, setPaidOn] = useState(cday);
  const [method, setMethod] = useState("");
  const [busy, setBusy] = useState(false);
  const n = euros(amount);
  const help = amountHelp(amount);
  const ok = n !== null && n > 0 && (status !== "paye" || (isKey(paidOn) && paidOn <= cday));
  const first = client.firstName || "ton élève";
  const date = when === "due" && ahead ? ahead : undefined;
  const save = async () => {
    if (!ok || n === null || busy) return;
    setBusy(true);
    try {
      if (!(await amountOk(confirm, n, b))) return;
      const t = Date.now();
      const args = { clientId: client.id, amount: n, status, date, label: label.trim() || undefined, ...(status === "paye" ? { paidOn, method: method || undefined } : {}) };
      const token = store.update(`Paiement ajouté pour ${first}`, x => addPayment(x, args, t));
      if (!token) { toast("Ce paiement n'a pas pu être ajouté.", { tone: "danger" }); return; }
      haptic("success");
      const how = methodPhrase(method);
      const paidTxt = status === "paye" ? `, payé ${paidOn === cday ? "aujourd'hui" : `le ${fmtShort(paidOn)}`}${how ? ` ${how}` : ""}` : "";
      toast(dot(`Paiement de ${eur(n)} ajouté${date ? ` pour l'échéance du ${fmtDM(date)}` : ""}${paidTxt}`), { tone: "ok", undo: () => store.revert(token) });
      onClose();
    } finally { setBusy(false); }
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title="Ajouter un paiement"
      footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!ok} loading=${busy} onClick=${save}>Ajouter<//>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <${Field} label="Montant (€)" error=${help.error} hint=${help.hint}>
        <${Input} value=${amount} onInput=${setAmount} inputMode="decimal" placeholder="60" label="Montant en euros" onEnter=${save} autoFocus=${true} />
      <//>
      ${ahead && html`<div class="field"><span class="label">Échéance du paiement</span>
        <${Segmented} label="Échéance du paiement" value=${when} onChange=${(/** @type {'today'|'due'} */ v) => setWhen(v)}
          options=${[{ value: "today", label: "Aujourd'hui" }, { value: "due", label: `Échéance du ${fmtDM(ahead)}` }]} />
      </div>`}
      <${Field} label="Libellé (facultatif)" hint=${date ? `Daté de l'échéance du ${fmtShort(date)} : ce jour-là, rien de plus ne sera demandé.` : dot(`Daté d'aujourd'hui, ${fmtShort(today)}`)}>
        <${Input} value=${label} onInput=${setLabel} placeholder="Séance du 12 déc., forfait 10 séances…" maxLength=${80} label="Libellé du paiement" />
      <//>
      <${Segmented} label="Statut" value=${status} onChange=${(/** @type {'paye'|'en_attente'} */ v) => setStatus(v)}
        options=${[{ value: "paye", label: "Déjà payé", icon: "circle-check" }, { value: "en_attente", label: "En attente", icon: "clock" }]} />
      ${status === "paye" && html`<${PaidFields} paidOn=${paidOn} onPaidOn=${setPaidOn} method=${method} onMethod=${setMethod} today=${cday} />`}
    </div>
  <//>`;
}

/** @typedef {'mensuel'|'forfait'|'seance'} Formula */

/**
 * Feuille « Formule et tarif » : formule (mensuel, forfait, à la séance), prix ; forfait : séances prévues, déjà décomptées,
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
      <${Field} label=${priceLabel} error=${amountHelp(price).error} hint=${amountHelp(price).hint}>
        <${Input} value=${price} onInput=${setPrice} inputMode="decimal" placeholder="120" label=${priceLabel.replace(" (€)", " en euros")} onEnter=${save} />
      <//>
      ${formula === "forfait" && html`
        <div class="ca-log-f"><span class="small">Séances dans le forfait</span>
          <${Stepper} value=${total} onChange=${(/** @type {number|null} */ v) => setTotal(Math.max(1, Math.round(v || 1)))} min=${1} max=${100} step=${1} decimals=${0} label="Séances dans le forfait" /></div>
        <div class="ca-log-f"><span class="small">Séances déjà décomptées</span>
          <${Stepper} value=${used} onChange=${(/** @type {number|null} */ v) => setUsed(Math.max(0, Math.round(v || 0)))} min=${0} max=${500} step=${1} decimals=${0} label="Séances déjà décomptées" />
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
 * Feuille « Renouveler le forfait » : nouveau forfait dès aujourd'hui, 0 séance décomptée, même nombre de séances et même
 * prix par défaut (modifiables). L'ancien est dit tel quel (« 9 séances décomptées sur 10 (dont 1 absence) ») : une
 * absence décomptée n'est pas une séance faite. Séances au-delà de l'ancien : dites telles quelles ; le coach peut les déduire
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
      <p class="small sub" style="margin:0">${f0.total > 0 ? `${dot(`Forfait actuel : ${forfaitUsedText(f0)}${f0.over ? `, soit ${f0.over} au-delà` : ""}${isKey(b.start) ? `, depuis le ${fmtShort(b.start)}` : ""}`)} ` : ""}Le nouveau commence aujourd'hui, ${fmtLong(today)}.</p>
      <div class="ca-log-f"><span class="small">Séances dans le nouveau forfait</span>
        <${Stepper} value=${total} onChange=${(/** @type {number|null} */ v) => setTotal(Math.max(1, Math.round(v || 1)))} min=${1} max=${100} step=${1} decimals=${0} label="Séances dans le nouveau forfait" /></div>
      <${Field} label="Prix du forfait (€)" error=${amountHelp(price).error} hint=${amountHelp(price).hint}>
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
 * Section « Notes » privées : ajouter, corriger (toucher une note : modification sur place, « modifiée le… »),
 * supprimer. Tout est annulable.
 * @param {{ w: World, client: Client, now: number }} props
 */
export function NotesSection({ client, now }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(/** @type {{id: string, text: string}|null} */ (null));
  const first = client.firstName || "ton élève";
  const tz = tzOf(client);
  const notes = [...(client.notes || [])].filter(n => n && typeof n.id === "string").sort((a, b) => b.at - a.at);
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
  const saveEdit = () => {
    if (!editing) return;
    const t0 = editing.text.trim();
    if (!t0) return;
    const t = Date.now();
    const token = store.update(`Note modifiée (${first})`, x => editNote(x, { clientId: client.id, noteId: editing.id, text: t0 }, t));
    setEditing(null);
    if (!token) return;
    haptic("success");
    toast("Note modifiée.", { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {import("../../lib/types.js").Note} n */
  const del = n => {
    const token = store.update(`Note supprimée (${first})`, x => removeNote(x, { clientId: client.id, noteId: n.id }, Date.now()));
    if (!token) return;
    haptic("tap");
    setEditing(null);
    toast("Note supprimée.", { undo: () => store.revert(token) });
  };
  /** « lun. 21 déc. · il y a 2 h », « … · modifiée le 22 déc. » @param {import("../../lib/types.js").Note} n */
  const when = n => {
    const made = `${fmtShort(dayKey(n.at, tz))} · ${fmtAgo(n.at, now)}`;
    return Number.isFinite(n.editedAt) ? `${made} · modifiée ${fmtAgo(/** @type {number} */ (n.editedAt), now) === "à l'instant" ? "à l'instant" : `le ${fmtDM(dayKey(/** @type {number} */ (n.editedAt), tz))}`}` : made;
  };
  return html`<div class="stack" style="--gap:12px">
    <p class="ca-private"><${Icon} name="lock" /><span>Visibles par toi seulement. ${first} ne les voit jamais, ton copilote non plus.</span></p>
    <div class="stack" style="--gap:8px">
      <${TextArea} value=${text} onInput=${setText} rows=${3} label=${`Nouvelle note sur ${first}`} placeholder="Ce que tu veux retenir : contexte, préférences, objectifs…" onSubmit=${add} />
      <div class="ca-row-acts"><${Button} kind="secondary" icon="plus" disabled=${!text.trim()} onClick=${add}>Ajouter la note<//></div>
    </div>
    ${notes.length ? html`<ul class="ca-notes">
      ${notes.map(n => editing && editing.id === n.id
        ? html`<li key=${n.id} class="ca-note-item ca-note-edit">
            <div class="grow stack" style="--gap:8px">
              <span class="xs muted">${when(n)}</span>
              <${TextArea} value=${editing.text} onInput=${(/** @type {string} */ v) => setEditing({ id: n.id, text: v })} rows=${4} autoFocus=${true}
                label="Modifier la note" onSubmit=${saveEdit} />
              <div class="ca-row-acts">
                <${Button} kind="primary" icon="check" disabled=${!editing.text.trim() || editing.text.trim() === n.text} onClick=${saveEdit}>Enregistrer<//>
                <button type="button" class="btn ghost ca-tap" onClick=${() => setEditing(null)}>Annuler</button>
                <button type="button" class="btn ghost ca-tap ca-danger-link" onClick=${() => del(n)}><${Icon} name="trash-2" />Supprimer</button>
              </div>
            </div>
          </li>`
        : html`<li key=${n.id} class="ca-note-item">
            <button type="button" class="ca-note-open grow stack" style="--gap:4px" aria-label=${`Modifier la note : ${n.text.slice(0, 60)}`}
                onClick=${() => { haptic("tap"); setEditing({ id: n.id, text: n.text }); }}>
              <span class="xs muted">${when(n)}</span>
              <span class="small pre wrap-any">${n.text}</span>
            </button>
            <${IconButton} icon="trash-2" label="Supprimer cette note" onClick=${() => del(n)} />
          </li>`)}
    </ul>
    <p class="xs muted">Touche une note pour la corriger.</p>` : html`<p class="small muted">Aucune note pour l'instant.</p>`}
  </div>`;
}
