// @ts-check
/**
 * Dictée : ce que l'élève lit. Les raisons de refus du validateur (src/ai/actions.js) sont écrites pour le code
 * (« type d'action inconnu », « séries hors limites ») ; ici, elles deviennent des mots simples, à lire après
 * « Pas compris : ». Et l'ordre d'affichage suit la journée : séance, forme, pesée, repas, habitudes, messages.
 * Pur, sans navigateur.
 */
import { cleanText } from "../../lib/format.js";

/** @typedef {import("../../lib/types.js").Action} Action */

const RANK = { serie: 0, seance_faite: 1, forme: 2, poids: 3, repas: 4, habitude: 5, note_coach: 6 };

/**
 * Trie les actions pour l'aperçu et l'application (tri stable : deux séries gardent l'ordre dicté, et la fin de
 * séance passe après les séries).
 * @param {Action[]} actions @returns {Action[]}
 */
export function byKind(actions) {
  const rank = (/** @type {any} */ a) => (a && a.type in RANK ? RANK[/** @type {keyof typeof RANK} */ (a.type)] : 9);
  return (Array.isArray(actions) ? actions : [])
    .map((a, i) => ({ a, i }))
    .sort((p, q) => rank(p.a) - rank(q.a) || p.i - q.i)
    .map(p => p.a);
}

/**
 * Ce qui n'a pas été compris, dit simplement ; se lit après « Pas compris : ». Chaîne vide : rien à montrer.
 * Le texte venu de l'IA (nom d'exercice, mot dicté) reste du texte, coupé à 60 caractères.
 * @param {{ raw?: unknown, why?: unknown }} r @returns {string}
 */
export function unclear(r) {
  const why = typeof (r && r.why) === "string" ? String(r.why).trim() : "";
  const raw = r && r.raw && typeof r.raw === "object" ? /** @type {Record<string, unknown>} */ (r.raw) : {};
  const said = [raw.text, raw.label, raw.exercise, raw.name].find(v => typeof v === "string" && v.trim());
  const quote = typeof said === "string" ? `« ${cleanText(said, 60)} »` : "";
  const m = /^(.+) : (.+) hors limites$/.exec(why);
  if (m) return `${m[1]} (${m[2]} à vérifier)`;
  const n = /^(.+) : aucune répétition/.exec(why);
  if (n) return `${n[1]} (répétitions ou durée ?)`;
  if (why === "exercice manquant") return "une série sans nom d'exercice";
  if (/^douleur : zone/.test(why)) return "l'endroit de la douleur";
  if (/^douleur : note/.test(why)) return "la note de la douleur (0 à 10)";
  if (/^effort/.test(why)) return "la note d'effort (1 à 10)";
  if (/^heures de sommeil/.test(why)) return "tes heures de sommeil";
  if (/^sommeil/.test(why)) return "ton sommeil";
  if (/^énergie/.test(why)) return "ton énergie";
  if (/^forme/.test(why)) return "ta forme";
  if (/^repas/.test(why)) return "le repas";
  if (/^calories/.test(why)) return "les calories du repas";
  if (/^protéines/.test(why)) return "les protéines du repas";
  if (/^poids/.test(why)) return "la pesée (poids à vérifier)";
  if (/^habitude inconnue/.test(why)) {
    // Les habitudes ont pour identifiant leur libellé (dictation-ctx.js) : l'id renvoyé est ce que l'IA a cru entendre.
    const h = typeof raw.id === "string" && raw.id.trim() ? `« ${cleanText(raw.id, 60)} »` : quote;
    return h ? `${h} (pas dans tes habitudes)` : "une habitude (pas dans ta liste)";
  }
  if (/^habitude/.test(why)) return "une habitude : faite ou pas ?";
  if (/^message vide/.test(why)) return "";
  if (/^trop d'actions/.test(why)) return "la fin (trop de choses d'un coup : dicte la suite à part)";
  if (/^pas de coach/.test(why)) return "le message pour un coach (en solo, rien n'est envoyé)";
  return quote || "une partie de ton texte";
}

/**
 * Lignes « Pas compris » sans doublons, dans l'ordre.
 * @param {{ raw?: unknown, why?: unknown }[]} rejected @returns {string[]}
 */
export function unclearLines(rejected) {
  return [...new Set((Array.isArray(rejected) ? rejected : []).map(unclear).filter(Boolean))];
}
