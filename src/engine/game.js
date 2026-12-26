// @ts-check
/**
 * L'élan de l'élève : ses points, son niveau, ses semaines d'affilée et ses paliers. Tout se lit dans ce qui est déjà noté : rien de plus
 * à enregistrer, rien à synchroniser, le même compte sur tous ses appareils. Pur.
 *
 * Les règles du jeu, pour qu'il fasse du bien et jamais l'inverse :
 * - une séance courte, adaptée ou douce vaut une séance entière : on ne gagne jamais à forcer ;
 * - rien ne se retire : pas de point perdu, pas de malus, pas de classement entre élèves ;
 * - rien pour le poids. Un repas compte parce qu'il est noté, quel qu'il soit : jamais plus pour avoir moins mangé, ni pour une cible tenue ;
 * - une semaine tient dès qu'une séance y est faite ; une semaine où rien n'était prévu (pause, maladie) ne compte ni ne casse rien.
 */
import { plural, num } from "../lib/format.js";
import { plannedIn, sessionsCounted } from "./metrics.js";
import { isRecordSet } from "./progression.js";
import { careOf, pregnancyCare } from "./care.js";
import { isPlant, plantKey } from "./food.js";
import { clientOf, daysOf, programFor, todayOf, visitsOf, twinOf, countsForAgenda, setsOf, logsOf, isKey, isNum, dn, kn, mondayDn } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {'seances'|'semaines'|'records'|'kilos'|'repas'|'vegetaux'} MarkKind */
/** @typedef {{ n:number, name:string, from:number, to:number, left:number, share:number }} Level `from`, `to` : ses points de départ et d'arrivée ; `share` : la part faite (0 à 1) */
/** @typedef {{ id:string, kind:MarkKind, icon:string, tone:'leaf'|'flame'|'gold'|'accent'|'sky', title:string, sub:string, n:number, of:number, share:number, won:string|null }} Mark un palier ; `won` : le jour où il a été atteint */
/** @typedef {{ sessions:number, records:number, kilos:number, bilans:number, habits:number, meals:number, plants:number, fullWeeks:number }} Counts `habits` : habitudes cochées et suivis remplis ; `plants` : fruits, légumes et légumes secs différents */
/** @typedef {{ now:number, best:number, wait:boolean }} Streak semaines d'affilée avec au moins une séance ; `wait` : celle en cours n'en a pas encore */
/** @typedef {{ points:number, level:Level, streak:Streak, counts:Counts, marks:Mark[], next:Mark[], last:Mark|null }} Game */

/** Ce que rapporte chaque chose, dite ainsi à l'élève (« Comment on gagne des points »). */
export const POINTS = { seance: 50, semaine: 50, bilan: 20, record: 10, habitude: 5, repas: 5 };
/** Au plus, par séance ou par jour : une journée de records ou dix cases à cocher n'écrasent pas les séances. */
export const RECORDS_MAX = 3, HABITS_MAX = 4, MEALS_MAX = 3;

/** Le nom des niveaux : ni accordé, ni moqueur au début. */
const LEVELS = ["Premiers pas", "En route", "Bon rythme", "Belle cadence", "Régularité", "Solidité", "Pleine forme", "Force tranquille", "Grand souffle", "Endurance", "Volonté de fer", "Maîtrise", "Excellence", "Inarrêtable", "Légende"];
/** Points où commence un niveau : 0, 100, 300, 600, 1 000… deux séances pour le premier, puis un peu plus à chaque fois. @param {number} n */
const levelAt = n => 50 * n * (n - 1);

/** @param {number} points @returns {Level} */
export function levelOf(points) {
  const p = Math.max(0, points || 0), n = Math.floor((1 + Math.sqrt(1 + p / 12.5)) / 2), from = levelAt(n), to = levelAt(n + 1);
  return { n, name: LEVELS[Math.min(n, LEVELS.length) - 1], from, to, left: to - p, share: (p - from) / (to - from) };
}

