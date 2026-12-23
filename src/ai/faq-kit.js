// @ts-check
/** De quoi écrire une réponse toute prête (faq-more.js, faq-fears.js). */

/** @typedef {import("./faq.js").Who} Who */
/** @typedef {import("./faq.js").Said} Said */
/**
 * Un sujet : sa lecture (`re`, sauf `not`) et sa réponse (`say`).
 * `soft` : l'IA d'abord, si elle est là (un ressenti, pas un fait) ; `over` : avant une douleur dite dans la même phrase ; `late` : après les sujets de faq-read.js.
 * @typedef {{ id: string, re: RegExp, not?: RegExp, say: (a: Who) => Said, soft?: true, over?: true, late?: true }} More
 */

export const r = String.raw;
/** @param {...string} parts */
export const any = (...parts) => new RegExp(parts.join("|"));
/** Des phrases, sans les vides. @param {(string|false|null|undefined)[]} parts */
export const say = (...parts) => parts.filter(Boolean).join(" ");
/** Un numéro ne se coupe pas en fin de ligne. @param {string} n */
export const tel = n => n.replace(/ /g, "\u00a0");
/** « Dis-le à Léa », ou rien en solo. @param {Who} a @param {string} text */
export const tell = (a, text) => (a.coach ? text : "");
