// @ts-check
/**
 * État d'un élève vu par le coach : dernière activité, phrase d'état (« Julie est en séance : 3 séries sur 16. »),
 * ton et icône. Respecte les consentements (rien de ce que l'élève ne partage pas n'apparaît).
 * La liste, la fiche et la file jugent avec les mêmes fonctions (C13) : silence (silence.js), douleurs (pains.js), alertes,
 * feu vert et argent (subjects.js), séances en présentiel pas notées (presence.js), propositions périmées
 * (`proposalExpired`). Un sujet que le coach a déjà traité, mais qui dure, le dit (« Relance envoyée mardi »).
 */
import { signed, plural } from "../lib/format.js";
import { fmtLong } from "../lib/dates.js";
import { fmtKg } from "./util.js";
import { zoneLabel } from "../domain/zones.js";
import { agenda, progressOf, deJour, easedOn, scheduleAt } from "./agenda.js";
import { metrics, plannedIn, sessionsCounted, weekTally } from "./metrics.js";
import { sessionInProgress, liveWords } from "./session.js";
import { rulesOf, clientOf, daysOf, programFor, todayOf, tzOf, dn, kn, gap, shift, mondayDn, isNum, isKey, roundTo, dayWord, dayKeyOf, awaitingInvite, inviteToSend, endDot, answersStudent, logsOf, visitsOf, twinOf, programStart, written } from "./util.js";
import { seanceNom, doneOf, deNom, low, lateTxt, latesTxt } from "./words.js";
import { arr } from "./ops.js";
import { noCheer } from "./said.js";
import { recordsOfDay, recordsWord } from "./records.js";
import { alertTitle, stillTitle, betterTitle } from "./alerts.js";
import { whyShared } from "./shared.js";
import { noRaise } from "./care.js";
import { flaggedAnswers } from "../domain/health.js";
import { sessionsUnseen } from "./reach.js";
import { isErased } from "./erased.js";
import { shownName } from "./names.js";
import { gestureWords, hiddenAs } from "./follow.js";
import { lastActivityAt, silenceOf, silenceTitle, silenceDone } from "./silence.js";
import { painsOf, painSentence } from "./pains.js";
import { alertsToSee, alertCovers, healthOf, clearedOf, clearedTitle, lossOf, clearanceOf, latePaymentsOf, owedTogether, sickTitle, spentForfaitOf } from "./subjects.js";
import { unnotedOpen, withoutUnsaid } from "./presence.js";
import { unsaidSaid } from "./week-said.js";
import { answersDay } from "./asks-day.js";

export { lastActivityAt } from "./silence.js";
export { answersStudent };

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/**
 * @typedef {{ tone:'ok'|'info'|'warn'|'danger', label:string,
 *   icon:'circle-check'|'info'|'triangle-alert'|'shield-alert'|'flame'|'trophy'|'dumbbell'|'moon'|'clock'|'send',
 *   sentence:string, detail:string, lastActivityAt:number|null }} ClientState
 */

/** @typedef {{ weeks:number, last:string|null, now:number, broken:boolean }} Regular */
/** @type {WeakMap<object, { client:Client, program:Program, today:string, value:Regular }>} */
const REGULAR = new WeakMap();
/**
 * Semaines d'affilée où tout le prévu a été fait : le vrai compte, sans plafond (C07), le même chez l'élève (Progrès) et chez
 * son coach (RC-13). Une semaine manque dès qu'une séance prévue n'y est pas faite (en présentiel, une séance pas notée
 * aussi : on ne félicite pas pour ce qu'on ne sait pas), ou, en rythme libre (« 3 séances par semaine, quand tu peux »),
 * dès qu'il en manque une. Ni comptées, ni cassées : les semaines où rien n'était prévu (pause du suivi, maladie, aucune
 * séance n'a eu lieu à cause du coach).
 * `weeks`, `last` : semaines finies, et le lundi de la dernière comptée (la félicitation d'un palier ne se dit qu'une fois) ;
 * `now` : avec la semaine en cours si elle est déjà complète ; `broken` : une séance y manque déjà.
 * @param {World} world @param {string} clientId @param {number} now @returns {Regular}
 */
