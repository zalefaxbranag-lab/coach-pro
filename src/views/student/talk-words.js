// @ts-check
/* Grossesse, « autre raison » : ce que l'app dit des séances avant et après « J'en ai parlé » (EN-09, ELV-06), les mêmes mots
   au feu vert d'un médecin, sur Aujourd'hui, avant la séance et dans Moi → Santé. Jamais « en douceur » au-dessus d'une séance
   entière, jamais « normales » au-dessus d'une séance adaptée. */
import * as E from "../../engine/index.js";
import { CLEARANCE_WAIT, jointWhere, talkIds, talkPending, talkWait } from "../../domain/health.js";
import { PREGNANCY_WITHOUT } from "../../domain/pregnancy.js";
import { coachReceives, notReceivedLine } from "./coach-reach.js";
import { NB } from "./settings-words.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */

/** Une grossesse dite ailleurs qu'au questionnaire (message, assistant, dictée). @param {Client} me */
export const saidElsewhere = me => { const care = E.pregnancyCare(me); return !!care && !!care.said; };

/**
 * Sur Aujourd'hui, la carte « Une grossesse, ou un accouchement récent ? » demande déjà de mettre le questionnaire à jour : pas une
 * seconde carte pour la même chose. @param {Client} me
 */
export const talkOnToday = me => !(saidElsewhere(me) && talkPending(me.health).every(id => id === "grossesse"));

/**
 * « Ton programme » : tant qu'un feu vert ou « J'en ai parlé » manque, ce que sont vraiment ses séances ; la liste dit la suite. "" sinon.
 * @param {World} w @param {Client} me
 */
export function waitSaid(w, me) {
  const talk = talkPending(me.health), now = E.clearanceWait(me, E.daysOf(w, me.id)) ? CLEARANCE_WAIT : talk.length ? talkWait(talk) : "";
  return now && `${now} Ton programme prend le relais ensuite.`;
}

/** Ce que « J'en ai parlé », ou le feu vert d'un médecin, couvre déjà : pour « Tes réponses » dans Moi → Santé. @param {Client} me */
export const talkedDone = me => { const left = new Set(talkPending(me.health)); return { ids: talkIds(me.health).filter(id => !left.has(id)), lead: !!(me.health && me.health.coachPlan) }; };

/** Le coach choisit lui-même les exercices de cet élève (grossesse). @param {Client} me @param {string|null} coach */
const byCoach = (me, coach) => !!coach && !!(me.health && me.health.coachPlan);

/**
 * Ce que deviennent les séances une fois le feu vert, ou « J'en ai parlé », noté : sans point. `when` : « dès demain ».
 * @param {Client} me @param {string|null} coach @param {string} [when]
 */
export function backWords(me, coach, when = "") {
  if (E.pregnancyCare(me)) return byCoach(me, coach) ? `Tes séances reprennent${when}, avec les exercices choisis par ${coach}` : `Tes séances reprennent${when}, adaptées${NB}: ${PREGNANCY_WITHOUT}`;
  return jointWhere(me.health) === "nsp" ? `Tes séances reprennent${when}, prudentes pour tes articulations` : `Tes séances redeviennent normales${when}`;
}
/** Ce que sont ses séances une fois tout ça noté, sans point : la ligne « Feu vert médical » de Moi → Santé. @param {Client} me @param {string|null} coach */
export const nowWords = (me, coach) => (E.pregnancyCare(me) ? (byCoach(me, coach) ? `Tes séances suivent les exercices choisis par ${coach}` : "Tes séances sont adaptées") : jointWhere(me.health) === "nsp" ? "Tes séances sont prudentes pour tes articulations" : "Tes séances sont normales");
/** La même chose en peu de mots, au milieu d'une phrase (message bref). @param {Client} me @param {string|null} coach @param {string} [when] */
export const backShort = (me, coach, when = "") => (E.pregnancyCare(me) ? `tes séances reprennent${when}${byCoach(me, coach) ? "" : ", adaptées"}` : jointWhere(me.health) === "nsp" ? `tes séances reprennent${when}, prudentes` : `tes séances redeviennent normales${when}`);

/**
 * Avant la séance, quand le coach choisit lui-même les exercices : l'app n'en a remplacé aucun, elle le dit (sauts, plat ventre compris).
 * "" sinon, ou tant que les séances restent douces. @param {Client} me @param {string|null} coach @param {string} mode
 */
export const leadLine = (me, coach, mode) => (byCoach(me, coach) && E.pregnancyCare(me) && mode !== "legere"
  ? `Grossesse ou accouchement récent${NB}: l'app laisse les exercices de ton programme tels quels, sans ajouter de poids. L'un d'eux ne te va pas${NB}? Touche « Remplacer » pendant la séance, et parles-en à ${coach}.` : "");

/**
 * « Tu en as parlé à un professionnel de santé ? » : ce que ça change, et si le coach le saura.
 * @param {World} w @param {Client} me @param {string|null} coach
 */
export function talkConfirm(w, me, coach) {
  const tell = !coach ? "" : !coachReceives(w) ? ` ${notReceivedLine(w, coach)}` : E.careHushed(me) ? ` ${coach} ne le voit pas${NB}: tu choisis de lui en parler, ou non.` : ` ${coach} le verra dans tes messages.`;
  return `${backWords(me, coach)}. Arrête-toi si quelque chose ne va pas.${tell}`;
}

/** Ce que l'app fait d'une grossesse dite ailleurs qu'au questionnaire, en attendant la réponse. @param {Client} me @param {string|null|undefined} coach */
export function saidText(me, coach) {
  const care = E.pregnancyCare(me), waits = talkPending(me.health).includes("grossesse");
  return `Tu en as parlé dans l'app${care && care.priv && coach ? ` (${coach} ne l'a pas lu)` : ""}. En attendant ta réponse au questionnaire santé, ${waits ? `tes séances restent douces (marche et mobilité)` : "tes séances restent adaptées"}, et l'app ne te propose pas de manger moins.`;
}

/** Avant d'en tenir compte (aperçu d'une dictée) : ce que l'app en ferait. `coach` : à qui rien n'est dit, null pour ne pas en parler. @param {string|null|undefined} coach */
export const askSaid = coach => `Si oui, tes séances restent douces (marche et mobilité) tant que tu n'en as pas parlé à ta sage-femme ou à ton médecin, et l'app ne te propose pas de manger moins.${coach ? ` ${coach} ne lit pas ta dictée.` : ""}`;
