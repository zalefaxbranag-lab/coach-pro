// @ts-check
// Fiche « Comment faire ? » de chaque exercice de la bibliothèque : 2 ou 3 consignes, l'erreur la plus fréquente, et à
// quoi sert l'exercice, concrètement. Écrite pour une débutante : impératif, tutoiement, phrases courtes, aucun jargon,
// aucune promesse de santé. Les consignes vont dans le sens de la consigne courte de `exercises.js` (`cue`).
// Chargé à la demande (import dynamique) par la feuille « Comment faire ? » de la séance : aucun module ne doit
// l'importer au démarrage. Il n'importe rien lui-même.

/** @typedef {{ steps:string[], mistake:string, why:string }} HowTo */

/**
 * id d'exercice → [consignes (2 ou 3), erreur fréquente, à quoi ça sert].
 * @type {Readonly<Record<string, readonly [readonly string[], string, string]>>}
 */
const HOWTO = Object.freeze({
  // ——— Bas du corps : squat ———
  "squat": [[
    "Règle les sécurités du rack sous ta position basse, barre sur le haut du dos.",
    "Descends en poussant les fesses en arrière, genoux dans l'axe des pieds.",
    "Remonte en poussant dans tout le pied, le dos plat du début à la fin.",
  ], "Laisser les genoux rentrer vers l'intérieur ou les talons décoller.",
  "Muscle cuisses, fessiers et dos : la base pour se relever, porter et monter."],
  "squat-goblet": [[
    "Tiens un haltère à la verticale contre la poitrine, à deux mains, coudes en bas.",
    "Descends entre tes talons, buste droit, coudes entre les genoux en bas.",
    "Remonte en poussant dans tout le pied, sans décoller les talons.",
  ], "Laisser la charge s'éloigner de la poitrine : le dos s'arrondit.",
  "Pour découvrir le squat en douceur, et muscler cuisses et fessiers avec un seul haltère."],
  "squat-pdc": [[
    "Pieds largeur d'épaules, tends les bras devant toi pour l'équilibre.",
    "Descends comme pour t'asseoir, talons au sol, genoux dans l'axe des pieds.",
    "Remonte en poussant dans le sol, sans te presser.",
  ], "Décoller les talons ou laisser les genoux rentrer vers l'intérieur.",
  "Muscle cuisses et fessiers sans matériel : le geste de s'asseoir et de se relever."],
  "presse-cuisses": [[
    "Assieds-toi, dos et fesses bien calés, pieds largeur de hanches sur le plateau.",
    "Descends lentement tant que le bas du dos reste collé au dossier.",
    "Pousse dans tout le pied, et garde les genoux un peu pliés en haut.",
  ], "Descendre trop bas : les fesses décollent et le bas du dos s'arrondit.",
  "Muscle cuisses et fessiers avec le dos soutenu et une charge facile à régler."],
  "squat-avant": [[
    "Pose la barre sur l'avant des épaules, doigts sous la barre, coudes hauts.",
    "Descends entre tes talons en gardant le buste droit et les coudes hauts.",
    "Remonte en poussant dans tout le pied, sans laisser les coudes tomber.",
  ], "Laisser les coudes tomber : la barre glisse vers l'avant et le dos s'arrondit.",
  "Muscle surtout l'avant des cuisses et apprend à garder le buste droit sous charge."],
  "hack-squat": [[
    "Dos et épaules plaqués contre les appuis, pieds largeur d'épaules sur le plateau.",
    "Descends en contrôlant, genoux dans l'axe des pieds.",
    "Remonte en poussant dans tout le pied, sans verrouiller les genoux.",
  ], "Décoller les talons ou le bas du dos en bas du mouvement.",
  "Muscle l'avant des cuisses avec le dos guidé et soutenu par la machine."],
  "squat-smith": [[
    "Barre sur le haut du dos, pieds un peu en avant, tourne la barre pour la décrocher.",
    "Descends en contrôlant, genoux dans l'axe des pieds, dos plat.",
    "Remonte en poussant dans tout le pied, puis raccroche la barre en la tournant.",
  ], "Mettre les pieds juste sous la barre : les talons décollent en bas.",
  "Muscle cuisses et fessiers avec une barre guidée, plus simple à gérer pour débuter."],
  "squat-sumo": [[
    "Pieds plus larges que les épaules, pointes ouvertes, kettlebell tenue bras tendus.",
    "Descends buste droit en poussant les genoux vers l'extérieur.",
    "Remonte en serrant les fessiers, sans arrondir le dos.",
  ], "Laisser les genoux rentrer vers l'intérieur au lieu de suivre les pointes de pieds.",
  "Muscle les fessiers et l'intérieur des cuisses, dans une position facile à tenir."],
  "squat-boite": [[
    "Place la box derrière toi, assez haute pour t'y asseoir sans forcer.",
    "Barre sur le haut du dos, descends en poussant les fesses en arrière jusqu'à la box.",
    "Effleure-la sans t'y relâcher, puis remonte en poussant dans tout le pied.",
  ], "S'écraser sur la box en relâchant tout, ce qui tasse le dos.",
  "Pour descendre toujours à la même profondeur, avec un repère rassurant."],
  "assis-debout": [[
    "Cale une chaise contre un mur, assieds-toi au bord, pieds à plat.",
    "Penche le buste en avant et relève-toi en poussant dans les talons.",
    "Rassieds-toi en douceur, sans te laisser tomber.",
  ], "Se laisser tomber sur la chaise au lieu de descendre en contrôlant.",
  "Muscle les cuisses pour se lever facilement d'un siège, à tout âge."],
  "chaise-murale": [[
    "Dos collé au mur, avance les pieds et descends, cuisses presque horizontales.",
    "Genoux au-dessus des chevilles, bras le long du corps, respire normalement.",
    "Tiens le temps prévu, puis remonte en glissant le long du mur.",
  ], "Bloquer sa respiration ou descendre trop bas dès le début.",
  "Muscle l'avant des cuisses sans bouger, facile à faire chez toi."],

  // ——— Bas du corps : charnière (se pencher dos plat) ———
  "souleve-de-terre": [[
    "Pieds sous la barre, plie les jambes jusqu'à toucher la barre avec les tibias.",
    "Dos plat, pousse le sol avec les jambes en gardant la barre contre toi.",
    "Finis debout en serrant les fessiers, puis redescends la barre le long des jambes.",
  ], "Arrondir le dos ou laisser la barre s'éloigner des jambes.",
  "Muscle tout l'arrière du corps : le bon geste pour soulever une charge du sol."],
  "sdt-roumain": [[
    "Debout, barre en main devant les cuisses, genoux légèrement fléchis.",
    "Recule les fesses et descends la barre le long des cuisses, dos plat.",
    "Arrête-toi quand l'arrière des cuisses tire, puis remonte en serrant les fessiers.",
  ], "Arrondir le dos pour descendre plus bas.",
  "Muscle l'arrière des cuisses et les fessiers, et apprend à se pencher dos plat."],
  "sdt-roumain-halteres": [[
    "Debout, un haltère dans chaque main devant les cuisses, genoux légèrement fléchis.",
    "Recule les fesses et descends les haltères le long des jambes, dos plat.",
    "Arrête-toi quand l'arrière des cuisses tire, puis remonte en serrant les fessiers.",
  ], "Plier les genoux comme pour un squat au lieu de reculer les fesses.",
  "Muscle l'arrière des cuisses et les fessiers avec une charge facile à poser."],
  "sdt-sumo": [[
    "Pieds très écartés, pointes ouvertes, mains sur la barre entre les jambes.",
    "Poitrine sortie, dos plat, pousse le sol en ouvrant les genoux.",
    "Finis debout en serrant les fessiers, puis redescends en contrôlant.",
  ], "Laisser les genoux rentrer vers l'intérieur au départ.",
  "Soulève du sol avec le buste plus droit, en faisant travailler fessiers et cuisses."],
  "sdt-trap-bar": [[
    "Place-toi au centre de la barre hexagonale, mains au milieu des poignées.",
    "Fesses en arrière, dos plat, pousse le sol pour te redresser.",
    "Finis debout, épaules basses, puis repose la barre en contrôlant.",
  ], "Arrondir le dos au départ ou lâcher la barre d'un coup en redescendant.",
  "Soulève lourd avec une prise naturelle, plus simple à apprendre qu'avec la barre droite."],
  "sdt-une-jambe": [[
    "Debout sur une jambe, genou légèrement fléchi, les haltères en main.",
    "Penche le buste en avant, jambe libre tendue vers l'arrière, bassin face au sol.",
    "Remonte en serrant le fessier de la jambe d'appui, puis change de côté.",
  ], "Ouvrir le bassin sur le côté au lieu de le garder face au sol.",
  "Muscle fessiers et arrière des cuisses et fait travailler l'équilibre."],
  "good-morning": [[
    "Barre sur le haut du dos, pieds largeur de hanches, genoux légèrement fléchis.",
    "Recule les fesses et penche le buste, dos plat, jusqu'à sentir l'arrière des cuisses.",
    "Remonte en poussant les hanches vers l'avant. Commence très léger.",
  ], "Descendre trop bas en arrondissant le dos.",
  "Muscle le bas du dos, les fessiers et l'arrière des cuisses."],
  "kettlebell-swing": [[
    "Pieds un peu plus larges que les hanches, kettlebell à deux mains devant toi.",
    "Fais-la passer entre tes jambes en reculant les fesses, dos plat.",
    "Redresse-toi d'un coup de hanches : la kettlebell monte à hauteur de poitrine.",
  ], "Lever la kettlebell avec les bras ou plier les genoux comme pour un squat.",
  "Muscle fessiers et arrière des cuisses tout en faisant monter le souffle."],
  "souleve-de-terre-kettlebell": [[
    "Pieds largeur de hanches, kettlebell posée au sol entre tes pieds.",
    "Recule les fesses, plie un peu les genoux et prends la poignée à deux mains, dos plat.",
    "Pousse dans le sol pour te redresser, puis repose la kettlebell en contrôlant.",
  ], "Arrondir le dos pour aller chercher la kettlebell au sol.",
  "Pour bien soulever une charge du sol, et muscler fessiers et arrière des cuisses."],
  "extension-lombaires": [[
    "Cale tes hanches sur l'appui, pieds bloqués, bras croisés sur la poitrine.",
    "Descends le buste lentement en gardant le dos plat.",
    "Remonte jusqu'à ce que ton corps soit aligné, pas plus haut.",
  ], "Remonter trop haut en creusant le bas du dos.",
  "Muscle le bas du dos et les fessiers, qui te tiennent quand tu te penches."],

  // ——— Bas du corps : pont et hanches ———
  "hip-thrust": [[
    "Haut du dos contre le banc, barre au pli des hanches, protégée par une mousse.",
    "Pousse dans les talons pour monter les hanches : épaules, hanches et genoux alignés.",
    "Serre les fessiers une seconde en haut, menton rentré, puis redescends.",
  ], "Creuser le bas du dos en haut au lieu de serrer les fessiers.",
  "Cible les fessiers, les muscles qui te propulsent quand tu marches, cours ou montes."],
  "pont-fessier": [[
    "Allonge-toi sur le dos, genoux pliés, pieds à plat près des fesses.",
    "Pousse dans les talons pour monter les hanches, sans cambrer.",
    "Serre les fessiers une seconde en haut, puis redescends lentement.",
  ], "Monter trop haut en creusant le bas du dos.",
  "Muscle les fessiers sans matériel : une bonne base avant d'ajouter du poids."],
  "pont-fessier-une-jambe": [[
    "Allonge-toi sur le dos, un pied au sol près des fesses, l'autre jambe tendue.",
    "Pousse dans le talon au sol pour monter les hanches, bassin bien horizontal.",
    "Redescends lentement, fais tes répétitions, puis change de jambe.",
  ], "Laisser tomber la hanche du côté de la jambe levée.",
  "Muscle chaque fessier séparément et aide à équilibrer les deux côtés."],
  "kickback-poulie": [[
    "Attache la sangle à ta cheville, poulie en bas, mains sur la machine.",
    "Buste fixe, pousse le talon vers l'arrière en serrant le fessier.",
    "Reviens lentement sans laisser la charge retomber, puis change de jambe.",
  ], "Cambrer le bas du dos pour monter la jambe plus haut.",
  "Cible le fessier de chaque jambe, en complément des squats et des ponts."],
  "abduction-machine": [[
    "Assieds-toi dos contre le dossier, coussins contre l'extérieur des genoux.",
    "Écarte les jambes en contrôlant et tiens une seconde.",
    "Reviens lentement, sans laisser la charge retomber.",
  ], "Aller vite avec de l'élan, puis laisser la charge claquer.",
  "Muscle le côté des hanches, qui stabilise le bassin quand tu marches."],
  "abduction-allongee": [[
    "Allonge-toi sur le côté, jambes tendues, tête posée sur ton bras.",
    "Monte la jambe du dessus, pointe du pied vers l'avant, sans basculer le bassin.",
    "Redescends lentement, puis change de côté.",
  ], "Tourner la pointe du pied vers le plafond : un autre muscle prend le relais.",
  "Muscle le côté de la hanche sans matériel, pour un bassin plus stable."],
  "marche-laterale-elastique": [[
    "Place l'élastique au-dessus des genoux ou aux chevilles, genoux légèrement fléchis.",
    "Fais de petits pas de côté en gardant l'élastique tendu.",
    "Fais le même nombre de pas dans l'autre sens.",
  ], "Laisser les genoux rentrer ou rapprocher complètement les pieds.",
  "Réveille les muscles du côté des hanches, très utile en échauffement."],
  "adduction-machine": [[
    "Assieds-toi dos contre le dossier, coussins contre l'intérieur des genoux.",
    "Serre les jambes en contrôlant, sans élan.",
    "Reviens lentement, sans ouvrir plus loin que ce qui reste confortable.",
  ], "Régler une ouverture de départ trop large dès la première série.",
  "Muscle l'intérieur des cuisses, souvent peu travaillé."],
  "copenhague": [[
    "Allonge-toi sur le côté, avant-bras au sol sous l'épaule.",
    "Pose le genou du dessus sur un banc ou une chaise ; la cheville, c'est plus dur.",
    "Monte les hanches pour aligner ton corps, tiens, puis change de côté.",
  ], "Laisser les hanches tomber vers le sol pendant le maintien.",
  "Muscle l'intérieur des cuisses et le côté du tronc en même temps."],

  // ——— Bas du corps : fentes ———
  "fentes-marchees": [[
    "Un haltère dans chaque main, fais un grand pas en avant.",
    "Descends le genou arrière vers le sol, buste droit.",
    "Pousse sur la jambe avant pour ramener l'autre jambe devant, et avance.",
  ], "Laisser le genou avant rentrer vers l'intérieur à chaque pas.",
  "Muscle cuisses et fessiers en avançant, et fait travailler l'équilibre."],
  "fentes-arriere": [[
    "Debout, un haltère dans chaque main, recule d'un grand pas.",
    "Descends le genou arrière près du sol, poids sur la jambe avant.",
    "Pousse dans le talon avant pour revenir debout, puis change de jambe.",
  ], "Mettre le poids sur la jambe arrière au lieu de la jambe avant.",
  "Muscle cuisses et fessiers, et se contrôle plus facilement que la fente avant."],
  "fentes-avant": [[
    "Debout, un haltère dans chaque main, fais un grand pas en avant.",
    "Pose le talon d'abord et descends le genou arrière vers le sol.",
    "Pousse sur la jambe avant pour revenir à ta place, puis change de jambe.",
  ], "Faire un pas trop court ou laisser le genou avant rentrer vers l'intérieur.",
  "Muscle cuisses et fessiers et apprend à freiner ton poids, comme en descente."],
  "fentes-bulgares": [[
    "Dos à un banc ou à une chaise, pose le dessus du pied arrière dessus, pied avant devant.",
    "Descends à la verticale jusqu'à ce que la cuisse avant soit presque horizontale.",
    "Remonte en poussant dans le pied avant, puis change de jambe.",
  ], "Placer le pied avant trop près de l'appui : le talon décolle.",
  "Muscle fortement chaque jambe séparément, même avec des charges légères."],
  "split-squat": [[
    "Fais un grand pas, pied arrière sur la pointe, un haltère dans chaque main.",
    "Descends à la verticale, genou arrière vers le sol, sans bouger les pieds.",
    "Remonte en poussant dans le pied avant, puis change de jambe.",
  ], "Pencher le buste en avant ou laisser le genou avant rentrer vers l'intérieur.",
  "La plus simple des fentes : muscle cuisses et fessiers, une jambe à la fois."],
  "step-up": [[
    "Pose tout le pied sur une marche ou une box stable, à hauteur de genou au plus.",
    "Monte en poussant avec la jambe du haut, sans t'élancer avec celle du bas.",
    "Redescends lentement, fais tes répétitions, puis change de jambe.",
  ], "Pousser sur la jambe du bas pour se propulser vers le haut.",
  "Muscle cuisses et fessiers avec le geste de monter un escalier."],
  "squat-une-jambe": [[
    "Debout devant une chaise, une jambe tendue devant toi, bras tendus pour l'équilibre.",
    "Descends lentement sur une jambe jusqu'à t'asseoir sur la chaise.",
    "Relève-toi sur la même jambe, un appui à portée de main, puis change de côté.",
  ], "Laisser le genou rentrer vers l'intérieur ou se laisser tomber sur la chaise.",
  "Muscle chaque jambe et l'équilibre ; la hauteur du siège règle la difficulté."],
  "fentes-laterales": [[
    "Pieds joints, un haltère dans chaque main, fais un grand pas de côté.",
    "Plie la jambe du côté du pas, fesses en arrière, l'autre jambe tendue.",
    "Pousse sur la jambe pliée pour revenir au centre, puis change de côté.",
  ], "Laisser le genou plié rentrer vers l'intérieur au lieu de suivre le pied.",
  "Muscle les jambes sur le côté, utile dans les sports à changements de direction."],

  // ——— Bas du corps : cuisses et mollets ———
  "leg-extension": [[
    "Assieds-toi dos calé, genoux au bord du siège, coussin sur le bas des tibias.",
    "Tends les jambes en contrôlant et marque une courte pause en haut.",
    "Redescends lentement, sans laisser la charge retomber.",
  ], "Lancer la charge avec de l'élan et la laisser claquer en bas.",
  "Cible l'avant des cuisses, en complément des squats."],
  "leg-curl": [[
    "Règle la machine : genoux au bord de l'appui, coussin juste au-dessus des talons.",
    "Ramène les talons vers les fesses, hanches collées à l'appui.",
    "Redescends lentement, sans laisser la charge retomber.",
  ], "Décoller les hanches pour s'aider avec le dos.",
  "Cible l'arrière des cuisses, souvent moins musclé que l'avant."],
  "leg-curl-ballon": [[
    "Allonge-toi sur le dos, talons sur le ballon, bras au sol.",
    "Monte les hanches pour aligner ton corps, puis ramène le ballon vers les fesses.",
    "Repousse le ballon lentement sans laisser les hanches tomber.",
  ], "Laisser les hanches redescendre au sol pendant le mouvement.",
  "Muscle l'arrière des cuisses et les fessiers sans machine."],
  "nordic": [[
    "À genoux sur un tapis, chevilles bloquées par quelqu'un ou un meuble stable.",
    "Corps droit des genoux à la tête, penche-toi en avant le plus lentement possible.",
    "Rattrape-toi avec les mains au sol, puis repousse-toi pour remonter.",
  ], "Plier les hanches pour se freiner au lieu de garder le corps droit.",
  "Muscle fortement l'arrière des cuisses. Très exigeant : commence par peu de répétitions."],
  "mollets-debout": [[
    "Avant des pieds sur la marche, épaules sous les appuis, jambes presque tendues.",
    "Monte le plus haut possible sur la pointe des pieds et tiens une seconde.",
    "Redescends lentement, talons sous le niveau de la marche.",
  ], "Faire de petits rebonds rapides au lieu de toute l'amplitude.",
  "Muscle les mollets, qui servent à chaque pas, en marche comme en course."],
  "mollets-assis": [[
    "Assieds-toi, avant des pieds sur l'appui, coussin posé sur le bas des cuisses.",
    "Monte haut sur la pointe des pieds et tiens une seconde.",
    "Redescends lentement jusqu'à sentir l'étirement du mollet.",
  ], "Rebondir en bas au lieu de descendre lentement.",
  "Cible le muscle profond du mollet, très sollicité en marche et en course."],
  "mollets-une-jambe": [[
    "Avant d'un pied sur une marche, talon dans le vide, une main contre le mur.",
    "Monte sur la pointe le plus haut possible.",
    "Redescends lentement sous le niveau de la marche, puis change de pied.",
  ], "Plier le genou ou pousser avec la main pour s'aider.",
  "Muscle chaque mollet séparément, sans matériel, et fait travailler la cheville."],

  // ——— Haut du corps : pousser devant soi ———
  "developpe-couche": [[
    "Allonge-toi, yeux sous la barre, pieds au sol, omoplates serrées.",
    "Descends la barre en contrôlant vers le bas des pectoraux, coudes un peu fermés.",
    "Pousse vers le haut. Si c'est lourd, demande à quelqu'un de t'assurer.",
  ], "Faire rebondir la barre sur la poitrine ou décoller les fesses du banc.",
  "Muscle pectoraux, épaules et triceps, les muscles qui servent à pousser."],
  "developpe-couche-halteres": [[
    "Allonge-toi, un haltère dans chaque main au-dessus de la poitrine, pieds au sol.",
    "Descends les haltères sur les côtés, coudes à 45° du corps.",
    "Pousse vers le haut en rapprochant les haltères, sans les cogner.",
  ], "Ouvrir les coudes à l'horizontale, à angle droit du corps.",
  "Muscle les pectoraux en laissant chaque bras suivre son chemin naturel."],
  "developpe-incline": [[
    "Règle le banc à 30° environ, yeux sous la barre, pieds au sol.",
    "Descends la barre en contrôlant vers le haut de la poitrine.",
    "Pousse vers le haut sans décoller les fesses du banc.",
  ], "Incliner le banc trop fort : ce sont alors surtout les épaules qui travaillent.",
  "Cible le haut des pectoraux et l'avant des épaules."],
  "developpe-incline-halteres": [[
    "Règle le banc à 30° environ, un haltère dans chaque main à hauteur de poitrine.",
    "Pousse vers le haut, coudes sous les poignets, sans cogner les haltères.",
    "Redescends lentement jusqu'à sentir l'étirement des pectoraux.",
  ], "Cambrer fort le dos pour pousser plus lourd.",
  "Cible le haut des pectoraux, chaque bras travaillant de son côté."],
  "developpe-machine": [[
    "Règle le siège pour avoir les poignées à hauteur de poitrine.",
    "Pousse devant toi sans verrouiller les coudes en fin de mouvement.",
    "Reviens lentement, sans laisser la charge retomber.",
  ], "Hausser les épaules vers les oreilles en poussant.",
  "Muscle les pectoraux avec un geste guidé, simple pour débuter."],
  "developpe-sol": [[
    "Allonge-toi au sol, genoux pliés, un haltère dans chaque main.",
    "Descends jusqu'à poser les coudes au sol en douceur.",
    "Pousse vers le haut sans cogner les haltères.",
  ], "Laisser tomber les coudes au sol au lieu de les poser.",
  "Muscle pectoraux et triceps sans banc, avec une descente limitée et rassurante."],
  "pompes": [[
    "Mains au sol un peu plus larges que les épaules, corps droit de la tête aux pieds.",
    "Descends la poitrine vers le sol, coudes à environ 45° du corps.",
    "Pousse le sol pour remonter, sans laisser le bassin tomber.",
  ], "Laisser le bassin s'affaisser ou les fesses monter.",
  "Muscle pectoraux, épaules et triceps, et fait travailler le gainage, sans matériel."],
  "pompes-genoux": [[
    "Genoux au sol sur un tapis, mains un peu plus larges que les épaules.",
    "Aligne genoux, hanches et épaules, puis descends la poitrine vers le sol.",
    "Pousse le sol pour remonter en gardant le corps droit.",
  ], "Garder les fesses en l'air : le corps n'est plus aligné.",
  "Pompes plus faciles, pour prendre de la force avant les pompes complètes."],
  "pompes-inclinees": [[
    "Mains sur une table ou un plan de travail stable, corps droit, pieds au sol.",
    "Descends la poitrine vers le bord, coudes à environ 45° du corps.",
    "Pousse pour remonter. Plus les mains sont hautes, plus c'est facile.",
  ], "Laisser le bassin tomber ou avancer la tête vers le bord.",
  "Pompes plus faciles, qui se dosent avec la hauteur des mains."],
  "pompes-murales": [[
    "Face à un mur, mains à hauteur d'épaules, pieds un peu en arrière.",
    "Plie les coudes pour approcher la poitrine du mur, corps droit.",
    "Pousse le mur pour revenir. Recule les pieds pour rendre plus difficile.",
  ], "Plier les hanches au lieu de garder le corps bien droit.",
  "La version la plus douce des pompes, pour débuter ou reprendre."],
  "pompes-pieds-sureleves": [[
    "Pieds sur un banc ou une chaise, mains au sol un peu plus larges que les épaules.",
    "Serre le ventre et descends la poitrine vers le sol.",
    "Pousse pour remonter sans laisser le bassin tomber.",
  ], "Laisser le bas du dos se creuser pendant la descente.",
  "Pompes plus difficiles, qui font davantage travailler le haut des pectoraux et les épaules."],
  "pompes-diamant": [[
    "Mains rapprochées sous la poitrine, corps droit de la tête aux pieds.",
    "Descends en gardant les coudes le long du corps.",
    "Pousse pour remonter. Sur les genoux, c'est plus facile.",
  ], "Écarter les coudes vers l'extérieur en descendant.",
  "Pompes qui font davantage travailler l'arrière des bras."],
  "dips": [[
    "En appui bras tendus sur les barres, épaules basses, loin des oreilles.",
    "Descends en pliant les coudes jusqu'à 90° environ, buste légèrement penché.",
    "Pousse pour remonter, sans descendre plus bas que ce qui reste confortable.",
  ], "Descendre trop bas en laissant les épaules monter vers les oreilles.",
  "Muscle triceps, pectoraux et épaules avec le poids du corps."],
  "dips-banc": [[
    "Mains au bord d'un banc ou d'une chaise calée, derrière toi, doigts vers l'avant.",
    "Jambes pliées, descends en pliant les coudes, fesses près du bord, 90° au plus.",
    "Pousse pour remonter. Jambes tendues, c'est plus dur.",
  ], "Descendre trop bas, les épaules qui partent vers l'avant.",
  "Muscle l'arrière des bras avec un simple banc ou une chaise stable."],
  "developpe-couche-serre": [[
    "Allonge-toi sous la barre, mains écartées de la largeur des épaules.",
    "Descends la barre vers le bas de la poitrine, coudes le long du corps.",
    "Pousse vers le haut sans décoller les fesses du banc.",
  ], "Serrer les mains trop près, ce qui force sur les poignets.",
  "Muscle surtout les triceps, et aussi les pectoraux."],
  "pec-deck": [[
    "Règle le siège : poignées à hauteur de poitrine, dos contre le dossier.",
    "Coudes légèrement fléchis, ramène les bras devant toi en arc de cercle.",
    "Reviens lentement, sans ouvrir plus loin que la ligne des épaules.",
  ], "Ouvrir trop loin en arrière, ce qui étire fort l'avant des épaules.",
  "Cible les pectoraux avec un geste guidé, sans charge à équilibrer."],
  "ecarte-halteres": [[
    "Allonge-toi sur un banc, haltères au-dessus de la poitrine, coudes un peu fléchis.",
    "Ouvre les bras en arc de cercle jusqu'à sentir l'étirement des pectoraux.",
    "Referme en gardant le même angle aux coudes.",
  ], "Descendre trop bas, ou prendre trop lourd et plier les bras.",
  "Étire et muscle les pectoraux, en complément des développés."],
  "ecarte-poulie": [[
    "Poulies à hauteur d'épaules, une poignée dans chaque main, un pied devant.",
    "Buste légèrement penché, ramène les mains ensemble devant toi, coudes souples.",
    "Reviens lentement en gardant la tension.",
  ], "Plier les coudes pour pousser au lieu de faire un arc de cercle.",
  "Muscle les pectoraux avec une tension régulière tout le long du geste."],

  // ——— Haut du corps : pousser vers le haut ———
  "developpe-militaire": [[
    "Debout, barre devant les épaules, mains un peu plus larges, fessiers serrés.",
    "Pousse la barre droit vers le haut en reculant légèrement la tête.",
    "Quand la barre passe le front, avance la tête dessous, puis redescends.",
  ], "Cambrer fort le bas du dos pour pousser la barre.",
  "Muscle épaules et bras pour porter ou ranger des choses en hauteur."],
  "developpe-epaules-halteres": [[
    "Dos calé contre un dossier, ou debout, haltères à hauteur d'épaules.",
    "Pousse vers le haut sans cambrer, jusqu'aux bras presque tendus.",
    "Redescends lentement à hauteur d'oreilles.",
  ], "Cambrer le bas du dos pour pousser plus haut.",
  "Muscle les épaules, chaque bras de son côté."],
  "developpe-epaules-machine": [[
    "Règle le siège : poignées à hauteur d'oreilles, dos contre le dossier.",
    "Pousse vers le haut sans verrouiller les coudes.",
    "Redescends lentement, sans laisser la charge retomber.",
  ], "Hausser les épaules vers les oreilles en poussant.",
  "Muscle les épaules avec un geste guidé, simple pour débuter."],
  "developpe-arnold": [[
    "Sur un banc ou debout, haltères devant les épaules, paumes tournées vers toi.",
    "Pousse vers le haut en tournant les paumes vers l'avant.",
    "Redescends en tournant les paumes vers toi, sans élan.",
  ], "Aller trop vite et perdre le contrôle de la rotation.",
  "Muscle les épaules sous plusieurs angles en un seul geste."],
  "developpe-landmine": [[
    "Tiens le bout de la barre à hauteur d'épaule, un pied devant l'autre.",
    "Pousse la barre en avant et vers le haut, ventre serré.",
    "Redescends lentement à l'épaule, puis change de bras.",
  ], "Pencher le buste en arrière pour pousser.",
  "Muscle épaules et bras sur une trajectoire en biais, souvent plus confortable."],
  "pompes-pike": [[
    "Mains et pieds au sol, monte les hanches pour former un V à l'envers.",
    "Plie les coudes pour descendre la tête vers le sol, entre tes mains.",
    "Pousse pour remonter en gardant les hanches hautes.",
  ], "Descendre les hanches et faire une pompe classique.",
  "Muscle les épaules sans matériel, comme un développé au-dessus de la tête."],

  // ——— Haut du corps : épaules ———
  "elevations-laterales": [[
    "Debout, un haltère dans chaque main le long du corps, coudes un peu fléchis.",
    "Monte les bras sur les côtés jusqu'à hauteur d'épaules.",
    "Redescends lentement, sans balancer le buste.",
  ], "Prendre trop lourd et lancer les haltères avec le dos.",
  "Muscle le côté des épaules, avec des haltères légers."],
  "elevations-laterales-poulie": [[
    "Poulie en bas, poignée dans la main la plus éloignée, debout de profil.",
    "Monte le bras sur le côté jusqu'à hauteur d'épaule, coude un peu fléchi.",
    "Redescends lentement, puis change de côté.",
  ], "Hausser l'épaule ou pencher le buste pour monter le bras.",
  "Muscle le côté de l'épaule avec une tension du début à la fin."],
  "elevations-frontales": [[
    "Debout, un haltère dans chaque main devant les cuisses.",
    "Monte les bras devant toi jusqu'à hauteur d'yeux, coudes un peu fléchis.",
    "Redescends lentement, sans balancer.",
  ], "Se pencher en arrière pour monter les haltères.",
  "Muscle l'avant des épaules, qui servent à lever les bras devant toi."],
  "oiseau": [[
    "Penche le buste en avant, dos plat, un haltère dans chaque main sous la poitrine.",
    "Ouvre les bras sur les côtés, coudes un peu fléchis, en serrant les omoplates.",
    "Redescends lentement, sans te redresser.",
  ], "Se redresser et donner de l'élan pour monter les haltères.",
  "Muscle l'arrière des épaules et le haut du dos, souvent moins travaillés."],
  "reverse-pec-deck": [[
    "Assieds-toi face au dossier, poitrine contre l'appui, bras devant toi.",
    "Ouvre les bras presque tendus vers l'arrière, sans hausser les épaules.",
    "Reviens lentement devant toi.",
  ], "Hausser les épaules et tirer avec le cou.",
  "Muscle l'arrière des épaules et le haut du dos avec un geste guidé."],
  "face-pull": [[
    "Règle la poulie à hauteur de visage et saisis la corde, pouces vers toi.",
    "Tire la corde vers ton front en écartant les mains, coudes hauts.",
    "Reviens lentement, bras tendus devant toi.",
  ], "Tirer vers le cou avec les coudes bas, comme un rowing.",
  "Muscle l'arrière des épaules et le haut du dos, pour équilibrer pompes et développés."],
  "ecarte-elastique": [[
    "Tiens l'élastique devant toi, bras tendus à hauteur d'épaules.",
    "Écarte les bras jusqu'à toucher la poitrine, en serrant les omoplates.",
    "Reviens lentement, sans hausser les épaules.",
  ], "Plier les bras ou cambrer le dos pour écarter plus loin.",
  "Muscle le haut du dos et l'arrière des épaules, utile en échauffement."],
  "rotation-externe": [[
    "De profil, élastique attaché à hauteur de coude, coude collé au corps à 90°.",
    "Tourne l'avant-bras vers l'extérieur, sans décoller le coude.",
    "Reviens lentement, puis change de côté.",
  ], "Décoller le coude du corps ou tourner le buste.",
  "Muscle les petits muscles qui tiennent l'épaule, avec une charge très légère."],
  "ytw": [[
    "Allonge-toi sur le ventre, front sur une serviette, bras devant toi.",
    "Décolle les bras en Y, puis en T, puis en W, pouces vers le plafond.",
    "Tiens deux secondes chaque position, sans hausser les épaules.",
  ], "Décoller la poitrine en creusant le dos au lieu de lever les bras.",
  "Réveille les muscles du haut du dos et des épaules, sans charge."],
  "shrug": [[
    "Debout, un haltère dans chaque main le long du corps.",
    "Monte les épaules droit vers les oreilles et tiens une seconde.",
    "Redescends lentement, sans rouler les épaules.",
  ], "Faire tourner les épaules ou plier les coudes.",
  "Muscle les trapèzes, en haut du dos, qui soutiennent les épaules."],
  "rowing-menton": [[
    "Debout, barre devant les cuisses, mains un peu plus écartées que les hanches.",
    "Tire la barre le long du corps jusqu'au bas de la poitrine, coudes vers le haut.",
    "Redescends lentement, sans balancer le buste.",
  ], "Monter trop haut avec les mains trop serrées : les épaules se coincent.",
  "Muscle le haut des épaules et les trapèzes."],

  // ——— Haut du corps : tirer vers soi ———
  "rowing-barre": [[
    "Genoux fléchis, penche le buste vers 45°, dos plat, barre bras tendus.",
    "Tire la barre vers le nombril en serrant les omoplates.",
    "Redescends lentement sans te redresser.",
  ], "Se redresser et tirer avec de l'élan.",
  "Muscle tout le dos et les bras, pour tirer et porter."],
  "rowing-haltere": [[
    "Buste penché, dos plat, une main en appui sur un banc ou une chaise.",
    "Haltère dans l'autre main, tire le coude vers la hanche, près du corps.",
    "Redescends lentement, fais tes répétitions, puis change de côté.",
  ], "Tourner le buste pour monter l'haltère plus haut.",
  "Muscle le dos et les bras, un côté à la fois."],
  "tirage-horizontal": [[
    "Assieds-toi, pieds calés, poignée en main, dos droit, genoux un peu fléchis.",
    "Tire la poignée vers le ventre en serrant les omoplates.",
    "Reviens lentement jusqu'aux bras tendus, sans arrondir le dos.",
  ], "Basculer le buste d'avant en arrière pour tirer.",
  "Muscle le milieu du dos avec un geste guidé, simple à apprendre."],
  "rowing-poitrine-appuyee": [[
    "Banc incliné, allonge-toi poitrine contre le dossier, un haltère dans chaque main.",
    "Tire les coudes vers l'arrière en serrant les omoplates.",
    "Redescends lentement sans décoller la poitrine du banc.",
  ], "Décoller la poitrine pour donner de l'élan.",
  "Muscle le dos sans charger le bas du dos, grâce à l'appui du banc."],
  "rowing-t": [[
    "Debout au-dessus de la barre, genoux fléchis, buste penché, dos plat.",
    "Tire la poignée vers la poitrine en serrant les omoplates.",
    "Redescends lentement sans arrondir le dos.",
  ], "Arrondir le dos ou se redresser pour monter la charge.",
  "Muscle tout le milieu du dos, avec une prise stable."],
  "rowing-inverse": [[
    "Sous une barre à hauteur de taille, saisis-la, corps droit, talons au sol.",
    "Tire la poitrine vers la barre en serrant les omoplates.",
    "Redescends lentement. Plus la barre est haute, plus c'est facile.",
  ], "Laisser les hanches tomber pendant la traction.",
  "Muscle le dos et les bras avec le poids du corps, une étape vers les tractions."],
  "rowing-trx": [[
    "Saisis les poignées et penche-toi en arrière, corps droit, bras tendus.",
    "Tire la poitrine vers les mains en serrant les omoplates.",
    "Redescends lentement. Plus tes pieds avancent, plus c'est dur.",
  ], "Plier les hanches au lieu de garder le corps droit.",
  "Muscle le dos et les bras avec des sangles, à régler selon ton niveau."],
  "rowing-elastique": [[
    "Accroche l'élastique devant toi à hauteur de poitrine, bras tendus.",
    "Tire les coudes vers l'arrière en serrant les omoplates.",
    "Reviens lentement en gardant l'élastique un peu tendu.",
  ], "Hausser les épaules ou se pencher en arrière.",
  "Muscle le dos avec un simple élastique, chez toi ou en voyage."],

  // ——— Haut du corps : tirer vers le bas ———
  "tractions": [[
    "Suspends-toi à la barre, mains un peu plus larges que les épaules, paumes devant.",
    "Tire les coudes vers le bas jusqu'à passer le menton au-dessus de la barre.",
    "Redescends lentement jusqu'aux bras tendus, sans balancer.",
  ], "Balancer les jambes pour s'aider, ou ne pas redescendre bras tendus.",
  "Muscle le dos et les bras avec le poids du corps."],
  "tractions-supination": [[
    "Suspends-toi à la barre, paumes tournées vers toi, mains largeur d'épaules.",
    "Tire la poitrine vers la barre, coudes vers le bas.",
    "Redescends lentement jusqu'aux bras tendus.",
  ], "Tendre le cou vers la barre au lieu de tirer avec le dos.",
  "Muscle le dos et les biceps ; souvent plus facile que la prise paumes vers l'avant."],
  "tractions-assistees": [[
    "Règle l'aide de la machine, genoux ou pieds sur l'appui.",
    "Tire jusqu'à passer le menton au-dessus de la barre, coudes vers le bas.",
    "Redescends lentement jusqu'aux bras tendus. Réduis l'aide au fil des semaines.",
  ], "Garder beaucoup d'aide et se laisser remonter sans vraiment tirer.",
  "Pour apprendre le geste des tractions, et prendre la force de les faire un jour sans aide."],
  "tirage-vertical": [[
    "Assieds-toi, cuisses calées, mains sur la barre, un peu plus écartées que les épaules.",
    "Tire la barre vers le haut de la poitrine, buste légèrement en arrière.",
    "Remonte lentement jusqu'aux bras tendus.",
  ], "Tirer la barre derrière la nuque ou se balancer en arrière.",
  "Muscle le dos et les bras, comme les tractions mais avec une charge réglable."],
  "tirage-vertical-serre": [[
    "Assieds-toi, cuisses calées, poignée serrée en main, paumes face à face.",
    "Tire la poignée vers le haut de la poitrine, coudes vers les hanches.",
    "Remonte lentement jusqu'aux bras tendus, sans balancer.",
  ], "Se pencher très en arrière pour tirer plus lourd.",
  "Muscle le dos et les bras avec une prise souvent plus confortable."],
  "pullover-poulie": [[
    "Face à la poulie haute, barre en main, bras presque tendus, buste un peu penché.",
    "Ramène la barre vers les cuisses en arc de cercle, sans plier les coudes.",
    "Remonte lentement jusqu'à hauteur de tête.",
  ], "Plier les coudes et pousser vers le bas comme pour les triceps.",
  "Muscle le grand muscle du dos sans faire travailler les biceps."],
  "pullover-haltere": [[
    "Allonge-toi sur un banc, un haltère tenu à deux mains au-dessus de la poitrine.",
    "Descends l'haltère derrière la tête, bras presque tendus, sans cambrer.",
    "Ramène-le au-dessus de la poitrine en gardant les bras fixes.",
  ], "Descendre trop loin en creusant le bas du dos.",
  "Étire et muscle le dos et la poitrine en un seul geste."],

  // ——— Haut du corps : bras ———
  "curl-biceps-barre": [[
    "Debout, barre en main paumes vers l'avant, coudes le long du corps.",
    "Monte la barre vers les épaules sans avancer les coudes.",
    "Redescends lentement jusqu'aux bras tendus.",
  ], "Se balancer en arrière pour monter la barre.",
  "Muscle les biceps, qui servent à porter et à tirer."],
  "curl-halteres": [[
    "Debout, un haltère dans chaque main, bras le long du corps.",
    "Monte l'haltère en tournant la paume vers le haut, coude fixe.",
    "Redescends lentement jusqu'au bras tendu.",
  ], "Décoller les coudes du corps et donner de l'élan.",
  "Muscle les biceps, chaque bras de son côté."],
  "curl-marteau": [[
    "Debout, un haltère dans chaque main, pouces vers le haut.",
    "Monte l'haltère vers l'épaule sans tourner le poignet, coude fixe.",
    "Redescends lentement jusqu'au bras tendu.",
  ], "Balancer le buste pour monter les haltères.",
  "Muscle biceps et avant-bras, pour une prise plus solide."],
  "curl-poulie": [[
    "Face à la poulie basse, barre ou poignée en main, coudes le long du corps.",
    "Monte vers les épaules sans avancer les coudes.",
    "Redescends lentement, en gardant la tension.",
  ], "Reculer le buste pour tirer avec le dos.",
  "Muscle les biceps avec une tension continue tout le long du geste."],
  "curl-incline": [[
    "Banc incliné vers 45°, dos collé, bras pendants derrière le buste.",
    "Monte les haltères sans avancer les coudes.",
    "Redescends lentement jusqu'aux bras tendus.",
  ], "Avancer les coudes ou décoller les épaules du banc.",
  "Étire et muscle les biceps plus fortement que debout."],
  "curl-pupitre": [[
    "Assieds-toi, arrière des bras bien posé sur le pupitre.",
    "Monte la barre vers les épaules sans décoller les bras.",
    "Redescends lentement, sans tendre complètement les bras en bas.",
  ], "Laisser tomber la barre en bas et tendre le bras d'un coup.",
  "Muscle les biceps : le pupitre empêche de s'aider avec le dos."],
  "curl-elastique": [[
    "Debout, pieds sur l'élastique, une extrémité dans chaque main.",
    "Monte les mains vers les épaules, coudes fixes le long du corps.",
    "Redescends lentement en gardant la tension.",
  ], "Laisser l'élastique ramener les bras d'un coup.",
  "Muscle les biceps avec un simple élastique, chez toi."],
  "extension-triceps-poulie": [[
    "Face à la poulie haute, corde ou barre en main, coudes collés au corps.",
    "Pousse vers le bas jusqu'aux bras tendus, sans bouger les coudes.",
    "Remonte lentement jusqu'à avoir les avant-bras à l'horizontale.",
  ], "Avancer les coudes ou pencher le buste pour pousser avec les épaules.",
  "Muscle l'arrière des bras, qui sert à pousser."],
  "barre-front": [[
    "Allonge-toi sur un banc, barre au-dessus de la poitrine, bras tendus.",
    "Plie seulement les coudes pour descendre la barre vers le front, lentement.",
    "Tends les bras pour remonter, coudes pointés vers le plafond.",
  ], "Écarter les coudes ou descendre trop vite vers le visage.",
  "Muscle l'arrière des bras, en complément des pompes et des développés."],
  "extension-triceps-nuque": [[
    "Debout ou sur un banc, tiens un haltère à deux mains au-dessus de la tête.",
    "Plie les coudes pour descendre l'haltère derrière la tête, coudes vers le plafond.",
    "Tends les bras pour remonter, sans cambrer.",
  ], "Écarter les coudes sur les côtés ou creuser le bas du dos.",
  "Étire et muscle l'arrière des bras sur toute leur longueur."],
  "kickback-triceps": [[
    "Penche le buste, dos plat, une main sur un banc, haltère dans l'autre main.",
    "Bras collé au corps, tends l'avant-bras vers l'arrière.",
    "Reviens lentement à 90°, puis change de côté.",
  ], "Bouger tout le bras au lieu de l'avant-bras seulement.",
  "Muscle l'arrière du bras avec un haltère léger."],
  "extension-triceps-elastique": [[
    "Accroche l'élastique en hauteur, une extrémité dans chaque main, coudes collés.",
    "Tends les bras vers le bas jusqu'au bout, sans bouger les coudes.",
    "Remonte lentement en gardant la tension.",
  ], "Laisser les coudes partir vers l'avant.",
  "Muscle l'arrière des bras avec un simple élastique."],
  "curl-poignets": [[
    "Assieds-toi, avant-bras posés sur les cuisses, poignets dépassant des genoux.",
    "Monte l'haltère en pliant seulement le poignet.",
    "Redescends lentement, sans laisser tomber la charge.",
  ], "Bouger tout le bras au lieu du poignet seulement.",
  "Muscle les avant-bras, pour une prise plus solide."],

  // ——— Tronc : gainage ———
  "gainage-planche": [[
    "Avant-bras au sol, coudes sous les épaules, pieds écartés de la largeur des hanches.",
    "Corps droit de la tête aux talons, fessiers et ventre serrés.",
    "Respire normalement pendant tout le maintien.",
  ], "Laisser le bassin tomber et le dos se creuser.",
  "Muscle le ventre et le dos, pour mieux tenir dans tous les autres exercices."],
  "gainage-planche-genoux": [[
    "Avant-bras au sol, coudes sous les épaules, genoux posés au sol.",
    "Aligne genoux, hanches et épaules, ventre serré.",
    "Respire normalement pendant tout le maintien.",
  ], "Lever les fesses en l'air au lieu de garder le corps aligné.",
  "Planche plus facile, pour construire le gainage pas à pas."],
  "gainage-lateral": [[
    "Allonge-toi sur le côté, coude sous l'épaule, jambes tendues l'une sur l'autre.",
    "Monte les hanches pour aligner la tête, les hanches et les pieds.",
    "Tiens en respirant, puis change de côté.",
  ], "Laisser la hanche s'affaisser vers le sol.",
  "Muscle les côtés du ventre, qui tiennent le tronc à chaque pas."],
  "gainage-lateral-genoux": [[
    "Allonge-toi sur le côté, coude sous l'épaule, genoux pliés.",
    "Pousse la hanche vers le haut pour aligner épaules, hanches et genoux.",
    "Tiens en respirant, puis change de côté.",
  ], "Laisser le buste basculer vers l'avant.",
  "Gainage latéral plus facile, pour débuter."],
  "dead-bug": [[
    "Allonge-toi sur le dos, bras tendus vers le plafond, genoux pliés à 90° en l'air.",
    "Allonge lentement un bras et la jambe opposée vers le sol, bas du dos collé.",
    "Reviens au centre, puis change de côté.",
  ], "Laisser le bas du dos se décoller du sol.",
  "Aide à garder le ventre ferme pendant que bras et jambes bougent."],
  "bird-dog": [[
    "Mets-toi à quatre pattes, mains sous les épaules, genoux sous les hanches.",
    "Allonge un bras devant et la jambe opposée derrière, sans bouger le bassin.",
    "Reviens lentement, puis change de côté.",
  ], "Lever la jambe trop haut en creusant le dos.",
  "Muscle le dos et le ventre ensemble, et apprend à rester stable."],
  "pallof": [[
    "De profil à la poulie, poignée à deux mains contre la poitrine, pieds écartés.",
    "Pousse les mains droit devant toi sans laisser le buste tourner.",
    "Ramène lentement, fais tes répétitions, puis change de côté.",
  ], "Laisser la poulie faire pivoter le buste.",
  "Apprend au ventre à résister à la rotation, utile pour porter et pousser."],
  "roue-abdos": [[
    "À genoux sur un tapis, mains sur la roue sous les épaules.",
    "Roule vers l'avant seulement tant que ton dos reste plat.",
    "Reviens en serrant le ventre et les fessiers.",
  ], "Aller trop loin : le bas du dos se creuse.",
  "Muscle fortement le ventre. À garder pour quand la planche devient facile."],
  "hollow": [[
    "Allonge-toi sur le dos, bas du dos plaqué au sol.",
    "Décolle épaules et jambes, bras tendus vers l'arrière ou le long du corps.",
    "Tiens en respirant. Plie les genoux si le dos se décolle.",
  ], "Laisser le bas du dos se décoller du sol.",
  "Muscle tout le ventre en une seule position, sans matériel."],
  "shoulder-taps": [[
    "En position de pompe, bras tendus, pieds écartés pour plus de stabilité.",
    "Touche l'épaule opposée avec une main, puis l'autre, en alternant.",
    "Garde le bassin immobile, sans balancer d'un côté à l'autre.",
  ], "Balancer les hanches à chaque touche.",
  "Muscle le ventre et les épaules en résistant au déséquilibre."],

  // ——— Tronc : abdominaux et dos ———
  "crunch": [[
    "Allonge-toi sur le dos, genoux pliés, pieds au sol, mains sur les tempes.",
    "Enroule le haut du dos en décollant les épaules, regard vers le plafond.",
    "Redescends lentement, sans tirer sur la nuque.",
  ], "Tirer sur la tête avec les mains.",
  "Muscle l'avant du ventre, sans matériel."],
  "crunch-velo": [[
    "Allonge-toi sur le dos, mains sur les tempes, jambes levées, genoux pliés.",
    "Amène un coude vers le genou opposé en tendant l'autre jambe.",
    "Alterne de chaque côté, lentement et sans tirer sur la nuque.",
  ], "Aller trop vite en tirant sur la nuque.",
  "Muscle l'avant et les côtés du ventre en un seul exercice."],
  "crunch-oblique": [[
    "Allonge-toi sur le dos, genoux pliés, pieds au sol, mains sur les tempes.",
    "Enroule le haut du dos en amenant une épaule vers le genou opposé.",
    "Redescends lentement, puis change de côté.",
  ], "Tirer sur la nuque avec les mains au lieu d'enrouler le buste.",
  "Muscle les côtés du ventre, qui aident à tourner et à garder le buste stable."],
  "releve-jambes": [[
    "Allonge-toi sur le dos, mains sous les fesses, jambes tendues.",
    "Monte les jambes jusqu'à la verticale, bas du dos collé au sol.",
    "Redescends lentement, sans laisser le dos se creuser.",
  ], "Descendre les jambes trop bas : le bas du dos se creuse.",
  "Muscle le bas du ventre et l'avant des hanches."],
  "releve-genoux-suspendu": [[
    "Suspends-toi à la barre, bras tendus, sans te balancer.",
    "Monte les genoux vers la poitrine en enroulant le bassin.",
    "Redescends lentement, sans élan.",
  ], "Se balancer pour monter les jambes.",
  "Muscle le ventre et renforce la prise des mains."],
  "releve-jambes-suspendu": [[
    "Suspends-toi à la barre, bras tendus, sans te balancer.",
    "Monte les jambes tendues jusqu'à l'horizontale en enroulant le bassin.",
    "Redescends lentement, sans élan, jusqu'à la verticale.",
  ], "Lancer les jambes avec un balancement au lieu de les monter.",
  "Muscle fort le ventre et l'avant des hanches, et renforce la prise des mains."],
  "toes-to-bar": [[
    "Suspends-toi à la barre, bras tendus, mains écartées comme tes épaules.",
    "Gaine-toi et monte les pieds jusqu'à toucher la barre, jambes presque tendues.",
    "Redescends en contrôlant, puis enchaîne sans lâcher la barre.",
  ], "Plier les bras ou s'arrêter à mi-hauteur : les pieds doivent toucher la barre.",
  "Muscle tout le ventre et renforce les épaules et la prise des mains."],
  "crunch-poulie": [[
    "À genoux face à la poulie haute, corde tenue près de la tête.",
    "Enroule le buste vers le sol en rapprochant les coudes des genoux.",
    "Remonte lentement, sans t'asseoir sur les talons.",
  ], "Tirer avec les bras ou s'asseoir sur les talons au lieu d'enrouler le dos.",
  "Muscle le ventre avec une charge réglable."],
  "russian-twist": [[
    "Assieds-toi, genoux pliés, buste incliné en arrière, dos plat.",
    "Tourne les épaules d'un côté puis de l'autre, mains jointes devant toi.",
    "Garde les pieds au sol pour commencer.",
  ], "Bouger seulement les bras sans tourner les épaules.",
  "Muscle les côtés du ventre, qui servent à tourner et à lancer."],
  "bucheron-poulie": [[
    "De profil à la poulie haute, poignée à deux mains, pieds écartés.",
    "Tire en diagonale vers le genou opposé, bras presque tendus, en pivotant.",
    "Reviens lentement, fais tes répétitions, puis change de côté.",
  ], "Tirer avec les bras sans faire tourner les hanches et le buste.",
  "Muscle le ventre en rotation, comme pour lancer ou frapper."],
  "superman": [[
    "Allonge-toi sur le ventre, bras tendus devant toi, front au sol.",
    "Décolle un peu bras et jambes en serrant les fessiers, regard vers le sol.",
    "Tiens deux secondes, puis redescends lentement.",
  ], "Monter trop haut en relevant la tête et en creusant fort le dos.",
  "Muscle le dos et les fessiers, sans matériel."],
  "contraction-perinee": [[
    "Assieds-toi ou allonge-toi, le ventre et les fesses relâchés.",
    "Serre le périnée comme pour retenir une envie, et tiens 5 secondes en respirant.",
    "Relâche complètement pendant 10 secondes avant de recommencer.",
  ], "Bloquer sa respiration, ou serrer les fesses et le ventre à la place.",
  "Muscle le plancher du bassin, qui soutient le ventre au quotidien et pendant l'effort."],

  // ——— Porter ———
  "farmer-walk": [[
    "Prends un haltère lourd dans chaque main, bras le long du corps.",
    "Marche à petits pas rapides, épaules basses, regard devant.",
    "Pose les haltères en pliant les jambes, dos plat.",
  ], "Laisser les épaules s'enrouler vers l'avant ou monter vers les oreilles.",
  "Muscle la prise, les épaules et le tronc, comme pour porter des courses."],
  "suitcase-carry": [[
    "Prends un haltère dans une seule main, l'autre main libre.",
    "Marche bien droit, sans te pencher du côté de la charge.",
    "Pose l'haltère en pliant les jambes, puis change de main.",
  ], "Pencher le buste du côté de l'haltère.",
  "Muscle les côtés du tronc, comme pour porter un sac d'un seul côté."],
  "poussee-traineau": [[
    "Mains sur les poignées, bras tendus, buste penché vers l'avant.",
    "Avance à petits pas puissants en poussant le sol avec l'avant du pied.",
    "Garde le dos plat et le regard vers le sol, un peu devant toi.",
  ], "Lever les fesses et arrondir le dos au lieu de pousser avec les jambes.",
  "Muscle cuisses et fessiers et fait monter le souffle en quelques mètres."],
  "tirage-traineau": [[
    "Attache les sangles au traîneau et tiens-les à deux mains, bras tendus.",
    "Recule à petits pas, genoux fléchis, en poussant dans l'avant du pied.",
    "Garde les sangles tendues et le buste droit sur toute la distance.",
  ], "Tirer avec les bras en se penchant en arrière au lieu de reculer avec les jambes.",
  "Muscle surtout l'avant des cuisses et fait monter le souffle."],

  // ——— Tout le corps ———
  "thruster": [[
    "Un haltère dans chaque main à hauteur d'épaules, pieds largeur d'épaules.",
    "Descends en squat, dos plat, coudes hauts.",
    "Remonte d'un élan et pousse les haltères au-dessus de la tête.",
  ], "Pousser avec les bras seulement, sans l'élan des jambes.",
  "Fait travailler tout le corps en un geste et fait monter le souffle."],
  "wall-ball": [[
    "Face à un mur, médecine-ball contre la poitrine, pieds largeur d'épaules.",
    "Descends en squat, puis remonte et lance la balle vers une cible en hauteur.",
    "Rattrape la balle et enchaîne directement le squat suivant.",
  ], "Lancer seulement avec les bras, sans pousser avec les jambes.",
  "Fait travailler jambes, épaules et souffle en même temps."],
  "power-clean": [[
    "Pieds largeur de hanches, barre contre les tibias, dos plat, bras tendus.",
    "Pousse fort dans le sol et redresse-toi d'un coup en haussant les épaules.",
    "Passe vite les coudes sous la barre et rattrape-la sur l'avant des épaules.",
  ], "Tirer la barre avec les bras au lieu de l'élan des jambes et des hanches.",
  "Rend tout le corps explosif : sauter, sprinter, soulever d'un coup."],
  "arrache": [[
    "Prise très large, barre contre les tibias, dos plat, bras tendus.",
    "Pousse fort dans le sol et redresse-toi d'un coup, barre près du corps.",
    "Passe sous la barre et reçois-la bras tendus au-dessus de la tête, puis redresse-toi.",
  ], "Laisser la barre s'éloigner du corps pendant la montée.",
  "Rend tout le corps explosif et demande des épaules souples et de l'équilibre."],

  // ——— Cardio au poids du corps ———
  "burpees": [[
    "Accroupis-toi et pose les mains au sol devant toi.",
    "Saute les pieds en arrière en position de planche, puis ramène-les.",
    "Relève-toi et fais un petit saut, bras au-dessus de la tête.",
  ], "Laisser le dos se creuser en arrivant en planche.",
  "Fait monter le souffle très vite, en faisant travailler tout le corps."],
  "burpees-sans-saut": [[
    "Accroupis-toi et pose les mains au sol devant toi.",
    "Recule un pied puis l'autre jusqu'à la planche, puis ramène-les un par un.",
    "Relève-toi et lève les bras, sans sauter.",
  ], "Aller trop vite et perdre l'alignement en planche.",
  "Burpees plus doux, sans saut ni choc pour les articulations."],
  "mountain-climbers": [[
    "En position de pompe, bras tendus, épaules au-dessus des mains.",
    "Ramène un genou vers la poitrine, puis l'autre, en alternant vite.",
    "Garde le bassin bas et stable.",
  ], "Lever les fesses très haut ou faire rebondir le bassin.",
  "Fait monter le souffle et travailler le gainage."],
  "jumping-jacks": [[
    "Debout, pieds joints, bras le long du corps.",
    "Saute en écartant les pieds et en levant les bras au-dessus de la tête.",
    "Saute à nouveau pour revenir, en atterrissant sur l'avant du pied.",
  ], "Atterrir lourdement sur les talons, jambes raides.",
  "Fait monter le souffle et échauffe tout le corps."],
  "jacks-sans-saut": [[
    "Debout, pieds joints, bras le long du corps.",
    "Écarte un pied sur le côté en levant les bras au-dessus de la tête.",
    "Reviens, puis écarte l'autre pied, à un rythme régulier.",
  ], "Hausser les épaules vers les oreilles en levant les bras.",
  "Échauffe tout le corps sans sauter, discret pour les voisins."],
  "high-knees": [[
    "Cours sur place en montant les genoux à hauteur des hanches.",
    "Reste sur l'avant des pieds, buste droit.",
    "Accompagne avec les bras, comme en courant.",
  ], "Pencher le buste en arrière pour monter les genoux.",
  "Fait monter le souffle et échauffe les hanches et les mollets."],
  "medecine-ball-slam": [[
    "Prends une balle qui ne rebondit pas, à deux mains, pieds largeur d'épaules.",
    "Monte la balle au-dessus de la tête, bras tendus.",
    "Lance-la au sol de tout le corps, puis ramasse-la en pliant les jambes.",
  ], "Ramasser la balle en arrondissant le dos, jambes tendues.",
  "Fait travailler tout le corps de façon explosive, et ça défoule."],
  "battle-rope": [[
    "Pieds largeur d'épaules, genoux fléchis, un bout de corde dans chaque main.",
    "Fais des vagues rapides et régulières en alternant les bras.",
    "Garde le dos plat et le buste stable.",
  ], "Rester jambes tendues, buste penché : le dos fatigue vite.",
  "Fait monter le souffle en faisant travailler épaules, bras et tronc."],

  // ——— Sauts ———
  "squat-saute": [[
    "Pieds largeur d'épaules, descends en squat.",
    "Saute le plus haut possible en tendant les jambes.",
    "Atterris en douceur, genoux souples, et enchaîne.",
  ], "Atterrir jambes raides ou genoux qui rentrent vers l'intérieur.",
  "Rend les jambes plus vives et plus puissantes pour sauter et courir."],
  "fentes-sautees": [[
    "Mets-toi en fente, un pied devant, un pied derrière.",
    "Saute et change de jambe en l'air.",
    "Atterris en douceur en fente, genou avant au-dessus du pied.",
  ], "Atterrir lourdement, genou avant qui rentre vers l'intérieur.",
  "Rend les jambes plus vives et fait monter le souffle."],
  "box-jump": [[
    "Face à une box stable, basse pour commencer, pieds largeur de hanches.",
    "Balance les bras et saute pour atterrir en douceur, pieds à plat sur la box.",
    "Redescends en marchant, jamais en sautant en arrière.",
  ], "Choisir une box trop haute et atterrir en squat très bas.",
  "Rend les jambes plus puissantes, avec un atterrissage plus doux qu'au sol."],
  "pogo": [[
    "Debout, pieds largeur de hanches, genoux presque tendus.",
    "Fais de petits rebonds rapides sur l'avant des pieds.",
    "Garde les talons juste au-dessus du sol et le buste droit.",
  ], "Plier beaucoup les genoux : ce sont les chevilles qui doivent rebondir.",
  "Muscle mollets et chevilles, et prépare aux sauts et à la course."],
  "sauts-lateraux": [[
    "Debout sur une jambe, genou légèrement fléchi.",
    "Bondis de côté et atterris sur l'autre jambe.",
    "Stabilise-toi une seconde à l'atterrissage, puis repars de l'autre côté.",
  ], "Atterrir avec le genou qui rentre vers l'intérieur.",
  "Fait travailler l'équilibre et les appuis de côté, utiles dans beaucoup de sports."],

  // ——— Cardio ———
  "course": [[
    "Commence par 5 à 10 minutes de marche rapide ou de course très lente.",
    "Cours à une allure où tu peux parler en phrases courtes.",
    "Fais de petits pas légers sous ton corps, bras relâchés.",
  ], "Partir trop vite et devoir s'arrêter au bout de quelques minutes.",
  "Fait progresser le souffle et l'endurance, et se pratique partout."],
  "course-fractionnee": [[
    "Échauffe-toi 10 minutes en courant doucement.",
    "Alterne accélérations et récupérations, selon les durées prévues.",
    "Garde la même allure sur chaque accélération, sans tout donner à la première.",
  ], "Partir trop fort sur la première accélération et ne plus tenir ensuite.",
  "Fait progresser l'endurance et la vitesse en peu de temps."],
  "sprint": [[
    "Échauffe-toi bien : course lente, montées de genoux, quelques accélérations.",
    "Cours vite sur la distance prévue, épaules relâchées, bras actifs.",
    "Récupère complètement en marchant avant le sprint suivant.",
  ], "Sprinter sans échauffement, ou sans récupérer assez entre deux sprints.",
  "Développe la vitesse et la puissance des jambes."],
  "marche": [[
    "Marche à ton rythme, dehors ou à l'intérieur, avec des chaussures confortables.",
    "Garde le dos droit, les épaules relâchées, et laisse les bras se balancer.",
    "Tu dois pouvoir parler en marchant : si le souffle te manque, ralentis.",
  ], "Partir trop vite et devoir s'arrêter au bout de quelques minutes.",
  "Fait bouger tout le corps en douceur, sans choc ni matériel."],
  "marche-rapide": [[
    "Marche assez vite pour que le souffle s'accélère, en pouvant encore parler.",
    "Fais des pas rapides, bras pliés qui accompagnent le mouvement.",
    "Pose le talon puis déroule le pied jusqu'à la pointe.",
  ], "Faire de trop grands pas au lieu de pas plus rapides.",
  "Fait progresser le souffle en douceur, sans choc ni matériel."],
  "marche-inclinee": [[
    "Règle une pente modérée et une vitesse où tu marches sans courir.",
    "Marche droit, sans te tenir aux poignées.",
    "Augmente la pente petit à petit au fil des séances.",
  ], "Se tenir aux poignées, ce qui enlève une bonne partie de l'effort.",
  "Fait monter le souffle sans courir, avec peu de chocs."],
  "velo": [[
    "Règle la selle : jambe presque tendue quand la pédale est en bas.",
    "Pédale à un rythme régulier, buste stable, épaules relâchées.",
    "Règle la résistance pour pouvoir parler en phrases courtes.",
  ], "Régler la selle trop bas : les genoux remontent trop et fatiguent.",
  "Travaille le souffle et les jambes sans choc pour les articulations."],
  "velo-air": [[
    "Règle la selle : jambe presque tendue en bas du coup de pédale.",
    "Pousse et tire les poignées en même temps que tu pédales.",
    "Plus tu vas vite, plus c'est dur : dose ton effort dès le départ.",
  ], "Partir à fond : la résistance monte très vite et on s'épuise.",
  "Fait travailler bras et jambes ensemble et fait monter le souffle très vite."],
  "rameur": [[
    "Sangle les pieds, puis pousse d'abord avec les jambes, dos plat.",
    "Bascule ensuite un peu le buste en arrière et tire la poignée vers le bas des côtes.",
    "Reviens dans l'ordre inverse : bras, buste, puis jambes.",
  ], "Tirer avec les bras avant d'avoir poussé avec les jambes.",
  "Fait travailler tout le corps et le souffle, sans choc."],
  "elliptique": [[
    "Monte sur les pédales, mains sur les poignées mobiles.",
    "Pousse dans les talons, buste droit, en accompagnant avec les bras.",
    "Règle la résistance pour pouvoir parler en phrases courtes.",
  ], "Se pencher en avant et s'appuyer de tout son poids sur les poignées.",
  "Travaille le souffle avec un mouvement doux pour les articulations."],
  "ski-erg": [[
    "Debout face à la machine, une poignée dans chaque main, bras en l'air.",
    "Tire vers le bas en pliant un peu les hanches et les genoux, ventre serré.",
    "Remonte bras et buste en contrôlant, puis recommence.",
  ], "Tirer seulement avec les bras, sans engager le buste.",
  "Fait travailler le haut du corps et le souffle, sans choc."],
  "corde-a-sauter": [[
    "Règle la corde : pieds au milieu, les poignées arrivent aux aisselles.",
    "Fais de petits sauts sur l'avant des pieds, coudes près du corps.",
    "Fais tourner la corde avec les poignets, pas avec les bras.",
  ], "Sauter trop haut et atterrir sur les talons.",
  "Fait monter le souffle et travaille la coordination et les mollets."],
  "double-unders": [[
    "Tiens la corde coudes près du corps, ce sont les poignets qui la font tourner.",
    "Saute un peu plus haut qu'un saut simple, jambes presque tendues.",
    "Accélère les poignets pour que la corde passe deux fois sous tes pieds.",
  ], "Replier les genoux vers l'arrière au lieu de sauter droit.",
  "Fait monter le souffle et travaille la coordination et la vitesse des pieds."],
  "stepper": [[
    "Monte à un rythme régulier, en posant tout le pied sur chaque marche.",
    "Garde le buste droit, la main sur la rampe seulement pour l'équilibre.",
    "Redescends calmement, en tenant la rampe si besoin.",
  ], "Monter sur la pointe des pieds en se penchant en avant.",
  "Muscle les jambes et fait monter le souffle, avec un simple escalier."],
  "natation": [[
    "Commence par quelques longueurs lentes pour t'échauffer.",
    "Nage à une allure régulière, en calant ta respiration sur tes mouvements.",
    "Fais une pause au bord dès que ta technique se dégrade.",
  ], "Retenir son souffle sous l'eau au lieu d'expirer : on s'essouffle vite.",
  "Travaille le souffle et tout le corps, sans choc pour les articulations."],

  // ——— Mobilité et étirements ———
  "chat-vache": [[
    "Mets-toi à quatre pattes, mains sous les épaules, genoux sous les hanches.",
    "En expirant, arrondis le dos et rentre le menton.",
    "En inspirant, creuse doucement le dos et regarde devant toi.",
  ], "Aller trop vite, sans suivre sa respiration.",
  "Assouplit tout le dos en douceur, au début de la séance ou au réveil."],
  "rotation-thoracique": [[
    "Allonge-toi sur le côté, genoux pliés à 90°, bras tendus devant toi.",
    "Ouvre le bras du dessus vers l'autre côté en le suivant du regard.",
    "Garde les genoux au sol, puis reviens lentement.",
  ], "Laisser les genoux se décoller pour tourner plus loin.",
  "Assouplit le haut du dos, utile pour tourner le buste et lever les bras."],
  "extension-thoracique": [[
    "Allonge-toi sur le dos, rouleau sous le haut du dos, fesses au sol.",
    "Mains derrière la tête, bascule doucement en arrière au-dessus du rouleau.",
    "Déplace le rouleau un peu plus haut ou plus bas, jamais sous le bas du dos.",
  ], "Placer le rouleau sous le bas du dos et le creuser.",
  "Assouplit le haut du dos, souvent raide quand on reste assis longtemps."],
  "mobilite-hanches": [[
    "Assieds-toi, une jambe pliée à 90° devant toi, l'autre pliée à 90° sur le côté.",
    "Bascule les deux genoux de l'autre côté, sans t'aider des mains si possible.",
    "Garde le buste droit et va lentement, d'un côté à l'autre.",
  ], "S'affaisser en arrondissant le dos.",
  "Assouplit les hanches, dans les deux sens de rotation."],
  "fente-basse": [[
    "Pose un genou au sol sur un coussin, l'autre pied devant toi.",
    "Avance doucement le bassin jusqu'à sentir l'étirement à l'avant de la hanche.",
    "Serre le fessier de la jambe arrière, sans creuser le dos. Puis change de côté.",
  ], "Creuser le bas du dos au lieu d'avancer le bassin.",
  "Étire l'avant des hanches, souvent raide quand on reste assis longtemps."],
  "etirement-ischios": [[
    "Assieds-toi, une jambe tendue devant toi, l'autre pliée.",
    "Dos long, penche-toi en avant depuis les hanches.",
    "Arrête-toi à la première tension et respire, puis change de jambe.",
  ], "Arrondir le dos pour aller chercher les orteils.",
  "Étire l'arrière des cuisses, souvent raide après la course ou en position assise."],
  "etirement-fessiers": [[
    "Allonge-toi sur le dos et pose une cheville sur le genou opposé.",
    "Attrape l'arrière de l'autre cuisse et rapproche-la doucement de toi.",
    "Respire lentement en gardant la position, puis change de côté.",
  ], "Tirer fort, ou décoller la tête et les épaules du sol.",
  "Étire les fessiers et le côté de la hanche, après la course ou les squats."],
  "etirement-quadriceps": [[
    "Debout, une main contre un mur, attrape une cheville derrière toi.",
    "Rapproche le talon de la fesse, genoux côte à côte, bassin droit.",
    "Respire en gardant la position, puis change de jambe.",
  ], "Cambrer le bas du dos ou écarter le genou sur le côté.",
  "Étire l'avant des cuisses, très sollicité en course, à vélo et en squat."],
  "etirement-mollets": [[
    "Face à un mur, mains contre le mur, un pied en arrière.",
    "Jambe arrière tendue, talon au sol, avance doucement le bassin.",
    "Respire en gardant la position, puis change de jambe.",
  ], "Décoller le talon arrière du sol.",
  "Étire les mollets, très sollicités en marche, en course et en sauts."],
  "mobilite-chevilles": [[
    "Face à un mur, pose un pied à environ une main du mur.",
    "Avance le genou vers le mur sans décoller le talon.",
    "Reviens, recule un peu le pied si c'est facile, puis change de côté.",
  ], "Laisser le talon décoller ou le genou partir vers l'intérieur.",
  "Assouplit les chevilles, pour descendre plus bas en squat et courir plus à l'aise."],
  "cercles-epaules": [[
    "Debout, bras le long du corps, épaules relâchées.",
    "Fais de grands cercles lents avec les épaules vers l'arrière.",
    "Fais ensuite le même nombre de cercles vers l'avant.",
  ], "Aller trop vite, avec de petits mouvements saccadés.",
  "Échauffe les épaules en douceur avant de pousser ou de tirer."],
  "passage-baton": [[
    "Tiens un bâton ou une serviette à deux mains, prise très large, bras tendus.",
    "Passe les bras au-dessus de la tête jusque derrière toi, sans plier les coudes.",
    "Reviens devant. Rapproche un peu les mains au fil des séances.",
  ], "Plier les coudes ou forcer avec une prise trop serrée.",
  "Assouplit les épaules pour lever les bras plus facilement."],
  "glissements-muraux": [[
    "Dos au mur, pieds un peu en avant, bras pliés contre le mur à hauteur d'épaules.",
    "Glisse les bras vers le haut en gardant le contact avec le mur.",
    "Redescends lentement, sans décoller le bas du dos.",
  ], "Creuser le bas du dos pour garder les bras contre le mur.",
  "Assouplit les épaules et réveille le haut du dos."],
  "etirement-pectoraux": [[
    "Pose l'avant-bras contre un mur ou un montant, coude à hauteur d'épaule.",
    "Tourne doucement le buste dans l'autre sens jusqu'à sentir l'étirement.",
    "Respire en gardant la position, puis change de côté.",
  ], "Tourner trop loin et trop vite : la tension doit rester confortable.",
  "Étire la poitrine et l'avant des épaules, souvent raides quand on reste assis."],
  "etirement-nuque": [[
    "Sur une chaise ou debout, relâche les épaules.",
    "Penche lentement l'oreille vers une épaule, puis vers l'autre.",
    "Tourne doucement la tête à droite puis à gauche, sans forcer.",
  ], "Faire de grands cercles rapides avec la tête ou tirer dessus avec les mains.",
  "Détend la nuque, utile après de longues heures devant un écran."],
  "posture-enfant": [[
    "À genoux, écarte un peu les genoux et assieds-toi sur les talons.",
    "Allonge les bras devant toi et pose le front au sol.",
    "Respire lentement en gonflant le dos à chaque inspiration.",
  ], "Forcer pour coller les fesses aux talons : un coussin aide.",
  "Relâche le dos et les hanches, et aide à ralentir le souffle."],
  "genoux-poitrine": [[
    "Allonge-toi sur le dos et ramène les genoux vers la poitrine.",
    "Tiens-les avec les mains, sans tirer fort.",
    "Berce-toi doucement de gauche à droite, en respirant.",
  ], "Tirer fort sur les genoux ou décoller la tête du sol.",
  "Détend le bas du dos en douceur, en fin de séance."],
  "squat-profond-tenu": [[
    "Pieds un peu plus larges que les épaules, pointes légèrement ouvertes.",
    "Descends le plus bas possible, talons au sol, coudes contre l'intérieur des genoux.",
    "Tiens en respirant. Accroche-toi à un appui si tu perds l'équilibre.",
  ], "Décoller les talons ou arrondir fort le dos.",
  "Assouplit hanches et chevilles, pour descendre plus bas en squat."],
  "respiration": [[
    "Allonge-toi ou assieds-toi confortablement, une main sur le ventre.",
    "Inspire 4 secondes par le nez en gonflant le ventre.",
    "Expire lentement 6 secondes, puis recommence.",
  ], "Respirer avec le haut de la poitrine en haussant les épaules.",
  "Aide à te calmer et à récupérer après l'effort."],
  "equilibre-une-jambe": [[
    "Mets-toi près d'un mur ou d'une chaise, au cas où.",
    "Lève un pied et tiens sur l'autre jambe, genou légèrement fléchi.",
    "Regarde un point fixe devant toi, puis change de jambe.",
  ], "Bloquer le genou d'appui ou regarder ses pieds.",
  "Fait travailler l'équilibre et la stabilité des chevilles."],
  "marche-talon-pointe": [[
    "Marche en posant le talon juste devant la pointe de l'autre pied.",
    "Écarte un peu les bras et regarde devant toi.",
    "Reste près d'un mur au début, pour pouvoir te rattraper.",
  ], "Regarder ses pieds, ce qui fait perdre l'équilibre.",
  "Fait travailler l'équilibre en marchant, pour te sentir plus stable au quotidien."],
});

/** Ids d'exercice qui ont une fiche (pour les tests). */
export const HOWTO_IDS = Object.freeze(Object.keys(HOWTO));

/**
 * Fiche « Comment faire ? » d'un exercice de la bibliothèque : `steps` (2 ou 3 consignes), `mistake` (l'erreur la plus
 * fréquente), `why` (à quoi sert l'exercice). Renvoie une copie : la modifier ne change rien ici.
 * @param {string|null|undefined} exerciseId
 * @returns {HowTo|null} null pour un id inconnu (exercice libre écrit par le coach) ou absent.
 */
export function howTo(exerciseId) {
  if (typeof exerciseId !== "string" || !Object.prototype.hasOwnProperty.call(HOWTO, exerciseId)) return null;
  const [steps, mistake, why] = HOWTO[exerciseId];
  return { steps: [...steps], mistake, why };
}
