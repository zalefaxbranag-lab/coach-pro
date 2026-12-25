// @ts-check
/**
 * Les messages de tous les jours, dans le fil du coach (« Séance faite ! », « J'ai battu mon record », « Tu as reçu mon paiement ? »,
 * « Je mange quoi ce soir ? ») : la réponse prête s'appuie sur ce que l'app sait à cet instant (la séance faite, le record, la prochaine
 * séance, le paiement noté), au lieu de « Bien reçu, je regarde ».
 * - Plusieurs sujets : la question d'abord, et ce qui reste est annoncé (« j'ai bien lu le reste »), jamais ignoré.
 * - Jamais une promesse que l'app ne tient pas : ni heure dans l'agenda, ni facture, ni vidéo dans le fil. Un paiement n'est « bien reçu »
 *   que si le coach l'a noté.
 * - Une raison de prudence (grossesse, moins de 18 ans, rapport difficile à la nourriture, poids déjà bas) : ni bravo pour des kilos, ni
 *   conseil de repas ou de pesée. Ce que le coach ne sait pas (une grossesse dite en privé) ne se devine pas non plus. Un poids que
 *   l'élève cache dans son app ne se cite pas.
 * - Rien de sûr : null, et la réponse ordinaire prend la suite. Ni genre supposé, ni avis médical. Deux ou trois tournures par sujet.
 * Le sujet se lit dans day-topics.js. Lus avant, ailleurs : les signes, les gênes et les peurs (`healthRead`), ce qui pèse
 * (heavy-replies.js), la maladie et les jours à changer (move-ask.js), le temps qui manque (short-ask.js). Pur : aucune horloge.
 */
import { agenda, deJour, scheduleOf } from "./agenda.js";
import { DAYS } from "./asks-day.js";
import { topicsIn, sentencesOf, asked, foodsIn, readAs, weightSaid, DAY_NAMES, FOODS } from "./day-topics.js";
import { dayHint } from "./move-ask.js";
import { careOf, noRaise, NO_SCALE } from "./care.js";
import { currentCheckin, checkinOpen, checkinId, weeklyDay } from "./checkin.js";
import { exerciseIn } from "./hard-replies.js";
import { measureLines, measureWin, winSaid } from "./measures.js";
import { coachNutrition } from "./nutrition.js";
import { paymentsOf } from "./payments.js";
import { painListOf, painsToFollow, zoneTon } from "./readiness.js";
import { recordsOfDay, recordsList } from "./records.js";
import { BREAK_DAYS } from "./reprise.js";
import { hasShort, isWarmBlock } from "./session.js";
import { coachDays, coachPainDays, coachSees } from "./shared.js";
import { isAck } from "./state.js";
import { studentAway } from "./reach.js";
import { hidesWeight, lastWeighIn } from "./weight.js";
import { daysOf, programFor, rulesOf, todayOf, shift, gap, isKey, isNum, inPersonOn, dayWord, wdn, dn, num, endDot, written } from "./util.js";
import { seanceNom, low } from "./words.js";
import { dayName, fmtDM } from "../lib/dates.js";
import { queNom } from "../lib/elision.js";
import { cap, eur, joinFr, plural } from "../lib/format.js";
import { getExercise } from "../domain/exercises.js";
import { talkPending } from "../domain/health.js";
import { cycleShared, cycleFeltShared } from "../domain/cycle-day.js";
import { plainOf } from "../domain/beginner.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("./agenda.js").AgendaDay} AgendaDay */
/** Les débuts de phrase, ou l'excuse quand l'élève attend depuis trop longtemps. @typedef {{ hey: string, ok: string, easy: string, bravo: string, thanks: string, glad: string, brave: string }} Openings */
/**
 * La réponse à une question générale, ou "" (ai/coach-know.js). `food` : rien sur les repas ni le poids ; `calm` : un avis médical est
 * attendu, rien sur l'effort non plus ; `met` : ses séances se font avec son coach.
 * @typedef {(text: string, limits: { food?: boolean, calm?: boolean, met?: boolean }) => string} Knows
 */
/** Ce que les réponses savent. `s` : la phrase lue, sans accents ; `f` : son prénom. @typedef {ReturnType<typeof factsOf> & Openings & { s: string, f: string, coach: string }} Know */

/**
 * Ce que l'app sait de cet élève à cet instant, calculé seulement quand une réponse le demande.
 * @param {World} world @param {Client} c @param {number} now
 */
function factsOf(world, c, now) {
  const today = todayOf(c, now), all = daysOf(world, c.id), program = programFor(world, c.id), rules = rulesOf(world, c.id);
  /** @type {AgendaDay[]|null} */
  let list = null;
  const days = () => (list = list || (program && (program.sessions || []).length ? agenda(c, program, all, rules, now, { decisions: world.decisions }).days : []));
  const waits = (/** @type {AgendaDay|undefined} */ d) => !!d && d.kind === "seance" && (d.status === "prevue" || d.status === "aujourdhui");
  const care = careOf(c, all, today), pains = () => coachPainDays(c, all, rules.painThreshold);
  return {
    c, today, program, solo: c.format !== "presentiel", remote: !c.format || c.format === "distance",
    /** Prudence sur la nourriture et le poids. Ce que ces réponses-là disent ne laisse rien deviner : une grossesse confiée en privé à
     * l'assistant (`care.priv`), son coach ne la connaît pas, et la réponse prête ne la lui apprend pas. */
    careful: !!care && NO_SCALE.includes(care.kind), minor: !!care && care.kind === "mineur",
    /** Enceinte, ou un bébé depuis peu, et son coach le sait : la sage-femme ou le médecin d'abord. */
    mother: !!care && care.kind === "grossesse" && !care.priv, hushed: !!care && !!care.priv,
    /** L'avis d'un médecin, ou d'un autre professionnel de santé, attendu avant ses vraies séances (questionnaire, alerte) : son coach le sait. */
    pending: (!!care && care.kind === "feu_vert") || (!(care && care.priv) && talkPending(c.health).length > 0),
    /** Cet avis attendu, ou un médicament pour le cœur ou la tension (questionnaire) : doucement sur le café et par forte chaleur. */
    get wary() { return this.pending || !!(c.health && c.health.answers && c.health.answers.coeur_tension === true); },
    /** Ce qu'une réponse générale ne doit pas dire à cet élève. @type {{ food: boolean, calm: boolean, met: boolean }} */
    limits: { food: !!care && NO_SCALE.includes(care.kind), calm: (!!care && ["grossesse", "feu_vert"].includes(care.kind)) || talkPending(c.health).length > 0, met: c.format === "presentiel" },
    builds: !!c.goal && ["prise_de_muscle", "force"].includes(c.goal.type), slims: !!c.goal && c.goal.type === "perte_de_poids",
    /** Rien de ce qu'il note n'arrive ici : ne jamais dire « je ne vois pas ta séance ». */
    away: studentAway(world, c),
    /** L'assistant de son app répond aux questions, sauf si le coach les a coupées. */
    helper: rules.assistant !== "saisies",
    /** Sa prochaine séance, aujourd'hui compris. */
    get next() { return days().find(d => d.date >= today && waits(d)) || null; },
    /** La suivante, après ce jour. @param {string} key */
    after: key => days().find(d => d.date > key && waits(d)) || null,
    /** Le jour d'agenda. @param {string} key */
    on: key => days().find(d => d.date === key),
    /** La séance faite aujourd'hui, sinon hier. */
    get done() { return [today, shift(today, -1)].map(k => days().find(d => d.date === k && d.status === "faite")).find(Boolean) || null; },
    /** Une séance commencée aujourd'hui, pas encore enregistrée. */
    get open() { return days().some(d => d.date === today && !!d.inProgress); },
    /** Les records du jour, sinon d'hier. */
    get records() { return [today, shift(today, -1)].map(k => recordsOfDay(all[k])).find(l => l.length) || []; },
    /** Séances faites et records des quatre dernières semaines. */
    get month() { const from = shift(today, -27), some = days().filter(d => d.date >= from && d.date <= today && d.status === "faite"); return { sessions: some.length, records: some.reduce((n, d) => n + recordsOfDay(all[d.date]).length, 0) }; },
    /** Sa dernière séance faite, avant aujourd'hui. */
    get lastDone() { return days().filter(d => d.date < today && d.status === "faite").map(d => d.date).pop() || ""; },
    /** Combien de séances par semaine prévoit son programme. */
    get perWeek() { if (!program) return 0; const sc = scheduleOf(program); return sc.mode === "fixe" ? sc.days.length : sc.perWeek; },
    get short() { return c.format !== "presentiel" && hasShort(world, c.id); },
    get raise() { return !noRaise(c, all); },
    /** Ce qui lui faisait mal ce jour-là : « ton genou », ou "". @param {string} key */
    painOn: key => { const p = painListOf((pains()[key] || {}).readiness).filter(x => x.score > 1)[0]; return p && p.zone !== "tete" ? zoneTon(p.zone) : ""; },
    /** La gêne encore à suivre : « ton genou », ou "". */
    get hurt() { const p = painsToFollow(pains(), shift(today, 1), rules).filter(x => x.score > 1)[0]; return p && p.zone !== "tete" ? zoneTon(p.zone) : ""; },
    /** Un tour qui va dans le sens de son objectif, sur trois mois : « ton tour de taille a perdu 2 cm depuis le 1er décembre ». */
    get win() {
      const from = shift(today, -90), lines = measureLines(coachDays(c, all)).flatMap(l => { const p = l.points.filter(x => x.date >= from); return p.length > 1 ? [{ id: l.id, cm: p[p.length - 1].cm, was: p[0].cm, since: p[0].date }] : []; });
      const w = coachSees(c, "corps") ? measureWin(lines, c.goal && c.goal.type) : null;
      return w ? winSaid(w, today) : "";
    },
    /** Sa dernière pesée avant aujourd'hui, si le coach la voit. */
    get weighed() { return coachSees(c, "corps") ? lastWeighIn(coachDays(c, all), shift(today, -1)) : null; },
    quiet: hidesWeight(c),
    /** Sa cible du jour, telle que le coach la voit. */
    get target() { const n = coachNutrition(world, c.id, now); return n && n.target && ["calories", "macros"].includes(n.mode) ? n.target : null; },
    /** Son dernier paiement noté reçu, s'il est récent, et depuis combien de jours. */
    get paid() {
      const got = paymentsOf(c).filter(p => p.status === "paye" && isNum(p.amount) && p.amount > 0).map(p => { const on = isKey(p.paidOn) ? /** @type {string} */ (p.paidOn) : p.date; return { amount: p.amount, on, ago: gap(on, today) }; });
      return got.filter(p => p.ago >= 0 && p.ago <= 10).sort((a, b) => a.ago - b.ago)[0] || null;
    },
    /** Ce qu'il reste à payer, d'après le coach : le total des échéances passées, et la plus ancienne. */
    get due() {
      const open = paymentsOf(c).filter(p => p.status !== "paye" && isNum(p.amount) && p.amount > 0 && isKey(p.date) && p.date <= today);
      return open.length ? { sum: open.reduce((n, p) => n + p.amount, 0), date: open.map(p => p.date).sort()[0], many: open.length > 1 } : null;
    },
    /** Le bilan : envoyé, lu, encore ouvert, et le jour du prochain. */
    get bilan() {
      const cur = currentCheckin(c, today), k = (world.checkins || []).find(x => x && x.id === checkinId(c.id, cur.week)), sent = !!k && (k.status === "a_valider" || k.status === "valide");
      return { sent, read: !!k && k.status === "valide", open: !sent && checkinOpen(c, cur.week), next: shift(cur.due, 7), day: dayName(weeklyDay(c)) };
    },
    photos: coachSees(c, "photos"),
    /** Une photo envoyée dans le fil depuis moins d'un jour. */
    get sentPhoto() { return (world.messages || []).some(m => m && m.clientId === c.id && m.from === "eleve" && m.kind === "photo" && now - m.at < 864e5 && written(m.at, now)); },
    /** Le jour se passe avec son coach. @param {string} key */
    met: key => inPersonOn(c, key),
    moveHint: dayHint(world, c).trim(),
  };
}

