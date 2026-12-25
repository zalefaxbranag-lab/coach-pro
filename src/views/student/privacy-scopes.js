// @ts-check
/* « Ce que ton coach voit » : les périmètres partagés, leurs textes et leurs résumés. Pur (aucun DOM, aucune horloge) :
   utilisé par l'écran de confidentialité, l'accueil de l'élève invité et l'écran Moi. */
import { dayKey, diffDays, dayName, weekday, fmtDM, fmtTime } from "../../lib/dates.js";
import { joinFr } from "../../lib/format.js";
import { feltSaid } from "../../domain/cycle-day.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").Consent} Consent */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {'seances'|'sante'|'forme'|'corps'|'nutrition'|'photos'|'cycle'} ScopeId */
/** @typedef {'forme'|'corps'|'nutrition'|'photos'} ToggleScope */
/**
 * @typedef {{ id: ScopeId, icon: string, title: string, what: string, why: string, noun: string, short: string,
 *   locked?: boolean }} Scope
 */

/** Les périmètres, dans l'ordre d'affichage. `noun` sert aux reçus (« Léa voit maintenant ta forme du jour »). @type {Scope[]} */
export const SCOPES = [
  { id: "seances", icon: "dumbbell", title: "Séances", short: "séances", noun: "tes séances", locked: true,
    what: "Séances faites, séries, charges et ressenti.",
    why: "Toujours partagées : c'est nécessaire pour adapter ton programme." },
  // Le dire là où l'élève croit que « le reste est privé » (E5-06) : une grossesse, un médicament pour le cœur.
  { id: "sante", icon: "clipboard-list", title: "Questionnaire santé", short: "questionnaire santé", noun: "ton questionnaire santé", locked: true,
    what: "Tes réponses et tes zones à ménager.",
    why: "Toujours partagé : c'est ce qui évite un exercice risqué pour toi." },
  { id: "forme", icon: "battery-medium", title: "Forme du jour", short: "forme", noun: "ta forme du jour",
    what: "Sommeil, énergie et douleurs.",
    why: "Pour adapter ta séance les jours où ça ne va pas." },
  { id: "corps", icon: "scale", title: "Poids", short: "poids", noun: "ton poids et tes mensurations",
    what: "Ton poids, sa moyenne sur 7 jours, et tes mensurations si tu en notes.",
    why: "Pour suivre ta progression vers ton objectif." },
  { id: "nutrition", icon: "utensils", title: "Repas", short: "repas", noun: "tes repas",
    what: "Tes repas, calories et protéines.",
    why: "Pour ajuster tes repères de la journée." },
  { id: "photos", icon: "camera", title: "Photos", short: "photos", noun: "tes photos",
    what: "Tes photos de progression.",
    why: "Pour voir ce que la balance ne montre pas." },
  { id: "cycle", icon: "droplet", title: "Cycle", short: "jour du cycle", noun: "ton cycle",
    what: "Le jour de ton cycle et si tu as tes règles ; ton ressenti seulement si tu le choisis.",
    why: "Jamais les dates ni ton flux. Avec ton ressenti, ton coach comprend pourquoi ta séance s'est allégée." },
];
/** Ce que l'élève partage de son cycle, au choix. @type {{ value: 'rien'|'phase'|'ressenti', label: string }[]} */
export const CYCLE_SHARES = [
  { value: "rien", label: "Rien" },
  { value: "phase", label: "Le jour" },
  { value: "ressenti", label: "Jour et ressenti" },
];
/** Le partage du cycle, relu : « rien » si rien de connu. @param {Partial<Consent>|null|undefined} consent @returns {'rien'|'phase'|'ressenti'} */
export const cycleShareOf = consent => { const v = consent && consent.cycle; return v === "phase" || v === "ressenti" ? v : "rien"; };
/** L'aperçu exact de ce que le coach lit : « Jour 2 du cycle, règles · difficile, crampes et fatigue ». @param {{ label: string, feel?: number, signs?: any[] }} view */
export const cycleSeenLine = view => [view.label.replace(/\.$/, ""), feltSaid(view)].filter(Boolean).join(" · ");

/**
 * Ce que le coach voit des repas, selon le suivi choisi : jamais « calories et protéines » quand l'app promet « sans
 * chiffres ». @param {string} mode `E.nutritionModeOf(client)` @param {boolean} [habits] l'élève a des habitudes à cocher
 */
