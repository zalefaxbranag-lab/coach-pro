// @ts-check
/**
 * Des repas simples, pour la journée type et pour finir la journée : des aliments de tous les jours, une phrase pour les faire. Les
 * portions sont celles d'un adulte ; l'app les met à la taille de ce qu'il reste (engine/meal-fit.js). Rien d'exotique, rien de long.
 */

/** @typedef {import("../lib/types.js").Diet} Diet */
/** @typedef {import("../lib/types.js").MealMoment} MealMoment */
/** `at` : ses moments ; `f` : « aliment:grammes » ou « aliment:grammes:nom affiché ». @typedef {{ id:string, name:string, at:MealMoment[], f:string, how:string }} Idea */

/** Ce que l'élève ne mange pas : le mot du réglage. @type {readonly { value:Diet, label:string }[]} */
export const DIETS = Object.freeze([
  { value: "vegetarien", label: "Végétarien" }, { value: "vegan", label: "Vegan" }, { value: "porc", label: "Sans porc" }, { value: "poisson", label: "Sans poisson" },
  { value: "lactose", label: "Sans lactose" }, { value: "gluten", label: "Sans gluten" }, { value: "noix", label: "Sans fruits à coque" },
]);

const PORK = "porc jambon jambon-cru lardons saucisse saucisson", FISH = "saumon saumon-fume thon sardines poisson-blanc poisson-pane crevettes";
const MEAT = `poulet poulet-roti poulet-cru dinde blanc-dinde steak-hache-5 steak-hache boeuf nuggets boulettes ${PORK} ${FISH}`;
const MILK = "fromage-blanc-0 fromage-blanc skyr yaourt yaourt-grec yaourt-fruits cottage lait lait-ecreme fromage fromage-pate-molle mozzarella feta beurre creme whey puree";
/** Aliments écartés par chaque réglage. @type {Record<Diet, Set<string>>} */
const OUT = /** @type {any} */ (Object.fromEntries(Object.entries({
  vegetarien: MEAT, porc: PORK, poisson: FISH, lactose: MILK, vegan: `${MEAT} ${MILK} oeuf omelette blanc-oeuf miel mayonnaise crepe brioche barre-proteinee`,
  gluten: "pates pates-crues semoule boulgour pain pain-complet pain-de-mie baguette biscotte avoine porridge cereales crepe steak-vegetal nuggets poisson-pane boulettes brioche",
  noix: "oleagineux beurre-cacahuete pate-tartiner barre-proteinee cereales lait-vegetal brownie cookie", // muesli et boisson à l'amande compris
}).map(([k, v]) => [k, new Set(v.split(" "))])));
/** Cet aliment convient-il ? @param {string} id @param {readonly Diet[]|undefined} diet */
export const dietOk = (id, diet) => !(diet || []).some(d => OUT[d] && OUT[d].has(id));

/** @param {string} id @param {string} at @param {string} name @param {string} f @param {string} how @returns {Idea} */
const I = (id, at, name, f, how) => ({ id, name, at: /** @type {MealMoment[]} */ (at.split(" ")), f, how });

