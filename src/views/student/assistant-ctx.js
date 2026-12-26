// @ts-check
/**
 * Contexte d'une question à l'assistant (src/ai/README.md §2) : prénoms, niveau, objectif, plan du jour en une
 * phrase, au plus 10 faits courts des 7 derniers jours (séances faites ou manquées, effort ressenti).
 * JAMAIS : nom de famille, âge, santé, douleurs, cycle, poids, repas, notes du coach, paiements, identifiants.
 * `fiche` (`sheetFor`) : la réponse toute prête la plus proche, pour que l'IA cite les vrais écrans ; tue dès qu'elle dirait l'un de ces sujets.
 * Pur (l'instant arrive en argument).
 */
import * as E from "../../engine/index.js";
import { setAssistant } from "../../lib/store.js";
import { addDays, diffDays, weekday, dayName, fmtLong } from "../../lib/dates.js";
import { num } from "../../lib/format.js";
import { coachOnDevice } from "../../engine/reach.js";
import { coachLater, coachUnreached } from "./coach-reach.js";
import { isLinked } from "../../lib/link.js";
import { accountMail } from "../../sync/state.js";
import { moveWay } from "./move-entry.js";
import { canPickHabits } from "./my-habits.js";
import { weighPlace } from "./today-parts.js";
import { avoidZones, lightWords } from "./session-plan.js";
import { helpLink, callIn } from "../../ai/health-read.js";
import { EXERCISES, getExercise } from "../../domain/exercises.js";
import { talkPending } from "../../domain/health.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {{ firstName:string, coachFirstName:string, level:'essentiel'|'complet'|'expert', goal:string, planToday:string, recent:string[], fiche?:string }} QuestionCtx */

/** @param {unknown} v @returns {v is number} */
const isNum = v => typeof v === "number" && Number.isFinite(v);
/** « Développé couché » → « développé couché ». @param {string} s */
const low = s => (s && /^[A-ZÀ-Ý][a-zà-ÿ]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s || "");

/**
 * Jour relatif court pour un fait récent : « aujourd'hui », « hier », « mardi ».
 * @param {string} key @param {string} today
 */
export function recentDay(key, today) {
  const n = diffDays(key, today);
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "hier";
  return dayName(weekday(key));
}

/**
 * Plan du jour en une phrase : « Haut A : développé couché 4 × 6, rowing barre 4 × 8 » ou « Repos ».
 * @param {any} plan  TodayPlan du moteur
 */
export function planSentence(plan) {
  const light = plan && plan.mode === "legere" && plan.kind !== "repos" ? `séance légère, ${low(lightWords(plan))}, sans charge` : "";
  if (!plan || plan.kind === "repos" || !Array.isArray(plan.items) || (!plan.items.length && !light)) return "Repos";
  const name = String(plan.name || "Séance du jour");
  if (plan.kind === "faite") return `${name} : séance déjà faite aujourd'hui`;
  const parts = [];
  for (const it of plan.items.slice(0, 10)) {
    const sets = Array.isArray(it.sets) ? it.sets : [];
    const n = sets.length;
    const first = sets[0] || {};
    const t = it.target || {};
    let vol = "";
    if (isNum(t.sec) || isNum(first.sec)) vol = `${n ? `${n} × ` : ""}${num(isNum(t.sec) ? t.sec : first.sec, 0)} s`;
    else if (isNum(t.m) || isNum(first.m)) vol = `${n ? `${n} × ` : ""}${num(isNum(t.m) ? t.m : first.m, 0)} m`;
    else if (isNum(t.reps) || isNum(first.reps)) vol = `${n ? `${n} × ` : ""}${num(isNum(t.reps) ? t.reps : first.reps, 0)}`;
    const kg = isNum(t.kg) && t.kg > 0 ? ` à ${num(t.kg, 2)} kg` : "";
    parts.push(`${low(String(it.name || ""))}${vol ? ` ${vol}` : ""}${kg}`.trim());
  }
  // Version courte du jour (CB-13, EQ-07) : l'assistant sait pourquoi la séance est courte, et combien elle dure.
  const tag = light ? ` (${light})` : plan.discovery ? ` (version courte de ${plan.minutes || 20} min : sa toute première séance ; la séance entière viendra la fois suivante)`
    : plan.short ? ` (version courte de ${plan.minutes || 20} min, choisie faute de temps)`
    : plan.express ? ` (version courte de ${plan.minutes || 20} min : reprise en douceur après une pause)`
    : plan.reprise ? ` (séance de reprise après ${E.breakSaid(plan.reprise)} : une série de moins et des objectifs plus légers cette semaine)` : "";
  const s = `${name}${tag}${parts.length ? ` : ${parts.filter(Boolean).join(", ")}` : ""}`;
  return s.length > 580 ? `${s.slice(0, 577)}…` : s;
}

