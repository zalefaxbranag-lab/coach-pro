// @ts-check
/* Ton copilote, côté coach : brouillons (repondre, relancer, feliciter, bilan) et résumé de bilan, par le relais IA,
   avec repli local étiqueté (« modèle », « résumé automatique »). On n'envoie que le strict nécessaire
   (src/ai/README.md §2) : prénoms, faits que l'élève partage, derniers messages. Jamais : nom de famille, âge,
   questionnaire santé, cycle, photos, notes privées, forfait ou paiements, identifiants ; une gêne se dit « gêne
   signalée » (avec sa note sur 10 dans les chiffres d'un bilan), sans sa zone ni sa date.
   Rien ne part sans un geste du coach (« Écrire avec ton copilote », « Réécrire », « Résumer avec ton copilote »),
   sauf s'il a choisi « Bilans préparés » (Moi, éteint par défaut) : alors le résumé et le brouillon
   d'un bilan partent à son ouverture, et le bilan suivant se prépare pendant qu'on lit celui-ci (réponses gardées en
   mémoire le temps de la session, jamais sur le disque). */
import { useState, useRef, useEffect } from "../../lib/html.js";
import { detectDangerIn, freeTexts, COACH_DANGER_NOTE } from "../../ai/safety.js";
import { violenceRead } from "../../ai/violence-read.js";
import { heavyRead } from "../../ai/heavy-read.js";
import { noCopilot } from "../../engine/heavy-replies.js";
import { FLAGS, LS_PREFIX } from "../../config.js";
import { measureParts, clientOf, daysOf, programFor, todayOf, metrics, agendaFor, dayWord, checkinDecisions, freshCheckin, alertCovers, shownName, checkinCareNow, checkinTold, toldQuiet, formWords, moveAsk, moveFact, writtenOn, rulesOf, weekGoal, weekDone, stillAhead, unsaidSaid, weekOver, painsWord, bilanPains, deloadWeek, sessionsSaid, hidesWeight, written } from "../../engine/index.js";
import { getExercise } from "../../domain/exercises.js";
import { mondayOf, addDays, fmtLong } from "../../lib/dates.js";
import { kg as fmtKg, num, plural, signed, joinFr } from "../../lib/format.js";
import { polite } from "../../lib/greet.js";
import { trimFacts, cut, answerWord, shareableMetrics, prTxt, decisionFact, lightWeeks, lightOf, summaryMetrics, checkinNotes } from "./queue-logic.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Card} Card */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").Checkin} Checkin */
/** @typedef {{ coachFirstName: string, clientFirstName: string, facts: string[], lastMessages: {from:'coach'|'eleve', text:string}[] }} BrouillonCtx */

export { COACH_DANGER_NOTE };

/* Le relais et les replis sont chargés à la demande : un souci de chargement ne casse jamais l'écran. */
/** @type {Promise<any>|null} */
let relayP = null;
/** @type {Promise<any>|null} */
let fallbackP = null;
/** Module du relais une fois chargé (pour savoir sans attendre si l'IA est coupée). @type {any} */
let relayMod = null;
const loadRelay = () => relayP || (relayP = import("../../ai/relay.js").then(R => (relayMod = R)).catch(() => null));
const loadFallback = () => fallbackP || (fallbackP = import("../../ai/fallback.js").catch(() => null));

/** Réglage du coach (cet appareil) : le copilote prépare les bilans tout seul. Éteint par défaut. */
const AUTO_KEY = `${LS_PREFIX}copilote-bilans`;
/** Le coach a-t-il demandé que le copilote prépare ses bilans sans geste ? */
export function autoBilans() {
  if (!FLAGS.ai) return false;
  try { return localStorage.getItem(AUTO_KEY) === "1"; } catch { return false; }
}
/** @param {boolean} on */
export function setAutoBilans(on) {
  try { if (on) localStorage.setItem(AUTO_KEY, "1"); else localStorage.removeItem(AUTO_KEY); } catch { /* stockage refusé : reste éteint */ }
}

