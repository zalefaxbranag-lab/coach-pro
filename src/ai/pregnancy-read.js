// @ts-check
/**
 * L'élève dit-il qu'une grossesse est en cours, ou qu'un accouchement est récent (E5-05) ? Peu de gens écrivent « je suis enceinte » :
 * « mon test de grossesse est positif », « j'attends un bb », « je suis encinte », « g acouché ya 1 mois ». Lu dans le fil, le bilan, l'assistant et la
 * dictée ; ce que ça change : engine/care.js. Une erreur se défait d'un geste (« Ce n'est pas ça »), mais ses séances deviennent douces
 * d'ici là : on ne devine pas. Ne comptent pas :
 * - quelqu'un d'autre (« ma sœur est enceinte »), une crainte ou un projet (« si je tombe enceinte »), une façon de parler (« on dirait
 *   que je suis enceinte », un ventre gonflé), une enceinte qui fait de la musique ;
 * - un accouchement de plus de six mois (`RECENT` : la même limite que le questionnaire), une grossesse finie, sans date connue ;
 * - une grossesse perdue : « Une grossesse ? » serait la pire des réponses.
 * - « mon test est positif », sans dire lequel (le Covid aussi en a un).
 * « On attend un bébé », « mon bébé a deux mois » : vrai aussi pour l'autre parent ; ces mots-là ne comptent pas pour un homme.
 * Pur. Phrases d'essai : tests/ai/pregnancy-read.test.js (une phrase mal lue s'y ajoute d'abord).
 */
import { remember } from "../lib/memo.js";
import { tidy } from "./safety.js";

/** Mois après un accouchement où l'app reste prudente : « moins de 6 mois » au questionnaire. */
export const RECENT = 6;

/** Texte à plat : minuscules, sans accents, ponctuation → espace, « p'tit » → « petit ». @param {string} t */
export const flat = t => t.toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9+]+/g, " ").replace(/\bp ?tit/g, "petit").trim();
/** @param {string} s @param {string} [f] */
const re = (s, f = "") => new RegExp(s, f);
/** Plusieurs façons d'écrire la même chose. @param {string[]} l */
const any = (...l) => re(l.join("|"));

/* ---------- Les mots, et comme on les écrit sur un téléphone ---------- */
/** « enceinte » : encinte, enseinte, ensinte, anceinte, enciente, enceintte. Jamais « en cent », ni « en Seine ». */
const ENC = "(?:(?:en|an)(?:c|s|ss|sc)(?:ei|ai|i|e)nn?tt?(?:ee?s?)?|en ceintes?|en[cs]ie?nte|en[cs]ei(?:te|ne|tne)|en[cs]einet|pregnante?)";
/** « je suis » : jsuis, chuis, jui, jesuis. */
const JE = "(?:je ?suis|je sui|j ?suis?|jss?|chuis?|chu|jui)";
/** « grossesse », « accouch… », « césarienne ». */
const GRO = "gro(?:ss?|c)ess?es?", ACC = "a(?:cc?|k)ouch", CESA = "[cs][ea][sz]a?i?ri[ea]nn?e";
const BABY = "(?:bebes?|bb|bbs|baby|nouveau ne|nourrisson)", MUM = "(?:maman|mere)";
/** Ce qui peut se glisser entre « je suis » et « enceinte » : « peut-être », « de nouveau », « fatiguée et » (pas « avec une amie »). */
const SO = "(?:(?:peut etre|surement|sans doute|probablement|certainement|possiblement|potentiellement|apparemment|normalement|effectivement|de nouveau|a nouveau|encore|bien|deja|toujours|actuellement|aussi|moi|a priori|officiellement|juste|tout|aujourd hui|donc|en fait|fatiguee?|crevee?|vraiment|bel et|enfin|bientot|car|et|mais) )*";
const ORDER = "(?:premiere?|\\d{1,2} ?(?:er|e|eme|ere|ier)|deuxieme|seconde?|troisieme|quatrieme|cinquieme|sixieme|septieme|huitieme|neuvieme)";
const MONTHS = ["janv(?:ier)?", "fev(?:rier)?", "mars", "avril", "mai", "juin", "juillet", "aout", "sept(?:embre)?", "oct(?:obre)?", "nov(?:embre)?", "dec(?:embre)?"];
const MONTH = `(?:${MONTHS.join("|")})`;

