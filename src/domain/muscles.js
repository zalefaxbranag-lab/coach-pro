// @ts-check
/**
 * Les muscles qu'un exercice fait travailler : ce que montre la carte du corps (Progrès, fiche de l'élève, programme du coach).
 * Rangés par famille de mouvements, pas exercice par exercice. Le muscle visé compte une série, celui qui aide une demi-série.
 * Neuf zones, dites comme on les montre du doigt.
 */
import { getExercise } from "./exercises.js";

/** @typedef {'epaules'|'poitrine'|'dos'|'bras'|'ventre'|'fessiers'|'cuisses'|'arriere'|'mollets'} Muscle */

/** @type {Record<Muscle, string>} */
export const MUSCLES = {
  epaules: "Épaules", poitrine: "Poitrine", dos: "Dos", bras: "Bras", ventre: "Ventre",
  fessiers: "Fessiers", cuisses: "Avant des cuisses", arriere: "Arrière des cuisses", mollets: "Mollets",
};
/** Dans une phrase : « surtout le dos et les fessiers ». @type {Record<Muscle, string>} */
export const THE_MUSCLE = {
  epaules: "les épaules", poitrine: "la poitrine", dos: "le dos", bras: "les bras", ventre: "le ventre",
  fessiers: "les fessiers", cuisses: "l'avant des cuisses", arriere: "l'arrière des cuisses", mollets: "les mollets",
};

/** @type {Record<string, [Muscle, number][]>} */
const BY_PATTERN = {
  squat: [["cuisses", 1], ["fessiers", .5]],
  fente: [["cuisses", 1], ["fessiers", .5]],
  quadriceps: [["cuisses", 1]],
  charniere: [["arriere", 1], ["fessiers", 1], ["dos", .5]],
  pont: [["fessiers", 1], ["arriere", .5]],
  hanche_laterale: [["fessiers", 1]],
  ischios: [["arriere", 1]],
  mollets: [["mollets", 1]],
  poussee_horizontale: [["poitrine", 1], ["bras", .5], ["epaules", .5]],
  ecarte: [["poitrine", 1]],
  triceps: [["bras", 1]],
  biceps: [["bras", 1]],
  avant_bras: [["bras", 1]],
  poussee_verticale: [["epaules", 1], ["bras", .5]],
  elevations: [["epaules", 1]],
  arriere_epaule: [["epaules", 1], ["dos", .5]],
  trapezes: [["dos", 1]],
  tirage_horizontal: [["dos", 1], ["bras", .5]],
  tirage_vertical: [["dos", 1], ["bras", .5]],
  gainage: [["ventre", 1]],
  flexion_tronc: [["ventre", 1]],
  rotation: [["ventre", 1]],
  extension_dos: [["dos", 1], ["fessiers", .5]],
  porte: [["bras", 1], ["ventre", 1]],
  complet: [["cuisses", 1], ["epaules", 1], ["fessiers", .5]],
  pliometrie: [["cuisses", 1], ["mollets", .5]],
};
/** Ceux que leur famille raconterait mal. @type {Record<string, [Muscle, number][]>} */
const BY_ID = {
  "adduction-machine": [["cuisses", 1]],
  copenhague: [["cuisses", 1], ["ventre", 1]],
  "extension-lombaires": [["dos", 1], ["fessiers", .5]],
  "poussee-traineau": [["cuisses", 1], ["fessiers", .5]],
  "tirage-traineau": [["cuisses", 1], ["dos", .5]],
};

/** Muscles d'un exercice et leur part ; vide pour le cardio, la mobilité et la respiration. @param {string} exerciseId @returns {[Muscle, number][]} */
export function musclesOf(exerciseId) {
  const ex = getExercise(exerciseId);
  return ex ? BY_ID[ex.id] || BY_PATTERN[ex.pattern] || [] : [];
}
