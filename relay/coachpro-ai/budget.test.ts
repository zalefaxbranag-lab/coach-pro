/**
 * Tests du plafond mensuel de dépense (budget.ts) et de son câblage dans le relais. Aucun appel réseau.
 * Deno : deno test --allow-env relay/coachpro-ai/   ·   Node ≥ 22.18 : node --test "relay/coachpro-ai/*.test.ts"
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  abortedCostUsd,
  type Budget,
  BUDGET_MESSAGE,
  costUsd,
  DEFAULT_MONTHLY_USD,
  monthlyCap,
  projectSecret,
  restBudget,
} from "./budget.ts";
import { type AIClient, type AIMessage, type AIRequestOptions, createHandler, type HandlerDeps, type LogEntry } from "./handler.ts";

const SITE = "https://zalefaxbranag-lab.github.io";
const ENDPOINT = "https://relais.test/functions/v1/coachpro-ai";

/* ─────────── Coût ─────────── */

test("coût : prix publics de Claude Opus 5.5, marge de 10 %", () => {
  // 1 M en entrée (4 $) + 1 M en sortie (20 $) = 24 $ → 26,4 $ avec la marge.
  assert.equal(costUsd("claude-opus-5-5", { input_tokens: 1_000_000, output_tokens: 1_000_000 }), 26.4);
  // Écriture du cache = entrée × 1,25 ; lecture du cache = 0,20 $ le million.
  assert.equal(costUsd("claude-opus-5-5", { cache_creation_input_tokens: 1_000_000 }), 5.5);
  assert.equal(costUsd("claude-opus-5-5", { cache_read_input_tokens: 1_000_000 }), 0.22);
  // Une question typique : 4 000 jetons d'entrée, 800 en sortie ≈ 3 centimes.
  const q = costUsd("claude-opus-5-5", { input_tokens: 4000, output_tokens: 800 });
  assert.ok(q > 0.03 && q < 0.04, String(q));
});

test("coût : modèle de repli inconnu compté au prix le plus cher, suffixe de date ignoré, usage absent = 0", () => {
  assert.equal(costUsd("claude-inconnu-9", { output_tokens: 1_000_000 }), 44);
  assert.equal(costUsd(undefined, { output_tokens: 1_000_000 }), 44);
  assert.equal(costUsd("claude-opus-5-20260101", { output_tokens: 1_000_000 }), costUsd("claude-opus-5", { output_tokens: 1_000_000 }));
  assert.equal(costUsd("claude-opus-5-5", undefined), 0);
  assert.equal(costUsd("claude-opus-5-5", null), 0);
  assert.equal(costUsd("claude-opus-5-5", { input_tokens: -5, output_tokens: Number.NaN }), 0);
});

test("coût d'un appel coupé : la moitié de la sortie maximale", () => {
  assert.equal(abortedCostUsd("claude-opus-5-5", 32000), costUsd("claude-opus-5-5", { output_tokens: 16000 }));
  assert.equal(abortedCostUsd("claude-opus-5-5", 0), 0);
});

test("plafond : secret facultatif, virgule française acceptée, valeur invalide = défaut", () => {
  assert.equal(monthlyCap(undefined), DEFAULT_MONTHLY_USD);
  assert.equal(monthlyCap(""), DEFAULT_MONTHLY_USD);
  assert.equal(monthlyCap(" 5 "), 5);
  assert.equal(monthlyCap("2,5"), 2.5);
  assert.equal(monthlyCap("0"), 0);
  assert.equal(monthlyCap("-1"), DEFAULT_MONTHLY_USD);
  assert.equal(monthlyCap("beaucoup"), DEFAULT_MONTHLY_USD);
});

/* ─────────── Clé du projet ─────────── */

