// @ts-check
/**
 * Questionnaire santé avant de commencer (formulation maison, 7 questions : oui, non ou « je ne sais pas »).
 * Ce n'est pas un avis médical : un seul « oui » suffit pour inviter l'élève à en parler
 * à un professionnel de santé et pour prévenir le coach (carte Sécurité). « Je ne sais pas » compte comme un « oui »
 * (prudence) ; il est enregistré comme tel, avec son id dans `health.unsure`.
 * Feu vert : un « oui » à un médecin qui déconseille l'effort, à une douleur dans la poitrine à l'effort ou à un malaise
 * (`CLEARANCE_IDS`) demande le feu vert d'un médecin ; en attendant, les séances restent douces (mode « légère » :
 * marche et mobilité, sans charge). Le feu vert est déclaré par l'élève ou noté par le coach (`health.cleared`) ; un
 * signe grave signalé plus tard (alerte du journal) le redemande (`clearanceWait`, engine/alerts.js).
 * Grossesse ou « autre raison » (`TALK_IDS`) : en parler à un professionnel de santé ; d'ici là, les mêmes séances douces
 * (ELV-06), jusqu'à « J'en ai parlé » (`health.talked`) ou au feu vert. Ensuite, une grossesse garde des séances adaptées
 * (domain/pregnancy.js) ; une autre raison, dont l'app ne sait rien, rend les séances normales.
 * Os ou articulation : « Où ? » (zones à ménager, « je ne sais pas où », ou rien de choisi, `jointWhere`).
 */
import { isCareZone } from "./zones.js";
import { PREGNANCY_WITHOUT } from "./pregnancy.js";
import { clean } from "../lib/format.js";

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
  "Si tu hésites, ou si tu préfères ne pas répondre, choisis «\u00a0Je ne sais pas\u00a0» : ça compte comme un oui, par prudence. " +
  "Tes réponses sont vues par ton coach, pour adapter ton programme.";

/** Texte affiché si toutes les réponses sont « non ». */
export const HEALTH_OK =
  "Merci. Rien à signaler pour l'instant. Si ta santé change, refais ce questionnaire. Il ne remplace pas un avis médical.";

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

/**
 * Un « oui » qui ne dit pas assez au coach (« os ou articulation » : laquelle ?) : ce que l'app demande dessous, en une ligne
 * facultative, et un exemple (RC1-16). Rien sous la poitrine ni le malaise : c'est un médecin qui doit l'entendre ; ni sous les
 * médicaments : leur nom n'aide pas un coach.
 */
export const HEALTH_ASK = Object.freeze(/** @type {Record<string, { ask: string, eg: string }>} */ ({
  avis_medecin: { ask: "Pour quelle raison\u00a0?", eg: "opération du genou" },
  os_articulations: { ask: "Qu'est-ce que c'est\u00a0?", eg: "vieille entorse" },
  grossesse: { ask: "Où en es-tu\u00a0?", eg: "enceinte de 4 mois" },
  autre: { ask: "Laquelle\u00a0?", eg: "opération du dos en mars" },
}));
/** Longueur d'une précision : une ligne. */
export const WORDS_MAX = 120;
/**
 * Les mots de l'élève sous ses « oui », nettoyés : seulement là où l'app les demande, et tant que la réponse est « oui ».
 * @param {unknown} raw @param {HealthForm|null|undefined} form @returns {Record<string, string>}
 */
export function healthWords(raw, form) {
  const w = raw && typeof raw === "object" ? /** @type {Record<string, unknown>} */ (raw) : {};
  /** @type {Record<string, string>} */
  const out = {};
  for (const id of HEALTH_IDS) {
    const t = HEALTH_ASK[id] && form && form[id] === true && typeof w[id] === "string" ? clean(w[id], WORDS_MAX) : "";
    if (t) out[id] = t;
  }
  return out;
}