/** Le copilote peut-il partir maintenant ? Faux si l'IA est coupée, hors ligne ou indisponible depuis peu. */
export function copilotOn() {
  if (!FLAGS.ai) return false;
  try { return relayMod && typeof relayMod.aiAvailable === "function" ? !!relayMod.aiAvailable() : true; } catch { return true; }
}

/* Réponses du copilote gardées en mémoire : deux demandes identiques n'en font qu'une, et un bilan ouvert trouve son
   brouillon déjà prêt. Une demande ratée n'est pas gardée (la suivante réessaie). */
/** @type {Map<string, Promise<any>>} */
const memo = new Map();
/** @type {Map<string, any>} */
const memoDone = new Map();
const MEMO_MAX = 24;
/** @param {string} fn @param {any} input */
const memoKey = (fn, input) => { try { return `${fn}|${JSON.stringify(input)}`; } catch { return ""; } };

/**
 * Demande partagée au copilote (sans annulation : un autre écran peut l'attendre). Ne rejette jamais.
 * @param {'brouillon'|'resume_bilan'} fn @param {any} input @returns {Promise<any>}
 */
export function askCopilot(fn, input) {
  const k = memoKey(fn, input);
  const hit = k ? memo.get(k) : undefined;
  if (hit) return hit;
  const p = loadRelay()
    .then(R => (R && typeof R.callAI === "function" ? R.callAI(fn, input, { timeoutMs: 20000 }) : null))
    .catch(() => null)
    .then(r => {
      if (k && r && r.ok) memoDone.set(k, r);
      else if (k) memo.delete(k);
      return r;
    });
  if (k) {
    memo.set(k, p);
    while (memo.size > MEMO_MAX) {
      const old = /** @type {string} */ (memo.keys().next().value);
      memo.delete(old);
      memoDone.delete(old);
    }
  }
  return p;
}

/** Réponse déjà prête du copilote pour cette demande (texte), sinon "". @param {'brouillon'|'resume_bilan'} fn @param {any} input */
export function readyCopilot(fn, input) {
  const r = memoDone.get(memoKey(fn, input));
  return r && r.ok && r.result && !r.result.danger && typeof r.result.text === "string" ? r.result.text.trim() : "";
}

/** Prépare une demande en avance (rien si l'IA est coupée ou si les textes de l'élève contiennent un signal grave). @param {'brouillon'|'resume_bilan'} fn @param {any} input */
export function prefetchCopilot(fn, input) {
  if (!copilotOn() || dangerIn(fn, input)) return;
  void askCopilot(fn, input);
}

/** Nom lisible d'un exercice. @param {string} id */
export const exName = id => (getExercise(id) || { name: "" }).name || "exercice";

/** Un moment délicat que le copilote ne lit pas. @param {string} text */
const quietWords = text => { const kind = heavyRead(text); return !!kind && noCopilot(kind); };

/**
 * Derniers échanges écrits du fil, pour le copilote : les messages qui se suivent d'une même personne sont réunis (une
 * ligne chacun, 600 caractères au plus par bloc), puis les 8 derniers blocs. Dix messages d'affilée sans réponse
 * arrivent donc tous, pas seulement les 8 derniers (le relais garde 8 entrées).
 * `skip` : messages laissés de côté (message grave porté par la carte Sécurité, voir `alertAside`). Ce que l'élève confie de ses repas, de
 * ses règles, de l'alcool ou de son corps ne part jamais non plus, même des jours après (`noCopilot`, heavy-replies.js).
 * @param {World} w @param {string} clientId @param {number} now @param {Set<string>} [skip]
 * @returns {{from:'coach'|'eleve', text:string}[]}
 */
export function lastMessagesFor(w, clientId, now, skip) {
  const list = (Array.isArray(w.messages) ? w.messages : [])
    .filter(m => m && m.clientId === clientId && (m.from === "coach" || m.from === "eleve") && written(m.at, now) && typeof m.text === "string" && m.text.trim() && m.kind !== "reaction"
      && !(skip && skip.has(m.id)))
    .sort((a, b) => a.at - b.at)
    .slice(-40)
    .filter(m => m.from === "coach" || !quietWords(m.text));
  /** @type {{from:'coach'|'eleve', text:string}[]} */
  const out = [];
  for (const m of list) {
    const from = /** @type {'coach'|'eleve'} */ (m.from);
    const text = cut(m.text.replace(/\s+/g, " ").trim(), 600);
    const prev = out[out.length - 1];
    if (prev && prev.from === from && prev.text.length + 1 + text.length <= 600) prev.text = `${prev.text}\n${text}`;
    else out.push({ from, text });
  }
  return out.slice(-8);
}

