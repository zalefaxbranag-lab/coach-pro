// @ts-check
/**
 * Actions de dictée (proposées par l'IA ou par l'analyse locale) : validation stricte et reçu en français.
 * Rien ici n'écrit dans le monde : l'application des actions revient à l'intégration (voir README.md §4).
 * Aucune fonction ne lève d'erreur.
 */
import { ZONE_IDS, zoneLabel } from "../domain/zones.js";
import { measureOf } from "../domain/measures.js";
import { measureCheck } from "../domain/plausible.js";
import { exerciseByName, getExercise } from "../domain/exercises.js";
import { num, joinFr, clean, cleanText, parseNum } from "../lib/format.js";
import { effortWordLow } from "../engine/words.js";

/** @typedef {'essentiel'|'complet'|'expert'} Level */
/** @typedef {{ id:string, name:string, exerciseId?:string, sets?:number, reps?:[number,number], kg?:number }} SessionItemCtx */
/**
 * Contexte de la dictée (le même que celui envoyé au relais).
 * @typedef {{ firstName?:string, coachFirstName?:string, level?:Level, date?:string,
 *   session?:{ name:string, items:SessionItemCtx[] }, habits?:{ id:string, label:string }[], zones?:string[], dated?:boolean }} DicteeCtx
 * `dated` (téléphone seulement) : le jour de ce morceau a été dit (« hier ») ; ses mots n'y sont plus (views/student/dictation-days.js).
 */
/** @typedef {'facile'|'correct'|'dur'} Feel */
/** @typedef {{ type:'serie', itemId?:string, exerciseId?:string, exercise:string, sets?:number, reps?:number, kg?:number, sec?:number, m?:number, feel?:Feel, rir?:number }} SerieAction */
/** @typedef {{ type:'seance_faite', rpe?:number, note?:string }} SeanceFaiteAction */
/**
 * `pain.note` : les mots de l'élève sur cette douleur (« mal au genou droit en descendant les escaliers 6/10 »),
 * gardés avec elle ; l'analyse locale les donne, sinon l'application les reprend du texte dicté.
 * Note 0 : cette zone ne fait plus mal ; `noPain` : aucune douleur, nulle part.
 * @typedef {{ type:'forme', sleep?:1|2|3, energy?:1|2|3, sleepH?:number, pain?:{ zone:string, score:number, note?:string }, noPain?:true }} FormeAction
 */
/** @typedef {{ type:'repas', label:string, kcal?:number, protein?:number }} RepasAction */
/** @typedef {{ type:'poids', kg:number }} PoidsAction */
/**
 * Un tour (domain/measures.js), en centimètres. `said` : le nombre dit, quand il ne peut pas être celui-là (« 34 », en pouces) et que
 * `cm` est ce qu'il voulait sans doute dire : l'aperçu le demande, il ne le coche pas.
 * @typedef {{ type:'mesure', zone:import("../domain/measures.js").MeasureId, cm:number, said?:number }} MesureAction
 */
/** @typedef {{ type:'habitude', id:string, done:boolean }} HabitudeAction */
/** @typedef {{ type:'note_coach', text:string }} NoteCoachAction */
/** @typedef {SerieAction|SeanceFaiteAction|FormeAction|RepasAction|PoidsAction|MesureAction|HabitudeAction|NoteCoachAction} Action */
/** `hint` : compris, mais ça ne se note pas ici (ai/hints.js) : l'écran dit quoi faire. @typedef {{ raw:unknown, why:string, hint?:import("./hints.js").HintSaid }} Rejected */

/** Bornes acceptées (au-delà : action ou champ refusé, jamais ramené dans les bornes). */
export const ACTION_BOUNDS = Object.freeze({
  sets: [1, 20], reps: [1, 200], kg: [0, 500], sec: [1, 21600], m: [1, 100000], rir: [0, 10], rpe: [1, 10],
  sleepH: [0, 16], painScore: [0, 10], weight: [25, 350], kcal: [0, 5000], protein: [0, 400],
});
/** Nombre maximal d'actions retenues pour une dictée. */
export const MAX_ACTIONS = 30;

