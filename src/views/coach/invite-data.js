// @ts-check
/* Inviter un élève : valeurs par défaut intelligentes (prix habituels du coach, programme suggéré), message
   d'invitation et création en un seul changement du monde ; sa première séance (version découverte, chiffres du
   moteur) ; « {Prénom} a commencé : démarrer le suivi ». Fonctions pures (l'heure arrive en argument). */
import * as E from "../../engine/index.js";
import { clean, parseNum, plural } from "../../lib/format.js";
import { cleanPhone } from "../../lib/phone.js";
import { dayKey, tsAt } from "../../lib/dates.js";
import { GOALS } from "../../domain/program.js";
import { APP_NAME } from "../../config.js";
import { defaultWelcome, cleanWelcome, withWelcome, postWelcome } from "../shared/invite-link.js";
import { adaptToEquipment, equipmentOf, withEquipment, homeName, NEAR_GOALS } from "../student/onboarding-solo.js";
import { consentPreset, TOGGLE_SCOPES } from "../student/privacy-scopes.js";
import { deNom } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */
/** @typedef {'mensuel'|'forfait'|'seance'} Formula */
/** @typedef {'distance'|'presentiel'|'hybride'} Format */
/** @typedef {import("../shared/invite-link.js").NutritionMode} NutritionMode */
/** @typedef {import("../student/onboarding-solo.js").EquipPreset} EquipPreset */
/** @typedef {import("../../lib/types.js").Program} Program */
/**
 * `welcome` : null tant que le coach n'a pas retouché le mot de bienvenue (il suit alors le prénom et le programme).
 * `place` : où l'élève s'entraîne (le programme de départ est adapté au matériel de la maison). `phone` : son numéro, tel
 * que tapé (« » : pas noté) ; il va sur la fiche, jamais dans le lien.
 * @typedef {{ firstName: string, lastName: string, phone: string, goal: GoalType, level: Level, format: Format, formula: Formula,
 *   price: number, sessions: number, templateId: string, nutrition: NutritionMode, welcome: string|null, place: EquipPreset }} InviteForm
 */

/**
 * Ce que l'élève voit selon son niveau, exactement (une phrase chacun ; les repas dépendent du « Suivi des repas »,
 * pas du niveau). Essentiel : séance guidée et ressenti en mots (ni raison des charges, ni temps de repos), forme du
 * jour, onglet Progrès, fil. Complet : en plus, la raison de chaque charge, « la dernière fois », les temps de repos,
 * l'effort noté sur 10, la pesée et la courbe de poids. Expert : en plus, le RIR de chaque série et le tonnage.
 */
export const LEVEL_INFO = /** @type {{ value: Level, label: string, sub: string }[]} */ ([
  { value: "essentiel", label: "Essentiel", sub: "Le plus simple, peu de chiffres : séance guidée, ressenti en mots, forme du jour, progrès et votre fil." },
  { value: "complet", label: "Complet", sub: "En plus : la raison de chaque charge, la dernière fois, les repos, l'effort sur 10 et le poids." },
  { value: "expert", label: "Expert", sub: "En plus : répétitions en réserve (RIR) à chaque série et tonnage de chaque séance." },
]);

/** Où l'élève s'entraîne : le programme de départ est adapté au matériel (« Salle » : tel quel). */
export const PLACE_INFO = /** @type {{ value: EquipPreset, label: string, icon: string }[]} */ ([
  { value: "salle", label: "En salle", icon: "dumbbell" },
  { value: "halteres", label: "À la maison, avec haltères", icon: "house" },
  { value: "corps", label: "Sans matériel", icon: "person-standing" },
]);
const DEFAULT_PRICE = { mensuel: 100, forfait: 450, seance: 50 };
const DEFAULT_SESSIONS = 10;

