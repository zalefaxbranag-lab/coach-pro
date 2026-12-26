// @ts-check
/**
 * Ce que l'élève note de son cycle, et ce que ça change à la séance du jour. Une seule règle, lue par la séance, l'écran
 * « Mon cycle », la forme du jour et la fiche du coach.
 *
 * C'est ce que l'élève RESSENT qui adapte la séance, jamais le calendrier ni le flux tout seul : aucun effet sûr de la phase du cycle
 * sur la force n'est démontré, et deux personnes au même jour ne vivent pas la même chose.
 * - « Bien » : séance normale. Un signe coché écarte seulement ce qui le gênerait ;
 * - « Moyen » avec un signe, ou « Difficile » : séance adaptée (une série de moins, les charges ne montent pas) ;
 * - « Difficile » avec au moins deux signes forts (crampes, fatigue, mal de tête, flux abondant) : séance douce (marche, mobilité).
 * Un signe écarte aussi des exercices : crampes et ventre gonflé, ce qui force sur le ventre ou l'appuie ; crampes et seins sensibles,
 * les sauts ; bas du dos, les charges qui passent par lui. L'élève garde toujours la main : « Garder la séance normale ».
 * Ce n'est pas un avis médical : des signes qui reviennent forts renvoient vers un médecin ou une sage-femme (`SEE_SOMEONE`).
 * Pur : des données et des phrases, aucun état.
 */
import { impactOf, effortOf } from "./effort.js";
import { joinFr } from "../lib/format.js";

/** @typedef {'crampes'|'fatigue'|'dos'|'ventre'|'seins'|'tete'|'moral'} CycleSign */
/** `level` : posé par la copie du coach (sync/proj.js), qui ne reçoit pas le flux : le niveau tel que calculé chez l'élève. @typedef {{ flow?: 'aucun'|'leger'|'moyen'|'abondant', feel?: 1|2|3, signs?: CycleSign[], level?: 0|1|2 }} CycleNote */
/**
 * level : 0 séance normale, 1 adaptée, 2 douce ; belly, jump, back : ce que la séance écarte ; said : les signes, en mots ;
 * easy : « Moyen », sans signe : séance normale, avec de la réserve.
 * @typedef {{ level:0|1|2, belly:boolean, jump:boolean, back:boolean, feel?:1|2|3, signs:CycleSign[], heavy:boolean, said:string, easy:boolean }} Ease
 */

/** Les signes à cocher : le mot du bouton, et le mot dans une phrase. @type {readonly { id: CycleSign, label: string, said: string }[]} */
export const SIGNS = Object.freeze([
  { id: "crampes", label: "Crampes", said: "crampes" },
  { id: "fatigue", label: "Fatigue", said: "fatigue" },
  { id: "dos", label: "Bas du dos", said: "bas du dos sensible" },
  { id: "ventre", label: "Ventre gonflé", said: "ventre gonflé" },
  { id: "seins", label: "Seins sensibles", said: "seins sensibles" },
  { id: "tete", label: "Mal de tête", said: "mal de tête" },
  { id: "moral", label: "Moral bas", said: "moral bas" },
]);
const IDS = new Set(SIGNS.map(s => s.id));
/** @param {unknown} v @returns {v is CycleSign} */
export const isSign = v => typeof v === "string" && IDS.has(/** @type {CycleSign} */ (v));
/** Signes d'une note, sans doublon ni inconnu, dans l'ordre des boutons. @param {{ signs?: unknown }|null|undefined} note @returns {CycleSign[]} */
export const signsOf = note => { const l = note && Array.isArray(note.signs) ? note.signs : []; return SIGNS.filter(s => l.includes(s.id)).map(s => s.id); };
/** « crampes, fatigue et mal de tête » @param {readonly CycleSign[]} signs */
export const signsSaid = signs => joinFr(SIGNS.filter(s => signs.includes(s.id)).map(s => s.said));

/**
 * Ce que la note du jour demande à la séance ; null : rien de noté. `energy` : l'énergie du jour (1 : basse), quand des signes sont cochés sans ressenti.
 * @param {CycleNote|null|undefined} note @param {number} [energy] @returns {Ease|null}
 */
export function easeOf(note, energy) {
  if (!note) return null;
  const signs = signsOf(note), has = (/** @type {CycleSign} */ id) => signs.includes(id), heavy = note.flow === "abondant";
  const feel = note.feel || (energy === 1 && signs.length ? 1 : undefined);
  if (!feel && !signs.length) return null; // le flux seul ne dit pas comment on se sent
  const strong = [has("crampes"), has("fatigue"), has("tete"), heavy].filter(Boolean).length;
  const level = note.level !== undefined ? note.level : feel === 1 ? (strong >= 2 ? 2 : 1) : feel === 3 ? 0 : signs.length || (feel === 2 && heavy) ? 1 : 0;
  return {
    level: /** @type {0|1|2} */ (level), belly: has("crampes") || has("ventre"), jump: has("crampes") || has("seins"), back: has("dos"),
    ...(feel ? { feel } : {}), signs, heavy, said: signsSaid(signs), easy: feel === 2 && !level,
  };
}

