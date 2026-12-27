// @ts-check
/**
 * Les aliments d'un repas : propres, additionnés, changés de quantité, nommés. La photo d'un plat, une phrase et la journée type parlent
 * tous cette langue-là (`Food`, src/lib/types.js) ; les totaux d'un repas viennent toujours de ses aliments. Pur.
 */
import { clean } from "../lib/format.js";
import { FOODS, PRECISE, getFood, groupOf, parseMeal } from "../domain/nutrition.js";
import { IDEAS } from "../domain/meal-ideas.js";
import { apostrophes } from "../ai/safety.js";
import { isNum } from "./util.js";

/** @typedef {import("../lib/types.js").Food} Food */
/** @typedef {import("../lib/types.js").FoodGroup} FoodGroup */
/** @typedef {{ kcal:number, protein:number, carbs:number, fat:number }} Macros */

/** @type {FoodGroup[]} */
export const GROUPS = ["proteine", "feculent", "legumineuse", "legume", "fruit", "laitage", "gras", "sucre", "boisson", "autre"];
/** Un repas a trente aliments au plus, et aucun ne dépasse cinq kilos. */
const MAX_FOODS = 30, MAX_G = 5000;
/** @param {number} v */
const tenth = v => Math.round(v * 10) / 10;

/** @param {unknown} f @returns {Food|null} */
export function cleanFood(f) {
  const x = /** @type {any} */ (f);
  if (!x || typeof x !== "object") return null;
  const name = clean(x.name, 60), g = isNum(x.g) ? Math.round(x.g) : 0;
  if (!name || g < 1 || g > MAX_G) return null;
  const n = (/** @type {unknown} */ v, /** @type {number} */ max) => (isNum(v) && v > 0 ? Math.min(max, v) : 0);
  /** @type {Food} */
  const out = { name, g, kcal: Math.round(n(x.kcal, g * 9.5)), protein: tenth(n(x.protein, g)), carbs: tenth(n(x.carbs, g)), fat: tenth(n(x.fat, g)) };
  if (GROUPS.includes(x.group) && x.group !== "autre") out.group = x.group;
  return out;
}
/** @param {unknown} list @returns {Food[]} */
export const cleanFoods = list => (Array.isArray(list) ? /** @type {Food[]} */ (list.map(cleanFood).filter(Boolean)).slice(0, MAX_FOODS) : []);

/** Total d'une liste d'aliments. @param {Food[]} foods @returns {Macros} */
export function sumFoods(foods) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const f of foods) { t.kcal += f.kcal; t.protein += f.protein; t.carbs += f.carbs; t.fat += f.fat; }
  return { kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat) };
}
/** Le même aliment, en `g` grammes. @param {Food} f @param {number} g @returns {Food} */
export function resize(f, g) {
  const to = Math.max(1, Math.min(MAX_G, Math.round(g))), k = to / f.g;
  return { ...f, g: to, kcal: Math.round(f.kcal * k), protein: tenth(f.protein * k), carbs: tenth(f.carbs * k), fat: tenth(f.fat * k) };
}
/** Un repas entier, plus petit ou plus grand. @param {Food[]} foods @param {number} k @returns {Food[]} */
export const scaleAll = (foods, k) => foods.map(f => resize(f, f.g * k));

/** Le pas des boutons − et + : fin pour une cuillère d'huile, large pour une assiette de pâtes. @param {number} g */
export const stepOf = g => (g < 20 ? 5 : g < 60 ? 10 : g < 200 ? 20 : g < 500 ? 50 : 100);
/** Un cran de plus ou de moins, sur un compte rond ; 0 : l'aliment s'en va. @param {number} g @param {1|-1} dir */
export function nextGrams(g, dir) {
  const s = stepOf(dir < 0 ? g - 1 : g), at = dir > 0 ? Math.floor(g / s) * s + s : Math.ceil(g / s) * s - s;
  return Math.max(0, Math.min(MAX_G, at));
}
/**
 * Un cran de plus ou de moins. En repassant par sa portion de départ (`home`), on s'y arrête, avec ses chiffres exacts : 130 → 140 → 130, pas 120.
 * @param {Food} f @param {1|-1} dir @param {Food} [home] @returns {Food}
 */
