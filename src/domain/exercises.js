// @ts-check
/**
 * Bibliothèque d'exercices (français, salle, maison, extérieur).
 * Données pures + recherche tolérante (casse, accents, pluriels, mots dans le désordre).
 * Les ids sont stables (ascii, kebab-case) : ils sont stockés dans les programmes et les journaux.
 */

import { effortOf, impactOf, noHarder } from "./effort.js";
import { withLimbs } from "./zones.js";

/** @typedef {'haut'|'bas'|'tronc'|'cardio'|'mobilite'} Region */
/**
 * zones : ce qui force, porte le corps ou encaisse les chocs, la principale d'abord. Un exercice n'est jamais proposé
 * pour ménager une zone de sa liste : une zone oubliée ici, c'est un genou douloureux qui court (VE-02). Un coach prudent
 * retirerait-il cet exercice si la zone fait mal ? Alors elle y est.
 * perHand : la charge se lit par haltère (un haltère dans chaque main, ou un seul pour un bras) : « 12 kg » veut dire
 * 12 kg dans chaque main. Absent quand une seule charge est tenue à deux mains (squat goblet, swing, pull-over).
 * @typedef {{ id:string, name:string, aliases:string[], region:Region,
 *  pattern:string, equipment:string[], unit:'reps'|'sec'|'m', load:'charge'|'poids_du_corps'|'aucune',
 *  incrementKg:number, zones:string[], alternatives:string[], cue?:string, perHand?:true, setup?:string }} Exercise
 */

/** Matériel connu (pour les filtres et l'accueil « Je m'entraîne sans coach »). */
export const EQUIPMENT = [
  { id: "barre", label: "Barre" },
  { id: "halteres", label: "Haltères" },
  { id: "kettlebell", label: "Kettlebell" },
  { id: "banc", label: "Banc" },
  { id: "rack", label: "Rack ou cage" },
  { id: "machine", label: "Machine guidée" },
  { id: "poulie", label: "Poulie" },
  { id: "barre_traction", label: "Barre de traction" },
  { id: "barres_paralleles", label: "Barres parallèles" },
  { id: "elastique", label: "Élastique" },
  { id: "tapis", label: "Tapis de sol" },
  { id: "swiss_ball", label: "Ballon de gym" },
  { id: "medecine_ball", label: "Médecine-ball" },
  { id: "trx", label: "Sangles de suspension" },
  { id: "box", label: "Box ou marche" },
  { id: "corde_sauter", label: "Corde à sauter" },
  { id: "roue_abdos", label: "Roue abdominale" },
  { id: "landmine", label: "Landmine" },
  { id: "rameur", label: "Rameur" },
  { id: "velo", label: "Vélo" },
  { id: "tapis_course", label: "Tapis de course" },
  { id: "elliptique", label: "Elliptique" },
  { id: "ski_erg", label: "Ski-erg" },
  { id: "battle_rope", label: "Cordes ondulatoires" },
  { id: "traineau", label: "Traîneau" },
  { id: "chaise", label: "Chaise" },
  { id: "rouleau", label: "Rouleau de massage" },
  { id: "baton", label: "Bâton ou serviette" },
  { id: "piscine", label: "Piscine" },
];

/** Libellés des régions. */
export const REGIONS = [
  { id: "haut", label: "Haut du corps" },
  { id: "bas", label: "Bas du corps" },
  { id: "tronc", label: "Tronc et gainage" },
  { id: "cardio", label: "Cardio" },
  { id: "mobilite", label: "Mobilité" },
];

const ISOLATION = new Set(["biceps", "triceps", "elevations", "arriere_epaule", "avant_bras"]);

/**
 * Exercices dont la charge se lit par haltère : deux haltères (un par main), ou un haltère pour un bras ou un côté
 * (rowing haltère, marche valise). Pas une charge unique tenue à deux mains : squat goblet, squat sumo, kettlebell
 * swing, pull-over haltère, extension triceps au-dessus de la tête.
 */
const PER_HAND = new Set([
  "sdt-roumain-halteres", "sdt-une-jambe", "fentes-marchees", "fentes-arriere", "fentes-avant", "fentes-bulgares", "split-squat",
  "fentes-laterales", "thruster", "farmer-walk", "suitcase-carry",
  "developpe-couche-halteres", "developpe-incline-halteres", "developpe-sol", "ecarte-halteres", "developpe-epaules-halteres",
  "developpe-arnold", "elevations-laterales", "elevations-frontales", "oiseau", "shrug", "rowing-haltere", "rowing-poitrine-appuyee",
  "curl-halteres", "curl-marteau", "curl-incline", "kickback-triceps", "curl-poignets",
]);

/**
 * Fabrique compacte d'un exercice (valeurs par défaut cohérentes).
 * @param {string} id @param {string} name @param {Region} region @param {string} pattern
 * @param {string[]} equipment @param {string[]} zones @param {string[]} alternatives
 * @param {{ a?:string[], unit?:'reps'|'sec'|'m', load?:'charge'|'poids_du_corps'|'aucune', inc?:number, cue?:string, setup?:string }} [o]
 * @returns {Exercise}
 */
function E(id, name, region, pattern, equipment, zones, alternatives, o = {}) {
  const load = o.load || (region === "cardio" || region === "mobilite" ? "aucune" : "charge");
  let inc = o.inc;
  if (inc == null) {
    if (load !== "charge") inc = 0;
    else if (region === "bas" && (equipment.includes("barre") || equipment.includes("machine"))) inc = 2.5;
    else if (ISOLATION.has(pattern)) inc = 1;
    else inc = 2;
  }
  /** @type {Exercise} */
  const ex = { id, name, aliases: o.a || [], region, pattern, equipment, unit: o.unit || "reps", load, incrementKg: inc, zones: withLimbs(zones), alternatives };
  if (o.cue) ex.cue = o.cue;
  // Ce qu'il faut sous la main sans être du matériel (« Table ou plan de travail ») : dit dans « Ce qu'il te faut ».
  if (o.setup) ex.setup = o.setup;
  if (PER_HAND.has(id)) ex.perHand = true;
  return ex;
}

const PDC = /** @type {const} */ ("poids_du_corps");
const NONE = /** @type {const} */ ("aucune");

