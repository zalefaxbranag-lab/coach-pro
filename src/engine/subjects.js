// @ts-check
/**
 * Les autres sujets d'un élève que la file, la liste et la fiche lisent avec la même règle (C08, C13) : alertes qu'il a
 * signalées, feu vert d'un médecin attendu, poids qui descend vite, paiements en retard, forfait terminé ou dépassé.
 * Chacun dit ce que le coach en a déjà fait (`follow`, voir follow.js) et s'il est dans la file en ce moment (`shown`).
 */
import { beforeSession } from "./payments.js";
import { daysOf, todayOf, dn, kn, gap, shift, mondayDn, isNum, isKey, dayKeyOf, tzOf, coachTzOf, answersStudent, written } from "./util.js";
import { arr } from "./ops.js";
import { activeAlertsOf, betterSince, clearanceWait, notBetter } from "./alerts.js";
import { rapidLoss } from "./weight.js";
import { coachDays } from "./shared.js";
import { forfaitUsage } from "./forfait.js";
import { followOf, gesturesOf, hiddenAs } from "./follow.js";
import { talkSince } from "./care-plan.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Alert} Alert */
/** @typedef {import("../lib/types.js").Payment} Payment */
/** @typedef {import("../lib/types.js").Follow} Follow */

/** @param {World} world @param {string} id */
const doneAt = (world, id) => { const s = world.cards && world.cards[id]; return s && isNum(s.done) ? s.done : null; };
/** @param {World} world @param {string} id @param {Follow} follow @param {number} now */
const isShown = (world, id, follow, now) => !hiddenAs(world, /** @type {any} */ ({ id, follow }), now);

/** Identifiant de la carte d'une alerte. @param {Alert} a */
export const alertCardId = a => `c-sec-alert-${a.id}`;

/** Alertes actives du journal, de la plus récente à la plus ancienne (mémo : le journal est immuable). @type {WeakMap<object, { date:string, alert:Alert }[]>} */
const ALERTS = new WeakMap();
/** @param {Record<string, import("../lib/types.js").Day>} days */
export function activeAlerts(days) {
  let v = ALERTS.get(days);
  if (!v) {
    v = [];
    for (const date in days) if (days[date] && days[date].alerts && isKey(date)) for (const alert of activeAlertsOf(days[date])) v.push({ date, alert });
    v.sort((a, b) => b.alert.at - a.alert.at);
    ALERTS.set(days, v);
  }
  return v;
}

/** Après des idées noires vues par le coach : un rappel pour reprendre des nouvelles, si le signal date de moins de 30 jours. */
const CARE_DAYS = 30;
/**
 * Alertes d'un élève pour la carte Sécurité, la plus récente d'abord (VE-01) : TOUTES celles que le coach n'a pas encore
 * vues, sans limite de temps. L'app a dit à l'élève que son coach était prévenu : elles ne s'effacent jamais toutes seules.
 * Vues, elles restent là le jour même (« Déjà vus aujourd'hui », « Remettre »), et ne tombent jamais tout droit dans
 * « Tout roule » : le feu vert d'un médecin se suit après un signe physique (`clearanceOf`) ; des idées noires reviennent
 * une fois, une semaine après (`follow`), pour reprendre des nouvelles. L'élève répond « Pas encore bien » à « Comment ça va
 * depuis ? » (`still`, l'instant) : du nouveau, l'alerte redevient à voir, même déjà vue ; `better` : ce qu'il a dit depuis.
 * @param {World} world @param {Client} c @param {number} now
 * @returns {{ date:string, alert:Alert, seen:boolean, still?:number, better?:import("./alerts.js").Better, follow?:Follow }[]}
 */
export function alertsToSee(world, c, now) {
  const days = daysOf(world, c.id), list = activeAlerts(days);
  if (!list.length) return [];
  const today = todayOf(c, now), tz = coachTzOf(world);
  /** @type {{ date:string, alert:Alert, seen:boolean, still?:number, better?:import("./alerts.js").Better, follow?:Follow }[]} */
  const out = [];
  for (const { date, alert } of list) {
    if (date > today) continue;
    const id = alertCardId(alert), t = doneAt(world, id), still = notBetter(days, date, alert);
    if (still && written(still, now) && (t === null || t < still)) {
      const better = betterSince(days, dayKeyOf(still, tzOf(c)));
      out.push({ date, alert, seen: false, still, ...(better ? { better } : {}), ...(t !== null ? { follow: followOf(world, id, { worse: g => g.at < still }) } : {}) });
      continue;
    }
    // Un deuxième contact, un autre jour, clôt le suivi.
    const again = alert.kind === "idees_noires" && gap(date, today) <= CARE_DAYS
      && new Set(gesturesOf(world.cards && world.cards[id]).map(g => dayKeyOf(g.at, tz))).size < 2;
    if (t === null || again || date >= shift(today, -1) || dayKeyOf(t, tz) === dayKeyOf(now, tz)) out.push({ date, alert, seen: t !== null, ...(again ? { follow: followOf(world, id) } : {}) });
  }
  return out;
}

