// @ts-check
/**
 * La pesée dite dans une dictée (sans IA) : « pesée 72,5 », « je pèse 84 kilos 5 », « 63,9 sur la balance », « mon poids : 68 »,
 * « je suis à 68 kilos ce matin ». Jamais une charge (« squat avec un poids de 30 kilos »), le poids d'autre chose (« la barre pèse
 * 20 kg »), un but (« objectif 65 kilos ») ni un vieux poids (« je pesais 80 il y a un an »).
 * Travaille sur le texte normalisé dont la ponctuation est devenue « | », nombres déjà réécrits (`spoken`). Pur.
 */
import { KILO, NUM_WORDS_RE, numOf } from "./spoken.js";

/** Le nombre, et son dixième dit après (« 84 kilos 5 », « 84 5 »). */
const W = String.raw`(\d{2,3}(?:\.\d{1,3})?|${NUM_WORDS_RE})(?: ?(${KILO}))?(?: (\d)(?= *(?:$|\||(?:ce|cette|au|a|sur|hier|et|puis|mais|aujourd'hui)\b)))?`;
/** Après le nombre sans « kg » : la fin, une virgule, un moment ; jamais une autre unité (« 30 minutes »). */
const STOPS = String.raw`(?= *(?:$|\||(?:ce|cette|au|a|sur|hier|et|puis|mais|aujourd'hui|donc|soit|contre|alors|apres|depuis|pour|dans|la|le)\b))`;
/** « Je pèse », « pesée du matin », « je me suis pesée, » : ce qui sépare le mot du nombre. */
const GAP = String.raw`[^\d|]{0,28}?(?:\|[^\d|]{0,14}?)?`;
const CUE = new RegExp(String.raw`\b(pesees?|pesee?s?|pesais|poids(?! du corps)|balance)\b(${GAP})\b${W}(?:(?<=${KILO}(?: \d)?)|${STOPS})`, "g");
/** « 63,9 sur la balance », « 64,1 à jeun », « 68 à la pesée ». */
const ON_SCALE = new RegExp(String.raw`\b${W} (?:(?:ce matin|au reveil|ce soir|aujourd'hui) )?(?:sur (?:la|ma) balance|a la (?:balance|pesee)|a jeun)\b`, "g");
/** Qui pèse : « je », « me suis », rien ; jamais « la barre », « il », « mon sac ». */
const WHO = new Set(["je", "j'", "j", "me", "suis", "j'ai", "jai", "ai", "la", "ma", "une", "de", "du", "et", "puis", "donc", "aussi", "mais", "matin", "reveil", "aujourd'hui", "soir", "midi", "jeun", "maintenant",
  "actuellement", "toujours", "encore", "que", "j'en", "bon", "voila", "alors", "ce", "mon", "premiere", "nouvelle", "derniere", "petite"]);
/** Un but, un vieux poids, un poids qui n'est pas le sien. */
const NOT_NOW = /\b(?:il y a|l'an dernier|l'annee derniere|a l'epoque|objectifs?|but|ideal|vise|visee?|cible|voulu|voudrais|aimerais|souhaite|de forme|de depart|au depart|au debut|avant (?:la|ma|mon|mes|de|d')|max|maximum|naissance|autrefois|quand j'(?:avais|etais))\b/;
/** « Poids » ouvre la phrase, ou suit un moment (« ce matin poids 68,4 ») ; « avec un poids de 30 kilos », « hip thrust poids 60 » : une charge. */
const OPENS = /^[\s']*(?:(?:et|puis|donc|alors|aussi|sinon|mon|le|ce matin|au reveil|aujourd'hui|ce soir|hier|cote|niveau|:) ?)*$/;
/** Des mots de séance : un nombre de kilos y est une charge. */
export const LIFT = /\b(?:series?|fois|reps?|repetitions?|\d+ ?x ?\d+|squats?|halteres?|barres?|presse|tirages?|rowing|developpes?|curls?|souleve|fentes?|pompes?|tractions?|machines?|poulies?|charges?|kettlebells?|disques?)\b/;

/** @param {string} n @param {string|undefined} dec */
const kilos = (n, dec) => { const v = numOf(n); return dec && Number.isInteger(v) ? v + Number(dec) / 10 : v; };
/** Le morceau de phrase autour d'un endroit du texte. @param {string} s @param {number} at */
const around = (s, at) => { const a = s.lastIndexOf("|", at - 1) + 1, b = s.indexOf("|", at); return { a, text: s.slice(a, b < 0 ? s.length : b) }; };

/** @typedef {{ kg: number, start: number, end: number }} WeighIn */

/**
 * « Squat, 3 séries de 10, poids 60 » : la charge de l'exercice dit juste avant, s'il n'en a pas encore (« squat à 60, poids 68,4 » :
 * une pesée, comme tout nombre qu'aucune barre ne pèse). @param {string} s @param {number} a début du morceau @param {number} kg
 * @param {(words: string) => boolean} exercise
 */
function loads(s, a, kg, exercise) {
  if (kg * 2 % 1) return false;
  const last = s.slice(0, a).split("|").map(t => t.trim()).filter(Boolean).slice(-2);
  return last.some(t => LIFT.test(t) || exercise(t)) && !last.some(t => new RegExp(String.raw`\d ?${KILO}\b|\b(?:a|avec) \d`).test(t));
}

