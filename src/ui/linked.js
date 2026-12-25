// @ts-check
import { html } from "../lib/html.js";
import { linkParts } from "../lib/links.js";

/**
 * Un texte écrit par quelqu'un, ses liens à toucher : la vidéo d'un exercice, une visio, une page de paiement. L'app reste ouverte derrière.
 * @param {unknown} text @param {(s: string) => string} [words] typographie des mots autour, jamais du lien
 */
export function linked(text, words = s => s) {
  return linkParts(text).map((p, i) => (typeof p === "string" ? words(p)
    : html`<a key=${i} class="txt-link" href=${p.href} target="_blank" rel="noopener noreferrer">${p.text}</a>`));
}
