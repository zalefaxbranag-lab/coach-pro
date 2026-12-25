// @ts-check
/* Fiche élève : « Repas » (mode de suivi et cible), « Formule et paiements » (séances du forfait, paiements ; feuilles
   « Formule et tarif », « Renouveler le forfait », « Ajouter un paiement », « Marquer payé ») et « Notes » privées du coach.
   L'argent se calcule dans le moteur (charges.js, payments.js, forfait.js) et se dit dans money-words.js. */
import { html, useMemo, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, fmtDM, fmtLong, dayKey, diffDays, fmtAgo, isKey } from "../../lib/dates.js";
import { eur, parseEuros, num, joinFr, plural } from "../../lib/format.js";
import { cap, parseTyped } from "../../lib/format.js";
import { weighCheck } from "../../domain/plausible.js";
import { editPayment, removePayment, addPayment, takePayment, billOver, renewForfait, syncBilling, awaitingInvite, formulaSince, daysOf, addNote, removeNote, editNote, todayOf, tzOf, coachTzOf, updateClient, nutritionModeOf, coachTargetsOf, PAY_METHODS, forfaitUsedText, dueItems, payPlan, dueOnArrival, renewPlan, forfaitUnit, forfaitBought, shownName, prepaidOf, strandedOf, prepaidText, agendaFor, countsAlone } from "../../engine/index.js";
import { Button, IconButton, Status, ProgressBar, Field, Input, TextArea, Segmented, Choices, Stepper, Notice, List, ToggleRow, Chip, Chips } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useReveal } from "../../ui/reveal.js";
import { useToast, useConfirm } from "../../ui/screen.js";
import { FORMULA_LABEL, PAY_STATUS, deNom, queNom } from "./queue-logic.js";
import { forfaitCount, FORFAIT_SOON_LEFT, statusOf, isLate, payStatusText, PAY_METHOD_LABEL, methodPhrase, amountDoubt, cents, pauseMoneyText, pastPauseDues } from "./activity-data.js";
import { heldRest, asksWords } from "./activity-data.js";
import { aboveText, aheadName, aheadWhen, unpaidText } from "./money-words.js";
import { freshText, moneyMoves, packText, resumeText, unsaidNote, uncountedAlone, uncountedLost } from "./money-words.js";
import { countRule, invitedHere, nextDueText, dueHint, dueSaid, dueSub, takenText, movedText, correctionText, deleteText, deletedText, keepDebtText, aheadText, times, overOptions, renewText, unnotedNote, uncountedNote } from "./money-words.js";
import { lateHint, lateName, lateSaid } from "./money-words.js";
import { UnnotedFirst, DropSheet } from "./money-parts.js";
import { usualPrice } from "./invite-data.js";
import { useHold } from "./queue-data.js";
import { useSheetEnd, MoneyOptions, MoneyRow, KeepRow, PlanRows, spillOn, Uncounted } from "./money-parts.js";
import { isErased, studentAway, moneyAsks } from "../../engine/index.js";
import { askedEarly, askedEarlyText, beforeSession, dueSuspended } from "../../engine/index.js";
import { changeFormula, clientOf, closePack, dueBack, freshFormula, packBilling, packOf, packRest, resumePlan } from "../../engine/index.js";
import { coachNutrition, coachSees, logMeasures, paymentsOf, unasked } from "../../engine/index.js";
import { BodyFields, bodyErrors, bodyForm, bodyPatch, bodySaid } from "../shared/body-fields.js";
import { willRead } from "./away.js";
import { MealsBody, mealsSaid } from "./client-today.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Payment} Payment */

/** Modes de suivi nutrition (K6), du plus léger au plus précis. */
export const NUTRITION_CHOICES = /** @type {const} */ ([
  { value: "aucune", label: "Pas de suivi", sub: "Rien sur les repas", icon: "circle-x" },
  { value: "habitudes", label: "En mots", sub: "Repas notés en mots, sans chiffres", icon: "pencil" },
  { value: "calories", label: "Calories", sub: "Total du jour, moyenne de la semaine", icon: "flame" },
  { value: "macros", label: "Macros", sub: "Calories et protéines restantes", icon: "utensils" },
]);

/** Ce qui manque pour calculer une cible, côté coach. @type {Record<string, string>} */
const MISSING = { poids: "une pesée récente", taille: "sa taille", "âge": "son année de naissance", sexe: "son sexe" };
/** « sa taille et son sexe » : ce qui manque au calcul, "" si tout y est. @param {any} nut */
const missSaid = nut => joinFr(nut && Array.isArray(nut.missing) ? nut.missing.map((/** @type {string} */ k) => MISSING[k] || k) : []);
/** Ce que la fiche peut porter : le coach le note lui-même (« Compléter sa fiche »). La pesée, elle, vient d'une balance. */
const ON_FICHE = ["taille", "âge", "sexe"];

/**
 * Phrase de la cible nutrition, côté coach : fixée par toi, calculée (poids et objectif), ou ce qui manque.
 * Jamais de cible inventée : sans cible du moteur, on dit ce qui manque.
 * @param {any} nut résultat de `E.coachNutrition(world, clientId, now)` @param {string} mode
 */
export function targetLine(nut, mode) {
  if (mode !== "calories" && mode !== "macros") return "";
  const t = nut && nut.target;
  // Manger moins n'a pas de sens en ce moment (grossesse, feu vert attendu…) : le moteur dit pourquoi au coach.
  const note = nut && nut.coachNote ? ` ${nut.coachNote}` : "";
  if ((!t || !Number.isFinite(t.kcal)) && note) return note.trim();
  if (!t || !Number.isFinite(t.kcal)) {
    const miss = missSaid(nut);
    return miss ? `Pas encore de cible : il manque ${miss}. Tu peux aussi la fixer toi-même.` : "Pas encore de cible : fixe-la toi-même.";
  }
  const what = `${t.about ? "environ " : ""}${mode === "macros" && Number.isFinite(t.protein) && t.protein > 0 ? `${num(t.kcal, 0)} kcal et ${num(t.protein, 0)} g de protéines par jour` : `${num(t.kcal, 0)} kcal par jour`}`;
  // Jamais son poids ici : l'élève ne le partage peut-être pas (VE-10).
  return `${t.byCoach ? `Cible fixée par toi : ${what}.` : t.rest ? `Cible d'entretien calculée par l'app : ${what}.` : `Cible calculée pour son poids et son objectif : ${what}.`}${t.about ? " Arrondie ici, parce que son poids n'est pas partagé avec toi : son app a le chiffre exact." : ""}${note}`;
}

/**
 * « Compléter sa fiche », sur place : taille, année de naissance, sexe, et une pesée si elle manque et que l'élève partage son
 * poids. La cible se calcule pendant qu'on remplit, un geste enregistre tout, et tout s'annule.
 * @param {{ w: World, client: Client, now: number, first: string, mode: string, missing: string[], onClose: () => void }} props
 */
