// @ts-check
/* Ce que le coach reçoit vraiment de ce téléphone. En V1, rien ne passe d'un appareil à l'autre : sur le téléphone
   d'un élève invité (monde `inv-…`), le coach ne reçoit ni message, ni séance, ni douleur, ni alerte. L'app ne dit
   donc jamais « Envoyé », « est au courant » ou « Alerte envoyée » là où rien ne part : elle dit de prévenir le coach
   soi-même. Dans la démo partagée (coach et élève sur le même appareil), tout arrive vraiment. En solo, pas de coach :
   aucune de ces phrases. */
import { coachOnDevice } from "../shared/spaces.js";
import { phoneOf } from "../../lib/phone.js";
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

/* ---------- Prévenir le coach soi-même (SMS, WhatsApp) : le message est déjà écrit ---------- */

/** Comment le message part : la conversation s'ouvre à son numéro s'il l'a donné, sinon l'élève choisit le contact. @param {World|null|undefined} w @param {string} name */
export const sendItSelf = (w, name) => (phoneOf(w && w.coach)
  ? `Envoie-lui ce message toi-même${NB}: il s'ouvre à son numéro, déjà écrit.`
  : `Envoie-lui ce message toi-même${NB}: tu choisis ${name} dans tes contacts.`);

const GREETS = /^(bonjour|bonsoir|salut|coucou|hello|hey|yo)\b/i;

/** « Bonjour Léa, c'est Nadia. » @param {string} coach @param {string} [first] */
export const greet = (coach, first) => `Bonjour ${coach}${first ? `, c'est ${first}` : ""}.`;

/**
 * Message à envoyer soi-même au coach : la salutation, puis le texte de l'élève tel quel (sans seconde salutation s'il
 * salue déjà). Sans texte : la salutation seule, suivie d'un espace pour écrire la suite.
 * @param {string} coach @param {string} [first] @param {string} [text]
 */
export function reachText(coach, first, text = "") {
  const t = String(text || "").trim();
  if (!t) return `${greet(coach, first)} `;
  return GREETS.test(t) ? t : `${greet(coach, first)} ${t}`;
}

/** Alerte (malaise, souffle, poitrine…) : ce que l'élève a ressenti, et une demande d'appel. Les idées noires ne
 * s'écrivent pas pour l'élève : « J'ai besoin de te parler », l'élève dit le reste s'il le veut.
 * @param {string} kind @param {string} coach @param {string} [first] */
export function alertReachText(kind, coach, first) {
  const what = { coeur: "une douleur à la poitrine", rythme: "des battements de cœur inhabituels", malaise: "un malaise", respiration: "du mal à respirer", autre: "un signe qui m'inquiète" };
  const k = /** @type {Record<string, string>} */ (what)[kind];
  return k ? `${greet(coach, first)} J'ai eu ${k}. Peux-tu m'appeler ?` : `${greet(coach, first)} J'ai besoin de te parler. Peux-tu m'appeler ?`;
}

/** Douleur notée pendant une séance. @param {string} coach @param {string|undefined} first
 * @param {{ where: string, score: number, session?: string, note?: string, stopped?: boolean }} p */
export function painReachText(coach, first, { where, score, session, note, stopped }) {
  const during = session ? `Pendant ma séance (${session})` : "Pendant ma séance";
  const n = String(note || "").trim();
  return `${greet(coach, first)} ${during}, j'ai eu mal ${where} : ${score}/10.${stopped ? " J'ai arrêté la séance." : ""}${n ? ` ${n}` : ""}`;
}
