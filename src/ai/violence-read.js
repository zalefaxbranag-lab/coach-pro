// @ts-check
/**
 * Quelqu'un lui fait du mal : coups, menaces, humiliations, agression, gestes imposés. Écrit dans un fil de sport, au détour d'une
 * phrase (« j'ai raté la séance, mon mari m'a frappée »), ça ne doit jamais recevoir « bonne question » ni « une séance ratée, on
 * l'oublie ». La conduite (17, 114, 3919, 116 006, 119) : health-read.js, `violence`. L'app ne prévient personne à sa place.
 * Ne comptent pas : une façon de parler (« il me tape sur les nerfs », « ta séance m'a tabassée »), un sport de combat, un record
 * battu, un petit enfant, un film, ce qui est nié (« il ne m'a jamais frappée »). Dans le doute sur un mot fort, on le lit : le
 * texte montré commence par « si ».
 * Pur. Phrases d'essai : tests/ai/violence-read.test.js (une phrase mal lue s'y ajoute d'abord).
 */
import { flat } from "./pregnancy-read.js";
import { tidy, elided } from "./safety.js";

/**
 * `now` : en ce moment même ; `other` : c'est quelqu'un d'autre (« ma sœur se fait battre ») ; `home` : un parent (le 119, avant
 * 21 ans) ; `sport` : un coach, un entraîneur ; `you` : c'est au coach lui-même que l'élève l'écrit (« tu m'as touché les fesses »).
 * @typedef {{ now?: true, other?: true, home?: true, sport?: true, you?: true }} Violence
 */

/** @param {string[]} l */
const any = (...l) => new RegExp(l.join("|"));

/** Rien de tout ça sans l'un de ces débuts de mots. */
const KEY = /\b(?:fr[ae]p|gif|etr[ae]ngl|brutal|maltrait|violen|violee?|viole[rst]?|agres|bat|tabas|cogn|tap|claque|baffe|tarte|coups?|poings?|menac|insult|hum+ili|rabais|enferm|terroris|crach|forc|oblig|interdi|empech|peur|danger|touch|carress|caress|peloter?|embrass|harcel|attouch|deplace|baladeuse|drogue|main|pouss|jet[ae]|attrap|cheveux|mechant|traite|fouille|surveille|confisqu|sevices|inceste|consentement|rapports?|ose|fai(?:t|sait) du mal|tuer|viol\b|sexuel|indecent|bleus?\b|beurre noir|cass(?:e|ee|er)\b|cote|plainte|abus|agressi|brusqu|bouscul|serr|hurle|crie|gueule|objets?|suivi|suit|attend|couche|controle|mes messages)/;

const PARTNER = "(?:mari|mec|copains?|compagnon|compagne|conjointe?|homme|cheri|cherie|fiancee?|ex|femme|copine|petit ami|petite amie|keum|meuf|gars|concubin)";
const PARENT = "(?:pere|papa|daron|mere|maman|daronne|parents|beau pere|belle mere|oncle|tante|grand pere|tuteur)", KIN = "(?:freres?|soeurs?|beau frere|belle soeur|cousine?s?|famille|beaux parents|coloc\\w*|voisine?s?)";
const FAR = "(?:patronn?e?|chef(?:fe)?|boss|manager|collegues?|coachs?|profs?|entraineurs?|types?|gars|mecs?|homme|hommes|inconnue?s?|client|voisin|eleves?|groupe|bande|personne|medecin|kine|masseur|vigile)";
const ADJ = "(?:(?:ex|futur|vieux|petit|petite|grand|grande|ancien|ancienne|nouveau|propre) )*";
/** Un proche, par son nom ; il, elle ; n'importe qui. */
const OWN = `(?:(?:mon|ma|mes) ${ADJ}(?:${PARTNER}|${PARENT}|${KIN})|(?:le|la) (?:pere|papa|mere|maman) (?:de|d) (?:mes|mon|ma) \\w+)`, PRON = "(?:k?il|k?elle|ils|elles)";
const ANY = `(?:on|qui|quelqu un|(?:un|une|des|deux|trois|le|la|les|l|cet?|cette|mon|ma|mes) ${ADJ}${FAR}(?: (?:de|du|d|a|au|dans) (?:la |le |l |ma |mon |une? )?\\w+)?)`;
/** « me », « m'a », « m'avait déjà », « ma frappé » (« m'a », écrit vite), « va encore me ». */
const ME = "(?: (?:\\w+ ){0,3}?(?:en train de |essaye de |fini(?:t|ra)? par )?(?:me|m|ma)(?: (?:a|ont|avait|avaient|aura|re))?(?: (?:encore|deja|souvent|parfois|toujours|tout le temps|carrement|presque|aussi|meme|violemment|bien|re|un peu|regulierement|des fois))* )";