export function regularWeeks(world, clientId, now) {
  const c = clientOf(world, clientId), program = c ? programFor(world, c.id) : null;
  if (!c || !program) return { weeks: 0, last: null, now: 0, broken: false };
  const days = daysOf(world, c.id), today = todayOf(c, now), t = dn(today);
  const memo = REGULAR.get(days);
  if (memo && memo.client === c && memo.program === program && memo.today === today) return memo.value;
  const mon = mondayDn(t);
  /** @param {number} a @param {number} b */
  const due = (a, b) => (b >= a ? plannedIn(c, program, days, kn(a), kn(b), today, { begun: true }) : { planned: 0, missed: [] });
  let weeks = 0;
  /** @type {string|null} */
  let last = null;
  for (let w = mon - 7; isKey(c.since) && w + 6 >= dn(c.since); w -= 7) {
    const all = due(w, w + 6), done = sessionsCounted(days, kn(w), kn(w + 6), today);
    if (all.missed.length || done < all.planned) break;
    if (!done) continue; // rien de prévu, rien de fait
    weeks++;
    last = last || kn(w);
  }
  const ag = agenda(c, program, days, rulesOf(world, c.id), now, { decisions: world.decisions });
  const goal = weekGoalOf(world, c, program, days, ag, today);
  const value = { weeks, last, now: weeks + (goal.of > 0 && goal.done >= goal.of && !goal.unsaid ? 1 : 0), broken: due(mon, t - 1).missed.length > 0 };
  REGULAR.set(days, { client: c, program, today, value });
  return value;
}

/**
 * Proposition devenue sans objet : une semaine allégée visait une semaine déjà finie (bilan resté sans réponse).
 * L'approuver écrirait dans le passé (semaine annotée « allégée » après coup) : elle n'est plus « à valider » nulle part.
 * @param {{ kind?: string, status?: string, data?: any }|null|undefined} d @param {string} today
 */
export function proposalExpired(d, today) {
  if (!d || d.status !== "proposee" || d.kind !== "semaine_allegee" || !d.data || !isKey(d.data.week) || !isKey(today)) return false;
  return gap(d.data.week, today) > 6;
}

/**
 * Séance notée des deux côtés (RC1-14) : la même hausse, proposée par chaque journal. Celle du journal qu'on lit (`visitsOf`) suffit.
 * @param {World} world @param {Client} c @param {import("../lib/types.js").Decision[]} all ses décisions @param {import("../lib/types.js").Decision} d
 */
function saidTwice(world, c, all, d) {
  if (d.family !== "progression" || !d.data || !isKey(d.data.date)) return false;
  const day = daysOf(world, c.id)[d.data.date], log = logsOf(day).find(l => l.id === d.data.logId), twin = log ? twinOf(day, log) : null;
  return !!log && !!twin && !visitsOf(day).includes(log) && all.some(x => x.data && x.data.logId === twin.id && x.data.itemId === d.data.itemId);
}

/**
 * Propositions d'un élève à trancher, les mêmes dans la file, la liste et la fiche : pas périmées, et rien qui cite ce que
 * l'élève ne partage pas, ou plus (`whyShared`, VE-10). Une hausse de charge attend, gardée telle quelle, tant que ses séances
 * n'ajoutent aucun poids (`noRaise`, ELV-06) : la retirer la ferait partir ensuite sans l'accord du coach.
 * @param {World} world @param {Client} c @param {string} today @returns {import("../lib/types.js").Decision[]}
 */
export function openProposals(world, c, today) {
  const all = arr(world.decisions).filter(d => d && d.clientId === c.id), open = all.filter(d => d.status === "proposee" && !proposalExpired(d, today) && whyShared(c, d) && !saidTwice(world, c, all, d));
  return open.some(d => d.kind === "hausse_charge") && noRaise(c, daysOf(world, c.id)) ? open.filter(d => d.kind !== "hausse_charge") : open;
}

/**
 * Phrase d'état d'un élève pour le coach.
 * @param {World} world @param {string} clientId @param {number} now @returns {ClientState}
 */
