// @ts-check
/* Écran Activité : tous les chiffres d'argent, calculés depuis le monde. Fonctions pures (l'heure arrive en argument),
   montants additionnés en centimes, rien n'est inventé. L'encaissé compte au jour où l'argent est arrivé (`paidOn`,
   posé par « Marquer payé » ; repli : l'échéance, pour les paiements notés avant ce champ) : mois, barres, chiffre
   d'affaires de l'année et seuils. L'attendu et les retards se jugent sur l'échéance (`date`).
   Règles alignées sur la file « À traiter » : un paiement est en retard s'il est marqué « en retard » ou en attente
   depuis plus de 7 jours ; un forfait « finit bientôt » quand il est terminé, ou qu'il reste 3 séances ou moins et
   que sa fin estimée tombe sous 14 jours (`forfaitSoon` du moteur).
   Séances faites au-delà du forfait : comptées telles quelles (`over`), jamais plafonnées. */
import { dayKey, addDays, diffDays, isKey, fmtDM, fmtDayRel } from "../../lib/dates.js";
import { eur, plural } from "../../lib/format.js";
import { coachTzOf, todayOf, programFor, scheduleOf, forfaitSoon, FORFAIT_SOON_LEFT as SOON_LEFT, FORFAIT_SOON_DAYS as SOON_DAYS } from "../../engine/index.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Payment} Payment */
/** @typedef {'paye'|'en_attente'|'en_retard'} PayStatus */
/** @typedef {{ client: Client, payment: Payment, daysLate: number }} LateItem */
/** `over` : séances faites au-delà du forfait (dues). @typedef {{ used: number, total: number, left: number, over: number, endsAround: string|null, soon: boolean }} ForfaitInfo */
/** @typedef {{ client: Client, forfait: ForfaitInfo }} ForfaitItem */
/**
 * `owed` : prochain paiement à recevoir qui n'est pas en retard (son échéance) ; `lateSum` : centimes en retard.
 * @typedef {{ client: Client, formula: 'mensuel'|'forfait'|'seance'|null, price: number|null, nextDue: string|null,
 *   forfait: ForfaitInfo|null, monthSessions: number, late: LateItem[], status: PayStatus|null, statusPayment: Payment|null,
 *   forfaitSoon: boolean, owed: Payment|null, lateSum: number }} ClientRow
 */
/** @typedef {{ ym: string, paid: number, expected: number }} MonthBar */
/** @typedef {{ id: string, amount: number, label: string, short: string, ratio: number, near: boolean, passed: boolean }} ThresholdState */
/**
 * Rythme et projection (centimes) : `perMonth` moyenne des derniers mois pleins notés dans l'app (3 au plus) ;
 * `endOfYear` total estimé au 31 décembre : l'encaissé, ce qui est attendu ce mois-ci (sans les retards), puis le
 * rythme pour les mois d'après (`later` : il en reste) ; `target` prochain seuil non dépassé ; `reachOn` jour estimé
 * où il est atteint cette année (sinon null) ; `nextYear` total estimé sur l'année suivante, `reachNextOn` jour
 * estimé (ou null).
 * @typedef {{ perMonth: number, months: number, endOfYear: number, later: boolean, target: ThresholdState|null,
 *   reachOn: string|null, nextYear: number, reachNextOn: string|null }} Projection
 */

