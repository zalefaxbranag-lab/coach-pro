// @ts-check
/**
 * Paiements d'un élève : ce que chacun règle. Une seule règle pour la facturation, la pause, Activité, la fiche, la file
 * et l'export (C03). Pur : tout vient des arguments.
 * - Un paiement dit ce qu'il règle : `kind` (abonnement, forfait, séance, absence, séances au-delà du forfait, autre) et
 *   `of`, le jour réglé (échéance d'origine, jour de la séance ou de l'absence). Le coach peut repousser sa `date`
 *   (l'échéance affichée) : il règle toujours la même chose. « Je te paie janvier avec février » : le paiement de janvier
 *   passe au 5 février, et l'abonnement de février est demandé aussi.
 * - Une échéance est couverte par SON paiement (créé par l'app, ou noté d'avance pour elle), jamais par un autre paiement
 *   qui tombe le même jour.
 * - Paiements enregistrés avant ces champs : leur identifiant garde l'échéance d'origine (`pay_<élève>_<AAAA-MM-JJ>`), même
 *   déplacés ; un paiement saisi à la main, daté d'une échéance, la réglait (c'est ce que disait la feuille) : `libre`.
 * - Payé en partie : ce qui en manque est un paiement à part, « (reste) » (`restOf`). Corriger l'un change l'autre, le tout ne
 *   bouge pas (`correctionOf`) : 100 € corrigés à 130 €, les 30 € ne sont plus demandés. Quand rien n'est demandé pour
 *   l'instant (`onHold`), ce qui manque est gardé dans le paiement lui-même (`owing`) et demandé le moment venu.
 * - Une séance d'avance payée en plusieurs fois est UNE séance (`aheadGroups`, VC-02) : ce qui est payé, et ce qui en manque,
 *   en attente (« Séance d'avance (reste) »). Tant que la séance n'est pas faite, ce reste se paie, se corrige et se supprime
 *   comme un autre, mais il n'est jamais en retard (`beforeSession`).
 */
import { isKey, isNum, shift } from "./util.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Payment} Payment */
/** @typedef {import("../lib/types.js").PayKind} PayKind */
/** Ce que règle un paiement (`libre` : saisi à la main avant `kind`, il vaut l'échéance de sa date).
 * @typedef {{ kind: PayKind|'libre', of: string|null }} PayFor */

/** Sortes de paiement enregistrées (`Payment.kind`). */
export const PAY_KINDS = /** @type {const} */ (["abonnement", "forfait", "seance", "absence", "au_dela", "autre"]);

/** Montant en centimes (0 si absent ou abîmé). @param {unknown} v */
export const cents = v => (isNum(v) && v > 0 ? Math.round(v * 100) : 0);

/** Paiements lisibles d'un élève (identifiant et échéance valides). @param {Client|null|undefined} c @returns {Payment[]} */
export function paymentsOf(c) {
  const list = c && c.billing && Array.isArray(c.billing.payments) ? c.billing.payments : [];
  return list.filter(p => p && typeof p === "object" && typeof p.id === "string" && isKey(p.date));
}

/** Jour écrit à la fin d'un identifiant (« pay_abs_julie_2026-12-23 »), ou null. @param {string} id */
const dayIn = id => { const k = id.slice(-10); return isKey(k) ? k : null; };

/**
 * Ce que règle un paiement : ses champs `kind` et `of`, sinon (paiements d'avant ces champs) ce que disent son identifiant
 * et son libellé. @param {Client|null|undefined} c @param {any} p @returns {PayFor}
 */
