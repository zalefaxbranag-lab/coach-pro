// @ts-check
/* Inviter un élève : valeurs par défaut intelligentes (prix habituels du coach, programme suggéré), message
   d'invitation et création en un seul changement du monde ; sa première séance (version découverte, chiffres du
   moteur) ; « {Prénom} a commencé : démarrer le suivi ». Fonctions pures (l'heure arrive en argument). */
import * as E from "../../engine/index.js";
import { clean, eur, parseNum, plural } from "../../lib/format.js";
import { polite } from "../../lib/greet.js";
import { cleanPhone, ownPhone, worldPhone } from "../../lib/phone.js";
import { dayKey, tsAt } from "../../lib/dates.js";
import { isLinked } from "../../lib/link.js";
import { clientLink } from "../../sync/state.js";
import { GOALS } from "../../domain/program.js";
import { APP_NAME } from "../../config.js";
import { defaultWelcome, cleanWelcome, withWelcome, postWelcome, inviteLink, storedWelcome, NO_TEMPLATE } from "../shared/invite-link.js";
import { homeOf } from "../shared/outside-links.js";
import { adaptToEquipment, equipmentOf, withEquipment, homeName, presetOf, NEAR_GOALS } from "../student/onboarding-solo.js";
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
 *   price: number, sessions: number, templateId: string, nutrition: NutritionMode, welcome: string|null, place: EquipPreset, habits?: string[], note?: string }} InviteForm
 * `habits` : ce que l'élève cochera chaque jour. `note` : à ranger dans les notes privées du coach (ce que la liste collée disait d'autre).
 */

/**
 * Ce que l'élève voit selon son niveau, exactement (une phrase chacun ; les repas dépendent du « Suivi des repas »,
 * pas du niveau). Essentiel : séance guidée et ressenti en mots (ni raison des charges, ni temps de repos), forme du
 * jour, onglet Progrès, fil. Complet : en plus, la raison de chaque charge, « la dernière fois », les temps de repos,
 * l'effort noté sur 10, la pesée et la courbe de poids. Expert : en plus, le RIR de chaque série et le tonnage.
 */
