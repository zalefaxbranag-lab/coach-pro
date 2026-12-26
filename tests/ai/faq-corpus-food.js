// L'espace Nutrition, demandé comme on le demande vraiment (src/ai/faq-food.js). Au moins trois façons par sujet.

/** @type {Record<string, string[]>} */
export const ASKED_FOOD = {
  photoplat: ["je peux prendre mon plat en photo ?", "comment marche la photo du repas ?", "comment je prends mon assiette en photo", "je peux scanner mon assiette ?", "la photo du plat elle fait quoi ?", "ça marche avec une photo de ce que je mange ?"],
  photojuste: ["la photo elle se trompe pas sur les calories ?", "les calories sont justes ?", "l'app s'est trompée sur ma photo", "comment corriger une portion ?", "les quantités sont fausses", "l'appli s'est plantée dans les aliments", "je peux modifier les grammes ?"],
  codebarres: ["je peux scanner un code-barres ?", "ça lit les étiquettes en photo ?", "je peux scanner une étiquette ?", "y a un scan de code barre pour les produits ?", "photo de l'emballage ça marche ?"],
  photorepasvoit: ["qui voit mes photos de repas ?", "Léa voit mes photos de plats ?", "mes photos de repas elles vont où ?", "les photos de mes repas sont envoyées à qui ?"],
  journeetype: ["c'est quoi ma journée type ?", "où est mon plan de repas ?", "où sont les repas que Léa m'a écrits ?", "je peux avoir un plan alimentaire ?", "Léa m'a fait un menu, il est où ?", "comment avoir une journée type ?"],
  changealiment: ["je peux remplacer le riz ?", "j'aime pas les flocons d'avoine, je mets quoi à la place ?", "par quoi remplacer les œufs ?", "j'ai pas de poulet je mets quoi à la place ?", "je peux échanger un aliment ?", "des pâtes à la place du riz ça change quoi ?"],
  resterepas: ["il me reste combien de calories ?", "combien de protéines il me reste ?", "j'ai mangé combien de calories aujourd'hui ?", "combien j'ai mangé de calories ?", "j'ai dépassé mes calories", "il me reste quoi comme macros ?"],
  sanschiffres: ["je veux pas voir les calories", "comment enlever les calories ?", "comment cacher les calories ?", "les calories ça me stresse", "je veux plus voir les chiffres", "comment désactiver la nutrition ?", "les calories ça m'obsède"],
  suivis: ["comment suivre mon eau ?", "je peux suivre mes compléments ?", "comment ajouter un suivi ?", "je veux traquer mon café", "on peut suivre ses clopes ici ?", "je voudrais cocher ma créatine chaque jour"],
  pointsrepas: ["je gagne des points pour mes repas ?", "ça rapporte des points de noter ce que je mange ?", "les repas ça donne combien de points ?"],
};