/** Médiane (arrondie à 5 €) des prix que le coach pratique déjà pour une formule, sinon un prix courant. @param {World} w @param {Formula} formula */
export function usualPrice(w, formula) {
  const list = (Array.isArray(w.clients) ? w.clients : [])
    .map(c => c && c.billing)
    .filter(b => b && b.formula === formula && typeof b.price === "number" && Number.isFinite(b.price) && b.price > 0)
    .map(b => /** @type {number} */ (b.price))
    .sort((a, b) => a - b);
  if (!list.length) return DEFAULT_PRICE[formula];
  const m = list.length % 2 ? list[(list.length - 1) / 2] : (list[list.length / 2 - 1] + list[list.length / 2]) / 2;
  return Math.max(5, Math.round(m / 5) * 5);
}
/** Nombre de séances habituel des forfaits du coach. @param {World} w */
export function usualSessions(w) {
  const list = (Array.isArray(w.clients) ? w.clients : []).map(c => c && c.billing).filter(b => b && b.formula === "forfait" && Number.isInteger(b.sessionsTotal) && /** @type {number} */ (b.sessionsTotal) > 0);
  if (!list.length) return DEFAULT_SESSIONS;
  const counts = new Map();
  for (const b of list) counts.set(b.sessionsTotal, (counts.get(b.sessionsTotal) || 0) + 1);
  return /** @type {number} */ ([...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]);
}

const RANK = { essentiel: 0, complet: 1, expert: 2 };
/**
 * Écart de niveau d'un programme pour un élève, en coût : même niveau (ou « tous ») 0 ; un cran plus doux 1 ; un cran
 * plus exigeant 2 ; deux crans plus doux 3 ; deux crans plus exigeant 4.
 * @param {Program} t @param {Level} level
 */
function levelCost(t, level) {
  if (/** @type {string} */ (t.level) === "tous") return 0;
  const d = (RANK[/** @type {Level} */ (t.level)] ?? 1) - (RANK[level] ?? 1);
  return d === 0 ? 0 : d < 0 ? -2 * d - 1 : 2 * d;
}

/**
 * Programme de départ suggéré : l'objectif d'abord (« Santé et bien-être » n'a jamais un programme de prise de
 * muscle), puis le niveau le plus proche, le plus doux à écart égal ; à égalité, un programme du coach passe avant la
 * bibliothèque. Sans programme pour cet objectif : le plus proche d'un objectif voisin ; sinon aucun (« »).
 * @param {World} w @param {Level} level @param {GoalType} goal @returns {string} id du modèle, ou ""
 */
export function suggestTemplate(w, level, goal) {
  const all = E.templatesOf(w);
  /** @param {Program[]} list */
  const best = list => list
    .map((t, i) => ({ t, i, cost: levelCost(t, level), own: t.id.startsWith("tpl-") ? 1 : 0 }))
    .sort((a, b) => a.cost - b.cost || a.own - b.own || a.i - b.i)[0]?.t;
  const t = best(all.filter(x => x.goal === goal)) || best(all.filter(x => (NEAR_GOALS[goal] || []).includes(x.goal)));
  return t ? t.id : "";
}

/** @param {GoalType} goal */
export const goalLabel = goal => (GOALS.find(g => g.id === goal) || GOALS[0]).label;

/** @type {Record<string, string>} */
const LEVEL_WORD = { essentiel: "Essentiel", complet: "Complet", expert: "Expert", tous: "tous niveaux" };
/**
 * Pourquoi ce programme, dit au coach sous « Programme de départ » : « Suggéré pour Santé et bien-être · niveau
 * Essentiel » quand il est fait pour cet objectif ; sinon « Proche de cet objectif (Force) · niveau Expert ».
 * @param {Program|null|undefined} t @param {GoalType} goal
 */
export function suggestionHint(t, goal) {
  if (!t) return "";
  const level = `niveau ${LEVEL_WORD[/** @type {string} */ (t.level)] || "Complet"}`;
  return t.goal === goal ? `Suggéré pour ${goalLabel(goal)} · ${level}` : `Proche de cet objectif (${goalLabel(t.goal)}) · ${level}`;
}

/**
 * Ce que change le lieu d'entraînement pour ce programme, dit au coach : « Adapté sans matériel : 10 exercices
 * remplacés. » ; « » en salle (ou sans programme).
 * @param {Program|null|undefined} t @param {EquipPreset} place
 */
export function placeNote(t, place) {
  if (!t || place === "salle") return "";
  const a = adaptToEquipment(t, equipmentOf(place));
  const where = place === "corps" ? "sans matériel" : "à la maison, avec des haltères";
  const swaps = a.swaps.length;
  const done = swaps ? `Adapté ${where} : ${swaps} ${swaps > 1 ? "exercices remplacés" : "exercice remplacé"}` : `Rien à changer ${where}`;
  return a.need ? `${done} ; ${a.need} ${a.need > 1 ? "exercices demandent" : "exercice demande"} encore du matériel.` : `${done}.`;
}

