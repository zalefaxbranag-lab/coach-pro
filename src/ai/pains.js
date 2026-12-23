// @ts-check
/**
 * Les douleurs dites dans une dictée (VE-14) : une seule lecture, pour l'analyse locale (`localDictee`) et pour
 * « Douleur à noter ? » (`painsToRate`). Toutes les zones d'une phrase sont lues, jamais seulement la première :
 * « mal au genou et au dos 6 sur 10 » → les deux à 6 ; « genou 7/10 et à l'épaule 3/10 » → chacune la sienne ;
 * « mal au genou et au dos » → deux douleurs sans note, à noter ; « mon genou me fait mal, 8 sur 10 » ; « dos bloqué » ;
 * « je me suis tordu la cheville » ; « impossible de poser le pied ».
 * Travaille sur un texte normalisé (minuscules, sans accents) où la ponctuation est devenue « | » (`splitText`), de même
 * longueur que l'original : les positions rendues sont celles du texte de l'élève. Pur.
 */

/** Zones du corps dites à voix haute → identifiant (le plus précis d'abord). @type {[string, string][]} */
export const ZONE_WORDS = [
  ["haut_dos", String.raw`haut du dos|trapezes?|omoplates?`],
  ["bas_dos", String.raw`bas du dos|lombaires?|reins|dos`],
  ["ischios", String.raw`ischio-jambiers?|ischio jambiers?|ischios?|arriere (?:de la|des) cuisses?|derriere (?:de )?(?:la|les) cuisses?`],
  ["nuque", String.raw`nuque|cou`],
  ["epaule", String.raw`epaules?`],
  ["coude", String.raw`coudes?`],
  ["poignet", String.raw`poignets?`],
  ["abdos", String.raw`abdominaux|abdos?`],
  ["hanche", String.raw`hanches?|aine`],
  ["genou", String.raw`genoux|genou|rotules?`],
  ["mollet", String.raw`mollets?`],
  ["cheville", String.raw`chevilles?|tendon d'?achille|achille`],
  ["pied", String.raw`pieds?|talons?|orteils?|voute plantaire`],
  ["tete", String.raw`tete|crane`],
];
const ZONE = ZONE_WORDS.map(([, re]) => re).join("|");
/** @param {string} words */
export const zoneOf = words => ZONE_WORDS.find(([, re]) => new RegExp(`^(?:${re})$`).test(words))?.[0];