export function stepFood(f, dir, home) {
  const g = nextGrams(f.g, dir);
  return home && home.name === f.name && (f.g - home.g) * dir < 0 && (g - home.g) * dir >= 0 ? home : resize(f, g);
}

/** Une dose écrite : « 80 g de », « environ 150 grammes de », « de 200 g », « 2 x 125 g de », « 33 cl d' ». */
const DOSE = /(^|[^\p{L}\d])(?:(?:de|d['’]environ|environ)\s+)*(?:\d+\s*[x×*]\s*)?\d+(?:[.,]\d+)?\s*(?:k?g|mg|gr|grammes?|kilos?|m?l|cl|dl|litres?|kcal|cal|calories?)(?![\p{L}\d])\.?\s*(?:(?:de|du|des)(?!\p{L})\s*|d['’]\s*)?/giu;
/** Les mêmes mots sans leurs doses : « 1 skyr, 80 g de céréales » → « 1 skyr, céréales ». Rien d'autre : le texte tel quel. @param {unknown} text @returns {string} */
export function noDoses(text) {
  const raw = String(text || "").trim(), t = raw.replace(DOSE, "$1").replace(/\(\s*\)/g, "").replace(/[ \t]+([,.;)])/g, "$1").replace(/[ \t]{2,}/g, " ").replace(/^[\s,;:+]+|[\s,;:+]+$/g, "");
  return t === raw || !/\p{L}/u.test(t) ? raw : t[0].toUpperCase() + t.slice(1);
}

/** « Poulet, riz et brocolis » : les aliments qui comptent d'abord, trois au plus. @param {Food[]} foods */
export function labelOf(foods) {
  const names = [...foods].sort((a, b) => b.kcal - a.kcal).slice(0, 3).map(f => f.name.replace(/\s*\([^)]*\)/g, "").trim()).filter(Boolean);
  const low = names.map((x, i) => (i ? x[0].toLowerCase() + x.slice(1) : x));
  return low.length > 1 ? `${low.slice(0, -1).join(", ")} et ${low[low.length - 1]}` : low[0] || "Repas";
}

/** Des mots trop vagues pour nommer un aliment : le nom de la table parle mieux. */
const VAGUE = new Set(["proteine", "shaker", "shake proteine", "tartine", "toast", "zero", "flocon", "grec", "bowl", "pression", "boeuf", "burn", "nectar", "petit pain", "charcuterie", "viennoiserie", "milanaise", "lieu", "graines", "fruits de mer", "poke", "carbo", "bolo", "patisserie", "pastisserie", "confiserie", "sirop", "plat cuisine", "plat prepare", "plat du jour", "plat en sauce", "dessert proteine", "orange pressee", "lait chocolate", "ravioli vapeur"]);
/** Une lettre pour une lettre, sans accent : la place d'un mot reste la même que dans le texte. @param {string} t */
const bare = t => [...t].map(c => (c.length > 1 ? "?" : c.normalize("NFD")[0].toLowerCase())).join("");
/**
 * Les mots de l'élève quand ceux de la table sont trop larges : « haricots verts », pas « Légumes ». @param {string} text @param {string} id @returns {string[]}
 */
function saidNames(text, id) {
  const f = getFood(id), b = bare(text);
  if (!f || id === "oeuf" || b.length !== text.length) return [];
  const own = bare(f.name);
  /** @type {{ at:number, end:number }[]} */
  const hits = [];
  for (const a of [...f.aliases].filter(x => x.length > 3 && !VAGUE.has(x) && !own.includes(bare(x).slice(0, 4))).sort((x, y) => y.length - x.length)) {
    const m = new RegExp(`(?<![a-z])${a.replace(/[^a-z0-9 ]/g, ".")}s?(?![a-z])`).exec(b);
    if (m && !hits.some(h => m.index < h.end && h.at < m.index + m[0].length)) hits.push({ at: m.index, end: m.index + m[0].length });
  }
  return hits.sort((x, y) => x.at - y.at).slice(0, 4).map(h => { const s = text.slice(h.at, h.end); return s[0].toUpperCase() + s.slice(1); });
}