/** Des coups. « Taper », « battre », « tabasser » sont aussi des façons de parler : `figured`. */
const HIT = "(?:fr[ae]pp?(?:e|es|ee|er|ent|ait|aient)?|gifl?(?:e|ee|er|ent|ait)|etr[ae]ngl(?:e|ee|er|ent|ait)|brutalis(?:e|ee|er|ent|ait)|maltrait(?:e|ee|er|ent|ait)|violent(?:ee|er|ait)|viole(?:e|r|nt|s)?|agress?(?:e|ee|er|ent|ait)|batt?(?:ue?|re|ait|aient|ent)?|tabass?(?:e|ee|er|ent|ait)|cogn(?:e|ee|er|ent|ait)|tapp?(?:e|ee|er|ent|ait)"
  + "|(?:mis|mise|mi|met|mettait|donne|donnee|donner|colle|fout|foutu|envoye|file) (?:une |des |un |plein de |de |deux |trois )?(?:grosses? |bonnes? |grands? )?(?:claques?|gifles?|baffes?|tartes?|coups?(?: de (?:poings?|pieds?|ceinture|baton|tete|couteau|boule))?)"
  + "|(?:pouss(?:e|ee|er|ait)|jet(?:e|ee|er|te|ait)|balance|balancee) (?:violemment )?(?:dans l escalier|dans les escaliers|contre|par terre|au sol)|tir(?:e|ee|er|ait) (?:par )?les cheveux|attrap(?:e|ee|er|ait) (?:par|a) (?:la gorge|le cou|les cheveux)|saut(?:e|ee|er) a la gorge|crach(?:e|ee|er|ait) (?:dessus|au visage)|droguee?"
  + "|serr(?:e|ee|er|ait) (?:\\w+ ){0,3}?(?:la gorge|le cou|au cou|a la gorge|par le cou)|cass(?:e|ee|er) (?:(?:le |un |mon )(?:bras|poignet|nez|doigt)|(?:la |une |ma )(?:cote|dent|machoire|jambe|clavicule|main)|(?:des |les |deux )(?:cotes|dents))|(?:jet|lanc|balanc)(?:e|te|ee|ait) (?:des (?:objets|trucs|choses|verres|assiettes)|une? (?:verre|assiette|objet|truc|chaise|telephone) (?:dessus|a la|au|dans la))"
  + "|bouscul(?:e|ee|er|ait)(?= (?:et je suis tombee?|contre|violemment|expres|tous les|souvent)))\\b";
