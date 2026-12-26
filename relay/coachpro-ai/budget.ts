/**
 * Plafond mensuel de dépense de l'IA des démos.
 *
 * La clé Anthropic du projet a un plafond de dépense mensuel de compte, partagé avec d'autres apps : sans garde-fou,
 * des démos très utilisées pourraient l'épuiser et couper l'IA ailleurs. Le relais tient donc un compteur en dollars
 * du mois en cours (UTC) et refuse proprement les appels une fois le plafond atteint (le reste de l'app marche).
 *
 * Compteur : schéma privé `coachpro_ai` (voir budget.sql), lu et écrit par la seule fonction
 * `public.coachpro_ai_spend(p_usd)`, réservée au rôle service_role et appelée en REST avec la clé secrète du projet
 * (jamais l'URL directe de la base). Compteur injoignable : l'appel passe quand même (journalisé), pour qu'une
 * panne du compteur ne coupe pas l'IA ; les limites de débit du relais bornent alors la dépense.
 */

/** Plafond par défaut, en dollars par mois. Secret facultatif COACHPRO_AI_MONTHLY_USD pour le changer (0 = IA coupée). */
export const DEFAULT_MONTHLY_USD = 8;

export const BUDGET_MESSAGE = "L'IA de démonstration a atteint sa limite de ce mois-ci. Le reste de l'app fonctionne normalement.";

/** Consommation rapportée par l'API (champ `usage` d'un message). */
export interface Usage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Prix publics en dollars par million de jetons : entrée, sortie, lecture du cache. Écriture du cache = entrée × 1,25 (docs du 26/12/2026). */
const PRICES: Readonly<Record<string, readonly [number, number, number]>> = Object.freeze({
  "claude-opus-5-6": [4, 20, 0.2],
  "claude-opus-5-5": [4, 20, 0.2],
  "claude-opus-5": [5, 25, 0.5],
  "claude-opus-4-8": [5, 25, 0.5],
  "claude-opus-4-7": [5, 25, 0.5],
  "claude-opus-4-6": [5, 25, 0.5],
  "claude-sonnet-5-6": [2, 10, 0.1],
  "claude-sonnet-5-5": [2, 10, 0.1],
  "claude-sonnet-5": [2, 10, 0.2],
  "claude-sonnet-4-6": [3, 15, 0.3],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
  "claude-fable-5-2": [8, 40, 0.2],
});
/** Tarif d'une longue demande (plus de 100 000 jetons d'entrée, cache compris). */
const LONG_PROMPT = 100_000;
const LONG_PRICES: Readonly<Record<string, readonly [number, number, number]>> = Object.freeze({ "claude-haiku-5-5": [0.5, 2.5, 0.05] });
/** Modèle inconnu (repli côté serveur vers un autre modèle) : on compte au prix du plus cher. */
const UNKNOWN_PRICE: readonly [number, number, number] = [8, 40, 0.8];
/** Marge de sécurité sur chaque coût (arrondis, jetons comptés à part). */
const MARGIN = 1.1;

function tokens(x: unknown): number {
  return typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0;
}

function priceOf(model: string | undefined, input: number): readonly [number, number, number] {
  if (!model) return UNKNOWN_PRICE;
  const id = PRICES[model] ? model : model.replace(/-\d{8}$/, "");
  return (input > LONG_PROMPT ? LONG_PRICES[id] : undefined) ?? PRICES[id] ?? UNKNOWN_PRICE;
}

/** Coût en dollars d'une réponse (marge comprise), arrondi au millionième. */
export function costUsd(model: string | undefined, usage: Usage | null | undefined): number {
  if (!usage) return 0;
  const [pin, pout, pread] = priceOf(model, tokens(usage.input_tokens) + tokens(usage.cache_creation_input_tokens) + tokens(usage.cache_read_input_tokens));
  const raw = tokens(usage.input_tokens) * pin +
    tokens(usage.cache_creation_input_tokens) * pin * 1.25 +
    tokens(usage.cache_read_input_tokens) * pread +
    tokens(usage.output_tokens) * pout;
  return Math.round((raw / 1e6) * MARGIN * 1e6) / 1e6;
}

/** Estimation pour un appel coupé en route (délai dépassé) : la moitié de la sortie maximale, sans entrée connue. */
export function abortedCostUsd(model: string | undefined, maxTokens: number): number {
  return costUsd(model, { output_tokens: Math.max(0, maxTokens) / 2 });
}

/** Plafond du mois : secret COACHPRO_AI_MONTHLY_USD s'il est un nombre ≥ 0, sinon la valeur par défaut. */
export function monthlyCap(raw: string | undefined, fallback = DEFAULT_MONTHLY_USD): number {
  const s = (raw ?? "").trim().replace(",", ".");
  if (!s) return fallback;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export interface Budget {
  /** Dépense du mois en dollars, ou null si le compteur ne répond pas. */
  used(): Promise<number | null>;
  /** Ajoute une dépense (ignorée si ≤ 0 ; un échec est sans effet sur la réponse). Renvoie le nouveau total ou null. */
  add(usd: number): Promise<number | null>;
}

type GetEnv = (name: string) => string | undefined;

/** Clé secrète du projet : nouvelle clé (SUPABASE_SECRET_KEYS, en-tête apikey seul) sinon clé service_role historique. */
export function projectSecret(getEnv: GetEnv): { value: string; legacy: boolean } | null {
  const raw = getEnv("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const o: unknown = JSON.parse(raw);
      if (o && typeof o === "object" && !Array.isArray(o)) {
        const rec = o as Record<string, unknown>;
        const v = typeof rec.default === "string" && rec.default ? rec.default : Object.values(rec).find((x) => typeof x === "string" && x);
        if (typeof v === "string" && v.trim()) return { value: v.trim(), legacy: false };
      }
    } catch {
      /* dictionnaire illisible : on essaie la clé historique */
    }
  }
  const legacy = (getEnv("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  return legacy ? { value: legacy, legacy: true } : null;
}

/**
 * Compteur en base, par l'API REST du projet. null si l'adresse ou la clé du projet manquent.
 * `fetchImpl` : uniquement pour les tests.
 */
export function restBudget(getEnv: GetEnv, fetchImpl: typeof fetch = fetch, timeoutMs = 2500): Budget | null {
  const base = (getEnv("SUPABASE_URL") ?? "").trim().replace(/\/+$/, "");
  const key = projectSecret(getEnv);
  if (!/^https:\/\//.test(base) || !key) return null;
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json", apikey: key.value };
  // Les nouvelles clés secrètes ne sont pas des JWT : jamais dans Authorization (refus « Invalid JWT »).
  if (key.legacy) headers.authorization = `Bearer ${key.value}`;
  const endpoint = `${base}/rest/v1/rpc/coachpro_ai_spend`;

  async function call(usd: number): Promise<number> {
    // Minuterie ordinaire (pas AbortSignal.timeout, dont la minuterie ne retient pas toujours le processus).
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(endpoint, { method: "POST", headers, body: JSON.stringify({ p_usd: usd }), signal: ctl.signal });
      const text = await res.text();
      if (!res.ok) throw new Error(`compteur : HTTP ${res.status}`);
      const v: unknown = JSON.parse(text);
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
      if (!Number.isFinite(n) || n < 0) throw new Error("compteur : réponse illisible");
      return n;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async used() {
      try {
        return await call(0);
      } catch {
        return null;
      }
    },
    async add(usd) {
      if (!(usd > 0)) return null;
      try {
        return await call(Math.min(usd, 10));
      } catch {
        return null;
      }
    },
  };
}
