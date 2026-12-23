// @ts-check
/**
 * Alertes de sécurité signalées par l'élève (K1) : douleur à la poitrine, malaise, souffle difficile, idées noires,
 * autre signe inquiétant. Rangées dans `day.alerts` du jour de l'élève ; partagées avec le coach quel que soit le
 * consentement « forme » (c'est l'élève qui appuie sur le bouton qui prévient son coach).
 */
import { isNum } from "./util.js";
import { deNom, deJour } from "./words.js";
import { needsClearance, clearanceIds } from "../domain/health.js";
import { healthRead } from "../ai/health-read.js";

/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Alert} Alert */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {Alert["kind"]} AlertKind */

/**
 * Catégories (les mêmes que `DangerKind` de src/ai/safety.js), et `signe` : le bouton rouge « Urgence : malaise, douleur dans la
 * poitrine, souffle anormal », tant que personne n'a dit lequel des trois (ELV-10). L'alerte dit ce qu'elle sait, jamais
 * « malaise » d'office ; `nameAlert` la précise après l'écran du 15. De même `rythme`, un texte qui parle du cœur sans parler
 * de douleur ni de poitrine (« mon cœur s'est emballé ») : rangé par `reportAlert`. Tous les signes physiques ont les mêmes
 * effets (séance arrêtée, repos, séances douces jusqu'au feu vert d'un médecin) : préciser ne change que les mots.
 */
export const ALERT_KINDS = Object.freeze(/** @type {AlertKind[]} */ (["coeur", "malaise", "respiration", "idees_noires", "autre", "signe", "rythme"]));
/** Les trois signes du bouton rouge. */
export const BUTTON_SIGNS = Object.freeze(/** @type {AlertKind[]} */ (["malaise", "coeur", "respiration"]));
/** Libellés courts (étiquette d'un événement du fil). */
export const ALERT_LABELS = Object.freeze({
  coeur: "Douleur à la poitrine",
  malaise: "Malaise",
  respiration: "Souffle difficile",
  idees_noires: "Idées noires",
  autre: "Signe inquiétant",
  signe: "Signe grave",
  rythme: "Battements de cœur inhabituels",
});
/** « Malaise signalé », accordé. */
const SIGNALED = { coeur: "Douleur à la poitrine signalée", malaise: "Malaise signalé", respiration: "Souffle difficile signalé", idees_noires: "Idées noires signalées", autre: "Signe inquiétant signalé", signe: "Signe grave signalé (malaise, poitrine ou souffle)", rythme: "Battements de cœur inhabituels signalés" };
/** Complément de « a signalé … ». */
const WHAT = { coeur: "une douleur à la poitrine", malaise: "un malaise", respiration: "un souffle difficile", idees_noires: "des idées noires", autre: "un signe inquiétant", signe: "un signe grave (malaise, poitrine ou souffle)", rythme: "des battements de cœur inhabituels" };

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
 * TEXTE (la détection lit les mots, pas l'intention : « j'ai fait un malaise rien qu'en lisant le programme » ; ou un
 * « Oui, c'est moi » de trop), pour un signe physique (jamais les idées noires), pas encore retirée. Le bouton rouge, lui,
 * ne se retire que par « J'ai appuyé par erreur », sur l'écran d'urgence qu'il vient d'ouvrir (`pressedByMistake`).
 * @param {Alert|null|undefined} a
 */
export const withdrawable = a => !!a && a.source === "texte" && physicalAlert(a.kind) && !isNum(a.withdrawnAt);

/**
 * Bouton d'urgence touché par erreur (NE-02) : une alerte du bouton rouge de « J'ai mal » (`source: "bouton"` ; ni un
 * texte, ni « Poitrine » choisie puis « Signaler »), pour un signe physique, pas encore retirée. Le même retrait que l'alerte écrite (`withdrawAlert`), demandé depuis l'écran d'urgence seulement,
 * après « Pas de malaise, pas de douleur dans la poitrine, pas de souffle anormal ? ».
 * @param {Alert|null|undefined} a
 */
export const pressedByMistake = a => !!a && a.source === "bouton" && physicalAlert(a.kind) && !isNum(a.withdrawnAt);

/**
 * L'élève peut-il dire lequel des trois signes c'était, ou corriger sa réponse (ELV-10) ? Une alerte du bouton rouge, pas
 * retirée. Jamais demandé avant l'écran du 15. @param {Alert|null|undefined} a
 */
export const nameable = a => pressedByMistake(a) && (/** @type {Alert} */ (a).kind === "signe" || BUTTON_SIGNS.includes(/** @type {Alert} */ (a).kind));
/** Personne n'a encore répondu. @param {Alert|null|undefined} a */
export const unnamed = a => nameable(a) && /** @type {Alert} */ (a).kind === "signe" && !isNum(/** @type {Alert} */ (a).namedAt);
/** Événement du fil quand l'élève précise son signe : « Julie précise : une douleur à la poitrine. » @param {AlertKind} kind @param {string} first */
export const namedEventText = (kind, first) => (kind === "signe" ? `${first} ne sait pas dire lequel : malaise, poitrine ou souffle.` : `${first} précise : ${WHAT[kind]}.`);

/** Événement du fil quand l'élève retire une alerte écrite (vu par l'élève et par le coach). @param {string} first */
export const withdrawEventText = first => `Alerte retirée par ${first} : « Ce n'était pas un signe grave chez moi. » Son message reste dans le fil.`;

/**
 * Événement du fil quand l'élève a touché le bouton d'urgence par erreur. @param {string} first
 * @param {boolean} resumed la séance arrêtée par l'alerte reprend
 */
export const mistakeEventText = (first, resumed) =>
  `Alerte retirée par ${first} : bouton d'urgence touché par erreur, sans malaise, ni douleur dans la poitrine, ni souffle anormal.${resumed ? " La séance reprend." : ""}`;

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
  return `${head}${sent}${help}${note ? ` Note ${deNom(first)} : « ${note} »` : ""}`;
}