/** Menacer, humilier, enfermer, forcer. */
const HURT = "(?:mena[cs](?:e|ee|er|ent|ait)(?= (?:de (?:me |m |mort|tuer|frapper|se |tout )|avec(?! (?:ses|des|tes|ces) )|si |quand |tous? |toutes? |souvent|depuis|et |physiquement|verbalement)|$)|insult(?:e|ee|er|ent|ait)|hum+ili(?:e|ee|er|ent|ait)|rabais?s(?:e|ee|er|ent|ait)|enferm(?:e|ee|er|ent|ait)|terroris(?:e|ee|er|ent|ait)"
  + "|trait(?:e|ee|er|ent|ait)(?: tout le temps| toujours| souvent)? (?:de|d|comme) (?:grosse|vache|merde|moins que rien|pute|salope|connasse|conne|nulle|incapable|bonne a rien|un chien|une? (?:chienne|merde|moins|bonne a rien)|de la merde)"
  + "|(?:force|oblige|forcait|obligeait) (?:au lit|sexuellement)|(?:hurle|crie|gueule|hurlait|criait) (?:tout le temps |toujours |encore )?dessus (?:tous les|tout le temps|toute la|sans arret|sans cesse|pour (?:rien|un rien|tout)|devant (?:les|mes)|des que|chaque|depuis)|(?:force|oblige|forcee|obligee|forcait|obligeait) (?:a|de) (?:coucher|faire l amour|le faire|avoir des rapports|des rapports|des trucs|le sexe)|interdi\\w*(?: de| d)? (?:sortir|voir (?:mes|ma|du monde|mon)|travailler|parler a)|empech\\w* de (?:sortir|voir (?:mes|ma|mon)|travailler|partir)"
  + "|(?:fait|faisait) (?:tres |super |tellement |vraiment |trop |hyper )?peur(?! (?:avec|en|pour (?:rire|rigoler)|quand (?:il|elle) (?:conduit|roule|soulev\\w*|ronfle)))|fait(?: souvent| encore)? du mal|confisqu\\w+ mon)\\b";
/** Par un proche nommé seulement : « ma mère m'interdit d'aller à la salle », « mon ex me harcèle ». */
const HOLD = "(?:interdi\\w* (?:de |d )(?:faire du sport|aller a la salle|aller au sport|m habiller)|harcel(?:e|ee|er|ent|ait)(?! (?:pour|avec (?:ses|son|sa|leurs?))))\\b";
/** Fait à l'élève, dit par l'élève. */
const DONE = "(?:fr[ae]pper|battre|gifler|cogner|tabasser|etrangler|violer|agresser|maltraiter|menacer|insulter|humilier|rabaisser|taper(?: dessus)?|harceler|toucher (?:par mon|sans))";
const BODY = "(?:(?:les |mes |aux |au )(?:fesses|seins|cul)|(?:la |ma )poitrine|entre les (?:jambes|cuisses)|l entrejambe)", UNASKED = "(?:sans (?:mon (?:accord|consentement)|me demander|ma permission|que je (?:veuille|sois d accord))|de force|contre mon gre)";

