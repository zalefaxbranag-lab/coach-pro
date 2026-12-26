// @ts-check
/**
 * Séance du jour : ce que l'élève doit faire, chiffré série par série, avec le mode (normale, prudente, légère) et sa
 * raison, les remplacements d'exercices (zone douloureuse → alternative du coach, sinon retrait), et pour les niveaux
 * Complet et Expert les cibles nutrition du jour. Les valeurs sont préremplies depuis la dernière fois + progression.
 */
import { getExercise, isFeasible, isDemanding, EQUIPMENT } from "../domain/exercises.js";
import { sessionMinutes } from "../domain/program.js";
import { CLEARANCE_WAIT, jointWhere, jointWhy, JOINT_RULE, talkPending, talkWait } from "../domain/health.js";
import { pregnancyAvoids, pregnancyWhy, pregnancySwap, pregnancyGone, PREGNANCY_RULE, PREGNANCY_PACE } from "../domain/pregnancy.js";
import { cycleBar, cycleWhy, cycleTail, cycleSwap, cycleGone, easeBars, CYCLE_RULE, CYCLE_HOLD } from "../domain/cycle-day.js";
import { easeFor } from "./cycle.js";
import { clearanceWait } from "./alerts.js";
import { pregnancyCare } from "./care.js";
import { isCareZone, isHeadZone, zoneLabel } from "../domain/zones.js";
import { agenda } from "./agenda.js";
import { readinessMode, painListOf, painSaid, strongPending, zoneAu, zoneLe, zoneTon, zonesTon, longPain, prudentText, mildOf, lightParts, lightMinutes, lightSpares, lightText } from "./readiness.js";
import { isSignal } from "./hurt.js";
import { examsOf, strongPains } from "./exam.js";
import { equipmentAlternative, zoneSafeAlternative, painAlternative, missingGear, guardOf, isLoaded, notCalm } from "./swap.js";
import { itemHistory, nextTarget, historyHold, afterStrong, careHold, PRUDENT_HOLD, targetHelp } from "./progression.js";
import { doseFor, shortItem, shortBlock, TIMED, calmBlock, builtMinutes } from "./dose.js";
import { repriseOf, repriseWhy } from "./reprise.js";
import { nutritionFor, nutritionModeOf } from "./nutrition.js";
import { normRules, isNum, round05, sessionOf, logsOf, visitsOf, setsOf, openLog, clientOf, daysOf, programFor, rulesOf, todayOf, ageAt, rulesKey, carriedLog, inPersonOn, LIVE_MS, dn, kn, mondayDn, sessionOfLog, tzOf } from "./util.js";
import { plural } from "../lib/format.js";
import { doneOf, deEx } from "./words.js";
import { timeKnown } from "./noted-by.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Session} Session */
/** @typedef {import("../lib/types.js").Block} Block */
/** @typedef {import("../lib/types.js").Item} Item */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").Readiness} Readiness */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("./agenda.js").Agenda} Agenda */
/** @typedef {import("./progression.js").Target} Target */
/** @typedef {import("./readiness.js").Mode} Mode */
/** @typedef {import("../domain/exercises.js").Exercise} Exercise */

/** @typedef {{ set:number, kg?:number, reps?:number, sec?:number, m?:number, rir?:number }} PlanSet */
/**
 * @typedef {{ itemId:string, blockId:string, blockType:string, exerciseId?:string, name:string, unit:'reps'|'sec'|'m',
 *   sets:PlanSet[], target:Target, restSec?:number, note?:string, tempo?:string, rir?:number, zones:string[],
 *   sub?:{from:string, fromName:string, to:string, toName:string, why:string, rule?:string}, done:number, before?:number,
 *   alternatives:string[] }} PlanItem
 */
/**
 * @typedef {{ id:string, type:string, rounds?:number, minutes?:number, restSec?:number, text?:string, items:PlanItem[],
 *   warmup?:boolean, alone?:boolean }} PlanBlock
 * warmup : l'échauffement d'une séance courte (express, version découverte), compté à part des exercices ; alone : un
 * superset ou un circuit dont il ne reste qu'un exercice, montré comme un exercice seul (`type` « series »).
 */
/** @typedef {import("./nutrition.js").DayNutrition} DayNutrition */
/**
 * @typedef {{ date:string, kind:'seance'|'repos'|'faite', why:string, sessionId?:string, name?:string, minutes?:number,
 *   express?:boolean, optional?:boolean, inProgress?:boolean, logId?:string, log?:SessionLog|null, deload?:boolean,
 *   mode:Mode, modeWhy:string, readiness:Readiness|null, sick:boolean, blocks:PlanBlock[], items:PlanItem[],
 *   substitutions:{itemId:string, from:string, to:string, toName:string, why:string, rule?:string}[],
 *   removed:{itemId:string, name:string, why:string, rule?:string}[], setsPlanned:number, setsDone:number,
 *   nutrition?:DayNutrition|null, agenda:Agenda, consult?:string, clearance?:boolean, talk?:boolean, discovery?:boolean, short?:boolean,
 *   reprise?:{days:number, soft?:boolean}, modeBy?:'reprise'|'grossesse'|'cycle', ease?:import("../domain/cycle-day.js").Ease, pains?:(Pain & {date?:string})[], ask?:FollowPain[], exam?:Exam[],
 *   firm?:boolean, light?:string, thin?:Thin, unsure?:string[] }} TodayPlan
 * discovery : toute première séance d'un élève Essentiel, en version découverte de 20 min (express aussi, CB-13) ;
 * short : version courte choisie par l'élève, faute de temps (express aussi, `shortVersion`) ;
 * reprise : première semaine après une coupure de deux semaines ou plus (engine/reprise.js) ; modeBy « reprise » : la
 * séance est prudente pour ça seulement (rien ne fait mal), et se dit « séance de reprise » ; « grossesse » : idem ; « cycle » : ce que
 * l'élève a noté de son cycle aujourd'hui (prudente ou légère, « séance adaptée ») ; ease : ce que cette note demande (domain/cycle-day.js) ;
 * clearance, talk : la séance reste douce en attendant un médecin, ou d'en avoir parlé à un professionnel de santé ;
 * pains : tout ce qui fait mal, la plus forte d'abord, puis (`date`) les douleurs fortes d'un jour d'avant sans nouvelles ;
 * ask : ces dernières seules, à demander avant « Commencer » (VE-01) ; exam : celles qui ont eu des nouvelles, mais que personne
 * n'a examinées, à demander de même (engine/exam.js) ; firm : une douleur au seuil ou au-dessus (ou sans
 * nouvelles) interdit la séance normale complète (VE-05) ; light : ce que contient la séance légère (« marche, mobilité ») ;
 * thin : la séance a perdu la moitié de ses exercices ou plus ; unsure : exercices écrits à la main, dont l'app ne sait
 * pas ce qu'ils sollicitent, un jour où une zone est à ménager.
 */
/** @typedef {import("./readiness.js").Pain} Pain */
/** @typedef {import("./readiness.js").FollowPain} FollowPain */
/** @typedef {import("./exam.js").Exam} Exam */
/** Exercices restants sur ceux prévus, et la phrase à montrer. @typedef {{ left:number, of:number, why:string }} Thin */

/* ---------- Ce qui compte dans une séance (NE-06, NE-07, NC-06) ---------- */

/**
 * Une seule règle pour compter une séance, prévue (aperçu, Aujourd'hui, Séances, fiche du coach), en cours (en-tête,
 * direct du coach) ou faite (fin de séance, « Séance enregistrée », historique, fil, bilans, Progrès) : les blocs de
 * mobilité (l'échauffement d'une séance courte, la mobilité d'une séance entière, le retour au calme) ne sont ni des
 * exercices ni des séries de travail. On les dit à part : « 3 exercices + échauffement », « 5 exercices + mobilité »,
 * « 6 séries + échauffement ».
 * @param {unknown} type type du bloc
 */
export const isWarmBlock = type => type === "mobilite";

/** Lignes des blocs de mobilité d'une séance du programme. @param {Session|null|undefined} session @returns {string[]} */
export function warmItemIds(session) {
  /** @type {string[]} */
  const out = [];
  for (const b of session && Array.isArray(session.blocks) ? session.blocks : []) {
    if (!b || !isWarmBlock(b.type) || !Array.isArray(b.items)) continue;
    for (const it of b.items) if (it && typeof it.id === "string") out.push(it.id);
  }
  return out;
}

/**
 * Le mot de ce qui se compte à part : « échauffement » dans une séance courte (express, version découverte),
 * « mobilité » dans une séance entière. @param {{ express?: boolean }|null|undefined} x plan du jour ou séance notée
 */
export const warmWord = x => (x && x.express ? "échauffement" : "mobilité");

/** Mouvement de mobilité de la bibliothèque (dernier recours, quand la séance d'une série est introuvable). @param {unknown} id */
const mobilityMove = id => { const e = typeof id === "string" ? getExercise(id) : null; return !!e && e.region === "mobilite"; };

/**
 * Séries d'une séance notée : celles de travail, et à part celles de l'échauffement ou de la mobilité. La séance notée
 * garde les lignes de mobilité de sa séance (`log.warm`, posé dès la première série notée) ; une séance notée plus
 * ancienne les retrouve dans `session` (la séance du programme), sinon par l'exercice (un mouvement de mobilité).
 * @param {SessionLog|null|undefined} log @param {Session|null} [session]
 * @returns {{ work: number, warm: number }}
 */
export function setCounts(log, session = null) {
  if (!log) return { work: 0, warm: 0 };
  const own = Array.isArray(log.warm) ? log.warm : null;
  const ids = new Set([...(own || []), ...warmItemIds(session)]);
  const known = !!own || !!session;
  let work = 0, warm = 0;
  for (const s of setsOf(log)) {
    if (ids.has(s.itemId) || (!known && mobilityMove(s.exerciseId))) warm++;
    else work++;
  }
  return { work, warm };
}

/**
 * `setCounts`, la séance retrouvée dans les programmes de l'élève (l'actuel, puis les anciens).
 * @param {World} world @param {string} clientId @param {SessionLog|null|undefined} log
 */
export function logSetCounts(world, clientId, log) {
  if (!log) return { work: 0, warm: 0 };
  return setCounts(log, Array.isArray(log.warm) ? null : sessionOfLog(world, clientId, log));
}

/**
 * Ce que compte la séance du jour : ses exercices (sans l'échauffement ni la mobilité) en tout, finis et commencés, ses
 * séries de travail prévues et notées (`setsPlanned`, `setsDone` : sans l'échauffement ni la mobilité), et ce qui se
 * dit à part (`warm` : « échauffement », « mobilité », ou null ; `moves`, `movesDone` : ses mouvements, et ceux qui
 * sont faits, pour une séance qui n'a que de la mobilité, la journée légère).
 * @param {{ items: PlanItem[], express?: boolean, setsPlanned: number, setsDone: number }} plan
 */