/**
 * @param {World} w @param {string} clientId @param {number} now
 * @returns {QuestionCtx|null}
 */
export function questionCtx(w, clientId, now) {
  const c = E.clientOf(w, clientId);
  if (!c) return null;
  const today = E.todayOf(c, now);
  const days = E.daysOf(w, clientId) || {};
  const from = addDays(today, -7);
  /** @type {{ date:string, text:string }[]} */
  const facts = [];
  for (const s of E.sessionList(days, 40)) {
    if (!s || s.date < from || s.date > today || !s.log) continue;
    const st = s.log.status;
    // Arrêtée avant la fin avec des séries : elle a été faite (VE-13), et l'assistant sait qu'elle s'est arrêtée.
    if (st !== "faite" && st !== "en_cours" && !E.countsForAgenda(s.log)) continue;
    // L'effort tel que l'élève l'a dit (EN-05) : le mot en Essentiel, le chiffre ailleurs.
    const effort = st !== "faite" || !isNum(s.log.rpe) ? "" : c.level === "essentiel" ? `, effort ressenti : ${E.effortWordLow(s.log.rpe)}` : `, effort ${s.log.rpe}/10`;
    const what = /^séance\b/i.test(String(s.name || "")) ? s.name : `séance ${s.name}`;
    facts.push({ date: s.date, text: `${recentDay(s.date, today)} : ${what} ${st === "faite" ? "faite" : st === "en_cours" ? "commencée" : "faite en partie, arrêtée avant la fin"}${effort}` });
  }
  const program = E.programFor(w, clientId);
  if (program) {
    const m = E.metrics(c, days, from, addDays(today, -1), { program, today, viewer: "eleve", begun: true });
    for (const d of Array.isArray(m.missed) ? m.missed : []) facts.push({ date: d, text: `${recentDay(d, today)} : séance prévue, pas faite` });
  }
  facts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return {
    firstName: String(c.firstName || "").trim(),
    coachFirstName: w.coach ? String(w.coach.firstName || "").trim() : "",
    level: c.level === "essentiel" || c.level === "expert" ? c.level : "complet",
    goal: c.goal && typeof c.goal.label === "string" ? c.goal.label : "",
    planToday: planSentence(E.todayFor(w, clientId, now)),
    recent: facts.slice(0, 10).map(f => f.text),
  };
}

/**
 * @typedef {{ name: string, exerciseId?: string, restSec?: number, alternatives?: string[] }} LocalPlanItem
 * @typedef {QuestionCtx & { plan: { kind: string, name: string, items: LocalPlanItem[] }|null, program?: LocalPlanItem[],
 *   missed: 'decaler'|'sauter'|'rattraper_weekend', schedule?: 'fixe'|'souple', equipment?: string[], avoid?: string[], ban?: string[],
 *   coachUnreached?: boolean, coachLater?: boolean, noAI?: boolean, sex?: string, age?: number, today?: string, born?: 'attend'|'vu' } & import("../../ai/faq.js").FaqCtx} LocalCtx
 */