/** Seuils indicatifs 2026 (prestations de services). Montants en euros. */
export const THRESHOLDS = [
  { id: "tva", amount: 37500, label: "Franchise en base de TVA", short: "Franchise de TVA" },
  { id: "micro", amount: 83600, label: "Plafond micro-entreprise", short: "Plafond micro" },
];
/** Mois pleins pris pour le rythme (les plus récents). */
export const RHYTHM_MONTHS = 3;
/** Alerte (ambre) à partir de 80 % d'un seuil. */
export const ALERT_RATIO = 0.8;
/** En attente depuis plus de 7 jours : en retard (même règle que la file « À traiter »). */
export const LATE_GRACE_DAYS = 7;
/** « Bientôt fini » : la règle du moteur (file « À traiter »), pour que l'écran Activité dise la même chose. */
export const FORFAIT_SOON_DAYS = SOON_DAYS;
export const FORFAIT_SOON_LEFT = SOON_LEFT;

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MONTHS_SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/* ---------------- Mois ---------------- */
/** « 2026-12 » @param {string} key */
export const ymOf = key => key.slice(0, 7);
/** @param {string} ym @param {number} n */
export function addMonths(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((((t % 12) + 12) % 12) + 1).padStart(2, "0")}`;
}
/** @param {string} ym */
export const monthStart = ym => `${ym}-01`;
/** @param {string} ym */
export const monthEnd = ym => addDays(`${addMonths(ym, 1)}-01`, -1);
/** « décembre » @param {string} ym */
export const monthName = ym => MONTHS[Number(ym.slice(5, 7)) - 1] || "";
/** « Décembre 2026 » @param {string} ym */
export function monthLabel(ym) { const n = monthName(ym); return n ? `${n[0].toUpperCase()}${n.slice(1)} ${ym.slice(0, 4)}` : ""; }
/** « déc. » @param {string} ym */
export const monthShort = ym => MONTHS_SHORT[Number(ym.slice(5, 7)) - 1] || "";
/** « 20/12/2026 » (tableurs français). @param {string} key */
export const frDate = key => (isKey(key) ? `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}` : "");

/* ---------------- Paiements ---------------- */
/** Montant en centimes (0 si absent ou abîmé). @param {unknown} v */
export const cents = v => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 100) : 0);
/** Paiements lisibles d'un élève. @param {Client} c @returns {Payment[]} */
export function paymentsOf(c) {
  const list = c && c.billing && Array.isArray(c.billing.payments) ? c.billing.payments : [];
  return list.filter(p => p && typeof p === "object" && typeof p.id === "string" && isKey(p.date));
}
/** Jour de l'encaissement d'un paiement payé : `paidOn`, sinon son échéance (paiements notés avant ce champ). @param {Payment} p */
export const paidDayOf = p => (isKey(p.paidOn) ? /** @type {string} */ (p.paidOn) : p.date);
/** En retard ? (règle de la file « À traiter ») @param {Payment} p @param {string} today */
export function isLate(p, today) {
  if (!p || p.status === "paye" || !isKey(p.date)) return false;
  return p.status === "en_retard" || (p.status === "en_attente" && diffDays(p.date, today) > LATE_GRACE_DAYS);
}
/** Statut affiché : « en retard » prime sur ce qui est enregistré. @param {Payment} p @param {string} today @returns {PayStatus} */
export const statusOf = (p, today) => (p.status === "paye" ? "paye" : isLate(p, today) ? "en_retard" : "en_attente");
/** Jours écoulés depuis l'échéance (au moins 1). @param {Payment} p @param {string} today */
export const daysLate = (p, today) => Math.max(1, diffDays(p.date, today));
/**
 * Statut d'un paiement en mots, le même partout (fiche, Activité, file) : « Payé », « En attente », « En retard de
 * 12 jours » (le retard se juge comme dans la file, pas sur le statut enregistré). @param {Payment} p @param {string} today
 */
export function payStatusText(p, today) {
  const st = statusOf(p, today);
  return st === "paye" ? "Payé" : st === "en_retard" ? `En retard de ${plural(daysLate(p, today), "jour")}` : "En attente";
}

/**
 * Suivi en pause ou terminé, en mots (Activité) : « En pause jusqu'au 4 janv. » ; le jour de reprise atteint ou passé,
 * le suivi reste en pause tant que le coach ne l'a pas repris : « Reprise prévue le 4 janv., à confirmer » ;
 * « Terminé le 21 déc. », « Terminé » ; "" pour un suivi actif.
 * @param {Client} c @param {string} today
 */
export function followWords(c, today) {
  if (c.status === "en_pause") {
    if (!isKey(c.pausedUntil)) return "En pause";
    const day = /** @type {string} */ (c.pausedUntil);
    if (day > today) return `En pause jusqu'au ${fmtDM(day)}`;
    return `Reprise prévue ${day === today ? "aujourd'hui" : `le ${fmtDM(day)}`}, à confirmer`;
  }
  if (c.status === "termine") return Number.isFinite(c.endedAt) ? `Terminé le ${fmtDM(dayKey(/** @type {number} */ (c.endedAt), c.timezone || "Europe/Paris"))}` : "Terminé";
  return "";
}

