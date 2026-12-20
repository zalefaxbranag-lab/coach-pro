// @ts-check
/**
 * Programmes (v4) : fabriques, réparation, copie liée pour un élève, différences lisibles,
 * descriptions et durées estimées. Tout est pur, sauf les fabriques new* (identifiants aléatoires).
 */
import { uid } from "../lib/ids.js";
import { hash } from "../lib/rng.js";
import { getExercise, exerciseByName } from "./exercises.js";

/** @typedef {import("../lib/types.js").Program} Program */
/** @typedef {import("../lib/types.js").Session} Session */
/** @typedef {import("../lib/types.js").Block} Block */
/** @typedef {import("../lib/types.js").Item} Item */
/** @typedef {import("../lib/types.js").Schedule} Schedule */
/** @typedef {import("../lib/types.js").GoalType} GoalType */
/** @typedef {import("../lib/types.js").Level} Level */
/** @typedef {Block["type"]} BlockType */

/** @type {{type:BlockType, label:string, hint:string}[]} */
export const BLOCK_TYPES = [
  { type: "series", label: "Séries", hint: "Un exercice après l'autre : séries, répétitions et repos." },
  { type: "superset", label: "Superset", hint: "Deux exercices enchaînés sans pause, puis repos. Plusieurs tours." },
  { type: "circuit", label: "Circuit", hint: "Plusieurs exercices à la suite, repos à la fin de chaque tour." },
  { type: "emom", label: "EMOM", hint: "Au début de chaque minute, les répétitions prévues. Le reste de la minute, tu récupères." },
  { type: "amrap", label: "AMRAP", hint: "Le plus de tours possible dans le temps donné, à ton rythme." },
  { type: "intervalles", label: "Intervalles", hint: "Effort et récupération en alternance, plusieurs fois." },
  { type: "mobilite", label: "Mobilité", hint: "Mouvements doux et étirements, sans charge." },
  { type: "texte", label: "Texte libre", hint: "Une consigne écrite, telle quelle." },
];

/** @type {{id:GoalType, label:string}[]} */
export const GOALS = [
  { id: "remise_en_forme", label: "Remise en forme" },
  { id: "perte_de_poids", label: "Perte de poids" },
  { id: "prise_de_muscle", label: "Prise de muscle" },
  { id: "force", label: "Force" },
  { id: "course", label: "Course à pied" },
  { id: "sante_bien_etre", label: "Santé et bien-être" },
  { id: "performance", label: "Performance" },
];

/** @type {{id:Level|'tous', label:string}[]} */
export const LEVELS = [
  { id: "essentiel", label: "Essentiel" },
  { id: "complet", label: "Complet" },
  { id: "expert", label: "Expert" },
  { id: "tous", label: "Tous niveaux" },
];

const TYPES = new Set(BLOCK_TYPES.map(b => b.type));
const GOAL_IDS = new Set(GOALS.map(g => g.id));
const LEVEL_IDS = new Set(LEVELS.map(l => l.id));
const SOURCE_KINDS = new Set(["bibliotheque", "import", "manuel"]);
const DAYS_SHORT = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"];
const LIMITS = { sessions: 40, blocks: 60, items: 60, alternatives: 10, lines: 2000, depth: 4 };

/* ================= Petits outils ================= */

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/** Texte sur une ligne, borné. @param {unknown} v @param {number} [max] */
function line(v, max = 200) {
  if (typeof v === "number" && Number.isFinite(v)) v = String(v);
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
/** Texte multi-lignes, borné. @param {unknown} v @param {number} [max] */
function para(v, max = 4000) {
  if (typeof v !== "string") return "";
  return v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}
/**
 * Nombre lisible (nombre ou texte « 72,5 »), dans [min, max] ; au-dessus : ramené à max ; en dessous ou invalide : undefined.
 * @param {unknown} v @param {number} min @param {number} max @param {boolean} [int]
 * @returns {number|undefined}
 */
function numIn(v, min, max, int = false) {
  let n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.trim().replace(",", ".")) : NaN;
  if (!Number.isFinite(n)) return undefined;
  if (int) n = Math.round(n);
  else n = Math.round(n * 100) / 100;
  if (n < min) return undefined;
  return n > max ? max : n;
}
/** Fourchette de répétitions : [8,10], 8, « 8-10 », « 8 à 10 ». @param {unknown} v @returns {[number,number]|undefined} */
function repsOf(v) {
  /** @type {unknown[]} */
  let pair = [];
  if (Array.isArray(v)) pair = v.flat(2).slice(0, 2);
  else if (typeof v === "number") pair = [v, v];
  else if (typeof v === "string") {
    const m = v.match(/(\d+)\s*(?:-|–|—|à|a|\/)\s*(\d+)/);
    if (m) pair = [m[1], m[2]];
    else if (/^\s*\d+\s*$/.test(v)) pair = [v, v];
  }
  if (pair.length === 1) pair = [pair[0], pair[0]];
  const a = numIn(pair[0], 1, 1000, true), b = numIn(pair[1], 1, 1000, true);
  if (a == null && b == null) return undefined;
  const lo = a ?? /** @type {number} */ (b), hi = b ?? lo;
  return lo <= hi ? [lo, hi] : [hi, lo];
}
/** Aplatit les tableaux imbriqués (profondeur bornée). @param {unknown} v @returns {unknown[]} */
function flat(v) {
  if (!Array.isArray(v)) return [];
  return v.flat(LIMITS.depth);
}
/** Sérialisation stable et sûre (pour un id déterministe). @param {unknown} v */
function safeJson(v) {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(typeof v);
  }
}
/** Nombre à la française : 62,5. @param {number} n */
const fr = n => String(Math.round(n * 100) / 100).replace(".", ",");
/** « 45 s », « 1 min 30 », « 2 min », « 1 h 05 ». @param {number} sec */
export function fmtSec(sec) {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  if (s < 3600) {
    const m = Math.floor(s / 60), r = s % 60;
    return r ? `${m} min ${String(r).padStart(2, "0")}` : `${m} min`;
  }
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}
/** « 400 m », « 1,5 km ». @param {number} m */
export function fmtDist(m) {
  return m >= 1000 ? `${fr(m / 1000)} km` : `${Math.round(m)} m`;
}