export function clientState(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return { tone: "info", label: "Inconnu", icon: "info", sentence: "Élève introuvable.", detail: "", lastActivityAt: null };
  const first = shownName(world, c) || "Ton élève";
  const days = daysOf(world, c.id);
  const today = todayOf(c, now);
  const last = lastActivityAt(world, c, now);
  const program = programFor(world, c.id);
  const detail = detailOf(world, c, now);
  /** @param {ClientState["tone"]} tone @param {string} label @param {ClientState["icon"]} icon @param {string} sentence @returns {ClientState} */
  const out = (tone, label, icon, sentence) => ({ tone, label, icon, sentence, detail, lastActivityAt: last });
  /** Ce que le coach a déjà fait, à la suite de la phrase : « Rappel envoyé mardi. » @param {string} t */
  const did = t => (t ? ` ${endDot(t)}` : "");
  // Alerte signalée par l'élève (K1), puis douleur forte : « Sécurité » tant que le coach ne les a pas vues, quels que
  // soient leur date, le consentement et l'état du suivi, comme leur carte en tête de file (VE-01).
  const al = alertsToSee(world, c, now).find(x => !x.seen);
  if (al) return out("danger", "Sécurité", "shield-alert", endDot(al.still ? (al.better && al.better.how === "oui" ? betterTitle : stillTitle)(al.alert.kind, first, al.date, today) : `${alertTitle(al.alert.kind, first)} ${dayWord(al.date, today)}`));
  const pains = painsOf(world, c, now);
  const severe = pains.find(p => p.shown && p.note.severe);
  if (severe) return out("danger", "Sécurité", "shield-alert", painSentence(severe, first, today));
  if (c.status === "en_pause") return out("info", "En pause", "moon", pauseSentence(c, first, today));
  if (c.status === "termine") return out("info", "Terminé", "moon", isErased(c) ? `${first} a effacé son compte.` : c.endedBy === "eleve" ? `${first} a arrêté son suivi.` : `Suivi terminé avec ${endDot(first)}`);
  if (inviteToSend(c, days)) return out("info", "À envoyer", "send", "Invitation prête, pas encore envoyée.");
  if (awaitingInvite(c, days)) return out("info", "Invitation envoyée", "clock", "Invitation envoyée, en attente de son arrivée.");
  // Sécurité
  const asked = healthOf(world, c, now), said = asked ? (asked.cleared !== null ? `${clearedTitle(first)}.` : `${first} a répondu « ${flaggedAnswers(c.health).word} » au questionnaire santé.`) : "";
  if (asked && asked.shown) return out("danger", "Sécurité", "shield-alert", said);
  const told = clearedOf(world, c, now); // feu vert dit par l'élève (EL1-07) : tant que sa carte est là
  if (told && told.shown) return out("danger", "Sécurité", "shield-alert", `${clearedTitle(first)}.`);
  // Douleur à partir du seuil : transmise quel que soit le consentement « forme », comme la carte Sécurité ; « Sécurité »
  // tant que sa carte est là. Plus légère, mais qui dure : « À surveiller ». Un sujet déjà traité mais qui dure passe
  // après ce qui attend encore le coach (`waiting`, plus bas), jamais dans « Tout roule ».
  const sharp = pains.find(p => p.shown && p.note.signal);
  if (sharp) return out("danger", "Sécurité", "shield-alert", painSentence(sharp, first, today));
  // Après la sécurité : une douleur signalée en pleine séance passe avant « 2 séries sur 9 » (la séance en direct se lit dessous).
  const live = sessionInProgress(world, c.id, now);
  if (live) return out("info", "En séance", "dumbbell", `${first} est en séance : ${liveWords(live).text}.`);
  const loss = lossOf(world, c, now), clearance = clearanceOf(world, c, now);
  const losing = `${first} perd plus de 1 % de son poids par semaine.`;
  if (loss && loss.shown) return out("danger", "Sécurité", "shield-alert", losing);
  const dull = pains.find(p => p.shown);
  if (dull) return out("warn", "À surveiller", "triangle-alert", painSentence(dull, first, today));
  const needsGo = clearance && clearance.talk ? `${first} doit en parler à un professionnel de santé : ses séances restent douces.` : `${first} attend le feu vert d'un médecin : ses séances restent douces.`;
  const goLabel = clearance && clearance.talk ? "Avis attendu" : "Feu vert attendu";
  if (clearance && clearance.shown) return out("warn", goLabel, "triangle-alert", needsGo);
  if (days[today] && days[today].sick) return out("info", "Malade", "moon", `${sickTitle(first)}.`); // (EL1-18)
  // Nouvel élève : arrivé (invitation ouverte) il y a moins de 3 jours
  const joined = c.invite && isNum(c.invite.joinedAt) ? dayKeyOf(c.invite.joinedAt, tzOf(c)) : c.since;
  if (joined && gap(joined, today) < 3 && gap(joined, today) >= 0) return out("info", "Vient d'arriver", "info", endDot(`${first} a rejoint ton suivi ${dayWord(joined, today)}`));
  // Décrochage : la règle de la carte (silence.js).
  const quiet = silenceOf(world, c, now);
  const silent = quiet ? `${endDot(silenceTitle(quiet, first))}${did(silenceDone(world, quiet, first, now))}` : "";
  const contact = quiet && hiddenAs(world, /** @type {any} */ ({ id: quiet.id, follow: quiet.follow }), now) === "suivi" ? quiet.follow.gestures[quiet.follow.gestures.length - 1] : null;
  if (quiet && !contact) return out("warn", "À relancer", "triangle-alert", silent);
  const ag = program ? agenda(c, program, days, rulesOf(world, c.id), now, { decisions: world.decisions }) : null;
  // Question sans réponse : la même que la carte « Question » de la file. « Pas besoin de réponse » la ferme ; un
  // nouveau message de l'élève la rouvre.
  if (unansweredOf(world, c.id, now).length) return out("warn", "Question", "clock", `${first} attend ta réponse.`);
  // Sujets ouverts (C-P2-8) : passent avant « Record » et « Tout roule ».
  const props = openProposals(world, c, today);
  const strat = props.find(d => d.family !== "progression");
  if (strat) return out("info", "À valider", "clock", `${first} : ${low(strat.title)}, à valider.`);
  if (props.length) return out("info", "À valider", "clock", props.length > 1 ? `${props.length} hausses de charge à valider.` : "Hausse de charge à valider.");
  if (arr(world.checkins).some(k => k && k.clientId === c.id && k.status === "a_valider" && k.answers)) return out("info", "Bilan", "clock", `Bilan ${deNom(first)} à valider.`);
  const lates = latePaymentsOf(world, c, now), spent = spentForfaitOf(world, c, now);
  // Un paiement, ou plusieurs : leur total, comme la carte, la fiche et Activité (jamais le premier seulement).
  const owes = () => { const { total, n, first: x, follow } = owedTogether(lates); return out("warn", "Paiement", "triangle-alert", `${n > 1 ? latesTxt(total, n) : lateTxt(x.payment.amount, x.late)}.${did(gestureWords(world, follow, now, "rappel"))}`); };
  if (lates.some(x => x.shown)) return owes();
  const forfait = spent ? `${spent.over > 0 ? `Forfait dépassé : ${plural(spent.over, "séance")} au-delà, encore ${spent.over > 1 ? "dues" : "due"}.` : "Forfait terminé, pas encore renouvelé."}${did(gestureWords(world, spent.follow, now, "rappel"))}` : "";
  if (spent && spent.shown) return out("warn", "Forfait", "triangle-alert", forfait);
  const unnoted = unnotedOpen(world, c, now).pop();
  if (unnoted) return out("warn", "À noter", "clock", `Séance ${deJour(unnoted.date, today)} pas ${unnoted.left ? "terminée" : "notée"}.`);
  // Déjà traités, mais toujours là (« À suivre » dans la file) : l'état le dit, avec ce qui a été fait.
  const care = alertsToSee(world, c, now).find(x => x.follow);
  if (care) return out("warn", "À surveiller", "triangle-alert", endDot(`${alertTitle(care.alert.kind, first)} ${dayWord(care.date, today)}`));
  if (pains.length) return out("warn", "À surveiller", "triangle-alert", painSentence(pains[0], first, today));
  if (asked) return out("warn", "Message envoyé", "clock", `${said}${did(gestureWords(world, asked.follow, now, "relance"))}`);
  if (clearance) return out("warn", goLabel, "clock", needsGo);
  if (loss) return out("warn", "À surveiller", "triangle-alert", losing);
  if (contact) return out("warn", contact.how === "relancer" ? "Relance envoyée" : contact.how === "vu" ? "À suivre" : "Message envoyé", "clock", silent);
  if (lates.length) return owes();
  if (spent) return out("warn", "Forfait", "clock", forfait);
  const pp = program && !c.nextProgram ? progressOf(c, program, today, days) : null;
  if (pp && (pp.over || pp.daysLeft <= 7)) {
    const since = gap(pp.endsOn, today);
    return out("info", "Fin de programme", "clock", pp.over ? `Programme terminé ${since === 1 ? "hier" : `depuis ${since} jours`}.`
      : pp.daysLeft === 0 ? "Programme : dernier jour aujourd'hui." : `Programme : fin ${pp.daysLeft === 1 ? "demain" : `dans ${pp.daysLeft} jours`}.`);
  }
  if (!ag) return out("info", "Sans programme", "info", `${first} attend son programme.`);
  // Bravo
  for (const date of [today, shift(today, -1)]) {
    const recs = recordsOfDay(days[date]); // même compte que la carte « Bravo » et le fil (NC-09)
    if (recs.length && !noCheer(world, c, date)) return out("ok", "Record", "trophy", `${first} a battu ${recordsWord(recs.length)} ${date === today ? "aujourd'hui" : "hier"}.`);
  }
  const td = ag.today;
  if (td.kind === "faite" && !td.abandoned) return out("ok", "Séance faite", "circle-check", `Séance faite aujourd'hui : ${td.name}.`);
  // App sur un autre téléphone (V1) : ses séances sans le coach n'arrivent pas ici. Ni « 0 séance », ni « Tout roule ».
  if (sessionsUnseen(world, c)) return out("info", "Sur son téléphone", "info", `${first} suit son programme sur son téléphone : en démo, rien n'en arrive ici.`);
  const streak = regularWeeks(world, c.id, now);
  if (streak.now >= 4 && !streak.broken) return out("ok", "Régularité", "flame", `${first} n'a manqué aucune séance depuis ${streak.now} semaines.`);
  // La semaine : le compteur que voit l'élève (`weekGoal`, une seule règle), dit dès qu'une séance compte.
  const goal = program ? weekGoalOf(world, c, program, days, ag, today) : null;
  const week = goal && goal.done > 0 && goal.text ? `${goal.said} cette semaine${goal.unsaid ? `, ${unsaidSaid(goal.unsaid)}` : ""}` : "";
  // Séance du jour pas encore faite : c'est elle qu'on nomme (« Séance B prévue aujourd'hui. »), jamais la suivante.
  // « Prochaine séance » seulement un jour sans séance (la première séance d'un nouvel élève, possible dès aujourd'hui,
  // reste au jour prévu), ou une fois celle du jour faite (« Séance faite aujourd'hui » plus haut).
  if (td.kind === "seance" && !td.first && !td.inProgress) {
    const what = td.optional ? `rattrapage possible aujourd'hui (${seanceNom(td.name)})` : `${seanceNom(td.name)} prévue aujourd'hui`;
    return out("ok", "Tout roule", "circle-check", `Tout roule : ${what}${week ? `, déjà ${week}` : ""}.`);
  }
  if (week) return out("ok", "Tout roule", "circle-check", `Tout roule : ${week}.`);
  if (ag.next) return out("ok", "Tout roule", "circle-check", `Tout roule : prochaine séance ${dayWord(ag.next.date, today)} (${seanceNom(ag.next.name)}).`);
  return out("ok", "Tout roule", "circle-check", "Tout roule.");
}

