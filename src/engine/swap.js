// @ts-check
/**
 * Remplacer un exercice d'office (VE-02, VE-03, VE-15) : une seule règle pour la douleur du jour, une zone à ménager, une
 * articulation, ou le matériel qui manque. Un remplaçant :
 * - ne sollicite JAMAIS une zone à épargner (`avoid` : douleurs du jour à partir du seuil, zones à ménager) ;
 * - n'est jamais plus dur ni plus brutal que l'exercice prévu (`noHarder`, domain/effort.js), même s'il est dans les
 *   alternatives du coach : une marche devient du vélo ou de la mobilité, jamais une course ; et pour ménager une zone, il ne
 *   saute pas (des burpees ne deviennent pas des sauts écartés pour un dos qui fait mal), et l'app ne choisit rien d'exigeant
 *   (`isDemanding`) même à la place d'un exercice exigeant ;
 * - se fait avec le matériel noté par l'élève (`kit`), quand il est connu ;
 * - n'est pas déjà dans la séance du jour, telle que l'élève la voit (`taken`) ;
 * - pour qui débute (`novice`), est la version simple du mouvement, jamais celle d'après : « Pont fessier », pas « une jambe » (EL1-06) ;
 * - n'est pas de ceux que la santé de l'élève ou une séance douce écartent (`ban`, `guardOf`), quelle que soit la raison du
 *   remplacement : un rowing sans élastique ne devient pas un Superman à plat ventre pendant une grossesse, ni un oiseau aux
 *   haltères dans une séance « sans charge ».
 * À choix égal, il laisse aussi tranquille une gêne sous le seuil (`sore`). Rien ne convient : null, l'exercice est retiré
 * et la séance dit pourquoi.
 */
import { EXERCISES, getExercise, alternativesFor, isFeasible, bodyweightVariant, isDemanding, isEasy, onKnees, KNEELING } from "../domain/exercises.js";
import { noHarder, impactOf, effortOf } from "../domain/effort.js";
import { easierFor } from "../domain/beginner.js";
import { pregnancyAvoids, pregnancyLast } from "../domain/pregnancy.js";
import { cycleBar, easeBars } from "../domain/cycle-day.js";

/** @typedef {import("../domain/exercises.js").Exercise} Exercise */
/** @typedef {import("../lib/types.js").Item} Item */
/** @typedef {{ ex:Exercise, byCoach:boolean, soft?:boolean }} Swap  byCoach : choisi par le coach lui-même (`coachPicked`) ; soft : une mobilité douce, dernier recours */
/**
 * bare : débutant (Essentiel) dont le matériel n'est pas connu : ce qui se fait sans matériel d'abord (EN-11) ;
 * gentle : échauffement, bloc de mobilité : un mouvement de mobilité ou un exercice simple sans matériel ;
 * novice : débutant (Essentiel), matériel connu ou non ; ban : jamais ceux-là ; last : seulement si rien d'autre ne convient ; lead : le coach a choisi lui-même les exercices de cette
 * grossesse, ses alternatives à lui passent donc.
 * @typedef {{ avoid?:string[], sore?:string[], kit?:string[]|null, taken?:Set<string>, bare?:boolean, gentle?:boolean } & SwapGuard} SwapOpts
 * @typedef {{ ban?:(e:Exercise) => boolean, last?:(e:Exercise) => boolean, lead?:boolean, novice?:boolean }} SwapGuard
 */

/** Mobilité, ou mouvement simple sans matériel. @param {Exercise} e */
const simple = e => e.region === "mobilite" || (isEasy(e.id) && isFeasible(e.id, []) && !isDemanding(e));
/**
 * Ce qui a sa place dans une séance douce (« marche et mobilité, sans charge ») : la mobilité, la marche, un mouvement facile sans
 * matériel. Ni saut, ni poids, ni effort. @param {Exercise} e
 */
