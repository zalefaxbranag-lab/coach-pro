// @ts-check
/**
 * Bilan de la semaine : chiffres de la semaine revue (vue du coach, consentements respectés), résumé automatique
 * en quelques phrases, et propositions de stratégie (calories, semaine allégée, volume) qui attendent l'accord du coach.
 * Planchers : jamais de proposition de calories sous le métabolisme de base estimé ; perte de plus de 1 % par semaine
 * sur 3 semaines → proposition de remonter les calories (et carte Sécurité dans la file). Quand proposer, et jusqu'à quand
 * une proposition reste vraie : proposals.js.
 */
import { signed, pluralWord, joinFr, cap } from "../lib/format.js";
import { fmtLong, fmtDM } from "../lib/dates.js";
import { fmtKg, num } from "./util.js";
import { metrics, plannedIn, weekTally } from "./metrics.js";
import { nutritionModeOf } from "./nutrition.js";
import { zoneAu, longPain } from "./readiness.js";
import { alertsLine, weekAlerts } from "./health-week.js";
import { DEFAULT_RULES, normRules, isNum, roundTo, dn, kn, wdn, mondayDn, todayOf, gap, endDot, clientOf, programFor, daysOf, rulesOf, isKey } from "./util.js";
import { exName, jourTxt, doneOf, formWords } from "./words.js";
import { recordsList, recordsSentence } from "./records.js";
import { coachSees, coachDays } from "./shared.js";
import { unsaidDays } from "./presence.js";
import { habitsLine } from "./habits.js";
import { measuresLine } from "./measures.js";
import { weekDone, stillAhead, unsaidSaid, painWord } from "./week-said.js";
import { caloriesProposal, volumeProposal, trainedWeeks } from "./proposals.js";
import { foodTalk } from "./food-talk.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {import("../lib/types.js").CheckinMetrics} CheckinMetrics */
/** @typedef {import("../lib/types.js").Checkin} Checkin */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("./metrics.js").Metrics} Metrics */
/** @typedef {import("./proposals.js").Proposal} Proposal */
/**
 * @typedef {{ week:string, from:string, to:string, due:string, metrics:CheckinMetrics, proposals:Proposal[],
 *   summary:{text:string, by:'auto'}, notes:string[], care:string, alerts:import("./health-week.js").WeekAlert[] }} WeeklyCheckin
 */

/** Jour du bilan (1 = lundi … 7 = dimanche ; repli : lundi). @param {Client} c */
export const weeklyDay = c => (c && c.weekly && Number.isInteger(c.weekly.day) && c.weekly.day >= 1 && c.weekly.day <= 7 ? c.weekly.day : 1);

/**
 * Date du bilan d'une semaine. Bilan du vendredi, samedi ou dimanche : la semaine en cours ; sinon (lundi à jeudi) :
 * la semaine précédente.
 * @param {Client} client @param {string} week  lundi de la semaine revue
 */
export function dueOf(client, week) {
  const d = weeklyDay(client);
  return kn(dn(week) + (d >= 5 ? d - 1 : 7 + d - 1));
}

/**
 * Bilan le plus récent dont la date est passée (ou aujourd'hui) : semaine revue et date du bilan.
 * @param {Client} client @param {string} today @returns {{week:string, due:string}}
 */
export function currentCheckin(client, today) {
  const d = weeklyDay(client), t = dn(today), mon = mondayDn(t);
  let due = mon + d - 1;
  if (due > t) due -= 7;
  const week = d >= 5 ? mondayDn(due) : mondayDn(due) - 7;
  return { week: kn(week), due: kn(due) };
}

/**
 * Un bilan existe-t-il pour cette semaine ? Pas pour une semaine finie avant l'arrivée de l'élève, et le premier bilan
 * vient après au moins 6 jours de suivi. Une seule règle pour la commande, l'accueil de l'élève et l'écran du bilan.
 * @param {Client} client @param {string} week  lundi de la semaine revue
 */
export function checkinOpen(client, week) {
  return !client.since || (gap(week, client.since) <= 6 && gap(client.since, dueOf(client, week)) >= 6);
}

/** Identifiant stable d'un bilan. @param {string} clientId @param {string} week */
export const checkinId = (clientId, week) => `chk_${clientId}_${week}`;