/** Message lié à la santé (douleur, signe grave) : `ref` posé par la carte Sécurité ou par « J'ai mal ». @param {import("../lib/types.js").Message} m */
const aboutHealth = m => !!m.ref && m.ref.type === "alerte";
/** De quel sujet de santé il s'agit : une douleur, sa zone (notée un autre jour, c'est la même) ; sinon, le signalement. @param {import("../lib/types.js").Message} m */
const aboutWhat = m => String(m.ref && m.ref.id).replace(/^pain_\d{4}-\d{2}-\d{2}_/, "pain_");

/**
 * Messages d'un élève sans réponse, dans l'ordre, la règle de la carte « Question » : après le dernier message du coach qui
 * vaut réponse (`answersStudent` : ni envoi groupé, ni réponse de bilan), texte, note vocale ou photo, sans les simples
 * « merci », ni ceux que porte une alerte encore active (`covered`, carte Sécurité). Une réponse partie d'une carte
 * Sécurité ne ferme que ce dont elle parle (RC1-18) : après un mot sur le dos, la gêne à l'épaule et « Je peux décaler
 * vendredi ? » attendent toujours.
 * « Ok samedi », quand le coach vient de demander un jour, est une réponse, pas un simple « ok » (asks-day.js, V5C-11).
 * @param {import("../lib/types.js").Message[]} list ses messages @param {number} now @param {{ has: (id: string) => boolean }} covered
 */
