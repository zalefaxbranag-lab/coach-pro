// Robot « et si je touche ça ? » : dans chaque écran, touche chaque bouton, puis chaque bouton qui vient d'apparaître (feuille,
// ligne qui s'ouvre), jusqu'à `--depth` touchers d'affilée, en repartant chaque fois de la démo de départ. Sur le plus petit
// iPhone, là où tout manque de place. En plus des contrôles d'écran (audit.mjs) et des erreurs JavaScript, il relève :
//   - « réponse hors de l'écran » : ce qui apparaît est entièrement sous le pli ou sous une barre : on croit que rien ne se passe ;
//   - « rien ne se passe » : ni changement, ni message, ni autre écran.
// Une même feuille n'est visitée qu'une fois (titre et bouton identiques), sinon il n'en finirait pas.
// Usage : NODE_PATH=/usr/local/lib/node_modules_global node tools/deep.mjs [--out dossier] [--space coach|eleve] [--only <route>] [--depth 3]
//   [--w 320 --h 568] [--text tres-grande] [--at <instant ISO>] [--max 4000] [--as <élève>] [--monde extreme]
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serve } from "./serve.mjs";
import { audit } from "./audit.mjs";
import { toExtreme } from "./extreme.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = opt("--out", "/tmp/elan-deep"), SPACE = opt("--space", ""), ONLY = opt("--only", ""), DEPTH = Number(opt("--depth", "3"));
const W = Number(opt("--w", "320")), H = Number(opt("--h", "568")), TEXT = opt("--text", ""), AT = opt("--at", "2026-12-21T09:30:00+01:00");
const MAX = Number(opt("--max", "4000")), AS = opt("--as", ""), EXTREME = opt("--monde", "") === "extreme";
const VERBOSE = args.includes("--verbose");
mkdirSync(join(OUT, "shots"), { recursive: true });

/** Jamais touchés : ils quittent ou remettent à zéro la démo. */
const SKIP = /quitter la démo|repartir de zéro|recommencer la démo|tout effacer|réinitialiser|effacer mes données|recharger/i;
const ROUTES = {
  coach: ["/coach", "/coach/eleves", "/coach/eleve/{id}", "/coach/eleve/{id}?tab=programme", "/coach/eleve/{id}?tab=nutrition", "/coach/eleve/{id}?tab=fil", "/coach/eleve/{id}?tab=dossier", "/coach/inviter", "/coach/inviter?liste=1", "/coach/inviter?envoyer=1",
    "/coach/bilans", "/coach/gere", "/coach/programmes", "/coach/programme/tpl-fullbody-debutant", "/coach/programme/prg_coach_hautbas", "/coach/programme/prg_julie", "/coach/importer", "/coach/assigner/tpl-fullbody-debutant", "/coach/activite", "/coach/moi",
    "/coach/programmes/modeles", "/coach/activite/mois", "/coach/activite/eleves", "/coach/activite/seuils", "/coach/moi/profil", "/coach/moi/facon", "/coach/moi/copilote", "/coach/moi/tarifs", "/coach/moi/donnees", "/coach/moi/affichage", "/coach/moi/aide", "/coach/elan"],
  eleve: ["/eleve", "/eleve/forme", "/eleve/dicter", "/eleve/seances", "/eleve/seance/{s}", "/eleve/progres", "/eleve/fil", "/eleve/assistant", "/eleve/bilan", "/eleve/moi", "/eleve/confidentialite", "/eleve/cycle", "/eleve/sante",
    "/eleve/progres/elan", "/eleve/progres/records", "/eleve/progres/poids", "/eleve/progres/regularite", "/eleve/seances/programme", "/eleve/seances/historique",
    "/eleve/nutrition", "/eleve/nutrition/semaine", "/eleve/nutrition/journee", "/eleve/nutrition/idees", "/eleve/nutrition/reglages",
    "/eleve/moi/suivi", "/eleve/moi/donnees", "/eleve/moi/affichage", "/eleve/moi/aide"],
};

