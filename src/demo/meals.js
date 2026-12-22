// @ts-check
/**
 * Repas de la démo, déjà analysés : [texte saisi, libellé, kcal, protéines]. Les chiffres sont ceux de `parseMeal`
 * (vérifiés par les tests) : la démo n'analyse aucun repas au démarrage.
 * `MEALS` : repas de tous les jours ; `MEAL_BANKS` : repas d'un élève suivi en mode chiffré, à la mesure de sa cible.
 */

/** @typedef {[text:string, label:string, kcal:number, protein:number]} DemoMeal */
/**
 * `plus` : d'autres plats de midi et du soir, pour ne pas manger tous les jours la même chose. Hors du tirage au sort
 * (il ne bouge pas quand on en ajoute) : la démo y pioche quand ils collent mieux à la journée.
 * @typedef {{matin:DemoMeal[], midi:DemoMeal[], collation:DemoMeal[], soir:DemoMeal[], plus?:{midi:DemoMeal[], soir:DemoMeal[]}}} MealBank
 */

/** @type {MealBank} */
export const MEALS = {
  matin: [
    ["2 oeufs, 1 tranche de pain complet et un café", "2 œufs, 1 tranche de pain complet, 1 café", 244, 18],
    ["flocons d'avoine, lait et banane", "Flocons d'avoine, lait demi-écrémé, 1 banane", 407, 16],
    ["yaourt grec et banane", "1 yaourt grec, 1 banane", 287, 10],
    ["fromage blanc et muesli", "Fromage blanc, céréales", 265, 13],
    ["tartine beurre confiture et café au lait", "1 tartine de beurre, confiture, 1 café au lait", 385, 7],
    ["skyr et fruits rouges", "1 skyr, fruits rouges", 145, 18],
  ],
  midi: [
    ["poulet, riz et brocolis", "Poulet, riz cuit, légumes", 568, 56],
    ["salade de lentilles et thon", "Salade verte, lentilles cuites, thon au naturel", 360, 45],
    ["saumon, patate douce et haricots verts", "1 pavé de saumon, 1 patate douce, légumes", 535, 33],
    ["riz, dinde et courgettes", "Riz cuit, dinde, légumes", 523, 53],
    ["quiche lorraine et salade", "Quiche, salade verte", 432, 15],
    ["poisson blanc, quinoa et légumes", "Poisson blanc, quinoa cuit, légumes", 399, 39],
  ],
  collation: [
    ["pomme et poignée d'amandes", "1 pomme, 1 poignée de fruits à coque", 258, 7],
    ["barre protéinée", "1 barre protéinée", 210, 18],
    ["compote et biscuits", "1 compote, 3 biscuits", 243, 3],
    ["skyr et fruits rouges", "1 skyr, fruits rouges", 145, 18],
  ],
  soir: [
    ["omelette 3 oeufs et salade", "3 œufs, salade verte", 248, 23],
    ["pâtes bolognaise", "Pâtes cuites, sauce bolognaise", 543, 24],
    ["steak haché, purée et salade", "1 steak haché, purée, salade verte", 407, 23],
    ["soupe de légumes et tartine de fromage", "Soupe de légumes, légumes, 1 tartine de fromage", 256, 13],
    ["chili con carne et riz", "Chili con carne, riz cuit", 620, 29],
    ["pizza margherita", "1 pizza", 1040, 44],
  ],
};

