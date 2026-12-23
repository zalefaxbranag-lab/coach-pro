// @ts-check
/**
 * Ce qui se comprend dans une dictée mais ne s'y note pas : « j'ai mes règles », « j'ai pas pu faire ma séance », « j'ai pris 2 kilos »,
 * « rien mangé ce matin »… Jamais « Pas compris », jamais une fausse saisie : l'écran dit où ça se passe
 * (views/student/dictation-hints.js). Travaille sur le texte normalisé dont la ponctuation est devenue « | », nombres déjà réécrits
 * (`spoken`). Pur.
 */
import { KILO, SMALL } from "./spoken.js";
import { LIFT } from "./weigh-read.js";

/**
 * - `regles` : ses règles ; `seance_non` : séance pas faite, ou repoussée ; `seance_moitie` : arrêtée en route ;
 * - `pas_fait` : un exercice pas fait (« pas fait de gainage ») ;
 * - `kilos` : une différence de poids (« pris 2 kilos »), pas une pesée ; `poids` : un nombre de kilos seul (« 68 kilos »), ou une
 *   pesée sans son chiffre ;
 * - `jeun` : pas mangé ; `coucher` : l'heure du coucher sans celle du lever ; `sieste` ; `mesure` : un tour sans son chiffre
 *   du jour (`tour`), que l'app ne suit pas, dit deux fois, ou sa taille debout (`tape`) ;
 * - `plus_mal` : « j'ai plus mal au genou », qui se lit dans les deux sens (`zone`) ; `mieux` : « mon genou va mieux », encore un peu ou
 *   plus du tout ? (`zone`) ;
 * - `objectif` : un chiffre sous le but de l'habitude (`habit`, `kindOf`) ; `compteur` : des pas ou de l'eau, sans habitude pour les noter ;
 * - `repos` : « c'était repos », « journée off », « je me suis reposée » ; `echauffement` : « 10 minutes d'échauffement », sans dire sur quoi ;
 * - ce qu'on dit sans le mot qu'il faut (`talkOf`) : `seance_oui` : « j'ai fini », « je suis allée à la salle », est-ce la séance du
 *   jour ? (`due` : il y en a une à faire ce jour-là) ; `repas_quoi` : « j'ai mangé », sans dire quoi ; `trop_dur` : un exercice qui ne passe pas (`exercise`) ; `ressenti` : « c'était
 *   dur », sans séance ; `moral` : « j'ai pas envie », « j'étais nulle » ; `joie` : « trop contente » ; `peur` ; `question` : « c'est quoi un hip thrust ? » ;
 *   `aide` : « je sais pas quoi dire » ;
 * - `comme` : « ce midi, comme hier » : un repas déjà noté, que l'écran retrouve (`raw.meal` : celui dit juste avant ; `nth` : combien de
 *   repas avant lui ; `alone` : ces mots seuls) ;
 * - `combien` : un exercice dit sans son chiffre (« j'ai fait du vélo ») ; il vient des séries refusées (`raw`), pas d'ici.
 * @typedef {'regles'|'seance_non'|'seance_moitie'|'pas_fait'|'kilos'|'poids'|'jeun'|'coucher'|'sieste'|'mesure'|'plus_mal'|'mieux'|'objectif'|'compteur'
 *   |'repos'|'echauffement'|'seance_oui'|'repas_quoi'|'trop_dur'|'ressenti'|'moral'|'joie'|'peur'|'question'|'aide'|'combien'|'comme'} HintKind
 */
/** @typedef {{ kind: HintKind, start: number, end: number }} Hint */
/**
 * Ce qu'il faut pour le dire à l'écran. `zone` : la zone de « plus mal », de « va mieux » ; `habit`, `n`, `goal` : l'habitude, ce qui a été dit, son but
 * (en pas ou en litres, `count`) ; `kg` : le nombre de kilos dit seul ; `when` : la séance dite est à venir (« demain » : 1 ; un jour de
 * la semaine : son numéro, 1 à 7, lundi d'abord, avec `week`) ; `rpe` : l'effort dit avec « j'ai fini » (2 à 10).
 * @typedef {{ kind: HintKind, zone?: string, count?: 'pas'|'eau', habit?: string, n?: number, goal?: number, kg?: number, when?: number, week?: true, exercise?: string, due?: true, rpe?: number, tape?: import("./tape-read.js").TapeMiss["tape"], tour?: string, raw?: any, alone?: true, nth?: number, again?: import("../engine/meals-again.js").AgainList }} HintSaid
 */