export function payFor(c, p) {
  if (!p || typeof p !== "object") return { kind: "autre", of: null };
  if (PAY_KINDS.includes(p.kind)) return { kind: p.kind, of: isKey(p.of) ? p.of : null };
  const id = String(p.id || ""), who = (c && c.id) || "", label = String(p.label || "");
  const date = isKey(p.date) ? p.date : null;
  if (id.startsWith(`pay_abs_${who}_`)) return { kind: "absence", of: dayIn(id) || date };
  if (id.startsWith(`pay_${who}_forfait_`)) return { kind: "forfait", of: dayIn(id) || date };
  const rest = id.startsWith(`pay_${who}_`) ? id.slice(`pay_${who}_`.length) : "";
  if (isKey(rest)) return { kind: /^Forfait( \d+ séances?)?$/.test(label) ? "forfait" : "abonnement", of: rest };
  if (/^Séance du .+ \(absence\)$/.test(label)) return { kind: "absence", of: date }; // 2e « Facturer la séance » (C01)
  if (id.startsWith("pay_log_") || /^Séance\b/i.test(label)) return { kind: "seance", of: date };
  if (/^Forfait \d+ séances?$/.test(label)) return { kind: "forfait", of: date };
  return { kind: "libre", of: date };
}

/** Sorte de paiement qui règle l'échéance d'une formule. @param {any} b facturation */
const dueKind = b => (b && b.formula === "forfait" ? "forfait" : "abonnement");

/**
 * Paiements (payés ou en attente) de l'échéance du jour `key` : le sien seulement.
 * @param {Client|null|undefined} c @param {string} key @returns {Payment[]}
 */
export function paymentsOfDue(c, key) {
  const want = dueKind(c && c.billing);
  return paymentsOf(c).filter(p => { const f = payFor(c, p); return f.of === key && (f.kind === want || f.kind === "libre"); });
}
/** L'échéance du jour `key` a-t-elle déjà son paiement (demandé, ou payé d'avance) ? @param {Client|null|undefined} c @param {string} key */
export const dueCovered = (c, key) => paymentsOfDue(c, key).length > 0;
/** L'échéance du jour `key` est-elle déjà payée, au moins en partie ? @param {Client|null|undefined} c @param {string} key */
export const duePaid = (c, key) => paymentsOfDue(c, key).some(p => p.status === "paye");
/** Ce qui reste à payer de l'échéance du jour `key`, déjà demandé (centimes). @param {Client|null|undefined} c @param {string} key */
export const dueLeft = (c, key) => paymentsOfDue(c, key).reduce((n, p) => n + (p.status === "paye" ? 0 : cents(p.amount)), 0);
/**
 * Abonnements payés d'avance pour une échéance que la pause a suspendue : à valoir sur la première échéance demandée
 * ensuite (ils n'ont plus de `of` d'ici là, voir `syncBilling`). @param {Client|null|undefined} c @returns {Payment[]}
 */
export function paidAhead(c) {
  const list = paymentsOf(c);
  return list.filter(p => p.kind === "abonnement" && !isKey(p.of) && p.status === "paye" && !(p.restOf && list.some(q => q.id === p.restOf)));
}
/** Un paiement et ce qui en est resté dû, puis payé (le reste, le reste du reste…). @param {Payment[]} list @param {string} id @returns {Payment[]} */
export function withRests(list, id) {
  const ids = new Set([id]);
  for (let more = true; more;) { more = false; for (const p of list) if (p && p.restOf && ids.has(p.restOf) && !ids.has(p.id)) { ids.add(p.id); more = true; } }
  return list.filter(p => p && ids.has(p.id));
}

/** Le premier paiement d'une suite (paiement, reste, reste du reste…) ; supprimé, le plus ancien encore noté. @param {Payment[]} list @param {Payment} p @returns {Payment} */
export function rootOf(list, p) {
  let r = p;
  for (let i = 0; r.restOf && i < 50; i++) { const up = list.find(q => q && q.id === r.restOf); if (!up) break; r = up; }
  return r;
}
/** À quoi se reconnaît une suite : son premier paiement, même supprimé depuis. @param {Payment[]} list @param {Payment} p */
const suiteOf = (list, p) => { const r = rootOf(list, p); return r.restOf || r.id; };
/**
 * Tout ce qui règle la même chose qu'un paiement, lui compris : le premier, puis ses restes, payés ou en attente. L'argent d'une
 * séance retirée (`kept`) : celui du même jour. @param {Client|null|undefined} c @param {Payment} p @returns {Payment[]}
 */
export function familyOf(c, p) {
  const list = paymentsOf(c), days = p.kept === true ? keptDays(c).find(l => l.some(q => q.id === p.id)) : null;
  if (days) return days;
  const key = suiteOf(list, p);
  return list.filter(q => suiteOf(list, q) === key);
}

