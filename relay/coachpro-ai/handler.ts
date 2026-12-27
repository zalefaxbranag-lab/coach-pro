/**
 * Relais IA sans état : toute la logique (CORS, coupe-circuit, limites, validation, sécurité, appel au modèle,
 * vérification de la réponse). Le client Anthropic est injecté (voir index.ts) : ce fichier n'importe aucun paquet
 * et se teste avec un client simulé. Aucun journal de contenu : seulement { fn, ms, code } (+ dépense en dollars).
 * Fichier TypeScript « effaçable » (lisible par Node et Deno).
 */
import { checkVocabulary, detectDangerIn, freeTexts, normalize } from "./safety.ts";
import {
  type Alert,
  type ErrorCode,
  type Fn,
  type FoodGroup,
  type ImportInput,
  type ParsedInput,
  type RawLook,
  type RawTable,
  BLOCK_TYPES,
  isFn,
  line,
  MODEL_SCHEMAS,
  OUTPUT_SCHEMAS,
  para,
  parseInput,
  TABLE_SCHEMA,
  validate,
} from "./schemas.ts";
import { buildUserContent, type ContentBlock, RECOPIE, SYSTEM_PROMPTS } from "./prompts.ts";
import { abortedCostUsd, type Budget, BUDGET_MESSAGE, costUsd, monthlyCap, type Usage } from "./budget.ts";
import { fromTable, judge } from "./label.ts";
import { createProducts, PRODUCT_DOWN } from "./product.ts";

/* ═══════════════════════ Modèles : choix du fondateur ═══════════════════════
 * Une ligne par fonction. Pour passer une fonction sur Claude Haiku 5.5 (environ 40 fois moins cher),
 * remplacer "claude-opus-5-5" par "claude-haiku-5-5" sur sa ligne (effort conseillé : "low" ou "medium").
 * Opus 5.5 : en cas de refus de sécurité, repli automatique côté serveur (fallbacks "default").
 * Haiku 5.5 : pas de repli côté serveur ; un refus renvoie le code « refused ».
 */
export const MODELS: Readonly<Record<Fn, ModelChoice>> = Object.freeze({
  import: { model: "claude-opus-5-5", effort: "medium" },
  question: { model: "claude-opus-5-5", effort: "medium" },
  dictee: { model: "claude-opus-5-5", effort: "low" },
  brouillon: { model: "claude-opus-5-5", effort: "low" },
  resume_bilan: { model: "claude-opus-5-5", effort: "low" },
  // Mesuré le 26/12/2026 sur des plats pesés (Nutrition5k) : 20 % d'erreur moyenne sur 24 plats, 5 s, 1,6 centime
  // quand les photos s'enchaînent, 3,6 pour une photo seule (les consignes se remettent en cache après 5 min). Sur 8 de
  // ces plats : 14 % ici, 31 à 56 % avec les modèles moins chers. Une photo mal lue ne sert à rien : le plus juste.
  repas: { model: "claude-opus-5-6", effort: "low" },
  // Trier la photo et recopier des chiffres imprimés : le petit modèle suffit (0,03 centime, 1,3 s), à condition de lire deux fois, de deux
  // façons (prompts.ts), et de ne croire que ce qui se prouve (label.ts). Mesuré le 27/12/2026 sur 733 vraies étiquettes.
  regard: { model: "claude-haiku-5-5", effort: "low" },
});

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export interface ModelChoice {
  model: string;
  effort: Effort;
}

/** Modèles qui acceptent le repli côté serveur `fallbacks: "default"` (pas Claude Haiku 5.5). */
export const SERVER_FALLBACK_MODELS: ReadonlySet<string> = new Set([
  "claude-opus-5-6",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-6",
  "claude-sonnet-5-5",
  "claude-fable-5-2",
  "claude-fable-5-1",
]);
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/** Réglages fixes par fonction : sortie maximale, délai (inférieur à celui de l'app : 120 s import, 30 s sinon). */
export const FN_CONFIG: Readonly<Record<Fn, { maxTokens: number; timeoutMs: number; stream: boolean; cache: boolean }>> = Object.freeze({
  import: { maxTokens: 32000, timeoutMs: 140_000, stream: true, cache: false },
  dictee: { maxTokens: 6000, timeoutMs: 27_000, stream: false, cache: true },
  question: { maxTokens: 6000, timeoutMs: 27_000, stream: false, cache: true },
  brouillon: { maxTokens: 4000, timeoutMs: 27_000, stream: false, cache: false },
  resume_bilan: { maxTokens: 4000, timeoutMs: 27_000, stream: false, cache: false },
  repas: { maxTokens: 6000, timeoutMs: 27_000, stream: false, cache: true },
  regard: { maxTokens: 3000, timeoutMs: 14_000, stream: false, cache: true },
});
/** Une lecture arrivée, l'autre a encore ce temps : au-delà, la personne vérifie elle-même. */
const OTHER_LOOK_MS = 5_000;

/**
 * Une réponse illisible arrive, rarement, sur une photo difficile : elle se redemande une fois, une seule, s'il reste au moins ce temps
 * (une lecture prend 5 à 11 secondes). L'import, long et cher, ne se redemande pas.
 */
export const SECOND_TRY_MS = 12_000;

/** Taille maximale du corps de la requête (PDF de 8 Mo en base64 + enveloppe JSON). */
export const MAX_BODY = 11_400_000;

/* ═══════════════════════ Client du modèle (injecté) ═══════════════════════ */

