// @ts-check
/**
 * Monde de démo : un coach fictif et 18 élèves qui vivent jusqu'à 12 semaines, jour après jour, en passant par les
 * vraies commandes du moteur (forme du jour, séances série par série, repas, poids, cycle, messages, bilans,
 * paiements). Les décisions, records, bilans et cartes naissent du moteur, pas d'une liste écrite à la main.
 * Déterministe : même graine et même `now` → même monde (aucune horloge, aucun hasard hors du générateur à graine).
 * Les jours sont relatifs à `now` : la même histoire se rejoue chaque jour, décalée.
 */
import { rng, hash } from "../lib/rng.js";
import { clean } from "../lib/format.js";
import { cleanPhone, fictionalPhone } from "../lib/phone.js";
import { DEFAULT_ACCENT } from "../config.js";
import { getTemplate } from "../domain/templates.js";
import { cloneForClient } from "../domain/program.js";
import { getExercise } from "../domain/exercises.js";
import { HEALTH_IDS } from "../domain/health.js";
import { MEASURES } from "../domain/measures.js";
import * as C from "../engine/commands.js";
import { logMeasures } from "../engine/hier.js";
import { syncAgendaDecisions } from "../engine/decisions.js";
import { sharedPlan } from "../engine/session.js";
import { agenda } from "../engine/agenda.js";
import { queue, draftFor } from "../engine/queue.js";
import { dueOf, currentCheckin } from "../engine/checkin.js";
import { targetFor, nutritionModeOf } from "../engine/nutrition.js";
import { eatPlanned, fitPlan, setMealPlan, skipPlanned } from "../engine/meal-plan.js";
import { foodsOfIdea } from "../engine/meal-fit.js";
import { foodId, pieceOf, resize, sumFoods } from "../engine/food.js";
import { addTracker, setTrack } from "../engine/trackers.js";
import {
  DEFAULT_RULES, DEFAULT_TZ, isNum, clamp, at, dn, kn, wdn, shift, validTz, normRules, programFor, daysOf, rulesOf,
  logsOf, setsOf, countsForAgenda, todayOf,
} from "../engine/util.js";
import { PERSONAS } from "./personas.js";
import { MEALS, MEAL_BANKS } from "./meals.js";
import { PHOTOS, SNAPS, STORIES, shotMeal } from "./plates.js";
import { SIGNS, cycleShared } from "../domain/cycle-day.js";
import { coachPrograms, copyProgram } from "./programs.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {import("../lib/types.js").Client} Client */
/** @typedef {import("../lib/types.js").Coach} Coach */
/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Card} Card */
/** @typedef {import("../lib/types.js").CoachRules} CoachRules */
/** @typedef {import("./personas.js").Persona} Persona */
/** @typedef {ReturnType<typeof rng>} Rng */
/** @typedef {{ t:number, n:number, run:(w: World, t: number) => World }} Ev */
/** own : programmes du coach (« Mes programmes », voir programs.js), communs à tous les élèves (jamais modifiés). */
/** @typedef {{ seed:number, now:number, today:string, tz:string, coach:Coach, own:readonly Program[] }} Ctx */

const MIN = 60000;
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** « de mars », « d'avril », « d'août », « d'octobre ». @param {string} m */
export const deMois = m => (/^[aeiouyéèêh]/i.test(m) ? `d'${m}` : `de ${m}`);

/* ================= Textes ================= */

/** Questions d'élèves et réponses du coach (tutoiement, phrases courtes). */
const TALK = [
  ["Je pars en déplacement jeudi et vendredi, je fais comment pour mes séances ?", "Pas de souci : fais-les à ton retour, l'app décale toute seule. Si tu as 20 minutes à l'hôtel, touche « Version courte »."],
  ["J'ai eu des courbatures pendant trois jours après la dernière séance, c'est normal ?", "Oui, c'est normal au début, ça passe en deux ou trois semaines. Marche un peu les jours de repos, ça aide."],
  ["La salle est fermée demain, je peux faire la séance à la maison ?", "Oui : prends les alternatives proposées dans la séance et garde le même nombre de séries."],
  ["Combien de temps de repos entre les séries ?", "Une minute trente à deux minutes sur les gros exercices, une minute sur le reste. Le minuteur de la séance te guide."],
  ["Je peux faire du vélo les jours de repos ?", "Oui, à allure tranquille, 30 à 45 minutes. Ça aide à récupérer."],
  ["Tu pourras regarder ma technique ? J'ai un doute sur la position du dos.", "Avec plaisir. Filme une série de profil et envoie-la-moi, je te dis ce que j'en pense."],
  ["Grosse semaine au travail, je peux faire seulement deux séances ?", "Oui, fais les deux premières et garde la troisième si tu as un créneau. On ajuste au bilan."],
  ["Super séance aujourd'hui, je sens que ça progresse !", "Ça se voit dans tes chiffres. Continue comme ça !"],
];
const TALK_NUTRI = [
  ["Je mange quoi avant une séance le matin ?", "Quelque chose de léger 30 à 60 minutes avant : une banane, un yaourt ou une tartine."],
  ["Le week-end, j'ai du mal à tenir les repas. Une astuce ?", "Garde un repas plaisir et des protéines aux autres repas. Note-les quand même, sans culpabiliser."],
  ["Les protéines du jour, c'est un objectif ou un minimum ?", "Plutôt un repère : si tu es dans les 10 % autour, c'est parfait."],
];
const ACKS = ["Merci !", "Top, merci", "Ça marche, merci !", "Parfait, merci"];
const NOTES = [
  ["Bonne séance, les dernières séries ont piqué !", "Bien noté. C'est le bon niveau d'effort, on garde ça."],
  ["Un peu juste sur la fin, j'ai raccourci les repos.", "Pas de souci. La prochaine fois, garde les repos complets : tu auras plus de force."],
  ["Séance faite à la maison, j'ai pris les alternatives.", "Parfait, c'est exactement à ça qu'elles servent."],
];
const WINS = ["Toutes mes séances faites.", "Plus d'énergie au travail.", "Je dors mieux.", "J'ai monté la charge sur un exercice.", "Moins de grignotage le soir.", "Je me sens plus solide."];
const HARDS = ["Peu de temps cette semaine.", "Les repas du week-end.", "Réveils la nuit.", "Motivation en baisse en milieu de semaine.", "Courbatures en début de semaine."];
const SICK = ["Je suis malade depuis ce matin, je mets les séances en pause quelques jours.", "Petite grippe, je reprends dès que ça va mieux."];
const SICK_REPLY = "Repose-toi bien. L'app a tout décalé, on reprend tranquillement quand tu es en forme.";


/** Charges de départ d'un pratiquant moyen (kg), multipliées par la force de la persona. */
const BASE_KG = /** @type {Record<string, number>} */ ({
  squat: 90, "souleve-de-terre": 110, "developpe-couche": 70, "developpe-militaire": 45, "rowing-barre": 60, "sdt-roumain": 70,
  "presse-cuisses": 120, "hip-thrust": 80, "squat-goblet": 20, "developpe-couche-halteres": 20, "tirage-vertical": 50,
  "tirage-horizontal": 45, "rowing-haltere": 22, "developpe-epaules-halteres": 14, "sdt-roumain-halteres": 18,
  "fentes-bulgares": 12, "fentes-arriere": 10, "leg-curl": 35, "leg-extension": 40, "mollets-debout": 50, "mollets-assis": 35,
  "curl-halteres": 12, "extension-triceps-poulie": 18, "developpe-incline-halteres": 22, "face-pull": 15,
  "elevations-laterales": 8, "curl-marteau": 12, "extension-triceps-nuque": 12, "ecarte-poulie": 12, "reverse-pec-deck": 30,
  "curl-poulie": 18, "curl-incline": 10, "barre-front": 25, "rowing-poitrine-appuyee": 22, "kettlebell-swing": 20,
  thruster: 12, "step-up": 10, "farmer-walk": 24, "abduction-machine": 40, "sdt-une-jambe": 14, "suitcase-carry": 16,
});

/** @param {import("../domain/exercises.js").Exercise} ex @param {number} strength */
function startKg(ex, strength) {
  const base = BASE_KG[ex.id] ?? (ex.region === "bas" ? 30 : ex.region === "haut" ? 15 : 10);
  const inc = ex.incrementKg > 0 ? ex.incrementKg : 2.5;
  return Math.max(inc, Math.round((base * strength) / inc) * inc);
}

/* ================= Construction ================= */

/**
 * Coach fictif : « Léa Martin » (et son numéro de fiction) par défaut, ou le nom saisi (« Prénom Nom ») et son numéro s'il
 * est donné : un vrai coach n'a jamais le numéro de Léa.
 * @param {string} [coachName] @param {string} [color] @param {Partial<CoachRules>} [rules] @param {string} [phone] @returns {Coach}
 */
export function demoCoach(coachName, color, rules, phone) {
  const parts = typeof coachName === "string" ? clean(coachName, 100).split(/\s+/).filter(Boolean) : [];
  const firstName = parts.length ? clean(parts[0], 40) : "Léa";
  const lastName = parts.length ? clean(parts.slice(1).join(" "), 60) : "Martin";
  const r = normRules({ ...DEFAULT_RULES, ...(rules || {}) });
  // Seule sa couleur a changé : c'est toujours Léa, et son numéro de démo reste.
  const lea = !parts.length || (firstName === "Léa" && lastName === "Martin");
  const tel = cleanPhone(phone) || (lea ? fictionalPhone(1) : null);
  return {
    id: "coach_demo", firstName: firstName || "Léa", lastName,
    brand: { color: typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_ACCENT },
    word: "élève", rules: r, ...(tel ? { phone: tel } : {}),
  };
}

/** Élèves de la démo dont le coach n'a pas encore noté le numéro (l'app le propose). */
const NO_PHONE = new Set(["lucas", "paul"]);

