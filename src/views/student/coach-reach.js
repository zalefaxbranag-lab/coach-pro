// @ts-check
/* Ce que le coach reçoit vraiment de ce téléphone. L'app ne dit jamais « Envoyé », « est au courant » ou « Alerte envoyée » là où
   rien ne part : elle dit de prévenir le coach soi-même.
   - Un vrai suivi (deux téléphones reliés) : tout part tout seul. Sans réseau, rien n'est parti : c'est dit, avec de quoi appeler.
   - La démo partagée (coach et élève sur le même appareil) : tout arrive vraiment.
   - La démo ouverte par un lien sur un autre téléphone (monde `inv-…`) : rien n'arrive.
   - En solo, pas de coach : aucune de ces phrases. */
import { coachOnDevice, linked } from "../../engine/reach.js";
import { rulesOf } from "../../engine/util.js";
import { syncState, unsent } from "../../sync/state.js";
import { phoneOf } from "../../lib/phone.js";
import { cap, joinFr } from "../../lib/format.js";
import { deNom } from "../../lib/elision.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").World} World */

/** « L'assistant de Samuel » quand ce coach l'a voulu ; sinon « de l'app » : rien ne parle en son nom sans son accord. @param {World} w @param {string} name */
export const helperOf = (w, name) => (rulesOf(w).assistant === "aide" ? "de l'app" : deNom(name));

/** Le coach reçoit-il ce que l'élève note ici ? @param {World|null|undefined} w */
export const coachReceives = w => coachOnDevice(w);

/** Téléphone d'un élève qui a un coach, mais d'où rien ne lui parvient (démo ouverte par un lien). @param {World|null|undefined} w */
export const coachUnreached = w => !!(w && w.coach) && !coachOnDevice(w);

/** Un vrai suivi, mais pas de réseau en ce moment : ce qui est noté partira tout seul, plus tard. Le téléphone qui se sait coupé (mode
 * avion) le dit avant la liaison, qui met quelques secondes à s'en apercevoir. @param {World|null|undefined} w */
export const coachLater = w => linked(w) && (syncState().phase === "off" || (typeof navigator !== "undefined" && navigator.onLine === false));

/** Là, maintenant, ce qui est noté ici arrive chez le coach : sans ça, jamais « au courant », « prévient {coach} », « il a ton message ». @param {World|null|undefined} w */
export const coachHears = w => coachReceives(w) && !coachLater(w);

/** Un vrai suivi, et ceci (écrit à `at`, après le dernier contact) attend encore le réseau ? @param {World|null|undefined} w @param {number} at */
export const stillHere = (w, at) => coachLater(w) && at > syncState().at;

/** Là, maintenant, le coach n'en saura rien : c'est à l'élève de le prévenir si ça presse. @param {World|null|undefined} w */
export const coachAway = w => coachUnreached(w) || coachLater(w);

/**
 * À dire là où l'app laisserait croire que le coach est prévenu ; vide quand il l'est vraiment (ou en solo).
 * @param {World|null|undefined} w @param {string} name
 */
export function notReceivedLine(w, name) {
  return coachUnreached(w) ? `Démo${NB}: ${name} ne reçoit pas ce que tu notes sur ce téléphone. Préviens ${name} toi-même (SMS ou appel).` : "";
}

/**
 * « {coach} est au courant » seulement quand c'est vrai. Relié, c'est envoyé, pas encore lu : on ne le fait pas croire.
 * @param {World|null|undefined} w @param {string} name
 */
export function awareLine(w, name) {
  if (coachLater(w)) return `Pas de réseau${NB}: ça partira tout seul dès que tu en retrouves. Ça presse${NB}? Appelle ${name}.`;
  if (linked(w)) return `C'est envoyé à ${name}.${phoneOf(w && w.coach) ? ` Ça presse${NB}? Appelle.` : ""}`;
  if (coachReceives(w)) return `${name} est au courant.`;
  return notReceivedLine(w, name);
}

/**
 * Sous un message de l'élève, là où l'app dirait « {coach} a ton message et te répond … » : sans réseau, il attend sur ce téléphone.
 * @param {World|null|undefined} w @param {string} name @param {string} said ce qui se dit une fois le message parti
 */
