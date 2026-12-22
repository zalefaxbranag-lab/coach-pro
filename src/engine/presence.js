// @ts-check
/**
 * Séances en présentiel passées que personne n'a notées. L'app ne sait pas ce qui s'est passé : l'élève est venu et le
 * coach n'a pas noté, l'élève n'est pas venu, ou le coach n'était pas là (vacances, salle fermée). Elle ne dit donc jamais
 * « n'est pas venu » : elle dit « pas notée » et demande. Trois réponses : la noter, la décompter (ou la facturer), ou
 * dire qu'elle n'a pas eu lieu (`day.cancelled`) : rien n'est décompté, rien ne compte comme manqué pour l'élève.
 * Le coach a `UNNOTED_DAYS` jours de travail pour le dire : le délai ne court pas tant qu'il n'a rien noté pour personne
 * depuis cette séance (il était sans doute absent), `AWAY_MAX` jours au plus. Au retour de vacances, toutes les séances de
 * la période sont donc encore là, dans une seule carte (queue.js).
 * Suivi mis en pause ou terminé, nouveau programme : les séances d'avant attendent toujours leur réponse (RC-08). Une séance
 * donnée se compte, que l'élève continue ou non ; le délai ne court pas pendant la pause, ni après la fin.
 * Douleur forte, signe grave ou « malade » ce jour-là (VC-04) : la séance a pu avoir lieu avant. La question se pose pareil, et
 * la noter reste possible (noted-plan.js).
 * Planning changé depuis (autre programme, autres jours) : le jour garde son rendez-vous (`day.rdv`, rdv.js), la question aussi (V5C-01).
 * Commencée par l'élève dans son app et pas terminée (V5C-05) : même question, tant que le coach n'a pas dit s'ils l'ont faite ensemble
 * (`left`). Au forfait ou à la séance, elle attend tant que rien ne l'a comptée (`uncountedSessions`) : l'argent dû ne s'oublie pas.
 */
import { agenda, moveAt } from "./agenda.js";
import { excusedBy } from "./excused.js";
import { withCoachSince } from "./fiche.js";
import { beforeStop } from "./noted-plan.js";
import { daysOf, programFor, rulesOf, todayOf, shift, gap, logDays, logsOf, countsForAgenda, inPersonOn, isNum, dayKeyOf, tzOf, hasCounted, isKey, rdvOf } from "./util.js";
import { pausesOf, offIn } from "./pause.js";
import { absenceCharge, countsAlone, sessionCharge, uncountedSessions } from "./charges.js";
import { leftLog } from "./left-open.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** `sick` : l'élève a noté « malade » ce jour-là ; `left` : la séance que l'élève a commencée ce jour-là, et pas terminée.
 * @typedef {{ id:string, clientId:string, date:string, sessionId:string, name:string, cancelled:boolean, sick?:boolean, left?:import("../lib/types.js").SessionLog }} Unnoted */

/** Jours pendant lesquels une séance en présentiel pas notée se rappelle au coach. */
export const UNNOTED_DAYS = 7;
/** Au plus loin, quand le coach n'a plus rien noté du tout. */
export const AWAY_MAX = 35;

/** Identifiant de la carte d'une séance pas notée. @param {string} clientId @param {string} date */
export const unnotedId = (clientId, date) => `c-act-abs-${clientId}-${date}`;

/** Jours où le coach a noté une séance, tous élèves confondus, dans l'ordre (mémo par monde : il est immuable). @type {WeakMap<object, string[]>} */
const NOTED = new WeakMap();
/** @param {World} world */
function coachNoted(world) {
  const key = world.days || world;
  let v = NOTED.get(key);
  if (!v) {
    const keys = new Set();
    for (const id in world.days || {}) for (const e of logDays(daysOf(world, id))) if (logsOf(e.day).some(l => l.by === "coach" && countsForAgenda(l))) keys.add(e.key);
    v = [...keys].sort();
    NOTED.set(key, v);
  }
  return v;
}

/** Le coach a-t-il noté une séance, pour n'importe quel élève, depuis ce jour-là ? @param {World} world @param {string} from */
export const coachNotedSince = (world, from) => { const l = coachNoted(world); return l.length > 0 && l[l.length - 1] >= from; };

