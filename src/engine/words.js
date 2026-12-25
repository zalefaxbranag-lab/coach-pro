// @ts-check
/**
 * Petits outils de langue pour les phrases du moteur (français, tutoiement, phrases courtes).
 * Purs : aucune horloge, tout vient des arguments.
 */
import { getExercise } from "../domain/exercises.js";
import { fmtTime, dayName, fmtDM } from "../lib/dates.js";
import { plural, eur } from "../lib/format.js";
import { fmtKg, num, secTxt } from "./util.js";
import { gap, wdn, dn, isNum, dayKeyOf } from "./util.js";
import { partsIn, DAY_START } from "../lib/dates.js";
import { deNom, queNom } from "../lib/elision.js";
import { DEFAULT_TZ } from "./util.js";

/** « séance A », « séance « Haut A » ». @param {string|undefined} name */
export function seanceNom(name) {
  const n = (name || "").trim();
  if (!n) return "séance";
  if (/^s[ée]ance\b/i.test(n)) return `séance${n.slice(6)}`;
  return `séance « ${n} »`;
}
/**
 * « 2 séances sur 3 », « 1 série sur 4 » ; au-delà du prévu, jamais « 2 séances sur 1 » : « 2 séances faites (1 prévue) ».
 * @param {number} done @param {number} planned @param {string} [unit]  nom féminin : « séance » (défaut) ou « série »
 */
export function doneOf(done, planned, unit = "séance") {
  const d = Math.max(0, Math.round(isNum(done) ? done : 0)), p = Math.max(0, Math.round(isNum(planned) ? planned : 0));
  if (d > p) return `${d} ${unit}s faites (${p} ${p > 1 ? "prévues" : "prévue"})`;
  return `${d} ${d > 1 ? `${unit}s` : unit} sur ${p}`;
}
/**
 * Une séance à venir dans la semaine, en un mot, le même pour le coach et pour l'élève : « Prévue » (jours fixes, un
 * rendez-vous), « Suggérée » (rythme libre : l'élève choisit ses jours, l'agenda ne fait que proposer).
 * @param {string|null|undefined} mode  rythme de l'agenda (`agenda.schedule.mode`)
 */
export const plannedWord = mode => (mode === "souple" ? "Suggérée" : "Prévue");
/** Une moyenne de 1 à 3 en un mot, partout aux mêmes seuils. @param {number} v @param {string} low @param {string} mid @param {string} high */
export const third = (v, low, mid, high) => (v >= 2.5 ? high : v >= 1.8 ? mid : low);
/**
 * La forme de la semaine en mots, les mêmes dans le résumé du bilan, le dossier du copilote et le repli sans IA : « forme du jour
 * correcte en moyenne ». Dite surtout à moitié (« j'ai mal dormi », dicté chaque matin) : ce qui l'est, puis ce qui ne l'est pas,
 * « nuits plutôt mauvaises (5 notées), énergie pas dite » (RC-04). "" : rien de dit, ou une forme notée un seul jour (RC1-20 : un jour
 * n'est pas une moyenne ; « plutôt bonne en moyenne » contredisait le bilan de l'élève).
 * @param {{ readinessAvg?:number, readinessDays?:number, formHalf?:import("../lib/types.js").FormHalf }} m
 */
export function formWords(m) {
  if (isNum(m.readinessAvg) && m.readinessDays === 1) return "";
  if (isNum(m.readinessAvg)) return `forme du jour ${third(m.readinessAvg, "plutôt basse", "correcte", "plutôt bonne")} en moyenne`;
  const h = m.formHalf;
  if (!h) return "";
  const { sleep, energy, sleepDays = 0, energyDays = 0 } = h;
  const nights = !isNum(sleep) ? "nuits pas dites" : sleepDays === 1 ? `une nuit notée (${third(sleep, "mauvaise", "correcte", "bonne")})`
    : `nuits ${third(sleep, "plutôt mauvaises", "correctes", "plutôt bonnes")} (${sleepDays} notées)`;
  const force = !isNum(energy) ? "énergie pas dite" : `énergie ${third(energy, "basse", "moyenne", "haute")} (${plural(energyDays, "jour")})`;
  return isNum(sleep) ? `${nights}, ${force}` : `${force}, ${nights}`;
}
/** « la séance A ». @param {string|undefined} name */
export const laSeance = name => `la ${seanceNom(name)}`;
/** « Séance A ». @param {string|undefined} name */
export const SeanceNom = name => { const s = seanceNom(name); return s[0].toUpperCase() + s.slice(1); };

