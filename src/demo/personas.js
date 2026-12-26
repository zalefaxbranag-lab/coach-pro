// @ts-check
/**
 * Les 18 élèves fictifs de la démo. Ce sont des paramètres de simulation (âge, niveau, objectif, assiduité, tendance
 * de poids, risques de douleur…), pas des données : `simulate.js` les fait vivre jour après jour par le moteur.
 * Les jours (séances fixes, bilan) sont relatifs à aujourd'hui pour que l'état de départ soit le même chaque jour.
 * Noms manifestement fictifs ; aucune photo.
 */

/**
 * @typedef {{
 *   id:string, firstName:string, lastName:string, sex:'F'|'M', age:number, heightCm:number,
 *   level:'essentiel'|'complet'|'expert',
 *   goal:{type:import("../lib/types.js").GoalType, label:string, targetKg?:number},
 *   template:string,        // id d'un modèle de la bibliothèque ou d'un programme du coach (programs.js)
 *   format:'distance'|'presentiel'|'hybride',
 *   days:number,            // jours d'historique (12 semaines = 84)
 *   offsets?:number[],      // séances à jours fixes, en jours par rapport à aujourd'hui (0 = aujourd'hui)
 *   coachDays?:number[],    // hybride : jours (mêmes décalages) où la séance est faite avec le coach
 *   bilanAgo:number,        // jour du bilan hebdomadaire : il y a N jours (1 = hier)
 *   billing:{formula:'mensuel'|'forfait'|'seance', price:number, total?:number, used?:number},
 *   kg:number, slope:number, plateau?:number,   // poids de départ, kg par semaine, semaines de plateau à la fin
 *   tape?:{at:number[], by?:'coach', taille?:number[], hanches?:number[], poitrine?:number[], cuisse?:number[], bras?:number[]}, // mensurations, en cm, il y a `at` jours
 *   strength:number,        // charges de départ (1 = pratiquant moyen)
 *   adherence:number,       // probabilité de faire une séance prévue
 *   form:number,            // probabilité de remplir la forme du jour
 *   weigh:number,           // probabilité de se peser un jour donné
 *   meals:number,           // probabilité de noter ses repas un jour donné (complet, expert)
 *   hour:number,            // heure habituelle de séance (18.5 = 18 h 30)
 *   pain?:{zone:string, p:number, max:number},  // gêne récurrente (forme du jour)
 *   zones?:{zone:string, note:string}[],         // zones à ménager déclarées
 *   health?:string[],       // « oui » au questionnaire santé
 *   habits?:string[],
 *   cycle?:{enabled:boolean, regular:boolean, share:'rien'|'phase'|'ressenti', today?:number}, // today : jour du cycle au départ
 *   consent?:{forme?:boolean, corps?:boolean, nutrition?:boolean},
 *   tags?:string[], notes?:string[],
 *   talk:number,            // probabilité d'écrire au coach dans la semaine
 *   role?:'live'|'decroche'|'record'|'question'|'nouvelle'|'forfait'|'bilan',
 *   nutrition?:import("../lib/types.js").NutritionMode,  // mode choisi par le coach (sinon celui de base)
 *   light?:boolean,         // mange nettement sous son repère : sa fiche le dit au coach
 *   targets?:{kcal:number, protein:number},              // cible fixée par le coach
 *   weeks?:number,          // durée du programme en cours, en semaines (8 à 12)
 *   week?:number,           // semaine en cours au départ, après un premier cycle (sinon un seul programme depuis l'arrivée)
 *   endsIn?:number,         // jours restants du programme en cours au départ (à la place de week)
 *   bilanWeek?:'plateau'|'top'|'douleur'|'muet'|'normal' // dernier bilan laissé à valider au départ, et sa semaine
 * }} Persona
 */

