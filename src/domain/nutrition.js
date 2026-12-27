// @ts-check
/**
 * Nutrition : métabolisme de base, cibles du jour, aliments courants et analyse locale d'un repas
 * écrit ou dicté (« 2 œufs et 150 g de riz »). Tout est pur et hors ligne.
 * Analyseur adapté d'une app de suivi antérieure.
 */

import { LINES } from "./food-lines.js";

/** @typedef {import("../lib/types.js").GoalType} GoalType */
/** @typedef {'F'|'M'|'X'} Sex */
/** @typedef {'faible'|'moyenne'|'haute'} Activity */

/**
 * Aliment : valeurs pour 100 g (ou 100 ml pour un liquide).
 * portion : quantité usuelle en g quand rien n'est précisé.
 * unit : pièce comptable (« 2 œufs ») avec son poids et ses noms.
 * w : poids propres à cet aliment pour un contenant (« une part », « un verre »…).
 * @typedef {{ id:string, name:string, kcal:number, protein:number, carbs:number, fat:number, aliases:string[], p?:Record<string, [number, string, string?]>,
 *   portion:number, unit?:{g:number, one:string, many:string}, w?:Record<string, number>, liquid?:boolean, proper?:boolean }} Food
 */

/** @typedef {import("../lib/types.js").FoodGroup} FoodGroup */
/** @typedef {{ name:string, qty:number, unit:string, kcal:number, protein:number, carbs:number, fat:number, g:number, text:string, foodId:string }} MealItem */
/** @typedef {{ label:string, kcal:number, protein:number, carbs:number, fat:number, items:MealItem[], confidence:'haute'|'moyenne'|'basse', unknown:string[] }} ParsedMeal */

/* ================= Métabolisme et cibles ================= */

