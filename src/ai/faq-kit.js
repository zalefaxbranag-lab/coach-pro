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
/** Ses séances à venir, celle du jour d'abord si elle reste à faire. @param {Who} a @returns {import("./faq.js").Ahead[]} */
export const ahead = a => (Array.isArray(a.c.ahead) ? a.c.ahead.filter((/** @type {any} */ x) => x && typeof x.word === "string" && x.word) : []);
/** La prochaine séance, en une phrase, ou "". @param {Who} a */
export const nextLine = a => { const x = ahead(a).find(d => d.word !== "aujourd'hui"); return x ? `Ta prochaine séance est ${x.word}.` : ""; };
/** « Dis-le à Léa », ou rien en solo. @param {Who} a @param {string} text */
export const tell = (a, text) => (a.coach ? text : "");
/**
 * Où se corrige une pesée, sur les vrais boutons : celle du jour sur sa carte, une plus ancienne sous la courbe de Progrès (poids caché :
 * plus de courbe, donc par le jour, dans Séances). `s` : le même endroit en quelques mots, pour le milieu d'une phrase.
 * @param {Who} a @returns {{ t: string, s: string, go: string }}
 */
export const fixWeigh = a => {
  const { weigh, weighed, hidden } = a.c, home = weigh === undefined || weigh === "today", card = home ? "sur « Aujourd'hui », dans « Mon poids »" : "dans Progrès, sous « Poids »";
  const old = hidden ? "dans Séances, « Noter ou corriger un jour passé »" : "dans Progrès, sous la courbe de ton poids, « Corriger une pesée »";
  if (weighed === "jour") return { t: `Celle d'aujourd'hui : ${card}, touche « Modifier » ; tu changes le chiffre, ou tu la retires. Une plus ancienne : ${old}, jusqu'à sept jours en arrière.`, s: `${card}, avec « Modifier »`, go: home ? "pesee" : "poids" };
  if (weighed === "") return { t: `Une pesée se corrige pendant sept jours, et je n'en vois aucune sur cette période. Note celle d'aujourd'hui, ${card} : c'est elle qui comptera.`, s: old, go: home ? "pesee" : "poids" };
  return { t: hidden ? "Dans Séances, touche « Noter ou corriger un jour passé », choisis le jour, puis sa pesée. Tu peux revenir jusqu'à sept jours en arrière." : "Dans Progrès, sous la courbe de ton poids, touche « Corriger une pesée ». Tu peux revenir jusqu'à sept jours en arrière.", s: old, go: hidden ? "seances" : "poids" };
};