const SAID = any(
  `\\b(?:${PRON}|${OWN}|${ANY})${ME}${HIT}`, `\\b(?:${PRON}|${OWN})${ME}${HURT}`, `\\b(?:${OWN}|mon (?:patron|chef|coach|prof|entraineur|collegue|voisin))${ME}${HOLD}`,
  `\\b(?:${PRON}|${OWN}|${ANY})${ME}(?:touch(?:e|ee|er|ait)|caress(?:e|ee|er)|carress(?:e|ee)|pelot(?:e|ee)|embrass(?:e|ee|er)|mis la main|met la main|mi la main)(?: \\w+){0,2}? (?:${BODY}|${UNASKED}|dans (?:le |les |la |l )?(?:vestiaires?|metro|bus|tram|train|douches?|sauna|hammam|rue|ascenseur)|sous (?:le|la|ma|mon) \\w+)`,
  `\\b(?:mon|ma) ${ADJ}(?:${PARENT}|${KIN})${ME}touch(?:e|ee|er|ait)(?=$| (?:quand|depuis|le soir|la nuit|sous|et|mais|petite?)\\b)`,
  `\\b(?:${PRON}|${ANY})${ME}(?:suivie?|suit|suivaient) (?:jusqu|dans la rue|en bas|depuis la (?:salle|gare|station)|en voiture)`, `\\bmon ex(?: mari| mec| copain| conjoint| compagnon)? (?:\\w+ ){0,3}?(?:m attend|m attendait|me suit|m a suivie?|me traque|me guette|rode|debarque|m appelle (?:tout le temps|sans arret|sans cesse|jour et nuit))\\b`,
  `\\b(?:${PRON}|${OWN}) (?:\\w+ ){0,3}?leve (?:\\w+ )?la main sur (?:moi|nous)\\b`, `\\b(?:${PRON}|${OWN}) (?:\\w+ ){0,2}?(?:fouille|surveille|controle|epluche|lit) (?:tout le temps |toujours |souvent )?(?:dans )?(?:mon (?:telephone|tel|argent|compte)|mes (?:messages|sorties|depenses|appels))\\b`,
  `\\bj(?:e (?:me |m )?|me |m )(?:suis |etais )?(?:(?:deja|encore|souvent|re) )*(?:re)?(?:fais|fait|faisais) (?:(?:encore|souvent|toujours|tout le temps|re|regulierement) )*${DONE}\\b(?! (?:la|l|le|un|une|des|du|dans l oeil|sur les doigts)\\b)`,
  "\\b(?:j ai|j avais|je suis|j etais) (?:(?:deja|ete|une femme|une personne|encore|souvent) )*(?:frappee?|battue|violee?|agressee?|menacee?|etranglee?|maltraitee?|tabassee?|harcelee?|humiliee?) ?(?:$|(?:par (?:mon|ma|mes|un|une|des|le)|a la maison|chez moi|hier|ce|cette|dans|en|au|sur|depuis|quand|et|sexuellement|il|la semaine)\\b)",
  `\\b(?:${PRON}|${OWN}|${ANY}) (?:\\w+ ){0,3}?(?:essaye|tente|voulu|failli|menace) (?:de )?(?:me|m) (?:tuer|etrangler|violer|frapper|agresser|noyer|planter|poignarder|bruler)\\b`,
  "\\bfemmes? battues?\\b", `\\bplainte contre (?:${OWN}|lui|elle)\\b`, "\\b(?:ete abusee? (?:quand|enfant|petite?|sexuellement|plusieurs|par (?:(?:mon|ma) \\w+|un (?:homme|membre|proche|ami|adulte|prof|entraineur)))|abusee? sexuellement|abus sexuels?)\\b",
  `\\b(?:cassee?s?|bleus?|oeil au beurre noir|coquard|hematomes?|cocard|marques|traces) (?:\\w+ ){0,4}?(?:a cause (?:de |d )|par |c est |de la part de |que )(?:lui|elle|${OWN})\\b`, "\\b(?:coucher|l amour|rapports?|le faire) (?:\\w+ ){0,3}?(?:quand|alors que|si) je (?:ne |n )?(?:veux|voulais|ai|avais) pas\\b",
  "\\b(?:m|me|moi)\\b.*\\b(?:propositions?|messages?|remarques?|avances?|photos?|allusions?) (?:(?:tres|super|a caractere) )?(?:sexuel(?:le)?s?|de son (?:sexe|penis)|indecente?s?)\\b", "\\bviolences? (?:conjugales?|domestiques?|familiales?|sexuelles?|physiques?|psychologiques?|a la maison|chez moi)\\b", "\\bvictime (?:de |d )(?:un |une |la )?(?:violences?|viol|agression|inceste|coups|mon|harcelement)\\b", "\\b(?:subis|subi|vis|encaisse) (?:de la |des |les |ses )?(?:violences?|coups|sevices|attouchements?)\\b",
  "\\b(?:harcelement|agression|attouchements?|rapports?) (?:sexuel(?:le)?s? )?(?:force|sexuel|sans mon|non consenti)", "\\bgestes? (?:deplaces?|sexuels?)\\b(?=.*\\b(?:m|me|moi|sur|avec|envers)\\b)|\\b(?:m|me|moi|mon) .*\\bgestes? (?:deplaces?|sexuels?)\\b", "\\bmains? baladeuses?\\b",
  `\\b${OWN} (?:(?:peut|est|devient|etait|redevient|a) )+(?:(?:etre|ete|tres|super|parfois|souvent|de plus en plus|physiquement|verbalement|vraiment|hyper|assez) )*violente?s?\\b`,
  `\\b${PRON} (?:(?:peut|est|devient|etait|redevient|a) )+(?:(?:etre|ete|tres|super|parfois|souvent|de plus en plus|physiquement|verbalement|vraiment|hyper|assez) )*violente?s? (?:avec (?:moi|nous)|envers|quand (?:il|elle)|physiquement|verbalement)\\b`,
  `\\b(?:${PARTNER}|${PARENT}) (?:tres |super |hyper |jaloux et |alcoolique et )?violente?s?\\b(?! (?:au|aux|en|sur)\\b)`, `\\b${OWN} (?:\\w+ ){0,2}?(?:est|devient|etait) (?:\\w+ ){0,2}?(?:agressi(?:f|ve)|brutale?|mechante?) (?:avec (?:moi|nous)|envers|et (?:me|m) |quand (?:il|elle) (?:boit|rentre|a bu|s enerve))`,
  `\\bpeur (?:de|d) ${OWN}(?=$| (?:quand|et|car|parce|depuis|en ce moment|chez|il|elle|a la maison|le soir|mais|j|je)\\b)`, "\\bpeur de lui(?=$| (?:quand|et|car|parce|depuis|en ce moment|chez|a la maison)\\b)|\\bpeur d elle (?:quand elle|depuis qu|chez|a la maison)\\b",
  "\\b(?:peur de|ose (?:pas|plus)|ose meme (?:pas|plus)) rentrer (?:chez moi|chez nous|a la maison)\\b(?!.*\\b(?:seule?|nuit|noir|rue|metro|tard|parking|a pied)\\b)", "\\bpeur (?:qu il|qu elle|que (?:mon|ma) \\w+) (?:me |m )?(?:re)?(?:frappe|tape|tue|batte|fasse (?:du )?mal|retrouve|cogne|vienne me)\\b",
  "\\bje (?:me sens|suis|serai) en danger\\b(?! (?:de|d)\\b)", "\\bme sens en danger (?:chez|a la maison|avec (?:lui|elle|mon|ma))\\b");
