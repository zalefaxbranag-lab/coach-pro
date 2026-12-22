// @ts-check
/* Accueil « Je m'entraîne sans coach » : choix du programme et construction du monde solo. Pur et testable (aucun DOM,
   aucune horloge : `now` arrive en argument). Le monde solo n'a pas de coach (`coach: null`) ; l'élève est `me`.
   Le matériel déclaré compte pour de vrai : chaque exercice infaisable est remplacé par sa première alternative
   faisable (`feasibleAlternative`), à défaut par un exercice proche faisable au poids du corps (`STAND_INS`), dit en
   une ligne sur la carte du programme, et le matériel reste dans le profil (`client.equipment`, pour la feuille
   « Remplacer »). Le rythme voulu compte aussi : un programme à jours fixes qui en demande plus passe en jours libres
   au rythme choisi (jamais plus de séances que prévu). Le programme présélectionné respecte les deux. Le questionnaire santé
   aussi (ELV-06) : une grossesse n'a que les programmes les plus doux, et les minutes sont celles de ses séances à elle. */
import { emptyWorld, upsertProgram } from "../../lib/store.js";
import { TEMPLATES, getTemplate } from "../../domain/templates.js";
import { GOALS, programSummary, itemsOf } from "../../domain/program.js";
import { EQUIPMENT, getExercise, isFeasible, feasibleAlternative } from "../../domain/exercises.js";
import { noHarder } from "../../domain/effort.js";
import { swapFor, NEAR as STAND_INS } from "../../engine/swap.js";
import { HEALTH_IDS, UNSURE, isAnswered, splitForm } from "../../domain/health.js";
import { pregnancyAvoids, pregnancyFit, pregnancyLast } from "../../domain/pregnancy.js";
import { isCareZone } from "../../domain/zones.js";
import * as E from "../../engine/index.js";
import { clean } from "../../lib/format.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */
/** @typedef {'salle'|'halteres'|'corps'} EquipPreset */

/** Expérience → niveau de suivi. */
export const EXPERIENCE = /** @type {{ value: Level, label: string, sub: string, icon: string }[]} */ ([
  { value: "essentiel", label: "Je débute", sub: "Des séances simples, l'essentiel à noter.", icon: "footprints" },
  { value: "complet", label: "Je m'entraîne régulièrement", sub: "Le pourquoi de chaque charge, tes repos et tes repas.", icon: "dumbbell" },
  { value: "expert", label: "Je suis confirmé·e", sub: "Tout le détail : répétitions en réserve (RIR) et tonnage.", icon: "trophy" },
]);

/** Icône de chaque objectif. @type {Record<GoalType, string>} */
export const GOAL_ICON = {
  remise_en_forme: "activity", perte_de_poids: "scale", prise_de_muscle: "dumbbell", force: "zap",
  course: "footprints", sante_bien_etre: "heart", performance: "medal",
};

/** Ce qui est sous la main partout (comme le suppose la bibliothèque) : tapis, chaise. */
const ALWAYS = ["tapis", "chaise"];
/** Matériel de chaque situation. @type {Record<EquipPreset, string[]>} */
export const EQUIP_PRESETS = {
  salle: ["barre", "halteres", "kettlebell", "banc", "rack", "machine", "poulie", "barre_traction", "barres_paralleles", "elastique",
    "tapis", "swiss_ball", "medecine_ball", "trx", "box", "corde_sauter", "roue_abdos", "landmine", "rameur", "velo", "tapis_course",
    "elliptique", "ski_erg", "battle_rope", "chaise", "rouleau", "baton"],
  halteres: ["halteres", "tapis", "chaise", "box", "baton"],
  corps: ["tapis", "chaise", "box", "baton"],
};
export const EQUIP_CHOICES = /** @type {{ value: EquipPreset, label: string, sub: string, icon: string }[]} */ ([
  { value: "salle", label: "Salle de sport", sub: "Machines, barres, haltères, cardio.", icon: "dumbbell" },
  { value: "halteres", label: "Haltères à la maison", sub: "Des haltères, une chaise, une marche.", icon: "house" },
  { value: "corps", label: "Poids du corps", sub: "Juste un tapis, où tu veux.", icon: "person-standing" },
]);
/** Matériel en plus, à cocher (maison). */
export const EQUIP_EXTRAS = ["banc", "elastique", "kettlebell", "barre_traction", "trx", "corde_sauter", "velo", "rameur", "tapis_course", "rouleau"];
const EQUIP_LABEL = new Map(EQUIPMENT.map(q => [q.id, q.label]));
/** @param {string} id */
export const equipLabel = id => EQUIP_LABEL.get(id) || id;

