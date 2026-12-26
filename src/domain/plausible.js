// @ts-check
/**
 * Saisies étonnantes (VE-11) : la même question partout où l'élève donne un chiffre, à l'écran comme dans la dictée.
 * « 56 kg, vraiment ? Ta dernière pesée : 65 kg. » On demande, on ne corrige pas en silence, on ne refuse que
 * l'impossible, et jamais un jugement (« vraiment ? » porte sur le chiffre, pas sur le repas).
 *
 * Les seuils : une pesée à plus de 10 % (et 3 kg) de la dernière ; un repas au-delà de 3 000 kcal (deux raclettes : ça
 * existe, donc une question, pas un refus) ; au-delà de 10 000 kcal, aucun repas n'est possible, l'énergie n'est jamais
 * enregistrée ; plus de 12 h de sommeil, on demande ; plus de 16 h, c'est une faute de frappe.
 * Pur.
 */
import { kg as fmtKg, num } from "../lib/format.js";
import { parseMeal } from "./nutrition.js";

/** @typedef {import("../lib/types.js").Meal} Meal */
/** `fix` : la valeur proposée (bouton « Noter 69,8 kg »), `keep` : la saisie peut être gardée telle quelle.
 * @typedef {{ msg:string, fix:number|null, keep:boolean }} Doubt */

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);

/* ================= Pesée ================= */

/**
 * Pesée à faire confirmer avant de la noter (P1-2) : jamais ramenée en silence à 350 kg.
 * - hors de 25 à 350 kg : virgule oubliée ou en trop (« 698 » → 69,8 kg, « 6,98 » → 69,8 kg) proposée, sinon refus ;
 * - écart de plus de 10 % (et de 3 kg) avec la dernière pesée : « 96 kg, vraiment ? Ta dernière pesée : 69,8 kg. ».
 * Rien à demander : null. `hidden` : l'élève cache son poids, la question ne redit pas la dernière pesée.
 * @param {number} v @param {number|null} lastKg @param {boolean} [hidden] @returns {Doubt|null}
 */
export function weighCheck(v, lastKg, hidden = false) {
  const last = isNum(lastKg) && lastKg >= 25 && lastKg <= 350 ? lastKg : null;
  if (!(v >= 25 && v <= 350)) {
    // Virgule oubliée (698, 7020) ; virgule mal placée (6,98) seulement si la saisie en a une : « 4 » n'est pas « 40 ».
    const cands = [v / 10, v / 100, ...(Number.isInteger(v) ? [] : [v * 10])].map(x => Math.round(x * 10) / 10).filter(x => x >= 25 && x <= 350);
    const fix = cands.length ? cands.reduce((a, b) => (last !== null && Math.abs(b - last) < Math.abs(a - last) ? b : a)) : null;
    return fix !== null
      ? { msg: `${fmtKg(v)}, vraiment\u00a0? Tu voulais sans doute dire ${fmtKg(fix)}.`, fix, keep: false }
      : { msg: "Indique un poids entre 25 et 350 kg, par exemple 64,5.", fix: null, keep: false };
  }
  if (last !== null && Math.abs(v - last) >= 3 && Math.abs(v - last) / last > 0.1) {
    return { msg: hidden ? `${fmtKg(v)}, vraiment\u00a0? C'est loin de ta dernière pesée.` : `${fmtKg(v)}, vraiment\u00a0? Ta dernière pesée\u00a0: ${fmtKg(last)}.`, fix: null, keep: true };
  }
  return null;
}

/* ================= Mensurations ================= */

/** Un pouce, en centimètres : l'autre côté d'un mètre de couture. */
const INCH = 2.54;
/**
 * Tour à faire confirmer avant de le noter, comme une pesée :
 * - hors de ses bornes : la virgule oubliée (« 820 » → 82 cm), des mètres (« 0,82 ») ou des pouces (« 34 » → 86,5 cm) proposés, sinon refus ;
 * - très petit pour ce tour, sans dernière fois pour le confirmer : les pouces sont proposés, et « Oui, 45 cm » reste possible ;
 * - plus de 10 % d'écart (et 5 cm) avec la dernière fois : « 72 cm, vraiment ? La dernière fois : 92 cm. ».
 * Rien à demander : null. @param {import("./measures.js").Measure} m @param {number} v @param {number|null} lastCm @returns {Doubt|null}
 */