export function openMessages(list, now, covered) {
  let any = 0;
  /** Dernière réponse à chaque sujet de santé. @type {Map<string, number>} */
  const health = new Map();
  for (const m of list) if (answersStudent(m) && written(m.at, now)) { if (aboutHealth(m)) health.set(aboutWhat(m), Math.max(health.get(aboutWhat(m)) || 0, m.at)); else any = Math.max(any, m.at); }
  /** Le coach venait de demander ce jour. @param {import("../lib/types.js").Message} m */
  const answers = m => { let q = null; for (const x of list) if (answersStudent(x) && x.at < m.at && (!q || x.at > q.at)) q = x; return !!q && answersDay(q.text, m.text); };
  return list.filter(m => m.from === "eleve" && written(m.at, now) && m.at > (aboutHealth(m) ? Math.max(any, health.get(aboutWhat(m)) || 0) : any) && ["texte", "vocal", "photo"].includes(m.kind)
    && !(m.kind === "texte" && isAck(m.text) && !answers(m)) && !covered.has(m.id)).sort((a, b) => a.at - b.at);
}

/**
 * Messages de l'élève qui attendent une réponse (`openMessages`), comme la carte « Question » de la file. Vide quand le
 * coach a dit « Pas besoin de réponse » (carte `c-q-<dernier message>` faite) ; un nouveau message de l'élève change la
 * carte et rouvre la question. « Plus tard » ne ferme rien : la question attend toujours.
 * @param {World} world @param {string} clientId @param {number} now @returns {import("../lib/types.js").Message[]}
 */