/**
 * Jour pour un texte gardé (reçus, décisions) : nom du jour s'il est à moins d'une semaine de `ref`, sinon « le 24 déc. ».
 * @param {string} key @param {string} ref
 */
export function jourTxt(key, ref) {
  const n = Math.abs(gap(ref, key));
  return n < 7 ? dayName(wdn(dn(key))) : `le ${fmtDM(key)}`;
}

/** « 150 € en retard de 12 jours » : la seule formule d'un paiement en retard. @param {number} amount @param {number} days */
export const lateTxt = (amount, days) => `${eur(amount)} en retard de ${plural(Math.max(1, Math.round(days)), "jour")}`;
/** Plusieurs paiements en retard d'un même élève : leur total, « 715 € en retard (13 paiements) ». @param {number} total @param {number} n */
export const latesTxt = (total, n) => `${eur(total)} en retard (${plural(n, "paiement")})`;

/** « de mardi » (moins d'une semaine d'écart), sinon « du 8 déc. ». @param {string} key @param {string} ref */
export function deJour(key, ref) {
  const n = Math.abs(gap(ref, key));
  return n < 7 ? `de ${dayName(wdn(dn(key)))}` : `du ${fmtDM(key)}`;
}

/** Élision devant un prénom : « d'Antoine », « de Thomas », « de Yanis » ; « qu'Inès ». */
export { deNom, queNom };

