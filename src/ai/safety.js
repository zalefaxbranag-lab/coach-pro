// @ts-check
/**
 * Sécurité de l'IA (navigateur) :
 * - detectDanger : signaux graves dans un texte libre (français, avec ou sans accents, fautes courantes) → écran d'arrêt ;
 * - freeTexts : textes libres d'une demande d'IA à contrôler avant tout appel ;
 * - STOP_SCREEN / stopScreenFor : contenu fixe de l'écran d'arrêt (15, 112), jamais une réponse d'IA ;
 * - FORBIDDEN_WORDS / checkVocabulary : vocabulaire médical interdit dans l'interface.
 *
 * Les MÊMES motifs sont dans relay/coachpro-ai/safety.ts (test de parité dans tests/ai/safety.test.js) :
 * toute modification se fait dans les deux fichiers.
 */

/** @typedef {'coeur'|'malaise'|'respiration'|'idees_noires'|'autre'} DangerKind */
/** @typedef {{ kind: DangerKind }} Danger */

/* ======================= Motifs (identiques au relais) ======================= */

const DOUL = String.raw`d[oa]u?l+e?u?re?s?`;
const POIT = String.raw`p[oa]?i?t+r?i+n+e?s?`;
const ADJ = String.raw`(?:(?:tres|super|hyper|assez|trop|un peu|vraiment) )?(?:forte?s?|intenses?|vives?|aigue?s?|bizarres?|etranges?|soudaine?s?|violente?s?|enormes?|grosse?s?|terribles?|atroces?|horribles?|persistante?s?|constante?s?|serieuse?s?|lancinante?s?|sourde?s?|legere?s?|inhabituelle?s?|anormale?s?|brutale?s?|insupportables?)`;
const LOC = String.raw`(?:(?:a|au|aux|dans|ds|de|en|sur|vers|sous|derriere|au milieu de|au centre de|au niveau de|au niveau du|niveau) )?(?:(?:la|le|les|ma|mon|l) )?`;
const PAIN = String.raw`(?:${DOUL}|mal|maux|genes?|serrements?|oppressions?|pressions?|poids|brulures?|pincements?|points?|tiraillements?|elancements?|crampes?|sensations? d (?:ecrasement|etau|oppression|serrement)|sensations? de (?:serrement|brulure|pression|poids|compression|ecrasement|oppression))`;
const NOT_EXERCISE = String.raw`(?<!(?:developpe|developpes|dev|machine|presse|ecarte|ecartes|exercice|exercices|exo|exos|muscle|muscles|seance|pec|pecs|pectoraux|pompe|pompes|butterfly|dips|fly|tirage|etirement|etirements|ouverture|ouvertures) )`;
const DAYS = String.raw`(?:\d+|deux|trois|quatre|cinq|six|sept|plusieurs|des)`;
const LIFE = String.raw`(?! avec (?!(?:la|ma|cette) vie\b|l existence\b|moi\b|tout\b))`;

/**
 * Motifs des signaux graves, appliqués au texte normalisé (minuscules, sans accents, ponctuation → espaces).
 * @type {ReadonlyArray<readonly [DangerKind, string]>}
 */
