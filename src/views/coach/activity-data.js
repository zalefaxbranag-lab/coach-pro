// @ts-check
/* Écran Activité : tous les chiffres d'argent, calculés depuis le monde. Fonctions pures (l'heure arrive en argument),
   montants additionnés en centimes, rien n'est inventé. L'encaissé compte au jour où l'argent est arrivé (`paidOn`,
   posé par « Marquer payé » ; repli : l'échéance, pour les paiements notés avant ce champ) : mois, barres, chiffre
   d'affaires de l'année et seuils. L'attendu et les retards se jugent sur l'échéance (`date`).
   Règles alignées sur la file « Aujourd'hui » : un paiement est en retard s'il est marqué « en retard » ou en attente
   depuis plus de 7 jours ; un forfait « finit bientôt » quand il est terminé, ou qu'il reste 3 séances ou moins et
   que sa fin tombe sous 14 jours (`forfaitSoon` du moteur ; la fin : dernière séance prévue par l'agenda, sinon
   estimée, `forfaitEndFor`). Séances décomptées au-delà du forfait : comptées telles quelles (`over`), jamais plafonnées.
   Invitation pas encore ouverte : rien n'est compté (ni attendu, ni élève actif, ni projection) avant l'arrivée ;
   elle est dite à part (« 1 invitation en attente · 150 €/mois »).
   Pause du suivi (src/engine/pause.js, NC-08) : une échéance mensuelle qui tombe pendant la pause, avant la reprise
   prévue, n'est pas demandée (abonnement suspendu) : elle sort de l'attendu et une ligne le dit, avec le nom et la date ;
   celle d'après la reprise prévue reste attendue ; un paiement déjà en attente reste dû.
   Séances au-delà d'un forfait, pas encore réglées (RC-11) : dues, donc dans l'attendu, au montant qu'« Ajouter un paiement »
   propose (`dueItems` du moteur), et dites sur la ligne de l'élève, comme sur sa fiche. Le mois dernier se compare au
   vrai nombre d'élèves actifs ce jour-là (arrivés, pas encore partis, pas en pause : historique des pauses). */
import { dayKey, addDays, diffDays, isKey, fmtDM, fmtShort, fmtDayRel, tsAt } from "../../lib/dates.js";
import { eur, plural, joinFr, oneDot } from "../../lib/format.js";
import { deNom } from "../../lib/elision.js";
import { beforeSession, coachTzOf, todayOf, forfaitSoon, FORFAIT_SOON_LEFT as SOON_LEFT, FORFAIT_SOON_DAYS as SOON_DAYS, forfaitUsage, forfaitEndFor, awaitingInvite, inviteToSend, daysOf, countsForAgenda, visitsOf, twinOf, suspendedDues, nextAskedDue, paidWhileOff, paidAhead, duePaid, dueLeft, dueCovered, dueOnArrival, pausesOf, offIn, endDot, breaksOf, cents, paymentsOf, dueItems, strandedOf, payFor, moneyAsks, deMoisOf, withRests, monthsAhead, monthsText } from "../../engine/index.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Payment} Payment */
/** @typedef {'paye'|'en_attente'|'en_retard'} PayStatus */
/** @typedef {{ client: Client, payment: Payment, daysLate: number }} LateItem */
/**
 * `used` : séances décomptées, dont `absences` ; `over` : décomptées au-delà du forfait (dues) ; `endsAround` : jour de
 * la fin, la dernière séance prévue par l'agenda (`endPlanned`) ou une estimation.
 * @typedef {{ used: number, total: number, left: number, over: number, absences: number, endsAround: string|null,
 *   endPlanned: boolean, soon: boolean }} ForfaitInfo
 */
/** @typedef {{ client: Client, forfait: ForfaitInfo }} ForfaitItem */
/** Échéance mensuelle suspendue par une pause du suivi (pas demandée), en centimes. @typedef {{ client: Client, date: string, amount: number }} HeldItem */
/** Invitation pas encore ouverte : sa formule et son prix, comptés à l'arrivée. @typedef {{ client: Client, formula: 'mensuel'|'forfait'|'seance'|null, price: number|null }} InviteItem */
/**
 * `owed` : prochain paiement à recevoir qui n'est pas en retard (son échéance) ; `early` : demandé pour une séance d'avance, pas
 * encore faite ; `soon` : demandés d'avance, à payer plus tard (ce qui manque à un mois payé en partie) ; `owedNow` : ceux dont l'échéance est
 * arrivée, sans être en retard (nombre, centimes) ; `lateSum` : centimes en retard ;
 * `waiting` : invitation pas encore ouverte (rien n'est dû avant l'arrivée), `toSend` : ni même envoyée ; `held` : échéance du mois suspendue par
 * une pause (la dernière) ; `asked` : suivi en pause, prochaine échéance vraiment demandée (après la reprise prévue) ;
 * `prepaid` : suivi terminé, l'élève avait payé d'avance ce qui n'a pas été fait (RC-09) ; `asks` : séances dont l'argent attend une
 * réponse (V5C-01, V5C-05).
 * @typedef {{ client: Client, formula: 'mensuel'|'forfait'|'seance'|null, price: number|null, nextDue: string|null,
 *   forfait: ForfaitInfo|null, monthSessions: number, late: LateItem[], status: PayStatus|null, statusPayment: Payment|null,
 *   forfaitSoon: boolean, owed: Payment|null, owedNow: { n: number, sum: number }, early: { n: number, sum: number }, soon?: { n: number, sum: number, date: string }, lateSum: number, waiting: boolean, toSend?: boolean, held: string|null, asked: string|null, prepaid?: boolean, asks?: { noted: number, counted: number } }} ClientRow
 */
