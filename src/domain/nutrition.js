// @ts-check
/**
 * Nutrition : métabolisme de base, cibles du jour, aliments courants et analyse locale d'un repas
 * écrit ou dicté (« 2 œufs et 150 g de riz »). Tout est pur et hors ligne.
 * Analyseur adapté d'une app de suivi antérieure.
 */

/** @typedef {import("../lib/types.js").GoalType} GoalType */
/** @typedef {'F'|'M'|'X'} Sex */
/** @typedef {'faible'|'moyenne'|'haute'} Activity */

/**
 * Aliment : valeurs pour 100 g (ou 100 ml pour un liquide).
 * portion : quantité usuelle en g quand rien n'est précisé.
 * unit : pièce comptable (« 2 œufs ») avec son poids et ses noms.
 * w : poids propres à cet aliment pour un contenant (« une part », « un verre »…).
 * @typedef {{ id:string, name:string, kcal:number, protein:number, carbs:number, fat:number, aliases:string[],
 *   portion:number, unit?:{g:number, one:string, many:string}, w?:Record<string, number>, liquid?:boolean }} Food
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
 * @param {{ unit?:[number, string, string?], w?:Record<string, number>, liquid?:boolean }} [o]
 * @returns {Food}
 */
function F(id, name, kcal, protein, carbs, fat, aliases, portion, o = {}) {
  /** @type {Food} */
  const f = { id, name, kcal, protein, carbs, fat, aliases, portion };
  if (o.unit) f.unit = { g: o.unit[0], one: o.unit[1], many: o.unit[2] || `${o.unit[1]}s` };
  if (o.w) f.w = o.w;
  if (o.liquid) f.liquid = true;
  return f;
}