/** @param {Persona} p @param {string} today @param {string} since @param {string} tz @param {string} programId @returns {Client} */
function makeClient(p, today, since, tz, programId) {
  const joined = at(since, 10, 15, tz);
  const cs = p.consent || {};
  /** @type {Client} */
  const c = {
    id: p.id, firstName: p.firstName, lastName: p.lastName, hue: hash(p.id) % 360,
    birthYear: Number(today.slice(0, 4)) - p.age, sex: p.sex, heightCm: p.heightCm, format: p.format,
    invite: { code: C.inviteCode(`demo:${p.id}`), sentAt: at(shift(since, -1), 18, 30, tz), joinedAt: joined },
    level: p.level, goal: { ...p.goal }, since, timezone: tz, status: "actif", programId,
    consent: {
      seances: true, forme: cs.forme ?? true, corps: cs.corps ?? true, nutrition: cs.nutrition ?? p.level !== "essentiel",
      photos: false, cycle: p.cycle && p.cycle.enabled ? p.cycle.share : "rien", grantedAt: joined,
      ...(cs.nutrition ?? p.level !== "essentiel" ? {} : { said: { nutrition: joined } }), // leur choix, fait à l'arrivée
    },
    health: { answers: {}, date: "", flagged: false, zones: [] },
    billing: { formula: p.billing.formula, price: p.billing.price, start: since, payments: [] },
    notes: [], tags: [...(p.tags || [])], weekly: { day: wdn(dn(today) - p.bilanAgo) },
  };
  if (p.billing.formula === "forfait") { c.billing.sessionsTotal = p.billing.total || 10; c.billing.sessionsUsed = 0; }
  if (p.habits && p.habits.length) c.habits = [...p.habits];
  if (p.cycle) { const { today: _, ...cy } = p.cycle; c.cycle = cy; }
  const nth = PERSONAS.indexOf(p);
  if (nth >= 0 && !NO_PHONE.has(p.id)) c.phone = fictionalPhone(1200 + nth * 37);
  if (p.nutrition) c.nutrition = p.nutrition;
  if (p.targets) c.targets = { ...p.targets };
  // Hybride : jours des séances faites avec le coach (pas de décalage automatique ces jours-là).
  if (p.format === "hybride" && p.coachDays && p.coachDays.length) c.coachDays = [...new Set(p.coachDays.map(o => wdn(dn(today) + o)))].sort((a, b) => a - b);
  return c;
}

/**
 * Modèle de la persona : un programme du coach, sinon un modèle de la bibliothèque (repli : full body débutant).
 * @param {Persona} p @param {readonly Program[]} own @returns {Program}
 */
const templateOfPersona = (p, own) => own.find(x => x.id === p.template) || getTemplate(p.template) || /** @type {Program} */ (getTemplate("tpl-fullbody-debutant"));

/**
 * Réglages de l'élève sur une copie du modèle (modifiée sur place) : durée, jours fixes relatifs à aujourd'hui,
 * charges de départ. @param {Program} prog @param {Persona} p @param {string} today
 * @param {number} weeks @returns {Program}
 */
function tune(prog, p, today, weeks) {
  prog.weeks = clamp(Math.round(weeks), 1, 104);
  if (p.offsets && p.offsets.length) {
    const days = [...new Set(p.offsets.map(o => wdn(dn(today) + o)))].sort((a, b) => a - b);
    prog.schedule = { mode: "fixe", days };
  }
  for (const s of prog.sessions) for (const b of s.blocks) for (const it of b.items) {
    const ex = getExercise(it.exerciseId);
    if (ex && ex.load === "charge" && !isNum(it.kg)) it.kg = startKg(ex, p.strength);
  }
  return prog;
}

/**
 * Programmes de l'élève. Avec `weeks` et `week` (ou `endsIn`), le cycle en cours a commencé il y a quelques semaines
 * (`startsOn`) et un premier cycle, assigné avec l'invitation, l'a précédé depuis l'arrivée ; le coach assigne le
 * second pendant la simulation (`next` : son id et sa durée, voir `assignCycle`). Sinon un seul programme depuis
 * l'arrivée : `weeks` semaines, ou (personas tirées au hasard) de quoi finir 2 à 6 semaines après aujourd'hui.
 * @param {Persona} p @param {string} today @param {string} since @param {string} tz @param {Program} t modèle de la persona
 * @returns {{ first:Program, next:{ id:string, weeks:number }|null, startsOn:string }}
 */
function makePrograms(p, today, since, tz, t) {
  const tplWeeks = isNum(t.weeks) ? t.weeks : 1;
  const W = isNum(p.weeks) && p.weeks >= 1 ? Math.round(p.weeks) : 0;
  const elapsed = !W ? -1 : isNum(p.endsIn) ? 7 * W - 1 - Math.max(0, p.endsIn) : isNum(p.week) ? (Math.round(p.week) - 1) * 7 + (hash(`${p.id}|jour`) % 7) : -1;
  // Assigné par le coach avec l'invitation, la veille de l'arrivée : le planning commence avec l'élève.
  const invited = at(shift(since, -1), 18, 30, tz);
  /** @param {string} id @param {number} now */
  const copy = (id, now) => /** @type {Program} */ ({ ...cloneForClient(t, { clientId: p.id, id, now }), assignedAt: invited });
  if (elapsed < 0 || p.days - elapsed < 14) {
    const left = isNum(p.endsIn) ? Math.max(0, p.endsIn) : 14 + (hash(`${p.id}|fin`) % 5) * 7;
    const weeks = W ? Math.max(W, Math.ceil((p.days + 8) / 7)) : Math.max(tplWeeks, Math.ceil((p.days + 1 + left) / 7));
    return { first: tune(copy(`prg_${p.id}`, at(since, 9, 30, tz)), p, today, weeks), next: null, startsOn: "" };
  }
  const startsOn = shift(today, -elapsed);
  const first = tune(copy(`prg_${p.id}_c1`, at(since, 9, 30, tz)), p, today, Math.ceil((p.days - elapsed) / 7));
  return { first, next: { id: `prg_${p.id}`, weeks: W }, startsOn };
}

/** « 3 séances par semaine », « 2 séances par semaine, quand tu veux » (comme l'annonce du moteur). @param {Program} pr */
function rythmeOf(pr) {
  const sc = pr.schedule;
  if (sc && sc.mode === "fixe") return `${sc.days.length} séances par semaine`;
  if (sc && sc.mode === "souple") return `${sc.perWeek} séances par semaine, quand tu veux`;
  return "à ton rythme";
}

/**
 * Le coach lance le nouveau cycle quelques jours avant la fin du premier (« Nouveau cycle », début « après l'actuel »
 * ou à une date) : `assignProgram` fait la copie, l'attente (`nextProgram`) et l'annonce ; la copie reçoit ensuite les
 * réglages de l'élève (jours, durée, charges de départ), comme le coach les garde d'un cycle à l'autre.
 * Le modèle (`templateId`) est celui de la persona : un programme du coach (présent dans le monde de l'élève) ou un
 * modèle de la bibliothèque.
 * @param {World} x @param {Persona} p @param {{ id:string, weeks:number }} next @param {string} startsOn
 * @param {string} today @param {number} t @param {string} templateId
 */
function assignCycle(x, p, next, startsOn, today, t, templateId) {
  const c = x.clients[0];
  const apres = c ? (dn(startsOn) - dn(c.since)) % 7 === 0 : false;
  const y = C.assignProgram(x, { templateId, clientIds: [p.id], start: apres ? "apres_actuel" : startsOn, id: next.id }, t);
  const made = y.programs.find(pr => pr.id === next.id);
  if (y === x || !made) return x;
  // La copie vient d'être faite pour ce monde (personne d'autre ne la tient) : réglée sans seconde copie du modèle.
  const mine = tune({ ...made }, p, today, next.weeks);
  const was = `(${rythmeOf(made)})`, now = `(${rythmeOf(mine)})`;
  return {
    ...y,
    programs: y.programs.map(pr => (pr.id === next.id ? mine : pr)),
    messages: was === now ? y.messages : y.messages.map(m => (m.clientId === p.id && m.at === t && m.kind === "evenement" && m.text ? { ...m, text: m.text.replace(was, now) } : m)),
  };
}

/** Instant `min` minutes après minuit dans une journée de l'app (de 4 h 01 à 3 h 59 le lendemain). @param {string} key @param {number} min @param {string} tz */
function T(key, min, tz) {
  const m = clamp(Math.round(min), 241, 1679);
  return m >= 1440 ? at(shift(key, 1), Math.floor((m - 1440) / 60), (m - 1440) % 60, tz) : at(key, Math.floor(m / 60), m % 60, tz);
}

/** @param {string} key */
const dom = key => Number(key.slice(8, 10));
/** Même jour, mois suivant. @param {string} key @param {number} d */
function nextMonth(key, d) {
  let y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)) + 1;
  if (m > 12) { m = 1; y++; }
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Meilleure charge déjà soulevée sur un exercice. @param {Record<string, import("../lib/types.js").Day>} days @param {string} exId */
function bestKg(days, exId) {
  let best = 0;
  for (const k in days) for (const l of logsOf(days[k])) for (const s of setsOf(l)) if (s.exerciseId === exId && isNum(s.kg) && s.kg > best) best = s.kg;
  return best;
}

/**
 * Séries réalisées pour une séance planifiée : répétitions autour de la cible (forme du jour, fatigue), charges prévues.
 * @param {import("../engine/session.js").TodayPlan} pl @param {number} t0 @param {Rng} rd @param {number} form
 * @param {{itemId:string, kg:number}|null} boost
 * @param {boolean} [hold]  sèche en plateau : les répétitions tiennent (une de moins que la cible), sans forcer
 */