/** @typedef {{ ym: string, paid: number, expected: number }} MonthBar */
/** @typedef {{ id: string, amount: number, label: string, short: string, ratio: number, near: boolean, passed: boolean }} ThresholdState */
/**
 * Rythme et projection (centimes) : `perMonth` moyenne des derniers mois pleins notés dans l'app (3 au plus) ;
 * `endOfYear` total estimé au 31 décembre : l'encaissé, ce qui est attendu ce mois-ci (retards compris), puis le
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
/** En attente depuis plus de 7 jours : en retard (même règle que la file « Aujourd'hui »). */
export const LATE_GRACE_DAYS = 7;
/** « Bientôt fini » : la règle du moteur (file « Aujourd'hui »), pour que l'écran Paiements dise la même chose. */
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
/** Montant en centimes, et paiements lisibles d'un élève : les mêmes que le moteur (src/engine/payments.js). */
export { cents, paymentsOf };
/** Jour de l'encaissement d'un paiement payé : `paidOn`, sinon son échéance (paiements notés avant ce champ). @param {Payment} p */
export const paidDayOf = p => (isKey(p.paidOn) ? /** @type {string} */ (p.paidOn) : p.date);
/** Ce qu'une personne a payé une année (jour de l'encaissement), en centimes. @param {Client} c @param {string} year */
export const paidIn = (c, year) => paymentsOf(c).reduce((n, p) => n + (p.status === "paye" && paidDayOf(p).startsWith(`${year}-`) ? cents(p.amount) : 0), 0);
/** En retard ? (règle de la file « Aujourd'hui ») @param {Payment} p @param {string} today */
export function isLate(p, today) {
  if (!p || p.status === "paye" || !isKey(p.date) || beforeSession(p)) return false;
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
 * Séances dont l'argent attend une réponse du coach (`moneyAsks`), à la place d'« À jour » (V5C-01, V5C-05) : « 1 séance à noter », « 2 séances
 * pas comptées », « 4 séances à noter, 1 pas comptée » (les mêmes nombres que les cartes d'Aujourd'hui, RC1-13) ; "" : aucune.
 * @param {{ noted: number, counted: number }} a
 */
export const asksWords = ({ noted, counted }) => (noted && counted ? `${plural(noted, "séance")} à noter, ${counted} pas ${counted > 1 ? "comptées" : "comptée"}` : noted ? `${plural(noted, "séance")} à noter` : counted ? plural(counted, "séance pas comptée", "séances pas comptées") : "");

/** « lun. 28 déc. » sans coupure au milieu. @param {string} key */
const dayTxt = key => fmtShort(key).replace(/ /g, "\u00a0");

/**
 * Échéances du mois suspendues par une pause du suivi, en une ligne sous les chiffres d'Activité (NC-08) : ce qui
 * manque à l'attendu, et pourquoi. Une : « Julie est en pause jusqu'au 4 janv. : son échéance du lun. 28 déc. (150 €)
 * n'est pas demandée, elle ne compte pas dans l'attendu. » ; sans date de reprise, reprise prévue passée, ou suivi déjà
 * repris, la phrase le dit ; plusieurs : « Suivis en pause : 2 échéances de décembre (300 €) ne sont pas demandées et
 * ne comptent pas dans l'attendu : Julie (lun. 28 déc.), Karim (mer. 30 déc.). » "" sans échéance suspendue.
 * @param {HeldItem[]} list @param {string} today @param {(c: Client) => string} [name] prénom tel que le coach le lit (deux Julie)
 */
export function heldText(list, today, name = c => c.firstName || "") {
  const items = Array.isArray(list) ? list.filter(h => h && h.client && isKey(h.date)) : [];
  if (!items.length) return "";
  const total = eur(items.reduce((n, h) => n + h.amount, 0) / 100);
  if (items.length > 1) {
    const ym = ymOf(items[0].date);
    const month = items.every(h => ymOf(h.date) === ym) ? ` ${deMoisOf(items[0].date)}` : "";
    return `Suivis en pause : ${items.length} échéances${month} (${total}) ne sont pas demandées et ne comptent pas dans l'attendu : ${joinFr(items.map(h => `${name(h.client) || "un élève"} (${dayTxt(h.date)})`))}.`;
  }
  const h = items[0], c = h.client, who = name(c) || "Un élève";
  const what = `l'échéance du ${dayTxt(h.date)} (${total})`;
  if (c.status !== "en_pause") return `${who} a repris après une pause : ${what} n'a pas été demandée, elle ne compte pas dans l'attendu.`;
  const until = isKey(c.pausedUntil) ? /** @type {string} */ (c.pausedUntil) : "";
  const state = !until ? `${who} est en pause, sans date de reprise` : until > today ? `${who} est en pause jusqu'au ${fmtDM(until)}`
    : `${who} est encore en pause (reprise prévue ${until === today ? "aujourd'hui" : `le ${fmtDM(until)}`}, à confirmer)`;
  return `${state} : ${what} n'${h.date < today ? "a pas été" : "est pas"} demandée, elle ne compte pas dans l'attendu.`;
}

/**
 * Suivi en pause : ce paiement est-il ce qui manque à un mois payé en partie d'avance, que la pause suspend ? Il attend avec lui la
 * première échéance d'après : rien n'en est dû d'ici là. @param {Client} c @returns {(p: Payment) => boolean}
 */
export function heldRest(c) {
  const off = c.status === "en_pause" ? paidWhileOff(c) : [];
  return p => off.length > 0 && p.status !== "paye" && off.includes(payFor(c, p).of || "");
}
/** Ce que valent des paiements qui attendent la fin de la pause, réglés en plusieurs fois ou non (€). @param {Client} c @param {Payment[]} parked */
const parkedSum = (c, parked) => parked.reduce((n, p) => n + withRests(paymentsOf(c), p.id).reduce((s, q) => s + (q.status === "paye" ? cents(q.amount) : 0), 0), 0) / 100;
/**
 * Plusieurs mois payés d'avance que la pause suspend : « Son paiement d'avance (200 €), les échéances du jeu. 28 janv. et du dim. 28 févr.,
 * déjà payées, et celle du dim. 28 mars, payée en partie » : jamais « déjà payée » s'il en reste quelque chose (V5C-02).
 * @param {Client} c @param {string[]} keys échéances encore à venir @param {Payment[]} parked paiements qui attendent la fin de la pause
 */
function aheadDues(c, keys, parked) {
  const days = (/** @type {string[]} */ l) => joinFr(l.map(k => `du ${dayTxt(k)}`)), part = keys.filter(k => dueLeft(c, k) > 0), full = keys.filter(k => !part.includes(k));
  const some = part.length > 1 ? `${full.length ? "celles" : "les échéances"} ${days(part)}, payées en partie` : part.length ? `${full.length ? "celle" : "l'échéance"} ${days(part)}, payée en partie` : "";
  const text = joinFr([parked.length ? `${parked.length > 1 ? "ses paiements" : "son paiement"} d'avance (${eur(parkedSum(c, parked))})` : "",
    full.length ? `${full.length > 1 ? "les échéances" : "l'échéance"} ${days(full)}, déjà payée${full.length > 1 ? "s" : ""}${part.length ? "," : ""}` : "", some].filter(Boolean));
  return `${text[0].toUpperCase()}${text.slice(1)}`;
}
/**
 * L'argent pendant une pause du suivi, en mots : les mêmes dans la feuille de pause (avant de la poser : `c` porte déjà
 * la pause voulue, `future`) et sur la fiche pendant la pause (NC-08), d'après la règle du moteur (src/engine/pause.js).
 * Mensuel : les échéances d'avant la reprise prévue ne sont pas demandées, la suivante l'est ; sans date de reprise,
 * aucune tant que la pause dure. Forfait : rien n'est prévu, rien n'est décompté ; son paiement attend la reprise.
 * Un paiement déjà en attente reste dû (`o.pending` à false : pas dit, la fiche le montre déjà). Une échéance suspendue
 * mais déjà payée d'avance compte pour la suivante. "" sans rien à dire (pas de tarif, à la séance sans paiement en
 * attente).
 * @param {Client} c suivi en pause (ou qui va l'être) @param {string} today
 * @param {{ future?: boolean, pending?: boolean }} [o] `future` : pause pas encore posée (feuille)
 */
export function pauseMoneyText(c, today, o = {}) {
  const future = !!o.future;
  const b = c && c.billing;
  if (!b) return "";
  const parts = [];
  const price = typeof b.price === "number" && Number.isFinite(b.price) && b.price > 0 ? b.price : 0;
  const until = isKey(c.pausedUntil) ? /** @type {string} */ (c.pausedUntil) : "";
  if (b.formula === "mensuel" && price > 0) {
    const start = isKey(c.pausedOn) && /** @type {string} */ (c.pausedOn) < today ? /** @type {string} */ (c.pausedOn) : today;
    // Payées d'avance et suspendues par la pause : leur paiement n'est pas perdu, il vaut pour les suivantes.
    const ahead = until ? paidWhileOff(c, addDays(until, -1)) : paidWhileOff(c), parked = paidAhead(c);
    const left = (ahead.reduce((n, k) => n + dueLeft(c, k), 0) + parked.reduce((n, p) => n + cents(p.owing), 0)) / 100;
    // D'autres mois payés d'avance, après la pause : ceux-là gardent leur date, et se disent mois par mois, comme hors pause (V5C-02).
    const months = monthsAhead(c), after = months.some(m => dueCovered(c, m.key)) ? monthsText(months) : "", free = after ? " pas encore payée" : "", s = free ? "s" : "";
    const kept = `${ahead.length + parked.length > 1 ? `${aheadDues(c, ahead, parked)}${ahead.length ? "," : ""} compteront pour les premières échéances${free}${s} après la pause.`
      : !ahead.length ? (parked.length ? `Son paiement d'avance (${eur(parkedSum(c, parked))}) comptera pour la première échéance${free} après la pause.` : "")
      : `L'échéance du ${dayTxt(ahead[0])}, ${left ? "payée en partie" : "déjà payée"}, comptera pour la première${free} après la pause.`}${left && !after ? ` ${eur(left)} seront alors demandés.` : ""}`;
    if (!until) {
      const next = isKey(b.nextDue) && /** @type {string} */ (b.nextDue) >= today && !dueCovered(c, /** @type {string} */ (b.nextDue)) ? /** @type {string} */ (b.nextDue) : "";
      parts.push(next ? endDot(`Son abonnement est suspendu : aucune échéance n'est demandée tant que le suivi est en pause, à commencer par celle du ${dayTxt(next)}`)
        : "Son abonnement est suspendu : aucune échéance n'est demandée tant que le suivi est en pause.");
      if (kept) parts.push(kept);
    } else {
      const held = suspendedDues(c, start, addDays(until, -1));
      const verb = future ? (held.length > 1 ? "ne seront pas demandées" : "ne sera pas demandée") : held.length > 1 ? "ne sont pas demandées" : "n'est pas demandée";
      const asked = nextAskedDue(c);
      parts.push(held.length === 1 ? `Son abonnement est suspendu : l'échéance du ${dayTxt(held[0])} (${eur(price)}) ${verb}.`
        : held.length > 1 ? `Son abonnement est suspendu : ${held.length} échéances (${joinFr(held.map(dayTxt))}) ${verb}.`
        : kept ? "Son abonnement est suspendu pendant la pause." : "Aucune échéance ne tombe pendant la pause.");
      parts.push(...[kept, after].filter(Boolean));
      if (asked) parts.push(`${held.length || kept ? "Prochaine échéance demandée" : "Prochaine échéance"} : ${dayTxt(asked)} (${eur(price)}).`);
    }
  } else if (b.formula === "forfait") {
    parts.push(`Son forfait ne bouge pas : rien n'est prévu, donc aucune séance n'est décomptée.${isKey(b.nextDue) ? " Son paiement attend la reprise." : ""}`);
  }
  const open = paymentsOf(c).filter(p => p.status !== "paye"), sum = (/** @type {Payment[]} */ l) => l.reduce((n, p) => n + cents(p.amount), 0);
  const off = heldRest(c), early = sum(open.filter(beforeSession)), pending = sum(open.filter(p => !beforeSession(p) && !off(p)));
  if (pending > 0 && o.pending !== false) parts.push(`Ses paiements déjà en attente (${eur(pending / 100)}) restent dus, dans Paiements.`);
  // Pour une séance pas encore faite : rien n'est dû d'ici là.
  if (early > 0 && o.pending !== false) parts.push(`${eur(early / 100)} attendent sa prochaine séance, à la reprise.`);
  return parts.join(" ");
}

