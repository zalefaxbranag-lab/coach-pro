// @ts-check
/**
 * Les mots du sport, en mots simples : une seule source pour la feuille « Les mots du sport » de l'élève (`SPORT_WORDS`, et la
 * recherche sur tous) et pour l'assistant sans IA (src/ai/define.js).
 * `re` : les façons de le dire, sans accents ni majuscules, sans article (« full ?body », « ischios? ») ; un mot sans `re` se lit ailleurs.
 * `more` : la phrase que l'assistant ajoute, quand le mot est lu seul (dans la feuille, ses voisins la disent déjà).
 * `body` : un muscle, « c'est où ? » se demande aussi ; `kit` : du matériel, « ça sert à quoi ? » aussi ; `go` : l'écran où ça se voit.
 * `lean` : parle de manger moins ou de graisse ; l'assistant ne le définit pas quand une prudence est connue (grossesse, alimentation, mineur, poids bas).
 * Règles d'écriture : une ou deux phrases, un exemple concret, « tu », aucun avis médical, aucun chiffre de calories.
 * @typedef {{ word: string, text: string, re?: string, lean?: boolean, body?: boolean, kit?: boolean, go?: string, more?: string }} SportWord
 */

/** Les mots de base, montrés d'abord. @type {ReadonlyArray<SportWord>} */
export const SPORT_WORDS = Object.freeze([
  { word: "Répétition", re: "repetitions?|reps?", text: "Un mouvement fait une fois. Descendre puis remonter, c'est une répétition.", more: "Plusieurs à la suite, sans pause, font une série." },
  { word: "Série", re: "series?|sets?", text: "Plusieurs répétitions à la suite, sans pause. Après une série, tu te reposes.", more: "Une répétition, c'est un mouvement fait une fois : au squat, descendre puis remonter." },
  { word: "3 séries de 10 répétitions", text: "Tu fais le mouvement 10 fois, tu te reposes un peu, et tu recommences : 3 fois en tout." },
  { word: "Repos", re: "repos|temps de repos|repos entre les series", text: "La pause entre deux séries, pour reprendre ton souffle.", more: "L'app la compte pour toi." },
  { word: "Poids", re: "poids", text: "Ce que tu tiens en main : un haltère, une bouteille d'eau… Il se compte en kilos (kg)." },
  { word: "Haltère", re: "halteres?|dumbbells?", kit: true, text: "Un petit poids qui se tient d'une main. Une bouteille d'eau pleine peut le remplacer." },
  { word: "Échauffement", re: "(?:series? d')?echauffements?|s'echauffer|warm ?up", text: "Quelques minutes de mouvements doux pour préparer ton corps.", more: "Marche, mobilité, premières séries très légères : 5 à 10 minutes suffisent. Ne le saute pas." },
  { word: "Mobilité", re: "mobilite", text: "Des mouvements lents pour assouplir tes articulations, sans forcer." },
  { word: "Gainage", text: "Tenir une position sans bouger, le ventre serré, pour renforcer le milieu du corps." },
  { word: "Charge", re: "charges?(?: de travail)?", text: "Le poids que tu soulèves : un haltère, une barre, une bouteille d'eau…", more: "« Augmenter la charge », c'est prendre un peu plus lourd la fois suivante." },
  { word: "Fourchette", re: "fourchettes?(?: de (?:repetitions?|reps?))?", text: "« 10 à 12 répétitions » : tu en fais au moins 10, et jusqu'à 12 si ça va bien." },
  { word: "En réserve", re: "(?:(?:repetitions?|reps?) )?en reserve|rir(?: \\d+)?|marge", text: "Les répétitions que tu pourrais encore faire à la fin d'une série. « 2 en réserve » : tu t'arrêtes quand tu pourrais en faire encore 2." },
  { word: "Barre", re: "barres?(?: (?:olympiques?|droites?|longues?|de muscu\\w*))?|barbell", kit: true, text: "Une longue barre en métal, tenue à deux mains. On peut y ajouter des disques." },
  { word: "Disque", re: "disques?|plaques?|poids ronds?|galettes?", kit: true, text: "Un poids rond qu'on glisse au bout d'une barre pour l'alourdir." },
  { word: "Banc", re: "bancs?(?: (?:plats?|de muscu\\w*))?", kit: true, text: "Un banc de salle de sport, plat et solide, pour t'allonger ou t'appuyer." },
  { word: "Machine", re: "machines?(?: (?:guidees?|de muscu\\w*))?|broche", kit: true, text: "Un appareil de salle de sport qui guide le mouvement : tu t'assois, tu règles le siège à ta taille, et tu choisis le poids avec une broche glissée dans une pile de plaques." },
  { word: "Poulie", re: "poulies?(?: (?:hautes?|basses?))?|cables?", kit: true, text: "Une machine avec un câble et une poignée, reliés à une pile de poids : tu choisis le poids avec la broche, puis tu tires la poignée." },
  { word: "Full body", re: "full ?body|corps entier|corps complet", text: "En français, « corps entier » : une séance qui fait travailler les jambes, le dos, la poitrine et les bras." },
  { word: "Circuit", re: "circuits?|circuit training", text: "Plusieurs exercices faits l'un après l'autre, presque sans pause. Un tour, c'est tous les exercices une fois." },
  { word: "Séance de reprise", re: "(?:seances? de )?reprise(?: douce)?", text: "Une séance un peu plus légère après deux semaines ou plus sans séance : moins de poids, une série de moins. Ça remonte ensuite, de séance en séance." },
  { word: "Séance prudente", re: "(?:seances? )?prudente?s?", text: "Une séance plus douce quand quelque chose fait mal : pas de poids en plus, et les exercices qui sollicitent la zone sont remplacés. Il y a souvent une série de moins par exercice." },
]);

