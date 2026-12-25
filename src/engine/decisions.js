// @ts-check
/**
 * Décisions du moteur : données, expliquées, annulables. Trois familles :
 * - logistique (appliquée seule) : séance décalée, sautée, rattrapage proposé, séance retirée ou express (Essentiel),
 *   exercice remplacé ou retiré, journée recalculée ;
 * - progression (selon la règle du coach) : hausse de charge appliquée si `autoProgression`, sinon proposée ;
 *   baisse après deux échecs, appliquée ;
 * - stratégie (calories, semaine allégée, volume) : toujours proposée, attend l'accord du coach.
 * Toutes portent `engine: 'e1'`. Les textes `why` s'adressent à l'élève (tutoiement).
 */
import { getExercise } from "../domain/exercises.js";
import { setClient, setDay, upsertProgram } from "../lib/store.js";
import { joinFr } from "../lib/format.js";
import { num } from "./util.js";
import { fmtDM, mondayOf } from "../lib/dates.js";
import { agenda, AGENDA_KINDS } from "./agenda.js";
import { missedWords } from "./excused.js";
import { itemHistory, nextTarget, targetHelp } from "./progression.js";
import { byPercent } from "./max.js";
import { painOn } from "./readiness.js";
import { repriseOf } from "./reprise.js";
import { sharedPlan, HEALTH_RULE } from "./session.js";
import { isCycleWhy } from "../domain/cycle-day.js";
import { rulesOf, clientOf, daysOf, programFor, tzOf, at, shift, isNum, sessionOfLog, sessionItems, logsOf, setsOf, todayOf, endDot } from "./util.js";
import { SeanceNom, laSeance, jourTxt, kgTxt, low } from "./words.js";
import { arr, addDecision, addMessage, decisionOf, patchDecision } from "./ops.js";
import { coachTargetsOf } from "./nutrition.js";
import { coachDecision, coachSees } from "./shared.js";
import { noRaise } from "./care.js";
import { studentWhy } from "./proposals.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("./agenda.js").AgendaEvent} AgendaEvent */
/** @typedef {import("./checkin.js").Proposal} Proposal */

/** Groupes de décisions exclusives pour un même jour raté. */
const MISS_GROUP = ["seance_decalee", "seance_sautee", "rattrapage_propose"];
/** @param {string} kind */
const groupOf = kind => (MISS_GROUP.includes(kind) ? MISS_GROUP : [kind]);

/** Libellés des règles (affichés au coach). */
export const RULE_LABELS = {
  decaler: "Séance manquée : décaler (ta règle).",
  sauter: "Séance manquée : passer à la suivante (ta règle).",
  rattraper_weekend: "Séance manquée : rattraper le week-end (ta règle).",
  seance_retiree: "Niveau Essentiel : jamais plus d'une séance de retard.",
  seance_express: "Niveau Essentiel : séance courte après deux séances manquées.",
  double: "Progression : double progression (ta règle).",
  lineaire: "Progression : linéaire (ta règle).",
  ressenti: "Progression : au ressenti (ta règle).",
  pourcent: "Charge en pourcentage du max (ton programme).",
};

/** Identifiant stable d'une décision d'agenda. @param {string} clientId @param {string} kind @param {string} date */
export const agendaDecisionId = (clientId, kind, date) => `dec_${clientId}_${kind}_${date}`;

/**
 * Titre, raison et règle d'une décision d'agenda. Sans jugement (EQ-18) : une séance « pas faite », jamais « ratée ».
 * Les reçus de l'élève refont ces textes depuis `decision.data` : une décision écrite avant garde les mots d'aujourd'hui.
 * `own` : prénom de l'élève quand sa règle de séance manquée lui est propre (CP-31) : « (règle fixée pour Nadia) » au
 * lieu de « (ta règle) ».
 * @param {AgendaEvent} ev @param {string} [own] @returns {{title:string, why:string, rule:string}}
 */
