// @ts-check
/* Fiche élève : « Activité » (formule, séances du forfait, paiements) et « Notes » privées du coach. */
import { html, useState } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import { haptic } from "../../lib/haptics.js";
import { fmtShort, dayKey, fmtAgo } from "../../lib/dates.js";
import { eur, parseNum } from "../../lib/format.js";
import { markPaid, addPayment, addNote, removeNote, todayOf, tzOf } from "../../engine/index.js";
import { Button, IconButton, Status, ProgressBar, Field, Input, TextArea, Segmented } from "../../ui/components.js";
import { Sheet } from "../../ui/sheet.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { FORMULA_LABEL, PAY_STATUS } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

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
    const token = store.update(`Paiement de ${first} marqué payé`, x => markPaid(x, { clientId: client.id, paymentId: p.id }, Date.now()));
    if (!token) return;
    haptic("success");
    toast(`${eur(p.amount)} marqués payés.`, { tone: "ok", undo: () => store.revert(token) });
  };
  return html`<div class="stack" style="--gap:14px">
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
