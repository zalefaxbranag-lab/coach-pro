// @ts-check
/* Moi › Mes tarifs : ce que paie chaque personne suivie, par formule. Une ligne ouvre « Formule et tarif » (la même feuille
   que dans sa fiche). Dessous, dans la démo seulement, le prix d'Élan : une hypothèse, pour en parler (masquable). */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { isLinked } from "../../lib/link.js";
import { useNow } from "../../lib/store.js";
import { APP_NAME } from "../../config.js";
import { eur, plural } from "../../lib/format.js";
import { Avatar, Button, Empty, List, Row, SectionHead } from "../../ui/components.js";
import { BillingSheet } from "./client-admin.js";
import { PricingSheet, showPrices } from "./settings-pricing.js";
import { activeNowOf, nb } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Coach} Coach */

/** Les formules, dans l'ordre de la page. @type {{ id: 'mensuel'|'forfait'|'seance', title: string }[]} */
const FORMULAS = [{ id: "mensuel", title: "Par mois" }, { id: "forfait", title: "Au forfait" }, { id: "seance", title: "À la séance" }];

/**
 * Les suivis en cours (ou en pause) par formule, puis par nom ; une formule que personne n'a n'apparaît pas. Pur.
 * @param {World} w @returns {{ id: string, title: string, clients: Client[] }[]}
 */
export function pricesOf(w) {
  const name = (/** @type {Client} */ c) => `${c.firstName} ${c.lastName}`;
  const list = w.clients.filter(c => c && c.status !== "termine").sort((a, b) => name(a).localeCompare(name(b), "fr", { sensitivity: "base" }));
  return FORMULAS.map(f => ({ ...f, clients: list.filter(c => ((c.billing && c.billing.formula) || "mensuel") === f.id) })).filter(f => f.clients.length > 0);
}

/** @param {{ base: string, w: World, coach: Coach }} props */
export function PricesPage({ base, w, coach }) {
  const nav = useNav();
  const now = useNow(60000);
  const [edit, setEdit] = useState("");
  const [plans, setPlans] = useState(false);
  const word = coach.word || "élève", groups = pricesOf(w), client = w.clients.find(c => c.id === edit);
  return html`
    ${!groups.length && html`<${Empty} icon="euro" title="Pas encore de tarif" text=${nb(`Tu fixes ton prix en invitant quelqu'un.`)}
      action=${html`<${Button} kind="primary" icon="user-plus" onClick=${() => nav.go(`${base}/inviter`)}>Ajouter un ${word}<//>`} />`}
    ${groups.map(g => html`<section class="section" key=${g.id} aria-labelledby=${`cc-prix-${g.id}`}>
      <${SectionHead} id=${`cc-prix-${g.id}`} title=${g.title} />
      <${List}>${g.clients.map(c => {
        const b = c.billing || /** @type {any} */ ({}), name = `${c.firstName} ${c.lastName}`.trim(), price = b.price > 0 ? eur(b.price) : "À fixer";
        return html`<${Row} key=${c.id} avatar=${html`<${Avatar} person=${c} />`} title=${name} label=${`${name}, ${price} : changer son tarif`}
          sub=${g.id === "forfait" && b.sessionsTotal ? plural(b.sessionsTotal, "séance") : null}
          right=${html`<span class="cc-price tnum">${price}</span>`} onClick=${() => setEdit(c.id)} />`;
      })}<//>
    </section>`)}
    ${showPrices() && !isLinked(w.ns) && html`<section class="section" aria-labelledby="cc-prix-elan">
      <${SectionHead} id="cc-prix-elan" title="Et pour toi" />
      <${List}><${Row} icon="euro" tone="neutral" title=${`Le prix d'${APP_NAME}`} sub="Une hypothèse : ton avis compte." onClick=${() => setPlans(true)} /><//>
    </section>`}
    ${client && html`<${BillingSheet} key=${client.id} w=${w} client=${client} now=${now} onClose=${() => setEdit("")} />`}
    <${PricingSheet} open=${plans} onClose=${() => setPlans(false)} word=${word} active=${w.clients.filter(c => activeNowOf(w, c)).length} />`;
}
