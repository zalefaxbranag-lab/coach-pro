/* Élan — service worker.
   Règle d'or : il n'utilise et ne supprime QUE les caches dont le nom commence par « elan1- ». Une autre app de la
   même origine (zalefaxbranag-lab.github.io) a les siens : on n'y touche jamais. Si un autre service worker vide nos
   caches, on se replie sur le réseau et on remet en cache au passage. */
// <precache> (écrit par tools/sw-manifest.mjs : ne pas modifier à la main)
const BUILD = "580c457022f5";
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
  "src/ai/accident-read.js",
  "src/ai/actions.js",
  "src/ai/coach-know.js",
  "src/ai/define.js",
  "src/ai/fallback.js",
  "src/ai/faq-fears.js",
  "src/ai/faq-kit.js",
  "src/ai/faq-linked.js",
  "src/ai/faq-more.js",
  "src/ai/faq-read.js",
  "src/ai/faq-with.js",
  "src/ai/faq-words.js",
  "src/ai/faq.js",
  "src/ai/habit-read.js",
  "src/ai/health-read.js",
  "src/ai/heavy-answers.js",
  "src/ai/heavy-read.js",
  "src/ai/hints.js",
  "src/ai/ladder-read.js",
  "src/ai/low-read.js",
  "src/ai/nights.js",
  "src/ai/pains.js",
  "src/ai/pregnancy-read.js",
  "src/ai/relay.js",
  "src/ai/run-on.js",
  "src/ai/safety.js",
  "src/ai/spoken.js",
  "src/ai/sports.js",
  "src/ai/stop-screen.js",
  "src/ai/tape-read.js",
  "src/ai/tidy.js",
  "src/ai/violence-read.js",
  "src/ai/weigh-read.js",
  "src/app.js",
  "src/boot.js",
  "src/config.js",
  "src/demo/live.js",
  "src/demo/meals.js",
  "src/demo/personas.js",
  "src/demo/programs.js",
  "src/demo/simulate.js",
  "src/domain/beginner.js",
  "src/domain/body.js",
  "src/domain/cycle-day.js",
  "src/domain/drawings.js",
  "src/domain/effort.js",
  "src/domain/exercises.js",
  "src/domain/habits.js",
  "src/domain/health.js",
  "src/domain/howto.js",
  "src/domain/meal-ideas.js",
  "src/domain/meal-same.js",
  "src/domain/measures.js",
  "src/domain/muscles.js",
  "src/domain/nutrition.js",
  "src/domain/plausible.js",
  "src/domain/pregnancy.js",
  "src/domain/program.js",
  "src/domain/sport-words.js",
  "src/domain/templates.js",
  "src/domain/zones.js",
  "src/engine/accident-replies.js",
  "src/engine/agenda.js",
  "src/engine/alerts.js",
  "src/engine/arrival.js",
  "src/engine/asks-day.js",
  "src/engine/autopilot.js",
  "src/engine/bilan-asks.js",
  "src/engine/birth-news.js",
  "src/engine/care-now.js",
  "src/engine/care-plan.js",
  "src/engine/care.js",
  "src/engine/charges.js",
  "src/engine/checkin.js",
  "src/engine/coach-day.js",
  "src/engine/commands.js",
  "src/engine/cycle-effect.js",
  "src/engine/cycle.js",
  "src/engine/day-replies.js",
  "src/engine/day-topics.js",
  "src/engine/decisions.js",
  "src/engine/detour.js",
  "src/engine/dose.js",
  "src/engine/erased.js",
  "src/engine/exam.js",
  "src/engine/excused.js",
  "src/engine/fiche.js",
  "src/engine/follow.js",
  "src/engine/food-talk.js",
  "src/engine/food-week.js",
  "src/engine/food.js",
  "src/engine/forfait.js",
  "src/engine/formule.js",
  "src/engine/fuseau.js",
  "src/engine/game.js",
  "src/engine/habits.js",
  "src/engine/hard-replies.js",
  "src/engine/health-week.js",
  "src/engine/heavy-replies.js",
  "src/engine/hier.js",
  "src/engine/hurt.js",
  "src/engine/index.js",
  "src/engine/left-open.js",
  "src/engine/max.js",
  "src/engine/meal-fit.js",
  "src/engine/meal-plan.js",
  "src/engine/meals-again.js",
  "src/engine/measures.js",
  "src/engine/metrics.js",
  "src/engine/months.js",
  "src/engine/move-ask.js",
  "src/engine/muscles.js",
  "src/engine/names.js",
  "src/engine/noted-by.js",
  "src/engine/noted-plan.js",
  "src/engine/nutrition.js",
  "src/engine/ops.js",
  "src/engine/pain-replies.js",
  "src/engine/pains.js",
  "src/engine/pause.js",
  "src/engine/payments.js",
  "src/engine/presence.js",
  "src/engine/preview.js",
  "src/engine/program-back.js",
  "src/engine/program-instead.js",
  "src/engine/program-join.js",
  "src/engine/program-words.js",
  "src/engine/progression.js",
  "src/engine/proposals.js",
  "src/engine/queue.js",
  "src/engine/rdv.js",
  "src/engine/reach.js",
  "src/engine/readiness.js",
  "src/engine/records.js",
  "src/engine/reply.js",
  "src/engine/reprise.js",
  "src/engine/retrait.js",
  "src/engine/said.js",
  "src/engine/session.js",
  "src/engine/settle.js",
  "src/engine/seuil.js",
  "src/engine/shared.js",
  "src/engine/short-ask.js",
  "src/engine/silence.js",
  "src/engine/solde.js",
  "src/engine/solo-count.js",
  "src/engine/solo-merge.js",
  "src/engine/state.js",
  "src/engine/subjects.js",
  "src/engine/swap.js",
  "src/engine/team.js",
  "src/engine/trackers.js",
  "src/engine/unsend.js",
  "src/engine/util.js",
  "src/engine/week-said.js",
  "src/engine/weight.js",
  "src/engine/weights.js",
  "src/engine/words.js",
  "src/lib/audio.js",
  "src/lib/busy.js",
  "src/lib/clipboard.js",
  "src/lib/csv.js",
  "src/lib/dates.js",
  "src/lib/device.js",
  "src/lib/elision.js",
  "src/lib/format.js",
  "src/lib/greet.js",
  "src/lib/haptics.js",
  "src/lib/html.js",
  "src/lib/idb.js",
  "src/lib/ids.js",
  "src/lib/link.js",
  "src/lib/links.js",
  "src/lib/memo.js",
  "src/lib/nav.js",
  "src/lib/phone.js",
  "src/lib/photo.js",
  "src/lib/pings.js",
  "src/lib/rng.js",
  "src/lib/scroll.js",
  "src/lib/store.js",
  "src/lib/types.js",
  "src/lib/update-ask.js",
  "src/lib/update.js",
  "src/sync/account.js",
  "src/sync/after.js",
  "src/sync/api.js",
  "src/sync/bytes.js",
  "src/sync/crypt.js",
  "src/sync/db.js",
  "src/sync/engine.js",
  "src/sync/here.js",
  "src/sync/live.js",
  "src/sync/merge.js",
  "src/sync/notice.js",
  "src/sync/proj.js",
  "src/sync/push.js",
  "src/sync/seal-push.js",
  "src/sync/state.js",
  "src/theme-early.js",
  "src/ui/app-overlays.js",
  "src/ui/body-map.js",
  "src/ui/boot-view.js",
  "src/ui/charts.js",
  "src/ui/chunks.js",
  "src/ui/components.js",
  "src/ui/count-up.js",
  "src/ui/enter.js",
  "src/ui/entry-top.js",
  "src/ui/full-height.js",
  "src/ui/icon-data.js",
  "src/ui/icon-food.js",
  "src/ui/icons.js",
  "src/ui/keyboard.js",
  "src/ui/lazy.js",
  "src/ui/linked.js",
  "src/ui/more.js",
  "src/ui/qr.js",
  "src/ui/reveal.js",
  "src/ui/ring.js",
  "src/ui/say.js",
  "src/ui/screen-size.js",
  "src/ui/screen.js",
  "src/ui/sheet-move.js",
  "src/ui/sheet.js",
  "src/ui/theme.js",
  "src/views/coach/activity-chart.js",
  "src/views/coach/activity-data.js",
  "src/views/coach/activity-remind.js",
  "src/views/coach/activity-rows.js",
  "src/views/coach/activity-year.js",
  "src/views/coach/activity.js",
  "src/views/coach/assign.js",
  "src/views/coach/autopilot.js",
  "src/views/coach/away.js",
  "src/views/coach/badges.js",
  "src/views/coach/checkin-step.js",
  "src/views/coach/checkin.js",
  "src/views/coach/client-admin.js",
  "src/views/coach/client-care.js",
  "src/views/coach/client-cycle.js",
  "src/views/coach/client-edit.js",
  "src/views/coach/client-erased.js",
  "src/views/coach/client-habits.js",
  "src/views/coach/client-health.js",
  "src/views/coach/client-infos.js",
  "src/views/coach/client-maxes.js",
  "src/views/coach/client-measures.js",
  "src/views/coach/client-program.js",
  "src/views/coach/client-rules.js",
  "src/views/coach/client-sessions.js",
  "src/views/coach/client-status.js",
  "src/views/coach/client-suivi.js",
  "src/views/coach/client-thread.js",
  "src/views/coach/client-today.js",
  "src/views/coach/client-trends.js",
  "src/views/coach/client-voice.js",
  "src/views/coach/client.js",
  "src/views/coach/clients.js",
  "src/views/coach/coach-a.css",
  "src/views/coach/coach-b.css",
  "src/views/coach/coach-c.css",
  "src/views/coach/editor-drafts.js",
  "src/views/coach/editor-fiche.js",
  "src/views/coach/editor-fields.js",
  "src/views/coach/editor-model.js",
  "src/views/coach/editor-panels.js",
  "src/views/coach/editor-plan.js",
  "src/views/coach/editor-sheets.js",
  "src/views/coach/editor-workspace.js",
  "src/views/coach/editor.js",
  "src/views/coach/elan.js",
  "src/views/coach/event-words.js",
  "src/views/coach/first-names.js",
  "src/views/coach/import-file.js",
  "src/views/coach/import-keep.js",
  "src/views/coach/import-model.js",
  "src/views/coach/import-review.js",
  "src/views/coach/import.js",
  "src/views/coach/invite-data.js",
  "src/views/coach/invite-hello.js",
  "src/views/coach/invite-list.js",
  "src/views/coach/invite-many.js",
  "src/views/coach/invite-peek.js",
  "src/views/coach/invite-send.js",
  "src/views/coach/invite-share.js",
  "src/views/coach/invite-words.js",
  "src/views/coach/invite.js",
  "src/views/coach/kept-days.js",
  "src/views/coach/know.js",
  "src/views/coach/log-edits.js",
  "src/views/coach/log-left.js",
  "src/views/coach/money-parts.js",
  "src/views/coach/money-words.js",
  "src/views/coach/program-back.js",
  "src/views/coach/programs-bits.js",
  "src/views/coach/programs.js",
  "src/views/coach/queue-ai.js",
  "src/views/coach/queue-card.js",
  "src/views/coach/queue-data.js",
  "src/views/coach/queue-detail.js",
  "src/views/coach/queue-drafts.js",
  "src/views/coach/queue-lines.js",
  "src/views/coach/queue-logic.js",
  "src/views/coach/queue-reply.js",
  "src/views/coach/queue-start.js",
  "src/views/coach/queue.js",
  "src/views/coach/read-first.js",
  "src/views/coach/reply-move.js",
  "src/views/coach/room.js",
  "src/views/coach/sets-rows.js",
  "src/views/coach/settings-backup.js",
  "src/views/coach/settings-brand.js",
  "src/views/coach/settings-data.js",
  "src/views/coach/settings-prices.js",
  "src/views/coach/settings-pricing.js",
  "src/views/coach/settings-profile.js",
  "src/views/coach/settings-rules.js",
  "src/views/coach/settings.js",
  "src/views/coach/shell.js",
  "src/views/coach/thread-photo.js",
  "src/views/coach/thread-unsend.js",
  "src/views/shared/account-page.js",
  "src/views/shared/account-screens.js",
  "src/views/shared/account-words.js",
  "src/views/shared/arrival-hello.js",
  "src/views/shared/arrival.js",
  "src/views/shared/backup-file.js",
  "src/views/shared/backup-ui.js",
  "src/views/shared/body-fields.js",
  "src/views/shared/call.js",
  "src/views/shared/demo-bar.js",
  "src/views/shared/entry.js",
  "src/views/shared/food-ui.js",
  "src/views/shared/guests.js",
  "src/views/shared/habits-edit.js",
  "src/views/shared/hush.js",
  "src/views/shared/install.js",
  "src/views/shared/invite-hello.js",
  "src/views/shared/invite-link.js",
  "src/views/shared/kept.js",
  "src/views/shared/legal.js",
  "src/views/shared/link-tips.js",
  "src/views/shared/linked.js",
  "src/views/shared/live-controls.js",
  "src/views/shared/measures-sheet.js",
  "src/views/shared/medal.js",
  "src/views/shared/move-sheet.js",
  "src/views/shared/muscle-card.js",
  "src/views/shared/notify.js",
  "src/views/shared/outside-links.js",
  "src/views/shared/personalize.js",
  "src/views/shared/phone-field.js",
  "src/views/shared/presentation.js",
  "src/views/shared/spaces.js",
  "src/views/shared/transfer-ui.js",
  "src/views/shared/transfer.js",
  "src/views/shared/use-file.js",
  "src/views/shared/version-line.js",
  "src/views/shared/window.js",
  "src/views/shared/world-sync.js",
  "src/views/student/assistant-ctx.js",
  "src/views/student/assistant.js",
  "src/views/student/clearance.js",
  "src/views/student/coach-reach.js",
  "src/views/student/cycle-insight.js",
  "src/views/student/cycle-note.js",
  "src/views/student/cycle-offer.js",
  "src/views/student/cycle-parts.js",
  "src/views/student/cycle-sheet.js",
  "src/views/student/cycle.js",
  "src/views/student/danger-ask.js",
  "src/views/student/dictation-apply.js",
  "src/views/student/dictation-ctx.js",
  "src/views/student/dictation-day-ui.js",
  "src/views/student/dictation-days.js",
  "src/views/student/dictation-doubt.js",
  "src/views/student/dictation-hints.js",
  "src/views/student/dictation-kept.js",
  "src/views/student/dictation-mic.js",
  "src/views/student/dictation-same.js",
  "src/views/student/dictation-text.js",
  "src/views/student/dictation.js",
  "src/views/student/echo.js",
  "src/views/student/elan.js",
  "src/views/student/emergency-mistake.js",
  "src/views/student/exam-ask.js",
  "src/views/student/first-offer.js",
  "src/views/student/form-rows.js",
  "src/views/student/health-questions.js",
  "src/views/student/health-said.js",
  "src/views/student/health.js",
  "src/views/student/install-help.js",
  "src/views/student/join-draft.js",
  "src/views/student/keep-said.js",
  "src/views/student/listen.js",
  "src/views/student/meal-again.js",
  "src/views/student/move-entry.js",
  "src/views/student/my-habits.js",
  "src/views/student/my-measures.js",
  "src/views/student/onboarding-flow.js",
  "src/views/student/onboarding-solo.js",
  "src/views/student/onboarding.js",
  "src/views/student/pains-field.js",
  "src/views/student/past-day.js",
  "src/views/student/past-session.js",
  "src/views/student/past-words.js",
  "src/views/student/privacy-rows.js",
  "src/views/student/privacy-scopes.js",
  "src/views/student/privacy.js",
  "src/views/student/progress-chart.js",
  "src/views/student/progress-photos.js",
  "src/views/student/progress-said.js",
  "src/views/student/progress.js",
  "src/views/student/reach-sheet.js",
  "src/views/student/readiness.js",
  "src/views/student/room.js",
  "src/views/student/seen.js",
  "src/views/student/session-blocks.js",
  "src/views/student/session-end.js",
  "src/views/student/session-plan.js",
  "src/views/student/session-run.js",
  "src/views/student/session-sheets.js",
  "src/views/student/session-ui.js",
  "src/views/student/session.js",
  "src/views/student/sessions-sheets.js",
  "src/views/student/sessions.js",
  "src/views/student/settings-data.js",
  "src/views/student/settings-files.js",
  "src/views/student/settings-words.js",
  "src/views/student/settings.js",
  "src/views/student/severe-steps.js",
  "src/views/student/share-ask.js",
  "src/views/student/shell.js",
  "src/views/student/short-ask.js",
  "src/views/student/show-part.js",
  "src/views/student/solo-profile.js",
  "src/views/student/start.js",
  "src/views/student/student-a.css",
  "src/views/student/student-b.css",
  "src/views/student/student-c.css",
  "src/views/student/talk-words.js",
  "src/views/student/thread-composer.js",
  "src/views/student/thread-erase.js",
  "src/views/student/thread-list-words.js",
  "src/views/student/thread-list.js",
  "src/views/student/thread-model.js",
  "src/views/student/thread-voice.js",
  "src/views/student/thread.js",
  "src/views/student/today-follow.js",
  "src/views/student/today-parts.js",
  "src/views/student/today.js",
  "src/views/student/weekly.js",
  "src/views/student/weight-care.js",
  "src/views/student/weight-hide.js",
  "src/views/student/which-sign.js",
  "src/views/student/zone-pick.js",
  "styles.css",
  "vendor/hooks.mjs",
  "vendor/htm.mjs",
  "vendor/preact.mjs",
  "vendor/qrcode.mjs",
];
// </precache>
const CACHE = `elan1-${BUILD}`;
const KNOWN = new Set(FILES.map(f => new URL(f, self.registration.scope).href));
const INDEX = new URL("index.html", self.registration.scope).href;
/** Les seules adresses servies comme l'app (avec ou sans « ?… »). */
const APP_PAGES = new Set([self.registration.scope, INDEX]);