/* ================= Réparation ================= */

/**
 * @typedef {{ used:Set<string>, link:boolean }} Ctx
 */

/** Id unique dans le programme : garde l'id donné s'il est propre et libre, sinon en dérive un. @param {unknown} v @param {string} fallback @param {Ctx} ctx */
function idOf(v, fallback, ctx) {
  let id = line(v, 80);
  if (!id) id = fallback;
  if (ctx.used.has(id)) {
    let k = 2;
    while (ctx.used.has(`${id}-${k}`)) k++;
    id = `${id}-${k}`;
  }
  ctx.used.add(id);
  return id;
}

/** @param {unknown} raw @param {string} fallbackId @param {Ctx} ctx @returns {Item} */
function repairItem(raw, fallbackId, ctx) {
  const r = isObj(raw) ? raw : { name: line(raw, 120) };
  /** @type {Item} */
  const it = { id: idOf(r.id, fallbackId, ctx), name: "" };
  let exId = line(r.exerciseId, 80);
  const name = line(r.name, 120);
  if (!exId && ctx.link && name) exId = exerciseByName(name)?.id || "";
  if (exId) it.exerciseId = exId;
  it.name = name || getExercise(exId)?.name || line(r.sourceText, 120) || "Exercice";
  const sets = numIn(r.sets, 1, 50, true);
  if (sets != null) it.sets = sets;
  const reps = repsOf(r.reps);
  if (reps) it.reps = reps;
  const sec = numIn(r.sec, 1, 36000, true);
  if (sec != null) it.sec = sec;
  const m = numIn(r.m, 1, 100000);
  if (m != null) it.m = m;
  const kg = numIn(r.kg, 0, 1000);
  if (kg != null) it.kg = kg;
  const pct = numIn(r.pct, 1, 150);
  if (pct != null) it.pct = pct;
  const rir = numIn(r.rir, 0, 10);
  if (rir != null) it.rir = rir;
  const rpe = numIn(r.rpe, 1, 10);
  if (rpe != null) it.rpe = rpe;
  const tempo = line(r.tempo, 16);
  if (tempo) it.tempo = tempo;
  const rest = numIn(r.restSec, 0, 3600, true);
  if (rest != null) it.restSec = rest;
  const note = para(r.note, 500);
  if (note) it.note = note;
  const alts = [...new Set(flat(r.alternatives).map(a => line(a, 80)).filter(Boolean))].filter(a => a !== exId).slice(0, LIMITS.alternatives);
  if (alts.length) it.alternatives = alts;
  const src = para(r.sourceText, 1000);
  if (src) it.sourceText = src;
  const video = videoUrlOf(r.videoUrl);
  if (video) it.videoUrl = video;
  return it;
}

/**
 * Lien vers la démo d'un exercice (YouTube, Instagram…) : `https://` seulement, 300 caractères au plus, sans espace ;
 * sinon chaîne vide (le champ est alors retiré).
 * @param {unknown} v @returns {string}
 */
