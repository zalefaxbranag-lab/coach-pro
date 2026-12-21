// @ts-check
/**
 * Bilan de la semaine : chiffres de la semaine revue (vue du coach, consentements respectés), résumé automatique
 * en quelques phrases, et propositions de stratégie (calories, semaine allégée, volume) qui attendent l'accord du coach.
 * Planchers : jamais de proposition de calories sous le métabolisme de base estimé ; perte de plus de 1 % par semaine
 * sur 3 semaines → proposition de remonter les calories (et carte Sécurité dans la file).
 */
import { signed, plural, joinFr } from "../lib/format.js";
import { fmtLong, fmtDM } from "../lib/dates.js";
import { fmtKg, num } from "./util.js";
import { metrics, rapidLoss, weighIns } from "./metrics.js";
import { baseTargets, coachTargetsOf, nutritionModeOf } from "./nutrition.js";
import { zoneAu, longPain } from "./readiness.js";
import { normRules, isNum, mean, roundTo, dn, kn, wdn, mondayDn, todayOf, gap, endDot, clientOf, programFor, daysOf, rulesOf, isKey } from "./util.js";
import { exName, low, jourTxt, doneOf } from "./words.js";
import { recordsList, recordsSentence } from "./records.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {import("../lib/types.js").CheckinMetrics} CheckinMetrics */
/** @typedef {import("../lib/types.js").Checkin} Checkin */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("./metrics.js").Metrics} Metrics */
/** @typedef {{ kind:'calories'|'semaine_allegee'|'volume', title:string, why:string, rule:string, data:any }} Proposal */
/**
 * @typedef {{ week:string, from:string, to:string, due:string, metrics:CheckinMetrics, proposals:Proposal[],
 *   summary:{text:string, by:'auto'}, notes:string[] }} WeeklyCheckin
 */

const MS_DAY = 86400000;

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
  if (isNum(m.readinessAvg)) out.readinessAvg = m.readinessAvg;
  if (m.mealsDays) out.mealsDays = m.mealsDays;
  if (isNum(m.kcalAvg)) out.kcalAvg = m.kcalAvg;
  if (isNum(m.proteinAvg)) out.proteinAvg = m.proteinAvg;
  if (m.deload) out.deload = true;
  if (m.prevDeload) out.prevDeload = true;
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

/**
 * Résumé automatique (quelques phrases courtes, à partir des chiffres seulement).
 * @param {Client} client @param {Metrics} m @param {string} today
 * @param {import("./readiness.js").PainEpisode|null} [long] douleur qui dure depuis plus de 7 jours, aujourd'hui (`longPain`)
 */
export function autoSummary(client, m, today, long = null) {
  const first = client.firstName || "Ton élève";
  const out = [];
  if (m.planned > 0) {
    let s = `${first} : ${doneOf(m.done, m.planned)} cette semaine`;
    // Sans jugement (EQ-18) : une séance « pas faite », jamais « ratée ».
    if (m.missed.length === 1) s += `, séance pas faite ${jourTxt(m.missed[0], today)}`;
    else if (m.missed.length > 1) s += `, ${m.missed.length} séances pas faites`;
    out.push(endDot(s));
  } else out.push(`${first} : ${plural(m.done, "séance")} cette semaine.`);
  const prs = toCheckinMetrics(m).prs;
  if (prs.length) out.push(recordsLine(prs));
  else if (m.tonnagePrev > 0 && m.tonnage > 0) {
    const d = (m.tonnage - m.tonnagePrev) / m.tonnagePrev;
    // Semaine allégée (celle-ci ou la précédente) : l'écart vient d'abord de là, on le dit.
    const why = m.deload ? " (semaine allégée)" : m.prevDeload ? " (semaine d'avant allégée)" : "";
    out.push(Math.abs(d) < 0.05 ? `Volume soulevé stable${why}.` : `Volume soulevé en ${d > 0 ? "hausse" : "baisse"} de ${num(Math.round(Math.abs(d) * 100), 0)} %${why}.`);
  }
  if (isNum(m.weightAvg)) {
    const diff = isNum(m.weightPrevAvg) ? m.weightAvg - m.weightPrevAvg : null;
    out.push(`Poids moyen ${fmtKg(roundTo(m.weightAvg, 1))}${diff !== null ? ` (${Math.abs(diff) < 0.05 ? "stable" : `${signed(roundTo(diff, 1))} kg`})` : ""}.`);
  }
  // Une seule échelle chiffrée dans le résumé (la douleur sur 10) : la forme du jour en mots, jamais « 2,2/3 » à côté
  // des réponses du bilan notées sur 5.
  if (isNum(m.readinessAvg)) out.push(`Forme du jour ${m.readinessAvg >= 2.5 ? "plutôt bonne" : m.readinessAvg >= 1.8 ? "correcte" : "plutôt basse"} en moyenne.`);
  // Douleur qui dure : sa vraie durée, le même nombre de jours que la carte et la fiche (C07) ; les autres, de la semaine.
  const lasting = long && m.pains.some(p => p.zone === long.zone) ? long : null;
  if (lasting) out.push(`Douleur ${zoneAu(lasting.zone)} depuis ${lasting.days} jours (${fmtDM(lasting.since)}), jusqu'à ${lasting.max}/10.`);
  const pains = lasting ? m.pains.filter(p => p.zone !== lasting.zone) : m.pains;
  if (pains.length) {
    const top = pains.reduce((a, b) => (b.score > a.score ? b : a)), n = painDays(pains);
    out.push(n === 1 ? `Gêne ${zoneAu(top.zone)} signalée ${jourTxt(top.date, today)} (${top.score}/10).` : `Douleurs signalées ${n} jours, jusqu'à ${top.score}/10 ${zoneAu(top.zone)}.`);
  }
  // Calories seulement en mode chiffré (calories ou macros) ; sinon, seulement la régularité des repas notés.
  const mode = nutritionModeOf(client);
  if (m.mealsDays >= 3) out.push(isNum(m.kcalAvg) && (mode === "calories" || mode === "macros") ? `Repas notés ${m.mealsDays} jours sur 7, ${num(m.kcalAvg, 0)} kcal en moyenne.` : mode === "aucune" ? "" : `Repas notés ${m.mealsDays} jours sur 7.`);
  return out.filter(Boolean).join(" ");
}