export const isCalm = e => simple(e) && effortOf(e.id) <= 2;
/** Un poids à soulever ? @param {string|null|undefined} id */
export const isLoaded = id => { const e = getExercise(id); return !!e && e.load === "charge"; };
/** Écrit dans la mobilité du programme, mais pas à sa place dans une séance douce : un exercice exigeant, un saut, un poids. @param {string|null|undefined} id */
export const notCalm = id => { const e = getExercise(id); return !!e && (isDemanding(e) || isLoaded(e.id)); };
/**
 * Ce que l'app ne choisit pas, ni ne propose, à cet élève aujourd'hui (ELV-06) : la même règle pour un remplacement d'office,
 * « Remplacer », l'assistant et « Changer l'exercice » chez le coach. Grossesse ou accouchement récent : ce que ses séances écartent.
 * Séance douce : ce qui n'est pas doux (`isCalm`), même si le coach choisit les exercices (`lead`).
 * `ease` : ce que l'élève note de son cycle aujourd'hui (domain/cycle-day.js) ; ce que ses signes écartent ne revient pas comme remplaçant.
 * @param {{ pregnant?: boolean, mode?: string|null, lead?: boolean, novice?: boolean, ease?: import("../domain/cycle-day.js").Ease|null }} o @returns {SwapGuard} vide : rien de particulier
 */
export function guardOf({ pregnant = false, mode = "", lead = false, novice = false, ease = null }) {
  const soft = mode === "legere", easy = novice ? { novice } : {}, bars = easeBars(ease);
  if (!pregnant && !soft && !bars) return easy;
  return { ...easy, ban: e => (pregnant && pregnancyAvoids(e)) || (soft && !isCalm(e)) || (bars && !!cycleBar(e, ease)), last: pregnant ? pregnancyLast : undefined, lead: lead && !soft };
}

/** Mobilité douce, dernier recours : un mouvement simple, sans matériel, dans cet ordre. */
export const SOFT = Object.freeze(["chat-vache", "rotation-thoracique", "cercles-epaules", "mobilite-chevilles", "etirement-nuque", "respiration"]);

/**
 * Mouvements proches qui se font partout (le sol, une chaise, un mur, une marche), quand le même mouvement n'existe pas
 * sans matériel : les mêmes muscles, dans l'ordre. Un mouvement absent d'ici (un curl) n'a pas d'équivalent sans poids :
 * il est retiré, et la séance le dit.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const NEAR = Object.freeze({
  tirage_horizontal: ["superman", "ytw"],
  tirage_vertical: ["superman", "ytw"],
  trapezes: ["ytw", "superman"],
  arriere_epaule: ["ytw", "glissements-muraux"],
  elevations: ["ytw", "glissements-muraux", "cercles-epaules"],
  poussee_verticale: ["pompes-inclinees", "pompes-murales", "pompes-genoux"],
  poussee_horizontale: ["pompes-inclinees", "pompes-genoux", "pompes-murales"],
  ecarte: ["pompes-inclinees", "pompes-genoux", "pompes-murales"],
  triceps: ["pompes-inclinees", "pompes-genoux", "pompes-murales"],
  charniere: ["pont-fessier", "pont-fessier-une-jambe"],
  ischios: ["pont-fessier-une-jambe", "pont-fessier"],
  quadriceps: ["squat-pdc", "assis-debout", "chaise-murale"],
  squat: ["squat-pdc", "assis-debout", "chaise-murale"],
  fente: ["squat-pdc", "assis-debout", "pont-fessier-une-jambe", "chaise-murale", "pont-fessier"],
  hanche_laterale: ["abduction-allongee", "pont-fessier"],
  pont: ["pont-fessier", "pont-fessier-une-jambe"],
  complet: ["squat-pdc", "assis-debout"],
  porte: ["gainage-lateral", "gainage-lateral-genoux", "dead-bug"],
  rotation: ["dead-bug", "gainage-lateral-genoux"],
  cardio: ["marche-rapide", "marche"],
  metabolique: ["jacks-sans-saut", "marche-rapide"],
});
/** Jamais proposé d'office : un exercice à part, que l'élève ou le coach choisit. */
const APART = new Set(["contraction-perinee"]);

/**
 * Ce remplaçant, le coach l'a-t-il choisi lui-même ? Les trois premiers de la bibliothèque sont mis d'office avec chaque exercice (modèles,
 * éditeur) : personne ne les a choisis. Le sien est celui qu'il a ajouté, ou fait passer devant (« Changer l'exercice »). Son nom ne se
 * dit que dans ce cas ; sinon, c'est l'app qui remplace, et elle le dit (RC1-08).
 * @param {{ exerciseId?:string, alternatives?:string[], sub?:{ from?:string }|null }} item une ligne du programme, ou de la séance du jour
 * @param {string|null|undefined} id @returns {boolean}
 */
