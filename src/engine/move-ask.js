// @ts-check
/**
 * « Demain c'est Noël, je décale ma séance à dimanche, ok ? » : ce que l'élève demande, et où en est vraiment son agenda
 * (V5C-11).
 * - Un jour se lit à la date DU MESSAGE, jamais à celle de la réponse : « ce soir », « demain », « lundi », écrits mercredi soir,
 *   veulent dire mercredi, jeudi, lundi, même quand le coach les lit jeudi matin. La réponse écrit le jour en entier.
 * - La réponse toute prête dit ce qui est : déplacée (« c'est fait »), déjà prévue ce jour-là, possible (et comment), jour déjà
 *   pris (les jours libres), jour passé, jours au choix. Jamais « c'est noté » tant que l'agenda n'a pas bougé.
 * - Un rendez-vous avec le coach ne se promet pas à sa place : « je regarde et je te confirme », sauf s'il vient de le déplacer.
 * Pur : aucune horloge. Où une séance peut aller se demande à `moveOptions` (commands.js), la règle de la feuille « Déplacer
 * la séance ». Elle n'est appelée que dans les fonctions : l'import croisé avec la file ne change rien au chargement.
 */
import { fmtLong, dayName } from "../lib/dates.js";
import { agenda, scheduleOf, moveAt } from "./agenda.js";
import { clientOf, daysOf, programFor, rulesOf, todayOf, tzAt, dayKeyOf, dn, wdn, gap, shift, isKey, isNum, logsOf, hasCounted, countsForAgenda, inPersonOn, answersStudent } from "./util.js";
import { seanceNom } from "./words.js";
import { studentAway } from "./reach.js";
import { arr } from "./ops.js";
import { moveOptions } from "./commands.js";
import { DAYS, MONTHS, MO, WD, plainAsk, asksDay, offersOne, saysYes } from "./asks-day.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("./agenda.js").AgendaDay} AgendaDay */
/** @typedef {{ i: number, end: number, target: string, origins: string[], prep: 'de'|'a'|'pour'|'', part: string, next: string, no: boolean }} Mention
 *   Un jour cité : `target` s'il est le jour demandé (NEXT : « le lendemain ») ; `origins` s'il est celui de la séance à déplacer
 *   (le plus proche d'abord) ; `prep` : le petit mot juste avant (« de vendredi », « à dimanche ») ; `part`, `next` : ce qui le précède
 *   dans son bout de phrase, et ce qui le suit ; `no` : ce jour-là ne va pas (« je peux pas la faire demain ») */
/** @typedef {{ to: string[], from: string[][], loose: Mention[], cited: string[], sent: string, at: number, cant: boolean, keep?: boolean, hour?: boolean, swap?: boolean }} MoveRead
 *   `to` : jours demandés ; `from` : jours « de la séance » ; `loose` : « je décale dimanche » (l'un ou l'autre, l'agenda tranche) ;
 *   `cited` : autres jours cités, ceux qui ne vont pas d'abord (« samedi je suis à un mariage ») ; `sent`, `at` : jour et heure du message
 *   qui demande ; `cant` : il dit seulement qu'il ne peut pas (« pas dispo samedi »), sans parler de déplacer ; `keep` : finalement, rien
 *   ne bouge ; `hour` : une heure à changer (« à 18 h plutôt ») ; `swap` : deux séances à échanger */
/**
 * @typedef {{ state: 'done'|'can'|'there'|'taken'|'late'|'past'|'made'|'free'|'clear'|'ask'|'hour'|'swap', from: string|null, to: string|null, name: string,
 *   inPerson: boolean, self: boolean, today: string, cited: string|null, days: string[], by?: 'eleve'|'coach', other?: string }} MoveAsk
 *   `from` : jour de la séance à déplacer ; `to` : jour demandé ; `self` : l'élève peut la déplacer dans son app ; `other` : la séance
 *   déjà prévue ce jour-là ; `days` : jours libres à proposer ; `cited` : le seul autre jour cité, à venir (« samedi, je suis à un mariage »)
 */

const FEW = /** @type {Record<string, number>} */ ({ un: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 });
/** « Le lendemain » : le jour d'après celui de la séance, connu seulement avec l'agenda. */
const NEXT = "+1";
/** Un nombre après « le » n'est une date que s'il n'est pas suivi d'une heure, d'un poids, d'une répétition… */
const NOT_DATE = "(?! ?(?:h|:|,\\d|\\.\\d|min|kg|kilo|%|/|x|rep|ser|fois|ans?\\b|jour|sem|e\\b))";

/** Chaque jour cité, les plus longs d'abord (« après-demain » avant « demain »). */
const DAY = new RegExp("\\b(?:(?<after>apres[- ]?demain)|(?<tomorrow>demain)|(?<now>aujourd'?hui|ce (?:soir|matin|midi)|cet? ?apr(?:em\\b|es[- ]midi))"
  + "|(?<next>lendemain)|(?<ago>hier)|(?<!apres )(?<noel>noel)|(?<an>jour de l'an|nouvel an)|dans (?<inN>\\d|un|deux|trois|quatre|cinq|six) jours?"
  + `|(?<wd>${WD})(?: (?<wn>\\d{1,2})(?:er)?\\b${NOT_DATE}(?: (?<wm>${MO}))?)?`
  + `|(?<art>le|au|du) (?<n>\\d{1,2})(?:er)?\\b${NOT_DATE}(?: (?<m>${MO}))?|(?:(?<wart>ce|le|du|au) )(?<we>week[- ]?end))`, "g");