/** Ce que la réponse automatique lit d'un exercice prévu. @param {any[]} list @returns {LocalPlanItem[]} */
function localItems(list) {
  /** @type {LocalPlanItem[]} */
  const items = [];
  for (const it of list) {
    if (!it || typeof it.name !== "string") continue;
    /** @type {LocalPlanItem} */
    const x = { name: it.name };
    if (typeof it.exerciseId === "string") x.exerciseId = it.exerciseId;
    if (isNum(it.restSec)) x.restSec = it.restSec;
    // « Léa a prévu… » : seulement ce que son coach a choisi lui-même ; le reste vient de la bibliothèque (RC1-08).
    if (Array.isArray(it.alternatives)) x.alternatives = it.alternatives.filter((/** @type {unknown} */ a) => typeof a === "string" && E.coachPicked(it, a));
    items.push(x);
  }
  return items;
}

/** Au-delà de deux semaines : « le 4 janvier » ; sinon les mots des écrans (« demain », « jeudi »). @param {string} date @param {string} today */
const aheadWord = (date, today) => (diffDays(today, date) >= 13 ? `le ${fmtLong(date).replace(/^\S+ /, "")}` : E.dayWord(date, today));
/**
 * Ce que disent les réponses toutes prêtes (src/ai/faq.js) de sa journée, de ses réglages et de ce que son coach voit. Reste sur le téléphone.
 * @param {World} w @param {import("../../lib/types.js").Client} c @param {any} plan @param {number} now @returns {import("../../ai/faq.js").FaqCtx}
 */
function lifeCtx(w, c, plan, now) {
  const today = E.todayOf(c, now), days = E.daysOf(w, c.id) || {}, program = E.programFor(w, c.id), sc = program ? E.scheduleOf(program) : null;
  const at = plan && plan.agenda ? plan.agenda.today : null, care = E.careOf(c, days, today), n = plan && plan.nutrition, seen = c.consent || /** @type {any} */ ({});
  /** @type {import("../../ai/faq.js").FaqCtx} */
  const x = {
    day: !program || !program.sessions.length ? "aucun" : at && at.paused ? "pause" : at && (at.alert || at.painStop) ? "arret" : plan && plan.sick ? "malade" : plan ? plan.kind : "repos",
    seen: { forme: seen.forme === true, corps: seen.corps === true, nutrition: seen.nutrition === true, photos: seen.photos === true },
    weigh: weighPlace(c, days, today, !w.coach), cycle: c.sex !== "M" || !!(c.cycle && c.cycle.enabled),
    canHabits: canPickHabits(w), hasHabits: E.habitsOf(c).length > 0, raise: E.rulesOf(w, c.id).autoProgression ? "auto" : "coach",
    ahead: program ? E.agendaFor(w, c.id, now).days.filter(d => d.date >= today && d.kind === "seance" && !d.optional && !d.inProgress && (d.status === "prevue" || d.status === "aujourdhui")).slice(0, 8).map(d => {
      const way = moveWay(w, c, d.date, now, !!w.coach);
      return { word: aheadWord(d.date, today), name: d.name || "Séance", ...(way ? { move: way.kind, inPerson: way.inPerson } : {}) };
    }) : [],
  };
  if (care) x.care = care.kind;
  if (E.isMother(c) === "ne") x.newborn = true;
  if (plan && plan.kind === "seance" && isNum(plan.minutes)) x.minutes = plan.minutes;
  // « J'ai que 20 minutes » : la version courte d'aujourd'hui, avec sa durée ; sinon, le bouton existe-t-il pour ses autres séances ?
  const brief = E.shortVersion(w, c.id, now);
  if (brief) x.brief = brief.minutes;
  if (brief || E.hasShort(w, c.id)) x.canShort = true;
  if (plan && plan.log && plan.log.status === "en_cours") x.going = true;
  // « Pourquoi ma séance a changé ? » : la raison que l'accueil affiche (mode adapté, version courte, séance décalée).
  const why = !plan || plan.kind !== "seance" ? "" : plan.mode !== "normale" ? plan.modeWhy : /^Séance du jour/.test(plan.why) ? "" : plan.why;
  if (why) x.why = why;
  if (sc) x.perWeek = sc.mode === "fixe" && Array.isArray(sc.days) ? new Set(sc.days).size : sc.perWeek;
  if (n) x.food = { mode: n.mode, ...(n.target ? { ...(isNum(n.target.kcal) ? { kcal: n.target.kcal } : {}), ...(isNum(n.target.protein) ? { protein: n.target.protein } : {}), byCoach: n.target.byCoach === true && !n.target.mine } : {}), ...foodNow(w, c, n) };
  if (w.coach && typeof w.coach.replyDelay === "string") x.reply = w.coach.replyDelay;
  if (w.coach && coachOnDevice(w)) x.shared = true;
  if (w.coach && isLinked(w.ns)) { x.linked = true; if (accountMail()) x.secured = true; }
  if (E.hidesWeight(c)) x.hidden = true;
  // Une pesée à corriger : celle du jour se change sur sa carte, une plus ancienne (sept jours au plus) dans Progrès.
  const weigh = E.lastWeighIn(days, today);
  x.weighed = !weigh ? "" : weigh.date === today ? "jour" : weigh.date >= addDays(today, -7) ? "avant" : "";
  return x;
}

