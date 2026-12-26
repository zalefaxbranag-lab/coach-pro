// @ts-check
/**
 * Propositions de stratégie (calories, semaine allégée, volume) : quand les faire, et jusqu'à quand elles sont vraies.
 * Elles attendent toujours l'accord du coach.
 *
 * Une proposition ne survit pas à ses raisons (C09). « −150 kcal ? Poids stable depuis 2 semaines » laissée en attente
 * pendant que l'élève perd 1,4 kg par semaine est fausse, et dangereuse : elle disparaît dès que ses chiffres ne tiennent
 * plus (`pruneProposals`, à la synchronisation et dès qu'un partage, un objectif, une cible ou une réponse santé change),
 * elle ne bloque plus la bonne (chaque bilan refait le calcul), et l'accord vérifie qu'elle est encore vraie à cet
 * instant (`stillTrue`, dans `approveDecision`).
 *
 * Calories, selon l'objectif :
 * - perte trop rapide (`rapidLoss`), quel que soit l'objectif : on remonte ;
 * - perte de poids : poids stable → un peu moins, si l'apport noté n'est pas déjà bas ; poids en hausse → d'abord une
 *   question sur les repas, et une baisse seulement si l'élève les note et tourne autour de sa cible ; le tour de taille qui
 *   baisse pendant ce temps → aucune baisse : ça avance, la balance ne le montre pas encore (`waistShift`) ;
 * - prise de muscle : stable ou en baisse → un peu plus ; prise trop rapide → un peu moins, après la même question ;
 * - force, performance, course : une vraie baisse → un peu plus, pour tenir les séances.
 * Jamais de baisse quand manger moins n'a pas de sens (care.js). Seuils du poids : weight.js.
 * Pur.
 */
import { isNum, roundTo, dn, kn, gap, isKey, normRules, clientOf, daysOf, programFor, rulesOf, todayOf, sessionItems, logsOf } from "./util.js";
import { num, fmtKg } from "./util.js";
import { joinFr } from "../lib/format.js";
import { low } from "./words.js";
import { arr } from "./ops.js";
import { metrics, plannedIn, sessionsCounted } from "./metrics.js";
import { baseTargets, coachTargetsOf, nutritionModeOf } from "./nutrition.js";
import { coachClient, coachDays, coachSees, whyShared } from "./shared.js";
import { careOf, careForCoach, noRaise } from "./care.js";
import { foodTalk, foodTalkLine } from "./food-talk.js";
import { weightTrend, rapidLoss, lastWeighIn, hidesWeight, STABLE, STABLE_KEEP } from "./weight.js";
import { cmDiff, dateIn, waistShift, WAIST_DOWN } from "./measures.js";
import { mealNums } from "../domain/plausible.js";
import { painListOf, longPain } from "./readiness.js";
import { isSignal } from "./hurt.js";
import { clearanceWait } from "./alerts.js";
import { repriseOf } from "./reprise.js";
import { pausesOf, offIn } from "./pause.js";
import { excusedBy } from "./excused.js";

/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Day} Day */
/** @typedef {import("../lib/types.js").Decision} Decision */
/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("./metrics.js").Metrics} Metrics */
/** @typedef {{ kind:'calories'|'semaine_allegee'|'volume', title:string, why:string, rule:string, data:any }} Proposal */

/** Un cran de calories : assez pour changer quelque chose, assez petit pour ne rien brusquer. */
const STEP = 150;
/** Prise de poids par semaine (deux semaines de suite) trop rapide pour une prise de muscle ; et baisse qui compte pour la force. */
const QUICK = 0.005;
/** Écart toléré entre la cible d'une proposition et celle d'aujourd'hui (un calcul bouge de 10 kcal par kilo). */
const TARGET_SLACK = 25;
/** Jours sans pesée après lesquels « poids stable » n'est plus qu'un souvenir. */
const WEIGH_STALE = 14;

/** Mode chiffré choisi par le coach ? @param {Client} c */
const chiffre = c => { const m = nutritionModeOf(c); return m === "calories" || m === "macros"; };

/**
 * Apport noté sur une période : jours avec des repas chiffrés et moyenne de ces jours (`mealNums` : un repas absurde
 * enregistré avant ne compte pas). @param {Record<string, Day>} days @param {string} from @param {string} to
 */
