// @ts-check
/* Les mots de l'argent, côté coach : une phrase par geste, la même dans la fiche, Activité, la file et l'invitation, écrite
   d'après le calcul du moteur (payments.js, charges.js, forfait.js), jamais à côté. Pur : testé par node.
   En V1, rien ne passe d'un téléphone à l'autre : une séance faite sur le téléphone d'un élève invité n'arrive pas jusqu'au
   coach. Les phrases qui promettent un compte « tout seul » le disent (`countRule`, `demo`). */
import { cap, eur, plural, joinFr } from "../../lib/format.js";
import { fmtDM, fmtLong, fmtShort, isKey } from "../../lib/dates.js";
import { queNom } from "../../lib/elision.js";
import { linked } from "../../engine/reach.js";
import { absenceCharge, sessionCharge, forfaitUsage, forfaitUsedText, payFor, cents, duePaid, dueLeft, dueDayOf, nextAskedDue, monthsAhead, monthsText, paidAhead, moisOf, deMoisOf, endDot, correctionOf, onHold, removalOf, receivedOn, prepaidOf, unnotedOpen, todayUnnoted, uncountedSessions, moneyAsks, todayOf, deJour, apartOf, askedAhead, beforeSession, familyOf, missingIn, paidIn, paymentsOf, priceOf, waitingSessions, forfaitOf, packMoney, packOf, clientOf } from "../../engine/index.js";
import { isLate, daysLate } from "./activity-data.js";
import { heldRest } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Payment} Payment */
/** @typedef {import("../../engine/charges.js").DueItem} DueItem */
/** @typedef {NonNullable<ReturnType<typeof import("../../engine/charges.js").unasked>>} Unasked */
/** @typedef {NonNullable<ReturnType<typeof import("../../engine/charges.js").payPlan>>} PayPlan */
/** @typedef {ReturnType<typeof import("../../engine/forfait.js").renewPlan>} RenewPlan */

/** « lun. 28 déc. » sans coupure au milieu. @param {string} key */
const day = key => fmtShort(key).replace(/ /g, "\u00a0");
/** « 1 € reste », « 30 € restent ». @param {number} c centimes */
const remain = c => `${eur(c / 100)} ${c < 200 ? "reste" : "restent"}`;

/* ---------------- Formule : ce qui se compte tout seul (C04) ---------------- */

/**
 * Ce que devient une séance avec cette formule, d'après la règle du moteur (`countsAlone`) : à la séance, elle s'ajoute
 * « en attente » ; au forfait, elle se décompte. « » pour un abonnement. `days` : jours avec le coach d'un hybride, s'il en a
 * choisi ; `demo` : élève invité, dire qu'une séance faite sur un autre téléphone n'arrive pas ici, et quoi faire (« fiche » :
 * on y est déjà). @param {string|undefined} formula mensuel, forfait ou seance
 * @param {string|undefined} format distance, presentiel ou hybride @param {{ who?: string, days?: number[]|null, demo?: boolean|'fiche' }} [o]
 */
export function countRule(formula, format, o = {}) {
  if (formula !== "seance" && formula !== "forfait") return "";
  const unit = formula === "seance", does = unit ? "s'ajoute « en attente » dans Paiements" : "se décompte du forfait";
  const who = o.who || "ton élève", here = o.demo === "fiche";
  const far = (/** @type {string} */ what) => (o.demo ? ` En démo, une séance faite sur un autre téléphone n'arrive pas ici : ${what}.` : "");
  const both = `quand tu la notes ou quand ${who} la termine dans son app`;
  if (format === "presentiel") return `Chaque séance avec toi ${does}, ${both}.${far("note-la toi-même")}`;
  if (format === "hybride") {
    const rule = Array.isArray(o.days) && o.days.length ? `Chaque séance d'un jour avec toi ${does}, ${both}. Les séances faites sans toi ne comptent pas.`
      : `Chaque séance faite ${does}. Une fois les jours avec toi choisis dans sa fiche, seulement celles de ces jours-là.`;
    return `${rule}${far("note-la toi-même")}`;
  }
  return `Chaque séance ${queNom(who)} termine dans son app ${does}.${far(unit ? `ajoute alors son paiement ${here ? "à la main" : "depuis sa fiche"}` : `corrige alors le compte ${here ? "à la main" : "dans sa fiche"}, « Formule et tarif »`)}`;
}

/**
 * Démo : élève invité depuis cet espace (pas un de ses élèves de départ), dont l'app est sans doute sur un autre téléphone ; ses
 * séances n'arrivent pas ici. Dans un vrai suivi (`linked`), elles arrivent. @param {import("../../lib/types.js").World} w @param {Client} c
 */
export const invitedHere = (w, c) => !linked(w) && !!c.invite && c.invite.sentAt >= w.createdAt;

/* ---------------- Prochaine échéance ---------------- */

/** « le 20 de chaque mois », « le 1er de chaque mois », « le 31 de chaque mois (ou son dernier jour) ». @param {number} d */
export const everyMonth = d => `le ${d === 1 ? "1er" : d} de chaque mois${d >= 29 ? " (ou son dernier jour)" : ""}`;
/** Les mois d'avance d'un élève qui n'a pas commencé (pas encore de date, donc pas de nom) : « Ses 2 premiers mois sont déjà payés, le 3e en partie : il reste 100 € à payer. » @param {import("../../engine/months.js").MonthPaid[]} list plusieurs */
function firstMonths(list) {
  const n = list.findIndex(m => m.left > 0), full = n < 0 ? list.length : n, left = list.reduce((s, m) => s + m.left, 0);
  const done = !full ? "" : full === 1 ? "Son premier mois est déjà payé" : `Ses ${full} premiers mois sont déjà payés`;
  return left ? `${done ? `${done}, le ${full + 1}e en partie` : "Ses premiers mois sont payés en partie"} : il reste ${eur(left / 100)} à payer.` : `${done} : rien ne sera demandé avant le ${full + 1}e.`;
}
/**
 * Prochaine échéance d'un élève, sur sa fiche (la même qu'Activité) : « Prochaine échéance : lun. 28 déc., puis le 28 de
 * chaque mois. » Payée d'avance, rien ne sera demandé ce jour-là : la suivante est annoncée (« Celle du 28 déc. est déjà
 * payée. »), et ce qui en reste dû aussi, mois par mois (`monthsText`, V5C-02). `waiting` : invitation pas encore ouverte, l'échéance
 * tombe le jour où l'élève commence (ou à la date prévue, si elle est plus tard). « » sans échéance (à la séance, sans tarif).
 * @param {Client} client @param {string} today @param {boolean} [waiting]
 */