/** Ce qui attend une réponse avant d'être noté : le texte n'est pas fini tant qu'elle manque. @param {HintSaid} h */
export const asksBack = h => h.kind === "plus_mal" || h.kind === "mieux" || (h.kind === "seance_oui" && !!h.due) || (h.kind === "poids" && h.kg !== undefined);
/** Compris, mais incomplet : une réponse d'un toucher, ou un mot de plus (« j'ai mangé », quoi ?). @param {HintSaid} h */
export const wantsMore = h => asksBack(h) || h.kind === "combien" || h.kind === "comme" || h.kind === "repas_quoi" || h.kind === "coucher" || h.kind === "poids" || h.kind === "kilos" || (h.kind === "mesure" && !h.tape);
/** Raison portée par ces éléments dans `rejected` : ni compris, ni « pas compris ». */
export const HINT_WHY = "à savoir";

const MEALS = String.raw`(?:petit[ -]dej(?:euner)?|p'tit dej(?:euner)?|dej(?:euner)?|repas(?: (?:du|de) (?:midi|matin|soir))?|diner|gouter|collation)`;
const SESSION = String.raw`(?:seances?|entrainements?|training|muscu)`;
const MY = String.raw`(?:ma |la |mon |l'|mes |cette |une )`;
/** Le moment, et quelques mots de plus (« depuis hier », « ce matin ») ; jamais la phrase d'après. */
const SINCE = String.raw`(?: (?:depuis|ce|cette|aujourd'hui|hier|encore|toujours|de la|de toute la|du tout|avant)(?: (?!(?:et|mais|puis|donc|j'ai|jai|je|par|alors|sauf|a|juste)\b)[a-z0-9'-]+){0,4})?`;
const WEEKDAY = "lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche";
const DAY = String.raw`(?: (?:aujourd'hui|ce matin|ce soir|ce midi|hier|du jour|d'aujourd'hui|d'hier|de ce soir|(?:(?:a|de|pour) )?demain|a plus tard|cette semaine|(?:a |au |de |pour |du )?(?:${WEEKDAY})))*`;

const CANT = String.raw`(?:je |j'|j )?(?:ne |n'?)?(?:pourrai|pourrais|peux|vais|serai|suis|aurai) (?:pas|plus|jamais)`;
/**
 * « Je pourrai pas faire ma séance demain », « je peux pas m'entraîner jeudi », « demain je serai pas dispo » : une séance à venir (sans
 * le mot « séance », il faut que son jour soit dit).
 */
