// @ts-check
/**
 * Un accident dit avec ses mots (« un haltère m'est tombé sur le pied », « je me suis ouvert la main », « je fais une hypo ») : lequel, le
 * bon geste, et ce qui doit faire appeler. Les plus graves (par terre sans pouvoir se relever, du sang qui ne s'arrête pas, un os qu'on
 * voit, une allergie qui gonfle…) ouvrent leur écran d'arrêt : safety.js, règles « a- », et stop-screen.js. Ici, tous les autres.
 * Le sien, et récent : ni « mon frère s'est cassé le bras », ni « cassé il y a deux ans », ni « déjà plâtré », ni une peur.
 * Des textes fixes, d'après des consignes publiques de premiers secours (src/ai/README.md) ; jamais un avis médical. Pur.
 */

/** @typedef {'tete'|'crane'|'nez'|'coupe'|'ecrase'|'os'|'oeil'|'cou'|'barre'|'brulure'|'allergie'|'hypo'|'chaleur'|'panique'|'chute'|'boule'} Accident */
/** `before` : un autre moment, dit (« ce matin », « samedi ») ; `harm` : un geste qui peut être voulu. @typedef {{ id: Accident, before?: true, harm?: true }} AccidentRead */

const NB = "\u00a0", r = String.raw;
/** @param {string[]} l */
const any = (...l) => new RegExp(l.join("|"));

/* ═══════════════════════ Lire ═══════════════════════ */

const W = r`(?:[\w'-]+ )`;
/** Entre « je me suis » et le verbe ; jamais « presque », ni « pas ». */
const ADV = r`(?:(?:bien|un peu|vraiment|tres|trop|super|encore|surement|peut-etre|probablement|carrement|legerement|profondement|grave|aussi|juste|salement|mechamment|completement|hier|ce matin|tout a l'heure|ce soir) )*`;
const MY = r`(?:(?:le|la|les|mon|ma|mes|un|une|deux|au|aux|a la|sur|dans|contre|bout du|bout d'un|bout de|cote du|petit|gros|grand|haut du|bas du|bas de|haut de|dessus du|dessous du|plat du|milieu du|coin de) |l'|a l'|d')*`;
const HAND_FOOT = r`(?:doigts?|mains?|paumes?|pouces?|index|auriculaire|annulaire|majeur|pieds?|orteils?|talons?)`;
const LIMB = r`(?:avant-bras|bras|coudes?|poignets?|jambes?|cuisses?|genoux?|rotules?|mollets?|tibias?|chevilles?|epaules?|hanches?|clavicules?|cotes?)`;
const PART = `(?:${HAND_FOOT}|${LIMB})`;
const FACE = r`(?:arcade|front|menton|cuir chevelu|crane|tete|tempe)`;
const SKIN = r`(?:${HAND_FOOT}|${LIMB}|ventre|fesses?|levres?|joues?|oreilles?)`;
const SKULL = r`(?:tete|crane|front|tempe|visage|figure|gueule|machoire|menton|arcade|pommette|nez)`;
const LOAD = r`(?:halteres?|(?:barres?|disques?|poids|plaques?|charge)(?! (?:proteinee?|cerealiere|chocolat))|kettle ?-?bells?|rondelles?|medecine-? ?ball|med ?ball|machine|banc|rack|poulie|elastiques?|bandes? (?:elastiques?|de resistance)|balle|ballon|porte|step|box|poignee|cable)`;
/** Ce qui heurte. */
const HIT = `(?:${LOAD}|(?:gros |petit |bon |mauvais |sacre |violent )?(?:coups?|choc)(?! (?:de soleil|de chaud|de froid|de vent))|coude|genou|poing|pied|main|raquette|volant|branche|etagere|placard|mur|poteau|plafond|pot|caillou)`;
/** « … est tombé » : l'auxiliaire compte ; sans lui, « la barre tombe » n'est qu'une crainte. */
const HAS = r`(?:qui )?(?:m'est|s'est|est|m'a|m'ont|se sont|me sont|sont|a|m'avait|m'etait) `;
const FELL_ON = r`(?:re)?(?:tombee?s?|atterrie?s?|descendue?s?|redescendue?s?|retombee?s?|revenue?s?|arrivee?s?|lachee?s?|glissee?s?|roulee?s?|cognee?s?|tapee?s?|frappee?s?|heurtee?s?|touchee?s?|ecrasee?s?|passee?s?|partie?s?|rebondie?s?|claquee?s?)`;
const PILE = r`(?:(?:direct|directement|en plein|en pleine|pile|dessus|fort|violemment|un peu|tout|coincee?|bloquee?|dans|sur|a|contre|d'un coup) )*`;

