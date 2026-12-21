// @ts-check
/**
 * Séance du jour : ce que l'élève doit faire, chiffré série par série, avec le mode (normale, prudente, légère) et sa
 * raison, les remplacements d'exercices (zone douloureuse → alternative du coach, sinon retrait), et pour les niveaux
 * Complet et Expert les cibles nutrition du jour. Les valeurs sont préremplies depuis la dernière fois + progression.
 */
import { getExercise, alternativesFor, defaultPrescription, isFeasible, bodyweightVariant, isDemanding, isEasy, EQUIPMENT, KNEELING } from "../domain/exercises.js";
import { sessionMinutes } from "../domain/program.js";
import { CLEARANCE_WAIT, jointWhere, jointWhy, JOINT_RULE, talkPending } from "../domain/health.js";
import { clearanceWait } from "./alerts.js";
import { isCareZone, zoneLabel } from "../domain/zones.js";
import { agenda } from "./agenda.js";
import { readinessMode, painOf, zoneAu, zoneLe, longPain, prudentWhy } from "./readiness.js";
import { itemHistory, nextTarget, coachSetting, targetHelp, usableOf } from "./progression.js";
import { byPercent } from "./max.js";
import { repriseOf, repriseWhy } from "./reprise.js";
import { nutritionFor, nutritionModeOf } from "./nutrition.js";
import { normRules, isNum, round05, sessionOf, logsOf, setsOf, openLog, clientOf, daysOf, programFor, rulesOf, todayOf, ageAt, rulesKey, carriedLog, LIVE_MS, roundSec, dn, kn, mondayDn, sessionOfLog } from "./util.js";
import { plural } from "../lib/format.js";
import { doneOf } from "./words.js";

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
 *   warmup?:boolean }} PlanBlock
 * warmup : l'échauffement d'une séance courte (express, version découverte), compté à part des exercices.
 */
/** @typedef {import("./nutrition.js").DayNutrition} DayNutrition */
/**
 * @typedef {{ date:string, kind:'seance'|'repos'|'faite', why:string, sessionId?:string, name?:string, minutes?:number,
 *   express?:boolean, optional?:boolean, inProgress?:boolean, logId?:string, log?:SessionLog|null, deload?:boolean,
 *   mode:Mode, modeWhy:string, readiness:Readiness|null, sick:boolean, blocks:PlanBlock[], items:PlanItem[],
 *   substitutions:{itemId:string, from:string, to:string, toName:string, why:string, rule?:string}[],
 *   removed:{itemId:string, name:string, why:string, rule?:string}[], setsPlanned:number, setsDone:number,
 *   nutrition?:DayNutrition|null, agenda:Agenda, consult?:string, clearance?:boolean, talk?:boolean, discovery?:boolean,
 *   reprise?:{days:number, soft?:boolean}, modeBy?:'reprise' }} TodayPlan
 * discovery : toute première séance d'un élève Essentiel, en version découverte de 20 min (express aussi, CB-13) ;
 * reprise : première semaine après une coupure de deux semaines ou plus (engine/reprise.js) ; modeBy « reprise » : la
 * séance est prudente pour ça seulement (rien ne fait mal), et se dit « séance de reprise ».
 */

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
  const full = (/** @type {PlanItem} */ it) => it.sets.length > 0 && it.done >= it.sets.length;
  return {
    exercises: main.length, exercisesDone: main.filter(full).length, exercisesTouched: main.filter(it => it.done > 0).length,
    ids: main.map(it => it.itemId), sets: plan ? plan.setsPlanned : 0, setsDone: plan ? plan.setsDone : 0,
    warm: plan && (plan.express || warmIt.length) ? warmWord(plan) : null, warmDone: warmIt.every(full),
    warmTouched: warmIt.some(it => it.done > 0), moves: warmIt.length, movesDone: warmIt.filter(full).length,
  };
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
 * @param {{ items: PlanItem[], express?: boolean, mode?: string, setsPlanned: number, setsDone: number }|null|undefined} plan
 */
