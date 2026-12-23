// @ts-check
/**
 * Les questions générales qu'un élève pose à son coach (« Je dois mettre des gants ? », « À 52 ans, c'est trop tard ? ») : la réponse déjà
 * écrite pour l'assistant (`plainAnswer`), quand elle vaut telle quelle dans la bouche d'un coach. Il la relit et l'envoie, ou écrit la sienne.
 * - Seul le message est lu, jamais les données de l'élève : rien de ce qu'il garde pour lui ne peut s'y glisser.
 * - Rien de sûr, un mot étranger au sujet, la moindre question de santé : "", et la réponse ordinaire prend la suite.
 * - Un élève à ménager (engine/care.js) : ni repas, ni poids ; un avis médical attendu : rien sur l'effort non plus.
 * Chargé à la demande par l'espace coach (views/coach/know.js) : ces textes pèsent lourd.
 */
import { plainAnswer } from "./fallback.js";
import { healthRead } from "./health-read.js";
import { heavyRead } from "./heavy-read.js";

/** L'entraînement et ce qui l'entoure. */
const TRAIN = ["jourrepos", "entreseances", "deuxseances", "combienseances", "respirer", "etirements", "parhaltere", "moment", "tropmuscle", "transpirer", "cardio", "age", "risque", "resultats", "pourquoiseries", "echec", "setenir", "tardlesoir",
  "enfant", "pausemenage", "autresport", "bancmax", "equilibre", "propre", "vitesse", "saut2kg", "abdosjours", "salleoumaison", "cardiomuscu", "semainesansrien", "objectifdebut", "sauna", "certificat", "sanshalteres", "portebebe", "uncote",
  "plusfaible", "avantlafin", "lent", "troplourd", "tabac", "trac", "decalagehoraire", "resterpoids", "jamaiscommence", "velosalle", "sommeil"];
/** La salle, la tenue, le quotidien : bon pour tous, même quand l'effort attend. */
const AROUND = ["tenue", "ouplacer", "soutif", "coincee", "goupille", "reglagedur", "cheveux", "vestiaire", "douche", "heurecreuse", "hygiene", "gaz", "alliance", "foulard", "piedsnus", "pausepipi", "discret", "frottement", "trajets", "perruque",
  "odeur", "peurmachine", "rangerpoids", "chiens", "vuedelarue", "peurplace", "famillemoque", "peurtenue"];
/** Ce qui se mange, le poids, les mesures. */
const FOOD = ["poidsmonte", "poidsfixe", "perdre", "ventre", "bruleurs", "creatine", "whey", "alcool", "cafe", "petitdej", "jeun", "ramadan", "avant", "apres", "proteines", "eau", "pas", "vege", "interdit", "faim", "idees", "seprive",
  "apresouavant", "gouter", "mangertard", "oeufs", "amandes", "surgeles", "huile", "resto", "restesenfants", "repassaute", "soupe", "portion", "peseraliments", "platpays", "fromageblanc", "soda", "sucreboisson", "riz", "collagene", "courses",
  "jeuneinter", "vitamines", "avance", "rapide", "digestion", "imc", "matinsoir", "balancemax", "balancegraisse", "vieillebalance", "metrecourt", "ouprendre", "mesurer", "musclegras", "peau", "poidsbaisse", "yoyo", "mangerpareil",
  "budgethonte", "peurgrossir", "echeance"];
/** Où ça se trouve dans l'app de l'élève : le même chemin avec ou sans coach. */
const APP = ["progres", "ouseances", "noterpoids", "noterforme", "texte", "montre", "rappel", "valider", "quitter", "deplacer", "installer", "ordre", "duree", "notercharge", "introuvable"];
/** Les sujets, pour les essais. */
export const COACH_KNOWS = Object.freeze({ train: TRAIN, around: AROUND, food: FOOD, app: APP });
const HARD = new Set(TRAIN), EAT = new Set(FOOD), ALL = new Set([...TRAIN, ...AROUND, ...FOOD, ...APP]);

/** Il demande quelque chose : « j'ai mangé une banane avant ma séance » se raconte, et n'attend pas une leçon. */
const ASKS = /\?|^\W*(?:(?:salut|bonjour|coucou|hello|hey|dis|et|euh|coach|stp|petite question)[ ,:!]+)*(?:est-ce|c'est (?:quoi|bien|grave|normal|mieux|obligatoire|utile|dangereux|bon)|combien|comment|quand|pourquoi|quel(?:le)?s?|faut|il faut|je peux|j'peux|je dois|puis-je|on peut|tu (?:me )?conseilles|ça sert|y a|ou est|où)(?![a-zà-ÿ])|\b(?:je me demande|je sais pas si|j'aimerais savoir|je voudrais savoir)\b/i;

/**
 * La réponse à une question générale, ou "".
 * @param {string} text un message, ou une phrase
 * @param {{ food?: boolean, calm?: boolean, met?: boolean }} [limits] `food` : ni repas, ni poids ; `calm` : rien sur l'effort non plus ;
 * `met` : ses séances se font avec son coach (rien à déplacer dans l'app) @returns {string}
 */
export function coachKnows(text, limits = {}) {
  const q = String(text || "").slice(0, 600);
  if (!ASKS.test(q) || healthRead(q) || heavyRead(q)) return "";
  const said = plainAnswer(q);
  if (!said) return "";
  const topics = said.topics || [];
  if (!said.src && (!topics.length || !topics.every(t => ALL.has(t)))) return "";
  if (topics.some(t => (limits.food && EAT.has(t)) || (limits.calm && (HARD.has(t) || EAT.has(t))) || (limits.met && t === "deplacer"))) return "";
  return said.reply.replace(/\s*\n+\s*/g, " ").trim();
}