/** @type {Exercise[]} */
export const EXERCISES = [
  // ——— Bas du corps : squat ———
  E("squat", "Squat barre", "bas", "squat", ["barre", "rack"], ["genou", "hanche", "bas_dos", "cheville", "nuque", "epaule"], ["presse-cuisses", "squat-goblet", "hip-thrust"],
    { a: ["squat", "back squat", "squat arriere", "squat nuque", "squat barre haute"], cue: "Pieds largeur d'épaules, genoux dans l'axe des pieds, dos neutre." }),
  E("squat-goblet", "Squat goblet", "bas", "squat", ["halteres"], ["genou", "hanche", "cheville"], ["presse-cuisses", "squat-boite", "pont-fessier", "hip-thrust"],
    { a: ["goblet squat", "squat gobelet", "squat halteres", "squat kettlebell", "goblet", "goblet kettlebell", "squat goblet kettlebell"], inc: 2, cue: "Charge contre la poitrine, coudes entre les genoux en bas." }),
  E("squat-pdc", "Squat poids du corps", "bas", "squat", [], ["genou", "hanche", "cheville"], ["assis-debout", "squat-goblet", "pont-fessier"],
    { a: ["air squat", "squat sans charge", "squat au poids du corps", "squat libre"], load: PDC, cue: "Bras devant toi, talons au sol, descends sans te presser." }),
  E("presse-cuisses", "Presse à cuisses", "bas", "squat", ["machine"], ["genou", "hanche"], ["squat-goblet", "hack-squat", "hip-thrust"],
    { a: ["presse", "leg press", "presse inclinee", "presse a jambes"], cue: "Bas du dos collé au dossier, garde les genoux un peu pliés en haut." }),
  E("squat-avant", "Squat avant", "bas", "squat", ["barre", "rack"], ["genou", "hanche", "bas_dos", "poignet", "cheville", "epaule", "haut_dos"], ["squat-goblet", "squat", "presse-cuisses", "hip-thrust"],
    { a: ["front squat", "squat avant barre"], cue: "Coudes hauts, buste droit, descends entre tes talons." }),
  E("hack-squat", "Hack squat", "bas", "squat", ["machine"], ["genou", "hanche", "epaule", "bas_dos"], ["presse-cuisses", "squat", "hip-thrust"],
    { a: ["hack squat machine", "squat hack"], cue: "Dos plaqué, descends contrôlé, pousse dans tout le pied." }),
  E("squat-smith", "Squat guidé (Smith)", "bas", "squat", ["machine"], ["genou", "hanche", "bas_dos", "nuque", "epaule"], ["squat", "presse-cuisses", "hip-thrust"],
    { a: ["smith machine", "squat smith", "squat a la smith", "squat cadre guide"], cue: "Pieds un peu en avant de la barre, dos neutre." }),
  E("squat-sumo", "Squat sumo", "bas", "squat", ["kettlebell"], ["hanche", "genou"], ["squat-goblet", "presse-cuisses", "leg-curl"],
    { a: ["sumo squat", "squat jambes ecartees", "squat sumo haltere"], inc: 2, cue: "Pieds larges et ouverts, genoux poussés vers l'extérieur." }),
  E("squat-boite", "Squat sur box", "bas", "squat", ["barre", "box"], ["genou", "hanche", "bas_dos", "nuque", "epaule"], ["squat-goblet", "presse-cuisses", "pont-fessier"],
    { a: ["box squat", "squat sur banc", "squat assis sur box"], cue: "Touche le box sans t'y écraser, puis remonte." }),
  E("assis-debout", "Assis-debout sur chaise", "bas", "squat", ["chaise"], ["genou", "hanche"], ["squat-pdc", "pont-fessier", "presse-cuisses"],
    { a: ["squat sur chaise", "lever de chaise", "assis debout", "squat chaise"], load: PDC, cue: "Assieds-toi en douceur, relève-toi en poussant dans les talons." }),
  E("chaise-murale", "Chaise contre le mur", "bas", "squat", [], ["genou"], ["squat-pdc", "pont-fessier", "hip-thrust"],
    { a: ["chaise", "wall sit", "la chaise", "squat isometrique"], unit: "sec", load: PDC, cue: "Cuisses parallèles au sol, dos collé au mur, respire." }),

  // ——— Bas du corps : charnière de hanche ———
  E("souleve-de-terre", "Soulevé de terre", "bas", "charniere", ["barre"], ["bas_dos", "hanche", "ischios", "genou", "haut_dos", "poignet"], ["sdt-trap-bar", "sdt-roumain", "hip-thrust"],
    { a: ["sdt", "deadlift", "souleve de terre barre", "souleve de terre conventionnel"], cue: "Barre contre les tibias, dos neutre, pousse le sol." }),
  E("sdt-roumain", "Soulevé de terre roumain", "bas", "charniere", ["barre"], ["ischios", "bas_dos", "hanche", "haut_dos", "poignet"], ["sdt-roumain-halteres", "leg-curl", "hip-thrust"],
    { a: ["rdl", "romanian deadlift", "sdt roumain", "souleve de terre jambes tendues", "sdt jambes tendues", "souleve de terre jambes raides", "sdt jambes raides", "deadlift jambes tendues", "stiff leg deadlift"], cue: "Fesses vers l'arrière, barre près des jambes, dos neutre." }),
  E("sdt-roumain-halteres", "Soulevé de terre roumain haltères", "bas", "charniere", ["halteres"], ["ischios", "bas_dos", "hanche"], ["sdt-roumain", "hip-thrust", "leg-curl"],
    { a: ["rdl halteres", "sdt roumain halteres", "souleve de terre halteres"], inc: 2, cue: "Haltères le long des cuisses, recule les hanches." }),
  E("sdt-sumo", "Soulevé de terre sumo", "bas", "charniere", ["barre"], ["hanche", "bas_dos", "genou", "ischios", "haut_dos", "poignet"], ["souleve-de-terre", "sdt-trap-bar", "leg-curl"],
    { a: ["sumo deadlift", "sdt sumo"], cue: "Pieds larges, mains entre les jambes, dos bien droit." }),
  E("sdt-trap-bar", "Soulevé de terre barre hexagonale (trap bar)", "bas", "charniere", ["barre"], ["genou", "hanche", "bas_dos", "ischios", "haut_dos", "poignet"], ["souleve-de-terre", "presse-cuisses", "hip-thrust"],
    { a: ["trap bar", "hex bar", "deadlift trap bar", "sdt hexagonal", "souleve de terre trap bar", "souleve de terre barre hexagonale"], cue: "Au centre de la barre, pousse le sol, épaules basses." }),
  E("sdt-une-jambe", "Soulevé de terre une jambe", "bas", "charniere", ["halteres"], ["ischios", "hanche", "cheville", "bas_dos", "pied", "genou"], ["sdt-roumain-halteres", "pont-fessier-une-jambe", "hip-thrust"],
    { a: ["sdt unijambiste", "rdl une jambe", "single leg deadlift", "souleve de terre unilateral"], inc: 2, cue: "Bassin face au sol, jambe arrière dans l'axe du dos." }),
  E("souleve-de-terre-kettlebell", "Soulevé de terre kettlebell", "bas", "charniere", ["kettlebell"], ["bas_dos", "hanche", "ischios", "genou"], ["sdt-roumain-halteres", "kettlebell-swing", "pont-fessier"],
    { a: ["sdt kettlebell", "sdt kb", "souleve de terre kb", "kettlebell deadlift"], inc: 2, cue: "Kettlebell entre les pieds, recule les fesses, dos plat, pousse le sol." }),
  E("good-morning", "Bascule du buste à la barre (good morning)", "bas", "charniere", ["barre"], ["bas_dos", "ischios", "hanche", "nuque", "epaule", "haut_dos"], ["sdt-roumain", "hip-thrust", "extension-lombaires"],
    { a: ["goodmorning", "bonjour barre", "good morning", "bascule du buste"], cue: "Genoux légèrement fléchis, bascule depuis les hanches." }),
  E("kettlebell-swing", "Kettlebell swing", "bas", "charniere", ["kettlebell"], ["bas_dos", "hanche", "ischios", "epaule", "poignet"], ["hip-thrust", "sdt-roumain-halteres", "pont-fessier"],
    { a: ["swing", "swing kettlebell", "kb swing", "russian swing"], inc: 2, cue: "Le mouvement vient des hanches, pas des bras." }),
  E("extension-lombaires", "Extension lombaire au banc", "bas", "charniere", ["banc"], ["bas_dos", "ischios", "hanche"], ["hip-thrust", "good-morning", "superman"],
    { a: ["lombaires", "hyperextension", "banc a lombaires", "extension dos banc", "banc romain"], load: PDC, cue: "Monte jusqu'à l'alignement, pas au-delà." }),

  // ——— Bas du corps : extension de hanche, fessiers ———
  E("hip-thrust", "Hip thrust", "bas", "pont", ["barre", "banc"], ["hanche", "ischios"], ["pont-fessier", "kickback-poulie", "leg-curl"],
    { a: ["hip thrust barre", "poussee de hanche", "releve de bassin charge"], cue: "Menton rentré, serre les fessiers en haut une seconde." }),
  E("pont-fessier", "Pont fessier", "bas", "pont", ["tapis"], ["hanche"], ["hip-thrust", "pont-fessier-une-jambe", "leg-curl-ballon"],
    { a: ["releve de bassin", "glute bridge", "pont", "pont des fessiers", "hip thrust au sol"], load: PDC, cue: "Pousse dans les talons, monte sans cambrer." }),
  E("pont-fessier-une-jambe", "Pont fessier une jambe", "bas", "pont", ["tapis"], ["hanche", "ischios"], ["pont-fessier", "hip-thrust", "sdt-une-jambe"],
    { a: ["single leg glute bridge", "releve de bassin une jambe", "pont unipodal"], load: PDC, cue: "Bassin bien horizontal, ne laisse pas tomber un côté." }),
  E("kickback-poulie", "Extension de hanche à la poulie (kickback)", "bas", "pont", ["poulie"], ["hanche", "bas_dos"], ["hip-thrust", "pont-fessier", "abduction-machine"],
    { a: ["kickback fessier", "extension de hanche poulie", "ruade poulie", "kickback poulie", "kickback fessier a la poulie"], inc: 1, cue: "Buste fixe, pousse le talon vers l'arrière." }),
  E("abduction-machine", "Abduction à la machine", "bas", "hanche_laterale", ["machine"], ["hanche"], ["marche-laterale-elastique", "pont-fessier", "abduction-allongee"],
    { a: ["abduction", "abducteurs", "machine abducteurs", "ecartement des jambes"], inc: 2.5, cue: "Écarte en contrôlant, reviens lentement." }),
  E("abduction-allongee", "Abduction sur le côté", "bas", "hanche_laterale", ["tapis"], ["hanche"], ["marche-laterale-elastique", "abduction-machine", "pont-fessier"],
    { a: ["releve de jambe lateral", "abduction au sol", "leve de jambe sur le cote"], load: PDC, cue: "Jambe tendue, pointe du pied vers l'avant." }),
  E("marche-laterale-elastique", "Marche latérale avec élastique", "bas", "hanche_laterale", ["elastique"], ["hanche", "genou", "cheville", "pied"], ["abduction-machine", "abduction-allongee", "pont-fessier"],
    { a: ["monster walk", "pas chasses elastique", "marche laterale"], load: NONE, cue: "Genoux légèrement fléchis, garde la tension dans l'élastique." }),
  E("adduction-machine", "Adduction à la machine", "bas", "hanche_laterale", ["machine"], ["hanche"], ["copenhague", "squat-sumo", "fentes-laterales"],
    { a: ["adduction", "adducteurs", "machine adducteurs"], inc: 2.5, cue: "Serre en contrôlant, sans élan." }),
  E("copenhague", "Gainage Copenhague", "bas", "hanche_laterale", ["chaise"], ["hanche", "genou", "abdos", "epaule"], ["adduction-machine", "gainage-lateral", "pont-fessier"],
    { a: ["copenhagen", "copenhagen plank", "gainage adducteurs"], unit: "sec", load: PDC, cue: "Version facile : genou sur le banc ou une chaise. Corps aligné." }),

  // ——— Bas du corps : fentes et unilatéral ———
  E("fentes-marchees", "Fentes marchées", "bas", "fente", ["halteres"], ["genou", "hanche", "cheville", "pied"], ["fentes-arriere", "split-squat", "pont-fessier"],
    { a: ["walking lunges", "fentes en marchant", "fentes", "fente marchee"], inc: 2, cue: "Grand pas, genou arrière vers le sol, buste droit." }),
  E("fentes-arriere", "Fentes arrière", "bas", "fente", ["halteres"], ["genou", "hanche", "cheville", "pied"], ["fentes-marchees", "split-squat", "step-up", "hip-thrust"],
    { a: ["reverse lunges", "fentes en arriere", "fente arriere"], inc: 2, cue: "Recule d'un grand pas, poids sur la jambe avant." }),
  E("fentes-avant", "Fentes avant", "bas", "fente", ["halteres"], ["genou", "hanche", "cheville", "pied"], ["fentes-arriere", "split-squat", "pont-fessier"],
    { a: ["lunges", "fentes avant", "fente avant", "forward lunges"], inc: 2, cue: "Pose le talon d'abord, reviens en poussant." }),
  E("fentes-bulgares", "Fentes bulgares", "bas", "fente", ["halteres", "chaise"], ["genou", "hanche", "cheville", "pied"], ["split-squat", "fentes-arriere", "step-up", "hip-thrust"],
    { a: ["bulgarian split squat", "squat bulgare", "fente bulgare", "split squat bulgare"], inc: 2, cue: "Pied arrière sur un banc ou une chaise, descends à la verticale." }),
  E("split-squat", "Fente statique", "bas", "fente", ["halteres"], ["genou", "hanche", "cheville", "pied"], ["fentes-arriere", "fentes-bulgares", "pont-fessier-une-jambe"],
    { a: ["split squat", "fentes statiques", "fente sur place"], inc: 2, cue: "Pieds fixes, monte et descends sans avancer." }),
  E("step-up", "Montée sur banc", "bas", "fente", ["box"], ["genou", "hanche", "cheville", "pied"], ["fentes-arriere", "split-squat", "pont-fessier-une-jambe"],
    { a: ["step up", "step-up", "montees sur banc", "montee de marche", "montee sur box"], inc: 2, cue: "Pousse avec la jambe du haut, pas avec celle du bas." }),
  E("squat-une-jambe", "Squat sur une jambe", "bas", "fente", ["chaise"], ["genou", "hanche", "cheville", "pied"], ["fentes-bulgares", "split-squat", "pont-fessier-une-jambe"],
    { a: ["pistol squat", "pistol", "squat unijambiste", "squat une jambe", "squat sur banc une jambe"], load: PDC, cue: "Commence depuis une chaise, une jambe tendue devant." }),
  E("fentes-laterales", "Fentes latérales", "bas", "fente", ["halteres"], ["hanche", "genou", "cheville", "pied"], ["fentes-arriere", "squat-sumo", "marche-laterale-elastique"],
    { a: ["side lunges", "fente laterale", "lateral lunge"], inc: 2, cue: "Fesses en arrière, jambe tendue de l'autre côté." }),

  // ——— Bas du corps : isolation ———
  E("leg-extension", "Extension des jambes (leg extension)", "bas", "quadriceps", ["machine"], ["genou"], ["presse-cuisses", "squat-goblet", "hip-thrust"],
    { a: ["extension des jambes", "extension quadriceps", "leg extension machine", "quadriceps machine", "leg extension"], cue: "Monte en contrôlant, marque une pause en haut." }),
  E("leg-curl", "Flexion des jambes (leg curl)", "bas", "ischios", ["machine"], ["ischios", "genou"], ["leg-curl-ballon", "sdt-roumain", "hip-thrust"],
    { a: ["leg curl allonge", "leg curl assis", "curl ischios", "curl jambes", "ischios machine", "leg curl", "flexion des jambes"], cue: "Hanches collées au banc, redescends lentement." }),
  E("leg-curl-ballon", "Flexion des jambes au ballon (leg curl)", "bas", "ischios", ["swiss_ball"], ["ischios", "genou", "hanche"], ["leg-curl", "pont-fessier", "sdt-roumain-halteres"],
    { a: ["curl ischios ballon", "leg curl swiss ball", "curl jambes ballon", "leg curl au ballon", "flexion des jambes au ballon"], load: PDC, cue: "Bassin haut, ramène le ballon vers les fesses." }),
  E("nordic", "Flexion nordique (nordic curl)", "bas", "ischios", ["tapis"], ["ischios", "genou"], ["leg-curl", "leg-curl-ballon", "sdt-roumain"],
    { a: ["nordic hamstring", "nordique", "nordic ischios", "nordic curl", "flexion nordique"], load: PDC, cue: "Descends le plus lentement possible, rattrape-toi avec les mains." }),
  E("mollets-debout", "Mollets debout", "bas", "mollets", ["machine"], ["mollet", "cheville", "pied", "epaule", "bas_dos"], ["mollets-assis", "mollets-une-jambe"],
    { a: ["mollets", "calf raise", "extension mollets", "elevation mollets", "mollets machine"], cue: "Amplitude complète, pause en haut et en bas." }),
  E("mollets-assis", "Mollets assis", "bas", "mollets", ["machine"], ["mollet", "cheville", "pied"], ["mollets-debout", "mollets-une-jambe"],
    { a: ["seated calf raise", "mollets machine assise"], cue: "Monte haut sur la pointe, redescends lentement." }),
  E("mollets-une-jambe", "Mollets sur une jambe", "bas", "mollets", ["box"], ["mollet", "cheville", "pied"], ["mollets-debout", "mollets-assis"],
    { a: ["extension mollet unilaterale", "mollet une jambe", "single leg calf raise", "mollets sur marche"], load: PDC, cue: "Talon dans le vide, monte sur la pointe, contrôle la descente." }),

  // ——— Haut du corps : poussée horizontale ———
  E("developpe-couche", "Développé couché", "haut", "poussee_horizontale", ["barre", "banc", "rack"], ["epaule", "coude", "poignet"], ["developpe-couche-halteres", "pompes", "developpe-machine"],
    { a: ["dc", "developpe couche barre", "bench", "bench press", "developpe couche a la barre"], cue: "Omoplates serrées, pieds au sol, barre vers le bas des pectoraux." }),
  E("developpe-couche-halteres", "Développé couché haltères", "haut", "poussee_horizontale", ["halteres", "banc"], ["epaule", "coude"], ["developpe-couche", "pompes", "developpe-machine"],
    { a: ["dc halteres", "developpe halteres", "developpe couche avec halteres"], cue: "Coudes à 45°, descends jusqu'à l'étirement des pectoraux." }),
  E("developpe-incline", "Développé incliné", "haut", "poussee_horizontale", ["barre", "banc"], ["epaule", "coude", "poignet"], ["developpe-incline-halteres", "developpe-couche", "pompes-pieds-sureleves"],
    { a: ["di", "developpe incline barre", "incline bench", "developpe couche incline"], cue: "Banc à 30°, barre vers le haut de la poitrine." }),
  E("developpe-incline-halteres", "Développé incliné haltères", "haut", "poussee_horizontale", ["halteres", "banc"], ["epaule", "coude"], ["developpe-incline", "developpe-couche-halteres", "developpe-machine"],
    { a: ["di halteres", "developpe incline avec halteres", "developpe couche incline halteres"], cue: "Banc à 30°, coudes sous les poignets." }),
  E("developpe-machine", "Développé machine", "haut", "poussee_horizontale", ["machine"], ["epaule", "coude"], ["developpe-couche-halteres", "pompes", "pec-deck"],
    { a: ["chest press", "presse pectoraux", "developpe couche machine", "developpe assis machine"], cue: "Poignées à hauteur de poitrine, pousse sans tendre les coudes à fond." }),
  E("developpe-sol", "Développé au sol haltères", "haut", "poussee_horizontale", ["halteres", "tapis"], ["coude", "epaule"], ["developpe-couche-halteres", "pompes-inclinees", "developpe-machine"],
    { a: ["floor press", "developpe au sol"], cue: "Coudes touchent le sol en douceur, puis pousse." }),
  E("pompes", "Pompes", "haut", "poussee_horizontale", [], ["epaule", "poignet", "coude", "abdos", "bas_dos"], ["pompes-inclinees", "developpe-couche-halteres", "pompes-genoux"],
    { a: ["push up", "pushup", "pompe", "push-ups"], load: PDC, cue: "Corps gainé comme une planche, poitrine vers le sol." }),
  E("pompes-genoux", "Pompes sur les genoux", "haut", "poussee_horizontale", ["tapis"], ["epaule", "poignet", "coude"], ["pompes-inclinees", "pompes", "pompes-murales"],
    { a: ["pompes a genoux", "pompes genoux", "pompe sur les genoux"], load: PDC, cue: "Genoux, hanches et épaules alignés." }),
  // Mains sur une table ou un plan de travail (NE-12) : plus haut et plus stable qu'une chaise, qui peut glisser.
  E("pompes-inclinees", "Pompes mains surélevées", "haut", "poussee_horizontale", [], ["epaule", "poignet", "coude"], ["pompes-genoux", "pompes-murales", "developpe-machine"],
    { a: ["pompes inclinees", "pompes mains sur banc", "incline push up", "pompes surelevees"], load: PDC, cue: "Plus les mains sont hautes, plus c'est facile.", setup: "Table ou plan de travail (stable)" }),
  E("pompes-murales", "Pompes contre le mur", "haut", "poussee_horizontale", [], ["epaule", "poignet", "coude"], ["pompes-inclinees", "developpe-machine", "pompes-genoux"],
    { a: ["pompes au mur", "wall push up", "pompes murales"], load: PDC, cue: "Mains à hauteur d'épaules, corps droit, approche la poitrine du mur." }),
  E("pompes-pieds-sureleves", "Pompes pieds surélevés", "haut", "poussee_horizontale", ["chaise"], ["epaule", "poignet", "coude", "abdos", "bas_dos"], ["pompes", "developpe-incline-halteres", "pompes-inclinees"],
    { a: ["decline push up", "pompes declinees", "pompes pieds sur banc"], load: PDC, cue: "Gaine fort, ne laisse pas le bassin tomber." }),
  E("pompes-diamant", "Pompes serrées", "haut", "poussee_horizontale", [], ["coude", "poignet", "epaule", "abdos", "bas_dos"], ["pompes", "dips-banc", "extension-triceps-poulie"],
    { a: ["pompes diamant", "pompes triceps", "diamond push up", "pompes prise serree"], load: PDC, cue: "Mains rapprochées, coudes le long du corps." }),
  E("dips", "Dips", "haut", "poussee_horizontale", ["barres_paralleles"], ["epaule", "coude", "poignet"], ["pompes-diamant", "developpe-couche-serre", "extension-triceps-poulie"],
    { a: ["dips barres", "dips aux barres paralleles", "dips pectoraux", "dip"], load: PDC, cue: "Descends jusqu'à 90° aux coudes, épaules basses." }),
  E("dips-banc", "Dips sur banc", "haut", "triceps", ["chaise"], ["epaule", "coude", "poignet"], ["extension-triceps-poulie", "pompes-diamant", "kickback-triceps"],
    { a: ["dips chaise", "dips entre deux bancs", "bench dips", "dips sur chaise"], load: PDC, cue: "Fesses près du banc ou de la chaise, descends sans forcer sur les épaules." }),
  E("developpe-couche-serre", "Développé couché prise serrée", "haut", "poussee_horizontale", ["barre", "banc"], ["coude", "poignet", "epaule"], ["pompes-diamant", "dips", "extension-triceps-poulie"],
    { a: ["close grip bench", "dc prise serree", "developpe serre"], cue: "Mains largeur d'épaules, coudes le long du corps." }),
  E("pec-deck", "Écarté à la machine (pec deck)", "haut", "ecarte", ["machine"], ["epaule"], ["ecarte-halteres", "ecarte-poulie", "developpe-machine"],
    { a: ["butterfly", "pec fly", "ecarte machine", "pec deck machine", "pec deck"], inc: 2, cue: "Coudes légèrement fléchis, serre devant toi." }),
  E("ecarte-halteres", "Écarté couché haltères", "haut", "ecarte", ["halteres", "banc"], ["epaule", "coude"], ["pec-deck", "ecarte-poulie", "pompes"],
    { a: ["ecartes", "fly halteres", "ecarte couche", "dumbbell fly"], cue: "Ouvre en arc de cercle, sans descendre trop bas." }),
  E("ecarte-poulie", "Écarté à la poulie", "haut", "ecarte", ["poulie"], ["epaule"], ["pec-deck", "ecarte-halteres", "developpe-machine"],
    { a: ["cable crossover", "ecarte vis a vis", "croise poulie", "poulie vis a vis", "crossover"], inc: 2, cue: "Buste légèrement penché, ramène les mains ensemble." }),

  // ——— Haut du corps : poussée verticale et épaules ———
  E("developpe-militaire", "Développé militaire", "haut", "poussee_verticale", ["barre"], ["epaule", "bas_dos", "coude", "poignet", "nuque"], ["developpe-epaules-halteres", "developpe-landmine", "developpe-epaules-machine"],
    { a: ["overhead press", "ohp", "press debout", "developpe militaire barre", "developpe epaules barre", "militaire", "presse militaire", "military press"], inc: 1, cue: "Fessiers serrés, barre au-dessus de la tête, tête passe devant." }),
  E("developpe-epaules-halteres", "Développé épaules haltères", "haut", "poussee_verticale", ["halteres"], ["epaule", "coude", "nuque", "bas_dos"], ["developpe-militaire", "developpe-epaules-machine", "developpe-landmine"],
    { a: ["developpe militaire halteres", "shoulder press halteres", "developpe assis halteres", "developpe epaules"], cue: "Dos calé ou debout, pousse vers le haut sans cambrer." }),
  E("developpe-epaules-machine", "Développé épaules machine", "haut", "poussee_verticale", ["machine"], ["epaule", "coude", "nuque", "bas_dos"], ["developpe-epaules-halteres", "developpe-landmine", "elevations-laterales"],
    { a: ["shoulder press", "presse epaules", "developpe epaules a la machine"], cue: "Poignées à hauteur d'oreilles, pousse sans tendre les coudes à fond." }),
  E("developpe-arnold", "Développé Arnold", "haut", "poussee_verticale", ["halteres"], ["epaule", "coude", "nuque", "bas_dos"], ["developpe-epaules-halteres", "developpe-epaules-machine", "elevations-laterales"],
    { a: ["arnold press", "arnold"], cue: "Tourne les paumes pendant la montée, sans élan." }),
  E("developpe-landmine", "Développé landmine", "haut", "poussee_verticale", ["barre", "landmine"], ["epaule", "coude", "abdos", "bas_dos"], ["developpe-epaules-halteres", "pompes-inclinees", "developpe-epaules-machine"],
    { a: ["landmine press", "developpe a une main landmine"], cue: "Pousse en avant et vers le haut, gaine le tronc." }),
  E("pompes-pike", "Pompes piquées", "haut", "poussee_verticale", [], ["epaule", "poignet", "coude", "nuque"], ["developpe-epaules-halteres", "pompes", "developpe-landmine"],
    { a: ["pike push up", "pompes epaules", "pompes en v"], load: PDC, cue: "Hanches hautes, tête vers le sol entre les mains." }),
  E("elevations-laterales", "Élévations latérales", "haut", "elevations", ["halteres"], ["epaule", "nuque"], ["elevations-laterales-poulie", "face-pull", "developpe-epaules-machine"],
    { a: ["lateral raise", "elevation laterale", "oiseau lateral", "elevations laterales halteres"], cue: "Monte jusqu'à l'horizontale, coudes légèrement fléchis." }),
  E("elevations-laterales-poulie", "Élévations latérales à la poulie", "haut", "elevations", ["poulie"], ["epaule", "nuque"], ["elevations-laterales", "face-pull", "oiseau"],
    { a: ["lateral raise poulie", "elevation laterale poulie"], cue: "Tension continue, redescends lentement." }),
  E("elevations-frontales", "Élévations frontales", "haut", "elevations", ["halteres"], ["epaule", "nuque"], ["elevations-laterales", "developpe-epaules-halteres", "oiseau"],
    { a: ["front raise", "elevation frontale", "elevations avant"], cue: "Monte à hauteur d'yeux, sans balancer." }),
  E("oiseau", "Oiseau", "haut", "arriere_epaule", ["halteres"], ["epaule", "haut_dos", "bas_dos"], ["face-pull", "reverse-pec-deck", "ecarte-elastique"],
    { a: ["rear delt fly", "elevations posterieures", "reverse fly", "oiseau halteres", "elevations arriere"], cue: "Buste penché, ouvre les bras en serrant les omoplates." }),
  E("reverse-pec-deck", "Oiseau à la machine (pec deck inversé)", "haut", "arriere_epaule", ["machine"], ["epaule", "haut_dos"], ["oiseau", "face-pull", "ecarte-elastique"],
    { a: ["reverse pec deck", "butterfly inverse", "pec deck inverse", "arriere d epaule machine", "oiseau a la machine"], cue: "Bras presque tendus, ouvre sans hausser les épaules." }),
  E("face-pull", "Tirage vers le visage (face pull)", "haut", "arriere_epaule", ["poulie"], ["epaule", "haut_dos"], ["oiseau", "reverse-pec-deck", "ecarte-elastique"],
    { a: ["tirage visage", "face pull corde", "facepull", "face pull", "tirage vers le visage"], cue: "Tire la corde vers le front, coudes hauts." }),
  E("ecarte-elastique", "Écarté élastique", "haut", "arriere_epaule", ["elastique"], ["epaule", "haut_dos"], ["face-pull", "oiseau", "rotation-externe"],
    { a: ["band pull apart", "ecartes elastique", "pull apart"], load: NONE, cue: "Bras tendus devant toi, écarte jusqu'à la poitrine." }),
  E("rotation-externe", "Rotation externe d'épaule", "haut", "arriere_epaule", ["elastique"], ["epaule"], ["face-pull", "ecarte-elastique", "oiseau"],
    { a: ["rotation externe", "rotateurs", "rotation externe elastique", "coiffe"], load: NONE, cue: "Coude collé au corps, tourne l'avant-bras vers l'extérieur." }),
  E("ytw", "Y-T-W au sol", "haut", "arriere_epaule", ["tapis"], ["haut_dos", "epaule", "nuque"], ["face-pull", "rotation-externe", "superman"],
    { a: ["y t w", "ytw", "ytw allonge"], load: NONE, cue: "Sur le ventre, dessine Y, T puis W avec les bras." }),
  E("shrug", "Haussements d'épaules", "haut", "trapezes", ["halteres"], ["nuque", "haut_dos", "epaule"], ["farmer-walk", "face-pull", "rowing-haltere"],
    { a: ["shrugs", "shrug", "trapezes", "haussement d epaules"], cue: "Monte les épaules vers les oreilles, sans rouler." }),
  E("rowing-menton", "Rowing menton", "haut", "elevations", ["barre"], ["epaule", "poignet", "coude", "nuque"], ["elevations-laterales", "shrug", "face-pull"],
    { a: ["upright row", "tirage menton", "rowing debout"], cue: "Tire la barre le long du corps, coudes plus hauts que les mains." }),

  // ——— Haut du corps : tirage horizontal ———
  E("rowing-barre", "Rowing barre", "haut", "tirage_horizontal", ["barre"], ["haut_dos", "bas_dos", "coude"], ["rowing-poitrine-appuyee", "rowing-haltere", "tirage-horizontal"],
    { a: ["rowing", "row barre", "bent over row", "tirage buste penche", "rowing buste penche"], cue: "Buste penché à 45°, tire la barre vers le nombril." }),
  E("rowing-haltere", "Rowing haltère", "haut", "tirage_horizontal", ["halteres"], ["haut_dos", "coude", "bas_dos"], ["rowing-poitrine-appuyee", "tirage-horizontal", "rowing-barre"],
    { a: ["rowing un bras", "row haltere", "tirage haltere", "rowing unilateral"], cue: "Une main sur un banc ou une chaise, tire le coude vers la hanche." }),
  E("tirage-horizontal", "Tirage horizontal", "haut", "tirage_horizontal", ["poulie"], ["haut_dos", "coude"], ["rowing-haltere", "rowing-poitrine-appuyee", "rowing-elastique"],
    { a: ["seated row", "rowing poulie", "tirage assis", "tirage horizontal poulie", "rowing assis"], cue: "Buste fixe, tire vers le ventre, serre les omoplates." }),
  E("rowing-poitrine-appuyee", "Rowing poitrine appuyée", "haut", "tirage_horizontal", ["halteres", "banc"], ["haut_dos", "coude"], ["tirage-horizontal", "rowing-haltere", "rowing-elastique"],
    { a: ["chest supported row", "rowing banc incline", "rowing appuye", "rowing assis machine"], cue: "Poitrine collée au banc, tire sans décoller." }),
  E("rowing-t", "Rowing barre en T (T-bar)", "haut", "tirage_horizontal", ["barre", "landmine"], ["haut_dos", "bas_dos", "coude"], ["rowing-poitrine-appuyee", "rowing-barre", "tirage-horizontal"],
    { a: ["t bar row", "rowing t", "tirage t bar", "rowing t bar", "rowing barre en t"], cue: "Dos neutre, tire la poignée vers la poitrine." }),
  E("rowing-inverse", "Rowing inversé", "haut", "tirage_horizontal", ["barre", "rack"], ["haut_dos", "coude", "epaule", "poignet"], ["tirage-horizontal", "rowing-trx", "rowing-elastique"],
    { a: ["australian pull up", "traction australienne", "inverted row", "tirage australien"], load: PDC, cue: "Corps gainé, tire la poitrine vers la barre." }),
  E("rowing-trx", "Rowing aux sangles", "haut", "tirage_horizontal", ["trx"], ["haut_dos", "coude"], ["rowing-inverse", "rowing-elastique", "tirage-horizontal"],
    { a: ["trx row", "rowing trx", "tirage sangles"], load: PDC, cue: "Plus tes pieds avancent, plus c'est dur." }),
  E("rowing-elastique", "Rowing élastique", "haut", "tirage_horizontal", ["elastique"], ["haut_dos", "coude"], ["rowing-haltere", "tirage-horizontal", "rowing-trx"],
    { a: ["tirage elastique", "rowing bande", "row elastique"], load: NONE, cue: "Au sol ou debout, tire les coudes vers l'arrière." }),

  // ——— Haut du corps : tirage vertical ———
  E("tractions", "Tractions", "haut", "tirage_vertical", ["barre_traction"], ["epaule", "coude", "haut_dos", "poignet", "nuque"], ["tirage-vertical", "tractions-assistees", "tirage-horizontal"],
    { a: ["traction", "pull up", "pull-up", "tractions pronation", "tractions prise large"], load: PDC, cue: "Pars bras tendus, menton au-dessus de la barre." }),
  E("tractions-supination", "Tractions supination", "haut", "tirage_vertical", ["barre_traction"], ["coude", "epaule", "haut_dos", "poignet", "nuque"], ["tractions", "tirage-vertical-serre", "pullover-poulie"],
    { a: ["chin up", "chin-up", "tractions prise inversee", "tractions paumes vers toi"], load: PDC, cue: "Paumes vers toi, poitrine vers la barre." }),
  E("tractions-assistees", "Tractions assistées", "haut", "tirage_vertical", ["machine"], ["epaule", "coude", "haut_dos"], ["tirage-vertical", "tractions", "rowing-inverse"],
    { a: ["tractions elastique", "traction assistee", "assisted pull up", "machine a tractions"], load: PDC, cue: "Moins d'aide chaque mois, même technique." }),
  E("tirage-vertical", "Tirage vertical", "haut", "tirage_vertical", ["poulie"], ["epaule", "coude", "haut_dos"], ["tractions-assistees", "tirage-vertical-serre", "pullover-poulie", "tirage-horizontal"],
    { a: ["lat pulldown", "tirage poitrine", "tirage haut", "tirage vertical prise large", "tirage poulie haute"], cue: "Tire la barre vers le haut de la poitrine, dos bien droit." }),
  E("tirage-vertical-serre", "Tirage vertical prise serrée", "haut", "tirage_vertical", ["poulie"], ["coude", "epaule", "haut_dos"], ["tirage-vertical", "tractions-supination", "pullover-poulie"],
    { a: ["tirage triangle", "tirage serre", "close grip pulldown"], cue: "Coudes vers les hanches, sans balancer." }),
  E("pullover-poulie", "Pull-over à la poulie", "haut", "tirage_vertical", ["poulie"], ["epaule", "haut_dos"], ["tirage-vertical", "pullover-haltere", "rowing-haltere"],
    { a: ["straight arm pulldown", "tirage bras tendus", "pullover poulie"], cue: "Bras presque tendus, ramène la barre vers les cuisses." }),
  E("pullover-haltere", "Pull-over haltère", "haut", "tirage_vertical", ["halteres", "banc"], ["epaule", "haut_dos", "bas_dos"], ["pullover-poulie", "tirage-vertical", "rowing-haltere"],
    { a: ["pullover", "pull over", "pullover halteres"], cue: "Descends derrière la tête sans cambrer." }),

  // ——— Haut du corps : bras ———
  E("curl-biceps-barre", "Curl biceps barre", "haut", "biceps", ["barre"], ["coude", "poignet"], ["curl-halteres", "curl-marteau", "curl-poulie"],
    { a: ["curl barre", "curl ez", "curl barre ez", "curl biceps"], cue: "Coudes fixes, monte sans élan." }),
  E("curl-halteres", "Curl haltères", "haut", "biceps", ["halteres"], ["coude"], ["curl-marteau", "curl-poulie", "curl-biceps-barre"],
    { a: ["curl alterne", "curl biceps halteres", "curl halteres alterne"], cue: "Tourne la paume vers le haut en montant." }),
  E("curl-marteau", "Curl marteau", "haut", "biceps", ["halteres"], ["coude", "poignet"], ["curl-halteres", "curl-poulie", "curl-incline"],
    { a: ["hammer curl", "curl prise marteau", "curl neutre"], cue: "Pouces vers le haut, coudes le long du corps." }),
  E("curl-poulie", "Curl à la poulie", "haut", "biceps", ["poulie"], ["coude"], ["curl-halteres", "curl-marteau", "curl-elastique"],
    { a: ["curl biceps poulie", "cable curl", "curl poulie basse"], cue: "Tension continue, redescends lentement." }),
  E("curl-incline", "Curl incliné", "haut", "biceps", ["halteres", "banc"], ["coude", "epaule"], ["curl-halteres", "curl-pupitre", "curl-poulie"],
    { a: ["incline curl", "curl banc incline"], cue: "Bras pendants derrière le buste, monte sans avancer les coudes." }),
  E("curl-pupitre", "Curl pupitre", "haut", "biceps", ["barre", "banc"], ["coude", "poignet"], ["curl-halteres", "curl-poulie", "curl-biceps-barre"],
    { a: ["larry scott", "preacher curl", "curl au pupitre"], cue: "Ne tends pas complètement le bras en bas." }),
  E("curl-elastique", "Curl élastique", "haut", "biceps", ["elastique"], ["coude"], ["curl-halteres", "curl-marteau", "curl-poulie"],
    { a: ["curl bande", "curl biceps elastique"], load: NONE, cue: "Pieds sur l'élastique, coudes fixes." }),
  E("extension-triceps-poulie", "Extension triceps à la poulie", "haut", "triceps", ["poulie"], ["coude"], ["barre-front", "extension-triceps-nuque", "kickback-triceps"],
    { a: ["pushdown", "triceps poulie", "extension triceps corde", "triceps a la corde", "poulie triceps", "push down"], cue: "Coudes collés, tends les bras complètement." }),
  E("barre-front", "Barre au front", "haut", "triceps", ["barre", "banc"], ["coude", "epaule", "poignet"], ["extension-triceps-poulie", "extension-triceps-nuque", "developpe-couche-serre"],
    { a: ["skull crusher", "extension triceps couche", "barre front"], cue: "Coudes fixes, descends la barre vers le front." }),
  E("extension-triceps-nuque", "Extension triceps au-dessus de la tête", "haut", "triceps", ["halteres"], ["coude", "epaule", "nuque", "bas_dos"], ["extension-triceps-poulie", "barre-front", "kickback-triceps"],
    { a: ["extension nuque", "overhead extension", "triceps nuque", "extension verticale"], cue: "Coudes vers le plafond, descends derrière la tête." }),
  E("kickback-triceps", "Extension triceps buste penché (kickback)", "haut", "triceps", ["halteres"], ["coude", "bas_dos"], ["extension-triceps-poulie", "extension-triceps-nuque", "extension-triceps-elastique"],
    { a: ["kickback triceps haltere", "kick back triceps", "extension triceps buste penche", "kickback triceps"], cue: "Bras collé au corps, tends l'avant-bras vers l'arrière." }),
  E("extension-triceps-elastique", "Extension triceps élastique", "haut", "triceps", ["elastique"], ["coude"], ["extension-triceps-poulie", "kickback-triceps", "pompes-diamant"],
    { a: ["triceps elastique", "extension elastique"], load: NONE, cue: "Coudes fixes, tends les bras jusqu'au bout." }),
  E("curl-poignets", "Curl poignets", "haut", "avant_bras", ["halteres"], ["poignet", "coude"], ["farmer-walk", "curl-marteau"],
    { a: ["wrist curl", "avant bras", "flexion des poignets"], cue: "Avant-bras posés, seul le poignet bouge." }),

  // ——— Tronc : gainage et abdos ———
  E("gainage-planche", "Gainage planche", "tronc", "gainage", ["tapis"], ["abdos", "bas_dos", "epaule"], ["gainage-planche-genoux", "dead-bug", "bird-dog"],
    { a: ["planche", "gainage", "plank", "gainage ventral", "gainage avant bras"], unit: "sec", load: PDC, cue: "Coudes sous les épaules, serre les fessiers, garde le dos bien plat." }),
  E("gainage-planche-genoux", "Gainage planche sur les genoux", "tronc", "gainage", ["tapis"], ["abdos", "epaule"], ["gainage-planche", "dead-bug", "bird-dog"],
    { a: ["planche genoux", "gainage genoux", "gainage facile"], unit: "sec", load: PDC, cue: "Genoux au sol, épaules au-dessus des coudes." }),
  E("gainage-lateral", "Gainage latéral", "tronc", "gainage", ["tapis"], ["abdos", "epaule", "hanche"], ["gainage-lateral-genoux", "pallof", "suitcase-carry"],
    { a: ["planche laterale", "side plank", "gainage cote", "gainage sur le cote"], unit: "sec", load: PDC, cue: "Hanches hautes, corps aligné de la tête aux pieds." }),
  E("gainage-lateral-genoux", "Gainage latéral sur les genoux", "tronc", "gainage", ["tapis"], ["abdos", "epaule"], ["gainage-lateral", "pallof", "dead-bug"],
    { a: ["planche laterale genoux", "side plank genoux"], unit: "sec", load: PDC, cue: "Genoux fléchis, pousse la hanche vers le haut." }),
  E("dead-bug", "Insecte mort (dead bug)", "tronc", "gainage", ["tapis"], ["abdos", "bas_dos"], ["bird-dog", "gainage-planche-genoux", "pallof"],
    { a: ["deadbug", "insecte mort", "dead bugs", "dead bug"], load: PDC, cue: "Bas du dos collé au sol, bouge bras et jambe opposés." }),
  E("bird-dog", "Chien d'arrêt (bird dog)", "tronc", "gainage", ["tapis"], ["abdos", "bas_dos", "poignet"], ["dead-bug", "gainage-planche-genoux", "pallof"],
    { a: ["chien d arret", "quadrupedie bras jambe", "birddog", "bird dog"], load: PDC, cue: "À quatre pattes, allonge bras et jambe opposés sans bouger le bassin." }),
  E("pallof", "Gainage anti-rotation (Pallof press)", "tronc", "gainage", ["poulie"], ["abdos"], ["gainage-lateral", "dead-bug", "suitcase-carry"],
    { a: ["anti rotation", "pallof press", "presse pallof", "gainage anti rotation"], inc: 1, cue: "Pousse les mains devant toi sans laisser le buste tourner." }),
  E("roue-abdos", "Roue abdominale", "tronc", "gainage", ["roue_abdos"], ["abdos", "bas_dos", "epaule"], ["gainage-planche", "dead-bug", "releve-jambes"],
    { a: ["ab wheel", "roulette abdos", "roue abdos", "rollout"], load: PDC, cue: "Avance seulement tant que le dos reste neutre." }),
  E("hollow", "Position creuse", "tronc", "gainage", ["tapis"], ["abdos", "bas_dos", "nuque"], ["dead-bug", "gainage-planche", "crunch"],
    { a: ["hollow hold", "hollow body", "banane", "hollow rock"], unit: "sec", load: PDC, cue: "Bas du dos plaqué au sol, bras et jambes tendus." }),
  E("shoulder-taps", "Planche avec touches d'épaules", "tronc", "gainage", ["tapis"], ["abdos", "poignet", "epaule", "bas_dos"], ["gainage-planche", "dead-bug", "bird-dog"],
    { a: ["shoulder taps", "planche touche epaule", "taps epaules"], load: PDC, cue: "Pieds écartés, touche l'épaule opposée sans bouger le bassin." }),
  E("crunch", "Crunch", "tronc", "flexion_tronc", ["tapis"], ["abdos", "nuque", "bas_dos"], ["dead-bug", "crunch-velo", "releve-jambes"],
    { a: ["crunchs", "abdos crunch", "crunch au sol", "abdos"], load: PDC, cue: "Enroule le haut du dos, regard vers le plafond." }),
  E("crunch-velo", "Crunch vélo", "tronc", "flexion_tronc", ["tapis"], ["abdos", "nuque", "bas_dos"], ["crunch", "dead-bug", "russian-twist"],
    { a: ["bicycle crunch", "pedalage abdos", "crunch bicyclette"], load: PDC, cue: "Coude vers le genou opposé, sans tirer sur la nuque." }),
  E("crunch-oblique", "Crunch oblique", "tronc", "rotation", ["tapis"], ["abdos", "nuque", "bas_dos"], ["crunch-velo", "gainage-lateral", "russian-twist"],
    { a: ["obliques", "abdos obliques", "oblique crunch"], load: PDC, cue: "Amène une épaule vers le genou opposé, sans tirer sur la nuque." }),
  E("releve-jambes", "Relevé de jambes", "tronc", "flexion_tronc", ["tapis"], ["abdos", "bas_dos", "hanche"], ["dead-bug", "crunch", "releve-genoux-suspendu"],
    { a: ["leg raise", "releves de jambes", "releve de jambes allonge"], load: PDC, cue: "Bas du dos collé, descends lentement." }),
  E("releve-genoux-suspendu", "Relevé de genoux suspendu", "tronc", "flexion_tronc", ["barre_traction"], ["abdos", "epaule", "hanche", "bas_dos", "poignet"], ["releve-jambes", "crunch", "dead-bug"],
    { a: ["hanging knee raise", "releves de genoux", "chaise romaine", "releve de genoux"], load: PDC, cue: "Monte les genoux en enroulant le bassin, sans balancer." }),
  E("releve-jambes-suspendu", "Relevé de jambes suspendu", "tronc", "flexion_tronc", ["barre_traction"], ["abdos", "hanche", "epaule", "bas_dos", "poignet"], ["releve-genoux-suspendu", "releve-jambes", "toes-to-bar"],
    { a: ["hanging leg raise", "releves de jambes suspendus", "releve de jambes a la barre", "leg raise suspendu"], load: PDC, cue: "Jambes tendues, monte-les sans élan, redescends lentement." }),
  E("toes-to-bar", "Pieds à la barre (toes to bar)", "tronc", "flexion_tronc", ["barre_traction"], ["abdos", "epaule", "hanche", "bas_dos", "poignet"], ["releve-jambes-suspendu", "releve-genoux-suspendu", "releve-jambes"],
    { a: ["toes to bar", "t2b", "ttb", "pieds a la barre"], load: PDC, cue: "Ventre serré, monte les pieds toucher la barre, bras tendus." }),
  E("crunch-poulie", "Crunch à la poulie", "tronc", "flexion_tronc", ["poulie"], ["abdos", "bas_dos"], ["crunch", "releve-jambes", "dead-bug"],
    { a: ["cable crunch", "crunch a genoux poulie"], inc: 2, cue: "À genoux, enroule le buste vers le sol." }),
  E("russian-twist", "Rotations assises (russian twist)", "tronc", "rotation", ["tapis"], ["abdos", "bas_dos"], ["pallof", "bucheron-poulie", "crunch-velo"],
    { a: ["twist russe", "rotations assises", "russian twists", "russian twist"], load: PDC, cue: "Buste incliné, tourne les épaules, pas seulement les bras." }),
  E("bucheron-poulie", "Bûcheron à la poulie", "tronc", "rotation", ["poulie"], ["abdos", "epaule", "bas_dos"], ["pallof", "russian-twist", "gainage-lateral"],
    { a: ["woodchop", "bucheron", "rotation poulie", "wood chop"], inc: 1, cue: "Pivote depuis les hanches, bras presque tendus." }),
  E("superman", "Superman", "tronc", "extension_dos", ["tapis"], ["bas_dos", "haut_dos", "nuque"], ["bird-dog", "ytw", "extension-lombaires"],
    { a: ["extension du dos au sol", "superman au sol"], load: PDC, cue: "Sur le ventre, décolle bras et jambes sans forcer." }),
  E("contraction-perinee", "Contraction du périnée", "tronc", "perinee", [], [], ["respiration", "dead-bug", "pont-fessier"],
    { a: ["perinee", "exercices du perinee", "plancher pelvien", "kegel", "contraction perineale"], load: NONE, cue: "Serre comme pour retenir une envie, tiens 5 secondes, puis relâche tout." }),

  // ——— Portés et mouvements complets ———
  E("farmer-walk", "Marche du fermier", "tronc", "porte", ["halteres"], ["poignet", "haut_dos", "bas_dos", "cheville", "pied", "epaule", "nuque"], ["suitcase-carry", "gainage-planche", "shrug"],
    { a: ["farmer walk", "farmer carry", "porte du fermier", "marche fermier"], unit: "m", inc: 2, cue: "Épaules basses, petits pas rapides, regard devant." }),
  E("suitcase-carry", "Marche valise", "tronc", "porte", ["halteres"], ["abdos", "poignet", "bas_dos", "cheville", "pied", "epaule", "nuque"], ["farmer-walk", "gainage-lateral", "pallof"],
    { a: ["suitcase carry", "porte valise", "marche a une main"], unit: "m", inc: 2, cue: "Une charge d'un côté, garde le buste droit." }),
  // Traîneau (sled, prowler) : en mètres, la charge ajoutée sur le traîneau.
  E("poussee-traineau", "Poussée de traîneau", "bas", "porte", ["traineau"], ["genou", "mollet", "cheville", "hanche", "pied", "bas_dos", "epaule"], ["fentes-marchees", "farmer-walk", "step-up", "sprint"],
    { a: ["sled push", "prowler", "prowler push", "pousser le traineau", "pousse traineau"], unit: "m", inc: 2.5, cue: "Bras tendus, buste penché, pousse le sol à chaque pas." }),
  E("tirage-traineau", "Tirage de traîneau", "bas", "porte", ["traineau"], ["genou", "hanche", "bas_dos", "cheville", "pied", "mollet"], ["poussee-traineau", "farmer-walk", "fentes-marchees"],
    { a: ["sled pull", "sled drag", "tirer le traineau", "marche arriere au traineau"], unit: "m", inc: 2.5, cue: "Sangles tendues, recule à petits pas, genoux fléchis." }),
  E("thruster", "Squat développé (thruster)", "bas", "complet", ["halteres"], ["genou", "epaule", "hanche", "coude", "bas_dos", "nuque"], ["squat-goblet", "developpe-epaules-halteres", "wall-ball"],
    { a: ["thrusters", "squat developpe", "thruster"], inc: 2, cue: "Remonte du squat et pousse au-dessus de la tête d'un seul élan." }),
  E("wall-ball", "Lancer de ballon au mur (wall ball)", "bas", "complet", ["medecine_ball"], ["genou", "epaule", "hanche", "bas_dos", "nuque"], ["thruster", "squat-goblet", "kettlebell-swing"],
    { a: ["wallball", "lancer de medecine ball au mur", "wall balls", "wall ball", "lancer de ballon au mur"], inc: 1, cue: "Squat complet, lance la balle en te relevant." }),
  E("power-clean", "Épaulé (power clean)", "bas", "complet", ["barre"], ["bas_dos", "hanche", "poignet", "genou", "epaule", "haut_dos", "nuque", "coude", "cheville"], ["kettlebell-swing", "souleve-de-terre", "thruster"],
    { a: ["power clean", "clean", "epaule barre"], cue: "Tire la barre d'un élan des jambes et rattrape-la sur l'avant des épaules." }),
  E("arrache", "Arraché (snatch)", "bas", "complet", ["barre"], ["epaule", "bas_dos", "poignet", "hanche", "genou", "nuque", "haut_dos", "coude", "cheville"], ["power-clean", "kettlebell-swing", "souleve-de-terre"],
    { a: ["snatch", "power snatch", "arrache barre"], cue: "Prise large, monte la barre d'un seul élan et reçois-la bras tendus." }),
  E("burpees", "Burpees", "cardio", "metabolique", [], ["poignet", "epaule", "genou", "hanche", "bas_dos", "cheville", "mollet", "pied", "abdos"], ["burpees-sans-saut", "mountain-climbers", "jumping-jacks"],
    { a: ["burpee", "burpies"], load: PDC, cue: "Pose les mains, saute les pieds en arrière, reviens, saute." }),
  E("burpees-sans-saut", "Burpees sans saut", "cardio", "metabolique", [], ["poignet", "epaule", "genou", "hanche", "bas_dos", "cheville", "pied", "mollet", "abdos"], ["burpees", "mountain-climbers", "squat-pdc"],
    { a: ["burpee sans saut", "burpees doux", "burpees marches"], load: PDC, cue: "Recule un pied après l'autre, sans sauter." }),
  E("mountain-climbers", "Grimpeur (mountain climbers)", "cardio", "metabolique", [], ["poignet", "epaule", "hanche", "genou", "abdos", "cheville", "pied", "bas_dos"], ["jumping-jacks", "gainage-planche", "burpees-sans-saut"],
    { a: ["mountain climber", "grimpeur", "montees de genoux au sol", "mountain climbers"], unit: "sec", load: PDC, cue: "Épaules au-dessus des mains, ramène les genoux vite." }),
  E("jumping-jacks", "Sauts écartés (jumping jacks)", "cardio", "metabolique", [], ["cheville", "genou", "pied", "mollet", "hanche", "epaule", "bas_dos"], ["jacks-sans-saut", "corde-a-sauter", "velo"],
    { a: ["jumping jack", "sauts ecartes", "sauts en etoile", "jumping jacks"], unit: "sec", load: PDC, cue: "Atterris sur l'avant du pied, bras au-dessus de la tête." }),
  E("jacks-sans-saut", "Pas écartés (jumping jacks sans saut)", "cardio", "metabolique", [], ["hanche", "cheville", "pied", "epaule", "genou", "mollet"], ["jumping-jacks", "marche-rapide", "velo"],
    { a: ["step jacks", "jacks sans saut", "jumping jacks marches", "jumping jacks sans saut", "pas ecartes"], unit: "sec", load: PDC, cue: "Écarte un pied après l'autre, bras en rythme." }),
  E("high-knees", "Montées de genoux", "cardio", "metabolique", [], ["cheville", "hanche", "pied", "mollet", "genou", "bas_dos"], ["jumping-jacks", "mountain-climbers", "velo"],
    { a: ["high knees", "skipping", "montee de genoux"], unit: "sec", load: PDC, cue: "Genoux à hauteur de hanches, reste sur l'avant du pied." }),
  E("medecine-ball-slam", "Lancer de ballon au sol (slam ball)", "cardio", "metabolique", ["medecine_ball"], ["epaule", "bas_dos", "hanche", "genou", "nuque", "abdos"], ["kettlebell-swing", "burpees-sans-saut", "high-knees"],
    { a: ["ball slam", "slam", "lancer de medecine ball au sol", "slam ball", "lancer de ballon au sol"], load: NONE, cue: "Monte la balle bras tendus, frappe le sol de tout le corps." }),
  E("battle-rope", "Cordes ondulatoires", "cardio", "metabolique", ["battle_rope"], ["epaule", "coude", "poignet", "bas_dos"], ["medecine-ball-slam", "rameur", "velo"],
    { a: ["battle rope", "battle ropes", "corde ondulatoire"], unit: "sec", cue: "Genoux fléchis, vagues rapides et régulières." }),

  // ——— Pliométrie ———
  E("squat-saute", "Squat sauté", "bas", "pliometrie", [], ["genou", "cheville", "hanche", "mollet", "pied", "bas_dos"], ["squat-pdc", "kettlebell-swing", "box-jump"],
    { a: ["jump squat", "squat jump", "squats sautes"], load: PDC, cue: "Atterris en douceur, genoux souples." }),
  E("fentes-sautees", "Fentes sautées", "bas", "pliometrie", [], ["genou", "cheville", "hanche", "mollet", "pied", "bas_dos"], ["fentes-arriere", "squat-saute", "pogo"],
    { a: ["jump lunges", "fentes sautees alternees", "split jump"], load: PDC, cue: "Change de jambe en l'air, atterris sans bruit." }),
  E("box-jump", "Saut sur box", "bas", "pliometrie", ["box"], ["genou", "cheville", "hanche", "mollet", "pied", "bas_dos"], ["squat-saute", "step-up", "kettlebell-swing"],
    { a: ["box jump", "sauts sur caisse", "saut sur caisse"], load: PDC, cue: "Atterris en douceur sur le box, redescends en marchant." }),
  E("pogo", "Sautillements chevilles", "bas", "pliometrie", [], ["cheville", "mollet", "pied", "genou", "bas_dos"], ["corde-a-sauter", "mollets-une-jambe", "jumping-jacks"],
    { a: ["pogo jumps", "pogos", "rebonds chevilles", "sautillements"], unit: "sec", load: PDC, cue: "Petits rebonds rapides, genoux presque tendus." }),
  E("sauts-lateraux", "Sauts latéraux", "bas", "pliometrie", [], ["cheville", "genou", "hanche", "mollet", "pied", "bas_dos"], ["fentes-laterales", "pogo", "jumping-jacks"],
    { a: ["skater", "patineur", "bonds lateraux", "skater jumps"], load: PDC, cue: "Bondis de côté, stabilise-toi une seconde sur une jambe." }),

  // ——— Cardio ———
  E("course", "Course à pied", "cardio", "cardio", [], ["genou", "cheville", "mollet", "pied", "hanche", "ischios", "bas_dos"], ["velo", "elliptique", "ski-erg", "marche-rapide"],
    { a: ["footing", "jogging", "courir", "run", "running", "endurance fondamentale", "sortie longue", "course"], unit: "sec", cue: "Allure où tu peux parler en phrases courtes." }),
  E("course-fractionnee", "Course fractionnée", "cardio", "cardio", [], ["ischios", "mollet", "cheville", "genou", "pied", "hanche", "bas_dos"], ["velo", "rameur", "ski-erg", "marche-rapide"],
    { a: ["fractionne", "intervalles course", "30 30", "vma", "fractionne course", "interval training"], unit: "sec", cue: "Effort soutenu mais régulier sur chaque répétition." }),
  E("sprint", "Sprint", "cardio", "cardio", [], ["ischios", "mollet", "cheville", "genou", "pied", "hanche", "bas_dos"], ["course-fractionnee", "velo", "rameur", "marche-rapide"],
    { a: ["sprints", "acceleration", "course en cote"], unit: "m", cue: "Échauffe-toi bien avant. Relâche les épaules." }),
  // « J'ai marché 20 minutes » : une marche, pas une « marche rapide » (EQ-25).
  E("marche", "Marche", "cardio", "cardio", [], ["pied", "cheville", "mollet"], ["marche-rapide", "velo", "elliptique"],
    { a: ["marcher", "balade", "promenade", "marche tranquille", "walking", "walk", "marche a pied"], unit: "sec", cue: "À ton rythme : tu dois pouvoir parler en marchant." }),
  E("marche-rapide", "Marche rapide", "cardio", "cardio", [], ["pied", "cheville", "mollet"], ["marche", "marche-inclinee", "velo"],
    { a: ["marche active", "balade rapide", "marche nordique", "marche soutenue"], unit: "sec", cue: "Pas rapides, bras qui accompagnent." }),
  E("marche-inclinee", "Marche inclinée sur tapis", "cardio", "cardio", ["tapis_course"], ["mollet", "cheville", "pied", "ischios", "hanche", "bas_dos"], ["marche-rapide", "elliptique", "velo"],
    { a: ["incline walk", "tapis incline", "marche tapis incline", "marche en pente"], unit: "sec", cue: "Ne te tiens pas aux poignées." }),
  E("velo", "Vélo", "cardio", "cardio", ["velo"], ["genou", "hanche"], ["elliptique", "rameur", "marche-rapide"],
    { a: ["velo d appartement", "velo stationnaire", "bike", "home trainer", "spinning", "cycling", "biking"], unit: "sec", cue: "Selle à hauteur de hanche, genou presque tendu en bas." }),
  E("velo-air", "Vélo à air", "cardio", "cardio", ["velo"], ["genou", "epaule", "hanche"], ["velo", "rameur", "ski-erg", "marche-rapide"],
    { a: ["assault bike", "air bike", "airbike", "echo bike"], unit: "sec", cue: "Pousse et tire avec bras et jambes ensemble." }),
  E("rameur", "Rameur", "cardio", "cardio", ["rameur"], ["bas_dos", "genou", "haut_dos", "hanche", "coude"], ["velo", "ski-erg", "elliptique", "marche-rapide"],
    { a: ["rowing machine", "aviron", "ergometre", "concept2", "rameur indoor"], unit: "m", cue: "Jambes, puis buste, puis bras. Retour dans l'ordre inverse." }),
  E("elliptique", "Elliptique", "cardio", "cardio", ["elliptique"], ["genou", "hanche"], ["velo", "marche-inclinee", "rameur", "marche-rapide"],
    { a: ["velo elliptique", "cross trainer", "elliptical"], unit: "sec", cue: "Pousse dans les talons, garde le buste droit." }),
  E("ski-erg", "Ski-erg", "cardio", "cardio", ["ski_erg"], ["epaule", "bas_dos", "haut_dos", "coude", "abdos"], ["rameur", "battle-rope", "velo", "marche-rapide"],
    { a: ["skierg", "ski erg", "ergometre ski"], unit: "m", cue: "Tire avec le dos et les abdos, pas seulement les bras." }),
  E("corde-a-sauter", "Corde à sauter", "cardio", "cardio", ["corde_sauter"], ["mollet", "cheville", "pied", "genou", "bas_dos"], ["jumping-jacks", "velo", "rameur"],
    { a: ["corde", "sauts a la corde", "saut a la corde", "jump rope"], unit: "sec", cue: "Petits sauts, poignets qui tournent, coudes près du corps." }),
  E("double-unders", "Double saut à la corde (double-unders)", "cardio", "cardio", ["corde_sauter"], ["mollet", "cheville", "pied", "genou", "bas_dos"], ["corde-a-sauter", "jumping-jacks", "pogo", "velo"],
    { a: ["double unders", "double under", "du", "doubles sauts a la corde", "double saut a la corde"], cue: "Saute un peu plus haut, poignets rapides : la corde passe deux fois." }),
  E("stepper", "Montée d'escaliers", "cardio", "cardio", [], ["genou", "hanche", "mollet", "cheville", "pied"], ["marche-inclinee", "velo", "elliptique"],
    { a: ["escaliers", "stepper", "escalier", "stairmaster"], unit: "sec", cue: "Pose tout le pied sur la marche." }),
  E("natation", "Natation", "cardio", "cardio", ["piscine"], ["epaule", "nuque"], ["velo", "elliptique", "marche-rapide"],
    { a: ["nage", "piscine", "crawl", "brasse", "nager"], unit: "m", cue: "Allure régulière, souffle calé sur les mouvements." }),

  // ——— Mobilité, étirements, équilibre ———
  E("chat-vache", "Dos rond puis creux (chat-vache)", "mobilite", "mobilite", ["tapis"], ["bas_dos", "haut_dos", "poignet"], ["rotation-thoracique", "genoux-poitrine", "posture-enfant"],
    { a: ["chat-vache", "cat cow", "dos rond dos creux", "dos rond puis creux", "chat vache"], cue: "Lentement, au rythme de ta respiration." }),
  E("rotation-thoracique", "Rotation du haut du dos", "mobilite", "mobilite", ["tapis"], ["haut_dos", "epaule"], ["chat-vache", "extension-thoracique", "cercles-epaules"],
    { a: ["rotations thoraciques", "open book", "livre ouvert", "rotation thoracique", "ouverture thoracique"], cue: "Sur le côté, ouvre le bras et suis-le du regard." }),
  E("extension-thoracique", "Extension thoracique", "mobilite", "mobilite", ["rouleau"], ["haut_dos"], ["rotation-thoracique", "etirement-pectoraux", "chat-vache"],
    { a: ["extension thoracique rouleau", "rouleau thoracique", "foam roller dos"], cue: "Mains derrière la tête, bascule doucement en arrière." }),
  E("mobilite-hanches", "Rotation des hanches 90/90", "mobilite", "mobilite", ["tapis"], ["hanche", "genou"], ["fente-basse", "etirement-fessiers", "chat-vache"],
    { a: ["mobilité des hanches 90/90", "mobilité des hanches", "rotation des hanches", "90 90", "mobilite hanche", "cercles de hanches", "ouverture de hanches", "hip 90 90"], cue: "Au sol, genoux à 90°, bascule d'un côté à l'autre." }),
  E("fente-basse", "Étirement en fente basse", "mobilite", "etirement", ["tapis"], ["hanche", "genou", "cheville"], ["mobilite-hanches", "etirement-quadriceps", "etirement-ischios"],
    { a: ["etirement psoas", "psoas", "etirement hip flexor", "fente basse", "etirement flechisseurs de hanche"], unit: "sec", cue: "Genou arrière au sol, avance le bassin sans cambrer." }),
  E("etirement-ischios", "Étirement arrière de cuisse", "mobilite", "etirement", ["tapis"], ["ischios", "bas_dos"], ["etirement-fessiers", "mobilite-hanches", "etirement-mollets"],
    { a: ["etirement ischios", "etirement ischio jambiers", "etirement arriere cuisse"], unit: "sec", cue: "Dos long, penche-toi depuis les hanches." }),
  E("etirement-fessiers", "Étirement des fessiers", "mobilite", "etirement", ["tapis"], ["hanche", "genou"], ["mobilite-hanches", "etirement-ischios", "genoux-poitrine"],
    { a: ["pigeon", "figure 4", "etirement piriforme", "etirement fessier"], unit: "sec", cue: "Cheville sur le genou opposé, rapproche doucement." }),
  E("etirement-quadriceps", "Étirement des quadriceps", "mobilite", "etirement", [], ["genou", "hanche"], ["fente-basse", "etirement-ischios", "mobilite-hanches"],
    { a: ["etirement quadri", "etirement avant de cuisse"], unit: "sec", cue: "Talon vers la fesse, genoux côte à côte." }),
  E("etirement-mollets", "Étirement des mollets", "mobilite", "etirement", [], ["mollet", "cheville"], ["mobilite-chevilles", "etirement-ischios", "posture-enfant"],
    { a: ["etirement mollet", "etirement mollet au mur"], unit: "sec", cue: "Mains au mur, talon arrière au sol." }),
  E("mobilite-chevilles", "Mobilité des chevilles", "mobilite", "mobilite", [], ["cheville", "genou", "mollet"], ["etirement-mollets", "mobilite-hanches", "equilibre-une-jambe"],
    { a: ["knee to wall", "genou au mur", "mobilite cheville", "flexion cheville"], cue: "Avance le genou vers le mur, talon au sol." }),
  E("cercles-epaules", "Cercles d'épaules", "mobilite", "mobilite", [], ["epaule"], ["passage-baton", "extension-thoracique", "etirement-nuque"],
    { a: ["rotations epaules", "moulinets", "cercles bras", "rotation des epaules"], cue: "Grands cercles lents, dans les deux sens." }),
  E("passage-baton", "Passages d'épaules au bâton", "mobilite", "mobilite", ["baton"], ["epaule"], ["cercles-epaules", "glissements-muraux", "extension-thoracique"],
    { a: ["dislocations epaule", "passe baton", "shoulder dislocates", "passage d epaules"], cue: "Bras tendus, passe derrière puis devant, prise large." }),
  E("glissements-muraux", "Glissements au mur", "mobilite", "mobilite", [], ["epaule", "haut_dos"], ["passage-baton", "extension-thoracique", "ecarte-elastique"],
    { a: ["wall slides", "anges au mur", "wall angels"], cue: "Dos et bras contre le mur, monte en gardant le contact." }),
  E("etirement-pectoraux", "Étirement des pectoraux", "mobilite", "etirement", [], ["epaule"], ["extension-thoracique", "passage-baton", "rotation-thoracique"],
    { a: ["etirement pecs", "etirement pectoral", "etirement poitrine au mur"], unit: "sec", cue: "Avant-bras contre un mur, tourne doucement le buste." }),
  E("etirement-nuque", "Mobilité de la nuque", "mobilite", "mobilite", [], ["nuque"], ["cercles-epaules", "extension-thoracique", "respiration"],
    { a: ["etirement cou", "mobilite cou", "etirement nuque", "rotations de la tete"], cue: "Mouvements lents et petits, jamais en force." }),
  E("posture-enfant", "Posture de l'enfant", "mobilite", "etirement", ["tapis"], ["bas_dos", "genou", "hanche", "epaule"], ["chat-vache", "respiration", "rotation-thoracique"],
    { a: ["child pose", "posture enfant", "etirement dos", "position de l enfant"], unit: "sec", cue: "Fesses vers les talons, bras allongés, respire dans le dos." }),
  E("genoux-poitrine", "Genoux à la poitrine", "mobilite", "etirement", ["tapis"], ["bas_dos", "hanche", "genou"], ["posture-enfant", "respiration", "rotation-thoracique"],
    { a: ["genoux poitrine", "enroulement lombaire", "genoux contre la poitrine"], unit: "sec", cue: "Sur le dos, ramène les genoux et berce-toi doucement." }),
  E("squat-profond-tenu", "Squat profond tenu", "mobilite", "mobilite", [], ["hanche", "genou", "cheville", "bas_dos"], ["mobilite-hanches", "mobilite-chevilles", "posture-enfant"],
    { a: ["deep squat hold", "squat assis", "squat profond"], unit: "sec", cue: "Talons au sol, coudes poussent les genoux vers l'extérieur." }),
  E("respiration", "Respiration lente", "mobilite", "respiration", ["tapis"], [], ["posture-enfant", "genoux-poitrine"],
    { a: ["respiration abdominale", "respiration ventrale", "retour au calme", "coherence cardiaque", "respirer"], unit: "sec", cue: "Inspire 4 secondes par le nez, expire 6 secondes." }),
  E("equilibre-une-jambe", "Équilibre sur une jambe", "mobilite", "equilibre", [], ["cheville", "genou", "pied", "mollet", "hanche"], ["marche-talon-pointe", "pont-fessier", "mollets-une-jambe"],
    { a: ["equilibre", "appui unipodal", "tenir sur une jambe", "station unipodale"], unit: "sec", cue: "Près d'un appui au début. Regard fixe devant toi." }),
  E("marche-talon-pointe", "Marche talon-pointe", "mobilite", "equilibre", [], ["cheville", "pied", "mollet"], ["equilibre-une-jambe", "marche-rapide", "pont-fessier"],
    { a: ["marche en ligne", "marche funambule", "talon pointe"], unit: "m", cue: "Le talon touche la pointe de l'autre pied, à chaque pas." }),
];