export const ACTION_TYPES = Object.freeze(["serie", "seance_faite", "forme", "repas", "poids", "mesure", "habitude", "note_coach"]);
const FEELS = ["facile", "correct", "dur"];

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const has = (/** @type {Record<string, any>} */ o, /** @type {string} */ k) => o[k] !== undefined && o[k] !== null && o[k] !== "";

/** Nombre lu (nombre, ou texte « 72,5 »), NaN sinon. @param {unknown} v */
function toNum(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "string" && v.trim().length <= 12) return parseNum(v);
  return NaN;
}

/**
 * Lit un champ numérique borné. undefined : absent ; null : présent mais invalide.
 * @param {Record<string, any>} o @param {string} k @param {readonly number[]} range @param {boolean} [int] @param {number} [dec]
 * @returns {number|undefined|null}
 */
function field(o, k, range, int = false, dec = 2) {
  if (!has(o, k)) return undefined;
  const n = toNum(o[k]);
  if (!Number.isFinite(n)) return null;
  if (int && Math.abs(n - Math.round(n)) > 1e-9) return null;
  const v = int ? Math.round(n) : Math.round(n * 10 ** dec) / 10 ** dec;
  return v >= range[0] && v <= range[1] ? v : null;
}

/** Zones acceptées pour une douleur : celles du contexte (si données), toujours parmi les zones connues. @param {DicteeCtx} ctx */
function zonesOf(ctx) {
  const listed = Array.isArray(ctx.zones) ? ctx.zones.filter(z => ZONE_IDS.includes(z)) : [];
  return new Set(listed.length ? listed : ZONE_IDS);
}

/** @param {DicteeCtx} ctx */
const sessionItems = ctx => (ctx.session && Array.isArray(ctx.session.items) ? ctx.session.items.filter(i => isObj(i) && typeof i.id === "string") : []);

/**
 * Valide des actions brutes (IA ou analyse locale) contre le contexte de la dictée.
 * Types inconnus, valeurs hors bornes, habitudes ou zones inconnues, série sans répétitions, durée ni distance (une
 * charge seule ne se note pas) : refusés avec la raison (en français).
 * @param {unknown} raw  liste d'actions brutes
 * @param {DicteeCtx} [ctx]
 * @returns {{ ok:Action[], rejected:Rejected[] }}
 */
export function validateActions(raw, ctx = {}) {
  /** @type {Action[]} */
  const ok = [];
  /** @type {Rejected[]} */
  const rejected = [];
  const c = isObj(ctx) ? /** @type {DicteeCtx} */ (ctx) : {};
  if (!Array.isArray(raw)) return { ok, rejected: raw === undefined || raw === null ? [] : [{ raw, why: "liste d'actions attendue" }] };
  for (const a of raw) {
    if (ok.length >= MAX_ACTIONS) { rejected.push({ raw: a, why: "trop d'actions dans une seule dictée" }); continue; }
    try {
      const r = validateOne(a, c);
      if (r.action) ok.push(r.action);
      for (const why of r.why) rejected.push({ raw: a, why });
    } catch {
      rejected.push({ raw: a, why: "action illisible" });
    }
  }
  return { ok, rejected };
}

/**
 * @param {unknown} a @param {DicteeCtx} ctx
 * @returns {{ action:Action|null, why:string[] }}
 */