const COMING = new RegExp(String.raw`\b(?:(?:(?:demain|${WEEKDAY}) ?\|? ?)?${CANT} (?:pouvoir |dispo(?:nible)? (?:pour )?|la pour |le temps (?:de |pour |d'))?(?:(?:faire |aller |venir )?(?:a |au |pour )?(?:ma |la |mon |l'|cette |de )(?:${SESSION}|sport|salle)|m'entrainer|venir)\b${DAY}|(?:demain|${WEEKDAY}) ?\|? ?${CANT} (?:pouvoir )?(?:y aller|dispo(?:nible)?|la|libre)\b|${CANT} (?:pouvoir )?(?:y aller|dispo(?:nible)?|la|libre) (?:demain|${WEEKDAY})\b)`, "g");
/** Le mal de ventre dit avec ses règles : la même chose, privée elle aussi. */
const CRAMPS = /\b(?:(?:et|avec|donc) )?(?:j'ai |jai )?(?:(?:un peu |tres |trop |super |grave |hyper )?mal (?:au |dans le |en |au bas du )(?:bas[- ]?(?:du |de )?)?ventre|(?:des |de grosses |grosses |les )?crampes?(?: (?:au|dans le) (?:bas[- ]?)?ventre)?|(?:des |de grosses )?douleurs? (?:de regles|au ventre|menstruelles?))\b/g;
/** Ce qui va avec ses règles, dans le même texte. @param {string} s @returns {{ start: number, end: number }[]} */
export const crampsIn = s => [...s.matchAll(CRAMPS)].map(m => ({ start: m.index || 0, end: (m.index || 0) + m[0].length }));

/** Chaque motif, le plus précis d'abord. @type {[HintKind, RegExp][]} */
const HINTS = [
  // Ses règles (jamais « j'ai suivi mes règles », ni celles d'un jeu ou d'un coach).
  ["regles", new RegExp(String.raw`\b(?<!\b(?:suivi|suivre|respecte|respecter|tenu|tenir|applique|appliquer|change|changer|selon|avec|toutes|connais|comprends) )(?:j'?ai (?:encore |toujours |eu |deja )?(?:mes|les) regles|(?:a cause de|depuis|pendant|c'est|avant|apres) mes regles|(?:(?:je suis )?en )?(?:periode|jours?|debut|fin|retard) (?:de|des) (?:mes )?regles|mes regles|regles (?:douloureuses|abondantes|en retard)|(?:syndrome )?premenstruel\w*|menstruations?)\b(?! de vie\b)${SINCE}`, "g")],
  // « La moitié de ma séance », « arrêté ma séance au milieu », « pas fini ma séance ».
  ["seance_moitie", new RegExp(String.raw`\b(?:(?:j'ai |jai |je n'ai |je )?(?:fait |fini )?(?:que )?(?:la moitie|une partie|un bout|le debut) de ${MY}?${SESSION}|(?:j'ai |jai |je n'ai )?(?:du )?(?:arrete|arreter|coupe|couper|ecourte|ecourter|stoppe|stopper|abandonne|abandonner)e? ${MY}?${SESSION}(?: (?:au milieu|en cours(?: de route)?|en route|a la moitie|avant la fin|plus tot))?|(?:j'ai |jai |je n'ai )?pas (?:pu |reussi a )?(?:fini|finir|termine|terminer|complete|completer)e? ${MY}?${SESSION}|(?:(?:j'ai |jai )?fait )?${MY}?${SESSION} (?:pas (?:finie?|terminee?)|(?:faite )?a moitie|incomplete?|ecourtee?))\b${DAY}`, "g")],
  ["seance_non", COMING],
  // « J'ai pas pu faire ma séance », « raté l'entraînement », « pas de sport aujourd'hui », « séance reportée à demain ».
  ["seance_non", new RegExp(String.raw`\b(?:(?:je |j'|j )?(?:n'?)?(?:ai |y |suis |irai )?(?:pas|jamais) (?:encore |du tout )?(?:pu |eu le temps (?:de |pour |d')|eu le courage (?:de |d')|eu envie (?:de |d')|eu l'energie (?:de |pour )|reussi a )?(?:faire |fait |aller |allee? )?(?:a |au |pour )?(?:ma |la |mon |l'|cette |de |une )(?:${SESSION}|sport|salle)|(?:j'ai |jai )?(?:rate|loupe|saute|zappe|manque|annule|decale|reporte|repousse|deplace)e?s? ${MY}(?:${SESSION})|(?:(?:je |j'|j )?(?:ne |n'?)?(?:suis |ai |etais )?)pas (?:encore )?(?:pu )?(?:venir|venue?)|pas (?:de sport|d'entrainement|de seance|de muscu)|${MY}${SESSION}(?: (?:de |du |d')?(?:${WEEKDAY}|aujourd'hui|hier|jour))? ?\|? ?(?:je |j')?(?:ne |n')?l'ai (?:toujours |encore )?pas (?:encore |pu |du tout )?(?:faite?|faire)|${SESSION} (?:pas faite?|ratee?|loupee?|sautee?|zappee?|manquee?|annulee?|reportee?|repoussee?|decalee?))\b${DAY}`, "g")],
  // « J'ai pris 2 kilos » : une différence, pas une pesée (« pris 2 kilos de pâtes » n'en parle pas).
  ["kilos", new RegExp(String.raw`\b(?:j'ai |jai )?(?:pris|perdu|repris|reperdu|gagne|grossi (?:de|d')|maigri (?:de|d')) ?(?:encore |presque |bien |au moins |environ |plus de )?(?:(?:\d{1,2}(?:\.\d{1,2})?|une?|${SMALL}|des|quelques|trop de) ?${KILO}|\d{3} ?(?:g|grammes?))\b(?! (?:de|d')(?! ?(?:plus|trop|muscles?|masse|gras|graisse)))(?: (?:de (?:plus|trop|muscles?|masse|gras|graisse)))?(?: (?:en|depuis|cette|ce|sur)(?: (?!(?:et|mais|puis|j'ai|je)\b)[a-z0-9'-]+){1,4})?`, "g")],
  ["kilos", /\b(?:j'ai |jai )?(?:(?:encore |bien |un peu )?(?:pris|perdu|repris|reperdu) (?:du |un peu de |trop de )(?:poids|gras|gras du ventre)|(?:trop |bien |encore |un peu )?(?:grossi|maigri))\b(?: (?:ce mois|cette semaine|depuis [a-z0-9' -]{1,20}))?/g],
  // « Pas mangé de pain » : ce qui n'a pas été mangé ne se note pas ; le reste de la phrase, si (« ce midi pas de pain, une salade »).
  ["jeun", new RegExp(String.raw`\b(?:(?:je |j'|j )?(?:n'?)?(?:ai |avais |jai |on a )?(?:pas|jamais) (?:encore )?(?:re)?(?:mange|bu|pris|goute)e? (?:de |d'|du |des |aucune? )(?!(?:la |toute la )?(?:journee|matinee|soiree)|mieux|plus|trop|petit)[a-z'-]+(?: (?:a la |au |aux |de |en )?(?!(?:ce|cette|et|mais|juste|aujourd'hui|hier|sauf|donc|puis|j'ai|je)\b)[a-z'-]+)?)\b`, "g")],
  // « Rien mangé ce matin », « j'ai pas mangé », « sauté le petit-déjeuner », « encore à jeun » ; « rien à part une pomme » reste un repas.
  ["jeun", new RegExp(String.raw`\b(?:(?:je |j'|j )?(?:n'?)?(?:ai |avais |jai |on a )?(?:rien|pas)(?: (?:encore|du tout|vraiment|pu|eu le temps de|eu faim|voulu))? (?:mangee?|manger|avale|avaler|dejeune|dejeuner|dine|diner|petit[ -]dejeune|petit[ -]dejeuner|goute|pris de ${MEALS})(?! (?:mal|trop|beaucoup|assez|bien|gras|sucre|sale|equilibre|sain|ma|mon|mes|le|la|les|l'|comme|grand|que|qu'|autre)\b)(?![^|]*\b(?:a part|sauf|hormis|excepte|juste|seulement|que|qu'une?|mais)\b)|(?:j'ai |jai )?(?:saute|zappe|loupe|rate|oublie)e? (?:le |mon |la |ma |mes |un )?${MEALS}|(?:pas|sans) (?:de |pris de |eu de )?(?:petit[ -]dej(?:euner)?)|(?:je suis |suis )?(?:reste|restee|encore|toujours) a jeun)\b${SINCE}`, "g")],
  // Une pesée sans son chiffre.
  ["poids", /\b(?:(?:je )?me suis pesee?s?|(?:j'ai |jai )?fait ma pesee|pesee (?:faite|ok))\b(?: (?:ce matin|au reveil|a jeun|aujourd'hui))?/g],
  ["sieste", new RegExp(String.raw`\b(?:(?:j'ai |jai )?(?:fait |refait |dormi )?(?:une |la |ma )?(?:petite |grosse |longue |bonne |mini )?siestes?)\b(?: (?:(?:de |d'|pendant )?(?:\d{1,3}|une?|${SMALL}|vingt|trente|quarante|quarante-cinq) ?(?:heures?|h|minutes?|min|mn)\b(?: ?\d{2}\b)?))?${DAY}`, "g")],
  // Des centimètres sans leur tour, ou ses mensurations sans un chiffre ; un tour nommé est lu avant (tape-read.js).
  ["mesure", new RegExp(String.raw`\b(?:(?:j'ai |jai )?(?:encore |bien |deja |enfin )?(?:pris |note |fait |refait )?(?:mes |les )?mensurations?|(?:j'ai |jai )?(?:encore |bien |deja )?(?:perdu|pris|gagne|repris) (?:\d{1,2}(?:\.\d)?|une?|${SMALL}|des|quelques|plusieurs) ?(?:cm|centimetres?)(?: (?:de|d'|du|au|aux|a la|en|sur) (?:la |le |les |mon |ma |mes )?[a-z]+)?|(?:\d{1,2}(?:\.\d)?|une?|${SMALL}|quelques) ?(?:cm|centimetres?) (?:de|en) (?:moins|plus))\b`, "g")],
];