/* ================= Index et recherche ================= */

const BY_ID = new Map(EXERCISES.map(e => [e.id, e]));

/** Matériel toujours là : le poids du corps, un tapis (ou le sol), une chaise. */
const ALWAYS = new Set(["tapis", "chaise"]);

/**
 * Normalise un texte pour comparer : minuscules, sans accents, ligatures dépliées, ponctuation → espaces.
 * @param {unknown} s
 * @returns {string}
 */
export function normText(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const STOP = new Set(["de", "du", "des", "la", "le", "les", "a", "au", "aux", "en", "avec", "sur", "d", "l", "et", "un", "une", "the", "mon", "ma", "mes"]);
const NOISE = new Set(["serie", "series", "rep", "reps", "repetition", "repetitions", "kg", "kilo", "kilos", "sec", "seconde", "secondes", "min", "minute", "minutes", "fois", "tour", "tours", "leste", "lestee", "charge", "chargee", "lourd", "lourde", "leger", "legere", "lent", "lente", "lentement"]);

/** Racine simple : enlève le pluriel (s, x). @param {string} w */
function stem(w) {
  if (w.length > 3 && (w.endsWith("s") || w.endsWith("x")) && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}
/**
 * Autres écritures d'un mot (après la racine), pour la recherche comme pour l'import : « Dév. militaire », « DVP »,
 * « élastik », « altères », et les mots anglais du matériel.
 */
const SPELL = new Map(Object.entries({
  dev: "developpe", dvp: "developpe", elastik: "elastique", altere: "haltere", dumbbell: "haltere", barbell: "barre",
}));
/** @param {unknown} s @returns {string[]} */
function tokens(s) {
  const all = normText(s).split(" ").filter(Boolean);
  const kept = all.filter(w => !STOP.has(w));
  // « pull-ups », « push-ups », « chin-ups » : « ups » a trois lettres, la racine simple ne l'enlève pas
  return (kept.length ? kept : all).map(w => {
    const r = w === "ups" ? "up" : stem(w);
    return SPELL.get(r) || r;
  });
}

/*
 * Une seule table d'abréviations pour la recherche et l'import (`searchExercises`, `exerciseByName`) : les abréviations
 * d'exercice des fiches de salle ne comptent qu'en premier mot (« DC barre », pas « curl HT ») ; celles du matériel
 * comptent partout (« Swing KB », « Squat PDC », « Rowing 1 bras DM »).
 */
const ABBR_HEAD = new Map(Object.entries({
  dc: "developpe couche", di: "developpe incline", dd: "developpe decline", dm: "developpe militaire",
  sdt: "souleve de terre", sdtjt: "souleve de terre jambes tendues", rdl: "souleve de terre roumain",
  ht: "hip thrust", bss: "fentes bulgares", ohp: "developpe militaire", kbs: "kettlebell swing",
}).map(([k, v]) => [k, tokens(v)]));
const ABBR_ANY = new Map(Object.entries({ kb: "kettlebell", db: "halteres", dm: "halteres", bb: "barre", pdc: "poids du corps" }).map(([k, v]) => [k, tokens(v)]));
/** Précisions de prise ou d'exécution qui ne changent pas l'exercice de la bibliothèque (« prise neutre », « strict »). */
const QUALIF = new Set(tokens("prise neutre large pronation supination strict stricte pause tempo explosif explosive controle controlee unilateral unilaterale alterne alternee complet complete partiel partielle poids corps"));
/** Mot de matériel → matériel de la bibliothèque. */
const GEAR_WORD = new Map([
  ["haltere", "halteres"], ["barre", "barre"], ["ez", "barre"], ["machine", "machine"], ["guidee", "machine"], ["smith", "machine"],
  ["poulie", "poulie"], ["cable", "poulie"], ["kettlebell", "kettlebell"], ["elastique", "elastique"], ["banc", "banc"],
  ["trx", "trx"], ["landmine", "landmine"],
]);
/** Mots qui veulent dire « sans matériel » : « à la maison », « au sol » (« sans matériel » se lit à part). */
const HOME = new Set(["maison", "domicile", "sol"]);
/**
 * « débutant », « facile », « doux » dans la recherche (CP-11) : une condition, pas un mot à trouver dans le nom. Restent
 * les exercices simples à apprendre et à doser (`EASY`) ; « pompes débutant » → pompes mains surélevées, sur les genoux,
 * contre le mur. Le même mouvement en plus facile, pour un exercice donné, reste `easierFor` (beginner.js).
 */
const EASY_WORDS = new Set(tokens("debutant debutante debuter debut facile doux douce novice initiation simple basique"));
/** Avec « débutant », des mots qui ne désignent rien de plus (« exercices faciles », « mouvements simples »). */
const GENERIC = new Set(tokens("exercice mouvement exo"));
/**
 * Pour qui débute ou reprend, dans l'ordre où on les propose quand rien d'autre ne départage : renforcement simple
 * (poids du corps, élastique, machines guidées), puis cardio doux, puis mobilité. Les 40 premiers forment une séance
 * complète : la liste du choix d'exercice s'arrête là.
 */
const EASY = [
  "squat-pdc", "assis-debout", "pont-fessier", "pompes-inclinees", "pompes-genoux", "pompes-murales", "rowing-elastique",
  "tirage-vertical", "tirage-horizontal", "presse-cuisses", "developpe-machine", "squat-goblet", "rowing-haltere",
  "sdt-roumain-halteres", "step-up", "fentes-arriere", "gainage-planche-genoux", "gainage-lateral-genoux", "dead-bug",
  "bird-dog", "superman", "chaise-murale", "developpe-epaules-machine", "abduction-allongee", "marche-laterale-elastique",
  "curl-halteres", "curl-elastique", "extension-triceps-elastique", "ecarte-elastique", "rotation-externe",
  "marche-rapide", "velo", "elliptique", "rameur", "jacks-sans-saut",
  "chat-vache", "mobilite-hanches", "cercles-epaules", "rotation-thoracique", "respiration",
  "leg-curl", "leg-extension", "developpe-sol", "contraction-perinee", "burpees-sans-saut", "marche-inclinee", "marche",
  "natation", "glissements-muraux", "equilibre-une-jambe", "marche-talon-pointe", "posture-enfant", "genoux-poitrine",
  "mobilite-chevilles", "etirement-mollets", "etirement-ischios", "etirement-fessiers", "etirement-quadriceps",
  "etirement-pectoraux", "fente-basse", "ytw",
];
const EASY_RANK = new Map(EASY.map((id, i) => [id, i]));
/** Exercice simple à apprendre et à doser (liste `EASY`) : ce qu'on propose à qui débute ou pour s'échauffer. @param {unknown} id */
export const isEasy = id => typeof id === "string" && EASY_RANK.has(id);
/**
 * En appui sur les genoux (à genoux, à quatre pattes) : ces exercices ne sollicitent pas le genou (zones), mais il
 * porte le poids du corps. Avec un genou à ménager ou douloureux, jamais en premier choix, et c'est dit (NE-13).
 */
export const KNEELING = Object.freeze(["pompes-genoux", "gainage-planche-genoux", "gainage-lateral-genoux", "bird-dog", "chat-vache", "crunch-poulie", "roue-abdos"]);
/** L'exercice se fait en appui sur les genoux (`KNEELING`). @param {unknown} id */
export const onKnees = id => typeof id === "string" && KNEELING.includes(id);

/**
 * Lecture d'un nom ou d'une requête dont les abréviations sont dépliées : les mots à trouver dans un nom, le matériel
 * nommé, « poids du corps » (ou « sans charge ») et « sans matériel » (ou « à la maison », « au sol »).
 * `rest` : les mots dans l'ordre, matériel compris, sans « poids du corps » ni « sans matériel ».
 * @param {string[]} toks
 * @returns {{ words: string[], gear: string[], pdc: boolean, home: boolean, rest: string[] }}
 */
function readQuery(toks) {
  /** @type {string[]} */
  const words = [];
  /** @type {string[]} */
  const gear = [];
  /** @type {string[]} */
  const rest = [];
  let pdc = false, home = false;
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i], next = toks[i + 1];
    if (w === "poid" && next === "corp") { pdc = true; i++; continue; }
    if (w === "san" && (next === "materiel" || next === "equipement")) { home = true; i++; continue; }
    if (w === "san" && next === "charge") { pdc = true; i++; continue; }
    if (HOME.has(w)) { home = true; continue; }
    rest.push(w);
    const g = GEAR_WORD.get(w);
    if (g) { if (!gear.includes(g)) gear.push(g); continue; }
    words.push(w);
  }
  return { words, gear, pdc, home, rest };
}