export function videoUrlOf(v) {
  if (typeof v !== "string") return "";
  const s = v.trim();
  if (!s || s.length > 300 || !/^https:\/\/[^\s/?#]+\.[^\s/?#]+/i.test(s) || /[\s\u0000-\u001f\u007f<>"]/.test(s)) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !!u.hostname && !u.username && !u.password ? s : "";
  } catch {
    return "";
  }
}

/** @param {unknown} raw @param {string} fallbackId @param {Ctx} ctx @returns {Block} */
function repairBlock(raw, fallbackId, ctx) {
  const r = isObj(raw) ? raw : { type: "texte", text: typeof raw === "string" || typeof raw === "number" ? String(raw) : "" };
  const known = typeof r.type === "string" && TYPES.has(/** @type {BlockType} */ (r.type));
  /** @type {Block} */
  const b = { id: idOf(r.id, fallbackId, ctx), type: known ? /** @type {BlockType} */ (r.type) : "texte", items: [] };
  const rounds = numIn(r.rounds, 1, 100, true);
  if (rounds != null) b.rounds = rounds;
  const minutes = numIn(r.minutes, 0.5, 600);
  if (minutes != null) b.minutes = minutes;
  const rest = numIn(r.restSec, 0, 3600, true);
  if (rest != null) b.restSec = rest;
  b.items = flat(r.items).slice(0, LIMITS.items).map((x, i) => repairItem(x, `${b.id}-i${i + 1}`, ctx));
  let text = para(r.text, 4000);
  if (!known && !text) {
    // type inconnu : on garde ce qu'on peut lire, en texte
    const label = line(r.type, 40);
    text = label ? `${label}` : "";
  }
  if (text) b.text = text;
  const src = para(r.sourceText, 4000);
  if (src) b.sourceText = src;
  return b;
}

/** @param {unknown} raw @param {number} i @param {string} pid @param {Ctx} ctx @returns {Session} */
function repairSession(raw, i, pid, ctx) {
  const r = isObj(raw) ? raw : { name: "", blocks: [{ type: "texte", text: typeof raw === "string" || typeof raw === "number" ? String(raw) : "" }] };
  const id = idOf(r.id, `${pid}-s${i + 1}`, ctx);
  /** @type {Session} */
  const s = { id, name: line(r.name, 80) || `Séance ${i < 26 ? String.fromCharCode(65 + i) : i + 1}`, blocks: [] };
  const focus = line(r.focus, 80);
  if (focus) s.focus = focus;
  const minutes = numIn(r.minutes, 1, 600, true);
  if (minutes != null) s.minutes = minutes;
  s.blocks = flat(r.blocks).slice(0, LIMITS.blocks).map((x, k) => repairBlock(x, `${id}-b${k + 1}`, ctx));
  const notes = para(r.notes, 2000);
  if (notes) s.notes = notes;
  return s;
}

/** @param {unknown} raw @param {number} nSessions @returns {Schedule} */
function repairSchedule(raw, nSessions) {
  const r = isObj(raw) ? raw : {};
  if (r.mode === "fixe") {
    const days = [...new Set(flat(r.days).map(d => numIn(d, 1, 99, true)).filter(d => d != null && d >= 1 && d <= 7))].sort((a, b) => a - b);
    if (days.length) return { mode: "fixe", days: /** @type {number[]} */ (days) };
  }
  const per = numIn(r.perWeek, 1, 7, true);
  if (r.mode === "souple" && per != null) return { mode: "souple", perWeek: per };
  return { mode: "souple", perWeek: Math.min(7, Math.max(1, nSessions || 3)) };
}

/**
 * Répare un programme sans jamais lever d'erreur : complète ce qui manque, assainit le reste,
 * convertit les types de bloc inconnus en « texte », ne perd pas le texte lisible.
 * Déterministe : les ids manquants sont dérivés de la position (et du contenu pour le programme).
 * @param {unknown} p
 * @param {{ linkExercises?:boolean }} [opts] linkExercises : relie les exercices sans id à la bibliothèque par leur nom
 * @returns {Program}
 */
export function repairProgram(p, opts = {}) {
  try {
    return repairUnsafe(p, !!(opts && opts.linkExercises));
  } catch {
    try {
      return repairUnsafe(null, false);
    } catch {
      return { id: "prg-secours", name: "Programme", goal: "remise_en_forme", level: "tous", schedule: { mode: "souple", perWeek: 3 }, sessions: [], version: 1, updatedAt: 0 };
    }
  }
}

/** @param {unknown} p @param {boolean} link @returns {Program} */
function repairUnsafe(p, link) {
  const r = isObj(p) ? p : Array.isArray(p) ? { sessions: p } : typeof p === "string" ? { name: "", sessions: [p] } : {};
  /** @type {Ctx} */
  const ctx = { used: new Set(), link };
  // Repli dérivé du contenu, calculé seulement sans id lisible (sérialiser tout le programme coûte cher).
  const pid = idOf(r.id, line(r.id, 80) ? "" : `prg-${hash(safeJson(p)).toString(36)}`, ctx);
  const sessions = flat(r.sessions).slice(0, LIMITS.sessions).map((s, i) => repairSession(s, i, pid, ctx));
  /** @type {Program} */
  const out = {
    id: pid,
    name: line(r.name, 120) || "Programme sans nom",
    goal: GOAL_IDS.has(r.goal) ? r.goal : "remise_en_forme",
    level: LEVEL_IDS.has(r.level) ? r.level : "tous",
    schedule: repairSchedule(r.schedule, sessions.length),
    sessions,
    version: numIn(r.version, 1, 1e9, true) ?? 1,
    updatedAt: numIn(r.updatedAt, 0, 8.64e15, true) ?? 0,
  };
  const weeks = numIn(r.weeks, 1, 104, true);
  if (weeks != null) out.weeks = weeks;
  const notes = para(r.notes, 4000);
  if (notes) out.notes = notes;
  if (isObj(r.source)) {
    /** @type {NonNullable<Program["source"]>} */
    const src = { kind: SOURCE_KINDS.has(r.source.kind) ? r.source.kind : "manuel" };
    const title = line(r.source.title, 200);
    if (title) src.title = title;
    const lines = flat(r.source.lines).filter(x => typeof x === "string" || typeof x === "number").slice(0, LIMITS.lines).map(x => String(x).slice(0, 1000));
    if (lines.length) src.lines = lines;
    out.source = src;
  }
  const templateId = line(r.templateId, 80);
  if (templateId) out.templateId = templateId;
  const tv = numIn(r.templateVersion, 1, 1e9, true);
  if (tv != null) out.templateVersion = tv;
  const clientId = line(r.clientId, 80);
  if (clientId) out.clientId = clientId;
  if (isObj(r.templateItems)) {
    /** @type {Record<string, string>} */
    const ti = {};
    let k = 0;
    for (const [id, sig] of Object.entries(r.templateItems)) {
      if (k++ >= LIMITS.sessions * LIMITS.blocks) break;
      const i = line(id, 80), v = line(sig, 16);
      if (i && v) ti[i] = v;
    }
    if (Object.keys(ti).length) out.templateItems = ti;
  }
  if (isObj(r.templateHead)) {
    /** @type {NonNullable<Program["templateHead"]>} */
    const th = {};
    for (const k of /** @type {const} */ (["name", "weeks", "notes"])) {
      const v = line(r.templateHead[k], 16);
      if (v) th[k] = v;
    }
    if (Object.keys(th).length) out.templateHead = th;
  }
  return out;
}

/**
 * Empreinte d'un exercice tel que le modèle le prescrit (sans la charge ni les alternatives, réglages propres à
 * l'élève) : sert à savoir si le modèle a changé cet exercice depuis la copie.
 * @param {Item} it @returns {string}
 */
export function itemSig(it) {
  if (!isObj(it)) return "";
  const { kg, alternatives, sourceText, id, ...rest } = /** @type {any} */ (it);
  return hash(safeJson(rest)).toString(36);
}
/**
 * Empreintes de tous les exercices d'un programme, par id (gardées dans la copie d'un élève : `templateItems`).
 * @param {Program} p @returns {Record<string, string>}
 */
export function templateSig(p) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const s of isObj(p) && Array.isArray(p.sessions) ? p.sessions : []) for (const it of itemsOf(s)) out[it.id] = itemSig(it);
  return out;
}
/**
 * Empreinte de l'en-tête d'un modèle (nom, durée, notes), gardée dans la copie d'un élève (`templateHead`) : sert à
 * savoir si le modèle a changé l'un d'eux depuis la copie. Sinon, la valeur de l'élève (durée prolongée, nom ou notes
 * écrits pour lui) est gardée quand le modèle est appliqué. La durée est gardée en clair (« 0 » : sans durée).
 * @param {Program} p @returns {{ name:string, weeks:string, notes:string }}
 */