function validateOne(a, ctx) {
  if (!isObj(a)) return { action: null, why: ["action illisible"] };
  const level = ctx.level || "complet";
  const B = ACTION_BOUNDS;
  switch (a.type) {
    case "serie": {
      const items = sessionItems(ctx);
      const item = typeof a.itemId === "string" ? items.find(i => i.id === a.itemId) : undefined;
      let exercise = clean(a.exercise, 80);
      if (!exercise && item) exercise = clean(item.name, 80);
      if (!exercise) return { action: null, why: ["exercice manquant"] };
      const nums = {
        sets: field(a, "sets", B.sets, true), reps: field(a, "reps", B.reps, true), kg: field(a, "kg", B.kg),
        sec: field(a, "sec", B.sec, true), m: field(a, "m", B.m, false, 1), rir: field(a, "rir", B.rir, true),
      };
      const bad = Object.entries(nums).filter(([, v]) => v === null).map(([k]) => k);
      if (bad.length) return { action: null, why: [`${exercise} : ${joinFr(bad.map(k => FIELD_WORDS[k]))} hors limites`] };
      // Une série se mesure en répétitions, en durée ou en distance : une charge seule (« squat 80 kilos ») ne peut pas
      // être notée, l'aperçu ne la promet donc pas.
      if (nums.reps === undefined && nums.sec === undefined && nums.m === undefined) {
        return { action: null, why: [`${exercise} : aucune répétition, durée ou distance`] };
      }
      /** @type {SerieAction} */
      const s = { type: "serie", exercise };
      if (item) s.itemId = item.id;
      const exId = typeof a.exerciseId === "string" && getExercise(a.exerciseId) ? a.exerciseId
        : item && item.exerciseId && getExercise(item.exerciseId) ? item.exerciseId
        : exerciseByName(exercise)?.id;
      if (exId) s.exerciseId = exId;
      for (const k of /** @type {const} */ (["sets", "reps", "kg", "sec", "m"])) if (nums[k] !== undefined && nums[k] !== null) s[k] = nums[k];
      if (typeof a.feel === "string" && FEELS.includes(a.feel)) s.feel = /** @type {Feel} */ (a.feel);
      if (nums.rir !== undefined && nums.rir !== null && level !== "essentiel") s.rir = nums.rir;
      return { action: s, why: [] };
    }
    case "seance_faite": {
      const rpe = field(a, "rpe", B.rpe, true);
      /** @type {SeanceFaiteAction} */
      const s = { type: "seance_faite" };
      const why = [];
      if (rpe === null) why.push("effort hors limites (1 à 10)");
      else if (rpe !== undefined) s.rpe = rpe;
      const note = cleanText(a.note, 500);
      if (note) s.note = note;
      return { action: s, why };
    }
    case "forme": {
      /** @type {FormeAction} */
      const f = { type: "forme" };
      const why = [];
      for (const k of /** @type {const} */ (["sleep", "energy"])) {
        if (!has(a, k)) continue;
        const v = toNum(a[k]);
        if (v === 1 || v === 2 || v === 3) f[k] = v;
        else why.push(k === "sleep" ? "sommeil : valeur inconnue" : "énergie : valeur inconnue");
      }
      const sleepH = field(a, "sleepH", B.sleepH, false, 1);
      if (sleepH === null) why.push("heures de sommeil hors limites (0 à 16)");
      else if (sleepH !== undefined) f.sleepH = sleepH;
      if (has(a, "pain")) {
        const p = isObj(a.pain) ? a.pain : {};
        const score = field(p, "score", B.painScore, true);
        if (typeof p.zone !== "string" || !zonesOf(ctx).has(p.zone)) why.push("douleur : zone inconnue");
        else if (score === null || score === undefined) why.push("douleur : note hors limites (0 à 10)");
        else {
          const note = typeof p.note === "string" ? clean(p.note, 200) : "";
          f.pain = note ? { zone: p.zone, score, note } : { zone: p.zone, score };
        }
      }
      // « Aucune douleur » : jamais à côté d'une douleur.
      if (a.noPain === true && !f.pain && !has(a, "pain")) f.noPain = true;
      const any = f.sleep !== undefined || f.energy !== undefined || f.sleepH !== undefined || f.pain !== undefined || f.noPain === true;
      return { action: any ? f : null, why: any || why.length ? why : ["forme : rien à enregistrer"] };
    }
    case "repas": {
      // « Midi : pizza » deviendrait « Repas : Midi : pizza » à l'écran : un tiret long à la place des deux-points.
      const label = clean(a.label, 120).replace(/\s*:\s*/g, " — ").replace(/^ — | — $/g, "").trim();
      if (!label) return { action: null, why: ["repas sans description"] };
      /** @type {RepasAction} */
      const r = { type: "repas", label };
      const why = [];
      if (level !== "essentiel") {
        const kcal = field(a, "kcal", B.kcal, false, 0);
        const protein = field(a, "protein", B.protein, false, 0);
        if (kcal === null) why.push("calories hors limites (0 à 5 000)");
        else if (kcal !== undefined) r.kcal = kcal;
        if (protein === null) why.push("protéines hors limites (0 à 400 g)");
        else if (protein !== undefined) r.protein = protein;
      }
      return { action: r, why };
    }
    case "poids": {
      const kg = field(a, "kg", B.weight);
      if (kg === undefined || kg === null) return { action: null, why: ["poids hors limites (25 à 350 kg)"] };
      return { action: { type: "poids", kg }, why: [] };
    }
    case "mesure": {
      const m = measureOf(a.zone);
      if (!m) return { action: null, why: ["mesure : tour inconnu"] };
      const v = field(a, "cm", [0.1, 9999], false, 1);
      if (v === undefined || v === null) return { action: null, why: [`${m.low} : chiffre à vérifier`] };
      if (v >= m.min && v <= m.max) return { action: { type: "mesure", zone: m.id, cm: Math.round(v * 2) / 2, ...(typeof a.said === "number" && Number.isFinite(a.said) ? { said: a.said } : {}) }, why: [] };
      // « 34 » en pouces, « 820 » sans sa virgule : ce que c'est sans doute, à confirmer dans l'aperçu ; sinon, pas compris.
      const q = measureCheck(m, v, null);
      return q && q.fix !== null ? { action: { type: "mesure", zone: m.id, cm: q.fix, said: v }, why: [] } : { action: null, why: [`${m.low} : chiffre à vérifier`] };
    }
    case "habitude": {
      const habits = Array.isArray(ctx.habits) ? ctx.habits.filter(isObj) : [];
      if (typeof a.id !== "string" || !habits.some(h => h.id === a.id)) return { action: null, why: ["habitude inconnue"] };
      if (typeof a.done !== "boolean") return { action: null, why: ["habitude : fait ou pas fait ?"] };
      return { action: { type: "habitude", id: a.id, done: a.done }, why: [] };
    }
    case "note_coach": {
      const text = cleanText(a.text, 1000);
      if (!text) return { action: null, why: ["message vide"] };
      return { action: { type: "note_coach", text }, why: [] };
    }
    default:
      return { action: null, why: ["type d'action inconnu"] };
  }
}