/** Titre de la carte Sécurité : « Julie a signalé un malaise ». @param {AlertKind} kind @param {string} first */
export const alertTitle = (kind, first) => `${first} a signalé ${WHAT[kind]}`;
/** « depuis son malaise », en parlant de l'élève. @type {Record<string, string>} */
const SINCE = { coeur: "sa douleur à la poitrine", malaise: "son malaise", respiration: "son souffle difficile", idees_noires: "ses idées noires", autre: "son signalement", signe: "son signalement", rythme: "son signalement" };
/** Titre de la carte quand l'élève répond « Pas encore bien » : « Julie ne va pas encore bien depuis son malaise de lundi ». @param {AlertKind} kind @param {string} first @param {string} date @param {string} today */
export const stillTitle = (kind, first, date, today) => `${first} ne va pas encore bien depuis ${SINCE[kind] || SINCE.autre} ${deJour(date, today)}`;
/**
 * Dernier « Pas encore bien » dit après cette alerte (« Comment ça va depuis ? ») : l'instant, 0 si aucun.
 * @param {Record<string, Day>|null|undefined} days @param {string} date jour de l'alerte @param {Alert} alert
 */
export function notBetter(days, date, alert) {
  let at = 0;
  for (const k in days || {}) {
    if (k <= date) continue;
    const r = /** @type {Record<string, Day>} */ (days)[k] && /** @type {Record<string, Day>} */ (days)[k].readiness;
    if (r && r.afterAlert === "non" && (!r.afterAlertId || r.afterAlertId === alert.id)) at = Math.max(at, isNum(r.afterAlertAt) ? r.afterAlertAt : r.at || 0);
  }
  return at;
}
/** @typedef {{ how:'oui'|'unpeu', date:string, at:number|null }} Better */
/**
 * Ce que l'élève a dit depuis son « Pas encore bien » (`still`) : « Je vais mieux », ou « Un peu » à « Tu vas mieux ? » ; la
 * dernière réponse compte. null : rien de mieux depuis (RE-08). @param {Record<string, Day>|null|undefined} days @param {string} from jour de ce « Pas encore bien » @returns {Better|null}
 */
export function betterSince(days, from) {
  /** @type {Better|null} */
  let last = null;
  for (const k of Object.keys(days || {}).filter(x => x >= from).sort()) {
    const d = /** @type {Record<string, Day>} */ (days)[k], r = d && d.readiness;
    if (d && d.sick) last = null; // encore malade ce jour-là
    else if (r && (r.afterSick === "oui" || r.afterSick === "unpeu")) last = { how: r.afterSick, date: k, at: isNum(r.afterSickAt) ? r.afterSickAt : null };
  }
  return last;
}
/** Titre de la même carte quand l'élève va mieux depuis : « Julie : du mieux depuis son malaise de lundi ». @param {AlertKind} kind @param {string} first @param {string} date @param {string} today */
export const betterTitle = (kind, first, date, today) => `${first} : du mieux depuis ${SINCE[kind] || SINCE.autre} ${deJour(date, today)}`;
/** Ce qui a été signalé : « un malaise », « une douleur à la poitrine ». @param {AlertKind} kind */
export const alertWhat = kind => WHAT[kind] || WHAT.autre;