export function headSig(p) {
  const r = /** @type {any} */ (isObj(p) ? p : {});
  const weeks = typeof r.weeks === "number" && Number.isFinite(r.weeks) ? r.weeks : 0;
  return { name: hash(String(r.name || "")).toString(36), weeks: String(weeks), notes: hash(String(r.notes || "")).toString(36) };
}

/**
 * Liste des problèmes d'un programme (vide = valide). Sert aux tests et aux contrôles d'import.
 * @param {unknown} p
 * @returns {string[]}
 */
export function validateProgram(p) {
  /** @type {string[]} */
  const errs = [];
  if (!isObj(p)) return ["pas un objet"];
  const str = (/** @type {unknown} */ v) => typeof v === "string" && v.length > 0;
  const okNum = (/** @type {unknown} */ v, lo = 0) => v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= lo);
  if (!str(p.id)) errs.push("id");
  if (!str(p.name)) errs.push("name");
  if (!GOAL_IDS.has(p.goal)) errs.push("goal");
  if (!LEVEL_IDS.has(p.level)) errs.push("level");
  const sc = p.schedule;
  if (!isObj(sc)) errs.push("schedule");
  else if (sc.mode === "fixe") {
    if (!Array.isArray(sc.days) || !sc.days.length || sc.days.some(d => !Number.isInteger(d) || d < 1 || d > 7)) errs.push("schedule.days");
  } else if (sc.mode === "souple") {
    if (!Number.isInteger(sc.perWeek) || sc.perWeek < 1 || sc.perWeek > 7) errs.push("schedule.perWeek");
  } else errs.push("schedule.mode");
  if (!Number.isInteger(p.version) || p.version < 1) errs.push("version");
  if (typeof p.updatedAt !== "number" || !Number.isFinite(p.updatedAt) || p.updatedAt < 0) errs.push("updatedAt");
  if (!Array.isArray(p.sessions)) return errs.concat("sessions");
  const ids = new Set();
  const seen = (/** @type {unknown} */ id, /** @type {string} */ where) => {
    if (!str(id)) errs.push(`${where}.id`);
    else if (ids.has(id)) errs.push(`${where}.id en double (${id})`);
    else ids.add(id);
  };
  seen(p.id, "programme");
  p.sessions.forEach((s, i) => {
    const w = `séance ${i + 1}`;
    if (!isObj(s)) return void errs.push(w);
    seen(s.id, w);
    if (!str(s.name)) errs.push(`${w}.name`);
    if (!Array.isArray(s.blocks)) return void errs.push(`${w}.blocks`);
    s.blocks.forEach((b, k) => {
      const wb = `${w} bloc ${k + 1}`;
      if (!isObj(b)) return void errs.push(wb);
      seen(b.id, wb);
      if (!TYPES.has(b.type)) errs.push(`${wb}.type`);
      if (!okNum(b.rounds, 1) || !okNum(b.minutes, 0) || !okNum(b.restSec, 0)) errs.push(`${wb}.nombres`);
      if (!Array.isArray(b.items)) return void errs.push(`${wb}.items`);
      b.items.forEach((it, j) => {
        const wi = `${wb} exercice ${j + 1}`;
        if (!isObj(it)) return void errs.push(wi);
        seen(it.id, wi);
        if (!str(it.name)) errs.push(`${wi}.name`);
        for (const k of ["sets", "sec", "m", "restSec", "pct", "rpe"]) if (!okNum(it[k], 0)) errs.push(`${wi}.${k}`);
        if (!okNum(it.kg, 0) || !okNum(it.rir, 0)) errs.push(`${wi}.kg/rir`);
        if (it.reps !== undefined && !(Array.isArray(it.reps) && it.reps.length === 2 && it.reps.every(n => Number.isInteger(n) && n >= 0) && it.reps[0] <= it.reps[1])) errs.push(`${wi}.reps`);
        if (it.alternatives !== undefined && !(Array.isArray(it.alternatives) && it.alternatives.every(str))) errs.push(`${wi}.alternatives`);
      });
    });
  });
  return errs;
}

/* ================= Fabriques (interface) ================= */

/**
 * Nouveau programme valide (id aléatoire), une séance vide par défaut.
 * @param {Partial<Program>} [patch]
 * @returns {Program}
 */
export function newProgram(patch = {}) {
  const pt = isObj(patch) ? patch : {};
  return repairProgram({
    id: uid("prg"),
    name: "Nouveau programme",
    goal: "remise_en_forme",
    level: "tous",
    schedule: { mode: "souple", perWeek: 3 },
    sessions: [newSession({ name: "Séance A" })],
    version: 1,
    updatedAt: 0,
    source: { kind: "manuel" },
    ...pt,
  });
}

/**
 * Nouvelle séance (id aléatoire).
 * @param {Partial<Session>} [patch]
 * @returns {Session}
 */
export function newSession(patch = {}) {
  const pt = isObj(patch) ? patch : {};
  const id = line(pt.id, 80) || uid("ses");
  return repairSession({ name: "Nouvelle séance", blocks: [], ...pt, id }, 0, id, { used: new Set(), link: false });
}

/** Réglages par défaut selon le type de bloc. @type {Record<string, Partial<Block>>} */
const BLOCK_DEFAULTS = {
  series: {},
  superset: { rounds: 3, restSec: 90 },
  circuit: { rounds: 3, restSec: 60 },
  emom: { minutes: 10 },
  amrap: { minutes: 10 },
  intervalles: { rounds: 8, restSec: 30 },
  mobilite: {},
  texte: { text: "" },
};

/**
 * Nouveau bloc (id aléatoire). Type inconnu → « texte ».
 * @param {unknown} type
 * @param {Partial<Block>} [patch]
 * @returns {Block}
 */
