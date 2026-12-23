// @ts-check
/**
 * La semaine d'un élève, en mots : un seul compte partout, la bonne semaine nommée, et le même mot pour une douleur.
 * - Bilan lu avant la fin de sa semaine (vendredi, samedi, dimanche) : le prévu est celui de la semaine entière, comme sur la fiche
 *   et dans Séances (`weekTally`, metrics.js) ; ce qui reste à faire se dit à côté : « 2 séances sur 3, une encore prévue », jamais
 *   « 2 sur 2 » (V5C-07).
 * - Semaine finie : elle s'appelle par sa date (« la semaine du 14 décembre »), jamais « cette semaine » : la réponse part souvent la
 *   semaine d'après, et se relit plus tard (V5C-08). La suite, elle, ne s'appelle jamais « la semaine prochaine ».
 * - Une douleur que le coach a reçue (à son seuil ou au-dessus) est une « douleur » : la réponse demande des nouvelles, et ne dit pas
 *   que « rien ne change ». En dessous, c'est une « gêne ». Le résumé et la réponse lisent la même règle (V5C-09).
 * Pur : tout vient des arguments.
 */
import { doneOf } from "./words.js";
import { byStrength, isSeverePain, isLongPain, limitOf, painEpisode, painListOf, painOn, painSaid, painsNow, painsAu, zoneLe } from "./readiness.js";
import { isSignal } from "./hurt.js";
import { coachPainDays } from "./shared.js";
import { daysOf, rulesOf, todayOf, gap, dn, kn, wdn } from "./util.js";
import { joinFr, plural } from "../lib/format.js";
import { ZONE_WORDS } from "../ai/pains.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** Le compte d'une semaine : fait, prévu, encore à venir. @typedef {{ done?:number, planned?:number, ahead?:number }} Tally */
/** Une douleur de la semaine du bilan, ou d'aujourd'hui. @typedef {{ zone:string, score:number, date:string, gone?:boolean, long?:boolean }} BilanPain */

/* ================= Le compte ================= */

/** « une encore prévue », « 2 encore prévues » ; "" : rien à venir. @param {number|undefined} n */
export const stillAhead = n => (!n ? "" : n > 1 ? `${n} encore prévues` : "une encore prévue");

/**
 * Les séances d'une semaine : « 2 séances sur 3 », « 2 séances sur 3, une encore prévue » ; tout est encore à venir : « 1 séance encore
 * prévue », jamais « 0 séance sur 1 ». @param {Tally} m
 */
export function weekDone(m) {
  const done = m.done || 0, planned = m.planned || 0, ahead = m.ahead || 0;
  if (ahead && !done && ahead >= planned) return `${ahead} ${ahead > 1 ? "séances encore prévues" : "séance encore prévue"}`;
  return [doneOf(done, planned), stillAhead(ahead)].filter(Boolean).join(", ");
}

/** « 1 pas notée », « 2 pas notées » (avec le coach, on ne sait pas si elles ont eu lieu) ; `alone` : « 1 séance pas notée ». @param {number} n @param {boolean} [alone] */
export const unsaidSaid = (n, alone) => (!n ? "" : `${n} ${alone ? (n > 1 ? "séances " : "séance ") : ""}pas ${n > 1 ? "notées" : "notée"}`);

/**
 * Le même compte, dit à l'élève dans la réponse : « déjà 2 séances sur 3 » tant qu'il en reste, « 1 séance sur 3 pour l'instant » si
 * une est déjà perdue. "" : rien de fait et la semaine n'est pas finie, on parle seulement de ce qui reste. @param {Tally} m
 */
export function weekFact(m) {
  const done = m.done || 0, planned = m.planned || 0, ahead = m.ahead || 0;
  if (!planned) return done ? plural(done, "séance") : "";
  if (!ahead || done > planned) return doneOf(done, planned);
  return !done ? "" : done >= planned - ahead ? `déjà ${doneOf(done, planned)}` : `${doneOf(done, planned)} pour l'instant`;
}

