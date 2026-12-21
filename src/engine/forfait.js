// @ts-check
/**
 * Forfait d'un élève, dit pareil partout (carte de la file « À traiter », écran Activité, fiche) : son compte de
 * séances et sa fin. Pur : l'heure arrive en argument.
 * Une séance se décompte du forfait quand le coach la note « Séance faite avec moi » ou décompte une
 * absence (carte d'absence de la file, « Décompter du forfait ») : en présentiel, chaque séance ; en hybride, celles
 * des jours avec le coach.
 */
import { plural } from "../lib/format.js";
import { agenda, scheduleOf } from "./agenda.js";
import { daysOf, programFor, rulesOf, todayOf, isNum, isKey, shift, dn, wdn } from "./util.js";
import { arr } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/**
 * `total` séances du forfait (reports compris), `used` décomptées (séances faites avec le coach et absences
 * décomptées), `absences` parmi elles, `left` restantes, `over` décomptées au-delà du forfait (dues, jamais plafonnées).
 * @typedef {{ total: number, used: number, left: number, over: number, absences: number }} ForfaitUsage
 */

/**
 * Compte d'un forfait. Les absences décomptées sont les jours notés à chaque « Décompter du forfait »
 * (`billing.absences`, remis à zéro au renouvellement) ; jamais plus que les séances décomptées. Pas un forfait : null.
 * @param {any} b facturation @returns {ForfaitUsage|null}
 */
export function forfaitUsage(b) {
  if (!b || b.formula !== "forfait" || !(isNum(b.sessionsTotal) && b.sessionsTotal > 0)) return null;
  const total = Math.round(b.sessionsTotal);
  const used = isNum(b.sessionsUsed) ? Math.max(0, Math.round(b.sessionsUsed)) : 0;
  const absences = Math.min(used, arr(b.absences).filter(isKey).length);
  return { total, used, left: Math.max(0, total - used), over: Math.max(0, used - total), absences };
}

/**
 * Le compte en mots, le même partout : « 8 séances décomptées sur 10 », « 9 séances décomptées sur 10 (dont 1
 * absence) ».
 * @param {{ used: number, total: number, absences?: number }} u
 */
export const forfaitUsedText = u =>
  `${plural(u.used, "séance décomptée", "séances décomptées")} sur ${u.total}${u.absences ? ` (dont ${plural(u.absences, "absence")})` : ""}`;

/**
 * Fin d'un forfait à qui il reste `left` séances à décompter. Quand l'agenda (deux semaines devant) place la dernière
 * de ces séances, c'est son jour : `{ date, planned: true }` (« dernière séance prévue sam. 26 déc. »). Sinon, une
 * estimation au rythme de ces séances, après la dernière que l'agenda connaît : `{ date, planned: false }` (« fin vers
 * le 28 déc. »). À distance, rien ne se décompte tout seul : l'estimation suit le rythme du programme. Rien à
 * décompter : null.
 * @param {World} world @param {Client} c @param {number} now @param {number} left
 * @returns {{ date: string, planned: boolean }|null}
 */
export function forfaitEndFor(world, c, now, left) {
  if (!c || !(left > 0)) return null;
  const today = todayOf(c, now);
  const program = programFor(world, c.id);
  const sc = scheduleOf(program);
  const coachSet = new Set(c.format === "hybride" && Array.isArray(c.coachDays) ? c.coachDays : []);
  const hybrid = c.format === "hybride" && coachSet.size > 0;
  /** Séance décomptée ce jour-là : une séance déplacée garde le présentiel de son jour d'origine. @param {{date: string, movedFrom?: string}} d */
  const counts = d => !hybrid || coachSet.has(wdn(dn(d.movedFrom || d.date)));
  /** @type {string[]} */
  let planned = [];
  if (program && (c.format === "presentiel" || hybrid)) {
    const ag = agenda(c, program, daysOf(world, c.id), rulesOf(world, c.id), now, { decisions: world.decisions });
    planned = ag.days
      .filter(d => d.date >= today && d.kind === "seance" && (d.status === "prevue" || d.status === "aujourdhui") && !d.optional && counts(d))
      .map(d => d.date);
  }
  if (planned.length >= left) return { date: planned[left - 1], planned: true };
  // Au rythme de ces séances (hybride : les jours avec le coach), après la dernière que l'agenda place.
  const all = sc.mode === "fixe" ? sc.days.length : sc.perWeek || 2;
  const mine = !hybrid ? all : sc.mode === "fixe" ? sc.days.filter(d => coachSet.has(d)).length : Math.min(all, coachSet.size);
  const perWeek = Math.max(1, mine);
  const from = planned.length ? planned[planned.length - 1] : today;
  return { date: shift(from, Math.ceil(((left - planned.length) / perWeek) * 7)), planned: false };
}