/**
 * Faits que l'élève partage avec son coach, en phrases courtes (12 au plus).
 * @param {World} w @param {string} clientId @param {number} now @param {Card|null} [card]
 * @returns {string[]}
 */
export function copilotFacts(w, clientId, now, card) {
  const c = clientOf(w, clientId);
  if (!c) return [];
  if (card && card.type === "bilan" && card.ref && typeof card.ref.checkinId === "string") {
    const chk = (Array.isArray(w.checkins) ? w.checkins : []).find(x => x && x.id === card.ref.checkinId && x.clientId === clientId);
    if (chk) return bilanFacts(w, freshCheckin(w, chk, now), c, now);
  }
  const consent = c.consent || /** @type {any} */ ({});
  const facts = [];
  // Titre et détail d'une carte, sauf argent et sécurité (zone d'une douleur, alerte, santé : rien de cela ne part).
  if (card && card.type !== "activite" && card.type !== "securite") {
    // Le prénom seul : l'initiale du nom (deux élèves du même prénom) est pour le coach, elle ne part pas.
    const shown = shownName(w, c), plain = (/** @type {string} */ t) => (shown && shown !== c.firstName ? t.split(shown).join(c.firstName) : t);
    facts.push(plain(card.title));
    if (card.type !== "question") facts.push(plain(card.why));
    else {
      // « Je décale à dimanche » : où en est l'agenda, et ce que « demain » voulait dire quand l'élève a écrit (V5C-11).
      const ask = moveAsk(w, card, now), wrote = writtenOn(w, card, now);
      if (ask) facts.push(moveFact(ask));
      if (wrote) facts.push(`message écrit ${fmtLong(wrote)} : « demain » y veut dire ${fmtLong(addDays(wrote, 1))}`);
    }
  }
  if (c.goal && c.goal.label) facts.push(`objectif : ${c.goal.label}`);
  const ag = agendaFor(w, clientId, now);
  const today = todayOf(c, now);
  if (ag) {
    const t = ag.today;
    if (t.kind === "seance" && t.inProgress) facts.push(`en séance en ce moment : ${t.name || "séance"}`);
    else if (t.kind === "seance") facts.push(`séance prévue aujourd'hui : ${t.name || "séance"}`);
    else if (t.kind === "faite" && !t.abandoned) facts.push(`séance faite aujourd'hui : ${t.name || "séance"}`);
    else if (!t.paused) facts.push("repos aujourd'hui");
    const past = ag.days.filter(d => d.date < today && d.status === "faite");
    const last = past[past.length - 1];
    if (last) facts.push(`dernière séance faite ${dayWord(last.date, today)} : ${last.name || "séance"}`);
    if (ag.next) facts.push(`prochaine séance ${dayWord(ag.next.date, today)} : ${ag.next.name}`);
  }
  const program = programFor(w, clientId);
  const m = metrics(c, daysOf(w, clientId), mondayOf(today), today, { program, today, viewer: "coach", names: exName, begun: true });
  // Le compte de la fiche, semaine entière, et ce qui reste (V5C-07).
  const goal = weekGoal(w, clientId, now);
  if (goal.of > 0 || goal.unsaid) facts.push(`cette semaine : ${goal.possible ? goal.text : [goal.of > 0 ? weekDone({ done: goal.done, planned: goal.of, ahead: goal.ahead }) : "", unsaidSaid(goal.unsaid || 0)].filter(Boolean).join(", ")}`);
  for (const p of m.prs.slice(-2)) facts.push(`record ${p.name.toLowerCase()} : ${[p.kg ? fmtKg(p.kg) : "", p.reps ? plural(p.reps, "répétition") : ""].filter(Boolean).join(", ")}`);
  if (consent.forme !== false) {
    if (Number.isFinite(m.readinessAvg)) facts.push(`forme moyenne de la semaine : ${num(/** @type {number} */ (m.readinessAvg), 1)} sur 3`);
    else if (m.formHalf) facts.push(`cette semaine : ${formWords(m)}`);
    // Une gêne se dit sans sa zone ni sa date : le copilote propose d'en parler, le coach voit le détail dans la fiche.
    if (m.pains.length) facts.push(`${painsWord(m.pains, rulesOf(w, clientId).painThreshold)} signalée cette semaine`);
  }
  if (hidesWeight(c) && consent.corps !== false) facts.push(NO_WEIGHT);
  else if (consent.corps !== false && Number.isFinite(m.weightAvg)) {
    const d = Number.isFinite(m.weightPrevAvg) ? /** @type {number} */ (m.weightAvg) - /** @type {number} */ (m.weightPrevAvg) : null;
    facts.push(`poids moyen sur 7 jours : ${fmtKg(Math.round(/** @type {number} */ (m.weightAvg) * 10) / 10)}${d !== null ? ` (${signed(Math.round(d * 10) / 10)} kg en une semaine)` : ""}`);
  }
  if (consent.corps !== false && m.measures) facts.push(measuresFact(m.measures, today));
  return trimFacts(facts);
}