/**
 * Chiffres de la semaine au format du bilan (records dédoublonnés par exercice).
 * @param {Metrics} m @returns {CheckinMetrics}
 */
export function toCheckinMetrics(m) {
  /** @type {Map<string, CheckinMetrics["prs"][number]>} */
  const best = new Map();
  const score = (/** @type {{kg?:number, reps?:number}} */ x) => (isNum(x.kg) ? x.kg * 1000 : 0) + (isNum(x.reps) ? x.reps : 0);
  for (const p of m.prs) {
    const cur = best.get(p.exerciseId);
    /** @type {CheckinMetrics["prs"][number]} */
    const v = { exerciseId: p.exerciseId, name: p.name };
    if (isNum(p.kg)) v.kg = p.kg;
    if (isNum(p.reps)) v.reps = p.reps;
    if (!cur || score(v) > score(cur)) best.set(p.exerciseId, v);
  }
  /** @type {CheckinMetrics} */
  const out = {
    planned: m.planned, done: m.done, adherence: m.adherence, missed: m.missed, tonnage: m.tonnage, tonnagePrev: m.tonnagePrev,
    prs: [...best.values()], pains: m.pains, loggedDays: m.loggedDays,
  };
  if (isNum(m.weightAvg)) out.weightAvg = m.weightAvg;
  if (isNum(m.weightPrevAvg)) out.weightPrevAvg = m.weightPrevAvg;
  if (isNum(m.weightSlope)) out.weightSlope = m.weightSlope;
  if (m.measures) out.measures = m.measures;
  if (isNum(m.readinessAvg) && m.readinessDays !== 1) out.readinessAvg = m.readinessAvg; // un seul jour noté : pas une moyenne (RC1-20)
  if (m.formHalf) out.formHalf = m.formHalf;
  if (m.mealsDays) out.mealsDays = m.mealsDays;
  if (isNum(m.kcalAvg)) out.kcalAvg = m.kcalAvg;
  if (isNum(m.proteinAvg)) out.proteinAvg = m.proteinAvg;
  if (m.habits) out.habits = m.habits;
  if (m.deload) out.deload = true;
  if (m.prevDeload) out.prevDeload = true;
  if (m.abandoned) out.stopped = m.abandoned;
  if (m.short) out.short = m.short;
  return out;
}

/**
 * Records de la semaine en une phrase, sans en annoncer plus qu'on n'en cite (CR-18) : jusqu'à 3, tous cités
 * (« 3 records : développé couché 106 kg × 6, squat barre 145 kg × 6 et tirage 80 kg × 8. ») ; au-delà, « dont ».
 * @param {{ name:string, kg?:number, reps?:number, sec?:number }[]} prs
 */
export function recordsLine(prs) {
  const list = Array.isArray(prs) ? prs.filter(Boolean) : [];
  if (list.length > 3) return `${list.length} records, dont ${recordsList(list.slice(0, 2))}.`;
  return recordsSentence(list); // les mêmes mots que la carte « Bravo », la fiche et le fil (records.js)
}

/** « 21 décembre » (jour et mois, sans le jour de la semaine). @param {string} key */
const dayMonth = key => fmtLong(key).replace(/^\S+\s/, "");

/**
 * Titre d'une semaine allégée, toujours en date absolue (CR-07) : « Semaine du 21 décembre allégée ». Jamais « la
 * semaine prochaine » ni « cette semaine » : validé en retard, un bilan ferait glisser la semaine annoncée.
 * @param {string} week lundi de la semaine allégée (`data.week`)
 */
export function deloadTitle(week) {
  return isKey(week) ? `Semaine du ${dayMonth(week)} allégée` : "Semaine allégée";
}
/** « la semaine du 21 décembre », pour les phrases (réponse au bilan) ; « » sans semaine valide. @param {unknown} week */
export const deloadWeek = week => (typeof week === "string" && isKey(week) ? `la semaine du ${dayMonth(week)}` : "");

/**
 * Titre d'une décision tel que le coach le lit partout (proposition, carte, reçu) : une semaine allégée se dit
 * toujours d'après sa semaine (`deloadTitle`), même créée avec un ancien titre relatif (« … la semaine prochaine »).
 * @param {{ kind?: string, title?: string, data?: any }|null|undefined} d
 */