/** Pourquoi la séance n'a pas été faite : la suite de la même phrase, rien de plus à comprendre. */
const REASONS = /\b(?:(?:je )?(?:ne |n')?l'ai (?:toujours )?pas (?:encore |pu |du tout )?(?:faite?|faire)|(?:parce que |car |mais )?(?:(?:je |j'|j )?(?:n'?)?(?:ai |avais |etais |suis )?)?(?:(?:pas|plus) (?:eu |pris )?(?:le temps|le courage|envie|l'envie|la force|l'energie|la motivation|motivee?)|trop de (?:boulot|travail|taf|choses a faire)|(?:eu |grosse |trop )?la flemme|(?:trop |tres )?(?:occupee?|debordee?)|un (?:empechement|imprevu|contretemps)|rentree? (?:trop )?tard))\b/g;

/** « J'ai loupé ma séance de lundi, je l'ai faite (mardi) » : faite quand même. */
const DONE_SINCE = /\bl'ai (?:(?:finalement|enfin|quand meme|bien|du coup|ensuite|juste) )*(?:re)?(?:faite?|rattrapee?|finie?)\b/;
/**
 * Ce qui se comprend sans se noter ici, dans l'ordre du texte. @param {string} s @returns {Hint[]}
 */
export function hintsIn(s) {
  /** @type {Hint[]} */
  const out = [];
  for (const [kind, re] of HINTS) {
    // « Squat, j'ai pris 20 kilos » : la charge du jour, pas une prise de poids.
    if (kind === "kilos" && LIFT.test(s)) continue;
    for (const m of s.matchAll(re)) {
      const start = /** @type {number} */ (m.index), end = start + m[0].length;
      if (kind === "seance_non" && DONE_SINCE.test(s.slice(end))) continue;
      if (!out.some(h => start < h.end && end > h.start)) out.push({ kind, start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
/**
 * « Je pourrai pas faire ma séance demain », « … jeudi » : le jour de cette séance-là n'est pas un jour à noter (dictation-days.js).
 * @param {string} s @returns {{ start: number, end: number }[]}
 */
export const comingIn = s => [...s.matchAll(COMING)].filter(m => comingDay(m[0])).map(m => ({ start: m.index || 0, end: (m.index || 0) + m[0].length }));
/**
 * Le jour d'une séance à venir, d'après le morceau lu : dans `when` jours, ou (`week`) le prochain de ce jour de la semaine (1 : lundi).
 * null : la séance du jour dont parle le texte. @param {string} said normalisé @returns {{ when: number, week?: true }|null}
 */
export function comingDay(said) {
  if (!/\b(?:pourrai|pourrais|peux|vais|serai|suis|aurai) (?:pas|plus|jamais)\b/.test(said)) return null;
  if (/\bdemain\b/.test(said)) return { when: 1 };
  const d = WEEKDAY.split("|").findIndex(x => new RegExp(`\\b${x}\\b`).test(said));
  return d < 0 ? null : { when: d + 1, week: true };
}
/** « J'ai pas eu le temps », « la flemme » : la raison d'une séance pas faite. @param {string} s @returns {{ start: number, end: number }[]} */
export const reasonsIn = s => [...s.matchAll(REASONS)].map(m => ({ start: m.index || 0, end: (m.index || 0) + m[0].length }));

/* ═══════════════════════ Dit sans le mot qu'il faut ═══════════════════════ */

/** « Très », « franchement »… devant un ressenti ou une humeur. */
const VERY = String.raw`(?:(?:tres|trop|super|hyper|ultra|vraiment|franchement|assez|plutot|un peu|bien|si|tellement|completement|grave|plus|pas mal) )*`;
const HARD = "dure?s?|difficiles?|duraille|corsee?|intenses?|hard|costaud|violente?|horribles?|galere|chaude?|raide";
const EASY = "faciles?|tranquilles?|easy|fingers|cool|leger|legere";
/** Le ressenti d'une séance, dit juste après elle ou tout seul : « c'était trop dur », « super facile », « j'ai galéré ». */
const FELT = new RegExp(String.raw`^(?:(?:et|mais|puis|bon|mince|ouf) )*(?:(?:c'etait|c'est|ca a ete|c'etais|elle etait|j'ai trouve (?:ca|la seance)|je l'ai trouvee?) )?((?:pas )?${VERY})(${HARD}|${EASY}|correcte?|nickel|a fond|au max)$`);
const STRUGGLED = /^(?:(?:et|mais) )?(?:j'ai |jai )(?:(?:bien|trop|grave|vraiment|un peu) )?(?:galere|souffert|morfle|lutte|bave|creve|failli mourir)$/;
/** « Effort 8/10 », « difficulté : 7 sur 10 » : le même, en chiffres. */
const NOTED = /^(?:(?:et|mais|donc) )?(?:(?:mon|la|l'|une?|niveau|note|d'|de) ?)*(?:effort|difficulte|intensite|ressenti|rpe) ?(?:(?:etait|est|a|de|environ|:|c'etait|note|du) ?)*(\d{1,2}) ?(?:\/|sur| ) ?10$/;
/** « Ma séance, 8/10 » : elle, ou son effort ? À préciser. */
const GRADED = /^(?:(?:et|mais|donc) )?(?:(?:ma|la|une?|mon|l'|note|de|pour|je mets|je dirais) ?)*(?:seance|entrainement|sport) ?(?:(?:etait|est|a|de|environ|:|c'etait|c'est|note|notee|un|une|du) ?)*\d{1,2} ?(?:\/|sur| ) ?10$/;
/**
 * L'effort (2 à 10, l'échelle en mots du moteur) dit par ces mots : « dur », « super dur » 8, « trop dur » 10, « facile » 4. null : ce n'est pas un
 * ressenti. @param {string} t normalisé, un seul morceau @returns {number|null}
 */
export function feltEffort(t) {
  const w = t.trim().replace(/\s+/g, " ");
  if (STRUGGLED.test(w)) return 8;
  const n = NOTED.exec(w);
  if (n) return Number(n[1]) >= 1 && Number(n[1]) <= 10 ? Number(n[1]) : null;
  const m = FELT.exec(w);
  if (!m) return null;
  const no = /^pas /.test(m[1]);
  if (new RegExp(`^(?:${HARD})$`).test(m[2])) return no ? 6 : /\btrop\b/.test(m[1]) || /horrible|violent/.test(m[2]) ? 10 : 8;
  if (new RegExp(`^(?:${EASY})$`).test(m[2])) return no ? 8 : /\b(?:trop|super|hyper|ultra|tellement|completement|tres)\b/.test(m[1]) ? 2 : 4;
  return /fond|max/.test(m[2]) ? 10 : 6;
}

const FILL = String.raw`(?:(?:et|mais|puis|bon|voila|alors|donc|bah|ben|euh|enfin|ouf|yes|hop|la|coucou|salut|bonjour|hello) )*`;
const TODAY = String.raw`(?: (?:pour )?(?:aujourd'hui|ce matin|ce midi|ce soir|tout a l'heure|maintenant|aujourd|la|hier|comme prevu|du jour|d'aujourd'hui|avant le (?:travail|boulot)|apres le (?:travail|boulot)))*`;
/** Tout le morceau, rien d'autre : « j'ai fini mon assiette » n'est pas une séance. @type {[HintKind, RegExp][]} */
const TALK = [
  ["seance_oui", new RegExp(String.raw`^${FILL}(?:(?:j'ai |jai |on a )?(?:(?:bien|tout|enfin|deja) )*(?:fini|termine|fait|valide|boucle|reussi)(?: (?:tout|tous les exercices|tous les exos|le programme|ce qui etait prevu|mon programme))?|(?:tout |c'est |ca y est ?)+(?:(?:tout|enfin|deja) )*(?:est )?(?:fait|fini|termine|boucle|bon|ok|valide)|(?:j'ai |jai )?(?:bien )?fait (?:mon |du |un peu de |le |mes |les )(?:sport|exos|exercices|muscu|musculation|renfo|renforcement|programme|mouvements|entrainement)|(?:sport|exos|exercices|muscu|programme|entrainement) (?:faits?|faites?|finis?|ok|valides?)|(?:j'ai |jai )(?:(?:bien|grave|trop) )?(?:bosse|travaille|transpire|sue|charbonne)|je me suis (?:(?:bien|enfin) )?(?:entrainee?|depensee?|bougee?|defoulee?)|(?:j'ai ete|je suis (?:allee?|partie?|passee?)|j'y suis allee?|j'etais|je reviens|je rentre|je sors|retour|de retour|allee?|passage)(?: (?:a la|de la|du|au|en) (?:salle|sport|muscu|gym|fitness|entrainement|training|seance))(?: de (?:sport|gym|muscu|fitness))?|j'y suis allee?)${TODAY}$`)],
  ["seance_non", new RegExp(String.raw`^${FILL}(?:(?:j'ai |jai |je n'ai )?(?:rien|pas) (?:fait|fichu|foutu)(?: du tout| de (?:special|particulier|la journee|ma journee))?|rien(?: du tout| de (?:special|particulier|neuf|nouveau))?)${TODAY}$`)],
  // Pas toute la séance : « j'ai fait que 2 exercices », « 3 exercices sur 5 », « j'ai pas tout fait », « je me suis arrêtée avant la fin ».
  ["seance_moitie", new RegExp(String.raw`^${FILL}(?:(?:j'ai |jai |je n'ai )?(?:fait |fini )?(?:que |juste |seulement |uniquement )?(?:\d{1,2}|une?|deux|trois|quatre|cinq) (?:exercices?|exos?)(?: (?:sur|\/|et demi)(?: \d{1,2})?)?(?: (?:seulement|c'est tout))?|(?:j'ai |jai |je n'ai )?(?:fait |fini )?(?:que )?(?:la moitie|une partie|le debut)(?: seulement)?|(?:j'ai |jai |je n'ai )?pas (?:encore )?(?:pu )?(?:tout )?(?:fait|fini|faire|finir|termine|terminer)(?: tout| jusqu'au bout)?|(?:je me suis arretee?|j'ai arrete|j'ai du (?:m'arreter|arreter))(?: (?:avant la fin|au milieu|en route|en cours(?: de route)?|a la moitie|plus tot|la))?)${TODAY}$`)],
  // « Jour de repos », « c'était repos aujourd'hui », « je me suis reposée » : rien à noter, et c'est très bien.
  ["repos", new RegExp(String.raw`^${FILL}(?:(?:aujourd'hui|hier|ce matin|ce soir|du coup|donc|c'etait|c'est|je suis|j'etais|(?:j'ai |jai |on a )(?:pris|fait|eu|decide de prendre)) (?:(?:au|en|a|de) )?)*(?:(?:mon|un|une|le|la|ma|petite?|vraie?|grosse?|encore) )*(?:(?:jours?|journees?|soiree) (?:de )?(?:repos|off|recup(?:eration)?)|repos|off)(?: (?:complete?|totale?|acti(?:f|ve)|force|forcee|oblige|obligatoire|bien meritee?|meritee?|prevue?))*${TODAY}$|^${FILL}(?:je me (?:suis |repose)(?:(?:bien|enfin|vraiment|juste) )*(?:reposee?s?)?|j'en ai profite pour me reposer|(?:je (?:devais|dois|vais|voulais|prefere)|(?:(?:le|la|mon|ma) )?[a-z-]{2,20} (?:m'a|m'ont) dit (?:de|qu'il fallait|que je devais)) (?:bien )?(?:me reposer|prendre du repos|prendre un jour de repos))${TODAY}$`)],
  // « Échauffement 10 minutes », « bien échauffée » : ça compte, sans se noter à part.
  ["echauffement", new RegExp(String.raw`^${FILL}(?:(?:j'ai |jai |on a )?(?:(?:bien|deja) )?(?:fait |commence par |debute par |commence avec )?(?:\d{1,2} ?(?:min|minutes?|mn) (?:d'|de |pour l'))?(?:(?:mon|un|une|l'|de l'|petit|bon|bel|long|vrai|rapide) ?)*echauffements?|(?:je me suis |je suis |j'etais )?(?:(?:bien|deja) )?echauffee?s?)(?: (?:fait|faits|ok|complet|rapide|tranquille))?(?: (?:de |d'|pendant )?\d{1,2} ?(?:min|minutes?|mn))?${TODAY}$`)],
  ["repas_quoi", new RegExp(String.raw`^${FILL}(?:j'ai |jai )?(?:(?:deja|encore|aussi) )*(?:mangee?|craque|grignote|dine|dejeune|petit[- ]dejeune|goute|fait un (?:ecart|craquage|cheat meal|exces)|fait des exces)(?: (?:au (?:resto|restaurant|bureau|travail|boulot)|chez [a-z' -]{2,25}|a la (?:maison|cantine)|dehors))?${TODAY}$`)],
  ["coucher", new RegExp(String.raw`^${FILL}(?:j'ai |jai )?dormi${TODAY}$`)],
  ["peur", new RegExp(String.raw`^${FILL}(?:j'ai |jai |c'est )?(?:(?:toujours|encore|un peu|juste) )*${VERY}(?:peur|la trouille|la frousse|flippee?|angoissee?|flippant|stressant|je flippe|je suis (?:angoissee?|terrorisee?|paniquee?|flippee?)|je panique|j'angoisse)(?: (?:de|d'|du|des|a l'idee|que|avant|pour) ?[a-z' -]{2,60})?$`)],
  ["moral", new RegExp(String.raw`^${FILL}(?:(?:j'ai |jai |je n'ai |j'avais )?(?:pas|plus|aucune) (?:${VERY})?(?:envie|la motivation|motivation|le moral|le courage|la force)(?: (?:de |d'|du )(?:m'entrainer|y aller|(?:re)?venir|aller (?:a |au |en )[a-z' -]{2,20}|faire (?!mal\b)[a-z' -]{2,30}|bouger|continuer|sport|me (?:lever|bouger|motiver)|rien(?: faire)?|sortir|courir)(?: (?:a la salle|au sport))?)?|(?:j'ai |jai )?(?:une |grosse |trop )*(?:la )?flemme|(?:je suis |j'etais |je me sens |je me sentais |chuis |j'ai ete )?(?:pas )?${VERY}(?:demotivee?|stressee?|nulle?|mauvaise?|ridicule|decouragee?|decue?|enervee?|perdue?|triste|grosse|moche|a la ramasse|naze|pas (?:motivee?|fiere?|bien|au top|dedans))|(?:j'y |je n'y |je )(?:arrive|arriverai|arrivais) (?:pas|jamais|plus)|(?:j'ai |je )(?:tout rate|abandonne|laisse tomber|craque|lache)|je (?:veux|vais) (?:tout )?(?:arreter|abandonner|laisser tomber)|(?:c'est|c'etait) (?:trop )?(?:nul|la cata|une catastrophe|la honte|pas ca|pas fou)|(?:ca|tout ca) (?:ne |n')?sert a rien)${TODAY}$`)],
  ["joie", new RegExp(String.raw`^${FILL}(?:(?:c'etait|c'est|ca a ete|seance|une seance) )?(?:(?:trop|super|vraiment|tres|hyper) )*(?:bien|cool|genial|geniale|top|au top|parfait|parfaite|excellente?|agreable|sympa|le pied|une tuerie)$|^${FILL}(?:j'ai |je )(?:adore|kiffe|trop aime|bien aime|aime|progresse|bien progresse|reussi)$|^${FILL}(?:je suis |j'etais |je me sens )?(?:(?:trop|super|vraiment|tres|hyper|si) )*(?:fiere?|contente?|heureux|heureuse|ravie?|satisfaite?|motivee?)(?: de moi| de ma seance)?$`)],
  ["aide", new RegExp(String.raw`^${FILL}(?:je (?:ne )?(?:sais|savais) pas(?: trop| du tout)?(?: (?:quoi|comment|ou|par ou)(?: [a-z' -]{2,40})?)?|(?:je )?(?:ne )?comprends? (?:pas|rien)|(?:j'ai |jai )?rien compris|aide[- ]?moi|aide|au secours|help|test|essai|un deux(?: un deux)?|allo)$`)],
];
/** Une question : elle commence par là, ou dit qu'elle n'a pas compris. */
const ASKS = new RegExp(String.raw`^${FILL}(?:(?:dis|dites|je me demande|je voulais savoir|j'aimerais savoir|je sais pas|question) )*(?:c'est (?:quoi\b|(?:normal|grave|possible)(?:$| (?:de |d'|que |qu'|si |quand |pour ))|(?:bien|mieux|bon|mal) (?:de |d'|que |qu'|si |pour ))|(?:ca|c'est) (?:sert a quoi|veut dire quoi)\b|(?:est[- ]ce|qu'est[- ]ce)\b|comment\b|pourquoi\b|combien\b|quand (?:est|dois|faut|je dois)|quel(?:le)?s?\b|qui\b|(?:dois|puis|peux|doit|faut)[- ](?:je|on|il)\b|je (?:peux|dois|devrais) (?:faire quoi|manger quoi|prendre quoi)|il faut (?:que|faire|manger|prendre)\b|(?:tu|vous) (?:peux|pouvez|pourrais|pourriez) (?:me |m')(?:expliquer|dire|aider|montrer|conseiller|redire|rappeler comment)|(?:j'ai |jai |je n'ai )?pas (?:bien |trop |tout )?compris\b|(?:je )?(?:ne )?comprends pas (?:le|la|les|l'|comment|pourquoi|ce)|(?:je )?(?:ne )?sais pas (?:comment|faire|utiliser)\b)`);
/** Une peur qui n'est pas celle du sport (« j'ai peur d'être enceinte ») : l'assistant a une vraie réponse, « ça arrive » n'en est pas une. */
const DEEPER = /\b(?:enceinte|bebe|grossesse|fausse couche|cancer|maladie|mourir|mort|hopital|tumeur|avc|infarctus)\b/;
/**
 * Un morceau qui n'a rien donné, relu en entier : ce que ça veut dire quand même, ou null (« pas compris »).
 * @param {string} t normalisé @returns {HintKind|null}
 */
export function talkOf(t) {
  const w = t.replace(/[^a-z0-9' -]+/g, " ").trim().replace(/\s+/g, " ");
  if (!w || w.length > 220) return null;
  if (ASKS.test(w)) return "question";
  for (const [kind, re] of TALK) if (re.test(w)) return kind === "peur" && DEEPER.test(w) ? "question" : kind;
  return feltEffort(w) !== null || GRADED.test(w) ? "ressenti" : null;
}
