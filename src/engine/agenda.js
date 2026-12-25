// @ts-check
/**
 * Agenda : ce que chaque jour est pour un élève. Une seule source pour l'app élève, la fiche du coach, les bilans
 * et le simulateur. Logique reprise de v15 :
 * - les séances se font dans l'ordre du programme, par « tours » (une séance refaite avant la fin d'un tour en ouvre un
 *   nouveau ; une séance n'est jamais perdue en changeant d'ordre) ;
 * - une séance ratée suit la règle du coach (décaler, sauter, rattraper le week-end) ; en présentiel (élève en
 *   présentiel, ou jours `coachDays` d'un hybride), elle n'est jamais décalée : jour « absent », le coach décide ;
 * - niveau Essentiel : jamais plus d'une séance de retard, et après deux séances ratées, une séance express ;
 * - une seule séance prévue par jour ; une séance faite un jour de repos (ou une deuxième séance dans la journée) met
 *   en avance.
 * Pur : tout vient des arguments. Les décisions annulées par le coach ou l'élève (`opts.decisions`) inversent l'effet
 * de la règle pour le jour concerné.
 */
import { dayName } from "../lib/dates.js";
import { dn, kn, shift, wdn, mondayDn, todayOf, normRules, dayWord, sessionOf, activeLog, countsForAgenda, isKey, clamp, isNum, programStart, logsOf, awaitingInvite, hasCounted, visitsOf, twinOf, inPersonOn, rdvOf, ficheAt, endDot } from "./util.js";
import { laSeance, SeanceNom } from "./words.js";
import { activeAlertsOf, alertTodayWhy } from "./alerts.js";
import { painOf, isSeverePain, severePainWhy } from "./readiness.js";
import { pausesOf, offIn, pauseWhy, resumePlanned } from "./pause.js";
import { detourOn, detoursOf } from "./detour.js";
import { excusedBy, missedWords } from "./excused.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Session} Session */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../lib/types.js").Decision} Decision */

/**
 * @typedef {{ date:string, kind:'seance'|'repos', status:'faite'|'manquee'|'prevue'|'repos'|'aujourdhui',
 *   sessionId?:string, name?:string, optional?:boolean, catchup?:boolean, express?:boolean, sick?:boolean,
 *   logId?:string, inProgress?:boolean, abandoned?:boolean, unfinished?:boolean, by?:'eleve'|'coach', count?:number,
 *   stop?:string, absent?:boolean, before?:boolean, discovery?:boolean, movedFrom?:string, movedTo?:string, madeUp?:boolean, paused?:boolean, cancelled?:boolean }} AgendaDay
 * sick : jour excusé (excused.js) : malade, ou arrêté par l'app ; `stop` dit alors pourquoi (« douleur », « alerte ») ;
 * count : nombre de séances comptées ce jour-là (présent seulement s'il y en a plus d'une) ;
 * absent : séance en présentiel prévue et pas faite (jamais décalée, voir K8) ;
 * cancelled : séance qui n'a pas eu lieu, dit par le coach (`day.cancelled`, presence.js) : jour neutre, `name` la nomme ;
 * unfinished : jour passé dont la séance est restée ouverte (jamais terminée ni arrêtée) : ni « faite », ni « en cours » ;
 * before : séance prévue et pas faite AVANT la toute première séance du programme : aucune règle ne s'applique (rien
 *   n'est décalé, sauté ni raccourci, la première séance reste la première du programme).
 * discovery : toute première séance d'un élève Essentiel, en version découverte de 20 min (`express` aussi, CB-13).
 * movedFrom : séance déplacée ici depuis ce jour-là ; movedTo : la séance prévue ce jour-là est partie à ce jour-là
 *   (rythme fixe, voir `moveAt`) ; madeUp : personne ne l'avait déplacée, l'élève l'a simplement faite un autre jour de
 *   la même semaine (C15) : rien de manqué, ni série cassée, ni « pas faite ».
 * paused : jour d'une pause du suivi (en cours, ou passée : `breaks`, voir pause.js) : neutre, rien n'y est prévu ni
 *   manqué, aucune règle ne s'applique (le retard repart de zéro).
 */
/**
 * @typedef {{ kind:'seance_decalee'|'seance_sautee'|'rattrapage_propose'|'seance_retiree'|'seance_express',
 *   date:string, sessionId?:string, name?:string, nextId?:string, nextName?:string, toDate?:string|null,
 *   sick?:boolean, stop?:string }} AgendaEvent
 */
/**
 * @typedef {{ kind:'seance'|'repos'|'faite', why:string, session?:Session, sessionId?:string, name?:string,
 *   express?:boolean, optional?:boolean, inProgress?:boolean, logId?:string, sick?:boolean, paused?:boolean,
 *   abandoned?:boolean, alert?:boolean, painStop?:boolean, waiting?:boolean, first?:boolean, discovery?:boolean,
 *   resumeOn?:string|null }} AgendaToday
 * waiting : invitation pas encore ouverte (K11), rien n'est prévu.
 * paused : suivi en pause ou terminé ; resumeOn : suivi en pause, reprise prévue (null sans date).
 * first : nouvel élève sans séance faite, un jour sans séance prévue : la première séance (la prochaine prévue) est
 * proposée dès aujourd'hui (`kind:'seance'`, `optional`), « quand tu veux ». Jamais en présentiel.
 * Repos : `why` ne commence jamais par « Repos aujourd'hui » (les vues le titrent déjà).
 * alert : l'élève a signalé un signe grave aujourd'hui (K1) : repos, `why` dit quoi faire.
 * painStop : douleur forte aujourd'hui (8/10 ou plus, ou blessure aiguë : voir `isSeverePain`) : séance arrêtée ou
 * annulée, repos, `why` dit quoi faire. Jamais de remplacement d'exercice.
 */
/**
 * @typedef {{ date:string, today:AgendaToday, week:AgendaDay[], next:{date:string, sessionId:string, name:string}|null,
 *   lag:number, days:AgendaDay[], events:AgendaEvent[], schedule:{mode:'fixe'|'souple', days?:number[], perWeek?:number} }} Agenda
 * lag : séances de retard aujourd'hui (0 si l'élève est à jour ou en avance).
 */
/**
 * @typedef {{ decisions?: Decision[], overrides?: Set<string>, coachName?: string, solo?: boolean }} AgendaOpts
 * coachName : prénom du coach pour les textes ; solo : mode sans coach (aucun texte ne parle d'un coach).
 */

/** Jours d'historique relus (9 semaines) et jours projetés. */
export const WINDOW = 63;
export const HORIZON = 14;
/** Types de décisions logistiques produites par l'agenda. */
export const AGENDA_KINDS = ["seance_decalee", "seance_sautee", "rattrapage_propose", "seance_retiree", "seance_express"];
/** Au moins un jour avec une séance qui compte ? (sans copier la liste des jours) @param {Record<string, Day>|undefined} days */
function anyCounted(days) {
  for (const k in days || {}) if (hasCounted(days[k])) return true;
  return false;
}
/** Liste vide partagée (jamais modifiée). @type {SessionLog[]} */
const NONE = /** @type {any} */ (Object.freeze([]));
/**
 * Séances comptées d'un jour (faites, ou commencées avec au moins une série), dans l'ordre. Liste à lire seulement.
 * @param {Day|undefined} day @returns {SessionLog[]}
 */
function counted(day) {
  const list = day && Array.isArray(day.sessions) ? day.sessions : null;
  if (!list || !list.length) return NONE;
  /** @type {SessionLog[]|null} */
  let out = null;
  for (let i = 0; i < list.length; i++) { const l = list[i]; if (l && typeof l === "object" && countsForAgenda(l)) (out || (out = [])).push(l); }
  if (out && out.length > 1) { const once = visitsOf(day); return out.filter(l => once.includes(l)); } // notée des deux côtés : une seule (RC1-14)
  return out || NONE;
}