/** « Il me reste combien ? », « où est mon plan de repas ? » : sa journée, telle que l'onglet Nutrition l'affiche. @param {World} w @param {any} c @param {any} n */
function foodNow(w, c, n) {
  const plan = E.planOf(c), macros = n.mode === "macros" && !!n.target;
  return { ...(plan ? { plan: /** @type {'coach'|'moi'} */ (plan.by === "coach" ? "coach" : "moi") } : {}), ...(n.mode !== "habitudes" ? { eaten: Math.round(n.eaten.kcal), meals: n.list.length } : {}),
    ...(macros ? { left: Math.max(0, Math.round(n.left.kcal / 10) * 10), leftProtein: Math.max(0, Math.round(n.left.protein)), over: n.over > 0 || n.left.kcal <= 0 } : {}) };
}

/**
 * Contexte de la réponse automatique, calculée sur le téléphone : celui de la question, plus le plan du jour
 * (exercices, repos, alternatives prévues), les exercices du reste de son programme, la règle de séance ratée, le rythme du programme et le matériel.
 * JAMAIS envoyé à l'IA (vie privée) : seulement pour `localAnswer`.
 * @param {World} w @param {string} clientId @param {number} now @returns {LocalCtx|null}
 */
export function localCtx(w, clientId, now) {
  const base = questionCtx(w, clientId, now);
  const c = E.clientOf(w, clientId);
  if (!base || !c) return null;
  const plan = /** @type {any} */ (E.todayFor(w, clientId, now));
  const items = localItems(plan && Array.isArray(plan.items) ? plan.items.slice(0, 30) : []);
  const program = E.programFor(w, clientId);
  const mode = program && program.schedule ? program.schedule.mode : undefined;
  /** @type {LocalCtx} */
  const ctx = {
    ...base,
    plan: plan ? { kind: String(plan.kind || ""), name: String(plan.name || ""), items } : null,
    missed: E.rulesOf(w, clientId).missed, // en solo aussi : la règle par défaut s'applique
    ...(w.coach && E.rulesOf(w).assistant === "aide" ? { noAI: true } : {}), // ce coach s'en tient aux réponses écrites
  };
  // « Je peux remplacer le squat ? » un jour sans squat : le sien, avec les alternatives du coach, pas celui de la bibliothèque.
  if (program) ctx.program = localItems(program.sessions.flatMap(s => s.blocks.flatMap(b => b.items)).slice(0, 120));
  if (mode === "fixe" || mode === "souple") ctx.schedule = mode;
  if (Array.isArray(c.equipment)) ctx.equipment = c.equipment.filter(x => typeof x === "string");
  // Zones à épargner aujourd'hui : aucun remplacement proposé n'en sollicite une (VE-03).
  const avoid = plan ? avoidZones(c, plan) : [];
  if (avoid.length) ctx.avoid = avoid;
  // Grossesse, séance douce (ELV-06) : ce que « Remplacer » n'y propose pas non plus.
  const { ban, lead } = E.guardFor(c, plan), kept = new Set(lead ? items.flatMap(x => x.alternatives || []) : []);
  if (ban) ctx.ban = EXERCISES.filter(e => ban(e) && !kept.has(e.id)).map(e => e.id);
  // Téléphone d'un élève invité (EQ-15) : la réponse automatique ne dit jamais que le coach est au courant.
  if (coachUnreached(w)) ctx.coachUnreached = true;
  if (coachLater(w)) ctx.coachLater = true; // sans réseau : pas encore (EL1-03)
  // Grossesse, accouchement récent (E5-05) : de quoi lire « on attend un bébé », et ce que ses séances en font déjà.
  ctx.today = E.todayOf(c, now);
  const who = E.helpWho(c, ctx.today);
  if (who.sex) ctx.sex = who.sex;
  if (typeof who.age === "number") ctx.age = who.age; // le bon numéro d'aide : le 119 avant 21 ans
  if (E.pregnancyCare(c)) ctx.born = talkPending(c.health).includes("grossesse") ? "attend" : "vu";
  return { ...ctx, ...lifeCtx(w, c, plan, now) };
}