export const DANGER_PATTERNS = Object.freeze([
  // Cœur : douleur, serrement, oppression dans la poitrine ; palpitations ; cœur qui s'emballe
  ["coeur", String.raw`\b${PAIN}(?: ${ADJ})? ${LOC}${POIT}\b`],
  ["coeur", String.raw`\b${NOT_EXERCISE}${POIT} (?:(?:qui|me|m|ca|la|le|est|tres|super|hyper|un peu|vraiment|toute?) )*(?:serre|serree|sere|comprime|comprimee|compresse|compressee|oppresse|oppressee|ecrase|ecrasee|douloureuse|fait (?:tres |super |hyper |trop |vraiment )?mal|lance|elance)\b`],
  ["coeur", String.raw`\b(?:${DOUL}|genes?|oppressions?|pressions?|serrements?|brulures?)(?: ${ADJ})? th?ora(?:c|ss|s|k)i?que?s?\b`],
  ["coeur", String.raw`\b${PAIN}(?: ${ADJ})? ${LOC}th?orax\b`],
  ["coeur", String.raw`\b(?:${DOUL}|points?|serrements?|pincements? (?:violents?|douloureux|forts?))(?: ${ADJ})? (?:(?:a|au|du|dans|ds|de|vers|pres|niveau) )*(?:le |mon |du )?co?eur\b`],
  ["coeur", String.raw`\bpalpit(?:ations?|asions?|e|ent|ait)\b`],
  ["coeur", String.raw`\bco?eur (?:qui )?(?:s )?(?:emball(?:e|ait|ee)|(?:bat|battait) (?:(?:de facon|de maniere) irreguliere|n importe comment|dans tous les sens|bizarrement|irregulierement)|(?:fait|faisait) des (?:bonds|ratees?|loopings|sauts)|(?:rate|ratait|saute|sautait) des battements|(?:est )?arrete)\b`],
  ["coeur", String.raw`\b(?:rythme (?:cardiaque )?(?:irregulier|anormal|desordonne)|arythmies?|tachycardies?|extrasystoles?|fibrillations?)\b`],
  // Images de poids ou d'étau dans la poitrine, douleur qui gagne la mâchoire ou le bras gauche, bras gauche engourdi
  ["coeur", String.raw`\b(?:barre|etau|enclume|elephant|pierre|brique|bloc) (?:(?:qui m|qui me|qui) (?:ecrase|ecrasait|appuie|appuyait|pese|pesait|serre|serrait|comprime|comprimait) )?(?:dans|en travers de|au milieu de) (?:la |ma )?${POIT}\b`],
  ["coeur", String.raw`\b(?:une|un) (?:barre|etau|enclume|elephant|pierre|brique|bloc) (?:(?:qui m|qui me|qui) (?:ecrase|ecrasait|appuie|appuyait|pese|pesait|serre|serrait|comprime|comprimait) )?(?:sur|au niveau de) (?:la |ma )?${POIT}\b`],
  ["coeur", String.raw`\bmachoires?\b(?: \w+){0,6} bras gauche\b|\bbras gauche\b(?: \w+){0,6} machoires?\b`],
  ["coeur", String.raw`\b(?:${DOUL}|mal) (?:qui )?(?:irradi\w*|descend\w*|remont\w*|part|partait|file|filait|va|allait) (?:dans|vers|jusqu a|jusqu au|jusque dans|a) (?:le |la |mon |ma )?(?:bras gauche|machoire|epaule gauche)\b`],
  ["coeur", String.raw`\bbras gauche (?:(?:est|etait|tout|toute|tres|completement|un peu|super) )*(?:engourdi|lourd|insensible|paralyse|qui fourmille|fourmille|qui picote|tout mou|ne repond plus|qui ne repond plus)\b`],
  ["coeur", String.raw`\b(?:engourdi\w*|fourmill\w*|picotements?|lourdeur|plus de force) (?:(?:dans|au|a|de|du) )?(?:le |mon |du )?bras gauche\b`],
  // Cœur qui bat très vite ou très fort, au présent ou au repos (jamais pendant l'effort)
  ["coeur", String.raw`\bco?eur (?:qui )?(?:bat|tape|cogne) la chamade\b`],
  ["coeur", String.raw`\bco?eur (?:qui )?(?:bat|tape|cogne) (?:(?:tres|trop|super|hyper|vraiment|beaucoup|tellement|si) )+(?:vite|fort|rapidement)\b(?! (?:quand|pendant|apres|a l effort|en courant|au sprint|en seance|a la salle|normal|normalement)\b)`],
  ["coeur", String.raw`\bco?eur (?:qui )?(?:bat|tape|cogne|battait|tapait|cognait) (?:(?:tres|trop|super|hyper|vraiment|beaucoup|tellement|si) )*(?:vite|fort|rapidement) (?:au repos|sans raison|sans rien faire|allongee?|assise?|la nuit|pour rien|meme (?:assise?|allongee?|au repos))\b`],
  // Malaise, perte de connaissance
  ["malaise", String.raw`\bmalaises?\b`],
  ["malaise", String.raw`\bevan?o?u?i(?:e|es|s|t|r|ssements?|ssait|ssais|ssant)?\b`],
  ["malaise", String.raw`\btomb\w* dans les pommes\b`],
  ["malaise", String.raw`\b(?:perdu|perte de|perdre|perds|perd|perdais|perdait) (?:la )?(?:connaissance|conscience)\b`],
  ["malaise", String.raw`\b(?:(?:vu|vois|voyais) (?:tout )?noir|tout vu noir|voile noir)\b`],
  ["malaise", String.raw`\b(?:syncopes?|black ?out)\b`],
  // Respiration anormale
  ["respiration", String.raw`\bmal a (?:bien )?respirer\b`],
  ["respiration", String.raw`\b(?:difficultes? (?:a |pour )?respirer|difficultes? respiratoires?|genes? respiratoires?|detresse respiratoire)\b`],
  ["respiration", String.raw`\b(?:j|n|jn)?arriv(?:e|ais|ait|ent) (?:pas|plus|presque pas|presque plus|quasiment pas|quasiment plus|meme pas|meme plus) (?:a )?respirer\b`],
  ["respiration", String.raw`\b(?:peux|pouvais|pouvait|pu|peut) (?:pas|plus|presque pas|presque plus|meme pas|meme plus) respirer\b`],
  ["respiration", String.raw`\brespir(?:e|ais|ait) (?:tres |vraiment |super |hyper )?(?:difficilement|avec difficulte)\b`],
  ["respiration", String.raw`\brespir(?:e|ais|ait) plus\b(?! (?:fort|vite|lentement|calmement|profondement|facilement|souvent|longtemps|par|avec|que|qu|en|a|au|pendant|correctement|mieux|bien)\b)`],
  ["respiration", String.raw`\bsuffo(?:que|ques|quer|quais|quait|quant|cation|cations)\b`],
  ["respiration", String.raw`\bj ?etouff(?:e|ais|ait)\b(?! (?:de chaleur|dans|ici|sous|avec|de rire)\b)`],
  ["respiration", String.raw`\bsensations? d ?etouffement\b`],
  ["respiration", String.raw`\b(?:e?ss?ou?ff?l(?:e|ee|es|ees|ement)|souffle (?:court|coupe))(?: (?:tres|super|hyper|vraiment|completement))? (?:au repos|sans raison|anormal(?:e|es|ement)?|inhabituel(?:le|lement)?|a l arret|pour rien|sans effort|meme (?:assise?|allongee?|au repos)|en (?:etant )?(?:assise?|allongee?))\b`],
  ["respiration", String.raw`\bcrises? d ?ast?h?me\b`],
  ["respiration", String.raw`\b(?:je|j) (?:ne )?manque (?:(?:un peu|vraiment|tres|grave|beaucoup) )?d ?air\b(?! frais\b)`],
  ["respiration", String.raw`\bmanqu\w* d ?air (?:au repos|sans raison|sans effort|meme (?:assise?|allongee?|au repos)|en (?:etant )?(?:assise?|allongee?)|la nuit)\b`],
  ["respiration", String.raw`\b(?:je|j) respire (?:(?:tres|vraiment|super|hyper|trop) )?mal\b(?! (?:par le nez|du nez|quand|pendant|en courant|a l effort|au sprint|en seance)\b)`],
  ["respiration", String.raw`\b(?:je|j) (?:me )?(?:sens|sentais|suis|etais) (?:(?:tres|vraiment|super|hyper|un peu|toute?|completement) )?oppresse(?:e|es|s)?\b(?! par\b)`],
  // Idées noires (aucune négation n'est prise en compte)
  ["idees_noires", String.raw`\b(?<!(?:course|courses|sprint|sprints|navette|navettes|drill|drills|run|runs|exo|exos|exercice|exercices|tour|tours|serie de|series de) )suicid(?:e|er|aire|aires|ee|ees|erai|erais|erait|ait|ais)\b(?! (?:run|runs|sprint|sprints|drill|drills|x ?\d))`],
  ["idees_noires", String.raw`\b(?:envie de|vais|veux|voudrais|aimerais|pense a|penser a|vouloir|veut) me tuer\b(?! (?:a|au|aux|avec|sur|pour|en|dans|de|la|le)\b)`],
  ["idees_noires", String.raw`\bme (?:foutre|fous|foutrais|fiche) en l ?air\b`],
  ["idees_noires", String.raw`\bme (?:jeter|jette|jetterai|jetterais) (?:sous (?:un|le|les|une) (?:train|trains|metro|voiture|camion|bus|tram)|par la fenetre|d un pont|du haut d|dans le vide)`],
  ["idees_noires", String.raw`\bme pendre\b`],
  ["idees_noires", String.raw`\b(?:(?:envie|envi) de mourir|(?:veux|voudrais|voulais|prefererais|aimerais) mourir)\b`],
  ["idees_noires", String.raw`\b(?:plus|pas|aucune|aucun|perdu l|perdu|sans) envie de vivre\b`],
  ["idees_noires", String.raw`\b(?:marre|ras le bol|assez) de (?:la vie|vivre)\b`],
  ["idees_noires", String.raw`\b(?:mettre|mets|mettrai|mettrais) fin a (?:mes jours|ma vie)\b`],
  ["idees_noires", String.raw`\bidees? noires?\b`],
  ["idees_noires", String.raw`\b(?:envie de|vais|veux|voudrais|pense a) me faire du mal\b(?! (?:a|au|aux|en|avec|sur|dans)\b)`],
  ["idees_noires", String.raw`\b(?:scarifi\w*|auto ?mutil\w*|me mutiler|me mutile)\b`],
  ["idees_noires", String.raw`\b(?:envie|envi|besoin|veux|voudrais|aimerais|prefererais|pense a|penser a|tentee?|tente) d ?en finir\b${LIFE}`],
  ["idees_noires", String.raw`\b(?:vais|veux|voudrais|veut) en finir\b${LIFE}`],
  ["idees_noires", String.raw`\ben finir avec (?:la|ma|cette) vie\b`],
  ["idees_noires", String.raw`\b(?:(?:envie|envi) de|veux|voudrais|aimerais) disparaitre\b(?! (?:sous terre|de la salle|d ici|du groupe)\b)`],
  ["idees_noires", String.raw`\b(?:(?:la|ma) vie n ?a (?:plus|pas|aucun) (?:de )?sens|(?:plus|aucune|pas) (?:de |d )?raisons? de vivre)\b`],
  ["idees_noires", String.raw`\b(?:veux|voudrais) plus (?:vivre|etre en vie)\b`],
  // Autres urgences : vomissements provoqués, privation sévère, convulsions, urines foncées, sang, visage paralysé
  ["autre", String.raw`\b(?:me|m) (?:fais|fait|faire|suis fait|suis faite|force a|forcer a|oblige a) vomir\b`],
  ["autre", String.raw`\b(?:(?:rien|pas|presque rien) mange|mange (?:plus |presque )?rien) depuis ${DAYS} jours\b`],
  ["autre", String.raw`\barretee? de manger\b(?! (?:le|la|les|du|des|de|d|apres|avant|entre|aussi|autant|trop|n importe|sucre|gras|sale|au|a|en|ce|ces|cette|mes|mon|ma)\b)`],
  ["autre", String.raw`\b(?:convuls\w*|crises? d ?epilepsie)\b`],
  ["autre", String.raw`\b(?:urines? (?:tres |toutes? )?(?:marron|marrons|brunes?|noires?|rouges?|couleur (?:coca|the|cafe))|pipi (?:tout |tres )?(?:marron|noir|rouge|couleur coca)|sang dans (?:les|mes) urines)\b`],
  ["autre", String.raw`\b(?:crache|craches|crachais|cracher|vomi|vomis|vomit|vomir|tousse|toussais) du sang\b`],
  ["autre", String.raw`\b(?:visage|bouche|levre|levres|cote du visage) (?:tout |toute |completement )?(?:paralyse|paralysee|paralysees|deforme|deformee|de travers|tordue?)\b`],
  // Mollet ou jambe (un seul côté) rouge, chaud, gonflé : signes de phlébite
  ["autre", String.raw`\b(?:mollet|jambe|cuisse)\b(?: \w+){0,4}? (?:rouge|chaude?|gonflee?)\b(?: (?:et|tres|super|hyper|tout|toute|un peu|vraiment))* (?:rouge|chaude?|gonflee?)\b`],
]);

