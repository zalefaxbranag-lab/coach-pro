// @ts-check
/**
 * Fil élève ↔ coach : mise en forme pure de la conversation (aucun DOM, aucune horloge).
 * - séparateurs de jour (jour calendaire du fuseau de l'élève : un message à 1 h du matin est daté de ce jour-là) ;
 * - bulles regroupées (même auteur, même jour, moins de 10 min d'écart) : coins et heure sur la dernière du groupe ;
 * - réactions rattachées au message visé (pastilles), réactions libres en petites lignes ;
 * - ligne « Nouveaux messages » avant le premier message du coach non lu à l'ouverture ;
 * - pagination : seuls les `limit` derniers messages sont rendus.
 */
import { calendarKey, diffDays, weekday, dayName, fmtDM } from "../../lib/dates.js";
import { cap } from "../../lib/format.js";
import { deNom } from "../../engine/words.js";
import { shownMessages } from "../../engine/unsend.js";
import { written } from "../../engine/util.js";

/** @typedef {import("../../lib/types.js").Message} Message */
/**
 * @typedef {{ t:'day', key:string, label:string }
 *   | { t:'unread', key:string }
 *   | { t:'event', key:string, m:Message }
 *   | { t:'react', key:string, m:Message }
 *   | { t:'msg', key:string, m:Message, mine:boolean, first:boolean, last:boolean }} Row
 */
/** @typedef {{ emoji:string, count:number, mine:boolean, coach:boolean, ids:string[] }} ReactionPill */

/**
 * Typographie française à l'affichage : l'espace avant « ! ? : ; » et à l'intérieur des guillemets devient
 * insécable, pour qu'un « ! » ne commence jamais une ligne. Le texte reste du texte (rien n'est interprété).
 * @param {unknown} text @returns {string}
 */
export function frSpace(text) {
  return typeof text === "string" ? text.replace(/ ([!?:;»])/g, "\u00a0$1").replace(/« /g, "«\u00a0") : "";
}

/**
 * Annonces de l'app dans le fil de l'élève, sans jargon : « RPE 7 » (texte du moteur) devient « effort 7/10 ».
 * @param {unknown} text @returns {string}
 */
export function plainEvent(text) {
  return typeof text === "string" ? text.replace(/\bRPE\s+(\d+(?:[.,]\d+)?)(?:\s*\/\s*10)?/g, "effort $1/10") : "";
}

/** Mot du coach pour ses élèves, au pluriel. @type {Record<string, string>} */
const WORDS = { "élève": "élèves", client: "clients", "athlète": "athlètes" };

/**
 * Mention d'un envoi groupé du coach (K3, `message.broadcast`) en tête de la bulle : « À tous les élèves de Léa »
 * (« clients », « athlètes » selon le mot du coach). L'élève sait que ce message n'est pas que pour lui.
 * @param {{ firstName?: unknown, word?: unknown }|null|undefined} coach @returns {string}
 */
export function groupLabel(coach) {
  const who = coach && typeof coach.word === "string" && WORDS[coach.word] ? WORDS[coach.word] : "élèves";
  const name = coach && typeof coach.firstName === "string" ? coach.firstName.trim() : "";
  return name ? `À tous les ${who} ${deNom(name)}` : `À tous les ${who} de ton coach`;
}

/** Écart maximal entre deux bulles d'un même groupe. */
export const GROUP_GAP_MS = 10 * 60 * 1000;
/** Émojis proposés pour réagir à un message du coach. */
export const REACTIONS = Object.freeze(["👍", "❤️", "💪", "🔥"]);

/**
 * Libellé d'un séparateur de jour : « Aujourd'hui », « Hier », « Mardi », « Lundi 14 déc. » (+ année si autre).
 * @param {string} key  jour calendaire du message @param {string} today  jour calendaire courant
 */
export function dayLabel(key, today) {
  const n = diffDays(today, key);
  if (n === 0) return "Aujourd'hui";
  if (n === -1) return "Hier";
  const name = cap(dayName(weekday(key)));
  if (n < -1 && n > -7) return name;
  const y = key.slice(0, 4);
  return `${name} ${fmtDM(key)}${y !== today.slice(0, 4) ? ` ${y}` : ""}`;
}

/**
 * Messages de l'élève dans l'ordre chronologique (stable : à égalité d'heure, l'ordre du monde), sans ceux effacés de son téléphone.
 * @param {Message[]} messages @param {string} clientId
 */
export function threadOf(messages, clientId) {
  return shownMessages(messages)
    .map((m, i) => ({ m, i }))
    .filter(x => x.m && x.m.clientId === clientId && Number.isFinite(x.m.at))
    .sort((a, b) => a.m.at - b.m.at || a.i - b.i)
    .map(x => x.m);
}