function makeSets(pl, t0, rd, form, boost, hold) {
  const removed = new Set(pl.removed.map(x => x.itemId));
  let t = t0 + 6 * MIN;
  let hard = 0;
  /** @type {any[]} */
  const out = [];
  for (const it of pl.items) {
    if (removed.has(it.itemId) || (it.sub && !it.sub.to) || !it.sets.length) continue;
    for (let i = 0; i < it.sets.length; i++) {
      const ps = it.sets[i];
      /** @type {any} */
      const s = { itemId: it.itemId };
      if (it.exerciseId) s.exerciseId = it.exerciseId; // exercice réellement fait (remplacement compris)
      if (it.unit === "sec") s.sec = Math.max(5, Math.round((ps.sec || 30) * (1 + rd.normal(0, 0.06))));
      else if (it.unit === "m") { s.m = ps.m || 200; if (isNum(ps.sec)) s.sec = Math.max(5, Math.round(ps.sec * (1 + rd.normal(0.02, 0.05)))); }
      else {
        const target = ps.reps || 10;
        let delta = hold ? clamp(Math.round(-1 + rd.normal(0, 0.5) - 0.2 * i), -2, 0) : clamp(Math.round(0.5 + form + rd.normal(0, 0.7) - 0.3 * i), -3, 2);
        // Record : toutes les séries de travail de l'exercice à la nouvelle charge (pas une première série isolée).
        if (boost && boost.itemId === it.itemId) { if (i === 0) delta = Math.max(0, delta); s.kg = boost.kg; }
        s.reps = Math.max(1, target + delta);
        const dur = hold ? delta <= -2 : delta <= -1;
        s.feel = delta >= 1 ? "facile" : dur ? "dur" : "correct";
        if (dur) hard++;
      }
      if (isNum(ps.kg) && !isNum(s.kg)) s.kg = ps.kg;
      t += Math.round(((it.restSec || 75) + 35) * 1000 * (0.9 + rd.next() * 0.3));
      s.at = t;
      out.push(s);
    }
  }
  return { sets: out, end: t + 3 * MIN, hard };
}

/** Un des élèves de la démo (et pas un profil tiré au hasard par les tests) ? @param {any} p */
const nthPersona = p => PERSONAS.includes(p);
/** Ressenti et signes des jours de règles, du premier au cinquième : fixes, sans tirage de plus. @type {readonly { feel:1|2|3, signs?:import("../domain/cycle-day.js").CycleSign[] }[]} */
const FELT = Object.freeze([{ feel: 2, signs: ["crampes"] }, { feel: 1, signs: ["crampes", "fatigue"] }, { feel: 2, signs: ["fatigue"] }, { feel: 3 }, { feel: 3 }]);

/** Entre deux règles, les élèves de la démo notent parfois leur ressenti : jour du cycle → ressenti, sans signe (la séance ne change pas). @type {readonly [number, 1|2|3][]} */
const FELT_LATER = Object.freeze([[8, 3], [13, 3], [17, 3], [22, 3], [25, 2], [27, 2]]);

/** Dernière visite du coach sur la fiche, en jours avant aujourd'hui (sinon la veille). */
const VIEW_AGO = /** @type {Record<string, number>} */ ({ thomas: 4, gerard: 3, mehdi: 5 });
/** Périmètres que l'élève partage : le coach ne « voit » que ceux-là. @param {Client} c @returns {string[]} */
function sharedScopes(c) {
  const k = /** @type {any} */ (c.consent || {});
  const out = ["seances", ...["forme", "corps", "nutrition", "photos"].filter(s => k[s] === true)];
  if (c.cycle && c.cycle.enabled && cycleShared(c)) out.push("cycle");
  return out;
}

/** Les aliments d'un plat de la démo, écrits « id:grammes ». @type {Map<string, import("../lib/types.js").Food[]>} */
const FOODS_OF = new Map();
/** @param {string} f */
const foodsOf = f => { let l = FOODS_OF.get(f); if (!l) FOODS_OF.set(f, (l = foodsOfIdea(/** @type {any} */ ({ f })))); return l; };

/** Jusqu'où une part grandit avec l'appétit, selon l'aliment. @type {Record<string, number>} */
const GROWS = { feculent: 2.3, proteine: 2, legumineuse: 1.8, laitier: 1.7, legume: 1.5, fruit: 1.4, autre: 1.7 };
/** Aucune part ne grandit au-delà, en grammes : une très grosse assiette de riz. */
const PLATEFUL = 400;
/** Ce qui se sert comme ça vient : une tranche, une tasse, une barre, un bol de soupe. */
const AS_IS = new Set("pain pain-complet cafe cafe-lait lait jus barre-proteinee soupe salade beurre confiture miel fromage cookie pizza compote oleagineux beurre-cacahuete whey".split(" "));
/**
 * Les repas d'une journée, à la mesure d'une énergie : ce qui se pèse (riz, viande, légumes) grandit ou rapetisse, chacun jusqu'où une vraie
 * assiette va ; ce qui se compte (un œuf, une banane, une tranche, une tasse) ne bouge pas : le mot écrit reste vrai.
 * @param {import("../lib/types.js").Food[][]} plates @param {number} kcal
 */
function servedTo(plates, kcal) {
  const most = (/** @type {import("../lib/types.js").Food} */ f) => (pieceOf(f) || AS_IS.has(foodId(f.name)) ? 1 : Math.max(1, Math.min(GROWS[f.group || "autre"] || 1, PLATEFUL / f.g)));
  const at = (/** @type {number} */ k) => plates.map(l => l.map(f => { const m = most(f); return m === 1 ? f : resize(f, Math.max(5, Math.round(f.g * Math.min(k, m) / 5) * 5)); }));
  let lo = 0.8, hi = 2.6;
  for (let i = 0; i < 9; i++) { const k = (lo + hi) / 2; if (sumFoods(at(k).flat()).kcal < kcal) lo = k; else hi = k; }
  return at(lo);
}

/**
 * Une journée racontée (plates.js) : la journée type du coach, ce qui a été mangé, sauté ou photographié, les suivis. Son hasard est à
 * lui : le reste de la démo ne bouge pas.
 * @param {import("./plates.js").Story} story
 * @param {{ id: string, key: string, ago: number, tz: string, seed: string|number, at_: (t: number, run: (w: World, t: number) => World) => void }} o
 */
function storyDay(story, { id, key, ago, tz, at_, seed }) {
  const min = (/** @type {string} */ s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3)), { meals, trackers = [] } = story;
  if (ago === story.since && meals) at_(T(key, 18 * 60 + 20, tz), (x, t) => {
    const tg = targetFor(x.clients[0], daysOf(x, id), key, { program: programFor(x, id) }).target;
    const plan = meals.map(([mid, moment, name, f]) => ({ id: mid, moment, name, foods: foodsOf(f) }));
    const y = setMealPlan(x, { clientId: id, meals: fitPlan(/** @type {any} */ (plan), tg), note: story.note, by: "coach" }, t);
    return trackers.reduce((z, { id: tid, by, priv, low: _l, high: _h, ...tracker }) => addTracker(z, { clientId: id, id: tid, tracker, by, priv }, t), y);
  });
  if (trackers.length && ago > 0 && ago < 14) {
    const r = rng(hash(`${seed}|${id}|suivis|${ago}`));
    for (const k of trackers) { const value = r.int(k.low, k.high); at_(T(key, 21 * 60 + 40, tz), (x, t) => setTrack(x, { clientId: id, id: k.id, value }, t)); }
  }
  (story.days[ago] || []).forEach((e, i) => {
    const mealId = `meal_${id}_${key}_${i + 1}`, shot = e.photo ? PHOTOS[e.photo] : null;
    at_(T(key, min(e.at), tz), (x, t) => e.plan ? eatPlanned(x, { clientId: id, planId: e.plan, id: mealId }, t)
      : e.skip ? skipPlanned(x, { clientId: id, planId: e.skip }, t)
      : shot ? C.logMeal(x, { clientId: id, id: mealId, moment: e.moment, ...shotMeal(/** @type {string} */ (e.photo)) }, t)
      : C.logMeal(x, { clientId: id, id: mealId, text: e.text, moment: e.moment, ...storyText(e.text || "") }, t));
    const nice = e.cheer;
    if (nice) at_(T(key, 13 * 60 + 30, tz), (x, t) => C.cheerMeal(x, { clientId: id, date: key, mealId, text: nice, said: shot ? `${nice} Ton petit-déjeuner d'aujourd'hui : ${shot.label}.` : nice }, t));
  });
}
/** Un plat des listes de la démo, retrouvé par ses mots. @param {string} text */
function storyText(text) {
  const m = [...MEALS.matin, ...MEALS.midi, ...MEALS.collation, ...MEALS.soir].find(x => x[0] === text);
  return m ? { label: m[1], foods: foodsOf(m[4]) } : {};
}

/* ================= Une vie d'élève ================= */

/**
 * Fait vivre un élève de son arrivée jusqu'à `now`, dans un monde à lui seul (plus rapide), par les commandes du moteur.
 * @param {Persona} p @param {Ctx} ctx @returns {World}
 */