const NEG_BEFORE = /(?:^|[\s|])(?:pas|plus|aucune?|sans|jamais|ni)(?: (?:du tout|trop|tres|vraiment|eu|fait|de|d'|d))*\s*$/;
/** Le mot en `index` est-il nié juste avant (« pas », « plus », « aucune ») ? @param {string} s @param {number} index */
export const negated = (s, index) => NEG_BEFORE.test(s.slice(Math.max(0, index - 24), index).replace(/\|/g, " "));

/** « encore plus mal », « de plus en plus », « beaucoup plus » : davantage, jamais « plus du tout ». */
const MORE_PAIN = /\b(?:encore|beaucoup|bien|nettement|vraiment|tellement|un peu|de plus en) plus ?$/;
/** « plus mal qu'hier », « plus mal au dos que mercredi » : une comparaison. */
const THAN = /^[^|]{0,30}?\bqu(?:e\b|')/;
/** « je n'ai plus mal », « il ne me fait plus mal » : une vraie négation. */
const NOT = /(?:^|[\s|])(?:ne |n')[a-z' ]{0,16}$/;

/** Ponctuation → « | », virgule décimale gardée (« 7,5 »), même longueur. @param {string} n texte normalisé */
export const splitText = n => n.replace(/(\d),(?=\d)/g, "$1.").replace(/[\n;!?]|\.(?!\d)|,/g, "|");

/** @type {Record<string, number>} */
const TEN = { zero: 0, un: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
const SCORE = String.raw`(\d{1,2}(?:\.\d)?|zero|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix) ?(?:\/|sur) ?(?:10|dix)\b`;
/** « 6,5 » compte 7 : au-dessus, par prudence. @param {string} t */
const scoreOf = t => (/^\d/.test(t) ? Math.ceil(Number(t)) : TEN[t]);

/** « au », « à la », « du », « mon »… devant une zone. */
const PREP = String.raw`(?:(?:au niveau |niveau |cote )?(?:au|aux|a la|a l'|a l|a|du|de la|de l'|des|dans le|dans la|dans les|dans l'|sur le|sur la|derriere le|derriere la|le|la|les|l'|mon|ma|mes)\s?)`;
/** Devant une zone ajoutée après une simple virgule, il faut « au », « à la », « aux » : sinon c'est autre chose. */
const PREP_AT = String.raw`(?:(?:au|aux|a la|a l'|a l|dans le|dans la|dans les)\s?)`;
/** « deux genoux », « 2 genoux ». */
const BOTH = String.raw`(?:(?:deux|2) )?`;
/** Côté, dit après la zone (« genou droit », « à droite », « des deux côtés »). */
export const SIDE = String.raw`(?: (?:(?:du |de )?cote |a )?(?:droite?s?|gauches?)\b| des deux cotes\b)?`;

/** Un endroit sans zone à lui (« mal au bras et au coude ») : il ne cache pas la zone dite juste après. */
const OTHER = String.raw`(?:${PREP}?(?:avant-bras|bras|jambes?|cuisses?|fesses?|ventre|cotes?|mains?|doigts?|orteils?|muscles?|pecs|pectoraux|biceps|triceps|quadriceps)(?: droite?| gauche)?(?: et|\|| puis) )?`;

/** Un mot de douleur, puis la zone : « mal au genou », « douleur 6/10 à l'épaule », « entorse de la cheville », « je souffre du dos », « une pointe au genou ». */
const PAIN_THEN_ZONE = String.raw`(?:(?:(?:ca )?(?:commence|recommence|continue) (?:a|de) (?:me )?(?:re)?faire )?(?:un peu |tres |trop |grave |super |vraiment )?mal|douleurs?|genes?|douloureux|douloureuses?|entorse|foulure|tendinite|claquage|elongation|contracture|crampes?|(?:je )?souffr(?:e|ais|ait)|pointes?(?: de douleur)?(?= (?:au|aux|a la|a l'|dans)\b))(?: ?:)?(?: ${SCORE})? ${OTHER}${PREP}?${BOTH}(${ZONE})\b`;
/** Une migraine, avec ou sans son « grosse ». Ni « migraineuse », ni « ça me donne la migraine », ni « un cachet contre la migraine ». */
const MIGRAINE = /(?<!\b(?:donn\w*|refil\w*|pour|contre) (?:(?:la|une|les|mes|ma|des) )?)(?:(\b(?:pas|plus|jamais|aucune?|sans|zero)(?: eu)?) (?:de |d')?)?(?:\b(?:la|une?|ma|mes|des|les|de|debuts? de|crises? de|grosses?|petites?|fortes?|horribles?|violentes?|sales?|enormes?|vilaines?|legeres?|bonnes?|vraies?|super|sacrees?) )*\bmigraines?\b/g;
/** Où une migraine est dite, et ce que ça veut dire : « j'ai la migraine » se lit « j'ai mal à la tête », « pas de migraine », « pas de douleur à la tête ».
 * @param {string} n texte normalisé @returns {{ start: number, end: number, by: string }[]} */
export const headaches = n => (n.includes("migraine") ? [...n.matchAll(MIGRAINE)].map(m => ({ start: m.index, end: m.index + m[0].length, by: !m[1] ? "mal a la tete" : / eu$/.test(m[1]) ? "pas eu de douleur a la tete" : "pas de douleur a la tete" })) : []);
/** Le même texte, la migraine dite comme un mal de tête. @param {string} n texte normalisé */
export const asHeadache = n => headaches(n).reverse().reduce((t, c) => t.slice(0, c.start) + c.by + t.slice(c.end), n);

/** Un geste qui blesse, puis la zone : « je me suis tordu la cheville », « bloqué le dos ». */
const HURT_ZONE = String.raw`(?:(?:je )?me suis (?:encore |bien |un peu |legerement )?)?(?:tordu|cogne|coince|bloque|foule|claque|dechire|blesse|froisse|luxe|deboite|pete)(?:e|es|s)? ${PREP}?${BOTH}(${ZONE})\b`;
/** La zone d'abord : « mon genou me fait mal », « le dos bloqué », « genou qui craque », « mon dos ne va pas mieux », « le genou, ça va pas ». */
const ZONE_HURTS = String.raw`(?:(?:mon|ma|mes|le|la|les|l')\s?)?${BOTH}(${ZONE})\b${SIDE}(?: qui)?(?: (?:me |m')?(?:fait|fais|font|faisait|faisaient|fesait)((?: [a-z]+){0,4}) (?:mal|souffrir)\b| (?:est |sont |etait |etaient )?((?:tres |un peu |trop |tout |toute |encore |toujours |assez |vraiment |pas |(?:encore |beaucoup |bien |de plus en )?plus )?)(?:douloureux|douloureuses?|bloquee?s?|coincee?s?|gonflee?s?|enflee?s?|sensibles?|raides?)\b| (?:me |m')(?:lance|lancent|tire|tirent|tiraille|tiraillent|brule|brulent|gene|genent)\b| (?:qui )?(?:craque|craquent|coince|coincent|lance|tiraille|gonfle|enfle)\b| (?:ne |n')?(?:va|vont) (?:toujours |vraiment |encore )?pas (?:tres |trop |vraiment |du tout )?(?:bien|mieux|fort|top)\b| ?\|? ?ca va (?:toujours |vraiment )?pas(?: (?:tres |trop |vraiment |du tout )?(?:bien|mieux|fort|top))?\b)`;
/** La zone et sa note, en début de phrase : « genou 9 sur 10 ». Pas « mollets 3/10 » (trois séries de 10 ?). */
const ZONE_SCORE = String.raw`(?:(?:mon|ma|le|la|l'|au|a la|a l')\s?)?(genou|rotule|bas du dos|haut du dos|lombaires|dos|epaule|coude|poignet|hanche|cheville|talon|pied|nuque|cou|tete)\b${SIDE}(?: ?:)?(?: a)? (?=${SCORE})`;
/** La note d'abord : « 4/10 au genou », « 6 sur 10 à l'épaule droite » (jamais « 3 x 8/10 aux mollets »). */
const SCORE_ZONE = String.raw`${SCORE} (?:de (?:douleur|gene|mal) )?(?:au|a la|a l'|aux|dans le|dans la)\s?${BOTH}(genoux?|rotule|bas du dos|haut du dos|lombaires|dos|epaules?|coudes?|poignets?|hanches?|chevilles?|talons?|pieds?|nuque|cou|tete)\b`;
/** Le pied qui ne se pose plus, la jambe qui ne porte plus : « impossible de poser le pied par terre », « je peux plus m'appuyer sur ma cheville ». */
const STEP_ZONE = String.raw`(?:(?:impossible|incapable)(?: de)?|(?:j'|je )?(?:n'|ne )?(?:arrive|peux|pouvais|arrivais) (?:(?:presque|meme|carrement|vraiment|toujours) )*(?:plus|pas)(?: du tout)?(?: a)?|(?:j'ai )?(?:beaucoup |trop )?du mal a) (?:poser (?:le|mon) |(?:m'|s')?appuyer sur (?:le |la |mon |ma ))(${ZONE})\b(?! (?:sur|dans|derriere|devant|a plat|comme|bien)\b)(?: par terre| au sol| a terre)?`;
/** Début de phrase : rien que des petits mots avant la zone. */
const LEAD = /^[\s'-]*(?:(?:et|puis|aussi|j'ai|jai|encore|toujours|un peu|alors|mais|sinon|donc|apres)\s+)*$/;

const HEADS = new RegExp(String.raw`\b(?:${PAIN_THEN_ZONE}|${HURT_ZONE}|${ZONE_HURTS}|${ZONE_SCORE}|${SCORE_ZONE}|${STEP_ZONE})`, "g");
/** La note juste après la zone : « 7/10 », « (7/10) », « : 7 sur 10 », « à 7/10 ». */
const OWN = new RegExp(String.raw`^(?: ?[(:]| a| environ)? ?${SCORE}\)?`);
/** La note un peu plus loin (« en descendant les escaliers 6/10 »), ou juste après une virgule. */
export const LATER = new RegExp(String.raw`^[^|\d]{0,60}?(?: ?\| ?)?\b${SCORE}`);
/** Une zone de plus : « et au dos », « , à l'épaule », « et puis un peu les hanches ». */
const MORE = new RegExp(String.raw`^ ?(?:\|? ?(?:et|puis|aussi|ainsi que|mais aussi)(?: aussi| puis| surtout)? (?:un peu |mal |un peu mal )?${PREP}?|\| ?(?:un peu )?${PREP_AT})${BOTH}(${ZONE})\b(${SIDE})`);
/**
 * Circonstances, jusqu'à la fin du morceau (« en descendant les escaliers », « quand je cours », « depuis lundi »), au plus
 * une virgule avant : elles restent dans les mots de la douleur.
 */
export const CIRC = /^(?: ?\|)? ?(?:(?:surtout|seulement|uniquement|toujours|encore|un peu) )?(?:en|quand|lorsque|lorsqu'|pendant|depuis|apres|avant|au|aux|a la|a l'|dans|sur|des que|que|qu'|a chaque|chaque fois|le matin|le soir|la nuit|ce matin|ce soir|cette nuit|hier|si)\b[^|\d]{0,80}(?=\||$)/;
/** Ce qui s'est passé (« ça a craqué », « ça gonfle ») : gardé avec la douleur, un signe de blessure change tout. */
const SIGN = /^(?: ?\|)? ?(?:(?:et|mais) )?(?:ca|c'est|j'ai entendu|j'ai senti|il|elle)(?: [a-z']+){0,3} (?:craqu\w*|crac|gonfl\w*|bloqu\w*|coinc\w*|claqu\w*|lach\w*|enfl\w*|dechir\w*)\b[^|\d]{0,40}(?=\||$)/;
/** « … tous les deux », « … partout » : fin de phrase sans information. */
const ALL = /^ (?:tous|toutes) les deux\b| chacune?\b/;
/** La douleur dite est déjà partie. */
const GONE = /\b(?:plus maintenant|(?:c'est|elle est|il est) (?:passee?|partie?)|plus (?:rien|du tout)|ca va mieux)\b/;

/**
 * Une zone d'une douleur dite. `start`, `end` : ses mots ; `gone` : dite passée (« mais plus maintenant »).
 * @typedef {{ zone:string, score?:number, start:number, end:number, gone?:boolean }} PainItem
 */
/** Une phrase de douleur : ses zones, dans l'ordre, et ses bornes (circonstances comprises). @typedef {{ start:number, end:number, items:PainItem[] }} PainGroup */

/**
 * Les phrases de douleur du texte. `s` : `splitText(normalisé)`. Une note dite à la fin vaut pour toutes les zones d'avant
 * qui n'en ont pas. @param {string} s @returns {PainGroup[]}
 */
export function readPains(s) {
  /** @type {PainGroup[]} */
  const out = [];
  HEADS.lastIndex = 0;
  /** @type {RegExpExecArray|null} */
  let m;
  while ((m = HEADS.exec(s)) !== null) {
    const [, first, z1, z2, z3, between, how, z4, , lone, z5, z6] = m, early = first ?? lone;
    const direct = !!z4, lead = s.slice(Math.max(0, m.index - 24), m.index);
    // « Plus mal » se lit dans les deux sens : davantage (« encore plus mal », « plus mal qu'hier », « plus mal au genou 7/10 »)
    // ou plus du tout (« je n'ai plus mal »). Sans rien pour trancher, la douleur n'est pas notée, et l'aperçu dit « pas compris ».
    const before = z3 ? `${between || ""}${how || ""}` : lead;
    const told = z3 ? /\b(?:pas|plus|jamais|aucune?)\b/.test(before) : negated(s, m.index);
    if (z3 ? negated(s, m.index) : told && NOT.test(lead.replace(/(?:pas|plus|jamais) ?$/, ""))) continue;
    const worse = told && (MORE_PAIN.exec(before) || (THAN.test(s.slice(m.index + m[0].length)) && /\bplus ?$/.exec(before)));
    // Ses mots partent avec la douleur : « de plus en plus mal au dos ».
    const start = worse && !z3 ? m.index - (before.length - worse.index) : m.index;
    if (direct && !LEAD.test(s.slice(s.lastIndexOf("|", start) + 1, start))) continue;
    const zone = zoneOf(z1 || z2 || z3 || z4 || z5 || z6);
    if (!zone) continue;
    let pos = m.index + m[0].length;
    const side = new RegExp(`^${SIDE}`).exec(s.slice(pos));
    if (side && !z3 && !direct) pos += side[0].length;
    /** @type {PainItem[]} */
    const items = [{ zone, start, end: pos, ...(early !== undefined ? { score: scoreOf(early) } : {}) }];
    for (;;) {
      const cur = items[items.length - 1];
      const own = cur.score === undefined ? OWN.exec(s.slice(pos)) : null;
      if (own) { cur.score = scoreOf(own[1]); pos += own[0].length; cur.end = pos; }
      const more = MORE.exec(s.slice(pos));
      const next = more && zoneOf(more[1]);
      if (!more || !next || items.some(x => x.zone === next)) break;
      const lead = /^[ |]*(?:(?:et|puis|aussi|ainsi que|mais aussi)(?: aussi| puis| surtout)? )?/.exec(more[0]);
      items.push({ zone: next, start: pos + (lead ? lead[0].length : 0), end: pos + more[0].length });
      pos += more[0].length;
    }
    const last = items[items.length - 1];
    if (last.score === undefined) {
      const later = LATER.exec(s.slice(pos));
      // Jamais la note d'une autre douleur, plus loin dans la phrase.
      if (later && !new RegExp(`\\b(?:${ZONE})\\b`).test(later[0])) { last.score = scoreOf(later[1]); pos += later[0].length; last.end = pos; }
    }
    if (told && !worse && !items.some(x => x.score)) { HEADS.lastIndex = m.index + m[0].length; continue; }
    for (let i = items.length - 2; i >= 0; i--) if (items[i].score === undefined) { if (items[i + 1].score === undefined) break; items[i].score = items[i + 1].score; }
    for (const re of [ALL, CIRC, SIGN]) { const x = re.exec(s.slice(pos)); if (x) pos += x[0].length; }
    if (last.score === undefined && GONE.test(s.slice(start, Math.max(pos, s.indexOf("|", pos) < 0 ? s.length : s.indexOf("|", pos))))) for (const x of items) x.gone = true;
    if (items.length === 1) last.end = pos;
    out.push({ start, end: pos, items });
    HEADS.lastIndex = Math.max(pos, start + 1);
  }
  return out;
}

/* ─────────────── Ce qui ne fait plus mal ─────────────── */

/** Une zone, avec son article et son côté : « au genou droit », « à la hanche ». */
const AT = String.raw`${PREP}?${BOTH}(?:${ZONE})\b${SIDE}`;
const AND_AT = String.raw`(?:(?: ?\| ?| )(?:ni|et|ou)(?: mal)? ${AT})*`;
/** « Mal dormi », « mal compté », « mal placé mes pieds » : mal fait, pas mal quelque part. Ce qui suit « mal », sans accents. */
export const ILL_DONE = String.raw`(?:dormi|mang|compris|lu|vu(?! que\b)|entendu|choisi|dit|ecrit|vecu|pris|saisi|gere|fini|rempli|suivi|appris|garde|mis|tenu|fait|joue|(?:calcul|compt|not|regl|plac|positionn|tap|rentr|execut|commenc|coch|estim|evalu|interpret|expliqu|formul|rang|mesur|pes|prepar|organis|programm|planifi|utilis|ajust|enregistr|valid|cliqu|appuy|dos|charg))e?e?s?\b`;
/** Pas une douleur non plus : « mal respiré », « du mal d'… ». */
const NOT_HURT = String.raw`(?! (?:${ILL_DONE}|respire|de (?!${ZONE})|d'))`;
/** Une phrase qui s'arrête là, ou un moment : « j'ai pas mal », « pas mal pendant la séance » (jamais « j'ai pas mal de courbatures »). */
const STOPS = String.raw`(?= ?(?:$|\|)| (?:nulle part|du tout|aujourd'hui|ce (?:matin|soir|midi)|cette (?:fois|nuit)|pendant|apres|quand|en|a part|sauf|hormis)\b)`;
/** Pas « … au ventre », un endroit sans zone à lui : ce n'est pas « nulle part ». */
const ANYWHERE = String.raw`(?! ?(?:au|aux|a la|a l'|dans (?:le|la|les))\b(?! ?(?:reveil|lever|coucher|repos|travail|boulot|sport|salle|debut|final|total|moins)\b))`;
const NONE_RE = new RegExp([
  // « Je n'ai plus mal (au genou, ni au dos) » : le « ne » tranche.
  String.raw`\b(?:je )?n'(?:ai|avais) (?:(?:absolument|meme|toujours|vraiment) )?(?:plus|pas|jamais)(?: (?:eu|du tout))* mal\b${NOT_HURT}(?: ${AT}${AND_AT}|${ANYWHERE})`,
  // « J'ai pas mal au genou », « j'ai pas eu mal » ; « j'ai plus mal » se lit dans les deux sens : il reste une gêne.
  String.raw`\bj'?ai (?:(?:meme|vraiment|toujours) )?(?:pas|jamais)(?: (?:eu|du tout))* mal\b(?: ${AT}${AND_AT}|${STOPS})`,
  // « Aucune douleur », « plus de douleur au dos » ; jamais « plus de douleurs qu'hier ».
  String.raw`\b(?:aucune?|zero|sans|(?:pas|plus|jamais)(?: eu| senti| ressenti)? (?:de |d'|aucune ))(?: ?(?:la moindre|grosse|petite|vraie))? ?(?:douleurs?|genes?|bobos?)\b(?! (?:que?\b|qu'))(?: ${AT}${AND_AT}|${ANYWHERE})`,
  // « Mon genou ne me fait plus mal », « le genou m'a pas fait mal ».
  String.raw`(?:\b(?:mon|ma|mes|le|la|les|l')\s?)?${BOTH}\b(?:${ZONE})\b${SIDE}(?: (?:il|elle|ils|elles))?(?: ne| n')? ?(?:me |m')(?:fait|fais|font|faisait|faisaient|a|ont) (?:pas|jamais)(?: (?:du tout|fait))* mal\b`,
  String.raw`(?:\b(?:mon|ma|mes|le|la|les|l')\s?)?${BOTH}\b(?:${ZONE})\b${SIDE}(?: (?:il|elle|ils|elles))? (?:ne |n')(?:me |m')(?:fait|fais|font|faisait|faisaient|a|ont) plus(?: (?:du tout|fait))* mal\b`,
  String.raw`\bmal nulle part\b|\b(?:plus )?rien (?:ne )?(?:me |m')(?:fait|faisait|a) (?:plus |pas )?(?:fait )?mal\b`,
  // « La douleur au genou a disparu » ; pas « presque disparu », ni « s'est calmée ».
  String.raw`\b(?:(?:la|ma|mes|les) )?(?:douleurs?|genes?)(?: ${AT})? (?:a|ont|est|sont|s'est|se sont) (?:(?:enfin|completement|totalement|bien) )*(?:disparu\w*|partie?s?|passee?s?|envolee?s?|finie?s?|terminee?s?)\b`,
].join("|"), "g");
/** « … nulle part », « … à signaler » : la fin de la phrase, qui ne dit rien de plus. */
const NONE_TAIL = /^(?: (?:nulle part|du tout|a (?:signaler|noter|declarer)|particuliere|notable|pour l'instant|pour le moment))+(?![a-z])/;
/** « … à part au genou », « … sauf un peu le dos » : ce qui fait encore mal (les mots d'avant, puis la zone). */
const EXCEPT = new RegExp(String.raw`^((?: (?:nulle part|du tout|aujourd'hui|ce (?:matin|soir)))? ?\|? ?(?:a part|sauf|hormis|excepte|mis a part|en dehors)\b(?: (?!mal\b)[a-z']+){0,3}?) ${PREP}?${BOTH}(${ZONE})\b`);
const EACH_ZONE = new RegExp(String.raw`\b(${ZONE})\b`, "g");
/** Une phrase de plus commence dans ces mots : ils ne finissent pas celle d'avant. */
const NEXT = /\b(?:et|mais|puis|j'ai|jai|je)\b/;

/** Les zones nommées dans ces mots. @param {string} t @returns {string[]} */
const zonesIn = t => /** @type {string[]} */ ([...new Set([...t.matchAll(EACH_ZONE)].map(z => zoneOf(z[1])))].filter(z => !!z));
/** Une phrase qui dit que ça ne fait pas mal, et son « sauf au dos ». @param {string} s @param {RegExpMatchArray} m */
const exceptIn = (s, m) => { const end = (m.index || 0) + m[0].length; return EXCEPT.exec(s.slice(end, end + 80)); };

/**
 * Ce qui ne fait pas ou plus mal : « je n'ai plus mal au genou », « aucune douleur », « mal nulle part ». `zones` : celles qui sont
 * nommées (vide : nulle part) ; `but` : « aucune douleur, sauf au dos ». « J'ai plus mal », sans « ne », se lit dans les deux sens :
 * jamais ici (`unsurePains`). @param {string} s `splitText(normalisé)` @returns {{ start:number, end:number, zones:string[], but?:string }[]}
 */
export const painsGone = s => [...s.matchAll(NONE_RE)].map(m => {
  const start = m.index || 0, end = start + m[0].length, but = exceptIn(s, m), zone = but && zoneOf(but[2]);
  return { start, end: but ? end + but[0].length : end, zones: zonesIn(m[0]), ...(zone ? { but: zone } : {}) };
});

/**
 * La même lecture, pour noter : ces phrases sont retirées du texte à longueur égale. « Aucune douleur, sauf au dos 3 sur 10 » y laisse
 * la vraie douleur (« mal au dos 3 sur 10 »).
 * @param {string} s `splitText(normalisé)`
 * @returns {{ s: string, gone: { start: number, end: number, zones: string[] }[], buts: number[] }} `buts` : où commence, dans `s`, une
 *   douleur née d'un « sauf » (ses mots : `painWords`)
 */
export function sortPains(s) {
  /** @type {{ start: number, end: number, zones: string[] }[]} */
  const gone = [];
  /** @type {number[]} */
  const buts = [];
  let t = s;
  for (const m of s.matchAll(NONE_RE)) {
    const start = m.index || 0, but = exceptIn(s, m);
    let end = start + m[0].length;
    const tail = but ? null : NONE_TAIL.exec(s.slice(end));
    if (tail) end += tail[0].length;
    // « … en descendant les escaliers » reste avec elle ; pas la phrase d'après.
    const when = but || /^ ?\|/.test(s.slice(end)) ? null : CIRC.exec(s.slice(end));
    if (when && !NEXT.test(when[0])) end += when[0].length;
    t = t.slice(0, start) + "|".repeat(end - start) + t.slice(end);
    if (but) { t = t.slice(0, end) + "mal".padStart(but[1].length, "|") + t.slice(end + but[1].length); buts.push(end + but[1].length - 3); }
    gone.push({ start, end, zones: zonesIn(m[0]) });
  }
  return { s: t, gone, buts };
}

/**
 * Les mots d'une douleur, tels que dits ; « … sauf au dos 3 sur 10 » se relit « mal au dos 3 sur 10 ».
 * @param {PainGroup} g @param {PainItem} it @param {number[]} buts @param {(a: number, b: number) => string} orig le texte d'origine entre deux places
 */
export function painWords(g, it, buts, orig) {
  const [a, b] = wordsOf(g, it);
  if (!buts.includes(a)) return orig(a, b);
  const t = orig(a + 3, b).trim();
  return `mal${/^(?:le|la|les|mon|ma|mes)\s|^l['’]/i.test(t) ? "\u00a0:" : ""} ${t}`;
}

const UNSURE = new RegExp(String.raw`\b(?:j'?ai |jai )?plus (?:trop |tellement )?mal ${PREP}?${BOTH}(${ZONE})\b${SIDE}`, "g");
/**
 * « J'ai plus mal au genou », sans « ne » : partie, ou pire ? À demander, jamais à deviner. Se lit une fois les douleurs sûres retirées.
 * @param {string} s @returns {{ start: number, end: number, zone: string }[]}
 */
export const unsurePains = s => [...s.matchAll(UNSURE)].map(m => ({ start: m.index || 0, end: (m.index || 0) + m[0].length, zone: zoneOf(m[1]) || "" })).filter(x => x.zone);

const HOW = String.raw`(?:(?:beaucoup|bien|nettement|un peu|deja|vraiment|enfin|super|tres|presque) )*`;
const BETTER = new RegExp(String.raw`\b(?:mon|ma|mes|le|la|les|l') ?${BOTH}(${ZONE})\b${SIDE}(?: (?:il|elle|ils|elles))? (?:va|vont) ${HOW}(?:mieux|bien)\b|\bca va ${HOW}mieux ${PREP}${BOTH}(${ZONE})\b${SIDE}|\b(?:mon|ma|mes|le|la|les|l') ?${BOTH}(${ZONE})\b${SIDE} ?\|? ?ca va(?: ${HOW}(?:mieux|bien))?\b(?! (?:pas|aller|etre|toujours pas))`, "g");
/** « … et mon dos aussi », juste après. */
const TOO = new RegExp(String.raw`^ ?\|? ?(?:et )?(?:mon|ma|mes|le|la|les|l') ?${BOTH}(${ZONE})\b${SIDE} aussi\b`);
/** « Mon genou va mieux » : encore un peu mal, ou plus du tout ? À demander aussi. @param {string} s @returns {{ start: number, end: number, zone: string }[]} */
export const betterPains = s => [...s.matchAll(BETTER)].flatMap(m => {
  const start = m.index || 0, end = start + m[0].length, too = s.slice(end).match(TOO);
  return [{ start, end, zone: zoneOf(m[1] || m[2] || m[3]) || "" }, ...(too ? [{ start: end, end: end + too[0].length, zone: zoneOf(too[1]) || "" }] : [])];
}).filter(x => x.zone);

/**
 * Les mots d'une zone dans sa phrase : la phrase entière si la zone est seule ou si la note est commune, sinon son morceau.
 * @param {PainGroup} g @param {PainItem} it @returns {[number, number]}
 */
export function wordsOf(g, it) {
  const i = g.items.indexOf(it), next = g.items[i + 1];
  const shared = g.items.length === 1 || (next ? next.score === it.score : i > 0 && g.items[i - 1].score === it.score);
  return shared ? [g.start, g.end] : [it.start, next ? it.end : g.end];
}