/** @type {Record<string, MealBank>} */
export const MEAL_BANKS = {
  antoine: {
    matin: [
      ["4 oeufs, 80 g de flocons d'avoine et une banane", "4 œufs, 80 g de flocons d'avoine, 1 banane", 718, 40],
      ["skyr, 80 g de muesli, une banane et 20 g d'amandes", "1 skyr, 80 g de céréales, 1 banane, 20 g de fruits à coque", 626, 27],
      ["omelette 4 oeufs, 3 tranches de pain complet et un café", "4 œufs, 3 tranches de pain complet, 1 café", 573, 38],
      ["fromage blanc 0 %, 80 g de flocons d'avoine, une pomme et beurre de cacahuète", "Fromage blanc 0 %, 80 g de flocons d'avoine, 1 pomme, beurre de cacahuète", 535, 26],
    ],
    midi: [
      ["250 g de poulet, 250 g de riz et brocolis", "250 g de poulet, 250 g de riz cuit, légumes", 798, 88],
      ["250 g de steak haché 5 %, 300 g de pommes de terre et haricots verts", "250 g de steak haché 5 %, 300 g de pommes de terre, légumes", 613, 63],
      ["200 g de saumon, 250 g de patate douce et courgettes", "200 g de saumon, 250 g de patate douce, légumes", 691, 48],
      ["250 g de dinde, 250 g de pâtes et légumes", "250 g de dinde, 250 g de pâtes cuites, légumes", 791, 91],
    ],
    collation: [
      ["skyr et une banane", "1 skyr, 1 banane", 202, 18],
      ["shaker de whey, une banane et 20 g d'amandes", "1 shaker de whey, 1 banane, 20 g de fruits à coque", 341, 29],
      ["2 galettes de riz et 30 g de beurre de cacahuète", "2 galettes de riz, 30 g de beurre de cacahuète", 250, 9],
      ["fromage blanc 0 % et 40 g de muesli", "Fromage blanc 0 %, 40 g de céréales", 223, 14],
    ],
    soir: [
      ["250 g de cabillaud, 250 g de quinoa et légumes", "250 g de poisson blanc, 250 g de quinoa cuit, légumes", 565, 60],
      ["omelette 4 oeufs, salade et 3 tranches de pain complet", "4 œufs, salade verte, 3 tranches de pain complet", 584, 39],
      ["250 g de poulet, 200 g de riz et ratatouille", "250 g de poulet, 200 g de riz cuit, légumes", 733, 87],
      ["250 g de steak haché 5 %, 250 g de riz et salade", "250 g de steak haché 5 %, 250 g de riz cuit, salade verte", 650, 60],
    ],
    plus: {
      midi: [
        ["200 g de saumon, 250 g de riz et courgettes", "200 g de saumon, 250 g de riz cuit, légumes", 801, 51],
        ["250 g de boeuf, 250 g de riz et poivrons", "250 g de steak de bœuf, 250 g de riz cuit, légumes", 760, 76],
        ["200 g de thon, 300 g de pâtes et tomates", "200 g de thon au naturel, 300 g de pâtes cuites, 2 tomates", 746, 72],
        ["250 g de steak haché 5 %, 250 g de pâtes et salade", "250 g de steak haché 5 %, 250 g de pâtes cuites, salade verte", 718, 68],
      ],
      soir: [
        ["200 g de saumon, 300 g de pommes de terre et brocolis", "200 g de saumon, 300 g de pommes de terre, légumes", 716, 50],
        ["250 g de dinde, 200 g de pâtes et ratatouille", "250 g de dinde, 200 g de pâtes cuites, légumes", 712, 88],
        ["250 g de cabillaud, 300 g de riz et légumes", "250 g de poisson blanc, 300 g de riz cuit, légumes", 655, 57],
      ],
    },
  },
  karim: {
    matin: [
      ["4 oeufs, 100 g de flocons d'avoine, lait et une banane", "4 œufs, 100 g de flocons d'avoine, lait demi-écrémé, 1 banane", 907, 51],
      ["3 tartines de pain complet, 30 g de beurre de cacahuète et une banane", "3 tartines de pain complet, 30 g de beurre de cacahuète, 1 banane", 544, 18],
      ["skyr, 100 g de muesli et une banane", "1 skyr, 100 g de céréales, 1 banane", 582, 25],
      ["porridge, 3 oeufs et une banane", "Porridge, 3 œufs, 1 banane", 618, 33],
    ],
    midi: [
      ["250 g de poulet, 300 g de riz et brocolis", "250 g de poulet, 300 g de riz cuit, légumes", 863, 90],
      ["2 steaks hachés, 300 g de pâtes et salade", "2 steaks hachés, 300 g de pâtes cuites, salade verte", 913, 55],
      ["250 g de boeuf, 400 g de pommes de terre et haricots verts", "250 g de steak de bœuf, 400 g de pommes de terre, légumes", 755, 77],
      ["250 g de dinde, 300 g de riz et légumes", "250 g de dinde, 300 g de riz cuit, légumes", 788, 85],
    ],
    collation: [
      ["shaker de whey, une banane et 30 g d'amandes", "1 shaker de whey, 1 banane, 30 g de fruits à coque", 401, 31],
      ["fromage blanc, miel et 40 g de noix", "Fromage blanc, miel, 40 g de fruits à coque", 385, 19],
      ["2 tartines de pain complet et beurre de cacahuète", "2 tartines de pain complet, beurre de cacahuète", 262, 10],
      ["skyr, une banane et 30 g de noix", "1 skyr, 1 banane, 30 g de fruits à coque", 382, 24],
    ],
    soir: [
      ["200 g de saumon, 250 g de riz et légumes", "200 g de saumon, 250 g de riz cuit, légumes", 801, 51],
      ["chili con carne et 250 g de riz", "Chili con carne, 250 g de riz cuit", 685, 31],
      ["250 g de dinde, 300 g de pâtes et courgettes", "250 g de dinde, 300 g de pâtes cuites, légumes", 869, 94],
      ["2 steaks hachés, 350 g de pommes de terre et salade", "2 steaks hachés, 350 g de pommes de terre, salade verte", 722, 44],
    ],
  },
  hugo: {
    matin: [
      ["porridge, une banane et 30 g de beurre de cacahuète", "Porridge, 1 banane, 30 g de beurre de cacahuète", 562, 19],
      ["4 oeufs, 2 tranches de pain complet et un jus d'orange", "4 œufs, 2 tranches de pain complet, jus de fruits", 577, 36],
      ["skyr, 100 g de muesli et une banane", "1 skyr, 100 g de céréales, 1 banane", 582, 25],
      ["100 g de flocons d'avoine, lait, une banane et 20 g d'amandes", "100 g de flocons d'avoine, lait demi-écrémé, 1 banane, 20 g de fruits à coque", 712, 27],
    ],
    midi: [
      ["200 g de poulet, 300 g de riz et légumes", "200 g de poulet, 300 g de riz cuit, légumes", 780, 74],
      ["200 g de saumon, 250 g de quinoa et brocolis", "200 g de saumon, 250 g de quinoa cuit, légumes", 776, 55],
      ["poke bowl et un yaourt grec", "1 poke bowl, 1 yaourt grec", 780, 41],
      ["250 g de dinde, 300 g de pâtes et courgettes", "250 g de dinde, 300 g de pâtes cuites, légumes", 869, 94],
    ],
    collation: [
      ["une banane et 30 g d'amandes", "1 banane, 30 g de fruits à coque", 287, 7],
      ["shaker de whey, une banane et 20 g d'amandes", "1 shaker de whey, 1 banane, 20 g de fruits à coque", 341, 29],
      ["skyr, 40 g de muesli et une banane", "1 skyr, 40 g de céréales, 1 banane", 354, 21],
      ["2 galettes de riz, 20 g de beurre de cacahuète et un yaourt", "2 galettes de riz, 20 g de beurre de cacahuète, 1 yaourt", 265, 11],
    ],
    soir: [
      ["250 g de boeuf, 350 g de pommes de terre et haricots verts", "250 g de steak de bœuf, 350 g de pommes de terre, légumes", 715, 76],
      ["omelette 4 oeufs, 300 g de patate douce et salade", "4 œufs, 300 g de patate douce, salade verte", 585, 35],
      ["200 g de poulet, 300 g de pâtes et légumes", "200 g de poulet, 300 g de pâtes cuites, légumes", 861, 83],
      ["250 g de cabillaud, 300 g de riz et légumes", "250 g de poisson blanc, 300 g de riz cuit, légumes", 655, 57],
    ],
  },
  paul: {
    matin: [
      ["2 oeufs, 3 tranches de pain complet et un café", "2 œufs, 3 tranches de pain complet, 1 café", 415, 24],
      ["fromage blanc, 60 g de flocons d'avoine et une banane", "Fromage blanc, 60 g de flocons d'avoine, 1 banane", 442, 20],
      ["yaourt grec, 60 g de muesli et un kiwi", "1 yaourt grec, 60 g de céréales, 1 kiwi", 454, 14],
      ["3 tranches de pain complet, 20 g de beurre de cacahuète et une banane", "3 tranches de pain complet, 20 g de beurre de cacahuète, 1 banane", 484, 16],
    ],
    midi: [
      ["200 g de poulet, 300 g de riz et légumes", "200 g de poulet, 300 g de riz cuit, légumes", 780, 74],
      ["salade de lentilles, thon, tomates et 2 tranches de pain", "Salade verte, lentilles cuites, thon au naturel, 2 tomates, 2 tranches de pain", 562, 53],
      ["200 g de cabillaud, 400 g de pommes de terre et haricots verts", "200 g de poisson blanc, 400 g de pommes de terre, légumes", 544, 48],
      ["steak, 250 g de pâtes et salade", "Steak de bœuf, 250 g de pâtes cuites, salade verte", 630, 55],
    ],
    collation: [
      ["une pomme et 30 g d'amandes", "1 pomme, 30 g de fruits à coque", 258, 7],
      ["skyr, fruits rouges et 30 g de muesli", "1 skyr, fruits rouges, 30 g de céréales", 259, 20],
      ["un yaourt, une banane et 20 g de noix", "1 yaourt, 1 banane, 20 g de fruits à coque", 302, 10],
    ],
    soir: [
      ["soupe de légumes, 3 tranches de pain complet et 3 oeufs", "Soupe de légumes, légumes, 3 tranches de pain complet, 3 œufs", 673, 39],
      ["200 g de dinde, 250 g de quinoa et légumes", "200 g de dinde, 250 g de quinoa cuit, légumes", 630, 73],
      ["omelette 3 oeufs, salade et 3 tranches de pain complet", "3 œufs, salade verte, 3 tranches de pain complet", 505, 32],
      ["chili con carne et 200 g de riz", "Chili con carne, 200 g de riz cuit", 620, 29],
    ],
  },
};