/** @param {EquipPreset|null|undefined} preset @param {string[]} [extras] */
export function equipmentOf(preset, extras = []) {
  return [...new Set([...(EQUIP_PRESETS[preset || "corps"] || EQUIP_PRESETS.corps), ...extras, ...ALWAYS])];
}

/**
 * Situation dont c'est exactement le matériel (`equipmentOf`), sinon null (pas de matériel enregistré, ou matériel à
 * la carte). Sert à redire le lieu d'entraînement d'un élève (lien d'invitation).
 * @param {unknown} equipment @returns {EquipPreset|null}
 */
export function presetOf(equipment) {
  if (!Array.isArray(equipment)) return null;
  const have = new Set(equipment);
  for (const k of /** @type {EquipPreset[]} */ (["corps", "halteres", "salle"])) {
    const kit = equipmentOf(k);
    if (kit.length === have.size && kit.every(q => have.has(q))) return k;
  }
  return null;
}

const RANK = { essentiel: 0, complet: 1, expert: 2, tous: 1 };
/**
 * Objectifs voisins (un modèle d'un objectif voisin convient à moitié). Un programme complet de remise en forme est un
 * bon départ pour qui veut du muscle ou de la force (le niveau départage ensuite).
 */
export const NEAR_GOALS = /** @type {Record<GoalType, GoalType[]>} */ ({
  remise_en_forme: ["sante_bien_etre", "perte_de_poids"], perte_de_poids: ["remise_en_forme"], prise_de_muscle: ["force", "remise_en_forme"],
  force: ["prise_de_muscle", "performance", "remise_en_forme"], course: ["performance", "remise_en_forme"], sante_bien_etre: ["remise_en_forme"],
  performance: ["force", "course"],
});
const NEAR = NEAR_GOALS;

/** Séances par semaine d'un modèle (souple : réglable). @param {Program} t */
function perWeekOf(t) {
  const sc = t.schedule;
  if (sc && sc.mode === "fixe") return { n: sc.days.length, fixed: true };
  return { n: sc && sc.mode === "souple" ? sc.perWeek : 3, fixed: false };
}

/**
 * Rythme d'un modèle pour qui veut `days` séances par semaine. Un programme souple (jours libres) prend ce rythme. Un
 * programme à jours fixes garde ses jours s'il en a autant ; s'il en a plus, il passe en jours libres au rythme voulu
 * (`adapted` : moins de séances que prévu, la rotation des séances continue) ; s'il en a moins, il garde les siens
 * (jamais plus de séances que ce que le programme prévoit).
 * @param {Program} t @param {number} days
 * @returns {{ perWeek: number, fixed: boolean, adapted: boolean }}
 */
export function rhythmFor(t, days) {
  const want = Math.max(1, Math.min(7, Math.round(Number(days)) || 1));
  const pw = perWeekOf(t);
  if (!pw.fixed) return { perWeek: want, fixed: false, adapted: false };
  if (want < pw.n) return { perWeek: want, fixed: false, adapted: true };
  return { perWeek: pw.n, fixed: true, adapted: false };
}