export function agendaTexts(ev, own) {
  const t = agendaTexts0(ev);
  return own && /\(ta règle\)\.$/.test(t.rule) ? { ...t, rule: t.rule.replace(/\(ta règle\)\.$/, `(règle fixée pour ${own}).`) } : t;
}
/** « à mercredi », « au 3 févr. » (jamais « à le »). @param {string} t `jourTxt` */
const aTxt = t => (t.startsWith("le ") ? `au ${t.slice(3)}` : `à ${t}`);
/** @param {AgendaEvent} ev @returns {{title:string, why:string, rule:string}} */
function agendaTexts0(ev) {
  const jour = jourTxt(ev.date, ev.date);
  const to = ev.toDate ? jourTxt(ev.toDate, ev.date) : null;
  const missed = missedWords(ev, jour);
  switch (ev.kind) {
    case "seance_decalee":
      return { title: `${SeanceNom(ev.name)} décalée${to ? ` ${aTxt(to)}` : ""}`, why: endDot(`${missed} : ${laSeance(ev.name)} passe ${to ? aTxt(to) : "à ta prochaine séance"}`), rule: RULE_LABELS.decaler };
    case "seance_sautee":
      return { title: `${SeanceNom(ev.name)} sautée`, why: `${missed} : on passe directement à ${laSeance(ev.nextName)}.`, rule: RULE_LABELS.sauter };
    case "rattrapage_propose":
      return { title: `Rattrapage possible ${to || "ce week-end"}`, why: `${missed} : tu peux rattraper ${laSeance(ev.name)} ${to || "ce week-end"}, si tu veux.`, rule: RULE_LABELS.rattraper_weekend };
    case "seance_retiree":
      return { title: `${SeanceNom(ev.name)} retirée`, why: `Rien à rattraper : ${laSeance(ev.name)} est retirée, on reprend avec ${laSeance(ev.nextName)}.`, rule: RULE_LABELS.seance_retiree };
    default:
      return { title: `Séance courte${to ? ` ${to}` : ""}`, why: endDot(`Tu as fait une pause : on reprend en douceur avec une séance courte de 20 min${to ? ` ${to}` : ""}`), rule: RULE_LABELS.seance_express };
  }
}

/**
 * Crée les décisions logistiques de l'agenda des 14 derniers jours qui n'existent pas encore (idempotent).
 * @param {World} world @param {string} clientId @param {number} now @returns {World}
 */
export function syncAgendaDecisions(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c || (c.status && c.status !== "actif")) return world;
  const program = programFor(world, clientId);
  if (!program) return world;
  const R = rulesOf(world, clientId);
  const ag = agenda(c, program, daysOf(world, clientId), R, now, { decisions: world.decisions });
  const today = ag.date, minDate = shift(today, -14), tz = tzOf(c);
  const own = R.missed !== rulesOf(world).missed ? c.firstName || "cet élève" : undefined;
  /** @type {Map<string, Set<string>>} */
  const byDate = new Map();
  for (const d of arr(world.decisions)) {
    if (!d || d.clientId !== clientId || !AGENDA_KINDS.includes(d.kind) || !d.data || typeof d.data.date !== "string") continue;
    const s = byDate.get(d.data.date) || new Set();
    s.add(d.kind);
    byDate.set(d.data.date, s);
  }
  let w = world;
  for (const ev of ag.events) {
    if (ev.date < minDate || ev.date >= today || (c.since && ev.date < c.since)) continue;
    const kinds = byDate.get(ev.date) || new Set();
    if (groupOf(ev.kind).some(k => kinds.has(k))) {
      // Une douleur forte dite après coup (« Hier ») : le même décalage, avec sa vraie raison (RE-12).
      const id = agendaDecisionId(clientId, ev.kind, ev.date), was = arr(w.decisions).find(d => d && d.id === id);
      if (was && was.data && (!!was.data.sick !== !!ev.sick || (was.data.stop || "") !== (ev.stop || ""))) {
        const { sick, stop, ...rest } = was.data, why = agendaTexts(ev, own).why;
        w = { ...w, decisions: w.decisions.map(d => (d === was ? { ...d, why, data: { ...rest, ...(ev.sick ? { sick: true } : {}), ...(ev.stop ? { stop: ev.stop } : {}) } } : d)) };
      }
      continue;
    }
    const t = agendaTexts(ev, own);
    /** @type {any} */
    const data = { date: ev.date, sessionId: ev.sessionId, name: ev.name, toDate: ev.toDate || null };
    if (ev.nextId) { data.nextId = ev.nextId; data.nextName = ev.nextName; }
    if (ev.sick) data.sick = true;
    if (ev.stop) data.stop = ev.stop;
    w = addDecision(w, {
      id: agendaDecisionId(clientId, ev.kind, ev.date), clientId, at: Math.min(now, at(shift(ev.date, 1), 4, 5, tz)),
      family: "logistique", kind: ev.kind, title: t.title, why: t.why, rule: t.rule, status: "appliquee", data,
    });
    kinds.add(ev.kind);
    byDate.set(ev.date, kinds);
  }
  return w;
}

/** Hausse proposée, encore sans réponse ? @param {Decision} d */
const isOpenRaise = d => !!d && d.status === "proposee" && d.family === "progression";
/**
 * Série d'une séance notée par le coach, faite avec un autre exercice que celui de sa ligne (remplacé ce jour-là, RE-15) : elle
 * ne dit rien de celui-ci. @param {SessionLog} log @param {import("../lib/types.js").SetLog} s @param {unknown} exerciseId
 */
const otherExercise = (log, s, exerciseId) => log.by === "coach" && !!s.exerciseId && !!exerciseId && s.exerciseId !== exerciseId;

/**
 * Hausses restées sans réponse et devenues sans objet (C09) : l'exercice a été refait depuis (`log` : la proposition
 * d'avant ne porterait plus sur la dernière séance). Elles disparaissent : une seule hausse par exercice, la dernière.
 * Une séance légère ou de semaine allégée ne refait pas l'exercice.
 * @param {World} world @param {string} clientId @param {SessionLog} log @returns {World}
 */