/**
 * Paiement dont l'échéance est arrivée sans être encore en retard (7 jours de grâce) : « 130 € attendus depuis hier
 * (5 janv.) », « 130 € attendus aujourd'hui », « 130 € attendus depuis le 2 janv. » ; "" sinon (rien d'attendu, ou
 * échéance encore à venir).
 * @param {{ owed: Payment|null }} r @param {string} today
 */
export function awaitedWords(r, today) {
  const p = r.owed;
  if (!p || !isKey(p.date) || p.date > today) return "";
  const d = diffDays(p.date, today);
  const amount = Number.isFinite(p.amount) && p.amount > 0 ? `${eur(p.amount)} attendus` : "Paiement attendu";
  return `${amount} ${d === 0 ? "aujourd'hui" : d === 1 ? `depuis hier (${fmtDM(p.date)})` : `depuis le ${fmtDM(p.date)}`}`;
}

/**
 * Échéance suivante, après un paiement attendu : « ven. 5 févr. », « demain » (rien si elle n'est pas après lui).
 * @param {{ owed: Payment|null, nextDue: string|null }} r @param {string} today
 */
export function nextAfterOwed(r, today) {
  if (!r.nextDue || !r.owed || r.nextDue <= r.owed.date) return "";
  return fmtDayRel(r.nextDue, today);
}

/* ---------------- Encaissement : mode de règlement, garde-fou ---------------- */
/** Modes de règlement (`Payment.method`), dans l'ordre des boutons. @type {Record<string, string>} */
export const PAY_METHOD_LABEL = { virement: "Virement", especes: "Espèces", cheque: "Chèque", carte: "Carte", autre: "Autre" };
/** « par virement », « en espèces », « par chèque », « par carte » ; rien pour « autre » ou sans mode. @param {unknown} m */
export const methodPhrase = m => (/** @type {Record<string, string>} */ ({ virement: "par virement", especes: "en espèces", cheque: "par chèque", carte: "par carte" }))[String(m)] || "";
/**
 * Garde-fou des montants absurdes (« 1.500 » lu 1 500 € pour un tarif de 150 €, un zéro de trop) : au-delà de 3 fois
 * le tarif de l'élève (1 000 € sans tarif), la question à poser avant d'enregistrer ; "" si le montant est plausible.
 * @param {number} amount @param {any} billing
 */
export function amountDoubt(amount, billing) {
  if (!(typeof amount === "number" && amount > 0)) return "";
  const price = billing && typeof billing.price === "number" && Number.isFinite(billing.price) && billing.price > 0 ? billing.price : 0;
  if (amount <= (price > 0 ? price * 3 : 1000)) return "";
  if (!price) return `${eur(amount)} pour un seul paiement : c'est bien ça ?`;
  const per = billing.formula === "mensuel" ? " par mois" : billing.formula === "forfait" ? " le forfait" : billing.formula === "seance" ? " la séance" : "";
  return `${eur(amount)} pour un tarif de ${eur(price)}${per} : c'est bien ça ?`;
}

/** Jour du coach (fuseau du premier élève, sinon Paris, comme la file). @param {World} w @param {number} now */
export const coachToday = (w, now) => dayKey(now, coachTzOf(w));

/**
 * Séances d'un forfait, le même compte partout (fiche, Activité, file) : prévues, faites, restantes, et faites au-delà
 * (jamais plafonnées : elles restent dues). Pas un forfait : null.
 * @param {any} b facturation @returns {{ total: number, used: number, left: number, over: number }|null}
 */
