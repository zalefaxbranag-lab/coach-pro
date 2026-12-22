// @ts-check
/**
 * La séance que le coach note pour un jour (VC-04). Écrire ce qui a été FAIT n'est pas préparer ce qui est à faire : une
 * douleur forte, un signe grave ou « malade » interdisent de COMMENCER une séance, ils ne disent rien de celle qui a eu lieu.
 * Ses exercices se lisent donc comme ils étaient AVANT ce qui a arrêté la journée :
 * - sans les douleurs fortes, les signes graves (ni ceux des jours d'après), « malade » ni la fatigue de ce jour-là
 *   (`beforeStop`). Une douleur moins forte garde les exercices qui la ménagent : elle a pu être dite avant la séance ;
 * - avec la fiche d'alors (`clientThen`) : une zone à ménager ou un questionnaire notés depuis n'y changent rien ;
 * - avec les remplacements d'une séance commencée dans son app et arrêtée avant la première série ;
 * - commencée dans son app et pas terminée (V5C-05) : la séance entière, telle que l'élève la suivait. Ce qui est déjà noté
 *   (`NotedSession.left`) se lit à part : le coach n'ajoute que la suite (left-open.js) ;
 * - et TOUS les exercices de la séance (`notedLines`) : ceux que l'app avait mis de côté ce jour-là (feu vert attendu, aucune
 *   variante) sont là aussi, pas cochés, et un exercice remplacé dit lequel il remplace. Le coach seul sait ce qui a été fait.
 * La séance que l'élève voit (`todayPlan`) n'en dépend pas : elle reste arrêtée. Pur.
 */
import { todayPlan } from "./session.js";
import { clearanceWait } from "./alerts.js";
import { careHushed } from "./care.js";
import { talkPending } from "../domain/health.js";
import { excusedBy } from "./excused.js";
import { HEAD_SOFT, isSeverePain, painListOf } from "./readiness.js";
import { at, clientOf, daysOf, isKey, logsOf, programWith, rulesOf, sessionItems, setsOf, shift, todayOf, tzOf } from "./util.js";
import { leftLog } from "./left-open.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Readiness} Readiness */
/** @typedef {import("./session.js").TodayPlan} TodayPlan */
/** Un exercice, avec ses séries chiffrées pour ce jour-là. @typedef {{ name:string, exerciseId?:string, sets:import("./session.js").PlanSet[] }} Doable */
/**
 * Une ligne de la séance. `planned` : prévue ce jour-là (cochée d'avance). `was` : l'exercice du programme, quand un autre
 * le remplaçait ce jour-là ; c'est peut-être lui qui a été fait. @typedef {Doable & { itemId:string, planned:boolean, was?:Doable }} NotedLine
 */
/**
 * `stop` : ce qui a arrêté la journée (excused.js) ; `wait` : séance douce, le feu vert d'un médecin était attendu ; `talk` : pareil, avant d'en
 * avoir parlé à un professionnel de santé ("prive" : le coach n'en connaît pas la raison). `left` : la séance commencée par l'élève et pas
 * terminée, quand c'est elle qu'on note, avec ses séries.
 * @typedef {{ plan:TodayPlan|null, lines:NotedLine[], stop:import("./excused.js").Excuse|"", wait:boolean, talk?:"dit"|"prive", left?:import("../lib/types.js").SessionLog }} NotedSession
 */

/**
 * La forme du jour sans ce qui arrête ou allège toute la séance ; ce qui ne fait que ménager une zone reste. Une douleur forte
 * redite plus légère le même jour (`eased`) l'arrêtait aussi : elle s'en va pareil. @param {Readiness & { eased?: unknown }} r @returns {Readiness}
 */
function calmed(r) {
  const list = painListOf(r), kept = list.filter(p => !isSeverePain(p.score, p.note) && !(p.zone === "tete" && p.score >= HEAD_SOFT));
  if (kept.length === list.length && !r.eased && !(r.sleep === 1 && r.energy === 1) && r.afterSick !== "unpeu") return r;
  // Une douleur forte retirée laisse la question ouverte (`pain` absent), jamais « aucune douleur ».
  const { sleep, energy, afterSick, pain, pains, eased, ...rest } = r;
  return { ...rest, ...(kept.length ? { pain: kept[0] } : pain === null ? { pain } : {}), ...(kept.length > 1 ? { pains: kept } : {}) };
}

