// @ts-check
/**
 * Quand manger moins n'a pas de sens (VE-07, VE-09) : une seule règle, lue par la cible du jour (nutrition.js), les
 * propositions au coach (proposals.js), le cycle et les écrans. Ce n'est pas un avis médical : l'app s'abstient, dit
 * pourquoi, et renvoie vers un professionnel de santé.
 *
 * Les raisons, et ce qui les lève (jamais le temps seul, jamais un geste ambigu) :
 * - `grossesse` : « oui » ou « je ne sais pas » au questionnaire (grossesse, ou accouchement de moins de 6 mois), ou dit
 *   ailleurs dans l'app (`health.said`) ; levée par une nouvelle réponse au questionnaire, ou « Ce n'est pas ça » ;
 * - `alimentaire` : une alerte de l'élève qui parle de son alimentation (« je me fais vomir », « rien mangé depuis trois
 *   jours ») ; levée quand l'élève retire l'alerte, ou par un feu vert d'un médecin déclaré depuis, trois mois passés ;
 * - `mineur` : moins de 18 ans, ou tout juste (l'app ne connaît que l'année de naissance) ;
 * - `imc` : poids déjà bas pour la taille (`lowWeight`) ;
 * - `feu_vert` : feu vert d'un médecin attendu (`clearanceWait`) ;
 * - `perte` : perte trop rapide que personne d'autre ne voit (seul, ou poids non partagé). Quand le coach voit le poids,
 *   c'est lui qui décide : carte Sécurité et proposition de remonter les calories.
 *
 * Ce que ça change : jamais de baisse proposée ; aucune cible calculée en déficit. Grossesse, alimentation, mineur :
 * aucune cible calculée du tout (les formules de l'app ne valent pas pour ces corps-là, une cible « d'entretien » y
 * serait déjà trop basse). Et une cible fixée par le coach sous les besoins d'entretien n'est pas montrée à l'élève
 * (`HOLDS` ; sans coach, quelle que soit la raison) : elle date souvent d'avant, et le coach lit pourquoi.
 * Pur (`clearSaid`, `noteSaid` et `leadPlan` sont des commandes).
 */
import { isKey, isNum, dn, ageOfYear, num, clientOf, tzOf, todayOf } from "./util.js";
import { alertsOf, clearanceWait } from "./alerts.js";
import { lowWeight, rapidLoss } from "./weight.js";
import { coachSees, coachDays } from "./shared.js";
import { arr } from "./ops.js";
import { fmtDM, tsAt } from "../lib/dates.js";
import { setClient } from "../lib/store.js";
import { deNom } from "../lib/elision.js";
import { jointWhere, needsClearance, talkIds, talkPending } from "../domain/health.js";
import { pregnancyRead } from "../ai/pregnancy-read.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {'grossesse'|'alimentaire'|'mineur'|'imc'|'feu_vert'|'perte'} CareKind */
/**
 * `kind` : la raison dite (la première de la liste) ; `none` : aucune cible calculée ; `holds` : une cible du coach sous
 * les besoins n'est pas montrée ; `unsure` : « je ne sais pas » ; `said` : dit ailleurs qu'au questionnaire (`priv` : dans
 * un échange privé) ; `date` : jour de l'alerte (alimentation).
 * @typedef {{ kind:CareKind, none:boolean, holds:boolean, unsure?:boolean, said?:boolean, priv?:boolean, date?:string }} Care
 */

/** Sans cible calculée du tout. @type {CareKind[]} */
const NONE = ["grossesse", "alimentaire", "mineur"];
/** Une cible du coach sous les besoins d'entretien n'est pas montrée à l'élève. @type {CareKind[]} */
const HOLDS = ["grossesse", "alimentaire", "mineur", "imc", "perte"];
/** Jours après la dernière alerte sur l'alimentation avant qu'un feu vert d'un médecin puisse lever la prudence. */
const EATING_DAYS = 90;

