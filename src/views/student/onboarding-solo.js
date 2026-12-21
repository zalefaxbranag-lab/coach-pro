// @ts-check
/* Accueil « Je m'entraîne seul » : choix du programme et construction du monde solo. Pur et testable (aucun DOM,
   aucune horloge : `now` arrive en argument). Le monde solo n'a pas de coach (`coach: null`) ; l'élève est `me`.
   Le matériel déclaré compte pour de vrai : chaque exercice infaisable est remplacé par sa première alternative
   faisable (`feasibleAlternative`), dit en une ligne sur la carte du programme, et le matériel reste dans le profil
   (`client.equipment`, pour la feuille « Remplacer »). */
import { emptyWorld, upsertProgram } from "../../lib/store.js";
import { TEMPLATES, getTemplate } from "../../domain/templates.js";
import { GOALS, programSummary, sessionMinutes, itemsOf } from "../../domain/program.js";
import { EQUIPMENT, EXERCISES, getExercise, isFeasible, feasibleAlternative, defaultPrescription } from "../../domain/exercises.js";
import { HEALTH_IDS, isAnswered, splitForm } from "../../domain/health.js";
import { isCareZone } from "../../domain/zones.js";
import * as E from "../../engine/index.js";
import { clean } from "../../lib/format.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Program} Program */
/** @typedef {import("../../lib/types.js").Level} Level */
/** @typedef {import("../../lib/types.js").GoalType} GoalType */
/** @typedef {'salle'|'halteres'|'corps'} EquipPreset */

/** Texte de la santé sans coach (le texte du domaine parle du coach). */
export const SOLO_HEALTH_NOTICE =
  "Tu as répondu « oui » à au moins une question. Avant de reprendre, parles-en à un professionnel de santé. " +
  "Ce questionnaire n'est pas un avis médical.";

