// @ts-check
/**
 * Forfait d'un élève, dit pareil partout (carte de la file « À traiter », écran Activité, fiche) : son compte de
 * séances, sa fin et son renouvellement. Pur : l'heure arrive en argument.
 * Une séance se décompte du forfait quand le coach la note « Séance faite avec moi », quand l'élève la termine dans son
 * app (à distance : chaque séance ; en présentiel et en hybride : celles des jours avec le coach, voir charges.js), ou
 * quand le coach décompte une absence (carte de la file, « Décompter du forfait »). Une date ne compte qu'une fois (C01).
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
 * Séances décomptées et jours d'absence d'une facturation, chaque date une seule fois : un monde abîmé porte deux fois la
 * même absence (décomptée, remise dans la file, décomptée encore) et l'a comptée deux fois (C01) ; elle se lit comme une
 * seule. @param {any} b facturation @returns {{ used: number, absences: string[] }}
 */
export function forfaitCounted(b) {
  const list = arr(b && b.absences).filter(isKey), once = [...new Set(list)];
  const used = isNum(b && b.sessionsUsed) ? Math.max(0, Math.round(b.sessionsUsed)) : 0;
  return { used: Math.max(0, used - (list.length - once.length)), absences: once };
}

/**
 * Compte d'un forfait. Les absences décomptées sont les jours notés à chaque « Décompter du forfait »
 * (`billing.absences`, remis à zéro au renouvellement) ; jamais plus que les séances décomptées. Pas un forfait : null.
 * @param {any} b facturation @returns {ForfaitUsage|null}
 */
export function forfaitUsage(b) {
  if (!b || b.formula !== "forfait" || !(isNum(b.sessionsTotal) && b.sessionsTotal > 0)) return null;
  const total = Math.round(b.sessionsTotal);
  const n = forfaitCounted(b), used = n.used;
  const absences = Math.min(used, n.absences.length);
  return { total, used, left: Math.max(0, total - used), over: Math.max(0, used - total), absences };
}

/** Séances du forfait acheté, sans celles ajoutées en plus (`carried` : reportées, ou réglées à part). @param {any} b @returns {number} */
export function forfaitBought(b) {
  const total = isNum(b && b.sessionsTotal) ? Math.max(0, Math.round(b.sessionsTotal)) : 0;
  const more = Number.isInteger(b && b.carried) && b.carried > 0 && b.carried < total ? b.carried : 0;
  return total - more;
}
/** Prix d'une séance du forfait acheté, au centime (450 € les 10 : 45 €) ; 0 sans tarif. @param {any} b @returns {number} */
export function forfaitUnit(b) {
  const n = forfaitBought(b);
  return b && isNum(b.price) && b.price > 0 && n > 0 ? Math.round((b.price * 100) / n) / 100 : 0;
}

/**
 * Ce que deviennent les séances faites au-delà de l'ancien forfait, au renouvellement (C02) : `deduire` (par défaut : elles
 * comptent dans le nouveau, sans rien demander de plus), `facturer` (un paiement en attente, au prix de la séance de
 * l'ancien forfait), `offrir` (le coach en fait cadeau). Elles ne disparaissent jamais sans que le coach l'ait choisi.
 * @typedef {'deduire'|'facturer'|'offrir'} OverChoice
 */
/**
 * Renouvellement d'un forfait, calculé à un seul endroit : la feuille écrit ce plan avant de valider, `renewForfait` le
 * suit. `over` : séances au-delà de l'ancien ; `choice` : ce qu'elles deviennent ; `used` / `total` : séances décomptées
 * dès le départ, sur celles du nouveau (reports compris) ; `left` / `beyond` : ce qui reste, ou dépasse déjà ; `billed`,
 * `unit` et `extra` : séances facturées à part, prix d'une séance de l'ancien forfait, et ce qui est demandé (€).
 * `o.used` : séances décomptées au départ, fixées à la main : celles de l'ancien qu'il ne reprend pas sont facturées.
 * Sans tarif, rien ne peut être facturé : elles restent comptées dans le nouveau.
 * @param {any} b facturation actuelle @param {{ total: number, carry?: number, over?: OverChoice, used?: number }} o
 * @returns {{ over: number, choice: OverChoice, used: number, total: number, left: number, beyond: number, billed: number, unit: number, extra: number }}
 */
export function renewPlan(b, o) {
  const u = forfaitUsage(b);
  const over = Math.min(500, u ? u.over : 0), unit = forfaitUnit(b), fixed = o.used !== undefined;
  const choice = o.over === "offrir" ? "offrir" : unit > 0 && (o.over === "facturer" || (fixed && o.over !== "deduire")) ? "facturer" : "deduire";
  const start = fixed ? /** @type {number} */ (o.used) : 0;
  const used = choice === "deduire" ? Math.max(start, over) : start;
  const billed = choice === "facturer" ? Math.max(0, over - start) : 0;
  const total = o.total + Math.max(0, o.carry || 0);
  return { over, choice, used, total, left: Math.max(0, total - used), beyond: Math.max(0, used - total), billed, unit, extra: Math.round(unit * billed * 100) / 100 };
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
 * le 28 déc. »). À distance, l'élève choisit ses jours : l'estimation suit le rythme du programme. Rien à décompter :
 * null.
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