/**
 * Matériel nommé dans un nom libre (« Fentes marchées haltères » → ["halteres"]), sans doublon.
 * @param {unknown} name
 * @returns {string[]}
 */
export function gearIn(name) {
  return readQuery(expandAbbr(tokens(name))).gear;
}

/**
 * Distance d'édition bornée (Levenshtein), pour tolérer une faute de frappe : au-delà de `max`, renvoie `max + 1`.
 * @param {string} a @param {string} b @param {number} [max]
 */
function lev(a, b, max = 1) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const m = a.length, n = b.length;
  /** @type {number[]} */
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Exercices les plus courants, dans l'ordre : requête vide et départage des ex aequo. */
const POPULAR = ["squat", "developpe-couche", "souleve-de-terre", "tractions", "pompes", "squat-goblet", "fentes-marchees", "hip-thrust",
  "rowing-haltere", "tirage-vertical", "developpe-militaire", "gainage-planche", "presse-cuisses", "sdt-roumain", "tirage-horizontal",
  "developpe-couche-halteres", "developpe-incline-halteres", "curl-halteres", "extension-triceps-poulie", "elevations-laterales", "leg-curl",
  "leg-extension", "fentes-bulgares", "pont-fessier", "dips", "rowing-barre", "face-pull", "mollets-debout", "gainage-lateral", "dead-bug",
  "kettlebell-swing", "burpees", "mountain-climbers", "course", "course-fractionnee", "velo", "rameur", "marche-rapide", "corde-a-sauter", "chat-vache"];
