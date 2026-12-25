// @ts-check
// Pour qui débute (niveau Essentiel) : ce que l'on fait, en une phrase sans jargon (ED-09) ; le même mouvement en plus
// facile, pour « Trop difficile » dans Remplacer (EQ-06) ; le dessin du geste, position de départ et d'arrivée, pour
// « Comment faire ? » (EQ-27, ED-31). Petit module à part : la fiche complète (howto.js, 70 ko) reste chargée à la
// demande, le dessin s'affiche tout de suite.
import { EXERCISES, getExercise, isFeasible } from "./exercises.js";
import { COMPUTED_DRAWINGS, COMPUTED_CAPS } from "./drawings.js";

/** @typedef {import("./exercises.js").Exercise} Exercise */

/* ================= Une phrase simple ================= */

/**
 * Ce que l'on fait, en une phrase sans jargon, pour les exercices des programmes Essentiel et leurs variantes faciles
 * (ED-09) : affichée sous le nom (« Squat goblet » ne dit rien à qui débute).
 * @type {Readonly<Record<string, string>>}
 */
const PLAIN = Object.freeze({
  "squat-goblet": "Tu t'accroupis puis tu te relèves, un poids tenu contre la poitrine.",
  "squat-pdc": "Tu t'accroupis puis tu te relèves, sans poids, comme pour t'asseoir.",
  "assis-debout": "Tu t'assois sur une chaise puis tu te relèves, sans t'aider des mains si tu peux.",
  "chaise-murale": "Dos au mur, cuisses presque à l'horizontale, comme sur une chaise invisible : tu tiens.",
  "squat": "Tu t'accroupis puis tu te relèves, une barre posée sur le haut du dos.",
  "presse-cuisses": "À la machine : tu pousses une plateforme avec les jambes, puis tu reviens lentement.",
  "pompes": "Mains au sol, corps droit : tu descends la poitrine vers le sol, puis tu remontes.",
  "pompes-inclinees": "Des pompes les mains posées en hauteur (table, plan de travail) : c'est plus facile.",
  "pompes-murales": "Des pompes debout, les mains contre un mur.",
  "pompes-genoux": "Des pompes avec les genoux posés au sol.",
  "developpe-couche-halteres": "Sur le dos, sur un banc : tu pousses deux haltères vers le plafond.",
  "developpe-sol": "Sur le dos, au sol : tu pousses deux haltères vers le plafond.",
  "developpe-epaules-halteres": "Tu pousses deux haltères des épaules vers le plafond, puis tu redescends.",
  "tirage-horizontal": "À la machine : tu tires une poignée vers ton ventre en serrant le haut du dos.",
  "tirage-vertical": "À la machine : tu tires une barre du haut vers ta poitrine.",
  "rowing-haltere": "Une main en appui : tu tires un haltère vers ta hanche, puis tu redescends.",
  "rowing-elastique": "Tu tires un élastique vers toi en serrant le haut du dos.",
  "superman": "Sur le ventre : tu lèves un peu les bras et les jambes, puis tu reposes.",
  "pont-fessier": "Sur le dos, genoux pliés : tu montes les fesses, puis tu redescends.",
  "pont-fessier-une-jambe": "Comme le pont fessier, en appui sur une seule jambe.",
  "hip-thrust": "Le haut du dos sur un banc : tu montes les fesses, une charge posée sur le bassin.",
  "gainage-planche": "En appui sur les avant-bras et la pointe des pieds : tu tiens le corps bien droit.",
  "gainage-planche-genoux": "En appui sur les avant-bras et les genoux : tu tiens le corps bien droit.",
  "gainage-lateral": "Sur le côté, en appui sur un avant-bras : tu tiens le corps droit.",
  "gainage-lateral-genoux": "Sur le côté, genoux pliés, en appui sur un avant-bras : tu montes la hanche et tu tiens.",
  "dead-bug": "Sur le dos, bras et jambes en l'air : tu allonges un bras et la jambe opposée, puis l'autre côté.",
  "bird-dog": "À quatre pattes : tu allonges un bras et la jambe opposée, puis l'autre côté.",
  "fentes-arriere": "Tu recules d'un grand pas et tu descends le genou vers le sol, puis tu reviens.",
  "fentes-avant": "Tu avances d'un grand pas et tu descends le genou vers le sol, puis tu reviens.",
  "split-squat": "Un pied devant, un pied derrière : tu descends le genou arrière vers le sol, puis tu remontes.",
  "step-up": "Tu montes sur une marche avec une jambe, puis tu redescends.",
  "sdt-roumain-halteres": "Haltères en main : tu penches le buste en reculant les fesses, dos droit, puis tu te redresses.",
  "cercles-epaules": "Tu fais de grands cercles avec les bras, doucement.",
  "mobilite-hanches": "Au sol, jambes pliées en Z : tu bascules les genoux d'un côté, puis de l'autre.",
  "chat-vache": "À quatre pattes : tu arrondis le dos, puis tu le creuses, doucement.",
  "mobilite-chevilles": "Face à un mur : tu avances le genou vers le mur, le talon reste au sol.",
  "rotation-thoracique": "Sur le côté, genoux pliés : tu ouvres un bras vers l'arrière en tournant le buste.",
  "velo": "Tu pédales à ton rythme.",
  "marche-rapide": "Tu marches d'un bon pas.",
  "equilibre-une-jambe": "Tu tiens debout sur une jambe, près d'un appui.",
  "glissements-muraux": "Dos au mur : tu fais glisser les bras vers le haut, puis vers le bas.",
  "etirement-mollets": "Mains au mur, une jambe tendue derrière : tu étires le mollet, puis tu changes de jambe.",
  "abduction-allongee": "Sur le côté : tu lèves la jambe du dessus, puis tu la redescends.",
  "marche-talon-pointe": "Tu marches en posant le talon juste devant les orteils de l'autre pied.",
  "respiration": "Tu respires lentement : 4 secondes pour inspirer, 6 pour expirer.",
  "ecarte-elastique": "Bras devant toi : tu écartes un élastique jusqu'à la poitrine.",
  "fente-basse": "Un genou au sol, l'autre pied devant : tu avances doucement le bassin.",
  "etirement-fessiers": "Sur le dos, une cheville posée sur le genou opposé : tu étires la fesse.",
  "posture-enfant": "À genoux, fesses vers les talons, bras allongés devant toi : tu respires.",
  "extension-thoracique": "Le haut du dos sur un rouleau : tu bascules doucement en arrière.",
  "etirement-pectoraux": "Avant-bras contre un mur : tu tournes doucement le buste de l'autre côté.",
  "etirement-nuque": "Tu bouges lentement la tête, par petits mouvements.",
  "ytw": "Sur le ventre : tu dessines les lettres Y, T puis W avec les bras.",
  "jacks-sans-saut": "Tu écartes un pied puis l'autre, en levant les bras.",
  // Ce que « Remplacer » propose dans les programmes pour débuter ou reprendre (EL1-26).
  "squat-boite": "Tu descends jusqu'à effleurer une caisse derrière toi, puis tu remontes.",
  "hack-squat": "À la machine, dos contre l'appui : tu plies les jambes, puis tu pousses avec les pieds.",
  "fentes-marchees": "Tu avances à grands pas, en descendant à chaque fois le genou arrière vers le sol.",
  "leg-curl": "À la machine : tu ramènes les talons vers les fesses, puis tu reviens lentement.",
  "leg-curl-ballon": "Sur le dos, talons sur un gros ballon : tu montes les fesses et tu ramènes le ballon vers toi.",
  "sdt-roumain": "Une barre en main : tu penches le buste en reculant les fesses, dos droit, puis tu te redresses.",
  "abduction-machine": "À la machine, assis : tu écartes les genoux, puis tu les ramènes lentement.",
  "marche-laterale-elastique": "Un élastique autour des jambes : tu fais des petits pas de côté.",
  "mollets-une-jambe": "Sur une marche, en appui sur un pied : tu montes sur la pointe, puis tu redescends.",
  "developpe-couche": "Sur le dos, sur un banc : tu descends une barre vers la poitrine, puis tu la pousses vers le haut.",
  "developpe-machine": "À la machine, assis : tu pousses deux poignées devant toi, puis tu reviens lentement.",
  "developpe-militaire": "Debout : tu pousses une barre des épaules vers le plafond, puis tu redescends.",
  "developpe-epaules-machine": "À la machine, assis : tu pousses deux poignées vers le haut, puis tu redescends.",
  "developpe-landmine": "Une barre posée au sol par un bout : tu pousses l'autre bout devant toi et vers le haut.",
  "rowing-poitrine-appuyee": "La poitrine posée sur un banc incliné : tu tires deux haltères vers toi, puis tu redescends.",
  "rowing-barre": "Le buste penché, dos droit : tu tires une barre vers ton ventre, puis tu redescends.",
  "rowing-trx": "Penché en arrière, accroché à deux sangles : tu tires la poitrine vers tes mains.",
  "tractions-assistees": "À la machine qui t'aide à monter : tu te tires vers une barre, puis tu redescends lentement.",
  "tirage-vertical-serre": "À la machine : tu tires une poignée étroite du haut vers ta poitrine.",
  "pullover-poulie": "À la machine, debout, bras presque tendus : tu ramènes une barre du haut vers tes cuisses.",
  "pallof": "De côté à la machine : tu pousses une poignée devant toi, sans laisser le buste tourner.",
  "suitcase-carry": "Un haltère dans une seule main : tu marches bien droit, puis tu changes de main.",
  "passage-baton": "Un bâton tenu à deux mains, très large : tu le passes au-dessus de la tête, bras tendus.",
  "genoux-poitrine": "Sur le dos : tu ramènes les genoux vers la poitrine et tu te berces doucement.",
  "etirement-ischios": "Au sol, une jambe tendue : tu te penches vers l'avant, dos long, sans forcer.",
  "marche": "Tu marches à ton rythme : tu peux parler en marchant.",
  "marche-inclinee": "Tu marches sur un tapis en pente, sans courir.",
  "elliptique": "Sur la machine : tu pédales debout, en poussant aussi avec les bras.",
  "rameur": "À la machine : tu pousses avec les jambes, puis tu tires la poignée vers ton ventre.",
});

