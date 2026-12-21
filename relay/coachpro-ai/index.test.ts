/**
 * Câblage du SDK officiel (Deno seulement : index.ts importe npm:@anthropic-ai/sdk). Sous Node, ces tests sont ignorés.
 * Aucun appel réseau : le SDK reçoit un fetch simulé.
 * deno test --allow-env --node-modules-dir=none relay/coachpro-ai/
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const IN_DENO = typeof (globalThis as { Deno?: unknown }).Deno !== "undefined";
const skip = IN_DENO ? false : "Deno requis (import npm:)";
const SITE = "https://zalefaxbranag-lab.github.io";

const DICTEE_OUT = { alerte: "aucune", actions: [{ type: "poids", kg: 72.5 }], reply: "Voici ce que j'ai compris : ta pesée à 72,5 kg." };
const DICTEE_IN = { text: "pesée 72,5", ctx: { firstName: "Léa", coachFirstName: "Marc", level: "complet", habits: [], zones: [] } };
const IMPORT_OUT = {
  lines: [],
  program: { name: "Prog", goal: "force", level: "tous", schedule: { mode: "souple", days: [], perWeek: 1 }, sessions: [{ name: "A", blocks: [{ type: "series", items: [{ name: "Squat", sourceText: "Squat 5x5", sets: 5, reps: { min: 5, max: 5 } }] }] }] },
  unmapped: [],
};

async function load() {
  Deno.env.set("COACHPRO_NO_SERVE", "1");
  const index = await import("./index.ts");
  const handler = await import("./handler.ts");
  const { default: Anthropic } = await import("npm:@anthropic-ai/sdk@1.23.0");
  return { ...index, createHandler: handler.createHandler, FALLBACK_BETA: handler.FALLBACK_BETA, Anthropic };
}

const post = (fn: string, input: unknown) =>
  new Request("https://relais.test/functions/v1/coachpro-ai", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ v: 1, fn, input }) });

function apiMessage(text: string, stop = "end_turn") {
  return { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text }], stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } };
}

function sse(events: Record<string, unknown>[]): Response {
  const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream", "request-id": "req_1" } });
}

test("classifyError : erreurs typées du SDK 1.23.0", { skip }, async () => {
  const { classifyError, Anthropic } = await load();
  const h = new Headers();
  const body = (type: string, code?: string) => ({ type: "error", error: { type, message: "x", ...(code ? { details: { error_code: code } } : {}) } });
  const gen = (status: number, type: string, code?: string) => Anthropic.APIError.generate(status, body(type, code), "x", h);
  const cases: [unknown, string][] = [
    [gen(401, "authentication_error"), "not_configured"],
    [gen(403, "permission_error"), "not_configured"],
    [gen(404, "not_found_error"), "not_configured"],
    [gen(402, "billing_error"), "not_configured"],
    [gen(429, "rate_limit_error"), "rate_limited"],
    [gen(429, "rate_limit_error", "enforced_spend_limit_reached"), "not_configured"],
    [gen(413, "request_too_large"), "too_large"],
    [gen(400, "invalid_request_error", "document_text_limit_exceeded"), "too_large"],
    [gen(400, "invalid_request_error", "image_dimensions_too_large"), "too_large"],
    [gen(400, "invalid_request_error"), "upstream"],
    [gen(500, "api_error"), "upstream"],
    [gen(529, "overloaded_error"), "upstream"],
    [new Anthropic.APIConnectionTimeoutError(), "upstream"],
    [new Anthropic.APIConnectionError({ message: "x" }), "upstream"],
    [new Anthropic.APIUserAbortError(), "upstream"],
    [new Anthropic.APIError(undefined, body("rate_limit_error"), "x", undefined), "rate_limited"],
    [new Anthropic.APIError(undefined, body("overloaded_error"), "x", undefined), "upstream"],
    [new Error("x"), "upstream"],
    [null, "upstream"],
  ];
  for (const [err, code] of cases) assert.equal(classifyError(err), code, err instanceof Error ? `${err.constructor.name} ${err.message}` : String(err));
});

test("SDK réel, fetch simulé : requête envoyée (bêta, repli, format), réponse lue", { skip }, async () => {
  const { makeClient, classifyError, createHandler, FALLBACK_BETA } = await load();
  const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const r = new Request(input, init);
    seen.push({ url: r.url, headers: r.headers, body: await r.json() });
    return new Response(JSON.stringify(apiMessage(JSON.stringify(DICTEE_OUT))), { status: 200, headers: { "content-type": "application/json", "request-id": "req_1" } });
  };
  const handle = createHandler({
    getEnv: (n) => (n === "COACHPRO_ANTHROPIC_KEY" ? "sk-ant-test" : undefined),
    makeClient: (k) => makeClient(k, fakeFetch as typeof fetch),
    classifyError,
    log: () => {},
  });
  const res = await handle(post("dictee", DICTEE_IN));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, result: { actions: DICTEE_OUT.actions, reply: DICTEE_OUT.reply } });
  const [r] = seen;
  assert.match(r.url, /^https:\/\/api\.anthropic\.com\/v1\/messages(?:\?beta=true)?$/);
  assert.equal(r.headers.get("x-api-key") ?? r.headers.get("authorization")?.replace(/^Bearer /, ""), "sk-ant-test", "clé passée par le SDK");
  assert.match(r.headers.get("anthropic-version") ?? "", /^\d{4}-\d{2}-\d{2}$/);
  assert.match(r.headers.get("anthropic-beta") ?? "", new RegExp(FALLBACK_BETA));
  assert.equal(r.body.model, "claude-opus-5-5");
  assert.equal(r.body.fallbacks, "default");
  assert.equal(r.body.betas, undefined, "les bêtas partent en en-tête, pas dans le corps");
  assert.deepEqual((r.body.output_config as { effort: string }).effort, "low");
  assert.equal((r.body.output_config as { format: { type: string } }).format.type, "json_schema");
  assert.equal(r.body.stream, undefined);
});

test("SDK réel, flux simulé : import avec bloc de repli au milieu", { skip }, async () => {
  const { makeClient, classifyError, createHandler } = await load();
  const json = JSON.stringify(IMPORT_OUT);
  const cut = 40;
  let streamed: unknown;
  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const r = new Request(input, init);
    streamed = (await r.json()).stream;
    return sse([
      { type: "message_start", message: { ...apiMessage(""), content: [], stop_reason: null } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: json.slice(0, cut) } },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-4-8" } } },
      { type: "content_block_stop", index: 1 },
      { type: "content_block_start", index: 2, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 2, delta: { type: "text_delta", text: json.slice(cut) } },
      { type: "content_block_stop", index: 2 },
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 50 } },
      { type: "message_stop" },
    ]);
  };
  const handle = createHandler({
    getEnv: (n) => (n === "COACHPRO_ANTHROPIC_KEY" ? "sk-ant-test" : undefined),
    makeClient: (k) => makeClient(k, fakeFetch as typeof fetch),
    classifyError,
    log: () => {},
    randomId: () => "s1",
  });
  const res = await handle(post("import", { kind: "texte", data: "Squat 5x5" }));
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(streamed, true);
  assert.equal(body.result.program.sessions[0].blocks[0].items[0].name, "Squat");
  assert.deepEqual(body.result.unmapped, []);
});

test("SDK réel : 429 (sans nouvelle tentative) → rate_limited ; plafond de dépenses → not_configured", { skip }, async () => {
  const { makeClient, classifyError, createHandler } = await load();
  let code = "";
  let calls = 0;
  const fakeFetch = async () => {
    calls++;
    const error = { type: "rate_limit_error", message: "x", ...(code ? { details: { error_code: code } } : {}) };
    return new Response(JSON.stringify({ type: "error", error }), { status: 429, headers: { "content-type": "application/json", "x-should-retry": "false" } });
  };
  const handle = createHandler({
    getEnv: (n) => (n === "COACHPRO_ANTHROPIC_KEY" ? "sk-ant-test" : undefined),
    makeClient: (k) => makeClient(k, fakeFetch as typeof fetch),
    classifyError,
    log: () => {},
  });
  const res = await handle(post("dictee", DICTEE_IN));
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error.code, "rate_limited");
  assert.equal(calls, 1);
  code = "enforced_spend_limit_reached";
  const res2 = await handle(post("dictee", DICTEE_IN));
  assert.equal((await res2.json()).error.code, "not_configured");
});

test("index.ts : gestionnaire exporté, clé absente → not_configured, origine refusée → 403", { skip }, async () => {
  const { handler, makeClient } = await load();
  const key = Deno.env.get("COACHPRO_ANTHROPIC_KEY");
  Deno.env.delete("COACHPRO_ANTHROPIC_KEY");
  const log = console.log;
  console.log = () => {};
  try {
    const c = makeClient("sk-ant-test");
    assert.equal(typeof c.beta.messages.create, "function");
    assert.equal(typeof c.beta.messages.stream, "function");
    const forbidden = await handler(new Request("https://r.test", { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" }));
    assert.equal(forbidden.status, 403);
    const res = await handler(post("dictee", DICTEE_IN));
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, "not_configured");
  } finally {
    console.log = log;
    if (key !== undefined) Deno.env.set("COACHPRO_ANTHROPIC_KEY", key);
  }
});