function liveClient(p, ctx) {
  const { now, today, tz, coach, seed } = ctx;
  const id = p.id;
  const role = p.role || "";
  const todayDn = dn(today);
  const since = shift(today, -p.days);
  const tpl = templateOfPersona(p, ctx.own);
  const { first, next, startsOn } = makePrograms(p, today, since, tz, tpl);
  const client = makeClient(p, today, since, tz, first.id);
  // Programme du coach suivi par l'élève : dans son monde aussi (le nouveau cycle en refait une copie), après la copie
  // (le programme de l'élève est cherché très souvent : trouvé du premier coup).
  const own = ctx.own.includes(tpl) ? [tpl] : [];
  /** @type {World} */
  let w = {
    v: 1, ns: "demo", seed, createdAt: now, coach, clients: [client], programs: [first, ...own], days: { [id]: {} },
    messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null },
  };
  const rp = rng(hash(`${seed}|${id}|profil`));
  /** @type {Ev[]} */
  let evs = [];
  let seq = 0;
  /** @param {number} t @param {(w: World, t: number) => World} run */
  const at_ = (t, run) => { evs.push({ t, n: seq++, run }); };
  const coachDays = new Set((p.coachDays || []).map(o => wdn(todayDn + o)));
  const nutri = p.level !== "essentiel" && client.consent.nutrition && p.meals > 0;
  // Mode chiffré : repas propres à l'élève, à la mesure de sa cible du jour.
  const nmode = nutritionModeOf(client);
  const bank = (nmode === "calories" || nmode === "macros") && MEAL_BANKS[id] ? MEAL_BANKS[id] : null;
  // Les autres élèves en mode chiffré : les plats de tous les jours, servis à leur taille (Sarah veut prendre du muscle et mange trop peu : sa fiche le dit).
  const needs = nutri && !bank && (nmode === "calories" || nmode === "macros") ? targetFor(client, { [today]: { date: today, sessions: [], weight: { kg: p.kg, at: now } } }, today, { program: programFor(w, id) }).target : null;
  const serving = needs ? { kcal: needs.kcal, low: p.light ? 0.6 : 0.9 } : null;
  // Mode chiffré : ce qu'il y a de principal dans chaque plat (« poulet »), et ce qui a été mangé les jours d'avant, le dernier d'abord.
  /** @typedef {[dish: import("./meals.js").DemoMeal, main: string]} Plate */
  /** @param {import("./meals.js").DemoMeal[]} l @returns {Plate[]} */
  const platesOf = l => l.map(m => [m, m[0].split(",")[0].replace(/^[\d\s]+g de /, "")]);
  const plates = { midi: platesOf(bank ? [...bank.midi, ...(bank.plus?.midi || [])] : []), soir: platesOf(bank ? [...bank.soir, ...(bank.plus?.soir || [])] : []) };
  /** @type {string[][]} */
  const ate = [];
  /** Ce que « coûte » de remettre ça, en kcal d'écart : beaucoup le lendemain, moins après. @param {Plate} d @param {number} slot */
  const again = ([, main], slot) => (ate[0]?.[slot] === main ? 260 : 0) + (ate[1]?.[slot] === main ? 60 : 0) + (ate[2]?.[slot] === main ? 30 : 0);
  // Dernier bilan laissé à valider au départ : la semaine qu'il revoit a le profil voulu (très bonne semaine, gêne…).
  const kept = p.bilanWeek ? currentCheckin(client, shift(today, -p.bilanAgo)) : null;
  const keptFrom = kept ? dn(kept.week) : Infinity, keptTo = kept ? Math.min(dn(kept.week) + 6, dn(kept.due)) : -Infinity;
  const keptDue = kept ? dn(kept.due) : NaN;
  const painDn = p.bilanWeek === "douleur" ? Math.max(keptFrom, Math.min(keptTo, todayDn - 3) - 1) : NaN;
  // Très bonne semaine, plateau : ni la semaine revue ni celle d'avant (à laquelle elle se compare) ne sont allégées.
  const calm = kept && (p.bilanWeek === "top" || p.bilanWeek === "plateau") ? new Set([kept.week, kn(dn(kept.week) - 7)]) : null;
  const story = nutri ? STORIES[id] || null : null;
  const talkBank = nutri ? [...TALK, ...TALK_NUTRI] : TALK;
  let talkIdx = rp.int(0, talkBank.length - 1);
  const coachName = coach.firstName;

  // ---------- Cycle : jours de règles (relatifs à l'arrivée), sans aucune prédiction. Les deux premiers jours pèsent, les suivants
  // presque pas (`FELT`) : ce que l'élève note ces jours-là adapte la séance du jour, comme dans la vraie vie.
  /** @type {Map<number, NonNullable<import("../lib/types.js").Day["cycle"]>>} */
  const flow = new Map();
  if (p.cycle && p.cycle.enabled) {
    const FLOW = /** @type {const} */ (["moyen", "abondant", "moyen", "leger", "leger"]);
    for (let s = dn(since) - rp.int(0, 26); s <= todayDn; s += p.cycle.regular ? 28 + rp.int(-1, 1) : rp.int(24, 34)) {
      const len = rp.int(4, 5);
      for (let i = 0; i < len; i++) {
        const feel = /** @type {1|2|3} */ (i < 2 ? rp.int(1, 2) : rp.int(2, 3));
        flow.set(s + i, nthPersona(p) ? { flow: FLOW[i], ...FELT[i] } : { flow: FLOW[i], feel, ...((s + i + feel) % 3 ? { signs: [SIGNS[(s + i) % SIGNS.length].id] } : {}) });
      }
    }
    // « Aujourd'hui, jour 2 » : le cycle en cours commence là, et les précédents quatre semaines avant.
    if (p.cycle.today) {
      flow.clear();
      for (let s = todayDn - p.cycle.today + 1; s >= dn(since); s -= 28) for (let i = 0; i < 5; i++) if (s + i <= todayDn) flow.set(s + i, { flow: FLOW[i], ...FELT[i] });
    }
    if (nthPersona(p)) for (const s of [...flow.keys()].filter(d => !flow.has(d - 1))) for (const [d, feel] of FELT_LATER) if (s + d - 1 < todayDn && !flow.has(s + d - 1)) flow.set(s + d - 1, { feel });
  }

  // ---------- Poids : tendance, plateau final éventuel, bruit
  // Plateau : les dernières semaines avant aujourd'hui ; pour le bilan « plateau », les semaines avant la fin de la
  // semaine revue (le bilan les voit toujours), avec une pesée régulière (bruit faible) et une très légère remontée.
  const flatPlateau = p.bilanWeek === "plateau" && Number.isFinite(keptTo);
  const flatFrom = p.plateau ? (flatPlateau ? keptTo : todayDn) - 7 * p.plateau : Infinity;
  const noise = flatPlateau ? 0.15 : 0.28;
  /** @param {number} d @param {Rng} rd */
  const weightAt = (d, rd) => {
    const trend = p.slope * (Math.max(0, Math.min(d, flatFrom) - dn(since)) / 7) + (flatPlateau && d > flatFrom ? 0.05 * (d - flatFrom) / 7 : 0);
    return Math.round((p.kg + trend + rd.normal(0, noise)) * 10) / 10;
  };

  // ---------- Paiements mensuels : jour du mois de l'arrivée (ou retard pour « celui qui décroche »)
  let billDay = Math.min(28, dom(since));
  let lateKey = "";
  if (role === "decroche") {
    for (let k = 12; k <= 20; k++) { const key = shift(today, -k); if (dom(key) <= 28) { billDay = dom(key); lateKey = key; break; } }
  }

  // ---------- Arrivée
  const joined = /** @type {number} */ (/** @type {any} */ (client.invite).joinedAt);
  at_(joined + 4 * MIN, (x, t) => C.answerHealth(x, { clientId: id, answers: Object.fromEntries(HEALTH_IDS.map(h => [h, (p.health || []).includes(h)])) }, t));
  for (const z of p.zones || []) at_(joined + 6 * MIN, (x, t) => C.addZone(x, { clientId: id, zone: z.zone, note: z.note }, t));
  at_(joined + 75 * MIN, (x, t) => C.sendMessage(x, {
    clientId: id, from: "coach", kind: "texte",
    text: `Bienvenue ${p.firstName} ! Ton programme est prêt. Avant chaque séance, remplis ta forme du jour : l'app adapte le reste. Écris-moi quand tu veux.`,
  }, t));
  (p.notes || []).forEach((txt, i) => at_(joined + (90 + i) * MIN, (x, t) => C.addNote(x, { clientId: id, text: txt, id: `note_${id}_${i + 1}` }, t)));

  // ---------- Nouveau cycle : assigné 5 jours avant son début, il prend la suite le jour venu (comme `syncWorld`)
  if (next) {
    at_(T(shift(startsOn, -5), 20 * 60 + 40, tz), (x, t) => assignCycle(x, p, next, startsOn, today, t, tpl.id));
    at_(T(startsOn, 242, tz), (x, t) => C.startNextProgram(x, id, t));
  }

  let sickLeft = 0;
  let lastSessionDn = -99;
  let sessionsDone = 0;
  /** @type {number[]} */
  const doneDays = [];
  /** Séances faites depuis le lundi de la semaine de d. @param {number} d */
  const weekCount = d => { const mon = d - (wdn(d) - 1); return doneDays.filter(x => x >= mon && x < d).length; };

  for (let d = dn(since); d <= todayDn; d++) {
    const key = kn(d);
    const ago = todayDn - d;
    const rd = rng(hash(`${seed}|${id}|${ago}`));
    const wd = wdn(d);
    const quiet = (role === "decroche" && ago <= 2) || (role === "live" && ago === 0) || (role === "question" && ago === 0);
    const keptWeek = d >= keptFrom && d <= keptTo;
    // Semaine revue par le bilan laissé à valider : très bonne semaine, ou semaine du plateau d'Antoine (« toutes mes
    // séances faites » : c'est avec une bonne assiduité que le plateau justifie de baisser les calories). Bien dormi,
    // de l'énergie, pas de gêne au hasard.
    const topWeek = (p.bilanWeek === "top" || p.bilanWeek === "plateau") && keptWeek;
    // Assidus : la dernière semaine (élèves sans histoire), la semaine revue ci-dessus et, pour le plateau, la semaine
    // d'avant (le volume et le poids s'y comparent).
    const settled = (!role && ago <= 6) || topWeek || (p.bilanWeek === "plateau" && d >= keptFrom - 7 && d <= keptTo);
    const cutting = p.bilanWeek === "plateau" && ago < 7 * (p.plateau || 0);

    // 4 h 05 : synchronisation (décisions de l'agenda ; bilan dû préparé, sinon à la réponse de l'élève)
    const bilanDay = wd === client.weekly.day;
    const answersBilan = bilanDay && !(role === "decroche" && ago <= 2) && !(role === "live" && ago === 0) && (role === "bilan" || d === keptDue || rd.chance(0.9));
    if (wd === 1 || ago <= 1 || (bilanDay && !answersBilan)) at_(T(key, 245, tz), (x, t) => {
      let y = x;
      if (wd === 1 || ago <= 1) y = syncAgendaDecisions(y, id, t);
      return bilanDay && !answersBilan ? C.prepareCheckin(y, id, t) : y;
    });

    // Le coach ouvre la fiche (« Ce que Léa voit ») : la veille au soir, quelques jours plus tôt pour certains.
    if (ago === (VIEW_AGO[id] || 1)) {
      at_(T(key, 18 * 60 + (hash(`${seed}|${id}|vue`) % 210), tz), (x, t) => {
        const c = x.clients[0];
        return c && c.status === "actif" ? C.coachViewed(x, { clientId: id, scopes: sharedScopes(c) }, t) : x;
      });
    }

    // Malade (épisodes de 2 à 3 jours, jamais dans les derniers jours, ni dans les 3 semaines que compare le bilan
    // laissé à valider)
    if (sickLeft === 0 && ago >= 6 && d > dn(since) + 3 && !(d > keptFrom - 15 && d <= keptTo) && rd.chance(0.008)) {
      sickLeft = rd.int(2, 3);
      if (p.talk > 0) {
        const tm = T(key, 8 * 60 + rd.int(0, 40), tz);
        at_(tm, (x, t) => C.sendMessage(x, { clientId: id, from: "eleve", kind: "texte", text: rd.pick(SICK) }, t));
        at_(tm + rd.int(30, 150) * MIN, (x, t) => C.markSeen(C.sendMessage(x, { clientId: id, from: "coach", kind: "texte", text: SICK_REPLY }, t), { clientId: id, by: "coach" }, t));
      }
    }
    const sick = sickLeft > 0;
    if (sick) {
      sickLeft--;
      at_(T(key, 7 * 60 + 40, tz), (x, t) => C.setSick(x, { clientId: id, sick: true }, t));
    }

    // Matin : forme du jour, poids, cycle
    const sessionMin = Math.round(p.hour * 60) + rd.int(-35, 35);
    const morning = Math.min(7 * 60 + rd.int(0, 70), sessionMin - 30);
    const fullForm = settled && p.form > 0 ? 1 : p.form;
    let form = rd.normal(0, 0.45);
    if (!quiet && !sick && client.consent.forme && (d === painDn || rd.chance(fullForm))) {
      // Très bonne semaine : bien dormi, de l'énergie.
      const sleep = /** @type {1|2|3} */ (topWeek ? 3 : rd.chance(0.12) ? 1 : rd.chance(0.5) ? 2 : 3);
      const energy = /** @type {1|2|3} */ (topWeek ? (rd.chance(0.3) ? 2 : 3) : sleep === 1 && rd.chance(0.5) ? 1 : rd.chance(0.15) ? 1 : rd.chance(0.55) ? 2 : 3);
      form += (sleep - 2) * 0.25 + (energy - 2) * 0.2;
      /** @type {any} */
      let pain = null;
      if (d === painDn) pain = { zone: (p.pain && p.pain.zone) || "genou", score: 3 }; // la gêne dont parle le bilan
      else if (ago >= 3 && !topWeek) {
        if (p.pain && rd.chance(p.pain.p)) pain = { zone: p.pain.zone, score: rd.int(1, p.pain.max) };
        else if (rd.chance(0.012)) pain = { zone: rd.pick(["epaule", "bas_dos", "genou", "nuque", "poignet", "cheville"]), score: rd.int(1, 3) };
        else if (role !== "live" && rd.chance(0.004)) pain = { zone: rd.pick(["epaule", "bas_dos", "genou"]), score: rd.int(4, 6) };
      }
      const sleepH = Math.round((sleep === 1 ? 5.5 : sleep === 2 ? 6.75 : 7.75) * 4 + rd.int(-2, 2)) / 4;
      at_(T(key, morning, tz), (x, t) => C.markSeen(C.saveReadiness(x, { clientId: id, sleep, energy, sleepH, pain }, t), { clientId: id, by: "eleve" }, t));
    }
    if (!quiet && !sick && client.consent.corps && p.weigh > 0 && rd.chance(settled ? Math.max(p.weigh, 0.5) : p.weigh)) {
      const kg = weightAt(d, rd);
      at_(T(key, morning - rd.int(5, 20), tz), (x, t) => C.logWeight(x, { clientId: id, kg }, t));
    }
    // Mensurations : des jours et des chiffres fixes (personas.js), sans tirage de plus ; après la séance quand c'est le coach qui mesure.
    const tour = p.tape && client.consent.corps ? p.tape.at.indexOf(ago) : -1;
    if (tour >= 0) at_(T(key, p.tape && p.tape.by ? sessionMin + 50 : morning + 4, tz), (x, t) => logMeasures(x, { clientId: id, by: p.tape && p.tape.by, values: Object.fromEntries(MEASURES.flatMap(m => { const l = p.tape && p.tape[m.id]; return l ? [[m.id, l[tour]]] : []; })) }, t));
    const fl = flow.get(d);
    if (fl && !quiet) at_(T(key, morning + 10, tz), (x, t) => C.logCycle(x, { clientId: id, ...fl }, t));

    // Repas (complet, expert)
    if (nutri && !quiet && !sick && rd.chance(settled ? Math.max(p.meals, 0.6) : ago <= 21 ? p.meals : p.meals * 0.6)) {
      /** @type {[import("./meals.js").DemoMeal, number][]} */
      const slots = [];
      if (bank) {
        // Mode chiffré : trois repas, puis une ou deux collations tant que la journée reste sous la cible.
        const tg = targetFor(w.clients[0], daysOf(w, id), key, { program: programFor(w, id) }).target;
        const budget = (tg ? tg.kcal : 2200) * (0.9 + rd.next() * 0.14);
        slots.push([rd.pick(bank.matin), 7 * 60 + 20 + rd.int(0, 50)], [rd.pick(bank.midi), 12 * 60 + 15 + rd.int(0, 60)], [rd.pick(bank.soir), 19 * 60 + 50 + rd.int(0, 70)]);
        let total = slots.reduce((a, [m]) => a + m[2], 0);
        for (const mn of [16 * 60 + 15 + rd.int(0, 40), 10 * 60 + 20 + rd.int(0, 40)]) {
          if (total >= budget - 120) break;
          const m = rd.pick(bank.collation);
          slots.push([m, mn]);
          total += m[2];
        }
        // Autour de sa cible, comme quelqu'un qui la suit : le midi, le dîner et la dernière collation qui rapprochent la
        // journée de ce qui était visé ce jour-là (96 à 106 %), sans tirage de plus (le reste de la démo ne bouge pas). Et
        // comme quelqu'un tout court : ni la même assiette deux jours de suite, ni la même viande midi et soir.
        const goal = tg ? tg.kcal : 2200, aim = goal * (1.015 + (budget / goal - 0.97) * 0.7), last = slots.length - 1;
        const fixed = slots.reduce((a, [m], i) => a + (i === 0 || (i > 2 && i < last) ? m[2] : 0), 0);
        const noons = plates.midi.map(d => again(d, 0)), nights = plates.soir.map(d => again(d, 1)), snacks = last > 2 ? bank.collation : [null];
        // Toutes les journées possibles, chaque jour de chaque élève : des boucles simples, c'est ce qui coûte ici.
        const N = plates.midi, S = plates.soir;
        let best = Infinity, x = 0, y = 0, z = 0;
        for (let i = 0; i < N.length; i++) for (let j = 0; j < S.length; j++) {
          const same = noons[i] + nights[j] + (N[i][1] === S[j][1] ? 80 : 0), base = fixed + N[i][0][2] + S[j][0][2] - aim;
          if (same >= best) continue;
          for (let k = 0; k < snacks.length; k++) {
            const col = snacks[k], off = base + (col ? col[2] : 0), cost = (off < 0 ? -off * 1.5 : off) + same;
            if (cost < best) { best = cost; x = i; y = j; z = k; }
          }
        }
        slots[1][0] = N[x][0]; slots[2][0] = S[y][0];
        const col = snacks[z];
        if (col) slots[last][0] = col;
        ate.unshift([N[x][1], S[y][1]]);
        slots.sort((a, b) => a[1] - b[1]);
      } else {
        const times = /** @type {["matin"|"midi"|"collation"|"soir", number][]} */ ([["matin", 7 * 60 + 50 + rd.int(0, 45)], ["midi", 12 * 60 + 15 + rd.int(0, 60)], ["soir", 19 * 60 + 50 + rd.int(0, 70)]]);
        if (rd.chance(0.4)) times.splice(2, 0, ["collation", 16 * 60 + 20 + rd.int(0, 40)]);
        for (const [slot, mn] of times) slots.push([rd.pick(MEALS[slot]), mn]);
      }
      const dishes = slots.map(([m]) => foodsOf(m[4])), sized = !bank && serving ? servedTo(dishes, serving.kcal * (serving.low + (hash(`${seed}|${id}|${ago}|part`) % 100) / 700)) : null;
      // Les aliments de chaque repas : pour les deux dernières semaines, celles qu'on regarde ; avant, leurs totaux.
      if (!story || !story.days[ago]) slots.forEach(([[text, label, kcal, protein], mn], i) => {
        const foods = sized ? sized[i] : dishes[i], sums = ago <= 14 ? { foods } : sized ? sumFoods(foods) : { kcal, protein };
        const snap = ago === 1 && SNAPS[id] && (SNAPS[id].at + slots.length) % slots.length === i ? shotMeal(SNAPS[id].photo) : { text, label, ...sums };
        at_(T(key, mn, tz), (x, t) => C.logMeal(x, { clientId: id, ...snap, id: `meal_${id}_${key}_${i + 1}` }, t));
      });
    }
    if (story) storyDay(story, { id, key, ago, tz, at_, seed });

    // Séance
    if (!sick) {
      const t0 = T(key, sessionMin, tz);
      const byCoach = p.format === "presentiel" || coachDays.has(wd);
      const force = (role === "decroche" && ago === 3) || (role === "record" && ago === 1) || (role === "nouvelle" && ago === 1);
      // Celui qui décroche : une seule séance dans sa dernière semaine (forcée il y a 3 jours), rien depuis.
      const skip = (role === "live" && ago === 0) || (role === "decroche" && (ago <= 2 || (ago >= 4 && ago <= 6))) || (role === "record" && ago === 0);
      const roll = rd.next();
      const sRd = rng(hash(`${seed}|${id}|${ago}|seance`));
      if (!skip) at_(t0, (x, t) => {
        const c = x.clients[0];
        const prog = programFor(x, id);
        if (!prog) return x;
        const days = daysOf(x, id);
        const R = rulesOf(x, id);
        // Jours fixes : une séance ne tombe que sur un jour prévu (sauf rattrapage le week-end).
        const sc = prog.schedule;
        if (sc && sc.mode === "fixe" && R.missed !== "rattraper_weekend" && !sc.days.includes(wd)) return x;
        // Rythme souple : l'élève vise un jour sur deux, sans dépasser son quota de la semaine.
        if (sc && sc.mode === "souple" && !force) {
          if (!settled && d - lastSessionDn < 2 && roll > 0.25) return x;
          if (weekCount(d) >= sc.perWeek) return x;
        }
        // Tirage d'assiduité perdu d'avance (borne haute de `adh` ci-dessous) : inutile de calculer la séance.
        const soupleSc = !sc || sc.mode !== "fixe";
        if (!force && !settled && roll >= p.adherence * (soupleSc ? 0.8 : 1) * (d - lastSessionDn <= 1 ? 0.5 : 1)) return x;
        const ag = agenda(c, prog, days, R, t, { decisions: x.decisions });
        if (ag.today.kind !== "seance" || ag.today.inProgress) return x;
        const pl = sharedPlan(c, prog, days, R, t, { decisions: x.decisions, coachName, agenda: ag });
        if (pl.kind !== "seance" || pl.inProgress) return x;
        // Séance légère sans rien à noter (marche, vélo) : l'élève bouge, mais aucune séance « faite » à 0 série.
        if (!byCoach && !pl.items.some(i => i.sets.length)) return x;
        const souple = pl.agenda.schedule.mode === "souple";
        let adh = p.adherence * (souple ? 0.8 : 1) * (pl.optional ? 0.4 : 1) * (d - lastSessionDn <= 1 ? 0.5 : 1);
        if (settled && !pl.optional) adh = 1;
        if (!force && roll >= adh) return x;
        const logId = `log_${id}_${key}`;
        /** @type {{itemId:string, kg:number}|null} */
        let boost = null;
        if (role === "record" && ago === 1) {
          const it = pl.items.find(i => i.unit === "reps" && i.sets.length && isNum(i.sets[0].kg) && i.exerciseId);
          if (it && it.exerciseId) {
            const ex = getExercise(it.exerciseId);
            const inc = ex && ex.incrementKg > 0 ? ex.incrementKg : 2.5;
            boost = { itemId: it.itemId, kg: Math.max(/** @type {number} */ (it.sets[0].kg), bestKg(days, it.exerciseId) + inc) };
          }
        }
        // Sèche en plateau (dernières semaines) : les répétitions tiennent sans grimper, records rares.
        const { sets, end, hard } = makeSets(pl, t, sRd, form + (cutting ? 0 : Math.min(0.4, sessionsDone * 0.01)), boost, cutting);
        if (end + 5 * MIN > now) return x;
        const rpe = clamp(Math.round(6.6 + hard * 0.35 - form * 0.6 + sRd.normal(0, 0.6)), 5, 10);
        let y;
        if (byCoach) {
          const minutes = clamp(Math.round((end - t) / MIN), 20, 120);
          y = C.logSessionForClient(x, { clientId: id, date: key, sessionId: pl.sessionId, minutes, rpe, sets, id: logId, startedAt: t }, end + 5 * MIN);
          if (y !== x && c.billing.formula === "seance") {
            const payAt = T(shift(key, sRd.int(0, 3)), 9 * 60 + 20, tz);
            at_(payAt, (z, tt) => C.markPaid(z, { clientId: id, paymentId: `pay_${logId}` }, tt));
          }
        } else {
          y = C.startSession(x, { clientId: id, id: logId }, t);
          if (y === x) return x;
          if (sets.length) y = C.logSets(y, { clientId: id, logId, sets }, end);
          const withNote = !settled && sRd.chance(0.07);
          const note = withNote ? NOTES[sRd.int(0, NOTES.length - 1)] : null;
          y = C.finishSession(y, { clientId: id, logId, rpe, note: note ? note[0] : undefined }, end + 2 * MIN);
          if (note) at_(T(shift(key, 1), 8 * 60 + 10 + sRd.int(0, 60), tz), (z, tt) => C.markSeen(C.sendMessage(z, { clientId: id, from: "coach", kind: "texte", text: note[1] }, tt), { clientId: id, by: "coach" }, tt));
        }
        if (y !== x) { lastSessionDn = d; sessionsDone++; doneDays.push(d); }
        return y;
      });
    }

    // Habitudes (le soir)
    if (client.habits && !quiet && !sick && rd.chance(settled ? 0.9 : 0.75)) {
      const hm = 21 * 60 + 30 + rd.int(0, 50);
      for (const h of client.habits) { const done = rd.chance(0.72); at_(T(key, hm, tz), (x, t) => C.setHabit(x, { clientId: id, habit: h, done }, t)); }
    }

    // Messages de l'élève et réponses du coach
    const talkOk = p.talk > 0 && !quiet && ago >= (role === "question" ? 4 : role === "decroche" ? 4 : 1) && d > dn(since);
    if (talkOk && rd.chance(p.talk / 7)) {
      const [q, a] = talkBank[talkIdx++ % talkBank.length];
      const tq = T(key, rd.chance(0.3) ? 12 * 60 + 20 + rd.int(0, 40) : 20 * 60 + rd.int(0, 120), tz);
      const tr = rd.chance(0.55) ? T(shift(key, 1), 8 * 60 + 10 + rd.int(0, 90), tz) : tq + rd.int(35, 110) * MIN;
      const ack = rd.chance(0.35) ? rd.pick(ACKS) : "";
      const ackDelay = rd.int(12, 90) * MIN;
      at_(tq, (x, t) => C.sendMessage(x, { clientId: id, from: "eleve", kind: "texte", text: q }, t));
      at_(tr, (x, t) => C.markSeen(C.sendMessage(x, { clientId: id, from: "coach", kind: "texte", text: a }, t), { clientId: id, by: "coach" }, t));
      if (ack) at_(tr + ackDelay, (x, t) => C.markSeen(C.sendMessage(x, { clientId: id, from: "eleve", kind: "texte", text: ack }, t), { clientId: id, by: "eleve" }, t));
    }
    if (role === "question" && ago <= 1) {
      // La question du jour, sans réponse : ce matin si possible, sinon hier soir.
      const dayStart = at(today, 4, 30, tz);
      const want = T(today, 8 * 60 + 5 + rp.int(0, 50), tz);
      const tq = Math.min(want, now - 6 * MIN);
      const late = tq < dayStart;
      if ((ago === 0 && !late) || (ago === 1 && late)) {
        const t = ago === 0 ? tq : T(key, 21 * 60 + 35, tz);
        at_(t, (x, tt) => C.sendMessage(x, { clientId: id, from: "eleve", kind: "texte", text: "Bonjour ! Samedi je suis à un mariage : je décale ma séance à dimanche, et pour les repas je fais comment ce jour-là ?" }, tt));
      }
    }

    // Bilan de la semaine : l'élève répond le soir du jour prévu, le coach valide le lendemain matin
    if (answersBilan) {
      const great = p.bilanWeek === "top" && d === keptDue;
      const sore = p.bilanWeek === "douleur" && d === keptDue;
      const flat = p.bilanWeek === "plateau" && d === keptDue;
      const answers = {
        energy: great ? rd.int(4, 5) : rd.int(2, 5), hunger: rd.int(2, 4), stress: great ? rd.int(1, 2) : rd.int(1, 4), sleep: great ? rd.int(4, 5) : rd.int(2, 5),
        win: flat ? "Toutes mes séances faites, et la force tient au développé couché." : great ? WINS[0] : rd.chance(0.7) ? rd.pick(WINS) : undefined,
        hard: flat ? "Le poids ne bouge plus depuis deux semaines." : sore ? "Le genou a tiré dans les escaliers en milieu de semaine." : great ? undefined : rd.chance(0.5) ? rd.pick(HARDS) : undefined,
      };
      at_(T(key, 20 * 60 + 10 + rd.int(0, 100), tz), (x, t) => {
        const y = C.submitCheckin(x, { clientId: id, answers }, t);
        if (!answers.win || !answers.win.startsWith("Toutes mes séances")) return y;
        // Victoire vraie : pas « toutes mes séances » s'il en manque une dans la semaine revue.
        const chk = y.checkins.find(k => k.clientId === id && /** @type {any} */ (k).submittedAt === t);
        const m = chk && chk.metrics;
        if (!m || (m.planned > 0 && m.done >= m.planned)) return y;
        const win = flat ? "La force tient au développé couché malgré la sèche." : WINS[1 + (hash(`${id}|${key}|victoire`) % (WINS.length - 1))];
        return C.submitCheckin(x, { clientId: id, answers: { ...answers, win } }, t);
      });
    }
    if (!(role === "bilan" && ago === 0)) {
      at_(T(key, 8 * 60 + 40 + rd.int(0, 100), tz), (x, t) => coachBilans(x, id, t, key, kept ? kept.week : "", today, calm));
    }

    // Paiement mensuel
    if (p.billing.formula === "mensuel" && dom(key) === billDay) {
      const late = key === lateKey;
      at_(T(key, 9 * 60 + 5, tz), (x, t) => {
        const label = `Abonnement ${deMois(MOIS[Number(key.slice(5, 7)) - 1])}`;
        const y = C.addPayment(x, { clientId: id, amount: p.billing.price, date: key, status: late ? "en_attente" : "paye", label, id: `pay_${id}_${key}` }, t);
        return C.setBilling(y, { clientId: id, nextDue: nextMonth(key, billDay) }, t);
      });
    }

    // Journée jouée dans l'ordre chronologique (les événements ajoutés en route le sont aussi)
    const dayEnd = at(shift(key, 1), 4, 0, tz);
    for (;;) {
      let bi = -1;
      for (let j = 0; j < evs.length; j++) {
        const e = evs[j];
        if (e.t < dayEnd && (bi < 0 || e.t < evs[bi].t || (e.t === evs[bi].t && e.n < evs[bi].n))) bi = j;
      }
      if (bi < 0) break;
      const e = evs[bi];
      evs.splice(bi, 1);
      if (e.t <= now) w = e.run(w, e.t);
    }
  }
  evs = [];
  if (p.billing.formula === "forfait") w = settleForfait(w, p, now, tz);
  return w;
}