export function measureCheck(m, v, lastCm) {
  const cm = (/** @type {number} */ x) => `${num(x, 1)}\u00a0cm`, half = (/** @type {number} */ x) => Math.round(x * 2) / 2;
  const last = isNum(lastCm) ? lastCm : null, fits = (/** @type {number} */ x) => x >= m.min && x <= m.max;
  const inch = fits(half(v * INCH)) && half(v * INCH) >= m.thin ? half(v * INCH) : null;
  const inches = `${cm(v)}, vraiment\u00a0? Un mètre a deux côtés\u00a0: ${num(v, 1)} en pouces, ça fait ${inch !== null ? cm(inch) : ""}.`;
  if (!fits(v)) {
    const typo = [v / 10, ...(v < 3 && !Number.isInteger(v) ? [v * 100] : []), ...(Number.isInteger(v) ? [] : [v * 10])].map(half).filter(x => fits(x) && x >= m.thin);
    const fix = typo.length ? typo.reduce((a, b) => (last !== null && Math.abs(b - last) < Math.abs(a - last) ? b : a)) : null;
    if (fix !== null) return { msg: `${cm(v)}, vraiment\u00a0? Tu voulais sans doute dire ${cm(fix)}.`, fix, keep: false };
    return inch !== null ? { msg: inches, fix: inch, keep: false } : { msg: `Indique un ${m.low} entre ${m.min} et ${m.max}\u00a0cm.`, fix: null, keep: false };
  }
  if (last !== null && Math.abs(v - last) >= 5 && Math.abs(v - last) / last > 0.1) {
    // Un tour lu en pouces cette fois, en centimètres la dernière.
    if (inch !== null && Math.abs(inch - last) / last <= 0.1) return { msg: inches, fix: inch, keep: true };
    return { msg: `${cm(v)}, vraiment\u00a0? La dernière fois\u00a0: ${cm(last)}.`, fix: null, keep: true };
  }
  if (last === null && v < m.thin && inch !== null) return { msg: inches, fix: inch, keep: true };
  return null;
}

/* ================= Repas ================= */

/** Au-delà, on demande ; au-delà de `MEAL_MAX`, aucun repas : l'énergie n'est pas gardée. */
export const MEAL_ASK = 3000, MEAL_MAX = 10000;

/**
 * Énergie d'un repas à faire confirmer : « 3 120 kcal pour ce repas, vraiment ? ». null : rien à demander.
 * @param {unknown} kcal @returns {Doubt|null}
 */
export function mealAsk(kcal) {
  if (!isNum(kcal) || kcal <= MEAL_ASK) return null;
  const n = num(Math.round(kcal), 0);
  return kcal > MEAL_MAX ? { msg: `${n} kcal pour ce repas, vraiment\u00a0? Vérifie les nombres que tu as écrits.`, fix: null, keep: false }
    : { msg: `${n} kcal pour ce repas, vraiment\u00a0? Vérifie les quantités.`, fix: null, keep: true };
}

/** Repas déjà relus (le monde est immuable : même repas, même réponse). @type {WeakMap<object, { kcal:number, protein:number }>} */
const READ = new WeakMap();
const NONE = Object.freeze({ kcal: 0, protein: 0 });
/**
 * Énergie et protéines d'un repas enregistré, telles qu'elles comptent dans un total ou une moyenne. Un repas noté avant
 * que l'app sache lire « pizza 900 kcal » (936 000 kcal enregistrées) est relu dans ses propres mots : il ne fausse plus
 * sept jours de moyenne. Au-delà de `MEAL_MAX` sans mots pour le relire, il ne compte pas. Un repas copieux, bien décrit,
 * compte tel quel : la relecture dit la même chose.
 * @param {Meal|null|undefined} m @returns {{ kcal:number, protein:number }}
 */