/** « mercredi », « demain », « aujourd'hui ». @param {Know} h @param {string} key */
const word = (h, key) => dayWord(key, h.today);
/** « Ta prochaine : la séance C, mercredi. » ; avec son coach : « On se voit mercredi. » ; "" sans programme. @param {Know} h @param {AgendaDay|null} [d] */
const nextSaid = (h, d = h.next) => (!d ? "" : h.met(d.date) ? `On se voit ${word(h, d.date)}.` : `Ta prochaine : la ${seanceNom(d.name)}, ${word(h, d.date)}.`);
/** Une phrase de plus : un espace, et rien si elle est vide. @param {string} s */
const more = s => (s ? ` ${s}` : "");
/** « poulet, poisson ou œufs ». @param {string[]} l */
const or = l => (l.length > 1 ? `${l.slice(0, -1).join(", ")} ou ${l[l.length - 1]}` : l[0] || "");
/** Le jour cité dans la phrase, ou "". @param {Know} h */
function dayAsked(h) {
  if (/\bapres[- ]?demain\b/.test(h.s)) return shift(h.today, 2);
  if (/\bdemain\b/.test(h.s)) return shift(h.today, 1);
  if (/\b(?:aujourd'hui|ce soir|ce matin|cet apres|ce midi)\b/.test(h.s)) return h.today;
  const m = h.s.match(new RegExp(`\\b${DAY_NAMES}\\b`));
  return m ? shift(h.today, (DAYS.indexOf(m[0]) + 1 - wdn(dn(h.today)) + 7) % 7) : "";
}
const COUNTS = ["une", "deux", "trois", "quatre", "cinq"];
/** Le nombre dit : « 2 séances », « deux fois ». @param {string} s */
const countSaid = s => { const m = s.match(/\b(\d|une|deux|trois|quatre|cinq) (?:seances?|fois)\b/); return m ? Number(m[1]) || COUNTS.indexOf(m[1]) + 1 : 0; };

/**
 * L'exercice dont parle la phrase : « l'exercice 3 » est le troisième de sa prochaine séance ; « le squat », celui de SON programme
 * (squat goblet), sinon celui de la bibliothèque. `mine` : il l'a dans son programme, donc le dessin sous la main.
 * @param {Know} h @returns {{ name: string, id: string, mine: boolean, nth?: boolean }|null}
 */
function exerciseOf(h) {
  const sessions = (h.program && h.program.sessions) || [], itemsOf = (/** @type {any} */ s) => (s.blocks || []).filter((/** @type {any} */ b) => !isWarmBlock(b.type)).flatMap((/** @type {any} */ b) => b.items || []);
  const n = h.s.match(/\b(?:exercice|exo) (?:n[o°]? ?|numero )?(\d)\b/), s = n && h.next ? sessions.find(x => x.id === (h.next && h.next.sessionId)) : null, it = s ? itemsOf(s)[Number(n && n[1]) - 1] : null;
  if (it) return { name: it.name, id: String(it.exerciseId || ""), mine: true, nth: true };
  const a = asked(h.s), ex = (a && a.exercise) || exerciseIn(h.s), mine = sessions.flatMap(itemsOf);
  if (!ex) {
    // « Trop lourd au développé » : un seul exercice de son programme commence ainsi, c'est lui.
    const said = new Set(h.s.split(/[^a-z]+/)), hits = mine.filter(x => { const w = readAs(x.name).split(" ")[0]; return w.length > 5 && said.has(w); }), names = new Set(hits.map(x => x.name));
    return names.size === 1 ? { name: hits[0].name, id: String(hits[0].exerciseId || ""), mine: true } : null;
  }
  const head = readAs(ex.name).split(" ")[0], pattern = (/** @type {any} */ (getExercise(ex.id) || {})).pattern;
  const same = mine.find(x => x.exerciseId === ex.id) || (head.length > 3 ? mine.find(x => readAs(x.name).startsWith(head) && (/** @type {any} */ (getExercise(x.exerciseId) || {})).pattern === pattern) : null);
  return same ? { name: same.name, id: String(same.exerciseId || ex.id), mine: true } : { name: ex.name, id: ex.id, mine: false };
}
/** Ce qui remplace un exercice. `other` : pas une autre forme du même (« burpees sans saut » à qui déteste les burpees). @param {string} id @param {boolean} [other] */
function swapsOf(id, other) {
  const ex = getExercise(id), head = ex ? readAs(ex.name).split(" ")[0] : "";
  return ex ? (ex.alternatives || []).map(x => getExercise(x)).filter(x => !!x && !(other && readAs(x.name).startsWith(head))).slice(0, 2).map(x => low(/** @type {any} */ (x).name).replace(/ \([^)]*\)/, "")) : [];
}
/** La consigne d'un exercice : « dos neutre, pousse le sol. », ou "". @param {string} id */
const cueOf = id => { const ex = id ? getExercise(id) : null; return ex && ex.cue ? low(ex.cue) : ""; };

const FORGET = "dans Séances, touche « Noter ou corriger un jour passé », choisis le jour, et note ce dont tu te souviens";
const NOTE_IT = "« Dis-moi ce que tu as fait »";
const FILM = "filme-toi de côté, en entier, sur quelques répétitions, et envoie-moi la vidéo par SMS ou WhatsApp : l'app ne les prend pas encore";
/** Où voir le geste : sa séance, sinon l'assistant de son app. @param {Know} h @param {boolean} mine */
const drawn = (h, mine) => (mine ? "« Comment faire ? », dans ta séance, te montre le geste en dessin." : h.helper ? "Demande-le aussi à l'assistant de ton app : il te montre le geste en dessin." : "");
/** « Perdre 10 kilos en un mois » : plus d'un kilo par semaine environ. @param {string} s */
function tooFast(s) {
  const n = (/** @type {string|undefined} */ x) => (x ? Number(x.replace(",", ".")) || { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, dix: 10, quinze: 15, vingt: 20 }[x] || 0 : 0);
  const m = s.match(/\b(\d+(?:[.,]\d+)?|cinq|six|sept|huit|dix|quinze|vingt) ?(?:kilos?|kgs?)\b.{0,24}?\b(?:en|dans|d'ici) (\d+|une?|deux|trois|quatre|cinq|six|quinze) (jours?|semaines?|mois)\b/), weeks = m ? n(m[2]) * (/^j/.test(m[3]) ? 1 / 7 : /^s/.test(m[3]) ? 1 : 4.3) : 0;
  return !!m && weeks > 0 && n(m[1]) / weeks > 1.2;
}
/** « Trop grosse pour la salle », « trop vieux pour ça », « honte d'y aller » : sa place, pas ses capacités. */
const OUT_OF_PLACE = /\btrop (?:grosse?s?|vieille|vieux|agee?|ronde?|maigre)\b|\bhonte (?:d'|de )/;
/** Une nuit, une fatigue qui durent. */
const LASTS = /\b(?:en ce moment|toujours|tout le temps|souvent|depuis|semaines?|toutes les nuits|chaque nuit|par nuit|insomni\w*|jamais)\b/;

/** Deux ou trois messages entiers par sujet. @type {Record<string, (h: Know) => string[]>} */
const SAYS = {
  /* ---- Ce qu'il vient de faire ---- */
  fait: h => {
    const d = h.done, pr = h.records, recs = pr.length ? (pr.length > 1 ? `${pr.length} records` : "un record") : "", name = d ? seanceNom(d.name) : "", when = d && d.date !== h.today ? " d'hier" : "", sore = d ? h.painOn(d.date) : "", ask = sore ? ` Et ${sore}, ça va ?` : "";
    if (/\b(?:premiere|1ere|1re) (?:seance|fois)\b/.test(h.s)) return [`${h.bravo} La première est la plus dure, et elle est derrière toi. Comment tu te sens ?`, `${h.bravo} Tu as fait le plus difficile : commencer. Raconte-moi ce qui t'a plu, et ce qui t'a surpris.`];
    if (/\b(?:mes|toutes|deux|trois|quatre|les) (?:\w+ )?seances\b/.test(h.s)) return [`${h.bravo} C'est cette régularité qui fait les résultats, bien plus qu'une séance parfaite.${ask}`, `${h.bravo} Voilà une semaine comme je les aime.${ask || (h.next && h.next.date === h.today ? " On continue comme ça." : ` Repose-toi bien.${more(nextSaid(h))}`)}`];
    if (d) return [
      `${h.bravo} Je vois ta ${name}${when}, bien notée${recs ? `, avec ${recs} : ${recordsList(pr)}` : ""}.${ask || more(nextSaid(h))}`,
      `${h.bravo} ${recs ? `Et ${recs} en plus (${recordsList(pr)}).` : `Ta ${name}${when} est dans la poche.`}${ask || " Repose-toi bien."}${more(nextSaid(h))}`,
      `${h.bravo} ${cap(name)}${when} faite${recs ? `, ${recs} (${recordsList(pr)})` : ""} : une de plus. Comment tu te sens après ça ?${ask}`,
    ];
    if (h.solo && !h.away && h.open) return [
      `${h.bravo} Je la vois commencée, mais pas encore enregistrée : rouvre-la, puis touche « Terminer la séance » et « Enregistrer la séance ». C'est comme ça que je suis tes progrès.`,
      `${h.bravo} Il te reste un geste : dans l'app, ta séance est encore en cours. Rouvre-la, « Terminer la séance », puis « Enregistrer la séance ». Comment tu te sens ?`,
    ];
    if (!h.solo || h.away) return [`${h.bravo} Comment tu te sens après ça ?`, `${h.bravo} Repose-toi bien.${more(nextSaid(h, h.next && h.next.date === h.today ? h.after(h.today) : h.next))}`];
    return [
      `${h.bravo} Je ne vois pas encore ta séance dans l'app : note-la sur « Aujourd'hui », avec ${NOTE_IT}, même en deux mots. C'est comme ça que je suis tes progrès.`,
      `${h.bravo} Comment tu te sens après ça ? Pense à noter ta séance dans l'app, à la voix avec ${NOTE_IT} : tes prochains poids en dépendent.`,
      `${h.bravo} Ça, c'est fait. Dis-moi ce qui était dur et ce qui était facile, et note ta séance dans l'app avec ${NOTE_IT}.`,
    ];
  },
  record: h => {
    const pr = h.records, list = recordsList(pr);
    return pr.length ? [
      `${h.bravo} Je le vois dans tes chiffres : ${list}. On consolide à ce niveau avant d'en demander plus.`,
      `${h.bravo} ${cap(list)} : c'est ton travail qui paie. Garde ce niveau deux ou trois séances, et on remonte.`,
    ] : [
      `${h.bravo} C'est ton travail qui paie. Garde ce niveau deux ou trois séances avant d'en demander plus.`,
      `${h.bravo} Ça, c'est du vrai progrès. Pense à le noter dans l'app, pour qu'on parte de là la prochaine fois.`,
      `${h.bravo} Tu te souviens de ta première séance ? Regarde le chemin. On consolide, et on ira plus loin.`,
    ];
  },
  compterendu: h => [
    `${h.thanks} C'est du bon travail. Mets-le aussi dans l'app, à la voix avec ${NOTE_IT} : tes prochains poids partent de là. C'était facile ou dur, à la fin ?`,
    `${h.ok} Il t'en restait combien en réserve sur la dernière série ? Note-le dans l'app avec ${NOTE_IT}, et je cale la suite.`,
  ],
  sportfait: h => [
    `${h.bravo} Ça compte aussi. Note-le dans l'app avec ${NOTE_IT}, et repose-toi bien.${more(nextSaid(h))}`,
    `${h.bravo} Bouger en dehors des séances, c'est ce qui change le plus sur la durée. Comment tu te sens après ?`,
  ],
  lourd: h => (/\bpas (?:reussi|pu|arriv)/.test(h.s) ? [
    `${h.easy} Ce que tu as fait compte. Dis-moi ce qui a coincé : le poids, le souffle ou le temps ? On ajuste pour la prochaine.`,
    `${h.ok} Une séance pas finie reste une séance. La prochaine fois, baisse d'un cran dès le début, et garde une ou deux répétitions en réserve.`,
  ] : [
    `${h.bravo} Tu l'as faite, et c'est ça qui compte. Si c'était vraiment trop, baisse d'un cran la prochaine fois : on doit finir avec une ou deux répétitions en réserve.`,
    `${h.ok} Dis-moi quel exercice t'a paru le plus dur, et je l'adapte. Ce soir : de l'eau, un vrai repas, et une bonne nuit.`,
  ]),
  poidslourd: h => {
    const on = exerciseOf(h) ? "" : " C'est sur quel exercice ?";
    return [`${h.easy} Baisse d'un cran sans hésiter : tu dois finir ta série avec une ou deux répétitions en réserve et un geste propre.${on}`, `Tu fais bien de me le dire, ${h.f}. Prends plus léger dès la prochaine série : c'est le geste qui fait progresser, pas le chiffre.${on}`];
  },
  leger: h => (h.raise ? [
    `Bon signe, ${h.f} ! Si tu finis toutes tes séries avec encore deux répétitions en réserve, monte d'un cran à la prochaine séance, et garde un beau geste.`,
    `${h.hey} Oui, tu peux monter : un seul cran à la fois, dès que toutes tes séries passent facilement.${exerciseOf(h) ? "" : " Dis-moi sur quel exercice."}`,
  ] : [
    `${h.hey} Reste à ce poids encore un peu : on monte ensemble, dès que c'est le moment.`,
    `${h.ok} Pour l'instant, on garde ce niveau et on soigne le geste. Dis-moi quel exercice te paraît trop facile.`,
  ]),
  rate: h => [
    `${h.easy} Une séance ratée ne se rattrape pas en double : tu reprends simplement à la prochaine.${more(nextSaid(h))}`,
    `${h.easy} Ça arrive, et rien n'est perdu.${more(h.moveHint)}`,
  ],
  /* ---- La balance, les progrès ---- */
  poidsdit: h => {
    const was = h.weighed, diff = was ? Math.round((weightSaid(h.s) - was.kg) * 10) / 10 : 0;
    if (h.careful) return [`Merci, ${h.f}. Le chiffre m'intéresse moins que toi : comment tu te sens, et est-ce que tu manges à ta faim ?`, `${h.ok} Et toi, tu as de l'énergie, tu dors bien ? C'est ce que je regarde en premier.`];
    if (h.quiet || !was || was.old || Math.abs(diff) > 6) return [`${h.thanks} Note-le aussi sur « Aujourd'hui » : la courbe se fait toute seule, et c'est la tendance du mois qui compte.`, `${h.ok} Mets-le dans l'app, on regarde la tendance ensemble : un chiffre seul ne dit rien.`];
    const last = `la dernière fois (${num(was.kg)} kg, ${dayWord(was.date, h.today)})`;
    const said = Math.abs(diff) < 0.5 ? `C'est stable depuis ${last}.` : diff < 0 ? `${num(-diff)} kg de moins que ${last}${h.builds ? " : ajoute un peu à chaque repas" : ""}.` : h.builds ? `${num(diff)} kg de plus que ${last} : on construit.` : `Un peu plus que ${last} : d'un jour à l'autre, c'est surtout de l'eau.`;
    return [`${h.thanks} ${said} Note-le aussi sur « Aujourd'hui », la courbe se fait toute seule.`, `${h.ok} ${said} Une pesée par semaine suffit, c'est la tendance du mois qui compte.`];
  },
  perdu: h => {
    const n = Number((h.s.match(/(\d+(?:[.,]\d+)?) ?(?:kilos?|kgs?)\b/) || [])[1]?.replace(",", ".")) || 0, fast = n >= 1.5 && /\b(?:cette|en une|en 1|la) semaine\b|\ben (?:\d|quelques|deux|trois|quatre) jours\b/.test(h.s);
    if (h.careful) return [`Merci de me le dire, ${h.f}. Comment tu te sens en ce moment ? Et est-ce que tu manges à ta faim ? C'est ça qui compte le plus.`, `${h.ok} Le chiffre m'intéresse moins que toi : tu as de l'énergie, tu dors bien, tu manges à ta faim ?`];
    if (h.builds) return [`${h.ok} Pour ton objectif, on ne veut pas descendre : ajoute un peu à chaque repas, surtout autour des séances. Tu manges à ta faim ?`, `Merci de me le dire, ${h.f}. On cherche à construire : mange un peu plus cette semaine, et on regarde la tendance ensemble.`];
    if (/\b(?:cm|centimetres?|tour|taille|jeans?|pantalons?|robes?|jupes?|shorts?|vetements|ceinture|cran|maillot)\b/.test(h.s)) return [`${h.bravo} Ça, ça en dit plus que n'importe quelle balance. On continue comme ça.`, `${h.glad} C'est le meilleur des indicateurs. Garde ce rythme, sans chercher à aller plus vite.`];
    if (fast) return [`${h.ok} C'est rapide pour une semaine, et une bonne partie est de l'eau. Mange à ta faim, sans chercher à garder ce rythme : c'est comme ça que ça tient.`, `Ton travail paie, ${h.f} ! C'est quand même beaucoup en si peu de temps : tu as de l'énergie, tu manges à ta faim ? On vise un rythme plus doux, qui dure.`];
    return h.slims ? [`${h.bravo} La régularité paie. On garde le même cap, sans chercher à aller plus vite : c'est comme ça que ça tient.`, `${h.bravo} Et tu l'as fait en gardant une vie normale : c'est pour ça que ça tiendra. On continue tranquillement.`]
      : [`${h.glad} Le plus important reste ta forme : tu as de l'énergie, tu dors bien ? Et continue à manger à ta faim.`, `${h.bravo} On garde le même cap : tes séances, ton sommeil, et des repas à ta faim.`];
  },
  pris: h => (!h.careful && !h.builds && Number((h.s.match(/(\d+(?:[.,]\d+)?) ?(?:kilos?|kgs?)\b/) || [])[1]?.replace(",", ".")) >= 3 && !/\b(?:hier|ce matin|jours?|semaines?|week)\b/.test(h.s) ? [`Ça arrive, ${h.f}, et ça ne dit pas ce que tu vaux. Pas de régime : des séances que tu peux tenir, des repas que tu aimes, un rythme tranquille. Tu veux qu'on en fasse un objectif ?`, `Merci de me le dire, ${h.f}. On s'en occupe sans se presser, c'est comme ça que ça tient. Qu'est-ce qui a changé pour toi depuis ?`]
    : h.careful ? [`${h.hey} Ce chiffre ne dit pas ce que tu vaux, et il n'y a rien à compenser. Mange à ta faim. Si ça te travaille, on en parle quand tu veux.`, `Merci de me le dire, ${h.f}. Laisse la balance de côté quelques jours, et mange à ta faim. Comment tu te sens, toi ?`]
    : h.builds ? [`${h.hey} C'est plutôt bon signe pour ton objectif : on construit. On regarde la tendance sur le mois, avec tes charges.`, `${h.ok} On cherche à construire, donc ça va dans le bon sens. Garde le même rythme, et on fait le point au bilan.`]
      : [`${h.hey} Pas d'inquiétude : d'un jour à l'autre, la balance bouge surtout avec l'eau, le sel et ce qu'on a mangé. On regarde la tendance sur trois ou quatre semaines. Rien à compenser d'ici là.`, `${h.ok} Un seul chiffre ne dit rien : c'est le mois qui compte. Ne change rien, mange à ta faim, et on fait le point ensemble à ton prochain bilan.`]),
  resultats: h => {
    const m = h.month, facts = m.sessions >= 4 ? ` Et tu as déjà ${plural(m.sessions, "séance")} derrière toi en quatre semaines.` : "";
    if (h.careful) return [`${h.hey} D'abord l'énergie et le sommeil, souvent en quelques semaines. C'est ça que je regarde en premier.${facts}`, `${h.hey} Les exercices deviennent plus faciles en un ou deux mois, si tu viens régulièrement. Dis-moi ce qui a déjà changé pour toi, même un détail.`];
    return [`${h.hey} Souvent, l'énergie revient en quelques semaines, les exercices deviennent plus faciles en un ou deux mois, et ça se voit en deux ou trois mois.${facts || " Ce qui compte le plus, c'est de venir régulièrement."}`, `${h.hey} Compte deux ou trois mois pour que ça se voie, et bien moins pour le sentir : le souffle, l'énergie, le sommeil.${facts} Dis-moi ce que tu aimerais voir bouger en premier.`];
  },
  stagne: h => {
    if (h.careful) return [`Je comprends, ${h.f}. Moi, je regarde ta forme, pas la balance : ton énergie, ton sommeil, tes séances. Comment tu te sens ?`, `Merci de me le dire, ${h.f}. Dis-moi ce qui a changé pour toi depuis le début, même un détail : c'est là-dessus qu'on avance.`];
    const m = h.month, facts = m.sessions >= 4 ? `${plural(m.sessions, "séance")} en quatre semaines${m.records ? `, et ${plural(m.records, "record")}` : ""}` : "", win = h.win, scale = /\b(?:poids|balance|kilos?|aiguille)\b/.test(h.s);
    if (win) return [`Je comprends, ${h.f}, c'est frustrant. Mais regarde : ${win}. Ça bouge, même quand la balance ne le montre pas. On continue, et on fait le point à ton prochain bilan.`, `${h.hey} ${cap(win)} : c'est ça, le vrai progrès. Garde le cap, et dis-moi ce que tu aimerais voir bouger ensuite.`];
    return [
      `Je comprends, ${h.f}, c'est frustrant.${facts ? ` Regarde quand même : ${facts}.` : ""} Le corps change par paliers. ${scale ? "Prends aussi ton tour de taille : il bouge souvent avant la balance." : "Dis-moi ce que tu aimerais voir bouger en premier, et on ajuste."}`,
      `${h.hey} ${facts ? `Tu as fait ${facts} : ça travaille, même quand ça ne se voit pas.` : "Ça vient par paliers, et souvent quand on ne regarde plus."} On fait le point à ton prochain bilan, et je change ce qu'il faut.`,
    ];
  },
  /* ---- Repas ---- */
  craquage: h => {
    const what = /\bweek/.test(h.s) ? "Un week-end ne défait" : /\b(?:semaine|jours|vacances|fetes)\b/.test(h.s) ? "Quelques jours ne défont" : "Un repas ne défait";
    return h.careful ? [`Merci de me le dire, ${h.f}. Rien à compenser, rien à regretter : mange normalement au prochain repas, à ta faim.`, `${h.easy} Tu as mangé, et c'est très bien. Ne saute rien derrière. Si ça te pèse, on en parle quand tu veux.`]
      : [`${h.easy} ${what} pas ton travail. Rien à compenser : reprends normalement au prochain repas, à ta faim.`, `${h.easy} Ça fait partie de la vie, et ça ne change rien sur le mois. J'espère au moins que c'était bon ! On continue comme avant.`];
  },
  plaisir: h => {
    const drink = /\b(?:vin|bieres?|verres?|alcool|cocktails?|champagne|apero)\b/.test(h.s);
    if (drink && (h.mother || h.minor)) return [`${h.hey} ${h.minor ? "À ton âge" : "En ce moment"}, mieux vaut te passer d'alcool. Pour le reste, profite et mange à ta faim.`, `Profite de la soirée, ${h.f} ! Pour l'alcool, ${h.minor ? "à ton âge" : "en ce moment"}, mieux vaut dire non.`];
    if (drink && h.careful) return [`Profite de la soirée, ${h.f} ! Mange à ta faim avant, garde de l'eau à portée de main, et personne ne t'oblige à trinquer.`, `${h.hey} On peut très bien faire la fête sans alcool, et le lendemain te dira merci. Mange à ta faim, et amuse-toi.`];
    if (drink && !/\b(?:resto\w*|mariage|anniv\w*|apero|soiree|fetes?|noel|ce soir|demain|week|samedi|dimanche|vendredi)\b/.test(h.s)) return [`${h.hey} Un verre de temps en temps, oui. Le repère officiel : pas plus de deux par jour, et pas tous les jours. Évite surtout la veille d'une séance : ça gêne le sommeil et la récupération.`, `${h.hey} De temps en temps, pas de souci : deux verres au plus, et des jours sans. Bois de l'eau à côté, et garde tes séances loin de la soirée.`];
    if (/\b(?:quoi|comment|gere)\b/.test(h.s)) return [`${h.hey} Prends ce qui te fait envie, avec si possible du poisson, de la viande ou des œufs, et des légumes. Le dessert aussi, si tu en as envie : rien à compenser le lendemain.`, `Profite, ${h.f} ! Un plat que tu aimes, mangé tranquillement, et tu t'arrêtes quand tu n'as plus faim. C'est tout.`];
    return [`Oui, ${h.f}, profites-en ! ${drink ? "Un verre d'eau entre deux, et pas de séance dure le lendemain." : "Savoure, et reprends normalement au repas suivant."}`, `${h.hey} Bien sûr : un repas plaisir fait partie du plan. Mange sans te presser, et n'essaie pas de compenser après.`];
  },
  quoimanger: h => {
    if (h.careful) return [`${h.hey} Quelque chose que tu aimes, et à ta faim : c'est le plus important. Dis-moi ce qui te fait envie, on part de là.`, `${h.hey} Pas de règle compliquée : un vrai repas, avec ce que tu aimes, jusqu'à ne plus avoir faim. Tu as quoi chez toi ?`];
    if (/\bavant\b/.test(h.s)) return [`${h.hey} Un vrai repas deux ou trois heures avant, ou juste une banane ou un yaourt une heure avant. Évite le très gras juste avant, et bois de l'eau.`, `${h.hey} Si tu as mangé il y a moins de trois heures, rien de spécial. Sinon, un fruit ou une tartine une heure avant, ça suffit.`];
    if (/\bapres\b/.test(h.s)) return [`${h.hey} Ton repas normal suffit : une source de protéines, un féculent, des légumes. Rien ne presse, dans les deux heures c'est très bien.`, `${h.hey} Si le repas est loin, un laitage et un fruit en attendant. Sinon, mange simplement à l'heure habituelle, avec des protéines dans l'assiette.`];
    if (/\b(?:petit-?dej|petit dej|matin)/.test(h.s)) return [`${h.hey} Trois idées simples : fromage blanc, flocons d'avoine et un fruit ; œufs et pain complet ; ou yaourt, banane et quelques noix. Prends celle qui te fait envie.`, `${h.hey} Vise une source de protéines (œufs, fromage blanc, skyr), un peu de pain ou d'avoine, et un fruit. Tu préfères sucré ou salé ?`];
    if (/\b(?:collation|gouter|encas|creux)\b/.test(h.s)) return [`${h.hey} Un yaourt et un fruit, une tartine avec du fromage frais, ou un œuf dur : simple, et ça cale.`, `${h.hey} Un laitage et un fruit, c'est le plus facile à emporter. Si tu as encore faim après, c'est que le repas d'avant était trop léger.`];
    return [`${h.hey} Fais simple : une source de protéines (œufs, poisson, poulet ou tofu), des légumes, et un féculent à ta faim. Une omelette, une salade et du pain, c'est parfait.`, `${h.hey} Dis-moi ce que tu as dans ton frigo, et je te propose quelque chose. En général : une protéine, des légumes, un féculent, et c'est bon.`];
  },
  echanger: h => {
    const list = foodsIn(h.s), fams = new Set(list.map(x => x.family)), k = list.find(x => x.family !== "legsec") || list[0], named = k ? k.names : ["poulet", "jambon", "steak haché"], family = k ? k.family : "proteine";
    const others = FOODS[family].map(x => x[0]).filter(x => !named.includes(x)).slice(0, 4), earthy = /\b(?:patates?|pommes? de terre|pain|puree)\b/.test(h.s);
    const how = h.careful ? "Prends ce que tu aimes, à ta faim." : family === "feculent" ? (earthy ? "Dans l'assiette : un peu plus de pommes de terre que de riz, et moins de pain." : "La même quantité, une fois cuits.") : family === "proteine" ? (named.includes("œufs") && named.length > 1 ? "Deux ou trois œufs remplacent un filet." : "La même taille de portion.") : family === "legume" ? "Autant que tu veux." : family === "laitage" ? "La même quantité, nature si tu peux." : "Un fruit pour un autre, sans calcul.";
    if (fams.has("legsec") && (fams.has("proteine") || !k || k.family === "legsec")) return [`Oui, ${h.f}, très bonne idée : avec un peu de riz ou de pain à côté, c'est complet.`, `${h.hey} Oui ! Les légumes secs apportent des protéines et calent bien. Ajoute un peu de riz ou de pain à côté.`];
    if (fams.size > 1) return [`${h.hey} Pas tout à fait : les deux n'apportent pas la même chose. À la place, prends plutôt ${or(others)}.`, `${h.hey} Je resterais dans la même famille : ${or(others)}. Dis-moi ce qui te plaît le moins dans ce repas, et je te le change.`];
    if (named.length < 2 || !k || /\bquoi\b|\bviandes?\b/.test(h.s)) return [`${h.easy} À la place : ${or(others)}. ${how}`, `${h.hey} Prends ce que tu aimes : ${or(others)}, ça fait le même travail. ${how}`];
    return [`Oui, ${h.f}, sans problème : c'est la même famille. ${how}`, `${h.hey} Bien sûr, tu peux échanger comme tu veux. ${how}`];
  },
  calories: h => {
    if (h.careful) return [`${h.hey} On ne compte rien : mange à ta faim, avec une source de protéines à chaque repas. C'est tout ce que je te demande.`, `${h.hey} Pas de chiffre à viser. Des repas réguliers, à ta faim, et on en parle ensemble si tu as un doute.`];
    const t = h.target, prot = t && isNum(t.protein) && t.protein > 0 ? ` et ${t.protein} g de protéines` : "";
    if (t) return [`${h.hey} Ta cible est sur « Aujourd'hui », dans « Mes repas » : environ ${num(t.kcal)} kcal${prot}. C'est un repère, pas un examen : l'important, c'est la moyenne de la semaine.`, `${h.hey} Environ ${num(t.kcal)} kcal${prot} par jour. Pas besoin de tomber juste : à cent près, c'est pareil.`];
    return [`${h.hey} Pas besoin de compter : une source de protéines à chaque repas (œufs, poisson, viande, laitage ou lentilles), des légumes, et un féculent à ta faim. Si tu veux un chiffre, je te le calcule.`, `${h.hey} On fait sans calcul : la moitié de l'assiette en légumes, une source de protéines, un féculent. Dis-moi à quoi ressemble une de tes journées, et je te dis si c'est assez.`];
  },
  faim: h => (h.careful ? [`Alors mange, ${h.f} : la faim est un vrai signal, et ton corps en a besoin. Dis-moi à quel moment ça te prend, et on ajoute ce qu'il faut.`, `${h.hey} Écoute-la : ajoute à tes repas, sans rien compter. Et dis-moi si ça continue.`]
    : [`${h.hey} C'est souvent que les repas d'avant étaient trop légers. Ajoute des protéines et des légumes à midi, et prévois une collation : un yaourt, un fruit. Si ça dure, dis-le-moi, et on revoit tes quantités.`, `${h.ok} Ne reste pas avec la faim au ventre : une collation prévue vaut mieux qu'un grignotage subi. Dis-moi à quelle heure ça te prend, et ce que tu manges avant.`]),
  petitdej: h => (h.careful ? [`${h.hey} Je préfère que tu ne sautes pas de repas : même petit, prends quelque chose le matin. Un yaourt et un fruit, c'est déjà bien.`, `${h.hey} Garde un petit quelque chose le matin, même sans grande faim. Dis-moi ce qui passe le mieux, on part de là.`]
    : [`${h.hey} Ce n'est pas obligatoire si tu n'as pas faim le matin. Garde juste quelque chose avant une séance du matin, et un vrai repas à midi.`, `${h.hey} Fais selon ta faim. Si tu le sautes et que tu craques à onze heures, prends plutôt un yaourt et un fruit le matin.`]),
  ajeun: h => (h.careful ? [`${h.hey} Je préfère que tu manges toujours quelque chose avant de bouger : une banane ou une tartine suffit.`, `${h.hey} Pas à jeun, non : une petite collation une heure avant, et de l'eau.`]
    : [`${h.hey} Pour une marche ou une séance douce, oui, si tu le supportes bien. Avant une vraie séance, mange au moins une banane. Et si la tête te tourne, tu t'arrêtes.`, `${h.hey} Ça n'apporte rien de plus, et tu auras moins d'énergie. Une banane ou un yaourt avant, et ce sera bien mieux.`]),
  allergie: h => [`Merci de me le dire, ${h.f} : je le note dans ta fiche, et j'en tiens compte pour tes repas. Autre chose que tu ne manges pas ?`, `Bien noté, ${h.f}, c'est important que je le sache. Dis-moi aussi ce que tu aimes bien, je m'appuierai dessus.`],
  whey: h => (h.minor || /\b(?:a|ai) (?:1[0-7]|dix-sept|seize|quinze) ans\b/.test(h.s) ? [`${h.hey} Non, pas avant 18 ans, et tu n'en as pas besoin : un œuf, un yaourt, du poisson, du poulet ou des lentilles à chaque repas, et tu progresseras très bien.`, `${h.hey} À ton âge, tout se joue dans l'assiette et dans le sommeil. Laisse les poudres de côté, et mange à ta faim, avec des protéines à chaque repas.`]
    : /\b(?:vitamines?|magnesium|omega|fer)\b/.test(h.s) ? [`${h.hey} Une vitamine se prend quand il en manque : demande à ton médecin ou à ton pharmacien, une prise de sang le dit souvent. En attendant, la lumière du jour et des repas variés font déjà beaucoup.`, `${h.hey} Pas sans savoir si tu en manques. Parles-en à ton pharmacien ou à ton médecin, et dis-moi ce qu'on t'a répondu.`]
    : /\bdop(?:age|ant\w*|ee?s?)\b/.test(h.s) && !/\bcreatine\b/.test(h.s) ? [`${h.hey} Non : c'est de la protéine de lait en poudre, un aliment. Mais tu n'en as pas besoin si tes repas en apportent déjà.`, `${h.hey} Rien d'interdit là-dedans, c'est du lait en poudre. Pas obligatoire non plus : œufs, poisson, laitages ou lentilles font la même chose.`]
    : /\b(?:creatine|bruleurs?|pre-?workout|booster)\b/.test(h.s) ? [`${h.hey} Rien d'obligatoire : tu progresseras sans. Si l'idée te tente, demande d'abord à ton médecin ou à ton pharmacien, et on en reparle.`, `${h.hey} Tes repas, ton sommeil et ta régularité comptent dix fois plus. Garde ton argent, et si tu y tiens, vois ça avec ton médecin ou ton pharmacien.`]
    : [`${h.hey} Rien d'obligatoire : si tes repas ont des protéines, tu n'en as pas besoin. Ça dépanne quand tu n'as pas le temps de cuisiner, c'est tout.${h.mother ? " En ce moment, demande d'abord à ton médecin." : h.careful ? " Et avant d'en prendre, demande à ton pharmacien." : ""}`, `${h.hey} Commence par l'assiette : œufs, poisson, viande, laitages, lentilles ou tofu. Les poudres et les gélules, c'est un dépannage. ${h.mother ? "En ce moment, rien sans l'accord de ton médecin." : h.careful ? "N'en prends pas sans l'avis de ton pharmacien ou de ton médecin." : "En cas de doute, ton pharmacien peut te conseiller."}`]),
  cafe: h => (h.mother ? [`${h.hey} En ce moment, vas-y doucement : ta limite à toi, demande-la à ta sage-femme ou à ton médecin. Un décaféiné dépanne très bien.`, `${h.hey} Doucement sur le café en ce moment, et demande à ta sage-femme ou à ton médecin combien tu peux en boire.`]
    : h.careful || h.wary ? [`${h.hey} Doucement sur le café, et jamais en fin de journée, pour ton sommeil. Un doute sur ta limite ? Ton pharmacien te la donne en deux minutes.`, `${h.hey} Peu, et plutôt le matin : ton sommeil compte plus. De l'eau à côté, et un décaféiné dépanne très bien.`]
    : /\b(?:[5-9]|1\d|cinq|six|sept|huit|neuf|dix) cafes?\b|\btrop de cafes?\b/.test(h.s) ? [`${h.hey} C'est beaucoup : quatre par jour, c'est à peu près la limite pour un adulte. Bois de l'eau, mange un vrai repas, et pas de séance dure aujourd'hui si tu trembles ou si ton cœur bat vite.`, `${h.hey} Vise quatre au plus, et le dernier en début d'après-midi. Remplace les autres par de l'eau ou un décaféiné, tu dormiras mieux.`]
    : /\b(?:dernier|couch\w*|dormir|dodo|soir)\b/.test(h.s) ? [`${h.hey} Le dernier, environ huit heures avant de dormir : la caféine reste longtemps dans le corps. Si tu dors mal, avance-le encore, ou passe au décaféiné.`, `${h.hey} Compte huit heures entre le dernier café et ton lit. Le soir, un décaféiné ou une tisane, et tu dormiras mieux.`]
    : /\b(?:combien|limite|trop)\b/.test(h.s) ? [`${h.hey} Quatre par jour, c'est à peu près la limite pour un adulte. Et évite en fin de journée, pour ton sommeil.`, `${h.hey} Jusqu'à quatre dans la journée, si tu le supportes bien, et le dernier en début d'après-midi.`]
    : [`${h.hey} Oui, un café avant la séance, ça va, si tu le supportes bien. Évite juste en fin de journée, pour ton sommeil.`, `${h.hey} Un café une petite heure avant, pas de souci. Bois aussi de l'eau, et évite s'il t'énerve ou s'il te gêne pour dormir.`]),
  digestion: h => (/\bconstip/.test(h.s) ? [
    `${h.hey} Bois un peu plus, ajoute des légumes et des fruits petit à petit, et marche chaque jour : ça relance souvent. Si ça dure plus d'une semaine, parles-en à ton pharmacien ou à ton médecin.`,
    `Merci de me le dire, ${h.f}. De l'eau, des légumes, du pain complet et une marche par jour : c'est ce qui aide le plus. Si ça dure plus d'une semaine, vois ton pharmacien ou ton médecin.`,
  ] : /\b(?:gaz|flatulences?)\b/.test(h.s) ? [
    `Ça arrive à tout le monde, ${h.f}, surtout aux abdos, et personne n'y prête attention. Évite de manger dans les deux heures qui précèdent, laisse les boissons gazeuses, et souffle pendant l'effort.`,
    `${h.hey} Rien de gênant, ça arrive à tout le monde pendant les abdos. Laisse deux heures entre un vrai repas et la séance, évite les boissons gazeuses, et souffle quand tu forces.`,
  ] : [
    `${h.hey} Mange plus lentement, évite les boissons gazeuses et les chewing-gums, et laisse deux heures entre un vrai repas et la séance. Dis-moi quel aliment revient ces jours-là. Si ça dure plus de trois semaines, ou avec de la fièvre ou du sang, vois un médecin.`,
    `Merci de me le dire, ${h.f}. Note ce que tu as mangé les jours où ça arrive, on verra ce qui revient. En attendant : mange lentement, sans boisson gazeuse. Si ça dure plus de trois semaines, ou avec de la fièvre ou du sang, vois un médecin.`,
  ]),
  eau: h => [`${h.hey} Vise 1,5 à 2 litres par jour, un peu plus les jours de séance ou de chaleur. Une gourde à portée de main, et ça se fait tout seul.`, `${h.hey} Un verre au réveil, un à chaque repas, et quelques gorgées pendant la séance : tu y es presque sans y penser. Si un médecin t'a donné une limite, garde la sienne.`],
  pesee: h => (h.careful ? [`${h.hey} Pas besoin de te peser : je regarde plutôt ta forme, ton sommeil et tes séances.`, `${h.hey} Laisse la balance de côté. Dis-moi plutôt comment tu te sens et si tu manges à ta faim : ça me sert bien plus.`]
    : [`${h.hey} Une fois par semaine suffit : le même matin, au réveil, avant le petit-déjeuner. C'est la tendance sur le mois qui compte, pas le chiffre du jour.`, `${h.hey} Pas tous les jours : ça bouge trop avec l'eau et les repas. Choisis un matin par semaine, toujours le même, et note-le dans l'app.`]),
  /* ---- Organisation ---- */
  quand: h => {
    const k = dayAsked(h), d = k ? h.on(k) : null, w = k ? word(h, k) : "", W = cap(w), n = h.next;
    if (!n) return [`${h.hey} Je te prépare ça, et je te dis dès que c'est dans ton app.`, `${h.hey} Rien n'est encore prévu : je m'en occupe, et tu le verras dans l'onglet Séances.`];
    const name = seanceNom(n.name), then = n.date !== k ? more(nextSaid(h)) : "", first = n.date < k ? ` D'abord, ta ${name}, ${word(h, n.date)}.` : then;
    if (d && d.status === "faite") return [`${h.hey} ${W}, ta ${seanceNom(d.name)} est déjà faite : repos bien mérité.${then}`, `${h.hey} C'est déjà fait pour ${w} ! Marche un peu si tu veux, et repose-toi.${then}`];
    if (k && n.date === k) return h.met(k) ? [`${h.hey} ${W}, on se voit pour ta ${name}.`, `${h.hey} ${W}, c'est ta ${name}, avec moi.`]
      : [`${h.hey} ${W}, c'est ta ${name}. ${k === h.today ? "Elle t'attend dans l'app, il n'y a qu'à toucher « Commencer »." : "Tu peux déjà jeter un œil aux exercices, dans l'onglet Séances."}`, `${h.hey} ${W} : ta ${name}. Échauffe-toi bien, et dis-moi comment ça s'est passé.`];
    if (k && d && d.kind === "seance" && d.status === "prevue") return [`${h.hey} ${W}, c'est ta ${seanceNom(d.name)}.${n.date < k ? first : ""}`, `${h.hey} ${W} : ta ${seanceNom(d.name)}. Tout est dans l'onglet Séances.`];
    if (k) return [`${h.hey} ${W}, c'est repos : une marche si tu en as envie, sinon rien.${first}`, `${h.hey} Rien de prévu ${w}, profites-en pour récupérer.${first}`];
    return h.met(n.date) ? [`${h.hey} On se voit ${word(h, n.date)}, pour ta ${name}.`, `${h.hey} La prochaine, c'est ${word(h, n.date)}, avec moi.`] : [`${h.hey} C'est la ${name}, ${word(h, n.date)}. Tout est dans l'onglet Séances de ton app.`, `${h.hey} ${nextSaid(h)} Tu peux déjà jeter un œil aux exercices, dans l'onglet Séances.`];
  },
  combien: h => {
    const n = h.perWeek, k = countSaid(h.s);
    if (k && /\b(?:suffi\w*|assez|trop peu|ca sert|utile|vaut le coup|peu)\b/.test(h.s)) return k === 1 ? [`${h.hey} Pour commencer ou pour garder la forme, oui : une séance bien faite, chaque semaine, ça compte. Pour aller plus loin, une deuxième change tout, même courte.`, `Oui, ${h.f}, une par semaine, c'est déjà très bien si tu la tiens. Ajoute de la marche les autres jours, et on montera quand tu voudras.`]
      : [`Oui, ${h.f} : ${COUNTS[k - 1] || k} séances bien faites, chaque semaine, donnent de vrais résultats. C'est la régularité qui compte.`, `${h.hey} C'est très bien, à condition de les tenir. Entre deux, marche un peu et dors bien : c'est là que le corps progresse.`];
    if (!n) return [`${h.hey} Deux ou trois, c'est déjà très bien pour commencer. Dis-moi quels jours t'arrangent, et je te prépare ça.`, `${h.hey} Deux séances tenues valent mieux que cinq prévues. Quels jours sont les plus faciles pour toi ?`];
    return [`${h.hey} ${n > 1 ? `${n} séances par semaine, avec un jour de repos entre deux quand c'est possible` : "Une séance par semaine, bien faite"} : c'est ton programme. Si c'est trop ou pas assez, dis-le-moi.`, `${h.hey} Ton programme en prévoit ${n === 1 ? "une" : n} par semaine. Le plus important, c'est de les tenir : dis-moi si ce rythme te va.`];
  },
  introuvable: h => (h.next ? [`${h.hey} Elle est dans l'onglet Séances : touche le jour, puis « Commencer ».${more(nextSaid(h))}`, `${h.hey} Ouvre l'onglet Séances, ta semaine y est, jour par jour.${more(nextSaid(h))} Si tu ne la vois toujours pas, envoie-moi une capture d'écran.`]
    : [`${h.hey} Je vérifie ton programme et je m'en occupe : tu le verras dans l'onglet Séances.`, `${h.hey} C'est de mon côté : je te le remets, et je te préviens.`]),
  oubli: h => [`${h.easy} Rien n'est perdu : ${FORGET}. Tu peux remonter jusqu'à sept jours.`, `${h.easy} ${cap(FORGET)}. Même approximatif, ça m'aide.`],
  trop: h => {
    const n = countSaid(h.s);
    if (n && /\b(?:passer|reduire|descendre|baisser|tomber|faire)\b/.test(h.s)) return [`Bien sûr, ${h.f} : ${n === 1 ? "une séance par semaine, si tu la tiens" : `${n} séances par semaine, si tu les tiens`}, ça donne de vrais résultats. Quels jours t'arrangent ? Je refais ton programme.`, `${h.easy} On passe à ${n === 1 ? "une" : n}. Dis-moi quels jours sont les plus faciles pour toi, et je t'adapte tout ça.`];
    return [`${h.easy} Deux séances tenues valent mieux que cinq prévues. Dis-moi combien tu veux en faire et quels jours t'arrangent : je refais ton programme.`, `Tu fais bien de me le dire, ${h.f}. On passe à un rythme qui tient dans ta vie : quels jours sont les plus faciles pour toi ?`];
  },
  ajouter: h => {
    if (h.mother) return [`${h.hey} En ce moment, garde ton rythme actuel, et une marche si tu en as envie. Pour en faire plus, demande d'abord à ta sage-femme ou à ton médecin.`, `J'aime cette envie, ${h.f} ! En ce moment, on n'ajoute rien sans l'accord de ta sage-femme ou de ton médecin. Une marche tranquille, oui.`];
    if (h.pending) return [`J'aime cette envie, ${h.f} ! On attend d'abord l'avis d'un professionnel de santé. D'ici là, garde tes séances douces, et marche autant que tu veux.`, `${h.hey} Pas encore : dis-moi d'abord ce qu'en pense ton médecin. En attendant, une marche tranquille quand tu en as envie.`];
    if (h.hushed) return [`J'aime cette envie, ${h.f} ! Garde ton rythme actuel, et ajoute une marche tranquille quand tu en as envie. On en reparle à ton prochain bilan.`, `${h.hey} Ton rythme actuel est le bon. Pour bouger plus, une marche tranquille, autant que tu veux.`];
    if (/\bmeme (?:jour|journee)\b|\bdeux seances (?:aujourd'hui|demain|par jour)\b/.test(h.s)) return [`${h.hey} Une seule par jour, c'est mieux : la deuxième serait moins bonne, et tu récupérerais mal. Si tu as encore de l'énergie, va marcher.`, `${h.hey} Je préfère que tu les sépares d'un jour de repos : c'est là que le corps progresse. En attendant, une marche ou des étirements, oui.`];
    return [`J'aime cette envie, ${h.f} ! Garde un jour de repos entre deux séances dures. En plus, une marche ou des étirements${h.hurt ? `, sans rien qui réveille ${h.hurt}` : ", autant que tu veux"}.`, `${h.hey} Avant d'en ajouter une, tiens ton rythme actuel deux ou trois semaines sans fatigue. Si ça passe bien, je te prépare une séance de plus.`];
  },
  pause: h => [`Bien sûr, ${h.f}. Dis-moi de quelle date à quelle date, et je mets ton suivi en pause : ton programme et ton historique t'attendent.`, `${h.easy} Donne-moi tes dates, je m'occupe du reste, et on reprendra en douceur. Tout va bien ? Si quelque chose te pèse, dis-le-moi.`],
  recuprog: h => [`Super, ${h.f} ! Regarde-le tranquillement, et pose-moi toutes tes questions, même les petites. Si un exercice t'inquiète, on le change avant de commencer.`, `Parfait, ${h.f} ! Dis-moi si quelque chose n'est pas clair, ou si un jour ne va pas : on ajuste.${more(nextSaid(h))}`],
  nouveau: h => [`${h.hey} Je te prépare la suite. Dis-moi ce que tu as aimé, ce que tu as moins aimé, et si tes jours changent.`, `${h.ok} Avant de te faire le prochain : tu veux garder le même rythme, ou changer quelque chose ?`],
  vacances: h => {
    const work = /\b(?:deplacement|seminaire|travail|boulot)\b/.test(h.s);
    if (/\bweek-?end\b|\bweek end\b/.test(h.s)) return [`Profite bien, ${h.f} ! Marche autant que tu veux, et rien n'est à rattraper.${more(h.moveHint)}`, `Bon week-end, ${h.f} ! Débranche, bouge un peu si tu en as envie, et on reprend au retour.`];
    return [`${work ? `Merci de me prévenir, ${h.f}.` : `Profite bien, ${h.f} !`} Donne-moi tes dates : je mets ton programme en pause, ou je te prépare une séance sans matériel, comme tu préfères.`, `${work ? "Bon déplacement" : "Bonnes vacances"}, ${h.f} ! Sur place, de la marche et vingt minutes sans matériel suffisent, et rien n'est à rattraper. Dis-moi du combien au combien tu pars.`];
  },
  retour: h => {
    const long = !!h.lastDone && gap(h.lastDone, h.today) >= BREAK_DAYS;
    return [`Ça fait plaisir de te retrouver, ${h.f} ! On reprend en douceur, sans rien rattraper${long ? " : plus léger la première semaine, et ça revient vite" : ""}.${more(nextSaid(h))}`, `Bon retour, ${h.f} ! ${long ? "La première séance, fais-la tranquille, même si tu as envie de plus." : "On repart comme avant."}${more(nextSaid(h))} Dis-moi comment tu te sens après.`];
  },
  heure: h => {
    const k = dayAsked(h), d = k ? h.on(k) : null, w = k ? word(h, k) : "", what = h.remote && !/\bou\b/.test(h.s) ? "l'heure" : "l'heure et l'endroit";
    if (d && h.met(k) && d.kind === "seance") return /\b(?:toujours|maintient|confirm\w*)\b/.test(h.s) ? [`Oui, ${h.f}, on se voit bien ${w} ! Je te confirme ${what} dans la foulée.`, `${h.hey} Toujours bon pour ${w}. Je te redis ${what} tout de suite.`] : [`${h.hey} C'est bien ${w}. Je regarde mon planning et je te confirme ${what}.`, `${h.hey} On se voit ${w}. Je te confirme ${what} tout de suite : tu as une préférence ?`];
    return [`${h.hey} Je regarde mon planning et je te confirme ${what}. Tu as une préférence ?`, `${h.hey} Dis-moi les créneaux qui t'arrangent, et je te confirme ça vite.`];
  },
  retard: h => [`Pas de souci, ${h.f}, je t'attends. Prends ton temps sur la route.`, `Merci de prévenir, ${h.f} ! Pas de stress, on s'adapte.`],
  tuesla: h => (/\bappel/.test(h.s) ? [`Oui, ${h.f}, avec plaisir. Dis-moi quand je peux t'appeler.`, `${h.hey} Bien sûr. À quel moment ça t'arrange ? Je t'appelle.`] : [`Oui, ${h.f}, je suis là ! Dis-moi.`, `${h.hey} Je suis là, dis-moi tout.`]),
  clair: h => [`Pardon, ${h.f}, ce n'était pas clair. Dis-moi quel passage, et je te le redis autrement.`, `Tu fais bien de le dire, ${h.f}. C'est quelle partie ? Je te réexplique avec des mots simples.`],
  question: h => [`Bien sûr, ${h.f}, dis-moi tout.`, `${h.hey} Vas-y, je t'écoute.`],
  bilanquand: h => {
    const b = h.bilan;
    return b.open ? [`${h.hey} Il t'attend déjà sur « Aujourd'hui » : quatre réglages, deux phrases, et c'est envoyé.`, `${h.hey} Tu peux le faire maintenant, il est sur « Aujourd'hui ». Ça prend deux minutes.`] : [`${h.hey} Ton bilan, c'est le ${b.day} : il s'affiche tout seul sur « Aujourd'hui ». Rien à préparer d'ici là.`, `${h.hey} Le prochain est ${word(h, b.next)}. Quatre réglages, deux phrases, et c'est envoyé.`];
  },
  bilanfait: h => {
    const b = h.bilan;
    if (b.read) return [`${h.thanks} Je l'ai lu, et ma réponse est un peu plus haut, dans notre fil. Dis-moi si quelque chose n'est pas clair.`, `Oui, ${h.f}, je l'ai lu et je t'ai répondu : c'est un peu plus haut dans notre fil.`];
    if (b.sent || h.away) return [`${h.thanks} Je le lis et je te réponds.`, `Bien reçu, ${h.f}, merci d'avoir pris le temps. Je le regarde et je te fais mon retour.`];
    return [`${h.thanks} Je ne le vois pas encore : sur « Aujourd'hui », vérifie qu'il est bien envoyé.`, `${h.ok} Il n'est pas encore arrivé chez moi. Rouvre-le sur « Aujourd'hui », et touche bien « Envoyer ».`];
  },
  vuseance: h => {
    // « Tu as vu ma séance ? » : oui si elle est notée, avec ce qu'elle a donné ; sinon, dire ce que le coach voit vraiment.
    const d = h.done, pr = h.records, when = d && d.date !== h.today ? " d'hier" : "", with_ = pr.length ? `, avec ${pr.length > 1 ? `${pr.length} records` : "un record"} : ${recordsList(pr)}` : "";
    if (h.solo && h.away) return [`${h.hey} Pas encore : pour l'instant, ce que tu notes reste sur ton téléphone. Raconte-moi ici : c'était comment ?`, `${h.hey} Tes chiffres ne m'arrivent pas encore depuis ton téléphone. Dis-moi ici ce que tu as fait, et comment tu te sens.`];
    if (h.solo && h.open) return [`${h.hey} Je la vois, mais elle est encore en cours : rouvre-la, « Terminer la séance », puis « Enregistrer la séance ». C'était comment ?`, `Presque, ${h.f} : il reste à l'enregistrer. Rouvre-la dans l'app, « Terminer la séance », puis « Enregistrer la séance ».`];
    if (d) return [`Oui, ${h.f} ! Ta ${seanceNom(d.name)}${when} est bien là${with_}. Beau travail. C'était comment ?`, `Je l'ai sous les yeux, ${h.f} : ${seanceNom(d.name)}${when}, bien notée${with_}.${more(nextSaid(h))}`];
    if (!h.solo) return [`${h.hey} C'est moi qui la note : tu la retrouves dans l'onglet Séances. Dis-moi comment tu te sens après.`, `${h.hey} Je la note de mon côté, et tu la verras dans l'onglet Séances. Des courbatures ?`];
    const last = h.lastDone ? `La dernière que je vois, c'est celle ${deJour(h.lastDone, h.today)}.` : "Je n'en vois pas encore.", mine = h.lastDone ? "L'autre" : "La tienne";
    return [`${h.hey} ${last} Si tu en as fait une${h.lastDone ? " autre" : ""}, note-la avec ${NOTE_IT} : elle comptera au bon jour.`, `${h.hey} ${last} ${mine} n'est peut-être pas enregistrée : ${FORGET}.`];
  },
  bilanpas: h => (h.bilan.open ? [`${h.easy} Il t'attend encore sur « Aujourd'hui » : deux minutes, et c'est fait.`, `${h.easy} Tu peux encore le remplir, il est sur « Aujourd'hui ». Même court, il m'aide.`] : [`${h.easy} On fera le point au prochain, ${word(h, h.bilan.next)}. En attendant, dis-moi en deux mots comment s'est passée ta semaine.`, `${h.easy} Raconte-moi juste ta semaine en une phrase, ça me suffit pour ajuster.`]),
  /* ---- Argent ---- */
  facture: h => [`${h.hey} Bien sûr, je te l'envoie. C'est pour quelle période, et à quel nom ?`, `${h.hey} Pas de souci. Dis-moi ce qu'il te faut dessus (nom, mois, montant), et je te la prépare.`],
  rib: h => (/\bcombien\b/.test(h.s) ? h.due ? [`${h.hey} ${h.due.many ? `Il reste ${eur(h.due.sum)} en tout, depuis l'échéance` : `Il reste ${eur(h.due.sum)}, pour l'échéance`} du ${endDot(fmtDM(h.due.date))} Dis-moi comment tu préfères régler.`, `${h.hey} C'est ${eur(h.due.sum)}, ${h.due.many ? "en tout, depuis l'échéance" : "pour l'échéance"} du ${endDot(fmtDM(h.due.date))} Préviens-moi quand c'est parti, et je le note.`]
    : [`${h.hey} Je regarde où on en est, et je te donne le montant exact.`, `${h.hey} Je vérifie de mon côté, et je te dis ça tout de suite.`]
    : [`${h.hey} Je t'envoie ce qu'il faut tout de suite.`, `${h.hey} Pas de souci, je te donne ça dans la foulée. Dis-moi si tu préfères régler autrement.`]),
  paye: h => {
    // Un paiement noté il y a une semaine n'est pas celui d'hier : « bien reçu » seulement si les jours collent.
    const p = h.paid, most = /\b(?:hier|ce matin|aujourd'hui|viens de|a l'instant)\b/.test(h.s) ? 2 : /\?|\b(?:recu|eu|vu)\b/.test(h.s) ? 10 : 4;
    if (/\b(?:vais|demain|peux te|semaine prochaine|fin du mois|debut du mois|plus tard|lundi|vendredi)\b/.test(h.s) && !/\bt'ai\b/.test(h.s)) return [`${h.easy} Merci de me prévenir.`, `Ça me va, ${h.f}, merci de me tenir au courant.`];
    return p && p.ago <= most ? [`Oui, ${h.f}, bien reçu : ${eur(p.amount)}, le ${endDot(fmtDM(p.on))} Merci !`, `${h.thanks} C'est bien arrivé (${eur(p.amount)}), tout est en ordre.`] : [`${h.thanks} Je vérifie sur mon compte, et je te confirme dès que c'est arrivé.`, `${h.ok} Je regarde, et je te dis dès que je le vois. Merci d'avoir prévenu.`];
  },
  tarif: h => {
    const b = h.c.billing || /** @type {Partial<import("../lib/types.js").Billing>} */ ({}), price = isNum(b.price) && b.price > 0 ? eur(b.price) : "";
    const own = !price ? "" : b.formula === "mensuel" ? `Ta formule est à ${price} par mois` : b.formula === "forfait" ? `Ton forfait est à ${price}${b.sessionsTotal ? ` pour ${plural(b.sessionsTotal, "séance")}` : ""}` : b.formula === "seance" ? `Ta séance est à ${price}` : "";
    if (/\b(?:a deux|pour deux|duo|groupe|copine|copain|amie?|soeur|frere|mari|femme)\b/.test(h.s)) return [`${h.hey} À deux, on se motive ! Dis-moi avec qui, et combien de fois par semaine : je te fais une proposition.`, `${h.hey} Bonne idée. Dis-moi avec qui et quels jours, et je te propose quelque chose.`];
    if (/\bchere?s?\b/.test(h.s)) return [`Merci de me le dire franchement, ${h.f}. On peut chercher une formule plus légère : dis-moi ce qui irait pour ton budget.`, `${h.ok} On peut voir ça ensemble : moins de séances, ou un suivi plus simple. Dis-moi ce que tu peux mettre chaque mois, sans gêne.`];
    return own ? [`${h.hey} ${own}. Si tu veux en changer, dis-moi ce qui t'arrange, et je te fais une proposition.`, `${h.hey} ${own}. Tu voulais savoir pour toi, ou pour quelqu'un d'autre ?`] : [`${h.hey} Je t'envoie le détail. Tu cherches plutôt des séances avec moi, ou un suivi à distance ?`, `${h.hey} Dis-moi combien de séances tu aimerais, et je te fais une proposition.`];
  },
  /* ---- Exercices, matériel, app ---- */
  prise: h => (h.solo ? [`${h.easy} Dans ta séance, touche les trois points, « Remplacer », puis « Machine prise » : l'app te donne un équivalent pour les mêmes muscles. Tu peux aussi passer au suivant et y revenir après.`, `${h.hey} Passe à l'exercice suivant et reviens-y quand elle se libère : les trois points, puis « Plan de la séance ». Sinon, « Remplacer », puis « Machine prise ».`] : [`${h.easy} On s'adapte sur place : j'ai toujours un autre exercice pour les mêmes muscles.`, `${h.hey} Pas grave, on change l'ordre ou l'exercice ensemble.`]),
  changerexo: h => {
    const ex = exerciseOf(h), alt = ex ? swapsOf(ex.id) : [], name = ex ? `« ${low(ex.name)} »` : "";
    if (!ex || !alt.length) return [`${h.easy} Dis-moi lequel, et ce qui te gêne dessus : je te le change.`, `${h.hey} Oui, on peut toujours changer. C'est quel exercice, et pourquoi : le matériel, le geste, l'envie ?`];
    return [`Oui, ${h.f}. À la place de ${name}, pour les mêmes muscles : ${or(alt)}.${h.solo && ex.mine ? " Dans ta séance, les trois points, puis « Remplacer »." : ""}`, `${h.hey} Bien sûr : ${or(alt)}, ça travaille la même chose. Dis-moi ce qui te gêne dans ${name}, que je te le change pour de bon s'il le faut.`];
  },
  ordre: h => [`${h.hey} Oui, tu peux changer l'ordre. Garde juste les exercices les plus lourds au début, quand tu as toute ton énergie, et finis par le cardio et les abdos.`, `${h.hey} Pas de souci si la salle est pleine${h.solo ? " : dans les trois points de ta séance, « Plan de la séance » te laisse choisir l'exercice" : ""}. Sinon, garde l'ordre prévu : les plus lourds d'abord.`],
  chaleur: h => (h.careful || h.wary ? [`${h.hey} Par cette chaleur, on lève le pied : une marche tôt le matin, à l'ombre, ou rien. Bois souvent, et au moindre vertige, tu t'arrêtes et tu te mets au frais.`, `${h.easy} Pas de séance dehors ni en plein après-midi en ce moment. Repos, de l'eau, et on reprend quand ça retombe.`]
    : [`${h.hey} Pas entre midi et 18 h. Tôt le matin ou au frais, une séance courte et tranquille, avec de l'eau à portée de main. Si la tête te tourne, tu t'arrêtes et tu te mets au frais.`, `${h.easy} On ne force pas par cette chaleur : fais plus court et plus léger, ou décale à demain matin. Bois avant, pendant et après.`]),
  etirer: h => [`${h.hey} Avant la séance, un échauffement qui bouge vaut mieux que de longs étirements. Après, ou un autre jour, étire-toi doucement si ça te fait du bien : 20 à 30 secondes par muscle, sans avoir mal.`, `${h.hey} Ce n'est pas obligatoire. Garde-les pour après, ou pour un jour de repos, tranquillement et sans forcer. Avant, on s'échauffe en bougeant.`],
  reglages: h => (h.solo ? [`${h.hey} Regarde l'étiquette collée sur l'appareil : le dessin montre la position. Mets le plus petit poids, fais deux ou trois répétitions, et ajuste le siège si ça coince. Un doute ? Envoie-moi une photo ici.`, `${h.hey} C'est laquelle ? Envoie-moi une photo, et je te dis où te placer. Sur place, demande aussi à l'accueil : c'est leur métier, et tout le monde le fait.`]
    : [`${h.hey} On la règle ensemble à la prochaine séance, et tu noteras ta position. C'est laquelle ?`, `Pas de panique, ${h.f} : je te montre la prochaine fois. Dis-moi juste laquelle.`]),
  corriger: h => (/\b(?:pesee|balance|pese|mon poids)\b/.test(h.s) && !/\b(?:squat|developpe|souleve|serie|seance|haltere\w*|barre)\b/.test(h.s) ? [`${h.easy} Dans Progrès, sous la courbe de ton poids, touche « Corriger une pesée » : tu peux revenir jusqu'à sept jours en arrière.`, `${h.easy} Ça se corrige en deux touches : onglet Progrès, sous la courbe, « Corriger une pesée ».`]
    : [`${h.easy} Dans Séances, sous « Historique », ouvre la séance de ce jour-là, touche la série et change le chiffre : tes records se recalculent tout seuls. C'est possible jusqu'à sept jours en arrière.`, `${h.easy} Ça se corrige : onglet Séances, « Historique », puis la séance et la série. Tu as sept jours pour le faire.`]),
  maison: h => [`Oui, ${h.f}, sans problème.${h.solo ? " Pour ce qui demande du matériel, touche « Remplacer », puis « Pas le matériel » : l'app te donne un équivalent." : ""} Dis-moi ce que tu as chez toi, et je t'adapte la suite.`, `${h.hey} Bien sûr : un peu de place et une chaise suffisent. Dis-moi ce que tu as sous la main, et je te prépare une version maison.`],
  cquoi: h => {
    const a = asked(h.s), ex = a && a.exercise ? exerciseOf(h) : null, what = ex ? plainOf(ex.id) : "", w = a && a.word;
    if (ex && what) return [`${h.hey} C'est un exercice. ${what}${more(drawn(h, ex.mine))}`, `Bonne question, ${h.f} ! ${what}${more(drawn(h, ex.mine))} Si ça reste flou, dis-le-moi.`];
    if (w) return [`Bonne question, ${h.f} ! ${w.text}`, `${h.hey} ${w.text} Les autres mots sont dans Moi, « Aide ».`];
    return [`Bonne question, ${h.f} ! Dis-moi où tu l'as vu, et je t'explique avec un exemple.`, `${h.hey} Je t'explique ça. Tu as aussi une petite définition dans Moi, « Aide ».`];
  },
  geste: h => {
    const ex = exerciseOf(h), cue = ex ? cueOf(ex.id) : "", n = ex ? `« ${ex.name} »` : "", unsure = /\b(?:comme il faut|correctement|bien (?:faire|fais|fait)|pas (?:sure?|certaine?)|bon (?:geste|mouvement))\b/.test(h.s), show = more(drawn(h, !ex || ex.mine));
    if (!h.solo) return cue ? [`${h.hey} On reprend ${n} ensemble à la prochaine séance. D'ici là, retiens : ${cue}`, `Tu fais bien de demander, ${h.f}. On prend cinq minutes dessus la prochaine fois. L'essentiel : ${cue}`]
      : [`${h.hey} On le reprend ensemble à la prochaine séance, sans charge. Dis-moi juste lequel te pose question.`, `Tu fais bien de demander, ${h.f}. On prend cinq minutes dessus la prochaine fois : c'est quel exercice ?`];
    if (cue && unsure) return [`Tu fais bien de demander, ${h.f}. L'essentiel, pour ${n} : ${cue} Si tu veux que je vérifie, ${FILM}.`, `${h.hey} Pour ${n}, retiens ça : ${cue} Fais une série légère, sans te presser, et dis-moi ce que tu sens.${show}`];
    if (cue) return [`${h.hey} ${ex && ex.nth ? `Tu parles de ${n} ? L'essentiel` : `Pour ${n}, l'essentiel`} : ${cue}${show} Dis-moi à quel moment ça coince.`, `Pas de panique, ${h.f}. ${n} : ${cue} Commence léger et lentement.${show} Si ça ne passe pas, on le change.`];
    return unsure ? [`Tu fais bien de demander, ${h.f}. Le plus simple : ${FILM}. Dis-moi aussi de quel exercice tu parles.`, `${h.hey} De quel exercice tu parles ? Prends plus léger en attendant, et compare avec « Comment faire ? », dans ta séance : tu as le dessin et les étapes.`]
      : [`${h.hey} Dis-moi lequel, et à quel moment ça coince : je t'explique pas à pas. En attendant,${show}`, `Tu fais bien de demander, ${h.f}. De quel exercice tu parles ? Le geste est aussi en dessin dans ta séance, sous « Comment faire ? ».`];
  },
  video: h => (/\b(?:tu as|t'as|aurais|as-tu|envoie-moi|existe|il y a|y a)\b.*\bvideos?\b/.test(h.s) && !/\b(?:regard\w*|vu|recu|ma video)\b/.test(h.s) ? [`${h.hey} ${drawn(h, true)} Si ça ne suffit pas, dis-moi lequel, et je te le montre.`, `${h.hey} Dans ta séance, touche « Comment faire ? » : tu as le dessin et les étapes. Dis-moi de quel exercice tu parles, je complète.`]
    : [`Avec plaisir, ${h.f} ! L'app ne prend pas encore les vidéos : envoie-la-moi par SMS ou WhatsApp. Filme de côté, en entier, sur quelques répétitions.`, `Bonne idée, ${h.f} : c'est le meilleur moyen de corriger un geste. Envoie-la par SMS ou WhatsApp, l'app ne les prend pas encore.`]),
  quivoit: h => (h.photos ? [`${h.hey} Toi, et moi parce que tu les as partagées. Personne d'autre. Tu changes d'avis quand tu veux, dans Moi, « Ce ${queNom(h.coach)} voit ».`, `${h.hey} Je les vois parce que tu l'as choisi, et ça s'arrête là. Un seul bouton pour revenir en arrière : Moi, « Ce ${queNom(h.coach)} voit ».`]
    : [`${h.hey} Toi, et personne d'autre : tes photos de progrès restent chez toi, je ne les vois pas.${h.away ? "" : ` Si un jour tu veux mon avis, tu les partages dans Moi, « Ce ${queNom(h.coach)} voit ».`}`, `${h.hey} Rien qu'à toi. Je ne vois que celles que tu m'envoies ici, dans notre fil.${h.away ? "" : " Pour le reste, c'est toi qui décides, dans Moi."}`]),
  voitquoi: h => {
    // Ce que l'élève partage vraiment (`coachSees`), dit par son coach, sans rien promettre de plus.
    const sees = (/** @type {any} */ k) => coachSees(h.c, k), said = [["forme", "ta forme du jour"], ["corps", "ton poids"], ["corps", "tes mensurations"], ["nutrition", "tes repas"], ["photos", "tes photos de progrès"]].filter(([k]) => sees(k)).map(([, t]) => t);
    const place = `dans Moi, « Ce ${queNom(h.coach)} voit »`;
    if (h.away) return [`${h.hey} Pour l'instant, presque rien : ce que tu notes reste sur ton téléphone. Et c'est toi qui choisis ce que tu partages, dans Moi.`, `${h.hey} Rien n'arrive chez moi sans que tu l'aies choisi. Ce que tu notes reste sur ton téléphone pour l'instant.`];
    if (/\bassistant\b|\bmes (?:questions|echanges)\b/.test(h.s)) return [`${h.hey} Non : ce que tu demandes à l'assistant reste entre lui et toi. Je ne vois que ce que tu me transmets toi-même.`, `${h.hey} Non, rien. Il y a un bouton pour me transmettre une question : sans lui, elle reste à toi.`];
    // Une chose précise : oui ou non d'abord.
    const one = /\bcycle\b|\bregles\b/.test(h.s) ? { on: !!(h.c.cycle && h.c.cycle.enabled) && cycleShared(h.c), yes: cycleFeltShared(h.c) ? "Oui, le jour de ton cycle et comment tu te sens : c'est ce qui me permet de t'alléger au bon moment. Jamais ton flux ni les dates." : "Seulement le jour de ton cycle et si tu as tes règles : jamais tes notes ni les dates.", no: "ton cycle" }
      : /\b(?:poids|pesees?|balance|mesures|mensurations)\b/.test(h.s) ? { on: sees("corps"), yes: "Oui, ton poids et tes mensurations, parce que tu les partages avec moi.", no: "ton poids" }
      : /\b(?:repas|mange)\b/.test(h.s) ? { on: sees("nutrition"), yes: "Oui, je vois les repas que tu notes, et je ne juge rien : ça m'aide à te conseiller.", no: "tes repas" }
      : /\b(?:forme|sommeil|douleurs|humeur)\b/.test(h.s) ? { on: sees("forme"), yes: "Oui, ton sommeil, ton énergie et tes douleurs : c'est ce qui me permet d'adapter ta séance.", no: "ta forme du jour" } : null;
    const only = /\bqui\b/.test(h.s) ? " Personne d'autre ne voit ça." : "";
    if (one) return one.on ? [`${h.hey} ${one.yes}${only} Tu peux couper ce partage quand tu veux, ${place}.`, `${h.hey} ${one.yes}${only} Et tu changes d'avis quand tu veux : ${place}.`]
      : [`${h.hey} Non, tu ne partages pas ${one.no} avec moi, et c'est ton choix. Si tu changes d'avis, c'est ${place}.`, `${h.hey} Non : ${one.no}, je ne le vois pas. C'est toi qui décides, ${place}.`.replace("tes repas, je ne le", "tes repas, je ne les").replace("ta forme du jour, je ne le", "ta forme du jour, je ne la")];
    return [`${h.hey} Tes séances et ton questionnaire santé, toujours.${said.length ? ` Et ce que tu as choisi de partager : ${joinFr(said)}.` : ""} Le reste, non. Tu changes ça quand tu veux, ${place}.`,
      `${h.hey} ${said.length ? `En plus de tes séances et de ton questionnaire santé, je vois ${joinFr(said)}` : "Je vois tes séances et ton questionnaire santé, c'est tout"}. Tes questions à l'assistant restent à toi. Tout se règle ${place}.`];
  },
  photo: h => (/\b(?:repas|assiette|plat|frigo)\b/.test(h.s) ? [`${h.thanks} Ça m'aide beaucoup. Je regarde, et je te dis.`, `Bien reçu, ${h.f} ! Je regarde et je te fais un retour. Dis-moi aussi si tu avais encore faim après.`]
    : h.sentPhoto || h.photos ? [`${h.thanks} Je regarde ça et je te dis. Garde la même lumière et la même distance à chaque fois, c'est plus facile à comparer.`, `Bien reçu, ${h.f}, merci de ta confiance. Je regarde et je te réponds.`]
      : [`${h.thanks} Si tu parles de tes photos de progrès, je ne les vois pas : tu peux les partager dans Moi, « Ce ${queNom(h.coach)} voit ». C'est toi qui décides.`, `${h.ok} Celles que tu m'envoies ici, je les vois. Tes photos de progrès, elles, restent chez toi tant que tu ne les partages pas.`]),
  bug: h => [`Pardon pour ça, ${h.f}. Ferme l'app complètement, puis rouvre-la. Si ça continue, envoie-moi une capture d'écran et dis-moi ce que tu faisais. Surtout, n'efface rien.`, `Merci de me le signaler, ${h.f}. Vérifie ta connexion, ferme l'app et rouvre-la : tes données restent sur ton téléphone. Ça coince toujours ? Envoie-moi une capture d'écran.`],
  salle: h => [`Super, ${h.f} ! Dis-moi ce qu'il y a là-bas, machines et haltères, et les jours où tu y vas : j'adapte ton programme.`, `Bonne nouvelle, ${h.f} ! La première fois, prends le temps de repérer les lieux, sans pression. Dis-moi ensuite quelles machines tu as vues, et j'ajuste.`],
  materiel: h => (/\b(?:pas|plus|sans)\b/.test(h.s) ? [`${h.easy} ${h.solo ? "Dans ta séance, touche « Remplacer », puis « Pas le matériel » : l'app te propose un équivalent. " : ""}Et dis-moi ce que tu as sous la main, j'adapte ton programme.`, `${h.easy} On fait autrement : dis-moi ce que tu as chez toi (chaise, élastique, bouteilles), et je t'adapte tout ça.`]
    : [`Super, ${h.f} ! Dis-moi ce que tu as en tout chez toi, et j'adapte ton programme.`, `Bonne nouvelle, ${h.f} ! On va pouvoir s'en servir : je mets ton programme à jour, et je te dis.`]),
  fermee: h => (h.solo ? [`${h.easy} Fais ta séance à la maison : touche « Remplacer », puis « Pas le matériel », et l'app te propose autre chose. Sinon, déplace-la à la réouverture.`, `Merci de me prévenir, ${h.f}. Elle rouvre quand ? D'ici là, je peux te préparer une séance sans matériel.`] : [`Merci de me prévenir, ${h.f}. On trouve un autre endroit ou un autre jour : qu'est-ce qui t'arrange ?`, `${h.easy} On peut faire la séance dehors, ou chez toi. Dis-moi ce que tu préfères.`]),
  /* ---- Comment il va ---- */
  fatigue: h => (LASTS.test(h.s) ? [`Repose-toi, ${h.f}, c'est la priorité. On allège cette semaine : une séance courte ou une marche, pas plus. Ça dure depuis quand ? Si ça ne passe pas, parles-en à ton médecin.`, `Merci de me le dire, ${h.f}. Couche-toi plus tôt quelques soirs, mange à ta faim, et lève le pied sur les séances. Si ça dure plus de deux semaines, vois ton médecin.`]
    : [`Repose-toi, ${h.f}.${h.solo ? " Si tu veux bouger quand même, note ta forme sur « Aujourd'hui » : ta séance s'adapte." : ""} Une marche, ou rien du tout, c'est très bien aussi.`, `${h.easy} Les jours sans énergie, on fait plus léger, ou on décale. Écoute-toi, et dis-moi comment ça va demain.`]),
  sommeil: h => (/\bveille (?:des?|d'une|de (?:ma|la|mes|chaque)) ?(?:\w+ )?seances?\b|\bavant (?:les|mes|chaque|ma|la) seances?\b/.test(h.s) ? [`Ce n'est pas idiot, ${h.f}, c'est le trac. Tu n'as rien à prouver : commence très léger, et arrête-toi quand tu veux. Qu'est-ce qui te tracasse le plus avant d'y aller ?`, `Merci de me le dire, ${h.f}. On enlève la pression : la prochaine, fais juste l'échauffement et un exercice, le reste est en bonus. Et dis-moi ce qui t'inquiète.`]
    : LASTS.test(h.s) || /\bdors\b/.test(h.s) ? [`Merci de me le dire, ${h.f}. Sans sommeil, le corps récupère mal : rien de dur en attendant. Qu'est-ce qui te réveille, ou t'empêche de dormir ? Si ça dure, parles-en à ton médecin.`, `${h.f}, on lève le pied sur les séances le temps que ça s'arrange : une marche en journée aide déjà. Dis-moi depuis quand ça dure. Et si ça continue, vois ton médecin.`]
    : [`${h.brave} Aujourd'hui, une séance plus légère ou une marche suffit, et rien n'est à rattraper. Couche-toi tôt ce soir si tu peux.`, `${h.easy} ${h.solo ? "Note ta nuit sur « Aujourd'hui » : ta séance s'adapte toute seule. " : ""}Et si tu ne tiens pas debout, repose-toi, on verra demain.`]),
  flemme: h => {
    if (/\b(?:cuisin\w*|a manger|courses|repas)\b/.test(h.s)) return [`Fais au plus simple, ${h.f} : des œufs, des légumes surgelés et du pain, dix minutes et c'est un vrai repas.`, `Ça arrive, ${h.f}. Une boîte de thon ou de pois chiches, des tomates, du pain : rien à cuire, et c'est très bien.`];
    if (/\b(?:travail\w*|boulot|bosser|menage|vaisselle|repass\w*|ranger|sortir)\b/.test(h.s)) return [`Courage, ${h.f} ! Dix minutes de marche avant, et la journée passe déjà mieux.`, `On a tous des jours comme ça, ${h.f}. Fais juste le minimum, et garde un petit moment pour toi.`];
    // Rien de prévu aujourd'hui, ou déjà fait : « lance-toi pour cinq minutes » n'aurait pas de sens. Un manque d'envie qui dure garde sa réponse.
    const d = h.on(h.today), lasting = /\b(?:en ce moment|cette semaine|depuis|ces temps|ces jours|plus|demotiv\w*|jamais|toujours)\b/.test(h.s), k = dayAsked(h);
    if (d && !lasting && !h.open && (!k || k === h.today) && !h.away) {
      if (d.kind === "repos") return [`Ça tombe bien, ${h.f} : aujourd'hui, c'est repos. Profites-en, sans culpabiliser.${more(nextSaid(h))}`, `Alors repose-toi, ${h.f} : rien n'est prévu aujourd'hui.${more(nextSaid(h))} D'ici là, une petite marche si l'envie revient.`];
      if (d.status === "faite") return [`Tu as déjà fait ta séance aujourd'hui, ${h.f} : ce soir, tu ne dois rien à personne. Repose-toi.`, `C'est mérité, ${h.f} : ta séance est faite. Mange bien, dors tôt, et savoure.`];
    }
    return [`Ça arrive à tout le monde, ${h.f}. Lance-toi pour cinq minutes, sans rien te promettre de plus : souvent, la suite vient toute seule. ${h.short ? "Et tu as la « Version courte », dans les trois points de ta séance." : "Et si ça ne vient pas, tu t'arrêtes là."}`, `Je comprends, ${h.f}. Pas besoin d'avoir envie : mets juste tes baskets, et vois après. Dix minutes, ça compte déjà.`];
  },
  regles: h => (/\bretard\b/.test(h.s) ? [`Merci de ta confiance, ${h.f}. Un test, ton médecin ou une sage-femme te dira vite ce qu'il en est. D'ici là, on garde des séances tranquilles, et tu m'en reparles si tu veux.`, `Merci de me le dire, ${h.f}. Fais le point avec un test, ton médecin ou une sage-femme. En attendant, rien de dur, et rien n'est à rattraper.`] : [`${h.easy} Fais comme tu te sens : séance normale si ça va, plus légère ou une marche si c'est dur. Rien n'est à rattraper.`, `Merci de me le dire, ${h.f}. Ces jours-là, tu peux faire moins lourd, plus court, ou te reposer. Ça repart après.`]),
  peine: h => [`${h.brave} Ces moments-là sont durs. Viens bouger si ça te fait du bien, sans rien te demander de plus. Et si tu as besoin de parler, je suis là.`, `Merci de me l'avoir dit, ${h.f}. Une séance courte, une marche, ou rien du tout cette semaine : c'est toi qui choisis. Prends soin de toi, et donne-moi des nouvelles.`],
  stress: h => [`${h.brave} Ces semaines-là, vise le minimum : une séance courte fait souvent redescendre la pression. Dis-moi si je dois alléger ton programme.`, `Je comprends, ${h.f}. Le sport doit t'aider, pas en rajouter : garde juste ce qui te fait du bien cette semaine, et on reprend après.`],
  examen: h => [`Bon courage, ${h.f} ! D'ici là, une ou deux séances courtes suffisent : ça aide même à se concentrer. Dis-moi quand c'est passé, et on remet tout en route.`, `Je pense à toi, ${h.f} ! Donne-moi les dates : j'allège ton programme jusque-là. Dors bien, c'est ce qui aide le plus.`],
  famille: h => (/\bgarder\b/.test(h.s) ? [`${h.easy} La famille d'abord : ta séance se déplace. Et si tu veux bouger quand même, dix minutes à la maison pendant une sieste, ça compte.`, `Je comprends, ${h.f}. Choisis un autre jour, ou fais plus court à la maison : dis-moi ce qui est jouable cette semaine.`]
    : [`${h.brave} La famille d'abord : ta séance se déplace, et rien n'est à rattraper. Donne-moi des nouvelles.`, `Prends soin de ta famille, ${h.f}, ta séance attendra. J'espère que ça va vite s'arranger.`]),
  proche: h => [`Je pense à toi et aux tiens, ${h.f}. Prends le temps qu'il faut : tes séances attendront. Et si tu as besoin de parler, je suis là.`, `Merci de me l'avoir dit, ${h.f}. Occupe-toi de tes proches, je m'occupe du programme. Donne-moi des nouvelles quand tu peux.`],
  doute: h => {
    const n = h.month.sessions, did = n > 2 ? `Tu as fait ${n} séances en quatre semaines, ce n'est pas rien.` : "Tout le monde a commencé quelque part, et ça se travaille.";
    return OUT_OF_PLACE.test(h.s) ? [`Tu as toute ta place, ${h.f}. À la salle, il y a des gens qui commencent, de tous les âges et de tous les gabarits. On y va à ton rythme, et je suis là.`, `Je t'arrête tout de suite, ${h.f} : il n'y a pas de corps « pour » la salle. On part de là où tu en es. Et si un endroit ou une heure te met mal à l'aise, dis-le-moi, on s'adapte.`]
      : [`Je t'arrête tout de suite, ${h.f} ! ${did} Dis-moi ce qui coince, et on règle ça ensemble.`, `Tu te juges bien plus durement que moi, ${h.f}. ${did} Raconte-moi ce qui s'est passé, et je t'adapte la suite.`];
  },
  bien: h => [`${h.glad} C'est le fruit de ta régularité. On continue comme ça.`, `Quelle belle nouvelle, ${h.f} ! Retiens cette sensation : c'est elle qui fait tenir.${more(nextSaid(h))}`],
  /* ---- Envies et goûts ---- */
  aime: h => {
    const ex = exerciseOf(h);
    return [`${h.glad} ${ex ? `Je garde donc « ${low(ex.name)} » pour la suite.` : "On garde ce qui marche, et je te prépare la suite dans le même esprit."}`, `Tant mieux, ${h.f} ! C'est quand ça plaît que ça dure. ${ex ? "C'est noté, j'en remettrai." : "Dis-moi ce que tu as préféré, j'en remettrai."}`];
  },
  aimepas: h => {
    const ex = exerciseOf(h), alt = ex ? swapsOf(ex.id, true) : [];
    if (alt.length) return [`${h.easy} Aucun exercice n'est obligatoire, je te le change. À la place, je te propose : ${or(alt)}. Ça te tente ?`, `Merci de me le dire, ${h.f}. On travaille la même chose autrement : ${or(alt)}. Tu préfères quoi ?`];
    if (ex) return [`${h.easy} Dis-moi ce qui te gêne dessus, et je te le change.`, `Merci de me le dire, ${h.f}. Je te cherche autre chose : il y a toujours une autre façon de travailler les mêmes muscles.`];
    if (/\b(?:cet|un|l'|d'un) ?(?:exercice|exo)\b/.test(h.s)) return [`${h.easy} Dis-moi lequel, et je te le change.`, `Merci de me le dire, ${h.f}. C'est lequel ? Il y a toujours une autre façon de travailler les mêmes muscles.`];
    return [`Merci de me le dire franchement, ${h.f}. Dis-moi ce qui te plaît le moins, et ce que tu ferais plus volontiers : je change ça.`, `Tu fais bien de me le dire, ${h.f} : un programme qui ennuie ne tient pas. Qu'est-ce que tu aimerais y trouver ?`];
  },
  long: h => [`${h.easy} On peut raccourcir.${h.short ? " Dans ton app, tu as déjà la « Version courte », dans les trois points de ta séance : 20 minutes au plus." : ""} Dis-moi la durée qui t'irait vraiment.`, `Tu fais bien de me le dire, ${h.f}. Combien de temps tu veux y passer ? Je te refais des séances à cette durée.`],
  objectif: h => (h.careful ? [`Merci de m'en parler, ${h.f}. Moi, je vise d'abord ta forme et ton énergie. Dis-moi ce que tu aimerais ressentir dans trois mois, et je construis autour.`, `${h.hey} On en parle ensemble : qu'est-ce qui te ferait du bien, au quotidien ? Je pars de là.`]
    : tooFast(h.s) ? [`Je comprends l'envie, ${h.f}, mais aussi vite, ça fatigue, ça fait perdre du muscle, et ça revient. Un rythme qui tient, c'est 0,5 à 1 kg par semaine, en mangeant à ta faim. On part là-dessus ?`, `${h.ok} Je préfère te le dire franchement : c'est trop rapide pour être sain. On vise plus doux, et on le garde. Dis-moi ce qui te presse, on trouve une solution.`]
    : [`Bonne idée d'en parler, ${h.f}. Dis-moi ce que tu aimerais voir changer dans trois mois, et j'adapte ton programme.${/\bventre\b/.test(h.s) ? " Pour le ventre, on ne choisit pas où le corps puise : c'est l'ensemble qui compte, séances, repas et sommeil." : ""}`, `${h.hey} C'est noté, on peut tout à fait changer de cap. Tu peux t'entraîner combien de fois par semaine ? Je te refais un plan.`]),
  course: h => (/\b(?:ski\w*|trek\w*|rando\w*|montagne|gr\d*|compostelle)\b/.test(h.s) ? [`Ça se prépare très bien, ${h.f} ! Des jambes solides, du souffle, et le jour venu tu en profites. C'est à quelle date ? J'adapte tes séances d'ici là.`, `Bonne idée de s'y prendre maintenant, ${h.f}. Donne-moi la date et ce qui est prévu, et je te prépare pour ça. En attendant, marche en montée dès que tu peux.`] : [`Quel beau projet, ${h.f} ! C'est à quelle date ? On monte la distance petit à petit, et je cale tes séances autour.`, `J'adore, ${h.f} ! Donne-moi la date et ce que tu cours aujourd'hui sans t'arrêter : je te prépare la progression.`]),
  ami: h => (/\bmeme (?:compte|programme|app\w*|seances?|telephone)\b|\bla (?:mienne|sienne)\b|\b(?:mon programme|mes seances)\b/.test(h.s) ? [`Avec plaisir, ${h.f} ! Par contre, chacun son programme et son téléphone : sinon, les séances et les poids se mélangent. Donne mon numéro, et on en parle.`, `Bonne idée, ${h.f}, à deux on tient mieux ! Il faut juste un programme à part, adapté à son niveau. Dis-moi son objectif, et je te fais une proposition.`]
    : /\bvenir\b/.test(h.s) ? [`Avec plaisir, ${h.f}, plus on est, mieux c'est ! Dis-moi son niveau, et si tout va bien côté santé.`, `${h.hey} Bonne idée. Préviens-moi juste du jour, pour que je prévoie la séance pour deux.`] : [`Merci d'avoir pensé à moi, ${h.f} ! Donne mon numéro, ou envoie-moi le sien si c'est d'accord, et j'appelle.`, `C'est gentil, ${h.f}, merci ! On peut faire connaissance par téléphone, sans engagement : donne mon numéro.`]),
  sport: h => {
    const k = dayAsked(h), n = h.next, soft = /\b(?:yoga|pilates|stretching|natation|nager|piscine|aquagym|marcher|marche nordique|rando\w*)\b/.test(h.s), w = k ? word(h, k) : "", spare = h.hurt ? ` Et rien qui réveille ${h.hurt}.` : "";
    if (h.mother) return [`${h.hey} Bonne idée de bouger. En ce moment, demande d'abord à ta sage-femme ou à ton médecin ce que tu peux faire, et on s'organise avec ça.`, `${h.hey} Avec l'accord de ta sage-femme ou de ton médecin, oui. Dis-moi ce qu'on t'a répondu, et j'adapte tes séances.`];
    if (h.pending) return [`On attend d'abord l'avis d'un professionnel de santé, ${h.f}. D'ici là, la marche, autant que tu veux, et tes séances douces. Dis-moi dès que tu l'as.`, `J'aime cette envie, ${h.f} ! Parles-en d'abord à un professionnel de santé, comme convenu. En attendant, une marche tranquille, c'est parfait.`];
    if (h.hushed) return [`Oui, ${h.f}, si tu te sens bien, et sans forcer. Au moindre doute, tu t'arrêtes, et dis-moi comment ça s'est passé.`, `${h.hey} Oui, tranquillement, et sans chercher la performance. Écoute ton corps, et raconte-moi après.`];
    if (k && n && n.date === k) return soft ? [`Oui, ${h.f}, tranquillement. Garde quand même de l'énergie pour ta ${seanceNom(n.name)}, prévue ${w}.${spare}`, `${h.hey} Oui, avant ou après ta ${seanceNom(n.name)}, si tu y vas doucement.${spare}`]
      : [`${h.hey} Oui, mais ${w} tu as déjà ta ${seanceNom(n.name)} : garde plutôt l'autre pour un jour de repos, à une allure où tu peux encore parler.${spare}`, `Bonne idée, ${h.f} ! ${cap(w)}, garde ta ${seanceNom(n.name)}, et cale ta sortie un jour de repos.${spare}`];
    return soft ? [`Oui, ${h.f}, très bonne idée : ça aide à récupérer. Vas-y en douceur, autant que tu veux.${spare}`, `Avec plaisir, ${h.f} ! C'est parfait un jour de repos. Dis-moi comment tu te sens après.${spare}`]
      : [`Oui, ${h.f}, avec plaisir${k ? ` : ${w}, c'est repos, ça tombe bien` : ""}. Vas-y à une allure où tu peux encore parler${k ? "" : ", et pas la veille d'une grosse séance"}.${spare}`, `Bonne idée, ${h.f} ! Commence tranquillement${k ? "" : ", un jour de repos"}, et note-le dans l'app : ça compte aussi.${spare}`];
  },
  numero: h => [`Merci de me prévenir, ${h.f} : je mets ta fiche à jour.`, `Bien noté, ${h.f}, je change ça tout de suite.`],
  /* ---- La vie, et les réponses en deux mots ---- */
  reussite: h => (/\bmari(?:e|er)\b|\bfiancee?s?\b/.test(h.s) ? [`Félicitations, ${h.f}, quelle belle nouvelle ! Donne-moi la date, et on prépare ça tranquillement, sans pression.`, `Oh, bravo ${h.f}, je suis de tout cœur avec toi ! Dis-moi la date, et on prépare ça tranquillement.`]
    : [`Quelle bonne nouvelle, ${h.f}, bravo ! Profites-en bien ce soir, c'est ta victoire.`, `Bravo ${h.f}, ça fait plaisir à lire ! Et si ton rythme change, dis-le-moi : j'adapte tes jours.`]),
  tabac: h => (/\b(?:recommence|repris|replonge|craqu)\w*/.test(h.s) ? [`Merci de me le dire, ${h.f}. Presque tout le monde s'y reprend à plusieurs fois : rien n'est perdu. Tabac info service t'accompagne gratuitement au 39 89, et je suis là aussi.`, `Pas de jugement, ${h.f}. Choisis une nouvelle date, et on bouge un peu à chaque fois que l'envie monte. Le 39 89 peut t'aider, gratuitement.`]
    : [`Bravo ${h.f} ! Ton souffle va te dire merci. Quand l'envie monte, dix minutes de marche la calment souvent. Et Tabac info service t'accompagne gratuitement au 39 89.`, `Quelle décision, ${h.f}, bravo ! Les jours difficiles, écris-moi, on bouge un peu à la place. Ton médecin, ton pharmacien ou le 39 89 peuvent aussi t'aider.`]),
  demenage: h => [`Bon déménagement, ${h.f} ! Fais-toi aider pour les cartons lourds, et on allège ta semaine si tu veux. Tu changes de salle ou de jours ? Dis-le-moi, j'adapte.`, `Bon courage pour les cartons, ${h.f} ! Cette semaine-là, rien n'est à rattraper. Dis-moi si ta salle ou tes jours changent.`],
  operation: h => [`Merci de me prévenir, ${h.f}. Donne-moi la date : on adapte avant, et après, on attend le feu vert de ton médecin pour reprendre. On ira pas à pas.`, `C'est important que je le sache, ${h.f}. Demande au médecin qui t'opère ce que tu peux faire d'ici là, et quand tu pourras reprendre. Dis-moi la date, j'adapte tout.`],
  maladie: h => [`Merci de me le dire, ${h.f}, c'est important : je le note. Qu'en dit ton médecin pour le sport ? Dis-le-moi, et j'adapte tes séances.`, `C'est bien que je le sache, ${h.f}. Demande à ton médecin ce que tu peux faire, et ce qu'il vaut mieux éviter : je m'y tiendrai.`],
  rdvmedecin: h => (/\bprise de sang\b/.test(h.s) ? [`Merci de me prévenir, ${h.f}. Ce jour-là, mange un vrai repas après, et garde la séance pour le lendemain si tu te sens faible. Dis-moi si ton médecin veut qu'on adapte quelque chose.`, `Bien noté, ${h.f}. Pas de séance juste après : mange, bois, et on reprend quand tu te sens bien. Raconte-moi ce qu'on t'aura dit.`] : [`Bonne idée, ${h.f}. Demande sur place ce que tu peux faire et ce qu'il vaut mieux éviter, puis dis-le-moi : j'adapte tes séances.`, `Tu fais bien, ${h.f}. Raconte-moi ensuite ce qu'on t'a dit, et on ajuste le programme.`]),
  alcoolhier: h => (h.mother ? [`Merci de me le dire, ${h.f}. Parles-en simplement à ta sage-femme ou à ton médecin, c'est la bonne personne. Comment tu te sens aujourd'hui ?`] : [`Merci de me le dire, ${h.f}. Bois de l'eau, mange un vrai repas, et pas de séance dure aujourd'hui. On repart de là.`, `C'est dit, ${h.f}. Aujourd'hui : de l'eau, du repos, une marche si tu en as envie. La vraie séance attendra que tu aies bien dormi.`]),
  balancehs: h => (h.careful ? [`Ce n'est pas grave du tout, ${h.f} : laisse-la de côté. Dis-moi plutôt comment tu te sens, ça me sert bien plus.`] : [`Pas grave, ${h.f} : tes vêtements, ton tour de taille et tes séances en disent autant. Tu te pèseras quand tu pourras.`, `Aucun souci, ${h.f}. Un mètre de couture autour de la taille, une fois par mois, et on voit très bien où tu vas.`]),
  pasfort: h => [`Courage, ${h.f}. Raconte-moi : c'est la fatigue, le moral, ou autre chose ? On adapte ta semaine, rien n'est à rattraper.`, `Merci de me le dire, ${h.f}. Qu'est-ce qui pèse le plus en ce moment ? Ta séance peut attendre, ou se faire tout en douceur.`],
  filperdu: h => { const n = nextSaid(h); return [`${h.easy} ${n || "Je regarde ton programme, et je te dis quoi faire."} Le reste ne se rattrape pas : on repart de là.`, `${h.easy} Oublie ce qui a sauté. ${n ? `${n} C'est tout ce que tu as à retenir.` : "Je te dis quoi faire tout de suite."}`]; },
  perso: h => (/\bou\b[ ?!.]*$/.test(h.s) && !/\bhabites\b|\bvis\b/.test(h.s) ? [`Pardon, ${h.f} ! Je t'appelle tout de suite.`, `Je suis à toi tout de suite, ${h.f}. Dis-moi, qu'est-ce qui se passe ?`] : [`C'est gentil de demander, ${h.f} ! Je te raconte ça de vive voix. Et toi, comment tu vas ?`, `Ah, ça, ${h.f}, on en parle de vive voix ! Et toi, quoi de neuf ?`]),
  trompe: h => [`Je vérifie, ${h.f}. S'il n'était pas pour toi, pardon, et oublie-le !`, `Bonne remarque, ${h.f}, je relis. Si c'est une erreur de ma part, n'en tiens pas compte.`],
  pasrecu: h => [`Je te renvoie ça tout de suite, ${h.f}. Dis-moi si ça arrive, cette fois.`, `Merci de me prévenir, ${h.f}. Je te le renvoie, et si ça ne passe toujours pas, je t'appelle.`],
  pasencore: h => [`Pas de souci, ${h.f}, quand tu peux. Et si quelque chose coince, dis-le-moi.`, `Rien ne presse, ${h.f}. Si c'est compliqué en ce moment, on fait plus simple : dis-moi.`],
  hesite: h => {
    if (h.hurt && /\bpareil\b|\bidem\b|\bcomme d'hab/.test(h.s)) return [`Merci de me le dire, ${h.f}. On continue à ménager ${h.hurt}. Si ça ne passe pas d'ici quelques jours, un médecin ou un kiné y jette un œil. C'est quand, le pire moment ?`];
    if (/^(?:non|nan|pas vraiment|pas specialement)\b/.test(h.s)) return [`D'accord, ${h.f}, merci de me le dire. Je suis là si besoin.`, `Bien noté, ${h.f}. Dis-moi si ça change.`];
    return [`Je comprends, ${h.f}. Qu'est-ce qui te fait hésiter le plus ? On regarde ça ensemble.`, `D'accord, ${h.f}. Dis-moi ce qui t'aiderait, et on part de là.`];
  },
  plustard: h => [`Ça marche, ${h.f} ! Tiens-moi au courant.`, `D'accord, ${h.f}, à ton rythme. Je suis là.`],
  regleok: h => (/\b(?:laisse|oublie)/.test(h.s) ? [`D'accord, ${h.f}. Et si tu veux m'en reparler, je suis là.`, `C'est oublié, ${h.f} ! Tu peux tout me dire, même si ça te paraît bête.`] : [`Parfait, ${h.f} ! Je suis là si besoin.`, `Super, ${h.f}. Dis-moi si ça recommence.`]),
  cava: h => (/\bet toi\b/.test(h.s) ? [`Ça va bien, merci ${h.f} ! Raconte-moi un peu ta semaine.`, `Très bien, merci ${h.f} ! Et tes séances, tu les sens comment ?`] : [`Ça fait plaisir à lire, ${h.f} ! Et si quelque chose te gêne, même petit, dis-le-moi.`, `Tant mieux, ${h.f} ! On continue comme ça.${more(nextSaid(h))}`]),
  /* ---- Politesses ---- */
  monanniv: h => { const k = dayAsked(h); if (/\b(?:etait|s'est (?:bien |tres bien |super bien )?passe|hier)\b/.test(h.s)) return [`Tant mieux, ${h.f} ! Une belle journée, ça compte aussi. On reprend tranquillement.`, `Ça fait plaisir à lire, ${h.f} ! Rien à rattraper, on repart de là.`]; return k && k !== h.today ? [`Bon anniversaire d'avance, ${h.f} ! Profite de ta journée : si une séance tombe ce jour-là, on la déplace.`, `${h.hey} Alors ${word(h, k)}, on fête ça : repos et gâteau !`] : [`Joyeux anniversaire, ${h.f} ! Profite bien de ta journée, la séance peut attendre.`, `Très bon anniversaire, ${h.f} ! Fais-toi plaisir, rien n'est à rattraper.`]; },
  anniversaire: h => [`Merci beaucoup, ${h.f}, ça me touche !`, `C'est adorable, ${h.f}, merci !`],
  voeux: h => (/\bpasse (?:un |de |une )?(?:bon|joyeu)/.test(h.s) ? [`Très bien, merci ${h.f} ! Et toi, tu as bien profité ? On reprend tranquillement.`, `Oui, merci ${h.f} ! J'espère que toi aussi. Rien à rattraper, on repart de là.`] : /\bannee\b|\bvoeux\b/.test(h.s) ? [`Merci, ${h.f}, très bonne année à toi aussi ! Qu'elle t'apporte la santé, et plein de belles séances.`, `Bonne année, ${h.f} ! Hâte de voir tout ce que tu vas faire cette année.`] : /\bnoel\b/.test(h.s) ? [`Joyeux Noël à toi aussi, ${h.f} ! Profite bien, sans penser au programme.`, `Merci, ${h.f}, très joyeux Noël ! Repose-toi, on reprend tranquillement après.`] : [`Merci, ${h.f}, très bonnes fêtes à toi aussi ! Profite bien, on reprend tranquillement après.`, `Bonnes fêtes, ${h.f} ! Savoure, repose-toi, et rien n'est à rattraper.`]),
  weekend: h => {
    const w = /\bweek/.test(h.s) ? "bon week-end" : /\bsoiree\b|\bnuit\b/.test(h.s) ? "bonne soirée" : /\bvacances\b/.test(h.s) ? "bonnes vacances" : /\bsemaine\b/.test(h.s) ? "bonne semaine" : /\bappetit\b/.test(h.s) ? "bon appétit" : "bonne journée";
    return [`Merci, ${h.f}, ${w} à toi aussi !`, `${cap(w)} à toi aussi, ${h.f} !${w === "bon appétit" ? "" : " Repose-toi bien."}`];
  },
  ademain: h => { const m = h.s.match(new RegExp(`\\b(demain|ce soir|tout a l'heure|${DAY_NAMES})\\b`)), w = m ? m[1].replace("a l'heure", "à l'heure") : "bientôt"; return [`À ${w}, ${h.f} !`, `Ça marche, ${h.f}, à ${w} !`]; },
  go: h => [`Allez, ${h.f} ! Prends ton temps, et donne-moi des nouvelles après.`, `C'est parti, ${h.f} ! Échauffe-toi bien, et profite.`],
  merci: h => [`Avec plaisir, ${h.f} ! C'est toi qui fais le plus dur.`, `C'est gentil, ${h.f}, merci à toi. On continue comme ça !`, `De rien, ${h.f} ! Je suis là si tu as besoin.`],
  desole: h => [`Aucun souci, ${h.f} ! Comment ça va, toi ?`, `Ne t'excuse pas, ${h.f}, tu écris quand tu veux. Tout va bien ?`],
  bonjour: h => (/\bca va\b|\bvas\b|\bforme\b|\ballez\b|\bneuf\b/.test(h.s) ? [`Salut ${h.f}, ça va bien, merci ! Et toi, comment tu te sens aujourd'hui ?`, `Hello ${h.f} ! Très bien, merci. Et toi, la forme ?`] : [`Salut ${h.f} ! Comment ça va aujourd'hui ?`, `Hello ${h.f} ! Je t'écoute, dis-moi.`]),
};

/** La bonne nouvelle d'un message qui dit ou demande aussi autre chose : une phrase, avant la vraie réponse. @type {Record<string, (h: Know) => string>} */
const LEAD = {
  fait: h => `Bravo pour ${/\bseances\b/.test(h.s) ? "tes séances" : "ta séance"}, ${h.f} !`, record: h => `Bravo pour ton record, ${h.f} !`, compterendu: h => `Merci pour tes chiffres, ${h.f} !`, sportfait: h => `Bravo d'avoir bougé, ${h.f} !`,
  lourd: h => (/\bpas (?:reussi|pu|arriv|fini)/.test(h.s) ? `Ce que tu as fait compte, ${h.f}.` : `C'était dur, et tu l'as fait : bravo, ${h.f} !`), rate: h => `Pas de souci pour ta séance, ${h.f}, rien n'est à rattraper.`,
  poidsdit: h => `Merci pour ta pesée, ${h.f}.`, perdu: h => (h.careful || h.builds ? `Merci de me le dire, ${h.f}.` : `Bravo, ${h.f}, ton travail paie !`), craquage: h => `Pas de souci pour l'écart, ${h.f}, rien n'est à compenser.`,
  allergie: h => `C'est noté pour ce que tu ne manges pas, ${h.f}.`, salle: h => `Bonne nouvelle pour ta salle, ${h.f} !`, materiel: h => `C'est noté pour ton matériel, ${h.f}.`, fermee: h => `Merci pour l'info, ${h.f}.`, recuprog: h => `Super, ${h.f} !`,
  retour: h => `Ça fait plaisir de te retrouver, ${h.f} !`, vacances: h => (/\bdeplacement|seminaire/.test(h.s) ? `Merci pour l'info, ${h.f}.` : `Profite bien, ${h.f} !`), monanniv: h => `${dayAsked(h) && dayAsked(h) !== h.today ? "Bon anniversaire d'avance" : "Joyeux anniversaire"}, ${h.f} !`,
  peine: h => `Je pense à toi, ${h.f}.`, doute: h => `Et ne te juge pas si durement, ${h.f}.`, examen: h => `Bon courage, ${h.f} !`, stress: h => `Courage, ${h.f}.`, fatigue: h => `Repose-toi bien, ${h.f}.`, sommeil: h => `Courage, ${h.f}, couche-toi tôt ce soir si tu peux.`, famille: h => `J'espère que ça va vite s'arranger, ${h.f}.`, proche: h => `Je pense à toi et aux tiens, ${h.f}.`,
  regles: h => `Fais comme tu te sens, ${h.f}, plus léger si c'est dur.`, flemme: h => `Ça arrive à tout le monde, ${h.f}.`, bien: h => `Ça fait plaisir à lire, ${h.f} !`, aime: h => `Ça fait plaisir à lire, ${h.f} !`, aimepas: h => `Merci de me le dire, ${h.f}, on va changer ça.`,
  course: h => `Quel beau projet, ${h.f} !`, numero: h => `Merci, ${h.f}, je change ça dans ta fiche.`, bilanfait: h => `Merci pour ton bilan, ${h.f} !`, bilanpas: h => `Pas de souci pour le bilan, ${h.f}.`, retard: h => `Pas de souci pour le retard, ${h.f}.`, photo: h => `Merci pour tes photos, ${h.f} !`,
  reussite: h => `Quelle bonne nouvelle, ${h.f}, bravo !`, tabac: h => (/\b(?:recommence|repris|replonge|craqu)\w*/.test(h.s) ? `Merci de me le dire pour la cigarette, ${h.f}.` : `Bravo pour la cigarette, ${h.f} !`), demenage: h => `Bon courage pour le déménagement, ${h.f} !`, operation: h => `Merci de me prévenir pour ton opération, ${h.f}.`,
  maladie: h => `Merci de me le dire, ${h.f}, je le note.`, rdvmedecin: h => `Tu fais bien de consulter, ${h.f}.`, pasfort: h => `Courage, ${h.f}.`, balancehs: h => `Pas grave pour la balance, ${h.f}.`, alcoolhier: h => `Merci de me le dire, ${h.f}.`, pasrecu: h => `Je te renvoie ça, ${h.f}.`, pasencore: h => `Pas de souci, ${h.f}, quand tu peux.`,
  merci: h => `Avec plaisir, ${h.f} !`, desole: h => `Aucun souci, ${h.f} !`, anniversaire: h => `Merci beaucoup, ${h.f}, ça me touche !`,
};
/** La seconde question du message : « Et pour ton paiement, … ». @type {Record<string, string>} */
const ABOUT = {
  facture: "ta facture", rib: "le règlement", paye: "ton paiement", tarif: "le tarif", heure: "notre rendez-vous", bilanquand: "ton bilan", voitquoi: "ce que je vois", vuseance: "ta séance", introuvable: "ta séance", oubli: "ce que tu n'as pas noté", prise: "la machine", changerexo: "l'exercice à changer", ordre: "l'ordre des exercices",
  quand: "la suite", combien: "le rythme", trop: "le rythme", ajouter: "en faire plus", pause: "la pause", nouveau: "ton programme", maison: "la séance à la maison", ajeun: "le sport à jeun", petitdej: "le petit-déjeuner", plaisir: "le repas plaisir", quoimanger: "le repas", echanger: "ton assiette",
  calories: "les quantités", faim: "la faim", whey: "les compléments", cafe: "le café", eau: "l'eau", pesee: "la balance", pris: "la balance", stagne: "tes résultats", leger: "les poids", video: "la vidéo", cquoi: "ta question", geste: "le geste", bug: "l'app", long: "la durée", objectif: "ton objectif", sport: "le reste du sport",
  chaleur: "la chaleur", etirer: "les étirements", reglages: "la machine", corriger: "le chiffre à corriger", filperdu: "ta séance", quivoit: "tes photos", resultats: "les résultats",
};
/** Une rupture, un proche à l'hôpital : aucune bonne nouvelle ne s'annonce devant. */
const SAD = new Set(["peine", "proche"]);
/** Dites en dernier, comme dans une vraie conversation. */
const BYE = new Set(["weekend", "voeux"]);
/** Une bonne nouvelle s'ouvre ou se clôt ; le reste attend une réponse. La plus parlante d'abord. */
const GOOD = ["reussite", "record", "perdu", "monanniv", "bilanfait", "fait", "sportfait", "compterendu", "poidsdit", "retour", "recuprog", "bien", "aime", "photo", "course", "numero"];
/** Même chose dite deux fois : une seule réponse. */
const NEAR = [["fatigue", "sommeil", "stress", "flemme"], ["perdu", "pris", "stagne", "resultats", "poidsdit", "pesee"], ["trop", "combien", "ajouter"], ["fait", "record", "compterendu", "lourd"], ["craquage", "plaisir", "quoimanger"], ["doute", "craquage", "rate", "lourd", "stagne", "pris", "flemme"], ["changerexo", "prise", "materiel", "maison", "fermee", "aimepas"], ["quand", "introuvable", "recuprog", "nouveau", "filperdu"], ["pasfort", "fatigue", "sommeil", "stress", "hesite"], ["cava", "bien", "hesite", "pasfort"], ["paye", "rib"], ["geste", "video", "cquoi", "reglages"], ["photo", "quivoit"], ["ordre", "etirer"], ["retour", "vacances"]];
const near = (/** @type {string} */ a, /** @type {string} */ b) => a === b || NEAR.some(l => l.includes(a) && l.includes(b));
/** « Tu as vu ? », « hein ? » : rien à répondre de plus. */
const NUDGE = /^(?:(?:et|alors|donc|sinon) )?(?:tu (?:as|vois|sais)|t'as|hein|non|ok|d'accord|ca te va|c'est bon|tu es la|tu me dis|(?:seulement|juste|uniquement|que) [a-z]+)(?: (?:vu|lu|recu|quoi|ca))*[ ?!.]*$/;
/** Au-delà, la seconde réponse attend : un message se lit d'un coup d'œil. */
const LONG = 460;

/** Le coach vient d'écrire : « Salut Julie ! » ne se redit pas à chaque message. */
const TALKING_MS = 6 * 36e5;

/** @param {World} world @param {Client} c @param {number} now */
const isTalking = (world, c, now) => (world.messages || []).some(m => m && m.clientId === c.id && m.from === "coach" && written(m.at, now) && now - m.at < TALKING_MS);

/**
 * « À 52 ans, c'est trop tard ? » : la réponse à une question générale, que l'écran apporte (`know`), en deux tournures, ou null. Lue
 * dans le message entier, sinon dans une de ses phrases ; ce qui reste est annoncé.
 * @param {World} world @param {Client} c @param {string[]} texts @param {number} now
 * @param {{ first: string, sorry?: string, know?: Knows, after?: boolean }} o `after` : à la suite d'une autre réponse, sans bonjour @returns {string[]|null}
 */
export function knownReplies(world, c, texts, now, o) {
  const know = o.know, list = know ? texts.filter(x => x.trim() && !isAck(x)) : [];
  if (!know || !list.length) return null;
  const { limits } = factsOf(world, c, now), words = (/** @type {string} */ t) => t.trim().split(/\s+/).length;
  /** @type {{ said: string, rest: boolean }[]} */
  const got = list.flatMap(x => {
    const whole = know(x, limits);
    if (whole) return [{ said: whole, rest: false }];
    const parts = sentencesOf(x), hit = parts.length > 1 ? parts.map(p => ({ p, said: /\?\s*$/.test(p) ? know(p, limits) : "" })).find(p => p.said) : null;
    return hit ? [{ said: hit.said, rest: parts.some(p => p !== hit.p && words(p) > 5) }] : [];
  });
  if (!got.length) return null;
  const [one, two] = got, f = o.first, more2 = !!two && two.said !== one.said && one.said.length + two.said.length <= LONG + 100;
  const left = one.rest || (!!two && two.said !== one.said && !more2) || list.length - got.length > 0 && list.some(x => words(x) > 5 && !know(x, limits) && !got.some(g => g.rest));
  const said = `${one.said}${more2 ? ` Et pour ton autre question, ${two.said.charAt(0).toLowerCase()}${two.said.slice(1)}` : ""}${left ? " J'ai bien lu le reste, on en parle juste après." : ""}`;
  return o.sorry ? [`${o.sorry} ${said}`] : o.after || isTalking(world, c, now) ? [said] : [`Salut ${f} ! ${said}`, `Bonne question, ${f} ! ${said}`];
}

/** Ces nouvelles-là n'ont pas la réponse à la question qui les suit ; une course ou un poids, si. */
const PLAIN_NEWS = new Set(["fait", "sportfait", "compterendu", "record", "retour", "bilanfait", "reussite", "recuprog", "aime", "bien", "photo"]);
/** « Je rentre de la salle, je mange avant de dormir ? » : la question suit la bonne nouvelle dans la même phrase. @param {{ id: string, text: string }} x */
function hungAsk(x) {
  if (!PLAIN_NEWS.has(x.id) || !/\?\s*$/.test(x.text)) return "";
  const end = (x.text.split(/[,;:]\s+|\s(?:et|mais|du coup|donc)\s(?=(?:je|j'|on|est-ce)\b)/i).pop() || "").trim();
  return end !== x.text.trim() && end.split(/\s+/).length > 3 && !NUDGE.test(readAs(end)) && !/\b(?:non|hein|pas vrai|ou pas)[ ?!.]*$/i.test(end) ? end : "";
}

/**
 * La réponse à un message de tous les jours, en deux tournures ou plus, ou null. Deux sujets : « Bravo pour ta séance, Julie ! », puis la
 * réponse à sa question ; deux questions : la seconde suit, « Et pour ton paiement, … ». Ce qui reste est annoncé, jamais ignoré.
 * @param {World} world @param {Client} c @param {string[]} texts ses messages en attente @param {number} now
 * @param {{ first: string, sorry?: string, know?: Knows, after?: boolean }} o `sorry` : il attend depuis trop longtemps, on s'excuse d'abord ;
 * `after` : à la suite d'une autre réponse, sans bonjour ni prénom @returns {string[]|null}
 */
export function dayReplies(world, c, texts, now, o) {
  const all = topicsIn(texts), said = all.filter(x => !isAck(x.text) && !(x.topic && ["bonjour", "question"].includes(x.topic.id)));
  // « Petite question : … » n'est qu'une entrée en matière quand la question suit.
  const every = said.length ? all.filter(x => !(x.topic && x.topic.id === "question")) : all, list = every.filter(x => !isAck(x.text)), known = list.flatMap(x => (x.topic && SAYS[x.topic.id] ? [{ text: x.text, id: x.topic.id, want: x.topic.want }] : []));
  // « J'ai pris 1 kg alors que je mange bien, je comprends pas » : ces trois mots ne sont pas une seconde question.
  const read = known.some(x => x.id !== "clair") ? known.filter(x => x.id !== "clair" || x.text.trim().split(/\s+/).length > 4) : known;
  const asks = read.filter(x => x.want === "ask"), news = read.filter(x => x.want === "news"), needs = news.filter(x => !GOOD.includes(x.id)), goods = news.filter(x => GOOD.includes(x.id)).sort((a, b) => GOOD.indexOf(a.id) - GOOD.indexOf(b.id));
  const main = asks[0] || needs[0] || goods[0] || read[0];
  if (!main) return null;
  // Une question qu'on ne reconnaît pas attend une vraie réponse, pas seulement « bravo ».
  const unread = list.filter(x => !x.topic || !SAYS[x.topic.id]), hung = hungAsk(main), wonder = !!hung || unread.some(x => /\?\s*$/.test(x.text) && !NUDGE.test(readAs(x.text))), aside = unread.some(x => x.text.trim().split(/\s+/).length > 5);
  if (main.want === "social" && (wonder || aside)) return null;
  /** Tout ce qui est dit de ce sujet : « super la séance ! j'ai adoré les fentes ». @param {{ id: string }} x */
  const whole = x => read.filter(y => y.id === x.id).map(y => y.text).join(" . ");
  const f = o.first, late = o.sorry || "", talking = isTalking(world, c, now);
  const facts = Object.getOwnPropertyDescriptors(factsOf(world, c, now)), coach = String((world.coach && world.coach.firstName) || "").trim() || "ton coach";
  /** @param {string} text @param {Partial<Openings>} [mute] @returns {Know} */
  const knowing = (text, mute) => /** @type {Know} */ (Object.defineProperties({}, { ...facts, ...Object.getOwnPropertyDescriptors({
    s: readAs(text), f, coach, hey: late || (talking ? "" : `Salut ${f} !`), ok: late || `Bien reçu, ${f}.`, easy: late || `Pas de souci, ${f}.`, bravo: late ? `${late} Et bravo !` : `Bravo ${f} !`, thanks: late ? `${late} Et merci !` : `Merci ${f} !`,
    glad: late ? `${late} Ça fait plaisir à lire !` : `Ça fait plaisir à lire, ${f} !`, brave: late || `Courage, ${f}.`, ...mute }) }));
  const MUTE = { hey: "", ok: "", easy: "", thanks: "", brave: "", bravo: "Bravo !", glad: "Ça fait plaisir à lire !" };
  /** Son prénom, déjà dit plus haut, ne se redit pas. @param {string} t */
  const bare = t => cap(t.replace(new RegExp(`^${f}, `), "").replace(`, ${f}`, "").replace(new RegExp(`^(\\S+) ${f}\\b`), "$1").trim());
  const down = (/** @type {string} */ t) => t.charAt(0).toLowerCase() + t.slice(1);
  const plus = main.id === "question" || main.id === "bonjour" ? null : [...needs, ...(SAD.has(main.id) ? [] : goods), ...read.filter(x => x.want === "social")].find(x => x !== main && !near(x.id, main.id) && LEAD[x.id] && !(GOOD.includes(main.id) && GOOD.includes(x.id))) || null;
  const next = asks.find(x => x !== main && !near(x.id, main.id) && ABOUT[x.id]) || null, bye = every.find(x => x.topic && BYE.has(x.topic.id) && x.text !== main.text) || null;
  // Deux bonnes nouvelles : dites ensemble. Jamais pour des kilos quand la prudence s'impose.
  const both = !plus && GOOD.includes(main.id) && LEAD[main.id] ? goods.find(x => x !== main && !near(x.id, main.id)) : null, happy = !!both && !(["perdu", "poidsdit"].includes(both.id) && knowing(both.text).careful);
  const lead = plus ? LEAD[plus.id](knowing(whole(plus))) : happy ? LEAD[main.id](knowing(whole(main))).replace(/ !$/, ", que de bonnes nouvelles !") : "";
  const second = next ? SAYS[next.id](knowing(whole(next), MUTE)).map(t => `Et pour ${ABOUT[next.id]}, ${down(bare(t))}`) : [], end = bye ? bare(SAYS[(/** @type {any} */ (bye.topic)).id](knowing(bye.text))[1]).replace(/ Repose-toi bien\.$/, "") : "";
  // « Séance faite ! Je dois m'étirer après ? » : la question générale a sa réponse, elle aussi.
  const told = wonder && o.know ? [...unread.filter(x => /\?\s*$/.test(x.text)).map(x => x.text), ...(hung ? [hung] : [])].map(x => /** @type {Knows} */ (o.know)(x, factsOf(world, c, now).limits)).find(Boolean) || "" : "";
  const done = [main, plus, next, happy ? both : null].flatMap(x => (x ? [x.id] : [])), left = read.some(x => x.want !== "social" && !done.some(id => near(id, x.id)));
  return SAYS[main.id](knowing(whole(main), lead ? { ...MUTE, ...(happy ? { bravo: "", glad: "" } : {}) } : o.after ? MUTE : undefined)).map(x => (o.after ? bare(x) : x)).map((t, i) => {
    const said = lead ? `${late ? `${late} ${bare(lead)}` : lead} ${bare(t)}` : !late || t.startsWith(late) ? t : `${late} ${bare(t)}`;
    const also = second.length ? second[i % second.length] : "", fits = !!also && said.length + also.length <= LONG;
    if (told && !also && said.length + told.length <= LONG + 100) return [said, `Et pour répondre à ta question, ${down(told)}`, end].filter(Boolean).join(" ").replace(/ {2,}/g, " ").trim();
    const tail = wonder ? "Pour ta question, je regarde et je te réponds vite." : aside || left || (also && !fits) ? "J'ai bien lu le reste, on en parle juste après." : "";
    return [said, fits ? also : "", tail, end].filter(Boolean).join(" ").replace(/ {2,}/g, " ").trim();
  });
}