export function coachPicked(item, id) {
  const alts = Array.isArray(item.alternatives) ? item.alternatives : [], i = id ? alts.indexOf(id) : -1;
  const from = getExercise(item.sub ? item.sub.from : item.exerciseId), given = from ? from.alternatives.slice(0, 3) : [];
  const k = id ? given.indexOf(id) : -1;
  return i >= 0 && (k < 0 || given.slice(0, k).some(x => alts.indexOf(x) > i));
}

/** @param {Exercise} e @param {readonly string[]} zones */
const hits = (e, zones) => zones.length > 0 && e.zones.some(z => zones.includes(z));
/** Gêne sous le seuil : ce qui la sollicite passe après, et un appui sur des genoux sensibles aussi (NE-13). @param {Exercise} e @param {readonly string[]} sore */
const bothers = (e, sore) => hits(e, sore) || (sore.includes("genou") && onKnees(e.id));
/** Sans matériel (un tapis ou une chaise suffisent) ? @param {Exercise} e */
const plain = e => isFeasible(e.id, []);

/**
 * Cherche dans les familles de choix, dans l'ordre : dans la première qui a un candidat, celui qui laisse la gêne tranquille.
 * @param {(() => Swap[])[]} tiers @param {readonly string[]} sore @returns {Swap|null}
 */
function bestOf(tiers, sore) {
  for (const tier of tiers) { const t = tier(); if (t.length) return t.find(x => !bothers(x.ex, sore)) || t[0]; }
  return null;
}
/** Rien d'écarté. */
const never = () => false;
/** Les choix à garder pour la fin passent après, dans chaque famille. @param {(() => Swap[])[]} tiers @param {(e:Exercise) => boolean} last */
const lastly = (tiers, last) => tiers.map(tier => () => { const t = tier(); return t.length > 1 ? [...t.filter(x => !last(x.ex)), ...t.filter(x => last(x.ex))] : t; });

/**
 * Tout ce qui s'approche d'un exercice, rangé : alternatives prévues, même mouvement, puis même région (`sameGear` : ce qui
 * ne demande pas plus de matériel passe d'abord pour un exercice qui se fait hors de la salle). Gardé en mémoire : la
 * bibliothèque ne change pas. @param {string} id @param {string[]} avoid @returns {Exercise[]}
 */
function around(id, avoid) {
  const key = `${id}|${avoid.length > 1 ? [...avoid].sort().join() : avoid[0] || ""}`;
  let l = AROUND.get(key);
  if (!l) { l = alternativesFor(id, avoid, 400, { sameGear: true }); if (AROUND.size > 600) AROUND.clear(); AROUND.set(key, l); }
  return l;
}
/** @type {Map<string, Exercise[]>} */
const AROUND = new Map();

/**
 * Remplaçant d'un exercice. `why` : ce qui le demande, donc jusqu'où chercher :
 * - « douleur » (douleur du jour) : les alternatives du coach, puis celles prévues pour l'exercice ; plus loin seulement si
 *   le matériel est connu (ou pour un débutant, sans matériel) ; sinon une mobilité douce ;
 * - « zone » (zone à ménager, articulation) : les mêmes, puis le même mouvement, la même région du corps, une mobilité douce ;
 * - « materiel » : le même mouvement sans charge, les alternatives, le même mouvement, un mouvement proche (`NEAR`). Jamais
 *   une mobilité à la place d'un renforcement, sauf si c'est une zone à épargner qui écarte le reste.
 * Genou à épargner : un appui sur les genoux (à quatre pattes) seulement si rien d'autre ne convient (NE-13).
 * Pas deux quasi-jumeaux dans la même séance (« Pont fessier » et « Pont fessier une jambe ») quand un autre exercice de la même région
 * convient (RC1-09) ; le choix du coach reste, et le manque de matériel garde ses variantes (les pompes).
 * @param {Item} item @param {'douleur'|'zone'|'materiel'} why @param {SwapOpts} [o] @returns {Swap|null}
 */
