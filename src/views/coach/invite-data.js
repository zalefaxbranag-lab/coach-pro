// @ts-check
/* Inviter un élève : valeurs par défaut intelligentes (prix habituels du coach, programme suggéré), message
   d'invitation et création en un seul changement du monde. Fonctions pures (l'heure arrive en argument). */
import * as E from "../../engine/index.js";
import { clean } from "../../lib/format.js";
import { dayKey } from "../../lib/dates.js";
import { GOALS } from "../../domain/program.js";
import { APP_NAME } from "../../config.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */
/** @typedef {'mensuel'|'forfait'|'seance'} Formula */
/** @typedef {'distance'|'presentiel'|'hybride'} Format */
/**
 * @typedef {{ firstName: string, lastName: string, goal: GoalType, level: Level, format: Format, formula: Formula,
 *   price: number, sessions: number, templateId: string }} InviteForm
 */

/** Ce que l'élève voit selon son niveau (une phrase chacun). */
export const LEVEL_INFO = /** @type {{ value: Level, label: string, sub: string }[]} */ ([
  { value: "essentiel", label: "Essentiel", sub: "La séance du jour, sa forme et votre fil. Aucun chiffre de calories." },
  { value: "complet", label: "Complet", sub: "En plus : habitudes, objectifs de calories et protéines, repas dictés." },
  { value: "expert", label: "Expert", sub: "En plus : plan de repas, RIR, tonnage et le détail de chaque décision." },
]);
const DEFAULT_PRICE = { mensuel: 100, forfait: 450, seance: 50 };
const DEFAULT_SESSIONS = 10;

/** Médiane (arrondie à 5 €) des prix que le coach pratique déjà pour une formule, sinon un prix courant. @param {World} w @param {Formula} formula */
export function usualPrice(w, formula) {
  const list = (Array.isArray(w.clients) ? w.clients : [])
    .map(c => c && c.billing)
    .filter(b => b && b.formula === formula && typeof b.price === "number" && Number.isFinite(b.price) && b.price > 0)
    .map(b => /** @type {number} */ (b.price))
    .sort((a, b) => a - b);
  if (!list.length) return DEFAULT_PRICE[formula];
  const m = list.length % 2 ? list[(list.length - 1) / 2] : (list[list.length / 2 - 1] + list[list.length / 2]) / 2;
  return Math.max(5, Math.round(m / 5) * 5);
}
/** Nombre de séances habituel des forfaits du coach. @param {World} w */
export function usualSessions(w) {
  const list = (Array.isArray(w.clients) ? w.clients : []).map(c => c && c.billing).filter(b => b && b.formula === "forfait" && Number.isInteger(b.sessionsTotal) && /** @type {number} */ (b.sessionsTotal) > 0);
  if (!list.length) return DEFAULT_SESSIONS;
  const counts = new Map();
  for (const b of list) counts.set(b.sessionsTotal, (counts.get(b.sessionsTotal) || 0) + 1);
  return /** @type {number} */ ([...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]);
}

/**
 * Programme de départ suggéré : même niveau et même objectif, sinon même niveau, sinon même objectif.
 * @param {World} w @param {Level} level @param {GoalType} goal @returns {string} id du modèle, ou ""
 */
export function suggestTemplate(w, level, goal) {
  const all = E.templatesOf(w);
  const fit = (/** @type {any} */ t) => t.level === level || t.level === "tous";
  const t = all.find(x => fit(x) && x.goal === goal) || all.find(fit) || all.find(x => x.goal === goal);
  return t ? t.id : "";
}

/** @param {GoalType} goal */
export const goalLabel = goal => (GOALS.find(g => g.id === goal) || GOALS[0]).label;

/** Formulaire de départ. @param {World} w @returns {InviteForm} */
export function initialForm(w) {
  return {
    firstName: "", lastName: "", goal: "remise_en_forme", level: "complet", format: "distance",
    formula: "mensuel", price: usualPrice(w, "mensuel"), sessions: usualSessions(w), templateId: suggestTemplate(w, "complet", "remise_en_forme"),
  };
}

/** Identifiant lisible et unique. @param {string} first @param {number} now */
export function newClientId(first, now) {
  const s = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "eleve";
  return `cli_${s}_${now.toString(36)}`;
}

/**
 * Crée l'élève invité et sa formule en un seul changement (rejouable : tout vient des arguments).
 * La première échéance est aujourd'hui (mensuel, forfait) ; à la séance, chaque séance faite est due.
 * @param {World} w @param {InviteForm} f @param {string} id @param {number} now @returns {World}
 */
export function createInvite(w, f, id, now) {
  const first = clean(f.firstName, 40);
  if (!first) return w;
  const n = E.addClient(w, {
    id, firstName: first, lastName: clean(f.lastName, 60), level: f.level, goal: { type: f.goal, label: goalLabel(f.goal) },
    format: f.format, templateId: f.templateId || undefined,
  }, now);
  if (n === w) return w;
  const c = n.clients.find(x => x.id === id) || n.clients[n.clients.length - 1];
  const today = dayKey(now, c.timezone || E.coachTzOf(n));
  const price = Number.isFinite(f.price) ? Math.min(100000, Math.max(0, Math.round(f.price * 100) / 100)) : 0;
  /** @type {any} */
  const billing = { clientId: c.id, formula: f.formula, price, start: today, nextDue: f.formula === "seance" ? null : today };
  if (f.formula === "forfait") { billing.sessionsTotal = Math.min(500, Math.max(1, Math.round(f.sessions || DEFAULT_SESSIONS))); billing.sessionsUsed = 0; }
  return E.setBilling(n, billing, now);
}

/** Message d'invitation prérempli (modifiable). @param {string} first @param {string} link */
export const inviteMessage = (first, link) => `Salut ${first} ! Je t'ai préparé ton programme sur ${APP_NAME}. Ouvre ce lien, ça prend 30 secondes : ${link}`;

/** Le message envoyé contient toujours le lien, même si le coach l'a effacé en le retouchant. @param {string} text @param {string} link */
export const withLink = (text, link) => {
  const t = text.trim();
  return !t ? link : t.includes(link) ? t : `${t}\n${link}`;
};

/** Code d'invitation lisible (6 caractères sans ambiguïté). @param {unknown} code */
export const isCode = code => typeof code === "string" && /^[A-Z2-9]{6}$/.test(code);

/** Code espacé pour la lecture : « K7M 2QP ». @param {string} code */
export const spacedCode = code => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);
