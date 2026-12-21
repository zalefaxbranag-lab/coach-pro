// @ts-check
/* Écran Activité : tous les chiffres d'argent, calculés depuis le monde. Fonctions pures (l'heure arrive en argument),
   montants additionnés en centimes, rien n'est inventé. L'encaissé compte au jour où l'argent est arrivé (`paidOn`,
   posé par « Marquer payé » ; repli : l'échéance, pour les paiements notés avant ce champ) : mois, barres, chiffre
   d'affaires de l'année et seuils. L'attendu et les retards se jugent sur l'échéance (`date`).
   Règles alignées sur la file « À traiter » : un paiement est en retard s'il est marqué « en retard » ou en attente
   depuis plus de 7 jours ; un forfait « finit bientôt » quand il est terminé, ou qu'il reste 3 séances ou moins et
   que sa fin estimée tombe sous 14 jours (`forfaitSoon` du moteur).
   Séances faites au-delà du forfait : comptées telles quelles (`over`), jamais plafonnées. */
import { dayKey, addDays, diffDays, isKey } from "../../lib/dates.js";
import { coachTzOf, todayOf, programFor, scheduleOf, forfaitSoon, FORFAIT_SOON_LEFT as SOON_LEFT, FORFAIT_SOON_DAYS as SOON_DAYS } from "../../engine/index.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Payment} Payment */
/** @typedef {'paye'|'en_attente'|'en_retard'} PayStatus */
/** @typedef {{ client: Client, payment: Payment, daysLate: number }} LateItem */
/** `over` : séances faites au-delà du forfait (dues). @typedef {{ used: number, total: number, left: number, over: number, endsAround: string|null, soon: boolean }} ForfaitInfo */
/** @typedef {{ client: Client, forfait: ForfaitInfo }} ForfaitItem */
/**
 * @typedef {{ client: Client, formula: 'mensuel'|'forfait'|'seance'|null, price: number|null, nextDue: string|null,
 *   forfait: ForfaitInfo|null, monthSessions: number, late: LateItem[], status: PayStatus|null, statusPayment: Payment|null,
 *   forfaitSoon: boolean }} ClientRow
 */