/** Matériel du préréglage « Poids du corps » (avec ce qui est toujours là) : pour dire « au poids du corps ». */
const BARE = new Set([...EQUIP_PRESETS.corps, ...ALWAYS]);

/**
 * Programmes pensés pour démarrer en douceur : en tête pour qui débute et choisit 2 séances par semaine (« Pour démarrer
 * en douceur »), si l'objectif est le sien ou un objectif voisin. Le nom ne dit pas d'âge : il n'écarte personne.
 */
const GENTLE_START = new Set(["tpl-reprise-douce"]);

/** Nom du programme adapté à la maison (« Full body débutant – maison »). @param {string} name */
export const homeName = name => (/ – maison$/.test(name) ? name : `${name} – maison`);

/** @typedef {import("../../lib/types.js").Item} Item */
/** @typedef {{ itemId: string, from: string, to: string, fromName: string, toName: string }} Swap */

/**
 * Exercice d'un programme remplacé par `alt` : même nombre de séries et même repos ; même prescription si la mesure
 * est la même (répétitions, durée, distance), sans charge chiffrée (elle valait pour l'autre matériel) ; sinon le même
 * temps d'effort dans la mesure du nouvel exercice (`doseFor`, la règle de la séance : 200 m de rameur → 55 s de vélo,
 * jamais vingt minutes de marche à chaque intervalle, ELV-01). Consigne, vidéo et texte d'origine retirés (ils parlaient de
 * l'autre exercice).
 * @param {Item} it @param {import("../../domain/exercises.js").Exercise} alt
 * @param {string[]} have @param {string} type type du bloc @returns {Item}
 */
function swapItem(it, alt, have, type) {
  const { kg, pct, reps, sec, m, rir, rpe, tempo, note, sourceText, videoUrl, alternatives, ...rest } = it;
  void kg; void pct; void note; void sourceText; void videoUrl;
  /** @type {Item} */
  const next = { ...rest, exerciseId: alt.id, name: alt.name };
  const dose = E.doseFor(it, alt, type);
  if (!dose) {
    if (reps) next.reps = reps;
    if (sec) next.sec = sec;
    if (m) next.m = m;
    if (rir !== undefined) next.rir = rir;
    if (rpe !== undefined) next.rpe = rpe;
    if (tempo) next.tempo = tempo;
  } else {
    if (dose.reps) next.reps = dose.reps;
    if (dose.sec) next.sec = dose.sec;
    if (dose.m) next.m = dose.m;
    if ((!next.sets || dose.split) && dose.sets) next.sets = dose.sets;
    if (!next.restSec && dose.restSec) next.restSec = dose.restSec;
  }
  const alts = (alternatives || []).filter(a => a !== alt.id && isFeasible(a, have));
  if (alts.length) next.alternatives = alts;
  return next;
}

export { STAND_INS };
/** Grossesse ou accouchement récent (« je ne sais pas » compris) dans ces réponses ? @param {import("../../domain/health.js").HealthForm|null|undefined} a */
const pregnantIn = a => !!a && (a.grossesse === true || a.grossesse === UNSURE);
/** Ce que l'app ne choisit jamais pour une grossesse (domain/pregnancy.js) : le programme adapté au matériel n'en contient pas. */
const CARE = { ban: pregnancyAvoids, last: pregnancyLast };
/**
 * Remplaçant faisable d'un exercice : la même règle que dans la séance (`swapFor`, engine/swap.js) : le même mouvement sans
 * charge, une alternative, un mouvement proche des mêmes muscles ; jamais plus dur ni avec plus de chocs (VE-02 : des fentes
 * ne deviennent pas un squat sur une jambe, un rameur ne devient pas une course fractionnée), ni un exercice déjà dans la
 * séance. À défaut, la première variante faisable, même déjà là : deux fois un exercice simple plutôt qu'un trou.
 * @param {import("../../domain/exercises.js").Exercise} from @param {string[]} have @param {Set<string>} taken @param {boolean} care grossesse
 */