export function mealNums(m) {
  if (!m || typeof m !== "object") return NONE;
  const kcal = isNum(m.kcal) && m.kcal > 0 ? m.kcal : 0, protein = isNum(m.protein) && m.protein > 0 ? m.protein : 0;
  if (kcal <= MEAL_ASK || (m.by === "ia" && kcal <= MEAL_MAX)) return protein <= 1000 ? { kcal, protein } : { kcal, protein: 0 };
  const hit = READ.get(m);
  if (hit) return hit;
  const p = parseMeal(m.text || m.label);
  const out = p && p.kcal < kcal ? { kcal: p.kcal > MEAL_MAX ? 0 : p.kcal, protein: p.kcal > MEAL_MAX ? 0 : p.protein } : kcal > MEAL_MAX ? NONE : { kcal, protein };
  READ.set(m, out);
  return out;
}

/** Glucides et lipides lus dans des mots, par texte : les mêmes repas reviennent souvent. @type {Map<string, { kcal:number, carbs:number, fat:number }>} */
const REST = new Map();
/** @param {string} text */
function restIn(text) {
  const hit = REST.get(text);
  if (hit) return hit;
  const p = parseMeal(text), r = p ? { kcal: p.kcal, carbs: p.carbs, fat: p.fat } : { kcal: 0, carbs: 0, fat: 0 };
  if (REST.size > 500) REST.clear();
  REST.set(text, r);
  return r;
}
/**
 * Calories, protéines, glucides et lipides d'un repas, tels qu'ils comptent (`mealNums`). Noté avant que l'app sache les glucides et les
 * lipides : lus dans ses mots, à l'échelle de ses calories ; illisibles, la part habituelle de ce qui reste après les protéines. @param {Meal|null|undefined} m @returns {{ kcal:number, protein:number, carbs:number, fat:number }}
 */
export function mealMacros(m) {
  const n = mealNums(m);
  if (!m || !n.kcal) return { ...n, carbs: 0, fat: 0 };
  if (isNum(m.carbs) || isNum(m.fat)) return { ...n, carbs: Math.max(0, m.carbs || 0), fat: Math.max(0, m.fat || 0) };
  const p = restIn(m.text || m.label || "");
  if (p.kcal > 0) { const f = n.kcal / p.kcal; return { ...n, carbs: Math.round(p.carbs * f), fat: Math.round(p.fat * f) }; }
  const rest = Math.max(0, n.kcal - 4 * n.protein);
  return { ...n, carbs: Math.round((rest * 0.55) / 4), fat: Math.round((rest * 0.45) / 9) };
}

/* ================= Sommeil ================= */

/** Heures de sommeil au plus dans une journée ; au-delà, une faute de frappe. */
export const SLEEP_MAX = 16;
/**
 * Heures de sommeil à faire confirmer : « 80 » (8 h ? 8,0 ?) n'est jamais ramené à 16 h en silence, « 14 » se demande.
 * @param {unknown} h @returns {Doubt|null}
 */
export function sleepCheck(h) {
  if (!isNum(h) || (h >= 0 && h <= 12)) return null;
  const hours = (/** @type {number} */ x) => `${num(x, 1)} h`;
  if (h > SLEEP_MAX || h < 0) {
    // « 730 » : 7 h 30 tapé sans le h ; « 80 », « 75 » : la virgule oubliée ; « 450 » : des minutes.
    const hm = Number.isInteger(h) && h >= 100 && h % 100 < 60 ? Math.floor(h / 100) + (h % 100) / 60 : 0;
    const cands = [hm, h / 10, h / 100, h / 60].map(x => Math.round(x * 4) / 4).filter(x => x >= 2 && x <= 12);
    return cands.length && h > 0 ? { msg: `${hours(h)} de sommeil, vraiment\u00a0? Tu voulais sans doute dire ${hours(cands[0])}.`, fix: cands[0], keep: false }
      : { msg: `Indique tes heures de sommeil entre 0 et ${SLEEP_MAX}, par exemple 7,5.`, fix: null, keep: false };
  }
  return { msg: `${hours(h)} de sommeil, vraiment\u00a0?`, fix: null, keep: true };
}