function closeRaises(world, clientId, log) {
  if (log.mode === "legere" || log.deload === true) return world;
  const sets = setsOf(log);
  const stale = (/** @type {Decision} */ d) => isOpenRaise(d) && d.clientId === clientId && !!d.data && d.data.logId !== log.id && sets.some(s => s.itemId === d.data.itemId && !otherExercise(log, s, d.data.exerciseId));
  return arr(world.decisions).some(stale) ? { ...world, decisions: world.decisions.filter(d => !stale(d)) } : world;
}

/**
 * Hausses sans réponse que le temps a rendues sans objet (synchronisation) : l'exercice n'est plus dans le programme de
 * l'élève (programme modifié, nouveau cycle), ou l'élève n'a plus fait de séance depuis deux semaines (sa reprise sera
 * plus légère, engine/reprise.js). Même monde sinon. `mine` : seulement ces élèves (les autres se tiennent à jour ailleurs).
 * @param {World} world @param {number} now @param {(clientId: string) => boolean} [mine] @returns {World}
 */
export function pruneRaises(world, now, mine) {
  if (!arr(world.decisions).some(isOpenRaise)) return world;
  /** @type {Map<string, Set<string>|null>} */
  const items = new Map();
  const live = (/** @type {string} */ id) => {
    let v = items.get(id);
    if (v === undefined) {
      const c = clientOf(world, id), p = programFor(world, id);
      const today = c ? todayOf(c, now) : "", r = c ? repriseOf(daysOf(world, id), today) : null;
      v = !c || !p || (r && r.back === today) ? null : new Set(arr(p.sessions).flatMap(s => sessionItems(s).map(it => it.id)));
      items.set(id, v);
    }
    return v;
  };
  const keep = (/** @type {Decision} */ d) => { if (!isOpenRaise(d) || (mine && !mine(d.clientId))) return true; const v = live(d.clientId); return !!v && !!d.data && v.has(d.data.itemId); };
  return world.decisions.every(keep) ? world : { ...world, decisions: world.decisions.filter(keep) };
}

/**
 * Le coach laisse maintenant monter les charges seules (« Automatique ») : les hausses qui attendaient son accord
 * s'appliquent (leur règle était remplie), au lieu de rester bloquées (C09). Sauf quand ses séances n'ajoutent aucun poids
 * (`noRaise`) : rien n'a monté, et plus rien n'est à valider.
 * @param {World} world @returns {World}
 */
export function applyOpenRaises(world) {
  const go = (/** @type {Decision} */ d) => isOpenRaise(d) && rulesOf(world, d.clientId).autoProgression;
  const held = (/** @type {Decision} */ d) => noRaise(clientOf(world, d.clientId), daysOf(world, d.clientId));
  return arr(world.decisions).some(go) ? { ...world, decisions: world.decisions.flatMap(d => (!go(d) ? [d] : held(d) ? [] : [{ ...d, status: "appliquee" }])) } : world;
}

/**
 * Décisions de progression après une séance finie, ou arrêtée en route avec des séries : une par exercice dont la charge
 * change la prochaine fois. Rien si la séance était prudente ou légère (sauf une reprise après une coupure : la charge
 * remonte ensuite, engine/reprise.js), arrêtée pour une douleur ou une alerte, ni pour un exercice qui sollicite la zone
 * douloureuse du jour. Séance notée par le coach : seulement avec la règle « Avec mon accord », où aucune charge ne bouge
 * sans lui (C10) ; en automatique, il a mené la séance et voit déjà la suite.
 * @param {World} world @param {string} clientId @param {string} date @param {string} logId @param {number} now
 * @returns {World}
 */
