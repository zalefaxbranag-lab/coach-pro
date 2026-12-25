// @ts-check
/**
 * Ce que l'élève a écrit de sa santé, lu pour son coach (ELV-02, ELV-03) : la même lecture que ses propres écrans (`healthRead`,
 * src/ai/health-read.js), jamais une autre liste de mots. Un message, un mot de fin de séance ou un bilan qui parle de cœur, de
 * souffle, de malaise ou de tête qui tourne : des nouvelles d'abord. Jamais « Bonne question » ni « Super semaine », pas de bravo
 * à côté, et le copilote n'écrit pas (`ref.care`) : textes fixes, que le coach relit. Pur : tout vient des arguments.
 */
import { healthRead, noteRead, isAlarm, mustCare, worstOf, childHelp, plainText } from "../ai/health-read.js";
import { bellyReplies } from "./pain-replies.js";
import { accidentAsk, accidentNews } from "./accident-replies.js";
import { activeAlertsOf } from "./alerts.js";
import { painListOf } from "./readiness.js";
import { daysOf, logsOf, dayKeyOf, tzOf, written } from "./util.js";
import { toldMother } from "./care.js";
import { arr } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../ai/health-read.js").HealthRead} HealthRead */
/** Un texte de l'élève et ce qu'il dit de sa santé. @typedef {{ text: string, read: HealthRead }} Said */

/** Le texte le plus sérieux, s'il demande des nouvelles avant toute autre réponse ; sinon null. @param {readonly unknown[]} texts @param {import("../ai/health-read.js").Mother} [mother] son coach la sait enceinte (`toldMother`) @returns {Said|null} */
export function newsFirst(texts, mother) {
  const hit = worstOf(texts, mother);
  return hit && mustCare(hit.read) ? hit : null;
}

/** Quelqu'un lui fait du mal, ou en fait à un proche. @param {Said|null|undefined} said */
export const saidHarm = said => !!said && said.read.kind === "violence";
/** Il s'agit de l'élève, maintenant ou après coup (ni une crainte, ni quelqu'un d'autre). @param {Said|null|undefined} said */
export const saidAlarm = said => !!said && isAlarm(said.read);
/** Des idées noires : rien d'autre dans la réponse. @param {Said} said */
export const saidDark = said => said.read.kind === "danger" && said.read.danger === "idees_noires";

/**
 * Les mots de l'élève laissés avec une séance : sa note, et le message parti dans le fil en même temps que l'événement de la
 * séance (le mot d'« Arrêter là » ne vit que là). La note écrite par le coach (présentiel) n'en est pas.
 * @param {World} world @param {string} clientId @param {SessionLog} log @returns {{ text: string, msgId?: string }[]}
 */
export function sessionWords(world, clientId, log) {
  const about = arr(world.messages).filter(m => m && m.clientId === clientId && !!m.ref && m.ref.type === "seance" && m.ref.id === log.id);
  const sent = about.filter(m => m.from === "eleve" && !!m.text && about.some(e => e.from === "app" && e.at === m.at));
  const own = log.by !== "coach" ? log.note : log.was && log.was.note; // commencée par l'élève, notée par le coach : son mot d'alors (left-open.js)
  return [...(own ? [{ text: own }] : []), ...sent.map(m => ({ text: String(m.text), msgId: m.id }))];
}

/** Les mots laissés avec les douleurs de ce jour (« J'ai mal », forme du jour), et leur zone : « ça me lance, et j'ai la tête qui tourne ». @param {import("../lib/types.js").Day|null|undefined} day @returns {{ text: string, zone: string }[]} */
export const painWords = day => painListOf(day && day.readiness).flatMap(p => (p.note ? [{ text: p.note, zone: p.zone }] : []));

/**
 * Ce jour-là, pas de bravo : un signe signalé, ou un mot (de séance, d'une douleur) qui en parle. Des records n'effacent pas
 * « la tête qui tourne à la fin ». @param {World} world @param {Client} c @param {string} date
 */
