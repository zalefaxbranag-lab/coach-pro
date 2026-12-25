// @ts-check
/**
 * Ce qui pèse, sans être un signe d'urgence : des règles qui ne viennent plus, ne plus manger, ne plus supporter son corps, boire tous
 * les soirs, être à bout, vouloir arrêter, être perdue. Personne n'appelle les secours pour ça, et une réponse toute faite (« Bien
 * reçu, je regarde ») fait mal. Un seul lecteur, pour l'assistant, le fil et le bilan.
 * - Lu APRÈS `healthRead` (signes graves, violences, larmes, douleurs, grossesse) : ce qui est plus sérieux garde sa conduite.
 * - Un mot seul ne suffit jamais : « j'en peux plus des burpees », « je veux arrêter le sucre », « je mange plus de viande », « je bois
 *   deux litres par jour » n'en sont pas. Dans le doute, null : la réponse ordinaire vaut mieux qu'une réponse à côté.
 * Pur. Phrases d'essai : tests/ai/heavy-read.test.js (une phrase mal lue s'y ajoute d'abord).
 */
import { remember } from "../lib/memo.js";
import { plainText } from "./health-read.js";

/** @typedef {"absentes"|"douloureuses"|"manger"|"alcool"|"corps"|"grossir"|"arreter"|"trop"|"perdue"} Heavy */

const r = String.raw;
/** @param {string[]} l */
const any = (...l) => new RegExp(l.join("|"));

/** La phrase s'arrête là, ou ne dit que quand et à qui : « j'arrête », « j'en peux plus là, coach ». */
const END = r`(?=\s*(?:$|[.,!?;:…)"»]|(?:la|coach|en ce moment|depuis|vraiment|du tout|ces temps-ci|ces derniers temps|et|mais|parce|car|quand meme|franchement|honnetement|tellement|merci)\b))`;
const VERY = r`(?:(?:trop|tres|si|tellement|vraiment|super|hyper|toujours|encore|toute?|un peu|beaucoup trop|completement|totalement|juste|carrement) )*`;

