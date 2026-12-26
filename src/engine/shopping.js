// @ts-check
/**
 * La liste de courses : ce que la journée type demande pour les jours qui viennent. Des quantités à acheter, pas à manger : le riz se pèse
 * cru, la viande perd du poids à la cuisson, un œuf s'achète entier. Tout s'arrondit au-dessus. Pur.
 */
import { foodId, unitOf } from "./food.js";
import { getFood, groupOf } from "../domain/nutrition.js";
import { mealsFor, planOf } from "./meal-plan.js";
import { num } from "../lib/format.js";
import { clientOf, isKey, shift, todayOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** Une ligne : son nom en rayon, la quantité dite (« 6 », « 650 g », « 1,4 kg »). @typedef {{ key:string, name:string, qty:string }} ShopItem */
/** @typedef {{ from:string, to:string, days:number, count:number, aisles:{ id:string, name:string, items:ShopItem[] }[] }} ShopList */

/** Ce qu'on achète pour 1 g dans l'assiette : le sec gonfle à la cuisson, la viande réduit. @type {Record<string, number>} */
const RAW = { riz: 0.37, pates: 0.44, quinoa: 0.33, semoule: 0.3, boulgour: 0.25, lentilles: 0.33, poulet: 1.35, dinde: 1.25, boeuf: 1.2, porc: 1.3, veau: 1.35, agneau: 1.25, canard: 1.25 };
/** Ce qui se verse. */
const LIQUID = new Set(["lait", "lait-ecreme", "lait-vegetal", "lait-soja", "jus", "smoothie", "soupe", "huile"]);
const AISLES = /** @type {const} */ ([["frais", "Fruits et légumes"], ["viande", "Viandes, poissons, œufs"], ["laitage", "Rayon frais"], ["sec", "Épicerie"]]);
/** Le rayon, quand il n'est pas celui de la famille. @type {Record<string, string>} */
const AISLE = { "pomme-de-terre": "frais", "patate-douce": "frais", avocat: "frais", compote: "sec", "fruits-secs": "sec", dattes: "sec", mais: "sec", "sauce-tomate": "sec", soupe: "sec", beurre: "laitage", creme: "laitage", houmous: "laitage", tofu: "laitage", thon: "sec", sardines: "sec", whey: "sec", "proteine-vegetale": "sec", "barre-proteinee": "sec" };
/** @type {Record<string, string>} */
const BY_GROUP = { fruit: "frais", legume: "frais", proteine: "viande", laitage: "laitage" };

/** Un nom, sans sa cuisson : « Riz cuit » s'achète « Riz ». @param {string} t */
const raw = t => t.replace(/ (?:bien )?(?:cuite?s?|vapeur|grillée?s?)$/i, "");
/** @param {string} s */
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
/** @param {number} x @param {number} step */
const up = (x, step) => Math.ceil(x / step - 0.02) * step;
/** « 650 g », « 1,4 kg », « 25 cl », « 1 l ». @param {number} g @param {boolean} pours */
function said(g, pours) {
  if (pours) { const cl = up(g / 10, g < 200 ? 1 : 5); return cl >= 100 ? `${num(up(g / 1000, 0.1), 1)} l` : `${cl} cl`; }
  return g >= 950 ? `${num(up(g / 1000, 0.1), 1)} kg` : `${up(g, g < 100 ? 10 : 50)} g`;
}

/**
 * Sa liste pour `n` jours à partir de `from` (demain, d'office). Un jour sans séance suit sa journée de repos, si elle existe.
 * null sans journée type. @param {World} w @param {string} clientId @param {number} now @param {number} [n] @param {string} [from] @returns {ShopList|null}
 */
export function shoppingList(w, clientId, now, n = 7, from) {
  const c = clientOf(w, clientId);
  if (!c || !planOf(c)) return null;
  const days = Math.min(14, Math.max(1, Math.round(n))), first = isKey(from) ? String(from) : shift(todayOf(c, now), 1);
  /** @type {Map<string, { name:string, id:string, g:number, unit:{ one:string, many:string, g:number }|null, group:string }>} */
  const sum = new Map();
  for (let i = 0; i < days; i++) for (const m of mealsFor(w, c, shift(first, i), now)) for (const f of m.foods) {
    const id = foodId(f.name), name = raw(f.name), key = name.toLowerCase(), had = sum.get(key);
    if (id === "eau") continue;
    sum.set(key, { name: had ? had.name : cap(name), id, g: (had ? had.g : 0) + f.g * (RAW[id] || 1), unit: unitOf(f), group: f.group || groupOf(id) });
  }
  const aisles = AISLES.map(([id, name]) => ({ id, name, items: [...sum].filter(([, x]) => (AISLE[x.id] || BY_GROUP[x.group] || "sec") === id).map(([key, x]) => {
    const k = x.unit ? Math.max(1, Math.ceil(x.g / x.unit.g - 0.2)) : 0;
    return { key, name: x.unit && k > 1 ? cap(x.unit.many) : x.name, qty: k ? String(k) : said(x.g, LIQUID.has(x.id)) };
  }) })).filter(a => a.items.length);
  return { from: first, to: shift(first, days - 1), days, count: aisles.reduce((s, a) => s + a.items.length, 0), aisles };
}
/** La liste en texte, à coller dans ses notes ou un message. @param {ShopList} l @param {(item: ShopItem) => string} [say] */
export const shoppingText = (l, say = x => `${x.name} : ${x.qty}`) => l.aisles.map(a => `${a.name}\n${a.items.map(x => `- ${say(x)}`).join("\n")}`).join("\n\n");
