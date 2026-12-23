// @ts-check
/**
 * Un message déjà envoyé (#127) : trompé de personne, mot regretté, ou quelqu'un qui regarde le téléphone.
 * - Le retirer (`unsend`) : tant que l'autre n'a pas ouvert le fil, il disparaît des deux côtés. Ce qu'il avait réglé chez le
 *   coach se défait : la carte revient dans la file, le bilan est de nouveau à valider, « Relance envoyée » ne se dit plus.
 *   Un message envoyé à plusieurs se retire aussi partout où il n'a pas été ouvert (`unsendAll`).
 * - L'effacer de son téléphone (`hideMessage`) : l'élève seul, ses messages et ceux du coach ; le coach garde tout.
 * Jamais retiré : un message lu ; un message qui a levé une alerte (le coach doit savoir). Ceux-là s'effacent du téléphone.
 */
import { isNum, clientOf, daysOf } from "./util.js";
import { arr } from "./ops.js";
import { alertsOf } from "./alerts.js";
import { SENT } from "./follow.js";
import { invitedPhone } from "./reach.js";
import { pregnancyRead } from "../ai/pregnancy-read.js";
import { violenceRead } from "../ai/violence-read.js";
import { setClient } from "../lib/store.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Message} Message */

const KINDS = ["texte", "vocal", "photo"];

/** @template {any[]} T @param {(w: World, a: any, now: number) => World} fn */
const safe = fn => (/** @type {World} */ w, /** @type {any} */ a, /** @type {number} */ now) => {
  if (!w || typeof w !== "object" || !isNum(now) || now < 0) return w;
  try { return fn(w, a && typeof a === "object" ? a : {}, now) || w; } catch { return w; }
};

/** Le message de ce fil, ou null. @param {World} w @param {unknown} clientId @param {unknown} id @returns {Message|null} */
const messageOf = (w, clientId, id) => arr(w.messages).find(m => m && m.id === id && m.clientId === clientId) || null;

/** Toutes les alertes de l'élève, retirées ou non. @param {World} w @param {string} clientId */
const allAlerts = (w, clientId) => Object.values(daysOf(w, clientId) || {}).flatMap(d => alertsOf(d));

/**
 * Peut-il être retiré par qui l'a écrit ? "ok" ; "lu" : l'autre a ouvert le fil ; "alerte" : il a prévenu le coach d'un signe grave ;
 * "" : pas un message de sa main (réaction, annonce de l'app, message de l'autre).
 * @param {World} w @param {Message|null|undefined} m @param {'coach'|'eleve'} by @returns {'ok'|'lu'|'alerte'|''}
 */
export function unsendState(w, m, by) {
  if (!m || m.from !== by || !KINDS.includes(m.kind)) return "";
  if (by === "eleve" && allAlerts(w, m.clientId).some(a => a.msgId === m.id && !isNum(a.withdrawnAt))) return "alerte";
  return isNum(m.seenAt) ? "lu" : "ok";
}

/** Le fil sans ces messages, ni les réactions posées dessus. @param {World} w @param {Set<string>} ids */
const without = (w, ids) => ({ ...w, messages: arr(w.messages).filter(m => !(m && (ids.has(m.id) || (m.kind === "reaction" && !!m.replyTo && ids.has(m.replyTo))))) });

/** Cette carte de la file parle-t-elle de cet élève ? @param {World} w @param {string} id @param {Client} c */
function about(w, id, c) {
  if (id.startsWith("c-q-")) return arr(w.messages).some(m => m && m.id === id.slice(4) && m.clientId === c.id);
  if (id.startsWith("c-sec-alert-")) return allAlerts(w, c.id).some(a => id === `c-sec-alert-${a.id}`);
  if (id.startsWith("c-act-pay-")) return arr(c.billing && c.billing.payments).some((/** @type {any} */ p) => p && id === `c-act-pay-${p.id}`);
  return id.includes(`-${c.id}-`);
}

/**
 * Les cartes que ce message avait fermées reviennent : le geste n'a pas eu lieu. Un geste d'avant (une première relance) reste dit.
 * @param {World} w @param {Client} c @param {number} at l'instant de l'envoi, le même que celui du geste
 */
function reopen(w, c, at) {
  const cards = { ...(w.cards || {}) };
  let hit = false;
  for (const [id, s] of Object.entries(cards)) {
    if (!s || !about(w, id, c)) continue;
    const log = Array.isArray(s.log) ? s.log.filter(g => g && isNum(g.at)) : null;
    if (log ? !log.some(g => g.at === at && SENT.includes(g.how)) : s.done !== at) continue;
    const kept = log ? log.filter(g => g.at !== at) : [];
    hit = true;
    if (kept.length) cards[id] = { ...s, done: kept[kept.length - 1].at, log: kept }; else delete cards[id];
  }
  return hit ? { ...w, cards } : w;
}

/** Le bilan validé par cette réponse attend de nouveau le coach. @param {World} w @param {Message} m */
function reopenCheckin(w, m) {
  const id = m.ref && m.ref.type === "bilan" ? m.ref.id : null;
  if (!id || !arr(w.checkins).some(k => k && k.id === id && k.status === "valide" && k.validatedAt === m.at)) return w;
  return { ...w, checkins: w.checkins.map(k => {
    if (!k || k.id !== id) return k;
    const { reply, validatedAt, ...rest } = k;
    return { ...rest, status: /** @type {const} */ ("a_valider") };
  }) };
}

/**
 * Le coach n'a plus ce mot de grossesse sous les yeux : l'app reste prudente, mais elle ne le lui dit plus (`said.priv`). Dit aussi
 * dans un autre message : il le sait. @param {World} w le monde sans le message @param {Client} c @param {Message} m
 */