/**
 * Le coach valide les bilans de la veille (et avant) : propositions approuvées ou refusées, réponse personnalisée.
 * `keepWeek` : semaine du bilan laissé à valider au départ (aucun si vide) ; `today` : jour de départ de la démo ;
 * `calm` : semaines qui ne doivent pas être allégées.
 * @param {World} x @param {string} clientId @param {number} t @param {string} key @param {string} keepWeek @param {string} today
 * @param {Set<string>|null} calm
 */
function coachBilans(x, clientId, t, key, keepWeek, today, calm) {
  const c = x.clients.find(cl => cl.id === clientId);
  if (!c) return x;
  let y = x;
  for (const chk of x.checkins) {
    if (chk.clientId !== clientId || chk.status !== "a_valider" || dueOf(c, chk.week) >= key || chk.week === keepWeek) continue;
    y = resolveProposals(y, chk.proposals, t, calm);
    const text = handReply(c, chk, today) || draftFor(y, /** @type {any} */ ({ type: "bilan", clientId, ref: { checkinId: chk.id } }), t);
    y = C.validateCheckin(y, { checkinId: chk.id, reply: text ? { kind: "texte", text } : undefined }, t);
  }
  return y;
}

/**
 * Réponses écrites à la main par le coach aux quatre derniers bilans de Julie (les autres partent du modèle).
 * Chaque réponse : [début si toutes les séances sont faites, début sinon, suite].
 */