/**
 * Réponses à signaler, telles qu'elles ont été données : `yes`, les « oui » ; `unsure`, les « je ne sais pas »
 * (enregistrés « oui » par prudence, jamais dits « oui » à la place de l'élève) ; `word`, celle d'un titre : « oui » s'il
 * y en a un, sinon « je ne sais pas ».
 * @param {{ answers?: Record<string, boolean>, unsure?: string[] }|null|undefined} h
 * @returns {{ yes: string[], unsure: string[], word: "oui"|"je ne sais pas" }}
 */
export function flaggedAnswers(h) {
  const a = h && h.answers && typeof h.answers === "object" ? h.answers : {};
  const nsp = new Set(h && Array.isArray(h.unsure) ? h.unsure : []);
  const ids = HEALTH_IDS.filter(id => a[id] === true);
  const yes = ids.filter(id => !nsp.has(id)), unsure = ids.filter(id => nsp.has(id));
  return { yes, unsure, word: !yes.length && unsure.length ? "je ne sais pas" : "oui" };
}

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
 * Feu vert d'un médecin attendu d'après le questionnaire : un « oui » à une question du feu vert que le dernier feu
 * vert ne couvre pas (un nouveau « oui » après un feu vert le redemande). Les signes graves signalés (alertes du
 * journal) le redemandent aussi : la règle entière est `clearanceWait` (engine/alerts.js), lue partout.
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

/* ================= Grossesse, « autre raison » : en parler d'abord (EN-09, ELV-06) ================= */

/**
 * Questions dont un « oui » (ou un « je ne sais pas ») demande d'en parler à un professionnel de santé. D'ici là, les séances
 * restent douces, comme en attendant le feu vert d'un médecin (`talkWait`, engine/session.js) : l'app ne dit jamais « en
 * douceur » au-dessus d'une séance entière. « J'en ai parlé » (`health.talked`) ou le feu vert d'un médecin (`health.cleared`)
 * les couvrent.
 */
export const TALK_IDS = Object.freeze(["grossesse", "autre"]);

/** Une grossesse dite ailleurs qu'au questionnaire (`health.said`, engine/care.js) ? @param {{ said?: { at?: number } }|null|undefined} h */
const saidPregnant = h => !!(h && h.said && typeof h.said.at === "number");

/** Questions « en parler d'abord » à « oui », ou grossesse dite ailleurs. @param {{ answers?: Record<string, boolean>, said?: { at?: number } }|null|undefined} h @returns {string[]} */
export function talkIds(h) {
  const a = h && h.answers && typeof h.answers === "object" ? h.answers : null;
  return TALK_IDS.filter(id => (!!a && a[id] === true) || (id === "grossesse" && saidPregnant(h)));
}

/**
 * Reste-t-il à en parler à un professionnel de santé ? Un « oui » à `TALK_IDS` que ni « J'en ai parlé » ni le feu vert
 * d'un médecin ne couvrent. @param {{ answers?: Record<string, boolean>, said?: { at?: number }, talked?: { ids?: string[] }, cleared?: { ids?: string[] } }|null|undefined} h
 * @returns {string[]} les questions qui restent (vide : rien à rappeler)
 */
export function talkPending(h) {
  const done = new Set([
    ...(h && h.talked && Array.isArray(h.talked.ids) ? h.talked.ids : []),
    ...(h && h.cleared && Array.isArray(h.cleared.ids) ? h.cleared.ids : []),
  ]);
  return talkIds(h).filter(id => !done.has(id));
}

/** À qui en parler. @param {string[]} ids */
export const talkWho = ids => (ids.includes("autre") ? "à un professionnel de santé" : "à ta sage-femme ou à ton médecin");
/** Les séances en attendant d'en avoir parlé : les mêmes qu'en attendant un feu vert (`CLEARANCE_WAIT`). @param {string[]} ids */
export const talkWait = ids => `En attendant d'en avoir parlé ${talkWho(ids)}, tes séances restent douces\u00a0: marche et mobilité, sans charge.`;

