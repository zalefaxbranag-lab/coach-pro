// @ts-check
/**
 * Alertes de sécurité signalées par l'élève (K1) : douleur à la poitrine, malaise, souffle difficile, idées noires,
 * autre signe inquiétant. Rangées dans `day.alerts` du jour de l'élève ; partagées avec le coach quel que soit le
 * consentement « forme » (c'est l'élève qui appuie sur le bouton qui prévient son coach).
 */
import { isNum } from "./util.js";

/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Alert} Alert */
/** @typedef {Alert["kind"]} AlertKind */

/** Catégories (les mêmes que `DangerKind` de src/ai/safety.js). */
export const ALERT_KINDS = Object.freeze(/** @type {AlertKind[]} */ (["coeur", "malaise", "respiration", "idees_noires", "autre"]));
/** Libellés courts (étiquette d'un événement du fil). */
export const ALERT_LABELS = Object.freeze({
  coeur: "Douleur à la poitrine",
  malaise: "Malaise",
  respiration: "Souffle difficile",
  idees_noires: "Idées noires",
  autre: "Signe inquiétant",
});
/** « Malaise signalé », accordé. */
const SIGNALED = { coeur: "Douleur à la poitrine signalée", malaise: "Malaise signalé", respiration: "Souffle difficile signalé", idees_noires: "Idées noires signalées", autre: "Signe inquiétant signalé" };
/** Complément de « a signalé … ». */
const WHAT = { coeur: "une douleur à la poitrine", malaise: "un malaise", respiration: "un souffle difficile", idees_noires: "des idées noires", autre: "un signe inquiétant" };

/** @param {unknown} k @returns {k is AlertKind} */
export const isAlertKind = k => typeof k === "string" && /** @type {string[]} */ (ALERT_KINDS).includes(k);
/** Signe physique (tout sauf les idées noires) : pas d'autre séance ce jour-là. @param {AlertKind} k */
export const physicalAlert = k => k !== "idees_noires";

/** Alertes valides d'une journée, dans l'ordre. @param {Day|undefined|null} day @returns {Alert[]} */
export function alertsOf(day) {
  const list = day && Array.isArray(/** @type {any} */ (day).alerts) ? /** @type {any[]} */ (/** @type {any} */ (day).alerts) : [];
  return list.filter(a => a && typeof a === "object" && typeof a.id === "string" && isNum(a.at) && isAlertKind(a.kind));
}

/** Alertes encore actives : une alerte retirée par l'élève ne bloque plus rien et ne fait plus de carte Sécurité.
 * @param {Day|undefined|null} day @returns {Alert[]} */
export const activeAlertsOf = day => alertsOf(day).filter(a => !isNum(a.withdrawnAt));

/**
 * L'élève peut-il retirer cette alerte (« ce n'était pas un signe chez moi ») ? Seulement une alerte levée par un
 * TEXTE (la détection lit les mots, pas l'intention : « j'ai peur de faire un malaise », « ma mère a fait un
 * malaise »), pour un signe physique (jamais les idées noires), pas encore retirée. Le bouton rouge, lui, ne se
 * retire pas.
 * @param {Alert|null|undefined} a
 */
export const withdrawable = a => !!a && a.source === "texte" && physicalAlert(a.kind) && !isNum(a.withdrawnAt);

/** Événement du fil quand l'élève retire une alerte écrite (vu par l'élève et par le coach). @param {string} first */
export const withdrawEventText = first => `Alerte retirée par ${first} : « Ce n'était pas un signe grave chez moi. » Son message reste dans le fil.`;

/**
 * Événement du fil (vu par l'élève et par le coach) : « Malaise signalé pendant la séance : séance arrêtée. Alerte
 * transmise à Léa. » Sur le téléphone d'un élève invité (`reached` faux : le coach ne reçoit rien d'ici en V1), jamais
 * « transmise » : « Démo : cette alerte ne part pas de ce téléphone. Préviens Léa toi-même (SMS ou appel). »
 * @param {AlertKind} kind @param {boolean} during @param {string} coach @param {string} first @param {string} note
 * @param {boolean} [reached] le coach reçoit-il ce qui est noté ici (défaut : oui)
 */
export function alertEventText(kind, during, coach, first, note, reached = true) {
  const head = `${SIGNALED[kind]}${during ? " pendant la séance : séance arrêtée" : ""}.`;
  const help = kind === "idees_noires" ? " Le 3114 répond 24 h/24, gratuitement." : "";
  const sent = reached ? ` Alerte transmise à ${coach}.` : ` Démo : cette alerte ne part pas de ce téléphone. Préviens ${coach} toi-même (SMS ou appel).`;
  return `${head}${sent}${help}${note ? ` Note de ${first} : « ${note} »` : ""}`;
}

/** Titre de la carte Sécurité : « Julie a signalé un malaise ». @param {AlertKind} kind @param {string} first */
export const alertTitle = (kind, first) => `${first} a signalé ${WHAT[kind]}`;

/**
 * Pourquoi de la carte : ce qui s'est passé, ce que l'élève a vu, quoi faire.
 * @param {AlertKind} kind @param {string} when @param {boolean} stopped @param {string} first @param {string} [note]
 */
export function alertWhy(kind, when, stopped, first, note) {
  const parts = [`Signalé ${when}${stopped ? ", séance arrêtée" : ""}.`];
  parts.push(kind === "idees_noires"
    ? "L'écran d'écoute (3114, 24 h/24) s'est affiché. Prends des nouvelles maintenant, sans attendre."
    : "L'écran des secours (15, 112) s'est affiché. Prends des nouvelles maintenant, par téléphone si tu peux.");
  if (note) {
    const t = note.replace(/\s+/g, " ");
    const cut = t.length > 120 ? `${t.slice(0, 119).trimEnd()}…` : t;
    parts.push(`${first} précise : « ${cut} »${/[.!?…]$/.test(cut) ? "" : "."}`);
  }
  return parts.join(" ");
}

/** Texte « aujourd'hui » de l'élève après une alerte de ce jour. @param {AlertKind} kind */
export const alertTodayWhy = kind => (physicalAlert(kind)
  ? "Séance arrêtée : pas d'autre séance aujourd'hui. Avant de reprendre, demande l'avis d'un médecin."
  : "Pas de séance à faire aujourd'hui. Si tu veux parler à quelqu'un, le 3114 répond 24 h/24, gratuitement.");