export function noCheer(world, c, date) {
  const day = daysOf(world, c.id)[date], mum = toldMother(c);
  const low = (/** @type {HealthRead|null} */ r) => isAlarm(r) || (!!r && (r.kind === "larmes" || r.kind === "violence"));
  return activeAlertsOf(day).length > 0 || painWords(day).some(x => low(noteRead(x.zone, x.text, mum))) || logsOf(day).some(l => sessionWords(world, c.id, l).some(x => low(healthRead(x.text, mum))));
}

/** Depuis ce jour, l'élève a-t-il écrit que ça n'allait pas, pour lui ou pour un proche ? On prend des nouvelles, on ne relance pas. @param {World} world @param {Client} c @param {string} from @param {number} now */
export function wroteUnwell(world, c, from, now) {
  const tz = tzOf(c), mum = toldMother(c);
  return arr(world.messages).some(m => {
    if (!m || m.clientId !== c.id || m.from !== "eleve" || !m.text || !written(m.at, now) || dayKeyOf(m.at, tz) < from) return false;
    const r = healthRead(m.text, mum);
    return mustCare(r) && !!r && r.kind !== "si";
  });
}

/* ═════════════ Les réponses toutes prêtes ═════════════ */

/** Enceinte, ou après un accouchement : c'est la maternité qu'on appelle, pas « un médecin ». `day` : à voir le jour même, sans urgence. @param {string} first @param {boolean} [day] @returns {string[]} */
export const motherNews = (first, day) => (day ? [
  `${first}, j'ai bien lu ton message. Comment tu te sens maintenant ? Ça se montre le jour même : appelle ta maternité ou ta sage-femme aujourd'hui, même si ça passe. Si ça devient fort : tout de suite, ou le 15. Ta séance attendra. Quand est-ce que je peux t'appeler ?`,
  `Merci de me l'avoir dit, ${first}. Comment ça va maintenant ? As-tu pu appeler ta maternité ou ta sage-femme ? C'est à voir aujourd'hui, même si ça passe ; et si ça devient fort, tout de suite, ou le 15. Rien ne presse pour ta séance. Dis-moi quand je peux t'appeler.`,
] : [
  `${first}, j'ai bien lu ton message. Comment tu te sens maintenant ? As-tu pu appeler ta maternité ? Sinon, fais-le tout de suite, même si ça passe ; pas de réponse, ou ça empire : le 15. Pas de séance avant leur avis. Quand est-ce que je peux t'appeler ?`,
  `Bonjour ${first}, je prends de tes nouvelles : comment tu te sens, et qu'est-ce que ta maternité t'a dit ? Si ça continue ou si ça revient, rappelle-la sans attendre, ou le 15. Pas de séance avant leur avis, et dis-moi quand t'appeler.`,
]);

const IF_BACK = "Si ça revient, arrête l'effort et assieds-toi ; si ça ne passe pas en quelques minutes, appelle le 15.";

/** Une hypo, un coup de chaleur ou une crise d'angoisse, craints. @type {Readonly<Record<'hypo'|'chaleur'|'panique', string>>} */
const FEARED = Object.freeze({
  hypo: "Si ça t'arrive : arrête l'effort, assieds-toi, et prends du sucre (trois morceaux, ou un petit verre de jus de fruit). Toujours pas bien après 15 minutes : recommence. Tu te sens partir : c'est le 15.",
  chaleur: "On évite les heures chaudes, et tu bois souvent. Si ça t'arrive : arrête, à l'ombre, de l'eau sur la peau, et bois par petites gorgées. Tête embrouillée ou vomissements : c'est le 15.",
  panique: "Si ça t'arrive : assieds-toi, et souffle lentement, plus longtemps que tu n'inspires. Ça monte, puis ça redescend. Mal dans la poitrine, ou un doute : c'est le 15.",
});
/** Idées noires : la même réponse, écrites dans le fil ou signalées. @param {string} first */
export const darkNews = first => [
  `${first}, merci de me l'avoir dit. Je suis là. Est-ce que je peux t'appeler maintenant ? Et à tout moment, le 3114 répond, jour et nuit, gratuitement.`,
  `${first}, j'ai bien lu ce que tu m'as écrit, et ça compte pour moi. Dis-moi quand je peux t'appeler. Si c'est trop dur en attendant, appelle le 3114 : il répond jour et nuit, gratuitement.`,
];