const POP_RANK = new Map(POPULAR.map((id, i) => [id, i]));
const REGION_LABEL = new Map(REGIONS.map(r => [r.id, r.label]));
const EQUIP_LABEL = new Map(EQUIPMENT.map(q => [q.id, q.label]));

/** @typedef {{toks:string[], joined:string, isName:boolean, weak:boolean}} IndexText */
/**
 * `gear` : le matériel de l'exercice, plus celui que nomment son nom ou ses alias (« squat kettlebell » pour le squat
 * goblet) ; `bw` : faisable sans matériel ; `pdc` : au poids du corps (ou sans matériel) ; `bwSaid` : un nom ou un alias
 * le dit (« Squat poids du corps », « crunch au sol »).
 * @typedef {{ ex:Exercise, idx:number, rank:number, texts:IndexText[], gear:Set<string>, bw:boolean, pdc:boolean, bwSaid:boolean }} Entry
 */
/** @type {Entry[]} */
const INDEX = EXERCISES.map((ex, idx) => {
  /** @param {string} t @param {boolean} isName @param {boolean} weak @returns {IndexText} */
  const mk = (t, isName, weak) => {
    const toks = tokens(t);
    return { toks, joined: toks.join(" "), isName, weak };
  };
  // textes « faibles » : région et matériel (« cardio », « kettlebell », « élastique »), classés après les noms
  const weak = [REGION_LABEL.get(ex.region) || "", ...ex.equipment.map(q => EQUIP_LABEL.get(q) || "")].filter(Boolean);
  const texts = [mk(ex.name, true, false), ...ex.aliases.map(a => mk(a, false, false)), ...weak.map(w => mk(w, false, true))];
  const gear = new Set(ex.equipment);
  for (const t of texts) if (!t.weak) for (const w of t.toks) { const g = GEAR_WORD.get(w); if (g) gear.add(g); }
  const bw = ex.equipment.every(x => ALWAYS.has(x));
  const bwSaid = texts.some(t => { const r = readQuery(t.toks); return !t.weak && (r.pdc || r.home); });
  return { ex, idx, rank: POP_RANK.get(ex.id) ?? 1000 + idx, texts, gear, bw, pdc: bw || ex.load === PDC, bwSaid };
});
const BY_ENTRY = new Map(INDEX.map(e => [e.ex.id, e]));

