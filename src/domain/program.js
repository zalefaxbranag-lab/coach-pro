// @ts-check
/**
 * Programmes (v4) : fabriques, réparation, copie liée pour un élève, différences lisibles,
 * descriptions et durées estimées. Tout est pur, sauf les fabriques new* (identifiants aléatoires).
 */
import { uid } from "../lib/ids.js";
import { hash } from "../lib/rng.js";
import { plural } from "../lib/format.js";
import { getExercise, exerciseByName, gearIn, bodyweightVariant, isFeasible, normText, isPerHand } from "./exercises.js";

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

/**
 * Public visé par un programme (niveau sportif), à ne pas confondre avec le niveau de suivi dans l'app (`level` :
 * Essentiel, Complet, Expert). Facultatif.
 * @type {{id:'debutant'|'intermediaire'|'confirme', label:string}[]}
 */
export const AUDIENCES = [
  { id: "debutant", label: "Débutant" },
  { id: "intermediaire", label: "Intermédiaire" },
  { id: "confirme", label: "Confirmé" },
];

const TYPES = new Set(BLOCK_TYPES.map(b => b.type));
const AUDIENCE_IDS = new Set(AUDIENCES.map(a => a.id));
const GOAL_IDS = new Set(GOALS.map(g => g.id));
const LEVEL_IDS = new Set(LEVELS.map(l => l.id));
const SOURCE_KINDS = new Set(["bibliotheque", "import", "manuel"]);
const DAYS_SHORT = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"];
const LIMITS = { sessions: 40, blocks: 60, items: 60, alternatives: 10, lines: 2000, depth: 4 };
/** Champs d'en-tête qu'une copie peut avoir à elle (`templateHead`). */
const HEAD_KEYS = /** @type {const} */ (["name", "weeks", "notes", "goal", "level", "coachNotes", "audience"]);
/** Champs d'une séance, fusionnés un à un (`templateSessions`). */
const SESSION_KEYS = /** @type {const} */ (["name", "focus", "minutes", "notes"]);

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
 * auto : exercices reliés à la bibliothèque par leur nom pendant cette réparation (avec le nom écrit) ; client : copie
 * d'un élève (seule à garder les choix du coach faits pour lui : `kgAt`, `secAt`).
 * @typedef {{ used:Set<string>, link:boolean, auto?:{ it:Item, name:string }[], client?:boolean }} Ctx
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
  const byName = !exId && ctx.link && !!name;
  if (byName) exId = exerciseByName(name)?.id || "";
  if (exId) {
    it.exerciseId = exId;
    if (byName) ctx.auto?.push({ it, name });
  }
  it.name = name || getExercise(exId)?.name || line(r.sourceText, 120) || "Exercice";
  const sets = numIn(r.sets, 1, 50, true);
  if (sets != null) it.sets = sets;
  const reps = repsOf(r.reps);
  if (reps) it.reps = reps;
  const sec = numIn(r.sec, 1, 36000, true);
  if (sec != null) it.sec = sec;
  const secAt = ctx.client && sec != null ? numIn(r.secAt, 1, 8.64e15, true) : null;
  if (secAt != null) it.secAt = secAt;
  const m = numIn(r.m, 1, 100000);
  if (m != null) it.m = m;
  const kg = numIn(r.kg, 0, 1000);
  if (kg != null) it.kg = kg;
  // Charge ou durée choisie à la main par le coach pour cet élève, et quand (engine/progression.js, `coachSetting`).
  const kgAt = ctx.client && kg != null ? numIn(r.kgAt, 1, 8.64e15, true) : null;
  if (kgAt != null) it.kgAt = kgAt;
  const pct = numIn(r.pct, 1, 150);
  if (pct != null) it.pct = pct;
  const pctAt = ctx.client && pct != null ? numIn(r.pctAt, 1, 8.64e15, true) : null;
  if (pctAt != null) it.pctAt = pctAt;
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

/**
 * Fiche « maison » : un nom nu (« Squats ») relié par son nom à un exercice de salle (Squat barre) alors que tout le
 * reste du programme se fait sans matériel → la version sans matériel du même mouvement (Squat poids du corps).
 * Il faut au moins deux autres exercices reliés, tous faisables sans matériel ; sinon rien ne change.
 * Le nom écrit par le coach reste tel quel.
 * @param {{ it:Item, name:string }[]} auto
 * @param {Session[]} sessions
 */
function homeRelink(auto, sessions) {
  const doubt = auto.filter(a => !!a.it.exerciseId && !isFeasible(a.it.exerciseId, []) && !gearIn(a.name).length);
  if (!doubt.length) return;
  const odd = new Set(doubt.map(a => a.it));
  const sure = sessions.flatMap(s => s.blocks.flatMap(b => b.items)).filter(it => !!it.exerciseId && !odd.has(it));
  if (sure.length < 2 || !sure.every(it => isFeasible(it.exerciseId, []))) return;
  for (const a of doubt) {
    const alt = bodyweightVariant(a.it.exerciseId, a.name);
    if (!alt) continue;
    a.it.exerciseId = alt.id;
    if (a.it.alternatives) {
      const rest = a.it.alternatives.filter(x => x !== alt.id);
      if (rest.length) a.it.alternatives = rest;
      else delete a.it.alternatives;
    }
  }
}

/** @param {unknown} p @param {boolean} link @returns {Program} */
function repairUnsafe(p, link) {
  const r = isObj(p) ? p : Array.isArray(p) ? { sessions: p } : typeof p === "string" ? { name: "", sessions: [p] } : {};
  /** @type {Ctx} */
  const ctx = link ? { used: new Set(), link, auto: [] } : { used: new Set(), link };
  if (line(r.clientId, 80)) ctx.client = true;
  // Repli dérivé du contenu, calculé seulement sans id lisible (sérialiser tout le programme coûte cher).
  const pid = idOf(r.id, line(r.id, 80) ? "" : `prg-${hash(safeJson(p)).toString(36)}`, ctx);
  const sessions = flat(r.sessions).slice(0, LIMITS.sessions).map((s, i) => repairSession(s, i, pid, ctx));
  if (ctx.auto) homeRelink(ctx.auto, sessions);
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
  const coachNotes = para(r.coachNotes, 4000);
  if (coachNotes) out.coachNotes = coachNotes;
  if (AUDIENCE_IDS.has(r.audience)) out.audience = r.audience;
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
      const i = line(id, 80), v = line(sig, 80);
      if (i && v) ti[i] = v;
    }
    if (Object.keys(ti).length) out.templateItems = ti;
  }
  if (isObj(r.templateHead)) {
    /** @type {NonNullable<Program["templateHead"]>} */
    const th = {};
    for (const k of HEAD_KEYS) {
      const v = line(r.templateHead[k], 16);
      if (v) th[k] = v;
    }
    if (Object.keys(th).length) out.templateHead = th;
  }
  // Tableau vide gardé : la base est connue (un modèle sans séance), ce n'est pas une copie ancienne.
  if (Array.isArray(r.templateSessions)) out.templateSessions = repairTree(r.templateSessions);
  return out;
}

/**
 * Empreinte de structure d'une copie (`templateSessions`) assainie : ids sur une ligne (80 caractères), empreintes
 * courtes (16 caractères par champ de séance, 64 pour les réglages d'un bloc), chaque id une seule fois, aux mêmes plafonds que le programme (séances, blocs par séance, exercices
 * par bloc) et, en tout, 2 400 blocs et 2 400 exercices au plus (le plafond de `templateItems`).
 * @param {unknown[]} raw @returns {NonNullable<Program["templateSessions"]>}
 */
function repairTree(raw) {
  /** @type {NonNullable<Program["templateSessions"]>} */
  const out = [];
  const seen = new Set();
  const max = LIMITS.sessions * LIMITS.blocks;
  let nBlocks = 0, nItems = 0;
  for (const s of raw.slice(0, LIMITS.sessions)) {
    const id = isObj(s) ? line(s.id, 80) : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    /** @type {(typeof out)[number]} */
    const e = { id, blocks: [] };
    for (const k of SESSION_KEYS) {
      const v = line(/** @type {any} */ (s)[k], 16);
      if (v) e[k] = v;
    }
    const blocks = /** @type {any} */ (s).blocks;
    for (const b of Array.isArray(blocks) ? blocks.slice(0, LIMITS.blocks) : []) {
      const bid = isObj(b) ? line(b.id, 80) : "";
      if (!bid || seen.has(bid) || nBlocks >= max) continue;
      seen.add(bid);
      nBlocks++;
      /** @type {string[]} */
      const items = [];
      for (const x of Array.isArray(/** @type {any} */ (b).items) ? /** @type {any} */ (b).items.slice(0, LIMITS.items) : []) {
        const iid = line(x, 80);
        if (!iid || seen.has(iid) || nItems >= max) continue;
        seen.add(iid);
        nItems++;
        items.push(iid);
      }
      /** @type {(typeof e.blocks)[number]} */
      const eb = { id: bid, items };
      const sig = line(/** @type {any} */ (b).sig, 64);
      if (sig) eb.sig = sig;
      e.blocks.push(eb);
    }
    out.push(e);
  }
  return out;
}