/** Les tonnes, en choses qu'on connaît (ordres de grandeur). @type {[number, string][]} */
const HEAVY = [[1000, "d'une petite voiture"], [5000, "d'un éléphant"], [10000, "d'un bus"], [25000, "d'une baleine à bosse"], [50000, "de dix éléphants"], [100000, "d'une baleine bleue"], [250000, "de vingt-cinq bus"], [500000, "de cent éléphants"], [1000000, "de cent bus"], [2500000, "de cinq cents éléphants"], [5000000, "de cinq cents bus"], [10000000, "de la tour Eiffel"]];
/** « Le poids d'un éléphant » : la plus grande chose déjà soulevée, "" avant la première tonne. @param {number} kilos */
export function heavyAs(kilos) {
  const last = HEAVY.filter(([k]) => kilos >= k).pop();
  return last ? `Le poids ${last[1]}` : "";
}
/** En tonnes, arrondi comme il s'affiche : c'est lui qui fait l'accord (« 1,9 tonne », « 2 tonnes »). @param {number} kilos */
const tonsOf = kilos => (kilos < 10000 ? Math.round(kilos / 100) / 10 : Math.round(kilos / 1000));
/** « 12,4 tonnes », « 640 kg ». @param {number} kilos */
export const tonsTxt = kilos => (kilos >= 1000 ? `${num(tonsOf(kilos), 1)}\u00a0${tonsOf(kilos) >= 2 ? "tonnes" : "tonne"}` : `${num(Math.round(kilos), 0)}\u00a0kg`);
/** « 12,4 tonnes soulevées », « 1 tonne soulevée », « 640 kg soulevés ». @param {number} kilos */
export const liftedTxt = kilos => `${tonsTxt(kilos)} ${kilos < 1000 ? "soulevés" : tonsOf(kilos) >= 2 ? "soulevées" : "soulevée"}`;

/** @type {{ kind:MarkKind, icon:string, tone:Mark["tone"], steps:number[], title:(n:number)=>string, sub:(n:number)=>string }[]} */
const FAMILIES = [
  { kind: "seances", icon: "calendar-check", tone: "leaf", steps: [1, 5, 10, 25, 50, 100, 150, 200, 300, 500, 750, 1000], title: n => (n === 1 ? "Première séance" : plural(n, "séance")), sub: () => "" },
  { kind: "semaines", icon: "flame", tone: "flame", steps: [2, 4, 8, 12, 26, 52, 104], title: n => (n === 52 ? "Un an" : n === 104 ? "Deux ans" : plural(n, "semaine")), sub: () => "d'affilée" },
  { kind: "records", icon: "trophy", tone: "gold", steps: [1, 5, 10, 25, 50, 100, 200], title: n => (n === 1 ? "Premier record" : plural(n, "record")), sub: () => "" },
  { kind: "kilos", icon: "dumbbell", tone: "accent", steps: HEAVY.map(([k]) => k), title: n => tonsTxt(n), sub: n => heavyAs(n) },
  { kind: "repas", icon: "utensils", tone: "sky", steps: [1, 10, 30, 75, 150, 300, 600, 1000], title: n => (n === 1 ? "Premier repas noté" : `${num(n, 0)} repas notés`), sub: () => "" },
  { kind: "vegetaux", icon: "leaf", tone: "leaf", steps: [5, 10, 20, 30, 50], title: n => `${n} végétaux`, sub: () => "différents dans l'assiette" },
];

/** @type {WeakMap<object, { client:Client, program:Program|null, checkins:unknown, today:string, value:Game }>} */
const MEMO = new WeakMap();

/** Records d'une séance : un par exercice. @param {any} l */
export const recordsIn = l => new Set(setsOf(l).filter(isRecordSet).map(s => s.exerciseId)).size;
/** Kilos d'une séance : charge × répétitions, comme le tonnage de l'historique. @param {any} l */
export const kilosIn = l => setsOf(l).reduce((n, s) => n + (isNum(s.kg) && isNum(s.reps) && s.kg > 0 && s.reps > 0 ? s.kg * s.reps : 0), 0);

