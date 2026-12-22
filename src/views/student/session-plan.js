// @ts-check
/* Séance guidée : logique pure (étapes, textes de cible, repos, horloges des blocs minutés, récapitulatif).
   Aucun accès au DOM ni à Preact : ce module est testé sous Node (tests/views/e1-session.test.js). */
import { fmtSec, fmtDist, sessionMinutes } from "../../domain/program.js";
import { isPerHand, getExercise, alternativesFor, isFeasible, EQUIPMENT, onKnees } from "../../domain/exercises.js";
import { easierFor } from "../../domain/beginner.js";
import { noHarder } from "../../domain/effort.js";
import { PREGNANCY_RULE } from "../../domain/pregnancy.js";
import { SOFT } from "../../engine/swap.js";
import { cap, num } from "../../lib/format.js";
import { fmtDuration } from "../../lib/dates.js";
import { isRecordSet, doneOf, weekDone, blockLabel, canFinishSession, zonesTon, lightSpares, zoneLe, painListOf, EFFORT_WORDS, effortWord, replacementItem } from "../../engine/index.js";
import * as E from "../../engine/index.js";

/** @typedef {import("../../engine/session.js").TodayPlan} TodayPlan */
/** @typedef {import("../../engine/session.js").PlanItem} PlanItem */
/** @typedef {import("../../engine/session.js").PlanBlock} PlanBlock */
/** @typedef {import("../../engine/session.js").PlanSet} PlanSet */
/** @typedef {import("../../lib/types.js").SetLog} SetLog */
/** @typedef {import("../../lib/types.js").SessionLog} SessionLog */
/** @typedef {import("../../lib/types.js").Item} Item */
/** @typedef {import("../../lib/types.js").Session} Session */
/** @typedef {import("../../lib/types.js").Client} Client */
/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../domain/exercises.js").Exercise} Exercise */

/** @typedef {'series'|'groupe'|'emom'|'amrap'|'intervalles'|'mobilite'|'texte'} StepKind */
/** @typedef {{ key:string, kind:StepKind, block:PlanBlock, items:PlanItem[] }} Step */

const isNum = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);

/* ================= Mots ================= */

/** Ressenti d'une série (Essentiel, Complet). */
export const FEELS = /** @type {const} */ ([
  { value: "facile", label: "Facile" },
  { value: "correct", label: "Correct" },
  { value: "dur", label: "Dur" },
]);
/** Répétitions en réserve (Expert) : 0 à 4 et plus. */
export const RIRS = [0, 1, 2, 3, 4];
/** @param {number} r */
export const rirWord = r => (r <= 0 ? "Plus rien en réserve" : r === 1 ? "1 répétition en réserve" : r >= 4 ? "4 répétitions ou plus en réserve" : `${r} répétitions en réserve`);
/** @param {string|undefined} f */
export const feelWord = f => (f === "facile" ? "Facile" : f === "dur" ? "Dur" : f === "correct" ? "Correct" : "");

/**
 * Effort global de la séance (1 à 10) en mots : l'échelle unique du moteur (`effortWord`, EN-05). Le mot touché en fin
 * de séance est celui que l'historique, le fil et le coach réaffichent.
 * @param {number} n 1..10
 */
export const rpeWord = n => effortWord(n);
/** Essentiel : les cinq mots de l'échelle, enregistrés 2, 4, 6, 8 ou 10. */
export const RPE_SIMPLE = EFFORT_WORDS.map(e => ({ value: e.value, label: e.word }));

/**
 * « Les mots du sport » (ED-09, EQ-04) : le petit lexique ouvert depuis la séance (« ? »), pour qui débute.
 * @type {ReadonlyArray<{ word: string, text: string }>}
 */
export const SPORT_WORDS = Object.freeze([
  { word: "Répétition", text: "Un mouvement fait une fois. Descendre puis remonter, c'est une répétition." },
  { word: "Série", text: "Plusieurs répétitions à la suite, sans pause. Après une série, tu te reposes." },
  { word: "3 séries de 10 répétitions", text: "Tu fais le mouvement 10 fois, tu te reposes un peu, et tu recommences : 3 fois en tout." },
  { word: "Repos", text: "La pause entre deux séries, pour reprendre ton souffle." },
  { word: "Poids", text: "Ce que tu tiens en main : un haltère, une bouteille d'eau… Il se compte en kilos (kg)." },
  { word: "Haltère", text: "Un petit poids qui se tient d'une main. Une bouteille d'eau pleine peut le remplacer." },
  { word: "Échauffement", text: "Quelques minutes de mouvements doux pour préparer ton corps." },
  { word: "Mobilité", text: "Des mouvements lents pour assouplir tes articulations, sans forcer." },
  { word: "Gainage", text: "Tenir une position sans bouger, le ventre serré, pour renforcer le milieu du corps." },
  { word: "Charge", text: "Le poids que tu soulèves : un haltère, une barre, une bouteille d'eau…" },
  { word: "Fourchette", text: "« 10 à 12 répétitions » : tu en fais au moins 10, et jusqu'à 12 si ça va bien." },
  { word: "En réserve", text: "Les répétitions que tu pourrais encore faire à la fin d'une série. « 2 en réserve » : tu t'arrêtes quand tu pourrais en faire encore 2." },
  { word: "Barre", text: "Une longue barre en métal, tenue à deux mains. On peut y ajouter des disques." },
  { word: "Disque", text: "Un poids rond qu'on glisse au bout d'une barre pour l'alourdir." },
  { word: "Banc", text: "Un banc de salle de sport, plat et solide, pour t'allonger ou t'appuyer." },
  { word: "Machine", text: "Un appareil de salle de sport qui guide le mouvement : tu t'assois, tu règles le siège à ta taille, et tu choisis le poids avec une broche glissée dans une pile de plaques." },
  { word: "Poulie", text: "Une machine avec un câble et une poignée, reliés à une pile de poids : tu choisis le poids avec la broche, puis tu tires la poignée." },
  { word: "Full body", text: "En français, « corps entier » : une séance qui fait travailler les jambes, le dos, la poitrine et les bras." },
  { word: "Circuit", text: "Plusieurs exercices faits l'un après l'autre, presque sans pause. Un tour, c'est tous les exercices une fois." },
  { word: "Séance de reprise", text: "Une séance un peu plus légère après deux semaines ou plus sans séance : moins de poids, une série de moins. Ça remonte ensuite, de séance en séance." },
  { word: "Séance prudente", text: "Une séance plus douce quand quelque chose fait mal : pas de poids en plus, et les exercices qui sollicitent la zone sont remplacés. Il y a souvent une série de moins par exercice." },
]);

/**
 * Premiers poids proposés au niveau Essentiel quand rien n'est prévu (EQ-05, ED-11) : « Sans poids » puis de petits
 * poids, selon ce que l'exercice tient en main. null : pas de choix rapides (barre, machine : la saisie s'ouvre).
 * @param {Exercise|null|undefined} ex @returns {number[]|null}
 */
export function kgPicks(ex) {
  if (!ex || ex.load !== "charge") return null;
  if (ex.equipment.includes("kettlebell")) return [4, 6, 8];
  if (ex.equipment.includes("halteres")) return [2, 4, 6];
  return null;
}

/**
 * Ce que contient une séance légère, sans ce qui sollicite une zone douloureuse (VE-05, moteur : `plan.light`) : « Marche
 * et mobilité », « Vélo et mobilité » (une cheville qui fait mal), « Mobilité ». @param {TodayPlan} plan
 */
export const lightWords = plan => cap((plan.light || "marche, mobilité").replace(", ", " et "));

