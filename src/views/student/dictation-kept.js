// @ts-check
/* La dictée pas encore notée : l'aperçu en cours et le texte gardé sur le téléphone. À part de l'écran de dictée, chargé à la demande
   (ui/lazy.js) : « Aujourd'hui » rappelle « Ta dictée n'est pas encore notée » sans l'attendre. */
import { LS_PREFIX } from "../../config.js";

/** Longueur d'une dictée, au plus. */
export const DRAFT_MAX = 2000;

/* ---------- Brouillon (EQ-10) : partir sans « Tout noter » ne perd rien ---------- */
/** L'aperçu en cours (texte, analyse, cases), gardé en mémoire le temps de la visite : revenir le retrouve tel quel,
 * sans rappeler l'IA. `said` : quand le texte a été dit. @type {{ clientId: string, text: string, res: import("./dictation.js").Analysis|null, checked: boolean[], at: number, said: number }|null} */
let KEPT = null;
/** L'aperçu gardé pour cet élève, s'il n'est pas trop vieux. @param {string} clientId */
export const keptOf = clientId => (KEPT && KEPT.clientId === clientId && Date.now() - KEPT.at < DRAFT_TTL ? KEPT : null);
/** @param {typeof KEPT} v */
export const keep = v => { KEPT = v; };
/** Le texte seul survit aussi à la fermeture de l'app (iOS la ferme souvent) : clé `elan1.dictee-brouillon.<élève>`. */
const DRAFT_TTL = 18 * 3600 * 1000;
/** @param {string} clientId @returns {string} */
export function readDraft(clientId) {
  try {
    const v = JSON.parse(localStorage.getItem(`${LS_PREFIX}dictee-brouillon.${clientId}`) || "null");
    return v && typeof v.text === "string" && typeof v.at === "number" && Date.now() - v.at < DRAFT_TTL ? v.text.slice(0, DRAFT_MAX) : "";
  } catch { return ""; }
}
/** Quand le texte gardé a été dit (0 : aucun). « Bien dormi » écrit hier soir parle d'hier (VE-12). @param {string} clientId @returns {number} */
export function draftSaid(clientId) {
  try { const v = JSON.parse(localStorage.getItem(`${LS_PREFIX}dictee-brouillon.${clientId}`) || "null"); return v && readDraft(clientId) ? (typeof v.said === "number" ? v.said : v.at) : 0; } catch { return 0; }
}
/** @param {string} clientId @param {string} text @param {number} [said] */
export function writeDraft(clientId, text, said = Date.now()) {
  try {
    if (text.trim()) localStorage.setItem(`${LS_PREFIX}dictee-brouillon.${clientId}`, JSON.stringify({ text: text.slice(0, DRAFT_MAX), at: Date.now(), said }));
    else localStorage.removeItem(`${LS_PREFIX}dictee-brouillon.${clientId}`);
  } catch { /* stockage plein ou interdit : le brouillon reste en mémoire */ }
}
/** Une dictée analysée mais pas notée attend-elle cet élève ? (pour l'accueil) @param {string} clientId */
export function pendingDictation(clientId) {
  return !!(KEPT && KEPT.clientId === clientId && KEPT.res && Date.now() - KEPT.at < DRAFT_TTL) || !!readDraft(clientId);
}
/**
 * Le texte dicté qui attend cet élève (analysé ou non, jamais noté) : l'aperçu de la visite, sinon le brouillon du
 * téléphone ; "" s'il n'y en a pas. Aujourd'hui le rappelle (« Ta dictée n'est pas encore notée »).
 * @param {string} clientId @returns {string}
 */
export function pendingDictationText(clientId) {
  if (KEPT && KEPT.clientId === clientId && Date.now() - KEPT.at < DRAFT_TTL && KEPT.text.trim()) return KEPT.text;
  return readDraft(clientId);
}
/**
 * Écarter la dictée qui attend (depuis Aujourd'hui) : l'aperçu gardé et le brouillon du téléphone. Rien n'avait été
 * noté, rien ne l'est. Renvoie de quoi la remettre (le « Annuler » du toast).
 * @param {string} clientId @returns {() => void}
 */
export function dropDictation(clientId) {
  const kept = KEPT && KEPT.clientId === clientId ? KEPT : null;
  const text = pendingDictationText(clientId), said = kept ? kept.said : draftSaid(clientId);
  if (kept) KEPT = null;
  writeDraft(clientId, "");
  return () => {
    if (kept) KEPT = { ...kept, at: Date.now() };
    if (text) writeDraft(clientId, text, said || undefined);
  };
}