/** @type {Record<string, string>} */
const FIELD_WORDS = { sets: "séries", reps: "répétitions", kg: "charge", sec: "durée", m: "distance", rir: "répétitions en réserve" };

/* ======================= Reçus ======================= */

/** « 45 s », « 2 min », « 1 min 30 s », « 1 h 05 ». @param {number} sec */
export function durationText(sec) {
  const s = Math.round(sec);
  if (s < 60) return `${s} s`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** « 800 m », « 5 km », « 2,5 km ». @param {number} m */
export function distanceText(m) {
  return m >= 1000 ? `${num(m / 1000, 2)} km` : `${num(m, 0)} m`;
}

/** « 7 h », « 7 h 30 ». @param {number} h */
function hoursText(h) {
  const whole = Math.floor(h), min = Math.round((h - whole) * 60);
  return min ? `${whole} h ${String(min).padStart(2, "0")}` : `${whole} h`;
}

/** @type {Record<string, string>} */
const ZONE_AU = {
  nuque: "à la nuque", epaule: "à l'épaule", coude: "au coude", poignet: "au poignet", bras: "au bras", main: "à la main", haut_dos: "au haut du dos",
  bas_dos: "au bas du dos", abdos: "aux abdos", hanche: "à la hanche", ischios: "à l'arrière de la cuisse",
  genou: "au genou", mollet: "au mollet", cheville: "à la cheville", pied: "au pied", tete: "à la tête", machoire: "à la mâchoire",
};
/** « au genou », « à l'épaule » ; zone inconnue : « (libellé) ». @param {string} zone */
export const zoneAu = zone => ZONE_AU[zone] || `(${zoneLabel(zone).toLowerCase()})`;

/** Prescription d'une série : « 4 × 8 à 60 kg », « 3 × 45 s », « 5 km », « 5 km en 30 min », « 20 répétitions ». @param {SerieAction} s */
function serieText(s) {
  const unit = s.sec !== undefined && s.m !== undefined ? `${distanceText(s.m)} en ${durationText(s.sec)}`
    : s.sec !== undefined ? durationText(s.sec) : s.m !== undefined ? distanceText(s.m) : s.reps !== undefined ? String(s.reps) : "";
  let t;
  if (s.sets !== undefined && unit) t = `${s.sets} × ${unit}`;
  else if (s.reps !== undefined && s.sec === undefined && s.m === undefined) t = `${s.reps} ${s.reps > 1 ? "répétitions" : "répétition"}`;
  else if (unit) t = unit;
  else t = s.sets !== undefined ? `${s.sets} ${s.sets > 1 ? "séries" : "série"}` : "";
  if (s.kg !== undefined) t = t ? `${t} à ${num(s.kg, 2)} kg` : `${num(s.kg, 2)} kg`;
  const extra = [];
  if (s.feel) extra.push(s.feel);
  if (s.rir !== undefined) extra.push(`${s.rir} en réserve`);
  return extra.length ? `${t} (${extra.join(", ")})` : t;
}

const SLEEP_WORDS = { 1: "mal dormi", 2: "nuit moyenne", 3: "bien dormi" };
const ENERGY_WORDS = { 1: "énergie basse", 2: "énergie moyenne", 3: "pleine forme" };

/**
 * Reçu lisible d'une action validée (« Squat : 4 × 8 à 60 kg », « Forme : bien dormi, énergie moyenne »).
 * @param {Action|Record<string, any>} action
 * @param {DicteeCtx} [ctx]
 * @returns {string}
 */
export function describeAction(action, ctx = {}) {
  const a = /** @type {Record<string, any>} */ (isObj(action) ? action : {});
  const c = isObj(ctx) ? ctx : {};
  try {
    switch (a.type) {
      case "serie": {
        const name = clean(a.exercise, 80) || "Exercice";
        const t = serieText(/** @type {SerieAction} */ (a));
        return t ? `${name} : ${t}` : name;
      }
      case "seance_faite": {
        let t = "Séance terminée";
        // Le mot en Essentiel, le chiffre ailleurs : la même règle que la fin de séance (EN-05).
        if (Number.isFinite(a.rpe)) t += c.level === "essentiel" ? ` · effort : ${effortWordLow(a.rpe)}` : ` · effort ${a.rpe}/10`;
        if (a.note) t += ` · « ${clean(a.note, 120)} »`;
        return t;
      }
      case "forme": {
        const parts = [];
        if (a.sleep in SLEEP_WORDS) parts.push(SLEEP_WORDS[/** @type {1|2|3} */ (a.sleep)] + (Number.isFinite(a.sleepH) ? ` (${hoursText(a.sleepH)})` : ""));
        else if (Number.isFinite(a.sleepH)) parts.push(`${hoursText(a.sleepH)} de sommeil`);
        if (a.energy in ENERGY_WORDS) parts.push(ENERGY_WORDS[/** @type {1|2|3} */ (a.energy)]);
        if (isObj(a.pain)) parts.push(a.pain.score === 0 ? `plus mal ${zoneAu(a.pain.zone)}` : `douleur ${zoneAu(a.pain.zone)} : ${a.pain.score}/10`);
        else if (a.noPain === true) parts.push("aucune douleur");
        return `Forme : ${parts.join(", ") || "non précisée"}`;
      }
      case "repas": {
        let t = `Repas : ${clean(a.label, 120) || "sans description"}`;
        if (Number.isFinite(a.kcal)) t += ` · ${num(a.kcal, 0)} kcal`;
        if (Number.isFinite(a.protein)) t += ` · ${num(a.protein, 0)} g de protéines`;
        return t;
      }
      case "poids":
        return `Poids : ${num(a.kg, 2)} kg`;
      case "mesure": {
        const m = measureOf(a.zone);
        return `${m ? m.name : "Mesure"} : ${num(a.cm, 1)} cm`;
      }
      case "habitude": {
        const h = Array.isArray(c.habits) ? c.habits.find(x => isObj(x) && x.id === a.id) : undefined;
        return `${clean(h ? h.label : a.id, 80) || "Habitude"} : ${a.done ? "fait" : "pas fait"}`;
      }
      case "note_coach":
        return `Message pour ${clean(c.coachFirstName, 40) || "ton coach"} : « ${clean(a.text, 160)} »`;
      default:
        return "Saisie non reconnue";
    }
  } catch {
    return "Saisie non reconnue";
  }
}