export function nextDueText(client, today, waiting = false) {
  const b = client.billing;
  const next = b && b.price > 0 && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : "";
  if (!next || (b.formula !== "mensuel" && b.formula !== "forfait")) return "";
  const arrival = `le jour où ${client.firstName || "ton élève"} commence`, one = b.formula === "forfait";
  const paid = duePaid(client, next), left = paid ? dueLeft(client, next) / 100 : 0, months = one ? [] : monthsAhead(client);
  if (waiting && months.length > 1) return firstMonths(months);
  if (one || waiting) {
    const name = one ? "Forfait" : "Première échéance", agree = one ? "payé" : "payée";
    const on = waiting ? arrival : `le ${day(next)}`;
    const text = left ? `${name} ${agree} en partie : ${eur(left)} à payer ${on}` : paid ? `${name} déjà ${agree} : rien ne sera demandé ${on}`
      : `${one ? "Paiement du forfait" : name} : ${!waiting ? day(next) : next > today ? `${day(next)}, ou ${arrival} si c'est plus tard` : arrival}`;
    return `${endDot(text)}${!one ? " Puis chaque mois." : paid ? "" : " Il s'ajoute « en attente » ce jour-là."}`;
  }
  return [`Prochaine échéance : ${day(nextAskedDue(client) || next)}, puis ${everyMonth(dueDayOf(b))}.`, monthsText(months)].filter(Boolean).join(" ");
}
/**
 * « Formule et tarif », sous « Prochaine échéance » : ce qui sera demandé une fois la feuille enregistrée, lu sur l'élève tel qu'elle le
 * laissera (`after`), donc comme sa fiche le dira (V5C-03). « Le lundi 28 décembre, puis le 28 de chaque mois : à chaque échéance, le
 * paiement s'ajoute « en attente ». » Des mois déjà payés : « Le lundi 28 décembre, déjà payé d'avance. Il reste 100 € à payer pour
 * février ; janvier est déjà payé. Ensuite, un paiement est demandé le dimanche 28 mars, puis le 28 de chaque mois. »
 * @param {Client} after @param {string} due la date choisie @param {string} today @param {{ held?: boolean, last?: string|null, waiting?: boolean }} [o]
 *   `held` : suspendue par la pause ; `last` : dernier mois déjà noté, de retour au mensuel (« » : c'est l'échéance d'avant) ;
 *   `waiting` : invitation pas encore ouverte, l'échéance tombe à l'arrivée (la phrase de la fiche)
 */
export function dueHint(after, due, today, { held = false, last = null, waiting = false } = {}) {
  if (waiting) return nextDueText(after, today, true);
  const when = due === today ? "Aujourd'hui" : `Le ${fmtLong(due)}`, every = everyMonth(Number(due.slice(8, 10))), asked = nextAskedDue(after);
  const months = monthsAhead(after), here = months.find(m => m.key === due) || { paid: duePaid(after, due), left: dueLeft(after, due) }, left = here.left / 100, others = monthsText(months.filter(m => m.key !== due));
  const kept = !others && paidAhead(after).length ? "Son paiement d'avance comptera pour la première après la pause." : "";
  if (!here.paid) return [`${when}, puis ${every} : à chaque échéance, le paiement s'ajoute « en attente ».`, held ? `Suivi en pause : celle-là n'est pas demandée, sauf si tu le reprends avant.${kept ? ` ${kept}` : ""}` : "",
    last === "" ? "C'est son échéance d'avant." : last && last < due ? `L'abonnement ${deMoisOf(last)} est déjà noté.` : "", others].filter(Boolean).join(" ");
  return [`${when}, ${left ? "payé en partie" : "déjà payé"}${due === today ? "" : " d'avance"}${left && !(held && others) ? ` : il reste ${eur(left)} à payer` : ""}.`, held ? "Suivi en pause : ce paiement comptera pour la première échéance d'après." : "", others,
    asked ? `Ensuite, un paiement est demandé le ${fmtLong(asked)}, puis ${every}.` : ""].filter(Boolean).join(" ");
}
/**
 * La même chose dans le message, une fois enregistré : « échéance le 28 déc. », « prochaine échéance le 28 mars », « première échéance à
 * son arrivée ». @param {Client} after @param {string} due @param {string} today @param {boolean} [waiting] invitation pas encore ouverte
 */
export function dueSaid(after, due, today, waiting = false) {
  if (waiting) return duePaid(after, due) && !dueLeft(after, due) ? "première échéance déjà payée" : `première échéance à son arrivée${due > today ? `, pas avant le ${fmtDM(due)}` : ""}`;
  const asked = nextAskedDue(after), open = due === today && dueLeft(after, due) > 0;
  return open ? "échéance aujourd'hui" : asked && asked !== due ? `prochaine échéance le ${fmtDM(asked)}` : `échéance le ${fmtDM(due)}`;
}

/**
 * Ce que la reprise d'un suivi demande tout de suite, dit dans son message (VC-10) : « Son échéance d'aujourd'hui (150 €) est
 * demandée. » ; ce qui en manquait, si elle était payée en partie ; le paiement du forfait qui attendait la reprise ; "" sinon.
 * @param {Client} before @param {Client|null} after @param {string} today
 */
export function resumeAskText(before, after, today) {
  const off = heldRest(before), had = new Set(paymentsOf(before).filter(p => !(off(p) && p.date <= today)).map(p => p.id));
  const list = paymentsOf(after).filter(p => !had.has(p.id) && p.status !== "paye"), p = list[0];
  if (!p) return "";
  const sum = eur(list.reduce((n, x) => n + cents(x.amount), 0) / 100);
  if (list.length === 1 && p.kind === "abonnement" && p.of === today) return p.restOf ? `Le reste de son échéance d'aujourd'hui (${sum}) est demandé.` : `Son échéance d'aujourd'hui (${sum}) est demandée.`;
  return list.length === 1 && p.kind === "forfait" ? `Le paiement de son forfait (${sum}) est demandé.` : `${sum} sont demandés : ${joinFr(list.map(x => x.label))}.`;
}

/* ---------------- Choisir ce qu'on paie (C05) ---------------- */

/**
 * Une chose à payer, sous son nom, en une ligne : « En retard de 12 jours (9 déc.) », « En attente, échéance du 5 janv. »,
 * « D'avance, échéance du 28 déc. ». `waiting` : invitation pas encore ouverte (l'échéance tombe à l'arrivée) ; `unit` : prix
 * d'une séance du forfait. @param {DueItem} it @param {string} today @param {{ waiting?: boolean, unit?: number }} [o]
 */
export function dueSub(it, today, o = {}) {
  if (it.ahead && it.kind === "seance" && it.paid) return `${eur(it.paid / 100)} déjà payés d'avance`;
  if (it.ahead && it.payment) return "Demandée d'avance, pas encore payée";
  if (it.payment && o.waiting && it.payment.restOf && it.of) return "À payer à son arrivée";
  if (it.payment) return isLate(it.payment, today) ? `En retard de ${plural(daysLate(it.payment, today), "jour")} (${fmtDM(it.date)})` : `En attente, échéance du ${fmtDM(it.date)}`;
  if (it.missed) return `Commencé le ${fmtDM(it.date)}, sans paiement`;
  if (it.kind === "au_dela") return `${o.unit ? `${eur(o.unit)} la séance, ` : ""}au prix du forfait`;
  if (it.kind === "seance") return "D'avance : elle ne sera pas redemandée";
  return o.waiting ? "D'avance : rien de plus à son arrivée" : `D'avance, échéance du ${fmtDM(it.date)}`;
}
/* ---------------- Le prix arrive après l'élève (RC1-01) ---------------- */

