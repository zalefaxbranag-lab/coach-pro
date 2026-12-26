// @ts-check
/**
 * Les repas racontés de la démo : une journée type écrite par le coach, des photos, un repas souvent sauté, des suivis. Le reste des repas
 * vient du hasard à graine (meals.js).
 * Les photos (src/demo/plats) sont de vrais plats, tirés de « Nutrition5k » (Google Research, CC BY 4.0), recadrés ; les aliments et les
 * grammes sont ceux que l'app a lus sur ces images-là, sans retouche. La source est citée dans les mentions.
 */

/** @typedef {[name:string, g:number, kcal:number, protein:number, carbs:number, fat:number, group:string]} Read */
/** @type {Record<string, { label:string, sure:'haute'|'moyenne'|'basse', foods:Read[] }>} */
export const PHOTOS = {
  brunch: { label: "Œufs brouillés, brocoli, pommes de terre, fruits", sure: "moyenne", foods: [
    ["Œufs brouillés", 130, 202, 14.3, 2, 15.1, "proteine"],
    ["Pommes de terre rôties", 75, 86, 1.7, 14.3, 2.5, "feculent"],
    ["Brocoli rôti", 60, 36, 1.9, 2.4, 2, "legume"],
    ["Ananas frais", 85, 44, 0.4, 9.9, 0.2, "fruit"],
    ["Fraises", 55, 18, 0.4, 3.3, 0.2, "fruit"],
    ["Myrtilles", 20, 11, 0.1, 2.3, 0.1, "fruit"],
  ] },
  gratin: { label: "Pizza au fromage, légumes et roquette", sure: "moyenne", foods: [
    ["Pizza tomate et fromage", 170, 425, 18.7, 49.3, 17, "feculent"],
    ["Brocoli rôti", 70, 39, 2.1, 2.4, 2.3, "legume"],
    ["Tomates cerises rôties", 70, 31, 0.7, 2.8, 2, "legume"],
    ["Roquette et jeunes pousses", 40, 10, 1, 0.8, 0.2, "legume"],
    ["Myrtilles", 3, 2, 0, 0.3, 0, "fruit"],
  ] },
  riz: { label: "Riz épicé, haricots verts, épinards", sure: "basse", foods: [
    ["Riz jaune épicé aux légumes", 170, 255, 5.1, 45.9, 5.6, "feculent"],
    ["Haricots verts cuits, huilés", 110, 59, 2.2, 5, 3.4, "legume"],
    ["Copeaux de fromage type parmesan", 10, 40, 3.5, 0.1, 2.9, "laitage"],
    ["Pousses d'épinards crues", 25, 6, 0.7, 0.4, 0.1, "legume"],
  ] },
  fruits: { label: "Œufs brouillés, patate douce et fruits", sure: "moyenne", foods: [
    ["Œufs brouillés", 100, 149, 10.5, 1.5, 11, "proteine"],
    ["Patate douce rôtie", 90, 88, 1.6, 16.2, 1.8, "feculent"],
    ["Ananas frais", 90, 47, 0.5, 10.5, 0.2, "fruit"],
    ["Framboises", 65, 25, 0.8, 3.9, 0.4, "fruit"],
    ["Mûres", 60, 23, 0.8, 3.6, 0.3, "fruit"],
    ["Pastèque", 90, 30, 0.5, 6.6, 0.2, "fruit"],
  ] },
  poulet: { label: "Salade poulet, brocoli et épinards", sure: "moyenne", foods: [
    ["Blanc de poulet cuit", 160, 240, 46.4, 0.8, 5.6, "proteine"],
    ["Brocoli cuit", 100, 31, 3, 2.8, 0.5, "legume"],
    ["Pousses d'épinards crues", 50, 11, 1.4, 0.7, 0.2, "legume"],
  ] },
  brocolis: { label: "Viande rôtie, brocoli et salade", sure: "moyenne", foods: [
    ["Porc rôti en morceaux", 130, 267, 35.1, 0.7, 13.7, "proteine"],
    ["Poulet pané", 35, 84, 5.9, 5.3, 4.4, "proteine"],
    ["Brocoli cuit", 110, 35, 3.1, 3.3, 0.6, "legume"],
    ["Salade romaine, épinards et carotte", 70, 15, 1.3, 1.4, 0.3, "legume"],
    ["Chou-fleur", 30, 8, 0.6, 0.9, 0.1, "legume"],
  ] },
  boeuf: { label: "Viande rôtie, poulet, riz et chou-fleur", sure: "basse", foods: [
    ["Viande rouge rôtie rosée", 75, 143, 20.3, 0, 6.8, "proteine"],
    ["Poulet sauce moutarde", 80, 136, 17.6, 1.6, 6.4, "proteine"],
    ["Riz rouge au maïs", 80, 112, 2.6, 20.8, 1.8, "feculent"],
    ["Chou-fleur cuit", 140, 56, 2.8, 4.9, 2.8, "legume"],
    ["Oignons fondus", 35, 30, 0.5, 3.5, 1.5, "legume"],
    ["Pomme en lamelles", 15, 8, 0, 1.8, 0, "fruit"],
    ["Roquette", 30, 8, 0.8, 0.6, 0.2, "legume"],
  ] },
  volaille: { label: "Poulet épicé, riz et roquette", sure: "basse", foods: [
    ["Poulet épicé cuit", 130, 228, 33.8, 2.6, 9.1, "proteine"],
    ["Riz cuisiné aux épices", 130, 202, 4.6, 33.8, 5.2, "feculent"],
    ["Roquette", 45, 11, 1.2, 0.9, 0.3, "legume"],
    ["Myrtilles", 15, 9, 0.1, 1.8, 0, "fruit"],
    ["Copeaux de fromage", 6, 24, 2, 0.1, 1.7, "laitage"],
  ] },
};
/** Le fichier d'une photo de la démo, vu du reste de l'app comme n'importe quel autre. @param {string} name */
export const photoId = name => `plat:${name}`;
/** Le repas que donne une photo de la démo, lu comme par l'app. @param {string} name */
export const shotMeal = name => {
  const p = PHOTOS[name];
  return { label: p.label, sure: p.sure, blobId: photoId(name), by: /** @type {"ia"} */ ("ia"), foods: p.foods.map(([food, g, kcal, protein, carbs, fat, group]) => ({ name: food, g, kcal, protein, carbs, fat, group })) };
};
/** Un repas de la veille pris en photo plutôt qu'écrit : son rang dans la journée (0 = le premier, -1 = le dernier). @type {Record<string, { at:number, photo:string }>} */
export const SNAPS = { sarah: { at: -1, photo: "boeuf" }, ines: { at: 1, photo: "volaille" } };

