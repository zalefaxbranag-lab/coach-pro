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
/** @typedef {{ mode:Mode, why:string, pain?:{zone:string, score:number, note?:string}|null, painActive?:boolean, severe?:boolean }} ModeResult */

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
  tete: ["à la tête", "la tête", "de la tête"],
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

/** Douleur qui arrête la séance du jour, quelle que soit la zone (signal d'arrêt, pas de remplacement d'exercice). */
export const SEVERE_PAIN = 8;

/** Texte normalisé (minuscules, sans accents, ponctuation → espace). @param {unknown} t */
const norm = t => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Signes de blessure aiguë : craquement, gonflement, déformation, blocage. */
const ACUTE = /\b(?:craqu\w*|crac|claqu\w*|gonfl\w*|enfl\w*|deboit\w*|luxa\w*|entors\w*|dechir\w*|deform\w*|hematome\w*|bloque\w*|coince\w*)\b/g;
/** La zone ne porte plus, ne bouge plus. */
const NO_USE = /\b(?:peux|pouvais|peut|pu|arrive|arrivais|arrivait) (?:plus|pas|presque plus|presque pas|meme plus|meme pas) (?:a )?(?:poser|appuyer|plier|tendre|bouger|marcher|lever|porter|tourner|serrer)\b|\bimpossible de (?:poser|appuyer|plier|tendre|bouger|marcher|lever|porter|tourner|serrer)\b/;
/** Le signe est-il nié (« ça ne gonfle pas », « sans gonflement », « pas bloqué ») ? @param {string} t @param {number} i @param {number} end */
const denied = (t, i, end) => /(?:^| )(?:pas|sans|aucun|aucune|ni|ne|n|jamais|zero)(?: \w+)?$/.test(t.slice(Math.max(0, i - 24), i).trimEnd())
  || /^ (?:pas|plus|jamais)\b/.test(t.slice(end, end + 8));

/**
 * Douleur qui doit arrêter la séance du jour : 8/10 ou plus ; ou une zone qui ne porte plus ou ne bouge plus (dès 3/10) ;
 * ou un craquement, un gonflement, un blocage, une déformation (dès 5/10). Une négation (« ça ne gonfle pas ») ne compte pas.
 * @param {unknown} score @param {unknown} [note]
 */
export function isSeverePain(score, note) {
  if (!isNum(score) || score <= 0) return false;
  if (score >= SEVERE_PAIN) return true;
  const t = norm(note);
  if (!t) return false;
  if (score >= 3 && NO_USE.test(t)) return true;
  if (score < 5) return false;
  ACUTE.lastIndex = 0;
  /** @type {RegExpExecArray|null} */
  let m;
  while ((m = ACUTE.exec(t)) !== null) if (!denied(t, m.index, m.index + m[0].length)) return true;
  return false;
}

/**
 * Ce qu'il faut faire après une douleur forte (fixe, jamais généré).
 * @param {string} zone @param {number} score
 */
export const severePainWhy = (zone, score) => `Douleur forte ${zoneAu(zone)} (${score}/10) : pas de séance aujourd'hui. ${SEVERE_PAIN_DO}`;

/** La conduite après une douleur forte, en une phrase (fixe, jamais générée). */
export const SEVERE_PAIN_DO = "Mets la zone au repos, avec du froid. Si ça gonfle, si ça bloque, si ça a craqué ou si tu ne peux plus t'appuyer dessus : fais-toi examiner aujourd'hui.";

/** Les gestes après une douleur forte, pour les écrans (fixes). */
export const SEVERE_PAIN_STEPS = Object.freeze([
  "Arrête l'effort et mets la zone au repos.",
  "Du froid (glace dans un linge), 15 à 20 minutes, et surélève la zone si tu peux.",
  "Ça gonfle, ça bloque, ça a craqué, ou tu ne peux plus t'appuyer dessus : fais-toi examiner aujourd'hui (médecin ou urgences).",
  "Douleur insupportable ou membre déformé : appelle le 15.",
]);

/** Ce qui doit alerter après une douleur (fixe), et la conduite à tenir sinon. */
export const PAIN_WATCH = "Arrête et fais-toi examiner si la douleur augmente, si ça gonfle, si ça bloque ou si tu ne peux plus t'appuyer dessus. Sinon : ménage la zone, et on refait le point demain.";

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
  if (pain && isSeverePain(pain.score, pain.note)) return { mode: "repos", why: severePainWhy(pain.zone, pain.score), pain, painActive: true, severe: true };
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
  if (sleep === 1 || energy === 1) return { mode: "normale", why: "Forme moyenne : séance normale. Sur les dernières séries, arrête-toi 2 mouvements avant de ne plus pouvoir.", pain: null };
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