/** Une alerte que le coach n'a pas encore vue ? Elle passe avant tout le reste. @param {World} world @param {Client} c @param {number} now */
export const alertUnseen = (world, c, now) => alertsToSee(world, c, now).some(x => !x.seen);

/** Même texte, aux espaces près (la note d'une alerte est coupée à 500 caractères). @param {unknown} t */
const said = t => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 450);
/** Écart au plus entre un message et l'alerte levée par ce même texte (note de fin de séance : le même geste). */
const SAME_GESTURE = 5 * 60000;
/**
 * Messages de l'élève portés par une alerte active, avec sa sorte : la carte Sécurité s'en occupe (vue, elle les a
 * réglés), ils ne sont jamais présentés comme une question ordinaire. Le message qui a levé l'alerte (`msgId`), ou celui
 * qui porte le même texte au même moment (note de fin de séance, mot de la forme du jour). Alerte retirée par l'élève :
 * son message revient à la file. @param {World} world @param {Client} c @returns {Map<string, Alert["kind"]>}
 */
export function alertCovers(world, c) {
  /** @type {Map<string, Alert["kind"]>} */
  const out = new Map();
  const list = activeAlerts(daysOf(world, c.id));
  if (!list.length) return out;
  const written = list.filter(x => x.alert.note && !x.alert.msgId);
  for (const { alert } of list) if (alert.msgId) out.set(alert.msgId, alert.kind);
  if (written.length) for (const m of arr(world.messages)) {
    if (!m || m.clientId !== c.id || m.from !== "eleve" || !m.text) continue;
    const hit = written.find(x => Math.abs(m.at - x.alert.at) <= SAME_GESTURE && said(m.text) === said(x.alert.note));
    if (hit) out.set(m.id, hit.alert.kind);
  }
  return out;
}

/** Le feu vert d'un médecin que l'élève dit avoir, quand plus aucun ne manque : son heure ; null sinon (noté par le coach : il le sait). @param {World} world @param {Client} c */
function toldCleared(world, c) {
  const go = c.health && c.health.cleared;
  return go && go.by === "eleve" && isNum(go.at) && !clearanceWait(c, daysOf(world, c.id)) ? go.at : null;
}

/**
 * Questionnaire santé avec un « oui » (ou « je ne sais pas ») que le coach n'a pas encore dit avoir vu avec l'élève. Lui
 * écrire ne suffit pas à le régler : la carte revient, jusqu'à « Vu avec Nina » (`health.coachAck`) ; tout de suite si l'élève a
 * ajouté un « oui » ou une précision depuis (`newsAt`), ou dit avoir le feu vert d'un médecin (EL1-07). `cleared` : ce feu vert,
 * quand c'est lui, le plus récent : la même carte le dit.
 * @param {World} world @param {Client} c @param {number} now @returns {{ id:string, follow:Follow, shown:boolean, cleared:number|null }|null}
 */
export function healthOf(world, c, now) {
  if (!c.health || !c.health.flagged || c.health.coachAck) return null;
  const id = `c-sec-health-${c.id}-${c.health.date}`, added = c.health.newsAt || 0, go = toldCleared(world, c), cleared = go !== null && go >= added ? go : null;
  const follow = followOf(world, id, { legacy: "repondre", worse: seen => Math.max(added, cleared || 0) > seen.at });
  return { id, follow, shown: isShown(world, id, follow, now), cleared };
}

/** Les mêmes mots sur la carte, dans la liste et sur la fiche. @param {string} first */
export const clearedTitle = first => `${first} dit avoir le feu vert d'un médecin`;
/** « Je suis malade » (EL1-18), de même. @param {string} first */
export const sickTitle = first => `${first} est malade : repos aujourd'hui`;

