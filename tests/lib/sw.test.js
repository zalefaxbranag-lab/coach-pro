// @ts-check
// Service worker : seules la racine du scope et index.html sont servies comme l'app ; on ne range comme index.html
// qu'une vraie page HTML (jamais une icône ouverte seule, ni une page de docs publiée sous le scope).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
/** Garde-fou : un test qui attendrait sans fin échoue en 10 s au lieu de bloquer la suite. */
const T = { timeout: 10000 };

const SRC = readFileSync(new URL("../../sw.js", import.meta.url), "utf8");
const SCOPE = "https://exemple.test/coach-pro/";
const INDEX = `${SCOPE}index.html`;

/** Charge sw.js dans un faux contexte de service worker. @param {(url: string) => Response} net */
function boot(net) {
  /** @type {Record<string, Function>} */
  const on = {};
  /** @type {Map<string, Response>} */
  const store = new Map();
  /** @type {{ url: string, init: any }[]} */
  const fetched = [];
  const cache = {
    /** @param {string} k */ match: async k => store.get(typeof k === "string" ? k : /** @type {any} */ (k).url)?.clone(),
    /** @param {string} k @param {Response} r */ put: async (k, r) => { store.set(k, r); },
    addAll: async () => {}, add: async () => {},
  };
  const self = {
    registration: { scope: SCOPE },
    location: { origin: "https://exemple.test" },
    clients: { claim: async () => {} },
    skipWaiting() {},
    /** @param {string} type @param {Function} fn */ addEventListener(type, fn) { on[type] = fn; },
  };
  const ctx = vm.createContext({
    self, URL, Request, Response, Promise, Set, console,
    caches: { open: async () => cache, keys: async () => [], delete: async () => true },
    /** @param {any} req @param {any} [init] */
    fetch: async (req, init) => { const url = typeof req === "string" ? req : req.url; fetched.push({ url, init }); return net(url); },
  });
  vm.runInContext(SRC, ctx);
  /** @param {string} url @param {string} [mode] */
  async function nav(url, mode = "navigate") {
    /** @type {Promise<Response>|null} */
    let answer = null;
    on.fetch({ request: { method: "GET", url, mode }, respondWith: (/** @type {Promise<Response>} */ p) => { answer = p; } });
    return answer ? await answer : null; // null : le navigateur va au réseau lui-même
  }
  return { nav, store, fetched };
}
const html = () => new Response("<!doctype html><div id=app></div>", { headers: { "Content-Type": "text/html; charset=utf-8" } });
const png = () => new Response("PNG", { headers: { "Content-Type": "image/png" } });

test("une icône ouverte seule ou une page de docs n'est jamais servie ni rangée comme l'app", T, async () => {
  const sw = boot(url => (url.endsWith(".png") ? png() : html()));
  assert.equal(await sw.nav(`${SCOPE}icons/icon-192.png`), null, "réseau, sans le SW");
  assert.equal(await sw.nav(`${SCOPE}docs/guide.html`), null);
  assert.equal(sw.store.size, 0, "rien en cache");
});

test("l'app (racine, index.html, avec ou sans ?…) : index.html demandé sans cache HTTP, rangé s'il est bien du HTML", T, async () => {
  const sw = boot(() => html());
  const res = await sw.nav(`${SCOPE}?j=ABC`);
  assert.ok(res && (res.headers.get("Content-Type") || "").includes("text/html"));
  assert.deepEqual(sw.fetched.map(f => [f.url, f.init?.cache]), [[INDEX, "reload"]]);
  assert.ok(sw.store.has(INDEX));
  const again = await sw.nav(`${SCOPE}index.html`);
  assert.ok(again);
  assert.equal(sw.fetched.length, 1, "la 2e fois : depuis le cache");
});

test("une réponse qui n'est pas du HTML (ou redirigée) n'est pas rangée comme index.html", T, async () => {
  const sw = boot(() => png());
  await sw.nav(SCOPE);
  assert.equal(sw.store.size, 0);
  const sw2 = boot(() => { const r = html(); Object.defineProperty(r, "redirected", { value: true }); return r; });
  await sw2.nav(SCOPE);
  assert.equal(sw2.store.size, 0);
});

test("hors ligne et rien en cache : page lisible, pas d'écran vide", T, async () => {
  const sw = boot(() => { throw new TypeError("Failed to fetch"); });
  const res = await sw.nav(SCOPE);
  assert.ok(res);
  assert.equal(res.status, 503);
  assert.match(await res.text(), /Hors ligne/);
});
