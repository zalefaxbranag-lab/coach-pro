// @ts-check
/**
 * Questionnaire santé avant de commencer (formulation maison, 7 questions : oui, non ou « je ne sais pas »).
 * Ce n'est pas un avis médical : un seul « oui » suffit pour inviter l'élève à en parler
 * à un professionnel de santé et pour prévenir le coach (carte Sécurité). « Je ne sais pas » compte comme un « oui »
 * (prudence) ; il est enregistré comme tel, avec son id dans `health.unsure`.
 * Feu vert : un « oui » à un médecin qui déconseille l'effort, à une douleur dans la poitrine à l'effort ou à un malaise
 * (`CLEARANCE_IDS`) demande le feu vert d'un médecin ; en attendant, les séances restent douces (mode « légère » :
 * marche et mobilité, sans charge). Le feu vert est déclaré par l'élève ou noté par le coach (`health.cleared`).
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
    text: "Vois-tu une autre raison de faire attention avant de commencer ou de reprendre le sport\u00a0?",
    hint: "Opération récente, maladie, essoufflement inhabituel…",
  },
];

/** Ids des questions, dans l'ordre. */
export const HEALTH_IDS = HEALTH_QUESTIONS.map(q => q.id);

/** Texte d'introduction, affiché avant les questions. */
export const HEALTH_INTRO =
  "Sept questions rapides avant de commencer. Si tu hésites, réponds «\u00a0Je ne sais pas\u00a0» : ça compte comme un oui, par prudence. " +
  "Tes réponses aident ton coach à adapter ton programme.";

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

/* ================= « Je ne sais pas », libellés en clair, feu vert ================= */

/** Réponse « Je ne sais pas » du formulaire : enregistrée comme un « oui », par prudence (id gardé dans `unsure`). */
export const UNSURE = "nsp";
/** @typedef {boolean|"nsp"} HealthChoice */
/** @typedef {Record<string, HealthChoice>} HealthForm */

/** Réponse donnée : oui, non ou « je ne sais pas ». @param {unknown} v */
export const isAnswered = v => typeof v === "boolean" || v === UNSURE;

/**
 * Formulaire → réponses enregistrées : « je ne sais pas » devient « oui » et son id va dans `unsure`.
 * @param {HealthForm|null|undefined} form @returns {{ answers: Record<string, boolean>, unsure: string[] }}
 */
export function splitForm(form) {
  /** @type {Record<string, boolean>} */
  const answers = {};
  /** @type {string[]} */
  const unsure = [];
  for (const id of HEALTH_IDS) {
    const v = form ? form[id] : undefined;
    if (v === UNSURE) { answers[id] = true; unsure.push(id); } else if (typeof v === "boolean") answers[id] = v;
  }
  return { answers, unsure };
}

/**
 * Réponses enregistrées → formulaire (pour « Mettre à jour ») : un « oui » dont l'id est dans `unsure` redevient
 * « je ne sais pas ». @param {{ answers?: Record<string, boolean>, unsure?: string[] }|null|undefined} h @returns {HealthForm}
 */
export function formOf(h) {
  /** @type {HealthForm} */
  const form = {};
  const unsure = new Set(h && Array.isArray(h.unsure) ? h.unsure : []);
  const a = h && h.answers && typeof h.answers === "object" ? h.answers : {};
  for (const id of HEALTH_IDS) {
    const v = a[id];
    if (v === true && unsure.has(id)) form[id] = UNSURE;
    else if (typeof v === "boolean") form[id] = v;
  }
  return form;
}

/** Au moins un « oui » ou un « je ne sais pas » dans le formulaire. @param {HealthForm|null|undefined} form */
export const formFlagged = form => !!form && HEALTH_IDS.some(id => form[id] === true || form[id] === UNSURE);