function replacementFor(from, have, taken, care) {
  const found = swapFor({ id: from.id, exerciseId: from.id, name: from.name }, "materiel", { kit: have, taken, ...(care ? CARE : {}) });
  if (found) return found.ex;
  const left = [feasibleAlternative(from.id, have), ...(STAND_INS[from.pattern] || []).map(id => getExercise(id)).filter(e => !!e && isFeasible(e.id, have) && noHarder(e.id, from.id))];
  return (care && left.find(e => !!e && !pregnancyAvoids(e))) || left.find(e => !!e) || null;
}

/**
 * Programme adapté au matériel : chaque exercice infaisable est remplacé par sa première alternative faisable, sinon
 * par un exercice proche (`STAND_INS`). Un exercice sans remplaçant faisable reste tel quel : il compte dans `need` et
 * son matériel dans `missing`. Immuable (même programme s'il n'y a rien à changer).
 * @param {Program} program @param {string[]} equipment @param {boolean} [care] grossesse : les remplaçants choisis sont doux
 * @returns {{ program: Program, swaps: Swap[], need: number, total: number, missing: string[] }}
 */
export function adaptToEquipment(program, equipment, care = false) {
  const have = [...new Set([...(Array.isArray(equipment) ? equipment : []), ...ALWAYS])];
  /** @type {Swap[]} */
  const swaps = [];
  /** @type {Map<string, number>} */
  const missing = new Map();
  let total = 0, need = 0;
  const sessions = program.sessions.map(s => {
    let changed = false;
    /** Exercices de la séance (pour ne pas doubler un exercice en le remplaçant). */
    const taken = new Set(itemsOf(s).map(it => it && it.exerciseId).filter(/** @returns {id is string} */ id => typeof id === "string"));
    const blocks = (Array.isArray(s.blocks) ? s.blocks : []).map(b => {
      let hit = false;
      const items = (Array.isArray(b.items) ? b.items : []).map(it => {
        if (!it || !it.exerciseId) return it;
        total++;
        if (isFeasible(it.exerciseId, have)) return it;
        const from = getExercise(it.exerciseId);
        const alt = from ? replacementFor(from, have, taken, care) : null;
        if (!from || !alt) {
          need++;
          for (const q of from ? from.equipment : []) if (!have.includes(q)) missing.set(q, (missing.get(q) || 0) + 1);
          return it;
        }
        swaps.push({ itemId: it.id, from: from.id, to: alt.id, fromName: it.name || from.name, toName: alt.name });
        taken.add(alt.id);
        hit = true;
        return swapItem(it, alt, have, b.type);
      });
      if (!hit) return b;
      changed = true;
      return { ...b, items };
    });
    return changed ? { ...s, blocks } : s;
  });
  return {
    program: swaps.length ? { ...program, sessions } : program,
    swaps, need, total,
    missing: [...missing.entries()].sort((a, b) => b[1] - a[1]).map(([q]) => q),
  };
}

/**
 * Part des exercices faisables avec ce matériel (un exercice compte s'il est faisable, ou remplaçable par une
 * alternative faisable), et matériel manquant pour le reste.
 * @param {Program} t @param {string[]} equipment @param {boolean} [care] grossesse (`adaptToEquipment`)
 */
export function equipmentFit(t, equipment, care = false) {
  const a = adaptToEquipment(t, equipment, care);
  return {
    coverage: a.total ? (a.total - a.need) / a.total : 1,
    /** Exercices sans alternative faisable, sur le total du programme. */
    need: a.need, total: a.total,
    missing: a.missing,
    /** Exercices remplacés par une alternative faisable. */
    swaps: a.swaps,
  };
}

