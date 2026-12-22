// @ts-check
/* Petits mots partagés par les écrans du lot (Moi, santé, cycle, accueils) : accords, mois, chrono, niveaux.
   Pur : aucun DOM, aucune horloge. */

import { TEXT_SCALE, textZoom } from "../../ui/theme.js";
import { fmtLong } from "../../lib/dates.js";

/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../engine/program-back.js").ProgramBefore} ProgramBefore */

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
  complet: "En plus de l'essentiel : la raison de chaque charge, tes dernières séries, les repos, l'effort sur 10 et ton poids.",
  expert: "Tout le détail : en plus du niveau Complet, les répétitions en réserve (RIR) à chaque série et le tonnage de chaque séance.",
};

/** Espace insécable, pour qu'un « ? » ou un « : » ne parte jamais seul à la ligne. */
export const NB = "\u00A0";

/** Sous « Revenir à « … » » (sans coach) : là où il reprend. @param {ProgramBefore} x */
export const beforeSub = x => (x.over ? "Terminé. Il revient tel quel, avec tes réglages."
  : x.week ? `Tu le reprends à la semaine ${x.week} sur ${x.weeks}, là où tu en étais.` : "Tu le reprends là où tu en étais.");

/**
 * Ce que fait le retour au programme d'avant (sans coach), dit avant de le faire : où il reprend, ce que devient celui
 * d'aujourd'hui, et la suite prévue s'il y en avait une. @param {ProgramBefore} x
 */
export function beforeText(x) {
  const r = x.replaces, nx = x.next;
  return [beforeSub(x),
    r && (r.kept ? `« ${r.name} » s'arrête, et tout ton historique est gardé.` : `« ${r.name} » s'en va${NB}: tu n'as commencé aucune séance avec.`),
    nx && nx.startsOn && `Ensuite${NB}: « ${nx.name} », dès le ${fmtLong(nx.startsOn)}.`].filter(Boolean).join(" ");
}

/**
 * Effacer ses données sur le téléphone d'un élève invité (EN-12) : le coach n'a rien reçu d'ici, rien n'existe ailleurs.
 * @param {string} coach prénom du coach (ou « ton coach »)
 */
export function wipeNothingElsewhere(coach) {
  const who = coach ? `${coach[0].toUpperCase()}${coach.slice(1)}` : "Ton coach";
  return `${who} n'a rien reçu de ce téléphone${NB}: ce que tu effaces ici disparaît pour de bon. Pour pouvoir y revenir, fais d'abord une sauvegarde.`;
}

/**
 * Sous « Taille du texte » (Moi → Affichage), quand l'écran est trop étroit pour tout agrandir (P2-6, EN-18) : ce qui se
 * passe vraiment. Les textes à lire (consignes, fiches, cartes) prennent toujours la taille choisie (`readZoom`, theme.js) ;
 * le reste de l'écran grandit moins, ou pas du tout à 320 px. Vide si l'écran entier prend la taille choisie, à 5 % près
 * (une différence qui ne se voit pas).
 * @param {string} pref « normale », « grande » ou « tres-grande » @param {number} width largeur de la fenêtre (px CSS)
 */
export function textSizeNote(pref, width) {
  const want = TEXT_SCALE[/** @type {'grande'} */ (pref)] || 1;
  const z = textZoom(pref, width);
  if (want - z <= 0.05) return "";
  if (z <= 1) return `Ton écran est étroit${NB}: les textes à lire (consignes, fiches, cartes) grandissent${NB}; les titres, les boutons et les menus gardent leur taille, pour que tout reste affiché.`;
  return `Ton écran est étroit${NB}: les textes à lire grandissent comme demandé${NB}; le reste grandit un peu moins, pour que tout reste affiché.`;
}
