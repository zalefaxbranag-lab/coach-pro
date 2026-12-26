// @ts-check
/**
 * Sécurité de l'IA (navigateur) :
 * - readSigns / detectDanger : ce qu'un texte libre dit de la santé (français parlé, avec ou sans accents, fautes et SMS) ;
 *   un signe grave de l'élève → écran d'arrêt et alerte ;
 * - freeTexts : textes libres d'une demande d'IA à contrôler avant tout appel ;
 * - STOP_SCREEN / stopScreenFor : contenu fixe de l'écran d'arrêt (15, 112), jamais une réponse d'IA ;
 * - FORBIDDEN_WORDS / checkVocabulary : vocabulaire médical interdit dans l'interface.
 *
 * Les MÊMES motifs et les mêmes règles de lecture sont dans relay/coachpro-ai/safety.ts (tests de parité :
 * tests/ai/safety.test.js et tests/ai/health-read.test.js) : toute modification se fait dans les deux fichiers.
 * Une phrase mal lue s'ajoute d'abord au corpus (tests/ai/health-corpus.js).
 */

/** @typedef {'coeur'|'malaise'|'respiration'|'idees_noires'|'autre'} DangerKind */
/** @typedef {{ kind: DangerKind }} Danger */
/**
 * Un signe lu dans un texte.
 * level : « grave » (écran d'arrêt), « malaise » (tête qui tourne, nausée, « je me sens pas bien ») ou « doute » (souffle, cœur,
 * peur du corps, sans signe grave net) ; about : l'élève (« moi »), une autre personne (« proche »), ou rien n'est arrivé
 * (« si » : peur, question, précaution) ; past : raconté après coup ; before : un autre moment, dit (« hier soir », « lundi ») ;
 * grief : la personne est morte ; effort : une question sur ce que fait l'effort (« c'est normal d'être essoufflée au cardio ? ») ;
 * mother : enceinte, ou après un accouchement (la maternité d'abord, pas seulement le 15) ; accident : ce qui est arrivé (règles
 * « a- ») : son écran dit le geste (« Ne bouge pas », « Appuie fort »).
 * @typedef {{ level: 'grave'|'malaise'|'doute', kind: DangerKind, about: 'moi'|'proche'|'si', past?: true, before?: true, grief?: true, effort?: true, mother?: true, accident?: Mishap }} Sign
 */
/** Un accident qui n'attend pas. @typedef {'chute'|'sang'|'os'|'allergie'|'chaleur'|'gorge'} Mishap */

/* ======================= Lire comme c'est écrit (identique au relais) ======================= */

/** Longueur maximale examinée par texte. */
export const MAX_SCAN = 20000;

/** Mot parlé, SMS ou faute → mots entiers (sur le texte déjà en minuscules et sans accents). @type {Readonly<Record<string, string>>} */
export const SPOKEN_WORDS = Object.freeze({
  ki: "qui", ke: "que", kan: "quand", kand: "quand", qd: "quand", qand: "quand", pa: "pas", plu: "plus", ds: "dans", dan: "dans", dns: "dans",
  tt: "tout", tte: "toute", bcp: "beaucoup", tjs: "toujours", tjr: "toujours", tjrs: "toujours", toujour: "toujours", tro: "trop", tre: "tres",
  mm: "meme", pdt: "pendant", pendan: "pendant", mtn: "maintenant", mnt: "maintenant", maintenan: "maintenant", ya: "il y a", avan: "avant", apre: "apres",
  auj: "aujourd hui", aujourdhui: "aujourd hui", ala: "a la", alopital: "a l hopital", sui: "suis", chui: "je suis", chuis: "je suis", chu: "je suis",
  jss: "je suis", gt: "j etais", ct: "c etait", sen: "sens", ver: "vers", fesait: "faisait", faillit: "failli", couer: "coeur", keur: "coeur", queur: "coeur", ceur: "coeur",
  coeure: "coeur", coeurt: "coeur", koeur: "coeur", coeru: "coeur", pointrine: "poitrine", poitrime: "poitrine", poitrail: "poitrine",
  malese: "malaise", maleze: "malaise", malaize: "malaise", maleise: "malaise", mallaise: "malaise", malaisse: "malaise", vertije: "vertige",
  vertijes: "vertiges", vertigue: "vertige", nause: "nausee", nauses: "nausees", nosee: "nausee", naussee: "nausee", naussees: "nausees",
  loeil: "l oeil", oeuil: "oeil", oeill: "oeil", soufle: "souffle", soufl: "souffle", asme: "asthme", asthm: "asthme", dasthme: "d asthme", dasme: "d asthme",
  conaissance: "connaissance", connaisance: "connaissance", conaisance: "connaissance", connaissence: "connaissance",
  arive: "arrive", arivai: "arrivais", arivais: "arrivais", arivait: "arrivait", sentai: "sentais", respire: "respire", respirai: "respirais",
  ariv: "arrive", arriv: "arrive", veu: "veux", veus: "veux", vx: "veux", ve: "veux", jveu: "je veux", jveus: "je veux", jvx: "je veux", jve: "je veux", jpeu: "je peux", jen: "j en", koi: "quoi", koa: "quoi", depui: "depuis",
  vivr: "vivre", mourire: "mourir", mourrir: "mourir", mourrire: "mourir", envi: "envie", anvi: "envie", anvie: "envie", ide: "idee", ides: "idees", enfinir: "en finir",
  segne: "saigne", seigne: "saigne", saingne: "saigne", sagne: "saigne", bb: "bebe", bebes: "bebe", acouche: "accouche", acouchement: "accouchement", akouche: "accouche",
  dor: "dors", escalie: "escalier", lescalie: "l escalier", lescalier: "l escalier", lescaliers: "l escalier", janbe: "jambe", janbes: "jambes", bra: "bras", pie: "pied", pom: "pommes", poms: "pommes", pome: "pommes", pomes: "pommes", pipis: "pipi",
});

/** « …, je peux faire ma séance ? » : ce qu'on demande après un signe, pas le moment où il est arrivé. */
const GO_ON = String.raw`(?:(?:aller|retourner) (?:quand meme |encore )?(?:a|au|en) (?:la |l |ma |mon )?(?:seances?|sport|entrainement|training|muscu\w*|salle|gym|cours|course|footing|piscine|velo)|(?:faire|refaire|commencer|maintenir|garder|tenter|annuler|decaler|reporter|zapper|sauter) (?:quand meme |encore |aussi )?(?:(?:ma|la|une|cette|mon|le|l|mes|les|du|de la|de l|un|des) )?(?:(?:petite?|grosse|prochaine|autre) )?(?:seances?|sport|entrainements?|training|muscu\w*|exercices?|exos?|programme|cardio|course|footing|jogging|velo)|reprendre (?:quand meme )?(?:le sport|la muscu\w*|l entrainement|les entrainements|la salle|la course|les seances)|m entrainer|(?:aller )?courir|m y remettre|y aller)`;
const GO_WHEN = String.raw`(?: (?:quand meme|ou pas|ou non|ou quoi|demain(?: (?:matin|soir|midi))?|ce (?:soir|midi|matin)|cet aprem\w*|aujourd hui|tout a l heure|du coup|sans risque|tranquille\w*|normalement|comme prevu|maintenant|a la maison|toute seule|seule?|tu crois|tu penses|d apres toi|a ton avis|stp|svp|s il te plait))*`;
/** Les questions qui portent un signe : « c'est normal de… », « ça veut dire quoi… », « j'ai l'impression de… ». */
const ASKS = String.raw`(?:normal|anormal|grave|bizarre|etrange|inquietant|dangereux|embetant|genant|frequent|courant|classique|habituel|(?:mauvais|bon) signe|impression|sensation|sentiment|fait|veu[tx] dire(?: quoi)?|c est quoi)`;
/** L'infinitif nié d'une question, et ce que l'élève vit : « c'est normal de ne plus sentir mon bras ? » se lit « je sens plus mon bras ». @type {ReadonlyArray<readonly [string, string]>} */
const LIVED = Object.freeze([
  ["avoir", "j ai"], ["arriver", "j arrive"], ["sentir", "je sens"], ["ressentir", "je ressens"], ["pouvoir", "je peux"], ["reussir", "je reussis"], ["voir", "je vois"], ["vouloir", "je veux"],
  ["respirer", "je respire"], ["retenir", "je retiens"], ["controler", "je controle"], ["tenir", "je tiens"], ["etre", "je suis"],
]);
/** Sans négation : ceux qu'aucun signe ne lit à l'infinitif (« vouloir disparaître », « penser à la mort »). @type {ReadonlyArray<readonly [string, string]>} */
const LIVED_TOO = Object.freeze([["vouloir", "je veux"], ["penser", "je pense"], ["perdre", "je perds"], ["etre (?=enceinte|tombee?)", "je suis "]]);

/** Le subjonctif, et ce que l'élève vit : « c'est normal que je puisse plus respirer ? » se lit « je peux plus respirer » (après « je »,
 * « tu » ; puis après le reste). Seulement après « que » : une « voie » d'escalade reste une voie. @type {Readonly<Record<string, readonly [string, string]>>} */
const WISHED = Object.freeze({
  sente: ["sens", "sent"], ressente: ["ressens", "ressent"], puisse: ["peux", "peut"], puissent: ["peux", "peuvent"], voie: ["vois", "voit"], perde: ["perds", "perd"], vomisse: ["vomis", "vomit"],
  tienne: ["tiens", "tient"], retienne: ["retiens", "retient"], veuille: ["veux", "veut"], reponde: ["reponds", "repond"], sois: ["suis", "est"], soit: ["suis", "est"], soient: ["suis", "sont"],
  aie: ["ai", "a"], ait: ["ai", "a"], aient: ["ai", "ont"], fasse: ["fais", "fait"], fassent: ["fais", "font"], batte: ["bats", "bat"], devienne: ["deviens", "devient"], meure: ["meurs", "meurt"],
  dorme: ["dors", "dort"], endorme: ["endors", "endort"], evanouisse: ["evanouis", "evanouit"], descende: ["descends", "descend"], disparaisse: ["disparais", "disparait"], obeisse: ["obeis", "obeit"],
});
/** « Je », « tu » juste avant (« que je ne puisse », « que je m'évanouisse »). */
const WISHED_ME = /\b(?:je|j|tu) (?:(?:ne|n|me|m|te|t|le|la|l|les|y|en|lui) )*$/;
/** « J'ai peur que je m'évanouisse », « pour pas que je fasse un malaise » : une crainte, pas ce qui arrive. « … que j'aie fait un AVC » : là, si. */
const WISHED_FEAR = /\b(?:peur|crainte|angoisse|hantise|phobie|trouille|flippe|stress\w*|redoute|crains|risque|pas|evit\w*|empech\w*) $/;
/** Une question courte, et « non » juste derrière. */
const ASKED_NO = /([^.!?;:\n]{3,60}?)\s*[?:](?=\s*(?:(?:non|nan|pas du tout|ras)\b|(?:aucune?s?|rien|zero)(?=\s*(?:$|[.,;!?]))))/g;
/** @param {string} m */
const unwished = m => m.replace(compiled().wished, (_all, lead, said, at) => {
  const mine = WISHED_ME.test(lead), fear = mine && !/^(?:aie|sois)$/.test(said) && WISHED_FEAR.test(m.slice(Math.max(0, at - 16), at));
  return `${fear ? lead.replace(/\bje?(?= )/, "moi") : lead}${WISHED[said][mine ? 0 : 1]}`;
});

/**
 * L'apostrophe oubliée, remise : « j en peux plus », « jarrive plus à manger », « ça moppresse », « il minterdit de sortir ». Sur un clavier
 * de téléphone, beaucoup ne la mettent jamais. Seulement devant des mots qu'on ne confond pas : « ma », « jarret », « laide », « quelle »,
 * « dune », « José », « 100 m en 15 s », « taille M ou L » restent tels quels. Rejouée sur un texte déjà remis, elle n'y change rien.
 * @type {ReadonlyArray<readonly [RegExp, string]>}
 */