/** Numéro d'un mois, pour savoir si deux se suivent. @param {string} k */
const monthNo = k => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7));
/**
 * Ce qui a commencé sans prix, nommé pour demander si c'est à payer : « Le mois en cours (depuis le 11 janv.) », « Ses 3 mois depuis le
 * 11 nov. », « Son forfait (depuis le 11 janv.) », « Ses 2 séances depuis le 13 janv. ». @param {Unasked} u @param {string} [next] sa prochaine échéance
 */
export function lateName(u, next = "") {
  const list = u.items, n = list.length, on = fmtDM(list[0].date), last = list[n - 1].date;
  if (u.kind === "forfait") return `Son forfait (depuis le ${on})`;
  if (u.kind === "seance") return n > 1 ? `Ses ${n} séances depuis le ${on}` : `Sa séance du ${on}`;
  if (n === 1) return isKey(next) && monthNo(next) - monthNo(last) > 1 ? `Son mois commencé le ${on}` : `Le mois en cours (depuis le ${on})`;
  return list.every((x, i) => !i || monthNo(x.date) - monthNo(list[i - 1].date) === 1) ? `Ses ${n} mois depuis le ${on}` : `${n} mois sans paiement depuis le ${on}`;
}
/** Ce que donnera la réponse, sous les trois choix. @param {Unasked} u @param {'en_attente'|'paye'|'offert'} as @param {number} price @param {boolean} [today] une échéance est aussi demandée aujourd'hui */
export function lateHint(u, as, price, today = false) {
  const n = u.items.length, on = u.items[0].date;
  if (as === "offert") return "Rien n'est demandé.";
  if (as === "paye") return n > 1 ? `${eur(price * n)} notés payés, ${u.kind === "seance" ? "chacune à son jour" : "chacun à son échéance"}.` : `Noté payé le ${fmtDM(on)}.`;
  return `${n > 1 ? `${n} paiements de ${eur(price)}` : eur(price)} en attente${today ? ", en plus de l'échéance d'aujourd'hui" : ""}.`;
}
/** La même chose, une fois enregistré, à la suite du message. @param {Unasked} u @param {'en_attente'|'paye'|'offert'} as @param {number} price */
export const lateSaid = (u, as, price) => (as === "offert" ? "" : ` ${eur(price * u.items.length)} ${as === "paye" ? "notés payés" : "en attente"} pour ${u.kind === "forfait" ? "son forfait" : u.kind === "seance" ? (u.items.length > 1 ? `ses ${u.items.length} séances` : "sa séance") : joinFr(u.items.map(x => moisOf(x.date)))}.`);

/**
 * Une séance d'avance, ou ce qui en manque, par son rang (`nth`) : « Sa prochaine séance avec toi », « Le reste de sa prochaine
 * séance », « La séance d'après », « Une séance de plus » (VC-02). `here` : elle est prévue aujourd'hui ; `waiting` : l'élève n'a pas
 * commencé ; `withMe` : en présentiel. @param {DueItem} it @param {{ here?: boolean, waiting?: boolean, withMe?: boolean }} [o]
 */
export function aheadName(it, o = {}) {
  const nth = it.nth || 0, rest = !!it.paid;
  const name = nth === 1 ? "la séance d'après" : nth ? (rest || it.payment ? `sa ${nth + 1}e séance à venir` : "une séance de plus")
    : o.here ? "la séance d'aujourd'hui" : `sa ${o.waiting ? "première" : "prochaine"} séance${o.withMe && !rest ? " avec toi" : ""}`;
  return cap(rest ? `le reste de ${name}` : name);
}
/**
 * Avec quelle séance ce qui est demandé d'avance sera dû : « avec sa prochaine séance », « avec la séance d'après ». Suivi terminé,
 * ou autre formule : plus aucune ne le prendra. @param {Client} client @param {Payment} p en attente, `beforeSession`
 */
export function aheadWhen(client, p) {
  if (client.status === "termine" || client.billing.formula !== "seance") return "pour une séance pas encore faite";
  const n = waitingSessions(client).findIndex(g => g.some(q => q.id === p.id));
  return n > 1 ? `avec sa ${n + 1}e séance à venir` : n === 1 ? "avec la séance d'après" : "avec sa prochaine séance";
}
/**
 * Séances payées d'avance, regroupées à la fin : « Séance du 18 déc. et 2 séances d'avance ».
 * @param {DueItem[]} items @param {(x: DueItem) => string} name @returns {string[]}
 */
function named(items, name) {
  const early = items.filter(x => x.ahead && x.kind === "seance"), rests = early.filter(x => x.paid).length, whole = early.length - rests;
  return [...items.filter(x => !early.includes(x)).map(name), ...(rests ? [`le reste ${rests > 1 ? `de ${rests} séances` : "d'une séance"} d'avance`] : []), ...(whole ? [`${plural(whole, "séance")} d'avance`] : [])];
}
/** Que des abonnements, chacun de son mois ? @param {DueItem[]} items */
const monthsOnly = items => items.length > 1 && items.length <= 6 && items.every(x => x.kind === "abonnement" && isKey(x.of));
/** « de janvier et février », « d'avril et mai ». @param {DueItem[]} items */
const ofMonths = items => joinFr([...new Set(items.map((x, i) => (i ? moisOf : deMoisOf)(/** @type {string} */ (x.of))))]);
/** Les noms de plusieurs choses à payer : « Abonnements de janvier et février », « Séance du 23 déc. et Abonnement de janvier ». @param {DueItem[]} items */
export function dueNames(items) {
  if (monthsOnly(items)) return `Abonnements ${ofMonths(items)}`;
  const l = named(items, x => x.label);
  return l.length <= 3 ? joinFr(l) : `${l.slice(0, 2).join(", ")} et ${l.length - 2} autres`;
}
/** Après « pour » : « les abonnements de janvier et février », « « Séance du 23 déc. » et « Abonnement de janvier » ». @param {DueItem[]} items */
const forNames = items => { const l = named(items, x => `« ${x.label} »`); return monthsOnly(items) ? `les abonnements ${ofMonths(items)}` : l.length <= 3 ? joinFr(l) : `${items.length} paiements`; };
/** Ce que paie le surplus : « Abonnement de février, d'avance » ; `waiting` (pas encore de mois à nommer) : « 2 mois de plus, d'avance ». @param {DueItem[]} next @param {boolean} [waiting] */
export const spillNames = (next, waiting) => (next.every(x => x.kind === "seance") ? cap(dueNames(next)) : waiting && next.every(x => x.ahead) ? `${next.length} mois de plus, d'avance` : `${dueNames(next)}${next.every(x => x.ahead && !x.missed) ? ", d'avance" : ""}`);
/** Le surplus paie-t-il exactement ce qui suit (deux mois d'un coup) ? Alors on le propose coché. @param {PayPlan} plan */
export const spillsExactly = plan => plan.next.length > 0 && plan.next.reduce((n, x) => n + x.cents, 0) === plan.over;

/**
 * Montant plus petit que ce qui est dû : ce que devient ce qui manque, avant de valider. Gardé (par défaut) : « En attente,
 * échéance du 9 déc. » ; sinon : « Soldé : les 50 € ne seront plus demandés. » Court : une rangée de la feuille.
 * @param {PayPlan} plan @param {boolean} keep @param {boolean} [waiting] invitation pas encore ouverte
 */