/** @type {WeakMap<Client, Client>} */
const ENDED = new WeakMap();
/**
 * Suivi terminé, lu comme une pause qui commence ce jour-là (le lendemain si l'élève est parti de lui-même : personne n'a demandé
 * au coach si la séance du jour avait eu lieu) : les séances d'avant gardent leur sens, celles d'après ne sont pas prévues. Le
 * même objet à chaque lecture : l'agenda garde ses calculs. Suivi en cours ou en pause : la fiche telle quelle.
 * @param {Client} c @returns {Client}
 */
function heldFrom(c) {
  if (c.status !== "termine" || !isNum(c.endedAt)) return c;
  let v = ENDED.get(c);
  if (!v) {
    const day = dayKeyOf(/** @type {number} */ (c.endedAt), tzOf(c));
    v = { ...c, status: "en_pause", pausedOn: c.endedBy === "eleve" ? shift(day, 1) : day };
    ENDED.set(c, v);
  }
  return v;
}
/**
 * Jours de suivi entre deux jours : ceux d'une pause, ou d'après la fin, ne comptent pas (sauf le premier : le coach travaillait
 * encore ce jour-là, et le geste ne fait ni partir ni revenir une carte). @param {string} from @param {string} to
 * @param {import("./pause.js").PauseSpan[]} off
 */
function gapOn(from, to, off) {
  let n = gap(from, to);
  if (off.length) for (let k = shift(from, 1); k <= to; k = shift(k, 1)) if (offIn(off, k) && !off.some(s => s.from === k)) n--;
  return n;
}

/**
 * La séance du jour `date` attend-elle encore une réponse (voir l'en-tête) ? `off` : jours sans suivi.
 * @param {World} world @param {string} date @param {string} today @param {import("./pause.js").PauseSpan[]} off
 */
function waitsOn(world, date, today, off) {
  if (gap(date, today) > AWAY_MAX) return false;
  if (gapOn(date, today, off) <= UNNOTED_DAYS) return true;
  const noted = coachNoted(world);
  if (!noted.length || noted[0] > date) return false; // le coach ne note jamais
  const back = noted.find(k => k >= date);
  return !back || gapOn(back, today, off) <= UNNOTED_DAYS;
}

/**
 * Programmes suivis depuis le jour `start`, du plus ancien à celui d'aujourd'hui, chacun avec ses jours : une séance d'avant un
 * nouveau programme se lit dans celui de ce jour-là (`client.pastPrograms`). @param {World} world @param {Client} c @param {string} start
 * @returns {{ program: Program, from: string, to: string }[]}
 */
function programsSince(world, c, start) {
  const past = (Array.isArray(c.pastPrograms) ? c.pastPrograms : []).filter(e => e && isKey(e.from) && isKey(e.to) && e.to >= start && !(e.idle && e.programId === c.programId));
  const all = [...past.map(e => ({ program: world.programs.find(p => p && p.id === e.programId), from: e.from, to: e.to })), { program: programFor(world, c.id), from: start, to: "" }];
  return /** @type {{ program: Program, from: string, to: string }[]} */ (all.filter(x => x.program && Array.isArray(x.program.sessions) && x.program.sessions.length > 0));
}

/**
 * Séances en présentiel d'un élève qui attendent une réponse du coach, jusqu'à hier, dans l'ordre (celles d'avant un passage
 * à distance aussi : `withCoachSince` ; celles d'avant une pause, la fin du suivi ou un nouveau programme aussi, RC-08).
 * `cancelled` : il a dit qu'elle n'a pas eu lieu (elle n'attend plus rien, mais « Remettre » la retrouve). Celles que l'élève a
 * commencées et pas terminées en sont (`left`).
 * @param {World} world @param {Client} c @param {number} now @returns {Unnoted[]}
 */
