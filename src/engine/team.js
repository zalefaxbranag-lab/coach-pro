// @ts-check
/**
 * L'élan du coach : ce que ses élèves font, ensemble. La semaine en cours jour par jour, celle d'avant, ce qui mérite un bravo, le chemin
 * depuis le début et ses paliers. Tout se lit dans ce que les élèves ont noté et partagent : rien de plus à enregistrer. Pur.
 *
 * Jamais un classement : personne n'est premier ni dernier, et rien ici ne dit qui n'a rien fait (la file s'en occupe, avec des mots choisis).
 */
import { plural, num, cap } from "../lib/format.js";
import { dayKey } from "../lib/dates.js";
import { careNow } from "./care-now.js";
import { bilanHurt } from "./queue.js";
import { pregnancyCare } from "./care.js";
import { noCheer } from "./said.js";
import { gameOf, recordsIn, kilosIn } from "./game.js";
import { weekGoal } from "./state.js";
import { weekTally } from "./metrics.js";
import { clientOf, daysOf, coachTzOf, visitsOf, countsForAgenda, awaitingInvite, programFor, todayOf, isKey, isNum, dn, kn, mondayDn } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("./game.js").Mark} Mark */
/** @typedef {{ date:string, sessions:number, records:number, kilos:number }} DaySum */
/** @typedef {{ date:string, done:number, today:boolean, ahead:boolean }} TeamDay un jour de la semaine ; `ahead` : pas encore là */
/** @typedef {{ clientId:string, kind:'palier'|'record'|'semaine', icon:string, tone:'leaf'|'gold', text:string, bravo:string, sent:boolean }} Shine ce qui mérite un bravo ; `bravo` : un mot prêt ; `sent` : déjà félicité cette semaine */
/** @typedef {{ sessions:number, records:number, kilos:number, clients:number, bilans:number }} TeamTotals */
/**
 * @typedef {{ days:TeamDay[], sessions:number, records:number, kilos:number, planned:number, moved:number, active:number, last:number, lastRecords:number,
 *   weeks:{ monday:string, done:number }[], shines:Shine[], totals:TeamTotals, marks:Mark[], next:Mark[] }} Team
 * `planned` : prévues cette semaine chez les élèves suivis ; `moved` : ceux qui ont fait au moins une séance ; `last` : la semaine d'avant, entière
 */

/** Combien de semaines montre le graphique. */
const WEEKS = 12;

/** @type {WeakMap<object, DaySum[]>} */
const SUMS = new WeakMap();
/** Les jours où l'élève a fait une séance, du plus ancien au plus récent. @param {Record<string, Day>|undefined} days @returns {DaySum[]} */
function sumsOf(days) {
  if (!days) return [];
  const hit = SUMS.get(days);
  if (hit) return hit;
  /** @type {DaySum[]} */
  const out = [];
  for (const date of Object.keys(days).sort()) {
    if (!isKey(date)) continue;
    const list = visitsOf(days[date]).filter(l => countsForAgenda(l) && l.status !== "en_cours");
    if (list.length) out.push({ date, sessions: list.length, records: list.reduce((n, l) => n + recordsIn(l), 0), kilos: list.reduce((n, l) => n + kilosIn(l), 0) });
  }
  SUMS.set(days, out);
  return out;
}

/** @type {{ kind:string, icon:string, tone:Mark["tone"], steps:number[], title:(n:number, word:string)=>string, sub:(n:number)=>string }[]} */
const FAMILIES = [
  { kind: "seances", icon: "calendar-check", tone: "leaf", steps: [1, 10, 50, 100, 250, 500, 1000, 2000, 3000, 5000, 10000], title: n => (n === 1 ? "Première séance" : `${num(n, 0)} séances`), sub: n => (n === 1 ? "faite" : "faites") },
  { kind: "eleves", icon: "users", tone: "accent", steps: [1, 3, 5, 10, 15, 20, 30, 40, 50, 75, 100], title: (n, word) => (n === 1 ? `Premier ${word}` : plural(n, word)), sub: n => (n === 1 ? "accompagné" : "accompagnés") },
  { kind: "records", icon: "trophy", tone: "gold", steps: [1, 10, 25, 50, 100, 250, 500, 1000, 2500], title: n => (n === 1 ? "Premier record" : `${num(n, 0)} records`), sub: n => (n === 1 ? "battu" : "battus") },
  { kind: "bilans", icon: "clipboard-list", tone: "sky", steps: [1, 10, 25, 50, 100, 250, 500, 1000], title: n => (n === 1 ? "Premier bilan" : `${num(n, 0)} bilans`), sub: n => (n === 1 ? "validé" : "validés") },
];