/**
 * La phrase « en parler d'abord » (accueil, Aujourd'hui, avant la séance) : à qui, et ce que sont les séances d'ici là.
 * `ids` : questions à « oui » parmi `TALK_IDS` ; `coach` : prénom (null en solo) ; `first` : aucune séance encore faite.
 * @param {string[]} ids @param {string|null} coach @param {boolean} first
 */
export function talkLine(ids, coach, first) {
  const tell = coach ? `, et dis-le à ${coach}` : "";
  return `${first ? "Avant ta première vraie séance, parles-en" : "Parles-en"} ${talkWho(ids)}${tell}. D'ici là, tes séances restent douces\u00a0: marche et mobilité, sans charge.`;
}

/* ================= Os ou articulation : « Où ? » (NC-02) ================= */

/** La question des os et articulations, sous laquelle l'app demande « Où ? ». */
export const JOINT_ID = "os_articulations";
/** « Je ne sais pas où » dans la liste des zones cochées sous « Où ? » (formulaire seulement, jamais une zone). */
export const WHERE_UNSURE = UNSURE;

/**
 * « Où ? » sous un « oui » (ou un « je ne sais pas ») aux os et articulations, d'après la santé enregistrée :
 * - `zones` : une zone à ménager au moins ; les séances l'épargnent (exercices remplacés) ;
 * - `nsp` : « je ne sais pas où » ; séance prudente, sans exercice exigeant, sans poids ajouté par l'app, tant qu'aucune zone
 *   n'est choisie (engine/session.js) ;
 * - `sans-zone` : rien de choisi ; la séance ne change pas, et l'app le dit franchement ;
 * - null : pas de « oui » à cette question.
 * @param {{ answers?: Record<string, boolean>, zones?: {zone:string}[], whereUnsure?: boolean }|null|undefined} h
 * @returns {'zones'|'nsp'|'sans-zone'|null}
 */
export function jointWhere(h) {
  if (!h || !h.answers || typeof h.answers !== "object" || h.answers[JOINT_ID] !== true) return null;
  if (Array.isArray(h.zones) && h.zones.some(z => z && isCareZone(z.zone))) return "zones";
  return h.whereUnsure === true ? "nsp" : "sans-zone";
}

/** Règle montrée au coach pour un exercice exigeant remplacé (« je ne sais pas où »). */
export const JOINT_RULE = "Os ou articulation sans zone choisie (questionnaire santé) : séance prudente, exercices exigeants remplacés par une variante simple.";

/**
 * Ce que change « je ne sais pas où », dit exactement : une série de moins sauf dans une séance courte (express,
 * version découverte, déjà à 2 séries), jamais de poids ajouté, pas d'exercice exigeant (sauts, tractions…).
 * @param {boolean} [short] séance courte
 */
export const jointWhy = (short = false) =>
  `Os ou articulation, sans savoir où\u00a0: séance prudente${short ? "" : ", une série de moins"}, sans exercice exigeant (sauts, tractions…), et l'app n'ajoute pas de poids, jusqu'à ce que tu choisisses où (Moi › Santé).`;

/**
 * La ligne « os ou articulation » des conseils, selon « Où ? » : zones choisies (« Zones à ménager : genou. »), « je
 * ne sais pas où », ou rien de choisi (la séance ne change pas : le dire). Chaque phrase dit ce que la séance fait
 * vraiment (engine/session.js).
 * @param {'zones'|'nsp'|'sans-zone'} where @param {string|null} coach @param {string[]} [zones] noms des zones choisies
 * @returns {string|null}
 */