export interface SystemBlock {
  type: "text";
  text: string;
  cache_control?: { type: "ephemeral" };
}
export interface AIRequest {
  model: string;
  max_tokens: number;
  system: SystemBlock[];
  messages: { role: "user"; content: ContentBlock[] }[];
  output_config: { effort: Effort; format: { type: "json_schema"; schema: { [k: string]: unknown } } };
  betas?: string[];
  fallbacks?: "default";
}
export interface AIMessage {
  content: ReadonlyArray<{ type: string; text?: string }>;
  stop_reason: string | null;
  /** Modèle qui a répondu (peut différer après un repli côté serveur) et consommation : pour le plafond de dépense. */
  model?: string;
  usage?: Usage | null;
}
export interface AIRequestOptions {
  signal?: AbortSignal;
  timeout?: number;
  maxRetries?: number;
}
/** Sous-ensemble du SDK officiel utilisé ici : `client.beta.messages.create` et `.stream(...).finalMessage()`. */
export interface AIClient {
  beta: {
    messages: {
      create(body: AIRequest, options?: AIRequestOptions): PromiseLike<AIMessage>;
      stream(body: AIRequest, options?: AIRequestOptions): { finalMessage(): PromiseLike<AIMessage> };
    };
  };
}

/* ═══════════════════════ Réponses ═══════════════════════ */

export const STATUS: Readonly<Record<ErrorCode, number>> = Object.freeze({
  bad_request: 400,
  too_large: 413,
  refused: 422,
  rate_limited: 429,
  upstream: 502,
  not_configured: 503,
});

/** Messages par défaut (français, montrables tels quels). Les mêmes sont dans src/ai/relay.js. */
export const MESSAGES: Readonly<Record<ErrorCode, string>> = Object.freeze({
  not_configured: "L'assistant IA n'est pas disponible pour le moment.",
  rate_limited: "Beaucoup de demandes d'un coup. Réessaie dans quelques minutes.",
  too_large: "C'est trop long pour l'IA. Raccourcis le texte ou choisis un fichier plus léger.",
  refused: "L'IA n'a pas pu répondre à cette demande. Reformule-la ou fais-le à la main.",
  upstream: "L'IA n'a pas répondu correctement. Réessaie dans un instant.",
  bad_request: "Demande incomplète. Mets l'app à jour ou réessaie.",
});
const SLOW = "L'IA met trop de temps à répondre. Réessaie dans un instant.";
const SLOW_IMPORT = "L'IA met trop de temps à lire ce document. Réessaie, ou importe-le en plusieurs parties.";

export const ALLOWED_ORIGIN = "https://zalefaxbranag-lab.github.io";
const LOCAL_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;

/** Origine autorisée : le site publié, ou localhost / 127.0.0.1 sur n'importe quel port (tests). */
export function originAllowed(origin: string | null): origin is string {
  return !!origin && (origin === ALLOWED_ORIGIN || LOCAL_ORIGIN.test(origin));
}

function baseHeaders(origin: string | null): Headers {
  const h = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    vary: "Origin",
  });
  if (origin) h.set("access-control-allow-origin", origin);
  return h;
}

function json(status: number, body: unknown, origin: string | null, extra?: Record<string, string>): Response {
  const h = baseHeaders(origin);
  if (extra) for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return new Response(JSON.stringify(body), { status, headers: h });
}

/* ═══════════════════════ Limites best-effort (mémoire de l'instance) ═══════════════════════ */

export interface RateLimits {
  perIp: number;
  perIpWindowMs: number;
  importPerIp: number;
  importWindowMs: number;
  mealPerIp: number;
  mealWindowMs: number;
  /** Premiers regards et codes-barres : presque gratuits, comptés à part pour ne pas prendre la place des repas. */
  lookPerIp: number;
  lookWindowMs: number;
  global: number;
  globalWindowMs: number;
  maxKeys: number;
}
export const DEFAULT_LIMITS: Readonly<RateLimits> = Object.freeze({
  perIp: 30,
  perIpWindowMs: 10 * 60_000,
  importPerIp: 6,
  importWindowMs: 60 * 60_000,
  mealPerIp: 40, // plusieurs téléphones d'une même salle partagent une adresse
  mealWindowMs: 60 * 60_000,
  lookPerIp: 60,
  lookWindowMs: 10 * 60_000,
  global: 120, // démos : quelques coachs à la fois ; la limite de dépense de la clé reste le vrai plafond
  globalWindowMs: 10 * 60_000,
  maxKeys: 5000,
});

interface SlidingWindow {
  /** 0 si un appel de plus passe, sinon le délai d'attente en ms. */
  wait(key: string, now: number): number;
  take(key: string, now: number): void;
}

function slidingWindow(limit: number, windowMs: number, maxKeys: number): SlidingWindow {
  const hits = new Map<string, number[]>();
  const recent = (key: string, now: number) => (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  return {
    wait(key, now) {
      const arr = recent(key, now);
      return arr.length >= limit ? Math.max(1, windowMs - (now - arr[0])) : 0;
    },
    take(key, now) {
      const arr = recent(key, now);
      arr.push(now);
      hits.delete(key);
      hits.set(key, arr);
      while (hits.size > maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest === undefined) break;
        hits.delete(oldest);
      }
    },
  };
}

/** Adresse du client (au mieux : en-têtes du proxy, sinon l'adresse de la connexion). */
export function clientIp(req: Request, info?: ServeInfo): string {
  const xff = req.headers.get("x-forwarded-for");
  const first = xff ? xff.split(",")[0].trim() : "";
  const ip = first || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || info?.remoteAddr?.hostname || "inconnu";
  return ip.slice(0, 64);
}

/* ═══════════════════════ Lecture bornée du corps ═══════════════════════ */

async function readBody(req: Request, max: number): Promise<{ ok: true; text: string } | { ok: false; code: "too_large" | "bad_request" }> {
  const len = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(len) && len > max) return { ok: false, code: "too_large" };
  if (!req.body) return { ok: false, code: "bad_request" };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        reader.cancel().catch(() => {});
        return { ok: false, code: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, code: "bad_request" };
  }
  const buf = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(buf) };
}

/* ═══════════════════════ Requête au modèle ═══════════════════════ */