/* ---------- Les durées ---------- */
const NUM = "(?:\\d{1,3}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|dix huit|vingt|quelques|plusieurs|des)";
/** @type {Record<string, number>} */
const WORDS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, "dix huit": 18, vingt: 20, quelques: 3, plusieurs: 4, des: 4 };
/** « 3 semaines », « un mois », « quelques jours » : deux morceaux capturés. */
const SPAN = `(${NUM}) (jours?|jrs?|j|semaines?|sems?|mois|ans?|annees?)\\b`;
/** Un moment du passé : « il y a », « ya », « voilà », « ça fait ». */
const AGO = "(?:il y a|y a|ya|ia|voila|ca fait|sa fait|remonte a)";
const ABOUT = "(?:(?:plus de|un peu plus de|moins de|environ|presque|bientot|deja|a peine|a peu pres|tout juste|juste|maintenant) )*";
/** Une date à venir : « pour mai », « dans deux mois », « fin janvier ». */
const SOON = `(?:pour|dans|en|d ici|fin|debut|mi|cet|cette|bientot|le \\d{1,2}) ?(?:(?:la|le|les|l|fin|debut|mi|mois de) )*(?:${NUM} (?:jours?|semaines?|mois)|${MONTH}|ete|hiver|automne|printemps|annee|$)`;

/** Combien de mois dure `n` `unit`. @param {string} n @param {string} unit */
function months(n, unit) {
  const x = /^\d/.test(n) ? Number(n) : WORDS[n] || 1;
  return /^j/.test(unit) ? x / 30 : /^s/.test(unit) ? x / 4.35 : /^m/.test(unit) ? x : x * 12;
}
/** Les motifs de `span`, écrits une fois. @type {Record<string, RegExp>} */
const SPANS = {};
/** Première durée de `s`, en mois, ou null. `lead` : ce qui doit la précéder. @param {string} s @param {string} lead */
function span(s, lead) {
  const m = s.match(SPANS[lead] = SPANS[lead] || re(`\\b${lead} ${ABOUT}${SPAN}`));
  return m ? months(m[1], m[2]) : null;
}
/** Un passé lointain sans durée : « l'an dernier », « à l'époque », « en 2019 ». @param {string} s @param {string} today */
function longAgo(s, today) {
  if (/\b(?:l annee derniere|l an dernier|l an passe|l annee passee|longtemps|a l epoque|autrefois|jadis|quand j avais \w+(?: \w+)? ans)\b/.test(s)) return true;
  const y = s.match(/\b((?:19|20)\d\d)\b/);
  return !!y && (!today || Number(y[1]) < Number(today.slice(0, 4)));
}
/** « en novembre », vu d'aujourd'hui : combien de mois en arrière (null : pas de mois, ou jour inconnu). @param {string} s @param {string} today */
function sinceMonth(s, today) {
  const i = MONTHS.findIndex(m => re(`\\b(?:en|de|debut|fin|mi|depuis|au mois de|\\d{1,2}) ${m}\\b`).test(s));
  return i < 0 || !today ? null : (Number(today.slice(5, 7)) - 1 - i + 12) % 12;
}
/**
 * Ce qui est dit entre `from` et `to` de `s` est-il récent ? La durée la plus proche décide : juste après (« j'ai accouché il y a deux
 * mois »), sinon juste avant (« il y a trois ans, j'ai accouché », « six semaines après mon accouchement »), sinon le mois. Rien de dit :
 * oui, sauf si `sure` l'exige. @param {string} s @param {number} from @param {number} to @param {string} today @param {boolean} [sure]
 */
function recent(s, from, to, today, sure = false) {
  const after = s.slice(to), before = s.slice(0, from);
  if (longAgo(after, today) || longAgo(before, today)) return false;
  const just = s.slice(0, to).match(re(`\\b${SPAN}(?: et demie?)? (?:apres|post|depuis|suite a)(?: (?:mon|l|un|une|ma|la|le))? (?:${ACC}ement|${CESA}|episio(?:tomie)?|naissance|bebe|bb)$`));
  const d = span(after, SINCE) ?? (just ? months(just[1], just[2]) : null) ?? span(before, AGO) ?? sinceMonth(after, today);
  if (d !== null) return d <= RECENT;
  return !sure || /\b(?:hier|avant hier|ce matin|cette nuit|(?:semaine|mois) derniere?|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|recemment|vien[st] de naitre)\b/.test(s);
}