export function shortText(plan, keep, waiting = false) {
  const sum = eur(plan.short / 100), last = plan.lines[plan.lines.length - 1].item;
  if (plan.picked > 1) return `Du plus ancien au plus récent : il restera ${sum} à payer.`;
  if (!keep) return `Soldé : les ${sum} ne seront plus demandés.`;
  if (last.ahead && !last.missed) return last.kind === "seance" ? "Demandé quand sa séance sera notée." : waiting ? "Demandé à son arrivée." : endDot(`Demandé à l'échéance du ${fmtDM(last.date)}`);
  return last.payment || last.missed ? endDot(`En attente, échéance du ${fmtDM(last.date)}`) : "En attente, et le forfait est complété.";
}

/**
 * Message après un encaissement : le montant, le jour et le mode, puis ce qu'il reste à payer ou ce qui est réglé d'avance.
 * « 100 € de Tom : payé aujourd'hui en espèces. 50 € restent à payer. »
 * @param {{ who: string, amount: number, when: string, how?: string, plan: PayPlan, keep: boolean, first?: string, waiting?: boolean }} o
 *   `who` : « de Tom » ; `waiting` : `first` n'a pas encore commencé (sa première échéance tombe à son arrivée)
 */
export function takenText({ who, amount, when, how = "", plan, keep, first = "ton élève", waiting }) {
  const head = `${eur(amount)} ${who} : payé ${when}${how ? ` ${how}` : ""}`;
  const last = plan.lines[plan.lines.length - 1].item;
  const left = plan.picked > 1 ? plan.short : keep ? plan.lines.reduce((n, l) => n + l.rest, 0) : 0;
  const remains = left ? ` ${eur(left / 100)} ${left < 200 ? "reste" : "restent"} à payer` : "";
  if (plan.lines.length > 1) return `${endDot(`${head}, ${waiting ? `d'avance, pour ${plan.lines.length} mois` : `pour ${forNames(plan.lines.map(l => l.item))}`}`)}${remains ? `${remains}.` : ""}`;
  if (last.ahead && last.kind === "seance") {
    const name = aheadName({ ...last, paid: 0 }, { waiting });
    return `${endDot(`${head}, pour ${name[0].toLowerCase()}${name.slice(1)}`)}${remains ? `${remains} quand elle sera notée.` : last.paid ? " Elle est payée en entier." : " Elle ne sera pas redemandée."}`;
  }
  if (last.ahead && !last.missed) {
    const day = waiting ? `le jour où ${first} commence` : "ce jour-là";
    const what = waiting ? `${head}, d'avance` : `${head}, pour l'échéance du ${fmtDM(last.date)}`;
    return `${endDot(what)}${remains ? `${remains} ${day}.` : ` Rien de plus ne sera demandé ${day}.`}`;
  }
  if (remains) return `${endDot(head)}${remains}.`;
  if (last.kind === "au_dela") return `${endDot(head)} Plus aucune séance au-delà du forfait n'est due.`;
  return endDot(head);
}

/* ---------------- Déplacer ou supprimer un paiement (C03) ---------------- */

/**
 * Échéance déplacée : le paiement règle toujours la même chose, et les suivantes seront demandées aussi. « » pour un paiement
 * à part. @param {Client} client @param {Payment} p
 */
export function movedText(client, p) {
  const f = payFor(client, p);
  return f.kind === "abonnement" && f.of ? ` C'est toujours l'abonnement ${deMoisOf(f.of)} : les mois suivants seront demandés aussi.` : "";
}
/**
 * Un paiement dont le coach corrige le montant (`n` centimes, payé) : ce que devient ce qui en restait à payer (RC-01), avant de
 * valider, d'après le calcul que suivra `editPayment`. `left` : ce qu'il restera à payer (centimes), avec la phrase de la rangée
 * « Garder 50 € à payer », gardé (`keep`) ou non (`drop`) ; `usual` : gardé d'office, sauf un paiement à part ; `note` : rien à
 * choisir, mais quelque chose à dire (« Tout est payé : les 30 € qui restaient ne sont plus demandés. »).
 * @param {Client} client @param {Payment} p @param {number} n @returns {{ left: number, usual: boolean, keep: string, drop: string, note: string }}
 */
export function correctionText(client, p, n) {
  const { was, left, cashed, keep, rests } = correctionOf(client, p, n), sum = eur(left / 100), open = p.status !== "paye";
  const when = beforeSession(p) ? endDot(`Demandé ${aheadWhen(client, p)}`) : !onHold(p) ? endDot(`En attente, échéance du ${fmtDM(rests[0] ? rests[0].date : p.date)}`) : p.kind === "abonnement" ? "Demandé avec la première échéance après la pause."
    : p.kept && client.billing.formula !== "seance" ? "Demandé seulement si la séance de ce jour-là est notée." : "Demandé quand sa prochaine séance sera notée.";
  // Le reste déjà encaissé à part : corriger le premier au montant entier le compterait deux fois.
  const twice = cashed && n > cents(p.amount) ? `Avec les ${eur(cashed / 100)} du reste, déjà payés à part, ça fera ${eur((n + cashed) / 100)}.` : "";
  return {
    left, usual: keep,
    keep: `${was && left !== was ? `Il en restait ${eur(was / 100)}. ` : ""}${when}`,
    drop: was || open ? `Soldé : les ${sum} ne seront plus demandés.` : "Sinon, seul le montant est corrigé.",
    note: [!left && was ? `Tout est payé : les ${eur(was / 100)} qui restaient ne sont plus demandés.` : "", twice].filter(Boolean).join(" "),
  };
}

/**
 * Un paiement remis « pas encore payé » (`n` centimes, échéance `date`) : ce que devient ce qui en restait à payer, avant de valider,
 * comme le fera `editPayment`. `whole` : le montant qu'il aura (centimes) ; `text` : la phrase, « » s'il n'y a rien à dire.
 * @param {Client} client @param {Payment} p payé @param {number} n @param {string} [date] @returns {{ whole: number, text: string }}
 */
export function unpaidText(client, p, n, date = p.date) {
  const { was, whole, left } = correctionOf(client, p, n), same = n === cents(p.amount) || n === whole, apart = same ? apartOf(client, p, date) : 0, all = same ? whole - apart : n;
  const once = p.kept ? (client.billing.formula !== "seance" ? "Rien n'est dû pour l'instant : s'il n'a pas été reçu, supprime-le plutôt." : "Rien n'est dû pour l'instant : il sera demandé avec sa prochaine séance.")
    : beforeSession(p) ? `Demandé ${aheadWhen(client, p)}, jamais en retard d'ici là.` : onHold(p) ? "Rien n'est dû pour l'instant. S'il n'a pas été reçu, supprime-le plutôt : remis en attente, il serait demandé quand même." : "";
  const rest = was - apart;
  if (same && !whole) return { whole: 0, text: "Tout est déjà payé sans lui : il s'en va, rien d'autre n'est demandé." };
  const joins = !rest ? "" : same ? `Les ${eur(rest / 100)} encore à payer le rejoignent : un seul paiement de ${eur(all / 100)}, comme avant.`
    : left ? `Il restera ${eur(left / 100)} à payer en plus : ${eur(whole / 100)} en tout, comme avant.` : `Les ${eur(rest / 100)} qui restaient ne sont plus demandés à part.`;
  return { whole: all, text: [joins, once].filter(Boolean).join(" ") };
}
/**
 * Montant à recevoir corrigé au-delà du tarif, ce qui en est déjà payé compris (VC-03) : « Avec les 30 € déjà payés, ça fait 85 € pour
 * une séance à 55 €. » Le coach peut le vouloir : c'est dit, pas refusé. « » sinon. @param {Client} client @param {Payment} p @param {number} n
 */
