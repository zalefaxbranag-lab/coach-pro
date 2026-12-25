// @ts-check
/**
 * Les douleurs d'un élève, vues par son coach (C07, VE-01) : une par zone et par épisode (`painEpisode`, readiness.js),
 * avec ce que le coach en a déjà vu. Lues par la carte Sécurité, la liste, la fiche et « Tout roule » : même durée, même
 * note.
 * - Un signal (note au seuil du coach ou au-dessus, `limitOf`, ou douleur forte) reste dans la file tant qu'il n'est pas vu : l'app a
 *   dit à l'élève que son coach était prévenu. Une douleur forte n'a pas de limite ; un signal plus léger, `SIGNAL_DAYS`.
 * - Une carte vue revient quand il y a du nouveau : une douleur forte, une note nettement plus haute (`PAIN_STEP` points),
 *   « J'ai mal » pendant une séance, une autre zone ; et le jour où l'élève redit une douleur au seuil du coach (« Pareil »,
 *   RC1-18 : son app a dit qu'il le verrait), au plus tous les `AGAIN_DAYS` jours quand elle dure. Plus légère, notée au même
 *   niveau chaque matin, elle ne revient qu'au rappel (follow.js), tant qu'elle dure.
 * - Consentement : forme pas partagée (ou pendant une période restée privée), le coach ne sait que les signaux ; la durée se
 *   compte sur eux seuls (`coachPainDays`, shared.js).
 */
import { painListOf, painEpisode, painSaid, isLongPain, isSeverePain, limitOf, zoneAu, SEVERE_PAIN } from "./readiness.js";
import { rulesOf, daysOf, todayOf, tzOf, gap, shift, logsOf, isNum, isKey, at, dayKeyOf, dayWord, endDot } from "./util.js";
import { arr } from "./ops.js";
import { followOf, gesturesOf, hiddenAs } from "./follow.js";
import { coachPainDays } from "./shared.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Gesture} Gesture */
/** Une note de douleur du journal. @typedef {{ date:string, zone:string, score:number, note?:string, seuil?:number, severe:boolean }} PainEntry */
/** La même, vue par le coach. `signal` : transmise quoi qu'il arrive (seuil atteint, ou forte) ; `during` : pendant une
 *   séance. @typedef {PainEntry & { at:number, signal:boolean, during:boolean }} PainNote */
/**
 * `note` : la note montrée ; `latest` : ce que l'élève a dit depuis (null : rien de plus récent ; score 0 : « aucune
 * douleur ») ; `days` : durée de l'épisode ; `long` : plus de 7 jours ; `past` : finie ; `shown` : la carte est dans la file ;
 * `again` : déjà vue, et redite depuis, un autre jour, sans être plus forte.
 * @typedef {{ id:string, zone:string, since:string, days:number, max:number, long:boolean, past:boolean, note:PainNote,
 *   latest:{date:string, score:number}|null, follow:import("../lib/types.js").Follow, shown:boolean, again?:boolean }} PainSubject
 */

/** « Nettement plus forte » : deux points de plus que ce que le coach a vu. */
export const PAIN_STEP = 2;
/** Une douleur de plus de 7 jours, redite chaque matin au seuil : le coach la revoit tous les trois jours, pas tous les jours. */
export const AGAIN_DAYS = 3;
/** Un signal pas vu qui n'est pas une douleur forte se rappelle deux semaines (des vacances) ; une douleur forte, toujours. */
export const SIGNAL_DAYS = 14;

/** Le cran d'une note : une douleur forte par ses signes (« je ne peux plus appuyer ») vaut au moins 8. @param {PainNote} n */
const levelOf = n => (n.severe ? Math.max(SEVERE_PAIN, n.score) : n.score);

/** Toutes les douleurs du journal, de la plus ancienne à la plus récente (mémo : le journal est immuable). @type {WeakMap<object, PainEntry[]>} */
const ENTRIES = new WeakMap();
/** @param {Record<string, Day>} days @returns {PainEntry[]} */
function entriesOf(days) {
  let v = ENTRIES.get(days);
  if (!v) {
    v = [];
    for (const date in days) {
      const r = /** @type {any} */ (days[date] && days[date].readiness);
      if (r && (r.pain || r.pains) && isKey(date)) for (const p of painListOf(r)) v.push({ date, ...p, severe: isSeverePain(p.score, p.note) });
    }
    v.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    ENTRIES.set(days, v);
  }
  return v;
}

/** Jours où une douleur forte est notée (l'app a dit « pas de séance aujourd'hui »), dans l'ordre. @param {Record<string, Day>} days */
export const severeDays = days => entriesOf(days).filter(e => e.severe).map(e => e.date);