export function unansweredOf(world, clientId, now) {
  const c = clientOf(world, clientId);
  if (!c) return [];
  const pending = openMessages(arr(world.messages).filter(m => m && m.clientId === c.id), now, alertCovers(world, c));
  if (!pending.length) return [];
  const st = world.cards && world.cards[`c-q-${pending[pending.length - 1].id}`];
  return st && isNum(st.done) ? [] : pending;
}

/** Accusé de réception pur (« merci », « ok »…) : n'appelle pas de réponse. @param {string|undefined} t */
export function isAck(t) {
  if (typeof t !== "string") return false;
  const s = t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return true;
  return /^(merci( beaucoup| bien| a toi| encore)?( coach)?|ok( merci)?|okay|d accord( merci)?|top( merci)?|super( merci)?|parfait( merci)?|genial|cool|ca marche( merci)?|yes|oui|bien recu|recu|nickel|bonne soiree|bonne journee|a demain|merci pour tout|(ok )?ca (marche|roule|me va)|lol|mdr|ptdr|(ha)+h?|(hi)+|compris|entendu|c est note|note|pas de (souci|probleme)s?|ok (ca marche|compris|entendu|pas de souci))( [a-z]+)?$/.test(s) && s.split(" ").length <= 5;
}

/**
 * Détail de la fiche : « Semaine 6 · 3 séances sur 3 · poids −0,4 kg/sem. · genou à ménager ». La semaine : le même
 * compteur que l'élève voit dans Séances (`weekGoal`) : « Semaine 1 · 0 séance sur 2 possibles » le jour d'arrivée.
 * @param {World} world @param {Client} c @param {number} now
 */
function detailOf(world, c, now) {
  const today = todayOf(c, now);
  const parts = [];
  if (c.since) parts.push(`Semaine ${Math.max(1, Math.floor(gap(c.since, today) / 7) + 1)}`);
  const program = programFor(world, c.id);
  if (program) {
    const goal = sessionsUnseen(world, c) ? null : weekGoal(world, c.id, now); // ses séances n'arrivent pas ici : pas de « 0 sur 3 »
    if (goal && goal.text) parts.push(goal.text);
    const consent = c.consent || /** @type {any} */ ({});
    if (consent.corps !== false) {
      const m4 = metrics(c, daysOf(world, c.id), shift(today, -27), today, { program, today, viewer: "coach" });
      if (isNum(m4.weightSlope)) parts.push(`poids ${signed(roundTo(m4.weightSlope, 1))} kg/sem.`);
      else if (isNum(m4.weightLast)) parts.push(`poids ${fmtKg(m4.weightLast)}`);
    }
  }
  const zones = c.health && Array.isArray(c.health.zones) ? c.health.zones : [];
  if (zones.length && (!c.consent || c.consent.forme !== false)) parts.push(`${zones.map(z => zoneLabel(z.zone).toLowerCase()).join(", ")} à ménager`);
  return parts.join(" · ").replace(/ +/g, " ");
}


