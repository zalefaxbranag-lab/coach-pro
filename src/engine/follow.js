// @ts-check
/**
 * Ce qui revient (C07, C08) : une carte traitée dont la cause dure encore. Rien d'important ne disparaît pour toujours
 * après un seul geste, et rien ne rabâche tous les jours. Une seule règle, pour l'élève silencieux, le paiement en
 * retard, le forfait terminé ou dépassé, la douleur qui dure et le feu vert attendu :
 * - la carte traitée (relance, « Vu », réponse) se tait `REMIND_DAYS[0]` jours : une semaine laisse le temps de répondre,
 *   de payer, de refaire une séance ou de prendre un rendez-vous ; ensuite, un rappel toutes les deux semaines : le
 *   coach sait déjà, il lui faut un repère, pas une alarme ;
 * - elle revient tout de suite s'il y a du nouveau (`news` : douleur nettement plus forte, forfait terminé puis dépassé) ;
 * - elle dit ce qui a déjà été fait (« Relance envoyée le 17 nov., toujours rien ») ; entre-temps, le sujet reste
 *   visible dans « À suivre », jamais dans « Tout roule » ;
 * - la cause disparue (séance refaite, paiement reçu, forfait renouvelé, douleur finie), la carte n'existe plus.
 * L'identifiant de la carte ne bouge pas tant que la cause dure : `world.cards[id]` garde `done` (dernier geste) et `log`
 * (tous les gestes). Un état d'avant ce champ (`done` seul) se lit comme un geste.
 */
import { isNum, shift, dayKeyOf, coachTzOf, dayWord } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Card} Card */
/** @typedef {import("../lib/types.js").CardState} CardState */
/** @typedef {import("../lib/types.js").Gesture} Gesture */
/** @typedef {import("../lib/types.js").Follow} Follow */

/** Jours de silence après le premier geste, puis après chacun des suivants. */
export const REMIND_DAYS = Object.freeze([7, 14]);
/** Gestes gardés par carte (les plus récents). */
const MAX_LOG = 12;
/** Gestes qui ont envoyé un message pour de bon : « Remettre » remet la carte, il ne reprend pas le message. */
export const SENT = ["relancer", "rappel", "repondre"];

/** Gestes qui règlent le sujet : s'il se rouvre (paiement noté payé par erreur, puis corrigé), il repart de zéro. */
const SETTLES = ["paye", "renouveler"];

/**
 * Gestes déjà faits sur une carte, du plus ancien au plus récent. `legacy` : le geste que veut dire `done` seul (état
 * enregistré avant `log`) : « relancer » pour une carte qui ne se fermait que par une relance, sinon « vu ».
 * @param {CardState|undefined|null} s @param {string} [legacy] @returns {Gesture[]}
 */
export function gesturesOf(s, legacy = "vu") {
  if (!s) return [];
  if (!Array.isArray(s.log)) return isNum(s.done) ? [{ at: s.done, how: legacy }] : [];
  const log = s.log.filter(e => e && isNum(e.at) && typeof e.how === "string");
  return log.slice(log.reduce((from, e, i) => (SETTLES.includes(e.how) ? i + 1 : from), 0));
}

/**
 * Jour (du coach) où la carte revient si rien ne change, après ces gestes : trois messages le même jour comptent pour un.
 * @param {World} world @param {Gesture[]} gestures
 */
function remindDay(world, gestures) {
  const days = gestures.map(g => dayKeyOf(g.at, coachTzOf(world)));
  return shift(days[days.length - 1], REMIND_DAYS[Math.min(new Set(days).size, REMIND_DAYS.length) - 1]);
}

/**
 * Suivi d'une carte qui revient. `others` : gestes connus autrement (message écrit depuis le fil, réponses santé vues) ;
 * `contacts` : l'élève et le coach se sont parlé d'autre chose (sa douleur) : une semaine de répit, pas plus. Sinon, « Vu avec
 * Julie » toutes les deux semaines à propos de son genou cacherait pour toujours qu'elle ne s'entraîne plus ;
 * `level` : le cran du sujet aujourd'hui (note de la douleur, forfait dépassé), gardé avec le prochain geste ; `worse` :
 * est-ce plus grave que ce que le coach a vu ?
 * @param {World} world @param {string} id
 * @param {{ legacy?: string, others?: Gesture[], contacts?: Gesture[], level?: number, worse?: (seen: Gesture) => boolean }} [o]
 * @returns {Follow}
 */
export function followOf(world, id, o = {}) {
  const own = gesturesOf(world.cards && world.cards[id], o.legacy);
  const main = o.others && o.others.length ? [...own, ...o.others].sort((a, b) => a.at - b.at) : own;
  const talks = (o.contacts || []).slice().sort((a, b) => a.at - b.at), talk = talks[talks.length - 1];
  const gestures = talk ? [...main, ...talks].sort((a, b) => a.at - b.at) : main;
  const last = gestures[gestures.length - 1];
  const backs = [main.length ? remindDay(world, main) : "", talk ? shift(dayKeyOf(talk.at, coachTzOf(world)), REMIND_DAYS[0]) : ""].sort();
  return {
    gestures, back: last ? backs[1] : null, news: !!last && !!o.worse && o.worse(last),
    ...(isNum(o.level) ? { level: o.level } : {}), ...(o.legacy ? { legacy: o.legacy } : {}),
  };
}