export function swapFor(item, why, o = {}) {
  const first = nearest(item, why, o), there = [...(o.taken || [])];
  if (!first || first.byCoach || first.soft || why === "materiel" || EASY_REGIONS.has(first.ex.region) || !there.some(id => twins(id, first.ex.id))) return first;
  const other = nearest(item, why, { ...o, taken: new Set([...there, ...EXERCISES.filter(e => there.some(id => twins(id, e.id))).map(e => e.id)]) });
  const close = !!other && !other.soft && other.ex.region === first.ex.region && effortOf(other.ex.id) <= effortOf(first.ex.id) && (!o.bare || plain(other.ex));
  return close ? other : first;
}
/** L'un est une version de l'autre : « Pont fessier », « Pont fessier une jambe ». @param {string} a @param {string} b */
const twins = (a, b) => a.startsWith(`${b}-`) || b.startsWith(`${a}-`);
/** Marcher au début et à la fin, bouger une épaule de deux façons : rien à éviter là. */
const EASY_REGIONS = new Set(["cardio", "mobilite"]);

/** @param {Item} item @param {'douleur'|'zone'|'materiel'} why @param {SwapOpts} o @returns {Swap|null} */
function nearest(item, why, o) {
  if ((o.avoid || []).includes("genou")) {
    const off = new Set([...(o.taken || []), ...KNEELING]);
    return search(item, why, { ...o, taken: off }) || search(item, why, o);
  }
  return search(item, why, o);
}

/** @param {Item} item @param {'douleur'|'zone'|'materiel'} why @param {SwapOpts} o @returns {Swap|null} */
function search(item, why, o) {
  const avoid = o.avoid || [], sore = o.sore || [], kit = o.kit || null, taken = o.taken || new Set();
  const from = getExercise(item.exerciseId);
  const jumps = why === "materiel" && !avoid.length; // rien à ménager : sauter reste possible (corde à sauter → sauts écartés)
  /** @param {Exercise|undefined} e @returns {e is Exercise} */
  const fits = e => !!e && e.id !== item.exerciseId && !taken.has(e.id) && !hits(e, avoid) && (!kit || isFeasible(e.id, kit))
    && (from ? noHarder(e.id, from.id) : !isDemanding(e)) && (jumps || !impactOf(e.id));
  const ban = o.ban || never;
  /** Pour qui débute : pas la version d'après d'un mouvement dont la version simple convient, ou est déjà dans la séance. @param {Exercise} e */
  const nextUp = e => !!o.novice && !isEasy(e.id) && easierFor(e.id).some(x => isEasy(x.id) && (taken.has(x.id) || fits(x)) && !ban(x));
  const firstOf = (/** @type {(() => Swap[])[]} */ tiers, /** @type {readonly string[]} */ zones) => bestOf(o.last ? lastly(tiers, o.last) : tiers, zones);
  const lib = (/** @type {(Exercise|undefined)[]} */ list) => list.filter(e => fits(e) && !APART.has(e.id) && (why === "materiel" || !isDemanding(e)) && !ban(e) && !nextUp(e))
    .map(e => ({ ex: /** @type {Exercise} */ (e), byCoach: false }));
  // La liste du programme : ce que le coach a choisi lui-même passe tel quel ; ce qui vient de la bibliothèque (un modèle) suit la règle de qui débute.
  const coach = (Array.isArray(item.alternatives) ? item.alternatives : []).map(getExercise).filter(fits).map(ex => ({ ex, byCoach: coachPicked(item, ex.id) }))
    .filter(x => (o.lead || !ban(x.ex)) && (x.byCoach || !nextUp(x.ex)));
  const byCoach = () => coach;
  const soft = () => { const s = firstOf([() => lib(SOFT.map(getExercise))], sore); return s ? { ...s, soft: true } : null; };
  const wide = () => (from ? lib(around(from.id, avoid)) : []);
  if (o.gentle) {
    const easy = (/** @type {Swap} */ x) => simple(x.ex);
    return firstOf([() => coach.filter(easy), () => wide().filter(easy)], sore) || soft();
  }
  if (why === "materiel") {
    const pick = !from ? firstOf([byCoach], sore) : firstOf([
      () => lib([bodyweightVariant(from.id, from.name)]), byCoach,
      () => lib(alternativesFor(from.id, avoid, 80).filter(e => e.pattern === from.pattern || from.alternatives.includes(e.id))),
      () => lib((NEAR[from.pattern] || []).map(getExercise)),
    ], sore);
    // Rien, à cause d'une zone à épargner, d'une grossesse ou d'une séance douce : une mobilité plutôt que rien (le vélo de fin, un pied douloureux).
    return pick || ((avoid.length || o.ban) && swapFor(item, "materiel", { ...o, avoid: [], sore: [], ban: undefined }) ? soft() : null);
  }
  if (o.bare && !kit) {
    const none = firstOf([() => coach.filter(x => plain(x.ex)), () => wide().filter(x => plain(x.ex))], sore);
    if (none) return none;
  }
  const listed = () => (from ? lib(from.alternatives.map(getExercise)) : []);
  return firstOf(why === "zone" ? [byCoach, wide] : kit ? [byCoach, listed, wide] : [byCoach, listed], sore) || soft();
}

