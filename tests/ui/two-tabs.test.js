// @ts-check
// Deux onglets sur la même démo (navigateur réel, Playwright) : invitation créée en A, lien ouvert en B, l'élève
// arrive en B, puis A écrit. L'arrivée doit rester rangée, et A doit la voir. Variante : messages entre onglets
// perdus (onglet A sans BroadcastChannel) : la révision rangée protège quand même.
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
// Attentes toutes bornées : lancement 60 s au plus (sinon tests sautés), fermeture 20 s, 120 s par test.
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
/** Vrai si le navigateur manque : le test est alors marqué « sauté ». @param {any} t */
const missing = t => { if (browser && site) return false; t.skip("Playwright/Chromium indisponible"); return true; };

/** @param {any} ctx */
async function newContext(ctx) {
  await ctx.route(/supabase\.co|anthropic/, (/** @type {any} */ r) => r.abort());
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (/** @type {string} */ t) => { /** @type {any} */ (window).__copied = t; } }, configurable: true });
  });
}
/** Invitation de « Sam » créée dans l'écran Inviter ; renvoie le lien copié. @param {any} A */
async function invite(A) {
  await A.goto(`${site?.url}#/coach/inviter`);
  await A.waitForSelector(".cc-inv", { timeout: 20000 });
  await A.getByLabel(/Prénom/).first().fill("Sam");
  await A.locator(".cc-inv-cta .btn.primary").first().click();
  await A.waitForURL(/inviter\?eleve=/, { timeout: 15000 });
  await A.getByRole("button", { name: /Copier le lien/ }).click();
  await A.waitForFunction(() => !!(/** @type {any} */ (window).__copied));
  return /** @type {string} */ (await A.evaluate(() => /** @type {any} */ (window).__copied));
}
/** L'élève arrive dans B (écriture de B sur sa fiche). @param {any} B */
const arrive = B => B.evaluate(async () => {
  const { store, setClient } = await import("./src/lib/store.js");
  const id = store.get().me.clientId;
  store.update("Arrivée", w => setClient(w, id, c => ({ ...c, firstName: "Sam", invite: { ...(/** @type {any} */ (c).invite || {}), joinedAt: Date.now() } })), { undoable: false });
  await store.flush();
  return id;
});
/** @param {any} P @param {string} v */
const mark = (P, v) => P.evaluate(async (/** @type {string} */ v) => {
  const { store } = await import("./src/lib/store.js");
  const ok = !!store.update(`Marque ${v}`, w => ({ ...w, testMark: v }));
  await store.flush();
  return ok;
}, v);
/** Ce qui est rangé dans IndexedDB. @param {any} P @param {string} id */
const stored = (P, id) => P.evaluate(async (/** @type {string} */ id) => {
  const { idbReadWorld } = await import("./src/lib/idb.js");
  const r = await idbReadWorld("demo");
  const c = (r.world?.clients || []).find((/** @type {any} */ x) => x.id === id);
  return { mark: r.world?.testMark || null, joined: !!c?.invite?.joinedAt };
}, id);
/** Ce que l'onglet a en mémoire (ce que montre l'écran). @param {any} P @param {string} id */
const shown = (P, id) => P.evaluate(async (/** @type {string} */ id) => {
  const { store } = await import("./src/lib/store.js");
  const c = store.get().clients.find(x => x.id === id);
  return { mark: /** @type {any} */ (store.get()).testMark || null, joined: !!(/** @type {any} */ (c)?.invite?.joinedAt) };
}, id);
const sleep = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));
/** Attend (5 s au plus) que `ok` soit vrai ; renvoie sa dernière réponse. @param {() => Promise<boolean>} ok */
async function until(ok) {
  for (let i = 0; i < 50; i++) { if (await ok()) return true; await sleep(100); }
  return false;
}

test("invitation en A, arrivée en B, écriture en A : l'arrivée reste, A la voit", { timeout: 120000 }, async t => {
  if (missing(t)) return;
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, locale: "fr-FR", timezoneId: "Europe/Paris" });
  await newContext(ctx);
  const A = await ctx.newPage();
  const link = await invite(A);
  assert.match(link, /#\/rejoindre\?.*j=/);
  const B = await ctx.newPage();
  await B.goto(link);
  await B.waitForURL(/#\/eleve/, { timeout: 20000 });
  await A.waitForSelector(".tab-guard", { timeout: 5000 }); // A : « Ouvert dans un autre onglet »
  const id = await arrive(B);
  assert.equal(await until(async () => (await shown(A, id)).joined), true, "A suit les écritures de B sans recharger");
  await A.getByRole("button", { name: "Utiliser ici" }).click();
  await A.waitForSelector(".tab-guard", { state: "detached", timeout: 5000 });
  await B.waitForSelector(".tab-guard", { timeout: 5000 }); // B passe en lecture seule
  assert.equal(await mark(A, "A"), true, "A reprend la main et écrit");
  assert.deepEqual(await stored(A, id), { mark: "A", joined: true });
  assert.deepEqual(await shown(A, id), { mark: "A", joined: true });
  // B, en arrière-plan, ne suit plus ; revenu, « Utiliser ici » montre d'emblée la dernière version.
  assert.equal(await until(async () => (await shown(B, id)).mark === "A"), true, "B suit A");
  await B.evaluate(() => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }));
  assert.equal(await mark(A, "A2"), true);
  await sleep(300);
  await B.evaluate(async () => {
    delete (/** @type {any} */ (document)).visibilityState;
    const { store } = await import("./src/lib/store.js");
    /** @type {any} */ (window).__shown = []; // ce que l'écran a sous les yeux quand B reprend la main
    store.onTabs(() => { if (!store.passive) /** @type {any} */ (window).__shown.push(/** @type {any} */ (store.get()).testMark); });
  });
  await B.getByRole("button", { name: "Utiliser ici" }).click();
  await B.waitForSelector(".tab-guard", { state: "detached", timeout: 5000 });
  assert.deepEqual(await B.evaluate(() => /** @type {any} */ (window).__shown), ["A2"], "B montre la dernière version dès la reprise");
  await ctx.close();
});

test("messages entre onglets perdus : l'écriture de A (monde périmé) ne fait pas disparaître l'arrivée", { timeout: 120000 }, async t => {
  if (missing(t)) return;
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, locale: "fr-FR", timezoneId: "Europe/Paris" });
  await newContext(ctx);
  const A = await ctx.newPage();
  await A.addInitScript(() => {
    /** @type {any} */ (window).BroadcastChannel = class { postMessage() {} close() {} addEventListener() {} set onmessage(_v) {} };
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (!String(k).endsWith(".tabs")) set.call(this, k, v); };
  });
  const link = await invite(A);
  const B = await ctx.newPage();
  await B.goto(link);
  await B.waitForURL(/#\/eleve/, { timeout: 20000 });
  const id = await arrive(B);
  assert.equal(await mark(A, "A"), true, "A n'a rien reçu : il écrit sur sa version");
  assert.deepEqual(await stored(B, id), { mark: "A", joined: true }, "les deux écritures sont rangées");
  assert.deepEqual(await shown(A, id), { mark: "A", joined: true }, "A a relu la version de B");
  await ctx.close();
});