/** « genou », « bas du dos », « arrière de la cuisse » : la zone sans son article. @param {string} zone */
export const zoneWord = zone => zoneLe(zone).replace(/^(?:les? |la |l')/, "");

/** « ton genou », « ton genou et ton épaule » : ce que la séance ménage aujourd'hui, douleurs du jour et sans nouvelles. @param {TodayPlan} plan */
export const sparedWords = plan => zonesTon((plan.pains || painListOf(plan.readiness)).filter(p => p.zone !== "tete"));

/** Ce qu'une séance légère épargne vraiment aujourd'hui (RE-10, moteur : `lightSpares`). @param {TodayPlan} plan */
export const lightSpared = plan => lightSpares(plan.pains || painListOf(plan.readiness));

/**
 * Séance adaptée, en clair dans la séance (EQ-04) : « Séance prudente aujourd'hui, pour ménager ton genou »,
 * « Séance légère aujourd'hui ». « » pour une séance normale.
 * @param {TodayPlan} plan
 */
export function modeWords(plan) {
  if (plan.modeBy === "reprise") return "Séance de reprise : un peu plus légère que d'habitude";
  if (plan.mode === "prudente") return `Séance prudente aujourd'hui${sparedWords(plan) ? `, pour ménager ${sparedWords(plan)}` : ""}`;
  return plan.mode === "legere" ? "Séance légère aujourd'hui" : "";
}

/**
 * Fin d'une séance adaptée (EN-17) : ce que l'élève a fait de bien, jamais un « choix » qu'il n'a pas fait.
 * « Tu as écouté ton genou : bravo. » (douleur du jour) ; sinon « Séance prudente : bravo d'avoir écouté ton corps. ».
 * « » pour une séance normale.
 * @param {TodayPlan} plan
 */
export function endModeLine(plan) {
  if (plan.mode !== "prudente" && plan.mode !== "legere") return "";
  if (plan.modeBy === "reprise") return "Séance de reprise faite : c'est reparti, bravo.";
  if (plan.mode === "prudente" && sparedWords(plan)) return `Tu as écouté ${sparedWords(plan)} : bravo.`;
  return `Séance ${plan.mode === "prudente" ? "prudente" : "légère"} : bravo d'avoir écouté ton corps.`;
}

/**
 * Ce que la séance prudente change vraiment, après « J'ai mal » (EN-04) : « une série de moins » seulement si des séries
 * sont retirées ; une séance courte (version découverte) garde ses séries : « on garde 2 séries par exercice ».
 * @param {{ items: { itemId: string, blockType: string, sets: unknown[], done: number }[] }|null|undefined} before
 * @param {{ items: { itemId: string, blockType: string, sets: unknown[], done: number }[] }|null|undefined} after
 */
export function prudentWords(before, after) {
  const was = new Map((before ? before.items : []).map(it => [it.itemId, it.sets.length]));
  const left = (after ? after.items : []).filter(it => it.sets.length > 0 && it.done < it.sets.length);
  if (left.some(it => (was.get(it.itemId) ?? 0) > it.sets.length)) {
    return "Ta séance passe en mode prudent : une série de moins par exercice, et pas de poids en plus aujourd'hui.";
  }
  const counts = new Set(left.filter(it => it.blockType !== "mobilite").map(it => it.sets.length));
  const k = counts.size === 1 ? [...counts][0] : 0;
  return `Ta séance passe en mode prudent : on garde ${k > 1 ? `${k} séries par exercice` : k === 1 ? "une série par exercice" : "tes séries"}, sans ajouter de poids aujourd'hui.`;
}

/**
 * Avancement d'une séance en exercices (ED-26 : « 2/8 exercices » plutôt que « 6/18 séries ») : exercices dont toutes
 * les séries prévues sont notées (`done`), touchés (`touched`), sur les exercices du jour (`total`). Une seule règle,
 * celle du moteur (`E.planCounts`, NE-07) : les blocs de mobilité ne sont pas des exercices, ils se disent à part
 * (`warm` : « échauffement » dans une séance courte, « mobilité » dans une séance entière ; « 3 exercices +
 * échauffement », « 5 exercices + mobilité »). `warmup` : séance courte (express, version découverte), qui commence par
 * son échauffement ; `warmFirst` : la séance commence par l'échauffement ou la mobilité ; `warmDone` : ils sont faits ;
 * `started` : une série d'exercice est notée ; `moves`, `movesDone` : mouvements d'échauffement ou de mobilité, et ceux
 * qui sont faits (la journée légère n'a qu'eux). Le seul calcul du nombre d'exercices : carte d'Aujourd'hui
 * (`shortCount`), en-tête de la séance, fin de séance. `ids` : les exercices comptés, dans l'ordre (pour dire lequel est
 * à l'écran).
 * @param {{ items: { blockType: string, sets: unknown[], done: number, itemId?: string }[], express?: boolean }|null|undefined} plan
 * @returns {{ done: number, total: number, touched: number, warmup: boolean, warm: string|null, warmFirst: boolean,
 *   warmDone: boolean, started: boolean, ids: string[], moves: number, movesDone: number }}
 */
export function exerciseCount(plan) {
  const items = plan ? plan.items : [];
  const c = E.planCounts(/** @type {any} */ ({ items, express: !!(plan && plan.express), setsPlanned: 0, setsDone: 0 }));
  const short = !!(plan && plan.express);
  return {
    done: c.exercisesDone, total: c.exercises, touched: c.exercisesTouched, warmup: short, warm: c.warm,
    warmFirst: short || (items.length > 0 && E.isWarmBlock(items[0].blockType)), warmDone: c.warmDone,
    started: c.exercisesTouched > 0, ids: c.ids.map(id => String(id || "")), moves: c.moves, movesDone: c.movesDone,
  };
}

/**
 * Séries de travail, pour la fin de séance : sans celles de l'échauffement ni de la mobilité, dites à part (« 6 séries
 * + échauffement »), comme partout ailleurs (`E.setCounts`, NE-06). Le plan du moteur les a déjà comptées
 * (`setsDone`, `setsPlanned`) ; sans elles, les séries `sets` des lignes qui ne sont pas de la mobilité.
 * `planned` n'est jamais sous `done`.
 * @param {{ express?: boolean, setsPlanned: number, setsDone?: number, items: { itemId?: string, blockType: string, sets: unknown[] }[] } | null | undefined} plan
 * @param {{ itemId?: string }[]} sets
 * @returns {{ done: number, planned: number }}
 */
export function workSetsOf(plan, sets) {
  const list = Array.isArray(sets) ? sets : [];
  if (!plan) return { done: list.length, planned: list.length };
  const warm = new Set(plan.items.filter(it => E.isWarmBlock(it.blockType)).map(it => String(it.itemId || "")));
  const done = typeof plan.setsDone === "number" ? plan.setsDone : list.filter(s => !warm.has(String((s && s.itemId) || ""))).length;
  return { done, planned: Math.max(plan.setsPlanned, done) };
}

/**
 * Ce qu'on travaille dans la séance : son focus s'il est écrit (« Squat · développé couché · rowing »), sinon les
 * trois premiers exercices hors échauffement. Les sigles du coach restent tels quels (« Squat · HT au sol », CP-29).
 * @param {Session|undefined} session @param {{ items: { blockType: string, exerciseId?: string, name: string }[] }} plan
 */
export function focusOf(session, plan) {
  const f = session && typeof session.focus === "string" ? session.focus.trim() : "";
  if (f) return f;
  const names = plan.items.filter(i => i.blockType !== "mobilite" && i.exerciseId).slice(0, 3).map(i => i.name);
  return names.map((x, k) => (k ? lowerFirst(x) : x)).join(" · ");
}

/**
 * Ce qu'une séance du programme travaille et sa durée, pour les endroits où seul son nom apparaît (ED-26, Essentiel :
 * « Séance B » ne dit rien) : « Corps entier · 40 min ». Vide si on ne sait ni l'un ni l'autre. `minutes` : la durée prévue
 * ce jour-là (séance prudente, semaine allégée), la même qu'Aujourd'hui.
 * @param {Session|null|undefined} session @param {number} [minutes] @returns {string}
 */
export function sessionAbout(session, minutes) {
  if (!session || !Array.isArray(session.blocks)) return "";
  const items = session.blocks.flatMap(b => (b && Array.isArray(b.items) ? b.items.filter(Boolean).map(it => ({ blockType: b.type, exerciseId: it.exerciseId, name: it.name || "" })) : []));
  const mins = minutes || sessionMinutes(session);
  return [focusOf(session, { items }), mins > 0 ? fmtDuration(mins) : ""].filter(Boolean).join(" · ");
}

/**
 * Les notes d'une séance, tant qu'elles parlent bien d'elle : ni en séance douce, ni quand une grossesse en a changé les exercices
 * ou le « max de tours » (« la prochaine fois, essaie d'en faire un de plus », ELV-06). @param {Session} session @param {TodayPlan|null} plan
 */
export function sessionNotes(session, plan) {
  const amrap = (/** @type {{ type?: string }[]|undefined} */ l) => (l || []).some(b => !!b && b.type === "amrap");
  const other = !!plan && (plan.mode === "legere" || [...plan.substitutions, ...plan.removed].some(x => x.rule === PREGNANCY_RULE) || (amrap(session.blocks) && !amrap(plan.blocks)));
  return other ? "" : session.notes || "";
}

/**
 * La même chose, au fil d'une phrase : « Séance B (corps entier · 40 min) », ou le nom seul si on ne sait rien de plus.
 * @param {string} name @param {Session|null|undefined} session @param {number} [minutes]
 */
export function nameWithAbout(name, session, minutes) {
  const about = sessionAbout(session, minutes);
  return about ? `${name} (${lowerFirst(about)})` : name;
}

/**
 * Première lettre en minuscule, pour la suite d'une phrase (« Développé couché » → « développé couché »), sauf un sigle :
 * un premier mot qui a deux majuscules ou plus reste tel quel (« HT au sol », « SDT roumain », « DC incliné », CP-29).
 * @param {string} x
 */
export function lowerFirst(x) {
  const first = x.split(/[\s'’-]/)[0] || "";
  if ((first.match(/\p{Lu}/gu) || []).length >= 2) return x;
  return x.charAt(0).toLowerCase() + x.slice(1);
}

/**
 * Avancement d'une séance en cours pour la carte d'Aujourd'hui et l'en-tête de la séance : en Essentiel, l'exercice en
 * cours sur le nombre d'exercices (« exercice 2 sur 8 », ED-26) ; séance courte : « échauffement », puis « exercice 1
 * sur 3 » (EN-07) ; séance entière : « mobilité », puis « exercice 1 sur 5 » (NE-07). `opts.warmup` : l'étape affichée
 * est l'échauffement ou la mobilité (en séance) ; sans lui (carte d'Aujourd'hui), l'échauffement (ou la mobilité du
 * début) tant qu'il n'est pas fini et qu'aucune série d'exercice n'est notée. `setsDone` : séries de travail notées. `opts.at` : l'exercice à l'écran
 * (en séance) ; son rang est dit tel quel, même si l'élève est passée au suivant sans finir (« exercice 2 sur 3 », pas
 * « exercice 1 sur 3 » sur le deuxième exercice). Sinon la série en cours (« série 7 sur 18 »).
 * @param {TodayPlan} plan @param {number} setsDone @param {boolean} essentiel @param {{ warmup?: boolean, at?: string }} [opts]
 * @returns {{ text: string, value: number, label: string }}
 */
export function progressWords(plan, setsDone, essentiel, opts = {}) {
  const ec = exerciseCount(plan);
  // Pendant l'échauffement ou la mobilité : le mot, pas un rang (« mobilité », jamais « exercice 1 sur 8 », NE-07).
  const warming = !!ec.warm && (opts.warmup !== undefined ? opts.warmup : ec.warmFirst && !ec.started && !ec.warmDone);
  // Rien que de la mobilité (journée légère : marche et mobilité) : le mot, et la barre avance avec ses mouvements.
  if (plan && !ec.total && !(plan.setsPlanned > 0) && !(setsDone > 0) && ec.warm) {
    const warm = plan.items.filter(it => E.isWarmBlock(it.blockType));
    const all = warm.reduce((t, it) => t + it.sets.length, 0);
    const did = warm.reduce((t, it) => t + Math.min(it.done, it.sets.length), 0);
    return { text: ec.warm, value: all ? did / all : 0, label: ec.warm === "mobilité" ? "Mobilité faite" : "Échauffement fait" };
  }
  if (essentiel && ec.total > 0) {
    const pos = opts.at ? ec.ids.indexOf(opts.at) + 1 : 0;
    return { text: warming ? /** @type {string} */ (ec.warm) : `exercice ${pos > 0 ? pos : Math.min(ec.done + 1, ec.total)} sur ${ec.total}`, value: ec.done / ec.total, label: "Exercices faits" };
  }
  // Séries de travail seulement (`setsPlanned`, `setsDone` du moteur) : « série 1 sur 15 », pas « sur 18 ».
  const planned = Math.max(plan ? plan.setsPlanned : 0, setsDone, 1);
  return { text: warming ? /** @type {string} */ (ec.warm) : `série ${Math.min(setsDone + 1, planned)} sur ${planned}`, value: setsDone / planned, label: "Séries faites" };
}

/**
 * Aucune séance encore faite, même en partie (une séance annulée sans rien noter ne compte pas). `skipLight` : les
 * séances légères (marche et mobilité, en attendant un feu vert médical) ne comptent pas non plus : le mot du coach sur
 * le programme attend la première vraie séance du programme (P2-2).
 * @param {Record<string, {sessions?: SessionLog[]}>|null|undefined} days @param {boolean} [skipLight]
 */
export function noSessionYet(days, skipLight = false) {
  return !Object.values(days || {}).some(d => d && Array.isArray(d.sessions)
    && d.sessions.some(l => l && (l.status === "faite" || (Array.isArray(l.sets) && l.sets.length > 0)) && !(skipLight && l.mode === "legere")));
}

/**
 * Séances d'une semaine, les mêmes mots dans Séances, le Bilan et Progrès (P2-4) : « 0 séance sur 3 », « 1 séance sur
 * 3 », « 4 séances faites (3 prévues) » ; sans séance prévue : « 1 séance faite », « Aucune séance faite ».
 * Semaine pas finie : « 2 séances sur 3, une encore prévue », le total de Séances (`weekTally`, V5C-07).
 * @param {number} done séances qui comptent (`sessionsCounted`) @param {number} planned @param {number} [ahead]
 */
export function sessionsDoneText(done, planned, ahead) {
  if (planned > 0) return weekDone({ done, planned, ahead });
  return done > 1 ? `${done} séances faites` : done === 1 ? "1 séance faite" : "Aucune séance faite";
}

/**
 * Petit titre d'une séance proposée : les mêmes mots sur la carte d'Aujourd'hui et dans l'aperçu (P2-3). « Première
 * séance · version découverte » (CB-13, sauf séance choisie), « Ta première séance, quand tu veux » (rien encore fait),
 * « Version express », « Séance en plus, si tu veux », « Séance choisie », sinon `fallback`.
 * @param {{ express?: boolean, optional?: boolean, discovery?: boolean, clearance?: boolean, talk?: boolean }} plan
 * @param {{ first: boolean, chosen?: boolean, fallback: string }} o
 */
export function sessionEyebrow(plan, { first, chosen, fallback }) {
  if (plan.discovery && !chosen) return "Première séance · version découverte";
  // Feu vert attendu, ou « en parler avant » : jamais « quand tu veux » (EN-09).
  if (first) return plan.clearance || plan.talk ? "Ta première séance, en douceur" : "Ta première séance, quand tu veux";
  if (plan.express) return "Version express";
  if (plan.optional) return "Séance en plus, si tu veux";
  if (chosen) return "Séance choisie";
  return fallback;
}

/** Mot d'une douleur notée de 0 à 10. @param {number} s */
export function painWord(s) {
  if (!(s > 0)) return "Aucune douleur";
  if (s <= 3) return "Gêne légère";
  if (s <= 6) return "Douleur nette";
  if (s <= 8) return "Douleur forte";
  return "Douleur très forte";
}

/* ================= Textes de séries ================= */

/** « 12 kg », ou « 12 kg par haltère » quand la charge se lit dans chaque main (K14). @param {number} kg @param {boolean} [hand] */
export const kgText = (kg, hand) => `${num(kg, 2)} kg${hand ? " par haltère" : ""}`;

/**
 * Une série lisible : « 10 × 42,5 kg », « 12 répétitions », « 45 s », « 200 m en 48 s », « 30 m · 20 kg ».
 * Avec `hand` (charge tenue dans chaque main) : « 10 × 12 kg par haltère ».
 * @param {{reps?:number, kg?:number, sec?:number, m?:number}} s @param {boolean} [hand]
 */
export function setText(s, hand) {
  if (!s) return "";
  const kg = isNum(s.kg) && /** @type {number} */ (s.kg) > 0 ? kgText(/** @type {number} */ (s.kg), hand) : "";
  if (isNum(s.reps)) {
    const r = /** @type {number} */ (s.reps);
    if (r === 0 && !kg) return "Fait";
    return kg ? `${r} × ${kg}` : `${r} ${r > 1 ? "répétitions" : "répétition"}`;
  }
  if (!kg && ((isNum(s.sec) && s.sec === 0 && !isNum(s.m)) || (isNum(s.m) && s.m === 0))) return "Fait";
  if (isNum(s.m)) {
    const d = fmtDist(/** @type {number} */ (s.m));
    const t = isNum(s.sec) && /** @type {number} */ (s.sec) > 0 ? ` en ${fmtSec(/** @type {number} */ (s.sec))}` : "";
    return kg ? `${d}${t} · ${kg}` : `${d}${t}`;
  }
  if (isNum(s.sec)) return kg ? `${fmtSec(/** @type {number} */ (s.sec))} · ${kg}` : fmtSec(/** @type {number} */ (s.sec));
  return kg;
}

/**
 * Une série en mots, sans signe à décoder (niveau Essentiel, ED-09) : « 10 répétitions à 4 kg », « 10 répétitions
 * à 4 kg par haltère » ; le reste comme `setText` (« 12 répétitions » au poids du corps, « 30 s »).
 * @param {{reps?:number, kg?:number, sec?:number, m?:number}} s @param {boolean} [hand]
 */
export function setWords(s, hand) {
  if (!s) return "";
  if (isNum(s.reps) && isNum(s.kg) && /** @type {number} */ (s.kg) > 0 && /** @type {number} */ (s.reps) > 0) {
    const r = /** @type {number} */ (s.reps);
    return `${r} ${r > 1 ? "répétitions" : "répétition"} à ${kgText(/** @type {number} */ (s.kg), hand)}`;
  }
  return setText(s, hand);
}

/**
 * Cible d'un exercice : « 4 × 8–10 · 42,5 kg », « 3 × 45 s », « 20 min ». La fourchette de répétitions vient du
 * programme (si connue), la charge et le nombre de séries viennent du moteur.
 * Niveau Essentiel (`level`), en mots, sans signe à décoder (ED-09, EQ-04) : « 3 séries de 10 à 12 répétitions · 4 kg »,
 * « 3 fois 20 s », « 10 répétitions ».
 * @param {PlanItem} item @param {Item|null|undefined} [prog] @param {number} [count] séries à faire, si ce n'est pas tout le plan
 * @param {string} [level]
 */
export function targetText(item, prog, count, level) {
  prog = progFor(item, prog);
  // Après un remplacement en cours d'exercice : le nombre de séries qui restent sur le nouvel exercice.
  const n = isNum(count) && /** @type {number} */ (count) > 0 ? /** @type {number} */ (count) : item.sets.length;
  const first = item.sets[0] || /** @type {PlanSet} */ ({ set: 1 });
  const words = level === "essentiel";
  let what = "";
  /** Nombre de répétitions lu (« 10 », « 10–12 » ; « 10 à 12 » en mots). */
  let many = false;
  if (item.unit === "reps" || isNum(first.reps)) {
    const range = prog && Array.isArray(prog.reps) ? prog.reps : null;
    const reps = isNum(item.target.reps) ? item.target.reps : first.reps;
    // La fourchette n'a de sens que si la cible du jour est dedans (sinon le moteur a choisi un autre nombre).
    if (range && isNum(reps) && reps >= range[0] && reps <= range[1] && item.target.kind !== "reps") {
      what = range[0] === range[1] ? `${range[0]}` : words ? `${range[0]} à ${range[1]}` : `${range[0]}–${range[1]}`;
      many = range[1] > 1;
    } else if (isNum(reps)) { what = `${reps}`; many = /** @type {number} */ (reps) > 1; }
  } else if (isNum(first.m)) what = fmtDist(/** @type {number} */ (first.m));
  else if (isNum(first.sec)) what = fmtSec(/** @type {number} */ (first.sec));
  const repsUnit = item.unit === "reps" || isNum(first.reps);
  const repsWord = many ? "répétitions" : "répétition";
  let vol = "";
  if (words) {
    if (n > 1) vol = !what ? `${n} séries` : repsUnit ? `${n} séries de ${what} ${repsWord}` : `${n} fois ${what}`;
    else vol = what && repsUnit ? `${what} ${repsWord}` : what;
  } else if (n > 1) vol = what ? `${n} × ${what}` : `${n} séries`;
  else if (what && repsUnit) vol = `${what} ${what === "1" ? "répétition" : "répétitions"}`;
  else vol = what;
  const kg = isNum(first.kg) && /** @type {number} */ (first.kg) > 0 ? kgText(/** @type {number} */ (first.kg), isPerHand(item.exerciseId || "")) : "";
  return [vol, kg].filter(Boolean).join(" · ");
}

/**
 * Valeurs étonnantes avant de noter une série (EQ-22) : plus du double des répétitions prévues (au moins 5 de plus),
 * une charge plus que doublée (au moins 10 kg de plus), une durée plus que triplée ; sans repère, au-delà de 100
 * répétitions, 150 kg ou une heure. Renvoie la question à poser (null : rien d'étonnant).
 * @param {{reps?:number, kg?:number, sec?:number}} v  valeurs tapées
 * @param {{reps?:number, kg?:number, sec?:number}} ref  valeurs prévues
 * @param {boolean} [hand]  charge par haltère
 * @returns {{ title: string, text: string }|null}
 */
export function oddValues(v, ref, hand) {
  const r = ref || {};
  if (isNum(v.reps) && /** @type {number} */ (v.reps) > 0) {
    const p = isNum(r.reps) && /** @type {number} */ (r.reps) > 0 ? /** @type {number} */ (r.reps) : 0;
    if (/** @type {number} */ (v.reps) > (p ? Math.max(2 * p, p + 5) : 100)) {
      return { title: `${v.reps} répétitions, vraiment ?`, text: p ? `Il en était prévu ${p}. Vérifie avant de noter.` : "Vérifie avant de noter." };
    }
  }
  if (isNum(v.kg) && /** @type {number} */ (v.kg) > 0) {
    const p = isNum(r.kg) && /** @type {number} */ (r.kg) > 0 ? /** @type {number} */ (r.kg) : 0;
    if (/** @type {number} */ (v.kg) > (p ? Math.max(2 * p, p + 10) : 150)) {
      return { title: `${kgText(/** @type {number} */ (v.kg), hand)}, vraiment ?`, text: p ? `Il était prévu ${kgText(p, hand)}. Vérifie avant de noter.` : "Vérifie avant de noter." };
    }
  }
  if (isNum(v.sec) && /** @type {number} */ (v.sec) > 0) {
    const p = isNum(r.sec) && /** @type {number} */ (r.sec) > 0 ? /** @type {number} */ (r.sec) : 0;
    if (/** @type {number} */ (v.sec) > (p ? Math.max(3 * p, p + 60) : 3600)) {
      return { title: `${fmtSec(/** @type {number} */ (v.sec))}, vraiment ?`, text: p ? `Il était prévu ${fmtSec(p)}. Vérifie avant de noter.` : "Vérifie avant de noter." };
    }
  }
  return null;
}

/**
 * La prescription du programme qui vaut pour cette ligne (NE-09) : celle du programme, ou, après un remplacement, celle
 * que le moteur a donnée au remplaçant (`replacementItem`). « Mobilité des chevilles, 8 répétitions » remplacée par
 * « Étirement des mollets » se lit « 30 s », comme son minuteur : jamais « 8 répétitions » sur la même ligne.
 * @param {PlanItem} item @param {Item|null|undefined} prog
 * @returns {Item|null}
 */
export function progFor(item, prog) {
  if (!prog) return null;
  if (!item.sub || prog.exerciseId === item.exerciseId) return prog;
  const ex = getExercise(item.exerciseId || "");
  return ex ? replacementItem(prog, ex, /** @type {any} */ ({ type: item.blockType })) : null;
}

/** Prescription d'un exercice sans séries prévues (AMRAP) : « 10 répétitions », « 30 s ». @param {PlanItem} item @param {Item|null|undefined} [prog] */
export function prescText(item, prog) {
  prog = progFor(item, prog);
  const p = prog || /** @type {Partial<Item>} */ ({});
  const reps = Array.isArray(p.reps) ? p.reps : null;
  const kg = isNum(item.target.kg) && /** @type {number} */ (item.target.kg) > 0 ? ` · ${kgText(/** @type {number} */ (item.target.kg), isPerHand(item.exerciseId || ""))}` : "";
  if (reps) return `${reps[0] === reps[1] ? reps[0] : `${reps[0]}–${reps[1]}`} ${reps[1] > 1 ? "répétitions" : "répétition"}${kg}`;
  if (isNum(p.m)) return `${fmtDist(/** @type {number} */ (p.m))}${kg}`;
  if (isNum(p.sec)) return `${fmtSec(/** @type {number} */ (p.sec))}${kg}`;
  return targetText(item, prog);
}

/** Valeurs à noter pour une série « comme prévu ». @param {PlanItem} item @param {number} idx 0-based */
export function plannedValues(item, idx) {
  const s = item.sets[Math.min(idx, item.sets.length - 1)] || /** @type {PlanSet} */ ({ set: idx + 1 });
  /** @type {{reps?:number, kg?:number, sec?:number, m?:number}} */
  const v = {};
  if (isNum(s.reps)) v.reps = s.reps;
  if (isNum(s.kg)) v.kg = s.kg;
  if (isNum(s.sec)) v.sec = s.sec;
  if (isNum(s.m)) v.m = s.m;
  if (v.reps === undefined && v.sec === undefined && v.m === undefined) {
    // Rien de chiffré (consigne libre) : on note « fait » (0), jamais un nombre inventé.
    if (item.unit === "sec") v.sec = isNum(item.target.sec) ? item.target.sec : 0;
    else if (item.unit === "m") v.m = isNum(item.target.m) ? item.target.m : 0;
    else v.reps = isNum(item.target.reps) ? item.target.reps : 0;
  }
  return v;
}

/** Séance ménagée (douleur, reprise, forme basse, feu vert attendu) : ses charges sont un plafond. @param {string|null|undefined} mode */
export const isCareful = mode => mode === "prudente" || mode === "legere";
/**
 * Valeurs proposées pour la prochaine série : celles du moteur, avec la charge réellement utilisée à la série
 * précédente du MÊME exercice (on ne change pas de barre entre deux séries sans le vouloir). Après un remplacement,
 * la charge de l'ancien exercice n'est jamais reprise : cible du nouvel exercice, ou rien en première fois.
 * @param {PlanItem} item @param {SetLog[]} logged  séries déjà notées pour l'exercice du jour (voir itemSets)
 * @param {number} [offset]  séries de la ligne faites avant un remplacement (rang dans le plan du moteur)
 * @param {string} [mode]  mode de la séance : ménagée, ses charges sont un plafond (`isCareful`)
 */
export function nextValues(item, logged, offset = 0, mode = "") {
  const v = plannedValues(item, offset + logged.length);
  const prev = logged[logged.length - 1];
  const carry = !!prev && isNum(prev.kg) && sameExercise(prev, item);
  // Séance prudente ou légère (« J'ai mal » entre deux séries) : jamais plus que ce qu'elle prévoit, même si la série d'avant,
  // faite avant la douleur, était plus lourde (ELV-04).
  if (carry && isNum(v.kg)) v.kg = isCareful(mode) ? Math.min(/** @type {number} */ (prev.kg), /** @type {number} */ (v.kg)) : prev.kg;
  else if (carry && v.kg === undefined && item.unit === "reps" && /** @type {number} */ (prev.kg) > 0) v.kg = prev.kg;
  return v;
}

/**
 * La série a-t-elle été faite sur l'exercice prévu aujourd'hui pour cette ligne ? Après un remplacement, les séries
 * de l'ancien exercice restent sous le même itemId : elles ne comptent ni pour la numérotation ni pour la charge.
 * Une série sans exercice (ancienne donnée) date d'avant le remplacement s'il y en a un.
 * @param {{exerciseId?: string}} s @param {{exerciseId?: string, sub?: unknown}} item
 */
export function sameExercise(s, item) {
  if (!s.exerciseId) return !item.sub;
  return s.exerciseId === item.exerciseId;
}

/**
 * Séries d'une ligne du plan, dans l'ordre : toutes (`all`), celles de l'exercice du jour (`cur`), celles d'un autre
 * exercice (`before` : avant un remplacement), et le nombre de séries prévues pour l'exercice du jour (les séries
 * d'avant le remplacement occupent déjà leur place dans le plan).
 * @param {SessionLog|null|undefined} log @param {PlanItem} item
 * @returns {{ all: SetLog[], cur: SetLog[], before: SetLog[], planned: number }}
 */
export function itemSets(log, item) {
  const all = (log && Array.isArray(log.sets) ? log.sets : []).filter(s => s && s.itemId === item.itemId).sort((a, b) => a.set - b.set);
  const cur = all.filter(s => sameExercise(s, item));
  const before = all.filter(s => !sameExercise(s, item));
  return { all, cur, before, planned: Math.max(0, item.sets.length - before.length) };
}

/**
 * Rang d'une série parmi celles du même exercice sur la même ligne : 1, 2, 3… (le numéro du journal continue après
 * un remplacement ; l'élève, lui, recommence à 1 sur le nouvel exercice).
 * @param {SessionLog|null|undefined} log @param {SetLog} s
 */
export function setRank(log, s) {
  const sets = log && Array.isArray(log.sets) ? log.sets : [];
  return sets.filter(x => x && x.itemId === s.itemId && (x.exerciseId || "") === (s.exerciseId || "") && x.set <= s.set).length || 1;
}

/**
 * Séries d'un autre exercice sur cette ligne, en une ligne : « Presse à cuisses · 1 série ».
 * @param {SetLog[]} before @param {(exerciseId: string|undefined) => string} nameOf
 */
export function beforeText(before, nameOf) {
  /** @type {Map<string, {name: string, n: number}>} */
  const by = new Map();
  for (const s of before) {
    const k = s.exerciseId || "";
    const g = by.get(k) || { name: nameOf(s.exerciseId), n: 0 };
    g.n++;
    by.set(k, g);
  }
  return [...by.values()].map(g => `${g.name} · ${g.n} ${g.n > 1 ? "séries" : "série"}`).join(" ; ");
}

/**
 * Ce qui a été fait la dernière fois, en court : « 10, 10, 9 × 40 kg », « 45 s · 40 s », « 12, 12 répétitions ».
 * @param {{sets?: {kg?:number, reps?:number, sec?:number, m?:number}[]}|null|undefined} last
 */
export function lastText(last) {
  const sets = last && Array.isArray(last.sets) ? last.sets.filter(Boolean) : [];
  if (!sets.length) return "";
  if (sets.every(s => isNum(s.reps))) {
    const kgs = new Set(sets.map(s => (isNum(s.kg) ? s.kg : 0)));
    if (kgs.size === 1) {
      const kg = sets[0].kg;
      const reps = sets.map(s => s.reps).join(", ");
      return isNum(kg) && /** @type {number} */ (kg) > 0 ? `${reps} × ${num(/** @type {number} */ (kg), 2)} kg` : `${reps} ${sets.length === 1 && sets[0].reps === 1 ? "répétition" : "répétitions"}`;
    }
  }
  return sets.map(s => setText(s)).join(" · ");
}

/* ================= Étapes ================= */

/**
 * Découpe la séance en étapes, une chose à la fois : un exercice (séries classiques) ou un bloc entier
 * (superset, circuit, EMOM, AMRAP, intervalles, mobilité, consigne).
 * @param {TodayPlan|null} plan @returns {Step[]}
 */
export function buildSteps(plan) {
  /** @type {Step[]} */
  const steps = [];
  if (!plan) return steps;
  for (const b of plan.blocks) {
    const items = b.items || [];
    if (b.type === "texte") {
      if (b.text) steps.push({ key: `t:${b.id}`, kind: "texte", block: b, items: [] });
      for (const it of items) steps.push({ key: `i:${it.itemId}`, kind: "series", block: b, items: [it] });
      continue;
    }
    if (!items.length) continue;
    if (b.type === "superset" || b.type === "circuit") steps.push({ key: `b:${b.id}`, kind: "groupe", block: b, items });
    else if (b.type === "emom" && isNum(b.minutes)) steps.push({ key: `b:${b.id}`, kind: "emom", block: b, items });
    else if (b.type === "amrap") steps.push({ key: `b:${b.id}`, kind: "amrap", block: b, items });
    else if (b.type === "intervalles" && items.length === 1) steps.push({ key: `b:${b.id}`, kind: "intervalles", block: b, items });
    else if (b.type === "intervalles" || b.type === "emom") steps.push({ key: `b:${b.id}`, kind: "groupe", block: b, items });
    else if (b.type === "mobilite") steps.push({ key: `b:${b.id}`, kind: "mobilite", block: b, items });
    // Superset réduit à un exercice en pleine séance (douleur) : la même étape, l'écran ne saute pas ailleurs.
    else for (const it of items) steps.push({ key: b.alone ? `b:${b.id}` : `i:${it.itemId}`, kind: "series", block: b, items: [it] });
  }
  return steps;
}

/** Séries prévues et faites d'une étape (les séries en plus ne dépassent pas le prévu). @param {Step} step */
export function stepCounts(step) {
  let planned = 0, done = 0, logged = 0;
  for (const it of step.items) {
    planned += it.sets.length;
    done += it.sets.length ? Math.min(it.done, it.sets.length) : 0;
    logged += it.done;
  }
  return { planned, done, logged };
}

/**
 * Sous-titre d'une étape dans le plan : « 1 série sur 4 », « 2 mouvements sur 3 » (mobilité), « Passée » (close sans rien
 * noter : jamais « Fait » à côté de « 0 série sur 3 »).
 * @param {Step} step @param {string} state  état de `stepState`
 */
export function planRowSub(step, state) {
  if (step.kind === "texte") return "Consigne";
  const c = stepCounts(step);
  if (state === "fait" && c.logged === 0) return "Passée";
  if (step.kind === "mobilite") {
    const ok = step.items.filter(it => it.sets.length > 0 && it.done >= it.sets.length).length;
    return doneOf(ok, step.items.length, "mouvement");
  }
  // Ligne changée d'exercice après des séries (douleur en cours de route, EQ-03) : le nouvel exercice compte depuis 0,
  // les séries de l'ancien sont dites à part, jamais comptées pour lui.
  const it0 = step.items.length === 1 ? step.items[0] : null;
  const before = it0 && it0.sub && isNum(it0.before) && it0.before > 0 && c.planned ? Math.min(it0.before, it0.sets.length) : 0;
  if (before) {
    const left = Math.max(0, c.planned - before), mine = Math.max(0, Math.min(it0.done, it0.sets.length) - before);
    const after = `après ${before} ${before > 1 ? "séries" : "série"} ${E.deEx(it0.sub.fromName)}`;
    return left ? `${doneOf(mine, left, "série")} · ${after}` : after;
  }
  return c.planned ? doneOf(c.done, c.planned, "série") : `${c.logged} ${c.logged > 1 ? "séries notées" : "série notée"}`;
}

/** Toutes les séries prévues sont-elles notées (ou l'étape close à la main) ? @param {Step} step @param {Set<string>} [closed] */
export function isStepDone(step, closed) {
  if (closed && closed.has(step.key)) return true;
  if (step.kind === "texte" || step.kind === "amrap") return false;
  return step.items.length > 0 && step.items.every(it => it.sets.length > 0 && it.done >= it.sets.length);
}

/**
 * Index de la première étape à faire. Une consigne ou un AMRAP suivis d'une étape déjà commencée comptent comme faits.
 * -1 : tout est fait.
 * @param {Step[]} steps @param {Set<string>} [closed]
 */
export function firstOpenStep(steps, closed) {
  const started = steps.map(s => stepCounts(s).logged > 0);
  for (let i = 0; i < steps.length; i++) {
    if (isStepDone(steps[i], closed)) continue;
    if ((steps[i].kind === "texte" || steps[i].kind === "amrap") && started.slice(i + 1).some(Boolean)) continue;
    return i;
  }
  return -1;
}

/** État d'une étape pour la liste « Plan de la séance ». @param {Step[]} steps @param {number} i @param {Set<string>} [closed] @returns {'fait'|'en_cours'|'a_faire'} */
export function stepState(steps, i, closed) {
  const s = steps[i];
  if (isStepDone(s, closed)) return "fait";
  const open = firstOpenStep(steps, closed);
  if (open === -1 || i < open) return "fait";
  return stepCounts(s).logged > 0 ? "en_cours" : "a_faire";
}

/**
 * Nom d'un bloc pour l'élève (`blockLabel` du moteur) : les sigles EMOM et AMRAP en Expert seulement, des mots sinon
 * (« Chaque minute · 10 min », « Max de tours · 12 min »). Sans niveau : des mots aussi (jamais de sigle par défaut ici).
 * @param {PlanBlock} block @param {string|undefined} level @param {boolean} [withMinutes]
 */
export const blockName = (block, level, withMinutes) => blockLabel(block.type, level || "essentiel", withMinutes ? block.minutes : undefined);

/**
 * Fin d'un bloc : « Superset fait », « Circuit terminé », « Intervalles faits », « EMOM fait » (Expert). Un bloc EMOM ou
 * AMRAP hors Expert (« Chaque minute fait » ne se dit pas), ou d'un autre type : « Bloc fait ».
 * @param {string} type @param {string|undefined} level @param {'fait'|'terminé'} word
 */
export function blockDoneTitle(type, level, word) {
  const named = type === "superset" || type === "circuit" || type === "intervalles" || ((type === "emom" || type === "amrap") && level === "expert");
  return `${named ? blockLabel(type, level) : "Bloc"} ${word}${type === "intervalles" ? "s" : ""}`;
}

/**
 * Titre d'une étape, selon le niveau de l'élève : « Superset · A, B », « Chaque minute · 10 min » (« EMOM 10 min » en
 * Expert), « Max de tours · 12 min » (« AMRAP 12 min »), « Intervalles · Rameur ».
 * @param {Step} step @param {string} [level]
 */
export function stepTitle(step, level) {
  if (step.kind === "texte") return step.block.id.startsWith("express-") ? "Échauffement" : step.block.id.startsWith("legere-") ? "Activité douce" : "Consigne";
  if (step.kind === "series") return step.items[0].name;
  const names = step.items.map(i => i.name);
  if (step.kind === "groupe" || step.kind === "mobilite") {
    // L'échauffement d'une séance courte porte ce nom, comme sur la carte d'Aujourd'hui (« 3 exercices + échauffement »).
    const head = step.block.warmup ? "Échauffement" : blockName(step.block, level);
    return names.length ? `${head} · ${names.join(", ")}` : head;
  }
  if (step.kind === "emom" || step.kind === "amrap") return blockName(step.block, level, true);
  return `${blockName(step.block, level)} · ${names[0]}`;
}

/**
 * Tour en cours d'un superset ou d'un circuit (0-based) et exercice à faire dans ce tour.
 * @param {Step} step
 * @returns {{ round:number, rounds:number, item:PlanItem|null }}
 */
export function groupPosition(step) {
  const rounds = Math.max(0, ...step.items.map(i => i.sets.length));
  const round = Math.min(...step.items.map(i => i.done));
  if (round >= rounds) return { round: rounds, rounds, item: null };
  const item = step.items.find(i => i.done <= round && i.done < i.sets.length) || null;
  return { round, rounds, item };
}

/* ================= Repos ================= */

/**
 * Ce qui change dans la séance d'un plan à l'autre (remplacements et retraits nouveaux), avec les phrases du moteur.
 * @param {TodayPlan|null|undefined} before @param {TodayPlan|null|undefined} after @returns {string[]}
 */
export function planChanges(before, after) {
  /** @type {string[]} */
  const out = [];
  if (!after) return out;
  const bs = before ? before.substitutions : [], br = before ? before.removed : [];
  for (const s of after.substitutions) { const b = bs.find(x => x.itemId === s.itemId); if (!b || b.to !== s.to) out.push(s.why); }
  for (const r of after.removed) if (!br.some(x => x.itemId === r.itemId)) out.push(r.why);
  return out;
}

/**
 * Étape où se trouve la série, si des séries arrivent d'ailleurs (direct de la démo, dictée, autre appareil) ; et les
 * étapes d'avant restées ouvertes sans rien à noter (échauffement de mobilité, consignes), qu'on considère passées.
 * @param {Step[]} steps @param {{itemId: string}} s @param {Set<string>} [closed]
 * @returns {{ index: number, skip: string[] }}
 */
export function followSet(steps, s, closed) {
  const index = steps.findIndex(st => st.items.some(i => i.itemId === s.itemId));
  if (index < 0) return { index, skip: [] };
  const skip = steps.slice(0, index).filter(st => (st.kind === "mobilite" || st.kind === "texte") && !isStepDone(st, closed) && stepCounts(st).done === 0).map(st => st.key);
  return { index, skip };
}

/**
 * Libellé du ressenti dans la carte de repos : il porte sur la série qui vient d'être faite, pas sur la suivante
 * (annoncée juste au-dessus). « Série 1, c'était : », « Tour 2, c'était : », « Série 3, en réserve : » (Expert).
 * Si l'élève est déjà passé à l'étape suivante (`moved`), « Série 1 » désignerait l'exercice affiché : « Dernière série, c'était : ».
 * @param {number} n  rang de la série dans l'exercice (ou numéro du tour) @param {boolean} round  superset ou circuit
 * @param {string} level @param {boolean} [moved]
 */
export const feelLabel = (n, round, level, moved) =>
  `${moved ? "Dernière série" : `${round ? "Tour" : "Série"} ${Math.max(1, Math.round(n) || 1)}`}, ${level === "expert" ? "en réserve" : "c'était"} :`;

/** Dernière série notée (la plus récente). @param {SessionLog|null|undefined} log @returns {SetLog|null} */
export function lastSet(log) {
  const sets = log && Array.isArray(log.sets) ? log.sets : [];
  let best = null;
  for (const s of sets) if (s && isNum(s.at) && (!best || s.at >= best.at)) best = s;
  return best;
}

/**
 * Repos qui suit la dernière série notée : durée prescrite (exercice, sinon bloc), null si aucun repos n'est prévu
 * (on affiche alors le temps écoulé). Pas de repos dans un tour de superset pas encore fini, ni dans les blocs minutés.
 * @param {SessionLog|null|undefined} log @param {Step[]} steps
 * @returns {{ at:number, sec:number|null, itemId:string, set:number, stepIndex:number }|null}
 */
export function restAfter(log, steps) {
  const last = lastSet(log);
  if (!last) return null;
  const si = steps.findIndex(s => s.items.some(i => i.itemId === last.itemId));
  if (si < 0) return null;
  const step = steps[si];
  if (step.kind === "emom" || step.kind === "amrap" || step.kind === "intervalles" || step.kind === "mobilite") return null;
  const item = /** @type {PlanItem} */ (step.items.find(i => i.itemId === last.itemId));
  if (step.kind === "groupe") {
    if (!step.items.every(i => i.done >= last.set || i.done >= i.sets.length)) return null; // tour pas fini : on enchaîne
    const sec = isNum(step.block.restSec) ? step.block.restSec : isNum(item.restSec) ? item.restSec : null;
    return { at: last.at, sec: sec ?? null, itemId: last.itemId, set: last.set, stepIndex: si };
  }
  return { at: last.at, sec: isNum(item.restSec) ? /** @type {number} */ (item.restSec) : null, itemId: last.itemId, set: last.set, stepIndex: si };
}

/**
 * Temps de repos restant (ms), avec l'ajustement (± 15 s) choisi par l'élève. Négatif : repos terminé.
 * @param {{at:number, sec:number|null}} rest @param {number} adjustSec @param {number} now
 */
export function restLeft(rest, adjustSec, now) {
  if (rest.sec === null) return -Infinity;
  return rest.at + (rest.sec + adjustSec) * 1000 - now;
}

/* ================= Blocs minutés ================= */

/**
 * EMOM : minute en cours (0-based), secondes restantes dans la minute, exercice de la minute.
 * @param {number} minutes @param {number} nItems @param {number} start @param {number} now
 */
export function emomClock(minutes, nItems, start, now) {
  const total = Math.max(1, minutes) * 60;
  const el = Math.max(0, (now - start) / 1000);
  if (el >= total) return { over: true, minute: Math.max(1, minutes), left: 0, itemIdx: 0, total };
  const minute = Math.floor(el / 60);
  return { over: false, minute, left: 60 - (el - minute * 60), itemIdx: minute % Math.max(1, nItems), total };
}

/** AMRAP : temps restant (s). @param {number} minutes @param {number} start @param {number} now */
export function amrapClock(minutes, start, now) {
  const total = Math.max(1, minutes) * 60;
  const el = Math.max(0, (now - start) / 1000);
  return { left: Math.max(0, total - el), over: el >= total, total };
}

/** Tours complets d'un AMRAP (un tour = une série de chaque exercice). @param {PlanItem[]} items */
export const amrapRounds = items => (items.length ? Math.min(...items.map(i => i.done)) : 0);

/**
 * Répétitions en plus à la fin d'un AMRAP (tour incomplet) : réparties dans l'ordre des exercices à répétitions.
 * @param {PlanItem[]} items @param {Item[]} progs  exercices du programme (fourchettes) @param {number} extra
 * @returns {{itemId:string, reps:number, kg?:number}[]}
 */
export function amrapExtra(items, progs, extra) {
  /** @type {{itemId:string, reps:number, kg?:number}[]} */
  const out = [];
  let left = Math.max(0, Math.round(extra));
  for (const it of items) {
    if (left <= 0) break;
    if (it.unit !== "reps") continue;
    const p = progs.find(x => x && x.id === it.itemId);
    const per = p && Array.isArray(p.reps) ? p.reps[1] : isNum(it.target.reps) ? /** @type {number} */ (it.target.reps) : 10;
    const r = Math.min(left, Math.max(1, per));
    /** @type {{itemId:string, reps:number, kg?:number}} */
    const s = { itemId: it.itemId, reps: r };
    if (isNum(it.target.kg) && /** @type {number} */ (it.target.kg) > 0) s.kg = it.target.kg;
    out.push(s);
    left -= r;
  }
  return out;
}

/** Une série d'AMRAP « comme prévu » pour un exercice. @param {PlanItem} item @param {Item|null|undefined} prog */
export function amrapSet(item, prog) {
  /** @type {{itemId:string, reps?:number, kg?:number, sec?:number, m?:number}} */
  const s = { itemId: item.itemId };
  const p = prog || /** @type {Partial<Item>} */ ({});
  if (item.unit === "reps") s.reps = Array.isArray(p.reps) ? p.reps[1] : isNum(item.target.reps) ? item.target.reps : 10;
  else if (item.unit === "m") s.m = isNum(p.m) ? p.m : isNum(item.target.m) ? item.target.m : 100;
  else s.sec = isNum(p.sec) ? p.sec : isNum(item.target.sec) ? item.target.sec : 30;
  if (isNum(item.target.kg) && /** @type {number} */ (item.target.kg) > 0) s.kg = item.target.kg;
  return s;
}

/**
 * @typedef {{ phase:'idle'|'effort'|'recup'|'done', round:number, t:number, pausedAt?:number }} IvState
 * round : numéro (1-based) de l'effort en cours ou du dernier effort fait. t : début de la phase.
 * @typedef {{ rounds:number, workSec?:number, restSec:number }} IvConfig  sans workSec : effort à la distance, fini à la main
 */

/** État de départ : `done` efforts déjà notés. @param {number} done @returns {IvState} */
export const ivIdle = done => ({ phase: "idle", round: done, t: 0 });

/** Lance l'effort suivant. @param {IvState} st @param {number} now @returns {IvState} */
export const ivGo = (st, now) => ({ phase: "effort", round: st.phase === "effort" ? st.round : st.round + 1, t: now });

/**
 * Avance la machine des intervalles jusqu'à `now` (rattrape une mise en veille) et renvoie les efforts terminés à noter.
 * @param {IvState} st @param {IvConfig} cfg @param {number} now
 * @returns {{ state:IvState, logs:{round:number, at:number, sec:number}[] }}
 */
export function ivAdvance(st, cfg, now) {
  /** @type {{round:number, at:number, sec:number}[]} */
  const logs = [];
  let s = st;
  if (s.pausedAt) return { state: s, logs };
  for (let guard = 0; guard < 1000; guard++) {
    if (s.phase === "effort" && isNum(cfg.workSec) && /** @type {number} */ (cfg.workSec) > 0) {
      const end = s.t + /** @type {number} */ (cfg.workSec) * 1000;
      if (now < end) break;
      logs.push({ round: s.round, at: end, sec: /** @type {number} */ (cfg.workSec) });
      if (s.round >= cfg.rounds) { s = { phase: "done", round: s.round, t: end }; break; }
      s = cfg.restSec > 0 ? { phase: "recup", round: s.round, t: end } : { phase: "effort", round: s.round + 1, t: end };
      continue;
    }
    if (s.phase === "recup") {
      const end = s.t + cfg.restSec * 1000;
      if (now < end) break;
      s = { phase: "effort", round: s.round + 1, t: end };
      continue;
    }
    break;
  }
  return { state: s, logs };
}

/**
 * Fin d'un effort à la distance (bouton « Fait ») : note le temps et passe à la récupération.
 * @param {IvState} st @param {IvConfig} cfg @param {number} now
 * @returns {{ state:IvState, log:{round:number, at:number, sec:number}|null }}
 */
export function ivFinishEffort(st, cfg, now) {
  if (st.phase !== "effort") return { state: st, log: null };
  const log = { round: st.round, at: now, sec: Math.max(1, Math.round((now - st.t) / 1000)) };
  if (st.round >= cfg.rounds) return { state: { phase: "done", round: st.round, t: now }, log };
  return { state: cfg.restSec > 0 ? { phase: "recup", round: st.round, t: now } : { phase: "effort", round: st.round + 1, t: now }, log };
}

/** Pause / reprise (le temps passé en pause ne compte pas). @param {IvState} st @param {number} now @returns {IvState} */
export function ivTogglePause(st, now) {
  if (st.phase !== "effort" && st.phase !== "recup") return st;
  if (st.pausedAt) return { phase: st.phase, round: st.round, t: st.t + (now - st.pausedAt) };
  return { ...st, pausedAt: now };
}

/** Secondes restantes de la phase (effort minuté ou récupération) ; écoulées pour un effort à la distance. @param {IvState} st @param {IvConfig} cfg @param {number} now */
export function ivClock(st, cfg, now) {
  const t = st.pausedAt || now;
  const el = Math.max(0, (t - st.t) / 1000);
  if (st.phase === "effort") return isNum(cfg.workSec) ? { left: Math.max(0, /** @type {number} */ (cfg.workSec) - el), elapsed: el, total: /** @type {number} */ (cfg.workSec) } : { left: null, elapsed: el, total: null };
  if (st.phase === "recup") return { left: Math.max(0, cfg.restSec - el), elapsed: el, total: cfg.restSec };
  return { left: null, elapsed: 0, total: null };
}

/* ================= Récapitulatif ================= */

/** Tonnage d'une liste de séries (kg × répétitions). @param {SetLog[]} sets */
export const tonnage = sets => Math.round(sets.reduce((t, s) => t + (isNum(s.kg) && isNum(s.reps) ? /** @type {number} */ (s.kg) * /** @type {number} */ (s.reps) : 0), 0));

/**
 * Record qui a du sens pour l'élève (règle du moteur : exercice chargé ou compté en répétitions, jamais mobilité,
 * respiration, gainage tenu ni cardio).
 * @param {{pr?: boolean, exerciseId?: string}|null|undefined} s
 */
export const isRecord = s => isRecordSet(/** @type {any} */ (s));
/**
 * Nombre de records d'une liste de séries : un par exercice au plus, comme le moteur (trois séries record au squat font
 * « Un record », pas « 3 records »). @param {SetLog[]|null|undefined} sets
 */
export const countRecords = sets => new Set((Array.isArray(sets) ? sets : []).filter(isRecord).map(s => s.exerciseId)).size;

/**
 * Records de la séance, un par exercice (la meilleure série).
 * @param {SessionLog|null|undefined} log @param {(exId: string) => string} nameOf
 * @returns {{exerciseId:string, name:string, text:string}[]}
 */
export function sessionRecords(log, nameOf) {
  /** @type {Map<string, SetLog>} */
  const best = new Map();
  for (const s of log && Array.isArray(log.sets) ? log.sets : []) {
    if (!isRecord(s)) continue;
    const id = s.exerciseId || s.itemId;
    const b = best.get(id);
    const score = (/** @type {SetLog} */ x) => (x.kg || 0) * 1000 + (x.reps || 0) + (x.sec || 0) / 1000;
    if (!b || score(s) > score(b)) best.set(id, s);
  }
  return [...best.entries()].map(([id, s]) => ({ exerciseId: id, name: nameOf(id), text: setText(s) }));
}

/** Minutes écoulées depuis le début (au moins 1). @param {number} startedAt @param {number} now */
export const minutesSince = (startedAt, now) => Math.max(1, Math.round((now - startedAt) / 60000));

/** Chrono « 12:04 » ou « 1:02:04 ». @param {number} sec */
export function clock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}`;
}

/** Arrondi d'une saisie de charge au quart de kilo (comme le moteur). @param {number} v */
export const snapKg = v => Math.round(v * 4) / 4;

/**
 * Ce que l'élève voit après une alerte de sécurité du jour (K1) : titre, conseil du moteur, bouton pour revoir l'écran
 * d'arrêt. Jamais « Continuer la séance ». La ligne sur le coach n'est pas ici : « Alerte envoyée » seulement si le
 * coach la reçoit vraiment (`alertLine` de coach-reach.js, EQ-15), ce que ce module pur ne sait pas.
 * @param {{ kind: string, stopped: boolean, why: string, mother?: boolean }} a
 *   kind : catégorie de l'alerte ; stopped : une séance a été arrêtée ; why : texte de l'agenda ; mother : ses mots ont ouvert l'écran
 *   « maternité » (`stopFor`) : c'est elle qu'on appelle, pas « un médecin ». Dit ici, sur son téléphone, jamais dans l'agenda : son
 *   coach le lit aussi, et la grossesse peut être privée
 * @returns {{ title: string, text: string, again: string, screen: 'autre'|'idees_noires' }}
 */
export function alertView({ kind, stopped, why, mother = false }) {
  const listen = kind === "idees_noires";
  if (mother && !listen) return { title: stopped ? "Séance arrêtée" : "Pas de séance aujourd'hui", text: "Appelle ta maternité aujourd'hui, même si ça passe. Pas de sport avant leur avis.", again: "Revoir les numéros d'urgence", screen: "autre" };
  // Rien n'a été arrêté : le titre dit déjà « Pas de séance aujourd'hui », et « pas d'autre séance » en supposerait une.
  const text = (why || "").replace(/^Séance arrêtée\s*:\s*/i, "").replace(stopped ? /^$/ : /^pas d'autre séance aujourd'hui\.\s*/i, "");
  return {
    title: listen ? "Prends soin de toi" : stopped ? "Séance arrêtée" : "Pas de séance aujourd'hui",
    text: text ? text[0].toUpperCase() + text.slice(1) : "",
    again: listen ? "Revoir les numéros d'écoute" : "Revoir les numéros d'urgence",
    // L'écran d'arrêt général (15, 112, 114) vaut pour tous les signes physiques ; l'écoute (3114) pour les idées noires.
    screen: listen ? "idees_noires" : "autre",
  };
}

/* ================= Remplacer ================= */

/**
 * Ce que propose « Remplacer » : les alternatives prévues (par le coach, ou le programme) puis des idées proches.
 * Jamais l'exercice en cours ni celui d'origine ; aucun exercice qui sollicite une zone à ménager (zones du profil
 * santé, douleur du jour). Une gêne ou une douleur ne passe pas par ici : elle ouvre « J'ai mal » (la douleur notée
 * adapte la séance). Si le profil donne le matériel de l'élève (`client.equipment`), seulement ce qui se fait avec ce
 * matériel ; `byKit` dit que la liste en a été réduite. Sans matériel au profil, rien n'est filtré sur le matériel.
 * « Pas le matériel » : les idées qui demandent le moins de matériel d'abord (sans matériel en tête). « Trop
 * difficile » (`dur`) : le même mouvement en plus facile (`easier`), et pas d'autres idées (souvent plus dures).
 * Genou à ménager ou douloureux : ce qui se fait en appui sur les genoux (« Pompes sur les genoux », à quatre pattes)
 * ne vient jamais en premier ; il passe à part, en dernier (`kneeling`, avec `byCoach` s'il était prévu par le coach),
 * et la feuille dit comment protéger les genoux (NE-13).
 * Grossesse ou accouchement récent, séance douce (ELV-06) : rien parmi les idées de ce que la séance écarte elle-même (un sprint à
 * la place de pas écartés, en attendant l'avis d'un médecin) ; pendant une grossesse, les alternatives du coach restent s'il choisit
 * lui-même les exercices. Séance prudente : les idées de l'app ne sont jamais plus dures que l'exercice à remplacer.
 * @param {PlanItem} item @param {Client} me @param {TodayPlan} plan @param {string} why  'machine'|'materiel'|'dur'
 * @returns {{ coachAlts: Exercise[], others: Exercise[], easier: Exercise[], kneeling: { e: Exercise, byCoach: boolean }[],
 *   avoid: string[], kit: string[]|null, byKit: boolean }}
 */
export function replaceChoices(item, me, plan, why) {
  const cur = item.exerciseId || "";
  const orig = item.sub ? item.sub.from : cur;
  const avoid = avoidZones(me, plan);
  const kit = Array.isArray(me.equipment) ? me.equipment.filter(q => typeof q === "string") : null;
  const guard = E.guardFor(me, plan), mild = (/** @type {Exercise} */ e) => !guard.ban || !guard.ban(e);
  const okBase = (/** @type {Exercise} */ e) => e.id !== cur && e.id !== orig && !e.zones.some(z => avoid.includes(z));
  // Une zone à épargner : jamais une idée plus dure, ni avec plus de chocs, que l'exercice à remplacer (VE-02).
  const calm = (/** @type {Exercise} */ e, tight = avoid.length > 0) => !tight || !getExercise(orig || cur) || noHarder(e.id, orig || cur);
  const prudent = avoid.length > 0 || (!!plan && plan.mode === "prudente");
  const fits = (/** @type {Exercise} */ e) => !kit || isFeasible(e.id, kit);
  const planned = /** @type {Exercise[]} */ ((Array.isArray(item.alternatives) ? item.alternatives : []).map(getExercise).filter(e => e && okBase(e) && calm(e) && (mild(e) || guard.lead)));
  const coachAlts = planned.filter(fits);
  // Avec un matériel, ou une séance qui écarte des exercices, toute la liste du même mouvement ou de la même région : le filtre peut en écarter beaucoup.
  const pool = alternativesFor(orig || cur, avoid, kit || guard.ban ? Infinity : 14).filter(e => okBase(e) && calm(e, prudent) && mild(e) && !planned.some(c => c.id === e.id));
  let others = pool.filter(fits);
  // Séance douce, rien autour de l'exercice prévu : les mobilités que la séance choisirait elle-même.
  if (!others.length && plan && plan.mode === "legere") others = /** @type {Exercise[]} */ (SOFT.map(getExercise)).filter(e => okBase(e) && mild(e) && fits(e));
  // Pas le matériel : ce qui en demande le moins d'abord (le tapis et la chaise sont toujours là), dans l'ordre sinon.
  if (why === "materiel") others = others.map((e, i) => ({ e, i, g: gearNeeded(e) })).sort((a, b) => a.g - b.g || a.i - b.i).map(x => x.e);
  const byKit = !!kit && (planned.length > coachAlts.length || pool.slice(0, 8).some(e => !fits(e)));
  const easier = why === "dur" ? easierFor(cur).filter(e => okBase(e) && fits(e) && mild(e)) : [];
  /** @type {{ e: Exercise, byCoach: boolean }[]} */
  const kneeling = [];
  /** Sans ce qui se fait en appui sur les genoux, mis à part (genou à ménager ou douloureux). @param {Exercise[]} list @param {boolean} byCoach */
  const apart = (list, byCoach) => {
    if (!avoid.includes("genou")) return list;
    for (const e of list) if (onKnees(e.id) && !kneeling.some(k => k.e.id === e.id)) kneeling.push({ e, byCoach });
    return list.filter(e => !onKnees(e.id));
  };
  const mine = apart(coachAlts, true);
  return { coachAlts: mine, others: why === "dur" ? [] : apart(others.slice(0, 8), false), easier: apart(easier, false), kneeling, avoid, kit, byKit };
}

/**
 * Zones à épargner aujourd'hui : celles du profil santé (zones à ménager), toutes les douleurs du jour (VE-04), et les
 * douleurs fortes d'un jour d'avant sans nouvelles (VE-01) ou pas encore examinées (ELV-08). @param {Client} me @param {TodayPlan} plan @returns {string[]}
 */
export function avoidZones(me, plan) {
  const pain = [...painListOf(plan ? plan.readiness : null), ...((plan && plan.ask) || []), ...((plan && plan.exam) || [])].map(p => p.zone).filter(z => z !== "tete");
  const health = (me && me.health && Array.isArray(me.health.zones) ? me.health.zones : []).map(z => z && z.zone).filter(Boolean);
  return [...new Set([...health, ...pain])];
}

/** Ce qu'il faut savoir d'un exercice en appui sur les genoux quand le genou est à ménager ou douloureux (NE-13). */
export const KNEE_PAD = "Appui sur les genoux : pose-les sur un coussin ou un tapis plié.";

/** Matériel à prévoir pour un exercice (le tapis ou le sol, et une chaise, sont toujours là). @param {Exercise} e */
const gearNeeded = e => e.equipment.filter(x => x !== "tapis" && x !== "chaise").length;

/** Toujours là, comme dans les situations du mode solo (onboarding-solo.js) : le sol ou un tapis, une chaise, une marche, un bâton. */
const HOME = ["tapis", "chaise", "box", "baton"];
/**
 * Matériel en un geste, dans « Remplacer › Pas le matériel » quand l'élève ne l'a jamais dit (ED-12) : retenu dans
 * `client.equipment` (la clé du mode solo) pour les séances suivantes. Mêmes listes que les situations du mode solo.
 * @type {ReadonlyArray<{ id: string, label: string, sub: string, kit: string[] }>}
 */
export const KIT_CHOICES = Object.freeze([
  { id: "rien", label: "Rien de spécial", sub: "Le sol, une chaise, une marche", kit: [...HOME] },
  { id: "elastique", label: "Un élastique", sub: "Une bande de résistance", kit: ["elastique", ...HOME] },
  { id: "halteres", label: "Des haltères", sub: "Ou des bouteilles d'eau", kit: ["halteres", ...HOME] },
  { id: "halteres-elastique", label: "Haltères et élastique", sub: "Un peu de tout", kit: ["halteres", "elastique", ...HOME] },
  { id: "salle", label: "Une salle de sport", sub: "Machines, barres, haltères", kit: ["barre", "halteres", "kettlebell", "banc", "rack",
    "machine", "poulie", "barre_traction", "barres_paralleles", "elastique", "tapis", "swiss_ball", "medecine_ball", "trx", "box",
    "corde_sauter", "roue_abdos", "landmine", "rameur", "velo", "tapis_course", "elliptique", "ski_erg", "battle_rope", "chaise",
    "rouleau", "baton"] },
].map(c => ({ ...c, kit: c.kit.filter(id => EQUIPMENT.some(e => e.id === id)) })));

/**
 * Raison proposée d'office dans « Remplacer » : « Machine prise » en salle (suivi en présentiel ou matériel de salle
 * noté), « Pas le matériel » à la maison et pour un suivi à distance (ED-12).
 * @param {Client} me @returns {'machine'|'materiel'}
 */
export function defaultReason(me) {
  if (me.format === "presentiel" || me.format === "hybride") return "machine";
  if (Array.isArray(me.equipment)) return me.equipment.includes("machine") || me.equipment.includes("poulie") ? "machine" : "materiel";
  return me.format === "distance" || (me.level || "essentiel") === "essentiel" ? "materiel" : "machine";
}

/**
 * Le matériel noté, en mots courts : « Rien de spécial », « Des haltères », « Haltères, Banc » (le sol, la chaise, la
 * marche et le bâton vont sans dire).
 * @param {string[]} kit
 */
export function kitWords(kit) {
  const k = [...new Set(Array.isArray(kit) ? kit : [])].sort();
  const preset = KIT_CHOICES.find(c => c.kit.length === k.length && [...c.kit].sort().every((x, i) => x === k[i]));
  if (preset) return preset.label;
  // Dans l'ordre de la liste du matériel (« Haltères, Banc »), le sol, la chaise, la marche et le bâton allant sans dire.
  const extra = EQUIPMENT.filter(e => k.includes(e.id) && !HOME.includes(e.id)).map(e => e.label);
  return extra.length ? extra.join(", ") : KIT_CHOICES[0].label;
}

/**
 * Message quand « Remplacer » n'a rien à proposer : il dit pourquoi (matériel, zones à ménager), puis l'issue.
 * @param {boolean} byKit @param {number} avoidCount
 */
export function noReplaceText(byKit, avoidCount) {
  const why = byKit && avoidCount > 0 ? " ne se fait avec ton matériel en ménageant tes zones sensibles"
    : byKit ? " ne se fait avec ton matériel"
      : avoidCount > 0 ? " ne ménage tes zones sensibles" : " ne convient";
  return `Aucun exercice proche${why}. Tu peux le retirer pour aujourd'hui.`;
}

/* ================= Terminer ================= */

/**
 * Texte du moteur coupé pour une boîte de dialogue : la première phrase en titre, le reste en texte.
 * « Tu n'as noté aucune série. Reprends la séance… » → titre « Tu n'as noté aucune série. », texte « Reprends… ».
 * @param {string} why @returns {{ title: string, text: string }}
 */
export function splitWhy(why) {
  const t = String(why || "").trim();
  const m = /^(.+?[.?!])\s+(\S[\s\S]*)$/.exec(t);
  return m ? { title: m[1], text: m[2] } : { title: t, text: "" };
}

/**
 * Avant l'écran de fin (effort ressenti) : le moteur accepte-t-il de terminer (`canFinishSession`) ? Rien de noté alors
 * qu'il y avait des exercices à noter : `empty`, et la vue propose « Reprendre » ou « Annuler la séance » (elle ne
 * comptera pas, la séance prévue reste à faire). `none` : plus de séance en cours (terminée ailleurs).
 * @param {World} w @param {string} clientId @param {number} now @param {string} logId
 * @returns {{ kind: 'ok', title: string, text: string } | { kind: 'empty'|'none', title: string, text: string }}
 */
export function finishGate(w, clientId, now, logId) {
  const can = canFinishSession(w, clientId, now, logId);
  if (can.ok) return { kind: "ok", title: "", text: "" };
  return { kind: "reason" in can && can.reason === "empty" ? "empty" : "none", ...splitWhy(can.why) };
}

/**
 * Ce qu'il reste à dire de la forme du jour : `what` (« énergie, douleur ») et `asks` (« deux questions »). Une nuit dictée, une
 * douleur déjà dite ne se redemandent pas. @param {import("../../lib/types.js").Readiness|null|undefined} r
 */
export function formLeft(r) {
  const what = [r && r.sleep ? "" : "sommeil", r && r.energy ? "" : "énergie", E.painAnswered(r) ? "" : "douleur"].filter(Boolean);
  return { what: what.join(", "), asks: ["", "une question", "deux questions", "trois questions"][what.length] };
}