/** Texte à plat : minuscules, sans accents, ponctuation → espace. @param {unknown} t */
const flat = t => String(t ?? "").slice(0, 4000).toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Ce qu'une alerte « signe inquiétant » dit de l'alimentation (les motifs de src/ai/safety.js, et leurs noms courants). */
const EATING = /\b(?:me|m) (?:fais|fait|faire|suis fait|suis faite|force a|forcer a|oblige a) vomir\b|\b(?:(?:rien|pas|presque rien) mange|mange (?:plus |presque )?rien) depuis\b|\barretee? de manger\b|\banorexi\w*|\bboulimi\w*|\btroubles? (?:du comportement )?alimentaires?\b|\blaxatifs?\b/;

/** Une journée porte-t-elle une alerte ? (le cas rare : évite de relire tout l'historique) @param {Record<string, Day>|undefined} days */
function anyAlert(days) {
  for (const key in days) if (/** @type {any} */ (days)[key].alerts) return true;
  return false;
}

/** Dernière alerte non retirée qui parle d'alimentation. @param {Record<string, Day>|undefined} days @returns {{ date:string, at:number }|null} */
function eatingAlert(days) {
  /** @type {{ date:string, at:number }|null} */
  let last = null;
  for (const key in days || {}) {
    const d = /** @type {any} */ (days)[key];
    if (!d || !d.alerts) continue;
    for (const a of alertsOf(d)) if (a.kind === "autre" && !isNum(a.withdrawnAt) && a.note && (!last || a.at > last.at) && EATING.test(flat(a.note))) last = { date: key, at: a.at };
  }
  return last;
}

/** Grossesse ou accouchement récent, au questionnaire ou dit ailleurs. @param {Client|null|undefined} c @returns {Care|null} */
export function pregnancyCare(c) {
  const h = c && c.health;
  if (!h) return null;
  if (h.answers && h.answers.grossesse === true) {
    const unsure = Array.isArray(h.unsure) && h.unsure.includes("grossesse");
    return { kind: "grossesse", none: true, holds: true, ...(unsure ? { unsure: true } : {}) };
  }
  return h.said && isNum(h.said.at) ? { kind: "grossesse", none: true, holds: true, said: true, ...(h.said.priv ? { priv: true } : {}) } : null;
}

/** @typedef {import("../ai/health-read.js").Mother} Mother */
/** Enceinte (`true`), ou après un accouchement récent dit dans l'app (`"ne"`) : ses mots se lisent en le sachant (`healthRead(texte, mother)`). @param {Client|null|undefined} c @returns {Mother} */
export const isMother = c => (!pregnancyCare(c) ? false : c && c.health && c.health.said && c.health.said.born ? "ne" : true);
/** La même chose, pour lire ses mots à la place de son coach : seulement si le coach le sait (questionnaire, ou écrit dans le fil ; jamais dit en privé). @param {Client|null|undefined} c @returns {Mother} */
export const toldMother = c => { const p = pregnancyCare(c); return p && !p.priv ? isMother(c) : false; };

/**
 * La raison de ne pas proposer de manger moins, ou null. `seen` : quelqu'un d'autre voit-il le poids de l'élève (coach, et
 * poids partagé) ? Sinon l'app est seule à voir une perte trop rapide, et elle s'abstient elle-même. `quick` : seulement
 * les raisons sans cible du tout (aucun déficit n'est en jeu).
 * @param {Client|null|undefined} client @param {Record<string, Day>} days @param {string} today @param {{ seen?:boolean, quick?:boolean }} [o]
 * @returns {Care|null}
 */
export function careOf(client, days, today, o = {}) {
  if (!client) return null;
  /** @param {CareKind} kind @param {Partial<Care>} [more] @returns {Care} */
  const care = (kind, more = {}) => ({ kind, none: NONE.includes(kind), holds: HOLDS.includes(kind), ...more });
  const p = pregnancyCare(client);
  if (p) return p;
  const alerts = anyAlert(days), eat = alerts ? eatingAlert(days) : null;
  if (eat) {
    const ok = client.health && client.health.cleared;
    if (!(ok && isNum(ok.at) && ok.at > eat.at && dn(today) - dn(eat.date) >= EATING_DAYS)) return care("alimentaire", { date: eat.date });
  }
  if (isNum(client.birthYear) && client.birthYear > 1900 && ageOfYear(client.birthYear, today) <= 18) return care("mineur");
  if (o.quick) return null;
  if (lowWeight(client, days, today)) return care("imc");
  if (alerts ? clearanceWait(client, days) : needsClearance(client.health)) return care("feu_vert");
  if (o.seen === false && rapidLoss(days, today)) return care("perte");
  return null;
}