/** Les autres : ce qu'un coach écrit dans un programme, les muscles, le matériel, l'assiette. @type {ReadonlyArray<SportWord>} */
export const MORE_WORDS = Object.freeze([
  // Dans le programme
  { word: "Superset", re: "super ?sets?|bi ?-?sets?|series? enchainees?", text: "Deux exercices à la suite, sans pause entre les deux. Tu te reposes après le deuxième, puis tu recommences." },
  { word: "A1, A2", re: "a ?1(?: (?:et |puis )?a ?2)?|b ?1(?: (?:et |puis )?b ?2)?|a ?2|b ?2", text: "Des exercices qui vont ensemble : tu fais A1, puis A2 tout de suite, et tu te reposes seulement après. Pareil pour B1 et B2." },
  { word: "Série géante", re: "series? geantes?|giant sets?|tri ?-?sets?", text: "Trois exercices ou plus à la suite, sans pause. Le repos vient à la fin du tour." },
  { word: "Drop set", re: "[dt]rop ?sets?|series? degressives?|degressi\\w*", text: "À la fin d'une série, tu prends plus léger et tu continues aussitôt, sans pause." },
  { word: "Rest-pause", re: "rest ?-?pause|repos ?-?pause", text: "Tu t'arrêtes 10 à 20 secondes au milieu d'une série difficile, puis tu repars avec le même poids." },
  { word: "Repos 90 s", re: "repos (?:de )?\\d+ ?(?:s|secs?|secondes?|min|mn|minutes?)?", text: "Le temps de pause entre deux séries. « 90 s », c'est 90 secondes, soit une minute et demie. L'app le compte pour toi." },
  { word: "Top set", re: "top ?-?sets?", text: "La série la plus lourde de l'exercice. Les autres, avant ou après, sont plus légères." },
  { word: "Back-off", re: "back ?-?offs?(?: sets?)?", text: "Des séries plus légères, faites après ta série la plus lourde." },
  { word: "Série de travail", re: "series? (?:de travail|effectives?)", text: "Les séries qui comptent, une fois l'échauffement fait." },
  { word: "Série d'approche", re: "series? d'approche|approches?|montee en gamme|gamme montante", text: "Une ou deux séries plus légères, juste avant ton poids de travail, pour t'habituer au geste." },
  { word: "Pyramide", re: "(?:en |series? en )?pyramides?|pyramidal\\w*", text: "Des séries de plus en plus lourdes, avec de moins en moins de répétitions : 12, puis 10, puis 8." },
  { word: "Tempo", re: "tempo(?: \\d(?:[ -]?[\\dx]){1,3})?", text: "La vitesse du mouvement, en secondes. « 3-1-1 » : trois secondes pour descendre, une de pause en bas, une pour remonter." },
  { word: "AMRAP", re: "amrap", text: "Le plus de tours ou de répétitions possible dans le temps donné, en gardant un geste propre. Tu peux souffler quand tu veux." },
  { word: "EMOM", re: "emom", text: "Au début de chaque minute, tu fais les répétitions prévues. Le reste de la minute, tu récupères." },
  { word: "For time", re: "fort? ?time|contre la montre", text: "Faire tout le travail prévu le plus vite possible, sans bâcler le geste. Prends les pauses qu'il te faut." },
  { word: "WOD", re: "wods?", text: "« Workout of the day » : la séance du jour, dans le langage du CrossFit." },
  { word: "Décharge", re: "(?:semaines? de )?decharge|deload|semaines? (?:plus )?(?:allegees?|legeres?)", text: "Une semaine volontairement plus légère, avec moins de séries ou de poids, pour récupérer. Elle est prévue : ce n'est pas un recul." },
  { word: "Effort sur 10 (RPE)", re: "rpe(?: \\d+)?|effort ressenti|note d'effort|effort sur (?:10|dix)", text: "Une note de 1 à 10 pour dire si c'était dur. 10, c'est ton maximum. Vers 7 ou 8, c'est dur, mais tu pourrais encore faire 2 ou 3 répétitions." },
  { word: "Finisher", re: "finishers?", text: "Un dernier exercice court et intense, à la fin de la séance. S'il ne te reste plus d'énergie, saute-le." },
  { word: "Activation", re: "activations?(?: (?:musculaire|(?:des )?fessiers))?", text: "Quelques mouvements faciles au début, pour réveiller les muscles qui vont travailler, les fessiers par exemple." },
  { word: "Volume", re: "volumes?(?: d'entrainement)?|tonnage", text: "La quantité de travail : le nombre de séries et de répétitions, sur une séance ou une semaine. Plus de volume, c'est plus de séries, pas forcément plus lourd." },
  { word: "Intensité", re: "intensites?", text: "À quel point c'est lourd, ou dur. Une séance peut être courte et intense, ou longue et douce." },
  { word: "Amplitude", re: "amplitudes?(?: (?:complete|de mouvement|du mouvement))?|full rom|rom", text: "Toute la distance du mouvement, du plus bas au plus haut. Mieux vaut un poids léger et un mouvement complet qu'un poids lourd fait à moitié." },
  { word: "Unilatéral", re: "(?:en )?unilatera(?:l|le|les|ux)", text: "Un côté à la fois : tu finis toutes les répétitions d'un bras ou d'une jambe, puis tu changes de côté." },
  { word: "Bilatéral", re: "(?:en )?bilatera(?:l|le|les|ux)", text: "Les deux bras, ou les deux jambes, en même temps." },
  { word: "Par côté", re: "(?:\\d+ ?(?:repetitions? |reps? )?)?(?:/ ?|par |chaque )(?:cote|jambe|bras)", text: "« 12 par jambe » : 12 à droite, puis 12 à gauche. La série est finie quand les deux côtés sont faits." },
  { word: "Excentrique", re: "(?:phases? )?(?:excentriques?|negatives?)", text: "La partie du mouvement où le poids redescend. La retenir lentement fait beaucoup travailler le muscle, et donne plus de courbatures au début." },
  { word: "Concentrique", re: "(?:phases? )?concentriques?", text: "La partie du mouvement où tu forces : monter le poids, te relever, tirer vers toi." },
  { word: "Isométrique", re: "(?:exercices? )?(?:isometri\\w*|statiques?)", text: "Tenir une position sans bouger : la planche, ou la chaise contre un mur. Ça se compte en secondes." },
  { word: "Polyarticulaire", re: "(?:exercices? |mouvements? )?(?:poly ?-?articulaires?|de base)", text: "Un exercice qui fait bouger plusieurs articulations d'un coup : squat, pompes, rowing. Beaucoup de muscles travaillent en même temps." },
  { word: "Isolation", re: "(?:exercices? |mouvements? )?(?:d')?isolations?|(?:exercices? )?mono ?-?articulaires?", text: "Un exercice qui vise surtout un muscle : le curl pour les biceps, par exemple. On le met souvent à la fin." },
  { word: "Split", re: "splits?|half ?body|(?:programmes? )?en split", text: "Un programme qui partage le corps sur plusieurs séances : les jambes un jour, le haut un autre. L'inverse du corps entier." },
  { word: "Haut / bas", re: "haut ?[/-]? ?bas|upper ?[/-]? ?lower|(?:seances? )?(?:haut|bas) du corps|(?:seances? )?(?:upper|lower)(?: body)?", text: "Une semaine partagée en deux : des séances pour le haut (dos, poitrine, épaules, bras), d'autres pour le bas (cuisses, fessiers, mollets)." },
  { word: "Push, pull, legs", re: "ppl|push ?[/-]? ?pull(?: ?[/-]? ?legs?)?|(?:seances? )?(?:push|pull|legs?)(?: day)?|leg ?day", text: "Trois sortes de séances. « Push », tu pousses : poitrine, épaules, arrière des bras. « Pull », tu tires : dos et biceps. « Legs », les jambes." },
  { word: "Surcharge progressive", re: "surcharges?(?: progressives?)?|progression", text: "Demander un tout petit peu plus à ton corps au fil des semaines : une répétition de plus, puis un poids à peine plus lourd. C'est comme ça qu'on progresse." },
  { word: "Bloc", re: "blocs?(?: d'entrainement)?|mesocycles?|cycles? d'entrainement", text: "Plusieurs semaines du même programme, pour avoir le temps de progresser. Ensuite, on en change, ou on repart un peu plus haut." },
  { word: "Record (PR)", re: "pr|rp|pb|pour|records?(?: personnels?)?", go: "progres", text: "Le plus lourd, ou le plus de répétitions, que tu aies fait sur un exercice. L'app garde les tiens dans Progrès." },
  { word: "Max (1RM)", re: "1 ?rm|rm|max(?:imum)?|charges? max(?:imales?)?|repetitions? max(?:imales?)?", text: "Le poids le plus lourd que tu pourrais soulever une seule fois. Pas besoin de l'essayer pour de vrai : il s'estime avec tes séries." },
  { word: "% du max", re: "(?:\\d+ ?(?:%|pour ?cents?) |% |pourcentages? )(?:du |de (?:la |mon |ton )?)?(?:1 ?rm|rm|max(?:imum)?)|\\d+ ?% ?rm", text: "Un poids calculé d'après ton maximum. « 75 % du max » : les trois quarts du plus lourd que tu pourrais soulever une fois." },
  { word: "Pliométrie", re: "plio\\w*", text: "Des sauts et des bonds, pour gagner en puissance. Atterris en douceur, genoux souples. Ce n'est pas pour le tout début, ni avec une douleur." },
  { word: "Anti-rotation", re: "anti ?-?rotations?", text: "Empêcher ton buste de tourner pendant que quelque chose tire sur le côté. Ça renforce le ventre en profondeur." },
  { word: "Hypertrophie", re: "hypertrophies?", text: "Faire grossir un muscle. C'est ce que visent souvent les séries de 8 à 15 répétitions." },
  { word: "Renfo", re: "renfo\\w*(?: musculaire)?", text: "Renforcement musculaire : des exercices pour rendre tes muscles plus solides, avec ou sans poids." },
  { word: "Retour au calme", re: "retours? au calme|cool ?-?down", text: "Les dernières minutes, tranquilles : marche, respiration, étirements doux. Ton souffle redescend." },
  { word: "Poids du corps", re: "poids (?:du|de) corps|body ?weight|pdc", text: "Sans matériel : ton propre corps fait le poids, comme pour les pompes ou un squat sans rien dans les mains." },
  // Le cardio
  { word: "Cardio", re: "cardio(?:-?training)?", text: "Ce qui fait travailler ton cœur et ton souffle : marche rapide, vélo, course, rameur." },
  { word: "HIIT", re: "h\\.?i\\.?i\\.?t|fractionnes?|interval(?:le)?s?(?: training)?|tabata", text: "Des efforts courts et intenses, coupés de repos : 30 secondes vite, 30 secondes tranquille, par exemple. C'est très fatigant : garde-le pour quand tu auras quelques semaines de séances derrière toi." },
  { word: "Cardio doux (LISS)", re: "liss|cardio (?:doux|leger|lent)", text: "Du cardio long et tranquille : marche ou vélo, 30 minutes ou plus, en pouvant parler." },
  { word: "Endurance fondamentale", re: "endurances?(?: fondamentale)?|ef|zone (?:2|deux)|footing lent", text: "Un effort assez doux pour pouvoir parler en même temps. C'est la base, même pour les bons coureurs." },
  { word: "VMA", re: "vma|vitesse maximale aerobie", text: "La vitesse la plus rapide que tu peux tenir environ six minutes en courant. Elle sert à régler les séances de course." },
  { word: "Allure", re: "allures?(?: de course)?", text: "Ta vitesse quand tu cours, en minutes par kilomètre. « 6:30 au km » : six minutes trente pour faire un kilomètre." },
  { word: "VO2 max", re: "vo ?2(?: ?max)?", text: "La quantité d'oxygène que ton corps sait utiliser à fond. Plus elle est haute, mieux tu tiens un effort." },
  { word: "Fréquence cardiaque", re: "fc(?: ?max)?|frequences? cardiaques?(?: max\\w*)?|bpm|pulsations?", text: "Le nombre de battements de ton cœur par minute. Il monte à l'effort et redescend au repos." },
  { word: "Dénivelé", re: "denivele|d ?\\+", text: "La hauteur que tu montes pendant une sortie, en mètres. « 300 m D+ » : 300 mètres de montée en tout." },
  // Les muscles
  { word: "Fessiers", re: "(?:grands? |moyens? )?fessiers?|glutes?", body: true, text: "Les muscles des fesses. Ils servent à te relever d'une chaise, à monter les escaliers et à soutenir ton dos." },
  { word: "Ischios", re: "ischios?(?:[ -]?jambiers?)?|hamstrings?|arriere des cuisses", body: true, text: "Les muscles à l'arrière des cuisses, du bas des fesses jusqu'au genou. Ils plient le genou et t'aident à te redresser." },
  { word: "Quadriceps", re: "quadriceps?|quads?|avant des cuisses", body: true, text: "Les muscles du devant des cuisses. Ils tendent le genou : se lever, monter une marche." },
  { word: "Adducteurs", re: "adducteurs?", body: true, text: "Les muscles à l'intérieur des cuisses, ceux qui les rapprochent l'une de l'autre." },
  { word: "Abducteurs", re: "abducteurs?", body: true, text: "Les muscles sur le côté des hanches, ceux qui écartent la jambe. Ils tiennent ton bassin droit quand tu marches." },
  { word: "Mollets", re: "mollets?", body: true, text: "Les muscles à l'arrière du bas de la jambe. Ils te mettent sur la pointe des pieds." },
  { word: "Psoas", re: "psoas", body: true, text: "Un muscle profond qui relie le bas du dos à la cuisse. Il lève le genou : monter une marche, courir." },
  { word: "Dorsaux", re: "(?:grands? )?dorsa(?:l|ux)|lats?", body: true, text: "Les grands muscles du dos, des aisselles jusqu'à la taille. Ils travaillent quand tu tires vers toi." },
  { word: "Trapèzes", re: "trapezes?|traps?", body: true, text: "Les muscles entre le cou et les épaules, jusqu'au milieu du dos." },
  { word: "Thoracique", re: "(?:rotations? |mobilite )?thoraciques?|cage thoracique", body: true, text: "Le milieu et le haut du dos, là où s'attachent les côtes. « Rotation thoracique » : tu tournes le buste, le bassin ne bouge pas." },
  { word: "Lombaires", re: "lombaires?", body: true, text: "Le bas du dos, juste au-dessus du bassin. Un ventre et des fessiers solides le protègent." },
  { word: "Pectoraux", re: "pecs?|pectora(?:l|ux)", body: true, text: "Les muscles de la poitrine. Ils travaillent quand tu pousses : pompes, développé couché." },
  { word: "Deltoïdes", re: "deltoides?|delts?", body: true, text: "Les muscles des épaules : devant, sur le côté et derrière." },
  { word: "Coiffe des rotateurs", re: "coiffes?(?: des rotateurs)?|rotateurs", body: true, text: "Quatre petits muscles autour de l'épaule, qui la gardent bien en place." },
  { word: "Biceps", re: "biceps?", body: true, text: "Le muscle du devant du bras, celui qui plie le coude." },
  { word: "Triceps", re: "triceps?", body: true, text: "Le muscle à l'arrière du bras, celui qui tend le coude. Il travaille quand tu pousses." },
  { word: "Avant-bras", re: "avant[ -]bras", body: true, text: "La partie entre le coude et le poignet. Ses muscles servent à serrer la main, donc à tenir une barre." },
  { word: "Obliques", re: "obliques?", body: true, text: "Les muscles sur les côtés du ventre. Ils servent à tourner le buste et à garder le dos droit." },
  { word: "Sangle abdominale (core)", re: "core|sangle abdominale|centre du corps|transverse", body: true, text: "Tout le milieu du corps : ventre, côtés et bas du dos. C'est lui qui te tient droit pendant les autres exercices." },
  { word: "Périnée", re: "perinees?|plancher pelvien", body: true, text: "Les muscles qui ferment le bas du bassin, chez tout le monde. Ils retiennent les urines et soutiennent le ventre. Une fuite à l'effort ? Parles-en à ton médecin ou à une sage-femme : ça se travaille." },
  { word: "Omoplates", re: "omoplates?|serrer? les omoplates", body: true, text: "Les deux os plats en haut du dos. « Serre les omoplates » : rapproche-les, comme pour tenir un crayon entre elles." },
  // Les gestes
  { word: "Gainer", re: "(?:se )?gainer|(?:engager?|contracter?|serrer?) (?:les? )?(?:abdos?|ventre)", text: "Serrer le ventre comme si quelqu'un allait te pousser, et garder cette tension pendant le mouvement, sans bloquer ta respiration." },
  { word: "Dos neutre", re: "dos (?:neutre|plat)|colonne neutre", text: "Ton dos garde sa forme naturelle, ni rond, ni creusé. Pour la sentir : tiens un bâton le long de ton dos, il touche la tête, le haut du dos et les fesses." },
  { word: "Rétroversion du bassin", re: "retroversions?(?: du bassin)?|bascule du bassin", text: "Basculer le bassin pour effacer le creux du bas du dos, comme si tu remontais ta ceinture vers le nombril." },
  { word: "Charnière de hanche", re: "hip ?hinge|charnieres?(?: de (?:la )?hanches?)?", text: "Pencher le buste en poussant les fesses en arrière, dos droit, genoux à peine pliés, comme pour fermer une porte avec les fesses." },
  { word: "Poids mort", re: "poids morts?|dead ?-?lifts?", text: "L'autre nom du soulevé de terre : tu ramasses un poids posé au sol en poussant dans les jambes, le dos droit." },
  { word: "Prise neutre", re: "prises? (?:neutre|marteau)", text: "Tes paumes se font face, comme si tu tenais deux marteaux. C'est souvent la prise la plus douce pour les épaules et les poignets." },
  { word: "Pronation", re: "(?:prises? )?(?:en )?pronation", text: "Prise « dessus » : tes paumes regardent vers le bas ou vers l'avant, comme sur un guidon de vélo." },
  { word: "Supination", re: "(?:prises? )?(?:en )?supination", text: "Prise « dessous » : tes paumes regardent vers le haut ou vers toi, comme pour porter un plateau." },
  { word: "Verrouiller", re: "verrouill\\w*(?: (?:les? )?(?:coudes?|genoux?))?|lock ?out", text: "Tendre complètement le coude ou le genou en fin de mouvement. Garde-les à peine pliés : c'est plus doux pour l'articulation." },
  { word: "La parallèle", re: "(?:sous |a )?(?:la )?parallele", text: "Au squat, le moment où tes cuisses sont à l'horizontale. Descends jusque-là seulement si ton dos reste droit." },
  // Le matériel
  { word: "Kettlebell", re: "kettle ?bells?|kettles?|kb", kit: true, text: "Un poids rond avec une grosse poignée, un peu comme une bouilloire. Un haltère le remplace la plupart du temps." },
  { word: "Sangles (TRX)", re: "trx|sangles?(?: de suspension)?", kit: true, text: "Deux sangles accrochées en hauteur, avec des poignées. Tu t'en sers avec le poids de ton corps : plus tu te penches, plus c'est dur." },
  { word: "Poids libres", re: "(?:poids|charges?) libres?", kit: true, text: "Haltères, barres et kettlebells : rien ne guide ton geste, alors commence léger. Une machine, elle, te guide." },
  { word: "Banc incliné", re: "bancs? inclines?|inclines?", kit: true, text: "Un banc au dossier relevé, entre couché et assis. Le haut de la poitrine et les épaules travaillent davantage." },
  { word: "Barre guidée (Smith)", re: "(?:machine )?smith(?: machine)?|barres? guidees?|cadre guide", kit: true, text: "Une barre fixée sur deux rails, qui monte et descend toujours au même endroit. Des crochets la bloquent quand tu veux : rassurant pour débuter." },
  { word: "Barre EZ", re: "(?:barres? )?ez|barres? (?:coudees?|ondulees?)", kit: true, text: "Une barre courte et ondulée, plus douce pour les poignets. On s'en sert surtout pour les bras." },
  { word: "Rack", re: "racks?|cages?(?: a squats?)?|supports? (?:de|a) (?:barre|squats?)", kit: true, text: "Une cage en métal avec des crochets, pour poser la barre à la bonne hauteur. On s'y met pour le squat." },
  { word: "Step", re: "steps?", kit: true, text: "Une petite marche en plastique, basse et solide. À la maison, la première marche d'un escalier fait l'affaire." },
  { word: "Élastique", re: "elastiques?|bandes?(?: elastiques?| de resistance)?|(?:mini|loop) ?-?bands?", kit: true, text: "Une bande qui résiste quand tu l'étires : plus elle est large et épaisse, plus c'est dur." },
  { word: "Gros ballon (Swiss ball)", re: "swiss ?balls?|gym ?balls?|gros ballon", kit: true, text: "Un grand ballon gonflable, pour t'asseoir ou t'allonger dessus. Il bouge un peu, donc ton ventre travaille pour te tenir." },
  { word: "Medecine ball", re: "medecine ?-?balls?|medicine ?-?balls?|med ?balls?|ballons? (?:lestes?|lourds?)", kit: true, text: "Un ballon lourd, à porter, à passer ou à lancer." },
  { word: "Rouleau de massage", re: "foam ?-?rollers?|rouleaux?(?: (?:de massage|en mousse))?", kit: true, text: "Un cylindre en mousse sur lequel tu roules doucement un muscle, une minute environ. Ça détend, sans être obligatoire." },
  { word: "Tapis de sol", re: "tapis (?:de sol|de gym|de yoga)", kit: true, text: "Un tapis pour les exercices allongés ou à genoux. À la maison, une serviette épaisse suffit." },
  { word: "Barre de traction", re: "barres? de tractions?", kit: true, text: "Une barre fixée en hauteur, à laquelle tu te suspends pour te hisser." },
  { word: "Straps", re: "straps?|sangles? de tirage", kit: true, text: "Des bandes de tissu qui attachent ta main à la barre, pour les charges lourdes. Au début, tu n'en as pas besoin." },
  { word: "Ceinture de force", re: "ceintures?(?: (?:de force|de muscu\\w*|lombaire))?", kit: true, text: "Une ceinture large, portée pour des charges très lourdes. Au début, tu n'en as pas besoin : apprends d'abord à serrer le ventre." },
  { word: "Magnésie", re: "magnesie", kit: true, text: "Une poudre blanche qui garde les mains sèches pour mieux tenir la barre. Vérifie que ta salle l'accepte." },
  // L'assiette
  { word: "Calorie", re: "calories?|kcal|kilo ?calories?", text: "Une mesure de l'énergie : celle qu'il y a dans un aliment, et celle que ton corps dépense. Pas besoin de les compter pour commencer." },
  { word: "Protéine", re: "proteines?|prots?", text: "Ce qui construit et répare tes muscles. Il y en a dans les œufs, le poisson, la viande, les yaourts, le tofu et les lentilles : une part à chaque repas." },
  { word: "Glucide", re: "glucides?|carbs?|hydrates? de carbone", text: "Le carburant de tes séances : pain, riz, pâtes, pommes de terre, fruits." },
  { word: "Lipide", re: "lipides?|(?:bonnes? )?graisses?|bons? gras", text: "Les graisses de ce que tu manges : huile, beurre, noix, avocat, poissons gras. Ton corps en a besoin d'un peu à chaque repas." },
  { word: "Macros", re: "macros?(?: ?-?nutriments?)?", text: "Les trois grandes familles de ce que tu manges : protéines, glucides et lipides. Pas besoin de les compter pour commencer." },
  { word: "Féculent", re: "feculents?|sucres? lents?", text: "Riz, pâtes, pain, pommes de terre, semoule : ce qui cale et donne de l'énergie. Environ un quart de ton assiette." },
  { word: "Fibre", re: "fibres?(?: alimentaires?)?", text: "La partie des plantes que tu ne digères pas : légumes, fruits, lentilles, pain complet. Elles calent, et aident ton ventre à bien fonctionner." },
  { word: "Oméga 3", re: "omegas? ?-?(?:3|trois)", text: "De bonnes graisses : sardines, maquereau, saumon, huile de colza, noix." },
  { word: "Index glycémique", re: "index glycemique|ig", text: "La vitesse à laquelle un aliment fait monter le sucre dans ton sang. Pour débuter, pas besoin de t'en occuper. Avec un diabète, parles-en à ton médecin." },
  { word: "BCAA", re: "bcaas?|acides? amines?", text: "Des morceaux de protéines, vendus en poudre. Il y en a déjà dans tes repas : tu peux t'en passer." },
  { word: "Satiété", re: "satiete", text: "La sensation de ne plus avoir faim. Elle met une vingtaine de minutes à arriver : mange lentement, tu la sentiras mieux." },
  { word: "Repas libre", re: "cheat ?-?meals?|cheat|repas (?:libres?|plaisirs?|triches?)", lean: true, text: "Un repas où tu manges ce qui te fait envie, sans te poser de questions. Il ne gâche rien : c'est l'ensemble de ta semaine qui compte." },
  { word: "Déficit", re: "deficits?(?: (?:caloriques?|energetiques?))?", lean: true, text: "Manger un peu moins que ce que tu dépenses : c'est ce qui fait perdre du poids. Un petit écart suffit ; trop grand, tu perds du muscle et tu ne tiens pas." },
  { word: "Maintenance", re: "(?:calories? de )?(?:maintenance|maintien)", lean: true, text: "Ce que tu manges quand ton poids ne bouge pas : ni plus, ni moins que ce que tu dépenses." },
  { word: "Surplus", re: "surplus(?: calorique)?", lean: true, text: "Manger un peu plus que ce que tu dépenses, pour construire du muscle." },
  { word: "Sèche", re: "seches?|secher", lean: true, text: "Une période où on mange un peu moins pour perdre du gras en gardant son muscle. Quand on débute, ce n'est pas utile : des séances régulières et de vrais repas suffisent." },
  { word: "Prise de masse", re: "prises? de masse|bulk(?:ing)?", lean: true, text: "Une période où on mange un peu plus, avec des séances lourdes, pour prendre du muscle. Quand on débute, ce n'est pas utile : le muscle vient avec les séances et assez de protéines." },
  { word: "Recomposition", re: "recomp(?:osition)?(?: corporelle)?|body ?recomp\\w*", lean: true, text: "Perdre du gras et prendre du muscle en même temps. C'est fréquent quand on débute : le poids bouge peu, mais le corps change." },
  { word: "Masse maigre", re: "masses? (?:maigre|seche|musculaire)", lean: true, text: "Tout ce qui n'est pas de la graisse : muscles, os, organes et eau." },
  { word: "Masse grasse", re: "masses? grasses?|taux de (?:gras|graisse|masse grasse)", lean: true, text: "La part de graisse dans ton corps. Tout le monde en a, et il en faut. Les balances la devinent, elles ne la mesurent pas." },
  { word: "Métabolisme", re: "metabolismes?(?: de base)?", text: "L'énergie que ton corps dépense au repos, juste pour vivre : respirer, digérer, garder ta chaleur. Avoir plus de muscle l'augmente un peu." },
  { word: "NEAT", re: "neat", text: "Tout ce que tu bouges sans faire de sport : marcher, monter les escaliers, faire le ménage. Sur une journée, ça compte beaucoup." },
  // Le corps qui récupère
  { word: "Courbature", re: "courbatures?|doms", text: "Un muscle raide et sensible, un ou deux jours après un effort inhabituel. Ça passe en quelques jours : marche un peu, bois, dors. Une douleur vive, à un endroit précis, c'est autre chose : note-la dans ta forme du jour." },
  { word: "Récupération", re: "recup\\w*", text: "Le temps où ton corps se répare entre deux séances : repos, sommeil, repas. C'est à ce moment-là que tes muscles deviennent plus solides." },
  { word: "Repos actif", re: "repos actifs?|recup\\w* active", text: "Un jour sans séance où tu bouges quand même un peu : marche, vélo doux ou étirements, 20 à 30 minutes, en pouvant parler." },
  { word: "Acide lactique", re: "acide lactique|lactates?", text: "Ce que ton corps produit pendant un effort dur. Il s'en va tout seul en une heure ou deux, et ce n'est pas lui qui donne les courbatures." },
  { word: "Palier", re: "paliers?|plateaux?", text: "Deux ou trois semaines où le poids, ou les charges, ne bougent plus. Tout le monde en a, et ça se débloque." },
  // Dans l'app
  { word: "Forme du jour", re: "forme(?: du jour)?", go: "forme", text: "Trois petites questions sur « Aujourd'hui » : ton sommeil, ton énergie, et si tu as mal quelque part. Ta séance s'y adapte." },
  { word: "Chrono de repos", re: "chronos?(?: de repos)?|minuteurs?|timers?", text: "Après chaque série, l'app compte ton repos à ta place. « +15 s » s'il te faut encore souffler, « Passer » si tu peux repartir." },
  { word: "Régularité", re: "regularite", go: "progres", text: "Dans Progrès : les séances que tu as faites chaque semaine, à côté de celles qui étaient prévues." },
  { word: "Séance légère", re: "seances? legeres?", text: "Une séance de remplacement quand tu es à plat : un peu de marche et de mobilité, sans forcer." },
]);

