/**
 * Schémas du relais :
 * - entrées : validation et bornage de ce que l'app envoie (le client n'envoie que des données) ;
 * - sorties : schémas JSON imposés au modèle (sorties structurées) + validateur local (le schéma brut
 *   est transmis tel quel à l'API ; la réponse est revérifiée ici avant d'être renvoyée).
 *
 * Contraintes des sorties structurées respectées : additionalProperties:false partout, pas de bornes numériques
 * ni de longueurs (vérifiées ici), au plus 24 champs facultatifs et 16 unions par schéma.
 * Fichier TypeScript « effaçable » (lisible par Node et Deno).
 */

export const FNS = ["dictee", "question", "brouillon", "resume_bilan", "import", "repas", "regard"] as const;
export type Fn = (typeof FNS)[number];
export function isFn(v: unknown): v is Fn {
  return typeof v === "string" && (FNS as readonly string[]).includes(v);
}

export type ErrorCode = "not_configured" | "rate_limited" | "too_large" | "refused" | "upstream" | "bad_request";

export const LEVELS = ["essentiel", "complet", "expert"] as const;
export type Level = (typeof LEVELS)[number];
export const GOALS = ["remise_en_forme", "perte_de_poids", "prise_de_muscle", "force", "course", "sante_bien_etre", "performance"] as const;
export const PROGRAM_LEVELS = ["essentiel", "complet", "expert", "tous"] as const;
export const BLOCK_TYPES = ["series", "superset", "circuit", "emom", "amrap", "intervalles", "mobilite", "texte"] as const;
export const INTENTS = ["repondre", "relancer", "feliciter", "bilan"] as const;
export type Intent = (typeof INTENTS)[number];
export const ALERTS = ["aucune", "coeur", "malaise", "respiration", "idees_noires", "autre"] as const;
export type Alert = (typeof ALERTS)[number];
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];
/** Repas : ce que montre la photo, familles d'aliments (les mêmes que src/domain/nutrition.js), sûreté de la lecture, moment. */
export const MEAL_KINDS = ["repas", "etiquette", "rien"] as const;
export const FOOD_GROUPS = ["proteine", "feculent", "legumineuse", "legume", "fruit", "laitage", "gras", "sucre", "boisson", "autre"] as const;
export type FoodGroup = (typeof FOOD_GROUPS)[number];
export const MEAL_SURE = ["haute", "moyenne", "basse"] as const;
export const MEAL_MOMENTS = ["matin", "midi", "gouter", "soir"] as const;
/** Premier regard sur une photo : de quoi s'agit-il ? */
export const LOOK_KINDS = ["etiquette", "balance", "repas", "rien"] as const;

/** Tailles maximales des entrées. */
export const INPUT_LIMITS = Object.freeze({
  dicteeText: 2000,
  questionText: 1500,
  repasText: 600,
  importText: 40000,
  pdfBytes: 8 * 1024 * 1024,
  imageBytes: 5 * 1024 * 1024,
  /** Photo d'un repas ou d'une étiquette : l'app l'envoie déjà réduite (environ 200 et 500 Ko). */
  repasBytes: 2 * 1024 * 1024,
  ctxJson: 12000,
});

/* ============================ Outils de bornage ============================ */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** Texte sur une ligne, sans caractères de contrôle, borné. */
export function line(v: unknown, max: number): string {
  if (typeof v === "number" && Number.isFinite(v)) v = String(v);
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Texte multi-lignes, sans caractères de contrôle (sauf saut de ligne et tabulation), borné. */
export function para(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2028\u2029]/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

/** Copie bornée de données JSON quelconques (profondeur, tableaux, clés, textes). */
export function boundedData(v: unknown, depth = 3, maxArr = 20, maxStr = 400): Json | undefined {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string") return para(v, maxStr);
  if (depth <= 0) return undefined;
  if (Array.isArray(v)) {
    const out: Json[] = [];
    for (const x of v.slice(0, maxArr)) {
      const b = boundedData(x, depth - 1, maxArr, maxStr);
      if (b !== undefined) out.push(b);
    }
    return out;
  }
  if (isObj(v)) {
    const out: { [k: string]: Json } = {};
    let n = 0;
    for (const [k, x] of Object.entries(v)) {
      if (n >= 40) break;
      const key = line(k, 40);
      if (!key || key === "__proto__") continue;
      const b = boundedData(x, depth - 1, maxArr, maxStr);
      if (b !== undefined) {
        out[key] = b;
        n++;
      }
    }
    return out;
  }
  return undefined;
}

function numIn(v: unknown, min: number, max: number, int = false): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  if (int && !Number.isInteger(v)) return undefined;
  return v >= min && v <= max ? v : undefined;
}