/** « Je décale », « on peut la déplacer ? », « changer de jour ». Pas « je pars en déplacement », ni « je me déplace ». */
const MOVE = /\b(?:decal\w*|(?<!\bm[e'] ?)deplac(?!ement)\w*|repouss\w*|report(?:e|er|es|ons|ez|ee|erai|erais|erait|ait)?\b|avanc(?:e|er|ons|ee|erai|erais|erait) (?:la|ma|cette|notre|a|au|d'un jour|de (?:deux|trois|\d) jours)\b|chang\w* (?:de |le |mon |ma |notre |la |seance )*jour\b|interverti\w*)/;
/** « Je peux repousser le paiement à lundi ? », « on décale l'appel » : autre chose qu'une séance. */
const OTHER = /\b(?:decal|deplac|repouss|report|avanc)\w* (?:\w+ ){0,2}(?:l')?(?:paiement|virement|echeance|facture|reglement|cheque|prelevement|mensualite|abonnement|repas|dejeuner|diner|collation|bilan|pesee|appel|visio)s?\b/;
/** Un jour, tel qu'il s'écrit juste après « impossible », « pas là », « absent ». */
const ANY = `(?:demain|apres[- ]?demain|ce (?:soir|matin|midi)|cet? ?apr|aujourd|${WD}|(?:le|a|pour|au) (?:\\d|noel|jour|nouvel|${WD}))`;
/** « Je ne décale pas », « pas besoin de décaler », « je garde ma séance » : finalement, rien à déplacer. */
const KEEP = /\b(?:decal|deplac|repouss|report)\w* (?:pas|plus(?! (?:tot|tard|loin)\b)|rien)\b|\b(?:besoin|inutile|peine) (?:de )?(?:la |ma seance )?(?:decal|deplac|repouss|report|annul)\w*|\b(?:je|on) la garde\b|\bgarde (?:ma|la|cette|notre) seance\b|\bannul\w* (?:pas|plus|rien)\b|\b(?:pas|plus) annuler\b|\bseance [^.!?;]{0,24}comme prevu\b|\bfinalement,? (?:c'est bon|ca va(?! (?:etre|pas)\b)|c'est ok)\b/;
/** « Finalement je peux venir », sans jour : pareil. Avec un jour (« finalement je peux samedi »), c'est lui qu'il demande. */
const BACK = /\bfinalement,? je (?:peux|viens|pourrai)\b(?! pas)/;
/** « J'annule ma séance », « on annule demain ? » : elle ne tient plus à son jour. Pas « mon rendez-vous est annulé », ni « annuler mon abonnement ». */
const CANCEL = new RegExp(`(?<!\\b(?:est|ete|sont|etait|sera|tu as|t'as|vous avez) )\\bannul(?:e|er|ons|es|erai|erais)\\b (?:(?:ma|la|cette|notre|mon|le) (?:seance|rdv|rendez-vous|cours)\\b(?! (?:chez|avec le|avec la|avec mon|avec ma))|(?:pour )?${ANY})`);
/** « Je peux pas demain », « je ne pourrai pas être là », « impossible vendredi », « absent ce soir » : la séance ne tient plus à son jour. */
const CANT = new RegExp(`\\b(?:peux|pourrai|pourrais|serai|suis) pas (?:venir|etre (?:la\\b|present|dispo)|la (?:faire|tenir)\\b|faire (?:ma|la|cette|notre|de) seance|m'entrainer|la\\b(?! )|la ${ANY}|dispo|libre|${ANY})`
  + `|\\bvais (?:pas|plus) (?:pouvoir|reussir a|arriver a|etre) (?:venir|la\\b|faire (?:ma|la|cette|notre) seance|m'entrainer|dispo|${ANY})|\\b(?:viens|viendrai) (?:pas|plus)\\b|\\b(?:fais|ferai) pas (?:ma|la|cette|notre) seance\\b`
  + `|\\bpas (?:dispo\\w*|possible)\\b|\\b(?:${WD}|demain|ce soir),? (?:je )?(?:ne )?(?:peux|pourrai) pas\\b(?= ?(?:$|[.!?;,]))|\\b(?:coince|bloque|retenu)\\w* (?:au (?:boulot|travail|bureau)|en reunion)`
  + `|\\bimpossible (?:pour moi )?(?:de (?:venir|la faire|m'entrainer) |d'etre la )?${ANY}|\\b(?:absente?|empechement|imprevu) ${ANY}|\\b(?:${WD}|demain|ce soir|aujourd'?hui)(?: \\d{1,2})?,? (?:(?:c'est|ca va etre|ca sera|ce sera) )?(?:impossible(?! de\\b)|(?<=(?:c'est|etre|sera) )(?:mort|complique|chaud|tendu|trop juste)\\b)`
  + `|\\b(?:c'est|ca va etre|ca sera|ce sera) (?:impossible|mort|complique|chaud|tendu|trop juste)(?: pour moi)? (?:pour )?${ANY}`);
/** « La salle est fermée demain » : pareil. Pas « la salle ferme à 20 h », ni « je la fais à la maison » : elle garde son jour. */
const SHUT = /\b(?:salle|gym|club|box)\b[^.!?;]{0,12}\b(?:est|sera|reste|etait) (?:\w+ )?fermee?s?\b/;
const ELSEWHERE = /\b(?:fais|faire|ferai|ferais)\b[^.!?;]{0,24}\b(?:a la maison|chez moi|dehors|exterieur|parc|domicile|ailleurs)\b/;
/** Sans jour, la prochaine séance : « J'annule ma séance, désolé », « je ne pourrai pas venir ». */
const NEXT_ONE = /\bannul(?:e|er|ons|erai|erais) (?:ma|la|cette|notre|mon|le) (?:seance|rdv|rendez-vous|cours)\b|\b(?:(?:peux|pourrai) pas|vais pas pouvoir) (?:venir|la faire|faire (?:ma|la|cette|notre) seance)(?= ?(?:$|[.!?,;]|desole|finalement|car\b|parce|j'ai|je suis))|\bviendrai pas(?= ?(?:$|[.!?,;]|desole))/;
/** « Absent du 2 au 9 », « jusqu'à lundi », « toute la semaine » : une absence, pas une séance à changer de jour. */
const RANGE = new RegExp(`\\b(?:du|de) (?:\\d{1,2}|${WD})\\b[^.!?;]{0,16} (?:au|a) (?:\\d{1,2}|${WD})\\b|\\bjusqu'(?:a|au)\\b|\\btoute la semaine\\b|\\bvacances\\b`);
/** « Plutôt », « à la place », « je l'ai manquée », « j'ai pas eu le temps » : avec « la faire dimanche », c'est un changement de jour. */
const INSTEAD = /\bplutot\b|\ba la place\b|\bau lieu\b|\b(?:rate|manque|loupe|saute|zappe)e?s?\b|\brattrap|\bpas (?:pu|eu le temps)\b/;
/** Juste avant un jour : la faire, la mettre, venir… ce jour-là. */
const DO_ON = /\b(?:fais|(?<!\b(?:ai|as|a) )fait|faire|ferai|ferais|fera|mets|met|mettre|passe|passer|rattrap\w*|viens|vient|venir|viendrai|viendrais|vois|voit|voir|cale|caler|place|placer|reprend\w*|prefere\w*|plutot|entraine\w*)\b[^.!?;:]{0,34}$/;
/** Juste après un jour : « dimanche, ça irait ? », « samedi c'est possible ? ». */
const DAY_OK = /^(?: (?:matin|midi|soir|aprem|apres-midi))?,? ?(?:(?:ca|cela) (?:irait|va\b|t'irait|te va|t'arrange|m'arrange\w*|me va|marche|passe|le fait|te convient)|c'est (?:bon|possible|mieux|ok|jouable|parfait)|ce serait (?:mieux|possible|bon|ok|parfait)|possible|plutot|m'arrange\w*|me (?:va|convient)|je (?:peux|suis (?:dispo\w*|libre))(?= ?(?:$|[.!?,;]))|si (?:possible|tu peux|ca te va))/;
/** Le jour de la séance elle-même : « ma séance de vendredi », « prévue demain », « plutôt que samedi ». */
const OF_DAY = /(?:\b(?:de|des)(?: la| le)?|\bd'|\bprevue?s?(?: (?:a|au|pour|le|ce))?|\bplutot que(?: la| le| celle de)?) ?$/;
/** Demande déjà faite, message d'après : « finalement samedi », « ou dimanche ? ». */
const AGAIN = /\b(?:finalement|plutot|en fait|du coup|sinon|ou)\b/;

/** Ce jour-là ne va pas, dit avant lui : « je peux pas la faire demain », « j'ai pas pu ce soir », « j'annule demain ». */
const NO_BEFORE = /\b(?:peux|pourrai|pourrais|serai|suis|viens|viendrai|vais|ai|aurai|ferai|fais|est|peut|pourrait) (?:pas|plus)\b|\bpas (?:pu|eu|dispo\w*|possible|libre|la)\b|\b(?:est|sera|reste) (?:\w+ )?fermee?s?\b|\b(?:impossible|absente?|empechement|imprevu|coincee?|bloquee?|retenue?|annul\w*|saute|zappe|loupe|rate|manque|mort|complique|tendu|trop juste)\b/;
/** « On pourrait pas se voir samedi ? » : une demande, pas un refus. */
const POLITE = /\b(?:on|tu|vous|ce|ca) (?:ne |n')?(?:peut|peux|pourrait|pourrais|serait|pouvez|pourriez) pas\b/;
/** « J'ai raté ma séance de lundi », « j'ai pas pu faire celle de lundi » : lundi dernier, pas lundi prochain. */
const MISSED = /\b(?:rate|manque|loupe|saute|zappe|oublie)e?s?\b[^.!?;,]*$|\bpas (?:pu|eu|fait|reussi)\b[^.!?;,]*$/;
/** Dit après lui, quand il ouvre la phrase : « demain impossible », « vendredi je peux pas », « samedi je suis à un mariage ». */
const NO_AFTER = /^(?: (?:matin|midi|soir|aprem|apres-midi))?,? ?(?:(?:c'est|ca va etre|ca sera|ce sera) )?(?:impossible(?! de\b)|pas possible|mort\b|complique|chaud\b|tendu|trop juste|(?:je )?(?:ne )?(?:peux|pourrai|serai|suis|viens|viendrai|vais) (?:pas|plus)\b|j'ai (?!rien|le temps|du temps)|je suis (?!dispo|libre|la\b|ok|d'accord)|je (?:bosse|travaille|pars|garde)\b|c'est (?:noel|ferie|l'anniv|le reveillon|le mariage))/;
const HEAD = /^ ?(?:(?:et|mais|car|parce que|parce qu'|comme|vu que|puisque|le|a|au|pour|desolee?|coach|salut|bonjour|coucou|hello|bon|en fait|finalement|non|oui|ok|d'accord|parfait|super|top|merci|va|allez|disons|on dit|je dis|je prends|plutot) ?)*$/;
/** Où commence le bout de phrase d'un jour : après une ponctuation, « mais », « du coup », « et je »… */
const BREAK = /[.!?;,:()]|\b(?:mais|donc|du coup|alors|sinon|par contre|en revanche)\b|\bet (?=(?:je|j'|on|tu)\b)/;
/** « Je la fais samedi », « on peut faire ça lundi ? », « je peux venir samedi ? », « je préfère samedi » : un souhait, sans « décaler ». */
const WISH = new RegExp("\\bla (?:fais|fait|ferai|ferais|ferait|faire|mets|met|mettre|mettrai|cale|caler|passe|passer|place|placer|rattrape\\w*)\\b[^?]{0,18}$"
  + "|\\b(?:je|on|tu|peux|peut|pourrais|pourrait|pourrai|voudrais|aimerais|veux|prefere|prefererais|vais|compte|pense|possible de|moyen de) (?:me |nous |m'|te )?(?:fais|fait|ferai|ferais|ferait|faire|mets|met|mettre|cale|caler|bouge|bouger|passe|passer|place|placer|rattrape\\w*) (?:ca|cela|(?:ma|la|cette|notre) seance)\\b[^?]{0,18}$"
  + "|\\b(?:mets|cale|bouge|place|passe)[- ](?:moi|nous) (?:ma|la|cette|notre) seance\\b[^?]{0,18}$"
  + "|\\b(?:peux|peut|pourrais|pourrait|possible de|moyen de|voudrais|aimerais|prefere\\w*|veux) (?:plutot |bien )?(?:venir|passer|se voir|nous voir|m'entrainer|s'entrainer)\\b(?!.*\\b(?:payer|regler|chercher|recuperer|prendre|rendre|deposer)\\b)[^?]{0,18}$|\\bprefere\\w* (?:le |plutot |bien )*$|\\bfinalement,? je (?:peux|viens|pourrai)(?: venir)? $"
  + "|\\b(?:(?:je|on) (?:reprends?|recommence|reviens)|(?:peux|peut|pourrais|pourrait|possible de|vais|compte|pense|aimerais|voudrais) (?:reprendre|recommencer|revenir))(?: (?:les|mes|la|ma) (?:seances?|entrainements?|sport))?(?: (?:plutot|doucement))? $");
/** « Je peux samedi ? », « dispo samedi », « on se voit samedi ? » : seulement quand on parle déjà d'une séance. */
const MAYBE = /\b(?:je|on|tu) (?:peux|peut|pourrais|pourrait) (?:plutot |bien |aussi )?$|\b(?:dispo\w*|libre)(?: le)? $|\bon se (?:voit|cale)(?: plutot)? $/;
/** Une question sur autre chose : « comment je fais la séance samedi ? ». */
const HOW = /\b(?:comment|pourquoi|combien|quoi|quel\w*|quand)\b/;
/** La demande s'arrête au jour : « samedi ? », « samedi matin si ça te va ». Pas « samedi pour récupérer les élastiques ». */
const CLOSE = /^(?: (?:matin|midi|soir|aprem|apres-midi|prochain|plutot|aussi))*(?: (?:a|vers|des) \d{1,2} ?h?\d{0,2})?(?: pour (?:la|ma|notre|cette) seance)?(?: ?(?:$|[?!.)])|,? (?:si|ca|c'est|ce serait|ok|d'accord|stp|svp|s'il|merci|dis-moi|qu'en|tu en|t'en|plutot|au lieu|a la place|car|parce|puisque|vu que|comme|et pas|desole|coach|alors|du coup|parfait|super|top|nickel)\b)/;
/** « … samedi ? », tout seul dans son bout de phrase. */
const LONE = /^(?: (?:matin|midi|soir|aprem|apres-midi))?(?: (?:a|vers) \d{1,2} ?h?\d{0,2})? ?\?/;
const ABOUT = /\b(?:seances?|rdv|rendez-vous|cours|coaching|entrainements?)\b/;
/** Une heure à changer, pas un jour : « à 18 h plutôt », « une heure plus tard ». */
const HOUR = /\b(?:a|vers|pour|des|avant|apres|plutot) \d{1,2} ?(?:h\b|h\d|heures?\b)|\bheures? plus t(?:ot|ard)\b|\b(?:d'|l')heure\b|\bplus t(?:ot|ard) (?:dans (?:la (?:journee|matinee|soiree)|l'apres)|ce (?:soir|matin)|demain)\b|\b(?:demain|ce soir|ce matin) (?:plutot )?(?:un peu )?plus t(?:ot|ard)\b/;
const AT_HOUR = /\b(?:peux|peut|pourrais|pourrait|possible)\b[^.!?;]{0,12}\b(?:venir|passer|faire (?:ma|la|cette|notre) seance|la faire|commencer|se voir|m'entrainer|plutot)\b[^.!?;]{0,24}(?:\b(?:a|vers|pour|avant|apres|plutot) \d{1,2} ?h|\bheures? plus t(?:ot|ard)\b)|\b(?:peux|pourrai|serai) pas (?:venir |etre la |dispo )?avant \d{1,2} ?h/;
/** « On peut inverser les deux séances ? » */
const SWAP = /\binvers(?:e|er|ons|es)\b|\binterverti\w*|\bechang\w* (?:les|mes|ces|nos|la|ma)\b/;
/** « Décaler d'un jour », « repousser de deux jours » : à partir du jour de la séance. */
const BY_DAYS = /\b(decal|repouss|report|avanc)\w*(?: (?:la|ma|cette|notre|de|tout|ca|seance|demain))* (?:d'un|de (un|deux|trois|quatre|cinq|six|\d)) jours?\b/;

/** Prochain jour de la semaine `wd` à partir de `key` (compris). @param {string} key @param {number} wd */
const onOrAfter = (key, wd) => shift(key, (wd - wdn(dn(key)) + 7) % 7);

/**
 * « Le 27 », « samedi 26 décembre » : la date la plus proche du message qui a ce numéro (et ce mois), d'abord après lui. null si
 * aucune ne tombe entre 10 jours avant et 45 jours après. @param {string} sent @param {number} n @param {string|undefined} month
 */
function dateNear(sent, n, month) {
  const mi = month ? MONTHS.indexOf(month) + 1 : 0;
  const ok = (/** @type {string} */ k) => Number(k.slice(8)) === n && (!mi || Number(k.slice(5, 7)) === mi);
  for (let i = 0; i <= 45; i++) if (ok(shift(sent, i))) return shift(sent, i);
  for (let i = 1; i <= 10; i++) if (ok(shift(sent, -i))) return shift(sent, -i);
  return null;
}

/** Les jours cités par un message, lus à sa date. @param {string} t texte sans accents @param {string} sent @returns {Mention[]} */
function mentionsOf(t, sent) {
  /** @type {Mention[]} */
  const out = [];
  let open = 0; // où commence ce qui peut parler du jour qui vient : après le jour d'avant, sauf « ma séance de demain, dimanche »
  for (const m of t.matchAll(DAY)) {
    const g = /** @type {Record<string, string|undefined>} */ (m.groups || {});
    const i = /** @type {number} */ (m.index), end = i + m[0].length, before = t.slice(Math.max(0, i - 40), i);
    /** @type {string|null} */
    let target = null;
    /** @type {string[]} */
    let origins = [];
    if (g.after) target = shift(sent, 2);
    else if (g.tomorrow) target = shift(sent, 1);
    else if (g.now) target = sent;
    else if (g.ago) target = shift(sent, -1);
    else if (g.next) target = NEXT;
    else if (g.noel) target = dateNear(sent, 25, "decembre");
    else if (g.an) target = dateNear(sent, 1, "janvier");
    else if (g.inN) target = shift(sent, FEW[g.inN] || Number(g.inN));
    else if (g.we) target = onOrAfter(sent, 6);
    else if (g.n) target = dateNear(sent, Number(g.n), g.m);
    else if (g.wd) {
      const wd = DAYS.indexOf(g.wd) + 1, same = onOrAfter(sent, wd), exact = g.wn ? dateNear(sent, Number(g.wn), g.wm) : null;
      if (exact && wdn(dn(exact)) === wd) target = exact;
      // « Vendredi », écrit un vendredi : la séance du jour si on en part, le vendredi d'après si on y va.
      else { target = same === sent ? shift(sent, 7) : same; origins = [same, shift(same, -7)]; }
    }
    if (!target) continue;
    if (!origins.length && target !== NEXT) origins = [target];
    if (origins.length > 1 && origins[0] !== sent && MISSED.test(before)) origins.reverse();
    const art = g.art || g.wart || "";
    const prep = art === "du" || OF_DAY.test(before) ? "de" : art === "au" || g.next || /(?:^|[^a-z'])(?:a|au|jusqu'?(?:a|au)) $/.test(before) ? "a" : /\b(?:pour|vers|sur)(?: le)? $/.test(before) ? "pour" : "";
    const last = out[out.length - 1], next = t.slice(end), part = /** @type {string} */ (t.slice(open, i).split(BREAK).pop());
    const no = (NO_BEFORE.test(part) && !(POLITE.test(part) && /^[^.!;]*\?/.test(next))) || (HEAD.test(part) && NO_AFTER.test(next))
      // « Ni demain ni samedi », « demain, samedi, je peux pas » : le même refus. « Pas demain, samedi ? » : non, samedi est proposé.
      || (!!last && last.no && /^,? ?(?:(?:ni|et|ou) )?(?:le |a |au )?$/.test(t.slice(last.end, i)) && (/\b(?:ni|et|ou)\b/.test(t.slice(last.end, i)) || !(LONE.test(next) || DAY_OK.test(next))));
    out.push({ i, end, target, origins, prep, part, next, no });
    // « Ce week-end » : samedi, sinon dimanche.
    if (g.we) out.push({ i, end, target: shift(target, 1), origins: [shift(target, 1)], prep, part, next, no });
    if (prep !== "de") open = end;
  }
  return out;
}

/**
 * Ce que l'élève demande dans ses messages en attente, dans l'ordre : le dernier jour demandé l'emporte (« finalement, plutôt
 * samedi »), et « je garde ma séance » efface la demande. null : il ne demande pas de changer de jour.
 * @param {{ text: string, day: string, at?: number, before?: boolean, answer?: boolean, meets?: boolean, picks?: string }[]} msgs `before` : déjà lu, il
 *   dit seulement de quelle séance on parle ; `answer` : le coach venait de demander quel jour l'arrange, un jour seul répond ; `meets` :
 *   ils se voient aux séances (« on se voit samedi ? ») ; `picks` : « oui » au seul jour que le coach proposait
 * @returns {MoveRead|null}
 */
export function readMove(msgs) {
  /** @type {MoveRead|null} */
  let r = null;
  /** @type {string[]} */
  let cited = [];
  let fresh = false;
  for (const { text, day, at: when = 0, before = false, answer = false, meets = false, picks = "" } of msgs) {
    const t = plainAsk(text), list = mentionsOf(t, day);
    if (picks) {
      r = { from: [], cited: [], ...r, to: [picks], loose: [], sent: day, at: when, cant: false, keep: false };
      fresh = !before;
      continue;
    }
    if (KEEP.test(t) || (BACK.test(t) && !list.length)) {
      r = { to: [], from: [], loose: [], cited: list.flatMap(m => m.origins), sent: day, at: when, cant: false, keep: true };
      cited = []; fresh = !before;
      continue;
    }
    if (r && r.keep) r = null;
    const mv = OTHER.test(t) ? null : MOVE.exec(t) || (SWAP.test(t) && ABOUT.test(t) ? SWAP.exec(t) : null), cant = (CANT.test(t) || CANCEL.test(t) || SHUT.test(t)) && (!!mv || !(RANGE.test(t) || ELSEWHERE.test(t))), about = ABOUT.test(t);
    // Un jour demandé est à venir ; un jour passé ne compte que s'il n'allait pas (« j'ai pas pu hier »), pas « mon père a fait un malaise hier ».
    const v = mv ? mv.index : -1, of = list.filter(m => m.prep === "de"), free = list.filter(m => m.prep !== "de" && !m.no && (m.target === NEXT || m.target >= day));
    // Le jour demandé : « à dimanche » après le verbe, sinon « pour dimanche », sinon « la faire dimanche », sinon « à dimanche » avant.
    let to = mv ? free.filter(m => m.prep === "a" && m.i > v) : [];
    if (!to.length && mv) to = free.filter(m => m.prep === "pour" && m.i > v);
    if (!to.length && (mv || cant || of.length || INSTEAD.test(t))) to = free.filter(m => m.prep !== "pour" && DO_ON.test(m.part));
    if (!to.length && mv) to = free.filter(m => m.prep === "a");
    if (!to.length && (mv || cant || about || INSTEAD.test(t))) to = free.filter(m => DAY_OK.test(m.next) && !HOW.test(m.part));
    // « Je peux faire ma séance samedi ? » ; et, quand on parle déjà d'une séance qui ne va pas, « samedi ? », « je peux samedi ».
    const known = !!mv || cant || answer || !!r || INSTEAD.test(t);
    if (!to.length) to = free.filter(m => !HOW.test(m.part) && CLOSE.test(m.next) && (WISH.test(m.part) || ((known || about || meets) && MAYBE.test(m.part)) || (known && HEAD.test(m.part) && LONE.test(m.next)) || (answer && HEAD.test(m.part))));
    if (!to.length && (r || answer) && !cant && AGAIN.test(t)) to = free;
    // « Samedi ou dimanche » : l'un ou l'autre.
    for (let k = 0; k < to.length; k++) for (const m of free) if (!to.includes(m) && m.i > to[k].i && /^ (?:ou|sinon)(?: (?:a|au|le|bien))* ?$/.test(t.slice(to[k].end, m.i))) to.push(m);
    const by = BY_DAYS.exec(t), days = !to.length && by ? [`${by[1] === "avanc" ? "-" : "+"}${by[2] ? FEW[by[2]] || Number(by[2]) : 1}`] : to.map(m => m.target);
    // « Je décale dimanche », sans « à » ni coupure : le jour demandé, ou celui de la séance.
    const loose = mv && !days.length ? free.filter(m => m.i > v && !/[.!?;,:]/.test(t.slice(v, m.i))) : [];
    const rest = free.filter(m => !loose.includes(m) && !to.some(x => x.i === m.i));
    cited = [...list.filter(m => m.no && m.prep !== "de").flatMap(m => m.origins), ...rest.flatMap(m => m.origins), ...cited];
    const hour = HOUR.test(t) && (!!mv || AT_HOUR.test(t));
    if (!mv && !to.length && !hour && !(cant && (list.length || NEXT_ONE.test(t)))) continue;
    r = {
      to: days.length ? days : r ? r.to : [], from: of.length ? of.map(m => m.origins) : r ? r.from : [],
      loose: days.length ? [] : loose.length ? loose : r ? r.loose : [], cited: [], sent: day, at: when, cant: !mv && !days.length && !hour && !r,
      ...(hour ? { hour } : {}), ...(SWAP.test(t) && mv ? { swap: true } : {}),
    };
    fresh = !before;
  }
  return r && fresh ? { ...r, cited: [...new Set(r.keep ? r.cited : cited)] } : null;
}

/** Une séance ce jour-là, pas encore faite. @param {AgendaDay|undefined} d */
const waits = d => !!d && d.kind === "seance" && (d.status === "prevue" || d.status === "aujourdhui") && !d.optional;
/** Une séance est, ou était, à ce jour. @param {AgendaDay|undefined} d */
const holds = d => !!d && ((d.kind === "seance" && !d.optional) || !!d.movedTo);

/** Les messages d'une carte « Question », avec le jour où chacun a été écrit. @param {World} world @param {Client} c @param {any} ref @param {number} now */
function messagesOf(world, c, ref, now) {
  const ids = new Set(arr(ref && ref.messageIds));
  const list = arr(world.messages).filter(m => m && ids.has(m.id) && typeof m.text === "string" && m.text.trim()).sort((a, b) => a.at - b.at);
  const at = ref && isNum(ref.at) ? ref.at : now;
  const raw = list.length ? list.map(m => ({ text: String(m.text), at: m.at })) : [{ text: String((ref && (ref.allText || ref.excerpt)) || ""), at }];
  return raw.filter(m => m.text.trim()).map(m => ({ ...m, day: dayKeyOf(m.at, tzAt(c, m.at)) }));
}

/**
 * Les mêmes, avec ce qui les éclaire : « Dimanche » répond au coach qui vient d'écrire « Quel jour t'arrange ? », et la séance dont on
 * parle est celle du message d'avant (« je peux pas vendredi »). @param {World} world @param {Client} c @param {any} ref @param {number} now
 */
function inContext(world, c, ref, now) {
  const list = messagesOf(world, c, ref, now), meets = c.format === "presentiel", first = list.length ? list[0].at : now;
  const old = arr(world.messages).filter(m => m && m.clientId === c.id && isNum(m.at) && m.at < first && first - m.at < 6 * 864e5 && typeof m.text === "string" && m.text.trim()).sort((a, b) => a.at - b.at);
  let k = old.length - 1;
  while (k >= 0 && !answersStudent(old[k])) k--;
  const asked = k >= 0 ? old[k] : null, answer = !!asked && asksDay(asked.text), one = asked ? mentionsOf(offersOne(asked.text), dayKeyOf(asked.at, tzAt(c, asked.at))) : [];
  /** @type {{ text: string, at: number, day: string, before: boolean, meets: boolean }[]} */
  const before = [];
  if (answer) {
    while (k >= 0 && old[k].from === "coach") k--;
    for (; k >= 0 && old[k].from !== "coach"; k--) before.unshift({ text: String(old[k].text), at: old[k].at, day: dayKeyOf(old[k].at, tzAt(c, old[k].at)), before: true, meets });
  }
  return [...before, ...list.map(m => ({ ...m, answer, meets, picks: one.length && saysYes(m.text) ? one[0].target : "" }))];
}

/**
 * La demande de changement de jour d'une question, et où en est l'agenda à cet instant. null : aucune demande de ce genre, ou
 * rien de sûr à en dire (pas de programme, suivi en pause, séance en cours).
 * @param {World} world @param {{ clientId: string, ref?: any }} card @param {number} now @returns {MoveAsk|null}
 */
export function moveAsk(world, card, now) {
  const c = card && clientOf(world, card.clientId);
  if (!c || (c.status && c.status !== "actif")) return null;
  const req = readMove(inContext(world, c, card.ref, now)), program = req && programFor(world, c.id);
  if (!req || !program || !arr(program.sessions).length) return null;
  const days = daysOf(world, c.id), today = todayOf(c, now), sent = req.sent;
  const ag = agenda(c, program, days, rulesOf(world, c.id), now, { decisions: world.decisions });
  const byDay = new Map(ag.days.map(d => [d.date, d]));
  const on = (/** @type {string|null|undefined} */ k) => (k ? byDay.get(k) : undefined);
  const now0 = on(today);
  if (now0 && now0.inProgress) return null;
  /** Avec le coach ce jour-là (jour d'origine d'une séance déplacée compris) ? @param {string|null} k */
  const met = k => { const d = on(k); return !!k && inPersonOn(c, k, d && d.movedFrom ? d.movedFrom : null); };
  const named = (/** @type {AgendaDay|undefined} */ d) => (d && d.name) || "Séance";
  const others = req.cited.filter(k => !req.to.includes(k)), soon = others.filter(k => k >= today), cited = soon.length === 1 ? soon[0] : null;
  /** @param {Partial<MoveAsk> & { state: MoveAsk['state'] }} x @returns {MoveAsk} */
  const say = x => ({ from: null, to: null, name: "Séance", inPerson: false, self: false, today, cited, days: [], ...x });

  const souple = scheduleOf(program).mode === "souple", ahead0 = ag.days.find(d => d.date >= today && waits(d));
  // « Finalement, je garde ma séance » : elle est bien à son jour. Déplacée entre-temps, elle peut y revenir.
  const kept = req.keep ? req.cited.find(k => k >= today && holds(on(k))) : null, away = kept ? moveAt(days, kept, today) : null, moved = away && away.kind === "out" ? away.to : null;
  if (req.keep && !moved) {
    const d = kept && waits(on(kept)) ? on(kept) : ahead0;
    return d && !souple ? say({ state: "there", from: d.date, to: d.date, name: named(d), inPerson: met(d.date) }) : null;
  }
  // « Je décale dimanche » : dimanche a une séance, c'est elle qui bouge ; sinon, c'est là qu'elle va.
  let to = moved && kept ? [kept] : req.to.length ? req.to : req.loose.filter(m => !m.origins.some(k => k >= sent && holds(on(k)))).map(m => m.target);
  // Le jour de la séance : celui qu'il nomme, sinon un jour cité qui en a une.
  /** @param {string[]} ks */
  const pickFrom = ks => {
    const next = ks.find(k => waits(on(k))), last = ks.find(k => k < sent && gap(k, sent) <= 7 && on(k)?.status === "manquee"), goal = to.find(isKey);
    // « Ma séance de mardi », écrit mercredi, à mettre jeudi : celle d'hier, la plus proche, pas celle de la semaine prochaine. « J'ai raté
    // celle de lundi » : lundi dernier.
    if (next && last && (ks.indexOf(last) < ks.indexOf(next) || (goal && goal < next && gap(last, sent) < gap(sent, next)))) return last;
    return next || ks.find(k => gap(k, sent) <= 7 && holds(on(k))) || null;
  };
  let from = moved || req.from.map(pickFrom).find(Boolean) || pickFrom(req.loose.filter(m => !to.includes(m.target)).flatMap(m => m.origins)) || pickFrom(others);
  const sure = !!from;
  // « Pas dispo samedi », « j'annule samedi », et rien n'est prévu samedi : rien à déplacer.
  const idle = !from && req.cant ? [...req.from.flat(), ...others].find(k => k >= today) || null : null;
  // Sinon la prochaine après son message ; faite depuis, c'est celle dont il parlait.
  const since = (/** @type {string} */ k) => logsOf(days[k]).some(l => countsForAgenda(l) && isNum(l.startedAt) && l.startedAt >= req.at);
  if (!from) from = (ag.days.find(d => d.date >= sent && !to.includes(d.date) && holds(d) && (d.status !== "faite" || since(d.date))) || { date: null }).date;
  to = [...new Set(to.map(k => (/^[+-]\d$/.test(k) ? shift(from || sent, Number(k)) : k)))].filter(isKey);

  // Rythme libre : aucun jour à déplacer.
  if (souple) {
    if (req.hour && c.format === "presentiel") return say({ state: "hour", inPerson: true });
    const made = to.find(k => k <= today && k >= sent && hasCounted(days[k])), k = to.find(x => x >= today) || null;
    return made ? say({ state: "made", to: made, name: named(on(made)), inPerson: met(made) })
      : say({ state: to.length && !k ? "past" : "free", to: k, inPerson: k ? met(k) : c.format === "presentiel" });
  }
  // Déjà déplacée (par le coach ou par l'élève), au jour demandé ou à un autre.
  const gone = from && !moved ? moveAt(days, from, today) : null;
  const landed = gone && gone.kind === "out" ? gone.to : to.find(k => { const m = moveAt(days, k, today); return !!m && m.kind === "in" && (!sure || m.from === from); });
  if (landed && landed >= today && waits(on(landed))) {
    const inn = (days[landed] || {}).moveIn;
    return say({ state: "done", from: inn ? inn.from : from, to: landed, name: named(on(landed)), inPerson: met(landed), by: inn && inn.by === "coach" ? "coach" : "eleve" });
  }
  // Faite depuis : au jour demandé, ou à son jour quand même.
  const made = [...to, from].find(k => !!k && k <= today && k >= sent && since(k));
  if (made) return say({ state: "made", from, to: made, name: named(on(made)), inPerson: met(made) });

  // « À 18 h plutôt ? » : le jour ne change pas, l'heure oui (l'agenda n'a pas d'heure).
  const at = req.hour ? (to.length ? to.find(k => k >= today && waits(on(k))) : from && from >= today && waits(on(from)) ? from : null) : null;
  if (at) return say({ state: "hour", from: at, to: at, name: named(on(at)), inPerson: met(at) });
  // « On peut décaler ? », « à 18 h ce soir ? », lu le lendemain : son jour est passé, c'est la prochaine qui compte.
  if (!to.length && !idle && from && from < today) {
    if (req.hour && ahead0) return say({ state: "past", from: ahead0.date, to: from, name: named(ahead0), inPerson: met(ahead0.date) });
    from = ahead0 ? ahead0.date : null;
  }
  if (req.swap && !to.length && from) return say({ state: "swap", from, name: named(on(from)), inPerson: met(from) });
  const opt = from && from >= today ? moveOptions(world, c.id, from, now, "coach") : null;
  const mine = opt && !opt.inPerson && !studentAway(world, c) ? moveOptions(world, c.id, opt.from, now, "eleve") : null;
  const base = { from, name: named(on(from)), inPerson: opt ? opt.inPerson : met(from), days: (opt ? opt.to : []).filter(k => k > today && !others.includes(k)).slice(0, 2) };
  if (idle) return ahead0 ? say({ state: "clear", from: ahead0.date, to: idle, name: named(ahead0), inPerson: met(ahead0.date) }) : null;
  if (!to.length) return opt ? say({ ...base, state: "ask", self: !!mine && mine.to.length > 0 }) : null;
  const ahead = to.filter(k => k >= today);
  if (!ahead.length) return ahead0 ? say({ state: "past", from: ahead0.date, to: to[to.length - 1], name: named(ahead0), inPerson: met(ahead0.date) }) : null;
  // Plusieurs jours possibles : le premier où elle peut vraiment aller.
  const can = opt ? ahead.find(k => opt.to.includes(k)) : undefined;
  if (can) return say({ ...base, state: "can", to: can, self: !!mine && mine.to.includes(can) });
  const k = ahead[0], there = on(k);
  // Une séance l'attend déjà ce jour-là : la sienne (rien à déplacer), ou une autre (le jour est pris).
  if (waits(there)) return opt && from && from !== k && (sure || from < k) ? say({ ...base, state: "taken", to: k, other: named(there) }) : say({ state: "there", from: k, to: k, name: named(there), inPerson: met(k) });
  // Son jour est passé (réponse le lendemain) : elle ne se déplace plus, mais se fait quand même, ce jour-là.
  if (from && from < today) return say({ ...base, state: "late", to: k });
  return opt ? say({ ...base, state: "ask", to: k }) : null;
}

/** « ta séance A », « ta séance « Dos et hanches » ». @param {string} name */
const ta = name => `ta ${seanceNom(name)}`;
/** « dimanche 27 décembre » ; le jour même : « aujourd'hui, jeudi 24 décembre ». @param {string} key @param {string} today */
const quand = (key, today) => (key === today ? `aujourd'hui, ${fmtLong(key)}` : fmtLong(key));
/** Le bouton de l'élève, sous sa séance (move-entry.js). */
const BUTTON = "« Pas possible… », dans les trois points de la séance";

/**
 * La réponse à une demande de changement de jour, en deux tournures (`draftFor` choisit) : vraie à l'instant où elle s'écrit.
 * @param {MoveAsk} a @param {string} first @returns {[string, string]}
 */
export function moveReplies(a, first) {
  const j = a.to ? fmtLong(a.to) : "", q = a.to ? quand(a.to, a.today) : "", s = ta(a.name), hi = `Bonjour ${first} !`, yo = `Salut ${first},`;
  // « au dimanche 27 décembre » ; le jour même : « à aujourd'hui, jeudi 24 décembre », et une virgule si la phrase continue.
  const now = !!a.to && a.to === a.today, au = now ? `à ${q}` : `au ${j}`, then = now ? "" : " ce jour-là", qq = now ? `${q},` : q;
  /** Un rendez-vous : le coach regarde d'abord. @type {[string, string]} */
  const look = [`${hi} Bien reçu pour ${q} : je regarde mon planning et je te confirme vite.`, `${yo} je regarde si je peux ${q}, et je te confirme vite.`];
  switch (a.state) {
    case "done":
      if (a.by !== "coach") return [`${hi} C'est tout bon : ${s} est bien ${now ? `aujourd'hui, ${j}` : `au ${j}`}.`, `${yo} pas de souci, j'ai vu : ${s} est ${now ? `aujourd'hui, ${j}` : `au ${j}`}.`];
      return a.inPerson ? [`${hi} C'est fait : on se voit ${qq} pour ${s}.`, `${yo} c'est bon pour moi, c'est fait : on se voit ${q}.`]
        : [`${hi} C'est fait : ${s} passe ${au}. Elle t'attend dans ton app${then}.`, `${yo} c'est bon : j'ai déplacé ${s} ${au}.`];
    case "can":
      if (a.inPerson) return look;
      return a.self ? [`${hi} Pas de souci pour ${q}. Déplace ${s} dans ton app : ${BUTTON}.`, `${yo} oui pour ${q}. Dans ton app, touche les trois points de ${s}, « Pas possible… », puis choisis ce jour-là.`]
        : [`${hi} Pas de souci pour ${q}. Déplace ${s} dans ton app, et dis-moi quand c'est fait.`, `${yo} oui pour ${q} : déplace ${s} dans ton app, et dis-moi quand c'est fait.`];
    case "there": return a.inPerson ? [`${hi} Rien à déplacer : on se voit bien ${q}.`, `${yo} c'est déjà bon : on se voit ${qq} pour ${s}.`]
      : [`${hi} Rien à déplacer : ${s} est bien prévue ${q}.`, `${yo} c'est déjà bon : ${s} t'attend ${q}.`];
    case "taken": {
      const alt = a.days.length ? `je te propose ${a.days.map(fmtLong).join(" ou ")}. ${a.days.length > 1 ? "Qu'est-ce qui t'arrange ?" : "Ça te va ?"}` : "dis-moi quel autre jour t'arrange.";
      return [`${hi} Le ${j}, tu as déjà la ${seanceNom(a.other)}. Pour ${s}, ${alt}`, `${yo} le ${j} est déjà pris par la ${seanceNom(a.other)}. Pour ${s}, ${alt}`];
    }
    case "late":
      if (a.inPerson) return look;
      return a.to === a.today ? [`${hi} Oui, fais-la aujourd'hui : dans ton app, onglet Séances, touche ${s}.`, `${yo} pas de souci pour aujourd'hui : ${s} se lance depuis l'onglet Séances de ton app.`]
        : [`${hi} Oui pour ${j} : ce jour-là, touche ${s} dans l'onglet Séances de ton app.`, `${yo} pas de souci pour ${j} : ce jour-là, ${s} se lance depuis l'onglet Séances de ton app.`];
    case "past": {
      const next = a.from ? `Ta prochaine séance : la ${seanceNom(a.name)}, ${quand(a.from, a.today)}.` : "";
      return next ? [`${hi} Je n'ai lu ton message qu'aujourd'hui. ${next} Ça te va, ou tu préfères un autre jour ?`, `${yo} je te réponds un peu tard. ${next} Dis-moi si ce jour te va.`]
        : [`${hi} Je n'ai lu ton message qu'aujourd'hui. Fais ta séance le jour qui t'arrange : ton programme n'a pas de jour fixe.`, `${yo} je te réponds un peu tard. Ta séance se fait le jour qui t'arrange : ton programme n'a pas de jour fixe.`];
    }
    case "made": return [`${hi} J'ai vu que ${s} est faite, ${q} : bien joué.`, `${yo} je vois que ${s} est faite, ${q}. Bien joué !`];
    case "clear": {
      const next = a.from ? (a.inPerson ? `On se voit ${quand(a.from, a.today)}.` : `Ta prochaine : la ${seanceNom(a.name)}, ${quand(a.from, a.today)}.`) : "";
      return [`${hi} Pas de souci : tu n'as pas de séance ${q}. ${next}`, `${yo} aucun problème, rien n'est prévu ${q}. ${next}`];
    }
    // Une heure, ou deux séances à échanger : l'app ne sait pas le faire, le coach regarde ; seul, on choisit son heure.
    case "hour": return a.inPerson ? [`${hi} Bien reçu pour l'heure : je regarde mon planning et je te confirme vite.`, `${yo} je regarde si je peux changer l'heure, et je te confirme vite.`]
      : [`${hi} Pas de souci : fais ${s} à l'heure qui t'arrange, ${q}.`, `${yo} aucun problème pour l'heure : ${s} se fait quand tu veux, ${q}.`];
    case "swap": return [`${hi} Bien reçu : je regarde comment échanger ces deux séances, et je te redis vite.`, `${yo} bien reçu pour l'échange de séances. Je regarde, et je te redis vite.`];
    case "free":
      if (a.inPerson) return a.to ? look : [`${hi} Pas de souci, on trouve un autre moment. Quel jour t'arrange ?`, `${yo} bien reçu. Quel autre jour t'arrange ?`];
      return a.to ? [`${hi} Pas de souci : fais ta séance ${q}, ton programme n'a pas de jour fixe.`, `${yo} oui, fais ta séance ${q} : ton programme n'a pas de jour fixe.`]
        : [`${hi} Pas de souci : fais ta séance le jour qui t'arrange, ton programme n'a pas de jour fixe.`, `${yo} aucun problème : ton programme n'a pas de jour fixe, fais ta séance quand ça t'arrange.`];
    default:
      // Un jour où elle ne peut pas aller (trop loin, jour malade), ou aucun jour dit.
      if (a.to) return [`${hi} Bien reçu pour ${q} : je regarde et je te redis vite.`, `${yo} je regarde pour ${q}, et je te redis vite.`];
      if (a.self) return [`${hi} Pas de souci. Quel jour t'arrange ? Tu peux aussi déplacer ${s} dans ton app : ${BUTTON}.`, `${yo} pas de souci. Dis-moi quel jour t'arrange, ou déplace ${s} dans ton app : ${BUTTON}.`];
      return a.inPerson ? [`${hi} Pas de souci, on trouve un autre moment. Quel jour t'arrange ?`, `${yo} bien reçu. Quel autre jour t'arrange ?`]
        : [`${hi} Bien reçu pour ${s}. Je regarde comment faire et je te redis vite.`, `${yo} bien reçu pour ${s}. Je regarde comment faire, et je te redis vite.`];
  }
}

/**
 * Ce que cet élève peut vraiment faire d'un jour qui ne va pas, dans une réponse prête à une question d'organisation. "" sans
 * programme. @param {World} world @param {Client} c
 */
export function dayHint(world, c) {
  const p = programFor(world, c.id);
  if (!p) return "";
  if (scheduleOf(p).mode === "souple") return " Pour l'organisation, fais tes séances les jours qui t'arrangent : ton programme n'a pas de jour fixe.";
  return c.format === "presentiel" ? " Si un jour ne va pas, dis-moi lequel t'arrange." : ` Si un jour ne va pas, déplace ta séance dans ton app : ${BUTTON}.`;
}

/** « Je suis malade », « j'ai de la fièvre » : l'élève, pas son enfant ; pas « je ne suis plus malade ». */
const SICK = new RegExp("\\b(?:suis|sens|tombe|reste) (?!(?:pas|plus|jamais|moins)\\b)(?:\\w+ ){0,2}(?:malade|grippee?|fievreu\\w+)\\b|\\b(?:cloue|coince)e? au lit\\b"
  + "|\\bdiarrhee\\b|\\bvomissements?\\b|\\bvomi (?:toute|cette|ce|hier|tout|deux|trois|plusieurs)\\b|\\bintoxication alimentaire\\b"
  + "|\\b(?:j'ai|avec) (?:(?:de la|la|une|le|un|un peu de|encore|toujours|chope|attrape|bien|beaucoup de|gros|grosse|\\d\\d(?:[.,]\\d)?(?: de)?) )*(?:fievre|grippe|gastro\\w*|angine|covid|bronchite|creve|rhume|sinusite|otite)\\b"
  + "|^(?:(?:salut|coucou|bonjour|bonsoir|hello|coach|desolee?)[ ,!.]*)*(?:encore |toujours |bien )?malade\\b|\\bj'ai vomi\\b|\\b(?:pris|attrape|chope) (?:un coup de )?froid\\b|\\battrape la creve\\b|\\bpatraque\\b|\\bpositi(?:f|ve) au covid\\b|\\bcovid positi(?:f|ve)\\b|\\b(?:chope|attrape) (?:un|une) (?:virus|microbe|saloperie|truc)\\b");
/** L'élève dit-il qu'il est malade, dans un de ses messages en attente ? @param {string[]} texts */
export const isSick = texts => texts.some(x => SICK.test(plainAsk(x)));
/** La salle est fermée : « l'alternative prévue dans ta séance » ne répond à rien. @param {string[]} texts */
export const gymShut = texts => texts.some(x => { const t = plainAsk(x); return SHUT.test(t) && !ELSEWHERE.test(t); });
/** Malade : du repos, et un jour à choisir quand ça va mieux. Jamais un remède, ni un jour à fixer tout de suite. @param {string} first @returns {[string, string]} */
export const sickReplies = first => [
  `Repose-toi bien, ${first} : ta séance peut attendre. Si ça dure, parles-en à un professionnel de santé. Dis-moi quand ça va mieux, et on choisit le bon jour ensemble.`,
  `Salut ${first}, repose-toi d'abord, rien ne presse. Dis-moi quand ça va mieux, et on choisit le bon jour pour reprendre. Si ça dure, parles-en à un professionnel de santé.`,
];

/** Le jour cité, en un mot : « samedi » (« pour les repas de samedi »). @param {string} key */
export const citedDay = key => dayName(wdn(dn(key)));

/**
 * La demande et l'agenda, en faits pour le copilote (il ne lit pas l'agenda, et « demain » n'est plus demain quand le coach
 * répond). @param {MoveAsk} a @returns {string}
 */
export function moveFact(a) {
  const s = `sa ${seanceNom(a.name)}`, from = a.from ? ` du ${fmtLong(a.from)}` : "", to = a.to ? fmtLong(a.to) : "";
  const not = "l'agenda n'a pas bougé, ne pas dire que c'est fait";
  switch (a.state) {
    case "done": return `${s} est déplacée au ${to} : c'est fait`;
    case "can": return `demande : passer ${s}${from} au ${to} ; ${not}${a.inPerson ? ", rendez-vous à confirmer" : ""}`;
    case "there": return `${s} est déjà prévue ${to} : rien à déplacer`;
    case "taken": return `demande : passer ${s}${from} au ${to}, où la ${seanceNom(a.other)} est déjà prévue ; ${not}`;
    case "late": return `${s}${from} n'a pas été faite ; demande : la faire ${to} ; ${not}`;
    case "past": return `le jour demandé est passé${a.from ? ` ; prochaine séance : ${fmtLong(a.from)}` : ""}`;
    case "made": return `${s} est faite, ${to}`;
    case "clear": return `aucune séance prévue ${to}${a.from ? ` ; prochaine séance : ${fmtLong(a.from)}` : ""}`;
    case "hour": return `demande : changer l'heure de ${s}${to ? `, ${to}` : ""} (le jour ne change pas ; l'agenda n'a pas d'heure)${a.inPerson ? ", rendez-vous à confirmer" : ""}`;
    case "swap": return `demande : échanger ${s}${from} et une autre séance ; ${not}`;
    case "free": return `programme sans jour fixe : séance le jour qui l'arrange${to ? `, ${to} compris` : ""}`;
    default: return `demande : changer ${s}${from} de jour${to ? `, pour ${to}` : ", sans dire lequel"} ; ${not}`;
  }
}

/**
 * Le jour où l'élève a écrit « demain » ou « ce soir », s'il n'est plus aujourd'hui : ces mots ont changé de sens. null sinon.
 * @param {World} world @param {{ clientId: string, ref?: any }} card @param {number} now @returns {string|null}
 */
export function writtenOn(world, card, now) {
  const c = card && clientOf(world, card.clientId);
  if (!c) return null;
  const today = todayOf(c, now), old = messagesOf(world, c, card.ref, now).filter(m => m.day < today && /\b(?:apres-?demain|demain|ce (?:soir|matin|midi)|aujourd'?hui|hier|cet apr)/.test(plainAsk(m.text)));
  return old.length ? old[old.length - 1].day : null;
}