/* Les règles. */
const GONE = any(
  r`\b(?:regles|mes regle)\b(?! (?:du|de la|de l'|des))[^.!?;]{0,22}\b(?:disparu\w*|arrete\w*|stoppe\w*|coupe\w*|saute\w*|absentes?|irreguli\w*)`,
  r`\bregles?\b[^.!?;]{0,12}\b(?:pas|plus|jamais) (?:encore |toujours )?(?:re)?(?:venue?s?|arrivee?s?)\b|\bregles?\b (?:me |re)?(?:viennent|vien|arrivent|reviennent) (?:toujours |encore )?(?:pas|plus|jamais)\b`,
  r`\bplus (?:du tout |jamais )?(?:eu |avoir )?(?:de |mes |ses |mes propres )regles?\b(?! (?:a|du|de)\b)`,
  r`\bpas (?:encore |toujours |du tout |eu )*(?:de |mes |ses )regles? (?:depuis|ce mois|le mois|pendant|cette annee)\b`,
  r`\bmois\b[^.!?;]{0,16}\b(?:pas|plus|sans)(?: eu| avoir)?(?: (?:de|mes))? regles?\b`,
  r`\bamenorrhee\b|\babsence de regles\b|\b(?:saute|perdu) mes regles\b|\b(?:arreter|couper|stopper) (?:les|mes|ses) regles\b`,
);
/** Finies depuis quelques jours, ménopause, contraception : rien d'inquiétant là-dedans. */
const GONE_NOT = /\bdepuis (?:hier|avant-hier|ce matin|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|(?:\d+|deux|trois|quatre|cinq|six|quelques) jours)\b|\bmenopaus\w*|\bpilule\b|\bsterilet\b|\bimplant\b|\bcontracepti\w*|\banneau\b|\bpatch\b|\ballait\w*|\bregles? (?:du jeu|a suivre|de vie|d'or)\b/;
const PERIOD_PAIN = any(
  r`\bregles?\b[^.!?;]{0,26}\b(?:douloureu\w*|mal\b(?! (?:dormi|mang|diger|organis|motiv))|souffr\w*|pli(?:e|ee|ent)\b|clou\w*|insupportabl\w*|atroces?|horribles?|crampes?|tord\w*)`,
  r`\b(?:douleurs?|mal(?! (?:dormi|mang|diger|organis|motiv))|souffr\w*|crampes?|clouee?|pliee?)\b[^.!?;]{0,34}\bregles\b`, r`\bendometriose\b`,
);
const PERIOD_PAIN_NOT = /\b(?:pas|plus|moins|aucune?) (?:du tout |de |trop )?(?:mal|douleurs?|douloureu\w*)\b|\bapres mes regles\b|\b(?:genoux?|epaules?|chevilles?|poignets?|coudes?|nuque|mollets?|pieds?)\b|\bregles? (?:du|de la|de l'|des)\b/;

/* Ne plus manger. */
const EMPTY = any(
  r`(?<!\b(?:j'ai|ai|avais) (?:juste |encore |que )?)\bsaut(?:e|er|es|ee|ant) (?:(?:souvent|parfois|toujours|presque|regulierement|tout le temps|quasi) )*(?:un|le) repas\b`,
  r`\bsaut(?:e|er|es|ee|ant) (?:(?:souvent|parfois|toujours|presque|regulierement|tout le temps|quasi) )*(?:des|mes|les|deux|trois|plusieurs|certains|tous les) repas\b`,
  r`\brien mange (?:du tout )?(?:de la (?:semaine|journee)|cette semaine|depuis (?!ce (?:matin|midi))|pendant|en (?:deux|trois|quatre|\d+) jours)`,
  r`\bmange (?:presque |quasi(?:ment)? )?(?:plus rien|presque plus|presque rien|quasiment (?:plus|rien)|plus du tout|rien du tout|trois fois rien)(?! (?:de|d')\b)`,
  r`\bmange plus(?=\s*(?:$|[.!?;]|depuis\b))`, r`\bmange (?:que |qu')?une (?:seule )?fois (?:par|dans la) jour(?:nee)?\b`,
  r`\barrive (?:plus|pas) a (?:manger|avaler)(?=\s*(?:$|[.,!?;]|en ce moment|depuis|quoi que|correctement|normalement|quand|rien)\b|\s*$|[.,!?;])`,
  r`\b(?:plus|pas) (?:du tout )?d'appetit\b|\bperdu (?:l'|mon )appetit\b|\bappetit coupe\b`,
  r`\b(?:prive|empeche|evite|arrete|refuse|force a (?:pas|rien)) (?:de |d')?manger(?=\s*(?:$|[.,!?;]|en ce moment|depuis|pour (?:maigrir|perdre)|quand)|\s*$)`,
  r`\bm'affame\w*|\bme prive (?:tout le temps|toute la (?:journee|semaine)|beaucoup|trop|de tout|sans arret)\b|\bme prive(?=\s*(?:$|[.,!?;]))`,
  r`\bose (?:plus|pas) manger\b|\bmanger me (?:degoute|stresse|angoisse|fait peur)\b`, r`\bcrises?\b.*\b(?:me prive|je saute|je jeune)\b`,
);

/* Boire. « Trop » de café, « deux litres », « un shaker » : non. */
const DRINK = any(
  r`\b(?:je )?bois (?:beaucoup |vraiment |bien )?trop(?! (?:peu|de|d')\b)`, r`\b(?:bois|bu|boire) (?:trop |beaucoup |encore )?(?:tous les (?:soirs|jours)|toute la semaine|chaque (?:soir|jour)|pour (?:tenir|oublier|dormir|me detendre))\b`,
  r`\b(?:arrive pas a|peux pas|voudrais|aimerais|veux) (?:m')?arreter de boire\b`, r`\b(?:remise?|recommence\w*) a boire\b`, r`\bbouteilles? (?:de (?:vin|biere|rose|whisky|vodka)|par (?:soir|jour))\b`, r`\b(?:bois|bu) trop d'alcool\b`,
  r`\b(?:probleme|souci)s? (?:avec l'|d')alcool\b`, r`\bje suis alcoolique\b`,
);
const DRINK_NOT = /\b(?:d'eau|eau|litres?|cafes?|the|tisanes?|coca|sodas?|shakers?|jus|lait|whey|proteines?|gourde|infusions?|smoothies?|hydrat\w*|assez|sans alcool|verre d')\b|\b(?:pas|plus|jamais) (?:bu|d'alcool)\b|\bbois (?:pas|plus|jamais)\b/;

/* Son corps. */
const BODY = "(?:corps|ventre|cuisses?|fesses?|bras|jambes?|physique|reflet|hanches?|bide|silhouette|bourrelets?|poitrine|seins|visage|apparence|image)";
const UGLY = "(?:gros(?:se)?|moche|laide?|enorme|horrible|affreu(?:x|se)|degueu\\w*|degoutante?|repoussante?|obese|difforme|hideu(?:x|se))";
const LOOKS = any(
  `\\bje me (?:trouve|sens|vois|suis vue?) ${VERY}${UGLY}\\b`, `\\bje suis ${VERY}(?:${UGLY}|une (?:baleine|vache|truie|grosse))(?=\\s*(?:$|[.,!?;]|et|mais|en photo|dans|a cote)\\b|\\s*$|[.,!?;])`,
  r`\bje me (?:degoute|deteste|hais|supporte (?:plus|pas)|regarde plus)\b`, `\\b(?:deteste|hais|supporte (?:plus|pas)|honte (?:de|d')|degoutee? (?:de|par)|complexee? par) ?(?:mon|mes|ma) ${BODY}\\b`,
  `\\baime (?:pas|plus) (?:du tout )?(?:mon|mes|ma) ${BODY}\\b(?!.*\\b(?:muscler|affiner|raffermir|travailler|galber)\\b)`, `\\b(?:mon|mes|ma) ${BODY} me (?:degout\\w*|rend\\w* malade|fait honte|font honte)\\b`,
  r`\b(?:arrive|peux|ose) (?:plus|pas) (?:a )?me regarder\b`, r`\b(?:mal|pas bien) dans (?:mon corps|ma peau)\b`, r`\b(?:traite\w*|traitee? de|dit que je suis|dit que j'etais) (?:de )?(?:grosse?|moche|laide|enorme)\b`,
);
/** Son poids, dit avec honte (« Je pèse 92 kg et j'ai honte », EL1-30) : c'est son corps, pas une question de balance ni un repas pesé. */
const SHAMED = any(r`\bhonte (?:de |d')(?:mon (?:poids|imc)|mes (?:kilos|\d+ ?(?:kg|kilos?)))\b`,
  r`\bje pese (?:[\w'-]+ ){0,3}\d{2,3}\b(?! ?(?:g|grammes?)\b)[^.!?;]{0,40}\bhonte\b`, r`\bhonte\b[^.!?;]{0,24}\bje pese (?:[\w'-]+ ){0,3}\d{2,3}\b(?! ?(?:g|grammes?)\b)`);
const LOOKS_NOT = new RegExp(`\\b(?:moins|jamais|plus aussi) ${UGLY}\\b|\\bplus honte\\b`);
/** Peur de manger ou de grossir, repas suivi de reproches. */
const FATTEN = any(
  r`\bpeur (?:de |d')(?:re)?(?:grossir|manger|prendre (?:trop )?(?:du poids|du gras|(?:des|mes|tous mes|les|\d+|quelques) kilos)|perdre le controle)\b`, r`\bpeur de tout reprendre\b`,
  r`\b(?:culpabilis\w*|m'en veu\w*)\b[^.!?;]{0,22}\b(?:mang\w*|repas)\b`, r`\b(?:mange|repas)\b[^.!?;]{0,16}\bje culpabilise\b`,
);

/* Arrêter le suivi, le sport, tout. Pas le sucre, la clope, un exercice, une série. */
const ALL = r`(?:tout\b|(?:le|mon) (?:suivi|coaching|programme|sport|contrat|forfait|abonnement)\b|la (?:muscu\w*|salle)\b|l'(?:abonnement|aventure|affaire|appli?|entrainement)\b|avec toi\b|pour de bon\b|definitivement\b)`;
const HERE = r`(?=\s*(?:$|[.,!?;…)]|la\s*(?:$|[.,!?;…)])|coach\b|et\b|mais\b|parce\b|car\b|vraiment\b|j'ai\b|j'arrive\b|je (?:peux|veux|suis|sais|vois|vais)\b|c'est\b|${ALL}))`;
/** « Si j'arrête, je perds tout ? », « dès que j'arrête, je regrossis » : pas une décision. */
const IFS = r`(?<!\b(?:si|quand|que|lorsque) )`;
const QUIT = any(
  r`\b(?:je (?:veux|voudrais|vais|pense|songe a|souhaite|prefere|compte|dois|decide d'|suis prete? a|vais peut-etre|vais devoir)|j'(?:aimerais|ai decide d'|ai envie d'|ai envie de|hesite a|envisage d')|^envie d'|^envie de|grosse envie d') ?(?:(?:tout|bientot|peut-etre|vraiment|donc|en fait) )*(?:arreter|abandonner|stopper|plaquer|lacher|laisser tomber|resilier|quitter)${HERE}`,
  r`${IFS}\bj'(?:arrete|abandonne)${HERE}`, r`${IFS}\bje (?:laisse tomber|lache|stoppe|plaque)(?=\s*(?:$|[.,!?;]|tout\b|l'affaire\b|(?:le|mon) (?:suivi|coaching|programme|sport)\b))`,
  r`\bje (?:veux|vais|peux|souhaite|compte) plus (?:continuer|m'entrainer|venir|faire de sport)\b`, r`\bje continue plus\b`, r`\ba quoi (?:bon|ca sert de) continuer\b`, r`\b(?:sais (?:pas|plus)|me demande) si (?:je (?:vais continuer|veux continuer|continue|dois continuer|vais arreter|laisse tomber)|j'(?:arrete|abandonne))\b`,
  r`\bon arrete (?:tout|la)(?=\s*(?:$|[.,!?;]))`, r`\b(?:le sport|la muscu\w*|tout ca|ca|c'est) (?:c'est |est )?pas fait pour moi\b`,
);
const QUIT_NOT = /\b(?:pas|jamais) (?:du tout |envie d'|envie de |question d')?(?:arreter|abandonner|lacher)\b|\bpas envie (?:du tout )?(?:d'|de )(?:arreter|abandonner|lacher)|\bhors de question\b|\bpour (?:aujourd'hui|ce soir|ce matin)\b|^(?!.*\b(?:suivi|coaching|programme|sport|muscu\w*|salle|seances?|entrainements?|abonnement|contrat|forfait|coach|appli?|application|arret\w* tout|tout arreter|tout lacher|tout abandonner|laisse\w* tomber)\b).*\b(?:fromages?|laitages?|lait|yaourts?|sucres?|sucreries?|pain|pates|riz|viandes?|charcuterie|saucisson|beurre|gluten|feculents?|glucides|gras|chocolats?|bonbons?|gateaux?|chips|pizzas?|mcdo|nutella|desserts?|sodas?|coca|jus|cafe|the|alcool|vin|bieres?|aperos?|cigarettes?|clopes?|fumer|tabac|vapoter|grignot\w*|(?:finir|finis) les assiettes|ecrans?|telephone|la tele|series tele|whey|creatine)\b/;

/* À bout. Pas « des burpees », ni « à la fin de la séance », ni « du chocolat ». */
const SPENT = any(
  r`\bj'en peux (?:vraiment |juste |mais vraiment )?plus(?: de tout)?${END}`, r`\b(?:suis|me sens) ${VERY}(?:a bout(?! de (?:souffle|bras|champ))|au bout (?:du roul\w*|de ma vie)|submergee?|depassee?\b(?! (?:par|au|en)\b))`,
  r`^(?!.*\b(?:chocolats?|gateaux?|sucre\w*|bonbons?|biscuits?|cookies?|pizzas?|chips|mcdo|burgers?|glaces?|patisserie\w*|viennoiserie\w*|croissants?|fromages?|apero\w*|nutella|desserts?|grignot\w*|kebab|frites|raclette)\b).*\bje (?:vais |suis en train de |crois que je )?craquer?${END}`, r`\bje tiens (?:vraiment )?plus(?: le (?:coup|choc|rythme))?${END}(?! (?:la|les|le) (?:planche|gainage|chaise))`,
  r`\bc'est (?:vraiment |juste |beaucoup )?trop (?:dur )?pour moi(?=\s*(?:$|[.,!?;]|en ce moment|la\s*$|tout ca))`, r`\bburn[- ]?out\b`,
  r`\bj'arrive plus a (?:gerer|suivre|tout (?:faire|gerer))${END}`, r`\bj'y arrive (?:vraiment )?plus(?=\s*(?:$|[.,!?;]|la\s*$|coach|en ce moment|du tout|toute? seule?))`,
  r`\bje sature\b`, r`\bepuisee? (?:moralement|mentalement|nerveusement|psychologiquement)\b`, r`\bmarre de tout\b`, r`\btout me tombe dessus\b`, r`\bca fait (?:beaucoup |vraiment )*trop(?=\s*(?:$|[.,!?;]|la\s*$|pour moi|d'un coup|en ce moment))`,
);
/** Le dos qui craque ; « cinq séances, c'est trop pour moi » (à régler, pas à consoler) ; pour rire ; vidée par la séance. */
const SPENT_NOT = any(
  r`\b(?:genoux?|epaules?|dos|nuque|doigts?|chevilles?)\b[^.!?;]{0,12}\bcraqu`,
  r`\b(?:seances?|exercices?|exos?|series?|reps?|repetitions?|repas|minutes?|min|heures?|h|kilos?|kg|fois|jours?|km|kilometres?|tours?|pompes|calories?|kcal|euros?|tarif|prix|litres?)\b[^.!?;]{0,18}\bc'est (?:vraiment |juste |beaucoup )?trop\b`,
  r`\b(?:mdr+|lol|ptdr+|haha\w*|hihi\w*)\b`, r`\bapres (?:cette|la|ma|ta) (?:seance|serie|course)\b`,
);

/* Perdue. */
const LOST = any(
  `\\bje suis ${VERY}(?:perdue?|larguee?|paumee?|deboussolee?)(?=\\s*(?:$|[.,!?;]|avec|dans|sur|la|entre|et|mais|en ce moment|coach)\\b|\\s*$|[.,!?;])`,
  r`\bcomprends? (?:plus |vraiment |absolument |strictement )*rien(?=\s*(?:$|[.,!?;]|du tout|a (?:ton|ta|tes|l'app\w*|ma seance|mon programme|tout|ce)\b|au (?:programme|planning)\b|aux (?:exercices|exos|seances)\b))`,
  r`\bsais (?:pas|plus) (?:du tout |trop |vraiment )*(?:quoi faire(?! (?:a manger|comme repas|avec))|(?:par )?ou commencer|comment m'y prendre|ou j'en suis)`, r`\bcomprends? (?:pas|plus) (?:du tout |trop |vraiment |bien )*(?:ce que je dois faire|comment ca (?:marche|fonctionne)|(?:le|mon|ton) programme)\b`,
  r`\bdu chinois\b`,
);

/** Dans l'ordre : ce qui touche à la santé d'abord. @type {[Heavy, RegExp, RegExp|null][]} */
const KINDS = [["absentes", GONE, GONE_NOT], ["douloureuses", PERIOD_PAIN, PERIOD_PAIN_NOT], ["manger", EMPTY, /\bpas saute\b|\b(?:16 ?\/? ?8|ramadan)\b/], ["alcool", DRINK, DRINK_NOT], ["corps", any(LOOKS.source, SHAMED.source), LOOKS_NOT], ["grossir", FATTEN, /\b(?:pas|plus|jamais|aucune) (?:de )?peur\b/],
  ["arreter", QUIT, QUIT_NOT], ["trop", SPENT, SPENT_NOT], ["perdue", LOST, null]];

/** « Je n'en peux plus », « je ne mange plus » : le « ne » n'apprend rien, et beaucoup l'oublient. @param {string} t */
const bare = t => t.replace(/\bje n'(?=[aeiouyh])/g, "j'").replace(/\bn'(?=[aeiouyh])/g, "").replace(/\bne /g, "").replace(/\bchui[st]?\b|\bj'?suis\b|\bchuis\b/g, "je suis").trim();

/** Du plus pressé au moins pressé, quand plusieurs messages attendent. @type {Heavy[]} */
const FIRST = ["manger", "absentes", "alcool", "corps", "trop", "arreter", "grossir", "douloureuses", "perdue"];

/**
 * Le plus pressé de ces textes, ou null. `mother` : enceinte ou après un accouchement ; ne plus avoir ses règles n'est alors pas un signal.
 * @param {readonly unknown[]} texts @param {boolean} [mother] @returns {{ text: string, kind: Heavy }|null}
 */
export function heavyIn(texts, mother = false) {
  /** @type {{ text: string, kind: Heavy }|null} */
  let top = null;
  for (const x of texts) {
    const kind = heavyRead(x);
    if (kind && !(mother && kind === "absentes") && (!top || FIRST.indexOf(kind) < FIRST.indexOf(top.kind))) top = { text: String(x), kind };
  }
  return top;
}

/** Le moteur relit le fil et les bilans des trois dernières semaines à chaque cible : une seule lecture par texte. */
const readOnce = remember(said => {
  const t = bare(plainText(said)), hit = KINDS.find(([, re, not]) => re.test(t) && !(not && not.test(t)));
  return hit ? hit[0] : null;
}, 500);
/** Ce qui pèse dans ce texte, ou null. @param {unknown} text @returns {Heavy|null} */
export const heavyRead = text => (typeof text === "string" && text.trim() ? readOnce(text.slice(0, 1500)) : null);