/**
 * Paiement encaissé dont rien d'autre n'est demandé pour l'instant : abonnement payé d'avance et suspendu par une pause ; argent
 * d'un jour où plus rien n'est compté (`kept` : séance retirée, absence remise dans la file). Ce qui en manque est gardé avec lui
 * (`owing`). @param {Payment} p
 */
export const onHold = p => p.status === "paye" && (p.kept === true || (p.kind === "abonnement" && !isKey(p.of) && !p.restOf));

/** Somme en centimes. @param {Payment[]} list */
const sumOf = list => list.reduce((n, p) => n + cents(p.amount), 0);
/**
 * Tarif de ce que règle un paiement (centimes) ; 0 si la formule de l'élève n'est plus celle-là.
 * @param {any} b facturation @param {PayFor["kind"]} kind
 */
export const priceOf = (b, kind) => (b && (kind === "abonnement" ? b.formula === "mensuel" : kind === "forfait" ? b.formula === "forfait" : (kind === "seance" || kind === "absence") && b.formula === "seance") ? cents(b.price) : 0);

/**
 * Un paiement corrigé (`n` centimes) : ce que devient ce qui restait à payer avec lui (RC-01). La feuille l'écrit avant de
 * valider, `editPayment` le suit.
 * - `rests` : ce qui est en attente dans la même suite (`familyOf`) ; `was` : ce que ça vaut, avec ce qui est gardé pour plus
 *   tard ;
 * - `whole` : le tout, ce qui était dû pour lui et ce qui en reste à payer : il ne change pas. Un montant noté au-delà du tarif
 *   ne compte que pour ce qui était dû (le tarif, moins ce qui en est payé par ailleurs) : 1 500 € tapés pour 150 €, ou 500 €
 *   pour un reste de 50 €. Une séance ne réclame donc jamais plus que son prix ;
 * - `left` : ce qu'il restera à payer ;
 * - `keep` : ce reste est gardé, sauf si le coach dit que c'est soldé ; pas pour un paiement à part, qui ne réglait rien de dû ;
 * - `cashed` : ses restes déjà payés.
 * @param {Client|null|undefined} c @param {Payment} p tel qu'il est noté @param {number} n
 * @returns {{ rests: Payment[], was: number, whole: number, left: number, keep: boolean, cashed: number }}
 */
export function correctionOf(c, p, n) {
  const others = familyOf(c, p).filter(q => q.id !== p.id), kind = payFor(c, p).kind, mine = cents(p.amount);
  const rests = others.filter(q => q.status !== "paye"), was = sumOf(rests) + cents(p.owing) + others.reduce((k, q) => k + cents(q.owing), 0);
  const price = priceOf(c && c.billing, kind), room = Math.max(0, price - sumOf(others.filter(q => q.status === "paye")));
  const whole = p.status === "paye" && !was && price && mine > room ? room : mine + was;
  return { rests, was, whole, left: Math.max(0, whole - n), keep: p.status !== "paye" || was > 0 || (kind !== "autre" && kind !== "libre"), cashed: sumOf(withRests(paymentsOf(c), p.id).filter(q => q.id !== p.id && q.status === "paye")) };
}

/**
 * Remis « en attente », un paiement reprend ce qui restait à payer avec lui (un seul paiement, comme avant), sauf ce que le coach a
 * repoussé à un autre jour (une séance d'avance n'a pas d'échéance) : ce qui en reste à part, en centimes. @param {Client|null|undefined} c @param {Payment} p @param {string} [date] son échéance
 */
export function apartOf(c, p, date = p.date) {
  const kin = withRests(paymentsOf(c), p.id), up = familyOf(c, p).filter(q => q.status !== "paye" && !kin.some(k => k.id === q.id));
  return !beforeSession(p) && up.some(q => q.date !== date) ? sumOf(up) : 0;
}

/**
 * Ce qui reste dû d'un paiement encaissé en partie : même échéance (le retard court toujours), même objet, « en attente ». D'une
 * séance payée d'avance (`ahead`), il l'est aussi : il attend la même séance (VC-03).
 * @param {Client|null|undefined} c @param {Payment} p paiement d'origine @param {number} left centimes
 * @returns {Omit<Payment, "id"> & { id?: string }}
 */