/** Où l'élève craint d'avoir mal. @type {readonly [RegExp, string][]} */
const FEAR_AT = [[/\b(?:dos|lombaires?|colonne)\b/, "au dos"], [/\bgenoux?\b/, "aux genoux"], [/\bepaules?\b/, "aux épaules"], [/\bchevilles?\b/, "aux chevilles"], [/\bpoignets?\b/, "aux poignets"],
  [/\bhanches?\b/, "aux hanches"], [/\b(?:nuque|cou|cervicales?)\b/, "à la nuque"], [/\bcoudes?\b/, "aux coudes"]];
/** Ce qui fait peur, quand le message le dit : on y répond, on ne le redemande pas (RC1-37). `alone` : la séance se fait sans le coach à côté. @type {readonly [RegExp, (first: string, at: string, alone: boolean) => string[]][]} */
const FEAR_OF = [
  [/\b(?:(?:me|m'|se) ?(?:re)?f(?:aire|asse|ais) (?:encore |trop |tres )?(?:du )?mal|(?:re)?bless\w*|(?:re)?bloqu\w*|(?:re)?coinc\w*|dechir\w*|froiss\w*|claqu\w*|hernie|lumbago|sciatique|avoir (?:encore )?mal)\b/, (first, at) => [
    `Je comprends, ${first}, et tu as bien fait de me le dire. On commence léger, avec des gestes simples, et tu t'arrêtes dès que quelque chose te gêne. ${at ? `Tu as déjà eu mal ${at} ?` : "Tu t'es déjà fait mal ?"}`,
    `Merci de me le dire, ${first}. On garde des charges légères tant que le geste n'est pas propre, et au moindre doute tu passes l'exercice. C'est un exercice en particulier qui t'inquiète ?`,
  ]],
  [/\b(?:mal (?:les? |la )?(?:faire|executer|m'y prendre)|me (?:tromper|rater|louper|planter)|n'importe quoi|pas (?:bien )?(?:faire|savoir|comprendre)|mauvaise? (?:gestes?|position|posture))\b/, (first, _at, alone) => [
    alone ? `C'est normal au début, ${first}. Dans ta séance, « Comment faire ? » te montre chaque geste. Et au moindre doute, écris-moi : je te réponds.`
      : `C'est normal au début, ${first}. On fait chaque geste ensemble, et je te corrige au fur et à mesure. Au moindre doute, dis-le-moi.`,
    `Merci de me le dire, ${first}. Personne ne fait tout juste la première fois, et ce n'est pas grave. Commence léger, prends ton temps, et dis-moi quel exercice t'inquiète.`,
  ]],
  [/\b(?:regard\w*|jug\w*|moqu\w*|ridicul\w*|les (?:autres|gens)|d[eu] monde)\b/, first => [
    `Je comprends, ${first}, et ça arrive à beaucoup de monde. Dans une salle, chacun pense surtout à sa séance. Tu veux qu'on choisisse une heure plus calme, ou un coin tranquille pour commencer ?`,
    `Merci de me le dire, ${first}. On peut commencer par des exercices simples, dans un coin calme, le temps que tu prennes tes marques. Qu'est-ce qui t'arrangerait ?`,
  ]],
  [/\b(?:pas (?:y )?(?:arriver|reussir|tenir|etre (?:capable|a la hauteur))|pas (?:capable|a la hauteur)|echouer|abandonner|lacher|decevoir)\b/, first => [
    `Tu n'as rien à réussir du premier coup, ${first}. On part de ce que tu sais faire, et on monte petit à petit. Fais ta prochaine séance à ton rythme, et raconte-moi.`,
    `Merci de me le dire, ${first}. Une séance faite à moitié compte déjà. Si c'est trop, on réduit : le but, c'est que tu reviennes.`,
  ]],
];

/** Une peur, sans aucun signe : répondre à ce qui fait peur si l'élève l'a dit, sinon l'écouter d'abord. @param {string} first @param {string} [text] ses mots @param {boolean} [alone] sans son coach à côté */
export function fearNews(first, text = "", alone = true) {
  const n = plainText(text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/’/g, "'")), known = n ? FEAR_OF.find(([re]) => re.test(n)) : null;
  if (known) return known[1](first, (FEAR_AT.find(([re]) => re.test(n)) || [null, ""])[1], alone);
  return [
    `Je comprends, ${first}, et tu as bien fait de me le dire. On avance à ton rythme, et on adapte ce qu'il faut. Qu'est-ce qui te fait le plus peur ?`,
    `Merci de me le dire, ${first}. Je suis là pour ça : dis-moi ce qui t'inquiète le plus, on le regarde ensemble avant ta prochaine séance.`,
  ];
}

/** La honte (« j'ai honte de ma lenteur ») : pas « qu'est-ce qui te fait peur ? ». @param {string} first */
export const shameNews = first => [
  `Merci de me le dire, ${first}. Avec moi, tu n'as à avoir honte de rien : tout le monde est passé par là. On avance à ton rythme.`,
  `Je comprends, ${first}, et tu as bien fait de m'en parler. Je ne suis pas là pour juger, je suis là pour t'aider. Dis-moi ce qui te gêne le plus, et on s'arrange.`,
];

/**
 * Quelqu'un fait du mal à l'élève : le croire, savoir s'il y a danger, à qui parler, comment se joindre sans risque. Jamais « ta séance
 * d'abord », ni « va porter plainte », ni une promesse de secret (un mineur en danger se signale). `you` : l'élève parle d'un geste du
 * coach : le prendre au sérieux, et l'orienter vers quelqu'un d'autre. @param {import("../ai/violence-read.js").Violence} v @param {string} first @param {import("../ai/health-read.js").HelpWho} [who]
 */
export function harmNews(v, first, who = {}) {
  if (v.you) return [
    `${first}, j'ai bien lu ton message, et je le prends au sérieux. Tu peux en parler à quelqu'un d'autre que moi : le 116 006 écoute toutes les victimes, tous les jours de 9 h à 20 h, et signal-sports@sports.gouv.fr reçoit les signalements dans le sport.`,
    `Merci de me l'avoir écrit, ${first}. C'est important, et je ne discute pas ce que tu as ressenti. Tu as le droit d'en parler ailleurs : au 116 006, tous les jours de 9 h à 20 h, ou à signal-sports@sports.gouv.fr. Aucune séance avant que tu me dises ce que tu veux.`,
  ];
  if (v.other) return [
    `${first}, merci de m'en parler. Si ça arrive maintenant : le 17, ou un SMS au 114. Le 3919 conseille aussi les proches, et le 119, c'est pour un enfant : gratuits, jour et nuit. Et toi, comment tu vas ? Tes séances peuvent attendre.`,
    `Merci de me l'avoir dit, ${first}. Ta présence compte déjà beaucoup pour cette personne. Le 3919 peut te conseiller, jour et nuit, sans demander de nom (le 119 si c'est un enfant) ; en danger, c'est le 17. Et toi, tu tiens le coup ?`,
  ];
  const child = childHelp(v, who), man = who.sex === "M";
  const talk = child ? "le 119 répond jour et nuit avant 21 ans, et le 116 006 tous les jours" : man ? "le 116 006 répond tous les jours, de 9 h à 20 h" : "le 3919 répond jour et nuit, et le 116 006 tous les jours";
  return [
    `${first}, merci de me l'avoir dit. Je te crois, et ce n'est pas ta faute. Est-ce que tu es en sécurité, là, maintenant ? En danger : le 17, ou un SMS au 114. Pour en parler, ${talk}. Dis-moi comment te joindre sans risque pour toi. Tes séances peuvent attendre.`,
    `Je suis là, ${first}, et je te crois. Ce n'est jamais ta faute. Si tu te sens en danger, appelle le 17, ou écris au 114 si tu ne peux pas parler. Pour en parler, ${talk}, gratuitement. Est-ce que je peux t'appeler, et à quel moment, sans risque pour toi ?`,
  ];
}

/** Ce que le coach doit savoir avant de répondre. @param {import("../ai/violence-read.js").Violence} v @param {import("../ai/health-read.js").HelpWho} [who] @returns {{ title: string, text: string }} */
export function harmNote(v, who = {}) {
  if (v.you) return { title: "Ce message parle d'un geste de ta part", text: "Prends-le au sérieux : une seule réponse, calme, sans te justifier ni insister. La réponse prête dit vers qui se tourner." };
  const child = childHelp(v, who), known = typeof who.age === "number" && who.age <= 18;
  return { title: v.other ? "Quelqu'un de son entourage est en danger" : "Quelqu'un lui fait du mal",
    text: `Crois ses mots, sans juger, et ne contacte pas l'autre personne. ${v.other ? "" : "Reste bref : son téléphone est peut-être lu. "}${v.other ? "Pour un enfant, appelle le 119 : il te dira quoi faire. " : child ? `${known ? "Moins de 18 ans" : "Avant 18 ans"} : appelle le 119, il te dira quoi faire. ` : ""}Le 3919 te conseille aussi, jour et nuit ; en danger immédiat, le 17.` };
}

/** Malade : ce qui se montre à quelqu'un, et à qui. @param {HealthRead & { kind: 'alerte' }} r */
const illSee = r => (r.mother ? "Si tu ne gardes ni l'eau ni les repas, avec de la fièvre ou mal au ventre, ou si ça dure, appelle ta sage-femme ou ta maternité aujourd'hui. Tu ne tiens plus debout : le 15."
  : "Si tu ne gardes pas l'eau, s'il y a du sang ou une forte fièvre, ou si ça dure plus de deux jours, vois un médecin. Tu ne tiens plus debout : appelle le 15.");

/**
 * Réponse à un message qui parle de santé, deux tournures : comment ça va, quoi faire si ça revient (la conduite que l'app a
 * montrée à l'élève), quand s'appeler. Jamais une phrase d'exercice ni d'organisation.
 * @param {HealthRead} r @param {string} first @returns {string[]}
 */
export function newsReplies(r, first, who = {}, text = "") {
  if (r.kind === "danger" && r.danger === "idees_noires") return darkNews(first);
  if (r.kind === "violence") return harmNews(r, first, who);
  if (r.kind === "larmes") {
    const who = r.mother ? "à ta sage-femme ou à ton médecin, aujourd'hui si tu peux" : "à quelqu'un en qui tu as confiance, et à ton médecin";
    return [
      `${first}, merci de me l'avoir écrit. Comment tu te sens aujourd'hui ? Tu n'as pas à porter ça sans aide : parles-en ${who}. Si c'est trop dur, le 3114 répond jour et nuit, gratuitement. Tes séances peuvent attendre. Est-ce que je peux t'appeler ?`,
      `Je suis là, ${first}, et tu as bien fait de me le dire. Tes séances attendront. Est-ce que tu as pu en parler ${who.replace(", aujourd'hui si tu peux", "")} ? Si c'est trop dur, appelle le 3114, à toute heure. Et dis-moi quand je peux t'appeler.`,
    ];
  }
  // Une gastro, une nuit à vomir : malade, pas un malaise à l'effort.
  if (r.kind === "alerte" && r.ill) return [
    `Repose-toi, ${first}, et bois souvent, par petites gorgées : ta séance attendra. ${illSee(r)} Comment tu te sens, là ?`,
    `Merci de me l'avoir dit, ${first}. Comment tu te sens, là ? Pas de séance tant que ça dure : du repos, et de l'eau par petites gorgées. ${illSee(r)} Donne-moi de tes nouvelles demain.`,
  ];
  if ((r.kind === "danger" || r.kind === "alerte") && r.mother) return motherNews(first, r.kind === "alerte");
  // Un accident : la question qui compte, pas « ça arrive quand, et ça dure combien de temps ? ».
  const hurt = accidentNews(r, first);
  if (hurt) return hurt;
  if (r.kind === "danger") return [
    `${first}, j'ai bien lu ton message. Comment tu te sens maintenant ? Si ça revient, appelle le 15 tout de suite. Avant de reprendre, demande l'avis d'un médecin. Quand est-ce que je peux t'appeler ?`,
    `Bonjour ${first}, je prends de tes nouvelles : ça va mieux ? Si ça recommence, c'est le 15, sans attendre. Vois un médecin avant ta prochaine séance, et dis-moi quand t'appeler.`,
  ];
  if (r.kind === "alerte" && r.malaise) return [
    `${first}, j'ai bien lu ton message. Comment tu te sens maintenant ? ${IF_BACK} Dis-moi quand je peux t'appeler : on en parle avant ta prochaine séance.`,
    `Bonjour ${first}, merci de me l'avoir dit. Est-ce que ça va mieux ? La séance peut attendre. ${IF_BACK} Quand est-ce que je peux t'appeler ?`,
  ];
  if (r.kind === "alerte" && r.belly) return bellyReplies("ventre dur", first);
  if (r.kind === "alerte") return [
    `${first}, j'ai bien lu ton message. Comment tu te sens maintenant ? Raconte-moi : ça arrive quand, et ça dure combien de temps ? Si ça ne passe pas en quelques minutes, appelle le 15. Et au moindre doute, parles-en à un médecin avant ta prochaine séance.`,
    `Merci de me l'avoir dit, ${first}. Comment ça va aujourd'hui ? ${IF_BACK} Parles-en aussi à un médecin, et dis-moi quand je peux t'appeler.`,
  ];
  if (r.kind === "proche" && r.grief) return [
    `${first}, je suis de tout cœur avec toi. Prends le temps qu'il te faut : tes séances attendront. Si tu veux en parler, ou juste bouger un peu, je suis là.`,
    `Toutes mes pensées, ${first}. Rien ne presse pour l'entraînement. Écris-moi quand tu veux, même pour parler d'autre chose.`,
  ];
  if (r.kind === "proche") return [
    `${first}, merci de me l'avoir dit. Comment ça va maintenant, de votre côté ? Et toi, tu tiens le coup ? Tes séances peuvent attendre, on s'adapte.`,
    `Je pense à vous, ${first}. Est-ce que ça va mieux ? Prends le temps qu'il faut, et dis-moi ce qui t'arrange pour tes séances.`,
  ];
  if (r.kind === "si" && r.effort) return [
    `Merci de me poser la question, ${first}. À l'effort, le cœur bat plus vite et le souffle est plus court : ça doit redescendre quand tu te poses. C'est ce qui se passe pour toi ? Si un jour ça ne redescend pas en quelques minutes, ou si tu as mal dans la poitrine, appelle le 15.`,
    `${first}, tu fais bien de demander. À l'effort, le souffle est plus court et le cœur bat plus vite, puis ça redescend au repos. Raconte-moi : ça t'arrive à quel moment, et ça dure combien de temps ? Si un jour ça ne redescend pas en quelques minutes, appelle le 15.`,
  ];
  if (r.kind === "si" && r.accident) return [
    `Je comprends, ${first}, et tu as bien fait de me le dire. Est-ce que ça t'est déjà arrivé ? ${FEARED[r.accident]} Raconte-moi, on en parle avant ta prochaine séance.`,
    `Merci de m'en parler, ${first}. On avance à ton rythme. ${FEARED[r.accident]} Si ça t'est déjà arrivé, dis-le-moi, et parles-en à ton médecin avant de reprendre.`,
  ];
  if (r.kind === "si") return [
    `Je comprends, ${first}, et tu as bien fait de me le dire. Est-ce que ça t'est déjà arrivé ? Si un jour ça t'arrive : arrête l'effort, assieds-toi, et appelle le 15 si ça ne passe pas en quelques minutes. On en parle avant ta prochaine séance.`,
    `Merci de m'en parler, ${first}. On avance à ton rythme. Si ça t'est déjà arrivé, vois un médecin avant de reprendre. Et si ça t'arrive pendant l'effort : arrête-toi, assieds-toi, et appelle le 15 si ça ne passe pas en quelques minutes.`,
  ];
  return fearNews(first, text);
}

/** Les mots de l'élève, cités (140 caractères au plus, coupés à un mot). @param {string} text */
export function quoted(text) {
  let t = text.replace(/\s+/g, " ").trim().replace(/[.!…:;,\s]+$/, "");
  if (t.length > 140) t = `${t.slice(0, 139).replace(/\s+\S*$/, "")}…`;
  return `« ${t} »`;
}

/** Début de la réponse à un bilan dont une réponse parle de santé : des nouvelles d'abord, avec ses mots. @param {Said} said @param {string} first @param {boolean} odd  l'autre tournure */
export function bilanNews(said, first, odd, who = {}) {
  const r = said.read, q = quoted(said.text);
  if (saidDark(said)) return `${first}, avant tout : comment tu vas ? Ce que tu m'as écrit compte pour moi. Dis-moi quand je peux t'appeler. Et à tout moment, le 3114 répond, jour et nuit, gratuitement.`;
  if (r.kind !== "danger" && r.kind !== "alerte") return newsReplies(r, first, who, said.text)[odd ? 1 : 0];
  if (r.kind === "alerte" && r.ill) return `${odd ? `Avant ta semaine, ${first}, je prends de tes nouvelles.` : `${first}, d'abord toi.`} Tu m'as écrit ${q} : ${odd ? "est-ce que ça va mieux ?" : "comment ça va aujourd'hui ?"} Reprends quand tu manges et bois normalement, et en douceur la première fois. ${illSee(r)} Et dis-moi où tu en es.`;
  if (r.mother) return `${odd ? `Avant ta semaine, ${first}, je prends de tes nouvelles.` : `${first}, d'abord toi.`} Tu m'as écrit ${q} : ${odd ? "est-ce que ça va mieux ?" : "comment tu te sens aujourd'hui ?"} Si tu n'as pas encore appelé ta maternité, fais-le ${r.kind === "danger" ? "maintenant" : "aujourd'hui"}, même si c'est passé ; pas de réponse, ou ça empire : le 15. Quand est-ce que je peux t'appeler ?`;
  if (r.kind === "alerte" && r.belly) return `${odd ? `Avant ta semaine, ${first}, je prends de tes nouvelles.` : `${first}, d'abord toi.`} Tu m'as écrit ${q} : ${odd ? "est-ce que ça va mieux ?" : "comment ça va aujourd'hui ?"} Si ton ventre est encore dur ou te fait mal, vois un médecin aujourd'hui, avant toute séance. Très mal d'un coup, ou tu ne tiens pas debout : appelle le 15. Quand est-ce que je peux t'appeler ?`;
  const hurt = accidentAsk(r, odd);
  if (hurt) return `${odd ? `Avant ta semaine, ${first}, je prends de tes nouvelles.` : `${first}, d'abord toi.`} Tu m'as écrit ${q} : ${hurt}`;
  const back = r.kind === "danger" ? "Si ça revient, appelle le 15 tout de suite." : IF_BACK;
  return odd ? `Avant ta semaine, ${first}, je prends de tes nouvelles. Tu m'as écrit ${q} : est-ce que ça va mieux ? As-tu pu en parler à un médecin ? ${back} Quand est-ce que je peux t'appeler ?`
    : `${first}, d'abord toi. Tu m'as écrit ${q} : comment tu te sens aujourd'hui ? ${back} Parles-en à un médecin avant ta prochaine séance, et dis-moi quand je peux t'appeler.`;
}

/** Ce que l'écran du bilan dit avant tout le reste. @param {Said} said @param {import("../ai/health-read.js").HelpWho} [who] @returns {{ title: string, text: string, tone: 'danger'|'info' }} */
export function bilanNotice(said, who = {}) {
  const r = said.read, first = "Prends de ses nouvelles avant de parler du reste : la réponse prête commence par là.";
  if (r.kind === "violence") { const n = harmNote(r, who); return { title: n.title, text: `${quoted(said.text)}. ${n.text}`, tone: "danger" }; }
  if (r.kind === "larmes") return { title: "Un moment difficile dans ses réponses", text: `${quoted(said.text)}. ${first}`, tone: "info" };
  if (r.kind === "proche") return { title: r.grief ? "Un moment difficile dans ses réponses" : "Quelqu'un de son entourage ne va pas bien", text: `${quoted(said.text)}. ${first}`, tone: "info" };
  const dark = saidDark(said);
  return { title: dark ? "Idées noires dans ses réponses" : r.kind === "danger" ? "Signe grave dans ses réponses" : "Ses réponses parlent de sa santé",
    text: `${quoted(said.text)}. ${dark ? "Le 3114 répond jour et nuit. " : r.kind === "danger" ? `Si ça ne va pas maintenant : ${r.mother ? "sa maternité, ou " : ""}le 15. ` : ""}${first}`, tone: "danger" };
}