/**
 * `days` : jours avant aujourd'hui, et ce que l'élève a dit : « mangé » (`plan`), « sauté » (`skip`), une photo, ou ses mots.
 * @typedef {{ at:string, plan?:string, skip?:string, photo?:string, text?:string, moment?:string, cheer?:string }} Told
 * @typedef {{ since?:number, note?:string, meals?:[id:string, moment:string, name:string, foods:string][],
 *   trackers?:{ id:string, name:string, icon:string, kind:string, unit?:string, goal?:number, max?:boolean, by:'coach'|'eleve', priv?:boolean, low:number, high:number }[],
 *   days:Record<number, Told[]> }} Story
 */
/** @type {Record<string, Story>} */
export const STORIES = {
  julie: {
    since: 19, note: "Les jours où tu rentres tard, l'omelette du soir est prête en dix minutes.",
    meals: [
      ["matin", "matin", "Porridge banane et amandes", "avoine:60 lait:200 banane:120 oleagineux:15"],
      ["midi", "midi", "Poulet, riz et haricots verts", "poulet:130 riz:200 legumes:200:Haricots_verts huile:10:Huile_d'olive"],
      ["gouter", "gouter", "Skyr, fruits rouges et miel", "skyr:200 fruits-rouges:100 miel:10"],
      ["soir", "soir", "Omelette, pommes de terre et salade", "oeuf:165 pomme-de-terre:250:Pommes_de_terre salade:60 huile:10:Huile_d'olive fromage:30"],
    ],
    trackers: [
      { id: "legumes", name: "Fruits et légumes", icon: "leaf", kind: "compte", unit: "portion", goal: 5, by: "coach", low: 2, high: 6 },
      { id: "cafe", name: "Café", icon: "coffee", kind: "compte", unit: "tasse", goal: 3, max: true, by: "eleve", low: 1, high: 4 },
    ],
    days: {
      6: [{ at: "07:50", plan: "matin" }, { at: "12:40", plan: "midi" }, { at: "17:10", skip: "gouter" }, { at: "20:30", plan: "soir" }],
      5: [{ at: "08:05", plan: "matin" }, { at: "12:55", text: "riz, dinde et courgettes", moment: "midi" }, { at: "16:40", plan: "gouter" }, { at: "20:20", plan: "soir" }],
      4: [{ at: "07:45", plan: "matin" }, { at: "20:05", photo: "riz", moment: "soir" }],
      3: [{ at: "08:20", photo: "fruits", moment: "matin", cheer: "Quelles couleurs !" }, { at: "12:35", plan: "midi" }, { at: "17:00", skip: "gouter" }, { at: "20:15", plan: "soir" }],
      2: [{ at: "09:10", plan: "matin" }, { at: "13:05", plan: "midi" }, { at: "18:00", skip: "gouter" }, { at: "20:45", photo: "gratin", moment: "soir" }],
      1: [{ at: "09:00", plan: "matin" }, { at: "12:50", photo: "brunch", moment: "midi" }, { at: "16:30", plan: "gouter" }, { at: "20:10", plan: "soir" }],
    },
  },
  camille: {
    days: {
      2: [{ at: "08:00", text: "yaourt grec et banane", moment: "matin" }, { at: "12:30", photo: "poulet", moment: "midi" }, { at: "20:00", text: "pâtes bolognaise", moment: "soir" }],
      1: [{ at: "09:15", text: "flocons d'avoine, lait et banane", moment: "matin" }, { at: "13:00", text: "saumon, patate douce et haricots verts", moment: "midi" }, { at: "19:50", photo: "brocolis", moment: "soir" }],
    },
  },
};
