// @ts-check
/**
 * Ce que l'élève a écrit de sa santé, lu pour son coach (ELV-02, ELV-03) : la même lecture que ses propres écrans (`healthRead`,
 * src/ai/health-read.js), jamais une autre liste de mots. Un message, un mot de fin de séance ou un bilan qui parle de cœur, de
 * souffle, de malaise ou de tête qui tourne : des nouvelles d'abord. Jamais « Bonne question » ni « Super semaine », pas de bravo
 * à côté, et le copilote n'écrit pas (`ref.care`) : textes fixes, que le coach relit. Pur : tout vient des arguments.
 */
import { healthRead, isAlarm, mustCare, worstOf } from "../ai/health-read.js";
import { activeAlertsOf } from "./alerts.js";
import { painListOf } from "./readiness.js";
import { daysOf, logsOf, dayKeyOf, tzOf } from "./util.js";
import { arr } from "./ops.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../ai/health-read.js").HealthRead} HealthRead */
/** Un texte de l'élève et ce qu'il dit de sa santé. @typedef {{ text: string, read: HealthRead }} Said */

/** Le texte le plus sérieux, s'il demande des nouvelles avant toute autre réponse ; sinon null. @param {readonly unknown[]} texts @returns {Said|null} */
export function newsFirst(texts) {
  const hit = worstOf(texts);
  return hit && mustCare(hit.read) ? hit : null;
}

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

/** Les mots laissés avec les douleurs de ce jour (« J'ai mal », forme du jour) : « ça me lance, et j'ai la tête qui tourne ». @param {import("../lib/types.js").Day|null|undefined} day @returns {string[]} */
export const painWords = day => painListOf(day && day.readiness).flatMap(p => (p.note ? [p.note] : []));

/**
 * Ce jour-là, pas de bravo : un signe signalé, ou un mot (de séance, d'une douleur) qui en parle. Des records n'effacent pas
 * « la tête qui tourne à la fin ». @param {World} world @param {Client} c @param {string} date
 */
export function noCheer(world, c, date) {
  const day = daysOf(world, c.id)[date];
  return activeAlertsOf(day).length > 0 || painWords(day).some(x => isAlarm(healthRead(x))) || logsOf(day).some(l => sessionWords(world, c.id, l).some(x => isAlarm(healthRead(x.text))));
}

/** Depuis ce jour, l'élève a-t-il écrit que ça n'allait pas, pour lui ou pour un proche ? On prend des nouvelles, on ne relance pas. @param {World} world @param {Client} c @param {string} from @param {number} now */
export function wroteUnwell(world, c, from, now) {
  const tz = tzOf(c);
  return arr(world.messages).some(m => {
    if (!m || m.clientId !== c.id || m.from !== "eleve" || !m.text || m.at > now || dayKeyOf(m.at, tz) < from) return false;
    const r = healthRead(m.text);
    return mustCare(r) && !!r && r.kind !== "si";
  });
}

/* ═════════════ Les réponses toutes prêtes ═════════════ */

const IF_BACK = "Si ça revient, arrête l'effort et assieds-toi ; si ça ne passe pas en quelques minutes, appelle le 15.";

/** Idées noires : la même réponse, écrites dans le fil ou signalées. @param {string} first */
export const darkNews = first => [
  `${first}, merci de me l'avoir dit. Je suis là. Est-ce que je peux t'appeler maintenant ? Et à tout moment, le 3114 répond, jour et nuit, gratuitement.`,
  `${first}, j'ai bien lu ce que tu m'as écrit, et ça compte pour moi. Dis-moi quand je peux t'appeler. Si c'est trop dur en attendant, appelle le 3114 : il répond jour et nuit, gratuitement.`,
];

/** Une peur, sans aucun signe : écouter d'abord. @param {string} first */
export const fearNews = first => [
  `Je comprends, ${first}, et tu as bien fait de me le dire. On avance à ton rythme, et on adapte ce qu'il faut. Qu'est-ce qui te fait le plus peur ?`,
  `Merci de me le dire, ${first}. Je suis là pour ça : dis-moi ce qui t'inquiète le plus, on le regarde ensemble avant ta prochaine séance.`,
];

/**
 * Réponse à un message qui parle de santé, deux tournures : comment ça va, quoi faire si ça revient (la conduite que l'app a
 * montrée à l'élève), quand s'appeler. Jamais une phrase d'exercice ni d'organisation.
 * @param {HealthRead} r @param {string} first @returns {string[]}
 */
