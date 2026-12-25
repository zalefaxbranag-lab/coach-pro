// @ts-check
/**
 * Ce qu'un texte libre dit de la santé : UNE lecture (`healthRead`) et UNE conduite fixe (`careSaid`), pour tous les endroits où
 * l'élève écrit ou dicte (fil, dictée, assistant, fin de séance, bilan, notes de douleur, message tout prêt, repas) et pour les
 * réponses toutes prêtes du coach (NE-08, VE-14, ELV-02, ELV-03). Aucun écran ne lit les mots de son côté.
 * - les signes (cœur, poitrine, souffle, malaise, tête qui tourne, vomissements, connaissance), de qui l'on parle et quand :
 *   src/ai/safety.js (`readSigns`), la même lecture que le relais ;
 * - les gênes, les douleurs d'une zone et les peurs : ici ; quelqu'un qui va mal : low-read.js ; à qui l'on fait du mal : violence-read.js ;
 *   un accident (« un haltère m'est tombé sur le pied », « je fais une hypo ») : accident-read.js ;
 * - la note d'une douleur : `noteRead`, avec sa zone ;
 * - la conduite : des textes fixes, jamais écrits par l'IA.
 * Léger et pur : ni catalogue d'exercices, ni réseau, ni monde.
 */
import { readSigns, normalize, tidy, elided, IDIOMS, CONTEXT } from "./safety.js";
import { ACCIDENT_IF, ACCIDENT_TITLE, accidentIn, accidentText, fearedAccident, TELL_COACH } from "./accident-read.js";
import { asHeadache, ILL_DONE, negated, painsGone, splitText, ZONE_WORDS } from "./pains.js";
import { lowRead } from "./low-read.js";
import { pregnancyRead } from "./pregnancy-read.js";
import { violenceRead } from "./violence-read.js";

/** @typedef {import("./safety.js").DangerKind} DangerKind */
/** @typedef {import("./accident-read.js").Accident} Accident */
/** Ce que l'app sait déjà : enceinte (ou : l'un des deux, sans savoir lequel), `"ne"` : un accouchement récent. @typedef {boolean|"ne"} Mother */
/**
 * `mother` : enceinte, ou après un accouchement : la maternité d'abord. `accident` : ce qui est arrivé (accident-read.js), avec sa
 * conduite ; `zone` : là où il dit avoir mal, à noter ; `harm` : un geste qui peut être voulu.
 * @typedef {{ kind: 'danger', danger: DangerKind, past?: true, before?: true, mother?: true, accident?: import("./safety.js").Mishap }
 *   |{ kind: 'alerte', malaise: boolean, of?: DangerKind, limb?: true, belly?: true, ill?: true, accident?: Accident, zone?: string, harm?: true, past?: true, before?: true, mother?: true }
 *   |{ kind: 'si', danger: DangerKind, effort?: true, mother?: true, accident?: 'hypo'|'chaleur'|'panique' }|{ kind: 'gene', zone: string|null, numb?: true, step?: true }
 *   |{ kind: 'proche', danger: DangerKind, grief?: true }|{ kind: 'peur' }|{ kind: 'larmes', mother?: true }
 *   |({ kind: 'violence' } & import("./violence-read.js").Violence)} HealthRead
 */

const NB = "\u00a0";

/* ═══════════════════════ Gênes et peurs ═══════════════════════ */

/** Minuscules, sans accents, ponctuation gardée, apostrophes oubliées remises. @param {string} t */
export const plainText = t => elided(t.replace(/œ/gi, "oe").replace(/æ/gi, "ae")).replace(/\s+/g, " ");

const Q_PAIN = new RegExp(String.raw`\b(?:genes?|douleurs?|douloureu\w*|bless\w*|courbatu\w*|tendin\w*|entorse|foulure|luxation|claquage|elongation|contracture|crampes?|gonfl\w*|sciatique|lumbago|lombalgie|tour de reins|torticolis|hernies?|periostite|aponevrosite|(?:froiss\w*|claque|dechire|tire) (?:un|le|mon) (?:muscle|tendon))\b|\b(?:fait|fais|font|fasse|fassent) mal\b|\bmal (?:a|au|aux|dans|partout|quand|en|sous|derriere|devant)\b|\bj'?ai mal\b(?! ${ILL_DONE})`);
/** Ce qui se glisse devant « mal » : « trop », « encore », « un peu »… Ni « pas », ni « plus » seul : « j'ai plus mal » se lit dans les deux sens. */
const HOW_BAD = "(?:(?:(?:de plus en|encore|beaucoup|bien|vraiment|tellement|un peu) plus|un (?:tout )?(?:petit )?peu|des fois|tout le temps|quand meme|d'un coup|tout a coup|du coup|super|hyper|mega|ultra|giga|trop|tres|vraiment|encore|toujours|tellement|si|aussi|autant|deja|legerement|assez|plutot|meme|carrement|grave|vachement|drolement|sacrement|extremement|horriblement|affreusement|atrocement|terriblement|enormement|serieusement|franchement|souvent|parfois|constamment|soudain|direct|genre|bien|la|re|eu) )*";
/** « J'ai trop mal », « ça commence à faire mal », « ça fait un mal de chien », « ça me lance », « plus mal qu'hier » : la même chose que « j'ai mal ». */
const Q_ACHE = new RegExp([
  String.raw`\bj(?:'| | ' ?)?(?:ai|avais) ${HOW_BAD}(?:re)?mal\b(?! ${ILL_DONE})`,
  String.raw`\b(?:re)?(?:fait|font|fasse|fassent|faisait|faisaient|fesait) ${HOW_BAD}mal\b(?! ${ILL_DONE})`,
  String.raw`\b(?:me |m'|m |ca |sa )(?:re)?fais ${HOW_BAD}mal\b(?! ${ILL_DONE})`,
  String.raw`\b(?:re)?(?:commenc|continu|fini)\w* (?:a|de|par) (?:avoir|(?:me |m')?(?:re)?faire) ${HOW_BAD}mal\b`,
  // « Un mal fou à finir » : une difficulté.
  String.raw`\bun mal (?:de (?:chien|dingue|fou|ouf|malade|tous les diables)|fou|terrible|atroce|horrible|affreux|monstre)\b(?! (?:a|pour) [a-z']+(?:er|ir|re|oir)\b)`,
  String.raw`\bca (?:me |m')(?:lance|elance)\b(?! (?:un|une|des|le|la|dans)\b)`, String.raw`\belancements?\b`,
  String.raw`\b(?:me |m')(?:fait|fais|font|faisait) ${HOW_BAD}souffrir\b`, String.raw`\bplus mal (?=qu'|que )`
].join("|"));
/** « Je peux plus me baisser sans avoir mal », « j'arrive pas à finir une séance sans douleur au genou » : lu avant de retirer « sans douleur ».
 * Ni « on peut pas progresser sans avoir mal ? », ni « je cours sans avoir mal ». */
const Q_NOT_WITHOUT = new RegExp(String.raw`\b(?:(?:je |j'|j |ca |il )?(?:peux|peut|arrive|arrives|sais|reussis|pouvais|arrivais) (?:meme |toujours |du tout )?(?:plus|pas|jamais|a peine) (?:du tout )?(?:a |d'|de )?|(?:impossible|incapable|plus capable|pas capable) (?:de |d'))(?![^.!?;]{0,40}\b(?:progress\w*|muscl\w*|resultats?|maigri\w*|perdre|prendre|avancer|reussir|efficace\w*)\b)[^.!?;]{1,50}?\bsans (?:(?:avoir |me faire |m'faire |me refaire )(?:\w+ ){0,2}?mal|que ca (?:me )?fasse (?:\w+ )?mal|souffrir|(?:avoir |sentir )?(?:de |d'|des |une |la |ma |cette )?(?:douleurs?|genes?))\b`);
/** Des douleurs qui portent un nom, et leur zone. @type {[string, RegExp][]} */
const NAMED_PAIN = [["bas_dos", /\b(?:sciatique|lumbago|lombalgie|tour de reins|hernies?(?: discales?)?)\b/], ["nuque", /\btorticolis\b/], ["mollet", /\bperiostite\b/], ["pied", /\baponevrosite\b/]];
/** « G mal o do » : les fautes les plus courantes d'une douleur dite en vitesse, dépliées. @param {string} n */
const spelled = n => asHeadache(n).replace(/\bg(?= (?:pas |plus |tres |trop |super |encore |un peu |toujours )?(?:eu |du tout )?mal\b)/g, "j'ai").replace(/\b(au|o|le|mon|du|de) do\b/g, "$1 dos")
  .replace(new RegExp(`\\bo (?=(?:${ZONE_WORDS.map(([, re]) => re).join("|")})\\b)`, "g"), "au ").replace(/\bplu(?= mal\b)/g, "plus").replace(/\bpa(?= mal\b)/g, "pas");