export function planCounts(plan) {
  const items = plan && Array.isArray(plan.items) ? plan.items : [];
  const main = items.filter(it => !isWarmBlock(it.blockType));
  const warmIt = items.filter(it => isWarmBlock(it.blockType));
  // « Max de tours » : aucune série prévue ; l'exercice est fait dès son premier tour.
  const full = (/** @type {PlanItem} */ it) => (it.sets.length > 0 ? it.done >= it.sets.length : it.blockType === "amrap" && it.done > 0);
  return {
    exercises: main.length, exercisesDone: main.filter(full).length, exercisesTouched: main.filter(it => it.done > 0).length,
    ids: main.map(it => it.itemId), sets: plan ? plan.setsPlanned : 0, setsDone: plan ? plan.setsDone : 0,
    warm: plan && (plan.express || warmIt.length) ? warmWord(plan) : null, warmDone: warmIt.every(full),
    warmTouched: warmIt.some(it => it.done > 0), moves: warmIt.length, movesDone: warmIt.filter(full).length,
  };
}

/**
 * Blocs « max de tours » d'un plan : leurs tours ne sont pas des séries prévues, ils se comptent à part. Sans ça, trois tours de circuit
 * disaient « série 12 sur 12 », barre pleine, avec neuf séries de gainage devant soi. `sets` : séries notées dans ces blocs ; `laps` :
 * tours complets ; `only` : la séance n'a rien d'autre. Null sans un tel bloc.
 * @param {{ items: { itemId?: string, blockType: string, sets: unknown[], done: number }[], setsPlanned: number, log?: SessionLog|null }|null|undefined} plan
 * @returns {{ sets: number, laps: number, only: boolean }|null}
 */
export function lapsOf(plan) {
  const on = plan ? plan.items.filter(it => it.blockType === "amrap") : [];
  if (!plan || !on.length) return null;
  const ids = new Set(on.map(it => it.itemId)), log = plan.log;
  const sets = log ? setsOf(log).filter(s => ids.has(s.itemId)).length : on.reduce((t, it) => t + it.done, 0);
  return { sets, laps: Math.min(...on.map(it => it.done)), only: !(plan.setsPlanned > 0) };
}

/**
 * Exercices d'une séance du programme, sans ses blocs de mobilité (dite à part) : pour Séances, la fiche du coach.
 * @param {Session|null|undefined} session @returns {{ exercises: number, warm: string|null }}
 */
export function sessionCounts(session) {
  let exercises = 0, warm = false;
  for (const b of session && Array.isArray(session.blocks) ? session.blocks : []) {
    const n = b && Array.isArray(b.items) ? b.items.filter(it => it && typeof it.id === "string").length : 0;
    if (!n) continue;
    if (isWarmBlock(b.type)) warm = true;
    else exercises += n;
  }
  return { exercises, warm: warm ? warmWord(null) : null };
}

/**
 * Les exercices en mots, partout les mêmes : « 3 exercices + échauffement », « 5 exercices + mobilité », « 1 exercice » ;
 * "" sans exercice (marche et mobilité).
 * @param {{ exercises: number, warm?: string|null }} c
 */
export function exercisesWords(c) {
  return c && c.exercises > 0 ? `${plural(c.exercises, "exercice")}${c.warm ? ` + ${c.warm}` : ""}` : "";
}

/**
 * La séance prévue en mots, partout la même (aperçu, Aujourd'hui, fiche du coach, file) : « 3 exercices +
 * échauffement », « 5 exercices + mobilité », « marche et mobilité » (journée légère) ; "" sans rien à faire.
 * @param {{ items: PlanItem[], express?: boolean, mode?: string, light?: string, setsPlanned: number, setsDone: number }|null|undefined} plan
 */
export function planWords(plan) {
  if (!plan) return "";
  return exercisesWords(planCounts(plan)) || (plan.mode === "legere" ? (plan.light || "marche, mobilité").replace(", ", " et ") : "");
}

/**
 * Séries notées en mots, l'échauffement (ou la mobilité) à part : « 6 séries + échauffement », « 1 série »,
 * « échauffement fait » (rien d'autre), "" (rien de noté).
 * @param {{ work: number, warm: number }} c @param {string} word `warmWord` de la séance
 */
export function setsWords(c, word) {
  const s = c.work > 0 ? plural(c.work, "série") : "";
  if (!c.warm) return s;
  return s ? `${s} + ${word}` : `${word} ${word === "mobilité" ? "faite" : "fait"}`;
}

/* ---------- Temps actif (EQ-17) ---------- */

/** Plus de 20 min entre deux séries notées : c'est une pause, seules 20 min comptent (plus une série chronométrée). */
export const PAUSE_MS = 20 * 60000;
/**
 * Plus d'une heure sans rien noter avant « Terminer » ou « Arrêter » : la séance était finie depuis sa dernière série
 * (oubliée ouverte). En deçà, ce temps compte (marche finale, bloc sans série à noter, écran de fin).
 */
export const TAIL_MS = 60 * 60000;
/** Dernière action d'une séance (début ou dernière série notée). @param {SessionLog} log */
export function lastActivity(log) {
  let t = log && isNum(log.startedAt) ? log.startedAt : 0;
  for (const s of setsOf(log)) if (s && isNum(s.at) && s.at > t) t = s.at;
  return t;
}
/**
 * Temps actif d'une séance jusqu'à `until` (ms) : entre deux actions (début, séries notées), 20 min au plus comptent
 * (plus la durée d'une série chronométrée qui finit l'intervalle) ; au-delà, c'est une pause. Une séance quittée le
 * matin et reprise le soir ne dure pas toute la journée. Le temps après la dernière action compte jusqu'à `until`,
 * au plus `tailCap` s'il est donné (chrono d'une séance en cours : `PAUSE_MS`).
 * @param {SessionLog} log @param {number} [until]  fin : la fin notée de la séance, sinon maintenant
 * @param {number} [tailCap]
 */
export function activeMs(log, until, tailCap) {
  if (!log || !isNum(log.startedAt)) return 0;
  const sets = setsOf(log).filter(x => x && isNum(x.at)).slice().sort((a, b) => a.at - b.at);
  let t = log.startedAt, total = 0;
  for (const x of sets) {
    if (x.at > t) total += Math.min(x.at - t, PAUSE_MS + (isNum(x.sec) ? x.sec * 1000 : 0));
    t = Math.max(t, x.at);
  }
  const end = isNum(until) ? until : isNum(log.endedAt) ? log.endedAt : t;
  if (end > t) total += isNum(tailCap) ? Math.min(end - t, tailCap) : end - t;
  return total;
}
/**
 * Fin d'une séance terminée ou arrêtée à `now` : maintenant, ou sa dernière série si rien n'a été noté depuis plus
 * d'une heure (une séance oubliée ouverte ne finit pas à l'heure où l'élève revient).
 * @param {SessionLog} log @param {number} now
 */
export function activityEnd(log, now) {
  const start = log && isNum(log.startedAt) ? log.startedAt : now;
  const last = lastActivity(log);
  if (setsOf(log).length && now - last > TAIL_MS) return Math.max(last, start);
  return Math.max(now, start);
}
/**
 * Durée d'une séance en minutes (temps actif, au moins 1) : celle notée à sa fin, sinon celle qu'elle aurait si elle
 * finissait à `now`. null si elle n'a pas de début, ou si elle a été notée après coup ou par le coach (`timeKnown`) : sa durée n'est pas connue.
 * Arrêtée net (`stopReason` : douleur forte, signe grave), `endedAt` dit QUAND, pas combien de temps : quittée le matin après une
 * série et arrêtée le soir, elle ne dure pas neuf heures (E5-08), et sans aucune série on ne sait pas.
 * @param {SessionLog} log @param {number} [now]
 */
export function activeMinutes(log, now) {
  if (!log || !isNum(log.startedAt) || !timeKnown(log)) return null;
  const cut = !!log.stopReason && isNum(log.endedAt);
  if (cut && !setsOf(log).length && /** @type {number} */ (log.endedAt) - log.startedAt > TAIL_MS) return null;
  const end = isNum(log.endedAt) && !cut ? log.endedAt : activityEnd(log, isNum(log.endedAt) ? log.endedAt : isNum(now) ? now : lastActivity(log));
  return Math.max(1, Math.round(activeMs(log, end) / 60000));
}

/* ---------- Matériel de l'élève (EQ-06, EQ-07, ED-12) ---------- */

const GEAR_IDS = new Set(EQUIPMENT.map(e => e.id));
/** Matériel noté pour l'élève (ids connus), ou null s'il n'a jamais été dit. @param {Client|null|undefined} client */
export function equipmentOf(client) {
  const eq = client && Array.isArray(client.equipment) ? client.equipment : null;
  return eq ? eq.filter(x => typeof x === "string" && GEAR_IDS.has(x)) : null;
}
/** Règle affichée au coach pour un mouvement changé dans une séance légère, à cause d'une gêne sous son seuil (VE-05). */
export const LIGHT_RULE = "Séance légère : aucun exercice ne sollicite une zone douloureuse, même un peu.";
/** Règle affichée au coach pour un exercice sorti d'une séance douce (des montées de genoux, un poids à l'échauffement). */
export const CALM_RULE = "Séance douce : marche et mobilité, sans charge, sans saut ni exercice exigeant.";
/** Règle affichée au coach pour un exercice adapté au matériel de l'élève. */
export const EQUIP_RULE = "Matériel noté par l'élève : variante faisable avec ce qu'il y a sous la main.";
// Le choix d'un remplaçant, une seule règle (swap.js) : jamais une zone à épargner, jamais plus dur, avec le matériel noté.
export { equipmentAlternative, zoneSafeAlternative, alternativeFor, painAlternative } from "./swap.js";

/* ---------- Zones à ménager du profil santé (ED-07) ---------- */

/** Règle affichée au coach pour un exercice adapté à une zone à ménager. */
export const HEALTH_RULE = "Zone à ménager notée dans le profil santé : les exercices qui la sollicitent sont remplacés par une variante qui l'épargne.";
/** Zones à ménager notées pour l'élève (questionnaire santé, Moi › Santé). @param {Client|null|undefined} client */
export function careZonesOf(client) {
  const zs = client && client.health && Array.isArray(client.health.zones) ? client.health.zones : [];
  return [...new Set(zs.map(z => z && z.zone).filter(isCareZone))];
}
/* ---------- Séance express (EQ-07) ---------- */

/** Exercices principaux d'une séance express (la mobilité ne compte pas). */
export const EXPRESS_EXERCISES = 3;
/** Durée d'une séance courte (express, version découverte), en minutes : ce qu'elle annonce partout, et ce qu'elle dure. */
const SHORT_MIN = 20;
/**
 * Échauffement ajouté à une séance express si la séance n'a pas de bloc de mobilité, sans rien sur une zone à épargner.
 * @param {readonly string[]} avoid
 */