/** Moyenne des pesées de 7 jours finissant au jour `end` (au moins 2 pesées). @param {Record<string, Day>} days @param {number} end */
function avg7(days, end) {
  const w = weighIns(days, kn(end - 6), kn(end));
  return w.length >= 2 ? mean(w.map(p => p.kg)) : undefined;
}

/**
 * Apport noté sur une période : jours avec des repas chiffrés et moyenne de ces jours.
 * @param {Record<string, Day>} days @param {string} from @param {string} to
 */
function intakeOf(days, from, to) {
  let n = 0, sum = 0;
  for (let d = dn(from); d <= dn(to); d++) {
    const meals = days[kn(d)] && Array.isArray(days[kn(d)].meals) ? /** @type {any[]} */ (days[kn(d)].meals) : [];
    const k = meals.reduce((t, m) => t + (m && isNum(m.kcal) && m.kcal > 0 ? m.kcal : 0), 0);
    if (k > 0) { n++; sum += k; }
  }
  return { days: n, kcalAvg: n ? Math.round(sum / n) : 0 };
}

/** Jour (clé) d'un instant, à la grosse (pour des écarts en jours). @param {number} at */
const dayOfTs = at => kn(Math.floor(at / MS_DAY));

/**
 * Bilan d'une semaine : chiffres, résumé, propositions. Calcul pur, n'écrit rien.
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {string} weekStart  lundi
 * @param {CoachRules} rules @param {number} now
 * @param {{ decisions?:Decision[] }} [opts]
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
  const consent = client.consent || /** @type {any} */ ({});
  /** @type {Proposal[]} */
  const proposals = [];
  /** @type {string[]} */
  const notes = [];
  const due = dueOf(client, week);
  const lvl = client.level || "essentiel";
  // ---- Calories (mode nutrition chiffré choisi par le coach, cible connue, poids partagé avec le coach)
  const goal = client.goal && client.goal.type;
  const nmode = nutritionModeOf(client);
  const base = (nmode === "calories" || nmode === "macros") && consent.corps !== false && (goal === "perte_de_poids" || goal === "prise_de_muscle") ? baseTargets(client, D, to, { program }) : null;
  if (base) {
    const recent = decisions.some(d => d.kind === "calories" && (d.status === "proposee" || ((d.status === "approuvee" || d.status === "appliquee") && gap(dayOfTs(d.at), to) < 13)));
    const e = dn(to);
    const a0 = avg7(D, e), a1 = avg7(D, e - 7), a2 = avg7(D, e - 14);
    const cur = base.kcal, floor = base.floorKcal;
    // Repas notés au moins 5 jours sur la semaine, et bien sous la cible : baisser n'aurait pas de sens.
    const intake = consent.nutrition !== false ? intakeOf(D, from, to) : null;
    const under = !!intake && intake.days >= 5 && intake.kcalAvg < 0.85 * cur;
    const fast = goal === "perte_de_poids" ? rapidLoss(D, to) : null;
    /** @param {number} next @param {string} title @param {string} why */
    const add = (next, title, why) => proposals.push({
      kind: "calories", title, why, rule: "Stratégie : calories, avec ton accord.",
      data: { from: cur, to: next, protein: base.protein, floorKcal: floor, week, before: coachTargetsOf(client) },
    });
    if (!recent && fast) {
      const next = cur + 150;
      add(next, "+150 kcal par jour", `Perte rapide : −${num(fast.rate * 100, 1)} % par semaine sur 3 semaines (${fmtKg(fast.from)} → ${fmtKg(fast.to)}). Au-delà de 1 %, on ralentit : ${num(cur, 0)} → ${num(next, 0)} kcal par jour.`);
    } else if (!recent && isNum(a0) && isNum(a1) && isNum(a2)) {
      const r1 = (a1 - a0) / a1, r2 = (a2 - a1) / a2; // > 0 : perte
      const ok = m.planned === 0 || m.adherence >= 0.75;
      if (goal === "perte_de_poids" && r1 < 0.002 && r2 < 0.002 && ok) {
        const next = Math.max(floor, cur - 150);
        if (under && intake) notes.push(`Apport noté bien sous la cible (${num(intake.kcalAvg, 0)} / ${num(cur, 0)} kcal) : vérifier avec ${client.firstName || "ton élève"} avant de baisser.`);
        else if (cur - next >= 50) add(next, `−${num(cur - next, 0)} kcal par jour`, `Poids stable depuis 2 semaines (${fmtKg(roundTo(a2, 1))} → ${fmtKg(roundTo(a0, 1))}) avec une bonne assiduité${intake && intake.days >= 5 ? ` et des repas notés ${intake.days} jours sur 7 (${num(intake.kcalAvg, 0)} kcal en moyenne)` : ""}. Proposition : ${num(cur, 0)} → ${num(next, 0)} kcal par jour, jamais sous ${num(floor, 0)} kcal (métabolisme de base estimé).`);
        else notes.push(`Poids stable, mais la cible est déjà au plancher (${num(floor, 0)} kcal) : pas de baisse proposée.`);
      } else if (goal === "prise_de_muscle" && r1 > -0.001 && r2 > -0.001 && ok) {
        const next = cur + 150;
        add(next, "+150 kcal par jour", `Poids stable depuis 2 semaines (${fmtKg(roundTo(a2, 1))} → ${fmtKg(roundTo(a0, 1))}) : un peu plus d'énergie pour la prise de muscle, ${num(cur, 0)} → ${num(next, 0)} kcal par jour.`);
      } else if (goal === "prise_de_muscle" && -r1 > 0.005 && -r2 > 0.005) {
        const next = Math.max(floor, cur - 100);
        if (cur - next >= 50) add(next, `−${num(cur - next, 0)} kcal par jour`, `Prise rapide (+${num(-r1 * 100, 1)} % la dernière semaine) : on ralentit un peu, ${num(cur, 0)} → ${num(next, 0)} kcal par jour.`);
      }
    }
  }
  // ---- Semaine allégée (règle du coach)
  const dueDn = dn(due);
  const target = wdn(dueDn) === 1 ? due : kn(mondayDn(dueDn) + 7);
  const weeksIn = client.since ? Math.floor(gap(kn(mondayDn(dn(client.since))), target) / 7) : 0;
  const hasDeload = decisions.some(d => d.kind === "semaine_allegee" && d.data && d.data.week === target);
  const lastDeload = decisions.filter(d => d.kind === "semaine_allegee" && (d.status === "approuvee" || d.status === "proposee") && d.data && typeof d.data.week === "string").map(d => /** @type {string} */ (d.data.week)).sort().pop();
  const sinceDeload = lastDeload ? Math.floor(gap(lastDeload, target) / 7) : weeksIn;
  if (!hasDeload && R.deload.mode !== "jamais" && weeksIn >= 3) {
    if (R.deload.mode === "toutes" && sinceDeload >= R.deload.every) {
      proposals.push({
        kind: "semaine_allegee", title: deloadTitle(target),
        why: `${sinceDeload} semaines d'entraînement sans coupure : une semaine plus légère (une série de moins, charges −10 %) pour récupérer.`,
        rule: `Semaine allégée toutes les ${R.deload.every} semaines (ta règle).`, data: { week: target },
      });
    } else if (R.deload.mode === "signaux" && lvl !== "essentiel" && sinceDeload >= 4) {
      const signs = [];
      if (isNum(m.readinessAvg) && m.readinessDays >= 3 && m.readinessAvg <= 1.75) signs.push("forme du jour basse");
      if (isNum(m.rpeAvg) && m.done >= 2 && m.rpeAvg >= 8.5) signs.push(`séances très dures (RPE ${num(m.rpeAvg, 1)})`);
      if (painDays(m.pains) >= 2) signs.push(`douleur notée ${painDays(m.pains)} jours dans la semaine`);
      if (signs.length >= 2 || (signs.length === 1 && sinceDeload >= R.deload.every)) {
        const txt = joinFr(signs);
        proposals.push({
          kind: "semaine_allegee", title: deloadTitle(target),
          why: `${txt[0].toUpperCase()}${txt.slice(1)} : une semaine plus légère (une série de moins, charges −10 %) aide à récupérer.`,
          rule: "Semaine allégée sur signaux (ta règle).", data: { week: target },
        });
      }
    }
  }
  // ---- Volume (Complet et Expert) : trois semaines complètes, séances faciles, bonne forme
  if ((lvl === "complet" || lvl === "expert") && program && m.planned >= 2 && m.adherence >= 1 && isNum(m.rpeAvg) && m.rpeAvg <= 7 && isNum(m.readinessAvg) && m.readinessAvg >= 2.3) {
    const recentVol = decisions.some(d => d.kind === "volume" && gap(dayOfTs(d.at), to) < 28);
    const p1 = metrics(client, D, kn(dn(week) - 7), kn(dn(week) - 1), { program, today, viewer: "coach" });
    const p2 = metrics(client, D, kn(dn(week) - 14), kn(dn(week) - 8), { program, today, viewer: "coach" });
    if (!recentVol && p1.planned >= 2 && p1.adherence >= 1 && p2.planned >= 2 && p2.adherence >= 1) {
      const items = [];
      for (const s of program.sessions || []) {
        const b = (s.blocks || []).find(x => x && x.type === "series" && Array.isArray(x.items) && x.items.length);
        const it = b && b.items[0];
        if (it && isNum(it.sets) && it.sets < 5) items.push({ sessionId: s.id, itemId: it.id, name: it.name, from: it.sets, to: it.sets + 1 });
      }
      if (items.length) {
        proposals.push({
          kind: "volume", title: `+1 série sur ${items.length > 1 ? `${items.length} exercices principaux` : "l'exercice principal"}`,
          why: `Trois semaines complètes, séances jugées faciles (RPE ${num(/** @type {number} */ (m.rpeAvg), 1)}) et bonne forme : on peut ajouter un peu de volume (${joinFr(items.slice(0, 3).map(i => low(i.name)))}).`,
          rule: "Stratégie : volume, avec ton accord.", data: { programId: program.id, items, week },
        });
      }
    }
  }
  // Observations pour le coach (ex. apport noté bien sous la cible) : à la suite du résumé, et à part dans `notes`.
  return { week, from, to, due, metrics: toCheckinMetrics(m), proposals, summary: { text: [autoSummary(client, m, today, m.pains.length ? longPain(D, today) : null), ...notes].join(" "), by: "auto" }, notes };
}