/**
 * Le journal tel qu'il était ce jour-là avant ce qui l'a arrêté (voir l'en-tête) ; rien à enlever : le même objet.
 * `sessionId` : la séance à noter ; commencée dans l'app de l'élève (arrêtée sans une série, ou pas terminée), ses remplacements valent
 * encore, et rien n'y est encore fait. L'élève en avait ouvert une autre : elle ne passe pas devant.
 * @param {Record<string, Day>} days @param {string} date @param {string} [sessionId] @returns {Record<string, Day>}
 */
export function beforeStop(days, date, sessionId) {
  /** @type {Record<string, Day>} */
  const out = {};
  const day = days[date], eve = shift(date, -1);
  const going = sessionId ? leftLog(day) : null, other = !!going && going.sessionId !== sessionId;
  const left = going && !other ? going : sessionId ? logsOf(day).find(l => l.sessionId === sessionId && l.status === "abandonnee" && !setsOf(l).length && Array.isArray(l.subs) && l.subs.length > 0) : undefined;
  if (day) {
    const { sick, alerts, ...rest } = day, r = day.readiness ? calmed(day.readiness) : undefined;
    if (sick || alerts || left || other || r !== day.readiness) out[date] = { ...rest, ...(r ? { readiness: r } : {}), ...(left ? { sessions: [{ ...left, status: /** @type {const} */ ("en_cours"), sets: [] }] } : other ? { sessions: [] } : {}) };
  }
  // Un signe grave demande un feu vert pour la suite : signalé depuis, il ne change pas la séance d'avant.
  for (const k in days) if (k > date && days[k] && days[k].alerts) { const { alerts, ...rest } = days[k]; out[k] = rest; }
  // Une séance laissée ouverte la veille n'est plus « en cours » (comme `cutWorld`, hier.js).
  if (logsOf(days[eve]).some(l => l.status === "en_cours")) out[eve] = { ...days[eve], sessions: logsOf(days[eve]).map(l => (l.status === "en_cours" ? { ...l, status: /** @type {const} */ ("abandonnee") } : l)) };
  return Object.keys(out).length ? { ...days, ...out } : days;
}

/**
 * La fiche telle qu'elle était : sans les zones à ménager ni le questionnaire notés depuis. Le jour même d'un signalement, une
 * zone notée hors du questionnaire l'a été à cause de lui. @param {Client} c @param {Record<string, Day>} days @param {string} date @returns {Client}
 */
function clientThen(c, days, date) {
  const h = c.health;
  if (!h) return c;
  const stopped = !!excusedBy(days[date]), asked = isKey(h.date) && h.date > date, all = Array.isArray(h.zones) ? h.zones : [];
  const zones = all.filter(z => !(z && isKey(z.since) && (z.since > date || (stopped && z.since === date && h.date !== date))));
  return !asked && zones.length === all.length ? c : { ...c, health: { ...h, zones, ...(asked ? { answers: {}, flagged: false } : {}) } };
}

/** La séance chiffrée pour ce jour-là. @param {World} w @param {Client} c @param {Record<string, Day>} days @param {string} date @param {number} now @param {string} [sessionId] */
const planFor = (w, c, days, date, now, sessionId) => todayPlan(c, programWith(w, c.id, date, sessionId), days, rulesOf(w, c.id), date === todayOf(c, now) ? now : at(date, 12, 0, tzOf(c)),
  { sessionId, decisions: w.decisions, coachName: w.coach ? w.coach.firstName : undefined, solo: !w.coach });

/**
 * La séance d'un jour telle qu'elle était à faire avant ce qui l'a arrêtée, avec le programme d'alors (`programOn` : une séance
 * oubliée d'avant le cycle en cours garde ses exercices). `sessionId` : une autre séance de ce programme ; sans elle, celle que l'élève a
 * commencée, s'il y a noté quelque chose.
 * @param {World} w @param {string} clientId @param {string} date @param {number} now @param {string} [sessionId] @returns {TodayPlan|null}
 */