export function newBlock(type, patch = {}) {
  const t = typeof type === "string" && TYPES.has(/** @type {BlockType} */ (type)) ? /** @type {BlockType} */ (type) : "texte";
  const pt = isObj(patch) ? patch : {};
  const id = line(pt.id, 80) || uid("blk");
  const b = repairBlock({ ...BLOCK_DEFAULTS[t], ...pt, type: t, id }, id, { used: new Set(), link: false });
  if (t === "texte" && b.text === undefined) b.text = "";
  return b;
}

/**
 * Nouvel exercice de séance (id aléatoire). Accepte un id de la bibliothèque ou un nom libre :
 * le nom est repris de la bibliothèque quand l'exercice est reconnu. Aucune prescription inventée.
 * @param {unknown} exerciseIdOrName
 * @param {Partial<Item>} [patch]
 * @returns {Item}
 */
export function newItem(exerciseIdOrName, patch = {}) {
  const ex = getExercise(exerciseIdOrName) || exerciseByName(exerciseIdOrName);
  const pt = isObj(patch) ? patch : {};
  const id = line(pt.id, 80) || uid("itm");
  /** @type {Partial<Item>} */
  const base = ex ? { exerciseId: ex.id, name: ex.name } : { name: line(exerciseIdOrName, 120) || "Exercice" };
  return repairItem({ ...base, ...pt, id }, id, { used: new Set(), link: false });
}

/* ================= Copie liée ================= */

/**
 * Modèle réparé (en JSON), empreintes de ses exercices et de son en-tête, par objet modèle. Les modèles ne se modifient
 * pas sur place (bibliothèque partagée, monde immuable : un changement crée un nouvel objet) ; garde-fou en plus :
 * version, date, liste des séances, nom, durée et notes doivent être les mêmes.
 * @type {WeakMap<object, { version:unknown, updatedAt:unknown, sessions:unknown, name:unknown, weeks:unknown, notes:unknown,
 *   json:string, sig:Record<string, string>, head:{ name:string, weeks:string, notes:string } }>}
 */
const CLONE_BASE = new WeakMap();

/**
 * Copie profonde d'un modèle pour un élève. Les ids des séances, blocs et exercices sont conservés
 * (c'est ce qui permet d'appliquer plus tard les changements du modèle). La copie garde l'empreinte de chaque exercice
 * (`templateItems`) et de l'en-tête du modèle (`templateHead` : nom, durée, notes).
 * @param {Program} template
 * @param {{ clientId:string, id?:string, now?:number }} opts
 * @returns {Program}
 */
export function cloneForClient(template, { clientId, id, now } = /** @type {any} */ ({})) {
  // Réparer un modèle coûte cher : fait une fois par objet modèle, puis chaque copie part du JSON gardé.
  const t = /** @type {any} */ (template);
  let hit = isObj(t) ? CLONE_BASE.get(t) : undefined;
  if (!hit || hit.version !== t.version || hit.updatedAt !== t.updatedAt || hit.sessions !== t.sessions
    || hit.name !== t.name || hit.weeks !== t.weeks || hit.notes !== t.notes) {
    const fixed = repairProgram(template);
    const o = isObj(t) ? t : {};
    hit = { version: o.version, updatedAt: o.updatedAt, sessions: o.sessions, name: o.name, weeks: o.weeks, notes: o.notes,
      json: JSON.stringify(fixed), sig: templateSig(fixed), head: headSig(fixed) };
    if (isObj(t)) CLONE_BASE.set(t, hit);
  }
  /** @type {Program} */
  const copy = JSON.parse(hit.json);
  const base = { id: copy.id, version: copy.version, updatedAt: copy.updatedAt };
  const sig = { ...hit.sig };
  copy.id = line(id, 80) || `${base.id}-${line(clientId, 60) || "eleve"}`;
  copy.templateId = base.id;
  copy.templateVersion = base.version;
  const cid = line(clientId, 80);
  if (cid) copy.clientId = cid;
  else delete copy.clientId;
  copy.version = 1;
  copy.updatedAt = typeof now === "number" && Number.isFinite(now) && now >= 0 ? now : base.updatedAt;
  if (Object.keys(sig).length) copy.templateItems = sig;
  else delete copy.templateItems;
  copy.templateHead = { ...hit.head };
  return copy;
}

/* ================= Descriptions ================= */

/** Volume compact « 4×8 », « 4×8–10 », « 3×45 s », « 400 m ». @param {Item} it */
function volume(it, sep = " × ") {
  /** @type {string} */
  let what = "";
  if (Array.isArray(it.reps)) what = it.reps[0] === it.reps[1] ? `${it.reps[0]}` : `${it.reps[0]}–${it.reps[1]}`;
  else if (it.m && it.sec) what = `${fmtDist(it.m)} en ${fmtSec(it.sec)}`;
  else if (it.sec) what = fmtSec(it.sec);
  else if (it.m) what = fmtDist(it.m);
  if (it.sets && what) return `${it.sets}${sep}${what}`;
  if (it.sets) return it.sets > 1 ? `${it.sets} séries` : "1 série";
  if (what && Array.isArray(it.reps)) return `${what} ${it.reps[1] > 1 ? "répétitions" : "répétition"}`;
  return what;
}

/**
 * Prescription lisible : « 4 × 8–10 · 60 kg · RIR 2 · repos 1 min 30 », « 3 × 45 s », « 400 m ».
 * Omet ce qui manque ; chaîne vide si rien.
 * @param {Item} item
 * @returns {string}
 */
export function describeItem(item) {
  if (!isObj(item)) return "";
  const it = /** @type {Item} */ (item);
  const parts = [];
  const vol = volume(it);
  if (vol) parts.push(vol);
  if (typeof it.kg === "number" && Number.isFinite(it.kg) && it.kg > 0) parts.push(`${fr(it.kg)} kg`);
  if (typeof it.pct === "number" && Number.isFinite(it.pct)) parts.push(`${fr(it.pct)} % du max`);
  if (typeof it.rir === "number" && Number.isFinite(it.rir)) parts.push(`RIR ${fr(it.rir)}`);
  if (typeof it.rpe === "number" && Number.isFinite(it.rpe)) parts.push(`RPE ${fr(it.rpe)}`);
  if (it.tempo) parts.push(`tempo ${it.tempo}`);
  if (typeof it.restSec === "number" && Number.isFinite(it.restSec) && it.restSec > 0) parts.push(`repos ${fmtSec(it.restSec)}`);
  return parts.join(" · ");
}

