// Test d'isolement avec l'app perso « Coach » (v15), qui partage l'origine zalefaxbranag-lab.github.io :
// les deux apps servies sous la même origine (/coach/ et /coach-pro/), on utilise Élan (démo, solo, effacement),
// puis on vérifie que rien de la v15 n'a bougé (stockage local, caches, bases IndexedDB, service worker), qu'Élan
// n'a rien créé hors de ses préfixes, et qu'Élan survit quand la v15, en se mettant à jour, vide tous les caches.
// Lecture seule pour la v15 (dossier passé en argument, jamais modifié).
// Usage : NODE_PATH=/usr/local/lib/node_modules_global node tools/isolation.mjs /home/user/coach-repo
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, normalize, extname } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ELAN = fileURLToPath(new URL("..", import.meta.url));
const V15 = process.argv[2];
if (!V15) { console.error("Donne le dossier de la v15."); process.exit(2); }

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".enc": "application/octet-stream" };
const MOUNTS = [["/coach-pro/", ELAN], ["/coach/", V15]];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://x");
    const m = MOUNTS.find(([p]) => url.pathname.startsWith(p));
    if (!m) { res.writeHead(404); res.end(); return; }
    let p = decodeURIComponent(url.pathname.slice(m[0].length)) || "index.html";
    if (p.endsWith("/")) p += "index.html";
    const file = normalize(join(m[1], p));
    if (!file.startsWith(m[1]) || /(^|\/)\.(git|env)/.test(p)) { res.writeHead(403); res.end(); return; }
    if (!(await stat(file)).isFile()) throw new Error();
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;

