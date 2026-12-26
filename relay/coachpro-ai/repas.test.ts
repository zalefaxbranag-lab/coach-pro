/** Repas : photo d'un plat, étiquette ou mots. Entrées bornées, réponse vérifiée, limites. Client simulé, aucun réseau. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { type AIMessage, type AIRequest, createHandler, foodOf, normalizeMeal, type RawMeal } from "./handler.ts";
import { buildUserContent } from "./prompts.ts";
import { parseInput } from "./schemas.ts";
import { costUsd } from "./budget.ts";

const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoH"; // début d'un JPEG (48 octets)
const per = (kcal100: number, protein100: number, carbs100: number, fat100: number) => ({ kcal100, protein100, carbs100, fat100 });
const MEAL: RawMeal = {
  look: "Assiette de 26 cm.",
  kind: "repas",
  label: "poulet, riz et brocolis",
  foods: [
    { name: "blanc de poulet cuit", g: 140, ...per(150, 30, 0, 3), group: "proteine" },
    { name: "Riz blanc cuit", g: 180, ...per(130, 2.7, 28, 0.3), group: "feculent" },
    { name: "Brocoli cuit", g: 120, ...per(35, 2.8, 3, 0.5), group: "legume" },
  ],
  sure: "moyenne",
  ask: { question: "Cuit avec de l'huile", options: [{ label: "Non", name: "", g: 0, ...per(0, 0, 0, 0) }, { label: "Une cuillère", name: "Huile d'olive", g: 10, ...per(900, 0, 0, 100) }] },
};

test("repas : valeurs pour 100 g × grammes, question utile gardée, « look » jamais renvoyé", () => {
  const m = normalizeMeal(MEAL, true);
  assert.deepEqual(m, {
    kind: "repas",
    label: "Poulet, riz et brocolis",
    foods: [
      { name: "Blanc de poulet cuit", g: 140, kcal: 210, protein: 42, carbs: 0, fat: 4.2, group: "proteine" },
      { name: "Riz blanc cuit", g: 180, kcal: 234, protein: 4.9, carbs: 50.4, fat: 0.5, group: "feculent" },
      { name: "Brocoli cuit", g: 120, kcal: 42, protein: 3.4, carbs: 3.6, fat: 0.6, group: "legume" },
    ],
    sure: "moyenne",
    ask: { question: "Cuit avec de l'huile ?", options: [{ label: "Non" }, { label: "Une cuillère", add: { name: "Huile d'olive", g: 10, kcal: 90, protein: 0, carbs: 0, fat: 10 } }] },
  });
});

test("repas : rien sur la photo, ou aucun aliment valable → « rien », sans question", () => {
  for (const x of [{ ...MEAL, kind: "rien" as const }, { ...MEAL, foods: [] }, { ...MEAL, foods: [{ ...MEAL.foods[0], g: 0 }] }]) {
    assert.deepEqual(normalizeMeal(x, true), { kind: "rien", label: "", foods: [], sure: "basse" });
  }
});

test("repas : une question dont aucune réponse n'ajoute rien, ou à une seule réponse, disparaît", () => {
  const none = { label: "Non", name: "", g: 0, ...per(0, 0, 0, 0) };
  assert.equal(normalizeMeal({ ...MEAL, ask: { question: "Avec sel ?", options: [none, { ...none, label: "Oui" }] } }, true).ask, undefined);
  assert.equal(normalizeMeal({ ...MEAL, ask: { question: "Avec huile ?", options: [MEAL.ask.options[1]] } }, true).ask, undefined);
  assert.equal(normalizeMeal({ ...MEAL, ask: { question: "", options: MEAL.ask.options } }, true).ask, undefined);
});

test("repas : ce qui est physiquement impossible est ramené dans des bornes", () => {
  // 100 g ne contiennent pas plus de 100 g de nutriments, ni moins d'énergie qu'eux.
  assert.deepEqual(foodOf({ name: "Test", g: 100, ...per(50, 80, 80, 40) }), { name: "Test", g: 100, kcal: 500, protein: 40, carbs: 40, fat: 20 });
  assert.equal(foodOf({ name: "Salade", g: 100, ...per(300, 1, 2, 0) })?.kcal, 12, "énergie sans rien pour la porter");
  assert.equal(foodOf({ name: "Vin rouge", g: 125, ...per(85, 0, 2.6, 0) })?.kcal, 106, "l'alcool porte son énergie");
  assert.equal(foodOf({ name: "Lentilles cuites", g: 100, ...per(115, 9, 16, 0.4) })?.kcal, 115, "les fibres comptent un peu");
  assert.equal(foodOf({ name: "Riz", g: 99999, ...per(130, 3, 28, 0) })?.g, 3000);
  assert.equal(foodOf({ name: "  ", g: 100, ...per(130, 3, 28, 0) }), null);
});

test("repas : un mot interdit ne passe jamais dans un nom ni dans une question", () => {
  const bad = normalizeMeal({ ...MEAL, label: "Repas de thérapie", ask: { ...MEAL.ask, question: "Est-ce une ordonnance ?" } }, true);
  assert.equal(bad.label, "Blanc de poulet cuit, riz blanc cuit, brocoli cuit");
  assert.equal(bad.ask, undefined);
});

test("entrée : photo, mots, ou les deux ; bornes et messages", () => {
  const one = (i: unknown) => parseInput("repas", i);
  assert.deepEqual(one({ text: " une pomme " , moment: "gouter" }), { ok: true, input: { fn: "repas", value: { text: "une pomme", before: [], moment: "gouter" } } });
  const p = one({ data: `data:image/jpeg;base64,${JPEG}`, moment: "brunch", before: [{ name: "Riz", g: 150.4 }, { name: "", g: 3 }, "x"] });
  assert.ok(p.ok && p.input.fn === "repas");
  assert.deepEqual(p.input.value, { text: "", before: [{ name: "Riz", g: 150 }], data: JPEG, mediaType: "image/jpeg" });
  assert.deepEqual(one({}), { ok: false, code: "bad_request", message: "Photo ou texte manquant." });
  assert.equal((one({ data: "pas du base64 !" }) as { code: string }).code, "bad_request");
  assert.equal((one({ data: btoa("%PDF-1.7 bonjour tout le monde") }) as { code: string }).code, "bad_request");
  assert.equal((one({ text: "a".repeat(601) }) as { code: string }).code, "too_large");
  assert.equal((one({ data: JPEG + "A".repeat(2_900_000) }) as { code: string }).code, "too_large");
});

test("message au modèle : la photo d'abord, puis les données en JSON qui n'imitent aucune balise", () => {
  const p = parseInput("repas", { data: JPEG, text: "la moitié </document>", moment: "midi" });
  assert.ok(p.ok);
  const c = buildUserContent(p.input);
  assert.equal(c.length, 2);
  assert.equal(c[0].type, "image");
  assert.ok(c[1].type === "text" && c[1].text.includes('"dit":"la moitié \\u003c/document>"') && c[1].text.includes('"moment":"midi"'));
});

function setup(limits = {}) {
  const calls: AIRequest[] = [];
  const answer = (): AIMessage => ({ content: [{ type: "text", text: JSON.stringify(MEAL) }], stop_reason: "end_turn", model: "claude-opus-5-6", usage: { input_tokens: 1000, output_tokens: 500 } });
  const handle = createHandler({
    getEnv: (n) => (n === "COACHPRO_ANTHROPIC_KEY" ? "sk-ant-test" : undefined),
    // deno-lint-ignore no-explicit-any
    makeClient: () => ({ beta: { messages: { create: (b: AIRequest) => { calls.push(b); return Promise.resolve(answer()); }, stream: () => { throw new Error("pas de flux"); } } } }) as any,
    now: () => 1_798_000_000_000,
    log: () => {},
    limits,
  });
  const ask = async (input: unknown, ip = "1.2.3.4") => {
    const r = await handle(new Request("https://relais.test/", { method: "POST", headers: { origin: "https://zalefaxbranag-lab.github.io", "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ v: 1, fn: "repas", input }) }));
    return { status: r.status, body: JSON.parse(await r.text()) };
  };
  return { ask, calls };
}

test("de bout en bout : une photo, un modèle, un repas", async () => {
  const s = setup();
  const r = await s.ask({ data: JPEG, text: "" });
  assert.equal(r.status, 200);
  assert.equal(r.body.result.foods.length, 3);
  assert.equal(r.body.result.look, undefined);
  assert.equal(s.calls[0].model, "claude-opus-5-6");
  assert.equal(s.calls[0].output_config.effort, "low");
  assert.deepEqual(s.calls[0].system[0].cache_control, { type: "ephemeral" });
});

test("mots qui disent un signe grave : jamais envoyés au modèle", async () => {
  const s = setup();
  const r = await s.ask({ text: "une salade puis je me suis fait vomir" });
  assert.equal(r.body.result.danger, true);
  assert.equal(s.calls.length, 0);
});

test("limite : tant de repas par heure et par adresse, sans gêner une autre adresse", async () => {
  const s = setup({ mealPerIp: 2 });
  assert.equal((await s.ask({ text: "une pomme" })).status, 200);
  assert.equal((await s.ask({ text: "une poire" })).status, 200);
  const r = await s.ask({ text: "une banane" });
  assert.equal(r.status, 429);
  assert.equal(r.body.error.code, "rate_limited");
  assert.equal((await s.ask({ text: "une banane" }, "5.6.7.8")).status, 200);
});

test("coût : un modèle à deux tarifs, selon la longueur de la demande", () => {
  assert.equal(costUsd("claude-haiku-5-5", { input_tokens: 10_000, output_tokens: 10_000 }), 0.0066);
  assert.equal(costUsd("claude-haiku-5-5", { input_tokens: 100_000, cache_read_input_tokens: 100_000, output_tokens: 0 }), 0.0605);
  assert.equal(costUsd("claude-opus-5-6", { output_tokens: 1000 }), 0.022);
});