export function notedPlan(w, clientId, date, now, sessionId) {
  const c = clientOf(w, clientId), days = daysOf(w, clientId), left = leftLog(days[date]), sid = sessionId || (left && setsOf(left).length ? left.sessionId : undefined);
  return c ? planFor(w, clientThen(c, days, date), beforeStop(days, date, sid), date, now, sid) : null;
}

/**
 * Le mode d'une séance notée par le coach. Un jour arrêté, ou pendant l'attente d'un feu vert, le fait est noté mais ne propose
 * aucune hausse (« prudente », comme une séance de l'élève notée après coup ce jour-là : hier.js).
 * @param {Client} c @param {Record<string, Day>} days @param {string} date @returns {"prudente"|"normale"}
 */
export const notedMode = (c, days, date) => { const then = clientThen(c, days, date); return excusedBy(days[date]) || clearanceWait(then, beforeStop(days, date)) || talkPending(then.health).length ? "prudente" : "normale"; };

/** La même séance telle qu'elle est écrite dans le programme : aucun exercice remplacé, retiré ni mis de côté. @param {World} w @param {Client} c @param {string} date @param {number} now @param {string} sessionId */
function writtenPlan(w, c, date, now, sessionId) {
  const { equipment, ...rest } = c, days = daysOf(w, c.id);
  /** @type {Record<string, Day>} */
  const bare = {};
  // Aucun signe grave (feu vert attendu), aucune douleur : ni ce jour-là, ni avant (forte, sans nouvelles ou pas encore examinée).
  for (const k in days) if (days[k] && (days[k].alerts || days[k].readiness)) { const { alerts, readiness, ...d } = days[k]; bare[k] = d; } else bare[k] = days[k];
  bare[date] = { date, sessions: [], readiness: { at: now, pain: null } };
  return planFor(w, { ...rest, health: { answers: {}, date: "", flagged: false, zones: [] } }, bare, date, now, sessionId);
}

/**
 * Les lignes de la séance à noter (voir l'en-tête), dans son ordre. @param {World} w @param {string} clientId @param {string} date
 * @param {number} now @param {string} [sessionId] @returns {NotedSession}
 */
export function notedLines(w, clientId, date, now, sessionId) {
  const c = clientOf(w, clientId), plan = notedPlan(w, clientId, date, now, sessionId), program = programWith(w, clientId, date, sessionId || (plan ? plan.sessionId || undefined : undefined));
  const session = plan && program ? (program.sessions || []).find(s => s && s.id === plan.sessionId) : null;
  const mine = leftLog(daysOf(w, clientId)[date]), left = mine && plan && mine.sessionId === plan.sessionId && setsOf(mine).length ? { left: mine } : {};
  const stop = c ? excusedBy(daysOf(w, clientId)[date]) : "", soft = !!plan && plan.mode === "legere", wait = soft && !!plan.clearance;
  const talk = c && soft && !wait && plan.talk ? { talk: careHushed(c) ? /** @type {const} */ ("prive") : /** @type {const} */ ("dit") } : {};
  if (!c || !plan || !session) return { plan, lines: [], stop, wait, ...talk, ...left };
  const had = new Map(plan.items.map(it => [it.itemId, it])), ids = sessionItems(session).map(it => it.id);
  // Tout y est, rien n'est remplacé : la séance écrite n'apprendrait rien de plus.
  const whole = ids.every(id => { const p = had.get(id); return !!p && !p.sub; });
  const own = new Map((whole ? [] : writtenPlan(w, c, date, now, session.id).items).map(it => [it.itemId, it]));
  /** @param {import("./session.js").PlanItem} it @returns {Doable} */
  const doable = it => ({ name: it.name, sets: it.sets, ...(it.exerciseId ? { exerciseId: it.exerciseId } : {}) });
  /** @type {NotedLine[]} */
  const lines = [];
  for (const id of ids) {
    const p = had.get(id), o = own.get(id), it = p || o;
    if (it && it.sets.length) lines.push({ itemId: id, ...doable(it), planned: !!p, ...(p && p.sub && o && o.sets.length ? { was: doable(o) } : {}) });
  }
  return { plan, lines, stop, wait, ...talk, ...left };
}