/* ============================ Entrées ============================ */

export interface SessionItemCtx {
  id: string;
  name: string;
  exerciseId?: string;
  sets?: number;
  reps?: [number, number];
  kg?: number;
}
export interface DicteeCtx {
  firstName: string;
  coachFirstName: string;
  level: Level;
  date?: string;
  session?: { name: string; items: SessionItemCtx[] };
  habits: { id: string; label: string }[];
  zones: string[];
}
export interface DicteeInput {
  text: string;
  ctx: DicteeCtx;
}
export interface QuestionInput {
  text: string;
  ctx: { firstName: string; coachFirstName: string; level: Level; goal?: Json; planToday?: Json; recent?: Json; fiche?: string };
}
export interface BrouillonInput {
  intent: Intent;
  ctx: { coachFirstName: string; clientFirstName: string; facts: string[]; lastMessages: { from: "coach" | "eleve"; text: string }[] };
  /** Texte déjà écrit par le coach : le copilote l'améliore au lieu d'écrire un nouveau message. */
  own?: string;
}
export interface ResumeInput {
  firstName: string;
  metrics: { [k: string]: Json };
  answers: { energy?: number; hunger?: number; stress?: number; sleep?: number; win?: string; hard?: string };
}
export interface ImportInput {
  kind: "pdf" | "image" | "texte";
  /** base64 nettoyé (pdf, image) ou texte (texte) */
  data: string;
  mediaType?: "application/pdf" | ImageType;
  name: string;
}
/** Un repas à lire : une photo (plat ou étiquette), des mots, ou les deux. */
export interface RepasInput {
  /** base64 nettoyé de la photo. Absente : seulement des mots. */
  data?: string;
  mediaType?: ImageType;
  /** Ce que la personne en dit (« la moitié », « c'était du tofu »). */
  text: string;
  moment?: (typeof MEAL_MOMENTS)[number];
  /** Première lecture à corriger d'après `text`. */
  before: { name: string; g: number }[];
}
/** Une photo à trier : étiquette, balance, repas ? Plus fine que celle d'un repas : les petits chiffres s'y lisent. */
export interface RegardInput {
  data: string;
  mediaType: ImageType;
}
/** Premier regard : tout est recopié tel quel, en texte ; vide quand rien ne se lit. */
export interface RawLook {
  kind: (typeof LOOK_KINDS)[number];
  columns: string;
  per: "100g" | "100ml" | "portion" | "";
  kj: string;
  kcal: string;
  fat: string;
  sat: string;
  carbs: string;
  sugars: string;
  fiber: string;
  protein: string;
  salt: string;
  portion: string;
  portion_kcal: string;
  net: string;
  name: string;
  weight: string;
  unit: string;
  /** Combien de tableaux différents sur la photo (une boîte de deux recettes) ; vide : non dit. */
  tables?: string;
  /** Comment cette lecture a été faite (label.ts) ; absent : par champs. */
  way?: "champs" | "lignes";
  /** Lecture par lignes : des grammes sans intitulé, une ligne a glissé. */
  slid?: boolean;
  /** Lecture par lignes : les kcal des autres colonnes (par portion…). */
  beside?: number[];
}
/** Deuxième lecture, par une autre méthode : le tableau recopié ligne par ligne. */
export interface RawTable {
  kind: RawLook["kind"];
  tables: string;
  columns: string[];
  rows: { text: string; values: string[] }[];
  portion: string;
  net: string;
  name: string;
  weight: string;
  unit: string;
}
export type ParsedInput =
  | { fn: "dictee"; value: DicteeInput }
  | { fn: "question"; value: QuestionInput }
  | { fn: "brouillon"; value: BrouillonInput }
  | { fn: "resume_bilan"; value: ResumeInput }
  | { fn: "import"; value: ImportInput }
  | { fn: "repas"; value: RepasInput }
  | { fn: "regard"; value: RegardInput };

export type InputResult = { ok: true; input: ParsedInput } | { ok: false; code: "bad_request" | "too_large"; message: string };

