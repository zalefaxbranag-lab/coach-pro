// @ts-check
/**
 * Chiffres d'une période (assiduité, séances faites/prévues, tonnage, records, poids, forme, douleurs, repas).
 * Jamais de NaN, d'infini ni de valeur négative (sauf la pente du poids, qui a un signe). Une valeur absente faute
 * de données reste `undefined`. Vue du coach : ce que l'élève ne partage pas est retiré.
 */
import { scheduleOf, scheduleAt, moveAt, pastRhythms, pairMadeUp, easedOn } from "./agenda.js";
import { isNum, roundTo, mean, dn, kn, wdn, mondayDn, isKey, logsOf, setsOf, countsForAgenda, programStart, awaitingInvite, hasCounted, visitsOf, twinOf, sessionOf, inPersonOn, rdvOf } from "./util.js";
import { painListOf } from "./readiness.js";
import { isRecordSet } from "./progression.js";
import { activeMinutes, setCounts } from "./session.js";
import { pausesOf, offIn } from "./pause.js";
import { detourOn, detoursOf } from "./detour.js";
import { excusedBy } from "./excused.js";
import { alertsOf } from "./alerts.js";
import { coachDays } from "./shared.js";
import { habitsOf } from "./habits.js";
import { soundWeighIns } from "./weight.js";
import { hasMeasure, measuresIn } from "./measures.js";
import { mealNums } from "../domain/plausible.js";

// Le poids (pesées, tendance, perte trop rapide) vit dans weight.js ; mêmes noms qu'avant ici.
export { weighIns, rapidLoss } from "./weight.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/**
 * Entrée hors programme (`day.free[]`, champ ajouté par le moteur) : séries dictées ou faites en plus du programme.
 * @typedef {{ id:string, at:number, name:string, exerciseId?:string, sets:{reps?:number, kg?:number, sec?:number, m?:number}[],
 *   by:'eleve'|'coach' }} FreeLog
 */
/**
 * @typedef {{ from:string, to:string, planned:number, done:number, adherence:number, missed:string[], sessions:number,
 *   abandoned:number, short?:number, byCoach:number, sets:number, tonnage:number, tonnagePrev:number,
 *   prs:{date:string, exerciseId:string, name:string, kg?:number, reps?:number, sec?:number}[],
 *   weightAvg?:number, weightPrevAvg?:number, weightSlope?:number, weightLast?:number, weighIns:number,
 *   readinessAvg?:number, formHalf?:import("../lib/types.js").FormHalf, readinessDays:number,
 *   pains:{zone:string, score:number, date:string, note?:string, seuil?:number}[], loggedDays:number, mealsDays:number, kcalAvg?:number,
 *   proteinAvg?:number, rpeAvg?:number, habits?:{ habit:string, days:number }[], lastActivityAt:number|null, freeSets:number,
 *   deload?:boolean, prevDeload?:boolean, measures?:import("../lib/types.js").CheckinMetrics["measures"] }} Metrics
 * done, sessions : séances qui comptent (`countsForAgenda`) : terminées, ou arrêtées en route avec au moins une série
 * notée (VE-13). Un seul compte partout : l'agenda, l'élève, la file, la fiche et le bilan. Une séance arrêtée à 14 séries
 * sur 17 a été faite : dire « 0 sur 3 » à qui s'est entraîné trois fois est faux, et décourage. abandoned : combien, parmi
 * elles, se sont arrêtées avant la fin ; le bilan le dit à côté, le coach ne perd pas l'information. short : combien l'élève a
 * faites en version courte, faute de temps (`shortVersion`) : dit de même.
 * deload / prevDeload : une séance de semaine allégée dans la période / dans la période d'avant (le volume se compare
 * alors à une semaine plus légère, ou l'est lui-même).
 * prs : au plus un record par exercice (sa meilleure série de la période), dans l'ordre des dates, les PRS_MAX plus
 * récents seulement : « 3 records » se lit, « 9 records » noie l'information.
 */

/**
 * Régression linéaire du poids : pente en kg par semaine (au moins 3 pesées sur 5 jours ou plus).
 * @param {{d:number, kg:number}[]} pts
 */
export function slopePerWeek(pts) {
  if (pts.length < 3) return undefined;
  const span = pts[pts.length - 1].d - pts[0].d;
  if (span < 5) return undefined;
  const mx = mean(pts.map(p => p.d)) || 0, my = mean(pts.map(p => p.kg)) || 0;
  let num = 0, den = 0;
  for (const p of pts) { num += (p.d - mx) * (p.kg - my); den += (p.d - mx) ** 2; }
  if (!(den > 0)) return undefined;
  const s = (num / den) * 7;
  return Number.isFinite(s) ? roundTo(s, 2) : undefined;
}