function expressWarmup(avoid) {
  const free = (/** @type {string[]} */ zones) => !zones.some(z => avoid.includes(z));
  const parts = [free(zonesOf("marche")) && "marche sur place", free(["epaule"]) && "cercles des bras", free(["hanche"]) && "cercles des hanches"].filter(Boolean);
  return `5 min pour te dérouiller : ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, puis ${parts[parts.length - 1]}` : parts[0] || "respiration lente et petits mouvements"}, tranquillement.`;
}

/** Un effort nommé dans une consigne écrite (« Échauffement : 5 min de vélo ») : le mot, l'exercice. @type {readonly [RegExp, string, string][]} */
const MENTIONS = [[/v[ée]lo/i, "velo", "vélo"], [/rameur/i, "rameur", "rameur"], [/\b(?:course|courir|footing|jogging)\b/i, "course", "course"],
  [/corde à sauter/i, "corde-a-sauter", "corde à sauter"], [/elliptique/i, "elliptique", "elliptique"], [/escaliers?/i, "stepper", "escaliers"], [/\bmarche\b/i, "marche", "marche"]];
/**
 * Consigne écrite du programme qui demande un effort sur une zone à épargner aujourd'hui, ou un appareil que l'élève n'a pas
 * (« 5 min de vélo ») : la consigne reste, et la séance dit quoi faire à la place.
 * @param {string} text @param {readonly {zone:string}[]} spare @param {string[]|null} kit
 */
function sparedText(text, spare, kit) {
  const zones = spare.map(p => p.zone);
  const said = MENTIONS.filter(([re]) => re.test(text));
  const no = said.filter(([, id]) => zonesOf(id).some(z => zones.includes(z))), none = said.filter(([, id]) => !!kit && !isFeasible(id, kit));
  if (!no.length && !none.length) return text;
  const hurt = spare.filter(p => no.some(([, id]) => zonesOf(id).includes(p.zone)));
  const p = lightParts(zones);
  const instead = p.walk ? "marche tranquillement" : p.bike && (!kit || kit.includes("velo")) ? "un peu de vélo tranquille" : "quelques mouvements de mobilité";
  return `${text}\n\n${no.length ? `Pas de ${no.map(m => m[2]).join(" ni de ")} aujourd'hui, pour ménager ${zonesTon(hurt)}` : `Pas de ${none.map(m => m[2]).join(" ni de ")} sous la main`} : ${instead} à la place.`;
}

/** Zones sollicitées par un exercice. @param {string|undefined} exId */
export const zonesOf = exId => { const e = getExercise(exId); return e ? e.zones : []; };

/**
 * Un bloc au chrono (AMRAP, « Chaque minute », intervalles) peut-il tenir lieu d'exercices dans la version courte ? Faute de temps
 * (`asked`), oui : quand il ouvre la séance, il en est le cœur, et « Intervalles » en version courte n'est pas la marche de la fin.
 * Après une pause ou pour une première séance, non (on reprend en douceur), sauf s'il n'y a rien d'autre à faire.
 * @param {Session|null|undefined} session @param {boolean} asked
 */
const timedOk = (session, asked) => asked || !((session && session.blocks) || []).some(b => !!b && COUNTED.has(b.type) && (b.items || []).length > 0);
/** Les blocs qui se comptent en séries. */
const COUNTED = new Set(["series", "superset", "circuit"]);
/**
 * Ce qu'une séance courte garde d'un bloc : « warm » (le premier bloc de mobilité, l'échauffement), « some » (ses premiers exercices,
 * tant qu'il reste de la place), « whole » (un bloc au chrono qui ouvre la séance, entier, `shortBlock` : la séance est faite), "" (rien).
 * @param {Block} b @param {{ warm: boolean, budget: number, timed: boolean }} s
 */
const shortPart = (b, { warm, budget, timed }) => (b.type === "mobilite" ? (warm ? "" : "warm") : budget <= 0 ? "" : COUNTED.has(b.type) ? "some" : timed && budget === EXPRESS_EXERCISES && TIMED.has(b.type) ? "whole" : "");
/**
 * Lignes de la séance que le plan du jour garde : toutes, ou pour une séance courte (express, version découverte, version courte)
 * l'échauffement et les `EXPRESS_EXERCISES` premiers exercices des blocs de séries, ou son bloc au chrono (sans compter un
 * exercice qui serait retiré, comme `buildPlan`).
 * @param {Session} session @param {boolean} short @param {boolean} timed `timedOk` @returns {Item[]}
 */
function keptItems(session, short, timed) {
  /** @type {Item[]} */
  const out = [];
  let budget = short ? EXPRESS_EXERCISES : Infinity, warm = false;
  for (const b of session.blocks || []) {
    if (!b) continue;
    const part = short ? shortPart(b, { warm, budget, timed }) : "some";
    if (!part) continue;
    if (part === "warm") warm = true;
    for (const it of b.items || []) {
      if (!it || typeof it.id !== "string") continue;
      if (budget <= 0 && part === "some") break;
      out.push(it);
      if (part === "some") budget--;
    }
    if (part === "whole") budget = 0;
  }
  return out;
}

/**
 * Semaine allégée approuvée par le coach pour la semaine de ce jour ?
 * @param {Decision[]|null|undefined} decisions @param {string} clientId @param {string} date
 */
export function isDeloadWeek(decisions, clientId, date) {
  if (!Array.isArray(decisions)) return false;
  let week = ""; // lundi de la semaine, calculé seulement s'il y a une semaine allégée approuvée pour l'élève
  for (const d of decisions) {
    if (!d || d.clientId !== clientId || d.kind !== "semaine_allegee" || d.status !== "approuvee" || !d.data) continue;
    if (!week) week = kn(mondayDn(dn(date)));
    if (d.data.week === week) return true;
  }
  return false;
}

/** Nombre de séries prévues pour un exercice dans son bloc. @param {Block} b @param {Item} it */
function plannedSets(b, it) {
  const n = (/** @type {unknown} */ v) => (isNum(v) && v >= 1 ? Math.round(v) : 0);
  switch (b.type) {
    case "superset": case "circuit": return n(b.rounds) || n(it.sets) || 3;
    case "intervalles": return n(b.rounds) || n(it.sets) || 6;
    case "emom": return b.minutes ? Math.max(1, Math.floor(b.minutes / Math.max(1, (b.items || []).length))) : n(it.sets) || 10;
    case "amrap": return 0;
    case "mobilite": return n(it.sets) || n(b.rounds) || 1;
    default: return n(it.sets) || 1;
  }
}

/** Blocs enchaînés (tours ou minutes en commun) : leurs séries et leur repos restent ceux du bloc. */
const CHAINED = new Set(["superset", "circuit", "emom", "amrap"]);
/**
 * Prescription d'un exercice de remplacement (S-P2-9). Même mesure et même famille (mobilité ou non) : celle de l'exercice
 * prévu, sans sa charge ni sa consigne écrite. Sinon, le même temps d'effort, dans la mesure du nouvel exercice (`doseFor`,
 * dose.js : 6 × 200 m de rameur → 6 × 55 s de vélo, 8 burpees → 30 s de marche rapide, jamais 20 min, ELV-01) ; une mobilité
 * a la sienne. Le nombre de séries du coach est gardé ; une mobilité qui remplace un exercice d'une autre famille : 2 séries
 * et 30 s de repos au plus, hors bloc enchaîné (superset, circuit, EMOM, AMRAP).
 * @param {Item} it  exercice prévu @param {Exercise} ex  exercice de remplacement @param {Block} b  son bloc
 * @returns {Item}
 */
export function replacementItem(it, ex, b) {
  const dose = doseFor(it, ex, b.type);
  if (!dose) {
    /** @type {Item} */
    const same = { ...it, exerciseId: ex.id, name: ex.name };
    delete same.kg; delete same.pct; delete same.note; delete same.videoUrl; delete same.sourceText;
    return same;
  }
  const mob = ex.region === "mobilite", soft = mob && !CHAINED.has(b.type);
  /** @type {Item} */
  const out = { id: it.id, exerciseId: ex.id, name: ex.name };
  if (dose.reps) out.reps = dose.reps;
  if (isNum(dose.sec)) out.sec = dose.sec;
  if (isNum(dose.m)) out.m = dose.m;
  const sets = isNum(it.sets) && it.sets >= 1 && !dose.split ? Math.round(it.sets) : dose.sets;
  if (isNum(sets)) out.sets = soft ? Math.min(sets, 2) : sets;
  const rest = isNum(it.restSec) ? it.restSec : isNum(b.restSec) ? b.restSec : dose.split ? dose.restSec : undefined;
  if (isNum(rest)) out.restSec = soft ? Math.min(rest, 30) : rest;
  if (isNum(it.rir) && !mob) out.rir = it.rir;
  if (Array.isArray(it.alternatives)) out.alternatives = it.alternatives;
  return out;
}

/** Les blocs vraiment faits aujourd'hui, écrits comme ceux d'un programme : pour leur durée (`builtMinutes`). @param {PlanBlock[]} blocks @param {Map<PlanItem, Item>} followed @returns {Block[]} */
const builtBlocks = (blocks, followed) => blocks.map(b => /** @type {Block} */ (/** @type {unknown} */ ({
  ...b, items: b.items.map(it => ({ ...followed.get(it), sets: it.sets.length })),
})));

/**
 * Les tours et les minutes d'un bloc, tels qu'ils se feront : une série de moins, c'est un tour de moins (« Circuit · 2 tours »,
 * jamais « 4 tours » au-dessus d'une séance qui en compte deux) ; un exercice retiré d'un bloc « Chaque minute », ses minutes
 * en moins. @param {PlanBlock} pb @param {Block} b le bloc du programme
 */
function realCounts(pb, b) {
  if (!pb.items.length) return;
  if (isNum(pb.rounds) && b.type !== "amrap" && b.type !== "mobilite") pb.rounds = Math.max(...pb.items.map(x => x.sets.length)) || pb.rounds;
  if (b.type !== "emom" || !isNum(pb.minutes)) return;
  const n = Math.max(1, (b.items || []).length), all = pb.items.reduce((t, x) => t + x.sets.length, 0);
  if (all && all < Math.max(1, Math.floor(pb.minutes / n)) * n) pb.minutes = all;
}

/** La semaine allégée se dit une fois : elle retient déjà la hausse, ou elle s'ajoute à la raison du jour. @param {string} why */
const deloadWhy = why => (/^Semaine allégée/.test(why) ? "Semaine allégée : charges −10 %, pas de hausse." : `${why.replace(/\.$/, "")}. Semaine allégée : charges −10 %.`);

/**
 * La séance a perdu la moitié de ses exercices ou plus (matériel, zones à ménager), ou ils sont devenus de la mobilité :
 * elle le dit, jamais une séance presque vide sans un mot (VE-15). null : elle reste une vraie séance.
 * @param {Session} session @param {Item[]} planned exercices prévus aujourd'hui (`keptItems`) @param {PlanBlock[]} blocks
 * @param {TodayPlan["removed"]} removed @returns {Thin|null}
 */
function thinWhy(session, planned, blocks, removed) {
  const mobility = (/** @type {string|undefined} */ id) => { const e = getExercise(id); return !!e && e.region === "mobilite"; };
  const work = new Set((session.blocks || []).filter(b => b && !isWarmBlock(b.type)).flatMap(b => (b.items || []).filter(it => it && !mobility(it.exerciseId)).map(it => it.id)));
  const of = planned.filter(it => work.has(it.id)).length;
  const items = blocks.filter(b => !isWarmBlock(b.type)).flatMap(b => b.items);
  const left = items.filter(it => !mobility(it.exerciseId)).length;
  if (!of || left > of / 2) return null;
  const soft = items.filter(it => it.sub && mobility(it.exerciseId));
  const gear = removed.some(r => r.rule === EQUIP_RULE), care = soft.length > 0 || removed.some(r => r.rule !== EQUIP_RULE);
  if (!gear && !care) return null; // la séance est écrite comme ça
  const head = gear ? `Avec ton matériel${care ? ", et pour te ménager" : ""}` : "Pour te ménager";
  const rest = left ? `il reste ${plural(left, "exercice")} sur ${of} dans cette séance${soft.length ? `, et ${plural(soft.length, "mouvement")} de mobilité douce` : ""}`
    : soft.length ? "cette séance devient de la mobilité douce" : "aucun exercice de cette séance n'est possible aujourd'hui";
  return { left, of, why: `${head}, ${rest}.` };
}

/** Raison d'un mode choisi à la main ; une séance légère dit aussi ce qu'elle ménage (VE-05). @param {Mode} m @param {readonly {zone:string}[]} sore */
const chosenWhy = (m, sore) => {
  return `Séance ${m === "prudente" ? "prudente" : m === "legere" ? "légère" : "normale"}, comme tu l'as choisi${m === "legere" ? lightSpares(sore).tail : ""}.`;
};