export function forfaitCount(b) {
  if (!b || b.formula !== "forfait" || !(typeof b.sessionsTotal === "number" && b.sessionsTotal > 0)) return null;
  const total = Math.round(b.sessionsTotal);
  const used = typeof b.sessionsUsed === "number" && Number.isFinite(b.sessionsUsed) ? Math.max(0, Math.round(b.sessionsUsed)) : 0;
  return { total, used, left: Math.max(0, total - used), over: Math.max(0, used - total) };
}

/**
 * Forfait d'un élève : séances utilisées, restantes, au-delà, fin estimée au rythme de son programme.
 * @param {World} w @param {Client} c @param {string} today @returns {ForfaitInfo|null}
 */
export function forfaitOf(w, c, today) {
  const n = forfaitCount(c && c.billing);
  if (!n) return null;
  const { total, used, left, over } = n;
  const sc = scheduleOf(programFor(w, c.id));
  const perWeek = Math.max(1, sc.mode === "fixe" ? sc.days.length : sc.perWeek || 2);
  const endsAround = left > 0 ? addDays(today, Math.ceil((left / perWeek) * 7)) : null;
  const soon = forfaitSoon(left, endsAround === null ? 0 : diffDays(today, endsAround));
  return { used, total, left, over, endsAround, soon };
}

/**
 * Séances faites entre deux jours (inclus), tous élèves confondus ou un seul. `withCoach` : seulement celles faites
 * avec le coach, en présentiel (notées par lui).
 * @param {World} w @param {string} from @param {string} to @param {string} [clientId] @param {boolean} [withCoach]
 */
export function sessionsDone(w, from, to, clientId, withCoach = false) {
  let n = 0;
  const all = w.days || {};
  for (const id of clientId ? [clientId] : Object.keys(all)) {
    const days = all[id] || {};
    for (const k in days) {
      if (k < from || k > to) continue;
      const d = days[k];
      for (const l of d && Array.isArray(d.sessions) ? d.sessions : []) if (l && l.status === "faite" && (!withCoach || l.by === "coach")) n++;
    }
  }
  return n;
}

/** @param {string} a @param {string} b */
const minKey = (a, b) => (a < b ? a : b);
/** @param {Client} a @param {Client} b */
const byName = (a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "fr", { sensitivity: "base" });

/**
 * Tout l'écran Activité en un calcul. Montants en centimes.
 * @param {World} w @param {number} now
 */