/** Ce qu'une fiche ne doit pas porter jusqu'à l'IA : une cible, un poids. */
const PRIVATE_SHEET = /\bkcal\b|\bg de protéines\b|\d ?(?:kg|kilos?)\b/i;
/**
 * La réponse toute prête la plus proche, à joindre à la question envoyée à l'IA : elle connaît les écrans et les boutons, l'IA non.
 * "" quand elle parle de santé, ou quand une raison de prudence, une séance adaptée ou un jour de maladie la colorent : l'IA n'a pas à le savoir.
 * @param {any} f réponse de `localAnswer` @param {LocalCtx|null} c @returns {string}
 */
export function sheetFor(f, c) {
  if (!f || !c || !f.known || f.care || f.health || f.pain || f.alert || f.other || f.danger) return "";
  if (c.care || c.born || c.why || c.day === "malade" || c.day === "arret" || (c.avoid && c.avoid.length)) return "";
  const text = String(f.reply || "").replace(/\s+/g, " ").trim();
  return !text || PRIVATE_SHEET.test(text) ? "" : text.slice(0, 880);
}

/**
 * Les écrans où mène le bouton d'une réponse toute prête (`go`). `path` : sous l'espace de l'élève ; `tel` : un numéro à appeler ;
 * `label` : reçoit le prénom du coach ("" en solo) ; `coached`, `solo` : seulement pour cet espace.
 * `kind` : un appel urgent, en rouge.
 * @type {Record<string, { path?: string, tel?: string, icon: string, label: string | ((coach: string) => string), kind?: "danger", coached?: true, solo?: true }>}
 */
