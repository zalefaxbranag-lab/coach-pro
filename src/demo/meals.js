// @ts-check
/**
 * Repas de la démo, déjà analysés : [texte saisi, libellé, kcal, protéines, aliments]. Les chiffres sont ceux de `parseMeal`, les aliments
 * (« id:grammes », et le nom dit par l'élève) ceux de `foodsIn` (vérifiés par les tests) : la démo n'analyse aucun repas au démarrage.
 * `MEALS` : repas de tous les jours ; `MEAL_BANKS` : repas d'un élève suivi en mode chiffré, à la mesure de sa cible.
 */

/** @typedef {[text:string, label:string, kcal:number, protein:number, foods:string]} DemoMeal */
/**
 * `plus` : d'autres plats de midi et du soir, pour ne pas manger tous les jours la même chose. Hors du tirage au sort
 * (il ne bouge pas quand on en ajoute) : la démo y pioche quand ils collent mieux à la journée.
 * @typedef {{matin:DemoMeal[], midi:DemoMeal[], collation:DemoMeal[], soir:DemoMeal[], plus?:{midi:DemoMeal[], soir:DemoMeal[]}}} MealBank
 */

/** @type {MealBank} */
export const MEALS = {
  matin: [
    ["2 oeufs, 2 tranches de pain complet et un café", "2 œufs, 2 tranches de pain complet, 1 café", 321, 21, "oeuf:110 pain-complet:70 cafe:60"],
    ["flocons d'avoine, lait et banane", "Flocons d'avoine, lait demi-écrémé, 1 banane", 387, 14, "avoine:50 lait:200 banane:120"],
    ["yaourt grec et banane", "1 yaourt grec, 1 banane", 261, 6, "yaourt-grec:150 banane:120"],
    ["fromage blanc et muesli", "Fromage blanc, muesli", 287, 14, "fromage-blanc:150 cereales:40:Muesli"],
    ["2 tartines beurre confiture et un café au lait", "2 tranches de pain, beurre, confiture, 1 café au lait", 445, 9, "pain:60 beurre:20 confiture:30 cafe-lait:250"],
    ["skyr et fruits rouges", "1 skyr, fruits rouges", 144, 16, "skyr:150 fruits-rouges:125"],
  ],
  midi: [
    ["poulet, riz et brocolis", "Poulet, riz cuit, brocoli", 582, 58, "poulet:150 riz:200 legumes:200:Brocolis"],
    ["salade de lentilles et thon", "Lentilles cuites, thon au naturel", 393, 47, "lentilles:200 thon:100"],
    ["saumon, patate douce et haricots verts", "1 pavé de saumon, 1 patate douce, haricots verts", 512, 37, "saumon:125 patate-douce:250 legumes:200:Haricots_verts"],
    ["riz, dinde et courgettes", "Riz cuit, dinde, courgettes", 528, 51, "riz:200 dinde:150 legumes:200:Courgettes"],
    ["quiche lorraine et salade", "Quiche, salade verte", 415, 13, "quiche:150 salade:80"],
    ["poisson blanc, quinoa et légumes", "Poisson blanc, quinoa cuit, légumes", 497, 45, "poisson-blanc:150 quinoa:180 legumes:200"],
  ],
  collation: [
    ["pomme et poignée d'amandes", "1 pomme, 1 poignée d'amandes", 262, 7, "pomme:150 oleagineux:30:Amandes"],
    ["barre protéinée", "1 barre protéinée", 234, 18, "barre-proteinee:60"],
    ["compote et biscuits", "1 compote, 3 biscuits", 236, 3, "compote:100 cookie:36:Biscuits"],
    ["skyr et fruits rouges", "1 skyr, fruits rouges", 144, 16, "skyr:150 fruits-rouges:125"],
  ],
  soir: [
    ["omelette 3 oeufs et salade", "3 œufs, salade verte", 242, 22, "oeuf:165 salade:80"],
    ["pâtes bolognaise", "Pâtes cuites, sauce bolognaise", 559, 23, "pates:250 bolognaise:150"],
    ["steak haché, purée et salade", "1 steak haché, purée, salade verte", 420, 25, "steak-hache:100 puree:200 salade:80"],
    ["soupe de légumes et 2 tartines de fromage", "Soupe de légumes, 2 tranches de pain, fromage", 416, 18, "soupe:300 pain:60 fromage:40"],
    ["chili con carne et riz", "Chili con carne, riz cuit", 664, 28, "chili:300 riz:200"],
    ["pizza margherita", "1 pizza", 896, 35, "pizza:400:Pizza_margherita"],
  ],
};