/** @type {FreeLog[]} */
const NO_FREE = Object.freeze(/** @type {any} */ ([]));
/** Records listés au plus dans une période (un par exercice). */
export const PRS_MAX = 5;
/** Valeur d'un record pour garder le meilleur d'un exercice : la charge d'abord, puis les répétitions, puis les secondes. @param {{kg?:number, reps?:number, sec?:number}} p */
const prScore = p => (isNum(p.kg) ? p.kg * 1e6 : 0) + (isNum(p.reps) ? p.reps * 1e3 : 0) + (isNum(p.sec) ? p.sec : 0);
/**
 * Séries hors programme d'une journée (`day.free`, notées par `logFreeSet`), entrées valides seulement.
 * @param {Day|undefined} d @returns {FreeLog[]}
 */
export function freeOf(d) {
  const list = d ? /** @type {any} */ (d).free : undefined;
  if (!Array.isArray(list) || !list.length) return NO_FREE;
  return list.every(isFree) ? list : list.filter(isFree);
}
/** @param {any} e @returns {e is FreeLog} */
const isFree = e => !!e && typeof e === "object" && typeof e.id === "string" && Array.isArray(e.sets);

/** Une journée porte-t-elle une saisie de l'élève ? @param {Day|undefined} d */
export function dayHasEntry(d) {
  if (!d) return false;
  if (d.readiness || (d.weight && d.weight.by !== "coach") || hasMeasure(d, true) || d.sick || d.cycle || (Array.isArray(d.meals) && d.meals.length) || (d.habits && Object.keys(d.habits).length)) return true;
  if (freeOf(d).some(e => e.by !== "coach") || alertsOf(d).length) return true;
  return logsOf(d).some(l => l.by !== "coach" && (setsOf(l).length > 0 || l.status === "faite"));
}
/** Dernier instant d'une saisie de l'élève dans une journée (0 si aucune). @param {Day|undefined} d */
export function lastEntryAt(d) {
  if (!d) return 0;
  let t = 0;
  const up = (/** @type {unknown} */ v) => { if (isNum(v) && v > t) t = v; };
  up(d.backAt); // ce jour-là, un jour passé a été noté ou corrigé (engine/hier.js)
  if (d.readiness) up(d.readiness.at);
  // Une pesée, un tour pris par le coach : ce n'est pas l'élève qui a ouvert l'app.
  if (d.weight && d.weight.by !== "coach") up(d.weight.at);
  for (const m of Object.values(d.measures || {})) if (m && m.by !== "coach") up(m.at);
  for (const m of Array.isArray(d.meals) ? d.meals : []) up(m && m.at);
  for (const e of freeOf(d)) if (e.by !== "coach") up(e.at);
  for (const a of alertsOf(d)) up(a.at); // un signe grave signalé : l'élève a donné signe de vie (VE-01)
  for (const x of logsOf(d)) {
    const l = x.by === "coach" ? x.was : x; // reprise par le coach (V5C-05) : ce que l'élève y avait noté reste un signe de vie
    if (!l) continue;
    for (const s of setsOf(l)) up(s.at);
    if (setsOf(l).length || l.status === "faite") { up(l.startedAt); up(l.endedAt); }
  }
  return t;
}

/**
 * Séances prévues sur une période (jours ≤ `today` ; aujourd'hui compte seulement si une séance y est faite). Les jours
 * d'avant le programme en cours se jugent avec le rythme du programme d'avant (`client.pastPrograms`) ; sans lui, ils
 * sont neutres (une séance faite compte comme prévue, rien n'est manqué).
 * La toute première séance de l'élève, proposée dès l'arrivée un jour sans séance prévue, compte comme prévue une fois faite.
 *
 * `o.begun` : sans les séances prévues avant la toute première du programme en cours (« Avant la 1re séance » dans la fiche,
 * `waiting` au bilan) : rien n'y est « pas fait ». `o.ahead` : jusqu'à `to`, jours à venir compris (l'objectif d'une semaine
 * en cours, `weekGoal`) : le même total que donnera le bilan si rien ne change d'ici là.
 * @param {Client} client @param {Program|null|undefined} program @param {Record<string, Day>} days
 * @param {string} from @param {string} to @param {string} [today] @param {{ begun?:boolean, ahead?:boolean }} [o]
 * @returns {{planned:number, missed:string[]}}
 */