export const PLACES = {
  aujourdhui: { path: "", icon: "house", label: "Ouvrir Aujourd'hui" },
  pesee: { path: "?voir=pesee", icon: "scale", label: "Noter mon poids" },
  repas: { path: "/nutrition", icon: "utensils", label: "Ouvrir mes repas" },
  journee: { path: "/nutrition/journee", icon: "clipboard-list", label: "Voir ma journée type" },
  idees: { path: "/nutrition/idees", icon: "salad", label: "Voir des idées de repas" },
  suivis: { path: "/nutrition?voir=suivis", icon: "circle-check", label: "Voir mes suivis" },
  reglerepas: { path: "/nutrition/reglages", icon: "sliders-horizontal", label: "Ouvrir ces réglages" },
  forme: { path: "/forme", icon: "battery-medium", label: "Noter ma forme du jour" },
  courte: { path: "/seance/aujourdhui?court=1", icon: "timer", label: "Voir la version courte" },
  dicter: { path: "/dicter", icon: "mic", label: "Dis-moi ce que tu as fait" },
  seances: { path: "/seances", icon: "calendar", label: "Voir mes séances" },
  progres: { path: "/progres", icon: "trending-up", label: "Voir mes progrès" },
  poids: { path: "/progres?voir=poids", icon: "scale", label: "Voir mon poids" },
  cacher: { path: "/moi?voir=cacher", icon: "eye-off", label: "Cacher mon poids" },
  montrer: { path: "/moi?voir=cacher", icon: "eye", label: "Afficher mon poids" },
  mesures: { path: "/progres?mesures=1", icon: "ruler", label: "Noter mes mensurations" },
  photos: { path: "/progres?voir=photos", icon: "camera", label: "Voir mes photos" },
  bilan: { path: "/bilan", icon: "clipboard-list", label: "Voir mon bilan" },
  fil: { path: "/fil", icon: "message-circle", label: coach => `Écrire à ${coach}`, coached: true },
  partage: { path: "/confidentialite", icon: "eye", label: coach => `Voir ce ${E.queNom(coach)} voit`, coached: true },
  cycle: { path: "/cycle", icon: "droplet", label: "Ouvrir Mon cycle" },
  habitudes: { path: "/moi?habitudes=1", icon: "circle-check", label: "Choisir mes habitudes" },
  suivi: { path: "/moi?voir=suivi", icon: "user", label: "Voir mon suivi", coached: true },
  donnees: { path: "/moi?voir=donnees", icon: "download", label: "Voir mes données" },
  compte: { path: "/compte", icon: "lock", label: "Ouvrir Mon compte", coached: true },
  affichage: { path: "/moi?voir=affichage", icon: "eye", label: "Régler l'affichage" },
  installer: { path: "/moi?voir=installer", icon: "smartphone", label: "Voir comment faire" },
  profil: { path: "/moi?voir=profil", icon: "user", label: "Ouvrir mon profil", solo: true },
  programme: { path: "/moi?voir=programme", icon: "clipboard-list", label: "Choisir un programme", solo: true },
  alcool: { tel: "0980980930", icon: "phone", label: "Appeler le 0\u00a0980\u00a0980\u00a0930" },
  police: { tel: "17", icon: "phone", label: "Appeler le 17", kind: "danger" },
};
/**
 * Le bouton d'une réponse, pour cette personne, ou null. @param {unknown} id @param {string} coach prénom, "" en solo
 * @returns {{ path?: string, tel?: string, icon: string, label: string, kind?: "danger" }|null}
 */
export function placeOf(id, coach) {
  const p = typeof id === "string" && Object.prototype.hasOwnProperty.call(PLACES, id) ? PLACES[id] : null;
  if (!p || (p.coached && !coach) || (p.solo && coach)) return null;
  return { ...(p.tel ? { tel: p.tel } : { path: p.path || "" }), icon: p.icon, label: typeof p.label === "function" ? p.label(coach) : p.label, ...(p.kind ? { kind: p.kind } : {}) };
}

/** Question sans rapport : ce que la réponse automatique dit quand elle ne sait pas. */
const UNRELATED = "zzz";

/**
 * La réponse automatique (hors IA) répond-elle vraiment à cette question (K16) ? Non si elle ne fait que s'excuser
 * (même réponse qu'à une question sans rapport), si elle est vide, ou si c'est un message de sécurité. Sert à ne
 * montrer, IA injoignable, que les suggestions qui ont une vraie réponse sur le téléphone.
 * @param {(text: string, ctx: any) => any} answer  `localAnswer` @param {string} q @param {QuestionCtx|null} ctx
 */
export function answersLocally(answer, q, ctx) {
  const c = ctx || {};
  const r = answer(q, c);
  if (!r || r.danger || typeof r.reply !== "string" || !r.reply.trim() || r.generic === true) return false;
  if (r.known === true) return r.unsure !== true;
  const g = answer(UNRELATED, c);
  return !(g && typeof g.reply === "string" && g.reply.trim() === r.reply.trim());
}