const JULIE_REPLIES = [
  ["Julie, j'ai bien lu ton bilan : toutes tes séances, malgré tes horaires.", "Julie, j'ai bien lu ton bilan : une séance de moins, rien de grave avec tes horaires.", "Garde ce créneau de fin de journée, il te va bien. Je ne touche à rien cette semaine."],
  ["Merci pour ton retour : semaine complète, c'est top.", "Merci pour ton retour. La séance manquée, on l'oublie : c'est la régularité sur le mois qui compte.", "Les dernières séries qui piquent, c'est le bon niveau d'effort. Pense à ton litre et demi d'eau les jours de séance."],
  ["Belle semaine, Julie : rien à redire sur la régularité.", "Bonne semaine dans l'ensemble, même avec une séance en moins.", "Ta marche de 30 minutes compte aussi : elle aide pour l'énergie. Pour la course au printemps, ce renforcement est la meilleure base."],
  ["Semaine bouclée, bravo Julie.", "Merci pour ton bilan, Julie. Une semaine chargée, ça arrive.", "Les charges montent doucement, c'est exactement ce qu'on veut. Si le travail déborde, deux séances suffisent : dis-le-moi, j'adapte."],
];
/** @param {Client} c @param {import("../lib/types.js").Checkin} chk @param {string} today  jour de départ de la démo */
function handReply(c, chk, today) {
  if (c.id !== "julie") return "";
  const r = JULIE_REPLIES[Math.floor((dn(today) - dn(dueOf(c, chk.week))) / 7)]; // 0 : le dernier bilan
  if (!r) return "";
  const m = chk.metrics || /** @type {any} */ ({});
  return `${m.planned > 0 && m.done >= m.planned - (m.ahead || 0) ? r[0] : r[1]} ${r[2]}`;
}