export function plannedIn(client, program, days, from, to, today, o = {}) {
  const sc = scheduleOf(program);
  const since = isKey(client.since) ? client.since : from;
  const a0 = Math.max(dn(from), dn(since));
  let b = dn(to);
  const t = today ? dn(today) : b + 1;
  if (b > t && !o.ahead) b = t;
  const active = (!client.status || client.status === "actif") && !awaitingInvite(client, days);
  if (!active || !program || !Array.isArray(program.sessions) || !program.sessions.length || b < a0) return { planned: 0, missed: [] };
  let planned = 0;
  /** @type {string[]} */
  const missed = [];
  // Séances en plus du planning, et jours manqués qu'elles rattrapent dans la même semaine (`pairMadeUp`, C15).
  /** @type {number[]} */
  const extra = [], lost = /** @type {number[]} */ ([]);
  /** Jours prévus laissés au repos : la séance de la veille en tient lieu (`easedOn`, EL1-16). @type {Set<number>} */
  const eased = new Set();
  /** Séances prévues avant la toute première du programme en cours (`o.begun`). @type {Set<number>} */
  const early = new Set();
  /** Rythme libre, semaine par semaine (son lundi). @type {Map<number, { raw:number, per:number, did:number }>} */
  const free = new Map();
  // Pauses du suivi, passées et en cours (src/engine/pause.js) : jours neutres, comme dans l'agenda.
  const offs = pausesOf(client, days, today);
  // Assigné par erreur, jamais commencé, puis repris (detour.js) : jours neutres aussi, sauf une séance en présentiel (celles que son
  // jour a gardées, `day.rdv`, V5C-01).
  const idle = pastProgramsOf(client).filter(e => e.idle);
  /** @param {number} d */
  const off = d => (offs.length > 0 && offIn(offs, kn(d))) || (idle.length > 0 && quiet(kn(d)));
  /** @param {string} k */
  const quiet = k => { const e = detourOn(idle, k); return !!e && (e.rdv ? !rdvOf(days[k]) : !inPersonOn(client, k)); };
  const ps = programStart(client, program);
  const firsts = firstDays(days, ps), begun = o.begun ? firsts.program : -Infinity;
  /** Jours [lo, hi] jugés avec un rythme ; `own` : celui du programme en cours ; `born` : premier jour de ce programme. @param {ReturnType<typeof scheduleOf>} s @param {number} lo @param {number} hi @param {number} born @param {boolean} [own] */
  const judge = (s, lo, hi, born, own) => {
    if (s.mode === "fixe") {
      const at = own ? (/** @type {number} */ x) => scheduleAt(program, kn(x)) : () => s;
      for (let d = lo; d <= hi; d++) {
        if (off(d)) { if (hasCounted(days[kn(d)])) planned++; continue; }
        const day = days[kn(d)];
        // Séance déplacée (voir `moveAt`) : prévue le jour d'arrivée, pas le jour de départ.
        const mv = moveAt(days, kn(d), today);
        const met = !!day && !!day.rdv && (d < t || hasCounted(day)); // le rendez-vous de ce jour-là, planning changé depuis (rdv.js)
        const due = met || (mv ? mv.kind === "in" : s.days.includes(wdn(d)) || d === firsts.ever);
        for (let i = countedOn(day) - (due ? 1 : 0); i > 0; i--) extra.push(d);
        const done = hasCounted(day);
        if (!due || (day && !done && (excusedBy(day) || day.cancelled))) continue; // malade, arrêté par l'app, ou pas eu lieu (presence.js)
        if (easedOn(client, at, days, d, born, today)) { planned++; lost.push(d); eased.add(d); continue; }
        if (d === t && !done && !o.ahead) continue;
        const inPerson = !done && d < t && (met || inPersonOn(client, kn(d), mv && mv.kind === "in" ? mv.from : null));
        if (own && !done && d < t && d < begun && !inPerson) early.add(d); // pas encore commencé
        planned++;
        if (!done && d < t) { missed.push(kn(d)); if (!inPerson) lost.push(d); }
      }
      return;
    }
    // souple : n séances par semaine, au prorata des jours de la période dans chaque semaine ; les séances faites
    // comptent comme prévues (jusqu'à n) : jamais « 1 faite sur 0 prévue » le jour d'arrivée. Une semaine partagée entre deux
    // programmes se compte d'un bloc : deux fois « 2 par semaine » font 2, jamais 3.
    const per = s.perWeek || 3;
    for (let w = mondayDn(lo); w <= hi; w += 7) {
      const x = Math.max(w, lo), y = Math.min(w + 6, hi);
      if (own && y < t && y < begun) continue; // pas encore commencé
      const e = free.get(w) || { raw: 0, per: 0, did: 0 };
      e.per = Math.max(e.per, per);
      for (let d = x; d <= y; d++) {
        const day = days[kn(d)];
        if (!excusedBy(day) && !off(d)) e.raw += per / 7;
        if (hasCounted(day)) e.did++;
      }
      free.set(w, e);
    }
  };
  /** Jours neutres (une séance faite compte comme prévue, rien n'est manqué). @param {number} lo @param {number} hi */
  const neutral = (lo, hi) => { for (let d = lo; d <= hi; d++) if (hasCounted(days[kn(d)])) planned++; };
  /** Jours d'un autre programme : son rythme ; un détour, dès la première séance faite avec lui. @param {import("../lib/types.js").PastProgram} e @param {number} lo @param {number} hi */
  const other = (e, lo, hi) => {
    let x = lo;
    if (e.aside) while (x <= hi && !hasCounted(days[kn(x)])) x++;
    if (x <= hi) judge(scheduleOf(/** @type {any} */ ({ schedule: e.schedule })), x, hi, dn(e.from));
  };
  // Avant le programme en cours : le rythme des programmes d'avant (`client.pastPrograms`, K7), sinon jours neutres.
  const a = ps.key ? Math.max(a0, dn(ps.key)) : a0;
  let d = a0;
  for (const e of pastProgramsOf(client)) {
    const lo = Math.max(d, dn(e.from)), hi = Math.min(a - 1, b, dn(e.to));
    if (hi < lo) continue;
    neutral(d, lo - 1);
    other(e, lo, hi);
    d = hi + 1;
  }
  neutral(d, Math.min(a - 1, b));
  // Avec le programme en cours, sans les jours passés avec un autre avant d'y revenir.
  const detours = a <= b ? detoursOf(client, program).filter(e => e.aside) : [];
  for (const e of detours) other(e, Math.max(a, dn(e.from)), Math.min(b, dn(e.to)));
  /** @param {ReturnType<typeof scheduleOf>} s @param {number} lo @param {number} hi */
  const own = (s, lo, hi) => {
    const born = Math.max(dn(since), ps.key ? dn(ps.key) : -Infinity);
    let x = lo;
    for (const e of detours) {
      if (dn(e.to) < x) continue;
      if (dn(e.from) > hi) break;
      if (dn(e.from) > x) judge(s, x, dn(e.from) - 1, born, true);
      x = dn(e.to) + 1;
    }
    if (x <= hi) judge(s, x, hi, born, true);
  };
  // Planning changé en cours de programme (`program.rhythms`, C06) : chaque période avec ses jours.
  let lo = a;
  for (const r of a <= b ? pastRhythms(program) : []) {
    if (r.to < lo) continue;
    if (lo > b) break;
    own(r.sc, lo, Math.min(b, r.to));
    lo = r.to + 1;
  }
  if (lo <= b) own(sc, lo, b);
  for (const e of free.values()) planned += Math.max(Math.round(e.raw), Math.min(e.per, e.did));
  const made = extra.length ? pairMadeUp(lost, extra, eased) : null;
  for (const x of eased) if (!made || !made.has(x)) planned--; // la séance de la veille compte ailleurs (autre semaine, jour rattrapé) : un repos, rien de plus
  const rest = made && made.size ? missed.filter(k => !made.has(dn(k))) : missed;
  if (!early.size) return { planned, missed: rest };
  // Pas encore commencé : ni prévu, ni manqué, sauf rattrapé un autre jour de la semaine (c'est sa première séance).
  const left = rest.filter(k => !early.has(dn(k)));
  return { planned: planned - (rest.length - left.length), missed: left };
}
/**
 * Premier jour où une séance compte : de toute l'histoire de l'élève (`ever`), et avec le programme en cours (`program`, à
 * partir de l'heure où il a été assigné). Infinity : aucun. @param {Record<string, Day>} days @param {ReturnType<typeof programStart>} ps
 */
