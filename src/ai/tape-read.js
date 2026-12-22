// @ts-check
/**
 * Les mensurations dites dans une dictée (sans IA) : « tour de taille 82 », « mon tour de hanches est à 98 cm », « 82 de tour de taille »,
 * « mensurations : taille 82, hanches 98, cuisse 58 ». Jamais une taille de vêtement (« jean taille 40 »), sa hauteur (« taille
 * 170 cm »), une charge (« curl bras 31 kilos »), une note (« hanches 5 sur 10 »), une différence (« perdu 2 cm de tour de taille »),
 * un but, ni un vieux chiffre (« j'avais 90 de tour de taille »).
 * Travaille sur le texte normalisé dont la ponctuation est devenue « | », nombres déjà réécrits (`spoken`). Pur.
 */
import { NUM_WORDS_RE, numOf } from "./spoken.js";

/** @typedef {import("../domain/measures.js").MeasureId} MeasureId */
/** Une mesure dite, en centimètres. @typedef {{ zone: MeasureId, cm: number, start: number, end: number }} TapeRead */
/**
 * Ce qui parle d'un tour sans se noter : `autre` : un tour que l'app ne suit pas (« tour de mollet 38 ») ; `deux` : la même mesure
 * une seconde fois (l'autre jambe, l'autre bras) ; `hauteur` : « taille 170 cm » ; sans précision : le chiffre du jour manque.
 * @typedef {{ start: number, end: number, tape?: 'autre'|'deux'|'hauteur', tour?: MeasureId }} TapeMiss
 */

/** Les mots de chaque tour : le ventre et le nombril se mesurent à la taille, les fesses aux hanches. @type {[MeasureId, string][]} */
const WORDS = [["taille", "tailles?|ventre|nombril|abdominal"], ["hanches", "hanches?|fesses?|fessiers?|bassin"], ["poitrine", "poitrine|buste|torse|pectoraux|pecs?"], ["cuisse", "cuisses?"], ["bras", "bras|biceps"]];
const ANY = WORDS.map(([, w]) => w).join("|");
/** Ce qui annonce une liste de tours : rien de plus à comprendre une fois les tours lus. */
export const TAPE_WORDS = /\b(?:(?:voici|voila|et) )?(?:(?:j'ai |jai )?(?:pris |note |fait |refait )?(?:mes |les )?(?:mensurations?|mesures)|(?:je me suis )?mesuree?)(?: (?:du jour|de ce matin|ce matin|aujourd'hui))?\b ?:?/g;
/** Des tours qui existent, mais que l'app ne suit pas. */
const OTHER = "avant[- ]bras|mollets?|cous?|poignets?|chevilles?|epaules?|genoux?|tete|dos";
const SIDE = String.raw`(?: (?:droite?|gauche))?`;
/** @param {string} w @returns {MeasureId} */
const zoneOf = w => /** @type {[MeasureId, string]} */ (WORDS.find(([, re]) => new RegExp(`^(?:${re})$`).test(w)))[0];

/** « Tour de taille », « mon tour des hanches », « tour abdominal ». */
const TOUR = new RegExp(String.raw`\b(?:(?:mon|le|ton|un|son) )?tours? (?:(?:de|du|des|2) (?:(?:ma|mon|mes|la|le|les|l') ?)?|d')?(?:(${OTHER})|(${ANY}))${SIDE}(?![a-z])`, "g");

/** Un nombre et son unité : « 82 », « 82.5 cm », « 34 pouces », « 1 m 02 », « 0.82 m ». Jamais des kilos, une note, des répétitions. */
const UNIT = String.raw`(?: ?(cm|centimetres?|pouces?)\b)?`;
const NUMBER = String.raw`(?:(?:(\d|un) ?m(?:etres?)? ?(\d{1,2}|${NUM_WORDS_RE})(?! ?\/)(?: ?(?:cm|centimetres?))?\b)|(\d\.\d{1,2}) ?m(?:etres?)?\b|(\d{1,3}(?:\.\d{1,2})?|${NUM_WORDS_RE})${UNIT})`;
/** Ce qui suit un nombre et dit que ce n'en est pas un tour. */
const NOT_CM = String.raw`(?! ?(?:\d|\.\d|\/|%|x ?\d|kg|kilos?|kilogrammes?|sur 10|pour cent|series?|fois|reps?|repetitions?|s\b|sec|min|mn|h\b|heures?|km|m\b|metres?|g\b|grammes?|kcal|calories?|litres?|ans?\b|jours?|semaines?|mois|pas\b|euros?))`;
/** Entre le tour et son nombre : « est à », « : », « fait », « passé de 84 à ». */
const JOIN = String.raw`(?: ?(?:[:=–-]|est|et de|a|de|fait|font|c'est|mesure|mesuree?|note|environ|a peu pres|toujours|encore|maintenant|aujourd'hui|ce matin|ce soir|autour de|passee? (?:de ${NUMBER.replace(/\((?!\?)/g, "(?:")} )?a|(?:descendue?|tombee?|remontee?|montee?|arrivee?|baissee?|diminuee?|augmentee?) a|donne|je suis a|j'ai|j'en suis a)(?= |\d|$))* ?`;
/** « 82 de tour de taille », « 82 cm pour le tour de taille », « 82 au tour de taille ». */
const LINK = String.raw` (?:de|d'|en|au|pour(?: le| mon)?|comme|sur le)(?: mon| le)? ?`;