export function aboveText(client, p, n) {
  const kind = payFor(client, p).kind, price = priceOf(client.billing, kind), paid = paidIn(familyOf(client, p).filter(q => q.id !== p.id));
  if (!price || !paid || n + paid <= price || n <= cents(p.amount)) return "";
  return `Avec les ${eur(paid / 100)} déjà payés, ça fait ${eur((n + paid) / 100)} pour ${kind === "abonnement" ? "un mois" : kind === "forfait" ? "un forfait" : "une séance"} à ${eur(price / 100)}.`;
}

/** Compte du forfait, `n` séances du total en moins : « (13 sur 10) ». @param {Client} client @param {number} n */
const countWithout = (client, n) => { const u = forfaitUsage(client.billing); return u ? ` (${u.used} sur ${u.total - n})` : ""; };
/**
 * Ce que fait « Supprimer », avant de le faire (RC-02) : ce qui sort des revenus, et ce que devient la dette, d'après le calcul du
 * moteur (`removalOf`) que suivra `removePayment`. @param {Client} client @param {Payment} p
 */
export function deleteText(client, p) {
  const r = removalOf(client, p), undo = "Tu pourras annuler juste après.", out = "Il sort de tes revenus et de l'export";
  const whole = r.rest ? " en entier" : "";
  if (p.status !== "paye") return `${r.fate === "plus_tard" ? `Les ${eur(p.amount)} ne sont plus demandés d'avance : sa prochaine séance le sera une fois notée.` : `Les ${eur(p.amount)} ne seront plus demandés.`} ${undo}`;
  const debt = r.fate === "perdu" ? `, et les ${eur(p.amount)} ne seront plus demandés.${r.rest ? ` Les ${eur(r.rest)} encore à payer le restent.` : ""}`
    : r.fate === "au_dela" ? `. ${r.due > 1 ? `Ses ${r.due} séances` : "Sa séance"} au-delà du forfait ${r.due > 1 ? "redeviennent dues" : "redevient due"}${whole}${countWithout(client, r.count)}.`
    : r.fate === "plus_tard" ? `. ${p.kind === "seance" || p.kept ? "Sa prochaine séance" : r.on ? `L'échéance du ${fmtDM(r.on)}` : "La première échéance après la pause"} sera demandée${whole}.`
    : p.kept ? ". Rien n'est compté ce jour-là : rien d'autre ne sera demandé." : r.count ? `. Le forfait repasse à${countWithout(client, r.count).replace(/[()]/g, "")} : rien d'autre ne sera demandé.` : ".";
  return `${out}${debt} ${undo}`;
}
/**
 * « Pas encore payé », proposé avant « Supprimer » quand la dette partirait avec le paiement (RC-02). « » : rien à garder
 * (paiement à part, payé d'avance, déjà en attente). @param {Client} client @param {Payment} p @param {string} who prénom tel que le coach le lit
 */
export function keepDebtText(client, p, who) {
  const r = removalOf(client, p);
  if (p.status !== "paye" || (r.fate !== "perdu" && r.fate !== "au_dela")) return "";
  const { whole } = unpaidText(client, p, cents(p.amount));
  return !whole ? "" : endDot(whole > cents(p.amount) ? `Les ${eur(whole / 100)} redeviennent un seul paiement à recevoir ${who}` : `Les ${eur(whole / 100)} restent à recevoir ${who}`);
}
/** Message après « Supprimer » : ce qu'est devenue la dette. À lire AVANT le geste. @param {Client} client @param {Payment} p */
export function deletedText(client, p) {
  const r = removalOf(client, p), head = `Paiement de ${eur(p.amount)} supprimé`;
  return r.fate === "plus_tard" && p.status !== "paye" ? `${head} : sa prochaine séance sera demandée une fois notée.` : r.fate === "perdu" ? `${head} : il n'est plus demandé.` : r.fate === "au_dela" ? `${head} : ${plural(r.due, "séance")} au-delà du forfait, encore ${r.due > 1 ? "dues" : "due"}.`
    : r.fate === "plus_tard" ? `${head} : ${p.kind === "seance" || p.kept ? "sa prochaine séance" : "l'échéance"} sera demandée.` : `${head}.`;
}

/* ---------------- Renouveler (C02) ---------------- */

/** « 3 × 48 € », jamais coupé. @param {number} n @param {number} unit */
export const times = (n, unit) => `${n}\u00a0×\u00a0${eur(unit)}`;