/** @type {readonly Idea[]} */
export const IDEAS = Object.freeze([
  I("avoine-skyr", "matin", "Avoine, skyr et banane", "avoine:50 skyr:150 banane:100 oleagineux:15:Amandes", "À froid, ou 2 minutes au micro-ondes."),
  I("tartines-oeufs", "matin", "Œufs brouillés et tartines", "oeuf:110:Œufs_brouillés pain-complet:80 beurre:5 orange:150", "Les œufs à feu doux, 3 minutes."),
  I("muesli", "matin", "Fromage blanc, muesli et fruits rouges", "fromage-blanc:200 cereales:45:Muesli fruits-rouges:125 oleagineux:10:Noix", "Un bol, une cuillère. Les fruits surgelés vont très bien."),
  I("porridge-soja", "matin", "Porridge banane et cacahuète", "avoine:55 lait-soja:250 banane:100 beurre-cacahuete:15", "3 minutes à la casserole, la banane à la fin."),
  I("tartines-jambon", "matin", "Tartines, jambon et kiwis", "pain-complet:80 jambon:80 beurre:5 kiwi:150", "Rien à cuire."),
  I("tartines-avocat", "matin", "Tartines avocat et œufs", "pain-complet:80 avocat:60 oeuf:110", "Œufs mollets : 6 minutes dans l'eau qui bout."),
  I("smoothie", "matin", "Smoothie protéiné", "lait:250 banane:120 whey:25 avoine:30", "Tout dans le mixeur."),
  I("tartines-houmous", "matin", "Tartines houmous et tomate", "pain-complet:90 houmous:60 tomate:120 orange:150", "Rien à cuire."),
  I("skyr-fruits", "matin gouter", "Skyr, fruits rouges et amandes", "skyr:200 fruits-rouges:150 oleagineux:20:Amandes miel:10", "Rien à cuire."),
  I("galettes-riz", "matin gouter", "Galettes de riz et beurre de cacahuète", "galette-riz:27 beurre-cacahuete:20 banane:120 skyr:150", "À emporter, sans rien cuire."),
  I("quinoa-lait", "matin", "Quinoa au lait de soja et banane", "quinoa:150 lait-soja:250 banane:100 oleagineux:15:Amandes", "Un reste de quinoa, réchauffé dans le lait."),

  I("poulet-riz", "midi soir", "Poulet, riz et courgettes", "poulet:130 riz:180 legumes:200:Courgettes huile:10:Huile_d'olive", "Une poêle, 12 minutes."),
  I("bol-thon", "midi", "Bol de thon, riz et crudités", "thon:110 riz:180 tomate:120 legumes:100:Concombre huile:10:Huile_d'olive", "Du riz déjà cuit, une boîte de thon : 5 minutes."),
  I("pates-thon", "midi soir", "Pâtes au thon et à la tomate", "pates:200 thon:100 sauce-tomate:120 huile:5:Huile_d'olive", "Le temps de cuire les pâtes."),
  I("steak-pdt", "midi soir", "Steak haché, pommes de terre et haricots verts", "steak-hache-5:125 pomme-de-terre:250 legumes:200:Haricots_verts huile:10:Huile_d'olive", "Pommes de terre à la vapeur, 20 minutes."),
  I("saumon-quinoa", "midi soir", "Saumon, quinoa et brocolis", "saumon:125 quinoa:180 legumes:200:Brocolis huile:5:Huile_d'olive", "Le saumon au four, 12 minutes à 200 °C."),
  I("omelette", "soir midi", "Omelette, pain, salade et skyr", "oeuf:140:Omelette pain-complet:80 salade:80 vinaigrette:15 skyr:150", "10 minutes en tout."),
  I("dinde-semoule", "midi soir", "Dinde, semoule et carottes", "dinde:130 semoule:180 legumes:200:Carottes huile:10:Huile_d'olive", "La semoule gonfle pendant que la dinde dore."),
  I("cabillaud", "soir midi", "Cabillaud, riz et épinards", "poisson-blanc:160:Cabillaud riz:180 legumes:200:Épinards huile:10:Huile_d'olive", "Poisson et épinards surgelés, 15 minutes."),
  I("chili", "midi soir", "Chili de bœuf aux haricots rouges", "steak-hache-5:100:Bœuf_haché haricots-rouges:120 riz:120 sauce-tomate:100 huile:5:Huile_d'olive", "Une casserole. Encore meilleur le lendemain."),
  I("dhal", "midi soir", "Dhal de lentilles et riz", "lentilles:200 riz:150 legumes:150:Carottes huile:10:Huile_d'olive", "20 minutes, une casserole."),
  I("tofu", "midi soir", "Tofu sauté, riz et poivrons", "tofu:150 riz:170 legumes:200:Poivrons huile:10:Huile_d'olive", "Le tofu bien doré, 8 minutes."),
  I("bol-pois-chiches", "midi", "Bol de pois chiches et quinoa", "pois-chiches:150 quinoa:130 legumes:200:Crudités avocat:60", "Une boîte de pois chiches rincée, rien à cuire si le quinoa est prêt."),
  I("salade-lentilles", "midi", "Salade de lentilles, œufs et feta", "lentilles:180 oeuf:110:Œufs_durs feta:30 salade:80 vinaigrette:10", "À emporter."),
  I("sandwich-poulet", "midi", "Sandwich au poulet", "pain-complet:120 poulet:100 tomate:100 salade:40 mayonnaise:10", "À emporter."),
  I("soupe-oeufs", "soir", "Soupe, tartines et œufs", "soupe:300:Soupe_de_légumes pain-complet:80 oeuf:110 fromage:20 fromage-blanc-0:150", "Une soupe toute prête suffit."),
  I("bolo", "soir midi", "Pâtes à la bolognaise", "pates:200 steak-hache-5:110:Bœuf_haché sauce-tomate:130 fromage:15:Parmesan", "15 minutes. Fais-en pour deux repas."),
  I("porc-patate-douce", "soir midi", "Porc, patate douce et chou", "porc:130 patate-douce:250 legumes:200:Chou huile:5:Huile_d'olive", "Tout au four sur la même plaque, 25 minutes."),
  I("crevettes", "soir midi", "Crevettes, riz et poivrons", "crevettes:150 riz:180 legumes:200:Poivrons huile:10:Huile_d'olive", "Une poêle, 8 minutes."),
  I("sardines", "midi soir", "Sardines, pommes de terre et tomates", "sardines:95 pomme-de-terre:250 tomate:150 salade:60", "Une boîte de sardines, des pommes de terre déjà cuites."),
  I("poulet-lentilles", "midi soir", "Poulet, lentilles et carottes", "poulet:120 lentilles:200 legumes:150:Carottes huile:10:Huile_d'olive", "Des lentilles en boîte, réchauffées 5 minutes."),
  I("steak-vegetal", "midi soir", "Steak végétal, boulgour et ratatouille", "steak-vegetal:100 boulgour:200 legumes:200:Ratatouille huile:5:Huile_d'olive", "10 minutes à la poêle."),
  I("poulet-roti", "midi soir", "Poulet rôti, pommes de terre et haricots verts", "poulet-roti:140 pomme-de-terre:220 legumes:200:Haricots_verts", "Un poulet déjà rôti fait deux ou trois repas."),
  I("jambon-puree", "soir", "Jambon, purée et salade", "jambon:120 puree:250 salade:80 vinaigrette:10", "10 minutes."),

  I("skyr-fruit", "gouter soir", "Skyr et un fruit", "skyr:200 fruit:150:Fruit_de_saison", "Rien à cuire."),
  I("fb-noix", "gouter soir", "Fromage blanc, miel et noix", "fromage-blanc-0:200 miel:10 oleagineux:15:Noix", "Rien à cuire."),
  I("pomme-amandes", "gouter", "Pomme et amandes", "pomme:150 oleagineux:25:Amandes", "Dans le sac, au cas où."),
  I("oeufs-durs", "gouter soir", "Œufs durs et tomates", "oeuf:110:Œufs_durs tomate:150", "Cuis-en six d'un coup : ils se gardent 4 jours."),
  I("tartine-cacahuete", "gouter", "Tartine au beurre de cacahuète", "pain-complet:50 beurre-cacahuete:15 banane:100", "2 minutes."),
  I("shaker", "gouter soir", "Shaker et banane", "whey:30 banane:120", "De l'eau, on secoue."),
  I("shaker-vegetal", "gouter soir", "Shaker végétal et banane", "proteine-vegetale:30 lait-soja:200 banane:120", "On secoue."),
  I("cottage", "gouter soir", "Cottage et crudités", "cottage:200 legumes:150:Crudités", "Rien à cuire."),
  I("houmous", "gouter", "Houmous et carottes", "houmous:60 legumes:150:Carottes pain-complet:40", "Rien à cuire."),
  I("yaourt-rouges", "gouter soir", "Yaourt et fruits rouges", "yaourt:125 fruits-rouges:125", "Rien à cuire."),
  I("jambon-pain", "gouter", "Jambon et pain complet", "jambon:80 pain-complet:50", "Rien à cuire."),
  I("thon-galettes", "gouter", "Thon et galettes de riz", "thon:100 galette-riz:27 tomate:120", "Une boîte de thon, trois galettes."),
  I("pois-chiches-grilles", "gouter soir", "Pois chiches et fruit", "pois-chiches:120 fruit:150:Fruit_de_saison", "Rincés, avec une pincée d'épices."),
]);

