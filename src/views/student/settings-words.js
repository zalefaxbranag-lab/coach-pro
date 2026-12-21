// @ts-check
/* Petits mots partagés par les écrans du lot (Moi, santé, cycle, accueils) : accords, mois, chrono, niveaux.
   Pur : aucun DOM, aucune horloge. */

/** @typedef {import("../../lib/types.js").Level} Level */

/**
 * Accord selon le sexe déclaré : F → féminin, M → masculin, sinon forme inclusive courte (« Prêt·e »).
 * @param {string|undefined} sex @param {string} m @param {string} f @param {string} x
 */
export const agree = (sex, m, f, x) => (sex === "F" ? f : sex === "M" ? m : x);

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/**
 * « septembre » (même année qu'aujourd'hui) ou « septembre 2025 ». Vide si la date est illisible.
 * @param {string|undefined} key AAAA-MM-JJ @param {string} today AAAA-MM-JJ
 */
export function monthText(key, today) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return "";
  const m = MOIS[Number(key.slice(5, 7)) - 1];
  if (!m) return "";
  return key.slice(0, 4) === String(today).slice(0, 4) ? m : `${m} ${key.slice(0, 4)}`;
}

/**
 * Première lettre en minuscule (« Perte de poids » → « perte de poids »), sauf sigle (« RIR »).
 * @param {string} s
 */
export function lowerFirst(s) {
  if (!s) return s;
  if (s.length > 1 && /[A-ZÀ-Ý]/.test(s[1])) return s;
  return s[0].toLowerCase() + s.slice(1);
}

/** Chrono lisible : « 23 s », « 1 min 05 ». @param {number} sec */
export function fmtChrono(sec) {
  const s = Math.max(1, Math.round(Number.isFinite(sec) ? sec : 1));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m} min ${String(r).padStart(2, "0")}` : `${m} min`;
}

/** Nom des niveaux de suivi. @type {Record<Level, string>} */
export const LEVEL_NAME = { essentiel: "Essentiel", complet: "Complet", expert: "Expert" };

/**
 * Ce que chaque niveau montre, en une phrase : exactement ce que le coach lit en invitant (LEVEL_INFO, invite-data.js,
 * EQ-30). Les repas sont un réglage à part (le coach choisit), jamais promis par le niveau.
 * @type {Record<Level, string>}
 */
export const LEVEL_TEXT = {
  essentiel: "Le plus simple : ta séance guidée, ton ressenti en mots, ta forme du jour et tes progrès.",
  complet: "En plus de l'essentiel : la raison de chaque charge, la dernière fois, les repos, l'effort sur 10 et ton poids.",
  expert: "Tout le détail : en plus du niveau Complet, les répétitions en réserve (RIR) à chaque série et le tonnage de chaque séance.",
};

/** Espace insécable, pour qu'un « ? » ou un « : » ne parte jamais seul à la ligne. */
export const NB = "\u00A0";