/** Un feu vert dit il y a plus longtemps n'est plus une nouvelle (les vacances du coach). */
const CLEARED_NEWS = 14 * 86400000;
/**
 * Feu vert d'un médecin dit par l'élève (EL1-07), une fois le questionnaire vu, ou après un signe grave : ses séances redeviennent
 * normales, son coach l'apprend, une fois. null : rien à dire, ou la carte du questionnaire le dit déjà.
 * @param {World} world @param {Client} c @param {number} now @returns {{ id:string, at:number, shown:boolean }|null}
 */
export function clearedOf(world, c, now) {
  const t = toldCleared(world, c), ack = c.health && c.health.coachAck;
  if (t === null || !written(t, now) || now - t > CLEARED_NEWS || (isNum(ack) && ack >= t) || healthOf(world, c, now)) return null;
  const id = `c-sec-ok-${c.id}-${t}`;
  return { id, at: t, shown: doneAt(world, id) === null };
}

/** Première réponse du coach après cet instant, ou null. @param {World} world @param {string} clientId @param {number} from @param {number} now */
const answeredAt = (world, clientId, from, now) => arr(world.messages).reduce((/** @type {number|null} */ a, m) =>
  m && m.clientId === clientId && answersStudent(m) && m.at > from && written(m.at, now) && (a === null || m.at < a) ? m.at : a, null);

/**
 * Feu vert d'un médecin attendu, une fois la carte d'origine vue (questionnaire, ou alerte) : ses séances restent douces
 * sans limite de temps, le coach ne doit pas l'oublier. null : rien n'attend, ou la carte d'origine est encore là (ou revenue).
 * `talk` : pas un feu vert, mais en parler d'abord à un professionnel de santé (grossesse, autre raison, ELV-06) ; `told` : écrit dans
 * le fil : la première réponse du coach compte comme un geste, la carte ne redemande pas aussitôt la même chose (E5-05).
 * @param {World} world @param {Client} c @param {number} now
 * @returns {{ id:string, since:string, follow:Follow, shown:boolean, talk?:true, told?:boolean }|null}
 */
export function clearanceOf(world, c, now) {
  const days = daysOf(world, c.id), wait = clearanceWait(c, days);
  if (!wait) {
    const t = talkSince(c);
    if (!t) return null;
    const id = `c-sec-talk-${c.id}-${t.since}`, answered = t.told ? answeredAt(world, c.id, /** @type {any} */ (c.health).said.at, now) : null;
    const follow = followOf(world, id, { others: t.seen !== null ? [{ at: t.seen, how: "vu" }] : answered !== null ? [{ at: answered, how: "message" }] : [] });
    return { id, since: t.since, follow, shown: isShown(world, id, follow, now), talk: true, told: t.told };
  }
  const seen = [];
  if (wait.ids.length) {
    if (!isNum(c.health && c.health.coachAck)) return null;
    seen.push(/** @type {number} */ (c.health.coachAck));
  }
  if (wait.alert) {
    const t = doneAt(world, alertCardId(/** @type {any} */ (wait.alert))), still = notBetter(days, wait.alert.date, /** @type {any} */ (wait.alert));
    if (t === null || (still && written(still, now) && t < still)) return null; // « Pas encore bien » : la carte d'origine est revenue
    seen.push(t);
  }
  const since = wait.ids.length && isKey(c.health.date) ? c.health.date : wait.alert ? wait.alert.date : todayOf(c, now);
  const id = `c-sec-wait-${c.id}-${since}`;
  const follow = followOf(world, id, { others: seen.length ? [{ at: Math.max(...seen), how: "vu" }] : [] });
  return { id, since, follow, shown: isShown(world, id, follow, now) };
}

/**
 * Poids qui descend trop vite (`rapidLoss`), si l'élève partage son corps. L'identifiant suit la semaine ; les gestes des
 * semaines d'avant comptent (la même perte, déjà vue). @param {World} world @param {Client} c @param {number} now
 * @returns {{ id:string, loss:{rate:number, from:number, to:number}, follow:Follow, shown:boolean }|null}
 */
export function lossOf(world, c, now) {
  if (c.consent && c.consent.corps === false) return null;
  const today = todayOf(c, now);
  const loss = rapidLoss(coachDays(c, daysOf(world, c.id)), today); // sans les pesées d'une période restée privée (VE-10)
  if (!loss) return null;
  const monday = mondayDn(dn(today));
  const idOf = (/** @type {number} */ w) => `c-sec-loss-${c.id}-${kn(monday - 7 * w)}`;
  const id = idOf(0);
  const follow = followOf(world, id, { others: [1, 2, 3].flatMap(w => gesturesOf(world.cards && world.cards[idOf(w)])) });
  return { id, loss, follow, shown: isShown(world, id, follow, now) };
}