function firstDays(days, ps) {
  let ever = Infinity, program = Infinity;
  const start = ps.key ? dn(ps.key) : -Infinity;
  for (const k in days) {
    if (!isKey(k) || !hasCounted(days[k])) continue;
    const d = dn(k);
    if (d < ever) ever = d;
    if (d < program && (d > start || (d === start && logsOf(days[k]).some(l => countsForAgenda(l) && (ps.at === null || !isNum(l.startedAt) || l.startedAt >= ps.at))))) program = d;
  }
  return { ever, program };
}
/** Séances comptées un jour (0 sans journée). @param {Day|undefined} day */
const countedOn = day => visitsOf(day).filter(countsForAgenda).length;

/**
 * Programmes d'avant d'un élève (K7), valides et rangés par date de début.
 * @param {Client} client @returns {import("../lib/types.js").PastProgram[]}
 */
function pastProgramsOf(client) {
  const list = Array.isArray(client.pastPrograms) ? client.pastPrograms : [];
  return list.filter(e => e && isKey(e.from) && isKey(e.to) && e.from <= e.to && e.schedule && typeof e.schedule === "object")
    .sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0));
}

/**
 * Chiffres d'une période [from, to] (clés de jour incluses).
 * @param {Client} client @param {Record<string, Day>} days @param {string} from @param {string} to
 * @param {{ program?:Program|null, today?:string, viewer?:'coach'|'eleve', names?:(exerciseId:string) => string, begun?:boolean }} [opts]
 *   begun : sans les séances prévues avant la toute première du programme en cours (`plannedIn`), comme le bilan et Progrès
 * @returns {Metrics}
 */