/** Corps de la requête envoyée au modèle pour une demande validée. */
export function buildRequest(p: ParsedInput, choice: ModelChoice): AIRequest {
  const cfg = FN_CONFIG[p.fn];
  const system: SystemBlock = { type: "text", text: SYSTEM_PROMPTS[p.fn] };
  if (cfg.cache) system.cache_control = { type: "ephemeral" };
  const body: AIRequest = {
    model: choice.model,
    max_tokens: cfg.maxTokens,
    system: [system],
    messages: [{ role: "user", content: buildUserContent(p) }],
    output_config: { effort: choice.effort, format: { type: "json_schema", schema: MODEL_SCHEMAS[p.fn] } },
  };
  if (SERVER_FALLBACK_MODELS.has(choice.model)) {
    body.betas = [FALLBACK_BETA];
    body.fallbacks = "default";
  }
  return body;
}

/** La deuxième lecture d'une même photo : ligne par ligne, d'où une autre consigne et une autre forme de réponse. */
export const buildRecopy = (first: AIRequest): AIRequest => ({
  ...first,
  system: [{ type: "text", text: RECOPIE, cache_control: { type: "ephemeral" } }],
  output_config: { ...first.output_config, format: { type: "json_schema", schema: TABLE_SCHEMA } },
});

/** JSON de la réponse : tous les blocs de texte, sinon ceux qui suivent le dernier changement de modèle. */
export function parseModelJson(content: ReadonlyArray<{ type: string; text?: string }>): unknown {
  const texts = (blocks: ReadonlyArray<{ type: string; text?: string }>) =>
    blocks.filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text).join("");
  const attempt = (s: string): unknown => {
    if (!s.trim()) return undefined;
    try {
      return JSON.parse(s);
    } catch {
      return undefined;
    }
  };
  const all = attempt(texts(content));
  if (all !== undefined) return all;
  let last = -1;
  content.forEach((b, i) => {
    if (b.type === "fallback") last = i;
  });
  return last >= 0 ? attempt(texts(content.slice(last + 1))) : undefined;
}

/** `why` : ce qui cloche dans une réponse qu'on peut redemander une fois (jamais un mot de la demande ni de la réponse). */
type Outcome = { ok: true; result: Record<string, unknown> } | { ok: false; code: ErrorCode; message?: string; why?: string };

const dangerResult = (kind: Exclude<Alert, "aucune">): Outcome => ({ ok: true, result: { danger: true, kind } });

/** Interprète la réponse du modèle : raison d'arrêt, JSON, schéma, puis nettoyage propre à chaque fonction. */
export function interpretMessage(p: ParsedInput, msg: AIMessage, now: number, randomId: () => string, schema = OUTPUT_SCHEMAS[p.fn]): Outcome {
  switch (msg.stop_reason) {
    case "end_turn":
      break;
    case "refusal":
      return { ok: false, code: "refused" };
    case "max_tokens":
      return {
        ok: false,
        code: "upstream",
        message: p.fn === "import" ? "Le programme est trop long pour l'IA en une fois : importe-le en plusieurs parties." : undefined,
      };
    default:
      return { ok: false, code: "upstream", why: `arrêt ${String(msg.stop_reason).slice(0, 40)}` };
  }
  const data = parseModelJson(msg.content ?? []);
  if (data === undefined) return { ok: false, code: "upstream", why: `réponse illisible (${(msg.content ?? []).map((b) => b.type).join(", ").slice(0, 80) || "vide"})` };
  const off = validate(schema, data);
  if (off !== null) return { ok: false, code: "upstream", why: `hors schéma ${off.slice(0, 100)}` };
  const d = data as Record<string, unknown>;
  switch (p.fn) {
    case "dictee":
      return finishDictee(d, p.value.ctx.level);
    case "question":
      return finishQuestion(d, p.value.ctx.coachFirstName);
    case "brouillon":
      return finishText(d, 1200, true);
    case "resume_bilan":
      return finishText(d, 1500, false);
    case "import":
      return { ok: true, result: normalizeImport(d as unknown as RawImport, p.value, now, randomId) };
    case "repas":
      return { ok: true, result: normalizeMeal(d as unknown as RawMeal, !!p.value.data) };
    case "regard":
      return { ok: true, result: d };
  }
}

/* ─────────── Repas ─────────── */

interface RawPer100 {
  name: string;
  g: number;
  kcal100: number;
  protein100: number;
  carbs100: number;
  fat100: number;
}
export interface RawMeal {
  look: string;
  kind: "repas" | "etiquette" | "rien";
  label: string;
  foods: (RawPer100 & { group: FoodGroup })[];
  sure: "haute" | "moyenne" | "basse";
  ask: { question: string; options: (RawPer100 & { label: string })[] };
}
/** Un aliment rendu à l'app : ce que ces grammes apportent. */
export interface FoodOut {
  name: string;
  g: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  group?: FoodGroup;
}

const tenth = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Grammes × valeurs pour 100 g, dans des bornes physiques. Une énergie que les nutriments ne peuvent pas donner est recalculée
 * (4 kcal par gramme de protéines et de glucides, 9 de lipides) ; l'alcool et les fibres restent possibles. null : rien à compter.
 */
export function foodOf(f: RawPer100): FoodOut | null {
  const name = line(f.name, 60), g = Math.round(clamp(f.g, 0, 3000));
  if (!name || g < 1) return null;
  let p = clamp(f.protein100, 0, 100), c = clamp(f.carbs100, 0, 100), l = clamp(f.fat100, 0, 100);
  const sum = p + c + l;
  if (sum > 101) { p = (p * 100) / sum; c = (c * 100) / sum; l = (l * 100) / sum; }
  const from = 4 * p + 4 * c + 9 * l;
  let k = clamp(f.kcal100, 0, 900);
  const alcohol = /\b(?:vin|biere|alcool|rhum|vodka|whisky|cocktail|champagne|cidre|liqueur|pastis|kir|punch|aperol|spritz|prosecco|gin|mojito)\b/.test(normalize(name));
  if (k < from * 0.75 - 10 || (!alcohol && k > from * 1.25 + 25)) k = from;
  const x = g / 100;
  return { name: name.charAt(0).toUpperCase() + name.slice(1), g, kcal: Math.round(k * x), protein: tenth(p * x), carbs: tenth(c * x), fat: tenth(l * x) };
}

