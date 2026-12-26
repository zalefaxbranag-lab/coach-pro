// @ts-check
/**
 * Client IA du navigateur : un seul point d'entrée, `callAI`, qui ne rejette jamais.
 * Le relais (relay/coachpro-ai) fixe le modèle, les consignes, les schémas et les limites : l'app n'envoie que des données.
 * Un signal grave est détecté ici AVANT tout réseau (même contrôle que le relais) : `{ ok:true, result:{ danger:true, kind } }`.
 * Des mots qui disent des violences restent sur le téléphone : refus ici aussi, sans réseau (`KEPT_MESSAGE`).
 * Rien n'est stocké ni journalisé (ni question, ni réponse).
 */
import { RELAY_URL, FLAGS } from "../config.js";
import { detectDangerIn, freeTexts } from "./safety.js";
import { violenceRead } from "./violence-read.js";

/** @typedef {import("./safety.js").DangerKind} DangerKind */
/** @typedef {'import'|'dictee'|'question'|'brouillon'|'resume_bilan'|'repas'} AIFn */
/**
 * `offline` : le relais n'a pas pu être joint (réseau). Message « Pas de connexion » seulement si le navigateur se dit
 * hors ligne ; sinon le téléphone est en ligne et seul le relais manque : `UNREACHABLE_MESSAGE`.
 * @typedef {'offline'|'not_configured'|'rate_limited'|'too_large'|'refused'|'upstream'|'bad_request'} AIErrorCode
 */
/** @typedef {{ code:AIErrorCode, message:string, aborted?:true }} AIError */
/**
 * Résultat d'un appel : `{ ok:true, result }` ou `{ ok:false, error }` (un seul type objet, lisible sans narrowing strict).
 * @typedef {{ ok:boolean, result?:any, error?:AIError }} AIResult
 */
/** @typedef {{ signal?:AbortSignal, timeoutMs?:number }} AIOptions */

/** Fonctions proposées par le relais. */
export const AI_FNS = Object.freeze(/** @type {AIFn[]} */ (["import", "dictee", "question", "brouillon", "resume_bilan", "repas"]));

/** Tailles maximales acceptées par le relais (pour les compteurs de l'interface). Octets : après décodage du base64. */
export const AI_LIMITS = Object.freeze({
  dicteeText: 2000,
  questionText: 1500,
  repasText: 600,
  importText: 40000,
  pdfBytes: 8 * 1024 * 1024,
  imageBytes: 5 * 1024 * 1024,
  repasBytes: 2 * 1024 * 1024,
});

/** Délais par défaut (ms) : l'import d'un document est long, le reste court. */
export const AI_TIMEOUTS = Object.freeze({ import: 150_000, other: 30_000 });

/** Message par défaut de chaque code d'erreur (le relais peut en envoyer un plus précis). */
export const ERROR_MESSAGES = Object.freeze(/** @type {Readonly<Record<AIErrorCode, string>>} */ ({
  offline: "Pas de connexion. L'IA reviendra quand tu seras en ligne.",
  not_configured: "L'assistant IA n'est pas disponible pour le moment.",
  rate_limited: "Beaucoup de demandes d'un coup. Réessaie dans quelques minutes.",
  too_large: "C'est trop long pour l'IA. Raccourcis le texte ou choisis un fichier plus léger.",
  refused: "L'IA n'a pas pu répondre à cette demande. Reformule-la ou fais-le à la main.",
  upstream: "L'IA n'a pas répondu correctement. Réessaie dans un instant.",
  bad_request: "Demande incomplète. Mets l'app à jour ou réessaie.",
}));
/** Délai dépassé (code `upstream`). */
export const SLOW_MESSAGE = "L'IA met trop de temps à répondre. Réessaie dans un instant.";
/** Délai dépassé pendant un import (document long) : même texte que le relais. */
export const SLOW_IMPORT_MESSAGE = "L'IA met trop de temps à lire ce document. Réessaie, ou importe-le en plusieurs parties.";
/** Relais injoignable alors que le téléphone est en ligne (code `offline`) : pas de « Pas de connexion » mensonger. */
export const UNREACHABLE_MESSAGE = "L'IA n'est pas joignable pour l'instant.";
/** Quelqu'un fait du mal à l'élève : ces mots ne partent pas à l'IA (code `refused`). */
export const KEPT_MESSAGE = "Ces mots restent sur ce téléphone : l'IA ne les reçoit pas.";
/** Annulation par l'utilisateur (code `upstream`, `aborted:true`) : rien à afficher. */
export const ABORT_MESSAGE = "Demande annulée.";

