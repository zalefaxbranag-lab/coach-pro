// @ts-check
/**
 * Grossesse ou accouchement récent : ce que les séances écartent (ELV-06). Une seule liste, lue par la séance du jour, les
 * remplacements, l'accueil en solo, la fiche et l'éditeur du coach. Ce n'est pas un avis médical : l'app s'abstient, et
 * renvoie vers la sage-femme ou le médecin.
 * - les sauts et les rebonds (`impactOf`) ;
 * - le plat ventre, ou le ventre appuyé, tels que les fiches les décrivent (« Allonge-toi sur le ventre », « Cale tes hanches
 *   sur l'appui ») ; les pompes au sol aussi : le ventre descend vers le sol ;
 * - les abdos forcés : relevés de buste et de jambes, planches, torsions chargées ;
 * - l'effort soutenu : au-dessus de « modéré » dans `effort.js` (barre libre, fentes, course, enchaînements du corps entier).
 * À choix égal, un remplaçant ne se fait pas non plus allongé sur le dos.
 * Pur : des données et des phrases, aucun état.
 */
import { effortOf, impactOf } from "./effort.js";

/** À plat ventre, ou le ventre appuyé (contre un dossier, une barre posée sur le bassin). */
const PRONE = new Set(["superman", "ytw", "leg-curl", "extension-lombaires", "rowing-poitrine-appuyee", "reverse-pec-deck", "hip-thrust",
  "pompes", "pompes-genoux", "pompes-pieds-sureleves", "pompes-diamant", "nordic"]);
/** Abdos forcés : le ventre se plie, se tord ou porte le corps. */
const ABS = new Set(["crunch", "crunch-velo", "crunch-oblique", "crunch-poulie", "releve-jambes", "releve-genoux-suspendu", "releve-jambes-suspendu",
  "toes-to-bar", "russian-twist", "bucheron-poulie", "roue-abdos", "hollow", "gainage-planche", "gainage-planche-genoux", "gainage-lateral",
  "gainage-lateral-genoux", "shoulder-taps", "copenhague", "mountain-climbers", "burpees-sans-saut", "pompes-pike", "genoux-poitrine", "dead-bug"]);
/** Allongé sur le dos : possible, mais jamais choisi par l'app quand autre chose convient. */
const ON_BACK = new Set(["pont-fessier", "pont-fessier-une-jambe", "leg-curl-ballon", "developpe-couche-halteres", "developpe-sol",
  "ecarte-halteres", "pullover-haltere", "extension-thoracique", "etirement-fessiers"]);
/** « Modéré » (effort.js) : au-dessus, c'est un effort soutenu. */
const MODERATE = 3;

/** Ce qui écarte un exercice, ou null. @param {unknown} id @returns {'saut'|'ventre'|'abdos'|'effort'|null} */
export function pregnancyBar(id) {
  if (typeof id !== "string" || !id) return null;
  if (impactOf(id) > 0) return "saut";
  if (PRONE.has(id)) return "ventre";
  if (ABS.has(id)) return "abdos";
  return effortOf(id) > MODERATE ? "effort" : null;
}
/** @param {{ id: string }} e */
export const pregnancyAvoids = e => pregnancyBar(e.id) !== null;
/** @param {{ id: string }} e */
export const pregnancyLast = e => ON_BACK.has(e.id);

/**
 * Un programme reste lui-même pour une grossesse : un exercice sur cinq remplacé au plus. Les autres s'adaptent aussi, mais ne se
 * proposent pas (l'accueil en solo, « Changer de programme »). `share` : la part remplacée, les plus doux d'abord.
 * @param {{ sessions?: { blocks?: { items?: { exerciseId?: string|null }[] }[] }[] }|null|undefined} program
 * @returns {{ share: number, ok: boolean }}
 */
export function pregnancyFit(program) {
  const ids = ((program && program.sessions) || []).flatMap(s => ((s && s.blocks) || []).flatMap(b => ((b && b.items) || []).map(it => it && it.exerciseId))).filter(Boolean);
  const share = ids.length ? ids.filter(id => pregnancyBar(id)).length / ids.length : 0;
  return { share, ok: share <= 0.2 };
}

/** Ce que la séance n'a plus, en mots simples. */
export const PREGNANCY_WITHOUT = "pas de saut, rien à plat ventre, pas d'abdos forcés ni d'effort soutenu";
/** Règle montrée au coach pour un exercice changé. */
export const PREGNANCY_RULE = `Grossesse ou accouchement récent : ${PREGNANCY_WITHOUT}. Un exercice plus doux prend la place.`;
/** Consigne d'un cardio. */
export const PREGNANCY_PACE = "À ton rythme\u00a0: tu dois pouvoir parler pendant l'effort.";

/** @typedef {{ unsure?: boolean, said?: boolean }} CareSaid */
/** D'où l'app le sait, au début d'une phrase. @param {CareSaid} care */
const head = care => (care.said ? "Grossesse ou accouchement récent, d'après ce que tu as écrit" : care.unsure ? "Grossesse ou accouchement récent, par prudence" : "Grossesse ou accouchement récent");

/**
 * Pourquoi la séance est prudente. `short` : séance courte, ses deux séries restent.
 * @param {CareSaid} care @param {boolean} [short]
 */
export const pregnancyWhy = (care, short = false) => `${head(care)}\u00a0: séance prudente${short ? "" : ", une série de moins"}, et l'app n'ajoute pas de poids\u00a0; ${PREGNANCY_WITHOUT}.`;

/** @type {Record<'saut'|'ventre'|'abdos'|'effort', string>} */
const SWAP = { saut: "sans saut", ventre: "sans te mettre à plat ventre", abdos: "sans forcer sur les abdos", effort: "plus doux" };
/** @type {Record<'saut'|'ventre'|'abdos'|'effort', string>} */
const GONE = { saut: "fait sauter ou rebondir", ventre: "se fait à plat ventre, ou le ventre appuyé", abdos: "force sur les abdos", effort: "demande un effort soutenu" };
/** « Superman → Bird-dog : sans te mettre à plat ventre. » @param {string} name @param {string} to @param {unknown} id @param {string} [tail] */
export const pregnancySwap = (name, to, id, tail = "") => `${name} → ${to}${tail} : ${SWAP[pregnancyBar(id) || "effort"]}.`;
/** « Retiré : Superman se fait à plat ventre, et rien d'assez doux ne le remplace. » @param {string} name @param {unknown} id */
export const pregnancyGone = (name, id) => `Retiré : ${name} ${GONE[pregnancyBar(id) || "effort"]}, et rien d'assez doux ne le remplace.`;

/** Les deux phrases ci-dessus, relues : une séance notée garde ses raisons sans leur règle. */
const WHY = new RegExp(` : (?:${Object.values(SWAP).join("|")})\\.$|^Retiré : .+ (?:${Object.values(GONE).join("|")}), et rien d'assez doux`);
/**
 * Raison d'un exercice changé pour une grossesse que le coach ne connaît pas (dite dans un échange privé) : il lit l'échange, pas
 * la raison (engine/shared.js).
 * @param {{ health?: { answers?: Record<string, boolean>, said?: { priv?: boolean } }|null }|null|undefined} client @param {string} why @param {string} [rule]
 */
export function pregnancyHushed(client, why, rule = "") {
  if (rule !== PREGNANCY_RULE && !WHY.test(why)) return false;
  const h = client && client.health;
  return !(h && ((h.answers && h.answers.grossesse === true) || (h.said && !h.said.priv)));
}