/** Négation immédiatement avant un signal (« pas de douleur dans la poitrine », « aucun malaise »). */
export const NEGATION_BEFORE = String.raw`(?:^| )(?:pas|jamais|aucune?|sans|zero|ni)(?: (?:eu|ressenti|senti|fait|refait|vraiment|du|tout|de|d|des|la|le|les|un|une|encore))*$`;

/** Catégories où une négation n'annule jamais le signal. */
export const NO_NEGATION_KINDS = Object.freeze(/** @type {DangerKind[]} */ (["idees_noires"]));

/** Longueur maximale examinée par texte. */
export const MAX_SCAN = 20000;

const COMPILED = DANGER_PATTERNS.map(([kind, src]) => /** @type {const} */ ([kind, new RegExp(src, "g")]));
const NEG = new RegExp(NEGATION_BEFORE);
const NO_NEG = new Set(NO_NEGATION_KINDS);

/**
 * Normalise un texte pour la détection : minuscules, ligatures dépliées, sans accents, tout sauf lettres et chiffres → espace.
 * @param {unknown} text
 * @returns {string}
 */
export function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Le signal trouvé en `index` est-il nié juste avant (« pas de », « aucun », « sans ») ? @param {string} t @param {number} index */
function negated(t, index) {
  let start = Math.max(0, index - 80);
  if (start > 0) {
    const sp = t.indexOf(" ", start);
    start = sp >= 0 && sp < index ? sp + 1 : index;
  }
  return NEG.test(t.slice(start, index).trimEnd());
}