/** Suivi actif, et arrivé. @param {World} w @param {Client} c */
const activeIn = (w, c) => (!c.status || c.status === "actif") && !awaitingInvite(c, daysOf(w, c.id));

/**
 * Ce qui mérite un bravo cette semaine : un palier de séances, des records, ou une semaine complète, une seule chose par personne. Rien pour
 * qui un signe ou une douleur forte passe avant (`careNow`), a écrit une douleur dans un bilan pas encore lu, ou un signe ce jour-là (`noCheer`) :
 * des nouvelles d'abord, jamais un bravo à côté. Enceinte, ou à peine après : on félicite la régularité, jamais une charge.
 * @param {World} world @param {Client} c @param {number} now @param {string} monday lundi de la semaine à féliciter @param {boolean} [past] c'est celle d'avant
 * @returns {Omit<Shine, "sent">|null}
 */
function shineOf(world, c, now, monday, past = false) {
  const days = daysOf(world, c.id), sunday = kn(dn(monday) + 6), week = sumsOf(days).filter(d => d.date >= monday && d.date <= sunday);
  if (!week.length || careNow(world, c, now) || week.some(d => noCheer(world, c, d.date))) return null;
  if ((world.checkins || []).some(k => k && k.clientId === c.id && k.status !== "valide" && bilanHurt(k, c))) return null;
  const first = c.firstName || "", hey = first ? `Bravo ${first} !` : "Bravo !", base = { clientId: c.id };
  const g = gameOf(world, c.id, now), mark = g && g.marks.filter(m => m.kind === "seances" && m.of >= 10 && m.won && m.won >= monday && m.won <= sunday).pop();
  if (mark) return { ...base, kind: "palier", icon: "calendar-check", tone: "leaf", text: `${mark.of}e séance`, bravo: `${hey} ${mark.of} séances depuis le début : c'est cette régularité qui fait tout.` };
  const was = past ? weekTally(c, programFor(world, c.id), days, monday, todayOf(c, now)) : null, goal = was ? { of: was.missed.length ? 0 : was.planned, done: was.done } : weekGoal(world, c.id, now);
  const full = goal.of > 0 && goal.done >= goal.of, records = pregnancyCare(c) ? 0 : week.reduce((n, d) => n + d.records, 0), whole = past ? "semaine dernière complète" : "semaine complète";
  if (records) return { ...base, kind: "record", icon: "trophy", tone: "gold", text: `${plural(records, "record")}${full ? `, ${whole}` : past ? " la semaine dernière" : ""}`,
    bravo: `${hey} ${records > 1 ? `${records} records` : "Un record"} ${past ? "la semaine dernière" : "cette semaine"} : ton travail paie.` };
  if (full) return { ...base, kind: "semaine", icon: "circle-check", tone: "leaf", text: goal.of > 1 ? `${cap(whole)}, ${goal.done} sur ${goal.of}` : cap(whole), bravo: `${hey} ${cap(whole)}. On continue comme ça.` };
  return null;
}

/** L'ordre des bravos : ce qui est le plus rare d'abord. @type {Shine["kind"][]} */
const RANK = ["palier", "record", "semaine"];
/** Un de chaque sorte à tour de rôle : trois « 25e séance » à la suite ne se lisent plus. @param {Shine[]} list @returns {Shine[]} */
function mixed(list) {
  const by = RANK.map(k => list.filter(s => s.kind === k));
  return list.flatMap((_, i) => by.flatMap(l => l.slice(i, i + 1)));
}

/**
 * L'élan des élèves d'un coach. @param {World} world @param {number} now @returns {Team}
 */