/** Nom du programme de départ tel que l'élève le verra (« … – maison » s'il est adapté au matériel). @param {Program|null|undefined} t @param {EquipPreset} place */
export function startName(t, place) {
  if (!t) return "";
  return place !== "salle" && adaptToEquipment(t, equipmentOf(place)).swaps.length ? homeName(t.name) : t.name;
}

/** Suivi des repas par défaut d'un niveau, celui que le moteur applique (Essentiel : aucun ; sinon habitudes). @param {Level} level @returns {NutritionMode} */
export const defaultNutrition = level => E.nutritionModeOf(/** @type {any} */ ({ level }));

/** Formulaire de départ : niveau Essentiel (le coach monte d'un cran en un geste), repas selon le niveau, salle. @param {World} w @returns {InviteForm} */
export function initialForm(w) {
  return {
    firstName: "", lastName: "", phone: "", goal: "remise_en_forme", level: "essentiel", format: "distance",
    formula: "mensuel", price: usualPrice(w, "mensuel"), sessions: usualSessions(w), templateId: suggestTemplate(w, "essentiel", "remise_en_forme"),
    nutrition: defaultNutrition("essentiel"), welcome: null, place: "salle",
  };
}

/** Montant saisi (« 59,90 », « 60 € ») en euros, de 0 à 100 000, au centime ; sinon null. @param {string} s */
export const parsePrice = s => {
  const n = parseNum(String(s).replace(/[\s€]/g, ""));
  return Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : null;
};
/** Montant dans un champ (« 59,9 »), vide s'il n'y en a pas. @param {number} n */
export const priceText = n => (Number.isFinite(n) && n > 0 ? String(Math.round(n * 100) / 100).replace(".", ",") : "");

/** Suivi des repas proposé à l'invitation (une phrase chacun) ; par défaut, celui du niveau (`defaultNutrition`). */
export const NUTRITION_INFO = /** @type {{ value: NutritionMode, label: string, sub: string }[]} */ ([
  { value: "aucune", label: "Aucun", sub: "Pas de suivi des repas." },
  { value: "habitudes", label: "Habitudes", sub: "Repas notés et habitudes, sans aucun chiffre." },
  { value: "calories", label: "Calories", sub: "Total du jour et moyenne de la semaine, face à la cible." },
  { value: "macros", label: "Macros", sub: "Calories et protéines restantes dans la journée." },
]);

/**
 * Mot de bienvenue du formulaire : celui par défaut tant que le coach n'y a pas touché (sans programme de départ, il
 * dit que le programme arrive). @param {InviteForm} f
 */
export const welcomeText = f => (f.welcome === null ? defaultWelcome(clean(f.firstName, 40), !!f.templateId) : cleanWelcome(f.welcome));

/** Identifiant lisible et unique. @param {string} first @param {number} now */
export function newClientId(first, now) {
  const s = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "eleve";
  return `cli_${s}_${now.toString(36)}`;
}

/**
 * Crée l'élève invité et sa formule en un seul changement (rejouable : tout vient des arguments).
 * Échéance posée à aujourd'hui (mensuel, forfait), mais rien n'est dû avant l'arrivée : le moteur la reporte au jour
 * où l'élève commence (`syncBilling`, K11). À la séance, chaque séance faite est due.
 * @param {World} w @param {InviteForm} f @param {string} id @param {number} now @returns {World}
 */
export function createInvite(w, f, id, now) {
  const first = clean(f.firstName, 40);
  const added = E.addClient(w, {
    id, firstName: first, lastName: clean(f.lastName, 60), level: f.level, goal: { type: f.goal, label: goalLabel(f.goal) },
    format: f.format, templateId: f.templateId || undefined, nutrition: f.nutrition, phone: cleanPhone(f.phone) || undefined,
  }, now);
  if (added === w) return w;
  const c = added.clients.find(x => x.id === id) || added.clients[added.clients.length - 1];
  // Maison : programme de départ adapté au matériel, matériel rangé dans son profil (comme sur le téléphone de l'élève).
  const placed = f.place && f.place !== "salle" ? withEquipment(added, c.id, equipmentOf(f.place)) : added;
  const n = withWelcome(placed, c.id, welcomeText(f));
  const today = dayKey(now, c.timezone || E.coachTzOf(n));
  const price = Number.isFinite(f.price) ? Math.min(100000, Math.max(0, Math.round(f.price * 100) / 100)) : 0;
  /** @type {any} */
  const billing = { clientId: c.id, formula: f.formula, price, start: today, nextDue: f.formula === "seance" ? null : today };
  if (f.formula === "forfait") { billing.sessionsTotal = Math.min(500, Math.max(1, Math.round(f.sessions || DEFAULT_SESSIONS))); billing.sessionsUsed = 0; }
  return E.setBilling(n, billing, now);
}

