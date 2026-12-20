/* Élan — service worker.
   Règle d'or : il n'utilise et ne supprime QUE les caches dont le nom commence par « elan1- ». Une autre app de la
   même origine (zalefaxbranag-lab.github.io) a les siens : on n'y touche jamais. Si un autre service worker vide nos
   caches, on se replie sur le réseau et on remet en cache au passage. */
// <precache> (écrit par tools/sw-manifest.mjs : ne pas modifier à la main)
const BUILD = "c54f0b9d13ea";
const FILES = [
  "./",
  "fonts/inter-tight.woff2",
  "fonts/inter.woff2",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "index.html",
  "manifest.webmanifest",
  "src/app.js",
  "src/boot.js",
  "src/config.js",
  "src/domain/exercises.js",
  "src/domain/health.js",
  "src/domain/nutrition.js",
  "src/domain/program.js",
  "src/domain/templates.js",
  "src/domain/zones.js",
  "src/engine/agenda.js",
  "src/engine/metrics.js",
  "src/engine/progression.js",
  "src/engine/readiness.js",
  "src/engine/session.js",
  "src/engine/util.js",
  "src/lib/audio.js",
  "src/lib/busy.js",
  "src/lib/csv.js",
  "src/lib/dates.js",
  "src/lib/format.js",
  "src/lib/haptics.js",
  "src/lib/html.js",
  "src/lib/idb.js",
  "src/lib/ids.js",
  "src/lib/nav.js",
  "src/lib/rng.js",
  "src/lib/store.js",
  "src/lib/types.js",
  "src/lib/update.js",
  "src/theme-early.js",
  "src/ui/charts.js",
  "src/ui/components.js",
  "src/ui/icon-data.js",
  "src/ui/icons.js",
  "src/ui/screen.js",
  "src/ui/sheet.js",
  "src/ui/theme.js",
  "src/views/coach/activity.js",
  "src/views/coach/assign.js",
  "src/views/coach/autopilot.js",
  "src/views/coach/badges.js",
  "src/views/coach/checkin.js",
  "src/views/coach/client.js",
  "src/views/coach/clients.js",
  "src/views/coach/coach-a.css",
  "src/views/coach/coach-b.css",
  "src/views/coach/editor.js",
  "src/views/coach/import.js",
  "src/views/coach/invite.js",
  "src/views/coach/programs.js",
  "src/views/coach/queue.js",
  "src/views/coach/settings.js",
  "src/views/coach/shell.js",
  "src/views/shared/demo-bar.js",
  "src/views/shared/entry.js",
  "src/views/shared/legal.js",
  "src/views/shared/live-controls.js",
  "src/views/shared/personalize.js",
  "src/views/shared/presentation.js",
  "src/views/shared/spaces.js",
  "src/views/shared/window.js",
  "src/views/student/assistant.js",
  "src/views/student/cycle.js",
  "src/views/student/dictation.js",
  "src/views/student/health.js",
  "src/views/student/onboarding.js",
  "src/views/student/privacy.js",
  "src/views/student/progress.js",
  "src/views/student/readiness.js",
  "src/views/student/session.js",
  "src/views/student/sessions.js",
  "src/views/student/settings.js",
  "src/views/student/shell.js",
  "src/views/student/student-a.css",
  "src/views/student/student-b.css",
  "src/views/student/thread.js",
  "src/views/student/today.js",
  "src/views/student/weekly.js",
  "styles.css",
  "vendor/hooks.mjs",
  "vendor/htm.mjs",
  "vendor/preact.mjs",
];
// </precache>
const CACHE = `elan1-${BUILD}`;
const KNOWN = new Set(FILES.map(f => new URL(f, self.registration.scope).href));
const INDEX = new URL("index.html", self.registration.scope).href;

self.addEventListener("install", event => {
  event.waitUntil(precache());
});
async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES.map(f => new Request(f, { cache: "reload" })));
}

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("elan1-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  const type = event.data && event.data.type;
  if (type === "skip") self.skipWaiting();
  else if (type === "warm") event.waitUntil(warm());
});
/** Remet en cache ce qui manque (sans échouer si le réseau manque). */
async function warm() {
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const f of FILES) if (!(await cache.match(new URL(f, self.registration.scope).href))) missing.push(f);
  await Promise.allSettled(missing.map(f => cache.add(new Request(f, { cache: "reload" }))));
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return; // IA, etc. : réseau
  if (req.mode === "navigate") { event.respondWith(page(req)); return; }
  event.respondWith(asset(req, url));
});

/** Pages : l'app (index.html) depuis le cache, sinon le réseau. */
async function page(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(INDEX);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(INDEX, res.clone()).catch(() => {});
    return res;
  } catch {
    return new Response("<!doctype html><meta charset=utf-8><title>Élan</title><p style='font-family:system-ui;padding:24px'>Hors ligne. Ouvre l'app une fois avec Internet pour l'installer sur cet appareil.</p>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
}
/** Fichiers de l'app : cache d'abord ; si absent, réseau et remise en cache. */
async function asset(req, url) {
  const key = url.origin + url.pathname;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok && KNOWN.has(key)) cache.put(key, res.clone()).catch(() => {});
    return res;
  } catch {
    return Response.error();
  }
}