/** Un écart, un but, un vieux chiffre : pas la mesure du jour. */
const CHANGE = /\b(?:perdu|perds|pris|gagne|repris|moins|en plus|de plus|baisse|diminue|reduit|fondu|augmente|minci|grossi|maigri|difference|ecart)\b|[+-] ?\d/;
export const NOT_NOW = /\b(?:il y a|avant(?! (?:le|la|de|d'|mon|ma)\b)|l'an dernier|l'annee derniere|a l'epoque|objectifs?|but|ideal|vise|cible|voudrais|voulais|aimerais|souhaite|je veux|faudrait|au debut|au depart|avais|etait|faisais)\b/;

/** Le verbe d'un écart, autour du tour : « j'ai perdu (2 cm de) tour de taille », « mon tour de taille a encore baissé de 2 cm ». */
const LOST = /(?:(?:j'ai|jai|j'avais|je|on a) )?(?:(?:encore|bien|deja|enfin|presque|deja) )*(?:perdu|perds|pris|prends|gagne|repris|reperdu|fondu)(?: (?:encore|presque|environ|au moins|plus de|a peu pres|deja|bien))*(?: (?:de|du|en|au))? ?$/;
const MOVED = /^ (?:(?:a|n'a|est|n'est|s'est|ne) )*(?:(?:encore|bien|pas|toujours|un peu|beaucoup|enfin|vraiment|deja|tres) )*(?:augmentee?|baissee?|diminuee?|fondue?|bougee?|changee?|reduite?|minci|grossi|descendue?|remontee?|montee?|stagne|stable)(?: (?:d'|de )?(?:(?:\d{1,2}(?:\.\d)?|une?|deux|trois|quatre|cinq) ?(?:cm|centimetres?)\b|un peu|beaucoup))?(?![a-z])/;

/** Mots qui peuvent accompagner une liste de tours : « et », « j'ai », « le bras »… */
const FILL = "et|puis|donc|alors|aussi|j'ai|pris|note|refait|je|fais|suis|a|de|du|en|le|la|les|mon|ma|mes|mes mesures|mensurations?|mesures?|tours?|:|=|cm|ce matin|aujourd'hui|ce soir|voila|voici|prises?|notees?|du jour|jour|est|sont|font|fait|pesee|poids|pese|\\d{2,3}(?:\\.\\d{1,2})? ?(?:kg|kilos?)";

/** Le nombre lu, en centimètres (à 0,1 près). @param {RegExpMatchArray} m @param {number} k premier groupe de NUMBER @returns {{ cm: number, unit: boolean }} */
function cmOf(m, k) {
  const [meters, more, dec, n, unit] = m.slice(k, k + 5);
  const v = meters ? 100 * numOf(meters) + numOf(more) : dec ? Number(dec) * 100 : numOf(n) * (unit && /^pouce/.test(unit) ? 2.54 : 1);
  return { cm: Math.round(v * 10) / 10, unit: !!(meters || dec || unit) };
}
/** Le morceau de phrase autour d'un endroit du texte. @param {string} s @param {number} at */
const around = (s, at) => { const a = s.lastIndexOf("|", at - 1) + 1, b = s.indexOf("|", at); return s.slice(a, b < 0 ? s.length : b); };

/** « Taille 82 » ou « 82 de taille », seuls ou à la suite : tout le morceau, rien d'autre. */
const PAIR = new RegExp(String.raw`(?:(?<![a-z-])(${ANY})${SIDE}${JOIN}${NUMBER}${NOT_CM}|${NUMBER}${NOT_CM} (?:de |au |pour (?:la |le |les )?)(${ANY})${SIDE}(?![a-z]))`, "g");
const ONLY_FILL = new RegExp(String.raw`^(?: |(?<![a-z'])(?:${FILL})(?![a-z']))*$`);

/**
 * Les mesures dites, et ce qui parle d'un tour sans pouvoir se noter. `dated` : le jour est dit ailleurs (« hier j'étais à 84 »).
 * @param {string} s @param {boolean} [dated] @returns {{ reads: TapeRead[], misses: TapeMiss[] }}
 */
export function readTape(s, dated = false) {
  /** @type {TapeRead[]} */
  const reads = [];
  /** @type {TapeMiss[]} */
  const misses = [];
  const free = (/** @type {number} */ a, /** @type {number} */ b) => ![...reads, ...misses].some(x => a < x.end && b > x.start);
  /** @param {MeasureId} zone @param {number} cm @param {number} start @param {number} end */
  const add = (zone, cm, start, end) => { if (reads.some(x => x.zone === zone)) misses.push({ start, end, tape: "deux", tour: zone }); else reads.push({ zone, cm, start, end }); };
  const old = (/** @type {string} */ t) => NOT_NOW.test(dated ? t.replace(/\b(?:avais|etait|faisais)\b/g, "") : t);

  for (const m of s.matchAll(TOUR)) {
    const start = m.index || 0, end = start + m[0].length;
    if (!free(start, end)) continue;
    const before = new RegExp(String.raw`${NUMBER}(?: (?:de|en) (?:moins|plus))?${LINK}$`).exec(s.slice(0, start));
    const after = new RegExp(String.raw`^${JOIN}(?:\| ?)?${NUMBER}${NOT_CM}`).exec(s.slice(end));
    const back = before && free(before.index, start) ? before : null, hit = back || after;
    const a = back ? back.index : start, b = back ? end : after ? end + after[0].length : end;
    const text = around(s, start);
    if (m[1]) { misses.push({ start: a, end: b, tape: "autre" }); continue; }
    // « Perdu 2 cm de tour de taille », « −2 cm au tour de taille » : l'écart est juste avant ; « il a baissé de 2 cm » : `JOIN` ne passe pas.
    const lead = back ? around(s, a).slice(0, a - (s.lastIndexOf("|", a - 1) + 1)) : "";
    if (!hit || old(text) || (back && CHANGE.test(`${lead.slice(-24)}${back[0]}`)) || cmOf(hit, 1).cm < 12) {
      const lost = LOST.exec(s.slice(0, a)), moved = hit === after && after ? null : MOVED.exec(s.slice(b));
      misses.push({ start: lost && free(lost.index, a) ? lost.index : a, end: b + (moved ? moved[0].length : 0), tour: zoneOf(m[2]) });
      continue;
    }
    add(zoneOf(m[2]), cmOf(hit, 1).cm, a, b);
  }

  // Sans le mot « tour » : une liste de mensurations. Il faut qu'un autre mot le dise : « mensurations », un tour nommé, des centimètres,
  // la taille et les hanches ensemble (« cuisses 40, bras 30 » peut être une séance) ; ou un chiffre qui ne peut rien être d'autre :
  // « taille 82 » (sous 55 : un vêtement ; dès 140 : sa hauteur), « hanches 98 ».
  /** @type {{ zone: MeasureId, cm: number, unit: boolean, start: number, end: number }[]} */
  const list = [];
  let at = 0;
  for (const part of s.split("|")) {
    const from = at;
    at += part.length + 1;
    /** @type {typeof list} */
    const here = [];
    let rest = part;
    for (const m of part.matchAll(PAIR)) {
      const a = from + (m.index || 0), first = m[1] !== undefined, n = cmOf(m, first ? 2 : 7 - 0), zone = zoneOf(first ? m[1] : m[12]);
      if (!free(a, a + m[0].length)) continue;
      here.push({ zone, ...n, start: a, end: a + m[0].length });
      rest = rest.replace(m[0], " ".repeat(m[0].length));
    }
    if (here.length && ONLY_FILL.test(rest) && !old(part)) list.push(...here);
  }
  const said = /\bmensurations?\b|\bmes mesures\b|\bmetre (?:ruban|de couture)\b/.test(s) || reads.length > 0;
  const zones = new Set(list.map(x => x.zone)), pair = zones.has("taille") && zones.has("hanches");
  const sure = list.some(x => (x.zone === "taille" && x.cm >= 55 && x.cm < 140) || (x.zone === "hanches" && x.cm >= 65 && x.cm < 200));
  // « Bras 31 », tout seul : rien d'autre dans le texte.
  const alone = list.length === 1 && s.split("|").filter(p => p.trim()).length === 1;
  for (const x of list) {
    if (x.zone === "taille" && x.cm >= 140 && x.cm < 230) misses.push({ start: x.start, end: x.end, tape: "hauteur" });
    else if (said || pair || sure || x.unit || (list.some(y => y.unit) && zones.size > 1)) add(x.zone, x.cm, x.start, x.end);
    // « Poitrine 95 » : un tour, ou une charge ? À redire en entier.
    else if ((x.zone === "poitrine" && x.cm >= 70 && x.cm <= 150) || (alone && ((x.zone === "cuisse" && x.cm >= 35 && x.cm <= 90) || (x.zone === "bras" && x.cm >= 20 && x.cm <= 60)))) misses.push({ start: x.start, end: x.end, tour: x.zone });
  }
  return { reads: reads.sort((a, b) => a.start - b.start), misses: misses.sort((a, b) => a.start - b.start) };
}