/**
 * Suivi en pause, en une phrase (liste des élèves, fiche) : « Suivi en pause jusqu'au lundi 4 janvier : rien de prévu
 * pour Julie. » ; reprise prévue atteinte : « Reprise prévue aujourd'hui, à confirmer : le suivi de Julie est encore en
 * pause. » ; sans date : « Suivi en pause, sans date de reprise : rien de prévu pour Julie. »
 * @param {Client} c @param {string} first @param {string} today
 */
function pauseSentence(c, first, today) {
  const until = isKey(c.pausedUntil) ? /** @type {string} */ (c.pausedUntil) : null;
  if (!until) return endDot(`Suivi en pause, sans date de reprise : rien de prévu pour ${first}`);
  if (until > today) return endDot(`Suivi en pause jusqu'au ${fmtLong(until)} : rien de prévu pour ${first}`);
  return `Reprise prévue ${until === today ? "aujourd'hui" : `le ${fmtLong(until)}`}, à confirmer : le suivi ${deNom(first)} est encore en pause.`;
}

/**
 * Ce qui est prévu aujourd'hui, en une ligne, vu par le coach (fiche, file « À traiter ») : la même chose que ce que
 * voit l'élève, d'après l'agenda. Première séance proposée dès aujourd'hui un jour de repos (`today.first`) : « Première
 * séance prévue demain (Séance C), possible dès aujourd'hui », jamais « Prévu aujourd'hui » (NC-05) ; rattrapage :
 * « Rattrapage possible aujourd'hui : Séance B ».
 * @param {import("./agenda.js").AgendaToday} t @param {string} today
 * @param {{ date:string, name:string }|null} next prochaine séance prévue (agenda : `next`)
 */
export function todayTitle(t, today, next) {
  const name = t.name || "séance";
  if (t.paused) return t.resumeOn === undefined ? "Suivi terminé : rien de prévu" : "Suivi en pause : rien de prévu aujourd'hui";
  if (t.waiting) return "Rien de prévu avant son arrivée";
  if (t.kind === "faite") return `${t.abandoned ? "Séance arrêtée" : "Séance faite"} aujourd'hui : ${name}`;
  if (t.kind === "seance" && t.inProgress) return `En séance : ${name}`;
  if (t.kind === "seance" && t.first) return next ? `Première séance prévue ${dayWord(next.date, today)} (${next.name}), possible dès aujourd'hui` : `Première séance possible dès aujourd'hui : ${name}`;
  if (t.kind === "seance" && t.optional) return `Rattrapage possible aujourd'hui : ${name}`;
  if (t.kind === "seance") return `Prévu aujourd'hui : ${name}`;
  if (t.sick) return "Malade : repos aujourd'hui";
  return "Repos aujourd'hui";
}

/**
 * Le compteur de la semaine (lundi → dimanche), en mots : `done` séances qui comptent face à l'objectif. Une seule
 * règle pour l'élève (Séances) et le coach (fiche, phrase d'état) : voir `weekGoal`.
 * - Rythme fixe : les jours de séance de l'agenda (déplacements compris), sans les rattrapages proposés ni les jours
 *   malades ; une séance faite un jour de repos, ou en plus dans la journée, ne change pas l'objectif (`o.planned` dit
 *   si la séance faite ce jour-là était prévue), sauf la toute première, proposée dès l'arrivée.
 * - Rythme libre (`o.perWeek`) : n séances, au plus une par jour suivi dans la semaine (`o.live`).
 * - Avant la toute première séance (EN-14) : un jour passé sans séance ne compte pas (`before`), la première séance
 *   proposée dès aujourd'hui un jour de repos compte (`firstToday`) : « 0 séance sur 2 possibles ».
 * - Plus de séances que prévu : « 4 séances faites (3 prévues) » ; rien de prévu : « 1 séance faite », sinon "".
 * `of` : le total de la barre de progression.
 * @param {{ kind:string, status?:string, optional?:boolean, catchup?:boolean, sick?:boolean, before?:boolean, date?:string }[]} week
 * @param {number} done séances qui comptent (`sessionsCounted`) @param {boolean} firstToday
 * @param {{ planned?: (d: any) => boolean, perWeek?: number, live?: number, of?: number }} [o] `of` : le prévu de la semaine, déjà
 *   compté (`weekGoal`) ; sinon les jours de `week`
 * @returns {{ text:string, of:number, done:number, possible:boolean }}
 */