/** Pour ces raisons-là, l'app ne propose ni de se peser ni de se mesurer. */
export const NO_SCALE = ["grossesse", "alimentaire", "mineur", "imc"];
/**
 * Pourquoi ne pas mettre la balance ni le mètre sous ses yeux d'office, ou "". Ce qui est déjà noté reste à sa place, et se peser reste
 * possible : c'est l'app qui ne le propose plus. @param {Client|null|undefined} client @param {Record<string, Day>} days @param {string} today @returns {CareKind|""}
 */
export function scaleAside(client, days, today) {
  const care = careOf(client, days, today);
  return care && NO_SCALE.includes(care.kind) ? care.kind : "";
}

/* ================= Phrases ================= */

/** « 1 650 kcal par jour », « 1 650 kcal et 100 g de protéines par jour » @param {number} kcal @param {number|null|undefined} protein */
const perDay = (kcal, protein) => `${num(kcal, 0)} kcal${protein ? ` et ${num(protein, 0)} g de protéines` : ""} par jour`;

/**
 * Ce que l'élève lit à la place d'une cible en déficit : simple, sans reproche, sans mot sur son corps.
 * `kcal` : la cible d'entretien montrée (null : aucune) ; `week` : comparée à la moyenne de la semaine.
 * @param {Care} care @param {{ kcal:number|null, protein?:number|null, week?:boolean }} t
 */
export function careWhy(care, t) {
  const target = t.kcal ? `Ta cible, pour couvrir tes besoins : ${perDay(t.kcal, t.protein)}${t.week ? ", en moyenne sur la semaine" : ""}.` : "";
  switch (care.kind) {
    case "grossesse":
      if (care.unsure) return "Tu as répondu « je ne sais pas » à la question sur la grossesse : par prudence, l'app ne calcule pas d'objectif de calories. Mange à ta faim, et mets à jour Moi › Santé quand tu sais.";
      return "Grossesse ou accouchement récent : l'app ne calcule pas d'objectif de calories. Mange à ta faim ; ta sage-femme ou ton médecin peut te conseiller.";
    case "alimentaire":
      return "L'app ne calcule pas d'objectif de calories pour toi en ce moment : note tes repas sans chiffre à viser. Si manger est compliqué, parles-en à un professionnel de santé.";
    case "mineur":
      return "À ton âge, l'app ne calcule pas d'objectif de calories. Mange à ta faim ; pour un conseil, parles-en à un professionnel de santé.";
    case "imc":
      return `${target} L'app ne propose pas de manger moins. Pour en parler : ton médecin ou un autre professionnel de santé.`.trim();
    case "feu_vert":
      return `${target} L'app attend le feu vert d'un médecin avant de proposer autre chose.`.trim();
    default:
      return `${target} Ton poids baisse vite en ce moment : l'app ne vise plus de baisse.`.trim();
  }
}

/**
 * La même chose pour le coach, en une phrase, sans rien dire d'une donnée que l'élève ne partage pas (un poids privé, un
 * mot écrit à l'assistant) : la phrase reste alors vraie, sans la raison. "" : rien à expliquer. `days`, `today` : les
 * journées de l'élève, pour savoir si le poids dont on parle est parmi ceux que le coach voit.
 * @param {Client} client @param {Care|null} care @param {Record<string, Day>} days @param {string} today @returns {string}
 */
