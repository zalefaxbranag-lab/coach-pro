// @ts-check
/* Lire une liste d'élèves collée telle quelle (notes, messages, tableur) : une personne par ligne. De chaque ligne : le
   prénom, le nom, le numéro, le prix et sa formule, l'objectif, le format. Rien n'est deviné en silence, rien n'est perdu :
   ce qui n'est pas compris se voit et part en note privée (« En note : mardi 18 h »), une personne déjà suivie ou écrite deux
   fois est décochée. Fonctions pures. */
import { cleanPhone, phoneIn, phoneOf, showPhone, worldPhone } from "../../lib/phone.js";
import { firstNameness, goesWith } from "./first-names.js";
import { COUNTED, goesOn, idle, says } from "./invite-words.js";

/** @typedef {import("../../lib/types.js").GoalType} GoalType */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {'mensuel'|'forfait'|'seance'} Formula */
/** @typedef {'distance'|'presentiel'|'hybride'} Format */
/**
 * Pourquoi une ligne n'est pas cochée d'office : le prénom manque, la personne est déjà suivie, l'est peut-être (même prénom,
 * et rien pour trancher), ou est écrite plus haut ; la ligne nomme deux personnes ; ou c'est une note.
 * @typedef {'prenom'|'deja'|'peutetre'|'double'|'deux'|'note'} Issue
 */
/**
 * Une personne lue. `from`–`to` : ses lignes dans le texte ; `text` : la première, telle que collée. `price` null : pas
 * écrit. `left` : ce que la ligne disait d'autre (mis dans les notes privées du coach). `twin` : qui est en cause (l'élève déjà suivi, la personne plus
 * haut), ou l'élève qui a le même prénom et un autre numéro (deux personnes : un nom les distinguera). `sure` : quelque chose dit
 * lequel est le prénom ; sinon, seul l'ordre de la ligne.
 * @typedef {{ key: string, from: number, to: number, text: string, firstName: string, lastName: string, phone: string, price: number|null,
 *   formula: Formula|null, sessions: number|null, goal: GoalType|null, format: Format|null, left: string,
 *   issue: Issue|null, twin: string, sure: boolean }} Person
 */
/** Ce que dit le titre d'un paquet de lignes. @typedef {Pick<Person, 'price'|'formula'|'sessions'|'goal'|'format'>} Section */
/** Colonnes d'un tableau collé avec ses titres : le rang de chacune, -1 si elle n'y est pas.
 * @typedef {{ first: number, last: number, phone: number, price: number, sessions: number }} Columns */

/** Une liste à la fois : au-delà, « colle la suite après ». */
export const LIST_MAX = 60;

/** Sans accents, en minuscules, un seul espace. @param {string} s */
const fold = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Pour comparer deux noms, même écrits dans un autre alphabet. @param {string} s */
const plain = s => fold(s) || s.trim().toLowerCase();

/** Objectifs écrits en toutes lettres : reconnus partout, même collés au prénom (« Nadia perte de poids »). @type {[RegExp, GoalType][]} */
const GOALS_CLEAR = [
  [/(?<!\p{L})(?:perte? de (?:poids|gras)|perdre (?:du poids|du ventre|\d+ ?(?:kg|kilos?))|mincir|maigrir|s[èe]che|(?:weight|fat) loss|lose weight)(?!\p{L})/iu, "perte_de_poids"],
  [/(?<!\p{L})(?:prise? de (?:muscles?|masse)|prendre (?:du muscle|de la masse)|hypertrophie|muscu(?:lation)?|(?:muscle|weight) gain|build muscle|hypertrophy)(?!\p{L})/iu, "prise_de_muscle"],
  [/(?<!\p{L})(?:remise en forme|reprise du sport|se remettre en forme)(?!\p{L})/iu, "remise_en_forme"],
  [/(?<!\p{L})bien[- ][êe]tre(?!\p{L})/iu, "sante_bien_etre"],
  [/(?<!\p{L})(?:course à pied|running|semi[- ]marathon|marathon|trail)(?!\p{L})/iu, "course"],
  [/(?<!\p{L})(?:hyrox|crossfit|comp[ée]tition)(?!\p{L})/iu, "performance"],
  [/(?<!\p{L})powerlifting(?!\p{L})/iu, "force"],
];
/** Les mêmes en un mot, reconnus seulement seuls entre deux séparateurs (« Dos Santos » est un nom). @type {[RegExp, GoalType][]} */
const GOALS_ALONE = [
  [/^(?:poids|minceur|affiner|silhouette)$/, "perte_de_poids"], [/^(?:muscles?|masse|volume)$/, "prise_de_muscle"], [/^(?:force|strength)$/, "force"],
  [/^(?:reprise|forme|debutante?|general fitness)$/, "remise_en_forme"], [/^(?:sante|dos|posture|mobilite|senior)$/, "sante_bien_etre"], [/^(?:course|courir|cardio|10 ?km|semi)$/, "course"],
  [/^(?:performance|perf)$/, "performance"],
];
/** @type {[RegExp, Format][]} */
const FORMATS = [
  [/(?<!\p{L})(?:(?:en |à |a )?(?:pr[ée]sentiel|domicile|salle))(?!\p{L})/iu, "presentiel"],
  [/(?<!\p{L})(?:(?:à |a )?distance|en ligne|(?:en )?visio)(?!\p{L})/iu, "distance"],
  [/(?<!\p{L})hybride(?!\p{L})/iu, "hybride"],
];

/** Titres de colonnes d'un tableur, en français ou en anglais (export d'une autre app, des contacts). */
const HEAD = new RegExp(`^(?:${["n|no|id|prenoms?|noms?(?: complet| de famille| prenom| et prenom)?|prenom(?: et)? nom|clients?|eleves?|athletes?|(?:first|last|middle|given|family|full|client)? ?names?|surname|nickname|phonetic .*",
  "(?:n |no )?(?:tel|telephones?|portables?|mobiles?|gsm|numeros?|phones?|cell)(?: .*)?|e ?mails?(?: .*)?|courriels?|adresse.*|address.*|ville|city|age|sexe|gender|birthday|dates?.*",
  "(?:tarifs?|prix|price|rate)(?: .*)?|montant|formules?|paiement|reglement|(?:nb )?seances?|sessions?|objectifs?|goals?|formats?|niveau|creneaux?|jours?|horaires?|heures?|notes?|commentaires?|remarques?|statut|status|labels?|tags?"].join("|")})$`);