/** Bilans recalculés, par monde (immuable) puis par bilan et jour. @type {WeakMap<object, Map<string, Checkin>>} */
const FRESH = new WeakMap();

/**
 * Bilan pas encore validé, avec ses chiffres recalculés sur les saisies du moment (séance manquée ou rattrapée après la
 * date du bilan, pesée tardive…) : le bilan, la fiche (Tendances), la carte de la file, le modèle de réponse et le
 * copilote disent la même chose. Calcul pur, rien n'est écrit : les chiffres sont figés à la validation
 * (`validateCheckin`). Les propositions ne bougent pas. Bilan validé (ou sans programme) : tel quel.
 * @param {World} w @param {Checkin} chk @param {number} now @returns {Checkin}
 */
export function freshCheckin(w, chk, now) {
  if (!w || !chk || chk.status !== "a_valider" || !isKey(chk.week) || !isNum(now)) return chk;
  const c = clientOf(w, chk.clientId);
  const program = c ? programFor(w, c.id) : null;
  if (!c || !program) return chk;
  const key = `${chk.id}|${todayOf(c, now)}`;
  let memo = FRESH.get(w);
  if (!memo) { memo = new Map(); FRESH.set(w, memo); }
  const hit = memo.get(key);
  if (hit) return hit;
  const wc = weeklyCheckin(c, program, daysOf(w, c.id), chk.week, rulesOf(w, c.id), now, { decisions: w.decisions });
  /** @type {Checkin} */
  const out = { ...chk, metrics: wc.metrics, summary: wc.summary };
  if (wc.notes.length) out.notes = wc.notes; else delete out.notes;
  memo.set(key, out);
  return out;
}