export function careForCoach(client, care, days, today) {
  if (!care) return "";
  const first = client.firstName || "ton élève";
  const no = "l'app ne calcule pas de cible et ne propose aucune baisse de calories";
  switch (care.kind) {
    case "grossesse":
      if (care.priv) return `En ce moment, ${no} pour ${first}.`;
      if (care.said) return `${first} t'a parlé d'une grossesse ou d'un accouchement récent : ${no}. À confirmer avec le questionnaire santé.`;
      return `${first} a répondu « ${care.unsure ? "je ne sais pas" : "oui"} » à « grossesse ou accouchement récent » : ${no}.`;
    case "alimentaire":
      return `Depuis l'alerte${care.date ? ` du ${fmtDM(care.date)}` : ""} sur son alimentation, ${no}. Un professionnel de santé est la bonne personne pour en parler.`;
    case "mineur":
      return `${first} a moins de 18 ans, ou tout juste : ${no}.`;
    case "imc":
      return coachSees(client, "corps") && lowWeight(client, coachDays(client, days), today) ? `Le poids ${deNom(first)} est déjà bas pour sa taille : l'app vise l'entretien et ne propose aucune baisse de calories.`
        : `En ce moment, l'app vise l'entretien pour ${first} et ne propose aucune baisse de calories.`;
    case "feu_vert":
      return `Le feu vert d'un médecin est attendu pour ${first} : l'app vise l'entretien et ne propose aucune baisse de calories d'ici là.`;
    default:
      return `En ce moment, l'app vise l'entretien pour ${first} et ne propose aucune baisse de calories.`;
  }
}

/* ================= Dit ailleurs qu'au questionnaire ================= */

/**
 * Un texte de l'élève dit-il qu'une grossesse est en cours, ou qu'un accouchement est récent ? Lu par `pregnancyRead`
 * (src/ai/pregnancy-read.js), avec ses fautes et ses façons de le dire. Une erreur se défait d'un geste (« Ce n'est pas ça »).
 * @param {unknown} text @param {{ sex?: string, today?: string }} [who]
 */
export const saysPregnant = (text, who) => pregnancyRead(text, who) !== null;

/**
 * Garde ce que l'élève vient d'écrire (message, bilan, assistant, dictée) si ça parle de sa grossesse : la prudence sur
 * les calories commence tout de suite, sans attendre le questionnaire. Déjà connu (questionnaire à « oui ») : rien.
 * `priv` : écrit dans un échange que le coach ne voit pas. Un mot écrit ensuite au coach lève ce secret. `born` : un accouchement
 * récent. Après une grossesse dite dans l'app, c'est une autre situation : la reprise se décide de nouveau avec sa sage-femme ou son
 * médecin, « J'en ai parlé » d'avant ne vaut plus. Au questionnaire, « grossesse ou accouchement récent » est une seule question :
 * on retient seulement que l'enfant est né.
 * @param {World} w @param {{ clientId?:string, text?:unknown, priv?:boolean }} a @param {number} now @returns {World}
 */
export function noteSaid(w, a, now) {
  const c = w && a && typeof a.clientId === "string" ? clientOf(w, a.clientId) : null;
  const news = c && isNum(now) ? pregnancyRead(a.text, { sex: c.sex, today: todayOf(c, now) }) : null;
  if (!c || !news) return w;
  const h = c.health, was = h && h.said, asked = !!(h && h.answers && h.answers.grossesse === true), birth = news === "naissance" && !(was && was.born);
  if (asked ? !birth : was && !birth && !(was.priv && !a.priv)) return w;
  const priv = a.priv ? !asked && !(was && !was.priv) : false, born = news === "naissance" || !!(was && was.born);
  return setClient(w, c.id, x => {
    const { talked, coachPlan, ...rest } = /** @type {any} */ (x.health || { answers: {}, date: "", flagged: false, zones: [] });
    const said = { at: now, ...(priv ? { priv: true } : {}), ...(born ? { born: true } : {}) };
    // L'enfant est né depuis « je suis enceinte » : l'avis de la sage-femme ou du médecin, pour la reprise, est de nouveau attendu.
    const again = birth && !!was && !asked, ids = arr(talked && talked.ids).filter(id => id !== "grossesse");
    return { ...x, health: { ...rest, said, ...(again ? (ids.length ? { talked: { ...talked, ids } } : {}) : { ...(talked ? { talked } : {}), ...(isNum(coachPlan) ? { coachPlan } : {}) }) } };
  });
}

/**
 * « Ce n'est pas ça » : l'app ne tient plus compte de ce mot, ni de ce qui en découlait (« J'en ai parlé », exercices choisis par
 * le coach) : une grossesse dite plus tard repart de zéro. @param {World} w @param {{ clientId?:string }} a @returns {World}
 */