/** L'accident, dans l'ordre : ce qui se montre d'abord. @type {[Accident, RegExp, RegExp?][]} */
const READ = [
  ["oeil", any(r`\b(?:pris|prise|recue?|mangee?|mis|mise|enfonce|rentre|revenue?|arrivee?|tombee?|claquee?|touchee?|tapee?|cognee?|atterrie?) ${W}{0,6}?(?:dans|sur|en plein dans|contre) (?:l'|mon |ma |les |mes )(?:oeil|yeux|paupiere|globe)\b`,
    r`\b(?:${LOAD}|volant|doigt|ongle|coude|poing|coups?|branche) ${W}{0,4}?(?:dans|sur|a) (?:l'|mon |les )(?:oeil|yeux)\b`,
    r`\boeil (?:(?:qui|est|tout|completement|super|tres|droit|gauche|au) )*(?:creve|perce|poche|beurre noir|rempli de sang|plein de sang)\b`),
    /\b(?:(?:m'as|m'a|lui ai|t'ai) tape|poussieres?|sueur|transpir\w*|savon|shampoo?ings?|gel|creme|cils?|sable|soleil|lentilles?|maquill\w*|mascara|moucherons?|moustiques?|insecte|eau|chlore|citron|piment|fumee|lumiere|ecran|gouttes?|collyre|paillettes?|(?:te|se|me) (?:mets|met|fourres?)|doigt dans l'oeil si)\b/],
  ["crane", any(r`\b(?:me suis|j'ai) ${ADV}(?:ouvert|ouverte|fendue?|entaillee?|coupee?|eclatee?) ${MY}${FACE}\b`,
    r`\b${FACE} (?:(?:qui|est|s'est|me|a|il|elle|ca|en) )*(?:ouverte?|fendue?|saign\w*|sang)\b`, r`\bsaign\w* ${W}{0,3}?(?:de|du|a|au|sur) (?:la |le |l')?${FACE}\b`),
    /\b(?:boutons?|croutes?|gencives?|dents?|esprit|idees?|propositions?|critiques?|suggestions?)\b/],
  ["nez", any(r`\b(?:je |j'ai |me )?saign\w* ${W}{0,3}?(?:du|par le|de mon) nez\b`, r`\bnez (?:(?:qui|me|s'est|mis|a|il|se|met|n'arrete pas de|arrete pas de|encore|toujours|souvent) )*saign\w*`, r`\bsang ${W}{0,4}?(?:du|par le|de mon|dans le|au) nez\b`)],
  ["tete", any(r`\b${LOAD} ${W}{0,3}?${HAS}${FELL_ON} ${PILE}(?:la |le |ma |mon |l')?${SKULL}\b`,
    r`\b(?:j'ai|me suis) ${ADV}(?:pris|prise|recue?s?|mangee?) (?:l'|(?:un|une|le|la|les|des|mon|ma|son|sa|deux) )?${W}{0,2}?${HIT}(?: [\w'-]+){0,4}? (?:sur|dans|contre|en plein|en pleine) (?:le |la |ma |mon |l')?${SKULL}\b`,
    r`\b(?:me suis|j'ai) ${ADV}(?:re)?(?:cogn|tap|heurt|fracass|explos|eclat|claqu)ee? ${W}{0,3}?(?:le |la |ma |mon |l'|au |a la |contre le |dans le )${SKULL}\b`,
    r`\btombee? (?:direct |directement |en plein |pile |un peu )?sur (?:la |le |ma |mon )(?:tete|crane|front|visage|menton|nez|machoire)\b`,
    r`\b(?:coups?|choc) (?:(?!de tete\b)[\w'-]+ ){0,3}?(?:sur|a|dans|contre|en plein) (?:la |le |ma |mon |l')?${SKULL}\b`,
    r`\bbosse ${W}{0,2}?(?:sur|a|au|derriere) (?:la |le |ma |mon |l')?(?:tete|crane|front|tempe|arcade)\b`, r`\b(?:traumatisme|trauma) cranien\b|\bcommotion\w*\b`),
    /\b(?:coups? de (?:soleil|chaud|froid|vent|tete)|(?:remarque|reflexion|vent|claque|gifle|critique|verite|annees?|ans|kilos?|rateau) (?:[\w'-]+ ){0,3}(?:dans|en pleine?) (?:la )?(?:figure|gueule|tete)|prise? de tete|crampe)\b/],
  ["cou", any(r`\b${LOAD} ${W}{0,3}?${HAS}(?:${FELL_ON}|restee?|coincee?|bloquee?|appuyee?) ${PILE}(?:la |le |ma |mon )?(?:cou|gorge|trachee|pomme d'adam|nuque)\b`,
    r`\b(?:j'ai|me suis) ${ADV}(?:pris|prise|recue?|mangee?) (?:l'|(?:un|une|le|la|mon|ma) )?${W}{0,2}?${HIT}(?: [\w'-]+){0,3}? (?:sur|dans|contre|en plein dans) (?:la |le |ma |mon )?(?:cou|gorge|trachee|pomme d'adam|nuque)\b`),
    /\b(?:clim\w*|courant d'air|froid)\b/],
  ["barre", any(r`\b(?:(?:me suis|suis|j'etais|etais) ${W}{0,3}?(?:retrouvee? |restee? )?|j'ai fini )(?:coincee?|bloquee?|ecrasee?) (?:toute seule |tout seul )?(?:sous|par) (?:l'|(?:la|une?|le|mon|ma|les|mes) )?${LOAD}`,
    r`\b${LOAD} ${W}{0,3}?${HAS}(?:${FELL_ON}|restee?|coincee?|bloquee?) ${PILE}(?:la |le |ma |mon |les |mes )?(?:poitrine|torse|thorax|sternum|cotes|cage thoracique|ventre|bide|seins?|moi)\b`,
    r`\b(?:barre|haltere) (?:etait |est |restee? |coincee? |bloquee? )+(?:sur|contre) (?:la poitrine|ma poitrine|le torse|mon torse|le ventre|moi)\b`,
    // « Je suis restée coincée au développé » ; « bloquée au développé à 40 kg depuis un mois », c'est une charge qui ne monte plus.
    r`\b(?:restee?|retrouvee?) (?:coincee?|bloquee?) (?:au|en|pendant (?:le|mon)|sur le) (?:developpe|bench|dc|squat)\b(?!.*\b(?:kg|kilos?|depuis|palier|stagn\w*|plateau)\b)`)],
  ["ecrase", any(r`\b${LOAD} ${W}{0,3}?${HAS}${FELL_ON} ${PILE}${MY}(?:${PART}|dos)\b`,
    r`\b(?:j'ai|me suis) ${ADV}(?:(?:fait|laisse) (?:tomber|echapper|glisser)|lache|echappe) ${W}{0,5}?sur ${MY}${PART}\b`,
    r`\b(?:j'ai|me suis) ${ADV}(?:pris|prise|recue?|mangee?) (?:l'|(?:un|une|le|la|mon|ma|deux) )?${W}{0,2}?${LOAD}(?: [\w'-]+){0,3}? (?:sur|dans|contre) ${MY}${PART}\b`,
    r`\b${HAND_FOOT} (?:(?:est|sont|s'est|se sont|reste|restee?|qui|droite?|gauche|tout|toute|completement|encore|super|toujours|a ete|etait) )*(?:coincee?s?|ecrasee?s?|broyee?s?|pincee?s?|ecrabouillee?s?|en bouillie)\b`,
    r`\bme suis ${ADV}(?:ecrasee?|broyee?|pincee?|coincee?|ecrabouillee?) ${MY}(?:peau|${HAND_FOOT})\b`, r`\bongle (?:${W}{0,2}?)?(?:arrachee?|decollee?|tout noir)\b`),
    /\b(?:planning|bouchons|embouteillages|engrenage|chaussures? (?:trop|petite|serr)|baskets? (?:trop|qui|neuves)|pieds? sur terre)\b/],
  ["os", any(r`\b(?:me suis|m'etre|j'ai du me|j'ai) ${ADV}(?:re)?(?:cassee?|fracturee?|felee?|luxee?|deboitee?|demise?|brisee?|disloquee?) (?:l'|(?:le|la|mon|ma|un|une|deux) |(?:les|mes) (?!bras|jambes|epaules|cuisses|genoux|pieds))?(?:petit |gros |bout du |deuxieme )?(?:${PART}|perone|femur|bassin|coccyx|nez|machoire|omoplate|phalange|os)\b`,
    r`\b(?:mon|ma|mes|le|la|l') ?(?:${PART}|perone|coccyx|nez|machoire) (?:(?:droite?|gauche|est|s'est|sont|a l'air|m'a l'air|semble|encore|completement|tout|toute|surement|peut-etre|probablement|doit etre) )*(?:re)?(?:cassee?s?|fracturee?s?|luxee?s?|deboitee?s?|demise?s?|brisee?s?|felee?s?|disloquee?s?)\b`,
    r`\b(?:epaule|rotule|coude|doigt|pouce|hanche|machoire) (?:(?:droite?|gauche|qui|est|s'est|m'est|encore|carrement|toute?) )*(?:re)?(?:sortie?|deboitee?|partie?|demise?|luxee?)\b(?! (?:en (?:avant|arriere)|trop|du cadre|sur))`,
    r`\bme suis ${ADV}(?:cassee?|petee?|brisee?) (?:un truc|quelque chose)\b`, r`\b(?:suis|j'ai) ${ADV}tombee? .*\b(?:peux|arrive|arrivais) (?:meme )?(?:plus|pas) (?:a )?(?:le |la |les |l'|m'en )(?:bouger|lever|plier|tendre|poser|tourner|servir|appuyer)\b`,
    r`\b(?:poignet|bras|avant-bras|doigt|pouce|orteil|cheville|jambe|coude|epaule|genou) (?:(?:droite?|gauche|est|tout|toute|completement|qui|il|elle|gonflee?|et) )*(?:deformee?|de travers|tout tordu|toute tordue)\b`, r`\b(?:suis|j'ai) ${ADV}tombee? .*\b(?:poignet|bras|avant-bras|doigt|pouce|orteil|cheville|jambe|coude|epaule|genou)\b.*\b(?:tordue?|deformee?|de travers)\b`, r`\b(?:j'ai|c'est|crois que c'est) (?:surement |peut-etre |probablement )?une (?:petite |belle |grosse )?(?:fracture|luxation)\b`),
    /\b(?:platr\w*|attelles?|radios?|irm|scanner|operee?s?|operation|chirurg\w*|broches?|consolid\w*|(?:vue?|vois|consulte\w*|allee?|passee?|sortie? des) (?:[\w'-]+ ){0,3}(?:medecin|docteur|kine|osteo\w*|urgences|hopital)|medecin (?:a|m'a|dit)|la tete a)\b/],
  ["brulure", any(r`\bme suis ${ADV}(?:brulee?|ebouillantee?|cramee?)(?! (?:des |les |mes |plus |beaucoup |trop )?(?:calories?|kcal|ailes|etapes|ponts|langue|palais|cuisses|muscles|au soleil|avec le soleil|en bronzant|au travail|a la tache|\d))\b`,
    r`\bbrulures? ${W}{0,3}?(?:a la main|au (?:doigt|bras|pied|ventre)|avec (?:de |l'|le |la |une? )?(?:eau|four|plaque|fer|huile|cafe|the)|d'huile|au (?:2e|deuxieme|second|premier|3e|troisieme) degre)\b`,
    r`\b(?:(?:eau|huile|cafe|the|soupe) (?:bouillante?|brulante?|chaude?)|fer a (?:repasser|lisser)|plaque (?:de cuisson|chaude)) ${W}{0,4}?sur (?:l'|(?:le|la|les|mon|ma|mes) )?${SKIN}\b`),
    /\b(?:estomac|soleil|muscles?|calories|poitrine|urin\w*|pipi|pisser|gorge)\b/],
  ["coupe", any(r`\bme suis ${ADV}(?:coupee?|entaillee?|ouverte?|tailladee?|tranchee?|arrachee?|ecorchee?|eraflee?|rapee?) ${MY}(?:morceau de |peau (?:du |de la |des )?)?(?:peau|${SKIN})\b`,
    r`\bj'ai ${ADV}(?:coupe|entaille|ecorche|erafle|arrache) (?:un peu )?(?:le |la |mon |ma |un |une |l')(?:petit |gros |bout du |bout d'un )?${SKIN}\b`,
    r`\bme suis ${ADV}(?:coupee?|entaillee?)(?= ?(?:$|[,.;!?]| et | mais | ca ))`, r`\bme suis ${ADV}(?:coupee?|entaillee?) (?:avec|sur|contre|au|en (?:cuisinant|epluchant|bricolant|coupant|ouvrant|faisant|voulant|tombant))\b`,
    r`\b(?:plaie|entaille|coupure)s? ${W}{0,4}?${SKIN}\b`, r`\b(?:mon |ma |mes |le |la |l')${SKIN} (?:(?:droite?|gauche|qui|me|n'arrete pas de|arrete pas de|s'est mis a|il|elle|ca) )*saign\w*`,
    r`\b(?:je |j'ai |me )?saign\w* ${W}{0,3}?(?:du |des |de la |au |aux |a la |de l'|a l'|de mon |de ma |de mes |les )(?:deux )?(?!oreilles?\b)${SKIN}\b`, r`\bca saigne (?:vraiment |tres |trop |super )?(?:beaucoup|fort)\b`, r`^(?:aie,? |oups,? |zut,? |et |mince,? )?ca saigne(?: (?:encore|toujours|un peu))?[ .!?]*$`, r`\b${SKIN} (?:(?:droite?|gauche|est|sont|toute?s?|completement) )*(?:en sang|pleine?s? de sang)\b`),
    /\b(?:regles|cycle|serviettes?|tampons?|enceinte|grossesse|gencives?|dents?|hemorro\w*|selles|toilettes|boutons?|moustiques?|croutes?|ras(?:ee?|ant|er)|epil\w*|ampoules?|cuticules?|gerc\w*|crevass\w*|ongles?|cheveux|frange|du monde|des autres|le souffle|l'appetit|la faim|parole|internet|electricite|courant|reseau|wifi|a (?:toi|lui|elle|eux)|prise? de sang|piqure)\b/],
  ["allergie", any(r`\ballergi\w* (?:a|au|aux) ${W}{0,12}?(?:mangee?|avalee?|goutee?|bu|pris|croquee?)\b`, r`\b(?:mange|avale|goute|bu|pris|croque) ${W}{0,10}?(?:j'y |je )?suis allergique\b`,
    r`\b(?:fais|fait|refais|en pleine|debut de) (?:une |d'une )?(?:grosse |petite |enorme |belle |sorte de )?(?:reaction )?allergi(?:e|que)\b(?! (?:a|au|aux) )`,
    r`\burticaire\b`, r`\b(?:plaques?|boutons?) (?:rouges? )?${W}{0,2}?(?:partout|sur tout le corps)\b(?=.*\b(?:mange|bu|pris|depuis|d'un coup|apres|gratt\w*|soudain)\b)|\b(?:mange|bu|pris|d'un coup|apres)\b.*\b(?:plaques?|boutons?) (?:rouges? )?${W}{0,2}?(?:partout|sur tout le corps)\b`),
    /\b(?:nez|pollens?|foin|rhume|saison\w*|printemps|poussieres?|acariens?|chats?|chiens?|poils?|lactose|gluten|sport|burpees?|pompes?|squats?|cardio|legumes?|latex|nickel|bijoux|deodorant|lessive|acne|epil\w*|rasoir|jamais)\b/],
  ["boule", any(r`\b(?:boules?|bosses?|grosseurs?) (?:(?:qui|est|m'est|s'est|a|me|dure|bizarre|un peu|molle|rouge|grosse|petite) )*(?:sort\w*|ressort\w*|apparu\w*|poussee?|pousse|formee?|depasse) ${W}{0,4}?(?:ventre|nombril|aine|abdomen|pubis|cicatrice|abdos)\b`,
    r`\b(?:boules?|bosses?|grosseurs?) ${W}{0,3}?(?:(?:au-dessus|en dessous|a cote|pres|au niveau|autour) (?:du |de l'|de la )|au |a l'|dans l'|dans le pli de l'|sous le |sur le )(?:nombril|aine|bas-ventre|pubis)\b`,
    r`\bbosse ${W}{0,2}?(?:au|sur le|dans le) ventre\b`, r`\bhernies? (?:inguinale|ombilicale|abdominale|crurale|de l'aine|de la ligne blanche)\b`),
    /\b(?:operee?|operation|opere|petit pain|stress\w*|angoiss\w*)\b/],
];

/** Une chute, sans plus. Jamais « tombée amoureuse », « tombée à 62 kg », « bien tombée ». */
const FALL = any(
  r`(?<!\bbien )\b(?:suis|j'ai) ${ADV}(?:re)?(?:tombee?|chutee?|etalee?|vautree?|viandee?|gaufree?|ramassee?)(?= (?:ce matin|hier|tout a l'heure|aujourd'hui|par terre|lourdement|violemment|fort|en (?:faisant|courant|descendant|montant|sortant|marchant|glissant|voulant|sautant|arriere|avant|plein|velo|ratant)|du (?:banc|tapis|velo|step|box|rack|ballon|tabouret|lit|canape|trottoir|haut)|de (?:la (?:machine|barre|chaise|marche|box)|l'(?:escabeau|echelle|escalier|elliptique)|velo|cheval|scooter|trottinette|moto|ma chaise|mon (?:velo|tabouret|lit)|tout mon (?:long|poids))|dans (?:les? |l'|mes |un )?escaliers?|sur (?:l'|(?:le|la|les|mon|ma|mes) )(?:${PART}|fesses?|dos|cul|cote|ventre|coccyx|trottoir|verglas|glace|carrelage|sol)|a (?:la (?:salle|seance|renverse)|l'entrainement|velo|ski|cause|moitie|terre)|pendant|apres|et|mais|au (?:sol|squat|sport)|deux fois|trois fois)\b| ?(?:$|[.,;!?]))`,
  r`\bme suis ${ADV}cassee? (?:la (?:figure|gueule|binette|tronche)|la margoulette)\b`,
  r`\b(?:pris|prise|fait|ramassee?) (?:une?|la) ${W}?(?:gamelle|pelle|gadin|buche|chute)\b(?! (?:de (?:poids|tension|cheveux|motivation|moral|regime|performances?|forme|energie|choco\w*)|libre|au chocolat))`,
  r`\b(?:glissee?|trebuchee?|rate une marche|degringolee?) .*\b(?:tombee?|par terre|au sol|(?:sur|mal) (?:les |mes |le |mon |au |aux )?(?:fesses|dos|genoux?|mains?|poignets?|coude))\b`,
  r`\bchute (?:de|a|en|dans) (?:velo|cheval|scooter|moto|trottinette|ski|l'escalier|les escaliers|courant|la salle)\b`);
const NO_FALL = /\btombee? (?:enceinte|amoureu\w*|malade|de (?:fatigue|sommeil)|dans les (?:pommes|vapes)|en panne|sous le charme)\b|\b(?:plus de peur|rien de (?:grave|casse|mechant)|aucun mal|sans mal|pas (?:du tout )?(?:fait )?(?:de )?mal|ca va (?:bien|mieux|nickel)|mal tombee?|juste ri|fou rire|rigol\w*|mdr|lol)\b|\btombee? du lit(?= ?(?:$|a \d|(?:tres |trop )?tot|pour|ce matin|aujourd'hui))/;

/** Dits aussi par safety.js, qui tranche de qui l'on parle : ici, seulement le mot. */
const HYPO = /\bhypo(?:glycemi\w*)?s?\b(?! ?-?(?:calor|pressi|thyro|allerg))|\bdiabetique\b.*\b(?:trembl\w*|sueurs?|tourn\w*|vertiges?|faible|flou|malaise|pas bien|vapes)\b/;
const HEAT = /\bcoups? de (?:chaud|chaleur)\b|\binsolations?\b|\bhyperthermie\b/;
const PANIC = /\b(?:crises?|attaques?) (?:d'|de |d )(?:angoisses?|anxiete|panique|spasmophilie|tetanie)\b|\bspasmophilie\b/;

/** Une vieille histoire, déjà vue par quelqu'un. */
const OLD = /\bil y a (?:[\w'-]+ ){0,3}?(?:mois|ans?|annees?)\b|\bil y a (?:[4-9]|\d\d|quatre|cinq|six|sept|huit|quelques|plusieurs) semaines\b|\bdepuis (?:[\w'-]+ ){0,2}?(?:mois|ans?|annees?)\b|\bl'(?:an|ete|hiver|annee) (?:derniere?|passee?)\b|\ble mois dernier\b|\bquand j'etais\b|\ben (?:19|20)\d\d\b|\b(?:gamine?|enfance|ado(?:lescen\w*)?|a l'epoque|dans ma jeunesse|etant petite?|dans le passe|autrefois)\b/;
const BEFORE = /\b(?:hier|avant-hier|la veille|ce (?:matin|midi)|cette nuit|tout a l'heure|cet(?:te)? (?:apres-midi|aprem)|(?:la semaine|le week-?end|la nuit) (?:derniere?|passee?)|ce week-?end|l'autre (?:jour|soir|fois|matin)|il y a (?:[\w'-]+ )?(?:jours?|semaines?))\b/;
/** Un jour nommé : passé (« lundi, je me suis coupée »), sauf quand on parle de la suite (« je peux venir samedi ? », « la séance de jeudi »). */
const DAY = "(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)";
const ON_DAY = new RegExp(`\\b${DAY}\\b`), DAY_AHEAD = new RegExp(`\\b(?:peux|peut|pourrai\\w*|vais|va|faire|ferai|fais|venir|viens|viendrai|annul\\w*|decal\\w*|report\\w*|deplac\\w*|reprend\\w*|seances?|cours|rdv|rendez-vous|prochaine?|d'ici|pour|avant|jusqu'a|jusqu'au|a|ce|de|du|le|et) (?:[\\w'-]+ ){0,3}?${DAY}\\b|\\b${DAY} (?:prochain|qui vient)\\b`);
/** « Mon nez saigne depuis tout à l'heure » : c'est maintenant. */
const SINCE = new RegExp(`\\bdepuis (?:tout a l'heure|(?:avant-)?hier|ce (?:matin|midi)|cette nuit|${DAY})\\b`, "g");
/** Un autre moment que maintenant, même le jour même ? @param {string} n */
const isBefore = n => { const t = n.replace(SINCE, " "); return BEFORE.test(t) || (ON_DAY.test(t) && !DAY_AHEAD.test(t)); };
/** Quelqu'un d'autre fait la phrase : « mon frère s'est cassé le bras ». */
const OTHER = /\b(?:(?:mon|ma|mes|un|une|son|sa|notre|le|la|les|cette|ce) (?:petite? |grande? |meilleure? |belle[ -]|beau[ -])?(?:mere|pere|maman|papa|parents?|soeurs?|freres?|mari|femme|copain|copine|conjointe?|compagnon|compagne|fils|filles?|bebe|enfants?|gosses?|amie?s?|potes?|collegues?|voisine?s?|oncle|tante|cousine?|mamie|papi|papy|mec|gars|type|dame|monsieur|coach|prof|chien|chat|binome|partenaire)|quelqu'un|elle|il|on)\b/;
const OWN = /\b(?:je|suis|j'|me |m'|mon |ma |mes |moi)\b|\bj'|\bm'/;
/** Fait exprès ? Un endroit, un outil, et aucune cause. */
const HARM_PART = /\b(?:me suis|j'ai) (?:[\w'-]+ ){0,3}?(?:coupee?|entaillee?|ouverte?|tailladee?|brulee?) (?:l'|(?:le|la|mon|ma|un peu le|un peu la) )(?:poignet|avant-bras|bras|cuisse|jambe|ventre)\b/;
const CAUSE = /\b(?:machine|barre|disque|haltere|couteau|verre|boite|tole|branche|ronces?|grillage|tomb\w*|chute|cuisin\w*|jardin\w*|bricol\w*|salle|seance|sans faire expres|betement|accident\w*|four|plaque|fer|eau|huile|cafe|the|casserole|poele|velo|porte|clou|vis|scie)\b/;
const TOOL = /\b(?:cigarettes?|clopes?|briquet|lame|cutter|expres)\b/;
/** Tout ce dont un de ces motifs a besoin : la plupart des messages s'arrêtent là. */
const MAY = /tomb|chut|cogn|coups?\b|choc|pris|recu|mang|saign|sang\b|ouvert|fendu|entaill|coup|ecorch|erafl|arrach|cass|fractur|fel|lux|deboit|demis|sorti|parti|bris|disloq|ecras|coinc|pinc|broy|brul|ebouill|cram|allergi|urticaire|plaques?|boutons|hypo|diabet|insolation|crise|attaque|spasmo|gamelle|pelle|gadin|buche|gliss|trebuch|boule|bosse|grosseur|hernie|commotion|trauma|oeil|yeux|bloque|lache|tap|heurt|ongle|plaie|coupure|bouillante|etal|vautr|viand|gauf|ramass|degringol/;

/**
 * L'accident que raconte l'élève, ou null. `sure` : safety.js y a déjà lu un signe, à lui et arrivé (malaise ou doute) : l'hypo, le coup
 * de chaleur et la crise d'angoisse se nomment seulement là.
 * @param {string} n texte normalisé (`plainText`) @param {boolean} [sure] @returns {AccidentRead|null}
 */
export function accidentIn(n, sure = false) {
  if (!MAY.test(n)) return null;
  // « C'est grave que je sois tombée dans l'escalier ? » : tombée quand même.
  n = n.replace(/\b(je (?:me )?)sois\b/g, "$1suis").replace(/\bj'aie\b/g, "j'ai");
  const old = OLD.test(n), before = isBefore(n) ? { before: /** @type {const} */ (true) } : {};
  if (sure && HYPO.test(n)) return { id: "hypo", ...(/\betais en hypo/.test(n) ? { before: /** @type {const} */ (true) } : before) };
  if (sure && HEAT.test(n)) return { id: "chaleur", ...before };
  if (old) return sure && PANIC.test(n) ? { id: "panique", ...before } : null;
  for (const [id, re, not] of READ) {
    const m = re.exec(n);
    if (!m || (not && not.test(n))) continue;
    // « La barre est tombée sur le pied de mon pote » : à lui, sauf si la phrase dit « je », « me » ou « mon ».
    if (!OWN.test(m[0]) && OTHER.test(n)) continue;
    // « Je fais quoi si je suis coincée sous la barre ? » : rien n'est arrivé.
    if (id === "barre" && /\b(?:si|quand|au cas ou) (?:jamais |un jour )?(?:je |j')?$/.test(n.slice(0, m.index))) continue;
    const harm = (id === "coupe" || id === "brulure") && (TOOL.test(n) || (HARM_PART.test(n) && !CAUSE.test(n)));
    return { id, ...before, ...(harm ? { harm: /** @type {const} */ (true) } : {}) };
  }
  if (sure && PANIC.test(n)) return { id: "panique", ...before };
  if (FALL.test(n) && !NO_FALL.test(n)) return { id: "chute", ...before };
  return null;
}
/** Le mot seul, pour une crainte ou une question (« et si je fais une hypo ? ») : lui aussi a son geste. @param {string} n texte normalisé @returns {'hypo'|'chaleur'|'panique'|null} */
export const fearedAccident = n => (HYPO.test(n) ? "hypo" : HEAT.test(n) ? "chaleur" : PANIC.test(n) ? "panique" : null);

/* ═══════════════════════ La conduite ═══════════════════════ */

const HEAD_15 = `Mal de tête qui augmente, vomissements, grosse envie de dormir, vue trouble, confusion`;
const SUGAR = "trois morceaux de sucre, un petit verre de jus de fruit ou de soda sucré (15 cl), ou une cuillère à soupe de miel";
const PEN = `le visage, les lèvres ou la langue qui gonflent, la gorge serrée, du mal à respirer, un malaise${NB}: ton stylo d'adrénaline si tu en as un, et le 15 tout de suite`;
const BREATHE = "souffle lentement par la bouche, plus longtemps que tu n'inspires";

/** Quoi faire maintenant (`now`), ou quand c'était un autre jour (`after`). @type {Readonly<Record<Accident, { now: string, after: string }>>} */
export const ACCIDENT_DO = Object.freeze({
  tete: { now: `Arrête la séance, et ne reste pas sans personne${NB}: pendant 48 heures, quelqu'un garde un œil sur toi. ${HEAD_15}, ou perte de connaissance, même courte${NB}: appelle le 15.`,
    after: `Pendant 48 heures après le choc, quelqu'un garde un œil sur toi, et pas de séance. ${HEAD_15}${NB}: appelle le 15. Tu as perdu connaissance, même un instant, ou ça ne va toujours pas${NB}: vois un médecin aujourd'hui.` },
  crane: { now: `Appuie dessus avec un linge propre, dix minutes sans relâcher. Une plaie à la tête se montre à un médecin aujourd'hui, même petite${NB}: fais-toi accompagner. Ça ne s'arrête pas, m${HEAD_15.slice(1)}${NB}: appelle le 15.`,
    after: `Une plaie à la tête se montre à un médecin aujourd'hui, même si ça ne saigne plus. ${HEAD_15}${NB}: appelle le 15.` },
  nez: { now: `Assieds-toi, penche la tête en avant et pince le bas du nez, juste sous l'os, dix minutes sans relâcher, en respirant par la bouche. Si ça saigne encore${NB}: recommence dix minutes. Au bout de vingt minutes, après un choc, ou si ça coule beaucoup${NB}: appelle le 15.`,
    after: `Si ça recommence${NB}: assieds-toi, tête penchée en avant, et pince le bas du nez dix minutes sans relâcher. Au bout de vingt minutes, ou si ça coule beaucoup${NB}: appelle le 15. Ça revient souvent, ou tu prends un médicament qui fluidifie le sang${NB}: parles-en à ton médecin.` },
  coupe: { now: `Appuie dessus avec un linge propre, dix minutes sans relâcher. Puis lave à l'eau et au savon, et couvre. Ça saigne beaucoup, ou ça ne s'arrête pas${NB}: continue d'appuyer et appelle le 15. Profonde, sale, ou vaccin contre le tétanos pas à jour${NB}: montre-la à un médecin aujourd'hui.`,
    after: `Garde-la propre et couverte. Rouge, chaude, gonflée ou avec du pus, profonde, ou vaccin contre le tétanos pas à jour${NB}: montre-la à un médecin aujourd'hui. Ça se rouvre et ça saigne beaucoup${NB}: appuie sans relâcher, et appelle le 15.` },
  ecrase: { now: `Si c'est encore coincé${NB}: fais lever la charge, sans tirer. Enlève bagues et chaussure avant que ça gonfle, puis du froid dans un linge 15 à 20 minutes, main ou pied en hauteur. Impossible de bouger ou d'appuyer dessus, déformé, ongle arraché${NB}: fais-toi examiner aujourd'hui. Tout blanc et froid, ou tu ne le sens plus${NB}: appelle le 15.`,
    after: `Du froid dans un linge, 15 à 20 minutes, plusieurs fois par jour, et pas de charge dessus. Impossible de bouger ou d'appuyer, déformé, ongle arraché, ou ça fait de plus en plus mal${NB}: fais-toi examiner aujourd'hui. Tout blanc et froid, ou tu ne le sens plus${NB}: appelle le 15.` },
  os: { now: `Ne force pas dessus, et n'essaie pas de remettre en place. Garde la zone immobile, avec du froid dans un linge, et fais-toi examiner aujourd'hui${NB}: quelqu'un d'autre conduit. C'est déformé, ça s'engourdit, ou plus rien ne bouge${NB}: appelle le 15.`,
    after: `Pas encore d'examen${NB}: c'est aujourd'hui, même si tu arrives à bouger. En attendant, garde la zone immobile, et n'essaie pas de remettre en place. C'est déformé, ou ça s'engourdit${NB}: appelle le 15.` },
  oeil: { now: `Ne frotte pas, n'appuie pas dessus, et arrête la séance. Un choc dans l'œil se montre à un médecin dans la journée, même si ça passe. Tu vois moins bien, il y a du sang, ou ça fait très mal${NB}: va aux urgences maintenant, sans conduire.`,
    after: `Ne frotte pas. Un choc dans l'œil se montre à un médecin aujourd'hui, même si ça va mieux. Tu vois moins bien, il y a du sang, ou ça fait très mal${NB}: va aux urgences maintenant, sans conduire.` },
  cou: { now: `Arrête la séance, et ne reste pas sans personne. Du mal à respirer ou à avaler, la voix qui change, le cou qui gonfle, des fourmis ou moins de force dans un bras${NB}: ne bouge plus la tête, et appelle le 15. Sinon, fais-toi examiner aujourd'hui, même si ça va.`,
    after: `Un coup au cou se montre à un médecin aujourd'hui, même si ça va, et avant toute séance. Du mal à respirer ou à avaler, la voix qui change, des fourmis ou moins de force dans un bras${NB}: appelle le 15.` },
  barre: { now: `Si la barre est encore sur toi${NB}: appelle fort à l'aide, on la lève avec toi. Ensuite, arrête la séance. Mal en respirant, ou un point très douloureux${NB}: fais-toi examiner aujourd'hui. Du mal à respirer, ou une douleur qui serre dans la poitrine${NB}: appelle le 15.`,
    after: `Mal en respirant, ou un point très douloureux${NB}: fais-toi examiner aujourd'hui, avant toute séance. Du mal à respirer, ou une douleur qui serre dans la poitrine${NB}: appelle le 15. La prochaine fois${NB}: des haltères, une machine, ou une barre avec ses sécurités.` },
  brulure: { now: `Passe-la sous l'eau tempérée, quinze minutes. Ni glace, ni corps gras, et ne perce pas les cloques${NB}; puis couvre avec un linge propre. Cloques plus grandes que la moitié de ta paume, peau blanche ou noire, ou brûlure au visage, à la main ou sur une articulation${NB}: appelle le 15.`,
    after: `Garde-la propre et couverte, et ne perce pas les cloques. Plus grande que la moitié de ta paume, peau blanche ou noire, au visage, à la main ou sur une articulation, ou ça fait de plus en plus mal${NB}: montre-la à un médecin aujourd'hui.` },
  allergie: { now: `N'en mange plus, et ne reste pas sans personne dans les heures qui viennent. Des boutons ou des plaques${NB}: appelle ton médecin ou ton pharmacien aujourd'hui. Et ${PEN}.`,
    after: `N'en mange plus avant l'avis d'un médecin${NB}: la prochaine réaction peut être plus forte. Si ça revient avec ${PEN}.` },
  hypo: { now: `Prends du sucre maintenant${NB}: ${SUGAR}. Toujours pas bien après 15 minutes${NB}: recommence. Avec un diabète, contrôle ta glycémie. Tu te sens partir, ou le sucre n'y fait rien${NB}: appelle le 15. Pas de reprise aujourd'hui.`,
    after: `Si ça revient${NB}: ${SUGAR}, et recommence après 15 minutes si ça ne va pas mieux. Tu te sens partir${NB}: appelle le 15. Avec un diabète, ou si ça t'arrive souvent, parles-en à ton médecin avant ta prochaine séance.` },
  chaleur: { now: `Arrête, mets-toi à l'ombre ou au frais, mouille ta peau, et bois par petites gorgées. Pas de séance avant demain. Tu vomis, tu ne transpires plus, tu as la tête embrouillée, ou ça ne passe pas vite${NB}: appelle le 15.`,
    after: `Repos au frais aujourd'hui, et bois souvent. La prochaine fois, bouge tôt le matin, plus court et plus léger. Si ça revient avec des vomissements, plus de sueur ou la tête embrouillée${NB}: à l'ombre, mouille ta peau, et appelle le 15.` },
  panique: { now: `Assieds-toi, et ${BREATHE}. Ça monte, puis ça redescend, le plus souvent en moins d'une demi-heure. Si c'est la première fois, si tu as mal dans la poitrine, ou au moindre doute${NB}: appelle le 15. Et si ça revient, parles-en à ton médecin.`,
    after: `Si ça revient${NB}: assieds-toi, et ${BREATHE}, jusqu'à ce que ça redescende. Avec une douleur dans la poitrine, ou au moindre doute${NB}: appelle le 15. Et parles-en à ton médecin${NB}: tu n'as pas à vivre avec ça sans aide.` },
  chute: { now: `Avant de te relever, vérifie doucement ton cou, ton dos, tes bras et tes jambes. Mal au cou ou au dos, ou quelque chose ne répond plus${NB}: ne bouge pas, et appelle le 15. Si ta tête a tapé${NB}: ne reste pas sans personne pendant 48 heures. Pas de séance aujourd'hui, et du froid dans un linge là où ça a cogné.`,
    after: `Du froid dans un linge là où ça a cogné, et reprends en douceur. Impossible de t'appuyer dessus, déformé, ou ça gonfle beaucoup${NB}: fais-toi examiner aujourd'hui. Mal au dos ou au cou avec des fourmis ou moins de force${NB}: appelle le 15.` },
  boule: { now: `Pas de charge lourde ni d'abdos, et n'essaie pas de la rentrer. Montre-la à un médecin avant de reprendre, même si elle ne fait pas mal. Elle devient dure ou très douloureuse, ou tu vomis${NB}: appelle le 15.`,
    after: `Pas de charge lourde ni d'abdos, et n'essaie pas de la rentrer. Montre-la à un médecin avant de reprendre, même si elle ne fait pas mal. Elle devient dure ou très douloureuse, ou tu vomis${NB}: appelle le 15.` },
});
/** Le titre de la carte : l'élève voit ce que l'app a compris. @type {Readonly<Record<Accident, string>>} */
export const ACCIDENT_TITLE = Object.freeze({ tete: "Un choc à la tête", crane: "Une plaie à la tête", nez: "Un saignement de nez", coupe: "Une plaie", ecrase: "Un choc, ou un doigt coincé", os: "Peut-être cassé ou déboîté", oeil: "Un choc dans l'œil",
  cou: "Un coup au cou", barre: "La barre sur toi", brulure: "Une brûlure", allergie: "Une réaction allergique", hypo: "Une hypo", chaleur: "Un coup de chaleur", panique: "Une crise d'angoisse", chute: "Une chute", boule: "Une bosse au ventre ou à l'aine" });
/** Rien n'est arrivé : quoi faire si ça arrive. @type {Readonly<Record<'hypo'|'chaleur'|'panique', string>>} */
export const ACCIDENT_IF = Object.freeze({
  hypo: `Une hypo, c'est trop peu de sucre dans le sang${NB}: tremblements, sueurs, grosse faiblesse. Si ça t'arrive${NB}: arrête l'effort, assieds-toi, et prends du sucre${NB}: ${SUGAR}. Toujours pas bien après 15 minutes${NB}: recommence. Tu te sens partir${NB}: appelle le 15. Avec un diabète, demande à ton médecin comment caler tes repas et tes séances.`,
  chaleur: `Pour l'éviter${NB}: bouge tôt le matin ou au frais, plus court, et bois souvent. Si ça t'arrive${NB}: arrête, à l'ombre, mouille ta peau, et bois par petites gorgées. Vomissements, plus de sueur, tête embrouillée${NB}: appelle le 15.`,
  panique: `Si ça t'arrive${NB}: assieds-toi, et ${BREATHE}. Ça monte, puis ça redescend. Avec une douleur dans la poitrine, ou au moindre doute${NB}: appelle le 15.`,
});
/** « Je peux faire ma séance ? » avec un accident : la réponse, une phrase. @type {Readonly<Record<Accident, string>>} */
export const ACCIDENT_SESSION = Object.freeze((() => {
  const wait = `Ta séance${NB}: pas avant l'avis d'un médecin.`;
  return { tete: `Ta séance${NB}: pas avant 48 heures, et seulement si ta tête va bien.`, crane: wait, os: wait, oeil: wait, cou: wait, barre: wait, boule: wait, allergie: wait,
    nez: `Ta séance${NB}: demain plutôt, sans tête en bas ni charge lourde.`, coupe: `Ta séance${NB}: oui, une fois que ça ne saigne plus, si rien n'appuie ni ne tire dessus.`, ecrase: `Ta séance${NB}: les exercices qui n'utilisent pas cette zone, et seulement s'ils ne font pas mal.`,
    brulure: `Ta séance${NB}: oui, si rien ne frotte ni n'appuie dessus.`, hypo: `Ta séance${NB}: pas aujourd'hui.`, chaleur: `Ta séance${NB}: pas avant demain.`, panique: `Ta séance peut attendre. Si bouger te fait du bien, marche tranquillement.`, chute: `Ta séance${NB}: pas aujourd'hui.` };
})());
/** Un geste qui peut être voulu : une phrase de plus, sans rien supposer. */
export const HARM_LINE = `Si tu t'es fait du mal exprès${NB}: le 3114 t'écoute, jour et nuit, gratuitement.`;
/** Ces accidents-là attendent l'avis d'un médecin : le coach est à prévenir. @type {ReadonlyArray<Accident>} */
export const TELL_COACH = Object.freeze(["tete", "crane", "os", "cou", "oeil", "allergie", "hypo", "chaleur"]);
/** La tête qui tourne ou la nausée, en plus : « je me suis ouvert le doigt et j'ai la tête qui tourne ». */
const FAINT = `Tu te sens partir${NB}: allonge-toi, les jambes surélevées, et n'essaie pas de te lever tout de suite.`;
/** Le texte de la conduite. @param {{ id: Accident, before?: boolean, harm?: boolean, faint?: boolean }} a */
export const accidentText = a => `${ACCIDENT_DO[a.id][a.before ? "after" : "now"]}${a.faint && a.id !== "hypo" && a.id !== "chaleur" ? ` ${FAINT}` : ""}${a.harm ? ` ${HARM_LINE}` : ""}`;