/** Ce que l'on fait, en une phrase simple (« » si l'exercice n'en a pas). @param {unknown} id @returns {string} */
export function plainOf(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(PLAIN, id) ? PLAIN[id] : "";
}

/**
 * Le même mouvement en plus facile (« Trop difficile » dans Remplacer, EQ-06) : du plus proche au plus facile.
 * @type {Readonly<Record<string, string[]>>}
 */
const EASIER = Object.freeze({
  "pompes": ["pompes-genoux", "pompes-inclinees", "pompes-murales"],
  "pompes-diamant": ["pompes", "pompes-genoux"],
  "pompes-pieds-sureleves": ["pompes", "pompes-genoux"],
  "pompes-genoux": ["pompes-inclinees", "pompes-murales"],
  "pompes-inclinees": ["pompes-murales"],
  "dips": ["dips-banc", "pompes-inclinees"],
  "developpe-couche": ["developpe-couche-halteres", "developpe-machine", "pompes-genoux"],
  "developpe-couche-halteres": ["developpe-sol", "pompes-genoux", "pompes-inclinees"],
  "developpe-incline": ["developpe-incline-halteres", "developpe-couche-halteres", "pompes-inclinees"],
  "developpe-incline-halteres": ["developpe-couche-halteres", "pompes-inclinees"],
  "developpe-militaire": ["developpe-epaules-halteres", "developpe-epaules-machine"],
  "developpe-epaules-halteres": ["developpe-epaules-machine"],
  "squat": ["squat-goblet", "squat-pdc"],
  "squat-avant": ["squat-goblet", "squat-pdc"],
  "hack-squat": ["presse-cuisses", "squat-goblet"],
  "squat-smith": ["presse-cuisses", "squat-goblet"],
  "squat-sumo": ["squat-pdc", "assis-debout"],
  "squat-goblet": ["squat-pdc", "assis-debout"],
  "squat-pdc": ["assis-debout"],
  "squat-saute": ["squat-pdc", "assis-debout"],
  "squat-une-jambe": ["assis-debout", "squat-pdc"],
  "chaise-murale": ["assis-debout"],
  "fentes-avant": ["fentes-arriere", "squat-pdc", "assis-debout"],
  "fentes-arriere": ["squat-pdc", "assis-debout"],
  "fentes-marchees": ["fentes-arriere", "squat-pdc"],
  "fentes-laterales": ["squat-pdc", "assis-debout"],
  "split-squat": ["squat-pdc", "assis-debout"],
  "fentes-bulgares": ["split-squat", "fentes-arriere", "squat-pdc"],
  "fentes-sautees": ["fentes-arriere", "squat-pdc"],
  "step-up": ["assis-debout", "squat-pdc"],
  "box-jump": ["step-up", "squat-pdc"],
  "souleve-de-terre": ["sdt-roumain-halteres", "pont-fessier"],
  "sdt-roumain": ["sdt-roumain-halteres", "pont-fessier"],
  "sdt-sumo": ["sdt-roumain-halteres", "pont-fessier"],
  "sdt-trap-bar": ["sdt-roumain-halteres", "pont-fessier"],
  "good-morning": ["sdt-roumain-halteres", "pont-fessier"],
  "sdt-roumain-halteres": ["pont-fessier"],
  "sdt-une-jambe": ["sdt-roumain-halteres", "pont-fessier-une-jambe", "pont-fessier"],
  "kettlebell-swing": ["sdt-roumain-halteres", "pont-fessier"],
  "hip-thrust": ["pont-fessier"],
  "pont-fessier-une-jambe": ["pont-fessier"],
  "nordic": ["leg-curl-ballon", "pont-fessier"],
  "gainage-planche": ["gainage-planche-genoux"],
  "gainage-lateral": ["gainage-lateral-genoux"],
  "hollow": ["dead-bug"],
  "roue-abdos": ["gainage-planche", "gainage-planche-genoux"],
  "mountain-climbers": ["gainage-planche", "gainage-planche-genoux"],
  "releve-jambes": ["dead-bug"],
  "releve-genoux-suspendu": ["releve-jambes", "dead-bug"],
  "toes-to-bar": ["releve-genoux-suspendu", "releve-jambes"],
  "tractions": ["tractions-assistees", "tirage-vertical"],
  "tractions-supination": ["tractions-assistees", "tirage-vertical"],
  "rowing-barre": ["rowing-haltere", "rowing-poitrine-appuyee"],
  "rowing-inverse": ["rowing-trx", "rowing-elastique"],
  "burpees": ["burpees-sans-saut", "jacks-sans-saut"],
  "burpees-sans-saut": ["jacks-sans-saut"],
  "jumping-jacks": ["jacks-sans-saut"],
  "high-knees": ["jacks-sans-saut", "marche-rapide"],
  "course": ["marche-rapide"],
  "course-fractionnee": ["course", "marche-rapide"],
  "sprint": ["course", "marche-rapide"],
  "corde-a-sauter": ["jacks-sans-saut"],
  "double-unders": ["corde-a-sauter", "jacks-sans-saut"],
});