export function metrics(client, days, from, to, opts = {}) {
  const all = days || {};
  const a = dn(from), b = dn(to);
  const coachView = opts.viewer === "coach";
  const consent = client.consent || /** @type {any} */ ({});
  // Vue du coach : sans ce que l'élève ne partage pas (`showBody`, `showForm`, `showFood`), ni ce qui a été noté pendant
  // une période restée privée (shared.js, VE-10).
  const D = coachView && consent.priv ? coachDays(client, all) : all;
  const showBody = !coachView || consent.corps !== false;
  const showForm = !coachView || consent.forme !== false;
  const showFood = !coachView || consent.nutrition !== false;
  const { planned, missed } = plannedIn(client, opts.program || null, all, from, to, opts.today, { begun: opts.begun === true });
  let done = 0, abandoned = 0, short = 0, byCoach = 0, sets = 0, tonnage = 0, loggedDays = 0, mealsDays = 0, readinessDays = 0, freeSets = 0;
  /** @type {Map<string, Metrics["prs"][number]>} */
  const bestPr = new Map();
  /** @type {Metrics["pains"]} */
  const pains = [];
  const rpes = [], sleeps = [], energies = [], forms = [], kcals = [], prots = [];
  const habits = showFood ? habitsOf(client).map(habit => ({ habit, days: 0 })) : [];
  let lastAt = 0, deload = false, prevDeload = false;
  for (let d = a; d <= b; d++) {
    const key = kn(d), day = D[key];
    if (!day) continue;
    // « Jours notés », dernière saisie : l'activité de l'élève, sans dire laquelle.
    if (dayHasEntry(all[key])) loggedDays++;
    lastAt = Math.max(lastAt, lastEntryAt(all[key]));
    for (const e of freeOf(day)) freeSets += e.sets.length;
    for (const l of visitsOf(day)) {
      if (!countsForAgenda(l)) continue;
      // Une séance encore en cours aujourd'hui ne compte pas encore (`sessionsCounted`) ; ses séries, si.
      if (l.status !== "en_cours" || key !== opts.today) {
        done++;
        if (l.status !== "faite") abandoned++;
        else if (isNum(l.rpe) && l.rpe >= 1 && l.rpe <= 10) rpes.push(l.rpe);
        if (l.by === "coach" || twinOf(day, l)) byCoach++;
        if (l.short === true) short++;
      }
      if (l.deload === true) deload = true;
      // Séries de travail : sans l'échauffement ni la mobilité (`setCounts`, NE-06), comme la fin de séance et le fil.
      sets += setCounts(l, Array.isArray(l.warm) ? null : sessionOf(opts.program || null, l.sessionId)).work;
      for (const s of setsOf(l)) {
        if (isNum(s.kg) && s.kg > 0 && isNum(s.reps) && s.reps > 0) tonnage += s.kg * s.reps;
        if (isRecordSet(s) && typeof s.exerciseId === "string") {
          /** @type {Metrics["prs"][number]} */
          const p = { date: key, exerciseId: s.exerciseId, name: opts.names ? opts.names(s.exerciseId) : s.exerciseId };
          if (isNum(s.kg)) p.kg = s.kg;
          if (isNum(s.reps)) p.reps = s.reps;
          if (isNum(s.sec)) p.sec = s.sec;
          const cur = bestPr.get(s.exerciseId);
          if (!cur || prScore(p) >= prScore(cur)) bestPr.set(s.exerciseId, p);
        }
      }
    }
    if (showForm && day.readiness) {
      readinessDays++;
      const r = day.readiness;
      if (isNum(r.sleep) && r.sleep >= 1 && r.sleep <= 3) sleeps.push(r.sleep);
      if (isNum(r.energy) && r.energy >= 1 && r.energy <= 3) energies.push(r.energy);
      if (isNum(r.sleep) && isNum(r.energy)) forms.push((r.sleep + r.energy) / 2);
      for (const p of painListOf(r)) pains.push({ zone: p.zone, score: p.score, date: key, ...(p.note ? { note: p.note } : {}), ...(isNum(p.seuil) ? { seuil: p.seuil } : {}) }); // une par zone
    }
    if (showFood && Array.isArray(day.meals) && day.meals.length) {
      mealsDays++;
      let k = 0, pr = 0;
      for (const m of day.meals) { const n = mealNums(m); k += n.kcal; pr += n.protein; }
      if (k > 0) kcals.push(k);
      if (pr > 0) prots.push(pr);
    }
    if (day.habits) for (const h of habits) if (day.habits[h.habit] === true) h.days++;
  }
  // Tonnage de la période précédente : mêmes jours de la semaine d'avant pour une semaine en cours (lundi → samedi
  // comparé à lundi → samedi), sinon la période de même longueur juste avant.
  let tonnagePrev = 0;
  const back = Math.max(7, b - a + 1);
  for (let d = a - back; d <= b - back; d++) {
    for (const l of visitsOf(D[kn(d)])) {
      if (!countsForAgenda(l)) continue;
      if (l.deload === true) prevDeload = true;
      for (const s of setsOf(l)) if (isNum(s.kg) && s.kg > 0 && isNum(s.reps) && s.reps > 0) tonnagePrev += s.kg * s.reps;
    }
  }
  const prs = [...bestPr.values()].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)).slice(-PRS_MAX);
  /** @type {Metrics} */
  const m = {
    from, to, planned, done, adherence: planned > 0 ? roundTo(Math.min(1, done / planned), 3) : 1, missed, sessions: done, abandoned, byCoach,
    sets, tonnage: Math.round(tonnage), tonnagePrev: Math.round(tonnagePrev), prs, weighIns: 0, readinessDays, pains,
    loggedDays, mealsDays: showFood ? mealsDays : 0, lastActivityAt: lastAt || null, freeSets,
  };
  if (short) m.short = short;
  if (deload) m.deload = true;
  if (prevDeload) m.prevDeload = true;
  if (showBody) {
    const wsAll = soundWeighIns(D, kn(b - 13), to);
    const inRange = wsAll.filter(p => p.d >= a);
    m.weighIns = inRange.length;
    const last7 = wsAll.filter(p => p.d > b - 7), prev7 = wsAll.filter(p => p.d <= b - 7);
    const avg = mean(last7.map(p => p.kg)), prevAvg = mean(prev7.map(p => p.kg));
    if (isNum(avg)) m.weightAvg = roundTo(avg, 2);
    if (isNum(prevAvg)) m.weightPrevAvg = roundTo(prevAvg, 2);
    const span = a >= b - 13 ? inRange : soundWeighIns(D, from, to);
    // Un rythme se dit au présent : sans pesée depuis deux semaines, on n'en annonce pas.
    const sl = wsAll.length ? slopePerWeek(span.length >= 3 ? span : wsAll) : undefined;
    if (isNum(sl)) m.weightSlope = sl;
    else if (isNum(avg) && isNum(prevAvg)) m.weightSlope = roundTo(avg - prevAvg, 2);
    if (inRange.length) m.weightLast = inRange[inRange.length - 1].kg;
    const taped = measuresIn(D, from, to);
    if (taped.length) m.measures = taped;
  }
  if (showForm) {
    const f = mean(forms), s = mean(sleeps), e = mean(energies);
    // Dite surtout à moitié (« j'ai mal dormi », dicté) : la moyenne des seuls jours complets raconterait une autre semaine (RC-04).
    if (forms.length * 2 < Math.max(sleeps.length, energies.length)) {
      m.formHalf = { ...(isNum(s) ? { sleep: roundTo(s, 2), sleepDays: sleeps.length } : {}), ...(isNum(e) ? { energy: roundTo(e, 2), energyDays: energies.length } : {}) };
    } else if (isNum(f)) m.readinessAvg = roundTo(f, 2);
  } else m.pains = [];
  if (showFood) {
    const k = mean(kcals), p = mean(prots);
    if (isNum(k)) m.kcalAvg = Math.round(k);
    if (isNum(p)) m.proteinAvg = Math.round(p);
    // Combien de jours, pour chacune : jamais un taux, on ne sait pas depuis quand elle est à cocher.
    if (habits.some(h => h.days > 0)) m.habits = habits;
  }
  const r = mean(rpes);
  if (isNum(r)) m.rpeAvg = roundTo(r, 1);
  return m;
}