export function intakeOf(days, from, to) {
  let n = 0, sum = 0;
  for (let d = dn(from); d <= dn(to); d++) {
    const day = days[kn(d)];
    let k = 0;
    if (day && Array.isArray(day.meals)) for (const m of day.meals) k += mealNums(m).kcal;
    if (k > 0) { n++; sum += k; }
  }
  return { days: n, kcalAvg: n ? Math.round(sum / n) : 0 };
}

/* ================= Calories ================= */

/**
 * Proposition de calories pour la semaine qui finit le jour `to`, avec les données que l'élève partage. `notes` : ce que
 * le coach doit savoir ou demander avant ; `care` : pourquoi aucune baisse n'est proposée (care.js).
 * @param {Client} whole @param {Program|null} program @param {Record<string, Day>} all @param {string} to
 * @param {{ week:string, from:string, trained:boolean, decisions:Decision[], today?:string, talk?: import("./food-talk.js").FoodTalk|null }} o
 * `trained` : assiduité correcte aux séances ; `today` : le jour où on lit (un tour de taille pris depuis la fin de la semaine
 * compte) ; `talk` : il a écrit manger trop peu (food-talk.js)
 * @returns {{ proposal:Proposal|null, notes:string[], care:string }}
 */
export function caloriesProposal(whole, program, all, to, o) {
  const client = coachClient(whole); // le repère que l'élève garde pour lui n'y entre pas
  /** @type {{ proposal:Proposal|null, notes:string[], care:string }} */
  const out = { proposal: null, notes: [], care: "" };
  if (!chiffre(client)) return out;
  const days = coachDays(client, all); // sans une période restée privée (VE-10)
  const goal = client.goal && client.goal.type, first = client.firstName || "ton élève";
  const loss = goal === "perte_de_poids", muscle = goal === "prise_de_muscle";
  // Poids non partagé : la cible et les raisons santé restent lisibles, sans rien dire du poids (careForCoach).
  const care = careOf(client, days, to), calm = !!care || !!o.talk; // `calm` : manger moins n'a pas de sens
  if (care && loss) out.care = careForCoach(client, care, days, to);
  else if (o.talk && loss) out.care = foodTalkLine(client, o.talk);
  if ((care && care.none) || !coachSees(client, "corps")) return out;
  const base = baseTargets(client, days, to, { program });
  if (!base) return out;
  const cur = base.kcal, floor = base.floorKcal;
  // Accord récent : on attend de voir ce qu'il change. Une perte trop rapide n'attend pas, sauf si on vient de remonter.
  const recent = o.decisions.filter(d => d.kind === "calories" && (d.status === "approuvee" || d.status === "appliquee") && gap(kn(Math.floor(d.at / 86400000)), to) < 13);
  /** @type {import("./shared.js").ShareScope[]} */
  const cites = ["corps"];
  /** @param {number} next @param {string} why @param {string} reason */
  const add = (next, why, reason) => {
    const n = Math.abs(next - cur);
    out.proposal = {
      kind: "calories", title: `${next > cur ? "+" : "−"}${num(n, 0)} kcal par jour`, why, rule: "Calories : seulement avec ton accord.",
      data: { from: cur, to: next, protein: base.protein, floorKcal: floor, week: o.week, before: coachTargetsOf(client), goal, reason, cites },
    };
  };
  let real = cur; // d'où part une baisse : la cible, ou ce qui est vraiment mangé (`lower`)
  const step = (/** @type {number} */ next) => `${real < cur && next < cur ? "à partir de cette moyenne, " : ""}${num(cur, 0)} → ${num(next, 0)} kcal par jour`;
  const fast = rapidLoss(days, to);
  if (fast) {
    if (!recent.some(d => d.data && d.data.to > d.data.from)) {
      add(cur + STEP, `Perte rapide : −${num(fast.rate * 100, 1)} % par semaine sur 3 semaines (${fmtKg(fast.from)} → ${fmtKg(fast.to)}). Au-delà de 1 %, on ralentit : ${step(cur + STEP)}.`, "perte");
    }
    return out;
  }
  const tr = weightTrend(days, to);
  if (recent.length || !tr) return out;
  const kgs = `${fmtKg(roundTo(tr.from, 1))} → ${fmtKg(roundTo(tr.to, 1))}`;
  const shared = coachSees(client, "nutrition");
  const eaten = shared ? intakeOf(days, o.from, to) : null, before = shared ? intakeOf(days, kn(dn(o.from) - 7), kn(dn(o.from) - 1)) : null;
  // Repas notés au moins 5 jours sur la semaine : on sait ce que l'élève mange. Bien sous la cible, baisser n'a pas de sens.
  const known = !!eaten && eaten.days >= 5, under = known && eaten.kcalAvg < 0.85 * cur;
  // Bien au-dessus : baisser un chiffre qui n'est pas suivi ne change rien. D'abord retrouver la cible.
  const over = known && eaten.kcalAvg > cur + STEP;
  const overNote = (/** @type {string} */ lead) => `${lead} mais apport noté au-dessus de la cible (${num(eaten ? eaten.kcalAvg : 0, 0)} / ${num(cur, 0)} kcal) : d'abord retrouver la cible avec ${first}, avant de la baisser.`;
  // « Autour de la cible » deux semaines de suite : la question de l'assiduité aux repas a sa réponse.
  const near = (/** @type {{days:number, kcalAvg:number}|null} */ x) => !!x && x.days >= 5 && x.kcalAvg >= 0.85 * cur && x.kcalAvg <= 1.15 * cur;
  const followed = near(eaten) && near(before);
  const mealsWord = !shared ? `${first} ne partage pas ses repas` : eaten && eaten.days ? `repas notés ${eaten.days} ${eaten.days > 1 ? "jours" : "jour"} sur 7 cette semaine` : "aucun repas noté cette semaine";
  const never = `jamais sous ${num(floor, 0)} kcal (métabolisme de base estimé)`;
  const lower = (/** @type {number} */ by, /** @type {(next:number) => string} */ why, /** @type {string} */ reason, /** @type {string} */ stuck) => {
    if (calm) return; // la phrase « pourquoi » est dans `out.care`
    // On baisse ce qui est mangé, pas seulement le chiffre écrit : 2 330 kcal en moyenne pour une cible de 2 500,
    // « −150 » donnerait 2 350, plus que maintenant. On part alors de cette moyenne, sans dépasser 300 kcal d'un coup.
    if (known && eaten && eaten.kcalAvg < cur - 50) real = Math.max(eaten.kcalAvg, cur - STEP);
    const next = Math.max(floor, real < cur ? Math.round((real - by) / 10) * 10 : cur - by);
    if (cur - next >= 50) add(next, why(next), reason);
    else out.notes.push(`${stuck} la cible est déjà au plancher (${num(floor, 0)} kcal) : pas de baisse proposée.`);
  };
  // Le tour de taille dit ce que la balance ne dit pas : s'il baisse, manger moins n'a pas de raison ; sinon, il se dit avec le poids.
  const waist = loss ? waistShift(days, o.today || to) : null, slimmer = !!waist && waist.diff <= -WAIST_DOWN;
  const tape = waist ? `tour de taille ${cmDiff(waist.diff)} depuis le ${dateIn(waist.since, to)}` : "", taped = tape ? `, ${tape},` : "";
  const heldNote = (/** @type {string} */ lead) => { if (!calm) out.notes.push(`${lead} mais ${tape} : ça avance, pas de baisse de calories.`); };
  // « Stable » avant une baisse : aucune des deux semaines ne montre encore une perte (elle a peut-être seulement ralenti).
  // Avant une hausse, l'inverse : aucune ne montre une prise.
  if (loss) {
    if (tr.kind === "stable" && tr.last > -STABLE && tr.before > -STABLE && o.trained) {
      if (under && eaten) out.notes.push(`Apport noté bien sous la cible (${num(eaten.kcalAvg, 0)} / ${num(cur, 0)} kcal) : vérifier avec ${first} avant de baisser.`);
      else if (slimmer) heldNote(`Poids stable depuis 2 semaines (${kgs}),`);
      else if (over) { if (!calm) out.notes.push(overNote(`Poids stable depuis 2 semaines (${kgs}),`)); }
      else {
        if (known) cites.push("nutrition");
        lower(STEP, next => `Poids stable depuis 2 semaines (${kgs})${taped} avec une bonne assiduité${known && eaten ? ` et des repas notés ${eaten.days} jours sur 7 (${num(eaten.kcalAvg, 0)} kcal en moyenne)` : ""}. Proposition : ${step(next)}, ${never}.`, "stable", "Poids stable, mais");
      }
    } else if (tr.kind === "hausse") {
      if (slimmer) heldNote(`Poids en hausse depuis 2 semaines (${kgs}),`);
      else if (over) { if (!calm) out.notes.push(overNote(`Poids en hausse depuis 2 semaines (${kgs}),`)); }
      else if (followed && eaten) {
        cites.push("nutrition");
        lower(STEP, next => `Poids en hausse depuis 2 semaines (${kgs})${taped || ","} avec des repas notés ${eaten.days} jours sur 7 autour de la cible (${num(eaten.kcalAvg, 0)} kcal en moyenne). Proposition : ${step(next)}, ${never}.`, "hausse", "Poids en hausse, mais");
      } else if (!calm) out.notes.push(`Poids en hausse depuis 2 semaines (${kgs}). Avant de toucher aux calories, demande à ${first} comment se passent ses repas (${mealsWord}).`);
    }
  } else if (muscle) {
    if (tr.kind === "baisse") add(cur + STEP, `Poids en baisse depuis 2 semaines (${kgs}) : il manque de l'énergie pour prendre du muscle. Proposition : ${step(cur + STEP)}.`, "baisse");
    else if (tr.kind === "stable" && tr.last < STABLE && tr.before < STABLE && o.trained) add(cur + STEP, `Poids stable depuis 2 semaines (${kgs}) : un peu plus d'énergie pour la prise de muscle, ${step(cur + STEP)}.`, "stable");
    else if (tr.kind === "hausse" && tr.last > QUICK && tr.before > QUICK) {
      const pace = `+${num(tr.last * 100, 1)} % la dernière semaine`;
      if (over) { if (!care) out.notes.push(overNote(`Prise rapide (${pace}),`)); }
      else if (followed) { cites.push("nutrition"); lower(100, next => `Prise rapide (${pace}), avec des repas notés autour de la cible : on ralentit un peu, ${step(next)}.`, "prise", "Prise rapide, mais"); }
      else if (!care) out.notes.push(`Prise rapide (${pace}). Avant de toucher aux calories, demande à ${first} comment se passent ses repas (${mealsWord}).`);
    }
  } else if ((goal === "force" || goal === "performance" || goal === "course") && tr.kind === "baisse" && tr.rate <= -QUICK) {
    add(cur + STEP, `Poids en baisse depuis 2 semaines (${kgs}) : un peu plus d'énergie pour tenir les séances, ${step(cur + STEP)}.`, "baisse");
  }
  return out;
}

