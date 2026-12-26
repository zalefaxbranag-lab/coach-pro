// @ts-check
/**
 * L'espace Nutrition, en questions : la photo du plat, ce qu'elle vaut, la journée type, changer un aliment, ce qu'il reste, les suivis,
 * se passer des chiffres. Lus avant les autres sujets (faq-more.js) : « prendre mon plat en photo » n'est pas « on me demande des photos ».
 * Mêmes interdits que faq.js. Sans chiffres, ou quand un chiffre n'aiderait pas (`careful`) : aucune calorie dans la réponse.
 */
import { num, plural } from "../lib/format.js";
import { any, r, say, tell } from "./faq-kit.js";

/** @typedef {import("./faq.js").Who} Who */
/** @typedef {import("./faq-kit.js").More} More */

const DISH = "(?:assiettes?|repas|plats?|gamelle|aliments?|nourriture|bouffe|ce que (?:je |j'ai )?mange\\w*)";
const LABEL = "(?:etiquettes?|emballages?|paquets?|tableaux?|valeurs nutritionnelles?|produits?)";
/** Les aliments qu'on veut changer, tels qu'on les écrit. */
const FOOD = "(?:riz|pates|pain|semoule|quinoa|boulgour|pommes? de terre|patates?|feculents|poulet|dinde|viandes?|boeuf|steak|jambon|porc|poissons?|saumon|thon|cabillaud|oeufs?|omelette|tofu|lentilles|pois chiches|haricots|avoine|flocons|muesli|granola|cereales|porridge|yaourts?|skyr|fromages?(?: blanc)?|laitages|lait|beurre|huile|avocat|amandes|noix|bananes?|pommes?|fruits?|legumes?|brocolis?|courgettes?|epinards|champignons|concombres?|tomates?|carottes?|salade|whey)";
/** Ce qui se suit d'un toucher, chaque jour. */
const TRACK = "(?:eau|verres?|cafes?|thes?|complements?|creatine|vitamines?|magnesium|omega\\w*|legumes?|fruits?|alcool|bieres?|cigarettes?|clopes?|vapot\\w*|sucreries|grignotages?|humeur|stress|lecture|etirements?|meditation|mes pas|nombre de pas)";

/** L'app affiche-t-elle des nombres à cette personne ? @param {Who} a */
const numbers = a => !a.careful && !!a.c.food && a.c.food.mode !== "habitudes";
/** L'onglet n'est pas là : où le rallumer. @param {Who} a @returns {import("./faq.js").Said} */
const off = a => ({ t: say("L'onglet « Nutrition » est coupé chez toi.", a.coach ? `Dis à ${a.coach} que tu aimerais l'avoir : ça se rallume d'un toucher.` : "Pour le rallumer : Moi, « Mon profil », puis « Tes repas »."), go: a.coach ? undefined : "profil", toCoach: !!a.coach });

