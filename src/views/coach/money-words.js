// @ts-check
/* Les mots de l'argent, côté coach : une phrase par geste, la même dans la fiche, Activité, la file et l'invitation, écrite
   d'après le calcul du moteur (payments.js, charges.js, forfait.js), jamais à côté. Pur : testé par node.
   En V1, rien ne passe d'un téléphone à l'autre : une séance faite sur le téléphone d'un élève invité n'arrive pas jusqu'au
   coach. Les phrases qui promettent un compte « tout seul » le disent (`countRule`, `demo`). */
import { eur, plural, joinFr } from "../../lib/format.js";
import { fmtDM, fmtShort, isKey } from "../../lib/dates.js";
import { absenceCharge, sessionCharge, forfaitUsage, forfaitUsedText, payFor, paymentsOf, cents, duePaid, dueLeft, dueDayOf, nextAskedDue, moisOf, endDot } from "../../engine/index.js";
import { isLate, daysLate } from "./activity-data.js";

/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Payment} Payment */
/** @typedef {import("../../engine/charges.js").DueItem} DueItem */
/** @typedef {NonNullable<ReturnType<typeof import("../../engine/charges.js").payPlan>>} PayPlan */
/** @typedef {ReturnType<typeof import("../../engine/forfait.js").renewPlan>} RenewPlan */

/** « lun. 28 déc. » sans coupure au milieu. @param {string} key */
const day = key => fmtShort(key).replace(/ /g, "\u00a0");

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
  const unit = formula === "seance", does = unit ? "s'ajoute « en attente » dans Activité" : "se décompte du forfait";
  const who = o.who || "ton élève", here = o.demo === "fiche";
  const far = (/** @type {string} */ what) => (o.demo ? ` En démo, une séance faite sur un autre téléphone n'arrive pas ici : ${what}.` : "");
  const both = `quand tu la notes ou quand ${who} la termine dans son app`;
  if (format === "presentiel") return `Chaque séance avec toi ${does}, ${both}.${far("note-la toi-même")}`;
  if (format === "hybride") {
    const rule = Array.isArray(o.days) && o.days.length ? `Chaque séance d'un jour avec toi ${does}, ${both}. Les séances faites sans toi ne comptent pas.`
      : `Chaque séance faite ${does}. Une fois les jours avec toi choisis dans sa fiche, seulement celles de ces jours-là.`;
    return `${rule}${far("note-la toi-même")}`;
  }
  return `Chaque séance que ${who} termine dans son app ${does}.${far(unit ? `ajoute alors son paiement ${here ? "à la main" : "depuis sa fiche"}` : `corrige alors le compte ${here ? "à la main" : "dans sa fiche"}, « Formule et tarif »`)}`;
}

/**
 * Élève invité depuis cet espace (pas un élève de la démo, arrivé avant elle) : son app est sans doute sur un autre
 * téléphone, ses séances n'arrivent pas ici. @param {import("../../lib/types.js").World} w @param {Client} c
 */
export const invitedHere = (w, c) => !!c.invite && c.invite.sentAt >= w.createdAt;

/* ---------------- Prochaine échéance ---------------- */

/** « le 20 de chaque mois », « le 1er de chaque mois », « le 31 de chaque mois (ou son dernier jour) ». @param {number} d */
export const everyMonth = d => `le ${d === 1 ? "1er" : d} de chaque mois${d >= 29 ? " (ou son dernier jour)" : ""}`;
/** Mois entre deux échéances. @param {string} a @param {string} b */
const monthsApart = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
/**
 * Prochaine échéance d'un élève, sur sa fiche (la même qu'Activité) : « Prochaine échéance : lun. 28 déc., puis le 28 de
 * chaque mois. » Payée d'avance, rien ne sera demandé ce jour-là : la suivante est annoncée (« Celle du 28 déc. est déjà
 * payée. »), et ce qui en reste dû aussi. `waiting` : invitation pas encore ouverte, l'échéance tombe le jour où l'élève
 * commence (ou à la date prévue, si elle est plus tard). « » sans échéance (à la séance, sans tarif).
 * @param {Client} client @param {string} today @param {boolean} [waiting]
 */