/** Le texte s'adresse-t-il à l'élève (« tu », « ta séance », « t'as »…) ? @param {string} text */
export const speaksToStudent = text => /(^|[^\p{L}])(?:(?:tu|te|toi|ton|ta|tes)(?![\p{L}])|t['’](?=\p{L}))/iu.test(String(text || ""));
/**
 * « d'Extension thoracique », « de Hip thrust », « de Y-T-W » : un nom d'exercice après « à la place », « au lieu ». Le h des
 * noms de la bibliothèque (haussements, hip thrust) ne s'élide pas, ni le y. @param {string} name
 */
export const deEx = name => (/^[aeiouàâäéèêëîïôöùûüœæ]/i.test((name || "").trim()) ? `d'${name.trim()}` : `de ${(name || "").trim()}`);

/** Nom d'un exercice de la bibliothèque (repli : l'id). @param {string|undefined} id */
export function exName(id) {
  const e = getExercise(id);
  return e ? e.name : id || "Exercice";
}
/** Nom d'exercice en minuscule initiale pour le milieu d'une phrase (« le squat goblet »). @param {string} name */
export const low = name => (name && /^[A-ZÀ-Ý][a-zà-ÿ]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name || "");

/** « 72,5 kg ». @param {number|undefined} v */
export const kgTxt = v => (isNum(v) ? fmtKg(v) : "—");

/** Série lisible, répétitions d'abord comme partout dans l'app : « 8 × 60 kg », « 12 répétitions », « 45 s », « 1 min 30 ». @param {{kg?:number, reps?:number, sec?:number, m?:number}} s */
export function setTxt(s) {
  if (isNum(s.kg) && s.kg > 0 && isNum(s.reps)) return `${num(s.reps, 0)} × ${fmtKg(s.kg)}`;
  if (isNum(s.reps)) return plural(s.reps, "répétition");
  if (isNum(s.sec)) return secTxt(s.sec);
  if (isNum(s.m)) return `${num(s.m, 0)} m`;
  return "série";
}

/**
 * Moment passé, vu depuis `now`, pour « depuis … » : « ce matin, 8 h 40 », « cet après-midi, 14 h 05 »,
 * « hier soir, 21 h 30 », « mardi », « 9 jours ».
 * @param {number} ts @param {number} now @param {string} tz
 */
export function momentTxt(ts, now, tz) {
  const a = dayKeyOf(ts, tz), b = dayKeyOf(now, tz);
  const n = gap(a, b);
  const t = fmtTime(ts, tz);
  const h = Number(t.split(" ")[0]);
  if (n <= 1 && h < 4) return `cette nuit, ${t}`; // la journée change à 4 h : « ce soir, 1 h 30 » se lirait de travers
  if (n === 0) return `${h < 12 ? "ce matin" : h < 18 ? "cet après-midi" : "ce soir"}, ${t}`;
  if (n === 1) return `hier${h >= 18 ? " soir" : ""}, ${t}`;
  if (n < 7) return dayName(wdn(dn(a)));
  return `${n} jours`;
}

/**
 * Moment passé d'un signal, toujours avec son heure : « ce matin, 8 h 40 », « hier soir, 21 h 30 », « vendredi à 18 h 12 »,
 * « le 1er janv. à 18 h 12 » (une alerte lue trois jours après dit encore quand).
 * @param {number} ts @param {number} now @param {string} tz
 */
export function whenTxt(ts, now, tz) {
  const a = dayKeyOf(ts, tz), n = gap(a, dayKeyOf(now, tz));
  if (n <= 1) return momentTxt(ts, now, tz);
  return `${n < 7 ? dayName(wdn(dn(a))) : `le ${fmtDM(a)}`} à ${fmtTime(ts, tz)}`;
}

/* ---------- Effort ressenti de la séance (EN-05) ---------- */

/**
 * L'échelle de l'effort ressenti en fin de séance, la seule de l'app : cinq mots, chacun pour deux crans de 1 à 10
 * (« Correct » : 5 ou 6). Le mot choisi par l'élève (enregistré 2, 4, 6, 8 ou 10) est réaffiché tel quel partout : fin
 * de séance, historique, fil, coach. Un chiffre noté autrement (1 à 10) se lit avec le mot de son cran.
 */
export const EFFORT_WORDS = Object.freeze([
  Object.freeze({ value: 2, word: "Très facile" }),
  Object.freeze({ value: 4, word: "Facile" }),
  Object.freeze({ value: 6, word: "Correct" }),
  Object.freeze({ value: 8, word: "Dur" }),
  Object.freeze({ value: 10, word: "À fond" }),
]);
/** Mot de l'effort ressenti (1 à 10) : « Correct » pour 5 ou 6, « À fond » pour 9 ou 10. @param {number} rpe */
export function effortWord(rpe) {
  const n = Math.max(1, Math.min(10, Math.round(Number(rpe) || 1)));
  return EFFORT_WORDS[Math.ceil(n / 2) - 1].word;
}
/** Le même mot au fil d'une phrase : « correct », « à fond ». @param {number} rpe */
export function effortWordLow(rpe) {
  const w = effortWord(rpe);
  return w.charAt(0).toLowerCase() + w.slice(1);
}

/** Heure à partir de laquelle on dit « Bonsoir » (NC-11). */
export const EVENING_FROM = 18;
/**
 * « Bonjour » ou « Bonsoir » selon l'heure locale (NC-11) : « Bonsoir » de 18 h jusqu'au début de la journée suivante
 * (4 h, `DAY_START`). Une seule règle pour l'accueil du coach et celui de l'élève.
 * @param {number} ts @param {string} [tz] fuseau de la personne accueillie
 */
export function greeting(ts, tz) {
  const h = partsIn(ts, tz || DEFAULT_TZ).h;
  return h >= EVENING_FROM || h < DAY_START ? "Bonsoir" : "Bonjour";
}