/**
 * Pauses passées (six derniers mois) dont des échéances mensuelles n'ont pas été demandées, pour la fiche, sous les
 * paiements : le mois qui manque dans la liste a sa raison (NC-08). « Pause du lun. 21 déc., reprise le lun. 4 janv. :
 * l'échéance du lun. 28 déc. n'a pas été demandée. » La plus récente d'abord, deux au plus.
 * @param {Client} c @param {string} today @returns {string[]}
 */
export function pastPauseDues(c, today) {
  const b = c && c.billing;
  if (!b || b.formula !== "mensuel" || !isKey(today)) return [];
  const out = [];
  for (const br of breaksOf(c).reverse()) {
    if (br.to < addDays(today, -183) || br.to > today) continue;
    const dues = suspendedDues(c, br.from, addDays(br.to, -1));
    if (!dues.length) continue;
    const what = dues.length > 1 ? `les échéances ${joinFr(dues.map(k => `du ${dayTxt(k)}`))} n'ont pas été demandées` : `l'échéance du ${dayTxt(dues[0])} n'a pas été demandée`;
    out.push(`Pause du ${dayTxt(br.from)}, reprise le ${dayTxt(br.to)} : ${what}.`);
    if (out.length >= 2) break;
  }
  return out;
}

/**
 * Paiement dont l'échéance est arrivée sans être encore en retard (7 jours de grâce) : « 130 € attendus depuis hier
 * (5 janv.) », « 130 € attendus aujourd'hui », « 130 € attendus depuis le 2 janv. » ; plusieurs : leur total, comme la
 * fiche (« 190 € attendus (2 paiements, depuis hier) ») ; seulement ce qui manque à une séance d'avance, pas encore faite : « 25 €
 * attendus avec sa prochaine séance » (VC-02) ; "" sinon (rien d'attendu, ou échéance encore à venir).
 * @param {{ owed: Payment|null, owedNow?: { n: number, sum: number }, early?: { n: number, sum: number }, formula?: string|null }} r @param {string} today
 */