/**
 * Tour de séances en cours : `a` = position de départ du tour, `done` = séances déjà faites dans ce tour (bits, par
 * position dans `ids` ; au-delà de 30 séances, les positions suivantes partagent le dernier bit, sans effet pratique).
 * @typedef {{ a:number, done:number, n:number }} Round
 */
/** @param {number} i */
const bit = i => 2 ** Math.min(i, 30);
/** @param {Round|null} round @param {string} id @param {string[]} ids @returns {Round} */
function step(round, id, ids) {
  const i = ids.indexOf(id);
  const b = bit(Math.max(0, i));
  const has = !!round && Math.floor(round.done / b) % 2 === 1;
  /** @type {Round} */
  const r = !round || has ? { a: Math.max(0, i), done: b, n: 1 } : { a: round.a, done: round.done + b, n: round.n + 1 };
  // Tour complet. Chaque pas d'un tour ajoute une séance pas encore faite dans ce tour : `n` est le nombre de bits de
  // `done` (pas besoin de les recompter).
  if (r.n >= Math.min(ids.length, 31)) return { a: r.a, done: 0, n: 0 };
  return r;
}
/** @param {Round|null} round @param {string[]} ids */
function pending(round, ids) {
  const n = ids.length, a = round ? round.a : 0;
  for (let i = 0; i < n; i++) { const j = (a + i) % n; if (!round || Math.floor(round.done / bit(j)) % 2 === 0) return ids[j]; }
  return ids[a % n];
}

/** Séance `id` déjà faite dans le tour en cours ? @param {Round|null} round @param {string} id @param {string[]} ids */
function doneIn(round, id, ids) {
  const i = ids.indexOf(id);
  return !!round && i >= 0 && Math.floor(round.done / bit(i)) % 2 === 1;
}
/**
 * Comme `pending`, sans les séances de `skip` (gardées pour un jour plus loin). Si tout ce qui reste du tour est gardé :
 * la première de l'ordre qui ne l'est pas (elle ouvre un nouveau tour).
 * @param {Round|null} round @param {string[]} ids @param {Set<string>} skip
 */
function pendingExcept(round, ids, skip) {
  if (!skip.size) return pending(round, ids);
  const n = ids.length, a = round ? round.a : 0;
  for (let i = 0; i < n; i++) { const j = (a + i) % n; if ((!round || Math.floor(round.done / bit(j)) % 2 === 0) && !skip.has(ids[j])) return ids[j]; }
  for (let i = 0; i < n; i++) { const j = (a + i) % n; if (!skip.has(ids[j])) return ids[j]; }
  return pending(round, ids);
}

/** Aujourd'hui excusé : repos, et la séance prévue attend. @param {string} date @param {Day|undefined} day @returns {AgendaDay} */
function restToday(date, day) {
  const off = excusedBy(day);
  return { date, kind: "repos", status: "repos", sick: true, ...(off && off !== "malade" ? { stop: off } : {}) };
}

/**
 * Séance avancée (jour d'arrivée `to` avant le jour d'origine `from`) qui n'a pas été faite le jour d'arrivée, passé (ou
 * aujourd'hui, malade) : rien n'était en retard, le déplacement tombe et la séance revient à son jour d'origine, les
 * autres jours gardent les leurs (jamais « décalée » ni « sautée »). `today` inconnu : jamais.
 * @param {Record<string, Day>|undefined} days @param {string} from @param {string} to @param {string} [today]
 */
function lapsedAdvance(days, from, to, today) {
  if (!today || !(to < from) || to > today) return false;
  const d = days && days[to];
  if (hasCounted(d)) return false;
  return to < today || !!excusedBy(d);
}
/**
 * Déplacement qui compte un jour donné (rythme fixe) : une séance arrive (`in`, venue du jour `from`), ou la séance
 * prévue ce jour-là est partie (`out`, au jour `to`), ou rien. Une séance faite (ou commencée) quand même le jour
 * d'origine annule le déplacement, au départ comme à l'arrivée ; une séance avancée et pas faite à son nouveau jour
 * aussi, une fois ce jour passé (`lapsedAdvance`, avec `today`). Une arrivée l'emporte sur un départ (un jour
 * d'entraînement dont la séance est partie peut en recevoir une autre).
 * @param {Record<string, Day>|undefined} days @param {string} key @param {string} [today]
 * @returns {{kind:'in', from:string, sessionId:string|null}|{kind:'out', to:string}|null}
 */
export function moveAt(days, key, today) {
  const day = days && days[key];
  if (!day || typeof day !== "object") return null;
  const i = day.moveIn;
  if (i && typeof i === "object" && isKey(i.from) && i.from !== key && !hasCounted(/** @type {Record<string, Day>} */ (days)[i.from])
    && !lapsedAdvance(days, i.from, key, today)) {
    return { kind: "in", from: i.from, sessionId: typeof i.sessionId === "string" && i.sessionId ? i.sessionId : null };
  }
  const o = day.moveOut;
  if (o && typeof o === "object" && isKey(o.to) && o.to !== key && !hasCounted(day) && !lapsedAdvance(days, key, o.to, today)) return { kind: "out", to: o.to };
  return null;
}

/** Règle d'une séance manquée, d'après la décision qui l'a annoncée. @type {Record<string, string>} */
const RULE_TOLD = { seance_decalee: "decaler", seance_retiree: "decaler", seance_sautee: "sauter", rattrapage_propose: "rattraper_weekend" };
/**
 * Ce que les décisions d'agenda de cet élève imposent, jour par jour :
 * - annulée : « AAAA-MM-JJ|type » ;
 * - déjà annoncée avec une autre règle que celle d'aujourd'hui (`missed`, changée depuis) : « AAAA-MM-JJ|regle:decaler ».
 *   « La séance A passe à mercredi » reste vrai : une règle changée vaut pour les séances suivantes.
 * @param {Decision[]|undefined} decisions @param {string} clientId @param {string} [missed] @returns {Set<string>}
 */
export function overridesFrom(decisions, clientId, missed) {
  const s = new Set();
  if (Array.isArray(decisions)) {
    for (const d of decisions) {
      if (!d || d.clientId !== clientId || !AGENDA_KINDS.includes(d.kind) || !d.data || typeof d.data.date !== "string") continue;
      if (d.status === "annulee") s.add(`${d.data.date}|${d.kind}`);
      else if (missed && d.status === "appliquee" && RULE_TOLD[d.kind] && RULE_TOLD[d.kind] !== missed) s.add(`${d.data.date}|regle:${RULE_TOLD[d.kind]}`);
    }
  }
  return s;
}

/**
 * Avancement du programme en cours (K7). null : pas de programme, programme sans durée (`weeks`), ou élève pas encore
 * arrivé. `startedOn` : premier jour (assignation, jamais avant l'arrivée) ; `endsOn` : dernier jour inclus ;
 * `daysLeft` : jours restants après aujourd'hui (0 le dernier jour et après) ; `over` : aujourd'hui après `endsOn`.
 * Les jours sans suivi (pause, ou fin puis reprise : `pausesOf`) ne comptent pas : le programme attend l'élève, la
 * semaine ne bouge pas pendant une pause et la fin recule d'autant. Pause en cours : `paused`, `daysLeft` compte les jours
 * de suivi qui restent, et `endsOn` part de la reprise prévue ; sans date, de demain au plus tôt (`open` : la fin recule
 * encore chaque jour, à ne pas annoncer). Les jours passés avec un autre programme avant de revenir à celui-ci (detour.js)
 * ne comptent pas non plus.
 * @param {Client} client @param {Program|null|undefined} program @param {string} today @param {Record<string, Day>} [days]
 * @returns {{ week:number, weeks:number, startedOn:string, endsOn:string, daysLeft:number, over:boolean, paused?:boolean, open?:boolean }|null}
 */