export const LEVEL_INFO = /** @type {{ value: Level, label: string, sub: string }[]} */ ([
  { value: "essentiel", label: "Essentiel", sub: "Le plus simple, peu de chiffres : séance guidée, ressenti en mots, forme du jour, progrès et vos messages." },
  { value: "complet", label: "Complet", sub: "En plus : la raison de chaque charge, les dernières séries, les repos, l'effort sur 10 et le poids." },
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

/** Médiane (arrondie à 5 €) des prix que le coach pratique déjà pour une formule, sinon un prix courant ; 0 dans l'espace d'un vrai coach : on n'invente pas son tarif. @param {World} w @param {Formula} formula */
export function usualPrice(w, formula) {
  const list = (Array.isArray(w.clients) ? w.clients : [])
    .map(c => c && c.billing)
    .filter(b => b && b.formula === formula && typeof b.price === "number" && Number.isFinite(b.price) && b.price > 0)
    .map(b => /** @type {number} */ (b.price))
    .sort((a, b) => a - b);
  if (!list.length) return isLinked(w.ns) ? 0 : DEFAULT_PRICE[formula];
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
 * Essentiel » quand il est fait pour cet objectif ; sinon « Le plus proche : Force · niveau Expert ».
 * @param {Program|null|undefined} t @param {GoalType} goal
 */
export function suggestionHint(t, goal) {
  if (!t) return "";
  const level = `niveau ${LEVEL_WORD[/** @type {string} */ (t.level)] || "Complet"}`;
  return t.goal === goal ? `Suggéré pour ${goalLabel(goal)} · ${level}` : `Le plus proche : ${goalLabel(t.goal)} · ${level}`;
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

/**
 * Ajouter à nouveau quelqu'un qui a effacé son compte : son nom, son numéro, sa formule et son prix ; le reste repart de zéro.
 * @param {World} w @param {string|undefined} id sa fiche d'avant @returns {InviteForm}
 */
export function formAgain(w, id) {
  const f = initialForm(w), c = (id && w.clients.find(x => x && x.id === id)) || null, b = c && c.billing;
  if (!c) return f;
  return { ...f, firstName: knownFirst(c), lastName: clean(c.lastName, 60), phone: c.phone || "", ...(c.format ? { format: c.format } : {}),
    ...(b ? { formula: b.formula, price: b.price > 0 ? b.price : usualPrice(w, b.formula), ...(b.formula === "forfait" && b.sessionsTotal ? { sessions: b.sessionsTotal } : {}) } : {}) };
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
  { value: "habitudes", label: "En mots", sub: "Repas notés en mots, sans aucun chiffre." },
  { value: "calories", label: "Calories", sub: "Total du jour et moyenne de la semaine, face à la cible." },
  { value: "macros", label: "Macros", sub: "Calories et protéines restantes dans la journée." },
]);

/** Ce qui se remplit tout seul dans un message écrit pour tout le monde. */
export const NAME_SLOT = "[prénom]", LINK_SLOT = "[lien]";
/** « [prénom] » devient le prénom ; sans prénom, il s'en va avec son espace. @param {string} text @param {string} first */
export const fillName = (text, first) => text.replace(/( ?)\[pr[ée]nom\]/gi, (_, gap) => (first ? `${gap}${first}` : ""));
/** L'inverse : le prénom de cette personne redevient « [prénom] », pour garder le message. @param {string} text @param {string} first */
export const slotName = (text, first) => (first ? text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu"), NAME_SLOT) : text);
/**
 * Le premier message proposé : celui que le coach a gardé pour tous (`coach.hello`, « » : aucun), sinon celui de l'app (sans
 * programme de départ, il dit que le programme arrive). @param {import("../../lib/types.js").Coach|null|undefined} coach @param {string} first @param {boolean} hasProgram
 */
export const usualWelcome = (coach, first, hasProgram) => (coach && typeof coach.hello === "string" ? cleanWelcome(fillName(coach.hello, first)) : defaultWelcome(first, hasProgram));
/** Le premier message de cette personne : le sien s'il a été écrit pour elle, sinon celui qui est proposé. @param {InviteForm} f @param {import("../../lib/types.js").Coach|null} [coach] */
export const welcomeText = (f, coach = null) => { const first = clean(f.firstName, 40); return f.welcome === null ? usualWelcome(coach, first, !!f.templateId) : cleanWelcome(fillName(f.welcome, first)); };

/** Identifiant lisible et unique. @param {string} first @param {number} now */
export function newClientId(first, now) {
  const s = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "eleve";
  return `cli_${s}_${now.toString(36)}`;
}

/** Change l'invitation d'un élève, et rien d'autre. @param {World} w @param {string} id @param {Partial<NonNullable<Client["invite"]>>} patch @returns {World} */
const setInvite = (w, id, patch) => ({ ...w, clients: w.clients.map(c => (c && c.id === id && c.invite ? { ...c, invite: { ...c.invite, ...patch } } : c)) });

/**
 * Crée l'élève invité et sa formule en un seul changement (rejouable : tout vient des arguments).
 * Créée n'est pas envoyée : l'app ne dit « envoyée » qu'une fois le lien donné (`invite.toSend`, retiré par `markSent`).
 * Échéance posée à aujourd'hui (mensuel, forfait), mais rien n'est dû avant l'arrivée : le moteur la reporte au jour
 * où l'élève commence (`syncBilling`, K11). À la séance, chaque séance faite est due.
 * @param {World} w @param {InviteForm} f @param {string} id @param {number} now @returns {World}
 */
export function createInvite(w, f, id, now) {
  const first = clean(f.firstName, 40);
  const added = E.addClient(w, {
    id, firstName: first, lastName: clean(f.lastName, 60), level: f.level, goal: { type: f.goal, label: goalLabel(f.goal) },
    format: f.format, templateId: f.templateId || undefined, nutrition: f.nutrition, phone: cleanPhone(f.phone) || undefined, habits: f.habits,
  }, now);
  if (added === w) return w;
  const c = added.clients.find(x => x.id === id) || added.clients[added.clients.length - 1];
  // Maison : programme de départ adapté au matériel, matériel rangé dans son profil (comme sur le téléphone de l'élève).
  const placed = f.place && f.place !== "salle" ? withEquipment(added, c.id, equipmentOf(f.place)) : added;
  const n = setInvite(withWelcome(placed, c.id, welcomeText(f, w.coach)), c.id, { toSend: true });
  const today = dayKey(now, c.timezone || E.coachTzOf(n));
  const price = Number.isFinite(f.price) ? Math.min(100000, Math.max(0, Math.round(f.price * 100) / 100)) : 0;
  /** @type {any} */
  const billing = { clientId: c.id, formula: f.formula, price, start: today, nextDue: f.formula === "seance" ? null : today };
  if (f.formula === "forfait") { billing.sessionsTotal = Math.min(500, Math.max(1, Math.round(f.sessions || DEFAULT_SESSIONS))); billing.sessionsUsed = 0; }
  const billed = E.setBilling(n, billing, now);
  return f.note ? E.addNote(billed, { clientId: c.id, text: f.note }, now) : billed;
}

/**
 * Ce qui vaut pour toute une liste, là où une ligne ne dit rien. `program` : « auto » (suggéré selon l'objectif de chacun),
 * « » (choisi plus tard) ou un modèle.
 * `welcome` : le premier message, avec « [prénom] » ; null : celui qui est proposé.
 * @typedef {{ level: Level, format: Format, formula: Formula, price: number, sessions: number, goal: GoalType, program: string, welcome: string|null }} ForAll
 */
/** Dans l'espace d'un vrai coach, un prix peut attendre : vide, il vaut 0 et rien n'est compté. @param {World} w @param {string} raw @returns {number|null} null : illisible */
export const priceOf = (w, raw) => (isLinked(w.ns) && !raw.trim() ? 0 : parsePrice(raw));
/** « 100 €/mois », « Forfait 10 séances · 450 € », « 50 € la séance ». @param {{ formula: Formula, price: number, sessions: number }} f */
export function priceLine(f) {
  if (f.formula === "mensuel") return `${eur(f.price)}/mois`;
  if (f.formula === "forfait") return `Forfait ${plural(f.sessions, "séance")} · ${eur(f.price)}`;
  return `${eur(f.price)} la séance`;
}
/** @param {World} w @returns {ForAll} */
export function initialForAll(w) {
  const { level, format, formula, price, sessions, goal } = initialForm(w);
  return { level, format, formula, price, sessions, goal, program: "auto", welcome: null };
}
/**
 * L'invitation d'une personne lue dans la liste collée : ce que dit sa ligne, sinon ce qui vaut pour tous. Une formule sans
 * prix (« forfait 10 séances ») prend le prix habituel de cette formule.
 * @param {World} w @param {import("./invite-list.js").Person} p @param {ForAll} all @returns {InviteForm}
 */
export function formOf(w, p, all) {
  const formula = p.formula || all.formula, goal = p.goal || all.goal;
  return {
    firstName: p.firstName, lastName: p.lastName, phone: p.phone, goal, level: all.level, format: p.format || all.format, formula,
    price: p.price ?? (formula === all.formula ? all.price : usualPrice(w, formula)), sessions: p.sessions || all.sessions,
    templateId: all.program === "auto" ? suggestTemplate(w, all.level, goal) : all.program, nutrition: defaultNutrition(all.level), welcome: all.welcome ?? null, place: "salle",
    ...(p.left ? { note: `De ta liste : ${p.left}` } : {}),
  };
}
/** Toute une liste d'un coup, en un seul changement (une seule annulation). @param {World} w @param {InviteForm[]} forms @param {number} now @returns {World} */
export const createInvites = (w, forms, now) => forms.reduce((n, f, i) => createInvite(n, f, newClientId(f.firstName, now + i), now), w);

/** Invitations créées et pas encore envoyées, dans l'ordre où elles ont été créées. @param {World} w @returns {Client[]} */
export const toSendOf = w => (Array.isArray(w.clients) ? w.clients : []).filter(c => c && c.status !== "termine" && E.inviteToSend(c, E.daysOf(w, c.id)));
/** Le lien d'un élève, « » sans coach. Espace d'un vrai coach : celui qui relie les deux téléphones. Jamais le numéro de l'élève. @param {World} w @param {Client} c */
export function linkOf(w, c) {
  const coach = w.coach;
  if (!coach) return "";
  if (isLinked(w.ns)) { const l = clientLink(c.id); return l ? l.url : ""; }
  const program = E.programFor(w, c.id), place = presetOf(/** @type {any} */ (c).equipment), mine = ownPhone(coach);
  return inviteLink({
    coach: { firstName: coach.firstName, lastName: coach.lastName, color: coach.brand?.color || "", word: coach.word || "élève", ...(mine ? { phone: worldPhone(mine, homeOf(w)) } : {}) },
    // Sans programme (« Choisir plus tard ») : le lien le dit, l'élève n'en reçoit pas un par défaut.
    student: { firstName: knownFirst(c), level: c.level, goal: c.goal?.type || "remise_en_forme", templateId: program ? program.templateId || "" : NO_TEMPLATE,
      nutrition: nutritionOf(c), ...(place && place !== "salle" ? { place } : {}), habits: E.habitsOf(c) },
    code: c.invite?.code, welcome: storedWelcome(c),
  });
}
/** « partage » : la feuille de partage du téléphone. @typedef {'whatsapp'|'sms'|'copie'|'partage'|'main'} SentBy */
/**
 * L'invitation est partie : par WhatsApp, par SMS, copiée pour l'envoyer ailleurs, ou donnée en main propre (le code scanné).
 * Datée de ce moment. `by` null : finalement non, elle reste à envoyer.
 * @param {World} w @param {string} id @param {SentBy|null} by @param {number} now @returns {World}
 */
export function markSent(w, id, by, now) {
  const c = w.clients.find(x => x && x.id === id);
  if (!c || !c.invite || Number.isFinite(c.invite.joinedAt) || (by ? !c.invite.toSend && c.invite.by === by : c.invite.toSend === true)) return w;
  const { toSend, by: was, ...rest } = c.invite;
  const invite = by ? { ...rest, sentAt: now, by } : { ...rest, toSend: true };
  return { ...w, clients: w.clients.map(x => (x && x.id === id ? { ...x, invite } : x)) };
}
/** Cette personne a déjà payé : retirer son invitation garde sa fiche et l'argent encaissé. @param {Client} c */
export const alreadyPaid = c => E.paymentsOf(c).some(p => p.status === "paye");
/**
 * Retire une invitation jamais envoyée : personne n'a son lien, il n'en reste rien (ni fiche, ni « suivi terminé »), sauf si
 * de l'argent est déjà encaissé : la fiche passe alors en « suivi terminé », et Activité garde le compte. Déjà envoyée : même
 * monde (le suivi se termine depuis la fiche). @param {World} w @param {string} id @param {number} now @returns {World}
 */
export function dropInvite(w, id, now) {
  const c = w.clients.find(x => x && x.id === id);
  if (!c || !E.inviteToSend(c, E.daysOf(w, id))) return w;
  if (alreadyPaid(c)) return E.setClientStatus(w, { clientId: id, status: "termine" }, now);
  /** @type {any} */
  const n = { ...w, clients: w.clients.filter(x => x !== c) };
  for (const k of Object.keys(n)) if (Array.isArray(n[k]) && n[k].some((/** @type {any} */ x) => x && x.clientId === id)) n[k] = n[k].filter((/** @type {any} */ x) => !x || x.clientId !== id);
  if (n.days && n.days[id]) { const { [id]: _, ...days } = n.days; n.days = days; }
  return n;
}
/** Par où elle est partie, en mots. @param {NonNullable<Client["invite"]>} invite */
export const sentWords = invite => ({ whatsapp: "Envoyé par WhatsApp", sms: "Envoyé par SMS", copie: "Copié", partage: "Envoyé", main: "Donné en main propre" })[/** @type {SentBy} */ (invite.by)] || "Envoyé";

/**
 * Message d'invitation prérempli (modifiable). Une seule promesse de durée, la même que l'accueil de l'élève
 * (« 2 minutes, pas plus »), et le geste pour retrouver l'app ensuite.
 * @param {string} first prénom, ou « » @param {string} link @param {boolean} [hasProgram] programme de départ choisi
 * @param {boolean} [real] vrai lien : il ouvre le suivi de cette personne, il ne se fait pas suivre
 */
export const inviteMessage = (first, link, hasProgram = true, real = false) =>
  polite(`Salut${first ? ` ${first}` : ""} ! ${hasProgram ? `Je t'ai préparé ton programme sur ${APP_NAME}.` : `Je t'invite sur ${APP_NAME} : je prépare ton programme.`} `
  + `Ouvre ce lien, ça prend 2 minutes, pas plus : ${link}\n${real ? "Garde-le pour toi : il ouvre ton suivi." : "Ensuite, ajoute l'app à ton écran d'accueil pour la retrouver en un geste."}`);

/** Le message envoyé contient toujours le lien, même si le coach l'a effacé en le retouchant. @param {string} text @param {string} link */
export const withLink = (text, link) => {
  const t = text.trim();
  return !t ? link : t.includes(link) ? t : `${t}\n${link}`;
};

/**
 * Le message de tout le monde, pour une personne : son prénom et son lien. Le « Salut [prénom] ! » de l'app suit la civilité (« Bonjour
 * Mme Leroy ! ») ; une autre façon de saluer, écrite par le coach, reste la sienne.
 * @param {string} text @param {string} first @param {string} link
 */
export const fillMessage = (text, first, link) => {
  const named = fillName(text, first);
  return withLink((text.startsWith(`Salut ${NAME_SLOT} !`) ? polite(named) : named).split(LINK_SLOT).join(link), link);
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
  return `La première séance ${deNom(who)} sera une version courte : ${d.minutes} min, l'échauffement puis ${plural(d.exercises, "exercice")} de ${sets}. La séance entière viendra la fois suivante.`;
}

/** Son app est sur un autre téléphone (`studentAway`, engine/reach.js). @param {World} w @param {string} id @returns {World} */
const markAway = (w, id) => setInvite(w, id, { away: true });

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
