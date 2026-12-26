// @ts-check
/* « Mon cycle menstruel », proposé à l'arrivée sous les sept questions santé (élève invité, ou sans coach) : facultatif, éteint, privé.
   Allumé, l'accueil demande une fois les dernières règles (today.js), puis la séance du jour suit ce qui est noté (cycle.js).
   Rien à qui a dit être un homme, ni pendant une grossesse, ni à qui suit déjà son cycle. */
import { html } from "../../lib/html.js";
import * as E from "../../engine/index.js";
import { ScopeRow } from "./privacy-rows.js";
import { scopeOf } from "./privacy-scopes.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

const SCOPE = { ...scopeOf("cycle"), title: "Mon cycle menstruel", why: "" };

/** Faut-il le proposer ? @param {Client|null|undefined} me @param {Record<string, any>|null|undefined} answers  ses réponses santé */
export const offersCycle = (me, answers) => !(me && me.sex === "M") && !(me && me.cycle && me.cycle.enabled) && !(answers && answers.grossesse === true);

/** Suivi allumé à l'arrivée : sans date, donc sans estimation, et rien pour le coach. @param {World} w @param {string} clientId @param {number} now */
export const startCycle = (w, clientId, now) => E.setCycleSettings(w, { clientId, enabled: true, regular: "nsp", showOnHome: true }, now);

/** @param {{ on: boolean, onChange: (v: boolean) => void, coach?: string|null }} p */
export function CycleOffer({ on, onChange, coach }) {
  return html`<div class="sc-scopes sc-cy-offer"><${ScopeRow} scope=${SCOPE} on=${on} onChange=${onChange} coach=${coach || ""} label="Suivre mon cycle menstruel" tone="rose"
    what=${`Facultatif${coach ? `, et ${coach} ne le voit pas` : ""}. Les jours difficiles, ta séance s'allège.`} /></div>`;
}