/* ---------------- Séries pour les graphiques ---------------- */

/**
 * Meilleure série par jour pour un exercice (charges par exercice), ordre chronologique. Les séries hors programme
 * (`day.free`) de cet exercice comptent aussi.
 * @param {Record<string, Day>} days @param {string} exerciseId
 * @returns {{date:string, kg?:number, reps?:number, sec?:number, pr:boolean}[]}
 */
export function exerciseSeries(days, exerciseId) {
  const out = [];
  /** @param {{kg?:number, reps?:number, sec?:number}} s */
  const scoreOf = s => (isNum(s.kg) ? s.kg * 1000 : 0) + (isNum(s.reps) ? s.reps : 0) + (isNum(s.sec) ? s.sec / 1000 : 0);
  for (const key of Object.keys(days || {}).sort()) {
    /** @type {{score:number, s:{kg?:number, reps?:number, sec?:number}}|null} */
    let best = null;
    let pr = false;
    for (const l of logsOf(days[key])) {
      if (!countsForAgenda(l)) continue;
      for (const s of setsOf(l)) {
        if (s.exerciseId !== exerciseId) continue;
        if (isRecordSet(s)) pr = true;
        const score = scoreOf(s);
        if (!best || score > best.score) best = { score, s };
      }
    }
    for (const e of freeOf(days[key])) {
      if (e.exerciseId !== exerciseId) continue;
      for (const s of e.sets) {
        if (!s) continue;
        const score = scoreOf(s);
        if (!best || score > best.score) best = { score, s };
      }
    }
    if (!best) continue;
    /** @type {{date:string, kg?:number, reps?:number, sec?:number, pr:boolean}} */
    const e = { date: key, pr };
    if (isNum(best.s.kg)) e.kg = best.s.kg;
    if (isNum(best.s.reps)) e.reps = best.s.reps;
    if (isNum(best.s.sec)) e.sec = best.s.sec;
    out.push(e);
  }
  return out;
}

/**
 * Poids jour par jour avec moyenne glissante sur 7 jours (dès 2 pesées dans la fenêtre).
 * @param {Record<string, Day>} days @param {string} from @param {string} to
 * @returns {{date:string, kg?:number, avg7?:number}[]}
 */