export function progressionDecisions(world, clientId, date, logId, now) {
  const days = daysOf(world, clientId);
  const day = days[date];
  const log = logsOf(day).find(l => l.id === logId);
  if (!log || (log.status !== "faite" && log.status !== "abandonnee")) return world;
  world = closeRaises(world, clientId, log);
  const R = rulesOf(world, clientId);
  if ((log.mode && log.mode !== "normale" && !(log.reprise && log.mode === "prudente")) || log.deload === true) return world;
  if (log.stopReason || log.endReason === "douleur" || (log.by === "coach" && R.autoProgression)) return world;
  const session = sessionOfLog(world, clientId, log);
  if (!session) return world;
  const client = clientOf(world, clientId), program = programFor(world, clientId);
  // Programme changé pendant la séance : rien à proposer pour un exercice qui n'y est plus.
  const kept = log.session ? new Set(arr((program || { sessions: [] }).sessions).flatMap(s => sessionItems(s).map(it => it.id))) : null;
  const subbed = new Set(arr(log.subs).map(s => s && s.itemId));
  const sets = setsOf(log);
  // Le même exercice dans plusieurs séances (squat en A et en B) : la hausse dit laquelle, sinon le coach en lit deux pareilles.
  const elsewhere = new Set(arr((program || { sessions: [] }).sessions).filter(s => s.id !== session.id).flatMap(s => sessionItems(s).map(it => it.name)));
  /** @type {boolean|null} */
  let still = null;
  let w = world;
  for (const it of sessionItems(session)) {
    if (subbed.has(it.id) || !sets.some(s => s.itemId === it.id && !otherExercise(log, s, it.exerciseId)) || (kept && !kept.has(it.id))) continue;
    const ex = getExercise(it.exerciseId);
    if (ex && painOn(day && day.readiness, ex.zones)) continue;
    const before = shift(date, 1);
    const hist = itemHistory(days, it.id, it.exerciseId || null, before, 3, it.exerciseId);
    // Comme la prochaine séance la montrera (remontée, retour à une charge d'avant, « % du max »), sans la coupure éventuelle.
    const all = client ? targetHelp(client, days, it, it.id, it.exerciseId || null, before, before, program) : {};
    const t = nextTarget(hist, it, R, { exercise: ex || null, coachName: byPercent(it, ex) ? coachFirst(world) || undefined : undefined, level: client ? client.level : undefined, help: { ...all, elsewhere: undefined, back: undefined } });
    if ((t.kind !== "hausse" && t.kind !== "baisse" && !t.of) || !isNum(t.kg) || !isNum(t.lastKg) || t.kg === t.lastKg) continue;
    const up = t.kg > t.lastKg, ask = up && !R.autoProgression && !t.of;
    if (up && !ask && (still ??= noRaise(client, days))) continue; // sa prochaine séance n'ajoute aucun poids : jamais « appliquée ». Proposée, elle attend (`openProposals`).
    w = addDecision(w, {
      id: `dec_${clientId}_prog_${log.id}_${it.id}`, clientId, at: now, family: "progression", kind: up ? "hausse_charge" : "baisse_charge",
      title: `${it.name}${elsewhere.has(it.name) ? ` (${session.name})` : ""} : ${t.lastKg > 0 ? kgTxt(t.lastKg) : "sans poids"} → ${kgTxt(t.kg)}`, why: t.why, rule: t.of ? RULE_LABELS.pourcent : RULE_LABELS[R.progression] || RULE_LABELS.double,
      status: ask ? "proposee" : "appliquee",
      data: { itemId: it.id, logId: log.id, sessionId: log.sessionId, exerciseId: it.exerciseId || null, fromKg: t.lastKg, toKg: t.kg, date },
    });
  }
  return w;
}

/**
 * Décision logistique « exercice remplacé / retiré ». `safety` : adaptation de sécurité (« zone » : zone à ménager du
 * profil santé ; « douleur » : douleur du jour), jamais annulée d'un toucher (`isSafetyAdaptation`). `prev` : le
 * remplacement que celui-ci a pris (un exercice déjà remplacé pour le genou, puis remplacé à la main) : l'annuler le
 * remet, jamais l'exercice d'origine qu'il protégeait (EN-01).
 * @param {World} w @param {{clientId:string, logId:string, date:string, itemId:string, from:string, fromName:string,
 *   to:string|null, toName?:string, why:string, rule:string, zone?:string, safety?:'zone'|'douleur',
 *   prev?:{itemId:string, from:string, to:string, why:string}}} a @param {number} now
 */
export function substitutionDecision(w, a, now) {
  const base = `dec_${a.clientId}_sub_${a.logId}_${a.itemId}`;
  let id = base;
  for (let i = 2; decisionOf(w, id); i++) id = `${base}-${i}`;
  return addDecision(w, {
    id, clientId: a.clientId, at: now, family: "logistique", kind: a.to ? "exercice_remplace" : "exercice_retire",
    title: a.to ? `${a.fromName} → ${a.toName}` : `${a.fromName} retiré aujourd'hui`, why: a.why, rule: a.rule,
    status: "appliquee",
    data: { logId: a.logId, date: a.date, itemId: a.itemId, from: a.from, to: a.to, zone: a.zone || null, ...(a.safety ? { safety: a.safety } : {}), ...(a.prev ? { prev: a.prev } : {}) },
  });
}

/** Règle d'un remplacement imposé par une douleur (`painRule` des commandes) : « Douleur au-dessus … ». */
const PAIN_RULE = /^Douleur au-dessus\b/;

/**
 * Adaptation de sécurité : un exercice remplacé ou retiré pour protéger une zone à ménager du profil santé (règle santé,
 * `data.safety: "zone"`) ou une zone douloureuse (douleur signalée, `data.safety: "douleur"`). Elle ne s'annule jamais
 * d'un toucher, ni par l'élève, ni depuis un reçu du coach : pour la lever, on change le profil santé (zones à ménager)
 * ou la douleur du jour, et les séances suivantes suivent. Les décisions écrites avant `safety` se lisent à leur règle.
 * Ce que l'élève a noté de son cycle (`CYCLE_RULE`) : son choix à elle seule. L'élève l'annule d'un toucher, son coach jamais.
 * @param {Decision|null|undefined} d @param {'eleve'|'coach'} [by] qui annule
 */