export function progressOf(client, program, today, days) {
  if (!client || !program || !isNum(program.weeks) || program.weeks < 1 || !isKey(today)) return null;
  const start = programStart(client, program).key;
  if (!start) return null;
  const weeks = Math.round(program.weeks);
  const s = dn(start), t = dn(today);
  let end = s + weeks * 7 - 1, off = 0, paused = false, seen = s;
  const until = resumePlanned(client, today), pauses = pausesOf(client, days, today), aside = detoursOf(client, program);
  for (const p of aside.length ? [...aside.map(e => ({ from: e.from, to: /** @type {string|null} */ (shift(e.to, 1)) })), ...pauses].sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0)) : pauses) {
    const a = Math.max(seen, dn(p.from)), b = p.to !== null ? dn(p.to) : until ? dn(until) : t + 1;
    if (a > end || b <= a) continue; // pause d'après la fin du programme, ou d'avant son début ; jours déjà comptés
    seen = b;
    end += b - a;
    off += Math.max(0, Math.min(b, t) - a);
    if (p.to === null) paused = true;
  }
  const done = t - s - off; // jours de suivi déjà passés, aujourd'hui non compris
  const base = { week: clamp(Math.floor(done / 7) + 1, 1, weeks), weeks, startedOn: start, endsOn: kn(end) };
  return paused ? { ...base, daysLeft: Math.max(0, weeks * 7 - done), over: false, paused: true, ...(until ? {} : { open: true }) }
    : { ...base, daysLeft: Math.max(0, end - t), over: t > end };
}