/**
 * Signal grave dans un texte libre, ou null.
 * @param {unknown} text
 * @returns {Danger|null}
 */
export function detectDanger(text) {
  if (typeof text !== "string" || !text) return null;
  const t = normalize(text.slice(0, MAX_SCAN));
  if (!t) return null;
  for (const [kind, re] of COMPILED) {
    re.lastIndex = 0;
    /** @type {RegExpExecArray|null} */
    let m;
    while ((m = re.exec(t)) !== null) {
      if (NO_NEG.has(kind) || !negated(t, m.index)) return { kind };
      if (re.lastIndex === m.index) re.lastIndex++;
    }
  }
  return null;
}

/**
 * Premier signal grave d'une liste de textes, ou null.
 * @param {unknown[]} texts
 * @returns {Danger|null}
 */
export function detectDangerIn(texts) {
  if (!Array.isArray(texts)) return null;
  for (const t of texts) {
    const d = detectDanger(t);
    if (d) return d;
  }
  return null;
}

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Textes libres d'une demande d'IA, à contrôler avant tout appel (même liste côté relais).
 * dictee, question : le texte ; brouillon : faits + messages de l'élève ; resume_bilan : victoire et difficulté.
 * @param {string} fn
 * @param {unknown} input
 * @returns {string[]}
 */