export function isSafetyAdaptation(d, by = "eleve") {
  if (!d || (d.kind !== "exercice_remplace" && d.kind !== "exercice_retire")) return false;
  if (by === "coach" && isCycleWhy(d)) return true;
  const data = d.data || {};
  return data.safety === "zone" || data.safety === "douleur" || !!data.zone || d.rule === HEALTH_RULE || PAIN_RULE.test(d.rule || "");
}

/**
 * Séries déjà notées sur l'exercice de remplacement d'un « exercice remplacé » (dans la séance de la décision). Défaire
 * le remplacement les rangerait sous l'exercice d'avant (« Squat goblet — Fait » pour des séries de hip thrust) : une
 * annulation ne réécrit jamais des séries déjà faites.
 * @param {World} w @param {Decision} d @returns {number}
 */
export function doneOnReplacement(w, d) {
  const data = d && d.data ? d.data : {};
  if (!d || d.kind !== "exercice_remplace" || typeof data.date !== "string" || typeof data.logId !== "string") return 0;
  const log = logsOf(daysOf(w, d.clientId)[data.date]).find(l => l && l.id === data.logId);
  if (!log) return 0;
  // Chaque série garde l'exercice réellement fait (sans lui, une série notée après la décision est sur le remplaçant).
  return setsOf(log).filter(s => s && s.itemId === data.itemId && (s.exerciseId ? s.exerciseId === data.to : isNum(s.at) && s.at >= d.at)).length;
}

/**
 * Remplacement (ou retrait) d'un exercice qui n'est plus celui en vigueur : un autre, plus récent, a remplacé le même
 * exercice dans la même séance, ou le journal ne le porte plus. Seul le dernier s'annule (il remet le précédent) : défaire
 * un remplacement plus ancien changerait l'exercice actuel, séries déjà notées comprises, et ferait revenir plus tard le
 * choix d'une décision déjà annulée.
 * @param {World} w @param {Decision} d @returns {boolean}
 */
export function isSupersededReplacement(w, d) {
  if (!d || (d.kind !== "exercice_remplace" && d.kind !== "exercice_retire")) return false;
  const data = d.data || {};
  if (typeof data.logId !== "string" || typeof data.itemId !== "string" || typeof data.date !== "string") return true;
  /** @type {Decision|null} */
  let last = null;
  for (const x of arr(w.decisions)) {
    if (!x || x.clientId !== d.clientId || (x.kind !== "exercice_remplace" && x.kind !== "exercice_retire")) continue;
    if (x.status !== "appliquee" && x.status !== "approuvee") continue;
    const xd = x.data || {};
    if (xd.logId === data.logId && xd.itemId === data.itemId && (!last || x.at >= last.at)) last = x;
  }
  if (!last || last.id !== d.id) return true;
  const log = logsOf(daysOf(w, d.clientId)[data.date]).find(l => l && l.id === data.logId);
  const cur = log ? arr(log.subs).find(s => s && s.itemId === data.itemId) : null;
  return !cur || (cur.to || "") !== (data.to || "");
}

/**
 * Décision logistique « journée recalculée » (une par jour, mise à jour à chaque repas).
 * @param {World} w @param {string} clientId @param {string} date @param {{kcal:number, protein:number, left:{kcal:number, protein:number}, over:number}} n
 * @param {number} now
 */
export function dayRecalcDecision(w, clientId, date, n, now) {
  const id = `dec_${clientId}_jour_${date}`;
  const why = n.over > 0
    ? `Objectif du jour dépassé de ${num(n.over, 0)} kcal. Rien à compenser demain : on reprend simplement le plan.`
    : `Après ton repas, il te reste ${num(n.left.kcal, 0)} kcal et ${num(n.left.protein, 0)} g de protéines pour la journée.`;
  const data = { date, kcal: n.kcal, protein: n.protein, left: n.left, over: n.over };
  if (decisionOf(w, id)) return patchDecision(w, id, { why, data, at: now });
  return addDecision(w, { id, clientId, at: now, family: "logistique", kind: "journee_recalculee", title: "Journée recalculée", why, rule: "Portions du jour recalculées après chaque repas.", status: "appliquee", data });
}

/**
 * Décision de stratégie proposée à partir d'une proposition de bilan.
 * @param {World} w @param {string} clientId @param {Proposal} p @param {string} week @param {number} now
 */
export function proposalDecision(w, clientId, p, week, now) {
  const id = `dec_${clientId}_${p.kind}_${week}`;
  return addDecision(w, { id, clientId, at: now, family: "strategie", kind: p.kind, title: p.title, why: p.why, rule: p.rule, status: "proposee", data: p.data });
}