/**
 * Pourquoi une carte n'est pas dans la file : « plus_tard » (reportée), « vu » (réglée, pour de bon), « suivi »
 * (traitée, mais la cause dure : elle reviendra) ; "" : elle y est.
 * @param {World} world @param {Card} card @param {number} now @returns {""|"plus_tard"|"vu"|"suivi"}
 */
export function hiddenAs(world, card, now) {
  const s = world.cards && world.cards[card.id];
  if (s && isNum(s.snoozedUntil) && s.snoozedUntil > now) return "plus_tard";
  const f = card.follow;
  if (!f) return s && isNum(s.done) ? "vu" : "";
  const last = f.gestures[f.gestures.length - 1];
  if (!last || f.news || (s && isNum(s.reopened) && s.reopened >= last.at)) return "";
  return f.back && f.back <= dayKeyOf(now, coachTzOf(world)) ? "" : "suivi";
}

/** Le geste que veut dire « faite » pour une carte d'argent ou de décrochage : elle ne se ferme que par un message. */
const SENDING = /^c-(?:dec|act-pay)-/;
/** Cartes qui reviennent tant que leur cause dure. */
const RETURNS = /^c-(?:dec-|act-pay-|sec-|act-forfait-.*-fin$)/;
/** Suivi minimal d'une carte connue par son seul identifiant (commande `cardDone`). @param {string} id @param {number} [level] */
export const followById = (id, level) => (RETURNS.test(id) ? { legacy: SENDING.test(id) ? "relancer" : "vu", ...(isNum(level) ? { level } : {}) } : undefined);

/**
 * État d'une carte qu'on vient de traiter (un report en cours tombe). Carte qui revient (`follow`) : le geste s'ajoute aux
 * précédents ; sinon, faite, simplement. @param {CardState|undefined} prev @param {number} now @param {string} how
 * @param {{ legacy?: string, level?: number }|undefined} [follow] @returns {CardState}
 */
export function closedState(prev, now, how, follow) {
  if (!follow) return { done: now };
  return { done: now, log: [...gesturesOf(prev, follow.legacy), { at: now, how, ...(isNum(follow.level) ? { level: follow.level } : {}) }].slice(-MAX_LOG) };
}

/**
 * « Remettre » : l'état d'avant le geste, et la carte de nouveau dans la file. Reportée : seul le report tombe. Un « Vu »
 * s'efface ; un message parti reste dit (« Relance envoyée aujourd'hui »), on ne le reprend pas. null : rien à garder,
 * comme une carte neuve. @param {CardState|undefined} prev @param {number} now @returns {CardState|null}
 */
export function reopenedState(prev, now) {
  if (!prev || !Array.isArray(prev.log)) return null;
  const log = gesturesOf(prev);
  const last = log[log.length - 1];
  const snoozed = isNum(prev.snoozedUntil) && prev.snoozedUntil > now;
  const kept = !snoozed && last && last.at === prev.done && !SENT.includes(last.how) ? log.slice(0, -1) : log;
  return kept.length ? { done: kept[kept.length - 1].at, log: kept, reopened: now } : null;
}

/** Les mots d'un envoi : « relance » (élève silencieux), « rappel » (argent). */
const SENDS = {
  relance: ["Relance envoyée", "relances envoyées, la dernière"],
  rappel: ["Rappel envoyé", "rappels envoyés, le dernier"],
};

/**
 * Ce qui a déjà été fait, en mots : « Relance envoyée mardi », « 2 rappels envoyés, le dernier le 24 nov. », « Vu avec
 * Ana le 9 nov. », « Message envoyé hier » ; "" si rien. Sans point final.
 * @param {World} world @param {Follow} f @param {number} now @param {keyof typeof SENDS} send
 * @param {string} [seen] les mots d'un « Vu » (« Vu avec Ana »)
 */
export function gestureWords(world, f, now, send, seen = "Vu") {
  const last = f.gestures[f.gestures.length - 1];
  if (!last) return "";
  const tz = coachTzOf(world);
  const when = dayWord(dayKeyOf(last.at, tz), dayKeyOf(now, tz));
  if (last.how === "relancer" || last.how === "rappel") {
    const n = f.gestures.filter(g => g.how === "relancer" || g.how === "rappel").length;
    return n > 1 ? `${n} ${SENDS[send][1]} ${when}` : `${SENDS[send][0]} ${when}`;
  }
  return `${last.how === "message" || last.how === "repondre" ? "Message envoyé" : seen} ${when}`;
}