export function awaitedWords(r, today) {
  const p = r.owed;
  if (p && beforeSession(p)) return `${eur((r.early ? r.early.sum : cents(p.amount)) / 100)} attendus ${r.formula && r.formula !== "seance" ? "pour une séance pas encore faite" : r.early && r.early.n > 1 ? "avec ses prochaines séances" : "avec sa prochaine séance"}`;
  if (!p || !isKey(p.date) || p.date > today) return "";
  const d = diffDays(p.date, today);
  if (r.owedNow && r.owedNow.n > 1) return `${eur(r.owedNow.sum / 100)} attendus (${r.owedNow.n} paiements, ${d === 0 ? "aujourd'hui" : d === 1 ? "depuis hier" : `depuis le ${fmtDM(p.date)}`})`;
  const amount = Number.isFinite(p.amount) && p.amount > 0 ? `${eur(p.amount)} attendus` : "Paiement attendu";
  return `${amount} ${d === 0 ? "aujourd'hui" : d === 1 ? `depuis hier (${fmtDM(p.date)})` : `depuis le ${fmtDM(p.date)}`}`;
}

/**
 * Invitation pas encore ouverte : ce que l'élève a déjà payé de ce qui est dû à son arrivée, comme sur sa fiche (V5C-02) : `paid` en
 * partie au moins, `left` ce qu'il en reste (« 30 € à payer à son arrivée » ; « » : rien). @param {Client} c
 */