/**
 * Séance du jour, chiffrée.
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} rules @param {number} now
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean, fresh?:boolean, short?:boolean }} [opts]
 *   coachName : prénom du coach pour les textes ; solo : mode sans coach, aucun texte ne parle d'un coach ; fresh : une
 *   nouvelle séance, qui ne reprend rien d'une séance déjà faite aujourd'hui (remplacements, mode, séries).
 * @returns {TodayPlan}
 */
export function todayPlan(client, program, days, rules, now, opts = {}) {
  return copyPlan(sharedPlan(client, program, days, rules, now, opts));
}

/**
 * Même chose que `todayPlan`, sans copie : réservé au moteur, qui ne modifie jamais la séance reçue.
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} rules @param {number} now
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean, fresh?:boolean, short?:boolean }} [opts]
 * @returns {TodayPlan}
 */
export function sharedPlan(client, program, days, rules, now, opts = {}) {
  const R = normRules(rules);
  // Mémo : mêmes objets (élève, programme, journal, décisions), même jour et mêmes options → même séance.
  const memo = days && typeof days === "object" ? planMemoOf(days) : null;
  const today = todayOf(client, now);
  // Séance d'hier encore en cours (moins de 12 h) : elle passe avant celle du jour, et entre dans la clé du mémo.
  const carried = days && typeof days === "object" && !openLog(days[today]) ? carriedLog(days, today, now) : null;
  const key = `${client && client.id}|${today}|${rulesKey(R)}|${opts.sessionId || ""}|${opts.mode || ""}|${opts.coachName || ""}|${opts.solo ? 1 : 0}|${opts.fresh ? 1 : 0}|${opts.short ? 1 : 0}|${carried ? carried.log.id : ""}`;
  const hit = memo && memo.get(key);
  if (hit && hit.client === client && hit.program === (program || null) && hit.decisions === opts.decisions) return hit.plan;
  const plan = buildPlan(client, program, days, R, now, opts, carried);
  if (memo) { if (memo.size > 16) memo.clear(); memo.set(key, { client, program: program || null, decisions: opts.decisions, plan }); }
  return plan;
}

/** Durée d'une séance (mémo par objet séance, immuable). @type {WeakMap<object, number>} */
const MINUTES = new WeakMap();
/** @param {Session} s */
function minutesOf(s) {
  let m = MINUTES.get(s);
  if (m === undefined) { m = sessionMinutes(s); MINUTES.set(s, m); }
  return m;
}

/** @type {WeakMap<object, Map<string, {client:Client, program:Program|null, decisions:any, plan:TodayPlan}>>} */
const PLAN_MEMO = new WeakMap();
/** @param {object} days */
function planMemoOf(days) {
  let m = PLAN_MEMO.get(days);
  if (!m) { m = new Map(); PLAN_MEMO.set(days, m); }
  return m;
}
/** Copie : l'appelant peut modifier la séance reçue sans toucher au mémo. @param {TodayPlan} p @returns {TodayPlan} */
function copyPlan(p) {
  /** @type {Map<PlanItem, PlanItem>} */
  const map = new Map();
  const ci = (/** @type {PlanItem} */ it) => { let c = map.get(it); if (!c) { c = { ...it, sets: it.sets.map(s => ({ ...s })) }; map.set(it, c); } return c; };
  return {
    ...p, blocks: p.blocks.map(b => ({ ...b, items: b.items.map(ci) })), items: p.items.map(ci),
    substitutions: p.substitutions.map(s => ({ ...s })), removed: p.removed.map(r => ({ ...r })),
    ...(p.pains ? { pains: p.pains.map(x => ({ ...x })) } : {}), ...(p.ask ? { ask: p.ask.map(x => ({ ...x })) } : {}), ...(p.exam ? { exam: p.exam.map(x => ({ ...x })) } : {}),
    ...(p.thin ? { thin: { ...p.thin } } : {}), ...(p.unsure ? { unsure: p.unsure.slice() } : {}),
  };
}

/**
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} R @param {number} now
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean, fresh?:boolean, short?:boolean }} opts
 * @param {{date:string, log:SessionLog}|null} [carried]  séance commencée hier, encore en cours (moins de 12 h)
 * @returns {TodayPlan}
 */