/** « Il te reste une séance d'ici dimanche. » (le dimanche : « … aujourd'hui. ») ; "" : rien. `none` : rien de fait encore, sans les compter toutes. @param {number|undefined} ahead @param {string} today @param {boolean} [none] */
export function leftLine(ahead, today, none) {
  if (!ahead) return "";
  const by = wdn(dn(today)) === 7 ? "aujourd'hui" : "d'ici dimanche";
  return none ? `Ta semaine n'est pas finie : une séance ${by}, même courte, et c'est déjà bien.` : `Il te reste ${ahead > 1 ? `${ahead} séances` : "une séance"} ${by}.`;
}

/* ================= La bonne semaine ================= */

/** La semaine de ce bilan est-elle finie ? @param {string} week son lundi @param {string} today */
export const weekOver = (week, today) => gap(week, today) > 6;

/**
 * Débuts possibles de la réponse à un bilan. `name` : « la semaine du 14 décembre » quand elle est finie, "" tant qu'elle court.
 * `chiffres` : pas de réponses, seulement ses saisies ; `rien` : ni l'un ni l'autre ; `belle` : tout est fait ; `toi` : quelque chose pèse
 * plus que la semaine (« je mange presque plus rien ») ; `merci` : le reste.
 * @param {'chiffres'|'rien'|'belle'|'toi'|'merci'} kind @param {string} first @param {string} name @returns {string[]}
 */
export function bilanOpen(kind, first, name) {
  const of = name.replace(/^la semaine /, ""); // « du 14 décembre »
  if (kind === "chiffres") return name ? [`${first}, je n'ai que tes chiffres pour ${name}`, `Je n'ai que tes chiffres pour ${name}, ${first}`] : [`${first}, je n'ai que tes chiffres cette semaine`, `Je n'ai que tes chiffres cette semaine, ${first}`];
  if (kind === "rien") return name ? [`${first}, je n'ai pas eu tes réponses pour ${name}`, `Pas de réponses pour ${name}, ${first}`] : [`${first}, je n'ai pas eu tes réponses cette semaine`, `Pas de réponses cette semaine, ${first}`];
  if (kind === "belle") return name ? [`Belle semaine ${of}, ${first}`, `Bravo ${first} pour ${name}`, `Rien à redire sur ${name}, ${first}`, `Super semaine ${of}, ${first}`]
    : [`Belle semaine, ${first}`, `Bravo ${first}`, `Rien à redire, ${first}`, `Super semaine, ${first}`];
  if (kind === "toi") { const b = `ton bilan${name ? ` de ${name}` : ""}`; return [`${first}, j'ai bien lu ${b}, et je commence par ce qui compte le plus`, `Merci pour ${b}, ${first}. Avant les chiffres, toi`]; }
  return name ? [`Merci pour ton bilan de ${name}, ${first}`, `Bien reçu pour ${name}, ${first}`, `Merci ${first} pour ton bilan de ${name}`] : [`Merci pour ton bilan, ${first}`, `Bien reçu, ${first}`, `Merci ${first}`];
}
/** Le cap, quand rien n'est décidé : jamais « la semaine prochaine » (validé ou lu plus tard, ce n'est plus la bonne). */
export const SAME_PLAN = ["Je garde le cap pour la suite.", "On garde le même plan pour la suite.", "Rien ne change pour la suite : on continue."];
/** Aucune séance faite : « rien ne change, on continue » n'aurait pas de sens. */
export const FRESH_START = ["On reprend à ton rythme.", "On repart tranquillement, une séance à la fois."];

/* ================= Les douleurs ================= */

/** Le mot d'une douleur, le même dans le résumé, la liste et la réponse : « douleur forte » (8/10, ou une blessure décrite), « douleur »
 * dès le seuil du coach (celui de cette douleur, `limitOf`), « gêne » en dessous. @param {{ score:number, note?:string, seuil?:number }} p @param {number} threshold */
export const painWord = (p, threshold) => (isSeverePain(p.score, p.note) ? "douleur forte" : p.score >= limitOf(p, threshold) ? "douleur" : "gêne");

/** Le mot de la plus forte de ces douleurs. @param {readonly { score:number, note?:string, seuil?:number, zone:string }[]} pains @param {number} threshold */
export const painsWord = (pains, threshold) => painWord([...pains].sort(byStrength)[0], threshold);

