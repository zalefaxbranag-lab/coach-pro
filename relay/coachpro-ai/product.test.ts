/** Un code-barres → la fiche publique du produit : code vérifié, fiche nettoyée, rien sur la personne. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProducts, PRODUCT_AGENT, PRODUCT_URL, productCode, productOf } from "./product.ts";

const YOGURT = { code: "3017620422003", product: {
  product_name_fr: "yaourt nature", brands: "Marque A, Groupe B", quantity: "4 x 125 g", serving_size: "1 pot (125 g)",
  nutriments: { "energy-kj_100g": 259, "energy-kcal_100g": 62, proteins_100g: 4.1, carbohydrates_100g: 4.8, fat_100g: "3,0", fiber_100g: 0 },
} };
const fake = (reply: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
  const seen: { url: string; init?: RequestInit }[] = [];
  const f = ((url: string | URL | Request, init?: RequestInit) => { seen.push({ url: String(url), init }); return Promise.resolve().then(() => reply(String(url), init)); }) as typeof fetch;
  return { f, seen };
};
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

test("un vrai code de produit : clé de contrôle juste, 8, 12 ou 13 chiffres", () => {
  assert.equal(productCode("3017620422003"), "3017620422003");
  assert.equal(productCode(" 3017 6204 22003 "), "3017620422003");
  assert.equal(productCode("036000291452"), "0036000291452", "UPC-A sur 13 chiffres");
  assert.equal(productCode("96385074"), "96385074");
  for (const bad of ["3017620422004", "301762042200", "", "abc", null, 3017620422003, "../../etc", "3017620422003?x=1"]) assert.equal(productCode(bad), null, String(bad));
});

test("la fiche : nom, marque, valeurs pour 100 g, pot, poids du paquet", () => {
  assert.deepEqual(productOf("3017620422003", YOGURT), {
    found: true, code: "3017620422003", name: "Yaourt nature", brand: "Marque A", unit: "g", values: { kcal: 62, protein: 4.1, carbs: 4.8, fat: 3 }, portion: 125, piece: "1 pot", net: 500, holds: true,
  });
});

test("une fiche qui se contredit, incomplète ou vide se dit telle quelle", () => {
  const with_ = (n: Record<string, unknown>, o: Record<string, unknown> = {}) => productOf("1", { product: { ...YOGURT.product, ...o, nutriments: { ...YOGURT.product.nutriments, ...n } } });
  assert.equal(with_({ fat_100g: 30 })?.holds, false, "les nutriments ne donnent pas cette énergie");
  assert.equal(with_({ "energy-kj_100g": 62 })?.holds, false, "kJ et kcal se contredisent");
  assert.equal(with_({ proteins_100g: undefined })?.values.protein, null);
  assert.equal(with_({ proteins_100g: undefined })?.holds, false);
  assert.equal(with_({ "energy-kcal_100g": undefined })?.values.kcal, 62, "calculée depuis les kJ");
  assert.equal(with_({ carbohydrates_100g: -4 })?.values.carbs, null);
  assert.equal(with_({}, { quantity: "33 cl", serving_size: "" })?.unit, "ml");
  assert.equal(with_({}, { quantity: "33 cl", serving_size: "" })?.net, 330);
  assert.equal(productOf("1", { product: { nutriments: {} } }), null);
  assert.equal(productOf("1", { status: 0 }), null);
  assert.equal(productOf("1", "x"), null);
});

test("seul le code part, sous un nom de client générique ; la fiche se garde un jour, l'absence une heure", async () => {
  let t = 0;
  const { f, seen } = fake((url) => url.includes("96385074") ? json({ status: 0 }, 404) : json(YOGURT));
  const p = createProducts({ fetch: f, now: () => t });
  assert.equal((await p.find("3017620422003") as { name: string }).name, "Yaourt nature");
  assert.equal(seen[0].url, PRODUCT_URL("3017620422003"));
  const headers = new Headers(seen[0].init?.headers);
  assert.deepEqual([...headers.keys()].sort(), ["accept", "user-agent"]);
  assert.equal(headers.get("user-agent"), PRODUCT_AGENT);
  assert.doesNotMatch(PRODUCT_AGENT, /@|\.(?:com|fr)\b/i);
  await p.find("3017620422003");
  assert.equal(seen.length, 1);
  assert.deepEqual(await p.find("96385074"), { found: false, code: "96385074" });
  t += 2 * 3600_000;
  await p.find("3017620422003");
  await p.find("96385074");
  assert.equal(seen.length, 3, "l'absence se redemande au bout d'une heure, pas la fiche");
  t += 24 * 3600_000;
  await p.find("3017620422003");
  assert.equal(seen.length, 4);
});

test("code faux : refusé sans appel ; base en panne, lente ou illisible : « down », et rien n'est gardé", async () => {
  const none = fake(() => json(YOGURT));
  assert.equal(await createProducts({ fetch: none.f }).find("3017620422004"), "bad");
  assert.equal(none.seen.length, 0);
  let broken = true;
  const flaky = fake(() => broken ? new Response("<html>503</html>", { status: 503 }) : json(YOGURT)), p = createProducts({ fetch: flaky.f });
  assert.equal(await p.find("3017620422003"), "down");
  broken = false;
  assert.equal((await p.find("3017620422003") as { found: boolean }).found, true);
  assert.equal(await createProducts({ fetch: fake(() => new Response("<html>ok</html>")).f }).find("3017620422003"), "down");
  assert.equal(await createProducts({ fetch: fake(() => { throw new TypeError("réseau"); }).f }).find("3017620422003"), "down");
  const slow = fake((_u, init) => new Promise((_ok, no) => init?.signal?.addEventListener("abort", () => no(new Error("coupé")))));
  assert.equal(await createProducts({ fetch: slow.f, waitMs: 5 }).find("3017620422003"), "down");
});