export function nextDueText(client, today, waiting = false) {
  const b = client.billing;
  const next = b && b.price > 0 && isKey(b.nextDue) ? /** @type {string} */ (b.nextDue) : "";
  if (!next || (b.formula !== "mensuel" && b.formula !== "forfait")) return "";
  const arrival = `le jour où ${client.firstName || "ton élève"} commence`, one = b.formula === "forfait";
  const paid = duePaid(client, next), left = paid ? dueLeft(client, next) / 100 : 0;
  if (one || waiting) {
    const name = one ? "Forfait" : "Première échéance", agree = one ? "payé" : "payée";
    const on = waiting ? arrival : `le ${day(next)}`;
    const text = left ? `${name} ${agree} en partie : ${eur(left)} à payer ${on}` : paid ? `${name} déjà ${agree} : rien ne sera demandé ${on}`
      : `${one ? "Paiement du forfait" : name} : ${!waiting ? day(next) : next > today ? `${day(next)}, ou ${arrival} si c'est plus tard` : arrival}`;
    return `${endDot(text)}${!one ? " Puis chaque mois." : paid ? "" : " Il s'ajoute « en attente » ce jour-là."}`;
  }
  const asked = nextAskedDue(client) || next, before = monthsApart(next, asked);
  const head = `Prochaine échéance : ${day(asked)}, puis ${everyMonth(dueDayOf(b))}.`;
  if (asked === next) return head;
  return `${head} ${left ? `Celle du ${fmtDM(next)} est payée en partie : il reste ${eur(left)} à payer.` : before > 1 ? "Celles d'avant sont déjà payées." : `Celle du ${fmtDM(next)} est déjà payée.`}`;
}

/* ---------------- Choisir ce qu'on paie (C05) ---------------- */

/**
 * Une chose à payer, sous son nom, en une ligne : « En retard de 12 jours (9 déc.) », « En attente, échéance du 5 janv. »,
 * « D'avance, échéance du 28 déc. ». `waiting` : invitation pas encore ouverte (l'échéance tombe à l'arrivée) ; `unit` : prix
 * d'une séance du forfait. @param {DueItem} it @param {string} today @param {{ waiting?: boolean, unit?: number }} [o]
 */
