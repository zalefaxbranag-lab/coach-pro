// @ts-check
/* « Règles pour Nadia » (CP-31) : dans la fiche, le coach garde les règles de « Ma façon de coacher » ou en fixe
   d'autres pour cet élève seul (seuil de douleur, montée des charges, séance manquée, version courte). Choisir la même valeur que ses
   règles générales efface la règle propre : l'élève suit de nouveau les règles du coach, même si elles changent ensuite.
   Chaque changement s'annule depuis le toast. Un seuil de douleur changé ne vaut que pour la suite, et l'élève le lit dans le fil
   (VC-08, engine/seuil.js). */
import { html } from "../../lib/html.js";
import { store } from "../../lib/store.js";
import * as E from "../../engine/index.js";
import { Segmented, Stepper, Button } from "../../ui/components.js";
import { useToast } from "../../ui/screen.js";
import { cap, plural } from "../../lib/format.js";
import { nb } from "./activity-data.js";
import { awayTail } from "./away.js";

/** @typedef {import("../../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../../lib/types.js").ClientRules} ClientRules */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */

const MISSED_LBL = { decaler: "décaler", sauter: "sauter", rattraper_weekend: "rattraper le week-end" };

/**
 * Phrases de la carte (exportées pour les tests) : ce que chaque règle fait pour cet élève ; une règle à part le dit, avec celle du coach.
 * `away` : son app est sur un autre téléphone, aucune carte ne peut arriver (RC-06).
 * @param {CoachRules} r règles de l'élève @param {CoachRules} base règles du coach @param {string} first @param {boolean} [away]
 */
export function clientRuleTexts(r, base, first, away = false) {
  const mine = (/** @type {boolean} */ same, /** @type {string} */ txt) => (same ? "" : ` Pour ${first} seulement (tes règles : ${txt}).`);
  return {
    pain: nb(`À partir de ${r.painThreshold}/10, sa séance passe en mode prudent${away ? " et l'exercice qui sollicite la zone est remplacé. En démo, tu n'en reçois rien : prends de ses nouvelles." : ", l'exercice qui sollicite la zone est remplacé, et « Aujourd'hui » te prévient."}${mine(r.painThreshold === base.painThreshold, `${base.painThreshold}/10`)} Un seuil changé ne vaut que pour la suite.`),
    auto: nb(`${r.autoProgression ? "Quand ta règle de progression est remplie, sa charge monte d'elle-même." : "Chaque hausse de charge t'est proposée dans « Aujourd'hui » : rien ne bouge sans ton accord."}${mine(r.autoProgression === base.autoProgression, base.autoProgression ? "automatique" : "avec ton accord")}`),
    missed: nb(mine(r.missed === base.missed, MISSED_LBL[base.missed]).trim()),
    short: nb(`${r.short ? `Peu de temps ? Sa séance du jour peut se faire en 20 min au plus. ${away ? "En démo, tu n'en vois rien d'ici." : "Tu la vois « en version courte »."}` : "Pas de version courte : la séance entière, ou arrêtée en route."}${mine(r.short === base.short, base.short ? "permise" : "non")}`),
  };
}

/**
 * Seuil de douleur changé : qui le lit dans son fil, et sur quels téléphones il n'arrive pas, d'après ce que le moteur vient d'écrire
 * (`thresholdTold`) ; « » pour une autre règle, ou un seuil revenu où il était. @param {World} before @param {World} after
 */
export function readBy(before, after) {
  const ids = E.thresholdTold(before, after), near = ids.filter(id => !E.studentAway(after, E.clientOf(after, id)));
  const one = near.length === 1 ? cap(E.shownName(after, /** @type {Client} */ (E.clientOf(after, near[0]))) || "ton élève") : "";
  return [one ? `${one} le lit dans vos messages.` : near.length ? `${plural(near.length, (after.coach && after.coach.word) || "élève")} le lisent dans leurs messages.` : "", awayTail(after, ids)].filter(Boolean).join(" ");
}

/** Ses règles à part, en une phrase : « Les mêmes que pour tout le monde », « 1 règle à part ». @param {World} w @param {Client} client */
export function rulesSay(w, client) {
  const base = E.rulesOf(w), r = E.rulesOf(w, client.id);
  const n = client.rules ? [r.painThreshold !== base.painThreshold, r.autoProgression !== base.autoProgression, r.missed !== base.missed, r.short !== base.short].filter(Boolean).length : 0;
  return n ? `${plural(n, "règle")} à part, le reste comme ta façon de coacher` : "Les mêmes que ta façon de coacher";
}