/** Prénom du coach (repli : « ton coach ») ; null en mode solo, où aucun texte ne parle d'un coach. @param {World} w */
const coachFirst = w => (w.coach ? w.coach.firstName || "ton coach" : null);

/**
 * Effets d'une décision approuvée (calories, volume, semaine allégée) + reçu dans le fil.
 * @param {World} w @param {Decision} d @param {number} now @returns {World}
 */
export function applyEffects(w, d, now) {
  const coach = coachFirst(w);
  const data = d.data || {};
  if (d.kind === "calories" && isNum(data.to)) {
    const floor = isNum(data.floorKcal) ? data.floorKcal : 0;
    const kcal = Math.max(floor, Math.round(data.to));
    const c = clientOf(w, d.clientId);
    const cur = coachTargetsOf(c);
    const protein = isNum(data.protein) ? data.protein : cur && cur.protein ? cur.protein : 0;
    // Cible fixée par le coach : `targets` (l'ancien objet rangé dans `nutrition` devient le mode « calories »).
    w = setClient(w, d.clientId, x => { const n = /** @type {any} */ ({ ...x, targets: { kcal, protein } }); if (x.nutrition && typeof x.nutrition === "object") n.nutrition = "calories"; return n; });
    return addMessage(w, { clientId: d.clientId, from: "app", at: now, kind: "evenement", text: `Nouvel objectif validé${coach ? ` par ${coach}` : ""} : ${num(kcal, 0)} kcal${protein ? ` et ${num(protein, 0)} g de protéines` : ""} par jour.`, decision: d.id }, now);
  }
  if (d.kind === "volume" && Array.isArray(data.items)) {
    // Seulement les exercices encore dans le programme en cours, à leur nombre de séries d'alors (C09) : jamais « une
    // série de plus » sur un exercice que l'élève ne fait plus. Aucun : rien ne change, rien n'est écrit.
    const p = programFor(w, d.clientId);
    const live = !p || p.id !== data.programId ? new Map() : new Map(arr(p.sessions).flatMap(s => sessionItems(s).map(it => /** @type {[string, any]} */ ([it.id, it.sets]))));
    const items = data.items.filter((/** @type {any} */ i) => i && live.get(i.itemId) === i.from);
    if (!p || !items.length) return w;
    const want = new Map(items.map((/** @type {any} */ i) => [i.itemId, i]));
    const next = {
      ...p, version: (p.version || 1) + 1, updatedAt: now,
      sessions: p.sessions.map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...b, items: b.items.map(it => { const x = want.get(it.id); return x && it.sets === x.from ? { ...it, sets: x.to } : it; }) })) })),
    };
    w = upsertProgram(w, next);
    return addMessage(w, { clientId: d.clientId, from: "app", at: now, kind: "evenement", text: `${coach ? `${coach} a validé` : "Validé"} : une série de plus sur ${joinFr(items.slice(0, 3).map((/** @type {any} */ i) => low(i.name)))}.`, decision: d.id }, now);
  }
  if (d.kind === "semaine_allegee" && typeof data.week === "string") {
    return addMessage(w, { clientId: d.clientId, from: "app", at: now, kind: "evenement", text: `Semaine allégée validée${coach ? ` par ${coach}` : ""}, à partir du lundi ${fmtDM(data.week)} : une série de moins et des charges −10 %.`, decision: d.id }, now);
  }
  return w;
}

/**
 * Défait les effets d'une décision (calories, volume, exercice remplacé pendant une séance en cours).
 * @param {World} w @param {Decision} d @returns {World}
 */
export function revertEffects(w, d) {
  const data = d.data || {};
  if (d.kind === "calories") {
    // Cible changée à la main depuis (par le coach, ou par l'élève seul) : elle reste, il n'y a plus rien à défaire.
    const cur = coachTargetsOf(clientOf(w, d.clientId)), floor = isNum(data.floorKcal) ? data.floorKcal : 0;
    const set = isNum(data.to) ? Math.max(floor, Math.round(data.to)) : null, had = data.before && isNum(data.before.protein) ? data.before.protein : 0;
    if (set !== null && (!cur || cur.kcal !== set || (cur.protein || 0) !== (isNum(data.protein) ? data.protein : had))) return w;
    const before = data.before && isNum(data.before.kcal) ? { kcal: data.before.kcal, protein: isNum(data.before.protein) ? data.before.protein : 0 } : undefined;
    return setClient(w, d.clientId, c => {
      const n = /** @type {any} */ ({ ...c });
      if (before) n.targets = before; else delete n.targets;
      if (n.nutrition && typeof n.nutrition === "object") n.nutrition = "calories";
      return n;
    });
  }
  if (d.kind === "volume" && Array.isArray(data.items)) {
    const p = arr(w.programs).find(x => x && x.id === data.programId);
    if (!p) return w;
    const want = new Map(data.items.map((/** @type {any} */ i) => [i.itemId, i]));
    return upsertProgram(w, {
      ...p, version: (p.version || 1) + 1,
      sessions: p.sessions.map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...b, items: b.items.map(it => { const x = want.get(it.id); return x && it.sets === x.to ? { ...it, sets: x.from } : it; }) })) })),
    });
  }
  if ((d.kind === "exercice_remplace" || d.kind === "exercice_retire") && typeof data.date === "string" && typeof data.logId === "string") {
    return setDay(w, d.clientId, data.date, day => {
      const logs = logsOf(day);
      const i = logs.findIndex(l => l.id === data.logId && l.status === "en_cours");
      if (i < 0) return day;
      const l = logs[i];
      // Seulement si ce remplacement est celui en vigueur (voir `isSupersededReplacement`).
      const cur = arr(l.subs).find(s => s && s.itemId === data.itemId);
      if (!cur || (cur.to || "") !== (data.to || "")) return day;
      const subs = arr(l.subs).filter(s => s && s.itemId !== data.itemId);
      // Le remplacement d'avant revient (variante pour une zone à ménager…), jamais l'exercice d'origine.
      const prev = data.prev;
      if (prev && typeof prev === "object" && prev.itemId === data.itemId) subs.push({ ...prev });
      const sessions = logs.slice();
      sessions[i] = { ...l, subs };
      return { ...day, sessions };
    });
  }
  return w;
}