/** Rythme lu dans le programme (repli sûr : souple, 3 par semaine). @param {Program|null|undefined} program */
export function scheduleOf(program) {
  const sc = program && program.schedule;
  if (sc && sc.mode === "fixe" && Array.isArray(sc.days)) {
    const days = [...new Set(sc.days.filter(d => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b);
    if (days.length) return { mode: /** @type {'fixe'} */ ("fixe"), days };
  }
  if (sc && sc.mode === "souple" && Number.isInteger(sc.perWeek)) return { mode: /** @type {'souple'} */ ("souple"), perWeek: clamp(sc.perWeek, 1, 7) };
  return { mode: /** @type {'souple'} */ ("souple"), perWeek: 3 };
}

/**
 * Plannings d'avant d'un programme (`program.rhythms`, posés quand le coach change les jours, C06), du plus ancien au plus
 * récent : `to`, dernier jour où il valait (numéro de jour). @param {Program|null|undefined} program
 * @returns {{ to:number, sc:ReturnType<typeof scheduleOf> }[]}
 */
export function pastRhythms(program) {
  const list = program && Array.isArray(program.rhythms) ? program.rhythms : [];
  return list.filter(r => r && isKey(r.to) && r.schedule && typeof r.schedule === "object")
    .map(r => ({ to: dn(r.to), sc: scheduleOf(/** @type {any} */ ({ schedule: r.schedule })) })).sort((a, b) => a.to - b.to);
}
/** Planning en vigueur un jour donné : celui d'aujourd'hui, ou celui d'alors si le coach l'a changé depuis. @param {Program|null|undefined} program @param {string} key */
export const scheduleAt = (program, key) => { const p = pastRhythms(program).find(r => dn(key) <= r.to); return p ? p.sc : scheduleOf(program); };

/**
 * Un jour prévu qui reste au repos (EL1-16) : la séance de la veille était en avance, elle en tient lieu, et son programme laisse toujours
 * un jour entre deux séances. La suivante attend alors le prochain jour prévu, jamais « demain ». La veille rattrapait un jour manqué de la
 * semaine (« lundi fait mardi ») : le planning du coach ne bouge pas, la semaine garde toutes ses séances (C15). Au niveau Essentiel, qui
 * débute, on souffle dans les deux cas. La même règle pour l'agenda, le compte de la semaine et l'objectif.
 * @param {Client} client @param {(d:number) => ReturnType<typeof scheduleOf>} scAt le rythme en vigueur un jour donné
 * @param {Record<string, Day>|undefined} days @param {number} d @param {number} from premier jour de ce programme @param {string} [today]
 */
export const easedOn = (client, scAt, days, d, from, today) =>
  !!days && mayRest(client, scAt, days, d, from, today) && (ficheAt(client, kn(d)).level === "essentiel" || aheadOn(client, scAt, days, d - 1, from, today) > 0);

/**
 * Les séances du jour `e` faites en avance : celles qui ne rattrapent aucun jour prévu manqué plus tôt dans la même semaine. Le compte de
 * `pairMadeUp` : chaque jour manqué prend la première séance en plus d'après. Un jour excusé (malade), annulé, en pause, au repos (`easedOn`)
 * ou en présentiel n'est pas à rattraper.
 * @param {Client} client @param {(d:number) => ReturnType<typeof scheduleOf>} scAt @param {Record<string, Day>} days @param {number} e
 * @param {number} from @param {string} [today] @returns {number}
 */
function aheadOn(client, scAt, days, e, from, today) {
  const start = Math.max(mondayDn(e), from), offs = pausesOf(client, days, /** @type {string} */ (today || kn(e)));
  let owed = 0, ahead = 0;
  for (let x = start; x <= e; x++) {
    const key = kn(x), day = days[key], mv = moveAt(days, key, today), s = scAt(x), eve = ahead;
    const due = mv ? mv.kind === "in" : s.mode === "fixe" && s.days.includes(wdn(x)), more = visitsOf(day).filter(countsForAgenda).length - (due ? 1 : 0);
    ahead = 0;
    if (more > 0) { ahead = Math.max(0, more - owed); owed = Math.max(0, owed - more); continue; }
    if (!due || more === 0 || excusedBy(day) || (day && day.cancelled) || rdvOf(day) || offIn(offs, key) || inPersonOn(client, key, mv && mv.kind === "in" ? mv.from : null)) continue;
    // Au repos après une séance en avance : rien à rattraper. Le lundi regarde la fin de la semaine d'avant.
    const rests = mayRest(client, scAt, days, x, from, today) && (ficheAt(client, key).level === "essentiel" || (x > start ? eve : aheadOn(client, scAt, days, x - 1, from, today)) > 0);
    if (!rests) owed++;
  }
  return ahead;
}

/**
 * Un jour prévu, sans séance, au lendemain d'une séance faite un jour où rien n'était prévu. Ce que le coach ou l'élève ont voulu ne bouge
 * pas : des jours d'affilée dans le programme, une séance déplacée exprès, un rendez-vous, une séance menée par le coach.
 * @param {Client} client @param {(d:number) => ReturnType<typeof scheduleOf>} scAt @param {Record<string, Day>} days @param {number} d
 * @param {number} from @param {string} [today]
 */
function mayRest(client, scAt, days, d, from, today) {
  const key = kn(d), eve = kn(d - 1), last = days[eve], day = days[key];
  if (d <= from || !last || !logsOf(last).some(l => l.by !== "coach" && !twinOf(last, l) && countsForAgenda(l)) || hasCounted(day) || rdvOf(last) || rdvOf(day)) return false;
  const s = scAt(d), was = scAt(d - 1);
  return s.mode === "fixe" && s.days.includes(wdn(d)) && !s.days.some(x => s.days.includes((x % 7) + 1)) && was.mode === "fixe" && !was.days.includes(wdn(d - 1))
    && !moveAt(days, eve, today) && !moveAt(days, key, today) && !inPersonOn(client, key, null);
}

/**
 * Séances faites un autre jour de la semaine que prévu (C15) : chaque jour manqué prend la première séance en plus
 * d'après, sinon la dernière d'avant, dans la même semaine (lundi → dimanche). « Lundi fait mardi » n'est pas manqué.
 * Un jour laissé au repos (`eased`, `easedOn`) prend d'abord celle de la veille.
 * @param {number[]} missed @param {number[]} extra  numéros de jour, croissants (un jour répété : autant de séances en plus)
 * @param {Set<number>} [eased]
 * @returns {Map<number, number>}  jour manqué → jour où la séance a été faite
 */
export function pairMadeUp(missed, extra, eased) {
  const left = extra.slice();
  /** @type {Map<number, number>} */
  const out = new Map();
  for (const d of missed) {
    const mon = mondayDn(d);
    let i = eased && eased.has(d) ? left.indexOf(d - 1) : -1;
    if (i < 0) i = left.findIndex(x => x > d && mondayDn(x) === mon);
    if (i < 0) for (let k = left.length - 1; k >= 0; k--) if (left[k] < d && mondayDn(left[k]) === mon) { i = k; break; }
    if (i >= 0) out.set(d, left.splice(i, 1)[0]);
  }
  return out;
}

/**
 * Parcourt les jours de la fenêtre (9 semaines avant aujourd'hui → 2 semaines après).
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} rules
 * @param {string} today @param {Set<string>} overrides
 */
function walk(client, program, days, rules, today, overrides) {
  /** @type {AgendaDay[]} */
  const out = [];
  /** @type {AgendaEvent[]} */
  const events = [];
  const sessions = (program && Array.isArray(program.sessions) ? program.sessions : []).filter(s => s && typeof s.id === "string");
  const ids = sessions.map(s => s.id);
  /** Nom de la séance (la première qui porte cet id). @type {Map<string, string>} */
  const names = new Map();
  for (const s of sessions) if (!names.has(s.id)) names.set(s.id, s.name || "Séance");
  const nameOf = (/** @type {string} */ id) => names.get(id) || "Séance";
  const n = ids.length;
  const sc = scheduleOf(program);
  // Planning en vigueur le jour d : chaque jour passé se juge avec les jours d'alors, jamais avec ceux d'aujourd'hui (C06).
  const rhythms = pastRhythms(program);
  /** @param {number} d */
  const scAt = d => { for (const r of rhythms) if (d <= r.to) return r.sc; return sc; };
  /** @param {number} d */
  const fixedAt = d => scAt(d).mode === "fixe";
  const fixed = sc.mode === "fixe"; // aujourd'hui et après
  /** Jour prévu par le planning. @param {number} d */
  const inPlan = d => { const s = scAt(d); return s.mode === "fixe" && s.days.includes(wdn(d)); };
  // Une séance déplacée quelque part ? Presque jamais : sans ça, les déplacements ne se cherchent pas jour par jour.
  let anyMove = false;
  for (const k in days) { const x = days[k]; if (x && (x.moveIn || x.moveOut)) { anyMove = true; break; } }
  /** Déplacement du jour d (rythme fixe seulement, voir `moveAt`). @param {number} d */
  const moved = d => (anyMove && fixedAt(d) ? moveAt(days, kn(d), today) : null);
  /** Jour d'entraînement, séances déplacées comprises. @param {number} d */
  const isTrain = d => { const m = moved(d); return m ? m.kind === "in" : inPlan(d); };
  const perWeek = sc.mode === "souple" ? sc.perWeek : 0;
  const todayDn = dn(today);
  const sinceDn = isKey(client.since) ? Math.min(dn(client.since), todayDn + HORIZON) : todayDn;
  const startDn = Math.max(sinceDn, todayDn - WINDOW);
  // Le programme commence à son assignation : avant, rien n'est jugé avec lui (jours neutres, rotation intacte).
  const ps = programStart(client, program);
  const progDn = ps.key ? Math.min(Math.max(sinceDn, dn(ps.key)), todayDn + HORIZON) : sinceDn;
  /** Journal fait avec le programme en cours (depuis son assignation) ? @param {number} d @param {SessionLog} l */
  const ofProgram = (d, l) => d > progDn || (d === progDn && (ps.at === null || !isNum(l.startedAt) || l.startedAt >= ps.at));
  const endDn = todayDn + HORIZON;
  // Invité pas encore arrivé (K11), suivi terminé : aucune séance prévue. Suivi en pause : les jours d'avant la pause
  // gardent leur sens ; dès son premier jour, et pendant les pauses passées (`breaks`), jours neutres (pause.js).
  const active = (!client.status || client.status === "actif" || client.status === "en_pause") && !awaitingInvite(client, days);
  const offSpans = pausesOf(client, days, today), detours = detoursOf(client, program);
  // Niveau de ce jour-là : un niveau changé en route ne refait pas les reçus des jours passés (C17).
  const essentiel = client.level === "essentiel", dated = Array.isArray(client.formats) && client.formats.length > 0;
  /** @param {string} key */
  const essentielOn = key => (dated ? ficheAt(client, key).level === "essentiel" : essentiel);
  // Séances en présentiel (K8) : la règle commune (`inPersonOn`) ; une séance déplacée garde le présentiel de son jour
  // d'origine.
  /** @param {number} d */
  const inPersonAt = d => { const m = moved(d); return !!rdvOf(days[kn(d)]) || inPersonOn(client, kn(d), m && m.kind === "in" ? m.from : null); }; // rendez-vous gardé (rdv.js)
  /** Un jour de repos le week-end, avec le planning du jour d ? @param {number} d */
  const hasWeekendRest = d => { const s = scAt(d); return s.mode === "fixe" && (!s.days.includes(6) || !s.days.includes(7)); };
  // Toute première séance d'un élève Essentiel (CB-13) : une version découverte de 20 min (l'échauffement, puis trois
  // exercices de deux séries), pour découvrir sans s'épuiser. Jamais en présentiel (le coach la mène), jamais après une
  // séance déjà comptée, même d'un ancien programme. Seule la première séance prévue la reçoit.
  let discovery = essentiel && !anyCounted(days);
  /** @param {number} d */
  const nextTrain = d => { for (let x = d + 1; x <= d + 14; x++) if (isTrain(x)) return kn(x); return null; };
  /** @param {number} from @param {number} until */
  const firstWeekendRest = (from, until) => { for (let x = from; x <= until; x++) if (wdn(x) >= 6 && !isTrain(x)) return kn(x); return null; };

  // Rythme fixe avec autant de séances que de jours (ou un multiple) : la séance i tombe le jour days[i] la première
  // semaine, quel que soit le jour où le programme commence (attribution, début différé, nouveau cycle). Le premier jour
  // d'entraînement reçoit la séance de son jour (« lundi A, mardi C, jeudi B, samedi D » est respecté), puis la rotation
  // continue dans l'ordre. Autres cas, et tout premier programme en suite (« Séance A, B, C » : `fromFirst`, arrival.js) : le tour
  // commence à la première séance de la liste.
  /** @type {Round|null} */
  let round = null;
  const sc0 = scAt(progDn), fixedDays = sc0.mode === "fixe" ? sc0.days : [];
  if (n && fixedDays.length && n % fixedDays.length === 0 && !(program && program.fromFirst === true)) {
    for (let d = progDn; d < progDn + 7; d++) {
      const i = fixedDays.indexOf(wdn(d));
      if (i >= 0) { round = { a: i, done: 0, n: 0 }; break; }
    }
  }
  // Premier jour rejoué (au plus un an avant la fenêtre, jamais avant le programme).
  const firstDn = Math.max(progDn, startDn - 366);
  // Séances déplacées (rythme fixe), CR-02 : la séance garde SA place dans l'ordre du programme, celle de son jour
  // d'origine (« créneau » du départ) ; le jour d'arrivée la montre sans faire avancer l'ordre. Les autres jours gardent
  // donc leur séance, que le déplacement aille en avant ou en arrière. Un déplacement compte s'il est « tenu » : jour
  // d'arrivée à venir (ou aujourd'hui), ou passé avec une séance comptée (celle-ci prend la place du départ dans l'ordre).
  // Arrivée passée sans séance : la règle du coach s'applique ce jour-là (comme une séance manquée), rien n'est compté au
  // départ ; entre un départ et une arrivée plus loin, la séance reste gardée pour son jour d'arrivée.
  /** @typedef {{f:number, t:number, sid:string, kept:boolean, vsid:string|null}} Pair */
  /** Départs (clé : jour de départ) et arrivées (clé : jour d'arrivée) des déplacements valides. @type {Map<number, Pair>} */
  const pairOut = new Map();
  /** @type {Map<number, Pair>} */
  const pairIn = new Map();
  /** Séances gardées entre un départ et une arrivée manquée plus loin. @type {{from:number, to:number, sid:string}[]} */
  const holds = [];
  if (anyMove && (fixed || rhythms.length) && n) {
    for (const k in days) {
      if (!isKey(k)) continue;
      const f = dn(k);
      if (f < firstDn || f > endDn) continue;
      const o = days[k] && days[k].moveOut;
      if (!o || typeof o !== "object" || !isKey(o.to) || o.to === k) continue;
      const t = dn(o.to);
      if (t < firstDn || t > endDn) continue;
      // L'arrivée doit pointer vers ce départ (et ce départ ne pas avoir de séance comptée : voir `moveAt`).
      const m = moveAt(days, o.to, today);
      if (!m || m.kind !== "in" || m.from !== k || !m.sessionId || !ids.includes(m.sessionId)) continue;
      const tDay = days[o.to];
      /** Séances du jour d'arrivée qui comptent pour le programme, dans l'ordre (aujourd'hui : en cours comprise). */
      const tLogs = t <= todayDn ? counted(tDay).filter(l => ofProgram(t, l)) : [];
      if (t === todayDn) { const op = logsOf(tDay).find(l => l.status === "en_cours"); if (op && !tLogs.includes(op) && ofProgram(t, op)) tLogs.push(op); }
      let kept, vsid;
      if (tLogs.length) { kept = true; vsid = ids.includes(tLogs[0].sessionId) ? tLogs[0].sessionId : null; }
      else if (t < todayDn || (t === todayDn && !!excusedBy(tDay))) { kept = false; vsid = null; }
      else { kept = true; vsid = m.sessionId; }
      /** @type {Pair} */
      const p = { f, t, sid: m.sessionId, kept, vsid };
      pairOut.set(f, p); pairIn.set(t, p);
      if (!kept && f < t) holds.push({ from: f, to: t, sid: m.sessionId });
    }
  }
  /** Le jour d est le départ d'un déplacement tenu : sa séance prend sa place dans l'ordre. @param {number} d */
  const stepOut = d => { const p = pairOut.get(d); if (p && p.kept && p.vsid) round = step(round, p.vsid, ids); };
  // Tour en cours avant la fenêtre : rejoué depuis les séances faites (au plus un an).
  // started : au moins une séance du programme comptée. Avant, une séance prévue et pas faite n'applique aucune règle :
  // l'élève n'a pas encore commencé, rien n'est « en retard », la première séance reste la première (ED-18).
  let started = progDn < startDn - 366;
  if (n) {
    for (let d = firstDn; d < startDn; d++) {
      stepOut(d);
      const day = days[kn(d)];
      // Jour d'arrivée tenu : sa première séance a déjà sa place (au départ).
      let held = !!(pairIn.get(d) || { kept: false }).kept;
      if (day) for (const l of counted(day)) if (ofProgram(d, l)) { started = true; if (held) { held = false; continue; } if (ids.includes(l.sessionId)) round = step(round, l.sessionId, ids); }
    }
  }
  /** Séance suivante de l'ordre au jour d, hors séance gardée pour une arrivée plus loin. @param {number} d */
  const nextOf = d => {
    if (!holds.length) return pending(round, ids);
    const skip = new Set();
    for (const h of holds) if (h.from < d && d < h.to) skip.add(h.sid);
    return pendingExcept(round, ids, skip);
  };
  /**
   * Séance prévue le jour d : celle déplacée ici (toujours, pour un déplacement valide) ; arrivée sans départ connu (rythme
   * changé depuis) : celle déplacée ici si elle reste à faire dans le tour ; sinon la suivante de l'ordre.
   * @param {number} d
   */
  const pick = d => {
    const p = pairIn.get(d);
    if (p) return p.sid;
    const m = moved(d);
    if (m && m.kind === "in" && m.sessionId && ids.includes(m.sessionId) && !doneIn(round, m.sessionId, ids)) return m.sessionId;
    return nextOf(d);
  };
  let lag = 0, miss = 0, express = false, lagToday = 0, prevSession = false, weekDn = -1, doneWeek = 0;
  /** @type {{sid:string, until:number}|null} */
  let catchup = null;
  /** La règle du coach pour une séance prévue ce jour-là et pas faite, sauf si un reçu en a décidé autrement. @param {number} d @param {string} key */
  const ruleOn = (d, key) => {
    let rule = rules.missed;
    if (overrides.size) for (const told of /** @type {const} */ (["decaler", "sauter", "rattraper_weekend"])) if (overrides.has(`${key}|regle:${told}`)) rule = told;
    if (overrides.has(`${key}|seance_decalee`)) rule = "sauter";
    else if (overrides.has(`${key}|seance_sautee`)) rule = "decaler";
    else if (overrides.has(`${key}|rattrapage_propose`)) rule = "sauter";
    return rule === "rattraper_weekend" && (!hasWeekendRest(d) || catchup) ? "sauter" : rule;
  };
  /** Le week-end où rattraper la séance du jour d : le sien, sinon le suivant. @param {number} d */
  const weekendOf = d => (wdn(d) >= 6 ? mondayDn(d) + 13 : mondayDn(d) + 6);
  /** Séances en plus du planning, jour par jour (rythme fixe) : celles qui rattrapent un jour manqué (C15). @type {number[]} */
  const extra = [];
  /** Jours prévus laissés au repos après une séance faite la veille (`easedOn`), jusqu'à aujourd'hui. @type {number[]} */
  const eased = [];
  const changes = new Set(rhythms.map(r => r.to + 1)); // premier jour d'un nouveau planning
  for (let d = startDn; d <= endDn; d++) {
    const key = kn(d), day = days[key], wd = wdn(d);
    const fixed = fixedAt(d); // le planning de ce jour-là
    if (changes.has(d)) { lag = 0; miss = 0; express = false; catchup = null; } // nouveau planning : ni retard, ni rattrapage d'avant
    const past = d < todayDn, isToday = d === todayDn;
    if (mondayDn(d) !== weekDn) { weekDn = mondayDn(d); doneWeek = 0; }
    if (catchup && d > catchup.until) catchup = null;
    if (isToday) {
      lagToday = fixed ? lag : Math.max(0, perWeek - doneWeek - (8 - wd));
    }
    if (!active || !n) { out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false; continue; }
    // Départ d'un déplacement tenu : la séance partie prend ici sa place dans l'ordre (le jour lui-même est au repos).
    stepOut(d);
    const done = past || isToday ? counted(day) : [];
    // Aujourd'hui, une séance en cours passe devant (deuxième séance de la journée) ; sinon la première faite. Une séance
    // en cours compte déjà dans la projection (on suppose qu'elle sera finie).
    const open = isToday ? logsOf(day).find(l => l.status === "en_cours") : undefined;
    const steps = open && !done.includes(open) ? [...done, open] : done;
    const log = open || activeLog(day);
    const train = fixed && isTrain(d);
    if (log && steps.length) {
      const sid0 = ids.includes(log.sessionId) ? log.sessionId : null;
      const inProgress = !!open;
      /** @type {AgendaDay} */
      const e = { date: key, kind: "seance", status: inProgress ? "aujourdhui" : "faite", sessionId: log.sessionId, name: log.name || (sid0 ? nameOf(sid0) : "Séance"), logId: log.id, by: log.by === "coach" ? "coach" : "eleve" };
      if (inProgress) e.inProgress = true;
      if (log.status === "abandonnee") e.abandoned = true;
      // Séance restée ouverte un jour passé (l'élève a quitté sans terminer) : elle compte (séries notées), mais elle
      // n'est pas « faite » (EQ-17).
      else if (log.status === "en_cours" && !inProgress) e.unfinished = true;
      if (done.length > 1) e.count = done.length;
      out.push(e);
      discovery = false;
      // Chaque séance comptée avance la rotation ; la première d'un jour d'entraînement est la séance prévue, les autres
      // (jour de repos, deuxième séance) mettent en avance. Séance d'avant l'assignation (ancien programme) : elle reste
      // faite, sans compter pour le nouveau.
      let first = true;
      // Jour d'arrivée d'un déplacement : la première séance a déjà sa place dans l'ordre (au jour de départ).
      let held = !!(pairIn.get(d) || { kept: false }).kept;
      if (fixed) for (let i = train || held ? 1 : 0; i < done.length; i++) if (ofProgram(d, done[i])) extra.push(d);
      for (const l of steps) {
        if (!ofProgram(d, l)) continue;
        started = true;
        const sid = ids.includes(l.sessionId) ? l.sessionId : null;
        if (fixed) {
          if (catchup && !train && sid === catchup.sid) catchup = null;
          else if (!train || !first) lag -= 1;
        }
        if (sid && !held) round = step(round, sid, ids);
        held = false;
        miss = 0; express = false; first = false;
      }
      doneWeek += steps.length; prevSession = true;
      continue;
    }
    // Pause du suivi : rien n'est prévu ni manqué, aucune règle ; on repart de zéro (ni retard, ni rattrapage).
    if (offSpans.length && offIn(offSpans, key)) {
      out.push({ date: key, kind: "repos", status: "repos", paused: true });
      lag = 0; miss = 0; express = false; catchup = null; prevSession = false;
      if (isToday) lagToday = 0;
      continue;
    }
    if (d < progDn) { out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false; continue; }
    // Un autre programme ces jours-là, avant de revenir à celui-ci (detour.js) : rien de prévu ni de manqué, on repart de
    // zéro. Personne ne l'avait commencé : la séance en présentiel a pu avoir lieu, elle attend la réponse du coach.
    const other = detours.length ? detourOn(detours, key) : undefined;
    if (other && !(other.idle && inPersonAt(d))) {
      out.push({ date: key, kind: "repos", status: "repos" });
      lag = 0; miss = 0; express = false; catchup = null; prevSession = false;
      continue;
    }
    if (fixed) {
      if (train && easedOn(client, scAt, days, d, progDn, today)) {
        out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false;
        lag = Math.min(0, lag + 1); // la séance de la veille en tient lieu : ni avance, ni retard
        if (!(d > todayDn)) eased.push(d);
        continue;
      }
      const catchDay = !!catchup && !train && wd >= 6 && d <= catchup.until;
      const mv = moved(d);
      if (past) {
        if (!train) { out.push(mv && mv.kind === "out" ? { date: key, kind: "repos", status: "repos", movedTo: mv.to } : { date: key, kind: "repos", status: "repos" }); prevSession = false; continue; }
        const pid = pick(d), pname = nameOf(pid);
        const off = excusedBy(day), sick = !!off, stop = off && off !== "malade" ? { stop: off } : {};
        /** @type {AgendaDay} */
        const e = { date: key, kind: "seance", status: "manquee", sessionId: pid, name: pname, ...(sick ? { sick, ...stop } : {}) };
        if (mv && mv.kind === "in") e.movedFrom = mv.from;
        // Présentiel (K8) : l'élève n'est pas venu (ou rien n'est noté). Jamais décalée, aucun événement, la rotation
        // ne bouge pas : la même séance attend le prochain rendez-vous. Le coach décide (carte « absence »).
        if (day && day.cancelled) { out.push({ date: key, kind: "repos", status: "repos", cancelled: true, sessionId: pid, name: pname }); prevSession = false; continue; }
        if (inPersonAt(d)) { e.absent = true; out.push(e); prevSession = false; continue; }
        // Pas encore commencé (ED-18) : aucune règle, aucun événement, rien de compté comme raté.
        if (!started) { e.before = true; out.push(e); prevSession = false; continue; }
        const rule = ruleOn(d, key), toDate = nextTrain(d);
        if (rule === "decaler") {
          // Malade, ou arrêté net : ce n'est pas un retard. La séance promise reste la prochaine, jamais « retirée » (E5-09).
          if (!sick) lag += 1;
          // Niveau Essentiel, deuxième retard d'affilée : la séance est retirée (jamais « décalée » et « retirée » le même jour).
          if (lag > 1 && essentielOn(key) && !overrides.has(`${key}|seance_retiree`)) {
            round = step(round, pid, ids);
            lag = 1;
            const nid = nextOf(d);
            events.push({ kind: "seance_retiree", date: key, sessionId: pid, name: pname, nextId: nid, nextName: nameOf(nid), toDate });
          } else events.push({ kind: "seance_decalee", date: key, sessionId: pid, name: pname, toDate, sick, ...stop });
        } else if (rule === "sauter") {
          round = step(round, pid, ids);
          const nid = nextOf(d);
          events.push({ kind: "seance_sautee", date: key, sessionId: pid, name: pname, nextId: nid, nextName: nameOf(nid), toDate, sick, ...stop });
        } else {
          round = step(round, pid, ids);
          const until = weekendOf(d);
          catchup = { sid: pid, until };
          events.push({ kind: "rattrapage_propose", date: key, sessionId: pid, name: pname, toDate: firstWeekendRest(d + 1, until), sick, ...stop });
        }
        if (!sick) {
          miss += 1;
          if (miss >= 2 && !express && essentielOn(key) && !overrides.has(`${key}|seance_express`)) {
            express = true;
            const xid = nextOf(d);
            events.push({ kind: "seance_express", date: key, toDate: nextTrain(d), sessionId: xid, name: nameOf(xid) });
          }
        }
        out.push(e); prevSession = false; continue;
      }
      // Aujourd'hui (rien de commencé) ou jours à venir : projection, chaque séance prévue est supposée faite.
      if (train || catchDay) {
        if (isToday && excusedBy(day)) {
          // Ce que la règle du coach fera de cette séance dès demain, elle le fait ce soir : la prochaine annoncée est la bonne (E5-09).
          const rule = train && started && !inPersonAt(d) && !(day && day.cancelled) ? ruleOn(d, key) : "decaler";
          if (rule !== "decaler") {
            const pid = pick(d);
            round = step(round, pid, ids);
            if (rule === "rattraper_weekend") catchup = { sid: pid, until: weekendOf(d) };
          }
          out.push(restToday(key, day)); prevSession = false; continue;
        }
        if (catchDay && catchup) {
          out.push({ date: key, kind: "seance", status: isToday ? "aujourdhui" : "prevue", sessionId: catchup.sid, name: nameOf(catchup.sid), optional: true, catchup: true });
          catchup = null; // proposé une seule fois dans la projection
          prevSession = true; continue;
        }
        const pid = pick(d);
        /** @type {AgendaDay} */
        const e = { date: key, kind: "seance", status: isToday ? "aujourdhui" : "prevue", sessionId: pid, name: nameOf(pid) };
        if (mv && mv.kind === "in") e.movedFrom = mv.from;
        if (express) e.express = true;
        else if (discovery && !inPersonAt(d)) { e.express = true; e.discovery = true; }
        discovery = false;
        out.push(e);
        // Séance déplacée ici : sa place dans l'ordre est au jour de départ (`stepOut`).
        if (!pairIn.has(d)) round = step(round, pid, ids);
        express = false; prevSession = true; doneWeek++;
        continue;
      }
      out.push(mv && mv.kind === "out" ? { date: key, kind: "repos", status: "repos", movedTo: mv.to } : { date: key, kind: "repos", status: "repos" }); prevSession = false; continue;
    }
    // Rythme souple : « n séances par semaine, quand tu peux ». Rien n'est « raté » au jour le jour.
    if (past) { out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false; continue; }
    if (isToday && excusedBy(day)) { out.push(restToday(key, day)); prevSession = false; continue; }
    const left = mondayDn(d) + 7 - d, r = perWeek - doneWeek;
    if (r > 0 && (r >= left || !prevSession)) {
      const pid = pending(round, ids);
      /** @type {AgendaDay} */
      const e = { date: key, kind: "seance", status: isToday ? "aujourdhui" : "prevue", sessionId: pid, name: nameOf(pid) };
      if (discovery && !inPersonOn(client, key)) { e.express = true; e.discovery = true; }
      discovery = false;
      out.push(e);
      round = step(round, pid, ids); doneWeek++; prevSession = true;
    } else {
      out.push({ date: key, kind: "repos", status: "repos" }); prevSession = false;
    }
  }
  // Séance faite un autre jour de la même semaine que prévu : le jour manqué devient un jour de repos, comme après un
  // déplacement, et la règle des séances manquées n'a rien à dire (C15). Un rendez-vous en présentiel reste au coach.
  if (extra.length) {
    const lost = out.filter(e => e.status === "manquee" && !e.sick && !e.absent && !e.before).map(e => dn(e.date));
    for (const [d, on] of pairMadeUp([...lost, ...eased].sort((a, b) => a - b), extra, new Set(eased))) {
      out[d - startDn] = { date: kn(d), kind: "repos", status: "repos", movedTo: kn(on), madeUp: true };
      const to = out[on - startDn];
      if (to && !to.movedFrom) to.movedFrom = kn(d);
      for (let i = events.length - 1; i >= 0; i--) if (events[i].date === kn(d)) events.splice(i, 1);
    }
  }
  // « Décalée à <jour> » : le jour où l'agenda montre vraiment cette séance ensuite, pas seulement le jour d'entraînement
  // suivant (une séance déplacée plus loin, un tour déjà repris peuvent la mettre ailleurs).
  for (const ev of events) {
    if (ev.kind !== "seance_decalee") continue;
    const there = out.find(x => x.date > ev.date && x.kind === "seance" && x.sessionId === ev.sessionId);
    ev.toDate = there ? there.date : null;
  }
  return { out, events, lag: lagToday, sc, startDn, sessions };
}

/**
 * Agenda d'un élève à l'instant now (dans son fuseau, journée à 4 h).
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} rules
 * @param {number} now @param {AgendaOpts} [opts]
 * @returns {Agenda}
 */
export function agenda(client, program, days, rules, now, opts = {}) {
  const R = normRules(rules);
  const today = todayOf(client, now);
  const overrides = opts.overrides || overridesFrom(opts.decisions, client.id, R.missed);
  // Mémo : mêmes objets (élève, programme, journal) et mêmes réglages → même agenda (le monde est immuable).
  const key = `${client.id}|${today}|${R.missed}|${[...overrides].sort().join(",")}`;
  const memo = days && typeof days === "object" ? memoOf(days) : null;
  const hit = memo && memo.get(key);
  if (hit && hit.client === client && hit.program === (program || null)) return voiced(copyAgenda(hit.result), opts);
  const result = compute(client, program, days, R, today, overrides);
  if (memo) { if (memo.size > 16) memo.clear(); memo.set(key, { client, program: program || null, result }); }
  return voiced(copyAgenda(result), opts);
}

/** « Pas encore bien » après un signe grave (« Comment ça va depuis ? ») : ce jour de repos n'est pas une maladie. @param {Day|undefined} day */
const notWell = day => !!(day && day.readiness && day.readiness.afterAlert === "non");
const NO_PROGRAM = "Pas encore de programme.";
/** Séance express après une pause (niveau Essentiel) : jamais de culpabilité, juste la reprise (EQ-18). */
export const EXPRESS_WHY = "Tu as fait une pause : on reprend en douceur avec une séance courte de 20 min.";
/** Toute première séance d'un élève Essentiel : la version découverte (CB-13). */
export const DISCOVERY_WHY = "Ta première séance : une version courte de 20 min, pour apprendre les mouvements sans te presser. La séance entière viendra la fois suivante.";
/**
 * Textes qui dépendent de qui suit l'élève : le coach (prénom connu), personne (solo), ou inconnu (neutre).
 * @param {Agenda} a @param {AgendaOpts} opts
 */
function voiced(a, opts) {
  if (a.today.why === NO_PROGRAM) {
    if (opts.solo) a.today.why = "Pas encore de programme : choisis-en un dans Séances.";
    else if (opts.coachName) a.today.why = `Pas encore de programme : ${opts.coachName} le prépare.`;
  }
  // Suivi en pause : « Léa a mis ton suivi en pause. Reprise prévue le lundi 4 janvier… ».
  if (a.today.paused && a.today.resumeOn !== undefined && opts.coachName && !opts.solo) a.today.why = pauseWhy(a.today.resumeOn, a.date, opts.coachName);
  return a;
}

/** @type {WeakMap<object, Map<string, {client:Client, program:Program|null, result:Agenda}>>} */
const MEMO = new WeakMap();
/** @param {object} days */
function memoOf(days) {
  let m = MEMO.get(days);
  if (!m) { m = new Map(); MEMO.set(days, m); }
  return m;
}
/** Copie de surface : l'appelant peut trier ou compléter les listes sans toucher au mémo. @param {Agenda} a @returns {Agenda} */
const copyAgenda = a => ({ ...a, today: { ...a.today }, week: a.week.slice(), days: a.days.slice(), events: a.events.slice(), schedule: { ...a.schedule }, next: a.next ? { ...a.next } : null });

/**
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {CoachRules} R
 * @param {string} today @param {Set<string>} overrides @returns {Agenda}
 */
function compute(client, program, days, R, today, overrides) {
  const w = walk(client, program || null, days || {}, R, today, overrides);
  const todayDn = dn(today);
  // Une entrée par jour, de startDn à la fin de l'horizon : le jour d se lit à l'indice d − startDn.
  /** @param {number} d */
  const at = d => { const e = d >= w.startDn ? w.out[d - w.startDn] : undefined; return e && e.date === kn(d) ? e : undefined; };
  const monday = mondayDn(todayDn);
  /** @type {AgendaDay[]} */
  const week = [];
  for (let d = monday; d < monday + 7; d++) week.push(at(d) || { date: kn(d), kind: "repos", status: "repos" });
  const nextE = w.out.find(e => e.date > today && e.kind === "seance" && !e.optional && e.sessionId);
  const next = nextE && nextE.sessionId ? { date: nextE.date, sessionId: nextE.sessionId, name: nextE.name || "Séance" } : null;
  const td = at(todayDn) || { date: today, kind: "repos", status: "repos" };
  const active = !client.status || client.status === "actif";
  const nSessions = w.sessions.length;
  const alertNow = activeAlertsOf(days && days[today]).pop();
  const painNow = painOf(days && days[today] && days[today].readiness);
  const painStop = !!painNow && isSeverePain(painNow.score, painNow.note);
  /** @type {AgendaToday} */
  let t;
  if (!active) {
    // Pause : qui, jusqu'à quand, et rien ne compte comme manqué (le prénom du coach arrive dans `voiced`).
    const until = isKey(client.pausedUntil) ? /** @type {string} */ (client.pausedUntil) : null;
    t = client.status === "termine" ? { kind: "repos", paused: true, why: "Suivi terminé. Ton historique reste à toi." }
      : { kind: "repos", paused: true, resumeOn: until, why: pauseWhy(until, today) };
  } else if (awaitingInvite(client, days)) {
    t = { kind: "repos", waiting: true, why: "Rien n'est prévu avant son arrivée." };
  } else if (!nSessions) {
    t = { kind: "repos", why: NO_PROGRAM };
  } else if (td.inProgress) {
    t = { kind: "seance", inProgress: true, sessionId: td.sessionId, name: td.name, logId: td.logId, why: `Séance en cours : ${td.name}.` };
  } else if (alertNow) {
    t = { kind: "repos", alert: true, why: alertTodayWhy(alertNow.kind) };
  } else if (painStop && painNow) {
    t = { kind: "repos", painStop: true, why: severePainWhy(painNow.zone, painNow.score) };
  } else if (td.status === "faite") {
    t = td.abandoned
      ? { kind: "faite", abandoned: true, sessionId: td.sessionId, name: td.name, logId: td.logId, why: "Séance arrêtée en route aujourd'hui : ce que tu as fait compte. Repose-toi, on reprend à la prochaine." }
      : { kind: "faite", sessionId: td.sessionId, name: td.name, logId: td.logId, why: `Séance faite aujourd'hui : ${td.name}. Bravo !` };
  } else if (td.sick || (td.kind === "repos" && days[today] && days[today].sick)) {
    const nx = next ? ` Prochaine séance ${dayWord(next.date, today)} : ${next.name}.` : "";
    t = { kind: "repos", sick: true, why: `${notWell(days[today]) ? "Tu ne vas pas encore bien" : "Tu es malade"} : repos aujourd'hui, on reprend quand ça va mieux.${nx}` };
  } else if (td.kind === "seance") {
    const name = td.name || "Séance";
    let why = `Séance du jour : ${name}.`;
    if (td.optional) {
      const ev = [...w.events].reverse().find(e => e.kind === "rattrapage_propose" && e.sessionId === td.sessionId);
      // Sans jugement (EQ-18) : « Pas faite mercredi », jamais « Tu as raté ».
      why = ev ? `${missedWords(ev, dayWord(ev.date, today))} : tu peux rattraper ${laSeance(name)} aujourd'hui, si tu veux.` : `Rattrapage possible aujourd'hui : ${name}, si tu veux.`;
    } else if (td.express) {
      why = td.discovery ? DISCOVERY_WHY : EXPRESS_WHY;
    } else {
      const ev = [...w.events].reverse().find(e => e.kind === "seance_decalee" && e.sessionId === td.sessionId && e.date >= kn(todayDn - 7));
      if (ev) why = `${missedWords(ev, dayWord(ev.date, today))} : ${laSeance(name)} passe à aujourd'hui.`;
    }
    // Séance déplacée ici (rythme fixe) : d'où elle vient.
    if (td.movedFrom && why === `Séance du jour : ${name}.`) why = endDot(`Séance du jour : ${name}, déplacée ${deJour(td.movedFrom, today)}`);
    t = { kind: "seance", sessionId: td.sessionId, name, why };
    if (td.express) t.express = true;
    if (td.discovery) t.discovery = true;
    if (td.optional) t.optional = true;
  } else if (next && client.format !== "presentiel" && !anyCounted(days) && !td.movedTo) {
    // Nouvel élève, pas encore de séance faite : la première est possible dès aujourd'hui, sans attendre le jour prévu.
    t = { kind: "seance", sessionId: next.sessionId, name: next.name, optional: true, first: true, why: `Prévue ${dayWord(next.date, today)}, mais tu peux la faire dès aujourd'hui.` };
    // Version découverte (CB-13) : la même, faite aujourd'hui.
    if (nextE && nextE.discovery) { t.express = true; t.discovery = true; t.why = `${t.why} ${DISCOVERY_WHY}`; }
  } else {
    // Les vues titrent déjà « Repos aujourd'hui » : l'explication ne le répète pas.
    let why = next ? `Prochaine séance ${dayWord(next.date, today)} : ${next.name}.` : "Rien de prévu pour l'instant : profite pour récupérer.";
    if (td.movedTo) {
      // Jour d'arrivée : la séance partie (sa marque d'origine ne reste que tant qu'elle n'est pas faite).
      const arrived = at(dn(td.movedTo));
      why = movedWhy(td.movedTo, today, next, arrived && arrived.kind === "seance" ? arrived.name : undefined);
    }
    if (w.sc.mode === "souple") {
      const done = week.filter(e => e.date < today && e.status === "faite").length;
      const per = w.sc.perWeek || 3;
      if (done >= per) why = `${per > 1 ? `Tes ${per} séances de la semaine sont faites` : "Ta séance de la semaine est faite"} : profite pour récupérer.`;
      else if (next && next.date === kn(todayDn + 1)) why = `Récupère bien : prochaine séance demain, ${next.name}.`;
    }
    t = { kind: "repos", why };
  }
  if (t.sessionId) {
    const s = sessionOf(program, t.sessionId);
    if (s) t.session = s;
  }
  // Retard seulement : une séance faite en avance (jour de repos, première séance dès l'arrivée) ne donne pas un retard négatif.
  return { date: today, today: t, week, next, lag: Math.max(0, w.lag), days: w.out, events: w.events, schedule: w.sc };
}

/** Nom de jour d'une clé (« mardi »). @param {string} key */
export const weekdayName = key => dayName(wdn(dn(key)));

/** « à samedi », « à demain », « au 3 janv. » (jour `key` vu depuis `ref`). @param {string} key @param {string} ref */
export const aJour = (key, ref) => { const w = dayWord(key, ref); return w.startsWith("le ") ? `au ${w.slice(3)}` : `à ${w}`; };
/** « de samedi », « d'hier », « du 3 janv. » (jour `key` vu depuis `ref`). @param {string} key @param {string} ref */
export const deJour = (key, ref) => { const w = dayWord(key, ref); return w.startsWith("le ") ? `du ${w.slice(3)}` : /^[aeiouyh]/i.test(w) ? `d'${w}` : `de ${w}`; };
/**
 * Repos d'un jour dont la séance est partie ailleurs (voir `moveAt`).
 * « Séance déplacée à demain : Séance B. » quand c'est la prochaine ; sinon la séance partie est nommée :
 * « Séance A déplacée à jeudi. Prochaine séance mercredi : Séance B. » Partie à un jour passé, elle y a été faite (sinon le
 * déplacement tombe, `lapsedAdvance`) : « Séance B faite en avance hier. »
 * @param {string} to @param {string} today @param {{date:string, name:string}|null} next @param {string} [movedName]
 */
function movedWhy(to, today, next, movedName) {
  const verb = to < today ? `faite en avance ${dayWord(to, today)}` : `déplacée ${aJour(to, today)}`;
  if (next && next.date === to) return `Séance ${verb} : ${next.name}.`;
  return `${endDot(`${movedName ? SeanceNom(movedName) : "Séance"} ${verb}`)}${next ? ` Prochaine séance ${dayWord(next.date, today)} : ${next.name}.` : ""}`;
}