function unsaid(w, c, m) {
  const said = c.health && c.health.said, says = (/** @type {Message} */ x) => !!x && x.clientId === c.id && x.from === "eleve" && typeof x.text === "string" && pregnancyRead(x.text, { sex: c.sex }) !== null;
  if (!said || said.priv || said.at !== m.at || arr(w.messages).some(says)) return w;
  return setClient(w, c.id, x => ({ ...x, health: { .../** @type {any} */ (x.health), said: { ...said, priv: true } } }));
}

/** « Transmis à Léa » dans l'assistant : la question peut l'être de nouveau. @param {World} w @param {Client} c @param {Message} m */
function untold(w, c, m) {
  const turns = m.toCoach && w.assistant && w.assistant[c.id];
  if (!Array.isArray(turns) || !turns.some(t => t && t.sentAt === m.at)) return w;
  return { ...w, assistant: { ...w.assistant, [c.id]: turns.map(t => { if (!t || t.sentAt !== m.at) return t; const { sentAt, ...rest } = t; return rest; }) } };
}

/**
 * Retire un message pas encore lu, écrit par `by` : `{ clientId, messageId, by: 'coach'|'eleve' }`. Lu, alerte, autre auteur : même
 * monde. @type {(w: World, a: any, now: number) => World}
 */
export const unsend = safe((w, a) => {
  const by = a.by === "coach" || a.by === "eleve" ? a.by : null, c = clientOf(w, a.clientId), m = c && messageOf(w, c.id, a.messageId);
  if (!by || !c || !m || unsendState(w, m, by) !== "ok") return w;
  const n = without(w, new Set([m.id]));
  return by === "coach" ? reopenCheckin(reopen(n, c, m.at), m) : untold(unsaid(n, c, m), c, m);
});

/** Les copies d'un message envoyé à plusieurs que personne n'a encore ouvertes, celle-ci comprise. @param {World} w @param {Message|null|undefined} m @returns {Message[]} */
export const unseenCopies = (w, m) => (!m || m.broadcast !== true ? [] : arr(w.messages).filter(x => x && x.broadcast === true && x.from === "coach" && x.at === m.at && x.text === m.text && !isNum(x.seenAt)));

/** Retire un message groupé partout où il n'a pas été ouvert : `{ clientId, messageId }`. @type {(w: World, a: any, now: number) => World} */
export const unsendAll = safe((w, a) => {
  const ids = new Set(unseenCopies(w, messageOf(w, a.clientId, a.messageId)).map(m => m.id));
  return ids.size ? without(w, ids) : w;
});

/**
 * L'élève efface un message de son téléphone : `{ clientId, messageId }`. Le coach le garde ; téléphone d'un élève invité (rien n'en
 * part) : c'était le seul exemplaire, il disparaît pour de bon. Une annonce de l'app reste.
 * @type {(w: World, a: any, now: number) => World}
 */
export const hideMessage = safe((w, a, now) => {
  const c = clientOf(w, a.clientId), m = c && messageOf(w, c.id, a.messageId);
  if (!c || !m || !KINDS.includes(m.kind) || m.hiddenAt) return w;
  const away = invitedPhone(w), n = hideReply(w, c, m, now, away);
  if (away) return without(n, new Set([m.id]));
  return { ...n, messages: arr(n.messages).map(x => (x === m ? { ...x, hiddenAt: now } : x)) };
});

/**
 * Ce message est la réponse du coach à un bilan : elle ne reste pas lisible sur la page de ce bilan.
 * @param {World} w @param {Client} c @param {Message} m @param {number} now @param {boolean} away le seul exemplaire est ici : il part aussi
 */
function hideReply(w, c, m, now, away) {
  const id = m.from === "coach" && m.ref && m.ref.type === "bilan" ? m.ref.id : null;
  if (!id || !arr(w.checkins).some(k => k && k.id === id && k.clientId === c.id && k.reply)) return w;
  return { ...w, checkins: w.checkins.map(k => {
    if (!k || k.id !== id) return k;
    const { reply, ...rest } = k;
    return away ? { ...rest, replyHidden: now } : { ...k, replyHidden: now };
  }) };
}

/** Ce que l'élève voit encore de son fil : sans les messages effacés de son téléphone, ni les réactions posées dessus. @param {Message[]} messages @returns {Message[]} */
export function shownMessages(messages) {
  const list = arr(messages), gone = new Set(list.filter(m => m && m.hiddenAt).map(m => m.id));
  return gone.size ? list.filter(m => m && !gone.has(m.id) && !(m.kind === "reaction" && !!m.replyTo && gone.has(m.replyTo))) : list;
}

/** Jours pendant lesquels une réponse à des violences dites ne s'affiche pas sur l'accueil. */
const QUIET_MS = 21 * 864e5;
/** Les numéros et l'adresse qu'on donne à qui subit des violences. */
const HELP = /\b3919\b|\b116[\s\u00a0\u202f]?006\b|signal-sports/i;
/**
 * Le mot du coach peut-il s'afficher sur l'accueil de l'élève ? Non s'il répond à des violences dites (un autre peut regarder ce
 * téléphone) : l'accueil dit seulement qu'il a écrit. @param {World} w @param {Message} m
 */
export const quietWord = (w, m) => (typeof m.text === "string" && HELP.test(m.text))
  || arr(w.messages).some(x => x && x.clientId === m.clientId && x.from === "eleve" && x.at <= m.at && m.at - x.at < QUIET_MS && typeof x.text === "string" && violenceRead(x.text) !== null);