/* ---------- Ce qui ne compte pas ---------- */
/** Quelqu'un d'autre : une phrase sans « je » parle peut-être d'elle. */
export const OTHER = /\b(?:ma|mon|sa|son|leur|une|la|notre|d une|des) (?:\w+ )?(?:soeurs?|femmes?|copines?|compagne|epouse|amies?|belle (?:soeur|fille|mere)|fille|cousines?|collegues?|voisine|mere|maman|tante|coach|chef\w*|patronne|niece|filleule|prof|pote|clientes?|eleves?)\b|\belle (?:est|a|va|attend)\b|\bsa grossesse\b|\bson accouchement\b/;
/** L'autre parent qui parle (« ma femme et moi »). */
const PARTNER = /\bma (?:femme|copine|compagne|cherie|meuf|conjointe|fiancee)\b|\bmon epouse\b|\b(?:papa|le pere)\b/;
/** Une façon de parler, ou ce que d'autres croient : « on dirait que je suis enceinte » (un ventre gonflé). */
const LOOKS = re(`\\b(?:on (?:dirait|croirait|croit|pense|me demande|m a demande|m a pris)|comme si|l air|l impression|(?:gens|tout le monde|ils|elles|elle|il|medecin) (?:croient?|pensent?|me demandent?)|pas que je (?:suis|sois)|avant que je sois|si jamais) (?:\\w+ ){0,5}?${ENC}\\b|\\b${ENC} (?:\\w+ ){0,3}(?:tellement|mdr|lol|avec ce ventre|de mon (?:repas|burger|couscous))`);
/** Une grossesse perdue ou arrêtée. */
const LOST = re(`\\b(?:j ?ai|j|g|je viens|on a|nous avons|suite a|apres|depuis|ma|notre|c etait) (?:\\w+ ){0,4}(?:fausses? couches?|ivg|avorte\\w*|avortement|imv|img|${GRO} (?:extra uterine|arretee|interrompue))\\b|\\b(?:perdu|perds) (?:le|mon|notre|un) (?:bebe|bb|enfant)\\b|\\bplus ${ENC}\\b|\\bcoeur (?:du bebe |du bb )?ne bat(?:tait)? plus\\b|\\bmort ne\\b`);
/** L'enfant de quelqu'un, ou le sien, déjà grand : « je vais avoir un enfant à garder », « j'ai eu une fille au téléphone ». Effacé avant de lire. */
const MINDED = re(`\\b(?:${BABY}|enfants?|garcons?|filles?|fils) (?:\\w+ )?(?:a (?:garder|gerer|charge|la maison|table|surveiller|recuperer|emmener)|en garde|au telephone|dans (?:mon|ma|mes|le|la|les|notre) (?:equipe|cours|groupe|salle|bureau|classe|seances?)|chez (?:moi|nous)|comme (?:coach|voisine?|collegue|partenaire)|malades?)\\b`, "g");
/** Dit au passé : « j'ai pris vingt kilos pendant ma grossesse », « je courais avant ». */
const PAST = /\bj ?(?:ai|avais) (?:\w+ )?(?:pris|perdu|arrete|fait|eu|ete|mange|couru|repris|stoppe|garde)\b|\bje n ai\b|\b(?:j|je) (?!vais\b|sais\b|fais\b|\w+rais\b)\w+ais\b|\bpris \d|\b(?:premiere|derniere|precedente|avant ma|depuis ma|apres ma) (?:\w+ )?gro/;