function buildPlan(client, program, days, R, now, opts, carried) {
  const D = days || {};
  const ag = opts.agenda || agenda(client, program, D, R, now, { decisions: opts.decisions, coachName: opts.coachName, solo: opts.solo });
  const today = ag.date;
  const day = D[today];
  const open = openLog(day) || (carried ? carried.log : null);
  // La séance et sa forme du jour vont ensemble : celle d'hier si la séance a commencé hier.
  const logDay = !openLog(day) && carried ? D[carried.date] : day;
  // Nouvelle séance (`fresh`) : elle part de zéro, même si c'est la même séance qu'une déjà faite aujourd'hui.
  let doneLog = open || opts.fresh ? null : visitsOf(day).find(l => l.status === "faite" || (l.status === "abandonnee" && setsOf(l).length > 0)) || null;
  // Deuxième séance de la journée (K10) : une autre séance choisie ne reprend rien de celle déjà faite.
  if (doneLog && opts.sessionId && opts.sessionId !== doneLog.sessionId) doneLog = null;
  const log = open || doneLog;
  const readiness = logDay && logDay.readiness ? logDay.readiness : null;
  const sick = !!(logDay && logDay.sick);
  // Prénom du coach ; « ton coach » s'il est inconnu ; null en solo (textes sans coach).
  const coach = opts.solo ? null : opts.coachName || "ton coach";
  /** @type {Session|null} */
  let session = null;
  // Programme changé pendant la séance : elle garde le contenu qu'elle avait au départ (`log.session`).
  if (log && log.session && (!opts.sessionId || opts.sessionId === log.sessionId)) session = log.session;
  else if (opts.sessionId) session = sessionOf(program, opts.sessionId);
  else if (log) session = sessionOf(program, log.sessionId);
  else if (ag.today.kind === "seance" && ag.today.sessionId) session = sessionOf(program, ag.today.sessionId);
  // Séance express : celle proposée par l'agenda, et une fois commencée, celle notée dans son journal (elle reste
  // express jusqu'au bout : jamais 20 min annoncées puis la séance entière).
  // `asked` : l'élève l'a voulue courte, faute de temps (`shortVersion`), pour n'importe quelle séance.
  const planned20 = !opts.sessionId && !!ag.today.express, asked = log ? !!log.short : !!opts.short && !planned20;
  const express = log ? !!log.express : asked || planned20;
  // Exercices que la séance garde aujourd'hui (tous, ou ceux de la version courte), et zones qu'ils sollicitent : la séance
  // est jugée telle qu'elle sera faite (VE-03), aucun remplaçant n'ajoutant une zone douloureuse.
  const timed = timedOk(session, asked);
  const kept = session ? keptItems(session, express, timed) : [];
  const zonesUsed = new Set();
  for (const it of kept) for (const z of zonesOf(it.exerciseId)) zonesUsed.add(z);
  // Douleurs fortes d'un jour d'avant dont l'élève n'a pas donné de nouvelles (VE-01) : leur zone reste ménagée d'office.
  const on = logDay === day || !carried ? today : carried.date;
  const mute = strongPending(D, on);
  // Des nouvelles, mais personne ne l'a examinée (ELV-08) : la zone reste ménagée aussi. Une séance commencée normale le reste.
  const strong = strongPains(D, on);
  const exam = /** @type {Exam[]} */ (!strong.length || (log && log.mode === "normale") ? [] : examsOf(strong, [
    ...careZonesOf(client), ...painListOf(readiness).filter(p => isSignal(p, R.painThreshold)).map(p => p.zone)]));
  const ask = exam.length ? [...mute, ...exam] : mute;
  const rm = readinessMode(readiness, R, { sick, zones: [...zonesUsed], ask, today: on });
  // Ce qui fait mal aujourd'hui (VE-04) : au seuil du coach ou au-dessus (`over`), et les gênes en dessous.
  const pains = painListOf(readiness);
  const over = pains.length ? pains.filter(p => isSignal(p, R.painThreshold)) : pains, mild = pains.length ? mildOf(pains, R.painThreshold, [...zonesUsed]).filter(p => !ask.some(a => a.zone === p.zone)) : pains;
  /** @type {Mode} */
  let mode = rm.mode, modeWhy = rm.why;
  // Feu vert d'un médecin attendu (« oui » à l'avis du médecin, à la poitrine ou au malaise, ou signe grave signalé
  // depuis le dernier feu vert : `clearanceWait`) : séance douce, sans choix, tant que le feu vert n'est pas déclaré.
  // Une séance déjà commencée garde son mode ; le repos reste le repos.
  const waitClear = !!clearanceWait(client, D);
  // Grossesse, « autre raison » (ELV-06) : la même séance douce, sans choix, tant que l'élève n'a pas dit en avoir parlé à un
  // professionnel de santé. `wait` : ce que la séance attend, en une phrase ("" : rien).
  const talk = talkPending(client && client.health);
  const wait = waitClear ? CLEARANCE_WAIT : talk.length ? talkWait(talk) : "";
  // Ensuite, une grossesse (ou un accouchement récent) garde une séance prudente, sans ce qui ne va pas avec elle
  // (domain/pregnancy.js). Le coach qui choisit lui-même ses exercices (`coachPlan`) garde la main : sa séance reste telle quelle,
  // sans hausse automatique, et ce que l'app choisit encore (matériel, douleur) reste doux.
  const preg = pregnancyCare(client), lead = !!preg && !opts.solo && !!(client.health && client.health.coachPlan);
  const pregnant = !!preg && !lead;
  // « Je ne sais pas où » (os ou articulation, sans zone choisie, NC-02) : séance prudente, sans exercice exigeant ;
  // une séance légère choisie reste possible, jamais la séance normale.
  const jointNsp = jointWhere(client && client.health) === "nsp";
  let byPain = !!rm.byPain; // la raison vient d'une douleur : refaite plus bas pour une séance courte
  if (log && log.mode) {
    mode = log.mode;
    if (mode !== rm.mode) {
      byPain = mode === "prudente" && pains.length + ask.length > 0;
      modeWhy = byPain ? prudentText(over.length || ask.length ? over : pains, ask, on, undefined, over.length || ask.length ? mild : [])
        : mode === "legere" && wait ? wait : mode === "prudente" && jointNsp ? jointWhy()
          : mode === "prudente" && pregnant ? pregnancyWhy(preg) : chosenWhy(mode, [...pains, ...ask]);
    }
  }
  else if (wait && rm.mode !== "repos") { mode = "legere"; modeWhy = wait; byPain = false; }
  else if (jointNsp && rm.mode === "normale" && opts.mode !== "legere") { mode = "prudente"; modeWhy = jointWhy(); }
  else if (pregnant && rm.mode === "normale" && opts.mode !== "legere") { mode = "prudente"; modeWhy = pregnancyWhy(preg); }
  else if (opts.mode && ["normale", "prudente", "legere"].includes(opts.mode) && !rm.severe) {
    // « La séance normale quand même » : jamais par-dessus une douleur au seuil ou au-dessus (VE-05), elle devient prudente.
    const wanted = opts.mode === "normale" && rm.firm && rm.mode !== "normale" ? "prudente" : opts.mode;
    if (wanted !== rm.mode) {
      byPain = wanted === "prudente" && over.length + ask.length > 0;
      modeWhy = byPain ? prudentText(over, ask, on, undefined, mild) : chosenWhy(wanted, [...pains, ...ask]);
    }
    mode = wanted;
  }
  if (!log && jointNsp && mode === "normale") { mode = "prudente"; modeWhy = jointWhy(); byPain = false; } // même choisie
  if (!log && pregnant && mode === "normale") { mode = "prudente"; modeWhy = pregnancyWhy(preg); byPain = false; }
  // Son cycle (domain/cycle-day.js) : ce que l'élève RESSENT aujourd'hui allège la séance, jamais le calendrier. Jamais par-dessus une douleur,
  // une santé qui attend un avis ou une grossesse : le plus protecteur l'emporte. « Garder la séance normale » : rien ne change, ni la
  // séance ni ses exercices. Une séance commencée garde son mode (`logCycle` l'adapte en route).
  const keepsAll = (log ? log.mode : opts.mode) === "normale", ease = keepsAll ? null : easeFor(client, logDay);
  let cycled = false;
  if (ease && !log && !opts.mode && !wait && mode !== "repos") {
    if (ease.level === 2 && mode !== "legere") { mode = "legere"; cycled = true; modeWhy = cycleWhy(ease, { spared: lightSpares([...pains, ...ask]).said }); byPain = false; }
    else if (ease.level === 1 && mode === "normale") { mode = "prudente"; cycled = true; modeWhy = cycleWhy(ease); }
    else if (ease.level < 2 && mode === "normale" && !pains.length && !ask.length) modeWhy = cycleWhy(ease);
    else if (mode === "prudente" && byPain) modeWhy += cycleTail(ease);
  } else if (ease && log && ease.level && rm.mode === "normale" && !pregnant && !jointNsp && !wait && mode !== "normale") {
    cycled = true; modeWhy = cycleWhy({ ...ease, level: mode === "legere" ? 2 : 1 }); // allégée en route : elle dit ce qu'elle est, pas ce que la suivante serait
  }
  const guard = guardOf({ pregnant: !!preg, mode, lead, novice: client.level === "essentiel", ease }); // ce qu'aucun remplacement ne choisit aujourd'hui
  // Prudente pour sa santé seulement, tant que ça dure : une charge que le coach a réglée en le sachant vaut (`careHold`).
  const careOnly = (pregnant && modeWhy === pregnancyWhy(preg)) || (jointNsp && modeWhy === jointWhy());
  // Reprise après une coupure (deux semaines ou plus sans séance d'entraînement) : la première semaine est prudente, une
  // série de moins et des objectifs plus légers (engine/reprise.js). Une séance commencée garde la sienne.
  const reprise = log ? log.reprise || null : session && R.reprise !== "meme" ? repriseOf(D, today) : null;
  if (reprise && !log && mode === "normale" && !opts.mode) { mode = "prudente"; modeWhy = repriseWhy(reprise); }
  else if (reprise && log && mode === "prudente" && rm.mode === "normale" && !cycled) modeWhy = repriseWhy(reprise);
  const zonesIn = (/** @type {{zone:string}[]} */ l) => [...new Set(l.map(p => p.zone))].filter(z => !isHeadZone(z));
  // Zones que rien ne sollicite aujourd'hui, quel que soit le mode (VE-03, VE-05) : l'exercice est remplacé, sinon retiré.
  // En séance légère, une simple gêne compte aussi. `sore` : les gênes sous le seuil, évitées à choix égal.
  const spare = mode === "legere" ? [...pains, ...ask] : [...over, ...ask];
  const spareZones = zonesIn(spare);
  const painZones = zonesIn(pains);
  // Séance douce en attendant un médecin : ce qui fait mal y est ménagé aussi, et ça se dit (VE-05).
  if (wait && modeWhy === wait && spareZones.length) modeWhy = `${wait}${lightSpares(spare).said}`;
  const deload = isDeloadWeek(opts.decisions, client.id, today);
  // Une séance légère (ou le repos) reste ce qu'elle est : l'express ne s'y ajoute pas.
  const short = express && mode !== "legere" && mode !== "repos";
  /** @type {PlanBlock[]} */
  const blocks = [];
  /** @type {TodayPlan["substitutions"]} */
  const substitutions = [];
  /** @type {TodayPlan["removed"]} */
  const removed = [];
  const logSubs = log && Array.isArray(log.subs) ? log.subs : [];
  const logSets = log ? setsOf(log) : [];
  /** Lignes déjà commencées, et l'exercice de leur dernière série. @type {Map<string, string|undefined>} */
  const noted = new Map();
  for (const x of logSets) if (x) noted.set(x.itemId, x.exerciseId);
  // Exercices déjà au programme de la séance : un remplacement évite de les doubler. Séance courte (express, version
  // découverte) : seulement ceux qu'elle garde aujourd'hui, pas ceux laissés de côté (EN-11 : le pont fessier, gardé
  // pour la séance entière, peut remplacer le squat goblet de la version découverte).
  const taken = new Set();
  const planned = short === express ? kept : session ? keptItems(session, short, timed) : [];
  for (const it of planned) if (it.exerciseId) taken.add(it.exerciseId);
  for (const s of logSubs) if (s && s.to) taken.add(s.to);
  // Remplaçants placés dans le plan du jour (séance courte : une ligne de plus, venue après un retrait, ne double jamais
  // un remplaçant déjà choisi).
  const subbed = new Set();
  // Matériel noté par l'élève : un exercice impossible avec ce qu'il a est remplacé d'office par une variante faisable.
  const kit = equipmentOf(client);
  // Zones à ménager du profil santé (ED-07) : avant de commencer, un exercice qui en sollicite une est remplacé d'office
  // par une variante qui l'épargne, et aucun remplacement (douleur, matériel) n'en choisit un qui la sollicite.
  const care = careZonesOf(client);
  // Débutant (Essentiel) dont le matériel n'est pas connu : un remplaçant sans matériel d'abord (EN-11).
  const bare = client.level === "essentiel" && !kit;
  // Tout remplaçant (douleur, zone à ménager, matériel) épargne à la fois les zones douloureuses du jour et les zones à
  // ménager : jamais un exercice qui charge le genou douloureux pour ménager le bas du dos, ni faute de matériel (VE-03).
  const avoid = [...new Set([...spareZones, ...care])];
  const sore = painZones.filter(z => !avoid.includes(z));
  /** Remplaçant pour la douleur du jour (voir `painAlternative`). @param {Item} it @param {boolean} gentle @param {Set<string>} tk */
  const painAlt = (it, gentle, tk) => painAlternative(it, avoid, tk, { kit, bare, gentle, sore, ...guard });
  /** Remplaçant pour ce que l'élève ressent de son cycle : jamais un exercice que ce signe écarte (`guard`). @param {Item} it @param {boolean} gentle @param {Set<string>} tk */
  const easeAlt = (it, gentle, tk) => zoneSafeAlternative(it, ease && ease.back ? [...avoid, "bas_dos"] : avoid, kit, tk, { bare, gentle, sore, ...guard });
  // Séance pas encore commencée, avec une zone à ménager ou une douleur : les exercices choisissent leur variante avant
  // l'échauffement, qui prend ce qui reste (le pont fessier va à l'exercice principal, pas au dérouillage, EN-11). Mêmes
  // règles que plus bas (douleur du jour, puis zone à ménager), et le même ordre qu'une douleur dite en route (`spareOpen`).
  /** @type {Map<string, ReturnType<typeof zoneSafeAlternative>>} */
  const chosen = new Map();
  if (!log && session && mode !== "repos" && (avoid.length || pregnant || easeBars(ease))) {
    const mob = new Set((session.blocks || []).flatMap(b => (b && b.type === "mobilite" ? b.items || [] : []).map(it => it && it.id)));
    const t = new Set(taken);
    for (const it of [...planned.filter(x => !mob.has(x.id)), ...planned.filter(x => mob.has(x.id))]) {
      const z = zonesOf(it.exerciseId);
      const gentle = mob.has(it.id);
      /** @type {ReturnType<typeof zoneSafeAlternative>} */
      let alt;
      if (z.some(x => spareZones.includes(x))) alt = painAlt(it, gentle, t);
      else if (z.some(x => care.includes(x)) || (pregnant && pregnancyAvoids({ id: it.exerciseId || "" }))) alt = zoneSafeAlternative(it, avoid, kit, t, { bare, gentle, sore, ...guard });
      else if (cycleBar(getExercise(it.exerciseId), ease)) alt = easeAlt(it, gentle, t);
      else continue;
      chosen.set(it.id, alt);
      if (alt) t.add(alt.ex.id);
    }
  }
  /** Variante choisie d'avance, si elle est encore libre. @param {string} id */
  const preChosen = id => { const a = chosen.get(id); return a && !taken.has(a.ex.id) ? a : null; };
  // Express (reprise après une pause) : la mobilité du début est gardée (5 min pour se dérouiller), puis
  // EXPRESS_EXERCISES exercices principaux, 2 séries chacun ; ou le bloc au chrono qui ouvre la séance (`shortPart`).
  let budget = short ? EXPRESS_EXERCISES : Infinity;
  let warm = false;
  // Exercices remplacés, et retirés, pour ce qui fait mal : la phrase du mode ne dit « remplacés » que si c'est vrai.
  let swapped = 0, cut = 0;
  /** La prescription suivie sur chaque ligne du plan (celle du remplaçant s'il y en a un). @type {Map<PlanItem, Item>} */
  const followed = new Map();
  if (session && mode !== "repos") {
    for (const written of session.blocks || []) {
      if (!written) continue;
      const part = short ? shortPart(written, { warm, budget, timed }) : "some", warmup = part === "warm", whole = part === "whole";
      if (!part) continue;
      if (warmup) warm = true;
      if (mode === "legere" && written.type !== "mobilite") continue;
      // Grossesse, ou séance prudente (douleur, fatigue, reprise) : des tours à son rythme, jamais « le plus de tours possible ». Un
      // bloc déjà commencé garde sa forme : ses tours notés s'y lisent.
      const unhurried = pregnant || (mode === "prudente" && !(written.items || []).some(it => it && noted.has(it.id)));
      const core = whole ? shortBlock(written) : written, b = unhurried ? calmBlock(core) : core;
      /** @type {PlanBlock} */
      const pb = { id: b.id, type: b.type, items: [] };
      if (warmup) pb.warmup = true;
      if (isNum(b.rounds)) pb.rounds = b.rounds;
      if (isNum(b.minutes)) pb.minutes = b.minutes;
      if (isNum(b.restSec)) pb.restSec = b.restSec;
      if (b.text) pb.text = b.type === "texte" && (spareZones.length || care.length || kit) ? sparedText(b.text, [...spare, ...care.map(zone => ({ zone }))], kit) : b.text;
      for (const it of b.items || []) {
        if (!it || typeof it.id !== "string") continue;
        if (budget <= 0 && part === "some") break;
        let exId = it.exerciseId, name = it.name || "Exercice";
        /** @type {PlanItem["sub"]} */
        let sub;
        const ls = logSubs.find(s => s && s.itemId === it.id);
        if (short && !warmup && !ls && exId && subbed.has(exId)) continue; // déjà dans la séance du jour, comme remplaçant
        if (ls) {
          if (!ls.to) { removed.push({ itemId: it.id, name, why: ls.why || "Retiré pour aujourd'hui." }); continue; }
          const e = getExercise(ls.to);
          sub = { from: ls.from || exId || "", fromName: name, to: ls.to, toName: e ? e.name : ls.to, why: ls.why || "Exercice remplacé." };
        } else if (open && noted.has(it.id) && noted.get(it.id) !== exId) {
          // Séries notées sur un autre exercice, sans remplacement écrit (échauffement repris après une douleur) : c'est lui.
          const e = getExercise(noted.get(it.id));
          if (e) sub = { from: exId || "", fromName: name, to: e.id, toName: e.name, why: `Fait à la place ${deEx(name)}.` };
        } else if (spareZones.length && (!log || open) && !noted.has(it.id) && zonesOf(exId).some(z => spareZones.includes(z))) {
          // Un exercice déjà commencé (séries notées) reste tel qu'il a été fait : seul ce qui vient est remplacé. Pendant la
          // séance, une douleur dite en route écrit ses remplacements dans le journal (`log.subs` ; `hurt`, commands.js).
          const p = /** @type {{zone:string, date?:string, exam?:boolean}} */ (spare.find(x => zonesOf(exId).includes(x.zone)));
          const alt = preChosen(it.id) || painAlt(it, b.type === "mobilite", taken);
          // Une simple gêne n'arrête un mouvement que dans une séance légère : la règle le dit au coach (`LIGHT_RULE`).
          const rule = !p.date && !over.some(x => x.zone === p.zone) ? { rule: LIGHT_RULE } : {};
          if (!alt) { cut++; removed.push({ itemId: it.id, name, why: `Retiré aujourd'hui : ${name} sollicite ${zoneLe(p.zone)}, et rien d'assez doux ne le remplace.`, ...rule }); continue; }
          swapped++;
          const why = p.date ? `${zoneLabel(p.zone)} à ménager en attendant ${p.exam ? "un avis médical" : "de tes nouvelles"}` : `Douleur ${zoneAu(p.zone)}`;
          sub = { from: exId || "", fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `${why} : exercice remplacé${alt.byCoach ? "" : " par l'app"}, ${name} → ${alt.ex.name}${alt.soft ? " (mobilité douce)" : alt.byCoach ? (coach ? `, l'alternative prévue par ${coach}` : ", l'alternative prévue dans ton programme") : ""}.`, ...rule };
        } else if (care.length && !log && exId && zonesOf(exId).some(z => care.includes(z))) {
          // Zone à ménager : la variante qui l'épargne, d'office, avant de commencer (notée dans le journal au départ).
          const zone = /** @type {string} */ (zonesOf(exId).find(z => care.includes(z)));
          const alt = preChosen(it.id) || zoneSafeAlternative(it, avoid, kit, taken, { bare, gentle: b.type === "mobilite", sore, ...guard });
          if (!alt) { removed.push({ itemId: it.id, name, why: `Retiré : ${name} sollicite ${zoneLe(zone)}, une zone à ménager, et aucune variante ne l'épargne.`, rule: HEALTH_RULE }); continue; }
          sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, rule: HEALTH_RULE,
            why: alt.byCoach && !alt.soft ? `${zoneLabel(zone)} à ménager : ${name} → ${alt.ex.name}, l'alternative prévue ${coach ? `par ${coach}` : "dans ton programme"}.`
              : `Remplacé par l'app pour ménager ${zoneTon(zone)} : ${name} → ${alt.ex.name}${alt.soft ? " (mobilité douce)" : ""}.` };
        } else if (pregnant && !log && exId && getExercise(exId) && pregnancyAvoids({ id: exId })) {
          // Grossesse ou accouchement récent : un exercice plus doux, d'office, avant de commencer (ELV-06).
          const alt = preChosen(it.id) || zoneSafeAlternative(it, avoid, kit, taken, { bare, gentle: b.type === "mobilite", sore, ...guard });
          if (!alt) { removed.push({ itemId: it.id, name, why: pregnancyGone(name, exId), rule: PREGNANCY_RULE }); continue; }
          sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, why: pregnancySwap(name, alt.ex.name, exId, alt.soft ? " (mobilité douce)" : alt.byCoach && coach ? `, l'alternative prévue par ${coach}` : ""), rule: PREGNANCY_RULE };
        } else if (ease && !log && exId && cycleBar(getExercise(exId), ease)) {
          // Son cycle : ce qui la gênerait aujourd'hui laisse sa place, d'office, avant de commencer.
          const bar = /** @type {import("../domain/cycle-day.js").CycleBar} */ (cycleBar(getExercise(exId), ease));
          const alt = preChosen(it.id) || easeAlt(it, b.type === "mobilite", taken);
          if (!alt) { removed.push({ itemId: it.id, name, why: cycleGone(name, bar), rule: CYCLE_RULE }); continue; }
          sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, why: cycleSwap(name, alt.ex.name, bar, alt.soft ? " (mobilité douce)" : ""), rule: CYCLE_RULE };
        } else if (mode === "legere" && !log && notCalm(exId)) {
          // Séance douce : seule la mobilité du programme y reste, et des montées de genoux ou un poids n'en sont pas.
          const alt = zoneSafeAlternative(it, avoid, kit, taken, { bare, gentle: true, sore, ...guard });
          if (!alt) { removed.push({ itemId: it.id, name, why: `Retiré : ${name} ${isLoaded(exId) ? "se fait avec un poids, et cette séance reste sans charge" : "est exigeant, et cette séance reste douce"}.`, rule: CALM_RULE }); continue; }
          sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `Séance douce : ${name} → ${alt.ex.name}.`, rule: CALM_RULE };
        } else if (jointNsp && !log && exId && isDemanding(/** @type {Exercise} */ (getExercise(exId) || { id: exId }))) {
          // « Je ne sais pas où » : un exercice exigeant (sauts, tractions…) laisse sa place à une variante simple.
          const alt = zoneSafeAlternative(it, avoid, kit, taken, { bare, gentle: true, sore, ...guard });
          if (!alt) { removed.push({ itemId: it.id, name, why: `Retiré : ${name} est exigeant pour les articulations, et aucune variante simple ne le remplace.`, rule: JOINT_RULE }); continue; }
          sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `Os ou articulation : ${name} → ${alt.ex.name}, plus simple pour les articulations.`, rule: JOINT_RULE };
        } else if (kit && !log && exId && getExercise(exId) && !isFeasible(exId, kit)) {
          // Pas le matériel (noté une fois dans « Remplacer ») : la variante faisable, d'office, avant de commencer ; sinon
          // l'exercice est retiré et la séance le dit (VE-15) : jamais une machine à qui n'a que le sol et une chaise.
          const alt = equipmentAlternative(it, kit, taken, avoid, sore, guard);
          if (!alt) { removed.push({ itemId: it.id, name, why: `Retiré : ${name} demande ${missingGear(exId, kit)}, et tu n'en as pas noté.`, rule: EQUIP_RULE }); continue; }
          sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `Avec ton matériel : ${alt.ex.name} à la place ${deEx(name)}${alt.soft ? " (mobilité douce)" : ""}.`, rule: EQUIP_RULE };
        }
        if (sub) { substitutions.push({ itemId: it.id, from: sub.from, to: sub.to, toName: sub.toName, why: sub.why, ...(sub.rule ? { rule: sub.rule } : {}) }); exId = sub.to; name = sub.toName; taken.add(sub.to); }
        if (sub) subbed.add(sub.to);
        if (exId) taken.add(exId);
        const ex = getExercise(exId);
        const unit = ex ? ex.unit : isNum(it.sec) && !it.reps ? "sec" : isNum(it.m) && !it.reps ? "m" : "reps";
        const hist = sub ? itemHistory(D, null, exId, today, 3) : itemHistory(D, it.id, exId || null, today, 3, it.exerciseId);
        // Raisons qui interdisent une hausse aujourd'hui
        let hold = "", ask = false;
        const hurt = painZones.find(z => (ex ? ex.zones : []).includes(z));
        const mine = sub ? { ...it, kgAt: undefined, pctAt: undefined } : it; // une charge choisie par le coach l'est pour cet exercice, pas pour son remplaçant
        const since = strong.length ? afterStrong(strong, mine, ex || null, hist, tzOf(client), today) : ""; // première fois après une douleur forte (ELV-08)
        if (hurt) hold = `Douleur ${zoneAu(hurt)} aujourd'hui : pas de hausse de charge sur cet exercice.`;
        else if (since) hold = since;
        else if (mode === "prudente" && !careOnly) hold = cycled ? CYCLE_HOLD : PRUDENT_HOLD;
        else if (deload) hold = "Semaine allégée : pas de hausse de charge.";
        else if (careOnly || lead) hold = careHold(client, mine, hist, coach);
        else if (!sub) { const h = historyHold(D, client.id, it, ex || null, hist, opts.decisions, R, coach); hold = h.why; ask = !!h.ask; }
        // Prescription de base, ou celle de l'exercice de remplacement (la sienne s'il se mesure autrement, S-P2-9)
        /** @type {Item} */
        const own = !sub ? it : ex ? replacementItem(it, ex, b) : { ...it, exerciseId: exId, name, kg: undefined };
        const presc = short && !whole ? shortItem(own) : own, shorter = presc !== own && presc.sec !== own.sec;
        const help = targetHelp(client, D, it, sub ? null : it.id, exId, today, today, program);
        const target = nextTarget(shorter ? [] : hist, presc, R, { exercise: ex || null, hold, ask, same: !!since, coachName: coach || undefined, block: b.type, level: client.level, help });
        let n = plannedSets(b, presc);
        // Mobilité de remplacement hors bloc enchaîné : jamais plus de séries que sa prescription (2 au plus).
        if (presc !== it && ex && ex.region === "mobilite" && !CHAINED.has(b.type) && isNum(presc.sets)) n = Math.min(n, presc.sets);
        // Séance prudente : une série de moins, sauf dans une séance courte (express, version découverte), déjà à 2 séries
        // au plus : elle les garde (EN-04, le texte du mode le dit, voir plus bas). Un « max de tours » devenu des tours à son
        // rythme (`calmBlock`) est déjà compté au plus juste ; un long effort unique devenu deux séries de mobilité les garde.
        if (((mode === "prudente" && !short) || deload) && b === written && (presc === it || plannedSets(b, it) !== 1)) n = Math.max(n ? 1 : 0, n - 1);
        if (short && !whole) n = Math.min(n, 2);
        let kg = target.kg;
        if (deload && isNum(kg)) kg = round05(kg * 0.9);
        /** @type {PlanSet[]} */
        const sets = [];
        for (let i = 1; i <= n; i++) {
          /** @type {PlanSet} */
          const s = { set: i };
          if (isNum(kg)) s.kg = kg;
          const reps = isNum(target.reps) ? target.reps : Array.isArray(presc.reps) ? presc.reps[0] : undefined;
          if (unit === "reps" && isNum(reps)) s.reps = reps;
          const sec = isNum(target.sec) ? target.sec : presc.sec;
          if (isNum(sec) && (unit === "sec" || !isNum(reps))) s.sec = sec;
          const m = isNum(target.m) ? target.m : presc.m;
          if (isNum(m)) s.m = m;
          if (isNum(presc.rir)) s.rir = mode === "prudente" ? presc.rir + 1 : presc.rir;
          sets.push(s);
        }
        /** @type {PlanItem} */
        const pi = {
          itemId: it.id, blockId: b.id, blockType: b.type, name, unit, sets, target: deload && isNum(kg) ? { ...target, kg, why: deloadWhy(target.why) } : target,
          zones: ex ? ex.zones : [], done: logSets.filter(s => s.itemId === it.id).length,
          alternatives: (Array.isArray(it.alternatives) ? it.alternatives : []).filter(a => !!getExercise(a)),
        };
        if (exId) pi.exerciseId = exId;
        if (sub) pi.sub = sub;
        // Ligne changée d'exercice en cours de route (douleur signalée après des séries) : séries faites sur l'ancien
        // exercice. Elles gardent leur place dans le plan de la ligne ; l'élève ne les compte pas pour le nouveau (EQ-03).
        const before = sub ? logSets.filter(s => s.itemId === it.id && (s.exerciseId ? s.exerciseId !== exId : true)).length : 0;
        if (before > 0) pi.before = before;
        const rest = isNum(presc.restSec) ? presc.restSec : b.restSec;
        if (isNum(rest)) pi.restSec = rest;
        if (presc.note) pi.note = presc.note;
        if (pregnant && ex && ex.region === "cardio") pi.note = PREGNANCY_PACE; // jamais « à fond »
        if (presc.tempo) pi.tempo = presc.tempo;
        if (isNum(presc.rir)) pi.rir = mode === "prudente" ? presc.rir + 1 : presc.rir;
        pb.items.push(pi);
        followed.set(pi, presc);
        if (part === "some") budget--;
      }
      if (whole && pb.items.length) budget = 0;
      // Une ligne toute simple pour des intervalles devenus de la mobilité (jamais « 8 × 30 s / 1 min » au-dessus d'un
      // chat-vache), et pour un superset ou un circuit dont il ne reste qu'un exercice (« enchaîne les exercices » serait faux).
      const calm = b.type === "intervalles" && pb.items.length > 0 && pb.items.every(x => { const e = x.sub ? getExercise(x.exerciseId) : null; return !!e && e.region === "mobilite"; });
      const alone = (b.type === "superset" || b.type === "circuit") && pb.items.length === 1 && (b.items || []).length > 1;
      if (calm || alone) {
        pb.type = "series";
        if (alone) pb.alone = true;
        delete pb.rounds;
        delete pb.minutes;
        for (const x of pb.items) x.blockType = "series";
      } else realCounts(pb, b);
      if (pb.items.length || (b.type === "texte" && b.text)) blocks.push(pb);
    }
    if (short && !warm) blocks.unshift({ id: `express-${today}`, type: "texte", text: expressWarmup(avoid), items: [] });
    if (mode === "legere") blocks.push({ id: `legere-${today}`, type: "texte", text: lightText(lightParts(avoid), avoid, !blocks.some(b => b.type === "mobilite" && b.items.length)), items: [] });
  }
  const items = blocks.flatMap(b => b.items);
  // Séries de travail : sans l'échauffement ni la mobilité (`planCounts`), ici comme partout.
  const setsPlanned = items.filter(it => !isWarmBlock(it.blockType)).reduce((s, it) => s + it.sets.length, 0);
  // Séance courte prudente pour une douleur : ses séries restent (voir `n`) ; le texte dit ce qui est vraiment fait.
  const discovery = short && !asked && !!ag.today.discovery;
  if (jointNsp && modeWhy === jointWhy() && short) modeWhy = jointWhy(true); // séance courte : ses 2 séries restent
  if (pregnant && short && modeWhy === pregnancyWhy(preg)) modeWhy = pregnancyWhy(preg, true); // idem
  if (reprise && short && modeWhy === repriseWhy(reprise)) modeWhy = repriseWhy(reprise, true); // idem
  if (cycled && ease && short && ease.level === 1) modeWhy = cycleWhy(ease, { short: true, first: discovery || !!(log && log.discovery) }); // idem
  if (short && mode === "prudente" && byPain) {
    const counts = new Set(items.filter(it => it.blockType !== "mobilite" && it.sets.length).map(it => it.sets.length));
    modeWhy = prudentText(over.length || ask.length ? over : pains, ask, on, counts.size === 1 ? [...counts][0] : 0, over.length || ask.length ? mild : []);
  }
  if (cut && byPain) modeWhy = modeWhy.replace(" sont remplacés", swapped ? " sont remplacés ou retirés" : " sont retirés");
  let minutes;
  // La durée annoncée est celle de la séance vraiment construite (ELV-01) : remplacée, raccourcie, une série de moins.
  const asWritten = mode === "normale" && !deload && !removed.length && !substitutions.length;
  const built = () => builtMinutes(/** @type {Session} */ (session), builtBlocks(blocks, followed));
  if (session && short) { const m = built(); minutes = m <= SHORT_MIN / 2 ? m : SHORT_MIN; } // presque plus rien à faire : dix minutes, pas vingt
  else if (session) minutes = mode === "legere" ? lightMinutes(lightParts(avoid)) : asWritten ? Math.max(5, Math.round(minutesOf(session) / 5) * 5) : built();
  let kind = ag.today.kind, why = ag.today.why;
  // Version découverte (CB-13) : la toute première séance d'un élève Essentiel ; sinon l'express d'après une pause.
  if (short && !log && session) {
    const what = `5 min pour te dérouiller, puis ${coreSaid({ items, blocks })}, ${minutes} min en tout.`;
    why = asked ? `Version courte : ${what}` : discovery ? `Ta première séance, en version courte : ${what} La séance entière viendra la fois suivante.` : `Tu as fait une pause : on reprend en douceur. ${what}`;
  }
  if (opts.sessionId && !log) { kind = "seance"; why = session ? `Séance choisie : ${session.name}${asked && short ? ", en version courte" : ""}.` : why; }
  if (open && logDay !== day) { kind = "seance"; why = `Séance en cours : ${open.name || (session && session.name) || "Séance"}.`; }
  /** @type {TodayPlan} */
  const plan = {
    date: today, kind, why, mode, modeWhy, readiness, sick, blocks, items, substitutions, removed, setsPlanned,
    setsDone: setCounts(log, session).work, agenda: ag, log,
  };
  if (session) { plan.sessionId = session.id; plan.name = session.name; plan.minutes = minutes; }
  if (short) plan.express = true;
  if (short && asked) plan.short = true;
  if (discovery || (log && log.express && log.discovery)) plan.discovery = true;
  if (ag.today.optional && !opts.sessionId && !(open && logDay !== day)) plan.optional = true;
  if (open) { plan.inProgress = true; plan.logId = open.id; } else if (doneLog) plan.logId = doneLog.id;
  if (deload) plan.deload = true;
  if (reprise && mode !== "legere" && mode !== "repos") {
    plan.reprise = reprise;
    if (modeWhy === repriseWhy(reprise, short)) plan.modeBy = "reprise";
  }
  if (waitClear) plan.clearance = true;
  // Ce qui fait mal, tel que la séance en tient compte : les douleurs du jour, puis celles sans nouvelles (`date`).
  if (pains.length || ask.length) plan.pains = [...pains, ...ask];
  if (mute.length) plan.ask = mute;
  // « As-tu pu faire examiner ton genou ? » : devant une séance qui, sinon, serait normale ; un médecin déjà attendu suffit.
  if (exam.length && session && !log && !wait && mode !== "repos") plan.exam = exam;
  if (rm.firm) plan.firm = true;
  if (mode === "legere") plan.light = lightParts(avoid).words;
  if (session && !log && mode !== "legere" && mode !== "repos") {
    const t = removed.length || substitutions.length ? thinWhy(session, planned, blocks, removed) : null;
    if (t) plan.thin = t;
    // Exercice écrit à la main par le coach : l'app ne sait pas ce qu'il sollicite, et ne promet rien pour lui.
    const free = avoid.length ? [...new Set(planned.filter(it => !getExercise(it.exerciseId)).map(it => it.name || "Exercice"))] : [];
    if (free.length) plan.unsure = free;
  }
  // Grossesse, autre raison : reste-t-il à en parler à un professionnel de santé (EN-09) ?
  if (talk.length) plan.talk = true;
  if (pregnant && modeWhy === pregnancyWhy(preg, short)) plan.modeBy = "grossesse";
  if (cycled) plan.modeBy = "cycle";
  if (ease) plan.ease = ease;
  // Nutrition selon le mode choisi par le coach (K6) : rien en mode « aucune ».
  if (nutritionModeOf(client) !== "aucune") plan.nutrition = /** @type {import("./nutrition.js").DayNutrition} */ (nutritionFor(client, D, today, { program, coachName: coach || undefined }));
  // Douleur qui dure : le même nombre de jours que chez le coach ; plus rien une fois dite finie aujourd'hui.
  const lp = longPain(D, today);
  if (lp && painSaid(D[today] && D[today].readiness, lp.zone) !== 0) plan.consult = `Ta douleur ${zoneAu(lp.zone)} dure depuis ${lp.days} jours : parles-en à un professionnel de santé.`;
  return plan;
}