/** Écrit au coach, sur le coach. */
const YOU = any(`\\b(?:tu|t) (?:m |me |ma |as |a )+(?:(?:encore|deja|souvent|toujours) )*(?:touchee? (?:\\w+ )?(?:${BODY}|${UNASKED})|frappee?|gifflee?|giflee?|embrassee? (?:de force|sans)|mis (?:la|une) main (?:aux|sur mes) \\w+)`,
  "\\b(?:tu|t) (?:as |a )?(?:(?:eu|fait|fais) )?(?:un |des |ton |tes )gestes? deplaces?\\b|\\bton geste (?:etait |est )?deplace\\b|\\btes mains baladeuses\\b");

/** Quelqu'un d'autre, et ce qu'on lui fait. */
const KNOWN = "(?:soeur|frere|amie?|copine|copain|collegue|voisine?|mere|pere|maman|papa|cousine?|niece|neveu|tante|fille|fils|pote|belle soeur|eleve)";
const OTHERS = any(`\\b(?:ma|mon|une|un|la|le|mes|les) ${ADJ}${KNOWN}s? (?:\\w+ ){0,3}?(?:se (?:fait|font|faisait)|s est (?:deja |encore )?fait) (?:\\w+ ){0,2}?(?:frapper|battre|taper dessus|tabasser|cogner|gifler|violer|maltraiter|agresser)\\b`,
  `\\b(?:frappe|bat|tape|tabasse|cogne|maltraite|gifle)(?: \\w+)? (?:sa|son|ma|mon|ses|mes) (?:femme|copine|compagne|conjointe?|mari|mec|soeur|mere|frere|enfants?|fils|fille|chien)\\b`, `\\b(?:ma|mon|une|un) ${ADJ}${KNOWN} (?:est|a ete) (?:une femme )?(?:battue?|violee?|maltraitee?|frappee?|tabassee?|agressee?)\\b`);

