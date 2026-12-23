// @ts-check
/**
 * Les moments délicats (`heavyRead`) : ce que le coach répond dans le fil et au bilan, en réponse prête qu'il relit avant d'envoyer.
 * - Ce qui a été dit d'abord, sans le minimiser ; puis une question ou un appel, jamais « Bien reçu, je regarde ».
 * - Le médecin ou la sage-femme quand il le faut, sans faire peur ; aucun avis, aucun chiffre de calories ou de poids.
 * - Rien que l'app ferait toute seule n'est promis : alléger, appeler, changer un exercice, c'est le coach qui le fait.
 * - Le genre de l'élève n'est jamais supposé. Deux tournures par sujet. Pur.
 */
/** @typedef {import("../ai/heavy-read.js").Heavy} Heavy */

const DRINK_LINE = "0 980 980 930";
/** Ce qu'il faut savoir avant d'arrêter l'alcool : d'un coup, quand on boit tous les jours, c'est risqué. */
const NOT_AT_ONCE = "Si tu bois tous les jours, n'arrête pas d'un coup sans voir ton médecin.";

/**
 * Dans le fil : un message entier. `today` : une séance l'attend aujourd'hui, dans son app ; `why` : pourquoi il veut arrêter, s'il le dit.
 * @type {Record<Heavy, (f: string, o: { today: boolean, why: string }) => [string, string]>}
 */