export function newsReplies(r, first) {
  if (r.kind === "danger" && r.danger === "idees_noires") return darkNews(first);
  if (r.kind === "danger") return [
    `${first}, j'ai bien lu ton message. Comment tu te sens maintenant ? Si ça revient, appelle le 15 tout de suite. Avant de reprendre, demande l'avis d'un médecin. Quand est-ce que je peux t'appeler ?`,
    `Bonjour ${first}, je prends de tes nouvelles : ça va mieux ? Si ça recommence, c'est le 15, sans attendre. Vois un médecin avant ta prochaine séance, et dis-moi quand t'appeler.`,
  ];
  if (r.kind === "alerte" && r.malaise) return [
    `${first}, j'ai bien lu ton message. Comment tu te sens maintenant ? ${IF_BACK} Dis-moi quand je peux t'appeler : on en parle avant ta prochaine séance.`,
    `Bonjour ${first}, merci de me l'avoir dit. Est-ce que ça va mieux ? La séance peut attendre. ${IF_BACK} Quand est-ce que je peux t'appeler ?`,
  ];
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
  if (r.kind === "si") return [
    `Je comprends, ${first}, et tu as bien fait de me le dire. Est-ce que ça t'est déjà arrivé ? Si un jour ça t'arrive : arrête l'effort, assieds-toi, et appelle le 15 si ça ne passe pas en quelques minutes. On en parle avant ta prochaine séance.`,
    `Merci de m'en parler, ${first}. On avance à ton rythme. Si ça t'est déjà arrivé, vois un médecin avant de reprendre. Et si ça t'arrive pendant l'effort : arrête-toi, assieds-toi, et appelle le 15 si ça ne passe pas en quelques minutes.`,
  ];
  return fearNews(first);
}

/** Les mots de l'élève, cités (140 caractères au plus, coupés à un mot). @param {string} text */
export function quoted(text) {
  let t = text.replace(/\s+/g, " ").trim().replace(/[.!…:;,\s]+$/, "");
  if (t.length > 140) t = `${t.slice(0, 139).replace(/\s+\S*$/, "")}…`;
  return `« ${t} »`;
}

/** Début de la réponse à un bilan dont une réponse parle de santé : des nouvelles d'abord, avec ses mots. @param {Said} said @param {string} first @param {boolean} odd  l'autre tournure */
export function bilanNews(said, first, odd) {
  const r = said.read, q = quoted(said.text);
  if (saidDark(said)) return `${first}, avant tout : comment tu vas ? Ce que tu m'as écrit compte pour moi. Dis-moi quand je peux t'appeler. Et à tout moment, le 3114 répond, jour et nuit, gratuitement.`;
  if (r.kind !== "danger" && r.kind !== "alerte") return newsReplies(r, first)[odd ? 1 : 0];
  const back = r.kind === "danger" ? "Si ça revient, appelle le 15 tout de suite." : IF_BACK;
  return odd ? `Avant ta semaine, ${first}, je prends de tes nouvelles. Tu m'as écrit ${q} : est-ce que ça va mieux ? As-tu pu en parler à un médecin ? ${back} Quand est-ce que je peux t'appeler ?`
    : `${first}, d'abord toi. Tu m'as écrit ${q} : comment tu te sens aujourd'hui ? ${back} Parles-en à un médecin avant ta prochaine séance, et dis-moi quand je peux t'appeler.`;
}

/** Ce que l'écran du bilan dit avant tout le reste. @param {Said} said @returns {{ title: string, text: string, tone: 'danger'|'info' }} */
export function bilanNotice(said) {
  const r = said.read, first = "Prends de ses nouvelles avant de parler du reste : la réponse prête commence par là.";
  if (r.kind === "proche") return { title: r.grief ? "Un moment difficile dans ses réponses" : "Quelqu'un de son entourage ne va pas bien", text: `${quoted(said.text)} ${first}`, tone: "info" };
  const dark = saidDark(said);
  return { title: dark ? "Idées noires dans ses réponses" : r.kind === "danger" ? "Signe grave dans ses réponses" : "Ses réponses parlent de sa santé",
    text: `${quoted(said.text)} ${dark ? "Le 3114 répond jour et nuit. " : r.kind === "danger" ? "Si ça ne va pas maintenant : le 15. " : ""}${first}`, tone: "danger" };
}