/**
 * `swaps` : exercices remplacés pour ton matériel (dits en une ligne sur la carte). `name` : le nom que portera le
 * programme (« – maison » s'il est adapté au matériel). `adapted` : rythme adapté (jours fixes passés en jours libres).
 * `fits` : respecte le rythme voulu et se fait entièrement avec le matériel déclaré (après adaptation). `minutes` : la plus
 * courte et la plus longue de ses séances, telles qu'elles se feront (`realMinutes`), pas celles du programme écrit (ELV-01).
 * @typedef {{ template: Program, name: string, score: number, reasons: string[], missing: string[], coverage: number,
 *   need: number, total: number, summary: string, minutes: [number, number], perWeek: number, swaps: Swap[],
 *   adapted: boolean, fits: boolean }} Proposal
 */

/**
 * Programmes de la bibliothèque qui conviennent (1 à 3), du plus pertinent au moins pertinent. Le rythme et le
 * matériel sont stricts pour le premier (présélectionné « Le plus adapté ») : s'il existe un programme qui respecte
 * les deux (au besoin adapté : jours libres au rythme voulu, exercices remplacés), c'est lui.
 * Grossesse ou accouchement récent (`answers`) : seulement les programmes qui restent eux-mêmes sans saut ni effort soutenu
 * (`pregnancyFit`), le plus doux en tête, quel que soit l'objectif choisi ; jamais « Pour ton objectif : perte de poids ».
 * @param {{ goal: GoalType, level: Level, days: number, equipment: string[], answers?: import("../../domain/health.js").HealthForm, zones?: string[] }} want
 * @param {Program[]} [templates]
 * @returns {Proposal[]}
 */
export function recommendTemplates(want, templates = TEMPLATES) {
  const care = pregnantIn(want.answers), gentle = care ? templates.filter(t => pregnancyFit(t).ok) : [];
  const goalLabel = GOALS.find(g => g.id === want.goal)?.label || "";
  const days = Math.max(1, Math.min(7, Math.round(Number(want.days)) || 1));
  const bare = (Array.isArray(want.equipment) ? want.equipment : []).every(q => BARE.has(q));
  /** @type {Proposal[]} */
  const scored = (gentle.length ? gentle : templates).map(t => {
    /** @type {string[]} */
    const reasons = gentle.length ? ["Parmi les plus doux de la bibliothèque"] : [];
    let score = 0;
    const near = (NEAR[want.goal] || []).includes(t.goal);
    if (t.goal === want.goal) { score += 3; if (goalLabel) reasons.push(`Pour ton objectif : ${goalLabel.toLowerCase()}`); }
    else if (near) score += 1.2;
    const diff = (RANK[t.level] ?? 1) - (RANK[want.level] ?? 1);
    if (diff === 0) { score += 2; reasons.push("Adapté à ton expérience"); }
    else if (diff === -1) score += 1;
    else if (diff === 1) score += 0.2;
    else score -= 2;
    const r = rhythmFor(t, days);
    const perWeek = r.perWeek;
    const times = `${perWeek} ${perWeek > 1 ? "séances" : "séance"} par semaine`;
    const gap = Math.abs(perWeek - days);
    if (gap === 0 && r.adapted) { score += 1; reasons.push(`Adapté à ${times}, les jours que tu veux`); }
    else if (gap === 0) { score += 1.5; reasons.push(r.fixed ? `${times}, comme tu veux` : `${times}, les jours que tu veux`); }
    else if (gap === 1) score += 0.6;
    const fit = equipmentFit(t, want.equipment, care);
    const full = fit.coverage >= 0.999;
    if (full) { score += fit.swaps.length ? 1.6 : 2; reasons.push(bare ? "Faisable au poids du corps" : "Faisable avec ton matériel"); }
    else if (fit.coverage >= 0.8) score += 1;
    else if (fit.coverage >= 0.6) score += 0.2;
    else score -= 2;
    if (want.level === "essentiel" && days <= 2 && GENTLE_START.has(t.id) && (t.goal === want.goal || near)) {
      score += 1.5;
      reasons.push("Pensé pour démarrer en douceur");
    }
    const minutes = /** @type {[number, number]} */ ([0, 0]); // celles des programmes gardés seulement (`realMinutes`)
    const summary = r.fixed ? programSummary(t) : `${times}, jours libres`;
    return {
      template: t, name: fit.swaps.length ? homeName(t.name) : t.name, score, reasons, missing: full ? [] : fit.missing.slice(0, 3),
      coverage: fit.coverage, need: fit.need, total: fit.total, summary, minutes, perWeek, swaps: fit.swaps, adapted: r.adapted,
      fits: gap === 0 && full,
    };
  });
  scored.sort((a, b) => b.score - a.score || a.template.id.localeCompare(b.template.id));
  // Présélection stricte : le meilleur programme de cet objectif (ou d'un objectif voisin) qui respecte le rythme et le
  // matériel passe devant, s'il y en a un.
  const strict = scored.findIndex(p => p.fits && (p.template.goal === want.goal || (NEAR[want.goal] || []).includes(p.template.goal)));
  if (strict > 0) scored.unshift(...scored.splice(strict, 1));
  if (gentle.length) scored.sort((a, b) => pregnancyFit(a.template).share - pregnancyFit(b.template).share || b.score - a.score);
  const best = scored[0];
  if (!best) return [];
  return scored.filter((p, i) => i === 0 || (i < 3 && (gentle.length > 0 || (p.score >= 4 && p.score >= best.score - 3))))
    .map(p => ({ ...p, minutes: realMinutes(want, p.template) }));
}