/** @type {Food[]} */
export const FOODS = [
  // Viandes, poissons, œufs
  F("poulet", "Poulet", 165, 31, 0, 3.6, ["poulet", "blanc de poulet", "filet de poulet", "escalope de poulet", "aiguillette de poulet", "aiguillette", "poulet grille", "poulet cuit"], 150),
  F("poulet-roti", "Poulet rôti", 215, 27, 0, 12, ["poulet roti", "cuisse de poulet", "pilon de poulet", "pilon", "aile de poulet"], 150),
  F("poulet-cru", "Poulet (cru)", 115, 23.5, 0, 2, ["poulet cru"], 180),
  F("dinde", "Dinde", 135, 29, 0, 2, ["dinde", "escalope de dinde", "filet de dinde"], 150),
  F("blanc-dinde", "Blanc de dinde (tranches)", 105, 21, 1, 2, ["blanc de dinde", "jambon de dinde", "jambon de poulet"], 60, { w: { tranche: 30 } }),
  F("steak-hache-5", "Steak haché 5 %", 125, 21, 0, 5, ["steak hache 5", "boeuf hache 5", "steak hache a 5"], 100, { unit: [100, "steak haché", "steaks hachés"] }),
  F("steak-hache", "Steak haché", 215, 18, 0, 15, ["steak hache", "boeuf hache", "viande hachee", "steak hache 15"], 100, { unit: [100, "steak haché", "steaks hachés"] }),
  F("boeuf", "Steak de bœuf", 150, 26, 0, 5, ["steak", "boeuf", "bavette", "rumsteck", "entrecote", "faux filet", "roti de boeuf", "onglet"], 150),
  F("porc", "Porc", 190, 27, 0, 9, ["porc", "cote de porc", "filet mignon", "roti de porc", "echine"], 150),
  F("jambon", "Jambon blanc", 115, 20, 1, 3.5, ["jambon", "jambon blanc"], 80, { unit: [40, "tranche de jambon", "tranches de jambon"], w: { tranche: 40 } }),
  F("jambon-cru", "Jambon cru", 250, 25, 0, 16, ["jambon cru", "jambon de parme", "jambon de bayonne", "serrano", "prosciutto"], 45, { w: { tranche: 15 } }),
  F("lardons", "Lardons", 270, 15, 0, 23, ["lardon", "bacon"], 50),
  F("saucisse", "Saucisse", 300, 13, 2, 27, ["saucisse", "merguez", "chipolata", "saucisse de toulouse", "knacki", "saucisse de strasbourg"], 100, { unit: [80, "saucisse", "saucisses"] }),
  F("saucisson", "Saucisson", 420, 25, 2, 35, ["saucisson", "chorizo", "salami", "rosette"], 30, { w: { tranche: 8, rondelle: 8 } }),
  F("saumon", "Saumon", 208, 20, 0, 13, ["saumon", "pave de saumon"], 125, { unit: [125, "pavé de saumon", "pavés de saumon"] }),
  F("saumon-fume", "Saumon fumé", 180, 22, 0, 10, ["saumon fume"], 50, { w: { tranche: 25 } }),
  F("thon", "Thon au naturel", 116, 26, 0, 1, ["thon", "thon au naturel", "miettes de thon"], 100, { w: { boite: 100 } }),
  F("sardines", "Sardines (boîte)", 210, 24, 0, 12.5, ["sardine", "boite de sardines", "maquereau"], 95, { w: { boite: 95 } }),
  F("poisson-blanc", "Poisson blanc", 82, 18, 0, 0.7, ["cabillaud", "colin", "merlu", "poisson blanc", "lieu", "poisson", "dos de cabillaud", "filet de poisson", "sole", "dorade", "bar"], 150),
  F("poisson-pane", "Poisson pané", 210, 12, 18, 10, ["poisson pane", "baton de poisson", "batonnet de poisson", "fish and chips"], 120),
  F("crevettes", "Crevettes", 99, 24, 0, 0.3, ["crevette", "gambas", "fruits de mer", "moule"], 120),
  F("oeuf", "Œuf", 143, 13, 0.7, 10, ["oeuf", "oeuf dur", "oeuf au plat", "oeuf brouille", "oeuf a la coque", "oeuf poche", "oeufs mollets"], 55, { unit: [55, "œuf", "œufs"] }),
  F("omelette", "Omelette", 154, 10.6, 0.6, 12, ["omelette"], 150),
  F("blanc-oeuf", "Blanc d'œuf", 52, 11, 0.7, 0.2, ["blanc d oeuf", "blancs d oeufs"], 100, { unit: [33, "blanc d'œuf", "blancs d'œufs"] }),
  F("tofu", "Tofu", 144, 15, 3, 9, ["tofu"], 150),
  F("steak-vegetal", "Steak végétal", 200, 15, 8, 11, ["steak vegetal", "galette vegetale", "steak de soja", "simili carne", "nuggets vegetaux"], 100, { unit: [100, "steak végétal", "steaks végétaux"] }),
  F("nuggets", "Nuggets", 270, 15, 16, 16, ["nugget", "tender", "croquette de poulet"], 120, { unit: [18, "nugget", "nuggets"] }),
  // Produits laitiers
  F("fromage-blanc-0", "Fromage blanc 0 %", 47, 7.5, 4, 0.2, ["fromage blanc 0", "fromage blanc maigre"], 150, { w: { pot: 100 } }),
  F("fromage-blanc", "Fromage blanc", 75, 7, 4, 3.2, ["fromage blanc", "faisselle", "petit suisse"], 150, { w: { pot: 100 } }),
  F("skyr", "Skyr", 63, 11, 4, 0.2, ["skyr"], 150, { unit: [150, "skyr", "skyrs"], w: { pot: 150 } }),
  F("yaourt", "Yaourt nature", 60, 4, 5, 3, ["yaourt", "yogourt", "yoghourt", "yaourt nature"], 125, { unit: [125, "yaourt", "yaourts"], w: { pot: 125 } }),
  F("yaourt-grec", "Yaourt grec", 120, 6, 4, 10, ["yaourt grec", "yaourt a la grecque"], 150, { unit: [150, "yaourt grec", "yaourts grecs"], w: { pot: 150 } }),
  F("yaourt-fruits", "Yaourt aux fruits", 95, 3.5, 14, 2.5, ["yaourt aux fruits", "yaourt fruits", "yaourt sucre", "yaourt a boire", "creme dessert", "danette"], 125, { unit: [125, "yaourt aux fruits", "yaourts aux fruits"], w: { pot: 125 } }),
  F("cottage", "Cottage cheese", 98, 11, 3.4, 4.3, ["cottage", "cottage cheese"], 150),
  F("lait", "Lait demi-écrémé", 46, 3.3, 4.8, 1.6, ["lait", "lait demi ecreme"], 250, { liquid: true, w: { verre: 200, bol: 300, tasse: 200 } }),
  F("lait-ecreme", "Lait écrémé", 34, 3.4, 4.9, 0.1, ["lait ecreme"], 250, { liquid: true, w: { verre: 200, bol: 300 } }),
  F("lait-vegetal", "Boisson végétale", 40, 1, 5, 1.5, ["lait d amande", "lait amande", "boisson amande", "lait d avoine", "boisson avoine", "boisson vegetale", "lait vegetal", "lait de riz"], 250, { liquid: true, w: { verre: 200, bol: 300 } }),
  F("lait-soja", "Boisson au soja", 40, 3.3, 2, 2, ["lait de soja", "boisson soja", "boisson au soja"], 250, { liquid: true, w: { verre: 200, bol: 300 } }),
  F("fromage", "Fromage", 380, 28, 0, 30, ["fromage", "emmental", "comte", "gruyere", "cheddar", "parmesan", "fromage rape", "tomme", "beaufort"], 30, { w: { tranche: 20, morceau: 30 } }),
  F("fromage-pate-molle", "Camembert", 300, 20, 0.5, 24, ["camembert", "brie", "coulommiers", "chevre", "fromage de chevre", "roquefort", "reblochon", "munster"], 30, { w: { part: 30, morceau: 30, tranche: 25 } }),
  F("mozzarella", "Mozzarella", 250, 18, 2, 19, ["mozzarella", "mozza", "burrata"], 125, { unit: [125, "mozzarella", "mozzarellas"], w: { boule: 125 } }),
  F("feta", "Feta", 265, 14, 4, 21, ["feta"], 50),
  F("beurre", "Beurre", 740, 0.7, 0.7, 82, ["beurre", "noisette de beurre", "noix de beurre"], 10),
  F("creme", "Crème fraîche", 300, 2.4, 3, 30, ["creme fraiche", "creme", "creme liquide"], 30),
  // Protéines en poudre et barres
  F("whey", "Whey", 380, 78, 8, 5, ["whey", "proteine en poudre", "shaker", "shake proteine", "proteine"], 30, { w: { dose: 30, scoop: 30, mesure: 30, shaker: 30 } }),
  F("proteine-vegetale", "Protéine végétale", 380, 75, 6, 6, ["proteine vegetale", "proteine de pois"], 30, { w: { dose: 30, scoop: 30, mesure: 30 } }),
  F("barre-proteinee", "Barre protéinée", 350, 30, 35, 10, ["barre proteinee", "barre de proteine", "barre proteine"], 60, { unit: [60, "barre protéinée", "barres protéinées"] }),
  // Féculents
  F("riz", "Riz cuit", 130, 2.7, 28, 0.3, ["riz", "riz cuit", "riz blanc", "riz basmati", "riz complet", "riz thai", "riz long"], 200, { w: { bol: 200, assiette: 250 } }),
  F("riz-cru", "Riz (cru)", 350, 7, 77, 1, ["riz cru", "riz sec"], 60),
  F("pates", "Pâtes cuites", 157, 5.8, 31, 0.9, ["pates", "spaghetti", "penne", "tagliatelle", "macaroni", "coquillette", "fusilli", "farfalle", "linguine", "pates completes", "nouille", "ravioli", "gnocchi"], 250, { w: { bol: 250, assiette: 300 } }),
  F("pates-crues", "Pâtes (sèches)", 360, 12, 72, 1.5, ["pates crues", "pates seches"], 80),
  F("quinoa", "Quinoa cuit", 120, 4.4, 21, 1.9, ["quinoa"], 180, { w: { bol: 180 } }),
  F("semoule", "Semoule cuite", 112, 3.8, 23, 0.2, ["semoule", "graine de couscous", "taboule"], 180, { w: { bol: 180 } }),
  F("boulgour", "Boulgour cuit", 83, 3, 19, 0.2, ["boulgour", "boulghour", "ble", "ebly"], 180),
  F("patate-douce", "Patate douce", 86, 1.6, 20, 0.1, ["patate douce"], 200, { unit: [250, "patate douce", "patates douces"] }),
  F("pomme-de-terre", "Pommes de terre", 80, 2, 17, 0.1, ["pomme de terre", "pommes de terre vapeur", "patate", "pdt", "pomme de terre vapeur", "pomme de terre a l eau"], 250, { unit: [150, "pomme de terre", "pommes de terre"] }),
  F("puree", "Purée", 90, 2, 13, 3.5, ["puree", "puree de pomme de terre", "ecrase de pomme de terre"], 200),
  F("frites", "Frites", 310, 3.4, 40, 15, ["frite", "potatoes", "pomme de terre sautee", "pommes sautees"], 150, { w: { cornet: 120, barquette: 150 } }),
  F("chips", "Chips", 530, 6, 52, 33, ["chips"], 30, { w: { paquet: 45, sachet: 30 } }),
  F("lentilles", "Lentilles cuites", 116, 9, 20, 0.4, ["lentille", "dahl", "dal"], 200),
  F("pois-chiches", "Pois chiches cuits", 164, 9, 27, 2.6, ["pois chiche"], 150),
  F("haricots-rouges", "Haricots rouges", 127, 8.7, 22, 0.5, ["haricots rouges", "haricots blancs", "flageolet", "feve"], 150),
  F("houmous", "Houmous", 300, 8, 14, 24, ["houmous", "hummus"], 50),
  F("pain", "Pain", 265, 9, 49, 3.2, ["pain", "tartine", "pain blanc", "pain de campagne", "pain aux cereales"], 50, { unit: [30, "tranche de pain", "tranches de pain"], w: { tranche: 30, morceau: 40 } }),
  F("pain-complet", "Pain complet", 245, 9, 41, 3.4, ["pain complet", "pain de mie complet", "pain integral"], 50, { w: { tranche: 35, morceau: 40 } }),
  F("pain-de-mie", "Pain de mie", 270, 8, 49, 4, ["pain de mie", "pain burger", "pain a burger"], 50, { w: { tranche: 25 } }),
  F("baguette", "Baguette", 270, 9, 55, 1.5, ["baguette", "tradition"], 80, { unit: [250, "baguette", "baguettes"], w: { morceau: 60, tranche: 25 } }),
  F("biscotte", "Biscottes", 400, 11, 75, 6, ["biscotte", "pain grille", "cracotte", "wasa", "krisprolls"], 20, { unit: [9, "biscotte", "biscottes"] }),
  F("galette-riz", "Galettes de riz", 387, 8, 81, 3, ["galette de riz", "galettes de riz"], 18, { unit: [9, "galette de riz", "galettes de riz"] }),
  F("avoine", "Flocons d'avoine", 370, 13, 59, 7, ["flocons d avoine", "avoine", "flocon", "son d avoine"], 50, { w: { bol: 50 } }),
  F("porridge", "Porridge", 110, 4, 17, 3, ["porridge", "overnight oats"], 250, { w: { bol: 250 } }),
  F("cereales", "Céréales", 380, 7, 80, 3, ["cereale", "muesli", "granola", "corn flakes", "special k", "chocapic"], 40, { w: { bol: 40 } }),
  F("croissant", "Croissant", 410, 8, 45, 21, ["croissant", "viennoiserie"], 60, { unit: [60, "croissant", "croissants"] }),
  F("pain-chocolat", "Pain au chocolat", 420, 7, 46, 22, ["pain au chocolat", "chocolatine", "pain aux raisins"], 70, { unit: [70, "pain au chocolat", "pains au chocolat"] }),
  F("brioche", "Brioche", 360, 8, 50, 14, ["brioche", "pain au lait"], 50, { w: { tranche: 35 } }),
  F("crepe", "Crêpe", 220, 6, 28, 9, ["crepe", "pancake", "gaufre"], 60, { unit: [60, "crêpe", "crêpes"] }),
  F("galette-complete", "Galette complète", 200, 10, 18, 9, ["galette complete", "galette jambon oeuf fromage", "galette sarrasin", "galette de sarrasin", "galette bretonne"], 220, { unit: [220, "galette", "galettes"] }),
  // Fruits et légumes
  F("banane", "Banane", 89, 1.1, 23, 0.3, ["banane"], 120, { unit: [120, "banane", "bananes"] }),
  F("pomme", "Pomme", 52, 0.3, 14, 0.2, ["pomme"], 150, { unit: [150, "pomme", "pommes"] }),
  F("orange", "Orange", 47, 0.9, 12, 0.1, ["orange", "pamplemousse"], 150, { unit: [150, "orange", "oranges"] }),
  F("clementine", "Clémentine", 47, 0.9, 12, 0.2, ["clementine", "mandarine"], 60, { unit: [60, "clémentine", "clémentines"] }),
  F("kiwi", "Kiwi", 61, 1.1, 15, 0.5, ["kiwi"], 75, { unit: [75, "kiwi", "kiwis"] }),
  F("fruits-rouges", "Fruits rouges", 40, 1, 9, 0.3, ["fruits rouges", "fraise", "framboise", "myrtille", "cerise"], 125, { w: { barquette: 250, bol: 150 } }),
  F("raisin", "Raisin", 70, 0.6, 17, 0.2, ["raisin"], 125, { w: { grappe: 150 } }),
  F("fruit", "Fruit", 55, 0.6, 13, 0.2, ["fruit", "poire", "peche", "nectarine", "ananas", "mangue", "melon", "pasteque", "prune"], 150, { unit: [150, "fruit", "fruits"], w: { tranche: 100 } }),
  F("abricot", "Abricot", 48, 1.4, 11, 0.4, ["abricot", "figue"], 80, { unit: [40, "abricot", "abricots"] }),
  F("compote", "Compote", 70, 0.3, 17, 0.1, ["compote", "compote de pomme", "compote sans sucre", "pom potes"], 100, { unit: [100, "compote", "compotes"], w: { gourde: 90, pot: 100 } }),
  F("avocat", "Avocat", 160, 2, 9, 15, ["avocat", "guacamole"], 75, { unit: [150, "avocat", "avocats"] }),
  F("dattes", "Dattes", 280, 2.5, 66, 0.4, ["datte"], 24, { unit: [8, "datte", "dattes"] }),
  F("fruits-secs", "Raisins secs", 300, 3, 70, 0.5, ["raisins secs", "fruits secs", "abricots secs", "pruneaux", "cranberries sechees"], 30),
  F("oleagineux", "Fruits à coque", 600, 20, 10, 52, ["amande", "noix", "noisette", "noix de cajou", "cajou", "pistache", "cacahuete", "oleagineux", "fruits a coque", "noix de pecan"], 30),
  F("beurre-cacahuete", "Beurre de cacahuète", 600, 25, 16, 50, ["beurre de cacahuete", "beurre d amande", "puree d amande", "beurre de cacahouete", "peanut butter"], 15),
  F("legumes", "Légumes", 30, 2, 5, 0.3, ["legume", "brocoli", "haricots verts", "courgette", "epinard", "chou", "carotte", "poivron", "ratatouille", "champignon", "asperge", "chou fleur", "aubergine", "poelee de legumes", "petits pois", "poireau", "legumes verts", "endive", "betterave", "oignon"], 200, { w: { assiette: 250, bol: 200 } }),
  F("salade", "Salade verte", 15, 1.4, 2.9, 0.2, ["salade", "salade verte", "laitue", "roquette", "mache", "concombre", "crudite", "radis"], 80, { w: { bol: 80, assiette: 100 } }),
  F("tomate", "Tomate", 18, 0.9, 3.5, 0.2, ["tomate", "tomates cerises", "tomate cerise"], 120, { unit: [120, "tomate", "tomates"] }),
  F("soupe", "Soupe de légumes", 40, 1.2, 6, 1.2, ["soupe", "veloute", "potage", "gaspacho", "bouillon"], 300, { w: { bol: 300, assiette: 300 } }),
  // Plats
  F("salade-composee", "Salade composée", 130, 6, 10, 7, ["salade composee", "salade cesar", "salade nicoise", "salade de pates", "salade de riz", "salade de quinoa"], 350, { w: { bol: 350, assiette: 350 } }),
  F("pizza", "Pizza", 260, 11, 30, 10, ["pizza", "pizza margherita", "pizza reine", "calzone", "pizza 4 fromages", "pizza quatre fromages", "pizza 3 fromages", "pizza chorizo", "pizza regina", "pizza savoyarde"], 400, { unit: [400, "pizza", "pizzas"], w: { part: 125, tranche: 125 } }),
  F("quiche", "Quiche", 280, 9, 20, 18, ["quiche", "quiche lorraine", "tarte salee", "tarte aux legumes"], 150, { w: { part: 150, tranche: 150 } }),
  F("lasagnes", "Lasagnes", 150, 8, 13, 7, ["lasagne", "cannelloni", "gratin de pates"], 300, { w: { part: 300, assiette: 300 } }),
  F("hachis", "Hachis parmentier", 130, 7, 10, 7, ["hachis parmentier", "hachis", "parmentier"], 300, { w: { part: 300, assiette: 300 } }),
  F("gratin", "Gratin", 140, 4, 12, 8, ["gratin", "gratin dauphinois", "gratin de legumes", "moussaka"], 250, { w: { part: 250, assiette: 300 } }),
  F("tartiflette", "Tartiflette", 190, 8, 12, 12, ["tartiflette", "croziflette"], 400, { w: { part: 400, assiette: 400 } }),
  F("raclette", "Raclette (repas)", 210, 11, 12, 13, ["raclette", "repas raclette", "soiree raclette"], 550, { w: { assiette: 550 } }),
  F("fondue", "Fondue savoyarde", 300, 16, 20, 17, ["fondue", "fondue savoyarde", "fondue au fromage"], 400, { w: { assiette: 400 } }),
  F("boulettes", "Boulettes de viande", 230, 16, 5, 16, ["boulette", "boulette de viande", "boulette de boeuf", "kefta"], 125, { unit: [25, "boulette", "boulettes"] }),
  F("burger", "Burger", 250, 13, 25, 11, ["burger", "hamburger", "cheeseburger", "big mac", "whopper", "double cheese"], 220, { unit: [220, "burger", "burgers"] }),
  F("kebab", "Kebab", 230, 12, 22, 11, ["kebab", "grec", "doner", "shawarma"], 350, { unit: [350, "kebab", "kebabs"] }),
  F("tacos", "Tacos", 240, 10, 25, 11, ["tacos", "french tacos"], 400, { unit: [400, "tacos", "tacos"] }),
  F("sandwich", "Sandwich", 240, 11, 28, 9, ["sandwich", "jambon beurre", "panini", "wrap", "club sandwich", "croque monsieur", "bagel", "hot dog"], 250, { unit: [250, "sandwich", "sandwichs"] }),
  F("sushi", "Sushis", 150, 6, 28, 1.5, ["sushi", "maki", "california roll", "california", "sashimi", "chirashi"], 240, { unit: [30, "sushi", "sushis"] }),
  F("poke", "Poke bowl", 150, 8, 18, 5, ["poke", "poke bowl", "buddha bowl", "bowl", "poke bowl saumon", "poke saumon", "poke bowl poulet", "poke poulet", "poke bowl thon", "poke thon"], 400, { unit: [400, "poke bowl", "poke bowls"] }),
  F("riz-cantonais", "Riz cantonais", 165, 5, 25, 5, ["riz cantonais", "riz frit", "nasi goreng", "pad thai", "nouilles sautees", "wok"], 300, { w: { assiette: 300, bol: 300 } }),
  F("couscous", "Couscous", 150, 9, 17, 5, ["couscous", "couscous royal", "couscous poulet", "tajine", "paella"], 400, { w: { assiette: 400 } }),
  F("chili", "Chili con carne", 120, 8, 10, 5, ["chili", "chili con carne", "chili sin carne"], 300, { w: { assiette: 300, bol: 300 } }),
  F("plat-cuisine", "Plat cuisiné", 130, 7, 13, 6, ["plat cuisine", "plat prepare", "plat du jour", "blanquette", "boeuf bourguignon", "curry", "pot au feu", "risotto", "cassoulet", "choucroute", "plat en sauce"], 300, { w: { assiette: 300, part: 300 } }),
  F("bolognaise", "Sauce bolognaise", 100, 6, 5, 6, ["bolognaise", "sauce bolognaise", "sauce tomate viande"], 150),
  F("sauce-tomate", "Sauce tomate", 45, 1.5, 7, 1.2, ["sauce tomate", "coulis de tomate"], 100),
  // Sucré, gras, apéritif
  F("chocolat-noir", "Chocolat noir", 550, 7, 35, 40, ["chocolat noir", "chocolat"], 20, { w: { carre: 10, tablette: 100, barre: 10 } }),
  F("chocolat-lait", "Chocolat au lait", 535, 7.5, 57, 30, ["chocolat au lait", "chocolat blanc", "kinder", "barre chocolatee", "mars", "snickers", "twix", "bounty"], 40, { w: { carre: 10, barre: 45 } }),
  F("pate-tartiner", "Pâte à tartiner", 540, 6, 57, 31, ["pate a tartiner", "nutella"], 20),
  F("gateau", "Gâteau", 380, 5, 50, 18, ["gateau", "cake", "fondant", "tarte", "tarte aux pommes", "pastisserie", "patisserie", "eclair", "flan", "tiramisu", "crumble", "clafoutis"], 100, { w: { part: 100, tranche: 80 } }),
  F("brownie", "Brownie", 450, 6, 55, 23, ["brownie", "muffin", "donut", "beignet", "madeleine", "financier"], 60, { unit: [60, "brownie", "brownies"] }),
  F("cookie", "Cookie", 480, 6, 62, 23, ["cookie", "biscuit", "petit beurre", "gateau sec", "palmier", "speculoos", "barre de cereales", "biscuits aperitif", "prince", "bn"], 30, { unit: [12, "biscuit", "biscuits"], w: { paquet: 150 } }),
  F("glace", "Glace", 210, 3.5, 25, 11, ["glace", "creme glacee", "sorbet", "esquimau", "magnum", "cornet de glace"], 100, { w: { boule: 50, pot: 100 } }),
  F("bonbons", "Bonbons", 350, 3, 80, 0.5, ["bonbon", "haribo", "confiserie"], 30, { w: { sachet: 100, poignee: 30 } }),
  F("miel", "Miel", 320, 0.3, 80, 0, ["miel", "sirop d erable", "sirop d agave"], 10),
  F("confiture", "Confiture", 250, 0.4, 60, 0.1, ["confiture", "gelee"], 20),
  F("sucre", "Sucre", 400, 0, 100, 0, ["sucre", "morceau de sucre", "sucre en poudre", "cassonade"], 5, { w: { morceau: 5, sachet: 5 } }),
  F("huile", "Huile", 900, 0, 0, 100, ["huile", "huile d olive", "huile de colza", "huile de tournesol", "huile de coco"], 10),
  F("vinaigrette", "Vinaigrette", 450, 1, 5, 47, ["vinaigrette", "sauce salade"], 15),
  F("mayonnaise", "Mayonnaise", 700, 1.5, 2, 76, ["mayonnaise", "mayo", "sauce burger", "aioli", "sauce blanche", "sauce algerienne", "sauce samourai"], 15),
  F("ketchup", "Ketchup", 110, 1.2, 25, 0.2, ["ketchup", "moutarde", "sauce barbecue", "sauce soja"], 15),
  // Boissons
  F("eau", "Eau", 0, 0, 0, 0, ["eau", "eau gazeuse", "eau petillante", "perrier", "eau plate"], 250, { liquid: true, w: { verre: 200, bouteille: 500, gourde: 500 } }),
  F("cafe", "Café", 2, 0.1, 0, 0, ["cafe", "expresso", "espresso", "cafe noir", "allonge", "americano", "ristretto"], 60, { liquid: true, unit: [60, "café", "cafés"], w: { tasse: 150, mug: 250 } }),
  F("cafe-lait", "Café au lait", 45, 2.5, 4, 2, ["cafe au lait", "cafe creme", "latte", "cappuccino", "flat white", "noisette au lait"], 250, { liquid: true, unit: [250, "café au lait", "cafés au lait"] }),
  F("the", "Thé", 1, 0, 0.2, 0, ["the", "the vert", "the noir", "tisane", "infusion", "matcha"], 250, { liquid: true, unit: [250, "thé", "thés"], w: { tasse: 250, mug: 300 } }),
  F("chocolat-chaud", "Chocolat chaud", 75, 3.2, 10, 2.5, ["chocolat chaud", "lait chocolate", "cacao", "poudre chocolatee", "nesquik", "benco"], 250, { liquid: true, w: { bol: 300, tasse: 200, verre: 200 } }),
  F("jus", "Jus de fruits", 45, 0.7, 10, 0.2, ["jus d orange", "jus de fruits", "jus de pomme", "jus", "jus de raisin", "nectar", "orange pressee"], 200, { liquid: true, w: { verre: 200, bouteille: 330, brique: 200 } }),
  F("smoothie", "Smoothie", 55, 0.8, 12, 0.3, ["smoothie"], 250, { liquid: true, w: { verre: 250, bouteille: 250 } }),
  F("soda", "Soda", 42, 0, 10.6, 0, ["soda", "coca", "coca cola", "fanta", "sprite", "orangina", "ice tea", "limonade", "pepsi", "schweppes", "sirop"], 330, { liquid: true, unit: [330, "soda", "sodas"], w: { verre: 200, canette: 330, bouteille: 500 } }),
  F("soda-zero", "Soda zéro", 1, 0, 0, 0, ["coca zero", "coca light", "soda zero", "soda light", "pepsi max", "zero"], 330, { liquid: true, unit: [330, "soda zéro", "sodas zéro"], w: { verre: 200, canette: 330, bouteille: 500 } }),
  F("boisson-energisante", "Boisson énergisante", 46, 0, 11, 0, ["boisson energisante", "monster", "red bull", "redbull", "celsius", "burn"], 250, { liquid: true, unit: [250, "boisson énergisante", "boissons énergisantes"], w: { canette: 250 } }),
  F("biere", "Bière", 43, 0.5, 3.6, 0, ["biere", "pression", "ipa", "panache"], 250, { liquid: true, unit: [250, "bière", "bières"], w: { pinte: 500, canette: 330, bouteille: 330, verre: 250 } }),
  F("vin", "Vin", 85, 0.1, 2.6, 0, ["vin", "vin rouge", "vin blanc", "rose", "champagne", "cidre", "prosecco"], 125, { liquid: true, w: { verre: 125, coupe: 100, bouteille: 750 } }),
  F("cocktail", "Cocktail", 150, 0, 15, 0, ["cocktail", "mojito", "spritz", "pina colada", "sangria", "punch", "margarita"], 200, { liquid: true, unit: [200, "cocktail", "cocktails"], w: { verre: 200 } }),
  F("alcool-fort", "Alcool fort", 230, 0, 0, 0, ["whisky", "vodka", "rhum", "gin", "pastis", "ricard", "tequila", "cognac", "digestif", "shot"], 40, { liquid: true, w: { verre: 40, shot: 30 } }),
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
  { key: "morceau", re: /\bmorceaux?\b/, g: 40, one: "morceau", many: "morceaux" },
  { key: "barquette", re: /\bbarquettes?\b/, g: 250, one: "barquette", many: "barquettes" },
  { key: "sachet", re: /\bsachets?\b/, g: 30, one: "sachet", many: "sachets" },
  { key: "paquet", re: /\bpaquets?\b/, g: 45, one: "paquet", many: "paquets" },
  { key: "boite", re: /\bboites?\b/, g: 150, one: "boîte", many: "boîtes" },
  { key: "cornet", re: /\bcornets?\b/, g: 120, one: "cornet", many: "cornets" },
  { key: "grappe", re: /\bgrappes?\b/, g: 150, one: "grappe", many: "grappes" },
  { key: "louche", re: /\blouches?\b/, g: 150, one: "louche", many: "louches" },
  { key: "portion", re: /\bportions?\b/, g: 0, one: "portion", many: "portions" },
];

