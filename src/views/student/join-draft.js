// @ts-check
/* Brouillon de l'accueil de l'élève invité (ED-08) : prénom, réponses santé, zones, partage et étape, gardés sur ce
   téléphone (localStorage « elan1.join-draft ») pendant l'accueil, pour qu'un rechargement, un « retour » ou le lien
   rouvert ne fassent rien perdre. Jamais dans un lien ; effacé à la fin de l'accueil et quand une invitation neuve
   s'installe ; oublié au bout de 7 jours. Relecture pure et stricte (`draftFrom`). */
import { LS_PREFIX } from "../../config.js";
import { HEALTH_IDS, UNSURE, healthWords, isAnswered } from "../../domain/health.js";
import { CARE_ZONES } from "../../domain/zones.js";
import { clean } from "../../lib/format.js";
import { TOGGLE_SCOPES } from "./privacy-scopes.js";

/** @typedef {import("../../domain/health.js").HealthForm} HealthForm */
/**
 * @typedef {{ clientId: string, step: number, name: string, answers: HealthForm, zones: string[],
 *   words?: Record<string, string>, share: Record<string, boolean>, cycle?: boolean, at: number }} JoinDraft
 * share : seulement les choix faits (les autres suivent le réglage par défaut). words : ses précisions sous un « oui ». cycle : suivi allumé.
 */

const DRAFT_KEY = `${LS_PREFIX}join-draft`;
/** Étapes de l'accueil : 0 Bienvenue, 1 prénom, 2 santé, 3 partage, 4 c'est parti. */
export const JOIN_LAST = 4;
/** Un brouillon plus vieux repart de zéro. */
export const DRAFT_DAYS = 7;
const DAY_MS = 86_400_000;

/**
 * Brouillon relu (pur) : celui de CET élève, de moins de 7 jours, valeurs nettoyées (questions connues, réponses
 * oui / non / « je ne sais pas », zones connues, partage en vrai/faux) ; sinon null.
 * @param {unknown} raw @param {string} clientId @param {number} now @returns {JoinDraft|null}
 */
export function draftFrom(raw, clientId, now) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const d = /** @type {any} */ (raw);
  if (typeof clientId !== "string" || !clientId || d.clientId !== clientId) return null;
  if (!Number.isFinite(d.at) || d.at > now + 60_000 || now - d.at > DRAFT_DAYS * DAY_MS) return null;
  /** @type {HealthForm} */
  const answers = {};
  const a = d.answers && typeof d.answers === "object" ? d.answers : {};
  for (const id of HEALTH_IDS) if (a[id] === true || a[id] === false || a[id] === UNSURE) answers[id] = a[id];
  // Zones connues, et « Je ne sais pas où » (NC-02).
  const known = new Set([...CARE_ZONES.map(z => z.id), UNSURE]);
  const zones = Array.isArray(d.zones) ? [...new Set(d.zones.filter((/** @type {unknown} */ z) => typeof z === "string" && known.has(z)))] : [];
  /** @type {Record<string, boolean>} */
  const share = {};
  const s = d.share && typeof d.share === "object" ? d.share : {};
  for (const k of TOGGLE_SCOPES) if (typeof s[k] === "boolean") share[k] = s[k];
  const step = Number.isInteger(d.step) ? Math.max(0, Math.min(JOIN_LAST, d.step)) : 0;
  const name = typeof d.name === "string" ? d.name.slice(0, 40) : "";
  return { clientId, step, name, answers, zones: /** @type {string[]} */ (zones), words: healthWords(d.words, answers), share, ...(d.cycle === true ? { cycle: true } : {}), at: d.at };
}

/**
 * Étape où se placer (pur) : celle demandée, sans sauter une étape à remplir : le prénom avant la santé, les 7
 * réponses avant le partage.
 * @param {unknown} want @param {{ name: string, answers: HealthForm }} s
 */
export function joinStepFor(want, { name, answers }) {
  const n = typeof want === "number" && Number.isInteger(want) ? Math.max(0, Math.min(JOIN_LAST, want)) : 0;
  if (n >= 2 && !clean(name, 40)) return 1;
  if (n >= 3 && !HEALTH_IDS.every(id => isAnswered(answers ? answers[id] : undefined))) return 2;
  return n;
}

/** Brouillon de cet élève sur ce téléphone, ou null. @param {string} clientId @param {number} [now] */
export function readJoinDraft(clientId, now = Date.now()) {
  try { return draftFrom(JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"), clientId, now); } catch { return null; }
}

/** @param {JoinDraft} d */
export function saveJoinDraft(d) {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* stockage refusé : l'accueil reste en mémoire */ }
}

/** Fin de l'accueil, invitation neuve, « Effacer et recommencer » : plus de brouillon. */
export function clearJoinDraft() {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* rien */ }
}
