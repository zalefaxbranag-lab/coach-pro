// @ts-check
/* Ce que le coach reçoit vraiment de ce téléphone. En V1, rien ne passe d'un appareil à l'autre : sur le téléphone
   d'un élève invité (monde `inv-…`), le coach ne reçoit ni message, ni séance, ni douleur, ni alerte. L'app ne dit
   donc jamais « Envoyé », « est au courant » ou « Alerte envoyée » là où rien ne part : elle dit de prévenir le coach
   soi-même. Dans la démo partagée (coach et élève sur le même appareil), tout arrive vraiment. En solo, pas de coach :
   aucune de ces phrases. */
import { coachOnDevice } from "../shared/spaces.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */

/** Le coach reçoit-il ce que l'élève note ici ? @param {World|null|undefined} w */
export const coachReceives = w => coachOnDevice(w);

/** Téléphone d'un élève qui a un coach, mais d'où rien ne lui parvient (lien d'invitation). @param {World|null|undefined} w */
export const coachUnreached = w => !!(w && w.coach) && !coachOnDevice(w);

/**
 * À dire là où l'app laisserait croire que le coach est prévenu ; vide quand il l'est vraiment (ou en solo).
 * @param {World|null|undefined} w @param {string} name
 */
export function notReceivedLine(w, name) {
  return coachUnreached(w) ? `Démo${NB}: ${name} ne reçoit pas ce que tu notes sur ce téléphone. Préviens ${name} toi-même (SMS ou appel).` : "";
}

/** « {coach} est au courant » seulement quand c'est vrai. @param {World|null|undefined} w @param {string} name */
export function awareLine(w, name) {
  if (coachReceives(w)) return `${name} est au courant.`;
  return notReceivedLine(w, name);
}

/** Après une alerte (douleur forte, malaise) : partie pour de vrai, ou à transmettre soi-même. @param {World|null|undefined} w @param {string} name */
export function alertLine(w, name) {
  if (coachReceives(w)) return `Alerte envoyée à ${name}.`;
  return coachUnreached(w) ? `Démo${NB}: cette alerte ne part pas de ce téléphone. Préviens ${name} toi-même (SMS ou appel).` : "";
}

/** Étiquette d'un message de l'élève dans le fil. @param {World|null|undefined} w */
export const sentLabel = w => (coachUnreached(w) ? "Gardé sur ce téléphone" : "Envoyé");