self.addEventListener("install", event => {
  event.waitUntil(precache());
});
async function precache() {
  const cache = await caches.open(CACHE);
  // « no-cache » : chaque fichier est revérifié auprès du serveur (jamais une vieille version), mais ce que la page vient de télécharger
  // n'est pas téléchargé une deuxième fois (réponse 304).
  await cache.addAll(FILES.map(f => new Request(f, { cache: "no-cache" })));
}

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("elan1-") && key !== CACHE && key !== GO) await caches.delete(key);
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
  if (req.mode === "navigate") {
    // Seules la racine du scope et index.html sont l'app. Toute autre page publiée sous le scope (docs, icône ouverte
    // seule) va au réseau, sans cache : elle ne remplace jamais l'app, et l'app ne la masque jamais.
    if (APP_PAGES.has(url.origin + url.pathname)) event.respondWith(page());
    return;
  }
  event.respondWith(asset(req, url));
});

/** L'app : index.html depuis le cache ; sinon le réseau, et on ne range qu'un vrai index.html (HTML, sans redirection). */
async function page() {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(INDEX);
  if (hit) return hit;
  try {
    const res = await fetch(INDEX, { cache: "reload" });
    const html = (res.headers.get("Content-Type") || "").includes("text/html");
    if (res.ok && !res.redirected && html) cache.put(INDEX, res.clone()).catch(() => {});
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

/* ---------- Notifications ---------- */
// Le texte arrive chiffré d'un téléphone à l'autre (src/sync/notice.js) : seul ce navigateur sait le lire. Chaque envoi reçu montre quelque
// chose, toujours : l'iPhone retire l'autorisation à une app qui reçoit sans rien montrer.
const GO = "elan1-go";
/** Seulement une adresse de l'app. */
const inside = u => (typeof u === "string" && /^\/(?:pro|suivi)(?:[/?][\w./?=&%~-]{0,240})?$/.test(u) ? u : "/");
self.addEventListener("push", event => {
  let p = null;
  try { p = event.data ? event.data.json() : null; } catch { /* illisible */ }
  if (!p || typeof p.t !== "string" || !p.t) p = { t: "Élan", b: "Du nouveau dans ton suivi." };
  event.waitUntil((async () => {
    await self.registration.showNotification(p.t.slice(0, 80), {
      body: typeof p.b === "string" ? p.b.slice(0, 800) : "", tag: typeof p.g === "string" ? p.g.slice(0, 120) : undefined,
      icon: "icons/icon-192.png", lang: "fr", data: { u: inside(p.u) },
    });
    try { const n = (await self.registration.getNotifications()).length; if (n && navigator.setAppBadge) await navigator.setAppBadge(n); } catch { /* pas de compteur ici */ }
  })());
});
// Touchée : l'app s'ouvre au bon endroit. L'iPhone ouvre parfois seulement l'accueil de l'icône, ou perd le mot envoyé à une app endormie :
// l'endroit est aussi laissé là où la page le trouvera (src/lib/pings.js).
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const to = inside(event.notification.data && event.notification.data.u);
  event.waitUntil((async () => {
    try { await (await caches.open(GO)).put("./go", new Response(JSON.stringify({ to, at: Date.now() }))); } catch { /* le mot suffira */ }
    const all = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter(c => { const u = new URL(c.url); return APP_PAGES.has(u.origin + u.pathname); });
    const c = all.find(x => x.visibilityState === "visible") || all[0];
    if (c) { c.postMessage({ type: "go", to }); try { await c.focus(); return; } catch { /* on en ouvre une autre */ } }
    if (self.clients.openWindow) await self.clients.openWindow(`./#${to}`);
  })());
});