const { server, url: BASE } = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Europe/Paris", permissions: ["microphone"], serviceWorkers: "block",
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1" });
await ctx.route(/supabase\.co|anthropic\.com/, r => r.abort());
if (TEXT) await ctx.addInitScript(v => { try { localStorage.setItem("elan1.text-size", v); } catch { /* rien */ } }, TEXT);
const page = await ctx.newPage();
await page.clock.install({ time: new Date(AT) });
/** @type {{ where: string, text: string }[]} */
const errors = [];
let here = "";
page.on("pageerror", e => errors.push({ where: here, text: String(e.stack || e).slice(0, 500) }));
page.on("console", m => { if (m.type() === "error" && !/supabase\.co|anthropic\.com/.test(m.location()?.url || "")) errors.push({ where: here, text: m.text().slice(0, 300) }); });
page.on("dialog", d => (d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(() => {}));

const CTRL = "button:not([disabled]), [role=button], a[href^='#'], [role=tab], [role=switch], [role=checkbox]";
/** Les contrôles touchables de la couche du dessus (la feuille ouverte, sinon l'écran), avec leur nom et leur rang parmi les mêmes noms. */
const controls = () => page.evaluate(sel => {
  const sheets = [...document.querySelectorAll("#app .sheet[role=dialog], [role=alertdialog]")], layer = sheets[sheets.length - 1] || document.querySelector("#app");
  const title = sheets.length ? (layer.querySelector(".sheet-head") || layer).innerText.trim().split("\n")[0].slice(0, 60) : "";
  /** @type {Map<string, number>} */
  const seen = new Map();
  const list = [];
  for (const el of layer.querySelectorAll(sel)) {
    if (el.closest("[inert], .sr-only, .toasts") || !(el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true) || !el.getClientRects().length) continue;
    const label = (el.getAttribute("aria-label") || /** @type {HTMLElement} */ (el).innerText || el.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 80);
    const n = seen.get(label) || 0;
    seen.set(label, n + 1);
    const on = ["aria-pressed", "aria-checked", "aria-selected", "aria-current"].some(a => { const v = el.getAttribute(a); return !!v && v !== "false"; });
    list.push({ label, n, on, fresh: !!(/** @type {any} */ (el).__new) });
  }
  return { title, list };
}, CTRL);
/** Touche le contrôle `label` (rang `n`) de la couche du dessus. @param {string} label @param {number} n */
const touch = async (label, n) => {
  const h = await page.evaluateHandle(([sel, label, n]) => {
    const sheets = [...document.querySelectorAll("#app .sheet[role=dialog], [role=alertdialog]")], layer = sheets[sheets.length - 1] || document.querySelector("#app");
    let k = 0;
    for (const el of layer.querySelectorAll(sel)) {
      if (el.closest("[inert], .sr-only, .toasts") || !(el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true) || !el.getClientRects().length) continue;
      const l = (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 80);
      if (l === label && k++ === n) return el;
    }
    return null;
  }, /** @type {any} */ ([CTRL, label, n]));
  const el = h.asElement();
  if (!el) { await h.dispose(); return false; }
  // Regarde ce que le toucher change : ce qui apparaît, et si quoi que ce soit bouge.
  await page.evaluate(() => {
    const w = /** @type {any} */ (window), root = document.querySelector("#app");
    if (w.__obs) w.__obs.disconnect();
    for (const e of root.querySelectorAll("*")) if (/** @type {any} */ (e).__new) delete /** @type {any} */ (e).__new;
    w.__added = new Set(); w.__moved = 0; w.__hash = location.hash;
    w.__scrolls = [...root.querySelectorAll("*")].filter(e => e.scrollTop > 0).map(e => [e, e.scrollTop]);
    w.__obs = new MutationObserver(l => { for (const m of l) { if (m.type === "attributes" && m.attributeName === "style" && !/** @type {Element} */ (m.target).closest(".sheet, .toast")) continue; w.__moved++; for (const a of m.addedNodes) { const e = a.nodeType === 1 ? a : a.parentElement; if (e) w.__added.add(e); } } });
    w.__obs.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
  });
  // La poignée est rendue : gardée, elle retient toute la feuille en mémoire, et l'onglet finit par planter au bout d'une heure.
  try { await el.click({ timeout: 2500 }); return true; } catch { return false; } finally { await h.dispose().catch(() => {}); }
};
/** Ce que le dernier toucher a fait : autre écran, feuille ouverte, contenu ajouté mais hors de vue, ou rien. */
const effect = () => page.evaluate(async () => {
  const w = /** @type {any} */ (window), root = document.querySelector("#app");
  const nodes = [...w.__added].filter(e => e.isConnected && !e.closest(".sr-only, .toasts, svg, [aria-live], [aria-hidden=true]")); // un décor (« +5 » qui s'envole) n'est pas une réponse
  for (const e of nodes) { e.__new = true; for (const c of e.querySelectorAll("*")) c.__new = true; }
  const went = location.hash !== w.__hash, toast = [...w.__added].some(e => e.isConnected && e.closest(".toasts"));
  const scrolled = w.__scrolls.some(([e, y]) => e.isConnected && Math.abs(e.scrollTop - y) > 4) || [...root.querySelectorAll("*")].some(e => e.scrollTop > 0 && !w.__scrolls.some(([x]) => x === e));
  const seen = el => {
    const r = el.getBoundingClientRect();
    let top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom), left = Math.max(0, r.left), right = Math.min(innerWidth, r.right);
    for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.overflowY !== "visible" || s.overflowX !== "visible") { const b = p.getBoundingClientRect(); top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); left = Math.max(left, b.left); right = Math.min(right, b.right); } }
    if (right - left < 4) return 0;
    let px = 0;
    for (let y = top + 1; y < bottom; y += 4) { const hit = document.elementFromPoint((left + right) / 2, y), h2 = document.elementFromPoint(left + Math.min(12, (right - left) / 2), y); if ([hit, h2].some(h => h && (el.contains(h) || h.contains(el)))) px += 4; }
    return px;
  };
  const text = nodes.filter(e => (e.innerText || "").trim() && e.getBoundingClientRect().height > 8 && !nodes.some(p => p !== e && p.contains(e)));
  let hidden = "";
  // Un mot remplacé sur place n'est pas une réponse à chercher : il faut un bloc de plus (24 px et plus).
  const blocks = text.filter(e => e.getBoundingClientRect().height >= 24);
  if (!went && !toast && blocks.length && blocks.every(e => seen(e) < Math.min(20, e.getBoundingClientRect().height * .6))) {
    const e = blocks[0], r = e.getBoundingClientRect();
    hidden = `« ${(e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 70)} » à ${Math.round(r.top)}→${Math.round(r.bottom)} px`;
  }
  return { went, toast, hidden, dead: !went && !toast && !scrolled && w.__moved === 0, fresh: blocks.length };
});