/** Des titres séparés par de simples espaces : « Nom Prénom Téléphone Tarif ». */
const HEAD_WORDS = /^(?:et |n )?(?:prenoms?|noms?)(?: (?:et|n|prenoms?|noms?|tel|telephones?|portables?|mobiles?|numeros?|tarifs?|prix|objectifs?|formules?|e|mails?|age|ville|seances?|statut|notes?))+$/;
/** Une étiquette seule sur sa ligne (fiche contact copiée : « mobile », puis le numéro). */
const LABEL_ALONE = /^(?:tel|telephone|portable|mobile|gsm|numero|phone|cell|iphone|principal|travail|bureau|fixe|home|work|mycontacts|tarif|prix|objectif|formule|prenom|nom|e ?mail|courriel|adresse)$/;
/** Messages copiés d'une conversation : « [20/12/2026 18:32] Léa : … », « 20/12/2026 18:32 - Léa : … ». */
const CHAT = /^\s*(?:\[[^\]]*\d{1,2}:\d{2}[^\]]*\]|\d{1,2}\/\d{1,2}\/\d{2,4},?\s*(?:à\s*)?\d{1,2}:\d{2}\s*-)\s*(?:[^:]{1,40}:(?=\s|$))?/u;
/** Une ligne qui annonce les suivantes, sans nommer personne : « Mes élèves », « Liste clients 2026 ». */
const TITLE = /^(?:(?:mes|les|nos|nouveaux|nouvelles|anciens|liste|planning|suivi|total)\b.*\b)?(?:eleves?|clients?|clientes?|athletes?|adherents?|coaches|coachings?|liste|planning|total)\b/;
/** Un mot qui n'est jamais un prénom ni un nom : le nom s'arrête avant (« Nadia veut reprendre »). En tête de ligne : une note. */
const STOP = /^(?:veu[tx]|voudrait|cherche|souhaite|dispo(?:nible)?|pour|avec|sans|dans|chez|sur|est|pas|qui|que|depuis|doit|prend|vient|revient|reprend|bless[ée]e?|enceinte|ancien(?:ne)?|nouve(?:au|l|lle)|amie?|copine|copain|s[œo]e?ur|fr[èe]re|mari|femme|fille|fils|maman|papa|m[èe]re|p[èe]re|duo|couple|groupe|solo|cours|suivie?|coaching|programme|bilan|essai|d[ée]j[àa]|pay[ée]e?s?|impay[ée]e?s?|r[ée]gl[ée]e?s?|ok|ch[èe]que|virement|esp[èe]ces|liquide|cb|rappeler|rappel|appeler|envoyer|relancer|voir|demander|penser|noter|attention|matin|midi|soir|apr[èe]s-midi|aprem|les|par|chaque|tou(?:s|te|tes)|n[ée]e?|ttc|ht|nutrition|di[èe]te|r[ée]gime|repas|s[ée]ances?|reste|pause|vacances|arr[êe]t(?:[ée]e?)?|contact|whatsapp|insta(?:gram)?|facebook|rdv|anniv(?:ersaire)?|deux|trois|quatre|fois)$/iu;
/** « Tél : 06… », « Tarif : 90 € » : l'étiquette ne dit rien de plus que ce qui suit. */
const LABEL = /(?<![\p{L}\d])(?:t[ée]l(?:[ée]phone)?|portable|mobile|gsm|num[ée]ro|tarif|prix|objectif|formule|pr[ée]nom|nom|e-?mail|courriel)\s*[.:]+/giu;
/** Début d'un nom de famille en plusieurs mots : « Dos Santos Maria », « Le Goff Yann ». */
const PARTICLE = /^(?:le|la|de|du|des|dos|da|di|del|van|von|el|al|ben|saint|sainte|st)$/i;
/** Puces, cases à cocher et numéros de ligne : « - », « [x] », « 3. », « 1/ », « (12) », « 4 Nadia ». */
const BULLET = /^(?:[\s\-–—•*·▪◦●○‣>→☐☑✓✗+]|\[[ x✓✔]?\])*(?:(?:n°\s*)?\(?\d{1,3}\s*[.)\]°:/-]+\s*|\d{1,3}\s+(?=\p{L}))?[\s\-–—•*]*/iu;
const DAY = "(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?|(?:lun|mar|mer|jeu|ven|sam|dim)\\.|(?:lun|mar|mer|jeu|ven|dim)(?=\\s*\\d{1,2}\\s*[h:]))(?:\\s+(?:matin|midi|soir|apr[èe]s-midi|aprem))?";
const HOUR = "(?:\\d{1,2} ?h(?: ?\\d{2}(?!\\d))?|\\d{1,2}:\\d{2})", SLOT = `${DAY}(?!\\p{L})(?:[ ,]*(?:(?:à|a|de) +)?${HOUR}(?: *(?:[-–à]|et) *${HOUR})?)?`;
/** Un créneau : « mardi 18 h », « dispo lundi soir et jeudi », « tous les mercredis 12 h-13 h ». */
const SLOTS = new RegExp(`(?<!\\p{L})(?:(?:dispo(?:nible)?|le|les|tous|chaque)\\s+)*${SLOT}(?: *(?:et|ou|[,/+&-]) *(?:le +)?${SLOT})*`, "giu");
const MONTH = "(?:janv(?:ier)?|f[ée]vr?(?:ier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|ao[ûu]t|sept(?:embre)?|oct(?:obre)?|nov(?:embre)?|d[ée]c(?:embre)?)\\.?(?!\\p{L})", SINCE = "(?:(?:n[ée]e?|anniv(?:ersaire)?|depuis|inscrite?|arriv[ée]e?|d[ée]but|fin|mi|le|en|au|du)[\\s-]+)";
/** Une date en lettres : « depuis janvier 2025 », « le 14 janvier » (« Avril » tout court est un prénom). */
const DATE_WORDS = new RegExp(`(?<!\\p{L})(?:${SINCE}+(?:\\d{1,2}(?:er)?\\s+)?${MONTH}(?:\\s+(?:19|20)\\d{2})?|\\d{1,2}(?:er)?\\s+${MONTH}(?:\\s+(?:19|20)\\d{2})?|${MONTH}\\s+(?:19|20)\\d{2}|${SINCE}+(?:19|20)\\d{2}(?!\\d))`, "giu");
/** Ce qui annonce un groupe : « Lundi 18 h : », « Groupe A - ». */
const GROUP = new RegExp(`^\\s*(?:(?:${DAY}|\\d{1,2}\\s*[h:]\\s*(?:\\d{2})?|groupes?(?:\\s+[\\p{L}\\d]{1,12})?|small group|et|[-–/&,à])\\s*)+(?:[:>→]|(?<=\\s)[-–])\\s*`, "iu");