/** L'élève cache son poids dans son app (`hideWeight`) : le brouillon n'en parle pas. */
const NO_WEIGHT = "A choisi de cacher son poids dans son app : ne citer ni son poids, ni s'il monte ou s'il baisse";

/** « Mensurations de la semaine : tour de taille 82 cm (−1 cm depuis le 1er déc.) » : trois au plus. @param {import("../../lib/types.js").CheckinMetrics["measures"]} list @param {string} to */
const measuresFact = (list, to) => `Mensurations de la semaine : ${joinFr(measureParts(list, to).slice(0, 3))}`;

/** Réponses chiffrées du bilan, dans l'ordre d'affichage. */
const ANSWER_KEYS = /** @type {const} */ (["energy", "sleep", "stress", "hunger"]);
/** @param {unknown} v @returns {v is number} */
const isN = v => typeof v === "number" && Number.isFinite(v);
/** Première lettre en minuscule (« Squat barre » → « squat barre »). @param {string} s */
const low = s => String(s || "").replace(/^\p{Lu}(?=\p{Ll})/u, x => x.toLowerCase());

/**
 * Faits d'un bilan, en clair, pour le brouillon du copilote (12 au plus, 200 caractères chacun) : les mots de l'élève
 * (victoire, difficulté), chaque décision validée par le coach à cet instant (aucune ligne sinon), puis les chiffres
 * clés de la semaine, limités à ce qu'il partage. Le relais en tire 3 phrases : fait marquant chiffré avec la victoire,
 * réponse à la difficulté, décisions validées (sinon la suite).
 * @param {World} w @param {Checkin} chk @param {Client} c @param {number} now @returns {string[]}
 */
