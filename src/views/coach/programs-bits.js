// @ts-check
/**
 * Petits morceaux partagés par les écrans Programmes, Éditeur, Import et Assignation (lot D2) :
 * libellés d'objectif et de niveau, icône d'objectif, pile d'avatars, chiffres d'un programme, `memo` léger.
 */
import { html, h } from "../../lib/html.js";
import { Avatar } from "../../ui/components.js";
import { GOALS, LEVELS, sessionMinutes, itemsOf } from "../../domain/program.js";
import { getTemplate } from "../../domain/templates.js";
import { plural } from "../../lib/format.js";
import { useWorld } from "../../lib/store.js";
import { wordPlural } from "./shell.js";

/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Client} Client */

/** Icône de chaque objectif. */
export const GOAL_ICON = /** @type {Record<string, string>} */ ({
  remise_en_forme: "activity", perte_de_poids: "flame", prise_de_muscle: "dumbbell", force: "zap",
  course: "footprints", sante_bien_etre: "heart", performance: "target",
});
/** @param {string|undefined} id */
export const goalIcon = id => GOAL_ICON[id || ""] || "clipboard-list";
/** @param {string|undefined} id */
export const goalLabel = id => (GOALS.find(g => g.id === id) || { label: "Objectif libre" }).label;
/** @param {string|undefined} id */
export const levelLabel = id => (LEVELS.find(l => l.id === id) || { label: "Tous niveaux" }).label;

/** Modèle de la bibliothèque intégrée (jamais modifiable). @param {Program|null|undefined} p */
export const isLibrary = p => !!p && !p.clientId && !!getTemplate(p.id);

/** « 3 élèves », « 1 client ». @param {number} n @param {string|undefined} word */
export const studentsLabel = (n, word) => plural(n, word || "élève", wordPlural(word));

/** Le mot du coach pour ses élèves (« élève », « client », « athlète ») et son pluriel. */
export function useWord() {
  const w = useWorld();
  const word = (w.coach && w.coach.word) || "élève";
  return { word, words: wordPlural(word) };
}
const VOWEL = /^[aeiouyhàâäéèêëîïôöûùü]/i;
/** « l'élève », « le client ». @param {string} word */
export const leMot = word => (VOWEL.test(word) ? `l'${word}` : `le ${word}`);
/** « ≈ 45 min » insécable : la durée ne se coupe jamais en fin de ligne. @param {number} m */
export const approxMin = m => `\u2248\u00a0${m}\u00a0min`;
/** Guillemets français avec espaces insécables : « Mes programmes » ne se coupe jamais avant le ». @param {string} s */
export const quote = s => `\u00ab\u00a0${s}\u00a0\u00bb`;
/** « à l'élève », « au client ». @param {string} word */
export const auMot = word => (VOWEL.test(word) ? `à l'${word}` : `au ${word}`);

/** Chiffres d'un programme : séances, exercices, durée moyenne d'une séance (min, 0 si inconnue). @param {Program} p */
export function programFacts(p) {
  const sessions = Array.isArray(p.sessions) ? p.sessions : [];
  let items = 0;
  /** @type {number[]} */
  const mins = [];
  for (const s of sessions) {
    items += itemsOf(s).length;
    const m = sessionMinutes(s);
    if (m > 0) mins.push(m);
  }
  const avg = mins.length ? Math.max(5, Math.round(mins.reduce((a, b) => a + b, 0) / mins.length / 5) * 5) : 0;
  return { sessions: sessions.length, items, minutes: avg };
}

/**
 * Pile d'avatars (3 au plus, puis « +n »). Purement décorative : le texte à côté dit le nombre.
 * @param {{ people: Client[], max?: number }} p
 */
export function AvatarStack({ people, max = 3 }) {
  if (!people.length) return null;
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return html`<span class="cb-stack" aria-hidden="true">
    ${shown.map(c => html`<${Avatar} key=${c.id} person=${c} size="s" />`)}
    ${more > 0 && html`<span class="cb-stack-more tnum">+${more}</span>`}
  </span>`;
}

/**
 * Composant mémorisé (comparaison superficielle des propriétés), comme `memo` de preact/compat.
 * Les enfants (`children`) changent à chaque rendu : ne passer que des données et des fonctions stables.
 * @template P @param {(props: P) => any} fn @returns {(props: P) => any}
 */
export function memo(fn) {
  /** @this {any} @param {any} next */
  function shouldUpdate(next) {
    const prev = this.props;
    for (const k in prev) if (!(k in next)) return true;
    for (const k in next) if (next[k] !== prev[k]) return true;
    return false;
  }
  /** @this {any} @param {any} props */
  function Memoed(props) {
    this.shouldComponentUpdate = shouldUpdate;
    return h(/** @type {any} */ (fn), props);
  }
  return /** @type {any} */ (Memoed);
}