/** Raison d'une proposition de calories (`data.reason` ; avant ce champ, les premiers mots de sa phrase). @param {Decision} d */
function reasonOf(d) {
  const r = d.data && d.data.reason;
  if (typeof r === "string") return r;
  const w = String(d.why || "");
  return /^Perte rapide/.test(w) ? "perte" : /^Prise rapide/.test(w) ? "prise" : /en hausse/.test(w) ? "hausse" : /en baisse/.test(w) ? "baisse" : "stable";
}

/**
 * Une stratégie que le coach a validée, telle que l'élève la lit (« Ce qui a bougé »). `d.why` parle au coach : « Proposition : 2 500 → 2 350 kcal
 * par jour, jamais sous 1 810 kcal (métabolisme de base estimé) », « RPE 8,5 ». Poids caché (`hideWeight`) : aucun mot dessus.
 * @param {Decision} d @param {Client|null|undefined} c @returns {string}
 */
export function studentWhy(d, c) {
  const why = String(d.why || ""), data = d.data || {};
  if (d.family !== "strategie") return why;
  if (d.kind !== "calories" || !isNum(data.from) || !isNum(data.to)) {
    return why.replace(/ \(RPE ([\d,]+)\)/g, c && c.level === "essentiel" ? "" : " (effort $1 sur 10)").replace("charges −10 %", "des charges 10 % plus légères")
      .replace(/ : on peut ajouter un peu de volume \((.+)\)\.$/, ". Une série de plus\u00a0: $1.");
  }
  const reason = reasonOf(d), down = data.to < data.from, hide = hidesWeight(c), muscle = (data.goal || (c && c.goal && c.goal.type)) === "prise_de_muscle";
  const move = `Ta cible passe de ${num(data.from, 0)} à ${num(data.to, 0)} kcal par jour.`;
  const so = down ? (reason === "prise" ? "on ralentit doucement" : "un petit ajustement suffit") : reason === "perte" ? "on remonte un peu, pour garder ton énergie et tes muscles"
    : muscle ? "un peu plus d'énergie, pour prendre du muscle" : "un peu plus d'énergie, pour tenir tes séances";
  const seen = reason === "perte" ? "Tu perds du poids vite en ce moment" : reason === "prise" ? "Ton poids monte un peu vite" : reason === "hausse" ? "Ton poids remonte depuis deux semaines"
    : reason === "baisse" ? "Ton poids baisse depuis deux semaines" : muscle ? "Ton poids ne monte pas encore" : "Ton poids ne bouge plus depuis deux semaines";
  const said = hide ? (down ? "Un petit ajustement, pour continuer d'avancer" : so[0].toUpperCase() + so.slice(1)) : `${seen}\u00a0: ${so}`;
  return `${move} ${said}.${down ? " Jamais sous ce que ton corps dépense au repos." : ""}`;
}