/**
 * Le coach tranche les propositions (décision stable, tirée de l'identifiant). `calm` : semaines (lundis) qu'il ne veut
 * pas allégées. @param {World} x @param {string[]} ids @param {number} t @param {Set<string>|null} [calm]
 */
function resolveProposals(x, ids, t, calm) {
  let y = x;
  for (const did of ids || []) {
    const dec = y.decisions.find(d => d.id === did);
    if (!dec || dec.status !== "proposee") continue;
    const pct = dec.kind === "calories" ? 75 : dec.kind === "semaine_allegee" ? (calm && dec.data && calm.has(dec.data.week) ? -1 : 80) : 60;
    y = hash(did) % 100 < pct ? C.approveDecision(y, { decisionId: did }, t) : C.refuseDecision(y, { decisionId: did }, t);
  }
  return y;
}

/**
 * Forfait : les séances notées par le coach remplissent des forfaits de 10 ; le forfait en cours a `used` séances.
 * @param {World} w @param {Persona} p @param {number} now @param {string} tz
 */
function settleForfait(w, p, now, tz) {
  const id = p.id;
  const days = daysOf(w, id);
  const dates = Object.keys(days).sort().filter(k => logsOf(days[k]).some(l => l.by === "coach" && countsForAgenda(l)));
  const total = p.billing.total || 10, used = clamp(p.billing.used || 0, 0, total);
  const since = w.clients[0].since;
  const startIdx = dates.length - used;
  const start = startIdx >= 0 && startIdx < dates.length ? dates[startIdx] : startIdx < 0 ? since : todayOf(w.clients[0], now);
  let y = w;
  for (let i = startIdx; i > -total; i -= total) {
    const date = i >= dates.length ? start : i >= 0 ? dates[i] : since; // forfait neuf, pas encore entamé : acheté aujourd'hui
    const t = Math.min(now, at(date, 20, 0, tz));
    y = C.addPayment(y, { clientId: id, amount: p.billing.price, date, status: "paye", label: `Forfait ${total} séances`, id: `pay_${id}_${date}` }, t);
    if (i < 0) break;
  }
  return C.setBilling(y, { clientId: id, formula: "forfait", sessionsTotal: total, sessionsUsed: used, start }, now);
}

/* ================= État de départ ================= */

/** Cartes voulues au départ (préfixes d'identifiant), par élève. Quatre bilans à valider, de profils contrastés ; Thomas n'a pas répondu au sien. */
const KEEP = /** @type {Record<string, string[]>} */ ({
  nina: ["c-sec-health-"], ines: ["c-q-", "c-bilan-"], antoine: ["c-bilan-", "c-decision-dec_antoine_calories_"],
  thomas: ["c-dec-", "c-act-pay-", "c-bilan-"], karim: ["c-bravo-pr-", "c-bilan-"], emilie: ["c-act-fin-", "c-bilan-"],
  sophie: ["c-act-abs-"],
});
/** @param {Card} c */
const kept = c => (KEEP[c.clientId] || []).some(pre => c.id.startsWith(pre));
/** Bilan gardé à valider ? @param {World} w @param {string} checkinId */
const keptBilan = (w, checkinId) => {
  const chk = w.checkins.find(x => x.id === checkinId);
  return !!chk && (KEEP[chk.clientId] || []).includes("c-bilan-");
};

/** @param {World} w @param {number} now */
const visible = (w, now) => queue(w, now, { all: true }).filter(c => {
  const s = w.cards && w.cards[c.id];
  return !(s && (isNum(s.done) || (isNum(s.snoozedUntil) && s.snoozedUntil > now)));
});

/**
 * Le coach a traité ce qui dépasse l'histoire voulue : la file de départ garde 5 à 8 cartes de types variés.
 * Chaque geste passe par une commande, à un instant passé (jamais dans le futur).
 * @param {World} world @param {number} now
 */