/**
 * Séance du jour d'un élève du monde (raccourci pour les écrans).
 * @param {World} world @param {string} clientId @param {number} now @param {{sessionId?:string, mode?:Mode, short?:boolean}} [opts]
 * @returns {TodayPlan|null}
 */
export function todayFor(world, clientId, now, opts = {}) {
  const c = clientOf(world, clientId);
  if (!c) return null;
  const coachName = world.coach ? world.coach.firstName : undefined;
  return todayPlan(c, programFor(world, clientId), daysOf(world, clientId), rulesOf(world, clientId), now, { ...opts, decisions: world.decisions, coachName, solo: !world.coach });
}

/**
 * Le cœur d'une séance courte, après l'échauffement : « 3 exercices », « un exercice », « 6 intervalles », « un circuit de 12 min ».
 * @param {{ items: PlanItem[], blocks: PlanBlock[] }} plan
 */
export function coreSaid(plan) {
  const b = plan.blocks.find(x => TIMED.has(x.type) && x.items.length > 0), n = plan.items.filter(it => it.blockType !== "mobilite").length;
  if (b && b.type === "intervalles") { const r = Math.max(...b.items.map(it => it.sets.length)); return r > 1 ? `${r} intervalles` : "un intervalle"; }
  return b && isNum(b.minutes) ? `un circuit de ${b.minutes} min` : n > 1 ? `${n} exercices` : "un exercice";
}