/**
 * Variantes plus faciles du même mouvement : d'abord celles connues pour cet exercice, sinon les exercices du même
 * mouvement qui se font au poids du corps (ou sans charge), sans matériel. Jamais l'exercice lui-même.
 * @param {unknown} id @returns {Exercise[]}
 */
export function easierFor(id) {
  const ex = getExercise(id);
  if (!ex) return [];
  const known = (EASIER[ex.id] || []).map(x => getExercise(x)).filter(e => !!e && e.id !== ex.id);
  if (known.length) return /** @type {Exercise[]} */ (known);
  if (ex.load !== "charge" && isFeasible(ex.id, [])) return [];
  return EXERCISES.filter(e => e.id !== ex.id && e.pattern === ex.pattern && e.load !== "charge" && isFeasible(e.id, []));
}

/* ================= Dessins (départ et arrivée) ================= */

/**
 * Une position dessinée, dans un cadre de 120 × 100 (sol à y = 94) : de profil tourné vers la droite, ou de face quand
 * le geste se voit mieux ainsi. `h` : centre de la tête ; `n` : traits du corps (suite de points « x,y ») ; `f` : membres du côté
 * éloigné, dessinés plus pâles ; `w` : haltères, `d` : disque de barre, `g` : poignée (points tenus en main) ;
 * `o` : objets (mur, chaise, banc, machine) et `c` : câbles, en chemins SVG.
 * @typedef {{ h: number[], n: string[], f?: string[], w?: number[][], d?: number[][], g?: number[][], o?: string[], c?: string[] }} Pose
 */