export function weightSeries(days, from, to) {
  const out = [];
  const D = days || {};
  for (let d = dn(from); d <= dn(to); d++) {
    const key = kn(d);
    const w = D[key] && D[key].weight;
    /** @type {{date:string, kg?:number, avg7?:number}} */
    const e = { date: key };
    if (w && isNum(w.kg)) e.kg = w.kg;
    const win = soundWeighIns(D, kn(d - 6), key);
    if (win.length >= 2) e.avg7 = roundTo(/** @type {number} */ (mean(win.map(p => p.kg))), 2);
    out.push(e);
  }
  return out;
}

/**
 * Séances qui comptent sur [from, to] (clés de jour incluses) : faites, arrêtées en route ou laissées ouvertes un jour
 * passé, dès qu'une série y est notée (la règle de l'agenda, `countsForAgenda`) ; une séance en cours aujourd'hui ne
 * compte pas encore. Une seule règle pour l'élève et le coach (P2-4, VE-13) : `metrics().done` et `weeklyAdherence`
 * disent le même nombre.
 * @param {Record<string, Day>} days @param {string} from @param {string} to @param {string} today
 */
export function sessionsCounted(days, from, to, today) {
  if (!isKey(from) || !isKey(to) || !isKey(today)) return 0;
  let n = 0;
  const b = Math.min(dn(to), dn(today));
  for (let d = dn(from); d <= b; d++) {
    const key = kn(d);
    for (const l of visitsOf((days || {})[key])) {
      if (l.status === "en_cours" && key === today) continue;
      if (countsForAgenda(l)) n++;
    }
  }
  return n;
}

/** Le compte d'une semaine (`weekTally`). @typedef {{ week:string, planned:number, done:number, missed:string[], ahead?:number }} WeekTally */
/**
 * Le compte d'une semaine, à lire avec `withoutUnsaid` (presence.js) : le même sur la fiche, au bilan, dans Séances et dans Progrès
 * (V5C-07). `missed` : ses jours prévus sans séance. Semaine en cours : le prévu de la semaine entière, et dans `ahead` ce qui peut
 * encore s'y faire, la séance du jour comprise tant qu'elle n'est pas faite. En rythme libre (« 3 par semaine, quand tu peux »), rien
 * n'est perdu tant qu'il reste assez de jours : ce que propose l'agenda.
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {string} week son lundi @param {string} today
 * @returns {WeekTally}
 */
export function weekTally(client, program, days, week, today) {
  const D = days || {}, to = kn(dn(week) + 6), p = plannedIn(client, program, D, week, to, today, { begun: true }), done = sessionsCounted(D, week, to, today);
  if (to < today) return { week, planned: p.planned, done, missed: p.missed };
  const all = Math.max(p.planned, plannedIn(client, program, D, week, to, today, { begun: true, ahead: true }).planned);
  let ahead = all - p.planned;
  if (all && scheduleOf(program).mode === "souple") {
    let free = 0;
    for (let d = dn(today); d <= dn(to); d++) if (!hasCounted(D[kn(d)]) && !excusedBy(D[kn(d)])) free++;
    ahead = Math.min(free, Math.max(0, all - done - p.missed.length));
  }
  ahead = Math.min(ahead, Math.max(0, all - done)); // une séance en plus a pris sa place : « 3 séances sur 3 », rien à ajouter
  return { week, planned: all, done, missed: p.missed, ...(ahead ? { ahead } : {}) };
}

/**
 * Des charges ont-elles déjà été notées avant cette semaine ? `last` : la semaine juste avant, entière ; `ever` : à n'importe quel moment.
 * « Première semaine notée » ne se dit qu'à quelqu'un qui n'a vraiment rien noté avant (V5C-10).
 * @param {Record<string, Day>} days @param {string} week lundi @returns {{ last:boolean, ever:boolean }}
 */
export function liftedBefore(days, week) {
  const lifted = (/** @type {Day|undefined} */ d) => logsOf(d).some(l => setsOf(l).some(s => isNum(s.kg) && s.kg > 0 && isNum(s.reps) && s.reps > 0)), D = days || {};
  let last = false;
  for (let d = dn(week) - 7; d < dn(week); d++) if (lifted(D[kn(d)])) { last = true; break; }
  return { last, ever: last || Object.keys(D).some(k => k < week && lifted(D[k])) };
}

/**
 * Assiduité semaine par semaine (les `weeks` dernières semaines, la courante comprise) : voir `weekTally`.
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {number} weeks @param {string} today
 * @returns {WeekTally[]}
 */
export function weeklyAdherence(client, program, days, weeks, today) {
  const out = [];
  const mon = mondayDn(dn(today));
  for (let i = Math.max(1, Math.min(52, weeks)) - 1; i >= 0; i--) out.push(weekTally(client, program, days, kn(mon - 7 * i), today));
  return out;
}