export function teamOf(world, now) {
  const tz = coachTzOf(world), today = dayKey(now, tz), mon = mondayDn(dn(today)), monday = kn(mon), sunday = kn(mon + 6), word = (world.coach && world.coach.word) || "élève";
  const clients = (world.clients || []).filter(c => c && typeof c.id === "string" && !awaitingInvite(c, daysOf(world, c.id))), active = clients.filter(c => activeIn(world, c));
  /** Toutes les séances de tous, par jour. @type {Map<string, DaySum>} */
  const by = new Map();
  /** Ceux qui ont fait une séance cette semaine. @type {Set<string>} */
  const moved = new Set();
  for (const c of clients) {
    for (const d of sumsOf(daysOf(world, c.id))) {
      if (d.date > sunday) continue;
      const x = by.get(d.date);
      if (x) { x.sessions += d.sessions; x.records += d.records; x.kilos += d.kilos; } else by.set(d.date, { ...d });
      if (d.date >= monday) moved.add(c.id);
    }
  }
  const days = [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  const sum = (/** @type {DaySum[]} */ list, /** @type {'sessions'|'records'|'kilos'} */ k) => list.reduce((n, d) => n + d[k], 0);
  const between = (/** @type {string} */ from, /** @type {string} */ to) => days.filter(d => d.date >= from && d.date <= to);
  const week = between(monday, sunday), last = between(kn(mon - 7), kn(mon - 1)), firstMon = days.length ? mondayDn(dn(days[0].date)) : mon;
  const bilans = (world.checkins || []).filter(k => k && k.status === "valide").map(k => (isNum(k.validatedAt) ? dayKey(k.validatedAt, tz) : k.week)).filter(isKey).sort();

  /** Le jour où chaque palier est atteint. @type {Record<string, string>} */
  const won = {};
  /** @param {string} kind @param {number} n @param {string} day */
  const reach = (kind, n, day) => { for (const s of FAMILIES.find(f => f.kind === kind)?.steps || []) if (n >= s && !won[`${kind}-${s}`]) won[`${kind}-${s}`] = day; };
  let sessions = 0, records = 0;
  for (const d of days) { reach("seances", sessions += d.sessions, d.date); if (d.records) reach("records", records += d.records, d.date); }
  clients.map(c => (isKey(c.since) && c.since < today ? c.since : today)).sort().forEach((day, i) => reach("eleves", i + 1, day));
  bilans.forEach((day, i) => reach("bilans", i + 1, day));
  const totals = { sessions, records, kilos: Math.round(sum(days, "kilos")), clients: clients.length, bilans: bilans.length };
  /** @type {Record<string, number>} */
  const have = { seances: sessions, eleves: clients.length, records, bilans: bilans.length };
  /** @type {Mark[]} */
  const marks = [];
  /** @type {Mark[]} */
  const next = [];
  for (const f of FAMILIES) {
    let open = true;
    for (const s of f.steps) {
      const id = `${f.kind}-${s}`, day = won[id] || null, n = day ? s : Math.min(have[f.kind], s);
      const m = /** @type {Mark} */ ({ id, kind: f.kind, icon: f.icon, tone: f.tone, title: f.title(s, word), sub: f.sub(s), n, of: s, share: day ? 1 : n / s, won: day });
      marks.push(m);
      if (!day && open) { next.push(m); open = false; }
    }
  }

  // Un bravo déjà parti cette semaine se lit dans la conversation : rien à enregistrer.
  const cheers = (world.messages || []).filter(m => m && m.from === "coach" && isNum(m.at) && /bravo|f[ée]licit/i.test(m.text || "")), cheered = new Set(cheers.filter(m => dayKey(m.at, tz) >= monday).map(m => m.clientId));
  // Lundi et mardi, la semaine commence à peine : celle d'avant mérite encore un mot, sauf à qui l'a déjà reçu ou l'aura avec son bilan.
  const early = dn(today) - mon < 2, before = kn(mon - 7);
  const told = new Set([...cheers.filter(m => dayKey(m.at, tz) >= before && dayKey(m.at, tz) < monday), ...(world.checkins || []).filter(k => k && k.week === before)].map(x => x.clientId));
  const said = active.map(c => shineOf(world, c, now, monday) || (early && !told.has(c.id) ? shineOf(world, c, now, before, true) : null)).filter(s => !!s)
    .map(s => ({ .../** @type {Omit<Shine, "sent">} */ (s), sent: cheered.has(/** @type {Omit<Shine, "sent">} */ (s).clientId) }))
    .sort((a, b) => String((clientOf(world, a.clientId) || {}).firstName).localeCompare(String((clientOf(world, b.clientId) || {}).firstName), "fr"));
  const shines = [...mixed(said.filter(s => !s.sent)), ...mixed(said.filter(s => s.sent))];
  const from = Math.max(firstMon, mon - 7 * (WEEKS - 1));
  return {
    days: Array.from({ length: 7 }, (_, i) => { const date = kn(mon + i), d = by.get(date); return { date, done: d ? d.sessions : 0, today: date === today, ahead: date > today }; }),
    sessions: sum(week, "sessions"), records: sum(week, "records"), kilos: Math.round(sum(week, "kilos")),
    planned: active.reduce((n, c) => { const g = weekGoal(world, c.id, now); return n + Math.max(g.of, g.done); }, 0),
    moved: active.filter(c => moved.has(c.id)).length, active: active.length, last: sum(last, "sessions"), lastRecords: sum(last, "records"),
    weeks: Array.from({ length: Math.floor((mon - from) / 7) + 1 }, (_, i) => { const m = from + 7 * i; return { monday: kn(m), done: sum(between(kn(m), kn(m + 6)), "sessions") }; }),
    shines, totals, marks, next: next.sort((a, b) => b.share - a.share),
  };
}
