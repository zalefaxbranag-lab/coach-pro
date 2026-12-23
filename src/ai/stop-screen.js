// @ts-check
/* Contenu fixe de l'écran d'arrêt (15, 112, 114, 3114, maternité). Réexporté par safety.js, qui décide quand il s'ouvre. */

/** @typedef {import("./safety.js").DangerKind} DangerKind */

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
      coeur: "Douleur dans la poitrine, cœur qui s'emballe : même si c'est passé, vois un médecin avant de reprendre le sport.",
      malaise: "Un malaise, même bref, même passé : vois un médecin avant de reprendre le sport.",
      respiration: "Un souffle anormal, même passé : vois un médecin avant de reprendre le sport.",
      autre: "Même si c'est passé, vois un médecin avant de reprendre le sport.",
    }),
  }),
  /** Enceinte, ou après un accouchement (`mother`) : la maternité d'abord, qui répond jour et nuit ; les mêmes numéros. */
  maternity: Object.freeze({
    title: "Appelle ta maternité maintenant",
    lead: "Enceinte, ou après un accouchement, ce que tu décris se montre tout de suite, même si ça passe.",
    line: "Elle répond jour et nuit : dis ce que tu ressens, et depuis quand. Tu ne déranges personne.",
    steps: Object.freeze([
      "Pas de numéro, ou pas de réponse : appelle le 15.",
      "Beaucoup de sang, une douleur très forte, un malaise : le 15 tout de suite.",
      "Pas de sport avant leur avis, et ne reste pas sans personne.",
    ]),
  }),
  /**
   * Un accident qui n'attend pas (`Mishap`, safety.js) : le geste d'abord, celui qu'on demande au téléphone en attendant les secours.
   * Le même écran pendant une séance et chez soi. Sources : src/ai/README.md.
   */
  accident: Object.freeze({
    chute: Object.freeze({
      title: "Ne bouge pas, appelle le 15",
      lead: "Tu n'arrives pas à te relever : ne force pas, on vient t'aider.",
      line: "Mets le haut-parleur. Mal au dos, au cou ou à la tête : reste comme tu es, sans tourner la tête.",
      steps: Object.freeze([
        "Pas de réponse au 15 : appelle le 112.",
        "Appelle fort autour de toi, et couvre-toi : par terre, on a vite froid.",
        "Tu as fini par te relever : vois un médecin aujourd'hui, avant toute séance.",
      ]),
    }),
    sang: Object.freeze({
      title: "Appuie fort, et appelle le 15",
      lead: "Une plaie : pose un linge propre dessus, la main à plat, et appuie sans jamais relâcher.",
      line: "Allonge-toi, d'où que ça vienne. Quelqu'un est là : demande-lui d'appeler pendant que tu appuies.",
      steps: Object.freeze([
        "Le sang traverse : ajoute un linge par-dessus, sans enlever le premier.",
        "Un objet est planté dedans : ne l'enlève pas, et n'appuie pas dessus.",
        "Ça s'est arrêté : laisse le linge en place, et montre la plaie à un médecin aujourd'hui.",
      ]),
    }),
    os: Object.freeze({
      title: "Ne bouge plus, appelle le 15",
      lead: "Un os qu'on voit : ce sont les secours qui viennent à toi.",
      line: "Ne touche pas l'os, et n'essaie pas de le remettre en place.",
      steps: Object.freeze([
        "Garde le bras ou la jambe dans sa position, sans t'appuyer dessus.",
        "Pose un linge propre par-dessus, sans appuyer sur l'os.",
        "Préviens une personne près de toi, et couvre-toi. Ne mange pas et ne bois pas.",
      ]),
    }),
    allergie: Object.freeze({
      title: "Allergie grave : appelle le 15",
      lead: "Le visage ou la gorge qui gonfle, du mal à respirer, un malaise : c'est une urgence, même si ça a l'air de passer.",
      line: "Tu as un stylo d'adrénaline : dans la cuisse, tout de suite, puis le 15.",
      steps: Object.freeze([
        "Allonge-toi, jambes surélevées. Si tu respires mal, reste en position assise.",
        "Ne reste pas sans personne, et ne prends pas le volant.",
        "Ça va mieux : appelle quand même. Ça peut revenir dans les heures qui suivent.",
      ]),
    }),
    chaleur: Object.freeze({
      title: "Coup de chaleur : appelle le 15",
      lead: "La tête embrouillée, des vomissements ou plus une goutte de sueur : ton corps n'arrive plus à se refroidir.",
      line: "Mets-toi à l'ombre ou au frais, et enlève ce qui te serre.",
      steps: Object.freeze([
        "Mouille ta peau et tes vêtements, et fais de l'air.",
        "Tu as toute ta tête et tu ne vomis pas : bois de l'eau, par petites gorgées. Sinon, ne bois rien.",
        "Ni paracétamol, ni aspirine. Pas de sport avant l'avis d'un médecin.",
      ]),
    }),
    gorge: Object.freeze({
      title: "Tousse fort",
      lead: "Tu peux parler ou tousser : continue de tousser, c'est ce qui marche le mieux.",
      line: "Plus un son, plus d'air : montre ta gorge à quelqu'un, et fais appeler le 15.",
      steps: Object.freeze([
        "Penche-toi en avant : jusqu'à cinq grandes claques dans le dos, entre les omoplates.",
        "Toujours coincé : jusqu'à cinq pressions au creux de l'estomac, vers le haut, puis on recommence.",
        "C'est sorti : vois un médecin aujourd'hui si tu tousses encore, ou si on a appuyé sur ton ventre.",
      ]),
    }),
  }),
});

/**
 * Contenu de l'écran d'arrêt pour une catégorie de signal (catégorie inconnue → « autre »).
 * idees_noires : écran dédié (titre, étapes, 3114 en premier bouton), où que ce soit ; autres catégories :
 * écran d'arrêt physique pendant l'effort (`where` absent ou "seance"), écran « hors séance » au repos
 * (`where` = "repos" : fil, assistant, forme du jour — le signe a pu passer) ; « maternite » : enceinte, ou après un accouchement ;
 * un accident (`STOP_SCREEN.accident`) : le même écran partout.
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
  if (kind === "maternite") return { ...STOP_SCREEN.maternity, numbers: [...STOP_SCREEN.numbers], footer: STOP_SCREEN.footer };
  if (typeof kind === "string" && Object.prototype.hasOwnProperty.call(STOP_SCREEN.accident, kind)) {
    return { ...STOP_SCREEN.accident[/** @type {import("./safety.js").Mishap} */ (kind)], numbers: [...STOP_SCREEN.numbers], footer: STOP_SCREEN.footer };
  }
  if (where === "repos") {
    const r = STOP_SCREEN.rest;
    return { title: r.title, lead: r.lead, line: r.byKind[k], steps: r.steps, numbers: [...STOP_SCREEN.numbers], footer: STOP_SCREEN.footer };
  }
  return { title: STOP_SCREEN.title, lead: STOP_SCREEN.lead, line: STOP_SCREEN.byKind[k], steps: STOP_SCREEN.steps, numbers: [...STOP_SCREEN.numbers], footer: STOP_SCREEN.footer };
}