export function arrivalOf(c) {
  const b = c.billing, due = b && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : "", paid = !!due && duePaid(c, due), left = paid ? dueLeft(c, due) : 0;
  return { paid, left: left ? `${eur(left / 100)} à payer à son arrivée` : "" };
}
/**
 * Un paiement à venir, avant la prochaine échéance entière : ce qui manque à un mois payé en partie (V5C-02) : « 100 € à payer dim.
 * 28 févr. » ; plusieurs : « 150 € à payer (2 paiements, dès jeu. 28 janv.) ». "" sinon.
 * @param {{ soon?: { n: number, sum: number, date: string }, nextDue: string|null }} r @param {string} today
 */
export function soonWords(r, today) {
  const s = r.soon;
  if (!s || !s.n || !r.nextDue || s.date >= r.nextDue) return "";
  return `${eur(s.sum / 100)} à payer ${s.n > 1 ? `(${s.n} paiements, dès ${fmtDayRel(s.date, today)})` : fmtDayRel(s.date, today)}`;
}
/**
 * Échéance suivante, après un paiement attendu : « ven. 5 févr. », « demain » (rien si elle n'est pas après lui), ce qui manque à un
 * mois d'ici là compris. @param {{ owed: Payment|null, nextDue: string|null, soon?: { date: string } }} r @param {string} today
 */
export function nextAfterOwed(r, today) {
  const from = r.owed ? r.owed.date : "", next = from ? [from <= today && r.soon ? r.soon.date : "", r.nextDue || ""].filter(k => k > from).sort()[0] : "";
  return next ? fmtDayRel(next, today) : "";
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
 * Séances d'un forfait, le même compte partout (fiche, Activité, file : `forfaitUsage` du moteur) : prévues,
 * décomptées (absences décomptées comprises, et comptées à part), restantes, et décomptées au-delà (jamais
 * plafonnées : elles restent dues). Pas un forfait : null.
 * @param {any} b facturation @returns {{ total: number, used: number, left: number, over: number, absences: number }|null}
 */
export const forfaitCount = b => forfaitUsage(b);

/**
 * Forfait d'un élève : séances décomptées, restantes, au-delà, et sa fin, la même que la file « Aujourd'hui » : la
 * dernière séance prévue par l'agenda quand il la place, sinon une estimation au rythme de ses séances.
 * @param {World} w @param {Client} c @param {string} today jour de l'élève @param {number} [now] instant (par défaut : midi, ce jour-là)
 * @returns {ForfaitInfo|null}
 */
export function forfaitOf(w, c, today, now) {
  const n = forfaitCount(c && c.billing);
  if (!n) return null;
  const { total, used, left, over, absences } = n;
  const at = typeof now === "number" && Number.isFinite(now) ? now : tsAt(today, 12, 0, c.timezone || coachTzOf(w));
  const end = forfaitEndFor(w, c, at, left);
  const endsAround = end ? end.date : null;
  const soon = forfaitSoon(left, endsAround === null ? 0 : diffDays(today, endsAround));
  return { used, total, left, over, absences, endsAround, endPlanned: !!(end && end.planned), soon };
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
      // Le même compte que la fiche et le bilan (VE-13) : arrêtée avec des séries notées, elle a été faite ; pas celle en cours.
      for (const l of visitsOf(d)) if (countsForAgenda(l) && !(l.status === "en_cours" && k === to) && (!withCoach || l.by === "coach" || twinOf(d, l))) n++;
    }
  }
  return n;
}