/** @type {Record<string, MealBank>} */
export const MEAL_BANKS = {
  antoine: {
    matin: [
      ["4 oeufs, 80 g de flocons d'avoine et une banane", "4 œufs, 80 g de flocons d'avoine, 1 banane", 709, 39, "oeuf:220 avoine:80 banane:120"],
      ["skyr, 80 g de muesli, une banane et 20 g d'amandes", "1 skyr, 80 g de muesli, 1 banane, 20 g d'amandes", 661, 27, "skyr:150 cereales:80:Muesli banane:120 oleagineux:20:Amandes"],
      ["omelette 4 oeufs, 3 tranches de pain complet et un café", "4 œufs, 3 tranches de pain complet, 1 café", 557, 38, "oeuf:220 pain-complet:105 cafe:60"],
      ["fromage blanc 0 %, 80 g de flocons d'avoine, une pomme et beurre de cacahuète", "Fromage blanc 0 %, 80 g de flocons d'avoine, 1 pomme, beurre de cacahuète", 540, 24, "fromage-blanc-0:150 avoine:80 pomme:150 beurre-cacahuete:15"],
    ],
    midi: [
      ["250 g de poulet, 250 g de riz et brocolis", "250 g de poulet, 250 g de riz cuit, brocoli", 801, 90, "poulet:250 riz:250 legumes:200:Brocolis"],
      ["250 g de steak haché 5 %, 300 g de pommes de terre et haricots verts", "250 g de steak haché 5 %, 300 g de pommes de terre, haricots verts", 626, 64, "steak-hache-5:250 pomme-de-terre:300 legumes:200:Haricots_verts"],
      ["200 g de saumon, 250 g de patate douce et courgettes", "200 g de saumon, 250 g de patate douce, courgettes", 640, 52, "saumon:200 patate-douce:250 legumes:200:Courgettes"],
      ["250 g de dinde, 250 g de pâtes et légumes", "250 g de dinde, 250 g de pâtes cuites, légumes", 786, 92, "dinde:250 pates:250 legumes:200"],
    ],
    collation: [
      ["skyr et une banane", "1 skyr, 1 banane", 192, 16, "skyr:150 banane:120"],
      ["shaker de whey, une banane et 20 g d'amandes", "1 shaker de whey, 1 banane, 20 g d'amandes", 343, 29, "whey:30 banane:120 oleagineux:20:Amandes"],
      ["2 galettes de riz et 30 g de beurre de cacahuète", "2 galettes de riz, 30 g de beurre de cacahuète", 262, 9, "galette-riz:18 beurre-cacahuete:30"],
      ["fromage blanc 0 % et 40 g de muesli", "Fromage blanc 0 %, 40 g de muesli", 245, 14, "fromage-blanc-0:150 cereales:40:Muesli"],
    ],
    soir: [
      ["250 g de cabillaud, 250 g de quinoa et légumes", "250 g de cabillaud, 250 g de quinoa cuit, légumes", 681, 74, "poisson-blanc:250:Cabillaud quinoa:250 legumes:200"],
      ["omelette 4 oeufs, salade et 3 tranches de pain complet", "4 œufs, salade verte, 3 tranches de pain complet", 565, 39, "oeuf:220 salade:80 pain-complet:105"],
      ["250 g de poulet, 200 g de riz et ratatouille", "250 g de poulet, 200 g de riz cuit, ratatouille", 777, 84, "poulet:250 riz:200 legumes:200:Ratatouille"],
      ["250 g de steak haché 5 %, 250 g de riz et salade", "250 g de steak haché 5 %, 250 g de riz cuit, salade verte", 724, 64, "steak-hache-5:250 riz:250 salade:80"],
    ],
    plus: {
      midi: [
        ["200 g de saumon, 250 g de riz et courgettes", "200 g de saumon, 250 g de riz cuit, courgettes", 830, 57, "saumon:200 riz:250 legumes:200:Courgettes"],
        ["250 g de boeuf, 250 g de riz et poivrons", "250 g de steak de bœuf, 250 g de riz cuit, poivrons", 774, 80, "boeuf:250 riz:250 legumes:200:Poivrons"],
        ["200 g de thon, 300 g de pâtes et tomates", "200 g de thon au naturel, 300 g de pâtes cuites, 2 tomates", 833, 75, "thon:200 pates:300 tomate:240"],
        ["250 g de steak haché 5 %, 250 g de pâtes et salade", "250 g de steak haché 5 %, 250 g de pâtes cuites, salade verte", 754, 72, "steak-hache-5:250 pates:250 salade:80"],
      ],
      soir: [
        ["200 g de saumon, 300 g de pommes de terre et brocolis", "200 g de saumon, 300 g de pommes de terre, brocoli", 713, 58, "saumon:200 pomme-de-terre:300 legumes:200:Brocolis"],
        ["250 g de dinde, 200 g de pâtes et ratatouille", "250 g de dinde, 200 g de pâtes cuites, ratatouille", 758, 87, "dinde:250 pates:200 legumes:200:Ratatouille"],
        ["250 g de cabillaud, 300 g de riz et légumes", "250 g de cabillaud, 300 g de riz cuit, légumes", 773, 72, "poisson-blanc:250:Cabillaud riz:300 legumes:200"],
      ],
    },
  },
  karim: {
    matin: [
      ["4 oeufs, 100 g de flocons d'avoine, lait et une banane", "4 œufs, 100 g de flocons d'avoine, lait demi-écrémé, 1 banane", 879, 48, "oeuf:220 avoine:100 lait:200 banane:120"],
      ["3 tartines de pain complet, 30 g de beurre de cacahuète et une banane", "3 tartines de pain complet, 30 g de beurre de cacahuète, 1 banane", 545, 19, "pain-complet:105 beurre-cacahuete:30 banane:120"],
      ["skyr, 100 g de muesli et une banane", "1 skyr, 100 g de muesli, 1 banane", 625, 25, "skyr:150 cereales:100:Muesli banane:120"],
      ["porridge, 3 oeufs et une banane", "Porridge, 3 œufs, 1 banane", 590, 34, "porridge:250 oeuf:165 banane:120"],
    ],
    midi: [
      ["250 g de poulet, 300 g de riz et brocolis", "250 g de poulet, 300 g de riz cuit, brocoli", 878, 92, "poulet:250 riz:300 legumes:200:Brocolis"],
      ["2 steaks hachés, 300 g de pâtes et salade", "2 steaks hachés, 300 g de pâtes cuites, salade verte", 942, 61, "steak-hache:200 pates:300 salade:80"],
      ["250 g de boeuf, 400 g de pommes de terre et haricots verts", "250 g de steak de bœuf, 400 g de pommes de terre, haricots verts", 702, 80, "boeuf:250 pomme-de-terre:400 legumes:200:Haricots_verts"],
      ["250 g de dinde, 300 g de riz et légumes", "250 g de dinde, 300 g de riz cuit, légumes", 833, 85, "dinde:250 riz:300 legumes:200"],
    ],
    collation: [
      ["shaker de whey, une banane et 30 g d'amandes", "1 shaker de whey, 1 banane, 30 g d'amandes", 405, 31, "whey:30 banane:120 oleagineux:30:Amandes"],
      ["fromage blanc, miel et 40 g de noix", "Fromage blanc, miel, 40 g de noix", 431, 17, "fromage-blanc:150 miel:10 oleagineux:40:Noix"],
      ["2 tartines de pain complet et beurre de cacahuète", "2 tartines de pain complet, beurre de cacahuète", 357, 14, "pain-complet:70 beurre-cacahuete:30"],
      ["skyr, une banane et 30 g de noix", "1 skyr, 1 banane, 30 g de noix", 405, 20, "skyr:150 banane:120 oleagineux:30:Noix"],
    ],
    soir: [
      ["200 g de saumon, 250 g de riz et légumes", "200 g de saumon, 250 g de riz cuit, légumes", 856, 58, "saumon:200 riz:250 legumes:200"],
      ["chili con carne et 250 g de riz", "Chili con carne, 250 g de riz cuit", 742, 30, "chili:300 riz:250"],
      ["250 g de dinde, 300 g de pâtes et courgettes", "250 g de dinde, 300 g de pâtes cuites, courgettes", 843, 93, "dinde:250 pates:300 legumes:200:Courgettes"],
      ["2 steaks hachés, 350 g de pommes de terre et salade", "2 steaks hachés, 350 g de pommes de terre, salade verte", 725, 47, "steak-hache:200 pomme-de-terre:350 salade:80"],
    ],
  },
  hugo: {
    matin: [
      ["porridge, une banane et 30 g de beurre de cacahuète", "Porridge, 1 banane, 30 g de beurre de cacahuète", 552, 21, "porridge:250 banane:120 beurre-cacahuete:30"],
      ["4 oeufs, 2 tranches de pain complet et un jus d'orange", "4 œufs, 2 tranches de pain complet, jus d'orange", 562, 36, "oeuf:220 pain-complet:70 jus:200:Jus_d'orange"],
      ["skyr, 100 g de muesli et une banane", "1 skyr, 100 g de muesli, 1 banane", 625, 25, "skyr:150 cereales:100:Muesli banane:120"],
      ["100 g de flocons d'avoine, lait, une banane et 20 g d'amandes", "100 g de flocons d'avoine, lait demi-écrémé, 1 banane, 20 g d'amandes", 694, 24, "avoine:100 lait:200 banane:120 oleagineux:20:Amandes"],
    ],
    midi: [
      ["200 g de poulet, 300 g de riz et légumes", "200 g de poulet, 300 g de riz cuit, légumes", 805, 74, "poulet:200 riz:300 legumes:200"],
      ["200 g de saumon, 250 g de quinoa et brocolis", "200 g de saumon, 250 g de quinoa cuit, brocoli", 843, 65, "saumon:200 quinoa:250 legumes:200:Brocolis"],
      ["poke bowl et un yaourt grec", "1 poke bowl, 1 yaourt grec", 755, 27, "poke:400 yaourt-grec:150"],
      ["250 g de dinde, 300 g de pâtes et courgettes", "250 g de dinde, 300 g de pâtes cuites, courgettes", 843, 93, "dinde:250 pates:300 legumes:200:Courgettes"],
    ],
    collation: [
      ["une banane et 30 g d'amandes", "1 banane, 30 g d'amandes", 291, 8, "banane:120 oleagineux:30:Amandes"],
      ["shaker de whey, une banane et 20 g d'amandes", "1 shaker de whey, 1 banane, 20 g d'amandes", 343, 29, "whey:30 banane:120 oleagineux:20:Amandes"],
      ["skyr, 40 g de muesli et une banane", "1 skyr, 40 g de muesli, 1 banane", 365, 19, "skyr:150 cereales:40:Muesli banane:120"],
      ["2 galettes de riz, 20 g de beurre de cacahuète et un yaourt", "2 galettes de riz, 20 g de beurre de cacahuète, 1 yaourt", 276, 12, "galette-riz:18 beurre-cacahuete:20 yaourt:125"],
    ],
    soir: [
      ["250 g de boeuf, 350 g de pommes de terre et haricots verts", "250 g de steak de bœuf, 350 g de pommes de terre, haricots verts", 662, 79, "boeuf:250 pomme-de-terre:350 legumes:200:Haricots_verts"],
      ["omelette 4 oeufs, 300 g de patate douce et salade", "4 œufs, 300 g de patate douce, salade verte", 556, 34, "oeuf:220 patate-douce:300 salade:80"],
      ["200 g de poulet, 300 g de pâtes et légumes", "200 g de poulet, 300 g de pâtes cuites, légumes", 841, 84, "poulet:200 pates:300 legumes:200"],
      ["250 g de cabillaud, 300 g de riz et légumes", "250 g de cabillaud, 300 g de riz cuit, légumes", 773, 72, "poisson-blanc:250:Cabillaud riz:300 legumes:200"],
    ],
  },
  paul: {
    matin: [
      ["2 oeufs, 3 tranches de pain complet et un café", "2 œufs, 3 tranches de pain complet, 1 café", 403, 24, "oeuf:110 pain-complet:105 cafe:60"],
      ["fromage blanc, 60 g de flocons d'avoine et une banane", "Fromage blanc, 60 g de flocons d'avoine, 1 banane", 441, 19, "fromage-blanc:150 avoine:60 banane:120"],
      ["yaourt grec, 60 g de muesli et un kiwi", "1 yaourt grec, 60 g de muesli, 1 kiwi", 461, 11, "yaourt-grec:150 cereales:60:Muesli kiwi:75"],
      ["3 tranches de pain complet, 20 g de beurre de cacahuète et une banane", "3 tranches de pain complet, 20 g de beurre de cacahuète, 1 banane", 481, 16, "pain-complet:105 beurre-cacahuete:20 banane:120"],
    ],
    midi: [
      ["200 g de poulet, 300 g de riz et légumes", "200 g de poulet, 300 g de riz cuit, légumes", 805, 74, "poulet:200 riz:300 legumes:200"],
      ["salade de lentilles, thon, tomates et 2 tranches de pain", "Lentilles cuites, thon au naturel, 2 tomates, 2 tranches de pain", 605, 54, "lentilles:200 thon:100 tomate:240 pain:60"],
      ["200 g de cabillaud, 400 g de pommes de terre et haricots verts", "200 g de cabillaud, 400 g de pommes de terre, haricots verts", 582, 58, "poisson-blanc:200:Cabillaud pomme-de-terre:400 legumes:200:Haricots_verts"],
      ["steak, 250 g de pâtes et salade", "Steak de bœuf, 250 g de pâtes cuites, salade verte", 621, 59, "boeuf:150 pates:250 salade:80"],
    ],
    collation: [
      ["une pomme et 30 g d'amandes", "1 pomme, 30 g d'amandes", 262, 7, "pomme:150 oleagineux:30:Amandes"],
      ["skyr, fruits rouges et 30 g de muesli", "1 skyr, fruits rouges, 30 g de muesli", 274, 18, "skyr:150 fruits-rouges:125 cereales:30:Muesli"],
      ["un yaourt, une banane et 20 g de noix", "1 yaourt, 1 banane, 20 g de noix", 326, 9, "yaourt:125 banane:120 oleagineux:20:Noix"],
    ],
    soir: [
      ["soupe de légumes, 3 tranches de pain complet et 3 oeufs", "Soupe de légumes, 3 tranches de pain complet, 3 œufs", 597, 35, "soupe:300 pain-complet:105 oeuf:165"],
      ["200 g de dinde, 250 g de quinoa et légumes", "200 g de dinde, 250 g de quinoa cuit, légumes", 679, 73, "dinde:200 quinoa:250 legumes:200"],
      ["omelette 3 oeufs, salade et 3 tranches de pain complet", "3 œufs, salade verte, 3 tranches de pain complet", 488, 32, "oeuf:165 salade:80 pain-complet:105"],
      ["chili con carne et 200 g de riz", "Chili con carne, 200 g de riz cuit", 664, 28, "chili:300 riz:200"],
    ],
  },
};