/** Ce qui force sur le ventre (il se plie, se tord ou porte le corps), ou l'appuie contre le sol, un banc ou une barre. */
const BELLY = new Set(["crunch", "crunch-velo", "crunch-oblique", "crunch-poulie", "releve-jambes", "releve-genoux-suspendu", "releve-jambes-suspendu",
  "toes-to-bar", "russian-twist", "bucheron-poulie", "roue-abdos", "hollow", "gainage-planche", "gainage-planche-genoux", "gainage-lateral",
  "gainage-lateral-genoux", "shoulder-taps", "mountain-climbers", "superman", "ytw", "leg-curl", "extension-lombaires", "rowing-poitrine-appuyee",
  "reverse-pec-deck", "hip-thrust", "kettlebell-swing"]);

/** @typedef {'ventre'|'saut'|'dos'} CycleBar */
/**
 * Ce qui écarte cet exercice aujourd'hui, ou null. « dos » : le bas du dos y travaille en premier, ou porte une barre ; jamais une mobilité.
 * @param {{ id:string, zones?:string[], region?:string, equipment?:string[] }|null|undefined} e @param {Ease|null|undefined} ease @returns {CycleBar|null}
 */
export function cycleBar(e, ease) {
  if (!e || !ease) return null;
  if (ease.jump && impactOf(e.id) > 0) return "saut";
  if (ease.belly && BELLY.has(e.id)) return "ventre";
  if (ease.back && e.region !== "mobilite" && effortOf(e.id) > 1) {
    const at = (e.zones || []).indexOf("bas_dos");
    if (at >= 0 && at <= ((e.equipment || []).includes("barre") ? 2 : 1)) return "dos";
  }
  return null;
}
/** Quelque chose à écarter ? @param {Ease|null|undefined} ease */
export const easeBars = ease => !!ease && (ease.belly || ease.jump || ease.back);

/* ================= Les phrases ================= */

/** Début de toute raison venue du cycle : la vie privée s'y accroche (`cycleHushed`). */
const HEAD = "Cycle : ";
/** Règle d'un exercice changé pour ce que l'élève note de son cycle. */
export const CYCLE_RULE = "Ce que l'élève a noté de son cycle : l'exercice qui le gênerait laisse sa place aujourd'hui.";
/** @type {Record<CycleBar, string>} */
const SWAP = { ventre: "sans forcer sur le ventre", saut: "sans saut", dos: "le bas du dos au repos" };
/** @type {Record<CycleBar, string>} */
const GONE = { ventre: "force sur le ventre", saut: "fait sauter", dos: "charge le bas du dos" };
/** « Cycle : Crunch → Insecte mort, sans forcer sur le ventre. » @param {string} name @param {string} to @param {CycleBar} bar @param {string} [tail] */
export const cycleSwap = (name, to, bar, tail = "") => `${HEAD}${name} → ${to}${tail}, ${SWAP[bar]}.`;
/** @param {string} name @param {CycleBar} bar */
export const cycleGone = (name, bar) => `${HEAD}${name} retiré, il ${GONE[bar]}, et rien d'assez doux ne le remplace.`;
/** Ce que la séance écarte, en mots. @param {Ease} ease @returns {string[]} */
const without = ease => [ease.belly && "rien qui force sur le ventre", ease.jump && "pas de saut", ease.back && "le bas du dos au repos"].filter(x => typeof x === "string");
/** @param {string} s */
const up = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Pourquoi la séance est comme ça aujourd'hui, dit à l'élève. `short` : séance courte, ses deux séries restent ; `first` : la toute première,
 * aucune charge n'a encore de quoi monter.
 * @param {Ease} ease @param {{ short?: boolean, first?: boolean, spared?: string }} [o]  spared : ce qui fait mal ailleurs, ménagé aussi
 */
export function cycleWhy(ease, o = {}) {
  const head = ease.said ? `${up(ease.said)} aujourd'hui` : ease.heavy ? (ease.feel === 1 ? "Flux abondant et journée difficile" : "Flux abondant aujourd'hui") : "Journée difficile";
  if (ease.level === 2) return `${head} : séance douce (marche, mobilité), à ton rythme.${o.spared || ""}`;
  const list = [...(o.short ? [] : ["une série de moins"]), ...without(ease), o.first ? "des charges légères" : "les charges ne montent pas"];
  if (ease.level === 1) return `${head} : ${joinFr(list)}.`;
  const w = without(ease);
  return w.length ? `Tu te sens bien : séance normale, ${joinFr(w)}.` : ease.easy ? "Séance normale. Garde de la réserve : arrête chaque série quand tu pourrais encore en faire 2 ou 3." : "Tu te sens bien : séance normale.";
}
/** Pourquoi aucune charge ne monte ces jours-là. */
export const CYCLE_HOLD = "Séance adaptée à ta journée : on garde la même charge.";
/** Une douleur décide déjà du mode : ce que le cycle écarte en plus. @param {Ease} ease */
export const cycleTail = ease => { const w = without(ease); return w.length ? ` Et pour ton cycle : ${joinFr(w)}.` : ""; };