/** @param {number} n */
const tours = n => `${n} ${n > 1 ? "tours" : "tour"}`;

/**
 * Nom d'un type de bloc pour un niveau d'élève, avec la durée si elle est donnée. Les sigles EMOM et AMRAP en Expert
 * seulement ; sinon des mots : « Chaque minute · 10 min », « Max de tours · 12 min ». Les autres types gardent leur nom
 * (« Circuit », « Mobilité · 8 min »). Le coach voit les sigles : passe "expert".
 * @param {BlockType|string} type @param {Level|'tous'|string|null|undefined} level @param {number} [minutes]
 * @returns {string}
 */
export function blockLabel(type, level, minutes) {
  const expert = level === "expert";
  const mins = typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0 ? `${fr(minutes)} min` : "";
  const short = type === "emom" || type === "amrap";
  const name = type === "emom" ? (expert ? "EMOM" : "Chaque minute")
    : type === "amrap" ? (expert ? "AMRAP" : "Max de tours")
      : type === "texte" ? "Consigne"
        : (BLOCK_TYPES.find(b => b.type === type) || { label: "Bloc" }).label;
  if (!mins) return name;
  return short && expert ? `${name} ${mins}` : `${name} · ${mins}`;
}

/**
 * En-tête lisible d'un bloc : « Superset · 3 tours », « EMOM 12 min », « AMRAP 10 min »,
 * « Intervalles 8 × 30 s / 30 s ». Avec un niveau autre qu'Expert, EMOM et AMRAP en mots (voir `blockLabel`) :
 * « Chaque minute · 12 min », « Max de tours · 10 min ». Sans niveau : les sigles (écrans du coach).
 * @param {Block} block
 * @param {Level|'tous'|string} [level]
 * @returns {string}
 */
export function describeBlock(block, level = "expert") {
  if (!isObj(block)) return "";
  const b = /** @type {Block} */ (block);
  const rest = typeof b.restSec === "number" && b.restSec > 0 ? ` · repos ${fmtSec(b.restSec)}` : "";
  const mins = typeof b.minutes === "number" && b.minutes > 0 ? `${fr(b.minutes)} min` : "";
  switch (b.type) {
    case "series":
      return "Séries";
    case "superset":
      return `Superset${b.rounds ? ` · ${tours(b.rounds)}` : ""}${rest}`;
    case "circuit":
      return `Circuit${b.rounds ? ` · ${tours(b.rounds)}` : ""}${rest}`;
    case "emom":
    case "amrap":
      return blockLabel(b.type, level, b.minutes);
    case "intervalles": {
      const first = Array.isArray(b.items) ? b.items.find(i => isObj(i) && (i.sec || i.m)) : undefined;
      const work = first ? (first.m ? fmtDist(first.m) : fmtSec(/** @type {number} */ (first.sec))) : "";
      if (!b.rounds && !work) return "Intervalles";
      const head = b.rounds && work ? `${b.rounds} × ${work}` : b.rounds ? tours(b.rounds) : work;
      return `Intervalles ${head}${typeof b.restSec === "number" && b.restSec > 0 ? ` / ${fmtSec(b.restSec)}` : ""}`;
    }
    case "mobilite":
      return mins ? `Mobilité · ${mins}` : b.rounds ? `Mobilité · ${tours(b.rounds)}` : "Mobilité";
    default:
      return "Consigne";
  }
}

/* ================= Durées ================= */

/** Durée d'une exécution (une série, un passage), en secondes. @param {Item} it @param {number} [fallback] */
function execSec(it, fallback = 40) {
  if (it.sec && it.m) return it.sec;
  if (it.sec) return it.sec;
  if (it.m) {
    const ex = getExercise(it.exerciseId);
    const speed = ex?.pattern === "porte" || ex?.region === "mobilite" ? 1 : ex?.id === "natation" ? 0.8 : ex?.id === "marche-rapide" ? 1.6 : 3.3; // m/s
    return it.m / speed;
  }
  if (Array.isArray(it.reps)) {
    const reps = (it.reps[0] + it.reps[1]) / 2;
    const t = typeof it.tempo === "string" ? it.tempo.match(/\d/g) : null;
    const perRep = t && t.length >= 2 ? Math.min(12, Math.max(2, t.reduce((s, d) => s + Number(d), 0))) : 3.5;
    return reps * perRep;
  }
  return fallback;
}

/** Minutes d'un bloc (estimation). @param {Block} b */
function blockSec(b) {
  const items = Array.isArray(b.items) ? b.items.filter(isObj) : [];
  if ((b.type === "emom" || b.type === "amrap") && b.minutes) return b.minutes * 60;
  if (b.minutes && (b.type === "mobilite" || b.type === "texte" || b.type === "circuit" || b.type === "intervalles")) return b.minutes * 60;
  switch (b.type) {
    case "series": {
      let s = 0;
      for (const it of items) {
        const long = (it.sec && it.sec >= 300) || (it.m && it.m >= 1000);
        const sets = it.sets || (long ? 1 : 3);
        const rest = it.restSec ?? b.restSec ?? (long ? 0 : 90);
        // chaque série : exécution + repos (le dernier sert de transition) + 15 s pour noter et régler ; 30 s d'installation
        s += sets * (execSec(it) + rest + 15) + 30;
      }
      return s;
    }
    case "superset":
    case "circuit": {
      const rounds = b.rounds || Math.max(1, ...items.map(i => i.sets || 0)) || 3;
      const pass = items.reduce((s, it) => s + execSec(it) + 15, 0);
      const rest = b.restSec ?? (b.type === "superset" ? 90 : 60);
      return rounds * pass + Math.max(0, rounds - 1) * rest + 60;
    }
    case "emom":
    case "amrap":
      return 10 * 60;
    case "intervalles": {
      const rounds = b.rounds || 6;
      const work = items.length ? items.reduce((s, it) => s + execSec(it, 30), 0) : 30;
      return rounds * (work + (b.restSec ?? 30)) + 60;
    }
    case "mobilite":
      return items.reduce((s, it) => s + (it.sets || b.rounds || 1) * (it.sec || (Array.isArray(it.reps) ? execSec(it) : 30)) + 10, 0) || 300;
    default: {
      const m = typeof b.text === "string" ? b.text.match(/(\d{1,3})\s*(?:min|minutes?)\b/i) : null;
      return m ? Math.min(180, Number(m[1])) * 60 : 180;
    }
  }
}

