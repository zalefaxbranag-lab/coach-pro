// @ts-check
/* Brouillons du coach : ce qu'il a tapé pour un élève (réponse, relance, fil de la fiche, bilan) ou pour un message à
   plusieurs reste sur cet appareil jusqu'à l'envoi, ou jusqu'à ce qu'il l'efface. Tap à côté de la feuille, geste
   retour, changement d'onglet ou rechargement : rien ne se perd. Un brouillon par sujet (clé), rangé par espace (démo,
   solo), oublié si l'espace a été recréé (autre `createdAt`) ou après 30 jours. Jamais envoyé nulle part. */
import { LS_PREFIX } from "../../config.js";

/** @typedef {import("../../lib/types.js").World} World */
/** Texte gardé, moment de la dernière frappe, et le texte du coach mis de côté avant une réécriture (`own`).
 * @typedef {{ text: string, at: number, own?: string }} Draft */

const TTL = 30 * 86400000;
const MAX_LEN = 12000; // une liste de 60 élèves collée d'un coup y tient (invite-many.js)


/** Clé du brouillon d'un élève : partagée par la file, la feuille Répondre et le fil de sa fiche. @param {string} clientId */
export const replyKey = clientId => `msg.${clientId}`;
/** Clé du brouillon d'un bilan (réponse au bilan d'une semaine). @param {string} checkinId */
export const bilanKey = checkinId => `bilan.${checkinId}`;
/** Clé du message à plusieurs. */
export const GROUP_KEY = "groupe";

/**
 * Brouillon gardé, ou null (rien, illisible, autre espace, trop vieux, stockage refusé).
 * @param {World|null|undefined} w @param {string} key @param {number} [now] @returns {Draft|null}
 */
export function loadDraft(w, key, now = Date.now()) {
  if (!w || !key) return null;
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}brouillon.${w.ns || "solo"}.${key}`);
    if (!raw) return null;
    const d = JSON.parse(raw);
    const ok = d && typeof d.text === "string" && d.text.trim() !== "" && typeof d.at === "number" && d.of === w.createdAt && now - d.at < TTL;
    if (!ok) { localStorage.removeItem(`${LS_PREFIX}brouillon.${w.ns || "solo"}.${key}`); return null; }
    /** @type {Draft} */
    const out = { text: d.text, at: d.at };
    if (typeof d.own === "string" && d.own.trim()) out.own = d.own;
    return out;
  } catch {
    return null;
  }
}

/**
 * Garde le texte (vide : efface le brouillon). `own` : le texte du coach mis de côté avant une réécriture.
 * @param {World|null|undefined} w @param {string} key @param {string} text @param {{ own?: string, now?: number }} [o]
 */
export function saveDraft(w, key, text, o = {}) {
  if (!w || !key) return;
  try {
    const own = typeof o.own === "string" && o.own.trim() ? o.own.slice(0, MAX_LEN) : undefined;
    if (!text || !text.trim()) { localStorage.removeItem(`${LS_PREFIX}brouillon.${w.ns || "solo"}.${key}`); return; }
    localStorage.setItem(`${LS_PREFIX}brouillon.${w.ns || "solo"}.${key}`, JSON.stringify({ text: text.slice(0, MAX_LEN), at: o.now ?? Date.now(), of: w.createdAt, own }));
  } catch { /* stockage plein ou refusé : le texte reste à l'écran */ }
}

/** Efface le brouillon (envoyé, ou effacé par le coach). @param {World|null|undefined} w @param {string} key */
export function clearDraft(w, key) {
  if (!w || !key) return;
  try { localStorage.removeItem(`${LS_PREFIX}brouillon.${w.ns || "solo"}.${key}`); } catch { /* stockage refusé */ }
}

/** Un brouillon attend-il ? @param {World|null|undefined} w @param {string} key */
export const hasDraft = (w, key) => !!loadDraft(w, key);