/**
 * Invitations pas encore ouvertes, en une ligne, dite à part des chiffres du mois : « 1 invitation en attente ·
 * 150 €/mois, comptée à l'arrivée de Nadia » ; plusieurs : montants regroupés par formule (« 300 €/mois et 450 € le
 * forfait »). "" sans invitation.
 * @param {InviteItem[]} invites @param {(c: Client) => string} [name] prénom tel que le coach le lit
 */
export function invitesText(invites, name = c => c.firstName || "") {
  const list = Array.isArray(invites) ? invites.filter(i => i && i.client) : [];
  if (!list.length) return "";
  const sum = (/** @type {string} */ f) => list.filter(i => i.formula === f && i.price).reduce((n, i) => n + cents(i.price), 0) / 100;
  const count = (/** @type {string} */ f) => list.filter(i => i.formula === f && i.price).length;
  const parts = [];
  if (sum("mensuel") > 0) parts.push(`${eur(sum("mensuel"))}/mois`);
  if (sum("forfait") > 0) parts.push(count("forfait") > 1 ? `${eur(sum("forfait"))} de forfaits` : `${eur(sum("forfait"))} le forfait`);
  const seance = list.filter(i => i.formula === "seance" && i.price);
  if (seance.length) parts.push(seance.length === 1 ? `${eur(/** @type {number} */ (seance[0].price))}/séance` : "à la séance");
  const names = list.map(i => name(i.client)).filter(Boolean);
  // Deux invités du même prénom sans nom de famille : « à l'arrivée de Lucas et Lucas » ne dit rien.
  const who = names.length === list.length && names.length <= 3 && new Set(names).size === names.length ? ` à l'arrivée ${deNom(joinFr(names))}` : list.length > 1 ? " à chaque arrivée" : " à l'arrivée";
  return `${plural(list.length, "invitation en attente", "invitations en attente")}${parts.length ? ` · ${joinFr(parts)}` : ""}, ${list.length > 1 ? "comptées" : "comptée"}${who}`;
}

/**
 * Invitation pas encore ouverte, suivi pas terminé (K11) : rien n'est compté avant l'arrivée. Le même test dans
 * Activité, la liste des élèves et Moi. @param {World} w @param {Client} c
 */
export const invitePending = (w, c) => c.status !== "termine" && awaitingInvite(c, daysOf(w, c.id));
/**
 * Élève actif : suivi en cours et arrivé (une invitation pas encore ouverte ne compte pas). Le même compte dans
 * Activité (« Élèves actifs ») et dans Moi (« Coach · 18 élèves actifs »). @param {World} w @param {Client} c
 */
export const activeNowOf = (w, c) => (!c.status || c.status === "actif") && !invitePending(w, c);

/**
 * Élève actif un jour passé (`key`, Activité : « vs nov. ») : arrivé (invitation ouverte), pas encore parti, et pas en
 * pause ce jour-là (historique des pauses, src/engine/pause.js ; une pause posée avant cet historique commence le
 * lendemain de la dernière saisie). @param {World} w @param {Client} c @param {string} key @param {number} now
 */
export function activeOn(w, c, key, now) {
  if (invitePending(w, c)) return false;
  const tz = c.timezone || coachTzOf(w);
  const joined = c.invite && typeof c.invite.joinedAt === "number" && Number.isFinite(c.invite.joinedAt) ? dayKey(c.invite.joinedAt, tz) : "";
  const arrived = [isKey(c.since) ? /** @type {string} */ (c.since) : "", joined].reduce((a, x) => (x > a ? x : a), "");
  if (arrived && arrived > key) return false;
  if (c.status === "termine") {
    const end = typeof c.endedAt === "number" && Number.isFinite(c.endedAt) ? dayKey(c.endedAt, tz) : "";
    if (!end || end <= key) return false;
  }
  return !offIn(pausesOf(c, daysOf(w, c.id), todayOf(c, now)), key);
}

/** @param {string} a @param {string} b */
const minKey = (a, b) => (a < b ? a : b);
/** @param {Client} a @param {Client} b */
const byName = (a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "fr", { sensitivity: "base" });