export function clearSaid(w, a) {
  const c = w && a && typeof a.clientId === "string" ? clientOf(w, a.clientId) : null;
  if (!c || !c.health || !c.health.said) return w;
  return setClient(w, c.id, x => {
    const { said, talked, coachPlan, ...h } = /** @type {any} */ (x.health);
    if (h.answers && h.answers.grossesse === true) return { ...x, health: { ...h, ...(talked ? { talked } : {}), ...(isNum(coachPlan) ? { coachPlan } : {}) } };
    const ids = talked && Array.isArray(talked.ids) ? talked.ids.filter((/** @type {string} */ id) => id !== "grossesse") : [];
    return { ...x, health: { ...h, ...(ids.length ? { talked: { ...talked, ids } } : {}) } };
  });
}

/* ================= Ses séances (ELV-06) ================= */

/**
 * L'app n'ajoute aucun poids tant que dure la raison : grossesse ou accouchement récent, os ou articulation « je ne sais pas où ». Depuis
 * quand le coach le sait : une charge qu'il règle ensuite est la sienne (`careHold`, progression.js) ; Infinity : il n'en sait rien ;
 * null : rien de tel. Une réponse d'avant `careAt`, sans l'heure : dès le lendemain. @param {Client} c @returns {number|null}
 */
export function careSince(c) {
  const care = pregnancyCare(c), h = c.health;
  if (!h || (!care && jointWhere(h) !== "nsp")) return null;
  if (care && care.priv) return Infinity;
  const at = care && care.said ? h.said && h.said.at : h.careAt;
  return isNum(at) ? /** @type {number} */ (at) : isKey(h.date) ? tsAt(h.date, 23, 59, tzOf(c)) : Infinity;
}
/**
 * Pas une hausse de charge, ni appliquée d'office, ni proposée au coach : une raison qui dure (`careSince`), un avis d'un professionnel de
 * santé ou un feu vert d'un médecin attendu. La même règle pour les hausses et pour « +1 série » (proposals.js).
 * @param {Client|null|undefined} c @param {Record<string, Day>} days
 */
export const noRaise = (c, days) => !!c && (careSince(c) !== null || talkPending(c.health).length > 0 || !!clearanceWait(c, days));

/**
 * Ce qui reste à dire à un professionnel de santé n'est-il qu'une grossesse dite dans un échange privé ? Le coach n'en sait
 * rien, et rien ne le lui apprend : ni événement, ni raison d'une séance douce. @param {Client|null|undefined} c
 */
export function careHushed(c) {
  const care = pregnancyCare(c);
  return !!care && !!care.priv && talkPending(c && c.health).every(id => id === "grossesse");
}
/**
 * Les questions « en parler d'abord » qu'un geste couvre : celui du coach, jamais une grossesse dite en privé, qu'il ne connaît
 * pas. @param {Client} c @param {string} [by] @returns {string[]}
 */
export function talkCovered(c, by) {
  const care = pregnancyCare(c);
  return talkIds(c.health).filter(id => !(by === "coach" && id === "grossesse" && care && care.priv));
}
/** Événement du fil : le coach note que l'élève en a parlé. @param {string} first @param {string} coach */
export const talkNotedText = (first, coach) => `${coach === "ton coach" ? "Ton coach" : coach} l'a noté : ${first} en a parlé à un professionnel de santé. Les séances reprennent.`;

/**
 * Grossesse ou accouchement récent : le coach choisit lui-même les exercices, `{ clientId, on: boolean }`. L'app ne remplace
 * plus d'office ceux de son programme (sauts, plat ventre…), sans jamais ajouter de poids d'elle-même ; ce qu'elle choisit
 * encore reste doux. Ne lève pas l'attente de « J'en ai parlé ». Rien que le coach sache : même monde.
 * @param {World} w @param {{ clientId?:string, on?:boolean }} a @param {number} now @returns {World}
 */
export function leadPlan(w, a, now) {
  const c = w && a && typeof a.clientId === "string" ? clientOf(w, a.clientId) : null, care = pregnancyCare(c);
  if (!c || !c.health || !w.coach || typeof a.on !== "boolean" || !isNum(now) || !care || care.priv || a.on === isNum(c.health.coachPlan)) return w;
  return setClient(w, c.id, x => { const { coachPlan, ...h } = /** @type {any} */ (x.health); return { ...x, health: a.on ? { ...h, coachPlan: now } : h }; });
}
