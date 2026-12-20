// @ts-check
/**
 * Questionnaire santé avant de commencer (formulation maison, 7 questions oui/non).
 * Ce n'est pas un avis médical : un seul « oui » suffit pour inviter l'élève à en parler
 * à un professionnel de santé et pour prévenir le coach (carte Sécurité).
 */

/** @typedef {{ id:string, text:string, hint?:string }} HealthQuestion */

/** @type {HealthQuestion[]} */
export const HEALTH_QUESTIONS = [
  {
    id: "avis_medecin",
    text: "Un médecin t'a-t-il déjà déconseillé l'effort physique\u00a0?",
  },
  {
    id: "douleur_poitrine",
    text: "As-tu déjà eu une douleur ou une gêne dans la poitrine pendant un effort\u00a0?",
    hint: "Serrement, pression ou brûlure, même brève.",
  },
  {
    id: "malaise",
    text: "As-tu déjà fait un malaise ou perdu connaissance, à l'effort ou au repos\u00a0?",
    hint: "Vertige fort, sensation d'évanouissement, chute sans raison.",
  },
  {
    id: "os_articulations",
    text: "As-tu un problème d'os ou d'articulation qui empire quand tu bouges\u00a0?",
    hint: "Dos, genou, hanche, épaule… même ancien.",
  },
  {
    id: "coeur_tension",
    text: "Prends-tu des médicaments pour la tension ou pour le cœur\u00a0?",
  },
  {
    id: "grossesse",
    text: "Es-tu enceinte, ou as-tu accouché il y a moins de 6 mois\u00a0?",
  },
  {
    id: "autre",
    text: "Vois-tu une autre raison de faire attention avant de reprendre le sport\u00a0?",
    hint: "Opération récente, maladie, essoufflement inhabituel…",
  },
];

/** Ids des questions, dans l'ordre. */
export const HEALTH_IDS = HEALTH_QUESTIONS.map(q => q.id);

/** Texte d'introduction, affiché avant les questions. */
export const HEALTH_INTRO =
  "Sept questions rapides avant de commencer. Réponds par oui ou par non. Tes réponses aident ton coach à adapter ton programme.";

/** Texte affiché si au moins une réponse est « oui ». */
export const HEALTH_NOTICE =
  "Tu as répondu « oui » à au moins une question. Avant de reprendre, parles-en à un professionnel de santé. " +
  "Ton coach adaptera ton programme. Ce questionnaire n'est pas un avis médical.";

/** Texte affiché si toutes les réponses sont « non ». */
export const HEALTH_OK =
  "Merci. Rien à signaler pour l'instant. Si ta santé change, refais ce questionnaire. Ce questionnaire n'est pas un avis médical.";

/**
 * Vrai si au moins une réponse est « oui ». Robuste : entrée absente ou abîmée → faux ;
 * une clé inconnue à « oui » compte aussi (prudence).
 * @param {Record<string, boolean>|boolean[]|null|undefined} answers
 * @returns {boolean}
 */
export function isFlagged(answers) {
  if (!answers || typeof answers !== "object") return false;
  const vals = Array.isArray(answers) ? answers : Object.values(answers);
  return vals.some(v => v === true);
}

/**
 * Questions restées sans réponse (ni oui ni non).
 * @param {Record<string, boolean>|null|undefined} answers
 * @returns {string[]}
 */
export function missingAnswers(answers) {
  const a = answers && typeof answers === "object" ? answers : {};
  return HEALTH_IDS.filter(id => typeof a[id] !== "boolean");
}