/** @param {World} w @param {Client} whole @param {Decision} d @param {string} today @param {number} now */
function caloriesTrue(w, whole, d, today, now) {
  const c = coachClient(whole), data = d.data || {};
  if (!isNum(data.from) || !isNum(data.to) || !chiffre(c)) return false;
  if (data.goal && data.goal !== (c.goal && c.goal.type)) return false;
  const days = coachDays(c, daysOf(w, c.id)), down = data.to < data.from, reason = reasonOf(d);
  const care = careOf(c, days, today);
  if ((care && (care.none || down)) || (down && foodTalk(w, c, now))) return false;
  const base = baseTargets(c, days, today, { program: programFor(w, c.id) });
  if (!base || Math.abs(base.kcal - data.from) > TARGET_SLACK) return false;
  const fast = !!rapidLoss(days, today);
  if (fast) return reason === "perte";
  if (reason === "perte") return false;
  const last = lastWeighIn(days, today);
  if (last && gap(last.date, today) > WEIGH_STALE) return false;
  // Le tour de taille a baissé depuis : ce n'est plus un plateau.
  if (down && data.goal === "perte_de_poids" && (reason === "stable" || reason === "hausse") && (waistShift(days, today) || { diff: 0 }).diff <= -WAIST_DOWN) return false;
  const tr = weightTrend(days, today, reason === "stable" ? STABLE_KEEP : STABLE);
  if (!tr) return true; // pas assez de pesées ces jours-ci : le prochain bilan refera le calcul
  if (reason === "stable") return tr.kind === "stable" || tr.kind === "variable";
  if (reason === "hausse") return tr.rate > STABLE / 2;
  if (reason === "baisse") return tr.rate < -STABLE / 2;
  return tr.last > STABLE; // prise rapide
}