/**
 * Le compte, à partir des journées (celles de l'élève, ou les mêmes sans une séance : `sessionGain`).
 * @param {World} world @param {Client} c @param {Program|null} program @param {Record<string, Day>} days @param {string} today @returns {Game}
 */
function compute(world, c, program, days, today) {
  const counts = { sessions: 0, records: 0, kilos: 0, bilans: 0, habits: 0, meals: 0, plants: 0, fullWeeks: 0 }, plants = new Set();
  let points = 0;
  /** Jour où chaque palier a été atteint. @type {Record<string, string>} */
  const won = {};
  /** @param {MarkKind} kind @param {number} n @param {string} day */
  const reach = (kind, n, day) => {
    const f = FAMILIES.find(x => x.kind === kind);
    for (const s of f ? f.steps : []) if (n >= s && !won[`${kind}-${s}`]) won[`${kind}-${s}`] = day;
  };
  /** Première séance de chaque semaine (son lundi). @type {Map<number, string>} */
  const weeks = new Map();
  for (const key of Object.keys(days).sort()) {
    if (!isKey(key) || key > today) continue;
    const day = days[key];
    for (const l of visitsOf(day)) {
      if (!countsForAgenda(l) || (l.status === "en_cours" && key === today)) continue;
      const prs = recordsIn(l), mon = mondayDn(dn(key));
      counts.sessions++;
      counts.records += prs;
      counts.kilos += kilosIn(l);
      points += POINTS.seance + POINTS.record * Math.min(RECORDS_MAX, prs);
      if (!weeks.has(mon)) weeks.set(mon, key);
      reach("seances", counts.sessions, key);
      if (prs) reach("records", counts.records, key);
      reach("kilos", counts.kilos, key);
    }
    const habits = (day && day.habits && typeof day.habits === "object" ? Object.values(day.habits).filter(v => v === true).length : 0) + Object.keys((day && day.track) || {}).length + Object.keys((day && day.own) || {}).length;
    const meals = day && Array.isArray(day.meals) ? day.meals.filter(m => m && m.label) : [];
    if (meals.length) {
      counts.meals += meals.length;
      points += POINTS.repas * Math.min(MEALS_MAX, meals.length);
      for (const m of meals) for (const f of m.foods || []) if (isPlant(f)) plants.add(plantKey(f.name));
      counts.plants = plants.size;
      reach("repas", counts.meals, key);
      reach("vegetaux", counts.plants, key);
    }
    counts.habits += habits;
    points += POINTS.habitude * Math.min(HABITS_MAX, habits);
  }
  for (const x of world.checkins || []) if (x && x.clientId === c.id && isNum(x.submittedAt)) { counts.bilans++; points += POINTS.bilan; }

  /** @type {Streak} */
  const streak = { now: 0, best: 0, wait: false };
  const cur = mondayDn(dn(today));
  for (let w = weeks.size ? Math.min(...weeks.keys()) : cur; w <= cur && weeks.size; w += 7) {
    const first = weeks.get(w), due = plannedIn(c, program, days, kn(w), kn(w + 6), today, { begun: true, ...(w === cur ? { ahead: true } : {}) });
    if (first) {
      streak.now++;
      if (streak.now > streak.best) { streak.best = streak.now; reach("semaines", streak.best, first); }
      if (!due.missed.length && sessionsCounted(days, kn(w), kn(w + 6), today) >= Math.max(1, due.planned)) { counts.fullWeeks++; points += POINTS.semaine; }
    } else if (w === cur) streak.wait = true; // la semaine n'est pas finie : rien n'est cassé
    else if (due.planned > 0) streak.now = 0;
  }

  /** @type {Mark[]} */
  const marks = [];
  /** @type {Mark[]} */
  const next = [];
  const have = { seances: counts.sessions, semaines: streak.now, records: counts.records, kilos: Math.round(counts.kilos), repas: counts.meals, vegetaux: counts.plants };
  for (const f of FAMILIES) {
    let open = true;
    for (const s of f.steps) {
      const id = `${f.kind}-${s}`, day = won[id] || null, n = day ? s : Math.min(have[f.kind], s);
      const m = { id, kind: f.kind, icon: f.icon, tone: f.tone, title: f.title(s), sub: f.sub(s), n, of: s, share: day ? 1 : n / s, won: day };
      marks.push(m);
      if (!day && open) { next.push(m); open = false; }
    }
  }
  // Grossesse ou accouchement récent : ni record ni kilos à aller chercher.
  // Manger est compliqué en ce moment : aucun palier de repas à aller chercher.
  const gentle = !!pregnancyCare(c), care = careOf(c, days, today, { quick: true }), quiet = !!care && care.kind === "alimentaire", last = marks.filter(m => m.won).sort((a, b) => ((a.won || "") < (b.won || "") ? 1 : a.won === b.won ? b.of - a.of : -1))[0] || null;
  return {
    points, level: levelOf(points), streak, counts: { ...counts, kilos: Math.round(counts.kilos) }, marks,
    next: next.filter(m => (!gentle || (m.kind !== "records" && m.kind !== "kilos")) && (!quiet || (m.kind !== "repas" && m.kind !== "vegetaux"))).sort((a, b) => b.share - a.share), last,
  };
}