export function unnotedOf(world, c, now) {
  const today = todayOf(c, now), start = shift(today, -AWAY_MAX);
  if (!programFor(world, c.id) || !withCoachSince(c, start)) return [];
  const held = heldFrom(c), days = daysOf(world, c.id), off = pausesOf(held, days, today);
  const list = programsSince(world, c, start).flatMap(x => unnotedIn(world, held, x.program, now, off).filter(u => u.date >= x.from && (!x.to || u.date <= x.to)));
  /** Rendez-vous gardés par leur jour (rdv.js). @type {Unnoted[]} */
  const kept = [];
  for (let k = start; k < today; k = shift(k, 1)) {
    const r = days[k] ? rdvOf(days[k]) : null;
    if (r && !hasCounted(days[k]) && !list.some(u => u.date === k) && waitsOn(world, k, today, off)) kept.push({ id: unnotedId(c.id, k), clientId: c.id, date: k, sessionId: r.sessionId, name: r.name || "Séance", cancelled: !!days[k].cancelled, ...(excusedBy(days[k]) === "malade" ? { sick: true } : {}) });
  }
  return kept.length ? [...list, ...kept].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) : list;
}
/**
 * Les mêmes, avec les jours d'un seul programme. @param {World} world @param {Client} c @param {Program} program @param {number} now
 * @param {import("./pause.js").PauseSpan[]} off jours sans suivi @returns {Unnoted[]}
 */
function unnotedIn(world, c, program, now, off) {
  const today = todayOf(c, now), start = shift(today, -AWAY_MAX), waits = (/** @type {World} */ w, /** @type {string} */ date, /** @type {string} */ to) => waitsOn(w, date, to, off);
  const days = daysOf(world, c.id);
  /** Celle que l'élève a commencée, si elle attend le coach. @param {import("./agenda.js").AgendaDay} d */
  const left = d => {
    if (d.status !== "faite" || !(d.unfinished || d.abandoned)) return null;
    const m = moveAt(days, d.date), log = rdvOf(days[d.date]) || (inPersonOn(c, d.date, m && m.kind === "in" ? m.from : null) && countsAlone(world, c, d.date)) ? leftLog(days[d.date]) : null;
    if (!log) return null;
    const st = world.cards && world.cards[unnotedId(c.id, d.date)], open = log.status === "en_cours" && !sessionCharge(c, log, d.date) && !(c.billing.waived || []).includes(log.id);
    return (st && isNum(st.done)) || (open && waits(world, d.date, today)) || uncountedSessions(world, c, today).some(x => x.log.id === log.id) ? log : null;
  };
  /** @type {Unnoted[]} */
  const out = [];
  for (const d of agenda(c, program, days, rulesOf(world, c.id), now, { decisions: world.decisions }).days) {
    if (d.date >= today || d.date < start) continue;
    const log = left(d);
    if (log) out.push({ id: unnotedId(c.id, d.date), clientId: c.id, date: d.date, sessionId: log.sessionId, name: log.name || "Séance", cancelled: false, left: log });
    else if ((d.absent || d.cancelled) && waits(world, d.date, today)) out.push({ id: unnotedId(c.id, d.date), clientId: c.id, date: d.date, sessionId: d.sessionId || "", name: d.name || "Séance", cancelled: !!d.cancelled, ...(excusedBy(days[d.date]) === "malade" ? { sick: true } : {}) });
  }
  return out;
}

/**
 * Le coach a-t-il répondu que l'élève manquait ce jour-là (séance décomptée, facturée, ou « Vu ») ? Sinon, une séance en
 * présentiel sans rien de noté reste « pas notée » : la fiche et la liste ne disent pas « manquée ».
 * @param {World} world @param {string} clientId @param {string} date
 */
export function absenceKnown(world, clientId, date) {
  const s = world.cards && world.cards[unnotedId(clientId, date)], day = daysOf(world, clientId)[date];
  return !!s && isNum(s.done) && !(day && day.cancelled);
}

/**
 * Parmi ces jours sans séance (`metrics.missed` d'un bilan), ceux en présentiel dont le coach n'a rien dit : « pas notée »,
 * jamais « pas faite ». @param {World} world @param {Client} c @param {string[]} missed @returns {string[]}
 */