const bad = (message: string): InputResult => ({ ok: false, code: "bad_request", message });
const tooLarge = (message: string): InputResult => ({ ok: false, code: "too_large", message });

function levelOf(v: unknown): Level {
  return typeof v === "string" && (LEVELS as readonly string[]).includes(v) ? (v as Level) : "complet";
}

function freeText(v: unknown, max: number, what: { missing: string; empty: string }): { ok: true; text: string } | { ok: false; res: InputResult } {
  if (typeof v !== "string") return { ok: false, res: bad(what.missing) };
  const t = para(v, Number.MAX_SAFE_INTEGER);
  if (!t) return { ok: false, res: bad(what.empty) };
  if (t.length > max) return { ok: false, res: tooLarge(`Ce texte est trop long (${fmtInt(max)} caractères au plus).`) };
  return { ok: true, text: t };
}

function fmtInt(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
}

function sessionItem(v: unknown): SessionItemCtx | null {
  if (!isObj(v)) return null;
  const id = line(v.id, 60);
  const name = line(v.name, 80);
  if (!id || !name) return null;
  const it: SessionItemCtx = { id, name };
  const ex = line(v.exerciseId, 60);
  if (ex) it.exerciseId = ex;
  const sets = numIn(v.sets, 1, 50, true);
  if (sets !== undefined) it.sets = sets;
  if (Array.isArray(v.reps) && v.reps.length === 2) {
    const a = numIn(v.reps[0], 1, 1000, true), b = numIn(v.reps[1], 1, 1000, true);
    if (a !== undefined && b !== undefined) it.reps = a <= b ? [a, b] : [b, a];
  }
  const kg = numIn(v.kg, 0, 1000);
  if (kg !== undefined) it.kg = kg;
  return it;
}

function dicteeCtx(v: unknown): DicteeCtx {
  const c = isObj(v) ? v : {};
  const ctx: DicteeCtx = {
    firstName: line(c.firstName, 40),
    coachFirstName: line(c.coachFirstName, 40),
    level: levelOf(c.level),
    habits: [],
    zones: [],
  };
  const date = line(c.date, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) ctx.date = date;
  if (isObj(c.session)) {
    const items = Array.isArray(c.session.items) ? c.session.items.slice(0, 40).map(sessionItem).filter((x): x is SessionItemCtx => !!x) : [];
    ctx.session = { name: line(c.session.name, 80), items };
  }
  if (Array.isArray(c.habits)) {
    for (const h of c.habits.slice(0, 20)) {
      if (!isObj(h)) continue;
      const id = line(h.id, 60), label = line(h.label, 80);
      if (id) ctx.habits.push({ id, label: label || id });
    }
  }
  if (Array.isArray(c.zones)) ctx.zones = c.zones.slice(0, 40).map((z) => line(z, 30)).filter(Boolean);
  return ctx;
}

function ctxTooBig(ctx: unknown): boolean {
  return JSON.stringify(ctx).length > INPUT_LIMITS.ctxJson;
}

const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Base64 nettoyé (préfixe data: et blancs retirés) et taille décodée, ou null s'il est invalide. */
export function cleanBase64(v: string): { data: string; bytes: number } | null {
  let d = v.trim();
  const comma = d.indexOf(",");
  if (d.startsWith("data:") && comma > 0 && comma < 200) d = d.slice(comma + 1);
  d = d.replace(/\s+/g, "");
  if (!d || d.length % 4 !== 0 || !B64.test(d)) return null;
  const pad = d.endsWith("==") ? 2 : d.endsWith("=") ? 1 : 0;
  return { data: d, bytes: (d.length / 4) * 3 - pad };
}