/** Mots des noms et alias, pour séparer deux mots collés (« hipthrust », « legcurl »). */
const VOCAB = new Set(INDEX.flatMap(e => e.texts.filter(t => !t.weak).flatMap(t => t.toks)));
/** Deux mots connus collés (au moins 3 lettres chacun), ou null. @param {string} w @returns {string[]|null} */
function splitWord(w) {
  if (w.length < 6 || VOCAB.has(w) || /\d/.test(w)) return null;
  /** @type {string[]|null} */
  let best = null;
  let size = 0;
  for (let i = 3; i <= w.length - 3; i++) {
    const a = w.slice(0, i), b = w.slice(i);
    if (VOCAB.has(a) && VOCAB.has(b) && Math.min(a.length, b.length) > size) { best = [a, b]; size = Math.min(a.length, b.length); }
  }
  return best;
}
/**
 * Mots d'un nom libre, abréviations dépliées (`ABBR_HEAD` en premier mot, `ABBR_ANY` partout) et mots collés séparés.
 * @param {string[]} toks
 */
function expandAbbr(toks) {
  return toks.flatMap((w, i) => (i === 0 && ABBR_HEAD.get(w)) || ABBR_ANY.get(w) || splitWord(w) || [w]);
}

/**
 * Ressemblance d'un mot de la requête avec un mot d'un nom : identique, début du mot, mot un peu plus long
 * (« squatte »), une faute de frappe (deux entre mots d'au moins 8 lettres). 0 : aucune.
 * @param {string} w @param {string} tw
 */
