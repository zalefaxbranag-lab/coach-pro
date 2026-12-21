// @ts-check
/**
 * Séance du jour : ce que l'élève doit faire, chiffré série par série, avec le mode (normale, prudente, légère) et sa
 * raison, les remplacements d'exercices (zone douloureuse → alternative du coach, sinon retrait), et pour les niveaux
 * Complet et Expert les cibles nutrition du jour. Les valeurs sont préremplies depuis la dernière fois + progression.
 */
import { getExercise, alternativesFor, defaultPrescription } from "../domain/exercises.js";
import { sessionMinutes } from "../domain/program.js";
import { needsClearance, CLEARANCE_WAIT } from "../domain/health.js";
import { agenda } from "./agenda.js";
import { readinessMode, painOf, zoneAu, longPain } from "./readiness.js";
import { itemHistory, nextTarget } from "./progression.js";
import { nutritionFor, nutritionModeOf } from "./nutrition.js";
import { normRules, isNum, round05, sessionOf, logsOf, setsOf, openLog, clientOf, daysOf, programFor, rulesOf, todayOf, ageAt, rulesKey, carriedLog, LIVE_MS, roundSec, dn, kn, mondayDn } from "./util.js";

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
 *   sub?:{from:string, fromName:string, to:string, toName:string, why:string}, done:number, alternatives:string[] }} PlanItem
 */
/** @typedef {{ id:string, type:string, rounds?:number, minutes?:number, restSec?:number, text?:string, items:PlanItem[] }} PlanBlock */
/** @typedef {import("./nutrition.js").DayNutrition} DayNutrition */
/**
 * @typedef {{ date:string, kind:'seance'|'repos'|'faite', why:string, sessionId?:string, name?:string, minutes?:number,
 *   express?:boolean, optional?:boolean, inProgress?:boolean, logId?:string, log?:SessionLog|null, deload?:boolean,
 *   mode:Mode, modeWhy:string, readiness:Readiness|null, sick:boolean, blocks:PlanBlock[], items:PlanItem[],
 *   substitutions:{itemId:string, from:string, to:string, toName:string, why:string}[],
 *   removed:{itemId:string, name:string, why:string}[], setsPlanned:number, setsDone:number,
 *   nutrition?:DayNutrition|null, agenda:Agenda, consult?:string, clearance?:boolean }} TodayPlan
 */

/** Zones sollicitées par un exercice. @param {string|undefined} exId */
export const zonesOf = exId => { const e = getExercise(exId); return e ? e.zones : []; };

/**
 * Mobilité douce, dernier recours d'un remplacement : l'exercice « mobilite-douce » s'il entre un jour dans la
 * bibliothèque, sinon un mouvement de mobilité simple, dans cet ordre.
 */
const SOFT = ["mobilite-douce", "chat-vache", "rotation-thoracique", "cercles-epaules", "mobilite-chevilles", "etirement-nuque", "respiration"];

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
 * @param {Item} item @param {string[]} avoid @param {Set<string>} [taken]
 * @returns {{ex:Exercise, byCoach:boolean, soft?:boolean}|null}
 */
export function alternativeFor(item, avoid, taken) {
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
  if (pick) return pick;
  for (const id of SOFT) {
    const e = getExercise(id);
    if (e && !bad(e) && free({ ex: e })) return { ex: e, byCoach: false, soft: true };
  }
  return null;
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
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean }} [opts]
 *   coachName : prénom du coach pour les textes ; solo : mode sans coach, aucun texte ne parle d'un coach.
 * @returns {TodayPlan}
 */
export function todayPlan(client, program, days, rules, now, opts = {}) {
  return copyPlan(sharedPlan(client, program, days, rules, now, opts));
}

/**
 * Même chose que `todayPlan`, sans copie : réservé au moteur, qui ne modifie jamais la séance reçue.
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} rules @param {number} now
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean }} [opts]
 * @returns {TodayPlan}
 */