/** Peur de se faire mal, de mal faire, de se blesser : une crainte, pas une douleur (retirée avant de chercher une gêne). */
const Q_FEAR_HARM = /\b(?:peur|crainte|angoisse|stresse?) (?:de |d'|d )?(?:ne pas |pas )?(?:me |te |se |m'|t'|s'|m |t |s )?(?:(?:re)?faire (?:du )?mal|mal faire|avoir (?:encore |de nouveau )?mal|(?:re)?(?:blesser|bloquer|coincer|casser|dechirer|claquer)|bless\w*|faire une erreur)\b|\b(?:peur|crainte|angoisse) que (?:mon|ma|mes|le|la|les|ca) ?(?:genoux?|dos|epaules?|chevilles?|poignets?|coudes?|hanches?|corps)? (?:ne )?(?:me )?(?:lache|se (?:re)?bloque|craque|se derobe|casse|se coince|fasse (?:du )?mal|refasse mal)\w*|\bet si je (?:me |m')(?:(?:re)?fais mal|(?:re)?(?:blesse|bloque|coince|casse|dechire|claque))\b|\bet si je (?:le |la |les )?fais mal(?= ?[?.!]*$)|\b(?:veux|voudrais|veut) pas (?:me |m'|m |te |t'|t )?(?:faire (?:du )?mal|blesser)\b/g;
/** Se blesser un jour : « je vais me blesser, non ? », « et que je me blesse à cause de toi », « si je reste bloquée par terre » : la même crainte. */
const HARM = String.raw`(?:(?:me|se|te|nous|vous) |[mst]')(?:re)?(?:blesser|faire (?:tres |trop |vraiment )?(?:du )?mal)\b`;
const HARMED = String.raw`(?:(?:me|se|te) |[mst]')(?:re)?(?:blesse|fai[st] (?:du |tres |trop )?mal)\b(?! (?:souvent|toujours|autant|tout le temps|a chaque|encore une fois))`;
const Q_MAY_HARM = new RegExp([
  String.raw`\b(?:je|tu crois que je|j'ai l'impression que je) (?:(?:vais|risque(?:rais)?|peux|pourrais|finirai|finis|finirais) (?:de |d'|par |vite |surement |forcement |bien |encore |vraiment |finir par |tout |juste |facilement )*)${HARM}`,
  String.raw`\b(?:si|et que|au cas ou|des fois que|imagine\w*|imaginons|suppose\w*|admettons)(?: que)?(?: (?:jamais|un jour|demain|par malheur))? j(?:e |')(?:${HARMED}|(?:me |m')(?:claque|dechire|fracture|casse|pete|froisse) (?:un|une|le|la|quelque|mon)\b)`,
  String.raw`\btu (?:te trompes?|te plantes?|fais une (?:erreur|betise))\b[^.!?;]{0,25}\bje (?:me blesse|me fais mal)\b`,
  String.raw`\bsi (?:jamais )?(?:je (?:reste|suis|me retrouve|finis)|on (?:reste|est|finit)) (?:toute? seule? |encore )?(?:bloque|coince)e?s? (?:par terre|au sol|a terre|en bas|sous|dans|sur)\b(?: [\w']+){0,6}`
].join("|"), "g");
/** La même chose posée en question, sans crainte pour soi : « on peut se blesser avec les haltères ? », « comment éviter les blessures ». Pas « je
 * peux plus me baisser sans me faire mal » : là, ça fait mal. */
const Q_HARM_ASKED = new RegExp([
  String.raw`\b(?:on|ca|sport|muscu\w*|squats?|terre|exercices?|exos?|mouvements?|machines?|barre|halteres?|gens|debutante?s?) (?:peut|peuvent|va|vont|pourrait|risquent?) (?:de |d'|vite |facilement |pas |bien |aussi )*(?:${HARM}|faire (?:du )?mal\b)`,
  String.raw`(?<!\b(?:peux|peut|arrive|impossible|capable|reussis|sais)\b[^.!?;]{0,60})\bsans (?:trop |plus |jamais )?${HARM}`,
  String.raw`\b(?:pour|comment|et|afin de|de|a|faut|dois|veux|mieux|surtout) (?:ne )?(?:surtout )?(?:pas|plus|jamais) ${HARM}`,
  String.raw`\b(?:evit\w*|previen\w*|prevenir|prevention|empech(?:er|e|ent)|limit\w*|redui\w*|diminu\w*|risques?|danger|beaucoup|souvent|moins|plus|type|genre|zero|aucun)(?: (?:de|du|des|la|le|les|une?|toute?s?|contre|risques?|d))* ?(?:(?<=[ '])(?:${HARM})|(?:d'|l')?blessures?\b)`,
  String.raw`\b(?:facile|possible|frequent|dangereux|impossible|courant|rare|normal) (?:de |d'|qu'on |que l'on )${HARM}`,
  String.raw`\b(?:si|quand|que faire si|au cas ou) (?:jamais )?(?:on|quelqu'un|un eleve) ${HARMED}`,
  String.raw`\b(?:les|des) blessures?\b(?= (?:[\w']+ ){0,3}(?:arrive\w*|frequent\w*|courant\w*|existe\w*|c'est|sont))`
].join("|"), "g");
/** « du mal à suivre » (difficulté), « pas mal », « mal dormi », « mal à l'aise », « j'ai craqué (sur une pizza) », « mes douleurs ont disparu » : pas une douleur. */
const Q_NOT_PAIN = new RegExp(String.raw`\b(?:(?:ca|cela|sport|seances?|tard|cafe|ecrans?) (?:ne |n')?(?:peut |va |risque de )?gene(?:r|nt)? (?:pas |pour )?(?:le |la |mon |ton )?(?:sommeil|digestion|nuit)|fai(?:s|t|re) ${HOW_BAD}mal (?:(?:tous |toutes )?(?:le |la |les |l'|mon |ma |mes |cet |cette |ce |ces ))?(?:exercices?|exos?|mouvements?|gestes?|series?|seances?|choses|squats?|pompes?|fentes?|gainages?|tractions?|burpees?|etirements?|echauffements?)|je (?:le |la |les )(?:re)?fais (?:toujours |encore |tout |tres |trop |super |un peu |hyper )*mal|(?:douches?|vestiaires?|miroirs?|regards?|photos?|balance|legging|short)\b[^.!?]{0,40}\bca me gene|(?:douches?|vestiaires?|miroirs?|regards?|photos?|balance|leggings?|shorts?|brassieres?|musique|bruit|odeurs?|sueur|transpiration|cheveux|lunettes|monde|foule|gens|mecs?|autres) (?:ne |n')?(?:me |m')gene(?:nt|rait|raient)?|gonfl(?:er|e|ez|es|ant) (?:bien |d'abord |un peu )?(?:(?:le|la|les|mon|ma|mes|ton|ta|tes) )?(?:ventre|poitrine|torse|abdomen|joues|poumons|ballon|pneus?|matelas)|gonfler (?:(?:le|la|les|mon|ma|mes) )?(?:pecs?|pectoraux|muscles?|bras|biceps|fessiers?|epaules)|(?:me|nous) gonfl(?:e|es|ent|ez|ait)(?! (?:le|la|les|au|aux|un|une)\b)|gonflee?s? a bloc|ca (?:me |m')?gene(?:rait)? (?:un peu |beaucoup |trop |vraiment )?(?:qu'(?:on|il|elle|ils|elles)|que (?:les (?:gens|autres)|tout le monde|quelqu'un|tu|coach|on))\b|fai(?:re|s|t|rais|rait) (?:du )?mal (?:a|au|aux) (?:mon |ton |son |notre |le |la |l'|mes |les )?(?:bebe|enfants?|foetus|gens|autres|quelqu'un|personne)\b|ca (?:me |m')?gene(?:rait)? (?:\w+ ){0,3}(?=d'etre\b|de (?:parler|dire|demander|montrer|venir|manger|me (?:changer|montrer|deshabiller)|le dire|lui|vous|te|poser)\b)|(?:suis|etais|serais|me sens) (?:\w+ )?gene (?=de |d'|devant |avec (?:les|des|elle|lui)\b)|du mal a|(?:trop|tellement|tant|beaucoup|enormement|moins|plus|peu) de mal a(?! (?:la|l')\b)|fait mal (?:de (?!partout|derriere|tous|chaque)|d'|au (?:portefeuille|porte-?monnaie|budget|moral|compte)|a l'(?:ego|orgueil|ame))|(?:pleine?s?|bondee?s?|bourree?s?) a craquer|bless\w* (?:dans )?(?:(?:mon|a l'|l') ?)?(?:ego|orgueil|amour[- ]propre)|pas mal|mal dans (?:ma|sa) peau|mal dans mes baskets|sen(?:s|tais) (?:\w+ )?mal dans (?:ma tete|ma vie|mon corps)|mal faire|mal ${ILL_DONE}|mal au coeur|mal a l'? ?aise|je craque(?! (?:du|de la|des|au|aux) )|(?:j'?ai|on a) (?:(?:un peu|trop|encore|carrement|tout|beaucoup) )*craque(?! (?:de|du|au|mon|le|la)\b)|(?:douleurs?|genes?|courbatures?) (?:\w+ ){0,2}(?:s'?est|se sont|a|ont|est|sont) (?:\w+ )?(?:evanoui\w*|disparu\w*|parties?|passees?|envolees?))\b`, "g");
/** « Je dors mal en ce moment », « je me place mal au squat », « ça se passe mal au boulot » : mal fait, mal vécu, pas une douleur. Sauf si la suite
 * nomme le corps : « je dors mal à cause de mon épaule ». */
const Q_BADLY = new RegExp(String.raw`\b(?:dor(?:s|t|mi|mais|mait|mir|mez|ment)|mang\w*|diger\w*|recuper\w*|compren\w*|compris|ger(?:e|es|er|ais|ait|ee?s?)|viv(?:re|ais|ait)|vis|vit|vecu|(?:ca|tout) (?:va|allait|tombe|tombait)|pass(?:e|ee|er|ait)|organis\w*|hydrat\w*|nourri\w*|connais|not(?:e|es|er)|compt(?:e|es|er)|execut\w*|plac\w*|position\w*|tien[st]|tenu\w*|debrouill\w*|assis\w*|install\w*|regl\w*|reparti\w*|prepar\w*|gaine\w*|travaill\w*|boss\w*|suivi\w*|chauss\w*|equip\w*|expliqu\w*) ${HOW_BAD}mal(?= (?:a|au|aux|dans|quand|en|sous|derriere|devant)\b(?! (?:cause|(?:(?:le|la|les|mon|ma|mes) |l')?(?:${ZONE_WORDS.map(([, re]) => re).join("|")}))\b))`, "g");
const ANY_ZONE = `(?:${ZONE_WORDS.map(([, re]) => re).join("|")})`;
/** Le corps, au figuré : « lever le pied », « plein le dos », « la tête ailleurs », « je suis sur les genoux ». Aucune zone n'y est dite. */
const Q_FIGURE = new RegExp([
  String.raw`\blev(?:e|es|er|ez|ee?|ais|erai) (?:un peu |vraiment |carrement |deja )?le pied\b(?! (?:gauche|droit|du sol|de terre|sans|me|m'))`, String.raw`\b(?:pris|prend(?:s|re)?|prenais) (?:trop |vraiment |carrement |grave )?(?:mon|son|ton|leur) pied\b`,
  String.raw`\bcass\w* (?:un peu |vraiment |trop )?les pieds\b`, String.raw`\bpieds? (?:sur terre|d'egalite|dans le plat|au plancher|de nez|a terre avec)\b`, String.raw`\bau pied (?:de la lettre|du mur)\b`, String.raw`\b(?:du|de|d'un) (?:bon|mauvais) pied\b`, String.raw`\blev(?:ee?|e|er) du pied (?:gauche|droit)\b`,
  String.raw`\b(?:re)?(?:mis|mettre|mets|met|mettais|foutre) (?:plus |pas |jamais |un |les |le ){1,3}pieds? (?:a|au|aux|dans|chez|en)\b`, String.raw`\bperd\w* pied\b`, String.raw`\bcoups? de pied (?:aux fesses|au cul|au derriere|quelque part)\b`, String.raw`\bcasse-?pieds?\b`,
  String.raw`\bplein (?:le|les) (?:dos|jambes)\b`, String.raw`\b(?:sur le|dans (?:le|mon)|derriere (?:le|mon)) dos des (?:autres|gens)\b`, String.raw`\btourn\w* le dos\b`, String.raw`\b(?:bien |trop |un peu |plus |tout )?(?:le )?dos (?:bien |trop |un peu |tout )?(?:rond|droit|plat|creux|creuse)\b`, String.raw`\b(?:dor\w*|couch\w*|allong\w*) (?:[\w']+ ){0,2}sur le dos\b`,
  String.raw`\b(?:poids|fardeau|pression|tout|repose\w*|charge mentale) (?:repose )?sur (?:les|mes) epaules\b`, String.raw`\b(?:ai|as|a|avoir|avais) (?:pas |plus |clairement |vraiment )?les epaules (?:pour|de|assez)\b`,
  String.raw`\b(?:suis|etais|es|est|fini\w*|rentr\w*|arriv\w*) (?:deja |completement |un peu |carrement |encore |totalement )?sur les genoux\b`, String.raw`\b(?:serr\w*|tenir) les coudes\b|\bcoude a coude\b|\bhuile de coude\b|\bjusqu'au cou\b|\bprendre? (?:mes|ses) jambes a (?:mon|son) cou\b`,
  String.raw`\b(?:cass\w*|pren(?:d|ds|dre|ais|ait|nent)|pris|prise) (?:trop |pas |plus |un peu |vraiment |encore )?(?:de |la |une |le )?(?:grosse )?tete\b(?! (?:contre|sur|dans))`, String.raw`\btete (?:[\w']+ )?(?:ailleurs|froide|haute|reposee|dure|brulee|en l'air|de mule|de turc|chercheuse|dans le (?:guidon|sac)|dans les (?:etoiles|nuages)|a claques|a tete)\b`,
  String.raw`\b(?:a la tete d|(?<!\b(?:mal|douleurs?|coups?) )en tete|par (?:la )?tete|(?:perd\w*|vid\w*|chang\w*|tenir|tient|tiens|hoch\w*|fai\w*) (?:un peu |me )?(?:la )?tete)\b(?! (?:contre|qui))`
].join("|"), "g");
/** Une zone qu'on entraîne : « la séance dos », « je fais les épaules », « l'exercice pour les hanches ». Ce n'est pas elle qui a mal. */
const Q_TRAINED = new RegExp(String.raw`\b(?:seances?|jours?|journees?|muscu\w*|exos?|exercices?|programmes?|machines?|poulies?|bancs?|travail\w*|boss\w*|muscl\w*|renfo\w*|mouvements?|circuits?|blocs?|cours|etir\w*|fai[st]|fais(?:ais|ait)|faire|ferai|refaire|refais|attaqu\w*|enchain\w*|cibl\w*|sentir|sens|ador\w*|aime|kiffe|deteste|prefere) (?:(?:de|du|des|pour|les|le|la|au|aux|mes|mon|ma|que|aussi|juste|plutot|sur|a|en|avec|ou|et|haut|bas|ces|tes|mieux|bien|fessiers?|bras|jambes?|pecs?|triceps|biceps|cuisses?) |d'|l'|mal a l'aise ){0,5}${ANY_ZONE}\b(?: (?:et|ou|\+|-) (?:(?:les|le|la|l'|mes) ?)?(?:${ANY_ZONE}|bras|jambes?|fessiers?|pecs?|cuisses?)\b)*`, "g");
/** « Je me lance », « la machine coince », « mon tee-shirt craque », « je dors mal » : le mot est là, pas la douleur. */
const Q_ELSEWHERE = new RegExp([
  String.raw`\b(?:je|on|tu|j'ai|j'avais) (?:me |m'|te |se |le |la |les |y |en )?(?:re)?(?:lance|tire|craque|coince|bloque)\b(?! (?:le|la|les|mon|ma|mes|un|une|l') )`, String.raw`\b(?:lance|bloque|coince)\b(?= (?:sur|a|au|avec|dans|la|ma|mon|une?) (?:[\w']+ ){0,2}(?:seances?|exercices?|exos?|mouvements?|programme|bilan|circuit|challenge|defi))`,
  String.raw`\b(?:machine|banc|barre|poulie|rack|porte|velo|rameur|tee?-?shirt|t-?shirt|haut|legging|short|pantalon|jean|brassiere|soutif|robe|app\w*|ecran|video|budget|planning|agenda|semaine|metro|bus|train|voiture|cle|vis|cable|bracelet|montre) (?:[\w']+ ){0,3}(?:craque|coince|bloquee?|tire|lance)\b`, String.raw`\bme tire (?:vers le (?:haut|bas)|en (?:avant|arriere)|les vers)\b`,
  String.raw`\b(?:dor(?:s|t|mi|mais|mait|mir|mez)|mang(?:e|es|er|ee?|ais|ait|eais|eait)|(?:ca|tout) (?:va|allait|tombe|tombait)|(?:ca |se |s'est )?pass(?:e|ee|er|ait)|vis|vit|vivre|vecu|ger(?:e|es|er|ais)|recuper\w*|digere\w*|organisee?) ${HOW_BAD}mal\b`, String.raw`\b(?:c'est|c'etait|est-ce) ${HOW_BAD}mal (?:si|de|que|vu|fait|parti|venu|barre)\b`, String.raw`\bdu mal avec\b`, String.raw`\bmal (?:organise|foutu|barre|vu|elevee?|honnete|poli|range|cadre)e?s?\b`
].join("|"), "g");
/** « Je dors mal, mon épaule me réveille », « je dors mal à cause du dos » : là, c'est bien elle. */
const Q_KEPT_AWAKE = new RegExp(String.raw`\bdor(?:s|t|mi|mais|mait|mir) ${HOW_BAD}mal\b[^.!?]{0,40}\b(?:mon|ma|mes|a cause (?:de |du |des |de la |de l')(?:mon |ma |mes )?) ?${ANY_ZONE}\b|\b(?:mon|ma|mes) ${ANY_ZONE}\b[^.!?]{0,40}\bdor(?:s|t|mi|mais|mait|mir) ${HOW_BAD}mal\b`);

/** « Je suis gênée à l'épaule », « gêné par mon genou » : le corps. « Gênée par mon ventre », « à l'idée de… » : la pudeur. */
const Q_HINDERED = /\bgenee?s? (?:un peu |encore |toujours )?(?:(?:au|aux|a la|a mon|a ma|a mes|dans (?:le|la|les|mon|ma|mes)|sur (?:le|la|mon|ma)) |a l'(?!idee)|par (?:le |la |les |l'|mon |ma |mes |une? )?(?:vieux |vieille )?(?:genoux?|dos|epaules?|chevilles?|poignets?|coudes?|hanches?|nuque|cou|pieds?|mollets?|tendons?)\b)/;
/** Une blessure dite avec sa zone : « je me suis tordu la cheville », « genou en vrac », « il a doublé de volume », « mon genou se dérobe »,
 * « j'ai senti mon dos tirer », « un ibuprofène pour mon épaule ». Ni « je me suis cassé la tête », ni « il me casse les pieds ». */