/**
 * Ce que la réponse automatique propose en plus de son texte, rangé avec l'échange : noter une gêne (`pain`, avec la
 * zone si elle est dite : bouton « Noter une douleur ») ; prévenir le coach d'un malaise ou d'un accident (`alert`, contrat K1 :
 * bouton « Prévenir … ») ; demander de qui il s'agit (`other` : « ma mère a fait un malaise ») ; la fiche d'un exercice (`how` :
 * bouton « Comment faire ? ») ; le bon écran de l'app (`go`, `PLACES`) ; quelqu'un lui fait du mal (`harm`) : les numéros à appeler. Rien pour un message de sécurité (écran d'arrêt).
 * @param {any} r réponse de `localAnswer` @returns {{ pain?: { zone: string|null }, alert?: string, other?: string, health?: true, how?: string, go?: string, harm?: string[] }}
 */
export function answerExtras(r) {
  /** @type {{ pain?: { zone: string|null }, alert?: string, other?: string, health?: true, how?: string, go?: string, harm?: string[], next?: string[] }} */
  const out = {};
  if (!r || typeof r !== "object" || r.danger) return out;
  if (r.pain && typeof r.pain === "object") {
    const z = r.pain.zone;
    out.pain = { zone: typeof z === "string" && /^[a-z_]{2,24}$/.test(z) ? z : null };
  }
  if (typeof r.alert === "string" && /** @type {readonly string[]} */ (E.ALERT_KINDS).includes(r.alert)) out.alert = r.alert;
  if (typeof r.other === "string" && /** @type {readonly string[]} */ (E.ALERT_KINDS).includes(r.other)) out.other = r.other;
  if (Array.isArray(r.harm)) out.harm = r.harm.filter((/** @type {unknown} */ n) => !!helpLink(n)).slice(0, 4);
  if (r.health === true) out.health = true;
  if (getExercise(r.how)) out.how = r.how;
  if (typeof r.go === "string" && Object.prototype.hasOwnProperty.call(PLACES, r.go)) out.go = r.go;
  if (Array.isArray(r.next)) { const next = r.next.filter((/** @type {unknown} */ q) => typeof q === "string" && q.length > 2 && q.length <= 60).slice(0, 5); if (next.length) out.next = next; }
  return out;
}
/**
 * Le numéro d'aide que cite une réponse (SOS Amitié, Tabac info service…), à toucher ; "" : aucun, ou un bouton l'appelle déjà. Le 3114
 * cité en passant (« il y a un service client ? ») n'en a pas : il attend quelqu'un qui en a besoin.
 * @param {unknown} a la réponse @param {{ harm?: string[], go?: string }} extras @param {boolean} careful réponse de l'IA, ou conduite de santé
 */
export function callFor(a, extras, careful) {
  const p = extras.go ? /** @type {any} */ (PLACES)[extras.go] : null, n = extras.harm || (p && p.tel) ? "" : callIn(a);
  return n === "3114" && !careful ? "" : n;
}

/**
 * Prévenir le coach du malaise décrit dans une question (K1) : l'alerte (séance en cours arrêtée, événement dans le
 * fil, carte Sécurité chez le coach), puis l'heure de l'envoi sur l'échange. En solo, personne à prévenir, mais l'alerte compte
 * autant : repos aujourd'hui, séances douces jusqu'à l'avis d'un médecin (RE-05). Même monde si ce n'est pas possible (rien
 * à signaler, déjà fait).
 * @param {World} w @param {string} clientId @param {any} turn échange de l'assistant (`alert`, `alertAt`) @param {number} now
 * @returns {World}
 */
export function alertWorld(w, clientId, turn, now) {
  if (!turn || typeof turn.id !== "string" || typeof turn.alert !== "string" || typeof turn.alertAt === "number") return w;
  const n = E.reportAlert(w, { clientId, kind: turn.alert, note: typeof turn.q === "string" ? turn.q : "", source: "texte" }, now); // levée par des mots : elle se retire comme dans le fil
  return n === w ? w : setAssistant(n, clientId, turn.id, /** @type {any} */ ({ alertAt: now }));
}