/** Ce que la version courte doit faire gagner, au moins, pour être proposée (minutes). */
const SHORT_GAIN = 10;
/**
 * « Version courte » : la séance du jour (ou `sessionId`), faute de temps, à commencer telle quelle (`startSession`, `short`) :
 * l'échauffement, puis les `EXPRESS_EXERCISES` premiers exercices, deux séries chacun, ou le bloc au chrono qui l'ouvre. Sinon null : séance déjà commencée, déjà courte,
 * légère, trop brève pour y gagner dix minutes, rendez-vous avec le coach (sa durée se décide à deux), ou pas permise par le coach.
 * @param {World} world @param {string} clientId @param {number} now @param {{sessionId?:string, mode?:Mode}} [opts]
 * @returns {TodayPlan|null}
 */
export function shortVersion(world, clientId, now, opts = {}) {
  const c = clientOf(world, clientId), full = c && todayFor(world, clientId, now, { sessionId: opts.sessionId, mode: opts.mode });
  if (!c || !full || !mayShorten(world, c) || full.kind !== "seance" || !full.sessionId || full.log || full.express || (full.mode !== "normale" && full.mode !== "prudente")) return null;
  if (!opts.sessionId && inPersonOn(c, full.date)) return null;
  const s = todayFor(world, clientId, now, { sessionId: opts.sessionId, mode: opts.mode, short: true });
  return s && s.short && s.items.some(it => !isWarmBlock(it.blockType)) && (full.minutes || 0) - (s.minutes || 0) >= SHORT_GAIN ? s : null;
}
/** Le coach le permet (`CoachRules.short`) ; sans coach, toujours. @param {World} world @param {Client} c */
const mayShorten = (world, c) => !world.coach || rulesOf(world, c.id).short;
/** Une séance de son programme, au moins, a une version courte : le bouton lui sera proposé ces jours-là. @param {World} world @param {string} clientId */
export function hasShort(world, clientId) {
  const c = clientOf(world, clientId), p = c && programFor(world, clientId);
  return !!c && !!p && mayShorten(world, c) && c.format !== "presentiel" && (p.sessions || []).some(s => !!s && sessionMinutes(s) >= SHORT_MIN + SHORT_GAIN);
}