/** Une note telle que le coach la voit : son heure, et si elle arrive pendant une séance. @param {World} world @param {Client} c @param {Day} day @param {PainEntry} e @param {number} threshold @returns {PainNote} */
function noteOf(world, c, day, e, threshold) {
  // Heure du signal : celle de l'événement du fil (« J'ai mal »), sinon celle de la forme du jour.
  const said = arr(world.messages).reduce((x, m) => (m && m.clientId === c.id && m.from === "app" && m.ref && m.ref.id === `pain_${e.date}_${e.zone}` ? Math.max(x, m.at) : x), 0);
  const t = said || (day.readiness && isNum(day.readiness.at) ? day.readiness.at : at(e.date, 9, 0, tzOf(c)));
  return { ...e, at: t, signal: e.severe || e.score >= limitOf(e, threshold), during: logsOf(day).some(l => isNum(l.startedAt) && l.startedAt <= t && (!isNum(l.endedAt) || l.endedAt >= t)) };
}

/**
 * Douleurs d'un élève à montrer au coach, ou déjà vues mais toujours là ; la plus forte d'abord, celles qui sont finies
 * après celles qui durent ou attendent des nouvelles (RE-03 : la fiche cite la première).
 * @param {World} world @param {Client} c @param {number} now @returns {PainSubject[]}
 */
export function painsOf(world, c, now) {
  const today = todayOf(c, now), threshold = rulesOf(world, c.id).painThreshold;
  const days = coachPainDays(c, daysOf(world, c.id), threshold);
  const all = entriesOf(days);
  /** Notes par épisode (la même zone, sans interruption), lues de la plus récente à la plus ancienne : une note comprise
   * entre le début et la fin d'un épisode déjà trouvé en fait partie. @type {{ zone:string, since:string, list:PainEntry[] }[]} */
  const groups = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const e = all[i];
    if (e.date > today || !(e.severe || gap(e.date, today) <= SIGNAL_DAYS)) continue;
    const g = groups.find(x => x.zone === e.zone && e.date >= x.since);
    if (g) { g.list.unshift(e); continue; }
    const ep = painEpisode(days, e.date, e.zone);
    if (ep) groups.push({ zone: e.zone, since: ep.since, list: [e] });
  }
  /** @type {PainSubject[]} */
  const out = [];
  for (const { zone, since, list } of groups) {
    const last = list[list.length - 1].date;
    const id = `c-sec-pain-${c.id}-${since}-${zone}`;
    const legacy = legacyGestures(world, c.id, zone, since, last);
    const own = [...gesturesOf(world.cards && world.cards[id]), ...legacy].sort((a, b) => a.at - b.at);
    const seen = own[own.length - 1];
    const cur = painEpisode(days, today, zone);
    const past = !cur || cur.since !== since;
    // Vue, et finie depuis : plus rien à dire (chaque ancienne douleur forte s'arrête ici).
    if (seen && past && gap(last, today) > 1) continue;
    const ep = /** @type {import("./readiness.js").PainEpisode} */ (past ? painEpisode(days, last, zone) : cur);
    const notes = list.map(e => noteOf(world, c, days[e.date], e, threshold));
    const long = isLongPain(ep);
    /** Cran vu lors d'un geste d'avant `level` : la note connue à ce moment-là. @param {Gesture} g */
    const seenLevel = g => (isNum(g.level) ? g.level : levelOf(notes.filter(n => n.at <= g.at).pop() || notes[0]));
    /** Du nouveau depuis ce geste ? @param {PainNote} n @param {Gesture} g */
    const isNews = (n, g) => n.at > g.at && (n.severe || (n.signal && n.during) || levelOf(n) >= seenLevel(g) + PAIN_STEP || (n.signal && seenLevel(g) < limitOf(n, threshold)));
    let news = seen ? notes.filter(n => isNews(n, seen)) : [];
    // Redite un autre jour, toujours au seuil : elle remonte ce jour-là. « Aucune » depuis : le coach l'a vue, elle est finie.
    const said = seen && !news.length && !past ? notes[notes.length - 1] : null;
    const again = !!said && !!seen && said.signal && said.at > seen.at && gap(dayKeyOf(seen.at, tzOf(c)), said.date) >= (long ? AGAIN_DAYS : 1) && (latestOf(days, said, today) || said).score > 0;
    if (said && again) news = [said];
    const signals = seen ? news : notes.filter(n => n.signal);
    // Rien vu : il faut un signal, ou une douleur qui dure. Déjà vu : du nouveau, ou une douleur toujours là (une douleur
    // courte que l'élève ne note plus depuis trois jours est finie pour le coach qui l'a vue).
    if (seen ? !news.length && (past || (!long && gap(last, today) > 2)) : !signals.length && (past || !long)) continue;
    const note = signals.filter(n => n.severe).pop() || signals.filter(n => n.signal).pop() || signals[signals.length - 1] || notes[notes.length - 1];
    const follow = followOf(world, id, { others: legacy, level: levelOf(note), worse: () => news.length > 0 });
    out.push({
      id, zone, since, days: past ? ep.days : gap(since, today) + 1, max: ep.max, long, past, note, latest: latestOf(days, note, today), follow,
      shown: !hiddenAs(world, /** @type {any} */ ({ id, follow }), now), ...(again ? { again } : {}),
    });
  }
  return out.sort((a, b) => Number(painOver(a)) - Number(painOver(b)) || levelOf(b.note) - levelOf(a.note) || b.note.at - a.note.at);
}

