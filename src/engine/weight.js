// @ts-check
/**
 * Poids d'un élève : une seule règle pour le bilan, les propositions de calories, la file, la cible du jour et l'app de
 * l'élève (VE-09). Aucun jugement ici : seulement « stable », « en hausse », « en baisse », et ce qui va trop vite.
 *
 * Les seuils, et pourquoi :
 * - `STABLE` (0,25 % par semaine, environ 150 à 200 g pour 60 à 80 kg) : une balance varie de 1 à 2 % d'un matin à
 *   l'autre (eau, sel, repas, cycle). Sur la moyenne de 7 jours, il en reste à peu près un quart de pour cent : en
 *   dessous, on ne sait pas si le poids bouge, donc il est « stable » ; au-dessus, il bouge, et on le dit.
 * - `STABLE_KEEP` (0,4 %) : pour RETIRER une proposition déjà faite sur un poids stable, il faut un vrai mouvement ;
 *   sinon elle apparaîtrait et disparaîtrait au gré d'une pesée.
 * - `FAST` (1 % par semaine, sur trois semaines) : la limite haute d'une perte prudente (0,5 à 1 % par semaine). Au-delà,
 *   le corps manque d'énergie : on ralentit, et on conseille d'en parler à un professionnel de santé.
 * - `LOW_BMI` (18,5) : seuil de l'OMS sous lequel un poids d'adulte est déjà bas pour la taille. Jamais de déficit.
 * - Une pesée impossible (faute de frappe) : un corps ne change pas de plus de 4 % d'un jour à l'autre, ni de plus de
 *   0,3 % par jour ensuite. Une pesée que ses voisines contredisent toutes ne compte pas ; deux pesées qui se
 *   confirment comptent.
 * Pur : tout vient des arguments (`ackLoss` est une commande `(monde, args, now) → monde`).
 */
import { isNum, roundTo, mean, dn, kn, clientOf, todayOf, ageOfYear } from "./util.js";
import { setClient } from "../lib/store.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {{ d:number, kg:number, date:string }} WeighIn */

/** Variation par semaine (part du poids) sous laquelle le poids est stable. */
export const STABLE = 0.0025;
/** Variation qui rend fausse une proposition déjà faite sur un poids stable. */
export const STABLE_KEEP = 0.004;
/** Perte par semaine (part du poids, sur trois semaines) au-delà de laquelle elle est trop rapide. */
export const FAST = 0.01;
/** Indice de masse corporelle d'un adulte sous lequel le poids est déjà bas (OMS). */
export const LOW_BMI = 18.5;
/** Jours pendant lesquels une dernière pesée est « récente ». Au-delà, elle sert encore, avec sa date (un an au plus). */
export const WEIGH_FRESH = 60;
const WEIGH_MAX = 365;
/** Écart possible entre deux pesées : 4 % d'un jour à l'autre, puis 0,3 % par jour. @param {number} days */
const stepMax = days => 0.04 + 0.003 * days;

/**
 * Pesées d'une période (ordre chronologique).
 * @param {Record<string, Day>} days @param {string} from @param {string} to @returns {WeighIn[]}
 */
export function weighIns(days, from, to) {
  /** @type {WeighIn[]} */
  const out = [];
  const end = dn(to);
  for (let d = dn(from); d <= end; d++) {
    const date = kn(d), day = days[date], w = day && day.weight;
    if (w && isNum(w.kg) && w.kg > 0) out.push({ d, kg: w.kg, date });
  }
  return out;
}

/** Deux pesées peuvent-elles venir de la même personne ? @param {WeighIn} a @param {WeighIn} b */
const agree = (a, b) => Math.abs(a.kg - b.kg) / Math.min(a.kg, b.kg) <= stepMax(Math.abs(a.d - b.d));

/**
 * Pesées d'une période, sans une pesée impossible (« 56 » au milieu de 65) : elle ne fausse ni une moyenne, ni une
 * tendance, ni l'alerte « perd du poids vite ». Il faut au moins deux voisines (14 jours autour) qui se confirment entre
 * elles et la contredisent toutes ; sinon on garde, faute de savoir.
 * @param {Record<string, Day>} days @param {string} from @param {string} to @returns {WeighIn[]}
 */
