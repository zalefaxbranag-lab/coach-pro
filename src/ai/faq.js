// @ts-check
/**
 * Les questions que tout le monde pose en commençant (l'app, la séance, l'assiette, la balance, la peur de la salle) : une vraie réponse,
 * tout de suite, sans IA ni réseau, et le bouton du bon écran (`go`). Le sujet se lit dans faq-read.js ; ici, ce qu'on répond.
 * Ce que ces textes s'interdisent : un chiffre de calories autre que la cible déjà affichée par l'app, un avis médical, une promesse de
 * résultat, un bouton qui n'existe pas (les libellés cités sont ceux des écrans, contrôlés par tests/ai/faq.test.js), un genre supposé.
 * Quand une raison de prudence est connue (`care` : grossesse, alimentation, mineur, poids bas), rien n'invite à se peser, à se mesurer
 * ni à manger moins. Pur : tout vient du contexte du téléphone (`localCtx`), jamais envoyé.
 */
import { weekday } from "../lib/dates.js";
import { deNom } from "../lib/elision.js";
import { cap, joinFr, num } from "../lib/format.js";
import { APP_NAME } from "../config.js";
import { parseMeal } from "../domain/nutrition.js";
import { ahead, fixWeigh, nextLine } from "./faq-kit.js";
import { LINKED } from "./faq-linked.js";
import { MORE } from "./faq-more.js";
import { motifOf, plainAsk, SOFT, topicsOf } from "./faq-read.js";
import { WITH } from "./faq-with.js";

/**
 * `go` : l'écran que le bouton ouvre (`PLACES`, views/student/assistant-ctx.js) ; `care` : ce texte est LA réponse, l'IA n'est pas
 * appelée ; `health` : proposer Moi › Santé ; `quick` : le téléphone répond au moins aussi bien que l'IA ; `by` : les motifs lus (`strangers`).
 * @typedef {{ reply: string, toCoach: boolean, go?: string, care?: boolean, health?: boolean, quick?: boolean, next?: string[], topics: string[], by: (RegExp|string)[], heard: string }} Faq
 * `own` : des mots du message dont la réponse tient compte, en plus du motif (un aliment nommé) ; `next` : les questions qui viennent ensuite, à toucher.
 * @typedef {{ t: string, go?: string, toCoach?: boolean, care?: boolean, health?: boolean, own?: string, next?: string[] }} Said
 */
/**
 * Ce que les réponses toutes prêtes savent en plus, sur le téléphone seulement (assistant-ctx.js). Tout est facultatif : sans un champ, la réponse reste générale.
 *   day : sa journée ; minutes : la durée de la séance du jour ; brief : celle de sa version courte, si elle en a une aujourd'hui ; canShort : le bouton « Version courte » existe pour ses séances ; going : une séance est commencée ; perWeek : séances par semaine de son programme ; ahead : ses séances à venir (`Ahead`) ;
 *   care : raison de prudence (`E.careOf`) ; food : son suivi des repas, sa cible si l'app en affiche une, ce qu'il en reste aujourd'hui, et qui a écrit sa journée type ; seen : ce que son coach voit ;
 *   weigh : où se note le poids (carte du jour, Progrès, ou le lien « Noter mon poids » de Progrès) ; cycle : « Mon cycle » existe pour cette personne ;
 *   canHabits, hasHabits : choisit-elle ses habitudes, en a-t-elle ; reply : délai de réponse annoncé par le coach ; raise : les hausses se valident-elles ;
 *   goal : son objectif, tel que sa fiche le dit ; why : pourquoi la séance du jour est différente (`modeWhy` du plan) ; newborn : c'est un accouchement récent, pas une grossesse ; shared : démo sur l'appareil du coach ; installed : ouverte depuis l'écran d'accueil ; hidden : poids caché dans son app ;
 *   linked : vraiment relié à son coach (un compte, des notifications, tout gardé en ligne) ; secured : son compte a un e-mail et un mot de passe.
 * @typedef {{ day?: 'seance'|'faite'|'repos'|'malade'|'arret'|'pause'|'aucun', minutes?: number, brief?: number, canShort?: boolean, going?: boolean, perWeek?: number, ahead?: Ahead[], care?: string,
 *   food?: { mode: string, kcal?: number, protein?: number, byCoach?: boolean, plan?: 'coach'|'moi', left?: number, leftProtein?: number, over?: boolean, eaten?: number, meals?: number }, seen?: Record<string, boolean>, weigh?: 'today'|'progres'|'lien', cycle?: boolean,
 *   canHabits?: boolean, hasHabits?: boolean, reply?: string, raise?: 'auto'|'coach', goal?: string, why?: string, newborn?: boolean, shared?: boolean, installed?: boolean, hidden?: boolean, linked?: boolean, secured?: boolean, weighed?: 'jour'|'avant'|'' }} FaqCtx
 */
/**
 * Qui demande, et ce que l'app en sait. `s` : la question, prête à lire.
 * `expecting` : grossesse en cours, et dite ; `away` : téléphone d'un élève invité, d'où rien ne part vers le coach ; `linked` : vraiment relié, d'un téléphone à l'autre ; `careful` : ni balance, ni mètre, ni « mange moins » ; `wait` : charges légères.
 * @typedef {{ s: string, all: string, c: Record<string, any>, coach: string, away: boolean, linked: boolean, expecting: boolean, care: string, careful: boolean, wait: boolean, missed: string }} Who
 */