/* ---------- Dit par l'élève, au présent ---------- */
const NOT_REAL = `(?! (?:d (?:un|une)|de (?:mon|ma|mes|ce|cette)) (?:burpees?|squats?|series?|seances?|memoire|these|rapport|livre|projet|texte|dossier))`;
const ALONE = "(?! (?:solo|seule|poule|au foyer|a (?:plein temps|temps plein)|celibataire|d (?:un|une) ch\\w+))";
const NOW = [
  re(`(?<!\\bsi )(?<!\\bsi que )\\b${JE} ${SO}${ENC}\\b`),
  re(`^suis ${SO}${ENC}\\b`),
  re(`(?<!\\bsi )\\bje (?:serais|pense etre|crois etre|dois etre|me sens) ${SO}${ENC}\\b`),
  re(`\\bje me demande si ${JE} (?:pas )?${ENC}\\b`),
  re(`\\b(?:se peut|possible|probable|peur|crains|parait|chances?|risques?) (?:\\w+ )?que je (?:sois|suis|serais) ${SO}${ENC}\\b|\\bpeur d etre ${ENC}\\b`),
  re(`\\b(?:etant|moi) ${ENC}\\b`),
  re(`^${ENC}\\b(?! (?:bluetooth|jbl|bose|sony|marshall|connectee?|portable|sans fil|sono|audio|de (?:sport|musique|salle|sonorisation)))`),
  // « J'attends un bébé », « un petit bout », « mon deuxième pour mai » ; jamais « mon premier programme » ni « ma fille à l'école ».
  re(`\\bj ?attends? (?:un |une |le |la |notre |mon |ma |des |deux |les |bientot |aussi )*(?:(?:petite?|futur|nouveau|autre|${ORDER}) )*(?:${BABY}|heureux evenement|jumeaux|jumelles|triples|petits? bouts?|petite? (?:garcon|fille|ange|etre|frere|soeur))\\b`),
  re(`\\bj ?attends? (?:un|une|notre|mon|ma|des|deux) (?:${ORDER} )?(?:garcons?|enfants|(?<=(?:un|${ORDER}) )enfant)\\b|\\bj ?attends? une fille\\b`),
  re(`\\bj ?attends? (?:notre|mon|un) (?:petit )?${ORDER}(?:$| (?=${SOON}))`),
  re(`\\b(?:je|j) ?(?:vais|va|vai|v) (?:bientot |enfin |encore )?(?:etre|devenir) (?:bientot |enfin |encore |de nouveau )?(?:une )?${MUM}\\b${ALONE}`),
  re(`\\bje (?:deviens|devient|serai) (?:bientot |enfin |de nouveau )?${MUM}\\b${ALONE}|\\b${JE} (?:une )?(?:futur|future|bientot) ${MUM}\\b`),
  re(`\\b(?:je|j) ?(?:vais|va|vai|v) (?:bientot )?avoir (?:un|mon|une|des|notre) (?:(?:petite?|autre|${ORDER}) )*(?:${BABY}|enfant|garcon|fille|jumeaux|jumelles)\\b(?!(?<=\\bmon (?:enfant|garcon)) (?:ce|cette|tout|toute|samedi|dimanche|pendant|la semaine)\\b)`),
  re(`\\b(?:je|j) ?(?:vais|va|vai|v|dois|devrais) (?:bientot )?${ACC}er\\b${NOT_REAL}`),
  re(`\\bj ${ACC}e (?:dans|en|le|fin|debut|mi|bientot|au|pour|normalement|theoriquement|la semaine|ce mois|cet?t?e?)\\b`),
  re(`\\b(?:mon |l )?${ACC}ement (?:est )?(?:prevu|sera|aura lieu|approche)\\b|\\bmon terme est\\b`),
  re(`\\b${JE} ${SO}(?:tombee? )?en cloque\\b|\\bpolichinelle dans le tiroir\\b|\\bje porte (?:des (?:jumeaux|jumelles)|la vie(?! (?:de|des|du|en|pro\\w*)\\b))\\b`),
  re(`\\bma (?:\\w+ )?${GRO} (?:se passe|avance|est|va|commence|devient|me|m|evolue|touche)\\b(?! (?:finie|terminee|loin|derriere))`),
  re(`\\b(?:appris|annoncer?|confirmer?|decouvert|j ?ai|je (?:vis|debute|commence|demarre)|avec|malgre|vu|c est|pour|a cause de) (?:\\w+ ){0,2}?(?:ma|une) (?:${ORDER} )?${GRO}\\b(?! (?:il y a|en (?:19|20)|passee|precedente|difficile (?:il|en)))`),
  /\bmon (?:premier|deuxieme|troisieme|\d) ?(?:er|e|eme|ere)? ?trimestre\b(?! (?:de |d |a la fac|au (?:boulot|travail)|scolaire|fiscal|chiffre|commercial))/,
  re(`\\b${JE} (?:a|en|de) (?:\\w+ )?\\d{1,2} ?sa\\b(?=$| (?:et|donc|la|mais|je|j|maintenant|aujourd|ce|est|\\+|\\d))|\\b\\d{1,2} semaines? d amenor+hee\\b`),
  re(`\\b(?:${JE}|j en suis|j entame|j attaque|j arrive|j approche|je (?:rentre|passe|entre)) (?:\\w+ ){0,4}?(?:${NUM}|${ORDER}|debut|milieu|fin|cours) (?:(?:mois|semaines?|trimestre) )?(?:et demie? )?(?:de (?:ma |la )?)${GRO}\\b`),
  re(`\\b(?:bebe|bb) (?:\\w+ ){0,3}dans (?:mon|le) (?:ventre|bidon|bide)\\b|\\bsen(?:s|ti|tir) (?:\\w+ )?(?:le |mon )?(?:bebe|bb) (?:bouger|taper|bouge)\\b`),
  re(`\\b(?:petite?|futur|future) (?:frere|soeur) (?:(?:arrive|est prevue?|prevue?) )(?=${SOON})`),
  re(`\\b(?:je (?:suis|pars|serai|rentre|reviens|sors)|j ?suis|chuis|mon|fini|reprends? (?:\\w+ ){0,3}(?:apres|de)) (?:\\w+ ){0,3}?conges? mat(?:er(?:nite)?)?\\b`),
];
/** Vrai aussi pour l'autre parent, ou dit sans « je » : ni un homme, ni quelqu'un d'autre dans la phrase. */
const MAYBE = [
  re(`\\b(?:on|nous) (?:attend|attends|attendons) (?:un |une |notre |des |deux |bientot )*(?:(?:petite?|futur|nouveau|autre|${ORDER}) )*(?:${BABY}|enfant|heureux evenement|jumeaux|jumelles|petit bout|(?<=petit )${ORDER}|(?<=notre )${ORDER}$)(?:\\b|$)`),
  re(`\\bon va (?:bientot )?avoir (?:un|notre|une) (?:(?:petite?|autre|${ORDER}) )*(?:${BABY}|enfant)\\b`),
  re(`\\b(?:${BABY}|heureux evenement) (?:est )?(?:en route|en preparation)\\b|\\b${BABY} (?:numero )?(?:\\d )?(?:(?:arrive|est prevue?|prevue?) )?(?=${SOON})|\\b${BABY} arrive bientot\\b|\\bnaissance (?:est )?prevue\\b`),
  re(`\\b(?:futur|future|bientot) ${MUM}\\b`),
  re(`(?<!\\betait )(?<!\\betais )\\b${ENC} (?:de )?${NUM} (?:mois|semaines?|sa|jours?)\\b`),
  re(`\\b(?:${NUM}|${ORDER}) (?:mois|trimestre|semaines?) (?:et demie? )?(?:de (?:ma |la )?)?${GRO}\\b|\\b(?:debut|premiers mois|fin) de (?:ma )?${GRO}\\b|\\b${GRO} (?:a risques?|gemellaire|pathologique)\\b|\\bla ${GRO} (?:se passe|avance)\\b`),
  /\b(?:peur|dangereux|risques?|risque|mauvais|grave|nocif|bon|inquiete) pour (?:le |mon )?(?:bebe|bb)\b|\bmal (?:au|a mon) (?:bebe|bb)\b/,
];