export function activityOf(w, now) {
  const today = coachToday(w, now);
  const ym = ymOf(today);
  const from = monthStart(ym), to = monthEnd(ym);
  const prevYm = addMonths(ym, -1);
  const prevFrom = monthStart(prevYm);
  // Même période le mois dernier : du 1er au même jour (borné à la fin du mois : 31 mars → 28 février).
  const prevTo = minKey(monthEnd(prevYm), addDays(prevFrom, diffDays(from, today)));
  const year = today.slice(0, 4);
  const clients = (Array.isArray(w.clients) ? w.clients : []).filter(c => c && typeof c.id === "string");

  let paidMonth = 0, paidPrev = 0, dueMonth = 0, lateTotal = 0, forecast = 0, ytd = 0;
  /** Premier mois avec un paiement encaissé noté dans l'app (le rythme ne compte que les mois pleins après lui). */
  let firstYm = "";
  /** @type {Map<string, number>} */
  const paidByMonth = new Map();
  /** @type {LateItem[]} */
  const late = [];
  /** @type {ForfaitItem[]} */
  const forfaits = [];
  /** @type {ClientRow[]} */
  const rows = [];

  for (const c of clients) {
    const ctoday = todayOf(c, now);
    const pays = paymentsOf(c);
    const active = !c.status || c.status === "actif";
    /** @type {LateItem[]} */
    const myLate = [];
    for (const p of pays) {
      const amount = cents(p.amount);
      if (p.status === "paye") {
        // Encaissé : au jour où l'argent est arrivé, pas à l'échéance (un retard payé ce mois compte ce mois-ci).
        const on = paidDayOf(p);
        const m = ymOf(on);
        if (!firstYm || m < firstYm) firstYm = m;
        paidByMonth.set(m, (paidByMonth.get(m) || 0) + amount);
        if (on >= from && on <= to) paidMonth += amount;
        if (on >= prevFrom && on <= prevTo) paidPrev += amount;
        if (on.startsWith(`${year}-`)) ytd += amount;
        continue;
      }
      // Reste à encaisser d'ici la fin du mois : échéances du mois et retards des mois passés.
      if (p.date <= to) dueMonth += amount;
      if (isLate(p, ctoday)) {
        const item = { client: c, payment: p, daysLate: daysLate(p, ctoday) };
        myLate.push(item);
        late.push(item);
        lateTotal += amount;
      }
    }
    // Échéance connue dans le mois sans paiement enregistré (élève tout juste invité, mois suivant) : attendue.
    const b = c.billing;
    if (active && b && b.formula !== "seance" && cents(b.price) > 0 && isKey(b.nextDue) && b.nextDue >= from && b.nextDue <= to
      && !pays.some(p => p.date === b.nextDue)) forecast += cents(b.price);
    const forfait = forfaitOf(w, c, ctoday);
    const forfaitSoon = !!(active && forfait && forfait.soon);
    if (forfaitSoon && forfait) forfaits.push({ client: c, forfait });
    // Statut de la ligne : un retard prime ; sinon le dernier paiement échu, sinon le prochain.
    myLate.sort((x, y) => y.daysLate - x.daysLate);
    const sorted = pays.slice().sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : 1));
    const past = sorted.filter(p => p.date <= ctoday);
    const statusPayment = myLate.length ? myLate[0].payment : past.length ? past[past.length - 1] : sorted[0] || null;
    const owed = sorted.find(p => p.status !== "paye" && !isLate(p, ctoday)) || null;
    if (c.status !== "termine" || myLate.length || sorted.some(p => p.date.startsWith(`${year}-`) || (p.status === "paye" && paidDayOf(p).startsWith(`${year}-`)))) {
      rows.push({
        client: c,
        formula: b && ["mensuel", "forfait", "seance"].includes(b.formula) ? b.formula : null,
        price: b && typeof b.price === "number" && Number.isFinite(b.price) && b.price > 0 ? b.price : null,
        // En pause ou terminé : rien n'est demandé, pas d'échéance affichée (la ligne dit la pause ou la fin).
        nextDue: active && b && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : null,
        forfait, monthSessions: sessionsDone(w, from, today, c.id), late: myLate,
        status: statusPayment ? statusOf(statusPayment, ctoday) : null, statusPayment, forfaitSoon,
        owed, lateSum: myLate.reduce((n, l) => n + cents(l.payment.amount), 0),
      });
    }
  }
  late.sort((x, y) => y.daysLate - x.daysLate || byName(x.client, y.client));
  forfaits.sort((x, y) => x.forfait.left - y.forfait.left || byName(x.client, y.client));
  rows.sort((x, y) => byName(x.client, y.client));

  const activeNow = clients.filter(c => !c.status || c.status === "actif");
  // Élèves actifs à la même date le mois dernier : on ne connaît pas l'historique des pauses, seulement les arrivées.
  const activePrev = activeNow.filter(c => !isKey(c.since) || c.since <= prevTo).length;
  const expected = dueMonth + forecast;
  /** @type {MonthBar[]} */
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const m = addMonths(ym, -i);
    months.push({ ym: m, paid: paidByMonth.get(m) || 0, expected: i === 0 ? expected : 0 });
  }
  // Jauge des seuils : ce que le coach a encaissé cette année avant l'app (qu'il déclare), plus ce qui y est noté.
  const before = revenueBefore(w, year);
  const total = before + ytd;
  /** @type {ThresholdState[]} */
  const thresholds = THRESHOLDS.map(t => {
    const ratio = total / (t.amount * 100);
    return { ...t, ratio, near: ratio >= ALERT_RATIO && ratio < 1, passed: ratio >= 1 };
  });
  return {
    today, ym, prevYm, from, to, prevFrom, prevTo, year,
    paidMonth, paidPrev, expected, lateTotal,
    active: activeNow.length, activePrev,
    sessions: sessionsDone(w, from, today), sessionsPrev: sessionsDone(w, prevFrom, prevTo), sessionsWithMe: sessionsDone(w, from, today, undefined, true),
    months, ytd, before, total, thresholds, late, forfaits, rows,
    projection: projectionOf(paidByMonth, firstYm, ym, today, total, thresholds, Math.max(0, expected - lateTotal)),
  };
}