const CODES = /** @type {AIErrorCode[]} */ (Object.keys(ERROR_MESSAGES));
const KINDS = /** @type {DangerKind[]} */ (["coeur", "malaise", "respiration", "idees_noires", "autre"]);
/** Durée pendant laquelle un « not_configured » du relais rend l'IA indisponible. */
const OFF_MS = 10 * 60 * 1000;
/** Taille maximale du corps accepté par le relais (caractères). */
const MAX_BODY = 11_400_000;
let offUntil = 0;

/** @param {unknown} v @returns {v is Record<string, any>} */
const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);

/** Hors ligne selon le navigateur (inconnu : en ligne). */
const isOffline = () => typeof navigator !== "undefined" && !!navigator && navigator.onLine === false;

/**
 * L'IA peut-elle être appelée maintenant ? Faux si `FLAGS.ai` est faux, hors ligne,
 * ou si le relais a répondu « not_configured » il y a moins de 10 minutes.
 * @param {number} [now]
 */
export function aiAvailable(now = Date.now()) {
  if (!FLAGS.ai || isOffline()) return false;
  return !(now < offUntil);
}

/** Oublie un « not_configured » récent (ex. bouton « Réessayer »). */
export function resetAIAvailability() {
  offUntil = 0;
}

/** @param {AIErrorCode} code @param {string} [message] @returns {AIResult} */
const fail = (code, message) => ({ ok: false, error: { code, message: message || ERROR_MESSAGES[code] } });
/** @returns {AIResult} */
const aborted = () => ({ ok: false, error: { code: "upstream", message: ABORT_MESSAGE, aborted: true } });

/** Même nettoyage que le relais avant de compter les caractères. @param {string} v */
const para = v => v.replace(/\r\n?/g, "\n").replace(/[\u2028\u2029]/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "").replace(/\n{3,}/g, "\n\n").trim();
/** « 40 000 » (espace fine insécable, comme le relais). @param {number} n */
const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
/** Taille décodée d'un base64 (préfixe data: et blancs ignorés). @param {string} v */
function base64Bytes(v) {
  let d = v.trim();
  const comma = d.indexOf(",");
  if (d.startsWith("data:") && comma > 0 && comma < 200) d = d.slice(comma + 1);
  d = d.replace(/\s+/g, "");
  const pad = d.endsWith("==") ? 2 : d.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((d.length * 3) / 4) - pad);
}

/**
 * Contrôles de taille avant envoi (mêmes limites et messages que le relais) ; le reste est vérifié par le relais.
 * @param {AIFn} fn @param {unknown} input @returns {AIResult|null}
 */
function precheck(fn, input) {
  if (!isObj(input)) return fail("bad_request", "Données manquantes.");
  const long = (/** @type {number} */ max) => fail("too_large", `Ce texte est trop long (${fmtInt(max)} caractères au plus).`);
  if (fn === "dictee" || fn === "question") {
    const what = fn === "dictee" ? "Texte" : "Question";
    if (typeof input.text !== "string") return fail("bad_request", what === "Question" ? "Question manquante." : `${what} manquant.`);
    const t = para(input.text);
    if (!t) return fail("bad_request", `${what} vide.`);
    const max = fn === "dictee" ? AI_LIMITS.dicteeText : AI_LIMITS.questionText;
    if (t.length > max) return long(max);
  } else if (fn === "import") {
    const kind = input.kind;
    if (kind !== "pdf" && kind !== "image" && kind !== "texte") return fail("bad_request", "Type de document inconnu.");
    if (typeof input.data !== "string" || (kind !== "texte" && !input.data.trim())) return fail("bad_request", "Document manquant.");
    if (kind === "texte") {
      const t = para(input.data);
      if (!t) return fail("bad_request", "Le texte est vide.");
      if (t.length > AI_LIMITS.importText) return long(AI_LIMITS.importText);
    } else if (kind === "pdf" && base64Bytes(input.data) > AI_LIMITS.pdfBytes) return fail("too_large", "Ce PDF est trop lourd (8 Mo au plus).");
    else if (kind === "image" && base64Bytes(input.data) > AI_LIMITS.imageBytes) return fail("too_large", "Cette image est trop lourde (5 Mo au plus).");
  } else if (fn === "repas") {
    const t = typeof input.text === "string" ? para(input.text) : "";
    if (t.length > AI_LIMITS.repasText) return long(AI_LIMITS.repasText);
    if (typeof input.data !== "string" || !input.data) return t ? null : fail("bad_request", "Photo ou texte manquant.");
    if (base64Bytes(input.data) > AI_LIMITS.repasBytes) return fail("too_large", "Cette photo est trop lourde (2 Mo au plus).");
  }
  return null;
}

