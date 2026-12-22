// @ts-check
/**
 * Les mensurations : cinq tours, en centimètres, et comment retrouver le même endroit la fois d'après. Un mètre de couture suffit.
 * `min`, `max` : au-delà, une faute de frappe (`measureCheck`, plausible.js) ; sous `thin`, on demande : un mètre de couture porte aussi
 * les pouces, et « 34 » y fait 86,5 cm. `low` : dans une phrase (« ton tour de taille »).
 * Un tour se note, il ne se juge pas : ni norme, ni but, ni rapport taille sur hanches.
 */

/** @typedef {'taille'|'hanches'|'poitrine'|'cuisse'|'bras'} MeasureId */
/** @typedef {{ id: MeasureId, name: string, low: string, how: string, min: number, thin: number, max: number }} Measure */

/** @type {readonly Measure[]} */
export const MEASURES = Object.freeze([
  { id: "taille", name: "Tour de taille", low: "tour de taille", how: "À hauteur du nombril, ventre relâché.", min: 40, thin: 52, max: 220 },
  { id: "hanches", name: "Tour de hanches", low: "tour de hanches", how: "Au plus large des fesses, pieds joints.", min: 50, thin: 65, max: 220 },
  { id: "poitrine", name: "Tour de poitrine", low: "tour de poitrine", how: "Au plus large, bras le long du corps.", min: 50, thin: 62, max: 200 },
  { id: "cuisse", name: "Tour de cuisse", low: "tour de cuisse", how: "À mi-cuisse, toujours la même jambe.", min: 25, thin: 34, max: 110 },
  { id: "bras", name: "Tour de bras", low: "tour de bras", how: "Au milieu du bras, relâché, toujours le même.", min: 15, thin: 20, max: 70 },
]);

/** @param {unknown} id @returns {Measure|undefined} */
export const measureOf = id => MEASURES.find(m => m.id === id);