/** Ce qui peut prendre la place d'un aliment, par famille : du plus courant au moins courant. @type {Partial<Record<import("../lib/types.js").FoodGroup, string>>} */
export const SWAPS = Object.freeze({
  proteine: "poulet dinde steak-hache-5 oeuf thon saumon poisson-blanc jambon crevettes tofu steak-vegetal",
  feculent: "riz pates pomme-de-terre patate-douce quinoa semoule boulgour pain-complet",
  legumineuse: "lentilles pois-chiches haricots-rouges", legume: "legumes salade tomate soupe",
  fruit: "banane pomme orange kiwi fruits-rouges raisin compote", laitage: "skyr fromage-blanc-0 yaourt cottage",
  gras: "huile oleagineux avocat beurre beurre-cacahuete vinaigrette",
});
/** Le matin et au goûter, on ne remplace pas des flocons d'avoine par du riz. @type {Partial<Record<import("../lib/types.js").FoodGroup, string>>} */
export const SWAPS_LIGHT = Object.freeze({ feculent: "avoine pain-complet cereales biscotte galette-riz pain-de-mie", proteine: "oeuf jambon blanc-dinde saumon-fume thon tofu" });
/** Un verre se remplace par un verre, pas par trois cuillères de skyr. */
export const SWAPS_DRINK = "lait lait-ecreme lait-soja lait-vegetal";