/**
 * Tout l'écran Paiements en un calcul. Montants en centimes.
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

  let paidMonth = 0, paidPrev = 0, dueMonth = 0, lateTotal = 0, overTotal = 0, forecast = 0, ytd = 0;
  /** Premier mois avec un paiement encaissé noté dans l'app (le rythme ne compte que les mois pleins après lui). */
  let firstYm = "";
  /** @type {Map<string, number>} */
  const paidByMonth = new Map();
  /** @type {LateItem[]} */
  const late = [];
  /** L'échéance est arrivée, pas encore en retard : à recevoir, dès son jour (RC1-12). @type {LateItem[]} */
  const toGet = [];
  /** @type {ForfaitItem[]} */
  const forfaits = [];
  /** @type {ClientRow[]} */
  const rows = [];
  /** Invitations pas encore ouvertes : rien n'est compté avant l'arrivée, elles sont dites à part. @type {InviteItem[]} */
  const invites = [];
  /** Échéances du mois suspendues par une pause : hors de l'attendu, dites à part. @type {HeldItem[]} */
  const held = [];

  for (const c of clients) {
    const ctoday = todayOf(c, now);
    const pays = paymentsOf(c);
    // Invitation pas encore ouverte (K11), suivi pas terminé : ni élève actif, ni échéance attendue, avant l'arrivée.
    const waiting = invitePending(w, c);
    const active = activeNowOf(w, c);
    /** @type {LateItem[]} */
    const myLate = [], off = heldRest(c);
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
      // Invitation pas encore ouverte : le reste d'un acompte n'est dû qu'à l'arrivée, comme l'échéance elle-même.
      if (waiting && dueOnArrival(c, p)) continue;
      // Reste à encaisser d'ici la fin du mois : échéances du mois et retards des mois passés.
      if (p.date <= to && !off(p)) dueMonth += amount;
      if (isLate(p, ctoday)) {
        const item = { client: c, payment: p, daysLate: daysLate(p, ctoday) };
        myLate.push(item);
        late.push(item);
        lateTotal += amount;
      } else if (p.date <= ctoday && !off(p) && !beforeSession(p)) toGet.push({ client: c, payment: p, daysLate: diffDays(p.date, ctoday) });
    }
    // Échéance connue dans le mois sans paiement enregistré (mois suivant, élève tout juste arrivé) : attendue. Suivi en
    // pause : seulement si elle est demandée (mensuel, à partir de la reprise prévue) ; sinon elle est dite à part.
    const b = c.billing;
    const monthly = !!b && b.formula === "mensuel" && cents(b.price) > 0;
    const paused = c.status === "en_pause" && !waiting;
    const myHeld = monthly && !waiting && c.status !== "termine" ? suspendedDues(c, from, to) : [];
    for (const k of myHeld) held.push({ client: c, date: k, amount: cents(b && b.price) });
    // La prochaine échéance vraiment demandée, la même que le moteur créera : ni suspendue, ni déjà réglée par SON paiement
    // (payée d'avance), jamais « couverte » par celui d'une autre échéance repoussée au même jour (C03).
    const due = !b || !isKey(b.nextDue) ? null : monthly ? nextAskedDue(c) : dueCovered(c, b.nextDue) ? null : b.nextDue;
    const asked = paused && monthly ? due : null;
    if ((active || (paused && monthly)) && b && b.formula !== "seance" && cents(b.price) > 0 && due && due >= from && due <= to) forecast += cents(b.price);
    const forfait = forfaitOf(w, c, ctoday, now);
    // Séances au-delà du forfait : dues, comme sur sa fiche et dans « Ajouter un paiement ».
    if (forfait && forfait.over > 0) overTotal += dueItems(c, ctoday).reduce((n, x) => n + (x.kind === "au_dela" && !x.payment ? x.cents : 0), 0);
    const forfaitSoon = !!(active && forfait && forfait.soon);
    if (forfaitSoon && forfait) forfaits.push({ client: c, forfait });
    // Statut de la ligne : un retard prime ; sinon le dernier paiement échu, sinon le prochain.
    myLate.sort((x, y) => y.daysLate - x.daysLate);
    const sorted = pays.slice().sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : 1));
    const past = sorted.filter(p => p.date <= ctoday);
    const statusPayment = myLate.length ? myLate[0].payment : past.length ? past[past.length - 1] : sorted[0] || null;
    // Ce qui est dû d'abord ; ce qui manque à une séance d'avance attend qu'elle soit faite, il ne passe devant rien.
    const open = sorted.filter(p => p.status !== "paye" && !isLate(p, ctoday) && !off(p)), early = open.filter(beforeSession), awaited = open.filter(p => !beforeSession(p));
    const owed = awaited[0] || early[0] || null, owedNow = awaited.filter(p => p.date <= ctoday), soon = awaited.filter(p => p.date > ctoday);
    const formula = b && ["mensuel", "forfait", "seance"].includes(b.formula) ? b.formula : null;
    const price = b && typeof b.price === "number" && Number.isFinite(b.price) && b.price > 0 ? b.price : null;
    if (waiting) invites.push({ client: c, formula, price });
    if (c.status !== "termine" || myLate.length || sorted.some(p => p.date.startsWith(`${year}-`) || (p.status === "paye" && paidDayOf(p).startsWith(`${year}-`)))) {
      rows.push({
        client: c, formula, price,
        // En pause ou terminé : rien n'est demandé, pas d'échéance affichée (la ligne dit la pause ou la fin).
        nextDue: active ? due : null,
        forfait, monthSessions: sessionsDone(w, from, today, c.id), late: myLate,
        status: statusPayment ? statusOf(statusPayment, ctoday) : null, statusPayment, forfaitSoon, toSend: waiting && inviteToSend(c, daysOf(w, c.id)),
        owed, owedNow: { n: owedNow.length, sum: owedNow.reduce((n, p) => n + cents(p.amount), 0) }, early: { n: early.length, sum: early.reduce((n, p) => n + cents(p.amount), 0) }, soon: { n: soon.length, sum: soon.reduce((n, p) => n + cents(p.amount), 0), date: soon.length ? soon[0].date : "" }, lateSum: myLate.reduce((n, l) => n + cents(l.payment.amount), 0), waiting,
        held: myHeld.length ? myHeld[myHeld.length - 1] : null, asked, prepaid: c.status === "termine" && !!strandedOf(c, now),
        asks: moneyAsks(w, c, now),
      });
    }
  }
  for (const l of [late, toGet]) l.sort((x, y) => y.daysLate - x.daysLate || byName(x.client, y.client));
  forfaits.sort((x, y) => x.forfait.left - y.forfait.left || byName(x.client, y.client));
  rows.sort((x, y) => byName(x.client, y.client));

  const activeNow = clients.filter(c => activeNowOf(w, c));
  // Élèves actifs à la même date le mois dernier, vraiment : arrivés, pas encore partis, pas en pause ce jour-là.
  const activePrev = clients.filter(c => activeOn(w, c, prevTo, now)).length;
  // Suivis en pause aujourd'hui : pas comptés parmi les actifs (le chiffre le dit).
  const pausedNow = clients.filter(c => c.status === "en_pause" && !invitePending(w, c));
  held.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : byName(x.client, y.client)));
  const expected = dueMonth + forecast + overTotal;
  /** @type {MonthBar[]} */
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const m = addMonths(ym, -i);
    months.push({ ym: m, paid: paidByMonth.get(m) || 0, expected: i === 0 ? expected : 0 });
  }
  // Jauge des seuils : ce que le coach a encaissé cette année avant l'app (qu'il déclare), plus ce qui y est noté.
  // App utilisée et paiements notés avant le 1er janvier : l'année entière est ici, il n'y a rien « avant » à demander.
  const before = revenueBefore(w, year);
  const covered = !!firstYm && firstYm < `${year}-01` && usedBefore(w, `${year}-01-01`);
  const total = before + ytd;
  /** @type {ThresholdState[]} */
  const thresholds = THRESHOLDS.map(t => {
    const ratio = total / (t.amount * 100);
    return { ...t, ratio, near: ratio >= ALERT_RATIO && ratio < 1, passed: ratio >= 1 };
  });
  // Le meilleur mois depuis le début : dit seulement quand il y a au moins deux mois à dépasser, et qu'ils le sont tous.
  const past = [...paidByMonth].filter(([m, v]) => m < ym && v > 0).map(([, v]) => v), bestMonth = past.length >= 2 && paidMonth > Math.max(...past);
  return {
    today, ym, prevYm, from, to, prevFrom, prevTo, year, bestMonth,
    paidMonth, paidPrev, expected, lateTotal, overTotal,
    active: activeNow.length, activePrev, paused: pausedNow.length, held,
    sessions: sessionsDone(w, from, today), sessionsPrev: sessionsDone(w, prevFrom, prevTo), sessionsWithMe: sessionsDone(w, from, today, undefined, true),
    months, ytd, before, covered, total, thresholds, late, toGet, forfaits, rows, invites,
    // « Si tout ce qui est attendu est payé » : l'attendu du mois entier, retards compris (la phrase le dit).
    projection: projectionOf(paidByMonth, firstYm, ym, today, total, thresholds, expected),
  };
}