/** La démo de départ, gardée ici : un rechargement complet la rend telle quelle. */
let demo0 = "";
const open = async () => {
  await page.goto(`${BASE}index.html#/coach`);
  await page.waitForFunction(() => !document.querySelector(".boot"), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200);
};
const start = async () => {
  await open();
  if (EXTREME) await page.evaluate(toExtreme, BASE);
  await page.evaluate(async ([base, as]) => { const { store } = await import(`${base}src/lib/store.js`); const w = store.get(); /** @type {any} */ (window).__elan0 = structuredClone(as ? { ...w, me: { ...w.me, clientId: as } } : w); }, [BASE, AS]);
  demo0 = await page.evaluate(() => JSON.stringify(/** @type {any} */ (window).__elan0));
  return page.evaluate(() => { const w = /** @type {any} */ (window).__elan0, me = w.clients.find(c => c.id === w.me?.clientId) || w.clients[0], p = w.programs.find(x => x.id === me.programId) || w.programs[0]; return { id: me.id, s: p?.sessions?.[0]?.id || "" }; });
};
/** Attend que l'écran soit là en entier : le nombre de contrôles ne bouge plus. */
const ready = async () => {
  for (let i = 0, last = -1, same = 0; i < 40 && same < 2; i++) {
    await page.waitForTimeout(90);
    const n = await page.evaluate(sel => (document.querySelector(".boot") ? -1 : document.querySelectorAll(`#app ${sel.split(", ").join(", #app ")}`).length), CTRL);
    same = n === last && n > 0 ? same + 1 : 0;
    last = n;
  }
};
/** Revient à la démo de départ, sur cet écran. @param {string} route */
const back = async route => {
  await rewind(route);
  // Un enregistrement en cours ou un texte pas envoyé retient sa feuille (l'app demande avant de le perdre) : page rechargée.
  // L'écran d'arrêt (rouge) aussi : il reste au-dessus de tout tant qu'on n'a pas touché « J'ai compris ».
  if (await page.evaluate(r => !!document.querySelector("#app .sheet[role=dialog], [role=alertdialog]") || location.hash !== `#${r}`, route)) {
    await page.goto("about:blank");
    await open();
    await page.evaluate(j => { /** @type {any} */ (window).__elan0 = JSON.parse(j); }, demo0);
    await rewind(route);
  }
};
/** @param {string} route */
const rewind = async route => {
  // Une feuille ouverte prend le premier « retour » pour elle : l'écran restait en place, avec son filtre et son brouillon.
  for (let i = 0; i < 3 && await page.evaluate(() => !!document.querySelector("#app .sheet[role=dialog]")); i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(320);
  }
  await page.evaluate(async ([base, r]) => {
    // Un brouillon ou une feuille d'avant ne doit pas rester : on repasse par la liste, monde remis à neuf.
    const { store } = await import(`${base}src/lib/store.js`);
    for (const k of Object.keys(localStorage)) if (k.startsWith("elan1.brouillon.")) localStorage.removeItem(k);
    for (const k of Object.keys(sessionStorage)) sessionStorage.removeItem(k);
    location.hash = r.startsWith("/coach") ? "#/coach/gere" : "#/eleve/sante";
    await store.init(structuredClone(/** @type {any} */ (window).__elan0));
  }, [BASE, route]);
  await page.clock.setSystemTime?.(new Date(AT)).catch(() => {});
  await page.waitForTimeout(60);
  // Éditeur de programme : les changements pas enregistrés survivent au départ, exprès ; le robot repart d'un programme neuf.
  const program = (/\/programme\/([^/?]+)/.exec(route) || [])[1];
  if (program) {
    await page.evaluate(async ([base, id]) => (await import(`${base}src/views/coach/editor-drafts.js`)).dropDraft(id), [BASE, program]);
    await page.waitForTimeout(60);
  }
  await page.evaluate(r => { location.hash = `#${r}`; }, route);
  await ready();
};