/** @typedef {{ poses: Pose[], caps: string[] }} Drawing */

/**
 * Mouvements de base, dessinés à la main : position de départ puis d'arrivée (une seule pour une position tenue).
 * @type {Readonly<Record<string, readonly Pose[]>>}
 */
const HAND_DRAWN = Object.freeze({
  "squat-goblet": [
    { h: [56, 10], n: ["65,91 56,91 57,71 56,50 56,22 61,36 64,25"], w: [[64, 25]] },
    { h: [68, 36], n: ["69,91 60,91 68,68 44,70 63,47 69,60 74,50"], w: [[74, 50]] },
  ],
  "squat-pdc": [
    { h: [56, 10], n: ["65,91 56,91 57,71 56,50 56,22 70,23 84,24"] },
    { h: [68, 36], n: ["69,91 60,91 68,68 44,70 63,47 78,48 92,48"] },
  ],
  "assis-debout": [
    { h: [46, 27], n: ["69,91 60,91 60,66 38,66 43,38 50,52 54,42"], o: ["M22 40V94M22 68H42V94"] },
    { h: [62, 10], n: ["71,91 62,91 63,71 62,50 62,22 67,36 61,31"], o: ["M22 40V94M22 68H42V94"] },
  ],
  "pompes-murales": [
    { h: [76, 15], n: ["66,91 58,91 62,72 66,52 73,26 86,27 97,28"], o: ["M101 6V94"] },
    { h: [88, 21], n: ["66,91 58,91 65,74 73,57 85,31 80,40 97,30"], o: ["M101 6V94"] },
  ],
  "pompes-inclinees": [
    { h: [94, 31], n: ["10,94 16,91 36,76 58,59 86,38 87,50 89,62"], o: ["M82 65H116M88 65V94"] },
    { h: [96, 46], n: ["10,94 16,91 36,80 59,68 88,52 77,57 89,62"], o: ["M82 65H116M88 65V94"] },
  ],
  "pompes-genoux": [
    { h: [92, 52], n: ["10,85 14,90 34,90 57,75 84,58 85,74 86,90"] },
    { h: [96, 75], n: ["10,85 14,90 34,90 58,85 88,79 76,78 88,90"] },
  ],
  "pompes": [
    { h: [94, 51], n: ["8,92 12,88 33,79 55,69 86,56 86,73 86,91"] },
    { h: [96, 77], n: ["8,92 12,88 33,86 56,83 88,80 76,77 88,91"] },
  ],
  "pont-fessier": [
    { h: [12, 85], n: ["91,90 82,90 70,70 52,89 24,89 36,90 48,90"] },
    { h: [12, 85], n: ["91,90 82,90 72,60 50,70 25,87 37,90 49,90"] },
  ],
  "gainage-planche": [
    { h: [93, 65], n: ["10,92 14,87 34,82 55,77 84,70 84,90 98,90"] },
  ],
  "gainage-planche-genoux": [
    { h: [93, 65], n: ["16,85 22,90 40,90 60,80 84,70 84,90 98,90"] },
  ],
  "gainage-lateral": [
    { h: [86, 56], n: ["10,85 14,90 30,84 48,77 78,64 78,90 92,90"], f: ["78,64 66,58 56,70"] },
  ],
  "fentes-arriere": [
    { h: [56, 10], n: ["65,91 56,91 57,71 56,50 56,22 58,37 59,51"], w: [[59, 51]] },
    { h: [52, 27], n: ["79,91 70,91 72,66 52,66 52,39 54,53 55,66"], f: ["52,66 40,88 22,86 18,91"], w: [[55, 66]] },
  ],
  "fentes-bulgares": [
    { h: [56, 10], n: ["75,91 66,91 62,68 56,46 56,22 57,36 58,50"], f: ["56,46 44,66 22,68 18,67"], w: [[58, 50]], o: ["M6 72H30M10 72V94M26 72V94"] },
    { h: [52, 26], n: ["75,91 66,91 74,68 52,64 52,38 53,52 54,66"], f: ["52,64 40,84 22,68 18,67"], w: [[54, 66]], o: ["M6 72H30M10 72V94M26 72V94"] },
  ],
  "step-up": [
    { h: [60, 15], n: ["88,77 80,77 76,58 58,52 60,26 62,40 63,52"], f: ["58,52 56,72 52,91 60,91"], o: ["M70 94V80H102V94"] },
    { h: [80, 6], n: ["88,77 80,77 80,60 80,42 80,17 82,31 83,43"], f: ["80,42 72,58 64,72 71,75"], o: ["M70 94V80H102V94"] },
  ],
  "sdt-roumain-halteres": [
    { h: [56, 10], n: ["65,91 56,91 57,71 56,50 56,22 57,36 58,50"], w: [[58, 50]] },
    { h: [80, 31], n: ["63,91 54,91 52,72 44,52 70,36 70,52 70,66"], w: [[70, 66]] },
  ],
  "sdt-roumain": [
    { h: [56, 10], n: ["65,91 56,91 57,71 56,50 56,22 57,36 58,50"], d: [[58, 50]] },
    { h: [80, 31], n: ["63,91 54,91 52,72 44,52 70,36 70,52 70,66"], d: [[70, 66]] },
  ],
  "rowing-haltere": [
    { h: [78, 38], n: ["41,91 32,91 36,72 40,52 68,44 67,58 67,72"], f: ["40,52 48,72 52,91 61,91", "68,44 76,54 84,62"], w: [[67, 72]], o: ["M80 65H112M84 65V94M108 65V94"] },
    { h: [78, 38], n: ["41,91 32,91 36,72 40,52 68,44 54,38 58,52"], f: ["40,52 48,72 52,91 61,91", "68,44 76,54 84,62"], w: [[58, 52]], o: ["M80 65H112M84 65V94M108 65V94"] },
  ],
  "developpe-epaules-halteres": [
    { h: [60, 22], n: ["60,34 60,60", "40,30 38,44 48,34 72,34 82,44 80,30", "45,91 50,91 51,76 52,60 68,60 69,76 70,91 75,91"], w: [[40, 30], [80, 30]] },
    { h: [60, 22], n: ["60,34 60,60", "44,8 45,21 48,34 72,34 75,21 76,8", "45,91 50,91 51,76 52,60 68,60 69,76 70,91 75,91"], w: [[44, 8], [76, 8]] },
  ],
  "dead-bug": [
    { h: [14, 85], n: ["80,62 76,67 56,67 54,89 26,89 27,75 28,61"], f: ["54,89 56,67 76,67 80,62", "26,89 27,75 28,61"] },
    { h: [14, 85], n: ["80,62 76,67 56,67 54,89 26,89 16,79 5,73"], f: ["54,89 75,84 96,84 100,79", "26,89 27,75 28,61"] },
  ],
  "bird-dog": [
    { h: [92, 58], n: ["22,91 26,91 46,91 46,62 82,62 82,77 82,91"] },
    { h: [92, 56], n: ["8,66 10,62 28,62 46,62 82,62 82,77 82,91"], f: ["46,62 46,91 26,91 22,91", "82,62 96,58 110,54"] },
  ],
  "chat-vache": [
    { h: [90, 72], n: ["22,91 26,91 46,91 46,62 64,50 82,62 82,77 82,91"] },
    { h: [91, 54], n: ["22,91 26,91 46,91 46,62 64,70 82,62 82,77 82,91"] },
  ],
  "superman": [
    { h: [96, 86], n: ["11,86 16,89 36,89 56,89 84,89 99,89 112,89"] },
    { h: [95, 77], n: ["12,79 17,82 36,87 56,89 84,83 99,79 112,74"] },
  ],
  "mobilite-chevilles": [
    { h: [66, 26], n: ["93,91 84,91 84,68 62,64 64,38 78,44 93,40"], f: ["62,64 54,90 34,90 30,88"], o: ["M100 6V94"] },
    { h: [80, 27], n: ["93,91 84,91 97,72 76,65 78,39 90,48 97,38"], f: ["76,65 68,90 48,90 44,88"], o: ["M100 6V94"] },
  ],
  "tirage-horizontal": [
    { h: [38, 29], n: ["77,67 74,75 56,62 34,67 36,41 51,44 66,46"], g: [[66, 46]], o: ["M18 94V70H44V94", "M80 56L80 84", "M108 14L108 94"], c: ["M66 46L108 46"] },
    { h: [38, 29], n: ["77,67 74,75 56,62 34,67 36,41 24,46 40,52"], g: [[40, 52]], o: ["M18 94V70H44V94", "M80 56L80 84", "M108 14L108 94"], c: ["M40 52L108 46"] },
  ],
  "tirage-vertical": [
    { h: [44, 30], n: ["78,91 70,90 68,64 46,67 47,41 58,28 60,14"], g: [[60, 14]], o: ["M36 94V70H60V94"], c: ["M60 14L60 1"] },
    { h: [44, 29], n: ["78,91 70,90 68,64 46,67 45,41 42,55 52,44"], g: [[52, 44]], o: ["M36 94V70H60V94"], c: ["M52 44L60 1"] },
  ],
});