export const mealsWhat = (mode, habits = false) => (mode === "aucune" ? (habits ? "Les habitudes que tu coches, et tes repas si tu commences à en noter." : "Tes repas, si tu commences à en noter.")
  : mode === "habitudes" ? `Tes repas, sans chiffres${habits ? ", et les habitudes que tu coches" : ""}.`
  : mode === "calories" ? (habits ? "Tes repas, leurs calories, et les habitudes que tu coches." : "Tes repas et leurs calories.")
  : habits ? "Tes repas, calories et protéines, et les habitudes que tu coches." : "Tes repas, calories et protéines.");

/** Le partage des repas montre aussi les habitudes cochées (engine/shared.js) : dès que l'élève en a, c'est écrit. */
const WITH_HABITS = { title: "Repas et habitudes", noun: "tes repas et tes habitudes" };
/** @param {ScopeId} id @param {boolean} [habits] l'élève a des habitudes à cocher @returns {Scope} */
export const scopeOf = (id, habits = false) => {
  const s = /** @type {Scope} */ (SCOPES.find(x => x.id === id));
  return habits && id === "nutrition" ? { ...s, ...WITH_HABITS } : s;
};
/** @param {Scope} s @param {boolean} habits @returns {string[]} */
const shorts = (s, habits) => (s.id === "corps" ? [s.short, "mensurations"] : habits && s.id === "nutrition" ? [s.short, "habitudes"] : [s.short]);
/** Un domaine à deux noms, quand le partage s'arrête : « ton poids ni tes mensurations », « de ton poids et de tes mensurations ». @param {ScopeId} id @param {boolean} habits @returns {[string, string]} */
const pair = (id, habits) => (id === "corps" ? ["ton poids", "tes mensurations"] : habits && id === "nutrition" ? ["tes repas", "tes habitudes"] : [scopeOf(id).noun, ""]);

/** Les quatre périmètres réglables par un interrupteur. @type {ToggleScope[]} */
export const TOGGLE_SCOPES = ["forme", "corps", "nutrition", "photos"];

/**
 * Le périmètre est-il partagé ? Séances et questionnaire santé : toujours. Cycle : seulement si l'élève l'a choisi ET si le suivi est activé.
 * @param {Partial<Consent>|null|undefined} consent @param {ScopeId} id @param {boolean} [cycleOn]
 */
export function isShared(consent, id, cycleOn = true) {
  if (scopeOf(id).locked) return true;
  const c = consent || {};
  if (id === "cycle") return cycleOn && cycleShareOf(c) !== "rien";
  return c[id] === true;
}

/**
 * Résumé court de ce qui est partagé : « Séances, questionnaire santé, forme, poids et mensurations ».
 * @param {Partial<Consent>|null|undefined} consent @param {boolean} [cycleOn] @param {boolean} [habits] l'élève a des habitudes à cocher
 */
export function sharedSummary(consent, cycleOn = false, habits = false) {
  const parts = SCOPES.filter(s => isShared(consent, s.id, cycleOn)).flatMap(s => shorts(s, habits));
  const txt = joinFr(parts);
  return txt ? txt[0].toUpperCase() + txt.slice(1) : "Séances";
}

/**
 * La même chose en une courte phrase, pour la ligne de Moi : « Tout, sauf photos et cycle » quand presque tout est partagé, sinon ce
 * qui l'est. Un cycle pas suivi n'est pas « caché » : il n'est pas nommé.
 * @param {Partial<Consent>|null|undefined} consent @param {boolean} [cycleOn] @param {boolean} [habits] l'élève a des habitudes à cocher
 */
export function seenLine(consent, cycleOn = false, habits = false) {
  const hidden = SCOPES.filter(s => (s.id !== "cycle" || cycleOn) && !isShared(consent, s.id, cycleOn));
  if (!hidden.length) return "Tout ce que tu notes";
  return hidden.length <= 2 ? `Tout, sauf ${joinFr(hidden.flatMap(s => (s.id === "cycle" ? ["cycle"] : shorts(s, habits))))}` : sharedSummary(consent, cycleOn, habits);
}

/**
 * Réglages proposés à l'accueil de l'élève invité, à tous les niveaux (confidentialité par défaut) : la forme du jour
 * oui (elle adapte la séance) ; poids, repas et photos non : l'élève les partage s'il le veut, ici ou plus tard dans
 * Moi ; cycle : rien. Le niveau ne change rien (il règle l'affichage, pas le partage).
 * @param {Level|undefined} level @returns {Record<ToggleScope, boolean>}
 */
export function consentPreset(level) {
  void level;
  return { forme: true, corps: false, nutrition: false, photos: false };
}

