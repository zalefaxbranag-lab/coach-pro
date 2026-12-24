// @ts-check
/**
 * « Ce qui a été dur » : ce que l'élève écrit dans son bilan, et la réponse prête du coach, à la suite de « Tu m'as écrit « … » ».
 * - Un sujet par difficulté courante, le premier lu répond. Rien de sûr : « dis-m'en un peu plus », jamais une réponse à côté.
 * - « Rien », « RAS », « tout allait bien » : aucune difficulté, donc rien à y répondre.
 * - Deux tournures par sujet, une semaine sur deux : la même difficulté deux semaines de suite n'a jamais la même réponse.
 * - Un bouton n'est cité que si cet élève l'a sous la main (`How`) : en présentiel, la séance se fait à deux.
 * - Ni avis médical, ni décision à la place du coach : ce qu'il a validé se dit juste après.
 * Lus avant, ailleurs : les signes et les peurs (`healthRead`), ce qui pèse (`heavyRead`, heavy-replies.js) et les douleurs, dont les
 * réponses sont dans pain-replies.js. Pur : aucune horloge.
 */
import { remember } from "../lib/memo.js";
import { plainAsk } from "./asks-day.js";
import { lacksTime } from "./short-ask.js";
import { healthRead, painIn, plainText } from "../ai/health-read.js";
import { exerciseSaid } from "../domain/exercises.js";

/**
 * Ce qui change la réponse. `solo` : il s'entraîne sans son coach à côté, avec les boutons de son app ; `short` : la version courte
 * existe pour lui ; `careful` : une raison de prudence sur l'alimentation ou le poids (grossesse, moins de 18 ans, rapport difficile à
 * la nourriture, poids déjà bas) : ni conseil de repas, ni un mot sur la balance.
 * @typedef {{ solo: boolean, short: boolean, careful: boolean }} How
 */