/** Un lundi midi : la durée d'une séance ordinaire ne dépend pas du jour. */
const ANY_DAY = Date.UTC(2026, 0, 5, 11);
/**
 * Durée de ses séances avec ce programme, la plus courte et la plus longue : dans l'espace qui va naître (matériel, zones à ménager,
 * questionnaire santé), une fois que plus rien n'attend. @param {Parameters<typeof recommendTemplates>[0]} want @param {Program} t @returns {[number, number]}
 */
function realMinutes(want, t) {
  const answers = Object.fromEntries(HEALTH_IDS.map(id => { const a = want.answers && want.answers[id]; return [id, isAnswered(a) ? a : false]; }));
  const w = buildSoloWorld({ firstName: "Moi", goal: want.goal, level: want.level, days: want.days, answers, zones: want.zones, templateId: t.id, equipment: want.equipment }, ANY_DAY);
  const c = w && w.clients[0], p = w && c && w.programs.find(x => x.id === c.programId);
  const mins = w && c && p ? E.programMinutes(w, c.id, p, ANY_DAY) : [];
  return mins.length ? [Math.min(...mins), Math.max(...mins)] : [0, 0];
}

/**
 * Rythme choisi à l'accueil (comme `rhythmFor`) : un programme souple (jours libres) prend le nombre de séances par
 * semaine de l'élève ; un programme à jours fixes qui en prévoit plus passe en jours libres à ce rythme ; sinon il
 * garde ses jours. Immuable.
 * @param {World} w @param {string} clientId @param {number} perWeek @returns {World}
 */
export function withPerWeek(w, clientId, perWeek) {
  const c = w.clients.find(x => x.id === clientId);
  const p = c && w.programs.find(x => x.id === c.programId);
  if (!p || !p.schedule || !Number.isInteger(perWeek) || perWeek < 1 || perWeek > 7) return w;
  const sc = p.schedule;
  if (sc.mode === "souple") return sc.perWeek === perWeek ? w : upsertProgram(w, { ...p, schedule: { mode: "souple", perWeek } });
  if (sc.mode === "fixe" && Array.isArray(sc.days) && perWeek < sc.days.length) return upsertProgram(w, { ...p, schedule: { mode: "souple", perWeek } });
  return w;
}

