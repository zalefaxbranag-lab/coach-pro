// @ts-check
/**
 * Ce que l'assistant répond, sur le téléphone, à ce qui pèse (`heavyRead`) : des règles qui ne viennent plus, ne plus manger, ne plus
 * supporter son corps, être à bout, vouloir arrêter. Ces mots ne partent jamais à l'IA (`care`), et rien n'est dit au coach sans un geste.
 * - Ce qui aide tout de suite d'abord, en deux ou trois phrases ; puis à qui en parler, avec le bon numéro.
 * - Ni avis médical, ni chiffre de calories ou de poids, ni « c'est normal » pour une peur ou un dégoût de son corps.
 * - Un sujet des questions courantes qui répond déjà juste (faq.js) garde sa réponse (`KEEP`). Pur.
 */
import { heavyRead } from "./heavy-read.js";
import { plainText } from "./health-read.js";
import { say, tel } from "./faq-kit.js";

/** @typedef {import("./heavy-read.js").Heavy} Heavy */
/** `n` : le message, prêt à lire ; `away` : téléphone d'un élève invité, d'où rien ne part vers le coach. @typedef {{ coach: string, away: boolean, c: Record<string, any>, n: string }} Who */
/** @typedef {{ reply: string, toCoach: boolean, go?: string, care?: true, quick?: true, next?: string[] }} HeavyAnswer */

/** Certains après-midi seulement, d'où la précision. */
const EATING = `Anorexie Boulimie Info Écoute, au ${tel("09 69 325 900")} (certains après-midi, prix d'un appel normal)`;
const NIGHT = "Et si c'est trop dur, le 3114 répond jour et nuit, gratuitement.";
/** Rien n'est envoyé : à l'élève de voir. @param {Who} a */
const here = a => (a.coach ? a.away ? `Ça reste entre nous${"\u00a0"}: rien ne part de ce téléphone.` : `Je ne dis rien à ${a.coach}${"\u00a0"}: à toi de voir si tu veux lui en parler.` : "");
/** Sa séance l'attend aujourd'hui. @param {Who} a */
const due = a => a.c.day === "seance";

/** La peur de reprendre, dite : « je culpabilise, j'ai trop mangé » sans elle a déjà sa réponse (un repas « gâché », dans fallback.js). */
const REGAIN = /\b(?:peur|angoiss\w*|stress\w*|panique\w*|gross\w*|repren\w*|repri[st]\w*|poids|kilos?|kg|balance|grosse?)\b/;
/** Pourquoi il veut arrêter, quand il le dit. */
const PRICE = /\b(?:cher|chere|prix|tarif\w*|moyens|budget|payer|argent|euros?|coute\w*)\b/, TIME = /\b(?:temps|horaires?|debordee?|boulot|travail|enfants?)\b/;