/** Une douleur forte que le coach n'a pas encore vue passe avant toute relance (VE-01). @param {World} world @param {Client} c @param {number} now */
export const severeUnseen = (world, c, now) => painsOf(world, c, now).some(p => p.shown && p.note.severe);

/**
 * Ce que l'élève a dit de cette douleur après la note montrée : une autre note, ou « aucune douleur » (score 0). null :
 * rien de plus récent, ou pas partagé.
 * @param {Record<string, Day>} days @param {PainNote} note @param {string} today
 */
function latestOf(days, note, today) {
  for (let d = today; d > note.date; d = shift(d, -1)) {
    const r = days[d] && days[d].readiness;
    if (!r) continue;
    const score = painSaid(r, note.zone);
    if (score !== null) return { date: d, score };
  }
  return null;
}

/**
 * Gestes faits sur les cartes d'avant (une par jour de douleur, une par « douleur de plus de 7 jours ») : la même douleur,
 * déjà vue. @param {World} world @param {string} id @param {string} zone @param {string} since @param {string} last
 * @returns {Gesture[]}
 */
function legacyGestures(world, id, zone, since, last) {
  const cards = world.cards || {};
  /** @type {Gesture[]} */
  const out = [];
  for (let d = since; d <= last; d = shift(d, 1)) {
    if (d !== since) out.push(...gesturesOf(cards[`c-sec-pain-${id}-${d}-${zone}`]));
    out.push(...gesturesOf(cards[`c-sec-long-${id}-${zone}-${d}`]));
  }
  return out;
}

/** Plus de douleur depuis la note montrée ? @param {PainSubject} p */
export const painOver = p => p.past || (!!p.latest && p.latest.score === 0);

/**
 * Titre de la carte : « Ana a mal au genou (5/10) », « …, depuis 42 jours », « Ana : douleur au genou depuis 42 jours » ;
 * une douleur forte lue plus tard dit son jour (« Hugo : douleur forte au genou (9/10) mardi »), une douleur finie aussi.
 * @param {PainSubject} p @param {string} first @param {string} today
 */
export function painTitle(p, first, today) {
  const au = zoneAu(p.zone), n = `${p.note.score}/10`, over = painOver(p), since = p.long && !over ? `, depuis ${p.days} jours` : "";
  const day = p.note.date === today ? "" : ` ${dayWord(p.note.date, today)}`;
  if (p.note.severe) return `${first} : douleur forte ${au} (${n})${since || day}`;
  if (p.note.signal) return over ? `${first} a eu mal ${au} (${n})${day}` : `${first} a mal ${au} (${n})${since}`;
  return `${first} : douleur ${au} depuis ${p.days} jours`;
}

/**
 * La même chose en une phrase, pour la liste et la fiche : « Ana a mal au genou (5/10) aujourd'hui. », « … depuis hier. »,
 * « Ana signale une douleur au genou depuis 42 jours. » Notée de nouveau depuis, plus forte ou plus faible : les deux notes, chacune à
 * son jour (« Ana a mal au genou : 8/10 lundi, 2/10 aujourd'hui. »), jamais « a mal (8/10) » le jour où elle dit 2/10 (E5-11).
 * @param {PainSubject} p @param {string} first @param {string} today
 */
export function painSentence(p, first, today) {
  const au = zoneAu(p.zone), n = `(${p.note.score}/10)`, day = dayWord(p.note.date, today);
  if (painOver(p)) return endDot(`${first} a eu mal ${au} ${n} ${day}`);
  const now = p.latest && p.latest.score !== p.note.score ? `${p.latest.score}/10 ${dayWord(p.latest.date, today)}` : "";
  if (now) return endDot(`${first} a mal ${au}${p.long ? ` depuis ${p.days} jours` : ""} : ${p.note.score}/10 ${day}, ${now}`);
  if (p.long) return p.note.signal ? `${first} a mal ${au} ${n} depuis ${p.days} jours.` : `${first} signale une douleur ${au} depuis ${p.days} jours.`;
  return endDot(`${first} a mal ${au} ${n} ${p.note.date === today ? day : `depuis ${day}`}`);
}