export const onceSent = (w, name, said) => (coachLater(w) ? awareLine(w, name) : said);

/** « Je suis malade » : le coach l'apprend tout seul (EL1-18), tout de suite ou au retour du réseau ; "" en solo, ou d'où rien ne part.
 * @param {World|null|undefined} w @param {string} name */
export const sickLine = (w, name) => (coachLater(w) ? `${name} le verra dès que tu auras du réseau.` : coachHears(w) ? `${name} le voit.` : "");

/** Après une alerte (douleur forte, malaise) : partie pour de vrai, ou à transmettre soi-même. @param {World|null|undefined} w @param {string} name */
export function alertLine(w, name) {
  if (coachLater(w)) return `Pas de réseau${NB}: l'alerte partira dès que tu en retrouves. Préviens ${name} toi-même.`;
  if (coachReceives(w)) return `Alerte envoyée à ${name}.`;
  return coachUnreached(w) ? `Démo${NB}: cette alerte ne part pas de ce téléphone. Préviens ${name} toi-même (SMS ou appel).` : "";
}

/**
 * Étiquette d'un message de l'élève dans le fil. Relié : « Envoyé » quand il est vraiment parti. `id` : ce message.
 * @param {World|null|undefined} w @param {string} [id]
 */
export function sentLabel(w, id) {
  if (coachUnreached(w)) return "Gardé sur ce téléphone";
  if (!w || !id || !linked(w) || !unsent(w.me.clientId || "", `msg:${id}`)) return "Envoyé";
  return syncState().phase === "off" ? "En attente du réseau" : "Envoi…";
}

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
  const what = { coeur: "une douleur à la poitrine", rythme: "des battements de cœur inhabituels", malaise: "un malaise", respiration: "du mal à respirer", autre: "un signe qui m'inquiète", signe: "un signe qui m'inquiète" };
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

/** Les mots de l'élève, en phrase finie : « ça a craqué » → « Ça a craqué. » @param {unknown} t */
const ended = t => { const s = cap(String(t || "").trim()); return !s || /[.!?…]$/.test(s) ? s : `${s}.`; };

/** Douleur dite hors d'une séance, ou une fois la séance arrêtée : où, combien, et ce que l'élève en fait.
 * @param {string} coach @param {string|undefined} first
 * @param {{ pains: readonly { where: string, score: number, note?: string }[], when?: string, end?: string }} p
 *   when : « hier », « lundi » (rien : maintenant) ; end : « J'ai arrêté ma séance. » */
export function painDayText(coach, first, { pains, when, end }) {
  const where = pains.length === 1 ? `${pains[0].where} : ${pains[0].score}/10` : joinFr(pains.map(p => `${p.where} (${p.score}/10)`));
  return [greet(coach, first), `${when ? `${cap(when)}, j'ai eu mal` : "J'ai mal"} ${where}.`, ...pains.map(p => ended(p.note)), end].filter(Boolean).join(" ");
}

/** Le résumé d'une séance finie, ou arrêtée en route. @param {string} coach @param {string|undefined} first
 * @param {{ name: string, finished: boolean, facts: string[], effort?: string, why?: string, records?: string, note?: string }} p
 *   facts : « 42 min », « 14 séries + échauffement » ; effort : « dur » ; why : « trop dur » ; records : une phrase finie */
export function sessionReachText(coach, first, { name, finished, facts, effort, why, records, note }) {
  const f = facts.filter(Boolean).join(", ");
  return [greet(coach, first), `J'ai ${finished ? "fait ma séance" : "arrêté ma séance en route"} (${name})${f ? ` : ${f}` : ""}.`,
    why && `Raison : ${why}.`, effort && `Effort ressenti : ${effort}.`, records, ended(note)].filter(Boolean).join(" ");
}

/** Le bilan de la semaine, une ligne par réponse. @param {string} coach @param {string|undefined} first
 * @param {{ range: string, lines: string[], win?: string, hard?: string }} p  range : « du 14 au 20 déc. » */
export function bilanReachText(coach, first, { range, lines, win, hard }) {
  return [`${greet(coach, first)} Mon bilan de la semaine (${range}) :`, ...lines, win && `Ma victoire : ${win}`, hard && `Ce qui a été dur : ${hard}`]
    .filter(Boolean).join("\n");
}
