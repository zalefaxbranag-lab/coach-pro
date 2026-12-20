// @ts-check
/**
 * Bilan de forme → mode de la séance du jour. Règles lisibles, raison toujours donnée, l'élève peut passer outre.
 * - malade (ou fièvre) → repos ;
 * - nuit difficile ET peu d'énergie → séance légère (marche, mobilité) ;
 * - douleur au-dessus du seuil du coach sur une zone sollicitée → séance prudente (une série de moins, plus de marge,
 *   exercices de la zone remplacés par l'alternative du coach) ;
 * - sinon → séance normale. Une douleur sous le seuil n'interdit que la hausse de charge sur la zone.
 * Le cycle ne change jamais le mode tout seul.
 */
import { zoneLabel } from "../domain/zones.js";
import { normRules, isNum, dn, kn } from "./util.js";

/** @typedef {import("../lib/types.js").Readiness} Readiness */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {'normale'|'prudente'|'legere'|'repos'} Mode */
/** @typedef {{ mode:Mode, why:string, pain?:{zone:string, score:number}|null, painActive?:boolean }} ModeResult */

/** Formes grammaticales des zones : [à la zone, la zone, de la zone]. */
const FORMS = {
  nuque: ["à la nuque", "la nuque", "de la nuque"],
  epaule: ["à l'épaule", "l'épaule", "de l'épaule"],
  coude: ["au coude", "le coude", "du coude"],
  poignet: ["au poignet", "le poignet", "du poignet"],
  haut_dos: ["au haut du dos", "le haut du dos", "du haut du dos"],
  bas_dos: ["au bas du dos", "le bas du dos", "du bas du dos"],
  abdos: ["aux abdos", "les abdos", "des abdos"],
  hanche: ["à la hanche", "la hanche", "de la hanche"],
  ischios: ["à l'arrière de la cuisse", "l'arrière de la cuisse", "de l'arrière de la cuisse"],
  genou: ["au genou", "le genou", "du genou"],
  mollet: ["au mollet", "le mollet", "du mollet"],
  cheville: ["à la cheville", "la cheville", "de la cheville"],
  pied: ["au pied", "le pied", "du pied"],
};
/** @param {string} zone @returns {string[]} */
function forms(zone) {
  const f = /** @type {Record<string, string[]>} */ (FORMS)[zone];
  if (f) return f;
  const l = zoneLabel(zone).toLowerCase();
  return [`à la zone « ${l} »`, `la zone « ${l} »`, `de la zone « ${l} »`];
}
/** « au genou », « à l'épaule ». @param {string} zone */
export const zoneAu = zone => forms(zone)[0];
/** « le genou », « l'épaule ». @param {string} zone */
export const zoneLe = zone => forms(zone)[1];
/** « du genou », « de l'épaule ». @param {string} zone */
export const zoneDu = zone => forms(zone)[2];

/**
 * Douleur valide d'un bilan de forme, avec la note de l'élève s'il en a laissé une.
 * @param {Readiness|null|undefined} r @returns {{zone:string, score:number, note?:string}|null}
 */
export function painOf(r) {
  const p = /** @type {any} */ (r && r.pain);
  if (!p || typeof p.zone !== "string" || !p.zone || !isNum(p.score)) return null;
  /** @type {{zone:string, score:number, note?:string}} */
  const out = { zone: p.zone, score: Math.max(0, Math.min(10, Math.round(p.score))) };
  if (typeof p.note === "string" && p.note.trim()) out.note = p.note.trim();
  return out;
}

/**
 * Mode de séance du jour.
 * @param {Readiness|null|undefined} readiness
 * @param {CoachRules|null|undefined} rules
 * @param {{ sick?:boolean, zones?:string[] }} [opts]  zones : zones sollicitées par la séance prévue (si connues)
 * @returns {ModeResult}
 */
export function readinessMode(readiness, rules, opts = {}) {
  const R = normRules(rules);
  const pain = painOf(readiness);
  if (opts.sick) return { mode: "repos", why: "Tu es malade : repos aujourd'hui. La séance t'attendra.", pain };
  const sleep = readiness && readiness.sleep, energy = readiness && readiness.energy;
  const solicited = !!pain && (!Array.isArray(opts.zones) || opts.zones.includes(pain.zone));
  if (sleep === 1 && energy === 1) {
    return { mode: "legere", why: "Nuit difficile et peu d'énergie : séance légère aujourd'hui (marche, mobilité). Tu peux faire la séance normale quand même.", pain, painActive: !!pain && pain.score > 0 };
  }
  if (pain && pain.score >= R.painThreshold && solicited) {
    return { mode: "prudente", why: `Douleur ${zoneAu(pain.zone)} (${pain.score}/10) : séance prudente. Une série de moins, et les exercices qui sollicitent ${zoneLe(pain.zone)} sont remplacés.`, pain, painActive: true };
  }
  if (pain && pain.score > 0) {
    return {
      mode: "normale",
      why: solicited
        ? `Gêne légère ${zoneAu(pain.zone)} (${pain.score}/10) : séance normale, sans hausse de charge sur les exercices ${zoneDu(pain.zone)}.`
        : `Douleur ${zoneAu(pain.zone)} (${pain.score}/10), zone peu sollicitée aujourd'hui : séance normale, à l'écoute de tes sensations.`,
      pain, painActive: true,
    };
  }
  if (!readiness) return { mode: "normale", why: "Séance normale. Remplis ta forme du jour (20 s) pour l'adapter à ta journée.", pain: null };
  if (sleep === 1 || energy === 1) return { mode: "normale", why: "Forme moyenne : séance normale, garde un peu de marge sur les dernières séries.", pain: null };
  return { mode: "normale", why: "Bonne forme : séance normale.", pain: null };
}

/**
 * Douleur qui dure : même zone signalée sur plus de 7 jours (14 derniers jours), encore signalée ces 2 derniers jours.
 * @param {Record<string, import("../lib/types.js").Day>} days @param {string} today
 * @returns {{zone:string, since:string, last:string, max:number}|null}
 */
export function longPain(days, today) {
  const t = dn(today);
  /** @type {Map<string, {first:number, last:number, max:number}>} */
  const z = new Map();
  for (let d = t - 14; d <= t; d++) {
    const p = painOf(days[kn(d)] && days[kn(d)].readiness);
    if (!p || p.score <= 0) continue;
    const e = z.get(p.zone) || { first: d, last: d, max: 0 };
    e.last = d; e.max = Math.max(e.max, p.score);
    z.set(p.zone, e);
  }
  for (const [zone, e] of z) if (e.last - e.first >= 7 && t - e.last <= 2) return { zone, since: kn(e.first), last: kn(e.last), max: e.max };
  return null;
}
