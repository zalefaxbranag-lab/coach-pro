// @ts-check
/**
 * Les sports qu'un élève dicte et que la bibliothèque n'a pas : « 1 h de yoga », « j'ai joué au tennis 1 h 30 », « cours de zumba ».
 * Ils se notent hors programme, sous leur nom, avec leur durée ou leur distance. Jamais rangés sous un autre : le foot n'est pas un
 * footing, le patin n'est pas un exercice de sauts.
 */
import { NUM, numOf } from "./spoken.js";
import { talkOf } from "./hints.js";

/** Nom noté, mots dits (normalisés). @type {[string, string][]} */
const LIST = [
  ["Yoga", "yoga"], ["Pilates", "pilates?"], ["Stretching", "stretching"], ["Étirements", "etirements?"], ["Tai-chi", "tai[- ]?chi"], ["Qi gong", "(?:qi|chi)[- ]?gong"], ["Gym douce", "gym douce"], ["Gymnastique", "gymnastique"],
  ["Zumba", "zumba"], ["Danse", "danser?|hip[- ]?hop|salsa|bachata|rock|modern jazz|pole dance"], ["Aquagym", "aquagym|aqua ?fitness"], ["Aquabike", "aqua ?bike|aqua ?biking"],
  ["Foot", "foot|football|futsal|five|foot (?:en salle|a (?:5|cinq))"], ["Basket", "basket|basketball"], ["Handball", "hand|handball"], ["Volley", "volley|volleyball|beach[- ]?volley"], ["Rugby", "rugby"], ["Hockey", "hockey"],
  ["Tennis", "tennis"], ["Tennis de table", "tennis de table|ping[- ]?pong"], ["Padel", "padel"], ["Squash", "squash"], ["Badminton", "badminton"], ["Golf", "golf"],
  ["Boxe", "boxer?|boxe (?:thai|anglaise|francaise)|kick[- ]?boxing|muay[- ]?thai|cardio boxing"], ["Judo", "judo"], ["Karaté", "karate"], ["MMA", "mma"], ["Jiu-jitsu", "jjb|jiu[- ]?jitsu"], ["Escrime", "escrime"], ["Krav-maga", "krav[- ]?maga"],
  ["Escalade", "escalade|grimper?|via ferrata"], ["Randonnée", "randonnees?|randonner?|rando"], ["Raquettes", "raquettes"], ["Ski", "ski|skier?|ski alpin|ski de piste"], ["Ski de fond", "ski de fond"], ["Snowboard", "snowboard|snow|surf des neiges"],
  ["Patinage", "patin|patins|patinage|patiner?|patin a glace"], ["Roller", "roller|rollers"], ["Skate", "skate|skateboard"], ["Trottinette", "trottinette"], ["Surf", "surf|surfer?"], ["Paddle", "paddle|stand[- ]up paddle"], ["Kayak", "kayak|canoe|canoe[- ]kayak"], ["Voile", "voile|planche a voile"],
  ["Équitation", "equitation|cheval|monter? a cheval"], ["Trampoline", "trampoline"], ["CrossFit", "cross[- ]?fit"], ["Hyrox", "hyrox"], ["Body pump", "body[- ]?pump"], ["Body attack", "body[- ]?attack"], ["Body combat", "body[- ]?combat"], ["Body balance", "body[- ]?balance"],
  ["Step", "step|cours de step"], ["RPM", "rpm"], ["Cuisses abdos fessiers", "caf|cuisses[- ]abdos[- ]fessiers"], ["Cours collectif", "cours (?:collectif|co)|cours collectifs"], ["Circuit training", "circuit[- ]?training"], ["Cardio", "cardio"], ["Tapis", "tapis(?: de course)?"], ["VTT", "vtt|vtc"], ["Trail", "trail"], ["Triathlon", "triathlon"], ["HIIT", "hiit"], ["Tabata", "tabata"], ["Jardinage", "jardinage|jardiner?"], ["Ménage", "(?:grand )?menage"],
];
/** Une corvée ne se note que si sa durée est dite : « j'ai fait le ménage » n'est pas une séance à compléter. */
export const CHORES = new Set(["Ménage"]);
const NAMES = LIST.map(([name, words]) => /** @type {[string, RegExp]} */ ([name, new RegExp(`^(?:${words})$`)]));
/** « Cours de yoga », « match de foot », « séance de zumba », « au tennis » : ce qui précède le sport sans le changer. */
const BEFORE = /^(?:(?:un |une |du |de la |de l'|de |d'|des |au |a la |a l'|le |la |l'|mon |ma )?(?:petite?s? |bonne? |grosse? |longue )?(?:cours|seance|match|partie|tournoi|entrainement|sortie|heure|session) (?:de |d'|du |au |a la |en )|(?:du|de la|de l'|de|d'|des|au|a la|a l'|en|le|la|l'|mon|ma) ?)/;

/**
 * Le sport dit par ces mots, et rien d'autre (« yoga », « cours de yoga »). null : pas un sport de la liste.
 * @param {string} words normalisés @returns {string|null}
 */
export function sportOf(words) {
  const w = words.trim().replace(/\s+/g, " "), bare = w.replace(BEFORE, "");
  for (const t of bare === w ? [w] : [w, bare]) for (const [name, re] of NAMES) if (re.test(t)) return name;
  return null;
}

/** Une durée dite, avec le petit mot qui la relie (« 1 h de », « pendant 45 min »). */
const LASTS = new RegExp(String.raw`(?:pendant |environ |bien |presque )*\b${NUM} ?(h|heures?|min|minutes?|mn)\b(?: ?(\d{1,2})\b(?: ?(?:min|minutes?)\b)?)?(?: (?:de |d'))?`);
/** Où et quoi, une fois la durée retirée : « de muscu », « à la salle ». */
const GYM = /^(?:(?:et|puis|j'ai|jai|ai|fait|on a|passe|encore|deja) ?)*(?:(?:de |d'|a |au |en )?(?:la |l')?(?:sport|muscu|musculation|gym|renfo|renforcement(?: musculaire)?|salle(?: de (?:sport|gym|muscu))?|training|entrainement|fitness|exercices|seance))(?: (?:aujourd'hui|ce matin|ce midi|ce soir|hier))*$/;
/**
 * Un temps passé à s'entraîner, sans dire à quoi : « 1 h de muscu », « je suis allée à la salle 45 min », « entraînée 1 h ».
 * @param {string} t normalisé, un seul morceau @returns {number|null} secondes
 */
export function gymTime(t) {
  const w = t.trim().replace(/\s+/g, " ").replace(/\bune heure\b/, "1 h"), m = LASTS.exec(w);
  if (!m) return null;
  const rest = `${w.slice(0, m.index)} ${w.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim();
  if (!rest || (!GYM.test(rest) && talkOf(rest) !== "seance_oui")) return null;
  const n = numOf(m[1]), sec = /^h/.test(m[2]) ? n * 3600 + Number(m[3] || 0) * 60 : n * 60;
  return sec >= 60 && sec <= 21600 ? Math.round(sec) : null;
}