/** Repas rendu à l'app : aliments bornés, libellé propre, au plus une question dont chaque réponse dit ce qu'elle ajoute. */
export function normalizeMeal(raw: RawMeal, photo: boolean): Record<string, unknown> {
  const clean = (s: string, max: number) => { const t = line(s, max); return checkVocabulary(t).ok ? t : ""; };
  const foods: FoodOut[] = [];
  for (const f of raw.foods.slice(0, 12)) {
    const o = checkVocabulary(line(f.name, 60)).ok ? foodOf(f) : null;
    if (o) foods.push({ ...o, group: f.group });
  }
  if (raw.kind === "rien" || !foods.length) return { kind: "rien", label: "", foods: [], sure: "basse" };
  const label = clean(raw.label, 70) || foods.slice(0, 3).map((f, i) => (i ? f.name.toLowerCase() : f.name)).join(", ");
  const out: Record<string, unknown> = { kind: raw.kind === "etiquette" && photo ? "etiquette" : "repas", label: label.charAt(0).toUpperCase() + label.slice(1), foods, sure: raw.sure };
  const question = clean(raw.ask.question, 90);
  const options = raw.ask.options.slice(0, 3).flatMap((o) => {
    const l = clean(o.label, 40);
    if (!l) return [];
    const add = o.name.trim() ? foodOf(o) : null;
    return [add ? { label: l, add } : { label: l }];
  });
  // Une question ne sert que si une réponse au moins change le total.
  if (question && options.length > 1 && options.some((o) => "add" in o && o.add)) out.ask = { question: /\?\s*$/.test(question) ? question : `${question} ?`, options };
  return out;
}

/* ─────────── Dictée ─────────── */

const ACTION_TEXT_MAX: Record<string, number> = { itemId: 60, exercise: 80, note: 500, label: 120, id: 60, text: 1000 };

function cleanAction(a: Record<string, unknown>, level: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a)) {
    if (typeof v === "string") {
      const max = ACTION_TEXT_MAX[k];
      out[k] = k === "type" || k === "feel" ? v : k === "note" || k === "text" ? para(v, max ?? 200) : line(v, max ?? 200);
    } else if (k === "pain" && v && typeof v === "object") {
      const pain = v as { zone: string; score: number };
      out.pain = { zone: line(pain.zone, 30), score: pain.score };
    } else out[k] = v;
  }
  if (out.type === "repas" && level === "essentiel") {
    delete out.kcal;
    delete out.protein;
  }
  return out;
}

function finishDictee(d: Record<string, unknown>, level: string): Outcome {
  const alerte = d.alerte as Alert;
  if (alerte !== "aucune") return dangerResult(alerte);
  const actions = (d.actions as Record<string, unknown>[]).slice(0, 30).map((a) => cleanAction(a, level));
  let reply = line(d.reply, 300);
  if (!reply || !checkVocabulary(reply).ok || claimsCoach(reply) || claimsSaved(reply)) {
    reply = actions.length ? "Voici ce que j'ai compris." : "Je n'ai rien reconnu. Tu peux le saisir à la main.";
  }
  return { ok: true, result: { actions, reply } };
}

/** La dictée n'enregistre rien : l'élève relit l'aperçu, puis note. Une réponse qui dit « c'est noté » ment. */
export function claimsSaved(text: string): boolean {
  // normalize() : minuscules, sans accents, ponctuation et apostrophes changées en espaces (« c'est noté » → « c est note »).
  return /\b(?:c est|j ai|tout est|bien) (?:bien |tout )?(?:note|notee|notes|notees|enregistre|enregistree|enregistres|enregistrees|sauvegarde|sauvegardee)\b/.test(normalize(text));
}

/* ─────────── Question ─────────── */

function claimsCoach(text: string): boolean {
  return /\bje suis (?:ton|ta|votre) (?:coach|coache|entraineur|entraineuse)\b/.test(normalize(text));
}

/** Coupe au-delà de `max` mots, à la fin d'une phrase si possible. */
export function limitWords(text: string, max: number): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= max) return text;
  const cut = words.slice(0, max).join(" ");
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), cut.lastIndexOf("."), cut.lastIndexOf("!"), cut.lastIndexOf("?"));
  return end > cut.length * 0.5 ? cut.slice(0, end + 1).trim() : `${cut.replace(/[\s,;:]+$/, "")}…`;
}

function finishQuestion(d: Record<string, unknown>, coach: string): Outcome {
  const alerte = d.alerte as Alert;
  if (alerte !== "aucune") return dangerResult(alerte);
  let reply = para(d.reply, 1500);
  let toCoach = d.toCoach === true;
  if (!reply || !checkVocabulary(reply).ok || claimsCoach(reply)) {
    reply = `Je préfère que ${coach || "ton coach"} te réponde directement : transmets-lui ta question, tu auras sa réponse dans « Messages ».`;
    toCoach = true;
  }
  return { ok: true, result: { reply: limitWords(reply, 90), toCoach } };
}

/* ─────────── Brouillon, résumé ─────────── */

/** Un emoji affiché comme tel : drapeau, touche, pictogramme (teinte de peau et séquences ZWJ comprises). « © » ou « ❤ » en texte ne comptent pas. */
const EMOJI =
  /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)(?:\p{Emoji_Modifier}|\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)/gu;