/** Cette raison parle-t-elle du cycle ? @param {{ why?: string, rule?: string }|null|undefined} s */
export const isCycleWhy = s => !!s && (s.rule === CYCLE_RULE || String(s.why || "").startsWith(HEAD));

/* ================= Ce que le coach en lit ================= */

/** @typedef {{ consent?: { cycle?: string }|null }|null|undefined} Sharer */
/** Le coach lit-il comment l'élève se sent, et pourquoi la séance a changé ? @param {Sharer} c */
export const cycleFeltShared = c => !!(c && c.consent && c.consent.cycle === "ressenti");
/** Le coach lit-il le jour du cycle ? @param {Sharer} c */
export const cycleShared = c => !!(c && c.consent && (c.consent.cycle === "phase" || c.consent.cycle === "ressenti"));
/** @type {Record<number, string>} */
const FEEL_SAID = { 1: "difficile", 2: "moyen", 3: "bien" };
/** Le ressenti partagé, en mots : « difficile, crampes et fatigue » ; « » : rien de noté aujourd'hui. @param {{ feel?: number, signs?: readonly CycleSign[] }|null|undefined} v */
export const feltSaid = v => [v && v.feel ? FEEL_SAID[v.feel] : "", signsSaid((v && v.signs) || [])].filter(Boolean).join(", ");
/**
 * Exercice changé pour ce que l'élève a noté de son cycle, sans le partager : son coach lit l'échange, jamais la raison
 * (engine/shared.js, comme `pregnancyHushed`). @param {Sharer} c @param {string} why @param {string} [rule]
 */
export const cycleHushed = (c, why, rule = "") => isCycleWhy({ why, rule }) && !cycleFeltShared(c);

/* ================= Ce qui aide ================= */

/**
 * Un geste simple par signe, sans promesse. La chaleur sur le ventre et le mouvement régulier sont deux des gestes sans médicament les plus
 * étudiés contre les douleurs de règles ; les preuves restent modestes, et l'app le dit avec « souvent ».
 * @type {Readonly<Record<CycleSign, { icon: string, title: string, text: string }>>}
 */
export const TIPS = Object.freeze({
  crampes: { icon: "flame", title: "Chaleur et mouvement doux", text: "Une bouillotte sur le ventre, puis dix minutes de marche : ça soulage souvent." },
  fatigue: { icon: "timer", title: "Des pauses plus longues", text: "Prends 30 s de plus entre les séries. Deux bonnes séries valent mieux que quatre forcées." },
  dos: { icon: "rotate-ccw", title: "Déroule ton dos", text: "Dos rond puis creux, à quatre pattes, une minute avant la séance." },
  ventre: { icon: "footprints", title: "Rien de serré", text: "Une tenue ample à la taille, et une marche tranquille pour commencer." },
  seins: { icon: "circle-check", title: "Un bon maintien", text: "Brassière bien ajustée, et pas de saut aujourd'hui." },
  tete: { icon: "droplet", title: "Bois et ralentis", text: "Un grand verre d'eau, et souffle à chaque effort. Si ça augmente, arrête-toi." },
  moral: { icon: "smile", title: "Dix minutes, puis tu décides", text: "Commence par l'échauffement. Si l'envie ne vient pas, tu t'arrêtes là, et ça compte." },
});
/** Les mêmes, un jour sans charges (repos, séance douce ou déjà faite) : rien sur des séries qu'on ne fera pas. @type {Readonly<Partial<Record<CycleSign, { icon: string, title: string, text: string }>>>} */
export const CALM_TIPS = Object.freeze({
  fatigue: { icon: "moon", title: "Une soirée calme", text: "Couche-toi un peu plus tôt ce soir : le repos fait partie du programme." },
  dos: { icon: "rotate-ccw", title: "Déroule ton dos", text: "Dos rond puis creux, à quatre pattes, une minute, quand tu veux." },
  ventre: { icon: "footprints", title: "Rien de serré", text: "Une tenue ample à la taille, et une marche tranquille." },
  tete: { icon: "droplet", title: "De l'eau et du calme", text: "Un grand verre d'eau, puis une vraie pause. Si ça augmente ou si ça dure, parles-en à un médecin." },
  moral: { icon: "smile", title: "Dix minutes dehors", text: "Une petite marche, sans but. Si l'envie ne vient pas, repose-toi : ça compte aussi." },
});
/**
 * Les conseils du jour, deux au plus : les signes qui pèsent le plus d'abord. `calm` : aucune charge à soulever aujourd'hui.
 * @param {readonly CycleSign[]} signs @param {number} [max] @param {boolean} [calm]
 */
export const tipsFor = (signs, max = 2, calm = false) => SIGNS.filter(s => signs.includes(s.id)).slice(0, max).map(s => ({ id: s.id, ...((calm && CALM_TIPS[s.id]) || TIPS[s.id]) }));

/** Quand en parler : dit dès que des jours difficiles reviennent d'un cycle à l'autre, ou que le flux est abondant. */
export const SEE_SOMEONE = "Des règles qui t'empêchent de vivre normalement, une protection à changer toutes les heures, ou plus de 7 jours de règles : parles-en à un médecin ou à une sage-femme. Ça se prend en charge.";