export function restPayment(c, p, left) {
  const { paidOn, method, status, amount, id, owing, kept, over, ...same } = p;
  const f = payFor(c, p);
  // Un paiement d'avant `kind` porte son échéance dans son identifiant : son reste doit la dire lui-même.
  const what = f.kind === "libre" || !f.of ? {} : { kind: f.kind, of: f.of };
  return { ...same, ...what, id: `${id}_reste`, amount: left / 100, status: "en_attente", label: restLabel(p.label || "Paiement"), restOf: id };
}

/** Nom d'une séance payée d'avance (formule « à la séance »), tant qu'elle n'est pas faite. */
export const AHEAD_LABEL = "Séance d'avance";
/** Séance payée (ou à payer) d'avance, ou ce qui en manque, pas encore faite : tant qu'elle ne l'est pas, rien n'est dû, donc rien n'est en retard. @param {Payment} p */
export const beforeSession = p => p.ahead === true && !p.logId && !isKey(p.of);
/** Une séance d'avance n'a pas d'échéance : payée, son jour est celui de l'encaissement, en une fois comme en plusieurs. @param {Payment} p @returns {Payment} */
export const onPaidDay = p => (beforeSession(p) && p.status === "paye" && isKey(p.paidOn) ? { ...p, date: /** @type {string} */ (p.paidOn) } : p);
/**
 * Séances payées d'avance et pas encore faites (RC-10), une suite de paiements par séance : ce qui est payé, et ce qui en manque
 * (en attente). La prochaine séance comptée, quel que soit son jour, prend la première et n'est pas redemandée. Celles dont
 * quelque chose est payé d'abord, les plus anciennes d'abord ; le premier paiement en tête.
 * @param {Client|null|undefined} c @returns {Payment[][]}
 */
export function aheadGroups(c) {
  const list = paymentsOf(c);
  if (!list.some(beforeSession)) return [];
  /** @type {Map<string, Payment[]>} */
  const by = new Map();
  for (const p of list) if (beforeSession(p) || (p.restOf && beforeSession(rootOf(list, p)))) { const k = suiteOf(list, p); by.set(k, [...(by.get(k) || []), p]); }
  const cash = (/** @type {Payment[]} */ g) => Number(g.some(p => p.status === "paye")), day = (/** @type {Payment[]} */ g) => g[0].date;
  return [...by.values()].map(g => g.slice().sort((a, b) => Number(rootOf(g, a) !== a) - Number(rootOf(g, b) !== b)))
    .sort((a, b) => cash(b) - cash(a) || (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0));
}
/** Une séance d'avance chacune : son premier paiement (`aheadGroups`). @param {Client|null|undefined} c @returns {Payment[]} */
export const aheadSessions = c => aheadGroups(c).map(g => g[0]);

/**
 * Argent d'un jour où plus rien n'est compté (`kept`), un groupe par jour, le plus ancien d'abord : le paiement, puis ses restes
 * déjà payés. À la séance, il règle ce jour-là s'il est noté de nouveau, sinon la séance suivante : jamais redemandé.
 * @param {Client|null|undefined} c @returns {Payment[][]}
 */
export function keptDays(c) {
  /** @type {Map<string, Payment[]>} */
  const by = new Map();
  for (const p of paymentsOf(c)) if (p.kept === true && p.status === "paye") { const k = isKey(p.of) ? /** @type {string} */ (p.of) : p.date; by.set(k, [...(by.get(k) || []), p]); }
  return [...by.keys()].sort().map(k => /** @type {Payment[]} */ (by.get(k)).sort((a, b) => Number(!!a.restOf) - Number(!!b.restOf)));
}

/**
 * À la séance : l'argent (et ce qui y manque) qui attend les prochaines séances, une suite par séance, dans l'ordre où elles le
 * prendront : payé d'avance, puis gardé d'une séance retirée, puis demandé d'avance et pas encore payé.
 * @param {Client|null|undefined} c @returns {Payment[][]}
 */