/** Une annulation dans la demi-heure, sans rien d'autre dans le fil : une hésitation, le mot d'avant est retiré. */
const UNDO_QUIET_MS = 30 * 60000;
/**
 * Accord annulé (calories, volume, semaine allégée) : le fil disait « Semaine allégée validée… » à l'élève, il dit aussi
 * que c'est annulé et ce qui vaut maintenant. Juste après, sans autre message depuis : le mot de l'accord est retiré.
 * @param {World} w  monde après `revertEffects` @param {Decision} d @param {number} now @returns {World}
 */
export function undoNotice(w, d, now) {
  if (!["calories", "volume", "semaine_allegee"].includes(d.kind)) return w;
  const thread = arr(w.messages).filter(m => m && m.clientId === d.clientId);
  const said = thread.find(m => m.decision === d.id);
  if (said && said === thread[thread.length - 1] && now - said.at >= 0 && now - said.at <= UNDO_QUIET_MS) return { ...w, messages: arr(w.messages).filter(m => m !== said) };
  const coach = coachFirst(w), by = coach ? ` par ${coach}` : "";
  const t = d.kind === "calories" ? coachTargetsOf(clientOf(w, d.clientId)) : null;
  const text = d.kind === "semaine_allegee" ? `Semaine allégée annulée${by} : tes séances reprennent comme prévu.`
    : d.kind === "volume" ? `La série de plus est annulée${by} : ton programme redevient comme avant.`
    : t && t.kcal ? `Changement annulé${by} : ton objectif revient à ${num(t.kcal, 0)} kcal${t.protein ? ` et ${num(t.protein, 0)} g de protéines` : ""} par jour.` : `Objectif de calories annulé${by}.`;
  return addMessage(w, { clientId: d.clientId, from: "app", at: now, kind: "evenement", text }, now);
}

/* ---------------- Annuler : seulement si cela défait vraiment quelque chose ---------------- */

/** Agenda d'aujourd'hui et des deux semaines à venir, en une chaîne comparable. @param {World} w @param {Client} c @param {number} now */
function agendaSig(w, c, now) {
  const ag = agenda(c, programFor(w, c.id), daysOf(w, c.id), rulesOf(w, c.id), now, { decisions: w.decisions });
  return ag.days.filter(x => x.date >= ag.date).map(x => `${x.date}:${x.status}:${x.sessionId || ""}:${x.express ? 1 : 0}:${x.optional ? 1 : 0}`).join("|");
}
/**
 * Séance telle que l'élève la verrait à l'instant `t` (exercices, retraits, charges prévues), en une chaîne comparable.
 * Une séance déjà faite ce jour-là ne se refait pas : rien à comparer.
 * @param {World} w @param {Client} c @param {number} t @param {string} [sessionId] @param {string} [itemId]
 */
function planSig(w, c, t, sessionId, itemId) {
  const p = sharedPlan(c, programFor(w, c.id), daysOf(w, c.id), rulesOf(w, c.id), t, { decisions: w.decisions, sessionId });
  if (p.log && p.log.status !== "en_cours") return "faite";
  const items = itemId ? p.items.filter(i => i.itemId === itemId) : p.items;
  return `${items.map(i => `${i.itemId}:${i.exerciseId || ""}:${i.sets.map(s => `${isNum(s.kg) ? s.kg : ""}/${isNum(s.reps) ? s.reps : ""}`).join(",")}`).join("|")}#${p.removed.map(r => r.itemId).join(",")}`;
}
/** Séries prévues des exercices d'un programme. @param {World} w @param {unknown} programId */
function setsSig(w, programId) {
  const p = arr(w.programs).find(x => x && x.id === programId);
  return p ? JSON.stringify(arr(p.sessions).map(s => arr(s && s.blocks).map(b => arr(b && b.items).map(it => it && it.sets)))) : "";
}