/** Tous les mots, ceux de base d'abord. */
export const ALL_WORDS = Object.freeze([...SPORT_WORDS, ...MORE_WORDS]);

/** @param {unknown} t */
const flat = t => String(t ?? "").toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9%/]+/g, " ").trim();

/**
 * Les mots à montrer pour ce qui est tapé : le mot lui-même d'abord, puis ceux qui commencent pareil, puis ceux dont l'explication en parle
 * (« cuisses » → ischios, quadriceps, adducteurs). @param {string} said @param {number} [max] @returns {SportWord[]}
 */
export function findWords(said, max = 12) {
  const s = flat(said).replace(/^(?:c est quoi |(?:une?|les?|la|des|du|l|d) )+/, "");
  if (!s) return [];
  /** @param {SportWord} w */
  const rank = w => {
    const name = flat(w.word);
    if (name === s || (w.re && new RegExp(`^(?:${w.re})$`).test(s))) return 0;
    if (name.startsWith(s)) return 1;
    if (` ${name}`.includes(` ${s}`)) return 2;
    return s.length >= 4 && ` ${flat(w.text)}`.includes(` ${s}`) ? 3 : 9;
  };
  return ALL_WORDS.map((w, i) => ({ w, i, r: rank(w) })).filter(x => x.r < 9).sort((a, b) => a.r - b.r || a.i - b.i).slice(0, max).map(x => x.w);
}