function FicheFill({ w, client, now, first, mode, missing, onClose }) {
  const toast = useToast(), today = todayOf(client, now);
  const [f, setF] = useState(() => bodyForm(client));
  const [kg, setKg] = useState("");
  const [tried, setTried] = useState(false);
  const weigh = missing.includes("poids") && coachSees(client, "corps");
  const n = parseTyped(kg, "kg"), doubt = !weigh || !kg.trim() ? "" : Number.isFinite(n) ? (weighCheck(n, null) || { msg: "" }).msg : "Un poids en kilos, par exemple 64,5.";
  const err = bodyErrors(f, today), bad = !!(err.cm || err.year || doubt), patch = bodyPatch(client, f, today), any = Object.keys(patch).length > 0 || (weigh && !!kg.trim());
  /** Tout ce qui est rempli, d'un seul geste. @param {World} x @param {number} t */
  const apply = (x, t) => {
    const y = Object.keys(patch).length ? updateClient(x, { clientId: client.id, patch, tell: true }, t) : x;
    return weigh && kg.trim() && !doubt ? logMeasures(y, { clientId: client.id, values: {}, kg: Math.round(n * 10) / 10, by: "coach" }, t) : y;
  };
  const next = useMemo(() => (bad ? w : apply(w, now)), [w, JSON.stringify(patch), kg, bad]), seen = coachNutrition(next, client.id, now), lack = seen && !seen.target && !seen.coachNote ? missSaid(seen) : "";
  const line = lack ? `Il manque encore ${lack}.` : targetLine(seen, mode);
  const save = () => {
    if (bad) { haptic("warn"); setTried(true); return; }
    const t = Date.now(), token = store.update(`Fiche ${deNom(first)} complétée`, x => apply(x, t));
    if (!token) { onClose(); return; }
    haptic("success");
    onClose();
    const nut = coachNutrition(store.get(), client.id, t), kcal = nut && nut.target && !nut.target.byCoach ? nut.target : null;
    toast(`Fiche ${deNom(first)} : ${bodySaid(clientOf(store.get(), client.id), today) || "à jour"}. ${kcal ? `Cible calculée : ${kcal.about ? "environ " : ""}${num(kcal.kcal, 0)} kcal par jour. ` : ""}${willRead(w, client, "", first)}`.trim(), { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="stack ca-nut-edit" style="--gap:12px">
    <${BodyFields} f=${f} set=${(/** @type {any} */ p) => setF(x => ({ ...x, ...p }))} today=${today} tried=${tried} />
    ${weigh && html`<${Field} label="Son poids aujourd'hui (facultatif)" error=${tried && doubt ? doubt : null} hint=${`En kilos. Sinon, sa cible se calcule à sa prochaine pesée.`}>
      <${Input} value=${kg} label="Son poids aujourd'hui" inputMode="decimal" maxLength=${12} placeholder="64,5" onInput=${setKg} /><//>`}
    <p class="small wrap-any" role="status" style="margin:0">${line}</p>
    <div class="ca-row-acts">
      <${Button} kind="primary" icon="check" disabled=${!any && !bad} onClick=${save}>Enregistrer<//>
      <button type="button" class="btn ghost ca-tap" onClick=${onClose}>Annuler</button>
    </div>
  </div>`;
}

/**
 * Page « Repas » : le mode de suivi (ce que son app montre) et la cible, fixée par le coach ou calculée.
 * @param {{ w: World, client: Client, now: number }} props
 */
export function NutritionSection({ w, client, now }) {
  const toast = useToast();
  const first = client.firstName || "ton élève";
  const mode = nutritionModeOf(client);
  const nut = coachNutrition(w, client.id, now);
  const mine = coachTargetsOf(client);
  const t0 = nut && nut.target;
  const [edit, setEdit] = useState(false), [fill, setFill] = useState(false);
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
    toast(`Nutrition ${deNom(first)} : ${label(m)}. ${willRead(w, client, "Son app s'adapte tout de suite.", first)}`, { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {{kcal:number, protein:number}|null} targets */
  const saveTargets = targets => {
    const t = Date.now();
    const token = store.update(`Cible nutrition ${deNom(first)}`, x => updateClient(x, { clientId: client.id, targets }, t));
    if (!token) { toast("Cible hors limites : entre 800 et 8 000 kcal.", { tone: "danger", icon: "triangle-alert" }); return; }
    haptic("success");
    setEdit(false);
    toast(`Cible ${deNom(first)} : ${targets ? `${num(targets.kcal, 0)} kcal par jour` : "calculée par l'app"}. ${willRead(w, client, "", first)}`.trim(), { tone: "ok", undo: () => store.revert(token) });
  };
  const numbers = mode === "calories" || mode === "macros";
  const line = targetLine(nut, mode);
  const shared = !client.consent || client.consent.nutrition !== false, away = studentAway(w, client);
  // Ce qui manque au calcul et que la fiche peut porter : le coach le note ici ; déjà là, il voit avec quoi l'app calcule.
  const missing = nut && Array.isArray(nut.missing) ? nut.missing : [], gap = missing.some(k => ON_FICHE.includes(k)), none = !(nut && nut.target);
  const said = !gap && nut && nut.target && !mine ? bodySaid(client, todayOf(client, now)) : "";
  const eaten = shared && nut && mode !== "aucune" && !!mealsSaid(nut);
  return html`<div class="stack" style="--gap:16px">${eaten && html`<div class="card pad stack" style="--gap:10px"><h3 class="ca-h4">Ce qui est noté</h3><${MealsBody} nut=${nut} /></div>`}
  <div class="card pad flat stack" style="--gap:12px">
    <p class="small sub" style="margin:0">${away ? `En démo, ton choix reste ici : il ne change rien sur son téléphone, et les repas ${deNom(first)} n'arrivent pas ici.` : `Ce ${queNom(first)} voit de ses repas dans son app. Tu peux changer quand tu veux.`}</p>
    <${Choices} label="Suivi nutrition" value=${mode} onChange=${setMode} cols=${2}
      options=${NUTRITION_CHOICES.map(c => ({ value: c.value, label: c.label, sub: c.sub, icon: c.icon }))} />
    ${numbers && !edit && !fill && html`<div class="ca-nut-target">
      <p class="small wrap-any" style="margin:0">${line}</p>
      ${said && html`<p class="xs muted wrap-any" style="margin:0">Avec sa fiche : ${said}. <button type="button" class="link" onClick=${() => { haptic("tap"); setFill(true); }}>Corriger</button></p>`}
      <div class="ca-row-acts">
        ${gap && none && html`<${Button} kind="primary" icon="user" onClick=${() => { haptic("tap"); setFill(true); }}>Compléter sa fiche<//>`}
        <${Button} kind="secondary" icon="pencil" onClick=${() => { haptic("tap"); setEdit(true); }}>${mine ? "Changer la cible" : "Fixer la cible"}<//>
        ${mine && html`<button type="button" class="btn ghost ca-tap" onClick=${() => saveTargets(null)}>Laisser l'app calculer</button>`}
      </div>
    </div>`}
    ${numbers && fill && html`<${FicheFill} w=${w} client=${client} now=${now} first=${first} mode=${mode} missing=${missing} onClose=${() => setFill(false)} />`}
    ${numbers && edit && html`<div class="stack ca-nut-edit" style="--gap:10px">
      <div class="ca-log-f"><span class="small">Calories par jour</span><${Stepper} value=${kcal} onChange=${(/** @type {number} */ v) => setKcal(v)} step=${50} min=${800} max=${8000} unit="kcal" label="Calories par jour" decimals=${0} /></div>
      ${mode === "macros" && html`<div class="ca-log-f"><span class="small">Protéines par jour</span><${Stepper} value=${prot} onChange=${(/** @type {number} */ v) => setProt(v)} step=${5} min=${0} max=${500} unit="g" label="Protéines par jour" decimals=${0} /></div>`}
      <div class="ca-row-acts">
        <${Button} kind="primary" icon="check" onClick=${() => saveTargets({ kcal, protein: mode === "macros" ? prot : (mine && mine.protein) || 0 })}>Enregistrer<//>
        <button type="button" class="btn ghost ca-tap" onClick=${() => setEdit(false)}>Annuler</button>
      </div>
    </div>`}
    ${!shared && !away && mode !== "aucune" && html`<${Notice} icon="lock">${first} ne partage pas ses repas avec toi : son app les suit, tu ne vois pas ses saisies.<//>`}
  </div></div>`;
}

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
const priceField = v => (typeof v === "number" && Number.isFinite(v) && v > 0 ? (Number.isInteger(v) ? String(v) : v.toFixed(2)).replace(".", ",") : "");

/**
 * Champ date du navigateur (« AAAA-MM-JJ »), même style et même hauteur que les autres champs.
 * @param {{ value: string, onInput: (v: string) => void, min?: string, max?: string, label: string }} p
 */
export function DateInput({ value, onInput, min, max, label }) {
  /** @param {any} e */
  const on = e => onInput(e.currentTarget.value);
  return html`<input class="input" type="date" value=${value} min=${min} max=${max} aria-label=${label} onInput=${on} onChange=${on} />`;
}

/** Paiements montrés sur la fiche : les plus récents, et tous ceux qui restent à payer. */
const MAX_PAYS = 12;

/**
 * L'argent d'un élève en une phrase, pour la ligne d'« Infos » : son prix, puis ce qui attend (le même ordre que sa page).
 * @param {World} w @param {Client} client @param {number} now @returns {{ text: string, tone?: "danger"|"warn" }}
 */
export function moneySay(w, client, now) {
  const b = client.billing || /** @type {any} */ ({ formula: "mensuel", price: 0, payments: [] }), today = todayOf(client, now), f = forfaitCount(b), off = heldRest(client);
  const pays = (b.payments || []).filter((/** @type {Payment} */ p) => p && typeof p.id === "string" && isKey(p.date) && p.status !== "paye");
  const sum = (/** @type {Payment[]} */ l) => l.reduce((s, p) => s + cents(p.amount), 0) / 100, late = sum(pays.filter((/** @type {Payment} */ p) => isLate(p, today))), due = sum(pays.filter((/** @type {Payment} */ p) => !off(p)));
  const price = b.price > 0 ? `${eur(b.price)}${b.formula === "mensuel" ? " par mois" : b.formula === "forfait" ? " le forfait" : " la séance"}` : "";
  const asks = asksWords(moneyAsks(w, client, now));
  /** @type {[string, ("danger"|"warn")?]} */
  const [state, tone] = late > 0 ? [`${eur(late)} en retard`, "danger"] : due > 0 ? [`${eur(due)} à recevoir`, "warn"] : f && f.over > 0 ? ["forfait dépassé", "warn"] : asks ? [asks, "warn"]
    : f ? [`${plural(f.left, "séance restante", "séances restantes")} sur ${f.total}`] : [price ? "à jour" : ""];
  return { text: cap([price, state].filter(Boolean).join(", ")) || "Choisir sa formule et son tarif", tone };
}

/**
 * Page « Formule et paiements » : formule et tarif, prochaine échéance, séances du forfait (celles faites au-delà, dites telles
 * quelles), séances que rien n'a comptées (C04), paiements (échéance, et jour de l'encaissement), et les gestes « Renouveler
 * le forfait », « Formule et tarif », « Ajouter un paiement », « Marquer payé ». Tout est annulable. `onLog(jour)` : ouvrir « Séance
 * faite avec moi » sur une séance que l'argent attend (V5C-01, V5C-05).
 * @param {{ w: World, client: Client, now: number, onLog?: (date: string) => void }} props
 */
export function ActivitySection({ w, client, now, onLog }) {
  const toast = useToast();
  const [sheet, setSheet] = useState(/** @type {''|'paiement'|'formule'|'reprendre'|'forfait'} */ (""));
  const [edit, setEdit] = useState(/** @type {{p: Payment, mode: 'encaisser'|'modifier'}|null} */ (null));
  const b = client.billing || /** @type {any} */ ({ formula: "mensuel", price: 0, start: "", payments: [] });
  const first = shownName(w, client) || "ton élève"; // deux élèves au même prénom : l'initiale du nom (RC-12)
  const pays = [...(b.payments || [])].filter(p => p && typeof p.id === "string" && isKey(p.date)).sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
  const per = b.formula === "mensuel" ? " par mois" : b.formula === "forfait" ? " le forfait" : " la séance";
  const f = forfaitCount(b);
  const ctoday = todayOf(client, now);
  // Même règle qu'« Aujourd'hui » et l'écran Paiements : en attente depuis plus de 7 jours, c'est en retard.
  const off = heldRest(client); // ce qui manque à un mois suspendu par la pause : demandé après elle (VC-10)
  const due = pays.filter(p => p.status !== "paye" && !off(p)).reduce((s, p) => s + cents(p.amount), 0) / 100;
  const late = pays.filter(p => isLate(p, ctoday)).reduce((s, p) => s + cents(p.amount), 0) / 100;
  const erased = isErased(client), closed = client.status === "termine", asks = asksWords(moneyAsks(w, client, now)), unsaid = unsaidNote(w, client, now);
  // Payé et pas fait, que plus rien ne fera (suivi terminé, autre formule) : écrit tant que le coach ne l'a pas réglé (RC-09).
  const owes = prepaidText(strandedOf(client, now));
  // Forfait quitté pour une autre formule : gardé tel quel, à reprendre ou à régler (VC-09). Pas encore payé : il se règle par son paiement.
  const kept = packRest(client), hold = useHold(kept ? "forfait" : "", { atMount: false });
  const next = !closed && b.price > 0 && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : "";
  const waiting = !!next && awaitingInvite(client, daysOf(w, client.id)), since = formulaSince(client, daysOf(w, client.id));
  // En pause : les mêmes mots que la feuille de pause et qu'Activité (échéances suspendues, la suivante demandée).
  const nextLine = !next ? "" : client.status === "en_pause" && !waiting && b.formula !== "seance" ? pauseMoneyText(client, ctoday, { pending: false })
    : nextDueText(client, ctoday, waiting);
  // Ce qui se compte tout seul (C04) : la même phrase que l'invitation et « Formule et tarif ».
  const rule = closed || waiting ? "" : countRule(b.formula, client.format, { who: first, days: client.coachDays, demo: invitedHere(w, client) ? "fiche" : false });
  const forfaitText = !f ? "" : f.left > 0 ? `${plural(f.left, "séance restante", "séances restantes")}${f.absences ? ` · ${plural(f.absences, "absence décomptée", "absences décomptées")}` : ""}`
    : f.over > 0 ? `${plural(f.over, "séance")} au-delà du forfait, encore ${f.over > 1 ? "dues" : "due"}. Renouvelle-le, ou ajoute un paiement.`
    : "Forfait terminé : pense au renouvellement.";
  const close = () => setSheet("");
  /** @param {''|'paiement'|'formule'|'reprendre'|'forfait'} s */
  const open = s => { haptic("tap"); setSheet(s); };
  const settled = () => {
    const token = store.update(`Forfait ${deNom(first)} réglé`, x => closePack(x, { clientId: client.id }, Date.now()));
    if (!token || !kept) return;
    haptic("success");
    toast(`C'est noté : ${kept.n > 1 ? `les ${kept.n} séances qui restaient` : "la séance qui restait"} de son forfait ${kept.n > 1 ? "sont réglées" : "est réglée"}.`, { tone: "ok", undo: () => store.revert(token) });
  };
  /** @param {import("../../lib/types.js").Payment} p @param {'encaisser'|'modifier'} mode */
  const openPay = (p, mode) => { haptic("tap"); setEdit({ p, mode }); };
  // Supprimé : la feuille finit de se fermer avec ce qu'elle montrait.
  const editing = edit ? pays.find(p => p.id === edit.p.id) || edit.p : null;
  /** Montant et échéance ; payé : le jour de l'encaissement et le mode s'il est noté. @param {import("../../lib/types.js").Payment} p */
  const payLine = p => {
    // Une date ne se coupe jamais entre deux lignes (« 9 » / « déc. », iPhone SE).
    const one = (/** @type {string} */ s) => s.replace(/ /g, "\u00a0");
    if (p.status !== "paye") return `${eur(p.amount)} · ${beforeSession(p) ? aheadWhen(client, p) : waiting && dueOnArrival(client, p) ? "à son arrivée" : waiting && p.restOf ? "après son arrivée" : off(p) ? "après la pause" : `échéance ${one(fmtShort(p.date))}`}`;
    const how = PAY_METHOD_LABEL[String(p.method)] || "";
    const on = isKey(p.paidOn) && p.paidOn !== p.date ? `échéance ${one(fmtDM(p.date))} · encaissé le ${one(fmtDM(/** @type {string} */ (p.paidOn)))}` : one(fmtShort(p.date));
    return `${eur(p.amount)} · ${on}${how ? ` · ${how.toLowerCase()}` : ""}`;
  };
  return html`<div class="stack" style="--gap:14px">
    ${client.format === "hybride" && !erased && html`<${CoachDays} client=${client} />`}
    <div class=${`card pad flat stack${hold.held ? " ca-uncounted held" : ""}`} style="--gap:10px" onClickCapture=${hold.swallow}>
      <div class="between ca-bill-top" style="align-items:flex-start">
        <div class="stack" style="--gap:2px"><span class="strong">${f ? `Forfait de ${plural(f.total, "séance")}` : FORMULA_LABEL[b.formula] || "Formule"}</span>
          <span class="small sub tnum">${b.price > 0 ? `${eur(b.price)}${per}` : "Tarif non renseigné"}${since ? ` · depuis le ${fmtShort(since)}` : ""}</span></div>
        ${late > 0 ? html`<${Status} tone="danger" icon="triangle-alert" label=${`${eur(late)} en retard`} />`
          : due > 0 ? html`<${Status} tone="warn" icon="clock" label=${`${eur(due)} à recevoir`} />`
          : f && f.over > 0 ? html`<${Status} tone="warn" icon="triangle-alert" label="Forfait dépassé" />`
          : owes && closed ? html`<${Status} tone="warn" icon="wallet" label="Payé d'avance" />`
          : asks ? html`<${Status} tone="warn" icon="circle-help" label=${asks} />`
          : b.price > 0 && html`<${Status} tone="ok" icon="circle-check" label="À jour" />`}
      </div>
      ${nextLine && html`<span class="xs muted">${nextLine}</span>`}
      ${b.formula === "seance" && !closed && aheadText(client, now) && html`<span class="xs muted">${aheadText(client, now)}</span>`}
      ${owes && html`<span class="small">${owes} ${closed ? "L'app ne rembourse rien" : "Sa formule n'en tient pas compte"} : c'est à voir avec ${dot(first)}</span>`}
      ${kept && html`<div class="ca-row-acts">
        ${!closed && html`<${Button} kind="secondary" icon="repeat" onClick=${() => open("reprendre")}>Reprendre son forfait<//>`}
        ${!kept.owed && html`<${Button} kind="ghost" icon="check" onClick=${settled}>C'est réglé<//>`}
      </div>`}
      ${rule && html`<span class="xs muted">${rule}</span>`}
      ${f && html`<div class="stack" style="--gap:6px">
        <div class="between xs"><span>Séances décomptées</span><span class="tnum strong">${f.used} sur ${f.total}</span></div>
        <${ProgressBar} value=${f.used / f.total} tone=${f.left <= 1 ? "warn" : "accent"}
          label=${`${forfaitUsedText(f)}${f.over ? `, soit ${f.over} au-delà du forfait` : ""}`} />
        <span class=${f.over ? "xs strong" : "xs muted"}>${forfaitText}</span>
      </div>`}
      ${!erased && html`<div class="ca-row-acts">
        ${f && !closed && html`<${Button} kind=${f.left <= FORFAIT_SOON_LEFT ? "primary" : "secondary"} icon="repeat" onClick=${() => open("forfait")}>Renouveler le forfait<//>`}
        <${Button} kind="secondary" icon="pencil" onClick=${() => open("formule")}>Formule et tarif<//>
      </div>`}
    </div>
    ${unsaid && html`<${Notice} icon="circle-help" title=${unsaid.title} action=${onLog && html`<${Button} kind="secondary" size="s" icon="check" onClick=${() => { haptic("tap"); onLog(unsaid.date); }}>${unsaid.n > 1 ? "Les noter" : "La noter"}<//>`}>${unsaid.text}<//>`}
    <${Uncounted} w=${w} client=${client} today=${ctoday} onLog=${onLog} />
    <div class="between"><h3 class="ca-h4">Paiements</h3>
      <button type="button" class="btn ghost ca-tap" onClick=${() => open("paiement")}><${Icon} name="plus" />Ajouter un paiement</button></div>
    ${pays.length ? html`<ul class="list plain ca-pays">
      ${pays.filter((p, i) => i < MAX_PAYS || p.status !== "paye").map(p => {
        const st = PAY_STATUS[statusOf(p, ctoday)] || PAY_STATUS.en_attente;
        const label = p.label || `Paiement du ${fmtShort(p.date)}`;
        const status = payStatusText(p, ctoday);
        const badge = html`<${Status} tone=${st.tone} icon=${st.icon} label=${status} />`;
        // Pas encore payé : le nom entier d'abord (« … de décembre (reste) »), le statut à côté du geste.
        return html`<li key=${p.id} class="row ca-pay">
          <button type="button" class="ca-pay-main" onClick=${() => openPay(p, "modifier")}
              aria-label=${`${label}, ${eur(p.amount)}, ${status.toLowerCase()} : corriger ou supprimer`}>
            <span class="grow stack" style="--gap:2px"><span class="title wrap-any">${label}</span>
              <span class="subline tnum">${payLine(p)}</span></span>
            ${p.status === "paye" && badge}
            <${Icon} name="chevron-right" class="chev" />
          </button>
          ${p.status !== "paye" && html`<div class="ca-pay-foot">${badge}<button type="button" class="btn secondary ca-tap ca-pay-act" onClick=${() => openPay(p, "encaisser")}>Marquer payé</button></div>`}
        </li>`;
      })}
    </ul>
    <p class="xs muted">Touche un paiement pour le corriger ou le supprimer.</p>` : html`<p class="small muted">Aucun paiement enregistré.</p>`}
    ${pays.length > MAX_PAYS && html`<p class="xs muted">Les ${MAX_PAYS} derniers et ceux qui restent à payer, sur ${pays.length}. L'export CSV de l'écran Paiements les donne tous, année par année.</p>`}
    ${pastPauseDues(client, ctoday).map(t => html`<p key=${t} class="xs muted">${t}</p>`)}
    ${editing && edit && html`<${PaySheet} key=${editing.id} w=${w} client=${client} payment=${editing} mode=${edit.mode} now=${now} onClose=${() => setEdit(null)} />`}
    ${sheet === "paiement" && html`<${PaymentSheet} w=${w} client=${client} now=${now} onClose=${close} />`}
    ${(sheet === "formule" || sheet === "reprendre") && html`<${BillingSheet} w=${w} client=${client} now=${now} to=${sheet === "reprendre" ? "forfait" : undefined} onClose=${close} />`}
    ${sheet === "forfait" && html`<${RenewSheet} w=${w} client=${client} now=${now} onClose=${close} />`}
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
 * Payé en partie : ce qui manque reste dû, sauf si le coach décoche ; payé plus que prévu : le surplus peut compter pour la
 * suite (`takePayment`). Montant d'un paiement déjà payé corrigé : le reste suit, et la feuille le dit (`correctionText`,
 * RC-01). Supprimé alors qu'il réglait quelque chose de dû : « Pas encore payé » est proposé d'abord (RC-02). Montant au-delà
 * de 3 fois le tarif : une question avant d'enregistrer. Tout est annulable.
 * `andThen` : geste ajouté dans la même écriture (la carte de la file est réglée du même geste).
 * @param {{ w: World, client: Client, payment: Payment, mode?: 'encaisser'|'modifier', now: number,
 *   onClose: () => void, onDone?: () => void, andThen?: (w: World, t: number) => World }} props
 */
export function PaySheet({ w, client: client0, payment: p0, mode = "modifier", now, onClose, onDone, andThen }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { shown, done, finish } = useSheetEnd({ client: client0, p: p0 }, onClose);
  const { client, p } = shown;
  const first = shownName(w, client) || "ton élève";
  const today = coachDayOf(w, now), ctoday = todayOf(client, now);
  const cash = mode === "encaisser", wasPaid = p.status === "paye";
  const [amount, setAmount] = useState(priceField(p.amount));
  const [paid, setPaid] = useState(cash || wasPaid);
  const [paidOn, setPaidOn] = useState(isKey(p.paidOn) && /** @type {string} */ (p.paidOn) <= today ? /** @type {string} */ (p.paidOn) : wasPaid && p.date <= today ? p.date : today);
  const [method, setMethod] = useState(/** @type {string} */ (p.method || ""));
  const [due, setDue] = useState(p.date);
  const [label, setLabel] = useState(p.label || "");
  // Payé en partie : ce qui manque reste dû, sauf si le coach décoche (null : pas touché, l'usage de `correctionText`).
  const [pick, setKeep] = useState(/** @type {boolean|null} */ (null));
  const [spill, setSpill] = useState(/** @type {boolean|null} */ (null));
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const n = euros(amount);
  const help = amountHelp(amount);
  const ok = n !== null && n > 0 && (!paid || (isKey(paidOn) && paidOn <= today)) && isKey(due);
  const plan0 = cash && n !== null ? payPlan(client, { key: p.id, amount: n }, ctoday) : null;
  const more = spillOn(plan0, spill);
  const plan = more && n !== null ? payPlan(client, { key: p.id, amount: n, spill: true }, ctoday) : plan0;
  const fix = !plan0 && paid && n !== null && n > 0 ? correctionText(client, p, cents(n)) : null;
  const left = plan0 ? plan0.short : fix ? fix.left : 0, keep = pick === null ? !fix || fix.usual : pick;
  // Remis « pas encore payé » : ce qui en restait dû le rejoint (un seul paiement, comme avant), sauf autre montant écrit.
  const back = wasPaid && !paid && n !== null && n > 0 ? unpaidText(client, p, cents(n), isKey(due) ? due : p.date) : null;
  // Encore à recevoir, corrigé au-delà du tarif : dit, pas refusé (VC-03).
  const above = !cash && !paid && n !== null ? aboveText(client, p, cents(n)) : "";
  const save = async () => {
    if (!ok || n === null || busy || done) return;
    setBusy(true);
    try {
      if (n > p.amount && !(await amountOk(confirm, n, client.billing))) return;
      const t = Date.now();
      /** @type {any} */
      const args = { clientId: client.id, paymentId: p.id, amount: n, date: due, label, status: paid ? "paye" : wasPaid ? "en_attente" : p.status };
      if (paid) Object.assign(args, { paidOn, method: method || null, rest: left > 0 ? keep : undefined });
      const take = { clientId: client.id, key: p.id, amount: n, paidOn, method: method || undefined, rest: left > 0 ? keep : true, spill: more };
      const token = store.update(cash ? `Paiement ${deNom(first)} marqué payé` : `Paiement ${deNom(first)} modifié`, x => {
        const y = plan ? takePayment(x, take, t) : editPayment(x, args, t);
        return y !== x && andThen ? andThen(y, t) : y;
      });
      if (!token) { toast(cash ? "Ce paiement est déjà noté comme payé." : "Rien n'a changé.", { tone: "info" }); onClose(); return; }
      haptic("success");
      const how = methodPhrase(method);
      const when = paidOn === today ? "aujourd'hui" : `le ${fmtShort(paidOn)}`;
      const remains = left > 0 && keep ? ` ${eur(left / 100)} ${left < 200 ? "reste" : "restent"} à payer.` : fix && fix.note ? ` ${fix.note}` : "";
      const said = plan ? takenText({ who: deNom(first), amount: n, when, how, plan, keep: left > 0 ? keep : true })
        : cash || (paid && !wasPaid) ? `${dot(`${eur(n)} ${deNom(first)} : payé ${when}${how ? ` ${how}` : ""}`)}${remains}`
        : back && !back.whole ? "Paiement retiré : tout est déjà payé sans lui."
        : `${dot(`Paiement modifié : ${eur(back ? back.whole / 100 : n)}, ${paid ? `payé ${when}${how ? ` ${how}` : ""}` : `pas encore payé${due !== p.date ? `, échéance le ${fmtDM(due)}` : ""}`}`)}${remains}`;
      finish(() => { toast(said, { tone: "ok", undo: () => store.revert(token) }); if (onDone) onDone(); });
    } finally { setBusy(false); }
  };
  // Supprimer ce qui réglait une dette l'efface avec lui : la feuille le dit, et propose « Pas encore payé » d'abord (RC-02).
  const debt = keepDebtText(client, p, deNom(first)), dropTitle = `Supprimer ce paiement de ${eur(p.amount)} ?`;
  const drop = () => {
    const said = deletedText(client, p);
    const token = store.update(`Paiement ${deNom(first)} supprimé`, x => removePayment(x, { clientId: client.id, paymentId: p.id }, Date.now()));
    setDropping(false);
    if (!token) { onClose(); return; }
    haptic("tap");
    finish(() => toast(said, { undo: () => store.revert(token) }));
  };
  const unpaid = () => {
    const token = store.update(`Paiement ${deNom(first)} remis en attente`, x => editPayment(x, { clientId: client.id, paymentId: p.id, status: "en_attente" }, Date.now()));
    setDropping(false);
    if (!token) { onClose(); return; }
    haptic("success");
    finish(() => toast(`Pas encore payé : ${eur(unpaidText(client, p, cents(p.amount)).whole / 100)} à recevoir ${dot(deNom(first))}`, { tone: "ok", undo: () => store.revert(token) }));
  };
  const del = async () => {
    if (done) return;
    if (debt) { haptic("tap"); setDropping(true); return; }
    if (await confirm({ title: dropTitle, text: deleteText(client, p), confirmLabel: "Supprimer", danger: true })) drop();
  };
  const title = cash ? `Marquer payé : ${eur(p.amount)}` : `Paiement du ${fmtDM(p.date)}`;
  // Séance d'avance, ou ce qui en manque, pas encore faite : aucune échéance à dire (RC-10, VC-02).
  const early = beforeSession(p);
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title}
      footer=${html`<${Button} kind="secondary" disabled=${done} onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!ok || done} loading=${busy} onClick=${save}>${cash ? "Marquer payé" : "Enregistrer"}<//>`}>
    <div class="stack ca-scope ca-money" style="--gap:14px">
      <p class="small sub" style="margin:0">${p.label || "Paiement"} ${deNom(first)}${early ? (wasPaid ? "" : ` · ${aheadWhen(client, p)}`) : ` · échéance ${fmtShort(p.date)}`} · ${payStatusText(p, ctoday).toLowerCase()}.${p.kept ? ` Aucune séance n'est comptée ce jour-là${client.billing.formula === "seance" ? " : il réglera la prochaine" : ""}. Si tu rends cet argent, supprime ce paiement.` : ""}</p>
      <${Field} label="Montant (€)" error=${help.error} hint=${help.hint}>
        <${Input} value=${amount} onInput=${setAmount} inputMode="decimal" placeholder="60" label="Montant en euros" onEnter=${save} />
      <//>
      ${!cash && html`<div class="field"><span class="label">Statut</span>
        <${Segmented} label="Statut" value=${paid ? "paye" : "attente"} onChange=${(/** @type {string} */ v) => setPaid(v === "paye")}
          options=${[{ value: "paye", label: "Payé", icon: "circle-check" }, { value: "attente", label: "Pas encore payé", icon: "clock" }]} />
      </div>`}
      ${plan0 ? html`<${PlanRows} plan=${plan0} keep=${keep} onKeep=${setKeep} spill=${more} onSpill=${setSpill} />`
        : fix && html`${left > 0 && html`<${KeepRow} short=${left} keep=${keep} onKeep=${setKeep} sub=${keep ? fix.keep : fix.drop} />`}
          ${fix.note && html`<p class="small" style="margin:0"><${Icon} name="info" class="ca-inline" />${fix.note}</p>`}`}
      ${back && back.text && html`<p class="small sub" style="margin:0">${back.text}</p>`}
      ${above && html`<p class="small" style="margin:0"><${Icon} name="info" class="ca-inline" />${above}</p>`}
      ${paid && html`<${PaidFields} paidOn=${paidOn} onPaidOn=${setPaidOn} method=${method} onMethod=${setMethod} today=${today} />`}
      ${!cash && html`
        ${!early && html`<${Field} label="Échéance" hint=${isKey(due) ? `${dot(`Le ${fmtLong(due)}`)}${due !== p.date ? movedText(client, p) : ""}` : null} error=${isKey(due) ? null : "Choisis une date."}>
          <${DateInput} value=${due} onInput=${setDue} label="Échéance" />
        <//>`}
        <${Field} label="Libellé">
          <${Input} value=${label} onInput=${setLabel} placeholder="Abonnement de décembre…" maxLength=${80} label="Libellé du paiement" />
        <//>
        <div class="ca-pay-del"><button type="button" class="btn ghost ca-tap ca-danger-link" disabled=${done} onClick=${del}><${Icon} name="trash-2" />Supprimer ce paiement</button></div>`}
    </div>
  <//>${dropping && html`<${DropSheet} title=${dropTitle} keep=${debt} drop=${deleteText(client, p)} onKeep=${unpaid} onDrop=${drop} onClose=${() => setDropping(false)} />`}`;
}

/** Prochaine échéance proposée d'office si elle tombe dans ce délai (en jours) ; plus loin, le coach choisit. */
const SOON_DUE_DAYS = 15;
/** Paiements en attente listés d'emblée dans « Ajouter un paiement » ; au-delà, un bouton montre les autres. */
const MAX_OWED = 5;
/** Séances payées en partie d'avance qu'elle propose (les autres se paient depuis leur ligne), puis une de plus. */
const MAX_AHEAD = 3;
/** Mois commencés et jamais demandés proposés au plus (les plus récents). */
const MAX_MISSED = 3;

/**
 * Feuille « Ajouter un paiement » (C05) : d'abord « C'est pour quoi ? », ce que l'élève a à payer (en attente, le plus
 * ancien proposé d'office ; séances au-delà du forfait ; prochaine échéance, ou prochaine séance, payée d'avance : ce qui manque à
 * celle déjà payée en partie d'abord, « Le reste de sa prochaine séance », VC-02), puis « Autre chose » : un paiement à part. Payer une échéance ou une séance la règle : elle n'est jamais demandée une deuxième fois
 * (RC-10). Ce qui manque reste dû, ce qui dépasse peut compter pour la suite. Rien à payer : la feuille d'un paiement à part,
 * directement. Montant au-delà de 3 fois le tarif (et de ce qui est dû) : une question avant d'ajouter.
 * @param {{ w: World, client: Client, now: number, onClose: () => void, title?: string }} props `title` : ouverte de Paiements, elle dit de qui
 */
export function PaymentSheet({ w, client: client0, now, onClose, title = "Ajouter un paiement" }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { shown: client, done, finish } = useSheetEnd(client0, onClose);
  const b = client.billing || /** @type {any} */ ({});
  const first = shownName(w, client) || "ton élève";
  const today = todayOf(client, now);
  const cday = coachDayOf(w, now);
  const waiting = awaitingInvite(client, daysOf(w, client.id));
  const items = dueItems(client, today);
  // Ce qui vient : une échéance ; à la séance, ce qui manque à celles déjà payées en partie, puis la suivante (VC-02).
  // Un mois, ou un forfait, commencé sans prix et que rien n'a demandé (RC1-01) : proposé, le dernier d'abord ; jamais dit dû.
  const owed = items.filter(x => !x.ahead), ahead = items.filter(x => x.ahead && !x.missed), next = ahead[0] || null, missed = items.filter(x => x.missed).reverse().slice(0, MAX_MISSED);
  const sum = owed.reduce((s, x) => s + x.cents, 0);
  const [key, setKey] = useState(() => (owed.length ? owed[0].key : missed.length && diffDays(missed[0].date, today) <= 31 ? missed[0].key : next && (waiting || diffDays(today, next.date) <= SOON_DUE_DAYS) ? next.key : items.length ? "" : "autre"));
  const [typed, setTyped] = useState(/** @type {string|null} */ (null));
  const [status, setStatus] = useState(/** @type {'paye'|'en_attente'} */ ("paye"));
  const [label, setLabel] = useState("");
  const [keep, setKeep] = useState(true);
  const [spill, setSpill] = useState(/** @type {boolean|null} */ (null));
  const [paidOn, setPaidOn] = useState(cday);
  const [method, setMethod] = useState("");
  const [everything, setEverything] = useState(false);
  const [busy, setBusy] = useState(false);
  const other = key === "autre";
  const item = items.find(x => x.key === key) || null;
  // Un choix change la hauteur de la feuille : un second toucher ne tombe jamais sur un autre choix, ni sur un mode de règlement.
  const hold = useHold(key, { atMount: false });
  // « Autre chose » : le montant reste à écrire, il vient à l'écran (sur un petit téléphone, il s'ouvrait derrière « Ajouter »).
  const toFill = useReveal(other, { atMount: false });
  // Montant proposé : ce qui est dû sur le choix ; un paiement à part : rien à deviner.
  const want = key === "tout" ? sum / 100 : item ? item.cents / 100 : other && !items.length ? b.price : 0;
  const amount = typed === null ? priceField(want) : typed;
  const n = euros(amount);
  const help = amountHelp(amount);
  const paid = !other || status === "paye";
  const plan0 = !other && n !== null ? payPlan(client, { key, amount: n }, today) : null;
  const more = spillOn(plan0, spill);
  const plan = more && n !== null ? payPlan(client, { key, amount: n, spill: true }, today) : plan0;
  const ok = n !== null && n > 0 && (other || !!plan) && (!paid || (isKey(paidOn) && paidOn <= cday));
  /** @param {string} k */
  const pick = k => { setKey(k); setSpill(null); setKeep(true); if (typed !== null && !typed.trim()) setTyped(null); };
  const save = async () => {
    if (!ok || n === null || busy || done) return;
    setBusy(true);
    try {
      if ((!plan || cents(n) > plan.wanted) && !(await amountOk(confirm, n, b))) return;
      const t = Date.now();
      const rest = !plan || plan.short <= 0 || keep;
      const token = store.update(`Paiement ajouté pour ${first}`, x => (other
        ? addPayment(x, { clientId: client.id, amount: n, status, label: label.trim() || (items.length ? `Autre paiement du ${fmtDM(today)}` : undefined), kind: "autre", ...(paid ? { paidOn, method: method || undefined } : {}) }, t)
        : takePayment(x, { clientId: client.id, key, amount: n, paidOn, method: method || undefined, rest, spill: more }, t)));
      if (!token) { toast("Ce paiement n'a pas pu être ajouté.", { tone: "danger" }); return; }
      haptic("success");
      const how = methodPhrase(method), when = paidOn === cday ? "aujourd'hui" : `le ${fmtShort(paidOn)}`;
      const said = plan ? takenText({ who: deNom(first), amount: n, when, how, plan, keep: rest, first, waiting })
        : dot(`Paiement de ${eur(n)} ajouté${paid ? `, payé ${when}${how ? ` ${how}` : ""}` : ", en attente"}`);
      finish(() => toast(said, { tone: "ok", undo: () => store.revert(token) }));
    } finally { setBusy(false); }
  };
  const listed = everything || owed.length <= MAX_OWED + 1 ? owed : owed.slice(0, MAX_OWED);
  const unit = forfaitUnit(b);
  const others = owed.length - listed.length;
  // À la séance : celle du jour, prévue et pas encore faite, sinon la prochaine qui se paie. Quel que soit son jour, elle prend
  // ce paiement.
  const plan1 = next && next.kind === "seance" ? agendaFor(w, client.id, now) : null, here = !!plan1 && plan1.today.kind === "seance" && !plan1.today.optional && countsAlone(w, client, today);
  const withMe = client.format === "presentiel" || client.format === "hybride";
  const nextName = (/** @type {typeof items[number]} */ x) => (x.kind === "seance" ? aheadName(x, { here, waiting, withMe }) : waiting && b.formula === "mensuel" ? (x.of === b.nextDue ? "Sa première échéance" : "Le mois suivant") : x.label);
  // Une de plus, quand celles d'avant sont déjà payées : c'est dit.
  const nextSub = (/** @type {typeof items[number]} */ x) => (x.kind === "seance" && x.nth && ahead.length === 1 ? (x.nth > 1 ? `Ses ${x.nth} prochaines séances sont déjà payées` : here ? "Celle d'aujourd'hui est déjà payée" : "Sa prochaine séance est déjà payée") : dueSub(x, today, { waiting }));
  const seeAll = others > 0 && html`<button type="button" class="btn ghost ca-tap" key="plus" onClick=${() => { haptic("tick"); setEverything(true); }}>Voir les ${others} autres en attente</button>`;
  const options = !items.length ? [] : [
    ...listed.map((x, i) => ({ value: x.key, label: x.label, sub: dueSub(x, today, { unit, waiting }), right: eur(x.cents / 100), tone: x.payment && isLate(x.payment, today) ? "danger" : "", then: i === listed.length - 1 ? seeAll : null })),
    ...(owed.length > 1 ? [{ value: "tout", label: "Tout ce qui est dû", sub: `${owed.length} paiements, du plus ancien au plus récent`, right: eur(sum / 100) }] : []),
    ...missed.map(x => ({ value: x.key, label: x.label, sub: dueSub(x, today), right: eur(x.cents / 100) })),
    ...ahead.filter((x, i) => i < MAX_AHEAD || i === ahead.length - 1).map(x => ({ value: x.key, label: nextName(x), sub: nextSub(x), right: eur(x.cents / 100) })),
    { value: "autre", label: "Autre chose", sub: "À part : ce qui est dû ne change pas" },
  ];
  return html`<${Sheet} open=${true} onClose=${onClose} title=${title}
      footer=${html`<${Button} kind="secondary" disabled=${done} onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!ok || done} loading=${busy} onClick=${save}>Ajouter<//>`}>
    <div class="stack ca-scope ca-money" style="--gap:14px" onClickCapture=${hold.swallow}>
      ${options.length > 0 && html`<div class="field"><span class="label">C'est pour quoi ?</span>
        <${MoneyOptions} label="C'est pour quoi ?" value=${key} onChange=${pick} options=${options} />
      </div>`}
      ${key && html`
        <div class="stack" style="--gap:14px" ref=${toFill}>
          <${Field} label="Montant (€)" error=${help.error} hint=${help.hint}>
            <${Input} value=${amount} onInput=${setTyped} inputMode="decimal" placeholder="60" label="Montant en euros" onEnter=${save} autoFocus=${!options.length} />
          <//>
          <${PlanRows} plan=${plan0} waiting=${waiting} keep=${keep} onKeep=${setKeep} spill=${more} onSpill=${setSpill} />
          ${other && html`<${Field} label="Libellé (facultatif)" hint=${dot(`Daté d'aujourd'hui, ${fmtShort(today)}`)}>
            <${Input} value=${label} onInput=${setLabel} placeholder="Séance du 12 déc., forfait 10 séances…" maxLength=${80} label="Libellé du paiement" />
          <//>`}
        </div>
        ${other && html`<${Segmented} label="Statut" value=${status} onChange=${(/** @type {'paye'|'en_attente'} */ v) => setStatus(v)}
            options=${[{ value: "paye", label: "Déjà payé", icon: "circle-check" }, { value: "en_attente", label: "En attente", icon: "clock" }]} />`}
        ${paid && html`<${PaidFields} paidOn=${paidOn} onPaidOn=${setPaidOn} method=${method} onMethod=${setMethod} today=${cday} />`}`}
    </div>
  <//>`;
}

/** @typedef {'mensuel'|'forfait'|'seance'} Formula */

/**
 * Feuille « Formule et tarif » : formule (mensuel, forfait, à la séance), prix ; forfait : séances prévues, déjà décomptées,
 * début ; mensuel : prochaine échéance (puis le même jour chaque mois, le paiement s'ajoutant « en attente »). Forfait et
 * séance : la règle dit ce qui se compte tout seul (`countRule`). Passer au forfait peut enregistrer son paiement (coché) ;
 * quitter un forfait dépassé facture ses séances en plus (coché : elles ne disparaissent pas). Changer de formule dit ce qui
 * est déjà payé et pas encore fait : mois d'avance, séances restantes (`strandedOf`, RC-09). Les paiements déjà notés ne
 * changent pas. Revenir au forfait quitté le reprend là où il en est, sans rien redemander ; revenir d'une formule prise par erreur
 * ne demande plus ce qu'elle demandait (engine/formule.js, VC-09). Ce que la feuille en dit vient du même geste, essayé d'avance
 * (`apply`). Le prix arrive après l'élève (invité sans prix) : le mois en cours, le forfait ou les séances déjà faites sont à payer, déjà
 * payés ou offerts, d'un geste (RC1-01). `to` : la formule choisie d'abord. Annulable.
 * @param {{ w: World, client: Client, now: number, onClose: () => void, to?: Formula }} props
 */
export function BillingSheet({ w: w0, client: client0, now, onClose, to }) {
  const toast = useToast();
  const { shown: { w, client }, done, finish } = useSheetEnd({ w: w0, client: client0 }, onClose);
  const b = client.billing || /** @type {any} */ ({});
  const first = shownName(w, client) || "ton élève";
  const today = todayOf(client, now);
  const cur = /** @type {Formula} */ (b.formula === "forfait" || b.formula === "seance" ? b.formula : "mensuel");
  const f0 = forfaitNums(b);
  const [formula, setFormula] = useState(to || cur);
  // Forfait quitté, gardé tel quel : le reprendre (d'abord, s'il en reste quelque chose ou s'il vient d'être quitté), ou un nouveau.
  const pack = packOf(client), rest = packRest(client);
  const [again, setAgain] = useState(!!pack && (!!rest || diffDays(today, pack.on) <= 7));
  const [carry, setCarry] = useState(true);
  const toForfait = formula === "forfait" && cur !== "forfait", resume = toForfait && !!pack && again;
  // Autre formule : celui que l'élève avait déjà, sinon le prix habituel du coach pour elle ; jamais celui de l'ancienne (480 € le
  // forfait n'est pas 480 € la séance).
  const [typed, setTyped] = useState(/** @type {string|null} */ (null));
  const was = formula === cur ? null : formula === "forfait" && pack ? pack : (b.was || {})[formula] || null;
  const price = typed === null ? priceField(formula === cur ? b.price : was && was.price > 0 ? was.price : usualPrice(w, formula)) : typed;
  const [total, setTotal] = useState(f0.total || (pack ? forfaitBought(packBilling(pack)) : 0) || 10);
  const [used, setUsed] = useState(f0.used);
  // Forfait d'un invité : montré depuis son arrivée ; pas touché, son vrai début (ce qu'il a déjà payé en dépend) reste le même.
  const began = cur === "forfait" ? formulaSince(client, daysOf(w, client.id)) || (isKey(b.start) ? /** @type {string} */ (b.start) : "") : "";
  const [start, setStart] = useState(began || today);
  // De retour au mensuel : le mois déjà demandé (ou payé) ne l'est pas une deuxième fois, l'échéance proposée est la suivante.
  const noted = cur === "mensuel" ? null : dueBack(client, today);
  const [due, setDue] = useState(cur === "mensuel" && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : noted ? noted.next : today);
  const [record, setRecord] = useState(true);
  const [status, setStatus] = useState(/** @type {'en_attente'|'paye'} */ ("en_attente"));
  const [charge, setCharge] = useState(true);
  const n = euros(price);
  const startOk = isKey(start) && start <= today;
  const dueOk = isKey(due) && (due >= today || due === b.nextDue);
  const ok = resume || (n !== null && (formula !== "forfait" || startOk) && (formula !== "mensuel" || dueOk));
  const more = toForfait && !resume && rest && carry ? Math.min(500 - total, rest.n) : 0, over = Math.max(0, used - total - more);
  const pays = toForfait && !resume && record && n !== null && n > 0;
  const leaving = cur === "forfait" && formula !== "forfait", unit = forfaitUnit(b), other = formula !== cur;
  // Formule prise par erreur : ce qu'elle demande peut ne plus l'être. Coché d'office en revenant à une formule d'avant, ou si rien
  // n'a été fait depuis ; sinon, c'est peut-être un vrai changement : au coach de le dire.
  // Invité sans rien choisir : ni prix, ni paiement, ni formule d'avant. « À la séance » vaut alors depuis son arrivée.
  const bare = cur === "mensuel" && !(cents(b.price) > 0) && !paymentsOf(client).length && !b.was;
  const fresh = other && !bare ? freshFormula(w, client, now, formula) : null, [pick, setPick] = useState(/** @type {boolean|null} */ (null));
  const undoable = fresh && (fresh.cents > 0 ? !(resume && cur === "seance") : formula === "seance" && fresh.visits.length > 0 && !!n) ? fresh : null;
  const back = resume || !!was, undo = undoable ? (pick === null ? back || !undoable.visits.length : pick) : !!fresh && back;
  // Séances pas encore notées, ou que rien n'a comptées : la nouvelle formule ne les compterait pas comme l'ancienne (RC-08).
  // Celle d'avant, reprise après une erreur : elles y sont déjà, il n'y a rien à voir d'abord (V5C-03).
  const first1 = other && !resume && !(undo && was) ? unnotedNote(w, client, now, true) : null;
  // Forfait quitté : ses séances au-delà (facturées à part, au prix de sa séance).
  const owed = leaving && !undo && f0.over > 0 ? Math.round(unit * f0.over * 100) / 100 : 0;
  const rule = countRule(formula, client.format, { who: first, days: client.coachDays, demo: invitedHere(w, client) ? "fiche" : false });
  // Suivi en pause : une échéance d'avant la reprise prévue n'est pas demandée, même posée maintenant (VC-10).
  const held = client.status === "en_pause" && isKey(due) && dueSuspended(client, due), waiting = awaitingInvite(client, daysOf(w, client.id));
  /** @type {any} */
  const args = { clientId: client.id, undo, ...(resume ? { resume } : { formula, price: n }) };
  if (resume) delete args.nextDue;
  else if (formula === "forfait") {
    Object.assign(args, { sessionsTotal: total, sessionsUsed: used, start: began && start === began ? b.start : start });
    if (toForfait) Object.assign(args, { nextDue: null, carry: more });
  } else {
    if (formula !== cur) args.start = bare && formula === "seance" && isKey(b.start) ? b.start : today;
    if (formula === "seance") args.nextDue = null;
    else if (cur !== "mensuel" || due !== b.nextDue) args.nextDue = due;
  }
  const pay = { clientId: client.id, amount: n, date: start, status, label: `Forfait ${plural(total, "séance")}`, id: `pay_${client.id}_forfait_${start}`, kind: "forfait", of: start };
  /** Le geste entier, sur ce monde-là : essayé pour écrire d'avance ce qu'il donnera, puis fait. @param {World} x @param {number} t */
  const apply = (x, t) => {
    let y = changeFormula(owed > 0 && charge ? billOver(x, { clientId: client.id }, t) : x, args, t);
    if (y === x) return x;
    if (pays) { const z = addPayment(y, pay, t); if (z === y) return x; y = z; }
    return syncBilling(y, client.id, t); // échéance d'aujourd'hui : son paiement « en attente » tout de suite
  };
  // Ce qui a commencé sans prix (RC1-01), lu sur ce que la feuille enregistrerait : une seule question, « à payer » d'office.
  const [lateAs, setLateAs] = useState(/** @type {'en_attente'|'paye'|'offert'} */ ("en_attente"));
  const trial = ok && !resume && !!n && (other ? bare && formula === "seance" : !(cents(b.price) > 0)) ? apply(w, now) : null, tried = trial && clientOf(trial, client.id);
  const late = trial && tried ? unasked(trial, tried, today) : null;
  if (late) args.unasked = { as: lateAs, keys: late.items.map(x => x.key) };
  const next = other && ok ? apply(w, now) : null, after = next && clientOf(next, client.id);
  const free = !other || resume ? "" : uncountedNote(undo ? uncountedLost(w, client, now, next) : uncountedAlone(w, client, now));
  // Ce que sera l'échéance une fois enregistrée, mois déjà payés compris (V5C-03) ; prix pas encore lisible : la date seule.
  const dated = formula !== "mensuel" || !dueOk ? null : after || (ok && clientOf(apply(w, now), client.id)) || { ...client, billing: { ...b, formula, price: n || 1, nextDue: due, dueDay: domOf(due) } };
  const plan = resume ? resumePlan(w, client, now, { undo }) : null, moves = moneyMoves(client, after);
  // Toute formule quittée : ce qui est déjà payé et pas encore fait, que la nouvelle ne déduira pas (RC-09) ; ce qui est demandé trop tôt.
  const owes = !other ? "" : prepaidText(after ? strandedOf(after, now) : prepaidOf(client, now)), soon = askedEarly(after || client, now);
  const early = other ? askedEarlyText({ months: formula === "mensuel" ? 0 : soon.months, sessions: formula === "seance" ? 0 : soon.sessions }) : "";
  const save = () => {
    if (!ok || done) return;
    const t = Date.now(), token = store.update(`Formule ${deNom(first)}`, x => apply(x, t));
    if (!token) { toast("Rien n'a changé.", { tone: "danger" }); return; }
    haptic("success");
    const gone = moves.gone ? ` ${eur(moves.gone / 100)} ne sont plus demandés.` : "", asks = moves.asked ? ` ${eur(moves.asked / 100)} en attente pour ce qui a été fait depuis.` : "", u = plan && forfaitCount(plan.after.billing);
    if (u) { finish(() => toast(`Formule ${deNom(first)} : forfait repris, ${forfaitUsedText(u)}.${gone}`, { tone: "ok", undo: () => store.revert(token) })); return; }
    if (n === null) return;
    const what = formula === "mensuel" ? `${eur(n)} par mois` : formula === "forfait" ? `forfait de ${plural(total, "séance")} à ${eur(n)}` : `${eur(n)} la séance`;
    const then = pays ? (status === "paye" ? ", encaissé aujourd'hui" : ", paiement en attente")
      : args.nextDue ? `, ${held ? `échéance le ${fmtDM(due)}, pas demandée tant que le suivi est en pause` : dueSaid(clientOf(store.get(), client.id) || client, due, today, waiting)}` : "";
    const extra = owed > 0 && charge ? ` ${eur(owed)} en attente pour ${f0.over > 1 ? `les ${f0.over} séances` : "la séance"} au-delà du forfait.` : "";
    finish(() => toast(`${dot(`Formule ${deNom(first)} : ${what}${more ? ` + ${plural(more, "reportée", "reportées")}` : ""}${then}`)}${extra}${gone}${late ? lateSaid(late, lateAs, n) : asks}`, { tone: "ok", undo: () => store.revert(token) }));
  };
  const said = undoable ? freshText(undoable, { to: formula, resume, asked: undo ? moves.asked : 0 }) : null;
  const priceLabel = formula === "mensuel" ? "Prix par mois (€)" : formula === "forfait" ? "Prix du forfait (€)" : "Prix par séance (€)";
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Formule et tarif ${deNom(first)}`}
      footer=${html`<${Button} kind="secondary" disabled=${done} onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!ok || done} onClick=${save}>Enregistrer<//>`}>
    <div class="stack ca-scope ca-money" style="--gap:14px">
      <div class="field"><span class="label">Formule</span>
        <${Segmented} label="Formule" value=${formula} onChange=${(/** @type {Formula} */ v) => setFormula(v)}
          options=${[{ value: "mensuel", label: "Mensuel" }, { value: "forfait", label: "Forfait" }, { value: "seance", label: "À la séance" }]} />
      </div>
      ${toForfait && pack && html`<div class="field"><span class="label">Son forfait depuis le ${fmtShort(formulaSince(client, daysOf(w, client.id), pack.start) || pack.start)}</span>
        <${MoneyOptions} label="Reprendre son forfait, ou un nouveau" value=${again ? "reprendre" : "nouveau"} onChange=${(/** @type {string} */ v) => setAgain(v === "reprendre")}
          options=${[{ value: "reprendre", label: "Reprendre son forfait", sub: dot(cap(packText(client))) }, { value: "nouveau", label: "Nouveau forfait", sub: "Il remplace l'autre, avec un nouveau paiement." }]} />
      </div>`}
      ${!resume && html`<${Field} label=${priceLabel} error=${amountHelp(price).error} hint=${typed === null && formula !== cur && n ? (was && was.price > 0 ? `Son prix d'avant : ${eur(n)}. Change-le si besoin.` : `Prix proposé : ${eur(n)}. Change-le si besoin.`) : amountHelp(price).hint}>
        <${Input} value=${price} onInput=${setTyped} inputMode="decimal" placeholder="120" label=${priceLabel.replace(" (€)", " en euros")} onEnter=${save} />
      <//>`}
      ${late && n !== null && html`<div class="field"><span class="label">${lateName(late, tried ? tried.billing.nextDue : "")}</span>
        <${Segmented} label=${lateName(late, tried ? tried.billing.nextDue : "")} value=${lateAs} onChange=${(/** @type {'en_attente'|'paye'|'offert'} */ v) => setLateAs(v)}
          options=${[{ value: "en_attente", label: "À payer" }, { value: "paye", label: "Déjà payé" }, { value: "offert", label: "Offert" }]} />
        <span class="hint">${lateHint(late, lateAs, n, formula === "mensuel" && due === today)}</span></div>`}
      ${rule && html`<p class="small sub" style="margin:0">${rule}</p>`}
      ${plan && html`<${Notice} icon="wallet">${resumeText(plan)}<//>`}
      ${formula === "forfait" && !resume && html`
        <div class="ca-log-f"><span class="small">Séances dans le forfait</span>
          <${Stepper} value=${total} onChange=${(/** @type {number|null} */ v) => setTotal(Math.max(1, Math.round(v || 1)))} min=${1} max=${100} step=${1} decimals=${0} label="Séances dans le forfait" /></div>
        <div class="ca-log-f"><span class="small">Séances déjà décomptées</span>
          <${Stepper} value=${used} onChange=${(/** @type {number|null} */ v) => setUsed(Math.max(0, Math.round(v || 0)))} min=${0} max=${500} step=${1} decimals=${0} label="Séances déjà décomptées" />
          ${over > 0 && html`<span class="xs strong">${plural(over, "séance")} au-delà du forfait, encore ${over > 1 ? "dues" : "due"}.</span>`}</div>
        <${Field} label="Début du forfait" error=${startOk ? null : "Choisis aujourd'hui ou un jour passé."} hint=${`Le ${fmtLong(start)}.`}>
          <${DateInput} value=${start} onInput=${setStart} max=${today} label="Début du forfait" />
        <//>
        ${toForfait && html`<${List}>
          ${rest && html`<${ToggleRow} icon="repeat" tone="ok" title=${rest.n > 1 ? `Reporter les ${rest.n} séances` : "Reporter 1 séance"} checked=${carry} onChange=${setCarry}
            sub=${carry ? `Le nouveau forfait compte ${total + more} séances : ${total} + ${more}.` : `Sinon, ${rest.n > 1 ? "elles ne comptent plus" : "elle ne compte plus"}${rest.owed || !rest.cents ? "" : ` : ${eur(rest.cents / 100)} déjà payés, à voir avec ${first}`}.`} />`}
          <${ToggleRow} icon="euro" tone="neutral" title="Noter le paiement" checked=${record && n !== null && n > 0} onChange=${setRecord}
            disabled=${n === null || n <= 0} sub=${n !== null && n > 0 ? `Forfait de ${eur(n)}, daté de son début.` : "Indique d'abord son prix."} />
        <//>`}
        ${pays && html`<${Segmented} label="Paiement du forfait" value=${status} onChange=${(/** @type {'en_attente'|'paye'} */ v) => setStatus(v)}
          options=${[{ value: "en_attente", label: "En attente", icon: "clock" }, { value: "paye", label: "Déjà payé", icon: "circle-check" }]} />`}`}
      ${formula === "mensuel" && html`<${Field} label="Prochaine échéance" error=${dueOk ? null : "Choisis aujourd'hui ou un jour à venir."}
          hint=${dated && dueHint(dated, due, today, { held, waiting, last: noted && due === noted.next ? noted.last : null })}>
        <${DateInput} value=${due} onInput=${setDue} min=${today} label="Prochaine échéance" />
      <//>`}
      ${leaving && f0.over > 0 && (owed > 0 ? html`<${MoneyRow} icon="clock" tone="warn" title=${`Facturer ${eur(owed)}`} checked=${charge} onChange=${setCharge}
          sub=${charge ? (f0.over > 1 ? `Les séances au-delà du forfait : ${times(f0.over, unit)}.` : "La séance au-delà du forfait.") : f0.over > 1 ? `Les ${f0.over} séances au-delà ne seront plus demandées.` : "La séance au-delà ne sera plus demandée."} />`
        : html`<${Notice}>${plural(f0.over, "séance")} au-delà du forfait, sans prix : ${f0.over > 1 ? "elles ne seront plus comptées" : "elle ne sera plus comptée"}.<//>`)}
      ${undoable && said && html`<${MoneyRow} icon=${undoable.cents ? "undo-2" : "clock"} title=${said.title} checked=${undo} onChange=${setPick} sub=${undo ? said.on : said.off} />`}
      <${UnnotedFirst} note=${first1} />
      ${free && html`<${Notice} tone="warn" icon="clock">${free}<//>`}
      ${other && (owes || early || (!moves.gone && !resume && paymentsOf(client).length > 0)) && html`<${Notice} tone=${owes ? "warn" : "neutral"} icon=${owes ? "wallet" : "info"}>${[owes ? `${owes} La nouvelle formule n'en tient pas compte, et l'app ne rembourse rien : c'est à voir avec ${dot(first)}` : "",
        leaving && after && packRest(after) ? "Son forfait reste gardé sur sa fiche : tu pourras le reprendre là où il en est." : "", early].filter(Boolean).join(" ") || "Les paiements déjà enregistrés ne changent pas."}<//>`}
    </div>
  <//>`;
}

/**
 * Feuille « Renouveler le forfait » : nouveau forfait dès aujourd'hui, même nombre de séances et même prix par défaut
 * (modifiables). L'ancien est dit tel quel (« 9 séances décomptées sur 10 (dont 1 absence) ») : une absence décomptée n'est
 * pas une séance faite. Ses séances au-delà ne disparaissent jamais (C02) : déduites du nouveau par défaut, facturées à part
 * ou offertes, au choix. La dernière ligne dit le compte et l'argent que donnera « Renouveler » : le plan du moteur
 * (`renewPlan`), que `renewForfait` suit. Paiement du nouveau forfait enregistré par défaut : en attente, ou déjà payé.
 * @param {{ w: World, client: Client, now: number, onClose: () => void }} props
 */
export function RenewSheet({ w, client: client0, now, onClose }) {
  const toast = useToast();
  const { shown: client, done, finish } = useSheetEnd(client0, onClose);
  const b = client.billing || /** @type {any} */ ({});
  const first = shownName(w, client) || "ton élève";
  const today = todayOf(client, now);
  const f0 = forfaitNums(b);
  // Déjà commencé ou renouvelé aujourd'hui : le moteur refuse un deuxième renouvellement (il doublerait les séances).
  const renewedToday = b.formula === "forfait" && b.start === today, since = formulaSince(client, daysOf(w, client.id));
  // Forfait acheté, sans les séances reportées au renouvellement précédent (12 = 10 + 2 reportées → 10).
  const [total, setTotal] = useState(forfaitBought(b) || 10);
  const [price, setPrice] = useState(priceField(b.price));
  const [over, setOver] = useState(/** @type {'deduire'|'facturer'|'offrir'} */ ("deduire"));
  const [keep, setKeep] = useState(true);
  const [record, setRecord] = useState(true);
  const [status, setStatus] = useState(/** @type {'en_attente'|'paye'} */ ("en_attente"));
  const n = euros(price);
  const ok = n !== null;
  // Renouvelé avant la fin : les séances restantes (déjà payées) passent dans le nouveau forfait, en plus.
  const left = f0.left > 0 && keep ? Math.min(500 - total, f0.left) : 0;
  const pays = record && n !== null && n > 0;
  /** @param {'deduire'|'facturer'|'offrir'} choice */
  const planOf = choice => renewPlan(b, { total, carry: left, over: choice });
  const plan = planOf(over);
  // Le nouveau forfait commence aujourd'hui : les séances que rien n'a comptées avant ne seront plus proposées.
  const free = uncountedNote(uncountedAlone(w, client, now));
  const extraName = f0.over > 1 ? `Les ${f0.over} séances au-delà du forfait` : "La séance au-delà du forfait";
  const save = () => {
    if (!ok || n === null || renewedToday || done) return;
    const t = Date.now();
    const args = { clientId: client.id, sessionsTotal: total, price: n, over: plan.choice, carry: left, payment: pays ? status : null };
    const token = store.update(`Forfait ${deNom(first)} renouvelé`, x => renewForfait(x, args, t));
    if (!token) { toast("Le forfait n'a pas pu être renouvelé.", { tone: "danger" }); return; }
    haptic("success");
    const extra = !plan.over ? "" : plan.choice === "facturer" ? ` ${eur(plan.extra)} en attente pour ${plan.over > 1 ? `les ${plan.over} séances` : "la séance"} en plus.`
      : plan.choice === "offrir" ? ` ${plan.over > 1 ? `Les ${plan.over} séances en plus sont offertes` : "La séance en plus est offerte"}.`
      : ` Il démarre à ${plan.used} sur ${plan.total}.`;
    finish(() => toast(`${dot(`Forfait ${deNom(first)} renouvelé : ${plural(total, "séance")}${left ? ` + ${plural(left, "reportée", "reportées")}` : ""}, ${eur(n)}${pays ? (status === "paye" ? ", encaissé aujourd'hui" : ", paiement en attente") : ""}`)}${extra}`, { tone: "ok", undo: () => store.revert(token) }));
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title=${`Renouveler le forfait ${deNom(first)}`}
      footer=${renewedToday ? html`<${Button} kind="primary" onClick=${onClose}>Fermer<//>`
        : html`<${Button} kind="secondary" disabled=${done} onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="repeat" disabled=${!ok || done} onClick=${save}>Renouveler<//>`}>
    ${renewedToday ? html`<div class="stack ca-scope" style="--gap:10px">
      <p style="margin:0"><strong>Forfait déjà pris aujourd'hui.</strong> ${dot(`Le forfait ${deNom(first)} (${plural(f0.total, "séance")}${b.price > 0 ? `, ${eur(b.price)}` : ""}) a commencé aujourd'hui`)}</p>
      <p class="small sub" style="margin:0">Le renouveler une deuxième fois aujourd'hui doublerait les séances. Pour corriger un chiffre, passe par « Formule et tarif » ; pour un paiement, par « Paiements ».</p>
    </div>` : html`<div class="stack ca-scope ca-money" style="--gap:14px">
      <p class="small sub" style="margin:0">${f0.total > 0 ? `${dot(`Forfait actuel : ${forfaitUsedText(f0)}${f0.over ? `, soit ${f0.over} au-delà` : ""}${since ? `, depuis le ${fmtShort(since)}` : ""}`)} ` : ""}Le nouveau commence aujourd'hui, ${fmtLong(today)}.</p>
      <div class="ca-log-f"><span class="small">Séances dans le nouveau forfait</span>
        <${Stepper} value=${total} onChange=${(/** @type {number|null} */ v) => setTotal(Math.max(1, Math.round(v || 1)))} min=${1} max=${100} step=${1} decimals=${0} label="Séances dans le nouveau forfait" /></div>
      <${Field} label="Prix du forfait (€)" error=${amountHelp(price).error} hint=${amountHelp(price).hint}>
        <${Input} value=${price} onInput=${setPrice} inputMode="decimal" placeholder="450" label="Prix du forfait en euros" onEnter=${save} />
      <//>
      ${f0.over > 0 && html`<div class="field"><span class="label">${extraName}</span>
        <${MoneyOptions} label=${extraName} value=${plan.choice} onChange=${(/** @type {any} */ v) => setOver(v)} options=${overOptions(planOf)} />
      </div>`}
      <${List}>
        ${f0.left > 0 && html`<${ToggleRow} icon="repeat" tone="ok" title=${f0.left > 1 ? `Reporter les ${f0.left} séances` : "Reporter 1 séance"} checked=${keep} onChange=${setKeep}
          sub=${keep ? `Le nouveau forfait compte ${total + left} séances : ${total} + ${left}.` : `Sinon, ${f0.left > 1 ? "elles ne comptent plus" : "elle ne compte plus"}.`} />`}
        <${ToggleRow} icon="euro" tone="neutral" title="Noter le paiement" checked=${pays} onChange=${setRecord}
          disabled=${n === null || n <= 0} sub=${n !== null && n > 0 ? `Forfait de ${eur(n)}, daté d'aujourd'hui.` : "Prix à 0 : aucun paiement."} />
      <//>
      ${pays && html`<${Segmented} label="Paiement du forfait" value=${status} onChange=${(/** @type {'en_attente'|'paye'} */ v) => setStatus(v)}
        options=${[{ value: "en_attente", label: "En attente", icon: "clock" }, { value: "paye", label: "Déjà payé", icon: "circle-check" }]} />`}
      ${free && html`<${Notice} tone="warn" icon="clock">${free}<//>`}
      ${n !== null && html`<${Notice} icon="wallet">${renewText(plan, { price: n, pays, paid: status === "paye" })}<//>`}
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