/**
 * Message d'invitation prérempli (modifiable). Une seule promesse de durée, la même que l'accueil de l'élève
 * (« 2 minutes, pas plus »), et le geste pour retrouver l'app ensuite.
 * @param {string} first prénom, ou « » @param {string} link @param {boolean} [hasProgram] programme de départ choisi
 */
export const inviteMessage = (first, link, hasProgram = true) =>
  `Salut${first ? ` ${first}` : ""} ! ${hasProgram ? `Je t'ai préparé ton programme sur ${APP_NAME}.` : `Je t'invite sur ${APP_NAME} : je prépare ton programme.`} `
  + `Ouvre ce lien, ça prend 2 minutes, pas plus : ${link}\nEnsuite, ajoute l'app à ton écran d'accueil pour la retrouver en un geste.`;

/** Le message envoyé contient toujours le lien, même si le coach l'a effacé en le retouchant. @param {string} text @param {string} link */
export const withLink = (text, link) => {
  const t = text.trim();
  return !t ? link : t.includes(link) ? t : `${t}\n${link}`;
};

/** Code d'invitation lisible (6 caractères sans ambiguïté). @param {unknown} code */
export const isCode = code => typeof code === "string" && /^[A-Z2-9]{6}$/.test(code);

/** Prénom pris pour l'arrivée simulée d'un invité sans prénom (démo). */
export const DEMO_ARRIVAL_NAME = "Lucas";

/**
 * Prénom connu de l'élève : « » tant que le moteur affiche un nom provisoire (« Nouvel élève », contrat K11).
 * @param {Client} c
 */
export const knownFirst = c => (c.provisionalName ? "" : clean(c.firstName, 40));

/** Suivi des repas de l'élève, tel que le moteur l'applique (contrat K6). @param {Client} c @returns {NutritionMode} */
export const nutritionOf = c => E.nutritionModeOf(c);

/**
 * Arrivée simulée de l'élève (démo, contrat K11), dans l'ordre du vrai parcours : le mot de bienvenue du coach est
 * posté d'abord (premier message du fil, une seule fois, `postWelcome`), les réglages de partage sont ceux proposés à
 * l'accueil (forme oui ; poids, repas, photos et cycle non), puis l'invitation est acceptée avec le prénom qu'il donne
 * (« Lucas a rejoint… » vient après). L'élève affiché dans l'espace élève de la démo ne change pas.
 * @param {World} w @param {string} clientId @param {string} firstName @param {number} now @returns {World}
 */
export function simulateArrival(w, clientId, firstName, now) {
  const c = w.clients.find(x => x && x.id === clientId);
  if (!c || !c.invite || c.invite.joinedAt) return w;
  let hello = postWelcome(w, clientId, now);
  // Comme à une vraie arrivée (accueil de l'élève) : les réglages de partage proposés par défaut, rien de plus.
  const preset = consentPreset(c.level);
  for (const s of TOGGLE_SCOPES) hello = E.setConsent(hello, { clientId, scope: s, value: !!preset[s] }, now);
  hello = E.setConsent(hello, { clientId, scope: "cycle", value: "rien" }, now);
  const joined = E.acceptInvite(hello, { code: c.invite.code, firstName: clean(firstName, 40) || undefined }, now);
  const after = joined.clients.find(x => x.id === clientId);
  if (joined === hello || !after || !after.invite || !after.invite.joinedAt) return w;
  return joined.me && w.me && joined.me.clientId === w.me.clientId ? joined : { ...joined, me: w.me };
}

/**
 * Première séance de l'élève, si c'est une version découverte (élève Essentiel, CB-13) : ses chiffres, ceux que
 * l'élève verra (durée, exercices principaux, séries), calculés par le moteur (`todayFor`) comme sur son téléphone.
 * Invitation pas encore ouverte : calculée comme si l'élève arrivait maintenant. Pas de version découverte (présentiel, niveau
 * Complet ou Expert, séance déjà faite, pas de programme) : null.
 * @param {World} w @param {string} clientId @param {number} now
 * @returns {{ minutes: number, exercises: number, sets: number, date: string }|null}
 */