/** @param {{ w: World, client: Client }} props */
export function ClientRulesCard({ w, client }) {
  const toast = useToast();
  const first = client.firstName || "ton élève";
  const base = E.rulesOf(w);
  const r = E.rulesOf(w, client.id);
  const own = !!client.rules && (r.painThreshold !== base.painThreshold || r.autoProgression !== base.autoProgression || r.missed !== base.missed || r.short !== base.short);
  const t = clientRuleTexts(r, base, first, E.studentAway(w, client));
  /** @param {Record<string, any>|null} patch @param {string} msg @param {string} [more] la suite du toast */
  const change = (patch, msg, more = "") => {
    const now = Date.now(), before = store.get();
    const token = store.update(`Règles ${E.deNom(first)} : ${msg}`, x => E.updateClient(x, { clientId: client.id, patch: { rules: patch } }, now));
    if (!token) return;
    toast(nb([msg, more, readBy(before, token)].filter(Boolean).join(" ")), { tone: "ok", undo: () => store.revert(token) });
  };
  /** Même valeur que la règle du coach : la règle propre s'efface. @param {keyof ClientRules} k @param {any} v */
  const val = (k, v) => (v === /** @type {any} */ (base)[k] ? null : v);
  return html`<section class="stack" style="--gap:8px" aria-label=${`Règles pour ${first}`}>
    <div class="between">
      <span class="small sub">${rulesSay(w, client)}.</span>
      ${own && html`<${Button} kind="ghost" size="s" icon="rotate-ccw" onClick=${() => change(null, `${first} suit de nouveau tes règles.`, r.painThreshold === base.painThreshold ? "" : `Seuil de douleur : ${base.painThreshold}/10.`)}>Mes règles<//>`}
    </div>
    <div class="card cc-rules">
      <div class="cc-rule">
        <div class="strong">Seuil de douleur</div>
        <div class="cc-rule-step">
          <${Stepper} label=${`Seuil de douleur pour ${first}, sur 10`} value=${r.painThreshold} min=${1} max=${10} step=${1} decimals=${0} unit="/10"
            onChange=${(/** @type {number|null} */ v) => {
              if (v == null || Math.round(v) === r.painThreshold) return;
              const n = Math.round(v);
              change({ painThreshold: val("painThreshold", n) }, n === base.painThreshold ? `Seuil ${E.deNom(first)} : ${n}/10, comme tes règles.` : `Seuil de douleur ${E.deNom(first)} : ${n}/10.`);
            }} />
        </div>
        <p class="small cc-rule-text" aria-live="polite">${t.pain}</p>
      </div>
      <div class="cc-rule">
        <div class="strong">Montée des charges</div>
        <${Segmented} label=${`Montée des charges pour ${first}`} value=${r.autoProgression}
          options=${[{ value: true, label: "Automatique" }, { value: false, label: "Mon accord" }]}
          onChange=${(/** @type {boolean} */ v) => change({ autoProgression: val("autoProgression", v) },
            v ? `Les hausses de charge ${E.deNom(first)} s'appliquent seules.` : `Les hausses de charge ${E.deNom(first)} te seront proposées.`)} />
        <p class="small cc-rule-text" aria-live="polite">${t.auto}</p>
      </div>
      <div class="cc-rule">
        <div class="strong">Séance manquée</div>
        <${Segmented} label=${`Séance manquée pour ${first}`} value=${r.missed}
          options=${[{ value: "decaler", label: "Décaler" }, { value: "sauter", label: "Sauter" }, { value: "rattraper_weekend", label: "Rattraper" }]}
          onChange=${(/** @type {CoachRules['missed']} */ v) => change({ missed: val("missed", v) }, `Séance manquée ${E.deNom(first)} : ${MISSED_LBL[v]}.`)} />
        ${t.missed && html`<p class="small cc-rule-text" aria-live="polite">${t.missed}</p>`}
      </div>
      <div class="cc-rule">
        <div class="strong">Version courte</div>
        <${Segmented} label=${`Version courte pour ${first}`} value=${r.short}
          options=${[{ value: true, label: "Permise" }, { value: false, label: "Non" }]}
          onChange=${(/** @type {boolean} */ v) => change({ short: val("short", v) }, v ? `Version courte permise pour ${first}.` : `Pas de version courte pour ${first}.`)} />
        <p class="small cc-rule-text" aria-live="polite">${t.short}</p>
      </div>
    </div>
  </section>`;
}