/** @type {More[]} */
export const PLATE = [
  { id: "photorepasvoit", re: any(r`\bphotos?\b.*\b(?:repas|plats?|assiettes?|gamelle|ce que je mange)\b`), not: /\b(?:oblige\w*|dois|faut|collegues?|cantine|comment|fiables?|calories)\b|^(?!.*\b(?:qui|coach|vont|va|envoy\w*|gard\w*|stock\w*|partag\w*|privee?s?|voi\w*|regard\w*)\b)/,
    say: a => (!a.c.food ? off(a) : { t: say(
      !a.coach ? "Personne d'autre que toi ne les voit." : a.away ? "Dans cette démo, rien ne part de ce téléphone." : a.c.seen && a.c.seen.nutrition === true ? `${a.coach} voit tes repas et leurs photos, et personne d'autre. Tu coupes ça quand tu veux : « Nutrition », puis « Mes réglages ».` : `Personne, pas même ${a.coach} : tes repas ne sont pas partagés. Pour les lui montrer : « Nutrition », puis « Mes réglages ».`,
      "L'IA lit chaque photo une fois, pour y trouver les aliments. Elle est aux États-Unis (Anthropic), qui peut garder la photo jusqu'à 30 jours, sans s'en servir pour apprendre."), go: "repas" }) },
  { id: "codebarres", re: any(r`\bcodes? ?-?barres?\b`, r`\byuka\b`, r`\bscan\w*\b.*\b${LABEL}\b`, r`\b(?:photo\w*|lire|lit)\b.*\b(?:etiquettes?|l?emballages?|tableau (?:des|de) valeurs|valeurs nutritionnelles?)\b`, r`\b(?:etiquettes?|emballages?|valeurs nutritionnelles?)\b.*\b(?:photos?|photographi\w*)\b`),
    say: a => (!a.c.food ? off(a) : { t: "Pas de code-barres ici, mais mieux : prends en photo le tableau des valeurs, au dos du paquet. L'app le lit, et tu règles la quantité que tu as mangée. Dans l'onglet « Nutrition », c'est le même bouton que pour ton plat.", go: "repas" }) },
  { id: "photojuste", re: any(r`^(?=.*\b(?:photos?|app\w*|ia|estimations?)\b)(?=.*\b(?:calories|repas|plats?|assiettes?|portions?|aliments?|grammes|macros)\b).*\b(?:fiables?|justes?|precise?s?|exacte?s?|vraies?|confiance|tromp\w*|fauss?e?s?|erreurs?|n'importe quoi|plante\w*)\b`,
    r`\b(?:app\w*|ia|elle|photo)\b.*\b(?:tromp\w*|plante\w*)\b.*\b(?:ma |la |une )?photo\b`, r`\b(?:calories|macros|portions?|quantites|grammes|aliments)\b.*\b(?:fiables?|justes?|exacte?s?|fauss?e?s?|pas (?:la |les )?bonnes?|tromp\w*|n'importe quoi)\b`,
    r`\b(?:corrig\w*|chang\w*|modifi\w*|ajust\w*|regler?)\b.*\b(?:portions?|quantites?|grammes)\b`), not: /\b(?:seances?|series?|charges?|programme|muscu|squats?|bouger?|corps|montre|depens\w*|brule\w*)\b/,
    say: a => (!a.c.food ? off(a) : { t: say(numbers(a) ? "C'est une estimation : en moyenne 20 % d'écart sur un plat, moins sur la journée. L'huile, le beurre et les sauces se voient mal : si l'app te pose une question là-dessus, réponds." : "Ça arrive, surtout avec les sauces et les plats mélangés.",
      "Quelque chose est faux ? Touche le repas : tu changes une portion d'un doigt, tu retires un aliment, ou tu écris « c'était du quinoa »."), go: "repas" }) },
  { id: "photoplat", re: any(r`\b(?:photos?|photographi\w*|scan\w*)\b.*\b${DISH}\b`, r`\b${DISH}\b.*\b(?:photos?|photographi\w*|scan\w*)\b`), not: /\b(?:je dois|dois-je|faut|oblige\w*|obligatoire|collegues?|cantine|regard\w*|honte|gene\w*|ose|arrive pas|progres|corps|avant apres|floue?s?)\b/,
    say: a => (!a.c.food ? off(a) : { t: say("Dans l'onglet « Nutrition », touche « Prendre mon plat en photo ». D'en haut, toute l'assiette dans le cadre :", `l'app y lit les aliments${numbers(a) ? ", les portions et les calories" : ""}, et tu corriges d'un doigt.`,
      "Une photo déjà prise ? « Mes photos ». Sans réseau, elle attend et se lit après."), go: "repas" }) },
  { id: "journeetype", re: any(r`\bjournees? types?\b`, r`\bplans? (?:de repas|alimentaires?|nutrition\w*|de nutrition|repas|dietetiques?)\b`, r`\bprogrammes? (?:alimentaires?|nutrition\w*|de repas|repas)\b`, r`\brepas (?:prevus?|types?|planifies?)\b`, r`\brepas (?:que|qu'|de) coach\b`, r`\bcoach\b.*\b(?:ecrit|fait|donne|prepare|prevu|envoye)\b.*\b(?:repas|menus?|regime|manger)\b`), not: /\b(?:saute\w*|zappe\w*|pas mange|photos?)\b/,
    say: a => {
      const f = a.c.food;
      if (!f) return off(a);
      if (f.plan) return { t: say(f.plan === "coach" && a.coach ? `Ce sont les repas que ${a.coach} t'a écrits, du matin au soir : ils sont dans l'onglet « Nutrition ».` : "Ce sont tes exemples de repas, du matin au soir : ils sont dans l'onglet « Nutrition ».",
        "Tu as mangé ce qui était prévu ? Touche le rond. Autre chose ? Ouvre le repas, puis « Autre chose » ou « Je l'ai sauté » : l'app te propose d'ajuster la suite, et rien ne bouge sans ton accord."), go: "repas" };
      if (a.careful) return { t: say("Une journée d'exemples de repas, du matin au soir. En ce moment, le mieux est de voir ça avec quelqu'un qui connaît ta situation : ton médecin ou un diététicien.", tell(a, `Dis à ${a.coach} ce qu'il te conseille.`)) };
      return { t: say("C'est une journée d'exemples de repas, à ta taille, pour ne plus te demander quoi manger. Dans « Nutrition », ouvre « Ma journée type » : l'app t'en propose une, et tu changes ce qui ne te plaît pas.", tell(a, `${a.coach} peut aussi t'en écrire une.`)), go: "journee" };
    } },
  { id: "changealiment", re: any(r`\b(?:remplac\w*|echang\w*|a la place|au lieu|par quoi|substitu\w*|equivalen\w*)\b.*\b${FOOD}\b`, r`\b${FOOD}\b.*\b(?:remplac\w*|a la place|par quoi|je mets? quoi|je prends? quoi|quoi d'autre|equivalen\w*)\b`, r`\b(?:chang\w*|remplac\w*|echang\w*)\b.*\baliments?\b`), not: /\b(?:seances?|exercices?|exos?|halteres?|barre a|machine|muscu)\b/,
    say: a => ({ t: say("Riz, pâtes, pain, semoule et pommes de terre se remplacent entre eux. Pareil pour la viande, le poisson, les œufs, le tofu et les lentilles.",
      a.c.food && a.c.food.plan && "C'est dans ta journée type ? Dans « Nutrition », ouvre le repas et touche les deux flèches à côté de l'aliment : l'app te propose l'équivalent, dans la bonne quantité.",
      a.c.food && a.c.food.plan === "coach" && tell(a, `Pour tous les jours, ta demande part à ${a.coach}.`)), go: a.c.food ? "repas" : undefined }) },
  { id: "resterepas", re: any(r`\breste\w*\b.*\b(?:calories|kcal|proteines|glucides|lipides|macros)\b`, r`\b(?:calories|kcal|proteines|glucides|lipides|macros)\b.*\breste\w*\b`, r`\bcombien (?:de (?:calories|kcal) )?(?:j'ai|ai-je|est-ce que j'ai) (?:deja |bien )?(?:mange|pris|avale)\b`, r`\bj'ai (?:deja )?(?:mange|pris) combien\b`, r`\b(?:depasse\w*|explose\w*|au-dessus)\b.*\b(?:calories|macros|repere|objectif calorique)\b`), not: /\b(?:brule\w*|depens\w*|montre|seance)\b/,
    say: a => {
      const f = a.c.food;
      if (!f) return off(a);
      if (!numbers(a)) return { t: say("Ici, rien ne se compte : tu manges à ta faim, à des heures régulières, et tes repas te suffisent.", "Ta semaine se lit dans « Nutrition », « Ma semaine »."), go: "repas" };
      if (f.mode === "calories") return { t: say(f.eaten ? `Tu as noté environ ${num(f.eaten, 0)} kcal aujourd'hui.` : "Tu n'as rien noté aujourd'hui, pour l'instant.", "Avec ce que tu as choisi, l'app compte ta journée et la moyenne de ta semaine, jamais ce qu'il reste : un jour plus haut, un jour plus bas, c'est la semaine qui compte."), go: "repas" };
      if (!f.kcal) return { t: "Il me manque deux ou trois infos pour le calculer. Dans l'onglet « Nutrition », touche « Combien te faut-il ? », tout en haut.", go: "repas" };
      if (f.over) return { t: `Tu as atteint ton repère du jour. Rien à rattraper et rien à sauter : mange à ta faim ce soir, c'est la moyenne de la semaine qui compte.`, go: "repas" };
      if (!f.meals) return { t: `Tout ton repère : environ ${num(f.kcal, 0)} kcal${f.protein ? ` et ${num(f.protein, 0)} g de protéines` : ""}. Rien n'est noté aujourd'hui, pour l'instant. Une photo de ton prochain plat, et le reste se calcule tout seul.`, go: "repas" };
      return { t: say(`Il te reste environ ${num(f.left || 0, 0)} kcal${f.leftProtein ? ` et ${num(f.leftProtein, 0)} g de protéines` : ""} aujourd'hui, d'après ${plural(f.meals, "repas noté", "repas notés")}.`, "C'est un repère, pas un devoir. Pas d'idée ? « Idées de repas », dans « Nutrition », en propose à cette taille."), go: "idees" };
    } },
  { id: "sanschiffres", re: any(r`\b(?:veux|voudrais|aimerais|envie|prefere\w*)\b.*\b(?:pas|plus|sans)\b.*\b(?:calories|macros|kcal|chiffres)\b`, r`\b(?:enlev\w*|cach\w*|retir\w*|desactiv\w*|masqu\w*|supprim\w*|coup(?:er|e))\b.*\b(?:calories|macros|kcal|chiffres|nutrition)\b`, r`\b(?:calories|macros|kcal|chiffres)\b.*\b(?:angoiss\w*|stress\w*|m?obsed\w*|obsession\w*|rend\w* (?:fou|folle)|deprim\w*)\b`), not: /\b(?:poids|balance|pese\w*|charges?|musculation)\b/,
    say: a => (!a.c.food ? off(a) : { t: say(a.c.food.mode === "habitudes" ? "C'est déjà le cas : tes repas se notent sans aucun nombre." : "Dans l'onglet « Nutrition », ouvre « Mes réglages », puis « Sans chiffres » : tes repas restent, les nombres disparaissent.",
      "Tu changes d'avis quand tu veux, et « Couper la nutrition » enlève l'onglet.", /\b(?:angoiss\w*|m?obsed\w*|obsession\w*|deprim\w*)\b/.test(a.all) && "Et si manger te préoccupe souvent, parles-en à un professionnel de santé : ça se comprend, et ça s'aide."), go: "reglerepas" }) },
  { id: "suivis", re: any(r`\b(?:suivre|suivis?|traqu\w*|track\w*|compter|noter|cocher|enregistrer)\b.*\b${TRACK}\b`, r`\b(?:ajouter|creer|nouveaux?|autres?|personnalise\w*)\b.*\bsuivis?\b(?! (?:de coach|avec))`, r`\b${TRACK}\b.*\b(?:suivre|traqu\w*|track\w*|cocher|noter|enregistrer)\b`), not: /\b(?:repas|combien|a quoi|pourquoi|oubli\w*|photos?|seances?|series?|arret\w*|douleurs?|forme|journee type)\b/,
    say: a => (!a.c.food ? off(a) : { t: say("Dans l'onglet « Nutrition », sous « Mes suivis » : choisis ce que tu veux suivre, l'eau, les légumes, le café, un complément, ou ton idée à toi avec « Autre chose ». Ensuite, un toucher par jour suffit.", tell(a, `Coche « Juste pour moi » en le créant, et ${a.coach} ne le verra pas.`)), go: "suivis" }) },
  { id: "pointsrepas", re: any(r`\bpoints?\b.*\b(?:repas|mange\w*|nutrition|eau|plats?|aliments?)\b`, r`\b(?:repas|mange\w*|nutrition|plats?)\b.*\bpoints?\b`), not: /\b(?:a point|point de cote|mise au point|points? (?:faibles?|forts?))\b/,
    say: a => (!a.c.food ? off(a) : { t: "Oui : chaque repas noté rapporte des points, trois par jour au plus, et tes suivis aussi. Jamais pour avoir moins mangé : une part de gâteau notée compte autant qu'une salade.", go: "repas" }) },
];