/** @param {unknown} v @param {number} lo @param {number} hi @param {number} dflt */
function clampNum(v, lo, hi, dflt) {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Métabolisme de base estimé (Mifflin-St Jeor), en kcal/jour. Sexe X : moyenne des deux formules.
 * Entrées absentes ou aberrantes : bornées à des valeurs plausibles (jamais d'erreur, jamais NaN).
 * @param {{ sex?:Sex|string, kg?:number, cm?:number, age?:number }} p
 * @returns {number}
 */
export function bmr(p) {
  const o = p && typeof p === "object" ? p : {};
  const kg = clampNum(o.kg, 30, 250, 70), cm = clampNum(o.cm, 120, 230, 170), age = clampNum(o.age, 14, 100, 35);
  const s = o.sex === "M" ? 5 : o.sex === "F" ? -161 : -78;
  return Math.round(10 * kg + 6.25 * cm - 5 * age + s);
}

const ACTIVITY = { faible: 1.375, moyenne: 1.55, haute: 1.725 };
/** Protéines (g par kg) selon l'objectif. @type {Record<string, number>} */
const PROTEIN = { perte_de_poids: 2, prise_de_muscle: 1.8, force: 1.8, performance: 1.8, course: 1.6, remise_en_forme: 1.6, sante_bien_etre: 1.6 };

/**
 * Cibles du jour : calories, protéines (g) et plancher calorique (métabolisme de base arrondi à la dizaine
 * supérieure, jamais franchi). Perte de poids : déficit raisonnable (≈ 18 %, 500 kcal au plus).
 * Prise de muscle : léger surplus (≈ 10 %, 350 kcal au plus).
 * @param {{ sex?:Sex|string, kg?:number, cm?:number, age?:number, activity?:Activity|string, goal?:GoalType|string }} p
 * @returns {{ kcal:number, protein:number, carbs:number, fat:number, floorKcal:number }}
 */
export function targets(p) {
  const o = p && typeof p === "object" ? p : {};
  const base = bmr(o);
  const floorKcal = Math.ceil(base / 10) * 10;
  const factor = ACTIVITY[/** @type {keyof typeof ACTIVITY} */ (o.activity)] || ACTIVITY.moyenne;
  const tdee = base * factor;
  let kcal = tdee;
  switch (o.goal) {
    case "perte_de_poids":
      kcal = tdee - Math.min(500, tdee * 0.18);
      break;
    case "prise_de_muscle":
      kcal = tdee + Math.min(350, tdee * 0.1);
      break;
    case "force":
      kcal = tdee * 1.05;
      break;
    default:
      kcal = tdee;
  }
  kcal = Math.max(floorKcal, Math.round(kcal / 10) * 10);
  // Protéines : poids de référence plafonné (IMC 27) pour ne pas surestimer en cas de surpoids.
  const kg = clampNum(o.kg, 30, 250, 70), cm = clampNum(o.cm, 120, 230, 170);
  const refKg = Math.min(kg, 27 * (cm / 100) ** 2);
  const perKg = PROTEIN[/** @type {string} */ (o.goal)] ?? 1.6;
  const protein = Math.round((refKg * perKg) / 5) * 5;
  return { kcal, protein, ...splitMacros(kcal, protein, refKg), floorKcal };
}

/**
 * Glucides et lipides (g) d'une cible de calories et de protéines : un tiers d'énergie en lipides environ (30 %, jamais sous 0,8 g par
 * kg), le reste en glucides. Arrondis à 5 g, comme les protéines. @param {number} kcal @param {number} protein @param {number} [kg]
 * @returns {{ carbs:number, fat:number }}
 */
export function splitMacros(kcal, protein, kg = 0) {
  const five = (/** @type {number} */ v) => Math.max(0, Math.round(v / 5) * 5), rest = kcal - protein * 4;
  const fat = Math.min(five(Math.max((kcal * 0.3) / 9, 0.8 * kg)), five((rest * 0.6) / 9));
  return { carbs: five((rest - fat * 9) / 4), fat };
}

/* ================= Aliments ================= */

/**
 * @param {string} id @param {string} name @param {number} kcal @param {number} protein @param {number} carbs @param {number} fat
 * @param {string[]} aliases @param {number} portion
 * @param {{ unit?:[number, string, string?], w?:Record<string, number>, p?:Record<string, [number, string, string?]>, liquid?:boolean }} [o]
 *   `p` : le poids d'une pièce quand il dépend du mot (« une madeleine » n'est pas « un muffin »)
 * @returns {Food}
 */
function F(id, name, kcal, protein, carbs, fat, aliases, portion, o = {}) {
  /** @type {Food} */
  const f = { id, name, kcal, protein, carbs, fat, aliases, portion };
  if (o.unit) f.unit = { g: o.unit[0], one: o.unit[1], many: o.unit[2] || `${o.unit[1]}s` };
  if (o.w) f.w = o.w;
  if (o.p) f.p = o.p;
  if (o.liquid) f.liquid = true;
  return f;
}

/** @type {Food[]} */
export const FOODS = [
  // Viandes, poissons, œufs
  F("poulet", "Poulet", 141, 30.1, 0, 2, ["poulet", "blanc de poulet", "filet de poulet", "escalope de poulet", "aiguillette de poulet", "aiguillette", "poulet grille", "poulet cuit", "brochette de poulet", "volaille", "pintade"], 150, { p: { "brochette de poulet": [100, "brochette de poulet", "brochettes de poulet"] } }),
  F("poulet-roti", "Poulet rôti", 204, 28.9, 0, 9.9, ["poulet roti", "cuisse de poulet", "pilon de poulet", "pilon", "aile de poulet"], 150),
  F("poulet-cru", "Poulet (cru)", 110, 23.4, 0, 1.5, ["poulet cru"], 180),
  F("dinde", "Dinde", 124, 28.5, 0, 1.1, ["dinde", "escalope de dinde", "filet de dinde", "brochette de dinde"], 150),
  F("blanc-dinde", "Blanc de dinde (tranches)", 99, 20.9, 0, 1.7, ["blanc de dinde", "jambon de dinde", "jambon de poulet"], 60, { w: { tranche: 30 } }),
  F("steak-hache-5", "Steak haché 5 %", 130, 21.9, 0.3, 4.6, ["steak hache 5", "boeuf hache 5", "steak hache a 5"], 100, { unit: [100, "steak haché", "steaks hachés"] }),
  F("steak-hache", "Steak haché", 215, 20.2, 0.5, 14.8, ["steak hache", "boeuf hache", "viande hachee", "steak hache 15"], 100, { unit: [100, "steak haché", "steaks hachés"] }),
  F("boeuf", "Steak de bœuf", 128, 27.6, 0, 1.9, ["steak", "boeuf", "bavette", "rumsteck", "entrecote", "faux filet", "roti de boeuf", "onglet", "rosbif", "brochette de boeuf"], 150),
  F("porc", "Porc", 207, 29.4, 0.2, 9.9, ["porc", "cote de porc", "filet mignon", "roti de porc", "echine", "travers de porc"], 150),
  F("jambon", "Jambon blanc", 113, 21, 0.8, 2.8, ["jambon", "jambon blanc"], 80, { unit: [40, "tranche de jambon", "tranches de jambon"], w: { tranche: 40 } }),
  F("jambon-cru", "Jambon cru", 239, 25.9, 4.3, 13.2, ["jambon cru", "jambon de parme", "jambon de bayonne", "serrano", "prosciutto", "bresaola", "viande des grisons", "coppa"], 45, { w: { tranche: 15 } }),
  F("lardons", "Lardons", 272, 16.7, 0.3, 22.6, ["lardon", "bacon"], 50),
  F("saucisse", "Saucisse", 286, 17.4, 1.2, 23.4, ["saucisse", "merguez", "chipolata", "saucisse de toulouse", "knacki", "saucisse de strasbourg", "andouillette", "boudin"], 100, { unit: [80, "saucisse", "saucisses"], p: { merguez: [60, "merguez", "merguez"], chipolata: [55, "chipolata", "chipolatas"], knacki: [35, "knacki", "knackis"], andouillette: [140, "andouillette", "andouillettes"], boudin: [125, "boudin", "boudins"] } }),
  F("saucisson", "Saucisson", 418, 24.2, 5.5, 33.1, ["saucisson", "chorizo", "salami", "rosette", "charcuterie", "mortadelle"], 30, { w: { tranche: 8, rondelle: 8 } }),
  F("canard", "Canard", 194, 23.3, 0, 11.2, ["canard", "magret", "magret de canard", "confit de canard", "cuisse de canard", "aiguillette de canard"], 150),
  F("agneau", "Agneau", 193, 28.5, 0, 8.8, ["agneau", "gigot", "gigot d agneau", "cotelette d agneau", "cotelette", "souris d agneau", "epaule d agneau"], 130, { p: { "cotelette d agneau": [60, "côtelette d'agneau", "côtelettes d'agneau"], cotelette: [60, "côtelette", "côtelettes"] } }),
  F("veau", "Veau", 164, 29.1, 0, 5.2, ["veau", "escalope de veau", "roti de veau", "cote de veau", "foie de veau", "lapin"], 140),
  F("cordon-bleu", "Cordon bleu", 226, 14, 14.6, 12.2, ["cordon bleu", "escalope milanaise", "milanaise", "escalope panee", "escalope de poulet panee", "poulet pane", "poulet frit", "schnitzel"], 125, { unit: [125, "cordon bleu", "cordons bleus"] }),
  F("tartare", "Tartare de bœuf", 167, 19.5, 1.6, 9.1, ["tartare", "tartare de boeuf", "steak tartare", "carpaccio"], 180),
  F("terrine", "Pâté", 325, 14.6, 1.9, 28.7, ["terrine", "rillettes", "foie gras"], 40, { w: { tranche: 40 } }),
  F("poisson-gras", "Truite", 143, 21.5, 0, 6.3, ["truite", "hareng", "espadon", "thon frais", "thon mi cuit", "steak de thon", "maquereau frais"], 130),
  F("surimi", "Surimi", 117, 7.5, 11.8, 4.3, ["surimi", "baton de surimi", "batonnet de surimi"], 64, { unit: [16, "bâtonnet de surimi", "bâtonnets de surimi"] }),
  F("saumon", "Saumon", 205, 23.2, 0.6, 12.2, ["saumon", "pave de saumon", "sashimi"], 125, { unit: [125, "pavé de saumon", "pavés de saumon"], p: { sashimi: [15, "sashimi", "sashimis"] } }),
  F("saumon-fume", "Saumon fumé", 184, 22.2, 0.1, 10.5, ["saumon fume"], 50, { w: { tranche: 25 } }),
  F("thon", "Thon au naturel", 143, 26.8, 0, 3.9, ["thon", "thon au naturel", "miettes de thon"], 100, { w: { boite: 100 } }),
  F("sardines", "Sardines (boîte)", 217, 23.3, 0.3, 13.7, ["sardine", "boite de sardines", "maquereau"], 95, { w: { boite: 95 } }),
  F("poisson-blanc", "Poisson blanc", 114, 22, 0.3, 2.7, ["cabillaud", "colin", "merlu", "poisson blanc", "lieu", "poisson", "dos de cabillaud", "filet de poisson", "sole", "dorade", "bar"], 150),
  F("poisson-pane", "Poisson pané", 194, 11.9, 13.5, 10, ["poisson pane", "baton de poisson", "batonnet de poisson"], 120),
  F("crevettes", "Crevettes", 91, 20.5, 0.2, 0.8, ["crevette", "gambas", "fruits de mer", "moule", "calamar", "poulpe", "saint jacques", "noix de saint jacques", "langoustine", "crabe", "homard", "huitre"], 120, { p: { huitre: [10, "huître", "huîtres"], gambas: [20, "gamba", "gambas"] } }),
  F("oeuf", "Œuf", 140, 12.8, 0.1, 9.8, ["oeuf", "oeuf dur", "oeuf au plat", "oeuf brouille", "oeuf a la coque", "oeuf poche", "oeufs mollets"], 55, { unit: [55, "œuf", "œufs"] }),
  F("omelette", "Omelette", 196, 13.8, 0.9, 15.3, ["omelette"], 150),
  F("blanc-oeuf", "Blanc d'œuf", 48, 10.9, 0.7, 0.2, ["blanc d oeuf", "blancs d oeufs"], 100, { unit: [33, "blanc d'œuf", "blancs d'œufs"] }),
  F("tofu", "Tofu", 147, 14.7, 2.9, 8.5, ["tofu", "tempeh", "seitan"], 150),
  F("steak-vegetal", "Steak végétal", 215, 17.5, 8.2, 11, ["steak vegetal", "galette vegetale", "steak de soja", "simili carne", "nuggets vegetaux"], 100, { unit: [100, "steak végétal", "steaks végétaux"] }),
  F("nuggets", "Nuggets", 250, 15.6, 19.4, 11.6, ["nugget", "tender", "croquette de poulet"], 120, { unit: [18, "nugget", "nuggets"] }),
  // Produits laitiers
  F("fromage-blanc-0", "Fromage blanc 0 %", 48, 7.2, 4.2, 0.1, ["fromage blanc 0", "fromage blanc maigre"], 150, { w: { pot: 100 } }),
  F("fromage-blanc", "Fromage blanc", 76, 7.1, 3.9, 3.2, ["fromage blanc", "faisselle", "petit suisse"], 150, { w: { pot: 100 } }),
  F("skyr", "Skyr", 57, 9.5, 4, 0.5, ["skyr", "yaourt proteine", "yaourt hyperproteine", "yaourt hp", "hipro", "dessert proteine"], 150, { unit: [150, "skyr", "skyrs"], w: { pot: 150 } }),
  F("yaourt", "Yaourt nature", 62, 3.9, 5.8, 2.3, ["yaourt", "yogourt", "yoghourt", "yaourt nature"], 125, { unit: [125, "yaourt", "yaourts"], w: { pot: 125 } }),
  F("yaourt-grec", "Yaourt grec", 103, 3, 3.7, 8.2, ["yaourt grec", "yaourt a la grecque"], 150, { unit: [150, "yaourt grec", "yaourts grecs"], w: { pot: 150 } }),
  F("yaourt-fruits", "Yaourt aux fruits", 91, 3.2, 11.7, 3.1, ["yaourt aux fruits", "yaourt fruits", "yaourt sucre", "yaourt a boire", "creme dessert", "danette", "liegeois", "yaourt vanille"], 125, { unit: [125, "yaourt aux fruits", "yaourts aux fruits"], w: { pot: 125 } }),
  F("cottage", "Cottage cheese", 94, 11.9, 3.2, 4, ["cottage", "cottage cheese"], 150),
  F("lait", "Lait demi-écrémé", 48, 3.4, 5, 1.6, ["lait", "lait demi ecreme", "kefir", "lait fermente", "lait ribot"], 250, { liquid: true, w: { verre: 200, bol: 300, tasse: 200 } }),
  F("lait-ecreme", "Lait écrémé", 34, 3.5, 5, 0, ["lait ecreme"], 250, { liquid: true, w: { verre: 200, bol: 300 } }),
  F("lait-vegetal", "Boisson végétale", 44, 2.9, 2.4, 2.3, ["lait d amande", "lait amande", "boisson amande", "lait d avoine", "boisson avoine", "boisson vegetale", "lait vegetal", "lait de riz"], 250, { liquid: true, w: { verre: 200, bol: 300 } }),
  F("lait-soja", "Boisson au soja", 42, 3.5, 1.9, 2.1, ["lait de soja", "boisson soja", "boisson au soja"], 250, { liquid: true, w: { verre: 200, bol: 300 } }),
  F("fromage", "Fromage", 373, 27.3, 0, 28.8, ["fromage", "emmental", "comte", "gruyere", "cheddar", "parmesan", "fromage rape", "tomme", "beaufort"], 30, { w: { tranche: 20, morceau: 30, plateau: 80 } }),
  F("fromage-pate-molle", "Camembert", 280, 19.1, 0, 22.5, ["camembert", "brie", "coulommiers", "roquefort", "reblochon", "munster", "fromage bleu", "bleu d auvergne", "saint nectaire"], 30, { w: { part: 30, morceau: 30, tranche: 25 } }),
  F("chevre", "Chèvre", 285, 18.4, 0, 23.3, ["chevre", "fromage de chevre", "buche de chevre", "chevre frais", "crottin"], 30, { w: { part: 30, morceau: 30, tranche: 25 } }),
  F("fromage-frais", "Fromage frais", 225, 6.1, 3.3, 20.7, ["fromage frais", "saint moret", "st moret", "philadelphia", "boursin", "kiri", "vache qui rit", "babybel", "ricotta", "mascarpone", "carre frais"], 30, { p: { kiri: [17, "Kiri", "Kiri"], "vache qui rit": [16, "Vache qui rit", "Vache qui rit"], babybel: [20, "Babybel", "Babybel"] } }),
  F("mozzarella", "Mozzarella", 227, 16.1, 0.7, 17.7, ["mozzarella", "mozza", "burrata"], 125, { unit: [125, "mozzarella", "mozzarellas"], w: { boule: 125 } }),
  F("feta", "Feta", 284, 14.8, 0.5, 24.3, ["feta"], 50),
  F("beurre", "Beurre", 753, 0.6, 0.7, 83, ["beurre", "noisette de beurre", "noix de beurre", "margarine"], 10),
  F("creme", "Crème fraîche", 285, 2.3, 1.4, 29.9, ["creme fraiche", "creme", "creme liquide", "creme legere", "lait de coco", "creme de coco"], 30),
  // Protéines en poudre et barres
  F("whey", "Whey", 379, 76.3, 6.8, 4.9, ["whey", "proteine en poudre", "shaker", "shake proteine", "proteine"], 30, { w: { dose: 30, scoop: 30, mesure: 30, shaker: 30 } }),
  F("proteine-vegetale", "Protéine végétale", 391, 78, 6.5, 5.8, ["proteine vegetale", "proteine de pois"], 30, { w: { dose: 30, scoop: 30, mesure: 30 } }),
  F("barre-proteinee", "Barre protéinée", 390, 30, 32, 14, ["barre proteinee", "barre de proteine", "barre proteine"], 60, { unit: [60, "barre protéinée", "barres protéinées"] }),
  // Féculents
  F("riz", "Riz cuit", 155, 3.3, 33.2, 0.7, ["riz", "riz cuit", "riz blanc", "riz basmati", "riz complet", "riz thai", "riz long"], 200, { w: { bol: 200, assiette: 250 } }),
  F("riz-cru", "Riz (cru)", 350, 7.4, 77.5, 0.8, ["riz cru", "riz sec"], 60),
  F("pates", "Pâtes cuites", 167, 6.7, 31.4, 1.1, ["pates", "spaghetti", "penne", "tagliatelle", "macaroni", "coquillette", "fusilli", "farfalle", "linguine", "pates completes", "nouille", "ravioli", "gnocchi", "vermicelle"], 250, { w: { bol: 250, assiette: 300 } }),
  F("pates-crues", "Pâtes (sèches)", 364, 13.1, 72.7, 1.6, ["pates crues", "pates seches"], 80),
  F("quinoa", "Quinoa cuit", 149, 5, 27.9, 1.1, ["quinoa"], 180, { w: { bol: 180 } }),
  F("semoule", "Semoule cuite", 164, 6.4, 31, 0.9, ["semoule", "graine de couscous", "polenta"], 180, { w: { bol: 180 } }),
  F("taboule", "Taboulé", 179, 4.9, 23.7, 6.7, ["taboule"], 200, { w: { bol: 200 } }),
  F("boulgour", "Boulgour cuit", 131, 4.6, 24.1, 1, ["boulgour", "boulghour", "ble", "ebly", "epeautre", "orge", "sarrasin", "millet"], 180),
  F("patate-douce", "Patate douce", 79, 1.7, 16.3, 0.1, ["patate douce"], 200, { unit: [250, "patate douce", "patates douces"] }),
  F("pomme-de-terre", "Pommes de terre", 81, 1.8, 16.8, 0.3, ["pomme de terre", "pommes de terre vapeur", "patate", "pdt", "pomme de terre vapeur", "pomme de terre a l eau"], 250, { unit: [150, "pomme de terre", "pommes de terre"] }),
  F("puree", "Purée", 97, 2.1, 13, 3.7, ["puree", "puree de pomme de terre", "ecrase de pomme de terre"], 200),
  F("frites", "Frites", 258, 3.3, 32.7, 11.9, ["frite"], 150, { w: { cornet: 120, barquette: 150 } }),
  F("pommes-sautees", "Pommes de terre sautées", 156, 2.8, 23, 4.8, ["pommes sautees", "pomme de terre sautee", "pomme de terre rissolee", "pommes rissolees", "potatoes", "rosti", "pommes noisettes"], 200),
  F("mais", "Maïs", 105, 2.7, 18.3, 1.7, ["epi de mais", "grains de mais"], 80, { p: { "epi de mais": [150, "épi de maïs", "épis de maïs"] } }),
  F("chips", "Chips", 532, 6, 51, 32.7, ["chips"], 30, { w: { paquet: 45, sachet: 30 } }),
  F("lentilles", "Lentilles cuites", 125, 10.1, 16.2, 0.6, ["lentille", "lentilles corail", "dahl", "dal", "pois casses"], 200),
  F("pois-chiches", "Pois chiches cuits", 148, 8.3, 17.7, 3, ["pois chiche"], 150),
  F("haricots-rouges", "Haricots rouges", 108, 8.3, 13, 1, ["haricots rouges", "haricots blancs", "flageolet", "feve", "edamame", "haricots noirs"], 150),
  F("falafel", "Falafels", 211, 7.4, 17.7, 10.8, ["falafel"], 100, { unit: [20, "falafel", "falafels"] }),
  F("houmous", "Houmous", 258, 8.1, 9, 19.9, ["houmous", "hummus"], 50),
  F("pain", "Pain", 276, 9, 55, 1.4, ["pain", "tartine", "toast", "pain blanc", "pain de campagne", "pain aux cereales", "pain aux noix", "pain aux olives", "pain de seigle", "pain au levain", "pain noir", "pain pita", "pita", "petit pain"], 50, { unit: [30, "tranche de pain", "tranches de pain"], w: { tranche: 30, morceau: 40 } }),
  F("pain-complet", "Pain complet", 234, 9.5, 41.2, 1.7, ["pain complet", "pain de mie complet", "pain integral", "pain proteine"], 50, { w: { tranche: 35, morceau: 40 } }),
  F("pain-de-mie", "Pain de mie", 279, 7.7, 50.4, 4.4, ["pain de mie", "pain burger", "pain a burger", "bun", "muffin anglais", "pain viennois"], 50, { w: { tranche: 25 }, p: { bun: [60, "bun", "buns"], "muffin anglais": [60, "muffin anglais", "muffins anglais"] } }),
  F("naan", "Naan", 278, 8.2, 47.3, 6.1, ["naan", "cheese naan", "naan fromage"], 100, { unit: [100, "naan", "naans"] }),
  F("baguette", "Baguette", 287, 9.1, 58.3, 1.4, ["baguette", "tradition"], 80, { unit: [250, "baguette", "baguettes"], w: { morceau: 60, tranche: 25 } }),
  F("biscotte", "Biscottes", 394, 11, 73.2, 5.4, ["biscotte", "pain grille", "cracotte", "wasa", "krisprolls", "crouton"], 20, { unit: [9, "biscotte", "biscottes"] }),
  F("galette-riz", "Galettes de riz", 381, 8.8, 77.9, 3, ["galette de riz", "galettes de riz"], 18, { unit: [9, "galette de riz", "galettes de riz"] }),
  F("avoine", "Flocons d'avoine", 369, 11.4, 57.7, 7.8, ["flocons d avoine", "avoine", "flocon", "son d avoine"], 50, { w: { bol: 50 } }),
  F("porridge", "Porridge", 101, 4.7, 13.8, 2.6, ["porridge", "overnight oats"], 250, { w: { bol: 250 } }),
  F("cereales", "Céréales", 402, 8, 73.2, 7.2, ["cereale", "muesli", "granola", "corn flakes", "special k", "chocapic"], 40, { w: { bol: 40 } }),
  F("croissant", "Croissant", 417, 7.2, 46.2, 22.1, ["croissant", "viennoiserie", "croissant aux amandes"], 60, { unit: [60, "croissant", "croissants"], p: { "croissant aux amandes": [90, "croissant aux amandes", "croissants aux amandes"] } }),
  F("pain-chocolat", "Pain au chocolat", 423, 8.2, 45.4, 22.5, ["pain au chocolat", "chocolatine", "pain aux raisins", "chausson aux pommes"], 70, { unit: [70, "pain au chocolat", "pains au chocolat"], p: { "chausson aux pommes": [80, "chausson aux pommes", "chaussons aux pommes"] } }),
  F("brioche", "Brioche", 363, 8.4, 52.1, 13, ["brioche", "pain au lait", "pain perdu"], 50, { w: { tranche: 35 }, p: { "pain au lait": [35, "pain au lait", "pains au lait"], "pain perdu": [80, "pain perdu", "pains perdus"] } }),
  F("crepe", "Crêpe", 257, 6.3, 41.6, 6.8, ["crepe", "pancake", "blini"], 60, { unit: [60, "crêpe", "crêpes"], p: { pancake: [45, "pancake", "pancakes"], blini: [12, "blini", "blinis"] } }),
  F("gaufre", "Gaufre", 301, 8, 36.1, 13.4, ["gaufre"], 80, { unit: [80, "gaufre", "gaufres"] }),
  F("galette-complete", "Galette complète", 219, 15.3, 15.2, 9.8, ["galette complete", "galette jambon oeuf fromage", "galette sarrasin", "galette de sarrasin", "galette bretonne"], 220, { unit: [220, "galette", "galettes"] }),
  // Fruits et légumes
  F("banane", "Banane", 88, 1.1, 19.7, 0.2, ["banane"], 120, { unit: [120, "banane", "bananes"] }),
  F("pomme", "Pomme", 51, 0.3, 11.9, 0.2, ["pomme"], 150, { unit: [150, "pomme", "pommes"] }),
  F("orange", "Orange", 42, 0.8, 8, 0.2, ["orange", "pamplemousse", "pomelo"], 150, { unit: [150, "orange", "oranges"] }),
  F("clementine", "Clémentine", 46, 0.8, 9.2, 0.2, ["clementine", "mandarine"], 60, { unit: [60, "clémentine", "clémentines"] }),
  F("citron", "Citron", 24, 0.2, 1.6, 0.2, ["citron", "jus de citron", "citron vert"], 20),
  F("kiwi", "Kiwi", 61, 0.9, 11, 0.6, ["kiwi"], 75, { unit: [75, "kiwi", "kiwis"] }),
  F("fruits-rouges", "Fruits rouges", 46, 1, 7, 0.5, ["fruits rouges", "fraise", "framboise", "myrtille", "cerise", "mure", "cassis", "groseille"], 125, { w: { barquette: 250, bol: 150 }, p: { fraise: [12, "fraise", "fraises"], framboise: [4, "framboise", "framboises"], myrtille: [1.5, "myrtille", "myrtilles"], cerise: [8, "cerise", "cerises"], mure: [5, "mûre", "mûres"] } }),
  F("raisin", "Raisin", 71, 0.7, 16.3, 0.2, ["raisin", "grain de raisin"], 125, { w: { grappe: 150 }, p: { raisin: [5, "grain de raisin", "grains de raisin"], "grain de raisin": [5, "grain de raisin", "grains de raisin"] } }),
  F("fruit", "Fruit", 57, 0.7, 12.1, 0.3, ["fruit", "poire", "peche", "nectarine", "ananas", "mangue", "melon", "pasteque", "prune", "mirabelle", "litchi", "papaye", "grenade", "fruit de la passion", "salade de fruits", "brugnon", "kaki"], 150, { unit: [150, "fruit", "fruits"], w: { tranche: 100, bol: 200 }, p: { prune: [35, "prune", "prunes"], mirabelle: [12, "mirabelle", "mirabelles"], litchi: [12, "litchi", "litchis"], melon: [400, "melon", "melons"], mangue: [200, "mangue", "mangues"], "fruit de la passion": [20, "fruit de la passion", "fruits de la passion"] } }),
  F("abricot", "Abricot", 44, 0.8, 9, 0.2, ["abricot", "figue"], 80, { unit: [40, "abricot", "abricots"] }),
  F("compote", "Compote", 80, 0.3, 19.1, 0.2, ["compote", "compote de pomme", "compote sans sucre", "pom potes"], 100, { unit: [100, "compote", "compotes"], w: { gourde: 90, pot: 100 } }),
  F("avocat", "Avocat", 203, 1.6, 0, 20.6, ["avocat", "guacamole"], 75, { unit: [150, "avocat", "avocats"] }),
  F("dattes", "Dattes", 287, 1.8, 64.7, 0.2, ["datte"], 24, { unit: [8, "datte", "dattes"] }),
  F("fruits-secs", "Raisins secs", 322, 3, 73.2, 0.9, ["raisins secs", "fruits secs", "abricots secs", "abricot sec", "pruneaux", "pruneau", "cranberries sechees", "cranberries"], 30, { p: { "abricots secs": [8, "abricot sec", "abricots secs"], "abricot sec": [8, "abricot sec", "abricots secs"], pruneaux: [8, "pruneau", "pruneaux"], pruneau: [8, "pruneau", "pruneaux"] } }),
  F("oleagineux", "Fruits à coque", 632, 18.2, 10.5, 55, ["amande", "noix", "noisette", "noix de cajou", "cajou", "pistache", "cacahuete", "oleagineux", "fruits a coque", "noix de pecan", "noix du bresil", "graines", "graines de chia", "graines de courge", "graines de tournesol"], 30, { p: { amande: [1.2, "amande", "amandes"], noix: [5, "noix", "noix"], noisette: [1.3, "noisette", "noisettes"], "noix de cajou": [1.6, "noix de cajou", "noix de cajou"], cajou: [1.6, "noix de cajou", "noix de cajou"], pistache: [0.7, "pistache", "pistaches"], cacahuete: [0.8, "cacahuète", "cacahuètes"], "noix de pecan": [2, "noix de pécan", "noix de pécan"], "noix du bresil": [4, "noix du Brésil", "noix du Brésil"] } }),
  F("beurre-cacahuete", "Beurre de cacahuète", 643, 25.4, 17.3, 51.4, ["beurre de cacahuete", "beurre d amande", "puree d amande", "beurre de cacahouete", "peanut butter", "puree de cacahuete", "tahini", "tahin"], 15),
  F("olives", "Olives", 165, 1.3, 0.7, 16.6, ["olive", "tapenade"], 25, { p: { olive: [4, "olive", "olives"] } }),
  F("legumes", "Légumes", 29, 1.7, 3.7, 0.3, ["legume", "brocoli", "haricots verts", "courgette", "epinard", "chou", "carotte", "poivron", "ratatouille", "champignon", "asperge", "chou fleur", "aubergine", "poelee de legumes", "petits pois", "poireau", "legumes verts", "endive", "betterave", "oignon", "celeri", "fenouil", "navet", "potiron", "potimarron", "courge", "butternut", "blette", "artichaut", "chou rouge", "chou de bruxelles", "haricots beurre", "haricots plats", "jardiniere", "julienne de legumes", "panais", "germes de soja", "pousses de soja", "salsifis", "patisson"], 200, { w: { assiette: 250, bol: 200 } }),
  F("salade", "Salade verte", 14, 1, 1.5, 0.1, ["salade", "salade verte", "laitue", "roquette", "mache", "concombre", "crudite", "radis", "cornichon", "mesclun", "jeunes pousses"], 80, { w: { bol: 80, assiette: 100 } }),
  F("tomate", "Tomate", 19, 0.6, 3.7, 0.2, ["tomate", "tomates cerises", "tomate cerise"], 120, { unit: [120, "tomate", "tomates"] }),
  F("soupe", "Soupe de légumes", 40, 1.4, 4.8, 1.4, ["soupe", "veloute", "potage", "gaspacho", "bouillon", "soupe miso", "soupe a l oignon"], 300, { w: { bol: 300, assiette: 300 }, p: { "soupe miso": [150, "soupe miso", "soupes miso"], bouillon: [200, "bouillon", "bouillons"] } }),
  // Plats
  F("salade-composee", "Salade composée", 150, 7.1, 5.3, 10.8, ["salade composee", "salade cesar", "salade nicoise", "salade de pates", "salade de riz", "salade de quinoa", "salade de chevre chaud", "salade de chevre", "salade chevre chaud", "salade landaise", "salade de poulet", "salade poulet", "salade de thon", "salade grecque", "salade italienne", "salade piemontaise"], 350, { w: { bol: 350, assiette: 350 } }),
  F("pizza", "Pizza", 234, 10, 27.4, 8.9, ["pizza", "pizza margherita", "pizza reine", "calzone", "pizza 4 fromages", "pizza quatre fromages", "pizza 3 fromages", "pizza chorizo", "pizza regina", "pizza savoyarde"], 400, { unit: [400, "pizza", "pizzas"], w: { part: 125, tranche: 125 } }),
  F("quiche", "Quiche", 269, 8.4, 21.5, 16.4, ["quiche", "quiche lorraine", "tarte salee", "tarte aux legumes", "tarte aux poireaux", "tarte a l oignon", "flammekueche", "tarte flambee", "friand", "feuillete"], 150, { w: { part: 150, tranche: 150 }, p: { flammekueche: [250, "flammekueche", "flammekueches"], "tarte flambee": [250, "tarte flambée", "tartes flambées"], friand: [130, "friand", "friands"], feuillete: [120, "feuilleté", "feuilletés"] } }),
  F("lasagnes", "Lasagnes", 134, 6.3, 13.5, 5.7, ["lasagne", "cannelloni", "gratin de pates"], 300, { w: { part: 300, assiette: 300 } }),
  F("hachis", "Hachis parmentier", 138, 6, 9.4, 8.2, ["hachis parmentier", "hachis", "parmentier"], 300, { w: { part: 300, assiette: 300 } }),
  F("gratin", "Gratin", 113, 3.4, 14.5, 4.2, ["gratin", "gratin dauphinois", "gratin de legumes", "moussaka", "endives au jambon"], 250, { w: { part: 250, assiette: 300 } }),
  F("legumes-farcis", "Légumes farcis", 127, 6, 3, 9.7, ["legumes farcis", "tomate farcie", "courgette farcie", "poivron farci", "aubergine farcie"], 300, { unit: [150, "légume farci", "légumes farcis"] }),
  F("tartiflette", "Tartiflette", 161, 6, 13.5, 8.9, ["tartiflette", "croziflette"], 400, { w: { part: 400, assiette: 400 } }),
  F("raclette", "Raclette (repas)", 193, 13.4, 8.1, 11.6, ["raclette", "repas raclette", "soiree raclette"], 550, { w: { assiette: 550 } }),
  F("fondue", "Fondue savoyarde", 262, 11.8, 30.9, 9.2, ["fondue", "fondue savoyarde", "fondue au fromage"], 400, { w: { assiette: 400 } }),
  F("boulettes", "Boulettes de viande", 217, 18.5, 5.7, 13.3, ["boulette", "boulette de viande", "boulette de boeuf", "kefta", "paupiette"], 125, { unit: [25, "boulette", "boulettes"], p: { paupiette: [120, "paupiette", "paupiettes"] } }),
  F("burger", "Burger", 251, 13.3, 29.5, 8.4, ["burger", "hamburger", "cheeseburger", "big mac", "whopper", "double cheese"], 220, { unit: [220, "burger", "burgers"], p: { cheeseburger: [180, "cheeseburger", "cheeseburgers"], hamburger: [180, "hamburger", "hamburgers"], whopper: [270, "Whopper", "Whopper"], "double cheese": [170, "double cheese", "double cheese"] } }),
  F("kebab", "Kebab", 272, 15, 29.9, 9.8, ["kebab", "grec", "doner", "shawarma"], 350, { unit: [350, "kebab", "kebabs"] }),
  F("tacos", "Tacos", 233, 13.6, 22.6, 9.4, ["tacos", "french tacos"], 400, { unit: [400, "tacos", "tacos"] }),
  F("fish-and-chips", "Fish and chips", 231, 7, 24.5, 11.1, ["fish and chips", "fish n chips"], 350, { unit: [350, "fish and chips", "fish and chips"] }),
  F("bobun", "Bo bun", 150, 5.7, 22.7, 3.6, ["bo bun", "bobun"], 500, { unit: [500, "bo bun", "bo buns"] }),
  F("ramen", "Ramen", 89, 6.1, 9.2, 2.9, ["ramen", "pho", "soupe pho", "soupe vietnamienne", "soupe chinoise", "soupe de nouilles", "udon"], 550, { w: { bol: 550 } }),
  F("nem", "Nems", 216, 7.5, 22.4, 10, ["nem", "samoussa", "samosa", "accra", "beignet de crevette"], 120, { unit: [60, "nem", "nems"], p: { samoussa: [40, "samoussa", "samoussas"], samosa: [40, "samoussa", "samoussas"], accra: [20, "accra", "accras"], "beignet de crevette": [25, "beignet de crevette", "beignets de crevette"] } }),
  F("rouleau-printemps", "Rouleau de printemps", 103, 4.6, 16.6, 1.8, ["rouleau de printemps"], 90, { unit: [90, "rouleau de printemps", "rouleaux de printemps"] }),
  F("gyoza", "Gyozas", 172, 5.5, 23.2, 5.5, ["gyoza", "ravioli vapeur", "dim sum", "wonton", "bouchee vapeur"], 130, { unit: [22, "gyoza", "gyozas"] }),
  F("sandwich", "Sandwich", 280, 12.4, 30.3, 11.7, ["sandwich", "jambon beurre", "panini", "wrap", "club sandwich", "croque monsieur", "croque madame", "bagel", "hot dog", "fajita", "burrito", "quesadilla"], 250, { unit: [250, "sandwich", "sandwichs"], p: { panini: [220, "panini", "paninis"], wrap: [200, "wrap", "wraps"], "croque monsieur": [160, "croque-monsieur", "croque-monsieur"], "croque madame": [210, "croque-madame", "croque-madame"], bagel: [210, "bagel", "bagels"], "hot dog": [140, "hot-dog", "hot-dogs"], fajita: [130, "fajita", "fajitas"], burrito: [300, "burrito", "burritos"], quesadilla: [180, "quesadilla", "quesadillas"] } }),
  F("sushi", "Sushis", 171, 6.7, 26.9, 3.7, ["sushi", "maki", "california roll", "california", "chirashi"], 240, { unit: [30, "sushi", "sushis"], p: { maki: [20, "maki", "makis"], california: [25, "california", "californias"], "california roll": [25, "california roll", "california rolls"], chirashi: [350, "chirashi", "chirashis"] } }),
  F("poke", "Poke bowl", 150, 5.6, 21, 4.7, ["poke", "poke bowl", "buddha bowl", "bowl", "poke bowl saumon", "poke saumon", "poke bowl poulet", "poke poulet", "poke bowl thon", "poke thon", "bibimbap", "donburi"], 400, { unit: [400, "poke bowl", "poke bowls"] }),
  F("riz-cantonais", "Riz cantonais", 164, 5.5, 23.6, 4.9, ["riz cantonais", "riz frit", "nasi goreng", "pad thai", "nouilles sautees", "wok"], 300, { w: { assiette: 300, bol: 300 } }),
  F("couscous", "Couscous", 128, 7.6, 12.5, 4.7, ["couscous", "couscous royal", "couscous poulet", "tajine", "paella"], 400, { w: { assiette: 400 } }),
  F("chili", "Chili con carne", 118, 7.1, 13, 3.4, ["chili", "chili con carne", "chili sin carne"], 300, { w: { assiette: 300, bol: 300 } }),
  F("plat-cuisine", "Plat cuisiné", 134, 6.6, 12, 6, ["plat cuisine", "plat prepare", "plat du jour", "blanquette", "boeuf bourguignon", "curry", "pot au feu", "risotto", "cassoulet", "choucroute", "plat en sauce"], 300, { w: { assiette: 300, part: 300 }, p: { cassoulet: [400, "cassoulet", "cassoulets"], choucroute: [450, "choucroute", "choucroutes"] } }),
  F("bolognaise", "Sauce bolognaise", 94, 4.2, 7.3, 4.8, ["bolognaise", "sauce bolognaise", "sauce tomate viande", "bolo", "bolognese"], 150),
  F("carbonara", "Sauce carbonara", 160, 5.2, 4.7, 12.8, ["carbonara", "sauce carbonara", "carbo"], 100),
  F("pesto", "Pesto", 370, 3.9, 6.6, 35.4, ["pesto", "sauce pesto"], 30),
  F("sauce-creme", "Sauce à la crème", 118, 2, 6.9, 9, ["sauce creme", "sauce a la creme", "sauce curry", "sauce champignon", "sauce poivre", "sauce au poivre", "sauce roquefort", "bechamel", "sauce bechamel", "sauce coco", "sauce tikka"], 60),
  F("sauce-tomate", "Sauce tomate", 67, 1.5, 7.6, 2.9, ["sauce tomate", "coulis de tomate"], 100),
  // Sucré, gras, apéritif
  F("chocolat-noir", "Chocolat noir", 591, 10.4, 26.9, 46.3, ["chocolat noir", "chocolat"], 20, { w: { carre: 10, tablette: 100, barre: 10 } }),
  F("chocolat-lait", "Chocolat au lait", 550, 7.5, 58.9, 30.8, ["chocolat au lait", "chocolat blanc", "kinder", "kinder bueno", "barre chocolatee", "mars", "snickers", "twix", "bounty", "kit kat", "kitkat"], 40, { w: { carre: 10, barre: 45 }, p: { kinder: [13, "Kinder", "Kinder"], "kinder bueno": [43, "Kinder Bueno", "Kinder Bueno"], mars: [45, "Mars", "Mars"], snickers: [50, "Snickers", "Snickers"], twix: [50, "Twix", "Twix"], bounty: [57, "Bounty", "Bounty"], "kit kat": [42, "Kit Kat", "Kit Kat"], kitkat: [42, "Kit Kat", "Kit Kat"] } }),
  F("pate-tartiner", "Pâte à tartiner", 549, 5, 57.9, 32.4, ["pate a tartiner", "nutella"], 20),
  F("gateau", "Gâteau", 410, 5.5, 51.8, 19.6, ["gateau", "cake", "fondant", "pastisserie", "patisserie", "tiramisu", "cheesecake", "quatre quarts", "galette des rois", "buche de noel", "buche", "pain d epices", "macaron", "chouquette"], 100, { w: { part: 100, tranche: 80 }, p: { macaron: [18, "macaron", "macarons"], chouquette: [11, "chouquette", "chouquettes"] } }),
  F("tarte", "Tarte aux fruits", 245, 3.2, 34.1, 10, ["tarte", "tarte aux pommes", "tarte tatin", "crumble", "clafoutis"], 120, { w: { part: 120, tranche: 120 } }),
  F("eclair", "Éclair", 264, 5.8, 31.6, 11.8, ["eclair", "chou a la creme", "religieuse", "profiterole", "mille feuille", "paris brest", "flan"], 90, { unit: [90, "éclair", "éclairs"], w: { part: 110 }, p: { flan: [110, "flan", "flans"], profiterole: [40, "profiterole", "profiteroles"], "chou a la creme": [60, "chou à la crème", "choux à la crème"], religieuse: [90, "religieuse", "religieuses"], "mille feuille": [100, "mille-feuille", "mille-feuilles"], "paris brest": [100, "paris-brest", "paris-brest"] } }),
  F("mousse", "Mousse au chocolat", 319, 7.2, 23.8, 21.1, ["mousse au chocolat", "creme brulee", "panna cotta", "tiramisu verrine"], 90, { unit: [90, "mousse au chocolat", "mousses au chocolat"], p: { "creme brulee": [100, "crème brûlée", "crèmes brûlées"], "panna cotta": [100, "panna cotta", "panna cotta"] } }),
  F("riz-au-lait", "Riz au lait", 121, 2.9, 18.9, 3.4, ["riz au lait", "semoule au lait", "gateau de riz", "gateau de semoule", "ile flottante"], 130, { unit: [130, "riz au lait", "riz au lait"], p: { "ile flottante": [130, "île flottante", "îles flottantes"] } }),
  F("brownie", "Brownie", 458, 5.9, 50.6, 25.4, ["brownie", "muffin", "donut", "beignet", "madeleine", "financier", "cannele"], 60, { unit: [60, "brownie", "brownies"], p: { muffin: [85, "muffin", "muffins"], beignet: [70, "beignet", "beignets"], madeleine: [28, "madeleine", "madeleines"], financier: [30, "financier", "financiers"], cannele: [60, "cannelé", "cannelés"] } }),
  F("cookie", "Cookie", 493, 6.4, 61, 23.8, ["cookie", "biscuit", "petit beurre", "gateau sec", "palmier", "speculoos", "biscuits aperitif", "prince", "bn", "sable", "galette bretonne au beurre"], 30, { unit: [12, "biscuit", "biscuits"], w: { paquet: 150 }, p: { cookie: [25, "cookie", "cookies"], palmier: [35, "palmier", "palmiers"], speculoos: [8, "spéculoos", "spéculoos"], "petit beurre": [8, "petit beurre", "petits beurres"], prince: [22, "Prince", "Prince"], bn: [20, "BN", "BN"] } }),
  F("barre-cereales", "Barre de céréales", 419, 5.7, 70.4, 11.8, ["barre de cereales", "barre cereales", "barre energetique", "barre de granola", "barre d avoine"], 25, { unit: [25, "barre de céréales", "barres de céréales"] }),
  F("glace", "Glace", 191, 2.5, 26.1, 8.4, ["glace", "creme glacee", "sorbet", "esquimau", "magnum", "cornet de glace", "yaourt glace"], 100, { w: { boule: 50, pot: 100 }, p: { esquimau: [60, "esquimau", "esquimaux"], magnum: [85, "Magnum", "Magnum"] } }),
  F("bonbons", "Bonbons", 339, 4.9, 76.9, 0.5, ["bonbon", "haribo", "confiserie"], 30, { w: { sachet: 100, poignee: 30 } }),
  F("miel", "Miel", 331, 0.7, 82.1, 0, ["miel", "sirop d erable", "sirop d agave"], 10),
  F("confiture", "Confiture", 242, 0.3, 59.5, 0.1, ["confiture", "gelee", "creme de marrons"], 20),
  F("sucre", "Sucre", 399, 0, 99.7, 0, ["sucre", "morceau de sucre", "sucre en poudre", "cassonade"], 5, { w: { morceau: 5, sachet: 5 } }),
  F("huile", "Huile", 899, 0.2, 0, 99.9, ["huile", "huile d olive", "huile de colza", "huile de tournesol", "huile de coco"], 10),
  F("vinaigrette", "Vinaigrette", 475, 0.6, 2.9, 51, ["vinaigrette", "sauce salade"], 15),
  F("mayonnaise", "Mayonnaise", 692, 1.3, 3.4, 74.5, ["mayonnaise", "mayo", "sauce burger", "aioli", "sauce blanche", "sauce algerienne", "sauce samourai"], 15),
  F("ketchup", "Ketchup", 108, 1.2, 23.7, 0.2, ["ketchup", "moutarde", "sauce barbecue", "sauce soja"], 15),
  // Boissons
  F("eau", "Eau", 0, 0, 0, 0, ["eau", "eau gazeuse", "eau petillante", "perrier", "eau plate"], 250, { liquid: true, w: { verre: 200, bouteille: 500, gourde: 500 } }),
  F("cafe", "Café", 5.8, 0.2, 1.4, 0, ["cafe", "expresso", "espresso", "cafe noir", "allonge", "americano", "ristretto"], 60, { liquid: true, unit: [60, "café", "cafés"], w: { tasse: 150, mug: 250 } }),
  F("cafe-lait", "Café au lait", 22, 1.4, 2.3, 0.8, ["cafe au lait", "cafe creme", "latte", "cappuccino", "flat white", "noisette au lait", "cafe glace", "cafe frappe", "frappuccino", "the au lait chai", "chai", "chai latte", "matcha latte"], 250, { liquid: true, unit: [250, "café au lait", "cafés au lait"] }),
  F("the", "Thé", 0.4, 0.1, 0, 0, ["the", "the vert", "the noir", "tisane", "infusion", "matcha"], 250, { liquid: true, unit: [250, "thé", "thés"], w: { tasse: 250, mug: 300 } }),
  F("chocolat-chaud", "Chocolat chaud", 66, 3.8, 9.5, 1.4, ["chocolat chaud", "lait chocolate", "cacao", "poudre chocolatee", "nesquik", "benco"], 250, { liquid: true, w: { bol: 300, tasse: 200, verre: 200 } }),
  F("jus", "Jus de fruits", 47, 0.5, 10.2, 0.1, ["jus d orange", "jus de fruits", "jus de pomme", "jus", "jus de raisin", "nectar", "orange pressee"], 200, { liquid: true, w: { verre: 200, bouteille: 330, brique: 200 } }),
  F("smoothie", "Smoothie", 60, 0.6, 12.9, 0.3, ["smoothie"], 250, { liquid: true, w: { verre: 250, bouteille: 250 } }),
  F("soda", "Soda", 40, 0, 10, 0, ["soda", "coca", "coca cola", "fanta", "sprite", "orangina", "ice tea", "limonade", "pepsi", "schweppes", "sirop", "the glace", "diabolo", "citronnade"], 330, { liquid: true, unit: [330, "soda", "sodas"], w: { verre: 200, canette: 330, bouteille: 500 } }),
  F("soda-zero", "Soda zéro", 1, 0, 0.2, 0, ["coca zero", "coca light", "soda zero", "soda light", "pepsi max", "zero"], 330, { liquid: true, unit: [330, "soda zéro", "sodas zéro"], w: { verre: 200, canette: 330, bouteille: 500 } }),
  F("boisson-energisante", "Boisson énergisante", 41, 0.1, 10.2, 0, ["boisson energisante", "monster", "red bull", "redbull", "celsius", "burn"], 250, { liquid: true, unit: [250, "boisson énergisante", "boissons énergisantes"], w: { canette: 250 } }),
  F("biere", "Bière", 39, 0.4, 3.1, 0, ["biere", "pression", "ipa", "panache"], 250, { liquid: true, unit: [250, "bière", "bières"], w: { pinte: 500, canette: 330, bouteille: 330, verre: 250 } }),
  F("vin", "Vin", 77, 0.2, 1, 0.1, ["vin", "vin rouge", "vin blanc", "rose", "champagne", "cidre", "prosecco", "kir", "vin chaud"], 125, { liquid: true, w: { verre: 125, coupe: 100, bouteille: 750 } }),
  F("cocktail", "Cocktail", 121, 0, 7.7, 2.2, ["cocktail", "mojito", "spritz", "pina colada", "sangria", "punch", "margarita"], 200, { liquid: true, unit: [200, "cocktail", "cocktails"], w: { verre: 200 } }),
  F("alcool-fort", "Alcool fort", 252, 0, 0.1, 0, ["whisky", "vodka", "rhum", "gin", "pastis", "ricard", "tequila", "cognac", "digestif", "shot"], 40, { liquid: true, w: { verre: 40, shot: 30 } }),
  F("creatine", "Créatine", 0, 0, 0, 0, ["creatine"], 5, { w: { dose: 5, mesure: 5, cuillere: 5 } }),
];

/* ================= Analyse d'un repas ================= */

/** @param {unknown} s */
function norm(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
/** @param {string} s */
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Contenants et mesures (poids par défaut, en g ou ml). Ordre : les plus longs d'abord. */
const UNITS = [
  { key: "cuillere a soupe", re: /\b(?:cuilleres? a soupe|c a s|cas|cs|cuilleree a soupe)\b/, g: 15, one: "cuillère à soupe", many: "cuillères à soupe" },
  { key: "cuillere a cafe", re: /\b(?:cuilleres? a cafe|c a c|cac|cc|cuilleree a cafe)\b/, g: 5, one: "cuillère à café", many: "cuillères à café" },
  { key: "cuillere", re: /\bcuilleres?\b/, g: 10, one: "cuillère", many: "cuillères" },
  { key: "part", re: /\bparts?\b/, g: 120, one: "part", many: "parts" },
  { key: "tranche", re: /\btranches?\b/, g: 30, one: "tranche", many: "tranches" },
  { key: "tartine", re: /\btartines?\b/, g: 30, one: "tartine", many: "tartines", as: "tranche" },
  { key: "rondelle", re: /\brondelles?\b/, g: 10, one: "rondelle", many: "rondelles" },
  { key: "bol", re: /\bbols?\b/, g: 250, one: "bol", many: "bols" },
  { key: "plateau", re: /\bplateaux?\b/, g: 250, one: "plateau", many: "plateaux" },
  { key: "assiette", re: /\bassiettes?\b/, g: 300, one: "assiette", many: "assiettes" },
  { key: "verre", re: /\bverres?\b/, g: 200, one: "verre", many: "verres" },
  { key: "tasse", re: /\btasses?\b/, g: 200, one: "tasse", many: "tasses" },
  { key: "mug", re: /\bmugs?\b/, g: 300, one: "mug", many: "mugs" },
  { key: "canette", re: /\b(?:canettes?|cannettes?)\b/, g: 330, one: "canette", many: "canettes" },
  { key: "bouteille", re: /\bbouteilles?\b/, g: 500, one: "bouteille", many: "bouteilles" },
  { key: "brique", re: /\bbriques?\b/, g: 200, one: "brique", many: "briques" },
  { key: "gourde", re: /\bgourdes?\b/, g: 90, one: "gourde", many: "gourdes" },
  { key: "pinte", re: /\bpintes?\b/, g: 500, one: "pinte", many: "pintes" },
  { key: "coupe", re: /\bcoupes?\b/, g: 100, one: "coupe", many: "coupes" },
  { key: "shot", re: /\bshots?\b/, g: 30, one: "shot", many: "shots" },
  { key: "carre", re: /\bcarres?\b/, g: 10, one: "carré", many: "carrés" },
  { key: "tablette", re: /\btablettes?\b/, g: 100, one: "tablette", many: "tablettes" },
  { key: "barre", re: /\bbarres?\b/, g: 40, one: "barre", many: "barres" },
  { key: "poignee", re: /\bpoignees?\b/, g: 30, one: "poignée", many: "poignées" },
  { key: "scoop", re: /\bscoops?\b/, g: 30, one: "dose", many: "doses" },
  { key: "dose", re: /\bdoses?\b/, g: 30, one: "dose", many: "doses" },
  { key: "mesure", re: /\bmesures?\b/, g: 30, one: "mesure", many: "mesures" },
  { key: "shaker", re: /\bshakers?\b/, g: 30, one: "shaker", many: "shakers" },
  { key: "pot", re: /\bpots?\b/, g: 125, one: "pot", many: "pots" },
  { key: "boule", re: /\bboules?\b/, g: 60, one: "boule", many: "boules" },
  { key: "morceau", re: /\b(?:morceaux?|bouts?)\b/, g: 40, one: "morceau", many: "morceaux" },
  { key: "barquette", re: /\bbarquettes?\b/, g: 250, one: "barquette", many: "barquettes" },
  { key: "sachet", re: /\bsachets?\b/, g: 30, one: "sachet", many: "sachets" },
  { key: "paquet", re: /\bpaquets?\b/, g: 45, one: "paquet", many: "paquets" },
  { key: "boite", re: /\bboites?\b/, g: 150, one: "boîte", many: "boîtes" },
  { key: "cornet", re: /\bcornets?\b/, g: 120, one: "cornet", many: "cornets" },
  { key: "grappe", re: /\bgrappes?\b/, g: 150, one: "grappe", many: "grappes" },
  { key: "louche", re: /\blouches?\b/, g: 150, one: "louche", many: "louches" },
  { key: "nuage", re: /\b(?:nuages?|larmes?|gouttes?)\b/, g: 20, one: "nuage", many: "nuages" },
  { key: "portion", re: /\bportions?\b/, g: 0, one: "portion", many: "portions" },
];

/** @type {Record<string, number>} */
const WORDN = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20, trente: 30, dizaine: 10, douzaine: 12, quinzaine: 15, vingtaine: 20, trentaine: 30 };
const NUMW = Object.keys(WORDN).join("|");
const STOPW = /\b(j ai|jai|j|ai|mange|manger|mangé|bu|boire|pris|ce midi|ce soir|ce matin|a midi|le soir|le matin|au petit dej|petit dej|petit dejeuner|dejeuner|diner|gouter|collation|en|un peu|du|de la|des|de|d|le|la|les|l|un|une|au|aux|a la|a|fait|plus|aussi|encore|avec|sans|petit|petite|petits|petites|gros|grosse|grand|grande|bon|bonne|tres|vers|environ|maison|nature|frais|fraiche|cuit|cuite|cuits|cuites|grille|grillee|vapeur|sale|sucre|demie?|quart|moitie|et|ou|puis|apres|avant|sport|seance|entrainement|midi|soir|matin|h|heure|heures|kcal|calories|calorie|x|entier|entiere|entiers|entieres|quarts|moities|bien|copieux|copieuse|maison|juste|seulement|beaucoup|chacune?|chaque|pas mal|pas que|pas trop|pas|total|en tout|journee|je|suis|aujourd hui|ca|c est|donne|soit|pour|repas|rien|pieces?|viandes?|filets?|paves?|dos|escalopes?|rotie?s?|facon|sauce|style|type|gout|saveur|parfum|recette|grand mere|apero|aperitif|entree|plat|dessert|snack|encas|reste|restes|bio|light|allegee?s?|legere?|doux|demi sel|salee?|sucree?|chaude?s?|froide?s?|tiede|poele|poelee?s?|marinee?s?|saute|sautee?s?|braisee?s?|fumee?s?|farcie?s?|gratinee?s?|panee?s?|rapee?s?|fondue?|fondant|natures|vanille|caramel|menthe|basilic|persil|ciboulette|coriandre|herbes?|epices?|ail|echalotes?|sel|poivre|curcuma|cumin|paprika|cannelle|citronnee?|tandoori|basquaise|provencale|dessus|dedans|dans|sur|chez|mes|mon|ma|ce|cette|menu|bleu|saignant|massala|masala|grenailles?|cote|deja|puis|mais|bol|midi|enorme|double|triple|mini|maxi)\b/g;

/**
 * Le mot précis a ses valeurs à lui : « petits pois », 61 kcal, pas les 29 de « légumes ». Même aliment de la table (famille, portion, pièce),
 * autre ligne officielle (src/domain/food-lines.js). @type {Map<string, Food>}
 */
export const PRECISE = new Map(LINES.map(([id, a, said, kcal, protein, carbs, fat, , portion]) => {
  const f = /** @type {Food} */ (getFood(id)), proper = said[0] === "*";
  return [a, { ...f, name: proper ? said.slice(1) : said, kcal: +kcal, protein: +protein, carbs: +carbs, fat: +fat, ...(proper ? { proper } : {}), ...(portion ? { portion: +portion, ...(f.unit ? { unit: { ...f.unit, g: +portion } } : {}) } : {}) }];
}));

/** Index des alias : les plus longs d'abord ; pluriels (s, x) tolérés sur chaque mot. */
const FOOD_IDX = [...new Map([...FOODS.flatMap(f => f.aliases.map(a => /** @type {[string, Food]} */ ([a, f]))), ...PRECISE])].map(([a, f]) => ({
  a,
  f,
  re: new RegExp(`(^|\\s)${a.split(" ").map(w => `${escRe(w)}(?:s|x)?`).join("\\s+")}(?=\\s|$)`),
})).sort((x, y) => y.a.length - x.a.length);

/** Nombre à la française : 1,5 ; ½. @param {number} n */
function fmtQty(n) {
  if (n === 0.5) return "½";
  if (n === 0.25) return "¼";
  if (n === 0.75) return "¾";
  return String(Math.round(n * 100) / 100).replace(".", ",");
}
/** « de » ou « d' » devant un nom. @param {string} name */
function de(name) {
  const n = norm(name);
  if (/^[aeiouy]/.test(n)) return `d'${name}`;
  if (/^h/.test(n) && !/^(hari|hach|hamb|houm|hare|homa)/.test(n)) return `d'${name}`;
  return `de ${name}`;
}
/** @param {string} s */
const lowerFirst = s => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** Énergie écrite : « 900 kcal », « 1 200 calories », « 90 cal ». */
const ENERGY = /(\d{1,2} \d{3}|\d+(?:\.\d+)?)\s*(kj|kilojoules?|kcals?|k cals?|kilo ?calories?|calories?|cals?)\b(?:\s*(?:pour|par|aux?|les)?\s*100\s*(?:g|gr|grammes?|ml)\b)?/g;
/** Une unité de quantité juste après un nombre : ce nombre-là n'est pas une minute ni des centimes. */
const UNIT_NEXT = "\\s*(?:g|gr|grammes?|kg|kilos?|cl|ml|dl|l|litres?|kcals?|cals?|calories?|\\d)\\b";
const MONTHS = "janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre";
/** Mots qui peuvent se glisser entre une négation et l'aliment : « pas mangé de pizza », « ni la glace ». */
const BETWEEN = "(?:mange|mangee|manger|pris|prise|prendre|bu|boire|touche|eu|repris|reprise|voulu|meme|encore|cette fois|ce soir|ce midi|aujourd hui|de|d|du|des|la|le|les|l|un|une|au|aux|a)";
/** L'aliment qui suit n'a pas été mangé : « pas de », « sans », « ni », « envie de », « failli ». */
const NOT_EATEN = new RegExp(`(?:^|\\s)(?:(?:pas|jamais|ni|sans|aucune?)(?:\\s+${BETWEEN})*|(?:envie|envies|failli|reve|revais)(?:\\s+(?:manger|prendre|commander|reprendre|de|d|du|un|une|la|le|les))*)\\s*$`);
/** Au-delà, une masse n'est pas un repas : « 65 kg » est le poids de quelqu'un. */
const MASS_MAX = 5000;
/** Un nombre seul (« pâtes 500 ») se lit en grammes de 20 à 1 500 ; en dessous, c'est un compte (« 2 riz », « 12 makis »). */
const GRAMS_MIN = 20, GRAMS_MAX = 1500;

/**
 * Les nombres qui ne sont pas des quantités, retirés avant la lecture : l'heure (« à 20h », « 12 h 30 », « 20:15 »), une
 * durée, un prix (« 12 euros », « 8,50 € »), le poids de la personne (« je pèse 65 kg »), une date, un nombre de
 * convives (« raclette pour 4 »), les nutriments de l'étiquette (« 40 g de glucides »).
 * @param {string} s texte en minuscules, sans accents, ponctuation encore là
 */
function dropNotQty(s) {
  return s
    .replace(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(?:€|euros?\\b|eur\\b|balles\\b)(?:\\s*\\d{2}\\b(?!${UNIT_NEXT}))?`, "g"), " ")
    .replace(/€\s*\d+(?:[.,]\d+)?/g, " ")
    .replace(/\b(?:midi|minuit|\d{1,2}\s*(?:h|heures?))\s+et\s+demie?\b/g, " ")
    .replace(new RegExp(`\\b\\d{1,2}\\s*(?:h|heures?)\\s*(?:[0-5]\\d(?!\\d)(?!${UNIT_NEXT}))?(?=$|[^a-z0-9])`, "g"), " ")
    .replace(/\b(?:[01]?\d|2[0-3])\s*:\s*[0-5]\d\b/g, " ")
    .replace(/\b\d+\s*(?:min|mn|mins|minutes?|secondes?|sec)\b/g, " ")
    .replace(new RegExp(`\\b(?:le\\s+)?\\d{1,2}(?:er)?\\s+(?:${MONTHS})(?:\\s+20\\d{2})?\\b`, "g"), " ")
    .replace(/\b(?:3[01]|[12]?\d)\s*\/\s*(?:1[0-2]|0?\d)\s*\/\s*(?:20)?\d{2}\b/g, " ")
    .replace(/\b(?:je\s+(?:pese|pesais)|(?:ma\s+)?(?:pesee|balance)|mon\s+poids)\s*(?:est\s+(?:de\s+)?|affiche\s+|:\s*|de\s+)?\d+(?:[.,]\d+)?\s*(?:kg|kgs|kilos?)?\b/g, " ")
    .replace(/\b(?:je\s+(?:fais|faisais)|j\s*['’]?\s*etais\s+a|(?:pour|avec)\s+mes)\s*\d+(?:[.,]\d+)?\s*(?:kg|kgs|kilos?)\b/g, " ")
    .replace(new RegExp(`\\bpour\\s+(?:[1-9]|1\\d|20|deux|trois|quatre|cinq|six|sept|huit|dix)\\s*(?:personnes?|pers|convives?)?\\b(?!${UNIT_NEXT})`, "g"), " ")
    .replace(/\b(?:on\s+etait|nous\s+etions|a)\s+(?:\d+|deux|trois|quatre|cinq|six)\s*(?:personnes?)?\s*(?=$|[,;.!?)])/g, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|gr|grammes?)\s+(?:de\s+|d\s*['’]\s*)?(?:glucides?|lipides?|fibres?|matieres?\s+grasses?)\b/g, " ")
    // « au lieu de frites » : pas de frites (et pas de lieu, le poisson) ; « à part une pomme » n'est pas « une part ».
    .replace(/\b(?:au\s+lieu|a\s+la\s+place)\s+(?=(?:de|d|du|des)\b)/g, " pas ")
    .replace(/\ba\s+part\s+(?=(?:un|une|du|de|des|la|le|les|\d+)\b)/g, " ");
}

/** Le nombre écrit en lettres ; « une dizaine » : dix, pas une. */
const NUMBER_WORD = new RegExp(`\\b(?:une?\\s+(?=(?:dizaine|douzaine|quinzaine|vingtaine|trentaine)\\b))?(${NUMW})\\b`);
/**
 * Quantité lue dans un bout de texte : { g, n, mass } (mesure explicite) ou { n, unitKey } ; null si rien.
 * @param {string} raw
 * @returns {{g?:number, n?:number|null, mass?:string, unitKey?:string}|null}
 */
function qtyOf(raw) {
  // « un litre », « deux kilos » : le nombre écrit en lettres devant une mesure
  const q = raw.replace(/\b(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+(?=(?:kg|kilos?|g|gr|grammes?|ml|cl|dl|l|litres?)\b)/g, w => `${WORDN[w.trim()]} `);
  const mq = q.match(/(\d+(?:\.\d+)?)\s*(kg|kilos?|g|gr|grammes?|ml|cl|dl|l|litres?)\b/);
  if (mq) {
    const n = parseFloat(mq[1]), u = mq[2];
    const mass = /^(kg|kilo)/.test(u) ? "kg" : /^(l|litre|litres)$/.test(u) ? "l" : u === "cl" || u === "dl" || u === "ml" ? u : "g";
    const factor = { kg: 1000, l: 1000, cl: 10, dl: 100, ml: 1, g: 1 }[mass];
    // « riz 65 kg » : le poids de quelqu'un, ou une faute de frappe ; la portion usuelle est comptée.
    return n * factor > MASS_MAX ? null : { g: n * factor, n, mass };
  }
  let n = null;
  const mn = q.match(/(\d+(?:\.\d+)?)/);
  if (mn) n = parseFloat(mn[1]);
  else {
    const mw = q.match(NUMBER_WORD);
    if (mw) n = WORDN[mw[1]];
  }
  if (/\b(demie?|moitie)\b/.test(q)) n = n && n > 1 ? n + 0.5 : 0.5;
  else if (/\bquarts?\b/.test(q)) n = (n || 1) * 0.25;
  const u = UNITS.find(x => x.re.test(q));
  if (n == null && !u) return null;
  return { n, unitKey: u?.key };
}

/**
 * Énergies écrites dans un morceau : `kcal` (total, ou pour 100 g : `per100`, ou par pièce : `each`), et le morceau sans
 * elles. Les kilojoules de l'étiquette sont convertis seulement s'il n'y a pas de kcal à côté ; « 20 g de protéines » à
 * côté d'une énergie vient aussi de l'étiquette (`protein`), ce n'est pas de la whey.
 * @param {string} ch @returns {{ kcal:number, per100:boolean, each:boolean, rest:string, protein?:number }}
 */
function energyOf(ch) {
  let kcal = 0, kj = 0, per100 = false, each = false;
  /** @type {number|undefined} */
  let protein;
  const rest = ch.replace(ENERGY, (m, n, u, at) => {
    const v = Number(String(n).replace(/\s/g, ""));
    if (/^k(?:j|ilojoule)/.test(u)) { kj += v; return " "; }
    kcal += v;
    if (/100\s*(?:g|gr|grammes?|ml)$/.test(m)) per100 = true;
    // « 2 yaourts à 90 kcal » : chacun.
    if (/\b(?:a|de)\s*$/.test(ch.slice(0, at)) || /^\s*(?:chacune?|chaque|piece|l unite|par piece)\b/.test(ch.slice(at + m.length))) each = true;
    return " ";
  });
  const total = kcal || Math.round(kj / 4.184);
  const out = total > 0 ? rest.replace(/(\d+(?:\.\d+)?)\s*(?:g|gr|grammes?)\s+(?:de\s+)?proteines?\b/, (m, n) => { protein = Number(n); return " "; }) : rest;
  return { kcal: total, per100, each, rest: out.replace(/\s+/g, " ").trim(), protein };
}

/** Porte des aliments à une énergie donnée ; quantités, protéines, glucides et lipides suivent, sauf des protéines lues sur l'étiquette
 * (`read`). @param {MealItem[]} items @param {number} kcal @param {boolean} [read] */
function toEnergy(items, kcal, read = false) {
  const sum = items.reduce((t, i) => t + i.kcal, 0);
  if (!(sum > 0)) { if (items.length) items[0].kcal = Math.round(kcal); return; }
  const f = kcal / sum;
  for (const i of items) { i.kcal = Math.round(i.kcal * f); i.g = Math.round(i.g * f); i.carbs = tenth(i.carbs * f); i.fat = tenth(i.fat * f); if (!read) i.protein = tenth(i.protein * f); }
}

/** Au dixième. @param {number} v */
const tenth = v => Math.round(v * 10) / 10;

/** Des identifiants séparés par des espaces. @param {string} s */
const ids = s => new Set(s.split(" "));
const MEAT = "poulet poulet-roti dinde blanc-dinde steak-hache-5 steak-hache boeuf porc jambon jambon-cru lardons saucisse saucisson saumon saumon-fume thon sardines poisson-blanc poisson-gras crevettes oeuf tofu boulettes canard agneau veau surimi",
  CHEESE = "fromage fromage-pate-molle chevre fromage-frais mozzarella feta", GREENS = "legumes salade tomate mais olives", DRESSING = "mayonnaise ketchup vinaigrette creme sauce-creme sauce-tomate beurre huile pesto",
  FRUITS = "banane pomme orange clementine kiwi fruits-rouges raisin fruit abricot dattes fruits-secs citron", SWEET = "chocolat-noir chocolat-lait pate-tartiner cookie brownie miel sucre confiture oleagineux beurre-cacahuete", SAVOURY = `${MEAT} ${CHEESE} ${GREENS} ${DRESSING}`;
/**
 * Un plat déjà garni : ce qui le suit sans virgule ni « et » en fait partie, sa portion le compte déjà (« sandwich thon crudités », « soupe de
 * légumes », « gâteau au chocolat »). Des frites, une boisson, un dessert restent à part. @type {Record<string, Set<string>>}
 */
const INSIDE = {
  sandwich: ids(SAVOURY), burger: ids(SAVOURY), kebab: ids(SAVOURY), tacos: ids(SAVOURY), pizza: ids(SAVOURY), quiche: ids(SAVOURY), "galette-complete": ids(SAVOURY),
  "salade-composee": ids(`${SAVOURY} avocat oleagineux pois-chiches lentilles riz pates quinoa pomme-de-terre haricots-rouges`), poke: ids(`${SAVOURY} avocat riz edamame haricots-rouges fruit`),
  lasagnes: ids(SAVOURY), hachis: ids(`${SAVOURY} pomme-de-terre patate-douce puree`), gratin: ids(`${CHEESE} ${GREENS} creme sauce-creme pomme-de-terre patate-douce lentilles`), tartiflette: ids(SAVOURY), raclette: ids(`${SAVOURY} pomme-de-terre`),
  couscous: ids(`${MEAT} ${GREENS} pois-chiches semoule fruits-secs oleagineux citron`), chili: ids(`${MEAT} ${GREENS} haricots-rouges`), "plat-cuisine": ids(`${SAVOURY} lentilles pois-chiches pomme-de-terre haricots-rouges`),
  "riz-cantonais": ids(`${MEAT} ${GREENS} riz pates oleagineux`), sushi: ids(`${MEAT} ${CHEESE} avocat riz`), bobun: ids(`${MEAT} ${GREENS} nem`), ramen: ids(`${MEAT} ${GREENS} pates`), nem: ids(`${MEAT} ${GREENS} pates`), gyoza: ids(`${MEAT} ${GREENS}`), "rouleau-printemps": ids(`${MEAT} ${GREENS}`),
  nuggets: ids(MEAT), boulettes: ids(MEAT), saucisse: ids(MEAT), "cordon-bleu": ids(`${MEAT} ${CHEESE}`), tartare: ids(MEAT), terrine: ids(MEAT), falafel: ids("pois-chiches"), "steak-vegetal": ids(`${GREENS} lentilles pois-chiches tofu`),
  soupe: ids(`${MEAT} ${GREENS} lentilles pois-chiches haricots-rouges pomme-de-terre patate-douce pates creme`), puree: ids("legumes pomme-de-terre patate-douce pois-chiches beurre"), naan: ids(CHEESE),
  smoothie: ids(`${FRUITS} legumes lait lait-vegetal lait-soja yaourt skyr avoine`), jus: ids(`${FRUITS} legumes`), soda: ids(FRUITS), compote: ids(FRUITS), confiture: ids(FRUITS), "yaourt-fruits": ids(FRUITS),
  glace: ids(`${FRUITS} ${SWEET} cafe`), gateau: ids(`${FRUITS} ${SWEET} beurre yaourt fromage-blanc legumes`), tarte: ids(`${FRUITS} ${SWEET} creme`), eclair: ids(`${SWEET} cafe creme`), mousse: ids(`${FRUITS} ${SWEET}`), brownie: ids(`${FRUITS} ${SWEET} beurre`), cookie: ids(`${FRUITS} ${SWEET} beurre`), "barre-cereales": ids(`${FRUITS} ${SWEET}`),
  "barre-proteinee": ids(`${SWEET} fruits-rouges`), whey: ids("chocolat-noir chocolat-lait cookie fruits-rouges"), cereales: ids(`fruits-secs fruit ${SWEET}`), croissant: ids("beurre oleagineux chocolat-noir"), brioche: ids("beurre chocolat-noir sucre"), "pain-chocolat": ids("beurre"),
};
/** Dans ces plats-là, « avec » présente aussi une garniture : « un sandwich avec du thon et des crudités ». */
const WITH = ids("sandwich burger kebab tacos pizza salade-composee poke raclette couscous bobun ramen smoothie");
/** Ce qui relie un plat à sa garniture, sans l'en séparer : « à la », « aux », « façon », « goût ». */
const JOIN = /^\s*(?:(?:de|d|du|des|au|aux|a|la|l|le|les|facon|sauce|gout|saveur|parfum|maison|roti|rotie|grille|grillee|frais|petite?s?)\s*)*$/;
/** Une tartine de chaque pain, en grammes : ce qu'on met dessus se compte par tartine. @type {Record<string, number>} */
const SLICE = { pain: 30, "pain-complet": 35, "pain-de-mie": 25, baguette: 40, brioche: 35, biscotte: 18, "galette-riz": 18, naan: 50, crepe: 60, gaufre: 80 };
/** Sur une tartine, en grammes. @type {Record<string, number>} */
const SPREAD = { beurre: 10, confiture: 15, miel: 15, "pate-tartiner": 20, "beurre-cacahuete": 15, "fromage-frais": 20, "fromage-pate-molle": 25, chevre: 25, fromage: 20, mozzarella: 30, avocat: 40, houmous: 25, jambon: 40, "jambon-cru": 15, "blanc-dinde": 30, "saumon-fume": 25, saucisson: 16, terrine: 25, oeuf: 55, thon: 40, sardines: 40, tomate: 40, sucre: 5, creme: 20, olives: 15, "chocolat-noir": 10 };
/** Le lait qui va dans quelque chose : un nuage dans le thé, 20 cl sur les céréales. @type {Record<string, number>} */
const MILK_IN = { the: 30, cafe: 50, cereales: 200, avoine: 200 };
/** « Une petite assiette », « un gros bol », « un peu de » : la portion suit le mot. @param {string} s */
function sizeOf(s) {
  const t = s.replace(/\bpetits?\s+(?:dej\w*|four|creux)\b|\bgrande?s?\s+(?:mere|pere)\b/g, " ");
  return (/\bun\s+(?:tout\s+)?petit\s+peu\b/.test(t) ? 0.35 : /\bun\s+peu\b/.test(t) ? 0.5 : /\b(?:petite?s?|mini)\b/.test(t) ? 0.7 : /\benormes?\b/.test(t) ? 1.6 : /\b(?:grande?s?|gros(?:se)?s?|maxi|copieu(?:x|se)|beaucoup)\b/.test(t) ? 1.3 : 1);
}

/** Deux énergies sont-elles proches ? (écart en proportion, 0 : égales) @param {number} a @param {number} b */
const far = (a, b) => (a > 0 && b > 0 ? Math.abs(Math.log(a / b)) : 99);

/**
 * Analyse locale d'un repas écrit ou dicté. Renvoie null si aucun aliment n'est reconnu (ni aucune énergie écrite).
 * Gère « 2 œufs », « 150 g de riz », « 1,5 banane », « un yaourt grec », « une part de pizza », « 1/2 avocat »,
 * pluriels et accents ; sans quantité, la portion usuelle est comptée.
 * Un nombre n'est une quantité que s'il en a l'air (VE-11) : « pizza 900 kcal » donne l'énergie du repas ; une heure, un
 * prix, un poids de personne ne comptent pas ; « pâtes 500 », des grammes. « Pas de pizza » ne note pas de pizza.
 * @param {unknown} text
 * @returns {ParsedMeal|null}
 */
export function parseMeal(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  // « Pâté » et « maïs » : sans leur accent, ce serait des pâtes et une conjonction.
  let t = dropNotQty(norm(text.slice(0, 1000).replace(/p[âa]tés?(?![a-zà-ÿ])/gi, " terrine ").replace(/(épis? de |grains? de )?maïs/gi, (m, a) => (/^ép/i.test(a || "") ? "epi de mais" : " grains de mais "))))
    .replace(/½/g, " 0.5 ").replace(/¼/g, " 0.25 ").replace(/¾/g, " 0.75 ")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\b(\d+)\s*\/\s*(\d+)\b/g, (m, x, y) => (Number(y) && Number(x) < Number(y) && Number(y) <= 10 ? String(Number(x) / Number(y)) : " "))
    .replace(/(\d+(?:\.\d+)?)\s*%/g, "$1 %")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/\bx\s*(?=\d)/g, " ")
    .replace(/[’'`]/g, " ")
    .replace(/[^a-z0-9.%\s,;+]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // « un demi-litre », « une demi-livre » : une quantité, pas une demi-portion
  t = t.replace(/\b(?:(?:un|une)\s+)?demi\s+(litre|kilo)s?\b/g, "0.5 $1");
  // « omelette de 3 œufs » : les œufs, une seule fois
  t = t.replace(/\bomelettes?\s+(?:de\s+|a\s+|aux?\s+|avec\s+)?(\d+(?:\.\d+)?|deux|trois|quatre|cinq|six)\s+(oeufs?)\b/g, "$1 $2");
  // « tacos 2 viandes » : un tacos ; « poulet au curry » : une sauce, pas un plat de plus ; « un filet d'huile » : de l'huile, pas une cuillère
  t = t.replace(/\b(?:\d+|une|deux|trois)\s+viandes?\b/g, " ").replace(/\b(poulet|dinde|boeuf|porc|agneau|canard|veau|crevettes?|poisson|cabillaud|saumon|tofu|legumes|lentilles|pois chiches|oeufs?)\s+(?:au\s+|a la\s+|sauce\s+)?curry\b/g, "$1 sauce curry").replace(/\b(?:tikka|korma|butter chicken)(?:\s+mass?ala)?\b/g, "sauce tikka").replace(/\b(?:burger king|mac ?do(?:nald s?|nalds?)?|kfc|five guys|starbucks|subway)\b/g, " ").replace(/\bfilets? d (?=huile)/g, " ")
    .replace(/\byaourts? (?:a la|aux|au|a l|gout|saveur) (?:fruits rouges|fruits|vanille|fraises?|framboises?|myrtilles?|cerises?|peches?|abricots?|mangues?|poires?|pommes?|bananes?|citrons?|coco|noix de coco)\b/g, m => (/^yaourts/.test(m) ? "yaourts aux fruits" : "yaourt aux fruits"));
  // « je ne mange plus de pain » : une négation, pas une addition
  t = t.replace(/\b(ne|n) ((?:\w+ ){1,3})plus (?=(?:de|d|du) )/g, "$1 $2pas ");
  const noPct = (/** @type {string} */ s) => s.replace(/\d+(?:\.\d+)?\s%|%/g, m => " ".repeat(m.length));
  /** Les morceaux, chacun avec ce qui le sépare du précédent. @type {{ s:string, sep:string }[]} */
  const chunks = [];
  t.split(/(,|;|\+|\bet\b|\bavec\b|\bpuis\b|\bplus\b)/).forEach((x, i, all) => { if (!(i % 2) && x.trim().length > 1) chunks.push({ s: x.trim(), sep: (all[i - 1] || "").trim() }); });
  /** Le plat garni encore ouvert, et si sa garniture vient d'un « avec ». */
  let inside = /** @type {Set<string>|null} */ (null), host = "", withIt = false;
  /** Combien de tartines attendent ce qu'on met dessus, et le dernier aliment noté. */
  let slices = 0, prev = "";
  /** @type {MealItem[]} */
  const items = [];
  /** @type {string[]} */
  const unknown = [];
  /** Énergie écrite de chaque morceau, avec ses aliments. @type {{ kcal:number, items:MealItem[], protein?:number }[]} */
  const given = [];
  /** Énergie écrite seule (« pizza maison, 900 kcal ») : celle du repas entier. */
  let whole = 0;
  let defaults = 0, denied = false;
  for (const { s: chunk, sep } of chunks) {
    const en = energyOf(chunk);
    const ch = en.rest;
    /** @type {MealItem[]} */
    const mine = [];
    let rest = ch;
    /** @type {{f:Food, a:string, at:number, end:number, plural:boolean}[]} */
    const hits = [];
    for (const x of FOOD_IDX) {
      const m = rest.match(x.re);
      if (!m || m.index == null) continue;
      const at = m.index + m[1].length, len = m[0].length - m[1].length;
      // pluriel si un mot du texte prend un s ou un x absent de l'alias (« boulettes de viande », « pommes de terre »)
      const aw = x.a.split(" ");
      const plural = rest.slice(at, at + len).split(/\s+/).some((w, k) => /[sx]$/.test(w) && !/[sx]$/.test(aw[k] ?? ""));
      hits.push({ f: x.f, a: x.a, at, end: at + len, plural });
      rest = rest.slice(0, at) + " ".repeat(len) + rest.slice(at + len);
    }
    if (!hits.length) {
      denied = false;
      const left = noPct(ch).replace(STOPW, " ").replace(/[\d.]+/g, " ").replace(/\s+/g, " ").trim();
      if (en.kcal > 0 && left.length > 2) {
        // « bobun 650 kcal » : aliment inconnu, énergie connue
        const it = { name: cap(left), qty: 1, unit: "portion", kcal: Math.round(en.kcal), protein: 0, carbs: 0, fat: 0, g: 0, text: left, foodId: "" };
        items.push(it);
        given.push({ kcal: it.kcal, items: [it] });
      } else if (en.kcal > 0) whole += en.kcal;
      else if (left.length > 1) unknown.push(left);
      continue;
    }
    hits.sort((p, q) => p.at - q.at);
    // « 2 shakers de whey », « 2 tartines de pain complet » : le premier mot est un contenant, on ne compte que l'aliment
    // « 1 tartine de beurre » : une tartine, et du beurre dessus. « Salade de tomates » : des tomates. « Granola protéiné » : du granola.
    for (let i = hits.length - 2; i >= 0; i--) {
      const h = hits[i], after = hits[i + 1], link = ch.slice(h.end, after.at), bread = /^(?:tartine|toast)$/.test(h.a) && !/^(?:pain|baguette|brioche|biscotte)/.test(after.f.id);
      const container = h.f.id === after.f.id || UNITS.some(u => u.re.test(h.a));
      if (container && !bread && /^\s*(?:de|d)?\s*$/.test(link)) hits.splice(i, 1);
      else if (h.a === "salade" && !INSIDE[after.f.id] && /^\s*(?:de|d|du|des)\s*$/.test(link)) hits.splice(i, 1);
      else if (after.a === "proteine" && /^\s*$/.test(link)) hits.splice(i + 1, 1);
    }
    // « Pas de pizza », « burger sans frites », « ni pain ni dessert » : pas mangé, donc pas noté. « Pas de pizza et de
    // frites » : la négation continue.
    const before = (/** @type {number} */ i) => ch.slice(i ? hits[i - 1].end : 0, hits[i].at);
    const no = hits.map((h, i) => NOT_EATEN.test(before(i)) || (i === 0 && denied && /^(?:de|d|ni)\s*$/.test(before(0))));
    denied = no[no.length - 1];
    const cq = noPct(ch);
    const segs = hits.map((h, i) => cq.slice(i ? hits[i - 1].end : 0, h.at)).concat(cq.slice(hits[hits.length - 1].end));
    const used = new Set();
    let count = 1;
    hits.forEach((h, i) => {
      const f = h.f;
      /** @type {ReturnType<typeof qtyOf>} */
      let q = null;
      for (const j of [i, i + 1]) {
        // « kebab, 30 cl de coca » : une quantité suivie de « de » va avec l'aliment d'après.
        if (used.has(j) || (j > i && j < hits.length && /(?:^|\s)(?:de|d|du)\s*$/.test(segs[j]) && qtyOf(segs[j]))) continue;
        q = qtyOf(segs[j]);
        if (q) { used.add(j); break; }
      }
      if (no[i]) { inside = null; return; }
      // Une quantité à elle ? « un », « une » n'en est pas une.
      const own = !!q && (q.g != null || (!!q.unitKey && q.unitKey !== "portion") || (q.n != null && q.n !== 1));
      const joins = i ? JOIN.test(ch.slice(hits[i - 1].end, h.at)) : sep === "avec" ? WITH.has(host) : withIt && /^(?:et|,|\+)$/.test(sep);
      if (inside && !own && joins && inside.has(f.id)) { if (!i) withIt = true; return; }
      inside = INSIDE[f.id] || null; host = f.id; withIt = false;
      // « 1 pizza 900 g », « 2 steaks 150 g » : la masse écrite après fait foi, pour chacun ou pour le tout (au plus proche).
      if (q && q.g == null && !q.unitKey && i === hits.length - 1 && !used.has(i + 1)) {
        const m = qtyOf(segs[i + 1]);
        if (m && m.g) {
          used.add(i + 1);
          const n = q.n || 1, usual = n * (f.unit ? f.unit.g : f.portion);
          const g = n > 1 && far(n * m.g, usual) < far(m.g, usual) ? n * m.g : m.g;
          q = { g, n: m.mass === "kg" || m.mass === "l" ? g / 1000 : g, mass: m.mass === "kg" || m.mass === "l" ? m.mass : f.liquid ? "ml" : "g" };
        }
      }
      // Un nombre seul trop grand pour un compte : des grammes (« pâtes 500 », « pizza 900 »), ou rien de lisible (« riz
      // 9000 »). Au pluriel, c'est un compte : « 12 bières », et « 100 pizzas » fait poser la question (`mealAsk`).
      if (q && q.g == null && !q.unitKey && q.n != null) {
        const each = f.p && f.p[h.a] ? f.p[h.a][0] : f.unit ? f.unit.g : 0, many = each ? !h.plural && q.n > GRAMS_MIN && each * q.n > GRAMS_MAX : q.n > 4;
        if (many) q = q.n >= GRAMS_MIN && q.n <= GRAMS_MAX ? { g: q.n, n: q.n, mass: f.liquid ? "ml" : "g" } : null;
      }
      let g = 0, qty = 1, unit = "";
      // La pièce : celle du mot (« une madeleine »), sinon celle de l'aliment.
      const said = f.p && f.p[h.a], piece = said ? { g: said[0], one: said[1], many: said[2] || `${said[1]}s` } : f.unit;
      const onBread = slices > 0 && !own && SPREAD[f.id] ? Math.round(Math.max(SPREAD[f.id] * slices, /^(?:fromage|chevre)/.test(f.id) ? f.portion : 0)) : 0, milk = /^lait/.test(f.id) && !own ? MILK_IN[prev] || 0 : 0;
      if (onBread || milk) { g = onBread || milk; unit = "portion"; }
      else if (q && q.g != null) {
        g = q.g; qty = Math.round((q.n ?? q.g) * 100) / 100; unit = q.mass || (f.liquid ? "ml" : "g");
      } else if (q && q.unitKey && q.unitKey !== "portion") {
        const u = /** @type {typeof UNITS[number]} */ (UNITS.find(x => x.key === q.unitKey));
        qty = q.n ?? 1;
        const per = f.w?.[u.key] ?? (u.as ? f.w?.[u.as] : undefined) ?? (f.unit && (u.key === "part" || u.key === "morceau") ? f.unit.g * 0.25 : u.g);
        g = per * qty;
        unit = qty >= 2 ? u.many : u.one;
        count = qty;
      } else if (q && q.n != null) {
        qty = q.n;
        if (piece) { g = piece.g * qty; unit = qty >= 2 ? piece.many : piece.one; }
        else { g = f.portion * qty; unit = qty >= 2 ? "portions" : "portion"; }
        count = qty;
      } else {
        if (!en.kcal) defaults++;
        // sans nombre : une pièce ; au pluriel (« des sushis »), la portion usuelle, deux pièces au moins
        // (« amandes » : une poignée, pas une ; « de l'avocat », « melon » : une portion, pas l'avocat ni le melon entier)
        if (piece && (h.plural || (piece.g >= f.portion * 0.35 && piece.g <= f.portion * 1.5)) && piece.g >= 10 && piece.g <= f.portion * 2) { qty = h.plural ? Math.max(2, Math.round(f.portion / piece.g)) : 1; g = piece.g * qty; unit = qty >= 2 ? piece.many : piece.one; }
        else { qty = 1; g = f.portion; unit = "portion"; }
      }
      if (!q || q.g == null) g *= sizeOf(segs[i]);
      g = Math.round(g);
      if (!(g > 0) && f.kcal > 0) return;
      const kcal = Math.round((f.kcal * g) / 100);
      const [protein, carbs, fat] = [f.protein, f.carbs, f.fat].map(v => tenth((v * g) / 100));
      const low = f.proper ? f.name : lowerFirst(f.name);
      let txt;
      if (q && q.g != null) txt = `${fmtQty(qty)} ${unit} ${de(low)}`;
      else if (unit === "portion" || unit === "portions") txt = qty === 1 ? low : `${fmtQty(qty)} ${qty >= 2 ? "portions" : "portion"} ${de(low)}`;
      else if (piece && (unit === piece.one || unit === piece.many)) txt = `${fmtQty(qty)} ${unit}`;
      else txt = `${fmtQty(qty)} ${unit} ${de(low)}`;
      mine.push({ name: f.name, qty, unit, kcal, protein, carbs, fat, g, text: txt, foodId: f.id });
      if (SLICE[f.id]) slices = Math.min(4, Math.max(0.5, Math.round((g / SLICE[f.id]) * 2) / 2)); else if (!onBread) slices = 0;
      prev = f.id;
    });
    if (mine.length && en.kcal > 0) {
      const k = en.per100 ? (en.kcal * mine.reduce((s, i) => s + i.g, 0)) / 100 : en.kcal * (en.each && count > 1 ? count : 1);
      if (en.protein !== undefined) mine.forEach((it, i) => { it.protein = i ? 0 : /** @type {number} */ (en.protein); });
      given.push({ kcal: k, items: mine, protein: en.protein });
    }
    items.push(...mine);
    const left = rest
      .replace(/(\d+(?:\.\d+)?)\s*(kg|kilos?|g|gr|grammes?|ml|cl|dl|l|litres?)\b/g, " ")
      .replace(/\b(kg|kilos?|grammes?|litres?|ml|cl|dl)\b/g, " ")
      .replace(/%/g, " ");
    let l2 = left;
    for (const u of UNITS) l2 = l2.replace(new RegExp(u.re.source, "g"), " ");
    l2 = l2.replace(STOPW, " ").replace(new RegExp(`\\b(?:${NUMW})\\b`, "g"), " ").replace(/[\d.]+/g, " ").replace(/\s+/g, " ").trim();
    if (l2.length > 3 && (mine.length || !denied)) unknown.push(l2);
  }
  // L'énergie écrite fait foi : celle d'un aliment, ou celle du repas entier. « Pizza et coca 900 kcal » : le repas, parce
  // que 900 kcal en est bien plus proche que d'un verre de soda.
  const est = (/** @type {MealItem[]} */ l) => l.reduce((s, i) => s + i.kcal, 0);
  if (!whole && given.length === 1 && items.length > given[0].items.length && far(given[0].kcal, est(items)) < far(given[0].kcal, est(given[0].items))) whole = given[0].kcal;
  else for (const x of given) toEnergy(x.items, x.kcal, x.protein !== undefined);
  if (whole > 0) {
    if (items.length) { if (whole >= given.reduce((s, x) => s + x.kcal, 0) || given.length === 1) toEnergy(items, whole); }
    else items.push({ name: "Repas", qty: 1, unit: "repas", kcal: Math.round(whole), protein: 0, carbs: 0, fat: 0, g: 0, text: `${Math.round(whole)} kcal`, foodId: "" });
  }
  if (!items.length) return null;
  const kcal = items.reduce((s, i) => s + i.kcal, 0);
  const [protein, carbs, fat] = /** @type {const} */ (["protein", "carbs", "fat"]).map(k => Math.round(items.reduce((s, i) => s + i[k], 0)));
  /** @type {ParsedMeal["confidence"]} */
  let confidence = "haute";
  if (unknown.length >= items.length) confidence = "basse";
  else if (unknown.length || defaults) confidence = "moyenne";
  const label = cap(items.map(i => i.text).join(", ")).slice(0, 160);
  return { label, kcal, protein, carbs, fat, items, confidence, unknown };
}

/** @param {string} s */
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Familles d'aliments, par ids : le dessin de l'assiette, ce qui bouge dans une portion, les végétaux de la semaine. @type {[FoodGroup, string][]} */
const FAMILIES = [
  ["proteine", "poulet poulet-roti poulet-cru dinde blanc-dinde steak-hache-5 steak-hache boeuf porc jambon jambon-cru lardons saucisse saucisson saumon saumon-fume thon sardines poisson-blanc poisson-pane crevettes oeuf omelette blanc-oeuf tofu steak-vegetal nuggets whey proteine-vegetale barre-proteinee boulettes canard agneau veau cordon-bleu tartare terrine poisson-gras surimi"],
  ["laitage", "fromage-blanc-0 fromage-blanc skyr yaourt yaourt-grec yaourt-fruits cottage lait lait-ecreme lait-vegetal lait-soja fromage fromage-pate-molle chevre fromage-frais mozzarella feta"],
  ["feculent", "riz riz-cru pates pates-crues quinoa semoule taboule boulgour patate-douce pomme-de-terre puree frites pain pain-complet pain-de-mie baguette biscotte galette-riz avoine porridge cereales crepe naan pommes-sautees mais"],
  ["legumineuse", "lentilles pois-chiches haricots-rouges houmous falafel"],
  ["fruit", "banane pomme orange clementine kiwi fruits-rouges raisin fruit abricot compote dattes fruits-secs citron"],
  ["legume", "legumes salade tomate soupe sauce-tomate"],
  ["gras", "beurre creme avocat oleagineux beurre-cacahuete huile vinaigrette mayonnaise olives pesto carbonara sauce-creme"],
  ["sucre", "croissant pain-chocolat brioche chocolat-noir chocolat-lait pate-tartiner gateau brownie cookie glace bonbons miel confiture sucre gaufre eclair tarte mousse riz-au-lait barre-cereales"],
  ["boisson", "eau cafe cafe-lait the chocolat-chaud jus smoothie soda soda-zero boisson-energisante biere vin cocktail alcool-fort"],
];
/** @type {Map<string, FoodGroup>} */
const GROUP = new Map(FAMILIES.flatMap(([g, ids]) => ids.split(" ").map(id => /** @type {[string, FoodGroup]} */ ([id, g]))));
/** Famille d'un aliment de la table (« autre » : un plat, un aliment inconnu). @param {string|undefined} id @returns {FoodGroup} */
export const groupOf = id => GROUP.get(id || "") || "autre";

/**
 * Aliment par id.
 * @param {unknown} id
 * @returns {Food|undefined}
 */
export function getFood(id) {
  return typeof id === "string" ? FOODS.find(f => f.id === id) : undefined;
}