/* ================= Semaine allégée ================= */

/**
 * Semaines d'affilée vraiment entraînées avant la semaine `target` (son lundi) : au moins la moitié des séances prévues,
 * faites (VE-13). Une semaine d'absence, de maladie ou de pause arrête le compte : le corps a déjà récupéré. La semaine
 * en cours compte, sauf si l'élève n'y a encore rien fait de ce qui était prévu. `max` : on s'arrête là (assez pour décider).
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {string} target @param {string} today @param {number} [max]
 */
export function trainedWeeks(client, program, days, target, today, max = 52) {
  if (!client.since || !isKey(client.since)) return 0;
  const t = dn(today), start = dn(client.since), offs = pausesOf(client, days, today);
  let n = 0;
  for (let w = dn(target) - 7; w + 6 >= start && n < max; w -= 7) {
    const live = w + 6 >= t;
    let sick = 0, off = 0;
    for (let d = w; d <= Math.min(w + 6, t); d++) { if (excusedBy(days[kn(d)])) sick++; if (offIn(offs, kn(d))) off++; }
    const { planned } = plannedIn(client, program, days, kn(w), kn(live ? Math.max(w, t - 1) : w + 6), today);
    const done = sessionsCounted(days, kn(w), kn(w + 6), today);
    const cut = live ? sick >= 3 || off >= 3 || (planned >= 2 && done === 0) : done < Math.max(1, Math.ceil(planned / 2));
    if (cut) break;
    n++;
  }
  return n;
}

