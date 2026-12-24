// @ts-check
/**
 * Les réponses toutes prêtes qui changent quand coach et élève sont vraiment reliés (views/shared/linked.js) : il y a un compte, des
 * notifications, et tout est gardé en ligne, chiffré. Partout ailleurs (démo, sans coach), celles de faq.js et de faq-more.js valent.
 * null : la réponse ordinaire convient. Pur.
 */
import { APP_NAME } from "../config.js";
import { nextLine, say } from "./faq-kit.js";

/** @typedef {import("./faq.js").Who} Who */
/** @typedef {import("./faq.js").Said} Said */


/** @type {Record<string, (a: Who) => Said|null>} */
export const LINKED = {
  donnees: a => ({ t: say(/\bsi je (?:pars|quitte|arrete|m'en vais)\b/.test(a.all) ? "Rien ne s'efface dans ton dos, et rien n'est retenu : ton suivi reste à toi." : /\b(?:excel|tableau|tableur|csv)\b/.test(a.all) && "Pas de tableau Excel, mais tu peux tout récupérer.",
    "Dans Moi, « Mes données », « Exporter mes données » te donne tout ton suivi dans un document à lire ou à imprimer.", /\b(?:excel|tableau|tableur|csv|fichier)\b/.test(a.all) && "« Exporter vers une autre app » fait un fichier technique (JSON), pour un logiciel.",
    `Pour tout effacer, ici, en ligne et chez ${a.coach} : Moi, « Mon compte », « Effacer mon compte ».`), go: "donnees" }),
  sauvegarde: a => ({ t: say("Rien à faire : ce que tu notes est aussi gardé en ligne, chiffré.", a.c.secured ? `Téléphone perdu ou changé ? Ouvre ${APP_NAME} sur le nouveau, touche « J'ai déjà un compte », puis ton e-mail et ton mot de passe : tout revient.`
    : "Pour tout retrouver si tu perds ton téléphone, choisis un e-mail et un mot de passe dans Moi, « Mon compte » : une minute, une seule fois."), go: "compte" }),
  appareil: () => ({ t: say(`Oui : ${APP_NAME} s'ouvre dans le navigateur, sur iPhone, Android, tablette ou ordinateur, sans rien télécharger.`, "Pour y retrouver ton suivi : Moi, « Mon compte », « Ajouter un appareil », puis scanne le code avec l'autre appareil."), go: "compte" }),
  compte: a => ({ t: /\bdeconnect\w*\b/.test(a.s) ? "Dans Moi, « Mon compte », tout en bas : « Me déconnecter ici ». Ton suivi t'attend, et tu le retrouves en te reconnectant."
    : /\b(?:oubli\w*|perdu\w*|retrouv\w*|marche (?:pas|plus))\b/.test(a.s) ? "Ici, tu n'en as pas besoin : tu ouvres l'app, et tout est là. Tu peux le changer dans Moi, « Mon compte ». Sur un autre appareil, « Mot de passe oublié ? » te laisse revenir avec ton code de secours."
    : a.c.secured ? "Ton e-mail et ton mot de passe servent seulement sur un nouvel appareil : ici, tu ouvres l'app, et tout est là. Ils se changent dans Moi, « Mon compte »."
    : "Rien à taper ici : tu ouvres l'app, et tout est là. Pour retrouver ton suivi sur un autre téléphone, choisis un e-mail et un mot de passe dans Moi, « Mon compte ».", go: "compte" }),
  rappel: a => (/\bautoris\w*\b/.test(a.s) ? { t: `Oui, si tu veux savoir tout de suite quand ${a.coach} t'écrit ou change ton programme : c'est tout ce que ${APP_NAME} envoie. Tu peux refuser, et changer d'avis dans Moi, « Mon compte ».`, go: "compte" }
    : /\b(?:sonn\w*|reveill\w*|coup(?:e|er)|cach\w*|enlev\w*|desactiv\w*|tombe|recu\w*|arrive\w*(?! pas)|stopp?\w*|gueule|marre|saoule\w*|arrete\w*|trop de|tes notif\w*)\b/.test(a.s) ? { t: `${APP_NAME} te prévient seulement quand ${a.coach} t'écrit ou change ton programme. Ça se coupe dans Moi, « Mon compte », sous « Notifications ». Une alarme, ou autre chose ? Ça vient d'une autre app : appuie longuement dessus, son nom est écrit.`, go: "compte" }
    : { t: say(`${APP_NAME} te prévient quand ${a.coach} t'écrit ou change ton programme : ça s'active dans Moi, « Mon compte », sous « Notifications ».`, "Pour ta séance, pas encore de rappel : mets une alarme sur ton téléphone, à l'heure qui t'arrange.", nextLine(a)), go: "compte" }),
  horsligne: a => ({ t: `Oui, l'app marche sans internet : ta séance, tes notes et ton historique sont sur ton téléphone. Ce que tu notes part à ${a.coach} dès que le réseau revient. Seules les réponses écrites par l'IA et les vidéos ont besoin d'une connexion.` }),
  photosperdues: () => ({ t: "Non, sauf si on déverrouille ton téléphone : garde un code solide, et active « Localiser » dans ses réglages, pour pouvoir tout effacer à distance. La copie gardée en ligne est chiffrée : personne ne peut l'ouvrir. Et tes photos reviennent avec ton compte, sur un nouveau téléphone.", go: "compte" }),
  codedemande: a => ({ t: say("L'app demande un code dans un seul cas : retrouver ton suivi sur un autre appareil. C'est ton code de secours, dans Moi, « Mon compte ».", "Ailleurs, c'est ton téléphone (le code qui le déverrouille), ou une autre page : dans le doute, n'écris rien et ferme-la.", `Et personne n'a à te demander ton mot de passe, pas même ${a.coach}.`), go: "compte" }),
  disparu: a => ({ t: say("Pas de panique : ton suivi est aussi gardé en ligne, rien n'est perdu.", "Vérifie que tu as du réseau, puis rouvre l'app par la même icône.", `Elle ne te reconnaît plus ? ${a.c.secured ? "« J'ai déjà un compte », ton e-mail et ton mot de passe." : `Demande un nouveau lien à ${a.coach} : ton suivi t'y attend.`}`, `Toujours vide ? Envoie une capture d'écran à ${a.coach}.`), go: "aujourdhui", toCoach: true }),
  fuseau: () => ({ t: "Oui, tout seul : l'app suit l'heure de ton téléphone, et tes jours de séance avec. Pense juste à dormir avant la première séance là-bas." }),
  nuitmessage: a => ({ t: say(`Écris quand ça t'arrange, même à 3 heures du matin : ton message attendra ${a.coach}, qui choisit ses notifications et répond à ses heures.`, typeof a.c.reply === "string" && a.c.reply && `D'habitude, ${a.c.reply}.`), go: "fil" }),
  notifcoach: a => (/\b(?:appele\w*|telephon\w*)\b/.test(a.s) ? { t: `Rappelle quand tu peux, ou écris dans « Messages » si tu préfères l'écrit : « J'ai vu ton appel, c'est à quel sujet ? »`, go: "fil" }
    : { t: `C'est l'app qui te prévient : ${a.coach} t'a écrit, ou a changé ton programme. Touche la notification, ou ouvre « Messages » : tout y est.`, go: "fil" }),
  photosarret: a => ({ t: `Tes photos restent à toi : dans Progrès, ouvre chacune, puis « Supprimer ». Si tu arrêtes, ${a.coach} garde celles que tu avais partagées ; « Effacer mon compte », dans Moi, les enlève aussi de son côté.`, go: "photos" }),
  proches: a => ({ t: `Rien n'est envoyé à ta famille ni à personne de ton entourage : seul ${a.coach} voit ce que tu partages. Sur ton téléphone, c'est son verrouillage qui protège ton suivi, alors change ton code si quelqu'un le connaît. Et rien ne t'oblige à noter ton poids ou des photos.` }),
  piratage: a => ({ t: say(/\b(?:re)?(?:vend\w*|cede\w*|refil\w*)\b|\b(?:mutuelle|assurance|assureur|employeur|patron|banque)\b/.test(a.s) && "Non : rien n'est vendu, ni envoyé à une mutuelle, un assureur ou un employeur.",
    `Tes photos, ton poids et tes séances sont chiffrés sur ton téléphone avant d'être gardés en ligne : sans ton compte, personne ne peut les lire, et ${a.coach} ne voit que ce que tu partages.`, "Seul ce que tu demandes à l'IA (une question, une dictée) lui est envoyé, jamais une photo.", "Ce qui te protège : un code sur ton téléphone, un mot de passe à toi, et garder pour toi ton lien d'invitation."), go: "donnees" }),
  partageproche: a => ({ t: `Non, seul ${a.coach} voit ton suivi. Pour s'organiser à deux, montre l'onglet Séances, ou envoie une capture d'écran : ta semaine tient sur une image.`, go: "seances" }),
};