/** Une échographie de grossesse, même au passé : c'est maintenant. */
const SCAN = /\becho(?:graphie)? (?:du (?:bebe|bb)|de (?:datation|grossesse)|des \d+ semaines|morpho\w*|du (?:premier|deuxieme|troisieme|1er|2e|3e) trimestre)\b|\b(?:premiere|1ere|2e|deuxieme) echo\b(?! (?:du|de|des) )/;

/* ---------- Un accouchement ---------- */
const NO = "(?!(?:pas|jamais|plus|peur|failli|cru|croyais|pense|envie|l)\\b)";
/** Dit au passé : récent, sauf une date qui dit le contraire. */
const BIRTH = [
  re(`\\b(?:j ?ai|g|je viens (?:tout )?(?:juste )?d|j ?viens (?:juste )?d) ?(?:${NO}\\w+ ){0,2}?${ACC}(?:e|er|es|ee)\\b${NOT_REAL}`, "g"),
  re(`\\b${JE} (?:tout juste |juste )?${ACC}ee\\b`, "g"),
  re(`^${ACC}(?:e|er|ee)\\b(?= (?:${AGO}|depuis|hier|ce matin|cette nuit|la semaine|le mois|en|par)\\b)`, "g"),
  /\b(?:je|j) ?viens d avoir (?:un|mon|une|notre) (?:\w+ )?(?:bebe|bb|enfant)\b|\b(?:bebe|bb) vien[st] de naitre\b/g,
];
/** Dit de loin (« mon accouchement ») : il faut une date récente à côté, ou une reprise du sport. */
const BIRTH_NEAR = [
  re(`(?:^|\\b(?:mon|l|un|d|cet|apres|depuis|post|episio) )${ACC}ement\\b`, "g"),
  re(`(?:^|\\b(?:ma|une|la|par|en|de|d|ou|apres) )${CESA}\\b|\\bepisio(?:tomie)?\\b`, "g"),
  re(`\\b(?:donne|donner) naissance\\b|\\bj ?ai eu (?:mon|un|une|notre) (?:(?:petite?|${ORDER}) )*(?:${BABY}|enfant|fille|garcon)\\b`, "g"),
  re(`\\b(?:mon|ma|notre|le) (?:petite? )?(?:${BABY}|fils|fille|garcon|petite?|puce) (?:est|et) (?:nee?|arrivee?)\\b`, "g"),
  re(`\\b(?:devenue? |suis )(?:enfin )?${MUM}\\b`, "g"),
  /\b(?:apres|depuis) (?:le |mon |la )?(?:bebe|bb|naissance)\b/g,
];
const BACK = /\b(?:repren\w*|repris\w*|reprise|recommenc\w*|remett\w*|remets?|recuper\w*|sors|viens d avoir)\b/;
/** Elle nourrit ou revient de la maternité : récent, sans qu'il faille de date. */
const NURSING = /\bj ?al+ait+e\b(?! (?:plus(?! de\b)|pas|jamais)\b)|\bje l al+ait+e\b|\b(?:mon|en plein|pendant l|sous) al+aitement\b|\bje suis (?:en al+aitement|al+aitante)\b|\bmaman al+aitante\b|\bje (?:tire mon lait|donne le sein)\b|\bpost ?partum\b|\bpost ?natale?\b|\bretour de couches?\b/;
const WARD = /\b(?:sors|sortie?|rentre|rentree) de (?:la )?mater(?:nite)?\b/;
/** Un bébé de quelques mois : « mon bébé a deux mois », « j'ai un bébé de trois semaines », « ma fille a 2 mois ». */
const NEWBORN = [
  re(`\\b(?:mon|notre|le) (?:petite? |dernier )?${BABY} (?:a|va avoir|aura|a eu|de|vient d avoir) ${ABOUT}${SPAN}`),
  re(`\\b(?:un|une|avec|mon) (?:petite? |mini )?${BABY} (?:de|d|qui a|age de) ${ABOUT}${SPAN}`),
  re(`\\b(?:ma fille|mon fils|mon petit|ma petite|mon petit bout|ma puce) (?:a|a eu|va avoir|vient d avoir|de) ${ABOUT}${SPAN}(?! de )`),
  re(`\\b${MUM} d (?:un|une) (?:petite? )?(?:garcon|fille|enfant|${BABY}) (?:de|d) ${ABOUT}${SPAN}`),
];