/**
 * Un repas écrit, lu sur le téléphone, sans réseau : ses aliments, et si tout a été compris (`all` : chaque mot reconnu, avec sa quantité ou
 * sa portion usuelle). null : rien de connu, c'est à l'IA de lire. @param {string} text @returns {{ foods:Food[], all:boolean }|null}
 */
export function foodsIn(text) {
  const p = parseMeal(apostrophes(text));
  if (!p) return null;
  /** Les mots pas encore pris, par aliment de la table. @type {Record<string, { names:string[], left:number }>} */
  const words = {};
  const foods = cleanFoods(p.items.flatMap(i => {
    const group = groupOf(i.foodId), id = i.foodId || "";
    if (id && !words[id]) words[id] = { names: saidNames(apostrophes(text), id), left: p.items.filter(x => x.foodId === id).length };
    // « Brocolis et carottes » lus d'un bloc : deux végétaux, chacun sa part.
    const q = words[id], said = q ? q.names.splice(0, Math.ceil(q.names.length / Math.max(1, q.left--))) : [], n = said.length || 1;
    return Array.from({ length: n }, (_, k) => ({ name: said[k] || i.name, g: (i.g || 100) / n, kcal: i.kcal / n, protein: i.protein / n, carbs: i.carbs / n, fat: i.fat / n, group }));
  }));
  // Une énergie écrite sans aliment connu (« bobun 650 kcal ») : ses glucides et ses lipides manquent, l'IA les lit.
  return foods.length ? { foods, all: !p.unknown.length && p.items.every(i => !!i.foodId) } : null;
}

/** Un aliment de la table (par son identifiant, ou lui-même quand c'est un mot précis), en `g` grammes. @param {string|import("../domain/nutrition.js").Food} id @param {number} g @returns {Food} */
export function foodOfTable(id, g) {
  const f = typeof id === "string" ? getFood(id) : id;
  if (!f) throw new Error(`aliment inconnu : ${id}`);
  const k = g / 100, group = groupOf(f.id);
  return { name: f.name, g, kcal: Math.round(f.kcal * k), protein: tenth(f.protein * k), carbs: tenth(f.carbs * k), fat: tenth(f.fat * k), ...(group !== "autre" ? { group } : {}) };
}

/* ================= Les mesures d'une cuisine ================= */