export function bilanFacts(w, chk, c, now) {
  const first = c.firstName || "l'élève";
  const m = shareableMetrics(chk.metrics || /** @type {any} */ ({}), c);
  const a = /** @type {any} */ (chk.answers || {});
  const facts = [], over = weekOver(chk.week, todayOf(c, now)), week = deloadWeek(chk.week);
  // Bilan non rempli : le dire en premier, pour qu'aucun brouillon ne remercie pour des réponses qui n'existent pas.
  if (!chk.answers) facts.push(`${first} n'a pas rempli son bilan ${over ? `de ${week}` : "cette semaine"} : pas de réponses, seulement ses saisies`);
  if (typeof a.win === "string" && a.win.trim()) facts.push(`Victoire écrite par ${first} : « ${cut(a.win, 140)} »`);
  if (typeof a.hard === "string" && a.hard.trim()) facts.push(`Difficulté écrite par ${first} : « ${cut(a.hard, 140)} »`);
  for (const d of checkinDecisions(w, chk)) if (d.status === "approuvee" || d.status === "appliquee") facts.push(decisionFact(d));
  // La bonne semaine, et une douleur qui demande des nouvelles : les mêmes règles que la réponse prête (V5C-08, V5C-09).
  facts.push(over ? `Bilan de ${week}, finie : l'appeler par sa date, jamais « cette semaine »` : `Bilan de ${week}, pas encore finie`);
  const sore = bilanPains(w, c, chk.week, now), hurts = sore.some(p => !p.gone);
  if (hurts) facts.push("Douleur signalée : demander comment ça va maintenant, sans dire que rien ne change");
  // Observations du moteur pour le coach (`checkin.notes`, ex. apport noté bien sous la cible) : celles sur les repas
  // seulement si l'élève partage sa nutrition.
  const foodShared = !c.consent || c.consent.nutrition !== false;
  const mute = hidesWeight(c) && isN(m.weightAvg);
  if (mute) facts.push(NO_WEIGHT);
  for (const n of checkinNotes(chk)) if ((foodShared || !/kcal|apport|repas|calorie|protéine/i.test(n)) && !(mute && /poids|prise rapide|perte rapide/i.test(n))) facts.push(`À vérifier (observation de l'app pour le coach) : ${cut(n, 150)}`);
  if (isN(m.planned) && m.planned > 0) facts.push(`Séances de la semaine : ${sessionsSaid(m)}`);
  else if (isN(m.done) && m.done > 0) facts.push(`Séances de la semaine : ${m.done > 1 ? `${m.done} séances faites` : "1 séance faite"}`);
  for (const p of m.prs.slice(0, 2)) facts.push(`Record de la semaine : ${low(p.name)} ${prTxt(p)}`);
  if (isN(m.weightAvg) && !mute) {
    const d = isN(m.weightPrevAvg) ? Math.round((m.weightAvg - m.weightPrevAvg) * 10) / 10 : null;
    facts.push(`Poids moyen de la semaine : ${fmtKg(Math.round(m.weightAvg * 10) / 10)}${d === null ? "" : d === 0 ? " (stable)" : ` (${signed(d)} kg en une semaine)`}`);
  }
  if (m.measures) facts.push(measuresFact(m.measures, addDays(chk.week, 6)));
  if (m.pains.length && !hurts) facts.push(sore.length ? "Douleur signalée, passée depuis" : "Gêne signalée dans la semaine");
  const words = ANSWER_KEYS.map(k => answerWord(k, a[k])).filter(Boolean).map(x => `${/** @type {any} */ (x).label.toLowerCase()} ${/** @type {any} */ (x).word}`);
  if (words.length) facts.push(`Réponses au bilan : ${words.join(", ")}`);
  const light = lightWeeks(w.decisions || [], c.id);
  if (light.has(chk.week)) facts.push("Semaine allégée cette semaine-là (prévue)");
  // Semaine pas finie : pas de « en baisse de 49 % » face à une semaine entière.
  if (!m.ahead && isN(m.tonnage) && m.tonnage > 0 && isN(m.tonnagePrev) && m.tonnagePrev > 0) {
    const pct = Math.round(((m.tonnage - m.tonnagePrev) / m.tonnagePrev) * 100);
    const after = light.has(addDays(chk.week, -7)) ? " (la semaine d'avant était allégée)" : "";
    facts.push(pct === 0 ? `Volume soulevé stable${after}` : `Volume soulevé ${pct > 0 ? "en hausse" : "en baisse"} de ${Math.abs(pct)} %${after}`);
  }
  if (c.goal && c.goal.label) facts.push(`Objectif : ${c.goal.label}`);
  const ag = agendaFor(w, c.id, now);
  if (ag && ag.next) facts.push(`Prochaine séance ${dayWord(ag.next.date, todayOf(c, now))} : ${ag.next.name}`);
  return trimFacts(facts);
}

/**
 * Carte « bilan » minimale pour le contexte du copilote (le bilan n'est pas forcément une carte de la file).
 * @param {Checkin} chk @returns {Card}
 */