export function sharedPlan(client, program, days, rules, now, opts = {}) {
  const R = normRules(rules);
  // Mémo : mêmes objets (élève, programme, journal, décisions), même jour et mêmes options → même séance.
  const memo = days && typeof days === "object" ? planMemoOf(days) : null;
  const today = todayOf(client, now);
  // Séance d'hier encore en cours (moins de 12 h) : elle passe avant celle du jour, et entre dans la clé du mémo.
  const carried = days && typeof days === "object" && !openLog(days[today]) ? carriedLog(days, today, now) : null;
  const key = `${client && client.id}|${today}|${rulesKey(R)}|${opts.sessionId || ""}|${opts.mode || ""}|${opts.coachName || ""}|${opts.solo ? 1 : 0}|${carried ? carried.log.id : ""}`;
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
 * @param {{ decisions?:Decision[], sessionId?:string, mode?:Mode, agenda?:Agenda, coachName?:string, solo?:boolean }} opts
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
  let doneLog = open ? null : logsOf(day).find(l => l.status === "faite" || (l.status === "abandonnee" && setsOf(l).length > 0)) || null;
  // Deuxième séance de la journée (K10) : une autre séance choisie ne reprend rien de celle déjà faite.
  if (doneLog && opts.sessionId && opts.sessionId !== doneLog.sessionId) doneLog = null;
  const log = open || doneLog;
  const readiness = logDay && logDay.readiness ? logDay.readiness : null;
  const sick = !!(logDay && logDay.sick);
  // Prénom du coach ; « ton coach » s'il est inconnu ; null en solo (textes sans coach).
  const coach = opts.solo ? null : opts.coachName || "ton coach";
  /** @type {Session|null} */
  let session = null;
  if (opts.sessionId) session = sessionOf(program, opts.sessionId);
  else if (log) session = sessionOf(program, log.sessionId);
  else if (ag.today.kind === "seance" && ag.today.sessionId) session = sessionOf(program, ag.today.sessionId);
  const express = !opts.sessionId && !log && !!ag.today.express;
  // Zones sollicitées par la séance prévue
  const zonesUsed = new Set();
  if (session) for (const b of session.blocks || []) for (const it of b.items || []) for (const z of zonesOf(it.exerciseId)) zonesUsed.add(z);
  const rm = readinessMode(readiness, R, { sick, zones: [...zonesUsed] });
  /** @type {Mode} */
  let mode = rm.mode, modeWhy = rm.why;
  // Feu vert d'un médecin attendu (« oui » à l'avis du médecin, à la poitrine ou au malaise) : séance douce, sans choix,
  // tant que le feu vert n'est pas déclaré. Une séance déjà commencée garde son mode ; le repos reste le repos.
  const waitClear = needsClearance(client && client.health);
  if (log && log.mode) { mode = log.mode; if (mode !== rm.mode) modeWhy = mode === "prudente" && rm.pain ? rm.why.replace(/^Gêne légère/, "Douleur") : chosenWhy(mode); }
  else if (waitClear && rm.mode !== "repos") { mode = "legere"; modeWhy = CLEARANCE_WAIT; }
  else if (opts.mode && ["normale", "prudente", "legere"].includes(opts.mode)) { if (opts.mode !== rm.mode) modeWhy = chosenWhy(opts.mode); mode = opts.mode; }
  const pain = painOf(readiness);
  const painZones = pain && pain.score > 0 ? [pain.zone] : [];
  const subZones = mode === "prudente" && pain && pain.score >= R.painThreshold ? [pain.zone] : [];
  const deload = isDeloadWeek(opts.decisions, client.id, today);
  /** @type {PlanBlock[]} */
  const blocks = [];
  /** @type {TodayPlan["substitutions"]} */
  const substitutions = [];
  /** @type {TodayPlan["removed"]} */
  const removed = [];
  const logSubs = log && Array.isArray(log.subs) ? log.subs : [];
  const logSets = log ? setsOf(log) : [];
  // Exercices déjà au programme de la séance : un remplacement évite de les doubler.
  const taken = new Set();
  if (session) for (const b of session.blocks || []) for (const it of (b && b.items) || []) if (it && it.exerciseId) taken.add(it.exerciseId);
  for (const s of logSubs) if (s && s.to) taken.add(s.to);
  let budget = express ? 4 : Infinity;
  if (session && mode !== "repos") {
    for (const b of session.blocks || []) {
      if (!b) continue;
      if (express && !["series", "superset", "circuit"].includes(b.type)) continue;
      if (mode === "legere" && b.type !== "mobilite") continue;
      /** @type {PlanBlock} */
      const pb = { id: b.id, type: b.type, items: [] };
      if (isNum(b.rounds)) pb.rounds = b.rounds;
      if (isNum(b.minutes)) pb.minutes = b.minutes;
      if (isNum(b.restSec)) pb.restSec = b.restSec;
      if (b.text) pb.text = b.text;
      for (const it of b.items || []) {
        if (!it || typeof it.id !== "string") continue;
        if (budget <= 0) break;
        let exId = it.exerciseId, name = it.name || "Exercice";
        /** @type {PlanItem["sub"]} */
        let sub;
        const ls = logSubs.find(s => s && s.itemId === it.id);
        if (ls) {
          if (!ls.to) { removed.push({ itemId: it.id, name, why: ls.why || "Retiré pour aujourd'hui." }); continue; }
          const e = getExercise(ls.to);
          sub = { from: ls.from || exId || "", fromName: name, to: ls.to, toName: e ? e.name : ls.to, why: ls.why || "Exercice remplacé." };
        } else if (subZones.length && zonesOf(exId).some(z => subZones.includes(z)) && !logSets.some(x => x && x.itemId === it.id)) {
          // Un exercice déjà commencé (séries notées) reste tel qu'il a été fait : seul ce qui vient est remplacé.
          const alt = alternativeFor(it, subZones, taken);
          if (!alt) { removed.push({ itemId: it.id, name, why: `Retiré aujourd'hui : sollicite la zone douloureuse, et aucune alternative n'est prévue.` }); continue; }
          sub = { from: exId || "", fromName: name, to: alt.ex.id, toName: alt.ex.name, why: `Douleur ${zoneAu(subZones[0])} : exercice remplacé, ${name} → ${alt.ex.name}${alt.soft ? " (mobilité douce)" : alt.byCoach ? (coach ? `, l'alternative prévue par ${coach}` : ", l'alternative prévue dans ton programme") : ""}.` };
        }
        if (sub) { substitutions.push({ itemId: it.id, from: sub.from, to: sub.to, toName: sub.toName, why: sub.why }); exId = sub.to; name = sub.toName; taken.add(sub.to); }
        const ex = getExercise(exId);
        const unit = ex ? ex.unit : isNum(it.sec) && !it.reps ? "sec" : isNum(it.m) && !it.reps ? "m" : "reps";
        const hist = sub ? itemHistory(D, null, exId, today, 3) : itemHistory(D, it.id, exId || null, today, 3, it.exerciseId);
        // Raisons qui interdisent une hausse aujourd'hui
        let hold = "";
        const hurt = painZones.find(z => (ex ? ex.zones : []).includes(z));
        if (hurt) hold = `Douleur ${zoneAu(hurt)} aujourd'hui : pas de hausse de charge sur cet exercice.`;
        else if (mode === "prudente") hold = "Séance prudente : on garde la même charge.";
        else if (deload) hold = "Semaine allégée : pas de hausse de charge.";
        else if (!sub && hist.length) {
          const lastH = hist[hist.length - 1];
          const lastPain = painOf(D[lastH.date] && D[lastH.date].readiness);
          if (lastH.mode && lastH.mode !== "normale") hold = "Dernière séance adaptée : on garde la même charge.";
          else if (lastPain && lastPain.score > 0 && ex && ex.zones.includes(lastPain.zone)) hold = `Douleur ${zoneAu(lastPain.zone)} la dernière fois : on garde la même charge.`;
          else if (lastH.by !== "coach") {
            const dec = progressionDecision(opts.decisions, client.id, it.id, lastH.logId);
            if (dec && dec.status === "proposee") hold = coach ? `Hausse proposée à ${coach} : même charge en attendant son accord.` : "Hausse en attente : même charge pour l'instant.";
            else if (dec && dec.status === "refusee") hold = coach ? `${coach === "ton coach" ? "Ton coach préfère" : `${coach} préfère`} garder la même charge pour l'instant.` : "Hausse écartée : même charge pour l'instant.";
            else if (dec && dec.status === "annulee") hold = "Hausse annulée : même charge.";
            else if (!dec && !R.autoProgression) hold = coach ? `Hausse à valider par ${coach} : même charge pour l'instant.` : "Hausse en attente : même charge pour l'instant.";
          }
        }
        // Prescription de base, ou celle de l'exercice de remplacement (la sienne s'il se mesure autrement, S-P2-9)
        /** @type {Item} */
        const presc = !sub ? it : ex ? replacementItem(it, ex, b) : { ...it, exerciseId: exId, name, kg: undefined };
        const target = nextTarget(hist, presc, R, { exercise: ex || null, hold, coachName: coach || undefined, block: b.type });
        let n = plannedSets(b, presc);
        // Mobilité de remplacement hors bloc enchaîné : jamais plus de séries que sa prescription (2 au plus).
        if (presc !== it && ex && ex.region === "mobilite" && !CHAINED.has(b.type) && isNum(presc.sets)) n = Math.min(n, presc.sets);
        if (mode === "prudente" || deload) n = Math.max(n ? 1 : 0, n - 1);
        if (express) n = Math.min(n, 2);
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
        const rest = isNum(presc.restSec) ? presc.restSec : b.restSec;
        if (isNum(rest)) pi.restSec = rest;
        if (presc.note) pi.note = presc.note;
        if (presc.tempo) pi.tempo = presc.tempo;
        if (isNum(presc.rir)) pi.rir = mode === "prudente" ? presc.rir + 1 : presc.rir;
        pb.items.push(pi);
        budget--;
      }
      if (pb.items.length || (b.type === "texte" && b.text)) blocks.push(pb);
    }
    if (mode === "legere") blocks.push({ id: `legere-${today}`, type: "texte", text: "Marche ou vélo tranquille, 20 à 30 min, en pouvant parler. Puis quelques minutes de mobilité.", items: [] });
  }
  const items = blocks.flatMap(b => b.items);
  const setsPlanned = items.reduce((s, it) => s + it.sets.length, 0);
  let minutes;
  if (session) minutes = express ? 20 : mode === "legere" ? 30 : Math.max(5, Math.round(minutesOf(session) * (mode === "prudente" || deload ? 0.85 : 1) / 5) * 5);
  let kind = ag.today.kind, why = ag.today.why;
  if (opts.sessionId && !log) { kind = "seance"; why = session ? `Séance choisie : ${session.name}.` : why; }
  if (open && logDay !== day) { kind = "seance"; why = `Séance en cours : ${open.name || (session && session.name) || "Séance"}.`; }
  /** @type {TodayPlan} */
  const plan = {
    date: today, kind, why, mode, modeWhy, readiness, sick, blocks, items, substitutions, removed, setsPlanned,
    setsDone: logSets.length, agenda: ag, log,
  };
  if (session) { plan.sessionId = session.id; plan.name = session.name; plan.minutes = minutes; }
  if (express) plan.express = true;
  if (ag.today.optional && !opts.sessionId && !(open && logDay !== day)) plan.optional = true;
  if (open) { plan.inProgress = true; plan.logId = open.id; } else if (doneLog) plan.logId = doneLog.id;
  if (deload) plan.deload = true;
  if (waitClear) plan.clearance = true;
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
  return todayPlan(c, programFor(world, clientId), daysOf(world, clientId), rulesOf(world), now, { ...opts, decisions: world.decisions, coachName, solo: !world.coach });
}

/**
 * Séance en cours d'un élève, commencée il y a moins de 12 h : celle du jour, ou celle d'hier qui a passé minuit ou la
 * frontière de 4 h (`date` = jour où elle a commencé, à passer aux commandes). Sinon null.
 * @param {World} world @param {string} clientId @param {number} now
 * @returns {{ log:SessionLog, date:string, setsDone:number, setsPlanned:number, name:string, startedAt:number }|null}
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
  return { log, date: f.date, setsDone: setsOf(log).length, setsPlanned: plan ? Math.max(plan.setsPlanned, setsOf(log).length) : setsOf(log).length, name: log.name, startedAt: log.startedAt };
}

export { ageAt };