export function planWords(plan) {
  if (!plan) return "";
  return exercisesWords(planCounts(plan)) || (plan.mode === "legere" ? "marche et mobilité" : "");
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
 * finissait à `now`. null si elle n'a pas de début.
 * @param {SessionLog} log @param {number} [now]
 */
export function activeMinutes(log, now) {
  if (!log || !isNum(log.startedAt)) return null;
  const end = isNum(log.endedAt) ? log.endedAt : activityEnd(log, isNum(now) ? now : lastActivity(log));
  return Math.max(1, Math.round(activeMs(log, end) / 60000));
}

/* ---------- Matériel de l'élève (EQ-06, EQ-07, ED-12) ---------- */

const GEAR_IDS = new Set(EQUIPMENT.map(e => e.id));
/** Matériel noté pour l'élève (ids connus), ou null s'il n'a jamais été dit. @param {Client|null|undefined} client */
export function equipmentOf(client) {
  const eq = client && Array.isArray(client.equipment) ? client.equipment : null;
  return eq ? eq.filter(x => typeof x === "string" && GEAR_IDS.has(x)) : null;
}
/**
 * Genou à ménager ou douloureux (`avoid`) : les exercices en appui sur les genoux (à genoux, à quatre pattes) sont
 * écartés d'un premier choix (`taken` élargi) ; ils ne reviennent que si rien d'autre ne convient (NE-13). null : le
 * genou n'est pas à épargner.
 * @param {string[]} avoid @param {Set<string>|undefined} taken
 */
const notKneeling = (avoid, taken) => (avoid.includes("genou") ? new Set([...(taken || []), ...KNEELING]) : null);

/** Règle affichée au coach pour un exercice adapté au matériel de l'élève. */
export const EQUIP_RULE = "Matériel noté par l'élève : variante faisable avec ce qu'il y a sous la main.";
/**
 * Variante faisable avec le matériel de l'élève : le même mouvement sans charge, puis les alternatives du coach, puis
 * celles de la bibliothèque et le même mouvement, enfin un repli proche (`NO_GEAR`). Jamais un exercice déjà dans la
 * séance (`taken`), jamais un exercice qui sollicite une zone de `avoid` (zones à ménager du profil santé).
 * null : rien de faisable (l'exercice reste, « Remplacer » le propose encore).
 * Genou à ménager ou douloureux : un exercice en appui sur les genoux seulement si rien d'autre ne convient (NE-13).
 * @param {Item} item @param {string[]} kit @param {Set<string>} taken @param {string[]} [avoid] @param {boolean} [kneel]
 * @returns {{ex:Exercise, byCoach:boolean}|null}
 */
export function equipmentAlternative(item, kit, taken, avoid = [], kneel = false) {
  // Genou à épargner : sans appui sur les genoux d'abord (NE-13) ; `kneel` : ce second passage est en cours.
  const first = kneel ? null : notKneeling(avoid, taken);
  if (first) return equipmentAlternative(item, kit, first, avoid, true) || equipmentAlternative(item, kit, taken, avoid, true);
  const free = (/** @type {Exercise|undefined} */ e) => !!e && e.id !== item.exerciseId && !taken.has(e.id) && isFeasible(e.id, kit) && !e.zones.some(z => avoid.includes(z));
  const ex = getExercise(item.exerciseId);
  // Le même mouvement sans charge d'abord (squat goblet → squat au poids du corps), puis les alternatives du coach.
  const bw = ex ? bodyweightVariant(ex.id, ex.name) : undefined;
  if (bw && free(bw)) return { ex: bw, byCoach: false };
  for (const a of Array.isArray(item.alternatives) ? item.alternatives : []) { const e = getExercise(a); if (e && free(e)) return { ex: e, byCoach: true }; }
  if (!ex) return null;
  const pick = alternativesFor(ex.id, [], 80).find(e => free(e) && (e.pattern === ex.pattern || ex.alternatives.includes(e.id)));
  if (pick) return { ex: pick, byCoach: false };
  // Mouvements sans équivalent au poids du corps (tirages, charnière) : le plus proche qui travaille les mêmes muscles.
  for (const id of NO_GEAR[ex.pattern] || []) { const e = getExercise(id); if (e && free(e)) return { ex: e, byCoach: false }; }
  return null;
}
/** Repli sans matériel par mouvement, quand la bibliothèque n'a pas le même mouvement faisable. @type {Record<string, string[]>} */
const NO_GEAR = { tirage_horizontal: ["superman"], tirage_vertical: ["superman"], charniere: ["pont-fessier", "pont-fessier-une-jambe"] };

/* ---------- Zones à ménager du profil santé (ED-07) ---------- */

/** Règle affichée au coach pour un exercice adapté à une zone à ménager. */
export const HEALTH_RULE = "Zone à ménager notée dans le profil santé : les exercices qui la sollicitent sont remplacés par une variante qui l'épargne.";
/** Zones à ménager notées pour l'élève (questionnaire santé, Moi › Santé). @param {Client|null|undefined} client */
export function careZonesOf(client) {
  const zs = client && client.health && Array.isArray(client.health.zones) ? client.health.zones : [];
  return [...new Set(zs.map(z => z && z.zone).filter(isCareZone))];
}
/**
 * Variante d'un exercice qui épargne les zones à ménager (`avoid`) : jamais un exercice qui en sollicite une, ni un
 * exercice déjà dans la séance (`taken`), et faisable avec le matériel noté (`kit`, s'il est connu). D'abord les
 * alternatives prévues par le coach, puis celles de la bibliothèque, le même mouvement, un exercice simple de la même
 * région (jamais un exercice exigeant : sauts, pistol…), enfin une mobilité douce (`soft`). null : rien ne convient.
 * `opts.bare` (débutant, niveau Essentiel) : tant que son matériel n'est pas connu, ce qui se fait sans matériel passe
 * avant le reste de la bibliothèque (pont fessier au sol plutôt que hip thrust avec barre et banc, EN-11).
 * `opts.gentle` (échauffement, bloc de mobilité) : seulement un mouvement de mobilité ou un exercice simple (`isEasy`),
 * sans matériel, sinon une mobilité douce. On se dérouille : jamais un renforcement plus dur que ce qu'il remplace (pas de « Pont fessier une
 * jambe » à la place du squat au poids du corps quand le genou est à ménager).
 * Genou à ménager ou douloureux : un exercice en appui sur les genoux (à quatre pattes : « Chat-vache ») seulement si
 * rien d'autre ne convient (NE-13 ; `opts.kneel` : ce second passage est en cours).
 * @param {Item} item @param {string[]} avoid @param {string[]|null} kit @param {Set<string>} taken
 * @param {{ bare?: boolean, gentle?: boolean, kneel?: boolean }} [opts]
 * @returns {{ex:Exercise, byCoach:boolean, soft?:boolean}|null}
 */
export function zoneSafeAlternative(item, avoid, kit, taken, opts = {}) {
  const first = opts.kneel ? null : notKneeling(avoid, taken);
  if (first) return zoneSafeAlternative(item, avoid, kit, first, { ...opts, kneel: true }) || zoneSafeAlternative(item, avoid, kit, taken, { ...opts, kneel: true });
  const fits = (/** @type {Exercise|undefined} */ e) => !!e && e.id !== item.exerciseId && !taken.has(e.id)
    && !e.zones.some(z => avoid.includes(z)) && (!kit || isFeasible(e.id, kit));
  if (opts.gentle) {
    // Un mouvement de mobilité (déjà doux), ou un exercice simple ; toujours sans matériel.
    const easy = (/** @type {Exercise|undefined} */ e) => !!e && fits(e) && (e.region === "mobilite" || isEasy(e.id)) && isFeasible(e.id, []) && !isDemanding(e);
    for (const a of Array.isArray(item.alternatives) ? item.alternatives : []) { const e = getExercise(a); if (e && easy(e)) return { ex: e, byCoach: true }; }
    const from = getExercise(item.exerciseId);
    const e = from ? alternativesFor(from.id, avoid, 400, { sameGear: true }).find(easy) : undefined;
    if (e) return { ex: e, byCoach: false };
    for (const id of SOFT) { const m = getExercise(id); if (m && fits(m)) return { ex: m, byCoach: false, soft: true }; }
    return null;
  }
  /** @type {Exercise[]} */
  const byCoach = [];
  for (const a of Array.isArray(item.alternatives) ? item.alternatives : []) { const e = getExercise(a); if (e && fits(e)) byCoach.push(e); }
  const bare = !!opts.bare && !kit;
  const plain = (/** @type {Exercise} */ e) => isFeasible(e.id, []);
  const coachPick = bare ? byCoach.find(plain) : byCoach[0];
  if (coachPick) return { ex: coachPick, byCoach: true };
  const ex = getExercise(item.exerciseId);
  // alternativesFor range déjà : alternatives prévues, même mouvement, puis même région (même type de charge d'abord) ;
  // `sameGear` : pour un exercice qui se fait hors de la salle, ce qui ne demande pas plus de matériel passe d'abord.
  const lib = ex ? alternativesFor(ex.id, avoid, 400, { sameGear: true }).filter(e => fits(e) && (!isDemanding(e) || isDemanding(ex))) : [];
  const libPick = bare ? lib.find(plain) : undefined;
  if (libPick) return { ex: libPick, byCoach: false };
  if (byCoach.length) return { ex: byCoach[0], byCoach: true };
  if (lib.length) return { ex: lib[0], byCoach: false };
  for (const id of SOFT) { const e = getExercise(id); if (e && fits(e)) return { ex: e, byCoach: false, soft: true }; }
  return null;
}

/* ---------- Séance express (EQ-07) ---------- */

/** Exercices principaux d'une séance express (la mobilité ne compte pas). */
export const EXPRESS_EXERCISES = 3;
/** Échauffement ajouté à une séance express si la séance n'a pas de bloc de mobilité. */
const EXPRESS_WARMUP = "5 min pour te dérouiller : marche sur place, cercles des bras, puis cercles des hanches, tranquillement.";

/** Zones sollicitées par un exercice. @param {string|undefined} exId */
export const zonesOf = exId => { const e = getExercise(exId); return e ? e.zones : []; };

/** Mobilité douce, dernier recours d'un remplacement : un mouvement de mobilité simple, dans cet ordre. */
const SOFT = ["chat-vache", "rotation-thoracique", "cercles-epaules", "mobilite-chevilles", "etirement-nuque", "respiration"];

/**
 * Lignes de la séance que le plan du jour garde : toutes, ou pour une séance courte (express, version découverte)
 * l'échauffement (premier bloc de mobilité) et les `EXPRESS_EXERCISES` premiers exercices des blocs de séries (sans
 * compter un exercice qui serait retiré, comme `buildPlan`).
 * @param {Session} session @param {boolean} short @returns {Item[]}
 */
function keptItems(session, short) {
  /** @type {Item[]} */
  const out = [];
  let budget = short ? EXPRESS_EXERCISES : Infinity, warm = false;
  for (const b of session.blocks || []) {
    if (!b) continue;
    const warmup = short && b.type === "mobilite" && !warm;
    if (short && !warmup && !["series", "superset", "circuit"].includes(b.type)) continue;
    if (warmup) warm = true;
    for (const it of b.items || []) {
      if (!it || typeof it.id !== "string") continue;
      if (budget <= 0 && !warmup) break;
      out.push(it);
      if (!warmup) budget--;
    }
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

/**
 * Alternative à un exercice qui ne sollicite aucune zone à éviter : d'abord celles choisies par le coach, puis celles
 * prévues par la bibliothèque pour cet exercice, enfin une mobilité douce (`soft`). Jamais un exercice déjà présent dans
 * la séance (`taken` : exercices de la séance et remplacements déjà choisis) : pas deux fois le même exercice.
 * null : rien ne convient, l'exercice est retiré.
 * `opts.bare` (débutant, niveau Essentiel, matériel pas encore noté) : ce qui se fait sans matériel passe d'abord, même
 * pris plus loin dans la bibliothèque (pont fessier au sol plutôt que hip thrust avec barre et banc, EN-11) ; à défaut,
 * le choix habituel.
 * `opts.kit` (matériel noté) : un remplaçant faisable avec ce matériel passe d'abord ; à défaut, le choix habituel.
 * Genou à ménager ou douloureux : un exercice en appui sur les genoux seulement si rien d'autre ne convient (NE-13 ;
 * `opts.kneel` : ce second passage est en cours).
 * @param {Item} item @param {string[]} avoid @param {Set<string>} [taken] @param {{ bare?: boolean, kit?: string[]|null, kneel?: boolean }} [opts]
 * @returns {{ex:Exercise, byCoach:boolean, soft?:boolean}|null}
 */
export function alternativeFor(item, avoid, taken, opts = {}) {
  const first = opts.kneel ? null : notKneeling(avoid, taken);
  if (first) return alternativeFor(item, avoid, first, { ...opts, kneel: true }) || alternativeFor(item, avoid, taken, { ...opts, kneel: true });
  const bad = (/** @type {Exercise|undefined} */ e) => !e || e.zones.some(z => avoid.includes(z));
  /** @type {{ex:Exercise, byCoach:boolean}[]} */
  const ok = [];
  for (const a of Array.isArray(item.alternatives) ? item.alternatives : []) {
    const e = getExercise(a);
    if (e && !bad(e) && e.id !== item.exerciseId) ok.push({ ex: e, byCoach: true });
  }
  const ex = getExercise(item.exerciseId);
  if (ex) for (const e of alternativesFor(ex.id, avoid, 8)) if (ex.alternatives.includes(e.id) && !bad(e)) ok.push({ ex: e, byCoach: false });
  const free = (/** @type {{ex:Exercise}} */ x) => x.ex.id !== item.exerciseId && !(taken && taken.has(x.ex.id));
  const pick = ok.find(x => x.byCoach && free(x)) || ok.find(x => !x.byCoach && free(x));
  const kit = opts.kit;
  if (kit && !(pick && isFeasible(pick.ex.id, kit))) {
    const can = ok.find(x => free(x) && isFeasible(x.ex.id, kit));
    if (can) return can;
    const e = ex ? alternativesFor(ex.id, avoid, 400, { sameGear: true })
      .find(e => !bad(e) && free({ ex: e }) && isFeasible(e.id, kit) && (!isDemanding(e) || isDemanding(ex))) : undefined;
    if (e) return { ex: e, byCoach: false };
  }
  if (opts.bare && !(pick && isFeasible(pick.ex.id, []))) {
    const plain = ok.find(x => free(x) && isFeasible(x.ex.id, []));
    if (plain) return plain;
    const e = ex ? alternativesFor(ex.id, avoid, 400, { sameGear: true })
      .find(e => !bad(e) && free({ ex: e }) && isFeasible(e.id, []) && (!isDemanding(e) || isDemanding(ex))) : undefined;
    if (e) return { ex: e, byCoach: false };
  }
  if (pick) return pick;
  for (const id of SOFT) {
    const e = getExercise(id);
    if (e && !bad(e) && free({ ex: e })) return { ex: e, byCoach: false, soft: true };
  }
  return null;
}

/**
 * Remplaçant d'un exercice qui sollicite la zone douloureuse du jour : jamais un exercice qui sollicite une zone de
 * `avoid` (douleur du jour et zones à ménager du profil santé). Échauffement ou bloc de mobilité (`opts.gentle`) : un
 * mouvement simple et sans matériel, sinon une mobilité douce, jamais un renforcement plus dur que ce qu'il remplace ;
 * ailleurs, l'alternative habituelle (`alternativeFor`), faisable avec le matériel noté d'abord.
 * @param {Item} it @param {string[]} avoid @param {Set<string>} taken
 * @param {{ kit?: string[]|null, bare?: boolean, gentle?: boolean }} [opts]
 * @returns {{ex:Exercise, byCoach:boolean, soft?:boolean}|null}
 */
export function painAlternative(it, avoid, taken, opts = {}) {
  const kit = opts.kit || null;
  return opts.gentle ? zoneSafeAlternative(it, avoid, kit, taken, { bare: opts.bare, gentle: true }) : alternativeFor(it, avoid, taken, { bare: opts.bare, kit });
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
/** Allure moyenne d'un cardio mesuré en mètres (m/s), pour passer d'une distance à une durée ; 3,5 m/s sinon. */
const SPEED = /** @type {Record<string, number>} */ ({ natation: 0.8, sprint: 6 });
/** Distance ronde : à 50 m près, à 100 m près dès 1 km. @param {number} m */
const roundM = m => (m < 1000 ? Math.max(50, Math.round(m / 50) * 50) : Math.round(m / 100) * 100);

/**
 * Prescription d'un exercice de remplacement (S-P2-9). Même unité et même famille (mobilité ou non) : celle de
 * l'exercice prévu, sans sa charge ni sa consigne écrite. Sinon, celle du nouvel exercice : sa prescription par défaut
 * (une durée pour un étirement tenu, des répétitions pour un mouvement de mobilité ou un gainage dynamique) ; d'un
 * cardio à l'autre, le même temps d'effort (6 × 200 m de rameur → 6 × 55 s de vélo). Le nombre de séries du coach est
 * gardé ; une mobilité qui remplace un exercice d'une autre famille : 2 séries et 30 s de repos au plus, hors bloc
 * enchaîné (superset, circuit, EMOM, AMRAP).
 * @param {Item} it  exercice prévu @param {Exercise} ex  exercice de remplacement @param {Block} b  son bloc
 * @returns {Item}
 */
export function replacementItem(it, ex, b) {
  const old = getExercise(it.exerciseId);
  const oldUnit = old ? old.unit : isNum(it.sec) && !it.reps ? "sec" : isNum(it.m) && !it.reps ? "m" : "reps";
  const mob = ex.region === "mobilite";
  if (oldUnit === ex.unit && mob === (!!old && old.region === "mobilite")) {
    /** @type {Item} */
    const same = { ...it, exerciseId: ex.id, name: ex.name };
    delete same.kg; delete same.pct; delete same.note; delete same.videoUrl; delete same.sourceText;
    return same;
  }
  const d = defaultPrescription(ex.id);
  const soft = mob && !CHAINED.has(b.type);
  /** @type {Item} */
  const out = { id: it.id, exerciseId: ex.id, name: ex.name };
  const cardio = !!old && old.region === "cardio" && ex.region === "cardio";
  if (cardio && ex.unit === "m" && isNum(it.sec)) out.m = roundM(it.sec * (SPEED[ex.id] || 3.5));
  else if (cardio && ex.unit === "sec" && isNum(it.m)) out.sec = roundSec(it.m / (SPEED[old.id] || 3.5));
  else {
    if (d.reps) out.reps = d.reps;
    if (isNum(d.sec)) out.sec = d.sec;
    if (isNum(d.m)) out.m = d.m;
  }
  const sets = isNum(it.sets) && it.sets >= 1 ? Math.round(it.sets) : d.sets;
  if (isNum(sets)) out.sets = soft ? Math.min(sets, 2) : sets;
  const rest = isNum(it.restSec) ? it.restSec : b.restSec;
  if (isNum(rest)) out.restSec = soft ? Math.min(rest, 30) : rest;
  if (isNum(it.rir) && !mob) out.rir = it.rir;
  if (Array.isArray(it.alternatives)) out.alternatives = it.alternatives;
  return out;
}

/** Raison d'un mode choisi à la main. @param {Mode} m */
const chosenWhy = m => (m === "prudente" ? "Séance prudente, comme tu l'as choisi." : m === "legere" ? "Séance légère, comme tu l'as choisi." : "Séance normale, comme tu l'as choisi.");

/**
 * Hausse de charge en attente ou refusée par le coach pour ce dernier passage ?
 * @param {Decision[]|undefined} decisions @param {string} clientId @param {string} itemId @param {string} logId
 * @returns {Decision|null}
 */
function progressionDecision(decisions, clientId, itemId, logId) {
  if (!Array.isArray(decisions)) return null;
  let idx = PROG_INDEX.get(decisions);
  if (!idx) {
    idx = new Map();
    for (const d of decisions) {
      if (d && d.family === "progression" && d.data && typeof d.data.itemId === "string" && typeof d.data.logId === "string") idx.set(`${d.clientId}|${d.data.itemId}|${d.data.logId}`, d);
    }
    PROG_INDEX.set(decisions, idx);
  }
  return idx.get(`${clientId}|${itemId}|${logId}`) || null;
}
/** Décisions de progression par élève, item et séance (la plus récente l'emporte) ; mémo par tableau (immuable). @type {WeakMap<object, Map<string, Decision>>} */
const PROG_INDEX = new WeakMap();

/**
 * Séance du jour, chiffrée.
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} rules @param {number} now
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean, fresh?:boolean }} [opts]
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
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean, fresh?:boolean }} [opts]
 * @returns {TodayPlan}
 */
export function sharedPlan(client, program, days, rules, now, opts = {}) {
  const R = normRules(rules);
  // Mémo : mêmes objets (élève, programme, journal, décisions), même jour et mêmes options → même séance.
  const memo = days && typeof days === "object" ? planMemoOf(days) : null;
  const today = todayOf(client, now);
  // Séance d'hier encore en cours (moins de 12 h) : elle passe avant celle du jour, et entre dans la clé du mémo.
  const carried = days && typeof days === "object" && !openLog(days[today]) ? carriedLog(days, today, now) : null;
  const key = `${client && client.id}|${today}|${rulesKey(R)}|${opts.sessionId || ""}|${opts.mode || ""}|${opts.coachName || ""}|${opts.solo ? 1 : 0}|${opts.fresh ? 1 : 0}|${carried ? carried.log.id : ""}`;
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
  };
}

/**
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} R @param {number} now
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean, fresh?:boolean }} opts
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
  let doneLog = open || opts.fresh ? null : logsOf(day).find(l => l.status === "faite" || (l.status === "abandonnee" && setsOf(l).length > 0)) || null;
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
  const express = log ? !!log.express : !opts.sessionId && !!ag.today.express;
  // Zones sollicitées par la séance prévue
  const zonesUsed = new Set();
  if (session) for (const b of session.blocks || []) for (const it of b.items || []) for (const z of zonesOf(it.exerciseId)) zonesUsed.add(z);
  const rm = readinessMode(readiness, R, { sick, zones: [...zonesUsed] });
  /** @type {Mode} */
  let mode = rm.mode, modeWhy = rm.why;
  // Feu vert d'un médecin attendu (« oui » à l'avis du médecin, à la poitrine ou au malaise, ou signe grave signalé
  // depuis le dernier feu vert : `clearanceWait`) : séance douce, sans choix, tant que le feu vert n'est pas déclaré.
  // Une séance déjà commencée garde son mode ; le repos reste le repos.
  const waitClear = !!clearanceWait(client, D);
  // « Je ne sais pas où » (os ou articulation, sans zone choisie, NC-02) : séance prudente, sans exercice exigeant ;
  // une séance légère choisie reste possible, jamais la séance normale.
  const jointNsp = jointWhere(client && client.health) === "nsp";
  if (log && log.mode) { mode = log.mode; if (mode !== rm.mode) modeWhy = mode === "prudente" && rm.pain ? rm.why.replace(/^Gêne légère/, "Douleur") : chosenWhy(mode); }
  else if (waitClear && rm.mode !== "repos") { mode = "legere"; modeWhy = CLEARANCE_WAIT; }
  else if (jointNsp && rm.mode === "normale" && opts.mode !== "legere") { mode = "prudente"; modeWhy = jointWhy(); }
  else if (opts.mode && ["normale", "prudente", "legere"].includes(opts.mode)) { if (opts.mode !== rm.mode) modeWhy = chosenWhy(opts.mode); mode = opts.mode; }
  // Reprise après une coupure (deux semaines ou plus sans séance d'entraînement) : la première semaine est prudente, une
  // série de moins et des objectifs plus légers (engine/reprise.js). Une séance commencée garde la sienne.
  const reprise = log ? log.reprise || null : session && R.reprise !== "meme" ? repriseOf(D, today) : null;
  if (reprise && !log && mode === "normale" && !opts.mode) { mode = "prudente"; modeWhy = repriseWhy(reprise); }
  else if (reprise && log && mode === "prudente" && rm.mode === "normale") modeWhy = repriseWhy(reprise);
  const pain = painOf(readiness);
  const painZones = pain && pain.score > 0 ? [pain.zone] : [];
  const subZones = mode === "prudente" && pain && pain.score >= R.painThreshold ? [pain.zone] : [];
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
  // Exercices déjà au programme de la séance : un remplacement évite de les doubler. Séance courte (express, version
  // découverte) : seulement ceux qu'elle garde aujourd'hui, pas ceux laissés de côté (EN-11 : le pont fessier, gardé
  // pour la séance entière, peut remplacer le squat goblet de la version découverte).
  const taken = new Set();
  if (session) for (const it of keptItems(session, short)) if (it.exerciseId) taken.add(it.exerciseId);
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
  // Tout remplaçant (douleur, zone à ménager, matériel) épargne à la fois la zone douloureuse du jour et les zones à
  // ménager : jamais un exercice qui charge le genou douloureux pour ménager le bas du dos.
  const avoid = [...subZones, ...care];
  /** Remplaçant pour la douleur du jour (voir `painAlternative`). @param {Item} it @param {boolean} gentle @param {Set<string>} tk */
  const painAlt = (it, gentle, tk) => painAlternative(it, avoid, tk, { kit, bare, gentle });
  // Séance courte (express, version découverte) pas encore commencée, avec une zone à ménager ou une douleur : les
  // exercices choisissent leur variante avant l'échauffement, qui prend ce qui reste (le pont fessier va à l'exercice
  // principal, pas au dérouillage, EN-11). Mêmes règles que plus bas (douleur du jour, puis zone à ménager).
  /** @type {Map<string, ReturnType<typeof zoneSafeAlternative>>} */
  const chosen = new Map();
  if (short && !log && session && mode !== "repos" && (care.length || subZones.length)) {
    const firstMob = (session.blocks || []).find(b => b && b.type === "mobilite");
    const warmIds = new Set(firstMob ? (firstMob.items || []).map(it => it && it.id) : []);
    const kept = keptItems(session, short);
    const t = new Set(taken);
    for (const it of [...kept.filter(x => !warmIds.has(x.id)), ...kept.filter(x => warmIds.has(x.id))]) {
      const z = zonesOf(it.exerciseId);
      const gentle = warmIds.has(it.id);
      /** @type {ReturnType<typeof zoneSafeAlternative>} */
      let alt;
      if (subZones.length && z.some(x => subZones.includes(x))) alt = painAlt(it, gentle, t);
      else if (care.length && z.some(x => care.includes(x))) alt = zoneSafeAlternative(it, avoid, kit, t, { bare, gentle });
      else continue;
      chosen.set(it.id, alt);
      if (alt) t.add(alt.ex.id);
    }
  }
  /** Variante choisie d'avance (séance courte), si elle est encore libre. @param {string} id */
  const preChosen = id => { const a = chosen.get(id); return a && !taken.has(a.ex.id) ? a : null; };
  // Express (reprise après une pause) : la mobilité du début est gardée (5 min pour se dérouiller), puis
  // EXPRESS_EXERCISES exercices principaux, 2 séries chacun.
  let budget = short ? EXPRESS_EXERCISES : Infinity;
  let warm = false;
  if (session && mode !== "repos") {
    for (const b of session.blocks || []) {
      if (!b) continue;
      const warmup = short && b.type === "mobilite" && !warm;
      if (short && !warmup && !["series", "superset", "circuit"].includes(b.type)) continue;
      if (warmup) warm = true;
      if (mode === "legere" && b.type !== "mobilite") continue;
      /** @type {PlanBlock} */
      const pb = { id: b.id, type: b.type, items: [] };
      if (warmup) pb.warmup = true;
      if (isNum(b.rounds)) pb.rounds = b.rounds;
      if (isNum(b.minutes)) pb.minutes = b.minutes;
      if (isNum(b.restSec)) pb.restSec = b.restSec;
      if (b.text) pb.text = b.text;
      for (const it of b.items || []) {
        if (!it || typeof it.id !== "string") continue;
        if (budget <= 0 && !warmup) break;
        let exId = it.exerciseId, name = it.name || "Exercice";
        /** @type {PlanItem["sub"]} */
        let sub;
        const ls = logSubs.find(s => s && s.itemId === it.id);
        if (short && !warmup && !ls && exId && subbed.has(exId)) continue; // déjà dans la séance du jour, comme remplaçant
        if (ls) {
          if (!ls.to) { removed.push({ itemId: it.id, name, why: ls.why || "Retiré pour aujourd'hui." }); continue; }
          const e = getExercise(ls.to);
          sub = { from: ls.from || exId || "", fromName: name, to: ls.to, toName: e ? e.name : ls.to, why: ls.why || "Exercice remplacé." };
        } else if (subZones.length && zonesOf(exId).some(z => subZones.includes(z)) && !logSets.some(x => x && x.itemId === it.id)) {
          // Un exercice déjà commencé (séries notées) reste tel qu'il a été fait : seul ce qui vient est remplacé.
          const alt = preChosen(it.id) || painAlt(it, b.type === "mobilite", taken);
          if (!alt) { removed.push({ itemId: it.id, name, why: `Retiré aujourd'hui : sollicite la zone douloureuse, et aucune alternative n'est prévue.` }); continue; }
          sub = { from: exId || "", fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `Douleur ${zoneAu(subZones[0])} : exercice remplacé, ${name} → ${alt.ex.name}${alt.soft ? " (mobilité douce)" : alt.byCoach ? (coach ? `, l'alternative prévue par ${coach}` : ", l'alternative prévue dans ton programme") : ""}.` };
        } else if (care.length && !log && exId && zonesOf(exId).some(z => care.includes(z))) {
          // Zone à ménager : la variante qui l'épargne, d'office, avant de commencer (notée dans le journal au départ).
          const zone = /** @type {string} */ (zonesOf(exId).find(z => care.includes(z)));
          const alt = preChosen(it.id) || zoneSafeAlternative(it, avoid, kit, taken, { bare, gentle: b.type === "mobilite" });
          if (!alt) { removed.push({ itemId: it.id, name, why: `Retiré : ${name} sollicite ${zoneLe(zone)}, une zone à ménager, et aucune variante ne l'épargne.`, rule: HEALTH_RULE }); continue; }
          sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `${zoneLabel(zone)} à ménager : ${name} → ${alt.ex.name}${alt.soft ? " (mobilité douce)" : alt.byCoach ? (coach ? `, l'alternative prévue par ${coach}` : ", l'alternative prévue dans ton programme") : ""}.`, rule: HEALTH_RULE };
        } else if (jointNsp && !log && exId && isDemanding(/** @type {Exercise} */ (getExercise(exId) || { id: exId }))) {
          // « Je ne sais pas où » : un exercice exigeant (sauts, tractions…) laisse sa place à une variante simple.
          const alt = zoneSafeAlternative(it, avoid, kit, taken, { bare, gentle: true });
          if (!alt) { removed.push({ itemId: it.id, name, why: `Retiré : ${name} est exigeant pour les articulations, et aucune variante simple ne le remplace.`, rule: JOINT_RULE }); continue; }
          sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `Os ou articulation : ${name} → ${alt.ex.name}, plus simple pour les articulations.`, rule: JOINT_RULE };
        } else if (kit && !log && exId && getExercise(exId) && !isFeasible(exId, kit)) {
          // Pas le matériel (noté une fois dans « Remplacer ») : la variante faisable, d'office, avant de commencer.
          const alt = equipmentAlternative(it, kit, taken, avoid);
          if (alt) sub = { from: exId, fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `Avec ton matériel : ${alt.ex.name} à la place de ${name}.`, rule: EQUIP_RULE };
        }
        if (sub) { substitutions.push({ itemId: it.id, from: sub.from, to: sub.to, toName: sub.toName, why: sub.why, ...(sub.rule ? { rule: sub.rule } : {}) }); exId = sub.to; name = sub.toName; taken.add(sub.to); }
        if (sub) subbed.add(sub.to);
        if (exId) taken.add(exId);
        const ex = getExercise(exId);
        const unit = ex ? ex.unit : isNum(it.sec) && !it.reps ? "sec" : isNum(it.m) && !it.reps ? "m" : "reps";
        const hist = sub ? itemHistory(D, null, exId, today, 3) : itemHistory(D, it.id, exId || null, today, 3, it.exerciseId);
        // Raisons qui interdisent une hausse aujourd'hui
        let hold = "";
        const hurt = painZones.find(z => (ex ? ex.zones : []).includes(z));
        if (hurt) hold = `Douleur ${zoneAu(hurt)} aujourd'hui : pas de hausse de charge sur cet exercice.`;
        else if (mode === "prudente") hold = "Séance prudente : on garde la même charge.";
        else if (deload) hold = "Semaine allégée : pas de hausse de charge.";
        else if (!sub && usableOf(hist).length && !isNum(coachSetting(it, hist).kg)) { // charge choisie par le coach après ces séances : son accord
          const lastH = /** @type {import("./progression.js").HistEntry} */ (usableOf(hist).pop()); // la séance de référence, jamais celle d'une semaine allégée
          const lastPain = painOf(D[lastH.date] && D[lastH.date].readiness);
          if (lastH.mode && lastH.mode !== "normale" && !lastH.reprise) hold = "Dernière séance adaptée : on garde la même charge.";
          else if (lastPain && lastPain.score > 0 && ex && ex.zones.includes(lastPain.zone)) hold = `Douleur ${zoneAu(lastPain.zone)} la dernière fois : on garde la même charge.`;
          else {
            // Seule la règle d'aujourd'hui compte : en automatique, une hausse restée « proposée » ne bloque plus rien.
            const dec = progressionDecision(opts.decisions, client.id, it.id, lastH.logId);
            if (byPercent(it, ex) && (!dec || dec.status === "proposee")) hold = ""; // plan du coach en « % du max » : rien à valider
            else if (dec && dec.status === "proposee" && !R.autoProgression) hold = coach ? `Hausse proposée à ${coach} : même charge en attendant son accord.` : "Hausse en attente : même charge pour l'instant.";
            else if (dec && dec.status === "refusee") hold = coach ? `${coach === "ton coach" ? "Ton coach préfère" : `${coach} préfère`} garder la même charge pour l'instant.` : "Hausse écartée : même charge pour l'instant.";
            else if (dec && dec.status === "annulee") hold = "Hausse annulée : même charge.";
            else if (!dec && !R.autoProgression && lastH.by !== "coach") hold = coach ? `Hausse à valider par ${coach} : même charge pour l'instant.` : "Hausse en attente : même charge pour l'instant.";
          }
        }
        // Prescription de base, ou celle de l'exercice de remplacement (la sienne s'il se mesure autrement, S-P2-9)
        /** @type {Item} */
        const presc = !sub ? it : ex ? replacementItem(it, ex, b) : { ...it, exerciseId: exId, name, kg: undefined };
        const help = targetHelp(client, D, it, sub ? null : it.id, exId, today, today, program);
        const target = nextTarget(hist, presc, R, { exercise: ex || null, hold, coachName: coach || undefined, block: b.type, level: client.level, help });
        let n = plannedSets(b, presc);
        // Mobilité de remplacement hors bloc enchaîné : jamais plus de séries que sa prescription (2 au plus).
        if (presc !== it && ex && ex.region === "mobilite" && !CHAINED.has(b.type) && isNum(presc.sets)) n = Math.min(n, presc.sets);
        // Séance prudente : une série de moins, sauf dans une séance courte (express, version découverte), déjà à 2 séries
        // au plus : elle les garde (EN-04, le texte du mode le dit, voir plus bas).
        if ((mode === "prudente" && !short) || deload) n = Math.max(n ? 1 : 0, n - 1);
        if (short) n = Math.min(n, 2);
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
          itemId: it.id, blockId: b.id, blockType: b.type, name, unit, sets, target: deload && isNum(kg) ? { ...target, kg, why: `Semaine allégée : ${target.why.replace(/\.$/, "")}, charges −10 %.` } : target,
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
        if (presc.tempo) pi.tempo = presc.tempo;
        if (isNum(presc.rir)) pi.rir = mode === "prudente" ? presc.rir + 1 : presc.rir;
        pb.items.push(pi);
        if (!warmup) budget--;
      }
      if (pb.items.length || (b.type === "texte" && b.text)) blocks.push(pb);
    }
    if (short && !warm) blocks.unshift({ id: `express-${today}`, type: "texte", text: EXPRESS_WARMUP, items: [] });
    if (mode === "legere") blocks.push({ id: `legere-${today}`, type: "texte", text: "Marche ou vélo tranquille, 20 à 30 min, en pouvant parler. Puis quelques minutes de mobilité.", items: [] });
  }
  const items = blocks.flatMap(b => b.items);
  // Séries de travail : sans l'échauffement ni la mobilité (`planCounts`), ici comme partout.
  const setsPlanned = items.filter(it => !isWarmBlock(it.blockType)).reduce((s, it) => s + it.sets.length, 0);
  // Séance courte prudente pour une douleur : ses séries restent (voir `n`) ; le texte dit ce qui est vraiment fait.
  if (jointNsp && modeWhy === jointWhy() && short) modeWhy = jointWhy(true); // séance courte : ses 2 séries restent
  if (reprise && short && modeWhy === repriseWhy(reprise)) modeWhy = repriseWhy(reprise, true); // idem
  if (short && mode === "prudente" && pain && pain.score >= R.painThreshold && /^Douleur /.test(modeWhy)) {
    const counts = new Set(items.filter(it => it.blockType !== "mobilite" && it.sets.length).map(it => it.sets.length));
    modeWhy = prudentWhy(pain.zone, pain.score, counts.size === 1 ? [...counts][0] : 0);
  }
  let minutes;
  if (session) minutes = short ? 20 : mode === "legere" ? 30 : Math.max(5, Math.round(minutesOf(session) * (mode === "prudente" || deload ? 0.85 : 1) / 5) * 5);
  let kind = ag.today.kind, why = ag.today.why;
  // Version découverte (CB-13) : la toute première séance d'un élève Essentiel ; sinon l'express d'après une pause.
  const discovery = short && !!ag.today.discovery;
  if (short && !log && session) {
    const main = items.filter(it => it.blockType !== "mobilite").length;
    const what = `5 min pour te dérouiller, puis ${main > 1 ? `${main} exercices` : "un exercice"}, 20 min en tout.`;
    why = discovery ? `Ta première séance, en version découverte : ${what} La séance entière viendra la fois suivante.` : `Tu as fait une pause : on reprend en douceur. ${what}`;
  }
  if (opts.sessionId && !log) { kind = "seance"; why = session ? `Séance choisie : ${session.name}.` : why; }
  if (open && logDay !== day) { kind = "seance"; why = `Séance en cours : ${open.name || (session && session.name) || "Séance"}.`; }
  /** @type {TodayPlan} */
  const plan = {
    date: today, kind, why, mode, modeWhy, readiness, sick, blocks, items, substitutions, removed, setsPlanned,
    setsDone: setCounts(log, session).work, agenda: ag, log,
  };
  if (session) { plan.sessionId = session.id; plan.name = session.name; plan.minutes = minutes; }
  if (short) plan.express = true;
  if (discovery || (log && log.express && log.discovery)) plan.discovery = true;
  if (ag.today.optional && !opts.sessionId && !(open && logDay !== day)) plan.optional = true;
  if (open) { plan.inProgress = true; plan.logId = open.id; } else if (doneLog) plan.logId = doneLog.id;
  if (deload) plan.deload = true;
  if (reprise && mode !== "legere" && mode !== "repos") {
    plan.reprise = reprise;
    if (modeWhy === repriseWhy(reprise, short)) plan.modeBy = "reprise";
  }
  if (waitClear) plan.clearance = true;
  // Grossesse, autre raison : en parler à un professionnel de santé avant de commencer (rappel, EN-09).
  if (talkPending(client && client.health).length) plan.talk = true;
  // Nutrition selon le mode choisi par le coach (K6) : rien en mode « aucune ».
  if (nutritionModeOf(client) !== "aucune") plan.nutrition = /** @type {import("./nutrition.js").DayNutrition} */ (nutritionFor(client, D, today, { program, coachName: coach || undefined }));
  const lp = longPain(D, today);
  if (lp) plan.consult = `Ta douleur ${zoneAu(lp.zone)} dure depuis plus de 7 jours : parles-en à un professionnel de santé.`;
  return plan;
}

/**
 * Séance du jour d'un élève du monde (raccourci pour les écrans).
 * @param {World} world @param {string} clientId @param {number} now @param {{sessionId?:string, mode?:Mode}} [opts]
 * @returns {TodayPlan|null}
 */
export function todayFor(world, clientId, now, opts = {}) {
  const c = clientOf(world, clientId);
  if (!c) return null;
  const coachName = world.coach ? world.coach.firstName : undefined;
  return todayPlan(c, programFor(world, clientId), daysOf(world, clientId), rulesOf(world, clientId), now, { ...opts, decisions: world.decisions, coachName, solo: !world.coach });
}

/**
 * Séance en cours d'un élève, commencée il y a moins de 12 h : celle du jour, ou celle d'hier qui a passé minuit ou la
 * frontière de 4 h (`date` = jour où elle a commencé, à passer aux commandes). Sinon null.
 * @param {World} world @param {string} clientId @param {number} now
 * `setsDone`, `setsPlanned` : séries de travail ; `warmDone`, `warmPlanned` : séries de l'échauffement ou de la mobilité,
 * dites à part (`warm` : leur mot), comme partout (`setCounts`, `liveWords`).
 * @returns {{ log:SessionLog, date:string, setsDone:number, setsPlanned:number, warmDone:number, warmPlanned:number,
 *   warm:string, name:string, startedAt:number }|null}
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
  return {
    log, date: f.date, setsDone: sc.work, setsPlanned: plan ? Math.max(plan.setsPlanned, sc.work) : sc.work,
    warmDone: sc.warm, warmPlanned: Math.max(warmPlanned, sc.warm), warm: warmWord(log), name: log.name, startedAt: log.startedAt,
  };
}

/**
 * Avancement d'une séance en cours, en mots et en part (0 à 1), pour le coach : les séries de travail (« 2 séries sur
 * 6 »), comme l'en-tête de l'élève ; une séance sans séries de travail (journée légère : marche et mobilité) le dit
 * ainsi (« mobilité en cours »), jamais « 0 série sur 0 ».
 * @param {{ setsDone: number, setsPlanned: number, warmDone: number, warmPlanned: number, warm: string }} live
 * @returns {{ text: string, value: number }}
 */
export function liveWords(live) {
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