/**
 * Durée estimée d'une séance, en minutes (arrondie à 5 min), d'après son contenu :
 * séries × (exécution + repos), blocs minutés, installation entre exercices.
 * @param {Session} session
 * @returns {number}
 */
export function estimateMinutes(session) {
  if (!isObj(session) || !Array.isArray(session.blocks)) return 0;
  const sec = session.blocks.filter(isObj).reduce((s, b) => s + blockSec(/** @type {Block} */ (b)), 0);
  if (!(sec > 0)) return 0;
  return Math.max(5, Math.round(sec / 60 / 5) * 5);
}

/**
 * Durée d'une séance en minutes : celle fixée par le coach si elle existe, sinon l'estimation.
 * @param {Session} session
 * @returns {number}
 */
export function sessionMinutes(session) {
  if (isObj(session) && typeof session.minutes === "number" && Number.isFinite(session.minutes) && session.minutes > 0) return Math.round(session.minutes);
  return estimateMinutes(session);
}

/**
 * Résumé du planning : « 4 séances · lun, mar, jeu, ven » / « 3 séances par semaine, jours libres ».
 * @param {Program} p
 * @returns {string}
 */
export function programSummary(p) {
  const pr = isObj(p) ? p : {};
  const sc = isObj(pr.schedule) ? pr.schedule : null;
  if (sc && sc.mode === "fixe" && Array.isArray(sc.days)) {
    const days = [...new Set(sc.days.filter(d => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b);
    if (days.length) return `${days.length} ${days.length > 1 ? "séances" : "séance"} · ${days.map(d => DAYS_SHORT[d - 1]).join(", ")}`;
  }
  let n = sc && sc.mode === "souple" && Number.isInteger(sc.perWeek) && sc.perWeek >= 1 ? sc.perWeek : 0;
  if (!n) n = Math.min(7, Math.max(1, Array.isArray(pr.sessions) ? pr.sessions.length : 3));
  return `${n} ${n > 1 ? "séances" : "séance"} par semaine, jours libres`;
}

/* ================= Parcours ================= */

/**
 * Exercices d'une séance à plat, dans l'ordre d'exécution des blocs.
 * @param {Session} session
 * @returns {Item[]}
 */
export function itemsOf(session) {
  if (!isObj(session) || !Array.isArray(session.blocks)) return [];
  /** @type {Item[]} */
  const out = [];
  for (const b of session.blocks) if (isObj(b) && Array.isArray(b.items)) for (const it of b.items) if (isObj(it)) out.push(/** @type {Item} */ (it));
  return out;
}

/**
 * Retrouve un exercice de séance par son id.
 * @param {Program} program
 * @param {string} itemId
 * @returns {{session:Session, block:Block, item:Item}|null}
 */
export function findItem(program, itemId) {
  if (!isObj(program) || !Array.isArray(program.sessions) || typeof itemId !== "string") return null;
  for (const session of program.sessions) {
    if (!isObj(session) || !Array.isArray(session.blocks)) continue;
    for (const block of session.blocks) {
      if (!isObj(block) || !Array.isArray(block.items)) continue;
      for (const item of block.items) if (isObj(item) && item.id === itemId) return { session, block, item };
    }
  }
  return null;
}

/* ================= Différences ================= */

/** @typedef {{ kind:'ajout'|'retrait'|'modif', label:string }} Change */

/** Prescription compacte pour les différences. @param {Item} it */
function shortPresc(it) {
  const parts = [];
  const vol = volume(it, "×");
  if (vol) parts.push(vol);
  if (typeof it.kg === "number" && it.kg > 0) parts.push(`${fr(it.kg)} kg`);
  if (typeof it.pct === "number") parts.push(`${fr(it.pct)} %`);
  if (typeof it.rir === "number") parts.push(`RIR ${fr(it.rir)}`);
  if (typeof it.rpe === "number") parts.push(`RPE ${fr(it.rpe)}`);
  if (it.tempo) parts.push(`tempo ${it.tempo}`);
  if (typeof it.restSec === "number" && it.restSec > 0) parts.push(`repos ${fmtSec(it.restSec)}`);
  return parts.join(" · ");
}
/** @param {Schedule} s */
function schedText(s) {
  return programSummary(/** @type {any} */ ({ schedule: s, sessions: [] }));
}
/** @param {Session} s */
const sName = s => s.name || "Séance";
/** @param {unknown} a @param {unknown} b */
const same = (a, b) => safeJson(a) === safeJson(b);

/**
 * Différences lisibles entre deux versions d'un programme (a = avant, b = après).
 * Exemples : « Séance A : Squat 4×8 → 4×6 », « Ajout : Fentes marchées (Séance B) ».
 * @param {Program} a
 * @param {Program} b
 * @returns {Change[]}
 */
export function diffPrograms(a, b) {
  const A = repairProgram(a), B = repairProgram(b);
  /** @type {Change[]} */
  const out = [];
  if (A.name !== B.name) out.push({ kind: "modif", label: `Nom : ${A.name} → ${B.name}` });
  if (!same(A.schedule, B.schedule)) out.push({ kind: "modif", label: `Planning : ${schedText(A.schedule)} → ${schedText(B.schedule)}` });
  if ((A.weeks ?? 0) !== (B.weeks ?? 0)) out.push({ kind: "modif", label: `Durée : ${A.weeks ? `${A.weeks} semaines` : "non précisée"} → ${B.weeks ? `${B.weeks} semaines` : "non précisée"}` });
  if ((A.notes || "") !== (B.notes || "")) out.push({ kind: "modif", label: "Notes du programme modifiées" });

  const keyS = (/** @type {Session} */ s) => s.id;
  const aS = new Map(A.sessions.map(s => [keyS(s), s]));
  const bS = new Map(B.sessions.map(s => [keyS(s), s]));
  // séances appariées par id, sinon par nom
  /** @type {Map<string, Session>} */
  const pairOf = new Map();
  for (const s of B.sessions) {
    if (aS.has(s.id)) pairOf.set(s.id, /** @type {Session} */ (aS.get(s.id)));
  }
  const freeA = A.sessions.filter(s => !bS.has(s.id));
  for (const s of B.sessions) {
    if (pairOf.has(s.id)) continue;
    const k = freeA.findIndex(x => x.name === s.name);
    if (k >= 0) { pairOf.set(s.id, freeA[k]); freeA.splice(k, 1); }
  }
  for (const s of freeA) out.push({ kind: "retrait", label: `Retrait : ${sName(s)}` });
  for (const s of B.sessions) {
    const old = pairOf.get(s.id);
    if (!old) {
      out.push({ kind: "ajout", label: `Ajout : ${sName(s)}${s.focus ? ` (${s.focus})` : ""}` });
      continue;
    }
    diffSession(old, s, out);
  }
  return out;
}

/** @param {Session} a @param {Session} b @param {Change[]} out */
function diffSession(a, b, out) {
  const where = sName(b);
  if (a.name !== b.name) out.push({ kind: "modif", label: `${sName(a)} renommée : ${b.name}` });
  if ((a.focus || "") !== (b.focus || "")) out.push({ kind: "modif", label: `${where} : objectif ${a.focus || "—"} → ${b.focus || "—"}` });
  if ((a.notes || "") !== (b.notes || "")) out.push({ kind: "modif", label: `${where} : notes modifiées` });
  // blocs (paramètres et consignes)
  const aB = new Map(a.blocks.map(x => [x.id, x]));
  const bB = new Map(b.blocks.map(x => [x.id, x]));
  for (const nb of b.blocks) {
    const ob = aB.get(nb.id);
    if (!ob) {
      if (nb.type === "texte" || !nb.items.length) out.push({ kind: "ajout", label: `Ajout : ${nb.type === "texte" ? "consigne" : describeBlock(nb)} (${where})` });
      else if (nb.type !== "series") out.push({ kind: "ajout", label: `Ajout : bloc ${describeBlock(nb)} (${where})` });
      continue;
    }
    const oh = describeBlock(ob), nh = describeBlock(nb);
    if (oh !== nh) out.push({ kind: "modif", label: `${where} : ${oh} → ${nh}` });
    if ((ob.text || "") !== (nb.text || "")) out.push({ kind: "modif", label: `${where} : consigne modifiée` });
  }
  for (const ob of a.blocks) {
    if (!bB.has(ob.id) && (ob.type === "texte" || !ob.items.length)) out.push({ kind: "retrait", label: `Retrait : ${ob.type === "texte" ? "consigne" : describeBlock(ob)} (${where})` });
    else if (!bB.has(ob.id) && ob.type !== "series") out.push({ kind: "retrait", label: `Retrait : bloc ${describeBlock(ob)} (${where})` });
  }
  // exercices, appariés par id puis par exercice
  const aI = itemsOf(a), bI = itemsOf(b);
  const aById = new Map(aI.map(i => [i.id, i]));
  /** @type {Map<string, Item>} */
  const pair = new Map();
  for (const it of bI) if (aById.has(it.id)) pair.set(it.id, /** @type {Item} */ (aById.get(it.id)));
  const usedA = new Set([...pair.values()].map(i => i.id));
  for (const it of bI) {
    if (pair.has(it.id)) continue;
    const m = aI.find(x => !usedA.has(x.id) && !bI.some(y => y.id === x.id) && ((x.exerciseId && x.exerciseId === it.exerciseId) || x.name === it.name));
    if (m) { pair.set(it.id, m); usedA.add(m.id); }
  }
  for (const it of aI) if (!usedA.has(it.id)) out.push({ kind: "retrait", label: `Retrait : ${it.name} (${where})` });
  for (const it of bI) {
    const old = pair.get(it.id);
    if (!old) { out.push({ kind: "ajout", label: `Ajout : ${it.name} (${where})` }); continue; }
    if ((old.exerciseId || old.name) !== (it.exerciseId || it.name) || old.name !== it.name) {
      out.push({ kind: "modif", label: `${where} : ${old.name} remplacé par ${it.name}` });
    }
    const op = shortPresc(old), np = shortPresc(it);
    if (op !== np) out.push({ kind: "modif", label: `${where} : ${it.name} ${op || "—"} → ${np || "—"}` });
    if ((old.note || "") !== (it.note || "")) out.push({ kind: "modif", label: `${where} : ${it.name}, note modifiée` });
    if (!same(old.alternatives || [], it.alternatives || [])) out.push({ kind: "modif", label: `${where} : ${it.name}, alternatives modifiées` });
    if ((old.videoUrl || "") !== (it.videoUrl || "")) out.push({ kind: "modif", label: `${where} : ${it.name}, lien de démo ${!it.videoUrl ? "retiré" : old.videoUrl ? "modifié" : "ajouté"}` });
  }
  // ordre
  const common = bI.filter(i => pair.has(i.id)).map(i => /** @type {Item} */ (pair.get(i.id)).id);
  const orderA = aI.map(i => i.id).filter(id => common.includes(id));
  if (common.join("|") !== orderA.join("|")) out.push({ kind: "modif", label: `${where} : ordre des exercices modifié` });
}