/**
 * Exercices pratiqués (séances comptées, et entrées hors programme reliées à la bibliothèque), du plus fréquent au
 * moins fréquent.
 * @param {Record<string, Day>} days @param {(id:string) => string} [names]
 * @returns {{exerciseId:string, name:string, sessions:number, lastDate:string}[]}
 */
export function exercisesOf(days, names) {
  /** @type {Map<string, {sessions:Set<string>, lastDate:string}>} */
  const m = new Map();
  /** @param {string} exId @param {string} id @param {string} key */
  const add = (exId, id, key) => {
    const e = m.get(exId) || { sessions: new Set(), lastDate: key };
    e.sessions.add(id);
    if (key > e.lastDate) e.lastDate = key;
    m.set(exId, e);
  };
  for (const key of Object.keys(days || {})) {
    for (const l of visitsOf(days[key])) {
      if (!countsForAgenda(l)) continue;
      for (const s of setsOf(l)) if (typeof s.exerciseId === "string") add(s.exerciseId, l.id, key);
    }
    for (const e of freeOf(days[key])) if (typeof e.exerciseId === "string" && e.sets.length) add(e.exerciseId, `libre:${e.id}`, key);
  }
  return [...m.entries()].map(([id, e]) => ({ exerciseId: id, name: names ? names(id) : id, sessions: e.sessions.size, lastDate: e.lastDate }))
    .sort((a, b) => b.sessions - a.sessions || (a.lastDate < b.lastDate ? 1 : -1));
}

/**
 * Records : meilleure série marquée record, par exercice (le plus récent d'abord).
 * @param {Record<string, Day>} days @param {(id:string) => string} [names]
 * @returns {{exerciseId:string, name:string, kg?:number, reps?:number, sec?:number, date:string}[]}
 */
export function recordsOf(days, names) {
  /** @type {Map<string, {exerciseId:string, name:string, kg?:number, reps?:number, sec?:number, date:string}>} */
  const m = new Map();
  for (const key of Object.keys(days || {}).sort()) {
    for (const l of logsOf(days[key])) {
      if (!countsForAgenda(l)) continue;
      for (const s of setsOf(l)) {
        if (!isRecordSet(s) || typeof s.exerciseId !== "string") continue;
        /** @type {{exerciseId:string, name:string, kg?:number, reps?:number, sec?:number, date:string}} */
        const e = { exerciseId: s.exerciseId, name: names ? names(s.exerciseId) : s.exerciseId, date: key };
        if (isNum(s.kg)) e.kg = s.kg;
        if (isNum(s.reps)) e.reps = s.reps;
        if (isNum(s.sec)) e.sec = s.sec;
        m.set(s.exerciseId, e);
      }
    }
  }
  return [...m.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Séries hors programme (la plus récente d'abord) avec leurs chiffres : `{ date, entry, name, sets, tonnage, at }`
 * (`sets` = nombre de séries ; le détail est dans `entry.sets`). Elles ne sont ni des séances ni de l'assiduité.
 * @param {Record<string, Day>} days @param {number} [limit]
 * @returns {{date:string, entry:FreeLog, name:string, sets:number, tonnage:number, at:number}[]}
 */
export function freeList(days, limit = 50) {
  const out = [];
  for (const key of Object.keys(days || {}).sort().reverse()) {
    const list = freeOf(days[key]);
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      let tonnage = 0;
      for (const s of e.sets) if (s && isNum(s.kg) && isNum(s.reps)) tonnage += s.kg * s.reps;
      out.push({ date: key, entry: e, name: e.name, sets: e.sets.length, tonnage: Math.round(tonnage), at: isNum(e.at) ? e.at : 0 });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * Séances passées (la plus récente d'abord) avec leurs chiffres. `sets` : séries de travail, `warm` : séries
 * d'échauffement ou de mobilité, dites à part (`setCounts`, NE-06) ; `program` : pour une séance notée ancienne.
 * @param {Record<string, Day>} days @param {number} [limit] @param {Program|null} [program]
 */
export function sessionList(days, limit = 50, program = null) {
  const out = [];
  for (const key of Object.keys(days || {}).sort().reverse()) {
    for (const l of visitsOf(days[key])) {
      if (!countsForAgenda(l) && l.status !== "en_cours") continue;
      const sets = setsOf(l);
      let tonnage = 0;
      for (const s of sets) if (isNum(s.kg) && isNum(s.reps)) tonnage += s.kg * s.reps;
      // Temps actif (EQ-17) : une séance quittée puis reprise des heures plus tard ne dure pas tout ce temps.
      const minutes = isNum(l.endedAt) && isNum(l.startedAt) ? activeMinutes(l) ?? undefined : undefined;
      const sc = setCounts(l, Array.isArray(l.warm) ? null : sessionOf(program, l.sessionId));
      out.push({ date: key, log: l, name: l.name, sets: sc.work, warm: sc.warm, tonnage: Math.round(tonnage), prs: new Set(sets.filter(isRecordSet).map(s => s.exerciseId)).size, minutes });
      if (out.length >= limit) return out;
    }
  }
  return out;
}