/** Un test de grossesse et son résultat, même en deux phrases. @param {string} t @param {boolean} other quelqu'un d'autre dans le texte */
function testPositive(t, other) {
  if (!re(`\\btests? (?:\\w+ ){0,3}?(?:${GRO}|gross)\\b`).test(t) || (other && !/\b(?:mon|j ?ai|g|je) (?:\w+ ){0,3}?tests?\b/.test(t))) return false;
  if (/\bnegati(?:f|ve?)s?\b|\bpas (?:encore )?(?:ete )?pos+iti|\bfaux positif|\bsi (?:le|mon|il) (?:\w+ ){0,3}positif/.test(t)) return false;
  return /\bpos+iti(?:f|ve?)s?\b|\bpositf\b|\b(?:deux|2|deuxieme|2e|2eme) (?:barres?|traits?|lignes?|bandes?)\b|\btests? (?:\w+ ){0,4}\+(?: |$)/.test(t);
}
/**
 * De quoi éviter tout le reste : presque aucun message n'en parle. Lu sur le texte à plat ; chaque mot dont une tournure plus haut a
 * besoin doit y être (« je vais avoir un garçon », « je porte la vie »), sinon elle n'est jamais essayée.
 */
const HINT = /(?:en|an)(?:ss|sc|[cs])(?:ei|ai|ie?|e)[nt]|en ceint|pregn|attend|\b(?:maman|mere|bebes?|bbs?|baby|nourrisson|enfants?|garcons?|filles?|fils|puce|petite?s?|jumeaux|jumelles|freres?|soeurs?|sein|lait|naissance|natale?|couches?|echo(?:graphie)?|terme|trimestre)\b|nouveau ne|a(?:cc?|k)ouch|gro(?:ss?|c)es|gross\b|cloque|tiroir|porte la vie|\d ?sa\b|amenor|mater|conges? mat|[cs][ea][sz]a?i?ri[ea]n|episio|al+ait|partum/;
const FUTURE_MUM = re(`\\b(?:une )?(?:futur|future|bientot) ${MUM}\\b`, "g");
/** Enceinte de nouveau, dit après une perte. */
const AGAIN = re(`(?<!\\bsi )\\b${JE} (?:de nouveau |a nouveau |encore |enfin )*${ENC}\\b|\\bj ?attends? un (?:bebe|bb|enfant)\\b`);
/** « Je suis tombée enceinte », « j'ai appris que j'étais enceinte ». */
const FELL = re(`\\b${JE} (?:re)?tombee? ${ENC}\\b|\\b(?:appris|decouvert|su|confirme|annonce|vu|apprendre|decouvrir) (?:\\w+ ){0,3}?que j etais ${ENC}\\b`);
const DURING = re(`\\bpendant ma ${GRO}\\b`);
const MINE = re(`\\b(?:j ?ai|g|je|mon ${ACC}ement|ma ${CESA})\\b`), BODY = re(`${ACC}|${CESA}|episio`);
const SINCE = `(?:${AGO}|depuis)`;