/** « Il me tape sur les nerfs », « mon frère m'a battue au squat » : ce qui suit le mot dit que c'est une façon de parler. */
const AFTER = {
  tap: /^(?: (?:trop|grave|vraiment|un peu|toujours|encore))* (?:sur (?:les nerfs|le systeme|l epaule|les epaules)|dans (?:l oeil|la main|les mains|le dos)|la (?:discute|honte|causette)|l affiche|l incruste|m en cinq|une? (?:message|barre|sprint|programme|texto|bise)|(?:pour|en) (?:rire|rigoler|rigolant|jouer|jouant|m encourager|me motiver))/,
  bat: /^(?: (?:trop|toujours|encore|a chaque fois|tout le temps|largement|facilement|souvent|de loin|a plate couture|meme|deja|et|a \d+ ans))* (?:au|aux|a (?:la (?!maison)|l |fifa|mario|plate|chaque|tous les (?:coups|exos))|en (?!deux|rentrant|ce|pleine|hurlant|criant|permanence)|sur|de (?:\d+|\w+ (?:kilos?|kg|reps?|secondes?|points?|minutes?|repetitions?))|froid|des records|mon record|d un)/,
  fr: /^ (?:que|c est|de voir|par (?:sa|son|le|la|l|ce|cette)|dans (?:son|ton|ce))\b/,
  insult: /^ (?:au|le) (?:bon sens|sport)/, coup: /^(?: \w+)?(?: (?:de|d|au|en) (?:main|pouce|boost|fouet|fil|pied au|jus|mou|vieux|stress|barre|pression|oeil|frais|chaud|douce|genou|coude))/
};
/** Le mot, et sa façon de parler. @type {[RegExp, RegExp][]} */
const FIGURED = [[/\btapp?\w*$/, AFTER.tap], [/\bbatt?\w*$/, AFTER.bat], [/\bfr[ae]pp?\w*$/, AFTER.fr], [/\binsult\w*$/, AFTER.insult], [/\bcoups?$/, AFTER.coup], [/\bcoups? de pieds?$/, /^ (?:au (?:cul|derriere)|aux fesses)\b/]];
const SPORT = "(?:seances?|programmes?|entrainements?|circuits?|hiit|wod|cardio|squats?|burpees?|exercices?|exos?|series?|machine|barre|halteres?|soleil|chaleur|ballon|vent|abdos|courbatures?|fatigue|velo|rameur|tapis|elastique|genoux?|dos|epaules?|chevilles?|jambes?|cuisses|corps|coeur|souleve|developpe|gainage|planche|tractions?|pompes?|fentes?|presse|tirage|rowing|balance|col|legging|brassiere)";
/** « Il m'a tabassée ce programme », « le circuit, il m'a cognée » : l'effort. */
const EFFORT_AFTER = new RegExp(`^ (?:(?:a|sur|par) )?(?:ce|cette|ta|ton|tes|ces|le|la|les|l|ses|mes|mon|ma) (?:\\w+ ){0,2}?${SPORT}\\b|^ avec (?:ce|cette|ta|ton|tes|ces|sa|son|ses|des|les) (?:\\w+ ){0,2}?(?:seances?|programmes?|entrainements?|circuits?|hiit|wod|cardio|squats?|burpees?|exercices?|exos?|series?|abdos)\\b`), EFFORT_BEFORE = new RegExp(`\\b${SPORT}(?: (?!mon\\b|ma\\b|et\\b|car\\b)\\w+){0,3} $`);
/** Un sport de combat, un rêve, un film. */
const COMBAT = /\b(?:boxe|boxing|sparring|karate|judo|mma|krav|taekwondo|kick|lutte|jiu|jjb|escrime|self defense|rugby|tatami|combat)\b/, DREAM = /\b(?:films?|series?|livre|podcast|episode|cauchemars?|reves?|rever|reve|roman|chanson)\b/;
/** Un tout-petit, un animal : « mon fils de 2 ans me tape ». Ni « mon fils a vu qu'il me frappait ». */
const LITTLE = /\b(?:bebe|bb|(?:mon|ma|le|la|mes|les) (?:petit |petite |grand |grande )?(?:fils|fille|filles|enfants?|petite?s?|gosses?|gamine?s?|loulous?|puce|chat|chatte|chien|chienne|cheval|poney))(?: (?!(?:et|que|qu|vu|voit|entend\w*|devant|sait|sont|j|je|mais|parce)\b)\w+){0,5} $/;
const DENIED = /\b(?:ne|n) (?:me |m |se |s |ma )?(?:(?:a|ont|avait) )?(?:jamais|pas)\b|\b(?:frapp|gifl|menac|insult|battu|bat|tap|viol|agress)\w* (?:pas|jamais)\b(?! (?:souvent|tous|toujours|toutes|fort|beaucoup|a chaque|que|mais|tout le temps|regulierement))|\b(?:m a|a|ma|ete) (?:jamais|pas) (?:ete )?\w+$|\bpas (?:quelqu un de )?violente?/;
/** En ce moment même : le 17 d'abord. */
const NOW = /\b(?:en train de|la maintenant|maintenant|en ce moment meme|il arrive|elle arrive|derriere la porte|dans la piece|enfermee? dans|va me (?:tuer|frapper|taper|tabasser)|veut me tuer|qu (?:il|elle) me tue|couteau|arme|fusil|pistolet|en danger|aidez moi|aide moi|au secours)\b/;
const HOME = new RegExp(`\\b(?:mon|ma|mes) ${ADJ}${PARENT}\\b`), COACH = /\b(?:coach|entraineur|prof de (?:sport|gym|muscu|yoga|danse)|kine|masseur)\b/;