/**
 * Les pesées dites comme telles. `exercise` : ces mots nomment-ils un exercice (« hip thrust, poids 60 » est sa charge) ? `dated` : le
 * jour est dit ailleurs (« hier je pesais 65 »). « Je pesais 80 », sans jour : peut-être un vieux poids (`ask`), à demander.
 * @param {string} s @param {(words: string) => boolean} [exercise] @param {boolean} [dated] @returns {(WeighIn & { ask?: true })[]}
 */
export function readWeighIns(s, exercise = () => false, dated = false) {
  /** @type {(WeighIn & { ask?: true })[]} */
  const out = [];
  for (const m of s.matchAll(CUE)) {
    const start = m.index || 0, end = start + m[0].length, word = m[1], kg = kilos(m[3], m[5]);
    const { a, text } = around(s, start), before = s.slice(a, start), prev = /([a-z0-9'.]+) *$/.exec(before);
    if (!Number.isFinite(kg) || NOT_NOW.test(text) || NOT_NOW.test(m[2])) continue;
    if (word === "balance") { out.push({ kg, start, end }); continue; }
    if (word === "poids") {
      const mine = /\bmon $/.test(before);
      if (!mine && (!OPENS.test(before) || LIFT.test(text) || loads(s, a, kg, exercise))) continue;
      out.push({ kg, start, end });
      continue;
    }
    if (prev && !WHO.has(prev[1])) continue;
    // Un vieux poids se dit en rond : « je pesais 64,3 » est une pesée.
    const old = word === "pesais" && !dated && Number.isInteger(kg) && !/\b(?:matin|reveil|aujourd'hui|soir|jeun|hier|midi)\b/.test(text);
    out.push({ kg, start, end, ...(old ? { ask: /** @type {const} */ (true) } : {}) });
  }
  for (const m of s.matchAll(ON_SCALE)) {
    const start = m.index || 0, end = start + m[0].length, kg = kilos(m[1], m[3]);
    if (Number.isFinite(kg) && !NOT_NOW.test(around(s, start).text) && !out.some(x => start < x.end && end > x.start)) out.push({ kg, start, end });
  }
  return out.sort((x, y) => x.start - y.start);
}

const WHEN = String.raw`(?: (?:ce matin|au reveil|ce soir|aujourd'hui|ce midi|maintenant|la|a peu pres|environ))*`;
/** « Je suis à 68 kilos », « je fais 68 kilos », « descendue à 67,8 kg ». */
const I_AM = new RegExp(String.raw`^[\s']*(?:(?:et|donc|la|ce matin|aujourd'hui|du coup|au reveil|enfin|voila) )*(?:je (?:fais|suis (?:a|passee? a|descendue? a|remontee? a|montee? a|tombee? a|revenue? a)|tourne a)|j'en suis a|(?:descendue?|remontee?|tombee?|passee?|revenue?) a) ${W}${WHEN} *$`);
/** Un poids seul, à la virgule près (« 64,2 kg ») ou avec son moment (« 68 kilos ce matin »). */
const BARE = new RegExp(String.raw`^[\s']*((?:(?:et|donc|ce matin|aujourd'hui|au reveil|a jeun) ?:? ?)*)${W}(${WHEN}) *$`);

/**
 * Un poids dit sans le mot : seulement quand la dictée ne nomme aucun exercice (« je fais 80 kilos » au squat est une charge).
 * `sure` : c'est sa pesée ; sinon, seulement un nombre de kilos (« 68 kilos »), à préciser. `lifts` : un exercice est nommé (`said` : tout
 * le texte, avant lecture) ; seul un poids dit avec son moment compte alors (« ce matin 64 kilos, squat 3 x 10 à 60 »).
 * @param {string} s @param {{ said: string, exercise: (words: string) => boolean }} [lifts] @returns {(WeighIn & { sure: boolean })|null}
 */
export function bareWeight(s, lifts) {
  if (!lifts && LIFT.test(s)) return null;
  let at = 0;
  for (const part of s.split("|")) {
    const start = at, end = at + part.length;
    at = end + 1;
    if (NOT_NOW.test(part)) continue;
    // « 64 kg et taille 82 » : le « et » restait, une fois le tour lu.
    const said = part.replace(/ (?:et|puis|avec) *$/, ""), am = I_AM.exec(said), b = am ? null : BARE.exec(said);
    const m = am ? { n: am[1], unit: am[2], dec: am[3], when: !lifts || /matin|reveil|jeun/.test(said) } : b ? { n: b[2], unit: b[3], dec: b[4], when: /matin|reveil|jeun/.test(`${b[1]}${b[5]}`) } : null;
    if (!m) continue;
    const kg = kilos(m.n, m.dec), exact = !Number.isInteger(kg);
    if (!Number.isFinite(kg) || kg < 30 || kg > 250 || (!m.unit && !(exact && m.when))) continue;
    if (lifts && (!m.when || loads(lifts.said, start, kg, lifts.exercise))) continue;
    return { kg, start, end, sure: m.when || exact };
  }
  return null;
}