/** Code d'erreur d'une réponse HTTP sans corps lisible. @param {number} status @returns {AIErrorCode} */
function codeForStatus(status) {
  if (status === 401 || status === 403 || status === 404 || status === 503) return "not_configured";
  if (status === 413) return "too_large";
  if (status === 429) return "rate_limited";
  if (status === 400) return "bad_request";
  if (status === 422) return "refused";
  return "upstream";
}

/**
 * Résultat du relais vérifié selon la fonction (forme attendue, sinon null).
 * @param {AIFn} fn @param {unknown} r
 */
function checkResult(fn, r) {
  if (!isObj(r)) return null;
  if (r.danger === true) return { danger: true, kind: KINDS.includes(r.kind) ? r.kind : "autre" };
  const strings = (/** @type {unknown} */ v) => (Array.isArray(v) ? v.filter(x => typeof x === "string") : null);
  switch (fn) {
    case "dictee":
      return Array.isArray(r.actions) && typeof r.reply === "string" ? { actions: r.actions, reply: r.reply } : null;
    case "question":
      return typeof r.reply === "string" && r.reply.trim() && typeof r.toCoach === "boolean" ? { reply: r.reply, toCoach: r.toCoach } : null;
    case "brouillon":
    case "resume_bilan":
      return typeof r.text === "string" && r.text.trim() ? { text: r.text } : null;
    case "import": {
      const lines = strings(r.lines), unmapped = strings(r.unmapped);
      return isObj(r.program) && Array.isArray(r.program.sessions) && lines && unmapped ? { program: r.program, lines, unmapped } : null;
    }
    case "repas":
      return checkMeal(r);
    default:
      return null;
  }
}

/** Nombre fini entre 0 et `max`, sinon null. @param {unknown} v @param {number} max */
const within = (v, max) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
/** Un aliment lu par l'IA, ou null. @param {any} f */
function checkFood(f) {
  if (!isObj(f) || typeof f.name !== "string" || !f.name.trim()) return null;
  const g = within(f.g, 5000), kcal = within(f.kcal, 30000), protein = within(f.protein, 5000), carbs = within(f.carbs, 5000), fat = within(f.fat, 5000);
  if (!g || kcal === null || protein === null || carbs === null || fat === null) return null;
  return { name: f.name.trim().slice(0, 60), g, kcal, protein, carbs, fat, ...(typeof f.group === "string" ? { group: f.group } : {}) };
}
/** Un repas lu : aliments complets, au plus une question. « rien » : pas de repas sur la photo. @param {Record<string, any>} r */
function checkMeal(r) {
  if (!["repas", "etiquette", "rien"].includes(r.kind) || !Array.isArray(r.foods)) return null;
  const foods = r.foods.map(checkFood).filter(Boolean);
  if (r.kind === "rien" || !foods.length) return { kind: "rien", label: "", foods: [], sure: "basse" };
  const out = /** @type {any} */ ({ kind: r.kind, label: typeof r.label === "string" ? r.label.trim().slice(0, 80) : "", foods, sure: ["haute", "moyenne", "basse"].includes(r.sure) ? r.sure : "moyenne" });
  if (isObj(r.ask) && typeof r.ask.question === "string" && Array.isArray(r.ask.options)) {
    const options = r.ask.options.filter((/** @type {any} */ o) => isObj(o) && typeof o.label === "string" && o.label.trim())
      .map((/** @type {any} */ o) => { const add = checkFood(o.add); return add ? { label: o.label.trim(), add } : { label: o.label.trim() }; });
    if (options.length > 1) out.ask = { question: r.ask.question.trim(), options };
  }
  return out;
}