/**
 * Empreinte d'un seul tenant d'un exercice (sans la charge ni les alternatives) : celle des copies faites avant les
 * empreintes par champ (`itemBase`). Sert seulement à fusionner ces copies plus anciennes.
 * @param {Item} it @returns {string}
 */
export function itemSig(it) {
  if (!isObj(it)) return "";
  const { kg, kgAt, secAt, pctAt, alternatives, sourceText, id, ...rest } = /** @type {any} */ (it);
  return hash(safeJson(rest)).toString(36);
}

/**
 * Groupes de champs d'un exercice, fusionnés un à un : l'exercice lui-même (id de la bibliothèque, sinon nom d'un
 * exercice libre), son nom affiché, les séries, le volume (répétitions, durée ou distance), la charge (kg ou % du max),
 * l'effort (RIR ou RPE), le tempo, le repos, la note, les alternatives, le lien de démo. Le texte d'origine (import)
 * n'en fait pas partie. Une charge ou une durée choisie par le coach pour l'élève (`kgAt`, `secAt`) va avec sa valeur,
 * et compte comme un changement fait pour lui (gardé quand le modèle change la sienne), même à la valeur du modèle.
 * @type {{ k:string, f:string[], v:(it: any) => unknown }[]}
 */
const ITEM_GROUPS = [
  { k: "ex", f: ["exerciseId"], v: it => (it.exerciseId ? `id:${it.exerciseId}` : `nom:${String(it.name || "").trim().toLowerCase()}`) },
  { k: "name", f: ["name"], v: it => it.name },
  { k: "sets", f: ["sets"], v: it => it.sets },
  { k: "vol", f: ["reps", "sec", "m", "secAt"], v: it => (it.secAt ? [it.reps, it.sec, it.m, "choisie"] : [it.reps, it.sec, it.m]) },
  { k: "load", f: ["kg", "pct", "kgAt", "pctAt"], v: it => (it.kgAt ? [it.kg, it.pct, "choisie"] : [it.kg, it.pct]) },
  { k: "effort", f: ["rir", "rpe"], v: it => [it.rir, it.rpe] },
  { k: "tempo", f: ["tempo"], v: it => it.tempo },
  { k: "rest", f: ["restSec"], v: it => it.restSec },
  { k: "note", f: ["note"], v: it => it.note },
  { k: "alt", f: ["alternatives"], v: it => it.alternatives },
  { k: "video", f: ["videoUrl"], v: it => it.videoUrl },
];
/** Réglages d'un bloc, fusionnés un à un. */
const BLOCK_KEYS = /** @type {const} */ (["type", "rounds", "minutes", "restSec", "text"]);
/** Préfixe des empreintes par champ (exercice, bloc). Sans lui : empreinte d'un seul tenant (copie plus ancienne). */
const PER_FIELD = "2:";
/** Empreinte courte d'une valeur (5 caractères au plus). @param {unknown} v */
const short = v => (hash(safeJson(v === undefined ? null : v)) % 60466176).toString(36);
/**
 * Empreintes par champ d'une base récente, ou null (empreinte d'un seul tenant, ou illisible).
 * @param {unknown} s @param {number} n nombre de champs attendus @returns {string[]|null}
 */
function partsOf(s, n) {
  if (typeof s !== "string" || !s.startsWith(PER_FIELD)) return null;
  const parts = s.slice(PER_FIELD.length).split(".");
  return parts.length === n ? parts : null;
}

/**
 * Empreinte d'un exercice tel que le modèle le prescrit, gardée dans la copie d'un élève (`templateItems`) : une courte
 * empreinte par groupe de champs (`ITEM_GROUPS`). La fusion sait ainsi quel champ chaque côté a changé depuis la copie.
 * @param {Item} it @returns {string}
 */
export function itemBase(it) {
  const x = /** @type {any} */ (isObj(it) ? it : {});
  return PER_FIELD + ITEM_GROUPS.map(g => short(g.v(x))).join(".");
}
/**
 * Empreintes de tous les exercices d'un programme, par id (gardées dans la copie d'un élève : `templateItems`).
 * @param {Program} p @returns {Record<string, string>}
 */
export function templateSig(p) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const s of isObj(p) && Array.isArray(p.sessions) ? p.sessions : []) for (const it of itemsOf(s)) out[it.id] = itemBase(it);
  return out;
}
/**
 * Empreinte de l'en-tête d'un modèle (nom, durée, consignes pour l'élève, objectif, niveau de suivi, notes privées du
 * coach, public), gardée dans la copie d'un élève (`templateHead`) : sert à savoir si le modèle a changé l'un d'eux
 * depuis la copie. Sinon, la valeur de l'élève (durée prolongée, nom, notes, objectif ou niveau choisis pour lui) est
 * gardée quand le modèle est appliqué. Durée, objectif et niveau sont gardés en clair (« 0 » : sans durée).
 * @param {Program} p
 * @returns {{ name:string, weeks:string, notes:string, goal:string, level:string, coachNotes:string, audience:string }}
 */
export function headSig(p) {
  const r = /** @type {any} */ (isObj(p) ? p : {});
  const weeks = typeof r.weeks === "number" && Number.isFinite(r.weeks) ? r.weeks : 0;
  return {
    name: hash(String(r.name || "")).toString(36), weeks: String(weeks), notes: hash(String(r.notes || "")).toString(36),
    goal: line(r.goal, 16), level: line(r.level, 16), coachNotes: hash(String(r.coachNotes || "")).toString(36),
    audience: hash(String(r.audience || "")).toString(36),
  };
}

/** Empreinte d'un champ de séance (texte ou nombre ; absent = vide). @param {unknown} v */
const fieldSig = v => hash(v === undefined || v === null ? "" : String(v)).toString(36);
/**
 * Empreinte des réglages d'un bloc (type, tours, durée, repos, consigne), champ par champ, sans ses exercices ni son
 * texte d'origine.
 * @param {Block} b @returns {string}
 */
export function blockSig(b) {
  if (!isObj(b)) return "";
  return PER_FIELD + BLOCK_KEYS.map(k => short(/** @type {any} */ (b)[k])).join(".");
}
/** Empreinte d'un seul tenant des réglages d'un bloc (copies faites avant les empreintes par champ). @param {Block} b */
const blockSigV1 = b => hash(safeJson({ type: b.type, rounds: b.rounds, minutes: b.minutes, restSec: b.restSec, text: b.text })).toString(36);
/**
 * Empreinte de structure d'un modèle, gardée dans la copie d'un élève (`templateSessions`) : ses séances dans l'ordre,
 * avec l'empreinte de chacun de leurs champs (nom, objectif, durée, notes) et leurs blocs dans l'ordre (empreinte des
 * réglages, ids des exercices dans l'ordre). Avec `templateItems` (empreinte de chaque exercice) et `templateHead`,
 * c'est la base de la fusion à trois voies (`mergeCopy`) : ce que le modèle a changé depuis, ce que le coach a changé
 * pour l'élève depuis.
 * @param {Program} p @returns {NonNullable<Program["templateSessions"]>}
 */