/** Garde au plus `max` emoji (les premiers). */
export function limitEmojis(text: string, max: number): string {
  let n = 0;
  return text
    .replace(EMOJI, (m) => (++n <= max ? m : ""))
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function finishText(d: Record<string, unknown>, max: number, draft: boolean): Outcome {
  let text = para(d.text, max);
  if (draft) {
    text = text.replace(/^["«“\s]+|["»”\s]+$/g, "").trim();
    text = limitWords(limitEmojis(text, 1), 90);
  }
  if (!text || !checkVocabulary(text).ok || claimsCoach(text)) return { ok: false, code: "upstream", why: "texte vide ou refusé" };
  return { ok: true, result: { text } };
}

/* ─────────── Import ─────────── */

interface RawItem {
  name: string;
  sourceText: string;
  sets?: number;
  reps?: { min: number; max: number };
  sec?: number;
  m?: number;
  kg?: number;
  pct?: number;
  rir?: number;
  rpe?: number;
  tempo?: string;
  restSec?: number;
  note?: string;
}
interface RawBlock {
  type: (typeof BLOCK_TYPES)[number];
  rounds?: number;
  minutes?: number;
  restSec?: number;
  text?: string;
  sourceText?: string;
  items: RawItem[];
}
interface RawSession {
  name: string;
  focus?: string;
  minutes?: number;
  notes?: string;
  blocks: RawBlock[];
}
export interface RawImport {
  lines: string[];
  program: {
    name: string;
    goal: string;
    level: string;
    schedule: { mode: "fixe" | "souple"; days: number[]; perWeek: number };
    weeks?: number;
    notes?: string;
    /** Ce que le coach a écrit pour lui seul (doutes, ratures, remarques sur l'élève) : jamais montré à l'élève. */
    coachNotes?: string;
    sessions: RawSession[];
  };
  unmapped: string[];
}

/** Nombre dans [min, max] (entier si demandé), sinon undefined : rien n'est inventé ni ramené dans les bornes. */
function inRange(v: unknown, min: number, max: number, int = false): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  const n = int ? Math.round(v) : Math.round(v * 100) / 100;
  return n >= min && n <= max ? n : undefined;
}

/** Lignes utiles d'un texte : sans lignes vides ni décorations, espaces réduits. */
export function splitLines(text: string): string[] {
  return cleanLines(text.split("\n"));
}
function cleanLines(arr: unknown[]): string[] {
  const out: string[] = [];
  for (const l of arr) {
    if (out.length >= 2000) break;
    const s = line(l, 1000);
    if (s && /[\p{L}\p{N}]/u.test(s)) out.push(s);
  }
  return out;
}

const SEP = (s: string) => normalize(s);
/** Les mots de `want` apparaissent tous dans `words`, dans le même ordre (d'autres mots peuvent s'intercaler). */
const inOrder = (want: string[], words: string[]): boolean => {
  let i = 0;
  for (const w of words) if (i < want.length && w === want[i]) i++;
  return want.length > 0 && i === want.length;
};

/** Jours de la semaine comme un planning les écrit (en-tête de tableau) : repris quand le rythme fixe est compris. */
const WEEK_WORDS = [
  "lundi mardi mercredi jeudi vendredi samedi dimanche",
  "lun mar mer jeu ven sam dim",
  "l m m j v s d",
  "monday tuesday wednesday thursday friday saturday sunday",
  "mon tue wed thu fri sat sun",
].join("\n");

/** Durée d'une séance comme un document l'écrit : « 50 min », « 50 minutes », « 1h15 », « 1 h 15 ». */
function durationWords(m: number): string {
  const h = Math.floor(m / 60), r = m % 60;
  const hours = !h ? "" : r ? `${h}h${String(r).padStart(2, "0")} ${r}` : `${h}h heure heures`;
  return `${m} min minutes mn ${hours}`;
}

function setIf<T extends object, K extends keyof T>(o: T, k: K, v: T[K] | undefined | "") {
  if (v !== undefined && v !== "") o[k] = v;
}

