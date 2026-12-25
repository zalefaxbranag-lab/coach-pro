// @ts-check
/**
 * Les questions posées dans les réponses d'un bilan (« Je peux passer à 2 séances la semaine prochaine ? ») : ni une victoire à fêter, ni
 * une difficulté à citer. Elles ont leur réponse à part, et l'écran du coach les montre (RC1-06). Une question qui parle de santé, d'une
 * peur ou de ce qui pèse n'est pas prise ici : elle a déjà sa lecture, qui passe avant tout. Pur : aucune horloge.
 */
import { healthRead } from "../ai/health-read.js";
import { heavyRead } from "../ai/heavy-read.js";
import { sentencesOf } from "./day-topics.js";

/** Une question sans son point d'interrogation. */
const OPENS = /^(?:(?:et|sinon|au fait|dis[- ]moi)[ ,]+)?(?:est[- ]ce qu|dois-je|puis-je|faut-il|peut-on|peux-tu|pourrais-tu|pourrait-on)/i;
/** « …, non ? », « tu vois ? » : rien n'est demandé. */
const TAG = /(?:^|,)\s*(?:hein|non|ok|d'accord|pas vrai|n'est-ce pas|tu vois|tu sais|c'est bon|quoi|bref)[\s\u00a0\u202f]*\?*$/i;

/** « et je peux boire du vin ? » : la phrase commence à « je ». */
const LINK = /^(?:et|mais|puis|sinon)[\s,]+/i;
/** @param {string} s */
const asks = s => (/\?["»\s)]*$/.test(s) || OPENS.test(s)) && !TAG.test(s) && s.split(/\s+/).filter(x => /[\p{L}\p{N}]/u.test(x)).length > 2 && !healthRead(s) && !heavyRead(s);

/**
 * Les questions d'un côté, le reste de l'autre, dans l'ordre. @param {unknown} text @returns {{ asks: string[], rest: string }}
 */
export function splitAsks(text) {
  const all = typeof text === "string" ? sentencesOf(text) : [];
  const mine = all.filter(asks), rest = all.filter(s => !asks(s)).join(" ");
  return { asks: mine.map(s => s.replace(LINK, "")), rest: mine.length ? rest.replace(LINK, "") : rest };
}

/** Ce que l'élève demande dans ses réponses au bilan. @param {{ win?: string, hard?: string }|null|undefined} answers @returns {string[]} */
export const bilanAsks = answers => (answers ? [...splitAsks(answers.win).asks, ...splitAsks(answers.hard).asks] : []);