function wordScore(w, tw) {
  if (tw === w) return 12;
  if (tw.startsWith(w)) return w.length >= 3 ? 8 : 5;
  if (w.length >= 5 && tw.length >= 4 && w.startsWith(tw) && w.length - tw.length <= 2) return 6;
  if (w.length >= 5 && lev(w, tw, 1) <= 1) return 4;
  if (w.length >= 8 && tw.length >= 8 && lev(w, tw, 2) <= 2) return 3;
  return 0;
}

/**
 * Score d'un texte (nom ou alias) pour une requête ; −1 si un mot de la requête manque.
 * @param {string[]} q @param {string} qj @param {IndexText} t
 */
function scoreText(q, qj, t) {
  if (t.weak) return scoreWeak(q, t);
  if (t.joined === qj) return 1000 + (t.isName ? 5 : 0);
  let sc = 0;
  const used = new Set();
  for (const w of q) {
    let best = 0, at = -1;
    t.toks.forEach((tw, i) => {
      if (used.has(i)) return;
      const s = wordScore(w, tw);
      if (s > best) { best = s; at = i; }
    });
    if (!best) return -1;
    used.add(at);
    sc += best;
  }
  sc -= (t.toks.length - used.size) * 2; // mots en plus dans le nom : un peu moins pertinent
  if (t.toks[0] && q[0] && t.toks[0].startsWith(q[0])) sc += 6;
  if (t.isName) sc += 3;
  return sc;
}
/** Région ou matériel : chaque mot de la requête doit commencer un mot du libellé ; score bas. @param {string[]} q @param {IndexText} t */
function scoreWeak(q, t) {
  for (const w of q) if (w.length < 3 || !t.toks.some(tw => tw.startsWith(w))) return -1;
  return 1;
}

/**
 * Le matériel, « sans matériel » et « débutant » lus comme des conditions sur l'exercice, pas comme des mots de son nom :
 * « KB goblet » → squat goblet (il se fait aussi à la kettlebell), « pompes PDC », « gainage maison », « débutant cardio ».
 * −1 si une condition manque ou si un mot restant n'est dans aucun nom ni alias (ni, pour « débutant », dans la zone ou
 * le matériel : « débutant mobilité »).
 * @param {{ words: string[], gear: string[], pdc: boolean, home: boolean, easy?: boolean }} r @param {Entry} e
 */
function scoreSoft(r, e) {
  if (r.gear.some(g => !e.gear.has(g)) || (r.home && !e.bw) || (r.pdc && !e.pdc)) return -1;
  const easyAt = EASY_RANK.get(e.ex.id);
  if (r.easy && easyAt === undefined) return -1;
  let sc = 0;
  if (r.words.length) {
    const qj = r.words.join(" ");
    sc = -1;
    for (const t of e.texts) if (!t.weak || r.easy) sc = Math.max(sc, scoreText(r.words, qj, t));
    if (sc < 0) return -1;
    // le nom entier sans le matériel : très proche, mais après un nom qui reprend toute la requête
    if (sc >= 1000) sc = 60;
  }
  // « squat maison » : Squat poids du corps avant Squat sauté ; seul (« sans matériel »), l'ordre habituel
  const said = r.words.length && (r.pdc || r.home) && e.bwSaid ? 6 : 0;
  // « débutant » : l'ordre de `EASY` départage (moins d'un point : jamais devant un nom plus proche de la requête)
  const ease = r.easy && easyAt !== undefined ? 2 + (EASY.length - easyAt) / (EASY.length + 1) : 0;
  return sc + 2 * (r.gear.length + (r.pdc ? 1 : 0) + (r.home ? 1 : 0)) + said + ease;
}

/**
 * Filtres du choix d'un exercice (éditeur) : matériel (« Sans matériel », « Élastique »…) et zone à ménager.
 * `aucun` : faisable sans matériel (un tapis ou une chaise suffisent, comme pour `isFeasible`).
 */
export const GEAR_FILTERS = [
  { id: "aucun", label: "Sans matériel" },
  { id: "elastique", label: "Élastique" },
  { id: "halteres", label: "Haltères" },
  { id: "kettlebell", label: "Kettlebell" },
  { id: "chaise", label: "Chaise ou banc" },
  { id: "machine", label: "Machine ou poulie" },
];
/** Zones à ménager proposées en filtre : l'exercice ne les sollicite pas (`zones`). */
export const SPARE_FILTERS = [
  { id: "genou", label: "Ménage les genoux" },
  { id: "bas_dos", label: "Ménage le bas du dos" },
];
/** @typedef {{ gear?: string|null, spare?: string[] }} ExerciseFilter */

/** @param {Entry} e @param {string} id */
function fitsGear(e, id) {
  if (id === "aucun") return e.bw;
  if (id === "chaise") return e.ex.equipment.some(q => q === "chaise" || q === "banc" || q === "box");
  if (id === "machine") return e.ex.equipment.some(q => q === "machine" || q === "poulie");
  return e.gear.has(id);
}
/** @param {Entry} e @param {ExerciseFilter} f */
function passes(e, f) {
  if (f.gear && !fitsGear(e, f.gear)) return false;
  return !(Array.isArray(f.spare) && f.spare.some(z => e.ex.zones.includes(z)));
}

/** @param {{e:Entry, sc:number}[]} hits */
function sortHits(hits) {
  return hits.sort((a, b) => b.sc - a.sc || a.e.rank - b.e.rank || a.e.ex.name.length - b.e.ex.name.length);
}

/**
 * Exercices qui répondent à une requête, meilleurs d'abord. Trois lectures, la meilleure compte : a) les mots tels
 * quels ; b) abréviations dépliées et mots collés séparés (« HT », « DC incliné », « hipthrust ») ; c) le matériel,
 * « sans matériel » et « débutant » comme conditions (`scoreSoft`). Les nombres seuls ne comptent pas (« rowing 1 bras »).
 * @param {unknown} q @param {ExerciseFilter} f
 */
function ranked(q, f) {
  let raw = tokens(q);
  const words = raw.filter(w => !/^\d+$/.test(w));
  if (words.length) raw = words;
  /** @type {{e:Entry, sc:number}[]} */
  const hits = [];
  if (!raw.length) {
    for (const e of INDEX) if (passes(e, f)) hits.push({ e, sc: 0 });
    return sortHits(hits);
  }
  const exp = expandAbbr(raw);
  const hard = exp.join(" ") === raw.join(" ") ? [raw] : [raw, exp];
  // « débutant », « facile », « doux » : une condition (`EASY`), pas un mot du nom (CP-11)
  const easy = exp.some(w => EASY_WORDS.has(w));
  const r = readQuery(exp.filter(w => !NOISE.has(w) && !EASY_WORDS.has(w) && !(easy && GENERIC.has(w))));
  const soft = r.gear.length || r.pdc || r.home || easy ? { ...r, easy } : null;
  for (const e of INDEX) {
    // la condition vaut aussi pour un nom qui reprend la requête (« doux » commence « double-unders »)
    if (!passes(e, f) || (easy && !EASY_RANK.has(e.ex.id))) continue;
    let best = -1;
    for (const h of hard) {
      const hj = h.join(" ");
      for (const t of e.texts) best = Math.max(best, scoreText(h, hj, t));
    }
    if (soft) best = Math.max(best, scoreSoft(soft, e));
    if (best >= 0) hits.push({ e, sc: best });
  }
  return sortHits(hits);
}

/**
 * Exercice par id.
 * @param {unknown} id
 * @returns {Exercise|undefined}
 */
export function getExercise(id) {
  return typeof id === "string" ? BY_ID.get(id) : undefined;
}

/**
 * Recherche tolérante (casse, accents, pluriels, mots dans le désordre, fautes de frappe, abréviations des fiches de
 * salle, matériel), meilleurs d'abord. Requête vide : les exercices les plus courants. `filter` : matériel et zone à
 * ménager (`GEAR_FILTERS`, `SPARE_FILTERS`).
 * @param {unknown} q
 * @param {number} [limit]
 * @param {ExerciseFilter} [filter]
 * @returns {Exercise[]}
 */
export function searchExercises(q, limit = 20, filter) {
  const n = Math.max(0, Math.min(500, Math.floor(Number(limit) || 0)));
  return ranked(q, filter || {}).slice(0, n).map(h => h.e.ex);
}

/**
 * « Tu voulais dire… ? » quand `searchExercises` ne trouve rien : l'exercice dont un nom ou un alias reprend le plus de
 * mots de la requête (au moins la moitié, dont un d'au moins 4 lettres ; « step up bas » → Montée sur banc).
 * undefined si rien n'approche.
 * @param {unknown} q
 * @param {ExerciseFilter} [filter]
 * @returns {Exercise|undefined}
 */
export function suggestExercise(q, filter) {
  const r = readQuery(expandAbbr(tokens(q).filter(w => !/^\d+$/.test(w) && !NOISE.has(w))));
  const words = r.words;
  if (!words.length) return undefined;
  /** @type {{e:Entry, found:number, sc:number}|null} */
  let best = null;
  for (const e of INDEX) {
    if (!passes(e, filter || {}) || r.gear.some(g => !e.gear.has(g)) || (r.home && !e.bw) || (r.pdc && !e.pdc)) continue;
    for (const t of e.texts) {
      if (t.weak) continue;
      let found = 0, sc = 0, long = false;
      const used = new Set();
      for (const w of words) {
        let bs = 0, at = -1;
        t.toks.forEach((tw, i) => {
          if (used.has(i)) return;
          const s = wordScore(w, tw);
          if (s > bs) { bs = s; at = i; }
        });
        if (!bs) continue;
        used.add(at);
        found++;
        sc += bs;
        if (w.length >= 4) long = true;
      }
      if (!long || found * 2 < words.length) continue;
      sc -= (t.toks.length - found) * 2;
      if (!best || found > best.found || (found === best.found && (sc > best.sc || (sc === best.sc && e.rank < best.e.rank)))) best = { e, found, sc };
    }
  }
  return best ? best.e.ex : undefined;
}

/**
 * Exercices qu'une requête nomme vraiment, pour retrouver les programmes qui les contiennent : un nom ou un alias
 * identique (abréviations dépliées : « DC », « HT »), ou un nom qui contient tous ses mots (« développé couché » →
 * aussi Développé couché haltères). Rien d'approché : ni faute de frappe, ni début de mot, ni matériel seul.
 * @param {unknown} q
 * @returns {Exercise[]} le plus proche d'abord
 */
export function exercisesNamed(q) {
  const raw = tokens(q);
  if (!raw.length) return [];
  const exp = expandAbbr(raw);
  const reads = exp.join(" ") === raw.join(" ") ? [raw] : [raw, exp];
  /** @type {{e:Entry, sc:number}[]} */
  const hits = [];
  for (const e of INDEX) {
    let sc = -1;
    for (const h of reads) {
      const hj = h.join(" ");
      for (const t of e.texts) {
        if (t.weak) continue;
        if (t.joined === hj) sc = Math.max(sc, 1000 + (t.isName ? 5 : 0));
        else if (t.isName && h.every(w => t.toks.includes(w))) sc = Math.max(sc, 100 - t.toks.length);
      }
    }
    if (sc >= 0) hits.push({ e, sc });
  }
  return sortHits(hits).map(h => h.e.ex);
}

/**
 * Correspondance floue d'un nom libre (import, dictée) : « dc », « développé-couché barre », « squats », « HT au sol ».
 * Renvoie undefined en cas de doute (rien de proche, ou deux exercices aussi plausibles) et quand le nom précise un
 * matériel que l'exercice trouvé n'utilise pas (« SDT KB » n'est jamais le soulevé de terre à la barre) ; « maison »,
 * « au sol », « sans matériel » ou « PDC » mènent à la version sans matériel du mouvement, sinon à undefined.
 * @param {unknown} name
 * @returns {Exercise|undefined}
 */
export function exerciseByName(name) {
  if (typeof name !== "string" || !name.trim() || name.length > 200) return undefined;
  const direct = BY_ID.get(name.trim());
  if (direct) return direct;
  const all = tokens(name);
  // replis, du plus sûr au plus large, seulement quand le nom tel quel ne donne rien : abréviations (« DC barre »),
  // puis sans les précisions (« Tirage vertical prise neutre »), puis sans le matériel (« Fentes marchées haltères »).
  const expanded = expandAbbr(all);
  const r = readQuery(expanded);
  const plain = r.rest.filter(w => !QUALIF.has(w));
  const bare = plain.filter(w => !GEAR_WORD.has(w));
  let prev = "";
  for (const toks of [all, expanded, plain, bare]) {
    const key = toks.join(" ");
    if (!toks.length || key === prev) continue;
    prev = key;
    const m = matchTokens(toks);
    if (m) return checkedMatch(m, toks, r, name);
  }
  return undefined;
}

