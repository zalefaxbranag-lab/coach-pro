// @ts-check
/**
 * Ce que demande un exercice : son exigence et ses chocs (VE-02). Un remplacement d'office (zone à ménager, douleur du
 * jour, matériel) n'est jamais plus dur ni plus brutal que l'exercice prévu : une marche ne devient pas une course.
 * Données pures, aucune dépendance. Les 187 exercices de la bibliothèque sont tous ici (vérifié par les tests).
 *
 * Exigence, de 1 à 5 :
 * 1 doux : mobilité, étirement, respiration, marche ou vélo tranquille (le corps est porté, on règle l'effort) ;
 * 2 facile : s'apprend en une fois, sans charge ou presque (poids du corps simple, élastique, marche rapide), ou un petit
 *   mouvement d'une seule articulation (curl, élévations, triceps, mollets) ;
 * 3 modéré : charge qu'on règle (haltères, machine, poulie), gainage sur les pieds, rameur ;
 * 4 soutenu : barre libre, fentes, pompes complètes, course, escaliers, enchaînements du corps entier ;
 * 5 exigeant : force, équilibre sur une jambe, vitesse ou sauts (tractions, fentes bulgares, sprint, burpees…).
 *
 * Chocs, de 0 à 2 :
 * 0 aucun : un pied reste toujours posé, ou le corps est porté (marche, escaliers, vélo, rameur, renforcement) ;
 * 1 petits rebonds : course, corde à sauter, montées de genoux ;
 * 2 gros chocs : sauts, sprints, course fractionnée.
 */

/** @param {string} ids */
const list = ids => ids.trim().split(/\s+/);

/** @type {Readonly<Record<1|2|3|4|5, string[]>>} */
const BY_EFFORT = {
  1: list(`marche velo contraction-perinee chat-vache rotation-thoracique extension-thoracique mobilite-hanches fente-basse
    etirement-ischios etirement-fessiers etirement-quadriceps etirement-mollets mobilite-chevilles cercles-epaules passage-baton
    glissements-muraux etirement-pectoraux etirement-nuque posture-enfant genoux-poitrine respiration equilibre-une-jambe
    marche-talon-pointe`),
  2: list(`squat-profond-tenu squat-pdc assis-debout pont-fessier abduction-allongee marche-laterale-elastique pompes-murales
    rowing-elastique ecarte-elastique rotation-externe ytw curl-elastique extension-triceps-elastique gainage-planche-genoux
    gainage-lateral-genoux dead-bug bird-dog superman crunch marche-rapide elliptique jacks-sans-saut
    curl-halteres curl-marteau curl-poulie curl-incline curl-pupitre curl-poignets extension-triceps-poulie
    extension-triceps-nuque kickback-triceps elevations-laterales elevations-laterales-poulie elevations-frontales oiseau
    reverse-pec-deck face-pull shrug mollets-debout mollets-assis mollets-une-jambe`),
  3: list(`squat-goblet presse-cuisses squat-smith squat-sumo chaise-murale sdt-roumain-halteres souleve-de-terre-kettlebell
    extension-lombaires hip-thrust pont-fessier-une-jambe kickback-poulie abduction-machine adduction-machine step-up
    leg-extension leg-curl leg-curl-ballon developpe-couche-halteres developpe-incline-halteres developpe-machine
    developpe-sol pompes-genoux pompes-inclinees pec-deck ecarte-halteres ecarte-poulie developpe-epaules-halteres
    developpe-epaules-machine developpe-arnold developpe-landmine rowing-haltere tirage-horizontal rowing-poitrine-appuyee
    rowing-trx tractions-assistees tirage-vertical tirage-vertical-serre pullover-poulie pullover-haltere curl-biceps-barre
    gainage-planche gainage-lateral pallof crunch-velo crunch-oblique releve-jambes crunch-poulie russian-twist
    bucheron-poulie farmer-walk suitcase-carry jumping-jacks marche-inclinee rameur ski-erg natation`),
  4: list(`squat squat-avant hack-squat squat-boite souleve-de-terre sdt-roumain sdt-sumo sdt-trap-bar
    good-morning kettlebell-swing fentes-marchees fentes-arriere fentes-avant fentes-laterales split-squat developpe-couche
    developpe-incline developpe-couche-serre pompes dips-banc developpe-militaire rowing-menton rowing-barre rowing-t
    rowing-inverse barre-front hollow shoulder-taps releve-genoux-suspendu poussee-traineau tirage-traineau thruster wall-ball
    burpees-sans-saut mountain-climbers high-knees medecine-ball-slam battle-rope pogo course velo-air corde-a-sauter stepper`),
  5: list(`copenhague squat-une-jambe sdt-une-jambe fentes-bulgares nordic pompes-pieds-sureleves pompes-diamant dips pompes-pike tractions
    tractions-supination roue-abdos releve-jambes-suspendu toes-to-bar power-clean arrache burpees squat-saute fentes-sautees
    box-jump sauts-lateraux course-fractionnee sprint double-unders`),
};
/** @type {Readonly<Record<1|2, string[]>>} */
const BY_IMPACT = {
  1: list("course high-knees jumping-jacks corde-a-sauter pogo"),
  2: list("burpees squat-saute fentes-sautees box-jump sauts-lateraux double-unders sprint course-fractionnee"),
};

/** @param {Record<number, string[]>} by @returns {Map<string, number>} */
const table = by => new Map(Object.entries(by).flatMap(([n, ids]) => ids.map(id => /** @type {[string, number]} */ ([id, Number(n)]))));
const EFFORT = table(BY_EFFORT);
const IMPACT = table(BY_IMPACT);

/** Exigence d'un exercice, de 1 (doux) à 5 (exigeant) ; exercice inconnu : 5, par prudence. @param {unknown} id @returns {number} */
export const effortOf = id => (typeof id === "string" && EFFORT.get(id)) || 5;
/** Chocs d'un exercice : 0 aucun, 1 petits rebonds, 2 sauts et sprints. @param {unknown} id @returns {number} */
export const impactOf = id => (typeof id === "string" && IMPACT.get(id)) || 0;
/** L'exigence de cet exercice est-elle connue (pour les tests) ? @param {string} id */
export const hasEffort = id => EFFORT.has(id);

/**
 * `to` peut-il remplacer `from` sans demander plus : ni plus exigeant, ni avec plus de chocs ?
 * @param {string} to @param {string} from
 */
export const noHarder = (to, from) => effortOf(to) <= effortOf(from) && impactOf(to) <= impactOf(from);
