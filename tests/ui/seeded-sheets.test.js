// @ts-check
// Feuilles préremplies (navigateur réel, Playwright) : le champ arrive dans la page DÉJÀ rempli. Un préremplissage par
// useEffect laissait une image avec un champ vide et « Envoyer » grisé ; le parcours C23 l'a attrapé (« Relancer »).
// Un MutationObserver note la valeur de chaque champ au moment même où il entre dans la page.
// Sauté si Playwright ou Chromium manque (NODE_PATH doit mener au module playwright).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { serve } from "../../tools/serve.mjs";

/** @type {any} */
let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { /* absent : tests sautés */ }
/** @type {any} */
let browser = null;
/** @type {{ server: import("node:http").Server, url: string }|null} */
let site = null;
before(async () => {
  if (!chromium) return;
  try { browser = await chromium.launch({ timeout: 60000 }); } catch { browser = null; return; }
  for (let i = 0; i < 3 && !site; i++) {
    try { site = await serve({ port: 20000 + Math.floor(Math.random() * 40000) }); } catch { /* port pris : un autre */ }
  }
}, { timeout: 90000 });
after(async () => {
  await Promise.race([browser?.close(), new Promise(r => setTimeout(r, 20000).unref())]);
  site?.server.closeAllConnections?.();
  site?.server.close();
}, { timeout: 30000 });
/** @param {any} t */
const missing = t => { if (browser && site) return false; t.skip("Playwright/Chromium indisponible"); return true; };

/** Page de la démo coach sur `route`, avec le relevé des champs à leur entrée dans la page. @param {string} route */
async function open(route) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/supabase\.co|anthropic/, (/** @type {any} */ r) => r.abort());
  const P = await ctx.newPage();
  await P.goto(`${site?.url}#/`);
  await P.getByRole("button", { name: "Voir la démo" }).click({ timeout: 20000 });
  await P.getByRole("button", { name: /Côté coach/ }).click();
  const enter = P.getByRole("button", { name: /Entrer avec Léa Martin/ });
  if (await enter.waitFor({ timeout: 5000 }).then(() => true, () => false)) await enter.click();
  await P.waitForFunction(() => location.hash.startsWith("#/coach"), null, { timeout: 15000 });
  await P.evaluate(r => { location.hash = r; }, `#${route}`);
  await P.waitForFunction(r => location.hash === r, `#${route}`, { timeout: 10000 });
  await P.evaluate(() => {
    /** @type {any} */ (window).__first = [];
    new MutationObserver(recs => {
      for (const r of recs) for (const n of r.addedNodes) {
        if (!(n instanceof Element)) continue;
        const list = n.matches("input, textarea") ? [n] : [...n.querySelectorAll("input, textarea")];
        for (const f of list) {
          const el = /** @type {HTMLInputElement|HTMLTextAreaElement} */ (f);
          /** @type {any} */ (window).__first.push({ label: el.getAttribute("aria-label") || "", auto: el.getAttribute("autocomplete") || "", value: el.value });
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  return { ctx, P };
}
/** @param {any} P @returns {Promise<{ label: string, auto: string, value: string }[]>} */
const firsts = P => P.evaluate(() => /** @type {any} */ (window).__first);

test("« Relancer » un paiement : le message est déjà là quand la feuille s'ouvre", { timeout: 120000 }, async t => {
  if (missing(t)) return;
  const { ctx, P } = await open("/coach/activite");
  try {
    await P.getByRole("button", { name: /^Relancer$/ }).first().click();
    const box = P.getByRole("textbox", { name: "Message" });
    await box.waitFor({ timeout: 10000 });
    const seen = (await firsts(P)).filter(f => f.label === "Message");
    assert.ok(seen.length >= 1, "champ « Message » jamais vu entrer dans la page");
    assert.ok(seen[0].value.trim().length > 20, `message à l'entrée dans la page : « ${seen[0].value} »`);
    assert.equal(await P.getByRole("button", { name: /^Envoyer$/ }).isEnabled(), true);
  } finally { await ctx.close(); }
});

test("« Modifier mon profil » : prénom et nom déjà remplis à l'ouverture", { timeout: 120000 }, async t => {
  if (missing(t)) return;
  const { ctx, P } = await open("/coach/moi/profil"); // Moi › la carte en haut
  try {
    await P.getByRole("button", { name: /Modifier mon profil/ }).click();
    await P.locator("input[autocomplete='given-name']").waitFor({ timeout: 10000 });
    const given = (await firsts(P)).find(f => f.auto === "given-name");
    assert.ok(given, "champ « Prénom » jamais vu entrer dans la page");
    assert.ok(given.value.trim().length > 0, "prénom vide à l'entrée dans la page");
    assert.equal(given.value, await P.locator("input[autocomplete='given-name']").inputValue(), "le prénom a changé après l'ouverture");
  } finally { await ctx.close(); }
});