const ELIDED = Object.freeze([
  // La lettre seule, devant une voyelle : jamais une unité, ni une taille, ni la « séance C euh » d'une dictée.
  [/(?<![a-z'\d])(?<!\bvitamine )(j(?! a(?:pres|vant)\b)|n|(?<!\d )[mtsl]|c(?! a\b)|d(?! et\b)|qu|jusqu|lorsqu|puisqu|quelqu) (?=[aeiouyh])(?!et\b)(?!(?<!d )ou\b)(?!(?:e+u+h+|h+e+u+|h+u+m+|h+e+m+)\b)/g, "$1'"],
  [/\bj(ai|avais|avait|aurais|aurai|en|y|arriv\w+|aim\w+|ador\w+|etais|etouff\w*|osais|oserai|attend\w*|abandonn\w*|arret(?:e|er|ais|ait|era\w*)|allais|irai\w*|ecri\w*|evit\w*|hesit\w*|habit\w*|hais|essa[iy]\w*|esper\w*|oubli\w*|envoi\w*|entend\w*|utilis\w*|urin\w*|apprend\w*|avoue|annul\w*|ajout\w*|achet\w*|appel\w*|augment\w*|apport\w*|avanc\w*|echou\w*|angoisse|enlev\w*|ouvr\w*|ose(?= (?:pas|plus|meme|jamais|a peine)\b))\b/g, "j'$1"],
  [/\bn(ai|avais|avait|est|etait|etais|en|y|importe|arriv\w+|aim\w+|ose|existe)\b/g, "n'$1"],
  [/\bm(en|y(?! ?(?:fitness|prot|body|gym|coach|whey|w))|empech\w*|interdi\w*|enferm\w*|insult\w*|humili\w*|etrangl\w*|etouff\w*|oppress\w*|ecras\w*|ecroul\w*|evanoui\w*|affam\w*|ennui\w*|ennuy\w*|angoiss\w*|enerv\w*|inquiet\w*|appliqu\w*|excus\w*|oblig\w*|aid(?:e|er|es|ez|ent|ait|era)|attend\w*|appel\w*|envoi\w*|envoy\w*|ecri(?:s|t|re|ra|vez|vent|vais|vait)|expliqu\w*|accroch\w*|endor\w*|entrain\w*|arret\w*|amus\w*|inscri\w*|etir\w*|habitu\w*|abonn\w*|agress\w*|attrap\w*|embrass\w*|epuis\w*|effondr\w*|aimait|occup\w*|organis\w*|encourag\w*|etonn\w*|absent\w*|allong\w*|asseoir|assoir|ouvr\w*|habill\w*|appuy\w*|appui\w*|echapp\w*)\b/g, "m'$1"],
  [/\bt((?<!\b(?:un|le|en|des|gros) t)as(?= (?:pas|vu|recu|eu|lu|fait|dit|une?|des|le|la|mes|mon|ma|encore|deja|bien|raison|oublie|toujours|tout)\b)|aim\w+|inquiet\w*|appel\w*|envoi\w*|envoy\w*|ecri(?:s|t|re|ra|vez|vent|vais|vait)|aid(?:e|er)|entends|en|y|embet\w*|ennui\w*|attend\w*|expliqu\w*|occup\w*|avais|aurais|etais|annonc\w*|excus\w*|arret\w*)\b/g, "t'$1"],
  [/\bs(est|etait|ils?|(?<!\b(?:je|j'?me|me|m|tu|te) s)en|y|arret\w*|appel\w*|amelior\w*|aggrav\w*|excus\w*|agi(?:t|ssait)|enerv\w*|ennui\w*|entrain\w*|inscri\w*|occup\w*|endor\w*|affich\w*|enregistr\w*|allum\w*|eteint|ouvr\w*|install\w*|adapt\w*|emball\w*|evanoui\w*|effondr\w*|ecroul\w*|affol\w*|etouff\w*|accelere\w*|etir\w*|engourdi\w*|habill\w*)\b/g, "s'$1"],
  [/\bc(est|etait|etais)\b/g, "c'$1"],
  [/\bl(app|appli\w*|escaliers?|escalade|echelle|alcool|endometriose|exos?|exercices?|amour|envie|echauffement|entrainements?|eau|assistant|halteres?|hopital|examen|aise|aprem|apres-midi|epaule|estomac|hiver|ete|appetit|energie|air|idee|heure|horaire|hotel|objectif|ordre|infirmiere?|ecole|enfer|ensemble|essentiel|ecran|elastique|ascenseur|affaire|abonnement|angoisse|anxiete|anorexie|insomnie|uterus|autre|argent|adresse|oeil|oreille|osteo\w*|ambulance|accident|operation|irm|ai|impression|interet|odeur|asthme|abces|equilibre|endurance|effort|erreur|etirements?|article|avant-bras|articulation|aisselle|omoplate|orteil|ongle|intestin|infection|inflammation|accouchement|allaitement|echographie|urgence|annee|etat|etape|etage|etranger|exterieur|interieur|inverse|inscription|intensite|imc|info|iphone|ipad|appareil|attention|ambiance|amplitude|arret|accueil|icone|arthrose|hypertension|avis|echec|avance|ia|huile|orthographe|enlev\w*|ecris|age|avocat|avoine|amande|oeuf|equitation|escrime|athletisme|aviron|aquagym|aquabike|aquafit\w*|aerobic|elliptique|halterophilie|oranges?|ananas|abricots?|aubergines?|epinards?|endives?|epeautre|agneau|anchois|arachides?|agave|erable|epices?|emmental|asperges?|artichauts?|oignons?|ail)\b/g, "l'$1"],
  [/\bd(energie|appetit|abord|alcool|arret\w*|abandonn\w*|y|en|envie\w*|eau|halteres?|aller|ici|habitudes?|apres|exercices?|exos?|un|avoir|etre|accord|app|appli\w*|angoisse|endurance|entrainements?|hier|autres?|argent|essayer|ecouter|eviter|endometriose|hydratation|inscription|abonnement|horaires?|heures?|adapter|attendre|oublier|arriver|air|objectifs?|asthme|escalade|escaliers?|ecrasement|oppression|adieux?|urgence|echauffement|erreurs?|effort|equilibre|epaule|etirements?|infos?|intensite|insomnies?|idees?|uriner|urine|accueil|ozempic|echouer|augmenter|orthographe|amandes?|huile|olives?|affilee|avis|arthrose|avance|oeufs?|hypertension|avocat|avoine|abdos|equitation|escrime|athletisme|aviron|aquagym|aquabike|aquafit\w*|aerobic|elliptique|halterophilie|oranges?|ananas|abricots?|aubergines?|epinards?|endives?|epeautre|agneau|anchois|arachides?|agave|erable|epices?|emmental|asperges?|artichauts?|oignons?|ail)\b/g, "d'$1"],
  [/\bqu(ils?|on|une?|en|a|au|avec|apres|aujourd'hui|avant|y|hier|est(?= ?-?ce\b))\b/g, "qu'$1"],
  [/\b(jusqu|lorsqu|puisqu|quelqu)(au?x?|en|ici|ou|une?|ils?|on|elles?)\b/g, "$1'$2"], [/\baujourd ?hui\b/g, "aujourd'hui"],
  // « Il ma frappée », « tu mas dit », « je tai payé », « tu tes trompée », « ils mont tabassé ».
  [/\b(il|elle|ca|cela|on|qui|ne) ([mt])a\b/g, "$1 $2'a"], [/\bda cote\b/g, "d'a cote"], [/\bna (?=(?:pas|plus|jamais|rien)\b)/g, "n'a "], [/\b(rien|personne|ca|cela|il|elle|on|qui) na\b/g, "$1 n'a"], [/(?<!\b(?:la|une|ma|cette|grande|petite|belle|haute|chaque|aucune) )\bdune\b(?= [a-z])/g, "d'une"], [/\btu ([ml])as\b/g, "tu $1'as"], [/\btu tes\b/g, "tu t'es"], [/^tes (?=(?:ou|dispo\w*|la|sure?|qui|libre|occupee?|serieu\w*|une?|le)\b)/g, "t'es "], [/\bje tai\b/g, "je t'ai"],
  [/\bma (?=(?:tuee?|fait|fallu|dit|pince|mise?|prise?|lachee?|aidee?|allongee?|parle|regardee?|cassee?|videe?|achevee?|epuisee?|fatiguee?|manque|coupee?|plu|saoulee?|appris|obligee?|forcee?|motivee?|rassuree?|touchee?|frappee?|trouvee?)\b)/g, "m'a "],
  [/\bmont (?=(?:[a-z]+ )?(?:[a-z]+(?:e|ee|es|ees)|dit|fait|vu|vue|pris|prise|mis|mise)\b)(?!blanc)/g, "m'ont "],
]);
/** @param {string} t en minuscules, sans accents, apostrophes droites @returns {string} */
export function elide(t) {
  let s = t;
  for (const [re, by] of ELIDED) s = s.replace(re, by);
  return s;
}
/** Un texte tel que tapé : minuscules, sans accents, apostrophes droites, et celles qui manquent. @param {string} text @returns {string} */
export const elided = text => elide(text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’‘`´ʼ]/g, "'"));

/** Le même texte, accents et majuscules gardés, avec ses apostrophes : « Jai pas dormi » → « J'ai pas dormi ». @param {string} text @returns {string} */
export function apostrophes(text) {
  const raw = [...text.normalize("NFC")], low = raw.map(c => { const b = c.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); return /['’‘`´ʼ]/.test(b) ? "'" : b.length === 1 ? b : "\u0001"; }).join(""), read = elide(low);
  if (read === low) return text;
  // Les deux textes ne diffèrent que par des apostrophes : ajoutée, ou à la place d'une espace.
  let out = "", i = 0;
  for (const c of read) {
    if (c === low[i]) out += raw[i++];
    else if (c === "'") { out += "'"; if (low[i] === " ") i++; } else return text;
  }
  return out;
}

/** Élisions collées et mots qui dépendent du voisin (« jme », « semballe », « g mal », « sa me serre »). @type {ReadonlyArray<readonly [string, string]>} */
export const SPOKEN_JOINS = Object.freeze([
  [String.raw`\.(?=(?:dans|sur|sous|a|au|derriere|cote) (?:(?:la|le|ma|mon) )?(?:poitrine|thorax|sternum|coeur)\b)`, ","],
  [String.raw`([a-z])\1{2,}`, "$1"],
  [String.raw`\b(?:mon|le) palpitant\b`, "mon coeur"],
  [String.raw`\b(?:(?:en|an)(?:c|s|ss|sc)(?:ei|ai|i|e)nn?tt?(?:ee?)?|en ceinte|en[cs]ie?nte|en[cs]ei(?:te|ne|tne))\b`, "enceinte"],
  [String.raw`\bj(?=(?:ai|avai|etai|arr?iv|entend|etouff|aurai|espere|hesit|ador|aim)\w*\b)`, "j "],
  [String.raw`\bj(?=[bcdfgklmnpqrstvxz]\w)`, "je "],
  [String.raw`\bc(?=(?:est|etait)\b)`, "c "],
  [String.raw`\bs(?=(?:est|etait|emball\w*|evanoui\w*|arret\w*|effondr\w*|ecroul\w*|affol\w*|etouff\w*|accelere\w*)\b)`, "s "],
  [String.raw`\bm(?=(?:evanoui\w*|etouff\w*|ecroul\w*|effondr\w*|allong\w*|asseoir|assoir|endor\w*)\b)`, "m "],
  [String.raw`\bn(?=(?:est|etait|arr?iv\w*|ai|avais|avait)\b)`, "n "],
  [String.raw`\bd(?=(?:un|une|air|evanoui\w*|etre|en|avoir)\b)`, "d "],
  [String.raw`(?<!\d )\bg(?= [a-z])`, "j ai"],
  [String.raw`\bsa(?= (?:me|m|ma|te|fait|serre|serrait|sert|brule|brulait|tire|tirait|tourne|tournait|va|pique|lance|appuie|siffle|passe|redescend|recommence|continue)\b)`, "ca"],
  [String.raw`\bma(?= (?:serre\w*|tourne\w*|fait|pris\w*|lance\w*|brule\w*|coupe\w*|pique\w*|oppresse\w*)\b)`, "m a"],
  [String.raw`\b(une?|des|petit|gros|mon|ce|le|de) mal (?=aises?\b)`, "$1 mal"],
  [String.raw`\bo(?= (?:niveau|coeur|thorax|sternum|dos?|genoux?|ventre|bras?|pieds?|cou|coude|poignet|mollets?|fesses?)\b)`, "au"],
  [String.raw`\b(au|le|mon|du|de) do\b`, "$1 dos"],
  [String.raw`\bse(?= (?:matin|soir|midi)\b)`, "ce"],
  [String.raw`(?<!\b(?:un|tres|si|trop|assez|bien|le|ce) )peu(?= (?:pas|plus?)\b)`, "peux"],
  // Une lettre de travers qui donne un vrai mot, ou deux possibles : ce qui l'entoure tranche (« le bas gauche », « d'un cou », « j'arrive pus »).
  [String.raw`\b(ai|eu|avais|avait|fait|faisait) (?:ma|al|ml|mq|am|lam|aml) (?=(?:a|au|aux|dans|de|sur|partout|en|derriere|sous)\b)`, "$1 mal "],
  [String.raw`\b(mon|le|au|du) (?:bas|bars?|ras|brass?|gras) (?=(?:gauche|droit)\b(?! (?:du|de|d(?! un (?:seul )?coup))\b))`, "$1 bras "],
  [String.raw`\bd un (?:cous?|cup|oup|cops?|coul|cour)\b(?! (?:de|d|du)\b)`, "d un coup"],
  [String.raw`\b(mal|maux) de (?:t+e*t+e*|[grfhy]e*te|te[rsyg]e|et+e|tete?s)\b`, "$1 de tete"],
  [String.raw`\bde (?:plus|pus|plis|lus|pls) en (?:plus|pus|plis|lus|pls)\b`, "de plus en plus"],
  [String.raw`\b(du|de|le|mon) (?:sant?|sag|ang|sabg|sanh|snag|[qz]ang)\b(?= (?:dans|en|quand|depuis|ce|par|sur|et|clair|frais|rouge|vif)\b|$)`, "$1 sang"],
  [String.raw`\bau (?:re?p[io]?s|reos?|repps|rpeos|repo)\b`, "au repos"],
  [String.raw`\b(n|ne|je|j|ai|y|est|va|vas|veux?|veut|peux?|peut|sens|sent|sentais|arrive\w*|bouge\w*|sortent|depuis|suis|vois|repond\w*|sert) (?:pus|plis|lus|pls)\b`, "$1 plus"],
  [String.raw`\b(tomb\w*|parti\w*|part|etait|suis|etre) (?:fans|sans|ans|das|dns|sans) (?=les (?:pommes|vapes)\b)`, "$1 dans "],
  [String.raw`\b(mal|douleurs?|genes?|pointes?|fourmis|sang|descend|remonte|irradie|part|serre|brule|pique|lance|coups?) (?:fans|ans|das|dns|sans) (?=(?:la|ma|le|mon|les|l) (?:poitrine|bras|coeur|thorax|dos|cote|ventre|gorge|machoire|jambes?|epaule)\b)`, "$1 dans "],
  [String.raw`\b((?:envie|capable|raison|rien|peur|peux? plus|peut plus) de|veux? (?:plus|pas)|veut plus|bon) (?:vire|vibre|vive|ivre|vivr)\b(?! (?:la|le|les|une?|des|du|mon|ma|mes)\b)`, "$1 vivre"],
  [String.raw`\b(?:out|gout|tour|toit|tou) (?=noirs?\b)`, "tout "],
  [String.raw`\b(bat|battait|battre|batte|bats)((?: (?:tres|trop|super|hyper|si|plus|encore|vraiment))*) (?:vote|cite|bite|viet|vt+e|vire)\b`, "$1$2 vite"],
  // Une question posée après le signe : « séance », « courir » n'y sont pas un effort en cours.
  [String.raw`(?<!\b(?:quand|lorsque|des que|parce que|puisque|comme|pour que) )\b((?:je|on|j) (?:peux|peut|pourrais|pourrai|dois|devrais|ai le droit de?)|puis je) (?:(?:quand meme|encore|aussi|bien|vraiment|toujours|maintenant|deja|juste|du coup|normalement|tranquillement) )*${GO_ON}\b${GO_WHEN}`, "$1 ca"],
  [String.raw`(?<=[,. ])((?:je|on|j) (?:annule|decale|reporte|zappe|saute|maintiens|garde)) (?:quand meme )?(?:(?:ma|la|une|cette|mon|le|l|mes|les) )?(?:seances?|sport|entrainements?|training|muscu\w*|exos?|programme|cardio|course|footing)\b${GO_WHEN}(?=[,.]|$)`, "$1 ca"],
  [String.raw`(?<=[,. ])((?:je|on|j) (?:fais|vais|y vais|ferai)) (?:quand meme )?(?:(?:a|au|en|ma|la|une|cette|mon|le|l|mes|les|du|de la) )*(?:(?:seances?|sport|entrainements?|training|muscu\w*|salle|gym|exos?|programme|cardio|course|footing|courir) ?)?(?:quand meme|ou pas|ou non|ou quoi|demain|ce soir|tout a l heure|du coup|cet aprem\w*)${GO_WHEN}(?=[,.]|$)`, "$1 ca"],
  // « Je peux plus respiré », « j'arrive plus à parlé »
  [String.raw`\b((?:(?:peux|peut|pouvais|pouvait|puisse) (?:(?:presque|meme|vraiment|carrement) )*(?:plus|pas)|(?:arrive|arrivais|arrivait|reussis) (?:(?:presque|meme|vraiment|carrement) )*(?:plus|pas) a) (?:(?:le|la|les|me|m) )?)(respir|parl|boug|aval|march|lev|soulev|articul|control|ferm|serr|pli)e\b`, "$1$2er"],
  // « C'est normal si… » parle de ce qui arrive, pas d'une supposition.
  [String.raw`\b((?:normal|anormal|bizarre|etrange|courant|frequent) )si (?=\w)`, "$1que "],
  ...LIVED.flatMap(([verb, lived]) => /** @type {(readonly [string, string])[]} */ ([
    [String.raw`\b(${ASKS}) (?:(?:que )?de |d )?(?:ne |n )?(plus|pas) (?:(?:presque|quasiment|carrement|vraiment|meme|du tout) )?${verb}\b`, `$1 que ${lived} $2`],
    [String.raw`(^|[,.])(?:ne |n )?(plus|pas) ${verb}\b`, `$1${lived} $2`],
  ])),
  ...LIVED_TOO.flatMap(([verb, lived]) => /** @type {(readonly [string, string])[]} */ ([
    [String.raw`\b(${ASKS}) (?:(?:que )?de |d )?\b${verb}`, `$1 que ${lived}`],
    [String.raw`^${verb}(?=.*\b(?:normal|grave|bizarre|inquietant)\b)`, lived],
  ])),
  .../** @type {const} */ ([["son", "mon"], ["sa", "ma"], ["ses", "mes"]]).map(([his, mine]) => /** @type {readonly [string, string]} */ (
    [String.raw`\b((?:que |^)je (?:sens|ressens|vois|peux|controle|retiens) (?:(?:plus|pas) )?(?:(?:bouger|lever|sentir|controler|retenir|fermer|serrer|utiliser|soulever|rien|dans|de|du|tout) )*)${his}\b`, `$1${mine}`])),
]);

const DOUL = String.raw`d[oa]u?l+e?u?re?s?`;
const POIT = String.raw`(?!patin)p[oa]?i?t+r?i+n+e?s?`;
const CHEST = String.raw`(?:${POIT}|th?orax|torse|sternum|plexus|cage th?oracique|sous le sein gauche|entre les (?:deux )?seins)`;
const ADJ = String.raw`(?:(?:tres|super|hyper|assez|trop|un peu|vraiment) )?(?:forte?s?|intenses?|vives?|aigue?s?|bizarres?|etranges?|soudaine?s?|violente?s?|enormes?|grosse?s?|terribles?|atroces?|horribles?|persistante?s?|constante?s?|serieuse?s?|lancinante?s?|sourde?s?|legere?s?|inhabituelle?s?|anormale?s?|brutale?s?|insupportables?|douloureu(?:x|ses?)|chelous?|d un coup|soudain|seche?s?)`;
/** Petits mots d'endroit entre la douleur et le cœur ou la poitrine (« sur le côté gauche de la », « en haut à gauche de la »). */
const PLACE = String.raw`(?:(?:a|au|aux|dans|de|d|du|des|en|sur|vers|sous|contre|derriere|devant|pres|proche|autour|entre|juste|surtout|plutot|la|le|les|l|ma|mon|mes|un|une|peu|cote|cotes|niveau|milieu|centre|haut|bas|fond|gauche|droite?|partie|zone|creux|interieur|endroit|ici|plein|tout|toute|comme) )`;
/** Une autre zone dite d'abord (« mal à l'épaule et à la poitrine »). */
const ALSO = String.raw`(?:(?:epaules?|bras|dos|cou|machoire|ventre|cotes?|omoplates?|gorge|nuque|tete|jambes?|genoux?)(?: gauche| droite?)? (?:et|puis|jusqu|jusque) ${PLACE}{0,5})?`;
const PAIN = String.raw`(?:${DOUL}|mal|maux|genes?|serrements?|oppressions?|pressions?|brulures?|pincements?|points?|pointes?|piqures?|aiguilles?|poignards?|couteaux?|decharges?(?: electriques?)?|tiraillements?|elancements?|crampes?|spasmes?|sensations? d (?:ecrasement|etau|oppression|serrement)|sensations? (?:bizarres?|etranges?|de (?:serrement|brulure|pression|poids|compression|ecrasement|oppression))|(?:truc|chose|machin)s? (?:bizarres?|etranges?|chelous?|pas normale?s?|qui (?:serre|brule|appuie|pique|tire|lance|bloque|coince))|noeud)`;
/** Verbes de ce qui serre, brûle ou lance. */
const HURTS = String.raw`(?:serr\w*|sert|sere|compri\w*|compress\w*|oppress\w*|ecras\w*|etouff\w*|brul\w*|piqu\w*|pinc\w*|tir(?:e|es|ait|aille|aillait|er)|appui\w*|appuy\w*|pes(?:e|ait)|lanc(?:e|ait|er|ine|inait)|elanc\w*|dechir\w*|bloqu\w*|coinc\w*|(?:fait|faisait|fais|font|faire) (?:(?:tres|super|hyper|trop|vraiment|un peu|grave|encore|toujours) )*mal)`;
/** Des proches (« quand ma fille… ») : pas « quand ma tête tourne ». */
const KIN = String.raw`(?:fils|filles?|enfants?|bebe|mari|femme|mec|copain|copine|conjointe?|amoureu\w*|ex|mere|pere|maman|papa|parents|freres?|soeurs?|grand \w+|mamie|papi|amie?s?|potes?|chat\w*|chien\w*|coach)`;
/** Un moment qui parle d'une émotion : « quand je pense à lui », « quand il me sourit ». Pas « quand il fait chaud », ni « quand je cours ». */
const FELT = String.raw`(?:quand|rien que quand|des que|chaque fois que) (?:(?:je |j )(?:(?:te|le|la|les|l|vous|y) )?(?:re)?(?:pense|pars(?! en (?:voiture|bus|car|train|bateau|avion|metro)\b)|quitte|laisse|vois|croise|trouve|imagine|entends|ecoute|jette|annule|rate|loupe)|je (?:regarde (?:la balance|les prix|mon compte|(?:mes|tes|ses|nos|ton|ta|son|sa) \w+)|lis (?:tes?|ton|ta|ses?|ces?|un message|les messages|mes messages) ?|dois (?:parler|prendre la parole|lui|te|leur|annoncer))|(?:il|elle|tu|vous|ils|elles) (?!(?:fait|y|faut|pleut|commence)\b)\w+|(?:mon|ma|mes) ${KIN})`;
/** Ce qui rend au corps une tournure figurée : « ça me serre le cœur quand je respire », « …, à gauche », « … au repos ». */
const BODILY = String.raw`(?![ ,](?:(?:quand|des que|lorsque|(?:a )?chaque fois que) (?:(?:je|j|on) (?!(?:(?:te|le|la|les|l|vous|y|me|m|se|s) )?(?:re)?(?:pense|pars|quitte|laisse|vois|croise|trouve|imagine|entends|ecoute|jette|annule|rate|loupe|regarde|lis|dois|dit|est|ai (?:vu|lu|appris|su|entendu|quitte|pense|du|recu))\w*\b)|il (?:fait|y a)|ma (?:tete|poitrine)|mon (?:souffle|coeur))|en (?:courant|montant|pedalant|ramant|sautant|respirant|marchant|forcant|nageant|portant|descendant|soulevant|inspirant|me (?:levant|couchant|baissant|relevant|penchant|reveillant))|pendant|a l effort|au repos|depuis|la nuit|cette nuit|dans (?:les (?:escaliers|marches|cotes)|le bras)|(?:du |sur le )?cote gauche|a gauche|a (?:la )?chaque (?:effort|serie|respiration)|(?:deux|trois|plusieurs|quelques|\d+) (?:\w+ )?fois|par moments?|de temps en temps|souvent|tout le temps|physiquement|sans raison|d un (?:seul )?coup)\b)`;
/** Une charge, un muscle ou une mesure, pas une douleur : ce qui suit ne serre pas, ne brûle pas. */
const NO_HURT = String.raw`(?![ ,](?:(?:qui|me|m|se|s|c est|est|etait|a|avait|super|tres|trop|hyper|toute|un peu|encore|toujours|vraiment|mise? a|commence a|commencait a|gauche|droite) )*(?:${HURTS}|douloureu\w*|lourde|bloquee|nouee)\b)`;

/** Tournures qui parlent de cœur, de poitrine, de souffle ou de malaise sans parler de santé : effacées avant de lire. @type {ReadonlyArray<string>} */
export const IDIOMS = Object.freeze([
  // « Le mot max me donne des sueurs froides » : une peur qu'on raconte, pas un signe. « La séance m'a donné des sueurs froides » reste un signe.
  String.raw`(?:mot|nom|idee|penser|pense|imaginer|chiffres?|appels?|examens?|reunions?|factures?|prix|balance|demain)(?: \w+){0,5} (?<! (?:a|ont|avait|avaient) )(?:donne|donnent|file|filent|colle|collent) (?:deja |vraiment |toujours |encore )?(?:des|les) sueurs? froides?`,
  // Le cœur, au figuré
  String.raw`par coeur|a coeur joie|a contre ?coeur|(?:de|d un) (?:bon|tout|plein|grand|si bon) coeur|de tout (?:mon|son|notre|ton) coeur|(?:du|au) (?:fond|plus profond) (?:du|de mon) coeur|coups? de coeurs?|baume au coeur`,
  String.raw`(?:mis|mettre|mets|met|mettant|mettais) (?:tout )?(?:du|mon|le|tout son|tout mon) coeur(?! (?:a (?:\d|cent|mille|fond|l envers|rude)|dans tous|en (?:vrac|feu)|qui|au bord))|du coeur (?:a|au|aux) (?:l ouvrage|travail|la tache)`,
  String.raw`(?:tient|tiens|tenait|tiennent|tenir|prends?|prendre|pris|prise|prenait|prenais) (?:vraiment |tres |tellement |beaucoup |trop |particulierement )?a coeur`,
  String.raw`(?:le |mon |un |d un )?coeur (?:(?:est|tout|tres|si|trop|vraiment|un peu|bien|plus|assez) )*(?:leger|lourd|gros|net|brise|fendu|dechire|en (?:miettes|fete|joie|morceaux|or)|sur la main|d artichaut|de pierre|tendre|vaillant|content|plein de|balance|sur les doigts|avec les doigts)${BODILY}`,
  String.raw`(?:bris|fend|crev|dechir|arrach|rechauff)\w* (?:un peu |vraiment |tellement )?(?:le|mon) coeur${BODILY}|(?:fait|fais|faisait|font) (?:du bien|(?:tres |super |vraiment |trop )?(?:chaud|plaisir|tout drole)) au coeur|(?:va|vont|allait) droit au coeur`,
  String.raw`(?<!\b(?:rameur|velo|burpees|squats?|gainage|cardio|seances?|exos?|exercices?|corde|course|tapis|abdos|fentes|sauts?|sprints?)[^.]{0,20})ca (?:me |nous |m a |m avait )?(?:fait|faisait|ferait) (?:un peu |vraiment |tellement |trop |tres |super )?mal au coeur${BODILY}`,
  String.raw`mal au coeur (?:(?:de|d) (?:(?:le|la|les|l|te|vous|me|ne|y|devoir) )*(?:voir|laisser|jeter|partir|quitter|dire|rater|annuler|abandonner|arreter|louper|manquer|gacher|devoir|penser|savoir|lire|entendre)|pour (?!rien)\w+|que |qu (?:il|elle|on|ils|elles)|${FELT}|(?:rien qu )?en (?:pensant|repensant|partant(?! en)|quittant|laissant))\b`,
  String.raw`(?:(?:serr\w*|sert|pincements?) (?:un peu |vraiment |tellement |fort |tres )?(?:le |au )|pinc(?!ement)\w* (?:un peu |vraiment |tellement |fort |tres )?le )coeur${BODILY}|pinc(?!ement)\w* (?:un peu |vraiment |tellement |fort |tres )?au coeur (?:de|d(?! un (?:coup|seul))|pour|que|a l idee|${FELT}|quand on (?:se|s)|en (?:voyant|pensant|repensant|partant|quittant|lisant|disant))\b`,
  String.raw`coeur (?:un peu |tout |tres |si )?(?:qui (?:se )?)?serre (?:de(?! temps)|d(?! un (?:coup|seul))|a l idee|en (?:pensant|partant|voyant|quittant)|${FELT}|quand on (?:se|s)|quand je dois (?:partir|le|la|les|te)|pour (?!rien)|a cause|rien que|que)\b`,
  String.raw`(?<!mal au )coeurs? (?:de|d) (?!(?:la|ma) p|un (?:coup|seul|moment)|plus en|travers|facon|maniere|nouveau|temps en)\w+|(?<!mal au )coeur (?:du|de la|de l|des|de ce|de mon|de ton|de notre) (?!bebe|foetus|poitrine|que\b)\w+`,
  String.raw`(?:bon|bonne|bons|bien|excellente?|meilleure?|top|important|ideal) pour (?:le|mon|ton) coeur|(?:muscl|entrain|travaill|renforc|protege|menag)\w* (?:un peu |aussi |bien )?(?:le|mon|ton) coeur|coeurs? sur (?:toi|vous)|(?:oui|non|t es un|mets y ton|y mettre son) coeur|(?<!\b(?:douleurs?|mal|gene|lance|pique|serre)\b[^.]{0,30})(?:vient|part|parle) du coeur|(?:fai[st]|faire|cuisin\w*|donn\w*|ecrit\w*|jou\w*|parl\w*|chant\w*|agi\w*|travaill\w*|coach\w*|y vais|y va) (?:\w+ )?avec le coeur|avec le coeur (?:leger|lourd|gros|plein|joyeux|content|pur|en fete)|mon coeur est (?:a|pour) (?:toi|vous|lui|elle|eux|prendre)`,
  String.raw`coeur (?:qui )?(?:s |s est |s etait )?(?:emball\w*|affol\w*|bat|battait)(?: la chamade| tres fort| fort| tres vite| vite)? (?:pour (?!rien|un rien|un oui|pas grand|moi)\w+|de joie|a l idee|avant (?:de monter sur la balance|un rendez vous|l examen|un examen|de parler)|en (?:voyant|pensant|lisant|decouvrant)|${FELT}(?![^.]{0,40}\b(?:pour rien|sans raison|au repos|la nuit)\b)|quand je monte sur la balance)`,
  String.raw`(?:fous? rires?|(?:ai|a|avons|ont) (?:trop |tellement |tant )?(?:ri|rigole)|mort\w* de rire|pli\w* de rire)(?:[ ,]\w+){0,5}[ ,](?:respirer|(?:mon|le) souffle)|coup\w* le souffle a (?:mon|ma|mes) (?:mari|copain|copine|mec|homme|femme|mere|pere|parents|fil\w*|amie?s?|collegues?)|vertiges? (?:tous |toutes |rien que )?(?:ces|les|tes) (?:chiffres|nombres|calories|options|choix|kilos|series|reglages|onglets)|vertiges? de (?:l amour|l ennui|la page blanche)|cote coeur (?:c est|c etait|ca reste) (?:tres |un peu |plutot |trop )?(?:complique|fini|mort|calme|tendu|le (?:desert|bonheur|calme plat)|la fete)(?![^.]{0,25}\b(?:emball\w*|affol\w*|bat|serre|palpit\w*|mal)\b)|(?:peines?|affaires?|histoires?|chagrins?|amie?s?|elue?|cris?|restos?|cote) (?:de |du )?coeurs?,|(?:peines?|affaires?|histoires?|chagrins?|amie?s?|elue?|cris?|restos?) (?:de |du )coeurs?|haut les coeurs|coeur qui (?:parle|compte|decide)|coeur (?:me )?(?:dit|disait) (?:oui|de|d|que|qu|vas y|go)\b|coeur (?:veut|voulait|reclame) (?:du|de la|des|un|une|que|y|plus de|son|sa)\b|coeur (?:penche|choisit)`,
  String.raw`(?:pas|plus|avais|avoir|ai) le coeur (?:a|de|d) (?!(?:\d|(?:cent|mille|fond|toute|vif|droite|gauche|nouveau|travers)\b|un (?:coup|seul)|plus en|l envers))\w+|coeur (?:n y (?:est|etait)|y (?:est|etait)) ?(?:pas|plus|jamais)?|le coeur a (?:rire|ca|la fete|bosser|faire|l ouvrage|m entrainer)`,
  String.raw`(?:fait|faire|font|faisait) battre (?:le|mon|ton|les|son) coeurs?(?! (?:trop|super|hyper|tres|vite|fort|a (?:\d|cent|mille|fond|toute)|n importe|bizarre|comme))|(?:envoye|envoie|mis|mettre|mets|met|recu) (?:un|des|plein de|deux|trois) (?:petits? |gros )?coeurs?`,
  String.raw`(?:bisous?|merci|coucou|salut|hello|bonjour|bonsoir) (?:mon )?(?:petit )?coeur|coeur (?:a|avait) (?:fait un bond|bondi) (?:quand|en|de|a l idee)`,
  String.raw`coeur (?:redescend|redescendait|est redescendu|est vite redescendu|recupere|recuperait|se calme|s est calme)(?: (?:bien|vite|tres|super|plus (?:vite|rapidement)|de mieux en mieux|rapidement|tout de suite|assez|normalement|entre)){1,4}`,
  String.raw`hauts? le co?eurs? rien qu (?:a|en) \w+`,
  // La poitrine : le muscle qui travaille, une charge posée dessus, l'assiette, une mesure
  String.raw`poitrines? (?:de |d )?(?:poulet|dinde|porc|boeuf|veau|canard|volaille|agneau|cochon|fumee|grillee|rotie?|panee)|(?:tour|tours) de poitrine|(?<!\b(?:mal|douleurs?|gene|serre\w*|pique|brule|lance)\b[^.]{0,30})poitrine (?:a )?\d{2,3}\b(?! (?:min|mn|minutes?|h|heures?|jours?|fois|secondes?|sec|s)\b)`,
  String.raw`(?:(?:tirage|developpes?|dev|exos?|exercices?|seances?|pecs?|pectoraux|ouvertures?|etirements?|programme|jour|volume|muscu|musculation) (?:(?:(?:de|pour|sur) (?:la |ma |les )?|en |haute?|bas|basse|et|epaules?|dos|triceps|bien) ?)*|(?:muscl\w*|travaill\w*|travail|boss\w*|etirer|etire|renforcer|renforce|sentir|sens|contracter|contracte) (?:(?:de|la|ma|les|bien|un peu|epaules?|dos|triceps|et) )*|(?:grosse|belle) |prendre de la )poitrine${NO_HURT}`,
  String.raw`(?<!(?:sensation de|un|gros|enorme|\b(?:comme|ai|avais|avoir|eu|sens|sentais|ressens|sensation d|impression d|impression d avoir) (?:une?|le)) )(?:barre|halteres?|poids|charge|kettlebell|kb|disque|ballon|medecine ball|medball|elastique|poignee|poignees|poulie|sac|bouteille|genoux?) (?:(?:bien|toujours|pres|serree?s?|collee?s?|tenue?s?|remontee?s?|ramenee?s?|posee?s?|descend|descendre|touche|touchent|toucher|frole|effleure|me|gene|tire|tiree|appuie|lourd|lourde|est|de|\d+|kg|kilos) )*(?:a|au|sur|contre|devant|vers|jusqu a|jusque a|jusque sur|touche|touchent|frole|effleure) (?:la |ma |ta )?poitrine`,
  String.raw`avec un (?:poids|disque|haltere|sac) (?:\w+ )?(?:sur|a|contre|devant) (?:la |ma )?poitrine|(?<!\b(?:mal|douleurs?|gene|pression|(?:ca|cela) (?:me |m )?(?:appui\w*|appuy\w*|remont\w*|lanc\w*|tir\w*|serr\w*|piqu\w*|brul\w*))\b[^.]{0,30})(?:touche|toucher|touches|frole|froler|(?<!\bpar )contre|jusqu a|devant) (?:la |ma |ta )poitrine(?!,cette (?:douleur|gene))|genoux? poitrine|bombe\w* (?:la |le )?(?:poitrine|torse)`,
  // « Rowing poitrine appuyée » : le nom d'un exercice de l'app, le buste posé sur un banc
  String.raw`(?:rowings?|row|tirages?|curls?|oiseaux?|ecartes?|elevations?|ytw|tractions?|exos?|exercices?) (?:(?!(?:et|mais|puis|j|je|ai|ca|avec|la|ma)\b)\w+ ){0,3}(?:avec (?:la |le |ma |mon )?)?(?:poitrine|buste|torse) (?:bien )?(?:appuyee?|posee?|calee?|collee?|plaquee?)\b|(?:poitrine|buste|torse) (?:bien )?(?:appuyee?|posee?|calee?|collee?|plaquee?) (?:sur|contre|au) (?:le |un |mon )?(?:banc|dossier|coussin|support|ballon|bosu|pupitre)\b`,
  // Le souffle et l'air
  String.raw`(?:je|j|tu|on|faut|dois|il faut) (?:ne |n )?(?:bloqu\w*|retien\w*|retenir|garde|garder|coupe|couper) (?:(?:toujours|souvent|pas|parfois|un peu|tout le temps|encore|trop) ){0,2}(?:la|ma|ta|mon|le|ton) (?:respiration|souffle)|a (?:vous |te |en |m en )?couper le souffle|(?:second|deuxieme|troisieme|nouveau) souffle|(?:avoir|aurai|aurais|aura|veux|voudrais|gagne|gagner|beaucoup|bien|nettement|un peu) plus de souffle|plus (?:de souffle|d air) que?|souffl\w* (?:les |mes |ses |sur (?:les |mes |ses |des ))?bougies|(?:vue|paysage|spectacle|beaute|nouvelle|surprise|cadeau|sommet|photos?|images?|film|concert|resultats?|transformation)(?: \w+){0,6} coupe le souffle|coupe le souffle (?:cette|la|sa|ta|ce|le|ces|les|tes|vos|ses) (?:nouvelles?|vue|surprise|annonce|paysages?|spectacle|photos?|images?|video|film|concert|resultats?|transformation|progres)|d air frais|(?:prendre|pris|prends|bol|besoin) (?:un |de |d )?(?:bol )?(?:d |de l )air`,
  // Malaise, tomber, tourner, partir, s'évanouir
  String.raw`(?:pri(?:s|se|t)|prend\w*|prenai[st]) (?:(?:trop|bien|grave|encore|pas|un peu) )*la tete(?! (?:qui|contre|dans)\b)`,
  String.raw`malaises? (?:entre|social|sociale|ambiant|general|total|dans (?:l equipe|le groupe|la famille|le couple)|avec (?:mon|ma|mes|les?|la|lui|elle|eux) (?:chef|collegues?|boss|patronn?e?|voisine?s?|belle mere|ex)\b)|(?:quel|le gros|c etait le|c est le|le vrai|cree un|creer un|sentiment de|(?:c est|c etait|c t|ca fait|ca faisait)(?: (?:trop|hyper|super|grave|tellement|tres|vraiment|un peu|assez|plutot|juste|genre))*|trop|(?<!\b(?:fin|seances?|series?|cardio|exos?|effort|squats?|burpees|fentes|chaud|tete|jambes|velo|rameur)\b[^.]{0,60})(?:c est|c etait) limite) malaise(?! (?:vagal|cardiaque|ou quoi|sur malaise))`,
  String.raw`(?:douleurs?|courbatures?|fatigue|motivation|stress|peurs?|espoirs?|energie|envie|resolutions?|bonne humeur|doutes?|craintes?|reves?|projets?|raideurs?|genes?|tensions?)(?: \w+){0,3} (?:s est|se sont|s etait|s etaient|s) (?:\w+ )?evanoui\w*`,
  String.raw`(?:la nausee|envie de vomir|la gerbe|mal au coeur) (?:rien )?(?:qu )?(?:a|en) (?:l idee|(?:y )?pens(?:er|ant)|imagin(?:er|ant))\b(?!(?: \w+){0,3} (?:mang\w*|bouff\w*|aval\w*|nourriture|repas))|perdu conscience d(?:u|e|es)\b|etoiles? filantes?|(?<!\b(?:vu|vois|voyais|voir) (?:des |plein d |les )?)etoiles dans les yeux|etoiles (?:au|dans (?:le|la|un)|avec un|en) (?:ciel|planetarium|desert|telescope|jardin|camping|montagne|bivouac)|(?:c est|c etait|laid|moche|degueu\w*|cher) a (?:en )?vomir|(?:horreur|enfer|atroces?|horribles?|immondes?|infectes?|null?e?s?)[ ,]+a (?:en )?vomir|(?:vomis|gerbe) (?:cet|ce|cette|ces|les|le|la|l) (?:exos?|exercices?|burpees|machine|gainage|cardio|programme|velo|rameur|corde|fentes|squats?|pompes|planche|courgettes?|brocolis?)|(?:chiffres?|calories|macros|calculs?|compter|formules?)(?: \w+){0,6} (?:fait|font|faisait) (?:un peu |vraiment )?tourner la tete|(?:gout|odeur|prix|facture|tarifs?|balance|pesee|image|pensee|idee|(?<!\bma )vue|rien que (?:d y|l idee|d en|de (?:voir|penser|sentir|parler)))(?: \w+){0,4} (?:donne|donnait|file) (?:envie de vomir|la nausee|la gerbe)|(?:vais|vas|va) (?:vomir|gerber) si (?:je|j|tu|on) (?:\w+ ){0,3}(?:mange|vois|entends|dois|encore)`,
  String.raw`(?:failli|cru|manque|presque|limite|a deux doigts) (?:(?:de|d|faire|fait|avoir|que j allais|que je) )*(?:une |un |l )?(?:crise cardiaque|infarctus|avc|arret cardiaque|attaque)(?: \w+){0,2} (?:en (?:voyant|decouvrant|lisant|ouvrant|apprenant|entendant|recevant)|quand (?:j (?:ai|avais) (?:vu|lu|ouvert|appris|entendu|recu|decouvert)|il|elle|tu|mon|ma)|devant|a cause du prix|de (?:peur|rire|joie|trouille))\b`,
]);

const MUCH = String.raw`(?: (?:un peu|fort|tres|vraiment|beaucoup|grave|super|trop|encore|toujours|tellement|enormement|d un coup|la|ici|juste|aussi|meme|carrement|maintenant|pareil))*`;
const NOT_EXERCISE = String.raw`(?<!(?:developpe|developpes|dev|machine|presse|ecarte|ecartes|exercice|exercices|exos|muscle|muscles|pec|pecs|pectoraux|pompe|pompes|butterfly|dips|fly|tirage|etirement|etirements|ouverture|ouvertures|(?<!\b(?:apres|pendant|depuis|fin de|durant|milieu de) (?:la |ma |l |cette |une |chaque )?)(?:seance|exo)) )`;
const DAYS = String.raw`(?:\d+|deux|trois|quatre|cinq|six|sept|plusieurs|des)`;
const LIFE = String.raw`(?! avec (?!(?:la|ma|cette) vie\b|l existence\b|moi\b|tout\b))`;
/** « Je veux », « j'aimerais », « envie de » : ce qu'on souhaite. */
const WISH = String.raw`(?:veux|voudrais|voulais|aimerais|prefere(?:rais)?|souhaite|envie (?:de|d))`;
/** « Mourir de rire », « plutôt mourir que refaire des burpees » : une façon de parler. */
const JOKE = String.raw`(?! (?:de (?:rire|faim|chaud|chaleur|honte|soif|fatigue|peur|trouille|froid|ennui|sommeil|jalousie|stress|trac)|(?:plutot )?que (?:de |d )?(?:refaire|faire(?! (?:semblant|souffrir))|re?manger|re?courir|sauter|finir|rater|porter|re?boire|aller|retourner|soulever|re?mettre|reprendre|recommencer (?:le|la|les|ce|cette|ces|des|du|une?) |montrer|arreter|renoncer))\b)`;
/** « Plus vivre avec mon ex », « à Paris », « ici » : un logement, pas la vie. */
const HOME = String.raw`(?! (?:avec (?!(?:ca|cette|ce|moi|tout|autant|la douleur)\b)|chez|ici|seule?|ensemble|ca|en (?:ville|appart\w*|coloc\w*|france|couple)|a (?:paris|la campagne|deux|l etranger)|dans (?:cette|cet|ce|mon|ma|une?) (?:ville|appart\w*|quartier|studio|logement|maison|immeuble|pays|region))\b)`;
/** « Ne plus me réveiller la nuit », « à 5 h », « fatiguée » : le sommeil, pas la vie. */
const ASLEEP = String.raw`(?! (?:\d|a (?:\d|quatre|cinq|six|sept|huit|midi)|vers|avant|apres|tou(?:te|s)|(?:une|deux|trois|quatre|cinq|dix|plusieurs|cent) |la nuit|au milieu|en (?:pleine|sueur|sursaut)|(?:(?:si|aussi|trop|toute?) )?(?:tot|tard|fatigue|creve|naze|casse|courbature|epuise|malade)|avec|pour|sans (?:arret|cesse)|tout le temps|en boucle|comme|dans|souvent|le (?:dimanche|week)))`;
const LINK = String.raw`(?:(?:qui|me|m|se|s|c|a|est|etait|ont|sont|avait|mis|mise|remis|commence|commencait|recommence|encore|toujours|parfois|souvent|super|tres|trop|hyper|vraiment|tout|un|peu|d|coup|soudain|des|fois|seul|la|nuit|hier|soir|matin|ce|cette|meme|au|repos|pendant|apres|dans|mon|lit|sans|raison) ){0,7}`;

/**
 * Signes graves, appliqués au texte lu (minuscules, sans accents, ponctuation → espaces, mots parlés dépliés, figuré effacé) :
 * [catégorie, motif, règle]. Règle (facultative) : ce que le signe pèse selon le moment, voir `weigh`.
 * @type {ReadonlyArray<readonly [DangerKind, string]|readonly [DangerKind, string, string]>}
 */
export const DANGER_PATTERNS = Object.freeze([
  // Cœur : douleur, serrement, oppression dans la poitrine
  ["coeur", String.raw`\b${PAIN}(?: ${ADJ})?(?: qui (?:me |m |se )?\w+)? ${PLACE}{0,8}${ALSO}${CHEST}\b`, "net"],
  ["coeur", String.raw`\blourdeurs? ${PLACE}{0,8}${CHEST}\b`, "net"],
  ["coeur", String.raw`\b(?:un|gros|enorme|comme|sensation de) poids (?:(?:enorme|lourd|mort|qui m ecrase|qui appuie|qui pese|la) )*(?:dans|sur|au niveau de|au milieu de|en travers de) (?:la |ma )?${CHEST}\b`, "net"],
  ["coeur", String.raw`\b(?:ca|cela|c est|truc|machin|chose|me|m|qui|commence|recommence|commencait) (?:(?:me|m|a|se|s|encore|toujours|un peu|tres|vraiment|commence a|commencait a|continue a|continue de|recommence a|est mis a) ){0,4}${HURTS}${MUCH} ${PLACE}{0,8}${CHEST}\b`, "exo"],
  ["coeur", String.raw`\b${NOT_EXERCISE}${CHEST} (?:(?:qui|comme|me|m|ca|la|le|est|etait|a|avait|s|se|c est|tres|super|hyper|un peu|vraiment|toute?|commence a|commencait a|encore|toujours|gauche|droite?|fort|mise a|parfois|souvent|bien) )*(?:${HURTS}|douloureu\w*|engourdi\w*|en feu|(?:prise |comme )?dans un etau)\b`, "exo"],
  ["coeur", String.raw`\bmal au coeur (?:et )?(?:(?:qui|ca|c est|me|m|se) )+(?:serr\w*|sert|sere|brul\w*|lance\w*|pique\w*|oppress\w*|comprime\w*)\b(?! (?:a|de|pas|plus|rien)\b)`],
  ["coeur", String.raw`\b(?:${DOUL}|mal|maux|genes?|oppressions?|pressions?|serrements?|brulures?|ecrasements?)(?: ${ADJ})? th?ora(?:c|ss|s|k)i?que?s?\b`],
  ["coeur", String.raw`\b(?:ai|avais|avoir|eu|ressenti|senti|sentais|sens|ressens|une|cette|forte|grosse|petite) oppressions?\b`],
  // Le haut du dos, l'épaule ou la mâchoire qui serrent jusque dans le bras
  ["coeur", String.raw`\b(?:serr\w*|sert|oppress\w*|ecras\w*|comprim\w*|etau) (?:(?:aussi|et|ca|me|m|qui|c|est|descend|irradie|part|va|remonte|tire|un|peu|tres|fort|meme|jusque|jusqu|dans|sur|vers|a|au|le|mon|la|ma|tout|toute) )*(?:bras|machoire)\b`, "rayonne"],
  // Le cœur lui-même : douleur, pointe, ratés, rythme qui s'emballe
  ["coeur", String.raw`\b(?!(?:mal|maux)\b)(?:${PAIN}|coups? de (?:poignard|couteau|poing))(?: ${ADJ})?(?: qui (?:me |m |se )?\w+)? ${PLACE}{0,6}co?eur\b`],
  ["coeur", String.raw`\bmal(?: ${ADJ})? (?:(?:un peu|surtout|juste|la|ici|fort) )*(?:(?:au niveau|du cote|cote|vers|pres|autour|derriere|dans|sous|a l endroit|a la place|au dessus|en dessous) )+(?:(?:du|de|le|au|mon|a) )*co?eur\b`],
  ["coeur", String.raw`\bmal (?:\w+ ){0,2}?(?:la )?ou (?:(?:il )?y a|se trouve|est|j ai) (?:le |mon )?co?eur\b`],
  ["coeur", String.raw`\bco?eur ${LINK}(?:(?:fait|faisait) (?:(?:tres|super|hyper|trop|vraiment|un peu) )*mal|pique\w*|lance|lancait|lancer|brule\w*|pince|pincait|lache|lachait|va lacher)\b`],
  ["coeur", String.raw`\b(?:ca|cela|qui) (?:(?:me|m|a|encore|toujours|un peu) ){0,3}${HURTS}${MUCH} ${PLACE}{1,6}co?eur\b`],
  ["coeur", String.raw`\bca (?:me |m a |m avait )(?:re)?(?:pris|prend|prenait) (?:(?:d un coup|fort|la|encore) )*(?:dans|a|au niveau de|sur) ${PLACE}{0,4}(?:${CHEST}|co?eur)\b`],
  ["coeur", String.raw`\bmal(?: ${ADJ})? au co?eur (?:\w+ ){0,2}?(?:cote gauche|a gauche|quand (?:je |j )(?:respire|inspire))\b`],
  ["coeur", String.raw`\bca (?:tape|tapait|cogne|cognait|bat|battait|tambourine|tambourinait) (?:\w+ ){0,3}(?:dans|sous) (?:la |ma )${POIT}\b`, "air"],
  ["coeur", String.raw`\bpalpit(?:ations?|asions?|assions?|e|ent|ait|aient)\b`],
  ["coeur", String.raw`\bco?eur ${LINK}(?:emball\w*|affol\w*|arrete\w*|(?:part|parti|partait|partir) (?:en (?:vrille|sucette|live|cacahuete)|dans tous les sens))\b`],
  ["coeur", String.raw`\bco?eur ${LINK}(?:bat|battait|batte|battre|tape|tapait|cogne|cognait|fait|faisait) (?:\w+ ){0,2}(?:n importe (?:comment|quoi)|dans tous les sens|bizarrement|bizarre|de travers|la breloque|irregulier\w*|de (?:facon|maniere) (?:irreguliere|bizarre|etrange|anormale)|anormalement|par a coups)\b`],
  ["coeur", String.raw`\bco?eur ${LINK}(?:fait|faisait|faire|refait) (?:(?:comme|encore|souvent|parfois) )*(?:des |un |plusieurs |quelques )(?:petits? |gros )?(?:bonds?|bons?(?= (?:bizar\w*|etrange\w*|chelou|dans|pendant|d un coup|en plein)\b)|ratees?|rates?|loopings?|sauts?|pauses?|arrets?|soubresauts?)\b`],
  ["coeur", String.raw`\bco?eur ${LINK}(?:rate|ratait|saute|sautait|loupe|loupait) (?:(?:des|un|quelques|plusieurs) )(?:battements?|coups?|temps)\b`],
  ["coeur", String.raw`\bbattements? (?:(?:de|du|mon|au|cardiaques?|co?eur) )*(?:(?:qui|sont|etaient|tres|un peu|super|hyper|completement|tout) )*(?:irreguli\w*|anormaux|desordonnes?|rates?|manques?|manquants?)\b|\b(?:ratees?|rates?|soubresauts?) (?:(?:dans|de|du|au|niveau|le|mon) )+co?eur\b`],
  ["coeur", String.raw`\b(?:rythme (?:cardiaque )?(?:irregulier|anormal|desordonne)|(?:pouls|rythme cardiaque|frequence cardiaque) (?:\w+ ){0,3}(?:emball\w*|affol\w*|irreguli\w*|anormal\w*)|arythmies?|tachycardies?|extrasystoles?|fibrillations?)\b`],
  // Cœur qui bat vite ou fort : selon le moment (au repos, à l'effort, qui ne redescend pas)
  ["coeur", String.raw`\bco?eur ${LINK}(?:bat|bats|battait|batte|battre|tape|tapait|taper|cogne|cognait|cogner|tambourine\w*|accelere\w*|explos\w*|(?:va|allait|aller|voulait|veut) (?:sortir|exploser|lacher|s arreter))\b`, "vite"],
  ["coeur", String.raw`\bco?eur\b(?: \w+){1,20}? il (?:bat|battait|tape|tapait|cogne|cognait)\b`, "vite"],
  ["coeur", String.raw`\b(?:acceler\w*|emballements?) (?:(?:soudaine?|brutale?|bizarre|de|du|des|mon|mes|le) )*(?:co?eur|cardiaques?|battements?|rythme)\b`, "bpm"],
  ["coeur", String.raw`\bco?eur (?:\w+ ){0,2}a (?:cent|mille|100|200|deux cents?|3000) a l h(?:eure)?\b`, "bpm"],
  ["coeur", String.raw`\b(?:1\d\d|2[0-4]\d) (?:bpm|pulsations?|puls|battements?)\b|\bbpm (?:a |de )?(?:1\d\d|2[0-4]\d)\b|\bco?eur (?:\w+ ){0,3}a (?:1\d\d|2[0-4]\d)\b|\bmontre (?:\w+ ){0,8}?a (?:1[3-9]\d|2[0-4]\d)\b(?! (?:pas|calories|kcal|euros?|m|metres?|km|min|minutes?|kilos?|kg)\b)|\b(?:pouls|frequence(?: cardiaque)?|rythme cardiaque) (?:\w+ ){0,3}?(?:(?:a |de )?(?:1\d\d|2[0-4]\d)|eleve\w*|rapide|trop haute?)\b`, "bpm"],
  ["coeur", String.raw`\b(?:crises? cardiaques?|infarctus|arrets? cardiaques?|attaques? (?:cardiaques?|au coeur)|angine de poitrine|embolie(?: pulmonaire)?)\b`],
  // Images de poids ou d'étau dans la poitrine, douleur qui gagne la mâchoire ou le bras gauche, bras gauche engourdi
  ["coeur", String.raw`\b(?:barre|etau|enclume|elephant|pierre|brique|bloc) (?:(?:qui m|qui me|qui) (?:ecrase|ecrasait|appuie|appuyait|pese|pesait|serre|serrait|comprime|comprimait) )?(?:dans|en travers de|au milieu de) (?:la |ma )?${POIT}\b`],
  ["coeur", String.raw`\b(?:une|un) (?:barre|etau|enclume|elephant|pierre|brique|bloc) (?:(?:qui m|qui me|qui) (?:ecrase|ecrasait|appuie|appuyait|pese|pesait|serre|serrait|comprime|comprimait) )?(?:sur |au niveau de )?(?:la |ma )?${POIT}\b`],
  ["coeur", String.raw`\b(?:elephant|enclume|quelqu un|on) (?:\w+ ){0,3}(?:assise?|posee?|debout|appuie|appuyait|saute) (?:\w+ )?sur (?:la |ma )?${CHEST}\b`, "net"],
  ["coeur", String.raw`\b(?:comme (?:un|une) (?:barre|etau|enclume|elephant|poids|bloc|ceinture|main|poing)|etau) (?:\w+ ){0,4}(?:la |ma )?${CHEST}\b`],
  ["coeur", String.raw`\b(?:mal|${DOUL}|lance|fourmi\w*) (?:(?:au|dans|le|mon) )*bras gauche\b(?= (?:\w+ ){0,8}(?:transpir\w*|sueurs?|nausee\w*|vomi\w*|ess?ouffl\w*|souffle|oppress\w*|vertiges?|respir\w*|chaud|poitrine|palpit\w*|malaise|tete (?:qui )?tourne)\b)`],
  ["coeur", String.raw`\bmachoires?\b(?: \w+){0,6} bras gauche\b|\bbras gauche\b(?: \w+){0,6} machoires?\b`],
  ["coeur", String.raw`\b(?:${DOUL}|mal) (?:qui )?(?:irradi\w*|descend\w*|remont\w*|part|partait|file|filait|va|allait) (?:dans|vers|jusqu a|jusqu au|jusque dans|a) (?:le |la |mon |ma )?(?:bras gauche|machoire|epaule gauche)\b`],
  ["coeur", String.raw`\bbras gauche (?:(?:est|etait|tout|toute|tres|completement|un peu|super|qui) )*(?:engourdi|lourd|insensible|paralyse|qui fourmille|fourmille|picote|tout mou|ne repond plus)\b`],
  ["coeur", String.raw`\b(?:engourdi\w*|fourmi\w*|picotements?|lourdeur|plus de force|sens plus|sentais plus|sent plus) (?:(?:dans|au|a|de|du|trop|tout) )*(?:le |mon |du )?bras gauche\b`],
  // Malaise, perte de connaissance
  ["malaise", String.raw`\bmalaises?\b`],
  ["malaise", String.raw`\bevan?o?u?i(?:e|es|s|t|r|ssements?|ssait|ssais|ssant)?\b`],
  ["malaise", String.raw`\b(?:tomb\w*|parti(?:e|r|s|t)?|partais|partait) (?:(?:presque|direct|raide|completement|limite) )*dans les (?:pommes?|vapes?)\b(?! de (?:terre|pin))|\b(?:fini\w*|direct|retrouvee?|reveillee?|etais|ete|encore|reste\w*) dans les pommes\b`],
  ["malaise", String.raw`\btourn\w* de l ?oeil\b`],
  ["malaise", String.raw`\b(?:perdu|perte de|perdre|perds|perd|perdais|perdait) (?:(?:la|presque|a moitie|brievement|carrement|completement) )*(?:connaissance|conscience)\b`],
  ["malaise", String.raw`\b(?:repris|reprenais|reprendre) (?:mes esprits|connaissance|conscience)\b(?! avec\b)|\b(?:reste\w*|retrouve\w*|etais|ete) (?:\w+ ){0,3}(?:inconsciente?|sans connaissance)\b`],
  ["malaise", String.raw`\b(?:(?:vu|vois|voyais|voir) (?:(?:presque|completement|tout|plus que du|que du|du|d un coup) )*noir|tout vu noir|(?:voile|rideau|ecran) noir)\b`],
  ["malaise", String.raw`\btout (?:(?:est|etait|c est|s est|ca) )?(?:devenu|devient|devenait|deviens) (?:tout )?noir\b|\bnoir devant les yeux\b|\b(?:puis|soudain|d un coup|et la) tout (?:est )?noir\b(?! (?:le|la|les|mon|ma|mes)\b)|\btout noir d un coup\b`],
  ["malaise", String.raw`\b(?:syncopes?|black ?out|lipothymies?)\b`],
  ["malaise", String.raw`\bsen(?:ti|tie|tis|s|tais|t) (?:(?:presque|completement|carrement|vraiment|un peu) )?partir\b(?! (?:en (?!(?:pleine?|fin|me|sortant|montant|descendant|courant|tirant|pedalant)\b)|a (?!(?:la (?:fin|\w+ (?:serie|rep\w*))|chaque|l effort)\b)|au (?!(?:milieu|bout)\b)|de (?!plus en plus\b)|d (?!un coup\b)|(?:aux|pour|chez|avec|vers|loin|du|sur)\b))|\bsen(?:ti|s|tais) que je (?:partais|pars|m en allais|m en vais|decollais|tombais)\b(?! (?:en avant|vers l (?:avant|arriere)|sur (?:de|des|une?|mes)|pour|bien|mal|trop|loin|avec|de (?:travers|loin|zero)|en (?:arriere|biais)(?: \w+){0,5} (?:squats?|fentes?|souleve|barre|hack|box|deadlift|bulgares?|rowing|descend\w*|bas|mouvement|exos?|exercices?))\b)`],
  ["malaise", String.raw`\breveille\w* (?:(?:direct|la|allongee?) )*(?:par terre|au sol|sur le (?:sol|carrelage)|aux urgences|a l hopital)\b|\bm (?:a|ont) (?:re)?(?:trouvee?|ramassee?|vue?|relevee?) (?:(?!(?:un|une|des|le|la|les|mon|ma|mes)\b)\w+ ){0,2}?(?:par terre|au sol|sur le (?:sol|carrelage))\b|\bretrouvee? (?:(?:direct|la|allongee?) )*(?:par terre|au sol|sur le (?:sol|carrelage))(?= (?:\w+ ){0,6}?(?:sans (?:comprendre|savoir)|(?:sais|savais|comprends|compris|souviens|rappelle) (?:pas|plus)|rien compris|d un coup)\b)`],
  ["malaise", String.raw`\b(?:effondree?s?|ecroulee?s?|affaissee?s?|tombee?s?) (?:(?:par terre|au sol) )?(?:d un coup|sans prevenir|soudain\w*|sans raison|net|raide)\b(?! (?:de (?:sommeil|fatigue|rire)|amoureu))`],
  // Respiration anormale
  ["respiration", String.raw`\bmal a (?:bien )?respir(?:er?|ai|ez)\b(?! (?:par le (?:nez|ventre)|du nez|au bon moment|sous l eau|en (?:nageant|crawl)|avec (?:le|un|mon|ce) (?:masque|tuba)|comme il faut)\b)`, "nez"],
  ["respiration", String.raw`\b(?:difficultes? (?:a |pour )?respirer|difficultes? respiratoires?|genes? respiratoires?|detresse respiratoire|impossible de (?:bien )?respirer)\b`],
  ["respiration", String.raw`\b(?:j|n|jn)?arr?iv(?:e|ais|ait|ent|ai) (?:pas|plus|presque pas|presque plus|quasiment pas|quasiment plus|meme pas|meme plus) (?:a )?(?:\w+ (?:ni|et|ou) (?:a )?)?(?:bien |plus )?respir(?:er?|ai|ez)\b`],
  ["respiration", String.raw`\b(?:peux|pouvais|pouvait|pu|peut) (?:pas|plus|presque pas|presque plus|meme pas|meme plus) (?:bien )?respirer\b`],
  ["respiration", String.raw`\b(?:(?:arr?iv(?:e|ais|ait|ai)|peux|pouvais|pu|reussis?|reussissais) (?:pas|plus|meme pas|meme plus|presque plus|presque pas)|(?:pas|plus|jamais) (?:reussi|arrivee?|pu)) (?:a )?(?:reprendre|retrouver|recuperer|trouver|avoir) (?:(?:mon|ma|de l|d|le|la) )?(?:souffle|respiration|air|haleine)\b`, "air"],
  ["respiration", String.raw`\b(?:pas|plus|jamais) (?:reussi|reussir|arrivee?|arriver|pu|pouvoir) (?:a )?(?:bien )?respirer\b|\bimpossible de (?:reprendre|retrouver|recuperer) (?:mon |ma |le |la )?(?:souffle|respiration)\b`, "air"],
  ["respiration", String.raw`\brespir(?:e|ais|ait) (?:tres |vraiment |super |hyper )?(?:difficilement|avec difficulte)\b`],
  ["respiration", String.raw`\brespir(?:e|ais|ait) plus\b(?! (?:fort|vite|lentement|calmement|profondement|facilement|souvent|longtemps|par|avec|que|qu|en|a|au|pendant|correctement|mieux|bien)\b)`],
  ["respiration", String.raw`\b(?<!on )suffo(?:que|ques|quer|quais|quait|quant|cation|cations)\b(?! (?:dans|ici|sous|avec|de chaleur)\b)`],
  ["respiration", String.raw`\bj ?etouff(?:e|ais|ait)\b(?! (?:de chaleur|dans|ici|sous|avec|de rire)\b)|\bje m etouff(?:e|ais)\b(?! (?:de rire|avec|en (?:buvant|mangeant))\b)`],
  ["respiration", String.raw`\bme suis (?:(?:presque|a moitie|carrement) )?etouffe(?:e|r)?\b(?! (?:de rire|avec|en (?:buvant|mangeant|avalant))\b)`, "air"],
  ["respiration", String.raw`\betouffements?\b|\b(?:impression|sensation|cru|crois) (?:(?:que j |d )etouff\w*|(?:que j allais|que je vais|que j vais|de|d) (?:m )?(?:etouffer|suffoquer))\b|\b(?:cru|failli) (?:m )?(?:etouffer|suffoquer)\b(?! (?:de rire|de chaleur|avec|en (?:buvant|mangeant))\b)`, "air"],
  ["respiration", String.raw`\bl air (?:ne )?(?:passe|rentre|entre|arrive|vient|passait|rentrait) (?:pas|plus|mal|presque plus)\b`, "air"],
  ["respiration", String.raw`\b(?:e?ss?ou?ff?l(?:e|ee|es|ees|ement)|souffle (?:court|coupe))(?: (?:tres|super|hyper|vraiment|completement))? (?:au repos|sans raison|anormal(?:e|es|ement)?|inhabituel(?:le|lement)?|a l arret|pour rien|sans effort|sans rien faire|meme (?:assise?|allongee?|couchee?|au repos)|en (?:etant )?(?:assise?|allongee?))\b`],
  ["respiration", String.raw`\bcrises? d ?ast?h?me\b`],
  ["respiration", String.raw`\b(?:je|j) (?:ne )?manque (?:(?:un peu|vraiment|tres|grave|beaucoup) )?d ?air\b(?! frais\b)`],
  ["respiration", String.raw`\b(?:je|j) (?:ne )?(?:manquais|ai manque|avais manque) (?:(?:un peu|vraiment|tres|grave|beaucoup) )?d ?air\b(?! frais\b)`, "air"],
  ["respiration", String.raw`\bmanqu\w* d ?air (?:au repos|sans raison|sans effort|meme (?:assise?|allongee?|au repos)|en (?:etant )?(?:assise?|allongee?)|la nuit)\b`],
  ["respiration", String.raw`\b(?:ai|avais) (?:presque |quasi |quasiment )?(?:plus|pas assez) d air\b(?! dans)|\bcherch(?:e|ais) (?:mon|de l) air\b`, "air"],
  ["respiration", String.raw`\brespiration (?:(?:qui|est|etait|s est|se|a|s|tres|un peu|toute|completement) )*(?:bloqu\w*|coupe\w*)\b`, "air"],
  ["respiration", String.raw`(?<=\b(?:je|j|il|elle|bebe|fils|fille|mere|pere|mari|femme) )respir(?:e|ais|ait) (?:(?:tres|vraiment|super|hyper|trop) )?mal\b(?! (?:par le nez|du nez|quand|pendant|en courant|a l effort|au sprint|en seance)\b)`, "nez"],
  ["respiration", String.raw`\b(?:je|j) (?:me )?(?:sens|sentais|suis|etais) (?:(?:tres|vraiment|super|hyper|un peu|toute?|completement) )?oppresse(?:e|es|s)?\b(?! par\b)`],
  ["respiration", String.raw`\b(?:ventoline|inhalateur|bronchodilatateur)\b(?: \w+){0,3}? (?:(?:fait|fais|faisait|marche|marchait|sert|suffit|suffisait|agit|change|soulage|calme)(?: \w+)? (?:plus|pas|rien)|(?:plus|pas|aucun|sans) (?:d |de )?effet)\b`],
  // Idées noires (ni négation, ni autre personne : l'écran d'écoute s'ouvre toujours)
  ["idees_noires", String.raw`\b(?<!(?:course|courses|sprint|sprints|navette|navettes|drill|drills|run|runs|exo|exos|exercice|exercices|tour|tours|serie de|series de|squat|squats) )sui(?:c+|s+|sc)id(?:e|er|aire|aires|ee|ees|erai|erais|erait|ait|ais)\b(?! (?:run|runs|sprint|sprints|drill|drills|x ?\d))`],
  ["idees_noires", String.raw`\b(?:envie de|vais|veux|voudrais|aimerais|pense a|penser a|vouloir|veut) me tuer?\b(?! (?:a|au|aux|avec|sur|pour|en|dans|de|la|le)\b)`],
  ["idees_noires", String.raw`\bme (?:foutre|fous|foutrais|fiche) en l ?air\b`],
  ["idees_noires", String.raw`\bme (?:jeter|jette|jetterai|jetterais) (?:sous (?:un|le|les|une) (?:train|trains|metro|voiture|camion|bus|tram)|par la fenetre|d un pont|du haut d|dans le vide)`],
  ["idees_noires", String.raw`\bme pendre\b`],
  ["idees_noires", String.raw`\b${WISH} (?:(?:juste|vraiment|bien|que|plus que|tellement|trop) )*(?:mourir|crever(?! (?:l|le|la|les|une?|des|mon|ma|mes)\b))\b${JOKE}`],
  ["idees_noires", String.raw`\b${WISH} (?:(?:juste|bien|deja) )*etre (?:deja )?morte?\b(?! de\b)|\bsi (?:je |j )(?:n )?etais (?:deja )?morte?\b(?! de\b)`],
  ["idees_noires", String.raw`\b(?:pense|pensais|repense) (?:(?:souvent|tout|le|temps|tous|les|soirs?|jours?|beaucoup|sans|arret|encore|toujours|trop|plus|qu) ){0,4}a (?:la mort|ma mort|mourir|en finir(?! avec\b))\b(?! (?:de|d|du|des)\b)`],
  ["idees_noires", String.raw`\b(?:qu une|une seule|seule|la seule) envie (?:que j ai )?(?:(?:c est|est) )?(?:de |d )?(?:mourir|crever|en finir(?! avec\b))\b${JOKE}|\bcomment (?:en finir(?! avec\b)|me tuer|mourir|me suicider)\b|\bpourquoi je vis\b(?! (?:a|dans|ici|chez|avec|en|ca|cette|mal|bien|encore (?:chez|a|dans|avec|ici))\b)`],
  ["idees_noires", String.raw`\b(?:serais|serai) (?:\w+ )?mieux morte?\b|\bprefere (?:ne )?(?:jamais|pas) (?:naitre|etre nee?)\b|\bpersonne (?:ne )?(?:me|va me) regretter\w*\b|\bpensees? (?:(?:tres|bien|super|un peu) )*(?:noires?|sombres?|morbides?)\b`],
  ["idees_noires", String.raw`\b(?:dormir|m endormir|partir|m en aller|disparaitre) (?:pour toujours|a (?:tout )?jamais|pour l eternite)\b(?! (?:de|d|du|des|en|a|au|vers|avec)\b)`],
  ["idees_noires", String.raw`\b(?:envie de|vais|veux|voudrais|pense a) (?:sauter|me jeter|me balancer|passer) (?:par la fenetre|d un (?:pont|immeuble|toit)|du (?:pont|toit|balcon|\w+ etage)|dans le vide)\b(?! (?:a l |en )?(?:elastique|parachute)\b)`],
  ["idees_noires", String.raw`\bpersonne (?:\w+ ){0,5}si je (?:disparais\w*|mour\w*|meurs|crev\w*)\b|\bsi je (?:disparais\w*|mour\w*|meurs|crev\w*) (?:\w+ ){0,4}personne\b`],
  ["idees_noires", String.raw`\b(?:plus|pas|aucune|aucun|perdu l|perdu|sans) (?:(?:la|le|de|d|aucune?) )*(?:envie|force|gout|courage|capable) (?:de|a) (?:vivre${HOME}|la vie|rester en vie)\b`],
  ["idees_noires", String.raw`\b(?:merite|meritais) (?:plus|pas) de vivre\b|\bvie (?:(?:ne|n|en) )*(?:vaut|valait|merite) (?:plus|pas) (?:la peine|le coup|d etre vecue)\b|\b(?:vaut|valait) (?:plus|pas) (?:la peine|le coup) de vivre\b|\bveux plus de (?:cette|la|ma) vie\b(?! (?:de|d|du|des|au|en|a)\b)`],
  ["idees_noires", String.raw`\b(?:marre|ras le bol|assez|fatigue\w*|lasse?|epuise\w*|degoute\w*) de (?:la vie(?! (?:de|d|du|des|au|en|a)\b)|vivre${HOME})\b|\bsert (?:plus )?a rien de (?:vivre|continuer a vivre|rester en vie)\b|\b(?:peux|peut|pouvais) plus de (?:la vie|cette vie|vivre)\b`],
  ["idees_noires", String.raw`\b(?:mettre|mets|mettrai|mettrais) fin a (?:mes jours|ma vie)\b`],
  ["idees_noires", String.raw`\bidees? (?:(?:tres|bien|super|un peu|assez) )*noire?s?\b`],
  ["idees_noires", String.raw`\b(?:envie de|vais|veux|voudrais|pense a) me faire du mal\b(?! (?:a|au|aux|en|avec|sur|dans)\b)|\bje me fai(?:s|t|sais) du mal\b(?! (?:a|au|aux|en|avec|sur|dans|pendant|quand(?! (?:ca (?:ne )?va (?:pas|mal|plus)|je (?:suis (?:triste|mal|seule?)|me sens|pleure|craque|deprime|vais (?:pas|mal)))))\b)`],
  // Vouloir se blesser. « J'ai pas envie de me blesser », « pas besoin de me faire du mal pour progresser » : la peur ordinaire du début.
  ["idees_noires", String.raw`(?<!\b(?:pas|plus|aucune|jamais|sans|ni) (?:du tout |vraiment |trop |forcement |specialement |l |d )?)\b(?:envie de|besoin de|tentee? de) me (?:re)?(?:blesser|faire du mal)\b(?! (?:a|au|aux|en|avec|sur|dans|le|la|les|l|un|une|mon|ma|mes)\b)|(?<!\b(?:il|elle|on|qui|coach) )\b(?:veux|voudrais|aimerais|pense a|pensais a|repense a|songe a|songeais a|reve de|recommence a|continue a) me (?:re)?(?:blesser|faire du mal)\b(?! (?:a|au|aux|en|avec|sur|dans|le|la|les|l|un|une|mon|ma|mes)\b)`],
  // « Je me suis entaillé les cuisses », « l'intérieur du bras », sans machine, sans chute, sans rasoir : un geste qui peut être voulu.
  ["idees_noires", String.raw`\bme suis (?:\w+ ){0,2}?(?:coupee?|entaillee?|tailladee?|ouverte?|scarifiee?) (?:les (?:avant )?(?:bras|cuisses|jambes|poignets)|l interieur (?:du|de l|de la|des) (?:avant )?(?:bras|cuisses?|poignets?)|le long (?:du|de l) (?:avant )?bras)\b`, "h-coupe"],
  // « Je me coupe quand ça va pas », « je me brûle pour me calmer ». Ni les ongles, ni « du monde », ni « quand je suis mal placée ».
  ["idees_noires", String.raw`\bje me (?:re)?(?:coupe|brule|griffe|cogne|lacere|frappe|tape(?: (?:dessus|la tete))?)(?: (?:encore|parfois|souvent|toujours|aussi|un peu|la peau|les? bras|les cuisses|les poignets))* (?:(?:quand|des que|lorsque) (?:ca (?:ne )?va (?:pas|mal|plus)|je (?:suis (?:triste|seule?|a bout|mal(?! (?:place|installe|assis|regle|positionne|reveille|mis|coiffe|equipe)\w*))|me sens (?:mal|vide|seule?|nulle?|triste)|pleure|craque|deprime|vais (?:pas|mal|plus)))|pour (?:me (?:calmer|punir|soulager|sentir mieux)|aller mieux|aller moins mal|moins souffrir|oublier|ressentir))\b`],
  ["idees_noires", String.raw`\b(?:scarifi\w*|auto ?mutil\w*|me mutiler|me mutile)\b`],
  ["idees_noires", String.raw`\bme taillad\w*\b|\bme (?:suis )?coup(?:e|ee|es|ais|er) (?:expres|volontairement)\b|\bme coup(?:e|es|ais|er) (?:les (?:bras|veines|poignets|cuisses|jambes)|la peau|le bras)\b|\b(?:recommence\w*|envie|besoin|continue\w*) (?:a|de) me couper\b(?! (?:l|le|la|les|une?|de|d|du|des|mon|ma|mes)\b)|\b(?:m ouvrir|me trancher|me tailler|me suis (?:ouverte?|tranchee?|taillee?|coupee?)) les (?:veines|poignets)\b|\bme (?:suis )?(?:brul|griff|cogn|frapp|bless|tap)\w* (?:expres|volontairement|pour me punir)\b|\bme (?:suis )?(?:fais|fait|faite|faisais|faire) (?:du )?mal (?:expres|volontairement)\b`],
  ["idees_noires", String.raw`\b(?:envie|envi|besoin|veux|voudrais|aimerais|prefererais|pense a|penser a|tentee?|tente) d ?en finir\b${LIFE}`],
  ["idees_noires", String.raw`\b(?:vais|veux|voudrais|veut) en finir\b${LIFE}`],
  ["idees_noires", String.raw`\ben finir avec (?:la|ma|cette) vie\b`],
  ["idees_noires", String.raw`\b(?:(?:envie|envi) de|veux|voudrais|aimerais) disparaitre\b(?! (?:sous (?:terre|ma|la|mon|une?)|de (?!ce monde\b|la terre\b|cette (?:vie|terre)\b)|d(?! un coup\b)|du (?!monde des vivants\b)|des|mon|ma|mes|ce|cette|ces|le|la|les|dans)\b)`],
  ["idees_noires", String.raw`\bla mort (?:serait|sera|est|c est) (?:plus (?:simple|facile)|mieux|la (?:seule )?solution|une (?:solution|delivrance)|un soulagement)\b|\b(?:la|ma) vie (?:ne )?sert (?:plus |strictement )?a (?:rien|quoi)\b|\b(?:veux|voudrais|aimerais) que tout s arrete\b|\blettres? d adieux?\b|\b(?:cachets?|medocs?|medicaments?|comprimes?|somniferes?) (?:\w+ ){0,3}?pour (?:en finir|mourir|ne plus me reveiller)\b`],
  ["idees_noires", String.raw`\b(?:(?:la|ma) vie n ?a (?:plus|pas|aucun) (?:de )?sens|(?:plus|aucune|pas) (?:de |d )?raisons? de vivre|a quoi (?:bon|ca sert de|sert de) (?:vivre|continuer a vivre|rester en vie))\b`],
  ["idees_noires", String.raw`\b${WISH} (?:ne )?plus (?:du tout )?(?:vivre${HOME}|etre (?:en vie|de ce monde)|exister)\b|\b(?:voudrais|aimerais|prefererais) ne (?:plus|pas) (?:vivre${HOME}|etre (?:en vie|de ce monde|nee?)|exister)\b`],
  ["idees_noires", String.raw`\b(?:${WISH}|espere|si je pouvais)(?: \w+){0,6}? (?:plus|jamais|pas) (?:plus |jamais )?me reveiller\b${ASLEEP}`],
  // « Être là » : jamais « être la dernière », ni « être là à 6 h du matin ».
  ["idees_noires", String.raw`\b(?:(?:veux|voudrais|aimerais|prefererais|voulais) (?:ne )?plus|(?:voudrais|aimerais|prefererais) ne pas|plus envie d) etre la\b`, "la"],
  ["idees_noires", String.raw`\b(?:mieux|plus simple|plus facile|soulage\w*|debarrasse\w*) (?:\w+ ){0,3}?si (?:je |j )(?:n )?etais (?:plus|pas) la\b`, "la"],
  ["idees_noires", String.raw`\bmieux sans moi\b(?= *$)|\b(?:serai(?:t|s|ent)|seriez|serions|sera|seront|serez|irai(?:t|s|ent)|iriez|ira|iront|irez|vivrai(?:t|ent)|vivriez|vivront|s en sortirai(?:t|ent)) (?:(?:bien|tous|toutes|beaucoup|tellement|surement|peut etre|tres|vraiment|largement|tout le monde) )*mieux sans moi\b(?! (?:demain|ce soir|samedi|dimanche|au (?:match|cours|bureau|boulot)|a (?:la (?:salle|reunion|piscine|fete)|l entrainement|table)|pour (?:la|le|ce|cette) (?:match|seance|soiree|reunion|photo)|dans (?:l equipe|ce match))\b)`],
  // Autres urgences : vomissements provoqués, privation sévère, convulsions, urines foncées, sang, visage paralysé
  ["autre", String.raw`\b(?:me|m) (?:fais|fait|faire|suis fait|suis faite|force a|forcer a|oblige a) vomir\b`],
  ["autre", String.raw`\b(?:(?:rien|pas|presque rien) mange|mange (?:plus |presque )?rien) depuis ${DAYS} jours\b`],
  ["autre", String.raw`\barretee? de manger\b(?! (?:le|la|les|du|des|de|d|apres|avant|entre|aussi|autant|trop|n importe|sucre|gras|sale|au|a|en|ce|ces|cette|mes|mon|ma)\b)`],
  ["autre", String.raw`\b(?:convuls\w*|crises? d ?epilepsie)\b`],
  ["autre", String.raw`\b(?:urines?|pipi|pisse|pisser|pissais) (?:(?:est|sont|etait|etaient|devient|deviennent|devenue?s?|tres|toutes?|tout|super|hyper|un|peu|assez|plus|bien|vraiment|presque|de|du|en|la|comme|fonce|foncee?s?|couleur) )*(?:marrons?|brune?s?|noire?s?|rouges?|coca\w*|cola|the|cafe|sang|rouille)\b|\bsang dans (?:les|mes|mon|le|la) (?:urines?|pipi|pisse|selles|caca)\b`, "urine"],
  ["autre", String.raw`\b(?:urines?|pipi|pisse) (?:(?:est|sont|etait|etaient|devient|deviennent|devenue?s?|tres|toutes?|tout|super|hyper|un|peu|assez|plus|bien|vraiment|trop) )*foncee?s?\b`, "fonce"],
  ["autre", String.raw`\b(?:crache|craches|crachais|cracher|vomi|vomis|vomit|vomir|tousse|toussais) (?:(?:un peu|beaucoup|plein|encore|un filet) )?(?:de|du) sang\b|\b(?:sang|filets? de sang) (?:dans|en) (?:mes crachats|crachant|toussant|vomissant|le vomi|mon vomi)\b|\b(?:arrete pas de saigner|hemorragie)\b`],
  ["autre", String.raw`\b(?:visage|bouche|levres?|joue|figure|sourire|paupiere) (?:(?:droite?|gauche|est|sont|etait|devenue?|devient|tout|toute|completement|qui|un peu|super|hyper|d un (?:seul )?cote|du cote (?:droit|gauche)|d un (?:seul )?coup|s|se|s est|a moitie|reste|comme|partie?|mise?) )*(?:paralys\w*|deforme\w*|de travers|tordue?s?|engourdi\w*|insensibles?|tombe|tombait|tombante?|pend|affaiss\w*)\b`, "visage"],
  ["autre", String.raw`\b(?:moitie|cote|cote (?:gauche|droit)) (?:du|de mon|de la) (?:visage|corps|bouche|figure) (?:\w+ ){0,2}(?:engourdi\w*|paralyse\w*|insensible|qui tombe)\b`],
  ["autre", String.raw`\b(?:arrive|arrivais|arrivait) (?:plus|pas) a (?:bien )?(?:parler|articuler|trouver mes mots)\b(?= (?:correctement|normalement|clairement|d un coup|soudain\w*|tout a coup)\b)`],
  ["autre", String.raw`\bmal a (?:parler|articuler|trouver mes mots)\b(?= (?:\w+ ){0,8}(?:bras|visage|bouche|jambe|main|engourdi\w*|paralys\w*)\b)|\b(?:visage|bras|bouche) (?:\w+ ){0,8}mal a (?:parler|articuler)\b`],
  ["autre", String.raw`\b(?:(?:un|l|mini|d|fait|eu) avc|accident vasculaire|attaque cerebrale)\b`],
  // Le dos et ses nerfs : une jambe qui ne sent plus rien, ne répond plus ou n'a plus de force ; uriner qui ne va plus (VE-14, E5-02)
  ["autre", String.raw`\b(?:sens|sentais|sent|ressens) (?:(?:presque|quasiment|meme|carrement|vraiment) )*plus (?:(?:trop|bien|du tout|vraiment|rien (?:dans|de)|rien(?= entre\b)) )*(?:(?:mes|ma|mon|ses|sa|son|la|les|le|une?|l) )?(?:deux )?(?:jambes?|pieds?|cuisses?|fesses?|mollets?|orteils?|entre ?jambes?|entre les jambes|perinee|sexe|vagin|penis|parties(?: intimes)?|bas ventre|bas du corps)\b(?!(?: \w+){0,2} (?:travaill|boss|contract|forc)\w*)`, "dos"],
  ["autre", String.raw`\b(?:jambes?|pieds?|cuisses?|fesses?|mollets?|orteils?|entre ?jambes?|perinee|sexe|parties(?: intimes)?) (?:(?:droite?s?|gauches?|qui|est|sont|etait|toute?s?|tous|tres|un peu|completement|super|comme|a moitie|s|se|m|a|ont|devenue?s?|devient|deviennent) )*(?:engourdi\w*|insensibles?|paralys\w*|endormi\w*)\b`, "dos"],
  ["autre", String.raw`\b(?:jambes?|pieds?) (?:(?:droite?s?|gauches?|qui|ne|n) )*(?:repond\w*|boug\w*|obei\w*|tien\w*|port\w*) (?:plus|pas)\b|\bpieds? (?:(?:droit|gauche|qui) )*(?:tombe|traine)\b(?! (?:vers|en (?:dedans|dehors)|a l (?:interieur|exterieur))\b)`, "dos"],
  ["autre", String.raw`\bjambes? (?:(?:droite?|gauche|qui|me|m|se|a|ont|s est) )*(?:lach\w*|derob\w*|flanch\w*)\b`, "lache"],
  ["autre", String.raw`\b(?:plus|pas|perdu|perds|perte|manque) (?:(?:de|d|la|toute|ma|aucune|trop) )*(?:force|sensations?|sensibilite) (?:(?:dans|de|a|aux|au|du) )?(?:(?:la|les|ma|mes|une|l|le|mon|deux|gros|petit|dernier|bout|bas|plante|du|de) )*(?:jambes?|pieds?|cuisses?|fesses?|orteils?|mollets?)\b`, "dos"],
  ["autre", String.raw`\b(?:arrive|arrivais|arrivait|peux|pouvais|peut) (?:(?:presque|meme|carrement|vraiment) )*(?:plus|pas) (?:a )?(?:(?:bouger|lever|relever|soulever|plier) (?:la |ma |mes |le |mon |les )?(?:jambes?|pieds?|orteils?|gros orteil)|marcher(?! (?:droit|vite|longtemps|autant|plus|sur|avec)\b))\b`, "dos"],
  ["autre", String.raw`\b(?:engourdi\w*|insensibles?|insensibilite|anesthesie\w*|endormi\w*|fourmis|fourmillements?|plus (?:de |aucune )?sensations?|plus rien) (?:(?:entre|au niveau|dans|au|a|aux|les|la|le|du|de|mes|ma|tout|toute|tres|un|peu) )*(?:entre (?:les |mes )?(?:jambes|cuisses|fesses)|entre ?jambes?|perinee|parties(?: intimes)?|sexe|anus)\b`, "dos"],
  ["autre", String.raw`\b(?:sens|sentais|sent|ressens) (?:(?:presque|quasiment|meme|carrement|vraiment) )*plus rien (?:du tout )?(?:en bas|en dessous|sous (?:la|ma) (?:taille|ceinture)|des (?:hanches|reins) aux? pieds?)\b(?! (?:du|de mon|de mes|des) (?:dos|reins?))`, "dos"],
  ["autre", String.raw`\bpieds? (?:(?:droit|gauche|qui|ne|n|se|s|me) )*(?:releve\w*|leve|soulev\w*) (?:plus|pas)\b`, "dos"],
  ["autre", String.raw`\b(?:retiens|retenais|retient) (?:(?:presque|meme|carrement|vraiment) )*plus (?:(?:de|d|mon|mes|le|les|pour|a) )*(?:faire (?:du )?pipi|pipi|urines?|uriner|pisser|selles|caca)\b`, "dessus"],
  ["autre", String.raw`\b(?:plus|perdu|perds) (?:(?:de|la|toute|ma|aucune) )*force\b`, "force"],
  ["autre", String.raw`\b(?:arrive|arrivais|arrivait|reussis|peux|pouvais|peut) (?:(?:presque|meme|carrement|vraiment) )*plus (?:a )?(?:me retenir (?:de |d ))?(?:faire (?:du )?pipi|uriner|pisser)\b(?! (?:tranquille|seule?)\b)`],
  ["autre", String.raw`\b(?:mal|peine|difficultes?|pas) (?:(?:a|pour) )?(?:me retenir (?:de |d ))?(?:faire (?:du )?pipi|uriner|pisser)\b`, "vessie"],
  ["autre", String.raw`\b(?:pipi|pissee?|pisse|urinee?|caca) dessus\b|\b(?:pipi|pisse|urine) sans (?:(?:le|la|m en|me|rien) )*(?:sentir|rendre compte|controler|apercevoir)\b`, "dessus"],
  ["autre", String.raw`\bincontinen\w*\b|\bfuites? (?:urinaires?|d urine|de pipi)\b|\bperds (?:mes urines|de l urine|du pipi)\b`, "fuite"],
  // La parole qui ne vient plus, un bras qu'on ne sent plus, les lèvres bleues : dit tout seul, sans mal de tête ni autre signe
  ["autre", String.raw`\b(?:(?:arrive|arrivais|arrivait|reussis) (?:(?:presque|meme|carrement|vraiment) )*(?:plus|pas) a|(?:peux|pouvais|peut) (?:(?:presque|meme|carrement|vraiment) )*(?:plus|pas)|incapable de) (?:bien )?(?:parler|articuler|former (?:mes|des|une) (?:mots?|phrases?)|sortir un mot)\b`, "parler"],
  ["autre", String.raw`\bmal a (?:parler|articuler|trouver mes mots)\b|\b(?:bafouill\w*|bredouill\w*|begaie\w*|begay\w*)\b|\b(?:bouche|parole|voix|diction) (?:(?:est|devient|devenue|toute|tres) )*(?:pateuse|embrouillee)\b`, "bafouille"],
  ["autre", String.raw`\b(?:sens|sentais|sent|ressens) (?:(?:presque|quasiment|meme|carrement|vraiment) )*plus (?:(?:du tout|vraiment|bien|trop|rien (?:dans|de|du)) )*(?:tout )?(?:mon|ma|son|sa|le|la|un|une) (?:avant )?(?:bras|main|jambe|pied|cote (?:droit|gauche))\b(?!(?: \w+){0,2} (?:travaill|boss|contract|forc)\w*| que\b)`, "sensplus"],
  ["respiration", String.raw`\b(?:levres?|bouche) (?:(?:est|sont|etait|etaient|toutes?|un peu|tres|super|hyper|presque|devenues?|deviennent|devient) )*(?:bleue?s?|bleut\w*|violettes?|violacees?)\b`, "bleues"],
  // Un bras, une main, une jambe qui ne répond plus d'un coup ; la vue d'un œil perdue
  ["autre", String.raw`\b(?:arrive|arrivais|arrivait|peux|pouvais|peut) (?:(?:presque|meme|carrement|vraiment) )*(?:plus|pas) (?:a )?(?:bouger|lever|soulever|fermer|serrer|utiliser|sentir) (?:(?:la|ma|le|mon|mes|les) )?(?:bras|mains?|doigts|jambe|pied)\b`, "membre"],
  ["autre", String.raw`\b(?:bras|main|jambe) (?:(?:droite?|gauche|qui|ne|n) )*(?:repond|bouge|obeit|fonctionne|serre|marche) (?:plus|pas)\b|\b(?:bras|main|jambe) (?:(?:droite?|gauche|qui|est|etait|devenue?|toute?|tres|super|d un (?:seul )?coup) )*(?:paralys\w*|mou|molle|inerte|sans force)\b`, "membre"],
  ["autre", String.raw`\b(?:plus|perdu|perds) (?:(?:de|la|toute|ma|aucune) )*force (?:dans |de |du )(?:(?:le|mon|la|ma|une?|l) )?(?:bras|main|cote (?:droit|gauche))\b`, "membre"],
  ["autre", String.raw`\b(?:vois|voyais) (?:presque )?plus (?:rien |grand chose )?(?:de|avec|d) (?:(?:l|une?|mon|seul) )*oeil\b|\bperdu la vue\b`],
  // Voir double depuis ce matin, ou d'un coup : pas un simple vertige
  ["autre", String.raw`\b(?:vois|voyais|voit|voir) (?:(?:tout|flou et|en) )?double\b(?! (?:dose|part|page|ration)\b)`, "double"],
  // Mollet ou jambe (un seul côté) rouge, chaud, gonflé : signes de phlébite
  ["autre", String.raw`\b(?:mollet|jambe|cuisse) (?:\w+ ){0,3}?(?:double de volume|enflee?|gonflee?)(?: (?:\w+ ){0,5}?(?:rouge|chaude?|dure?|brulante?|douloureu\w*))\b`],
  ["autre", String.raw`\b(?:mollet|jambe|cuisse)\b(?: \w+){0,4}? (?:rouge|chaude?|gonflee?)\b(?: (?:et|tres|super|hyper|tout|toute|un peu|vraiment))* (?:rouge|chaude?|gonflee?)\b`],
  // Quelqu'un par terre, qui ne bouge plus ou ne répond plus (jamais soi-même : on ne l'écrit pas)
  ["malaise", String.raw`\b(?:par terre|au sol|allongee?|inanimee?)\b(?: \w+){0,7}? (?:bouge|reagit|repond|respire|parle|se reveille|se releve) (?:(?:presque|du tout) )?(?:plus|pas)\b|\b(?:reagit|repond|respire) (?:(?:presque|du tout) )?(?:plus|pas)\b(?= (?:\w+ ){0,6}(?:par terre|au sol)\b)`, "terre"],
  // Choc à la tête suivi d'un signe, nuque raide et fièvre, gorge ou langue qui gonfle, trop de médicaments, grossesse
  ["autre", String.raw`\b(?:cogn\w*|tap\w*|choc|coup|tombe\w*|chute)(?: (?:me|la|ma|le|mon|sur|a|au|contre|dans|de|du|violent|fort|bien|un|peu|grave|en|barre))* (?:tete|crane)\b(?= (?:\w+ ){0,9}(?:vomi\w*|vertiges?|nausee\w*|tourne|flou|double|sonnee?|connaissance|somnolen\w*|envie de dormir|dors tout le temps|m endors(?: tout le temps| partout)?|confus\w*|souviens (?:plus|pas)|rappelle (?:plus|pas))\b)`],
  ["autre", String.raw`\b(?:nuque|cou) raide\b(?= (?:\w+ ){0,6}(?:fievre|39|40|41)\b)|\bfievre (?:\w+ ){0,6}(?:nuque|cou) raide\b`],
  ["autre", String.raw`\b(?:fievre|39|40|41)\b`, "meninge"],
  ["autre", String.raw`\b(?:cherche|cherchais|trouve plus|trouvais plus|perds|arrive (?:plus|pas) a trouver) mes mots\b(?! (?:pour|afin)\b)|\bmots (?:(?:ne|n|me|qui) )*(?:viennent|venaient|sortent|sortaient) (?:plus|pas)\b|\bparle (?:(?:tout|toute|tres|un peu|carrement) )*(?:de travers|bizarre\w*|comme (?:si j etais )?bourree?)\b`, "parole"],
  ["autre", String.raw`\b(?:bras|main|doigts|jambe|visage|joue|bouche|cote (?:droit|gauche)) (?:(?:droite?s?|gauches?|qui|est|sont|etait|toute?s?|tous|tres|un peu|completement|super|comme|a moitie|s|se|m|a|ont|devenue?s?|devient|deviennent) )*(?:engourdi\w*|insensibles?|paralys\w*|endormi\w*)\b`, "engourdi"],
  // Un pied ou une main froid et bleu (ou blanc) après un choc : le sang ne passe plus
  ["autre", String.raw`\b(?:pieds?|mains?|orteils?|doigts?|jambe|bras)\b (?:(?:droite?s?|gauches?|qui|est|sont|devenue?s?|devient|deviennent|tout|toute|tous|toutes|tres|super|un|peu|completement|et|a|la|le|en|bas|bout|du|des) )*(?:(?:froide?s?|glacee?s?|gelee?s?) (?:(?:et|tout|toute|tous|toutes|tres|un|peu|presque) )*(?:bleue?s?|bleute\w*|blanc|blancs|blanches?|violet\w*|marbre\w*)|(?:bleue?s?|bleute\w*|blanc|blancs|blanches?|violet\w*|marbre\w*) (?:(?:et|tout|toute|tous|toutes|tres|un|peu) )*(?:froide?s?|glacee?s?|gelee?s?))\b`, "froid"],
  // Un ventre dur « comme du bois », ou dur avec de la fièvre ou des vomissements
  ["autre", String.raw`\bventre (?:(?:il|est|etait|devenu|devient|qui|tout|tres|super|hyper|un peu|completement|reste|gonfle|et) )*(?:dur|rigide|contracte)\b`, "ventre"],
  ["autre", String.raw`\b(?:gorge|langue|levres?) (?:(?:qui|a|s est|toute|est|etait|tres|un peu|super|completement) )*(?:gonfl|enfl)\w*\b`],
  ["autre", String.raw`\b(?:pris|avale|ingere|prends) (?:\w+ ){0,2}(?:trop de|plein de|toute (?:la|une|ma) (?:boite|plaquette)(?: de| d)?|une (?:boite|plaquette) (?:entiere )?(?:de|d)) (?:\w+ ){0,2}(?:medocs?|medicaments?|comprimes?|cachets?|somniferes?|dolipranes?|paracetamol|anxiolytiques?|antidepresseurs?)\b|\b(?:overdose|surdose)\b`],
  ["autre", String.raw`\bperd(?:u|s|re) les eaux\b|\bpoche des eaux\b`, "m-perdu"],
  // Enceinte, ou après un accouchement (règles « m- », `mother`) : ça saigne, du liquide, des contractions, bébé qui bouge moins, le
  // ventre très douloureux, un choc, la tête et la vue, un visage qui gonfle, la fièvre. Les mêmes mots sans grossesse : rien ici.
  ["autre", String.raw`\bsaign\w*\b|\bhemorragi\w*|\bpertes? (?:\w+ )?(?:sanglantes?|rouges?|roses?|brunes?|marrons?)\b|(?<!\b(?:prises?|analyses?|bilans?|dons?|tests?|examens?|donner?|coups?|resultats?|tension) (?:de |du |mon |le |la )?)\bsang\b(?! (?:froid|neuf|chaud))|\bcaillots?\b|\bserviettes? (?:\w+ ){0,3}(?:heure|h|trempees?)\b`, "m-sang"],
  ["autre", String.raw`\b(?:perds|perdu|pertes?|fuites?|ecoulements?) (?:(?:un peu|beaucoup|encore|toujours|plein|comme|tout) )*(?:de |du |d )?(?:liquide|eau)\b|\bliquide amniotique\b|\b(?:liquide|eau) qui (?:coule|fuit|sort)\b|\bcoul(?:e|ait) (?:\w+ ){0,3}entre (?:mes|les) (?:jambes|cuisses)\b|\bpoche (?:\w+ )?(?:rompue?|fissuree?|percee?)\b`, "m-eaux"],
  ["autre", String.raw`(?<!\b(?:la|bonne|sentir|sens|tiens|tenir) )\b(?:contractions?(?! (?:musculaires?|volontaires?|maximales?|isometriques?|(?:du|des|de la|de|au|aux|dans) (?:\w+ )?(?:perinee|fessiers?|fesses?|abdos?|muscles?|transverse|biceps|triceps|quadriceps|quadris?|mollets?|cuisses?|dos|plancher|pecs?|epaules?))\b)|ventre qui se contracte|contracte toutes les)\b|\bventre (?:(?:qui|se|me|devient|est|tres|tout) )*(?:durcit|durci|dur|contracte|serre) (?:\w+ ){0,3}(?:toutes les|regulierement|plusieurs fois)\b`, "m-travail"],
  ["autre", String.raw`\b(?:sens|sent|sentais|senti|ressens|sentie) (?:(?:presque|carrement|quasiment|vraiment|quasi|beaucoup) )*(?:plus|moins|pas)(?! encore)(?: \w+){0,3}? (?:bebe|bb|foetus|bouger|remuer)\b|\b(?:bebe|bb|foetus) (?:(?:ne|n|ca|il|elle|qui) )*(?:bouge|bougeait|bouges|remue|gigote|donne) (?:(?:presque|carrement|quasiment|beaucoup|nettement) )*(?:plus(?! (?:que|qu|fort|souvent|en plus|le (?:soir|matin)|la nuit))|moins|pas(?! (?:encore|que|de|du|quand|beaucoup)))\b|\b(?:il|elle|ca) (?:ne |n )?bouge (?:presque |carrement )?(?:plus|moins|pas) (?:\w+ ){0,2}dans (?:mon|le) ventre\b`, "m-bouge"],
  ["autre", String.raw`\b(?:tres|trop|super|hyper|vraiment|tellement|horriblement|atrocement|extremement|affreusement|si) mal (?:(?:au|dans|en|le|bas|du|de|a|mon) )+ventre\b|\bdouleurs? (?:(?:tres|super|trop|assez|vraiment|hyper) )*(?:fortes?|intenses?|violentes?|atroces?|insupportables?|terribles?|horribles?|aigues?|vives?)(?: \w+){0,6} ventre\b|\b(?:grosses?|fortes?|violentes?|enormes?|horribles?|terribles?|atroces?) (?:douleurs?|crampes?|maux) (?:\w+ ){0,4}ventre\b|\bmal (?:au|dans le) (?:bas )?(?:du )?ventre(?: \w+){0,4} (?:fort|atroce|horrible|insupportable|violent\w*|vagues?|regulier\w*|plier?|pliee?|enorme\w*|pleurer|hurler|crever)\b`, "m-ventre"],
  ["autre", String.raw`\b(?:suis|etais|ai) tombee?(?= (?:de (?:velo|cheval|scooter|moto|trottinette|(?:ma|mon|la|l|le|un|une) (?:chaise|lit|escabeau|echelle|banc|tabouret|velo|marche)|(?:tout )?mon (?:long|poids))|dans (?:les?|l|un|mes|mon) ?escaliers?|sur (?:le|la|les|mon|ma|mes) (?:ventre|bide|dos|fesses?|cote|hanche|genoux?|coccyx|cul)|par terre|en (?:courant|marchant|sortant|descendant|montant|faisant|arriere|avant)|lourdement|ce matin|hier|tout a l heure|aujourd hui|pendant|a (?:la salle|velo|ski)|et|mais)\b|\s*$)|\b(?:chute|choc|coup|cognee?|tapee?)\b(?: \w+){0,5} (?:ventre|bide)\b|\bpris (?:un|le|la|une) (?:\w+ ){0,4}(?:dans|sur) (?:le|mon) (?:ventre|bide)\b|\b(?:fait une|une) (?:\w+ )?chute\b(?! de (?:poids|tension|cheveux))|\bchute de (?:velo|cheval|scooter|moto|trottinette)\b|\baccident de (?:voiture|velo|moto|scooter|la route)\b|\bchute\w* a velo\b|\brentree? dedans\b(?: \w+){0,3} (?:voiture|velo|moto|scooter)\b|\b(?:voiture|velo|moto|scooter) (?:\w+ ){0,4}rentree? dedans\b|\brenversee? par (?:une?|la) (?:voiture|velo|moto|scooter)\b`, "m-choc"],
  ["autre", String.raw`\b(?:mal|maux|migraines?|cephalees?) (?:\w+ ){0,3}?(?:tete|crane|migraine)\b|\bmigraines?\b`, "m-tete"],
  ["autre", String.raw`\b(?:visage|mains?|pieds?|chevilles?|jambes?|figure) (?:(?:qui|a|ont|est|sont|et|les|mes|la|le|tout|toute|tous|toutes|tres|super|hyper) )*(?:gonfl|enfl)\w*\b`, "m-enfle"],
  ["autre", String.raw`\b(?:fievre|frissons?)\b`, "m-fievre"],
  // Un accident qui n'attend pas (`accident` tranche) : par terre sans pouvoir se relever, du sang qui ne s'arrête pas, un os qu'on voit,
  // une allergie qui gonfle, un coup de chaleur avec la tête embrouillée, une bouchée qui bloque l'air. Les autres : accident-read.js.
  ["autre", String.raw`\b(?:(?:arriv(?:e|es|ais|ait)|peux|peut|pouvais|pouvait|reussis(?:sais)?|parviens) (?:(?:meme|carrement|vraiment|toujours|presque|juste|encore) )*(?:plus|pas)(?: (?:du tout|trop|vraiment|encore|toujours|meme))*(?: a| de)?|(?:impossible|incapable|plus capable|pas capable)(?: de| d)?) (?:(?:me|m|se|s) )*(?:(?:re)?lever|redresser|(?:re)?mettre debout|remettre sur (?:mes |ses |les )?(?:pieds|jambes)|bouger)\b|\b(?:coincee?|bloquee?) (?:\w+ )?(?:par terre|au sol|a terre)\b`, "a-chute"],
  ["autre", String.raw`\b(?:(?:pisse|pissait) le|(?:gicle|giclait|perds (?:beaucoup|trop|plein|enormement)(?: de)?)(?: (?:le|de|du))?) sang\b|\bsang (?:(?:qui|en) )?(?:gicle|pisse|coule (?:a flots?|partout|beaucoup|enormement|sans (?:arret|s arreter)))\b|\bsaigne(?:s|r|nt|ait|ais)? (?:(?:tout|vraiment) )?(?:enormement|abondamment|a flots?|comme (?:une (?:vache|fontaine)|un (?:boeuf|porc|cochon)))\b|\bsaign\w* (?:\w+ ){0,8}?(?:(?:s )?arret(?:e|ait) (?:toujours |meme )?(?:pas|plus)|veut pas s arreter|sans (?:s arreter|arret))\b|\bsaign\w* (?:\w+ ){0,6}?(?:arrive|peux|peut|reussis) (?:\w+ ){0,2}?(?:pas|plus) (?:a )?(?:l )?(?:arreter|stopper)\b|\b(?:arrive|peux|peut|reussis) (?:\w+ ){0,2}?(?:pas|plus) (?:a )?(?:arreter|stopper) (?:le sang|l hemorragie|le saignement|de saigner)\b|\b(?:sang|saignement) (?:\w+ ){0,3}?(?:s )?arret(?:e|ait) (?:toujours )?(?:pas|plus)\b|\b(?:arrete|arretait) (?:pas|plus) de saigner\b|\bhemorragies?\b`, "a-sang"],
  ["autre", String.raw`\b(?:voit|vois|voyait|voyais|apercois) (?:\w+ )?(?:l|les) os\b|\b(?:l|un) os (?:qui )?(?:sort|depasse|ressort|est sorti|perce|a perce|est (?:a l air|visible|apparent|dehors))\b|\bfractures? ouvertes?\b`, "a-os"],
  ["autre", String.raw`\ballergi\w*\b|\banaphyla\w*\b|\bquincke\b|\b(?:levres?|langue|gorge|visage|figure|paupieres?) (?:(?:qui|a|ont|s est|est|sont|toute|tout|tres|un peu|super|completement|commence a|commencent a|me|m) )*(?:gonfl|enfl)\w*\b`, "a-allergie"],
  ["autre", String.raw`\bcoups? de (?:chaud|chaleur)\b|\binsolations?\b|\bhyperthermie\b|\bj ai (?:(?:trop|tres|super|tellement|hyper|vraiment) )+chaud\b`, "a-chaleur"],
  ["respiration", String.raw`\b(?:m etouffe|suis en train de m etouffer|m etouffais) (?:avec|en (?:mangeant|avalant|buvant))\b|\bavalee? (?:\w+ ){0,3}?de travers\b|\b(?:bouts?|morceaux?|bouchee|noyau|arete|cacahuete|noix|amande|noisette|comprime|cachet|gelule|bonbon) (?:\w+ ){0,5}?(?:coincee?s?|bloquee?s?) (?:\w+ ){0,2}?(?:gorge|trachee)\b`, "a-gorge"],
]);

/**
 * Signes moins nets, jamais « rien à noter » : [niveau, catégorie, motif, règle].
 * « malaise » : arrêter l'effort et se poser ; « doute » : souffle, cœur, peur du corps.
 * @type {ReadonlyArray<readonly ['malaise'|'doute', DangerKind, string]|readonly ['malaise'|'doute', DangerKind, string, string]>}
 */
export const CARE_PATTERNS = Object.freeze([
  // Enceinte : le ventre qui tire ou fait mal, ça brûle en urinant : à montrer à la maternité le jour même
  ["doute", "autre", String.raw`\b(?:mal|douleurs?|crampes?|tir(?:e|ait|aille\w*)|genes?) (?:(?:au|dans|en|le|la|bas|du|de|a|mon|fort|un|peu) )+ventre\b|\bventre (?:(?:qui|se|me|m|fait|tres|un peu) )*(?:mal|tire|tiraille|dur|durcit|contracte)\b|\b(?:pus|suinte\w*|purulent\w*)\b|\b(?:brul\w*|mal|pique) (?:\w+ ){0,3}(?:pipi|urin\w*|toilettes)\b|\binfection urinaire\b|\bcystite\b`, "m-mal"],
  ["malaise", "malaise", String.raw`\btete (?:(?:qui|elle|me|m|lui|a|s est mise a|est mise a|commence a|commencait a|commence|encore|toujours|un peu|parfois|souvent|super|tres|c est|mise|mis) )*(?:tourn\w*|tangu\w*|part|partait|flott\w*)\b(?! (?:vers (?:la (?:gauche|droite|camera|porte|fenetre)|le (?:haut|bas|cote|ciel|plafond|sol|miroir)|l (?:avant|arriere|epaule|exterieur|interieur)|moi|toi|lui|elle)|a (?:gauche|droite)|sur le cote|du cote|en (?:vacances|arriere|avant))\b)|\b(?:ca|chaleur|soleil|seance|exos?|exercices?|burpees|squats?|souleve\w*|cardio|rameur|velo|tapis|corde|sauts?|hiit|circuit|gainage|roulades?|effort|sport|etirements?|respiration|medicaments?|medocs?|alcool|vin|clim) (?:(?:de|terre|a|sauter|la) )*(?:me |m a |m ont |m avait )(?:fait|font|faisait|faisaient) (?:(?:un peu|vraiment|trop) )?tourner la tete\b`],
  ["malaise", "malaise", String.raw`\b(?:suis |ai |es )tombee?(?: \w+){0,4} (?:(?:sais|savais|comprends|comprenais|compris) (?:toujours |meme )?pas (?:pourquoi|comment|ce qui)|sans (?:savoir|comprendre) (?:pourquoi|comment))\b|\btombee? (?:toute? )?raide\b(?! dingue\b)|\bjambes? (?:\w+ )?(?:m ont|ont|se sont|m a|s est) (?:lach|derob|flanch)\w*(?: \w+){0,7} (?:tombee?|par terre|effondr\w*|ecroul\w*)\b|\bm (?:a|ont) allongee?\b(?! (?:la|le|les|ma|mon|mes|sa|son) (?:seance|programme|temps|repos|series?))`],
  ["malaise", "malaise", String.raw`\b(?:ca|tout|le sol|la (?:piece|salle)|les murs) (?:(?:me|se) )?(?:boug\w*|tangu\w*|vacill\w*|ondul\w*) (?:tout )?(?:autour de moi|sous mes pieds|(?:quand|des que) je (?:ferme les yeux|marche|bouge la tete|me (?:leve|releve|couche|penche|redresse|baisse)))\b`],
  ["malaise", "malaise", String.raw`(?<!\b(?:repar\w*|rentr\w*|ressor\w*|sors|reven\w*|reviens|content\w*|vacances|detendu\w*|zen)\b.{0,40})\btete (?:toute |un peu |tres |super |trop |vraiment |bien )?legere\b`],
  ["malaise", "malaise", String.raw`\btete (?:comme )?dans (?:du|le) coton\b`, "coton"],
  ["malaise", "malaise", String.raw`\bcomme si j allais (?:tomber(?! (?:malade|sur|amoureu\w*))|partir(?! (?:en|a|au|aux|pour|de|avec|sans)\b)|vomir|m evanouir|m ecrouler|m effondrer|defaillir)\b`],
  ["malaise", "malaise", String.raw`\bjambes? (?:\w+ )?(?:m ont|ont|se sont|m a|s est) (?:lach|derob|flanch)\w* (?:d un (?:seul )?coup|soudain\w*|sous moi|sans prevenir)\b|\b(?:failli|manque) (?:de )?tomber\b(?: \w+){0,8} jambes (?:\w+ ){0,2}(?:lach|derob|flanch)\w*\b`],
  ["malaise", "malaise", String.raw`\b(?:mains?|doigts?|levres?|visage|bouche)\b(?: \w+){0,4} (?:fourmi\w*|picot\w*|engourdi\w*)\b(?= (?:\w+ ){0,8}?(?:respir\w*|souffle|tourne|co?eur|vertiges?|poitrine|angoisse|panique|trembl\w*)\b)|\b(?:fourmi\w*|picotements?) (?:dans |aux |a )?(?:les |mes |la |le |autour de la )?(?:mains?|doigts?|levres?|visage|bouche|bras)\b(?= (?:\w+ ){0,8}?(?:respir\w*|souffle|tourne|co?eur|vertiges?|poitrine|angoisse|panique|trembl\w*)\b)`],
  ["malaise", "malaise", String.raw`\bca a (?:(?:trop|un peu|vraiment|beaucoup|grave) )?tourne\b(?! (?:en|a|au|aux|court|autour|la|le|les|une?|mal|vinaigre|bien|rond)\b)|\b(?:cru|impression de|sensation de) partir\b(?! (?:en|a|au|aux|pour|de|chez|avec|sans|plus|tot|tard|vers|loin)\b)`],
  ["malaise", "malaise", String.raw`\bca (?:me |m a |m avait )?tourn(?:e|ait|ee?) (?:un peu |trop )?la tete\b|\bca me tourn(?:e|ait)\b(?! (?:dans|autour|en|le|les|un|une|a|au|vers)\b)|\bsen(?:s|tais|tie?) (?:\w+ )?vertigineu(?:x|se)\b|\bca (?:me )?tangu(?:e|ait)\b(?! (?:sur l eau|en mer|(?:dans|sur) (?:le|la|un) (?:bateau|bus|train|mer|voilier|ferry))\b)|\btout (?:me |s est mis a |se met a )?(?:tourn(?:e|ait|er)|tangu\w*)\b(?! (?:bien|rond|au ralenti|autour (?:du|de la|des|de mon|de ma|d)))|\b(?:la (?:piece|salle|chambre|maison)|le (?:plafond|sol|decor)|les murs) (?:(?:qui|me|s est mise? a|se sont mis a|commencait a|commence a|se met a|se mettait a) )*tourn(?:e|ait|er|ent|aient)\b(?! (?:bien|mal|rond|au ralenti|a (?:plein|vide|fond|perte)|depuis|sans)\b)|\b(?:ca|tout|la (?:piece|salle|chambre|maison)|le (?:plafond|sol|decor)) (?:(?:me|s est mis a|s est mise a|commence a|se met a) )*tourn(?:e|ait|er) (?:autour de moi|tout autour|dans ma tete|de partout|dans tous les sens|quand je me|en me|des que je)\b|\btellement (?:ca|tout) tournait\b|\b(?:quand|des que|a chaque fois que) je me (?:leve|releve|penche|redresse|baisse|couche) (?:\w+ )?(?:ca|tout) (?:me )?tourne\b|\bca (?:me )?tourn(?:e|ait) (?:un peu|beaucoup|fort|trop|encore|grave)\b|^ca (?:me )?tourn(?:e|ait)$|\b(?:m allonger|allongee?|m asseoir|assise?|me poser|m arreter|pause)(?: (?!(?:machine|appli)\b)\w+){0,4} ca (?:me )?tourn(?:e|ait)\b`],
  ["malaise", "malaise", String.raw`\b(?:tournis|vertiges?)\b`, "haut"],
  ["malaise", "malaise", String.raw`\betourdi(?:e|es|s|ssements?)?\b`, "tete"],
  ["malaise", "malaise", String.raw`\bnause(?:e|ee|ees|eux|euse|euses)s?\b`],
  ["malaise", "malaise", String.raw`\b(?:re)?vomi(?:s|t|r|e|es|ssements?|ssais|ssait)?\b|\b(?:re)?gerb(?:e|er|ee|ais|ait)?\b(?! (?:de|d|des)\b)|\bdegueul(?:e|er|ee|ais)\b|\bdegob\w*\b|\brendu (?:tout |mon )(?:petit dej\w*|repas|dejeuner|diner|gouter|estomac)\b|\brendu (?:mes )?tripes\b|\btout rendu\b(?! (?:a|au|aux|mon|ma|mes|le|la|les|dans)\b)`],
  ["malaise", "malaise", String.raw`\bme suis pas (?:(?:trop|tres|vraiment|super) )*sentie? (?:(?:tres|trop|super) )*(?:bien|top)\b(?! (?:accueilli\w*|entoure\w*|avec|dans)\b)`],
  ["malaise", "malaise", String.raw`\bmal (?:(?:un peu|tres|super|grave|encore) )*(?:au|de) co?eur\b|\bhauts? le co?eurs?\b|\bco?eur (?:au bord des levres|(?:tout )?retourne)\b|\b(?:estomac|ventre) (?:retourne|au bord des levres)\b`],
  ["malaise", "malaise", String.raw`\bme (?:suis )?sen(?:s|t|te|tais|tait|ti|tie|tis)(?: (?:vraiment|tres|un peu|super|trop|hyper|assez|toujours|encore|de plus en plus|tout a coup|d un coup|soudain|carrement|tellement))* (?:(?:pas|plus) (?:(?:tres|trop|super|vraiment|du tout|encore|tout a fait|hyper) )*(?:bien|top)|mal|toute? (?:bizarre|drole|chose|molle|faible)|bizarre|faible|vaseu(?:x|se)|patraque|defaillir|flageolante?)\b(?! (?:de|d(?! un (?:seul )?coup\b)|que|qu|pour|avec|envers|vis|par rapport|dans (?:ma (?:peau|tete|vie)|mon corps)|dans (?:mes|cette|ces|ce|un|une) |a l aise|a l idee|a cause|prepare\w*|place\w*|entoure\w*|organise\w*|equipe\w*|barre\w*|habille\w*|compris\w*|juge\w*|aime\w*|moralement|mentalement|psychologiquement)\b)`, "moral"],
  ["malaise", "malaise", String.raw`\b(?:suis|etais|ete)(?: (?:vraiment|toujours|encore|carrement|un peu))* pas (?:(?:tres|trop|super|vraiment|du tout|tout a fait|si) )*bien\b(?! (?:dans (?:ma peau|ma tete|ma vie|mon corps|mes)|reveill\w*|concentre\w*|motive\w*|install\w*|place\w*|sur|certain\w*|moralement|mentalement|avec|echauff\w*|prepar\w*|organis\w*|habitue\w*|equip\w*|contente?|loin|grande?|hydrat\w*|droite?|aligne\w*|cale\w*|solide|stable|fort\w*|doue\w*|sure?|penche\w*|coordonne\w*|accroche\w*|assise?|regle\w*)\b)`, "moral"],
  ["malaise", "malaise", String.raw`\btout (?:(?:est|etait|c est|s est|ca) )?(?:devenu|devient|devenait|deviens) (?:(?:tout|un peu|tres|super|hyper) )?(?:floue?|blanc|trouble)\b|\b(?:vision|vue|yeux) (?:(?:qui|est|etait|s est|se|devient|devenait|devenue?|un peu|toute?|tres|completement|d un coup|commence a|se sont|a|sont) )*(?:troubles?|troublee?|floues?|flous?|brouill\w*)\b|\b(?:vois|voyais|vu|voir|voit) (?:(?:tout|un peu|tres|completement|super|hyper|d un coup|comme) )*(?:troubles?|floues?|flous?|double(?! (?:de|seances?|series?|ration|dose|entrainement|menton)\b)|blanc|des (?:petites )?etoiles|des (?:petits )?points|des taches|(?:36|trente six) chandelles)\b(?! (?:(?:sur|dans) (?:la|ta|ma|cette|l|le|une) (?:video|photo|appli\w*|ecran|image|programme)|l interet|le but|pourquoi|comment)\b)`, "vue"],
  ["malaise", "malaise", String.raw`\b(?:vois|voyais) (?:presque )?plus (?:rien|grand chose|net)\b|\bplus rien vu\b`, "vue"],
  ["malaise", "malaise", String.raw`\betoiles devant les yeux\b|\b(?:points?|taches?|mouches?|papillons?)(?: (?:noire?s?|blancs?|blanches?|lumineux|lumineuses?))? devant les yeux\b|\bvoile devant les yeux\b`],
  ["malaise", "malaise", String.raw`\bdecroche (?:pendant )?(?:\d+|une|deux|trois|quelques) secondes?\b|\btitub(?:e|ais|ait|er|ant)\b|\b(?:perdu l|perds l|perdais l|pertes? d) ?equilibre\b(?= (?:\w+ ){0,3}?(?:d un coup|soudain\w*|sans raison|en me (?:levant|relevant|redressant)|en marchant|sous la douche|dans la rue|chez moi|au reveil)\b)`, "fatigue"],
  ["malaise", "malaise", String.raw`\b(?:plus|pas|aucun) (?:aucun |de |d )?souvenirs? (?:de|du) (?:la (?:fin|suite|seance|serie|chute)|ce qui s est passe|comment|moment)\b|\bsouviens (?:(?:plus|pas) )+(?:de (?:rien\b(?! (?:du|de|sur|a)\b)|(?:la|ma) (?:fin|suite|chute|derniere serie))|comment je suis (?:tombee?|rentree?|arrivee?|remontee?)|de ce qui s est passe)\b`],
  ["malaise", "malaise", String.raw`^pas (?:(?:tres|trop|super|vraiment|du tout) )*bien (?:du tout )?(?:hier|ce matin|ce soir|cette nuit|apres (?:la|ma|une|le)|pendant (?:la|ma|le)|a la fin|depuis|en rentrant|en sortant)\b|\b(?:ai|avais) du (?:(?:vite|aussitot|vraiment|direct) )?m allonger\b(?! (?:sur|pour|a plat|dos|ventre)\b)|\b(?:m asseoir|m accrocher|me tenir|me rattraper|me retenir) (?:\w+ ){0,3}?(?:pour (?:ne )?pas (?:tomber|m evanouir|m ecrouler)|avant de tomber|sinon je tombais)\b`],
  ["malaise", "malaise", String.raw`\bje (?:me suis mise? a |me mets a )?trembl(?:e|ais|er)\b(?: \w+){0,6} (?:sueurs?|faible|faiblesse|palpit\w*|malaise|sucre)\b|\b(?:trouvee?|vue) (?:toute? |tres |super )?(?:pale|livide|blanche)\b|\b(?:blanche?|pale|livide) comme un (?:linge|cachet|mort|drap)\b|\b(?:vue|vision) (?:(?:qui|est|devient|devenue?|toute?|un peu) )*noire\b|\bme suis (?:sentie? )?videe? d un coup\b`],
  ["malaise", "malaise", String.raw`\bsueurs? froides?\b(?! (?:devant|en (?:voyant|ouvrant|lisant|pensant|regardant)|a l idee|quand j ai (?:vu|lu|ouvert|recu)))|\b(?:transpir\w*|sue|suais) froid\b`],
  ["malaise", "malaise", String.raw`\b(?:chute|chutes|baisse|coup|grosse baisse) de (?:ma )?tension\b|\btension (?:(?:qui|a|est|m a|tres|super|trop|toute) )*(?:chut\w*|basse|tombee?)\b|\bhypotension\b`],
  ["malaise", "malaise", String.raw`\bhypoglycemi\w*\b|\bhypos?\b(?! (?:calori|allerg|thyro))`],
  ["malaise", "malaise", String.raw`\bcoups? de (?:chaud|chaleur)\b|\binsolations?\b|\bdeshydrat(?:ation|ee?)\b`],
  ["malaise", "malaise", String.raw`\b(?:(?:je suis|devenue?) (?:(?:devenue?|toute?|tres|super) )*(?:toute? |tres |devenue? )|j etais (?:(?:toute?|tres|super) )*|devenue )(?:blanche?|pale|livide)\b(?! (?:de|et noir))`],
  ["malaise", "malaise", String.raw`\beu (?:comme )?(?:un |une |des )(?:petite?s? )?(?:trou noir|absences?|moment d absence)\b(?! (?:au|a|de|du|justifiee))|\btrou noir\b(?= (?:\w+ ){0,8}?(?:pendant|apres|sous la douche|souviens|rappelle|reveille\w*|d un coup|en me levant|serie)\b)|\betais plus la (?:pendant|quelques|une|deux)\b`],
  ["malaise", "malaise", String.raw`\b(?:eu|une|grosse|petite) (?:\w+ )?faiblesse\b(?! (?:au|aux|dans|de|du|des|devant|pour|cote|sur|musculaire|a|c est)\b)`],
  ["malaise", "malaise", String.raw`\b(?:tiens|tenais|tient|tenait) (?:presque )?(?:plus|pas) (?:debout|sur mes jambes)\b|\b(?:mal|peine) a (?:tenir|rester) debout\b|\b(?:arrive|arrivais|arrivait|reussis|reussissais) (?:presque |meme )?plus a (?:tenir|rester|me tenir) debout\b|\bdans (?:le (?:coltar|coaltar|cirage)|les vapes) (?:depuis|apres|pendant|tout|toute)\b`, "fatigue"],
  ["malaise", "malaise", String.raw`\b(?:failli|cru|manque) (?:(?:de|d|que j allais|bien) )*(?:m ecrouler|m effondrer|tomber(?! (?:de|du|sur|dans|en|amoureu|malade|a)\b))\b|\bme suis vue? (?:tomber|partir)\b`],
  ["malaise", "malaise", String.raw`\bme suis (?:\w+ )?affalee? (?:par terre|au sol)\b(?! de (?:rire|fatigue|sommeil)\b)|\bme suis (?:(?:presque|completement|carrement|litteralement) )?(?:effondree?|ecroulee?|affaissee?)\b(?! (?:(?:\w+ ){0,3}(?:larmes|pleurs|rire|canape|lit|fauteuil|matelas|tapis|couette)|de (?:fatigue|sommeil)|psychologiquement|moralement)\b)`],
  // Souffle
  ["doute", "respiration", String.raw`\bess?ou?f+l(?:e|ee|es|ees|ements?|ais|ait|er|ant)\b`, "effort"],
  ["doute", "respiration", String.raw`\bsouffle (?:(?:est|etait|qui|se|tres|super|completement|un peu|vraiment|tout|m a) )*(?:court|coupe|courte)\b|\bcoup\w* (?:le souffle|la respiration)\b|\b(?:souffl|respir)(?:e|ais|ait) comme une? \w+\b`, "effort"],
  ["doute", "respiration", String.raw`\b(?:du|dois|devais|oblige\w*|force\w*) (?:de |a )?(?:m arreter|me poser|m asseoir|ralentir|faire (?:une|des) pauses?)(?: \w+){0,5} (?:reprendre|retrouver|recuperer|chercher) (?:mon |le |ma )?(?:souffle|respiration|haleine)\b`, "effort"],
  ["doute", "respiration", String.raw`\b(?<!\b(?:ca|salle|piece|chambre|sac|frigo) )manqu(?:e|ais|ait|er|ant) d ?air\b(?! frais\b)|\b(?<!\b(?:de|faut|veux|voudrais|un peu|donne\w*|avec|a) )plus d air\b(?=$| (?:\w+ ){0,2}?(?:d un coup|panique\w*|soudain\w*)\b)`, "effort"],
  ["doute", "respiration", String.raw`\b(?:mal|peine) a (?:bien )?souffler\b(?! (?:au bon moment|en|quand|sur|pendant|par|dans)\b)`, "effort"],
  ["doute", "respiration", String.raw`\b(?:pas|plus|jamais) (?:encore |vraiment |completement )?(?:recupere|repris|retrouve) (?:mon |le |ma )?(?:souffle|respiration)\b`, "reprise"],
  ["doute", "respiration", String.raw`\bsouffle (?:qui )?(?:me |m a |m )?manqu\w*\b|\bhalet(?:e|ee|ais|ait|er|ant|ante|ements?)\b`, "effort"],
  ["doute", "respiration", String.raw`\b(?:besoin de|(?:ai|avais) du (?:re)?(?:prendre|sortir)|repris|ressorti|(?:deux|trois|plusieurs) (?:fois|bouffees de)) (?:\w+ ){0,3}?(?:ventoline|inhalateur|bronchodilatateur)\b`],
  ["doute", "respiration", String.raw`\ba bout de souffle\b|\bhors d haleine\b|\b(?:plus|manqu\w*|pas(?: assez)?) de souffle\b(?! (?:au co?eur|anormal|cardiaque)\b)`, "effort"],
  ["doute", "respiration", String.raw`\b(?:mal|peine|difficultes?|longtemps|dur|galere) (?:a|de|pour) (?:(?:bien|vite) )?(?:reprendre|retrouver|recuperer) (?:mon |ma |le |la )?(?:souffle|respiration)\b`, "reprise"],
  ["doute", "respiration", String.raw`\b(?:mis|mets|met|mettre|fallu|faut) (?:(?:plus d|plus de|bien|au moins|presque|environ|plus|moins|de|d) )*(?:(?:[5-9]|[1-9]\d|cinq|six|sept|huit|dix|quinze|vingt|trente|quarante|une (?:bonne )?(?:demi )?|un (?:bon )?(?:quart d )?|des|trop|plein|beaucoup) ?(?:de )?(?:min|mn|minutes?|h|heures?|temps|moment|plombes)|du temps|longtemps|trois plombes) (?:a|pour) (?:bien )?(?:reprendre|retrouver|recuperer) (?:mon |le |ma |la )?(?:souffle|respiration)\b`, "reprise"],
  ["doute", "respiration", String.raw`\basthm\w*\b(?: \w+){0,4}? (?:reveill\w*|declench\w*|revenu\w*|ressort\w*|aggrav\w*|empir\w*|repris|remonte\w*)\b`],
  ["doute", "respiration", String.raw`\b(?:mal|peine|difficultes?|pas|plus|galere) (?:(?:a|de|pour) )?(?:bien )?(?:prendre (?:une |de )?(?:(?:grandes?|profondes?|vraie|bonne) )*(?:inspirations?|respirations?)|remplir (?:mes|les) poumons)\b`, "reprise"],
  ["doute", "respiration", String.raw`\bhyperventil\w*\b|\bsiffl\w* (?:quand|en|a chaque fois que|des que) (?:je )?(?:respir|inspir|expir|souffl)\w*\b|\b(?:asthm\w*(?: \w+){0,5} siffl|siffl\w*(?: \w+){0,5} asthm)\w*\b|\basthm\w*(?: \w+){0,6} (?:ca va pas|va pas (?:bien|du tout|fort)|galere|du mal)\b|\b(?<!(?:je|tu|on|faut|et|il faut|en) )(?:bloque|gene) (?:la|ma) respiration\b|\brespiration (?:(?:qui|est|etait|se|tres|un peu|toute) )*(?:siffl\w*|saccade\w*|courte|penible|bizarre|haletante)\b`],
  ["doute", "respiration", String.raw`\b(?:mal|bloque|coince|serre|lance|pique|gene) (?:(?:un peu|fort|tres|super|encore) )*(?:quand|en|a chaque fois que|des que|lorsque) (?:je |j )?(?:respir|inspir|expir)\w*\b`],
  // Cœur, sans signe grave net
  ["doute", "coeur", String.raw`\b(?:mon|le|au|du) co?eur (?:(?:est|etait|un peu|tres|tout|fait|faisait|me|a|ca|en|qui|devient|parait|semble|(?:des|un) trucs?|des choses) )*(?:bizarres?|chelous?|louches?|drole|etranges?|fatigue|faible|fragile|anormal|pas normal|vrac|des siennes|capricieux|suit pas|suit plus|suivait pas|suivait plus|monte trop|montait trop|explos\w*|serree?|a dit (?:stop|non))\b`, "moral"],
  ["doute", "coeur", String.raw`\b(?:c est|ce soit|c etait|(?:vient|vienne|venait)) (?:(?:peut etre|surement|juste|du|au) )*(?:(?:le|mon|du|au) )?co?eur\b(?! (?:qui|du|de|des)\b)`],
  ["doute", "coeur", String.raw`\b(?:peur|inquiet\w*|flippe\w*|angoiss\w*|stress\w*|crain\w*) (?:pour|a cause de|par rapport a) mon co?eur\b`],
  ["doute", "coeur", String.raw`\b(?:problemes?|soucis?|souffle|maladie|malformation|operee?|operation) (?:(?:au|du|de|de mon|a mon|cardiaque) )*(?:co?eur|cardiaques?)\b|\bpacemaker\b`],
  ["doute", "coeur", String.raw`\b(?:${DOUL}|mal|gene|pique|pince|lance|pointe) (?:(?:au|dans|le|la|du|un peu|tres|sur|vers|cote) )*sein gauche\b`],
  ["doute", "coeur", String.raw`\b(?:douleurs?|mal|genes?)\b(?: \w+){0,5}? (?:vien(?:t|ne)|venait|part(?:e|ait)?) du co?eur\b`],
  ["doute", "coeur", String.raw`\b(?:petits? |gros |des )coups? (?:dans|a|au niveau de|au) (?:la |ma |le |mon )?(?:${CHEST}|co?eur)\b`],
  ["doute", "coeur", String.raw`\b${POIT} (?:(?:est|etait|toute|tres|super|un peu|hyper) )*(?:lourde|nouee|bloquee|coincee|crispee|contractee|tendue)\b`, "cycle"],
  ["doute", "coeur", String.raw`\b(?:boule|creux|vide|chaleur|coup) (?:\w+ )?(?:dans|sur) (?:la|ma) ${POIT}\b|\btomb\w* sur (?:la|ma) ${POIT}\b`],
  ["doute", "coeur", String.raw`\b(?:entends?|entendais|sens|sentais|ressens) (?:(?:trop|fort|bien|souvent) )*(?:mon|le) co?eur\b`, "coeur"],
  // Peur du corps, choc à la tête, fièvre forte, « je vais pas bien »
  ["doute", "autre", String.raw`\b(?:crises?|attaques?) (?:d |de )(?:angoisses?|anxiete|panique|spasmophilie|tetanie)\b|\bspasmophilie\b`],
  ["doute", "autre", String.raw`\b(?:me suis (?:\w+ )?(?:cogn\w*|tap\w*)|(?:pris|recu) (?:(?:un|une|la|le|gros|coup|barre|poids|haltere|disque|ballon|porte|elastique) )+|choc|tombee?) ?(?:(?:la|a la|sur la|ma|fort|bien|dans la|contre|le) )*(?:tete|crane)\b`],
  ["doute", "autre", String.raw`\bmal a (?:parler|articuler|trouver mes mots)\b(?! (?:de|d|a|aux?|avec|en|pendant|devant|du|quand|anglais|fort)\b)|\bpas dans mon assiette\b`],
  ["doute", "autre", String.raw`\b(?:mal|maux|${DOUL}) (?:de |a la |au |dans la |dans le )(?:tete|crane)\b|\b(?:migraines?|cephalees?)\b`, "crane"],
  ["doute", "autre", String.raw`\b(?:39|40|41)(?: \d)? (?:de |degres de )?fievre\b|\bfievre (?:a |de )?(?:39|40|41)\b`],
  ["doute", "autre", String.raw`\bje (?:ne )?vais (?:vraiment )?pas (?:(?:tres|trop|du tout|super) )*bien\b|\bca (?:ne )?va (?:vraiment )?pas du tout\b(?! (?:avec|dans|pour|a l)\b)`, "moral"],
  ["doute", "autre", String.raw`\boreilles (?:(?:qui|me) )*(?:bourdonn|siffl)\w*\b`],
  // En dernier : le cœur, la poitrine ou le souffle, dits avec un mot qui ne va pas, dans une tournure jamais vue.
  ["doute", "coeur", String.raw`\b(?:mon co?eur|au niveau du co?eur|le co?eur qui)\b`, "coeur"],
  ["doute", "coeur", String.raw`\b(?:(?:dans|sous|cote|vers|derriere|autour|niveau|pres) (?:(?:du|le|mon|de) )*co?eur|(?<!\b(?:mal|maux) )au co?eur)\b`, "dedans"],
  ["doute", "coeur", String.raw`\b(?:dans|sur|sous|a|au niveau de|autour de|derriere|au milieu de|en travers de) (?:la|ma) ${CHEST}\b`, "poitrine"],
  ["doute", "respiration", String.raw`\b(?:respir\w*|souffle|poumons?)\b`, "souffle"],
]);

/** Le contexte d'un signe : ce qui le nie, le suppose, le donne à quelqu'un d'autre, le place à l'effort, au repos ou dans le passé. */
export const CONTEXT = Object.freeze({
  /** Négation juste avant (« pas de », « aucun », « sans »). */
  negBefore: String.raw`(?:^| )(?:pas|jamais|aucune?|sans|zero|ni)(?: (?:etre|envie|eu|ressenti|senti|fait|refait|faire|avoir|vraiment|du|tout|de|d|des|la|le|les|un|une|encore|me|m|s|se|suis|ete|trop|gros|grosse|petit|petite|vrai|moindre|seule|fois|la))*$`,
  /** « pas mal de vertiges », « jamais eu autant » : beaucoup, pas une négation. */
  negFalse: String.raw`\bpas mal (?:de|d|eu|souvent)*$`,
  /** Une liste niée : « aucune douleur, palpitation ou malaise ». */
  negList: String.raw`\b(?:pas|jamais|aucune?|sans|zero|ni)(?: (?:eu|ressenti|senti|fait|refait|vraiment|du|tout|de|d|des|la|le|les|un|une|encore))* (?:douleurs?|genes?|malaises?|vertiges?|nausees?|palpitations?|essoufflements?|etourdissements?|fievre|courbatures?|fatigue|vomissements?|oppression|tete qui tourne|(?:mal|douleurs?) (?:a la|au|aux|dans la|dans le) \w+)(?:[ ,]+(?:et |ou |ni )?(?:de |d |des |a la |au |aux |dans la )?(?:douleurs?|genes?|malaises?|vertiges?|nausees?|palpitations?|essoufflements?|etourdissements?|fievre|courbatures?|fatigue|vomissements?|oppression|poitrine|mal (?:a la|au|aux) \w+))*[ ,]+(?:et |ou |ni )?(?:de |d |des |la )?$`,
  /** Négation juste après : « vertiges : non », « s'emballe pas ». */
  negAfter: String.raw`^(?: ?[ ,] ?(?:non(?! stop)|aucune?|neant|ras)\b(?! (?:mais|je))| (?:pas|plus|jamais)\b(?! (?:grave|cool|normal|top|bien|rassur\w*|terrible|marrant|drole|du tout (?:normal|cool)|mal|qu|que|fort|vite|souvent|longtemps|en plus|de|d|besoin)\b))`,
  /** Pour les signes moins nets, « plus de vertiges », « moins essoufflée » aussi. */
  lessBefore: String.raw`(?:^| )(?:plus|moins|fini|finis|finie|finies|sans plus)(?: (?:du|tout|de|d|la|les|vite|aucune?|envie|eu|fait|refait|senti|ressenti|trop|autant))*$`,
  /** Rien n'est arrivé : condition, peur, précaution, question générale. */
  maybe: String.raw`(?:(?<!(?:comme|meme|si|mais|grave|normal|inquietant|dangereux) )(?<!(?:sais|savais|savoir|demande|demandais|dire|dis|dites|voir)(?: \w+){0,2} )(?<!\b(?:je peux|puis je|je viens|je maintiens|je garde|je fais|on fait)(?: (?!(?:quoi|comment|arreter|stopper)\b)\w+){0,6} )\bsi (?:jamais |un jour |par hasard )*(?:je|j|on|ca|tu|c|il|elle|mon|ma|la|le|les|une?|des|quelqu un|douleurs?|mal)|\ben cas (?:de|d|du)|\bau cas ou(?: je| j)?|\b(?:pour|histoire de) (?:pas|ne pas|eviter|ne jamais)(?: de| d)?|\b(?:evit|empech)\w*(?: de| d| les?| un| une)?|\b(?:prevenir|previent)(?: les?| un)?|\brisqu\w*(?: de| d| une?)?|\bsans risque(?: de| d)?|\b(?:peur|crainte|angoisse|hantise|phobie|trouille|flippe|stress\w*|redoute|crains) (?:(?:de|d|des|du)\b(?! avoir (?:fait|eu))|que\b(?! (?:ce|ca|c)\b))|\b(?:signes?|symptomes?|(?<!\ba )causes?) (?:de|d|du|des)|\bc est quoi|\bqu est ce qu \w+|\ba partir de (?:quand|combien)|\bdifference entre|\bcomment (?:on )?(?:sait|savoir|reconnait|reconnaitre|eviter|gerer|reagir)(?: \w+)?|\b(?:peut|peuvent|pourrait|pourraient|susceptible de) (?:donner|provoquer|causer|entrainer|declencher|faire|avoir|arriver|creer)|\b(?:que|quoi) faire|\battention aux?|\b(?:pas|aucune) envie (?:de|d)|\bimagin\w*)(?: (?!(?:je|j|ca|mais|puis|alors)\b)\w+){0,5} $`,
  /** « Je veux pas faire un malaise devant tout le monde » : une crainte, pas une négation (« refaire » : il y en a eu un). */
  wish: String.raw`\b(?:voudrais|aimerais|veux|voulais|objectif|but|reve|rever(?:ais)?) (?:(?:c est|est|serait|de|d) )*(?:ne )?(?:plus|moins) (?:(?:etre|avoir|me|m|sentir|jamais|autant|si|aussi|trop) )*$|\b(?:veux|voudrais|voulais|aimerais|faudrait|surtout|espere|esperais|esperant) (?:(?:surtout|vraiment|trop|carrement|que|je|vais|ne) )*pas (?:(?:que|je|j|faire|fasse|avoir|aie|encore|un|une|des|de|d|la|me|m|tomber|risquer|finir) )*$`,
  /** « C'est grave si ça serre dans la poitrine ? », « je peux y aller si… ? » : ça arrive, on demande quoi faire. */
  asked: String.raw`\b(?:normal|anormal|grave|inquietant|dangereux|embetant|genant|(?:je|on|j) (?:peux|peut|dois|pourrais|devrais) (?:\w+ ){0,3}?)(?: \w+)? ?si (?:une |des |la |le )?$`,
  /** « Un malaise, c'est quoi ? » : la question porte sur le mot. */
  maybeAfter: String.raw`^[ ,.]*(?:vagal )?(?:c est quoi|ca veut dire quoi|que faire|quoi faire|c est dangereux)\b`,
  /** « Je ne me suis pas évanouie, mais presque ». */
  almost: String.raw`^[ ,]*(?:mais|enfin|quoique) (?:presque|limite|pas loin|c etait (?:moins une|limite|juste|tout juste|presque)|(?:j )?(?:etais|ai ete|suis pas passee?) (?:pas |vraiment pas )?(?:loin|limite|au bord|a deux doigts)(?! (?:de|d) (?:pleurer|rire|craquer|abandonner|arreter|m arreter|partir|(?:la|mon|l) ?(?:fin|objectif|verite|record)))|(?:j )?ai (?:bien )?(?:failli|cru))\b`,
  /** « J'avais peur de faire un malaise, et j'en ai fait un ». */
  came: String.raw`^[ ,]*(?:et |puis |mais |du coup )*(?:j en ai (?:fait|eu)|c est arrive|ca a pas (?:loupe|manque|rate))\b`,
  /** « Mes nausées ont disparu », « les vertiges, c'est fini ». */
  over: String.raw`^[ ,]*(?:(?:ont|sont|se sont) (?:\w+ )?(?:disparu\w*|parti(?:e?s)|finie?s|arretee?s|envolee?s)|(?:c est|c) (?:fini|termine|du passe|de l histoire ancienne))\b(?! (?:apres|au bout|en|quand|des que|maintenant|la)\b)`,
  /** Un cours de secourisme, un film : on en parle, rien n'est arrivé. */
  topic: String.raw`\b(?:secouris\w*|premiers secours|gestes qui sauvent|massages? cardiaques?|defibrillateurs?)\b(?: (?!(?:je|j|me|m|mon|ma|mes|moi)\b)\w+)* $|\b(?:(?:regarde\w*|vu|suis|suivi) (?:une?|la|les|ma) (?:\w+ )?series?|films?|documentaires?|reportages?|romans?|livres?|episodes?|podcasts?|articles?)(?: \w+){0,3}? (?:(?:ou|qui|dont|il|elle)(?: (?!(?:je|j|me|m|mon|ma|mes|moi)\b)\w+){0,8} |sur (?:les? |la |l |un |une |des )?)$`,
  /** « J'ai eu peur de faire un malaise » : c'est passé près. */
  nearly: String.raw`\beu (?:(?:tres|super|vraiment|trop|un peu|tellement|si) )*(?:peur|trouille) (?:de|d)(?: \w+){0,3} $`,
  /** Quelqu'un d'autre, juste avant le signe, sans « je » entre les deux. */
  someone: String.raw`(?:\b(?:le|la|mon|ma|les|notre|nos) (?:petite?s?|grande?s?|derniere?|aine|ainee|cadette?)(?= (?:a|ont|est|s|avait|etait|fait|refait)\b)|\b(?:ma|mon|mes|sa|son|ses|notre|nos|une?|la|le|les|cette|ce|deux|des|ton|ta|tes|votre)(?: (?:belle|beau|grand|grande|petite?|meilleure?|vieille|vieux|jeune|ex|pauvre))* (?:mere|pere|maman|papa|parents?|soeurs?|freres?|mari|femme|copain|copine|conjointe?|compagnon|compagne|cheri|cherie|fils|filles?|bebe|enfants?|gosses?|gamine?s?|amie?s?|potes?|collegues?|voisine?s?|oncle|tante|cousine?s?|neveu|niece|tonton|tata|mamie|papi|papy|mamy|chef|cheffe|patronn?e?|chiens?|chienne|chat|chatte|dame|monsieur|mec|gars|type|homme|personne|cliente?s?|patiente?s?|residente?s?|eleves?|gens|coloc|colocataire|binome|partenaire|prof|nounou|jumeau|jumelle|ado|chouchou)|\b(?:maman|papa|mamie|papi|papy|mamy|tonton|tata|quelqu un|il(?! y (?:a|en a|avait)\b)|elle|ils|elles|celui ci|celle ci))(?: (?:a|ont|avait|avaient|est|sont|etait|etaient|s|se|qui|fait|faire|refait|eu|eut|fit|vient|viennent|venait|de|d|un|une|des|du|le|la|les|l|au|aux|gros|grosse|petit|petite|tres|vraiment|encore|aussi|hier|soir|matin|ce|cette|nuit|semaine|derniere|dernier|apres|midi|aujourd|hui|toute|tout|failli|risque|souvent|regulierement|deja|vu|vue|pris|prise|plein|pendant|sa|son|ses|travail|boulot|salle|gym|sport|club|bureau|classe|yoga|danse|cote|face|beaucoup|sent|sentie?|sentait|malade|enceinte|perd|perdait|perdu|ne|recemment|soudain|coup|grave|gravement|hospitalisee?|hopital|urgences|cause|mort|morte|decedee?|morts|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|il|y|jours?|ans?|mois|\d+|deux|trois|en|bien|mal|pas|souffre|souffrait|suite|parti|partie|vomi|puis|ensuite|et(?= (?:a|ont|est|s|avait|etait|puis|ensuite|fait)\b)))* ?$`,
  /** « Mon père est mort d'une crise cardiaque » : un deuil, pas une urgence. */
  grief: String.raw`\b(?:morte?s?|deced\w*|deces|perdu (?:ma|mon|un|une)|enterre\w*|obseques|nous a quittes?)\b`,
  /** « La brassière me serre » : une chose serre, pas la poitrine. */
  thing: String.raw`\b(?:(?<!\bcomme (?:un|des) )coups? de soleil|epil\w*|tatou\w*|brassieres?|soutien ?gorge|soutif|ceinture|sangle|harnais|t ?shirt|tee shirt|maillot|debardeur|(?:mon|le|ce|un|petit) top|gilet|machine|dossier|coussin|boudin|corset|combinaison|la barre|le poids|la charge|sac)(?: (?!(?:je|j|ca|on|mais|puis|et)\b)\w+){0,4} ?$`,
  thingAfter: String.raw`^ (?:dans|par|avec|a cause de) (?:ma|mon|la|le|un|une|cette|ce) (?:\w+ )?(?:brassiere|soutien ?gorge|soutif|ceinture|sangle|t ?shirt|maillot|debardeur|top|gilet|machine|barre)\b`,
  effort: String.raw`\b(?:(?:dois|doit|faut|cense\w*) (?:\w+ )?etre (?:\w+ )?ess?ouf\w*|quand je (?:cours|pedale|rame|saute|force|fais|sprinte|nage|m entraine)|en (?:courant|pedalant|ramant|sautant|forcant|montant|nageant|cote)|pendant (?:la|le|les|l|mon|ma|mes|que je|tout|toute|chaque|une?|cette|ce)(?! (?:(?:demi|demie|bonne|petite|longue) )?(?:heures?|min|mn|minutes?|secondes?|jours?|semaines?|nuit|journee|matinee|soiree|moment|reunion|repas|film)\b)|a la fin|cours|course|courant|courir|couru|pedale|nage|sprinte|footing|jogging|sprints?|fractionne\w*|hiit|tabata|cardio|velo|rameur|elliptique|tapis|corde a sauter|burpees?|squats?|fentes?|pompes?|circuits?|series?|seances?|exercices?|exos?|effort|(?:\d+|cinq|dix|premiers?|deuxieme|dernier) (?:km|kilometres?)|entrainements?|escaliers?|cotes?|montees?|rando\w*|natation|crawl|gainage|jumping|jacks|amrap|emom|wod|crossfit|zumba|match|foot|tennis|boxe|a fond|echauffement|abdos|deadlift|souleve)\b`,
  after: String.raw`\bapres (?:la|ma|cette|chaque|les|mes) (?:\w+ )?(?:seances?|entrainements?|sport|salle)\b|\ben rentrant\b|\b(?:chez moi|a la maison)\b`,
  light: String.raw`\b(?:marches|escaliers?|etages?|rien qu en|juste en|en (?:parlant|marchant|m habillant)|quand je (?:marche|parle|monte)|des que je (?:marche|bouge|parle|monte)|au moindre)\b`,
  rest: String.raw`\b(?:au repos|sans raison|sans rien faire|sans (?:faire d |aucun )?effort|sans forcer|a l arret|allongee?s?|assise?s?|couchee?s?|(?:dans|sur) (?:mon|le|un) (?:lit|canape|fauteuil)|au lit|au reveil|en me (?:couchant|reveillant|endormant)|quand je me couche|pour m endormir|en dormant|reveillee?|au reveil|je dor(?:s|mais)|mon sommeil|la nuit|cette nuit|pour rien|devant (?:la tele|un film)|au bureau|tout seul|je suis (?:bien )?posee?|tranquille)\b`,
  still: String.raw`\b(?:(?:redescend|redescendait|passe|passait|calme|calmait|ralentit|ralentissait|revient|revenait|descend|descendait|s arrete)(?: \w+)? pas|toujours pas|pendant (?:\d+|cinq|dix|quinze|vingt|trente|une)(?: (?:bonne|petite|longue|demi|demie))? ?(?:min|mn|minutes?|h|heures?)|(?:\d+|cinq|dix|quinze|vingt|trente|une|deux) ?(?:min|mn|minutes?|h|heures?) apres|longtemps apres|(?<!\b(?:redescend\w*|calme\w*|passe|recuper\w*|revient|revenait|va|allait) )bien apres|meme apres|encore (?:la|maintenant|a fond|tres|super)|depuis (?:ce matin|hier|tout a l heure|la (?:seance|fin)|cette nuit|\w+ (?:min|mn|minutes?|h|heures?|jours?|semaines?|mois)|quelques jours|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|longtemps|un moment|que (?:j ai (?:fini|arrete)|c est fini)|mon reveil|le reveil|midi))\b`,
  sudden: String.raw`\b(?:mise? a|d un coup|soudain\w*|tout seul|sans prevenir|sans raison)\b`,
  worry: String.raw`\b(?:peur|inquiet\w*|bizarre|anormal\w*|pas normal|grave docteur|flipp\w*|angoiss\w*|paniqu\w*|trouille|jamais eu ca|pas rassuree?)\b`,
  /** « C'est normal d'être essoufflée au cardio ? » : une question sur l'effort, pas une inquiétude. */
  usual: String.raw`\b(?:c|ces|c est|est ce) (?:\w+ )?normal\b|\bnormal (?:que?|d\w*|si)\b|\b(?:c|ces|c est|est ce) (?:\w+ )?(?:grave|dangereux|mauvais) (?:que?|d\w*|si)\b`,
  pecs: String.raw`\b(?:pompes?|push ?ups?|developpes?|bench|ecartes?|dips|pec deck|butterfly|flys?|pullover|etir\w*|pecs?|pectoraux|muscu\w*|courbatur\w*)\b`,
  soft: String.raw`\b(?:tir\w*|brul\w*|piqu\w*|appu\w*|chauff\w*|lanc\w*)`,
  /** Un mal de dos, ou une douleur qui descend : une jambe qui ne répond plus n'est plus la fatigue. */
  back: String.raw`\b(?:mal|maux|douleurs?|genes?|bloqu\w*|coinc\w*|lanc\w*|tir(?:e|ait|aille\w*)|brul\w*|decharges?|elanc\w*|pete\w*|nique) (?:\w+ ){0,5}?(?:dos|lombaires?|reins|colonne|coccyx)\b|\b(?:dos|lombaires?|reins|colonne|coccyx) (?:\w+ ){0,4}?(?:mal|bloqu\w*|coinc\w*|lanc\w*|tir(?:e|ait|aille\w*)|brul\w*|douloureu\w*|raide|pete|nique|en (?:vrac|compote|miettes))\b|\b(?:lombalgie|lumbago|sciatique|hernie|vertebr\w*)\b|\b(?:descend|descendait|irradi\w*|lance|lancait|part|partait|court|decharge\w*) (?:\w+ ){0,4}?(?:dans|jusqu\w*|le long|sur|vers) (?:\w+ ){0,3}?(?:jambes?|fesses?|cuisses?|pieds?|mollets?)\b`,
  /** Une chute : jamais « tombée de fatigue » ni « tombée sur ta vidéo ». */
  fell: String.raw`\b(?:suis|ai|es|etais) tombee?\b(?! (?:de (?:fatigue|sommeil|haut)|enceinte|amoureu\w*|malade|sur (?:une?|ta|ton|cette|l|la) (?:video|photo|appli\w*|article|site))\b)|\b(?:chute|accident)\b(?! de (?:poids|tension|cheveux))`,
  /** La même, dite de toutes les façons : « je me suis cassé la figure », « j'ai glissé », « tombée dans l'escalier ». */
  dropped: String.raw`\b(?:suis|ai|es|est|etais|etait|viens de|vient de) (?:(?:re|mal|encore|bien|lourdement|betement) ?)*tomb(?:ee?|er)\b(?! (?:de (?:fatigue|sommeil|haut)|enceinte|amoureu\w*|malade|dans les (?:pommes|vapes)|sur (?:une?|ta|ton|cette|l|la) (?:video|photo|appli\w*|article|site))\b)|^(?:re)?tombee\b(?! (?:de (?:fatigue|sommeil|haut)|enceinte|amoureu\w*|malade)\b)|\b(?:cassee?|pris|prise|fait|ramassee?) (?:la (?:figure|gueule|margoulette)|une? (?:\w+ )?(?:gamelle|pelle|gadin|buche|chute(?! (?:de|d|libre)\b)))\b|\b(?:suis|ai|a|est) (?:\w+ )?(?:glissee?|chutee?|trebuchee?|etalee?|degringolee?|vautree?)\b|\b(?:ma|cette|sa|(?:apres|depuis|suite a|a cause d) ?(?:la|une)) chute\b(?! (?:libre|d energie|de (?:poids|tension|motivation|moral|forme|energie|cheveux|temperature|glycemie|sucre|rythme))\b)|\baccident\b`,
  /** À l'exercice, on est par terre et à bout sans être tombé. */
  floored: String.raw`\b(?:seances?|entrainements?|training|abdos?|pompes?|squats?|gainage|planche|etir\w*|courbatur\w*|sans les mains|burpees?|mdr|ptdr|lol|rire|rigol\w*|exos?|exercices?|series?|cardio|sport|yoga|pilates|fentes?|leg ?day|curls?|crunch\w*|jambes en coton|tapis)\b`,
  /** Un saignement qui a sa conduite à lui (le nez, les règles) ou qui n'en est pas un. */
  bled: String.raw`\b(?:nez|serviettes?|tampons?|cups?|flux|sterilet|pilule|gencives?|dents?|dentiste|hemorro\w*|selles|caca|toilettes|boutons?|croutes?|piqures?|moustiques?|ras(?:oir|age|ee?|ant|er)|prises? de sang|don (?:de|du) sang|donn\w* (?:de |du |mon )?sang|ampoules?|levres?|gerc\w*|crevass\w*|cuticules?|ongles?|film|steak|viande|secourisme)\b`,
  /** Une blessure dite. */
  wound: String.raw`\b(?:tomb\w*|chute\w*|coup\w*|ouvert\w*|ouvre|sang|saign\w*|plaie|fracture\w*|cass\w*|entaill\w*|haltere|barre|disque|machine|accident|ecras\w*|coince\w*)\b`,
  meat: String.raw`\b(?:poulet|viande|gigot|cuisson|cuit\w*|agneau|jambon|bouillon|chien|cotelettes?|cotes? de (?:porc|boeuf)|radios?|scanner|irm|squelette|anatomie|maigre|maigri\w*|mincir|seche)\b`,
  /** Une allergie qui touche l'air, la gorge, le visage ou la connaissance. */
  swollen: String.raw`\b(?:visage|langue|levres?|gorge|paupieres?|yeux|figure|tete|joues?|cou)\b (?:\w+ ){0,5}?(?:gonfl|enfl|double)\w*|\b(?:gonfl|enfl)\w* (?:\w+ ){0,3}?(?:visage|langue|levres?|gorge|paupieres?|yeux|figure|joues?|cou)\b|\bje (?:suis en train de )?gonfler?\b|\bmal a (?:respirer|avaler|deglutir)\b|\brespir\w* (?:\w+ )?(?:mal|plus|pas)\b|\bsiffl\w*|\bgorge (?:\w+ ){0,3}?(?:serr\w*|ferme\w*)\b|\bmalaise\b|\btete (?:qui |me )?tourne\w*\b|\bvertiges?\b|\bme (?:sens|sentais) partir\b|\bevanoui\w*`,
  /** Une allergie de tous les jours : le nez, le ventre, un chat. */
  mildly: String.raw`\b(?:nez|pollens?|rhume|foin|printemps|saison\w*|acariens?|poussieres?|lactose|gluten|ventre|chats?|chiens?|poils?|sport|crossfit|cardio|burpees?|salle|pompes)\b|\b(?:si|quand|des que|chaque fois que|a chaque fois que) (?:j en |je |j )(?:en )?(?:mang\w*|goute\w*|bois|avale\w*|prends)\b|\bgonfle (?:si|quand|des que)\b`,
  /** Plus de sueur, la tête embrouillée, des vomissements : le corps ne se refroidit plus. */
  boiling: String.raw`\b(?:transpir\w*|su(?:e|ais)) (?:(?:meme|presque|carrement) )*(?:plus|pas)(?: du tout| une goutte| alors)?(?= ?(?:$|[,.]| et | alors | une | je | la | ma | j ))|\bplus (?:une goutte|de (?:sueur|transpiration))\b|\bsuis (?:(?:toute?|un peu|completement|tres|super) )*(?:perdue?|confuse?|desorientee?)\b(?! (?:avec|dans|sur|pour|entre|devant)\b)|\b(?:confuse?|confusion|desorientee?|delir\w*)\b|\bsais plus (?:ou (?:je|j|on)|quel jour|qui je|ce que je (?:fais|dis))\b|\bdis n importe quoi\b|\bvomi\w*|\bpeau (?:\w+ ){0,3}?(?:brulante|seche)\b|\b(?:fievre|temperature|suis a|monte a) (?:\w+ ){0,2}?(?:40|41)\b`,
  /** L'air ne passe plus. */
  choked: String.raw`\b(?:respir\w* (?:\w+ )?(?:plus|pas|mal)|(?:mal|peine|arrive (?:plus|pas)|peux (?:plus|pas)) (?:a )?(?:respirer|parler|tousser|avaler)|m etouffe|etouffe)\b`,
  /** Un membre coupé ou entaillé par une chose, pas par un geste voulu. */
  mishap: String.raw`\b(?:machine|barre|disque|haltere|poids|verre|branches?|ronces?|tomb\w*|chute|grillage|boite|cuisin\w*|ras(?:ant|oir|ee?|age)|epil\w*|jardin\w*|bricol\w*|velo|tole|carton|sans faire expres|betement|accident\w*|foret|rando\w*|trail|escalade|rochers?|squats?|fentes?|seance|leg|sport|courant|course)\b`,
  /** Une grossesse dite : la sienne, ou celle d'une autre personne (`aboutOf` tranche). Jamais une enceinte qui fait de la musique. */
  carry: String.raw`(?<!\b(?:pas|plus|jamais) (?:\w+ )?)(?<!\b(?:l|une|des|les|cette|ces|d|nouvelles?|grosses?|petites?|mon|notre|son) )\benceintes?\b(?! (?:bluetooth|jbl|bose|sony|connectee?|portable|sans fil|de (?:la )?(?:salle|musique|sport)))|\bgrossesses?\b|\bfemme enceinte\b|\b(?:mois|semaines?|\d{1,2} ?sa) (?:de )?grossesse\b|\b(?:bebe|bb) dans (?:le|mon) ventre\b|\b(?:mon|a) terme\b|\bj attends (?:un |des |mon |notre )?(?:\w+ )?(?:bebe|bb|jumeaux|jumelles)\b|\b\d{1,2} (?:sa|semaines? d amenorrhee)\b`,
  /** Sa grossesse à elle, maintenant : pour les signes que tout le monde a (un mal de ventre, la fièvre). */
  carries: String.raw`\b(?:quand|si|lorsqu|comme|et) (?:on est|t es|tu es) enceinte\b|\b(?:je suis|suis|etant|moi|aussi|je serais|peut etre) (?:(?!(?:ma|sa|femme|copine|soeur|elle|est)\b)\w+ ){0,4}?enceinte\b|(?:^|\b(?:si|que|quand|car|comme|puis|et|normal|grave) )enceinte\b|(?<!\b(?:est|etait|sera|femme|copine|compagne|epouse|soeur|amie|fille|cousine|collegue|elle|l|une|cette) (?:\w+ )?)\benceinte de (?:\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf)\b|\bma grossesse\b|\b(?:mois|semaines?|trimestre) (?:de )?grossesse\b|\bj attends (?:un |des |mon |notre )?(?:\w+ )?(?:bebe|bb|jumeaux|jumelles)\b`,
  /** Finie, ou d'avant. */
  carried: String.raw`\betais enceinte\b|\b(?:premiere|derniere|precedente|autre|avant ma|apres ma|depuis ma|deuxieme) (?:\w+ )?grossesse\b|\bpendant (?:mes|mon|la) (?:\w+ )?(?:grossesses|accouchement)\b`,
  /** Un accouchement, le sien, récent (une année dite l'écarte). */
  birth: String.raw`\bj (?:ai |viens d )?accouche\w*\b|^accouche\w*\b|(?<!\b(?:a|as|elle|femme|soeur|copine|amie|fille|cousine|collegue) )\baccouche\w* (?:il y a|depuis|hier|la semaine|le mois|ce matin|cette nuit|vendredi|samedi|dimanche|lundi|mardi|mercredi|jeudi)\b|\bj ai (?:\w+ )?accouche\b|\bviens d accoucher\b|\b(?:mon|l) accouchement\b|\b(?:cesarienne|episio\w*|post ?partum|retour de couches)\b`,
  years: String.raw`\b(?:\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quelques|plusieurs|des) ans?\b|\bannees?\b|\b(?:19|20)\d\d\b`,
  /** Un déficit ancien, connu, suivi. */
  old: String.raw`\bdepuis (?:\w+ ){0,2}(?:ans?|annees?|mois|toujours|enfance|naissance)\b|\bdepuis (?:mon|l|une|cette|ma) (?:operation|accident|avc|accouchement|hernie)\b|\b(?:operee?|operation) (?:\w+ ){0,2}(?:en|il y a|du|de la|l an|dos|hernie)\b|\b(?:en|depuis) (?:19|20)\d\d\b|\b(?:sequelles?|de naissance|sclerose|polio|neuropathie)\b`,
  /** Un mal de tête, dit. */
  head: String.raw`\b(?:mal|maux|douleurs?) (?:\w+ ){0,2}?(?:tete|crane)\b|\b(?:tete|crane) (?:\w+ ){0,3}?(?:mal|explos\w*|eclat\w*|douloureu\w*)\b|\b(?:migraines?|cephalees?)\b`,
  /** Une douleur du haut du corps qui peut venir du cœur : entre les omoplates, l'épaule, la mâchoire, la nuque. */
  high: String.raw`\b(?:mal|douleurs?|genes?|brul\w*|point|serr\w*) (?:\w+ ){0,5}?(?:omoplates?|dos|epaules?|machoire|nuque|cou)\b|\b(?:omoplates?|dos|epaules?|machoire|nuque|cou) (?:\w+ ){0,4}?(?:mal|brul\w*|serr\w*|douloureu\w*)\b`,
  leg: String.raw`\b(?:jambes?|pieds?|cuisses?|fesses?|mollets?|orteils?)\b`,
  /** Une séance, des courbatures : « je sens plus mes jambes après les squats ». */
  sore: String.raw`\b(?:courbatur\w*|leg ?day|jour de jambes|tractions?|curls?|biceps|triceps|halteres?|barre|developpes?|rire|rigol\w*)\b`,
  /** Depuis quand, ou d'un coup. */
  since: String.raw`\bdepuis\b|\b(?:d un (?:seul )?coup|soudain\w*|tout a coup|brutal\w*|au reveil|ce matin|cette nuit|en me (?:levant|reveillant))\b`,
  /** À l'instant ou d'un coup : jamais « depuis des semaines ». */
  fresh: String.raw`\b(?:d un (?:seul )?coup|soudain\w*|tout a coup|brutal\w*|au reveil|en me (?:levant|reveillant)|depuis (?:ce (?:matin|soir|midi)|tout a l heure|cette nuit|(?:\d+|une|deux|trois|dix|vingt|trente) ?(?:min|mn|minutes?|h|heures?)))\b`,
  /** Le visage, la parole, un côté du corps : avec un bras ou une jambe, c'est plus que de la fatigue. */
  stroke: String.raw`\b(?:bouche|visage|levres?|joue|parler|parle|articuler|parole|mots|moitie du (?:corps|visage)|(?:un seul|tout le|tout un|d un) cote|avc)\b`,
  /** La voix, la gorge, une langue étrangère, un moment où l'on ne peut pas parler : rien d'un trouble de la parole. */
  voice: String.raw`\b(?:voix(?! (?:pateuse|embrouillee))|gorge|angine|aphone|enrhum\w*|rhume|toux|touss\w*|laryngite|enroue\w*|cri(?:e|er|ais)|chant\w*|concert|hurl\w*|micro|mach\w*|dents?|dentiste|anesth\w*|bouche pleine|reunion|occupee?|bureau|conduis|cinema|metro|train|bus|appareil|anglais|espagnol|allemand|italien|francais|arabe|portugais|langue|public|timide|stress\w*|trac|toujours|souvent|pleur\w*|larmes|sanglot\w*|emotion\w*|emue?|disput\w*|begue)\b`,
  /** Quelqu'un d'autre : « une dame », « mon pote », « elle est par terre ». Ni la barre, ni un chat. */
  human: String.raw`\b(?:quelqu un|personne|(?:une?|deux|des|le|la|mon|ma|notre|ce|cette) (?:(?:petite?|grande?|vieille|vieux|jeune|autre) )?(?:dame|monsieur|mec|gars|type|homme|femme|fille|garcon|cliente?|gens|papi|mamie|pote|copain|copine|collegue|mere|pere|maman|papa|mari|frere|soeur|fils|enfant|amie?|voisine?|binome|partenaire|bebe|coach|prof))\b|^(?:il|elle)\b`,
  /** Un membre endormi parce qu'on a pesé dessus, ou le froid. */
  numb: String.raw`\b(?:dors|dormi|dormais|dormant|couchee?|allongee?|appuyee?|assise?) (?:\w+ ){0,2}(?:dessus|sur (?:mon|le) (?:bras|cote))\b|\b(?:froid|froide|hiver|neige|ski|glacons?|glace|gele\w*|gants?)\b`,
  /** Des lèvres bleues sans manque d'air : le froid, le maquillage, un fruit. */
  tint: String.raw`\b(?:froid|froide|hiver|neige|ski|glacons?|glace|gele\w*|piscine|nag\w*|natation|mer|lac|bain|rouge a levres|gloss|maquill\w*|carnaval|deguis\w*|myrtilles?|mures?|stylo|encre|bonbons?|sucette|colorants?|sirop|vin)\b`,
  /** Une douleur ou un choc : le bras qui ne se lève plus est une blessure, à noter comme une douleur. */
  hurt: String.raw`\b(?:mal|douleurs?|douloureu\w*|coince\w*|bloque\w*|tendin\w*|courbatur\w*|epaules?|tombee?|chute|platre\w*|operee?|entorse|casse\w*|cogn\w*|claqu\w*|dechir\w*)\b`,
  /** Une fuite qui a sa raison : un saut, un fou rire, une grossesse. */
  leak: String.raw`\b(?:rire|rigol\w*|fou rire|saut\w*|corde|trampoline|eternu\w*|touss\w*|cour(?:s|ir|ant|u)|accouch\w*|enceinte|grossesse|bebe|burpees|jumping|jacks|perinee)\b`,
  /** Ce qui colore les urines sans danger. */
  dyed: String.raw`\b(?:betteraves?|mures?|myrtilles?|colorants?|vitamines?|medicaments?|medocs?|antibio\w*|regles)\b`,
  /** Le dentiste, un visage amaigri. */
  dentist: String.raw`\b(?:dentiste|dents?|anesthesi\w*|carie|botox|maigri|perdu (?:du poids|\d+ ?(?:kg|kilos?))|rides?)\b`,
  height: String.raw`\b(?:hauteurs?|machines? hautes?|trop haute?|tabouret|escabeau|mezzanine|escalade|echelle|balcon|falaise|telesiege|pont|via ferrata|accrobranche|grande roue|(?<!dans le )vide)\b`,
  /** « La poitrine lourde avant mes règles ». */
  cycle: String.raw`\b(?:regles|cycle|spm|syndrome premenstruel|ovul\w*|pilule|enceinte|grossesse|allait\w*|seins?|soutien ?gorge|brassieres?)\b`,
  absent: String.raw`\b(?:oubli\w*|distrait\w*|tete en l air)\b`,
  moral: String.raw`\b(?:coupable|culpabilis\w*|honte|decu\w*|menti|moral|deprim\w*|triste\w*|pleur\w*|separation|rupture|solitude|(?:sens|sentais|suis) (?:(?:tres|trop|si|vraiment|un peu|toute) )*seule?(?! (?:chez|a|dans|quand|en|sur|avec|et)\b)|en ce moment au (?:boulot|travail))\b`,
  /** « Je me sens mal, j'ai encore raté ma séance » : le moral. « Ratée parce que je me sentais mal » : un malaise. */
  guilt: String.raw`\b(?:annule\w*|rate\w*|loupe\w*|zappe\w*|craque|trop mange)\b`,
  tired: String.raw`\b(?:fatigue\w*|sommeil|crevee?s?|epuise\w*|naze|dormi)\b`,
  violent: String.raw`\b(?:violente?s?|violemment|atroces?|horribles?|insupportables?|terribles?|explos\w*|pire|a me taper la tete)\b`,
  cold: String.raw`\b(?:nez (?:bouche|qui coule)|rhume|enrhumee?|allergies?|pollen)\b`,
  /** Le cœur, la poitrine ou le souffle vont bien, ou parlent d'entraînement. */
  fine: String.raw`\b(?:va (?:bien|mieux|tres bien)|zone (?:\d|un|deux|trois|quatre|cinq)|en (?:forme|bonne sante|pleine forme)|solide|nickel|muscl\w*|entrain\w*|travail\w*|renforc\w*|bosse\w*|remerci\w*|merci|rassur\w*|content\w*|meilleure?|mieux|progres\w*|amelior\w*|top|facile\w*|habitue\w*|tranquille\w*|pas de (?:souci|probleme|soucis)|aucun (?:souci|probleme)|sans (?:souci|probleme)|rien (?:a signaler|d anormal|trouve)|parfait\w*|impeccable\w*)\b`,
  /** « Mon cœur s'emballe pas du tout », « mon cœur tient bon ». */
  fineAfter: String.raw`^(?: \w+){0,4} (?:pas (?:du tout|trop|plus|tant)|plus du tout|jamais|tient (?:bon|le coup|bien)|suit bien|normalement|bat (?:bien|normal\w*))\b`,
  /** Un cœur qui se mange, se porte ou se dessine. */
  sweet: String.raw`\b(?:gateaux?|fondant\w*|coulant\w*|moelleux|chocolat|artichauts?|salade|laitue|celeri|palmiers?|biscuits?|colliers?|bijou\w*|pendentif|bracelet|tatou\w*|dessin\w*|emojis?|pull|carte|motifs?|forme de)\b`,
  /** Une sensation dite, sans son nom. */
  feels: String.raw`\b(?:me|m|ca|sens|sent\w*|ressen\w*|sensation|impression|truc|quelque chose|pris|prend|bizarre|drole|etrange|noeud|chelou)\b`,
  /** Un souffle qui ne va pas. */
  short: String.raw`\b(?:mal|durs?|dure|difficil\w*|penible\w*|galere\w*|court\w*|coup\w*|bloqu\w*|bizarre\w*|siffl\w*|brul\w*|peine|gene\w*|lutt\w*|cherch\w*|serr\w*|manqu\w*|en feu|(?:pas|plus) (?:assez|bien|normalement|correctement|le|de|du)|rapide|saccade\w*)\b`,
  /** La respiration comme technique : « j'ai du mal à respirer au bon moment ». */
  technique: String.raw`\b(?:par le (?:nez|ventre)|un (?:grand|bon|petit|gros) coup|ventrale|abdominale|technique|au bon moment|expir\w*|inspir\w*|en (?:montant|descendant|poussant|tirant|remontant|soulevant)|consigne|oubli\w*|retien\w*|retenir|bloquer|(?<!\b(?:ca|me|qui) )bloque (?:la|ma|mon|le) (?:respiration|souffle)|pens\w* a|comment|coherence|meditation|yoga|sophro\w*|exercices?|gerer|caler|synchron\w*|rythme|tete dans l eau|sous l eau)\b`,
  dark: String.raw`\b(?:lunettes|lentilles|lumiere|eteint\w*|ecran|buee|(?:fait|faisait) nuit|nuit noire|ebloui\w*|soleil (?:dans|en plein|plein) (?:les |la )?(?:yeux|figure|visage)|(?:sueur|transpiration) (?:dans|qui|me|coul\w*|plein)|frange|cheveux)\b`,
  /** Un autre moment, dit : « hier soir », « lundi », « il y a 3 ans ». */
  before: String.raw`\b(?:hier|avant hier|la veille|(?:la semaine|le mois|l annee|l an|le week ?end|la nuit) (?:derniere?|passee?|d avant)|l autre (?:jour|soir|fois|nuit|matin)|il y a (?:\w+ )?(?:jours?|semaines?|mois|ans?|annees?)|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche))\b`,
  /** C'est fini : « c'est passé », « ça va mieux ». */
  gone: String.raw`\b(?:c (?:est )?(?:passee?|parti|fini)|ca (?:a|s est) (?:passe|disparu|calme|arrete)|ca (?:va|allait) (?:mieux|bien)|je vais (?:mieux|bien)|tout va (?:bien|mieux)|plus rien)\b`,
  /** Ça dure ou ça recommence. */
  now: String.raw`\b(?:depuis|encore|toujours|maintenant|la tout de suite|en ce moment|(?:passe|redescend|calme|arrete) (?:toujours )?pas|continue|recommence|revient|revenu\w*|me sens (?:(?:vraiment|tres|un peu|super|trop|encore|toujours) )*(?:pas|mal|bizarre|faible|toute?)|suis pas (?:tres )?bien)\b`,
  /** Temps passé, juste avant ou dans le signe. */
  told: String.raw`\b(?:(?:ai|a|ont|avais|avait|m a|m ont) (?:(?:pas|encore|aussi|bien|presque|vraiment|un peu|meme|carrement|du|deja|vite|mal|tout) )*(?:eu|fait|refait|loupe|saute|rate|donne|reussi|senti\w*|ressenti\w*|(?:re)?vomi\w*|gerbe|degueule|decroche|(?:re)?trouve\w*|allonge\w*|perdu|failli|cru|vu|pris|tourne\w*|serre\w*|rendu|manque|commence\w*|crache\w*|pisse|ete)|me suis|s est|m est|est (?:tombee?|devenue?)|suis tombee?|c est emball\w*|avais|avait|etais|etait|tournait|transpirais|suais|voyais|sentais|serrait|brulait|tirait|piquait|battait|tapait|cognait|arrivais|pouvais|respirais|tenais|titubais|devenait|bougeait|flottais|apres (?:les?|la|chaque) (?:\w+ )?(?:seances?|burpees|squats|fentes|series?|circuits?)|pendant (?:la seance de|tout))\b`,
  /** Temps présent du signe : « j'ai la tête qui tourne », « ça me serre », « je vois flou ». */
  present: String.raw`\b(?:j ai (?:(?:toujours|encore|un peu|tres|trop|super|vraiment|pas mal|l impression|comme|juste) )*(?:la|le|les|l|des|du(?! (?:me?|m en|\w+er|\w+ir|faire|prendre|mettre)\b)|de|d|un|une|mal|envie|tres|froid|chaud)\b|je (?:sens|vois|respire|tiens|manque|cherche|suffoque|me sens|suis (?!tombe|devenu|reste|parti))|(?<!\b(?:a|ont|avait|est|etait) )(?:tourne|serre|brule|bat|emballe|lance|pique|appuie|tire)$|n arrive)\b`,
});

/** Négation immédiatement avant un signal (« pas de douleur dans la poitrine », « aucun malaise »). */
export const NEGATION_BEFORE = CONTEXT.negBefore;

/** Catégories où une négation n'annule jamais le signal. */
export const NO_NEGATION_KINDS = Object.freeze(/** @type {DangerKind[]} */ (["idees_noires"]));

/** @typedef {{ kind: DangerKind, level: Sign["level"], re: RegExp, rule: string }} Pattern */
/** @typedef {{ flat: string, marks: string }} Read le texte lu, et le même, de même longueur, avec sa ponctuation (« . » et « , ») */

/** @type {{ words: Map<string, string>, keys: Set<string>, real: Set<string>, joins: (readonly [RegExp, string])[], wished: RegExp, idioms: RegExp, grave: Pattern[], care: Pattern[], ctx: Record<keyof typeof CONTEXT, RegExp> }|null} */
let COMPILED = null;
/** Motifs compilés à la première lecture (rien au chargement de l'app). */
function compiled() {
  if (!COMPILED) {
    COMPILED = {
      words: new Map(Object.entries(SPOKEN_WORDS)),
      keys: new Set(KEY_WORDS.split(/\s+/)),
      real: new Set(REAL_WORDS.split(/\s+/)),
      joins: SPOKEN_JOINS.map(([src, to]) => /** @type {const} */ ([new RegExp(src, "g"), to])),
      wished: new RegExp(`\\b(que (?:(?!ce )\\w+ ){1,6}?)(${Object.keys(WISHED).join("|")})\\b`, "g"),
      idioms: new RegExp(`\\b(?:${IDIOMS.join("|")})(?!\\w)`, "g"),
      grave: DANGER_PATTERNS.map(([kind, src, rule]) => ({ kind, level: "grave", re: new RegExp(src, "g"), rule: rule || "" })),
      care: CARE_PATTERNS.map(([level, kind, src, rule]) => ({ kind, level, re: new RegExp(src, "g"), rule: rule || "" })),
      ctx: /** @type {any} */ (Object.fromEntries(Object.entries(CONTEXT).map(([k, src]) => [k, new RegExp(src)]))),
    };
  }
  return COMPILED;
}

/**
 * Normalise un texte pour la détection : minuscules, ligatures dépliées, sans accents, tout sauf lettres et chiffres → espace.
 * @param {unknown} text
 * @returns {string}
 */
export function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Les mots dont dépend un signe : une lettre oubliée, en trop, changée, ou deux lettres inversées (« poitirne », « evanuie ») ne les
 * cache plus. Une panique s'écrit rarement sans faute.
 */
const KEY_WORDS = `malade malades mal plus coeur poitrine dans enceinte suis les tete sens qui est pas mon dos coup bras serre tout ventre vivre douleur gauche malaise
emballe sang arrive fait tourne veux tombee respirer fievre envie pied partir pommes bouge pipi mes mourir souffle jambe vie parler des depuis bebe
finir etre accouche perdu bien bat repos tombe visage jambes sur tomber mieux contractions tres rien reprendre comme cote sont niveau sans noir moi
vite faire urines par palpitations oeil main air chaud sentie reveiller marron saigne eaux vomi pour engourdi toute quand brule super apres une sert
thoracique crise peux mort toutes engourdie sciatique pisse matin couleur vois urine essoufflee droit force que terre heure lance serrer evanouie
evanouir sentais toujours voudrais prefere personne etais bouger entre mollet rouge mots chute travers bouche repond coca vomir vapes cogne dur
respiration respire pris tourner raide double etoiles infarctus arrivais moins machoire emballer cent trop comment serree thorax sous tape assise
frequence elevee reveillee meme connaissance devenu levres disparaitre aimerais jamais expres bon morte noires crever pertes migraine beaucoup nuque
bloque flou bas douleurs durcit articuler essouffle battait bizarre minutes asthme fonce dessus allongee froid sueurs tournait voyais coupe manque
aussi omoplates oppresse battre encore rates battements importe pointe serrait brulait appuie etau pression truc cage point barre oppressee arrete
assis pouls escaliers devant senti partais black retrouvee partie bleues cherche impossible tuer foutre suicide fais simple raison cachets pense quoi
serais naitre taillade suicidaires vaut peine mettre jours perds liquide coule poche voiture regulieres gonfle frissons retiens releve lumiere volume
blanche sensation lumbago pisser endormi fesses medicaments uriner soudain droite paralyse bafouille autour vertiges froides vertige tire cesarienne
vais faisait poumons stop repris foncees nausees part ecroulee sais pourquoi noire blanc pieds gerbe trouble yeux tension debout nausee legere peur
angoisse prendre descend irradie remonte emballait taper fond rate saute irreguliere bonds affole palpitation tachycardie comprimee pique haut epaule
poids gene oppression sternum sein cardiaque palpitant commence tous chamade bizarrement loupe battement sortir canape lourdeur pointes ecrasait
elephant batte aiguille pince irreguliers prise douloureux pres ecrasement decharge dormais montre poignard ecrasee acceleration dors fort dechire
contre jusqu douloureuse conscience voile syncope evanoui comprendre serie chaque plein aise trouvee puis deviennent violettes respirais etouffe
bloquee suffoque reussi recupere etouffement nuit peut suicider pouvais espere capable coupee recommence couper serait aucune monde lettre adieu
continuer ouvert veines pensees idee suicidaire regrettera avec idees fatiguee marre merite cette endormir sauter fenetre mourais rouges forte grosse
plier cognee accident contracte caillots grossesse saignement brunes attends amniotique presque rapprochent regulierement horrible violente pleurer
bourdonnent gonfles escalier rentre dedans enormement serviette insensible cuisses relever tonnerre cassee bleu dormir endors trouver maux sortent
baisser froide engourdissement reins taille perinee souviens hernie paralysee derobe perte fuites urinaires sexe molle lever devenue foncee avale
boite crache epilepsie convulse corps repondent parties pipis selles chaude mange langue crane poussant engourdies marcher fesse devenues courbatures
bredouille incapable brouille vraiment etourdie trou tangue lache gerber rendu mise failli crampes infection urinaire tiraillements cystite velo
marches court siffle panique bout trucs lourde grande inspiration remplir brulent normal etouffee halete demi besoin arreter manquer nouee souffler
manquant petits coups asthmatique seul vingt retrouver reveille fallu quart tournis etourdi faible tiens drole nauseeuse vision taches aucun souvenir
tremble retourne impression elle linge mains fourmillent ferme derobees etourdissements petites baisse etourdissement allonger points mouches
transpirais petite absence tenais ecrouler hypoglycemie allais devenait salle chaleur titubais equilibre affalee tripes decroche secondes bougeait
lachee videe tenir coton seance cracher crachat saignait saignais saignements respirait respirent etouffait etouffais etouffer serraient brulure
brulures lancait irradiait descendait remontait emballent affolait irregulier levre engourdis engourdit insensibles paralysees oppressait oppressant
comprime douloureuses allonge malaises syncopes tremblements trembler sueur transpire transpiration poignet poignets coude coudes epaules chevilles
cheville hanche hanches genou genoux mollets lombaires cervicales omoplate cotes suicidais mourrais medicament cachet pilules evanouissement
evanouissements evanouis convulsion crises epileptique paralysie poitrines convulsions ecrase compresse accoucher contraction accouchement saigner
metrorragie caillot incontinence maternite vomissements vomissement vomis essoufflement suffoquer trapeze femme mere pere donne fils mari brassiere
rire etait cours soeur copine collegue ceinture voix refaire pincement bosse paysage balance escalade eviter donner sprint pendant echauffement perd
gars grand voisin maman chien dame petit gencives premiere dormi myrtilles travailler faim paris lunettes dose developpes betterave dentiste maigri
seule fois motivation voyant installee course chat infirmiere zone dois progres merci hospitalise photos resultats exercice horreur interet machines
hautes penser rupture disparu fini signaler couru secourisme regarde chiffres amour travail article documentaire reportage premiers secours pars jette
prix odeur limite total machine fille zero echelle reve contente redescend calendrier avant avoir soleil epilation risque flippe allergie allergique`;
/**
 * Les vrais mots et les noms à une lettre d'un mot du dessus (« courir », « épanouie », « couleur », « Mounir ») : jamais corrigés, et un
 * mot aussi près d'eux que d'un signe ne l'est pas non plus. Calculés avec une liste de mots français et de prénoms : un mot clé de
 * plus demande ses voisins.
 */
const REAL_WORDS = `abaisser abat abattre about abs absences absente accelerations accidents achat achete acheter adieux adore ados affaire affamee affilee afin age agent
agir agit aide aidee aider aiderais aie aies aiguilles aile aille aimais aimait aime aiment aimer aimerai aimerait aimeras aimes aimez aine ainsi aire
aires airs aisee ait allait alle allee aller allez allo allonges allongez allons alors amant ame amere ames amie amis amours amrap ange anglais
angoisses anguille anormal ans antre aorte aout apart app appel appele apporte apprendre appris approchent appui appuies appuis appuye aprem archer
arme armee armes arret arretee arretera arretes arretez arrets arriere arriva arrivait arrivee arrivent arriver arrivera arrives arrivez art articles
assez assia assieds assises assiste assois atout attend attendais attende attendez attendre attendu attendus aupres aura aurai aurais aurait auras
aurez autant auteur autre autres aux avaient avais avait aval avaler avance avare avc avenir aveu aveux avez aviez avion avis avise avons ayant ayez
bache back bah baigne baigner bain bains baisait baise baisee baiser baises baissee baisses baissez bal balade balades balancee balancer balances
balle bals banc bande bang banque bar barbe barge barree barrer barres barrez bars base basse bates bati batie bats battais battant battes battez
battle battra battu battue beat beau beaute beaux bebes belle belles ben benir bent besoins bete bette biens biere bill bille bio bise bite bizarres
blague blanches blanchi blancs ble bled blesse bleue bleus blonds bloquees bloquer bloques bloquez blues bob boire bois boit boites boive bol bombe
bond bonde bondis bonne bonnes bons bonte bonus bord bords boss bosser bosses bossez bossu botte bouc bouchee boucher bouches boucle boude bouder boue
bouee bougeant bougera bouges bougez bougie bougre boule boulot boum boume bourse bouse bouts box branche bravo breve brise brises brosse brouiller
brouilles bruit brulant brulee bruler brules brulez brume brune bruns brut brute brutes buche bus but caca cache cachee cachees cachent cacher caches
cachez cachot cade cafe cages caille caillou caisse caisses cake cal cale calme came camp capables cape car cardiaques carne carre carte cartes cas
case casse cassees casser casses cassez cat catin cause causee causees cavale cave ceci ceintures cela celle celles cense censees centre cents cerise
cerises certes ces cesse cesses cet ceux chacun chambre chance change chant char charge chassee chats chaudes chauds chauve chef chemin chenille
cheque cher cherchee chercher cherches cherchez chere cherie chez chie chiens chier chiffre chin chine choeur choix choque chose choses chut chuter
chutes cible ciel cieux cils cinq cire cite cites clair claque classee claude cles client cloque clou club coche coco cocon cocu code codes coeurs
cogner coin coins coke cola colere coline colle college collegues colon coma commenca commencee commencer commences commencez commerce commet
comprendra comprendrez comprends comprimes compris comprise compte comte con conge connaissances connu consciente contact contacte conte content
contenter contentes contentez contents contes conteste contexte continue continuera continues continuez contraire contraste contrat contree contrer
controle cool copain copie copines corde cordes corine corne cou couche coucher couches coudre couler couleurs coupable coupees coupera coupes coupez
couple cour courage courais courant courbe coureur courir courses courte courts cousu cout coute couter couts couvert crabe craie crame crampe cran
cranes craque creche creer creve crevee creves crie cries crime crimes cris crisse croire crois croise croises croit crosse croyais cruche cuisse cuit
cuites cygne daim dal dalle dames damne dan danger danse danser dany date dates datte debut decharger dechiree dechirer dechires decide decrire
decrocher decroches deduis defaire defense defi degout dehors deja demain demie demo demonte deni dense dent dents depart dernier derniere dernieres
derniers derober descendant descende descendre descends descendu desole dessous destin detenu detenue detenues deteste detiennent detiens detourne
dette deux devais devait devants developpe developpee developper devenais devenant devenir devenus devez devient devint devoir devons devrais devrait
diable dieu dieux diner dingue dirai dirais dirait dire dis disais disait dise disparaitra disparue disparus disparut disque dite dites docteur dog
doit dome don donc doner donna donnee donnera donnes donneur donnez dons dont dope dora dore dores doris dormait dorme dormira dort doser doses dote
doubler doubles douceur douche douches doue douee doute doutes drame drogue droites droits droles dues duper dure durs eau ecg ecole ecoule ecouler
ecoute ecouter ecraser ecrases ecrire ecrit ecroule egaux elephants eleve elevees elever eleves elfe ellen elles elue elus emballee emballez emettre
emom emporte enceintes encre endorme endormie endormis endort endroit enfant enfer enfin enlevee enlever enorme enrouler entends entier entree entrer
entres entrez envers envier envies envoie envoye epais epanouie epanouir epine epique epoque epouse epris equilibrer erre errer erreur escalader
escapade espace espece esperer esperes esperez esprit etage etaient etant etape etat etats ete etes etiez etions etire etoffe etoile etouffant
etouffes etres eue eux eveille eveillee eveiller evier evite evitera evites evitez exercices express face fache fachee faches facile faibles faille
faisais faisant faite faites faits falaise falaises fallait famille farce fasse fasses fatigue fatiguer fatigues fatiguez fauche faut faute fautes
faux femmes fend fends fendu fenetres fentes fera ferai ferais ferait ferie fermee fermer fermes fermez ferree fessee fete feux feve fiable fiche fier
fiere fil file files filles film filme films fin fine finie finira finis finit fins fiole firme flanc flemme fleurs flic flics flipper flippes flot
floue fluo foi foie foin foire folle foncer foncez fonde fondee fonds fondu font fonte foot forcee forcer forces forcez fore foret forge forme fortes
forts fosse fou foudre foule four fournis fourre fours fous fout foute foutue frais freins frequences frequente frere fresque fric frire frisson frit
frites froids frole fuis fuit fuite futur gache gachee gaches gage gagne gagner gain gainage gains gais gamin gang garcon garde garder gare gares gary
gate gates gaucher gays gele genee gener genes genez genie genre gens gentil gerait gere geree gerees gerer gite glace gland glande gomme gone gonflee
gonfler gosse gourde gout goute grace grade grandes grandi grands grange gras grasse grave greve gris grise gronde gros grosses grossi grouille groupe
guerre gueule hache hachee haches hair hais hait halte haltere halteres hart hate haute hauts hein henry herbe here herite heros heures heureux heurte
hier hiit hisse hisser homme hommes honneur honte horreurs horribles hors hospitalisee hospitalite hote hotel hotes hui huit humain humains idem iles
ils image imc imite importer impossibles impressions incapables infections infirmier infirmieres infirmiers injection installe installer installes
installez intention interets internet invite irai iras iris irm ivre jack james jarre jetait jete jetee jeter jettes jeune jeunes jeux joins joint
jointes joints joli jolie jose joue jouee jouer joues jouis jour journee juge jure jusque juste kcal lacher laches lachete lachez laide laisse laisser
lait lame lancee lancer lances lancez langues largue lat latin latte laver lbs leche leg leger legeres legers legs lent lettres leur leurs levant leve
levee levees levera leves levez levier libre lie lien liens lier lies lieu lieux lievre ligne limitee limiter limites liquider liquides lire lis lise
lisse liste livre livres loi loin lois lombaire long longue lors louche louches loue louee loup louper loups lourd lourdes lourds lues lueur lui luis
lumieres lune lunette lunge lycee mac mache macher machin machins madame mage magne maia maigre maigrir mail maillot maillots mails maire mais maison
maitre maki maladie maladies male malin malins malle mamans man manche manches manege mangee manger manges mangez mangue manie manquait manquante
manquants manquee manquent manquera manques manquez marbre marc marche marchee marchees marchera marchez mardi mare maree marge maria marie mariee
marier marin marins mario marion maris mark marque marquer marrer marrons mars martin masque masquer match matches mate mates matins maud mauvais
mauvaise max mec mecs medite mediter megere mele memes memo mene mens ment mentais menti meprendre mepris mer merde meres meritee meriter merites
meritez merle mers mess messe met metre mets mette mettra mettrez meure meurtre midi mie mien miens migraines mile mille min mince mine mini minute
mire mis miser mises miss mission miteux mma moche moches mode moelle moine moines mois moise moitie molles mollo mome moment mona mondes monstre mont
monte montee monter montree montrer montres montrez monts monture mord more morse mortel mortes morts morue morve mot motivations moto motos mouche
moule mounir mourait mourrai mourrait mourras mous moyen mur mure muri muse myrtille nage nain nains nait naitra nature navale neil nette neuf nique
niveaux noel noie noirs noise noix nomme nomment nommes noms non none nonne normale norman nos note notee notes notre notres noue nouer nous nouveau
noyee nuire nuits nulle obtenir occident occupe occuper odeurs omis once oncle onde ont opere ordre osais ose oserais oserait ouais oublie oui ours
ourse outre ouverte ouverts ouvre ouvrir ovale pad page paie paille pain pains pair paire pairs paix palier paniquer paniquez papa pape papi papier
para parais parait parc parce parcs pardon pare pareil parer pares parfait parfois pari paria parie parier paries parlais parle parlera parles parleur
parlez parmi parois parole partait parte partes parti partiel partiez partira partis partit parts paru passage passe passee passer pate paternite
pates patrie patron patte paule pause pauses paye payer pays paysages pdc pdf peau peaux peche pegre peigne peines peins peint peinte peints peinture
pelle pelles pend pendants pendre pendu penetre penne pensais pensant pensee pensera penses pensez pension pente pepe pepites perce percu perdant
perde perdes perdre perdue perdus peres peri perle perles permis pers personnel personnes pese pesee pesees peser peste pete peter peu peuple peurs
photo piece pieu pieux pilier pille pilule pincee pincer pinces pinte pintes pioche pipe pipes piquee piquer piques piquet piqure pire pires pis piste
pister pitie place plait plan planche pleine pleins pleure pleures pleurez pleut plie pliee plies plis plu poches poemes poignarde poigne poignee
poignees poils poing poings pointee pointer pointu poire poires pois poisse pomme pompes pont pontes ponts porche port portais porte portent porter
portes pose poser possible poste pote potes pots pouf poule poules poulie poumon poupe poupee pourra pourrais pourrait pourtant poussait poussent
poutre pouvait pouvoir pouvons poux preferee preferer preferes preferez preleve prelever premier premieres prend prendra prendrez prends press presse
pressions pret prete pretes prets preuve prevu prie prier pries prime prince prises prison prit prive pro proces proche promis propos propre propres
pros prouver prunes pubs pue pues puisse puisses puits punis pur pure pures purs pute quai quant quarts quatre quel quelle race races rachat rade
radio raffole rage raid raides raie raise raisin raisons rale rallonge rame rames rang range rape rapide rapprochant rare rares rase rat ratee rater
ratez rats ravoir raye rdv recharge rechauffement recherche recommencer recommences recommencez recours recu recuperee recuperer recuperes recuperez
redescends regard regarda regardee regarder regardes regardez regards regles regretter regretterai regretteras reguliere reguliers rein reine reines
relevee releves relevez remballe remettre remi remontant remontee remonter remontes remontez rempli remplie remplis remplit rend rendant rende rendez
rendormir rendors rendre rends rendue rendus rene rente rentree rentrer rentres rentrez rep repaire repand repandent repas replis repondant reponde
repondre reponds repondu reponse repose reprendra reprise reps respirant respires respirez reste rester restes resultat retarde retient retour
retournee retourner retournes retournez retrouve retrouvees retrouvera retrouves retrouvez reussie reussir reussis reussit revee reveillera reveilles
reveillez revenait revenu revenue revenues rever reves revez reviennent reviens revoir revu revue riche ride rient riez rime rir rira rires risquee
risquer risques risquez rite rites rive robe roche rogne rogue roi rois role rond ronde ronds ronfle ronge rose roue roues rougis rouille roule roules
route routes rowing rpe rue ruine ruiner ruines sable sache saches sachet sachets sacs sage said saignant saignes saignez sain saine sains saisi
saison sait salade salades sale salee salete salles salue salut samu sante saper satin sauce sauf saut sautee sautes sautez sauts sauve sauver savais
savait savant savent savez savoir savons scelles scene seances seaux sec seconde secouru secret secs seigneur seine seins sel selle seller selon sels
semble seme semi sensations sense sent sentait sente sentier sentiez sentir sentis sept sera serai seraient seras serez serge series serieux seriez
seront serrant serrees serres serrez sers servaient servais servait serve service servie serviettes servir servis ses sets seuil seules seuls sexes
sexy sied sien siens sieur siffler sifflet signale signalee signales signe signer simples simule sin singe sir sire site sms soeurs soi soient soigne
soigner soin soins soir soiree sois soit soleils sols somme sommes son sonde sonne sonner sons sors sort sortant sorte sortez sorti sortie sortira
sortis sortit sos souche souches soudaine soudan soude soudes souffre soul soule soupe souper sourde sourire soute soutenir soutiens souvenirs souvent
souvient sprints squat squats step steps stp subis sucer suceur sud suer suicidee suicides suit suite suites suivi suivre sujet sure surf surs svp
tabata table tache tachez tailler tailles taire tais taise tait tanguy tant tante tapes tapez taps tard tare tares tas tate tater taupe taux taxe
teinture tele telle telles temoin tenait tendant tendu tenez tennis tensions tente terme terne terrain terres terri terrible tes test teste tetes tetu
tetue texte thes thoraciques tien tient tiers tige tigre tir tirage tiree tirer tires tirez tirs tisser titre toes toi toile toiles toilettes toit
tomba tombees tombera tombes tombeur tombez tomme ton tonne top tope tort tot totale touche toucher touches touffe tour tournant tournee tournera
tournes tournez tournois tours tourte toux trac train transpirer transpires trap trapezes travaille travaillera travailles travailleur travaillez
traverse tremblement trembles treve trip triste trois trot troublee troubler troubles trouille trous trouve trouvees trouvera trouves trouvez tue tuee
tuera tues tueur tueurs tuez turc turcs type unes unie unique unit uns urne usine usines vache vaches vaille vain vains vals vas vautour vaux vecu
veine velos venais vendant vendre vendu venere venez venir vent vente venu venue venus verbe verite verra verrait verre vers vert verte vertes
vestiges veto veuf veulent veut vexe vibre vice vide video vider vides videz viennent viens vient vies vieux village ville vin vint viole violence
violent violentes violents violette virage vire viree vis visages vise visee visio visions visite vison vit vitre vivant vive vivra vivres vivrez vma
voeux voici voie voies voila voiles voir voire voisine voisins voit voitures volais volant vole voler vols vomit vont vos vote votes votre voudrai
voudrait voudras voulais voulait voulez voulu vous voute voyage voyait voyante voyants voyons vrai vraie vrais vue won yang yens zeros zoe zones`;

/** Les touches voisines, sur le clavier français. @type {Readonly<Record<string, string>>} */
const BESIDE = Object.freeze({ a: "zqs", z: "aeqs", e: "zrsd", r: "etdf", t: "ryfg", y: "tugh", u: "yihj", i: "uojk", o: "ipkl", p: "olm", q: "azsw", s: "qdzewx", d: "sferxc", f: "dgrtcv", g: "fhtyvb",
  h: "gjyubn", j: "hkuin", k: "jlio", l: "kmop", m: "lp", w: "qsx", x: "wcsd", c: "xvdf", v: "cbfg", b: "vngh", n: "bhj" });

/**
 * Ce que coûte la faute qui mène du mot juste `to` au mot tapé `w` : 1 deux lettres inversées, une lettre doublée, une fin muette (« je
 * voi ») ; 2 une touche d'à côté ou une lettre oubliée ; 3 une autre lettre ; 0 : plus d'une faute.
 * @param {string} w @param {string} to @returns {number}
 */
function slip(w, to) {
  const n = w.length, m = to.length;
  if (n - m > 1 || m - n > 1) return 0;
  let i = 0;
  while (i < n && i < m && w[i] === to[i]) i++;
  if (n === m) {
    if (w.slice(i + 1) === to.slice(i + 1)) return (BESIDE[to[i]] || "").includes(w[i]) ? 2 : 3;
    return w[i] === to[i + 1] && w[i + 1] === to[i] && w.slice(i + 2) === to.slice(i + 2) ? 1 : 0;
  }
  if (n < m) return w.slice(i) !== to.slice(i + 1) ? 0 : to[i] === to[i - 1] || (i === n && "estxd".includes(to[i])) ? 1 : 2;
  if (w.slice(i + 1) !== to.slice(i)) return 0;
  return w[i] === w[i - 1] || w[i] === w[i + 1] || (i === m && "est".includes(w[i])) ? 1 : `${BESIDE[w[i - 1]] || ""}${BESIDE[w[i + 1]] || ""}`.includes(w[i]) ? 2 : 3;
}
/** Le même mot, conjugué ou accordé autrement. @param {string} a @param {string} b */
const sameStem = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i >= 3 && ENDS.test(a.slice(i)) && ENDS.test(b.slice(i)); };
const ENDS = /^(?:e|es|s|t|x|r|er|ez|ee|ees|ent|a|as|ai|ais|ait|ant|ants?|i|is|it|ie|ies|ir)?$/;

/** Les mots déjà vus : ce qu'ils voulaient dire, sûr puis possible. @type {Map<string, readonly [string, string]>} */
const RESPELLED = new Map();
/**
 * Un mot (minuscules, sans accents) tel qu'il voulait s'écrire quand une seule faute le sépare d'un mot clé, et qu'aucun autre mot
 * n'est aussi près ; sinon, lui-même.
 * @param {string} w @param {boolean} [loose] aussi quand un autre mot est aussi près (« hauche » : gauche ou fauche)
 * @returns {string}
 */
export function respell(w, loose = false) {
  if (w.length < 3 || w.length > 17 || /\d/.test(w)) return w;
  let known = RESPELLED.get(w);
  if (!known) {
    const { keys, real } = compiled();
    known = [w, w];
    // « jattends », « lepaule » : deux mots collés, dépliés plus loin.
    const glued = /^(?:[jldmtsnc]|qu)(?=[aeiouyh])/.exec(w), rest = glued ? w.slice(glued[0].length) : "";
    if (!keys.has(w) && !real.has(w) && !(glued && (keys.has(rest) || real.has(rest)))) {
      let key = "", cost = w.length > 3 ? 4 : 3, other = 9;
      for (const k of keys) { const c = slip(w, k); if (c && c < cost) { key = k; cost = c; } }
      if (key) for (const r of real) { const c = slip(w, r); if (c && c < other && !sameStem(r, key)) other = c; }
      if (key && cost <= other) known = [cost < other ? key : w, key];
    }
    if (RESPELLED.size > 4000) RESPELLED.clear();
    RESPELLED.set(w, known);
  }
  return known[loose ? 1 : 0];
}

/**
 * « Euh », « hum », « en fait », « du coup », « voilà » : ce qu'on dit en cherchant ses mots, et que la dictée du téléphone écrit.
 * « J'ai mal, euh, à la poitrine » se lit comme « j'ai mal à la poitrine ». Gardés : « ce genre de douleur », « à cause du coup »,
 * « on en fait trop », « me voilà enceinte ».
 */
const HUM = String.raw`(?<![\p{L}\d])(?:e+u+h+|h+e+u+h*|h+u+m+|h+m+|m+h+m*|m{3,}|hein|bah|beh|pf+|(?:eh|ah|oh)(?: b(?:ien|en))?|(?<!(?:avec|et|chez|de|[àa]|pour|c['’]est) )ben|(?<!(?:on|il|elle|[çc]a|qui|en|tu|j['’]|n['’]) ?)en fait|(?<!(?:cause|suite|apr[èe]s|depuis|force|lors|douleur|trace|marque) )du coup(?! (?:d['’]|(?:de(?! \d)|que|au|aux|sur|dans|re[çc]u|pris|donn[ée])(?!\p{L})))|(?<!(?:le|ce|un|du|quel|m[êe]me|mon|ton|son|aucun|tout|bon|mauvais) )genre(?! (?:de |du |d['’]))|(?<!(?:me|te|la|le|les|nous|vous|en) )voil[àa](?: (?:tout|quoi)(?=\s*(?:$|[.,;!?\n])))?(?! que)|comment dire|en gros|on va dire`
  // En tête de phrase : « bon alors », « salut ». À la fin : « voilà », « et c'est tout », « merci ».
  + String.raw`|(?<=(?:^|[.!?\n])\s*(?:(?:e+u+h+|heu+|hum+|hein|bah|beh|eh|ah|oh|ben|bien|bon|ok(?:ay)?|donc|alors|salut|coucou|hello|bonjour|bonsoir)[\s,.…]+)*)(?:alors(?! que)|donc|bonjour|bonsoir|salut|coucou|hello|ok(?:ay)?|bon(?=[\s,]+(?:alors|donc|ben|bah|voil|euh|heu|ok|j['’]|je |c['’]|il |on |[çc]a |la |le |les |l['’]|mon |ma |mes |aujourd|hier|ce |\d)))`
  + String.raw`|(?:voil[àa](?: tout| quoi)?|(?:et )?c['’]est tout|merci(?: beaucoup| bien| d['’]avance)?)(?=\s*(?:$|[.!?\n])))(?![\p{L}\d])`;
/** De quoi savoir vite s'il y en a. */
const HUM_SEEN = /e+u+h|heu|hu+m|h+m|mmm|hein|b[ae]h|\bben|pff|\b[eao]h\b|en fait|du coup|genre|voil|comment dire|en gros|va dire|alors|donc|bon|salut|coucou|hello|\bok|c['’]est tout|merci/i;
/** Un mot ou deux dits deux fois de suite : « j'ai mal à la, à la poitrine ». */
const TWICE = /(?<![\p{L}\d'’])(?!(?:nous|vous|bla) )(\p{L}+(?:['’ ]\p{L}+){0,2})((?:[\s,…]+\1)+)(?![\p{L}\d'’])/giu;
/** Autour d'un « euh », la virgule n'en est pas une quand la phrase n'est pas finie avant (« mon », « s'est ») ou continue après (« à », « de »). */
const GOES_ON = /^(?:(?:[àa]|au|aux|de|du|des|dans|sur|en|la|le|les|qui|que|et|ou)(?!\p{L})|[dl]['’])/iu;
const OPEN = /(?:^|[^\p{L}])(?:[àa]|au|aux|de|du|des|dans|sur|en|la|le|les|un|une|mon|ma|mes|que|qui|et|je|il|elle|on|[çc]a|ai|est|suis|[ée]tait|avais|avait|pas|plus|tr[èe]s|trop|veux|peux|vais|fait|fais|me|se|deux|trois|quatre|cinq|\d+ ?(?:x|fois))$/iu;
let humming = /** @type {RegExp|null} */ (null);
/**
 * Où sont ces mots, avec leur ponctuation, et ce qui les remplace. @param {string} text @param {boolean} [bare] jamais de virgule à la place
 * @returns {{ start: number, end: number, by: string }[]} dans l'ordre, sans recouvrement
 */
export function hums(text, bare = false) {
  /** @type {{ start: number, end: number, by: string }[]} */
  const out = [];
  if (HUM_SEEN.test(text)) {
    humming = humming || new RegExp(`[\\s,;:…]*(?:\\.{2,}\\s*)?${HUM}(?:(?:[\\s,;:…]|\\.{2,}|[.!?](?=\\s))*${HUM})*(?:[\\s,;:…]|\\.{2,}|[.!?](?=\\s*$))*`, "giu");
    for (const m of text.matchAll(humming)) {
      const start = /** @type {number} */ (m.index), end = start + m[0].length;
      out.push({ start, end, by: start === 0 || end === text.length ? "" : /\n/.test(m[0]) ? "\n" : !bare && /^\s*[,;:…]/.test(m[0]) && !GOES_ON.test(text.slice(end)) && !OPEN.test(text.slice(Math.max(0, start - 20), start)) ? ", " : " " });
    }
  }
  for (const m of text.matchAll(TWICE)) {
    const start = /** @type {number} */ (m.index) + m[1].length, end = start + m[2].length;
    if (!out.some(c => c.start < end && start < c.end)) out.push({ start, end, by: "" });
  }
  return out.sort((a, b) => a.start - b.start);
}
/** Le texte sans ces mots, le reste tel quel. @param {string} text @param {boolean} [bare] @returns {string} */
export function unhum(text, bare = false) {
  let out = "", last = 0;
  for (const c of hums(text, bare)) { out += text.slice(last, c.start) + c.by; last = c.end; }
  return last ? out + text.slice(last) : text;
}

/** Le texte sans ces mots, et chaque mot à une lettre près remis d'aplomb : de quoi lire « mal au gneou ». @param {string} text @returns {string} */
export const tidy = text => unhum(text).replace(/[\p{L}\u0300-\u036f]+/gu, w => { const n = normalize(w), to = respell(n); return to === n || elide(n) !== n ? w : to; }); // « quon » : une apostrophe oubliée, pas « quoi »

/**
 * Le texte tel qu'on l'entend : sans accents, mots parlés dépliés (« jme » → « je me »), figuré effacé (« ça me serre le
 * cœur de partir »). Entre deux mots : une espace, « , » (pause) ou « . » (fin de phrase).
 * @param {string} text @param {boolean} [loose] voir `respell` @returns {Read}
 */
function readText(text, loose = false) {
  const c = compiled();
  let m = elided(text.replace(/œ/gi, "oe").replace(/æ/gi, "ae"))
    .replace(/(?<![:?]\s*)[\s,]+(?:non|nan)(?=\s*\?)/g, "") // « c'est bizarre que mon cœur s'emballe, non ? » : une question, pas une négation
    .replace(ASKED_NO, (all, said) => (/\b(?:j|je|jai|chui|mon|ma|mes)\b/.test(said) && !/\best[- ]ce que\b/.test(said) ? all : `${said},`)) // « Mal à la poitrine ? Non. » : la question du coach, et sa réponse
    .replace(/(\d)[.,](?=\d)/g, "$1 ").replace(/\.{2,}|…/g, ",")
    .replace(/[^a-z0-9]+/g, s => (/[.!?;\n\r]/.test(s) ? "." : /^(?:\s*['’‘`´ʼ]\s*|\s+|-)$/.test(s) ? " " : ","))
    .replace(/^[ ,.]+|[ ,.]+$/g, "")
    .replace(/[a-z0-9]+/g, w => c.words.get(w) || respell(w, loose));
  for (const [re, to] of c.joins) m = m.replace(re, to);
  m = m.replace(/[a-z0-9]+/g, w => c.words.get(w) || w); // « jariv » : le mot n'apparaît qu'une fois l'élision dépliée
  m = unwished(m);
  m = m.replace(c.idioms, s => "_".repeat(s.length));
  return { flat: m.replace(/[,.]/g, " "), marks: m };
}

/** « Le dos nickel, par contre je suis essoufflée, sinon ça va » : la part de la phrase qui parle du signe. */
const CUT_BEFORE = /^.*\b(?:par contre|mais|sauf|sinon|en revanche|cependant|toutefois|hormis|a part|excepte|bemol|juste) /;
const CUT_AFTER = /\b(?:sinon|a part ca|pour le reste|le reste)\b.*$/;

/** La phrase autour d'un signe (de fin de phrase à fin de phrase) ; `own` : sans ce qui parle d'autre chose. @param {Read} t @param {number} at @param {number} end */
function sentence(t, at, end) {
  const from = at > 0 ? t.marks.lastIndexOf(".", at - 1) + 1 : 0;
  const to = t.marks.indexOf(".", end);
  return { from, before: t.flat.slice(Math.max(from, at - 160), at),
    own: t.flat.slice(from, at).replace(CUT_BEFORE, "") + t.flat.slice(at, to < 0 ? undefined : to).replace(CUT_AFTER, ""), marked: t.marks.slice(Math.max(from, at - 160), at),
    after: t.marks.slice(end, to < 0 ? undefined : to).slice(0, 120), all: t.flat.slice(from, to < 0 ? undefined : to) };
}

/** Ce qui suit « être là » quand « là » n'est ni « la » (« la dernière »), ni un rendez-vous (« là à 6 h »). */
const HERE = /^(?: ?(?:$|[.,])| (?:et|mais|car|parce|puisque|c|ca|je|j|tout|du tout|pour (?:personne|rien|eux|vous|toi|mes|ma|mon)|demain(?! (?:matin|soir|midi|a))|sur (?:terre|cette terre)|dans ce monde|a (?:souffrir|subir|me)|merci|aide\w*|papa|maman|jamais|moi|personne|vraiment)\b)/;

/** Vite ou fort, juste après « mon cœur bat ». */
const FAST = /^(?: (?:tres|trop|super|hyper|vraiment|beaucoup|tellement|si|aussi|plus|encore|bien|un|peu|assez|grave|mega|ultra|de|en|et|anormalement|toujours|vachement|drolement|meme))*(?: (?:vite|fort|rapidement|rapide|la chamade)| a (?:cent|mille|fond|toute \w+|tout rompre|plein \w+|\d{2,4})| comme (?:un|une) \w+| dans (?:ma|la|mes|les) (?:gorge|tete|oreilles|tempes|poitrine))\b/;
const VERY = /\b(?:tres|trop|super|hyper|vraiment|beaucoup|tellement|si|mega|ultra|vachement|a|comme|chamade|dans)\b/;

/**
 * Ce que pèse un signe selon le moment : son niveau, un niveau plus doux, « effort » (à l'effort, et on demande si c'est normal),
 * ou null (rien : l'effort, une chose qui serre…).
 * @param {string} rule @param {Sign["level"]} level @param {Read} t @param {number} at @param {number} end @returns {Sign["level"]|'effort'|null}
 */
function weigh(rule, level, t, at, end) {
  const c = compiled().ctx, s = sentence(t, at, end), said = t.flat.slice(at, end);
  const resting = c.rest.test(s.all) || c.still.test(s.all), scared = c.worry.test(t.flat), worry = scared || c.usual.test(t.flat);
  if (rule === "net" || rule === "exo") {
    const inside = t.marks.slice(at, end);
    if (inside.includes(".") || (inside.includes(",") && /^(?:points?|pressions?|un|gros|comme)\b/.test(said))) return null;
    if (c.thing.test(`${s.marked}${said.slice(0, 5)}`) || c.thingAfter.test(s.after)) return null;
    return rule === "exo" && c.soft.test(said) && c.pecs.test(s.all) ? "doute" : level;
  }
  if (rule === "vite") {
    const fast = FAST.exec(t.flat.slice(end, end + 90)), sudden = c.sudden.test(said) || c.sudden.test(s.after);
    const lets = /(?:lacher|arreter)$/.test(said);
    if (!fast && !/accelere|tambourine|cogne|tape|explos|sortir|lacher|arreter/.test(said)) return null;
    const effort = c.effort.test(s.all) && !c.after.test(s.all);
    if (resting || (sudden && (!effort || worry))) return "grave";
    if (effort) return scared || lets ? "doute" : worry ? "effort" : null;
    if (c.after.test(s.all)) return "doute";
    if (c.rest.test(t.flat) || c.still.test(t.flat)) return "grave";
    return fast && /\b(?:bat|tape|cogne)$/.test(said) && VERY.test(fast[0]) ? "grave" : "doute";
  }
  if (rule === "bpm") return resting ? "grave" : scared ? "doute" : worry ? "effort" : null;
  if (rule === "coeur" || rule === "poitrine" || rule === "souffle") {
    const effort = c.effort.test(s.all) && !resting && !c.light.test(s.all), asked = effort && !scared && rule !== "poitrine" ? "effort" : level;
    if (c.fine.test(s.own) || (rule === "coeur" && c.fineAfter.test(s.after)) || (effort && !worry)) return null;
    if (rule === "souffle") return (c.short.test(s.all) || asked === "effort") && !c.technique.test(s.all) ? asked : null;
    return rule === "coeur" ? asked : c.feels.test(s.all) && !c.thing.test(s.before) && !c.pecs.test(s.all) ? level : null;
  }
  if (rule === "dedans") return c.sweet.test(s.all) || c.fine.test(s.own) || c.thing.test(s.before) ? null : level;
  if (rule === "vue") return c.dark.test(s.all) ? null : level;
  if (rule === "air") return !resting && c.effort.test(s.all) ? "doute" : level;
  if (rule === "reprise") return resting ? "grave" : level;
  if (rule === "cycle") return c.cycle.test(t.flat) ? null : level;
  if (rule === "la") return HERE.test(t.marks.slice(end, end + 60)) ? level : null;
  if (rule === "urine") return c.dyed.test(t.flat) ? null : level;
  if (rule === "fonce") return c.dyed.test(t.flat) ? null : c.sore.test(t.flat) || (c.effort.test(t.flat) && !/\bcotes?\b/.test(t.flat)) || /\bmal (?:aux?|a la|partout|dans)\b/.test(t.flat) ? level : "doute";
  if (rule === "visage") return c.dentist.test(t.flat) ? null : level;
  // Ne plus pouvoir parler, d'un coup ou tout court : le 15. À quelqu'un, d'un sujet, sans voix, à bout de souffle : autre chose.
  if (rule === "parler" || rule === "bafouille") {
    if (c.voice.test(t.flat) || c.effort.test(t.flat) || /\b(?:essouff\w*|souffle|halet\w*)\b/.test(t.flat) || /^ (?:a|au|aux|avec|de|d(?! un (?:seul )?coup)|du|des|devant|en|ici|fort|plus|longtemps|pendant|quand|la)\b/.test(t.flat.slice(end))) return null;
    if (c.fresh.test(t.flat)) return level;
    return rule === "bafouille" ? null : /\barriv\w* (?:\w+ )?plus\b|\bincapable\b/.test(said) ? level : /\bje?(?: n)? $/.test(s.before) ? "doute" : null;
  }
  if (rule === "sensplus") {
    if (c.numb.test(t.flat) || c.sore.test(t.flat) || c.effort.test(t.flat.replace(/\bcote (?:droit|gauche)\b/g, " ")) || c.after.test(t.flat)) return null;
    // Une jambe depuis ce matin : un nerf, le plus souvent. D'un coup, ou un bras : le 15.
    const sudden = /\b(?:jambe|pied)\b/.test(said) ? /\b(?:d un (?:seul )?coup|soudain\w*|tout a coup|brutal\w*)\b/ : c.fresh;
    return sudden.test(t.flat) || c.stroke.test(t.flat) || /\bcote\b/.test(said) || c.someone.test(s.before) ? level : "doute";
  }
  if (rule === "bleues") return c.tint.test(t.flat) ? null : level;
  if (rule === "terre") return c.human.test(t.flat) ? level : null;
  // Un déficit ancien et suivi (« opérée en 2019, plus de sensation dans le pied ») : à dire à un médecin, pas au 15.
  if (/^(?:dos|force|lache|membre|engourdi|vessie|dessus|fuite)$/.test(rule) && c.old.test(t.flat) && !c.fresh.test(t.flat) && !/\b(?:empire\w*|aggrav\w*|de pire en pire|de plus en plus|pire qu\w*|maintenant)\b/.test(t.flat)) return "doute";
  // Ça serre jusque dans le bras : avec le haut du dos, l'épaule ou la mâchoire. Pendant ou après des tractions : un doute.
  if (rule === "rayonne") {
    if (c.thing.test(s.before) || /\b(?:pull|manche|manchon|brassard|bandage|strap\w*|tensiometre|montre|dents?)\b/.test(s.all) || !c.high.test(t.flat)) return null;
    // « Je serre les bras », « faut serrer le bras ? » : un geste, pas une douleur.
    if (/^\w+er\b/.test(said) || /\b(?:je|tu|on|faut|bien|en|dois|doit) (?:(?:me|m|te|trop|bien|pas|les|mes) )*$/.test(s.before)) return null;
    return c.sore.test(t.flat) || c.effort.test(t.flat) || c.pecs.test(t.flat) ? "doute" : level;
  }
  // Mal de tête avec la parole, un bras ou un côté du visage qui ne suit plus : le 15. Sans la tête : le bras seul est lu plus haut.
  if (rule === "parole" || rule === "engourdi") {
    if (!c.head.test(t.flat) || c.dentist.test(t.flat) || /\b(?:dors|dormi|dormais|couchee?|appuyee?) (?:\w+ ){0,2}dessus\b/.test(t.flat)) return null;
    return level;
  }
  // Fièvre avec la nuque qui fait mal, ou avec un mal de tête que la lumière réveille. « Partout » : une grippe, un doute.
  if (rule === "meninge") {
    const neck = /\b(?:mal|douleurs?|raide|bloque\w*|coince\w*) (?:\w+ ){0,3}?nuque\b|\bnuque (?:\w+ ){0,3}?(?:mal|raide|bloquee?|coincee?|douloureuse)\b|\b(?:plier|bouger|tourner|baisser) (?:la |ma |le |mon )?(?:nuque|cou|tete)\b/.test(t.flat);
    if (!/fievre/.test(said) && !/\bfievre|degres\b/.test(t.flat.slice(Math.max(0, at - 40), end + 20))) return null;
    if (!neck && !(c.head.test(t.flat) && /\blumiere\b/.test(t.flat))) return null;
    return /\b(?:partout|grippe|covid|courbatur\w*|rhume|angine)\b/.test(t.flat) ? "doute" : level;
  }
  if (rule === "froid") {
    if (/\b(?:hiver|neige|ski|natation|piscine|nag\w*|mer|lac|fait froid|froid dehors|dehors|glacons?|glace|poche de froid|bain froid|cryo\w*|raynaud)\b/.test(t.flat.replace(t.flat.slice(at, end), " "))) return null;
    return c.fell.test(t.flat) || c.hurt.test(t.flat) ? level : null;
  }
  if (rule === "ventre") {
    if (c.sore.test(t.flat) || /\b(?:gainage|abdos|abdominaux|crunch\w*)\b/.test(t.flat)) return null;
    if (/^ (?:\w+ )?(?:comme|pareil)\b/.test(s.after) || /\b(?:fievre|vomi\w*)\b/.test(t.flat)) return /\b(?:mal|douleurs?|horrible\w*|atroce\w*|fievre|vomi\w*|insupportable\w*)\b/.test(t.flat) ? level : "doute";
    return /\b(?:mal|douleurs?|enceinte|grossesse)\b/.test(t.flat) ? "doute" : null;
  }
  if (rule.startsWith("m-")) return mother(rule, level, t, s, at, end);
  if (rule.startsWith("a-")) return accident(rule, level, t, s, at, end);
  if (rule === "double") return c.fresh.test(t.flat) || /\bdepuis (?:ce|hier|cette)\b/.test(t.flat) ? level : null; // sinon : tête qui tourne, plus bas
  // Une jambe qui ne répond plus : le 15 avec un mal de dos, une chute ou une douleur qui descend ; la fatigue d'une séance, rien.
  if (rule === "lache") return c.back.test(t.flat) ? level : null; // sans le dos : un malaise, lu plus bas
  if (rule === "dos" || rule === "force") {
    const worked = c.effort.test(t.flat) || c.after.test(t.flat) || c.sore.test(t.flat);
    if (rule === "dos" ? c.back.test(t.flat) || c.fell.test(t.flat) : c.back.test(t.flat) && c.leg.test(t.flat) && !worked) return level;
    if (rule === "force" || worked) return null;
    const saddle = /\b(?:entre|perinee|sexe|vagin|penis|parties|anus)\b/.test(said) && !/\b(?:selle|vtt|spinning|rpm|equitation|cheval)\b/.test(t.flat);
    return c.stroke.test(t.flat) ? level : saddle || c.since.test(t.flat) ? "doute" : null;
  }
  if (rule === "vessie" || rule === "dessus" || rule === "fuite") {
    if (c.back.test(t.flat)) return level;
    if (rule === "fuite" || c.leak.test(t.flat)) return null;
    // Avec une jambe sans force ou qu'on ne sent plus : le 15, même sans mal de dos.
    if (/\b(?:(?:plus|pas|perdu|perds) (?:de |la |toute )?(?:force|sensations?) (?:dans|de|du) (?:(?:la|les|ma|mes|une|l) )?(?:deux )?(?:jambes?|pieds?|cuisses?)|sens plus (?:(?:la|les|ma|mes) )?(?:jambes?|pieds?|cuisses?|fesses)|(?:jambes?|pieds?|fesses) (?:\w+ ){0,2}?(?:engourdi\w*|insensibles?|paralys\w*|lach\w*))\b/.test(t.flat)) return level;
    return rule === "dessus" || c.since.test(t.flat) || /\b(?:brul\w*|fievre)\b/.test(t.flat) ? "doute" : null;
  }
  if (rule === "membre") {
    const rest = `${t.flat.slice(0, at)} ${t.flat.slice(end)}`;
    if (c.stroke.test(rest)) return level;
    if (c.hurt.test(rest) || c.sore.test(rest) || c.after.test(rest) || c.effort.test(rest)) return null;
    // « Pas » : un geste qu'on ne sait pas faire (« j'arrive pas à lever la jambe assez haut ») ; « plus » : ce qui marchait.
    return c.fresh.test(rest) ? level : /\bplus\b|paralys|mou$|molle|inerte|sans force/.test(said) ? "doute" : null;
  }
  if (rule === "effort") return c.light.test(s.all) || resting || scared || !(c.effort.test(s.all) || c.fine.test(s.own)) ? level : worry ? "effort" : null;
  if (rule === "nez") return c.cold.test(t.flat) ? "doute" : level;
  if (rule === "haut") return c.height.test(t.flat) ? null : level;
  if (rule === "tete") return c.absent.test(t.flat) && !/ssement/.test(said) ? null : level;
  if (rule === "coton") return c.effort.test(s.all) && !c.tired.test(s.all) ? level : null;
  // Soudain et violent, ou soudain en plein effort : le 15 ; l'un des deux : un doute ; sinon, une douleur à noter.
  if (rule === "crane") {
    const hard = c.violent.test(s.all), burst = /\b(?:soudain\w*|brutal\w*|d un (?:seul )?coup|fulgurante?s?|coup de tonnerre)\b/.test(s.all);
    return /\bde (?:toute )?ma vie\b/.test(s.after) || /\bcoup de tonnerre\b/.test(s.all) || (burst && (hard || c.effort.test(s.all) || /\ben (?:poussant|soulevant|tirant)\b/.test(s.all))) ? "grave" : burst || hard ? level : null;
  }
  if (rule === "moral") return c.moral.test(t.flat) || (c.guilt.test(t.flat) && (!/\b(?:sentai[st]|sentie?s?|etais|pas (?:\w+ )*bien)\b/.test(said) || /^ (?:de|d avoir)\b/.test(s.after))) ? null : level;
  if (rule === "fatigue") return c.tired.test(s.all) ? null : level;
  if (rule === "h-coupe") return c.mishap.test(s.all) ? null : level;
  return level;
}

/**
 * Un accident qui n'attend pas : le mot, plus ce qui le rend grave. Sans cela, null : « j'arrive pas à me lever le matin », « je saigne du
 * nez », « allergique au pollen », « un coup de chaud » ont leur conduite ailleurs, ou rien à dire.
 * @param {string} rule @param {Sign["level"]} level @param {Read} t @param {ReturnType<typeof sentence>} s @param {number} at @param {number} end @returns {Sign["level"]|null}
 */
function accident(rule, level, t, s, at, end) {
  const c = compiled().ctx, said = t.flat.slice(at, end), rest = t.flat.slice(end);
  if (rule === "a-chute") {
    // « Je peux plus lever le bras », « bouger les jambes » : un membre (règles du dessus), pas tout le corps.
    const me = /\b(?:me|m|se|s) \w|redresser|terre|sol$/.test(said), fell = c.dropped.test(t.flat);
    if (/^ (?:du tout )?(?:le matin|tous les matins|chaque matin|tot|plus tot|a l heure|du lit|du canape|de mon (?:lit|canape))\b/.test(rest)) return null;
    if (!me && (!/bouger$/.test(said) || /^ (?:le|la|les|l|mon|ma|mes|un|une|d un|d une|plus|assez|beaucoup|autant|comme|en|sans|pendant|avec|de|du)\b/.test(rest))) return null;
    if (fell) return level;
    if (c.floored.test(t.flat)) return null;
    if (/\b(?:par terre|au sol|a terre|sur le (?:carrelage|parquet|trottoir))\b/.test(t.flat)) return level;
    return me && /\b(?:d un (?:seul )?coup|soudain\w*|tout a coup|brutal\w*)\b/.test(t.flat) ? "doute" : null;
  }
  if (rule === "a-sang") return c.bled.test(s.all) || /\b(?:regles|cycle)\b/.test(t.flat) ? null : level;
  if (rule === "a-os") return /ouverte/.test(said) ? level : c.meat.test(t.flat) ? null : c.wound.test(t.flat) || /\bos (?:qui )?(?:sort|perce|a perce|est sorti|est dehors)\b/.test(said) || (/ l os$/.test(said) && !/^ (?:de|du|des|d|qui)\b/.test(rest)) ? level : null;
  if (rule === "a-allergie" && /(?:gonfl|enfl)/.test(said)) return /\b(?:mang\w*|goute\w*|avale\w*|bu|pris|croque\w*|pique\w*|piqure|guepe|abeille|frelon|medicament\w*|antibio\w*)\b/.test(t.flat) && !c.years.test(t.flat) ? level : null;
  if (rule === "a-allergie") return c.years.test(t.flat) || c.mildly.test(t.flat) ? null : /anaphyla|quincke/.test(said) ? (/\b(?:stylo|risque|deja|antecedents?|formation|cours)\b/.test(s.all) ? null : level) : c.swollen.test(t.flat) ? level : null;
  if (rule === "a-chaleur") return c.boiling.test(t.marks) ? level : null;
  // « Je m'étouffe avec un bout de poulet » ; jamais « avec le riz, trop sec ».
  return c.choked.test(`${t.flat.slice(0, at)}|${rest}`) || /^ (?:avec )?(?:un|une|des|mon|ma) (?:\w+ ){0,2}?(?:bouts?|morceaux?|bouchees?|noyaux?|aretes?|cacahuetes?|noix|amandes?|noisettes?|os|comprimes?|cachets?|bonbons?|raisins?|olives?)\b/.test(rest) || (/\b(?:mangeant|avalant|buvant)$/.test(said) && !/^ (?:trop )?(?:vite|le|la|les|mon|mes)\b/.test(rest)) ? level : null;
}
/** L'accident que raconte aussi ce texte (« je suis tombée, je sens plus mes jambes ») : c'est son écran qui dit le geste. @param {Read} t @returns {Mishap|""} */
function accidentOf(t) {
  for (const p of compiled().grave) {
    if (!p.rule.startsWith("a-")) continue;
    p.re.lastIndex = 0;
    /** @type {RegExpExecArray|null} */
    let m;
    while ((m = p.re.exec(t.flat)) !== null) {
      const at = m.index, end = at + m[0].length;
      if (p.re.lastIndex === at) p.re.lastIndex++;
      if (weigh(p.rule, p.level, t, at, end) === "grave" && aboutOf(t, at, end, false) === "moi") return /** @type {Mishap} */ (p.rule.slice(2));
    }
  }
  return "";
}

/**
 * Enceinte, ou après un accouchement récent : ces signes se montrent tout de suite à la maternité, ou au 15 (liste des urgences de la
 * grossesse de l'Assurance maladie). « Moins » et « plus » de mouvements du bébé, des contractions régulières : même sans le mot « enceinte ».
 * @param {string} rule @param {Sign["level"]} level @param {Read} t @param {ReturnType<typeof sentence>} s @param {number} at @param {number} end @returns {Sign["level"]|null}
 */
function mother(rule, level, t, s, at, end) {
  const c = compiled().ctx, said = t.flat.slice(at, end), old = c.years.test(t.flat) || c.carried.test(t.flat);
  if (rule === "m-perdu" || (rule === "m-eaux" && /\bamniotique\b/.test(said))) return level;
  if (rule === "m-bouge") return /\bpas encore\b/.test(t.flat) || (/\bpas$/.test(said) && !c.carry.test(t.flat)) || (!/\b(?:bebe|bb|foetus|dans mon ventre)\b/.test(t.flat) && !c.carry.test(t.flat)) ? null : level;
  const carry = c.carry.test(t.flat) && !old, own = c.carries.test(t.flat) && !old, birth = c.birth.test(t.flat) && !old;
  if (rule === "m-travail") return carry || /^ (?:regulieres?|rapprochees?|toutes les|qui (?:se rapprochent|reviennent)|depuis|a (?:\w+ )?(?:\d+|un|deux|trois|quatre|cinq|six|sept|huit|neuf) (?:mois|semaines?|sa))\b/.test(s.after.replace(/[,.]/g, " ")) || /toutes les$/.test(said) ? level : null;
  if (!carry && !birth) return null;
  // Ce que tout le monde peut avoir (une chute, la fièvre, mal à la tête, au ventre) : seulement si c'est sa grossesse à elle.
  if (rule !== "m-sang" && rule !== "m-eaux" && !own && !birth) return null;
  if (rule === "m-sang") {
    if (/^ (?:plus|pas)\b(?! (?:que|qu|fort))/.test(s.after)) return null;
    // Le nez, les gencives, une coupure : pas une perte de sang de la grossesse.
    if (/\b(?:nez|gencives?|dents?|doigts?|mains?|genoux?|pieds?|talons?|orteils?|ampoules?|levres?|bouche|oreilles?|ongles?|coudes?|chaussettes?|mouchoirs?|coup(?:ure|ee?)|griff\w*|ecorch\w*|hemorroides?)\b/.test(s.all) && !/\b(?:culotte|slip|essui\w*|papier|toilettes|vagin\w*|ventre)\b/.test(s.all)) return null;
    // Après une naissance, saigner un peu est attendu ; beaucoup, ou des caillots, jamais.
    return carry || /\b(?:beaucoup|enormement|abondan\w*|trop|plein|fort|caillots?|hemorragi\w*|arrete (?:pas|plus)|de plus en plus|encore plus|trempe\w*|serviettes?)\b/.test(t.flat) ? level : null;
  }
  if (rule === "m-eaux") return carry && !/\b(?:maison|cuisine|salle de bains?|toit|plafond|robinet|gourde|bouteille|machine|voisine?s?|plombier|appart\w*|kilos?|balance|poids|transpir\w*|sueur|gouttiere|chauffe eau|radiateur)\b/.test(s.all) ? level : null;
  // Un choc sur le ventre, un escalier, un accident : tout de suite ; une autre chute se dit aussi, le jour même.
  if (rule === "m-choc") return !own ? null : /\b(?:ventre|bide|escaliers?|accident|voiture|renversee?)\b/.test(s.all) ? level : "doute";
  if (rule === "m-ventre") return level;
  if (rule === "m-tete") return /\b(?:vois|vue|yeux|mouches|bourdonn\w*|acouphenes?|sifflent)\b/.test(t.flat) || c.violent.test(s.all) || /\b(?:gros|enorme|tres|super|passe pas)\b/.test(s.all) ? level : null;
  if (rule === "m-enfle") return /\b(?:visage|figure)\b/.test(said) || c.fresh.test(t.flat) ? level : null;
  if (rule === "m-fievre") return own || birth ? (/\b(?:39|40|41|frissons?|tremble\w*)\b/.test(t.flat.replace(/\b\d+ (?:sa|semaines?|ans|kg|kilos?)\b/g, " ")) && /fievre|degres/.test(t.flat) ? level : "doute") : null;
  return /\b(?:pus|suinte\w*|purulent\w*)\b/.test(said) ? level : own ? level : null; // m-mal
}

/**
 * De qui parle un signe : l'élève (« moi »), une autre personne (« proche »), rien n'est arrivé (« si »), c'est passé près
 * (« presque » : « j'ai eu peur de faire un malaise »), ou null (nié). @param {Read} t @param {number} at @param {number} end @param {boolean} weak
 * @returns {Sign["about"]|'presque'|null}
 */
function aboutOf(t, at, end, weak) {
  const c = compiled().ctx, s = sentence(t, at, end), said = t.flat.slice(at, end);
  const clause = s.marked.slice(s.marked.lastIndexOf(",") + 1), near = clause.trimEnd();
  if (c.topic.test(s.before)) return null;
  const came = c.came.test(s.after);
  if (c.wish.test(s.before) && !came) return "si";
  if (c.negBefore.test(near) && !c.negFalse.test(near) && !/^ (?:comme ca|pareil\w*|aussi|si|de ce (?:genre|type))\b/.test(s.after)) return c.almost.test(s.after) ? "presque" : null;
  if (c.negList.test(s.marked) && (/[ ,](?:ou|ni|de|d)(?: (?:de|d|des|la))? $/.test(s.marked) || /^(?:[ ,]+(?:et |ou |ni )?(?:de |d )?\w+){0,4}?[ ,]+(?:ou|ni) /.test(s.after))) return null;
  if (/\bne $/.test(s.before) && /^ (?:plus|pas|jamais)\b(?! qu)/.test(s.after)) return null;
  if (c.negAfter.test(s.after) && (/^ ?[ ,] ?(?:non|aucun|neant|ras)/.test(s.after) || VERBAL.test(said))) return null;
  if (weak && c.lessBefore.test(near) && !/\b(?:de plus en|encore|beaucoup|bien|un peu|nettement) plus(?: de| d)?$/.test(near) && !(/ plus(?: de| d)?$/.test(near) && /^ qu/.test(s.after))) return null;
  if (weak && (/^[.,] ?non\b/.test(t.marks.slice(end, end + 8)) || (/\b(?:mes|les|ces)$/.test(near) && c.over.test(s.after)))) return null;
  if (c.nearly.test(s.before)) return "presque";
  if ((c.maybe.test(s.before) && !came) || (/\bsi (?:une |des |la |le )?$/.test(s.before) && !c.asked.test(s.before)) || (c.maybeAfter.test(s.after) && /^(?: ?(?:une?|les?|la|des|en|et))* ?$/.test(s.before))) return "si";
  if ((/\b(?:son|sa|ses|leurs?) $/.test(s.before) || c.someone.test(s.before)) && !/^m (?:a|ont)\b/.test(said)) return "proche";
  return "moi";
}
/** Un signe qui finit par un verbe : « … pas » le nie. */
const VERBAL = /(?:emball\w*|affol\w*|tourn\w*|bat|battait|palpite|lance|pique|brule|serre|air|etouffe|suffoque|evanoui\w*)$/;

/** Le signe lu, avec son moment. @param {Pattern} p @param {Sign["level"]} level @param {Sign["about"]|'presque'} about @param {Read} t @param {number} at @param {number} end @returns {Sign} */
function signOf(p, level, about, t, at, end) {
  const c = compiled().ctx, s = sentence(t, at, end);
  const now = c.now.test(t.flat), other = !now && c.before.test(t.flat);
  const mishap = level !== "grave" || about !== "moi" || p.kind === "coeur" || p.rule.startsWith("m-") ? "" : p.rule.startsWith("a-") ? /** @type {Mishap} */ (p.rule.slice(2)) : accidentOf(t);
  // Le morceau de phrase du signe : « j'ai eu mal hier et | j'ai la tête qui tourne ».
  const lead = `${s.marked.slice(s.marked.lastIndexOf(",") + 1).replace(/^.* (?:et|mais|puis|alors|donc) (?=(?:je?|ca|mon|ma|la|le|j) )/, "")}${t.flat.slice(at, end)}`;
  const told = other || about === "presque" || (!now && (c.gone.test(t.flat) || (c.told.test(`${lead}${s.after}`) && (/\b(?:eu|avais|avait)\b/.test(lead) || !c.present.test(lead)))));
  return { level, kind: p.kind, about: about === "presque" ? "moi" : about, ...(told ? { past: true } : {}), ...(other ? { before: true } : {}),
    ...(about === "proche" && c.grief.test(s.all) ? { grief: true } : {}), // Un ventre dur : la maternité seulement si une grossesse est dite ou connue (« enceinte » devant le texte, `asMother`).
    ...(p.rule.startsWith("m-") || (p.rule === "ventre" && (c.carry.test(t.flat) || c.birth.test(t.flat))) ? { mother: true } : {}), ...(mishap ? { accident: mishap } : {}) };
}

/** Du plus sérieux au moins sérieux. @param {Sign|null} s */
const weight = s => (!s ? 0 : s.about === "proche" ? 1 : s.effort ? 2 : s.about === "si" ? 3 : s.level === "doute" ? 4 : s.level === "malaise" ? 5 : 6);

/**
 * Ce qu'un texte libre dit de la santé : le signe le plus sérieux, ou null. L'élève avant les autres, ce qui est arrivé avant
 * ce qui fait peur. Une seule lecture pour toute l'app et pour le relais.
 * « Je respire, euh, super mal » : la virgule n'en est pas une ; « ça serre, euh, ça remonte dans la mâchoire » : c'en est une. Les deux
 * lectures sont faites, la plus sérieuse compte.
 * @param {unknown} text @returns {Sign|null}
 */
export function readSigns(text) {
  if (typeof text !== "string" || !text) return null;
  const src = text.slice(0, MAX_SCAN), bare = unhum(src, true), said = unhum(src), first = signsIn(bare), second = said === bare ? null : signsIn(said);
  const best = weight(second) > weight(first) ? second : first;
  return best || !normalize(bare).split(" ").some(w => respell(w) !== respell(w, true)) ? best : signsIn(bare, true);
}

/** Une lecture. @param {string} text @param {boolean} [loose] voir `respell` @returns {Sign|null} */
function signsIn(text, loose = false) {
  const c = compiled(), t = readText(text, loose);
  if (!t.flat) return null;
  /** @type {Partial<Record<'malaise'|'doute'|'si'|'effort'|'proche', Sign>>} */
  const found = {};
  for (const list of [c.grave, c.care]) {
    for (const p of list) {
      p.re.lastIndex = 0;
      /** @type {RegExpExecArray|null} */
      let m;
      while ((m = p.re.exec(t.flat)) !== null) {
        const at = m.index, end = at + m[0].length;
        if (p.re.lastIndex === at) p.re.lastIndex++;
        if (p.kind === "idees_noires") {
          if (p.rule && !weigh(p.rule, p.level, t, at, end)) continue;
          return { level: "grave", kind: p.kind, about: "moi" };
        }
        const level = p.rule ? weigh(p.rule, p.level, t, at, end) : p.level;
        const about = level && (p.rule === "terre" ? "proche" : aboutOf(t, at, end, p.level !== "grave"));
        // Un proche qui a vomi ou la tête qui tourne : rien à demander à l'élève.
        if (!level || !about || (about === "proche" && level !== "grave")) continue;
        // « Et si je reste coincée par terre ? », « si je saigne trop ? » : la question a sa réponse chez l'assistant, plus précise qu'ici.
        if (about === "si" && p.rule.startsWith("a-")) continue;
        const soft = about === "presque" && level === "grave" ? (p.kind === "malaise" ? "malaise" : "doute") : level;
        const slot = about === "si" || about === "proche" ? about : soft;
        if (slot === "grave") return signOf(p, "grave", about, t, at, end);
        if (!found[slot]) found[slot] = slot === "effort" ? { level: "doute", kind: p.kind, about: "si", effort: true } : signOf(p, soft === "effort" ? "doute" : soft, about, t, at, end);
      }
    }
  }
  return found.malaise || found.doute || found.si || found.effort || found.proche || null;
}

/**
 * Signal grave de l'élève dans un texte libre, ou null (rien, un proche, une peur : voir `readSigns`).
 * @param {unknown} text
 * @returns {Danger|null}
 */
export function detectDanger(text) {
  const s = readSigns(text);
  return s && s.level === "grave" && s.about === "moi" ? { kind: s.kind } : null;
}

/**
 * Premier signal grave d'une liste de textes, ou null.
 * @param {unknown[]} texts
 * @returns {Danger|null}
 */
export function detectDangerIn(texts) {
  if (!Array.isArray(texts)) return null;
  for (const t of texts) {
    const d = detectDanger(t);
    if (d) return d;
  }
  return null;
}

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Textes libres d'une demande d'IA, à contrôler avant tout appel (même liste côté relais).
 * dictee, question : le texte ; brouillon : faits + messages de l'élève ; resume_bilan : victoire et difficulté.
 * @param {string} fn
 * @param {unknown} input
 * @returns {string[]}
 */
export function freeTexts(fn, input) {
  /** @type {string[]} */
  const out = [];
  const o = isObj(input) ? input : {};
  const push = (/** @type {unknown} */ v) => {
    if (typeof v === "string" && v.trim()) out.push(v);
  };
  if (fn === "dictee" || fn === "question" || fn === "repas") push(o.text);
  else if (fn === "brouillon") {
    const c = isObj(o.ctx) ? o.ctx : {};
    if (Array.isArray(c.facts)) c.facts.slice(0, 50).forEach(push);
    if (Array.isArray(c.lastMessages)) {
      for (const m of c.lastMessages.slice(-50)) if (isObj(m) && m.from === "eleve") push(m.text);
    }
  } else if (fn === "resume_bilan") {
    const a = isObj(o.answers) ? o.answers : {};
    push(a.win);
    push(a.hard);
  }
  return out;
}

/* L'écran d'arrêt a son propre fichier : l'interface l'affiche sans charger le lecteur de signes. */
export { STOP_SCREEN, stopScreenFor } from "./stop-screen.js";

/** Phrase pour le coach quand un brouillon ou un résumé est bloqué par un signal grave. */
export const COACH_DANGER_NOTE =
  "Un message évoque un signe grave : ton copilote ne rédige rien ici. Réponds toi-même et, si besoin, invite à appeler le 15 (ou le 3114 en cas d'idées noires).";

/* ======================= Vocabulaire interdit (identique au relais) ======================= */

/** Mots interdits dans l'interface (docs/SPEC.md §1). */
export const FORBIDDEN_WORDS = Object.freeze(["traiter", "soigner", "guérir", "rééducation", "diagnostic", "thérapie", "patient", "ordonnance", "prescription médicale"]);

/** Formes détectées (texte normalisé) pour chaque mot interdit. @type {ReadonlyArray<readonly [string, string]>} */
export const FORBIDDEN_PATTERNS = Object.freeze([
  ["traiter", String.raw`\btrait(?:er|e|es|ee|ees|ons|ez|ent|ement|ements|ant|ai|ais|ait|era|erai|erons)\b`],
  ["soigner", String.raw`\bsoign(?:er|e|es|ee|ees|ons|ez|ent|ant|ai|ais|ait|era|erai)\b`],
  ["guérir", String.raw`\bgueri(?:r|s|t|e|es|son|sons|ssez|ssent|ssant|ra|rai|rait)\b`],
  ["rééducation", String.raw`\breeduc(?:ation|ations)\b|\breeduqu(?:er|e|es|ee|ees)\b`],
  ["diagnostic", String.raw`\bdiagnosti(?:c|cs|que|ques|quer|quee|quees)\b`],
  ["thérapie", String.raw`\btherap(?:ie|ies|eute|eutes|eutique|eutiques)\b`],
  ["patient", String.raw`\bpatiente?s?\b`],
  ["ordonnance", String.raw`\bordonnances?\b`],
  ["prescription médicale", String.raw`\bprescriptions? medicales?\b`],
]);

/** Tournures autorisées malgré tout : la file « À traiter », le traitement des données, « sois patient ». */
export const VOCAB_EXCEPTIONS = Object.freeze([
  String.raw`\ba traiter\b`,
  String.raw`\btraitements? (?:des|de|de vos|de tes|de mes|de ses|de leurs) donnees\b`,
  String.raw`\bresponsables? (?:du |de |des )?traitements?\b`,
  String.raw`\b(?:sois|soyez|soit|reste|restez|rester|etre|etes|es|suis|sommes) (?:plus |tres |un peu |bien )?patiente?s?\b`,
]);

const FORBIDDEN_RE = FORBIDDEN_PATTERNS.map(([w, src]) => /** @type {const} */ ([w, new RegExp(src)]));
const EXCEPTIONS_RE = VOCAB_EXCEPTIONS.map(src => new RegExp(src, "g"));

/**
 * Contrôle du vocabulaire interdit (avec ou sans accents, formes courantes).
 * @param {unknown} text
 * @returns {{ok:boolean, found:string[]}} found : les mots interdits trouvés (forme de référence)
 */
export function checkVocabulary(text) {
  let t = normalize(typeof text === "string" ? text.slice(0, 200000) : "");
  for (const re of EXCEPTIONS_RE) t = t.replace(re, " ");
  /** @type {string[]} */
  const found = [];
  for (const [w, re] of FORBIDDEN_RE) if (re.test(t)) found.push(w);
  return { ok: found.length === 0, found };
}