export function weekCount(week, done, firstToday, o = {}) {
  const pl = o.planned;
  /** @param {any} d */
  const counts = d => d.kind === "seance" && !d.optional && !d.catchup && !d.sick && (d.status !== "faite" || !pl || pl(d));
  const before = week.filter(d => counts(d) && d.before).length;
  const possible = before > 0 || firstToday;
  const of = isNum(o.of) ? /** @type {number} */ (o.of) + (firstToday ? 1 : 0) : isNum(o.perWeek) ? Math.max(0, Math.min(/** @type {number} */ (o.perWeek), isNum(o.live) ? /** @type {number} */ (o.live) : 7))
    : Math.max(0, week.filter(counts).length - before) + (firstToday ? 1 : 0);
  const n = Math.max(0, Math.round(isNum(done) ? done : 0));
  const made = n > 1 ? `${n} séances faites` : n === 1 ? "1 séance faite" : "";
  if (possible) {
    if (n > of || of === 0) return { text: made, of: Math.max(n, of), done: n, possible };
    return { text: `${doneOf(n, of)} ${of > 1 ? "possibles" : "possible"}`, of, done: n, possible };
  }
  return { text: of > 0 ? doneOf(n, of) : made, of, done: n, possible };
}

/**
 * Objectif de la semaine d'un élève et où il en est : le compteur de Séances (élève) et de la fiche (coach), calculé
 * ici seulement (NC-05). Voir `weekCount`.
 * Avec le coach, une séance que personne n'a notée n'est ni faite ni manquée, elle est dite : « 1 séance sur 1, 1 pas notée », comme
 * au bilan et dans Tendances (VC-12, V5C-07). `said` : le compte seul ; `unsaid` : combien de séances pas notées ; `ahead` : combien
 * sont encore à venir.
 * @param {World} world @param {string} clientId @param {number} now
 * @returns {WeekGoal}
 */
export function weekGoal(world, clientId, now) {
  const c = clientOf(world, clientId);
  const program = c ? programFor(world, clientId) : null;
  if (!c || !program || !Array.isArray(program.sessions) || !program.sessions.length) return { text: "", of: 0, done: 0, possible: false };
  const days = daysOf(world, c.id);
  return weekGoalOf(world, c, program, days, agenda(c, program, days, rulesOf(world, c.id), now, { decisions: world.decisions }), todayOf(c, now));
}

/** @typedef {{ text:string, of:number, done:number, possible:boolean, said?:string, unsaid?:number, ahead?:number }} WeekGoal */
/**
 * @param {World} world @param {Client} c @param {Program} program @param {Record<string, Day>} days @param {import("./agenda.js").Agenda} ag
 * @param {string} today @returns {WeekGoal}
 */
function weekGoalOf(world, c, program, days, ag, today) {
  const week = ag.week;
  if (!week.length) return { text: "", of: 0, done: 0, possible: false };
  // Le compte du bilan et de Progrès (`weekTally`), semaine entière. Programme ou jours changés en route, maladie, pause,
  // arrivée un jeudi : la fiche, Séances, Progrès et le bilan donnent le même total.
  const t = withoutUnsaid(world, c, weekTally(c, program, days, week[0].date, today)), first = !!(ag.today.first && ag.next), eve = shift(today, 1);
  // La première séance, proposée la veille d'un jour prévu : en avance, c'est l'une ou l'autre, jamais les deux de suite (`easedOn`, EL1-16).
  const either = first && week.some(d => d.date === eve) && easedOn(c, x => scheduleAt(program, kn(x)), /** @type {any} */ ({ ...days, [today]: { ...days[today], sessions: [{ status: "faite" }] } }), dn(eve), dn(programStart(c, program).key || today), today);
  const r = weekCount(week, t.done, first, { of: t.planned - (either ? 1 : 0) });
  // Encore possible cette semaine, la première séance proposée dès aujourd'hui comprise : un samedi d'arrivée, une séance, pas « lundi ».
  const ahead = Math.max(0, Math.min((t.ahead || 0) + (first ? 1 : 0) - (either ? 1 : 0), r.of - r.done));
  return { ...r, said: r.text, ...(ahead ? { ahead } : {}), ...(t.unsaid ? { unsaid: t.unsaid, text: [r.text, unsaidSaid(t.unsaid, !r.text)].filter(Boolean).join(", ") } : {}) };
}