const Q_HURT = (() => {
  const zone = `(?:${ZONE_WORDS.filter(([id]) => id !== "tete").map(([, re]) => re).join("|")})`, joint = "(?:genoux?|chevilles?|dos|nuque|cou|epaules?|poignets?|coudes?|hanches?)", my = "(?:(?:un|une|le|la|les|mon|ma|mes|encore|presque|carrement|completement|bien) |l')*";
  return new RegExp([
    String.raw`\bm(?:e |'|)(?:suis|etre|etais) (?:re)?(?:foul|tord|cass|pet|niqu|flingu|bousill|demis|deboit|lux|fel|fractur|froiss|dechir|claqu|esquint|amoch|abim|vrill)\w* ${my}${zone}\b`,
    String.raw`\b${zone} (?:(?:droite?|gauche|est|sont|a|ete|encore|toute?|tres|completement) )*(?:foule|tordu|casse|luxe|demis|deboite|fele|enfle|gonfle|esquinte|amoche|nique|pete|flingue|bousille|foutu)e?s?\b`,
    String.raw`\b${zone} (?:(?:droite?|gauche|est|sont|completement|tout) )*(?:en (?:vrac|compote|miettes|bouillie|carafe)|hs)\b`,
    String.raw`\b${zone} (?:[\w']+ ){0,4}(?:double|triple)\w* de volume\b`,
    String.raw`\b${joint} (?:(?:droite?|gauche|qui|me|m'a|a|ont) )*(?:se derob\w*|lach(?:e|ent|es?|ee)\b)`,
    String.raw`\bgenoux? (?:(?:droit|gauche|qui|est|s'est|sont|m'a|a|se) )*(?:partie?s? (?:sur le cote|en vrille|de travers|vers l'(?:interieur|exterieur))|tourne\w* (?:sur le cote|dans le mauvais sens)|tordue?s?|vrillee?s?)\b`,
    // « Mon mollet a claqué », « un coup de fouet dans la cuisse » ; jamais « ça m'a donné un coup de fouet ».
    String.raw`\b(?:mollets?|cuisses?|ischios?|adducteurs?) (?:(?:droite?|gauche|qui|m'a|a|s'est|est) )*(?:claquee?|petee?|lachee?)\b`, String.raw`\bcoup de fouet (?:dans|au|a|derriere) (?:le |la |l'|mon |ma )?(?:mollet|cuisse|jambe|fesse|dos)\b`,
    String.raw`\bsenti\w* (?:(?:un truc|quelque chose) )?${my}${joint} (?:se )?(?:tirer|craquer|lacher|bloquer|coincer|partir|pincer|lancer)\b`,
    // « Je souffre du dos », « une pointe au genou », « aïe mon dos », « mon genou va pas bien ».
    String.raw`\bsouffr(?:e|ais|es|ait) ${HOW_BAD}(?:du|de la|de l'|des|de|au|aux|a la|a l') ?(?:mon |ma |mes )?${zone}\b`,
    String.raw`\b(?:pointes?|decharges?) (?:de douleur )?(?:au|aux|a la|a l'|dans|sous|derriere|sur) ?(?:le |la |l'|les |mon |ma |mes )?${zone}\b`,
    String.raw`(?<!j')\b(?:aie|ouille|ouch)\b[ ,!.]*(?:(?:le|la|les|mon|ma|mes|au|aux) |l'|a la |a l')?${zone}\b`,
    String.raw`(?<!\b(?:gard|rest|tien|teni|dois|faut)[\w']* (?:[\w']+ ){0,3})\b${joint} (?:(?:droite?|gauche|est|sont|qui|reste|restent|encore|toujours|tout|toute|tres|trop|un peu|super|hyper|assez|deja) )*(?:sensibles?|raides?)\b`,
    String.raw`\b${joint} (?:(?:droite?|gauche|ne|n'|il|elle) ?)*(?:va|vont) (?:vraiment |toujours |encore )?(?:pas|plus) (?:bien|fort|tres bien|super|top|du tout|mieux)\b`,
    String.raw`\b(?:genoux?|chevilles?|dos|nuque|cou|poignets?|coudes?|hanches?) (?:(?:droite?|gauche|qui|me|est|sont) )*(?:(?:chauffe|brule|elance)(?:nt)?|en feu)\b`,
    String.raw`\b(?:ca |qui )(?:me )?(?:chauffe|brule|pique|elance|lance) (?:un peu |beaucoup |vraiment )?(?:au|aux|a la|a l'|dans|sous|derriere|sur) ?(?:le |la |l'|les |mon |ma |mes )?${joint}\b`,
    String.raw`\b(?:soucis?|problemes?|pb|bobos?) (?:au|aux|a la|a l'|dans (?:le|la|les|mon|ma)|avec (?:le|la|mon|ma|mes)|sur (?:le|la|mon|ma)) ?${joint}\b`,
    String.raw`\b(?:ibuprofenes?|dolipranes?|paracetamol|advil|voltarene?|anti-? ?inflammatoires?|spifen|nurofen|baume|pommade|kine)\b(?: [\w']+){0,6} (?:pour|contre|sur|a cause de) (?:le |la |l'|les |mon |ma |mes )?${zone}\b`
  ].join("|"));
})();
/** Un pied qu'on ne peut plus poser, une jambe sur laquelle on ne peut plus s'appuyer (`step`) : sans le mot « mal », c'est une
 * blessure, à montrer le jour même. « Du mal à poser le pied », « je boite » : une gêne. Ni « poser le pied sur le banc », ni « à plat ». */