test("clé du projet : nouvelle clé secrète « default », sinon une autre, sinon la clé service_role", () => {
  const env = (o: Record<string, string>) => (n: string) => o[n];
  assert.deepEqual(projectSecret(env({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_a","autre":"sb_secret_b"}', SUPABASE_SERVICE_ROLE_KEY: "jwt" })), { value: "sb_secret_a", legacy: false });
  assert.deepEqual(projectSecret(env({ SUPABASE_SECRET_KEYS: '{"relais":"sb_secret_b"}' })), { value: "sb_secret_b", legacy: false });
  assert.deepEqual(projectSecret(env({ SUPABASE_SECRET_KEYS: "{illisible", SUPABASE_SERVICE_ROLE_KEY: " jwt " })), { value: "jwt", legacy: true });
  assert.deepEqual(projectSecret(env({ SUPABASE_SECRET_KEYS: "{}", SUPABASE_SERVICE_ROLE_KEY: "jwt" })), { value: "jwt", legacy: true });
  assert.equal(projectSecret(env({})), null);
});

/* ─────────── Compteur REST ─────────── */

interface Seen {
  url: string;
  headers: Headers;
  body: unknown;
}
function fakeFetch(respond: (body: { p_usd: number }) => Response | Promise<Response>): { fetch: typeof fetch; seen: Seen[] } {
  const seen: Seen[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    seen.push({ url: String(input), headers: new Headers(init?.headers), body });
    return respond(body);
  }) as typeof fetch;
  return { fetch: f, seen };
}

test("compteur : appelle la fonction réservée avec la nouvelle clé dans apikey seulement", async () => {
  let total = 1.5;
  const ff = fakeFetch(({ p_usd }) => {
    total += p_usd;
    return new Response(JSON.stringify(total), { status: 200 });
  });
  const env: Record<string, string> = { SUPABASE_URL: "https://projet.supabase.co/", SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' };
  const b = restBudget((n) => env[n], ff.fetch);
  assert.ok(b);
  assert.equal(await b.used(), 1.5);
  assert.equal(await b.add(0.25), 1.75);
  assert.equal(ff.seen.length, 2);
  assert.equal(ff.seen[0].url, "https://projet.supabase.co/rest/v1/rpc/coachpro_ai_spend");
  assert.deepEqual(ff.seen[0].body, { p_usd: 0 });
  assert.deepEqual(ff.seen[1].body, { p_usd: 0.25 });
  assert.equal(ff.seen[0].headers.get("apikey"), "sb_secret_x");
  assert.equal(ff.seen[0].headers.get("authorization"), null);
});

test("compteur : clé service_role historique aussi dans Authorization, total en texte accepté", async () => {
  const ff = fakeFetch(() => new Response('"3.25"', { status: 200 }));
  const env: Record<string, string> = { SUPABASE_URL: "https://projet.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "eyJ.jwt" };
  const b = restBudget((n) => env[n], ff.fetch);
  assert.ok(b);
  assert.equal(await b.used(), 3.25);
  assert.equal(ff.seen[0].headers.get("apikey"), "eyJ.jwt");
  assert.equal(ff.seen[0].headers.get("authorization"), "Bearer eyJ.jwt");
});

test("compteur : rien n'est envoyé pour une dépense nulle, une dépense énorme est bornée à 10 $", async () => {
  const ff = fakeFetch(({ p_usd }) => new Response(JSON.stringify(p_usd), { status: 200 }));
  const env: Record<string, string> = { SUPABASE_URL: "https://projet.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" };
  const b = restBudget((n) => env[n], ff.fetch);
  assert.ok(b);
  assert.equal(await b.add(0), null);
  assert.equal(await b.add(-3), null);
  assert.equal(ff.seen.length, 0);
  assert.equal(await b.add(250), 10);
  assert.deepEqual(ff.seen[0].body, { p_usd: 10 });
});

test("compteur injoignable ou réponse illisible : null, jamais d'exception", async () => {
  const env: Record<string, string> = { SUPABASE_URL: "https://projet.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" };
  const cases: Array<() => Response | Promise<Response>> = [
    () => new Response('{"message":"permission denied"}', { status: 401 }),
    () => new Response("pas du json", { status: 200 }),
    () => new Response("null", { status: 200 }),
    () => new Response("-2", { status: 200 }),
    () => Promise.reject(new TypeError("réseau coupé")),
  ];
  for (const respond of cases) {
    const b = restBudget((n) => env[n], fakeFetch(respond).fetch);
    assert.ok(b);
    assert.equal(await b.used(), null);
    assert.equal(await b.add(1), null);
  }
});

test("compteur : délai dépassé → null", async () => {
  const env: Record<string, string> = { SUPABASE_URL: "https://projet.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" };
  const slow = ((_i: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("timeout"))))) as typeof fetch;
  const b = restBudget((n) => env[n], slow, 20);
  assert.ok(b);
  assert.equal(await b.used(), null);
});

test("compteur absent sans adresse https ni clé du projet", () => {
  assert.equal(restBudget(() => undefined), null);
  assert.equal(restBudget((n) => (n === "SUPABASE_URL" ? "https://p.supabase.co" : undefined)), null);
  assert.equal(restBudget((n) => (n === "SUPABASE_SERVICE_ROLE_KEY" ? "k" : n === "SUPABASE_URL" ? "http://p.supabase.co" : undefined)), null);
});

/* ─────────── Câblage dans le relais ─────────── */

const QUESTION_IN = {
  text: "Je n'ai pas de barre, je peux remplacer le squat ?",
  ctx: { firstName: "Léa", coachFirstName: "Marc", level: "complet", goal: "Force", planToday: "Bas du corps : squat 4 × 8", recent: ["Lundi : séance faite"] },
};
const QUESTION_OUT = { alerte: "aucune", reply: "Oui : fais un goblet squat avec un haltère, mêmes séries et mêmes répétitions.", toCoach: false };
const IMPORT_TEXT = "Programme Force\nSéance A\nSquat 4x6 repos 3 min\nFentes 3x10";

function answer(usage?: AIMessage["usage"], model?: string): AIMessage {
  return { content: [{ type: "text", text: JSON.stringify(QUESTION_OUT) }], stop_reason: "end_turn", usage, model };
}

function fakeBudget(spent: number | null): Budget & { added: number[]; reads: number } {
  const b = {
    added: [] as number[],
    reads: 0,
    used() {
      b.reads++;
      return Promise.resolve(spent);
    },
    add(usd: number) {
      b.added.push(usd);
      return Promise.resolve(spent === null ? null : spent + usd);
    },
  };
  return b;
}

function setup(respond: (opts?: AIRequestOptions) => AIMessage | Promise<AIMessage>, over: Partial<HandlerDeps> = {}, env: Record<string, string> = {}) {
  let calls = 0;
  const client: AIClient = {
    beta: {
      messages: {
        create(_b, opts) {
          calls++;
          return Promise.resolve().then(() => respond(opts));
        },
        stream(_b, opts) {
          calls++;
          return { finalMessage: () => Promise.resolve().then(() => respond(opts)) };
        },
      },
    },
  };
  const logs: LogEntry[] = [];
  const allEnv: Record<string, string | undefined> = { COACHPRO_ANTHROPIC_KEY: "sk-ant-test", ...env };
  const handle = createHandler({
    getEnv: (n) => allEnv[n],
    makeClient: () => client,
    now: () => 1_766_000_000_000,
    log: (e) => logs.push(e),
    randomId: () => "r1",
    ...over,
  });
  return { handle, logs, calls: () => calls };
}

function post(fn: string, input: unknown, ip = "9.9.9.9"): Request {
  const headers = new Headers({ "content-type": "application/json", origin: SITE, "x-forwarded-for": `${ip}, 10.0.0.1` });
  return new Request(ENDPOINT, { method: "POST", headers, body: JSON.stringify({ v: 1, fn, input }) });
}

test("plafond atteint : refus propre (503, message clair), aucun appel au modèle", async () => {
  const budget = fakeBudget(DEFAULT_MONTHLY_USD);
  const s = setup(() => answer(), { budget });
  const res = await s.handle(post("question", QUESTION_IN));
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.error.code, "not_configured");
  assert.equal(body.error.message, BUDGET_MESSAGE);
  assert.ok(BUDGET_MESSAGE.length <= 300); // l'app affiche le message du relais jusqu'à 300 caractères
  assert.equal(s.calls(), 0);
  assert.deepEqual(budget.added, []);
  assert.equal(s.logs.at(-1)?.code, "budget");
  assert.equal(s.logs.at(-1)?.spent, DEFAULT_MONTHLY_USD);
});

test("sous le plafond : l'appel passe et sa dépense réelle est comptée et journalisée", async () => {
  const budget = fakeBudget(2);
  const usage = { input_tokens: 4000, output_tokens: 800, cache_read_input_tokens: 3000 };
  const s = setup(() => answer(usage, "claude-opus-5-5"), { budget });
  const res = await s.handle(post("question", QUESTION_IN));
  assert.equal(res.status, 200);
  assert.equal(s.calls(), 1);
  const expected = costUsd("claude-opus-5-5", usage);
  assert.deepEqual(budget.added, [expected]);
  const last = s.logs.at(-1);
  assert.equal(last?.code, "ok");
  assert.equal(last?.usd, expected);
  assert.equal(last?.spent, 2);
});

test("repli côté serveur vers un autre modèle : compté au prix du modèle qui a répondu", async () => {
  const budget = fakeBudget(0);
  const usage = { input_tokens: 1000, output_tokens: 1000 };
  const s = setup(() => answer(usage, "claude-opus-4-8"), { budget });
  assert.equal((await s.handle(post("question", QUESTION_IN))).status, 200);
  assert.deepEqual(budget.added, [costUsd("claude-opus-4-8", usage)]);
});

test("compteur injoignable : l'IA reste disponible (journal spent: null)", async () => {
  const budget = fakeBudget(null);
  const s = setup(() => answer({ input_tokens: 10, output_tokens: 10 }), { budget });
  assert.equal((await s.handle(post("question", QUESTION_IN))).status, 200);
  assert.equal(s.calls(), 1);
  assert.equal(s.logs.at(-1)?.spent, null);
});

test("plafond réglé à 0 par le secret : IA coupée avec le même message", async () => {
  const budget = fakeBudget(0);
  const s = setup(() => answer(), { budget }, { COACHPRO_AI_MONTHLY_USD: "0" });
  const res = await s.handle(post("question", QUESTION_IN));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.message, BUDGET_MESSAGE);
  assert.equal(s.calls(), 0);
});

test("plafond réglé par le secret : 12 $ laissent passer à 9 $ dépensés", async () => {
  const s = setup(() => answer(), { budget: fakeBudget(9) }, { COACHPRO_AI_MONTHLY_USD: "12" });
  assert.equal((await s.handle(post("question", QUESTION_IN))).status, 200);
});

test("sans compteur (tests, local) : aucun plafond, journal inchangé", async () => {
  const s = setup(() => answer());
  assert.equal((await s.handle(post("question", QUESTION_IN))).status, 200);
  assert.deepEqual(Object.keys(s.logs.at(-1) ?? {}).sort(), ["code", "fn", "ms"]);
});

test("délai dépassé : une estimation de la dépense est comptée", async () => {
  const budget = fakeBudget(0);
  const s = setup(
    (opts) => new Promise<AIMessage>((_, rej) => opts?.signal?.addEventListener("abort", () => rej(new Error("aborted")))),
    { budget, timeouts: { question: 20 } },
  );
  const res = await s.handle(post("question", QUESTION_IN));
  assert.equal(res.status, 502);
  assert.equal(budget.added.length, 1);
  assert.ok(budget.added[0] > 0);
});

test("erreur de l'API sans réponse : rien n'est compté", async () => {
  const budget = fakeBudget(0);
  const s = setup(() => Promise.reject(Object.assign(new Error("surcharge"), { status: 529 })), { budget });
  assert.equal((await s.handle(post("question", QUESTION_IN))).status, 502);
  assert.deepEqual(budget.added, []);
});

test("signal grave : écran d'urgence sans lire ni toucher le compteur", async () => {
  const budget = fakeBudget(DEFAULT_MONTHLY_USD); // même plafond atteint, l'écran d'urgence passe
  const s = setup(() => answer(), { budget });
  const res = await s.handle(post("question", { ...QUESTION_IN, text: "je veux me suicider" }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).result.danger, true);
  assert.equal(budget.reads, 0);
  assert.equal(s.calls(), 0);
});

test("un refus pour plafond ne consomme pas le quota d'imports", async () => {
  let spent = DEFAULT_MONTHLY_USD;
  const budget: Budget = { used: () => Promise.resolve(spent), add: () => Promise.resolve(null) };
  const s = setup(() => ({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" }), { budget });
  for (let i = 0; i < 8; i++) assert.equal((await s.handle(post("import", { kind: "texte", data: IMPORT_TEXT }, "4.4.4.4"))).status, 503);
  spent = 0;
  const res = await s.handle(post("import", { kind: "texte", data: IMPORT_TEXT }, "4.4.4.4"));
  assert.notEqual(res.status, 429);
  assert.equal(s.calls(), 1);
});