export function waitingSessions(c) {
  const ahead = aheadGroups(c), cash = ahead.filter(g => g.some(p => p.status === "paye"));
  return [...cash, ...keptDays(c), ...ahead.slice(cash.length)];
}
/** Ce qui manque encore à une suite de paiements : en attente, ou gardé pour plus tard (centimes). @param {Payment[]} list */
export const missingIn = list => list.reduce((n, p) => n + (p.status === "paye" ? cents(p.owing) : cents(p.amount)), 0);
/** Ce qui en est encaissé (centimes). @param {Payment[]} list */
export const paidIn = list => sumOf(list.filter(p => p.status === "paye"));

/**
 * Des paiements en attente de la même chose, ramenés à `left` centimes en tout : les derniers baissent d'abord, ce qui manque
 * s'ajoute au dernier. Chacun garde son échéance. @param {Payment[]} rests @param {number} left
 * @returns {Map<string, number>} le nouveau montant de ceux qui changent (0 : il s'en va)
 */
export function fitRests(rests, left) {
  /** @type {Map<string, number>} */
  const to = new Map();
  let more = left - sumOf(rests);
  for (const p of rests.slice().reverse()) { if (!more) break; const n = Math.max(0, cents(p.amount) + more); more += cents(p.amount) - n; to.set(p.id, n); }
  return to;
}
/** La liste avec ces montants (`fitRests`). @param {Payment[]} list @param {Map<string, number>} to @returns {Payment[]} */
export const withAmounts = (list, to) => (to.size ? withoutPayments(list, new Set([...to].filter(([, n]) => !n).map(([id]) => id))).map(p => (p && to.has(p.id) ? { ...p, amount: /** @type {number} */ (to.get(p.id)) / 100 } : p)) : list);

/**
 * La liste sans les paiements `gone`, sans couper une suite en deux (d'une séance d'avance, elle en vaudrait deux) : ce qui en
 * restait se rattache au paiement d'avant ; tant que la séance n'est pas faite, la partie suivante passe en tête.
 * @param {Payment[]} list @param {Set<string>} gone @returns {Payment[]}
 */
export function withoutPayments(list, gone) {
  const all = list.filter(p => p && typeof p === "object"), at = (/** @type {string|undefined} */ id) => (id ? all.find(p => p.id === id) : undefined);
  /** Celui d'avant, encore là ; sinon l'identifiant du dernier disparu. @param {Payment} p @returns {{ up: Payment|null, last: Payment|null }} */
  const above = p => {
    let up = at(p.restOf), last = /** @type {Payment|null} */ (null);
    for (let i = 0; up && gone.has(up.id) && i < 50; i++) { last = up; up = at(up.restOf); }
    return { up: up || null, last };
  };
  /** @type {Map<string, string>} */
  const heads = new Map();
  const kept = list.filter(p => !(p && gone.has(p.id)));
  // Payé d'abord : la tête d'une séance d'avance est ce qui en est payé.
  for (const p of kept.filter(q => q && q.restOf).sort((a, b) => Number(b.status === "paye") - Number(a.status === "paye"))) { const { up, last } = above(p); if (!up && last && beforeSession(last) && !heads.has(last.id)) heads.set(last.id, p.id); }
  return kept.map(p => {
    if (!p || !p.restOf || !gone.has(p.restOf)) return p;
    const { up, last } = above(p), head = last ? heads.get(last.id) : undefined;
    if (up) return { ...p, restOf: up.id };
    if (!head) return p;
    if (head !== p.id) return { ...p, restOf: head };
    const { restOf, ...q } = p;
    return { ...q, label: String(p.label || "").replace(/ \(reste\)$/, "") };
  });
}

/**
 * Invitation pas encore ouverte : ce paiement est-il le reste de la première échéance, payée en partie d'avance (un
 * acompte) ? Il n'est dû qu'à l'arrivée. @param {Client} c élève pas encore arrivé @param {Payment} p
 */
export const dueOnArrival = (c, p) => p.status !== "paye" && !!p.restOf && !!c.billing && payFor(c, p).of === c.billing.nextDue;