/** « J'ai envie d'abandonner » : un moment de doute, pas une décision. */
const GIVE_UP = /\benvie (?:d'|de )(?:tout )?(?:abandonner|lacher|laisser tomber|plaquer|envoyer valser)\b/;

/** @type {Record<Heavy, (a: Who) => { t: string, go?: string, next?: string[] }>} */
const SAYS = {
  absentes: a => ({ t: say("Des règles qui s'arrêtent, c'est un signal à écouter : manger trop peu, s'entraîner trop ou beaucoup de stress peuvent suffire.", "Prends rendez-vous avec ton médecin ou une sage-femme, même si tu te sens bien, et fais un test si une grossesse est possible.", "D'ici là, mange à ta faim, et rien de dur.", here(a)) }),
  douloureuses: a => ({ t: say("Ces jours-là, écoute-toi : une séance légère, une marche ou du repos, c'est très bien, et rien n'est à rattraper. Une bouillotte sur le ventre aide souvent.", a.c.cycle ? "Dis-le dans « Mon cycle » : ta séance du jour s'allège tout de suite." : due(a) && "Ta séance d'aujourd'hui se déplace en deux gestes, dans Séances.",
    "Si la douleur te cloue au lit, si elle est plus forte de mois en mois, ou si tu saignes beaucoup, parles-en à ton médecin ou à une sage-femme : ça ne se supporte pas en silence."), go: a.c.cycle ? "cycle" : due(a) ? "seances" : undefined }),
  manger: a => ({ t: say("Ton corps a besoin de manger pour bouger, récupérer et garder ses muscles : sans ça viennent la fatigue, et parfois un malaise en pleine séance.", "Commence petit : un yaourt, une banane, du pain et du fromage. Et pas de séance dure le ventre vide.",
    `Si l'appétit ne revient pas, ou si manger te pèse, parles-en à ton médecin, ou à ${EATING}.`, here(a)) }),
  alcool: a => ({ t: say(`En parler est déjà un grand pas. Alcool info service répond au ${tel("0 980 980 930")}, tous les jours de 8 h à 2 h : c'est anonyme, gratuit depuis une box ou un mobile, et sans jugement.`, "Si tu bois tous les jours, n'arrête pas d'un coup sans voir ton médecin : il peut t'aider à le faire en douceur.", here(a)), go: "alcool" }),
  corps: a => ({ t: say("Ce regard sur soi est dur à porter, et il ne dit pas ce que tu vaux.", "Donne-toi des buts qui ne se regardent pas : porter un peu plus, souffler moins, mieux dormir.", !a.c.hidden && "Et si la balance te pèse, l'app peut cacher ton poids partout.",
    "Si ça revient souvent, parles-en à ton médecin, ou à quelqu'un en qui tu as confiance.", here(a)), go: a.c.hidden ? undefined : "cacher" }),
  grossir: a => ({ t: say("Un repas ne défait rien : ce qui compte, c'est ce que tu fais la plupart du temps. Ce qui fait reprendre, c'est de se priver, puis de craquer. Mange à ta faim, sans rien compenser.", !a.c.hidden && "Et si la balance te fait peur, l'app peut cacher ton poids partout.",
    `Si cette peur prend trop de place, parles-en à ton médecin, ou à ${EATING}.`), go: a.c.hidden ? undefined : "cacher" }),
  arreter: a => (GIVE_UP.test(a.n) ? { t: say("Cette envie, presque tout le monde l'a un jour, et ça ne dit rien de ce que tu vaux. Commencer est le plus dur, et tu l'as fait.", `Avant de décider, essaie moins : ${a.c.canShort ? "une version courte de ta séance" : "une séance par semaine"}, ou dix minutes de marche.`,
    a.coach && (a.away ? `Si c'est trop dur, appelle ${a.coach} : c'est son rôle d'adapter.` : `Si c'est trop dur, dis-le à ${a.coach} : c'est son rôle d'adapter.`)), go: a.coach && !a.away ? "fil" : undefined } : a.coach ? { t: say("C'est toi qui décides, et tu n'as pas à te justifier.", PRICE.test(a.n) ? `Si c'est le prix, dis-le simplement à ${a.coach} : il existe peut-être une formule plus légère.` : TIME.test(a.n) && a.c.canShort ? `Si c'est le temps qui manque, une séance peut durer 20 minutes : « Version courte », dans les trois points de ta séance. Et ${a.coach} peut en prévoir moins.`
      : `Avant, regarde ce qui coince : le temps, l'envie, les séances ? Tout peut changer : ${a.coach} peut alléger ton programme, ou le mettre en pause.`, a.away ? "Appelle, ou envoie un SMS, même deux mots." : "Écris-lui, même deux mots.",
    `Ta décision est prise ? Dans Moi, touche ton nom, puis « Arrêter mon suivi avec ${a.coach} » : tu gardes ton programme et tout ton historique.`), go: a.away ? "suivi" : "fil" }
    : { t: say("C'est toi qui décides, et tu n'as de comptes à rendre à personne. Avant d'arrêter tout à fait, essaie moins : une séance par semaine, ou dix minutes de marche.", "Et si tu t'arrêtes, rien ne s'efface : ton programme et ton historique t'attendent ici.") }),
  trop: a => ({ t: say(`Rien n'est obligatoire aujourd'hui : une séance se déplace, se raccourcit ou se saute, et rien n'est à rattraper. Dix minutes de marche, ou rien du tout, c'est très bien.`, a.coach && !a.away ? `Dis-le à quelqu'un de proche, ou à ${a.coach} : ton programme peut s'alléger.` : "Dis-le à quelqu'un de proche.",
    "Si ça dure, parles-en à ton médecin.", NIGHT), go: due(a) ? "seances" : undefined }),
  perdue: a => ({ t: say("Une chose à la fois. Sur « Aujourd'hui », touche « Commencer » : l'app te guide exercice par exercice, avec le geste en dessin.", `Et dis-moi ce qui coince, même si ça te paraît bête : je réponds ici${a.coach && !a.away ? `, et ${a.coach} aussi` : ""}.`), go: "aujourdhui",
    next: ["C'est quoi une série ?", "Comment noter ma séance ?", "Quel poids prendre ?"] }),
};

/** En attendant la réponse du coach : ce qui aide tout de suite, en deux phrases, et le numéro cité. Rien pour ce que lui seul peut régler.
 * @type {Partial<Record<Heavy, { t: string, call?: string }>>} */
const MEANWHILE = {
  trop: { t: "D'ici là, rien n'est obligatoire : ta séance peut attendre. Et si c'est trop dur, le 3114 répond jour et nuit, gratuitement.", call: "3114" },
  manger: { t: `D'ici là, mange quelque chose de simple : un yaourt, une banane, du pain et du fromage. Si manger te pèse, parles-en aussi à ton médecin, ou à ${EATING}.`, call: "0969325900" },
  absentes: { t: "D'ici là, prends rendez-vous avec ton médecin ou une sage-femme, même si tu te sens bien." },
  alcool: { t: `Alcool info service répond aussi, tous les jours de 8 h à 2 h, sans demander ton nom : ${tel("0 980 980 930")}. Si tu bois tous les jours, n'arrête pas d'un coup sans voir ton médecin.`, call: "0980980930" },
};
/** @param {string} text @param {{ born?: boolean }} o */
const waiting = (text, o) => { const kind = heavyRead(text); return (kind && !(kind === "absentes" && o.born) && MEANWHILE[kind]) || null; };
/** Sous ce qu'il vient d'envoyer à son coach (fil, bilan) ; "" : rien à ajouter. `alone` : personne ne va répondre, donc ni « d'ici là », ni
 * « aussi ». @param {string} text @param {{ born?: boolean, alone?: boolean }} [o] */
export function meanwhile(text, o = {}) {
  const t = (waiting(text, o) || { t: "" }).t;
  return o.alone ? t.replace(/^D'ici là, (.)/, (_, c) => c.toUpperCase()).replace("répond aussi, tous", "répond tous").replace("parles-en aussi à", "parles-en à") : t;
}
/**
 * Sous un message du fil qui dit une crainte (`peur`, health-read.js). « Avoir peur au début, c'est normal » répond à une peur ; à
 * quelqu'un qui a honte de son corps, il fait mal (EL1-30). @param {string} text
 */
export const fearLine = text => (heavyRead(text) === "corps" ? "Tu as bien fait de l'écrire. Ton corps ne dit pas ce que tu vaux."
  : /\bhonte/.test(plainText(text)) ? "Tu n'as à avoir honte de rien : tu avances à ton rythme." : "Avoir peur au début, c'est normal : tu avances à ton rythme.");
/** Le numéro cité par cette conduite, à toucher (`helpLink`) ; "" : aucun. @param {string} text @param {{ born?: boolean }} [o] */
export const meanwhileCall = (text, o = {}) => (waiting(text, o) || {}).call || "";

/** Les sujets des questions courantes qui répondent mieux, parce que la phrase en dit plus. @type {Partial<Record<Heavy, string[]>>} */
const KEEP = {
  douloureuses: ["maladie"], manger: ["peurmanger", "seprive", "repassaute"], alcool: ["alcoolaide"], arreter: ["arreter"], trop: ["burnout"], perdue: ["chinois", "nulinfo", "partiel"],
  grossir: ["peurmanger", "peurgrossir", "yoyo"],
};

/**
 * La réponse, ou null : rien ne pèse, un sujet courant répond déjà juste (`topics`), ou une douleur (`hurts`) passe avant « je veux arrêter ».
 * @param {string} text ce qu'il a écrit @param {Who} a @param {readonly string[]} topics @param {boolean} hurts @returns {HeavyAnswer|null}
 */
export function heavyAnswer(text, a, topics, hurts) {
  const kind = heavyRead(text);
  if (hurts && (kind === "trop" || kind === "arreter" || kind === "perdue")) return null;
  // Enceinte, ou après un accouchement : ne plus avoir ses règles n'est pas un signal, et l'app a déjà sa conduite.
  if (!kind || (kind === "absentes" && a.c.born) || (kind === "grossir" && !REGAIN.test(a.n)) || topics.some(t => (KEEP[kind] || []).includes(t))) return null;
  const x = SAYS[kind](a);
  return { reply: x.t, toCoach: !!a.coach && !a.away, ...(x.go ? { go: x.go } : {}), ...(x.next ? { next: x.next } : {}), ...(kind === "perdue" ? { quick: /** @type {const} */ (true) } : { care: /** @type {const} */ (true) }) };
}
