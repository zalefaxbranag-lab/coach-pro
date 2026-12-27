// @ts-check
/**
 * D'où viennent les valeurs de chaque aliment de la table (src/domain/nutrition.js) : la ligne exacte de la table officielle Ciqual 2025 de
 * l'Anses, un plat calculé avec ses lignes à elle, ou la médiane de vrais produits vendus en France (Open Food Facts) quand elle ne connaît
 * pas l'aliment. Un test recalcule chaque valeur : aucune n'est écrite de tête. Protéines : azote × 6,25, comme sur les étiquettes.
 */

/** Aliment → sa ligne de la table officielle. @type {{ [id:string]: string }} */
export const CIQUAL_OF = Object.fromEntries("poulet:36018 poulet-roti:36005 poulet-cru:36017 dinde:36306 blanc-dinde:28964 steak-hache-5:6250 steak-hache:6254 boeuf:6200 porc:28205 jambon:28900 jambon-cru:28800 lardons:28720 saucisse:30780 saucisson:30300 canard:36202 agneau:21523 veau:6564 cordon-bleu:25089 terrine:8332 poisson-gras:27014 surimi:26046 saumon:25996 saumon-fume:26037 thon:26039 sardines:26034 poisson-blanc:26249 poisson-pane:26030 crevettes:10007 oeuf:22000 omelette:22500 blanc-oeuf:22001 tofu:20904 steak-vegetal:25593 nuggets:36027 fromage-blanc-0:19644 fromage-blanc:19646 yaourt:19600 yaourt-grec:19860 yaourt-fruits:19628 lait:19033 lait-ecreme:19050 lait-vegetal:18112 lait-soja:18900 fromage:12115 fromage-pate-molle:12001 chevre:12812 fromage-frais:12068 mozzarella:19590 feta:12066 beurre:16400 creme:19410 riz:9104 riz-cru:9100 pates:9811 pates-crues:9810 quinoa:9341 semoule:9683 taboule:25608 boulgour:9691 patate-douce:4102 pomme-de-terre:4003 puree:4047 frites:4032 pommes-sautees:4027 mais:20066 chips:4004 lentilles:20360 pois-chiches:20507 haricots-rouges:20524 falafel:25590 houmous:25621 pain:7000 pain-complet:7110 pain-de-mie:7200 baguette:7001 biscotte:7300 galette-riz:7352 avoine:32140 cereales:32003 croissant:7603 pain-chocolat:7730 brioche:7746 crepe:23799 gaufre:23850 galette-complete:25562 banane:13005 pomme:13396 orange:13034 clementine:13024 citron:13009 kiwi:13021 fruits-rouges:13997 raisin:13395 fruit:13999 abricot:13000 compote:13185 avocat:13004 dattes:13011 fruits-secs:13046 oleagineux:15066 beurre-cacahuete:15202 olives:13184 legumes:20499 salade:25604 tomate:20385 soupe:25969 salade-composee:25669 pizza:25516 quiche:25405 lasagnes:25081 hachis:25009 gratin:25056 legumes-farcis:25103 tartiflette:25137 boulettes:25163 burger:25413 kebab:25429 nem:25674 rouleau-printemps:25419 gyoza:25110 sandwich:25522 sushi:25456 riz-cantonais:25088 couscous:25152 chili:25111 bolognaise:11114 carbonara:11128 pesto:11179 sauce-tomate:11207 chocolat-noir:31074 chocolat-lait:31004 pate-tartiner:31032 gateau:23000 tarte:23498 eclair:23477 mousse:39210 riz-au-lait:39212 brownie:23032 cookie:24684 barre-cereales:31115 glace:39515 bonbons:31060 miel:31008 confiture:30993 sucre:31016 huile:17001 vinaigrette:11110 mayonnaise:11054 ketchup:11008 cafe:18004 cafe-lait:18151 the:18020 chocolat-chaud:18104 jus:2004 smoothie:2500 soda:18018 soda-zero:18060 boisson-energisante:18352 biere:5001 vin:5210 cocktail:1012 alcool-fort:1005".split(" ").map(x => x.split(":")));

/** Les plats que la table officielle ne connaît pas : leurs aliments à elle, en grammes. @type {{ [id:string]: [string, number][] }} */
export const RECIPES = {
  tartare: [["6250", 150], ["22002", 18], ["17001", 5], ["11008", 10]],
  porridge: [["32140", 40], ["19033", 200]],
  raclette: [["4003", 250], ["12749", 200], ["28800", 50], ["28900", 50]],
  fondue: [["25509", 200], ["7001", 200]],
  tacos: [["7815", 90], ["36018", 100], ["4032", 100], ["11143", 60], ["12115", 30]],
  "fish-and-chips": [["26030", 150], ["4032", 200]],
  ramen: [["9811", 180], ["25930", 300], ["28205", 60], ["22000", 50], ["20499", 50], ["17001", 5]],
  "sauce-creme": [["11159", 100], ["11143", 100], ["11182", 100], ["11191", 100], ["11132", 100]],
};

/** Ce qui se vend sans être dans la table officielle : le nombre de produits dont on a pris la médiane (Open Food Facts, 26/12/2026). @type {{ [id:string]: number }} */
export const PRODUCTS = { skyr: 372, cottage: 143, whey: 1858, "proteine-vegetale": 171, "barre-proteinee": 761, naan: 73, bobun: 37, poke: 213, "plat-cuisine": 39782 };

/** La source d'un aliment, en clair. @param {string} id @returns {string} */
export const sourceOf = id => (CIQUAL_OF[id] || RECIPES[id] ? "Anses, table Ciqual 2025" : PRODUCTS[id] ? "médiane de vrais produits (Open Food Facts)" : "");