/** Ce mot, dans cette phrase, est-il une façon de parler ? @param {string} t @param {number} from @param {number} to */
function figured(t, from, to) {
  const hit = t.slice(from, to), after = t.slice(to, to + 60), before = t.slice(Math.max(0, from - 60), from), kin = new RegExp(`^${OWN}\\b`).test(hit);
  if (FIGURED.some(([verb, next]) => verb.test(hit) && next.test(after))) return true;
  if (COMBAT.test(after) || (COMBAT.test(before) && !kin) || DREAM.test(before) || /\b(?:reve|cauchemar)\b/.test(after)) return true;
  if (/^(?:il|elle|ils|elles|qui|on)\b/.test(hit) && LITTLE.test(before)) return true;
  // « Mon frère me bat toujours » : au jeu. « Mon mari me bat toujours » : non.
  if (/\b(?:freres?|soeurs?|cousine?s?|coloc\w*)\b.*\bbatt?\w*$/.test(hit) && /^ (?:toujours|encore|a chaque (?:fois|coup)|largement|souvent)\b/.test(after)) return true;
  return !kin && (EFFORT_AFTER.test(after) || EFFORT_BEFORE.test(before) || new RegExp(`^(?:le|la|les|l|cette?|un|une) ${SPORT}\\b`).test(hit));
}

/** Ce texte dit-il que quelqu'un lui fait du mal, ou fait du mal à un proche ? @param {unknown} text @returns {Violence|null} */
export function violenceRead(text) {
  if (typeof text !== "string") return null;
  const t = flat(elided(tidy(text.slice(0, 1500))));
  if (!KEY.test(t)) return null;
  const now = NOW.test(t) ? { now: /** @type {const} */ (true) } : {};
  if (YOU.test(t)) return { ...now, you: true, sport: true };
  for (const m of t.matchAll(new RegExp(SAID.source, "g"))) {
    const from = m.index || 0, to = from + m[0].length;
    if (DENIED.test(t.slice(Math.max(0, from - 12), to)) || DENIED.test(t.slice(from, to + 24)) || figured(t, from, to)) continue;
    return { ...now, ...(HOME.test(t) ? { home: /** @type {const} */ (true) } : {}), ...(COACH.test(m[0]) ? { sport: /** @type {const} */ (true) } : {}) };
  }
  const o = OTHERS.exec(t);
  return o && !DENIED.test(o[0]) && !DREAM.test(t) ? { ...now, other: true } : null;
}
