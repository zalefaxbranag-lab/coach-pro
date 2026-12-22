// @ts-check
/**
 * Séances en présentiel passées que personne n'a notées. L'app ne sait pas ce qui s'est passé : l'élève est venu et le
 * coach n'a pas noté, l'élève n'est pas venu, ou le coach n'était pas là (vacances, salle fermée). Elle ne dit donc jamais
 * « n'est pas venu » : elle dit « pas notée » et demande. Trois réponses : la noter, la décompter (ou la facturer), ou
 * dire qu'elle n'a pas eu lieu (`day.cancelled`) : rien n'est décompté, rien ne compte comme manqué pour l'élève.
 * Le coach a `UNNOTED_DAYS` jours de travail pour le dire : le délai ne court pas tant qu'il n'a rien noté pour personne
 * depuis cette séance (il était sans doute absent), `AWAY_MAX` jours au plus. Au retour de vacances, toutes les séances de
 * la période sont donc encore là, dans une seule carte (queue.js).
 */
import { agenda, moveAt } from "./agenda.js";
import { withCoachSince } from "./fiche.js";
import { daysOf, programFor, rulesOf, todayOf, shift, gap, logDays, logsOf, countsForAgenda, inPersonOn, isNum } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {{ id:string, clientId:string, date:string, sessionId:string, name:string, cancelled:boolean }} Unnoted */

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

/** La séance du jour `date` attend-elle encore une réponse (voir l'en-tête) ? @param {World} world @param {string} date @param {string} today */
function waits(world, date, today) {
  const ago = gap(date, today);
  if (ago <= UNNOTED_DAYS) return true;
  const noted = coachNoted(world);
  if (ago > AWAY_MAX || !noted.length || noted[0] > date) return false; // trop loin, ou le coach ne note jamais
  const back = noted.find(k => k >= date);
  return !back || gap(back, today) <= UNNOTED_DAYS;
}

/**
 * Séances en présentiel d'un élève qui attendent une réponse du coach, jusqu'à hier, dans l'ordre (celles d'avant un passage
 * à distance aussi : `withCoachSince`). `cancelled` : il a dit
 * qu'elle n'a pas eu lieu (elle n'attend plus rien, mais « Remettre » la retrouve).
 * @param {World} world @param {Client} c @param {number} now @returns {Unnoted[]}
 */
export function unnotedOf(world, c, now) {
  const program = programFor(world, c.id), today = todayOf(c, now), start = shift(today, -AWAY_MAX);
  if (!program || (c.status && c.status !== "actif") || !withCoachSince(c, start)) return [];
  return agenda(c, program, daysOf(world, c.id), rulesOf(world, c.id), now, { decisions: world.decisions }).days
    .filter(d => (d.absent || d.cancelled) && (!d.sick || d.stop) && d.date < today && d.date >= start && waits(world, d.date, today))
    .map(d => ({ id: unnotedId(c.id, d.date), clientId: c.id, date: d.date, sessionId: d.sessionId || "", name: d.name || "Séance", cancelled: !!d.cancelled }));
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
  return missed.filter(d => { const m = moveAt(days, d); return inPersonOn(c, d, m && m.kind === "in" ? m.from : null) && !absenceKnown(world, c.id, d); });
}

/** Celles que le coach n'a pas encore tranchées. @param {World} world @param {Client} c @param {number} now */
export const unnotedOpen = (world, c, now) => unnotedOf(world, c, now).filter(u => { const s = world.cards && world.cards[u.id]; return !u.cancelled && !(s && isNum(s.done)); });