/** En attente depuis plus de 7 jours : en retard (la règle d'Activité, `isLate`). */
const LATE_AFTER = 7;
/** Un paiement en retard, vu par le coach. @typedef {{ id:string, payment:Payment, late:number, follow:Follow, shown:boolean }} Owed */
/**
 * Paiements en retard d'un élève, comme dans Activité : marqués en retard, ou en attente depuis plus de 7 jours ; le plus
 * ancien d'abord. Le rappel vaut pour l'élève, pas pour chaque paiement : une séance à 55 € qui passe en retard deux jours
 * après un rappel rejoint les autres dans « À suivre » et revient avec elles ; elle ne refait pas une carte à part.
 * @param {World} world @param {Client} c @param {number} now @returns {Owed[]}
 */
export function latePaymentsOf(world, c, now) {
  const today = todayOf(c, now), tz = coachTzOf(world);
  const lates = arr(c.billing && c.billing.payments).filter(p => p && p.status !== "paye" && typeof p.date === "string" && !beforeSession(p)
    && (p.status === "en_retard" || (p.status === "en_attente" && gap(p.date, today) > LATE_AFTER)))
    .map(p => ({ id: `c-act-pay-${p.id}`, payment: p, late: gap(p.date, today) })).sort((a, b) => b.late - a.late);
  // Rappels encore valables pour chacun (« Remettre » les a rouverts : ils ne couvrent plus les autres).
  const sent = lates.map(x => {
    const s = world.cards && world.cards[x.id], own = gesturesOf(s, "relancer").filter(g => g.how === "relancer" || g.how === "rappel");
    return s && isNum(s.reopened) && own.every(g => g.at <= /** @type {number} */ (s.reopened)) ? [] : own;
  });
  return lates.map((x, i) => {
    const from = shift(x.payment.date, LATE_AFTER + 1); // premier jour de retard
    const own = new Set(gesturesOf(world.cards && world.cards[x.id], "relancer").map(g => g.at));
    /** @type {Map<number, import("../lib/types.js").Gesture>} */
    const others = new Map();
    sent.forEach((list, k) => { if (k !== i) for (const g of list) if (!own.has(g.at) && dayKeyOf(g.at, tz) < from) others.set(g.at, g); });
    const follow = followOf(world, x.id, { legacy: "relancer", others: [...others.values()] });
    return { ...x, follow, shown: isShown(world, x.id, follow, now) };
  });
}

/**
 * Plusieurs paiements en retard, d'un bloc : le plus ancien (celui que « Marquer payé » ouvre), le total, et leurs rappels
 * communs (seulement si tous en ont eu un : on ne dit pas « Rappel envoyé » d'un paiement dont on n'a pas parlé).
 * @param {Owed[]} list du plus ancien au plus récent, un au moins
 * @returns {{ total:number, n:number, first:Owed, last:Owed, follow:Follow }}
 */
export function owedTogether(list) {
  const total = Math.round(list.reduce((n, x) => n + (isNum(x.payment.amount) ? x.payment.amount : 0), 0) * 100) / 100;
  const all = new Map(list.flatMap(x => x.follow.gestures).map(g => [g.at, g]));
  const gestures = list.every(x => x.follow.gestures.length) ? [...all.values()].sort((a, b) => a.at - b.at) : [];
  return { total, n: list.length, first: list[0], last: list[list.length - 1], follow: { gestures, back: list[0].follow.back, news: false } };
}

/** Crans d'un forfait qui n'a plus de séance : terminé, puis dépassé (des séances sont dues) : ce passage est du nouveau. */
const FORFAIT_DONE = 1, FORFAIT_OVER = 2;
/**
 * Forfait terminé ou dépassé, pas renouvelé. null : il reste des séances, ou ce n'est pas un forfait.
 * @param {World} world @param {Client} c @param {number} now
 * @returns {{ id:string, over:number, follow:Follow, shown:boolean }|null}
 */
export function spentForfaitOf(world, c, now) {
  const u = forfaitUsage(c.billing);
  if (!u || u.used < u.total) return null;
  const id = `c-act-forfait-${c.id}-${c.billing.start}-fin`;
  const level = u.over > 0 ? FORFAIT_OVER : FORFAIT_DONE;
  const follow = followOf(world, id, { level, worse: g => level > (isNum(g.level) ? g.level : FORFAIT_DONE) });
  return { id, over: u.over, follow, shown: isShown(world, id, follow, now) };
}
