/**
 * Point d'entrée Supabase Edge Function « coachpro-ai » (Deno).
 * Câble le SDK officiel Anthropic (version épinglée) dans le gestionnaire de handler.ts.
 *
 * Déploiement : supabase functions deploy coachpro-ai --no-verify-jwt
 * Secrets : COACHPRO_ANTHROPIC_KEY (clé API) ; COACHPRO_AI_OFF=1 coupe l'IA (coupe-circuit) ;
 * COACHPRO_AI_MONTHLY_USD (facultatif) : plafond de dépense du mois en dollars, 8 par défaut (voir budget.ts).
 * Le compteur du plafond utilise les secrets par défaut du projet (SUPABASE_URL et sa clé secrète) : rien à saisir.
 */
import Anthropic from "npm:@anthropic-ai/sdk@1.23.0";
import { type AIClient, createHandler } from "./handler.ts";
import { restBudget } from "./budget.ts";
import type { ErrorCode } from "./schemas.ts";

/** Codes d'erreur du SDK qui veulent dire « compte bloqué » (plafond de dépenses) plutôt que « trop d'appels ». */
const SPEND_LIMIT_CODES = new Set(["enforced_spend_limit_reached", "contract_spend_limit_reached", "linked_organization_spend_limit_reached"]);
/** Codes d'erreur du SDK qui veulent dire « document trop gros ». */
const TOO_LARGE_CODES = new Set(["document_text_limit_exceeded", "image_dimensions_too_large", "request_body_too_large_after_decoding"]);

/** Code d'erreur du relais pour une exception du SDK (classes typées, de la plus précise à la plus générale). */
export function classifyError(err: unknown): ErrorCode {
  if (err instanceof Anthropic.APIUserAbortError) return "upstream";
  if (err instanceof Anthropic.APIConnectionError) return "upstream"; // y compris APIConnectionTimeoutError
  if (err instanceof Anthropic.APIError) {
    const code = typeof err.errorCode === "string" ? err.errorCode : "";
    if (SPEND_LIMIT_CODES.has(code)) return "not_configured";
    if (TOO_LARGE_CODES.has(code)) return "too_large";
    if (err instanceof Anthropic.AuthenticationError) return "not_configured";
    if (err instanceof Anthropic.PermissionDeniedError) return "not_configured";
    if (err instanceof Anthropic.NotFoundError) return "not_configured";
    if (err instanceof Anthropic.RateLimitError) return "rate_limited";
    if (err instanceof Anthropic.ContentTooLargeError) return "too_large";
    if (err instanceof Anthropic.BadRequestError) return "upstream";
    if (err.status === 402) return "not_configured";
    // Erreurs reçues en cours de flux : pas de statut HTTP, seulement le type d'erreur de l'API.
    const type: string = err.type ?? "";
    switch (type) {
      case "rate_limit_error":
        return "rate_limited";
      case "authentication_error":
      case "permission_error":
      case "not_found_error":
      case "billing_error":
        return "not_configured";
      case "request_too_large":
        return "too_large";
    }
    return "upstream";
  }
  return "upstream";
}

/**
 * Client du modèle : clé explicite, adresse de l'API explicite (aucune variable ANTHROPIC_* du projet n'est lue).
 * `fetchImpl` : uniquement pour les tests (réponses simulées sans réseau).
 */
export function makeClient(apiKey: string, fetchImpl?: typeof fetch): AIClient {
  const sdk = new Anthropic({ apiKey, baseURL: "https://api.anthropic.com", maxRetries: 1, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  return {
    beta: {
      messages: {
        create: (body, options) => sdk.beta.messages.create(body, options),
        stream: (body, options) => sdk.beta.messages.stream(body, options),
      },
    },
  };
}

const getEnv = (name: string) => Deno.env.get(name);
const budget = restBudget(getEnv);
if (!budget) console.log(JSON.stringify({ fn: "-", ms: 0, code: "budget", note: "compteur de dépense indisponible : plafond non appliqué" }));

export const handler = createHandler({
  getEnv,
  makeClient,
  classifyError,
  budget,
});

// COACHPRO_NO_SERVE=1 : uniquement pour les tests (importer ce module sans ouvrir de port).
if (Deno.env.get("COACHPRO_NO_SERVE") !== "1") Deno.serve(handler);