export function structureSig(p) {
  /** @type {NonNullable<Program["templateSessions"]>} */
  const out = [];
  for (const s of isObj(p) && Array.isArray(p.sessions) ? p.sessions : []) {
    if (!isObj(s)) continue;
    /** @type {(typeof out)[number]} */
    const e = { id: String(s.id), blocks: [] };
    for (const k of SESSION_KEYS) e[k] = fieldSig(s[k]);
    for (const b of Array.isArray(s.blocks) ? s.blocks : []) {
      if (!isObj(b)) continue;
      e.blocks.push({ id: String(b.id), items: (Array.isArray(b.items) ? b.items : []).filter(isObj).map(i => String(i.id)), sig: blockSig(b) });
    }
    out.push(e);
  }
  return out;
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
 * Programme resté tel que « + » l'a créé (`newProgram`) : nom par défaut, une séance « Séance A » vide, planning,
 * objectif et niveau par défaut, sans notes ni élève (CP-23). Il n'y a rien à garder : l'éditeur le retire à la sortie.
 * @param {Program|null|undefined} p
 */
export function isBlankProgram(p) {
  if (!isObj(p) || p.clientId || p.templateId || (p.version || 1) > 1) return false;
  const sc = /** @type {any} */ (p.schedule) || {};
  return p.name === "Nouveau programme" && p.goal === "remise_en_forme" && p.level === "tous"
    && sc.mode === "souple" && sc.perWeek === 3 && !p.weeks && !p.audience
    && !(p.notes || "").trim() && !(p.coachNotes || "").trim()
    && Array.isArray(p.sessions) && p.sessions.length === 1
    && isObj(p.sessions[0]) && p.sessions[0].name === "Séance A" && (!Array.isArray(p.sessions[0].blocks) || !p.sessions[0].blocks.length);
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
 * Modèle réparé (en JSON), empreintes de ses exercices, de sa structure et de son en-tête, par objet modèle. Les
 * modèles ne se modifient pas sur place (bibliothèque partagée, monde immuable : un changement crée un nouvel objet) ;
 * garde-fou en plus : version, date, liste des séances, nom, durée, notes, objectif, niveau, notes privées et public
 * doivent être les mêmes.
 * @type {WeakMap<object, { version:unknown, updatedAt:unknown, sessions:unknown, name:unknown, weeks:unknown, notes:unknown,
 *   goal:unknown, level:unknown, coachNotes:unknown, audience:unknown, json:string, sig:Record<string, string>, tree:string,
 *   head:ReturnType<typeof headSig> }>}
 */
const CLONE_BASE = new WeakMap();

/**
 * Copie profonde d'un modèle pour un élève. Les ids des séances, blocs et exercices sont conservés
 * (c'est ce qui permet d'appliquer plus tard les changements du modèle). La copie garde l'empreinte de chaque exercice
 * (`templateItems`), de la structure (`templateSessions` : séances, blocs et ordre) et de l'en-tête du modèle
 * (`templateHead` : nom, durée, notes, objectif, niveau) : c'est la base de la fusion suivante (`mergeCopy`).
 * @param {Program} template
 * @param {{ clientId:string, id?:string, now?:number }} opts
 * @returns {Program}
 */
export function cloneForClient(template, { clientId, id, now } = /** @type {any} */ ({})) {
  // Réparer un modèle coûte cher : fait une fois par objet modèle, puis chaque copie part du JSON gardé.
  const t = /** @type {any} */ (template);
  let hit = isObj(t) ? CLONE_BASE.get(t) : undefined;
  if (!hit || hit.version !== t.version || hit.updatedAt !== t.updatedAt || hit.sessions !== t.sessions
    || hit.name !== t.name || hit.weeks !== t.weeks || hit.notes !== t.notes || hit.goal !== t.goal || hit.level !== t.level
    || hit.coachNotes !== t.coachNotes || hit.audience !== t.audience) {
    const fixed = repairProgram(template);
    const o = isObj(t) ? t : {};
    hit = { version: o.version, updatedAt: o.updatedAt, sessions: o.sessions, name: o.name, weeks: o.weeks, notes: o.notes,
      goal: o.goal, level: o.level, coachNotes: o.coachNotes, audience: o.audience, json: JSON.stringify(fixed), sig: templateSig(fixed), tree: JSON.stringify(structureSig(fixed)), head: headSig(fixed) };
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
  copy.templateSessions = JSON.parse(hit.tree);
  return copy;
}

/* ================= Fusion à trois voies (copie ← nouvelle version du modèle) ================= */

/**
 * Conflit de fusion : depuis la base, le modèle et le coach (pour cet élève) ont changé la même chose, chacun à sa
 * façon. Par défaut la version de l'élève reste ; sa clé (`key`) dans `take` prend celle du modèle.
 *  - "item" : réglages d'un exercice ; "swap" : exercice remplacé d'un côté, modifié de l'autre (tout l'exercice) ;
 *    "block" : réglages d'un bloc ; "session" : nom, objectif, durée ou notes d'une séance ; "head" : un champ du
 *    programme ; "order" : ordre des séances, des blocs d'une séance ou des exercices d'un bloc ;
 *  - "item-gone", "block-gone", "session-gone" : retiré du modèle, mais adapté pour l'élève (le garder, ou le retirer).
 * `where` : la séance (vide pour le programme) ; `what` : de quoi il s'agit ; `mine` et `theirs` : la version de
 * l'élève et celle du modèle, en mots (`theirs` vide quand le modèle l'a retiré).
 * @typedef {{ key:string, kind:"item"|"swap"|"block"|"session"|"head"|"order"|"item-gone"|"block-gone"|"session-gone",
 *   where:string, what:string, mine:string, theirs:string }} MergeConflict
 */

/**
 * Ordre fusionné des enfants d'un parent (séances du programme, blocs d'une séance, exercices d'un bloc) : celui de la
 * copie, sauf si seul le modèle l'a changé depuis la base (ou si la base est inconnue : celui du modèle). Changé des deux
 * côtés, chacun à sa façon : conflit (`clash`), l'ordre de la copie par défaut, celui du modèle avec `preferTheirs`.
 * Un enfant absent de l'ordre de référence se place juste après son voisin précédent dans sa propre liste (sinon
 * avant le suivant, sinon à la fin).
 * @param {Set<string>} keep enfants de ce parent dans la fusion @param {string[]|null} base ordre de la base (null : inconnu)
 * @param {string[]} mine ordre de la copie @param {string[]} theirs ordre du modèle @param {boolean} [preferTheirs]
 * @returns {{ order:string[], clash:boolean }}
 */
function mergeOrder(keep, base, mine, theirs, preferTheirs = false) {
  let lead = theirs, other = mine, clash = false;
  if (base) {
    const inT = new Set(theirs), inM = new Set(mine);
    const common = new Set(base.filter(id => keep.has(id) && inT.has(id) && inM.has(id)));
    const seq = (/** @type {string[]} */ l) => l.filter(id => common.has(id)).join("\u0000");
    const b = seq(base), tq = seq(theirs), mq = seq(mine);
    if (tq === b) { lead = mine; other = theirs; }
    else if (mq !== b && mq !== tq) {
      clash = true;
      if (!preferTheirs) { lead = mine; other = theirs; }
    }
  }
  const out = lead.filter(id => keep.has(id));
  const placed = new Set(out);
  for (const list of [other, lead]) {
    list.forEach((id, k) => {
      if (!keep.has(id) || placed.has(id)) return;
      let at = -1;
      for (let j = k - 1; j >= 0 && at < 0; j--) if (placed.has(list[j])) at = out.indexOf(list[j]) + 1;
      for (let j = k + 1; j < list.length && at < 0; j++) if (placed.has(list[j])) at = out.indexOf(list[j]);
      out.splice(at < 0 ? out.length : at, 0, id);
      placed.add(id);
    });
  }
  for (const id of keep) if (!placed.has(id)) out.push(id);
  return { order: out, clash };
}

/**
 * Séances, blocs et exercices d'un programme par id, avec leur parent.
 * @param {Program} p
 */
function indexOf(p) {
  /** @type {Map<string, Session>} */
  const ses = new Map();
  /** @type {Map<string, { b:Block, parent:string }>} */
  const blk = new Map();
  /** @type {Map<string, { it:Item, parent:string }>} */
  const itm = new Map();
  for (const s of p.sessions) {
    ses.set(s.id, s);
    for (const b of s.blocks) {
      blk.set(b.id, { b, parent: s.id });
      for (const it of b.items) itm.set(it.id, { it, parent: b.id });
    }
  }
  return { ses, blk, itm };
}
/** @param {{ id:string }[]|undefined} list */
const idsOf = list => (list || []).map(x => x.id);
/** Copie un champ d'un objet à l'autre (absent : retiré). @param {any} dst @param {any} src @param {string} f */
function setField(dst, src, f) {
  if (src[f] === undefined || src[f] === null || src[f] === "") delete dst[f];
  else dst[f] = src[f];
}
/** Texte sur une ligne, coupé à `n` caractères. @param {unknown} s @param {number} [n] */
function clip(s, n = 60) {
  const x = line(s, 400);
  return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x;
}
/** Un exercice en mots : « Pont fessier 3 × 8–10 · 20 kg ». @param {Item} it */
const itemLine = it => [it.name, describeItem(it)].filter(Boolean).join(" ");
/** Nom d'un bloc : son type (« Superset »), « Consigne » pour un texte. @param {Block} b */
const blockName = b => (b.type === "texte" ? "Consigne" : (BLOCK_TYPES.find(x => x.type === b.type) || { label: "Bloc" }).label);
/** Réglages d'un bloc en mots : « Superset · 3 tours · repos 1 min 30 », avec sa consigne. @param {Block} b */
function blockLine(b) {
  const head = describeBlock(b);
  const rest = typeof b.restSec === "number" && b.restSec > 0 && !head.includes("repos") && !head.includes("/") ? `repos ${fmtSec(b.restSec)}` : "";
  return [head, rest, b.text ? `« ${clip(b.text, 50)} »` : ""].filter(Boolean).join(" · ");
}
/**
 * Les champs en conflit d'un exercice, en mots : « 3 × 6–8, note « Genou gauche… » ».
 * @param {Item} it @param {string[]} groups
 */
function groupsLine(it, groups) {
  /** @type {string[]} */
  const out = [];
  const num = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
  for (const g of groups) {
    if (g === "name" || g === "ex") out.push(`« ${it.name} »`);
    else if (g === "sets" || g === "vol") {
      const v = volume(it) || "volume libre";
      if (!out.includes(v)) out.push(v);
    } else if (g === "load") out.push(num(it.kg) ? `${fr(/** @type {number} */ (it.kg))} kg` : num(it.pct) ? `${fr(/** @type {number} */ (it.pct))} % du max` : "sans charge");
    else if (g === "effort") out.push(num(it.rir) ? `RIR ${fr(/** @type {number} */ (it.rir))}` : num(it.rpe) ? `RPE ${fr(/** @type {number} */ (it.rpe))}` : "sans RIR ni RPE");
    else if (g === "tempo") out.push(it.tempo ? `tempo ${it.tempo}` : "sans tempo");
    else if (g === "rest") out.push(num(it.restSec) ? `repos ${fmtSec(/** @type {number} */ (it.restSec))}` : "repos non précisé");
    else if (g === "note") out.push(it.note ? `note « ${clip(it.note, 50)} »` : "sans note");
    else if (g === "alt") out.push(it.alternatives && it.alternatives.length ? `alternatives : ${it.alternatives.map(a => getExercise(a)?.name || a).slice(0, 3).join(", ")}` : "sans alternative");
    else if (g === "video") out.push(it.videoUrl ? "avec lien de démo" : "sans lien de démo");
  }
  return out.join(", ");
}
/** Champs d'une séance en mots. @param {any} s @param {string[]} keys */
function sessionLine(s, keys) {
  return keys.map(k => k === "name" ? `« ${s.name || "Séance"} »`
    : k === "focus" ? (s.focus ? `objectif « ${clip(s.focus, 40)} »` : "sans objectif")
    : k === "minutes" ? (s.minutes ? `${fr(s.minutes)} min` : "durée estimée")
    : s.notes ? `notes « ${clip(s.notes, 50)} »` : "sans notes").join(", ");
}
/** Libellé de chaque champ du programme dans un conflit. */
const HEAD_LABEL = /** @type {Record<string, string>} */ ({
  name: "Nom du programme", weeks: "Durée du programme", notes: "Consignes du programme", goal: "Objectif", level: "Suivi dans l'app",
  coachNotes: "Tes notes privées", audience: "Public",
});
/** Un champ du programme en mots. @param {any} p @param {string} k */
function headLine(p, k) {
  const v = p[k];
  if (k === "name") return `« ${v || "Programme"} »`;
  if (k === "weeks") return v ? `${v} ${v > 1 ? "semaines" : "semaine"}` : "sans durée";
  if (k === "goal") return (GOALS.find(g => g.id === v) || { label: "objectif libre" }).label;
  if (k === "level") return (LEVELS.find(l => l.id === v) || { label: "Tous niveaux" }).label;
  if (k === "audience") return (AUDIENCES.find(a => a.id === v) || { label: "non précisé" }).label;
  return v ? `« ${clip(v, 60)} »` : "aucune";
}

/**
 * Fusion à trois voies d'une copie d'élève avec la nouvelle version de son modèle. La base est le modèle tel qu'il
 * était à la copie (ou à la dernière mise à jour), gardé dans la copie par ses empreintes (`templateSessions`,
 * `templateItems` champ par champ, `templateHead`). La copie reçoit seulement ce que le modèle a changé depuis la base ;
 * ce que le coach a changé pour l'élève reste, champ par champ. Quand les deux ont changé la même chose, chacun à sa
 * façon, c'est un conflit (`conflicts`) : la version de l'élève reste, sauf pour les clés de `take`.
 *  - Exercice, bloc ou séance ajouté au modèle : ajouté à la copie, à côté de son voisin dans le modèle. Retiré du
 *    modèle : retiré de la copie, sauf s'il a été adapté pour l'élève (exercice modifié, ajout dedans… : conflit
 *    « …-gone », gardé par défaut, avec ce qu'il contient). Ajouté pour l'élève (absent de la base) : gardé. Retiré
 *    pour l'élève (dans la base, absent de la copie) : reste retiré, avec ce que le modèle y a ajouté depuis.
 *  - Exercice présent des deux côtés : chaque groupe de champs (`ITEM_GROUPS` : exercice, nom, séries, volume,
 *    charge, effort, tempo, repos, note, alternatives, lien de démo) vient du modèle s'il est le seul à l'avoir changé,
 *    sinon de l'élève ; changé des deux côtés : conflit « item ». Exercice remplacé d'un côté (« Changer d'exercice »)
 *    et modifié de l'autre : conflit « swap », tout l'exercice de l'élève ou tout celui du modèle.
 *  - Séance : nom, objectif, durée et notes champ par champ ; bloc : type, tours, durée, repos et consigne champ par
 *    champ (type changé d'un côté, réglage changé de l'autre : tout le bloc) ; même règle, conflits compris.
 *  - Place et ordre : ceux de la copie, sauf ce que seul le modèle a changé ; ordre changé des deux côtés : conflit.
 *  - Programme : nom, durée, consignes, objectif, niveau de suivi, notes privées et public suivent `templateHead`
 *    (même règle) ; les jours (`schedule`) restent ceux de l'élève.
 * Copie plus ancienne, avec une empreinte d'un seul tenant par exercice : modifié des deux côtés → conflit (version
 * de l'élève par défaut ; le modèle avec la charge, les alternatives et la vidéo de l'élève) ; sans `templateSessions`,
 * une séance ou un bloc qui contient un exercice de la base en faisait partie, un bloc ou une séance qui ne contient que
 * des ajouts de l'élève est à lui ; le reste (contenus des séances et des blocs, ordre, séance ou bloc sans exercice)
 * suit le modèle, comme avant. Sans aucune empreinte : la version du modèle, avec les charges et alternatives de
 * l'élève (comme avant), sans conflit.
 * Pure : ne modifie ni le modèle ni la copie ; ids conservés ; nouvelles empreintes = celles du modèle.
 * @param {Program} template
 * @param {Program} copy
 * @param {number} [now] date de la nouvelle version (sinon celle de la copie)
 * @param {Iterable<string>} [take] clés des conflits tranchés pour le modèle
 * @returns {{ program: Program, conflicts: MergeConflict[] }}
 */
export function mergeCopyDetail(template, copy, now, take) {
  const theirsWins = new Set(take && typeof take === "object" && typeof (/** @type {any} */ (take))[Symbol.iterator] === "function"
    ? [...take].filter(k => typeof k === "string") : []);
  const old = /** @type {any} */ (isObj(copy) ? copy : {});
  const fresh = cloneForClient(template, { clientId: line(old.clientId, 80), id: line(old.id, 80) || undefined,
    now: typeof now === "number" && Number.isFinite(now) ? now : old.updatedAt });
  const T = fresh, O = repairProgram(old);
  const t = indexOf(T), o = indexOf(O);
  // Base : complète (structure), exercices seulement (copie plus ancienne), ou inconnue.
  const tree = Array.isArray(O.templateSessions) ? O.templateSessions : null;
  const sigs = isObj(O.templateItems) ? O.templateItems : null;
  /** @type {Map<string, NonNullable<Program["templateSessions"]>[number]>} */
  const bSes = new Map();
  /** @type {Map<string, { parent:string, sig?:string, items:string[] }>} */
  const bBlk = new Map();
  /** @type {Map<string, { parent?:string, sig?:string }>} */
  const bItm = new Map();
  if (tree) {
    for (const s of tree) {
      bSes.set(s.id, s);
      for (const b of s.blocks) {
        bBlk.set(b.id, { parent: s.id, sig: b.sig, items: b.items });
        for (const iid of b.items) bItm.set(iid, { parent: b.id, sig: sigs ? sigs[iid] : undefined });
      }
    }
  } else if (sigs) for (const [iid, sg] of Object.entries(sigs)) bItm.set(iid, { sig: sg });
  const known = !!(tree || sigs);
  /** @type {MergeConflict[]} */
  const conflicts = [];
  /** Note le conflit ; vrai : tranché pour le modèle. @param {MergeConflict} c */
  const clash = c => { conflicts.push(c); return theirsWins.has(c.key); };
  /** Nom d'une séance (celui de la copie d'abord). @param {string|undefined} sid */
  const sesName = sid => { const s = sid ? o.ses.get(sid) || t.ses.get(sid) : undefined; return s ? s.name || "Séance" : ""; };
  /** Nom d'un exercice (celui de la copie d'abord). @param {string} id */
  const itemName = id => (o.itm.get(id) || t.itm.get(id))?.it.name || "Exercice";

  /** Exercices d'une séance ou d'un bloc, dans le modèle et dans la copie. @param {"s"|"b"} kind @param {string} id */
  const contents = (kind, id) => {
    const of = (/** @type {ReturnType<typeof indexOf>} */ x) => (kind === "s" ? (x.ses.get(id)?.blocks || []).flatMap(b => b.items) : x.blk.get(id)?.b.items || []);
    return [...of(t), ...of(o)].map(i => i.id);
  };
  /** Séance ou bloc dans la base ? Copie plus ancienne : jugé par ses exercices ; null : on ne sait pas. @param {"s"|"b"} kind @param {string} id */
  const containerInBase = (kind, id) => {
    if (tree) return kind === "s" ? bSes.has(id) : bBlk.has(id);
    if (!sigs) return null;
    const ids = contents(kind, id);
    return ids.length ? ids.some(x => bItm.has(x)) : null;
  };
  // Présent des deux côtés : gardé. Seulement dans le modèle : ajouté, sauf s'il était dans la base (retiré pour
  // l'élève). Seulement dans la copie : gardé s'il n'était pas dans la base (ajouté pour l'élève). Inconnu : le modèle.
  /** @param {boolean} inT @param {boolean} inO @param {() => boolean|null} base */
  const kept = (inT, inO, base) => (inT && inO) || (inT ? base() !== true : inO && base() === false);
  // Place : celle du modèle s'il l'a changée depuis la base (ou si la base est inconnue), sinon celle de la copie ;
  // la première qui existe encore dans la fusion.
  /** @param {string|undefined} tp @param {string|undefined} op @param {string|undefined} bp @param {{ has:(k:string) => boolean }} alive */
  const placeOf = (tp, op, bp, alive) => {
    const prefs = tp === undefined ? [op] : op === undefined ? [tp] : bp !== undefined && tp === bp ? [op, tp] : [tp, op];
    return prefs.find(p => p !== undefined && alive.has(p));
  };

  /** Groupes de champs d'un exercice changés depuis une base par champ. @param {Item} it @param {string[]} parts */
  const groupsOf = (it, parts) => new Set(ITEM_GROUPS.filter((g, i) => short(g.v(it)) !== parts[i]).map(g => g.k));
  /** Réglages d'un bloc changés depuis la base ; null : base inconnue. @param {Block} b @param {string|undefined} bs @returns {string[]|null} */
  const blockFields = (b, bs) => {
    if (bs === undefined) return null;
    const parts = partsOf(bs, BLOCK_KEYS.length);
    if (parts) return BLOCK_KEYS.filter((k, i) => short(/** @type {any} */ (b)[k]) !== parts[i]);
    return blockSigV1(b) === bs ? [] : ["*"];
  };
  // Ce que l'élève perdrait si le modèle retirait cet exercice, ce bloc ou cette séance : un ajout ou un changement
  // fait pour lui (ce qui existe encore ailleurs dans le modèle ne se perd pas).
  /** @param {string} id */
  const itemTouched = id => {
    const oi = o.itm.get(id)?.it;
    if (!oi || !known) return false;
    if (!bItm.has(id)) return true;
    const bs = bItm.get(id)?.sig;
    if (bs === undefined) return false;
    const parts = partsOf(bs, ITEM_GROUPS.length);
    return parts ? groupsOf(oi, parts).size > 0 : itemSig(oi) !== bs;
  };
  /** @param {string} id */
  const blockTouched = id => {
    const ob = o.blk.get(id)?.b;
    if (!ob) return false;
    if (tree && !bBlk.has(id)) return true;
    const f = tree ? blockFields(ob, bBlk.get(id)?.sig) : null;
    if (f && f.length) return true;
    return ob.items.some(it => !t.itm.has(it.id) && itemTouched(it.id));
  };
  /** @param {string} id */
  const sessionTouched = id => {
    const os = o.ses.get(id);
    if (!os) return false;
    if (tree && !bSes.has(id)) return true;
    const bs = /** @type {any} */ (bSes.get(id));
    if (bs && SESSION_KEYS.some(k => typeof bs[k] === "string" && fieldSig(os[k]) !== bs[k])) return true;
    return os.blocks.some(b => !t.blk.has(b.id) && blockTouched(b.id));
  };

  // Séances gardées ; retirées du modèle mais adaptées pour l'élève : conflit, gardées par défaut (`rescuedS`).
  const keepS = new Set(), rescuedS = new Set();
  for (const id of new Set([...t.ses.keys(), ...o.ses.keys()])) {
    const inT = t.ses.has(id), inO = o.ses.has(id);
    if (kept(inT, inO, () => containerInBase("s", id))) { keepS.add(id); continue; }
    if (inT || !inO || containerInBase("s", id) !== true || !sessionTouched(id)) continue;
    const os = /** @type {Session} */ (o.ses.get(id));
    const n = os.blocks.reduce((k, b) => k + b.items.length, 0);
    if (!clash({ key: `sr:${id}`, kind: "session-gone", where: "", what: sesName(id), mine: `${n} ${n > 1 ? "exercices" : "exercice"}`, theirs: "" })) {
      keepS.add(id);
      rescuedS.add(id);
    }
  }
  /** @type {Map<string, string>} bloc → séance */
  const blockAt = new Map();
  const rescuedB = new Set();
  for (const id of new Set([...t.blk.keys(), ...o.blk.keys()])) {
    const tb = t.blk.get(id), ob = o.blk.get(id);
    let ok = kept(!!tb, !!ob, () => containerInBase("b", id));
    if (!ok && !tb && ob && keepS.has(ob.parent) && containerInBase("b", id) === true) {
      // Dans une séance gardée pour l'élève : gardé avec elle ; sinon, adapté pour l'élève : conflit, gardé par défaut.
      if (rescuedS.has(ob.parent)) ok = true;
      else if (blockTouched(id)) {
        const names = ob.b.items.map(i => i.name);
        const mine = ob.b.type === "texte" && ob.b.text ? `« ${clip(ob.b.text, 50)} »` : names.length > 3 ? `${names.slice(0, 3).join(", ")}…` : names.join(", ");
        ok = !clash({ key: `br:${id}`, kind: "block-gone", where: sesName(ob.parent), what: blockName(ob.b), mine, theirs: "" });
      }
      if (ok) rescuedB.add(id);
    }
    if (!ok) continue;
    const at = placeOf(tb && tb.parent, ob && ob.parent, bBlk.get(id)?.parent, keepS);
    if (at) blockAt.set(id, at);
  }
  /** @type {Map<string, string>} exercice → bloc */
  const itemAt = new Map();
  for (const id of new Set([...t.itm.keys(), ...o.itm.keys()])) {
    const ti = t.itm.get(id), oi = o.itm.get(id);
    let ok = kept(!!ti, !!oi, () => (known ? bItm.has(id) : null));
    if (!ok && !ti && oi && known && bItm.has(id) && blockAt.has(oi.parent)) {
      if (rescuedB.has(oi.parent)) ok = true;
      else if (itemTouched(id)) ok = !clash({ key: `ir:${id}`, kind: "item-gone", where: sesName(blockAt.get(oi.parent)), what: oi.it.name, mine: itemLine(oi.it), theirs: "" });
    }
    if (!ok) continue;
    const at = placeOf(ti && ti.parent, oi && oi.parent, bItm.get(id)?.parent, blockAt);
    if (at) itemAt.set(id, at);
  }
  /** @param {Map<string, string>} m @param {string} parent */
  const kids = (m, parent) => new Set([...m].filter(([, p]) => p === parent).map(([id]) => id));
  /**
   * Ordre des enfants d'un parent, conflit noté. @param {string} key @param {string} where @param {string} what
   * @param {Set<string>} keep @param {string[]|null} base @param {string[]} mine @param {string[]} theirs @param {(id: string) => string} nameOf
   */
  const orderOf = (key, where, what, keep, base, mine, theirs, nameOf) => {
    const r = mergeOrder(keep, base, mine, theirs, theirsWins.has(key));
    if (!r.clash) return r.order;
    const list = (/** @type {string[]} */ ids) => { const n = ids.map(nameOf); return n.length > 5 ? `${n.slice(0, 5).join(", ")}…` : n.join(", "); };
    const a = mergeOrder(keep, base, mine, theirs, false).order, b = mergeOrder(keep, base, mine, theirs, true).order;
    clash({ key, kind: "order", where, what, mine: list(a), theirs: list(b) });
    return r.order;
  };

  /** Version d'un exercice copié pour l'élève, sans base utilisable : celle du modèle, ses charge, alternatives et vidéo. @param {Item} ti @param {Item} oi */
  const legacy = (ti, oi) => {
    const x = { ...ti };
    if (typeof oi.kg === "number" && Number.isFinite(oi.kg)) x.kg = oi.kg;
    if (typeof oi.kg === "number" && typeof oi.kgAt === "number") x.kgAt = oi.kgAt;
    if (Array.isArray(oi.alternatives) && oi.alternatives.length) x.alternatives = oi.alternatives;
    if (!x.videoUrl && oi.videoUrl) x.videoUrl = oi.videoUrl;
    return x;
  };
  /** @param {string} id @param {string} sid @returns {Item} */
  const itemOf = (id, sid) => {
    const ti = t.itm.get(id)?.it, oi = o.itm.get(id)?.it;
    if (!ti || !oi) return /** @type {Item} */ (ti || oi);
    const bs = bItm.get(id)?.sig;
    if (bs === undefined) return legacy(ti, oi);
    const where = sesName(sid), key = `i:${id}`;
    const parts = partsOf(bs, ITEM_GROUPS.length);
    if (!parts) {
      // Copie plus ancienne : une empreinte pour tout l'exercice (sans charge ni alternatives).
      const ts = itemSig(ti), os = itemSig(oi);
      if (ts === bs) return oi;
      if (os === bs || ts === os) return legacy(ti, oi);
      return clash({ key, kind: "item", where, what: oi.name, mine: itemLine(oi), theirs: itemLine(legacy(ti, oi)) }) ? legacy(ti, oi) : oi;
    }
    const tg = groupsOf(ti, parts), og = groupsOf(oi, parts);
    if (!tg.size) return oi;
    if (!og.size) return ti;
    // Exercice remplacé d'un côté, modifié de l'autre : ses réglages ne vont pas à l'autre exercice. Tout l'un ou tout l'autre.
    if ((tg.has("ex") || og.has("ex")) && short(ITEM_GROUPS[0].v(ti)) !== short(ITEM_GROUPS[0].v(oi))) {
      return clash({ key, kind: "swap", where, what: oi.name, mine: itemLine(oi), theirs: itemLine(ti) }) ? ti : oi;
    }
    const mine = /** @type {any} */ ({ ...oi }), theirs = /** @type {any} */ ({ ...oi });
    /** @type {string[]} */
    const both = [];
    for (const g of ITEM_GROUPS) {
      if (!tg.has(g.k)) continue;
      const differ = og.has(g.k) && short(g.v(ti)) !== short(g.v(oi));
      for (const f of g.f) {
        if (!differ) setField(mine, ti, f);
        setField(theirs, ti, f);
      }
      if (differ) both.push(g.k);
    }
    if (!both.length) return mine;
    return clash({ key, kind: "item", where, what: oi.name, mine: groupsLine(mine, both), theirs: groupsLine(theirs, both) }) ? theirs : mine;
  };
  /** Réglages d'un bloc présent des deux côtés. @param {string} id @param {string} sid @param {Block} tb @param {Block} ob @returns {Block} */
  const settingsOf = (id, sid, tb, ob) => {
    const bs = bBlk.get(id)?.sig;
    // Base inconnue (copie plus ancienne) : les réglages du modèle, comme avant.
    if (bs === undefined) return tb;
    const where = sesName(sid), key = `b:${id}`;
    const tf = /** @type {string[]} */ (blockFields(tb, bs)), of = /** @type {string[]} */ (blockFields(ob, bs));
    if (!tf.length) return ob;
    if (!of.length || blockSig(tb) === blockSig(ob)) return tb;
    // Base d'un seul tenant, ou type changé d'un côté : tout le bloc de l'un ou de l'autre.
    if (tf[0] === "*" || ((tf.includes("type") || of.includes("type")) && tb.type !== ob.type)) {
      return clash({ key, kind: "block", where, what: blockName(ob), mine: blockLine(ob), theirs: blockLine(tb) }) ? tb : ob;
    }
    const mine = /** @type {any} */ ({ ...ob }), theirs = /** @type {any} */ ({ ...ob });
    let differ = false;
    for (const k of tf) {
      const d = of.includes(k) && short(/** @type {any} */ (tb)[k]) !== short(/** @type {any} */ (ob)[k]);
      if (!d) setField(mine, tb, k);
      setField(theirs, tb, k);
      differ = differ || d;
    }
    if (!differ) return mine;
    return clash({ key, kind: "block", where, what: blockName(ob), mine: blockLine(mine), theirs: blockLine(theirs) }) ? theirs : mine;
  };
  /** @param {string} id @param {string} sid @returns {Block} */
  const blockOf = (id, sid) => {
    const tb = t.blk.get(id)?.b, ob = o.blk.get(id)?.b;
    const own = /** @type {Block} */ (tb && ob ? settingsOf(id, sid, tb, ob) : tb || ob);
    const base = tree && bBlk.has(id) ? bBlk.get(id)?.items || [] : null;
    const order = orderOf(`o:${id}`, sesName(sid), `Ordre des exercices (${blockName(own)})`, kids(itemAt, id), base,
      idsOf(ob && ob.items), idsOf(tb && tb.items), itemName);
    return { ...own, items: order.map(i => itemOf(i, sid)) };
  };
  /** @param {string} id @returns {Session} */
  const sessionOf = id => {
    const ts = t.ses.get(id), os = o.ses.get(id);
    /** @type {any} */
    const s = { ...(ts || os) };
    if (ts && os) {
      const bs = /** @type {any} */ (bSes.get(id));
      /** @type {string[]} */
      const both = [];
      for (const k of SESSION_KEYS) {
        const sg = bs && bs[k];
        const tv = /** @type {any} */ (ts)[k], ov = /** @type {any} */ (os)[k];
        // Base inconnue : le modèle (comme avant). Modèle inchangé : l'élève. Seul le modèle a changé : le modèle.
        const theirs = typeof sg !== "string" || (sg !== fieldSig(tv) && (sg === fieldSig(ov) || fieldSig(ov) === fieldSig(tv)));
        if (typeof sg === "string" && sg !== fieldSig(tv) && !theirs) both.push(k);
        setField(s, theirs ? ts : os, k);
      }
      if (both.length) {
        const mine = { ...s }, other = { ...s };
        for (const k of both) setField(other, ts, k);
        if (clash({ key: `s:${id}`, kind: "session", where: "", what: sesName(id), mine: sessionLine(mine, both), theirs: sessionLine(other, both) })) {
          for (const k of both) setField(s, ts, k);
        }
      }
    }
    const base = tree && bSes.has(id) ? idsOf(bSes.get(id)?.blocks) : null;
    const blocks = orderOf(`o:${id}`, sesName(id), "Ordre des blocs", kids(blockAt, id), base, idsOf(os && os.blocks), idsOf(ts && ts.blocks),
      b => { const x = (o.blk.get(b) || t.blk.get(b))?.b; return x ? blockName(x) : "Bloc"; });
    s.blocks = blocks.map(b => blockOf(b, id));
    return s;
  };
  const order = orderOf("o:", "", "Ordre des séances", keepS, tree ? idsOf(tree) : null, idsOf(O.sessions), idsOf(T.sessions), sesName);
  const sessions = order.map(sessionOf);

  /** @type {any} */
  const next = { ...T, sessions, schedule: old.schedule ? O.schedule : T.schedule, version: O.version };
  // En-tête : la valeur de l'élève tant que le modèle n'a pas changé ce champ depuis la base ; changé des deux côtés :
  // conflit (celle de l'élève par défaut). Copie sans empreinte d'en-tête : sa durée reste (un cycle en cours ne
  // change pas de fin à l'aveugle), le reste suit le modèle.
  const head = /** @type {Record<string, string>|undefined} */ (O.templateHead);
  const cur = /** @type {Record<string, string>} */ (T.templateHead || {});
  const own = /** @type {Record<string, string>} */ (headSig(O));
  for (const k of HEAD_KEYS) {
    const b = head && typeof head[k] === "string" ? head[k] : undefined;
    const mine = b === undefined ? k === "weeks"
      : b === cur[k] ? true
        : own[k] === b || own[k] === cur[k] ? false
          : !clash({ key: `h:${k}`, kind: "head", where: "", what: HEAD_LABEL[k] || k, mine: headLine(O, k), theirs: headLine(T, k) });
    if (mine) setField(next, O, k);
  }
  return { program: repairProgram(next), conflicts };
}

/**
 * Fusion à trois voies (voir `mergeCopyDetail`), conflits tranchés pour l'élève : sa version reste.
 * @param {Program} template @param {Program} copy @param {number} [now] @returns {Program}
 */
export function mergeCopy(template, copy, now) {
  return mergeCopyDetail(template, copy, now).program;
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
 * Les kilos d'un « % du max » pour l'élève d'une copie, notés à côté du pourcentage par le moteur (`showLoads`) :
 * « (75 kg) », « (12 kg par haltère) » ; "" pour un modèle, ou un pourcentage changé depuis. @param {Item} it
 */
function pctKg(it) {
  const cur = /** @type {any} */ (it).cur;
  if (!cur || !cur.of || cur.pct !== it.pct || typeof cur.of.kg !== "number") return "";
  return ` (${fr(cur.of.kg)} kg${it.exerciseId && isPerHand(it.exerciseId) ? " par haltère" : ""})`;
}

/**
 * Prescription lisible : « 4 × 8–10 · 60 kg · RIR 2 · repos 1 min 30 », « 3 × 45 s », « 400 m », « 5 × 5 · 75 % du max ».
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
  if (typeof it.pct === "number" && Number.isFinite(it.pct)) parts.push(`${fr(it.pct)} % du max${pctKg(it)}`);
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
export function execSec(it, fallback = 40) {
  if (it.sec && it.m) return it.sec;
  if (it.sec) return it.sec;
  if (it.m) {
    const ex = getExercise(it.exerciseId);
    const speed = ex?.pattern === "porte" || ex?.region === "mobilite" ? 1 : ex?.id === "natation" ? 0.8 : ex?.id === "marche-rapide" ? 1.6 : ex?.id === "marche" ? 1.3 : 3.3; // m/s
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

/** Durée d'un bloc (estimation), en secondes. @param {Block} b */
export function blockSec(b) {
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

/* ================= Nom vu par l'élève ================= */

/** Sigles gardés en capitales quand un nom écrit en capitales passe en casse normale. */
const NAME_CAPS = new Set(["dc", "ht", "sdt", "rdl", "pdc", "emom", "amrap", "hiit", "trx", "rpe", "rir", "kb", "wod", "pr", "1rm",
  "dm", "db", "bb", "ez", "ghr"]);
/** Abréviations de « programme » en tête d'un titre de document (« PROG FORCE » → « Force »). */
const PROG_ABBR = new Set(["prog", "progr", "pgm", "prgm"]);
/** Morceaux de nom sans contenu, retirés quand il reste autre chose (« Programme » de « Programme de Julie — Force »). */
const GENERIC_NAMES = new Set(["programme", "prog", "programmation", "planning", "plan", "seances", "entrainement", "mon programme", "ton programme"]);
/** Petits mots qui introduisent un prénom (« Programme de Karim », « pour Julie »). */
const NAME_LINKS = new Set(["de", "pour", "chez", "avec"]);

/** Morceau écrit surtout en capitales (au moins 3 lettres). @param {string} s */
function shouting(s) {
  const letters = s.match(/\p{L}/gu) || [];
  const upper = s.match(/\p{Lu}/gu) || [];
  return letters.length >= 3 && upper.length / letters.length >= 0.7;
}

/**
 * Casse normale, sigles gardés (« FULL BODY EMOM » → « full body EMOM »). Une lettre seule en fin de nom ou devant un
 * chiffre ou un séparateur reste une étiquette (« SÉANCE A » → « séance A ») ; devant un mot, « A » est « à » écrit
 * sans accent (« A LA MAISON » → « à la maison »).
 * @param {string} s
 */
function unshout(s) {
  const words = s.split(" ");
  return words.map((w, i) => {
    const n = normText(w);
    if (NAME_CAPS.has(n) || /^[sjw]\d{1,2}$/.test(n)) return w;
    if (/^\p{Lu}$/u.test(w)) {
      const next = words[i + 1];
      if (!next || !/^\p{L}/u.test(next)) return w;
      if (w === "A") return "à";
    }
    return w.toLocaleLowerCase("fr");
  }).join(" ");
}

/**
 * Nom d'un programme tel qu'un élève peut le voir (CP-17, CP-20), tiré d'un nom de modèle ou d'un titre de document :
 * - sans le prénom d'un élève (`firstNames`) : « PROG FORCE – Karim – bloc 3 » → « Force – bloc 3 » ;
 * - sans remarque marquée « ⚠ » (« reprise ⚠ genou G » → « Reprise ») ;
 * - sans « (ma version) » ni « (copie) », mots du coach ;
 * - en casse normale s'il était écrit en capitales, sigles gardés (« FULL BODY EMOM » → « Full body EMOM »).
 * Les séparateurs entourés d'espaces (« – », « — », « - », « | », « · ») découpent le nom ; « Haut / Bas » reste
 * entier. `removed` : les morceaux retirés (prénoms, remarques), à garder dans les notes privées du coach. `name` vide
 * si rien ne reste : à l'appelant de garder un autre nom. Pure.
 * @param {unknown} name @param {{ firstNames?: unknown[] }} [opts]
 * @returns {{ name: string, removed: string[] }}
 */
export function cleanProgramName(name, opts = {}) {
  /** @type {string[]} */
  const removed = [];
  const firsts = new Set((Array.isArray(opts.firstNames) ? opts.firstNames : []).map(x => normText(x)).filter(Boolean));
  let s = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  s = s.replace(/\s*\((?:ma version|ma copie|copie)\)\s*$/iu, "").trim();
  // « ⚠ genou G » : la remarque va jusqu'au séparateur suivant.
  s = s.replace(/\s*\u26A0\uFE0F?\s*([^—–|·]*)/gu, (_, x) => {
    const m = /^(.*?)(\s+-\s.*)?$/u.exec(String(x));
    const note = m ? m[1].trim() : "";
    if (note) removed.push(note);
    return ` ${(m && m[2]) || ""}`;
  }).trim();
  /** @type {string[]} */
  const kept = [];
  for (const seg of s.split(/\s+(?:[—–|·]|-{1,2})\s+/u).map(x => x.trim()).filter(Boolean)) {
    if (firsts.has(normText(seg))) { removed.push(seg); continue; }
    /** @type {string[]} */
    const out = [];
    for (const tok of seg.split(" ")) {
      const bare = tok.replace(/^[dl][’']/iu, "").replace(/[^\p{L}\p{M}’'-]+$/u, "");
      if (bare && firsts.has(normText(bare))) {
        removed.push(bare);
        if (out.length && NAME_LINKS.has(normText(out[out.length - 1]))) out.pop();
        continue;
      }
      out.push(tok);
    }
    // Un morceau entre guillemets (« Remise en forme ») : sans ses guillemets.
    const left = out.join(" ").replace(/^[\s:,;–—-]+|[\s:,;–—-]+$/gu, "").replace(/^[«“"]\s*(.+?)\s*[»”"]$/u, "$1").trim();
    if (left) kept.push(shouting(left) ? unshout(left) : left);
  }
  if (kept.length) {
    const w = kept[0].split(" ");
    if (w.length > 1 && PROG_ABBR.has(normText(w[0]))) kept[0] = w.slice(1).join(" ");
  }
  // « Programme de Julie — Remise en forme » : sans le prénom, « Programme » seul n'apprend rien.
  const useful = kept.filter(k => !GENERIC_NAMES.has(normText(k)));
  const out = (useful.length ? useful : kept).join(" – ").trim();
  return { name: out ? out.charAt(0).toLocaleUpperCase("fr") + out.slice(1) : "", removed };
}

/**
 * Nom écrit en capitales (titre de document, « LUNDI », « SQUAT BARRE ») → casse normale, sigles gardés (« SDT KB »
 * reste tel quel). Un nom en casse normale est rendu tel quel.
 * @param {unknown} name @returns {string}
 */
export function calmCaps(name) {
  const s = typeof name === "string" ? name : "";
  if (!shouting(s)) return s;
  const out = unshout(s);
  return out.charAt(0).toLocaleUpperCase("fr") + out.slice(1);
}

/**
 * Prénoms d'élèves que contient un nom (mots entiers, sans accents ni majuscules), dans l'ordre de `firstNames`.
 * @param {unknown} name @param {unknown[]} firstNames @returns {string[]}
 */
export function firstNamesIn(name, firstNames) {
  const words = ` ${normText(name)} `;
  /** @type {string[]} */
  const out = [];
  for (const f of Array.isArray(firstNames) ? firstNames : []) {
    const n = normText(f);
    if (n && typeof f === "string" && words.includes(` ${n} `) && !out.includes(f)) out.push(f);
  }
  return out;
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

/** Charge d'un exercice pour les différences : « 60 kg », « 12 kg par haltère » (comme dans la séance de l'élève). @param {Item} it */
const loadText = it => (typeof it.kg === "number" && it.kg > 0 ? `${fr(it.kg)} kg${it.exerciseId && isPerHand(it.exerciseId) ? " par haltère" : ""}` : "");
/** Prescription compacte pour les différences. @param {Item} it */
function shortPresc(it) {
  const parts = [];
  const vol = volume(it, "×");
  if (vol) parts.push(vol);
  const load = loadText(it);
  if (load) parts.push(load);
  if (typeof it.pct === "number") parts.push(`${fr(it.pct)} %`);
  if (typeof it.rir === "number") parts.push(`RIR ${fr(it.rir)}`);
  if (typeof it.rpe === "number") parts.push(`RPE ${fr(it.rpe)}`);
  if (it.tempo) parts.push(`tempo ${it.tempo}`);
  if (typeof it.restSec === "number" && it.restSec > 0) parts.push(`repos ${fmtSec(it.restSec)}`);
  return parts.join(" · ");
}
/**
 * « 14 kg → 4 kg par haltère », « 20 kg → sans charge » quand seule la charge en kilos change entre deux versions d'un
 * exercice (le reste de sa prescription identique) ; sinon "".
 * @param {Item} a @param {Item} b
 */
function loadOnly(a, b) {
  const kgOf = (/** @type {Item} */ x) => (typeof x.kg === "number" && x.kg > 0 ? x.kg : 0);
  if (kgOf(a) === kgOf(b) || (a.exerciseId || "") !== (b.exerciseId || "")) return "";
  if (shortPresc({ ...a, kg: undefined }) !== shortPresc({ ...b, kg: undefined })) return "";
  const hand = b.exerciseId && isPerHand(b.exerciseId) ? " par haltère" : "";
  if (!kgOf(b)) return `${fr(kgOf(a))} kg${hand} → sans charge`;
  if (!kgOf(a)) return `sans charge → ${fr(kgOf(b))} kg${hand}`;
  return `${fr(kgOf(a))} kg → ${fr(kgOf(b))} kg${hand}`;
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
  const goalOf = (/** @type {string} */ id) => (GOALS.find(g => g.id === id) || { label: id }).label;
  const levelOf = (/** @type {string} */ id) => (LEVELS.find(l => l.id === id) || { label: id }).label;
  if (A.goal !== B.goal) out.push({ kind: "modif", label: `Objectif : ${goalOf(A.goal)} → ${goalOf(B.goal)}` });
  if (A.level !== B.level) out.push({ kind: "modif", label: `Niveau : ${levelOf(A.level)} → ${levelOf(B.level)}` });
  if (!same(A.schedule, B.schedule)) out.push({ kind: "modif", label: `Planning : ${schedText(A.schedule)} → ${schedText(B.schedule)}` });
  if ((A.weeks ?? 0) !== (B.weeks ?? 0)) out.push({ kind: "modif", label: `Durée : ${A.weeks ? plural(A.weeks, "semaine") : "non précisée"} → ${B.weeks ? plural(B.weeks, "semaine") : "non précisée"}` });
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
  // Ordre des séances restées (il règle leur enchaînement dans la semaine).
  const keptS = B.sessions.filter(s => pairOf.has(s.id)).map(s => /** @type {Session} */ (pairOf.get(s.id)).id);
  const inB = new Set(keptS);
  if (keptS.join("|") !== A.sessions.map(s => s.id).filter(id => inB.has(id)).join("|")) out.push({ kind: "modif", label: "Ordre des séances modifié" });
  return out;
}

/** @param {Session} a @param {Session} b @param {Change[]} out */
function diffSession(a, b, out) {
  const where = sName(b);
  if (a.name !== b.name) out.push({ kind: "modif", label: `${sName(a)} renommée : ${b.name}` });
  if ((a.focus || "") !== (b.focus || "")) out.push({ kind: "modif", label: `${where} : objectif ${a.focus || "—"} → ${b.focus || "—"}` });
  if ((a.notes || "") !== (b.notes || "")) out.push({ kind: "modif", label: `${where} : notes modifiées` });
  if ((a.minutes || 0) !== (b.minutes || 0)) {
    const dur = (/** @type {number|undefined} */ m) => (m ? `${fr(m)} min` : "estimée");
    out.push({ kind: "modif", label: `${where} : durée ${dur(a.minutes)} → ${dur(b.minutes)}` });
  }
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
    // Seule la charge change : on la dit seule (« Fentes arrière 14 kg → 4 kg par haltère »).
    const lo = loadOnly(old, it);
    if (lo) out.push({ kind: "modif", label: `${where} : ${it.name} ${lo}` });
    else if (op !== np) out.push({ kind: "modif", label: `${where} : ${it.name} ${op || "—"} → ${np || "—"}` });
    if ((old.note || "") !== (it.note || "")) out.push({ kind: "modif", label: `${where} : ${it.name}, note modifiée` });
    if (!same(old.alternatives || [], it.alternatives || [])) out.push({ kind: "modif", label: `${where} : ${it.name}, alternatives modifiées` });
    if ((old.videoUrl || "") !== (it.videoUrl || "")) out.push({ kind: "modif", label: `${where} : ${it.name}, lien de démo ${!it.videoUrl ? "retiré" : old.videoUrl ? "modifié" : "ajouté"}` });
  }
  // Exercice passé dans un autre bloc (superset, circuit…) sans changer de rang : `moveItem` au bord d'un bloc.
  /** @type {Map<string, string>} */
  const blockA = new Map();
  for (const x of a.blocks) for (const it of x.items) blockA.set(it.id, x.id);
  for (const nb of b.blocks) {
    for (const it of nb.items) {
      const old = pair.get(it.id);
      const was = old ? blockA.get(old.id) : undefined;
      if (was && was !== nb.id) out.push({ kind: "modif", label: `${where} : ${it.name} passe en ${describeBlock(nb)}` });
    }
  }
  // ordre
  const common = bI.filter(i => pair.has(i.id)).map(i => /** @type {Item} */ (pair.get(i.id)).id);
  const orderA = aI.map(i => i.id).filter(id => common.includes(id));
  if (common.join("|") !== orderA.join("|")) out.push({ kind: "modif", label: `${where} : ordre des exercices modifié` });
  else {
    // Blocs sans exercice (consignes) déplacés : l'ordre des exercices n'a pas bougé.
    const keptB = b.blocks.filter(x => aB.has(x.id)).map(x => x.id);
    if (keptB.join("|") !== a.blocks.map(x => x.id).filter(id => bB.has(id)).join("|")) out.push({ kind: "modif", label: `${where} : ordre des blocs modifié` });
  }
}