/** @type {readonly Persona[]} */
export const PERSONAS = Object.freeze([
  {
    id: "julie", firstName: "Julie", lastName: "Moreau", sex: "F", age: 34, heightCm: 168, level: "complet",
    goal: { type: "remise_en_forme", label: "Retrouver de l'énergie et se remettre au sport" },
    template: "tpl-fullbody-debutant", format: "distance", days: 84, weeks: 10, week: 6, offsets: [0, 2, 4], bilanAgo: 3,
    billing: { formula: "mensuel", price: 150 }, kg: 64.8, slope: -0.12, strength: 0.55, adherence: 0.92, form: 0.9,
    weigh: 0.35, meals: 0.45, hour: 18.5, habits: ["Boire 1,5 L d'eau", "Marcher 30 min"],
    tape: { at: [78, 50, 22], taille: [76, 75.5, 74.5], hanches: [101, 100.5, 100], cuisse: [57, 57, 56.5] },
    // Jour 2 : l'accueil lui demande comment elle se sent, et sa réponse adapte la séance du jour. Les deux cycles d'avant, le même jour,
    // sa séance avait été allégée : elle voit déjà quel jour lui coûte. Aujourd'hui, rien n'est noté : c'est à elle de le dire.
    cycle: { enabled: true, regular: true, share: "rien", today: 2 }, tags: ["soir"], talk: 0.35, role: "live", nutrition: "macros",
    notes: ["Horaires décalés : séances plutôt en fin de journée.", "Veut reprendre la course à pied au printemps."],
  },
  {
    id: "martine", firstName: "Martine", lastName: "Lefèvre", sex: "F", age: 52, heightCm: 162, level: "essentiel",
    goal: { type: "remise_en_forme", label: "Reprendre une activité en douceur après dix ans d'arrêt" },
    template: "prg_coach_forme", format: "distance", days: 70, weeks: 12, week: 3, bilanAgo: 4, billing: { formula: "mensuel", price: 120 },
    kg: 71.2, slope: -0.15, strength: 0.35, adherence: 0.85, form: 0.6, weigh: 0.12, meals: 0, hour: 10,
    zones: [{ zone: "bas_dos", note: "Bas du dos raide le matin." }], habits: ["Marcher 20 min"], tags: ["reprise"],
    talk: 0.3, nutrition: "habitudes", notes: ["Un peu d'appréhension sur les exercices au sol : y aller progressivement."],
  },
  {
    id: "antoine", firstName: "Antoine", lastName: "Garnier", sex: "M", age: 29, heightCm: 181, level: "expert",
    goal: { type: "perte_de_poids", label: "Sèche : descendre à 78 kg en gardant la force", targetKg: 78 },
    template: "tpl-seche-expert", format: "distance", days: 84, weeks: 12, week: 8, bilanAgo: 1, billing: { formula: "mensuel", price: 220 },
    tape: { at: [76, 48, 27, 6], taille: [91, 88.5, 86.5, 86.5], poitrine: [107, 106.5, 106, 106], bras: [38, 38, 38, 38] },
    kg: 86.4, slope: -0.55, plateau: 3, strength: 1.15, adherence: 0.94, form: 0.95, weigh: 0.95, meals: 0.92, hour: 7,
    habits: ["10 000 pas", "Dormir 7 h"], tags: ["sèche"], talk: 0.25, role: "bilan", bilanWeek: "plateau",
    nutrition: "macros", targets: { kcal: 2500, protein: 170 },
    notes: ["Compte ses macros depuis deux ans, très rigoureux."],
  },
  {
    id: "camille", firstName: "Camille", lastName: "Roux", sex: "F", age: 31, heightCm: 165, level: "complet",
    goal: { type: "course", label: "Semi-marathon en mars, sans douleur" },
    template: "tpl-renfo-coureur", format: "distance", days: 84, weeks: 8, bilanAgo: 2, billing: { formula: "mensuel", price: 140 },
    kg: 57.4, slope: 0, strength: 0.6, adherence: 0.85, form: 0.8, weigh: 0.12, meals: 0.2, hour: 19,
    pain: { zone: "mollet", p: 0.03, max: 3 }, cycle: { enabled: true, regular: true, share: "rien" }, tags: ["course"],
    talk: 0.25, endsIn: 11, notes: ["Court trois fois par semaine en plus du renforcement."],
  },
  {
    id: "thomas", firstName: "Thomas", lastName: "Petit", sex: "M", age: 38, heightCm: 178, level: "complet",
    goal: { type: "perte_de_poids", label: "Perdre 8 kg avant l'été", targetKg: 84 },
    template: "prg_coach_fullbody", format: "distance", days: 63, weeks: 12, offsets: [-3, -1, 2], bilanAgo: 1, bilanWeek: "muet",
    billing: { formula: "mensuel", price: 150 }, kg: 93.6, slope: -0.35, strength: 0.8, adherence: 0.8, form: 0.6,
    weigh: 0.4, meals: 0.35, hour: 20, tags: [], talk: 0.2, role: "decroche",
    notes: ["Deux enfants en bas âge, semaines chargées."],
  },
  {
    id: "sarah", firstName: "Sarah", lastName: "Benali", sex: "F", age: 27, heightCm: 170, level: "complet", light: true,
    goal: { type: "prise_de_muscle", label: "Prendre du muscle sur le haut du corps" },
    template: "prg_coach_hautbas", format: "distance", days: 84, weeks: 10, week: 4, bilanAgo: 6, billing: { formula: "mensuel", price: 160 },
    kg: 60.2, slope: 0.1, strength: 0.7, adherence: 0.9, form: 0.85, weigh: 0.3, meals: 0.6, hour: 18,
    tape: { at: [74, 40, 9], bras: [27, 27.5, 28], poitrine: [87, 87.5, 88], cuisse: [54, 54.5, 55] },
    cycle: { enabled: true, regular: true, share: "ressenti", today: 2 }, tags: [], talk: 0.3,
  },
  {
    id: "karim", firstName: "Karim", lastName: "Haddad", sex: "M", age: 42, heightCm: 176, level: "expert",
    goal: { type: "force", label: "Soulevé de terre à 200 kg" },
    template: "tpl-force-5x5", format: "distance", days: 84, weeks: 12, week: 7, offsets: [-1, 1, 3], bilanAgo: 4,
    billing: { formula: "mensuel", price: 200 }, kg: 88.1, slope: 0.02, strength: 1.4, adherence: 0.96, form: 0.9,
    weigh: 0.5, meals: 0.5, hour: 19, tags: ["force"], talk: 0.2, role: "record", nutrition: "macros", bilanWeek: "top",
  },
  {
    id: "ines", firstName: "Inès", lastName: "Mercier", sex: "F", age: 24, heightCm: 163, level: "complet",
    goal: { type: "perte_de_poids", label: "Perdre 5 kg et se sentir mieux", targetKg: 61 },
    template: "tpl-perte-poids-circuit", format: "distance", days: 56, weeks: 12, bilanAgo: 3, billing: { formula: "mensuel", price: 130 },
    kg: 67.1, slope: -0.3, strength: 0.5, adherence: 0.85, form: 0.8, weigh: 0.35, meals: 0.7, hour: 12.5,
    cycle: { enabled: true, regular: false, share: "rien" }, tags: [], talk: 0.4, role: "question", bilanWeek: "normal",
  },
  {
    id: "nina", firstName: "Nina", lastName: "Fabre", sex: "F", age: 45, heightCm: 167, level: "essentiel",
    goal: { type: "sante_bien_etre", label: "Bouger plus et mieux gérer le stress" },
    template: "tpl-mobilite-sante", format: "distance", days: 2, weeks: 8, bilanAgo: 2, billing: { formula: "mensuel", price: 120 },
    kg: 70.3, slope: 0, strength: 0.4, adherence: 1, form: 0.6, weigh: 0, meals: 0, hour: 18, health: ["coeur_tension"],
    tags: ["nouvelle"], talk: 0, role: "nouvelle",
  },
  {
    id: "sophie", firstName: "Sophie", lastName: "Laurent", sex: "F", age: 58, heightCm: 160, level: "essentiel",
    goal: { type: "sante_bien_etre", label: "Garder la mobilité et l'équilibre" },
    template: "prg_coach_forme", format: "presentiel", days: 84, weeks: 10, week: 5, offsets: [-2, 2], bilanAgo: 3,
    billing: { formula: "forfait", price: 480, total: 10, used: 8 }, kg: 66, slope: 0, strength: 0.35, adherence: 0.95,
    form: 0, weigh: 0, meals: 0, hour: 10, tags: ["domicile"], talk: 0, role: "forfait",
    notes: ["Séances à domicile, plutôt le matin."],
  },
  {
    id: "gerard", firstName: "Gérard", lastName: "Blanc", sex: "M", age: 63, heightCm: 174, level: "essentiel",
    goal: { type: "sante_bien_etre", label: "Rester solide sur ses jambes" },
    template: "tpl-mobilite-sante", format: "presentiel", days: 84, weeks: 8, week: 3, offsets: [-3, 1], bilanAgo: 2,
    billing: { formula: "seance", price: 55 }, kg: 82, slope: 0, strength: 0.45, adherence: 0.95, form: 0, weigh: 0,
    tape: { at: [66, 34], by: "coach", taille: [102, 100.5], cuisse: [52, 52.5] },
    meals: 0, hour: 9, tags: ["domicile"], talk: 0, notes: ["Préfère les séances le matin."],
  },
  {
    id: "lucas", firstName: "Lucas", lastName: "Girard", sex: "M", age: 19, heightCm: 183, level: "complet",
    goal: { type: "prise_de_muscle", label: "Prendre 5 kg de muscle" },
    template: "prg_coach_hautbas", format: "distance", days: 42, weeks: 10, bilanAgo: 5, billing: { formula: "mensuel", price: 120 },
    kg: 68.3, slope: 0.2, strength: 0.75, adherence: 0.88, form: 0.7, weigh: 0.4, meals: 0.5, hour: 17.5, tags: ["étudiant"],
    talk: 0.3,
  },
  {
    id: "emilie", firstName: "Émilie", lastName: "Dubois", sex: "F", age: 36, heightCm: 166, level: "complet",
    goal: { type: "perte_de_poids", label: "Perdre 6 kg en ménageant le genou", targetKg: 66 },
    template: "prg_coach_fullbody", format: "distance", days: 84, weeks: 8, bilanAgo: 2, billing: { formula: "mensuel", price: 150 },
    kg: 72.5, slope: -0.3, strength: 0.5, adherence: 0.86, form: 0.85, weigh: 0.4, meals: 0, hour: 19,
    pain: { zone: "genou", p: 0.25, max: 3 }, zones: [{ zone: "genou", note: "Gêne au genou droit dans les escaliers." }],
    consent: { nutrition: false }, tags: ["genou"], talk: 0.25, nutrition: "aucune", endsIn: 6, bilanWeek: "douleur",
  },
  {
    id: "hugo", firstName: "Hugo", lastName: "Lambert", sex: "M", age: 33, heightCm: 180, level: "expert",
    goal: { type: "performance", label: "Hyrox en avril : tenir le rythme jusqu'au bout" },
    template: "prg_coach_hautbas", format: "distance", days: 84, weeks: 12, week: 6, bilanAgo: 3, billing: { formula: "mensuel", price: 200 },
    kg: 79.4, slope: 0, strength: 1.05, adherence: 0.9, form: 0.9, weigh: 0.5, meals: 0.6, hour: 6.5, tags: ["hyrox"],
    talk: 0.2, nutrition: "macros", bilanWeek: "normal",
  },
  {
    id: "chloe", firstName: "Chloé", lastName: "Bonnet", sex: "F", age: 29, heightCm: 169, level: "complet",
    goal: { type: "course", label: "10 km en moins de 50 minutes" },
    template: "tpl-renfo-coureur", format: "distance", days: 77, weeks: 10, week: 2, bilanAgo: 4, billing: { formula: "mensuel", price: 130 },
    kg: 58.3, slope: 0, strength: 0.55, adherence: 0.8, form: 0.75, weigh: 0.1, meals: 0.2, hour: 19.5,
    cycle: { enabled: true, regular: true, share: "rien" }, tags: ["course"], talk: 0.2,
  },
  {
    id: "mehdi", firstName: "Mehdi", lastName: "Bouaziz", sex: "M", age: 47, heightCm: 177, level: "complet",
    goal: { type: "remise_en_forme", label: "Retrouver la forme pour rejouer au foot" },
    template: "prg_coach_fullbody", format: "hybride", days: 49, weeks: 12, offsets: [-2, 1, 3], coachDays: [-2],
    billing: { formula: "forfait", price: 450, total: 10, used: 3 }, bilanAgo: 6, kg: 91.2, slope: -0.25, strength: 0.75,
    adherence: 0.86, form: 0.7, weigh: 0.3, meals: 0.3, hour: 19, tags: ["hybride"], talk: 0.2,
    notes: ["Une séance par semaine avec moi, les autres en autonomie."],
  },
  {
    id: "anne", firstName: "Anne", lastName: "Rousseau", sex: "F", age: 55, heightCm: 164, level: "essentiel",
    goal: { type: "sante_bien_etre", label: "Garder un dos en forme et mieux dormir" },
    template: "prg_coach_forme", format: "distance", days: 84, weeks: 8, week: 4, bilanAgo: 5, billing: { formula: "mensuel", price: 120 },
    kg: 63.1, slope: -0.05, strength: 0.35, adherence: 0.88, form: 0.5, weigh: 0.1, meals: 0, hour: 9.5,
    habits: ["Étirements le soir"], tags: [], talk: 0.2,
  },
  {
    id: "paul", firstName: "Paul", lastName: "Chevalier", sex: "M", age: 51, heightCm: 179, level: "complet",
    goal: { type: "perte_de_poids", label: "Perdre du ventre et retrouver du souffle", targetKg: 88 },
    template: "tpl-perte-poids-circuit", format: "distance", days: 35, weeks: 8, bilanAgo: 6, billing: { formula: "mensuel", price: 150 },
    kg: 96.2, slope: -0.4, strength: 0.7, adherence: 0.84, form: 0.7, weigh: 0.5, meals: 0.5, hour: 7.5, tags: [],
    talk: 0.25, nutrition: "calories",
  },
]);