export function dueSub(it, today, o = {}) {
  if (it.payment && o.waiting && it.payment.restOf && it.of) return "À payer à son arrivée";
  if (it.payment) return isLate(it.payment, today) ? `En retard de ${plural(daysLate(it.payment, today), "jour")} (${fmtDM(it.date)})` : `En attente, échéance du ${fmtDM(it.date)}`;
  if (it.kind === "au_dela") return `${o.unit ? `${eur(o.unit)} la séance, ` : ""}au prix du forfait`;
  return o.waiting ? "D'avance : rien de plus à son arrivée" : `D'avance, échéance du ${fmtDM(it.date)}`;
}
/** Que des abonnements, chacun de son mois ? @param {DueItem[]} items */
const monthsOnly = items => items.length > 1 && items.length <= 6 && items.every(x => x.kind === "abonnement" && isKey(x.of));
/** @param {DueItem[]} items */
const months = items => joinFr([...new Set(items.map(x => moisOf(/** @type {string} */ (x.of))))]);
/** Les noms de plusieurs choses à payer : « Abonnements de janvier et février », « Séance du 23 déc. et Abonnement de janvier ». @param {DueItem[]} items */
export function dueNames(items) {
  if (monthsOnly(items)) return `Abonnements de ${months(items)}`;
  return items.length <= 3 ? joinFr(items.map(x => x.label)) : `${items.slice(0, 2).map(x => x.label).join(", ")} et ${items.length - 2} autres`;
}
/** Après « pour » : « les abonnements de janvier et février », « « Séance du 23 déc. » et « Abonnement de janvier » ». @param {DueItem[]} items */
const forNames = items => (monthsOnly(items) ? `les abonnements de ${months(items)}` : items.length <= 3 ? joinFr(items.map(x => `« ${x.label} »`)) : `${items.length} paiements`);
/** Ce que paie le surplus : « Abonnement de février, d'avance » ; `waiting` (pas encore de mois à nommer) : « 2 mois de plus, d'avance ». @param {DueItem[]} next @param {boolean} [waiting] */
export const spillNames = (next, waiting) => (waiting && next.every(x => x.ahead) ? `${next.length} mois de plus, d'avance` : `${dueNames(next)}${next.every(x => x.ahead) ? ", d'avance" : ""}`);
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
  if (last.ahead) return waiting ? "Demandé à son arrivée." : endDot(`Demandé à l'échéance du ${fmtDM(last.date)}`);
  return last.payment ? endDot(`En attente, échéance du ${fmtDM(last.date)}`) : "En attente, et le forfait est complété.";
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
  if (last.ahead) {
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
  return f.kind === "abonnement" && f.of ? ` C'est toujours l'abonnement de ${moisOf(f.of)} : les mois suivants seront demandés aussi.` : "";
}
/** Ce que fait « Supprimer », avant de le faire. @param {Client} client @param {Payment} p */
export function deleteText(client, p) {
  const undo = "Tu pourras annuler juste après.", out = "Il sort de tes revenus et de l'export.";
  if (p.status !== "paye") return `Les ${eur(p.amount)} ne seront plus demandés. ${undo}`;
  // Payé en partie : seul le reste resterait demandé. S'il n'a pas été payé, « Pas encore payé » remet le tout.
  const rest = paymentsOf(client).find(q => q.restOf === p.id && q.status !== "paye");
  if (rest) return `${out} Les ${eur(rest.amount)} encore à payer restent demandés. S'il n'a pas été payé, choisis plutôt « Pas encore payé » : les ${eur((cents(p.amount) + cents(rest.amount)) / 100)} seront de nouveau demandés.`;
  // Payé d'avance : son échéance n'est plus réglée, elle sera demandée le moment venu.
  const f = payFor(client, p), next = client.billing && client.billing.nextDue;
  const again = f.of && isKey(next) && f.of >= /** @type {string} */ (next) && ["abonnement", "forfait", "libre"].includes(f.kind) ? ` L'échéance du ${fmtDM(f.of)} sera demandée.` : "";
  return `${out}${again} ${undo}`;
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
    const cashed = ch.payments.filter(p => p.status === "paye").reduce((n, p) => n + p.amount, 0);
    if (cashed > 0) return `Remise dans la file. Les ${eur(cashed)} déjà encaissés restent notés : si tu les rends, supprime ce paiement depuis sa fiche.`;
    return `Remise dans la file : les ${eur(ch.amount)} de la séance du ${fmtDM(date)} ne sont plus demandés.`;
  }
  const u = forfaitUsage(client.billing);
  if (ch.by === "avant") return u ? `Remise dans la file : la séance du ${fmtDM(date)} est rendue, le forfait en cours passe à ${plural(u.total + 1, "séance")}.` : "Remise dans la file.";
  return u ? `Remise dans la file : la séance du ${fmtDM(date)} est rendue au forfait (${Math.max(0, u.used - 1)} sur ${u.total}).` : "Remise dans la file.";
}

/* ---------------- Séance notée par le coach ---------------- */

/**
 * Ce que coûtera « Séance faite avec moi » ce jour-là, avant de valider : une séance de moins au forfait, un paiement à la
 * séance, ou rien de plus quand l'absence du même jour est déjà comptée (C01). « » pour un abonnement.
 * @param {Client} client @param {string} date
 */
export function logCostText(client, date) {
  const b = client.billing || /** @type {any} */ ({});
  const ch = absenceCharge(client, date), u = forfaitUsage(b);
  if (ch && ch.by === "paiement") {
    return ch.paid ? `Déjà payée avec l'absence de ce jour-là (${eur(ch.amount)}) : rien de plus n'est demandé.`
      : `Le paiement de ${eur(ch.amount)} de l'absence devient celui de la séance : rien de plus n'est demandé.`;
  }
  if (ch) return `Déjà décomptée du forfait avec l'absence de ce jour-là : rien de plus${u ? ` (${u.used} sur ${u.total})` : ""}.`;
  if (u) return `1 séance décomptée du forfait (${u.used + 1} sur ${u.total} après celle-ci)${u.used + 1 > u.total ? ` : ${plural(u.used + 1 - u.total, "séance")} au-delà, à régler` : ""}.`;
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
  return b.formula === "seance" && b.price > 0 ? { text: "Elle n'est pas facturée.", act: `La facturer (${eur(b.price)})` } : null;
}

/** « Séance A, arrêtée en route (mer. 23 déc.) ». @param {{ date: string, log: import("../../lib/types.js").SessionLog }} x */
export const uncountedName = x => `${x.log.name || "Séance"}${x.log.status === "abandonnee" ? ", arrêtée en route" : ""} (${day(x.date)})`;