/**
 * Déjà encaissé dans l'année avant l'app, déclaré par le coach (`coach.revenueBefore`, en euros), en centimes.
 * @param {World} w @param {string} year
 */
export function revenueBefore(w, year) {
  const rb = w && w.coach ? /** @type {any} */ (w.coach).revenueBefore : null;
  const v = rb && typeof rb === "object" ? rb[year] : 0;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? cents(v) : 0;
}

/**
 * Rythme des derniers mois pleins notés dans l'app, et ce qu'il donne d'ici la fin de l'année (rien d'inventé :
 * null tant qu'il n'y a pas un mois plein de recul). Le mois en cours compte ce qui est déjà attendu (`pending` :
 * échéances connues, sans les retards) plutôt qu'un rythme : en décembre, la fin d'année vaut l'encaissé plus
 * l'attendu, jamais moins. Le rythme prend le relais pour les mois d'après. Les seuils repartent de zéro au 1er janvier.
 * @param {Map<string, number>} paidByMonth centimes encaissés par mois @param {string} firstYm premier mois noté
 * @param {string} ym mois en cours @param {string} today @param {number} total centimes de l'année (avant + dans l'app)
 * @param {ThresholdState[]} thresholds @param {number} [pending] centimes attendus d'ici la fin du mois, retards exclus
 * @returns {Projection|null}
 */
export function projectionOf(paidByMonth, firstYm, ym, today, total, thresholds, pending = 0) {
  if (!firstYm) return null;
  /** @type {number[]} */
  const full = [];
  for (let i = 1; i <= RHYTHM_MONTHS; i++) { const m = addMonths(ym, -i); if (m > firstYm) full.push(paidByMonth.get(m) || 0); }
  if (!full.length) return null;
  const perMonth = Math.round(full.reduce((n, x) => n + x, 0) / full.length);
  if (!(perMonth > 0)) return null;
  const perDay = (perMonth * 12) / 365;
  const year = Number(today.slice(0, 4));
  const last = monthEnd(ym);
  const after = Math.max(0, diffDays(last, `${year}-12-31`));
  const known = total + (Number.isFinite(pending) && pending > 0 ? pending : 0);
  const target = thresholds.find(t => !t.passed) || null;
  let reachOn = null, reachNextOn = null;
  if (target) {
    const need = target.amount * 100 - known;
    const days = need <= 0 ? 0 : Math.ceil(need / perDay);
    if (need <= 0) reachOn = last;
    else if (days <= after) reachOn = addDays(last, days);
    else {
      const next = Math.ceil((target.amount * 100) / perDay);
      if (next <= 365) reachNextOn = addDays(`${year + 1}-01-01`, next - 1);
    }
  }
  return { perMonth, months: full.length, endOfYear: Math.round(known + perDay * after), later: after > 0, target, reachOn, nextYear: perMonth * 12, reachNextOn };
}

/** « début novembre », « mi-novembre », « fin novembre » (avec l'année si elle diffère). @param {string} key @param {string} [year] année en cours */
export function aroundText(key, year) {
  const d = Number(key.slice(8, 10));
  const m = monthName(ymOf(key));
  const y = key.slice(0, 4);
  const when = d <= 10 ? `début ${m}` : d <= 20 ? `mi-${m}` : `fin ${m}`;
  return year && y !== year ? `${when} ${y}` : when;
}