export function decisionTitle(d) {
  if (!d) return "";
  if (d.kind === "semaine_allegee" && d.data && isKey(d.data.week)) return deloadTitle(d.data.week);
  return typeof d.title === "string" ? d.title : "";
}

/** Jours différents où une douleur est notée. @param {{ date:string }[]} pains */
const painDays = pains => new Set(pains.map(p => p.date)).size;

/** Séances faites en version courte, faute de temps, dites à côté du compte : « , dont 1 en version courte ». @param {Metrics|CheckinMetrics} m @param {boolean} [more] une autre part vient d'être dite */
const shortSaid = (m, more = false) => {
  const n = m.short || 0;
  return !n ? "" : n === m.done ? (n > 1 ? ", toutes en version courte" : ", en version courte") : `, ${more ? "" : "dont "}${n} en version courte`;
};

/**
 * Résumé automatique (quelques phrases courtes, à partir des chiffres seulement). Jamais « cette semaine » : c'est la
 * semaine du bilan, souvent lu la semaine d'après.
 * @param {Client} client @param {Metrics|CheckinMetrics} m @param {string} today
 * @param {import("./readiness.js").PainEpisode|null} [long] douleur qui dure depuis plus de 7 jours, aujourd'hui (`longPain`)
 * @param {number} [threshold] seuil de douleur du coach pour cet élève : « douleur » à partir de là, « gêne » en dessous (`painWord`)
 */