/** @type {Record<string, number>} */
const WORDN = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20 };
const STOPW = /\b(j ai|jai|j|ai|mange|manger|mangé|bu|boire|pris|ce midi|ce soir|ce matin|a midi|le soir|le matin|au petit dej|petit dej|petit dejeuner|dejeuner|diner|gouter|collation|en|un peu|du|de la|des|de|d|le|la|les|l|un|une|au|aux|a la|a|fait|plus|aussi|encore|avec|sans|petit|petite|petits|petites|gros|grosse|grand|grande|bon|bonne|tres|vers|environ|maison|nature|frais|fraiche|cuit|cuite|cuits|cuites|grille|grillee|vapeur|sale|sucre|demie?|quart|moitie|et|ou|puis|apres|avant|sport|seance|entrainement|midi|soir|matin|h|heure|heures|kcal|calories|calorie|x|entier|entiere|entiers|entieres|quarts|moities|bien|copieux|copieuse|maison|juste|seulement|beaucoup|chacune?|chaque|pas mal|pas que|pas trop|pas|total|en tout|journee|je|suis|aujourd hui|ca|c est|donne|soit|pour|repas|rien)\b/g;

/** Index des alias : les plus longs d'abord ; pluriels (s, x) tolérés sur chaque mot. */
const FOOD_IDX = FOODS.flatMap(f => f.aliases.map(a => ({
  a,
  f,
  re: new RegExp(`(^|\\s)${a.split(" ").map(w => `${escRe(w)}(?:s|x)?`).join("\\s+")}(?=\\s|$)`),
}))).sort((x, y) => y.a.length - x.a.length);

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
    const mw = q.match(/\b(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|vingt)\b/);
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
  let t = dropNotQty(norm(text.slice(0, 1000)))
    .replace(/½/g, " 0.5 ").replace(/¼/g, " 0.25 ").replace(/¾/g, " 0.75 ")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\b(\d+)\s*\/\s*(\d+)\b/g, (m, x, y) => (Number(y) && Number(x) < Number(y) && Number(y) <= 10 ? String(Number(x) / Number(y)) : " "))
    .replace(/(\d+(?:\.\d+)?)\s*%/g, "$1 %")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/[’'`]/g, " ")
    .replace(/[^a-z0-9.%\s,;+]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // « un demi-litre », « une demi-livre » : une quantité, pas une demi-portion
  t = t.replace(/\b(?:(?:un|une)\s+)?demi\s+(litre|kilo)s?\b/g, "0.5 $1");
  // « omelette de 3 œufs » : les œufs, une seule fois
  t = t.replace(/\bomelettes?\s+(?:de\s+|a\s+|aux?\s+|avec\s+)?(\d+(?:\.\d+)?|deux|trois|quatre|cinq|six)\s+(oeufs?)\b/g, "$1 $2");
  // « je ne mange plus de pain » : une négation, pas une addition
  t = t.replace(/\b(ne|n) ((?:\w+ ){1,3})plus (?=(?:de|d|du) )/g, "$1 $2pas ");
  const noPct = (/** @type {string} */ s) => s.replace(/\d+(?:\.\d+)?\s%|%/g, m => " ".repeat(m.length));
  const chunks = t.split(/,|;|\+|\bet\b|\bavec\b|\bpuis\b|\bplus\b/).map(s => s.trim()).filter(s => s.length > 1);
  /** @type {MealItem[]} */
  const items = [];
  /** @type {string[]} */
  const unknown = [];
  /** Énergie écrite de chaque morceau, avec ses aliments. @type {{ kcal:number, items:MealItem[], protein?:number }[]} */
  const given = [];
  /** Énergie écrite seule (« pizza maison, 900 kcal ») : celle du repas entier. */
  let whole = 0;
  let defaults = 0, denied = false;
  for (const chunk of chunks) {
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
    for (let i = hits.length - 2; i >= 0; i--) {
      const container = hits[i].f === hits[i + 1].f || UNITS.some(u => u.re.test(hits[i].a));
      if (container && /^\s*(?:de|d)?\s*$/.test(ch.slice(hits[i].end, hits[i + 1].at))) hits.splice(i, 1);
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
      if (no[i]) return;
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
        const many = f.unit ? !h.plural && q.n > GRAMS_MIN && f.unit.g * q.n > GRAMS_MAX : q.n > 4;
        if (many) q = q.n >= GRAMS_MIN && q.n <= GRAMS_MAX ? { g: q.n, n: q.n, mass: f.liquid ? "ml" : "g" } : null;
      }
      let g = 0, qty = 1, unit = "";
      if (q && q.g != null) {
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
        if (f.unit) { g = f.unit.g * qty; unit = qty >= 2 ? f.unit.many : f.unit.one; }
        else { g = f.portion * qty; unit = qty >= 2 ? "portions" : "portion"; }
        count = qty;
      } else {
        if (!en.kcal) defaults++;
        // sans nombre : une pièce ; au pluriel (« des sushis »), la portion usuelle, deux pièces au moins
        if (f.unit) { qty = h.plural ? Math.max(2, Math.round(f.portion / f.unit.g)) : 1; g = f.unit.g * qty; unit = qty >= 2 ? f.unit.many : f.unit.one; }
        else { qty = 1; g = f.portion; unit = "portion"; }
      }
      g = Math.round(g);
      if (!(g > 0) && f.kcal > 0) return;
      const kcal = Math.round((f.kcal * g) / 100);
      const [protein, carbs, fat] = [f.protein, f.carbs, f.fat].map(v => tenth((v * g) / 100));
      const low = lowerFirst(f.name);
      let txt;
      if (q && q.g != null) txt = `${fmtQty(qty)} ${unit} ${de(low)}`;
      else if (unit === "portion" || unit === "portions") txt = qty === 1 ? low : `${fmtQty(qty)} ${qty >= 2 ? "portions" : "portion"} ${de(low)}`;
      else if (f.unit && (unit === f.unit.one || unit === f.unit.many)) txt = `${fmtQty(qty)} ${unit}`;
      else txt = `${fmtQty(qty)} ${unit} ${de(low)}`;
      mine.push({ name: f.name, qty, unit, kcal, protein, carbs, fat, g, text: txt, foodId: f.id });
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
    l2 = l2.replace(STOPW, " ").replace(/\b(deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|vingt)\b/g, " ").replace(/[\d.]+/g, " ").replace(/\s+/g, " ").trim();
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
  ["proteine", "poulet poulet-roti poulet-cru dinde blanc-dinde steak-hache-5 steak-hache boeuf porc jambon jambon-cru lardons saucisse saucisson saumon saumon-fume thon sardines poisson-blanc poisson-pane crevettes oeuf omelette blanc-oeuf tofu steak-vegetal nuggets whey proteine-vegetale barre-proteinee boulettes"],
  ["laitage", "fromage-blanc-0 fromage-blanc skyr yaourt yaourt-grec yaourt-fruits cottage lait lait-ecreme lait-vegetal lait-soja fromage fromage-pate-molle mozzarella feta"],
  ["feculent", "riz riz-cru pates pates-crues quinoa semoule boulgour patate-douce pomme-de-terre puree frites pain pain-complet pain-de-mie baguette biscotte galette-riz avoine porridge cereales crepe"],
  ["legumineuse", "lentilles pois-chiches haricots-rouges houmous"],
  ["fruit", "banane pomme orange clementine kiwi fruits-rouges raisin fruit abricot compote dattes fruits-secs"],
  ["legume", "legumes salade tomate soupe sauce-tomate"],
  ["gras", "beurre creme avocat oleagineux beurre-cacahuete huile vinaigrette mayonnaise"],
  ["sucre", "croissant pain-chocolat brioche chocolat-noir chocolat-lait pate-tartiner gateau brownie cookie glace bonbons miel confiture sucre"],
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