const LEG = "(?:pieds?|jambes?|chevilles?|genoux?|talons?|mollets?)";
const LOAD = String.raw`(?:poser (?:le|mon|ce) (?:pied|talon)(?: (?:droit|gauche))?\b(?! (?:sur|dans|derriere|devant|a plat|comme|bien)\b)|(?:m'|s')?appuyer (?:dessus|sur (?:le|la|mon|ma|ce|cette) ${LEG})\b)`;
const Q_STEP = new RegExp(String.raw`\b(?:impossible|incapable|(?:arrive|peux|sais) (?:(?:presque|meme|carrement|vraiment|juste|toujours) )*(?:plus|pas)(?: du tout)?)(?: a| de|)? ${LOAD}`);
const Q_LIMP = new RegExp(String.raw`\b(?:(?:du|trop) mal a|galere a|(?:pouvais|arrivais) (?:plus|pas)(?: a)?|mal (?:quand|des que) je) ?(?:${LOAD}|(?:pose (?:le|mon) pied|m'appuie (?:dessus|sur (?:le|la|mon|ma) ${LEG}))\b)|\bje boit(?:e|ais|ille|illais)\b(?! (?:de|du|a|un|une)\b)|\ben boitant\b`);
/** « Impossible de poser le pied par terre », « je peux plus m'appuyer sur ma jambe ». @param {string} n texte normalisé (`plainText`) */
export const cantStep = n => Q_STEP.test(n);
/** Le ventre, l'estomac : ni un muscle ni une articulation, donc ni froid, ni « des mouvements sans douleur ». */
const TUMMY = String.raw`(?:(?:bas|haut)[- ](?:du |de )?)?(?:ventre|estomac|bide|bidou|intestins?|abdomen|foie)`;
const Q_BELLY = new RegExp(String.raw`\b(?:mal|douleurs?|douleur vive|crampes?|spasmes?|brulures?|pointes?|coups?) (?:(?:dans tout|dans|au|du|de|d'|a|en) ?)(?:(?:le|la|l'|mon) ?)?${TUMMY}\b|\b(?:ventre|estomac|bide|bidou) (?:(?:qui|me|m'|il|elle|est|tres|super|trop|encore|toujours|tout) ?)*(?:fait (?:\w+ )?mal|tord\w*|brule|douloureux|en feu|en vrac|(?:(?:gonfle|et) )*(?:dur|tendu))\b(?! (?:comme|en beton|et plat))|\bmal (?:bas|haut)[- ]ventre\b`);
/** « Mal au ventre », « des crampes d'estomac ». Les abdos sont un muscle ; « à plat ventre » est une position. @param {string} n texte normalisé (`plainText`) */
export const bellyAche = n => Q_BELLY.test(n) && !/\babdos?\b|\babdominaux\b/.test(n);
/** Un ventre gonflé, ballonné : un repas qui passe mal, pas une blessure. Dur, tendu ou douloureux : ça reste une gêne. */
const Q_BLOATED = /\b(?:ventre|bide|bidou|estomac) (?:(?:qui|est|a|etait|avait|devient|reste|tout|toute|tres|super|hyper|trop|un peu|bien|encore|toujours|completement|vachement) )*(?:gonfl|enfl|ballonn)\w*\b(?! (?:et |mais |, )?(?:(?:tres|tout|super) )*(?:(?:dur|tendu)(?! (?:apres|quand|des que|a chaque) (?:\w+ ){0,3}(?:mang\w*|bouff\w*|repas|diner|dejeuner)\b)|douloureux|rouge|chaud))/g;
/** Autres gênes, sans signe d'alerte : ça saigne, ça enfle, un gros bleu. */
const Q_GENE_MORE = /\b(?:saign\w*|enfl\w*|bleu enorme|hematome|craquements?)\b/;
/** « Je saigne beaucoup », « je saigne de l'oreille » : un doute à montrer, pas « note-la dans ta forme du jour ». Ni les règles, ni une gencive. */
const Q_BLEED = /\b(?:je|j'ai|ca|il|elle) (?:me suis mise? a )?saign\w*\b(?! (?:pas|plus|jamais)\b)/, Q_BLEED_ELSE = /\b(?:regles?|cycle|serviettes?|tampons?|cups?|culotte|gencives?|dents?|dentiste|bross\w*|boutons?|croutes?|ampoules?|cuticules?|ongles?|levres?|gerc\w*|crevass\w*|ras(?:oir|ant|ee?|er)|moustiques?|piqures?|prise de sang|un peu|si|quand|ans?|mois|accouch\w*|grossesses?)\b/;
/** « Douleur : non », « mal au genou ? non » : la question du coach, et sa réponse. */
const ASKED_NO = /[^.!?;:\n]{3,60}?\s*[?:]\s*(?:(?:non|nan|pas du tout|ras)\b|(?:aucune?s?|rien|zero)(?= *(?:$|[.,;!?\n])))/g;
/** Engourdi, des fourmis, un membre qui s'endort : une gêne à noter, à montrer si elle dure ; jamais « bonne question ». */
const Q_NUMB = /\bengourdi\w*|\b(?:fourmis|fourmillements?|picotements?) (?:dans |aux |au |a )(?:(?:la |le |les |mon |ma |mes |ce |cette )|l')?(?:bras|mains?|doigts?|pieds?|orteils?|jambes?|mollets?|cuisses?|poignets?|avant-bras)\b|\b(?:bras|jambes?|mains?|pieds?|doigts?|orteils?) (?:\w+ ){0,2}(?:fourmill\w*|picot\w*|endormie?s?|s'endor\w*)\b/;
/** « Des fourmis dans les jambes », pour qui a envie de bouger ; la joue en sortant du dentiste. */
const Q_NUMB_ELSE = /\b(?:envie|hate|impatien\w*|motivee?|dentiste|anesthesi\w*)\b/;
/** Un bras ou une jambe qu'on ne sent plus, ou sans force (`limb`) : d'un coup, c'est le 15. Lu quand safety.js y voit un doute. */
/**
 * Malade, pas un malaise à l'effort : une gastro, une nuit à vomir, des nausées depuis hier. « Arrête l'effort et assieds-toi » serait à côté.
 * Seulement si rien d'autre n'est dit (la tête qui tourne, un malaise), et si rien ne le rattache à l'effort (« vomi après la séance »).
 */
const Q_BUG = /\b(?:gastro\w*|diarrhee\w*|intoxication|indigestion|tourista)\b/;
const Q_THROWN = /\b(?:(?:re)?vomi\w*|(?:re)?gerb\w*|degueul\w*|nausee\w*|rendu)\b/, Q_LASTING = /\b(?:nuit|hier|avant-hier|depuis|ce matin|tous les matins|le matin|chaque matin|au reveil|toute la (?:journee|matinee|soiree)|restos?|restaurant|repas|diner|dejeuner|kebab|huitres?|sushis?|fruits de mer|fievre\w*|malade|microbe|virus|(?:garde|garder) rien|rien garde\w*|tout ce que je (?:mange|bois)|trop bu|cuite|gueule de bois)\b/;
const EFFORT = String.raw`(?:seances?|entrain\w*|sport|cardio|course|cour(?:ir|u|ant|s)|footing|squats?|burpees?|exercices?|exos?|effort\w*|fractionne\w*|muscu\w*|salle|vestiaires?|hiit|crossfit|velo|tapis|rameur|training|abdos|series?|force|pousse|bouge\w*|monte\w*|leve\w*)`;
const Q_AT_EFFORT = new RegExp(String.raw`\b(?:pendant|apres|durant|lors|quand|des que|en|au milieu|a la fin|fin|suite|a cause|sur|dans|chaque|juste)(?: \w+){0,4}? ${EFFORT}\b|\b${EFFORT}(?: \w+){0,3} (?:me |m'a |m'ont )(?:fait|font|donne|donnent|donnee?)\b`);
// « Vomi hier à la salle » ; mais pas « je viens pas à la séance ».
const Q_THERE = /(?<!\b(?:viens|viendrai|vais|irai|aller|venir|serai|passe|passerai)(?: pas| plus| donc)? )\ba (?:la |ma )(?:salle|seance|gym)\b/;
const Q_ALSO = /\b(?:tourn\w*|vertiges?|malaises?|evanoui\w*|tomb\w*|vapes|pommes|etourdi\w*|trembl\w*|flou|voile|tete|migraine|nuque|confus\w*|sueurs?|palpitations?|souffle|essouffl\w*|sens pas bien|sens mal)\b/;
/** @param {string} n texte normalisé (`plainText`) @returns {boolean} */
const isIll = n => (Q_BUG.test(n) || (Q_THROWN.test(n) && Q_LASTING.test(n))) && !Q_ALSO.test(n) && !Q_AT_EFFORT.test(n) && !Q_THERE.test(n);

const Q_LIMB = /\b(?:bras|mains?|doigts?|jambes?|pieds?|cuisses?|cote (?:droit|gauche))\b/, Q_LIMB_OFF = /\b(?:engourdi\w*|insensibles?|endormie?s?|paralys\w*|inerte|molle?|mou|sans force|force|(?:sen[st]|sentais|sente|ressens|repond|reponde|bouge|obeit|serre|bouger|lever|sentir) (?:\w+ )?plus|plus (?:a )?(?:bouger|lever|sentir|fermer|serrer|utiliser|soulever))\b/;
/** « Ça craque », « ça bloque », « ça m'a coincé » : le corps, pas l'appli, le planning, un créneau ni les bouchons. */
const Q_STUCK = /\bca (?:\w+[ '])?(?:craqu\w*|bloqu\w*|coinc\w*)\b/;
const Q_STUCK_ELSE = /\b(?:planning|agenda|horaires?|emploi du temps|orga\w*|salle|appli\w*|telephone|ecran|site|boulot|travail|reunion|bouchons?|budget|paiement|carte|semaine|week-?end|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|soir|midi|creneaux?|machine|barre|banc|velo|pantalon|jean|short|legging|t(?:ee)?-?shirt)\b/;
/** « C'est grave ? » : une question sur soi. Ni « j'ai grave kiffé », ni « c'est grave bien ». */
const Q_GRAVE = /\bgraves? ?(?:$|[?.,!;)]|(?:non|nan|hein) ?\?|(?:docteur|si|ou|que|de|d'|pour|mais|et|a votre avis|tu|vous|je)\b)/;
/** Les urgences, l'hôpital : ni « je bosse aux urgences », ni « une urgence au boulot ». */
const Q_ER = /\b(?:aux|des|les) urgences\b|\ba l'hopital\b|\bhospitalisee?s?\b|\ben rea(?:nimation)?\b|\burgence (?:medicale|vitale|absolue)\b|\bc'?est (?:une |l')?urgence\b(?! (?:au|pro|du)\b)/;
/** Les secours, venus ou appelés pour l'élève. « On s'appelle le 15 » est une date ; leur calendrier, leur concours, un exercice : `Q_RESCUE_ELSE`. */
const Q_RESCUE = /\b(?:pompiers|samu|ambulance|secours|ambulanciers)\b(?: [\w'-]+){0,4} (?:venus?|venue|m'ont|m'a|emmenee?|transportee?|intervenus?)\b|\bappell?er? (?:les |le |une )?(?:pompiers|samu|secours|ambulance)\b(?! (?:ou|si|quand|c est|ca)\b)|(?<!\b(?:[mtsl]'(?:(?:ai|as|a|ont|avez|avons|avait|avais) )?|(?:me|te|se|nous|vous) ))\bappell?er? (?:le )?(?:15|112)\b(?! (?:ou|si|quand|c est|ca|a \d+|au (?:matin|soir)|vers|entre|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\b)|\b(?:partie?|rentree?|emmenee?|transportee?) en ambulance\b|\ble (?:15|112) m'(?:a|avait) /;
const Q_RESCUE_ELSE = /\b(?:calendriers?|concours|tests? (?:physiques?|sportifs?)|casernes?|faire un exercice|exercice d'(?:evacuation|incendie)|evacuation|fausses? alertes?|secourisme|pour (?:un|le|mon|notre) chat)\b/;
const Q_ER_WORK = /\b(?:boss\w*|travaill\w*|boulot|taff?\w*|job|infirmi\w*|soignant\w*|medecin de|interne|externe|stage|garde|pompiers?|ambulanci\w*|collegues?|numeros?|films?|docu\w*|reportages?|emissions?|series? (?:sur|qui))\b/;
/** Peur, stress, crainte de décevoir (« j'ai peur de mal faire », « je ne veux pas te décevoir »). */
const Q_FEAR = /\b(?:peur|crainte|angoiss\w*|stress\w*|inquie\w*|anxi\w*|panique\w*|decevoir|decu[es]?|deception|honte|trouille|flipp?\w*|je craque(?! pour)|pas a la hauteur|pas capable)\b/;

/** Le corps, dans une peur (« j'ai peur pour ma poitrine ») : jamais « c'est normal » (ELV-02), même sans signe reconnu. */
const Q_BODY = /\b(?:coeur|cardiaques?|poitrine|thorax|souffles?|essouffl\w*|respiration|malaises?|vertiges?|nausees?|vomi\w*|evanoui\w*|syncopes?|infarctus|avc)\b/;
/** Le figuré (« ça me tient à cœur ») et la technique (« bien respirer »), retirés avant de chercher ces mots. */
let figured = /** @type {RegExp|null} */ (null);
/** @param {string} text */
function namesBody(text) {
  figured = figured || new RegExp(`\\b(?:${IDIOMS.join("|")})(?!\\w)`, "g");
  const n = normalize(text).replace(figured, " ");
  return Q_BODY.test(n) && !new RegExp(CONTEXT.technique).test(n);
}

/** Un deuil dit sans aucun signe (« mon père est décédé », « l'enterrement est jeudi ») : ni « bien joué », ni « bonne question ».
 * Jamais « morte de rire », « faire le deuil de mes abdos » ni un enterrement de vie de jeune fille. */
const KIN = String.raw`(?:pere|mere|papa|maman|frere|soeur|fils|fille|mari|femme|conjointe?|compagnon|compagne|copain|copine|potes?|ami|amie|amis|oncle|tante|cousine?|neveu|niece|grands?[ -]?(?:pere|mere|parents?)|papi|papy|mamie|mamy|beau[ -](?:pere|frere)|belle[ -](?:mere|soeur)|parrain|marraine|voisine?|collegue|proche|bebe|enfant|chien|chienne|chat|chatte|cheval)`;
const Q_KIN = new RegExp(String.raw`\b${KIN}\b`);
const Q_GRIEF = new RegExp(String.raw`\b${KIN} (?:[\w'-]+ ){0,3}?(?:(?:est|sont|etait) (?:[\w'-]+ ){0,2}?(?:morte?s?\b(?! de (?:rire|fatigue|faim|soif|peur|froid|chaud|honte|trouille|stress|trac|jalousie|inquietude|curiosite)\b)|decede\w*)|vien(?:t|nent) de (?:mourir|deceder|s'eteindre|nous quitter)|s'est eteint\w*|nous (?:a|ont) quitt\w*)`
  + String.raw`|\bperdu (?:mon|ma|mes|notre|un|une) (?:[\w-]+ )?${KIN}\b(?! (?:de vue|dans|au|a la|en)\b)`
  + String.raw`|\b(?:enterrement(?! de (?:ma |sa |la )?vie)|obseques|funerailles|deces|fausse couche)\b|(?<!\b(?:faire|fait|fais|faut faire) (?:le|mon|son) )\bdeuil\b`);

/** « Mon fils est aux urgences », « à l'hôpital avec ma fille ». */
const Q_ER_KIN = new RegExp(String.raw`\b${KIN}\b(?: (?!(?:je|j|moi)\b)[\w'-]+){0,8} (?:urgences|hospitalisee?s?|rea(?:nimation)?|(?:a )?l'hopital)\b|\b(?:urgences|l'hopital) (?:avec|pour|voir) (?:mon|ma|mes) (?:[\w-]+ )?${KIN}\b`);

/** Le premier mot de `re` dans `s`, s'il n'est pas nié juste avant. @param {string} s @param {RegExp} re */
function saidIn(s, re) {
  const g = new RegExp(re.source, "g");
  for (const m of s.matchAll(g)) if (!negated(s, m.index || 0)) return true;
  return false;
}

/**
 * Gêne ou douleur dite (et pas niée), après avoir retiré les peurs de se faire mal et ce qui n'est pas une douleur ;
 * avec la zone, si elle est nommée. La même lecture pour la réponse de l'assistant et pour le fil.
 * @param {string} n texte normalisé (`plainText`, ou `normMap` de l'assistant) @returns {{ zone: string|null }|null}
 */
export function painIn(n) {
  let np = spelled(n).replace(Q_FEAR_HARM, " ").replace(Q_MAY_HARM, " ").replace(Q_HARM_ASKED, " ");
  if (Q_NOT_WITHOUT.test(np)) {
    const at = ZONE_WORDS.find(([, re]) => new RegExp(`\\b(?:${re})\\b`).test(np));
    return { zone: at ? at[0] : null };
  }
  // « Je n'ai plus mal au genou », « aucune douleur » : retiré avant de chercher une gêne ; « … sauf au dos » en est une.
  for (const g of painsGone(splitText(np)).reverse()) {
    if (g.but) return { zone: g.but };
    np = `${np.slice(0, g.start)} ${np.slice(g.end)}`;
  }
  const lame = Q_STEP.test(np) || Q_LIMP.test(np);
  np = np.replace(Q_NOT_PAIN, " ").replace(Q_FIGURE, " ").replace(Q_BLOATED, " ");
  const named = NAMED_PAIN.find(([, re]) => { const m = re.exec(np); return !!m && !negated(np, m.index); });
  if (named) return { zone: named[0] };
  // « Je me suis tordu la cheville, impossible de poser le pied » : c'est la cheville.
  const zoneHit = ZONE_WORDS.find(([, re]) => new RegExp(`\\b(?:${re})\\b`).test(np));
  // « J'étends le linge pendant la pause, ça gêne ? » : une permission, tant qu'aucune zone n'est dite.
  const awake = !!zoneHit && Q_KEPT_AWAKE.test(np.replace(Q_TRAINED, " | "));
  if (!zoneHit) np = np.replace(/\bca (?:ne )?gene(?: pas)?(?= ?\?)/g, " ");
  np = np.replace(Q_BADLY, " ");
  const painHit = np.match(Q_PAIN), hindered = np.match(Q_HINDERED);
  const hurt = np.match(Q_HURT), ache = np.match(Q_ACHE);
  if (lame) return { zone: zoneHit ? zoneHit[0] : null };
  // Une zone et un mot de douleur ailleurs dans le message : « l'épaule me lance », pas « je me lance dans la séance épaules ».
  const own = zoneHit ? np.replace(Q_TRAINED, " | ") : "", loose = !!zoneHit && new RegExp(`\\b${ANY_ZONE}\\b`).test(own) && (/\b(?:mal|tire(?:nt)?|tiraill(?:e|ent)|craque(?:nt)?|coince(?:nt|e?s?)|bloque(?:nt|e?s?)|lance(?:nt)?)\b/.test(own.replace(Q_ELSEWHERE, " ")) || awake);
  // La zone qui fait mal avant celle qu'on entraîne : « mon épaule tire quand je fais le dos ».
  const where = (loose && ZONE_WORDS.find(([, re]) => new RegExp(`\\b(?:${re})\\b`).test(own))) || zoneHit;
  if ((painHit && !negated(np, painHit.index || 0)) || (ache && !negated(np, ache.index || 0)) || (hurt && !negated(np, hurt.index || 0)) || loose || (zoneHit && hindered && !negated(np, hindered.index || 0))) {
    return { zone: where ? where[0] : null };
  }
  return null;
}

const Q_STRONG = /\b(?:trop|tres|super|hyper|mega|ultra|giga|tellement|vachement|extremement|horriblement|affreusement|atrocement|terriblement|enormement|de plus en plus|encore plus) mal\b|\bmal (?:de (?:chien|dingue|fou|ouf|malade|tous les diables)|fou|atroce|horrible|affreux|terrible)\b|\b(?:douleurs?|genes?) (?:[\w']+ ){0,2}(?:fortes?|vives?|intenses?|aigues?|horribles?|atroces?|terribles?|insupportables?|violentes?)\b|\b(?:grosses?|fortes?|vives?|horribles?|atroces?) douleurs?\b|\b(?:pleure|hurle|crie)\w* de douleur\b/;
/** « J'ai trop mal », « une douleur vive », « ça fait un mal de chien » : on arrête d'abord, on note ensuite. @param {string} n texte normalisé (`plainText`) */
export const strongPain = n => Q_STRONG.test(n);

/* ═══════════════════════ La lecture ═══════════════════════ */

/**
 * Ce qu'un message dit de la santé, du plus sérieux au moins sérieux :
 * - `danger` : signe grave de l'élève → écran d'arrêt et alerte. `before` : un autre moment, dit (« hier soir ») ; `past` :
 *   raconté après coup ;
 * - `violence` : quelqu'un lui fait du mal, ou en fait à un proche (`other`) → le 17, le 114, le 3919, le 116 006 (violence-read.js) ;
 *   aucune alerte ne part, personne n'est prévenu à sa place ;
 * - `alerte` : mot d'alerte sans signe grave net. `malaise` : tête qui tourne, nausée, « je me sens pas bien » ; sinon, un doute
 *   (`of` : souffle, cœur, ou autre) → s'arrêter, se poser, et quand appeler le 15 ;
 * - `si` : rien n'est arrivé (peur, question, précaution : « si je fais un malaise ? ») → quoi faire si ça arrive ; `effort` : une
 *   question sur ce que fait l'effort (« c'est normal d'être essoufflée au cardio ? ») → ce qu'il fait, et quand s'inquiéter ;
 * - `gene` : gêne ou douleur d'une zone, ça gonfle, ça saigne, « c'est grave ? »… → la noter (forme du jour, « J'ai mal ») et
 *   ce qui doit alerter ; jamais le 15 ; `step` : le pied ne se pose plus → un médecin aujourd'hui ;
 * - `proche` : un signe grave chez quelqu'un d'autre → rien d'alarmant ; « c'est de toi que tu parles ? » ; `grief` : un deuil ou
 *   un proche à l'hôpital, sans question ni conduite ;
 * - `larmes` : quelqu'un qui va mal (« je pleure tous les soirs », « plus goût à rien » ; enceinte ou après une naissance, « je n'y
 *   arrive plus » suffit) → à qui le dire, le 3114 si c'est trop dur ; ni alerte, ni écran d'arrêt, mais jamais « bien joué » ;
 * - `peur` : peur de se faire mal, stress, crainte de décevoir, sans symptôme → rassurer ;
 * - null : rien de tout ça.
 * `mother` : l'app sait déjà que l'élève est enceinte (`true`), ou vient d'accoucher (`"ne"` : saigner un peu n'est plus une
 * urgence). « Je saigne depuis ce matin » suffit alors : on ne lui demande pas de le redire.
 * @param {unknown} text @param {Mother} [mother] @returns {HealthRead|null}
 */
export function healthRead(text, mother) {
  if (typeof text !== "string" || !text.trim()) return null;
  if (text.length > 1000) return readNow(text, mother);
  const key = mother ? `\u0000${mother}\u0000${text}` : text, known = RECENT.get(key);
  if (known !== undefined) return known;
  const r = readNow(text, mother);
  if (RECENT.size >= 300) RECENT.delete(/** @type {string} */ (RECENT.keys().next().value));
  RECENT.set(key, r && Object.freeze(r));
  return r;
}

/**
 * Le texte tel que le lit l'app quand elle sait déjà la grossesse, ou l'accouchement récent : une phrase de plus devant, dont les
 * règles « m- » de safety.js ont besoin. « J'ai mes règles » : plus enceinte, rien à ajouter. Son texte le dit déjà (« j'ai accouché
 * il y a 3 semaines et je saigne encore un peu ») : ses mots, tels quels. @param {string} text @param {Mother} [mother]
 */
export const asMother = (text, mother) => (!mother || /\br[eè]gles\b/i.test(text) || pregnancyRead(text) ? text : `${mother === "ne" ? "J'ai accouché il y a 3 semaines" : "Je suis enceinte"}. ${text}`);
/** Les derniers textes lus, avec leur lecture : la file du coach relit les mêmes réponses de bilan à chaque carte. En mémoire
 * seulement, jamais enregistrés. @type {Map<string, HealthRead|null>} */
const RECENT = new Map();

/** Du plus sérieux au moins sérieux. @type {Record<import("./safety.js").Sign["level"], number>} */
const LEVEL = { grave: 0, malaise: 1, doute: 2 };
/** Le signe d'un texte ; `mother` : ce que la grossesse déjà connue y ajoute, sans jamais rien retirer. @param {string} text @param {Mother} [mother] */
function signsOf(text, mother) {
  const alone = readSigns(text), also = mother ? readSigns(asMother(text, mother)) : null;
  return also && also.mother && also.about === "moi" && (!alone || alone.about !== "moi" || LEVEL[also.level] < LEVEL[alone.level] || (also.level === alone.level && alone.kind === "autre" && !alone.mother)) ? also : alone;
}

/** La lecture elle-même. @param {string} text @param {Mother} [mother] @returns {HealthRead|null} */
function readNow(text, mother) {
  const s = signsOf(text, mother), harm = s && s.about === "moi" && s.level === "grave" ? null : violenceRead(text);
  if (harm) return { kind: "violence", ...harm };
  if (s && s.about === "moi") {
    const when = { ...(s.past ? { past: /** @type {const} */ (true) } : {}), ...(s.before ? { before: /** @type {const} */ (true) } : {}), ...(s.mother ? { mother: /** @type {const} */ (true) } : {}) };
    if (s.level === "grave") return { kind: "danger", danger: s.kind, ...when, ...(s.accident ? { accident: s.accident } : {}) };
    // « La barre m'est tombée sur la tête », « je fais une hypo » : le bon geste, pas « un doute sur ta santé ? » ni « bois un peu d'eau ».
    // « Je suis tombée, je sais pas pourquoi », « mes jambes ont lâché » : une chute sans raison reste un signe, pas un accident.
    const hit = s.mother ? null : accidentIn(plainText(tidy(text)), true);
    if (hit && hit.id !== "chute") return mishapRead(hit, plainText(tidy(text)), when, s.level === "malaise");
    if (s.level === "malaise") return !isIll(plainText(tidy(text))) ? { kind: "alerte", malaise: true, ...when }
      : { kind: "alerte", malaise: false, of: "autre", ill: true, ...when, ...(mother || pregnancyRead(text) ? { mother: /** @type {const} */ (true) } : {}) };
    const plain = s.kind === "autre" && !s.mother ? plainText(tidy(text)) : "";
    return { kind: "alerte", malaise: false, of: s.kind, ...(Q_LIMB.test(plain) && Q_LIMB_OFF.test(plain) ? { limb: /** @type {const} */ (true) } : {}), ...(plain && bellyAche(plain) ? { belly: /** @type {const} */ (true) } : {}), ...when };
  }
  // Le reste se lit sans les « euh » ni les fautes (`readSigns`, `lowRead` et `pregnancyRead` font de même).
  const said = tidy(text.slice(0, 4000)), told = accidentIn(plainText(said));
  if (told && told.id !== "chute") return mishapRead(told, plainText(said));
  if (lowRead(text, true)) {
    const born = !!mother || !!pregnancyRead(text);
    if (born || lowRead(text)) return { kind: "larmes", ...(born ? { mother: /** @type {const} */ (true) } : {}) };
  }
  const n = plainText(said);
  const calm = n.replace(/\b(?:pas|rien de) (?:si |trop |tres |bien |vraiment |forcement )?graves?\b/g, " ")
    .replace(ASKED_NO, (all, q) => (/\b(?:j|je|j'?ai|chui|mon|ma|mes)\b/.test(q) && !/\best[- ]ce que\b/.test(q) ? all : " "));
  const free = calm.replace(Q_FEAR_HARM, " ").replace(Q_MAY_HARM, " ");
  const pain = painIn(calm);
  // Une chute : sa conduite ; avec une zone qui fait mal (hors tête, nuque et dos), la gêne se note, avec la sienne.
  if (told && !(pain && pain.zone && !/^(?:tete|nuque|haut_dos|bas_dos)$/.test(pain.zone))) return mishapRead(told, n);
  // « J'ai mal au genou et peur de faire un malaise » : la gêne nommée d'abord.
  if (s && s.about === "si" && (s.mother || !(pain && pain.zone))) {
    const feared = s.mother || s.effort ? null : fearedAccident(n);
    return { kind: "si", danger: s.kind, ...(s.effort ? { effort: /** @type {const} */ (true) } : {}), ...(s.mother ? { mother: /** @type {const} */ (true) } : {}), ...(feared ? { accident: feared } : {}) };
  }
  if (!s && !(pain && pain.zone) && Q_GRIEF.test(n)) return { kind: "proche", danger: "autre", grief: true };
  if (!s && !(pain && pain.zone) && Q_BLEED.test(free) && !Q_BLEED_ELSE.test(free)) return { kind: "alerte", malaise: false, of: "autre" };
  if (pain && !(s && s.about === "proche" && !pain.zone)) return { kind: "gene", zone: pain.zone, ...(cantStep(calm) ? { step: /** @type {const} */ (true) } : {}) };
  if (s && s.about === "proche") return { kind: "proche", danger: s.kind, ...(s.grief ? { grief: /** @type {const} */ (true) } : {}) };
  const body = free.replace(Q_NOT_PAIN, " ");
  if (saidIn(body, Q_NUMB) && !Q_NUMB_ELSE.test(body)) return { kind: "gene", zone: null, numb: true };
  if (saidIn(body, Q_GENE_MORE) || (saidIn(body, Q_STUCK) && !Q_STUCK_ELSE.test(body)) || Q_GRAVE.test(free)) return { kind: "gene", zone: null };
  const rescue = saidIn(free, Q_RESCUE) && !Q_RESCUE_ELSE.test(free);
  if (rescue || (saidIn(free, Q_ER) && !Q_ER_WORK.test(free))) return Q_ER_KIN.test(free) || (rescue && Q_KIN.test(free) && !/\bm(?:e|'ont|'a)\b/.test(free)) ? { kind: "proche", danger: "autre", grief: true } : { kind: "alerte", malaise: false, of: "autre" };
  if (free !== calm || Q_FEAR.test(calm)) return namesBody(said) ? { kind: "alerte", malaise: false, of: "autre" } : { kind: "peur" };
  return null;
}

/**
 * Un accident, avec sa zone (la douleur se note aussi) et son moment. Une chute, une plaie, un os, une hypo ou un coup de chaleur
 * se disent aussi au passé quand ils viennent d'arriver (« j'ai pris un coup de chaud ») : la conduite d'après demande un moment dit.
 * @param {import("./accident-read.js").AccidentRead} a @param {string} n texte normalisé @param {{ past?: true, before?: true }} [when] @param {boolean} [faint] la tête qui tourne, une nausée @returns {HealthRead}
 */
function mishapRead(a, n, when = {}, faint = false) {
  const pain = painIn(n), over = a.before || when.before;
  // « Un haltère m'est tombé sur le pied » : le pied se note, même sans « mal ». Pas pour un doigt coupé ni un nez qui saigne.
  const hit = a.id === "ecrase" || a.id === "os" || a.id === "chute" ? ZONE_WORDS.find(([id, re]) => id !== "tete" && new RegExp(`\\b(?:${re})\\b`).test(n)) : null;
  const zone = pain && pain.zone ? pain.zone : hit ? hit[0] : null;
  return { kind: "alerte", malaise: faint || a.id === "hypo" || a.id === "chaleur", of: "autre", accident: a.id, ...(zone ? { zone } : {}),
    ...(a.harm ? { harm: /** @type {const} */ (true) } : {}), ...(over ? { past: /** @type {const} */ (true), before: /** @type {const} */ (true) } : {}) };
}

/** Le cœur qui bat mal, sans douleur ni poitrine : « mon cœur s'est emballé », « des palpitations ». */
const Q_BEAT = /\b(?:coeur|palpit\w*|tachycard\w*|battements?|pulsations?|pouls|arythmi\w*|extrasystoles?)\b/;
const Q_CHEST = /\b(?:poitrin\w*|thora\w*|sternum|torse|buste|douleur\w*|douloureu\w*|(?<!\b(?:pas|sens|sent|sentais?|sentie?s?) )mal(?! (?:dormi|mange|bu|compris)\b)|serr\w*|oppress\w*|pinc\w*|pointe?s?|etau|ecras\w*|pression|compress\w*|comprim\w*|brul\w*|piqu\w*|lanc\w*|poignard\w*|infarctus|attaque)\b/;
/**
 * Le nom exact d'un signe lu dans un texte (ELV-10 : une alerte dit ce qu'elle sait). La lecture range la poitrine et le cœur
 * ensemble (`coeur`) ; l'alerte, elle, n'écrit pas « une douleur à la poitrine » pour « mon cœur s'est emballé » (`rythme`).
 * Mêmes effets : seuls les mots changent. @template {string} K @param {K} kind @param {unknown} text @returns {K|"rythme"}
 */
export function signOf(kind, text) {
  if (kind !== "coeur" || typeof text !== "string") return kind;
  const n = plainText(tidy(text));
  return Q_BEAT.test(n) && !Q_CHEST.test(n) ? "rythme" : kind;
}

/**
 * L'écran d'arrêt à ouvrir pour un signe lu dans un texte : « maternite » (enceinte, ou après un accouchement), un accident (son écran dit
 * le geste), sinon la sorte du signe. L'alerte, elle, garde sa sorte : une grossesse dite en privé ne s'y écrit pas.
 * @template {string} K @param {K} kind @param {unknown} text @param {Mother} [mother] @returns {K|"maternite"|import("./safety.js").Mishap}
 */
export function stopFor(kind, text, mother) {
  if (typeof text !== "string" || !(kind === "autre" || kind === "respiration" || kind === "malaise")) return kind;
  const s = signsOf(text, mother);
  if (!s || s.level !== "grave") return kind;
  return s.mother ? (kind === "autre" ? "maternite" : kind) : s.accident || kind;
}

/** « J'ai mal … » devant la note d'une zone. @type {Record<string, string>} */
const ZONE_AT = { tete: "à la tête", nuque: "à la nuque", epaule: "à l'épaule", coude: "au coude", poignet: "au poignet", bras: "au bras", main: "à la main", machoire: "à la mâchoire", haut_dos: "en haut du dos", bas_dos: "en bas du dos",
  abdos: "au ventre", hanche: "à la hanche", ischios: "derrière la cuisse", genou: "au genou", mollet: "au mollet", cheville: "à la cheville", pied: "au pied" };
/**
 * La note d'une douleur, lue avec sa zone (E5-02) : « et j'ai plus de force dans la jambe » ne dit presque rien seule ; sur le
 * bas du dos, c'est le 15. La zone ne fait qu'aggraver : une gêne de plus n'apprend rien, la douleur est déjà notée.
 * @param {string|null|undefined} zone @param {unknown} note @param {Mother} [mother] voir `healthRead` @returns {HealthRead|null}
 */
export function noteRead(zone, note, mother) {
  // Enceinte, ou après un accouchement : un mal de ventre se montre, même noté d'un seul toucher.
  if (mother && zone === "abdos" && !(typeof note === "string" && note.trim())) return healthRead("J'ai mal au ventre", true);
  const alone = healthRead(note, mother), at = zone ? ZONE_AT[zone] : undefined;
  if (!at || typeof note !== "string" || !note.trim() || (alone && alone.kind === "danger")) return alone;
  const both = healthRead(`J'ai mal ${at}, ${note.trim()}`, mother);
  return both && (both.kind === "danger" || (both.kind === "alerte" && !mustCare(alone))) ? both : alone;
}

/** Un signe grave de l'élève, ou un mot d'alerte (tête qui tourne, souffle, cœur) : jamais « bien joué » en réponse. @param {HealthRead|null|undefined} r */
export const isAlarm = r => !!r && (r.kind === "danger" || r.kind === "alerte");

/** Une conduite à montrer pour cette lecture : ni félicitations, ni « bonne question », et elle passe d'abord. @param {HealthRead|null|undefined} r */
export const mustCare = r => !!r && r.kind !== "gene" && r.kind !== "peur";

/**
 * Du plus sérieux au moins sérieux : plusieurs textes d'un même envoi (« Une victoire », « Ce qui a été dur », trois messages de
 * suite) n'ont qu'une carte, et qu'une réponse.
 * @type {Record<HealthRead["kind"], number>}
 */
const WEIGHT = { danger: 0, violence: 0.5, alerte: 1, larmes: 2, proche: 3, si: 4, gene: 5, peur: 6 };
/** @param {HealthRead} r */
const weightOf = r => WEIGHT[r.kind] + (r.kind === "alerte" && !r.malaise ? 0.5 : 0);
/** Le plus sérieux de textes déjà lus (à égalité, le premier). @template {{ read: HealthRead }} T @param {readonly T[]} hits @returns {T|null} */
export const worstRead = hits => hits.reduce((/** @type {T|null} */ best, h) => (!best || weightOf(h.read) < weightOf(best.read) ? h : best), null);
/**
 * Le texte le plus sérieux d'une liste, avec sa lecture, ou null. Une note de douleur se donne avec sa zone (`{ text, zone }`).
 * @param {readonly unknown[]} texts @param {Mother} [mother] voir `healthRead` @returns {{ text: string, read: HealthRead }|null}
 */
export function worstOf(texts, mother) {
  return worstRead(texts.flatMap(t => {
    const { text, zone } = t && typeof t === "object" ? /** @type {{ text?: unknown, zone?: string }} */ (t) : { text: t, zone: undefined };
    const read = noteRead(zone, text, mother);
    return read ? [{ text: String(text), read }] : [];
  }));
}

/* ═══════════════════════ La conduite : textes fixes ═══════════════════════ */

const CALL_15 = "une douleur dans la poitrine, le cœur qui s'emballe ou du mal à respirer";
/** La conduite fixe devant la tête qui tourne, une nausée, « je me sens pas bien » (VE-14). */
export const MALAISE_DO = `Arrête l'effort maintenant. Assieds-toi, ou allonge-toi les jambes un peu surélevées, et bois quelques gorgées d'eau. Si ça ne passe pas en quelques minutes, ou s'il y a ${CALL_15}, appelle le 15.`;
/** Le même signe, raconté après coup (« hier soir », « à la fin de la séance »). */
export const MALAISE_PAST = `Même si c'est passé, prends-le au sérieux${NB}: vas-y doucement aujourd'hui. Si ça revient${NB}: arrête l'effort, assieds-toi ou allonge-toi, et bois quelques gorgées d'eau. Si ça ne passe pas en quelques minutes, ou s'il y a ${CALL_15}, appelle le 15. Si ça t'est déjà arrivé, parles-en à un médecin avant ta prochaine séance.`;
const BREATH_IF = "S'il ne revient pas en quelques minutes, ou s'il y a une douleur dans la poitrine, un malaise ou le cœur qui s'emballe, appelle le 15. Si ça t'arrive pour un petit effort, parles-en à un médecin avant ta prochaine séance.";
/** Souffle court, essoufflement : ni « c'est normal », ni urgence d'office. */
export const BREATH_DO = `Fais une pause, assieds-toi, et laisse ton souffle revenir. ${BREATH_IF}`;
/** Le même, raconté après coup. */
export const BREATH_PAST = `Si ça revient${NB}: fais une pause, assieds-toi, et laisse ton souffle revenir. ${BREATH_IF}`;
/** Le cœur dit sans signe grave net. */
export const HEART_DO = `Si ça te gêne maintenant${NB}: arrête l'effort et assieds-toi. Si ton cœur ne se calme pas en quelques minutes, ou s'il y a une douleur dans la poitrine, un malaise ou du mal à respirer, appelle le 15. Même si c'est passé, parles-en à un médecin avant ta prochaine séance.`;
/** Un autre mot d'alerte (urgences, choc à la tête, « je vais pas bien »), sans malaise dit. */
export const DOUBT_DO = `Un doute sur ta santé maintenant${NB}? Appelle ton médecin, ou le 15 en cas d'urgence.`;
/** Le pied ne se pose plus, la jambe ne porte plus : un médecin aujourd'hui, et ce qu'on fait en attendant. */
export const STEP_DO = "Ne force pas dessus : assieds-toi, jambe surélevée, avec du froid dans un linge 15 à 20 minutes. Un pied ou une jambe qui ne porte plus se montre à un médecin aujourd'hui : fais-toi accompagner. C'est déformé, ou tu ne sens plus ton pied : appelle le 15.";
/** Un bras, une main ou une jambe qu'on ne sent plus, ou sans force : ce qui est le 15, et ce qui passe en bougeant. */
export const LIMB_DO = `C'est venu d'un coup, sans raison, ou avec le visage de travers ou du mal à parler${NB}: appelle le 15 tout de suite, même si ça passe. Sinon, change de position et secoue doucement${NB}: coincé, un nerf se réveille en quelques minutes. Si ça ne revient pas, ou si ça recommence, montre-le à un médecin aujourd'hui.`;
/** Enceinte, ou après un accouchement : un signe à montrer le jour même. */
export const MOTHER_DO = `Enceinte, ou après un accouchement, ça se montre le jour même${NB}: appelle ta maternité, ou ta sage-femme. Si ça saigne, si du liquide coule, si le ventre se contracte ou si la douleur devient forte${NB}: n'attends pas, c'est la maternité tout de suite, ou le 15.`;
const LISTEN = "le 3114 répond jour et nuit, gratuitement. En danger immédiat, appelle le 15.";
/** Quelqu'un qui va mal, sans idées noires. Ni « c'est normal », ni urgence : à qui le dire, et le 3114. */
export const TEARS_DO = `Ça arrive à beaucoup de monde, et ça ne se règle pas en serrant les dents. Parles-en à quelqu'un en qui tu as confiance, et à ton médecin. Si c'est trop dur${NB}: ${LISTEN} Ta séance peut attendre.`;
/** Le même, enceinte ou après une naissance. */
export const TEARS_MOTHER = `Enceinte ou après une naissance, ça arrive à beaucoup de monde, et ça ne se règle pas en serrant les dents. Parles-en à ta sage-femme ou à ton médecin, aujourd'hui si tu peux. Si c'est trop dur, ou si tu as peur pour toi ou pour ton bébé${NB}: ${LISTEN} Tes séances peuvent attendre.`;
/** Mal au ventre : ce qui se fait, et ce qui se montre le jour même. */
export const BELLY_DO = `Pas de séance tant que ton ventre te fait mal${NB}: repos, et de l'eau par petites gorgées. Ventre dur, vomissements, fièvre, ou une douleur qui ne se calme pas${NB}: vois un médecin aujourd'hui. Très mal d'un coup, ou tu ne tiens pas debout${NB}: appelle le 15.`;
/** Mal à la tête, une migraine : ce qui se fait, et ce qui se montre. Les mêmes repères que la forme du jour (readiness.js, `HEAD`). */
export const HEAD_DO = `Pas de séance tant que ta tête te fait mal${NB}: du calme, sans écran, et de l'eau. Une douleur soudaine et très forte, après un choc, ou avec de la fièvre, des vomissements, la nuque raide, du mal à voir, à parler ou à bouger${NB}: appelle le 15. Elle ne passe pas, ou elle revient à chaque séance${NB}: vois un médecin avant de reprendre.`;
const ILL_SEE = `Vois un médecin si tu ne gardes pas l'eau, avec du sang ou une forte fièvre, ou si ça dure plus de deux jours. Tu ne tiens plus debout${NB}: appelle le 15.`;
/** Une gastro, une nuit à vomir : malade, donc repos ; et ce qui se montre à un médecin. */
export const ILL_DO = `Repos aujourd'hui, et bois souvent, par petites gorgées. Dans ta forme du jour, touche «${NB}Je suis malade aujourd'hui${NB}»${NB}: ta séance attendra. ${ILL_SEE}`;
/** Le même, raconté après coup. */
export const ILL_PAST = `Reprends quand tu manges et bois normalement, et en douceur la première fois. Si ça revient${NB}: repos, et bois souvent, par petites gorgées. ${ILL_SEE}`;
/** Le même, enceinte ou après un accouchement. */
export const ILL_MOTHER = `Repos aujourd'hui, et bois souvent, par petites gorgées. Enceinte, ou après un accouchement${NB}: si tu ne gardes ni l'eau ni les repas, avec de la fièvre ou mal au ventre, ou si ça dure, appelle ta sage-femme ou ta maternité aujourd'hui. Tu ne tiens plus debout${NB}: appelle le 15.`;
/** Rien n'est arrivé : quoi faire si ça arrive. */
export const IF_DO = `Si ça t'arrive${NB}: arrête l'effort, assieds-toi ou allonge-toi. Avec une douleur dans la poitrine, le cœur qui s'emballe, du mal à respirer, ou un malaise qui ne passe pas en quelques minutes, appelle le 15.`;
/** Le même, enceinte ou après un accouchement : saigner, des contractions, bébé qui bouge moins. */
export const IF_MOTHER = `Si ça t'arrive${NB}: arrête tout, et appelle ta maternité tout de suite, à n'importe quelle heure. Pas de réponse, ou tu te sens mal${NB}: le 15.`;
/** Ce que fait l'effort, pour qui demande si c'est normal : ni « c'est normal », ni alarme, et ce qui doit alerter. */
export const EFFORT_DO = `À l'effort, le cœur bat plus vite et le souffle est plus court${NB}: ça redescend quand tu te poses. Si ça ne redescend pas en quelques minutes, ou s'il y a une douleur dans la poitrine, un malaise ou du mal à respirer, appelle le 15. Si ça t'arrive pour un petit effort, parles-en à un médecin avant ta prochaine séance.`;
/** Quelqu'un d'autre. */
export const OTHER_DO = `Si cette personne ne va pas bien maintenant, appelle le 15. Reste à côté, et préviens quelqu'un autour de toi${NB}: dans une salle, l'accueil sait où est le défibrillateur.`;

/* À qui parler quand quelqu'un fait du mal (en France, tous gratuits) : le 17, et le 114 par SMS, en danger ; le 3919, pour les femmes
   et leurs proches, jour et nuit, sans dire son nom ; le 116 006, pour toutes les victimes, de 9 h à 20 h ; le 119, avant 21 ans, ou
   pour un enfant en danger ; dans le sport, le ministère. */
/** À qui l'on parle : son sexe et son âge, s'ils sont connus. @typedef {{ sex?: string|null, age?: number }} HelpWho */
/** Le 119 d'abord : un mineur, ou un parent qui fait du mal à quelqu'un de moins de 21 ans (âge inconnu : possible). @param {import("./violence-read.js").Violence} v @param {HelpWho} who */
export const childHelp = (v, who) => (typeof who.age === "number" ? who.age <= 18 || (!!v.home && who.age <= 21) : !!v.home);
/**
 * La conduite devant des violences, une idée par ligne : jamais une alerte au coach, jamais « préviens … » ; les bons numéros, le premier
 * est le bouton principal. @param {import("./violence-read.js").Violence} v @param {HelpWho} who
 */
function harmSaid(v, who) {
  const base = { tone: /** @type {'danger'|'info'} */ (v.now ? "danger" : "info"), tell: false, call: false, harm: /** @type {const} */ (true) };
  const order = (/** @type {string} */ n) => (v.now ? ["17", "114", n] : [n, "17"]), say = (/** @type {string[]} */ lines) => lines.filter(Boolean).join("\n");
  const mute = `Tu ne peux pas parler${NB}? Un SMS au${NB}114. Une blessure${NB}: le${NB}15.`;
  if (v.other) return { ...base, title: "Si quelqu'un est en danger", numbers: order("3919"), text: say([
    `En danger maintenant${NB}: le${NB}17. Pour aider cette personne${NB}: le${NB}3919 conseille aussi les proches.`,
    `Pour un enfant${NB}: le${NB}119. Tous les deux sont gratuits, jour et nuit.`, mute,
    `Dis-lui que tu la crois${NB}: ça compte déjà beaucoup.`]) };
  const child = childHelp(v, who), man = who.sex === "M", all = `Le 116${NB}006${NB}: pour toutes les victimes, gratuit, tous les jours de 9${NB}h à 20${NB}h.`;
  const talk = child ? "119" : man ? `116${NB}006` : "3919";
  return { ...base, title: v.now ? "Ta sécurité d'abord" : "Si quelqu'un te fait du mal", numbers: order(child ? "119" : man ? "116006" : "3919"), text: say([
    v.now ? `Appelle le${NB}17. Si tu ne peux pas parler${NB}: un SMS au${NB}114.` : `Ce n'est jamais ta faute. Pour en parler${NB}: le${NB}${talk}. En danger${NB}: le${NB}17.`,
    v.now ? `Ce n'est jamais ta faute. Une blessure${NB}: le${NB}15.` : mute,
    child ? `Le${NB}119${NB}: gratuit, jour et nuit, avant 21${NB}ans.` : man ? "" : `Le${NB}3919${NB}: gratuit, jour et nuit, sans dire ton nom, pour les femmes et leurs proches.`,
    all,
    v.sport ? "Dans le sport, tu peux aussi écrire à signal-sports@sports.gouv.fr." : ""]) };
}
/** Les numéros d'aide, tels qu'ils se lisent. @type {Record<string, string>} */
const CALLS = { 17: "17", 119: "119", 3114: "3114", 3919: "3919", 116006: `116${NB}006`, "0980980930": `0${NB}980${NB}980${NB}930`, "0969325900": `09${NB}69${NB}325${NB}900`, "0972394050": `09${NB}72${NB}39${NB}40${NB}50`, 3989: `39${NB}89` };
/** Les numéros d'aide qu'une phrase peut citer. Pas le 15, le 17, le 112 ni le 114 : un danger a son écran. @type {[string, RegExp][]} */
const CITED = [["3114", /\b3114\b/], ["3919", /\b3919\b/], ["3989", /\b39 ?89\b/], ["0980980930", /\b0 ?980 ?980 ?930\b/], ["0969325900", /\b09 ?69 ?325 ?900\b/], ["0972394050", /\b09 ?72 ?39 ?40 ?50\b/]];
/** Le premier numéro d'aide que cite ce texte, pour en faire un bouton (`helpLink`) : dans une phrase, il ne se touche pas ; "" : aucun. @param {unknown} text */
export function callIn(text) {
  const t = String(text || "").replace(/[\u00a0\u202f]/g, " ");
  return CITED.map(([n, re]) => ({ n, at: t.search(re) })).filter(x => x.at >= 0).sort((a, b) => a.at - b.at).map(x => x.n)[0] || "";
}
/** Le bouton d'un numéro d'aide : « Appeler le 3919 », « Écrire au 114 » (un SMS, pour qui ne peut pas parler) ; null : numéro inconnu. @param {unknown} n @returns {{ href: string, label: string }|null} */
export const helpLink = n => (n === "114" ? { href: "sms:114", label: "Écrire au 114" } : typeof n === "string" && Object.hasOwn(CALLS, n) ? { href: `tel:${n}`, label: `Appeler le ${CALLS[n]}` } : null);

/** L'alerte qu'on propose d'envoyer au coach avec une conduite : un malaise, ou un accident (« un signe inquiétant », avec ses mots). @param {HealthRead|null|undefined} r @returns {'malaise'|'autre'} */
export const careAlert = r => (r && r.kind === "alerte" && r.accident && !r.malaise ? "autre" : "malaise");

/**
 * La conduite à montrer pour une lecture, ou null (rien à dire : gêne, peur et deuil ont leurs propres mots, ou aucun).
 * `tone` : « danger » (D'abord, prends soin de toi) ou « info » ; `tell` : proposer de prévenir le coach (alerte `malaise`, ou `autre` pour
 * un accident : `careAlert`).
 * `call` : « Appeler le 15 » ; `listen` : « Appeler le 3114 » ; `harm`, `numbers` : quelqu'un lui fait du mal, et les numéros à appeler.
 * `who` : son sexe et son âge, pour le bon numéro d'abord.
 * Un signe grave a l'écran d'arrêt : sa ligne sert après lui (reçu de fin de séance, bilan envoyé).
 * @param {HealthRead|null|undefined} r @param {HelpWho} [who]
 * @returns {{ title: string, text: string, tone: 'danger'|'info', tell: boolean, call: boolean, listen?: true, harm?: true, numbers?: string[] }|null}
 */
export function careSaid(r, who = {}) {
  if (!r) return null;
  if (r.kind === "violence") return harmSaid(r, who);
  if (r.kind === "danger") {
    return r.danger === "idees_noires"
      ? { title: "Tu n'as pas à garder ça pour toi", text: "Tu peux en parler maintenant, gratuitement, jour et nuit, au 3114. En danger immédiat, appelle le 15.", tone: "danger", tell: false, call: false }
      : { title: "D'abord, prends soin de toi", text: r.mother ? `Même si c'est passé, appelle ta maternité aujourd'hui, avant toute nouvelle séance. Pas de réponse, ou ça revient${NB}: le 15.`
        : r.accident ? "Ça ne va pas mieux, ou ça empire : appelle le 15. Même si ça va mieux, vois un médecin aujourd'hui, avant toute nouvelle séance."
        : "Si ça dure ou si ça revient, appelle le 15. Même si c'est passé, parles-en à un médecin aujourd'hui, avant toute nouvelle séance.", tone: "danger", tell: false, call: true };
  }
  if (r.kind === "alerte") {
    if (r.accident) { const told = TELL_COACH.includes(r.accident); return { title: ACCIDENT_TITLE[r.accident], text: accidentText({ id: r.accident, before: r.past, harm: r.harm, faint: r.malaise }), tone: told ? "danger" : "info", tell: told, call: true }; }
    if (r.malaise) return { title: "D'abord, prends soin de toi", text: r.past ? MALAISE_PAST : MALAISE_DO, tone: "danger", tell: true, call: true };
    return { title: "D'abord, prends soin de toi", text: r.ill ? (r.mother ? ILL_MOTHER : r.before ? ILL_PAST : ILL_DO) : r.mother ? MOTHER_DO : r.of === "respiration" ? (r.past ? BREATH_PAST : BREATH_DO) : r.of === "coeur" ? HEART_DO : r.limb ? LIMB_DO : r.belly ? BELLY_DO : DOUBT_DO, tone: "info", tell: false, call: true };
  }
  if (r.kind === "larmes") return { title: "Tu n'as pas à porter ça sans aide", text: r.mother ? TEARS_MOTHER : TEARS_DO, tone: "info", tell: false, call: false, listen: true };
  if (r.kind === "si") return { title: r.effort ? "Pendant l'effort" : "Si ça t'arrivait", text: r.effort ? EFFORT_DO : r.mother ? IF_MOTHER : r.accident ? ACCIDENT_IF[r.accident] : IF_DO, tone: "info", tell: false, call: false };
  if (r.kind === "proche" && !r.grief) return { title: `C'est de toi que tu parles${NB}?`, text: OTHER_DO, tone: "info", tell: false, call: false };
  return null;
}