/** Programme v4 propre à partir de la sortie du modèle, lignes d'origine, lignes non placées (rien de perdu). */
export function normalizeImport(raw: RawImport, input: ImportInput, now: number, randomId: () => string) {
  const srcLines = input.kind === "texte" ? splitLines(input.data) : cleanLines(raw.lines);
  const p = raw.program;
  const pid = `prg-imp-${randomId()}`;
  // deno-lint-ignore no-explicit-any
  const sessions: any[] = [];
  for (const s of p.sessions.slice(0, 40)) {
    const sid = `${pid}-s${sessions.length + 1}`;
    // deno-lint-ignore no-explicit-any
    const blocks: any[] = [];
    for (const b of s.blocks.slice(0, 60)) {
      const bid = `${sid}-b${blocks.length + 1}`;
      // deno-lint-ignore no-explicit-any
      const items: any[] = [];
      for (const it of b.items.slice(0, 60)) {
        const name = line(it.name, 120) || line(it.sourceText, 120);
        if (!name) continue;
        // deno-lint-ignore no-explicit-any
        const item: any = { id: `${bid}-i${items.length + 1}`, name };
        setIf(item, "sets", inRange(it.sets, 1, 50, true));
        if (it.reps) {
          const a = inRange(it.reps.min, 1, 1000, true), z = inRange(it.reps.max, 1, 1000, true);
          if (a !== undefined || z !== undefined) {
            const lo = a ?? (z as number), hi = z ?? lo;
            item.reps = lo <= hi ? [lo, hi] : [hi, lo];
          }
        }
        setIf(item, "sec", inRange(it.sec, 1, 36000, true));
        setIf(item, "m", inRange(it.m, 1, 100000));
        setIf(item, "kg", inRange(it.kg, 0, 1000));
        setIf(item, "pct", inRange(it.pct, 1, 150));
        setIf(item, "rir", inRange(it.rir, 0, 10));
        setIf(item, "rpe", inRange(it.rpe, 1, 10));
        setIf(item, "tempo", line(it.tempo, 16));
        setIf(item, "restSec", inRange(it.restSec, 0, 3600, true));
        setIf(item, "note", para(it.note, 500));
        setIf(item, "sourceText", para(it.sourceText, 1000));
        items.push(item);
      }
      const text = para(b.text, 4000);
      if (!items.length && !text) continue;
      // deno-lint-ignore no-explicit-any
      const block: any = { id: bid, type: (BLOCK_TYPES as readonly string[]).includes(b.type) ? b.type : "texte", items };
      setIf(block, "rounds", inRange(b.rounds, 1, 100, true));
      setIf(block, "minutes", inRange(b.minutes, 0.5, 600));
      setIf(block, "restSec", inRange(b.restSec, 0, 3600, true));
      setIf(block, "text", text);
      setIf(block, "sourceText", para(b.sourceText, 4000));
      blocks.push(block);
    }
    if (!blocks.length) continue;
    const n = sessions.length;
    // deno-lint-ignore no-explicit-any
    const session: any = { id: sid, name: line(s.name, 80) || `Séance ${n < 26 ? String.fromCharCode(65 + n) : n + 1}`, blocks };
    setIf(session, "focus", line(s.focus, 80));
    setIf(session, "minutes", inRange(s.minutes, 1, 600, true));
    setIf(session, "notes", para(s.notes, 2000));
    sessions.push(session);
  }
  if (!sessions.length && srcLines.length) {
    const sid = `${pid}-s1`;
    sessions.push({ id: sid, name: "Séance A", blocks: [{ id: `${sid}-b1`, type: "texte", items: [], text: srcLines.join("\n").slice(0, 4000) }] });
  }
  const days = [...new Set(p.schedule.days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b);
  const perWeek = inRange(p.schedule.perWeek, 1, 7, true) ?? Math.min(7, Math.max(1, sessions.length || 3));
  const schedule = p.schedule.mode === "fixe" && days.length ? { mode: "fixe", days } : { mode: "souple", perWeek };
  const name = line(p.name, 120) || line(input.name, 120) || "Programme importé";
  // deno-lint-ignore no-explicit-any
  const program: any = {
    id: pid,
    name,
    goal: p.goal,
    level: p.level,
    schedule,
    sessions,
    version: 1,
    updatedAt: now,
    source: { kind: "import", title: line(input.name, 200) || name, lines: srcLines },
  };
  setIf(program, "weeks", inRange(p.weeks, 1, 104, true));
  setIf(program, "notes", para(p.notes, 4000));
  setIf(program, "coachNotes", para(p.coachNotes, 4000));

  // Rien de perdu : toute ligne d'origine absente du résultat rejoint « unmapped ».
  const unmapped: string[] = [];
  const seen = new Set<string>();
  for (const u of cleanLines(raw.unmapped)) {
    const k = SEP(u);
    if (!seen.has(k)) {
      seen.add(k);
      unmapped.push(u);
    }
  }
  const pieces: string[] = [program.name, program.notes ?? "", program.coachNotes ?? ""];
  // Ce qui est repris en champ (durée, planning, nombre de semaines) compte comme repris.
  if (program.weeks) pieces.push(`${program.weeks} semaines`);
  if (schedule.mode === "fixe") pieces.push(WEEK_WORDS);
  for (const s of sessions) {
    pieces.push(s.name, s.focus ?? "", s.notes ?? "");
    if (s.minutes) pieces.push(durationWords(s.minutes));
    for (const b of s.blocks) {
      pieces.push(b.text ?? "", b.sourceText ?? "");
      for (const it of b.items) pieces.push(it.sourceText ?? "", it.name, it.note ?? "");
    }
  }
  pieces.push(...unmapped);
  const hay = ` ${SEP(pieces.join("\n"))} `;
  const tokens = new Set(hay.split(" "));
  const title = SEP(program.name);
  for (const l of srcLines) {
    const n = SEP(l);
    if (!n || hay.includes(` ${n} `)) continue;
    const toks = n.split(" ").filter((t) => t.length >= 2);
    if (toks.length && toks.filter((t) => tokens.has(t)).length / toks.length >= 0.8) continue;
    // Ligne de titre : le nom du programme en entier, plus 4 mots inconnus au plus (« Programme d'entraînement de Karim — « … » »).
    if (title.includes(" ") && ` ${n} `.includes(` ${title} `)) {
      const rest = ` ${n} `.replace(` ${title} `, " ").split(" ").filter((t) => (t.length >= 2 || /^\d$/.test(t)) && !tokens.has(t));
      if (rest.length <= 4) continue;
    }
    // Titre nettoyé (prénom, signe ou remarque retirés : « PROG FORCE – KARIM – BLOC 3 » → « Force – bloc 3 ») : chaque
    // mot du nom est dans la ligne, dans le même ordre, et il reste 4 mots inconnus au plus.
    if (title.includes(" ") && inOrder(title.split(" "), n.split(" "))) {
      const rest = n.split(" ").filter((t) => (t.length >= 2 || /^\d$/.test(t)) && !tokens.has(t));
      if (rest.length <= 4) continue;
    }
    if (!seen.has(n)) {
      seen.add(n);
      unmapped.push(l);
    }
  }
  return { program, lines: srcLines, unmapped: unmapped.slice(0, 2000) };
}

/* ═══════════════════════ Gestionnaire HTTP ═══════════════════════ */

export interface ServeInfo {
  remoteAddr?: { hostname?: string };
}
export type LogCode = "ok" | "danger" | "forbidden_origin" | "budget" | ErrorCode;
export interface LogEntry {
  fn: Fn | "produit" | "-";
  ms: number;
  code: LogCode;
  /** Coût estimé de cet appel, en dollars (absent si nul). */
  usd?: number;
  /** Dépense du mois lue avant l'appel (null : compteur injoignable ; absent : pas de compteur). */
  spent?: number | null;
  /** Erreur de l'API du modèle (statut, type, message tronqué), ou ce qui clochait dans sa première réponse ; jamais le contenu de la demande. */
  detail?: string;
}
export interface HandlerDeps {
  getEnv(name: string): string | undefined;
  makeClient(apiKey: string): AIClient;
  /** Code d'erreur d'une exception du SDK (index.ts fournit la version typée). */
  classifyError?(err: unknown): ErrorCode;
  now?(): number;
  log?(entry: LogEntry): void;
  models?: Partial<Record<Fn, ModelChoice>>;
  limits?: Partial<RateLimits>;
  randomId?(): string;
  timeouts?: Partial<Record<Fn | "other", number>>;
  /** Compteur de dépense du mois (index.ts : en base). Absent ou null : pas de plafond appliqué. */
  budget?: Budget | null;
  /** Vers la base publique des produits (codes-barres). Absent : celui de la plateforme. */
  fetchProduct?: typeof fetch;
}

/** Résumé d'une erreur de l'API pour le journal : statut, type, message tronqué ; longues suites base64 masquées. */
export function errorDetail(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const e = err as { status?: unknown; error?: { error?: { type?: unknown } }; message?: unknown; name?: unknown };
  const status = typeof e.status === "number" ? String(e.status) : "";
  const apiType = e.error && typeof e.error === "object" && e.error.error && typeof e.error.error.type === "string" ? e.error.error.type : "";
  const type = apiType || (typeof e.name === "string" ? e.name : "");
  const msg = typeof e.message === "string" ? e.message.replace(/[A-Za-z0-9+/=_-]{40,}/g, "…").replace(/\s+/g, " ").trim().slice(0, 300) : "";
  const s = [status, type, msg].filter(Boolean).join(" ");
  return s || undefined;
}

/** Classement d'une erreur par son statut HTTP (sans le SDK). */
export function classifyByStatus(err: unknown): ErrorCode {
  const s = err && typeof err === "object" && "status" in err ? (err as { status: unknown }).status : undefined;
  if (s === 401 || s === 402 || s === 403 || s === 404) return "not_configured";
  if (s === 429) return "rate_limited";
  if (s === 413) return "too_large";
  return "upstream";
}

function killSwitch(v: string | undefined): boolean {
  return /^(?:1|true|yes|oui|on)$/i.test((v ?? "").trim());
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function defaultRandomId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 10);
}