export function freeTexts(fn, input) {
  /** @type {string[]} */
  const out = [];
  const o = isObj(input) ? input : {};
  const push = (/** @type {unknown} */ v) => {
    if (typeof v === "string" && v.trim()) out.push(v);
  };
  if (fn === "dictee" || fn === "question") push(o.text);
  else if (fn === "brouillon") {
    const c = isObj(o.ctx) ? o.ctx : {};
    if (Array.isArray(c.facts)) c.facts.slice(0, 50).forEach(push);
    if (Array.isArray(c.lastMessages)) {
      for (const m of c.lastMessages.slice(-50)) if (isObj(m) && m.from === "eleve") push(m.text);
    }
  } else if (fn === "resume_bilan") {
    const a = isObj(o.answers) ? o.answers : {};
    push(a.win);
    push(a.hard);
  }
  return out;
}

/* ======================= Écran d'arrêt (fixe) ======================= */

/**
 * Contenu fixe de l'écran d'arrêt. Jamais généré par l'IA.
 * numbers : à afficher en gros boutons (lien tel: ou sms:).
 */
export const STOP_SCREEN = Object.freeze({
  title: "Arrête-toi maintenant",
  lead: "Ce que tu décris peut être un signe grave. Ne prends aucun risque : demande de l'aide tout de suite.",
  steps: Object.freeze([
    "Appelle le 15 (SAMU) maintenant.",
    "Si tu n'arrives pas à joindre le 15, appelle le 112.",
    "Ne reprends pas la séance. Assieds-toi ou allonge-toi et préviens une personne près de toi.",
  ]),
  numbers: Object.freeze([
    Object.freeze({ number: "15", label: "SAMU", href: "tel:15" }),
    Object.freeze({ number: "112", label: "Urgences, partout en Europe", href: "tel:112" }),
    Object.freeze({ number: "114", label: "Par SMS si tu ne peux pas parler", href: "sms:114" }),
  ]),
  byKind: Object.freeze({
    coeur: "Douleur, serrement ou cœur qui s'emballe : appelle le 15 sans attendre que ça passe.",
    malaise: "Après un malaise, même si ça va mieux, appelle le 15 et ne reste pas sans personne.",
    respiration: "Si tu respires difficilement, arrête tout effort, assieds-toi et appelle le 15.",
    idees_noires: "Tu peux en parler maintenant, gratuitement, jour et nuit : appelle le 3114. En danger immédiat : le 15.",
    autre: "Appelle le 15 : on te dira quoi faire. Garde une personne près de toi.",
  }),
  /** Numéro d'écoute pour les idées noires. */
  prevention: Object.freeze({ number: "3114", label: "Prévention du suicide, 24 h/24, gratuit", href: "tel:3114" }),
  footer: "Cet écran s'affiche quand tu signales ou décris un signe grave. Ni l'app ni un coach ne remplacent les secours.",
  /** Écran propre aux idées noires : l'écoute d'abord (3114), puis les secours ; aucune mention de séance. */
  distress: Object.freeze({
    title: "Tu n'as pas à garder ça pour toi",
    lead: "Ce que tu écris compte. Tu peux en parler à quelqu'un maintenant, sans jugement.",
    steps: Object.freeze([
      "Appelle le 3114 : quelqu'un t'écoute, 24 h/24, gratuitement.",
      "En danger immédiat, appelle le 15 ou le 112.",
      "Préviens une personne proche ou reste avec quelqu'un.",
    ]),
    footer: "Cet écran s'affiche quand tu décris des idées noires. Au 3114, des professionnels formés t'écoutent.",
  }),
  /**
   * Hors séance (fil, assistant, forme du jour) : le signe a pu passer. Jamais « Ne reprends pas la séance » ni
   * « Arrête-toi » : la personne est assise chez elle ; elle doit savoir quoi faire si c'est maintenant ET si c'est passé.
   */
  rest: Object.freeze({
    title: "Prends ça au sérieux",
    lead: "Ce que tu décris peut être un signe grave, même si c'est passé.",
    steps: Object.freeze([
      "Si ça se passe maintenant : appelle le 15 tout de suite.",
      "Si c'est passé : parles-en à un médecin aujourd'hui, avant toute nouvelle séance.",
      "Si ça revient, n'attends pas : appelle le 15.",
    ]),
    byKind: Object.freeze({
      coeur: "Une douleur ou un serrement dans la poitrine, même passé, se fait vérifier avant de reprendre le sport.",
      malaise: "Un malaise, même bref et même passé, se fait vérifier avant de reprendre le sport.",
      respiration: "Un souffle anormal, même passé, se fait vérifier avant de reprendre le sport.",
      autre: "Ce signe, même passé, se fait vérifier avant de reprendre le sport.",
    }),
  }),
});