/** L'app servait-elle déjà avant ce jour (espace ouvert, ou journées d'élèves notées) ? Un vieux paiement noté après coup ne suffit pas. @param {World} w @param {string} key */
function usedBefore(w, key) {
  if (Number.isFinite(w.createdAt) && dayKey(w.createdAt, coachTzOf(w)) < key) return true;
  for (const id in w.days || {}) for (const k in w.days[id] || {}) if (k < key) return true;
  return false;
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
 * échéances connues, retards compris : « si tout ce qui est attendu est payé ») plutôt qu'un rythme : en décembre, la
 * fin d'année vaut l'encaissé plus l'attendu, jamais moins. Le rythme prend le relais pour les mois d'après. Les seuils
 * repartent de zéro au 1er janvier.
 * @param {Map<string, number>} paidByMonth centimes encaissés par mois @param {string} firstYm premier mois noté
 * @param {string} ym mois en cours @param {string} today @param {number} total centimes de l'année (avant + dans l'app)
 * @param {ThresholdState[]} thresholds @param {number} [pending] centimes attendus d'ici la fin du mois, retards compris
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
 * puis nom. Ce qui manque à une séance d'avance attend la séance : pas d'échéance (VC-02).
 * `opts.year` : année voulue (« 2026 » ; « tout » : toutes ; par défaut l'année en cours) ;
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
        day, due: paidOn || !beforeSession(p) ? p.date : "", paidOn, name: `${c.firstName || ""} ${c.lastName || ""}`.trim(), label: String(p.label || ""),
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
 * jamais par « : » ; un seul point à la fin (« l'arrivée de Julie M. »). Pour les textes de l'interface seulement (pas les messages
 * envoyés ni les liens). @param {string} s
 */
export const nb = s => oneDot(String(s)).replace(/ ([:;?!»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
