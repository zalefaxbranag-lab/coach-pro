// @ts-check
/* « Tarifs envisagés » : hypothèse de prix en cours de test, montrée aux coachs pour recueillir leur avis.
   Rien n'est facturé. La ligne d'accès peut être masquée pour une démo sans parler de prix (réglage local). */
import { html } from "../../lib/html.js";
import { LS_PREFIX } from "../../config.js";
import { eur } from "../../lib/format.js";
import { Sheet } from "../../ui/sheet.js";
import { Badge, Button, Notice } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { nb } from "./activity-data.js";

const PRICES_KEY = `${LS_PREFIX}show-prices`;
/** Afficher les tarifs dans la démo ? (oui par défaut) */
export function showPrices() { try { return localStorage.getItem(PRICES_KEY) !== "0"; } catch { return true; } }
/** @param {boolean} v */
export function setShowPrices(v) { try { localStorage.setItem(PRICES_KEY, v ? "1" : "0"); } catch { /* rien */ } }

/** Les formules envisagées (prix hors taxes, par mois). */
export const PLANS = [
  { id: "decouverte", name: "Découverte", price: 0, max: 3, line: (/** @type {string} */ words) => `Jusqu'à 3 ${words}` },
  { id: "pro", name: "Pro", price: 29, max: 30, line: (/** @type {string} */ words) => `Jusqu'à 30 ${words}` },
  { id: "proplus", name: "Pro+", price: 49, max: Infinity, line: (/** @type {string} */ words) => `Au-delà de 30 ${words}` },
];
/** Formule correspondant à un nombre d'élèves actifs. @param {number} n */
export const planFor = n => PLANS.find(p => n <= p.max) || PLANS[PLANS.length - 1];
/** Prix TTC (TVA 20 %), centimes toujours écrits : « 34,80 € ». @param {number} ht */
const ttc = ht => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.round(ht * 120) / 100)}\u00a0€`;
/** « 29 € HT/mois », « 0 € ». @param {number} price */
export const priceText = price => (price ? `${eur(price)} HT/mois` : "0 €");
/** Résumé d'une ligne : « Découverte 0 € · Pro 29 € · Pro+ 49 € HT/mois ». */
export const plansLine = () => PLANS.map((p, i) => `${p.name} ${p.price ? eur(p.price) : "0 €"}${i === PLANS.length - 1 ? " HT/mois" : ""}`.replace(/ /g, "\u00a0")).join(" · ");

/** @param {{ open: boolean, onClose: () => void, word: string, active: number }} props */
export function PricingSheet({ open, onClose, word, active }) {
  const words = `${word}s`;
  const mine = planFor(active);
  return html`<${Sheet} open=${open} onClose=${onClose} title="Tarifs envisagés"
    footer=${html`<${Button} kind="secondary" onClick=${onClose}>Fermer<//>`}>
    <div class="stack" style="--gap:14px">
      <${Notice} tone="info" icon="message-circle" title="Hypothèse de prix en cours de test">${nb("Ton avis compte : dis-nous ce qui te semble juste.")}<//>
      <div class="cc-plans" role="list" aria-label="Formules envisagées">
        ${PLANS.map(p => html`<div key=${p.id} role="listitem" class=${`cc-plan${p.id === mine.id ? " mine" : ""}`}>
          <div class="between">
            <span class="h3">${p.name}</span>
            ${p.id === mine.id && html`<${Badge} tone="accent" icon="check">Pour toi<//>`}
          </div>
          <div class="cc-plan-price"><span class="big-num">${eur(p.price)}</span>${p.price ? html`<span class="small muted"> HT/mois</span>` : null}</div>
          <div class="small">${p.line(words)}</div>
          ${p.price > 0 && html`<div class="xs muted">soit ${ttc(p.price)} TTC</div>`}
        </div>`)}
      </div>
      <ul class="cc-checks">
        ${["Tout compris : copilote IA, nutrition, couleurs, export.", `Gratuit pour tes ${words}.`, "Sans engagement."].map(t => html`<li key=${t}><${Icon} name="check" size=${18} />${nb(t)}</li>`)}
      </ul>
      <p class="small muted" style="margin:0">${nb(`${active === 0 ? `Aucun ${word} actif pour l'instant` : active === 1 ? `Avec ton ${word} actif` : `Avec tes ${active} ${words} actifs`} : formule ${mine.name}, ${priceText(mine.price)}.`)}</p>
    </div>
  <//>`;
}