export const bilanCard = chk => /** @type {Card} */ (/** @type {any} */ ({
  id: `c-bilan-${chk.id}`, clientId: chk.clientId, type: "bilan", title: "", why: "", actions: [], ref: { checkinId: chk.id },
}));

/**
 * Demandes au copilote pour un bilan (brouillon et résumé), identiques à l'ouverture et à la préparation en avance.
 * @param {World} w @param {Checkin} stored @param {Client} c @param {number} now
 */
export function bilanRequests(w, stored, c, now) {
  const first = c.firstName || "";
  // Chiffres du moment (bilan pas encore validé) : les mêmes qu'à l'écran.
  const chk = freshCheckin(w, stored, now);
  return {
    draft: { intent: /** @type {'bilan'} */ ("bilan"), ctx: brouillonCtx(w, c.id, now, bilanCard(chk)) },
    summary: { metrics: aiMetrics(summaryMetrics(shareableMetrics(chk.metrics || /** @type {any} */ ({}), c), lightOf(w.decisions || [], c.id, chk.week))), answers: chk.answers || {}, firstName: first },
  };
}

/**
 * Chiffres d'un bilan tels qu'ils partent à l'IA : les gênes sans leur zone ni leur date (la note seulement).
 * @param {import("../../lib/types.js").CheckinMetrics} m
 */
export function aiMetrics(m) {
  const pains = Array.isArray(m.pains) ? m.pains : [];
  // `stopped` (séances arrêtées avant la fin), `unnoted` (présentiel pas noté) et `waiting` (programme pas commencé) restent à
  // l'écran : le relais ne connaît pas ces champs. `ahead` part en clair (`semaine`) : ce qui reste n'est pas manqué (V5C-07).
  // Une forme dite à moitié part en clair, dans les mots du résumé (`forme`) : le repli sans IA la lit aussi. Les mensurations aussi.
  const { stopped, unnoted, waiting, ahead, formHalf, measures, ...rest } = m, tape = measureParts(measures, (measures || []).map(x => x.since || "").sort().pop() || "");
  return /** @type {import("../../lib/types.js").CheckinMetrics} */ (/** @type {any} */ ({ ...rest, ...(ahead ? { semaine: `pas encore finie, ${stillAhead(ahead)}` } : {}), ...(formHalf ? { forme: formWords(m) } : {}), ...(tape.length ? { mensurations: tape } : {}), pains: pains.map(p => ({ score: p.score })) }));
}

/** Prépare en avance le brouillon et le résumé d'un bilan. @param {World} w @param {Checkin} chk @param {number} now */
export function prefetchBilan(w, chk, now) {
  const c = clientOf(w, chk.clientId);
  // Signe grave ou douleur forte dans la semaine, ou depuis (VC-05), grossesse annoncée, « j'en peux plus » : le coach écrit lui-même (RE-07).
  if (!c || !autoBilans() || !copilotOn() || checkinCareNow(w, freshCheckin(w, chk, now), now) || toldQuiet(checkinTold(chk, c, todayOf(c, now)))) return;
  const q = bilanRequests(w, chk, c, now);
  prefetchCopilot("brouillon", q.draft);
  prefetchCopilot("resume_bilan", q.summary);
}

/**
 * Message grave mis de côté pour une réponse à une question (N-08) : le message de l'élève qui a levé une alerte encore
 * active (`alertCovers`, la règle de la file) est porté par la carte Sécurité, pas par la carte Question. Quand le coach répond aux
 * autres messages, le copilote ne le reçoit pas (il aide pour le reste) et la feuille dit où il est. Rien n'est mis
 * de côté hors d'une carte Question, ni quand le message grave fait partie de ceux auxquels le coach répond : le
 * copilote reste alors coupé.
 * @param {World} w @param {string} clientId @param {number} now @param {Card|null} [card]
 * @returns {{ ids: Set<string>, kinds: string[] }}
 */