/** Des mots de tous les jours à une lettre d'un exercice : « super » (superman), « salade » (balade), « l'écart » (écarté), « le plan » (planche). */
const EVERYDAY = new Set(tokens(`accès avion concept rame ramer rager rageur râleur rumeur arche balai malade manche marc match matcher mâche mâcher salade arrière basse base braise
  brosse crasse grasse datation notation nuage bûche bûcher boucher boucherie bikini ciseau blanche flanche gain lainage plan plancher plane plante plant bord borde corne coude mordre tordre bourse
  cour cours courbe courge courte couvrir mourir ourse brunch butte butter carte écart chaîne chasse chaire coiffer collet molle cross dent feinte fonte menthe mente pente rente tente vente dresse
  paresse pèse presser pressé pressée preste tresse périmé steppe stopper face pige pignon gobelet goulet linge longe lange moulin nord piston pistou point ponte pomme rompre pull super trac tract trait équilibrer appli`));
/**
 * Un exercice nommé dans une phrase adressée à quelqu'un, pas dans la liste d'une séance : même lecture que `exerciseByName`,
 * sans les mots de tous les jours qui lui ressemblent (« super », « salade », « carte ») ni « les courses », « une chaise ».
 * Le premier mot doit être celui de l'exercice : « ça marche pas », « selle vélo » ne le nomment pas.
 * @param {string} words
 * @returns {Exercise|undefined}
 */
export function exerciseSaid(words) {
  if (/(?:^| )(?:(?:les|des|mes) courses|une chaise)$/.test(normText(words))) return undefined;
  const ex = exerciseByName(words), e = ex && BY_ENTRY.get(ex.id);
  if (!e || (tokens(words).some(w => EVERYDAY.has(w)) && linkDoubt(words, e.ex.id))) return undefined;
  const first = expandAbbr(tokens(normText(words.replace(/^[ld]'/i, "")).split(" ")[0]));
  return e.texts.some(t => !t.weak && first.some(w => t.toks.some(tw => wordScore(w, tw) > 0))) ? ex : undefined;
}

/**
 * Garde-fou de `exerciseByName` : ce que le nom précise (matériel, poids du corps, sans matériel) et que la
 * correspondance n'a pas lu mot pour mot doit convenir à l'exercice trouvé.
 * @param {{ e: Entry, exact: boolean }} m @param {string[]} toks  mots comparés
 * @param {{ gear: string[], pdc: boolean, home: boolean }} r  ce que dit le nom entier @param {string} name
 * @returns {Exercise|undefined}
 */
function checkedMatch(m, toks, r, name) {
  const said = readQuery(toks);
  const read = (/** @type {boolean} */ inToks) => m.exact && inToks;
  for (const g of r.gear) if (!read(said.gear.includes(g)) && !m.e.gear.has(g)) return undefined;
  const needHome = r.home && !read(said.home) && !m.e.bw;
  const needPdc = r.pdc && !read(said.pdc) && !m.e.pdc;
  if (needHome || needPdc) return bodyweightVariant(m.e.ex.id, name);
  return m.e.ex;
}

/**
 * Version sans matériel du même mouvement, pour un nom nu relié à un exercice de salle dans une fiche « maison »
 * (« Squats » → Squat poids du corps) : son nom reprend le premier mot du coach. undefined si aucune, si plusieurs
 * conviennent sans que l'exercice en cite une, ou si l'exercice se fait déjà sans matériel.
 * @param {unknown} id
 * @param {unknown} name  le nom écrit par le coach
 * @returns {Exercise|undefined}
 */
export function bodyweightVariant(id, name) {
  const ex = getExercise(id);
  if (!ex || isFeasible(ex.id, [])) return undefined;
  const head = tokens(name).find(w => !NOISE.has(w) && !/\d/.test(w) && !GEAR_WORD.has(w));
  if (!head) return undefined;
  const fits = INDEX.filter(e => e.ex.id !== ex.id && e.ex.pattern === ex.pattern && isFeasible(e.ex.id, []) && e.texts[0].toks.includes(head)).map(e => e.ex);
  return fits.find(e => ex.alternatives.includes(e.id)) || (fits.length === 1 ? fits[0] : undefined);
}

/** Noms d'un autre sport, qui sont aussi le début d'un exercice. */
const OTHER_SPORT = new Set(["foot", "patin", "patins", "skate", "step"]);

/**
 * Cœur de `exerciseByName` sur des mots déjà normalisés : exact (nom ou alias), puis recouvrement avec une marge.
 * @param {string[]} all
 * @returns {{ e: Entry, exact: boolean }|undefined}
 */
function matchTokens(all) {
  // « Foot », « patin », « step » : un autre sport, pas le début de « footing », « patineurs », « stepper ».
  if (all.length === 1 && OTHER_SPORT.has(all[0])) return undefined;
  // 1) correspondance exacte sur le nom ou un alias (avant ou après retrait des chiffres et mots parasites)
  const q = all.filter(w => !NOISE.has(w) && !/\d/.test(w));
  for (const qj of [all.join(" "), q.join(" ")]) {
    if (!qj) continue;
    const exact = INDEX.filter(e => e.texts.some(t => !t.weak && t.joined === qj));
    if (exact.length === 1) return { e: exact[0], exact: true };
    if (exact.length > 1) {
      const byName = exact.filter(e => e.texts[0].joined === qj);
      return byName.length === 1 ? { e: byName[0], exact: true } : undefined;
    }
  }
  if (!q.length) return undefined;
  // 2) recouvrement des mots (précision × rappel), avec une marge sur le second
  const qs = new Set(q);
  /** @type {{e:Entry, f:number}[]} */
  const scored = [];
  for (const e of INDEX) {
    let best = 0;
    for (const t of e.texts) {
      if (t.weak || !t.toks.length) continue;
      let m = 0;
      const used = new Set();
      for (const w of qs) {
        const i = t.toks.findIndex((tw, k) => !used.has(k) && (tw === w || (w.length >= 4 && tw.startsWith(w)) || (w.length >= 5 && lev(w, tw) <= 1)));
        if (i >= 0) { used.add(i); m++; }
      }
      if (!m) continue;
      const p = m / qs.size, r = m / t.toks.length, f = (2 * p * r) / (p + r);
      if (f > best) best = f;
    }
    if (best > 0) scored.push({ e, f: best });
  }
  scored.sort((a, b) => b.f - a.f);
  const [a, b] = scored;
  if (!a || a.f < 0.75) return undefined;
  if (b && a.f - b.f < 0.1) return undefined;
  return { e: a.e, exact: false };
}

/**
 * Liaison faite par devinette, à faire vérifier (relecture d'un import) : le nom écrit par le coach ne désigne pas
 * l'exercice mot pour mot (nom ou alias, abréviations dépliées). null quand le nom désigne bien cet exercice, ou pour
 * un exercice inconnu.
 * @param {unknown} name  le nom écrit par le coach
 * @param {unknown} id  l'exercice relié
 * @returns {{ gear: string[] }|null}  `gear` : matériel nommé que l'exercice n'utilise pas
 */
export function linkDoubt(name, id) {
  const e = typeof id === "string" ? BY_ENTRY.get(id) : undefined;
  if (!e || typeof name !== "string" || !name.trim()) return null;
  const all = tokens(name);
  const q = all.filter(w => !NOISE.has(w) && !/\d/.test(w));
  const exp = expandAbbr(q);
  const r = readQuery(exp);
  // Les mots du nom sans le matériel ni « PDC » (« Rowing 1 bras DM », « Squat chaise PDC ») suffisent quand l'exercice
  // fait bien ce que ces précisions disent.
  const core = r.words.filter(w => !QUALIF.has(w));
  const fits = r.gear.every(g => e.gear.has(g)) && (!r.pdc || e.pdc) && (!r.home || e.bw);
  const sure = [all, q, exp, ...(fits ? [core] : [])].some(toks => toks.length > 0 && e.texts.some(t => !t.weak && t.joined === toks.join(" ")));
  if (sure) return null;
  return { gear: r.gear.filter(g => !e.gear.has(g)) };
}

/** Matériel qu'on a chez soi ou qu'on emporte : un exercice qui n'utilise que lui se fait hors de la salle. */
const LIGHT_GEAR = new Set(["tapis", "chaise", "elastique", "halteres", "kettlebell", "swiss_ball", "medecine_ball", "corde_sauter", "box", "rouleau", "baton", "trx"]);

/**
 * Exercice exigeant : force ou équilibre (tractions, squat sur une jambe), chocs (sauts, course), ou souffle (escaliers,
 * course fractionnée). D'après une seule table (`effort.js`) : proposé après les autres, et jamais à la place d'un exercice
 * plus simple.
 * @param {Exercise} e
 */
const demanding = e => effortOf(e.id) >= 5 || impactOf(e.id) > 0 || (e.region === "cardio" && effortOf(e.id) >= 4);
export const isDemanding = demanding;

/**
 * Alternatives à un exercice qui ne sollicitent aucune des zones à éviter :
 * d'abord celles listées pour l'exercice, puis même mouvement, puis même région.
 * `sameGear` (éditeur du coach) : pour un exercice qui se fait hors de la salle (assis-debout sur chaise, rowing
 * élastique), d'abord celles qui ne demandent pas plus de matériel que lui (listées, puis même mouvement), puis les
 * autres listées, puis le reste qui ne demande pas plus de matériel : on ne propose pas un squat barre à qui fait des
 * assis-debout. Dans chaque groupe, un exercice exigeant (pistol, sauts…) passe après les plus simples.
 * @param {unknown} id
 * @param {string[]} [avoidZones]
 * @param {number} [limit]
 * @param {{ sameGear?: boolean }} [opts]
 * @returns {Exercise[]}
 */
export function alternativesFor(id, avoidZones = [], limit = 8, opts = {}) {
  const ex = getExercise(id);
  if (!ex) return [];
  const avoid = new Set(Array.isArray(avoidZones) ? avoidZones.filter(z => typeof z === "string") : []);
  const ok = (/** @type {Exercise} */ e) => e.id !== ex.id && !e.zones.some(z => avoid.has(z));
  /** @type {Exercise[]} */
  const out = [];
  const seen = new Set([ex.id]);
  for (const aid of ex.alternatives) {
    const a = BY_ID.get(aid);
    if (a && !seen.has(a.id) && ok(a)) { out.push(a); seen.add(a.id); }
  }
  const eq = new Set(ex.equipment);
  const rest = EXERCISES.filter(e => !seen.has(e.id) && ok(e) && (e.pattern === ex.pattern || e.region === ex.region))
    .map((e, i) => ({ e, i, s: (e.pattern === ex.pattern ? 10 : 0) + (e.load === ex.load ? 2 : 0) + e.equipment.filter(x => eq.has(x)).length }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(x => x.e);
  let all = out.concat(rest);
  if (opts && opts.sameGear && ex.equipment.every(x => LIGHT_GEAR.has(x))) {
    const fits = (/** @type {Exercise} */ e) => e.equipment.every(x => ALWAYS.has(x) || eq.has(x));
    const listed = new Set(ex.alternatives);
    // Les alternatives listées gardent leur rang ; un exercice exigeant passe après les autres si celui-ci ne l'est pas.
    const harder = (/** @type {Exercise} */ e) => (!listed.has(e.id) && demanding(e) && !demanding(ex) ? 0.5 : 0);
    const tier = (/** @type {Exercise} */ e) => (fits(e) ? (listed.has(e.id) ? 0 : e.pattern === ex.pattern ? 1 : 3) : listed.has(e.id) ? 2 : 4) + harder(e);
    all = all.map((e, i) => ({ e, i, t: tier(e) })).sort((a, b) => a.t - b.t || a.i - b.i).map(x => x.e);
  }
  return all.slice(0, Math.max(0, Math.floor(Number(limit) || 0)));
}

/**
 * Exercices faisables avec un matériel donné (le poids du corps est toujours disponible).
 * @param {string[]} equipment
 * @returns {Exercise[]}
 */
export function exercisesFor(equipment) {
  const have = new Set(Array.isArray(equipment) ? equipment : []);
  return EXERCISES.filter(e => e.equipment.every(x => have.has(x) || x === "tapis" || x === "chaise"));
}

/**
 * La charge de cet exercice se lit-elle par haltère (« 12 kg » dans chaque main) ?
 * @param {unknown} id
 * @returns {boolean}
 */
export function isPerHand(id) {
  return getExercise(id)?.perHand === true;
}

/**
 * Exercice faisable avec ce matériel (même règle que `exercisesFor`) ?
 * @param {unknown} id
 * @param {string[]} equipment
 * @returns {boolean}
 */
export function isFeasible(id, equipment) {
  const ex = getExercise(id);
  if (!ex) return false;
  const have = new Set(Array.isArray(equipment) ? equipment : []);
  return ex.equipment.every(x => have.has(x) || ALWAYS.has(x));
}

/**
 * Premier exercice faisable avec ce matériel pour remplacer `id` : d'abord ses alternatives (dans l'ordre), puis un
 * exercice du même mouvement (même type de charge d'abord). Jamais l'exercice lui-même ; aucune zone de `avoidZones`.
 * Jamais plus dur ni avec plus de chocs (`noHarder`) : un rameur ne devient pas une course. null : rien ne convient, ou
 * exercice inconnu.
 * @param {unknown} id
 * @param {string[]} equipment  matériel disponible (ids de EQUIPMENT)
 * @param {string[]} [avoidZones]
 * @returns {Exercise|null}
 */
export function feasibleAlternative(id, equipment, avoidZones = []) {
  const ex = getExercise(id);
  if (!ex) return null;
  const avoid = new Set(Array.isArray(avoidZones) ? avoidZones : []);
  const ok = (/** @type {Exercise|undefined} */ e) => !!e && e.id !== ex.id && isFeasible(e.id, equipment) && !e.zones.some(z => avoid.has(z)) && noHarder(e.id, ex.id);
  for (const aid of ex.alternatives) {
    const a = BY_ID.get(aid);
    if (a && ok(a)) return a;
  }
  const same = EXERCISES.filter(e => e.pattern === ex.pattern && ok(e));
  return same.find(e => e.load === ex.load) || same[0] || null;
}

/**
 * Prescription par défaut pour un exercice ajouté à la main dans l'éditeur (jamais pour un import).
 * @param {unknown} id
 * @returns {{sets?:number, reps?:[number,number], sec?:number, m?:number, restSec?:number}}
 */
export function defaultPrescription(id) {
  const ex = getExercise(id);
  if (!ex) return { sets: 3, reps: [8, 12], restSec: 90 };
  if (ex.region === "cardio" && ex.unit === "sec" && ex.pattern === "cardio") return { sec: 1200 };
  if (ex.region === "cardio" && ex.unit === "m") return { m: 2000 };
  if (ex.region === "mobilite") return ex.unit === "sec" ? { sets: 2, sec: 30 } : ex.unit === "m" ? { sets: 2, m: 10 } : { sets: 2, reps: [8, 10] };
  if (ex.unit === "sec") return { sets: 3, sec: 30, restSec: 45 };
  if (ex.unit === "m") return { sets: 3, m: 30, restSec: 60 };
  return { sets: 3, reps: [8, 12], restSec: ex.load === "charge" ? 90 : 60 };
}