/** Le texte corrigé s'il peut en parler, ou null. Fautes et « euh » d'abord : « je suis enceitne » se lit comme « enceinte ». */
const hinted = remember(text => { const full = tidy(text), all = flat(full); return HINT.test(all) ? Object.freeze({ full, all }) : null; });

/**
 * @param {unknown} text ce que l'élève a écrit
 * @param {{ sex?: string, today?: string }} [who] `sex` : celui de sa fiche ; `today` (AAAA-MM-JJ) : « en 2019 » est loin, « en novembre » se compte
 * @returns {'grossesse'|'naissance'|null}
 */
export function pregnancyRead(text, who = {}) {
  if (typeof text !== "string") return null;
  const said = hinted(text.slice(0, 4000));
  if (!said) return null;
  const { full, all } = said, man = who.sex === "M", today = who.today || "";
  const asked = /\?/.test(full), parts = full.split(/[.!?;\n…]+/).map(x => flat(x).replace(MINDED, "personne")).filter(Boolean);
  const other = OTHER.test(all.replace(FUTURE_MUM, " "));
  if (LOST.test(all) && !/\bpeur (?:d une |de (?:faire )?(?:une )?|d en (?:faire|refaire) )(?:nouvelle )?fausse couche\b/.test(all)) {
    // Enceinte de nouveau, après une fausse couche : seulement si c'est dit ensuite, ou à part, et si la perte n'est pas toute proche.
    if (/\b(?:hier|avant hier|aujourd hui|ce matin|cette (?:nuit|semaine)|vien[st]|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|semaine derniere)\b/.test(parts.filter(s => LOST.test(s)).join(" "))) return null;
    return parts.some(s => { const m = s.match(LOST); return AGAIN.test(m ? s.slice((m.index || 0) + m[0].length) : s) && !LOOKS.test(s); }) ? "grossesse" : null;
  }
  if (parts.some(s => NOW.some(r => r.test(s)) && !LOOKS.test(s)) || testPositive(all, other)) return "grossesse";
  if (!other && /(?:^|[^\d,.])(?:[4-9]|[1-3]\d|4[0-2])\s?SA\b/.test(full)) return "grossesse"; // semaines d'aménorrhée, en capitales
  for (const s of parts) {
    // « Je suis tombée enceinte », « j'ai appris que j'étais enceinte » : au passé, sauf si c'était il y a longtemps.
    const m = s.match(FELL);
    if (m && !LOOKS.test(s) && !longAgo(s, today) && (span(s.slice(m.index), SINCE) ?? span(s.slice(0, m.index), AGO) ?? 0) <= 9) return "grossesse";
    // « Je peux courir pendant ma grossesse ? » : maintenant ; « j'ai pris vingt kilos pendant ma grossesse » : autrefois.
    if (DURING.test(s) && !PAST.test(s) && (asked || /\bje (?:peux|dois|veux|continue|fais)\b|\bj ?ai (?:le )?droit\b|\badapt/.test(s))) return "grossesse";
  }
  for (const [i, s] of parts.entries()) {
    // La date dans la phrase d'après : « J'ai accouché ! C'était il y a trois ans. »
    const next = parts[i + 1] && /^(?:c etait|ca fait|il y a|y a|ya|en (?:19|20)\d\d)\b/.test(parts[i + 1]) ? `${s} ${parts[i + 1]}` : s;
    for (const r of BIRTH) for (const m of s.matchAll(r)) if (recent(next, m.index, m.index + m[0].length, today)) return "naissance";
    const own = MINE.test(s), theirs = OTHER.test(s.replace(/\bma (?:maman|mere|fille)\b/g, " ")) && !own;
    if (!theirs) for (const r of BIRTH_NEAR) for (const m of s.matchAll(r)) {
      const body = BODY.test(m[0]); // son corps à elle ; le reste, l'autre parent peut le dire aussi
      if (!body && (man || PARTNER.test(all) || /\b(?:maman|mere)\b/.test(m[0]) && !span(s.slice(m.index), SINCE))) continue;
      const end = m.index + m[0].length;
      if (recent(next, m.index, end, today, true) || (BACK.test(s) && !/maman|mere/.test(m[0]) && recent(next, m.index, end, today))) return "naissance";
    }
    if (NURSING.test(s) && !OTHER.test(s.replace(/\bma fille\b|\bmaman al+aitante\b/g, " "))) return "naissance";
    if (man || PARTNER.test(all)) continue;
    if (WARD.test(s) && !OTHER.test(s.replace(/\bma fille\b/g, " "))) return "naissance";
    for (const r of NEWBORN) { const m = s.match(r); if (m && months(m[1], m[2]) <= RECENT && !/\b(?:chien|chiot|chat|chaton|soeur|frere|neveu|niece|amie?|copine)\b/.test(s)) return "naissance"; }
    if ((SCAN.test(s) || (MAYBE.some(r => r.test(s)) && !PAST.test(s))) && !LOOKS.test(s) && !OTHER.test(s.replace(FUTURE_MUM, " "))) return "grossesse";
  }
  return null;
}

/** Une question sur le sport ou les repas pendant une grossesse, sans dire que c'est la sienne : la même réponse prudente, sans rien retenir. @param {unknown} text */
export function asksPregnancy(text) {
  if (typeof text !== "string") return false;
  const t = flat(tidy(text.slice(0, 1000)));
  if (longAgo(t, "") || (span(t, `(?:${AGO}|depuis|apres)`) ?? 0) > RECENT) return false;
  return re(`\\b(?:${ENC}s?|${GRO}|${ACC}ement|al+aitement|post ?partum|${CESA})\\b`).test(t) && !OTHER.test(t.replace(/\bune femme (?=en)/g, " ")) && !LOST.test(t)
    && !any(`\\b(?:pas|plus|jamais) ${ENC}\\b`, `\\b${ENC} (?:bluetooth|jbl|connectee|portable|audio|de la)\\b`, `\\b(?:mon|l|une|cette|les|des|sans) ${ENC}\\b`).test(t);
}