/**
 * Où en est l'élève : points, niveau, semaines d'affilée, paliers gagnés et les prochains (le plus proche d'abord).
 * @param {World} world @param {string} clientId @param {number} now @returns {Game|null}
 */
export function gameOf(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return null;
  const days = daysOf(world, c.id) || {}, program = programFor(world, c.id), today = todayOf(c, now), memo = MEMO.get(days);
  if (memo && memo.client === c && memo.program === program && memo.checkins === world.checkins && memo.today === today) return memo.value;
  const value = compute(world, c, program, days, today);
  MEMO.set(days, { client: c, program, checkins: world.checkins, today, value });
  return value;
}

/** @typedef {{ kind:'seance'|'record'|'semaine', points:number, title:string }} GainLine */
/** @typedef {{ points:number, lines:GainLine[], before:Game, after:Game, levelUp:boolean, marks:Mark[] }} Gain */
/**
 * Ce qu'une séance vient de rapporter : ses points ligne par ligne, le niveau avant et après, les paliers atteints. null : elle ne
 * compte pas (rien de noté), ou elle est introuvable.
 * @param {World} world @param {string} clientId @param {string} logId @param {number} now @returns {Gain|null}
 */
export function sessionGain(world, clientId, logId, now) {
  const after = gameOf(world, clientId, now), c = clientOf(world, clientId);
  if (!after || !c) return null;
  const days = daysOf(world, c.id) || {}, date = Object.keys(days).find(k => logsOf(days[k]).some(l => l.id === logId));
  if (!date) return null;
  const day = days[date], log = logsOf(day).find(l => l.id === logId), twin = log ? twinOf(day, log) : null;
  const without = { ...days, [date]: { ...day, sessions: logsOf(day).filter(l => l !== log && l !== twin) } };
  const before = compute(world, c, programFor(world, c.id), without, todayOf(c, now));
  if (after.counts.sessions <= before.counts.sessions) return null;
  const prs = after.counts.records - before.counts.records, weeks = after.counts.fullWeeks - before.counts.fullWeeks;
  /** @type {GainLine[]} */
  const lines = [{ kind: "seance", points: POINTS.seance, title: "Séance faite" }];
  if (prs > 0) lines.push({ kind: "record", points: POINTS.record * Math.min(RECORDS_MAX, prs), title: plural(prs, "record") });
  if (weeks > 0) lines.push({ kind: "semaine", points: POINTS.semaine, title: "Semaine complète" });
  const had = new Set(before.marks.filter(m => m.won).map(m => m.id));
  return { points: after.points - before.points, lines, before, after, levelUp: after.level.n > before.level.n, marks: after.marks.filter(m => m.won && !had.has(m.id)) };
}
