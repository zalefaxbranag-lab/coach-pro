// @ts-check
/**
 * Jour excusé (RE-12) : l'élève était malade, ou l'app lui a dit de ne pas s'entraîner (signe grave signalé, douleur forte).
 * Une seule règle, lue par l'agenda, les chiffres et les propositions : la séance prévue ce jour-là n'est jamais « pas
 * faite » ni « manquée », elle ne casse aucune série, et elle suit la règle du coach comme après un jour malade.
 */
import { activeAlertsOf } from "./alerts.js";
import { isSeverePain, painListOf } from "./readiness.js";

/** @typedef {'malade'|'alerte'|'douleur'} Excuse */
/** Pourquoi ce jour est excusé ; "" sinon. @param {import("../lib/types.js").Day|null|undefined} day @returns {Excuse|""} */
export function excusedBy(day) {
  if (!day) return "";
  if (day.sick) return "malade";
  if (activeAlertsOf(day).length) return "alerte";
  return day.readiness && painListOf(day.readiness).some(p => isSeverePain(p.score, p.note)) ? "douleur" : "";
}

/** « Tu étais malade lundi », « Repos lundi (douleur forte) », « Pas faite lundi ». @param {{ sick?:boolean, stop?:string }} e @param {string} jour */
export const missedWords = (e, jour) => (e.stop === "douleur" ? `Repos ${jour} (douleur forte)` : e.stop ? `Repos ${jour}, pour ta santé` : e.sick ? `Tu étais malade ${jour}` : `Pas faite ${jour}`);