/**
 * Séance en cours d'un élève, commencée il y a moins de 12 h : celle du jour, ou celle d'hier qui a passé minuit ou la
 * frontière de 4 h (`date` = jour où elle a commencé, à passer aux commandes). Sinon null.
 * @param {World} world @param {string} clientId @param {number} now
 * `setsDone`, `setsPlanned` : séries de travail ; `warmDone`, `warmPlanned` : séries de l'échauffement ou de la mobilité,
 * dites à part (`warm` : leur mot), comme partout (`setCounts`, `liveWords`) ; `laps` : ses tours (`lapsOf`), `part` : la part de son
 * temps déjà passée.
 * @returns {{ log:SessionLog, date:string, setsDone:number, setsPlanned:number, warmDone:number, warmPlanned:number,
 *   warm:string, laps:{ sets:number, laps:number, only:boolean }|null, part:number, name:string, startedAt:number }|null}
 */
export function sessionInProgress(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return null;
  const days = daysOf(world, clientId);
  const today = todayOf(c, now);
  const own = openLog(days[today]);
  const f = own ? { date: today, log: own } : carriedLog(days, today, now);
  if (!f || !(isNum(f.log.startedAt) && now - f.log.startedAt < LIVE_MS)) return null;
  const log = f.log;
  const plan = todayFor(world, clientId, now);
  const sc = logSetCounts(world, clientId, log); // séries de travail, l'échauffement et la mobilité à part
  const warmPlanned = plan ? plan.items.filter(it => isWarmBlock(it.blockType)).reduce((t, it) => t + it.sets.length, 0) : 0;
  const laps = lapsOf(plan), counted = sc.work - (laps ? laps.sets : 0); // séries prévues déjà notées, sans les tours au chrono
  return {
    log, date: f.date, setsDone: sc.work, setsPlanned: plan ? Math.max(plan.setsPlanned, counted) : sc.work, laps, part: timePart(plan, now),
    warmDone: sc.warm, warmPlanned: Math.max(warmPlanned, sc.warm), warm: warmWord(log), name: log.name, startedAt: log.startedAt,
  };
}

/** Part du temps prévu déjà passée (0 à 1), temps actif : l'avancement d'une séance qui n'est qu'un chrono. @param {TodayPlan|null} plan @param {number} now */
export const timePart = (plan, now) => (plan && plan.log && isNum(plan.minutes) && plan.minutes > 0 ? Math.max(0, Math.min(1, activeMs(plan.log, now, PAUSE_MS) / (plan.minutes * 60000))) : 0);

/**
 * Avancement d'une séance en cours, en mots et en part (0 à 1), pour le coach : les séries de travail (« 2 séries sur
 * 6 »), comme l'en-tête de l'élève ; une séance sans séries de travail (journée légère : marche et mobilité) le dit
 * ainsi (« mobilité en cours »), jamais « 0 série sur 0 » ; les tours d'un circuit au chrono, à part (« 3 tours, 2 séries sur 9 »).
 * @param {{ setsDone: number, setsPlanned: number, warmDone: number, warmPlanned: number, warm: string, laps?: { sets: number, laps: number, only: boolean }|null, part?: number }} live
 * @returns {{ text: string, value: number }}
 */
export function liveWords(live) {
  const l = live.laps;
  if (l) {
    const tours = l.laps ? plural(l.laps, "tour") : "", own = Math.max(0, live.setsDone - l.sets);
    if (l.only) return { text: tours || "circuit au chrono en cours", value: live.part || 0 };
    return { text: [tours, doneOf(own, live.setsPlanned, "série")].filter(Boolean).join(", "), value: Math.min(1, own / live.setsPlanned) };
  }
  if (live.setsPlanned > 0 || live.setsDone > 0 || !live.warmPlanned) {
    return { text: doneOf(live.setsDone, live.setsPlanned, "série"), value: live.setsPlanned ? Math.min(1, live.setsDone / live.setsPlanned) : 0 };
  }
  return { text: `${live.warm} en cours`, value: Math.min(1, live.warmDone / live.warmPlanned) };
}

/**
 * Séances restées ouvertes les jours passés (ni terminées, ni arrêtées) des 7 derniers jours, sauf celle d'hier qui peut
 * encore reprendre (commencée il y a moins de 12 h) : la plus récente d'abord. Pour la carte « pas terminée » (EQ-17) :
 * l'élève garde ce qu'elle a fait (`abandonSession` avec son `logId`).
 * @param {World} world @param {string} clientId @param {number} now
 * `sets` : séries de travail ; `warm` : séries d'échauffement ou de mobilité (`setCounts`).
 * @returns {{date:string, log:SessionLog, sets:number, warm:number}[]}
 */
export function unfinishedSessions(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return [];
  const days = daysOf(world, clientId);
  const t = dn(todayOf(c, now));
  /** @type {{date:string, log:SessionLog, sets:number, warm:number}[]} */
  const out = [];
  for (let i = 1; i <= 7; i++) {
    const date = kn(t - i);
    for (const l of logsOf(days[date])) {
      if (!l || l.status !== "en_cours") continue;
      if (i === 1 && isNum(l.startedAt) && now - l.startedAt < LIVE_MS) continue; // encore en cours (reprise possible)
      const sc = logSetCounts(world, clientId, l);
      out.push({ date, log: l, sets: sc.work, warm: sc.warm });
    }
  }
  return out;
}

export { ageAt };