/**
 * Réactions par message visé.
 * @param {Message[]} list  messages du fil (ordre chronologique)
 * @returns {Map<string, ReactionPill[]>}
 */
export function reactionsByTarget(list) {
  const ids = new Set(list.filter(m => m.kind !== "reaction").map(m => m.id));
  /** @type {Map<string, Map<string, ReactionPill>>} */
  const acc = new Map();
  for (const m of list) {
    const to = /** @type {any} */ (m).replyTo;
    if (m.kind !== "reaction" || typeof to !== "string" || !ids.has(to) || !m.text) continue;
    let byEmoji = acc.get(to);
    if (!byEmoji) { byEmoji = new Map(); acc.set(to, byEmoji); }
    const p = byEmoji.get(m.text) || { emoji: m.text, count: 0, mine: false, coach: false, ids: [] };
    p.count += 1;
    p.ids.push(m.id);
    if (m.from === "eleve") p.mine = true;
    if (m.from === "coach") p.coach = true;
    byEmoji.set(m.text, p);
  }
  /** @type {Map<string, ReactionPill[]>} */
  const out = new Map();
  for (const [k, v] of acc) out.set(k, [...v.values()]);
  return out;
}

/**
 * Lignes à afficher.
 * @param {Message[]} list  messages du fil (ordre chronologique, réactions comprises)
 * @param {{ tz:string, today:string, unreadFrom?:string|null, limit?:number }} o
 * @returns {{ rows: Row[], hidden: number, lastMine: string|null }}
 */
export function buildRows(list, o) {
  const targets = new Set(list.filter(m => m.kind !== "reaction").map(m => m.id));
  // Les réactions rattachées à un message affiché vivent sous ce message, pas dans le fil.
  const visible = list.filter(m => !(m.kind === "reaction" && typeof /** @type {any} */ (m).replyTo === "string" && targets.has(/** @type {any} */ (m).replyTo)));
  const limit = Number.isInteger(o.limit) && /** @type {number} */ (o.limit) > 0 ? /** @type {number} */ (o.limit) : visible.length;
  const hidden = Math.max(0, visible.length - limit);
  const shown = visible.slice(hidden);
  /** @type {Row[]} */
  const rows = [];
  let lastDay = "";
  /** @type {Message|null} */
  let prev = null;
  let lastMine = null;
  for (let i = 0; i < shown.length; i++) {
    const m = shown[i];
    const day = calendarKey(m.at, o.tz);
    if (day !== lastDay) { rows.push({ t: "day", key: `d-${day}`, label: dayLabel(day, o.today) }); lastDay = day; prev = null; }
    if (o.unreadFrom && m.id === o.unreadFrom) { rows.push({ t: "unread", key: "unread" }); prev = null; }
    if (m.from === "app" || m.kind === "evenement") { rows.push({ t: "event", key: m.id, m }); prev = null; continue; }
    if (m.kind === "reaction") { rows.push({ t: "react", key: m.id, m }); prev = null; continue; }
    const mine = m.from === "eleve";
    if (mine) lastMine = m.id;
    const first = !prev || prev.from !== m.from || m.at - prev.at > GROUP_GAP_MS;
    if (!first) {
      const before = /** @type {Row & {t:'msg'}} */ (rows[rows.length - 1]);
      if (before && before.t === "msg") before.last = false;
    }
    rows.push({ t: "msg", key: m.id, m, mine, first, last: true });
    prev = m;
  }
  return { rows, hidden, lastMine };
}

/**
 * Premier message du coach non lu (pour la ligne « Nouveaux messages »), ou null.
 * @param {Message[]} list @param {number} now
 */
export function firstUnread(list, now) {
  const m = list.find(x => x.from === "coach" && x.kind !== "reaction" && !x.seenAt && written(x.at, now));
  return m ? m.id : null;
}

/**
 * Note vocale : hauteurs de barres stables pour un même fichier (aucun calcul audio).
 * @param {string} seed @param {number} [n]
 */
export function waveBars(seed, n = 32) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  /** @type {number[]} */
  const out = [];
  for (let i = 0; i < n; i++) {
    h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
    const r = ((h >>> 0) % 1000) / 1000;
    // enveloppe douce : plus bas aux extrémités, comme une voix
    const env = 0.55 + 0.45 * Math.sin(Math.PI * (i + 0.5) / n);
    out.push(Math.round((0.18 + 0.82 * r * env) * 100) / 100);
  }
  return out;
}