const ZONE = "(?:genoux?|dos|epaules?|hanches?|chevilles?|poignets?|nuque|mollets?|coudes?|lombaires?|trapezes?|tendons?)";
/** Une zone nommée sans parler d'elle comme d'une gêne : « le travail du dos », « garder le dos droit », « la séance épaules ». */
const ZONE_ASIDE = new RegExp(`\\b(?:travail\\w*|exercices?|exos?|seances?|jours?|muscl\\w*|renforc\\w*|machines?|etir\\w*|developp\\w*|tirage|extensions?|sentir|contracter|positions?|placements?|postures?|tenue) (?:\\w+ |d'|l'|a l')*${ZONE}|\\bdos (?:droit|plat|rond|bien)`);
const ZONE_NAMED = new RegExp(`\\b${ZONE}\\b`);
const TIRES = /\b(?:ca|qui|me|m'a|a|ont) (?:un peu |encore |toujours |bien )?tir(?:e|ent|ait|aient|aille|aillent|aillait|e)\b|\btiraillement/;

/** Aucune difficulté, dite telle quelle : le texte entier, pas un bout de phrase (« rien de facile »). */
const NOTHING = new RegExp("^(?:(?:euh|bah|ben|bon|alors|non|franchement|honnetement|vraiment|rien|cette semaine|pour (?:moi|une fois)|(?:je (?:ne )?)?(?:vois|sais) pas|a vrai dire)[ ,.!:]+)*"
  + "(?:rien(?: (?:du tout|a (?:signaler|dire|declarer|redire)|(?:de|d') ?(?:tres |trop |vraiment |si )?(?:special|particulier|dur|difficile|complique|grave|notable|insurmontable|mechant)|ne m'a (?:paru|semble) (?:trop )?(?:dur|difficile)))?|r ?\\.? ?a ?\\.? ?s ?\\.?"
  + "|aucune?s?(?: (?:difficultes?|soucis?|problemes?|chose|points?)(?: particuliere?s?)?)?|pas (?:eu )?(?:de |d')(?:grosses? |vraie? )?(?:difficultes?|soucis?|problemes?)(?: particuliere?s?)?|pas grand[- ]?chose|nada|neant|non"
  + "|(?:tout|ca|c'|la semaine|les seances)(?: s')? ?(?:va|allait|alle|allee?s?|est|sont|etait|etaient|a ete|ont ete|roule|roulait|passe)?(?: (?:tres|super|trop|plutot|vraiment|bien|alle|passe\\w*|ete|facile|nickel|parfait|ok|top|impec\\w*|cool))+|(?:tout |ca )(?:va|a ete|roule|roulait|allait|ok)|rien (?:n'etait|n'a ete|n'est|etait|ne m'a paru) (?:trop |vraiment |si )?(?:dur|difficile|complique)|(?:tres |super |plutot |trop )?bien"
  + "|(?:une )?(?:super|bonne|belle|tres bonne|excellente|chouette) semaine|semaine (?:tres |plutot |super )?(?:facile|tranquille|top|nickel|parfaite|cool|sans souci)"
  + "|nickel|parfait|top|impec\\w*|tranquille|facile|easy|/|-+|0|x)(?:[ ,]+(?:cette semaine|merci|coach|pour (?:l'instant|le moment|une fois)|a part ca|du tout))*[ .!)…]*$");

/** Le sujet d'une difficulté, dans l'ordre. Le plus précis d'abord : « le stress au travail » avant « le travail ». @type {[string, RegExp][]} */
const TOPICS = [
  ["repos", /\btemps de (?:repos|recup\w*|pause)\b|\benchain\w*\b.{0,16}\b(?:exercices?|exos?|series?)\b|\b(?:repos|recup\w*|pauses?) (?:entre|trop|plus|tres|un peu|assez)\b|\bminuteur\b/],
  ["choisir", /\b(?:quel(?:le)?s?|bon(?:ne)?s?|choisir|trouver|savoir|mettre|doser)\b[^.!?;]{0,20}\b(?:poids|charges?)\b|\bbarre a vide\b/],
  ["materiel", /\b(?:manque\w*|pas|plus|sans) (?:de |d')?(?:assez de |bon )?(?:materiel|equipement|halteres?|barre|machines?|bandes?|elastiques?|banc|poids a la maison)\b/],
  ["lourdes", /\bjambes? (?:[\w']+ ){0,3}lourde/],
  ["charges", /\bpoids du sac\b|\b(?:charges?|poids|halteres?|barres?|kilos)\b[^.!?;]{0,24}\b(?:lourd|eleve|dur|haut)\w*|\b(?:trop|plus|tres|bien|super) lourd\w*|\b(?:la|les|ma|mes|des) charges?\b(?! (?:de|au) (?:travail|boulot|taf)| mentale)|\bpoids (?:au|aux|a la|sur|de la|du (?:squat|dev\w*|soulev\w*|rowing|hip\w*)|de travail|utilise\w*)\b/],
  ["stress", /\bstress\w*|\bla pression\b|\bangoiss\w*|\banxi\w*|\bcharge mentale\b|\btout gerer\b|\bgerer tout\b|\bsurmen\w*/],
  ["silence", /\b(?:tu|vous) (?:me |m'|ne |n'|nous )*(?:(?:as|avez) )?(?:toujours |encore )?(?:pas |jamais |rien |plus )*(?:repond\w*|lis|lu|lisez)\b(?=.*)(?<=\b(?:pas|jamais|rien|plus)\b.*)|\b(?:repond\w*|repons\w*) (?:pas|jamais|plus|tard|trop tard)\b|\bpas (?:eu )?(?:de |ta |votre )?(?:reponses?|nouvelles? de toi)\b|\bsans (?:reponse|nouvelles? de toi)\b|\bpersonne (?:ne |me )*repond\b/],
  ["deteste", /\b(?:deteste\w*|horreur|hais|supporte (?:pas|plus)|aime (?:pas|plus)(?: du tout| trop)?|j'aime (?:pas|plus))\b(?=.*\b(?:exercices?|exos?|squats?|fentes?|burpees?|gainage|planche|pompes?|tractions?|abdos|cardio|corde|tapis|velo|rameur|jambes?|presse|souleve\w*|hip\w*|developpe\w*|montees?|jumping|mountain|crunch\w*|step\w*|circuit|haltere\w*|machine\w*|elliptique|seance\w*)\b)|\b(?:exercices?|exos?|squats?|fentes?|burpees?|gainage|planche|pompes?|tractions?|abdos|cardio|corde|tapis|velo|rameur|presse|circuit)\b[^.!?;]{0,20}\b(?:je deteste|j'aime (?:pas|plus)|une horreur|j'ai horreur)\b/],
  ["conjoint", /\b(?:regards?|remarques?|avis|reflexions?|commentaires?|moqueries?|jalousie)\b[^.!?;]{0,14}\b(?:mari|femme|copain|copine|conjointe?|compagnon|compagne|mec|famille|parents?|mere|pere|soeur|frere|collegues?|entourage|proches?|belle[- ]\w+|ex)\b/],
  ["entourage", /\b(?:copain|copine|mari|femme|conjointe?|amie?s?|parents?|mere|pere|famille|collegues?|entourage|proches?|on)\b[^.!?;]{0,20}\b(?:moqu|critiqu|decourag|comprend|soutien|soutenir|juge|tent)\w*|\b(?:soutien|soutenue?|solitude|entourage)\b|\b(?:me sentir|je me sens|etre|toute?) seule?\b(?! a la)/],
  ["regards", /\bregards?\b|\bjug(?:ee?|er|ent)\b|\btimid\w*|\bintimid\w*|\b(?:oser|ose pas|ose jamais|pas ose)\b|\bdevant (?:les autres|tout le monde|des gens|les gens)\b|\bmiroirs?\b|\bvestiaires?\b|\b(?:pas|mal) a l'aise\b|\blegitime\b|\bridicul\w*|\bcomplex\w*|\bse moqu\w*|\b(?:aller|entrer|rester|m'entrainer|entrainer) (?:toute? )?(?:seule? )?(?:a|dans) la (?:salle|muscu)\b|\bseule? (?:a|dans) la salle\b/],
  ["nul", /\bnulle?s?\b(?! part)|\bincapable\b|\bbonne? a rien\b|\bconfiance\b|\bpas a la hauteur\b/],
  ["ferme", /\b(?:salle|club|box|gym|piscine)\b[^.!?;]{0,14}\bferme\w*/],
  ["monde", /\b(?:pas|plus) de place\b|(?<!\btout le )\bmonde\b|\bbondee?s?\b|\baffluence\b|\bheures? de pointe\b|\battendre\b|\b(?:la|les) (?:files?|queue)\b|\bmachines?\b[^.!?;]{0,24}\b(?:prises?|occupee?s?|libres?|squattee?s?|dispo\w*)\b/],
  ["alcool", /\balcools?\b|\bapero\w*|\b(?:vins?|bieres?|cocktails?)\b|\bverres?\b(?! d'eau)/],
  ["noter", /\b(?:noter|peser|compter|suivre|calculer|remplir|saisir|ecrire|rentrer|penser a)\b[^.!?;]{0,24}\b(?:repas|aliments?|calories?|macros?|mang\w*|nourriture|proteines?|tout)\b|\b(?:calories?|macros?)\b/],
  ["fetes", /\brestau\w*|\brestos?\b|\bfetes?\b|\bnoel\b|\bnouvel an\b|\breveillon\w*|\banniv\w*|\bmariages?\b|\bbaptemes?\b|\bsoirees?\b|\binvit\w*|\brepas (?:de|en|avec la) famille\b|\bfast[- ]?foods?\b|\bmcdo\b|\braclettes?\b/],
  ["plaisir", /\bcraqu\w*\b.{0,20}\b(?:pizzas?|burgers?|kebabs?|frites|raclettes?|tacos|chips)\b|\brepas\b[^.!?;]{0,12}\bweek\w*|\bweek\w*[^.!?;]{0,24}\b(?:manger|repas|alimentation|ecarts?)\b|\becarts?\b|\bcheat\w*/],
  ["faim", /\bdeficit\b|\bfaim\b|\bfringales?\b|\bgrignot\w*|\bsucre\w*|\bchocolats?\b|\bgateaux?\b|\bbonbons?\b|\bcraqu\w*|\bgourmand\w*|\btentations?\b|\bresister\b|\benvies? (?:de (?:sucre|manger|grignoter|chocolat|sale)|alimentaires?)\b/],
  ["proteines", /\bprot(?:eines?|s|e|es)?\b/],
  ["eau", /\b(?:boire|hydrat\w*|gourde)\b|\bd'eau\b|\bl'eau\b/],
  ["legumes", /\blegumes?\b|\bfruits?\b/],
  ["constipe", /\bconstip\w*/],
  ["digestion", /\bdigestion\b|\bdiger\w*|\bballonn\w*|\b(?:ventre|bide|estomac)\b.{0,16}\b(?:gonfl|enfl)\w*|\btransit\b|\b(?:des|mes|les) gaz\b|\bremontees? acides?\b/],
  ["repas", /\brepas\b|\bmanger\b|\bmange\b|\bcuisin\w*|\baliment\w*|\bnutrition\w*|\b(?:le |mon |un )regime\b|\bdiete\b|\bmenus?\b|\bles courses\b|\bdejeuners?\b|\bdiners?\b|\bpetits?[- ]dej\w*|\bcantine\b|\bgamelles?\b/],
  ["pesee", /\b(?:me peser|pesees?)\b/],
  ["tabac", /\bfumer\b|\bclopes?\b|\bcigarettes?\b|\btabac\b|\bnicotine\b|\bvap(?:er|ot\w*|e)\b/],
  ["oubli", /\boubli\w*/],
  ["assis", /\bassise?s?\b|\bteletravail\b|\bsedentar\w*/],
  ["insomnie", /\b(?:dors|dormi|dormir|dort|nuits?)\b.{0,24}\b(?:[1-4]|une|deux|trois|quatre) ?h(?:eures?)?\b(?! (?:du matin|de plus|de moins|avant|apres))|\b(?:[1-4]|deux|trois|quatre) ?h(?:eures?)? (?:de sommeil|par nuit|la nuit|chaque nuit)\b|\binsomni\w*|\bdors (?:plus|presque (?:pas|plus))\b|\bpas dormi de la semaine\b/],
  ["sommeil", /\breveils? (?:la |en pleine |dans la |les |de )?nuits?\b|\breveillee? (?:la|les|chaque|toutes les) nuits?\b|\bsommeils?\b|\binsomni\w*|\bnuits?\b|\bdormir?\b|\bdors\b|\bendormir\b|\b(?:me |se )?coucher\b|\bcouchee? tard\b/],
  ["demenage", /\bdemenag\w*|\bcartons\b/],
  ["matin", /\b(?:lever|reveiller|reveils?|levee?s?|se leve|me leve)\b|(?<!\bfroid )\b(?:le|du|les) matins?\b|\b(?:trop |si |plus )?tot\b/],
  ["famille", /\b(?:enfants?|gosses?|gamins?|bebe|fils|filles?|famille|mari|femme|conjointe?|copaine?|copine|parents?|mere|pere)\b/],
  ["malade", /\bmalades?\b|\bgrippe\w*|\brhume\b|\bgastro\w*|\bcovid\b|\bfievre\b|\bangine\b|\bbronchite\b|\bsinusite\b|\botite\b/],
  ["regles", /\b(?:mes|les) regles\b(?! (?:du|de|d'))|^regles\b|\bmenstru\w*|\bspm\b|\bmon cycle\b/],
  ["meteo", /\b(?:froid|pluie|pleut|meteo|neige|verglas|hiver)\b|\b(?:mauvais|sale) temps\b|\btemps (?:pourri|de chien|gris|qu'il fait)\b/],
  ["chaud", /\b(?:chaleurs?|chaud|canicule)\b/],
  ["voyage", /\b(?:voyages?|vacances|deplacements?|hotels?|decalage horaire)\b/],
  ["panne", /\b(?:voiture|scooter|moto|velo) (?:\w+ )?en panne\b|\b(?:une?|la|les|des) (?:panne|greves?)\b/],
  ["trajet", /\btrajets?\b|\btransports?\b|^(?:la|le|les|une?) (?:route|metro|bus|tram|train|rer|voiture)[ .!]*$|\b(?:bouchons?|embouteillages?|se garer|me garer|parking)\b|\b(?:la salle|le club|la gym|c'est|habite|trop) (?:est )?(?:trop |tres |super |un peu )?loin\b|\bloin de (?:chez moi|la salle|tout|la maison)\b|\baller (?:jusqu'a|jusqu'au|jusque|a|au) (?:la |l')?(?:salle|club|gym|muscu\w*|piscine|parc)\b/],
  ["temps", /^(?:(?:trouver|gerer|prendre|avoir|degager|manque|manquer|peu|le|un peu|mon|du|de|assez) )*(?:de |du |le )?temps\b(?! (?:de|sous|mort|en))|\b(?:boulot|taf|job|bureau|reunions?|horaires?|rush|examens?|partiels?|concours|revisions?)\b|\b(?:le|mon|du|au|trop de|beaucoup de|gros|de) travail\b(?! (?:des?|du|sur|technique|de)\b)|^travail\b|\bcharge (?:de|au) (?:travail|boulot|taf)\b|\b(?:semaines?|journees?|mois|planning|agenda) (?:\w+ )?(?:charge|remplie?|blinde|intense)\w*\b|\b(?:rentre\w*|fini\w*|termin\w*|sors|sorti\w*) (?:tres |trop |super |si )?tard\b/],
  ["marche", /\b(?:la|ma|mes) marches?\b(?! d'escalier)|\bmarcher\b|\b(?:mes|les|nombre de|\d[\d ]* ?(?:k )?|mille) ?pas\b(?! (?:de|en))/],
  ["respirer", /\brespir\w*/],
  ["cardio", /\bcardio\b|\b(?:rythme|frequence) cardiaque\b|\bsouffle\b|\bessouffl\w*|\bcourse\b|\bcourir\b|\bfooting\b|\bjogging\b|\bvelo\b|\brameur\b|\belliptique\b|\btapis\b|\bhiit\b|\bfractionne\w*|\bintervalles?\b|\bendurance\b|\bnager\b|\bnatation\b/],
  ["etirements", /\betir\w*|\btoucher (?:mes|les) (?:pieds?|orteils?)\b|\bsouplesse\b|\bmobilite\b|\bassoupl\w*|\bechauff\w*|\bstretching\b/],
  ["technique", /\btechniques?\b|\bregl(?:er|ages?)\b.{0,14}\b(?:machines?|sieges?|banc|poulies?|presse)\b|\bpostures?\b|\bpositions?\b|\bplacements?\b|\bgestes?\b|\bmouvements?\b|\bexecution\b|\bcompren(?:dre|ds|d) (?:pas |rien )?(?:a |aux? )?(?:les?|la|l'|un|comment|mes|exercices?)(?!\w)|\bamplitude\b|\bcoordination\b|\bl'equilibre\b|\bmal (?:faire|placee?|positionnee?)\b|\bdos (?:droit|plat|rond)\b|\bsentir (?:le|la|les|mes|bien|travailler)\b/],
  ["finir", /\bdernieres? (?:serie|repetition|rep)s?\b|\bfinir (?:la |les |mes |ma |une |toutes? (?:les |mes ))?(?:series?|repetitions?|reps?)\b|\btenir (?:toutes )?(?:les|mes) (?:series|repetitions)\b|\bseries? (?:longues?|de (?:12|15|20))\b|\b(?:trois|quatre|cinq|[345]) series\b/],
  ["bout", /\b(?:finir|terminer|tenir|aller au bout de) (?:la |ma |les |mes |une |toute la |une )?(?:\w+ )?(?:seances?|entrainements?)\b|\baller (?:jusqu')?au bout\b/],
  ["balance", /\bpoids\b(?! du corps)|\bbalance\b|\b(?:pris|perdu|perdre|prendre|reprendre|repris) (?:un|deux|trois|\d+|des|quelques|du|les)? ?(?:kilos?|kg|poids)\b|\bles kilos\b|\b(?:pas|rien) (?:encore )?perdu\b|\bstagn\w*|\bplateau\b|\b(?:bouge|descend|baisse)(?:nt)? (?:plus|pas)\b|\bmaigrir\b|\bperdre (?:du|des|mon|le)\b/],
  ["progres", /\bprogres\w*|\bevolu\w*|\bresultats?\b|\brecords?\b|\baugmenter\b|\bpas de changements?\b|\bpatien(?:ce|ter)\b/],
  ["moral", /\bmoral\b|\bdeprim\w*|\bcafard\b|\bblues\b|\btristes?\b|\bdemoralis\w*|\bdecourag\w*|\b(?:dispute\w*|rupture|separation|divorce)\b/],
  ["motivation", /motiv|\benvie\b|\bflemme\b|\bcourage\b|\bvolonte\b|\bm'y (?:re)?mettre\b|\bprocrastin\w*|\blass\w*|\bennui\w*|\bmarre\b|\b(?:me |m')?forcer\b/],
  ["fatigue", /\bfatigu\w*|\bcrevee?s?\b|\bepuis\w*|\blessivee?\b|\benergie\b|\bnaze\b|\ba plat\b(?! (?:ventre|dos|sur)\b)|\bk\.?o\.?\b|\bh\.?s\.?\b/],
  ["reprise", /\b(?:reprendre|reprise|recommencer|m'y remettre)\b/],
  ["rate", /\brat(?:e|ee|er|ees|es)\b|\bmanqu(?:e|ee|er|ees|es)\b(?! (?:de|d'))|\bsaut(?:e|ee|er|ees)\b|\bloup\w*|\bretard\b|\brattrap\w*|\bfait (?:que |qu')(?:une|deux|1|2) seances?\b/],
  ["rythme", /\bregul\w*|\brythme\b|\borganis\w*|\bdiscipline\b|\bassidu\w*|\bconstan\w*|\bm'y tenir\b|\bplanning\b|\broutine\b|\bplacer (?:les|mes) seances\b|\btenir\b|\blacher\b|\bcontinuer\b/],
  ["habitudes", /\bhabitudes?\b/],
  ["programme", /\bprogramme\b/],
  ["app", /\bapp(?:li(?:cation)?)?\b|\btelephone\b|\bbug\w*/],
  ["dur", /\btrop (?:dure?s?|difficiles?|intenses?|physiques?|costauds?|violente?s?|exigeante?s?)\b|\bintensite\b|\bles (?:exercices|exos|seances)\b|\bles jambes\b|\bles abdos\b|^(?:la|ma|cette) seance\b|\bcircuit\b|\b(?:premier|deuxieme|dernier) exercice\b/],
  ["tout", /^(?:un peu |quasi(?:ment)? |presque |absolument )?(?:tout|tout le reste|l'ensemble|(?:toute )?la semaine(?: entiere)?)[ .!]*$/],
];
/** Ce qui se mange ou se pèse : rien de tout fait à quelqu'un pour qui l'app est prudente. */
const FOOD = ["alcool", "constipe", "noter", "fetes", "plaisir", "faim", "proteines", "legumes", "repas", "balance", "pesee"];

/**
 * Le sujet de la difficulté : "rien" (aucune, dite telle quelle), "gene" (une gêne, une douleur, un membre engourdi), un des sujets, ou
 * "" (pas sûr).
 * @type {(text: string) => string}
 */
export const hardTopic = remember(text => {
  const t = plainAsk(text);
  if (!/[a-z0-9]/.test(t) || NOTHING.test(t)) return "rien";
  if (/\bcourbatur|\bmal (?:partout|aux muscles)\b|\bjambes?\b.*\blendemains?\b|\bescaliers?\b.*\b(?:apres|lendemains?)\b/.test(t)) return "courbatures";
  if (/\bcrampes?\b/.test(t) && !/\b(?:regles?|ventre|estomac)\b/.test(t)) return "crampes";
  // « Mon ventre gonflé » n'est pas une douleur (`painIn`) : la digestion, plus bas.
  const pain = painIn(plainText(text));
  if (pain && pain.zone === "tete") return "tete";
  const read = healthRead(text);
  if (pain || (read && read.kind === "gene") || ((ZONE_NAMED.test(t) || TIRES.test(t)) && !ZONE_ASIDE.test(t))) return "gene";
  const said = t.replace(/\b(?:(?:eu |un peu )?du mal (?:a|avec)|pas (?:toujours )?(?:evident|facile|simple) (?:de |d')?)(?= )/g, " ").replace(/\s+/g, " ").trim();
  const i = TOPICS.findIndex(([, re]) => re.test(said)), hit = i < 0 ? "" : TOPICS[i][0];
  // « J'ai que 20 minutes », « séance trop longue » ; un exercice nommé, et rien d'autre (« les tractions », « le squat et les fentes »).
  if (!hit || ["dur", "bout", "tout", "rythme"].includes(hit)) {
    if (lacksTime([text])) return "temps";
    const ex = exerciseIn(said);
    if (ex) return ex.pattern === "cardio" ? "cardio" : "exercice";
  }
  return hit;
});
/** Le premier exercice nommé (« les burpees, je déteste », « tenir longtemps la planche ») : un article, puis un à quatre mots, ou le texte entier. @param {string} said */
export function exerciseIn(said) {
  const words = said.replace(/[^a-z0-9' -]+/g, " ").trim().split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    if (words[i].length < 3 || (i && !/^(?:le|la|les|l'.*|mes|des|du|de|aux?|en|un|une|et|ou|puis|fini|faire|fait|pour|\d+)$/.test(words[i - 1]))) continue;
    // « J'ai fait les courses » : pas de la course à pied.
    if (words[i] === "courses" && words[i + 1] !== "a") continue;
    for (let n = Math.min(4, words.length - i); n > 0; n--) { const ex = exerciseSaid(words.slice(i, i + n).join(" ")); if (ex) return ex; }
  }
  return null;
}

/** Rien de sûr : une question, pas un conseil. @type {[string, string]} */
const OTHER = ["dis-m'en un peu plus, on trouvera une solution ensemble", "raconte-moi ce qui coince, on cherchera une solution ensemble"];

/** Les deux tournures d'un sujet. @type {Record<string, (h: How) => [string, string]>} */
const SAYS = {
  charges: () => ["allège dès que le geste se dégrade : des répétitions propres valent mieux qu'un gros chiffre", "prends un cran plus léger et garde une ou deux répétitions en réserve : la charge remontera d'elle-même"],
  choisir: () => ["pars léger : si tu finis avec deux répétitions en réserve, c'est le bon poids. Sinon, change d'un cran", "commence plus bas que tu ne crois, et monte d'un cran dès que c'est facile"],
  materiel: h => (h.solo ? ["touche « Remplacer », puis « Pas le matériel » : l'app te propose l'équivalent avec ce que tu as", "dis-moi ce que tu as sous la main, et je t'adapte ça"] : ["dis-moi ce qu'il te manque, on fait autrement", "on s'en passe très bien : je te montre autre chose à la prochaine séance"]),
  lourdes: () => ["les jours sans énergie, la séance légère suffit, et on en reparle si ça dure", "marche un peu, dors, bois : si c'est encore lourd à la prochaine séance, allège-la"],
  repos: () => ["repars quand ton souffle est revenu : le minuteur est un repère, pas une obligation", "prends trente secondes de plus s'il le faut, la série suivante n'en sera que meilleure"],
  temps: h => (h.short ? ["les jours chargés, touche les trois points de ta séance, puis « Version courte » : 20 minutes au plus, et elle compte", "quand le temps manque, fais la version courte : 20 minutes au plus, dans les trois points de ta séance"]
    : h.solo ? ["les jours chargés, fais les premiers exercices et arrête-toi là : ce qui est fait compte", "une demi-séance vaut mieux que rien : commence par le haut de la liste, et arrête-toi quand il le faut"]
      : ["on fait plus court les jours chargés, et on garde l'essentiel. Dis-moi lesquels", "dis-moi quels jours sont les plus serrés, on s'organise autour"]),
  stress: () => ["ces semaines-là, vise le minimum et ne te mets pas la pression : bouger un peu fait déjà redescendre", "une séance courte et tranquille fait souvent redescendre la pression, et c'est déjà très bien"],
  silence: () => ["pardon pour ça, je me rattrape. Dis-moi ce qui est resté sans réponse, et je m'en occupe", "tu as raison, et pardon. Redis-moi ce qui attend, je te réponds en premier"],
  deteste: h => (h.solo ? ["un exercice qu'on déteste, on finit par le sauter. Dis-moi lequel tu ferais plus volontiers, et je te l'échange", "aucun exercice n'est obligatoire : touche « Remplacer » dans ta séance, ou dis-moi ce que tu préfères"] : ["dis-moi lequel tu ferais plus volontiers, on l'échange à la prochaine séance", "aucun exercice n'est obligatoire : on en choisit un autre ensemble"]),
  conjoint: () => ["ça pèse, je comprends. Tu le fais pour toi. Si tu veux en parler, je suis là", "tu n'as rien à prouver à personne. Écris-moi quand ça te freine, même deux mots"],
  constipe: () => ["bois un peu plus, ajoute des légumes et des fruits petit à petit, et marche chaque jour. Si ça dure, parles-en à ton pharmacien ou à ton médecin", "de l'eau, des légumes, du pain complet et une marche par jour : ça relance souvent. Si ça dure plus d'une semaine, vois ton pharmacien ou ton médecin"],
  panne: h => (h.solo ? ["ces jours-là, fais-la à la maison : « Remplacer », puis « Pas le matériel », et l'app te propose autre chose", "dans ce cas, déplace-la, ou fais-la à la maison : « Remplacer », puis « Pas le matériel »"] : ["on trouve un autre créneau, dis-moi ce qui t'arrange", "dans ce cas, on se cale un autre jour : dis-moi lequel"]),
  trajet: h => (h.solo ? ["cale ta séance sur un trajet que tu fais déjà, en rentrant du travail par exemple", "les jours où c'est trop loin, fais-la à la maison : « Remplacer », puis « Pas le matériel »"] : ["on peut se voir plus près, ou à une autre heure : dis-moi ce qui t'arrange", "dis-moi quels jours c'est le plus compliqué, on s'organise autour"]),
  entourage: () => ["je suis là : écris-moi dès que ça coince, même deux mots", "ça pèse, je comprends. Tu le fais pour toi, et je suis là : écris-moi quand ça coince"],
  regards: () => ["c'est le plus dur au début, et ça passe en quelques semaines. Un casque, ton programme, et chacun est pris par le sien", "vise une heure creuse et commence par un exercice que tu connais : on prend vite ses marques"],
  nul: () => ["parle-toi comme tu parlerais à un ami : tu apprends, et chaque séance compte", "personne ne commence en sachant faire. Regarde d'où tu pars : ça avance déjà"],
  ferme: h => (h.solo ? ["salle fermée, séance à la maison : « Remplacer », puis « Pas le matériel », et l'app te propose autre chose", "dans ce cas, déplace-la, ou fais-la à la maison : « Remplacer », puis « Pas le matériel »"] : ["on trouve un autre créneau, dis-moi ce qui t'arrange", "dans ce cas, on se cale un autre jour : dis-moi lequel"]),
  monde: h => (h.solo ? ["machine prise ? Touche « Remplacer », puis « Machine prise » : l'app te propose l'équivalent", "vise une heure creuse, et si ta machine est prise, « Remplacer » te donne le même travail autrement"] : ["on peut viser une heure plus calme, dis-moi ce qui t'arrange", "on changera d'exercice quand une machine est prise, sans attendre"]),
  alcool: () => ["un vrai repas avant, un verre d'eau entre deux, et pas de séance dure le lendemain", "choisis les soirs qui comptent et passe ton tour les autres : ton sommeil y gagne aussi"],
  noter: () => ["une phrase par repas suffit, sans rien peser : l'app s'occupe du reste", "note-le juste après avoir mangé, en quelques mots : c'est le plus simple à tenir"],
  fetes: () => ["un repas de fête ne défait pas une semaine : savoure, et reprends normalement au repas suivant", "profite sans te punir après : ni repas sauté, ni séance en plus"],
  plaisir: () => ["garde un repas plaisir et des protéines aux autres repas, sans culpabiliser", "un repas plus copieux ne fait pas la semaine, vise des protéines aux autres repas"],
  faim: () => ["une collation prévue vaut mieux qu'un grignotage subi, et des protéines à chaque repas aident à tenir", "regarde d'abord tes repas : trop légers la journée, ils se paient le soir. Garde aussi ce qui te fait plaisir"],
  proteines: () => ["vise une source à chaque repas : œufs, poisson, viande, laitage, lentilles ou tofu", "commence par le petit-déjeuner : c'est souvent là que ça manque"],
  legumes: () => ["une poignée à midi, une le soir : surgelés, ça compte autant", "commence ton assiette par eux, et change la cuisson plutôt que le légume"],
  digestion: () => ["mange plus lentement, évite les boissons gazeuses, et laisse deux heures entre un vrai repas et la séance", "note ce que tu as mangé ces jours-là, on verra ce qui revient. Si ça dure, parles-en à ton médecin"],
  pesee: () => ["toujours le même matin, au réveil, et c'est fini pour la semaine : un chiffre isolé ne veut rien dire", "la balance bouge par paliers, c'est la tendance sur le mois qui compte"],
  tabac: () => ["chaque cigarette en moins compte, et bouger calme souvent l'envie. Tabac info service t'accompagne gratuitement au 39 89", "bouger aide à tenir : dix minutes de marche quand l'envie monte. Ton médecin ou ton pharmacien peut aussi t'aider"],
  oubli: () => ["accroche-le à quelque chose que tu fais déjà : après le café, avant la douche", "pose un rappel sur ton téléphone, à la même heure chaque jour"],
  assis: () => ["lève-toi deux minutes toutes les heures, et passe tes appels en marchant : ça change la journée", "coupe la journée en deux avec dix minutes de marche, ton dos te dira merci"],
  eau: () => ["garde une gourde à côté de toi, et bois un verre à chaque repas", "un verre au réveil, un à chaque repas : tu y es presque sans y penser"],
  repas: () => ["fais tourner trois repas simples : une protéine, des légumes, un féculent", "prépare un ou deux repas d'avance le dimanche, la semaine devient plus facile"],
  insomnie: () => ["avec aussi peu de sommeil, on lève le pied : des séances courtes et légères, rien de dur. Et si ça dure, parles-en à ton médecin", "sans dormir, le corps ne récupère pas : vise léger cette semaine, et dis-moi ce qui te réveille. Si ça dure, vois ton médecin"],
  sommeil: () => ["évite la séance tardive et les écrans le soir, et on en reparle si ça dure", "après une mauvaise nuit, la séance légère suffit, et on en reparle si ça continue"],
  demenage: () => ["porter des cartons, c'est déjà une séance : fais-toi aider pour les plus lourds, et reprends simplement à la suivante", "ces semaines-là, garde une ou deux séances courtes, et rien à rattraper après"],
  matin: () => ["prépare tes affaires la veille : le matin, tu n'as plus qu'à partir", "si le matin coince trop, change de moment : midi ou le soir, ça compte autant"],
  famille: h => ["la famille d'abord, bien sûr : une séance déplacée vaut mieux qu'une séance sautée", h.short ? "ces jours-là, la version courte fait l'affaire : 20 minutes au plus, dans les trois points de ta séance" : "ces jours-là, fais ce que tu peux, même dix minutes : ça garde le fil"],
  malade: () => ["rien n'est perdu en quelques jours : reprends léger, et dis-moi comment tu te sens après", "la première séance de reprise, fais-la tranquille : la forme revient vite"],
  regles: () => ["ces jours-là, moins lourd ou plus court, c'est très bien : ça repart après", "écoute-toi ces jours-là : une séance douce ou une marche suffit"],
  meteo: h => (h.solo ? ["échauffe-toi cinq minutes de plus, et garde une séance à la maison en réserve pour les pires jours", "couvre-toi en couches, commence doucement, et les jours impossibles, reste au chaud : la maison fait l'affaire"] : ["échauffe-toi cinq minutes de plus, et couvre-toi en couches", "on commence plus doucement ces jours-là, le temps de se réchauffer"]),
  chaud: () => ["bouge tôt le matin ou au frais, bois souvent, et allège sans hésiter", "quand il fait très chaud : moins lourd, plus court, et de l'eau à portée de main"],
  voyage: () => ["sur place, beaucoup de marche et vingt minutes sans matériel suffisent, et on reprend au retour", "rien à rattraper au retour : tu reprends simplement la séance suivante"],
  marche: () => ["coupe-la en trois : dix minutes après chaque repas, et le compte monte sans y penser", "un arrêt de bus plus tôt, un appel en marchant : c'est comme ça que ça se remplit"],
  respirer: () => ["souffle quand tu pousses, inspire quand tu reviens, et ne bloque jamais ta respiration", "souffle sur le plus dur du mouvement, le reste vient tout seul. Trop vite ? Fais une pause, repars après"],
  cardio: () => ["reste à une allure où tu peux encore parler : ça monte vite, semaine après semaine", "commence plus lentement que tu ne crois : c'est la régularité qui fait le souffle"],
  etirements: () => ["cinq minutes suffisent, toujours au même moment : juste après la séance, ou le soir", "choisis-en deux, et fais-les à chaque fois : la régularité compte plus que la durée"],
  technique: h => (h.solo ? ["touche « Comment faire ? » dans ta séance pour revoir le geste, et dis-moi à quel moment ça coince", "allège le temps de bien sentir le mouvement, et dis-moi à quel moment ça coince"] : ["on le reprend ensemble à la prochaine séance, sans charge", "on prend cinq minutes dessus à la prochaine séance"]),
  exercice: h => (h.solo ? ["moins lourd ou moins de répétitions, et ça reste une bonne séance. Dis-moi ce qui coince le plus", "s'il coince vraiment, touche « Remplacer », puis « Trop difficile » : l'app t'en propose un plus facile"] : ["on le reprend ensemble à la prochaine séance, un cran plus facile", "dis-moi ce qui coince, on prend le temps dessus à la prochaine séance"]),
  finir: () => ["la dernière série doit être dure, pas impossible : si tu bloques, baisse un peu le poids", "arrête-toi à une ou deux répétitions de ta limite : ça travaille aussi bien, et tu finis propre"],
  bout: () => ["ce que tu fais compte, même sans aller au bout. Dis-moi si c'est le temps ou l'énergie qui manque", "mieux vaut plus court et bien fait : dis-moi à quel moment tu décroches"],
  balance: () => ["c'est fréquent à ce stade, et on ne change pas tout pour autant", "la balance bouge par paliers, c'est la tendance sur le mois qui compte"],
  progres: () => ["ça vient par paliers : même charge, une répétition de plus, et un jour ça débloque", "regarde sur un mois plutôt que sur une semaine : c'est là que ça se voit"],
  moral: () => ["je suis là si tu veux en parler. Côté sport, vise petit : la séance du jour, rien de plus", "dis-moi ce qui pèse, même en deux mots. Et bouger un peu, sans objectif, ça compte aussi"],
  motivation: () => ["vise juste la séance du jour, pas la semaine entière", "lance-toi pour cinq minutes, sans rien te promettre de plus : souvent, la suite vient toute seule"],
  fatigue: () => ["les jours sans énergie, la séance légère suffit, et on en reparle si ça dure", "garde ta séance mais allège-la, couche-toi plus tôt ce soir-là, et on en reparle si ça continue"],
  reprise: () => ["reprends léger, sans rien rattraper : la forme revient vite", "la première séance, fais-la tranquille : l'important, c'est la deuxième"],
  rate: h => ["une séance ratée ne se rattrape pas : tu prends juste la suivante", h.solo ? "la prochaine fois qu'un jour coince, déplace la séance au lieu de la sauter : « Pas possible… », dans les trois points de la séance" : "préviens-moi dès qu'un jour coince, on trouve un autre créneau"],
  rythme: h => [h.solo ? "bloque tes créneaux comme des rendez-vous, et si un jour coince, déplace la séance au lieu de la sauter" : "bloque nos créneaux dans ton agenda, et préviens-moi dès qu'un jour coince", "deux séances tenues valent mieux que quatre prévues : dis-moi si le rythme est trop serré"],
  habitudes: () => ["une seule à la fois : garde la plus facile deux semaines, puis ajoute la suivante", "accroche-la à quelque chose que tu fais déjà : c'est comme ça qu'elle tient"],
  programme: () => ["laisse-lui deux semaines : un programme surprend toujours un peu au début", "dis-moi ce qui te plaît le moins dedans, on regarde ça ensemble"],
  crampes: () => ["relâche et étire le muscle en douceur, et reprends seulement quand c'est passé. Dis-moi à quel moment ça te prend", "bois avant et pendant la séance, et étire en douceur quand ça vient. Si ça revient souvent, parles-en à ton médecin"],
  tete: () => ["bois, repose-toi, et si ça te prend pendant l'effort, arrête la séance et dis-le-moi", "si ça revient, parles-en à ton médecin. Et si ça te prend pendant l'effort, arrête-toi tout de suite"],
  courbatures: () => ["marche un peu le lendemain, ça passe plus vite", "elles passent en trois à cinq jours, et il y en a de moins en moins au fil des séances"],
  app: () => ["dis-moi sur quel écran ça coince, et je te montre", "montre-moi où tu bloques, on règle ça vite"],
  dur: () => ["tu as le droit d'alléger : moins de poids ou moins de répétitions, et ça reste une bonne séance", "dis-moi quel exercice t'a paru le plus dur, on commence par celui-là"],
  tout: () => ["on prend ça un morceau à la fois : dis-moi ce qui pèse le plus", "commençons par une seule chose : laquelle te soulagerait le plus ?"],
};

/**
 * Les deux tournures pour cette difficulté, sans majuscule ni point final. "rien" et "gene" ont leur propre réponse, ailleurs.
 * @param {string} topic @param {How} how @returns {[string, string]}
 */
export const hardSays = (topic, how) => (SAYS[topic] && !(how.careful && FOOD.includes(topic)) ? SAYS[topic](how) : OTHER);
/** Après ces mots-là, « on garde le même plan » sonnerait faux : la réponse finit sur eux. @param {string} topic */
export const endsThere = topic => ["silence", "conjoint", "entourage", "moral", "nul", "stress", "deteste", "tout", "insomnie"].includes(topic);
/** Les sujets, pour les essais. */
export const HARD_TOPICS = Object.keys(SAYS);