/**
 * Tous les dessins : ceux faits à la main, et pour chaque autre exercice de la bibliothèque une position calculée
 * dans le même style (drawings.js, ED-31). Les pompes diamant reprennent le dessin des pompes : vues de profil, seul
 * l'écart des mains change.
 * @type {Readonly<Record<string, readonly Pose[]>>}
 */
const DRAWINGS = Object.freeze({ ...COMPUTED_DRAWINGS, "pompes-diamant": HAND_DRAWN["pompes"], ...HAND_DRAWN });

/** Légendes quand « Départ » / « Arrivée » ne disent pas assez. @type {Readonly<Record<string, readonly string[]>>} */
const DRAWING_CAPS = Object.freeze({
  ...COMPUTED_CAPS,
  "chat-vache": ["Dos rond", "Dos creux"],
  "dead-bug": ["Départ", "Bras et jambe opposés"],
  "bird-dog": ["Départ", "Bras et jambe opposés"],
  "mobilite-chevilles": ["Départ", "Genou vers le mur"],
});

/** Ids d'exercice qui ont un dessin (pour les tests). */
export const DRAWING_IDS = Object.freeze(Object.keys(DRAWINGS));

/**
 * Dessin d'un exercice : 1 ou 2 positions et leurs légendes (« Départ », « Arrivée », ou « Tiens la position »).
 * Renvoie une copie : la modifier ne change rien ici.
 * @param {string|null|undefined} exerciseId
 * @returns {Drawing|null} null quand l'exercice n'a pas de dessin.
 */
export function drawingOf(exerciseId) {
  if (typeof exerciseId !== "string" || !Object.prototype.hasOwnProperty.call(DRAWINGS, exerciseId)) return null;
  /** @type {Pose[]} */
  const poses = JSON.parse(JSON.stringify(DRAWINGS[exerciseId]));
  const own = Object.prototype.hasOwnProperty.call(DRAWING_CAPS, exerciseId) ? [...DRAWING_CAPS[exerciseId]] : null;
  return { poses, caps: own || (poses.length > 1 ? ["Départ", "Arrivée"] : ["Tiens la position"]) };
}