export function discoveryOf(w, clientId, now) {
  const c = Array.isArray(w.clients) ? w.clients.find(x => x && x.id === clientId) : null;
  if (!c) return null;
  try {
    const n = c.invite && !Number.isFinite(c.invite.joinedAt) ? E.acceptInvite(w, { code: c.invite.code }, now) : w;
    const ag = E.agendaFor(n, clientId, now);
    const today = E.todayOf(c, now);
    // Aujourd'hui (son jour d'arrivée), sinon le premier jour où l'agenda place la version découverte.
    const date = !ag ? "" : ag.today && ag.today.discovery ? today : (ag.days.find(d => d.date >= today && d.kind === "seance" && d.discovery) || { date: "" }).date;
    if (!date) return null;
    const plan = E.todayFor(n, clientId, date === today ? now : tsAt(date, 12, 0, E.tzOf(c)));
    if (!plan || !plan.discovery || !plan.sessionId || !Number.isFinite(plan.minutes)) return null;
    const main = plan.items.filter(it => it.blockType !== "mobilite");
    if (!main.length) return null;
    return { minutes: /** @type {number} */ (plan.minutes), exercises: main.length, sets: Math.max(...main.map(it => it.sets.length)), date };
  } catch { return null; }
}

/**
 * La même chose pour le formulaire d'invitation, avant que l'élève existe : calculée sur l'invitation telle qu'elle
 * serait créée. @param {World} w @param {InviteForm} f @param {number} now
 */
export function discoveryForForm(w, f, now) {
  const id = "cli_apercu_decouverte";
  const n = createInvite(w, f, id, now);
  return n === w ? null : discoveryOf(n, id, now);
}

/**
 * Phrase pour le coach, avec les chiffres que l'élève verra : « La première séance de Nadia sera une version
 * découverte : 20 min, l'échauffement puis 3 exercices de deux séries. La séance entière viendra la fois suivante. »
 * @param {{ minutes: number, exercises: number, sets: number }} d @param {string} who prénom, ou « ton élève »
 */
export function discoveryText(d, who) {
  const sets = d.sets === 2 ? "deux séries" : plural(d.sets, "série");
  return `La première séance ${deNom(who)} sera une version découverte : ${d.minutes} min, l'échauffement puis ${plural(d.exercises, "exercice")} de ${sets}. La séance entière viendra la fois suivante.`;
}

/** Son app est sur un autre téléphone (`studentAway`, engine/reach.js). @param {World} w @param {string} id @returns {World} */
const markAway = (w, id) => ({ ...w, clients: w.clients.map(c => (c && c.id === id && c.invite ? { ...c, invite: { ...c.invite, away: true } } : c)) });

/**
 * « {Prénom} a commencé : démarrer le suivi » (invité qui a ouvert son lien sur son téléphone : sans serveur, rien ne
 * remonte en V1). Comme une arrivée : le mot de bienvenue ouvre le fil (une seule fois), l'invitation est acceptée ce
 * jour-là, le programme démarre et la première échéance tombe aujourd'hui (son paiement « en attente » aussitôt).
 * Ses réglages de partage restent ceux de l'invitation. L'élève affiché dans l'espace élève de la démo ne change pas.
 * Déjà arrivé, ou invitation inconnue : le monde tel quel.
 * @param {World} w @param {string} clientId @param {number} now @returns {World}
 */
export function startFollow(w, clientId, now) {
  const c = Array.isArray(w.clients) ? w.clients.find(x => x && x.id === clientId) : null;
  if (!c || !c.invite || Number.isFinite(c.invite.joinedAt) || c.status === "termine") return w;
  const hello = postWelcome(w, clientId, now);
  const joined = E.acceptInvite(hello, { code: c.invite.code }, now);
  const after = joined.clients.find(x => x.id === clientId);
  if (joined === hello || !after || !after.invite || !Number.isFinite(after.invite.joinedAt)) return w;
  const synced = markAway(E.syncBilling(joined, clientId, now), clientId);
  return synced.me && w.me && synced.me.clientId === w.me.clientId ? synced : { ...synced, me: w.me };
}