function settle(world, now) {
  let w = world;
  const replies = new Map([...TALK, ...TALK_NUTRI, ...NOTES].map(([q, a]) => [q, a]));
  // Un seul passage : ces gestes ne font naître aucune carte à traiter (vérifié sur 81 jours, 3 heures par jour). La
  // carte groupée des bilans gardés revient sous un autre id (le groupe a changé) : elle reste à valider.
  const cards = visible(w, now).filter(c => !kept(c));
  cards.forEach((card, k) => {
    const cid = card.clientId;
    const ref = card.ref || {};
    const msgAt = (/** @type {string[]} */ ids) => Math.max(0, ...w.messages.filter(m => ids.includes(m.id)).map(m => m.at));
    const base = card.type === "question" ? msgAt(ref.messageIds || []) : card.at;
    const t = Math.min(now, Math.max(base + 4 * MIN, now - 40 * MIN + k * MIN));
    const done = (/** @type {World} */ x) => C.cardDone(x, { cardId: card.id }, t);
    const say = (/** @type {World} */ x, /** @type {string} */ text) => (text ? C.sendMessage(x, { clientId: cid, from: "coach", kind: "texte", text }, t) : x);
    // Carte groupée des bilans : seuls les bilans hors de l'histoire voulue sont traités.
    const group = card.type === "bilan" && Array.isArray(ref.checkinIds);
    const keepIds = group ? ref.checkinIds.filter((/** @type {string} */ x) => keptBilan(w, x)) : [];
    switch (card.type) {
      case "question": {
        const last = w.messages.filter(m => (ref.messageIds || []).includes(m.id)).pop();
        const text = (last && last.text && replies.get(last.text)) || draftFor(w, card, t) || "Merci pour ton message, je regarde ça et je te réponds en détail.";
        w = done(C.markSeen(say(w, text), { clientId: cid, by: "coach" }, t));
        break;
      }
      case "bilan": {
        const ids = (ref.checkinIds || (ref.checkinId ? [ref.checkinId] : [])).filter((/** @type {string} */ x) => !keepIds.includes(x));
        for (const chkId of ids) {
          const chk = w.checkins.find(x => x.id === chkId);
          if (!chk) continue;
          w = resolveProposals(w, chk.proposals, t);
          const text = draftFor(w, /** @type {any} */ ({ type: "bilan", clientId: chk.clientId, ref: { checkinId: chk.id } }), t);
          w = C.validateCheckin(w, { checkinId: chk.id, reply: text ? { kind: "texte", text } : undefined }, t);
        }
        if (!keepIds.length) w = done(w);
        break;
      }
      case "decision":
        w = done(resolveProposals(w, ref.decisionIds || (ref.decisionId ? [ref.decisionId] : []), t));
        break;
      case "bravo":
      case "decrochage":
        w = done(hash(card.id) % 2 || card.type === "decrochage" ? say(w, draftFor(w, card, t)) : w);
        break;
      case "securite":
        // Une douleur des jours passés (la file la garde tant qu'elle n'est pas vue) : Léa l'avait vue le jour même. Rien à
        // écrire maintenant : un message répondrait à la question d'aujourd'hui.
        if (ref.kind === "douleur" && now - card.at > 2 * 86400000) { w = C.cardDone(w, { cardId: card.id, level: card.follow && card.follow.level }, card.at + 60 * MIN); break; }
        if (ref.kind === "sante") w = C.ackHealth(w, { clientId: cid }, t);
        else if (ref.kind === "douleur" || ref.kind === "douleur_longue") w = say(w, draftFor(w, card, t));
        w = done(w);
        break;
      case "activite":
        if (ref.paymentId) w = C.markPaid(w, { clientId: cid, paymentId: ref.paymentId }, t);
        w = done(w);
        break;
      default:
        w = done(w);
    }
  });
  // Antoine : seule la proposition de calories reste à trancher avec son bilan.
  const chk = w.checkins.filter(c => c.clientId === "antoine" && c.status === "a_valider").pop();
  if (chk) for (const did of chk.proposals) if (!did.startsWith("dec_antoine_calories_")) w = C.refuseDecision(w, { decisionId: did }, now - 30 * MIN);
  return w;
}

/* ================= Points d'entrée ================= */

/**
 * Monde de démo complet pour `now`.
 * @param {{seed?:number, now:number, coachName?:string, color?:string, coachPhone?:string}} opts
 * @returns {World}
 */
export function simulate(opts) {
  const seed = opts && Number.isInteger(opts.seed) ? /** @type {number} */ (opts.seed) : 20261220;
  const now = opts && isNum(opts.now) ? Math.floor(opts.now) : 0;
  const tz = DEFAULT_TZ;
  const today = todayOf(/** @type {any} */ ({ timezone: tz }), now);
  // Léa répond « sous 24 h en semaine ».
  /** @type {Coach} */
  const coach = { ...demoCoach(opts && opts.coachName, opts && opts.color, undefined, opts && opts.coachPhone), replyDelay: "sous 24 h en semaine" };
  /** @type {Ctx} */
  const ctx = { seed, now, today, tz, coach, own: coachPrograms(today, tz) };
  const worlds = PERSONAS.map(p => liveClient(p, ctx));
  // Déjà encaissé cette année avant Élan (jauge des seuils) : 2 625 € par mois avant son premier paiement noté dans l'app
  // (21 000 € en décembre) ; rien pour une démo ouverte en début d'année, l'app a déjà toute l'année.
  const firstPaid = worlds.flatMap(x => x.clients[0].billing.payments.map(p => p.date)).sort()[0] || today;
  const months = firstPaid.slice(0, 4) === today.slice(0, 4) ? Number(firstPaid.slice(5, 7)) - 1 : 0;
  if (months > 0) coach.revenueBefore = { [today.slice(0, 4)]: 2625 * months };
  // Les copies des élèves, puis les programmes du coach, une fois (chaque élève qui en suit un l'avait dans son monde).
  // Le monde rendu a ses propres objets : ceux de `ctx.own` servent d'une démo à l'autre (mémo de programs.js).
  const ownIds = new Set(ctx.own.map(p => p.id));
  /** @type {World} */
  let world = {
    v: 1, ns: "demo", seed, createdAt: now, coach,
    clients: worlds.map(x => x.clients[0]),
    programs: [...worlds.flatMap(x => x.programs.filter(p => !ownIds.has(p.id))), ...ctx.own.map(copyProgram)],
    days: Object.fromEntries(worlds.map(x => [x.clients[0].id, x.days[x.clients[0].id]])),
    messages: worlds.flatMap(x => x.messages).sort((a, b) => a.at - b.at),
    checkins: worlds.flatMap(x => x.checkins),
    decisions: worlds.flatMap(x => x.decisions).sort((a, b) => a.at - b.at),
    cards: Object.assign({}, ...worlds.map(x => x.cards)),
    me: { clientId: "julie" },
  };
  world = settle(world, now);
  return world;
}

/**
 * Persona tirée au hasard (graine) pour les tests par propriétés : niveau, programme, assiduité, douleurs, poids…
 * @param {number} seed @param {Partial<Persona>} [over] @returns {Persona}
 */
export function randomPersona(seed, over = {}) {
  const r = rng(hash(`persona|${seed}`));
  const tpl = r.pick(["tpl-fullbody-debutant", "tpl-reprise-douce", "tpl-haut-bas", "tpl-seche-expert", "tpl-renfo-coureur", "tpl-force-5x5", "tpl-perte-poids-circuit", "tpl-mobilite-sante"]);
  const level = r.pick(/** @type {const} */ (["essentiel", "complet", "expert"]));
  const sex = r.pick(/** @type {const} */ (["F", "M"]));
  const fixed = r.chance(0.4);
  /** @type {Persona} */
  const p = {
    id: `p${seed}`, firstName: sex === "F" ? "Alex" : "Sam", lastName: "Test", sex, age: r.int(18, 75), heightCm: r.int(150, 195),
    level, goal: { type: r.pick(/** @type {const} */ (["remise_en_forme", "perte_de_poids", "prise_de_muscle", "force", "course", "sante_bien_etre"])), label: "Objectif" },
    template: tpl, format: r.pick(/** @type {const} */ (["distance", "distance", "presentiel", "hybride"])), days: r.int(10, 45),
    offsets: fixed ? [0, 2, 4].map(o => o - r.int(0, 6)) : undefined, bilanAgo: r.int(0, 6),
    billing: r.chance(0.2) ? { formula: "forfait", price: 400, total: 10, used: r.int(0, 9) } : r.chance(0.2) ? { formula: "seance", price: 50 } : { formula: "mensuel", price: 150 },
    kg: r.range(48, 120), slope: r.range(-1.2, 0.5), plateau: r.chance(0.3) ? r.int(1, 3) : 0, strength: r.range(0.3, 1.5),
    adherence: r.range(0.3, 1), form: r.range(0, 1), weigh: r.range(0, 1), meals: r.range(0, 1), hour: r.pick([6.5, 7, 12.5, 18, 19.5, 21.5]),
    pain: r.chance(0.5) ? { zone: r.pick(["genou", "epaule", "bas_dos", "hanche", "poignet"]), p: r.range(0.05, 0.6), max: r.int(2, 8) } : undefined,
    habits: r.chance(0.3) ? ["Marcher 30 min"] : undefined,
    cycle: sex === "F" && r.chance(0.5) ? { enabled: true, regular: r.chance(0.7), share: r.chance(0.5) ? "phase" : "rien" } : undefined,
    consent: { nutrition: r.chance(0.8), corps: r.chance(0.9) }, talk: r.range(0, 0.8),
  };
  return { ...p, ...over };
}

/**
 * Un seul élève simulé (tests par propriétés) : même mécanique que la démo, dans un monde à lui.
 * @param {Persona} persona @param {{seed?:number, now:number, tz?:string, rules?:Partial<CoachRules>}} opts @returns {World}
 */
export function simulateClient(persona, opts) {
  const seed = Number.isInteger(opts.seed) ? /** @type {number} */ (opts.seed) : 1;
  const tz = opts.tz && validTz(opts.tz) ? opts.tz : DEFAULT_TZ;
  const now = Math.floor(opts.now);
  const coach = demoCoach(undefined, undefined, opts.rules);
  const today = todayOf(/** @type {any} */ ({ timezone: tz }), now);
  const own = coachPrograms(today, tz);
  const w = liveClient(persona, { seed, now, today, tz, coach, own });
  return { ...w, programs: w.programs.map(p => (own.includes(p) ? copyProgram(p) : p)), me: { clientId: persona.id } };
}