const me = await start();
/** @type {{ where: string, kind: string, text: string, shot?: string }[]} */
const found = [];
const known = new Set();
let taps = 0, states = 0, missed = 0;
/** @param {string} where @param {string} kind @param {string} text @param {boolean} [shot] */
const note = async (where, kind, text, shot = true) => {
  const k = `${kind}|${text}`;
  if (known.has(k)) return;
  known.add(k);
  let file;
  if (shot) { file = `${String(found.length).padStart(3, "0")}.png`; await page.screenshot({ path: join(OUT, "shots", file) }).catch(() => {}); }
  found.push({ where, kind, text, shot: file });
  console.log(`${kind} · ${where} · ${text}${file ? ` [${file}]` : ""}`);
};
/** Attend la fin des animations (une feuille qui monte, un message qui arrive) : on juge un écran posé, comme une personne le lit. */
const settled = () => page.evaluate(async () => {
  const t0 = performance.now(), busy = () => document.getAnimations().some(a => a.playState === "running" && Number.isFinite(/** @type {any} */ (a.effect?.getComputedTiming() || {}).endTime));
  while (busy() && performance.now() - t0 < 900) await new Promise(r => requestAnimationFrame(r));
}).catch(() => {});
/** Textes coupés par « … » et cibles trop petites, vus derrière un toucher : à relire, avec l'endroit où on les trouve. */
const clipped = new Map(), small = new Map();
const plain = (/** @type {string} */ s) => s.replace(/\d+([,.]\d+)?/g, "#");
const visited = new Set();
/** Les boutons de la page elle-même, avant tout toucher. */
const top = new Set();
/** @param {string} route @param {string} title @param {string} label */
const signature = (route, title, label) => `${route.split("?")[0].replace(/\/(eleve|programme|assigner|seance)\/[^/]+/, "/$1/x")}|${title}|${plain(label)}`;
/** Une série de touchers et ce qu'elle ouvre. @param {string} route @param {{ label: string, n: number }[]} path */
async function explore(route, path) {
  if (taps >= MAX) return;
  await back(route);
  for (const s of path) { if (!await touch(s.label, s.n)) return; await page.waitForTimeout(650); await effect(); }
  states++;
  const { title, list } = await controls();
  const next = list.filter(c => path.length === 0 || c.fresh);
  if (!path.length) for (const c of list) top.add(signature(route, title, c.label));
  if (VERBOSE) console.log(`   [${path.map(s => s.label.slice(0, 30)).join(" › ") || route}] couche « ${title} » : ${list.length} contrôles, ${next.length} à toucher`);
  for (const c of next) {
    if (taps >= MAX) return;
    if (!c.label || SKIP.test(c.label)) continue;
    const sig = signature(route, title, c.label);
    const deepSig = title ? `${title}|${plain(c.label)}` : sig;
    if (visited.has(deepSig)) continue;
    // Un bouton de la page qui vient d'être redessinée : il sera touché depuis la page elle-même.
    if (path.length && !title && top.has(sig)) continue;
    await back(route);
    let ok = true;
    for (const s of path) { if (!await touch(s.label, s.n)) { ok = false; break; } await page.waitForTimeout(650); await effect(); }
    if (!ok) { missed++; if (VERBOSE) { const l = await controls(); console.log(`   chemin perdu : ${path.map(s => s.label.slice(0, 30)).join(" › ")} — couche « ${l.title} », ${l.list.length} contrôles : ${l.list.slice(0, 6).map(x => x.label.slice(0, 24)).join(" / ")}`); await page.screenshot({ path: join(OUT, "shots", `perdu-${missed}.png`) }).catch(() => {}); } continue; }
    here = `${route} › ${[...path, c].map(s => s.label.slice(0, 40)).join(" › ")}`;
    const before = errors.length;
    if (!await touch(c.label, c.n)) { missed++; if (VERBOSE) console.log(`   pas atteint : ${here}`); continue; }
    visited.add(deepSig);
    taps++;
    await page.waitForTimeout(620);
    await settled();
    const e = await effect();
    if (e.hidden) await note(here, "réponse hors de l'écran", e.hidden);
    if (e.dead && !c.on) await note(here, "rien ne se passe", `« ${c.label} »`);
    for (const x of errors.slice(before)) await note(here, "erreur JS", x.text.split("\n")[0]);
    const a = await audit(page).catch(() => null);
    if (a) for (const t of a.clipped) if (!clipped.has(plain(t))) clipped.set(plain(t), `${here} · ${t}`);
    if (a) for (const t of a.small) if (!small.has(plain(t))) small.set(plain(t), `${here} · ${t}`);
    if (a) for (const k of ["overflow", "stolen", "suspicious", "brokenImg"]) for (const t of a[k]) await note(here, k === "overflow" ? "débordement" : k === "stolen" ? "tap volé" : k === "suspicious" ? "texte suspect" : "image cassée", t);
    if (e.fresh && !e.went && path.length + 1 < DEPTH) await explore(route, [...path, { label: c.label, n: c.n }]);
  }
}
for (const sp of ["coach", "eleve"]) {
  if (SPACE && SPACE !== sp) continue;
  for (const r of ROUTES[/** @type {'coach'|'eleve'} */ (sp)]) {
    const route = r.replace("{id}", me.id).replace("{s}", me.s);
    if (ONLY && !new RegExp(ONLY).test(route)) continue;
    const t0 = Date.now(), n0 = taps;
    await explore(route, []);
    console.log(`-- ${route} : ${taps - n0} touchers, ${Math.round((Date.now() - t0) / 1000)} s`);
  }
}
await browser.close(); server.close();
writeFileSync(join(OUT, "report.json"), JSON.stringify({ taps, states, missed, errors, found, clipped: [...clipped.values()], small: [...small.values()] }, null, 2));
console.log(`Touchers : ${taps} · pas atteints : ${missed} · erreurs JS : ${errors.length} · constats : ${found.length} · textes coupés : ${clipped.size} · petites cibles : ${small.size} — ${join(OUT, "report.json")}`);
