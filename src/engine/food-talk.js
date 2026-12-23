// @ts-check
/**
 * L'élève a écrit ne plus manger, ou ne plus avoir ses règles (`heavyRead`) : tant que c'est récent, l'app ne propose aucune baisse de
 * calories, et dit pourquoi au coach. Lu dans ce que le coach a sous les yeux, le fil et les réponses aux bilans ; jamais dans ce qui
 * est dit à l'assistant. Rien n'est noté à part : le message fait foi. Le coach garde la main sur la cible. Pur.
 */
import { heavyRead } from "../ai/heavy-read.js";
import { fmtDM } from "../lib/dates.js";
import { underEats } from "./heavy-replies.js";
import { toldMother } from "./care.js";
import { arr } from "./ops.js";
import { dayKeyOf, isNum, tzOf } from "./util.js";
import { quoted } from "./said.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {{ text: string, at: number }} FoodTalk */

/** Trois semaines : trois bilans. */
const RECENT_MS = 21 * 86400000;

/** Ce texte dit-il qu'il mange trop peu ? @param {Client|null|undefined} c @param {unknown} text */
export function saysUnderEats(c, text) {
  const kind = heavyRead(text);
  return underEats(kind) && !(kind === "absentes" && !!toldMother(c));
}

/** Le dernier message, ou la dernière réponse à un bilan, qui le dit ; null : rien de récent. @param {World} world @param {Client} c @param {number} now @returns {FoodTalk|null} */
export function foodTalk(world, c, now) {
  const recent = (/** @type {unknown} */ at) => isNum(at) && at <= now && now - at <= RECENT_MS;
  /** @type {FoodTalk[]} */
  const said = [];
  for (const m of arr(world.messages)) if (m && m.clientId === c.id && m.from === "eleve" && m.text && recent(m.at)) said.push({ text: String(m.text), at: m.at });
  for (const k of arr(world.checkins)) {
    const a = k && k.clientId === c.id && k.answers, at = k && k.submittedAt;
    if (a && isNum(at) && recent(at)) for (const text of [a.hard, a.win]) if (text) said.push({ text, at });
  }
  return said.sort((x, y) => y.at - x.at).find(x => saysUnderEats(c, x.text)) || null;
}

/** Pourquoi aucune baisse n'est proposée, pour le coach. @param {Client} c @param {FoodTalk} talk */
export const foodTalkLine = (c, talk) => `${c.firstName || "Ton élève"} t'a écrit ${quoted(talk.text)} le ${fmtDM(dayKeyOf(talk.at, tzOf(c)))} : l'app ne propose aucune baisse de calories pour le moment. Tu gardes la main sur sa cible.`;