/**
 * Appelle une fonction d'IA du relais. Ne rejette jamais.
 * Ordre : fonction connue → signal grave (local, sans réseau) → IA activée → en ligne → tailles → relais.
 * @param {AIFn|string} fn
 * @param {unknown} input
 * @param {AIOptions} [opts]  signal : annulation (résultat `aborted:true`) ; timeoutMs : délai (AI_TIMEOUTS : 150 s pour un import, 30 s sinon)
 * @returns {Promise<AIResult>}
 */
export async function callAI(fn, input, opts = {}) {
  try {
    return await call(fn, input, isObj(opts) ? opts : {});
  } catch {
    return fail("upstream");
  }
}

/** @param {AIFn|string} fn @param {unknown} input @param {AIOptions} opts @returns {Promise<AIResult>} */
async function call(fn, input, opts) {
  if (typeof fn !== "string" || !AI_FNS.includes(/** @type {AIFn} */ (fn))) return fail("bad_request", "Fonction d'IA inconnue.");
  const f = /** @type {AIFn} */ (fn);
  const free = freeTexts(f, input), danger = detectDangerIn(free);
  if (danger) return { ok: true, result: { danger: true, kind: danger.kind } };
  if (f !== "import" && free.some(t => violenceRead(t))) return fail("refused", KEPT_MESSAGE);
  const signal = opts.signal;
  if (signal && signal.aborted) return aborted();
  if (!FLAGS.ai || Date.now() < offUntil) return fail("not_configured");
  if (isOffline()) return fail("offline");
  const bad = precheck(f, input);
  if (bad) return bad;
  let body;
  try {
    body = JSON.stringify({ fn: f, input, v: 1 });
  } catch {
    return fail("bad_request", "Données illisibles.");
  }
  if (body.length > MAX_BODY) return fail("too_large", "Ce fichier est trop lourd pour l'IA (8 Mo au plus).");

  const ms = typeof opts.timeoutMs === "number" && opts.timeoutMs > 0 ? Math.min(opts.timeoutMs, 600_000) : f === "import" ? AI_TIMEOUTS.import : AI_TIMEOUTS.other;
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, ms);
  const onAbort = () => ctl.abort();
  if (signal) signal.addEventListener("abort", onAbort, { once: true });
  /** Échec réseau : annulé, trop long, pas de connexion (navigateur hors ligne) ou relais injoignable. */
  const lost = () => (signal && signal.aborted ? aborted() : timedOut ? fail("upstream", f === "import" ? SLOW_IMPORT_MESSAGE : SLOW_MESSAGE) : fail("offline", isOffline() ? undefined : UNREACHABLE_MESSAGE));
  try {
    /** @type {Response} */
    let res;
    let text = "";
    try {
      res = await fetch(RELAY_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: ctl.signal,
        credentials: "omit",
        cache: "no-store",
      });
      text = await res.text();
    } catch {
      return lost();
    }
    if (signal && signal.aborted) return aborted();
    /** @type {unknown} */
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    if (!isObj(data) || typeof data.ok !== "boolean") {
      // Réponse qui ne vient pas du relais (passerelle, fonction absente) : 401/403/404 = mal déployé ; 503 = passager.
      const slow = res.status === 504 || res.status === 408;
      const code = slow || res.status === 503 ? "upstream" : codeForStatus(res.status);
      if (code === "not_configured") offUntil = Date.now() + OFF_MS;
      return fail(code, slow ? (f === "import" ? SLOW_IMPORT_MESSAGE : SLOW_MESSAGE) : undefined);
    }
    if (data.ok === false) {
      const e = isObj(data.error) ? data.error : {};
      const code = CODES.includes(e.code) && e.code !== "offline" ? /** @type {AIErrorCode} */ (e.code) : codeForStatus(res.status);
      if (code === "not_configured") offUntil = Date.now() + OFF_MS;
      const msg = typeof e.message === "string" ? e.message.replace(/[\u0000-\u001F\u007F]/g, " ").trim() : "";
      return fail(code, msg && msg.length <= 300 ? msg : undefined);
    }
    const result = res.ok ? checkResult(f, data.result) : null;
    return result ? { ok: true, result } : fail("upstream");
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}