/**
 * L'annulation de `d` changerait-elle vraiment quelque chose ? On l'applique pour de faux (statut « annulee » et
 * `revertEffects`) et on compare ce qu'elle doit défaire : l'agenda à venir (séances décalées, sautées, express…), la
 * séance en cours (exercice remplacé ou retiré), la charge prévue la prochaine fois (hausse ou baisse), l'objectif
 * calorique, les séries du programme, la semaine allégée à venir. Faux pour une journée recalculée, un remplacement
 * d'une séance finie, une adaptation de sécurité (zone à ménager, douleur : `isSafetyAdaptation`), un remplaçant sur
 * lequel des séries sont déjà notées (`doneOnReplacement`), un remplacement qu'un autre a remplacé depuis
 * (`isSupersededReplacement`), une hausse déjà dépassée par une séance plus récente.
 * `by` : qui annule ; l'élève n'annule que la logistique (comme `undoDecision`).
 * @param {World} world @param {Decision} d @param {number} now @param {'eleve'|'coach'} [by]
 */
export function canUndo(world, d, now, by = "eleve") {
  if (!d || (d.status !== "appliquee" && d.status !== "approuvee")) return false;
  if (by !== "coach" && d.family !== "logistique") return false;
  const c = clientOf(world, d.clientId);
  if (!c) return false;
  const data = d.data || {};
  const agendaKind = AGENDA_KINDS.includes(d.kind);
  const known = agendaKind || ["exercice_remplace", "exercice_retire", "hausse_charge", "baisse_charge", "calories", "volume", "semaine_allegee"].includes(d.kind);
  if (!known) return false; // journée recalculée… : rien à défaire
  if (d.kind === "semaine_allegee") return d.status === "approuvee" && typeof data.week === "string" && data.week >= mondayOf(todayOf(c, now));
  if (isSafetyAdaptation(d, by) || doneOnReplacement(world, d) > 0 || isSupersededReplacement(world, d)) return false;
  const after = revertEffects(patchDecision(world, d.id, { status: "annulee" }), d);
  if (agendaKind) return agendaSig(world, c, now) !== agendaSig(after, c, now);
  if (d.kind === "exercice_remplace" || d.kind === "exercice_retire") return after !== world && planSig(world, c, now) !== planSig(after, c, now);
  if (d.kind === "hausse_charge" || d.kind === "baisse_charge") {
    if (typeof data.sessionId !== "string" || typeof data.itemId !== "string") return false;
    // Aujourd'hui (si la séance n'est pas déjà faite) et demain : la charge prévue de l'exercice change-t-elle ? Une
    // séance plus récente du même exercice a pu dépasser la décision.
    const next = at(shift(todayOf(c, now), 1), 12, 0, tzOf(c));
    return [now, next].some(t => planSig(world, c, t, data.sessionId, data.itemId) !== planSig(after, c, t, data.sessionId, data.itemId));
  }
  if (d.kind === "calories") {
    const n = (/** @type {World} */ w) => JSON.stringify(coachTargetsOf(clientOf(w, c.id)));
    return n(world) !== n(after);
  }
  return setsSig(world, data.programId) !== setsSig(after, data.programId); // volume
}

/**
 * Reçus des décisions des 7 derniers jours pour l'élève (les plus récents d'abord). `canUndo` : « Annuler » défait
 * vraiment quelque chose (voir `canUndo`) ; `opts.by` : qui regarde (`'eleve'` par défaut ; `'coach'` peut aussi
 * annuler une progression ou une stratégie validée, et ne lit que ce que l'élève partage : `coachDecision`, shared.js).
 * @param {World} world @param {string} clientId @param {number} now @param {{by?:'eleve'|'coach'}} [opts]
 * @returns {{decision:Decision, canUndo:boolean, text:string}[]}
 */
export function receiptsFor(world, clientId, now, opts = {}) {
  const from = now - 7 * 86400000;
  const by = opts.by === "coach" ? "coach" : "eleve";
  return arr(world.decisions)
    .filter(d => d && d.clientId === clientId && d.at >= from && d.at <= now && d.status !== "proposee" && d.status !== "refusee")
    .filter(d => d.family !== "strategie" || d.status === "approuvee")
    // Le coach ne lit que ce que l'élève partage (VE-10) : ni « il te reste 840 kcal » de repas privés, ni une raison qui
    // cite un poids dont le partage a été coupé depuis.
    .filter(d => by !== "coach" || d.kind !== "journee_recalculee" || coachSees(clientOf(world, clientId), "nutrition"))
    .sort((a, b) => b.at - a.at)
    .map(d => { const x = by === "coach" ? coachDecision(world, d) : d; return { decision: x, canUndo: canUndo(world, d, now, by), text: by === "coach" ? x.why : studentWhy(d, clientOf(world, clientId)) }; });
}
