/** Le premier regard sur une photo (deux lectures en parallèle) et la fiche d'un code-barres, vus de l'app. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { type AIMessage, type AIRequest, createHandler, type HandlerDeps, type LogEntry } from "./handler.ts";
import { RECOPIE, SYSTEM_PROMPTS } from "./prompts.ts";
import { LOOK_SCHEMA, TABLE_SCHEMA } from "./schemas.ts";
import { PRODUCT_DOWN } from "./product.ts";
import { BUDGET_MESSAGE } from "./budget.ts";

const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoH";
const FIELDS = { kind: "etiquette", columns: "pour 100 g | par galette", per: "100g", kj: "683", kcal: "163", fat: "5,3", sat: "3,2", carbs: "20,9", sugars: "3,3", fiber: "1,4", protein: "7,1", salt: "1,1", portion: "150 g", portion_kcal: "244", net: "300 g", name: "galettes au saumon", weight: "", unit: "" };
const ROWS = { kind: "etiquette", tables: "1", columns: ["pour 100 g", "par galette (150 g)"], rows: [
  ["Énergie", "683 kJ / 163 kcal", "1024 kJ / 244 kcal"], ["Matières grasses", "5,3 g", "8 g"], ["dont saturés", "3,2 g", "4,8 g"], ["Glucides", "20,9 g", "31,4 g"], ["dont sucres", "3,3 g", "5 g"], ["Fibres", "1,4 g", "2,1 g"], ["Protéines", "7,1 g", "10,7 g"], ["Sel", "1,1 g", "1,7 g"],
].map(([text, ...values]) => ({ text, values })), portion: "1 galette = 150 g", net: "300 g", name: "", weight: "", unit: "" };
const usage = { input_tokens: 1500, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const reply = (o: unknown): AIMessage => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o) }], stop_reason: "end_turn", model: "claude-haiku-5-5", usage } as AIMessage);
const byRow = (b: AIRequest) => b.system?.[0].text === RECOPIE;

function setup(respond: (b: AIRequest, signal?: AbortSignal) => AIMessage | Promise<AIMessage>, over: Partial<HandlerDeps> = {}) {
  const calls: AIRequest[] = [], logs: LogEntry[] = [], clock = { t: 1_766_000_000_000 }, spent = { usd: 0 }, env: Record<string, string | undefined> = { COACHPRO_ANTHROPIC_KEY: "k" };
  let made = 0;
  const create = (b: AIRequest, o?: { signal?: AbortSignal }) => { calls.push(b); return Promise.resolve().then(() => respond(b, o?.signal)); };
  const handle = createHandler({
    getEnv: (n) => env[n], now: () => clock.t, log: (e) => logs.push(e), randomId: () => "r1",
    makeClient: () => { made++; return { beta: { messages: { create, stream: (b: AIRequest) => ({ finalMessage: () => create(b) }) } } }; },
    budget: { used: () => Promise.resolve(spent.usd), add: (n: number) => { spent.usd += n; return Promise.resolve(spent.usd); } },
    ...over,
  });
  const ask = async (fn: string, input: unknown, ip = "1.1.1.1") => {
    const res = await handle(new Request("https://relais.test/", { method: "POST", headers: { origin: "https://zalefaxbranag-lab.github.io", "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ v: 1, fn, input }) }));
    return { status: res.status, body: JSON.parse(await res.text()) };
  };
  return { ask, calls, logs, clock, spent, env, made: () => made };
}
const photo = { data: JPEG };

test("une étiquette : la même photo lue de deux façons, en même temps, par le petit modèle ; d'accord, elle est sûre", async () => {
  const s = setup((b) => reply(byRow(b) ? ROWS : FIELDS)), r = await s.ask("regard", photo);
  assert.deepEqual(r, { status: 200, body: { ok: true, result: { kind: "etiquette", name: "Galettes au saumon", unit: "g", per: "100", values: { kcal: 163, protein: 7.1, carbs: 20.9, fat: 5.3 }, portion: 150, net: 300, sure: true, doubt: [] } } });
  assert.equal(s.calls.length, 2);
  const [one, two] = s.calls;
  assert.deepEqual([one.model, two.model, one.output_config.effort, two.output_config.effort], ["claude-haiku-5-5", "claude-haiku-5-5", "low", "low"]);
  assert.equal(one.system?.[0].text, SYSTEM_PROMPTS.regard);
  assert.equal(two.system?.[0].text, RECOPIE);
  assert.deepEqual([one.output_config.format.schema, two.output_config.format.schema], [LOOK_SCHEMA, TABLE_SCHEMA]);
  assert.deepEqual(one.messages, two.messages);
  assert.deepEqual(one.messages[0].content, [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: JPEG } }], "la photo, et rien d'autre");
  assert.equal(one.fallbacks, undefined);
  assert.ok(s.spent.usd > 0.0005 && s.spent.usd < 0.001, String(s.spent.usd));
  assert.match(String(s.logs.at(-1)?.detail), /^etiquette sûre$/);
});

test("une lecture en panne ou illisible : l'autre se montre, à vérifier, jamais sûre", async () => {
  for (const bad of [() => { throw new Error("réseau"); }, () => reply("pas du json"), () => reply({ kind: "etiquette" })]) {
    const s = setup((b) => byRow(b) ? bad() : reply(FIELDS)), r = await s.ask("regard", photo);
    assert.deepEqual([r.status, r.body.result.sure, r.body.result.values.kcal], [200, false, 163]);
    assert.match(String(s.logs.at(-1)?.detail), /à vérifier \(une lecture\)/);
  }
});

test("les deux en panne : l'erreur se dit, avec sa raison dans le journal", async () => {
  const s = setup(() => { throw Object.assign(new Error("x"), { status: 529 }); }), r = await s.ask("regard", photo);
  assert.deepEqual([r.status, r.body.ok, r.body.error.code], [502, false, "upstream"]);
  assert.ok(s.logs.at(-1)?.detail);
});

test("une lecture traîne : on ne l'attend pas, la première se montre à vérifier", async () => {
  const s = setup((b, signal) => byRow(b) ? new Promise((_ok, no) => signal?.addEventListener("abort", () => no(new Error("coupé")))) : reply(FIELDS), { timeouts: { other: 10 } });
  const r = await s.ask("regard", photo);
  assert.deepEqual([r.status, r.body.result.kind, r.body.result.sure], [200, "etiquette", false]);
});

test("un plat, une balance : rendus tels quels", async () => {
  const none = (kind: string, o = {}) => (b: AIRequest) => reply(byRow(b) ? { kind, tables: "0", columns: [], rows: [], portion: "", net: "", name: "", weight: "", unit: "", ...o } : { ...Object.fromEntries(Object.keys(FIELDS).map((k) => [k, ""])), kind, ...o });
  assert.deepEqual((await setup(none("repas")).ask("regard", photo)).body.result, { kind: "repas" });
  assert.deepEqual((await setup(none("balance", { weight: "152", unit: "g", name: "riz cuit" })).ask("regard", photo)).body.result, { kind: "balance", g: 152, unit: "g", name: "Riz cuit", sure: true });
});

test("photo absente, trop lourde ou d'un autre format : refusée avant tout appel", async () => {
  const s = setup(() => reply(FIELDS));
  assert.equal((await s.ask("regard", {})).body.error.code, "bad_request");
  assert.equal((await s.ask("regard", { data: btoa("%PDF-1.4") })).body.error.code, "bad_request");
  assert.equal(s.calls.length, 0);
});

test("les regards ont leur propre quota : 60 en dix minutes, sans toucher à celui des repas", async () => {
  const s = setup((b) => reply(byRow(b) ? ROWS : FIELDS));
  for (let i = 0; i < 60; i++) assert.equal((await s.ask("regard", photo)).status, 200, String(i));
  const over = await s.ask("regard", photo);
  assert.deepEqual([over.status, over.body.error.code], [429, "rate_limited"]);
  assert.equal((await s.ask("regard", photo, "2.2.2.2")).status, 200);
  assert.notEqual((await s.ask("repas", {})).status, 429, "les repas ont le leur");
  s.clock.t += 11 * 60_000;
  assert.equal((await s.ask("regard", photo)).status, 200);
});

test("budget du mois atteint : pas de regard, mais les codes-barres marchent toujours", async () => {
  const fetchProduct = (() => Promise.resolve(new Response(JSON.stringify({ product: { product_name: "eau", nutriments: { "energy-kcal_100g": 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 } } })))) as typeof fetch;
  const s = setup(() => reply(FIELDS), { fetchProduct });
  s.spent.usd = 50;
  assert.equal((await s.ask("regard", photo)).body.error.message, BUDGET_MESSAGE);
  const p = await s.ask("produit", { code: "3017620422003" });
  assert.deepEqual([p.status, p.body.result.found, p.body.result.name, p.body.result.values.kcal], [200, true, "Eau", 0]);
  s.env.COACHPRO_ANTHROPIC_KEY = undefined;
  assert.equal((await s.ask("produit", { code: "3017620422003" })).status, 200, "sans clé non plus");
  assert.deepEqual([s.calls.length, s.made(), s.spent.usd], [0, 0, 50]);
});

test("code-barres : code faux refusé, inconnu dit, base en panne expliquée", async () => {
  let status = 404;
  const s = setup(() => reply(FIELDS), { fetchProduct: (() => Promise.resolve(new Response("{}", { status }))) as typeof fetch });
  assert.equal((await s.ask("produit", { code: "3017620422004" })).body.error.code, "bad_request");
  assert.equal((await s.ask("produit", "x")).body.error.code, "bad_request");
  assert.deepEqual((await s.ask("produit", { code: "3017620422003" })).body, { ok: true, result: { found: false, code: "3017620422003" } });
  status = 503;
  const down = await s.ask("produit", { code: "96385074" });
  assert.deepEqual([down.status, down.body.error.message], [502, PRODUCT_DOWN]);
});