/**
 * Alerte envoyée depuis la conduite d'un mot d'alerte (« la tête qui tourne ») ou d'un accident, puis « Prévenir Léa » : l'élève a lu quoi faire et
 * quand appeler le 15, mais l'écran des secours ne s'est pas affiché. Ses mots le disent. @param {Alert} a
 */
export const fromCare = a => a.source === "texte" && (a.kind === "malaise" || a.kind === "autre") && !!a.note && (healthRead(a.note) || { kind: "" }).kind === "alerte";

/**
 * Pourquoi de la carte : ce qui s'est passé, ce que l'élève a vu, quoi faire. `unsure` : « Je ne sais pas » à « C'était quoi ? » ;
 * `care` : la conduite, pas l'écran des secours (`fromCare`). `mother` : l'écran « Appelle ta maternité » (`stopFor`).
 * @param {AlertKind} kind @param {string} when @param {boolean} stopped @param {string} first @param {string} [note] @param {{ unsure?: boolean, care?: boolean, mother?: boolean }} [more]
 */
export function alertWhy(kind, when, stopped, first, note, { unsure = false, care = false, mother = false } = {}) {
  const which = kind !== "signe" ? "" : unsure ? ` ${first} ne sait pas dire lequel des trois.` : " On ne sait pas lequel des trois : demande-lui.";
  const parts = [`Signalé ${when}${stopped ? ", séance arrêtée" : ""}.${which}`];
  parts.push(kind === "idees_noires"
    ? "L'écran d'écoute (3114, 24 h/24) s'est affiché. Prends des nouvelles maintenant, sans attendre."
    : `${mother ? "Son app lui a dit d'appeler sa maternité, ou le 15." : care ? "Son app lui a dit quoi faire, et quand appeler le 15." : "L'écran des secours (15, 112) s'est affiché."} Prends des nouvelles maintenant, par téléphone si tu peux.`);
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

/* ================= Feu vert d'un médecin : une seule règle (NE-01) ================= */

/** @typedef {{ id:string, date:string, at:number, kind:AlertKind }} AlertRef */

/**
 * Signes graves physiques encore actifs du journal (poitrine, malaise, souffle, autre signe ; jamais les idées noires,
 * ni une alerte retirée), du plus ancien au plus récent. @param {Record<string, Day>|null|undefined} days
 * @returns {AlertRef[]}
 */
export function physicalAlertsOf(days) {
  /** @type {AlertRef[]} */
  const out = [];
  for (const [date, d] of Object.entries(days || {})) {
    for (const a of activeAlertsOf(d)) if (physicalAlert(a.kind)) out.push({ id: a.id, date, at: a.at, kind: a.kind });
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Feu vert d'un médecin attendu : la règle entière, déduite des données sans drapeau à part, et lue partout (séance
 * douce du moteur, carte d'Aujourd'hui et d'avant la séance, Moi › Santé, fiche du coach, « J'ai eu le feu vert ») :
 * - questionnaire : un « oui » (ou « je ne sais pas ») à l'avis du médecin, à la poitrine ou au malaise que le dernier
 *   feu vert ne couvre pas (`needsClearance`) ;
 * - signe grave signalé (séance, forme du jour, fil, note) : une alerte physique du journal, non retirée, plus récente
 *   que le dernier feu vert déclaré (`health.cleared.at`). Une alerte retirée (« Ce n'était pas un signe chez moi »,
 *   « J'ai appuyé par erreur ») ne compte pas.
 * Le jour même d'une alerte, la journée reste au repos (agenda, `canStartSession`) ; la règle vaut les jours suivants.
 * `ids` : questions du feu vert à « oui » (toutes, pour les dire) ; `alert` : le signe grave le plus récent non couvert.
 * null : rien n'attend de feu vert.
 * @param {Client|null|undefined} client @param {Record<string, Day>|null|undefined} days
 * @returns {{ ids: string[], alert: AlertRef|null }|null}
 */
export function clearanceWait(client, days) {
  const h = client && client.health;
  const ids = needsClearance(h) ? clearanceIds(h) : [];
  const since = h && h.cleared && isNum(h.cleared.at) ? h.cleared.at : -Infinity;
  const alert = physicalAlertsOf(days).filter(a => a.at > since).pop() || null;
  return ids.length || alert ? { ids, alert } : null;
}