export function soundWeighIns(days, from, to) {
  const list = weighIns(days, from, to);
  if (!list.length) return list;
  let lo = list[0].kg, hi = lo;
  for (const p of list) { if (p.kg < lo) lo = p.kg; if (p.kg > hi) hi = p.kg; }
  // Cas courant : tout tient dans l'écart d'un jour à l'autre, rien à vérifier (une pesée seule se vérifie aux voisines).
  if (list.length > 1 && (hi - lo) / lo <= stepMax(0)) return list;
  const wide = weighIns(days, kn(dn(from) - 14), kn(dn(to) + 14));
  return list.filter(p => {
    const near = wide.filter(q => q.d !== p.d && Math.abs(q.d - p.d) <= 14);
    if (near.length < 2 || near.some(q => agree(p, q))) return true;
    return !near.some((q, i) => near.some((r, j) => j > i && agree(q, r)));
  });
}

/**
 * Dernière pesée connue au plus tard ce jour-là (un an en arrière au plus), sans une pesée impossible. `old` : elle a
 * plus de deux mois, on le dit avec sa date au lieu de faire comme si rien n'était connu.
 * @param {Record<string, Day>} days @param {string} today @returns {{ kg:number, date:string, old:boolean }|null}
 */
export function lastWeighIn(days, today) {
  const t = dn(today), D = days || {};
  const kgOf = (/** @type {number} */ d) => { const x = D[kn(d)], w = x && x.weight; return w && isNum(w.kg) && w.kg > 0 ? w.kg : 0; };
  for (let d = t; d >= t - WEIGH_MAX; d--) {
    const kg = kgOf(d);
    if (!kg) continue;
    // La pesée d'avant la confirme (le cas courant) ; sinon, on regarde toutes ses voisines.
    let e = d - 1;
    while (e >= d - 14 && !kgOf(e)) e--;
    const key = kn(d);
    if (e < d - 14 || agree({ d, kg, date: key }, { d: e, kg: kgOf(e), date: "" }) || soundWeighIns(D, key, key).length) return { kg, date: key, old: t - d > WEIGH_FRESH };
  }
  return null;
}

/** Moyenne des pesées de 7 jours finissant au jour `end` (deux au moins). @param {Record<string, Day>} days @param {number} end */
function avg7(days, end) {
  const w = soundWeighIns(days, kn(end - 6), kn(end));
  return w.length >= 2 ? mean(w.map(p => p.kg)) : undefined;
}

/**
 * Où va le poids, sur trois moyennes de 7 jours (deux pesées au moins dans chacune) :
 * - « stable » : ni les deux semaines ensemble, ni l'une des deux, ne bougent ;
 * - « hausse », « baisse » : les deux semaines ensemble bougent, et la dernière ne dit pas le contraire ;
 * - « variable » : une semaine en haut, une en bas. On n'en tire rien.
 * `rate` : part du poids par semaine (négatif : baisse) ; `last`, `before` : chaque semaine ; `from`, `to` : moyennes.
 * null : pas assez de pesées. `band` : seuil de « stable ».
 * @param {Record<string, Day>} days @param {string} to @param {number} [band]
 * @returns {{ kind:'stable'|'hausse'|'baisse'|'variable', rate:number, last:number, before:number, from:number, to:number }|null}
 */
export function weightTrend(days, to, band = STABLE) {
  const e = dn(to), D = days || {};
  const a0 = avg7(D, e), a1 = avg7(D, e - 7), a2 = avg7(D, e - 14);
  if (!isNum(a0) || !isNum(a1) || !isNum(a2)) return null;
  const last = (a0 - a1) / a1, before = (a1 - a2) / a2, rate = (a0 - a2) / a2 / 2;
  const kind = Math.abs(rate) <= band && Math.abs(last) <= 2 * band && Math.abs(before) <= 2 * band ? "stable"
    : rate > band && last > -band ? "hausse"
      : rate < -band && last < band ? "baisse" : "variable";
  return { kind, rate, last, before, from: a2, to: a0 };
}

/**
 * Perte de poids trop rapide : moyenne des derniers jours comparée à celle d'il y a trois semaines. Fenêtres de 7 jours ;
 * de 14 jours pour qui se pèse une fois par semaine (sinon personne ne le verrait jamais). Renvoie le rythme de perte
 * (part par semaine, positif) si elle dépasse `FAST`, sinon null.
 * @param {Record<string, Day>} days @param {string} today
 * @returns {{ rate:number, from:number, to:number }|null}
 */