/** L'élève vient-il déjà de se reposer ? Coupure de deux semaines, maladie, ou sept jours sans séance alors qu'il y en avait
 * au programme et qu'il s'entraînait avant. @param {Client} c @param {Program|null} program @param {Record<string, Day>} days @param {string} today */
function rested(c, program, days, today) {
  if (repriseOf(days, today)) return true;
  const t = dn(today);
  let sick = 0;
  for (let d = t - 7; d < t; d++) if (excusedBy(days[kn(d)])) sick++;
  if (sick >= 3) return true;
  const done = (/** @type {number} */ a, /** @type {number} */ b) => sessionsCounted(days, kn(a), kn(b), today);
  return done(t - 7, t - 1) === 0 && done(t - 35, t - 8) > 0 && plannedIn(c, program, days, kn(t - 7), kn(t - 1), today).planned >= 2;
}

/** @param {World} w @param {Client} c @param {Decision} d @param {string} today */
function deloadTrue(w, c, d, today) {
  const week = d.data && d.data.week;
  if (!isKey(week) || gap(week, today) > 6 || rulesOf(w, c.id).deload.mode === "jamais") return false;
  const days = daysOf(w, c.id);
  return !clearanceWait(c, days) && !rested(c, programFor(w, c.id), days, today);
}

/* ================= Volume ================= */

/** Douleur au seuil du coach (ou forte) entre deux jours, ou douleur qui dure ? @param {Record<string, Day>} days @param {string} from @param {string} today @param {CoachRules} R */
function hurts(days, from, today, R) {
  for (let d = dn(from); d <= dn(today); d++) {
    if (painListOf(days[kn(d)] && days[kn(d)].readiness).some(p => isSignal(p, R.painThreshold))) return true;
  }
  return !!longPain(days, today);
}

/** Séances douces en ce moment, ou depuis `from` (marche et mobilité) : « facile » ne dit alors rien d'une série de plus (ELV-06).
 * @param {Client} c @param {Record<string, Day>} days @param {string} from @param {string} to */
function gentle(c, days, from, to) {
  if (noRaise(c, days)) return true;
  for (let d = dn(from); d <= dn(to); d++) if (logsOf(days[kn(d)]).some(l => l.mode === "legere")) return true;
  return false;
}

/**
 * Proposition « +1 série » (Complet et Expert) : trois semaines complètes, séances jugées faciles, bonne forme, et rien
 * qui dise le contraire (douleur, feu vert attendu, grossesse, séances douces, reprise après une coupure).
 * @param {Client} client @param {Program|null} program @param {Record<string, Day>} days @param {Metrics} m chiffres de la semaine
 * @param {{ week:string, to:string, today:string, rules:CoachRules, decisions:Decision[] }} o @returns {Proposal|null}
 */
export function volumeProposal(client, program, days, m, o) {
  const lvl = client.level || "essentiel", { week, to, today } = o;
  if ((lvl !== "complet" && lvl !== "expert") || !program || m.planned < 2 || m.adherence < 1) return null;
  if (!isNum(m.rpeAvg) || m.rpeAvg > 7 || !isNum(m.readinessAvg) || m.readinessAvg < 2.3) return null;
  if (o.decisions.some(d => d.kind === "volume" && d.status !== "proposee" && gap(kn(Math.floor(d.at / 86400000)), to) < 28)) return null;
  if (hurts(days, kn(dn(week) - 14), to, o.rules) || gentle(client, days, kn(dn(week) - 14), to) || repriseOf(days, to)) return null;
  for (const back of [7, 14]) {
    const p = metrics(client, days, kn(dn(week) - back), kn(dn(week) - back + 6), { program, today, viewer: "coach" });
    if (p.planned < 2 || p.adherence < 1) return null;
  }
  const items = [];
  for (const s of program.sessions || []) {
    const b = (s.blocks || []).find(x => x && x.type === "series" && Array.isArray(x.items) && x.items.length);
    const it = b && b.items[0];
    if (it && isNum(it.sets) && it.sets < 5) items.push({ sessionId: s.id, itemId: it.id, name: it.name, from: it.sets, to: it.sets + 1 });
  }
  if (!items.length) return null;
  return {
    kind: "volume", title: `+1 série sur ${items.length > 1 ? `${items.length} exercices principaux` : "l'exercice principal"}`,
    why: `Trois semaines complètes, séances jugées faciles (RPE ${num(m.rpeAvg, 1)}) et bonne forme : on peut ajouter un peu de volume (${joinFr(items.slice(0, 3).map(i => low(i.name)))}).`,
    rule: "Volume : seulement avec ton accord.", data: { programId: program.id, items, week, cites: ["forme"] },
  };
}