/* ---------- Le matériel qui manque, en mots ---------- */

/** « des haltères », « une machine », « un vélo ». @type {Record<string, string>} */
const GEAR = {
  barre: "une barre", halteres: "des haltères", kettlebell: "une kettlebell", banc: "un banc", rack: "un rack", machine: "une machine",
  poulie: "une poulie", barre_traction: "une barre de traction", barres_paralleles: "des barres parallèles", elastique: "un élastique",
  tapis: "un tapis", swiss_ball: "un ballon de gym", medecine_ball: "un médecine-ball", trx: "des sangles", box: "une marche ou un box",
  corde_sauter: "une corde à sauter", roue_abdos: "une roue abdominale", landmine: "un landmine", rameur: "un rameur", velo: "un vélo",
  tapis_course: "un tapis de course", elliptique: "un elliptique", ski_erg: "un ski-erg", battle_rope: "des cordes ondulatoires",
  traineau: "un traîneau", chaise: "une chaise", rouleau: "un rouleau", baton: "un bâton", piscine: "une piscine",
};
/** Ce qui manque pour cet exercice, avec ce matériel : « une barre et un banc ». @param {string|undefined} exId @param {string[]} kit */
export function missingGear(exId, kit) {
  const e = getExercise(exId);
  const need = (e ? e.equipment : []).filter(q => !kit.includes(q) && q !== "tapis" && q !== "chaise").map(q => GEAR[q] || q);
  return need.length > 1 ? `${need.slice(0, -1).join(", ")} et ${need[need.length - 1]}` : need[0] || "du matériel";
}

/* ---------- Les mêmes choix, par raison ---------- */

/**
 * Variante faisable avec le matériel de l'élève (« Je n'ai pas ce matériel »), sans solliciter une zone de `avoid`. null :
 * rien de faisable, l'exercice est retiré pour aujourd'hui.
 * @param {Item} item @param {string[]} kit @param {Set<string>} taken @param {string[]} [avoid] @param {string[]} [sore] @param {SwapGuard} [guard]
 * @returns {Swap|null}
 */
export const equipmentAlternative = (item, kit, taken, avoid = [], sore = [], guard = {}) => swapFor(item, "materiel", { avoid, sore, kit, taken, ...guard });

/**
 * Variante qui épargne les zones à ménager (`avoid`), faisable avec le matériel noté (`kit`, s'il est connu).
 * @param {Item} item @param {string[]} avoid @param {string[]|null} kit @param {Set<string>} taken
 * @param {{ bare?: boolean, gentle?: boolean, sore?: string[] } & SwapGuard} [opts] @returns {Swap|null}
 */
export const zoneSafeAlternative = (item, avoid, kit, taken, opts = {}) => swapFor(item, "zone", { ...opts, avoid, kit, taken });

/**
 * Alternative à un exercice qui ne sollicite aucune zone à éviter (douleur du jour) : celles du coach, celles prévues pour
 * l'exercice, enfin une mobilité douce (`soft`). null : rien ne convient, l'exercice est retiré.
 * @param {Item} item @param {string[]} avoid @param {Set<string>} [taken]
 * @param {{ bare?: boolean, kit?: string[]|null, sore?: string[] }} [opts] @returns {Swap|null}
 */
export const alternativeFor = (item, avoid, taken, opts = {}) => swapFor(item, "douleur", { ...opts, avoid, taken });

/**
 * Remplaçant d'un exercice qui sollicite une zone douloureuse du jour. Échauffement ou bloc de mobilité (`gentle`) : un
 * mouvement doux. @param {Item} it @param {string[]} avoid @param {Set<string>} taken
 * @param {{ kit?: string[]|null, bare?: boolean, gentle?: boolean, sore?: string[] } & SwapGuard} [opts] @returns {Swap|null}
 */
export const painAlternative = (it, avoid, taken, opts = {}) => swapFor(it, "douleur", { ...opts, avoid, taken });