/** Les séances au-delà du forfait, au renouvellement : trois choix, chacun avec ce qu'il donne. @param {(choice: 'deduire'|'facturer'|'offrir') => RenewPlan} planOf */
export function overOptions(planOf) {
  const d = planOf("deduire"), f = planOf("facturer"), many = d.over > 1;
  const them = many ? "Les" : "La";
  return [
    { value: /** @type {const} */ ("deduire"), label: `${them} déduire du nouveau forfait`,
      sub: d.beyond ? `Il démarre à ${d.used} sur ${d.total} : ${plural(d.beyond, "séance")} déjà au-delà. Rien de plus à payer.`
        : `Il démarre à ${d.used} sur ${d.total}, il en restera ${d.left}. Rien de plus à payer.` },
    ...(f.extra > 0 ? [{ value: /** @type {const} */ ("facturer"), label: `${them} facturer à part`,
      sub: `${eur(f.extra)} « en attente » en plus du forfait${many ? ` : ${times(f.over, f.unit)}, le prix d'une séance du forfait` : ", le prix d'une séance du forfait"}.` }] : []),
    { value: /** @type {const} */ ("offrir"), label: `${them} offrir`, sub: `${many ? "Elles ne sont" : "Elle n'est"} plus ${many ? "comptées ni demandées" : "comptée ni demandée"}.` },
  ];
}
/**
 * Ce que donnera le renouvellement, avant de valider : « Ça donnera : 3 séances décomptées sur 10, il en restera 7.
 * 450 € en attente. » Le même calcul que le moteur (`renewPlan`).
 * @param {RenewPlan} plan @param {{ price: number, pays: boolean, paid: boolean }} m
 */
export function renewText(plan, m) {
  const count = plan.used ? `${forfaitUsedText({ used: plan.used, total: plan.total })}${plan.beyond ? `, ${plural(plan.beyond, "séance")} déjà au-delà` : `, il en restera ${plan.left}`}` : `${plural(plan.total, "séance")} à faire`;
  const pay = m.pays ? `${eur(m.price)} ${m.paid ? "encaissés aujourd'hui" : "en attente"}` : "";
  const extra = plan.extra ? `${eur(plan.extra)} en attente pour ${plan.billed > 1 ? `les ${plan.billed} séances` : "la séance"} en plus` : "";
  const money = [pay, extra].filter(Boolean).join(", et ");
  return `Ça donnera : ${count}. ${money ? `${money[0].toUpperCase()}${money.slice(1)}.` : "Aucun paiement noté."}`;
}

/* ---------------- Changer de formule, et revenir (VC-09) ---------------- */

/** Où en est le forfait quitté : « 8 séances décomptées sur 10, déjà payé », « …, 480 € à payer ». « » : aucun. @param {Client} client */
export function packText(client) {
  const k = packOf(client), m = packMoney(client), price = k ? cents(k.price) : 0;
  if (!k) return "";
  const pay = m.owed ? `${eur(m.owed / 100)} à payer` : !m.noted ? "" : m.paid >= price ? "déjà payé" : m.paid ? `${eur(m.paid / 100)} payés sur ${eur(k.price)}` : "aucun paiement noté";
  return `${forfaitUsedText({ used: k.used, total: k.total, absences: (k.absences || []).length })}${pay ? `, ${pay}` : ""}`;
}
/**
 * « Reprendre son forfait », avant de valider, d'après le calcul que suivra le moteur : « Ça donnera : 9 séances décomptées sur 10, il
 * en restera 1. La séance faite depuis en fait partie : ses 55 € ne sont plus demandés. Rien n'est redemandé. »
 * @param {NonNullable<ReturnType<typeof import("../../engine/formule.js").resumePlan>>} p
 */
export function resumeText(p) {
  const u = forfaitUsage(p.after.billing) || { used: 0, total: 0, left: 0, over: 0, absences: 0 }, { sessions: s, absences: a } = p, n = s + a;
  const what = s && a ? `Ce qui a été fait depuis en fait partie (${plural(s, "séance")} et ${plural(a, "absence")})` : s ? (s > 1 ? `Les ${s} séances faites depuis en font partie` : "La séance faite depuis en fait partie") : a > 1 ? `Les ${a} absences notées depuis en font partie` : "L'absence notée depuis en fait partie";
  return [`Ça donnera : ${forfaitUsedText(u)}${u.over ? `, soit ${u.over} au-delà` : u.left ? `, il en restera ${u.left}` : ""}.`,
    n ? `${what}${p.dropped ? ` : ${n > 1 ? "leurs" : "ses"} ${eur(p.dropped / 100)} ne sont plus demandés` : ""}.` : "",
    p.paid ? `${plural(p.paid, "séance")} déjà ${p.paid > 1 ? "payées à part n'en sont pas décomptées" : "payée à part n'en est pas décomptée"}.` : "",
    p.open ? `${p.open > 1 ? `${p.open} séances n'y rentrent` : "1 séance n'y rentre"} plus : ${eur(p.openCents / 100)} restent à recevoir.` : "",
    p.month ? `${p.month > 1 ? `Les ${p.month} séances faites depuis sont comprises` : "La séance faite depuis est comprise"} dans son abonnement.` : "",
    p.asked && !p.owed ? `Les ${eur(p.asked / 100)} de son abonnement restent à recevoir.` : "",
    p.owed ? `Les ${eur(p.owed / 100)} encore à payer le restent, rien de plus n'est demandé.` : p.open || p.asked ? "Rien d'autre n'est demandé." : "Rien n'est redemandé."].filter(Boolean).join(" ");
}
/**
 * Ce qu'un changement de formule retire des paiements à recevoir (`gone`), et ce qu'il demande pour les séances faites depuis
 * (`asked`), en centimes : l'élève avant et après. @param {Client} before @param {Client|null} after
 */
export function moneyMoves(before, after) {
  const was = new Set(paymentsOf(before).map(p => p.id)), is = new Set(paymentsOf(after).map(p => p.id)), sum = (/** @type {Payment[]} */ l) => l.reduce((n, p) => n + cents(p.amount), 0);
  return { gone: after ? sum(paymentsOf(before).filter(p => !is.has(p.id))) : 0, asked: after ? sum(paymentsOf(after).filter(p => !was.has(p.id) && p.status !== "paye" && ["seance", "absence"].includes(payFor(after, p).kind))) : 0 };
}
/**
 * « Ne plus demander les 180 € » : la formule quittée était une erreur (`freshFormula`) : le titre de la rangée, et sa phrase, cochée
 * (`on`) ou non (`off`). `asked` : ce que les séances faites depuis coûteront, à la séance (centimes).
 * @param {NonNullable<ReturnType<typeof import("../../engine/formule.js").freshFormula>>} f @param {{ to: string, resume?: boolean, asked?: number }} o
 */
export function freshText(f, { to, resume = false, asked = 0 }) {
  const names = [...new Set(f.payments.map(p => p.label))], n = f.visits.length, them = n > 1 ? `Les ${n} séances faites depuis` : "La séance faite depuis", s = n > 1 ? "s" : "";
  const then = !n || resume ? "" : to === "seance" ? (asked ? `${them} ${n > 1 ? "seront demandées" : "sera demandée"} à part : ${eur(asked / 100)}.` : "")
    : to === "mensuel" ? `${them} ${n > 1 ? "sont comprises" : "est comprise"} dans son abonnement.` : `${them} ${n > 1 ? "ne sont pas décomptées" : "n'est pas décomptée"} : ajoute-${n > 1 ? "les" : "la"} au compte si besoin.`;
  if (!f.cents) return { title: `Facturer ${them[0].toLowerCase()}${them.slice(1)}`, on: then, off: `Sinon, ${n > 1 ? "elles ne sont" : "elle n'est"} pas facturée${s}.` };
  return { title: `Ne plus demander les ${eur(f.cents / 100)}`, on: `${names.length > 2 ? `${f.payments.length} paiements en attente` : joinFr(names)}, rien d'encaissé.${then ? ` ${then}` : ""}`, off: "Ils restent à recevoir." };
}

/* ---------------- Absence remise dans la file (C01) ---------------- */

/**
 * Message après « Remettre » une absence : ce qui est rendu, ou ce qui reste noté parce que c'est déjà encaissé. À lire AVANT
 * le geste (`client` tel qu'il est encore). « » : rien n'était compté.
 * @param {Client|null|undefined} client @param {string} date
 */
export function absenceBackText(client, date) {
  const ch = absenceCharge(client, date);
  if (!client || !ch) return "";
  if (ch.by === "paiement") {
    if (ch.cashed > 0 && ch.payments.some(p => p.ahead)) return `Remise dans la file : ses ${eur(ch.cashed)} payés d'avance comptent de nouveau pour sa prochaine séance${ch.left > 0 ? `, et les ${eur(ch.left)} encore à payer seront demandés avec elle` : ""}.`;
    if (ch.cashed > 0) return `Remise dans la file. ${keptText(client, ch.cashed, ch.payments.some(p => p.kept) ? 0 : ch.left, "depuis sa fiche")}`;
    return `Remise dans la file : les ${eur(ch.amount)} de la séance du ${fmtDM(date)} ne sont plus demandés.`;
  }
  const k = packOf(client), u = forfaitUsage(forfaitOf(client)); // forfait quitté, mais gardé : il la récupère (VC-09)
  if (ch.by === "avant" && !(k && (k.absences || []).includes(date))) return u ? `Remise dans la file : la séance du ${fmtDM(date)} est rendue, ${k ? "son forfait gardé" : "le forfait en cours"} passe à ${plural(u.total + 1, "séance")}.` : "Remise dans la file.";
  return u ? `Remise dans la file : la séance du ${fmtDM(date)} est rendue au forfait (${Math.max(0, u.used - 1)} sur ${u.total}).` : "Remise dans la file.";
}

/** Pareil pour une séance commencée par l'élève et pas terminée, facturée telle quelle (V5C-05). @param {Client|null|undefined} client @param {import("../../lib/types.js").SessionLog} log @param {string} date */
export function leftBackText(client, log, date) {
  const ch = client && sessionCharge(client, log, date), u = client && forfaitUsage(forfaitOf(client));
  if (!client || !ch) return "";
  if (ch.by !== "paiement") return u ? `Remise dans la file : la séance du ${fmtDM(date)} est rendue au forfait (${Math.max(0, u.used - 1)} sur ${u.total}).` : "Remise dans la file.";
  return ch.cashed ? `Remise dans la file. Les ${eur(ch.cashed)} déjà encaissés pour cette séance restent notés.` : `Remise dans la file : les ${eur(ch.amount)} de la séance du ${fmtDM(date)} ne sont plus demandés.`;
}

/* ---------------- Séance notée par le coach ---------------- */

/**
 * Ce que coûtera « Séance faite avec moi » ce jour-là, avant de valider : une séance de moins au forfait, un paiement à la
 * séance, ou rien de plus quand l'absence du même jour est déjà comptée (C01), la séance payée d'avance ou le jour même (RC-10).
 * Payée en partie : ce qu'il en reste à payer (RC-03). « » pour un abonnement.
 * @param {Client} client @param {string} date
 */
export function logCostText(client, date) {
  const b = client.billing || /** @type {any} */ ({});
  const ch = absenceCharge(client, date), u = forfaitUsage(b);
  if (ch && ch.by === "paiement") {
    return ch.paid ? (ch.left > 0 ? `${eur(ch.cashed)} déjà payés pour ce jour-là, ${remain(cents(ch.left))} à payer.` : `Déjà payée pour ce jour-là (${eur(ch.cashed)}) : rien de plus n'est demandé.`)
      : `Le paiement de ${eur(ch.amount)} de l'absence devient celui de la séance : rien de plus n'est demandé.`;
  }
  if (ch) return `Déjà décomptée du forfait avec l'absence de ce jour-là : rien de plus${u ? ` (${u.used} sur ${u.total})` : ""}.`;
  if (u) return `1 séance décomptée du forfait (${u.used + 1} sur ${u.total} après celle-ci)${u.used + 1 > u.total ? ` : ${plural(u.used + 1 - u.total, "séance")} au-delà, à régler` : ""}.`;
  const got = receivedText(client, date), wait = askedAhead(client, date);
  if (got) return got;
  if (wait) return `Ses ${eur(wait)} d'avance, encore à payer, deviennent ceux de cette séance.`;
  return b.formula === "seance" && b.price > 0 ? `Un paiement de ${eur(b.price)} est créé (séance à l'unité).` : "";
}

/**
 * Où en est l'argent d'une séance déjà notée, et le geste possible : « Son paiement de 50 € est en attente. » ; « Elle
 * n'est pas décomptée du forfait. » avec `act`, le bouton qui la compte. null : rien à dire (abonnement, pas de tarif).
 * @param {Client} client @param {import("../../lib/types.js").SessionLog} log @param {string} date
 * @returns {{ text: string, act: string }|null}
 */
export function sessionMoneyText(client, log, date) {
  const b = client.billing || /** @type {any} */ ({}), u = forfaitUsage(b);
  const ch = sessionCharge(client, log, date);
  if (ch && ch.by === "paiement") {
    const left = Math.round((ch.amount - ch.cashed) * 100) / 100;
    return { text: !ch.cashed ? `Son paiement de ${eur(ch.amount)} est en attente.` : left > 0 ? `${eur(ch.cashed)} payés, ${eur(left)} en attente.` : `Elle est payée (${eur(ch.cashed)}).`, act: "" };
  }
  if (ch) return { text: ch.by === "avant" ? "Elle est décomptée du forfait d'avant." : `Elle est décomptée du forfait${u ? ` (${u.used} sur ${u.total})` : ""}.`, act: "" };
  if (u) return { text: "Elle n'est pas décomptée du forfait.", act: `La décompter (${u.used + 1} sur ${u.total})` };
  const got = receivedText(client, date);
  if (got) return { text: `Elle n'est pas comptée. ${got}`, act: "La compter" };
  return b.formula === "seance" && b.price > 0 ? { text: "Elle n'est pas facturée.", act: `La facturer (${eur(b.price)})` } : null;
}
/**
 * À la séance : l'argent déjà reçu qui réglera la séance de ce jour-là, si le coach la compte (`receivedOn`, RC-10) : « 55 € déjà
 * payés d'avance : rien de plus n'est demandé. », « 30 € déjà reçus ce jour-là, 25 € restent à payer. » « » : rien de reçu.
 * @param {Client} client @param {string} date
 */
export function receivedText(client, date) {
  const got = receivedOn(client, date);
  return !got ? "" : `${eur(got.sum)} ${got.how}${got.left > 0 ? `, ${remain(cents(got.left))} à payer` : " : rien de plus n'est demandé"}.`;
}
/**
 * Plusieurs séances à compter, et de l'argent déjà reçu : il ne règle que la première que le coach compte.
 * @param {NonNullable<ReturnType<typeof receivedOn>>} got
 */
export const firstPaidText = got => `${eur(got.sum)} ${got.how} : ils régleront la première que tu comptes${got.left > 0 ? `, avec ${eur(got.left)} à payer` : ""}.`;
/**
 * Argent déjà encaissé pour une séance qui ne compte plus (retirée, absence remise dans la file, « Pas eu lieu ») : à la séance, il
 * règle la prochaine, avec ce qui manquait ; rendu, le coach le supprime lui-même.
 * @param {Client} client @param {number} cashed € encaissés @param {number} left € encore à payer @param {string} where « depuis sa fiche »
 */
export function keptText(client, cashed, left, where) {
  const unit = client.billing && client.billing.formula === "seance", rest = left > 0 ? (unit ? `, et les ${eur(left)} encore à payer seront demandés avec elle` : `. Les ${eur(left)} encore à payer ne sont plus demandés`) : "";
  return `Les ${eur(cashed)} déjà encaissés restent notés : ${unit ? `ils régleront sa prochaine séance${rest}. Si tu les rends` : "si tu les rends"}, supprime ce paiement ${where}${unit ? "" : rest}.`;
}
/**
 * À la séance, sur la fiche : « 2 séances payées d'avance (110 €) : elles ne seront pas redemandées. », celles retirées après avoir
 * été payées comprises. Payée en partie, une séance n'est jamais dite payée (V5C-02) : « 3 séances d'avance (140 €), dont 1 payée en
 * partie : 25 € restent à payer, demandés avec elle. » « » : aucune. @param {Client} client @param {number} now
 */
export function aheadText(client, now) {
  const p = prepaidOf(client, now), { n, cents: sum, part = 0 } = p ? p.sessions : { n: 0, cents: 0 };
  const miss = waitingSessions(client).filter(g => paidIn(g) > 0).reduce((t, g) => t + missingIn(g), 0), s = n > 1 ? "s" : "", got = eur(sum / 100);
  if (!n) return "";
  if (!part) return `${n} séance${s} payée${s} d'avance (${got}) : ${n > 1 ? "elles ne seront pas redemandées" : "elle ne sera pas redemandée"}.`;
  const what = part === n ? `${n} séance${s} payée${s} en partie d'avance (${got})` : `${n} séances d'avance (${got}), dont ${part} payée${part > 1 ? "s" : ""} en partie`;
  return `${what} : ${remain(miss)} à payer, ${miss < 200 ? "demandé" : "demandés"} avec ${part > 1 ? "elles" : "elle"}.`;
}

/* ---------------- Séances pas encore notées, avant une pause, la fin ou une autre formule (RC-08) ---------------- */

/**
 * Séances en présentiel pas encore notées : le titre, ce que ça change pour l'argent, et le premier jour à noter. Celle
 * d'aujourd'hui n'est demandée que si elle a eu lieu : la pause ou la fin commence aujourd'hui, demain elle ne serait plus
 * proposée. `change` : le coach change la formule ; la nouvelle vaudra pour ces séances-là aussi. null : rien n'attend.
 * @param {import("../../lib/types.js").World} w @param {Client} client @param {number} now @param {boolean} [change]
 * @returns {{ title: string, text: string, date: string, n: number }|null}
 */
export function unnotedNote(w, client, now, change = false) {
  const past = unnotedOpen(w, client, now), here = todayUnnoted(w, client, now), n = past.length, today = todayOf(client, now), b = client.billing;
  if (!n && !here) return null;
  const then = change ? "ensuite, elle suivra la nouvelle formule." : "ensuite, elle ne te sera plus proposée.";
  if (!n) return { title: "La séance d'aujourd'hui n'est pas notée", text: `Si elle a eu lieu, note-la d'abord : ${then}`, date: today, n };
  const open = past.filter(u => !absenceCharge(client, u.date)).length, many = open > 1;
  const money = !open || !b ? "" : b.formula === "forfait" ? `${many ? "Elles ne sont pas décomptées" : "Elle n'est pas décomptée"} du forfait. ` : b.formula === "seance" && b.price > 0 ? `${many ? "Elles ne sont pas facturées" : "Elle n'est pas facturée"} (${eur(b.price * open)}). ` : "";
  const wait = change ? `Note-${n > 1 ? "les" : "la"} d'abord : ${n > 1 ? "ensuite, elles suivront la nouvelle formule." : then}` : `Sans réponse, ${n > 1 ? "elles restent" : "elle reste"} à noter dans « Aujourd'hui ».`;
  return {
    title: n > 1 ? `${n} séances pas encore notées` : `Séance ${deJour(past[0].date, today)} pas encore notée`,
    text: `${n > 1 ? `${endDot(cap(joinFr(past.map(u => day(u.date)))))} ` : ""}${money}${wait}${here ? " Celle d'aujourd'hui n'est pas notée non plus : si elle a eu lieu, note-la aussi." : ""}`,
    date: past[0].date, n,
  };
}
/**
 * Dans le dossier : les séances avec le coach que personne n'a notées et que l'argent attend (V5C-01), avec le premier jour à noter.
 * Celles que l'élève a commencées se lisent juste dessous, « pas comptées ». Abonnement : null.
 * @param {import("../../lib/types.js").World} w @param {Client} client @param {number} now @returns {{ title: string, text: string, date: string, n: number }|null}
 */
export function unsaidNote(w, client, now) {
  const b = client.billing, f = !!b && b.formula === "forfait", list = moneyAsks(w, client, now).days, n = list.length, many = n > 1;
  return !n ? null : { title: many ? `${n} séances avec toi à noter` : `Séance ${deJour(list[0].date, todayOf(client, now))} à noter`,
    text: `${many ? `${endDot(cap(joinFr(list.map(u => day(u.date)))))} Elles ne sont` : "Elle n'est"} pas ${f ? `${many ? "décomptées" : "décomptée"} du forfait` : `${many ? "facturées" : "facturée"} (${eur(b.price * n)})`}. Pas eu lieu ? Dis-le dans « Aujourd'hui ».`, date: list[0].date, n };
}
/** Séances faites que rien n'a comptées, celles que `unnotedNote` demande déjà de noter mises à part : dites une seule fois. @param {import("../../lib/types.js").World} w @param {Client} client @param {number} now */
export const uncountedAlone = (w, client, now) => uncountedList(w, client, now).length;
/** @param {import("../../lib/types.js").World} w @param {Client} client @param {number} now */
function uncountedList(w, client, now) {
  const asked = new Set(unnotedOpen(w, client, now).map(u => u.left && u.left.id));
  return uncountedSessions(w, client, todayOf(client, now)).filter(x => !asked.has(x.log.id));
}
/**
 * Formule prise par erreur, puis quittée : seulement celles que la suivante ferait vraiment oublier (voisin de V5C-03). L'abonnement
 * retrouvé les comprend déjà ; à la séance ou au forfait, elles sont comptées, ou demandées encore. `n` : le monde d'après, essayé
 * d'avance ; null : rien à enregistrer. @param {import("../../lib/types.js").World} w @param {Client} client @param {number} now @param {import("../../lib/types.js").World|null} n
 */
export function uncountedLost(w, client, now, n) {
  const c = n && clientOf(n, client.id), b = c && c.billing;
  if (!c || !b) return 0;
  const still = new Set(uncountedSessions(n, c, todayOf(c, now)).map(x => x.log.id));
  return uncountedList(w, client, now).filter(x => (b.formula === "mensuel" ? !(isKey(b.start) && b.start <= x.date) : !still.has(x.log.id) && !sessionCharge(c, x.log, x.date))).length;
}
/** Après la pause ou la fin : ce qui attend toujours, à la suite du message. @param {ReturnType<typeof unnotedNote>} note */
export const stillUnnoted = note => (note && note.n ? ` ${note.n > 1 ? `${note.n} séances restent` : "Une séance reste"} à noter dans « Aujourd'hui ».` : "");
/** Séances faites que rien n'a comptées, avant un geste qui les ferait oublier. @param {number} n */
export const uncountedNote = n => (n ? `${plural(n, "séance pas comptée", "séances pas comptées")} : à toi de voir d'abord, dans « Formule et paiements », sur sa fiche.` : "");

/** « Séance A, arrêtée en route (mer. 23 déc.) », « Séance A, pas terminée (ven. 25 déc.) ». @param {{ date: string, log: import("../../lib/types.js").SessionLog }} x */
export const uncountedName = x => `${x.log.name || "Séance"}${x.log.status === "abandonnee" ? ", arrêtée en route" : x.log.status === "en_cours" ? ", pas terminée" : ""} (${day(x.date)})`;