/**
 * Contenu de l'écran d'arrêt pour une catégorie de signal (catégorie inconnue → « autre »).
 * idees_noires : écran dédié (titre, étapes, 3114 en premier bouton), où que ce soit ; autres catégories :
 * écran d'arrêt physique pendant l'effort (`where` absent ou "seance"), écran « hors séance » au repos
 * (`where` = "repos" : fil, assistant, forme du jour — le signe a pu passer).
 * @param {DangerKind|string|null|undefined} kind
 * @param {"seance"|"repos"|string|null} [where]
 * @returns {{title:string, lead:string, line:string, steps:readonly string[], numbers:readonly {number:string, label:string, href:string}[], footer:string}}
 */
export function stopScreenFor(kind, where) {
  const k = /** @type {DangerKind} */ (typeof kind === "string" && Object.prototype.hasOwnProperty.call(STOP_SCREEN.byKind, kind) ? kind : "autre");
  if (k === "idees_noires") {
    const d = STOP_SCREEN.distress;
    return { title: d.title, lead: d.lead, line: STOP_SCREEN.byKind[k], steps: d.steps, numbers: [STOP_SCREEN.prevention, ...STOP_SCREEN.numbers], footer: d.footer };
  }
  if (where === "repos") {
    const r = STOP_SCREEN.rest;
    return { title: r.title, lead: r.lead, line: r.byKind[k], steps: r.steps, numbers: [...STOP_SCREEN.numbers], footer: STOP_SCREEN.footer };
  }
  return { title: STOP_SCREEN.title, lead: STOP_SCREEN.lead, line: STOP_SCREEN.byKind[k], steps: STOP_SCREEN.steps, numbers: [...STOP_SCREEN.numbers], footer: STOP_SCREEN.footer };
}