export function alertAside(w, clientId, now, card) {
  /** @type {{ ids: Set<string>, kinds: string[] }} */
  const out = { ids: new Set(), kinds: [] };
  const c = clientOf(w, clientId);
  if (!c || !card || card.type !== "question" || card.clientId !== clientId) return out;
  const answered = new Set(card.ref && Array.isArray(card.ref.messageIds) ? card.ref.messageIds : []);
  for (const [id, kind] of alertCovers(w, c)) {
    if (answered.has(id)) continue;
    out.ids.add(id);
    if (!out.kinds.includes(kind)) out.kinds.push(kind);
  }
  return out;
}

/** Espace insécable (avant « : », « ? », « ! »). */
const NB = "\u00a0";
/** Ce dont parle un message grave, par sorte d'alerte : « Le message sur la poitrine ». */
const ASIDE_ABOUT = /** @type {Record<string, string>} */ ({
  coeur: "Le message sur la poitrine", malaise: "Le message sur le malaise", respiration: "Le message sur le souffle",
  rythme: "Le message sur le cœur", signe: "Le signalement",
  idees_noires: "Le message sur les idées noires", autre: "Le message inquiétant",
});

/**
 * Où est le message grave mis de côté (N-08) : « Le message sur la poitrine est dans la carte Sécurité. Ton copilote
 * ne le reçoit pas : il t'aide pour les autres messages. » ; "" si rien n'est mis de côté.
 * @param {string[]} kinds @param {boolean} aiOn le copilote est proposé dans la feuille
 */
export function asideNote(kinds, aiOn) {
  if (!kinds.length) return "";
  const where = kinds.length > 1 ? "Les messages graves sont dans la carte Sécurité." : `${ASIDE_ABOUT[kinds[0]] || ASIDE_ABOUT.autre} est dans la carte Sécurité.`;
  if (!aiOn) return where;
  return `${where} Ton copilote ne ${kinds.length > 1 ? "les" : "le"} reçoit pas${NB}: il t'aide pour les autres messages.`;
}

/**
 * Contexte du brouillon (prénoms, faits, derniers messages). Pour une question, sans le message grave porté par la
 * carte Sécurité (`alertAside`).
 * @param {World} w @param {string} clientId @param {number} now @param {Card|null} [card] @param {string[]} [extra]
 * @returns {BrouillonCtx}
 */
export function brouillonCtx(w, clientId, now, card, extra) {
  const c = clientOf(w, clientId);
  return {
    coachFirstName: (w.coach && w.coach.firstName) || "",
    clientFirstName: (c && c.firstName) || "",
    facts: trimFacts([...(Array.isArray(extra) ? extra : []), ...copilotFacts(w, clientId, now, card)]),
    lastMessages: lastMessagesFor(w, clientId, now, alertAside(w, clientId, now, card).ids),
  };
}

/** Les numéros d'aide écrits par le coach : la conversation parle de violences. */
const HARM_TALK = /\b(?:3919|116\s?006|signal-sports)\b/;
/**
 * Ce qui coupe le copilote : un signe grave dans les textes de l'élève (même contrôle que le relais), ou des violences (`harm`), dites par
 * l'élève ou dont le coach parle déjà : ces messages ne partent pas à l'IA.
 * @param {string} fn @param {any} input @returns {{ kind: string, harm?: import("../../ai/violence-read.js").Violence }|null}
 */
export function dangerIn(fn, input) {
  const free = freeTexts(fn, input), grave = detectDangerIn(free);
  if (grave) return grave;
  for (const t of free.slice().reverse()) { const harm = violenceRead(t); if (harm) return { kind: "violence", harm }; }
  const said = input && input.ctx && Array.isArray(input.ctx.lastMessages) ? input.ctx.lastMessages : [];
  return said.some((/** @type {{ from: string, text: string }} */ m) => m.from === "coach" && HARM_TALK.test(m.text)) ? { kind: "violence", harm: {} } : null;
}

/**
 * @typedef {{ status:'idle'|'loading'|'done'|'fallback'|'danger', text:string, note:string }} CopilotState
 */

/**
 * Appel du copilote, annulable. `local` donne le repli (texte) quand l'IA ne répond pas. `opts.shared` : demande
 * partagée et gardée en mémoire (passage automatique des bilans) ; annuler cesse seulement d'attendre.
 * @returns {{ st: CopilotState, run: (fn: 'brouillon'|'resume_bilan', input: any, local: (F: any) => string, opts?: { shared?: boolean }) => Promise<void>, cancel: () => void }}
 */
