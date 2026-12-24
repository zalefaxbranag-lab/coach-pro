// @ts-check
/* Fiche élève, onglet « Infos » : qui est cette personne, en lignes. Son numéro, son objectif et son suivi se lisent d'emblée et se
   corrigent au toucher ; santé, repas, habitudes, paiements et notes privées ouvrent chacun leur page. */
import { html, useMemo } from "../../lib/html.js";
import { cap, joinFr } from "../../lib/format.js";
import { showPhone, telHref, phoneOf } from "../../lib/phone.js";
import { clearanceWait, coachPainDays, daysOf, habitsOf, nutritionModeOf, painsNow, rulesOf, todayOf } from "../../engine/index.js";
import { talkPending } from "../../domain/health.js";
import { zoneLabel } from "../../domain/zones.js";
import { Icon } from "../../ui/icons.js";
import { Line } from "./client-today.js";
import { NUTRITION_CHOICES, moneySay } from "./client-admin.js";
import { minuteOf } from "./queue-data.js";
import { FORMAT_LABEL, LEVEL_LABEL, extraTags, firstWords, monthYear } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** Une ligne : sa phrase, et sa couleur quand elle demande un regard. @typedef {{ text: string, tone?: "danger"|"warn"|"neutral" }} Say */

/**
 * Sa santé en une phrase, le plus important d'abord : un feu vert attendu, des réponses à voir ensemble, une douleur en cours, une zone à
 * ménager. `away` : ses réponses restent sur son téléphone.
 * @param {World} w @param {Client} client @param {number} now @param {boolean} away @returns {Say}
 */
export function healthSay(w, client, now, away) {
  const h = client.health || /** @type {any} */ ({}), days = daysOf(w, client.id), today = todayOf(client, now);
  if (clearanceWait(client, days)) return { text: "Feu vert d'un médecin attendu", tone: "danger" };
  if (h.flagged && !h.coachAck) return { text: "Réponses au questionnaire à voir ensemble", tone: "danger" };
  if (talkPending(h).length) return { text: "Avis d'un professionnel de santé attendu", tone: "warn" };
  const pain = painsNow(coachPainDays(client, days, rulesOf(w, client.id).painThreshold), today)[0], zones = Array.isArray(h.zones) ? h.zones : [];
  if (pain) return { text: `Douleur en cours : ${zoneLabel(pain.zone).toLowerCase()}, ${pain.score}/10`, tone: "warn" };
  if (zones.length) return { text: `À ménager : ${joinFr(zones.map((/** @type {{ zone: string }} */ z) => zoneLabel(z.zone).toLowerCase()))}` };
  if (!h.date) return { text: away ? "Ses réponses sont sur son téléphone" : "Questionnaire pas encore rempli" };
  return { text: h.flagged ? "Réponses vues ensemble" : "Rien à signaler" };
}

/**
 * @param {{ w: World, client: Client, now: number, who: string, waiting: boolean, away: boolean, notShared: string, onEdit: () => void, onPage: (page: string) => void }} props
 */
export function InfosTab({ w, client, now, who, waiting, away, notShared, onEdit, onPage }) {
  const tel = phoneOf(client), k = minuteOf(now), habits = habitsOf(client), mode = nutritionModeOf(client);
  const health = useMemo(() => healthSay(w, client, now, away), [w, client.id, k, away]), money = useMemo(() => moneySay(w, client, now), [w, client.id, k]);
  const since = client.since && !waiting ? monthYear(client.since) : "";
  const suivi = [`Niveau ${LEVEL_LABEL[client.level] || "Essentiel"}`, (FORMAT_LABEL[client.format || ""] || "").toLowerCase(), since ? `depuis ${since}` : "", ...extraTags(client).map(t => (/^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t))].filter(Boolean).join(", ");
  const note = [...(client.notes || [])].filter(n => n && typeof n.text === "string").sort((a, b) => b.at - a.at)[0];
  const food = NUTRITION_CHOICES.find(c => c.value === mode) || NUTRITION_CHOICES[0];
  return html`<div class="ca-tabbody">
    <ul class="list">
      ${tel ? html`<${Line} icon="phone" title="Téléphone" sub=${showPhone(tel)} href=${telHref(tel)} label=${`Appeler ${who}`} />` : html`<${Line} icon="phone" title="Téléphone" sub="Ajouter son numéro" onClick=${onEdit} />`}
      <${Line} icon="target" title="Objectif" sub=${(client.goal && client.goal.label) || "Noter son objectif"} onClick=${onEdit} />
      <${Line} icon="user" title="Son suivi" sub=${suivi} onClick=${onEdit} />
    </ul>
    <ul class="list">
      <${Line} icon="heart" tone=${health.tone || "neutral"} title="Santé" sub=${health.text} onClick=${() => onPage("sante")} />
      <${Line} icon="utensils" title="Repas" sub=${mode === "aucune" ? food.label : food.sub} onClick=${() => onPage("nutrition")} />
      <${Line} icon="circle-check" title="Habitudes" sub=${habits.length ? cap(joinFr(habits.map(h => h.toLowerCase()))) : "Aucune pour l'instant"} onClick=${() => onPage("habitudes")} />
      <${Line} icon="euro" tone=${money.tone || "neutral"} title="Formule et paiements" sub=${money.text} onClick=${() => onPage("activite")} />
      <${Line} icon="notebook-pen" title="Notes privées" sub=${note ? firstWords(note.text, 60).short : "Visibles par toi seulement"} onClick=${() => onPage("notes")} />
    </ul>
    ${notShared && html`<p class="small muted ca-private"><${Icon} name="lock" /><span>${notShared}</span></p>`}
  </div>`;
}