/**
 * Les douleurs que la réponse à ce bilan ne peut pas ignorer : celles que le coach a reçues dans la semaine du bilan, et celles
 * en cours aujourd'hui s'il le lit plus tard ; une par zone, au plus fort. `gone` : finie (la règle de la fiche, `painEpisode`) et dite
 * finie, sinon on ne sait pas, donc on demande ; `long` : elle dure. Celles qui durent d'abord, la plus forte devant.
 * @param {World} world @param {Client} c @param {string} week lundi du bilan @param {number} now @returns {BilanPain[]}
 */
export function bilanPains(world, c, week, now) {
  const limit = rulesOf(world, c.id).painThreshold, days = coachPainDays(c, daysOf(world, c.id), limit), today = todayOf(c, now), end = dn(week) + 6;
  /** @param {number} d */
  const said = d => (days[kn(d)] || /** @type {any} */ ({})).readiness;
  /** @type {Map<string, BilanPain>} */
  const out = new Map();
  /** @param {import("./readiness.js").Pain|null} p @param {string} date */
  const add = (p, date) => { const old = p && out.get(p.zone); if (p && isSignal(p, limit) && (!old || p.score >= old.score)) out.set(p.zone, { zone: p.zone, score: p.score, date }); };
  for (let d = dn(week); d <= Math.min(end, dn(today)); d++) for (const p of painListOf(said(d))) add(p, kn(d));
  for (const e of painsNow(days, today)) if (dn(e.last) > end) add(painOn(said(dn(e.last)), [e.zone]), e.last);
  for (const p of out.values()) {
    const e = painEpisode(days, today, p.zone);
    if (e) { if (isLongPain(e)) p.long = true; continue; }
    let d = dn(today), s = null;
    while (d > dn(p.date) && s === null) s = painSaid(said(d--), p.zone);
    if (s === 0) p.gone = true;
  }
  return [...out.values()].sort((a, b) => Number(!!a.gone) - Number(!!b.gone) || b.score - a.score);
}

/** « Dos » vaut pour le haut et le bas du dos. @param {string} z */
const wide = z => (z.endsWith("_dos") ? "dos" : z);
/**
 * Ces mots de l'élève parlent-ils d'une de ces douleurs ? Même zone, ou aucune zone nommée ; « j'ai mal au dos » ne répond pas pour le
 * genou. @param {string} text en minuscules, sans accents @param {readonly { zone:string }[]} list
 */
export function sameHurt(text, list) {
  const named = ZONE_WORDS.filter(([, re]) => new RegExp(`\\b(?:${re})\\b`).test(text)).map(([z]) => wide(z));
  return !named.length || list.some(p => named.includes(wide(p.zone)));
}

/**
 * La phrase de la réponse pour ces douleurs : des nouvelles d'abord, et quoi faire en attendant ; finies, un mot et c'est tout.
 * @param {readonly BilanPain[]} list @param {boolean} spared ses exercices ménagent vraiment ces zones @param {boolean} odd l'autre tournure
 */
export function painAsk(list, spared, odd) {
  const on = list.filter(p => !p.gone), said = on.length ? on : list, many = said.length > 1, what = `${many ? "Tes douleurs" : "Ta douleur"} ${painsAu(said)}`;
  if (!on.length) return `${what} : tu n'en as plus noté depuis, tant mieux, et préviens-moi tout de suite si ${many ? "elles reviennent" : "elle revient"}.`;
  const wait = spared ? `tes exercices ménagent ${joinFr(on.map(p => zoneLe(p.zone)))}` : odd ? "garde les mouvements sans douleur" : "on ne force pas dessus";
  const see = on.some(p => p.long) ? ` ${many ? "Ça dure" : "Elle dure"} : parles-en à un professionnel de santé.` : on[0].score >= 7 ? ` Si ${many ? "elles ne passent" : "elle ne passe"} pas, parles-en à un professionnel de santé.` : "";
  return `${what} : comment ça va maintenant ? En attendant, ${wait}.${see}`;
}
/** Après cette phrase, jamais « rien ne change » : la suite dépend de sa réponse. */
export const PAIN_NEXT = ["On adapte la suite selon ta réponse.", "Ta réponse m'aide à adapter la suite.", "Dis-le-moi, et on adapte la suite ensemble."];