/**
 * Texte du reçu après un changement : « Léa ne voit plus ton poids ni tes mensurations. ». Sur le téléphone d'un élève invité (`unreached`,
 * EQ-15), rien ne part : le reçu dit le choix de l'élève, jamais « Léa voit maintenant ». Couper la forme ne coupe pas la sécurité : le
 * reçu dit tout de suite l'exception, au seuil de son coach (`pain`, EL1-11).
 * @param {ScopeId} id @param {boolean|'rien'|'phase'|'ressenti'} value @param {string} coach @param {boolean} [unreached] @param {boolean} [habits] @param {number} [pain]
 */
export function consentReceipt(id, value, coach, unreached = false, habits = false, pain = 0) {
  const felt = value === "ressenti", on = id === "cycle" ? value === "phase" || felt : !!value, [one, two] = pair(id, habits);
  if (unreached) {
    const what = id === "cycle" ? (on ? `ton jour de cycle${felt ? " et de ton ressenti" : ""}` : "ton cycle") : `${one}${two && ` et de ${two}`}`;
    return on ? `Partage de ${what} accepté. Démo${NB}: ${coach} ne reçoit rien de ce téléphone.` : `Partage de ${what} retiré.`;
  }
  if (id === "cycle") return on ? `${coach} voit ton jour de cycle${felt ? " et ton ressenti" : ""}, jamais les dates.` : `${coach} ne voit plus rien de ton cycle.`;
  const s = scopeOf(id, habits);
  return on ? `${coach} voit maintenant ${s.noun}.` : `${coach} ne voit plus ${one}${two && ` ni ${two}`}${id === "forme" && pain ? `, sauf une douleur à partir de ${pain}/10` : ""}.`;
}

/**
 * Ce qui reste transmis au coach sans le partage de la forme : la sécurité (carte Sécurité au-delà de son seuil de
 * douleur, alerte « malaise »). Dit sous l'interrupteur « Forme du jour », partagé ou non.
 * @param {string} coach @param {number} threshold @param {boolean} [unreached] téléphone d'un élève invité
 */
export const formeSafety = (coach, threshold, unreached = false) => (unreached
  // Téléphone d'un élève invité (EQ-15) : aucune alerte ne part d'ici ; le dire là où l'élève croirait être protégée.
  ? `Une douleur à partir de ${threshold}/10 ou un malaise${NB}: préviens ${coach} toi-même (SMS ou appel). Démo${NB}: rien ne part de ce téléphone.`
  : `Même sans partage, une douleur à partir de ${threshold}/10 et les alertes (malaise…) sont transmises à ${coach}, pour ta sécurité.`);

/**
 * « Le reste est privé. », sous ce que le coach voit : sans le partage de la forme, une alerte part quand même (`formeSafety`).
 * @param {Partial<Consent>|null|undefined} consent
 */
export const restPrivate = consent => (isShared(consent, "forme") ? "Le reste est privé." : "Le reste est privé, sauf une alerte de santé.");

/**
 * Le questionnaire, côté coach : « Réponses vues par Léa le 21 déc. » dès que son coach l'a dit. Sans ça, l'app ne sait pas : jamais
 * « Léa ne les a pas encore vues » alors que sa fiche est peut-être déjà ouverte (E5-12). Vide : rien à relire (tout est « Non »).
 * @param {{ date?: string, flagged?: boolean, coachAck?: number|null }|null|undefined} h @param {string} coach @param {string} tz
 */
export function healthSeen(h, coach, tz) {
  if (!h || !h.date || !h.flagged) return "";
  return h.coachAck ? `Tes réponses, vues par ${coach} le ${fmtDM(dayKey(h.coachAck, tz))}` : `${coach} n'a pas encore confirmé les avoir lues`;
}

/**
 * Dernier accès du coach à un périmètre : « Vu par Léa hier à 18 h 12 », « Vu par Léa le 3 déc. » ;
 * « Pas encore consulté » si jamais.
 * @param {number|undefined} ts @param {number} now @param {string} tz @param {string} coach
 */
export function seenText(ts, now, tz, coach) {
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return "Pas encore consulté";
  const t = Math.min(ts, now);
  const key = dayKey(t, tz), today = dayKey(now, tz);
  const n = diffDays(key, today);
  const time = fmtTime(t, tz);
  if (n <= 0) return now - t < 60000 ? `Vu par ${coach} à l'instant` : `Vu par ${coach} aujourd'hui à ${time}`;
  if (n === 1) return `Vu par ${coach} hier à ${time}`;
  if (n < 7) return `Vu par ${coach} ${dayName(weekday(key))} à ${time}`;
  return `Vu par ${coach} le ${fmtDM(key)}`;
}