/** L'aliment de la table derrière un nom : le sien, celui d'une idée de repas (« Omelette » : des œufs), ou le mot de l'élève (« Muesli »). @type {Map<string, string>|null} */
let IDS = null;
/** Le même nom, avec ses valeurs à lui : « Cabillaud », pas « Poisson blanc ». @type {Map<string, import("../domain/nutrition.js").Food>} */
const TABLE = new Map();
/** Le poids d'une pièce quand il dépend du mot : « muffin », pas « brownie ». @type {Map<string, [number, string, string?]>} */
const OWN = new Map();
/** Un nom dit, à plat et au singulier. @param {string} t */
const single = t => flat(t).split(" ").map(w => (w.length > 3 ? w.replace(/[sx]$/, "") : w)).join(" ");
/** L'identifiant d'un aliment de la table, "" si le nom n'y est pas. @param {string} name */
export function foodId(name) {
  if (!IDS) {
    IDS = new Map(FOODS.map(f => [f.name, f.id]));
    for (const i of IDEAS) for (const x of i.f.split(" ")) { const [id, , said] = x.split(":"); if (said) IDS.set(said.replace(/_/g, " "), id); }
    /** @param {import("../domain/nutrition.js").Food} f @param {string} a @param {string} [said] */
    const add = (f, a, said = a) => { const k = single(said); if (!TABLE.has(k)) TABLE.set(k, f); if (!IDS?.has(k)) { IDS?.set(k, f.id); if (f.p && f.p[a]) OWN.set(k, f.p[a]); } };
    for (const f of FOODS) add(f, f.name);
    // Le mot précis et son nom affiché (« jambon beurre », « Sandwich jambon-beurre »), avant les mots larges de la table.
    for (const [a, f] of PRECISE) { add(f, a); add(f, a, f.name); }
    for (const f of FOODS) for (const a of f.aliases) add(f, a);
  }
  return IDS.get(name) || IDS.get(single(name)) || "";
}
/** L'aliment de la table officielle derrière un nom, avec ses valeurs pour 100 g ; undefined : elle ne le connaît pas. @param {string} name */
export const tableFood = name => (foodId(name), TABLE.get(single(name)));
/** Ce qui se compte à la pièce, et la plus petite part qu'on en serve. @type {Record<string, number>} */
const PIECES = { oeuf: 55, "blanc-oeuf": 33, yaourt: 125, "yaourt-grec": 150, jambon: 40, banane: 60, pomme: 150, orange: 150, kiwi: 75, fruit: 150, clementine: 60, abricot: 40, "galette-riz": 9, biscotte: 9, compote: 100, saucisse: 80, "steak-vegetal": 50 };
/** Le poids d'une pièce, 0 si l'aliment se pèse (ou se prend par poignées). @param {Food} f */
export function pieceOf(f) {
  const id = foodId(f.name), own = OWN.get(single(f.name));
  return own ? (own[0] >= 25 ? own[0] : 0) : PIECES[id] || 0;
}
/** Ce qui s'achète à la pièce : ses mots et son poids, sinon null. @param {Food} f @returns {{ one:string, many:string, g:number }|null} */
export function unitOf(f) {
  const id = foodId(f.name), own = OWN.get(single(f.name)), t = id ? getFood(id) : null;
  if (!pieceOf(f)) return null;
  return own ? { one: own[1], many: own[2] || `${own[1]}s`, g: own[0] } : t && t.unit ? { one: t.unit.one, many: t.unit.many, g: t.unit.g } : null;
}
/** Une cuillère à soupe, en grammes. @type {Record<string, number>} */
const SPOON = { riz: 25, pates: 30, quinoa: 25, semoule: 25, boulgour: 25, puree: 30, lentilles: 25, "pois-chiches": 25, "haricots-rouges": 25, avoine: 10, cereales: 10, skyr: 30, "fromage-blanc": 30, "fromage-blanc-0": 30, cottage: 30, houmous: 20, "beurre-cacahuete": 15, huile: 10, vinaigrette: 10, miel: 20, "sauce-tomate": 20 };
/** Une chose qu'on se représente : le mot, le pluriel, son poids. @type {Record<string, [string, string, number]>} */
const THINGS = { pain: ["tranche", "tranches", 30], "pain-complet": ["tranche", "tranches", 40], oleagineux: ["poignée", "poignées", 30], "chocolat-noir": ["carré", "carrés", 10], fromage: ["morceau", "morceaux", 30], "fromage-pate-molle": ["morceau", "morceaux", 30], whey: ["dose", "doses", 30], "proteine-vegetale": ["dose", "doses", 30], lait: ["verre", "verres", 200], "lait-soja": ["verre", "verres", 200], "pomme-de-terre": ["pomme de terre moyenne", "pommes de terre moyennes", 125], avocat: ["avocat", "avocats", 150], jambon: ["tranche", "tranches", 40], "galette-riz": ["galette", "galettes", 9], tomate: ["tomate", "tomates", 120] };
/** @param {number} x */
const halves = x => { const r = Math.round(x * 2) / 2; return r > 0 && Math.abs(r - x) / x < 0.17 ? r : 0; };
/** @param {number} n */
const sayHalf = n => (n === 0.5 ? "½" : `${Math.floor(n)}${n % 1 ? " ½" : ""}`);
/**
 * Une quantité en mesures de cuisine : « 2 œufs », « 8 c. à soupe », « la taille de ta paume ». "" : rien de plus parlant que des grammes.
 * @param {Food} f @returns {string}
 */