export function autoSummary(client, m, today, long = null, threshold = DEFAULT_RULES.painThreshold) {
  const first = client.firstName || "Ton élève";
  const out = [];
  // Une séance arrêtée avant la fin compte (VE-13) ; le résumé le dit à côté, jamais « 0 séance ».
  const stopped = ("abandoned" in m ? m.abandoned : /** @type {CheckinMetrics} */ (m).stopped) || 0;
  const cut = !stopped ? "" : stopped === m.done ? (stopped > 1 ? ", toutes arrêtées avant la fin" : ", arrêtée avant la fin") : `, dont ${stopped} ${stopped > 1 ? "arrêtées" : "arrêtée"} avant la fin`;
  const unnoted = ("unnoted" in m && m.unnoted) || [], ahead = ("ahead" in m && m.ahead) || 0;
  const waits = "waiting" in m && m.waiting && !m.done && !unnoted.length ? m.waiting : 0;
  // Bilan lu avant la fin de sa semaine (V5C-07) : rien n'était encore dû, ou il en reste, et c'est dit.
  if (m.planned > 0 && !m.done && ahead >= m.planned) out.push(`${waits ? `${first} n'a pas encore commencé son programme` : first} : ${weekDone(m)}.`);
  else if (m.planned > 0) {
    let s = `${first} : ${doneOf(m.done, m.planned)}${cut}${shortSaid(m, !!cut)}`;
    // Sans jugement (EQ-18) : une séance « pas faite », jamais « ratée ».
    if (m.missed.length === 1) s += `, séance pas faite ${jourTxt(m.missed[0], today)}`;
    else if (m.missed.length > 1) s += `, ${m.missed.length} séances pas faites`;
    if (unnoted.length) s += `, ${unsaidSaid(unnoted.length)}`;
    if (ahead) s += `, ${stillAhead(ahead)}`;
    out.push(endDot(s));
  } else if (waits) out.push(`${first} n'a pas encore commencé son programme : ${waits} ${pluralWord(waits, "séance prévue", "séances prévues")}.`);
  else if (unnoted.length) out.push(`${first} : ${m.done > 0 ? `${m.done} ${pluralWord(m.done, "séance faite", "séances faites")}, ` : ""}${unnoted.length} ${pluralWord(unnoted.length, "séance en présentiel pas notée", "séances en présentiel pas notées")}.`);
  else out.push(m.done > 0 ? endDot(`${first} : ${m.done} ${pluralWord(m.done, "séance faite", "séances faites")}${cut}${shortSaid(m, !!cut)}`) : `${first} : aucune séance prévue ni faite.`);
  const prs = "from" in m ? toCheckinMetrics(m).prs : m.prs;
  if (prs.length) out.push(recordsLine(prs));
  else if (m.tonnagePrev > 0 && m.tonnage > 0 && !ahead) { // semaine pas finie : pas de « en baisse de 49 % » (V5C-07)
    const d = (m.tonnage - m.tonnagePrev) / m.tonnagePrev;
    // Semaine allégée (celle-ci ou la précédente) : l'écart vient d'abord de là, on le dit.
    const why = m.deload ? " (semaine allégée)" : m.prevDeload ? " (semaine d'avant allégée)" : "";
    out.push(Math.abs(d) < 0.05 ? `Volume soulevé stable${why}.` : `Volume soulevé en ${d > 0 ? "hausse" : "baisse"} de ${num(Math.round(Math.abs(d) * 100), 0)} %${why}.`);
  }
  if (isNum(m.weightAvg)) {
    const diff = isNum(m.weightPrevAvg) ? m.weightAvg - m.weightPrevAvg : null;
    out.push(`Poids moyen ${fmtKg(roundTo(m.weightAvg, 1))}${diff !== null ? ` (${Math.abs(diff) < 0.05 ? "stable" : `${signed(roundTo(diff, 1))} kg`})` : ""}.`);
  }
  if (m.measures) out.push(measuresLine(m.measures, today));
  // Une seule échelle chiffrée dans le résumé (la douleur sur 10) : la forme du jour en mots, jamais « 2,2/3 » à côté
  // des réponses du bilan notées sur 5.
  const form = formWords(m);
  if (form) out.push(`${cap(form)}.`);
  // Douleur qui dure : sa vraie durée, le même nombre de jours que la carte et la fiche (C07) ; les autres, de la semaine.
  const lasting = long && m.pains.some(p => p.zone === long.zone) ? long : null;
  if (lasting) out.push(`Douleur ${zoneAu(lasting.zone)} depuis ${lasting.days} jours (${fmtDM(lasting.since)}), jusqu'à ${lasting.max}/10.`);
  const pains = lasting ? m.pains.filter(p => p.zone !== lasting.zone) : m.pains;
  if (pains.length) {
    const top = pains.reduce((a, b) => (b.score > a.score ? b : a)), n = painDays(pains);
    // À 8/10 ou plus, ou une blessure décrite, ce n'est pas une « gêne » : les mots de l'app ce jour-là (RE-13). Le mot de la
    // réponse aussi (V5C-09).
    const word = painWord(top, threshold), strong = word === "douleur forte";
    out.push(n === 1 ? `${cap(word)} ${zoneAu(top.zone)} signalée ${jourTxt(top.date, today)} (${top.score}/10).` : `${word === "gêne" ? "Gênes signalées" : "Douleurs signalées"} ${n} jours, jusqu'à ${top.score}/10 ${zoneAu(top.zone)}${strong ? " (douleur forte)" : ""}.`);
  }
  // Calories seulement en mode chiffré (calories ou macros) ; sinon, seulement la régularité des repas notés.
  const mode = nutritionModeOf(client), meals = m.mealsDays || 0;
  if (meals >= 3) out.push(isNum(m.kcalAvg) && (mode === "calories" || mode === "macros") ? `Repas notés ${meals} jours sur 7, ${num(m.kcalAvg, 0)} kcal en moyenne.` : mode === "aucune" ? "" : `Repas notés ${meals} jours sur 7.`);
  if (m.habits) out.push(habitsLine(m.habits));
  return out.filter(Boolean).join(" ");
}

/**
 * Bilan d'une semaine : chiffres, résumé, propositions. Calcul pur, n'écrit rien.
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {string} weekStart  lundi
 * @param {CoachRules} rules @param {number} now
 * @param {{ decisions?:Decision[], talk?: import("./food-talk.js").FoodTalk|null }} [opts] `talk` : ce qu'il a écrit de ses repas (food-talk.js)
 * @returns {WeeklyCheckin}
 */
export function weeklyCheckin(client, program, days, weekStart, rules, now, opts = {}) {
  const R = normRules(rules);
  const D = days || {};
  const week = kn(mondayDn(dn(weekStart)));
  const today = todayOf(client, now);
  const end = Math.min(dn(week) + 6, dn(today));
  const from = week, to = kn(Math.max(dn(week), end));
  const m = metrics(client, D, from, to, { program, today, viewer: "coach", names: exName });
  const decisions = (Array.isArray(opts.decisions) ? opts.decisions : []).filter(d => d && d.clientId === client.id);
  /** @type {Proposal[]} */
  const proposals = [];
  const due = dueOf(client, week);
  const lvl = client.level || "essentiel";
  // ---- Calories (mode nutrition chiffré choisi par le coach, cible connue, poids partagé avec le coach)
  const cal = caloriesProposal(client, program, D, to, { week, from, today, trained: m.planned === 0 || m.adherence >= 0.75, decisions, talk: opts.talk });
  if (cal.proposal) proposals.push(cal.proposal);
  const notes = cal.notes;
  // ---- Semaine allégée (règle du coach)
  const dueDn = dn(due);
  const target = wdn(dueDn) === 1 ? due : kn(mondayDn(dueDn) + 7);
  const hasDeload = decisions.some(d => d.kind === "semaine_allegee" && d.data && d.data.week === target);
  // Dernière semaine allégée qui a eu lieu, ou qui attend encore sa réponse (une proposition restée sans réponse et dont la
  // semaine est passée n'a rien allégé).
  const lastDeload = decisions.filter(d => d.kind === "semaine_allegee" && d.data && typeof d.data.week === "string" && (d.status === "approuvee" || (d.status === "proposee" && gap(d.data.week, today) <= 6)))
    .map(d => /** @type {string} */ (d.data.week)).sort().pop();
  // Semaines vraiment entraînées d'affilée, pas celles du calendrier (VE-13) : une absence ou une maladie a déjà reposé.
  // `every` semaines suffisent pour décider ; depuis la dernière semaine allégée au plus.
  const span = lastDeload ? Math.floor(gap(lastDeload, target) / 7) : 52;
  const inRow = (/** @type {number} */ need, max = need) => (hasDeload || span < need ? 0 : trainedWeeks(client, program, D, target, today, Math.min(span, max)));
  const weeksIn = client.since ? Math.floor(gap(kn(mondayDn(dn(client.since))), target) / 7) : 0;
  if (R.deload.mode === "toutes" && weeksIn >= 3) {
    if (inRow(R.deload.every) >= R.deload.every) {
      const n = inRow(R.deload.every, 52);
      proposals.push({
        kind: "semaine_allegee", title: deloadTitle(target),
        why: `${n} semaines d'entraînement sans coupure : une semaine plus légère (une série de moins, charges −10 %) pour récupérer.`,
        rule: `Semaine allégée toutes les ${R.deload.every} semaines (ta règle).`, data: { week: target, cites: [] },
      });
    }
  } else if (R.deload.mode === "signaux" && lvl !== "essentiel") {
    const signs = [];
    /** @type {string[]} */
    const cites = [];
    const half = m.formHalf || {}, low = (/** @type {number|undefined} */ v, /** @type {number|undefined} */ n) => isNum(v) && (n || 0) >= 3 && v <= 1.75;
    const tired = low(m.readinessAvg, m.readinessDays) ? "forme du jour basse" : low(half.sleep, half.sleepDays) ? "nuits mauvaises" : low(half.energy, half.energyDays) ? "énergie basse" : "";
    if (tired) { signs.push(tired); cites.push("forme"); }
    if (isNum(m.rpeAvg) && m.done >= 2 && m.rpeAvg >= 8.5) signs.push(`séances très dures (RPE ${num(m.rpeAvg, 1)})`);
    if (painDays(m.pains) >= 2) { signs.push(`douleur notée ${painDays(m.pains)} jours dans la semaine`); if (!cites.length) cites.push("forme"); }
    const n = signs.length ? inRow(4, Math.max(4, R.deload.every)) : 0;
    if (n >= 4 && (signs.length >= 2 || n >= R.deload.every)) {
      const txt = joinFr(signs);
      proposals.push({
        kind: "semaine_allegee", title: deloadTitle(target),
        why: `${txt[0].toUpperCase()}${txt.slice(1)} : une semaine plus légère (une série de moins, charges −10 %) aide à récupérer.`,
        rule: "Semaine allégée sur signaux (ta règle).", data: { week: target, cites },
      });
    }
  }
  // ---- Volume (Complet et Expert) : trois semaines complètes, séances faciles, bonne forme
  const vol = volumeProposal(client, program, D, m, { week, to, today, rules: R, decisions });
  if (vol) proposals.push(vol);
  // Observations pour le coach (ex. apport noté bien sous la cible) : à la suite du résumé, et à part dans `notes`.
  // `care` (grossesse, feu vert attendu…) reste à part : il ne part jamais à l'IA avec le résumé ou les notes.
  const alerts = weekAlerts(D, from, to);
  return { week, from, to, due, metrics: toCheckinMetrics(m), proposals, summary: { text: [alertsLine(client, alerts, D, today), autoSummary(client, m, today, m.pains.length ? longPain(coachDays(client, D), today) : null, R.painThreshold), ...notes].filter(Boolean).join(" "), by: "auto" }, notes, care: cal.care, alerts };
}

/**
 * Chiffres d'un bilan sans ce que l'élève ne partage pas (plus) : poids et mensurations, forme, douleurs, repas.
 * @param {CheckinMetrics} m @param {Client|null|undefined} c @returns {CheckinMetrics}
 */
export function sharedMetrics(m, c) {
  const body = coachSees(c, "corps"), form = coachSees(c, "forme"), food = coachSees(c, "nutrition");
  if (body && form && food) return m;
  const out = { ...m };
  if (!body) { delete out.weightAvg; delete out.weightPrevAvg; delete out.weightSlope; delete out.measures; }
  if (!form) { delete out.readinessAvg; delete out.formHalf; out.pains = []; }
  if (!food) { delete out.mealsDays; delete out.kcalAvg; delete out.proteinAvg; delete out.habits; }
  return out;
}

/**
 * Bilan enregistré, tel que le coach peut le lire maintenant (VE-10) : un partage coupé depuis retire aussi les chiffres,
 * les phrases du résumé et les observations qui le citent, même dans un bilan déjà validé. Rien à cacher : le même objet.
 * @param {Client|null|undefined} c @param {Checkin} chk @param {string} today @param {number} [threshold] son seuil de douleur @returns {Checkin}
 */
export function coachCheckin(c, chk, today, threshold) {
  const m = chk && chk.metrics;
  if (!c || !m) return chk;
  const body = coachSees(c, "corps"), form = coachSees(c, "forme"), food = coachSees(c, "nutrition");
  const notes = (Array.isArray(chk.notes) ? chk.notes : []).filter(n => (body || !/poids|prise rapide/i.test(n)) && (food || !/apport|repas/i.test(n)));
  const cut = (!body && (isNum(m.weightAvg) || isNum(m.weightPrevAvg) || isNum(m.weightSlope) || !!m.measures)) || (!form && (isNum(m.readinessAvg) || !!m.formHalf || (m.pains || []).length > 0)) || (!food && (!!m.mealsDays || !!m.habits))
    || notes.length !== (chk.notes || []).length;
  if (!cut) return chk;
  const metrics = sharedMetrics({ ...m, pains: m.pains || [], missed: m.missed || [], prs: m.prs || [] }, c);
  /** @type {Checkin} */
  const out = { ...chk, metrics, summary: { text: [alertsLine(c, chk.alerts, null, today), autoSummary(c, metrics, today, null, threshold), ...notes].filter(Boolean).join(" "), by: "auto" } };
  if (notes.length) out.notes = notes; else delete out.notes;
  return out;
}

/**
 * Ce qui n'est ni fait, ni « pas fait », et que le bilan dit comme la file et la fiche :
 * - `unnoted` : séances en présentiel que personne n'a notées (coach en vacances, oubli), on ne sait pas ;
 * - `waiting` : séances prévues avant la toute première du programme en cours (« Avant la 1re séance » dans la fiche) :
 *   le programme n'est pas commencé, rien n'est « pas fait » ;
 * - `ahead` : bilan du vendredi, du samedi ou du dimanche, la semaine n'est pas finie : celles qui restent. Le prévu est celui de la
 *   semaine entière, le total de la fiche, et le reste une fois validé (V5C-07) ; l'assiduité se juge sans elles.
 * @param {World} w @param {Client} c @param {Program} program @param {CheckinMetrics} m @param {{ from:string, to:string }} wk @param {number} now @returns {CheckinMetrics}
 */
function withUnsaid(w, c, program, m, wk, now) {
  const days = daysOf(w, c.id), missed = m.missed || [], unnoted = unsaidDays(w, c, missed), left = unnoted.length ? missed.filter(d => !unnoted.includes(d)) : missed;
  const today = todayOf(c, now), begun = plannedIn(c, program, days, wk.from, wk.to, today, { begun: true });
  const waiting = Math.max(0, m.planned - begun.planned), rest = waiting ? left.filter(d => begun.missed.includes(d)) : left;
  // Semaine finie : le compte de la semaine (`weekTally`) est celui qu'on vient de faire.
  /** @type {{ planned:number, ahead?:number }} */
  const all = kn(dn(wk.from) + 6) < today ? begun : weekTally(c, program, days, wk.from, today), ahead = all.ahead || 0;
  if (!unnoted.length && !waiting && !ahead && all.planned === m.planned) return m;
  const planned = unnoted.length ? Math.max(m.done || 0, all.planned - unnoted.length) : all.planned, due = planned - ahead;
  return { ...m, planned, adherence: due > 0 ? roundTo(Math.min(1, (m.done || 0) / due), 3) : 1, missed: rest, ...(unnoted.length ? { unnoted } : {}), ...(waiting ? { waiting } : {}), ...(ahead ? { ahead } : {}) };
}
/**
 * Les séances d'un bilan, en mots, les mêmes dans la file et la colonne de droite : « 2 séances sur 3 », « 2 séances sur 3, une encore
 * prévue », « 3 séances sur 3, dont 1 en version courte », « 1 séance », « 2 séances pas notées », « programme pas commencé ».
 * @param {CheckinMetrics} m
 */
export function sessionsSaid(m) {
  const n = (m.unnoted || []).length, done = m.done || 0, idle = m.waiting && !done && !n ? "programme pas commencé" : "";
  const base = m.planned > 0 ? [(m.ahead || 0) >= m.planned ? idle : "", weekDone(m)].filter(Boolean).join(", ") : done ? `${done} ${pluralWord(done, "séance", "séances")}` : n ? "" : idle || "aucune séance";
  return [`${base}${base && done ? shortSaid(m) : ""}`, unsaidSaid(n, !base)].filter(Boolean).join(", ");
}

/** Bilans recalculés, par monde (immuable) puis par bilan et jour. @type {WeakMap<object, Map<string, Checkin>>} */
const FRESH = new WeakMap();

/**
 * Un bilan tel que le coach le lit. Pas encore validé : ses chiffres recalculés sur les saisies du moment (séance manquée
 * ou rattrapée après la date du bilan, pesée tardive…) : le bilan, la fiche (Tendances), la carte de la file, le modèle de
 * réponse et le copilote disent la même chose. Calcul pur, rien n'est écrit : les chiffres sont figés à la validation
 * (`validateCheckin`). Les propositions ne bougent pas. Bilan validé (ou sans programme) : tel quel, sans ce que l'élève ne
 * partage plus (`coachCheckin`). Tous les écrans du coach passent par ici.
 * @param {World} w @param {Checkin} chk @param {number} now @returns {Checkin}
 */
export function freshCheckin(w, chk, now) {
  if (!w || !chk || !isKey(chk.week) || !isNum(now)) return chk;
  const c = clientOf(w, chk.clientId);
  if (!c) return chk;
  const program = programFor(w, c.id);
  if (chk.status !== "a_valider" || !program) return coachCheckin(c, chk, todayOf(c, now), rulesOf(w, c.id).painThreshold);
  const key = `${chk.id}|${todayOf(c, now)}`;
  let memo = FRESH.get(w);
  if (!memo) { memo = new Map(); FRESH.set(w, memo); }
  const hit = memo.get(key);
  if (hit) return hit;
  const wc = weeklyCheckin(c, program, daysOf(w, c.id), chk.week, rulesOf(w, c.id), now, { decisions: w.decisions, talk: foodTalk(w, c, now) });
  const metrics = withUnsaid(w, c, program, wc.metrics, wc, now), D = coachDays(c, daysOf(w, c.id)), today = todayOf(c, now);
  /** @type {Checkin} */
  const out = { ...chk, metrics, summary: metrics === wc.metrics ? wc.summary : { text: [alertsLine(c, wc.alerts, daysOf(w, c.id), today), autoSummary(c, metrics, today, metrics.pains.length ? longPain(D, today) : null, rulesOf(w, c.id).painThreshold), ...wc.notes].filter(Boolean).join(" "), by: "auto" } };
  if (wc.notes.length) out.notes = wc.notes; else delete out.notes;
  if (wc.care) out.care = wc.care; else delete out.care;
  if (wc.alerts.length) out.alerts = wc.alerts; else delete out.alerts;
  memo.set(key, out);
  return out;
}