/** Expérience → niveau de suivi. */
export const EXPERIENCE = /** @type {{ value: Level, label: string, sub: string, icon: string }[]} */ ([
  { value: "essentiel", label: "Je débute", sub: "Des séances simples, l'essentiel à noter.", icon: "footprints" },
  { value: "complet", label: "Je m'entraîne régulièrement", sub: "Séances, habitudes et repères pour tes repas.", icon: "dumbbell" },
  { value: "expert", label: "Je suis confirmé·e", sub: "Tout le détail : RIR, tonnage, plan de repas.", icon: "trophy" },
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

const RANK = { essentiel: 0, complet: 1, expert: 2, tous: 1 };
/** Objectifs voisins (un modèle d'un objectif voisin convient à moitié). */
const NEAR = {
  remise_en_forme: ["sante_bien_etre", "perte_de_poids"], perte_de_poids: ["remise_en_forme"], prise_de_muscle: ["force"],
  force: ["prise_de_muscle", "performance"], course: ["performance", "remise_en_forme"], sante_bien_etre: ["remise_en_forme"],
  performance: ["force", "course"],
};

/** Séances par semaine d'un modèle (souple : réglable). @param {Program} t */
function perWeekOf(t) {
  const sc = t.schedule;
  if (sc && sc.mode === "fixe") return { n: sc.days.length, fixed: true };
  return { n: sc && sc.mode === "souple" ? sc.perWeek : 3, fixed: false };
}

/** @typedef {import("../../lib/types.js").Item} Item */
/** @typedef {{ itemId: string, from: string, to: string, fromName: string, toName: string }} Swap */

/**
 * Exercice d'un programme remplacé par `alt` : même nombre de séries et même repos ; même prescription si la mesure
 * est la même (répétitions, durée, distance), sans charge chiffrée (elle valait pour l'autre matériel) ; sinon la
 * prescription par défaut du nouvel exercice. Consigne et texte d'origine retirés (ils parlaient de l'autre exercice).
 * @param {Item} it @param {import("../../domain/exercises.js").Exercise} from @param {import("../../domain/exercises.js").Exercise} alt
 * @param {string[]} have @returns {Item}
 */
function swapItem(it, from, alt, have) {
  const { kg, pct, reps, sec, m, rir, rpe, tempo, note, sourceText, alternatives, ...rest } = it;
  void kg; void pct; void note; void sourceText;
  /** @type {Item} */
  const next = { ...rest, exerciseId: alt.id, name: alt.name };
  if (alt.unit === from.unit) {
    if (reps) next.reps = reps;
    if (sec) next.sec = sec;
    if (m) next.m = m;
    if (rir !== undefined) next.rir = rir;
    if (rpe !== undefined) next.rpe = rpe;
    if (tempo) next.tempo = tempo;
  } else {
    const d = defaultPrescription(alt.id);
    if (d.reps) next.reps = d.reps;
    if (d.sec) next.sec = d.sec;
    if (d.m) next.m = d.m;
    if (!next.sets && d.sets) next.sets = d.sets;
    if (!next.restSec && d.restSec) next.restSec = d.restSec;
  }
  const alts = (alternatives || []).filter(a => a !== alt.id && isFeasible(a, have));
  if (alts.length) next.alternatives = alts;
  return next;
}

/**
 * Remplaçant faisable d'un exercice : la première alternative faisable (`feasibleAlternative`), sauf si elle est déjà
 * dans la séance (deux fois « Pompes » dans la même séance) : alors la suivante qui n'y est pas, s'il y en a une.
 * @param {import("../../domain/exercises.js").Exercise} from @param {string[]} have @param {Set<string>} taken
 */
function replacementFor(from, have, taken) {
  const first = feasibleAlternative(from.id, have);
  if (!first || !taken.has(first.id)) return first;
  const pool = [...from.alternatives.map(id => getExercise(id)), ...EXERCISES.filter(e => e.pattern === from.pattern && e.load === from.load),
    ...EXERCISES.filter(e => e.pattern === from.pattern)];
  return pool.find(e => !!e && e.id !== from.id && !taken.has(e.id) && isFeasible(e.id, have)) || first;
}

/**
 * Programme adapté au matériel : chaque exercice infaisable est remplacé par sa première alternative faisable. Un
 * exercice sans alternative faisable reste tel quel : il compte dans `need` et son matériel dans `missing`. Immuable
 * (même programme s'il n'y a rien à changer).
 * @param {Program} program @param {string[]} equipment
 * @returns {{ program: Program, swaps: Swap[], need: number, total: number, missing: string[] }}
 */
export function adaptToEquipment(program, equipment) {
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
        const alt = from ? replacementFor(from, have, taken) : null;
        if (!from || !alt) {
          need++;
          for (const q of from ? from.equipment : []) if (!have.includes(q)) missing.set(q, (missing.get(q) || 0) + 1);
          return it;
        }
        swaps.push({ itemId: it.id, from: from.id, to: alt.id, fromName: it.name || from.name, toName: alt.name });
        taken.add(alt.id);
        hit = true;
        return swapItem(it, from, alt, have);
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
 * @param {Program} t @param {string[]} equipment
 */
export function equipmentFit(t, equipment) {
  const a = adaptToEquipment(t, equipment);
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
 * `swaps` : exercices remplacés pour ton matériel (dits en une ligne sur la carte).
 * @typedef {{ template: Program, score: number, reasons: string[], missing: string[], coverage: number,
 *   need: number, total: number, summary: string, minutes: [number, number], perWeek: number, swaps: Swap[] }} Proposal
 */

/**
 * Programmes de la bibliothèque qui conviennent (1 à 3), du plus pertinent au moins pertinent.
 * @param {{ goal: GoalType, level: Level, days: number, equipment: string[] }} want
 * @param {Program[]} [templates]
 * @returns {Proposal[]}
 */
export function recommendTemplates(want, templates = TEMPLATES) {
  const goalLabel = GOALS.find(g => g.id === want.goal)?.label || "";
  /** @type {Proposal[]} */
  const scored = templates.map(t => {
    /** @type {string[]} */
    const reasons = [];
    let score = 0;
    if (t.goal === want.goal) { score += 3; if (goalLabel) reasons.push(`Pour ton objectif : ${goalLabel.toLowerCase()}`); }
    else if ((NEAR[want.goal] || []).includes(t.goal)) score += 1.2;
    const diff = (RANK[t.level] ?? 1) - (RANK[want.level] ?? 1);
    if (diff === 0) { score += 2; reasons.push("Adapté à ton expérience"); }
    else if (diff === -1) score += 1;
    else if (diff === 1) score += 0.2;
    else score -= 2;
    const pw = perWeekOf(t);
    const perWeek = pw.fixed ? pw.n : Math.max(1, Math.min(7, want.days));
    const gap = Math.abs(perWeek - want.days);
    if (gap === 0) { score += 1.5; reasons.push(pw.fixed ? `${perWeek} séances par semaine, comme tu veux` : `${perWeek} séances par semaine, les jours que tu veux`); }
    else if (gap === 1) score += 0.6;
    const fit = equipmentFit(t, want.equipment);
    if (fit.coverage >= 0.999) { score += 2; reasons.push("Faisable avec ton matériel"); }
    else if (fit.coverage >= 0.8) score += 1;
    else if (fit.coverage >= 0.6) score += 0.2;
    else score -= 2;
    const mins = t.sessions.map(s => sessionMinutes(s)).filter(m => m > 0);
    const minutes = /** @type {[number, number]} */ (mins.length ? [Math.min(...mins), Math.max(...mins)] : [0, 0]);
    const summary = pw.fixed ? programSummary(t) : `${perWeek} ${perWeek > 1 ? "séances" : "séance"} par semaine, jours libres`;
    return { template: t, score, reasons, missing: fit.coverage >= 0.999 ? [] : fit.missing.slice(0, 3), coverage: fit.coverage, need: fit.need, total: fit.total, summary, minutes, perWeek, swaps: fit.swaps };
  });
  scored.sort((a, b) => b.score - a.score || a.template.id.localeCompare(b.template.id));
  const best = scored[0];
  if (!best) return [];
  return scored.filter((p, i) => i === 0 || (i < 3 && p.score >= 4 && p.score >= best.score - 3));
}

/**
 * Rythme choisi à l'accueil : un programme « souple » (jours libres) prend le nombre de séances par semaine de l'élève.
 * Un programme à jours fixes garde les siens. Immuable.
 * @param {World} w @param {string} clientId @param {number} perWeek @returns {World}
 */
export function withPerWeek(w, clientId, perWeek) {
  const c = w.clients.find(x => x.id === clientId);
  const p = c && w.programs.find(x => x.id === c.programId);
  if (!p || !p.schedule || p.schedule.mode !== "souple" || !Number.isInteger(perWeek) || perWeek < 1 || perWeek > 7) return w;
  if (p.schedule.perWeek === perWeek) return w;
  return upsertProgram(w, { ...p, schedule: { mode: "souple", perWeek } });
}

/**
 * Le monde solo complet, prêt pour `store.init`. Avec `equipment` : programme adapté (exercices infaisables remplacés)
 * et matériel gardé dans le profil (`client.equipment`).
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
  if (Array.isArray(input.equipment)) {
    const known = new Set(EQUIPMENT.map(q => q.id));
    const equipment = [...new Set(input.equipment.filter(q => typeof q === "string" && known.has(q)))];
    const c = w.clients.find(x => x.id === me.id);
    const p = c && w.programs.find(x => x.id === c.programId);
    if (p) { const a = adaptToEquipment(p, equipment); if (a.program !== p) w = upsertProgram(w, a.program); }
    w = { ...w, clients: w.clients.map(x => (x.id === me.id ? /** @type {any} */ ({ ...x, equipment }) : x)) };
  }
  // Un espace qui naît n'a pas d'historique : pas d'événement « Ton programme : … », le programme commence, tout simplement.
  w = { ...w, messages: [] };
  w = E.acceptInvite(w, { code: me.invite.code }, now);
  const { answers, unsure } = splitForm(input.answers);
  w = E.answerHealth(w, { clientId: me.id, answers, unsure }, now);
  const os = input.answers.os_articulations;
  if (os === true || os === "nsp") for (const z of Array.isArray(input.zones) ? input.zones : []) if (isCareZone(z)) w = E.addZone(w, { clientId: me.id, zone: z }, now);
  return w.me.clientId === me.id && w.clients[0].programId ? w : null;
}