/**
 * Échéance suivante : même jour `day` (1 à 31) le mois d'après, borné à la fin du mois (31 janv. → 28 févr. → 31 mars).
 * @param {string} key @param {number} day
 */
export function nextDueAfter(key, day) {
  const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7));
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}
/** Jour du mois des échéances : `dueDay`, sinon celui de `nextDue` (0 sans échéance). @param {any} b facturation */
export const dueDayOf = b => (b && Number.isInteger(b.dueDay) && b.dueDay >= 1 && b.dueDay <= 31 ? b.dueDay : b && isKey(b.nextDue) ? Number(b.nextDue.slice(8, 10)) : 0);
/** Ce jour est-il une échéance de sa formule ? @param {any} b facturation @param {string} key */
export function onDueDay(b, key) {
  const day = b && b.formula === "mensuel" ? dueDayOf(b) : 0;
  return day ? key === nextDueAfter(shift(`${key.slice(0, 7)}-01`, -1), day) : !!b && b.formula === "forfait" && key === b.nextDue;
}

/**
 * Dernière échéance d'abonnement déjà demandée ou payée (`last`), et la suivante (`next`) si elle est encore à venir : au
 * retour à la formule mensuelle, le mois en cours n'est pas demandé une deuxième fois. null sinon.
 * @param {Client|null|undefined} c @param {string} today @returns {{ last: string, next: string }|null}
 */
export function lastDue(c, today) {
  const last = paymentsOf(c).map(p => payFor(c, p)).filter(f => f.kind === "abonnement" && isKey(f.of)).map(f => /** @type {string} */ (f.of)).sort().pop();
  const next = last ? nextDueAfter(last, Number(last.slice(8, 10))) : "";
  return last && next > today ? { last, next } : null;
}

/** Mois des libellés « Abonnement de janvier » (comme la démo). */
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** « de janvier », « d'avril », « d'août ». @param {string} key */
export const deMoisOf = key => { const m = MOIS[Number(key.slice(5, 7)) - 1] || ""; return /^[aeiouyéèêh]/i.test(m) ? `d'${m}` : `de ${m}`; };
/** « janvier ». @param {string} key */
export const moisOf = key => MOIS[Number(key.slice(5, 7)) - 1] || "";

/**
 * Un paiement d'échéance qui règle désormais celle du `to` : il en porte la date et le mois (« Abonnement de janvier »
 * devient « Abonnement de février » ; un libellé écrit par le coach reste le sien). `to` null : échéance suspendue par une
 * pause, il attend la première demandée ensuite (`paidAhead`).
 * @param {any} b facturation @param {Payment} p @param {string|null} to @returns {Payment}
 */
export function onDue(b, p, to) {
  const { of, ...same } = p, kind = dueKind(b);
  if (!to) return { ...same, kind };
  const label = String(p.label || "").replace(/^Abonnement d(?:e |')\p{L}+(?= \(reste\)$|$)/u, `Abonnement ${deMoisOf(to)}`);
  return { ...same, kind, of: to, date: to, label };
}
/**
 * L'échéance du `from` passe au `to` (jour de l'arrivée d'un invité, échéance déplacée par le coach) : ce qui est déjà réglé
 * d'avance suit, la première au `to`, la suivante un mois après… Rien n'est donc demandé une deuxième fois.
 * @param {Client} c @param {string} from @param {string} to @returns {Payment[]} tous ses paiements
 */
export function shiftDues(c, from, to) {
  const b = c.billing, d0 = dueDayOf(b), d1 = Number(to.slice(8, 10));
  /** @type {Map<Payment, string>} */
  const at = new Map();
  for (let k = from, t = to, i = 0; i < 36; k = nextDueAfter(k, d0), t = nextDueAfter(t, d1), i++) for (const p of paymentsOfDue(c, k)) at.set(p, t);
  return (Array.isArray(b.payments) ? b.payments : []).map(p => { const t = at.get(p); return t ? onDue(b, p, t) : p; });
}

/** Libellé de ce qui reste dû après un paiement incomplet : « Abonnement de décembre (reste) ». @param {string} label */
export const restLabel = label => (/\(reste\)$/.test(label) ? label : `${label.slice(0, 72).trim()} (reste)`);