/**
 * Matériel de l'élève : rangé dans son profil (`client.equipment`, matériel connu seulement, sans doublon : la feuille
 * « Remplacer » s'en sert) et son programme en cours adapté (exercices infaisables remplacés, « – maison » ajouté au
 * nom s'il change). Immuable ; même monde si l'élève n'existe pas. `care` : grossesse, avant même que ses réponses soient notées.
 * @param {World} w @param {string} clientId @param {string[]} equipment @param {boolean} [care] @returns {World}
 */
export function withEquipment(w, clientId, equipment, care = false) {
  const c = w.clients.find(x => x.id === clientId);
  if (!c) return w;
  const known = new Set(EQUIPMENT.map(q => q.id));
  const list = [...new Set((Array.isArray(equipment) ? equipment : []).filter(q => typeof q === "string" && known.has(q)))];
  let n = w;
  const p = n.programs.find(x => x.id === c.programId);
  if (p) {
    const a = adaptToEquipment(p, list, care || !!E.pregnancyCare(c));
    if (a.program !== p) n = upsertProgram(n, { ...a.program, name: homeName(p.name) });
  }
  return { ...n, clients: n.clients.map(x => (x.id === clientId ? /** @type {any} */ ({ ...x, equipment: list }) : x)) };
}

/**
 * Le monde solo complet, prêt pour `store.init`. Rythme comme `withPerWeek` ; avec `equipment` : programme adapté
 * (exercices infaisables remplacés) et matériel gardé dans le profil (`withEquipment`).
 * Santé : `answers` est le formulaire (oui, non ou « je ne sais pas », compté « oui ») ; `zones` : zones choisies sous
 * « Où ? » (os et articulations à « oui » ou « je ne sais pas »), qui deviennent des zones à ménager.
 * @param {{ firstName: string, goal: GoalType, level: Level, days: number, answers: import("../../domain/health.js").HealthForm,
 *   zones?: string[], templateId: string, timezone?: string, appVersion?: string, equipment?: string[] }} input
 * @param {number} now
 * @returns {World|null} null si une entrée est invalide
 */
export function buildSoloWorld(input, now) {
  const goal = GOALS.find(g => g.id === input.goal);
  // Prénom obligatoire en solo (le moteur, lui, accepte un prénom vide pour une invitation : « Nouvel élève »).
  if (!clean(input.firstName, 40)) return null;
  if (!goal || !getTemplate(input.templateId) || !HEALTH_IDS.every(id => isAnswered(input.answers?.[id]))) return null;
  /** @type {World} */
  let w = { ...emptyWorld("solo"), createdAt: now };
  if (input.appVersion) w = { ...w, appVersion: input.appVersion };
  w = E.addClient(w, { firstName: input.firstName, level: input.level, goal: { type: goal.id, label: goal.label }, timezone: input.timezone, id: "moi" }, now);
  const me = w.clients[0];
  if (!me || !me.invite) return null;
  w = E.assignProgram(w, { templateId: input.templateId, clientIds: [me.id] }, now);
  w = withPerWeek(w, me.id, input.days);
  if (Array.isArray(input.equipment)) w = withEquipment(w, me.id, input.equipment, pregnantIn(input.answers));
  // Un espace qui naît n'a pas d'historique : pas d'événement « Ton programme : … », le programme commence, tout simplement.
  w = { ...w, messages: [] };
  w = E.acceptInvite(w, { code: me.invite.code }, now);
  const { answers, unsure } = splitForm(input.answers);
  const os = input.answers.os_articulations;
  const picked = (os === true || os === "nsp") && Array.isArray(input.zones) ? input.zones : [];
  // « Je ne sais pas où », sans zone cochée : séance prudente jusqu'à ce qu'une zone soit choisie (NC-02).
  const whereUnsure = picked.includes("nsp") && !picked.some(isCareZone);
  w = E.answerHealth(w, { clientId: me.id, answers, unsure, whereUnsure }, now);
  for (const z of picked) if (isCareZone(z)) w = E.addZone(w, { clientId: me.id, zone: z }, now);
  return w.me.clientId === me.id && w.clients[0].programId ? w : null;
}
