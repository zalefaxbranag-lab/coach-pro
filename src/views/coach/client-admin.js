// @ts-check
/* Fiche élève : « Nutrition » (mode de suivi et cible), « Activité » (formule, séances du forfait, paiements) et
   « Notes » privées du coach. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, dayKey, fmtAgo } from "../../lib/dates.js";
import { eur, parseNum, num, joinFr } from "../../lib/format.js";
import { markPaid, addPayment, addNote, removeNote, todayOf, tzOf, updateClient, nutritionModeOf, coachTargetsOf, nutritionFor } from "../../engine/index.js";
import { Button, IconButton, Status, ProgressBar, Field, Input, TextArea, Segmented, Choices, Stepper, Notice } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { FORMULA_LABEL, PAY_STATUS, deNom, queNom } from "./queue-logic.js";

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

/**
 * Section « Activité ».
 * @param {{ w: World, client: Client, now: number }} props
 */
export function ActivitySection({ w, client, now }) {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const b = client.billing || /** @type {any} */ ({ formula: "mensuel", price: 0, start: "", payments: [] });
  const first = client.firstName || "ton élève";
  const pays = [...(b.payments || [])].sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
  const per = b.formula === "mensuel" ? " par mois" : b.formula === "forfait" ? " le forfait" : " la séance";
  const total = Number.isFinite(b.sessionsTotal) ? b.sessionsTotal : 0;
  const used = Number.isFinite(b.sessionsUsed) ? b.sessionsUsed : 0;
  const due = pays.filter(p => p.status !== "paye").reduce((s, p) => s + (Number.isFinite(p.amount) ? p.amount : 0), 0);
  /** @param {import("../../lib/types.js").Payment} p */
  const paid = p => {
    const token = store.update(`Paiement ${deNom(first)} marqué payé`, x => markPaid(x, { clientId: client.id, paymentId: p.id }, Date.now()));
    if (!token) return;
    haptic("success");
    toast(`${eur(p.amount)} marqués payés.`, { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="stack" style="--gap:14px">
    ${client.format === "hybride" && html`<${CoachDays} client=${client} />`}
    <div class="card pad flat stack" style="--gap:10px">
      <div class="between" style="align-items:flex-start">
        <div class="stack" style="--gap:2px"><span class="strong">${FORMULA_LABEL[b.formula] || "Formule"}</span>
          <span class="small sub tnum">${b.price > 0 ? `${eur(b.price)}${per}` : "Tarif non renseigné"}${b.start ? ` · depuis le ${fmtShort(b.start)}` : ""}</span></div>
        ${due > 0 ? html`<${Status} tone="warn" icon="clock" label=${`${eur(due)} à recevoir`} />` : html`<${Status} tone="ok" icon="circle-check" label="À jour" />`}
      </div>
      ${b.nextDue && html`<span class="xs muted">Prochaine échéance : ${fmtShort(b.nextDue)}</span>`}
      ${b.formula === "forfait" && total > 0 && html`<div class="stack" style="--gap:6px">
        <div class="between xs"><span>Séances du forfait</span><span class="tnum strong">${used} sur ${total}</span></div>
        <${ProgressBar} value=${used / total} tone=${total - used <= 1 ? "warn" : "accent"} label=${`${used} séances sur ${total} utilisées`} />
        <span class="xs muted">${total - used > 0 ? `${total - used} ${total - used > 1 ? "séances restantes" : "séance restante"}` : "Forfait terminé : pense au renouvellement."}</span>
      </div>`}
    </div>
    <div class="between"><h3 class="ca-h4">Paiements</h3>
      <button type="button" class="btn ghost ca-tap" onClick=${() => { haptic("tap"); setAdding(true); }}><${Icon} name="plus" />Ajouter un paiement</button></div>
    ${pays.length ? html`<ul class="list plain">
      ${pays.slice(0, 12).map(p => {
        const st = PAY_STATUS[p.status] || PAY_STATUS.en_attente;
        return html`<li key=${p.id} class="row ca-pay">
          <span class="grow stack" style="--gap:2px"><span class="title clamp1">${p.label || `Paiement du ${fmtShort(p.date)}`}</span>
            <span class="subline tnum">${eur(p.amount)} · ${fmtShort(p.date)}</span></span>
          ${p.status === "paye" ? html`<${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />`
            : html`<span class="ca-paycol"><${Status} tone=${st.tone} icon=${st.icon} label=${st.label} />
                <button type="button" class="btn secondary ca-tap" onClick=${() => paid(p)}>Marquer payé</button></span>`}
        </li>`;
      })}
    </ul>` : html`<p class="small muted">Aucun paiement enregistré.</p>`}
    ${adding && html`<${PaymentSheet} client=${client} now=${now} onClose=${() => setAdding(false)} />`}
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

/** Feuille « Ajouter un paiement ». @param {{ client: Client, now: number, onClose: () => void }} props */
function PaymentSheet({ client, now, onClose }) {
  const toast = useToast();
  const b = client.billing || /** @type {any} */ ({});
  const [amount, setAmount] = useState(b.price > 0 ? String(b.price).replace(".", ",") : "");
  const [status, setStatus] = useState(/** @type {'paye'|'en_attente'} */ ("paye"));
  const [label, setLabel] = useState("");
  const n = parseNum(amount);
  const ok = n !== null && Number.isFinite(n) && n > 0 && n <= 100000;
  const first = client.firstName || "ton élève";
  const save = () => {
    if (!ok) return;
    const t = Date.now();
    const token = store.update(`Paiement ajouté pour ${first}`, x => addPayment(x, { clientId: client.id, amount: n, status, label: label.trim() || undefined }, t));
    if (!token) { toast("Ce paiement n'a pas pu être ajouté.", { tone: "danger" }); return; }
    haptic("success");
    toast(`Paiement de ${eur(/** @type {number} */ (n))} ajouté.`, { tone: "ok", undo: () => store.revert(token) });
    onClose();
  };
  return html`<${Sheet} open=${true} onClose=${onClose} title="Ajouter un paiement"
      footer=${html`<${Button} kind="secondary" onClick=${onClose}>Annuler<//><${Button} kind="primary" icon="check" disabled=${!ok} onClick=${save}>Ajouter<//>`}>
    <div class="stack ca-scope" style="--gap:14px">
      <${Field} label="Montant (€)" error=${amount && !ok ? "Indique un montant, par exemple 60 ou 59,90." : null}>
        <${Input} value=${amount} onInput=${setAmount} inputMode="decimal" placeholder="60" label="Montant en euros" onEnter=${save} autoFocus=${true} />
      <//>
      <${Field} label="Libellé (facultatif)" hint=${`Daté d'aujourd'hui, ${fmtShort(todayOf(client, now))}.`}>
        <${Input} value=${label} onInput=${setLabel} placeholder="Séance du 12 déc., forfait 10 séances…" maxLength=${80} label="Libellé du paiement" />
      <//>
      <${Segmented} label="Statut" value=${status} onChange=${(/** @type {'paye'|'en_attente'} */ v) => setStatus(v)}
        options=${[{ value: "paye", label: "Déjà payé", icon: "circle-check" }, { value: "en_attente", label: "En attente", icon: "clock" }]} />
    </div>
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