const SAYS = {
  absentes: f => [
    `Merci de me l'avoir dit, ${f}. Des règles qui s'arrêtent, c'est un signal à écouter : prends rendez-vous avec ton médecin ou une sage-femme, et fais un test si une grossesse est possible. D'ici là, rien de dur. Est-ce que tu manges à ta faim en ce moment ?`,
    `${f}, j'ai bien lu. Des règles qui ne viennent plus, ça se montre à un médecin ou à une sage-femme, même si tu te sens bien. D'ici là, séances tranquilles. Dis-moi depuis quand ça dure, et si tu manges à ta faim.`,
  ],
  douloureuses: f => [
    `Merci de me l'avoir dit, ${f}. Ces jours-là, écoute-toi : une séance légère, une marche ou du repos, c'est très bien, et rien n'est à rattraper. Si la douleur te cloue au lit, parles-en à ton médecin : ça ne se supporte pas en silence.`,
    `Repose-toi si tu en as besoin, ${f} : ta séance peut attendre un jour ou deux. Et si ça revient aussi fort chaque mois, parles-en à ton médecin ou à une sage-femme.`,
  ],
  manger: f => [
    `Merci de me le dire, ${f}. Manger fait partie du plan : sans ça, ni force ni résultats. Dis-moi ce qui coince (le temps, l'envie, l'appétit), et on fait simple. Si manger te pèse, parles-en aussi à ton médecin.`,
    `${f}, on ne saute rien, on simplifie : dis-moi quel repas coince le plus, et on en trouve un facile. Pas de séance dure le ventre vide. Et si l'appétit ne revient pas, ou si manger te fait peur, parles-en à ton médecin.`,
  ],
  alcool: f => [
    `Merci de me le dire, ${f}. Ici, personne ne te juge. Pas de séance dure les lendemains, et bois de l'eau. ${NOT_AT_ONCE} Alcool info service répond aussi, tous les jours et sans demander ton nom : ${DRINK_LINE}. Et si tu veux m'en parler, je suis là.`,
    `${f}, merci de ta franchise. Dis-moi ce qui se passe en ce moment, et quand je peux t'appeler. Pour en parler à quelqu'un de neutre : Alcool info service, ${DRINK_LINE}, tous les jours, sans donner ton nom. ${NOT_AT_ONCE}`,
  ],
  corps: f => [
    `Merci de me le dire, ${f}. Ce regard-là est dur à porter, et il ne dit pas ce que tu vaux. On avance pour ta forme et ton énergie, pas contre ton corps. Si ça te pèse souvent, parles-en aussi à ton médecin. Je suis là.`,
    `${f}, merci de ta confiance. Ce que tu ressens compte, et tu n'as pas à le garder pour toi. Dis-moi quand je peux t'appeler. Et si ça te pèse souvent, ton médecin peut t'aider aussi.`,
  ],
  grossir: f => [
    `Merci de me le dire, ${f}. Manger à ta faim ne va pas défaire ton travail : c'est ce qui te donne de la force. On regarde ça ensemble, tranquillement. Si cette peur revient souvent, parles-en aussi à ton médecin.`,
    `Je comprends, ${f}. Un repas ne change rien, c'est le mois qui compte. Dis-moi ce qui te fait peur exactement, on en parle. Et si ça prend trop de place, ton médecin peut t'aider.`,
  ],
  arreter: (f, o) => (o.why === "prix" ? [
    `Merci de me le dire franchement, ${f}. Si c'est le prix, on peut chercher une autre formule : moins de séances, ou un suivi plus léger. Dis-moi ce qui irait pour ton budget, et quand je peux t'appeler.`,
    `${f}, j'ai bien lu, et je comprends. Avant de décider, regardons une formule qui te coûte moins. Dis-moi ce que tu peux mettre chaque mois, sans gêne, et on voit ce qui est possible.`,
  ] : o.why === "temps" ? [
    `Merci de me le dire franchement, ${f}. Si c'est le temps qui manque, on peut faire beaucoup plus court, ou passer à une ou deux séances par semaine. Dis-moi ce qui tiendrait dans ta semaine, et quand je peux t'appeler.`,
    `${f}, j'ai bien lu. Avant d'arrêter, on peut alléger : des séances plus courtes, ou une pause de quelques semaines. Tu préfères quoi ?`,
  ] : [
    `Merci de me le dire franchement, ${f}. Avant de décider, dis-moi ce qui coince : le temps, l'envie, les séances, autre chose ? On peut tout changer : le rythme, les exercices, la durée. Quand est-ce que je peux t'appeler ?`,
    `${f}, j'ai bien lu, et c'est toi qui décides. Si c'est passager, on peut faire une pause ou alléger. Si c'est plus profond, on en parle de vive voix, sans pression. Tu préfères quoi ?`,
  ]),
  trop: f => [
    `Merci de me l'avoir dit, ${f}. On lève le pied tout de suite : cette semaine, une séance courte ou une marche suffit, ou rien du tout. Dis-moi ce qui pèse le plus, et quand je peux t'appeler.`,
    `${f}, j'ai bien lu. Rien ne presse, et rien n'est à rattraper : le sport est là pour t'aider, pas pour en rajouter. Raconte-moi ce qui se passe, ou dis-moi quand je peux t'appeler. Et si c'est plus lourd que le sport, parles-en aussi à un proche ou à ton médecin.`,
  ],
  perdue: (f, o) => [
    `Pas de panique, ${f}, on fait une chose à la fois. ${o.today ? "Pour aujourd'hui : ouvre ta séance et touche « Commencer », l'app te guide exercice par exercice. " : ""}Et dis-moi à quel moment ça coince, même si ça te paraît bête.`,
    `Ça arrive à tout le monde, ${f}, et aucune question n'est bête. Dis-moi ce qui n'est pas clair, et je t'explique pas à pas. Tu préfères que je t'appelle ?`,
  ],
};

/** Au bilan, à la suite de « Tu m'as écrit « … » : » : ni majuscule, ni point final. Lu parfois des jours après : rien « tout de suite ».
 * @type {Record<Heavy, [string, string]>} */