export function rapidLoss(days, today) {
  const t = dn(today), D = days || {};
  for (const span of [7, 14]) {
    const b = soundWeighIns(D, kn(t - span + 1), today);
    if (b.length < 2) continue;
    const a = soundWeighIns(D, kn(t - 20 - span), kn(t - 21));
    if (a.length < 2) continue;
    const from = /** @type {number} */ (mean(a.map(p => p.kg))), to = /** @type {number} */ (mean(b.map(p => p.kg)));
    const weeks = (/** @type {number} */ (mean(b.map(p => p.d))) - /** @type {number} */ (mean(a.map(p => p.d)))) / 7;
    const rate = (from - to) / from / weeks;
    return rate > FAST ? { rate: roundTo(rate, 4), from: roundTo(from, 1), to: roundTo(to, 1) } : null;
  }
  return null;
}

/**
 * Poids déjà bas pour la taille (IMC sous `LOW_BMI`), sur le milieu des trois dernières pesées (jamais sur une seule qui
 * oscille autour du seuil). Adulte seulement (les repères d'un mineur sont autres : voir care.js) ; faux sans taille ou
 * sans pesée. @param {Client|null|undefined} client @param {Record<string, Day>} days @param {string} today
 */
export function lowWeight(client, days, today) {
  const cm = client && client.heightCm;
  if (!client || !isNum(cm) || cm < 120 || cm > 230) return false;
  if (isNum(client.birthYear) && ageOfYear(client.birthYear, today) <= 18) return false;
  const last = lastWeighIn(days, today);
  // Loin du seuil (le cas courant) : rien à affiner.
  if (!last || last.kg / (cm / 100) ** 2 > LOW_BMI * 1.08) return false;
  const list = soundWeighIns(days, kn(dn(last.date) - 13), last.date).slice(-3).map(p => p.kg).sort((a, b) => a - b);
  const kg = list.length ? list[Math.floor((list.length - 1) / 2)] : last.kg;
  return kg / (cm / 100) ** 2 < LOW_BMI;
}

/* ================= Dit à l'élève, sans juger (VE-09) ================= */

/** Jours de silence après « Compris » : la phrase revient au plus une fois par semaine, et seulement si ça continue. */
export const LOSS_QUIET = 7;

/**
 * Ce que l'app dit à l'élève sur son poids, ou null : « vite », une perte au-delà de `FAST` ; « bas », un poids déjà bas
 * qui baisse encore. Seule ou avec un coach, partagé ou non : c'est sa santé, c'est à elle que l'app le dit d'abord.
 * `quiet` : « Compris » touché il y a moins d'une semaine (l'accueil se tait, Progrès le garde).
 * @param {Client|null|undefined} client @param {Record<string, Day>} days @param {string} today
 * @returns {{ kind:'vite'|'bas', quiet:boolean }|null}
 */
export function lossNotice(client, days, today) {
  if (!client) return null;
  /** @type {'vite'|'bas'|null} */
  let kind = rapidLoss(days, today) ? "vite" : null;
  if (!kind && lowWeight(client, days, today)) { const tr = weightTrend(days, today); if (tr && tr.kind === "baisse") kind = "bas"; }
  if (!kind) return null;
  const seen = client.lossSeen;
  return { kind, quiet: typeof seen === "string" && dn(today) - dn(seen) < LOSS_QUIET && dn(today) >= dn(seen) };
}

/** « Compris » : le jour est gardé (`client.lossSeen`), rien d'autre ne change. @param {World} w @param {{ clientId?:string }} a @param {number} now @returns {World} */
export function ackLoss(w, a, now) {
  const c = w && a && typeof a.clientId === "string" ? clientOf(w, a.clientId) : null;
  if (!c || !isNum(now)) return w;
  const today = todayOf(c, now);
  return c.lossSeen === today ? w : setClient(w, c.id, x => ({ ...x, lossSeen: today }));
}

/**
 * L'élève cache son poids dans son app (« Cacher mon poids ») : ses pesées restent notées, sans chiffre ni courbe à l'écran, et ce que l'app
 * prépare pour lui écrire n'en cite aucun. Ce que le coach voit ne change pas. @param {Client|null|undefined} c
 */
export const hidesWeight = c => !!c && c.hideWeight === true;

/** Cacher son poids, ou l'afficher de nouveau. @param {World} w @param {{ clientId?:string, hide?:boolean }} a @returns {World} */
export function hideWeight(w, a) {
  const c = w && a && typeof a.clientId === "string" ? clientOf(w, a.clientId) : null;
  if (!c || typeof a.hide !== "boolean" || hidesWeight(c) === a.hide) return w;
  return setClient(w, c.id, x => ({ ...x, hideWeight: a.hide }));
}