export function unsaidDays(world, c, missed) {
  const days = daysOf(world, c.id);
  return missed.filter(d => { const m = moveAt(days, d); return (inPersonOn(c, d, m && m.kind === "in" ? m.from : null) || !!rdvOf(days[d])) && !absenceKnown(world, c.id, d); });
}

/**
 * Une assiduité (celle d'une semaine, ou de `metrics`) sans les séances en présentiel que personne n'a notées (VC-12) : ni
 * faites, ni manquées, on ne sait pas. Même compte que le bilan (`withUnsaid`, checkin.js) ; `unsaid` : combien, à dire à côté.
 * @template {{ planned:number, done:number, missed?:string[] }} T
 * @param {World} world @param {Client} c @param {T} m @returns {T & { missed:string[], unsaid:number }}
 */
export function withoutUnsaid(world, c, m) {
  const missed = m.missed || [], un = missed.length ? unsaidDays(world, c, missed) : [];
  return { ...m, planned: un.length ? Math.max(m.done, m.planned - un.length) : m.planned, missed: un.length ? missed.filter(d => !un.includes(d)) : missed, unsaid: un.length };
}

/**
 * À la séance ou au forfait, les séances dont l'argent attend encore une réponse : avec le coach et rien de noté (`noted`, leurs jours
 * dans `days`), ou dans le journal et pas comptées, terminées ou non (`counted`). Tant qu'il y en a, aucun écran ne dit « À jour »
 * (V5C-01, V5C-05). Abonnement, ou sans tarif : aucune.
 * @param {World} world @param {Client} c @param {number} now @returns {{ noted: number, counted: number, days: Unnoted[] }}
 */
export function moneyAsks(world, c, now) {
  const b = c.billing;
  if (!b || (b.formula !== "forfait" && !(b.formula === "seance" && b.price > 0))) return { noted: 0, counted: 0, days: [] };
  const list = uncountedSessions(world, c, todayOf(c, now)), days = unnotedOpen(world, c, now).filter(u => !absenceCharge(c, u.date) && !list.some(x => u.left && x.log.id === u.left.id));
  return { noted: days.length, counted: list.length, days };
}

/** Celles que le coach n'a pas encore tranchées. @param {World} world @param {Client} c @param {number} now */
export const unnotedOpen = (world, c, now) => unnotedOf(world, c, now).filter(u => { const s = world.cards && world.cards[u.id]; return !u.cancelled && !(s && isNum(s.done)); });

/**
 * La séance avec le coach prévue aujourd'hui et pas notée, ou null : la pause ou la fin du suivi commence aujourd'hui, elle ne
 * serait plus dans la file demain. La feuille demande si elle a eu lieu, avant (RC-08), même un jour arrêté depuis (VC-04), et même si
 * le planning vient de changer (`day.rdv`, V5C-01).
 * @param {World} world @param {Client} c @param {number} now @returns {{ date:string, name:string }|null}
 */
export function todayUnnoted(world, c, now) {
  const today = todayOf(c, now), day = daysOf(world, c.id)[today], x = todayPlanned(world, c, now) || ((!c.status || c.status === "actif") && !hasCounted(day) ? rdvOf(day) : null);
  return x ? { date: today, name: x.name || "Séance" } : null;
}
/** Celle que le planning d'aujourd'hui prévoit. @param {World} world @param {Client} c @param {number} now @returns {{ name:string, sessionId:string }|null} */
export function todayPlanned(world, c, now) {
  const program = programFor(world, c.id), days = daysOf(world, c.id), today = todayOf(c, now);
  if (!program || (c.status && c.status !== "actif") || !withCoachSince(c, today) || hasCounted(days[today])) return null;
  const ag = agenda(c, program, excusedBy(days[today]) ? beforeStop(days, today) : days, rulesOf(world, c.id), now, { decisions: world.decisions });
  const d = ag.schedule.mode === "fixe" ? ag.days.find(x => x.date === today) : null; // rythme libre : aucun rendez-vous à dire
  return d && d.kind === "seance" && !d.optional && !d.inProgress && inPersonOn(c, today, d.movedFrom || null) ? { name: d.name || "Séance", sessionId: d.sessionId || "" } : null;
}