/** Prix : « 120 € », « 1 200 euros », « 59,90 € / mois », « €120 », « 120/mois ». Ce qui suit dit la formule. */
const UNIT = "(?:\\s*(?:/|par|la|le|(?:de )?l['’]|du|à la|chaque|pour|les)?\\s*(\\d{1,2}\\s*mois|mois|mensuel(?:le)?|s[ée]ances?|cours|h(?:eure)?|forfait|pack|semaine|sem|trimestre|ann[ée]e|an)(?!\\p{L}))?";
const AMOUNT = "(\\d{1,3}(?: \\d{3})+|\\d{1,5})(?:[.,](\\d{1,2}))?(?!\\d)";
const MONEY = [
  new RegExp(`(?<![\\d.,])${AMOUNT}\\s*(?:€|euros?(?!\\p{L})|eur(?!\\p{L}))${UNIT}`, "iu"),
  new RegExp(`€\\s*${AMOUNT}${UNIT}`, "iu"),
  new RegExp(`(?<![\\d.,])(2[5-9]|[3-9]\\d|\\d{3,5})()e(?!\\p{L})${UNIT}`, "iu"), // « 120e », pas « Paris 15e »
  /(?<![\d.,])(\d{2,5})(?:[.,](\d{1,2}))?\s*(?:\/|par|(?:à )?la|le|chaque)\s*(m(?:ois)?|s[ée]ances?|cours|h(?:eure)?)(?!\p{L})/iu,
];
/** Une autre monnaie que l'euro : l'app ne sait pas la facturer. */
const FOREIGN = /(?<![\d.,])(?:\d+(?:[ .,]\d+)*\s*(?:chf|francs?|frs?|\$|£|dhs?|mad|dt|tnd|cad|usd|gbp|f ?cfa|xof|xpf)(?![\p{L}\d])|(?:\$|£|chf)\s*\d+(?:[.,]\d+)?)(?:\s*(?:\/|par)\s*\p{L}+)?/giu;
/** « mois » → mensuel… ; null : une durée que l'app ne facture pas (semaine, an). @param {string|undefined} u @returns {Formula|null|undefined} */
const formulaOf = u => (!u ? undefined : /^m/i.test(u) ? "mensuel" : /^(?:s[ée]an|cours|h)/i.test(u) ? "seance" : /^(?:forf|pack)/i.test(u) ? "forfait" : null);
/** Un nombre sans « € » est un prix plausible entre 10 et 3 000 (« 7 », « 75011 » n'en sont pas), et pas une année. @param {number} n */
const pricey = n => n >= 10 && n <= 3000 && !(n >= 1930 && n <= 2099);