/** Crée le gestionnaire `Deno.serve`. Ne lève jamais : toute erreur devient une réponse JSON typée. */
export function createHandler(deps: HandlerDeps): (req: Request, info?: ServeInfo) => Promise<Response> {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((e: LogEntry) => console.log(JSON.stringify(e)));
  const classify = deps.classifyError ?? classifyByStatus;
  const models: Record<Fn, ModelChoice> = { ...MODELS, ...deps.models };
  const lim: RateLimits = { ...DEFAULT_LIMITS, ...deps.limits };
  const randomId = deps.randomId ?? defaultRandomId;
  const perIp = slidingWindow(lim.perIp, lim.perIpWindowMs, lim.maxKeys);
  const imports = slidingWindow(lim.importPerIp, lim.importWindowMs, lim.maxKeys);
  const meals = slidingWindow(lim.mealPerIp, lim.mealWindowMs, lim.maxKeys);
  const looks = slidingWindow(lim.lookPerIp, lim.lookWindowMs, lim.maxKeys);
  const global = slidingWindow(lim.global, lim.globalWindowMs, 1);
  const products = createProducts({ fetch: deps.fetchProduct, now });
  let client: AIClient | null = null;
  let clientKey = "";

  return async function handle(req: Request, info?: ServeInfo): Promise<Response> {
    const t0 = now();
    let fn: Fn | "produit" | "-" = "-";
    let usd = 0;
    let spent: number | null | undefined;
    let detail: string | undefined;
    const origin = req.headers.get("origin");
    const done = (res: Response, code: LogCode): Response => {
      try {
        const entry: LogEntry = { fn, ms: Math.max(0, Math.round(now() - t0)), code };
        if (usd > 0) entry.usd = usd;
        if (spent !== undefined) entry.spent = spent;
        if (detail) entry.detail = detail;
        log(entry);
      } catch {
        /* journal indisponible : sans effet sur la réponse */
      }
      return res;
    };
    if (!originAllowed(origin)) {
      return done(json(403, { ok: false, error: { code: "bad_request", message: "Origine non autorisée." } }, null), "forbidden_origin");
    }
    if (req.method === "OPTIONS") {
      const h = baseHeaders(origin);
      h.set("access-control-allow-methods", "POST, OPTIONS");
      h.set("access-control-allow-headers", "content-type");
      h.set("access-control-max-age", "600");
      h.delete("content-type");
      return new Response(null, { status: 204, headers: h });
    }
    const fail = (code: ErrorCode, message?: string, extra?: Record<string, string>): Response =>
      done(json(STATUS[code], { ok: false, error: { code, message: message || MESSAGES[code] } }, origin, extra), code);

    try {
      if (req.method !== "POST") return fail("bad_request", "Méthode non autorisée.", { allow: "POST, OPTIONS" });
      const key = killSwitch(deps.getEnv("COACHPRO_AI_OFF")) ? "" : (deps.getEnv("COACHPRO_ANTHROPIC_KEY") ?? "").trim();

      const body = await readBody(req, MAX_BODY);
      if (!body.ok) return fail(body.code, body.code === "too_large" ? "Ce fichier est trop lourd pour l'IA (8 Mo au plus)." : "Demande illisible.");
      let msg: unknown;
      try {
        msg = JSON.parse(body.text);
      } catch {
        return fail("bad_request", "Demande illisible.");
      }
      if (!isObj(msg)) return fail("bad_request", "Demande illisible.");
      if (msg.v !== 1) return fail("bad_request", "Version de l'app incompatible : recharge la page.");
      if (msg.fn !== "produit" && !isFn(msg.fn)) return fail("bad_request", "Fonction inconnue.");
      fn = msg.fn;

      const ip = clientIp(req, info);
      const t = now(), light = fn === "regard" || fn === "produit";
      const wait = light ? looks.wait(ip, t) : Math.max(perIp.wait(ip, t), fn === "import" ? imports.wait(ip, t) : fn === "repas" ? meals.wait(ip, t) : 0, global.wait("*", t));
      if (wait > 0) {
        const min = Math.max(1, Math.ceil(wait / 60_000));
        return fail("rate_limited", `Beaucoup de demandes d'un coup. Réessaie dans ${min} min.`, { "retry-after": String(Math.ceil(wait / 1000)) });
      }
      // Un code-barres : la base publique des produits, sans IA ni dépense. Il marche même quand l'IA est coupée.
      if (fn === "produit") {
        looks.take(ip, t);
        const got = await products.find(isObj(msg.input) ? msg.input.code : undefined, req.signal);
        if (got === "bad") return fail("bad_request", "Code-barres illisible.");
        return got === "down" ? fail("upstream", PRODUCT_DOWN) : done(json(200, { ok: true, result: got }, origin), "ok");
      }
      if (!key) return fail("not_configured");
      if (light) looks.take(ip, t);
      else {
        perIp.take(ip, t);
        global.take("*", t);
      }

      const parsed = parseInput(fn, msg.input);
      if (!parsed.ok) return fail(parsed.code, parsed.message);
      const danger = detectDangerIn(freeTexts(fn, parsed.input.value));
      if (danger) return done(json(200, { ok: true, result: { danger: true, kind: danger.kind } }, origin), "danger");
      // Plafond de dépense du mois : lu avant chaque appel au modèle (compteur injoignable : l'appel passe).
      const cap = monthlyCap(deps.getEnv("COACHPRO_AI_MONTHLY_USD"));
      if (deps.budget) spent = await deps.budget.used();
      if (cap <= 0 || (spent != null && spent >= cap)) {
        return done(json(STATUS.not_configured, { ok: false, error: { code: "not_configured", message: BUDGET_MESSAGE } }, origin), "budget");
      }
      // Le quota d'imports ne compte que les imports envoyés au modèle (un mauvais fichier ne le consomme pas).
      if (fn === "import") imports.take(ip, t);
      if (fn === "repas") meals.take(ip, t);

      if (!client || clientKey !== key) {
        client = deps.makeClient(key);
        clientKey = key;
      }
      const request = buildRequest(parsed.input, models[fn]);
      const cfg = FN_CONFIG[fn];
      const timeoutMs = deps.timeouts?.[fn] ?? cfg.timeoutMs;
      const ctl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, timeoutMs);
      const onClientGone = () => ctl.abort();
      req.signal?.addEventListener("abort", onClientGone, { once: true });
      /** Compte une dépense dans le compteur du mois (sans effet sur la réponse si le compteur ne répond pas). */
      const charge = async (amount: number) => {
        if (!(amount > 0)) return;
        usd = Math.round((usd + amount) * 1e6) / 1e6;
        if (deps.budget) await deps.budget.add(amount);
      };
      const began = now();
      let out: Outcome;
      try {
        if (parsed.input.fn === "regard") {
          // Deux lectures indépendantes en même temps : par champs, et ligne par ligne (label.ts juge).
          const api = client;
          let last: Outcome | null = null;
          const look = async (one: AIRequest, schema?: typeof TABLE_SCHEMA): Promise<Record<string, unknown> | null> => {
            try {
              const message = await api.beta.messages.create(one, { signal: ctl.signal, timeout: timeoutMs, maxRetries: 1 });
              await charge(costUsd(message.model ?? one.model, message.usage));
              const read = interpretMessage(parsed.input, message, now(), randomId, schema);
              if (read.ok) return read.result;
              last = read;
            } catch (err) {
              if (timedOut || ctl.signal.aborted) await charge(abortedCostUsd(one.model, one.max_tokens / 4));
              last = { ok: false, code: timedOut ? "upstream" : classify(err), message: timedOut ? SLOW : undefined, why: errorDetail(err) };
            }
            return null;
          };
          const seen: (RawLook | null)[] = [null, null];
          const reads = [
            look(request).then((d) => { seen[0] = d as RawLook | null; }),
            look(buildRecopy(request), TABLE_SCHEMA).then((d) => { seen[1] = d && fromTable(d as unknown as RawTable); }),
          ];
          await Promise.race(reads);
          let late: ReturnType<typeof setTimeout> | undefined;
          if (seen.some(Boolean)) late = setTimeout(() => ctl.abort(), deps.timeouts?.other ?? OTHER_LOOK_MS);
          await Promise.all(reads);
          clearTimeout(late);
          const failed = last as Outcome | null;
          if (seen.every((x) => !x)) {
            if (failed && !failed.ok) detail = failed.why;
            return failed && !failed.ok ? fail(failed.code, failed.message) : fail("upstream");
          }
          const verdict = judge(seen);
          detail = `${verdict.kind}${"sure" in verdict ? (verdict.sure ? " sûre" : " à vérifier") : ""}${seen.every(Boolean) ? "" : " (une lecture)"}`;
          return done(json(200, { ok: true, result: verdict }, origin), "ok");
        }
        for (let turn = 1; ; turn++) {
          let message: AIMessage;
          try {
            const options: AIRequestOptions = { signal: ctl.signal, timeout: timeoutMs, maxRetries: 1 };
            message = cfg.stream ? await client.beta.messages.stream(request, options).finalMessage() : await client.beta.messages.create(request, options);
          } catch (err) {
            // Coupé en route (délai dépassé, appli fermée) : les jetons déjà produits sont facturés, on les estime.
            if (timedOut || ctl.signal.aborted) await charge(abortedCostUsd(request.model, request.max_tokens));
            detail = errorDetail(err);
            if (timedOut) return fail("upstream", fn === "import" ? SLOW_IMPORT : SLOW);
            return fail(classify(err));
          }
          const late = timedOut;
          await charge(costUsd(message.model ?? request.model, message.usage));
          if (late) return fail("upstream", fn === "import" ? SLOW_IMPORT : SLOW);
          out = interpretMessage(parsed.input, message, now(), randomId);
          if (out.ok || !out.why) break;
          detail = out.why;
          if (turn > 1 || fn === "import" || ctl.signal.aborted || timeoutMs - (now() - began) < SECOND_TRY_MS) break;
        }
      } finally {
        clearTimeout(timer);
        req.signal?.removeEventListener("abort", onClientGone);
      }
      if (!out.ok) return fail(out.code, out.message);
      return done(json(200, { ok: true, result: out.result }, origin), out.result.danger ? "danger" : "ok");
    } catch {
      return fail("upstream");
    }
  };
}
