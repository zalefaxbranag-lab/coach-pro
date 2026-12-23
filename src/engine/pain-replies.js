// @ts-check
/**
 * Une gêne, une douleur, une blessure : ce que le coach répond dans le fil et au bilan, en réponse prête qu'il relit avant d'envoyer.
 * - Du plus pressé au moins pressé : le pied qui ne se pose plus, le ventre (repos, et ce qui se montre le jour même), un gonflement
 *   net (un médecin aujourd'hui), une torsion ou un coup (repos et froid), « j'ai trop mal » (on arrête d'abord), un membre engourdi, des courbatures, une gêne ordinaire.
 * - La zone par son nom si elle est dite ; « dis-moi où » seulement si elle ne l'est pas.
 * - Aucun avis sur la cause, jamais « c'est normal », jamais « on en reparle à ta prochaine séance ».
 * La lecture vient de `healthRead` (src/ai/health-read.js). Pur.
 */
import { bellyAche, cantStep, healthRead, plainText, strongPain } from "../ai/health-read.js";
import { zoneAu, zoneTon } from "./readiness.js";

/** @typedef {import("./said.js").Said} Said */

const SWOLLEN = /\bde volume\b|\b(?:tres|super|hyper|enormement|vite|tout) (?:gonfl|enfl)\w*|\b(?:gonfl|enfl)\w* (?:vite|beaucoup|enormement|a vue d'oeil)\b/;
/** Un coup, une torsion, un gonflement, on boite : du repos et du froid, pas « des mouvements sans douleur ». */
const ACUTE = /\b(?:tord|foul|luxe|demis|deboit|fractur|fele|claque|dechir|casse|enfl|gonfl|bless)\w*|\b(?:plus|pas) marcher\b|\bmal a (?:poser|m'appuyer)\b|\b(?:pouvai|arrivai)\w* (?:plus |pas )?(?:a )?(?:poser|m'appuyer)\b|\b(?:pas|plus) (?:pu|reussi a) (?:poser|m'appuyer)\b|\bboit(?:e|ais|ille|ant)\b/;
/** Une vieille histoire. */
const LONG_AGO = /\b(?:l'an dernier|annee derniere|il y a (?:\w+ )?(?:ans?|annees?|mois)|enfant|ancienne?|vieille|a l'epoque)\b/;
const SORE_ALL = /\bcourbatu|\bpartout\b|\btout le corps\b/;

/** Mal au ventre : repos, et ce qui se montre le jour même. @param {string} hit texte normalisé (`plainText`) @param {string} first @param {string} [read] la première phrase, si elle est déjà écrite @returns {string[]} */
export const bellyReplies = (hit, first, read = `${first}, j'ai bien lu ton message.`) => (strongPain(hit) || /\bventre (?:\w+ ){0,3}(?:dur|tendu)\b/.test(hit) ? [
  `${read} Une douleur comme ça au ventre, ça se montre à un médecin aujourd'hui. Très mal d'un coup, ou tu ne tiens pas debout : appelle le 15. Dis-moi comment c'est, là, et depuis quand.`,
] : [
  `${read} Pas de séance tant que ton ventre te fait mal : repos, et de l'eau par petites gorgées. S'il est dur, si tu vomis, si tu as de la fièvre ou si ça ne se calme pas, vois un médecin aujourd'hui. Depuis quand ça dure ?`,
  `Merci de me l'avoir dit, ${first}. Repos tant que ton ventre te fait mal, et de l'eau par petites gorgées : ta séance attendra. S'il est dur, si tu vomis, si tu as de la fièvre ou si ça ne se calme pas, vois un médecin aujourd'hui. Dis-moi comment ça évolue.`,
]);

/**
 * Les réponses à un message, au choix (la file en prend une).
 * @param {Said} said le message le plus sérieux
 * @param {{ first: string, many?: boolean, session?: boolean, sorry?: string }} o `many` : plusieurs messages attendent ; `session` : il attend
 *   la réponse pour s'entraîner ; `sorry` : l'excuse, si la réponse a trop tardé
 * @returns {string[]}
 */
export function painReplies(said, o) {
  const { first, session } = o, r = said.read, z = r.kind === "gene" ? r.zone : null, hit = plainText(said.text), old = LONG_AGO.test(hit);
  const mine = o.many ? "tes messages" : "ton message", read = o.sorry || `${first}, j'ai bien lu ${mine}.`, hello = o.sorry || `Salut ${first}, j'ai bien lu ${mine}.`;
  // Engourdi, des fourmis : ce n'est pas une douleur, et « où ça fait mal » ne lui parle pas.
  if (r.kind === "gene" && r.numb) return [
    `${hello} Quand ça s'engourdit : relâche, change de position, et arrête l'exercice si ça ne passe pas. Dis-moi de quel côté, et à quel moment. Si ça dure ou si ça revient souvent, montre-le à un médecin.`,
    `Merci de me l'avoir dit, ${first}. Relâche et change de position dès que ça s'engourdit. Dis-moi quel exercice le déclenche, je l'adapte. Si ça revient souvent, parles-en à ton médecin.`,
  ];
  // Le pied qui ne se pose plus, la jambe qui ne porte plus : à montrer le jour même.
  if (r.kind === "gene" && r.step && !old) return [`${read} Quand on ne peut plus s'appuyer dessus, ça se montre à un médecin aujourd'hui. D'ici là, ${z ? `${zoneTon(z)} au repos` : "repos"}, jambe surélevée, et du froid dans un linge. Quelqu'un peut t'emmener ? Tiens-moi au courant.`];
  // La tête : du calme, ni froid, ni « des mouvements sans douleur ».
  if (z === "tete" && !old) return [
    `${read} Pas de séance tant que ta tête te fait mal : du calme, sans écran, et de l'eau. Si c'est venu d'un coup et très fort, après un choc, ou avec de la fièvre, la nuque raide ou du mal à voir : appelle le 15. Ça t'arrive souvent, ou c'est la première fois ?`,
    `Merci de me l'avoir dit, ${first}. Repos au calme, et ta séance attendra. Si c'est venu d'un coup et très fort, après un choc, ou avec de la fièvre, la nuque raide ou du mal à voir : appelle le 15. Si ça revient à chaque séance, vois un médecin avant de reprendre. Dis-moi comment ça évolue.`,
  ];
  // Le ventre : ni froid, ni « des mouvements sans douleur ».
  if (!z && !old && bellyAche(hit)) return bellyReplies(hit, first, read);
  if (z && SWOLLEN.test(hit)) return [`${read} Un gonflement comme ça se montre à un médecin aujourd'hui. D'ici là, repos pour ${zoneTon(z)}, et du froid dans un linge. Comment c'est, là ?`];
  if (ACUTE.test(hit) && !old) return z ? [
    `${read} Repos pour ${zoneTon(z)} aujourd'hui, avec du froid dans un linge. Si ça gonfle vite, ou si tu ne peux pas t'en servir, fais-toi examiner aujourd'hui. Comment c'est, là ?`,
    `Merci de me l'avoir dit tout de suite, ${first}. On laisse ${zoneTon(z)} au repos, et on adapte la suite. Si ça gonfle vite, ou si tu ne peux pas t'en servir, va te faire examiner aujourd'hui. Dis-moi comment ça évolue.`,
  ] : [
    `${read} Repos aujourd'hui, et du froid dans un linge là où ça fait mal. Si ça gonfle vite, ou si tu ne peux pas t'en servir, fais-toi examiner aujourd'hui. C'est où, et comment c'est, là ?`,
    `Merci de me l'avoir dit tout de suite, ${first}. On met au repos, et on adapte la suite. Si ça gonfle vite, ou si tu ne peux pas t'en servir, va te faire examiner aujourd'hui. Dis-moi où ça fait mal, et comment ça évolue.`,
  ];
  // Des courbatures (« mal partout depuis hier ») : ce qui les fait passer, pas « dis-moi où ».
  if (!z && SORE_ALL.test(hit)) return [
    `${hello} Des muscles qui tirent un jour ou deux après la séance, ce sont des courbatures : ça passe en trois à cinq jours. Marche un peu, bois, dors.${session ? " Ta séance : commence léger, et si ça tire trop, on la décale." : ""} Un muscle dur et gonflé, ou des urines très foncées : un médecin aujourd'hui.`,
    `Merci de me l'avoir dit, ${first}. Si ça tire partout, un jour ou deux après l'effort, ce sont des courbatures, et ça passe en trois à cinq jours.${session ? " Ta séance, tu la fais léger, ou on la décale." : " Marche un peu, bois, dors."} Un muscle dur et gonflé, ou des urines très foncées : un médecin aujourd'hui.`,
  ];
  // « J'ai trop mal » : on arrête d'abord. Pas une vieille histoire.
  const zone = z ? zoneTon(z) : "la zone";
  if (strongPain(hit) && !old) return [
    `${read} Arrête ce qui te fait mal, et repos pour ${zone} aujourd'hui. Si ça gonfle, si ça bloque, ou si tu ne peux plus t'en servir, fais-toi examiner aujourd'hui. Dis-moi ${z ? "" : "où, et "}depuis quand ça fait mal.`,
    `Merci de me l'avoir dit tout de suite, ${first}. On laisse ${zone} au repos, et on adapte la suite. Si ça gonfle, si ça bloque, ou si tu ne peux plus t'en servir, va te faire examiner aujourd'hui. ${z ? "Comment c'est, là ?" : "Où est-ce que ça fait mal, et depuis quand ?"}`,
  ];
  const au = z ? ` ${zoneAu(z)}` : "", go = session ? " Pour ta séance, fais seulement les mouvements sans douleur, et arrête si ça tire." : "";
  if (o.sorry) return [`${o.sorry} Pour ta gêne${au} : rien qui fait mal, on adapte.${go} Dis-moi ${z ? "" : "où tu as mal, et "}si ça évolue.`];
  return [
    `${hello} Pour ta gêne${au}, reste sur des mouvements sans douleur, et dis-moi ${z ? "" : "où et "}quand ça fait mal.${go}`,
    `Merci de me l'avoir dit, ${first}. Pour ta gêne${au} : rien qui fait mal, on adapte.${go} Dis-moi comment ça évolue.`,
  ];
}

/* ═════════════ Au bilan, à la suite de « Tu m'as écrit « … » : » ═════════════ */

/** Une gêne, quand des exercices ont changé pour elle. */
export const HARD_SPARED = ["on garde des exercices qui ménagent la zone, et dis-moi tout de suite si la gêne revient", "j'ai gardé des exercices qui ménagent la zone, préviens-moi si ça tire encore"];
/** Une gêne citée sans qu'aucun exercice n'ait changé pour elle (`sparedIn`) : ne pas dire qu'ils la ménagent (VE-14). */
export const HARD_PAIN = ["garde les mouvements sans douleur, et dis-moi tout de suite si la gêne revient", "on ne force pas dessus, préviens-moi si ça tire encore"];

/**
 * Une gêne qui se montre, dite au bilan : le coach la lit parfois des jours après, d'où « si c'est encore le cas », jamais « garde les
 * mouvements sans douleur ». null : une gêne ordinaire (`HARD_PAIN`). @param {string} text @returns {[string, string]|null}
 */
export function hurtSays(text) {
  const n = plainText(text), read = healthRead(text);
  if (LONG_AGO.test(n)) return null;
  if (cantStep(n)) return ["si tu ne peux toujours pas t'appuyer dessus, montre-le à un médecin aujourd'hui, sans attendre notre prochain échange. Si c'est passé, dis-le-moi, et on reprend en douceur", "est-ce que tu peux de nouveau t'appuyer dessus ? Si c'est non, fais-toi examiner aujourd'hui. Si c'est oui, on reprend doucement, et tu me dis au moindre retour"];
  if (read && read.kind === "gene" && !read.zone && bellyAche(n)) return ["tant que ça te fait mal, pas de séance : du repos, et de l'eau par petites gorgées. Si ça dure encore, vois un médecin, et aujourd'hui avec de la fièvre, des vomissements ou un ventre dur", "si ça revient, note ce que tu as mangé et à quel moment ça te prend. Et si ça dure encore, vois un médecin, aujourd'hui même avec de la fièvre ou des vomissements"];
  if (read && read.kind === "gene" && read.zone === "tete") return ["si ta tête te fait encore mal, pas de séance : du calme et de l'eau. Si ça revient souvent ou à chaque séance, vois un médecin, et le 15 si c'est soudain et très fort", "dis-moi si ça te prend pendant tes séances, ou après. Si oui, vois un médecin avant de forcer. Et si c'est soudain et très fort, appelle le 15"];
  if (SWOLLEN.test(n)) return ["un gonflement comme ça se montre à un médecin, sans attendre. D'ici là, repos pour la zone, et du froid dans un linge", "si c'est encore gonflé, fais-toi examiner aujourd'hui. D'ici là, on laisse la zone au repos"];
  if (ACUTE.test(n)) return ["laisse la zone au repos, avec du froid dans un linge. Si ça gonfle, ou si tu ne peux pas t'en servir, fais-toi examiner sans attendre. Dis-moi comment c'est maintenant", "on adapte la suite. Si c'est toujours gonflé ou bloqué, montre-le à un médecin sans attendre, et dis-moi comment ça évolue"];
  if (read && read.kind === "gene" && read.numb) return ["quand ça s'engourdit, relâche et change de position. Dis-moi de quel côté, et à quel moment. Si ça dure ou si ça revient souvent, montre-le à un médecin", "dis-moi quel exercice le déclenche, je l'adapte. Et si ça revient souvent, parles-en à ton médecin"];
  if (strongPain(n)) return ["arrête ce qui te fait mal. Si c'est toujours aussi fort, si ça gonfle ou si ça bloque, fais-toi examiner sans attendre. Dis-moi depuis quand ça dure", "on laisse la zone au repos, et on adapte la suite. Si c'est toujours aussi fort, montre-le à un médecin sans attendre"];
  return null;
}