export function jointLine(where, coach, zones = []) {
  if (where === "zones") return zones.length ? `Zones à ménager\u00a0: ${zones.join(", ")}. Tes séances évitent de forcer dessus.` : null;
  if (where === "nsp") return "Os ou articulation, sans savoir où\u00a0: tes séances restent prudentes, sans exercice exigeant, et l'app n'ajoute pas de poids, jusqu'à ce que tu choisisses où (Moi › Santé).";
  return `Os ou articulation, sans zone choisie\u00a0: ta séance ne change pas. Choisis où (ou «\u00a0Je ne sais pas où\u00a0»)${coach ? `, ou préviens ${coach} avant ta séance` : " pour qu'elle te ménage"}.`;
}

/**
 * Ce qu'un « oui » demande, question par question, en clair (formulaire ou réponses enregistrées) : la liste des
 * « oui », les « je ne sais pas », et un conseil par sujet. `coach` : prénom du coach, null en solo. Rien sans « oui ».
 * La ligne des os et articulations dit ce que la séance fait vraiment (`where`, « Où ? » : sans zone par défaut ;
 * `zones` : les noms des zones choisies). `done` : ce que « J'en ai parlé », ou le feu vert, couvre déjà (`ids`) ; `lead` : le
 * coach choisit lui-même les exercices (ELV-06).
 * @param {HealthForm|null|undefined} form @param {string|null} coach @param {'zones'|'nsp'|'sans-zone'} [where]
 * @param {string[]} [zones] @param {{ ids: string[], lead?: boolean }|null} [done]
 * @returns {{ yes: string[], unsure: string[], lines: string[], clearance: boolean }}
 */
export function healthAdvice(form, coach, where = "sans-zone", zones = [], done = null) {
  const f = form || {};
  const yes = HEALTH_IDS.filter(id => f[id] === true);
  const unsure = HEALTH_IDS.filter(id => f[id] === UNSURE);
  const any = new Set([...yes, ...unsure]);
  /** @type {string[]} */
  const lines = [];
  const clearance = CLEARANCE_IDS.some(id => any.has(id));
  if (clearance) lines.push(`Avant ta première vraie séance, demande le feu vert d'un médecin. ${CLEARANCE_WAIT.replace(/^En attendant le feu vert d'un médecin, t/, "En attendant, t")}`);
  if (any.has(JOINT_ID)) { const l = jointLine(where, coach, zones); if (l) lines.push(l); }
  if (any.has("coeur_tension")) lines.push("Médicaments pour la tension ou le cœur\u00a0: demande à ton médecin ou à ton pharmacien s'ils changent quelque chose à l'effort.");
  const soft = clearance ? "." : ". D'ici là, tes séances restent douces\u00a0: marche et mobilité.";
  const told = new Set(done ? done.ids : []);
  if (told.has("grossesse") && any.has("grossesse")) lines.push(`Grossesse ou accouchement récent\u00a0: ${done && done.lead && coach ? `${coach} choisit tes exercices, et rien n'ajoute de poids tout seul` : `tes séances s'adaptent\u00a0: ${PREGNANCY_WITHOUT}`}.`);
  else if (any.has("grossesse")) lines.push(`Grossesse ou accouchement récent\u00a0: parles-en à ta sage-femme ou à ton médecin avant les vraies séances${soft} Ensuite, elles s'adaptent\u00a0: ${PREGNANCY_WITHOUT}.`);
  if (told.has("autre") && any.has("autre")) lines.push("Autre raison\u00a0: tu en as parlé à un professionnel de santé.");
  else if (any.has("autre")) lines.push(`Autre raison\u00a0: parles-en à un professionnel de santé avant les vraies séances${any.has("grossesse") ? "." : soft}`);
  if (unsure.length) lines.push(`Tu ne sais pas\u00a0? Pas de souci\u00a0: demande à ton médecin ou à ton pharmacien${coach ? `, et dis-le à ${coach}` : ""}.`);
  return { yes: yes.map(id => HEALTH_SHORT[id]), unsure: unsure.map(id => HEALTH_SHORT[id]), lines, clearance };
}