/** Ces raisons-là : ni balance, ni mètre, ni « mange moins ». */
export const CAREFUL = ["grossesse", "alimentaire", "mineur", "imc"];

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);
/** Des phrases, sans les vides. @param {(string|false|null|undefined)[]} parts */
const say = (...parts) => parts.filter(Boolean).join(" ");
/** Une séance à venir : son jour en mots, son nom, et ce qu'on peut en faire (`moveWay`). @typedef {{ word: string, name: string, move?: string, inPerson?: boolean }} Ahead */
/** « Pas possible jeudi ? » : le bouton tel qu'il est écrit. @param {string} word */
const cant = word => `« Pas possible ${word || "aujourd'hui"} ? »`;
/** « Plan », « Arrêter là », « Plus le temps » : s'arrêter en route. */
const STOP_HERE = "quand ton temps est écoulé, touche les trois points en haut, « Arrêter là », puis « Plus le temps » : ce que tu as fait est noté et compte.";
/** Le temps qui manque : la version courte si elle existe pour lui, avec sa durée ; sinon, comment s'arrêter en route. @param {Who} a @returns {Said} */
function temps(a) {
  const { day, brief, canShort, going, minutes } = a.c;
  if (going) return { t: `Continue dans l'ordre, sans raccourcir les repos ni changer les poids, et ${STOP_HERE}`, go: "aujourdhui" };
  if (brief) return { t: say(`Fais la version courte : l'échauffement, puis l'essentiel de ta séance, ${brief} minutes en tout. Elle compte comme ta séance du jour.`, "Elle est dans les trois points de ta séance, et tu peux encore changer d'avis avant de partir.", a.coach && !a.away && `${a.coach} verra que c'est la version courte.`), go: "courte" };
  if (day === "seance" && typeof minutes === "number" && minutes <= 25) return { t: `Ta séance d'aujourd'hui tient en ${minutes} minutes. Commence, fais les exercices dans l'ordre, et ${STOP_HERE}`, go: "aujourdhui" };
  if (canShort) return { t: say("Les jours où le temps manque, touche les trois points de ta séance, puis « Version courte » : l'échauffement, puis l'essentiel de la séance, 20 minutes maximum. Elle compte comme ta séance.", "Et si même ça, c'est trop, « Pas possible aujourd'hui ? » la met un autre jour."), go: day === "seance" ? "aujourdhui" : "seances" };
  const later = !!day && day !== "seance"; // repos, séance faite, malade : rien à commencer là
  return { t: `${later ? "Le jour de ta séance, fais" : "Commence et fais"} les exercices dans l'ordre, sans raccourcir les repos ni changer les poids. Et ${STOP_HERE} Vingt minutes valent bien mieux que rien.`, go: later ? "seances" : "aujourdhui" };
}
/** Une vraie réponse par aliment, quand la question porte sur un seul ; sinon la réponse générale. @type {[RegExp, string][]} */
const FOODS = [
  [/\bfruits?\b(?!.*\blegumes?\b)/, "Garde-les : dans un fruit entier, le sucre arrive avec des fibres et de l'eau. Deux ou trois par jour, c'est très bien. Le jus se boit vite et cale moins : un petit verre suffit. Avec un diabète, suis ce que dit ton médecin."],
  [/\bfromages?\b(?! blanc)/, "Garde-le : du calcium et des protéines. Il est juste gras et salé, alors une part par jour suffit, à peu près deux doigts. Prends celui que tu aimes vraiment. Et si ton médecin t'a dit autre chose, suis ton médecin."],
  [/\b(?:pates|riz|pain|feculents?|patates?|pommes de terre|glucides?)\b.*\b(?:soirs?|nuit|tard|diner)\b|\b(?:soirs?|diner)\b.*\b(?:pates|riz|pain|feculents?|patates?|pommes de terre|glucides?)\b/, "Non, c'est une idée reçue : un féculent ne se change pas en gras parce qu'il fait nuit. C'est l'ensemble de ta journée qui compte. Garde une portion normale, avec des légumes et des protéines."],
  [/\b(?:chocolats?|carres?)\b.*\b(?:par jour|tous les (?:jours|soirs)|chaque (?:jour|soir)|le soir|apres (?:manger|le repas|mangee?))\b/, "Oui. Un carré ou deux par jour, ça tient très bien dans ta semaine : savoure-le, sans avoir à le mériter. Aucun aliment ne fait grossir à lui seul."],
  [/\b(?:mcdo|macdo|kfc|pizzas?|burgers?|hamburgers?|kebabs?|tacos|sushis?|raclette|fondue|fast ?food)\b/, "Oui, ça passe. Un repas ne défait pas une semaine, c'est tout le reste qui compte. Prends ce qui te fait envie, et mange normalement au repas suivant, sans te punir."],
];
const WEEK = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const DAY = `(aujourd'hui|ce soir|ce matin|ce midi|cet apres-midi|maintenant|apres-demain|apres demain|demain|${WEEK.join("|")})`;
/** Un jour dit dans la question, comme l'app l'écrit : « demain » plutôt que « mardi » un lundi. @param {string|undefined} said @param {unknown} today */
const dayOf = (said, today) => {
  if (!said) return "";
  if (/^(?:aujourd'hui|ce |cet |maintenant)/.test(said)) return "aujourd'hui";
  if (said === "demain") return said;
  if (typeof today !== "string" || !/^\d{4}-\d\d-\d\d$/.test(today)) return WEEK.includes(said) ? said : "";
  const now = weekday(today) - 1, i = /^apres/.test(said) ? (now + 2) % 7 : WEEK.indexOf(said);
  return i === now ? "aujourd'hui" : i === (now + 1) % 7 ? "demain" : WEEK[i];
};
/** Ce que le coach voit en plus des séances et du questionnaire santé. @param {Who} a @returns {[string[], string[]]} */
const shares = a => {
  const seen = a.c.seen || {};
  /** @type {[string, string][]} */
  const all = [["forme", "ta forme du jour"], ["corps", "ton poids"], ["corps", "tes mensurations"], ["nutrition", "tes repas"], ["photos", "tes photos"]];
  if (a.c.hasHabits) all.splice(4, 0, ["nutrition", "tes habitudes"]);
  return [all.filter(([k]) => seen[k] === true).map(([, v]) => v), all.filter(([k]) => seen[k] !== true).map(([, v]) => v)];
};
const CHEAP = "œufs, lentilles, pois chiches et haricots secs, thon ou sardines en boîte, fromage blanc en grand pot. Lentilles et riz, omelette et pommes de terre, pâtes au thon et légumes surgelés : ça cale, et ça ne coûte presque rien.";
const MED = "Je ne donne pas d'avis médical";
const UNITS = ["un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"];
/** Le premier nombre de kilos dit, ou 0. @param {string} s */
const kilosIn = s => {
  const m = /\b(\d+)(?:[ ,.]\d+)? ?(?:kg|kilos?|k)\b/.exec(s), w = new RegExp(`\\b(${UNITS.join("|")}|quinze|vingt|trente) (?:kg|kilos?)\\b`).exec(s);
  return m ? Number(m[1]) : w ? UNITS.indexOf(w[1]) + 1 || 15 : 0;
};
/** « 6 cafés », « six petits cafés » : combien, ou 0 ; « à 6 h, café à 6 h 30 » n'en compte aucun. @param {string} s */
const coffees = s => { const m = new RegExp(`\\b(\\d+|${UNITS.join("|")}) (?:(?:petits?|grands?|gros|bons?|tasses? de|verres? de) )?cafes?\\b`).exec(s); return m ? Number(m[1]) || UNITS.indexOf(m[1]) + 1 : 0; };
/** Les protéines d'un aliment nommé, d'après la table de l'app, ou null. @param {string} s @returns {{ name: string, g: number, portion: string, own: string }|null} */
const foodProtein = s => {
  if (!/\b(?:combien|c'est (?:des|une|bien|plein)|y a(?: t il)?|apporte\w*|contien\w*|riche)\b/.test(s)) return null;
  const m = parseMeal(s.replace(/\bproteines?\b|\b(?:combien|c'est|est-ce que?|il y a|dans|des|de|en|apporte\w*|contien\w*|riche|t il|par jour|avant|que|ca|devienne|genant|et)\b/g, " "));
  const one = m && m.items.length === 1 && !m.unknown.length ? m.items[0] : null;
  return m && one && one.protein >= 1 ? { name: one.unit === "portion" ? one.name : m.label, g: one.protein, portion: one.unit === "portion" ? ` pour ${num(one.g, 0)} g` : "", own: one.text } : null;
};
/** « si je me couche à 8 h » : l'heure du dernier café, huit heures plus tôt. @param {string} s */
const bedtime = s => {
  const m = /\bcouche\w* (?:a|vers) (\d+) ?h/.exec(s), h = m && Number(m[1]) < 24 ? (Number(m[1]) + 16) % 24 : -1;
  return h < 0 ? "" : ` : si tu te couches à ${m ? m[1] : ""} h, vers ${h === 0 ? "minuit" : `${h} h`}`;
};
/** « J'ai pris un kilo depuis hier » : d'un jour à l'autre, c'est de l'eau, pas « la vie change ». */
const SINCE_DAYS = /\bdepuis (?:hier|avant[- ]hier|ce matin|(?:deux|trois|quatre|cinq|six|[2-6]) jours?|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)|[lc]e week[- ]?end)\b/;
/** Un numéro ne se coupe pas en fin de ligne. */
const TEL = "0 980 980 930".replace(/ /g, "\u00a0");

/** Les réponses, par sujet. @type {Record<string, (a: Who) => Said>} */
const SAY = {
  /* ——— Un mot seul ——— */
  salut: a => ({ t: say("Bonjour ! Pose-moi une question sur ta séance, tes repas ou l'app : je réponds tout de suite.", a.coach && `Pour parler à ${a.coach}, c'est dans l'onglet « Messages », en bas.`), go: a.coach ? "fil" : undefined }),
  merci: a => ({ t: `${/\b(?:merci|mrc|thanks|thx)\b/.test(a.s) ? "Avec plaisir." : "Parfait."} Je suis là si tu as une autre question.` }),
  cava: () => ({ t: "Je suis un assistant automatique, donc toujours en forme. Et toi ? Si quelque chose ne va pas, une douleur ou une grosse fatigue, note-le dans ta forme du jour : ta séance s'adapte.", go: "forme" }),
  quitues: a => ({ t: a.coach
    ? say(`Je suis l'assistant de l'app, pas ${a.coach} : mes réponses sont automatiques ou écrites par une IA, et c'est indiqué à chaque fois.`, !a.away && `${a.coach} ne voit pas cet échange, sauf si tu le lui transmets.`, "Pour lui parler directement, écris-lui.")
    : "Je suis l'assistant de l'app, pas une personne : mes réponses sont automatiques ou écrites par une IA, et c'est indiqué à chaque fois.", go: a.coach ? "fil" : undefined }),

  /* ——— L'app ——— */
  prive: a => {
    // « Tu vas le dire à Léa ? », « ça reste entre nous ? » : la réponse d'abord.
    if (a.coach && !a.away && /\btu\b.*\bcoach\b|\bentre nous\b|\bici\b|\bavec toi\b|\bce que j'ecris\b/.test(a.s)) return { t: `${/\btu\b/.test(a.s) ? "Non, je ne lui dis rien" : "Oui, c'est privé"} : ${a.coach} ne voit pas ce qu'on se dit ici, sauf si tu décides de le lui transmettre. ${a.coach} voit en revanche tes séances, ton questionnaire santé, et ce que tu as choisi de partager.`, go: "partage" };
    if (!a.coach) return { t: "Personne d'autre que toi : tes données restent sur ce téléphone, sans compte. Seul ce que tu demandes à l'IA (une question, une dictée) passe par Internet.", go: "donnees" };
    const [seen, kept] = shares(a);
    return { t: a.away ? `Dans cette démo, rien ne part de ce téléphone : ${a.coach} n'en reçoit rien. Dans Moi, tu vois ce que tu as choisi de partager.`
      : say(`${a.coach} voit toujours tes séances et ton questionnaire santé, pour adapter ton programme.`, seen.length > 0 && `Tu partages aussi ${joinFr(seen)}.`,
        kept.length > 0 && `${cap(joinFr(kept))} ${kept.length < 2 && !/^tes /.test(kept[0]) ? "reste privé" : "restent privé"}${/ton poids|tes repas/.test(kept.join(" ")) ? "" : "e"}${kept.length < 2 && !/^tes /.test(kept[0]) ? "" : "s"}.`, "Tes questions ici sont privées aussi. Tu changes tout ça quand tu veux."), go: "partage" };
  },
  contacter: a => (!a.coach ? { t: "Ici, c'est ton espace sans coach : il n'y a personne à qui écrire. Si un coach t'envoie un lien d'invitation, ouvre-le sur ce téléphone : les messages se feront dans l'app." }
    : a.away ? { t: `Dans cette démo, rien ne part de ce téléphone : appelle ${a.coach} ou envoie-lui un SMS. L'app t'ouvre WhatsApp ou tes SMS avec le message déjà écrit.`, go: "fil" }
    // « Dis-lui que… » : une phrase est déjà là, il reste à la transmettre d'un toucher.
    : /\b(?:dis|dites|demande|transmets|redis|passe|previens)(?:[- ]lui| coach| a coach)\b/.test(a.s) ? { t: say(`Je n'écris pas à ta place, mais ta phrase est déjà prête : transmets-la à ${a.coach} d'ici, d'un toucher, ou copie-la dans « Messages ».`, typeof a.c.reply === "string" && a.c.reply && `${a.coach} répond ${a.c.reply}.`), go: "fil", toCoach: true }
    : /\brepon\w* (?:pas|jamais|plus|toujours pas)\b|\b(?:pas|jamais|rien) (?:encore |toujours )?repondu\b|\battends\b|\b(?:pas de|aucune) (?:reponse|nouvelles)\b|\btoujours (?:rien|pas)\b|\brien recu\b|\bpourquoi\b/.test(a.s) ? { t: say(typeof a.c.reply === "string" && a.c.reply ? `${a.coach} répond ${a.c.reply}. Passé ce délai, relance d'un message, dans « Messages » : ça arrive d'en rater un.` : `Relance ${a.coach} d'un message, dans « Messages » : ça arrive d'en rater un.`, "Pour un problème de santé, n'attends pas sa réponse : appelle ton médecin, ou le 15 si c'est grave."), go: "fil" }
    : /\brepond\w* (?:la nuit|le soir|le week-?end|le dimanche|en journee|la journee|a quelle heure|quand)\b/.test(a.s) && typeof a.c.reply === "string" && a.c.reply ? { t: `${a.coach} répond ${a.c.reply}. Écris quand ça t'arrange, même la nuit : ton message l'attendra dans « Messages ».`, go: "fil" }
    : { t: say(`Écris dans l'onglet « Messages », en bas : un message, une photo ou une note vocale.`, typeof a.c.reply === "string" && a.c.reply && `${a.coach} répond ${a.c.reply}.`, "Tu peux aussi transmettre ta question d'ici, d'un toucher."), go: "fil" }),
  parler: a => ({ t: say(!a.coach ? "Ici, c'est ton espace sans coach, et moi un assistant automatique." : a.away ? `Pour ton entraînement, appelle ${a.coach} ou envoie-lui un SMS.` : `Pour ton entraînement, écris à ${a.coach} : c'est une vraie personne, et c'est son rôle.`,
    "Et si tu traverses un moment difficile, parles-en à un proche ou à ton médecin ; le 3114 répond jour et nuit, gratuitement."), go: a.coach ? "fil" : undefined }),
  arreter: a => (!a.coach ? { t: "Tu es déjà en solo : il n'y a pas de suivi à arrêter. Pour tout effacer de ce téléphone, va dans Moi, « Mes données », puis « Effacer mes données ».", go: "donnees" }
    : { t: `C'est toi qui décides. Dans Moi, touche ton nom, puis « Arrêter mon suivi avec ${a.coach} » : tu gardes ton programme et tout ton historique, et tu continues en solo. Pour un tarif ou un engagement, vois ça directement avec ${a.coach}.`, go: "suivi" }),
  donnees: a => ({ t: say(/\bsi je (?:pars|quitte|arrete|m'en vais)\b/.test(a.all) ? "Rien ne s'efface dans ton dos, et rien n'est retenu : ton suivi est sur ce téléphone, il reste à toi." : /\b(?:excel|tableau|tableur|csv)\b/.test(a.all) && "Pas de tableau Excel, mais tu peux tout récupérer.",
    "Dans Moi, « Mes données », « Exporter mes données » te donne tout ton suivi dans un document à lire ou à imprimer.", /\b(?:excel|tableau|tableur|csv|fichier)\b/.test(a.all) && "« Exporter vers une autre app » fait un fichier technique (JSON), pour un logiciel.", a.c.shared ? `« Effacer mes données » remet cette démo à zéro, l'espace ${deNom(a.coach)} compris.` : "« Effacer mes données » vide ce téléphone, pour de bon.",
    a.coach && !a.away && !a.c.shared && `${a.coach} garde son dossier de ton suivi : tu peux lui demander de l'effacer.`), go: "donnees" }),
  sauvegarde: a => ({ t: !a.coach || a.away ? "Tes données sont sur ce téléphone et nulle part ailleurs. Avant d'en changer : Moi, « Créer une sauvegarde », et envoie-toi le fichier. Sur le nouveau, « Restaurer une sauvegarde » ramène tout."
    : "Dans cette démo, ton suivi est rangé sur cet appareil et ne passe pas tout seul sur un autre. Tu peux en garder une copie à lire : Moi, « Exporter mes données ».", go: "donnees" }),
  appareil: a => ({ t: say(`Oui : ${APP_NAME} s'ouvre dans le navigateur, sur iPhone, Android, tablette ou ordinateur, sans rien télécharger.`, "Ton suivi reste sur l'appareil où tu le notes : garde toujours le même.", (!a.coach || a.away) && "Pour en changer : Moi, « Créer une sauvegarde ».") }),
  bug: a => ({ t: say(/\bmicro\b/.test(a.s) ? "Pour dicter, sers-toi du micro de ton clavier : touche d'abord la zone où l'on écrit, puis le micro. Rien n'apparaît ? Active la dictée dans les réglages de ton téléphone."
    : "Ferme l'app complètement, puis rouvre-la : ce que tu as noté est gardé sur ton téléphone.", /\b(?:noire?|sombre)\b/.test(a.s) && "Si c'est seulement le fond qui est sombre : Moi, « Affichage », puis le thème clair.",
    a.coach ? `Ça recommence ? Envoie à ${a.coach} une capture d'écran, avec ce que tu faisais juste avant.` : "Ça recommence ? Vérifie qu'il reste de la place sur ton téléphone et que ton navigateur est à jour.",
    /^(?:non |mais |bah |ben )*ca\b/.test(a.s) && a.coach && `Et si c'est ton programme qui ne donne rien, dis-le aussi à ${a.coach}.`), toCoach: !!a.coach }),
  langue: () => ({ t: "Pour l'instant, l'app est seulement en français. Pose-moi tes questions en français aussi, même avec des fautes : je m'y retrouve." }),
  compte: a => ({ t: say(/\bmail\b/.test(a.s) ? "Rien à changer : l'app ne connaît pas ton adresse mail. Ni compte, ni mot de passe : tes données sont là, sur ce téléphone." : "Ni compte, ni mot de passe : tu ouvres l'app, et tes données sont là, sur ce téléphone.", a.coach && `C'est le lien d'invitation ${deNom(a.coach)} qui te relie à ton suivi.`) }),
  // Une notification est arrivée, ou le téléphone demande de les autoriser : l'app n'en envoie aucune, le dire d'abord.
  rappel: a => (/\bautoris\w*\b/.test(a.s) ? { t: `Comme tu veux : ${APP_NAME} n'envoie ni rappel ni notification pour l'instant, ça ne change rien ici. Si c'est une autre app qui demande, son nom est écrit sur le message.` }
    : /\b(?:sonn\w*|reveill\w*|coup(?:e|er)|cach\w*|enlev\w*|desactiv\w*|tombe|recu\w*|arrive\w*(?! pas)|stopp?\w*|gueule|marre|saoule\w*|arrete\w*|trop de|tes notif\w*)\b/.test(a.s) ? { t: `Ça ne vient pas d'ici : ${APP_NAME} n'envoie ni rappel ni notification. C'est une autre app, ou une alarme de ton téléphone. Appuie longuement dessus quand elle s'affiche : son nom est écrit, et tu peux la couper de là.` }
    : { t: say("Pas encore : l'app n'envoie ni rappel ni notification. Mets une alarme sur ton téléphone, à l'heure qui t'arrange, les jours de séance.", nextLine(a)), go: "seances" }),
  texte: a => (/\b(?:sombre|eclaire\w*|eblou\w*|lumineux|mode nuit)\b/.test(a.s) ? { t: "Dans Moi, sous « Affichage », choisis le thème sombre : l'écran éclaire beaucoup moins. Baisse aussi la luminosité de ton téléphone. « Auto » suit le réglage de ton téléphone, jour et nuit.", go: "affichage" } : /\bcouleurs?\b/.test(a.s) ? { t: a.coach ? `Les couleurs de l'app sont celles ${deNom(a.coach)}. Toi, tu choisis le thème, clair ou sombre, et la taille du texte : Moi, « Affichage ».` : "Dans Moi, sous « Affichage », choisis ta couleur, et le thème, clair ou sombre.", go: "affichage" } : { t: "Dans Moi, sous « Affichage », choisis la taille du texte (Normale, Grande ou Très grande) et le thème, clair ou sombre.", go: "affichage" }),
  installer: a => (a.c.installed ? { t: `C'est déjà fait : tu ouvres ${APP_NAME} depuis ton écran d'accueil. L'app se met à jour toute seule, tu n'as rien à télécharger.` } : { t: `Pas besoin de l'App Store : mets ${APP_NAME} sur ton écran d'accueil, et l'app s'ouvre comme les autres, même sans internet. Dans Moi, « Aide », « Garder ${APP_NAME} sous la main » t'explique les gestes.`, go: "installer" }),
  horsligne: () => ({ t: "Oui, l'app marche sans internet : ta séance, tes notes et ton historique sont sur ton téléphone. Seules les réponses écrites par l'IA et les vidéos ont besoin d'une connexion." }),
  dicter: a => ({ t: say(!/\b(?:c'est quoi|sert|comment|ou)\b/.test(a.s) && "Oui.", "Touche « Dis-moi ce que tu as fait » sur « Aujourd'hui », puis le micro de ton clavier. Par exemple : « Squat 3 fois 10 à 20 kilos, dormi 7 heures ». Tu vérifies tout avant que ce soit noté."), go: "dicter" }),
  photos: a => ({ t: say("Dans Progrès, sous « Photos », touche « Ajouter une photo ». Même pose, même lumière, toutes les deux ou trois semaines : la comparaison parle d'elle-même.", !a.coach ? "Personne d'autre que toi ne les voit."
    : a.away ? "Elles restent sur ce téléphone." : a.c.seen && a.c.seen.photos === true ? `${a.coach} peut les voir : tu peux changer ça quand tu veux.` : `${a.coach} ne les voit pas, sauf si tu décides de les partager.`), go: "photos" }),
  montre: () => ({ t: "Pas encore : l'app ne se relie ni à une montre, ni à une balance connectée, ni à une autre app. Écris ou dicte ce que tu as fait, ça suffit : « marché 40 minutes », par exemple.", go: "dicter" }),
  habitudes: a => (a.c.canHabits ? { t: "Dans Moi, « Mes habitudes » : tu choisis ce que tu veux cocher chaque jour, comme boire, marcher ou dormir assez. Deux ou trois suffisent pour commencer.", go: "habitudes" }
    : { t: `C'est ${a.coach} qui choisit tes habitudes : dis-lui ce que tu voudrais changer.${a.c.hasHabits ? " Sur « Aujourd'hui », tu les coches d'un toucher." : ""}`, toCoach: true }),
  bilan: a => (/\b(?:oblige\w*|obligatoires?|sauter|saute|rater|zapper|pas envie)\b/.test(a.s) ? { t: say("Non, et en sauter un n'est pas grave. Mais c'est ce qui aide le mieux à régler la suite : deux minutes, quatre réglages à toucher du doigt, et le reste est facultatif.", a.coach && !a.away && `${a.coach} le lit, et s'en sert pour ajuster ton programme.`), go: "bilan" }
    : { t: say("Une fois par semaine, l'app te pose quelques questions, en deux minutes : ton énergie, ta faim, ton stress, ton sommeil, et ce qui a marché ou coincé.", a.coach && !a.away ? `${a.coach} s'en sert pour ajuster la suite.` : "Ça aide à ajuster la suite.", "Il n'y a pas de mauvaise réponse."), go: "bilan" }),
  prix: a => (a.coach ? { t: `L'app ne te demande aucun paiement. Pour le tarif de ton suivi, une facture ou un remboursement, vois ça directement avec ${a.coach}.`, toCoach: true }
    : { t: "L'app ne te demande aucun paiement, et aucune carte bancaire." }),
  profil: a => (a.coach && /\b(?:prenom|nom|photo)\b/.test(a.s) ? { t: `C'est ${a.coach} qui tient ta fiche : dis-lui le prénom et le nom à y mettre.`, toCoach: true }
    : a.coach && /\b(?:age|naissance|sexe|homme|femme|garcon|fille)\b/.test(a.s) ? { t: `C'est ${a.coach} qui tient ta fiche : dis-lui ce qu'il faut y écrire. Ton année de naissance et ton sexe servent seulement à calculer un repère pour tes repas.`, toCoach: true }
    : a.coach ? { t: `Ton objectif et ton niveau, c'est ${a.coach} qui les tient à jour : dis-lui ce qui a changé, ton programme suivra.`, toCoach: true }
    : /\b(?:age|naissance|sexe|homme|femme|garcon|fille)\b/.test(a.s) ? { t: "Dans Moi, « Mon profil » : ton année de naissance et ton sexe s'y changent quand le suivi des repas est en calories ou en macros. Ils servent seulement à calculer un repère.", go: "profil" }
    : { t: "Dans Moi, « Mon profil » : ton prénom, ton niveau, ton objectif et le suivi de tes repas se changent là.", go: "profil" }),
  donnetaille: a => {
    // « Ma taille » sans plus : peut-être son tour de taille. Pas quand se mesurer est déconseillé (`careful`).
    const waist = /\btaille\b/.test(a.s) && !/\b(?:cm|centimetres?|metres?|hauteur|debout)\b/.test(a.s) && !a.careful ? "Ton tour de taille, lui, se note dans Progrès, « Poids et photos »." : "", kilos = /\bmon poids\b/.test(a.s) && !a.careful ? "Ton poids : sur « Aujourd'hui », « Mon poids »." : "";
    return a.coach ? { t: say(`Ta taille debout, en centimètres : dis-la à ${a.coach}, qui la note sur ta fiche. Elle sert seulement à calculer un repère pour tes repas.`, waist, kilos), toCoach: true, ...(waist ? { go: "mesures" } : {}) }
      : { t: say("Ta taille debout, en centimètres, se note dans Moi, « Mon profil », quand le suivi des repas est en calories ou en macros. Elle sert seulement à calculer un repère.", waist, kilos), go: "profil" };
  },
  oubli: () => ({ t: "Rien n'est perdu. Dans Séances, touche « Noter ou corriger un jour passé » : tu choisis le jour, jusqu'à sept jours en arrière, puis ce que tu as fait.", go: "seances" }),
  corriger: a => (!a.careful && /\b(?:mensurations?|mes mesures|mesures?|tours? de)\b/.test(a.s) ? { t: "Dans Progrès, sous « Mensurations », touche « Noter », choisis le même jour en haut de la feuille et écris le bon chiffre : il remplace l'ancien. Tu peux revenir jusqu'à sept jours en arrière.", go: "mesures" }
    : /\bpoids (?:du|de la|de l'|de mon|de ma) (?:bebe|petite?|fils|fille|chat|chien|mari|femme)\b|\ba la place du mien\b|\b(?:kilos?|kg)\b.*\b(?:ma|la) fiche\b|\b(?:ma|la) fiche\b.*\b(?:kilos?|kg)\b/.test(a.s) ? { t: `Ça arrive souvent, et ça se change en deux gestes. ${fixWeigh(a).t}`, go: fixWeigh(a).go }
    // « Terminer » touché trop tôt : ce qui manque se note encore, exercice par exercice.
    : /\btermin\w*\b/.test(a.s) && /\b(?:expres|erreur|vouloir|trop (?:vite|tot))\b/.test(a.s) ? { t: "Rien n'est perdu, ce que tu as fait est gardé. Dans Séances, ouvre cette séance : sous chaque exercice pas encore noté, « Je l'ai fait aussi » l'ajoute, et une série se corrige d'un toucher. Finis tranquillement, et note au fur et à mesure.", go: "seances" }
    // Une séance de trop (un enfant a joué avec le téléphone).
    : /\b(?:valide|note|coche|lance|fait)\w* (?:\w+ ){0,3}seances?\b/.test(a.s) ? { t: "Oui. Dans Séances, ouvre la séance de trop. Notée après coup, elle s'enlève en bas, avec « Retirer cette séance ». Sinon, touche chaque série, puis « Supprimer ». Juste après une erreur, « Annuler » s'affiche aussi quelques secondes.", go: "seances" }
    : /\bpoids\b/.test(a.s) && !/\b(?:mon poids|pesees?|pese\w*|balance)\b/.test(a.s) ? { t: `Oui. Le poids d'un exercice : touche la série, pendant la séance ou plus tard dans Séances, sous « Historique ». Ton poids sur la balance : ${fixWeigh(a).s}. Jusqu'à sept jours en arrière.`, go: "seances" }
    : /\b(?:pesees?|pese\w*|poids|balance)\b/.test(a.s) && !/\b(?:series?|seance|haltere|barre|exercice)\b/.test(a.s) ? { t: `Oui. ${fixWeigh(a).t}`, go: fixWeigh(a).go }
    : /\b(?:repas|mange\w*|aliment\w*|dejeuner|diner)\b/.test(a.s) ? { t: "Oui. Dans l'onglet « Nutrition », touche le repas : change une portion, ajoute ou retire un aliment. Pour un autre jour, touche-le d'abord dans la semaine, en haut.", go: a.c.food ? "repas" : undefined }
    : /\b(?:douleurs?|sommeil|forme|energie|dormi)\b/.test(a.all) ? { t: "Oui. Ouvre ta forme du jour : tout ce que tu y as mis se change, et une douleur notée par erreur se retire.", go: "forme" }
    : /\brecords?\b/.test(a.s) ? { t: "Oui. Dans Séances, sous « Historique », ouvre la séance de ce jour-là, touche la série et change le chiffre : ton record se recalcule tout seul. C'est possible jusqu'à sept jours en arrière.", go: "seances" }
    : { t: `Oui, tout se corrige, jusqu'à sept jours en arrière. Une série : touche-la, pendant la séance ou plus tard dans Séances, sous « Historique ». Une pesée : ${fixWeigh(a).s}. Un repas ou ta forme : sur « Aujourd'hui ». Juste après avoir noté, « Annuler » s'affiche aussi.`, go: "seances" }),
  jours: a => {
    const one = ahead(a)[0], once = `Pour décaler une seule séance, touche-la dans Séances, puis ${cant(one ? one.word : "")}.`;
    return a.c.schedule === "souple" ? { t: "Ton programme n'a pas de jours fixes : fais tes séances les jours qui t'arrangent, elles se suivent dans l'ordre. Laisse si possible un jour de repos entre deux.", go: "seances" }
      : a.coach ? { t: say(`C'est ${a.coach} qui règle les jours de ton programme : dis-lui ceux qui t'arrangent.`, one && once), toCoach: true, go: "seances" }
      : { t: `${once} Pour changer de rythme pour de bon, choisis un autre programme : Moi, « Changer de programme ».`, go: "seances" };
  },
  deplacer: a => {
    if (a.c.schedule === "souple") return { t: "Oui, quand tu veux : ton programme n'a pas de jours fixes. Fais ta séance à la prochaine occasion, elles se suivent dans l'ordre. Évite seulement d'en faire deux le même jour.", go: "seances" };
    const list = ahead(a), said = dayOf((new RegExp(`\\b(?:de|du|celle de) ${DAY}\\b`).exec(a.s) || new RegExp(`\\b(?:rendez-vous|rdv|partiel|examen|reunion|ferme\\w*|absente?|en voyage|travaille|garde|bapteme|mariage)\\b(?: (?!a |au |pour |vers )\\S+){0,5} ${DAY}\\b`).exec(a.s)
      || (/\b(?:pas|plus|empeche\w*|indisponible|annul\w*)\b/.test(a.s) && new RegExp(`\\b${DAY}\\b`).exec(a.s)) || [])[1], a.c.today);
    const yes = /\b(?:peux|peut|puis-je|possible|est-ce|droit|pourrais)\b/.test(a.s) ? "Oui. " : "";
    if (a.c.day === "seance" && /\b(?:a|au|pour|vers) (?:ce soir|tout a l'heure|cet apres-midi|ce midi)\b/.test(a.s)) return { t: "Rien à changer : ta séance t'attend sur « Aujourd'hui », à l'heure que tu veux. Elle reste celle d'aujourd'hui jusqu'à 4 h du matin.", go: "aujourdhui" };
    const hit = said ? list.find(x => x.word === said || x.word === `${said} prochain`) : list[0], word = hit ? hit.word : "";
    if (!list.length && a.c.day === "pause") return { t: "Ton suivi est en pause : aucune séance n'est prévue, tu n'as rien à déplacer. À la reprise, chacune se décale d'un toucher.", go: "seances" };
    if (!list.length && a.c.day === "aucun") return { t: "Pas encore de séance prévue, donc rien à déplacer. Quand elles seront là, chacune se décale d'un toucher, dans Séances.", go: "seances" };
    // « Vendredi je peux pas », et rien ce jour-là : c'est la bonne nouvelle, à dire d'abord.
    if (said && !hit && list.length) return { t: `Pas de séance prévue ${said} : tu n'as rien à déplacer. ${nextLine(a) || "Ta séance est aujourd'hui."}`, go: "seances" };
    // « Je peux faire celle de demain maintenant ? » : avancer.
    const to = dayOf((new RegExp(`\\b(?:au|a|pour|des) ${DAY}\\b`).exec(a.s) || new RegExp(`\\b(?:creux|trou|heure de libre|moment) (?:libre )?${DAY}\\b`).exec(a.s) || [])[1], a.c.today);
    const pick = to && to !== word && to !== "aujourd'hui" && !list.some(x => x.word === to || x.word === `${to} prochain`) ? `choisis ${to}` : "tu choisis un autre jour";
    if (hit && word !== "aujourd'hui" && (!to || to === "aujourd'hui") && /\b(?:avanc\w*|en avance|plus tot|aujourd'hui|maintenant|ce soir|ce matin)\b/.test(a.s) && !/\bpas\b/.test(a.s)) return { t: `${yes}Dans Séances, touche ta séance (${hit.name}), puis « Faire cette séance aujourd'hui » : la suite s'organise toute seule.`, go: "seances" };
    if (hit && hit.move === "ask" && a.coach) return { t: hit.inPerson ? `C'est un rendez-vous avec ${a.coach} : propose-lui un autre jour. Touche ${cant(word)}, le message est déjà écrit.`
      : `Aucun jour n'est libre dans les deux semaines qui viennent : demande à ${a.coach} comment faire. Touche ${cant(word)}, le message est déjà écrit.`, go: word === "aujourd'hui" ? "aujourdhui" : "seances", toCoach: true };
    return word === "aujourd'hui" ? { t: `${yes}Sur « Aujourd'hui », touche ${cant(word)} : ${pick}, et la suite s'organise toute seule.`, go: "aujourdhui" }
      : { t: `${yes}Dans Séances, touche ta séance${hit ? ` (${hit.name}, ${word})` : ""}, puis ${cant(word)} : ${pick}, et la suite s'organise toute seule.`, go: "seances" };
  },
  progres: () => ({ t: "Dans l'onglet Progrès : tes records, la courbe de chaque exercice et ta régularité. Tes séances passées sont dans Séances, sous « Historique ».", go: "progres" }),
  ouseances: a => (a.c.day === "aucun" ? (a.coach ? { t: `${a.coach} prépare ton programme : tes séances apparaîtront dans l'onglet Séances, rangées par jour.`, go: "seances" }
      : { t: "Tu n'as pas encore de programme : choisis-en un dans Moi, « Mon programme ». Tes séances seront ensuite dans l'onglet Séances.", go: "programme" })
    : { t: say("Tout est dans l'onglet Séances : ta semaine, ce qui vient, ton programme, et tes séances déjà faites sous « Historique ».", a.c.day === "pause" && "Ton suivi est en pause : rien n'est prévu avant la reprise.", !a.linked && "Une séance notée sur un autre appareil est restée là-bas."), go: "seances" }),
  noterrepas: a => (!a.c.food ? { t: a.coach ? `Ton suivi ne te demande pas de noter tes repas. Si tu aimerais le faire, parles-en à ${a.coach}.` : "Ton profil ne suit pas les repas pour l'instant. Pour commencer : Moi, « Mon profil », puis « Tes repas ».", go: a.coach ? undefined : "profil", toCoach: !!a.coach }
    : { t: say("Dans l'onglet « Nutrition » : prends ton plat en photo, ou écris-le avec tes mots, « poulet, riz, haricots verts » par exemple.", a.c.food.mode === "habitudes" || a.careful ? "Rien à peser, rien à compter." : "Une estimation suffit, l'app calcule le reste.", "Un repas oublié, ce n'est pas grave."), go: "repas" }),
  noterpoids: a => (a.careful ? { t: say("Rien ne t'oblige à te peser, et en ce moment mieux vaut ne pas s'arrêter à un chiffre.", a.coach ? `Si la question te préoccupe, parles-en à ${a.coach} ou à un professionnel de santé.` : "Si la question te préoccupe, parles-en à un professionnel de santé.") }
    : { t: `${a.c.weigh === "today" ? "Sur « Aujourd'hui », dans « Mon poids »" : a.c.weigh === "lien" ? "Dans Progrès, touche « Noter mon poids »" : "Dans Progrès, sous « Poids »"} : écris le chiffre, c'est tout. Le mieux est au réveil, à jeun, après les toilettes. C'est facultatif.`, go: a.c.weigh === "today" ? "pesee" : "poids" }),
  notercharge: () => ({ t: "Pendant la séance, chaque série affiche ses répétitions et son poids. Tu as fait ce qui est écrit : « Série faite » suffit. Autre chose ? « Modifier » d'abord, puis « Série faite ».", go: "aujourdhui" }),
  valider: () => ({ t: "Après chaque série, touche « Série faite ». Tu as fait autre chose ? « Modifier » d'abord. À la fin : « Terminer la séance », et elle est rangée dans Séances. Rien ne se perd : chaque série est gardée dès que tu la notes." }),
  partiel: a => ({ t: say("Ce que tu as fait compte, et il n'y a rien à rattraper : la suite du programme continue.", /\b(?:terminee|finie|fermee|annonce\w*|affiche\w*|marquee?)\b/.test(a.all) ? "Pour finir le reste : dans Séances, ouvre-la, et touche « Je l'ai fait aussi » sous les exercices pas encore notés." : "Ta séance est encore ouverte ? Les trois points, puis « Arrêter là », et elle est rangée comme ça.", a.coach && `Si ça arrive souvent, dis-le à ${a.coach} : une séance plus courte vaut mieux qu'une séance jamais finie.`), go: "seances" }),
  noterforme: () => ({ t: "Dans ta forme du jour, sur « Aujourd'hui » : trois questions, ton sommeil, ton énergie et tes douleurs. Ta séance s'adapte aussitôt.", go: "forme" }),
  quitter: () => ({ t: "Oui. Tout ce que tu as noté est gardé : touche « Quitter », et reprends ta séance le jour même là où tu en étais. Pour t'arrêter avant la fin : les trois points, puis « Arrêter là ». Ce que tu as fait compte." }),
  prochaine: a => {
    const today = a.c.day === "seance" && a.c.plan && a.c.plan.name, next = ahead(a).find(x => x.word !== "aujourd'hui");
    if (today) return { t: say(`C'est aujourd'hui : ${a.c.plan.name}${isNum(a.c.minutes) ? `, environ ${num(a.c.minutes, 0)} min` : ""}.`, "Tu la commences quand tu veux dans la journée.", next && `La suivante : ${next.word}.`), go: "aujourdhui" };
    if (next) return { t: `Ta prochaine séance : ${next.name}, ${next.word}. Toute ta semaine est dans l'onglet Séances.`, go: "seances" };
    return { t: a.c.day === "pause" ? "Ton suivi est en pause : aucune séance n'est prévue avant la reprise." : a.c.day === "aucun" && a.coach ? `${a.coach} prépare ton programme : tes séances apparaîtront dans l'onglet Séances, rangées par jour.`
      : "Regarde l'onglet Séances : tes prochaines séances y sont rangées par jour.", go: "seances" };
  },
  aujourdhui: a => {
    const name = a.c.plan && a.c.plan.name, day = a.c.day;
    if (day === "seance" && name) return { t: `Aujourd'hui : ${name}${isNum(a.c.minutes) ? `, environ ${num(a.c.minutes, 0)} min` : ""}. Touche « Commencer » et laisse-toi guider : l'app te montre chaque exercice, compte tes séries et ton repos.`, go: "aujourdhui" };
    if (day === "faite") return { t: say(`C'est fait pour aujourd'hui${name ? ` : ${name} est notée` : ""}. Le reste de la journée, récupère.`, nextLine(a)), go: "aujourdhui" };
    if (day === "repos") return { t: say("Aujourd'hui, c'est repos, et ça fait partie du programme : c'est là que ton corps devient plus fort. Si tu as envie de bouger, une marche suffit.", nextLine(a)), go: "aujourdhui" };
    if (day === "malade" || day === "arret") return { t: "Aujourd'hui, repos : prends soin de toi. L'onglet « Aujourd'hui » te demande comment tu vas et te dit quand reprendre.", go: "aujourdhui" };
    if (day === "pause") return { t: "Ton suivi est en pause : rien n'est prévu aujourd'hui. Bouge si tu en as envie, une marche suffit." };
    if (day === "aucun") return a.coach ? { t: `${a.coach} prépare ton programme : ta première séance apparaîtra ici, sur « Aujourd'hui ». En attendant, une marche suffit.`, go: "aujourdhui" }
      : { t: "Tu n'as pas encore de programme : choisis-en un dans Moi, « Mon programme ». Il y en a pour débuter en douceur, sans matériel.", go: "programme" };
    return { t: "Regarde l'onglet « Aujourd'hui » : il te dit quoi faire maintenant, séance ou repos.", go: "aujourdhui" };
  },
  change: a => (/\bpas (?:ete )?(?:change\w*|allege\w*|adapte\w*|bouge\w*)\b/.test(a.s) && !(typeof a.c.why === "string" && a.c.why) ? { t: say(`Elle s'allège quand tu notes à la fois « Mal dormi » et une énergie « Basse » dans ta forme du jour, ${a.c.cycle ? "une douleur, ou une journée difficile dans « Mon cycle »" : "ou une douleur"}.`, "Sinon, c'est toi qui choisis : moins lourd, une série de moins, ou les trois points, puis « Arrêter là » quand ça suffit. Tout compte.", a.coach && `Si ça dure, dis-le à ${a.coach}.`), go: "forme", toCoach: !!a.coach }
    : typeof a.c.why === "string" && a.c.why ? { t: say("L'app a adapté ta séance d'aujourd'hui.", a.c.why, a.coach && `Un doute ? Demande à ${a.coach}.`), go: "aujourdhui" }
    : { t: say(`L'app adapte une séance après une mauvaise nuit, une douleur, ${a.c.cycle ? "une journée difficile de ton cycle, " : ""}une coupure, ou pendant une semaine plus légère prévue au programme. La raison est alors écrite sur « Aujourd'hui », au-dessus de « Commencer ».`, a.coach && `${a.coach} peut aussi l'avoir changée : demande-lui.`), go: "aujourdhui", toCoach: !!a.coach }),

  /* ——— La santé, sans signe : jamais un avis ——— */
  maladie: a => ({ t: say(`${MED} : demande à ton médecin ce que tu peux faire et ce qu'il vaut mieux éviter. Note-le dans Moi, sous Santé : l'app en tient compte.`, a.coach && `Dis-le aussi à ${a.coach}, pour adapter tes séances.`), care: true, health: true, toCoach: !!a.coach }),
  medicmince: a => ({ t: say("Un médicament pour maigrir se décide avec un médecin, jamais sur internet : certains effets sont graves. Si tu en prends déjà un, dis-le à ton médecin avant de forcer sur le sport.", a.coach && `Tu peux aussi en parler à ${a.coach}.`), care: true }),
  malade: a => ({ t: say("Repose-toi : une séance de moins ne change rien, et forcer en étant malade fait durer.", a.c.day === "malade" ? "Ta journée est déjà au repos." : "Dans ta forme du jour, touche « Je suis malade aujourd'hui » : ta journée passe au repos.",
    "Avec de la fièvre, pas de sport tant qu'elle n'est pas passée. Si ça dure ou si ça s'aggrave, vois un médecin."), care: true, go: a.c.day === "malade" ? "aujourdhui" : "forme" }),
  regles: a => (a.expecting ? { t: "Enceinte, on n'a pas ses règles : si tu saignes, même un peu, appelle ta maternité ou ta sage-femme tout de suite. Le reste du temps, bouge doucement et suis l'avis de ton professionnel de santé.", care: true }
    : a.c.newborn ? { t: "Après un accouchement, les règles reviennent à leur rythme. Attends l'accord de ta sage-femme ou de ton médecin pour reprendre le sport. Si tu saignes beaucoup, ou de plus en plus, appelle ta maternité.", care: true }
    : { t: say("Tu peux t'entraîner pendant tes règles si tu en as envie, faire plus léger ou te reposer : écoute-toi.", a.c.cycle && `Dans « Mon cycle », dis comment tu te sens : ta séance du jour s'adapte tout de suite${a.coach ? ` ; ${a.coach} n'en voit rien, sauf si tu le décides` : ""}.`,
    "Si elles sont très douloureuses, très abondantes ou s'arrêtent plusieurs mois, parles-en à un professionnel de santé."), care: true, go: a.c.cycle ? "cycle" : undefined }),

  /* ——— La séance ——— */
  jourrepos: a => (a.expecting || a.wait ? { t: "La marche tranquille convient presque toujours. Pour le reste, demande d'abord à un professionnel de santé ce que tu peux faire en ce moment." }
    : { t: say("Oui, si ça reste tranquille : marche, vélo, natation, étirements. Garde de l'énergie pour ta prochaine séance, et prends au moins un jour sans rien par semaine.", a.coach && `Si c'est un sport intense, dis-le à ${a.coach}.`) }),
  entreseances: a => (/\b(?:de suite|d'affilee?s?|consecutifs|a la suite)\b/.test(a.s) ? { t: say("De temps en temps, ça passe, surtout si les deux séances ne font pas travailler les mêmes muscles. Mais une pause d'un jour entre deux vaut mieux : c'est là que ton corps devient plus fort.", a.c.schedule === "souple" || !a.c.program ? "Trois jours de suite, évite." : "Ton programme place déjà tes jours de repos : suis-le, et tu n'as rien à calculer."), go: "seances" }
    : { t: say(a.c.schedule === "souple" || !a.c.program ? "Laisse un jour de repos entre deux séances qui font travailler les mêmes muscles." : "Tes jours de repos sont déjà placés dans ton programme : tu n'as rien à calculer.", "C'est pendant le repos que ton corps devient plus fort. Marcher ces jours-là, c'est très bien.") }),
  deuxseances: a => (/\bprogrammes?\b/.test(a.s) && !/\bseances?\b/.test(a.s) ? { t: say("Pas les deux en même temps : tes muscles auraient deux fois plus de travail et moins de repos, et tu ne saurais plus ce qui marche.", a.coach ? `Montre-le à ${a.coach} : si un exercice te plaît, il peut entrer dans ton programme.` : "Choisis-en un, et tiens-le au moins six semaines avant d'en juger."), toCoach: true }
    : !a.wait && !a.expecting && /\b(?:truc|trucs|quelque chose|exercices?|exos?|series?|abdos|la peche|en forme)\b/.test(a.s) ? { t: say("Oui, mais un petit plus, pas une deuxième séance : dix minutes de marche rapide, un peu de gainage ou des étirements. Garde le reste de ton énergie pour la prochaine, c'est là qu'elle paie.", a.coach && `Tu te sens comme ça à chaque fois ? Dis-le à ${a.coach} : ton programme peut monter.`), toCoach: true }
    : { t: say("Mieux vaut éviter : c'est entre deux séances que ton corps devient plus fort, et en faire trop fatigue plus que ça ne fait progresser.", isNum(a.c.perWeek) && a.c.perWeek > 0 && `Ton programme en prévoit ${num(a.c.perWeek, 0)} par semaine, c'est ce qu'il faut.`,
    "Les autres jours, marche ou étire-toi si tu en as envie.", a.coach && `Tu veux en faire plus ? Demande à ${a.coach}.`) }),
  combienseances: a => (/\b(?:c'est trop|trop de seances|moins de seances)\b/.test(a.s) ? { t: say("Alors fais-en moins : deux séances tenues chaque semaine valent mieux que cinq qui te découragent.", a.coach ? `Dis à ${a.coach} combien tu peux en faire pour de vrai : ton programme suivra.` : "Choisis un programme plus léger dans Moi, « Mon programme »."), go: a.coach ? undefined : "programme", toCoach: true }
    : { t: say(isNum(a.c.perWeek) && a.c.perWeek > 0 ? `Ton programme en prévoit ${num(a.c.perWeek, 0)} par semaine.` : "Deux ou trois par semaine suffisent largement pour commencer.", "Le plus important, c'est de tenir : deux séances chaque semaine font mieux que cinq une semaine sur deux."), go: "seances" }),
  pasgrave: a => ({ t: `Non, ce n'est pas grave : une séance de moins ne change rien à tes progrès. ${a.missed.replace(/^Pas de souci\. /, "")}`, go: "aujourdhui" }),
  duree: a => ({ t: say(a.c.day === "seance" && isNum(a.c.minutes) ? `Celle d'aujourd'hui dure environ ${num(a.c.minutes, 0)} min, repos compris.` : "Le plus souvent entre 30 et 60 minutes, repos compris : la durée de chaque séance est écrite à côté d'elle, dans Séances.", "Prends ton temps les premières fois, c'est plus long quand on découvre."), go: "seances" }),
  temps: a => temps(a),
  introuvable: a => ({ t: say("Touche « Comment faire ? » sous le nom de l'exercice : le dessin te montre à quoi ça ressemble. Pour l'endroit, demande à l'accueil ou à quelqu'un qui s'entraîne : tout le monde l'a fait un jour.", "Vraiment introuvable ? « Remplacer », puis « Pas le matériel », te propose autre chose."), go: a.c.day === "seance" ? "aujourdhui" : undefined }),
  machine: a => ({ t: say("Regarde d'abord l'étiquette collée sur l'appareil : le dessin montre la position et les réglages. Mets le plus petit poids, fais deux ou trois répétitions, et ajuste le siège si ça coince.", "Un doute ? Demande à l'accueil de la salle, c'est leur métier.", a.coach && `Tu peux aussi envoyer une photo de l'appareil à ${a.coach}.`) }),
  comparaison: a => ({ t: say("Les deux font progresser. Une machine guide le mouvement : c'est rassurant pour débuter. Les haltères et la barre demandent plus d'équilibre et font travailler plus de muscles à la fois.", a.coach ? `Suis ce que ${a.coach} a prévu` : "Suis ce que ton programme prévoit", "; pendant la séance, « Remplacer » propose autre chose si un exercice te bloque.") }),
  respirer: a => (/\bventre\b/.test(a.s) && /\b(?:gonfl\w*|rentr\w*|serr\w*|creus\w*)\b/.test(a.s) ? { t: "Les deux, à des moments différents. Au repos, ton ventre gonfle quand tu inspires : c'est une bonne respiration. Pendant l'effort, souffle en serrant un peu le ventre, pour tenir ton dos. Si tu t'emmêles, souffle simplement quand c'est dur : le reste vient tout seul." }
    : { t: say(/\b(?:grave|a l'envers|depuis le debut|faux)\b/.test(a.all) && "Rien de grave.", "Souffle pendant l'effort, quand tu pousses, tires ou remontes, et inspire en revenant. Ne bloque pas ta respiration. Si tu t'emmêles, respire normalement : c'est déjà très bien.") }),
  etirements: a => ({ t: /\bsouple/.test(a.s) ? "Pas besoin d'être souple pour commencer. Des exercices faits doucement, aussi loin que tu peux sans avoir mal, assouplissent déjà. Si tu aimes ça, étire-toi après la séance ou un autre jour : 20 à 30 secondes par muscle."
    : "Les étirements ne sont pas obligatoires. Avant la séance, mieux vaut un échauffement qui bouge que de longs étirements. Après, ou un autre jour, étire-toi doucement si ça te fait du bien : 20 à 30 secondes par muscle, sans avoir mal." }),
  parhaltere: () => ({ t: "Avec des haltères, note le poids d'un seul : deux haltères de 8 kg, c'est 8 kg. À la barre, note le total, barre comprise : une grande barre pèse en général 20 kg, plus les disques." }),
  augmenter: a => ({ t: a.wait ? "Pour l'instant, garde des charges légères : l'app ne les fait pas monter tant que tu n'as pas l'avis d'un professionnel de santé. Tu progresseras plus vite après."
    : `L'app s'en occupe : quand tu réussis toutes tes répétitions à chaque série, sans forcer, ${a.c.raise === "coach" && a.coach ? `elle propose un peu plus à ${a.coach}, qui valide` : "elle te propose un peu plus la fois suivante"}. Note bien ce que tu fais vraiment, c'est ce qu'elle regarde. Trop dur un jour ? Garde le même poids, ce n'est pas un recul.` }),
  ordre: () => ({ t: "Garde l'ordre prévu si tu peux : les exercices qui demandent le plus passent en premier, quand tu as de l'énergie. Un appareil est pris ? Touche les trois points, « Plan de la séance », fais un autre exercice, puis reviens à celui-là." }),
  tropfacile: a => ({ t: say(`Bonne nouvelle, tu progresses. Note bien toutes tes répétitions${a.c.level === "expert" ? " et celles que tu gardes en réserve" : ", et touche « Facile » après la série"} : ${a.wait ? "ça servira quand tu pourras forcer davantage." : a.c.raise === "coach" && a.coach ? `l'app proposera d'augmenter à ${a.coach}.` : "l'app augmentera au bon moment."}`,
    !a.wait && a.coach && `Si toute la séance est trop facile, dis-le à ${a.coach}.`), toCoach: !!a.coach }),
  tropdur: a => ({ t: say("Baisse le poids ou fais moins de répétitions, et note ce que tu as fait : l'app s'ajuste. Si c'est l'exercice qui coince, touche « Remplacer », puis « Trop difficile » : elle en propose un plus facile. Ça ne dit rien de toi, ça se règle.", a.coach && `Dis-le aussi à ${a.coach}.`), toCoach: !!a.coach }),
  programme: a => (/\balleg\w*\b/.test(a.s) ? { t: say(a.coach ? `Dis à ${a.coach} combien de temps tu as ces jours-ci : ton programme peut s'alléger quelques semaines.` : "Tu peux prendre un programme plus léger dans Moi, « Mon programme », et revenir à celui-ci pendant quatre semaines.", "En attendant, fais ce que tu peux : dix minutes comptent, et une séance se décale d'un toucher."), toCoach: true, go: a.coach ? "seances" : "programme" }
    : a.coach ? { t: `C'est ${a.coach} qui prépare ton programme : dis-lui ce qui ne te plaît pas, ou ce que tu aimerais faire. Pour un seul exercice, « Remplacer » suffit, pendant la séance.`, toCoach: true }
    : { t: "Dans Moi, « Mon programme » : ton historique est gardé, et tu peux revenir à l'ancien pendant quatre semaines. Pour un seul exercice, « Remplacer » suffit, pendant la séance.", go: "programme" }),
  vacances: a => (/\b(?:souffl\w*|me repos\w*|faire plus|en profite)\b/.test(a.s) ? { t: say("Un peu des deux : garde tes séances prévues, et profite du reste pour marcher, dormir et voir du monde. En faire beaucoup plus d'un coup fatigue, sans te faire progresser plus vite.", a.coach && `Envie d'en ajouter une ? Demande à ${a.coach}.`), toCoach: true } : { t: a.coach ? `Donne tes dates à ${a.coach} : ton suivi peut être mis en pause, et tes séances reprendront à ton retour. Sur place, marcher et bouger un peu suffit.` : "Profites-en. À ton retour, reprends avec ta prochaine séance : après deux semaines sans séance, l'app allège la reprise toute seule.", toCoach: !!a.coach }),
  maison: a => ({ t: say(/\b\d+ ?m(?:2| ?carres?| ?²)(?!\w)|\bplace\b/.test(a.s) ? "Oui : la place d'un tapis suffit pour des squats, des fentes arrière, des pompes, un pont fessier ou une planche." : "Oui.", "Pendant la séance, touche « Remplacer », puis « Pas le matériel » : l'app propose un exercice faisable avec ce que tu as, ou sans rien.", a.coach ? `Si tu veux tout faire chez toi, dis-le à ${a.coach}.` : "Pour tout faire chez toi, choisis un programme qui s'y prête : Moi, « Changer de programme »."), toCoach: !!a.coach }),
  moment: () => ({ t: "Le meilleur moment, c'est celui que tu tiendras : matin, midi ou soir, les progrès sont les mêmes. Le matin, échauffe-toi un peu plus longtemps ; le soir, finis si possible une à deux heures avant de dormir." }),
  femmelourd: a => ({ t: a.wait ? "Oui, la musculation est bonne pour les muscles et les os, à tout âge. En ce moment, garde des charges légères et suis l'avis de ton professionnel de santé." : "Oui, et c'est même conseillé : la musculation renforce les muscles et les os, à tout âge. Elle ne fait pas « gonfler » : prendre beaucoup de muscle demande des années. Commence léger et monte petit à petit, l'app te guide." }),
  tropmuscle: () => ({ t: "Aucun risque de te réveiller avec trop de muscle : ça demande des années d'entraînement et de repas faits pour ça. Les premiers mois, tu gagnes surtout en force, en tonus et en aisance. Et si un jour ça va trop loin à ton goût, il suffit de lever le pied." }),
  transpirer: () => ({ t: "Transpirer sert à te rafraîchir, rien de plus : beaucoup ou presque pas, ça dépend de toi, de la chaleur et de l'effort, pas de la qualité de ta séance. Prends une serviette et bois un peu d'eau entre les séries." }),
  cardio: a => ({ t: a.wait ? "La marche tranquille convient presque toujours. Pour le reste, demande d'abord à un professionnel de santé ce que tu peux faire en ce moment."
    : /\b(?:tapis|course|courir|marche|velo|elliptique|rameur|natation|nager|corde a sauter|stepper)\b.{0,16}?\b(?:ou|vs|plutot que|contre)\b/.test(a.s) ? "Celui que tu aimes assez pour y retourner : la régularité compte bien plus que l'appareil. Le vélo, l'elliptique et la natation ménagent davantage les genoux. Deux ou trois fois vingt minutes par semaine, à une allure où tu peux encore parler."
: /\b(?:souffle|endurance)\b/.test(a.s) && !/\bcardio\b/.test(a.s) ? "Pour gagner en souffle : marche rapide, vélo ou course, deux ou trois fois par semaine, à une allure où tu peux encore parler. Commence par vingt minutes, et ajoute un peu chaque semaine. Souvent, tu souffles déjà moins en deux à quatre semaines."
    : say("Ce n'est pas obligatoire pour progresser, mais c'est bon pour le cœur et le souffle : marche rapide, vélo ou course, deux ou trois fois par semaine. Fais-le un autre jour ou après la séance, et commence doucement.", a.coach && `Si tu en ajoutes beaucoup, dis-le à ${a.coach}.`) }),
  age: a => {
    const m = /\b(\d\d) ans\b/.exec(a.s), n = m ? Number(m[1]) : 0;
    // « Protéine en poudre à 17 ans, oui ou non » : non d'abord.
    if ((a.care === "mineur" || (n > 0 && n < 18)) && /\b(?:poudres?|whey|creatine|complements?|bcaa|pre-?workout|gainer|shakers?|proteines?)\b/.test(a.s)) return { t: say("Non, pas avant 18 ans : ces produits sont déconseillés à ton âge, et tu n'en as pas besoin.", "Un œuf, un yaourt, du lait, du poisson, du poulet, des lentilles, et assez à chaque repas : ça suffit pour progresser. Un doute, demande à ton médecin.", a.coach && `Dis aussi ton âge à ${a.coach}, pour que ton programme en tienne compte.`), toCoach: !!a.coach };
    if (a.care === "mineur" || (n > 0 && n < 18) || /\btrop jeune\b/.test(a.s)) return { t: say("Oui, si c'est adapté : des charges légères, de beaux gestes, et un adulte qui t'accompagne. Pas de régime, ni de complément, à ton âge.", a.coach && `Dis ton âge à ${a.coach}, pour que ton programme en tienne compte.`), toCoach: !!a.coach };
    return { t: say(/\bmenopaus/.test(a.s) ? "À la ménopause, la musculation est une alliée : elle garde des muscles et des os solides." : "Non, il n'est jamais trop tard : on gagne en force à tout âge, même après 70 ans, et c'est bon pour les os, l'équilibre et le quotidien.",
      "Commence léger, échauffe-toi bien et laisse un jour de repos entre deux séances.", /\bmenopaus/.test(a.s) ? "Bouffées de chaleur, sommeil, douleurs : parles-en à ton médecin." : "Une maladie, un médicament, ou des années sans sport ? Vois d'abord ton médecin.") };
  },
  amie: a => ({ t: say("Bonne idée : à deux, on tient mieux. Alternez les séries, chacun avec son poids.", a.coach ? `Pour un vrai suivi, cette personne peut demander une invitation à ${a.coach}, ou ouvrir l'app sur son téléphone et commencer seule, sans coach.` : "Pour son propre suivi, cette personne ouvre l'app sur son téléphone et commence seule, sans coach.") }),
  tenue: a => (/\bserviette\b/.test(a.s) && /\b(?:oubli\w*|sans|pas (?:pris|de|ma))\b/.test(a.s) ? { t: "Non, demande à l'accueil : beaucoup de salles en prêtent ou en vendent. Sinon, pose un tee-shirt propre ou du papier sur le banc, et essuie en partant." }
    : /\bgants?\b/.test(a.s) && /\b(?:peau|ampoules?|bousille\w*|abime\w*|crevass\w*|eczema|callosites?|cornes?|seches?)\b/.test(a.s) ? { t: "Oui, là ça se justifie : des gants fins protègent une peau abîmée. Crème le soir, et gants lavés souvent. Une plaie ouverte ? Laisse-la se refermer, et choisis des exercices où tu ne serres rien." }
    : /\b(?:ceinture|sangles?|straps?|genouilleres?|magnesie|talonnettes?|maniques?|gants)\b/.test(a.s) ? { t: "Pas besoin pour débuter : ni ceinture, ni gants, ni sangles. Avec des charges légères, ton corps apprend à se tenir tout seul. Une tenue confortable, des baskets propres, une serviette et de l'eau suffisent." } : { t: "Une tenue dans laquelle tu bouges bien, des baskets propres, une serviette et une bouteille d'eau : c'est tout. Un cadenas peut servir pour le casier. Pas besoin de matériel ni de vêtements chers." }),
  risque: a => ({ t: say("Bien faite, la musculation blesse peu, moins que beaucoup de sports, et elle renforce le dos et les articulations. Ce qui te protège : commencer léger, garder un beau geste, monter petit à petit, et t'arrêter si ça fait mal.", a.careful && a.care !== "mineur" ? "En ce moment, demande d'abord l'avis d'un professionnel de santé." : "Tu as déjà mal quelque part ? Note-le dans ta forme du jour : ta séance s'adapte.") }),
  regard: a => ({ t: say("Presque tout le monde ressent ça au début, et presque personne ne te regarde : chacun est dans sa séance. Vas-y à une heure calme, en milieu de matinée ou d'après-midi, mets de la musique et suis l'app étape par étape : tu sauras toujours quoi faire. La deuxième fois est déjà plus facile.", a.coach && `Dis-le à ${a.coach}, c'est son rôle de t'aider.`) }),
  premiere: a => ({ t: say("Tu n'as rien à savoir d'avance : l'app te montre chaque exercice en dessin, te dit combien en faire et quand te reposer.", "Prends une bouteille d'eau, commence léger, et arrête un exercice s'il fait mal.", a.c.day === "seance" ? "Quand tu veux, touche « Commencer »." : ""), go: a.c.day === "seance" ? "aujourdhui" : "seances" }),
  motivation: () => ({ t: "Ça arrive à tout le monde. Fais un marché avec toi : seulement l'échauffement et le premier exercice. Si l'envie ne vient pas, tu t'arrêtes là et ça compte. Et si tu es vraiment à plat, repose-toi : ta séance t'attendra.", go: "aujourdhui" }),

  /* ——— Le corps ——— */
  mesurer: a => (!a.careful && /\b(?:faux|fausses?|trompe\w*|erreur|corrig\w*|modif\w*|pas (?:le |la |les )?bon(?:ne)?s?)\b/.test(a.all) ? { t: "Dans Progrès, sous « Mensurations », touche « Noter », choisis le même jour en haut de la feuille et écris le bon chiffre : il remplace l'ancien. Tu peux revenir jusqu'à sept jours en arrière.", go: "mesures" }
    : !a.careful && /\bou (?:est-ce que )?(?:je|on|les|ca)\b.*\b(?:mets?|note\w*|ecri\w*|rentre\w*|marque\w*|entre\w*|met)\b/.test(a.all) ? { t: "Dans Progrès, sous « Mensurations », touche « Noter ». Tu choisis le jour en haut de la feuille : aujourd'hui, hier, ou jusqu'à sept jours en arrière.", go: "mesures" }
    : a.careful ? { t: "Rien ne t'oblige à te mesurer, et en ce moment mieux vaut ne pas s'arrêter à un chiffre : regarde plutôt ton énergie et ce que tu arrives à faire. Si la question te préoccupe, parles-en à un professionnel de santé." }
    : { t: "Un mètre de couture à même la peau, sans serrer. La taille : à hauteur du nombril, ventre relâché. Les hanches : au plus large des fesses, pieds joints. Une fois par mois suffit, au même moment de la journée. Pas de mètre ? Une ficelle, puis une règle.", go: "mesures" }),
  peser: a => (/\b(?:pas|plus|besoin|acheter|faut) (?:de |d'une |la |une )?balance\b/.test(a.s) && !a.careful ? { t: "Pas besoin de balance : la pesée est facultative. Un mètre de couture une fois par mois, un pantalon qui serre moins, plus d'énergie, des exercices qui deviennent plus faciles : ça dit aussi bien que ça avance.", go: "progres" }
    : a.careful ? { t: say("Rien ne t'oblige à te peser, et en ce moment mieux vaut ne pas s'arrêter à un chiffre.", a.care === "grossesse" ? "Ta sage-femme ou ton médecin s'en occupe." : "Si la question te préoccupe, parles-en à un professionnel de santé.") }
    : { t: "Une à trois fois par semaine suffit, au réveil, à jeun, après les toilettes. Le poids bouge d'un jour à l'autre (eau, repas, sel) : regarde la tendance, pas le chiffre du jour. Le chiffre te stresse ? Laisse la balance, c'est facultatif, ou cache ton poids dans Moi, sous « Affichage ».", go: a.c.weigh === "today" ? "pesee" : "poids" }),
  poidsmonte: a => (!a.careful && (kilosIn(a.s) >= 3 || (/\bdepuis\b/.test(a.s) && !SINCE_DAYS.test(a.s))) ? { t: say("Ça arrive souvent quand la vie change : d'autres repas, moins de marche, du stress. Rien n'est joué. Tes séances, dix minutes de marche de plus par jour et des repas réguliers inversent doucement la tendance, sans régime et sans rien t'interdire.", a.coach && `Raconte à ${a.coach} ce qui a changé, ton programme en tiendra compte.`), go: "poids", toCoach: true }
    : a.careful ? { t: say("Un poids qui bouge n'est pas un échec.", a.expecting ? "Enceinte, il monte, et c'est ta sage-femme ou ton médecin qui le suit." : "Ne saute pas de repas pour compenser.", a.coach ? `Si ça t'inquiète, parles-en à un professionnel de santé, et à ${a.coach} si tu veux.` : "Si ça t'inquiète, parles-en à un professionnel de santé.") }
    : { t: say(`D'un jour à l'autre, un ou deux kilos de plus, c'est surtout de l'eau : un repas salé ou tardif, une séance dure${a.c.sex === "M" ? "" : ", le cycle"}. Ce n'est pas du gras. Regarde la tendance sur deux ou trois semaines, et ne saute pas de repas pour compenser.`, a.coach && `Si elle monte vraiment, ${a.coach} ajustera avec toi.`), go: "poids" }),
  poidsfixe: a => (a.careful ? { t: "Regarde plutôt ton énergie, ton sommeil et ce que tu arrives à faire en séance : c'est ce qui compte en ce moment. Ne mange pas moins de toi-même. Si le poids te préoccupe, parles-en à un professionnel de santé." }
    : { t: say("La balance ne dit pas tout : tu peux perdre du gras et prendre du muscle sans que le chiffre bouge. Compare sur trois ou quatre semaines, avec ton tour de taille et tes vêtements. Ne mange pas moins de toi-même.", a.coach && `Si rien ne bouge au bout d'un mois, dis-le à ${a.coach}.`), go: "mesures" }),
  perdre: a => (a.careful || a.c.newborn ? { t: say("En ce moment, mieux vaut ne pas chercher à perdre du poids : pense à bouger, à dormir et à manger à ta faim.", "Si la question te préoccupe, parles-en à un professionnel de santé.") }
    : { t: say("Doucement, c'est ce qui dure : un demi-kilo à un kilo par semaine, au plus. Ce qui marche, ce sont tes séances, la marche, des protéines et des légumes à chaque repas, et de bonnes nuits. Pas de régime strict : on reprend souvent tout après.", a.coach ? `Ton objectif, c'est ${a.coach} qui le fixe avec toi.` : "") }),
  muscler: a => ({ t: say("Viens à tes séances, finis tes séries en gardant deux ou trois répétitions de marge, et laisse l'app monter les poids petit à petit. Ajoute des protéines à chaque repas et de bonnes nuits. Compte des mois, pas des semaines.", a.wait ? "En ce moment, garde des charges légères." : a.coach && `Une partie du corps que tu veux travailler davantage ? Dis-le à ${a.coach}.`) }),
  ventre: a => ({ t: say("On ne choisit pas où le corps perd : les abdos musclent le ventre, mais ne font pas fondre ce qu'il y a dessus.", a.careful ? "En ce moment, mieux vaut penser à bouger, à dormir et à manger à ta faim." : "Ce qui marche, ce sont tes séances, la marche, le sommeil, des repas réguliers et du temps.") }),
  stagne: a => ({ t: say("Un palier de deux ou trois semaines, tout le monde en a, et il ne veut pas dire que ça ne marche plus. Regarde Progrès : souvent, autre chose avance, un exercice, ta régularité. Vérifie aussi ton sommeil et tes repas.", a.coach && `Et dis-le à ${a.coach}, qui peut changer un détail.`), go: "progres", toCoach: !!a.coach }),
  resultats: () => ({ t: "Souvent, l'énergie et le sommeil s'améliorent en deux à quatre semaines, les exercices deviennent plus faciles en un à deux mois, et ça commence à se voir en deux à trois mois. Ça dépend de chacun : ce qui compte le plus, c'est de venir régulièrement.", go: "progres" }),

  /* ——— L'assiette ——— */
  bruleurs: a => ({ t: /\b(?:citron|vinaigre|gingembre|the vert|cannelle|jus|cure)\b/.test(a.s) ? "Non, aucune boisson ne fait maigrir, ni ne « nettoie » le corps : c'est surtout de l'eau avec un goût. Si tu aimes ça le matin, garde-la, sans rien en attendre. Le vinaigre et le citron purs abîment les dents et l'estomac : dilue-les bien." : "Tu n'en as pas besoin : aucun complément ne fait maigrir tout seul, et certains « brûleurs » sont dangereux pour le cœur. Ce qui marche, ce sont tes séances, le sommeil et des repas réguliers. Si tu en prends déjà un, montre-le à un pharmacien." }),
  creatine: a => ({ t: say("Elle aide un peu sur les efforts courts et intenses, et 3 g par jour suffisent. Au début, tu n'en as pas besoin : tu progresseras sans.", "Demande d'abord à ton médecin si tu as un problème de reins ou si tu prends un médicament.", a.careful ? "En ce moment, ne commence pas sans son accord." : "Jamais avant 18 ans ni enceinte sans son accord.") }),
  whey: a => (/\bh?allal\b|\bcas?her\b/.test(a.s) ? { t: say("Oui, certaines marques sont certifiées : cherche le logo sur le pot, et lis la liste des ingrédients.", "Et ce n'est pas obligatoire : des œufs, du poisson, des yaourts ou des lentilles font la même chose.", a.careful && "En ce moment, demande d'abord à un professionnel de santé.") } : { t: say("C'est de la protéine de lait en poudre : pratique, mais pas obligatoire. Des œufs, un yaourt, du poisson, du poulet, du tofu ou des lentilles font la même chose. Si tu en prends, une dose dans la journée suffit, quand ça t'arrange.", a.careful ? "En ce moment, demande d'abord à un professionnel de santé." : "À éviter en cas d'allergie au lait ou de problème de reins.") }),
  alcoolaide: a => ({ t: say(`En parler est déjà un grand pas. Alcool Info Service répond au ${TEL}, tous les jours de 8 h à 2 h : c'est anonyme, gratuit depuis une box ou un mobile, et sans jugement. Ton médecin peut aussi t'aider. N'arrête pas d'un coup sans avis si tu bois tous les jours.`, a.coach && !a.away && `Je ne dis rien à ${a.coach}.`), care: true, go: "alcool" }),
  alcool: a => ({ t: a.expecting && /\baperos?\b/.test(a.s) && /\b(?:mang\w*|grignot\w*|chips|a la place)\b/.test(a.s) ? "Légumes à croquer bien lavés, houmous, pain grillé, noix, et un jus de tomate ou une eau pétillante citronnée à la place du verre. Ce qui est à éviter pendant la grossesse, ta sage-femme t'en donne la liste."
    : a.expecting ? "Enceinte, le repère officiel est zéro alcool, même de temps en temps. Si tu en as bu ou si c'est difficile d'arrêter, parles-en à ta sage-femme ou à ton médecin : personne ne te jugera."
    : a.c.newborn ? "Si tu allaites, mieux vaut ne pas en boire : l'alcool passe dans le lait. Ta sage-femme te dira comment faire. Sinon, le repère officiel : pas plus de deux verres par jour, et pas tous les jours."
    : a.care === "mineur" ? "Avant 18 ans, le plus sûr est de ne pas en boire du tout : ton corps est encore en train de se construire. Et personne n'a à te pousser à en prendre."
    : /\bnote\w*\b|\bou je (?:mets|marque)\b/.test(a.s) ? say(a.c.food ? "Dans Repas, sur « Aujourd'hui », avec tes mots : « une bière »." : "Nulle part : ton suivi ne note pas les repas.", "Le repère officiel : pas plus de deux verres par jour, et pas tous les jours, alors garde des soirs sans.", `Si c'est difficile, Alcool Info Service répond au ${TEL}, sans jugement.`)
    : /\baperos?\b/.test(a.s) && /\b(?:mang\w*|grignot\w*|chips|cacahuetes?|saucisson|a la place|picor\w*)\b/.test(a.s) ? "À l'apéro, ce qui se croque : tomates cerises, carottes et houmous, olives, jambon, dés de fromage. Sers-toi une petite assiette plutôt que de piocher dans le paquet. Et une poignée de chips ne change rien à ta semaine."
    : `${/\b(?:en l'air|gach\w*|ruin\w*|foutu\w*|annul\w*|perdu\w*|efface\w*|grave)\b/.test(a.s) ? "Non, une soirée n'efface pas ton travail. " : ""}Le repère officiel : pas plus de deux verres par jour, et pas tous les jours. L'alcool gêne le sommeil et la récupération, alors évite surtout la veille et juste après une séance. Et pas du tout avant 18 ans, enceinte, ou avec certains médicaments.`, ...(!a.expecting && a.c.food && /\bnote\w*\b/.test(a.s) ? { go: "repas" } : {}) }),
  cafe: a => (!a.careful && coffees(a.s) >= 5 ? { t: say(/\b(?:eau|boire|hydrat\w*)\b/.test(a.s) && "Le café compte un peu dans ce que tu bois, mais ne remplace pas l'eau.", "C'est beaucoup : pour un adulte, quatre par jour, c'est à peu près la limite. Bois de l'eau, mange un peu, et pas de séance dure aujourd'hui si tu trembles ou si ton cœur bat vite. Il s'emballe, tu as mal dans la poitrine ou tu te sens mal : appelle le 15."), care: true }
    : /\bcafes?\b.*\b(?:compt\w*|dans)\b.*\beau\b|\beau\b.*\bcompt\w*\b.*\bcafes?\b/.test(a.s) ? { t: say("Oui, un peu : il hydrate, mais garde l'eau comme boisson principale, 1,5 à 2 litres environ par jour.", a.careful ? "En ce moment, demande à un professionnel de santé quelle quantité de café te convient." : "Quatre cafés par jour, c'est à peu près la limite pour un adulte.") }
    : !a.careful && /\b(?:dernier|jusqu'a quelle heure|couche a)\b/.test(a.s) ? { t: `Le dernier, environ huit heures avant de dormir${bedtime(a.s)}. La caféine reste longtemps dans le corps : si tu dors mal, avance-le encore, ou passe au décaféiné.` }
    : { t: say("Oui, si tu en as l'habitude : un café une demi-heure à une heure avant peut même aider un peu. Pas après 16 h si tu dors mal. Laisse de côté les boissons énergisantes et les poudres « pre-workout », souvent trop dosées.", a.careful && "En ce moment, demande d'abord à un professionnel de santé quelle quantité te convient.") }),
  petitdej: a => ({ t: a.careful ? "En ce moment, mieux vaut manger un peu le matin, même petit : un yaourt, un fruit, une tartine. Tu auras plus d'énergie, et le malaise arrive moins vite. Si manger le matin est difficile, parles-en à un professionnel de santé."
    : "Pas obligatoire si tu n'as pas faim le matin : c'est l'ensemble de ta journée qui compte. Le sauter pour maigrir marche rarement, on a souvent plus faim le soir. Et si tu t'entraînes le matin, mange un peu avant : une banane suffit." }),
  jeun: a => ({ t: a.careful || a.wait ? "Mieux vaut manger un peu avant, même une banane ou un yaourt : à jeun, le malaise arrive plus vite. Si ta tête tourne, arrête-toi, assieds-toi et mange quelque chose."
    : "Tu peux, si tu te sens bien et que la séance est courte. Sinon, une banane ou un yaourt une demi-heure avant suffit. À jeun, on ne perd pas plus de gras. Si ta tête tourne, arrête-toi, assieds-toi et mange quelque chose." }),
  ramadan: a => ({ t: say("Tu peux continuer en allégeant : une séance courte et tranquille, juste avant la rupture du jeûne ou un peu après. Bois et mange assez entre le coucher et le lever du soleil. Si tu te sens faible, arrête.", a.careful || a.wait ? "En ce moment, demande d'abord à ton médecin." : "Avec une maladie ou un médicament, demande d'abord à ton médecin.", a.coach && `Dis-le à ${a.coach}, pour adapter tes séances.`), toCoach: !!a.coach }),
  avant: () => ({ t: "Un vrai repas deux à trois heures avant, ou quelque chose de léger une demi-heure à une heure avant : une banane, un yaourt, une tartine. Évite le très gras juste avant. Pas faim ? Pour une séance courte, ce n'est pas grave." }),
  apres: () => ({ t: "Un repas normal dans les deux heures suffit : des protéines (œufs, poisson, poulet, tofu, yaourt), des féculents (riz, pâtes, pain), des légumes et de l'eau. Pas besoin de te presser, ni de shaker." }),
  proteines: a => {
    const f = a.c.food, goal = !a.careful && f && isNum(f.protein) && f.protein > 0 ? `Ton repère : environ ${num(f.protein, 0)} g par jour${f.byCoach && a.coach ? `, fixé par ${a.coach}` : ""}.` : "";
    if (/\b(?:balles|euros?|pas cher\w*|moins cher\w*|budget|fauche\w*|fin (?:du |de )?mois|etudiante?)\b/.test(a.s)) return { t: `Les moins chères : ${CHEAP}` };
    if (/\b(?:formule|calcul\w*|d'ou (?:sort|vient)|pourquoi (?:ce|autant|si|tant))\b/.test(a.all) && !a.careful) return { t: f && f.byCoach && a.coach ? `C'est ${a.coach} qui a fixé ce chiffre : demande-lui comment, la réponse t'aidera à le tenir.` : say(goal, "L'app compte entre 1,6 et 2 g par kilo de poids, selon ton objectif, et arrondit à 5 g. Pour 60 kg, par exemple : 60 × 1,8, soit environ 110 g par jour."), toCoach: !!(f && f.byCoach) };
    const food = foodProtein(a.s), kg = /\bcombien|\bgrammes?\b/.test(a.s) ? kilosIn(a.s) : 0;
    if (kg >= 40 && kg <= 100 && !a.careful) return { t: say(`Pour ${num(kg, 0)} kg : entre ${num(Math.round(kg * 1.6 / 10) * 10, 0)} et ${num(Math.round(kg * 2 / 10) * 10, 0)} g par jour, à répartir sur tes repas. Ça fait une bonne part à chacun, œufs, poisson, poulet, tofu ou lentilles, et un grand yaourt.`, goal, "Avec un problème de reins, demande d'abord à ton médecin."), go: f ? "repas" : undefined };
    if (food && a.careful) return { t: say("Oui, ça en apporte.", "Varie avec du poisson, des lentilles, des laitages ou du tofu, et mange à ta faim. Pour des quantités, demande à un professionnel de santé."), own: food.own };
    if (food) return { t: say(`${cap(food.name)} : environ ${num(food.g, 0)} g de protéines${food.portion}.`, /\boeufs?\b/.test(a.s) && /\bcombien d'oeufs?\b|\bpar jour\b|\blimite\b|\btrop\b/.test(a.all) && "Un ou deux œufs par jour conviennent à la plupart des gens ; avec un diabète ou du cholestérol, demande à ton médecin.", goal || "Une part à chaque repas, de la taille de ta main, et le compte y est."), own: food.own };
    return { t: say(goal, "Le plus simple : une part de la taille de ta main à chaque repas, œufs, poisson, poulet, tofu, lentilles, ou un grand yaourt.", !goal && "Pas besoin de poudre ni de tout peser.", "Avec un problème de reins, demande d'abord à ton médecin."), go: f ? "repas" : undefined };
  },
  calories: a => {
    const f = a.c.food, kcal = f && isNum(f.kcal) && f.kcal > 0 && (f.mode === "calories" || f.mode === "macros");
    if (kcal && !a.careful) return { t: say(`Ton repère du jour est dans l'onglet « Nutrition » : ${num(f.kcal, 0)} kcal${f.byCoach && a.coach ? `, fixé par ${a.coach}` : ""}. C'est un repère, pas un examen : une estimation suffit, et c'est la moyenne de la semaine qui compte.`, a.coach && `Trop ou pas assez pour toi ? Dis-le à ${a.coach}.`), go: "repas" };
    return { t: say("Rien ne t'oblige à compter : des repas réguliers, une assiette équilibrée et manger à ta faim suffisent très bien pour commencer.", a.careful ? "Si la question te préoccupe, parles-en à un professionnel de santé." : a.coach ? `Si tu veux un repère chiffré, demande à ${a.coach}.` : "Si tu veux un repère chiffré : Moi, « Mon profil », puis « Tes repas »."), go: a.coach || a.careful ? undefined : "profil" };
  },
  brule: a => (/\b(?:lequel|laquelle|croire|fiables?|justes?|vrai\w*|dit|affiche\w*|annonce\w*)\b/.test(a.all) ? { t: say(/\b(?:lequel|laquelle)\b/.test(a.all) ? "Ni l'un ni l'autre, à la calorie près : une montre et une machine peuvent se tromper de beaucoup." : "Pas à la calorie près : une montre ou une machine peut se tromper de beaucoup.", "Garde toujours la même, pour comparer tes séances entre elles, et ne t'en sers pas pour décider de ton repas.") }
    : /\b(?:bieres?|chopes?|pintes?|verres?|pizzas?|burgers?|gateaux?|croissants?|chocolats?|frites|glaces?|tacos)\b/.test(a.s) ? { t: "Ça ne s'échange pas : ta marche te donne du souffle et des muscles, elle ne paie pas ce que tu bois ou manges. Profites-en quand tu en as envie, sans en faire une habitude de tous les jours, et marche pour le plaisir." }
    : { t: "Moins qu'on ne le croit, et aucune montre ne le mesure bien : mieux vaut ne pas s'en servir pour décider de ton repas. La séance sert à gagner en force et en énergie, pas à payer ce que tu manges." }),
  eau: a => (/\b(?:pendant|attendre la fin|entre les series)\b/.test(a.s) ? { t: "Oui, et c'est même conseillé : quelques gorgées entre les séries, sans attendre d'avoir soif. Garde une bouteille à côté de toi. Sur la journée, compte environ 1,5 à 2 litres. Si un médecin t'a donné une limite, garde la sienne." } : { t: "Environ 1,5 à 2 litres par jour, un peu plus quand il fait chaud ou que tu transpires beaucoup. Pendant la séance, bois quelques gorgées entre les séries. Le repère simple : des urines claires. Si un médecin t'a donné une autre limite, garde la sienne." }),
  pas: a => ({ t: /\bmarch\w*\b.*\b(?:compte|suffi|sport|utile|sert)/.test(a.s) ? "Oui, marcher compte, et beaucoup : pour le cœur, le souffle et le moral. Vers 7 000 pas par jour, les bienfaits sont déjà nets. Ça complète tes séances, sans les remplacer : elles, elles renforcent tes muscles."
    : "Pas besoin de 10 000 : vers 7 000 pas par jour, les bienfaits sont déjà nets, et tout ce que tu ajoutes par rapport à aujourd'hui compte. Commence par dix minutes de marche de plus par jour." }),
  vege: a => ({ t: say("Oui, on progresse très bien sans viande : œufs, laitages, tofu, lentilles, pois chiches et haricots, à chaque repas. Si tu ne manges aucun produit animal, la vitamine B12 est indispensable : demande à un pharmacien ou à ton médecin.", a.c.food && "Dans « Nutrition », « Mes réglages », coche ce que tu manges : les idées de repas suivent.", a.coach && `Dis-le aussi à ${a.coach}.`), ...(a.c.food ? { go: "reglerepas" } : {}), toCoach: !!a.coach }),
  interdit: a => ({ t: !a.expecting && !a.careful && FOODS.some(([re]) => re.test(a.s)) ? /** @type {[RegExp, string]} */ (FOODS.find(([re]) => re.test(a.s)))[1]
      : /\b(?:regime|diete|seche)\b/.test(a.s) && !a.expecting ? say("Pas de brocolis vapeur tous les soirs : manger mieux, c'est surtout des protéines à chaque repas, des légumes que tu aimes, et des féculents pour tenir tes séances. Aucun aliment n'est interdit.", a.coach && `Dis à ${a.coach} ce que tu n'aimes pas et ce que tu ne lâcheras jamais : un plan que tu tiens vaut mieux qu'un plan parfait.`)
    : a.expecting ? "Enceinte, certains aliments sont à éviter pour un temps : demande la liste à ta sage-femme ou à ton médecin. Le reste n'a rien d'interdit, et ce n'est pas le moment de te priver." : "Aucun aliment n'est interdit, et aucun ne fait grossir à lui seul, même le soir : c'est l'ensemble de ta semaine qui compte. Le pain, le riz et les pâtes te donnent l'énergie de ta séance : garde-les, avec des légumes et des protéines à côté. Une allergie ou un avis médical passe avant, bien sûr." }),
  faim: a => (!a.careful && !a.expecting && /\bgrignot\w*\b/.test(a.s) && /\b(?:tele|series?|film|canape|ecran|ordi\w*|ennui\w*|soirs?|bureau)\b/.test(a.s) ? { t: say("Souvent, c'est l'habitude, pas la faim. Mange un vrai repas avant, avec des protéines, et ne garde rien à portée de main : si tu en veux, lève-toi, sers-toi un petit bol, et range le paquet.", "Un soir où ça déborde ne gâche rien : le repas suivant se passe normalement, sans te punir.") } : /\b(?:ennui\w*|envie|vraie faim|gourmandise)\b/.test(a.s) && /\b(?:ou|pas si|difference|savoir)\b/.test(a.s) ? { t: "Un repère simple : la vraie faim monte doucement, et n'importe quel plat ferait l'affaire. L'envie arrive d'un coup, pour une chose précise. Bois un verre d'eau et attends dix minutes : c'est encore là ? Mange, vraiment, et assieds-toi pour ça." } : { t: say("Si tu as faim, mange : sauter un repas donne souvent encore plus faim après. Des protéines, des légumes et des féculents à chaque repas calent plus longtemps. Entre deux : un fruit, un yaourt, une poignée d'amandes.", a.coach && `Si tu as faim tout le temps, dis-le à ${a.coach}.`) }),
  idees: a => (/\b(?:balles|euros?|pas cher\w*|moins cher\w*|budget|fauche\w*|fin (?:du |de )?mois|mon compte|decouvert)\b/.test(a.all) ? { t: `Mange à ta faim, même avec peu : ${CHEAP} Et si c'est serré trop souvent, une épicerie sociale ou la mairie peut aider, sans jugement.` } : { t: "Une assiette simple : une moitié de légumes, un quart de féculents (riz, pâtes, pain, pommes de terre), un quart de protéines (œufs, poisson, poulet, tofu, lentilles). Par exemple : omelette, pain et salade ; riz, poulet et courgettes ; lentilles, œuf et carottes.", ...(a.c.food ? { go: "idees" } : {}) }),
  sommeil: a => (/\b(?:dors|dormir|dormi|nuits? de)\b(?: \w+){0,2} (?:[2-6]|deux|trois|quatre|cinq|six) ?h/.test(a.s) ? { t: "C'est court pour bien récupérer : tu progresses quand même, mais moins vite, avec plus de fatigue et plus de faim. Vise sept heures. Commence par te coucher une demi-heure plus tôt cette semaine, sans écran, et pas de café après 16 h. Une nuit trop courte ? Note-la dans ta forme du jour : à plat, ta séance s'allège.", go: "forme" }
    : { t: "Sept à neuf heures par nuit pour la plupart des adultes. Couche-toi et lève-toi à peu près aux mêmes heures, sans écran juste avant, et pas de café après 16 h. Si tu dors mal depuis plusieurs semaines, parles-en à ton médecin." }),
  maldormi: a => ({ t: say("Une mauvaise nuit n'empêche pas de bouger, mais fais plus léger. Note-la dans ta forme du jour : ta séance s'adapte si besoin.", a.c.day === "seance" && "Si tu es vraiment à plat, décale-la, ce n'est pas grave."), go: "forme" }),
  fatigue: a => (/\b(?:petite|mini|courte?|allegee?) (?:version|seance)\b|\b(?:version|seance) (?:courte|allegee|light)\b/.test(a.s) && !a.wait && (a.c.brief || a.c.canShort) ? { t: "Un peu de fatigue : la petite version. Touche les trois points de ta séance, puis « Version courte » : l'échauffement, puis l'essentiel, et elle compte comme ta séance. Vraiment à plat, ou une nuit presque blanche : repose-toi, ta séance t'attendra.", go: a.c.brief ? "courte" : a.c.day === "seance" ? "aujourdhui" : "seances" } : { t: say("Écoute-toi : un peu de fatigue, fais plus léger ; vraiment à plat, repose-toi, ta séance t'attendra. Note ton énergie dans ta forme du jour, et ta séance s'adapte.", "Si ça dure plus de deux semaines, parles-en à ton médecin.", a.coach && `Tu peux aussi le dire à ${a.coach}.`), go: "forme" }),

  /* ——— Perdu dans l'app ——— */
  video: a => ({ t: /\bdyslexi\w*\b|\bfrancais\b/.test(a.s) ? say("Oui, chaque exercice a son dessin : pendant la séance, touche « Comment faire ? » sous son nom. Le texte tient en quelques lignes.", /\bfrancais\b/.test(a.s) ? "Et demande-moi ici, avec tes mots, même avec des fautes : je réponds court et simple." : "Pour lire plus grand : Moi, sous « Affichage ». Et tu peux dicter au lieu d'écrire.", a.coach && `Dis-le aussi à ${a.coach}, pour des consignes plus courtes.`)
    : say("Pendant la séance, touche « Comment faire ? » sous le nom de l'exercice : le geste en dessin, l'erreur à éviter et à quoi ça sert.", a.coach && "La vidéo de démonstration est à côté, s'il y en a une.", "Tu peux aussi me demander ici : « c'est quoi un squat ? »."), go: "seances" }),
  marche: a => ({ t: say(`Tout part d'« Aujourd'hui » : ta séance, et comment tu te sens. Touche « Commencer », et l'app te guide exercice par exercice. « Séances » montre ta semaine, « Progrès » le chemin parcouru${a.coach ? `, « Messages » tes échanges avec ${a.coach}` : ""}, et « Moi » tes réglages.`, "Un doute, à n'importe quel moment ? Demande-moi ici."), go: "aujourdhui" }),
};

for (const m of MORE) SAY[m.id] = m.say;
/** Les sujets, pour les tests. */
export const TOPIC_IDS = Object.freeze(Object.keys(SAY));

/**
 * À lire avant les réponses plus anciennes (fallback.js : repos entre les séries, séance ratée, remplacer…), qui les prendraient de travers :
 * « j'ai oublié de noter ma séance » n'est pas une séance ratée, « combien de jours de repos » n'est pas le repos entre deux séries.
 */
export const EARLY = new Set(["salut", "merci", "cava", "quitues", "prive", "contacter", "arreter", "donnees", "sauvegarde", "compte", "rappel", "texte", "installer", "horsligne", "dicter", "photos", "montre", "habitudes", "bilan", "prix",
  "profil", "donnetaille", "oubli", "corriger", "jours", "deplacer", "progres", "noterrepas", "noterpoids", "notercharge", "noterforme", "quitter", "prochaine", "aujourdhui", "maladie", "medicmince", "malade", "regles",
  "entreseances", "deuxseances", "combienseances", "pasgrave", "duree", "temps", "introuvable", "parhaltere", "ordre", "mesurer", "alcoolaide", "bug", "appareil", "langue", "parler", "ouseances", "valider", "partiel", "change", "jourrepos", "age", "amie", "risque", "petitdej",
  ...MORE.filter(m => !m.late).map(m => m.id)]);
/**
 * À lire avant une douleur, même si un mot de douleur est dans la phrase : « j'ai noté une douleur par erreur », « la grippe et mal à la tête »,
 * « j'ai une hernie discale », « mal au ventre, j'ai mes règles ». La zone dite reste à noter d'un toucher.
 */
export const OVER_PAIN = new Set(["corriger", "maladie", "malade", "regles", ...MORE.filter(m => m.over).map(m => m.id)]);

/** Au-delà, la question en dit plus que son sujet : l'IA, si elle est là, la lira mieux. */
const SHORT = 16;

/**
 * La réponse à une question courante, ou null.
 * @param {string} n texte normalisé (minuscules, sans accents, ponctuation gardée) @param {Record<string, any>} c contexte du téléphone (`localCtx`)
 * @param {string} coach prénom du coach, "" en solo @param {{ coachPlain?: string, missed?: string, among?: Set<string> }} [o]
 * `coachPlain` : ce prénom, normalisé ; `missed` : la règle d'une séance ratée, déjà écrite ; `among` : seulement si l'un de ces sujets est là (`EARLY`, `OVER_PAIN`)
 * @returns {Faq|null}
 */
export function faqAnswer(n, c, coach, { coachPlain = "", missed = "", among } = {}) {
  const found = topicsOf(n, coachPlain).filter(x => SAY[x.id]);
  if (!found.length || (among && !found.some(x => among.has(x.id)))) return null;
  const all = plainAsk(n, coachPlain), care = typeof c.care === "string" ? c.care : "", away = !!coach && c.coachUnreached === true, linked = !!coach && c.linked === true;
  /** @type {Said[]} */
  const said = found.map(({ id, s }) => sayFor(id, { s, all, c, coach, away, linked, expecting: care === "grossesse" && c.newborn !== true, care, careful: CAREFUL.includes(care), wait: care === "grossesse" || care === "feu_vert", missed }));
  // Deux questions dans le même message : les deux réponses, si elles tiennent ; une réponse de santé passe d'abord, seule.
  const first = said.findIndex(x => x.care), use = first >= 0 ? [said[first]] : said.length > 1 && said[0].t.length + said[1].t.length < 660 ? said : [said[0]];
  const topics = use.map(x => found[said.indexOf(x)].id), go = use.map(x => x.go).find(Boolean), next = use.map(x => x.next).find(Boolean);
  const words = n.split(/\s+/).length;
  return { reply: use.map(x => x.t).join("\n"), toCoach: !!coach && use.some(x => x.toCoach === true), ...(go ? { go } : {}), ...(next ? { next } : {}), ...(use[0].care ? { care: true } : {}), ...(use[0].health ? { health: true } : {}),
    ...(!use[0].care && words <= SHORT * use.length && !topics.some(t => SOFT.has(t)) ? { quick: true } : {}), topics, by: [...topics.flatMap(t => [motifOf(t) || "", WITH[t] || ""]), ...use.map(x => x.own || "")], heard: use.map(x => found[said.indexOf(x)].s).join(" ") };
}
/** La réponse d'un sujet, pour cette personne : reliée à son coach, certaines changent (faq-linked.js). @param {string} id @param {Who} a */
const sayFor = (id, a) => (a.linked && LINKED[id] ? LINKED[id](a) : null) || SAY[id](a);
/** Le code d'une réponse : tools/faq-with.mjs y lit les mots dont elle tient compte. @param {string} id */
export const sayOf = id => SAY[id];