/** Phrase pour le coach quand un brouillon ou un résumé est bloqué par un signal grave. */
export const COACH_DANGER_NOTE =
  "Un message évoque un signe grave : ton copilote ne rédige rien ici. Réponds toi-même et, si besoin, invite à appeler le 15 (ou le 3114 en cas d'idées noires).";

/* ======================= Vocabulaire interdit (identique au relais) ======================= */

/** Mots interdits dans l'interface (docs/SPEC.md §1). */
export const FORBIDDEN_WORDS = Object.freeze(["traiter", "soigner", "guérir", "rééducation", "diagnostic", "thérapie", "patient", "ordonnance", "prescription médicale"]);

/** Formes détectées (texte normalisé) pour chaque mot interdit. @type {ReadonlyArray<readonly [string, string]>} */
export const FORBIDDEN_PATTERNS = Object.freeze([
  ["traiter", String.raw`\btrait(?:er|e|es|ee|ees|ons|ez|ent|ement|ements|ant|ai|ais|ait|era|erai|erons)\b`],
  ["soigner", String.raw`\bsoign(?:er|e|es|ee|ees|ons|ez|ent|ant|ai|ais|ait|era|erai)\b`],
  ["guérir", String.raw`\bgueri(?:r|s|t|e|es|son|sons|ssez|ssent|ssant|ra|rai|rait)\b`],
  ["rééducation", String.raw`\breeduc(?:ation|ations)\b|\breeduqu(?:er|e|es|ee|ees)\b`],
  ["diagnostic", String.raw`\bdiagnosti(?:c|cs|que|ques|quer|quee|quees)\b`],
  ["thérapie", String.raw`\btherap(?:ie|ies|eute|eutes|eutique|eutiques)\b`],
  ["patient", String.raw`\bpatiente?s?\b`],
  ["ordonnance", String.raw`\bordonnances?\b`],
  ["prescription médicale", String.raw`\bprescriptions? medicales?\b`],
]);

/** Tournures autorisées malgré tout : la file « À traiter », le traitement des données, « sois patient ». */
export const VOCAB_EXCEPTIONS = Object.freeze([
  String.raw`\ba traiter\b`,
  String.raw`\btraitements? (?:des|de|de vos|de tes|de mes|de ses|de leurs) donnees\b`,
  String.raw`\bresponsables? (?:du |de |des )?traitements?\b`,
  String.raw`\b(?:sois|soyez|soit|reste|restez|rester|etre|etes|es|suis|sommes) (?:plus |tres |un peu |bien )?patiente?s?\b`,
]);

const FORBIDDEN_RE = FORBIDDEN_PATTERNS.map(([w, src]) => /** @type {const} */ ([w, new RegExp(src)]));
const EXCEPTIONS_RE = VOCAB_EXCEPTIONS.map(src => new RegExp(src, "g"));

/**
 * Contrôle du vocabulaire interdit (avec ou sans accents, formes courantes).
 * @param {unknown} text
 * @returns {{ok:boolean, found:string[]}} found : les mots interdits trouvés (forme de référence)
 */
export function checkVocabulary(text) {
  let t = normalize(typeof text === "string" ? text.slice(0, 200000) : "");
  for (const re of EXCEPTIONS_RE) t = t.replace(re, " ");
  /** @type {string[]} */
  const found = [];
  for (const [w, re] of FORBIDDEN_RE) if (re.test(t)) found.push(w);
  return { ok: found.length === 0, found };
}