/** Libellé court, en clair, de chaque question (ce qu'un « oui » veut dire) : pour l'élève comme pour le coach. */
export const HEALTH_SHORT = Object.freeze(/** @type {Record<string, string>} */ ({
  avis_medecin: "effort déconseillé par un médecin",
  douleur_poitrine: "douleur ou gêne dans la poitrine à l'effort",
  malaise: "malaise ou perte de connaissance",
  os_articulations: "os ou articulation qui empire en bougeant",
  coeur_tension: "médicaments pour la tension ou le cœur",
  grossesse: "grossesse ou accouchement récent",
  autre: "autre raison de faire attention",
}));

/** Questions dont un « oui » demande le feu vert d'un médecin avant une vraie séance. */
export const CLEARANCE_IDS = Object.freeze(["avis_medecin", "douleur_poitrine", "malaise"]);

/**
 * Questions du feu vert à « oui » (un « je ne sais pas » est enregistré « oui »).
 * @param {{ answers?: Record<string, boolean> }|null|undefined} h @returns {string[]}
 */
export function clearanceIds(h) {
  const a = h && h.answers && typeof h.answers === "object" ? h.answers : null;
  return a ? CLEARANCE_IDS.filter(id => a[id] === true) : [];
}

/**
 * Feu vert d'un médecin attendu : un « oui » à une question du feu vert que le dernier feu vert ne couvre pas (un
 * nouveau « oui » après un feu vert le redemande).
 * @param {{ answers?: Record<string, boolean>, cleared?: { ids?: string[] } }|null|undefined} h
 */
export function needsClearance(h) {
  const ids = clearanceIds(h);
  if (!ids.length) return false;
  const done = h && h.cleared && Array.isArray(h.cleared.ids) ? h.cleared.ids : [];
  return !ids.every(id => done.includes(id));
}

/** Les séances en attendant le feu vert. */
export const CLEARANCE_WAIT = "En attendant le feu vert d'un médecin, tes séances restent douces\u00a0: marche et mobilité, sans charge.";

/**
 * Ce qu'un « oui » demande, question par question, en clair (formulaire ou réponses enregistrées) : la liste des
 * « oui », les « je ne sais pas », et un conseil par sujet. `coach` : prénom du coach, null en solo. Rien sans « oui ».
 * @param {HealthForm|null|undefined} form @param {string|null} coach
 * @returns {{ yes: string[], unsure: string[], lines: string[], clearance: boolean }}
 */
export function healthAdvice(form, coach) {
  const f = form || {};
  const yes = HEALTH_IDS.filter(id => f[id] === true);
  const unsure = HEALTH_IDS.filter(id => f[id] === UNSURE);
  const any = new Set([...yes, ...unsure]);
  /** @type {string[]} */
  const lines = [];
  const clearance = CLEARANCE_IDS.some(id => any.has(id));
  if (clearance) lines.push(`Avant ta première vraie séance, demande le feu vert d'un médecin. ${CLEARANCE_WAIT.replace(/^En attendant le feu vert d'un médecin, t/, "En attendant, t")}`);
  if (any.has("os_articulations")) lines.push("Os ou articulation\u00a0: tes séances évitent de forcer sur tes zones à ménager.");
  if (any.has("coeur_tension")) lines.push("Médicaments pour la tension ou le cœur\u00a0: demande à ton médecin ou à ton pharmacien s'ils changent quelque chose à l'effort.");
  if (any.has("grossesse")) lines.push("Grossesse ou accouchement récent\u00a0: parles-en à ta sage-femme ou à ton médecin avant de commencer.");
  if (any.has("autre")) lines.push("Autre raison\u00a0: parles-en à un professionnel de santé avant de commencer.");
  if (unsure.length) lines.push(`Tu ne sais pas\u00a0? Pas de souci\u00a0: demande à ton médecin ou à ton pharmacien${coach ? `, et dis-le à ${coach}` : ""}.`);
  return { yes: yes.map(id => HEALTH_SHORT[id]), unsure: unsure.map(id => HEALTH_SHORT[id]), lines, clearance };
}