/** @param {World} w @param {Client} c @param {Decision} d @param {string} today */
function volumeTrue(w, c, d, today) {
  const data = d.data || {}, p = programFor(w, c.id), days = daysOf(w, c.id), R = normRules(rulesOf(w, c.id));
  if (!p || p.id !== data.programId || !Array.isArray(data.items) || !data.items.length) return false;
  const sets = new Map(arr(p.sessions).flatMap(s => sessionItems(s).map(it => /** @type {[string, number|undefined]} */ ([it.id, it.sets]))));
  if (!data.items.every((/** @type {any} */ i) => i && sets.get(i.itemId) === i.from)) return false;
  const from = isKey(data.week) ? data.week : kn(Math.floor(d.at / 86400000) - 6);
  if (hurts(days, from, today, R) || gentle(c, days, from, today) || rested(c, p, days, today)) return false;
  const yesterday = kn(dn(today) - 1);
  if (from > yesterday) return true;
  if (plannedIn(c, p, days, from, yesterday, today).missed.length) return false;
  for (let k = dn(from); k <= dn(today); k++) if (excusedBy(days[kn(k)])) return false;
  return true;
}

/* ================= Encore vraie ? ================= */

/** Proposition de stratégie sans réponse ? @param {Decision} d */
const isOpen = d => !!d && d.status === "proposee" && d.family === "strategie";

/**
 * Une proposition en attente est-elle encore vraie, à cet instant ? Pas pendant une pause du suivi, ni quand sa raison
 * cite une donnée que l'élève ne partage plus.
 * @param {World} w @param {Decision} d @param {number} now
 */
export function stillTrue(w, d, now) {
  const c = clientOf(w, d.clientId);
  if (c && d.kind === "hausse_charge") return !noRaise(c, daysOf(w, c.id)); // sa séance ne monterait pas la charge
  if (!c || (c.status && c.status !== "actif") || !whyShared(c, d)) return false;
  const today = todayOf(c, now);
  if (d.kind === "calories") return caloriesTrue(w, c, d, today, now);
  if (d.kind === "volume") return volumeTrue(w, c, d, today);
  if (d.kind === "semaine_allegee") return deloadTrue(w, c, d, today);
  return true;
}

/**
 * Retire les propositions qui ne sont plus vraies (d'un élève, ou de tous). Une semaine allégée dont la semaine est passée
 * reste dans son bilan, dite telle quelle (« Semaine passée ») : elle ne s'approuve plus. Rien à retirer : même monde.
 * @param {World} world @param {number} now @param {string} [clientId] @returns {World}
 */
export function pruneProposals(world, now, clientId) {
  const list = arr(world.decisions);
  if (!list.some(isOpen)) return world;
  const keep = (/** @type {Decision} */ d) => {
    if (!isOpen(d) || (clientId && d.clientId !== clientId)) return true;
    const c = d.kind === "semaine_allegee" ? clientOf(world, d.clientId) : null;
    if (c && d.data && isKey(d.data.week) && gap(d.data.week, todayOf(c, now)) > 6) return true;
    return stillTrue(world, d, now);
  };
  const next = list.filter(keep);
  return next.length === list.length ? world : { ...world, decisions: next };
}

/**
 * Avant un nouveau bilan : les propositions de calories et de volume encore ouvertes d'un élève laissent la place au calcul
 * de la semaine (la même avec ses chiffres du jour, une autre, ou aucune). Une seule de chaque, la dernière.
 * @param {World} world @param {string} clientId @returns {World}
 */
export function supersede(world, clientId) {
  const old = (/** @type {Decision} */ d) => isOpen(d) && d.clientId === clientId && (d.kind === "calories" || d.kind === "volume");
  return arr(world.decisions).some(old) ? { ...world, decisions: world.decisions.filter(d => !old(d)) } : world;
}