const checks = [];
const ok = (cond, label, detail = "") => { checks.push({ ok: !!cond, label, detail }); console.log(`${cond ? "✓" : "✗"} ${label}${detail && !cond ? ` — ${detail}` : ""}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris" });
await ctx.route(/supabase\.co|anthropic\.com|garmin\.com/, r => r.abort());
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push(`${page.url()} : ${e}`));

/** État complet du stockage de l'origine, vu depuis la page courante. */
const storageState = () => page.evaluate(async () => {
  const ls = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
  const cacheNames = await caches.keys();
  const cacheEntries = {};
  for (const n of cacheNames) cacheEntries[n] = (await (await caches.open(n)).keys()).map(r => r.url).sort();
  const dbs = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name).sort() : [];
  const regs = (await navigator.serviceWorker.getRegistrations()).map(r => r.scope).sort();
  return { ls, cacheNames: cacheNames.sort(), cacheEntries, dbs, regs };
});
const waitSW = async () => { await page.evaluate(() => navigator.serviceWorker.ready).catch(() => {}); await page.waitForTimeout(800); };

// 1. La v15 s'installe et vit sa vie (données de test dans ses propres clés).
await page.goto(`${ORIGIN}/coach/`);
await waitSW();
await page.evaluate(() => {
  localStorage.setItem("coach.isolation-test", JSON.stringify({ kg: 84.5, at: 1 }));
  localStorage.setItem("coach.swr", localStorage.getItem("coach.swr") || "1");
});
await page.reload();
await waitSW();
const v15Before = await storageState();
ok(v15Before.regs.some(s => s.endsWith("/coach/")), "la v15 a son service worker (/coach/)");
ok(v15Before.cacheNames.includes("coach-v15"), "la v15 a son cache coach-v15");

// 2. Élan : démo coach, app élève, mode solo, puis effacement de la démo.
await page.goto(`${ORIGIN}/coach-pro/index.html#/coach`);
await page.waitForFunction(() => !document.querySelector(".boot"), null, { timeout: 20000 }).catch(() => {});
await waitSW();
await page.evaluate(() => { location.hash = "#/eleve"; });
await page.waitForTimeout(800);
await page.evaluate(() => { location.hash = "#/solo"; });
await page.waitForTimeout(800);
const elanState = await storageState();
const foreignLs = Object.keys(elanState.ls).filter(k => !k.startsWith("elan1.") && !(k in v15Before.ls));
ok(foreignLs.length === 0, "Élan ne crée aucune clé locale hors « elan1. »", foreignLs.join(", "));
const foreignCaches = elanState.cacheNames.filter(n => !n.startsWith("elan1-") && !v15Before.cacheNames.includes(n));
ok(foreignCaches.length === 0, "Élan ne crée aucun cache hors « elan1- »", foreignCaches.join(", "));
const foreignDbs = elanState.dbs.filter(n => !n.startsWith("elan1") && !v15Before.dbs.includes(n));
ok(foreignDbs.length === 0, "Élan ne crée aucune base IndexedDB hors « elan1 »", foreignDbs.join(", "));
ok(elanState.regs.some(s => s.endsWith("/coach-pro/")), "Élan a son propre service worker (/coach-pro/)");
ok(elanState.cacheNames.some(n => n.startsWith("elan1-")), "Élan a son cache elan1-");

// Effacement complet d'Élan par son propre code (store.wipe), s'il existe.
const wiped = await page.evaluate(async () => {
  try {
    const { store } = await import("/coach-pro/src/lib/store.js");
    if (typeof store.wipe === "function") { await store.wipe(); return true; }
  } catch { /* rien */ }
  return false;
});
ok(wiped, "l'effacement d'Élan a tourné");

// 3. Retour sur la v15 : rien n'a bougé.
await page.goto(`${ORIGIN}/coach/`);
await waitSW();
const v15After = await storageState();
const changed = Object.keys(v15Before.ls).filter(k => v15After.ls[k] !== v15Before.ls[k]);
ok(changed.length === 0, "les clés de la v15 sont intactes", changed.join(", "));
ok(JSON.stringify(v15After.cacheEntries["coach-v15"]) === JSON.stringify(v15Before.cacheEntries["coach-v15"]), "le cache de la v15 est intact");
ok(v15Before.dbs.every(n => v15After.dbs.includes(n)), "les bases IndexedDB de la v15 sont là", v15Before.dbs.filter(n => !v15After.dbs.includes(n)).join(", "));
ok(v15After.regs.some(s => s.endsWith("/coach/")), "le service worker de la v15 est toujours là");
const v15Controlled = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL || "");
ok(v15Controlled.includes("/coach/sw.js"), "la page v15 est servie par SON service worker", v15Controlled);

// 4. La v15 vide tous les caches qui ne sont pas les siens (son code actuel, à chaque mise à jour) : Élan survit.
await page.evaluate(async () => { for (const k of await caches.keys()) if (k !== "coach-v15") await caches.delete(k); });
await page.goto(`${ORIGIN}/coach-pro/index.html#/coach`);
await page.waitForFunction(() => !document.querySelector(".boot"), null, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1500);
const okOnline = await page.evaluate(() => !!document.querySelector("#app") && !document.querySelector(".boot") && document.body.innerText.length > 50);
ok(okOnline, "Élan s'ouvre en ligne après le vidage de ses caches");
await page.waitForTimeout(2500); // laisse le service worker remettre en cache
await ctx.setOffline(true);
await page.reload().catch(() => {});
await page.waitForFunction(() => !document.querySelector(".boot"), null, { timeout: 20000 }).catch(() => {});
await page.waitForTimeout(1200);
const okOffline = await page.evaluate(() => document.body.innerText.length > 50);
ok(okOffline, "Élan s'ouvre hors ligne ensuite (caches reconstitués)");
await ctx.setOffline(false);

const elanCtrl = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL || "");
ok(elanCtrl.includes("/coach-pro/sw.js"), "la page Élan est servie par SON service worker", elanCtrl);
ok(errors.length === 0, "aucune erreur JavaScript", errors.slice(0, 5).join(" | "));

await browser.close();
server.close();
const failed = checks.filter(c => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} vérifications réussies`);
process.exit(failed ? 1 : 0);