/** Type réel d'un fichier d'après ses premiers octets. */
export function sniff(data: string): "application/pdf" | ImageType | null {
  let head: string;
  try {
    head = atob(data.slice(0, 16));
  } catch {
    return null;
  }
  const b = (i: number) => head.charCodeAt(i);
  if (head.startsWith("%PDF")) return "application/pdf";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (b(0) === 0x89 && head.slice(1, 4) === "PNG") return "image/png";
  if (head.startsWith("GIF8")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Valide et borne l'entrée d'une fonction. */
export function parseInput(fn: Fn, input: unknown): InputResult {
  const o = isObj(input) ? input : null;
  if (!o) return bad("Données manquantes.");
  switch (fn) {
    case "dictee": {
      const t = freeText(o.text, INPUT_LIMITS.dicteeText, { missing: "Texte manquant.", empty: "Texte vide." });
      if (!t.ok) return t.res;
      const ctx = dicteeCtx(o.ctx);
      if (ctxTooBig(ctx)) return tooLarge("Contexte trop volumineux.");
      return { ok: true, input: { fn, value: { text: t.text, ctx } } };
    }
    case "question": {
      const t = freeText(o.text, INPUT_LIMITS.questionText, { missing: "Question manquante.", empty: "Question vide." });
      if (!t.ok) return t.res;
      const c = isObj(o.ctx) ? o.ctx : {};
      const ctx: QuestionInput["ctx"] = { firstName: line(c.firstName, 40), coachFirstName: line(c.coachFirstName, 40), level: levelOf(c.level) };
      const goal = boundedData(c.goal, 2, 10, 200);
      if (goal !== undefined) ctx.goal = goal;
      const plan = boundedData(c.planToday, 4, 30, 600);
      if (plan !== undefined) ctx.planToday = plan;
      const recent = boundedData(c.recent, 3, 20, 300);
      if (recent !== undefined) ctx.recent = recent;
      const sheet = para(c.fiche, 900);
      if (sheet) ctx.fiche = sheet;
      if (ctxTooBig(ctx)) return tooLarge("Contexte trop volumineux.");
      return { ok: true, input: { fn, value: { text: t.text, ctx } } };
    }
    case "brouillon": {
      if (typeof o.intent !== "string" || !(INTENTS as readonly string[]).includes(o.intent)) return bad("Intention inconnue.");
      const c = isObj(o.ctx) ? o.ctx : {};
      const facts = Array.isArray(c.facts) ? c.facts.slice(0, 12).map((f) => line(f, 200)).filter(Boolean) : [];
      const lastMessages: BrouillonInput["ctx"]["lastMessages"] = [];
      if (Array.isArray(c.lastMessages)) {
        for (const m of c.lastMessages.slice(-8)) {
          if (!isObj(m) || (m.from !== "coach" && m.from !== "eleve")) continue;
          const text = para(m.text, 600);
          if (text) lastMessages.push({ from: m.from, text });
        }
      }
      const ctx = { coachFirstName: line(c.coachFirstName, 40), clientFirstName: line(c.clientFirstName, 40), facts, lastMessages };
      if (ctxTooBig(ctx)) return tooLarge("Contexte trop volumineux.");
      const value: BrouillonInput = { intent: o.intent as Intent, ctx };
      const own = para(o.own, 1200);
      if (own) value.own = own;
      return { ok: true, input: { fn, value } };
    }
    case "resume_bilan": {
      if (!isObj(o.metrics)) return bad("Chiffres du bilan manquants.");
      const metrics = boundedData(o.metrics, 3, 20, 120) as { [k: string]: Json };
      const a = isObj(o.answers) ? o.answers : {};
      const answers: ResumeInput["answers"] = {};
      for (const k of ["energy", "hunger", "stress", "sleep"] as const) {
        const n = numIn(a[k], 0, 10);
        if (n !== undefined) answers[k] = n;
      }
      const win = para(a.win, 400), hard = para(a.hard, 400);
      if (win) answers.win = win;
      if (hard) answers.hard = hard;
      const value: ResumeInput = { firstName: line(o.firstName, 40), metrics, answers };
      if (ctxTooBig(value)) return tooLarge("Bilan trop volumineux.");
      return { ok: true, input: { fn, value } };
    }
    case "import": {
      const kind = o.kind;
      if (kind !== "pdf" && kind !== "image" && kind !== "texte") return bad("Type de document inconnu.");
      if (typeof o.data !== "string" || (kind !== "texte" && !o.data.trim())) return bad("Document manquant.");
      const name = line(o.name, 120);
      if (kind === "texte") {
        const text = para(o.data, Number.MAX_SAFE_INTEGER);
        if (!text) return bad("Le texte est vide.");
        if (text.length > INPUT_LIMITS.importText) return tooLarge(`Ce texte est trop long (${fmtInt(INPUT_LIMITS.importText)} caractères au plus).`);
        return { ok: true, input: { fn, value: { kind, data: text, name } } };
      }
      const b = cleanBase64(o.data);
      if (!b) return bad("Fichier illisible (base64 attendu).");
      const max = kind === "pdf" ? INPUT_LIMITS.pdfBytes : INPUT_LIMITS.imageBytes;
      if (b.bytes > max) return tooLarge(kind === "pdf" ? "Ce PDF est trop lourd (8 Mo au plus)." : "Cette image est trop lourde (5 Mo au plus).");
      const real = sniff(b.data);
      if (kind === "pdf") {
        if (real !== "application/pdf") return bad("Ce fichier n'est pas un PDF.");
        return { ok: true, input: { fn, value: { kind, data: b.data, mediaType: "application/pdf", name } } };
      }
      if (!real || real === "application/pdf") return bad("Format d'image non pris en charge (JPEG, PNG, GIF ou WebP).");
      return { ok: true, input: { fn, value: { kind, data: b.data, mediaType: real, name } } };
    }
    case "repas": {
      const text = para(o.text, Number.MAX_SAFE_INTEGER);
      if (text.length > INPUT_LIMITS.repasText) return tooLarge(`Ce texte est trop long (${fmtInt(INPUT_LIMITS.repasText)} caractères au plus).`);
      const before = (Array.isArray(o.before) ? o.before.slice(0, 12) : []).flatMap((f) => {
        const name = isObj(f) ? line(f.name, 60) : "", g = isObj(f) ? numIn(f.g, 0, 5000) : undefined;
        return name && g !== undefined ? [{ name, g: Math.round(g) }] : [];
      });
      const value: RepasInput = { text, before };
      if (typeof o.moment === "string" && (MEAL_MOMENTS as readonly string[]).includes(o.moment)) value.moment = o.moment as RepasInput["moment"];
      if (o.data === undefined || o.data === null || o.data === "") {
        if (!text) return bad("Photo ou texte manquant.");
        return { ok: true, input: { fn, value } };
      }
      const photo = photoOf(o.data);
      if ("ok" in photo) return photo;
      return { ok: true, input: { fn, value: { ...value, ...photo } } };
    }
    case "regard": {
      const photo = photoOf(o.data);
      return "ok" in photo ? photo : { ok: true, input: { fn, value: photo } };
    }
  }
}
/** La photo d'un repas ou d'une étiquette, vérifiée ; ou ce qui ne va pas. */
function photoOf(v: unknown): { data: string; mediaType: ImageType } | (InputResult & { ok: false }) {
  const refuse = (r: InputResult) => r as InputResult & { ok: false };
  const b = typeof v === "string" ? cleanBase64(v) : null;
  if (!b) return refuse(bad("Photo illisible (base64 attendu)."));
  if (b.bytes > INPUT_LIMITS.repasBytes) return refuse(tooLarge("Cette photo est trop lourde (2 Mo au plus)."));
  const real = sniff(b.data);
  if (!real || real === "application/pdf") return refuse(bad("Format d'image non pris en charge (JPEG, PNG, GIF ou WebP)."));
  return { data: b.data, mediaType: real };
}

/* ============================ Sorties du modèle ============================ */

export type JsonSchema = {
  type?: "object" | "array" | "string" | "integer" | "number" | "boolean";
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  enum?: ReadonlyArray<string | number>;
  const?: string;
  anyOf?: JsonSchema[];
};

const str = (description?: string): JsonSchema => (description ? { type: "string", description } : { type: "string" });
const int = (description?: string): JsonSchema => (description ? { type: "integer", description } : { type: "integer" });
const num = (description?: string): JsonSchema => (description ? { type: "number", description } : { type: "number" });
const bool = (description?: string): JsonSchema => (description ? { type: "boolean", description } : { type: "boolean" });
const arr = (items: JsonSchema, description?: string): JsonSchema => (description ? { type: "array", items, description } : { type: "array", items });
const enm = (values: ReadonlyArray<string | number>, description?: string): JsonSchema => {
  const s: JsonSchema = { type: typeof values[0] === "number" ? "integer" : "string", enum: [...values] };
  if (description) s.description = description;
  return s;
};
function obj(properties: Record<string, JsonSchema>, required: string[], description?: string): JsonSchema {
  const s: JsonSchema = { type: "object", properties, required, additionalProperties: false };
  if (description) s.description = description;
  return s;
}
const tag = (name: string): JsonSchema => ({ type: "string", const: name });

const ALERT_SCHEMA = enm(ALERTS, "« aucune » sauf signal grave pour la santé décrit dans le texte");

const DICTEE_ACTIONS: JsonSchema[] = [
  obj(
    {
      type: tag("serie"),
      itemId: str("identifiant de l'exercice de la séance du jour, s'il correspond"),
      exercise: str("nom de l'exercice"),
      sets: int("nombre de séries"),
      reps: int("répétitions par série"),
      kg: num("charge en kg"),
      sec: int("durée en secondes"),
      m: num("distance en mètres"),
      feel: enm(["facile", "correct", "dur"]),
      rir: int("répétitions en réserve"),
    },
    ["type", "exercise"],
  ),
  obj({ type: tag("seance_faite"), rpe: int("effort ressenti de 1 à 10"), note: str() }, ["type"]),
  obj(
    {
      type: tag("forme"),
      sleep: enm([1, 2, 3], "1 mauvais, 2 moyen, 3 bon"),
      energy: enm([1, 2, 3], "1 basse, 2 moyenne, 3 bonne"),
      sleepH: num("heures de sommeil"),
      pain: obj({ zone: str("une zone de la liste du contexte"), score: int("note de 0 à 10 ; 0 : plus mal") }, ["zone", "score"]),
      noPain: bool("vrai : aucune douleur, nulle part"),
    },
    ["type"],
  ),
  obj({ type: tag("repas"), label: str(), kcal: int(), protein: int("grammes de protéines") }, ["type", "label"]),
  obj({ type: tag("poids"), kg: num() }, ["type", "kg"]),
  obj({ type: tag("mesure"), zone: enm(["taille", "hanches", "poitrine", "cuisse", "bras"], "le tour mesuré"), cm: num("en centimètres") }, ["type", "zone", "cm"]),
  obj({ type: tag("habitude"), id: str("identifiant d'une habitude du contexte"), done: bool() }, ["type", "id", "done"]),
  obj({ type: tag("note_coach"), text: str() }, ["type", "text"]),
];

const ITEM_SCHEMA = obj(
  {
    name: str("nom de l'exercice tel qu'écrit, sans les chiffres"),
    sourceText: str("ligne d'origine recopiée telle quelle"),
    sets: int(),
    reps: obj({ min: int(), max: int() }, ["min", "max"]),
    sec: int("secondes"),
    m: num("mètres"),
    kg: num(),
    pct: num("pourcentage du maximum"),
    rir: num(),
    rpe: num(),
    tempo: str(),
    restSec: int("repos en secondes"),
    note: str(),
  },
  ["name", "sourceText"],
);
const BLOCK_SCHEMA = obj(
  {
    type: enm(BLOCK_TYPES),
    rounds: int("tours"),
    minutes: num(),
    restSec: int("repos en secondes"),
    text: str("texte d'origine (bloc texte)"),
    sourceText: str("lignes d'origine du bloc"),
    items: arr(ITEM_SCHEMA),
  },
  ["type", "items"],
);
const SESSION_SCHEMA = obj(
  { name: str(), focus: str(), minutes: int(), notes: str(), blocks: arr(BLOCK_SCHEMA) },
  ["name", "blocks"],
);

/** Valeurs pour 100 g (ou 100 ml) : le modèle les connaît mieux qu'un total, et le relais fait la multiplication. */
const PER_100: Record<string, JsonSchema> = {
  kcal100: num("kcal pour 100 g"),
  protein100: num("protéines pour 100 g"),
  carbs100: num("glucides pour 100 g, sans les fibres"),
  fat100: num("lipides pour 100 g"),
};
const REPAS_SCHEMA = obj(
  {
    look: str("ce que tu vois, avant tout chiffre : contenant, repère de taille, épaisseur, cuisson, sauce ; 40 mots au plus"),
    kind: enm(MEAL_KINDS),
    label: str("nom court du repas en français, 6 mots au plus ; vide si « rien »"),
    foods: arr(
      obj(
        { name: str("aliment en français, 5 mots au plus"), g: num("grammes servis (ou ml), tel que mangé"), ...PER_100, group: enm(FOOD_GROUPS) },
        ["name", "g", "kcal100", "protein100", "carbs100", "fat100", "group"],
      ),
    ),
    sure: enm(MEAL_SURE, "sûreté de l'estimation"),
    ask: obj(
      {
        question: str("une question courte si un ingrédient invisible change le repas de plus de 60 kcal, sinon vide"),
        options: arr(
          obj({ label: str("réponse, 4 mots au plus"), name: str("aliment à ajouter ; vide : rien"), g: num("grammes à ajouter ; 0 : rien"), ...PER_100 }, ["label", "name", "g", "kcal100", "protein100", "carbs100", "fat100"]),
        ),
      },
      ["question", "options"],
    ),
  },
  ["look", "kind", "label", "foods", "sure", "ask"],
);

/** Premier regard : les chiffres imprimés, en texte (« < 0,5 » reste « < 0,5 »). */
export const LOOK_SCHEMA: JsonSchema = obj(
  {
    kind: enm(LOOK_KINDS),
    columns: str("titres des colonnes de valeurs, dans l'ordre, ou vide"),
    per: enm(["100g", "100ml", "portion", ""]),
    kj: str("énergie en kJ, telle qu'imprimée, ou vide"),
    kcal: str("énergie en kcal, telle qu'imprimée, ou vide"),
    fat: str("matières grasses"),
    sat: str("dont saturés"),
    carbs: str("glucides"),
    sugars: str("dont sucres"),
    fiber: str("fibres"),
    protein: str("protéines"),
    salt: str("sel"),
    portion: str("poids d'une portion, ou vide"),
    portion_kcal: str("kcal de la colonne de la portion, ou vide"),
    net: str("poids net du paquet, ou vide"),
    name: str("nom du produit ou de l'aliment, ou vide"),
    weight: str("nombre affiché par la balance, ou vide"),
    unit: str("unité affichée, ou vide"),
  },
  ["kind", "columns", "per", "kj", "kcal", "fat", "sat", "carbs", "sugars", "fiber", "protein", "salt", "portion", "portion_kcal", "net", "name", "weight", "unit"],
);
/** Deuxième lecture : le tableau, ligne par ligne. */
export const TABLE_SCHEMA: JsonSchema = obj(
  {
    kind: enm(LOOK_KINDS),
    tables: str("nombre de tableaux nutritionnels différents : 0, 1, 2…"),
    columns: arr(str(), "titres des colonnes de valeurs du premier tableau, de gauche à droite"),
    rows: arr(obj({ text: str("intitulé de la ligne"), values: arr(str(), "ses valeurs, dans l'ordre des colonnes, avec leur unité") }, ["text", "values"]), "toutes les lignes, de haut en bas"),
    portion: str("poids d'une portion, ou vide"),
    net: str("poids net du paquet, ou vide"),
    name: str("nom du produit ou de l'aliment, ou vide"),
    weight: str("nombre affiché par la balance, ou vide"),
    unit: str("unité affichée, ou vide"),
  },
  ["kind", "tables", "columns", "rows", "portion", "net", "name", "weight", "unit"],
);

/** Schémas de sortie par fonction (transmis tels quels à l'API). */
export const OUTPUT_SCHEMAS: Readonly<Record<Fn, JsonSchema>> = Object.freeze({
  dictee: obj({ alerte: ALERT_SCHEMA, actions: arr({ anyOf: DICTEE_ACTIONS }), reply: str("une phrase : ce que tu as compris, rien n'est encore enregistré") }, ["alerte", "actions", "reply"]),
  question: obj({ alerte: ALERT_SCHEMA, reply: str(), toCoach: bool("vrai si la question relève du coach") }, ["alerte", "reply", "toCoach"]),
  brouillon: obj({ text: str("le message seul") }, ["text"]),
  resume_bilan: obj({ text: str("deux phrases au plus : ce qui ressort, sans recopier les chiffres") }, ["text"]),
  import: obj(
    {
      lines: arr(str(), "lignes utiles du document, telles quelles (liste vide pour un texte collé)"),
      program: obj(
        {
          name: str(),
          goal: enm(GOALS),
          level: enm(PROGRAM_LEVELS),
          schedule: obj(
            { mode: enm(["fixe", "souple"]), days: arr(int(), "1 = lundi … 7 = dimanche"), perWeek: int() },
            ["mode", "days", "perWeek"],
          ),
          weeks: int(),
          notes: str(),
          coachNotes: str("ce que le coach a écrit pour son seul usage, une ligne par remarque"),
          sessions: arr(SESSION_SCHEMA),
        },
        ["name", "goal", "level", "schedule", "sessions"],
      ),
      unmapped: arr(str(), "lignes non comprises, telles quelles"),
    },
    ["lines", "program", "unmapped"],
  ),
  repas: REPAS_SCHEMA,
  regard: LOOK_SCHEMA,
});

const absentHint = (s: JsonSchema): string =>
  s.type === "string" ? "chaîne vide si non écrit" : s.type === "integer" || s.type === "number" ? "-1 si non écrit" : s.type === "object" ? "-1 partout si non écrit" : "";

/**
 * Variante stricte d'un schéma : chaque champ facultatif devient obligatoire, avec une valeur « non écrit »
 * (-1 pour un nombre, chaîne vide pour un texte). La grammaire reste simple (l'API refuse « Schema is too complex »
 * au-delà de quelques champs facultatifs imbriqués) ; toute sortie stricte reste valide pour le schéma d'origine.
 */
export function strictSchema(s: JsonSchema): JsonSchema {
  const out: JsonSchema = { ...s };
  if (s.items) out.items = strictSchema(s.items);
  if (s.anyOf) out.anyOf = s.anyOf.map(strictSchema);
  if (s.properties) {
    const req = new Set(s.required ?? []);
    const props: Record<string, JsonSchema> = {};
    for (const [k, p] of Object.entries(s.properties)) {
      const q = strictSchema(p);
      const hint = req.has(k) ? "" : absentHint(q);
      props[k] = hint ? { ...q, description: q.description ? `${q.description} ; ${hint}` : hint } : q;
    }
    out.properties = props;
    out.required = Object.keys(props);
  }
  return out;
}

/** Schémas envoyés au modèle : l'import en variante stricte (« non écrit » = -1 ou ""), les autres tels quels. */
export const MODEL_SCHEMAS: Readonly<Record<Fn, JsonSchema>> = Object.freeze({
  ...OUTPUT_SCHEMAS,
  import: strictSchema(OUTPUT_SCHEMAS.import),
});

/** Nombre de champs facultatifs et d'unions d'un schéma (limites de l'API : 24 et 16). */
export function schemaStats(s: JsonSchema): { optional: number; unions: number } {
  let optional = 0, unions = 0;
  const walk = (x: JsonSchema) => {
    if (x.anyOf) {
      unions++;
      x.anyOf.forEach(walk);
    }
    if (x.properties) {
      const req = new Set(x.required ?? []);
      for (const [k, p] of Object.entries(x.properties)) {
        if (!req.has(k)) optional++;
        walk(p);
      }
    }
    if (x.items) walk(x.items);
  };
  walk(s);
  return { optional, unions };
}

/** Vérifie une valeur contre un schéma (sous-ensemble utilisé ici). Renvoie le premier écart, ou null. */
export function validate(s: JsonSchema, v: unknown, path = "$"): string | null {
  if (s.anyOf) {
    for (const b of s.anyOf) if (validate(b, v, path) === null) return null;
    return `${path} : aucune variante ne convient`;
  }
  if (s.const !== undefined && v !== s.const) return `${path} : valeur attendue ${s.const}`;
  if (s.enum && !s.enum.includes(v as string | number)) return `${path} : valeur hors liste`;
  switch (s.type) {
    case "string":
      if (typeof v !== "string") return `${path} : texte attendu`;
      break;
    case "integer":
      if (typeof v !== "number" || !Number.isInteger(v)) return `${path} : entier attendu`;
      break;
    case "number":
      if (typeof v !== "number" || !Number.isFinite(v)) return `${path} : nombre attendu`;
      break;
    case "boolean":
      if (typeof v !== "boolean") return `${path} : booléen attendu`;
      break;
    case "array": {
      if (!Array.isArray(v)) return `${path} : liste attendue`;
      if (s.items) {
        for (let i = 0; i < v.length; i++) {
          const e = validate(s.items, v[i], `${path}[${i}]`);
          if (e) return e;
        }
      }
      break;
    }
    case "object": {
      if (!isObj(v)) return `${path} : objet attendu`;
      const props = s.properties ?? {};
      for (const k of s.required ?? []) if (!Object.prototype.hasOwnProperty.call(v, k)) return `${path}.${k} : manquant`;
      for (const [k, x] of Object.entries(v)) {
        const p = Object.prototype.hasOwnProperty.call(props, k) ? props[k] : undefined;
        if (!p) {
          if (s.additionalProperties === false) return `${path}.${k} : champ inattendu`;
          continue;
        }
        const e = validate(p, x, `${path}.${k}`);
        if (e) return e;
      }
      break;
    }
  }
  return null;
}