/** Tout en capitales (« BERNARD »), pas une initiale (« D. »). @param {string} w */
const caps = w => /\p{Lu}.*\p{Lu}/u.test(w) && w === w.toLocaleUpperCase("fr");
/** Écrit avec soin (« McKenzie ») : gardé tel quel ; tout en minuscules ou en capitales : remis en forme (« DUPONT » → « Dupont »). @param {string} w */
function nice(w) {
  const low = w.toLocaleLowerCase("fr");
  if (w !== low && w !== w.toLocaleUpperCase("fr")) return w;
  return low.replace(/(^|[-'’.])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase("fr"));
}
/** Nom de famille : « de la Tour », mais « Le Goff ». @param {string[]} words */
const niceLast = words => words.map((w, i) => {
  const low = w.toLocaleLowerCase("fr");
  if (w !== low && !caps(w)) return w;
  return low === "de" || (/^(?:la|le|les|du|des)$/.test(low) && i > 0 && words[i - 1].toLocaleLowerCase("fr") === "de") ? low : nice(w);
}).join(" ");

/**
 * Où est le prénom ? Un prénom connu le dit (« Dupont Sophie »), puis un nom en capitales (« BERNARD Nadia ») sauf s'il a tout d'un
 * prénom (« KARIM benali »), puis une particule en tête (« Dos Santos Maria »). Sinon l'ordre de la ligne : `sure` faux, et `flip` décide.
 * @param {string[]} words @param {boolean} flip @returns {{ first: string[], last: string[], sure: boolean, np?: boolean }} `np` : le nom était écrit d'abord
 */
function orderOf(words, flip) {
  const n = words.length;
  if (n < 2) return { first: words, last: [], sure: true };
  // « SAMIRA B. » : une initiale n'est pas un prénom, l'ordre reste celui de la ligne.
  const up = words.filter(caps), rest = words.filter(w => !caps(w)), top = (/** @type {string[]} */ l) => Math.max(...l.map(firstNameness));
  if (up.length && rest.some(w => /\p{L}.*\p{L}/u.test(w))) {
    const small = rest.every(w => w === w.toLocaleLowerCase("fr")), shout = small ? top(up) > top(rest) : top(up) === 2 && top(rest) < 2;
    return { first: shout ? up : rest, last: shout ? rest : up, sure: true, np: shout === rest.includes(words[0]) };
  }
  const lead = n > 2 && goesWith(words[0], words[1]) ? 2 : 1, tail = n > 2 && goesWith(words[n - 2], words[n - 1]) ? 2 : 1;
  const a = firstNameness(words[0]), b = firstNameness(words[n - 1]);
  if (a > b || /^\p{L}\.?$/u.test(words[n - 1])) return { first: words.slice(0, lead), last: words.slice(lead), sure: true, np: false };
  if (!a && b) return { first: words.slice(-tail), last: words.slice(0, -tail), sure: true, np: true };
  if (n > 2 && PARTICLE.test(words[0])) return { first: words.slice(2), last: words.slice(0, 2), sure: true, np: true };
  return flip ? { first: words.slice(-tail), last: words.slice(0, -tail), sure: false } : { first: words.slice(0, lead), last: words.slice(lead), sure: false };
}
/**
 * Prénom et nom d'une cellule, remis en forme ; « Mme Bernard » reste d'un seul tenant. `flip` : dans cette liste, le nom est écrit
 * avant le prénom, là où rien d'autre ne le dit.
 * @param {string} cell @param {boolean} [flip] @returns {{ firstName: string, lastName: string }}
 */
export const splitName = (cell, flip = false) => { const { firstName, lastName } = nameIn(cell, flip); return { firstName, lastName }; };
/** @param {string} cell @param {boolean} flip @returns {{ firstName: string, lastName: string, sure: boolean, np?: boolean }} */
function nameIn(cell, flip) {
  let words = cell.split(/\s+/).map(w => w.replace(/^[^\p{L}\d]+|[^\p{L}\d.]+$/gu, "")).filter(Boolean);
  if (/^(?:mm?e|mlle|mr?|monsieur|madame)\.?$/i.test(words[0] || "")) {
    if (words.length === 2) return { firstName: `${nice(words[0])} ${nice(words[1])}`, lastName: "", sure: true };
    if (words.length > 2) words = words.slice(1);
  }
  if (!words.length || !/\p{L}/u.test(words.join(""))) return { firstName: "", lastName: "", sure: true };
  const { first, last, sure, np } = orderOf(words, flip);
  // Deux capitales (« JB ») : un surnom, laissé tel quel.
  return { firstName: first.map(w => (/^\p{Lu}{2}$/u.test(w) && (!last.length || firstNameness(w)) ? w : nice(w))).join(" "), lastName: niceLast(last), sure, np };
}

/** Une ligne de titres de colonnes ? @param {string[]} cells @returns {Columns|null} */
function headOf(cells) {
  const names = cells.map(fold), full = names.filter(Boolean), known = full.filter(n => HEAD.test(n));
  if (full.length < 2 || full.some(n => /\d/.test(n) && !HEAD.test(n)) || known.length * 2 < full.length) return null;
  const at = (/** @type {RegExp} */ re) => names.findIndex(n => re.test(n));
  const first = at(/^(?:prenoms?|(?:first|given) ?names?)$/), last = at(/^(?:noms?(?: de famille)?|(?:last|family) ?names?|surname)$/);
  const all = at(/^(?:noms? (?:complet|prenom|et prenom)|prenom(?: et)? nom|clients?|eleves?|athletes?|(?:full|client)? ?names?)$/);
  if (first < 0 && last < 0 && all < 0) return null;
  return { first: first >= 0 ? first : all >= 0 ? all : last, last: first >= 0 ? last : -1,
    phone: at(/^(?:n |no )?(?:tel|telephones?|portables?|mobiles?|gsm|numeros?|phones?|cell)\b/), price: at(/^(?:tarifs?|prix|montant|price|rate)\b/), sessions: at(/^(?:nb )?(?:seances?|sessions?)$/) };
}
/** Les cellules d'une ligne : tabulations, points-virgules, virgules (pas celle de « 59,90 »), tirets et deux-points entre espaces. @param {string} s */
const cellsOf = s => s.split(/[\t;|•·=]|(?<!\d),|,(?!\d)|\s[-–—/]+(?=\s|$)|\s?:(?=\s|$)/).map(c => c.replace(/\s+/g, " ").trim());

const CAPITAL = "\\p{Lu}[\\p{L}'’-]+(?:\\s+\\p{Lu}[\\p{L}'’-]+)*";
/** Un nom, un nombre, un autre nom, un autre nombre (ou, après un tiret, un autre numéro). */
const TWO = new RegExp(`^\\P{N}*\\p{Lu}\\p{L}+\\P{N}*\\d.*?(?:\\d|€|euros?)(?:\\s+(?=${CAPITAL}\\s+\\+?\\d)|\\s*[-–,;/]\\s*(?=${CAPITAL}\\s*[:,]?\\s*(?:\\+\\d|0)\\d(?:[\\s.-]*\\d){7}))(${CAPITAL})`, "u");
const ONE_NAME = /^\p{L}[\p{L}'’.-]*(?: \p{L}[\p{L}'’.-]*){0,2}$/u;
/**
 * Une ligne qui ne fait que citer des gens (« Nadia, Marc et Paul », « Lundi 18 h : Zoé, Tom ») : leurs noms ; sinon null. Au
 * milieu d'une liste, « Nadia, Bernard » peut être une seule personne : il en faut trois, en un mot, ou un groupe annoncé.
 * @param {string} raw @param {boolean} alone c'est toute la liste
 */
function namesOf(raw, alone) {
  const body = raw.replace(GROUP, ""), grouped = body !== raw, few = grouped || (alone && /[,;]/.test(body)) ? 2 : 3;
  if (/[\d€@\t|]/.test(body)) return null;
  const cells = body.replace(BULLET, "").replace(/[\s,;]+$/, "").split(alone || grouped ? /[,;]|\s[-–/]\s|\s(?:et|&|\+)\s/i : /,\s|\s[-–/]\s|\s(?:et|&|\+)\s/i).map(c => c.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (cells.length < few || (!grouped && !(alone ? /[,;]|\s[-–/]\s/ : /,\s|\s[-–/]\s/).test(body))) return null;
  const upper = /^\p{Lu}/u.test(cells[0]);
  return cells.every(c => ONE_NAME.test(c) && (!upper || /^\p{Lu}/u.test(c)) && (alone || grouped || !/ /.test(c) || / \p{L}\.?$/u.test(c)) && !c.split(" ").some((x, i, l) => STOP.test(x) || says(l, i, STOP))
    && ![...GOALS_CLEAR, ...FORMATS].some(([re]) => re.test(c)) && !GOALS_ALONE.some(([re]) => re.test(fold(c)))) ? cells : null;
}

/**
 * Ce que dit une ligne, sans la comparer aux autres. null : rien à lire (vide, trait, « Lundi : », « Mes élèves », un total).
 * Un e-mail seul sur sa ligne : rien que `left`.
 * @param {string} raw @param {{ code: string, head: Columns|null, flip: boolean }} o `code` : pays du coach (`homeOf`)
 */
function readLine(raw, { code, head, flip }) {
  /** @type {string[]} */
  const left = [];
  let s = raw.normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\ufe0f\u20e3]/g, "").replace(/\p{Extended_Pictographic}/gu, " ").replace(/"/g, "");
  const whole = s;
  /** Retire ce qui correspond, en le mettant de côté. @param {RegExp} re */
  const drop = re => { s = s.replace(re, x => { left.push(x.trim()); return " "; }); };
  drop(/(?:https?:\/\/|www\.)\S+/gi);
  drop(/[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.\p{L}{2,}|(?<![\p{L}\d])@[\p{L}\d._]+/gu);
  const web = left.length > 0;
  s = s.replace(LABEL, " ");
  s = s.replace(/_/g, " ");
  // Les dates d'abord : « 12.03.1990 » ne doit pas passer pour un numéro, ni « janvier 2025 » pour un prix.
  drop(/(?:(?<!\p{L})(?:n[ée]e?|inscrite?|arriv[ée]e?|depuis|anniv(?:ersaire)?)\.?\s*(?:le|en|depuis|:)?\s*)?(?<![\d./-])\d{1,2}([./-])\d{1,2}\1(?:\d{4}|\d{2})(?!\d|[./-]\d)/giu);
  drop(DATE_WORDS);
  // « Nadia 120 Marc 90 » : un nom entre deux nombres, après un premier nom. Plusieurs personnes sur la ligne.
  const between = head ? null : TWO.exec(s.replace(new RegExp(`${DAY}|\\d{1,2}\\s*[h:]\\s*\\d{0,2}`, "giu"), " "));
  const several = !!between && !STOP.test(between[1]) && !LABEL_ALONE.test(fold(between[1]));
  let phone = "";
  for (let p = phoneIn(s); p; p = phoneIn(s)) { if (phone) left.push(showPhone(p.phone)); else phone = p.phone; s = p.rest; }
  // Tableur : le « 0 » (ou le « + ») du début a sauté.
  if (!phone && code === "33") s = s.replace(/(?<!\d)(?:33)?([67]\d{8})(?!\d)/, (_, n) => { phone = cleanPhone(`0${n}`) || ""; return " "; });

  /** @type {GoalType|null} */
  let goal = null;
  /** @type {Format|null} */
  let format = null;
  for (const [re, g] of GOALS_CLEAR) if (!goal && re.test(s)) { goal = g; s = s.replace(re, " "); }
  for (const [re, f] of FORMATS) if (!format && re.test(s)) { format = f; s = s.replace(re, " "); }

  /** @type {number|null} */
  let price = null;
  /** @type {Formula|null} */
  let formula = null;
  /** @type {number|null} */
  let sessions = null;
  drop(FOREIGN);
  drop(COUNTED);
  // « 450 € pour 10 », « 450 €/10 séances » : un forfait. « 10 x 45 € » : le prix d'une séance.
  s = s.replace(/((?:€|euros?)\s*)(?:pour|les|\/)\s*(\d{1,3})(?!\d|\s*(?:mois|sem|ans?(?!\p{L})|jours?|pers|x(?!\p{L})|fois|h(?!\p{L})|min))(?:\s*(?:s[ée]ances?|cours)(?!\p{L}))?/iu, (x, eur, n) => {
    if (Number(n) > 1) sessions = Number(n);
    return Number(n) > 1 ? `${eur} ` : Number(n) === 1 ? `${eur}/ séance ` : x;
  });
  let each = false;
  s = s.replace(/(?<![\d\p{L}])(\d{1,3}\s*[x×*])\s*(?=\d{1,4}(?:[.,]\d{1,2})?\s*(?:€|euros?))/iu, (_, n) => { left.push(n.trim()); each = true; return " "; });
  for (const re of MONEY) for (let m = re.exec(s); m; m = re.exec(s)) {
    const f = formulaOf(m[3]);
    // « 30 € par semaine », « 300 € pour 3 mois » : pas une formule de l'app ; un deuxième montant : lequel est le bon ?
    if (f === null || price !== null) left.push(m[0].trim());
    else { price = Number(`${m[1].replace(/\s/g, "")}.${m[2] || 0}`); formula = f || null; }
    s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`;
  }
  // « 3/10 séances », « forfait 10 » : le total du forfait ; les séances déjà faites ne sont pas gardées, et ça se voit.
  s = s.replace(/(?<!\d)\d{1,3}\s*\/\s*(\d{1,3})(?!\d)(?:\s*s[ée]ances?)?/iu, (x, n) => { left.push(x.trim()); if (/s[ée]a/i.test(x) && Number(n)) sessions = Number(n); return " "; });
  if (!sessions) s = s.replace(/(?<!\p{L})(?:forfait|pack)\s*(?:de\s*)?(\d{1,3})(?!\d)(?:\s*(?:s[ée]ances?|cours)(?!\p{L}))?/iu, (x, n) => { if (!Number(n)) return x; sessions = Number(n); return " "; });
  if (!sessions) s = s.replace(/(\d{1,3})\s*(?:s[ée]ances?|cours)(?!\p{L})(\s*(?:\/|par|la)?\s*(?:sem(?:aines?)?|mois|jours?)(?!\p{L})|\s+(?:d[ée]j[àa] )?(?:faites?|effectu[ée]es?|restantes?|pay[ée]e?s?|prises?)(?!\p{L}))?/iu, (x, n, other) => {
    if (other || formula === "seance" || !Number(n)) left.push(x.trim()); else sessions = Number(n);
    return " ";
  });
  s = s.replace(/(?<!\p{L})(?:gratuit|offert)(?:e?s?)(?!\p{L})/iu, x => { if (price === null) price = 0; else left.push(x); return " "; });
  s = s.replace(/(?<!\p{L})(mensuel(?:le)?|par mois|abo(?:nnement)?|forfait|pack|(?:à|a) la s[ée]ance|(?:à l['’])?unit[ée])(?!\p{L})/iu, x => {
    if (!formula) formula = /^(?:m|par|ab)/i.test(x) ? "mensuel" : /^(?:f|pack)/i.test(x) ? "forfait" : "seance";
    return " ";
  });
  if (sessions && !formula) formula = "forfait";
  if (each && !formula) formula = "seance";
  drop(/\([^()]*[\p{L}\d][^()]*\)/gu);
  s = s.replace(/[()]/g, " ");
  drop(SLOTS);
  drop(new RegExp(`(?<![\\d\\p{L}])${HOUR}\\s*[-–à]\\s*${HOUR}(?!\\p{L})`, "giu"));
  drop(/(?<![\d\p{L}])\d+(?:[.,]\d+)?\s*(?:ans?|kg|kilos?|cm|m\d{0,2}|km|min(?:utes?)?|h\d{0,2}|:\d{2}|x|fois|jours?|j|sem(?:aines?)?|pers(?:onnes?)?|%)(?!\p{L})(?:\s*(?:\/|par|la)?\s*(?:sem(?:aines?)?|mois|jours?)(?!\p{L}))?/giu);
  drop(/(?<!\p{L})(?:avant |tous )?(?:le|les)\s+\d{1,2}(?:er)?(?:\s+(?:du|de chaque|chaque)\s+mois)?(?!\s*[\d/€])/giu);

  const bare = s.replace(BULLET, ""), title = fold(bare);
  if (/^(?:sous )?tota(?:l|ux)(?: |$)/.test(title)) return null;
  const blank = !/\p{L}/u.test(bare) || TITLE.test(title);
  if (!phone && price === null && !formula && !goal && !format) {
    if (web && (blank || title.split(" ").every(x => STOP.test(x) || LABEL_ALONE.test(x)))) return { firstName: "", lastName: "", sure: true, np: undefined, alt: null, phone, price, formula, sessions, goal, format, left: [whole.trim()], issue: null };
    if (blank || /:\s*$/.test(bare)) return null;
  }

  const cells = blank && !phone ? [] : cellsOf(head ? s : bare);
  const letters = (/** @type {number} */ i) => i >= 0 && /\p{L}/u.test(cells[i] || "");
  // Colonnes connues : un numéro sans son zéro, le nombre de séances et le prix sont lus à leur place.
  const digits = (/** @type {number} */ i) => (i >= 0 ? (cells[i] || "").replace(/\s/g, "") : "");
  if (head && !phone && code === "33" && /^[1-9]\d{8}$/.test(digits(head.phone))) { phone = cleanPhone(`0${digits(head.phone)}`) || ""; cells[head.phone] = ""; }
  if (head && !sessions && /^\d{1,3}$/.test(digits(head.sessions)) && Number(digits(head.sessions)) >= 5) { sessions = Number(digits(head.sessions)); formula = formula || "forfait"; cells[head.sessions] = ""; }
  let at = head ? head.first : cells.findIndex((_, i) => letters(i));
  if (head && !letters(at) && letters(head.last)) at = head.last;
  let name = at >= 0 ? cells[at] || "" : "";
  // Un nom commence par une lettre : « 2024 Nadia ».
  const lead = /^[^\p{L}]+(?=\p{L})/u.exec(name);
  if (lead) { name = name.slice(lead[0].length); if (/\d/.test(lead[0])) left.push(lead[0].trim()); }
  // « Marc 120 » : un prix sans son €. « Julie 2 » reste un nom.
  const tail = /^(.*\p{L}\S*)\s+(\d{2,5})(?:[.,](\d{1,2}))?$/u.exec(name);
  if (tail) { name = tail[1]; if (price === null && pricey(Number(tail[2]))) price = Number(`${tail[2]}.${tail[3] || 0}`); else left.push(tail[2]); }
  let last = head && head.last >= 0 && head.last !== at ? head.last : -1;
  cells.forEach((c, i) => {
    if (i === at || !c || i === last) return;
    const g = !goal && GOALS_ALONE.find(([re]) => re.test(fold(c)));
    if (g) { goal = g[1]; cells[i] = ""; return; }
    const n = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(c);
    if (!n) return;
    // Un nombre seul : le prix, sauf un numéro de ligne (avant le nom) ou une autre colonne que « Tarif ».
    if (price === null && pricey(Number(n[1])) && (head ? i === head.price : i > at)) price = Number(`${n[1]}.${n[2] || 0}`); else if (i > at) left.push(c);
    cells[i] = "";
  });
  // Le nom s'arrête au premier mot qui n'en est pas un : « Nadia veut reprendre en douceur », « Nadia 3 mois ».
  let note = false;
  if (!head) {
    const words = name.split(/\s+/), stop = words.findIndex((w, i) => STOP.test(w.replace(/[^\p{L}-]/gu, "")) || says(words, i, STOP) || (i > 0 && /\d/.test(w) && (/\d{2}/.test(w) || i < words.length - 1)));
    if (stop > 0) { const rest = words.slice(stop).join(" "); if (!idle(rest)) left.push(rest); name = words.slice(0, stop).join(" "); }
    note = stop === 0 || (words.length >= 6 && !phone && price === null);
    if (!note) name = name.replace(/(?:\s+(?:et|&|\+|[-–/,]|de|du|la|le|à|en|au))+\s*$/iu, "");
  }
  // « Nadia et Marc », « Nadia, Marc et Paul » au milieu d'une liste : une ligne par personne, sinon à qui le prix ?
  const two = several || (!note && !head && (/\s(?:et|&|\+)\s/i.test(` ${name} `) || /^\p{Lu}[\p{L}\s-]*\s(?:et|&)\s\p{Lu}/u.test(cells[at + 1] || "")));
  // Le tableau a une colonne pour chacun : rien à deviner. Une seule colonne « Client » : comme une ligne écrite à la main.
  const free = !head || head.last < 0, plainName = !note && !two && !!name;
  /** @type {{ firstName: string, lastName: string, sure: boolean, np?: boolean }} */
  let who = plainName ? nameIn(name, flip && free) : { firstName: name, lastName: "", sure: true };
  let alt = who.sure ? null : nameIn(name, !(flip && free));
  // « Nadia;Bernard » : la cellule d'à côté est son nom.
  const alone = !/\s/.test(name.trim()) && !note && !two;
  if (last < 0 && !head && alone && letters(at + 1) && (/^\p{Lu}/u.test(cells[at + 1]) || !/^\p{Lu}/u.test(name)) && /^\p{L}[\p{L}'’. -]*$/u.test(cells[at + 1]) && cells[at + 1].split(/\s+/).length <= 3 && !cells[at + 1].split(/\s+/).some((x, i, l) => STOP.test(x) || says(l, i, STOP, true) || /^(?:et|&)$/i.test(x))) last = at + 1;
  if (last >= 0 && letters(last)) {
    const other = cells[last].split(/\s+/), here = name.split(/\s+/);
    // Sans titres : un prénom connu, un nom en capitales (« BERNARD;Nadia »), sinon l'ordre de la liste.
    const a = firstNameness(here[0]), b = firstNameness(other[0]), up = caps(name) !== caps(cells[last]);
    const known = !!head || up || a > b || (!a && b > 0), turned = head ? false : up ? (caps(name) ? !(a === 2 && b < 2) : b === 2 && a < 2) : known ? b > a : flip;
    const straight = { firstName: here.map(nice).join(" "), lastName: niceLast(other) }, swapped = { firstName: other.map(nice).join(" "), lastName: niceLast(here) };
    who = { ...(turned ? swapped : straight), sure: known, np: turned };
    alt = known ? null : { ...(turned ? straight : swapped), sure: false };
  }
  cells.forEach((c, i) => { if (i !== at && i !== last && !idle(c) && !LABEL_ALONE.test(fold(c)) && /[\p{L}\d]/u.test(c)) left.push(c); });
  // Dans l'ordre de la ligne : la note se relit comme elle a été écrite.
  const place = (/** @type {string} */ x) => (whole.includes(x) ? whole.indexOf(x) : whole.length);
  left.sort((a, b) => place(a) - place(b));
  const cut = (/** @type {{ firstName: string, lastName: string }} */ x) => ({ firstName: x.firstName.slice(0, 40).trim(), lastName: x.lastName.slice(0, 60).trim() });
  return { ...cut(who), sure: who.sure, np: head || !who.lastName ? undefined : who.np, alt: alt && cut(alt), phone, price, formula, sessions, goal, format, left,
    issue: /** @type {Issue|null} */ (note ? "note" : two ? "deux" : null) };
}

/** Ce que le coach a corrigé à la main sur une personne lue. @typedef {Partial<Pick<Person, 'firstName'|'lastName'|'phone'|'price'|'formula'|'sessions'|'goal'|'format'|'left'>>} Fix */

/**
 * Les personnes d'un texte collé, dans l'ordre. `more` : combien au-delà de `LIST_MAX`, pas lues ; `rest` : leurs lignes,
 * à coller après.
 * @param {string} text
 * @param {{ clients?: Client[], code?: string, flip?: boolean|null, fixes?: Record<string, Fix> }} [o] élèves déjà là ; pays où
 *   les numéros se composent ; `flip` : dans cette liste, le nom est écrit avant le prénom (null : l'app le voit aux lignes sûres) ;
 *   `fixes` : corrections, par `key`
 * @returns {{ people: Person[], more: number, rest: string, flip: boolean }} `flip` : l'ordre retenu pour les lignes qui ne disent rien
 */
export function readList(text, { clients = [], code = "33", flip = null, fixes = {} } = {}) {
  const lines = String(text ?? "").split(/\r\n|\r|\n/);
  const parts = lines.map((raw, line) => ({ raw: raw.replace(CHAT, ""), line })).filter(p => p.raw.trim());
  // Des lignes vides entre des paquets de lignes (et pas entre toutes) : elles séparent.
  const airy = parts.every((p, i) => !i || p.line > parts[i - 1].line + 1);
  const old = (Array.isArray(clients) ? clients : []).filter(c => c && !c.provisionalName).map(c => {
    const show = `${c.firstName || ""} ${c.lastName || ""}`.trim(), phone = phoneOf(c);
    return { full: plain(show), first: plain(c.firstName || ""), last: !!c.lastName, show, tel: phone ? worldPhone(phone, code) : "" };
  });
  /** @type {(Person & { gap: boolean, under: Section|null, np?: boolean, alt: { firstName: string, lastName: string }|null })[]} */
  const people = [];
  /** « Forfait 10 séances 450 € » au-dessus d'un paquet de noms : vaut pour ceux qui suivent. @type {Section|null} */
  let under = null;
  const tidy = (/** @type {string[]} */ left) => left.map(x => x.trim().replace(/^\((.*)\)$/, "$1").replace(/\s+/g, " ").trim()).filter(Boolean).join(" · ").slice(0, 300);
  /** @type {Map<string, number>} */
  const keys = new Map();
  /** @type {Columns|null} */
  let head = null;
  let titles = "", over = "", more = 0, rest = "", turned = !!flip, auto = flip === null;
  /** @param {ReturnType<typeof readLine>} r @param {string} raw @param {number} line @param {boolean} gap */
  const add = (r, raw, line, gap) => {
    if (!r) return;
    if (people.length >= LIST_MAX) { if (!more++) rest = titles + over + lines.slice(line).join("\n"); return; }
    const k = fold(raw) || String(line), nth = keys.get(k) || 0;
    keys.set(k, nth + 1);
    people.push({ ...r, key: `${k}#${nth}`, from: line, to: line, text: raw.replace(/\s+/g, " ").trim(), left: tidy(r.left),
      issue: r.issue || (r.firstName ? null : "prenom"), twin: "", gap, under });
  };
  for (const [i, { raw, line }] of parts.entries()) {
    const cols = headOf(cellsOf(raw)), words = fold(raw);
    if (cols) { head = cols; titles = `${raw}\n`; continue; }
    if (HEAD_WORDS.test(words)) { turned = !!flip !== /^(?:et |n )?noms? /.test(words); auto = false; titles = `${raw}\n`; continue; }
    if (LABEL_ALONE.test(words)) continue;
    const names = head ? null : namesOf(raw, parts.length === 1);
    if (names) { for (const x of names) add(readLine(x, { code, head: null, flip: turned }), x, line, true); continue; }
    let r = readLine(raw, { code, head: head && /[\t;|,]/.test(raw) ? head : null, flip: turned });
    // « Nadia Bernard : », puis son numéro ou son prix à la ligne : une personne, pas un titre.
    const next = !r && !head && /:\s*$/.test(raw) && parts[i + 1] ? readLine(parts[i + 1].raw, { code, head: null, flip: turned }) : null;
    if (next && !next.firstName && (next.phone || next.price !== null)) { const named = readLine(raw.replace(/\s*:\s*$/, ""), { code, head: null, flip: turned }); if (named && named.firstName && !named.issue) r = named; }
    if (!r) { if (people.length) people[people.length - 1].gap = true; continue; }
    const last = people[people.length - 1];
    // « Samira », puis « a déjà payé 80 € » à la ligne, sans majuscule : la suite de la sienne. Un deuxième prix : tel quel, en note.
    const suite = !head && last && !last.gap && !last.issue && /^\P{L}*\p{Lu}/u.test(last.text) && goesOn(raw) ? readLine(`X ${raw.trim()}`, { code, head: null, flip: false }) : null;
    if (suite && last) r = { ...suite, firstName: "", lastName: "", alt: null, np: undefined, issue: null, ...(suite.price !== null && last.price !== null ? { price: null, formula: null, sessions: null, left: [raw] } : {}) };
    // Un titre de paquet : pas de nom, mais une formule, un prix, un objectif ou un format ; en tête, suivi de « : », ou après une ligne vide.
    // Quelqu'un y est nommé (« A payé : Samira 80 € ») : une note à relire, jamais un prix pour tous ceux d'après.
    if (!r.phone && (!r.firstName || (r.issue === "note" && !/\s\p{Lu}\p{Ll}/u.test(r.firstName))) && (r.price !== null || r.formula || r.goal || r.format)
      && (!last || /:\s*$/.test(raw) || (!airy && line > parts[i - 1].line + 1 && (under || r.formula || r.goal || r.format)))) {
      under = { price: r.price, formula: r.formula, sessions: r.sessions, goal: r.goal, format: r.format };
      over = `${raw}\n`;
      if (last) last.gap = true;
      continue;
    }
    // Un contact sur plusieurs lignes (le nom, puis son numéro, puis son prix) : la même personne.
    if (!r.firstName && last && !last.gap && last.firstName && !last.issue && !(r.phone && last.phone) && !(r.price !== null && last.price !== null)) {
      last.to = line;
      last.phone = last.phone || r.phone; last.price = last.price ?? r.price; last.formula = last.formula || r.formula; last.sessions = last.sessions || r.sessions;
      last.goal = last.goal || r.goal; last.format = last.format || r.format; last.left = tidy([last.left, ...r.left]);
      continue;
    }
    if (!r.firstName && !r.phone && r.price === null && !r.formula && !r.goal && !r.format) continue; // un e-mail tout seul
    add(r, raw, line, false);
  }
  // Déjà suivie, ou écrite plus haut : le numéro d'abord (deux « Marc Petit » peuvent exister), puis le nom entier.
  /** @type {{ name: string, tel: string, show: string }[]} */
  const above = [];
  // « Dupont Marie, Bernard Nadia, Martin Thomas » : les deux premières lignes disent l'ordre de la troisième.
  const count = (/** @type {boolean} */ v) => people.filter(p => p.np === v).length, swap = auto && count(true) > 2 * count(false);
  return { more, rest, flip: turned || swap, people: people.map(({ gap, under: top, np, alt, ...said }) => {
    const own = swap && alt ? { ...said, ...alt } : said;
    // Ce que dit sa ligne passe avant le titre de son paquet.
    const paid = own.price !== null || own.formula, read = !top ? own : { ...own, goal: own.goal || top.goal, format: own.format || top.format,
      ...(paid ? {} : { price: top.price, formula: top.formula, sessions: top.sessions }) };
    const fix = fixes[read.key];
    /** @type {Person} */
    const p = fix ? { ...read, ...fix, issue: (fix.firstName ?? read.firstName) ? null : "prenom" } : read;
    const show = `${p.firstName} ${p.lastName}`.trim(), name = plain(show), tel = p.phone ? worldPhone(p.phone, code) : "";
    if (p.issue) return p;
    /** La même personne ? Son numéro d'abord ; son nom entier si l'un des deux n'a pas de numéro. @param {{ full?: string, name?: string, tel: string }} o */
    const same = o => (tel && o.tel ? o.tel === tel : (o.full ?? o.name) === name);
    const known = old.find(same), twice = known ? undefined : above.find(same);
    const alike = known || twice || p.lastName ? undefined : old.find(o => o.first === plain(p.firstName));
    above.push({ name, tel, show });
    return { ...p, issue: known ? "deja" : twice ? "double" : alike && !(tel && alike.tel) ? "peutetre" : null, twin: (known || twice || alike || { show: "" }).show };
  }) };
}

/** Remplace les lignes `from`–`to` d'un texte. @param {string} text @param {number} from @param {number} to @param {string} by */
export function replaceLines(text, from, to, by) {
  const lines = text.split(/\r\n|\r|\n/);
  lines.splice(from, to - from + 1, ...(by.trim() ? by.split("\n") : []));
  return lines.join("\n");
}
const NAME = "\\p{L}[\\p{L}'’.-]*(?:\\s+\\p{Lu}[\\p{L}'’.-]*)*", AND = "(?:\\s*[,;]\\s*|\\s+(?:et|ET|&|\\+)\\s+)";
const NAMES = new RegExp(`^\\s*(${NAME}(?:${AND}${NAME})+)(.*)$`, "u");
/** « Nadia 120 Marc 90 » : où couper, chacun avec ce qui le suit. */
const CUTS = new RegExp(`(\\d|€|euros?)(?:\\s+(?=${CAPITAL}\\s+\\+?\\d)|\\s*[-–,;/]\\s*(?=${CAPITAL}\\s*[:,]?\\s*(?:\\+\\d|0)\\d(?:[\\s.-]*\\d){7}))`, "gu");
/**
 * « Nadia et Marc 80 € » : une ligne chacun. Le reste (numéro, prix) demeure sur la première : à qui revient-il, l'app ne le
 * sait pas. « Nadia et son mari », « M. et Mme Durand » : la ligne telle quelle, les noms manquent. @param {string} line @returns {string}
 */
export function splitPeople(line) {
  const m = NAMES.exec(line.replace(BULLET, ""));
  if (!m) return line.replace(CUTS, "$1\n");
  const [first, ...others] = m[1].split(new RegExp(AND, "u"));
  if ([first, ...others].some(x => /^(?:mon|ma|mes|son|sa|ses|leurs?|moi|une?|le|la|les|mm?e|mr?|monsieur|madame)(?!\p{L})\.?(?! \p{L})/iu.test(x) || STOP.test(x))) return line;
  return [`${first}${m[2]}`.trim(), ...others].join("\n");
}