export function useCopilot() {
  const [st, setSt] = useState(/** @type {CopilotState} */ ({ status: "idle", text: "", note: "" }));
  const ac = useRef(/** @type {AbortController|null} */ (null));
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; ac.current?.abort(); }; }, []);
  /** @param {CopilotState} s */
  const set = s => { if (alive.current) setSt(s); };

  /** @param {'brouillon'|'resume_bilan'} fn @param {any} input @param {(F: any) => string} local @param {{ shared?: boolean }} [opts] */
  const run = async (fn, input, local, opts = {}) => {
    if (dangerIn(fn, input)) { set({ status: "danger", text: "", note: "" }); return; }
    ac.current?.abort();
    const ctl = new AbortController();
    ac.current = ctl;
    set({ status: "loading", text: "", note: "" });
    /** @type {any} */
    let r = null;
    if (opts.shared) {
      const stop = new Promise(res => ctl.signal.addEventListener("abort", () => res(null), { once: true }));
      r = await Promise.race([askCopilot(fn, input), stop]);
    } else {
      const R = await loadRelay();
      if (R && typeof R.callAI === "function") {
        try { r = await R.callAI(fn, input, { signal: ctl.signal }); } catch { r = null; }
      }
    }
    if (ac.current !== ctl) return; // une autre demande a pris la main
    if (ctl.signal.aborted || (r && !r.ok && r.error && r.error.aborted)) { set({ status: "idle", text: "", note: "" }); return; }
    ac.current = null;
    if (r && r.ok && r.result && r.result.danger) { set({ status: "danger", text: "", note: "" }); return; }
    if (r && r.ok && r.result && typeof r.result.text === "string" && r.result.text.trim()) { set({ status: "done", text: r.result.text.trim(), note: "" }); return; }
    // Côté coach, l'IA s'appelle « ton copilote », y compris dans les messages du relais.
    const note = (r && !r.ok && r.error && typeof r.error.message === "string" && r.error.message
      ? r.error.message : "Ton copilote n'est pas disponible pour le moment.").replace(/^l['’]assistant IA/i, "Ton copilote").replace(/\bl['’]assistant IA\b/gi, "ton copilote");
    const F = await loadFallback();
    let text = "";
    try { text = local(F) || ""; } catch { text = ""; }
    set({ status: "fallback", text, note });
  };
  const cancel = () => { const c = ac.current; ac.current = null; c?.abort(); set({ status: "idle", text: "", note: "" }); };
  return { st, run, cancel };
}

/** Texte d'un modèle sans émoji (règle de l'interface), espaces propres, ponctuation finale. @param {string} t */
export function plainText(t) {
  let s = String(t || "").replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").replace(/[ \t]{2,}/g, " ").trim();
  if (s && !/[.!?…»]$/.test(s)) s += ".";
  return s;
}

/**
 * Repli « modèle » d'un brouillon (src/ai/fallback.js), sinon le texte donné.
 * @param {any} F @param {string} intent @param {BrouillonCtx} ctx @param {string} dflt @param {number} [variant]
 */
export function templateOr(F, intent, ctx, dflt, variant = 1) {
  if (F && typeof F.templateDraft === "function") {
    try { const r = F.templateDraft(intent, ctx, variant); if (r && typeof r.text === "string" && r.text.trim()) return polite(plainText(r.text)); } catch { /* repli */ }
  }
  return dflt;
}

/** Repli « résumé automatique » d'un bilan, sinon le texte donné. @param {any} F @param {any} metricsIn @param {any} answers @param {string} first @param {string} dflt */
export function summaryOr(F, metricsIn, answers, first, dflt) {
  if (F && typeof F.autoSummary === "function") {
    try { const r = F.autoSummary(metricsIn, answers, first); if (r && typeof r.text === "string" && r.text.trim()) return r.text; } catch { /* repli */ }
  }
  return dflt;
}