export function houseOf(f) {
  const id = foodId(f.name), t = id ? getFood(id) : null, own = OWN.get(single(f.name));
  const thing = THINGS[id] || (own ? [own[1], own[2] || `${own[1]}s`, own[0]] : t && t.unit && !SPOON[id] ? [t.unit.one, t.unit.many, t.unit.g] : null);
  if (thing) { const n = halves(f.g / Number(thing[2])); return n && n <= 6 ? `${sayHalf(n)} ${n >= 2 ? thing[1] : thing[0]}` : ""; }
  if (SPOON[id]) {
    const x = f.g / SPOON[id], n = x < 3 ? Math.round(x * 2) / 2 : Math.round(x);
    return n === 0.5 ? "1 c. à café" : n >= 1 && n <= 16 ? `${sayHalf(n)} c. à soupe` : "";
  }
  if (f.group === "legume" && f.g >= 140 && f.g <= 260) return "la moitié de l'assiette";
  if (f.group === "proteine" && f.g >= 90 && f.g <= 150) return "la taille de ta paume";
  return "";
}

/** Texte à plat, sans accents ni pluriel, pour chercher et comparer. @param {string} t */
const flat = t => t.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** @type {{ f:import("../domain/nutrition.js").Food, k:string, w:number }[]|null} */
let INDEX = null;
/**
 * Aliments dont un nom commence par ces lettres, six au plus : ajouter un aliment à la main. Le mot précis d'abord (« petits pois » avec ses
 * valeurs à lui), puis l'aliment de la table et ses autres mots. @param {string} text @returns {Food[]}
 */
export function searchFoods(text) {
  const t = flat(text);
  if (t.length < 2) return [];
  INDEX ||= [
    ...FOODS.map(f => ({ f, k: ` ${[f.name, ...f.aliases.filter(a => !PRECISE.has(a))].map(flat).join(" ")}`, w: 0 })),
    ...[...PRECISE].map(([a, f]) => ({ f, k: ` ${flat(f.name)} ${a}`, w: a.split(" ").length })),
  ].filter(x => x.f.kcal > 0);
  const hits = INDEX.filter(x => t.split(" ").every(w => x.k.includes(` ${w}`)));
  // « pois » : « Petits pois » avant « Salade de petits pois » ; le nom qui commence pareil d'abord, le plus court ensuite.
  const first = (/** @type {{ k:string }} */ x) => (x.k.startsWith(` ${t} `) || x.k === ` ${t}` ? 0 : x.k.startsWith(` ${t}`) ? 1 : 2);
  const seen = new Set();
  return hits.sort((a, b) => first(a) - first(b) || a.w - b.w).filter(({ f }) => !seen.has(f.name) && !!seen.add(f.name)).slice(0, 6).map(({ f }) => foodOfTable(f, portionOf(f)));
}
/** Une portion courante, en grammes : la pièce quand il y en a une. @param {import("../domain/nutrition.js").Food} f */
export const portionOf = f => { const own = foodId(f.name) ? OWN.get(single(f.name)) : null; return own && own[0] >= 10 ? own[0] : f.unit ? f.unit.g : f.portion; };

/** Ce qui fait « un végétal » : « Brocolis cuits » et « brocoli » n'en font qu'un. @param {string} name */
export const plantKey = name => (flat(name).split(" ").find(w => w.length > 2 && !["petits", "petit", "melange", "feuilles", "feuille", "salade", "soupe", "puree", "compote"].includes(w)) || flat(name)).replace(/[sx]$/, "");
/** « Brocoli », pas « Brocoli rôti » : le nom d'un végétal, sans sa cuisson. @param {string} name */
export const plantName = name => name.replace(/\s+(?:cuite?s?|crue?s?|rôtie?s?|frais|fraîches?|vapeur|poêlée?s?|grillée?s?|sautée?s?|huilée?s?|en (?:morceaux|lamelles|dés|rondelles))(?=[\s,]|$),?/giu, "") || name;
/** Un aliment est-il un végétal qui compte dans la semaine ? @param {Food} f */
export const isPlant = f => f.group === "legume" || f.group === "fruit" || f.group === "legumineuse";