/* ---------------- Export CSV ---------------- */
const STATUS_TXT = { paye: "Payé", en_attente: "En attente", en_retard: "En retard" };
/** En-tête du livre des recettes (CSV). @param {string} word mot du coach pour ses élèves */
export const paymentHead = (word = "élève") => ["Échéance", "Encaissé le", `${word[0].toUpperCase()}${word.slice(1)}`, "Libellé", "Montant (€)", "Statut", "Mode de règlement", "Reste dû (€)"];
/**
 * Années de l'export (la plus récente d'abord) : l'année en cours, et chaque année où un paiement a été encaissé
 * ou était dû. @param {World} w @param {number} now @returns {string[]}
 */
export function paymentYears(w, now) {
  const years = new Set([coachToday(w, now).slice(0, 4)]);
  for (const c of Array.isArray(w.clients) ? w.clients : []) {
    if (!c) continue;
    for (const p of paymentsOf(c)) years.add((p.status === "paye" ? paidDayOf(p) : p.date).slice(0, 4));
  }
  return [...years].sort().reverse();
}
/**
 * Livre des recettes (CSV) : échéance, jour de l'encaissement (vide tant que ce n'est pas payé), élève, libellé,
 * montant, statut réel, mode de règlement, reste dû. Un paiement encaissé entre dans l'année de son encaissement, un
 * paiement pas encore payé dans celle de son échéance ; tri par jour (encaissement, sinon échéance), puis échéance,
 * puis nom. `opts.year` : année voulue (« 2026 » ; « tout » : toutes ; par défaut l'année en cours) ;
 * `opts.unpaidBefore` : ajoute les impayés des années d'avant (ce qui reste dû ne disparaît jamais d'un export).
 * @param {World} w @param {number} now @param {string} word mot du coach pour ses élèves
 * @param {{ year?: string, unpaidBefore?: boolean }} [opts]
 * @returns {(string|number)[][]}
 */
export function paymentRows(w, now, word = "élève", opts = {}) {
  const year = opts.year || coachToday(w, now).slice(0, 4);
  const all = year === "tout";
  /** @type {{day: string, due: string, paidOn: string, name: string, label: string, amount: number, status: string, method: string, left: number}[]} */
  const list = [];
  for (const c of Array.isArray(w.clients) ? w.clients : []) {
    if (!c) continue;
    const ctoday = todayOf(c, now);
    for (const p of paymentsOf(c)) {
      const paidOn = p.status === "paye" ? paidDayOf(p) : "";
      const day = paidOn || p.date;
      const inYear = all || day.startsWith(`${year}-`);
      const owedBefore = !all && !!opts.unpaidBefore && !paidOn && day < `${year}-01-01`;
      if (!inYear && !owedBefore) continue;
      const amount = cents(p.amount) / 100;
      list.push({
        day, due: p.date, paidOn, name: `${c.firstName || ""} ${c.lastName || ""}`.trim(), label: String(p.label || ""),
        amount, status: STATUS_TXT[statusOf(p, ctoday)], method: paidOn ? PAY_METHOD_LABEL[String(p.method)] || "" : "", left: paidOn ? 0 : amount,
      });
    }
  }
  const cmp = (/** @type {string} */ a, /** @type {string} */ b) => (a < b ? -1 : a > b ? 1 : 0);
  list.sort((a, b) => cmp(a.day, b.day) || cmp(a.due, b.due) || a.name.localeCompare(b.name, "fr"));
  return [paymentHead(word), ...list.map(r => [frDate(r.due), frDate(r.paidOn), r.name, r.label, r.amount, r.status, r.method, r.left])];
}

/** Nom de fichier sans accents ni espaces (« Élan » → « elan »). @param {string} s */
export const slug = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "export";
/**
 * Typographie française : espace insécable avant « : ; ? ! » et dans les guillemets, pour qu'une ligne ne commence
 * jamais par « : ». Pour les textes de l'interface seulement (pas les messages envoyés ni les liens).
 * @param {string} s
 */
export const nb = s => String(s).replace(/ ([:;?!»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