/** @typedef {{ ym: string, paid: number, expected: number }} MonthBar */
/** @typedef {{ id: string, amount: number, label: string, short: string, ratio: number, near: boolean, passed: boolean }} ThresholdState */
/**
 * Rythme et projection (centimes) : `perMonth` moyenne des derniers mois pleins notés dans l'app (3 au plus) ;
 * `endOfYear` total estimé au 31 décembre ; `target` prochain seuil non dépassé ; `reachOn` jour estimé où il est
 * atteint cette année (sinon null) ; `nextYear` total estimé sur l'année suivante, `reachNextOn` jour estimé (ou null).
 * @typedef {{ perMonth: number, months: number, endOfYear: number, target: ThresholdState|null, reachOn: string|null,
 *   nextYear: number, reachNextOn: string|null }} Projection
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

/** Séances faites entre deux jours (inclus), tous élèves confondus ou un seul. @param {World} w @param {string} from @param {string} to @param {string} [clientId] */
export function sessionsDone(w, from, to, clientId) {
  let n = 0;
  const all = w.days || {};
  for (const id of clientId ? [clientId] : Object.keys(all)) {
    const days = all[id] || {};
    for (const k in days) {
      if (k < from || k > to) continue;
      const d = days[k];
      for (const l of d && Array.isArray(d.sessions) ? d.sessions : []) if (l && l.status === "faite") n++;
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
    if (c.status !== "termine" || myLate.length || sorted.some(p => p.date.startsWith(`${year}-`) || (p.status === "paye" && paidDayOf(p).startsWith(`${year}-`)))) {
      rows.push({
        client: c,
        formula: b && ["mensuel", "forfait", "seance"].includes(b.formula) ? b.formula : null,
        price: b && typeof b.price === "number" && Number.isFinite(b.price) && b.price > 0 ? b.price : null,
        nextDue: b && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : null,
        forfait, monthSessions: sessionsDone(w, from, today, c.id), late: myLate,
        status: statusPayment ? statusOf(statusPayment, ctoday) : null, statusPayment, forfaitSoon,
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
    sessions: sessionsDone(w, from, today), sessionsPrev: sessionsDone(w, prevFrom, prevTo),
    months, ytd, before, total, thresholds, projection: projectionOf(paidByMonth, firstYm, ym, today, total, thresholds), late, forfaits, rows,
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
 * null tant qu'il n'y a pas un mois plein de recul). Les seuils repartent de zéro au 1er janvier.
 * @param {Map<string, number>} paidByMonth centimes encaissés par mois @param {string} firstYm premier mois noté
 * @param {string} ym mois en cours @param {string} today @param {number} total centimes de l'année (avant + dans l'app)
 * @param {ThresholdState[]} thresholds @returns {Projection|null}
 */
export function projectionOf(paidByMonth, firstYm, ym, today, total, thresholds) {
  if (!firstYm) return null;
  /** @type {number[]} */
  const full = [];
  for (let i = 1; i <= RHYTHM_MONTHS; i++) { const m = addMonths(ym, -i); if (m > firstYm) full.push(paidByMonth.get(m) || 0); }
  if (!full.length) return null;
  const perMonth = Math.round(full.reduce((n, x) => n + x, 0) / full.length);
  if (!(perMonth > 0)) return null;
  const perDay = (perMonth * 12) / 365;
  const year = Number(today.slice(0, 4));
  const daysLeft = Math.max(0, diffDays(today, `${year}-12-31`));
  const target = thresholds.find(t => !t.passed) || null;
  let reachOn = null, reachNextOn = null;
  if (target) {
    const need = Math.ceil((target.amount * 100 - total) / perDay);
    if (need <= daysLeft) reachOn = addDays(today, Math.max(0, need));
    else {
      const next = Math.ceil((target.amount * 100) / perDay);
      if (next <= 365) reachNextOn = addDays(`${year + 1}-01-01`, next - 1);
    }
  }
  return { perMonth, months: full.length, endOfYear: Math.round(total + perDay * daysLeft), target, reachOn, nextYear: perMonth * 12, reachNextOn };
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
export const paymentHead = (word = "élève") => ["Échéance", "Encaissé le", `${word[0].toUpperCase()}${word.slice(1)}`, "Libellé", "Montant (€)", "Statut"];
/**
 * Livre des recettes de l'année (CSV) : échéance, jour de l'encaissement (vide tant que ce n'est pas payé), élève,
 * libellé, montant, statut réel. Un paiement encaissé entre dans l'année de son encaissement, un paiement pas encore
 * payé dans celle de son échéance ; tri par jour (encaissement, sinon échéance), puis échéance, puis nom.
 * @param {World} w @param {number} now @param {string} word mot du coach pour ses élèves
 * @returns {(string|number)[][]}
 */
export function paymentRows(w, now, word = "élève") {
  const year = coachToday(w, now).slice(0, 4);
  /** @type {{day: string, due: string, paidOn: string, name: string, label: string, amount: number, status: string}[]} */
  const list = [];
  for (const c of Array.isArray(w.clients) ? w.clients : []) {
    if (!c) continue;
    const ctoday = todayOf(c, now);
    for (const p of paymentsOf(c)) {
      const paidOn = p.status === "paye" ? paidDayOf(p) : "";
      const day = paidOn || p.date;
      if (!day.startsWith(`${year}-`)) continue;
      list.push({
        day, due: p.date, paidOn, name: `${c.firstName || ""} ${c.lastName || ""}`.trim(), label: String(p.label || ""),
        amount: cents(p.amount) / 100, status: STATUS_TXT[statusOf(p, ctoday)],
      });
    }
  }
  const cmp = (/** @type {string} */ a, /** @type {string} */ b) => (a < b ? -1 : a > b ? 1 : 0);
  list.sort((a, b) => cmp(a.day, b.day) || cmp(a.due, b.due) || a.name.localeCompare(b.name, "fr"));
  return [paymentHead(word), ...list.map(r => [frDate(r.due), frDate(r.paidOn), r.name, r.label, r.amount, r.status])];
}

/** Nom de fichier sans accents ni espaces (« Élan » → « elan »). @param {string} s */
export const slug = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "export";
/**
 * Typographie française : espace insécable avant « : ; ? ! » et dans les guillemets, pour qu'une ligne ne commence
 * jamais par « : ». Pour les textes de l'interface seulement (pas les messages envoyés ni les liens).
 * @param {string} s
 */
export const nb = s => String(s).replace(/ ([:;?!»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