export const HEAVY_WEEK = {
  absentes: ["des règles qui s'arrêtent, ça se montre à ton médecin ou à une sage-femme, même si tu te sens bien. Dis-moi aussi si tu manges à ta faim", "c'est un signal à écouter : prends rendez-vous avec ton médecin ou une sage-femme. D'ici là, séances tranquilles"],
  douloureuses: ["ces jours-là, une séance légère, une marche ou du repos suffit, et rien n'est à rattraper. Si la douleur te cloue au lit, parles-en à ton médecin", "écoute-toi ces jours-là, une séance peut attendre. Si ça revient aussi fort chaque mois, parles-en à ton médecin ou à une sage-femme"],
  manger: ["sans manger assez, ni force ni résultats. Dis-moi ce qui coince, et on fait simple. Si manger te pèse, parles-en aussi à ton médecin", "on ne saute rien, on simplifie : dis-moi quel repas coince le plus. Et si l'appétit ne revient pas, parles-en à ton médecin"],
  alcool: [`merci de me le dire, personne ne te juge ici. Alcool info service répond tous les jours, sans demander ton nom, au ${DRINK_LINE}. Si tu bois tous les jours, n'arrête pas d'un coup sans voir ton médecin`, `on en parle quand tu veux. Alcool info service répond aussi, tous les jours, au ${DRINK_LINE}. Si tu bois tous les jours, n'arrête pas d'un coup sans voir ton médecin`],
  corps: ["ce regard-là est dur à porter, et il ne dit pas ce que tu vaux. Je suis là : on en parle quand tu veux", "merci de me le dire. On avance pour ta forme et ton énergie, pas contre ton corps. Et si ça te pèse souvent, parles-en aussi à ton médecin"],
  grossir: ["manger à ta faim ne défait pas ton travail, ça te donne de la force. On en parle ensemble", "un repas ne change rien, c'est le mois qui compte. Et si cette peur prend trop de place, parles-en à ton médecin"],
  arreter: ["merci de me le dire franchement. Avant de décider, on en parle : dis-moi ce qui te pèse le plus", "on peut tout changer : le rythme, les exercices, la durée. Dis-moi ce qui coince, et on en parle de vive voix"],
  trop: ["on allège, et rien n'est à rattraper. Dis-moi ce qui pèse le plus, et quand je peux t'appeler", "merci de me le dire. Rien ne presse : dis-moi quand je peux t'appeler, on fait le tri ensemble"],
  perdue: ["dis-moi ce qui n'est pas clair, même si ça te paraît bête : je t'explique pas à pas", "une chose à la fois : fais juste la séance du jour, et écris-moi dès que ça bloque"],
};

/**
 * Les deux réponses à un message. `waited` : l'élève attend depuis trop longtemps, on s'excuse d'abord (son prénom ne se dit qu'une fois).
 * @param {Heavy} kind @param {string} first @param {{ today?: boolean, sorry?: string, why?: string }} [o] @returns {[string, string]}
 */
export function heavyReplies(kind, first, o = {}) {
  const two = SAYS[kind](first, { today: !!o.today, why: o.why || "" });
  if (!o.sorry) return two;
  const once = (/** @type {string} */ t) => { const x = t.replace(`, ${first}`, "").replace(`${first}, `, ""); return `${o.sorry} ${x[0].toUpperCase()}${x.slice(1)}`; };
  return [once(two[0]), once(two[1])];
}

/** À quelqu'un qui a mal et qui n'en peut plus, ou qui veut arrêter : la douleur d'abord, puis ceci. @param {Heavy} kind */
export const besidePain = kind => (kind === "trop" ? " Et si tout pèse en ce moment, dis-moi quand je peux t'appeler : on allège." : kind === "arreter" ? " Pour la suite, rien ne se décide aujourd'hui : dis-moi quand je peux t'appeler." : "");

/** Mieux dit de vive voix : le coach le lit sur la carte. @param {Heavy} k */
export const bestSpoken = k => k === "trop" || k === "arreter" || k === "corps" || k === "alcool" || k === "manger";
/** Le copilote n'écrit pas : ces mots-là restent entre l'élève et son coach, avec un modèle relu d'avance. @param {Heavy} k */
export const noCopilot = k => k !== "arreter" && k !== "perdue";
/** Manger trop peu, ou des règles qui s'arrêtent : aucune baisse de calories tant que c'est récent (food-talk.js). @param {Heavy|null|undefined} k */
export const underEats = k => k === "manger" || k === "absentes";
/** À lire avant les autres bilans. @param {Heavy|null|undefined} k */
export const readFirst = k => !!k && (bestSpoken(k) || k === "absentes");
/** Ni bravo pour des kilos, ni chiffre de poids : ces mots parlent d'un rapport difficile à la nourriture ou au corps. @param {Heavy|null|undefined} k */
export const aboutFood = k => k === "manger" || k === "absentes" || k === "corps" || k === "grossir";
