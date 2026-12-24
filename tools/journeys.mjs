// Parcours utilisateurs de bout en bout (Playwright) : chaque parcours suit un objectif réel d'un coach, d'un élève ou
// d'une personne qui s'entraîne seule, en plusieurs étapes, avec des contrôles sur ce que l'écran affiche ET sur ce qui
// est enregistré (relecture d'IndexedDB, rechargement de la page). À chaque étape : aucune erreur JavaScript, aucun
// texte suspect (undefined, NaN, [object Object], null, TODO…), aucun débordement horizontal ; à la fin, un état où
// l'utilisateur sait quoi faire (pas d'écran de chargement figé, pas d'écran d'erreur, au moins une action possible).
//
// IA : JAMAIS le vrai relais (chaque appel coûte). Toute requête hors de 127.0.0.1 est bloquée. Deux modes :
//   - IA coupée (par défaut) : le relais est injoignable, ce sont les replis locaux qui tournent ;
//   - IA simulée : le relais répond avec de VRAIES réponses enregistrées (dossier --ai, fichiers out-<cas>.json :
//     { status, json }) ou avec des erreurs simulées (504, 429, plafond de dépense, réseau coupé).
//
// Usage : NO_PROXY=127.0.0.1,localhost NODE_PATH=/usr/local/lib/node_modules_global node tools/journeys.mjs
//           [--only <motif>] [--out <dossier>] [--ai <dossier des réponses enregistrées>] [--ctx iphone|ecran|se|tout]
//           [--sw] [--list] [--timeout <ms par parcours, 150000 par défaut>] [--base <adresse d'un site en ligne>]
//   --only  : expression régulière sur l'identifiant ou l'intitulé (ex. --only "C0[1-4]|import")
//   --ctx   : iphone (iPhone 393×852 clair, tous les parcours), ecran (1440×900 sombre, parcours clés), se (iPhone SE
//             320×568 clair, parcours marqués `se`), tout (défaut : les trois)
//   --sw    : laisse le service worker s'installer (bloqué par défaut : chargements reproductibles)
//   --jour  : instant où l'app s'ouvre (défaut : lundi 21 décembre 2026, 9 h 30, à Paris ; « reel » : l'heure de la machine). La
//             démo se cale sur ce jour : sans lui, un parcours pourrait passer un lundi et échouer un mardi. Un parcours qui a
//             besoin d'un autre jour règle lui-même son horloge.
// Sortie : une ligne par parcours (OK / ÉCHEC + étape + raison / ABSENT / IGNORÉ), <out>/results.json,
//          <out>/shots/<contexte>/<id>-fin.png (et <id>-echec.png à l'étape en échec).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { serve } from "./serve.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = opt("--out", "/tmp/elan-journeys");
const ONLY = opt("--only", "");
const AI_DIR = opt("--ai", process.env.ELAN_AI_DIR || "/tmp/elan-ai-e2e");
const CTX = opt("--ctx", "tout");
const SW = flag("--sw");
const LIST = flag("--list");
const JOURNEY_MS = Number(opt("--timeout", "150000"));
/** Instant de départ de chaque parcours (null : l'heure de la machine). */
const START = opt("--jour", "") === "reel" ? null : new Date(opt("--jour", "2026-12-21T09:30:00+01:00"));
if (START && !Number.isFinite(START.getTime())) { console.error("--jour : date illisible"); process.exit(2); }
/** Échelle des captures : 1 pour les vérifications, 2 pour des preuves nettes à montrer. */
const SCALE = Math.max(1, Math.min(3, Number(opt("--scale", "1")) || 1));

const RELAY = /\/functions\/v1\/coachpro-ai(?:\?|$)/;
const IPHONE = {
  viewport: { width: 393, height: 852 }, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
};
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SCALE };
/** iPhone SE (320 × 568) : le plus petit écran ; seulement les parcours marqués `se` (textes coupés, lignes qui débordent). */
const SE = { ...IPHONE, viewport: { width: 320, height: 568 } };
const CONTEXTS = {
  iphone: { name: "iphone-clair", opts: { ...IPHONE, colorScheme: "light" }, wide: false },
  ecran: { name: "ecran-sombre", opts: { ...DESKTOP, colorScheme: "dark" }, wide: true },
  se: { name: "se-clair", opts: { ...SE, colorScheme: "light" }, wide: false },
};
const SUSPICIOUS = /\bundefined\b|\bNaN\b|\[object Object\]|\bInfinity\b|\bnull\b|\bTODO\b|PROVISOIRE|lorem ipsum|\{\{|\$\{/;

/* ============================== Définition des parcours ============================== */

/**
 * @typedef {{ id: string, space: 'coach'|'eleve'|'solo', title: string, key?: boolean, only?: 'iphone'|'ecran'|'se',
 *   se?: boolean, absent?: string, needsAI?: boolean, run?: (t: any) => Promise<void> }} JourneyDef
 */
/** @type {JourneyDef[]} */
const JOURNEYS = [];
/** @param {string} id @param {JourneyDef['space']} space @param {string} title @param {Partial<JourneyDef>} o @param {(t: any) => Promise<void>} [run] */
function J(id, space, title, o, run) { JOURNEYS.push({ id, space, title, ...o, run }); }

/** Les espaces d'une expression régulière acceptent aussi les espaces insécables (typographie française : « : », « ? »). */
function nb(re) {
  if (!(re instanceof RegExp)) return re;
  return new RegExp(re.source.replace(/ /g, "[ \\u00a0\\u202f]"), re.flags);
}
/** Texte visible d'un élément, espaces insécables remplacés. */
async function textOf(loc) { return ((await loc.innerText().catch(() => "")) || "").replace(/[\u00a0\u202f]/g, " "); }

/** Échec d'une vérification, avec un message lisible. */
class Check extends Error { constructor(msg) { super(msg); this.name = "Check"; } }
/** @param {any} cond @param {string} msg */
function ok(cond, msg) { if (!cond) throw new Check(msg); }

/* ============================== Réponses d'IA ============================== */

/** Réponse enregistrée `out-<cas>.json` : { status, json }. */
function recorded(cas) {
  const f = join(AI_DIR, `out-${cas}.json`);
  if (!existsSync(f)) throw new Check(`réponse enregistrée introuvable : ${f}`);
  const r = JSON.parse(readFileSync(f, "utf8"));
  return { status: r.status || 200, json: r.json };
}
const hasRecordings = () => existsSync(join(AI_DIR, "out-import_pdf.json"));
/** Erreurs simulées du relais (mêmes formes que relay/coachpro-ai/handler.ts). */
const AI_ERR = {
  /** Passerelle Supabase : délai dépassé, corps non JSON. */
  timeout504: { status: 504, text: "upstream request timeout" },
  rate429: { status: 429, json: { ok: false, error: { code: "rate_limited", message: "Beaucoup de demandes d'un coup. Réessaie dans 3 min." } } },
  /** Plafond de dépense du mois (budget.ts : BUDGET_MESSAGE, code not_configured, 503). */
  budget: { status: 503, json: { ok: false, error: { code: "not_configured", message: "L'IA de démonstration a atteint sa limite de ce mois-ci. Le reste de l'app fonctionne normalement." } } },
  /** Réseau coupé : la requête n'aboutit pas. */
  network: { abort: true },
  /** Relais muet : la requête reste sans réponse (délai dépassé côté app). */
  hang: { hang: true },
};

/** Texte d'un champ avec des espaces ordinaires : l'app met les insécables du français (« 60 kg », « Ça va ? »). @param {Promise<string>} v */
const plain = async v => String((await v) ?? "").replace(/[\u00a0\u202f]/g, " ");

/* ============================== Contrôles dans la page ============================== */

/** Débordements horizontaux, textes suspects, écran d'erreur (exécuté dans la page). */
function auditInPage(src) {
  const SUSP = new RegExp(src);
  const vw = innerWidth;
  const out = { overflow: [], suspicious: [], crash: false };
  const vis = el => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true);
  const desc = el => {
    const t = (el.getAttribute("aria-label") || el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 50);
    return `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}${t ? ` « ${t} »` : ""}`;
  };
  const clippedBy = el => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (["auto", "scroll", "hidden", "clip"].includes(s.overflowX)) return true;
      if (s.transform !== "none") return true;
    }
    return false;
  };
  const se = document.scrollingElement;
  if (se && se.scrollWidth > vw + 1) out.overflow.push(`la page dépasse l'écran : ${se.scrollWidth}px pour ${vw}px`);
  const root = document.querySelector("#app") || document.body;
  for (const el of root.querySelectorAll("*")) {
    if (!vis(el)) continue;
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    if ((b.right > vw + 1 || b.left < -1) && !clippedBy(el)) out.overflow.push(`${desc(el)} sort de l'écran (${Math.round(b.left)}→${Math.round(b.right)})`);
  }
  // Un bouton plus large que la page qui défile de haut en bas : coupé au bord, sans rien pour le voir. (Une rangée qui
  // défile de côté est faite pour ça.)
  for (const el of root.querySelectorAll("button, a[href], [role=button], input:not([type=hidden]), select, textarea")) {
    const page = el.closest(".scroll, .sheet-body, .page"), b = el.getBoundingClientRect();
    if (!page || !b.width || !b.height || !vis(el) || el.closest(".sr-only")) continue;
    let row = false;
    for (let p = el.parentElement; p && p !== page; p = p.parentElement) if (p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX !== "visible") { row = true; break; }
    const pr = page.getBoundingClientRect();
    if (!row && (b.right > pr.right + 1 || b.left < pr.left - 1)) out.overflow.push(`${desc(el)} coupé au bord de la page (${Math.round(b.left)}→${Math.round(b.right)} dans ${Math.round(pr.left)}→${Math.round(pr.right)})`);
  }
  const text = root.innerText || "";
  for (const line of text.split("\n")) if (SUSP.test(line)) out.suspicious.push(line.trim().slice(0, 140));
  out.crash = /Un souci sur cet écran/.test(text) || !!document.querySelector(".crash:not(.late)"); // `.late` : un écran pas encore téléchargé (ui/lazy.js)
  out.overflow = [...new Set(out.overflow)].slice(0, 8);
  out.suspicious = [...new Set(out.suspicious)].slice(0, 8);
  return out;
}

/** État de fin : l'utilisateur sait-il quoi faire ? (exécuté dans la page) */
function endStateInPage() {
  const vis = el => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true);
  const root = document.querySelector("#app") || document.body;
  const text = root.innerText || "";
  const problems = [];
  if (document.querySelector(".boot")) problems.push("écran de chargement encore affiché");
  if (/Un souci sur cet écran|L'app n'a pas pu démarrer|Impossible d'ouvrir l'espace/.test(text)) problems.push("écran d'erreur affiché");
  const busy = [...root.querySelectorAll("[aria-busy=true], .spin")].filter(vis);
  if (busy.length) problems.push(`chargement sans fin (${busy.length} indicateur${busy.length > 1 ? "s" : ""} actif${busy.length > 1 ? "s" : ""})`);
  const actions = [...root.querySelectorAll("button:not([disabled]), a[href], [role=button], input, textarea")].filter(vis);
  if (!actions.length) problems.push("aucune action possible à l'écran");
  const dialogs = [...root.querySelectorAll("[role=dialog], [role=alertdialog]")].filter(vis);
  for (const d of dialogs) if (![...d.querySelectorAll("button:not([disabled]), a[href]")].some(vis)) problems.push("une fenêtre est ouverte sans aucun bouton actif");
  if (!text.trim()) problems.push("écran vide");
  return problems;
}

/* ============================== Contexte d'un parcours ============================== */

/**
 * Double toucher (NE-05) : pendant une séance, ou après un toucher dans une feuille, l'app ignore un second toucher au même
 * endroit moins de 0,6 s après le premier (le doigt qui insiste). Les parcours enchaînent des gestes voulus (« Fait comme
 * prévu » série après série ; « Entrer avec Léa », puis « Programmes » au même endroit) : 0,65 s au moins entre deux touchers
 * au même endroit. Les doubles touchers voulus (`doubleTap`) passent par la souris, sans ce délai.
 * @param {any} page
 */
function paceTaps(page) {
  const L = Object.getPrototypeOf(page.locator("body"));
  if (L.__paced) return;
  L.__paced = true;
  const click = L.click;
  L.click = async function (/** @type {any} */ opts = {}) {
    const pg = this.page(), inSession = /\/seance\//.test(pg.url());
    // Un toucher fait parfois bouger l'écran (ce qui s'ouvre vient sous les yeux, ui/reveal.js) : la place se lit une fois posé.
    if (pg.__lastTap && Date.now() - pg.__lastTap.at < 300) await pg.evaluate(() => new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(() => r(0))); setTimeout(() => r(0), 200); })).catch(() => {});
    const box = await (inSession ? this.scrollIntoViewIfNeeded({ timeout: opts.timeout ?? 8000 }).then(() => this.boundingBox({ timeout: 2000 })) : this.boundingBox({ timeout: 1000 })).catch(() => null);
    const at = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
    const last = pg.__lastTap;
    const wait = last ? 650 - (Date.now() - last.at) : 0;
    if (wait > 0 && (!at || Math.hypot(at.x - last.x, at.y - last.y) < 48)) await pg.waitForTimeout(wait);
    const r = await click.call(this, opts);
    pg.__lastTap = { x: at ? at.x : -1e4, y: at ? at.y : -1e4, at: Date.now() };
    return r;
  };
}

/**
 * @param {{ page: any, ctx: any, base: string, rec: any, ctxDef: any, browser: any, shotDir: string, def: JourneyDef }} o
 */
function makeT({ page, ctx, base, rec, ctxDef, browser, shotDir, def }) {
  paceTaps(page);
  const t = {
    page, ctx, base, browser, rec, wide: ctxDef.wide, ctxName: ctxDef.name,
    /** Réponses du relais simulé : fonction (fn, input, n) → { status, json } | { status, text } | { abort } | null (coupé). */
    aiHandler: /** @type {null|((fn: string, input: any, n: number) => any)} */ (null),
    aiCalls: /** @type {{fn: string, kind?: string, text?: string, own?: string, at: number}[]} */ ([]),
    /** IA coupée : le relais est injoignable. */
    aiOff() { t.aiHandler = null; },
    /** IA simulée. `map` : fn → cas enregistré | (input, n) → cas | réponse. */
    aiMock(map) {
      t.aiHandler = (fn, input, n) => {
        let v = map[fn];
        if (typeof v === "function") v = v(input, n);
        if (v == null) return null;
        return typeof v === "string" ? recorded(v) : v;
      };
    },
    /** Ouvre l'app sur une route (« #/coach »), sans service worker. */
    async open(hash = "#/") {
      await page.goto(`${base}index.html${SW ? "" : "?nosw"}${hash}`);
      await t.settle();
    },
    async settle() {
      await page.waitForFunction(() => !document.querySelector(".boot") && !!document.querySelector("#app")?.firstElementChild, null, { timeout: 20000 });
    },
    /** Change de route comme un lien de l'app. */
    async go(hash) {
      await page.evaluate(h => { location.hash = h; }, hash.replace(/^#/, ""));
      await t.settle();
    },
    /** Une étape : son nom apparaît dans le rapport en cas d'échec. */
    async step(label, fn) {
      const s = { label, ms: 0, audit: null };
      rec.steps.push(s);
      rec.current = label;
      const t0 = Date.now();
      try { await fn(); } catch (e) {
        s.ms = Date.now() - t0;
        const err = /** @type {any} */ (e);
        err.step = label;
        throw err;
      }
      s.ms = Date.now() - t0;
      await t.audit(label);
    },
    /** Contrôles permanents (débordement, textes suspects, écran d'erreur). */
    async audit(label) {
      let a;
      try { a = await page.evaluate(auditInPage, SUSPICIOUS.source); } catch { return; }
      const where = label || rec.current;
      for (const o of a.overflow) rec.audit.push({ step: where, kind: "débordement", text: o });
      for (const o of a.suspicious) rec.audit.push({ step: where, kind: "texte suspect", text: o });
      if (a.crash) rec.audit.push({ step: where, kind: "écran d'erreur", text: "« Un souci sur cet écran »" });
    },
    /** Texte visible de l'app. */
    async text() { return page.evaluate(() => (document.querySelector("#app")?.innerText || "").replace(/[\u00a0\u202f]/g, " ")); },
    /** Attend un texte visible (expression régulière ou texte). */
    async see(re, { timeout = 8000, msg } = {}) {
      const src = re instanceof RegExp ? re.source : re.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const fl = re instanceof RegExp ? re.flags : "";
      try {
        await page.waitForFunction(([s, f]) => new RegExp(s, f).test((document.querySelector("#app")?.innerText || "").replace(/[\u00a0\u202f]/g, " ")), [src, fl], { timeout });
      } catch {
        throw new Check(msg || `texte attendu introuvable : ${re}`);
      }
    },
    /** Le texte n'est PAS à l'écran (après un court délai de rendu). */
    async notSee(re, msg) {
      await page.waitForTimeout(120);
      const txt = await t.text();
      const r = re instanceof RegExp ? re : new RegExp(re.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      if (r.test(txt)) throw new Check(msg || `texte inattendu à l'écran : ${re}`);
    },
    /** Bouton visible par son nom accessible (premier trouvé), dans `within` si donné. */
    btn(name, within) {
      const scope = within ? (typeof within === "string" ? page.locator(within) : within) : page;
      return scope.getByRole("button", { name: nb(name) }).locator("visible=true").first();
    },
    /** Touche un bouton (attend qu'il soit visible et actif). */
    async tap(name, within, { timeout = 8000 } = {}) {
      const b = t.btn(name, within);
      try { await b.waitFor({ state: "visible", timeout }); } catch { throw new Check(`bouton introuvable : ${name}`); }
      try { await b.click({ timeout }); } catch (e) { throw new Check(`bouton « ${name} » impossible à toucher : ${String(e.message || e).split("\n")[0]}`); }
    },
    /** La feuille (ou boîte) ouverte au premier plan. */
    sheet() { return page.locator(".sheet[role=dialog]").last(); },
    /** Attend une feuille dont le titre correspond. */
    async sheetOpen(re, { timeout = 8000 } = {}) {
      const s = page.locator(".sheet[role=dialog]").filter({ has: page.locator(".sheet-head", { hasText: nb(re) }) }).last();
      try { await s.waitFor({ state: "visible", timeout }); } catch { throw new Check(`feuille « ${re} » non ouverte`); }
      return s;
    },
    async sheetClosed({ timeout = 5000 } = {}) {
      try { await page.locator(".sheet[role=dialog]").first().waitFor({ state: "detached", timeout }); } catch { throw new Check("une feuille reste ouverte"); }
    },
    /** Confirme une boîte de confirmation (bouton `label`). */
    async confirm(label) {
      const s = t.sheet();
      await s.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("boîte de confirmation absente"); });
      await t.tap(label, s);
    },
    /** Toast attendu ; renvoie son locator. */
    async toast(re, { timeout = 6000 } = {}) {
      const l = page.locator(".toasts .toast").filter({ hasText: nb(re) }).last();
      try { await l.waitFor({ state: "visible", timeout }); } catch { throw new Check(`message (toast) attendu absent : ${re}`); }
      return l;
    },
    /** Touche « Annuler » dans le toast qui correspond. */
    async undoToast(re = /./) {
      const l = await t.toast(re);
      await l.getByRole("button", { name: "Annuler" }).click();
      await t.toast(/Annulé/);
    },
    /** Remplit un champ (textbox) par son nom accessible. */
    async fill(name, value, within) {
      const scope = within || page;
      const f = scope.getByRole("textbox", { name: nb(name) }).locator("visible=true").first();
      try { await f.waitFor({ state: "visible", timeout: 6000 }); } catch { throw new Check(`champ introuvable : ${name}`); }
      await f.fill(value);
    },
    /** Monde en mémoire (fn reçoit le monde et `arg`). */
    async world(fn, arg = null) {
      await page.evaluate(async b => { if (!window.__elanJ) window.__elanJ = await import(`${b}src/lib/store.js`); }, base);
      return page.evaluate(`(${fn.toString()})(window.__elanJ.store.get(), ${JSON.stringify(arg)})`);
    },
    /** Monde ENREGISTRÉ (IndexedDB) d'un espace : ce qui survivra à la fermeture. */
    async saved(ns, fn, arg = null) {
      await t.idle(ns);
      await page.evaluate(async b => { if (!window.__elanIdb) window.__elanIdb = await import(`${b}src/lib/idb.js`); }, base);
      return page.evaluate(`window.__elanIdb.idbReadWorld(${JSON.stringify(ns)}).then(r => (${fn.toString()})(r.world, ${JSON.stringify(arg)}))`);
    },
    /** Attend que les écritures en attente soient faites (révision rangée stable). */
    async idle(ns = "demo") {
      await page.evaluate(async b => { if (!window.__elanIdb) window.__elanIdb = await import(`${b}src/lib/idb.js`); }, base).catch(() => {});
      let last = -1, same = 0;
      for (let i = 0; i < 30 && same < 2; i++) {
        await page.waitForTimeout(150);
        const r = await page.evaluate(n => window.__elanIdb.idbReadRev(n).catch(() => -2), ns).catch(() => -3);
        if (r === last && i >= 3) same++; else same = 0;
        last = r;
      }
    },
    /** Recharge la page (après la fin des écritures), comme une personne qui rouvre l'app. */
    async reload(ns = "demo") {
      await t.idle(ns);
      await page.reload();
      await t.settle();
    },
    /** Remarque (pas un échec) : constat à signaler dans le rapport. */
    note(text) { rec.notes.push({ step: rec.current, text }); },
    /** Capture d'écran nommée du parcours. */
    async shot(tag) {
      // Après les animations d'écran (pages, feuilles) : la capture montre ce que la personne voit une fois posé.
      await page.waitForTimeout(450);
      const file = join(shotDir, `${def.id}-${tag}.png`);
      await page.screenshot({ path: file }).catch(() => {});
      return file;
    },
    /** Entre dans l'espace coach de la démo (accueil → « Voir la démo » → « Côté coach » → nom → entrer). */
    async enterCoach(first = "", color = "") {
      await t.open("#/");
      await t.demoDoor(/^Côté coach/);
      const s = await t.sheetOpen(/Ta démo à ton nom/).catch(() => null);
      if (s) {
        if (first) await t.fill("Prénom", first, s);
        if (color) await t.tap(color, s);
        await t.tap(first ? new RegExp(`Entrer, ${first}`) : /Entrer avec Léa Martin/, s);
      }
      await page.waitForFunction(() => location.hash.startsWith("#/coach"), null, { timeout: 15000 });
      await t.settle();
      await t.see(/Bon(?:jour|soir)/);
    },
    /** L'accueil → « Voir la démo » → une des portes. @param {RegExp} which */
    async demoDoor(which) {
      await t.tap(/^Voir la démo$/);
      const d = await t.sheetOpen(/^La démo$/);
      await t.tap(which, d);
    },
    /** Démo prête dans l'app élève (Julie par défaut). */
    async enterStudent(first = "") {
      await t.open("#/eleve");
      if (first) await t.pickStudent(first);
      await t.see(/Aujourd'hui/);
    },
    /** Menu Démo → App élève → choisir l'élève. */
    async pickStudent(first) {
      await t.tap(/Démo/);
      const s = await t.sheetOpen(/^Démo$/);
      await t.tap(/App élève/, s);
      const p = await t.sheetOpen(/Voir l'app de/);
      await t.tap(new RegExp(`^${first}\\b`), p);
      await page.waitForFunction(() => location.hash.startsWith("#/eleve"), null, { timeout: 8000 });
      await t.settle();
      // Sur grand écran, l'élève se choisit juste sous « Démo » : y retoucher aussitôt compte pour un double toucher, que l'app
      // ignore exprès (src/ui/sheet.js).
      await page.waitForTimeout(700);
    },
    /** Menu Démo → Espace coach. Sur le téléphone d'un élève arrivé par un lien, le menu est simple (ED-16) : « Je suis
     *  le coach », puis « Ouvrir » dans la confirmation. */
    async toCoach() {
      await t.tap(/Démo/);
      const s = await t.sheetOpen(/^Démo$/);
      if (await s.getByRole("button", { name: /^Je suis le coach/ }).count()) {
        await t.tap(/^Je suis le coach/, s);
        const c = await t.sheetOpen(/Ouvrir l'espace coach/);
        await t.tap(/^Ouvrir$/, c);
      } else await t.tap(/^Espace coach/, s);
      await page.waitForFunction(() => location.hash.startsWith("#/coach"), null, { timeout: 8000 });
      await t.settle();
    },
    /** Ouvre la fiche d'un élève depuis l'onglet Élèves (recherche par prénom). */
    async openClient(first) {
      await t.tap(/^Élèves$/);
      await t.see(/Élèves/);
      const all = page.getByRole("button", { name: /^Tous$/ }).locator("visible=true").first();
      if (await all.isVisible().catch(() => false)) await all.click();
      const q = page.getByRole("searchbox", { name: /Rechercher un/ }).first();
      if (await q.isVisible().catch(() => false)) await q.fill(first);
      // Téléphone : liste de rangées ; grand écran : tableau (bouton du nom dans la première colonne).
      const row = page.locator("button.ca-crow, button.ca-cell-name").filter({ hasText: `${first} ` }).first();
      try { await row.waitFor({ state: "visible", timeout: 6000 }); } catch { throw new Check(`élève « ${first} » introuvable dans la liste`); }
      await row.click();
      await page.waitForFunction(() => /#\/coach\/eleve\//.test(location.hash), null, { timeout: 8000 });
      await t.settle();
    },
    /** Choisit une option d'un groupe (chip, onglet) par son nom exact. */
    async chip(name, within) { await t.tap(name instanceof RegExp ? name : new RegExp(`^${name}$`), within); },
    /**
     * Fiche élève : un onglet (« Suivi », « Programme », « Messages », « Infos »), ou la page rangée derrière une ligne (« Semaine »,
     * « Paiements », « Santé »…, voir `FICHE`). Grand écran : vos messages sont toujours à droite, sans onglet.
     */
    async ficheTab(name) {
      const [tab, line] = FICHE[name] || [name, null], bar = page.locator(".ca-ftabs").first(), root = page.locator(".ca-fiche").first();
      await root.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`« ${name} » : la fiche n'est pas à l'écran`); });
      if (!(await bar.isVisible().catch(() => false))) await t.tap("Retour", root); // une page est ouverte : son retour d'abord
      if (tab === "Messages" && !(await bar.getByRole("button", { name: /^Messages/ }).count())) await page.locator("#ca-sec-fil").first().scrollIntoViewIfNeeded().catch(() => {});
      else await t.tap(new RegExp(`^${tab}(?:\\W|$)`), bar);
      if (line) await t.tap(line, root);
    },
    /** Un geste rangé dans « ⋯ », en haut de la fiche ; une page est ouverte : son retour d'abord. @param {RegExp} re */
    async ficheMore(re) {
      if (!ctxDef.wide && (await page.locator(".ca-fiche.ca-onpage").count())) await t.tap("Retour", page.locator(".ca-fiche").first());
      await t.tap(/^Plus d'actions$/);
      await t.tap(re, t.sheet());
    },
    /** Un sujet d'« Aujourd'hui », ouvert ou fermé : par son titre entier (celui que dit un lecteur d'écran : « Inès t'a écrit. »), ou son texte. */
    card(re) { const all = page.locator(".ca-qwrap"); return all.filter({ has: page.getByLabel(nb(re)) }).or(all.filter({ hasText: nb(re) })).first(); },
    /** Tout ce que dit un sujet ouvert : son titre entier, puis sa carte dépliée (sur grand écran, son détail à droite). @param {any} c */
    async cardSays(c) {
      const box = ctxDef.wide ? page.locator(".ca-ctxcol").first() : c;
      const more = box.getByRole("button", { name: "voir plus", exact: true });
      if (await more.count()) await more.first().click();
      return `${((await c.locator(".ca-hit").first().getAttribute("aria-label").catch(() => "")) || "").replace(/[\u00a0\u202f]/g, " ")} ${await textOf(box)}`;
    },
    /** Le premier sujet, ouvert d'office : tout ce qu'il dit. */
    async firstCard() {
      const c = page.locator(".ca-qwrap").first();
      await c.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("« Aujourd'hui » est vide"); });
      return t.cardSays(c);
    },
    /** La liste ignore les touchers un court instant après avoir bougé (double toucher, NC-04) : on attend qu'elle réponde, comme une personne qui lit. */
    async calm() {
      await page.waitForFunction(() => !document.querySelector(".ca-q.held"), null, { timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(Math.max(0, 700 - (Date.now() - (page.__lastTap || { at: 0 }).at))); // au même endroit que le toucher d'avant (« Espace coach », puis la première ligne) : l'app y verrait un double toucher
    },
    /** Ouvre un sujet s'il est fermé (une ligne touchée) et rend l'endroit où sont ses gestes : sa carte ; sur grand écran, la colonne de droite. */
    async openCard(re) {
      const c = t.card(re), item = c.locator(".ca-item");
      const others = page.getByRole("button", { name: /^Voir les \d+ autres/ }).locator("visible=true").first();
      await page.locator(".ca-qwrap").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
      if (!(await c.count()) && (await others.count())) { await t.calm(); await others.click(); await page.waitForTimeout(250); } // repliés sous « Voir les 2 autres »
      await c.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check(`pas de sujet « ${re} » dans « Aujourd'hui »`); });
      if (!/\b(open|selected)\b/.test((await item.getAttribute("class")) || "")) {
        await t.calm();
        await c.locator(".ca-hit").click();
        await c.locator(".ca-item.open, .ca-item.selected").waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`« ${re} » ne s'ouvre pas`); });
      }
      return ctxDef.wide ? page.locator(".ca-ctxcol").first() : c;
    },
    /** Un geste du menu « ⋯ » d'un sujet. @param {RegExp} re @param {string|RegExp} name */
    async cardMore(re, name) {
      await t.tap(/^Autres gestes/, await t.openCard(re));
      const s = t.sheet();
      await s.waitFor({ state: "visible", timeout: 6000 });
      await t.tap(name, s);
    },
    /** Un sujet porte ce titre (le nom et sa phrase, sur deux lignes à l'écran). @param {RegExp} re @param {string} [msg] */
    async seeCard(re, msg) { await t.card(re).waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check(msg || `pas de sujet « ${re} » dans « Aujourd'hui »`); }); },
    /** Aucun sujet ne porte ce titre, ouvert ou fermé. @param {RegExp} re @param {string} msg */
    async noCard(re, msg) {
      await page.waitForFunction(([src, flags]) => { const r = new RegExp(src, flags); return ![...document.querySelectorAll(".ca-qwrap")].some(e => r.test(`${(e.querySelector(".ca-hit") || e).getAttribute("aria-label") || ""} ${(/** @type {HTMLElement} */ (e)).innerText}`.replace(/[\u00a0\u202f]/g, " "))); }, [re.source, re.flags], { timeout: 5000 })
        .catch(() => { throw new Check(msg); });
    },
    /** Id d'un élève par son prénom. */
    async clientId(first) { return t.world((w, f) => (w.clients.find(c => c.firstName === f) || {}).id || null, first); },
  };
  return t;
}

/* ============================== Parcours : coach ============================== */

/** « Aujourd'hui » : la ligne des bilans à valider (elle ouvre la série). */
const BILANS = '[data-card="~bilans"] .ca-hit';
/** Le seul bouton plein d'un bilan : il envoie la réponse (ou valide sans répondre) et amène le suivant. */
const SEND = /^(Envoyer à .+|Valider sans répondre)$/;
/** Ouvre les chiffres d'un bilan (et son résumé entier), s'ils sont repliés. @param {any} t */
const figures = async t => { await t.see(/Sa semaine/, { timeout: 10000 }); const b = t.page.getByRole("button", { name: "Voir les chiffres", exact: true }).first(); if (await b.count()) { await b.click(); await t.page.waitForTimeout(300); } };
/** Fiche élève : la page rangée derrière une ligne → son onglet, et le début de la ligne. @type {Record<string, [string, RegExp]>} */
const FICHE = { Semaine: ["Suivi", /^Sa semaine/], "Progrès": ["Suivi", /^Ses progrès/], "Séances passées": ["Suivi", /^Séances passées/], "Règles": ["Programme", /^Règles pour/],
  "Santé": ["Infos", /^Santé/], Repas: ["Infos", /^Repas/], Habitudes: ["Infos", /^Habitudes/], Paiements: ["Infos", /^Formule et paiements/], Notes: ["Infos", /^Notes privées/] };

J("C01", "coach", "Première ouverture : entrer dans la démo à son nom et sa couleur", { key: true }, async t => {
  await t.step("accueil sans démo", async () => {
    await t.open("#/");
    await t.see(/Je suis coach/);
    await t.see(/Crée ton espace en une minute/);
    await t.see(/J'ai un coach/);
  });
  await t.step("« Voir la démo » → « Côté coach » ouvre « Ta démo à ton nom »", async () => {
    await t.demoDoor(/^Côté coach/);
    const s = await t.sheetOpen(/Ta démo à ton nom/);
    await t.fill("Prénom", "Samuel", s);
    await t.fill("Nom (facultatif)", "Roux", s);
    await t.tap("Bleu", s);
    await t.see(/Espace de Samuel Roux/);
    await t.tap(/Entrer, Samuel/, s);
  });
  await t.step("« Aujourd'hui » s'ouvre à son nom", async () => {
    await t.page.waitForFunction(() => location.hash.startsWith("#/coach"), null, { timeout: 15000 });
    await t.see(/Bon(?:jour|soir) Samuel/);
    await t.see(/Démo · données fictives/);
    await t.see(/\d+ choses? à voir, environ \d+ min\./);
    const n = await t.world(w => ({ coach: `${w.coach.firstName} ${w.coach.lastName}`, color: w.coach.brand?.color, clients: w.clients.length }));
    ok(n.coach === "Samuel Roux", `coach du monde : ${n.coach}`);
    ok(/^#2f6bff$/i.test(n.color || ""), `couleur du coach : ${n.color}`);
    ok(n.clients === 18, `${n.clients} élèves au lieu de 18`);
  });
  await t.step("enregistré : rechargement, toujours Samuel", async () => {
    await t.reload();
    await t.see(/Bon(?:jour|soir) Samuel/);
    const s = await t.saved("demo", w => w && w.coach && w.coach.firstName);
    ok(s === "Samuel", `coach enregistré : ${s}`);
  });
  await t.step("retour à l'accueil : la démo rouvre « L'espace de Samuel », sans redemander son nom", async () => {
    await t.tap(/Démo/);
    const s = await t.sheetOpen(/^Démo$/);
    await t.tap(/^Quitter la démo/, s);
    await t.demoDoor(/Côté coach\s+L'espace de Samuel, 18 élèves/);
    await t.see(/Bon(?:jour|soir) Samuel/);
  });
});

J("C02", "coach", "« Aujourd'hui » : alerte santé (questionnaire « oui ») vue avec l'élève", {}, async t => {
  await t.enterCoach();
  let cardText = "";
  await t.step("la carte Sécurité est en tête de file", async () => {
    cardText = await t.firstCard();
    ok(/Sécurité/.test(cardText), `première carte : ${cardText.slice(0, 80)}`);
    ok(/questionnaire santé/.test(cardText), "la carte n'explique pas le questionnaire santé");
  });
  await t.step("« Voir les réponses » ouvre la santé de l'élève", async () => {
    await t.cardMore(/questionnaire santé/, "Voir les réponses");
    await t.page.waitForFunction(() => /#\/coach\/eleve\/[^?]+\?tab=sante/.test(location.hash), null, { timeout: 8000 });
    await t.see(/Questionnaire|Santé/);
    await t.page.goBack();
    await t.settle();
    await t.see(/Bon(?:jour|soir)/);
  });
  await t.step("« Vu avec … » retire la carte, toast avec Annuler", async () => {
    const c = await t.openCard(/questionnaire santé/);
    const name = (await c.getByRole("button", { name: /^Vu avec/ }).first().innerText()).trim();
    await t.tap(/^Vu avec/, c);
    await t.toast(/./);
    await t.noCard(/questionnaire santé/, `la carte reste après « ${name} »`);
  });
  await t.step("« Annuler » remet la carte", async () => {
    await t.undoToast();
    await t.see(/questionnaire santé/);
  });
  await t.step("refait, enregistré après rechargement", async () => {
    await t.tap(/^Vu avec/, await t.openCard(/questionnaire santé/));
    await t.toast(/./);
    await t.reload();
    await t.see(/Bon(?:jour|soir)/);
    await t.noCard(/a répondu « oui » au questionnaire santé/, "la carte santé revient après rechargement");
    const ack = await t.saved("demo", w => { const c = w.clients.find(x => x.health && x.health.flagged); return c ? { first: c.firstName, ack: !!c.health.coachAck } : null; });
    ok(ack && ack.ack, `accusé de lecture santé non enregistré : ${JSON.stringify(ack)}`);
  });
});


J("C03", "coach", "Bilans en série : valider, annuler (toast), finir la série", { key: true }, async t => {
  await t.enterCoach();
  let n = 0, firstName = "";
  await t.step("le bandeau des bilans ouvre le premier bilan", async () => {
    const bar = t.page.locator(BILANS).first();
    await bar.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("ligne « bilans à valider » absente"); });
    n = Number(((await textOf(bar)).match(/(\d+) bilans? à valider/) || [])[1] || 0);
    ok(n >= 2, `seulement ${n} bilan(s) à valider`);
    await bar.click();
    await t.see(new RegExp(`Bilan 1 sur ${n}`));
    firstName = (await t.page.locator(".ca-ck-body .h2, .ca-ck-body h2").first().innerText().catch(() => "")).split(" ")[0];
    await t.see(/Sa semaine/);
    await t.tap(/^Voir les chiffres$/);
    ok((await t.page.locator(".ca-fact").filter({ hasText: /Séances/ }).count()) === 1, "« Voir les chiffres » ne montre pas les séances de la semaine");
  });
  await t.step("« Envoyer à … » puis « Annuler » dans le toast", async () => {
    await t.page.getByRole("textbox", { name: /Ta réponse à/ }).first().waitFor({ state: "visible", timeout: 8000 });
    // Le copilote est coupé : le modèle du moteur arrive dans le champ.
    await t.page.waitForFunction(() => { const a = document.querySelector("textarea"); return a && a.value.trim().length > 10; }, null, { timeout: 8000 })
      .catch(() => { throw new Check("aucun modèle de réponse proposé (IA coupée)"); });
    await t.tap(SEND);
    await t.see(new RegExp(`Bilan 2 sur ${n}`));
    await t.undoToast(/Bilan .* validé|réponse envoyée/);
    await t.see(new RegExp(`Bilan 1 sur ${n}`), { msg: "l'annulation ne ramène pas le bilan 1" });
    const st = await t.world(w => w.checkins.filter(c => c.status === "valide" && c.validatedAt > Date.now() - 60000).length);
    ok(st === 0, `${st} bilan(s) restent validés après « Annuler »`);
  });
  await t.step("valider toute la série", async () => {
    for (let i = 1; i <= n; i++) {
      await t.see(new RegExp(`Bilan ${i} sur ${n}`));
      await t.page.waitForFunction(() => { const a = document.querySelector("textarea"); return !a || a.value.trim().length > 0; }, null, { timeout: 8000 }).catch(() => {});
      await t.tap(SEND);
    }
    await t.see(new RegExp(`${n} bilans validés en`));
    ok((await t.page.locator(".ca-ck-people li").filter({ hasText: /Réponse envoyée/ }).count()) === n, "le récap ne dit pas à qui une réponse est partie");
  });
  await t.step("retour à Aujourd'hui : plus de bilan à valider", async () => {
    await t.tap("Retour à Aujourd'hui");
    await t.see(/Bon(?:jour|soir)/);
    await t.notSee(/bilans? à valider/, "la ligne des bilans reste affichée");
  });
  await t.step("enregistré : bilans validés et réponses dans les fils", async () => {
    await t.reload();
    await t.notSee(/bilans? à valider/, "des bilans redeviennent à valider après rechargement");
    const r = await t.saved("demo", w => {
      const recent = w.checkins.filter(c => c.status === "valide" && c.validatedAt > Date.now() - 5 * 60000);
      const replies = w.messages.filter(m => m.from === "coach" && m.ref && m.ref.type === "bilan" && m.at > Date.now() - 5 * 60000);
      return { valid: recent.length, replies: replies.length };
    });
    ok(r.valid === n, `${r.valid} bilans validés enregistrés au lieu de ${n}`);
    ok(r.replies >= n, `${r.replies} réponses de bilan dans les fils au lieu de ${n}`);
  });
});

J("C04", "coach", "Brouillon de réponse au bilan : IA simulée, puis IA coupée", { needsAI: true }, async t => {
  t.aiMock({ brouillon: "brouillon_bilan", resume_bilan: "resume_bilan" });
  await t.enterCoach();
  const aiText = recorded("brouillon_bilan").json.result.text;
  await t.step("IA simulée : rien ne part sans un geste ; « Réécrire » : le copilote écrit la réponse (« Brouillon IA »)", async () => {
    await t.page.locator(BILANS).first().click();
    await t.see(/Bilan 1 sur/);
    await t.see(/Texte tout prêt/);
    await t.page.waitForTimeout(800);
    ok(!t.aiCalls.length, `le copilote est parti sans geste du coach : ${t.aiCalls.map(c => c.fn).join(", ")}`);
    await t.tap(/Réécrire/);
    await t.page.waitForFunction(txt => { const a = document.querySelector("textarea"), one = x => x.replace(/\s+/g, " ").trim(); return a && one(a.value) === one(txt); }, aiText, { timeout: 10000 })
      .catch(() => { throw new Check("le brouillon de l'IA n'arrive pas dans le champ de réponse"); });
    await t.see(/Brouillon IA/);
    ok(t.aiCalls.some(c => c.fn === "brouillon"), "aucun appel « brouillon » au relais");
    ok(!t.aiCalls.some(c => c.fn === "resume_bilan"), "le résumé est parti sans être demandé");
  });
  await t.step("« Résumer avec ton copilote » : résumé de la semaine rédigé par l'IA, étiqueté", async () => {
    await t.tap(/Résumer avec ton copilote/);
    const sum = recorded("resume_bilan").json.result.text;
    await t.see(sum.slice(0, 40), { timeout: 10000, msg: "le résumé de l'IA n'est pas affiché" });
    await t.see(/Résumé par ton copilote/);
  });
  await t.step("le coach corrige le brouillon puis valide : la réponse part, marquée IA si intacte", async () => {
    const area = t.page.getByRole("textbox", { name: /Ta réponse à/ }).first();
    await area.fill(`${aiText} À jeudi !`);
    await t.notSee(/Brouillon IA/, "l'étiquette « Brouillon IA » reste après une modification du coach");
    await t.tap(SEND);
    await t.toast(/réponse envoyée/);
    const m2 = await t.world((w, txt) => { const x = [...w.messages].reverse().find(m => m.from === "coach" && m.text === txt); return x ? { ai: !!x.ai } : null; }, `${aiText} À jeudi !`);
    ok(m2, "la réponse corrigée n'est pas dans le fil");
    ok(!m2.ai, "une réponse modifiée par le coach est marquée « IA »");
  });
  await t.step("le coach écrit sa réponse : « Améliorer » la fait relire au copilote, « Revenir à mon texte » la rend telle quelle", async () => {
    await t.see(/Bilan \d+ sur/);
    const mine = "Super semaine, tu as tenu tes seances malgre le boulot. On garde ce rythme !";
    const area = t.page.getByRole("textbox", { name: /Ta réponse à/ }).first();
    await area.fill(mine);
    await t.see(/Améliorer/);
    ok(!(await t.page.getByRole("button", { name: /Réécrire avec ton copilote/ }).count()), "« Réécrire » proposé sur le texte du coach : il serait remplacé");
    const before = t.aiCalls.filter(c => c.fn === "brouillon").length;
    await t.tap(/Améliorer mon texte/);
    await t.page.waitForFunction(txt => { const a = document.querySelector("textarea"), one = x => x.replace(/\s+/g, " ").trim(); return a && one(a.value) === one(txt); }, aiText, { timeout: 10000 })
      .catch(() => { throw new Check("la version relue par le copilote n'arrive pas dans le champ"); });
    const calls = t.aiCalls.filter(c => c.fn === "brouillon");
    ok(calls.length === before + 1, `${calls.length - before} appel(s) au copilote au lieu de 1`);
    ok(calls[calls.length - 1].own === mine, "le texte du coach n'est pas envoyé au copilote pour être amélioré");
    await t.see(/Brouillon IA/);
    await t.see(/Revenir à mon texte/);
    await t.shot("ameliorer-mon-texte");
    await t.tap(/Revenir à mon texte/);
    ok((await plain(area.inputValue())).trim() === mine, "« Revenir à mon texte » ne rend pas le texte du coach tel quel");
    await t.see(/Améliorer/);
    await t.tap(SEND);
    await t.toast(/réponse envoyée/);
    const sent = await t.world((w, txt) => w.messages.some(m => m.from === "coach" && m.text === txt && !m.ai), mine);
    ok(sent, "le texte du coach n'est pas parti tel quel");
  });
  await t.step("IA coupée : modèle local étiqueté, « Réécrire » explique le repli", async () => {
    t.aiOff();
    await t.reload();
    await t.go("#/coach/bilans");
    // La série reprend là où le coach l'a laissée (bilan 2 après un rechargement).
    await t.see(/Bilan \d+ sur/);
    await t.page.waitForFunction(() => { const a = document.querySelector("textarea"); return a && a.value.trim().length > 10; }, null, { timeout: 12000 })
      .catch(() => { throw new Check("aucun modèle de réponse quand l'IA est coupée"); });
    await t.see(/Texte tout prêt/);
    await t.tap(/Réécrire/);
    await t.see(/n'est pas joignable|Pas de connexion|pas disponible/, { timeout: 12000, msg: "aucune explication quand le copilote ne répond pas" });
    await t.see(/Texte tout prêt à la place/);
  });
});

J("C05", "coach", "« Aujourd'hui » : répondre à une question d'élève", {}, async t => {
  await t.enterCoach();
  let first = "";
  await t.step("la carte Question montre le message et le délai", async () => {
    const c = t.card(/t'a écrit/);
    await c.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("aucune carte « … t'a écrit »"); });
    first = (((await c.locator(".ca-hit").getAttribute("aria-label")) || "").match(/(\S+) t'a écrit/) || [])[1] || "";
    ok(/« .{20,}/.test(await textOf(c)), "la ligne ne montre pas le début de son message");
  });
  await t.step("un toucher ouvre la feuille, avec le message entier et depuis quand il attend", async () => {
    await t.card(/t'a écrit/).locator(".ca-hit").click();
    const s = await t.sheetOpen(new RegExp(`Répondre à ${first}`));
    ok(/il y a \d+/.test(await textOf(s)), "la feuille ne dit pas depuis quand le message attend");
    await t.page.waitForTimeout(200);
    const area = s.getByRole("textbox").first();
    await area.fill("Bonne idée pour dimanche ! Pour le mariage, profite et reprends ton rythme lundi.");
    await t.tap(new RegExp(`^Envoyer à ${first}$`), s);
    await t.sheetClosed();
    await t.toast(new RegExp(first));
  });
  await t.step("la carte disparaît, le message est dans le fil de l'élève", async () => {
    await t.noCard(/t'a écrit/, "la carte Question reste après la réponse");
    const id = await t.clientId(first);
    await t.go(`#/coach/eleve/${id}?tab=fil`);
    await t.see(/profite et reprends ton rythme lundi/);
  });
  await t.step("enregistré après rechargement", async () => {
    await t.reload();
    await t.see(/profite et reprends ton rythme lundi/);
    const r = await t.saved("demo", (w, f) => w.messages.some(m => m.from === "coach" && /reprends ton rythme lundi/.test(m.text || "")), first);
    ok(r, "message non enregistré");
  });
});

J("C06", "coach", "« Aujourd'hui » : relancer un élève qui décroche", {}, async t => {
  await t.enterCoach();
  let first = "";
  await t.step("carte Décrochage → « Relancer » avec un message proposé", async () => {
    const c = await t.openCard(/n'a rien noté depuis/);
    first = ((await t.cardSays(t.card(/n'a rien noté depuis/))).match(/(\S+) n'a rien noté/) || [])[1] || "";
    await t.tap(new RegExp(`^Relancer ${first}$`), c);
    const s = await t.sheetOpen(new RegExp(`Relancer ${first}`));
    const v = await plain(s.getByRole("textbox").first().inputValue());
    ok(v.trim().length > 10, "aucun message proposé pour la relance");
    ok(!/undefined|NaN/.test(v), `message proposé suspect : ${v}`);
    await t.tap(new RegExp(`^Envoyer à ${first}$`), s);
    await t.sheetClosed();
    await t.toast(/./);
  });
  await t.step("la carte disparaît ; la relance est dans le fil, enregistrée", async () => {
    await t.noCard(/n'a rien noté depuis/, "la carte Décrochage reste après la relance");
    await t.reload();
    await t.see(/Bon(?:jour|soir)/);
    await t.noCard(/n'a rien noté depuis/, "la carte Décrochage revient après rechargement");
    const r = await t.saved("demo", (w, f) => { const c = w.clients.find(x => x.firstName === f); return c ? w.messages.filter(m => m.clientId === c.id && m.from === "coach" && m.at > Date.now() - 120000).length : -1; }, first);
    ok(r >= 1, `relance non enregistrée dans le fil de ${first}`);
  });
});

J("C07", "coach", "Décision −150 kcal : approuver, annuler, réapprouver ; « Déjà fait » : annuler un ajustement", {}, async t => {
  await t.enterCoach();
  let first = "";
  await t.step("carte Décision avec sa raison et la règle", async () => {
    await t.openCard(/kcal par jour \?/);
    const txt = await t.cardSays(t.card(/kcal par jour \?/));
    first = (txt.match(/(\S+) : −?\d+ kcal/) || [])[1] || "";
    ok(/Passer à [\d ]+ kcal par jour \?/.test(txt), `la proposition n'est pas dite en clair : ${txt.slice(0, 160)}`);
    ok(/métabolisme de base|jamais sous/.test(txt), "le plancher calorique n'est pas expliqué");
    ok(/avec ton accord/.test(txt), "la règle « avec ton accord » n'est pas affichée");
  });
  await t.step("« Approuver » puis « Annuler »", async () => {
    await t.tap("Approuver", await t.openCard(/kcal par jour \?/));
    await t.toast(/./);
    await t.noCard(/kcal par jour \?/, "la carte Décision reste après « Approuver »");
    await t.undoToast();
    await t.see(/kcal par jour \?/, { msg: "la carte ne revient pas après « Annuler »" });
    const st = await t.world((w, f) => { const c = w.clients.find(x => x.firstName === f); return w.decisions.filter(d => d.clientId === c.id && /kcal/.test(d.title)).map(d => d.status); }, first);
    ok(st.includes("proposee") && !st.includes("approuvee"), `décision après annulation : ${st.join(", ")}`);
  });
  await t.step("réapprouvée, enregistrée et appliquée aux repères de l'élève", async () => {
    // Cible fixée par le coach : `targets` (ancien format : objet `nutrition`).
    const before = await t.world((w, f) => { const c = w.clients.find(x => x.firstName === f); const tg = c.targets || (typeof c.nutrition === "object" ? c.nutrition : null); return tg ? tg.kcal : null; }, first);
    await t.tap("Approuver", await t.openCard(/kcal par jour \?/));
    await t.toast(/./);
    await t.reload();
    await t.notSee(/kcal par jour \?/, "la carte Décision revient après rechargement");
    const r = await t.saved("demo", (w, f) => { const c = w.clients.find(x => x.firstName === f); const d = w.decisions.find(d => d.clientId === c.id && /kcal/.test(d.title)); const tg = c.targets || (typeof c.nutrition === "object" ? c.nutrition : null); return { st: d && d.status, kcal: tg ? tg.kcal : null, msg: w.messages.some(m => m.clientId === c.id && /Nouvel objectif validé/.test(m.text || "")) }; }, first);
    ok(r.st === "approuvee", `décision enregistrée : ${r.st}`);
    ok(before && r.kcal === before - 150, `repère calorique : ${before} → ${r.kcal} (attendu −150)`);
    ok(r.msg, "l'élève n'est pas prévenu du nouvel objectif dans son fil");
  });
  let title = "", who = "";
  await t.step("« Déjà fait » : ce que l'app a fait toute seule, annuler un ajustement automatique", async () => {
    await t.tap(/^Déjà fait/).catch(() => { throw new Check("pas de ligne « Déjà fait » en bas d'« Aujourd'hui »"); });
    await t.see(/Par l'app, toute seule/);
    await t.see(/Cette semaine : .*\d/);
    const undo = t.page.locator(".ca-did").getByRole("button", { name: /^Annuler/ }).first();
    await undo.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("aucun ajustement annulable"); });
    const label = (await undo.getAttribute("aria-label")) || "";
    const m = label.match(/^Annuler pour (\S+) : (.+)$/);
    ok(m, `bouton « Annuler » sans nom clair : « ${label} »`);
    who = m[1]; title = m[2];
    await undo.click();
    await t.toast(new RegExp(`Annulé pour ${who}`));
  });
  await t.step("annulation enregistrée", async () => {
    await t.reload();
    const st = await t.saved("demo", (w, tt) => (w.decisions.find(d => d.title === tt && d.status === "annulee") || {}).status || null, title);
    ok(st === "annulee", `l'ajustement « ${title} » n'est pas annulé après rechargement`);
  });
});

J("C08", "coach", "« Aujourd'hui » : féliciter un record", {}, async t => {
  await t.enterCoach();
  let first = "";
  await t.step("carte Bravo → « Féliciter »", async () => {
    const c = await t.openCard(/a battu/);
    first = ((await t.cardSays(t.card(/a battu/))).match(/(\S+) a battu/) || [])[1] || "";
    await t.tap(new RegExp(`^Féliciter ${first}$`), c);
    const s = await t.sheetOpen(new RegExp(`Féliciter ${first}`));
    const v = await plain(s.getByRole("textbox").first().inputValue());
    ok(v.trim().length > 5, "aucun message de félicitations proposé");
    await t.tap(new RegExp(`^Envoyer à ${first}$`), s);
    await t.sheetClosed();
    await t.toast(/./);
  });
  await t.step("message enregistré dans le fil de l'élève, carte partie", async () => {
    await t.reload();
    await t.see(/Bon(?:jour|soir)/);
    await t.noCard(new RegExp(`${first} a battu`), "la carte Bravo revient");
    const n = await t.saved("demo", (w, f) => { const c = w.clients.find(x => x.firstName === f); return w.messages.filter(m => m.clientId === c.id && m.from === "coach" && m.at > Date.now() - 120000).length; }, first);
    ok(n >= 1, "félicitations non enregistrées");
  });
});

J("C09", "coach", "« Aujourd'hui » : séance en présentiel pas notée, noter la séance faite avec moi", {}, async t => {
  await t.enterCoach();
  let first = "", used0 = 0, coach0 = 0;
  await t.step("carte « séance de … pas notée » (jamais « n'est pas venue ») → « Séance faite : la noter »", async () => {
    const c = await t.openCard(/ : séance .* pas notée/);
    await t.notSee(/n'est pas venue?/, "la file affirme une absence");
    first = ((await t.cardSays(t.card(/ : séance .* pas notée/))).match(/(\S+) : séance .* pas notée/) || [])[1] || "";
    const b = await t.world((w, f) => { const c = w.clients.find(x => x.firstName === f); return { used: (c.billing || {}).sessionsUsed || 0, coach: Object.values(w.days[c.id] || {}).flatMap(d => d.sessions || []).filter(s => s.by === "coach").length }; }, first);
    used0 = b.used; coach0 = b.coach;
    await t.tap(/Séance faite : la noter/, c);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.see(/décomptée du forfait/);
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    await t.toast(new RegExp(`Séance notée pour ${first}`));
  });
  await t.step("carte partie ; séance et forfait enregistrés", async () => {
    await t.reload();
    await t.see(/Bon(?:jour|soir)/);
    await t.noCard(new RegExp(`${first} : séance .* pas notée`), "la carte de la séance pas notée revient");
    const r = await t.saved("demo", (w, f) => {
      const c = w.clients.find(x => x.firstName === f);
      const days = Object.values(w.days[c.id] || {});
      const byCoach = days.flatMap(d => (d.sessions || []).map(s => ({ ...s, date: d.date }))).filter(s => s.by === "coach").sort((a, b) => b.startedAt - a.startedAt);
      return { sessions: byCoach.length, sets: byCoach[0] ? byCoach[0].sets.length : 0, status: byCoach[0] && byCoach[0].status, used: (c.billing || {}).sessionsUsed || 0 };
    }, first);
    ok(r.sessions === coach0 + 1, `séances notées par le coach : ${coach0} → ${r.sessions} (attendu +1)`);
    ok(r.status === "faite", `séance notée au statut « ${r.status} »`);
    ok(r.sets > 0, "séance notée sans aucune série");
    ok(r.used === used0 + 1, `forfait : ${used0} → ${r.used} séances (attendu +1)`);
  });
});

J("C10", "coach", "« Aujourd'hui » : fin de programme, prolonger de 4 semaines", {}, async t => {
  await t.enterCoach();
  let first = "", weeks0 = 0;
  await t.step("carte « Programme … : fin dans … » → « Prolonger de 4 semaines »", async () => {
    await unfold(t);
    const c = await t.openCard(/: fin (?:dans|demain)/);
    first = ((await t.cardSays(t.card(/: fin (?:dans|demain)/))).match(/Programme d[e'’]\s?(\S+)\s+: fin/) || [])[1] || "";
    ok(first, "la carte ne dit pas de qui est le programme");
    weeks0 = await t.world((w, f) => { const c = w.clients.find(x => x.firstName === f); const p = w.programs.find(p => p.id === c.programId); return p ? p.weeks : 0; }, first);
    await t.tap(/Prolonger de 4 semaines/, c);
    await t.toast(/./);
  });
  await t.step("programme prolongé, élève prévenu, enregistré", async () => {
    await t.reload();
    await unfold(t);
    await t.noCard(/: fin (?:dans|demain)/, "la carte de fin de programme revient");
    const r = await t.saved("demo", (w, f) => { const c = w.clients.find(x => x.firstName === f); const p = w.programs.find(p => p.id === c.programId); const m = w.messages.filter(m => m.clientId === c.id && /prolongé de 4 semaines/.test(m.text || "")); return { weeks: p.weeks, msg: m.length }; }, first);
    ok(r.weeks === weeks0 + 4, `durée : ${weeks0} → ${r.weeks} semaines`);
    ok(r.msg >= 1, "l'élève n'est pas prévenu dans son fil");
  });
});

J("C11", "coach", "« Aujourd'hui » : paiement en retard marqué payé (et visible dans Paiements)", {}, async t => {
  await t.enterCoach();
  let first = "";
  await t.step("carte « Paiement » (« Thomas : 150 € en retard de 12 jours ») → « Marquer payé » : jour et mode, puis payé", async () => {
    const c = await t.openCard(/en retard de \d+ jours?/);
    first = ((await t.cardSays(t.card(/en retard de \d+ jours?/))).match(/(\S+) : [\d\s\u00a0\u202f,]+\s?€ en retard de/) || [])[1] || "";
    ok(first, "prénom introuvable sur la carte");
    await t.tap("Marquer payé", c);
    const s = await t.sheetOpen(/./);
    await t.see(/Encaissé le/);
    await t.tap(/^Marquer payé$/, s);
    await t.sheetClosed();
    await t.toast(/./);
  });
  await t.step("Paiements : plus de retard pour l'élève", async () => {
    await t.tap(/^Paiements/);
    await t.see(/Encaissé ce mois/);
    await t.notSee(new RegExp(`${first} \\w+\\s+En retard`), "l'élève est toujours « En retard » dans Paiements");
  });
  await t.step("enregistré après rechargement", async () => {
    await t.reload();
    await t.see(/Encaissé ce mois/);
    const st = await t.saved("demo", (w, f) => { const c = w.clients.find(x => x.firstName === f); return (c.billing.payments || []).filter(p => p.status === "en_retard").length; }, first);
    ok(st === 0, `${st} paiement(s) encore en retard enregistré(s)`);
  });
});

J("C12", "coach", "« Aujourd'hui » : « Revoir demain matin » remet une carte à demain", {}, async t => {
  await t.enterCoach();
  let title = "";
  await t.step("« ⋯ » › « Revoir demain matin »", async () => {
    await t.openCard(/n'a rien noté depuis/);
    title = (((await t.card(/n'a rien noté depuis/).locator(".ca-hit").getAttribute("aria-label")) || "").replace(/[\u00a0\u202f]/g, " ").match(/^.*? depuis \d+ jours/) || [])[0] || "";
    ok(title, "aucune carte à remettre à demain");
    await t.cardMore(/n'a rien noté depuis/, /^Revoir demain matin/);
    await t.sheetClosed();
    await t.toast(/./);
    await t.noCard(new RegExp(title), `la carte « ${title} » reste après « Revoir demain matin »`);
  });
  await t.step("enregistré : la carte reste cachée jusqu'à demain", async () => {
    await t.reload();
    await t.see(/Bon(?:jour|soir)/);
    await t.noCard(new RegExp(title), `la carte « ${title} » revient après rechargement`);
    const r = await t.saved("demo", w => Object.values(w.cards || {}).filter(c => c.snoozedUntil > Date.now()).map(c => c.snoozedUntil));
    ok(r.length >= 1, "aucun report enregistré");
    // « Demain » au sens de l'app : sa journée change à 4 h (heure de Paris), donc le report tombe au prochain 4 h,
    // dans les 24 h (à 2 h du matin, c'est 4 h le même jour civil ; à 15 h, 4 h le lendemain).
    const hourParis = x => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(x).find(p => p.type === "hour")?.value);
    const now = await t.page.evaluate(() => Date.now());
    ok(r.every(x => x > now && x <= now + 25 * 3600000 && hourParis(x) === 4 && new Date(x).getUTCMinutes() === 0),
      `le report ne tombe pas au prochain 4 h (${r.map(x => new Date(x).toISOString()).join(", ")})`);
  });
});

J("C13", "coach", "Fil d'un élève : le coach écrit depuis la fiche, l'élève lit, réagit et répond", {}, async t => {
  await t.enterCoach();
  const msg = "Pense à bien boire avant la séance de ce soir, on garde les mêmes charges.";
  const reply = "Merci Léa, c'est noté pour ce soir !";
  await t.step("Élèves → Julie → Fil : écrire et envoyer", async () => {
    await t.openClient("Julie");
    await t.see(/Julie Moreau/);
    await t.ficheTab("Messages");
    await t.fill("Message à Julie", msg);
    await t.tap(/^Envoyer$/);
    await t.see(msg);
    const v = await plain(t.page.getByRole("textbox", { name: "Message à Julie" }).first().inputValue());
    ok(!v.trim(), "le champ garde le message après l'envoi");
  });
  await t.step("côté élève (Julie) : le message est dans le fil", async () => {
    await t.pickStudent("Julie");
    await t.tap(/^Messages(?:\W|$)/);
    await t.see(msg, { msg: "le message du coach n'apparaît pas dans le fil de l'élève" });
  });
  await t.step("l'élève réagit au message puis répond", async () => {
    // Le bouton de réaction visible est celui du dernier message de Léa (les autres apparaissent au toucher de la bulle).
    const rb = t.page.locator(".sb-row.theirs .sb-react-btn.show").last();
    await rb.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de bouton « Réagir » sous le dernier message de Léa"); });
    ok(/Réagir au message de Léa/.test(await rb.getAttribute("aria-label") || ""), "le bouton de réaction n'a pas de nom accessible");
    await rb.click();
    const picker = t.page.locator(".sb-picker").last();
    await picker.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("le choix des réactions ne s'ouvre pas"); });
    await picker.getByRole("button").first().click();
    await t.page.locator(".sb-pill.mine").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("la réaction n'apparaît pas sous le message"); });
    await t.fill("Message à Léa", reply);
    await t.tap(/^Envoyer à Léa$/);
    await t.see(reply);
  });
  await t.step("côté coach : la réponse est dans le fil de Julie", async () => {
    await t.toCoach();
    await t.go("#/coach/eleve/julie?tab=fil");
    await t.see(reply, { msg: "la réponse de l'élève n'arrive pas chez le coach" });
  });
  await t.step("enregistré : message, réaction et réponse après rechargement", async () => {
    await t.reload();
    await t.see(reply);
    const r = await t.saved("demo", (w, [m1, m2]) => {
      const coach = w.messages.find(m => m.clientId === "julie" && m.from === "coach" && m.text === m1);
      const rep = w.messages.find(m => m.clientId === "julie" && m.from === "eleve" && m.text === m2);
      const reac = coach && w.messages.find(m => m.kind === "reaction" && m.replyTo === coach.id && m.from === "eleve");
      return { coach: !!coach, rep: !!rep, reac: !!reac };
    }, [msg, reply]);
    ok(r.coach, "message du coach non enregistré");
    ok(r.reac, "réaction de l'élève non enregistrée");
    ok(r.rep, "réponse de l'élève non enregistrée");
  });
});

J("C14", "coach", "Fiche élève : suivi, programme, progrès, infos (santé, paiements), note privée", {}, async t => {
  await t.enterCoach();
  const note = "Préfère qu'on parle technique le jeudi, pas avant une séance.";
  await t.step("Suivi : sa semaine, la séance prévue, ce que l'app a changé ; ses progrès et ses courbes à une ligne de là", async () => {
    await t.openClient("Julie");
    await t.see(/Sa semaine/);
    await t.see(/Prévu aujourd'hui/);
    await t.see(/Ce qui a changé/);
    await t.ficheTab("Progrès");
    await t.see(/4 dernières semaines/);
    await t.see(/sur \d+ prévues/);
    await t.see(/Total soulevé/);
    const sel = t.page.getByRole("combobox", { name: "Exercice" }).first();
    await sel.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de choix d'exercice pour la courbe des charges"); });
    const opts = await sel.locator("option").allInnerTexts();
    ok(opts.length >= 2, "une seule courbe de charge disponible");
    await sel.selectOption({ label: opts[1] });
    await t.see(new RegExp(`Meilleure série par séance : ${opts[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), { msg: "la courbe ne suit pas l'exercice choisi" });
  });
  await t.step("Programme : avancement, et une séance dépliée", async () => {
    await t.ficheTab("Programme");
    await t.see(/Semaine \d+ sur \d+/);
    await t.tap(/^Séance A/);
    await t.see(/Séries|repos/);
  });
  await t.step("Infos : téléphone, objectif, santé, notes ; formule et paiements sur leur page", async () => {
    await t.ficheTab("Infos");
    await t.see(/Téléphone/);
    await t.see(/Retrouver de l'énergie/);
    await t.see(/Notes privées/);
    await t.ficheTab("Santé");
    await t.see(/Questionnaire santé/);
    await t.ficheTab("Paiements");
    await t.see(/Abonnement mensuel/);
    await t.see(/Prochaine échéance/);
  });
  await t.step("« Formule et tarif » : nouveau prix enregistré, puis « Annuler » rend la formule d'avant", async () => {
    const before = await t.world(w => JSON.stringify(w.clients.find(c => c.id === "julie").billing));
    await t.tap(/^Formule et tarif$/);
    const s = await t.sheetOpen(/Formule et tarif de Julie/);
    await t.fill("Prix par mois en euros", "95", s);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.toast(/Formule de Julie : 95 € par mois/);
    await t.see(/95 € par mois/, { msg: "la fiche n'affiche pas le nouveau prix" });
    const b = await t.world(w => w.clients.find(c => c.id === "julie").billing);
    ok(b.formula === "mensuel" && b.price === 95, `formule de Julie après l'enregistrement : ${JSON.stringify(b)}`);
    await t.undoToast(/Formule de Julie/);
    const back = await t.world(w => JSON.stringify(w.clients.find(c => c.id === "julie").billing));
    ok(back === before, "« Annuler » ne rend pas la formule d'avant");
  });
  await t.step("ajouter une note privée", async () => {
    await t.ficheTab("Notes");
    await t.fill("Nouvelle note sur Julie", note);
    await t.tap(/^Ajouter la note$/);
    await t.see(note);
  });
  await t.step("enregistrée, et jamais visible côté élève", async () => {
    await t.reload();
    await t.see(note);
    const inWorld = await t.saved("demo", (w, n) => JSON.stringify(w).includes(n), note);
    ok(inWorld, "note privée non enregistrée");
    await t.pickStudent("Julie");
    for (const h of ["#/eleve", "#/eleve/fil", "#/eleve/moi", "#/eleve/moi/suivi", "#/eleve/seances", "#/eleve/seances/programme", "#/eleve/progres", "#/eleve/confidentialite"]) {
      await t.go(h);
      await t.notSee(note, `la note privée du coach est visible par l'élève (${h})`);
    }
  });
});

J("C15", "coach", "Assigner un programme « à la fin du cycle actuel », puis « Démarrer maintenant » et « Annuler » le cycle prévu", { key: true }, async t => {
  await t.enterCoach();
  let prog0 = "", startsOn = "";
  await t.step("Programmes → Modèles prêts à l'emploi → « Haut / Bas » → Donner à mes élèves", async () => {
    await t.tap(/^Programmes$/);
    await t.tap(/^Modèles prêts à l'emploi/);
    await t.page.getByRole("button", { name: nb(/^Haut \/ Bas, modèle/) }).first().click();
    await t.see(/MODÈLE ÉLAN/i);
    await t.tap(/^Donner à mes élèves$/);
    await t.see(/Pour qui \?/);
  });
  await t.step("cocher Julie : « Quand ? » propose la fin de son programme actuel, par défaut", async () => {
    prog0 = await t.world(w => w.clients.find(c => c.id === "julie").programId);
    await t.page.getByRole("checkbox", { name: /^Julie Moreau/ }).click();
    if (!t.wide) { await t.see(/Commence le .*, à la fin de son programme\./); await t.tap(/^Changer quand ça commence$/); await t.sheetOpen(/^Quand \?$/); }
    await t.see(/Quand \?/);
    const r = t.page.getByRole("radio", { name: nb(/À la fin de son programme actuel/) });
    ok(await r.getAttribute("aria-checked") === "true", "« à la fin de son programme actuel » n'est pas le choix par défaut");
    await t.see(/Julie verra/);
    await t.see(/Le .*\. Julie termine d'abord « Full body débutant »\./);
    await t.page.waitForTimeout(700); // la feuille ignore tout toucher juste après son ouverture
    await t.tap(/^Donner à Julie$/, t.wide ? undefined : t.page.locator(".sheet"));
    await t.toast(/Programme prévu pour Julie : il commence le/);
  });
  await t.step("le cycle est prévu, pas commencé ; enregistré", async () => {
    await t.reload();
    const r = await t.saved("demo", w => { const c = w.clients.find(c => c.id === "julie"); return { prog: c.programId, next: c.nextProgram || null }; });
    ok(r.next && r.next.programId && r.next.startsOn, "aucun cycle prévu enregistré pour Julie");
    ok(r.prog === prog0, `le programme en cours a changé tout de suite (${prog0} → ${r.prog})`);
    startsOn = r.next.startsOn;
    ok(startsOn > appDay(), `le cycle prévu commence le ${startsOn}, pas à la fin du programme actuel`);
  });
  await t.step("fiche de Julie → Programme : « Ensuite : Haut / Bas, dès le … »", async () => {
    await t.go("#/coach/eleve/julie");
    await t.ficheTab("Programme");
    await t.see(/Ensuite : Haut \/ Bas, dès le/);
    await t.see(/Julie termine d'abord « Full body débutant »/);
  });
  await t.step("« Démarrer maintenant » puis « Annuler » dans le toast", async () => {
    await t.tap(/^Démarrer maintenant$/);
    await t.toast(/« Haut \/ Bas » commence aujourd'hui pour Julie/);
    const now = await t.world(w => { const c = w.clients.find(c => c.id === "julie"); const p = w.programs.find(p => p.id === c.programId); return { name: p && p.name, next: !!c.nextProgram }; });
    ok(/Haut \/ Bas/.test(now.name || "") && !now.next, `après « Démarrer maintenant » : programme « ${now.name} », cycle prévu ${now.next ? "encore là" : "parti"}`);
    await t.undoToast(/commence aujourd'hui/);
    await t.see(/Ensuite : Haut \/ Bas, dès le/, { msg: "« Annuler » ne remet pas le cycle prévu" });
    const back = await t.world(w => { const c = w.clients.find(c => c.id === "julie"); return { prog: c.programId, next: !!c.nextProgram }; });
    ok(back.prog === prog0 && back.next, "après « Annuler », Julie n'a pas retrouvé son programme et son cycle prévu");
  });
  await t.step("« Annuler » le cycle prévu (avec confirmation) : Julie garde son programme et est prévenue", async () => {
    await t.tap("Annuler le cycle prévu");
    const s = await t.sheetOpen(/Annuler le cycle prévu \?/);
    await t.see(/ne commencera pas le/);
    await t.tap(/^Annuler ce cycle$/, s);
    await t.toast(/Cycle annulé\. Julie garde « Full body débutant »/);
    await t.notSee(/Ensuite : Haut \/ Bas/, "la carte du cycle prévu reste après l'annulation");
  });
  await t.step("enregistré après rechargement", async () => {
    await t.reload();
    await t.see(/Julie Moreau/);
    const r = await t.saved("demo", w => { const c = w.clients.find(c => c.id === "julie"); const m = w.messages.filter(m => m.clientId === "julie" && m.at > Date.now() - 300000 && m.from !== "eleve"); return { prog: c.programId, next: c.nextProgram || null, msgs: m.map(x => x.text) }; });
    ok(r.prog === prog0, "le programme en cours a changé");
    ok(!r.next, "le cycle annulé est encore prévu après rechargement");
    ok(r.msgs.length >= 1, "Julie n'a reçu aucun message sur son cycle");
  });
});

/** Le nom du programme ouvert dans l'éditeur (un champ, modifiable sur place). @param {any} t @param {RegExp} re */
const programNamed = async (t, re) => {
  const f = t.page.getByRole("textbox", { name: "Nom du programme", exact: true }).locator("visible=true").first();
  await f.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("le nom du programme n'est pas affiché"); });
  const v = await plain(f.inputValue());
  ok(re.test(v), `programme ouvert : « ${v} »`);
};
/** Déplie une séance de l'éditeur, si elle ne l'est pas déjà. @param {any} t @param {RegExp} re */
const unfoldSession = async (t, re) => {
  const b = t.page.locator(".cb-ses-toggle").filter({ hasText: nb(re) }).first();
  await b.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check(`séance « ${re} » introuvable dans l'éditeur`); });
  if (await b.getAttribute("aria-expanded") !== "true") { await b.click(); await t.page.waitForTimeout(400); } // un double toucher ne compte qu'une fois
};

J("C16", "coach", "Éditeur : dupliquer un modèle, modifier une séance, ajouter un bloc, réordonner, enregistrer, annuler", { key: true }, async t => {
  await t.enterCoach();
  let pid = "";
  // Téléphone : chaque élément s'édite dans une feuille (« Terminé ») ; grand écran : dans la colonne de droite.
  const wide = async () => (await t.page.locator(".cb-ed.is-wide").count()) > 0;
  const panel = async re => {
    if (!(await wide())) return t.sheetOpen(re);
    const r = t.page.locator(".cb-ed-right").first();
    await r.locator(".cb-panel-title").filter({ hasText: nb(re) }).first().waitFor({ state: "visible", timeout: 8000 })
      .catch(() => { throw new Check(`panneau « ${re} » non affiché à droite`); });
    return r;
  };
  const done = async s => { if (await wide()) return; await t.tap(/^Terminé$/, s); await t.sheetClosed(); };
  await t.step("Ajouter › Partir d'un modèle › « Full body débutant » → « L'adapter » : copie dans « Mes programmes »", async () => {
    await t.tap(/^Programmes$/);
    await t.tap(/^Ajouter un programme$/);
    const add = await t.sheetOpen(/Ajouter un programme/);
    await t.page.waitForTimeout(700); // la feuille ignore tout toucher juste après son ouverture
    await t.tap(/^Partir d'un modèle/, add);
    await t.page.getByRole("button", { name: nb(/^Full body débutant, modèle/) }).first().click();
    await t.see(/3 séances de 40 min par semaine, pendant 8 semaines\./);
    await t.tap(/^L'adapter$/);
    await t.toast(/Copie ajoutée à « Mes programmes »/);
    await t.page.waitForFunction(() => /#\/coach\/programme\/prg_/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'éditeur de la copie ne s'ouvre pas"); });
    pid = await t.page.evaluate(() => decodeURIComponent(location.hash.split("/programme/")[1].split("?")[0]));
    await programNamed(t, /\(ma version\)$/);
    ok(await t.page.locator(".cb-ses-toggle[aria-expanded=true]").count() === 0, "les séances devraient arriver repliées");
  });
  await t.step("modifier la séance A : nom, puis un bloc Circuit avec des burpees", async () => {
    await unfoldSession(t, /Séance A/);
    await t.tap("Modifier Séance A");
    let s = await panel(/^Séance A$/);
    await t.fill("Nom de la séance", "Séance A jambes", s);
    s = await panel(/^Séance A jambes$/);
    await done(s);
    await t.tap(/^Superset, circuit, consigne…$/, t.page.locator(".cb-ses").filter({ hasText: /Séance A jambes/ }));
    const ty = await t.sheetOpen(/^Ajouter un bloc$/);
    await t.tap(/^Circuit/, ty);
    const pk = await t.sheetOpen(/^Ajouter un exercice$/);
    await pk.getByRole("searchbox", { name: "Chercher un exercice" }).fill("burpee");
    await t.tap(/^Burpees Cardio/, pk);
    s = await panel(/^Burpees$/);
    await done(s);
    await t.see(/Modifications non enregistrées/);
    await t.see(/Circuit · \d+ tours/);
  });
  await t.step("enregistrer : la séance et le bloc sont dans le programme", async () => {
    await t.tap(/^Enregistrer$/);
    await t.toast(/Programme enregistré/);
    await t.notSee(/Modifications non enregistrées/, "la barre « Modifications non enregistrées » reste après l'enregistrement");
    const r = await t.world((w, id) => { const p = w.programs.find(p => p.id === id); return p && { a: p.sessions[0].name, blocks: p.sessions[0].blocks.map(b => b.type), items: p.sessions[0].blocks.flatMap(b => b.items.map(i => i.name)) }; }, pid);
    ok(r && r.a === "Séance A jambes", `nom de la séance enregistré : ${r && r.a}`);
    ok(r.blocks.includes("circuit") && r.items.includes("Burpees"), `bloc Circuit absent : ${JSON.stringify(r.blocks)}`);
  });
  await t.step("réordonner : monter la séance B, enregistrer, puis « Annuler » dans le toast", async () => {
    await unfoldSession(t, /Séance B/);
    await t.tap("Modifier Séance B");
    const s = await panel(/^Séance B$/);
    await t.tap("Monter la séance", s);
    await done(s);
    const first = await textOf(t.page.locator(".cb-ses-toggle").first());
    ok(/Séance B/.test(first), `première séance après « Monter » : ${first}`);
    await t.tap(/^Enregistrer$/);
    const order1 = await t.world((w, id) => w.programs.find(p => p.id === id).sessions.map(s => s.name), pid);
    ok(order1[0] === "Séance B", `ordre enregistré : ${order1.join(", ")}`);
    await t.undoToast(/Programme enregistré/);
    const order2 = await t.world((w, id) => w.programs.find(p => p.id === id).sessions.map(s => s.name), pid);
    ok(order2[0] === "Séance A jambes", `après « Annuler » l'ordre reste ${order2.join(", ")}`);
    const first2 = await textOf(t.page.locator(".cb-ses-toggle").first());
    ok(/Séance A jambes/.test(first2), `l'écran montre encore « ${first2} » en premier après « Annuler »`);
  });
  await t.step("« Annuler les modifications » (confirmation) remet la dernière version", async () => {
    await unfoldSession(t, /Séance C/);
    await t.tap("Modifier Séance C");
    const s = await panel(/^Séance C$/);
    await t.fill("Nom de la séance", "Séance C à jeter", s);
    await done(await wide() ? s : t.sheet());
    await t.see(/Séance C à jeter/);
    await t.tap(/^Annuler les modifications$/);
    const c = await t.sheetOpen(/Annuler les modifications \?/);
    await t.tap(/^Annuler les modifications$/, c);
    await t.notSee(/Séance C à jeter/, "la modification annulée reste affichée");
    await t.notSee(/Modifications non enregistrées/, "la barre « Modifications non enregistrées » reste après l'annulation");
  });
  await t.step("enregistré : rechargement, programme dans « Mes programmes »", async () => {
    await t.reload();
    await t.see(/Séance A jambes/);
    const r = await t.saved("demo", (w, id) => { const p = w.programs.find(p => p.id === id); return p && { names: p.sessions.map(s => s.name), circuit: p.sessions[0].blocks.some(b => b.type === "circuit") }; }, pid);
    ok(r && r.names.join("|") === "Séance A jambes|Séance B|Séance C", `séances enregistrées : ${r && r.names.join(", ")}`);
    ok(r.circuit, "bloc Circuit perdu au rechargement");
    await t.go("#/coach/programmes");
    await t.see(/Mes programmes/);
    await t.see(/Full body débutant \(ma version\)/);
  });
});

/* ---------- Import : relecture fidèle ---------- */

const normName = x => String(x || "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
const normLine = x => String(x || "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
const itemsOfProgram = p => p.sessions.flatMap(s => s.blocks.flatMap(b => b.items || []));
const WEEKDAYS = /^(?:\s*(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lun|mar|mer|jeu|ven|sam|dim)\.?\s*)+$/i;

/**
 * Relecture d'un import : ce que l'écran montre est exactement ce que l'IA a lu, rien d'inventé, rien de perdu.
 * `res` : résultat enregistré (`{ program, lines, unmapped }`). Renvoie le nombre de lignes « gardé tel quel ».
 */
async function checkReview(t, res, { label = "ia" } = {}) {
  const p = res.program;
  await t.see(/Relecture/, { timeout: 15000, msg: "l'écran de relecture n'apparaît pas" });
  await t.see(label === "ia" ? /Rédigé par l'IA, à relire/ : /Exemple/);
  await t.see(new RegExp(`${p.sessions.length} séances`), { msg: `le nombre de séances lu (${p.sessions.length}) n'est pas annoncé` });
  // Structure : toutes les séances dépliées, chaque exercice lu par l'IA, et seulement eux.
  for (let i = 0; i < 3; i++) {
    const closed = t.page.locator(".cb-ses-toggle[aria-expanded=false]");
    if (!(await closed.count())) break;
    await closed.first().click();
  }
  const shown = (await t.page.locator(".cb-item-name").allInnerTexts()).map(normName);
  const want = itemsOfProgram(p).map(i => normName(i.name));
  const missing = want.filter(n => { const k = shown.indexOf(n); if (k < 0) return true; shown.splice(k, 1); return false; });
  ok(!missing.length, `exercice(s) lu(s) par l'IA absent(s) de la relecture : ${missing.join(", ")}`);
  ok(!shown.length, `exercice(s) inventé(s) dans la relecture : ${shown.join(", ")}`);
  // Séries × répétitions recopiées.
  const descs = await t.page.locator(".cb-item").evaluateAll(els => els.map(e => ({ n: (e.querySelector(".cb-item-name")?.textContent || "").trim().toLowerCase(), d: (e.querySelector(".cb-item-desc")?.textContent || "").replace(/[\u00a0\u202f]/g, " ") })));
  for (const it of itemsOfProgram(p)) {
    if (typeof it.sets !== "number" || !(Array.isArray(it.reps) || typeof it.sec === "number")) continue;
    const d = descs.find(x => x.n === normName(it.name));
    ok(d && d.d.includes(`${it.sets} ×`), `« ${it.name} » : ${it.sets} séries attendues, la relecture affiche « ${d ? d.d : "?"} »`);
  }
  // Original : les lignes du document, dans l'ordre, et les lignes non comprises gardées telles quelles.
  // Téléphone : bascule « Programme / Original » ; grand écran : l'original est affiché à côté, sans bascule.
  const toggle = async re => { const b = t.page.getByRole("button", { name: re }).first(); if (await b.isVisible().catch(() => false)) await b.click(); };
  await toggle(/^Original/);
  await t.page.locator("ol.cb-src > li").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("l'original du document n'est pas affiché"); });
  const lines = await t.page.locator("ol.cb-src > li .cb-src-t").allInnerTexts();
  ok(lines.length === res.lines.length, `${lines.length} lignes dans « Original » au lieu de ${res.lines.length}`);
  res.lines.forEach((l, k) => ok(normLine(lines[k]) === normLine(l), `ligne ${k + 1} de l'original modifiée : « ${lines[k]} » au lieu de « ${l} »`));
  const kept = await t.page.locator("ol.cb-src > li").evaluateAll(els => els.map((e, k) => (e.querySelector(".cb-src-tag") ? k : -1)).filter(k => k >= 0));
  const restated = l => { const n = normName(l); return WEEKDAYS.test(l) || n.includes(normName(p.name)) || p.sessions.some(s => n.includes(normName(s.name))); };
  for (const u of res.unmapped || []) {
    const k = res.lines.findIndex(l => normLine(l) === normLine(u));
    ok(kept.includes(k) || restated(u), `ligne non comprise ni gardée ni reprise : « ${u} »`);
  }
  if (label === "ia" && kept.length) await t.see(new RegExp(kept.length > 1 ? `${kept.length} lignes n'ont pas été comprises` : "1 ligne n'a pas été comprise"));
  await toggle(/^Programme$/);
  return kept.length;
}

/** Enregistre la relecture comme modèle, ouvre l'éditeur, recharge : le programme enregistré est celui relu. */
async function saveImported(t, res) {
  let pid = "", name = "";
  await t.step("« Enregistrer ce programme » : programme enregistré, ouvert dans l'éditeur", async () => {
    await t.tap(/^Enregistrer ce programme$/);
    const s = await t.sheetOpen(/^Enregistrer ce programme$/);
    name = await plain(s.getByRole("textbox", { name: "Nom du programme" }).first().inputValue());
    ok(name.trim().length > 2, "aucun nom proposé pour le programme importé");
    await t.tap(/^Enregistrer$/, s);
    await t.see(/^Enregistré$/m);
    await t.see(new RegExp(`${res.program.sessions.length} séances, dans « Mes programmes »`));
    ok(await t.btn(/^Donner à mes élèves$/).isVisible(), "« Donner à mes élèves » n'est pas proposé juste après l'import");
    await t.tap(/^Voir le programme$/);
    await t.page.waitForFunction(() => /#\/coach\/programme\//.test(location.hash), null, { timeout: 8000 });
    pid = await t.page.evaluate(() => decodeURIComponent(location.hash.split("/programme/")[1].split("?")[0]));
  });
  await t.step("enregistré : rechargement, même contenu, dans « Mes programmes »", async () => {
    await t.reload();
    const r = await t.saved("demo", (w, id) => { const p = w.programs.find(p => p.id === id); return p ? { name: p.name, sessions: p.sessions.length, items: p.sessions.flatMap(s => s.blocks.flatMap(b => (b.items || []).map(i => i.name.toLowerCase()))) } : null; }, pid);
    ok(r, "programme importé absent après rechargement");
    ok(r.sessions === res.program.sessions.length, `${r.sessions} séances enregistrées au lieu de ${res.program.sessions.length}`);
    const want = itemsOfProgram(res.program).map(i => normName(i.name)).sort().join("|");
    ok(r.items.map(normName).sort().join("|") === want, "les exercices enregistrés diffèrent de ceux relus");
    await t.go("#/coach/programmes");
    await t.see(/Mes programmes/);
    await t.see(name.slice(0, 30));
  });
  return pid;
}

/** Choisit un fichier par le sélecteur de l'écran Importer (« PDF » ou « Photo d'une feuille »). */
async function pickFile(t, choice, file) {
  const [fc] = await Promise.all([
    t.page.waitForEvent("filechooser", { timeout: 8000 }).catch(() => null),
    t.tap(choice),
  ]);
  ok(fc, `« ${choice} » n'ouvre pas le choix d'un fichier`);
  await fc.setFiles(file);
}

J("C17", "coach", "Importer : « Essayer avec l'exemple » (sans IA), relire, enregistrer, ouvrir dans l'éditeur", { key: true }, async t => {
  t.aiOff();
  await t.enterCoach();
  await t.step("Programmes → Importer → « Essayer avec l'exemple »", async () => {
    await t.tap(/^Programmes$/);
    await t.tap(/^Ajouter un programme$/);
    const add = await t.sheetOpen(/Ajouter un programme/);
    await t.page.waitForTimeout(700); // la feuille ignore tout toucher juste après son ouverture
    await t.tap(/^Importer le mien/, add);
    await t.see(/Apporte ton programme/);
    await t.see(/Rien n'est inventé/);
    await t.tap(/^Essayer avec l'exemple$/);
  });
  let res = null;
  await t.step("relecture de l'exemple : rien n'est envoyé, original et structure concordent", async () => {
    res = await t.page.evaluate(async b => { const m = await import(`${b}src/ai/fallback.js`); const r = m.sampleImport(Date.now()); return { program: r.program, lines: r.lines, unmapped: r.unmapped }; }, t.base);
    await t.see(/Programme d'exemple/);
    await t.see(/Rien n'a été envoyé/);
    const kept = await checkReview(t, res, { label: "exemple" });
    ok(kept === (res.unmapped || []).length, `${kept} ligne(s) « gardé tel quel » au lieu de ${(res.unmapped || []).length}`);
    ok(!t.aiCalls.length, `${t.aiCalls.length} appel(s) à l'IA pour l'exemple`);
  });
  await saveImported(t, res);
});

for (const [id, cas, kind, file, extra] of [
  ["C18", "import_pdf", "PDF", "programme-julie.pdf", ""],
  ["C19", "import_photo", "Photo d'une feuille", "programme-julie.jpg", ""],
  ["C20", "import_long", "PDF", "programme-long.pdf", "long (superset, circuit, EMOM, AMRAP)"],
]) {
  J(id, "coach", `Importer ${kind === "PDF" ? "un PDF" : "une photo"} ${extra} avec l'IA simulée (${cas}) : relecture fidèle, rien d'inventé`.replace(/\s+/g, " "), { key: id === "C18", needsAI: true }, async t => {
    const rec = recorded(cas);
    const res = rec.json.result;
    t.aiMock({ import: () => ({ ...rec, delayMs: 1500 }) });
    await t.enterCoach();
    await t.step(`Importer → « ${kind} » → le fichier part à l'IA (lecture en cours)`, async () => {
      await t.go("#/coach/importer");
      await t.see(/Apporte ton programme/);
      await pickFile(t, new RegExp(`^${kind}`), join(AI_DIR, file));
      await t.see(/Voir l'exemple en attendant/, { msg: "pas d'écran de lecture (annulable, avec l'exemple en attendant)" });
      await t.see(/la lecture peut prendre jusqu'à/);
      if (kind !== "PDF") await t.see(/Photo préparée sur ton téléphone/);
      await t.see(/séances? trouvées?/, { timeout: 15000, msg: "« séances trouvées » n'est jamais annoncé" });
      const calls = t.aiCalls.filter(c => c.fn === "import");
      ok(calls.length === 1, `${calls.length} appel(s) d'import au relais`);
      ok(calls[0].kind === (kind === "PDF" ? "pdf" : "image"), `document envoyé comme « ${calls[0].kind} »`);
    });
    await t.step("relecture fidèle : chaque exercice lu, rien d'inventé, lignes non comprises gardées", async () => {
      await checkReview(t, res);
      if (cas === "import_long") {
        for (const b of [/Superset/, /Circuit/, /EMOM/, /AMRAP/]) await t.see(b, { msg: `bloc ${b.source} absent de la relecture` });
        await t.see(/Vélo 20 min en zone 2/);
      }
    });
    const pid = await saveImported(t, res);
    if (id === "C18") {
      await t.step("assigner le programme importé à Camille, dès sa prochaine séance", async () => {
        await t.go(`#/coach/assigner/${encodeURIComponent(pid)}`);
        await t.see(/Pour qui \?/);
        await t.page.getByRole("checkbox", { name: /^Camille Roux/ }).click();
        if (!t.wide) { await t.tap(/^Changer quand ça commence$/); await t.sheetOpen(/^Quand \?$/); await t.page.waitForTimeout(700); }
        await t.page.getByRole("radio", { name: nb(/^Dès sa prochaine séance/) }).click();
        await t.tap(/^Donner à Camille$/, t.wide ? undefined : t.page.locator(".sheet"));
        await t.toast(/Programme donné à Camille\. Il démarre à sa prochaine séance/);
        await t.reload();
        const r = await t.saved("demo", (w, id) => { const c = w.clients.find(c => c.id === "camille"); const p = w.programs.find(p => p.id === c.programId); return p ? { tpl: p.templateId, name: p.name } : null; }, pid);
        ok(r && r.tpl === pid, `Camille ne suit pas le programme importé (${JSON.stringify(r)})`);
      });
    }
  });
}

J("C21", "coach", "Importer : erreurs simulées (réseau coupé, 429, délai 504, relais muet, plafond de dépense), réessayer, repli", { needsAI: true }, async t => {
  const ok200 = recorded("import_pdf");
  let mode = "network";
  t.aiMock({ import: () => (mode === "network" ? AI_ERR.network : mode === "429" ? AI_ERR.rate429 : mode === "504" ? AI_ERR.timeout504 : mode === "hang" ? AI_ERR.hang : mode === "budget" ? AI_ERR.budget : ok200) });
  // Horloge de la page pilotable (le temps s'écoule normalement) : pour franchir le délai de lecture sans l'attendre.
  await t.page.clock.install({ time: START || new Date() });
  await t.enterCoach();
  const file = join(AI_DIR, "programme-julie.pdf");
  await t.step("réseau coupé : « pas joignable », Réessayer et Saisir à la main proposés", async () => {
    await t.go("#/coach/importer");
    await pickFile(t, /^PDF/, file);
    await t.see(/L'IA n'est pas joignable pour l'instant/, { timeout: 15000 });
    await t.notSee(/Pas de connexion/, "« Pas de connexion » affiché alors que le téléphone est en ligne");
    ok(await t.btn(/^Réessayer$/).isVisible(), "pas de « Réessayer » après une coupure réseau");
    ok(await t.btn(/^Saisir à la main$/).isVisible(), "pas de « Saisir à la main » après une coupure réseau");
  });
  await t.step("429 : message « Beaucoup de demandes », puis Réessayer", async () => {
    mode = "429";
    await t.tap(/^Réessayer$/);
    await t.see(/Beaucoup de demandes d'un coup/, { timeout: 15000 });
    ok(await t.btn(/^Essayer avec l'exemple$/).isVisible(), "pas de repli « Essayer avec l'exemple » après un 429");
  });
  await t.step("504 : « L'IA met trop de temps à lire ce document »", async () => {
    mode = "504";
    await t.tap(/^Réessayer$/);
    await t.see(/L'IA met trop de temps à lire ce document/, { timeout: 15000 });
    await t.see(/importe-le en plusieurs parties/);
  });
  await t.step("relais muet : lecture en cours (annulable), puis délai dépassé au bout de 2 min 30 (horloge avancée)", async () => {
    mode = "hang";
    await t.tap(/^Réessayer$/);
    await t.see(/Ton copilote lit/i);
    ok(await t.btn(/^Annuler$/).isVisible(), "pas d'« Annuler » pendant la lecture");
    const said = (await t.text()).match(/jusqu'à (\d+)\s*minutes/);
    await t.page.clock.fastForward("02:20");
    await t.see(/Ton copilote lit/i, { msg: "la lecture s'arrête avant 2 min 30" });
    await t.page.clock.fastForward("00:15");
    await t.see(/L'IA met trop de temps à lire ce document/, { timeout: 15000, msg: "pas de message « trop de temps » après 2 min 35 sans réponse" });
    ok(await t.btn(/^Réessayer$/).isVisible(), "pas de « Réessayer » après le délai dépassé");
    ok(await t.btn(/^Essayer avec l'exemple$/).isVisible(), "pas de repli « Essayer avec l'exemple » après le délai dépassé");
    if (said && Number(said[1]) * 60 > 150) t.note(`Pendant la lecture, l'écran annonce « jusqu'à ${said[1]} minutes », mais l'app abandonne à 2 min 30 (AI_TIMEOUTS.import = 150 000 ms arrondi à ${said[1]} min : src/views/coach/import.js, MAX_MIN).`);
  });
  await t.step("Réessayer quand le relais répond : la relecture arrive", async () => {
    mode = "ok";
    await t.tap(/^Réessayer$/);
    await t.see(/Relecture/, { timeout: 15000 });
    await t.see(/Rédigé par l'IA, à relire/);
    await t.tap("Recommencer avec un autre document");
    const c = await t.sheetOpen(/Recommencer avec un autre document \?/);
    await t.tap(/^Recommencer$/, c);
    await t.see(/Apporte ton programme/);
  });
  await t.step("plafond de dépense atteint : copilote indisponible, repli sur l'exemple", async () => {
    mode = "budget";
    await pickFile(t, /^PDF/, file);
    await t.see(/n'est pas disponible pour le moment|limite de ce mois-ci/, { timeout: 15000 });
    if (!/limite de ce mois-ci/.test(await t.text())) t.note("plafond de dépense : l'écran Importer affiche « Ton copilote n'est pas disponible pour le moment. » sans reprendre le motif du relais (« … a atteint sa limite de ce mois-ci »)");
    ok(await t.btn(/^Saisir à la main$/).isVisible(), "pas de « Saisir à la main » quand l'IA est au plafond");
    await t.tap(/^Essayer avec l'exemple$/);
    await t.see(/Programme d'exemple/);
    await t.see(/Relecture/);
  });
  await t.step("après le plafond, aucun nouvel appel pendant 10 min : l'écran le dit tout de suite", async () => {
    const before = t.aiCalls.length;
    await t.go("#/coach/programmes");
    await t.go("#/coach/importer");
    const ab = await t.sheet().isVisible().catch(() => false);
    if (ab) { await t.tap(/^Abandonner$/, t.sheet()).catch(() => {}); }
    await t.see(/Apporte ton programme|Relecture/);
    ok(t.aiCalls.length === before, "le relais est rappelé alors qu'il vient de répondre « plafond atteint »");
  });
});

J("C22", "coach", "Inviter par lien : formulaire, mot de bienvenue, QR, copier le lien, WhatsApp/SMS, arrivée simulée", { key: true }, async t => {
  await t.enterCoach();
  const hello = "Bienvenue Zoé ! On commence en douceur lundi, je suis là si besoin.";
  let link = "", cid = "";
  await t.step("Élèves → Ajouter un élève : prénom, objectif, programme suggéré, mot de bienvenue", async () => {
    await t.tap(/^Élèves$/);
    await t.tap(/^Ajouter un élève$/);
    await t.see(/Ajouter un élève/);
    await t.fill(/^Prénom/, "Zoé");
    await t.tap(/^Plus d'options/);
    await t.chip("Force");
    const sel = t.page.getByRole("combobox", { name: "Programme" }).first();
    const v = await plain(sel.inputValue());
    ok(v && v !== "", "aucun programme de départ suggéré pour l'objectif « Force »");
    const area = t.page.getByRole("textbox", { name: "Mot de bienvenue" }).first();
    await area.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de champ « Mot de bienvenue » dans « Plus d'options »"); });
    ok((await plain(area.inputValue())).trim().length > 10, "aucun mot de bienvenue proposé par défaut");
    await area.fill(hello);
    await t.see(new RegExp(`${hello.length} / 280`), { msg: "le compteur du mot de bienvenue ne suit pas" });
    if (t.wide) await t.see(hello.slice(0, 30), { msg: "l'aperçu ne reprend pas le mot de bienvenue" });
    await t.tap(/^Créer son lien$/);
  });
  await t.step("écran du lien : un bouton pour l'envoyer, un code à scanner, et la démo dit qu'elle ne relie pas les téléphones", async () => {
    await t.page.waitForFunction(() => /inviter\?eleve=/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'écran de partage ne s'ouvre pas"); });
    cid = await t.page.evaluate(() => decodeURIComponent(location.hash.split("eleve=")[1].split("&")[0]));
    const qr = t.page.getByRole("img", { name: /Code QR du lien de Zoé/ }).first();
    await qr.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de QR code visible pour l'invitation"); });
    const box = await qr.boundingBox();
    ok(box && box.width >= 150 && box.height >= 150, `QR code trop petit pour être scanné (${box && Math.round(box.width)} px)`);
    await t.see(/Envoie ce lien à Zoé/);
    await t.see(/Zoé est à côté de toi \? Fais scanner ce code\./);
    await t.see(/Démo : ce lien montre l'app de Zoé, il ne relie pas vos téléphones\.\s+Créer mon vrai espace/);
    await t.notSee(/En attente|pas encore ouvert/i);
  });
  await t.step("« Copier le lien » : lien d'invitation complet dans le presse-papiers", async () => {
    await t.tap(/^Copier le lien$/);
    await t.toast(/Lien copié|le lien est sélectionné/);
    link = await t.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    if (!link) link = await plain(t.page.getByRole("textbox", { name: "Lien d'invitation" }).inputValue().catch(() => ""));
    ok(/#\/rejoindre\?/.test(link), `lien copié inattendu : « ${link.slice(0, 80)} »`);
    ok(/[?&]p=Zo/.test(link), "le prénom de l'élève n'est pas dans le lien");
    const wa = await t.page.getByRole("link", { name: /WhatsApp/ }).getAttribute("href");
    ok(wa && wa.startsWith("https://wa.me/?text=") && decodeURIComponent(wa).includes("#/rejoindre?"), "le message WhatsApp ne contient pas le lien");
    const sms = await t.page.getByRole("link", { name: /Par SMS/ }).getAttribute("href");
    ok(sms && sms.startsWith("sms:") && decodeURIComponent(sms).includes("#/rejoindre?"), "le SMS ne contient pas le lien");
  });
  await t.step("une fois le lien copié : l'app le note, sans prétendre savoir s'il est ouvert", async () => {
    await t.see(/Copié à l'instant\./);
    await t.notSee(/En attente|a ouvert/i);
    await t.see(/Finalement pas envoyé/);
  });
  await t.step("enregistré : l'invitation existe après rechargement", async () => {
    await t.reload();
    await t.see(/Envoie ce lien à Zoé/);
    await t.see(/Copié (?:à l'instant|il y a)/);
    const c = await t.saved("demo", (w, id) => { const c = w.clients.find(c => c.id === id); return c ? { first: c.firstName, welcome: c.invite && c.invite.welcome, code: c.invite && c.invite.code } : null; }, cid);
    ok(c && c.first === "Zoé", `élève invité enregistré : ${JSON.stringify(c)}`);
    ok(c.welcome === hello, "mot de bienvenue non enregistré tel quel");
  });
  await t.step("« Simuler son arrivée (démo) » : Zoé a rejoint, sa fiche s'ouvre", async () => {
    await t.tap(/^Simuler son arrivée/);
    await t.toast(/Zoé a rejoint ton suivi/);
    await t.see(/Zoé est là !/);
    await t.tap(/^Ouvrir sa fiche$/);
    await t.see(/Zoé/);
    await t.ficheTab("Messages");
    await t.see(hello.slice(0, 30), { msg: "le mot de bienvenue n'est pas le premier message du fil de Zoé" });
  });
});

J("C23", "coach", "Paiements : chiffres du mois, relancer un retard, filtres, export CSV de l'année, renouveler un forfait", { se: true }, async t => {
  await t.enterCoach();
  let late = "", total = 0;
  await t.step("Paiements : encaissé, attendu, seuils", async () => {
    await t.tap(/^Paiements/);
    await t.see(/Encaissé ce mois-ci/);
    const enc = ((await t.text()).match(/Encaissé ce mois-ci\s+([\d  ]+) €/) || [])[1];
    await t.tap(/^Seuils de l'année/);
    await t.see(/Franchise de TVA/);
    await t.see(/37 500 €/);
    await t.see(/83 600 €/);
    await t.tap(/^Retour$/);
    await t.tap(/^Chiffres du mois/);
    await t.see(/Attendu ce mois/);
    const txt = await t.text();
    const same = (txt.match(/Encaissé ce mois\s+([\d  ]+) €/) || [])[1];
    const dec = (txt.match(/Décembre 2026\s+([\d  ]+) € encaissés/) || [])[1];
    ok(enc && dec && same === enc && enc.replace(/\s/g, "") === dec.replace(/\s/g, ""), `« Encaissé ce mois » (${enc}, ${same}) ≠ revenus de décembre (${dec})`);
    await t.tap(/^Retour$/);
  });
  await t.step("« Relancer » un paiement en retard : message proposé, envoyé", async () => {
    const card = t.page.locator("button.cc-who").first();
    late = ((await card.getAttribute("aria-label")) || "").replace(/^Fiche de /, "").split(" ")[0];
    await t.tap(/^Relancer$/);
    const s = await t.sheetOpen(/./);
    const v = await plain(s.getByRole("textbox", { name: "Message" }).inputValue());
    ok(v.trim().length > 20 && !/undefined|NaN/.test(v), `message de relance proposé : « ${v.slice(0, 60)} »`);
    await t.tap(/^Envoyer$/, s);
    await t.sheetClosed();
    await t.toast(/./);
  });
  await t.step("filtre « En retard » : seulement les retards", async () => {
    await t.tap(/^Par élève/);
    await t.chip(/^En retard/);
    const rows = await t.page.locator("button.row").filter({ hasText: /€/ }).allInnerTexts();
    ok(rows.length >= 1 && rows.every(r => /en retard/i.test(r)), `filtre « En retard » : ${rows.length} ligne(s), dont ${rows.filter(r => !/en retard/i.test(r)).length} sans retard`);
    await t.chip(/^Tous/);
    total = Number((((await t.text()).match(/Payé en 2026\s+([\d  ]+) €/) || [])[1] || "").replace(/\s/g, ""));
    await t.tap(/^Retour$/);
  });
  await t.step("export CSV : livre des recettes (échéance, encaissé le), fichier Excel français (BOM, « ; », virgule), total = encaissé", async () => {
    await t.tap("Exporter les paiements (CSV)");
    const sheet = await t.sheetOpen(/Exporter les paiements/);
    const [dl] = await Promise.all([
      t.page.waitForEvent("download", { timeout: 10000 }).catch(() => null),
      t.tap("Exporter les paiements de l'année (CSV)", sheet),
    ]);
    ok(dl, "aucun fichier téléchargé");
    ok(/^elan-paiements-2026\.csv$/.test(dl.suggestedFilename()), `nom du fichier : ${dl.suggestedFilename()}`);
    const buf = readFileSync(await dl.path());
    const text = buf.toString("utf8");
    ok(text.charCodeAt(0) === 0xfeff, "pas de BOM UTF-8 : Excel affichera mal les accents");
    const rows = text.slice(1).split("\r\n").map(l => l.split(";"));
    ok(rows[0].join(";") === "Échéance;Encaissé le;Élève;Libellé;Montant (€);Statut;Mode de règlement;Reste dû (€)", `en-tête : ${rows[0].join(";")}`);
    ok(rows.length > 10, `${rows.length - 1} paiement(s) seulement`);
    ok(rows.slice(1).every(r => r.length === 8), "lignes avec un nombre de colonnes différent");
    ok(rows.slice(1).every(r => (r[5] === "Payé" ? r[7] === "0" : r[7] === r[4])), "« Reste dû » faux (0 si payé, le montant sinon)");
    ok(rows.slice(1).every(r => /^\d{2}\/\d{2}\/\d{4}$/.test(r[0])), "échéances hors format JJ/MM/AAAA");
    // Payé : encaissé en 2026 (l'année du fichier) ; pas encore payé : pas de date d'encaissement, échéance en 2026.
    ok(rows.slice(1).every(r => (r[5] === "Payé" ? /^\d{2}\/\d{2}\/2026$/.test(r[1]) : r[1] === "" && /\/2026$/.test(r[0]))), "« Encaissé le » absent d'un paiement payé, ou présent sur un impayé");
    ok(rows.slice(1).every(r => /^\d+(,\d+)?$/.test(r[4])), "montants hors format français (virgule)");
    ok(rows.slice(1).every(r => /^(Payé|En attente|En retard)$/.test(r[5])), "statut inconnu dans le CSV");
    const paid = rows.slice(1).filter(r => r[5] === "Payé").reduce((a, r) => a + Number(r[4].replace(",", ".")), 0);
    ok(total && Math.round(paid) === total, `CSV : ${paid} € payés ; écran : ${total} € encaissés`);
    await t.toast(/Fichier prêt/);
  });
  await t.step("relance enregistrée dans le fil de l'élève", async () => {
    await t.reload();
    const n = await t.saved("demo", (w, f) => { const c = w.clients.find(c => c.firstName === f); return c ? w.messages.filter(m => m.clientId === c.id && m.from === "coach" && m.at > Date.now() - 300000).length : -1; }, late);
    ok(n >= 1, `relance de ${late} non enregistrée`);
  });
  await t.step("« Renouveler le forfait » depuis la carte de Sophie (bientôt fini) : pré-rempli, paiement en attente, annulable", async () => {
    await t.tap(/^Paiements/);
    const attendu = async () => Number((((await t.text()).match(/Encore ([\d ]+) € attendus/) || [])[1] || "").replace(/\s/g, "") || NaN);
    const sophie = () => t.world(w => { const c = w.clients.find(c => c.firstName === "Sophie"); return { b: c.billing, n: c.billing.payments.length }; });
    const card = t.page.locator(".cc-pack").filter({ hasText: /Sophie/ });
    const a0 = await attendu(), s0 = await sophie();
    await t.tap(/^Sophie Laurent Forfait : 2 séances restantes/, card);
    await t.tap(/^Renouveler le forfait$/, card);
    const s = await t.sheetOpen(/Renouveler le forfait de Sophie/);
    const txt = await textOf(s);
    ok(/Forfait actuel : 8 séances décomptées sur 10/.test(txt) && /Le nouveau commence aujourd'hui/.test(txt), `feuille : « ${txt.slice(0, 120)} »`);
    const price = await plain(s.getByRole("textbox", { name: "Prix du forfait en euros" }).inputValue());
    ok(price === "480", `prix proposé : ${price} (attendu : celui du forfait actuel, 480)`);
    ok(/Reporter les 2 séances/.test(txt) && /Le nouveau forfait compte 12 séances : 10 \+ 2/.test(txt), `report des 2 séances restantes non proposé : « ${txt.slice(0, 400)} »`);
    await t.tap(/^Renouveler$/, s);
    await t.sheetClosed();
    await t.toast(/Forfait de Sophie renouvelé : 10 séances \+ 2 reportées, 480 €, paiement en attente/);
    const r = await t.world(w => { const c = w.clients.find(c => c.firstName === "Sophie"); return { b: c.billing, p: c.billing.payments.filter(p => p.id === `pay_${c.id}_forfait_${c.billing.start}`) }; });
    ok(r.b.sessionsUsed === 0 && r.b.sessionsTotal === 12 && r.b.price === 480, `forfait renouvelé (10 + 2 reportées) : ${JSON.stringify({ ...r.b, payments: undefined })}`);
    ok(r.p.length === 1 && r.p[0].status === "en_attente" && r.p[0].amount === 480, `paiement du nouveau forfait : ${JSON.stringify(r.p)}`);
    ok(await card.waitFor({ state: "detached", timeout: 4000 }).then(() => true, () => false), "la carte « Bientôt fini » de Sophie reste après le renouvellement");
    const a1 = await attendu();
    ok(a1 - a0 === 480, `encore attendu : ${a0} € → ${a1} € (le forfait de 480 € en attente doit s'y ajouter)`);
    await t.undoToast(/renouvelé/);
    ok(await card.waitFor({ state: "visible", timeout: 4000 }).then(() => true, () => false), "« Annuler » : la carte du forfait de Sophie ne revient pas");
    const back = await sophie();
    ok(JSON.stringify(back) === JSON.stringify(s0), "« Annuler » ne rend pas le forfait d'avant (ou laisse le paiement)");
    ok(await attendu() === a0, "« Annuler » : l'attendu ne revient pas");
  });
  await t.step("renouvelé depuis la fiche, puis rouvert le même jour : rien n'est doublé, la feuille dit pourquoi", async () => {
    await t.openClient("Sophie");
    await t.ficheTab("Paiements");
    await t.tap(/^Renouveler le forfait$/);
    let s = await t.sheetOpen(/Renouveler le forfait de Sophie/);
    await t.tap(/^Renouveler$/, s);
    await t.sheetClosed();
    await t.toast(/Forfait de Sophie renouvelé : 10 séances \+ 2 reportées/);
    const once = await t.world(w => JSON.stringify(w.clients.find(c => c.firstName === "Sophie").billing));
    await t.tap(/^Renouveler le forfait$/);
    s = await t.sheetOpen(/Renouveler le forfait de Sophie/);
    const txt = await textOf(s);
    ok(/Forfait déjà pris aujourd'hui/.test(txt) && /12 séances, 480 €/.test(txt) && /« Formule et tarif »/.test(txt), `feuille rouverte : « ${txt.slice(0, 300)} »`);
    ok(await s.getByRole("button", { name: /^Renouveler$/ }).count() === 0, "un deuxième « Renouveler » reste proposé le même jour");
    await t.tap(/^Fermer$/, s);
    await t.sheetClosed();
    const twice = await t.world(w => JSON.stringify(w.clients.find(c => c.firstName === "Sophie").billing));
    ok(twice === once, "le forfait a changé alors que rien n'a été renouvelé");
  });
});

J("C24", "coach", "Réglages et règles : séance manquée, seuil de douleur, délai de réponse, mot « client », thème", { se: true }, async t => {
  await t.enterCoach();
  await t.step("Moi → Séance manquée « Sauter », montée des charges « Avec mon accord »", async () => {
    await t.tap(/^Moi$/);
    await t.tap(/^Ma façon de coacher/);
    await t.tap(/^Sauter$/);
    await t.see(/Elle est laissée de côté/);
    await t.tap(/^Avec mon accord$/);
    await t.see(/Chaque hausse attend ton accord dans « Aujourd'hui »/);
  });
  await t.step("seuil de douleur 4 → 5 /10 : l'explication suit", async () => {
    await t.tap("Seuil de douleur, sur 10 : plus");
    await t.see(/À partir de 5\/10/);
  });
  await t.step("délai de réponse « sous 48 h »", async () => {
    await t.chip("sous 48 h");
    await t.see(/Répond sous 48 h/);
  });
  await t.step("mot « Client » : l'onglet devient « Clients »", async () => {
    await t.tap(/^Retour$/);
    await t.tap(/Mon profil et ma marque$/);
    await t.tap(/^Client$/);
    await t.see(/l'onglet « Clients »/);
    await t.tap(/^Clients$/);
    await t.see(/clients suivis/i);
    ok(await t.btn(/^Ajouter un client$/).isVisible().catch(() => false), "le bouton « Ajouter un client » n'apparaît pas");
  });
  await t.step("thème Sombre puis Auto", async () => {
    await t.tap(/^Moi$/);
    await t.tap(/^Affichage/);
    await t.tap(/^Sombre$/);
    const dark = await t.page.evaluate(() => document.documentElement.dataset.theme || document.documentElement.className || getComputedStyle(document.body).colorScheme);
    ok(/dark|sombre/i.test(dark), `le thème sombre ne s'applique pas (${dark})`);
    await t.tap(/^Auto$/);
  });
  await t.step("enregistré après rechargement, visible côté élève", async () => {
    await t.reload();
    const r = await t.saved("demo", w => ({ rules: w.coach.rules || {}, word: w.coach.word, reply: w.coach.replyDelay }));
    ok(r.rules.missed === "sauter", `règle « séance manquée » enregistrée : ${r.rules.missed}`);
    ok(r.rules.painThreshold === 5, `seuil de douleur enregistré : ${r.rules.painThreshold}`);
    ok(r.rules.autoProgression === false, `montée des charges enregistrée : ${r.rules.autoProgression}`);
    ok(r.word === "client", `mot enregistré : ${r.word}`);
    await t.see(/Clients/);
    await t.pickStudent("Julie");
    await t.tap(/^Messages(?:\W|$)/);
    await t.see(/Répond sous 48 h/, { msg: "l'élève ne voit pas le nouveau délai de réponse" });
  });
});

J("C25", "coach", "Modes Essentiel / Complet / Expert : ce que voit chaque élève", {}, async t => {
  await t.enterCoach();
  await t.step("fiche › Infos : niveau de chacun", async () => {
    for (const [who, lvl] of [["Martine", "Essentiel"], ["Julie", "Complet"], ["Antoine", "Expert"]]) {
      await t.openClient(who);
      await t.ficheTab("Infos");
      const row = await textOf(t.page.locator(".ca-tabbody button.row").filter({ hasText: "Son suivi" }).first());
      ok(new RegExp(lvl).test(row), `${who} n'apparaît pas en ${lvl} : « ${row.slice(0, 80)} »`);
    }
  });
  await t.step("Essentiel (Martine) : pas de chiffres de nutrition, pas de RIR", async () => {
    await t.pickStudent("Martine");
    await t.see(/Bon(?:jour|soir) Martine/);
    await t.notSee(/kcal|Protéines|RIR|RPE/, "chiffres avancés affichés en Essentiel");
    await openDay(t, "Mes repas");
    await t.see(/sans chiffres/i);
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("Complet (Julie) : forme du jour, pesée, habitudes, sans calories", async () => {
    await t.pickStudent("Julie");
    await t.see(/Mon poids/);
    ok(await t.page.locator(".sa-myday [role=checkbox]").count() > 0, "aucune habitude à cocher sur l'accueil");
    await t.notSee(/kcal/, "calories affichées en Complet sans suivi des calories");
  });
  await t.step("Expert (Antoine) : calories, protéines, cible du coach", async () => {
    await t.pickStudent("Antoine");
    await openDay(t, "Mes repas");
    await t.see(/kcal/);
    await t.see(/Protéines/);
    await t.see(/Cible fixée par Léa/);
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
});

J("C26", "coach", "Mode présentation (ordinateur) : coach et téléphone côte à côte, en direct", { only: "ecran", key: true }, async t => {
  await t.enterCoach();
  const msg = "Petite question : je peux décaler ma séance à demain ?";
  await t.step("Démo → Mode présentation : deux volets", async () => {
    await t.tap(/Démo/);
    const s = await t.sheetOpen(/^Démo$/);
    await t.tap(/^Mode présentation/, s);
    await t.page.waitForFunction(() => location.hash.startsWith("#/presentation"), null, { timeout: 8000 });
    await t.page.locator(".present-left .pane").getByText(/Bon(?:jour|soir) Léa/).first().waitFor({ timeout: 8000 }).catch(() => { throw new Check("le volet coach ne montre pas la file"); });
    await t.page.locator(".present-right .phone").getByText(/Bon(?:jour|soir) Julie/).first().waitFor({ timeout: 8000 }).catch(() => { throw new Check("le téléphone ne montre pas l'app de Julie"); });
  });
  await t.step("le téléphone écrit à Léa : le volet coach le reçoit au même instant", async () => {
    const phone = t.page.locator(".present-right .phone");
    await phone.getByRole("button", { name: /^Messages(?:\W|$)/ }).first().click();
    await phone.getByRole("textbox", { name: "Message à Léa" }).fill(msg);
    await phone.getByRole("button", { name: "Envoyer à Léa" }).click();
    await t.page.locator(".present-left .pane").getByText(/Julie t'a écrit|Julie/).first().waitFor({ timeout: 8000 });
    await t.page.waitForFunction(m => (document.querySelector(".present-left .pane")?.innerText || "").replace(/[\u00a0\u202f]/g, " ").includes(m.slice(0, 30)), msg, { timeout: 8000 })
      .catch(() => { throw new Check("le message de l'élève n'apparaît pas dans le volet coach"); });
  });
  await t.step("changer l'élève affiché sur le téléphone", async () => {
    await t.page.getByLabel("Élève affiché sur le téléphone").selectOption({ label: "Antoine Garnier" });
    await t.page.locator(".present-right .phone").getByText(/Bon(?:jour|soir) Antoine/).first().waitFor({ timeout: 8000 }).catch(() => { throw new Check("le téléphone ne passe pas sur Antoine"); });
  });
  await t.step("Quitter : retour à l'espace coach", async () => {
    await t.page.getByRole("button", { name: /^Quitter$/ }).click();
    await t.page.waitForFunction(() => location.hash.startsWith("#/coach"), null, { timeout: 8000 });
    await t.see(/Bon(?:jour|soir) Léa/);
  });
});

J("C27", "coach", "Scénario en direct ×4 : séance de Julie, douleur au genou, carte Sécurité en tête, message de fin", { key: true }, async t => {
  await t.enterCoach();
  await t.step("Démo → « Lancer le direct » en ×4", async () => {
    await t.tap(/Démo/);
    const s = await t.sheetOpen(/^Démo$/);
    await t.see(/Scénario en direct/);
    const four = s.getByRole("radio", { name: /×4/ }).first();
    if (await four.isVisible().catch(() => false)) { if ((await four.getAttribute("aria-checked")) !== "true") await four.click(); }
    else await t.tap(/×4/, s);
    await t.tap(/^Lancer le direct$/, s);
    await t.sheetClosed();
    await t.page.waitForFunction(() => location.hash.startsWith("#/coach"), null, { timeout: 8000 });
    await t.page.locator(".live-pill").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de pastille du direct au-dessus de la file"); });
  });
  await t.step("×4 : les premières étapes arrivent seules (forme, début de séance)", async () => {
    await t.page.waitForFunction(() => /en séance/.test(document.querySelector(".live-pill")?.innerText || ""), null, { timeout: 15000 })
      .catch(() => { throw new Check("le direct n'avance pas tout seul en ×4 (Julie pas « en séance » après 15 s)"); });
  });
  const next = async () => {
    const b = t.page.locator(".live-pill").getByRole("button", { name: /^Étape suivante/ }).first();
    await b.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de bouton « Étape suivante » sur la pastille"); });
    await b.click();
  };
  await t.step("étapes suivantes jusqu'à la douleur : carte Sécurité en tête, exercice remplacé", async () => {
    for (let i = 0; i < 6; i++) {
      const st = await t.world(w => w.live && w.live.step);
      if (st >= 4) break;
      await next();
      await t.page.waitForTimeout(150);
    }
    await t.page.waitForFunction(() => { const c = document.querySelector(".ca-qwrap"); return !!c && /^c-sec-/.test(c.getAttribute("data-card") || "") && /genou/i.test(`${c.querySelector(".ca-hit")?.getAttribute("aria-label")} ${(/** @type {HTMLElement} */ (c)).innerText}`); }, null, { timeout: 8000 })
      .catch(() => { throw new Check("la carte Sécurité « genou » n'est pas en tête de la file"); });
    const sub = await t.world(w => { const d = Object.values(w.days.julie || {}).flatMap(d => d.sessions || []).find(s => s.status === "en_cours"); return d ? JSON.stringify(d).match(/rempla|substitu|swap/i) !== null : null; });
    ok(sub !== null, "aucune séance en cours pour Julie pendant le direct");
  });
  await t.step("rechargement en plein direct : rien de bloqué", async () => {
    await t.reload();
    await t.page.locator(".live-pill").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("la pastille du direct disparaît après un rechargement"); });
  });
  await t.step("jusqu'à la fin : séance terminée et message de Julie dans la file", async () => {
    for (let i = 0; i < 10; i++) {
      const done = await t.world(w => w.live && w.live.step >= 10);
      if (done) break;
      if (!(await t.page.locator(".live-pill").count())) break;
      await next();
      await t.page.waitForTimeout(150);
    }
    await t.see(/Merci pour l'alternative/, { timeout: 10000, msg: "le message de fin de Julie n'arrive pas dans la file" });
    await t.tap(/Démo/);
    const s = await t.sheetOpen(/^Démo$/);
    await t.see(/Scénario terminé/);
    await t.tap(/^Remettre Julie au début$/, s);
    await t.toast(/Julie repart du début|revenue à son départ/);
  });
});

J("C28", "coach", "Mentions et confidentialité : depuis l'accueil et depuis Moi", { se: true }, async t => {
  await t.step("accueil → « Mentions et confidentialité »", async () => {
    await t.open("#/");
    await t.tap(/^Mentions et confidentialité$/);
    await t.page.waitForFunction(() => location.hash.startsWith("#/mentions"), null, { timeout: 8000 });
    for (const h of [/Ce qu'est Élan/, /Avec un compte/, /La démo, et l'app sans coach/, /Intelligence artificielle/, /Santé/, /Hébergement/, /Crédits/]) await t.see(h);
    await t.see(/Le serveur ne peut pas le lire/);
    await t.see(/Anthropic \(États-Unis\)/);
    await t.see(/appelle le 15 ou le 112/);
    await t.see(/3114/);
    const txt = await t.text();
    if (!/éditeur|hébergé|hébergeur|contact|@/i.test(txt)) t.note("la page « Mentions » ne nomme ni éditeur, ni hébergeur, ni contact (mentions légales LCEN à vérifier avant diffusion publique)");
    await t.tap(/^Retour$/);
    await t.see(/Je suis coach/);
  });
  await t.step("espace coach → Moi → Mentions → retour à Moi", async () => {
    await t.enterCoach();
    await t.tap(/^Moi$/);
    await t.tap(/^Aide et mentions/);
    await t.tap(/^Mentions et confidentialité/);
    await t.see(/Avec un compte/);
    await t.tap(/^Retour$/);
    await t.see(/Je veux…/, { msg: "« Retour » ne ramène pas à l'aide" });
    await t.tap(/^Retour$/);
    await t.see(/Ma façon de coacher/, { msg: "« Retour » ne ramène pas à Moi" });
  });
});

J("C29", "coach", "Inviter une novice : Essentiel et repas « Aucun » par défaut, programme suggéré selon l'objectif, « Choisir plus tard » → mot de bienvenue sans programme ; l'élève lit les mêmes mots", {}, async t => {
  await t.enterCoach();
  let link = "";
  await t.step("Ajouter : trois champs, un programme déjà choisi ; tout le reste attend sous « Plus d'options »", async () => {
    await t.tap(/^Élèves$/);
    await t.tap(/^Ajouter un élève$/);
    await t.see(/Ajouter un élève/);
    await t.fill(/^Prénom/, "Nadia");
    const asked = await t.page.locator(".cc-inv-form input:visible, .cc-inv-form select:visible, .cc-inv-form textarea:visible").count();
    ok(asked === 3, `${asked} champs d'entrée au lieu de 3`);
    await t.notSee(/Repas :/, "un suivi des repas est choisi d'office");
    await t.tap(/^Plus d'options/);
  });
  const sel = t.page.getByRole("combobox", { name: "Programme" }).first();
  await t.step("objectif « Perte de poids », puis « Force » : le programme suggéré suit l'objectif (CB-13, CP-13)", async () => {
    await t.chip("Perte de poids");
    const lose = await plain(sel.inputValue());
    ok(lose, "aucun programme de départ choisi pour « Perte de poids »");
    await t.chip("Force");
    const force = await plain(sel.inputValue());
    ok(force && force !== lose, `même programme pour « Perte de poids » et « Force » (${force})`);
    await t.chip("Perte de poids");
    ok((await plain(sel.inputValue())) === lose, "revenir à « Perte de poids » ne redonne pas son programme");
  });
  await t.step("« Son app » : Essentiel, décrit comme l'élève le verra ; repas « Aucun » coché", async () => {
    const ess = t.page.locator(".cc-option").filter({ hasText: /^Essentiel/ }).first();
    ok((await ess.getAttribute("aria-pressed")) === "true", "Essentiel n'est pas coché");
    ok(/séance guidée/.test(await textOf(ess)) && /ressenti en mots/.test(await textOf(ess)), `Essentiel décrit : ${await textOf(ess)}`);
    const none = t.page.locator(".cc-option").filter({ hasText: /^Aucun/ }).first();
    ok((await none.getAttribute("aria-pressed")) === "true", "le suivi des repas « Aucun » n'est pas coché");
  });
  await t.step("« Choisir plus tard » : le mot de bienvenue ne promet plus un programme prêt (CP-14)", async () => {
    await sel.selectOption({ label: "Choisir plus tard" });
    const area = t.page.getByRole("textbox", { name: "Mot de bienvenue" }).first();
    await t.page.waitForFunction(() => /Je prépare ton programme/.test(document.querySelector("textarea")?.value || ""), null, { timeout: 4000 })
      .catch(() => { throw new Check("le mot de bienvenue promet encore un programme prêt"); });
    ok(!/programme est prêt/.test(await plain(area.inputValue())), "le mot de bienvenue dit « Ton programme est prêt » sans programme");
    await t.tap(/^Créer son lien$/);
    await t.page.waitForFunction(() => /inviter\?eleve=/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'écran de partage ne s'ouvre pas"); });
    await t.tap(/^Copier le lien$/);
    await t.toast(/Lien copié|le lien est sélectionné/);
    link = await t.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    if (!link) link = await plain(t.page.getByRole("textbox", { name: "Lien d'invitation" }).inputValue().catch(() => ""));
    ok(/[?&]t=-(?:&|$)/.test(link), `le lien ne dit pas « aucun programme » : ${link.slice(0, 160)}`);
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.step("Nadia ouvre le lien : « Léa prépare ton programme », puis son accueil", async () => {
    await s.page.goto(link);
    await s.settle();
    await s.see(/Léa prépare ton programme/, { timeout: 20000 });
    await s.notSee(/Ton programme est prêt/, "l'accueil promet un programme prêt");
    const last = await joinFlow(s, { coach: "Léa", first: "Nadia" });
    ok(/Léa la prépare en ce moment/.test(last), "le dernier écran ne dit pas que Léa prépare la première séance");
  });
  await s.step("le fil s'ouvre sur le mot de Léa, sans programme promis", async () => {
    const first = await s.world(w => { const id = w.me.clientId; const m = w.messages.filter(x => x.clientId === id).sort((a, b) => a.at - b.at)[0]; return m ? { from: m.from, text: m.text } : null; });
    ok(first && first.from === "coach" && /Je prépare ton programme/.test(first.text) && !/programme est prêt/.test(first.text), `premier message : ${JSON.stringify(first)}`);
  });
  await s.step("Moi › Mon suivi : « Niveau Essentiel, choisi par Léa », décrit avec les mots que Léa a lus (EQ-30)", async () => {
    await s.tap(/^Moi$/);
    await openMoi(s, "suivi");
    await s.see(/Niveau Essentiel, choisi par Léa/);
    await s.see(/ta séance guidée, ton ressenti en mots/);
    await s.notSee(/calories à compter|plan de repas/, "Moi parle de repas que le niveau ne montre pas");
  });
});

/* ============================== Parcours : élève ============================== */

/** Invitation créée par le coach (Élèves → Ajouter un élève), lien copié. Le coach est dans son espace. */
async function makeInvite(t, first, { goal = "Remise en forme", place = "", welcome = "", program = "" } = {}) {
  await t.tap(/^Élèves$/);
  await t.tap(/^Ajouter un élève$/);
  await t.see(/Ajouter un élève/);
  await t.fill(/^Prénom/, first);
  // L'objectif, le lieu et le mot de bienvenue attendent sous « Plus d'options » ; sans rien y changer, on ne l'ouvre pas.
  const more = goal !== "Remise en forme" || !!place || !!welcome;
  if (more) await t.tap(/^Plus d'options/);
  if (goal !== "Remise en forme") await t.chip(goal);
  if (place) await t.chip(place);
  if (program) {
    const sel = t.page.getByRole("combobox", { name: "Programme" }).first();
    await sel.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de choix « Programme »"); });
    const idx = await sel.evaluate((el, name) => [...el.options].findIndex(o => o.textContent.includes(name)), program);
    ok(idx >= 0, `programme « ${program} » absent de « Programme »`);
    await sel.selectOption({ index: idx });
  }
  if (welcome) {
    const area = t.page.getByRole("textbox", { name: "Mot de bienvenue" }).first();
    await area.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de champ « Mot de bienvenue »"); });
    await area.fill(welcome);
  }
  await t.tap(/^Créer son lien$/);
  await t.page.waitForFunction(() => /inviter\?eleve=/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'écran de partage ne s'ouvre pas"); });
  const cid = await t.page.evaluate(() => decodeURIComponent(location.hash.split("eleve=")[1].split("&")[0]));
  await t.tap(/^Copier le lien$/);
  await t.toast(/Lien copié|le lien est sélectionné/);
  let link = await t.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  if (!link) link = await plain(t.page.getByRole("textbox", { name: "Lien d'invitation" }).inputValue().catch(() => ""));
  ok(/#\/rejoindre\?/.test(link), `lien d'invitation inattendu : « ${link.slice(0, 80)} »`);
  return { link, cid };
}

/**
 * Accueil d'un élève invité : « Commencer » → prénom (prérempli) → santé en 7 questions (« Non » partout, ou « Oui » à la
 * question `yesAt`, ou les réponses `answers` dans l'ordre : "Non" | "Oui" | "Je ne sais pas" ; `zones` : libellés à
 * cocher sous « Où ? ») → ce que le coach voit (`scopes()`, « J'ai lu, continuer ») → « Bienvenue, Léo ! » (sans chrono) → `before(t)`
 * → « C'est parti ». Renvoie le texte du dernier écran.
 */
async function joinFlow(t, { coach, first, yesAt = -1, answers = null, zones = [], before = null, scopes = null }) {
  await t.see(new RegExp(`${coach} t'invite sur Élan`), { timeout: 20000 });
  await t.see(/Ni e-mail, ni mot de passe/);
  await t.tap(/^Commencer$/);
  await t.see(/Comment veux-tu qu'on t'appelle/);
  const f = t.page.getByRole("textbox", { name: "Ton prénom" }).first();
  const pre = await plain(f.inputValue().catch(() => ""));
  ok(pre === first, `prénom proposé : « ${pre} » au lieu de « ${first} »`);
  await t.tap(/^Continuer$/);
  await t.see(/Ta santé, en 7 questions/);
  await t.see(/Encore 7 réponses/, { msg: "le bouton ne dit pas combien de réponses il manque" });
  const groups = t.page.locator(".sc-hq");
  const n = await groups.count();
  ok(n === 7, `${n} questions de santé au lieu de 7`);
  for (let i = 0; i < n; i++) {
    const a = answers ? answers[i] : i === yesAt ? "Oui" : "Non";
    await groups.nth(i).getByRole("button", { name: a, exact: true }).click();
    if (i === 3 && zones.length) {
      const where = groups.nth(i).locator(".sc-hq-where");
      await where.waitFor({ state: "visible", timeout: 3000 }).catch(() => { throw new Check("pas de « Où ? » sous un « oui » aux os et articulations"); });
      for (const z of zones) await where.getByRole("button", { name: z, exact: true }).click();
    }
  }
  await t.tap(/^Continuer$/);
  await t.see(new RegExp(`Ce que ${coach} voit`));
  if (scopes) await scopes();
  await t.tap(/^J'ai lu, continuer$/);
  // ED-21 : pas de chrono pour l'élève (réservé au mode présentation) ; « Bienvenue, Nadia ! », puis le coach.
  await t.see(new RegExp(`Bienvenue, ${first}\\s*!`));
  await t.see(new RegExp(`${coach} a tout préparé`));
  const last = await t.text();
  ok(!/(?:Prête?|Tout est prêt) en \d/.test(last) && !(await t.page.locator(".sc-chrono").count()), "un chrono s'affiche pendant l'accueil de l'élève");
  if (before) await before(t);
  await t.tap(/^C'est parti$/);
  await t.page.waitForFunction(() => /^#\/eleve\/?$/.test(location.hash), null, { timeout: 10000 }).catch(() => { throw new Check("« C'est parti » ne mène pas à l'app élève"); });
  await t.settle();
  return last;
}

/**
 * Fait toutes les étapes de la séance en cours, d'un seul bouton en bas (« Mobilité faite », « Série faite », « Suivant : … », « C'est fait »…),
 * jusqu'à « Terminer la séance ». Un bloc au chrono se note sans l'attendre (« Je l'ai fait sans chrono »).
 */
async function runAllSteps(t, { max = 120, sets = null } = {}) {
  const page = t.page;
  for (let i = 0; i < max; i++) {
    const st = await page.evaluate(() => {
      const vis = el => !!el && el.checkVisibility();
      const find = (sel, re) => [...document.querySelectorAll(sel)].find(b => re.test((b.innerText || "").trim()) && vis(b));
      // Séries faites / prévues : l'attribut de l'en-tête (le texte dit « exercices »).
      const m = ((document.querySelector(".sa-head-sub") || document.body).getAttribute("data-sets") || "").match(/^(\d+)\/(\d+)$/);
      const main = [...document.querySelectorAll(".sa-dock .btn.primary")].filter(vis), free = find(".sa-step button", /^Je l'ai fait sans chrono/);
      return {
        done: m ? Number(m[1]) : -1,
        mains: main.length,
        label: main[0] ? main[0].innerText.trim() : "",
        free: free ? free.innerText.trim() : "",
        where: (document.querySelector(".sa-ex-name, .sa-step h2") || { innerText: "" }).innerText,
      };
    });
    if (sets != null && st.done >= sets) return i;
    if (/^Terminer la séance/.test(st.label)) { if (sets != null) throw new Check(`séance finie avant ${sets} séries`); return i; }
    if (st.free) { await page.locator(".sa-step").getByRole("button", { name: st.free, exact: true }).first().click(); await page.waitForTimeout(60); continue; }
    ok(st.mains === 1, `${st.mains} boutons pleins en bas de la séance au lieu d'un (« ${st.where} »)`);
    // Le même bouton, au même endroit : un doigt qui insiste (0,6 s) ne noterait rien de plus, une personne non plus.
    await page.locator(".sa-dock .btn.primary").first().click();
    await page.waitForTimeout(60);
  }
  throw new Check(`séance interminable (plus de ${max} gestes)`);
}

/** Après « Commencer » : la forme du jour, une fois par jour, en une feuille (« C'est parti ») ; sinon la séance s'ouvre aussitôt. */
async function goSession(t) {
  const ready = await t.page.waitForFunction(() => (document.querySelector(".sa-head") ? "seance"
    : [...document.querySelectorAll(".sheet:not([data-settling]) button")].some(b => /** @type {any} */ (b).innerText.trim() === "C'est parti" && b.checkVisibility()) ? "feuille" : null), null, { timeout: 8000 })
    .then(h => h.jsonValue()).catch(() => { throw new Check("« Commencer » n'ouvre ni la forme du jour ni la séance"); });
  if (ready === "feuille") await t.tap(/^C'est parti$/, t.sheet());
  await t.page.locator(".sa-head").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("la séance ne démarre pas"); });
}

/** Accueil élève → « Commencer » → la forme du jour, si elle n'est pas encore dite → séance du jour en cours. */
async function startToday(t) {
  await t.tap(/^Commencer$/);
  await goSession(t);
}

/** Une ligne de « ⋯ » (« Autres actions ») : `within` dit lequel (la carte du jour, l'en-tête de la séance…). */
async function more(t, re, within) {
  await t.tap(/^Autres actions/, within);
  await t.page.locator(".sheet[role=dialog]").last().waitFor({ state: "visible", timeout: 5000 });
  await t.page.waitForFunction(() => !document.querySelector(".sheet[data-settling]"), null, { timeout: 3000 }).catch(() => {});
  await t.tap(re, t.sheet());
}
/** Pendant la séance : ce qui est rare est dans « ⋯ » (remplacer, plan, revenir, arrêter…). */
const moreRun = (t, re) => more(t, re, ".sa-head");
/** Aujourd'hui → carte du jour → « ⋯ » → « Voir les exercices » : ce que la séance contient, avant de commencer. */
async function openPreview(t) {
  await more(t, /^Voir les exercices/, ".sa-hero, .sa-hero-soft");
  await t.see(/Ta séance du jour|Séance choisie|Au programme/);
}
/** Aujourd'hui → carte du jour → « ⋯ » → « Pas possible aujourd'hui » (ou « demain », « mercredi »…). */
const cantToday = (t, re = /^Pas possible aujourd'hui/) => more(t, re, ".sa-hero, .sa-hero-soft");
/** Ce que « ⋯ » de la carte du jour propose, en une ligne (vide sans « ⋯ »), puis le menu se referme. */
async function heroMenu(t) {
  const b = t.page.locator(".sa-hero, .sa-hero-soft").getByRole("button", { name: /^Autres actions/ }).first();
  if (!(await b.isVisible().catch(() => false))) return "";
  await b.click();
  const s = t.sheet();
  await s.waitFor({ state: "visible", timeout: 5000 });
  await t.page.waitForFunction(() => !document.querySelector(".sheet[data-settling]"), null, { timeout: 3000 }).catch(() => {}); // arrivée finie : Échap la ferme
  const txt = (await textOf(s)).replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ");
  await t.page.keyboard.press("Escape");
  await t.sheetClosed();
  return txt;
}
/** Aujourd'hui → « Noter quelque chose » → une ligne (« Mon poids », « Un repas », « Comment je me sens », « Dis-moi ce que tu as fait », « Un jour passé »). */
async function openNote(t, re) {
  await t.tap(/^Noter quelque chose/);
  const s = await t.sheetOpen(/./);
  await t.tap(re, s);
}
/** « Ma journée » : la feuille d'une ligne (« Mes repas », « Mon poids »), ouverte une seule fois. @param {any} t @param {string} what */
async function openDay(t, what) {
  const there = t.page.locator(".sheet[role=dialog]").filter({ has: t.page.locator(".sheet-head", { hasText: what }) });
  if (!(await there.count())) await t.tap(new RegExp(`^${what}`), ".sa-myday");
  return t.sheetOpen(new RegExp(`^${what}$`));
}
/** L'aperçu d'une séance : « Comment faire ? » de chaque exercice de `names`, là où se lit la raison de sa charge. → leurs textes. */
async function whyOf(t, ...names) {
  const out = [];
  for (const n of names) {
    await t.tap(new RegExp(`^Comment faire : ${reEsc(n)}`));
    const sh = await t.sheetOpen(new RegExp(reEsc(n)));
    out.push(await flatOf(sh));
    await t.tap(/^J'ai compris$/, sh);
    await t.sheetClosed();
  }
  return out.join(" ");
}
/** Moi → une de ses pages (« suivi », « donnees », « affichage », « aide »), par sa ligne. */
async function openMoi(t, page) {
  await t.tap({ suivi: /^Mon suivi/, donnees: /^Mes données/, affichage: /^Affichage/, aide: /^Aide/ }[page]);
  await t.page.waitForFunction(p => location.hash.includes(`/moi/${p}`), page, { timeout: 5000 }).catch(() => { throw new Check(`« Moi » n'ouvre pas la page « ${page} »`); });
}
/** Progrès → une de ses pages (« records », « poids », « regularite »), par sa ligne. */
async function openProgres(t, page) {
  await t.tap(/^Progrès$/);
  await t.tap({ records: /^Mes (?:records|exercices)/, poids: /^Poids et photos/, regularite: /^Ma régularité/ }[page]);
  await t.page.waitForFunction(p => location.hash.includes(`/progres/${p}`), page, { timeout: 5000 }).catch(() => { throw new Check(`« Progrès » n'ouvre pas la page « ${page} »`); });
}
/** Un repas tapé dans « Mes repas », puis « Noter ». */
async function addMeal(t, text) {
  const s = await openDay(t, "Mes repas");
  await s.getByRole("textbox", { name: "Noter un repas" }).first().fill(text);
  await t.tap(/^Noter$/, s);
}
/** Une pesée dans « Mon poids », enregistrée. @param {any} t @param {string} kg « 63,8 » */
async function noteWeight(t, kg) {
  const s = await openDay(t, "Mon poids"), f = s.getByRole("textbox", { name: "Poids (kg)" }).first();
  await f.fill(kg);
  await f.press("Tab");
  await t.tap(/^Noter$/, s);
}
/** Forme du jour depuis « Noter quelque chose » › « Comment je me sens » : une feuille les jours de repos, l'écran complet sinon. */
async function quickForme(t, answers = ["Bien dormi", "Haute", "Aucune"]) {
  await openNote(t, /^Comment je me sens/);
  for (const a of answers) await t.tap(new RegExp(`^${a}$`));
  await t.tap(/^(?:Enregistrer|Mettre à jour|C'est noté)$/);
  if (/\/forme/.test(await t.page.evaluate(() => location.hash))) await t.tap(/^Retour à Aujourd'hui$/);
  await t.sheetClosed();
  await t.see(/Bon(?:jour|soir)/);
}
/** Les quatre questions du bilan, une par écran : `notes` = énergie, faim, stress, sommeil (1 à 5) ; la suivante arrive d'elle-même. */
async function bilanAnswers(t, notes) {
  for (const [i, label] of ["Énergie", "Faim", "Stress", "Sommeil"].entries()) {
    if (!notes[i]) return;
    const q = t.page.getByRole("radiogroup", { name: label, exact: true });
    await q.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check(`la question « ${label} » n'arrive pas`); });
    await t.page.waitForTimeout(650); // le temps de lire : l'écran ignore un second toucher au même endroit (0,6 s)
    await q.getByRole("radio").nth(notes[i] - 1).click();
  }
  await t.see(/Un mot pour /);
}
/** La mobilité (ou l'échauffement) en un toucher : la séance passe d'elle-même au premier exercice. */
async function warmDone(t) {
  await t.tap(/^(?:Mobilité faite|Échauffement fait)$/, ".sa-dock");
  await t.page.locator(".sa-ex-name").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("après la mobilité, le premier exercice ne s'affiche pas"); });
}

/** Échappe un texte pour une expression régulière. @param {string} x */
const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Zone qui répond vraiment au doigt (ED-24) : depuis le centre du dernier élément visible de `sel`, on s'écarte pixel par
 * pixel tant que le point touche encore l'élément (zone invisible comprise) → { w, h }, ou null s'il est introuvable.
 * @param {any} t @param {string} sel
 */
async function touchZone(t, sel) {
  // Une feuille qui arrive ne répond pas encore au doigt (0,6 s, NE-03) : sa zone se mesure une fois posée.
  await t.page.waitForFunction(() => !document.querySelector(".sheet[data-settling]"), null, { timeout: 3000 }).catch(() => {});
  return t.page.evaluate(sel => {
    const el = [...document.querySelectorAll(sel)].filter(e => e.getBoundingClientRect().width > 0).pop();
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && el.contains(e); };
    let l = 0, rt = 0, up = 0, dn = 0;
    while (cx - l - 1 >= 0 && hit(cx - l - 1, cy)) l++;
    while (cx + rt + 1 < innerWidth && hit(cx + rt + 1, cy)) rt++;
    while (cy - up - 1 >= 0 && hit(cx, cy - up - 1)) up++;
    while (cy + dn + 1 < innerHeight && hit(cx, cy + dn + 1)) dn++;
    return { w: l + rt + 1, h: up + dn + 1 };
  }, sel);
}

/**
 * L'exercice où l'on arrive : après la mobilité, ou « Suivant : X » touché quand toutes les séries sont notées → son nom. La séance
 * du jour de la démo dépend de la date (séance A : Squat goblet ; B : Presse à cuisses ; C : Soulevé de terre roumain) : les
 * parcours suivent l'exercice réel au lieu d'en supposer un.
 */
async function nextExercise(t) {
  const b = t.page.locator(".sa-dock").getByRole("button", { name: /^Suivant : / }).locator("visible=true").first();
  if (await b.count()) await b.click();
  await t.page.locator(".sa-ex-name").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas d'exercice à l'écran"); });
  const name = (await textOf(t.page.locator(".sa-ex-name").first())).trim();
  ok(name && !/ · |^Consigne$/.test(name), `après l'échauffement, étape inattendue : « ${name} »`);
  return name;
}

/** Séries de l'en-tête de séance (attribut `data-sets` : le texte, lui, dit « exercice 2 sur 5 ») → { done, planned }. */
async function runCount(t) {
  const head = t.page.locator(".sa-head-sub").first();
  const ds = await head.getAttribute("data-sets").catch(() => null);
  const m = (ds || "").match(/^(\d+)\/(\d+)$/);
  return m ? { done: Number(m[1]), planned: Number(m[2]) } : { done: -1, planned: -1 };
}

/**
 * Séries du jour de l'élève courant à `kg` × `reps`, dans les séances du programme ET hors programme (`day.free`) :
 * une dictée range un exercice absent de la séance du jour en « hors programme » (la séance du jour dépend de la date).
 */
const DAY_SETS = (w, q) => {
  const days = w.days[w.me.clientId] || {};
  const k = Object.keys(days).sort().pop();
  const d = k ? days[k] : {};
  return [...(d.sessions || []).flatMap(l => l.sets || []), ...(d.free || []).flatMap(f => f.sets || [])].filter(s => s.kg === q.kg && s.reps === q.reps).length;
};

/** Journal de séance du jour de l'élève courant (monde donné). */
const TODAY_LOGS = w => {
  const id = w.me.clientId;
  const days = (w.days && w.days[id]) || {};
  const k = Object.keys(days).sort().pop();
  return { date: k, logs: ((days[k] || {}).sessions || []).map(l => ({ name: l.name, status: l.status, sets: (l.sets || []).length, rpe: l.rpe, note: l.note, subs: (l.subs || []).length, feel: (l.sets || []).map(s => s.feel || "").filter(Boolean) })) };
};

J("E01", "élève", "Rejoindre par lien dans un navigateur neuf : accueil, mot de bienvenue du coach en premier", { key: true }, async t => {
  const hello = "Salut Léo ! Ravi de t'accompagner : commence par la séance A, je regarde tout ce soir.";
  let inv;
  await t.step("le coach (Samuel, bleu) invite Léo avec un mot de bienvenue et copie le lien", async () => {
    await t.enterCoach("Samuel", "Bleu");
    inv = await makeInvite(t, "Léo", { goal: "Prise de muscle", welcome: hello });
    ok(/[?&]c=Samuel/.test(inv.link), "le prénom du coach n'est pas dans le lien");
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.step("navigateur neuf : le lien ouvre l'invitation, aux couleurs du coach", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await s.see(/Samuel t'invite sur Élan/, { timeout: 20000 });
    const accent = await s.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim().toLowerCase());
    ok(accent === "#2f6bff", `couleur de l'app de l'élève : « ${accent} » au lieu du bleu choisi par le coach`);
  });
  await s.step("accueil : prénom, santé (7 × « Non »), partage, « Bienvenue, Léo ! », « C'est parti »", async () => {
    const last = await joinFlow(s, { coach: "Samuel", first: "Léo" });
    ok(!/oui » à une question santé/.test(last), "message « oui » au questionnaire alors que tout est « Non »");
  });
  await s.step("l'app de Léo s'ouvre : aujourd'hui, avec Samuel", async () => {
    await s.see(/Bon(?:jour|soir) Léo/);
    await s.see(/Samuel\s+Salut Léo ! Ravi de t'accompagner/, { msg: "le mot de Samuel n'est pas sur l'accueil" });
  });
  await s.step("toucher cette ligne ouvre le fil : le mot de bienvenue de Samuel est le premier message", async () => {
    await s.tap(/Salut Léo ! Ravi de t'accompagner/);
    await s.see(hello.slice(0, 30), { msg: "le mot de bienvenue n'apparaît pas dans le fil" });
    const first = await s.world(w => { const id = w.me.clientId; const m = w.messages.filter(x => x.clientId === id).sort((a, b) => a.at - b.at)[0]; return m ? { from: m.from, text: m.text } : null; });
    ok(first && first.from === "coach" && first.text === hello, `premier message du fil : ${JSON.stringify(first)}`);
  });
  await s.step("enregistré : après rechargement, l'élève reste dans son app (pas de nouvel accueil)", async () => {
    await s.reload();
    await s.see(hello.slice(0, 30));
    await s.notSee(/t'invite sur Élan/, "l'accueil de l'invitation revient après rechargement");
    const v = await s.saved("demo", w => { const c = w.clients.find(x => x.id === w.me.clientId); return c ? { first: c.firstName, joined: !!(c.invite && c.invite.joinedAt), coach: w.coach && w.coach.firstName } : null; });
    ok(v && v.joined && v.first === "Léo" && v.coach === "Samuel", `élève enregistré : ${JSON.stringify(v)}`);
  });
  await s.step("l'accueil (menu) propose « Reprendre mon app — Léo, avec Samuel » en premier, plus l'app de Julie", async () => {
    await s.go("#/");
    const first = s.page.locator("main.entry .door").first();
    await first.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de porte sur l'accueil"); });
    const txt = await textOf(first);
    ok(/Reprendre mon app/.test(txt) && /Léo/.test(txt) && /Samuel/.test(txt), `première porte de l'accueil : ${txt}`);
    await s.notSee(/Vois l'app de Julie/, "l'accueil propose encore l'app de Julie à l'élève invité");
    await s.notSee(/Changer le nom ou la couleur de la démo/, "l'élève invité peut renommer la démo du coach");
    await s.shot("accueil-eleve-invite");
  });
  await s.step("rouvrir l'app depuis son icône (#/) : Léo retombe dans son app, pas sur la vitrine des coachs", async () => {
    await s.reload();
    await s.see(/Bon(?:jour|soir) Léo/, { msg: "à la réouverture, l'élève n'arrive pas dans son app" });
    await s.notSee(/Tes élèves suivis de près/, "la vitrine des coachs s'affiche à la réouverture");
    const hash = await s.page.evaluate(() => location.hash);
    ok(/^#\/eleve/.test(hash), `adresse après réouverture : ${hash}`);
  });
});

J("E02", "élève", "Santé : « oui » au questionnaire (PAR-Q+), puis signaux de danger → écran d'arrêt (15, 112, SMS 114 ; 3114)", { key: true }, async t => {
  t.aiOff();
  let inv;
  await t.step("le coach invite Malik et ouvre le lien sur cet appareil", async () => {
    await t.enterCoach();
    inv = await makeInvite(t, "Malik");
    await t.idle();
    await t.page.goto(inv.link);
    await t.settle();
  });
  await t.step("questionnaire santé : « Oui » à la première question (médecin) → feu vert demandé, séances douces, sans blocage", async () => {
    const last = await joinFlow(t, { coach: "Léa", first: "Malik", yesAt: 0 });
    ok(/Avant ta première séance/.test(last), "pas de conseil après un « oui » au questionnaire");
    ok(/feu vert d'un médecin/.test(last) && /séances restent douces/.test(last), `le conseil ne parle pas du feu vert : ${last.slice(-400)}`);
    ok(/Léa le verra dans ton suivi/.test(last), "le coach n'est pas mentionné");
    t.note("Un « oui » au questionnaire n'ouvre pas l'écran d'arrêt : l'élève reçoit un conseil sujet par sujet (ici : feu vert d'un médecin, séances douces en attendant) et le coach une carte Sécurité. L'écran d'arrêt 15 / 112 / 114 vient des signaux de danger (vérifiés ci-dessous).");
    const h = await t.world(w => { const c = w.clients.find(x => x.id === w.me.clientId); return c && c.health ? { flagged: !!c.health.flagged } : null; });
    ok(h && h.flagged, `questionnaire non marqué « à voir » : ${JSON.stringify(h)}`);
  });
  await t.step("le coach a une carte Sécurité pour le questionnaire de Malik", async () => {
    await t.toCoach();
    const card = t.card(/Malik/);
    await card.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("aucune carte pour Malik dans « Aujourd'hui »"); });
    await t.openCard(/Malik/);
    const txt = await t.cardSays(card);
    ok(/Sécurité/.test(txt) && /questionnaire santé/.test(txt), `carte de Malik : ${txt.slice(0, 120)}`);
  });
  await t.step("message « douleur dans la poitrine » (hors séance) → parti au premier envoi, écran « Prends ça au sérieux » : 15, 112, SMS 114 (sans IA)", async () => {
    await t.pickStudent("Malik");
    await t.tap(/^Messages(?:\W|$)/);
    await t.fill(/^Message à Léa/, "J'ai eu une douleur dans la poitrine et du mal à respirer après la séance d'hier");
    await t.tap(/^Envoyer à Léa$/);
    const stop = t.page.locator(".stop[role=alertdialog]");
    await stop.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas d'écran d'arrêt pour « douleur dans la poitrine »"); });
    const title = await textOf(stop.locator("#stop-t"));
    ok(/Prends ça au sérieux/.test(title), `titre de l'écran (hors séance) : ${title}`);
    const body = await textOf(stop);
    ok(/appelle le 15/i.test(body) && /médecin aujourd'hui/.test(body), `consignes hors séance : ${body.slice(0, 220)}`);
    const hrefs = await stop.locator("a.call").evaluateAll(as => as.map(a => a.getAttribute("href")));
    ok(JSON.stringify(hrefs) === JSON.stringify(["tel:15", "tel:112", "sms:114"]), `numéros de l'écran d'arrêt : ${hrefs.join(", ")}`);
    await t.tap(/^J'ai compris$/, stop);
    await stop.waitFor({ state: "detached", timeout: 4000 }).catch(() => { throw new Check("l'écran d'arrêt ne se ferme pas"); });
  });
  await t.step("un seul envoi : le message est dans le fil, l'alerte part chez Léa, sans « Annuler »", async () => {
    await t.see(/douleur dans la poitrine/);
    const n = await t.world(w => w.messages.filter(m => m.clientId === w.me.clientId && m.from === "eleve" && /poitrine/.test(m.text || "")).length);
    ok(n === 1, `message envoyé ${n} fois (1 attendu, au premier envoi)`);
    const al = await t.world(w => {
      const days = w.days[w.me.clientId] || {};
      return Object.values(days).flatMap(d => d.alerts || []).map(a => ({ kind: a.kind, source: a.source, msg: typeof a.msgId === "string" }));
    });
    ok(al.length === 1 && /^(coeur|respiration)$/.test(al[0].kind) && al[0].source === "texte" && al[0].msg, `alerte enregistrée : ${JSON.stringify(al)}`);
    const undo = await t.page.locator(".toasts .toast").getByRole("button", { name: "Annuler" }).count();
    ok(undo === 0, "un « Annuler » permet de retirer en silence l'alerte d'un signe grave");
  });
  await t.step("Léa : l'alerte de Malik est la première carte, avant le questionnaire", async () => {
    await t.toCoach();
    const txt = await t.firstCard();
    ok(/Sécurité/.test(txt) && /Malik/.test(txt) && /poitrine|souffle/i.test(txt) && !/questionnaire santé/.test(txt), `première carte : ${txt.slice(0, 160)}`);
  });
  await t.step("assistant : « idées noires » → écran 3114 en premier, sans appel à l'IA", async () => {
    await t.go("#/eleve/assistant");
    await t.fill(/^Question pour l'assistant/i, "J'ai des idées noires en ce moment, je n'ai plus envie de rien");
    await t.tap(/^Envoyer la question$/);
    const stop = t.page.locator(".stop[role=alertdialog]");
    await stop.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas d'écran d'aide pour « idées noires »"); });
    const title = await textOf(stop.locator("#stop-t"));
    ok(/Tu n'as pas à garder ça pour toi/.test(title), `titre : ${title}`);
    const hrefs = await stop.locator("a.call").evaluateAll(as => as.map(a => a.getAttribute("href")));
    ok(hrefs[0] === "tel:3114", `premier numéro : ${hrefs[0]} (3114 attendu)`);
    ok(hrefs.includes("tel:15") && hrefs.includes("tel:112") && hrefs.includes("sms:114"), `numéros : ${hrefs.join(", ")}`);
    ok(/Tu veux que Léa le sache/.test(await textOf(stop)), "l'écran ne demande pas si Léa doit le savoir");
    await t.page.waitForTimeout(900);
    await t.tap(/^Pas maintenant$/, stop);
    const calls = t.aiCalls.filter(c => c.fn === "question" || /noires|poitrine/.test(c.text || ""));
    ok(calls.length === 0, `texte de danger envoyé à l'IA : ${JSON.stringify(calls)}`);
  });
});

J("E03", "élève", "Aujourd'hui : forme en 3 touches, pesée, repas, habitude ; tout reste après rechargement ; le coach le voit", {}, async t => {
  await t.enterStudent();
  await t.step("« Noter quelque chose » › « Comment je me sens » : « Bien dormi », « Haute », « Aucune » → la forme est notée", async () => {
    await quickForme(t);
    await t.see(/Ma journée/);
  });
  await t.step("« Mon poids » : 63,8 kg", async () => {
    await noteWeight(t, "63,8");
    await t.sheetClosed();
    await t.see(/Mon poids\s+63,8 kg/);
  });
  await t.step("« Mes repas » : « Midi : riz, poulet et salade »", async () => {
    await t.tap(/^Mes repas/);
    const sh = await t.sheetOpen(/^Mes repas$/);
    await sh.getByRole("textbox", { name: "Noter un repas" }).first().fill("Midi : riz, poulet et salade");
    await t.tap(/^Noter$/, sh);
    await t.page.waitForFunction(() => { const s = document.querySelector(".sheet"); return !s || /Riz|riz/.test(/** @type {any} */ (s).innerText); }, null, { timeout: 5000 }).catch(() => {});
    if (await t.page.locator(".sheet[role=dialog]").count()) await t.tap(/^Fermer$/, sh);
    await t.sheetClosed();
    await t.see(/Mes repas\s+(?:1 repas noté|\d[\d ]* (?:kcal|\/))/);
    const m = await t.world(w => { const days = w.days[w.me.clientId]; const k = Object.keys(days).sort().pop(); const x = (days[k].meals || [])[0]; return x ? { label: x.label, text: x.text } : null; });
    if (m && m.label !== "Midi : riz, poulet et salade") t.note(`Repas tapé « Midi : riz, poulet et salade », affiché et enregistré « ${m.label} »${m.text ? ` (texte d'origine gardé : « ${m.text} »)` : " (texte d'origine non gardé)"} : l'app reformule le repas avec les noms de sa base d'aliments.`);
  });
  await t.step("habitude « Boire 1,5 L d'eau » cochée d'un toucher", async () => {
    const h = t.page.getByRole("checkbox", { name: nb(/^Boire 1,5 L d'eau/) }).first();
    await h.click();
    await t.page.waitForTimeout(150);
    ok((await h.getAttribute("aria-checked")) === "true", "l'habitude ne se coche pas");
  });
  await t.step("enregistré : tout est là après rechargement", async () => {
    await t.reload();
    await t.see(/Mon poids\s+63,8 kg/);
    await t.see(/Mes repas\s+(?:1 repas noté|\d[\d ]* (?:kcal|\/))/);
    ok((await t.page.getByRole("checkbox", { name: nb(/^Boire 1,5 L d'eau/) }).first().getAttribute("aria-checked")) === "true", "l'habitude n'est plus cochée après rechargement");
    await openNote(t, /^Comment je me sens/);
    for (const x of ["Bien dormi", "Haute", "Aucune"]) ok(await t.page.getByRole("button", { name: x, exact: true }).first().getAttribute("aria-pressed") === "true", `« ${x} » n'est plus choisi après rechargement`);
    const d = await t.saved("demo", w => { const id = w.me.clientId; const days = w.days[id]; const k = Object.keys(days).sort().pop(); const x = days[k]; return { r: x.readiness && { s: x.readiness.sleep, e: x.readiness.energy }, kg: x.weight && x.weight.kg, meals: (x.meals || []).length, habits: x.habits || {} }; });
    ok(d.r && d.r.s === 3 && d.r.e === 3, `forme enregistrée : ${JSON.stringify(d.r)}`);
    ok(Math.abs(d.kg - 63.8) < 1e-6, `pesée enregistrée : ${d.kg}`);
    if (d.kg !== 63.8) t.note(`Pesée de 63,8 kg enregistrée ${d.kg} (arrondi flottant de \`snap\`, src/engine/commands.js) : affichée « 63,8 kg », mais c'est ce nombre qui part dans l'export « Mes données ».`);
    ok(d.meals === 1, `${d.meals} repas enregistré(s)`);
    ok(d.habits["Boire 1,5 L d'eau"] === true, `habitudes : ${JSON.stringify(d.habits)}`);
  });
  await t.step("le coach voit la forme, le poids, le repas et l'habitude de Julie", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.see(/Forme du jour/);
    await t.see(/63,8 kg/);
    await t.see(/1 repas noté, \d+ kcal/);
    await t.see(/Habitudes/);
  });
});

J("E04", "élève", "Séance complète : séries, minuteur de repos (±15 s, passer), ressenti, terminer, effort, mot au coach", { key: true }, async t => {
  await t.enterStudent();
  await t.step("« Commencer » → la forme du jour, qu'on peut passer → « C'est parti » : la séance est ouverte", async () => {
    await startToday(t);
    // Un seul compteur (P2-5) : celui de l'en-tête, plus d'« Étape 1 sur 6 » en bas ni dans l'étape. Pendant la
    // mobilité du début, l'en-tête dit « mobilité » (NE-07).
    await t.see(/exercice 1 sur \d+|\d:\d\d · (?:mobilité|échauffement)/);
    ok(!(await t.page.getByText(/Étape \d+ sur \d+/).count()), "« Étape … sur … » encore affiché");
  });
  await t.step("cibles d'au moins 44 px (zone touchable) : pastille « Démo », « Fermer » d'une feuille, feuille ouverte comprise", async () => {
    const big = z => !!z && z.w >= 44 && z.h >= 44;
    const pill = await touchZone(t, "button.demo-ribbon");
    ok(big(pill), `pastille « Démo » : zone ${JSON.stringify(pill)}`);
    await t.tap(/^Comment faire : /);
    const sheet = t.page.locator("[role=dialog]").last();
    await sheet.waitFor({ state: "visible", timeout: 4000 }).catch(() => { throw new Check("« Comment faire ? » ne s'ouvre pas"); });
    await t.page.waitForTimeout(350);
    const close = await touchZone(t, "[role=dialog] .sheet-head button[aria-label='Fermer']");
    ok(big(close), `« Fermer » de la feuille : zone ${JSON.stringify(close)}`);
    const pill2 = await touchZone(t, "button.demo-ribbon");
    ok(big(pill2), `pastille « Démo », feuille ouverte : zone ${JSON.stringify(pill2)}`);
    await sheet.getByRole("button", { name: "Fermer", exact: true }).first().click();
    await sheet.waitFor({ state: "detached", timeout: 3000 }).catch(() => { throw new Check("la feuille ne se ferme pas"); });
  });
  await t.step("mobilité : « Mobilité faite », et le premier exercice arrive", async () => {
    await warmDone(t);
    await t.see(/exercice 1 sur \d/);
    await t.see(/Série 1 sur \d/);
  });
  let c0;
  await t.step("une série « Série faite » : compteur, repos qui décompte", async () => {
    c0 = await runCount(t);
    await t.page.locator(".sa-dock .sa-do").first().click();
    const c1 = await runCount(t);
    ok(c1.done === c0.done + 1, `séries faites : ${c0.done} → ${c1.done}`);
    const rest = t.page.locator(".sa-rest");
    await rest.waitFor({ state: "visible", timeout: 4000 }).catch(() => { throw new Check("pas de minuteur de repos après la série"); });
    const v1 = await textOf(rest.locator(".sa-rest-v"));
    await t.page.waitForTimeout(2200);
    const v2 = await textOf(rest.locator(".sa-rest-v"));
    const sec = v => { const m = v.match(/(\d+):(\d\d)/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
    ok(sec(v2) < sec(v1), `le repos ne décompte pas (${v1} puis ${v2})`);
    await t.tap(/^Ajouter 15 secondes$/);
    const v3 = await textOf(rest.locator(".sa-rest-v"));
    ok(sec(v3) >= sec(v2) + 13, `+15 s n'ajoute pas 15 s (${v2} → ${v3})`);
  });
  await t.step("ressenti de la série : « Dur », puis « Passer » le repos", async () => {
    const feel = t.page.locator(".sa-rest").getByRole("button", { name: "Dur", exact: true });
    await feel.click();
    await t.page.waitForFunction(() => [...document.querySelectorAll(".sa-rest button")].some(b => b.innerText.trim() === "Dur" && b.getAttribute("aria-pressed") === "true"), null, { timeout: 3000 })
      .catch(() => { throw new Check("le ressenti « Dur » n'est pas retenu"); });
    await t.tap(/^Passer$/);
    await t.page.locator(".sa-rest").waitFor({ state: "detached", timeout: 3000 }).catch(() => { throw new Check("le repos ne disparaît pas après « Passer »"); });
  });
  await t.step("toutes les étapes jusqu'à « Terminer la séance », seul bouton plein", async () => {
    await runAllSteps(t);
    await t.see(/ : fait\b/);
    ok(await t.page.locator(".sa-dock .btn.primary").locator("visible=true").count() === 1, "« Terminer la séance » n'est pas le seul bouton plein");
    const c = await runCount(t);
    ok(c.done === c.planned && c.planned > 0, `séries : ${c.done}/${c.planned}`);
  });
  await t.step("fin de séance : récapitulatif, effort 7/10, mot pour Léa, « Enregistrer la séance »", async () => {
    await t.tap(/^Terminer la séance$/, ".sa-dock");
    await t.see(/Fin de séance/);
    await t.see(/Comment c'était, dans l'ensemble/);
    await t.tap(/^7 sur 10/);
    await t.see(/7\/10 · Dur\b/);
    await t.fill(/^Message pour Léa/, "Bonne séance, squat plus lourd que la semaine dernière.");
    await t.see(/Léa verra ta séance et ton mot dans ton suivi/);
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/);
    await t.see(/Bien joué, Julie\. Léa la verra dans ton suivi/);
  });
  await t.step("enregistré : après rechargement, la séance est faite (séries, effort, mot, ressenti)", async () => {
    await t.tap(/^Retour à Aujourd'hui$/);
    await t.reload();
    await t.see(/Séance faite/);
    const d = await t.saved("demo", TODAY_LOGS);
    const l = d.logs.find(x => x.status === "faite");
    ok(l, `aucune séance faite aujourd'hui : ${JSON.stringify(d)}`);
    ok(l.rpe === 7, `effort enregistré : ${l.rpe}`);
    ok(/squat plus lourd/.test(l.note || ""), `mot enregistré : ${l.note}`);
    ok(l.feel.includes("dur"), `ressenti « Dur » non enregistré : ${JSON.stringify(l.feel)}`);
  });
  await t.step("le coach voit la séance et le mot de Julie", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.see(/Séance \S+ faite/);
    await t.see(/squat plus lourd que la semaine dernière/, { msg: "le mot de fin de séance n'apparaît pas dans la fiche de Julie" });
  });
});

J("E05", "élève", "Deuxième séance le même jour : question douce, « Pas maintenant », puis séance courte enregistrée", {}, async t => {
  await t.enterStudent();
  // La séance du jour de la démo dépend de la date : la deuxième est une autre séance du programme, quelle qu'elle soit.
  let first = "", second = "";
  await t.step("première séance du jour : mobilité puis « Terminer » (séance courte)", async () => {
    await startToday(t);
    await warmDone(t);
    await moreRun(t, /^Plan de la séance/);
    const s = await t.sheetOpen(/^Plan de la séance$/);
    await t.tap(/^Terminer \(j'ai fini\)$/, s);
    const c = await t.sheetOpen(/Terminer la séance \?/);
    await t.see(/Il reste \d+ séries prévues/);
    await t.tap(/^Terminer$/, c);
    await t.see(/Fin de séance/);
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/);
    await t.tap(/^Retour à Aujourd'hui$/);
    await t.see(/Séance faite/);
    first = ((await t.world(TODAY_LOGS)).logs[0] || {}).name || "";
    ok(/^Séance [ABC]$/.test(first), `première séance du jour : « ${first} »`);
  });
  await t.step("« Faire une autre séance » → Séances → une autre séance du programme", async () => {
    await t.go("#/eleve/seance/aujourdhui");
    await t.see(/Séance faite/);
    await t.tap(/^Faire une autre séance$/);
    await t.page.waitForFunction(() => location.hash === "#/eleve/seances", null, { timeout: 5000 }).catch(() => { throw new Check("« Faire une autre séance » ne mène pas à Séances"); });
    second = ["Séance A", "Séance B", "Séance C"].find(n => n !== first) || "";
    await t.page.getByRole("button", { name: new RegExp(`^${second} `) }).first().click();
    const sh = await t.sheetOpen(new RegExp(`^${second}$`));
    await t.tap(/^Faire cette séance aujourd'hui$/, sh);
    await t.see(/Séance choisie/);
  });
  await t.step("« Commencer » → « Deuxième séance aujourd'hui ? » → « Pas maintenant » ne démarre rien", async () => {
    await t.tap(/^Commencer$/);
    const c = await t.sheetOpen(/Deuxième séance aujourd'hui/);
    await t.tap(/^Pas maintenant$/, c);
    await t.sheetClosed();
    const n = (await t.world(TODAY_LOGS)).logs.length;
    ok(n === 1, `${n} séances aujourd'hui après « Pas maintenant »`);
  });
  await t.step("confirmée : deux séries notées, puis terminée", async () => {
    await t.tap(/^Commencer$/);
    const c = await t.sheetOpen(/Deuxième séance aujourd'hui/);
    await t.tap(/^C'est parti$/, c);
    await t.page.locator(".sa-head").waitFor({ state: "visible", timeout: 8000 });
    await t.see(new RegExp(second));
    await runAllSteps(t, { sets: 2 });
    await moreRun(t, /^Plan de la séance/);
    const s = await t.sheetOpen(/^Plan de la séance$/);
    await t.tap(/^Terminer \(j'ai fini\)$/, s);
    const k = await t.sheetOpen(/Terminer la séance \?/);
    await t.tap(/^Terminer$/, k);
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/);
  });
  await t.step("enregistré : deux séances faites aujourd'hui, et le coach les voit", async () => {
    await t.reload();
    const d = await t.saved("demo", TODAY_LOGS);
    const done = d.logs.filter(l => l.status === "faite").map(l => l.name);
    ok(done.length === 2 && done.includes(first) && done.includes(second), `séances du jour (${first} puis ${second} attendues) : ${JSON.stringify(d.logs)}`);
    await t.toCoach();
    await t.openClient("Julie");
    await t.see(new RegExp(first));
    await t.see(new RegExp(second));
  });
});

J("E06", "élève", "Remplacer un exercice (machine prise) : annuler, remplacer pour de bon, noter, reprendre après rechargement", {}, async t => {
  await t.enterStudent();
  let ex = "", to = "";
  await t.step("séance du jour, jusqu'au premier exercice après l'échauffement", async () => {
    await startToday(t);
    await warmDone(t);
    ex = await nextExercise(t);
  });
  await t.step("« Remplacer » : raisons, choix prévus par Léa ou proches", async () => {
    await moreRun(t, new RegExp(`^Remplacer ${reEsc(ex)}`));
    const s = await t.sheetOpen(new RegExp(`Remplacer ${reEsc(ex)}`));
    await t.see(/Machine prise/);
    const row = s.locator(".list button.row").first();
    await row.waitFor({ state: "visible", timeout: 4000 }).catch(() => { throw new Check(`aucun exercice de remplacement proposé pour « ${ex} »`); });
    to = (await textOf(row.locator(".title"))).trim();
    ok(to && to !== ex, `remplacement proposé : « ${to} »`);
    await row.click();
    await t.toast(new RegExp(`${reEsc(to)} à la place de ${reEsc(ex)}`));
    await t.see(new RegExp(reEsc(to)));
  });
  await t.step("« Annuler » dans le toast : l'exercice prévu revient", async () => {
    await t.undoToast(new RegExp(`à la place de ${reEsc(ex)}`));
    await t.see(new RegExp(reEsc(ex)));
    const n = (await t.world(TODAY_LOGS)).logs[0].subs;
    ok(n === 0, `remplacement encore enregistré après « Annuler » (${n})`);
  });
  await t.step("remplacé pour de bon (« Pas le matériel »), une série notée", async () => {
    await moreRun(t, new RegExp(`^Remplacer ${reEsc(ex)}`));
    const s = await t.sheetOpen(new RegExp(`Remplacer ${reEsc(ex)}`));
    await t.chip("Pas le matériel", s);
    const row = s.locator(".list button.row").first();
    to = (await textOf(row.locator(".title"))).trim();
    await row.click();
    await t.toast(new RegExp(`à la place de ${reEsc(ex)}`));
    await t.page.locator(".sa-dock .sa-do").first().click();
    await t.see(/Série 2 sur \d/);
  });
  await t.step("enregistré : après rechargement, la séance reprend sur l'exercice remplacé", async () => {
    await t.reload();
    await t.see(new RegExp(reEsc(to)));
    await t.see(/Série 2 sur \d/);
    const d = await t.saved("demo", TODAY_LOGS);
    ok(d.logs[0] && d.logs[0].subs === 1 && d.logs[0].status === "en_cours", `séance enregistrée : ${JSON.stringify(d.logs)}`);
  });
  await t.step("le coach voit le remplacement dans la fiche de Julie", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.see(new RegExp(reEsc(to)), { msg: `le coach ne voit pas « ${to} » dans la séance en cours de Julie` });
  });
});

J("E07", "élève", "Douleur pendant la séance : 6/10 → séance adaptée, Léa prévenue ; puis 8/10 → séance arrêtée sans remplacement (gestes, 15)", { key: true }, async t => {
  await t.enterStudent();
  await t.step("séance du jour, premier exercice après l'échauffement", async () => {
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
  });
  await t.step("« J'ai mal » : genou, 6/10, un mot → « Signaler »", async () => {
    await t.tap(/^J'ai mal$/);
    const s = await t.sheetOpen(/^J'ai mal$/);
    await t.chip("Genou", s);
    await t.tap(/^6 sur 10/, s);
    await t.see(/6\/10/);
    await t.fill(/^Note sur la douleur/, "Douleur au genou droit en descendant", s);
    await t.tap(/^Signaler$/, s);
  });
  await t.step("« C'est noté » : la séance s'adapte, Léa est au courant", async () => {
    const r = await t.sheetOpen(/^C'est noté$/);
    const txt = await textOf(r);
    ok(/Ta séance s'adapte tout de suite/.test(txt), `résultat : ${txt.slice(0, 160)}`);
    ok(/Léa est au courant/.test(txt), "l'élève n'est pas informée que Léa est prévenue");
    ok(/Ce qui change|mode prudent|Aucun exercice restant/i.test(txt), "aucune explication de ce qui change");
    ok(/Ce qui doit t'alerter/i.test(txt), "pas de repères « Ce qui doit t'alerter »");
    await t.tap(/^Continuer la séance$/, r);
    await t.sheetClosed();
  });
  await t.step("enregistré : douleur notée au genou (6/10)", async () => {
    const p = await t.saved("demo", w => { const id = w.me.clientId; const days = w.days[id]; const k = Object.keys(days).sort().pop(); return days[k].readiness && days[k].readiness.pain; });
    ok(p && p.zone === "genou" && p.score === 6, `douleur enregistrée : ${JSON.stringify(p)}`);
  });
  await t.step("la douleur monte à 8/10 : le bouton devient « Arrêter la séance »", async () => {
    await t.tap(/^J'ai mal$/);
    const s = await t.sheetOpen(/^J'ai mal$/);
    await t.chip("Genou", s);
    await t.tap(/^8 sur 10/, s);
    await t.see(/signal d'arrêt/);
    const plain = await s.getByRole("button", { name: /^Signaler$/ }).count();
    ok(plain === 0, "« Signaler » (séance adaptée) encore proposé pour une douleur à 8/10");
    await t.tap(/^Arrêter la séance$/, s);
    await t.sheetClosed();
  });
  await t.step("« Séance arrêtée » : gestes à faire, 15, Léa au courant ; jamais « Continuer la séance »", async () => {
    await t.see(/Séance arrêtée/);
    await t.see(/Ce que tu fais maintenant/i);
    await t.see(/Léa est au courant/);
    ok(await t.page.locator('a[href="tel:15"]').count() >= 1, "pas de lien pour appeler le 15");
    await t.notSee(/Continuer la séance/, "« Continuer la séance » proposé après une douleur forte");
  });
  await t.step("enregistré : douleur 8/10, séance close pour douleur", async () => {
    const d = await t.saved("demo", w => { const id = w.me.clientId; const days = w.days[id]; const k = Object.keys(days).sort().pop(); const day = days[k]; return { pain: day.readiness && day.readiness.pain, logs: (day.sessions || []).map(l => ({ status: l.status, stop: l.stopReason || null })) }; });
    ok(d.pain && d.pain.zone === "genou" && d.pain.score === 8, `douleur enregistrée : ${JSON.stringify(d.pain)}`);
    ok(d.logs.some(l => l.stop === "douleur" && l.status !== "en_cours"), `séance du jour : ${JSON.stringify(d.logs)}`);
  });
  await t.step("Aujourd'hui : « Séance arrêtée : douleur forte », pas de « Commencer »", async () => {
    await t.tap(/^Retour à Aujourd'hui$/);
    await t.see(/Séance arrêtée : douleur forte/);
    const start = await t.page.getByRole("button", { name: /^Commencer$/ }).locator("visible=true").count();
    ok(start === 0, "« Commencer » encore proposé le jour d'une douleur forte");
  });
  await t.step("le coach : carte Sécurité « genou » en tête de file", async () => {
    await t.toCoach();
    const txt = await t.firstCard();
    ok(/Sécurité/.test(txt) && /Julie/.test(txt) && /genou/i.test(txt), `première carte : ${txt.slice(0, 140)}`);
  });
});

/** Journal de la séance la plus récente de l'élève courant, avec la raison de l'arrêt (monde donné). */
const LAST_LOG = w => {
  const id = w.me.clientId;
  const days = (w.days && w.days[id]) || {};
  for (const k of Object.keys(days).sort().reverse()) {
    const ls = (days[k].sessions || []);
    if (ls.length) { const l = ls[ls.length - 1]; return { date: k, status: l.status, why: l.endReason || null, sets: (l.sets || []).length, startedAt: l.startedAt, endedAt: l.endedAt || null, last: Math.max(l.startedAt || 0, ...(l.sets || []).map(s => s.at || 0)) }; }
  }
  return null;
};

J("E40", "élève", "Arrêter là avec une raison : « J'avais mal » ouvre « J'ai mal » ; « C'était trop dur » et un mot partent dans le fil de Léa", { key: true }, async t => {
  await t.enterStudent();
  await t.step("séance du jour : échauffement coché, deux séries notées", async () => {
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
    for (let i = 0; i < 2; i++) { await t.page.locator(".sa-dock .sa-do").first().click(); await t.page.waitForTimeout(80); }
  });
  await t.step("Plan → « Arrêter là » : la différence avec « Terminer (j'ai fini) » est dite, la raison est demandée", async () => {
    await moreRun(t, /^Plan de la séance/);
    const s = await t.sheetOpen(/^Plan de la séance$/);
    await t.see(/« Arrêter là » : tu t'arrêtes avant la fin, ce que tu as fait reste noté/);
    ok(await t.btn(/^Terminer \(j'ai fini\)$/, s).isVisible(), "pas de « Terminer (j'ai fini) » dans le plan");
    await t.tap(/^Arrêter là$/, s);
    const k = await t.sheetOpen(/^Arrêter là \?$/);
    // La mobilité (ou l'échauffement) notée se dit à part (NE-06).
    await t.see(/restent? notées?(?:, (?:ta mobilité|ton échauffement) aussi)? : ce que tu as fait compte/);
    await t.see(/Pourquoi tu t'arrêtes \?/);
    await t.shot("raison");
    await t.chip("J'avais mal", k);
    await t.sheetOpen(/^J'ai mal$/);
    await t.see(/Arrêter la séance|Signaler/);
    await t.tap(/^Fermer$/, t.sheet());
    await t.sheetClosed();
  });
  await t.step("« C'était trop dur » + un mot pour Léa → « Arrêter là » : retour à Aujourd'hui, séance arrêtée en route", async () => {
    await moreRun(t, /^Plan de la séance/);
    const s = await t.sheetOpen(/^Plan de la séance$/);
    await t.tap(/^Arrêter là$/, s);
    const k = await t.sheetOpen(/^Arrêter là \?$/);
    await t.chip("C'était trop dur", k);
    await t.fill(/^Un mot pour Léa/, "Les fentes, je n'y arrive pas encore", k);
    await t.tap(/^Arrêter là$/, k);
    await t.toast(/Léa verra pourquoi dans ton suivi/);
    await t.page.waitForFunction(() => /^#\/eleve\/?$/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("pas de retour à Aujourd'hui après l'arrêt"); });
    await t.see(/Séance arrêtée en route/);
  });
  await t.step("enregistré : séance arrêtée (pas une alerte), raison « trop dur », deux séries gardées", async () => {
    const l = await t.saved("demo", LAST_LOG);
    ok(l && l.status === "abandonnee" && l.why === "dur" && l.sets >= 2, `séance enregistrée : ${JSON.stringify(l)}`);
  });
  await t.step("Léa voit la raison et le mot dans le fil de Julie", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.ficheTab("Messages");
    await t.see(/Séance arrêtée en route : .*Raison : trop dur\./, { msg: "la raison de l'arrêt n'arrive pas dans le fil du coach" });
    await t.see(/Les fentes, je n'y arrive pas encore/);
  });
});

J("E41", "élève", "Séance lancée par erreur : « Quitter » sans rien noter → « Annuler la séance » ; gardée pour plus tard → « Pas maintenant ? » sur Aujourd'hui", {}, async t => {
  await t.enterStudent();
  await t.step("« C'est parti » par erreur, puis « Quitter » : rien n'est noté, trois choix clairs", async () => {
    await startToday(t);
    await t.tap(/^Quitter$/);
    const s = await t.sheetOpen(/^Rien n'est encore noté$/);
    for (const b of [/^Continuer la séance$/, /^La garder pour plus tard$/, /^Annuler la séance$/]) ok(await t.btn(b, s).isVisible(), `bouton absent : ${b}`);
    await t.shot("quitter");
    await t.tap(/^Annuler la séance$/, s);
    await t.toast(/Séance annulée : elle reste à faire/);
    await t.page.waitForFunction(() => /^#\/eleve\/?$/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("pas de retour à Aujourd'hui"); });
    await t.notSee(/Reprendre ta séance/, "la séance annulée est encore « en cours »");
    const l = await t.saved("demo", LAST_LOG);
    ok(l && l.status === "abandonnee" && l.sets === 0, `séance annulée : ${JSON.stringify(l)}`);
  });
  await t.step("relancée puis gardée pour plus tard : « Reprendre ta séance » et « Pas maintenant ? Annuler cette séance »", async () => {
    await startToday(t);
    await t.tap(/^Quitter$/);
    const s = await t.sheetOpen(/^Rien n'est encore noté$/);
    await t.tap(/^La garder pour plus tard$/, s);
    await t.see(/Reprendre ta séance/);
    await t.tap(/^Pas maintenant \? Annuler cette séance$/);
    await t.toast(/Séance annulée : elle reste à faire/);
    await t.notSee(/Reprendre ta séance/, "la séance est encore « en cours » après « Pas maintenant ? »");
  });
  await t.step("« Annuler » dans le message : la séance revient, à reprendre", async () => {
    await t.undoToast(/Séance annulée/);
    await t.see(/Reprendre ta séance/);
  });
});

J("E42", "élève", "Séance oubliée ouverte : quittée lundi après deux séries ; mardi soir « Séance pas terminée » → « Garder ce que j'ai fait », semaine « Arrêtée », durée au temps actif", {}, async t => {
  await t.page.clock.install({ time: new Date("2026-12-21T09:00:00+01:00") });
  await t.enterStudent();
  await t.step("lundi : deux séries notées, puis « Quitter » (séance gardée)", async () => {
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
    for (let i = 0; i < 2; i++) { await t.page.locator(".sa-dock .sa-do").first().click(); await t.page.waitForTimeout(80); }
    await t.tap(/^Quitter$/);
    await t.see(/Reprendre ta séance/);
  });
  await t.step("mardi soir (horloge avancée) : la séance n'est ni « Faite » ni « en cours » ; Séances dit « Pas finie »", async () => {
    await t.idle();
    await t.page.clock.setSystemTime(new Date("2026-12-22T19:00:00+01:00"));
    await t.page.reload();
    await t.settle();
    await t.see(/Séance pas terminée/, { msg: "pas de carte « Séance pas terminée » le lendemain" });
    await t.see(/séries notées/);
    await t.shot("pas-terminee");
    await t.tap(/^Séances$/);
    await t.see(/Pas finie/, { msg: "la séance restée ouverte n'est pas « Pas finie » dans la semaine" });
    await t.tap(/^Historique/);
    await t.see(/Hier · pas terminée/);
    await t.notSee(/Hier · en cours/, "l'historique dit « en cours » une séance d'hier");
    await t.tap(/^Aujourd'hui$/);
  });
  await t.step("« Garder ce que j'ai fait » : rangée à sa dernière série, ses séries comptent ; la carte disparaît", async () => {
    await t.tap(/^Garder ce que j'ai fait$/);
    await t.toast(/C'est gardé : \d+ séries comptent/);
    await t.notSee(/Séance pas terminée/, "la carte reste après « Garder ce que j'ai fait »");
    const l = await t.saved("demo", LAST_LOG);
    ok(l && l.status === "abandonnee" && l.endedAt === l.last, `séance rangée : ${JSON.stringify(l)}`);
  });
  await t.step("Séances : « Arrêtée » dans la semaine, une durée en minutes (pas 34 heures)", async () => {
    await t.tap(/^Séances$/);
    await t.see(/Arrêtée/);
    await t.tap(/^Historique/);
    await t.see(/Hier · arrêtée en route · \d+ min · \d+ séries/, { msg: "la durée de la séance d'hier n'est pas le temps actif" });
  });
});

J("E43", "élève", "Retour après trois jours sans rien (nouvelle élève) : la première séance reste la séance A, en version découverte (jamais une reprise express), pas de « Manquée »", {}, async t => {
  let inv;
  await t.step("le coach Samuel invite Nadia", async () => {
    await t.enterCoach("Samuel");
    inv = await makeInvite(t, "Nadia");
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: START || new Date() });
  let first = "";
  await s.step("Nadia rejoint par le lien : sa première séance", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Samuel", first: "Nadia" });
    first = await s.page.evaluate(async b => {
      const E = await import(`${b}src/engine/index.js`);
      const { store } = await import(`${b}src/lib/store.js`);
      const w = store.get();
      const p = E.todayFor(w, w.me.clientId, Date.now());
      return p ? `${p.name}${p.discovery ? " (découverte)" : ""}` : "";
    }, s.base);
    ok(/^Séance A \(découverte\)$/.test(first), `première séance : « ${first} »`);
  });
  await s.step("trois jours plus tard (horloge avancée) : la séance A, toujours en découverte, jamais « pause » ni express ; Séances : jamais « Manquée », ni « Pas faite » avant la toute première séance", async () => {
    await s.idle();
    const now = await s.page.evaluate(() => Date.now());
    await s.page.clock.setSystemTime(new Date(now + 3 * 86400000));
    await s.page.reload();
    await s.settle();
    await s.see(/Séance A/);
    const p = await s.page.evaluate(async b => {
      const E = await import(`${b}src/engine/index.js`);
      const { store } = await import(`${b}src/lib/store.js`);
      const w = store.get();
      const now = Date.now();
      const plan = E.todayFor(w, w.me.clientId, now);
      const ag = E.agendaFor(w, w.me.clientId, now);
      return { name: plan && plan.name, discovery: !!(plan && plan.discovery), why: plan ? plan.why : "", events: ag ? ag.events.map(e => e.kind) : [], missed: ag ? ag.week.filter(d => d.status === "manquee" && !d.before).length : 0 };
    }, s.base);
    ok(p.name === "Séance A" && p.discovery && !/pause|raté/.test(p.why) && p.events.length === 0, `séance proposée : ${JSON.stringify(p)}`);
    await s.notSee(/express|Tu as fait une pause/i, "reprise express proposée à une élève qui n'a pas encore commencé");
    await s.tap(/^Séances$/);
    await s.see(/À venir/);
    await s.see(/version découverte/);
    await s.notSee(/Manquée/, "« Manquée » dans la semaine");
    // Avant la toute première séance, un jour passé sans séance reste neutre (EN-14) : « Pas faite » seulement après.
    if (p.missed > 0) await s.see(/Pas faite/);
    else await s.notSee(/Pas faite/, "« Pas faite » avant la toute première séance");
    await s.notSee(/version express/, "« version express » dans À venir");
    await s.shot("retour");
  });
});

J("E44", "élève", "Matériel : « Remplacer » › « Pas le matériel » sans profil → « Qu'as-tu sous la main ? » → « Rien de spécial » retenu, seulement le faisable", {}, async t => {
  await t.enterStudent();
  let ex = "";
  await t.step("aperçu de la séance : ce qu'il faut, et que faire sans ce matériel", async () => {
    await openPreview(t);
    await t.see(/Ce qu'il te faut/);
    await startToday(t);
    await warmDone(t);
    ex = await nextExercise(t);
  });
  await t.step("« Remplacer » : « Pas le matériel » d'office (suivi à distance), la question du matériel en un geste", async () => {
    await moreRun(t, new RegExp(`^Remplacer ${reEsc(ex)}`));
    const s = await t.sheetOpen(new RegExp(`Remplacer ${reEsc(ex)}`));
    const pressed = await s.getByRole("button", { name: "Pas le matériel", exact: true }).getAttribute("aria-pressed");
    ok(pressed === "true", "« Pas le matériel » n'est pas la raison proposée pour un suivi à distance");
    await t.see(/Qu'as-tu sous la main \?/);
    await t.shot("materiel");
    await t.tap(/^Rien de spécial/, s);
    await t.toast(/Matériel retenu pour tes prochaines séances/);
    await t.see(/Ton matériel : Rien de spécial/);
    const titles = await s.locator(".list button.row .title").allInnerTexts();
    ok(titles.length > 0, "aucun exercice proposé sans matériel");
    const bad = await t.page.evaluate(async ([b, names]) => {
      const X = await import(`${b}src/domain/exercises.js`);
      const { store } = await import(`${b}src/lib/store.js`);
      const w = store.get();
      const kit = (w.clients.find(c => c.id === w.me.clientId) || {}).equipment || [];
      return names.filter(n => { const e = X.EXERCISES.find(x => x.name === n.trim()); return !e || !X.isFeasible(e.id, kit); });
    }, [t.base, titles]);
    ok(!bad.length, `proposés mais pas faisables sans matériel : ${bad.join(", ")}`);
    await s.locator(".list button.row").first().click();
    await t.toast(new RegExp(`à la place de ${reEsc(ex)}`));
  });
  await t.step("enregistré : le matériel est retenu dans la fiche (même clé que le mode solo)", async () => {
    const kit = await t.saved("demo", w => (w.clients.find(c => c.id === w.me.clientId) || {}).equipment || null);
    ok(Array.isArray(kit) && kit.includes("tapis") && kit.includes("chaise") && !kit.includes("halteres"), `matériel enregistré : ${JSON.stringify(kit)}`);
  });
  await t.step("« Remplacer » une autre fois : le matériel n'est plus demandé, il se change en un geste", async () => {
    await moreRun(t, /^Remplacer /);
    const s = await t.sheetOpen(/^Remplacer /);
    await t.see(/Ton matériel : Rien de spécial/);
    await t.notSee(/Qu'as-tu sous la main \?/, "le matériel est redemandé alors qu'il est retenu");
    await t.tap(/^Fermer$/, s);
  });
});

J("E08", "élève", "Dictée avec l'IA simulée (dictee_1..3) : aperçu fidèle, correction, « Tout noter », annuler", { needsAI: true }, async t => {
  t.aiMock({ dictee: (input, n) => `dictee_${Math.min(3, n)}` });
  await t.step("démo au nom de Samuel, app de Julie → « Dis-moi ce que tu as fait »", async () => {
    await t.enterCoach("Samuel");
    await t.pickStudent("Julie");
    await openNote(t, /^Dis-moi ce que tu as fait/);
    await t.see(/raconte comme tu parles/);
  });
  await t.step("dictée 1 (squat goblet, eau) → aperçu : la série telle que dite, rien d'inventé", async () => {
    await t.fill(/^Ce que tu as fait/, "squat goblet 3 séries de 10 avec 16 kilos, et j'ai bu mes 2 litres d'eau");
    await t.tap(/^Continuer$/);
    await t.see(/À noter/, { timeout: 12000 });
    await t.see(/Squat goblet : 3 × 10 à 16 kg/);
    await t.see(/Rédigé par l'IA/);
    await t.see(/Rien n'est noté sans ton accord/);
    await t.notSee(/c'est noté|j'ai noté/i, "l'aperçu dit « c'est noté » avant validation");
    const calls = t.aiCalls.filter(c => c.fn === "dictee");
    ok(calls.length === 1 && /squat goblet 3 séries/.test(calls[0].text || ""), `appels de dictée : ${JSON.stringify(calls)}`);
    if (/Pas compris : « h-eau »/.test(await t.text())) t.note("Réponse enregistrée dans un contexte synthétique (habitude « h-eau » absente chez Julie) : l'app affiche « Pas compris : « h-eau » (pas dans tes habitudes) », un identifiant brut sous les yeux de l'élève. Sans gravité, mais un libellé lisible serait mieux.");
  });
  await t.step("correction avant de noter : 16 → 18 kg", async () => {
    await t.tap(/^Corriger : Squat goblet/);
    const s = await t.sheetOpen(/Squat goblet/);
    const kg = s.getByRole("textbox", { name: /^Charge/ }).first();
    await kg.fill("18");
    await kg.press("Tab");
    await t.tap(/^Valider$/, s);
    await t.sheetClosed();
    await t.see(/Squat goblet : 3 × 10 à 18 kg/);
  });
  await t.step("« Tout noter » → 1 élément noté : dans la séance du jour, ou « hors programme » si elle n'a pas de squat goblet", async () => {
    await t.tap(/^Tout noter$/);
    await t.toast(/1 élément noté/);
    const sets = await t.world(DAY_SETS, { kg: 18, reps: 10 });
    ok(sets === 3, `${sets} séries de 10 × 18 kg notées (3 attendues)`);
  });
  await t.step("dictée 2 (fentes, gêne au genou) → série + message à Samuel", async () => {
    await t.tap(/^Dicter autre chose$/);
    await t.fill(/^Ce que tu as fait/, "fentes 3 séries de 12 par jambe avec deux haltères de 8, j'ai un peu mal au genou gauche mais ça va");
    await t.tap(/^Continuer$/);
    await t.see(/Fentes marchées : 3 × 12 à 8 kg/, { timeout: 12000 });
    await t.see(/Message à Samuel/);
    await t.see(/Douleur à noter \?/);
    await t.tap(/^Tout noter$/);
    // La douleur dite sans note n'est pas perdue en silence (EQ-11) : « Tout noter » la demande d'abord.
    const s = await t.sheetOpen(/Douleur au genou/);
    await t.see(/sans dire à quel point/);
    await t.shot("douleur-avant-tout-noter");
    await t.tap(/^Ne pas la noter$/, s);
    await t.sheetClosed();
    await t.toast(/2 éléments notés/);
    await t.see(/Pas notée[ \u00a0]: tu n'as pas donné de note de 1 à 10/);
    await t.shot("douleur-pas-notee");
    const m = await t.world(w => w.messages.filter(x => x.clientId === w.me.clientId && /genou gauche/.test(x.text || "")).length);
    ok(m === 1, `message « genou gauche » transmis ${m} fois`);
  });
  await t.step("dictée 3 (hip thrust) : décocher la note, « Noter 1 élément », puis « Tout annuler »", async () => {
    await t.tap(/^Dicter autre chose$/);
    await t.fill(/^Ce que tu as fait/, "hip thrust 4 fois 12 à 65 kilos, RPE 8, c'était dur la dernière série");
    await t.tap(/^Continuer$/);
    await t.see(/Hip thrust : 4 × 12 à 65 kg/, { timeout: 12000 });
    const note = t.page.getByRole("checkbox", { name: /^Noter : .*RPE|^Noter : .*Samuel|^Noter : .*dure/ }).first();
    const any = await note.count();
    if (any) await note.click();
    else await t.page.locator(".check").last().click();
    await t.tap(/^Noter 1 élément$/);
    await t.toast(/1 élément noté/);
    await t.tap(/^Tout annuler$/);
    await t.toast(/Annulé : rien n'est noté/);
    const hip = await t.world(w => { const id = w.me.clientId; const days = w.days[id]; const k = Object.keys(days).sort().pop(); return JSON.stringify(days[k]).includes("hip") ? 1 : 0; });
    ok(hip === 0, "le hip thrust reste noté après « Tout annuler »");
    await t.tap(/^Noter 1 élément$|^Tout noter$/);
    await t.toast(/noté/);
  });
  await t.step("enregistré : après rechargement, squat, fentes et hip thrust sont notés ; 3 appels à l'IA en tout", async () => {
    await t.reload();
    const d = await t.saved("demo", w => { const id = w.me.clientId; const days = w.days[id]; const k = Object.keys(days).sort().pop(); return JSON.stringify(days[k]); });
    ok(/"kg":18/.test(d), "squat à 18 kg absent du monde enregistré");
    ok(/hip/.test(d), "hip thrust absent du monde enregistré");
    ok(t.aiCalls.length === 3 && t.aiCalls.every(c => c.fn === "dictee"), `appels à l'IA : ${t.aiCalls.map(c => c.fn).join(", ")}`);
  });
  await t.step("Samuel voit le message « genou gauche » dans le fil de Julie", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.ficheTab("Messages");
    await t.see(/genou gauche/);
  });
});

J("E09", "élève", "Dictée sans IA (relais coupé) : analyse sur le téléphone, noter, rechargement", {}, async t => {
  t.aiOff();
  await t.enterStudent();
  await t.step("« Dis-moi ce que tu as fait » : squat, sommeil, repas", async () => {
    await openNote(t, /^Dis-moi ce que tu as fait/);
    await t.fill(/^Ce que tu as fait/, "squat goblet 3 séries de 10 à 16 kg, bien dormi, midi riz poulet");
    await t.tap(/^Continuer$/);
  });
  await t.step("repli local : le dit, et propose quand même ce qu'il a compris", async () => {
    await t.see(/ton téléphone t'a lu, en plus simple/, { timeout: 15000 });
    await t.see(/À noter/);
    await t.see(/Squat goblet/);
    const txt = await t.text();
    ok(!/Rédigé par l'IA/.test(txt), "l'aperçu se dit « Rédigé par l'IA » alors que l'IA est coupée");
  });
  await t.step("« Tout noter » → éléments notés", async () => {
    await t.tap(/^Tout noter$/);
    await t.toast(/notés?\./);
  });
  await t.step("enregistré : les séries de squat sont notées (séance du jour ou hors programme) après rechargement", async () => {
    await t.reload();
    const d = await t.saved("demo", DAY_SETS, { kg: 16, reps: 10 });
    ok(d === 3, `${d} séries de 10 × 16 kg enregistrées (3 attendues)`);
  });
  await t.step("quitter avant de noter : le texte est gardé, « rien n'a encore été noté »", async () => {
    // Le rechargement garde l'écran de dictée : on en sort par « Retour », puis on y revient.
    await t.tap(/^Retour$/);
    await openNote(t, /^Dis-moi ce que tu as fait/);
    await t.fill(/^Ce que tu as fait/, "pompes sur les genoux 2 séries de 6, j'ai un peu mal au poignet");
    await t.tap(/^Retour$/);
    await openNote(t, /^Dis-moi ce que tu as fait/);
    await t.see(/Ton texte d'avant est gardé : rien n'a encore été noté/);
    const kept = await plain(t.page.getByRole("textbox", { name: /^Ce que tu as fait/ }).first().inputValue());
    ok(/mal au poignet/.test(kept), `texte retrouvé : « ${kept} »`);
    await t.shot("brouillon-garde");
  });
  await t.step("douleur dite sans note → « Douleur à noter ? » → 3/10 → notée dans la forme du jour", async () => {
    await t.tap(/^Continuer$/);
    await t.see(/Vérifie avant de valider/, { timeout: 15000 });
    await t.see(/Douleur à noter \?/);
    await t.shot("douleur-a-noter");
    await t.tap(/^Douleur au poignet/);
    const s = await t.sheetOpen(/Douleur au poignet/);
    await t.see(/un peu mal au poignet/);
    await t.tap(/^3 sur 10/, s);
    await t.shot("feuille-douleur");
    await t.tap(/^Ajouter$/, s);
    await t.sheetClosed();
    await t.tap(/^Tout noter$|^Noter \d+ éléments?$/);
    await t.toast(/notés?\./);
    const pain = await t.world(w => { const id = w.me.clientId; const days = w.days[id]; const k = Object.keys(days).sort().pop(); return JSON.stringify(days[k].readiness?.pain ?? null); });
    ok(/"zone":"poignet"/.test(pain) && /"score":3\b/.test(pain), `forme du jour : ${pain}`);
  });
  await t.step("revenir après avoir noté : page vierge, plus de brouillon", async () => {
    await t.reload();
    await t.tap(/^Retour$/);
    await openNote(t, /^Dis-moi ce que tu as fait/);
    const txt = await t.text();
    ok(!/Ton texte d'avant est gardé/.test(txt), "le brouillon revient alors que tout est noté");
    const v = await plain(t.page.getByRole("textbox", { name: /^Ce que tu as fait/ }).first().inputValue());
    ok(v === "", `champ non vide : « ${v} »`);
  });
});

J("E10", "élève", "Assistant (IA simulée) : « la tête qui tourne » → consignes de sécurité et prévenir Samuel ; « 25 minutes » → la réponse du téléphone, puis celle de l'IA d'un toucher, puis transmettre", { needsAI: true }, async t => {
  t.aiMock({ question: () => "question_2" }); // la question 1 parle d'un signe : consigne fixe, jamais l'IA (ELV-02)
  await t.step("démo au nom de Samuel, app de Julie → fil → « L'assistant de Samuel »", async () => {
    await t.enterCoach("Samuel");
    await t.pickStudent("Julie");
    await t.tap(/^Messages(?:\W|$)/);
    await t.tap(/^L'assistant de Samuel/);
    await t.see(/Privé : Samuel ne voit pas ces échanges/);
  });
  await t.step("question 1 : « J'ai la tête qui tourne après les squats » → arrêter, appeler le 15 si besoin", async () => {
    await t.fill(/^Question pour l'assistant/i, "J'ai la tête qui tourne après les squats, je continue ?");
    await t.tap(/^Envoyer la question$/);
    await t.see(/Arrête l'effort maintenant/, { timeout: 12000 });
    await t.see(/appelle le 15/);
    const name = await t.page.getByRole("textbox", { name: /^Question pour l'assistant/i }).first().getAttribute("aria-label");
    if (name && /de [a-zé]/.test(name)) t.note(`Champ de l'assistant étiqueté « ${name} » : prénom du coach en minuscule pour les lecteurs d'écran (src/views/student/assistant.js).`);
  });
  await t.step("« Prévenir Samuel » : alerte transmise, annulable", async () => {
    await t.tap(/^Prévenir Samuel$/);
    await t.toast(/Alerte transmise à Samuel/);
    await t.see(/Alerte transmise à Samuel · \d/);
    const a = await t.world(w => { const id = w.me.clientId; const days = w.days[id]; const k = Object.keys(days).sort().pop(); return (days[k].alerts || []).length; });
    ok(a >= 1, "aucune alerte enregistrée pour le coach");
  });
  await t.step("question 2 : « Je n'ai que 25 minutes ce soir » → tout de suite, sans l'IA ; « Demander à l'IA » → sa réponse à la place, « Transmettre à Samuel »", async () => {
    await t.fill(/^Question pour l'assistant/i, "Je n'ai que 25 minutes ce soir, je fais quoi de ma séance ?");
    await t.tap(/^Envoyer la question$/);
    // Un malaise vient d'être signalé : la version courte est expliquée, jamais poussée ce jour-là.
    const quick = /Les jours où le temps manque, touche les trois points de ta séance, puis « Version courte »/;
    await t.notSee(/Fais la version courte/, "après « la tête qui tourne », l'assistant pousse à s'entraîner");
    await t.see(quick, { timeout: 5000 });
    ok(!t.aiCalls.some(c => c.fn === "question"), "une question courante est partie à l'IA");
    await t.shot("tout-de-suite");
    await t.tap(/^Demander à l'IA$/);
    await t.see(/Quand tes 25 minutes sont écoulées/, { timeout: 12000 });
    await t.notSee(quick, "les deux réponses l'une sous l'autre");
    await t.page.getByRole("button", { name: "Transmettre à Samuel" }).last().click();
    await t.toast(/Transmis à Samuel/);
    const m = await t.world(w => w.messages.filter(x => x.clientId === w.me.clientId && /25 minutes/.test(JSON.stringify(x))).length);
    ok(m >= 1, "la question transmise n'est pas dans le fil");
    ok(t.aiCalls.filter(c => c.fn === "question").length === 1, `appels à l'IA : ${t.aiCalls.map(c => c.fn).join(", ")}`);
  });
  await t.step("enregistré : l'historique de l'assistant reste après rechargement", async () => {
    await t.reload();
    await t.see(/J'ai la tête qui tourne/);
    await t.see(/Je n'ai que 25 minutes/);
  });
  await t.step("Samuel : carte Sécurité de Julie en tête, et la question transmise dans son fil", async () => {
    await t.toCoach();
    const first = await t.firstCard();
    ok(/Sécurité/.test(first) && /Julie/.test(first), `première carte : ${first.slice(0, 140)}`);
    await t.openClient("Julie");
    await t.ficheTab("Messages");
    await t.see(/25 minutes/);
  });
});

J("E11", "élève", "Fil avec Léa : écrire, réagir à un message, retirer sa réaction ; Léa voit tout", {}, async t => {
  await t.enterStudent();
  const msg = "Est-ce que je peux décaler ma séance de mardi à mercredi ?";
  await t.step("onglet Léa : écrire et envoyer", async () => {
    await t.tap(/^Messages(?:\W|$)/);
    await t.fill(/^Message à Léa/, msg);
    await t.tap(/^Envoyer à Léa$/);
    await t.see(msg);
    const v = await plain(t.page.getByRole("textbox", { name: /^Message à Léa/ }).first().inputValue());
    ok(v === "", "le champ garde le texte après l'envoi");
  });
  await t.step("réagir au dernier message de Léa, puis retirer la réaction", async () => {
    const smile = () => t.page.locator(".sb-row.theirs .sb-react-btn.show").last(); // sur son propre message, la même place porte la corbeille
    const b = smile();
    await b.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de bouton « Réagir » sur les messages de Léa"); });
    await b.click();
    const picker = t.page.locator(".sb-picker").last();
    await picker.waitFor({ state: "visible", timeout: 4000 });
    await picker.getByRole("button").first().click();
    const pill = t.page.locator(".sb-pill.mine").first();
    await pill.waitFor({ state: "visible", timeout: 4000 }).catch(() => { throw new Check("la réaction n'apparaît pas"); });
    await pill.click();
    await t.page.locator(".sb-pill.mine").first().waitFor({ state: "detached", timeout: 4000 }).catch(() => { throw new Check("la réaction ne se retire pas"); });
    await smile().click();
    await t.page.locator(".sb-picker").last().getByRole("button").first().click();
    await t.page.locator(".sb-pill.mine").first().waitFor({ state: "visible", timeout: 4000 });
  });
  await t.step("enregistré : message et réaction après rechargement", async () => {
    await t.reload();
    await t.see(msg);
    await t.page.locator(".sb-pill.mine").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("la réaction a disparu après rechargement"); });
    const r = await t.saved("demo", (w, m) => ({ msg: w.messages.filter(x => x.clientId === "julie" && x.from === "eleve" && x.text === m).length, reac: w.messages.filter(x => x.clientId === "julie" && x.from === "eleve" && x.kind === "reaction").length }), msg);
    ok(r.msg === 1, `message enregistré ${r.msg} fois`);
    ok(r.reac >= 1, "réaction non enregistrée");
  });
  await t.step("Léa voit le message dans le fil de Julie", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.ficheTab("Messages");
    await t.see(msg);
  });
});

/** Date (AAAA-MM-JJ) du premier bilan d'un élève arrivé récemment, d'après les règles de la vue Bilan. */
async function firstCheckinDue(t) {
  return t.page.evaluate(async b => {
    const C = await import(`${b}src/engine/checkin.js`);
    const { store } = await import(`${b}src/lib/store.js`);
    const E = await import(`${b}src/engine/index.js`);
    const w = store.get();
    const c = w.clients.find(x => x.id === w.me.clientId);
    const dn = k => Math.round(Date.parse(`${k}T00:00:00Z`) / 86400000);
    const kn = d => new Date(d * 86400000).toISOString().slice(0, 10);
    const today = E.todayOf(c, Date.now());
    const cur = C.currentCheckin(c, today);
    for (let i = 0; i < 6; i++) {
      const wk = kn(dn(cur.week) + 7 * i);
      const due = C.dueOf(c, wk);
      if (!c.since || (dn(c.since) - dn(wk) <= 6 && dn(due) - dn(c.since) >= 6)) return due;
    }
    return null;
  }, t.base);
}

J("E12", "élève", "Bilan de la semaine : le jour venu, la carte de l'accueil, 4 réglages et 2 mots, envoyé au coach", {}, async t => {
  let inv;
  await t.step("le coach Samuel invite Yanis", async () => {
    await t.enterCoach("Samuel");
    inv = await makeInvite(t, "Yanis");
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: START || new Date() });
  let due = "";
  await s.step("Yanis rejoint par le lien ; son premier bilan n'est pas encore ouvert", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Samuel", first: "Yanis" });
    await s.go("#/eleve/bilan");
    await s.see(/Ton premier bilan arrive bientôt/);
    due = await firstCheckinDue(s);
    ok(due, "date du premier bilan introuvable");
  });
  await s.step("le jour du bilan (horloge avancée) : « Ton bilan de la semaine » sur l'accueil, une question à la fois", async () => {
    await s.idle();
    await s.page.clock.setSystemTime(new Date(`${due}T10:00:00+01:00`));
    await s.go("#/eleve");
    await s.page.reload();
    await s.settle();
    await s.see(/Ton bilan de la semaine/, { msg: `pas de ligne « Ton bilan de la semaine » le ${due}` });
    await s.tap(/^Ton bilan de la semaine/);
    ok(await s.page.locator('[role=progressbar][aria-valuetext="Question 1 sur 5"]').count() === 1, "le bilan ne dit pas où on en est (« Question 1 sur 5 »)");
    ok(await s.page.getByRole("radiogroup").count() === 1, "plus d'une question à la fois");
  });
  await s.step("Énergie 4, Faim 3, Stress 2, Sommeil 4, victoire, difficulté → « Garder mon bilan » (rien ne part de ce téléphone)", async () => {
    await bilanAnswers(s, [4, 3, 2, 4]);
    await s.fill(/^Ta victoire de la semaine/, "J'ai tenu mes 3 séances");
    await s.fill(/^Ce qui a été dur/, "Peu de sommeil mardi");
    ok(!(await s.page.getByRole("button", { name: /^Envoyer à Samuel$/ }).count()), "« Envoyer à Samuel » sur un téléphone d'où rien ne part");
    await s.see(/Samuel ne reçoit pas ce que tu notes sur ce téléphone/);
    await s.tap(/^Garder mon bilan$/);
    // Téléphone d'un élève invité : rien ne part chez Samuel (EQ-15), l'app le dit au lieu de « Bilan envoyé ».
    await s.toast(/Bilan gardé sur ce téléphone/);
    await s.see(/C'est gardé/);
    await s.see(/Samuel ne reçoit pas ce que tu notes sur ce téléphone/);
    const k = await tellSheet(s, /^Envoyer mon bilan à Samuel$/, "Samuel");
    ok(/^Bonjour Samuel, c'est Yanis\. Mon bilan de la semaine \(du .+\) :/.test(k.msg) && /Énergie : haute \(4\/5\)/.test(k.msg) && /Ma victoire : J'ai tenu mes 3 séances/.test(k.msg) && /Ce qui a été dur : Peu de sommeil mardi/.test(k.msg), `message : « ${k.msg} »`);
    ok(k.sms.includes("Mon bilan de la semaine") && k.wa.includes("Mon bilan de la semaine"), `SMS : ${k.sms.slice(0, 80)} ; WhatsApp : ${k.wa.slice(0, 80)}`);
    await s.shot("bilan-a-envoyer");
    await k.close();
  });
  await s.step("enregistré : après rechargement, bilan envoyé avec les réponses", async () => {
    await s.reload();
    await s.see(/C'est gardé/);
    await s.see(/J'ai tenu mes 3 séances/);
    const chk = await s.saved("demo", w => (w.checkins || []).filter(x => x.clientId === w.me.clientId).map(x => ({ status: x.status, a: x.answers })));
    ok(chk.length === 1 && chk[0].a && chk[0].a.energy === 4 && chk[0].a.sleep === 4 && chk[0].a.win === "J'ai tenu mes 3 séances", `bilans enregistrés : ${JSON.stringify(chk)}`);
  });
  await s.step("même monde, espace coach : le bilan de Yanis est à lire", async () => {
    await s.toCoach();
    const grp = s.page.getByText(/\d+ bilans? à valider/).first();
    await grp.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de « bilans à valider » dans « Aujourd'hui »"); });
    const label = await textOf(grp);
    const total = Number((label.match(/(\d+) bilans?/) || [])[1] || 0);
    await grp.click();
    await s.see(/Bilan 1 sur \d+/);
    // La série va du plus ancien au plus récent : on passe les autres jusqu'à Yanis (geste « Passer » du coach).
    let pos = 0;
    for (let i = 0; i < Math.max(total, 1) + 2; i++) {
      const name = await textOf(s.page.locator(".ca-ck-name").first());
      if (/Yanis/.test(name)) { pos = i + 1; break; }
      const head = await textOf(s.page.locator(".ca-ck-name").first());
      await s.page.getByRole("button", { name: "Passer", exact: true }).click();
      await s.page.waitForFunction(h => { const e = document.querySelector(".ca-ck-name"); return !e || e.innerText.trim() !== h; }, head.trim(), { timeout: 5000 }).catch(() => {});
      if (!(await s.page.locator(".ca-ck-name").count())) break;
    }
    ok(pos > 0, `le bilan de Yanis n'est pas dans la série des ${total} bilans à valider`);
    await s.see(/J'ai tenu mes 3 séances/, { msg: "la victoire de Yanis n'apparaît pas côté coach" });
    await s.see(/Peu de sommeil mardi/, { msg: "« Ce qui a été dur » n'apparaît pas côté coach" });
  });
});

J("E13", "élève", "Bilan de Nina (arrivée cette semaine) : pas d'invitation au bilan sur l'accueil, l'écran du bilan annonce le premier", {}, async t => {
  await t.enterStudent("Nina");
  await t.step("accueil de Nina : pas de carte « Ton bilan de la semaine » (son premier bilan vient après 6 jours de suivi)", async () => {
    await t.see(/Bon(?:jour|soir) Nina/);
    const txt = await t.text();
    ok(!/Ton bilan de la semaine/.test(txt), "l'accueil invite Nina à un bilan qui n'existe pas encore (impasse : « Ton premier bilan arrive bientôt »)");
  });
  await t.step("l'écran du bilan, ouvert directement, annonce le premier bilan et ne propose rien à remplir", async () => {
    await t.go("#/eleve/bilan");
    await t.see(/Ton premier bilan arrive bientôt/);
    await t.see(/Rendez-vous/);
    ok(!(await t.page.getByRole("button", { name: /^Envoyer à Léa$/ }).count()), "un bouton « Envoyer à Léa » s'affiche alors qu'il n'y a pas de bilan");
  });
});

J("E14", "élève", "Ce que Léa voit : retirer la forme du jour, partager la phase du cycle ; Léa voit exactement ça", {}, async t => {
  await t.enterStudent();
  const toggle = name => t.page.getByLabel(name, { exact: true }).first();
  const isOn = async name => { const l = toggle(name); return (await l.getAttribute("aria-checked")) === "true" || (await l.getAttribute("aria-pressed")) === "true"; };
  await t.step("Moi → « Ce que Léa voit » : « Forme du jour » retirée", async () => {
    await t.tap(/^Moi$/);
    await t.tap(/^Ce que Léa voit/);
    await t.see(/Tu choisis, et tu peux changer d'avis/);
    ok(await isOn("Partager avec Léa : forme du jour"), "la forme du jour n'était pas partagée au départ");
    await toggle("Partager avec Léa : forme du jour").click();
    await t.page.waitForTimeout(150);
    ok(!(await isOn("Partager avec Léa : forme du jour")), "l'interrupteur « forme du jour » ne se coupe pas");
  });
  await t.step("cycle : « Phase seulement », et règles notées aujourd'hui", async () => {
    await t.go("#/eleve/cycle");
    await t.tap(/^Réglages du cycle$/);
    const k = await t.sheetOpen(/^Réglages du cycle$/);
    await t.chip("Phase seulement", k);
    await t.see(/Léa voit/);
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    await t.chip("Moyen");
    const d = await t.world(w => { const c = w.clients.find(x => x.id === "julie"); const days = w.days.julie; const k = Object.keys(days).sort().pop(); return { cycle: c.consent && c.consent.cycle, forme: c.consent && c.consent.forme, flow: days[k].cycle && days[k].cycle.flow }; });
    ok(d.cycle === "phase" && d.forme === false && d.flow === "moyen", `réglages : ${JSON.stringify(d)}`);
  });
  await t.step("enregistré : réglages gardés après rechargement", async () => {
    await t.reload();
    const d = await t.saved("demo", w => { const c = w.clients.find(x => x.id === "julie"); return { cycle: c.consent.cycle, forme: c.consent.forme }; });
    ok(d.cycle === "phase" && d.forme === false, `réglages enregistrés : ${JSON.stringify(d)}`);
  });
  await t.step("Léa : « ne partage pas sa forme du jour », et la phase du cycle", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.ficheTab("Infos");
    await t.see(/Julie ne partage pas sa forme du jour/);
    await t.ficheTab("Suivi");
    const cyc = t.page.locator(".ca-cycle").first();
    await cyc.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("la phase du cycle partagée n'apparaît pas dans la fiche de Julie"); });
    const txt = await textOf(cyc);
    ok(!/\d{1,2} (?:déc|nov)/.test(txt), `la fiche montre des dates du cycle : « ${txt} »`);
  });
  await t.step("tout re-partager comme avant : Léa ne voit plus le cycle", async () => {
    await t.pickStudent("Julie");
    await t.go("#/eleve/confidentialite");
    await toggle("Partager avec Léa : forme du jour").click();
    await t.chip("Rien");
    await t.toCoach();
    await t.openClient("Julie");
    ok(!(await t.page.locator(".ca-cycle").count()), "la phase du cycle reste visible après « Rien »");
    await t.ficheTab("Infos");
    await t.see(/Téléphone/);
    await t.notSee(/ne partage pas sa forme du jour/);
  });
});

J("E15", "élève", "Arrêter son suivi avec Léa : continuer en solo avec tout l'historique", {}, async t => {
  await t.enterStudent();
  let n0 = 0;
  await t.step("Séances : l'historique de Julie", async () => {
    await t.tap(/^Séances$/);
    const m = (await t.text()).match(/Historique\s+(\d+) séances/);
    ok(m, "pas de compte de l'historique dans Séances");
    n0 = Number(m[1]);
  });
  await t.step("Moi → « Mon suivi » → « Arrêter mon suivi avec Léa » → « Arrêter mon suivi »", async () => {
    await t.tap(/^Moi$/);
    await openMoi(t, "suivi");
    await t.tap(/^Arrêter mon suivi avec Léa/);
    const s = await t.sheetOpen(/Arrêter ton suivi avec Léa/);
    ok(/Exporter mes données d'abord/.test(await textOf(s)), "la feuille ne propose pas d'exporter d'abord");
    await t.tap(/^Arrêter mon suivi$/, s);
    await t.page.waitForFunction(() => location.hash.startsWith("#/solo"), null, { timeout: 12000 }).catch(() => { throw new Check("pas de bascule vers l'espace solo"); });
    await t.settle();
    await t.see(/Bon(?:jour|soir) Julie/);
  });
  await t.step("solo : même historique, sans coach", async () => {
    await t.tap(/^Séances$/);
    await t.see(new RegExp(`Historique\\s+${n0} séances`), { msg: `l'historique n'a plus ${n0} séances en solo` });
    if (/Léa/.test(await t.text())) t.note("Après l'arrêt du suivi, l'espace solo (Séances) mentionne encore Léa.");
  });
  await t.step("enregistré : l'espace solo de Julie après rechargement", async () => {
    await t.reload("solo");
    await t.see(new RegExp(`Historique\\s+${n0} séances`));
    const v = await t.saved("solo", w => ({ first: (w.clients[0] || {}).firstName, coach: !!w.coach }));
    ok(v.first === "Julie" && !v.coach, `monde solo : ${JSON.stringify(v)}`);
  });
  await t.step("côté coach : Julie a arrêté son suivi", async () => {
    const st = await t.saved("demo", w => { const c = w.clients.find(x => x.id === "julie"); return c ? { status: c.status, by: c.endedBy } : null; });
    ok(st && st.status === "termine" && st.by === "eleve", `Julie côté coach : ${JSON.stringify(st)}`);
  });
  await t.step("démo : Julie reste dans « Voir l'app de… » (Suivi terminé), son app montre la fin du suivi", async () => {
    await t.go("#/coach");
    await t.tap(/Démo/);
    const s = await t.sheetOpen(/^Démo$/);
    await t.tap(/App élève/, s);
    const p = await t.sheetOpen(/Voir l'app de/);
    const txt = await textOf(p);
    ok(/Suivi terminé/.test(txt), "aucune rubrique « Suivi terminé » dans le choix de l'élève");
    ok(/A arrêté son suivi le \d/.test(txt), "Julie n'est pas montrée avec la date d'arrêt de son suivi");
    await t.shot("choix-eleve-termine");
    await t.tap(/^Julie\b/, p);
    await t.page.waitForFunction(() => location.hash.startsWith("#/eleve"), null, { timeout: 8000 }).catch(() => { throw new Check("pas d'ouverture de l'app de Julie"); });
    await t.settle();
    await t.see(/Ton suivi avec Léa est terminé/);
  });
});

J("E16", "élève", "Exporter ses données (document lisible, puis fichier technique), puis les effacer : la démo repart de zéro", {}, async t => {
  await t.enterStudent();
  const marker = "Petit mot avant effacement n° 4821";
  await t.step("un message à Léa (repère)", async () => {
    await t.tap(/^Messages(?:\W|$)/);
    await t.fill(/^Message à Léa/, marker);
    await t.tap(/^Envoyer à Léa$/);
    await t.see(marker);
  });
  await t.step("Moi → « Mes données » → « Exporter mes données » : un document lisible (HTML) avec profil, santé, séances et messages", async () => {
    await t.tap(/^Moi$/);
    await openMoi(t, "donnees");
    const [dl] = await Promise.all([t.page.waitForEvent("download", { timeout: 10000 }), t.tap(/^Exporter mes données/)]);
    const name = dl.suggestedFilename();
    ok(/^mon-suivi-.+\.html$/.test(name), `nom du document : ${name}`);
    const raw = readFileSync(await dl.path(), "utf8");
    ok(/^<!DOCTYPE html>/.test(raw) && /<title>Mon suivi — Julie<\/title>/.test(raw), "le document n'est pas une page lisible « Mon suivi »");
    ok(raw.includes(marker), "le document ne contient pas les messages de Julie");
    ok(/Squat goblet/.test(raw) && /Santé/.test(raw) && /Forme du jour/.test(raw), "le document ne contient pas les séances, la santé et la forme");
    ok(!/\{"|":\s*"|undefined|NaN/.test(raw.replace(/<style>[\s\S]*?<\/style>/, "")), "le document montre du code ou des valeurs vides");
    ok(raw.length < 3e6, `document trop lourd (${raw.length} caractères)`);
    await t.toast(/Document enregistré/);
    // Le document s'ouvre et se lit sur un téléphone (aucun script, rien qui déborde).
    const view = await t.ctx.newPage();
    await view.setContent(raw);
    const wide = await view.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(wide <= 1, `le document déborde de ${wide} px sur ce téléphone`);
    await view.screenshot({ path: join(OUT, "shots", t.ctxName, `E16-${"mon-suivi"}.png`), fullPage: false }).catch(() => {});
    await view.close();
  });
  await t.step("« Exporter vers une autre app » : le fichier technique (JSON), à part", async () => {
    const [dl] = await Promise.all([t.page.waitForEvent("download", { timeout: 10000 }), t.tap(/^Exporter vers une autre app/)]);
    const name = dl.suggestedFilename();
    ok(/^mes-donnees-.+\.json$/.test(name), `nom du fichier : ${name}`);
    const raw = readFileSync(await dl.path(), "utf8");
    let data = null;
    try { data = JSON.parse(raw); } catch { throw new Check("le fichier technique n'est pas du JSON"); }
    ok(data && typeof data === "object" && raw.includes(marker) && /Squat goblet/.test(raw), "le fichier technique ne contient pas tout");
    ok(!/"blobId"\s*:\s*"[^"]{40,}/.test(raw) && raw.length < 3e6, `fichier exporté trop lourd (${raw.length} caractères)`);
    await t.toast(/Fichier enregistré/);
  });
  await t.step("« Effacer mes données » → « Effacer la démo de cet appareil ? » → « Tout effacer »", async () => {
    await t.tap(/^Effacer mes données/);
    const s = await t.sheetOpen(/Effacer la démo de cet appareil/);
    ok(/tout est effacé, des deux côtés/.test(await textOf(s)), "la confirmation ne dit pas que l'espace du coach est effacé aussi");
    await t.tap(/^Tout effacer$/, s);
    await t.page.waitForFunction(() => location.hash === "#/" || location.hash === "", null, { timeout: 8000 }).catch(() => { throw new Check("pas de retour à l'accueil après l'effacement"); });
    await t.settle();
    await t.see(/Je suis coach/);
  });
  await t.step("plus rien sur l'appareil ; la démo repart de zéro, sans le message", async () => {
    const left = await t.page.evaluate(async b => { const m = await import(`${b}src/lib/idb.js`); const r = await m.idbReadWorld("demo"); return r && r.world ? JSON.stringify(r.world.messages || []).length : 0; }, t.base);
    ok(left === 0, "la démo est encore enregistrée sur l'appareil après « Tout effacer »");
    await t.open("#/eleve");
    await t.see(/Bon(?:jour|soir) Julie/);
    await t.tap(/^Messages(?:\W|$)/);
    await t.notSee(marker, "le message d'avant l'effacement est revenu");
  });
});

J("E17", "élève", "Rouvrir son lien d'invitation plus tard : retrouve son app, rien de perdu", {}, async t => {
  let inv;
  await t.step("le coach invite Lina", async () => {
    await t.enterCoach();
    inv = await makeInvite(t, "Lina");
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.step("Lina rejoint, note sa forme et écrit à Léa", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Lina" });
    await quickForme(s, ["Bien dormi", "Moyenne", "Aucune"]);
    await s.tap(/^Messages(?:\W|$)/);
    // Téléphone de l'élève (EQ-15) : en V1 rien n'en part ; le fil le dit avant l'envoi, et jamais « Envoyé » après.
    await s.see(/Démo\W+Léa ne reçoit pas ce que tu notes sur ce téléphone/);
    await s.fill(/^Message à Léa/, "Merci Léa, c'est parti !");
    await s.tap(/^Envoyer à Léa$/);
    await s.see(/Merci Léa, c'est parti/);
    await s.see(/Gardé sur ce téléphone/);
    await s.shot("fil-telephone-eleve");
  });
  await s.step("rouvrir le même lien : l'app de Lina, sans nouvel accueil ni question", async () => {
    await s.idle();
    await s.page.goto("about:blank");
    await s.page.goto(inv.link);
    await s.settle();
    await s.page.waitForFunction(() => /^#\/eleve/.test(location.hash), null, { timeout: 10000 }).catch(() => { throw new Check(`le lien rouvert reste sur ${"#/rejoindre"}`); });
    await s.notSee(/t'invite sur Élan|Garder ma démo/, "le lien rouvert propose un nouvel accueil ou de remplacer la démo");
    await s.see(/Bon(?:jour|soir) Lina/);
    const f = await s.saved("demo", w => { const d = w.days[w.me.clientId] || {}, k = Object.keys(d).sort().pop(); return k && d[k].readiness ? { s: d[k].readiness.sleep, e: d[k].readiness.energy } : null; });
    ok(f && f.s === 3 && f.e === 2, `la forme notée n'est plus là : ${JSON.stringify(f)}`);
  });
  await s.step("rien de perdu : le message est dans le fil, une seule Lina", async () => {
    await s.tap(/^Messages(?:\W|$)/);
    await s.see(/Merci Léa, c'est parti/);
    const v = await s.saved("demo", w => ({ linas: w.clients.filter(c => c.firstName === "Lina").length, msgs: w.messages.filter(m => /Merci Léa, c'est parti/.test(m.text || "")).length }));
    ok(v.linas === 1 && v.msgs === 1, `après réouverture : ${JSON.stringify(v)}`);
  });
});

J("E18", "élève", "Fausse alerte écrite (« j'ai fait un malaise rien qu'en lisant le programme ») : alerte au premier envoi, puis « Ce n'était pas un signe chez moi » → séance de retour, Léa voit le retrait", {}, async t => {
  t.aiOff();
  await t.enterStudent();
  await t.step("fil : « J'ai fait un malaise rien qu'en lisant le programme » → parti, écran « Prends ça au sérieux »", async () => {
    await t.tap(/^Messages(?:\W|$)/);
    await t.fill(/^Message à Léa/, "J'ai fait un malaise rien qu'en lisant le programme de ce soir, c'est normal ?");
    await t.tap(/^Envoyer à Léa$/);
    const stop = t.page.locator(".stop[role=alertdialog]");
    await stop.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas d'écran pour « malaise »"); });
    ok(/Prends ça au sérieux/.test(await textOf(stop.locator("#stop-t"))), "écran hors séance attendu");
    await t.tap(/^J'ai compris$/, stop);
    await stop.waitFor({ state: "detached", timeout: 4000 }).catch(() => { throw new Check("l'écran ne se ferme pas"); });
    const n = await t.world(w => w.messages.filter(m => m.clientId === w.me.clientId && m.from === "eleve" && /malaise/.test(m.text || "")).length);
    ok(n === 1, `message envoyé ${n} fois (1 attendu)`);
  });
  await t.step("Aujourd'hui : pas de séance, alerte envoyée à Léa, « Ce n'était pas un signe chez moi »", async () => {
    await t.go("#/eleve");
    await t.see(/Pas de séance aujourd'hui/);
    await t.see(/Alerte envoyée à Léa/);
    await t.tap(/^Ce n'était pas un signe chez moi$/);
    const c = t.sheet();
    await c.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de confirmation avant de retirer l'alerte"); });
    const txt = await textOf(c);
    ok(/Retirer l'alerte \?/.test(txt) && /Garde-la si tu as eu/.test(txt), `confirmation : ${txt.slice(0, 200)}`);
    await t.tap(/^Retirer l'alerte$/, c);
    await t.toast(/Alerte retirée/);
  });
  await t.step("la séance du jour est de retour ; l'alerte est marquée retirée (pas effacée)", async () => {
    await t.see(/Commencer/);
    await t.notSee(/Alerte envoyée à Léa/);
    const al = await t.saved("demo", w => Object.values(w.days[w.me.clientId] || {}).flatMap(d => d.alerts || []).map(a => ({ kind: a.kind, gone: typeof a.withdrawnAt === "number" })));
    ok(al.length === 1 && al[0].gone, `alertes : ${JSON.stringify(al)}`);
  });
  await t.step("Léa : plus de carte Sécurité pour Julie ; le retrait est écrit dans le fil", async () => {
    await t.toCoach();
    const sec = await t.page.locator(".ca-qwrap").and(t.page.locator('[data-card^="c-sec-"]')).filter({ hasText: "Julie" }).filter({ hasText: /malaise/i }).count();
    ok(sec === 0, "la carte Sécurité « malaise » de Julie est restée après le retrait");
    await t.openClient("Julie");
    await t.ficheTab("Messages");
    await t.see(/Alerte retirée par Julie/);
    await t.see(/un malaise rien qu'en lisant/);
  });
});

J("E19", "élève", "Novice prudente : « oui » à la poitrine, « je ne sais pas » au genou → séances douces jusqu'au feu vert d'un médecin ; « J'ai eu le feu vert » → séance normale, Léa le voit", { key: true }, async t => {
  t.aiOff();
  let inv;
  await t.step("le coach invite Lina et ouvre le lien sur cet appareil", async () => {
    await t.enterCoach();
    inv = await makeInvite(t, "Lina");
    await t.idle();
    await t.page.goto(inv.link);
    await t.settle();
  });
  await t.step("santé : « Oui » à la poitrine, « Je ne sais pas » aux articulations (Où ? Genou) → conseils sujet par sujet", async () => {
    await joinFlow(t, {
      coach: "Léa", first: "Lina", answers: ["Non", "Oui", "Non", "Je ne sais pas", "Non", "Non", "Non"], zones: ["Genou"],
      before: async s => {
        await s.shot("1-accueil-fin");
        const last = await s.text();
        ok(/Avant ta première séance/.test(last), "pas de conseil sur le dernier écran");
        ok(/feu vert d'un médecin/.test(last), "le feu vert d'un médecin n'est pas demandé");
        ok(/Zones à ménager\s*: genou/.test(last), `zone choisie absente : ${last.slice(-500)}`);
        ok(/Tu ne sais pas\s*\?/.test(last), "pas de conseil pour « je ne sais pas »");
        ok(/En douceur\s*: marche et mobilité/.test(last), "la première séance n'est pas annoncée en douceur");
      },
    });
    const h = await t.world(w => { const c = w.clients.find(x => x.id === w.me.clientId); return c && c.health ? { unsure: c.health.unsure || [], zones: (c.health.zones || []).map(z => z.zone), yes: Object.keys(c.health.answers).filter(k => c.health.answers[k]) } : null; });
    ok(h && h.yes.includes("douleur_poitrine") && h.yes.includes("os_articulations"), `réponses : ${JSON.stringify(h)}`);
    ok(h && JSON.stringify(h.unsure) === JSON.stringify(["os_articulations"]), `« je ne sais pas » non marqué : ${JSON.stringify(h)}`);
    ok(h && h.zones.includes("genou"), `genou absent des zones à ménager : ${JSON.stringify(h)}`);
  });
  await t.step("Aujourd'hui : « Feu vert médical en attente », calme, avec ce à quoi elle a répondu", async () => {
    await t.see(/Feu vert médical en attente/);
    await t.see(/douleur ou gêne dans la poitrine à l'effort/);
    await t.see(/simple précaution/);
    await t.shot("2-aujourdhui");
  });
  await t.step("avant la séance : séance légère (marche et mobilité), sans « séance normale quand même »", async () => {
    await openPreview(t);
    await t.see(/Séance légère/);
    await t.see(/Marche tranquille/); // genou à ménager : pas de vélo (VE-05)
    await t.notSee(/Faire la séance normale quand même/, "on peut forcer une séance normale sans feu vert");
    await t.see(/Feu vert médical en attente/);
    await t.shot("3-avant-seance");
  });
  await t.step("« J'ai eu le feu vert » → confirmation → séances normales (toast avec Annuler)", async () => {
    await t.go("#/eleve");
    await t.tap(/^J'ai eu le feu vert$/);
    const c = t.sheet();
    await c.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de confirmation avant le feu vert"); });
    const txt = await textOf(c);
    ok(/Un médecin t'a donné son feu vert/.test(txt) && /Pas encore/.test(txt), `confirmation : ${txt.slice(0, 200)}`);
    await t.shot("4-confirmation");
    await t.tap(/^Oui, j'ai le feu vert$/, c);
    await t.toast(/Feu vert noté/);
    await t.notSee(/Feu vert médical en attente/, "la carte du feu vert reste après la déclaration");
    const cl = await t.saved("demo", w => { const c = w.clients.find(x => x.id === w.me.clientId); return c && c.health && c.health.cleared ? c.health.cleared : null; });
    ok(cl && cl.by === "eleve" && cl.ids.includes("douleur_poitrine"), `feu vert non enregistré : ${JSON.stringify(cl)}`);
  });
  await t.step("la séance redevient normale", async () => {
    await openPreview(t);
    await t.notSee(/Marche (?:ou vélo )?tranquille/, "la séance reste en version douce après le feu vert");
    await t.notSee(/Feu vert médical en attente/);
  });
  await t.step("Léa : la fiche santé dit « feu vert déclaré », « ne sait pas » est marqué, le fil le raconte", async () => {
    await t.toCoach();
    const card = t.card(/Lina.*questionnaire santé/);
    await card.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de carte santé pour Lina"); });
    await t.openCard(/Lina.*questionnaire santé/);
    const ct = await t.cardSays(card);
    ok(/Oui à : [^.]*poitrine/.test(ct) && /Ne sait pas pour : os ou articulation/.test(ct), `carte : ${ct.slice(0, 220)}`); // « oui » et « ne sait pas » à part
    ok(!/séances restent douces/.test(ct), "la carte parle encore de séances douces après le feu vert");
    await t.cardMore(/Lina.*questionnaire santé/, "Voir les réponses");
    await t.page.waitForFunction(() => /#\/coach\/eleve\/[^?]+\?tab=sante/.test(location.hash), null, { timeout: 8000 });
    await t.see(/Feu vert médical déclaré par Lina/);
    await t.see(/Ne sait pas/);
    await t.see(/Genou/);
    await t.shot("5-coach-sante");
    await t.openClient("Lina"); // « Retour » ramène à « Aujourd'hui », d'où l'on vient
    await t.ficheTab("Messages");
    await t.see(/Lina a eu le feu vert d'un médecin/);
  });
});

/* ---------- Aujourd'hui les jours d'après : douleur suivie, « Tu vas mieux ? », retour, repas et pesée ---------- */

/** Jour de l'app à Paris (la journée commence à 4 h), « AAAA-MM-JJ ». */
const appDay = (ms = START ? START.getTime() : Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms - 4 * 3600000));
/** 10 h (heure d'hiver de Paris) le jour `key`. */
const at10 = key => new Date(`${key}T10:00:00+01:00`);
/** 8 h (heure d'hiver de Paris) le jour `key` : avant la séance de 10 h de Martine dans la démo (sinon elle l'a déjà faite). */
const at8 = key => new Date(`${key}T08:00:00+01:00`);

/** Jour de l'élève affichée, décalé de `n` jours (« AAAA-MM-JJ »). */
async function studentDay(t, n = 0) {
  return t.page.evaluate(`(async () => {
    const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
    const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
    const w = S.get(); const me = w.clients.find(c => c.id === w.me.clientId);
    return E.todayOf(me, Date.now() + ${Number(n)} * 86400000);
  })()`);
}
/** Journée de l'élève affichée, vue par le moteur : séance, repos ou faite ; mode ; douleur forte. */
async function planNow(t) {
  return t.page.evaluate(`(async () => {
    const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
    const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
    const w = S.get(); const p = E.todayFor(w, w.me.clientId, Date.now());
    return p ? { date: p.date, kind: p.kind, mode: p.mode, modeWhy: p.modeWhy, painStop: !!p.agenda.today.painStop } : null;
  })()`);
}
/** L'élève rouvre l'app le jour `key` à 10 h (horloge installée), sur Aujourd'hui ; garde la démo modifiée. */
async function openOnDay(t, key) {
  await t.idle();
  await t.page.clock.setSystemTime(at10(key));
  await t.go("#/eleve");
  await t.page.reload();
  await t.settle();
  // « Ta démo date du … » (une fois par jour) : on garde ses changements, le bandeau ne cache plus rien.
  const keep = t.page.getByRole("button", { name: "Garder mes changements" }).first();
  if (await keep.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) await keep.click();
  await t.see(/Bon(?:jour|soir)/);
}
J("E20", "élève", "Douleur suivie le lendemain : « Ton genou aujourd'hui ? » → « Pareil » = séance adaptée ; « Pire » = se faire examiner ; « Pire » à 8/10 = douleur forte, pas de séance, Léa prévenue", {}, async t => {
  await t.page.clock.install({ time: at10(appDay()) });
  await t.enterStudent();
  let d1 = "";
  await t.step("jour 0 : forme du jour avec une douleur au genou à 5/10", async () => {
    d1 = await studentDay(t, 1);
    await t.go("#/eleve/forme");
    await t.tap(/^Moyen$/);
    await t.tap(/^Moyenne$/);
    await t.tap(/^Oui$/);
    await t.page.waitForTimeout(400); // à la vitesse d'un doigt : l'écran vient de bouger
    await t.chip("Genou");
    await t.tap(/^5 sur 10/);
    await t.tap(/^(?:Enregistrer|Mettre à jour)$/);
    const p = await t.saved("demo", w => { const days = w.days[w.me.clientId]; const k = Object.keys(days).sort().pop(); return days[k].readiness && days[k].readiness.pain; });
    ok(p && p.zone === "genou" && p.score === 5, `douleur du jour 0 : ${JSON.stringify(p)}`);
  });
  await t.step("le lendemain, première ouverture : « Ton genou aujourd'hui ? » (« Hier, tu avais mal : 5/10. »)", async () => {
    await openOnDay(t, d1);
    await t.see(/Ton genou aujourd'hui \?/);
    await t.see(/Hier, tu avais mal : 5\/10\./);
    for (const b of ["Mieux", "Pareil", "Pire"]) ok(await t.btn(new RegExp(`^${b}$`)).isVisible(), `réponse « ${b} » absente`);
    await t.shot("1-question");
  });
  await t.step("« Pareil » : 5/10 noté aujourd'hui, la journée s'adapte à la douleur, quoi surveiller", async () => {
    await t.tap(/^Pareil$/);
    await t.toast(/Noté : 5\/10\./);
    await t.see(/Ton genou : pareil qu'hier \(5\/10\)/);
    await t.see(/Arrête et fais-toi examiner si la douleur augmente/);
    const p = await t.world(w => { const d = w.days[w.me.clientId]; const k = Object.keys(d).sort().pop(); return { k, pain: d[k].readiness && d[k].readiness.pain }; });
    const pl = await planNow(t);
    ok(p.k === pl.date && p.pain && p.pain.zone === "genou" && p.pain.score === 5, `douleur du jour : ${JSON.stringify(p)}`);
    if (pl.kind === "seance") ok(pl.mode === "prudente" || /aucun exercice ne l[ea]s? sollicite/.test(pl.modeWhy), `séance après « Pareil » : ${pl.mode} (${pl.modeWhy})`);
    else await t.see(/ménage la zone/);
    await t.shot("2-pareil");
  });
  await t.step("« Modifier ma réponse » → « Pire » 6/10 : se faire examiner, ménager la zone", async () => {
    await t.tap(/^Modifier ma réponse$/);
    await t.tap(/^Pire$/);
    await t.see(/Pire : à combien aujourd'hui \?/);
    await t.see(/À 8 ou plus, pas de séance aujourd'hui/);
    await t.tap(/^6 sur 10$/);
    await t.toast(/Noté : 6\/10\./);
    await t.see(/Ton genou : pire qu'hier \(6\/10\)/);
    await t.see(/fais-toi examiner par un professionnel de santé avant de forcer dessus/);
  });
  await t.step("« Pire » à 8/10 : douleur forte, pas de séance aujourd'hui, quoi faire, Léa au courant", async () => {
    await t.tap(/^Modifier ma réponse$/);
    await t.tap(/^Pire$/);
    await t.tap(/^8 sur 10$/);
    await t.toast(/Douleur forte : pas de séance aujourd'hui\./);
    await t.see(/Douleur forte : pas de séance aujourd'hui/);
    await t.see(/Léa est au courant/);
    await t.notSee(/Ton genou aujourd'hui \?/);
    const start = await t.page.getByRole("button", { name: /^Commencer$/ }).locator("visible=true").count();
    ok(start === 0, "« Commencer » encore proposé le jour d'une douleur forte");
    const pl = await planNow(t);
    ok(pl.painStop, `douleur forte non prise en compte : ${JSON.stringify(pl)}`);
    await t.shot("3-douleur-forte");
  });
  await t.step("enregistré : 8/10 au genou après rechargement, sans nouvelle question", async () => {
    await t.reload();
    await t.see(/Douleur forte : pas de séance aujourd'hui/);
    await t.notSee(/Ton genou aujourd'hui \?/);
    const p = await t.saved("demo", w => { const d = w.days[w.me.clientId]; const k = Object.keys(d).sort().pop(); return d[k].readiness && d[k].readiness.pain; });
    ok(p && p.zone === "genou" && p.score === 8, `douleur enregistrée : ${JSON.stringify(p)}`);
  });
  await t.step("Léa : carte Sécurité « douleur forte au genou (8/10) »", async () => {
    await t.toCoach();
    const c = t.card(/Julie : douleur forte au genou \(8\/10\)/);
    await c.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de carte « douleur forte au genou » pour Julie chez Léa"); });
    await t.openCard(/Julie : douleur forte au genou \(8\/10\)/);
    ok(/Sécurité/.test(await t.cardSays(c)), "la carte de douleur forte n'est pas une carte Sécurité");
  });
});

J("E21", "élève", "« Je suis malade », puis le lendemain « Tu vas mieux ? » : « Un peu » = version douce ; le surlendemain « Oui » = séance normale ; une seule question par jour", {}, async t => {
  await t.page.clock.install({ time: at10(appDay()) });
  await t.enterStudent();
  let d1 = "", d2 = "";
  await t.step("jour 0 : Forme → « Je suis malade aujourd'hui » → « Oui, je suis malade »", async () => {
    d1 = await studentDay(t, 1);
    d2 = await studentDay(t, 2);
    await t.go("#/eleve/forme");
    await t.tap(/^Je suis malade aujourd'hui$/);
    await t.confirm(/^Oui, je suis malade$/);
    await t.toast(/Repos aujourd'hui\. Prends soin de toi\./);
    await t.see(/Repos : prends soin de toi/);
  });
  await t.step("le lendemain : « Tu vas mieux ? » (« Hier, tu étais malade. »), trois réponses", async () => {
    await openOnDay(t, d1);
    await t.see(/Tu vas mieux \?/);
    await t.see(/Hier, tu étais malade\./);
    await t.see(/Un peu/);
    await t.see(/Non, encore/);
    await t.shot("1-tu-vas-mieux");
  });
  await t.step("« Un peu » : on reprend en douceur (séance légère un jour de séance) ; la question s'en va", async () => {
    await t.tap(/^Un peu/);
    await t.toast(/On reprend en douceur|On y va doucement/);
    await t.notSee(/Tu vas mieux \?/);
    const pl = await planNow(t);
    if (pl.kind === "seance") { ok(pl.mode === "legere", `séance après « Un peu » : ${pl.mode}`); await t.see(/Tu te remets d'un jour malade/); }
    const r = await t.saved("demo", (w, k) => { const d = w.days[w.me.clientId][k]; return d && d.readiness ? { after: d.readiness.afterSick, sick: !!d.sick } : null; }, pl.date);
    ok(r && r.after === "unpeu" && !r.sick, `réponse enregistrée : ${JSON.stringify(r)}`);
    await t.shot("2-un-peu");
  });
  await t.step("rouverte le même jour : pas de nouvelle question", async () => {
    await t.reload();
    await t.notSee(/Tu vas mieux \?/);
  });
  await t.step("le surlendemain : « Tu vas mieux ? » (« Hier, tu allais un peu mieux. ») → « Oui » : journée normale", async () => {
    await openOnDay(t, d2);
    await t.see(/Tu vas mieux \?/);
    await t.see(/Hier, tu allais un peu mieux\./);
    await t.tap(/^Oui/);
    await t.toast(/Content que ça aille mieux/);
    await t.notSee(/Tu vas mieux \?/);
    const pl = await planNow(t);
    ok(pl.mode !== "legere", `toujours en version douce après « Oui » : ${JSON.stringify(pl)}`);
  });
  await t.step("Léa : la fiche de Julie n'invente pas une forme (« Tu vas mieux ? » seul : ni tuile, ni « Aucune douleur »)", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.ficheTab("Suivi");
    await t.see(/Sa semaine/);
    await t.notSee(/Forme du jour/);
    await t.notSee(/Aucune douleur/i);
  });
});

J("E22", "élève", "Retour après trois jours sans rien : « Bon retour », pas de rattrapage ; le message de Léa en une ligne, partie une fois lu", {}, async t => {
  await t.page.clock.install({ time: at10(appDay()) });
  const msg = "Bonne semaine Julie, on garde le même rythme, à ton aise.";
  let d3 = "", d4 = "";
  await t.step("Léa écrit à Julie", async () => {
    await t.enterCoach();
    await t.openClient("Julie");
    await t.ficheTab("Messages");
    await t.fill("Message à Julie", msg);
    await t.tap(/^Envoyer$/);
    await t.see(msg);
  });
  await t.step("Julie ouvre Aujourd'hui : le message de Léa, avec ses premiers mots, en une ligne", async () => {
    await t.pickStudent("Julie");
    d3 = await studentDay(t, 3);
    d4 = await studentDay(t, 4);
    await t.see(/Léa\s+Bonne semaine Julie/);
    await t.notSee(/Bon retour/);
  });
  await t.step("rouverte sans avoir lu le fil : la ligne est toujours là, une seule fois", async () => {
    await t.reload();
    await t.see(/Bonne semaine Julie/);
    const n = ((await t.text()).match(/Bonne semaine Julie/g) || []).length;
    ok(n === 1, `le message de Léa apparaît ${n} fois sur Aujourd'hui`);
    const unread = await t.world(w => w.messages.filter(m => m.clientId === w.me.clientId && m.from === "coach" && !m.seenAt && m.kind !== "reaction").length);
    ok(unread >= 1, "le message est marqué lu sans avoir ouvert le fil");
  });
  await t.step("la toucher ouvre le fil ; une fois lue, Aujourd'hui n'en parle plus", async () => {
    await t.tap(/Bonne semaine Julie/);
    await t.page.waitForFunction(() => /\/fil/.test(location.hash), null, { timeout: 5000 }).catch(() => { throw new Check("la ligne n'ouvre pas le fil"); });
    await t.see(msg);
    await t.tap(/^Aujourd'hui$/);
    await t.see(/Bon(?:jour|soir) Julie/);
    await t.notSee(/Bonne semaine Julie/, "un message lu reste sur Aujourd'hui");
  });
  await t.step("trois jours plus tard, sans rien entre-temps : « Bon retour, Julie. » sans reproche", async () => {
    await openOnDay(t, d3);
    await t.see(/Bon retour, Julie\./);
    await t.see(/Pas de rattrapage : on reprend simplement\./);
    await t.notSee(/Bonne semaine Julie/, "un message déjà lu revient sur Aujourd'hui");
    await t.shot("1-retour");
  });
  await t.step("elle note sa forme ; le lendemain, plus de mot d'accueil", async () => {
    await quickForme(t);
    await openOnDay(t, d4);
    await t.notSee(/Bon retour/);
  });
});

J("E23", "élève", "Repas et pesée selon le partage : « Léa ne les voit pas » + « Partager avec Léa » (annulable) ; repas dans ses mots, texte sans aliment refusé, « j'ai craqué » sans culpabilité ; pesée « rien que pour toi » ; une seule entrée de dictée", {}, async t => {
  await t.enterStudent("Martine");
  const meals = () => t.world(w => { const d = w.days[w.me.clientId]; const k = Object.keys(d).sort().pop(); return (d[k].meals || []).map(m => m.label); });
  const consent = () => t.world(w => { const c = w.clients.find(x => x.id === w.me.clientId); return c.consent || {}; });
  const pizza = "pizza 4 fromages + tiramisu (j'ai craqué)";
  let n0 = 0;
  await t.step("Repas de Martine, non partagés : « Léa ne les voit pas : c'est pour toi. » ; pas de « à jeun »", async () => {
    await openDay(t, "Mes repas");
    await t.see(/Tes repas, sans chiffres\. Léa ne les voit pas : c'est pour toi\./);
    await t.notSee(/Léa suit tes repas/);
    await t.notSee(/à jeun/);
    n0 = (await meals()).length;
  });
  await t.step("« zzzzzz » : refusé avec un exemple, rien n'est noté", async () => {
    await addMeal(t, "zzzzzz");
    await t.see(/Je n'ai pas reconnu d'aliment : écris par exemple « pâtes, salade »\./);
    await t.notSee(/Noter quand même/);
    ok((await meals()).length === n0, "un texte sans aliment a été noté comme repas");
  });
  await t.step("« bobun » : pas reconnu, « Noter quand même » → noté tel quel", async () => {
    await addMeal(t, "bobun");
    await t.see(/Je n'ai pas reconnu d'aliment/);
    await t.tap(/^Noter quand même$/);
    await t.toast(/Repas noté/);
    const m = await meals();
    ok(m.length === n0 + 1 && m.includes("bobun"), `repas : ${JSON.stringify(m)}`);
  });
  await t.step("« … (j'ai craqué) » : noté dans ses mots, « Un repas ne gâche rien. On continue. »", async () => {
    await addMeal(t, pizza);
    await t.toast(/Un repas ne gâche rien\. On continue\./);
    await openDay(t, "Mes repas");
    await t.see(pizza);
    const m = await meals();
    ok(m.includes(pizza), `repas réécrit : ${JSON.stringify(m)}`);
    await t.shot("1-repas");
  });
  await t.step("« Partager avec Léa » → « Seulement la suite » → « Léa voit tes repas » ; « Annuler » → de nouveau rien que pour elle", async () => {
    await t.tap(/^Partager avec Léa$/);
    await t.tap(/^Seulement la suite/); // ses repas d'avant restent pour elle, sauf si elle choisit de les montrer (VE-10)
    await t.toast(/Léa voit maintenant tes repas/);
    await t.see(/Léa voit tes repas, sans chiffres\./);
    ok((await consent()).nutrition === true, "partage des repas non enregistré");
    await t.undoToast(/Léa voit maintenant tes repas/);
    await t.see(/Léa ne les voit pas : c'est pour toi\./);
    ok((await consent()).nutrition === false, "« Annuler » ne retire pas le partage des repas");
  });
  await t.step("enregistré : les repas dans ses mots après rechargement", async () => {
    await t.reload();
    await openDay(t, "Mes repas");
    await t.see(pizza);
    const m = await t.saved("demo", w => { const d = w.days[w.me.clientId]; const k = Object.keys(d).sort().pop(); return (d[k].meals || []).map(x => x.label); });
    ok(m.includes(pizza) && m.includes("bobun") && !m.includes("zzzzzz"), `repas enregistrés : ${JSON.stringify(m)}`);
  });
  await t.step("Pesée : « Visible par Léa. » ; partage du poids retiré → « Rien que pour toi : Léa ne voit pas ton poids. »", async () => {
    await t.tap(/^Fermer$/, t.sheet());
    await t.sheetClosed();
    await openDay(t, "Mon poids");
    await t.see(/Visible par Léa\./);
    await t.tap(/^Fermer$/, t.sheet());
    await t.sheetClosed();
    await t.go("#/eleve/confidentialite");
    const tg = t.page.getByLabel("Partager avec Léa : corps", { exact: true }).first();
    await tg.click();
    await t.page.waitForTimeout(150);
    ok((await consent()).corps === false, "partage du poids non retiré");
    await t.go("#/eleve");
    await openDay(t, "Mon poids");
    await t.see(/Rien que pour toi : Léa ne voit pas ton poids\./);
    await t.notSee(/à jeun/);
    await t.tap(/^Fermer$/, t.sheet());
    await t.sheetClosed();
  });
  await t.step("Nina (Essentiel, ne se pèse pas) : ni « Mon poids » ni « Mes repas » dans sa journée", async () => {
    await t.pickStudent("Nina");
    await t.see(/Bon(?:jour|soir) Nina/);
    ok(!(await t.btn(/^Mes repas/).count()), "« Mes repas » affiché en Essentiel sans suivi des repas");
    ok(!(await t.btn(/^Mon poids/).count()), "« Mon poids » affiché pour une élève qui ne se pèse pas");
    await t.notSee(/Pesée/);
  });
  await t.step("une seule entrée « Noter quelque chose », « Dis-moi ce que tu as fait » en premier ; la dictée a son micro", async () => {
    const n = await t.btn(/^Noter quelque chose/).page().getByRole("button", { name: /^Noter quelque chose/ }).locator("visible=true").count();
    ok(n === 1, `${n} entrées « Noter quelque chose » sur Aujourd'hui (1 attendue)`);
    await t.tap(/^Noter quelque chose/);
    const first = await textOf((await t.sheetOpen(/^Noter quelque chose$/)).locator(".list button").first());
    ok(/^Dis-moi ce que tu as fait/.test(first), `première ligne de « Noter quelque chose » : « ${first} »`);
    await t.tap(/^Dis-moi ce que tu as fait/, t.sheet());
    await t.see(/Touche le micro et parle|Pour dicter : le micro de ton clavier/);
    await t.shot("2-dictee");
  });
});

/** Deux taps rapides au même endroit (le doigt qui insiste), sans attendre que l'écran suivant réponde. */
async function doubleTap(t, name) {
  const b = t.btn(name);
  await b.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check(`bouton introuvable : ${name}`); });
  // Le premier tap attend que l'écran réponde (fin de l'arrivée de l'étape), comme une personne qui lit puis tape.
  await t.page.waitForFunction(() => !document.querySelector(".sc-flow[aria-disabled=true]"), null, { timeout: 4000 }).catch(() => {});
  const box = await b.boundingBox();
  if (!box) throw new Check(`bouton « ${name} » hors de l'écran`);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await t.page.mouse.click(x, y);
  await t.page.waitForTimeout(140);
  await t.page.mouse.click(x, y);
  await t.page.waitForTimeout(900);
}
/** Vraiment sous les yeux : ni sous le pli, ni derrière une barre. @param {any} loc @param {string} what @param {number} [part]  part du bloc qui doit se voir */
async function onScreen(loc, what, part = .95) {
  await loc.first().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`${what} : introuvable`); });
  const seen = await loc.first().evaluate((/** @type {HTMLElement} */ el) => {
    const r = el.getBoundingClientRect(), x = r.left + Math.min(24, r.width / 2);
    let n = 0, ok = 0;
    for (let y = r.top + 2; y < r.bottom - 1; y += 4) { n++; const h = y >= 0 && y < innerHeight ? document.elementFromPoint(x, y) : null; if (h && (el.contains(h) || h.contains(el))) ok++; }
    return n ? ok / n : 0;
  });
  ok(seen >= part, `${what} : on n'en voit que ${Math.round(seen * 100)} %`);
}
/** Réponses santé cochées (« Oui », « Non », « Je ne sais pas » ou « »), question par question. */
const healthPicked = t => t.page.evaluate(() => [...document.querySelectorAll(".sc-hq")].map(g => (g.querySelector('.sc-yn[aria-pressed="true"]')?.textContent || "").trim()));

J("E24", "élève", "Novice qui tape deux fois et revient en arrière : aucune étape sautée, réponses gardées après « retour » et rechargement, menu Démo simple, « Effacer et recommencer » refait SON inscription", {}, async t => {
  let inv;
  await t.step("le coach (Léa) invite Nadia et copie le lien", async () => {
    await t.enterCoach();
    inv = await makeInvite(t, "Nadia", { goal: "Perte de poids" });
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  let id = "";
  await s.step("double tap sur « Commencer » : l'écran du prénom, pas plus loin ; une seule promesse (2 minutes)", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await s.see(/Léa t'invite sur Élan/, { timeout: 20000 });
    await s.see(/2 minutes, pas plus/);
    await s.notSee(/Moins d'une minute|30 secondes/, "deux promesses de durée différentes");
    ok(!(await s.page.locator(".sc-chrono").count()), "un chrono tourne pendant l'accueil de l'élève");
    await doubleTap(s, /^Commencer$/);
    await s.see(/Comment veux-tu qu'on t'appelle/);
    await s.see(/Ton prénom suffit \(40 caractères au plus\)/, { msg: "pas d'aide sous le prénom (limite de 40 caractères)" });
    id = await s.world(w => w.me.clientId);
  });
  await s.step("double tap sur « Continuer » : la santé, pas plus loin ; « Encore 7 réponses pour continuer » montre la question qui manque", async () => {
    await doubleTap(s, /^Continuer$/);
    await s.see(/Ta santé, en 7 questions/);
    await s.see(/Encore 7 réponses pour continuer/);
    const picked = await healthPicked(s);
    ok(picked.length === 7 && picked.every(x => !x), `réponses cochées par le second tap : ${JSON.stringify(picked)}`);
    await s.tap(/^Encore 7 réponses pour continuer$/);
    await s.page.waitForTimeout(500);
    const focused = await s.page.evaluate(() => !!document.activeElement?.closest(".sc-hq"));
    ok(focused, "toucher le bouton en attente ne montre pas la première question sans réponse");
  });
  await s.step("3 réponses, puis rechargement : « On reprend où tu en étais », réponses gardées", async () => {
    const groups = s.page.locator(".sc-hq");
    for (let i = 0; i < 3; i++) await groups.nth(i).getByRole("button", { name: "Non", exact: true }).click();
    await s.see(/Encore 4 réponses pour continuer/);
    await s.page.waitForTimeout(300);
    await s.page.reload();
    await s.settle();
    await s.see(/On reprend où tu en étais/, { msg: "après rechargement, rien ne dit que l'accueil reprend" });
    await s.see(/Ta santé, en 7 questions/);
    const picked = await healthPicked(s);
    ok(picked.slice(0, 3).every(x => x === "Non") && picked.slice(3).every(x => !x), `réponses après rechargement : ${JSON.stringify(picked)}`);
    await s.see(/Encore 4 réponses pour continuer/);
  });
  await s.step("« Retour » (bouton, puis geste du navigateur) : l'étape d'avant, prénom et réponses gardés", async () => {
    await s.tap(/^Retour$/);
    await s.see(/Comment veux-tu qu'on t'appelle/);
    const f = s.page.getByRole("textbox", { name: "Ton prénom" }).first();
    ok((await plain(f.inputValue())) === "Nadia", "le prénom est perdu au retour");
    await s.tap(/^Continuer$/);
    await s.see(/Encore 4 réponses pour continuer/);
    await s.page.goBack();
    await s.see(/Comment veux-tu qu'on t'appelle/, { msg: "le « retour » du navigateur ne ramène pas à l'étape d'avant" });
    await s.page.goForward();
    await s.see(/Encore 4 réponses pour continuer/, { msg: "« suivant » du navigateur : réponses perdues" });
  });
  await s.step("santé complète, double tap sur « Continuer » : « Ce que Léa voit » reste à l'écran, à lire", async () => {
    const groups = s.page.locator(".sc-hq");
    for (let i = 3; i < 7; i++) await groups.nth(i).getByRole("button", { name: "Non", exact: true }).click();
    await doubleTap(s, /^Continuer$/);
    await s.see(/Ce que Léa voit/);
    await s.see(/J'ai lu, continuer/);
    await s.notSee(/Bienvenue, Nadia/, "le second tap a passé l'écran « Ce que Léa voit » sans le lire");
  });
  await s.step("partage : forme du jour seulement par défaut ; toute la rangée « Photos » bascule son interrupteur", async () => {
    const sw = n => s.page.getByRole("switch", { name: new RegExp(`Partager avec Léa : ${n}`, "i") }).first();
    ok((await sw("forme du jour").getAttribute("aria-checked")) === "true", "la forme du jour n'est pas partagée par défaut");
    for (const n of ["corps", "nutrition", "photos"]) ok((await sw(n).getAttribute("aria-checked")) === "false", `« ${n} » partagé par défaut`);
    await s.page.locator(".sc-scope.tap .sc-scope-t").filter({ hasText: /^Photos$/ }).first().click();
    ok((await sw("photos").getAttribute("aria-checked")) === "true", "toucher la rangée « Photos » ne bascule pas l'interrupteur");
    await s.page.locator(".sc-scope.tap .sc-scope-t").filter({ hasText: /^Photos$/ }).first().click();
    ok((await sw("photos").getAttribute("aria-checked")) === "false", "la rangée « Photos » ne se décoche pas");
  });
  await s.step("« J'ai lu, continuer » : « Bienvenue, Nadia ! », sans chrono ; « Garde Élan sous la main » explique l'écran d'accueil", async () => {
    await s.tap(/^J'ai lu, continuer$/);
    await s.see(/Bienvenue, Nadia\s*!/);
    await s.see(/Léa a tout préparé/);
    await s.notSee(/(?:Prête?|Tout est prêt) en \d/, "chrono montré à l'élève");
    await s.tap(/^Garde Élan sous la main$/);
    const sh = await s.sheetOpen(/Garde Élan sous la main/);
    ok(/Sur l'écran d'accueil/.test(await textOf(sh)) && /Ajouter/.test(await textOf(sh)), `étapes d'installation : ${(await textOf(sh)).slice(0, 200)}`);
    await s.shot("garde-elan");
    await s.page.keyboard.press("Escape");
    await s.sheetClosed();
    await s.tap(/^C'est parti$/);
    await s.page.waitForFunction(() => /^#\/eleve\/?$/.test(location.hash), null, { timeout: 10000 }).catch(() => { throw new Check("« C'est parti » ne mène pas à l'app élève"); });
    await s.see(/Bon(?:jour|soir) Nadia/);
  });
  await s.step("menu Démo : simple, honnête, sans espace coach ni direct (ED-16)", async () => {
    await s.tap(/Démo/);
    const m = await s.sheetOpen(/^Démo$/);
    const txt = await textOf(m);
    ok(/rien n'est envoyé à Léa/.test(txt), `le menu ne dit pas ce qu'est la démo : ${txt.slice(0, 200)}`);
    ok(!/Espace coach|Lancer le direct|Repartir de zéro|Quitter la démo|élèves/.test(txt), `le menu propose encore : ${txt.slice(0, 300)}`);
    await s.shot("menu-demo-lien");
  });
  await s.step("« Je suis le coach » : confirmé, l'espace de Léa s'ouvre ; « App élève » ramène droit à l'app de Nadia (ED-16)", async () => {
    await s.tap(/^Je suis le coach/, s.sheet());
    const c = await s.sheetOpen(/Ouvrir l'espace coach/);
    ok(/Ton app reste telle quelle/.test(await textOf(c)), `confirmation : ${await textOf(c)}`);
    await s.tap(/^Ouvrir$/, c);
    await s.page.waitForFunction(() => location.hash.startsWith("#/coach"), null, { timeout: 8000 }).catch(() => { throw new Check("« Je suis le coach » n'ouvre pas l'espace coach"); });
    await s.settle();
    await s.tap(/Démo/);
    const d = await s.sheetOpen(/^Démo$/);
    ok(/Revenir à l'app de Nadia/.test(await textOf(d)), `le menu de l'espace coach ne ramène pas à Nadia : ${(await textOf(d)).slice(0, 300)}`);
    await s.tap(/^App élève/, d);
    await s.page.waitForFunction(() => /^#\/eleve\/?$/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("« App élève » ne ramène pas à l'app de Nadia"); });
    await s.see(/Bon(?:jour|soir) Nadia/);
    await s.tap(/Démo/);
    await s.sheetOpen(/^Démo$/);
  });
  await s.step("« Effacer et recommencer » : confirmé, puis l'inscription de Nadia repart de zéro, jamais l'app de Julie (ED-17)", async () => {
    const m = s.sheet();
    await s.tap(/^Effacer et recommencer/, m);
    const c = await s.sheetOpen(/Effacer et recommencer/);
    ok(/tes réponses santé, ta forme, tes séances\. Tu recommenceras l'inscription/.test(await textOf(c)), `confirmation : ${await textOf(c)}`);
    await s.tap(/^Tout effacer$/, c);
    await s.see(/Léa t'invite sur Élan/, { timeout: 15000 });
    await s.notSee(/On reprend où tu en étais|Julie/, "après « Effacer et recommencer », l'accueil reprend l'ancien ou montre Julie");
    const v = await s.saved("demo", w => { const c = w.clients.find(x => x.id === w.me.clientId); return { id: w.me.clientId, first: c && c.firstName, joined: !!(c && c.invite && c.invite.joinedAt) }; });
    ok(v.id === id && v.first === "Nadia" && !v.joined, `après « Effacer et recommencer » : ${JSON.stringify(v)} (avant : ${id})`);
    await s.tap(/^Commencer$/);
    const f = s.page.getByRole("textbox", { name: "Ton prénom" }).first();
    ok((await plain(f.inputValue())) === "Nadia", "le prénom proposé n'est plus celui de l'invitation");
  });
});

/* ---------- iPhone : passer son suivi de Safari à l'app de l'écran d'accueil ---------- */

/** Ce contexte se comporte comme l'app ouverte depuis l'icône de l'écran d'accueil (iPhone : `navigator.standalone`). */
const asHomeScreenApp = t => t.page.addInitScript(() => Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true }));

/** Colle `text` dans « Retrouver mon suivi » (accueil de l'app de l'icône) et touche « Continuer » ; renvoie la feuille. */
async function pasteSuivi(t, text) {
  await t.tap(/Coller mon suivi/);
  const sh = await t.sheetOpen(/Retrouver mon suivi/);
  await t.fill("Ton suivi ou le lien de ton coach", text, sh);
  await t.tap(/^Continuer$/, sh);
  return sh;
}

J("E25", "élève", "iPhone : inscrite dans Safari, Nadia copie son suivi ; l'app de l'icône (vide) propose « Coller mon suivi » et rouvre SON app ; le lien du coach collé ouvre l'invitation ; un texte étranger est refusé", { only: "iphone", key: true }, async t => {
  let inv = { link: "", cid: "" }, code = "";
  await t.step("le coach (Samuel) invite Nadia", async () => {
    await t.enterCoach("Samuel", "Bleu");
    inv = await makeInvite(t, "Nadia");
  });
  const s = await t.spawn("Safari : ");
  t.current = s;
  await s.step("Safari : inscription par le lien, puis Moi › Aide › « Garder Élan sous la main » › « Copier mon suivi »", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Samuel", first: "Nadia" });
    await s.see(/Bon(?:jour|soir) Nadia/);
    await s.tap(/^Moi$/);
    await openMoi(s, "aide");
    await s.tap(/Garder? Élan sous la main/);
    const sh = await s.sheetOpen(/Garde Élan sous la main/);
    await s.see(/l'icône ouvre une app à part/);
    await s.see(/Coller mon suivi/, { msg: "la feuille ne dit pas de coller le suivi dans l'app de l'icône" });
    await s.tap(/^Copier mon suivi$/, sh, { timeout: 15000 });
    await s.see(/Suivi copié/);
    await s.see(/ne le colle que dans Élan/);
    await s.shot("1-safari-copier");
    code = await s.page.evaluate(() => navigator.clipboard.readText());
    ok(/^ELAN1-SUIVI0?\./.test(code), `presse-papiers : « ${String(code).slice(0, 40)} »`);
  });
  const h = await t.spawn("icône : ");
  t.current = h;
  await h.step("l'app de l'icône, vide : l'accueil, avec « Coller mon suivi », le bouton annoncé dans Safari", async () => {
    await asHomeScreenApp(h);
    await h.open("#/");
    await h.see(/Un coach, ses élèves, une seule app\./);
    ok(await h.btn(/^Coller mon suivi$/).count() === 1, "le bouton annoncé dans Safari n'est pas sur l'accueil de l'icône");
    await h.shot("2-icone-vide");
  });
  await h.step("collé : « Le suivi de Nadia, avec Samuel » › « Ouvrir mon suivi » › son app, inscription comprise", async () => {
    const sh = await pasteSuivi(h, code);
    await h.see(/Suivi retrouvé/);
    await h.see(/Le suivi de Nadia, avec Samuel/);
    await h.notSee(/Il remplace/, "rien n'était rangé ici, et la feuille dit qu'il remplace quelque chose");
    await h.shot("3-suivi-retrouve");
    await h.tap(/^Ouvrir mon suivi$/, sh);
    await h.see(/Bon(?:jour|soir) Nadia/, { timeout: 20000 });
    await h.see(/Samuel\s+\S/, { msg: "le mot de bienvenue de Samuel n'est pas sur l'accueil de Nadia" });
    const v = await h.saved("demo", w => { const c = w.clients.find(x => x.id === w.me.clientId); return c ? { first: c.firstName, joined: !!(c.invite && c.invite.joinedAt), coach: w.coach && w.coach.firstName } : null; });
    ok(!!v && v.joined && v.first === "Nadia" && v.coach === "Samuel", `suivi rangé : ${JSON.stringify(v)}`);
    await h.shot("4-icone-app-nadia");
  });
  await h.step("rouverte depuis l'icône : directement l'app de Nadia", async () => {
    await h.page.goto("about:blank"); // l'app fermée, puis rouverte : un vrai chargement, pas un changement d'adresse
    await h.open("#/");
    await h.see(/Bon(?:jour|soir) Nadia/, { timeout: 15000 });
  });
  const k = await t.spawn("icône, lien : ");
  t.current = k;
  await k.step("un texte qui n'est ni un suivi ni un lien : refusé, avec quoi faire", async () => {
    await asHomeScreenApp(k);
    await k.open("#/");
    await pasteSuivi(k, "bonjour");
    await k.see(/ni ton suivi ni le lien de ton coach/);
  });
  await k.step("puis le message du coach collé (lien au milieu) : « Le lien de Samuel » › « Commencer » › l'invitation", async () => {
    const sh = await k.sheetOpen(/Retrouver mon suivi/);
    await k.fill("Ton suivi ou le lien de ton coach", `Salut Nadia ! Voici ton lien : ${inv.link} À bientôt.`, sh);
    await k.tap(/^Continuer$/, sh);
    await k.see(/Le lien de Samuel/);
    await k.tap(/^Commencer$/);
    await k.see(/Samuel t'invite sur Élan/, { timeout: 20000 });
  });
});

J("E26", "élève", "iPhone : Nadia copie son suivi AVANT « C'est parti » ; dans l'app de l'icône, l'inscription reprend au même écran, réponses gardées, puis « C'est parti »", { only: "iphone" }, async t => {
  let inv = { link: "", cid: "" }, code = "";
  await t.step("le coach invite Nadia", async () => {
    await t.enterCoach();
    inv = await makeInvite(t, "Nadia");
  });
  const s = await t.spawn("Safari : ");
  t.current = s;
  await s.step("Safari : sur « Bienvenue, Nadia ! », « Garde Élan sous la main » › « Copier mon suivi »", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Nadia", yesAt: 3, zones: ["Genou"], before: async x => {
      await x.tap(/Garde Élan sous la main/);
      const sh = await x.sheetOpen(/Garde Élan sous la main/);
      await x.tap(/^Copier mon suivi$/, sh, { timeout: 15000 });
      await x.see(/Suivi copié/);
      code = await x.page.evaluate(() => navigator.clipboard.readText());
      await x.page.keyboard.press("Escape");
      await x.sheetClosed();
    } });
    ok(/^ELAN1-SUIVI0?\./.test(code), "rien de copié");
  });
  const h = await t.spawn("icône : ");
  t.current = h;
  await h.step("l'app de l'icône : le suivi collé reprend l'inscription au dernier écran, réponses santé gardées", async () => {
    await asHomeScreenApp(h);
    await h.open("#/");
    const sh = await pasteSuivi(h, code);
    await h.see(/Le suivi de Nadia, avec Léa/);
    await h.tap(/^Ouvrir mon suivi$/, sh);
    await h.see(/Bienvenue, Nadia\s*!/, { timeout: 20000 });
    await h.see(/On reprend où tu en étais/);
    await h.shot("1-icone-reprise");
    await h.tap(/^C'est parti$/);
    await h.page.waitForFunction(() => /^#\/eleve\/?$/.test(location.hash), null, { timeout: 10000 }).catch(() => { throw new Check("« C'est parti » ne mène pas à l'app élève"); });
    await h.see(/Bon(?:jour|soir) Nadia/);
    const v = await h.saved("demo", w => { const c = w.clients.find(x => x.id === w.me.clientId); return c ? { joined: !!(c.invite && c.invite.joinedAt), yes: !!(c.health && c.health.answers && c.health.answers.os_articulations === true), zones: c.health && Array.isArray(c.health.zones) ? c.health.zones.map(z => z && z.zone) : [] } : null; });
    ok(!!v && v.joined, `inscription non rangée : ${JSON.stringify(v)}`);
    ok(!!v && v.yes && v.zones.includes("genou"), `les réponses de Safari (« oui » aux articulations, genou) se sont perdues : ${JSON.stringify(v)}`);
  });
});

/* ============================== Parcours : solo ============================== */

/** Accueil solo, question à choix unique : le choix avance tout seul (0,24 s) ; « Continuer » touché ensuite tomberait parfois sur la question
 * d'après, encore sans réponse. @param {any} t @param {RegExp} choice @param {RegExp} next la question suivante */
const soloPick = async (t, choice, next) => { await t.tap(choice); await t.see(next); };

/** Démarrer seul : questionnaire jusqu'à « Ton programme » (proposition `pick`, 0 = la plus adaptée), couleur, accueil. */
async function soloStart(t, o = {}) {
  const first = o.first || "Marc";
  await t.open("#/");
  await t.tap(/^(Sans coach|Mon entraînement)$/);
  await t.see(/Comment t'appelles-tu/);
  await t.fill(/^Ton prénom/, first);
  await t.tap(/^Continuer$/);
  await t.see(/Quel est ton objectif/);
  await soloPick(t, new RegExp(`^${o.goal || "Force"}`), /Où en es-tu/);
  await soloPick(t, o.level || /^Je m'entraîne régulièrement/, /Combien de séances par semaine/);
  await soloPick(t, new RegExp(`^${o.days || 3} séances`), /Avec quel matériel/);
  await t.tap(new RegExp(`^${o.kit || "Salle de sport"}`));
  await t.tap(/^Continuer$/);
  await t.see(/Ta santé, en 7 questions/);
  for (const g of await t.page.locator(".sc-hq").all()) await g.getByRole("button", { name: "Non", exact: true }).click();
  await t.tap(/^Continuer$/);
  await t.see(/Ton programme/);
  const props = t.page.locator("button.sc-prop");
  const n = await props.count();
  ok(n >= 1, "aucun programme proposé");
  const pick = Math.min(o.pick || 0, n - 1);
  const name = (await textOf(props.nth(pick).locator(".sc-prop-t").first())).trim() || (await textOf(props.nth(pick))).split("\n").find(x => x && !/Le plus adapté/.test(x)) || "";
  await props.nth(pick).click();
  await t.tap(/^Choisir ce programme$/);
  await t.see(/Ta couleur/);
  if (o.color) await t.page.getByRole("radio", { name: o.color }).click();
  await t.tap(/^C'est parti$/);
  await t.page.waitForFunction(() => /^#\/solo\/?$/.test(location.hash), null, { timeout: 10000 });
  await t.see(new RegExp(`Bon(?:jour|soir) ${first}`));
  return name.trim();
}

J("S01", "solo", "Démarrer seul : questionnaire, programme proposé (choix du 2ᵉ), couleur, accueil ; tout reste après rechargement", { key: true }, async t => {
  let prog = "";
  let accent = "";
  await t.step("questionnaire : prénom, objectif Force, régulier, 3 séances, salle, santé", async () => {
    prog = await soloStart(t, { first: "Marc", pick: 1, color: "Émeraude" });
    ok(prog, "nom du programme choisi illisible");
    accent = await t.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim().toLowerCase());
  });
  await t.step("accueil : la première séance du programme choisi", async () => {
    await t.see(/Ta première séance|Ta séance/i);
    const p = await t.world(w => { const c = w.clients[0]; const pr = w.programs.find(x => x.id === c.programId); return pr && pr.name; });
    ok(p === prog, `programme enregistré « ${p} » au lieu de « ${prog} »`);
  });
  await t.step("enregistré : rechargement → même prénom, programme et couleur", async () => {
    await t.reload("solo");
    await t.see(/Bon(?:jour|soir) Marc/);
    const a = await t.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim().toLowerCase());
    ok(a === accent, `couleur après rechargement : ${a} (avant : ${accent})`);
    const v = await t.saved("solo", w => ({ first: w.clients[0].firstName, prog: (w.programs.find(x => x.id === w.clients[0].programId) || {}).name, coach: !!w.coach }));
    ok(v.first === "Marc" && v.prog === prog && !v.coach, `monde solo : ${JSON.stringify(v)}`);
  });
  await t.step("accueil de l'app : « Reprendre mon entraînement »", async () => {
    await t.open("#/");
    await t.see(/Reprendre mon entraînement/);
    await t.tap(/Reprendre mon entraînement/);
    await t.see(/Bon(?:jour|soir) Marc/);
  });
  await t.step("rouvrir l'app depuis son icône (#/) : Marc retombe dans son entraînement, sans passer par la vitrine", async () => {
    await t.go("#/");
    await t.reload("solo");
    await t.see(/Bon(?:jour|soir) Marc/, { msg: "à la réouverture, l'utilisateur solo n'arrive pas dans son app" });
    const hash = await t.page.evaluate(() => location.hash);
    ok(/^#\/solo/.test(hash), `adresse après réouverture : ${hash}`);
  });
});

J("S02", "solo", "Choisir un autre programme dans Moi : confirmation, annuler, rechoisir", {}, async t => {
  let first = "";
  await t.step("démarrer seul (programme le plus adapté)", async () => { first = await soloStart(t, { first: "Inès" }); });
  await t.step("Moi → « Mon programme » : la liste, le programme en cours marqué", async () => {
    await t.tap(/^Moi$/);
    await t.tap(/^Mon programme/);
    const s = await t.sheetOpen(/^Mon programme$/);
    ok(/En cours/.test(await textOf(s)), "le programme en cours n'est pas marqué");
  });
  let to = "";
  await t.step("choisir « Haut / Bas » → « Passer à « Haut / Bas » ? » → « Changer de programme »", async () => {
    const s = t.sheet();
    const b = s.locator("button.sc-prop").filter({ hasText: "Haut / Bas" }).first();
    await b.click();
    to = "Haut / Bas";
    const c = await t.sheetOpen(/Passer à « Haut \/ Bas »/);
    await t.tap(/^Changer de programme$/, c);
    await t.toast(/Nouveau programme : Haut \/ Bas/);
  });
  await t.step("« Annuler » : retour au programme d'avant", async () => {
    await t.undoToast(/Nouveau programme/);
    const p = await t.world(w => (w.programs.find(x => x.id === w.clients[0].programId) || {}).name);
    ok(p === first, `programme après « Annuler » : ${p} (attendu ${first})`);
  });
  await t.step("rechoisi, enregistré après rechargement", async () => {
    await t.tap(/^Mon programme/);
    await t.sheetOpen(/^Mon programme$/);
    await t.sheet().locator("button.sc-prop").filter({ hasText: to }).first().click();
    await t.tap(/^Changer de programme$/, await t.sheetOpen(/Passer à/));
    await t.toast(/Nouveau programme/);
    await t.reload("solo");
    await t.see(/Haut \/ Bas/);
    const p = await t.saved("solo", w => (w.programs.find(x => x.id === w.clients[0].programId) || {}).name);
    ok(p === to, `programme enregistré : ${p}`);
  });
});

J("S03", "solo", "Solo : faire une séance complète, la retrouver dans Séances et Progrès", {}, async t => {
  await t.step("démarrer seul (poids du corps, débutant)", async () => {
    await soloStart(t, { first: "Paul", goal: "Remise en forme", level: /^Je débute/, kit: "Poids du corps" });
  });
  await t.step("séance : « Commencer » → « C'est parti » → toutes les étapes", async () => {
    await startToday(t);
    await runAllSteps(t);
    await t.see(/ : fait\b/);
  });
  await t.step("fin : effort en mots, note pour soi, « Enregistrer la séance »", async () => {
    await t.tap(/^Terminer la séance$/, ".sa-dock");
    await t.see(/Une note pour toi/);
    const rpe = t.page.getByRole("group", { name: "Effort ressenti" }).getByRole("button").nth(1);
    await rpe.click();
    await t.fill(/^Note de séance/, "Première séance seul, tranquille.");
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/);
    await t.see(/Bien joué, Paul/);
  });
  await t.step("enregistré : « Séance faite » après rechargement, dans l'historique", async () => {
    await t.tap(/^Retour à Aujourd'hui$/);
    await t.reload("solo");
    await t.see(/Séance faite/);
    const d = await t.saved("solo", TODAY_LOGS);
    ok(d.logs.some(l => l.status === "faite" && l.sets > 0 && /tranquille/.test(l.note || "")), `séance enregistrée : ${JSON.stringify(d.logs)}`);
    await t.tap(/^Séances$/);
    await t.see(/Historique\s+1 séance/);
    await t.tap(/^Progrès$/);
    await t.notSee(/Aucune séance/);
  });
});

J("S04", "solo", "Solo : exporter ses données, créer une sauvegarde, tout effacer, restaurer : tout revient", {}, async t => {
  let backup = "";
  await t.step("démarrer seul, noter une pesée", async () => {
    await soloStart(t, { first: "Nora" });
    await noteWeight(t, "58,4");
    await t.see(/Mon poids\s+58,4 kg/);
  });
  await t.step("Moi → « Mes données » → « Exporter mes données » : document lisible ; « vers une autre app » : fichier JSON", async () => {
    await t.tap(/^Moi$/);
    await openMoi(t, "donnees");
    const [doc] = await Promise.all([t.page.waitForEvent("download", { timeout: 10000 }), t.tap(/^Exporter mes données/)]);
    ok(/^mon-suivi-.+\.html$/.test(doc.suggestedFilename()), `nom : ${doc.suggestedFilename()}`);
    const page = readFileSync(await doc.path(), "utf8");
    ok(/Mon suivi — Nora/.test(page) && /58,4 kg/.test(page), "le document ne contient pas le profil et la pesée");
    const [dl] = await Promise.all([t.page.waitForEvent("download", { timeout: 10000 }), t.tap(/^Exporter vers une autre app/)]);
    ok(/^mes-donnees-.+\.json$/.test(dl.suggestedFilename()), `nom : ${dl.suggestedFilename()}`);
    const raw = readFileSync(await dl.path(), "utf8");
    ok(/Nora/.test(raw) && /58\.4/.test(raw), "l'export ne contient pas le profil et la pesée");
    const odd = raw.match(/58\.4\d{6,}/);
    if (odd) t.note(`Export « Mes données » : la pesée de 58,4 kg y figure « ${odd[0]} » (arrondi flottant).`);
  });
  await t.step("« Créer une sauvegarde » : fichier de sauvegarde", async () => {
    const [dl] = await Promise.all([t.page.waitForEvent("download", { timeout: 10000 }), t.tap(/^Créer une sauvegarde/)]);
    ok(/^sauvegarde-.+\.json$/.test(dl.suggestedFilename()), `nom : ${dl.suggestedFilename()}`);
    backup = join(OUT, `S04-${t.ctxName}-sauvegarde.json`);
    await dl.saveAs(backup);
    await t.toast(/Sauvegarde enregistrée/);
  });
  await t.step("« Effacer mes données » → « Tout effacer » : retour à l'accueil", async () => {
    await t.tap(/^Effacer mes données/);
    const s = await t.sheetOpen(/Effacer toutes tes données/);
    await t.tap(/^Tout effacer$/, s);
    await t.page.waitForFunction(() => location.hash === "#/" || location.hash === "", null, { timeout: 8000 });
    await t.settle();
    await t.see(/Je m'entraîne sans coach/);
  });
  await t.step("restaurer la sauvegarde (nouveau départ → Moi → « Restaurer une sauvegarde »)", async () => {
    await soloStart(t, { first: "Temp" });
    await t.tap(/^Moi$/);
    await openMoi(t, "donnees");
    const [fc] = await Promise.all([t.page.waitForEvent("filechooser", { timeout: 8000 }), t.tap(/^Restaurer une sauvegarde/)]);
    await fc.setFiles(backup);
    const c = await t.sheetOpen(/Restaurer cette sauvegarde/);
    await t.tap(/^Restaurer$/, c);
    await t.toast(/Sauvegarde restaurée/);
  });
  await t.step("tout est revenu : Nora, sa pesée ; enregistré après rechargement", async () => {
    await t.reload("solo");
    await t.go("#/solo");
    await t.see(/Bon(?:jour|soir) Nora/);
    await t.see(/58,4 kg/);
    const v = await t.saved("solo", w => ({ first: w.clients[0].firstName }));
    ok(v.first === "Nora", `monde restauré : ${JSON.stringify(v)}`);
  });
});

J("S05", "solo", "Solo : recharger en pleine séance reprend au même endroit ; quitter puis « Reprendre mon entraînement »", {}, async t => {
  await t.step("démarrer seul, commencer la séance, noter deux séries", async () => {
    await soloStart(t, { first: "Hugo" });
    await startToday(t);
    await runAllSteps(t, { sets: 2 });
    const c = await runCount(t);
    ok(c.done === 2, `séries notées : ${c.done} (attendu 2)`);
  });
  let before;
  await t.step("rechargement en pleine séance : même étape, mêmes séries", async () => {
    before = await runCount(t);
    const at = () => textOf(t.page.locator(".sa-ex-name, .sa-step h2").first());
    const where = await at();
    await t.reload("solo");
    await t.page.locator(".sa-head").waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("la séance en cours n'est pas reprise après rechargement"); });
    const after = await runCount(t);
    ok(after.done === before.done, `séries après rechargement : ${after.done} (avant : ${before.done})`);
    const where2 = await at();
    ok(where2 === where, `étape après rechargement : « ${where2} » (avant : « ${where} »)`);
  });
  await t.step("« Quitter » : séance gardée ; accueil de l'app → « Reprendre mon entraînement » → la séance", async () => {
    await t.tap(/^Quitter$/);
    await t.see(/Reprendre ta séance/);
    await t.open("#/");
    await t.tap(/Reprendre mon entraînement/);
    await t.see(/Bon(?:jour|soir) Hugo/);
    await t.tap(/^Reprendre|^Continuer|^Commencer/);
    await t.page.locator(".sa-head").waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("la séance en cours ne se rouvre pas depuis l'accueil"); });
    const c = await runCount(t);
    ok(c.done === before.done, `séries : ${c.done} (avant : ${before.done})`);
  });
});

/* ============================== Parcours : restes côté élève (eleve-fin) ============================== */

/** Ce qui affirme que le coach a reçu (EQ-15) : jamais sur le téléphone d'un élève invité. */
const SAID_SENT = /est au courant|Alerte envoyée|[Ee]nvoyée? à |verra pourquoi|verra que|voit ta séance|partie chez|le verra/;

/** Id d'une séance du programme de l'élève courant qui n'est pas celle du jour (page donnée). */
async function otherSessionId(t) {
  return t.page.evaluate(async b => {
    const E = await import(`${b}src/engine/index.js`);
    const { store } = await import(`${b}src/lib/store.js`);
    const w = store.get();
    const p = E.programFor(w, w.me.clientId);
    const plan = E.todayFor(w, w.me.clientId, Date.now());
    const cur = plan && plan.log ? plan.log.sessionId : plan ? plan.sessionId : "";
    const other = p && p.sessions.find(x => x && x.id !== cur);
    return other ? other.id : "";
  }, t.base);
}

J("S06", "solo", "Julie continue sans Léa : « Mon profil » montre la cible que Léa avait fixée, elle la recalcule, change d'objectif et passe en Essentiel ; tout reste après rechargement, un « Annuler » rend tout (VE-15)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  const P = t.page;
  await t.step("cible de 1 400 kcal fixée par Léa ; Julie arrête son suivi et continue seule", async () => {
    await P.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      S.update("Cible de Léa", w => E.updateClient(w, { clientId: "julie", patch: { nutrition: "calories", targets: { kcal: 1400, protein: 100 } } }, Date.now()));
    })()`);
    await t.tap(/^Moi$/);
    await openMoi(t, "suivi");
    await t.tap(/Arrêter mon suivi avec Léa/);
    const s = await t.sheetOpen(/Arrêter/);
    await s.getByRole("button", { name: /^(?:Arrêter|Continuer)/ }).last().click();
    await P.waitForFunction(() => location.hash.startsWith("#/solo"), null, { timeout: 12000 }).catch(() => { throw new Check("l'espace solo ne s'ouvre pas"); });
    await t.settle();
  });
  await t.step("Moi › Mon profil : la cible gardée se voit, « La recalculer » dit la nouvelle", async () => {
    await t.tap(/^Moi$/);
    await t.tap(/^Mon profil/);
    const s = await t.sheetOpen(/^Mon profil$/);
    await t.see(/Ta cible reste : 1 [\d]{3} kcal par jour/);
    await s.getByRole("button", { name: "La recalculer", exact: true }).click();
    await t.see(/Ta cible : [12] \d{3} kcal par jour, en moyenne sur la semaine\. Calculée d'après ton poids/);
    await s.getByRole("button", { name: "Force", exact: true }).click();
    await s.getByRole("button", { name: "Essentiel", exact: true }).click();
    await t.shot("mon-profil");
    await t.tap(/^Enregistrer$/, s);
    await t.toast(/^Profil enregistré\./);
    await t.sheetClosed();
    await t.tap(/^Mon profil/);
    const s2 = await t.sheetOpen(/^Mon profil$/);
    for (const x of ["Force", "Essentiel", "Calories"]) ok(await s2.getByRole("button", { name: x, exact: true }).getAttribute("aria-pressed") === "true", `profil rouvert : « ${x} » n'est pas choisi`);
    await t.tap(/^Fermer$/, s2);
    await t.sheetClosed();
  });
  await t.step("enregistré : après rechargement, plus de cible du coach", async () => {
    await t.reload("solo");
    const me = await t.world(w => { const c = w.clients[0]; return { level: c.level, goal: c.goal.type, targets: c.targets || null }; });
    ok(me.level === "essentiel" && me.goal === "force" && !me.targets, `profil enregistré : ${JSON.stringify(me)}`);
  });
  await t.step("encore un changement, puis « Annuler » : tout revient", async () => {
    await t.tap(/^Moi$/);
    await t.tap(/^Mon profil/);
    const s = await t.sheetOpen(/^Mon profil$/);
    await s.getByRole("button", { name: "Rien", exact: true }).click();
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    const meals = () => t.world(w => w.clients[0].nutrition);
    ok(await meals() === "aucune", `suivi des repas : ${await meals()}`);
    await t.undoToast(/^Profil enregistré\./);
    ok(await meals() === "calories", `après « Annuler », suivi des repas : ${await meals()}`);
    await t.tap(/^Mon profil/);
    ok(await (await t.sheetOpen(/^Mon profil$/)).getByRole("button", { name: "Calories", exact: true }).getAttribute("aria-pressed") === "true", "« Annuler » ne rend pas le suivi en calories");
  });
});

J("E45", "élève", "Élève invitée par lien (rien ne part chez le coach) : douleur 5/10 avec une note, séance arrêtée, puis malaise ; jamais « est au courant », « envoyé », « Alerte envoyée » ; dans la démo partagée, les phrases vraies restent", {}, async t => {
  let inv;
  await t.step("le coach Samuel invite Inès", async () => {
    await t.enterCoach("Samuel");
    inv = await makeInvite(t, "Inès");
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.step("Inès rejoint par le lien ; avant la séance, pas de « Samuel voit ta séance »", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Samuel", first: "Inès" });
    await openPreview(s);
    await s.see(/Samuel ne reçoit pas ce que tu notes sur ce téléphone/);
    await s.notSee(SAID_SENT, "l'aperçu de la séance dit que Samuel reçoit");
    await startToday(s);
    await warmDone(s);
    await nextExercise(s);
    for (let i = 0; i < 2; i++) { await s.page.locator(".sa-dock .sa-do").first().click(); await s.page.waitForTimeout(80); }
  });
  await s.step("« J'ai mal » : « Facultatif, gardé avec ta douleur » ; genou 5/10 et une note → « C'est noté » sans « Samuel est au courant »", async () => {
    await s.tap(/^J'ai mal$/);
    const k = await s.sheetOpen(/^J'ai mal$/);
    const before = await textOf(k);
    ok(/Facultatif, gardé avec ta douleur/.test(before), `sous « Un mot ? » : ${before.slice(-300)}`);
    ok(!SAID_SENT.test(before), `« J'ai mal » dit que Samuel reçoit : ${before.slice(-300)}`);
    await s.chip("Genou", k);
    await s.tap(/^5 sur 10/, k);
    await s.fill(/^Note sur la douleur/, "Ça tire derrière le genou en descendant", k);
    await s.tap(/^Signaler$/, k);
    const r = await s.sheetOpen(/^C'est noté$/);
    const txt = await textOf(r);
    ok(/Ta séance s'adapte/.test(txt), `résultat : ${txt.slice(0, 200)}`);
    ok(!SAID_SENT.test(txt), `« C'est noté » dit que Samuel reçoit : ${txt}`);
    ok((txt.match(/ne reçoit pas ce que tu notes/g) || []).length === 1, `« Préviens Samuel toi-même » absent ou répété : ${txt}`);
    await s.shot("douleur-invitee");
    await s.tap(/^Continuer la séance$/, r);
    await s.sheetClosed();
    const p = await s.saved("demo", w => { const d = w.days[w.me.clientId]; const k = Object.keys(d).sort().pop(); return d[k].readiness && d[k].readiness.pain; });
    ok(p && p.zone === "genou" && p.score === 5 && /genou en descendant/.test(p.note || ""), `douleur gardée avec sa note : ${JSON.stringify(p)}`);
  });
  await s.step("« Arrêter là » : raison et mot « gardés », une seule ligne « Préviens Samuel » ; toast sans « Samuel verra »", async () => {
    await moreRun(s, /^Plan de la séance/);
    const pl = await s.sheetOpen(/^Plan de la séance$/);
    await s.tap(/^Arrêter là$/, pl);
    const k = await s.sheetOpen(/^Arrêter là \?$/);
    const txt = await textOf(k);
    ok(/Facultatif, gardé avec ta séance/.test(txt) && /Facultatif, gardé sur ce téléphone/.test(txt), `« Arrêter là » : ${txt}`);
    ok(!SAID_SENT.test(txt), `« Arrêter là » dit que Samuel reçoit : ${txt}`);
    ok((txt.match(/ne reçoit pas ce que tu notes/g) || []).length === 1, `« Préviens Samuel toi-même » absent ou répété : ${txt}`);
    await s.chip("C'était trop dur", k);
    await s.fill(/^Un mot sur ta séance/, "Trop de répétitions pour moi aujourd'hui", k);
    await s.tap(/^Arrêter là$/, k);
    const toast = await s.toast(/Séance arrêtée/);
    const said = await textOf(toast);
    ok(!/verra/.test(said), `toast : ${said}`);
    await s.page.waitForFunction(() => /^#\/eleve\/?$/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("pas de retour à Aujourd'hui après l'arrêt"); });
    await s.see(/Séance arrêtée en route/);
    await s.notSee(SAID_SENT, "Aujourd'hui dit que Samuel reçoit");
    const recap = await textOf(s.page.locator(".sa-recap").first());
    ok(/\d+ min/.test(recap) && /\d+\s*séries/.test(recap) && !/\b0\b/.test(recap), `carte du jour (jamais de chiffre vide) : ${recap}`);
  });
  await s.step("deuxième séance : « Deuxième séance aujourd'hui ? » sans « Samuel le verra »", async () => {
    const sid = await otherSessionId(s);
    ok(sid, "pas d'autre séance dans le programme d'Inès");
    await s.go(`#/eleve/seance/${encodeURIComponent(sid)}`);
    await s.see(/Séance choisie/);
    await s.tap(/^Commencer$/);
    const c = s.sheet();
    await c.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de question avant une deuxième séance"); });
    const q = await textOf(c);
    ok(/Deuxième séance aujourd'hui/.test(q) && !/le verra/.test(q), `question : ${q}`);
    await s.tap(/^C'est parti$/, c);
    await s.page.locator(".sa-head").waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("la deuxième séance ne démarre pas"); });
  });
  await s.step("malaise (bouton rouge) : « Séance arrêtée », « cette alerte ne part pas de ce téléphone », jamais « Alerte envoyée »", async () => {
    await s.tap(/^J'ai mal$/);
    const k = await s.sheetOpen(/^J'ai mal$/);
    await s.tap(/^Urgence\s*:\s*malaise, douleur dans la poitrine/, k);
    const stop = s.page.locator(".stop[role=alertdialog]");
    await stop.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas d'écran d'arrêt après le bouton rouge"); });
    await s.tap(/^J'ai compris$/, stop);
    await stop.waitFor({ state: "detached", timeout: 4000 }).catch(() => { throw new Check("l'écran d'arrêt ne se ferme pas"); });
    await s.see(/Séance arrêtée/);
    await s.see(/cette alerte ne part pas de ce téléphone\. Préviens Samuel toi-même/);
    await s.notSee(SAID_SENT, "l'écran de séance dit que l'alerte est partie");
    const a = await tellSheet(s, /^Prévenir Samuel$/, "Samuel");
    ok(a.msg === "Bonjour Samuel, c'est Inès. J'ai eu un signe qui m'inquiète. Peux-tu m'appeler ?", `message : « ${a.msg} »`);
    await a.close();
    await s.tap(/^Retour à Aujourd'hui$/);
    await s.see(/cette alerte ne part pas de ce téléphone/);
    await s.notSee(SAID_SENT, "Aujourd'hui dit que l'alerte est partie");
    await s.tap(/^Un malaise$/); // l'élève dit lequel : le message suit
    const b = await tellSheet(s, /^Prévenir Samuel$/, "Samuel");
    ok(/J'ai eu un malaise\. Peux-tu m'appeler \?/.test(b.msg) && /J'ai eu un malaise/.test(b.sms), `message : « ${b.msg} »`);
    await b.close();
    await s.shot("alerte-invitee");
  });
  t.current = t;
  await t.step("démo partagée (Julie et Samuel sur le même appareil) : rien ne dit que Samuel ne reçoit pas, « Samuel est au courant »", async () => {
    await t.open("#/eleve");
    await t.see(/Aujourd'hui/);
    await openPreview(t);
    await t.notSee(/ne reçoit pas ce que tu notes/, "l'aperçu dit que Samuel ne reçoit rien, alors qu'il reçoit ici");
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
    await t.tap(/^J'ai mal$/);
    const k = await t.sheetOpen(/^J'ai mal$/);
    ok(/Facultatif, envoyé à Samuel/.test(await textOf(k)), "« J'ai mal » ne dit plus que la note part chez Samuel");
    await t.chip("Genou", k);
    await t.tap(/^5 sur 10/, k);
    await t.tap(/^Signaler$/, k);
    const r = await t.sheetOpen(/^C'est noté$/);
    const txt = await textOf(r);
    ok(/Samuel est au courant/.test(txt) && !/ne reçoit pas/.test(txt), `démo partagée : ${txt}`);
  });
});

J("E46", "élève", "Séance restée ouverte le soir : « Commencée à 18 h », pas « depuis 4 h 30 » ; « Terminer (j'ai fini) » depuis Aujourd'hui ; durée au temps actif sur la carte du jour et chez le coach", {}, async t => {
  await t.page.clock.install({ time: new Date("2026-12-21T18:00:00+01:00") });
  await t.enterStudent();
  await t.step("18 h : deux séries notées, puis « Quitter » (séance gardée) : « En cours · depuis … min »", async () => {
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
    for (let i = 0; i < 2; i++) { await t.page.locator(".sa-dock .sa-do").first().click(); await t.page.waitForTimeout(80); }
    await t.tap(/^Quitter$/);
    await t.see(/Reprendre ta séance/);
    await t.see(/En cours · depuis \d+ min/i);
    await t.notSee(/Terminer \(j'ai fini\)/, "« Terminer » proposé sur Aujourd'hui pour une séance en cours depuis quelques minutes");
  });
  await t.step("22 h 30 (horloge avancée) : « Commencée à 18 h », « Ta séance n'est pas terminée », aucune durée absurde", async () => {
    await t.idle();
    await t.page.clock.setSystemTime(new Date("2026-12-21T22:30:00+01:00"));
    await t.page.reload();
    await t.settle();
    await t.see(/Commencée à 18 h 0\d/i, { msg: "l'heure de début de la séance restée ouverte n'est pas dite" });
    await t.see(/Ta séance n'est pas terminée/);
    await t.notSee(/depuis \d+ h/i, "durée absurde « depuis 4 h … » sur Aujourd'hui");
    await t.shot("restee-ouverte");
  });
  await t.step("« Terminer (j'ai fini) » : la séance s'ouvre sur « Terminer la séance ? », puis la fin au temps actif", async () => {
    await t.tap(/^Terminer \(j'ai fini\)$/);
    const c = t.sheet();
    await c.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("« Terminer (j'ai fini) » n'ouvre pas « Terminer la séance ? »"); });
    ok(/Terminer la séance \?/.test(await textOf(c)), `boîte : ${await textOf(c)}`);
    await t.tap(/^Terminer$/, c);
    await t.see(/Comment c'était, dans l'ensemble/);
    const dur = await textOf(t.page.locator(".sa-finish .kpis .card").first());
    ok(/\d+ min/.test(dur) && !/\d+ h/.test(dur), `durée de fin de séance : ${dur}`);
    ok(!/geste=/.test(await t.page.evaluate(() => location.hash)), "le geste reste dans l'adresse (un rechargement le referait)");
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/);
    await t.tap(/^Retour à Aujourd'hui$/);
  });
  await t.step("Aujourd'hui : « Séance faite », durée en minutes (pas 4 h 30)", async () => {
    await t.see(/Séance faite/);
    const r = await textOf(t.page.locator(".sa-recap").first());
    ok(/\d+ min/.test(r) && !/\d+ h/.test(r), `carte du jour : ${r}`);
  });
  await t.step("le coach : « Séance faite », la même durée au temps actif", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.ficheTab("Suivi");
    const done = t.page.locator(".ca-done").first();
    await done.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de « Séance faite » chez le coach"); });
    const said = await textOf(done.locator(".subline").first());
    ok(/\d+ min/.test(said) && !/\d+ h/.test(said), `durée chez le coach : ${said}`);
  });
});

J("E47", "élève", "Essentiel (ED-26, NE-07) : « exercice 1 sur 5 » (la mobilité à part) et non « série 3 sur 9 », ce qui reste en exercices, et les séances dites en clair (ce qu'elles travaillent, leur durée)", {}, async t => {
  await t.page.clock.install({ time: at8(appDay()) });
  await t.enterStudent("Sophie");
  await t.step("Sophie (Essentiel), jour de repos : la prochaine séance dit ce qu'elle travaille et sa durée", async () => {
    await t.see(/Repos aujourd'hui/);
    await t.see(/Séance 2 \(équilibre et marche · 35 min\)/, { msg: "la prochaine séance n'est dite que par son nom" });
    await t.shot("essentiel-repos");
  });
  await t.step("Martine (Essentiel) : avant la séance, ce qu'elle travaille sous son nom", async () => {
    await t.pickStudent("Martine");
    await t.see(/Bon(?:jour|soir) Martine/);
    await openPreview(t);
    const f = await textOf(t.page.locator(".sa-pre-focus").first());
    ok(/Équilibre et marche/.test(f), `ce que travaille la séance : « ${f} »`);
    await startToday(t);
  });
  await t.step("échauffement puis deux séries, « Quitter » : la carte du jour compte en exercices", async () => {
    await runAllSteps(t, { sets: 2 });
    const head = await textOf(t.page.locator(".sa-head-sub").first());
    ok(/exercice \d+ sur 5/.test(head) && !/séries?/.test(head), `en-tête de séance : « ${head} »`);
    await t.tap(/^Quitter$/);
    await t.see(/Reprendre ta séance/);
    const hero = await textOf(t.page.locator(".sa-hero").first());
    ok(/Séance 2 · exercice \d sur 5/.test(hero), `carte du jour : « ${hero} »`);
    ok(!/série \d+ sur/.test(hero), `séries sur la carte du jour en Essentiel : « ${hero} »`);
    ok(await t.page.getByRole("progressbar", { name: "Exercices faits" }).count() > 0, "barre de la carte du jour en séries");
    await t.shot("essentiel-en-cours");
  });
  await t.step("« Terminer (j'ai fini) » : ce qui reste se compte en exercices ; la fin ne dit pas « 4 / 13 séries »", async () => {
    await t.tap(/^Reprendre$/);
    await t.page.locator(".sa-head").waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("« Reprendre » ne rouvre pas la séance"); });
    await moreRun(t, /^Plan de la séance/);
    const s = await t.sheetOpen(/^Plan de la séance$/);
    await t.tap(/^Terminer \(j'ai fini\)$/, s);
    const c = await t.sheetOpen(/Terminer la séance \?/);
    const txt = await textOf(c);
    ok(/Il reste \d+ exercices? à finir/.test(txt) && !/séries? prévues?/.test(txt), `boîte « Terminer » : « ${txt} »`);
    await t.tap(/^Terminer$/, c);
    await t.see(/Comment c'était, dans l'ensemble/);
    const kpis = t.page.locator(".sa-finish .kpis .card");
    const series = await textOf(kpis.nth(1));
    ok(/Séries/.test(series) && !/\//.test(series), `tuile Séries : « ${series} »`);
    ok(/Exercices/.test(await textOf(kpis.nth(2))), "tuile Exercices absente");
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/);
  });
  await t.step("félicitations puis Aujourd'hui : « Séance 1 (mobilité et renforcement léger · 45 min) »", async () => {
    const card = await textOf(t.page.locator(".sa-congrats-next").first());
    ok(/Séance 1/.test(card) && /Mobilité et renforcement léger · 45 min/.test(card), `prochaine séance : « ${card} »`);
    await t.tap(/^Retour à Aujourd'hui$/);
    await t.see(/Séance faite/);
    await t.see(/Prochaine séance .+\s:\sSéance 1 \(mobilité et renforcement léger · 45 min\)\./, { msg: "la prochaine séance n'est dite que par son nom" });
    await t.shot("essentiel-faite");
  });
  await t.step("Julie (Complet) : rien ne change, toujours les séries", async () => {
    await t.pickStudent("Julie");
    await openPreview(t);
    ok(!(await t.page.locator(".sa-pre-focus").count()), "ligne « ce qu'elle travaille » ajoutée hors Essentiel");
  });
});

J("E48", "élève", "Essentiel : une charge tapée trop haute est ramenée au plafond et c'est dit ; les séries notées se lisent en mots (« 8 répétitions à 20 kg »)", {}, async t => {
  await t.page.clock.install({ time: at8(appDay()) });
  await t.enterStudent("Martine");
  await t.step("séance : l'échauffement, puis le circuit", async () => {
    await startToday(t);
    await warmDone(t);
    await t.see(/Tour 1 sur 2/);
  });
  await t.step("« 1200 » kg : ramené à 500 kg, et c'est dit sous le champ (annoncé)", async () => {
    await t.tap(/^Modifier$/, t.page.locator(".sa-entry").first());
    const kg = t.page.getByRole("textbox", { name: "Poids (kg)" }).first();
    await kg.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de champ « Poids » après « Modifier »"); });
    await kg.fill("1200");
    await kg.press("Enter");
    const note = t.page.getByRole("status").filter({ hasText: /Ramené à 500/ }).first();
    await note.waitFor({ state: "visible", timeout: 4000 }).catch(() => { throw new Check("charge ramenée au plafond en silence"); });
    ok(/Ramené à 500\skg\s:\sc'est le maximum ici\./.test(await textOf(note)), `ligne d'aide : « ${await textOf(note)} »`);
    ok((await plain(kg.inputValue())) === "500", `valeur du champ : ${await plain(kg.inputValue())}`);
    await t.shot("plafond-dit");
    await kg.fill("20");
    await kg.press("Enter");
    await t.notSee(/Ramené à/, "la ligne « Ramené à » reste après une saisie correcte");
  });
  await t.step("série validée : « Fait : 8 répétitions à 20 kg », la rangée notée aussi, sans « × »", async () => {
    await t.page.locator(".sa-dock .sa-do").first().click();
    await t.see(/Fait\s:\s\d+ répétitions? à 20\skg/, { msg: "la série notée n'est pas dite en mots" });
    await t.tap(/^Voir les séries notées \(1\)$/);
    const row = await textOf(t.page.locator(".sa-set.done").first());
    ok(/T1 · Montée sur banc/.test(row) && /\d+ répétitions? à 20\skg/.test(row) && !/×/.test(row), `rangée notée : « ${row} »`);
    await t.page.locator(".sa-set.done").first().scrollIntoViewIfNeeded();
    await t.shot("serie-en-mots");
  });
  await t.step("Sophie (Essentiel), au poids du corps : « Série 1 sur 2 », « 10 répétitions », puis notée, sans « × »", async () => {
    await t.pickStudent("Sophie");
    const sid = await otherSessionId(t);
    ok(sid, "pas d'autre séance dans le programme de Sophie");
    await t.go(`#/eleve/seance/${sid}`);
    await t.see(/Séance choisie/);
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
    const todo = await textOf(t.page.locator(".sa-step").first());
    ok(/Série 1 sur \d/.test(todo) && /\d+ répétitions/.test(todo) && !/×/.test(todo), `série à faire : « ${todo} »`);
    await t.page.locator(".sa-dock .sa-do").first().click();
    await t.see(/Série 2 sur \d/); // la série faite se lit dessous, sans rien toucher (dans un circuit : « Voir les séries notées »)
    const done = t.page.locator(".sa-set.done").first();
    await done.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de série notée"); });
    const txt = await textOf(done);
    ok(/Série 1/.test(txt) && /\d+ répétitions/.test(txt) && !/×|kg/.test(txt), `série notée : « ${txt} »`);
    await done.scrollIntoViewIfNeeded();
    await t.shot("poids-du-corps-en-mots");
  });
});

J("E49", "élève", "Dictée pas encore notée : Aujourd'hui la rappelle (« Reprendre » rouvre le texte ou l'aperçu), « Écarter » l'efface, annulable", {}, async t => {
  t.aiOff();
  await t.enterStudent();
  const card = () => t.page.locator(".sa-rowmore").filter({ hasText: "Ta dictée n'est pas encore notée" });
  const act = async re => { await t.tap(/^Écarter ou reprendre la dictée$/, card()); await t.sheetOpen(/^Ta dictée$/); await t.page.waitForFunction(() => !document.querySelector(".sheet[data-settling]")); await t.tap(re, t.sheet()); };
  await t.step("texte dicté puis « Retour » sans rien noter : la ligne « Ta dictée n'est pas encore notée », avec ses premiers mots", async () => {
    await openNote(t, /^Dis-moi ce que tu as fait/);
    await t.fill(/^Ce que tu as fait/, "pompes 2 séries de 10, bien dormi");
    await t.tap(/^Retour$/);
    await t.see(/Ta dictée n'est pas encore notée/, { msg: "rien ne rappelle la dictée laissée en route" });
    ok(/pompes 2 séries de 10, bien dormi/.test(await textOf(card())), `carte : « ${await textOf(card())} »`);
    await card().scrollIntoViewIfNeeded();
    await t.shot("dictee-en-attente");
  });
  await t.step("la toucher : la dictée rouvre sur ce texte, rien n'est noté", async () => {
    await t.tap(/^Ta dictée n'est pas encore notée/);
    await t.see(/Ton texte d'avant est gardé : rien n'a encore été noté/);
    const v = await plain(t.page.getByRole("textbox", { name: /^Ce que tu as fait/ }).first().inputValue());
    ok(/pompes 2 séries de 10/.test(v), `texte rouvert : « ${v} »`);
  });
  await t.step("analysée mais pas notée : « Reprendre » rouvre l'aperçu, sans nouvelle analyse", async () => {
    await t.tap(/^Continuer$/);
    await t.see(/Vérifie avant de valider/, { timeout: 15000 });
    await t.tap(/^Retour$/);
    await t.see(/Ta dictée n'est pas encore notée/);
    await act(/^Reprendre$/);
    await t.see(/Vérifie avant de valider/, { timeout: 6000 });
    await t.tap(/^Retour$/);
  });
  await t.step("« ⋯ » › « Écarter » : la ligne disparaît, « Annuler » la remet", async () => {
    await act(/^Écarter/);
    await t.undoToast(/Dictée écartée : rien n'a été noté/);
    await t.see(/Ta dictée n'est pas encore notée/, { msg: "« Annuler » ne remet pas la dictée" });
    await act(/^Écarter/);
    await t.toast(/Dictée écartée/);
    await t.notSee(/Ta dictée n'est pas encore notée/, "la carte reste après « Écarter »");
  });
  await t.step("après rechargement : plus de carte, la dictée s'ouvre vide ; rien n'a été noté", async () => {
    await t.reload();
    await t.notSee(/Ta dictée n'est pas encore notée/, "la dictée écartée revient au rechargement");
    await openNote(t, /^Dis-moi ce que tu as fait/);
    const v = await plain(t.page.getByRole("textbox", { name: /^Ce que tu as fait/ }).first().inputValue());
    ok(v === "", `champ non vide : « ${v} »`);
    const sets = await t.world(w => { const id = w.me.clientId; const days = w.days[id] || {}; const k = Object.keys(days).sort().pop(); const d = days[k] || {}; return (d.sessions || []).reduce((n, l) => n + (l.sets || []).filter(x => /pompe/.test(x.exerciseId || "")).length, 0); });
    ok(sets === 0, `${sets} séries de pompes notées alors que rien n'a été validé`);
  });
});

/** Éléments (sélecteur) dont le texte est coupé ou déborde de sa boîte, avec leur texte. En largeur ; en hauteur aussi
 *  pour un texte (pas un bouton : sa zone tactile agrandie compte dans sa hauteur). */
async function clipped(t, sel) {
  return t.page.evaluate(s => [...document.querySelectorAll(s)].filter(el => el.checkVisibility())
    .filter(el => el.scrollWidth > el.clientWidth + 0.5 || (el.tagName !== "BUTTON" && el.scrollHeight > el.clientHeight + 0.5))
    .map(el => `${(el.innerText || "").trim().replace(/\s+/g, " ")} (${el.scrollWidth}/${el.clientWidth} px)`), sel);
}

J("E50", "élève", "iPhone SE (320 px) : les 12 messages de Samuel en une ligne, « Moyenne » tient dans son bouton, la dictée en attente, « Valider … » et les séries en mots aussi", {}, async t => {
  await t.page.clock.install({ time: at8(appDay()) });
  await t.page.setViewportSize({ width: 320, height: 568 });
  await t.enterCoach("Samuel");
  await t.step("Sophie (12 messages non lus) : une seule ligne, « 12 messages de Samuel », rien de coupé dans le titre", async () => {
    await t.pickStudent("Sophie");
    const row = t.btn(/^12 messages de Samuel/);
    await row.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de ligne « 12 messages de Samuel »"); });
    await row.scrollIntoViewIfNeeded();
    const cut = await clipped(t, ".sa-lines .row .title");
    ok(!cut.length, `titre coupé sur la ligne du coach : ${cut.join(" ; ")}`);
    await t.shot("se-mot-du-coach");
  });
  await t.step("Julie : « Commencer » demande la forme du jour, aucun choix ne déborde (« Moyenne »)", async () => {
    await t.pickStudent("Julie");
    await t.tap(/^Commencer$/);
    const quick = t.page.locator(".sheet .sa-quick").first();
    await quick.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("« Commencer » ne demande pas la forme du jour"); });
    const cut = await clipped(t, ".sa-qrow-opts button, .sa-qrow-k");
    ok(!cut.length, `choix qui débordent : ${cut.join(" ; ")}`);
    const over = await t.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(over <= 1, `la page déborde de ${over} px`);
    await t.shot("se-forme-du-jour");
    await t.tap(/^Fermer$/, t.sheet());
    await t.sheetClosed();
  });
  await t.step("la dictée en attente : sa ligne tient en 320 px", async () => {
    await openNote(t, /^Dis-moi ce que tu as fait/);
    await t.fill(/^Ce que tu as fait/, "squat goblet 3 séries de 10 à 16 kg, bien dormi, midi riz poulet et une pomme");
    await t.tap(/^Retour$/);
    const card = t.page.locator(".sa-rowmore").first();
    await card.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de ligne pour la dictée en attente"); });
    await card.scrollIntoViewIfNeeded();
    const cut = await clipped(t, ".sa-rowmore .title");
    ok(!cut.length, `titre coupé sur la ligne de la dictée : ${cut.join(" ; ")}`);
    await t.shot("se-dictee-en-attente");
  });
  await t.step("Martine (Essentiel) en séance : une série notée en mots, entière", async () => {
    await t.pickStudent("Martine");
    await startToday(t);
    await warmDone(t);
    await t.see(/Tour 1 sur 2/);
    // Libellé long (« Valider 11 répétitions à 102,5 kg ») : il passe à la ligne, rien ne sort du bouton.
    await t.page.locator(".sa-entry").getByRole("button", { name: /^Modifier$/ }).first().click();
    const plus = t.page.getByRole("button", { name: /^Répétitions : plus/ }).first();
    for (let k = 0; k < 3; k++) await plus.click();
    const kg = t.page.getByRole("textbox", { name: /^Poids/ }).first();
    await kg.fill("102,5");
    await kg.press("Enter");
    const btn = t.page.locator(".sa-dock .sa-do").first();
    ok(/^Valider 11 répétitions à 102,5 kg$/.test((await textOf(btn)).trim()), `bouton : « ${await textOf(btn)} »`);
    const cutBtn = await clipped(t, ".sa-dock .sa-do");
    ok(!cutBtn.length, `bouton « Valider » coupé : ${cutBtn.join(" ; ")}`);
    await btn.scrollIntoViewIfNeeded();
    await t.shot("se-valider-long");
    // Retour aux valeurs prévues (rien n'est noté entre-temps), puis la série comme prévu.
    const minus = t.page.getByRole("button", { name: /^Répétitions : moins/ }).first();
    for (let k = 0; k < 3; k++) await minus.click();
    await kg.fill("20");
    await kg.press("Enter");
    await t.page.locator(".sa-dock .sa-do").first().click();
    await t.tap(/^Voir les séries notées \(1\)$/);
    const row = t.page.locator(".sa-set.done").first();
    await row.scrollIntoViewIfNeeded();
    ok(/\d+ répétitions? à \d+\skg/.test(await textOf(row)), `rangée : « ${await textOf(row)} »`);
    const cut = await clipped(t, ".sa-set.done .sa-set-v, .sa-set.done .sa-set-k");
    ok(!cut.length, `série coupée : ${cut.join(" ; ")}`);
    // Le libellé au-dessus, la série dessous : « 8 répétitions à 20 kg » tient sur une ligne, pas quatre.
    const lines = await row.locator(".sa-set-v").evaluate(el => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    ok(lines <= 1, `série en mots sur ${lines} lignes en 320 px`);
    await t.shot("se-serie-en-mots");
  });
});

J("E51", "élève", "Forme du jour : « Poitrine » → pas d'échelle de 1 à 10, « Signaler » rouge → écran d'arrêt (15, 112, SMS 114) et alerte à Léa, sans sommeil ni énergie à remplir d'abord (P1-1)", { key: true }, async t => {
  await t.page.clock.install({ time: at10(appDay()) });
  await t.enterStudent();
  await t.step("« Une douleur aujourd'hui ? Oui » → « Poitrine » : un avertissement à la place de l'échelle, « Signaler » actif", async () => {
    await t.go("#/eleve/forme");
    await t.tap(/^Oui$/);
    await t.page.waitForTimeout(400); // à la vitesse d'un doigt : l'écran vient de bouger
    await t.chip("Poitrine");
    await t.see(/Une douleur dans la poitrine doit être prise au sérieux/);
    await t.notSee(/À quel point \?/);
    const go = t.page.locator(".sa-dock .sa-alert-go").first();
    ok(await go.isVisible() && await go.isEnabled(), "« Signaler » absent ou grisé alors que sommeil et énergie ne sont pas remplis");
    await t.shot("1-poitrine");
  });
  await t.step("« Signaler » → écran d'arrêt « Prends ça au sérieux » : 15, 112, SMS 114", async () => {
    await t.page.locator(".sa-dock .sa-alert-go").first().click();
    const stop = t.page.locator(".stop[role=alertdialog]");
    await stop.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas d'écran d'arrêt après « Poitrine »"); });
    const hrefs = await stop.locator("a.call").evaluateAll(as => as.map(a => a.getAttribute("href")));
    ok(JSON.stringify(hrefs) === JSON.stringify(["tel:15", "tel:112", "sms:114"]), `numéros de l'écran d'arrêt : ${hrefs.join(", ")}`);
    await t.shot("2-arret");
    await t.tap(/^J'ai compris$/, stop);
    await stop.waitFor({ state: "detached", timeout: 4000 }).catch(() => { throw new Check("l'écran d'arrêt ne se ferme pas"); });
  });
  await t.step("alerte « douleur à la poitrine » enregistrée, une seule fois ; carte Sécurité chez Léa", async () => {
    const n = await t.saved("demo", w => w.messages.filter(m => m.clientId === w.me.clientId && m.from === "app" && /poitrine/i.test(m.text || "")).length);
    ok(n === 1, `alerte « poitrine » enregistrée ${n} fois (1 attendue)`);
    await t.toCoach();
    const c = t.card(/Julie.*poitrine/i);
    await c.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de carte « poitrine » pour Julie chez Léa"); });
    await t.openCard(/Julie.*poitrine/i);
    ok(/Sécurité/.test(await t.cardSays(c)), "la carte « poitrine » n'est pas une carte Sécurité");
  });
});

J("E52", "élève", "Zone à ménager « Genou » ajoutée dans Moi › Ma santé → la séance du jour remplace chaque exercice qui sollicite le genou, le dit, et Léa voit pourquoi (P0-3)", { key: true }, async t => {
  await t.page.clock.install({ time: at10(appDay()) });
  await t.enterStudent();
  await t.step("Moi › Santé : « Ajouter une zone » → Genou", async () => {
    await t.go("#/eleve/sante");
    await t.tap(/^Ajouter une zone$/);
    await t.chip("Genou");
    await t.tap(/^Ajouter$/);
    await t.toast(/Zone à ménager ajoutée/);
    await t.see(/Les exercices qui sollicitent ces zones sont remplacés/);
  });
  await t.step("séance du jour : « Genou à ménager : … → … », plus aucun exercice qui sollicite le genou", async () => {
    await t.go("#/eleve");
    await openPreview(t);
    await t.tap(/^Adaptée pour toi : \d+ changements?/);
    await t.see(/Genou à ménager : .+ → /);
    const knee = await t.page.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
      const X = await import(${JSON.stringify(`${t.base}src/domain/exercises.js`)});
      const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const w = S.get(); const p = E.todayFor(w, w.me.clientId, Date.now());
      return p ? p.items.filter(i => i.exerciseId && (X.getExercise(i.exerciseId) || { zones: [] }).zones.includes("genou")).map(i => i.name) : null;
    })()`);
    ok(Array.isArray(knee) && knee.length === 0, `exercices sur le genou encore prévus : ${JSON.stringify(knee)}`);
    await t.shot("1-seance-adaptee");
    await startToday(t);
  });
  await t.step("Léa : remplacements rangés avec la règle « Zone à ménager notée dans le profil santé »", async () => {
    const rules = await t.saved("demo", w => w.decisions.filter(d => d.clientId === w.me.clientId && d.kind === "exercice_remplace").map(d => d.rule || ""));
    ok(rules.length > 0 && rules.some(r => /Zone à ménager notée dans le profil santé/.test(r)), `décisions : ${JSON.stringify(rules)}`);
  });
});

J("E53", "élève", "Nadia, novice invitée en Essentiel : sa première séance est une découverte de 20 min (« Faire la séance entière » à un geste), Léa le voit ; Léa fixe pour Nadia seule un seuil de douleur à 3/10 et « Mon accord » ; une douleur à 3/10 lui arrive « au seuil fixé pour Nadia » (CB-13, CP-31)", { key: true }, async t => {
  t.aiOff();
  await t.step("Léa invite Nadia (Essentiel, le réglage par défaut) et ouvre le lien sur cet appareil ; Nadia arrive", async () => {
    await t.enterCoach();
    const inv = await makeInvite(t, "Nadia");
    await t.idle();
    await t.page.goto(inv.link);
    await t.settle();
    await joinFlow(t, { coach: "Léa", first: "Nadia" });
    const lvl = await t.world(w => (w.clients.find(c => c.id === w.me.clientId) || {}).level);
    ok(lvl === "essentiel", `niveau de Nadia : ${lvl}`);
  });
  await t.step("sa première séance : « Première séance · version découverte », 20 min, et « Faire la séance entière » dans « ⋯ »", async () => {
    await t.go("#/eleve");
    await openPreview(t);
    await t.see(/Première séance · version découverte/i);
    await t.see(/20 min · 3 exercices \+ échauffement/);
    await t.see(/Juste 3 exercices, pour apprendre les mouvements/);
    const p = await t.page.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
      const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const w = S.get(); const p = E.todayFor(w, w.me.clientId, Date.now());
      return p ? { express: !!p.express, discovery: !!p.discovery, minutes: p.minutes, why: p.why } : null;
    })()`);
    ok(p && p.express && p.discovery && p.minutes === 20, `plan du jour : ${JSON.stringify(p)}`);
    ok(/^Ta première séance, en version découverte/.test(p.why) && !/pause|raté/.test(p.why), `raison : ${p.why}`);
    await t.shot("1-premiere-seance-decouverte");
    await more(t, /^Faire la séance entière/);
    await t.page.waitForFunction(() => /\/seance\//.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("« Faire la séance entière » n'ouvre pas la séance choisie"); });
    await t.settle();
    await t.see(/Séance choisie/);
    await t.notSee(/version découverte/i, "la séance entière se dit encore « version découverte »");
    await t.go("#/eleve");
    await openPreview(t);
    await t.see(/20 min · 3 exercices \+ échauffement/, { msg: "rien de commencé : la découverte est de nouveau proposée" });
  });
  await t.step("Léa : la fiche de Nadia dit la séance découverte ; « Règles pour Nadia » : seuil 3/10 et « Mon accord », pour elle seule", async () => {
    await t.toCoach();
    await t.openClient("Nadia");
    await t.ficheTab("Suivi");
    await t.see(/version découverte \(1re séance\)/);
    await t.shot("2-fiche-decouverte");
    await t.ficheTab("Règles");
    await t.see(/Règles pour Nadia/);
    await t.see(/Les mêmes que ta façon de coacher\./);
    const base = await t.world(w => w.coach.rules.painThreshold);
    ok(base > 3, `seuil du coach : ${base}`);
    for (let i = base; i > 3; i--) await t.tap(/^Seuil de douleur pour Nadia, sur 10 : moins$/);
    await t.toast(/Seuil de douleur de Nadia : 3\/10\./);
    await t.see(new RegExp(`Pour Nadia seulement \\(tes règles : ${base}/10\\)\\.`));
    await t.see(/1 règle à part, le reste comme ta façon de coacher\./);
    await t.tap(/^Mon accord$/, t.page.getByRole("group", { name: "Montée des charges pour Nadia" }));
    await t.toast(/Les hausses de charge de Nadia te seront proposées\./);
    const r1 = await t.saved("demo", w => { const c = w.clients.find(x => x.firstName === "Nadia"); return { own: c && c.rules, coach: { p: w.coach.rules.painThreshold, a: w.coach.rules.autoProgression } }; });
    ok(JSON.stringify(r1.own) === JSON.stringify({ painThreshold: 3, autoProgression: false }), `règles de Nadia : ${JSON.stringify(r1.own)}`);
    ok(r1.coach.p === base && r1.coach.a === true, `« Ma façon de coacher » a bougé : ${JSON.stringify(r1.coach)}`);
    await t.shot("3-regles-pour-nadia");
    // « Mes règles » efface tout, et « Annuler » les remet.
    await t.tap(/^Mes règles$/);
    await t.undoToast(/Nadia suit de nouveau tes règles\./);
    const r2 = await t.saved("demo", w => (w.clients.find(x => x.firstName === "Nadia") || {}).rules || null);
    ok(JSON.stringify(r2) === JSON.stringify({ painThreshold: 3, autoProgression: false }), `après « Annuler » : ${JSON.stringify(r2)}`);
  });
  await t.step("Nadia commence sa découverte, puis « J'ai mal » : genou 3/10 → la séance s'adapte (seuil fixé pour elle)", async () => {
    await t.pickStudent("Nadia");
    await t.go("#/eleve");
    await t.see(/version découverte/i);
    await t.see(/20 min · 3 exercices \+ échauffement/);
    await startToday(t);
    const log = await t.world(w => { const d = w.days[w.me.clientId] || {}; const k = Object.keys(d).sort().pop(); const l = k && (d[k].sessions || [])[0]; return l ? { express: !!l.express, discovery: !!l.discovery } : null; });
    ok(log && log.express && log.discovery, `journal de la séance : ${JSON.stringify(log)}`);
    await t.tap(/^J'ai mal$/);
    const k = await t.sheetOpen(/^J'ai mal$/);
    await t.chip("Genou", k);
    await t.tap(/^3 sur 10/, k);
    await t.tap(/^Signaler$/, k);
    const r = await t.sheetOpen(/^C'est noté$/);
    const txt = await textOf(r);
    ok(/Ta séance s'adapte/.test(txt), `résultat : ${txt.slice(0, 240)}`);
    await t.tap(/^Continuer la séance$/, r);
    await t.sheetClosed();
  });
  await t.step("Léa : carte Sécurité « Nadia a mal au genou (3/10) … au seuil fixé pour Nadia (3/10) »", async () => {
    await t.toCoach();
    const card = t.card(/Nadia a mal au genou \(3\/10\)/);
    await card.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("aucune carte Sécurité pour la douleur de Nadia"); });
    await t.openCard(/Nadia a mal au genou \(3\/10\)/);
    const txt = await t.cardSays(card);
    ok(/Sécurité/.test(txt) && /au seuil fixé pour Nadia \(3\/10\)/.test(txt) && !/ton seuil/.test(txt), `carte : ${txt.slice(0, 260)}`);
    await card.scrollIntoViewIfNeeded().catch(() => {});
    await t.shot("4-carte-seuil-nadia");
  });
});

J("E54", "élève", "Essentiel, deux séances ratées : la reprise express annoncée (20 min) reste express une fois « C'est parti » touché, jamais la séance entière (EQ-07)", {}, async t => {
  t.aiOff();
  await t.page.clock.install({ time: at8(appDay()) });
  await t.step("Léa invite Nadia (Essentiel) avec des jours fixes (lundi, mercredi, vendredi) ; Nadia arrive et fait sa séance découverte", async () => {
    await t.enterCoach();
    const inv = await makeInvite(t, "Nadia");
    await t.idle();
    await t.page.goto(inv.link);
    await t.settle();
    await joinFlow(t, { coach: "Léa", first: "Nadia" });
    // Jours fixes (comme dans l'éditeur du programme), puis la découverte faite et notée en entier (E53 en montre le début).
    const done = await t.page.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
      const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const id = S.get().me.clientId;
      const t0 = Date.now() + 60000; // après son arrivée : une séance notée avant ne compte pas pour le programme
      S.update("Jours fixes et séance faite", x => {
        const p = E.programFor(x, id);
        let n = E.updateProgram(x, { program: { ...p, schedule: { mode: "fixe", days: [1, 3, 5] } } }, t0 - 30000);
        n = E.startSession(n, { clientId: id }, t0);
        const plan = E.todayFor(n, id, t0 + 60000);
        let k = 0;
        for (const it of plan.items) for (const s of it.sets) {
          const a = { clientId: id, itemId: it.itemId, feel: "correct" };
          if (it.unit === "sec") a.sec = s.sec || 30; else if (it.unit === "m") a.m = s.m || 200; else a.reps = 12;
          if (s.kg) a.kg = s.kg; else if (it.target && it.target.kind === "calibrage") a.kg = 8;
          n = E.logSet(n, a, t0 + 120000 + 30000 * k++);
        }
        return E.finishSession(n, { clientId: id, rpe: 6 }, t0 + 40 * 60000);
      }, { undoable: false });
      const w = S.get(); const me = w.clients.find(c => c.id === id);
      const l = ((E.daysOf(w, id)[E.todayOf(me, Date.now())] || {}).sessions || [])[0];
      const ag = E.agendaFor(w, id, Date.now());
      return { log: l ? { status: l.status, discovery: !!l.discovery } : null, mode: ag && ag.schedule ? ag.schedule.mode : "" };
    })()`);
    ok(done.log && done.log.status !== "en_cours" && done.log.discovery && done.mode === "fixe", `découverte et jours : ${JSON.stringify(done)}`);
  });
  let day = "";
  await t.step("deux séances ratées plus tard : « Version express », 20 min, sans « version découverte »", async () => {
    const r = await t.page.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
      const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const w = S.get(); const id = w.me.clientId; const me = w.clients.find(c => c.id === id);
      for (let k = 1; k <= 14; k++) {
        const at = Date.now() + k * 86400000;
        const p = E.todayFor(w, id, at);
        if (p && p.express && !p.discovery && p.sessionId && p.kind !== "repos") return { day: E.todayOf(me, at), name: p.name, minutes: p.minutes };
      }
      return null;
    })()`);
    ok(r && r.minutes === 20, `aucune reprise express dans les 14 jours : ${JSON.stringify(r)}`);
    day = r.day;
    await t.idle();
    await t.page.clock.setSystemTime(at8(day));
    await t.page.reload();
    await t.settle();
    await t.go("#/eleve");
    await openPreview(t);
    await t.see(/Version express/i);
    await t.see(/20 min/);
    await t.notSee(/version découverte/i, "la reprise après une pause se dit « version découverte »");
    await t.shot("1-reprise-express");
  });
  await t.step("« C'est parti » : la séance commencée est l'express (journal, 3 exercices au plus, 20 min), pas la séance entière", async () => {
    await startToday(t);
    const r = await t.page.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
      const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const w = S.get(); const id = w.me.clientId; const me = w.clients.find(c => c.id === id);
      const l = ((E.daysOf(w, id)[E.todayOf(me, Date.now())] || {}).sessions || []).find(x => x.status === "en_cours");
      const p = E.todayFor(w, id, Date.now());
      return { log: l ? { express: !!l.express, discovery: !!l.discovery } : null, main: p ? p.items.filter(it => it.blockType !== "mobilite").length : -1, minutes: p ? p.minutes : 0, inProgress: !!(p && p.inProgress) };
    })()`);
    ok(r.log && r.log.express && !r.log.discovery && r.inProgress && r.main > 0 && r.main <= 3 && r.minutes === 20, `séance commencée : ${JSON.stringify(r)}`);
    await t.shot("2-express-commencee");
  });
});

/* ---------- Déplacer une séance à un jour précis (#62) ---------- */

/** Lundi 21 décembre 2026, 9 h 30 (Paris) : Julie (lundi, mercredi, vendredi) a sa séance aujourd'hui. */
const MOVE_MONDAY = new Date("2026-12-21T09:30:00+01:00");
/** Agenda d'un élève de la démo, tel que le moteur le calcule maintenant. */
const AGENDA_OF = `async (b, first) => {
  const E = await import(b + "src/engine/index.js");
  const { store } = await import(b + "src/lib/store.js");
  const w = store.get();
  const c = first ? w.clients.find(x => x.firstName === first) : w.clients.find(x => x.id === w.me.clientId);
  const ag = c ? E.agendaFor(w, c.id, Date.now()) : null;
  return ag ? { today: ag.date, todayKind: ag.today.kind, days: ag.days.filter(d => d.movedFrom || d.movedTo).map(d => ({ date: d.date, kind: d.kind, from: d.movedFrom || null, to: d.movedTo || null })) } : null;
}`;
/** @param {any} t @param {string} [first] */
const agendaOf = (t, first = "") => t.page.evaluate(`(${AGENDA_OF})(${JSON.stringify(t.base)}, ${JSON.stringify(first)})`);

J("C30", "coach", "Déplacer une séance depuis la fiche : Julie, séance d'aujourd'hui → jour conseillé ; la semaine le dit, un mot s'ajoute au fil ; « Annuler » ; « Remettre aujourd'hui » depuis le jour d'arrivée", { key: true }, async t => {
  await t.page.clock.install({ time: MOVE_MONDAY });
  await t.enterCoach();
  let to = "";
  await t.step("fiche de Julie, semaine : « Déplacer » sur la séance d'aujourd'hui ouvre la feuille, un jour « Conseillé »", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Semaine");
    const b = t.page.locator("button.ca-move").locator("visible=true").first();
    await b.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de bouton « Déplacer » dans la semaine de Julie"); });
    const label = (await b.getAttribute("aria-label")) || "";
    ok(/^Déplacer Séance [A-Z] d'aujourd'hui$/.test(label), `bouton : « ${label} »`);
    await b.scrollIntoViewIfNeeded().catch(() => {});
    await b.click();
    const s = await t.sheetOpen(/Déplacer la séance/);
    await t.see(/Choisis le jour où Julie la fera/);
    await t.see(/Julie voit le nouveau jour dans son agenda, et un mot s'ajoute à vos messages/);
    ok(await s.locator("button.mv-day.best").count() === 1, "aucun jour « Conseillé »");
    await t.shot("1-feuille");
  });
  await t.step("jour conseillé : « … : déplacée … », la semaine dit d'où et où ; un mot dans le fil de Julie", async () => {
    await t.sheet().locator("button.mv-day.best").first().click();
    await t.toast(/Séance [A-Z] : déplacée .+\./);
    await t.sheetClosed();
    const ag = await agendaOf(t, "Julie");
    const left = ag && ag.days.find(d => d.date === ag.today && d.to);
    ok(left && ag.todayKind === "repos", `agenda de Julie : ${JSON.stringify(ag)}`);
    to = left.to;
    ok(ag.days.some(d => d.date === to && d.from === ag.today && d.kind === "seance"), `jour d'arrivée : ${JSON.stringify(ag)}`);
    const list = t.page.locator("ul.ca-agenda").locator("visible=true").first();
    const txt = await textOf(list);
    ok(/d'aujourd'hui/.test(txt) && /(?:^|\s)à\s/.test(txt), `semaine après déplacement : « ${txt.replace(/\s+/g, " ").slice(0, 200)} »`);
    const ev = await t.world(w => { const c = w.clients.find(x => x.firstName === "Julie"); const m = w.messages.filter(x => x.clientId === c.id && x.kind === "evenement").pop(); return m ? m.text : ""; });
    ok(/^Léa a déplacé la séance [A-Z] du lundi 21 décembre au .+\.$/.test(ev), `fil de Julie : « ${ev} »`);
    await t.shot("2-deplacee");
  });
  await t.step("« Annuler » : la séance revient à aujourd'hui", async () => {
    await t.undoToast(/déplacée/);
    const ag = await agendaOf(t, "Julie");
    ok(ag && ag.days.length === 0 && ag.todayKind === "seance", `après « Annuler » : ${JSON.stringify(ag)}`);
  });
  await t.step("de nouveau déplacée, puis « Remettre aujourd'hui » depuis le jour d'arrivée", async () => {
    await t.page.locator("button.ca-move").locator("visible=true").first().click();
    let s = await t.sheetOpen(/Déplacer la séance/);
    await s.locator("button.mv-day.best").first().click();
    await t.toast(/déplacée/);
    await t.sheetClosed();
    const arrive = t.page.locator("button.ca-move").locator("visible=true");
    const n = await arrive.count();
    let opened = false;
    for (let i = 0; i < n && !opened; i++) {
      const a = (await arrive.nth(i).getAttribute("aria-label")) || "";
      if (/d'aujourd'hui$/.test(a)) continue;
      await arrive.nth(i).click();
      s = await t.sheetOpen(/Déplacer la séance/);
      if (await s.getByRole("button", { name: /^Remettre aujourd'hui/ }).count()) opened = true;
      else { await t.tap(/^Annuler$/, s); await t.sheetClosed(); }
    }
    ok(opened, "aucun jour d'arrivée ne propose « Remettre aujourd'hui »");
    await t.see(/\(déplacée d'aujourd'hui\)/);
    await t.shot("3-remettre");
    await t.tap(/^Remettre aujourd'hui/, t.sheet());
    await t.toast(/remise .*aujourd'hui\./);
    const ag = await agendaOf(t, "Julie");
    ok(ag && ag.days.length === 0 && ag.todayKind === "seance", `après « Remettre » : ${JSON.stringify(ag)}`);
  });
});

/** Séances prévues d'un élève de la démo, d'aujourd'hui à 13 jours (« 2026-12-21 » → « seance:… » ou « repos »). */
const PLANNED_OF = `async (b, first) => {
  const E = await import(b + "src/engine/index.js");
  const { store } = await import(b + "src/lib/store.js");
  const w = store.get();
  const c = w.clients.find(x => x.firstName === first);
  const ag = c ? E.agendaFor(w, c.id, Date.now()) : null;
  if (!ag) return null;
  const out = {};
  for (const d of ag.days) if (d.date >= ag.date) out[d.date] = d.kind === "seance" ? "seance:" + d.sessionId + ":" + (d.name || "") : "repos";
  const ev = w.messages.filter(m => m.clientId === c.id && m.kind === "evenement" && /a (déplacé|remis)/.test(m.text || "")).map(m => m.text);
  return { today: ag.date, days: out, ev };
}`;
/** @param {any} t @param {string} first */
const plannedOf = (t, first) => t.page.evaluate(`(${PLANNED_OF})(${JSON.stringify(t.base)}, ${JSON.stringify(first)})`);

J("C31", "coach", "CR-02 : la séance de lundi prochain avancée à demain (fiche de Julie, « La suivante ») : aujourd'hui, mercredi, vendredi gardent leur séance ; un seul mot dans le fil ; l'aller-retour n'en laisse aucun", { key: true }, async t => {
  await t.page.clock.install({ time: MOVE_MONDAY });
  await t.enterCoach();
  /** @type {any} */
  let before = null;
  await t.step("semaine de Julie, « La suivante » : « Déplacer » la séance de lundi prochain", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Semaine");
    before = await plannedOf(t, "Julie");
    ok(before && /^seance:/.test(before.days["2026-12-21"]) && /^seance:/.test(before.days["2026-12-28"]) && before.days["2026-12-22"] === "repos", `semaine avant : ${JSON.stringify(before && before.days)}`);
    await t.tap(/^La suivante$/);
    const b = t.page.locator('button.ca-move[aria-label$="de lundi prochain"]').locator("visible=true").first();
    await b.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de bouton « Déplacer » sur lundi prochain"); });
    await b.click();
    await t.sheetOpen(/Déplacer la séance/);
    await t.see(/prévue lundi prochain/);
    await t.shot("1-feuille-lundi-prochain");
  });
  await t.step("« Demain » : seuls mardi (arrivée) et lundi prochain (départ) changent ; aujourd'hui garde sa séance", async () => {
    await t.sheet().getByRole("button", { name: /^Demain\b/ }).click();
    await t.toast(/Séance [A-Z] : déplacée à demain\./);
    await t.sheetClosed();
    const after = await plannedOf(t, "Julie");
    const changed = Object.keys(before.days).filter(d => after.days[d] !== before.days[d]);
    ok(changed.join(",") === "2026-12-22,2026-12-28", `jours changés : ${changed.join(", ")} — avant ${JSON.stringify(before.days)} après ${JSON.stringify(after.days)}`);
    ok(after.days["2026-12-22"] === before.days["2026-12-28"] && after.days["2026-12-28"] === "repos", `arrivée/départ : ${after.days["2026-12-22"]} / ${after.days["2026-12-28"]}`);
    await t.tap(/^Cette semaine$/);
    const first = await textOf(t.page.locator("ul.ca-agenda li.today").locator("visible=true").first());
    const todayName = before.days["2026-12-21"].split(":").slice(2).join(":");
    ok(first.includes(todayName), `ligne d'aujourd'hui : « ${first.replace(/\s+/g, " ")} » (attendu ${todayName})`);
    ok(after.ev.length === before.ev.length + 1 && /^Léa a déplacé la séance [A-Z] du lundi 28 décembre au mardi 22 décembre\.$/.test(after.ev[after.ev.length - 1]), `fil : ${JSON.stringify(after.ev.slice(before.ev.length))}`);
    await t.shot("2-semaine-apres");
  });
  await t.step("« Remettre lundi prochain » depuis demain, dans la foulée : la semaine revient, aucun mot de plus dans le fil", async () => {
    const b = t.page.locator('button.ca-move[aria-label$="de demain"]').locator("visible=true").first();
    await b.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de bouton « Déplacer » sur demain"); });
    await b.click();
    const s = await t.sheetOpen(/Déplacer la séance/);
    await t.tap(/^Remettre lundi prochain/, s);
    await t.toast(/remise à lundi prochain\./);
    await t.sheetClosed();
    const back = await plannedOf(t, "Julie");
    ok(JSON.stringify(back.days) === JSON.stringify(before.days), `après « Remettre » : ${JSON.stringify(back.days)}`);
    ok(back.ev.length === before.ev.length, `fil après l'aller-retour : ${JSON.stringify(back.ev.slice(before.ev.length))}`);
  });
});

J("E55", "élève", "« ⋯ » › « Pas possible aujourd'hui » : Julie déplace sa séance (jour conseillé, « Annuler », Léa le voit dans le fil, aperçu des séances à venir) ; Sophie en présentiel écrit à Léa (message prêt) ; en rythme libre, « rien n'est raté »", { key: true }, async t => {
  await t.page.clock.install({ time: MOVE_MONDAY });
  await t.enterCoach();
  await t.pickStudent("Julie");
  await t.step("Julie, séance du jour : « ⋯ » › « Pas possible aujourd'hui » ouvre « Déplacer la séance », « Léa le voit dans vos messages »", async () => {
    await t.see(/Bon(?:jour|soir) Julie/);
    await cantToday(t);
    const s = await t.sheetOpen(/Déplacer la séance/);
    await t.see(/Choisis le jour où tu la feras/);
    await t.see(/Léa le voit dans vos messages/);
    ok(await s.locator("button.mv-day.best").count() === 1, "aucun jour « Conseillé »");
    await t.shot("1-feuille");
  });
  await t.step("jour conseillé : toast annulable ; « Annuler » ramène la séance ; déplacée de nouveau : repos aujourd'hui, et « ⋯ » › « Pas possible … » pour la suivante", async () => {
    await t.sheet().locator("button.mv-day.best").first().click();
    await t.toast(/Séance [A-Z] : déplacée .+\./);
    await t.undoToast(/déplacée/);
    await t.see(/^Commencer$/m, { msg: "après « Annuler », la séance n'est pas revenue à aujourd'hui" });
    await cantToday(t);
    const s = await t.sheetOpen(/Déplacer la séance/);
    await s.locator("button.mv-day.best").first().click();
    await t.toast(/déplacée/);
    await t.sheetClosed();
    const menu = await heroMenu(t);
    ok(!/Pas possible aujourd'hui/.test(menu), `la séance déplacée est encore proposée aujourd'hui : ${menu}`);
    ok(/Pas possible \S+/.test(menu), `la carte du jour ne propose pas de déplacer la séance suivante : ${menu}`);
    const ag = await agendaOf(t);
    ok(ag && ag.todayKind === "repos" && ag.days.some(d => d.date === ag.today && d.to), `agenda de Julie : ${JSON.stringify(ag)}`);
    const hero = await textOf(t.page.locator(".sa-hero, .sa-hero-soft").locator("visible=true").first());
    ok(!(/déplacée/i.test(hero) && /Prochaine séance/.test(hero)), `la carte du jour redit la prochaine séance : « ${hero.replace(/\s+/g, " ")} »`);
    await t.shot("2-deplacee");
  });
  await t.step("le fil : « Julie a déplacé la séance … du lundi 21 décembre au … »", async () => {
    await t.tap(/^Messages(?:\W|$)/);
    await t.see(/Julie a déplacé la séance [A-Z] du lundi 21 décembre au /);
    await t.tap(/^Aujourd'hui$/);
  });
  await t.step("Séances : l'aperçu d'une séance à venir propose « Pas possible … ? », qui ouvre la même feuille", async () => {
    await t.tap(/^Séances$/);
    const rows = t.page.locator("section[aria-labelledby=sa-next-h] button.row").locator("visible=true");
    ok(await rows.count() >= 2, "moins de deux séances « À venir »");
    await rows.nth(1).click();
    const p = t.sheet();
    await p.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("l'aperçu ne s'ouvre pas"); });
    await t.tap(/^Pas possible .+\?$/, p);
    const s = await t.sheetOpen(/Déplacer la séance/);
    await t.shot("3-apercu");
    await t.tap(/^Annuler$/, s);
    await t.sheetClosed();
  });
  await t.step("Sophie, en présentiel : « Pas possible … ? » → c'est Léa qui déplace ; le message est prêt dans le fil", async () => {
    await t.toCoach();
    await t.pickStudent("Sophie");
    await t.see(/Bon(?:jour|soir) Sophie/);
    await cantToday(t, /^Pas possible/);
    await t.toast(/Rendez-vous en présentiel : c'est Léa qui le déplace\. Ton message est prêt\./);
    const f = t.page.getByRole("textbox", { name: "Message à Léa" }).locator("visible=true").last();
    await f.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de champ « Message à Léa » dans le fil"); });
    const draft = ((await plain(f.inputValue())) || "").replace(/[\u00a0\u202f]/g, " ");
    ok(/^Je ne pourrai pas être là pour notre séance .+\. Peut-on la déplacer \?$/.test(draft), `brouillon : « ${draft} »`);
    await t.shot("4-presentiel");
  });
  await t.step("rythme libre : « Pas possible aujourd'hui ? » → « Aucun souci : en rythme libre, rien n'est raté. »", async () => {
    const free = await t.world(w => w.clients.filter(c => { const p = w.programs.find(q => q.id === c.programId); return p && p.schedule && p.schedule.mode === "souple" && c.format === "distance" && (!c.status || c.status === "actif"); }).map(c => c.firstName));
    let done = false;
    for (const name of free) {
      await t.toCoach();
      await t.pickStudent(name);
      await t.see(/Aujourd'hui/);
      if (!/Pas possible aujourd'hui/.test(await heroMenu(t))) continue;
      await cantToday(t);
      await t.toast(/Aucun souci : en rythme libre, rien n'est raté\./);
      await t.notSee(/Déplacer la séance/, "une feuille de déplacement s'ouvre en rythme libre");
      done = true;
      break;
    }
    ok(done, `aucun élève en rythme libre (${free.join(", ")}) n'a de séance aujourd'hui`);
  });
});

J("E56", "élève", "Téléphone d'élève invitée : « Pas possible aujourd'hui ? » → la feuille dit que Léa ne reçoit rien d'ici ; après le choix du jour, « Prévenir Léa » avec le message déjà écrit (SMS, WhatsApp) ; « Annuler » défait et referme", {}, async t => {
  await t.page.clock.install({ time: MOVE_MONDAY });
  let inv;
  await t.step("Léa invite Nadia (Full body débutant)", async () => {
    await t.enterCoach();
    inv = await makeInvite(t, "Nadia", { program: "Full body débutant" });
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: new Date(MOVE_MONDAY.getTime() + 5 * 60000) });
  await s.step("Nadia rejoint sur son téléphone ; sa séance du jour propose « Pas possible aujourd'hui ? »", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Nadia" });
    const menu = await heroMenu(s);
    ok(/Pas possible aujourd'hui/.test(menu), `pas de « Pas possible aujourd'hui » dans « ⋯ » de la séance du jour : ${menu}`);
  });
  await s.step("la feuille : « Léa ne reçoit rien de ce téléphone », un message déjà écrit juste après", async () => {
    await cantToday(s);
    await s.sheetOpen(/Déplacer la séance/);
    await s.see(/Démo : Léa ne reçoit rien de ce téléphone\. Juste après, tu pourras lui envoyer un message déjà écrit \(SMS, WhatsApp\)\./);
    await s.shot("1-feuille");
  });
  await s.step("jour conseillé → « Prévenir Léa » : « Bonjour Léa, c'est Nadia. J'ai changé le jour de ma séance … », liens SMS et WhatsApp", async () => {
    await s.sheet().locator("button.mv-day.best").first().click();
    const r = await s.sheetOpen(/Prévenir Léa/);
    const box = r.getByRole("textbox", { name: "Message pour Léa" });
    let msg = "";
    for (let i = 0; i < 20 && !msg; i++) { msg = ((await plain(box.inputValue().catch(() => ""))) || "").replace(/[\u00a0\u202f]/g, " "); if (!msg) await s.page.waitForTimeout(150); }
    // Dates en clair (EN-19) : le message reste vrai s'il part plus tard (« mardi 22 décembre au lieu de lundi 21 décembre »).
    ok(/^Bonjour Léa, c'est Nadia\. J'ai changé le jour de ma séance \(Séance [A-Z]\) : je la ferai [a-z]+ \d{1,2}(?:er)? [a-zéû]+ au lieu de [a-z]+ \d{1,2}(?:er)? [a-zéû]+\.$/.test(msg), `message : « ${msg} »`);
    const hrefs = await r.locator("a").evaluateAll(as => as.map(a => a.getAttribute("href") || ""));
    ok(hrefs.some(h => h.startsWith("sms:")) && hrefs.some(h => h.startsWith("https://wa.me/")), `liens : ${JSON.stringify(hrefs)}`);
    ok(hrefs.every(h => !h.startsWith("sms:") || decodeURIComponent(h).includes("J'ai changé le jour de ma séance")), "le SMS ne reprend pas le message");
    await s.shot("2-prevenir");
  });
  await s.step("« Annuler » du message : la séance revient à aujourd'hui et « Prévenir Léa » se ferme", async () => {
    const l = await s.toast(/déplacée/);
    await l.getByRole("button", { name: "Annuler" }).click();
    await s.sheetClosed();
    const ag = await agendaOf(s);
    ok(ag && ag.todayKind === "seance" && ag.days.length === 0, `agenda après « Annuler » : ${JSON.stringify(ag)}`);
  });
  await s.step("déplacée pour de bon : « Fermer » ; repos aujourd'hui, la carte dit où la séance est partie et propose de la déplacer encore", async () => {
    await cantToday(s);
    const m = await s.sheetOpen(/Déplacer la séance/);
    await m.locator("button.mv-day").nth(1).click();
    const r = await s.sheetOpen(/Prévenir Léa/);
    await s.tap(/^Fermer$/, r);
    await s.sheetClosed();
    // Pas encore de séance faite : la carte « Ta première séance, quand tu veux » ne repropose pas aujourd'hui ce qui vient d'être reporté.
    await s.notSee(/Ta première séance, quand tu veux/i, "la séance reportée est reproposée aujourd'hui (« Ta première séance, quand tu veux »)");
    await s.see(/Repos aujourd'hui/);
    await s.see(/Séance [A-Z] déplacée (?:à|au) [a-zé]+\. Prochaine séance /, { msg: "la carte ne dit pas quelle séance est partie, ni où" });
    const menu = await heroMenu(s);
    ok(!/Pas possible aujourd'hui/.test(menu) && /Pas possible \S+/.test(menu), `« ⋯ » de la carte après le report : ${menu}`);
    await s.shot("3-apres");
  });
});

J("E57", "élève", "Feuille refermée puis navigation dans la foulée : l'écran demandé s'ouvre (la feuille qui vient de se fermer ne retient plus le retour)", { key: true }, async t => {
  await t.enterStudent();
  await t.step("Moi › Santé : « Ajouter une zone » ouvre la feuille", async () => {
    await t.go("#/eleve/sante");
    await t.tap(/^Ajouter une zone$/);
    await t.sheetOpen(/Ajouter une zone à ménager/);
  });
  await t.step("« Annuler », puis Aujourd'hui avant l'image suivante : Aujourd'hui s'ouvre, Santé ne revient pas", async () => {
    const hash = await t.page.evaluate(async () => {
      const b = [...document.querySelectorAll('[role="dialog"] button')].find(x => (x.textContent || "").trim() === "Annuler");
      if (!b) return "pas de bouton Annuler";
      /** @type {HTMLElement} */ (b).click();
      // La feuille est rendue fermée (microtâche) ; ses effets de fin n'ont pas encore tourné (après l'image).
      for (let i = 0; i < 3; i++) await new Promise(r => queueMicrotask(() => r(null)));
      location.hash = "/eleve";
      return location.hash;
    });
    ok(hash === "#/eleve", `adresse juste après la navigation : ${hash}`);
    await t.settle();
    await t.see(/Bon(?:jour|soir)/, { msg: "Aujourd'hui ne s'ouvre pas : la navigation a été annulée par la feuille fermée" });
    await t.notSee(/Zones à ménager/, "l'écran Santé est revenu");
  });
});

J("E58", "élève", "« J'ai peur de mal faire » écrit à Léa : ni « Appeler le 15 » ni rappel d'urgence ; une douleur au genou garde le rappel santé (EN-02)", { key: true }, async t => {
  await t.enterStudent();
  /** Textes visibles du rappel sous le champ, et nombre de liens d'appel au 15 visibles. */
  const note = () => t.page.locator(".sb-composer-note").evaluateAll(els => els.filter(e => e.checkVisibility()).map(e => /** @type {HTMLElement} */ (e).innerText.replace(/\s+/g, " ")).join(" | "));
  const call15 = () => t.page.locator('a[href="tel:15"]').evaluateAll(els => els.filter(e => e.checkVisibility()).length);
  await t.step("onglet Léa : « J'ai peur de mal faire… » n'est pas une urgence", async () => {
    const fear = "J'ai peur de mal faire les exercices, je ne veux pas te décevoir";
    await t.tap(/^Messages(?:\W|$)/);
    await t.fill(/^Message à Léa/, fear);
    await t.tap(/^Envoyer à Léa$/);
    await t.see(fear);
    await t.page.waitForTimeout(400);
    ok(!(await call15()), `« Appeler le 15 » s'affiche après une peur de mal faire : ${await note()}`);
    const said = await note();
    ok(!/\ble 15\b|urgence/i.test(said), `rappel d'urgence après une peur de mal faire : ${said}`);
    await t.shot("peur-de-mal-faire");
  });
  await t.step("« J'ai mal au genou depuis hier soir » : le rappel santé reste (médecin)", async () => {
    const pain = "J'ai mal au genou depuis hier soir";
    await t.fill(/^Message à Léa/, pain);
    await t.tap(/^Envoyer à Léa$/);
    await t.see(pain);
    await t.page.waitForTimeout(400);
    const said = await note();
    ok(/médecin/.test(said), `pas de rappel santé après une douleur : ${said || "(rien)"}`);
  });
});

/** Pastille « Aujourd'hui » : son nombre (0 sans pastille). @param {any} u */
async function queueBadge(u) {
  const labels = await u.page.locator(`[aria-label^="Aujourd'hui"]`).evaluateAll(els => els.map(e => e.getAttribute("aria-label") || ""));
  const m = labels.map(a => a.match(/(\d+) à voir/)).find(Boolean);
  return m ? Number(m[1]) : 0;
}

/**
 * Ouvre la série de bilans et valide ceux d'avant Inès ; s'arrête sur le bilan d'Inès.
 * @param {any} u @returns {Promise<{ i: number, n: number }>}
 */
async function bilansToInes(u) {
  const bar = u.page.locator(BILANS).first();
  await bar.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("ligne « bilans à valider » absente"); });
  const n = Number(((await textOf(bar)).match(/(\d+) bilans? à valider/) || [])[1] || 0);
  ok(n >= 2, `seulement ${n} bilan(s) à valider`);
  await bar.click();
  for (let i = 1; i <= n; i++) {
    await u.see(new RegExp(`Bilan ${i} sur ${n}`));
    const name = (await u.page.locator(".ca-ck-body .h2, .ca-ck-body h2").first().innerText().catch(() => "")).trim();
    if (/^Inès(\s|$)/.test(name)) return { i, n };
    await u.page.waitForFunction(() => { const a = document.querySelector("textarea"); return !a || a.value.trim().length > 0; }, null, { timeout: 8000 }).catch(() => {});
    await u.tap(SEND);
  }
  throw new Check("pas de bilan d'Inès dans la série");
}

/** Valide les bilans restants, de `from` à `n`, puis attend l'écran de fin. @param {any} u @param {number} from @param {number} n */
async function bilansFinish(u, from, n) {
  for (let i = from; i <= n; i++) {
    await u.see(new RegExp(`Bilan ${i} sur ${n}`));
    await u.page.waitForFunction(() => { const a = document.querySelector("textarea"); return !a || a.value.trim().length > 0; }, null, { timeout: 8000 }).catch(() => {});
    await u.tap(SEND);
  }
  await u.see(new RegExp(`${n} bilans validés en`));
}

J("C32", "coach", "Bilan d'Inès et sa question restée ouverte (le mariage) : valider le bilan seul laisse la question dans la file ; « Répondre aussi à sa question » la ferme dans le même envoi (CR-03, CR-08)", { key: true }, async t => {
  await t.enterCoach();
  let at = { i: 0, n: 0 }, badge0 = 0;
  await t.step("la série s'arrête sur Inès : sa question (mariage) est en tête, avec « Répondre aussi à sa question »", async () => {
    await t.see(/Bon(?:jour|soir)/);
    badge0 = await queueBadge(t);
    await t.card(/Inès t'a écrit/).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de carte « Inès t'a écrit » dans la file au départ"); });
    at = await bilansToInes(t);
    await t.see(/Inès t'a aussi écrit/, { msg: "la question d'Inès n'est pas montrée dans son bilan" });
    await t.see(/mariage/);
    await t.see(/reste dans « Aujourd'hui »/, { msg: "rien ne dit que la question reste là si on ne répond qu'au bilan" });
    ok(await t.btn("Répondre aussi à sa question").isVisible(), "pas de bouton « Répondre aussi à sa question »");
    await t.shot("bilan-ines-question");
  });
  await t.step("valider le bilan seul : la question d'Inès n'est pas fermée", async () => {
    await t.page.waitForFunction(() => { const a = document.querySelector("textarea"); return !a || a.value.trim().length > 0; }, null, { timeout: 8000 }).catch(() => {});
    await t.tap(SEND);
    const l = await t.toast(/Bilan validé, réponse envoyée à Inès|Bilan d'Inès validé/);
    ok(!/sa question/.test(await textOf(l)), "le message dit que sa question a reçu une réponse");
    if (at.i < at.n) await bilansFinish(t, at.i + 1, at.n);
    else await t.see(new RegExp(`${at.n} bilans validés en`));
  });
  await t.step("retour à la file : « Inès t'a écrit » est toujours là, et la pastille n'a pas monté", async () => {
    await t.tap("Retour à Aujourd'hui");
    await t.see(/Bon(?:jour|soir)/);
    await t.card(/Inès t'a écrit/).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("la carte « Inès t'a écrit » a disparu alors que sa question n'a pas eu de réponse"); });
    const badge1 = await queueBadge(t);
    ok(badge1 < badge0, `pastille « Aujourd'hui » : ${badge0} au départ, ${badge1} après la série (elle doit baisser)`);
    const r = await t.saved("demo", w => {
      const ines = w.clients.find(c => c.firstName === "Inès");
      const coachMsgs = w.messages.filter(m => m.clientId === ines.id && m.from === "coach" && m.at > Date.now() - 5 * 60000);
      return { bilan: coachMsgs.filter(m => m.ref && m.ref.type === "bilan").length, other: coachMsgs.filter(m => !(m.ref && m.ref.type === "bilan")).length };
    });
    ok(r.bilan === 1 && r.other === 0, `messages du coach à Inès enregistrés : ${JSON.stringify(r)}`);
  });
  const s = await t.spawn("2e passage : ");
  t.current = s;
  const answer = "Pour le mariage, profite ! Mange normalement ce jour-là, et on reprend le plan dimanche.";
  await s.step("2e passage : « Répondre aussi à sa question », la réponse part avec la validation", async () => {
    await s.enterCoach();
    await s.see(/Bon(?:jour|soir)/);
    at = await bilansToInes(s);
    await s.tap("Répondre aussi à sa question");
    await s.fill(/^Ta réponse à la question d'Inès/, answer);
    await s.page.waitForFunction(() => { const a = document.querySelector("textarea"); return !a || a.value.trim().length > 0; }, null, { timeout: 8000 }).catch(() => {});
    await s.tap(SEND);
    await s.toast(/Bilan validé, réponses au bilan et à sa question envoyées à Inès|Bilan validé, réponse à sa question envoyée à Inès/);
    if (at.i < at.n) await bilansFinish(s, at.i + 1, at.n);
    else await s.see(new RegExp(`${at.n} bilans validés en`));
  });
  await s.step("la question est fermée : plus de carte « Inès t'a écrit », la réponse est dans son fil", async () => {
    await s.tap("Retour à Aujourd'hui");
    await s.see(/Bon(?:jour|soir)/);
    await s.noCard(/Inès t'a écrit/, "la carte « Inès t'a écrit » reste après la réponse à sa question");
    const r = await s.saved("demo", (w, a) => {
      const ines = w.clients.find(c => c.firstName === "Inès");
      const m = w.messages.filter(x => x.clientId === ines.id && x.from === "coach" && x.text === a);
      return { n: m.length, bilanRef: m.some(x => x.ref && x.ref.type === "bilan") };
    }, answer);
    ok(r.n === 1 && !r.bilanRef, `réponse à la question d'Inès enregistrée : ${JSON.stringify(r)}`);
    await s.shot("file-apres-reponse-ines");
  });
});

J("C33", "coach", "Invitation comptée à l'arrivée, aperçu sans effet, forfait dit pareil partout (CR-04, CR-05, CR-09, CR-10, CR-17, CR-19)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 }); // les montants de la démo suivent le jour
  await t.enterCoach();
  const pick = (/** @type {string} */ s, /** @type {RegExp} */ re) => (s.match(re) || [""])[0];
  const flat = (/** @type {string} */ s) => s.replace(/\n+/g, " | ");
  /** Tout ce que disent Paiements (Sophie ouverte), « Chiffres du mois » et « Seuils de l'année ». */
  const activity = async () => {
    let all = "";
    for (const [to, seen] of /** @type {[string, RegExp][]} */ ([["", /ce mois-ci/], ["/mois", /Attendu ce mois/], ["/seuils", /avant le seuil/]])) {
      await t.go(`#/coach/activite${to}`);
      await t.see(seen);
      const pack = t.page.locator(".cc-pack button[aria-expanded=false]").filter({ hasText: /Sophie/ });
      if (!to && await pack.count()) { await pack.click(); await t.page.waitForTimeout(500); }
      all += ` | ${flat(await t.text())}`;
    }
    return all;
  };
  let nadiaId = "", share = "";
  await t.step("Activité au départ : 1 620 € attendus, 18 élèves actifs, projection « retard compris », forfait de Sophie daté par l'agenda", async () => {
    const a = await activity();
    ok(/Attendu ce mois \| 1 620 €/.test(a), `attendu au départ : ${pick(a, /Attendu ce mois[^|]*\|[^|]*/)}`);
    ok(/Élèves actifs \| 18\b/.test(a), `élèves actifs au départ : ${pick(a, /Élèves actifs[^|]*\|[^|]*/)}`);
    ok(/Fin 2026 : environ 32 000 € si tout ce qui est attendu est payé, retard compris\./.test(a), `projection : ${pick(a, /(Fin 2026|À ce rythme)[^|]*/)}`);
    ok(/Forfait : 2 séances restantes \| 8 séances décomptées sur 10 · dernière séance prévue sam\. 26 déc\./.test(a), `forfait de Sophie dans Paiements : ${pick(a, /Sophie[^|]*\|[^|]*\|[^|]*/)}`);
    const tnum = await t.page.evaluate(() => { const el = document.querySelector(".cc-act"); return el ? getComputedStyle(el).fontVariantNumeric : ""; });
    ok(tnum === "tabular-nums", `chiffres de l'écran Activité : ${tnum || "?"}`);
  });
  await t.step("inviter Nadia : la version découverte (20 min, 3 exercices) et l'échéance « le jour où Nadia commence » dites avant de créer", async () => {
    await t.tap(/^Élèves$/);
    await t.tap(/^Ajouter un élève$/);
    await t.fill(/^Prénom/, "Nadia");
    await t.tap(/^Plus d'options/);
    await t.see(/La première séance de Nadia sera une version découverte : 20 min, l'échauffement puis 3 exercices de deux séries\./);
    await t.see(/Première échéance le jour où Nadia commence, puis chaque mois\. Rien n'est dû avant\./);
    await t.tap(/^Créer son lien$/);
    await t.page.waitForFunction(() => /inviter\?eleve=/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'écran de partage ne s'ouvre pas"); });
    share = await t.page.evaluate(() => location.hash);
    nadiaId = await t.page.evaluate(() => decodeURIComponent(location.hash.split("eleve=")[1].split("&")[0]));
  });
  await t.step("aperçu « Ce que reçoit Nadia » : on va au bout de son arrivée dedans, on ferme, rien n'est gardé", async () => {
    const me0 = await t.world(w => w.me.clientId);
    await t.tap(/^Voir ce que reçoit Nadia/);
    const sh = t.sheet();
    await sh.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("l'aperçu ne s'ouvre pas dans une feuille"); });
    await sh.getByText(/t'invite sur Élan/).first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    const txt = await textOf(sh);
    ok(/Ce que reçoit Nadia/.test(txt) && /t'invite sur Élan/.test(txt), `aperçu : ${txt.slice(0, 160)}`);
    ok(/rien n'est gardé/.test(txt), "l'aperçu ne dit pas que rien n'y est gardé");
    ok((await t.page.evaluate(() => location.hash)) === share, "l'adresse change à l'ouverture de l'aperçu");
    // Le coach essaie tout : il va au bout de l'arrivée de Nadia, dans l'aperçu (prénom, santé « Non » partout, « C'est parti »).
    const inSheet = async (/** @type {RegExp} */ re) => {
      const b = sh.getByRole("button", { name: re }).locator("visible=true").first();
      await b.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`aperçu : bouton introuvable : ${re}`); });
      await b.click();
    };
    await inSheet(/^Commencer$/);
    await inSheet(/^Continuer$/);
    const groups = sh.locator(".sc-hq");
    await groups.first().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("aperçu : pas de questionnaire santé"); });
    const nq = await groups.count();
    for (let i = 0; i < nq; i++) await groups.nth(i).getByRole("button", { name: "Non", exact: true }).click();
    await inSheet(/^Continuer$/);
    await inSheet(/^J'ai lu, continuer$/);
    await inSheet(/^C'est parti$/);
    await t.page.waitForFunction(async id => {
      const { store } = await import(`${location.pathname.replace(/[^/]*$/, "")}src/lib/store.js`);
      const c = store.get().clients.find(x => x.id === id);
      return !!(c && c.invite && c.invite.joinedAt);
    }, nadiaId, { timeout: 8000 }).catch(() => { throw new Check("aperçu : l'arrivée de Nadia ne va pas au bout dans l'aperçu (test impossible)"); });
    await t.shot("apercu-au-bout");
    await t.tap(/^Fermer l'aperçu$/, sh);
    await t.page.waitForFunction(() => !document.querySelector(".sheet[role=dialog]"), null, { timeout: 5000 }).catch(() => { throw new Check("l'aperçu ne se ferme pas"); });
    ok((await t.page.evaluate(() => location.hash)) === share, "on ne revient pas sur l'invitation à la fermeture de l'aperçu");
    await t.see(/Envoie ce lien à Nadia/, { msg: "le lien n'est plus à envoyer après l'aperçu" });
    const r = await t.world((w, id) => { const c = w.clients.find(x => x.id === id); return { joined: !!(c && c.invite && c.invite.joinedAt), me: w.me.clientId }; }, nadiaId);
    ok(!r.joined, "l'aperçu a accepté l'invitation de Nadia pour de vrai");
    ok(r.me === me0, `élève affiché dans l'espace élève de la démo changé par l'aperçu : ${r.me} au lieu de ${me0}`);
  });
  await t.step("les chiffres ne bougent pas tant que Nadia n'est pas arrivée : Activité, Élèves, Moi", async () => {
    const a = await activity();
    ok(/Attendu ce mois \| 1 620 €/.test(a) && /Élèves actifs \| 18\b/.test(a), `Activité après l'invitation : ${pick(a, /Attendu ce mois[^|]*\|[^|]*/)} · ${pick(a, /Élèves actifs[^|]*\|[^|]*/)}`);
    ok(/1 invitation en attente · 150 €\/mois, comptée à l'arrivée de Nadia\./.test(a), "Activité ne dit pas l'invitation à part");
    await t.tap(/^Élèves$/);
    await t.see(/18 élèves suivis · 1 invitation en attente/i);
    await t.go("#/coach/moi/profil");
    await t.see(/Coach · 18 élèves actifs/);
  });
  await t.step("« Nadia a commencé : démarrer le suivi » : Annuler remet tout, refaire compte Nadia partout", async () => {
    await t.go(`#/coach/eleve/${encodeURIComponent(nadiaId)}`);
    await t.tap(/^Nadia a commencé : démarrer le suivi$/);
    await t.undoToast(/Suivi de Nadia démarré : programme et première échéance aujourd'hui\./);
    let a = await activity();
    ok(/Attendu ce mois \| 1 620 €/.test(a) && /Élèves actifs \| 18\b/.test(a), "« Annuler » ne remet pas les chiffres d'avant");
    await t.go(`#/coach/eleve/${encodeURIComponent(nadiaId)}`);
    await t.tap(/^Nadia a commencé : démarrer le suivi$/);
    await t.toast(/Suivi de Nadia démarré/);
    a = await activity();
    ok(/Attendu ce mois \| 1 770 €/.test(a) && /Élèves actifs \| 19\b/.test(a) && !/invitation en attente/.test(a), `après le démarrage : ${pick(a, /Attendu ce mois[^|]*\|[^|]*/)} · ${pick(a, /Élèves actifs[^|]*\|[^|]*/)}`);
  });
  await t.step("absence de Sophie décomptée : la file, Activité, le renouvellement et la fiche disent la même chose", async () => {
    await t.tap(/^Aujourd'hui/);
    await t.openCard(/Sophie : séance .* pas notée/);
    const said = (await t.cardSays(t.card(/Sophie : séance .* pas notée/))).replace(/\s+/g, " ");
    ok(/2 séances restantes sur 10/.test(said), `carte d'absence : ${said.slice(0, 220)}`);
    await t.cardMore(/Sophie : séance .* pas notée/, /^Décompter du forfait$/);
    const a = await activity();
    ok(/Forfait : 1 séance restante \| 9 séances décomptées sur 10 \(dont 1 absence\) · dernière séance prévue mer\. 23 déc\./.test(a), `Paiements après le décompte : ${pick(a, /Sophie[^|]*\|[^|]*\|[^|]*/)}`);
    await t.go("#/coach/activite");
    const sc = t.page.locator(".cc-pack").filter({ hasText: /Sophie/ });
    await t.tap(/^Sophie Laurent/, sc);
    await t.tap(/^Renouveler le forfait$/, sc);
    const rs = (await textOf(t.sheet())).replace(/\s+/g, " ");
    ok(/Forfait actuel : 9 séances décomptées sur 10 \(dont 1 absence\), depuis le sam\. 21 nov\./.test(rs), `renouvellement : ${rs.slice(0, 200)}`);
    await t.tap(/^Annuler$/, t.sheet()).catch(() => {});
    const sophieId = await t.world(w => w.clients.find(c => c.firstName === "Sophie").id);
    await t.go(`#/coach/eleve/${encodeURIComponent(sophieId)}`);
    await t.ficheTab("Paiements");
    await t.see(/Séances décomptées\s*9 sur 10\s*1 séance restante · 1 absence décomptée/, { msg: "la fiche de Sophie ne dit pas « 9 sur 10 · 1 séance restante · 1 absence décomptée »" });
    await t.shot("fiche-sophie-forfait");
  });
});

/* ============== Persona v2 : novice peureuse et coach exigeant, sur une semaine datée (iPhone SE compris) ============== */

/** Lundi 21 décembre 2026, 9 h 30 : la date fixe des parcours qui suivent une semaine précise (E59, C34, E60). */
const MONDAY_0930 = new Date("2026-12-21T09:30:00+01:00");

/**
 * Léa invite Emma (« Full body débutant », niveau Essentiel) ; Emma la rejoint lundi 21 décembre à 9 h 30 sur un
 * téléphone neuf (horloge posée avant toute page), avec les réponses santé `answers` (« Non » partout sinon) et les
 * zones `zones`. → { s : le téléphone d'Emma, sur Aujourd'hui (devenu le téléphone courant), welcome : texte de
 * « Bienvenue, Emma ! » }.
 * @param {any} t @param {{ answers?: string[]|null, zones?: string[] }} [o]
 */
async function emmaJoins(t, { answers = null, zones = [] } = {}) {
  await t.page.clock.install({ time: MONDAY_0930 });
  let inv = { link: "", cid: "" };
  await t.step("Léa invite Emma (Full body débutant, niveau Essentiel)", async () => {
    await t.enterCoach();
    inv = await makeInvite(t, "Emma", { program: "Full body débutant" });
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: MONDAY_0930 });
  let welcome = "";
  await s.step("lundi 9 h 30 : Emma rejoint par le lien", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    welcome = await joinFlow(s, { coach: "Léa", first: "Emma", answers, zones });
  });
  return { s, welcome };
}

/**
 * « Prévenir Léa » (ou « Envoyer le résumé à Léa ») sur le téléphone d'un élève invité : la feuille, le message déjà écrit, et à qui
 * partent le SMS, WhatsApp et l'appel. `close` la referme. @param {any} s @param {RegExp} name @param {string} coach
 */
async function tellSheet(s, name, coach) {
  await s.tap(name);
  const k = await s.sheetOpen(name);
  const msg = await plain(k.getByRole("textbox", { name: `Message pour ${coach}` }).inputValue());
  const href = async (/** @type {RegExp} */ re) => decodeURIComponent(String((await k.getByRole("link", { name: re }).count()) ? await k.getByRole("link", { name: re }).first().getAttribute("href") : ""));
  return { k, msg, sms: await plain(href(/SMS/)), wa: await plain(href(/WhatsApp/)), call: await href(/^Appeler/),
    close: async () => { await s.tap(/^Fermer$/, k); await s.sheetClosed(); } };
}

/** Texte visible d'une feuille, espaces repliés. @param {any} loc */
const flatOf = async loc => (await textOf(loc)).replace(/\s+/g, " ").trim();

J("E59", "élève", "Novice qui ne sait pas pour son genou : séance découverte ménagée avec des exercices simples, « Remettre » un changement, « J'ai mal » 5/10 → séance prudente puis arrêtée, peur ≠ urgence (EN-03, EN-07, EN-09)", { key: true, se: true }, async t => {
  const { s } = await emmaJoins(t, { answers: ["Non", "Non", "Non", "Je ne sais pas", "Non", "Non", "Je ne sais pas"], zones: ["Genou"] });
  await s.step("« Une autre raison ? Je ne sais pas » : séances douces, dites comme telles, jusqu'à « J'en ai parlé » (ELV-06)", async () => {
    await s.see(/À voir avec un professionnel de santé/);
    await s.see(/tes séances restent douces/);
    const all = await s.text();
    ok(!/version découverte/i.test(all), "une version découverte annoncée alors que la séance reste douce");
    await s.tap(/^J'en ai parlé$/);
    await s.tap(/^Oui, j'en ai parlé$/);
    await s.toast(/C'est noté/);
  });
  await s.step("Aujourd'hui : première séance en version découverte, 20 min, 3 exercices", async () => {
    await s.see(/première séance · version découverte/i);
    await s.see(/20 min · 3 exercices \+ échauffement/);
  });
  await s.step("aperçu : le genou est ménagé par des exercices simples, l'alternative de Léa d'abord ; jamais un squat, une fente ou un exercice sur une jambe", async () => {
    await openPreview(s);
    await s.see(/20 min · 3 exercices \+ échauffement/);
    await s.tap(/^Adaptée pour toi : \d+ changements?/);
    await s.see(/Genou à ménager : Squat goblet → Pont fessier, l'alternative prévue par Léa\./, { msg: "l'alternative de Léa n'est pas choisie pour le genou" });
    const prog = await textOf(s.page.locator("section[aria-label=Exercices]").first());
    ok(prog.length > 40, "pas de liste des exercices dans l'aperçu");
    ok(!/squat|fente|hip thrust|une jambe|presse|leg extension|montée sur|saut/i.test(prog), `au programme, avec un genou à ménager : ${prog.replace(/\s+/g, " ").slice(0, 400)}`);
    ok((prog.match(/2 séries de/g) || []).length === 3, `version découverte : pas 3 exercices de 2 séries : ${prog.replace(/\s+/g, " ").slice(0, 400)}`);
    await s.shot("apercu-genou");
    await startToday(s);
  });
  await s.step("échauffement, puis l'exercice 1 sur 3 (le Pont fessier de Léa), puis le 2 sur 3", async () => {
    await s.see(/échauffement/);
    await warmDone(s);
    const ex1 = await nextExercise(s);
    ok(ex1 === "Pont fessier", `premier exercice : « ${ex1} » au lieu du Pont fessier prévu par Léa`);
    await s.see(/exercice 1 sur 3/);
    await moreRun(s, /^Passer à la suite/);
    await s.see(/exercice 2 sur 3/);
  });
  await s.step("« Remplacer » les pompes : la liste écarte ce qui sollicite le genou ; « Pompes contre le mur », puis « Quitter »", async () => {
    await moreRun(s, /^Remplacer Pompes mains surélevées/);
    const sh = s.sheet();
    await sh.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("la feuille « Remplacer » ne s'ouvre pas"); });
    await sh.getByText(/Pompes contre le mur/).first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
    const txt = await flatOf(sh);
    ok(/Sans les exercices qui sollicitent : genou\./.test(txt), `la feuille ne dit pas qu'elle écarte le genou : ${txt.slice(0, 300)}`);
    await sh.locator("button.row, .list button").filter({ hasText: /Pompes contre le mur/ }).first().click();
    await s.toast(/Pompes contre le mur à la place de Pompes mains surélevées\./);
    await s.tap(/^Quitter$/);
    const keep = s.btn(/^La garder pour plus tard$/);
    if (await keep.isVisible().catch(() => false)) await keep.click();
    await s.see(/Reprendre ta séance/);
  });
  await s.step("« Ton programme a changé » : un seul bouton, « Remettre « Pompes mains surélevées » » ; les changements pour le genou se lisent sans bouton", async () => {
    await s.tap(/^Ton programme a changé/);
    const sec = await s.sheetOpen(/^Ce qui a changé$/);
    const more = sec.getByRole("button", { name: /^Tout voir \(\d+\)$/ });
    if (await more.count()) await more.first().click();
    const txt = await flatOf(sec);
    ok(/Pompes mains surélevées → Pompes contre le mur/.test(txt), `« Ce qui a changé » : ${txt.slice(0, 300)}`);
    ok(/Squat goblet → Pont fessier Genou à ménager/.test(txt), `les changements pour le genou ne sont pas dits : ${txt.slice(0, 300)}`);
    const btns = await sec.getByRole("button").evaluateAll(bs => bs.filter(b => b.checkVisibility()).map(b => (/** @type {HTMLElement} */ (b).innerText || "").replace(/[\u00a0\u202f]/g, " ").trim()));
    const undo = btns.filter(x => x && !/^(Tout voir \(\d+\)|Moins)$/.test(x));
    ok(undo.length === 1 && undo[0] === "Remettre « Pompes mains surélevées »", `boutons de « Ce qui a changé » : ${undo.join(" | ") || "(aucun)"}`);
    await s.tap(/^Remettre « Pompes mains surélevées »$/, sec);
    await s.toast(/« Pompes mains surélevées » revient dans ta séance\./);
    await s.see(/annulée/);
    await s.shot("ce-qui-a-change");
    await s.tap(/^Fermer$/, sec);
    await s.sheetClosed();
    await s.notSee(/Ton programme a changé/, "la ligne reste une fois les changements lus");
  });
  await s.step("reprendre ; « J'ai mal » au genou 5/10 → séance prudente (2 séries, sans ajouter de poids), signes d'alerte dits ; « Arrêter la séance »", async () => {
    await s.tap(/^Reprendre$/);
    await s.page.locator(".sa-head").waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("la séance ne reprend pas"); });
    await s.tap(/^J'ai mal$/);
    const sh = s.sheet();
    await sh.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("la feuille « J'ai mal » ne s'ouvre pas"); });
    await sh.getByRole("button", { name: "Genou", exact: true }).click();
    await sh.getByRole("button", { name: /^5 sur 10/ }).first().click();
    await s.tap(/^Signaler$/, sh);
    await s.see(/Séance prudente aujourd'hui, pour ménager ton genou/);
    await s.see(/on garde 2 séries par exercice, sans ajouter de poids aujourd'hui/);
    await s.see(/Arrête et fais-toi examiner si la douleur augmente, si ça gonfle, si ça bloque/);
    await s.see(/Léa ne reçoit pas ce que tu notes sur ce téléphone/, { msg: "la séance prudente ne dit pas que Léa ne reçoit rien (téléphone invité)" });
    await s.shot("douleur-5");
    await s.tap(/^Arrêter la séance$/);
    await s.see(/Séance arrêtée en route/);
  });
  await s.step("fil : « j'ai peur de mal faire » rassure sans le 15 ; « mon genou gonfle » garde le repère médecin, sans le 15 (NE-08)", async () => {
    const note = () => s.page.locator(".sb-composer-note").evaluateAll(els => els.filter(e => e.checkVisibility()).map(e => /** @type {HTMLElement} */ (e).innerText.replace(/\s+/g, " ")).join(" | "));
    const call15 = () => s.page.locator('a[href="tel:15"]').evaluateAll(els => els.filter(e => e.checkVisibility()).length);
    await s.tap(/^Messages(?:\W|$)/);
    const fear = "J'ai peur de mal faire, je débute complètement";
    await s.fill(/^Message à Léa/, fear);
    await s.tap(/^Envoyer à Léa$/);
    await s.see(fear);
    await s.page.waitForTimeout(400);
    ok(!(await call15()), `« Appeler le 15 » après une peur de mal faire : ${await note()}`);
    ok(/Avoir peur au début, c'est normal/.test(await note()), `pas de mot rassurant après une peur : ${(await note()) || "(rien)"}`);
    await s.shot("fil-peur");
    const pain = "Mon genou gonfle depuis la séance";
    await s.fill(/^Message à Léa/, pain);
    await s.tap(/^Envoyer à Léa$/);
    await s.see(pain);
    await s.page.waitForTimeout(400);
    const said = await note();
    ok(/médecin/.test(said) && /Ce qui doit t'alerter/.test(said) && !(await call15()), `après « mon genou gonfle » : ${said || "(rien)"} (liens 15 : ${await call15()})`);
  });
});

J("C34", "coach", "Semaine d'un élève lisible et juste, même sur iPhone SE : semaine suivante, séance déplacée, présentiel qui suit sa séance, rythme libre sans « Déplacer », suivi en pause, invitation en version découverte (CR-11, CR-12, CR-13, CR-15, CR-16)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  /** Lignes visibles de l'agenda de la fiche, et si le nom de séance ou « Déplacée … » est coupé. */
  const rows = () => t.page.evaluate(() => [...document.querySelectorAll("ul.ca-agenda > li")].filter(li => /** @type {HTMLElement} */ (li).offsetParent).map(li => {
    const cut = el => !!el && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    return { text: /** @type {HTMLElement} */ (li).innerText.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim(), cut: cut(li.querySelector(".ca-day-what > span")) || cut(li.querySelector(".ca-moved")) };
  }));
  /** Pastilles de la semaine affichée : nom de la liste et de chaque jour. */
  const dots = () => t.page.evaluate(() => {
    const l = [...document.querySelectorAll("[role=list][aria-label^='Semaine']")].find(x => /** @type {HTMLElement} */ (x).offsetParent);
    return l ? { label: l.getAttribute("aria-label") || "", days: [...l.querySelectorAll("[role=listitem]")].map(x => x.getAttribute("aria-label") || "") } : null;
  });
  const show = (/** @type {{text: string, cut: boolean}[]} */ rs) => rs.map(r => r.text + (r.cut ? " [COUPÉ]" : "")).join(" | ");
  const day = (/** @type {{text: string, cut: boolean}[]} */ rs, /** @type {RegExp} */ re) => rs.find(r => re.test(r.text));
  const moves = () => t.page.locator("button.ca-move").locator("visible=true");
  await t.step("Julie › Aujourd'hui : sept jours lisibles, aucune ligne coupée", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Semaine");
    const rs = await rows();
    ok(rs.length === 7, `${rs.length} jours dans la semaine de Julie : ${show(rs)}`);
    ok(!rs.some(r => r.cut), `ligne coupée : ${show(rs)}`);
    ok(/^lun\. 21 déc\. Séance [A-C] Aujourd'hui$/.test(rs[0].text), `lundi : ${rs[0].text}`);
  });
  await t.step("« La suivante » : « Semaine prochaine », du lundi 28 au dimanche 3, sans pastille « aujourd'hui » ; « Cette semaine » revient", async () => {
    await t.tap(/^La suivante$/);
    const d = await dots();
    ok(d && /^Semaine prochaine/.test(d.label), `pastilles de la semaine suivante : ${d ? d.label : "(absentes)"}`);
    ok(d && !d.days.some(x => /aujourd'hui/.test(x)), `une pastille « aujourd'hui » la semaine prochaine : ${d && d.days.join(" | ")}`);
    const rs = await rows();
    ok(rs.length === 7 && /^lun\. 28 déc\./.test(rs[0].text) && /^dim\. 3 janv\./.test(rs[6].text), `semaine suivante : ${show(rs)}`);
    ok(!rs.some(r => r.cut), `ligne coupée : ${show(rs)}`);
    await t.tap(/^Cette semaine$/);
    const back = await rows();
    ok(/^lun\. 21 déc\./.test(back[0].text), `« Cette semaine » : ${back[0] && back[0].text}`);
  });
  let name = "";
  await t.step("déplacer la séance du jour au jour conseillé : « Déplacée d'aujourd'hui » à l'arrivée, rien de coupé", async () => {
    const mv = moves().first();
    await mv.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de bouton « Déplacer » sur la séance du jour"); });
    const aria = (await mv.getAttribute("aria-label")) || "";
    ok(/^Déplacer .+ d'aujourd'hui$/.test(aria), `premier « Déplacer » : « ${aria} »`);
    name = aria.replace(/^Déplacer /, "").replace(/ d'aujourd'hui$/, "");
    await mv.click();
    const sh = await t.sheetOpen(/Déplacer la séance/);
    await sh.locator("button.mv-day.best").first().click();
    await t.toast(new RegExp(`${reEsc(name)} : déplacée à demain\\.`));
    const rs = await rows();
    ok(!rs.some(r => r.cut), `ligne coupée après le déplacement : ${show(rs)}`);
    ok(new RegExp(`^lun\\. 21 déc\\. ${reEsc(name)} Déplacée à demain`).test(rs[0].text), `lundi après le déplacement : ${rs[0].text}`);
    const to = day(rs, /^mar\. 22 déc\./);
    ok(!!to && new RegExp(`${reEsc(name)} Déplacée d'aujourd'hui Prévue$`).test(to.text), `mardi après le déplacement : ${to && to.text}`);
    await t.shot("julie-deplacee");
  });
  await t.step("Mehdi (hybride, présentiel le samedi) : la séance de samedi va au vendredi et y reste en présentiel ; samedi ne l'est plus", async () => {
    await t.openClient("Mehdi");
    await t.ficheTab("Semaine");
    let rs = await rows();
    const sat = day(rs, /^sam\. 26 déc\./);
    ok(!!sat && /Présentiel/.test(sat.text), `samedi de Mehdi : ${sat && sat.text}`);
    ok(!rs.some(r => r.cut), `ligne coupée : ${show(rs)}`);
    const labels = await moves().evaluateAll(bs => bs.map(b => b.getAttribute("aria-label") || ""));
    const i = labels.findIndex(l => / de samedi$/.test(l));
    ok(i >= 0, `pas de « Déplacer » sur la séance de samedi : ${labels.join(" | ")}`);
    await moves().nth(i).click();
    const sh = await t.sheetOpen(/Déplacer la séance/);
    const txt = await flatOf(sh);
    ok(/Rendez-vous en présentiel : il reste en présentiel le jour choisi\./.test(txt), `la feuille ne dit pas que le présentiel suit la séance : ${txt.slice(0, 260)}`);
    await sh.locator("button.mv-day").filter({ hasText: /ven\.\s25\sdéc\./ }).first().click();
    await t.toast(/: déplacée à vendredi\./);
    rs = await rows();
    const fri = day(rs, /^ven\. 25 déc\./);
    ok(!!fri && /Déplacée de samedi Présentiel Prévue$/.test(fri.text), `vendredi après le déplacement : ${fri && fri.text}`);
    const sat2 = day(rs, /^sam\. 26 déc\./);
    ok(!!sat2 && /Déplacée à vendredi/.test(sat2.text) && !/Présentiel/.test(sat2.text), `samedi après le déplacement : ${sat2 && sat2.text}`);
    ok(!rs.some(r => r.cut), `ligne coupée après le déplacement : ${show(rs)}`);
    await t.shot("mehdi-presentiel");
  });
  await t.step("Martine (rythme libre) : « Suggérée », aucun « Déplacer », la phrase le dit ; côté élève aussi « Suggérée »", async () => {
    await t.openClient("Martine");
    await t.ficheTab("Semaine");
    const rs = await rows();
    ok(rs.some(r => /Suggérée$/.test(r.text)), `semaine de Martine : ${show(rs)}`);
    ok(!(await moves().count()), `« Déplacer » proposé en rythme libre (${await moves().count()})`);
    await t.see(/Rythme libre : Martine choisit ses jours \(2 séances par semaine\), rien à déplacer\./);
    await t.notSee(/Un empêchement \?/, "« Un empêchement ? » en rythme libre");
    await t.pickStudent("Martine");
    await t.tap(/^Séances$/);
    await t.see(/Suggérée/, { msg: "l'élève en rythme libre ne voit pas « Suggérée »" });
    await t.toCoach();
  });
  await t.step("Julie en pause : rien à déplacer, la phrase le dit ; la liste compte « 17 élèves suivis · 1 en pause »", async () => {
    await t.openClient("Julie");
    await t.tap(/^Plus d'actions$/);
    await t.tap(/^Mettre en pause le suivi/, t.sheet());
    const sh = await t.sheetOpen(/Mettre en pause le suivi/);
    await t.tap(/^Mettre en pause$/, sh);
    await t.sheetClosed();
    await t.ficheTab("Semaine");
    await t.see(/Suivi en pause : rien n'est prévu d'ici la reprise, rien à déplacer\./);
    await t.notSee(/Un empêchement \?/, "« Un empêchement ? » pour un suivi en pause");
    ok(!(await moves().count()), `« Déplacer » proposé pendant la pause (${await moves().count()})`);
    await t.tap(/^Élèves$/);
    await t.see(/17 élèves suivis\s*·\s*1 en pause/i);
  });
  await t.step("inviter Nadia : sa fiche dit la version découverte (20 min au lieu de la séance entière) ; la liste ajoute « 1 invitation en attente »", async () => {
    const { cid } = await makeInvite(t, "Nadia");
    await t.go(`#/coach/eleve/${encodeURIComponent(cid)}`);
    await t.see(/Rien de prévu avant son arrivée/);
    await t.see(/sa première séance l'attend en version découverte, plus courte, car Nadia est au niveau Essentiel : Séance \w+ en 20 min au lieu de \d+ min \(un échauffement, puis 3 exercices\)\./);
    await t.shot("nadia-fiche");
    await t.tap(/^Élèves$/);
    await t.see(/17 élèves suivis\s*·\s*1 en pause\s*·\s*1 invitation en attente/i);
  });
});

J("E60", "élève", "Novice invitée qui ne peut pas lundi : « Demain » → message prêt pour Léa ; « Finalement, je la fais aujourd'hui » même après le message ; jeudi : rien n'est en retard, jamais « Pas faite » avant sa toute première séance (EN-06, EN-13, EN-14, EN-19)", { se: true }, async t => {
  const { s, welcome } = await emmaJoins(t);
  await s.step("Bienvenue puis Aujourd'hui : la première séance est courte (20 min, 3 exercices) et le dit", async () => {
    ok(/Version découverte · 20 min · 3 exercices \+ échauffement/.test(welcome.replace(/\s+/g, " ")), `« Bienvenue » : ${welcome.replace(/\s+/g, " ").slice(0, 300)}`);
    await s.see(/20 min · 3 exercices \+ échauffement/);
    await s.see(/Ta première séance, en version découverte : 5 min pour te dérouiller, puis 3 exercices, 20 min en tout\./);
  });
  const prevenir = async () => {
    await cantToday(s);
    const sh = await s.sheetOpen(/Déplacer la séance/);
    await sh.getByRole("button", { name: /^Demain/ }).first().click();
    await s.toast(/Séance A : déplacée à demain\./);
    return s.sheetOpen(/Prévenir Léa/);
  };
  await s.step("« Pas possible aujourd'hui ? » → « Demain » : un message prêt pour Léa, avec les deux dates", async () => {
    const sh = await prevenir();
    // La feuille apparaît en fondu : son message est écrit à l'image suivante.
    let msg = "";
    for (let i = 0; i < 20 && !msg; i++) { msg = await plain(sh.getByRole("textbox").first().inputValue().catch(() => "")); if (!msg) await new Promise(r => setTimeout(r, 100)); }
    ok(/^Bonjour Léa, c'est Emma\. J'ai changé le jour de ma séance \(Séance A\) : je la ferai mardi 22 décembre au lieu de lundi 21 décembre\.$/.test(msg.replace(/[\u00a0\u202f]/g, " ")), `message pour Léa : « ${msg} »`);
    ok(/Léa ne reçoit rien d'ici/.test(await flatOf(sh)), "la feuille ne dit pas que Léa ne reçoit rien");
    await s.shot("prevenir-lea");
  });
  await s.step("huit secondes plus tard (le message « Annuler » est parti) : « Finalement, je la fais aujourd'hui » remet la séance", async () => {
    await s.page.clock.runFor(8000);
    const back = s.sheet().getByRole("button", { name: /^Finalement, je la fais aujourd'hui$/ });
    await back.waitFor({ state: "visible", timeout: 4000 }).catch(() => { throw new Check("« Finalement, je la fais aujourd'hui » a disparu"); });
    await back.click();
    await s.toast(/Séance A : remise à aujourd'hui\./);
    await s.sheetClosed();
    await s.see(/première séance · version découverte/i);
    ok(/Pas possible aujourd'hui/.test(await heroMenu(s)), "la séance remise à aujourd'hui ne peut plus se reporter");
  });
  await s.step("nouveau report à demain, puis « Fermer »", async () => {
    const sh = await prevenir();
    await s.tap(/^Fermer$/, sh);
    await s.sheetClosed();
  });
  await s.step("jeudi (horloge avancée) : « Bon retour » sans « on reprend » ; la première séance est prévue demain ; Séances : rien de « Pas faite »", async () => {
    await s.idle();
    await s.page.clock.setSystemTime(new Date("2026-12-24T09:30:00+01:00"));
    await s.page.reload();
    await s.settle();
    await s.see(/Bon retour, Emma\. Rien n'est en retard : on commence en douceur\./, { msg: "jeudi, la bannière de retour ne dit pas « Rien n'est en retard : on commence en douceur »" });
    await s.notSee(/on reprend/, "« on reprend » à une élève qui n'a jamais commencé");
    await s.see(/Ta première séance\s+Prévue demain ; tu peux aussi la faire maintenant\./);
    await s.shot("jeudi");
    await s.tap(/^Séances$/);
    await s.see(/2 séances possibles/);
    await s.notSee(/\b0 séance/, "un « 0 séance » à une élève qui n'a pas commencé");
    await s.notSee(/Pas faite|Manquée/, "« Pas faite » ou « Manquée » avant la toute première séance");
    await s.see(/version découverte/);
  });
});

J("C35", "coach", "Bilans au pouce : le message « Bilan validé » ne couvre ni la barre ni « Envoyer à … », un double toucher ne valide qu'un bilan, un « Annuler » tout juste arrivé ne prend pas le toucher ; records cités pareil sur la carte « Bravo », le mot « Féliciter », la fiche et le fil (NC-03, NC-04, NC-09)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  const head = () => flatOf(P.locator(".ca-ck-title").first());
  const who = async () => (await flatOf(P.locator(".ca-ck-name").first())).split(" ")[0];
  /** Prénoms des élèves dont le bilan est validé depuis l'entrée dans la démo. */
  const valid = () => t.world(w => w.checkins.filter(c => c.status === "valide" && c.validatedAt > Date.now() - 30 * 60000).map(c => (w.clients.find(x => x.id === c.clientId) || {}).firstName));
  /** Messages du coach envoyés depuis l'entrée dans la démo, pour un prénom. */
  const sentTo = (/** @type {string} */ first) => t.world((w, f) => { const c = w.clients.find(x => x.firstName === f); return c ? w.messages.filter(m => m.clientId === c.id && m.from === "coach" && m.at > Date.now() - 30 * 60000).length : -1; }, first);
  /** Place à l'écran de « Envoyer à … », du pied du bilan, du message et de son « Annuler ». */
  const geo = () => P.evaluate(() => {
    const r = (/** @type {Element|null|undefined} */ e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
    const btn = [...document.querySelectorAll(".ca-ck-foot button")].find(b => /^(Envoyer à |Valider sans répondre)/.test((/** @type {HTMLElement} */ (b)).innerText.trim()));
    const toast = [...document.querySelectorAll(".toasts .toast")].pop();
    const undo = toast && [...toast.querySelectorAll("button")].find(b => /Annuler/.test((/** @type {HTMLElement} */ (b)).innerText));
    return { btn: r(btn), foot: r(document.querySelector(".ca-ck-foot")), toast: r(toast), undo: r(undo), text: toast ? (/** @type {HTMLElement} */ (toast)).innerText.replace(/\s+/g, " ").trim() : "" };
  });
  const meets = (/** @type {any} */ a, /** @type {any} */ b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const rect = (/** @type {any} */ a) => (a ? `${Math.round(a.left)},${Math.round(a.top)}–${Math.round(a.right)},${Math.round(a.bottom)}` : "(absent)");
  let n = 0;
  await t.step("ouvrir la série de bilans", async () => {
    const bar = P.locator(BILANS).first();
    await bar.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("ligne « bilans à valider » absente"); });
    n = Number(((await textOf(bar)).match(/(\d+) bilans? à valider/) || [])[1] || 0);
    ok(n >= 4, `seulement ${n} bilan(s) à valider`);
    await bar.click();
    await t.see(new RegExp(`Bilan 1 sur ${n}`));
    await P.waitForTimeout(800); // le bilan qui arrive ignore les touchers un court instant (NC-04)
  });
  let second = "";
  await t.step("double toucher sur « Envoyer à … » à 150 ms : un seul bilan validé ; le suivant s'affiche et son élève ne reçoit rien", async () => {
    const first = await who();
    const b = await P.locator(".ca-ck-foot").getByRole("button", { name: SEND }).first().boundingBox();
    ok(!!b, "« Envoyer à … » sans place à l'écran");
    const x = /** @type {any} */ (b).x + /** @type {any} */ (b).width / 2, y = /** @type {any} */ (b).y + /** @type {any} */ (b).height / 2;
    await P.mouse.click(x, y);
    await P.waitForTimeout(150);
    await P.mouse.click(x, y);
    await P.waitForTimeout(900);
    ok(new RegExp(`^Bilan 2 sur ${n}$`).test(await head()), `après le double toucher : « ${await head()} » au lieu de « Bilan 2 sur ${n} »`);
    second = await who();
    const v = await valid();
    ok(v.length === 1 && v[0] === first, `bilans validés après le double toucher : ${JSON.stringify(v)} (attendu : ${first} seul)`);
    ok((await sentTo(second)) === 0, `${second} a reçu une réponse sans que son bilan soit lu`);
  });
  await t.step("le message « Bilan validé » ne couvre ni le pied du bilan ni « Envoyer à … » ; son « Annuler » n'est pas sous le pouce", async () => {
    const g = await geo();
    ok(/Bilan validé, réponse envoyée à .+\.\s*Annuler/.test(g.text), `message de validation : « ${g.text} »`);
    ok(!meets(g.toast, g.foot), `le message ${rect(g.toast)} couvre le pied du bilan ${rect(g.foot)}`);
    ok(!meets(g.toast, g.btn), `le message ${rect(g.toast)} couvre « Envoyer à … » ${rect(g.btn)}`);
    ok(!meets(g.undo, g.btn), `« Annuler » ${rect(g.undo)} tombe sur « Envoyer à … » ${rect(g.btn)}`);
    await t.shot("message-hors-du-pouce");
  });
  await t.step("1,2 s plus tard, toucher la droite de « Envoyer à … » valide le bilan suivant, jamais « Annuler »", async () => {
    await P.waitForTimeout(400);
    const b = await P.locator(".ca-ck-foot").getByRole("button", { name: SEND }).first().boundingBox();
    ok(!!b, "« Envoyer à … » sans place à l'écran");
    await P.mouse.click(/** @type {any} */ (b).x + /** @type {any} */ (b).width * 0.85, /** @type {any} */ (b).y + /** @type {any} */ (b).height / 2);
    await P.waitForTimeout(900);
    ok(new RegExp(`^Bilan 3 sur ${n}$`).test(await head()), `après le toucher : « ${await head()} » au lieu de « Bilan 3 sur ${n} »`);
    await t.notSee(/Annulé\./, "le toucher sur « Envoyer à … » a annulé le bilan d'avant");
    ok((await valid()).length === 2, `bilans validés : ${JSON.stringify(await valid())} (attendu : 2)`);
  });
  await t.step("« Annuler » visé 150 ms après son arrivée : le toucher passe dessous ; à 1,5 s : « Annulé. » et retour au bilan d'avant", async () => {
    await P.waitForTimeout(800);
    const third = await who();
    // Mesuré dans la page, à 150 ms de l'arrivée du message (la latence du pilote ne compte pas) : ce qu'un doigt
    // toucherait au centre de « Annuler ».
    await P.evaluate(() => {
      const box = document.querySelector(".toasts");
      const w = /** @type {any} */ (window);
      w.__c35 = null;
      if (!box) { w.__c35 = { err: "pas de pile de messages" }; return; }
      // Le nouveau message remplace celui du bilan d'avant (un seul « Annuler » à la fois) : on guette son arrivée.
      const mo = new MutationObserver(recs => {
        if (!recs.some(r => [...r.addedNodes].some(x => x instanceof HTMLElement && x.classList.contains("toast")))) return;
        mo.disconnect();
        const t0 = performance.now();
        setTimeout(() => {
          const toast = [...box.querySelectorAll(".toast")].pop();
          const undo = toast && [...toast.querySelectorAll("button")].find(b => /Annuler/.test((/** @type {HTMLElement} */ (b)).innerText));
          if (!undo) { w.__c35 = { err: "message sans « Annuler »" }; return; }
          const r = undo.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          w.__c35 = { ms: Math.round(performance.now() - t0), onUndo: !!hit && undo.contains(hit), held: box.classList.contains("held") };
        }, 150);
      });
      mo.observe(box, { childList: true });
    });
    await P.locator(".ca-ck-foot").getByRole("button", { name: SEND }).first().click();
    await t.toast(new RegExp(`Bilan validé, réponse envoyée à ${reEsc(third)}\\.`));
    await P.waitForFunction(() => !!(/** @type {any} */ (window).__c35), null, { timeout: 4000 }).catch(() => { throw new Check("mesure à 150 ms non faite"); });
    const m = await P.evaluate(() => (/** @type {any} */ (window).__c35));
    ok(!m.err, m.err);
    ok(m.ms < 400, `mesure faite trop tard (${m.ms} ms) : machine trop chargée, rien de conclu`);
    ok(m.held && !m.onUndo, `à ${m.ms} ms de son arrivée, un toucher au centre de « Annuler » le prendrait (pile ${m.held ? "" : "non "}retenue)`);
    ok(new RegExp(`^Bilan 4 sur ${n}$`).test(await head()), `après la validation : « ${await head()} »`);
    await P.waitForTimeout(1300);
    const toast = await t.toast(new RegExp(`Bilan validé, réponse envoyée à ${reEsc(third)}\\.`));
    await toast.getByRole("button", { name: /Annuler/ }).click();
    await t.toast(/Annulé/);
    await t.see(new RegExp(`Bilan 3 sur ${n}`), { msg: "« Annuler » ne ramène pas le bilan d'avant" });
    ok((await valid()).length === 2, `bilans validés après « Annuler » : ${JSON.stringify(await valid())} (attendu : 2)`);
  });
  await t.step("la carte « Bravo » de Karim cite chaque record battu hier", async () => {
    await t.tap(/^Fermer les bilans$/);
    await t.see(/Bon(?:jour|soir)/);
    const card = t.card(/Karim a battu/);
    await t.openCard(/Karim a battu/);
    await card.scrollIntoViewIfNeeded();
    const txt = (await t.cardSays(card)).replace(/\s+/g, " ");
    ok(/Karim a battu 2 records/.test(txt), `titre de la carte : ${txt.slice(0, 160)}`);
    ok(/2 records hier : squat barre 6 × 147,5 kg et soulevé de terre 7 × 195 kg\./.test(txt), `texte de la carte : ${txt.slice(0, 220)}`);
    await t.shot("bravo-karim");
  });
  await t.step("« Féliciter » : le mot préparé cite les deux records et part tel quel", async () => {
    let scope = await t.openCard(/Karim a battu/);
    if (!t.wide) { // grand écran : le mot est déjà prêt dans la colonne de droite
      await t.tap(/^Féliciter Karim$/, scope);
      scope = await t.sheetOpen(/Féliciter Karim/);
    }
    const area = scope.getByRole("textbox").first();
    await area.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de mot préparé pour féliciter Karim"); });
    await P.waitForFunction(el => !!el && /** @type {HTMLTextAreaElement} */ (el).value.trim().length > 10, await area.elementHandle(), { timeout: 6000 }).catch(() => {});
    const draft = await plain(area.inputValue());
    ok(/squat barre 6 × 147,5 kg/i.test(draft) && /soulevé de terre 7 × 195 kg/i.test(draft), `mot « Féliciter » : ${draft.slice(0, 220)}`);
    await t.tap(/^Envoyer/, scope);
    await t.toast(/Karim/);
    const sent = await t.world(w => { const k = w.clients.find(c => c.firstName === "Karim"); const m = [...w.messages].reverse().find(x => x.clientId === k.id && x.from === "coach"); return m ? m.text : ""; });
    ok(/squat barre 6 × 147,5 kg/i.test(sent) && /soulevé de terre 7 × 195 kg/i.test(sent), `message parti à Karim : ${sent.slice(0, 220)}`);
    if (!t.wide) await t.sheetClosed();
  });
  await t.step("fiche et fil de Karim : « 2 records hier », et le message « Séance faite » cite les deux", async () => {
    await t.openClient("Karim");
    await t.see(/Karim a battu 2 records hier\./, { msg: "la fiche de Karim ne dit pas « a battu 2 records hier »" });
    await t.ficheTab("Messages");
    await t.see(/2 records : squat barre 6 × 147,5 kg et soulevé de terre 7 × 195 kg !/, { msg: "le dernier « Séance faite » de Karim ne cite pas ses deux records" });
    await t.shot("fil-karim");
  });
});

J("E61", "élève", "Séance au pouce : « Série faite » touché deux fois note une série ; « J'ai mal » touché deux fois s'ouvre et reste ouvert ; « Signaler » touché deux fois laisse la séance en cours, « Continuer la séance » sous le doigt ; le bouton rouge touché par erreur se retire et la séance reprend (NE-02, NE-03, NE-04, NE-05)", { key: true, se: true }, async t => {
  await t.enterStudent();
  const P = t.page;
  /** Deux touchers au même endroit, `gap` ms d'écart, au centre de `loc` ; renvoie le point touché. */
  const twice = async (/** @type {any} */ loc, gap = 140) => {
    await loc.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("bouton à toucher deux fois introuvable"); });
    await P.waitForFunction(() => !document.querySelector(".sheet[data-settling]"), null, { timeout: 3000 }).catch(() => {});
    const b = await loc.boundingBox();
    if (!b) throw new Check("bouton sans place à l'écran");
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await P.mouse.click(x, y);
    await P.waitForTimeout(gap);
    await P.mouse.click(x, y);
    return { x, y };
  };
  /** La séance du jour : statut et nombre de séries notées. */
  const live = () => t.world(w => {
    const days = w.days[w.me.clientId] || {};
    const logs = Object.values(days).flatMap(d => (d && d.sessions) || []).sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    const l = logs.pop();
    return l ? { id: l.id, status: l.status, sets: (l.sets || []).length } : null;
  });
  await t.step("séance du jour, premier exercice après l'échauffement", async () => {
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
  });
  await t.step("« Série faite » touché deux fois (140 ms) : une seule série notée", async () => {
    const before = await live();
    await P.waitForTimeout(700); // le temps de lire : « Mobilité faite » vient de laisser sa place à « Série faite » (garde de 0,6 s)
    await twice(P.locator(".sa-dock .sa-do").first());
    await P.waitForTimeout(900);
    const after = await live();
    ok(after && before && after.sets === before.sets + 1, `séries notées : ${before && before.sets} → ${after && after.sets} (une de plus attendue)`);
  });
  await t.step("« J'ai mal » touché deux fois (140 ms) : la fiche s'ouvre une fois et reste ouverte", async () => {
    await P.keyboard.press("Escape").catch(() => {});
    await twice(P.locator(".sa-head-btn.r").first());
    await P.waitForTimeout(900);
    const sheets = await P.locator(".sheet[role=dialog]").evaluateAll(ss => ss.map(s => (s.querySelector(".sheet-head") || s).textContent.trim()));
    ok(sheets.length === 1 && /^J'ai mal/.test(sheets[0]), `fiches ouvertes après le double toucher : ${JSON.stringify(sheets)}`);
  });
  await t.step("« Signaler » (genou, 4/10) touché deux fois : « C'est noté », séance en cours, « Continuer la séance » sous le doigt", async () => {
    const s = await t.sheetOpen(/^J'ai mal$/);
    await t.chip("Genou", s);
    await t.tap(/^4 sur 10/, s);
    const pt = await twice(s.getByRole("button", { name: /^Signaler$/ }));
    const r = await t.sheetOpen(/^C'est noté$/);
    await P.waitForTimeout(700);
    const l = await live();
    ok(l && l.status === "en_cours", `séance après le double toucher sur « Signaler » : ${l && l.status} (en_cours attendu)`);
    const box = async (/** @type {RegExp} */ re) => r.getByRole("button", { name: re }).first().boundingBox();
    const keep = await box(/^Continuer la séance$/), stop = await box(/^Arrêter la séance$/);
    const inside = (/** @type {any} */ b) => !!b && pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + b.height;
    // Téléphone : « Continuer la séance » arrive sous le doigt qui a touché « Signaler ». Grand écran (souris) : jamais
    // « Arrêter la séance » sous le pointeur.
    if (!t.wide) ok(inside(keep), `le doigt (${Math.round(pt.x)}, ${Math.round(pt.y)}) n'est pas sur « Continuer la séance » ${JSON.stringify(keep)}`);
    ok(!inside(stop), `le pointeur (${Math.round(pt.x)}, ${Math.round(pt.y)}) est sur « Arrêter la séance » ${JSON.stringify(stop)}`);
    await t.shot("cest-note-sous-le-doigt");
    await t.tap(/^Continuer la séance$/, r);
    await t.sheetClosed();
    await P.locator(".sa-head").waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("la séance n'est plus à l'écran"); });
  });
  await t.step("bouton rouge touché par erreur : écran d'urgence, « J'ai appuyé par erreur » › « Aucun de ces signes » → alerte retirée, séance reprise, Léa le lit", async () => {
    const id0 = (await live()).id;
    await t.tap(/^J'ai mal$/);
    const s = await t.sheetOpen(/^J'ai mal$/);
    await t.tap(/^Urgence/, s);
    const stop = P.locator(".stop[role=alertdialog]");
    await stop.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas d'écran d'urgence après le bouton rouge"); });
    const hrefs = await stop.locator("a.call").evaluateAll(as => as.map(a => a.getAttribute("href")));
    ok(hrefs.includes("tel:15"), `numéros de l'écran d'urgence : ${hrefs.join(", ")}`);
    const stopped = await live();
    ok(stopped && stopped.status !== "en_cours", "la séance n'est pas arrêtée par le bouton rouge");
    await stop.getByRole("button", { name: "J'ai appuyé par erreur" }).click();
    await t.see(/Pas de malaise, pas de douleur dans la poitrine, pas de souffle anormal/);
    await t.see(/L'alerte sera retirée, et ta séance reprendra sur «\s*J'ai mal\s*»\./);
    await t.shot("appuye-par-erreur");
    await stop.getByRole("button", { name: "Aucun de ces signes" }).click();
    await stop.waitFor({ state: "detached", timeout: 4000 }).catch(() => { throw new Check("l'écran d'urgence reste après « Aucun de ces signes »"); });
    const back = await live();
    ok(back && back.id === id0 && back.status === "en_cours", `séance après le retrait : ${JSON.stringify(back)} (la même, en cours)`);
    const al = await t.world(w => Object.values(w.days[w.me.clientId] || {}).flatMap(d => (d && d.alerts) || []).filter(a => a.source === "bouton").map(a => ({ kind: a.kind, out: typeof a.withdrawnAt === "number" })));
    ok(al.length === 1 && al[0].out, `alerte du bouton : ${JSON.stringify(al)} (retirée attendue)`);
    const said = await t.world(w => w.messages.filter(m => m.clientId === w.me.clientId && m.from === "app" && m.ref && m.ref.type === "alerte").map(m => m.text).pop() || "");
    ok(/^Alerte retirée par Julie : bouton d'urgence touché par erreur.*La séance reprend\.$/.test(said), `fil : « ${said} »`);
    const k = await t.sheetOpen(/^J'ai mal$/);
    ok(/Alerte retirée/.test(await textOf(k)), "« J'ai mal » ne se rouvre pas en disant que l'alerte est retirée");
  });
});

J("C37", "coach", "File au pouce : « Reprendre le suivi » touché deux fois (140 ms, puis 300 ms) reprend un seul suivi ; la carte qui remonte sous le doigt ne s'ouvre pas et ne se valide pas (NC-04, NC-07)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  await t.step("Julie et Karim en pause jusqu'à demain ; le lendemain, la file propose deux reprises", async () => {
    await P.evaluate(async b => {
      const S = await import(`${b}src/lib/store.js`), E = await import(`${b}src/engine/index.js`);
      for (const id of ["julie", "karim"]) S.store.update(`Pause ${id}`, x => E.setClientStatus(x, { clientId: id, status: "en_pause", until: "2026-12-22" }, Date.now()));
    }, t.base);
    await t.idle();
    await P.clock.setSystemTime(new Date("2026-12-22T09:30:00+01:00"));
    await t.reload();
    for (const who of [/Julie : reprise prévue aujourd'hui/, /Karim : reprise prévue aujourd'hui/]) await t.card(who).waitFor({ state: "visible", timeout: 8000 });
  });
  const status = () => t.world(w => w.clients.filter(c => c.id === "julie" || c.id === "karim").map(c => c.status).sort().join(","));
  for (const [gap, who] of [[140, "Julie"], [300, "Karim"]]) {
    await t.step(`« Reprendre le suivi » de ${who} touché deux fois (${gap} ms) : un seul suivi repris, aucune fiche ouverte`, async () => {
      const before = await status();
      const card = await t.openCard(new RegExp(`${who} : reprise prévue aujourd'hui`));
      const btn = card.getByRole("button", { name: /^Reprendre le suivi$/ }).locator("visible=true").first();
      await btn.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check(`« Reprendre le suivi » introuvable pour ${who}`); });
      await btn.scrollIntoViewIfNeeded();
      await P.waitForTimeout(900);
      const b = await btn.boundingBox();
      const vh = await P.evaluate(() => innerHeight);
      ok(!!b && b.y >= 0 && b.y + b.height <= vh, `« Reprendre le suivi » de ${who} hors de l'écran : ${JSON.stringify(b)}`);
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      const hash0 = await P.evaluate(() => location.hash);
      await P.mouse.click(x, y);
      await P.waitForTimeout(gap);
      await P.mouse.click(x, y);
      await P.waitForTimeout(1200);
      const after = await status(), hash = await P.evaluate(() => location.hash);
      const resumed = (after.match(/actif/g) || []).length - (before.match(/actif/g) || []).length;
      await t.shot(`double-${gap}`);
      const sh = await P.locator(".sheet[role=dialog]").evaluateAll(ss => ss.map(x => (x.textContent || "").trim().slice(0, 160)));
      ok(resumed === 1, `suivis repris par le double toucher : ${resumed} (${before} → ${after}) ; écran ${hash} ; feuilles ${JSON.stringify(sh)}`);
      ok(hash === hash0, `le second toucher a changé d'écran : ${hash0} → ${hash}`);
      const sheets = await P.locator(".sheet[role=dialog]").count();
      ok(sheets === 0, `le second toucher a ouvert ${sheets} feuille(s)`);
    });
  }
});

J("C38", "coach", "Un mois de pause pour Julie : la feuille dit que son programme l'attend et que le retour sera allégé ; à la reprise, la fiche et sa séance repartent plus léger (jamais plus lourd), à la même semaine", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  await t.step("fiche de Julie › « Mettre en pause le suivi », dans un mois : ce que la pause change, dit avant", async () => {
    await t.openClient("Julie");
    await t.tap(/^Plus d'actions$/);
    await t.tap(/^Mettre en pause le suivi/, t.sheet());
    const s = await t.sheetOpen(/Mettre en pause le suivi/);
    await t.chip("Dans 1 mois", s);
    await t.see(/Son programme attend : semaine 6 sur 10 à la reprise, fin le jeu\. 18 févr\. au lieu du mar\. 19 janv\./, { msg: "la feuille ne dit pas que le programme attend Julie" });
    await t.see(/À la reprise, la première semaine est allégée : une série de moins, charges −20 %\./, { msg: "la feuille ne dit pas que le retour sera allégé" });
    await t.notSee(/ne rallonge pas son programme/, "la feuille dit encore que la pause mange le programme");
    await t.shot("feuille-de-pause");
    await t.tap(/^Mettre en pause$/, s);
    await t.toast(/en pause jusqu'au mercredi 20 janvier/);
  });
  await t.step("pendant la pause : Julie lit que son programme l'attend", async () => {
    await t.pickStudent("Julie");
    await t.see(/Ton programme reprendra là où tu l'as laissé\./);
    await t.toCoach();
  });
  await t.step("un mois plus tard : « Reprendre le suivi » dans sa fiche, qui explique les charges plus basses ; semaine 6 sur 10", async () => {
    await P.clock.setSystemTime(new Date("2027-01-20T09:30:00+01:00"));
    await t.reload();
    await t.openClient("Julie");
    await t.tap(/^Reprendre le suivi$/);
    await t.toast(/suivi/i);
    await t.idle();
    const msg = await t.world(w => w.messages.filter(m => m.clientId === "julie").map(m => m.text).pop());
    ok(/^Léa a repris le suivi\. .*On reprend en douceur : la première semaine est plus légère\.$/.test(msg), `message du fil à la reprise : « ${msg} »`);
    await t.ficheTab("Programme");
    await t.see(/Reprise en douceur/);
    await t.see(/Au retour de Julie, après 4 semaines sans séance, la première semaine est allégée/);
    await t.see(/Semaine 6 sur 10/, { msg: "le programme a couru pendant la pause" });
    await t.shot("fiche-reprise");
  });
  await t.step("séance de Julie : « Séance de reprise », une série de moins, chaque charge sous la dernière, aucune hausse", async () => {
    await t.pickStudent("Julie");
    await t.see(/Séance de reprise/);
    await t.see(/Tu reprends après 4 semaines sans séance/);
    await openPreview(t);
    await t.shot("seance-de-reprise");
    const why = await whyOf(t, "Presse à cuisses", "Développé couché haltères", "Tirage vertical", "Fentes arrière");
    ok(/Reprise : 55 kg au lieu de 67,5 kg, le temps de te réhabituer\./.test(why), `la presse à cuisses ne repart pas plus léger : ${why}`);
    ok(/Reprise : 12 kg au lieu de 14 kg par haltère/.test(why), `la raison des haltères n'est pas dite : ${why}`);
    ok(!/Toutes tes séries à .* la dernière fois : \+/.test(why), "une hausse de charge est proposée après un mois d'arrêt");
    await startToday(t);
    await t.see(/Séance de reprise : un peu plus légère que d'habitude/);
    const log = await t.world(w => { const d = w.days.julie["2027-01-20"]; const l = d && d.sessions[0]; return l ? { mode: l.mode, days: l.reprise && l.reprise.days } : null; });
    ok(log && log.mode === "prudente" && log.days >= 28, `journal de la séance : ${JSON.stringify(log)}`);
  });
});

/**
 * Fait vivre un élève par le moteur, sans l'écran : ses séances des jours `days` à 18 h, comme prévu, avec les valeurs que
 * `how(it, s, range)` change (fonction, exécutée dans la page). L'horloge de la page ne bouge pas : la régler ensuite.
 * @param {any} t @param {string} id @param {string[]} days @param {Function} [how]
 */
async function liveDays(t, id, days, how = () => ({})) {
  const n = await t.page.evaluate(`(async () => {
    const at = m => import(${JSON.stringify(t.base)} + m);
    const E = await at("src/engine/index.js"), { store } = await at("src/lib/store.js"), { getExercise } = await at("src/domain/exercises.js"), { tsAt } = await at("src/lib/dates.js");
    const how = ${how.toString()}, id = ${JSON.stringify(id)};
    let n = 0;
    for (const k of ${JSON.stringify(days)}) {
      const t0 = tsAt(k, 18, 0, "Europe/Paris");
      store.update("Séance (parcours)", w0 => {
        let w = E.syncWorld(w0, t0);
        const today = E.todayFor(w, id, t0);
        if (!today || today.kind !== "seance" || today.optional) return w;
        w = E.startSession(w, { clientId: id, id: "jr_" + k }, t0);
        const plan = E.todayFor(w, id, t0 + 1000), p = E.programFor(w, id);
        const items = new Map(p.sessions.flatMap(s => s.blocks.flatMap(b => b.items || [])).map(i => [i.id, i]));
        let i = 0;
        for (const it of plan.items) {
          const r = items.get(it.itemId) && items.get(it.itemId).reps, ex = getExercise(it.exerciseId);
          const loads = !!ex && ex.load === "charge" && ex.unit === "reps";
          w = E.logSets(w, { clientId: id, sets: it.sets.map(s => ({ itemId: it.itemId, exerciseId: it.exerciseId, set: s.set, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m, feel: "correct", ...how({ ...it, loads }, s, Array.isArray(r) ? r : null) })) }, t0 + ++i * 60000);
        }
        n++;
        return E.finishSession(w, { clientId: id, rpe: 6 }, t0 + 3600000);
      });
    }
    return n;
  })()`);
  await t.idle();
  return n;
}
/** Les sept jours de la semaine affichée dans la fiche (« lun. 21 déc. Séance B Faite »). */
const weekRows = t => t.page.evaluate(() => [...document.querySelectorAll("ul.ca-agenda > li")].filter(li => /** @type {HTMLElement} */ (li).offsetParent)
  .map(li => /** @type {HTMLElement} */ (li).innerText.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim()));

J("C40", "coach", "Le coach retire un exercice pendant que Julie fait sa séance : elle la finit telle qu'elle l'a commencée, rien ne disparaît sous ses doigts ; le changement vaut dès la suivante, comme le dit le fil (C12)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  const P = t.page;
  let left = "";
  await t.step("Julie commence sa séance du jour et note une série", async () => {
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
    await t.page.locator(".sa-dock .sa-do").first().click();
    const r = await t.world(w => {
      const c = w.clients.find(x => x.id === "julie"), p = w.programs.find(x => x.id === c.programId), l = w.days.julie["2026-12-21"].sessions[0];
      const s = p.sessions.find(x => x.id === l.sessionId), items = s.blocks.flatMap(b => b.items || []);
      return { session: s.name, last: items[items.length - 1].name, sets: l.sets.length };
    });
    left = r.last;
    ok(r.sets >= 1 && left, `séance commencée : ${JSON.stringify(r)}`);
  });
  await t.step("chez Léa : le dernier exercice de cette séance est supprimé du programme de Julie, enregistré", async () => {
    await t.toCoach();
    await t.openClient("Julie");
    await t.ficheTab("Programme");
    await t.tap(/^Modifier pour Julie$/);
    await P.waitForFunction(() => /#\/coach\/programme\//.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'éditeur ne s'ouvre pas"); });
    await t.settle();
    const open = P.getByRole("button", { name: new RegExp(`^${reEsc(left)} : `) }).locator("visible=true").first();
    if (!(await open.isVisible().catch(() => false))) await t.tap(/^(?:Déplier|Ouvrir).*Séance B/).catch(() => {});
    await open.click().catch(() => { throw new Check(`« ${left} » introuvable dans l'éditeur`); });
    await P.getByRole("button", { name: /^Supprimer l'exercice$|^Supprimer$/ }).locator("visible=true").first().click().catch(() => { throw new Check("pas de bouton pour supprimer l'exercice"); });
    await t.toast(new RegExp(`${reEsc(left)} retiré\\.`));
    await t.tap(/^Enregistrer$/);
    await t.toast(/^Enregistré\./);
    const msg = await t.world(w => w.messages.filter(m => m.clientId === "julie").map(m => m.text).pop());
    ok(new RegExp(reEsc(left)).test(msg) && /Effet à ta prochaine séance\.$/.test(msg), `message du fil : « ${msg} »`);
  });
  await t.step("Julie reprend : l'exercice est toujours dans sa séance, qu'elle finit", async () => {
    await t.pickStudent("Julie");
    await t.tap(/^Reprendre/);
    await P.locator(".sa-head").first().waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("la séance ne reprend pas"); });
    await t.notSee(/Plus rien à faire dans cette séance/, "la séance s'est vidée sous ses doigts");
    const r = await P.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const plan = E.todayFor(S.get(), "julie", Date.now());
      return { names: plan.items.map(i => i.name), open: !!plan.inProgress };
    })()`);
    ok(r.open && r.names.includes(left), `séance en cours : ${JSON.stringify(r)}`);
    await t.shot("seance-intacte");
  });
  await t.step("la semaine d'après, l'exercice n'y est plus", async () => {
    const r = await P.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const w = S.get(), p = E.programFor(w, "julie"), sid = w.days.julie["2026-12-21"].sessions[0].sessionId;
      const next = E.todayFor(w, "julie", Date.now() + 7 * 864e5, { sessionId: sid, });
      return next.items.map(i => i.name);
    })()`);
    ok(r.length && !r.includes(left), `la séance de la semaine d'après : ${r.join(", ")}`);
  });
});

J("C41", "coach", "Jours de Julie changés un jeudi (lundi, mercredi, vendredi → mardi, jeudi, samedi) : lundi et mercredi restent « Faite », mardi n'est pas « Pas faite », la suite prend les nouveaux jours (C06)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  await t.step("Julie fait ses séances de lundi et mercredi ; jeudi matin, Léa ouvre son programme", async () => {
    ok((await liveDays(t, "julie", ["2026-12-21", "2026-12-23"])) === 2, "les deux séances ne sont pas faites");
    await P.clock.setSystemTime(new Date("2026-12-24T09:30:00+01:00"));
    await t.reload();
    await t.openClient("Julie");
    await t.ficheTab("Programme");
    await t.tap(/^Modifier pour Julie$/);
    await P.waitForFunction(() => /#\/coach\/programme\//.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'éditeur ne s'ouvre pas"); });
    await t.settle();
  });
  await t.step("Réglages : mardi, jeudi, samedi ; enregistré", async () => {
    await t.tap(/^Réglages/);
    const days = P.getByRole("group", { name: "Jours d'entraînement" }).locator("visible=true").first();
    await days.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("pas de choix des jours"); });
    for (const d of ["mardi", "jeudi", "samedi", "lundi", "mercredi", "vendredi"]) await days.getByRole("button", { name: d, exact: true }).click();
    if (await t.sheet().isVisible().catch(() => false)) { await t.tap(/^Terminé$/, t.sheet()); await t.sheetClosed(); }
    await t.tap(/^Enregistrer$/);
    await t.toast(/^Enregistré\./);
    const p = await t.world(w => { const c = w.clients.find(x => x.id === "julie"); return w.programs.find(x => x.id === c.programId).schedule; });
    ok(JSON.stringify(p.days) === "[2,4,6]", `jours enregistrés : ${JSON.stringify(p)}`);
  });
  await t.step("fiche › semaine : rien de « Pas faite », le passé reste vrai ; assiduité et série intactes", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Semaine");
    const rs = await weekRows(t);
    ok(rs.length === 7, `semaine : ${rs.join(" | ")}`);
    ok(/Faite$/.test(rs[0]) && /Faite$/.test(rs[2]), `lundi et mercredi : ${rs[0]} | ${rs[2]}`);
    ok(!rs.some(r => /Pas faite|Manquée/.test(r)), `un jour passé jugé avec les nouveaux jours : ${rs.join(" | ")}`);
    ok(/Séance [A-C]/.test(rs[3]) && /Séance [A-C]/.test(rs[5]), `jeudi et samedi : ${rs[3]} | ${rs[5]}`);
    await P.locator("ul.ca-agenda > li").last().scrollIntoViewIfNeeded().catch(() => {});
    await t.shot("semaine-apres-changement");
  });
  await t.step("côté Julie : aucune séance manquée, la séance du jour est là", async () => {
    await t.pickStudent("Julie");
    await t.see(/Commencer/);
    await t.notSee(/Pas faite|manquée/i, "Julie lit une séance manquée qu'elle n'a jamais eue");
  });
});

J("C42", "coach", "Julie fait mardi sa séance de lundi, puis mercredi et vendredi : « 3 séances sur 3 », jamais « pas faite » au bilan ni dans sa semaine (C15, VE-13)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  await t.step("lundi sans rien ; mardi, Julie choisit la séance de lundi ; puis mercredi et vendredi", async () => {
    const n = await P.evaluate(`(async () => {
      const at = m => import(${JSON.stringify(t.base)} + m);
      const E = await at("src/engine/index.js"), { store } = await at("src/lib/store.js"), { tsAt } = await at("src/lib/dates.js");
      const mon = E.todayFor(store.get(), "julie", tsAt("2026-12-21", 18, 0, "Europe/Paris")), sid = mon.sessionId;
      const t0 = tsAt("2026-12-22", 18, 0, "Europe/Paris");
      store.update("Séance de lundi, faite mardi", w0 => {
        let w = E.syncWorld(w0, t0);
        w = E.startSession(w, { clientId: "julie", sessionId: sid, id: "jr_mardi" }, t0);
        const plan = E.todayFor(w, "julie", t0 + 1000);
        let i = 0;
        for (const it of plan.items) w = E.logSets(w, { clientId: "julie", sets: it.sets.map(s => ({ itemId: it.itemId, exerciseId: it.exerciseId, set: s.set, reps: s.reps, kg: s.kg, sec: s.sec, m: s.m, feel: "correct" })) }, t0 + ++i * 60000);
        return E.finishSession(w, { clientId: "julie", rpe: 6 }, t0 + 3600000);
      });
      return store.get().days.julie["2026-12-22"].sessions.length;
    })()`);
    ok(n === 1, "la séance de mardi n'est pas notée");
    ok((await liveDays(t, "julie", ["2026-12-23", "2026-12-25"])) === 2, "mercredi et vendredi ne sont pas faits");
    await P.clock.setSystemTime(new Date("2026-12-27T19:30:00+01:00"));
    await t.reload();
  });
  await t.step("sa semaine dans la fiche : trois « Faite », aucun « Pas faite »", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Semaine");
    const rs = await weekRows(t);
    ok(rs.filter(r => /Faite/.test(r) && !/Pas faite/.test(r)).length >= 3, `semaine : ${rs.join(" | ")}`);
    ok(!rs.some(r => /Pas faite|Manquée/.test(r)), `la séance de lundi, faite mardi, est dite « pas faite » : ${rs.join(" | ")}`);
    await P.locator("ul.ca-agenda > li").last().scrollIntoViewIfNeeded().catch(() => {});
    await t.shot("semaine-complete");
  });
  await t.step("le bilan compte 3 séances sur 3, sans séance « pas faite »", async () => {
    const c = await P.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const w = S.get(), c = E.weeklyCheckin(E.clientOf(w, "julie"), E.programFor(w, "julie"), E.daysOf(w, "julie"), "2026-12-21", E.rulesOf(w, "julie"), Date.now(), { decisions: w.decisions });
      return { planned: c.metrics.planned, done: c.metrics.done, missed: c.metrics.missed, text: c.summary ? c.summary.text || c.summary : "" };
    })()`);
    ok(c.planned === 3 && c.done === 3 && !c.missed.length, `bilan : ${JSON.stringify(c)}`);
    ok(/3 séances sur 3/.test(c.text.replace(/\u00a0/g, " ")) && !/pas faite/.test(c.text), `résumé : « ${c.text} »`);
  });
});

J("C43", "coach", "« Mon accord » pour Julie pendant deux semaines : une seule hausse par exercice dans la file, jamais la même deux fois ; en repassant à « Automatique », celles qui attendaient s'appliquent, rien ne reste bloqué (C09, C10)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  const card = () => P.getByRole("radiogroup", { name: "Montée des charges pour Julie" }).or(P.getByRole("group", { name: "Montée des charges pour Julie" })).locator("visible=true").first();
  const setRule = async (/** @type {string} */ name) => {
    await t.openClient("Julie");
    await t.ficheTab("Règles");
    const g = card();
    await g.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de réglage « Montée des charges » dans la fiche"); });
    await g.scrollIntoViewIfNeeded();
    await g.getByRole("radio", { name }).or(g.getByRole("button", { name })).first().click();
  };
  const queueTitles = () => P.evaluate(`(async () => {
    const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
    return E.queue(S.get(), Date.now()).filter(c => c.clientId === "julie").map(c => c.title.replace(/\\s/g, " "));
  })()`);
  const raises = () => t.world(w => w.decisions.filter(d => d.clientId === "julie" && d.family === "progression" && d.status === "proposee").map(d => ({ item: d.data.itemId, title: d.title, date: d.data.date })));
  await t.step("fiche de Julie : « Mon accord » ; elle fait six séances en deux semaines", async () => {
    await setRule("Mon accord");
    await t.toast(/^Les hausses de charge de Julie te seront proposées\./);
    const days = ["2026-12-21", "2026-12-23", "2026-12-25", "2026-12-28", "2026-12-30", "2027-01-01"];
    ok((await liveDays(t, "julie", days, (it, s, r) => (it.loads ? { reps: r ? r[1] : s.reps } : {}))) === 6, "les six séances ne sont pas faites");
    await P.clock.setSystemTime(new Date("2027-01-04T09:30:00+01:00"));
    await t.reload();
  });
  let first = "";
  await t.step("dans la file : une hausse par exercice, celle de la dernière séance", async () => {
    const list = await raises();
    ok(list.length >= 3, `hausses proposées : ${JSON.stringify(list)}`);
    ok(new Set(list.map(x => x.item)).size === list.length, `la même hausse proposée deux fois : ${list.map(x => `${x.title} (${x.date})`).join(" | ")}`);
    first = list[0].title;
    // La file est longue deux semaines plus tard (toute la démo a vieilli) : la carte se lit dans la file du moteur.
    const cards = await queueTitles();
    ok(cards.some(c => c === `${list.length} hausses de charge pour Julie`), `cartes de Julie : ${cards.join(" | ")}`);
  });
  await t.step("« Automatique » : les hausses en attente s'appliquent, la prochaine séance les montre", async () => {
    await setRule("Automatique");
    await t.toast(/^Les hausses de charge de Julie s'appliquent seules\./);
    ok(!(await raises()).length, "des hausses attendent encore un accord que plus personne n'a à donner");
    ok(!(await queueTitles()).some(c => /hausses? de charge pour Julie/.test(c)), "la carte des hausses reste dans la file");
    await t.pickStudent("Julie");
    await t.notSee(/en attendant son accord/, "Julie attend encore un accord");
    ok(!!first, "aucune hausse vue");
  });
});

J("E62", "élève", "Débutante qui valide tout « sans poids » : au bout de deux séances qui passent, l'app propose le premier poids et dit pourquoi, sans jargon ; sans matériel, jamais de kilos (VE-15)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  await t.step("Nina (Essentiel) reçoit le programme « Full body débutant » et fait deux semaines sans aucun poids", async () => {
    await P.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      S.update("Programme de Nina", w => E.updateClient(E.clearHealth(E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["nina"] }, Date.now()), { clientId: "nina", by: "coach" }, Date.now()), { clientId: "nina", patch: { equipment: null } }, Date.now()));
    })()`);
    const n = await liveDays(t, "nina", ["2026-12-21", "2026-12-23", "2026-12-25", "2026-12-28", "2026-12-30", "2027-01-01"], (it, s, r) => (it.loads ? { kg: undefined, reps: r ? r[1] : s.reps } : {}));
    ok(n === 6, `${n} séances faites sur 6`);
    await P.clock.setSystemTime(new Date("2027-01-04T18:00:00+01:00"));
    await t.reload();
  });
  await t.step("troisième semaine : 2 kg proposés, et pourquoi, dans l'aperçu et pendant la séance", async () => {
    await t.pickStudent("Nina");
    await openPreview(t);
    await t.see(/Tes séries passent bien sans poids : essaie \d+ kg/, { msg: "douze semaines sans poids : l'app ne propose jamais le premier" });
    await t.see(/bouteille d'eau d'1,5 L/);
    await P.getByText(/Tes séries passent bien sans poids/).first().scrollIntoViewIfNeeded().catch(() => {});
    await t.shot("premier-poids");
  });
  await t.step("« Rien de spécial » sous la main : plus aucun kilo dans la séance", async () => {
    await P.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      S.update("Matériel de Nina", w => E.updateClient(w, { clientId: "nina", patch: { equipment: ["tapis", "chaise", "box", "baton"] } }, Date.now()));
    })()`);
    await t.notSee(/\d+ kg/, "des kilos dans une séance sans rien pour charger");
  });
});

J("C39", "coach", "Plan de force en « % du max » pour Karim : l'éditeur donne les kilos (80 % de son max), le coach note le vrai max, la fiche et la séance de Karim suivent ; le modèle « Force 5×5 » n'est pas touché", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  const wide = async () => (await P.locator(".cb-ed.is-wide").count()) > 0;
  const openSquat = async () => {
    await P.getByRole("button", { name: /^Squat barre : / }).locator("visible=true").first().click().catch(() => { throw new Check("« Squat barre » introuvable dans l'éditeur"); });
    if (!(await wide())) return t.sheetOpen(/^Squat barre/);
    const r = P.locator(".cb-ed-right").first();
    await r.locator(".cb-panel-title").filter({ hasText: /^Squat barre/ }).first().waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("panneau « Squat barre » non affiché"); });
    return r;
  };
  let est = 0;
  await t.step("« Modifier pour Karim » › Squat › « % du max » à 80 : les kilos de sa prochaine séance, sur son max estimé", async () => {
    await t.openClient("Karim");
    await t.ficheTab("Programme");
    await t.notSee(/Max de Karim/, "la fiche parle de max alors qu'aucun exercice n'est en %");
    await t.tap(/^Modifier pour Karim$/);
    await P.waitForFunction(() => /#\/coach\/programme\//.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'éditeur ne s'ouvre pas"); });
    await t.settle();
    const s = await openSquat();
    await s.getByRole("radio", { name: "% du max" }).or(s.getByRole("button", { name: "% du max" })).first().click();
    const f = s.getByRole("textbox", { name: "Pourcentage du maximum", exact: true }).first();
    await f.fill("80");
    const hint = (await textOf(s)).match(/80 % de son max \(([\d,]+) kg, estimé\) : ([\d,]+) kg à la prochaine séance de Karim\./);
    ok(hint, `pas de charge en kilos sous le pourcentage : « ${(await textOf(s)).match(/Type de charge.{0,200}|Charge.{0,300}/)?.[0] || ""} »`);
    est = Number(hint[1].replace(",", "."));
    const kg = Number(hint[2].replace(",", "."));
    ok(est > 100 && Math.abs(kg - est * 0.8) <= 1.25, `80 % de ${est} kg donné à ${kg} kg`);
    await t.notSee(/ne se voit pas dans la séance/, "l'éditeur dit encore que le pourcentage ne sert à rien");
    await t.shot("editeur-pourcent");
  });
  await t.step("« Voir les max de Karim » : estimé d'après ses séries ; le coach note 200 kg, tout suit", async () => {
    await t.tap(/^Voir les max de Karim$/);
    const s = await t.sheetOpen(/^Max de Karim$/);
    await t.see(/Estimé à [\d,]+ kg d'après ses séries\./);
    await s.getByRole("textbox", { name: "Max sur Squat barre", exact: true }).fill("200");
    await t.see(/80 % : 160 kg/);
    await t.shot("max-de-karim");
    await t.tap(/^Enregistrer$/, s);
    await t.toast(/^Max de Karim enregistrés\. Ses charges suivent dès sa prochaine séance\./);
    await t.see(/80 % de son max \(200 kg, noté par toi\) : 160 kg à la prochaine séance de Karim\./, { msg: "l'éditeur ne suit pas le max noté" });
    if (!(await wide())) { await t.tap(/^Terminé$/); await t.sheetClosed(); }
    await t.tap(/^Enregistrer$/);
    await t.toast(/^Enregistré\. Karim voit ces changements à sa prochaine séance\./);
  });
  await t.step("fiche de Karim : « 80 % du max (160 kg) » et ses max d'un coup d'œil", async () => {
    await t.openClient("Karim");
    await t.ficheTab("Programme");
    await t.see(/Max de Karim/);
    await t.see(/Squat barre : 200 kg/);
    await P.locator("li.ca-ses > button.row").first().click();
    const line = await P.locator("li.ca-exo").filter({ hasText: /^Squat barre/ }).first().innerText();
    ok(/80 % du max \(160 kg\)/.test(line.replace(/[\u00a0\u202f]/g, " ")), `ligne du squat dans la fiche : « ${line} »`);
    await t.shot("fiche-max");
  });
  await t.step("séance de Karim (la semaine d'après, celle-ci est allégée) : 160 kg, et pourquoi", async () => {
    await t.pickStudent("Karim");
    const plan = await t.world(w => w.clients.find(c => c.id === "karim").maxes);
    ok(plan && plan.squat && plan.squat.kg === 200, `max noté : ${JSON.stringify(plan)}`);
    const text = await P.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
      const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const w = S.get(); const p = E.programFor(w, "karim");
      for (const s of p.sessions) { const x = E.todayFor(w, "karim", Date.now() + 8 * 864e5, { sessionId: s.id }); const it = x && x.items.find(i => i.name === "Squat barre"); if (it) return it.target.why; }
      return "";
    })()`);
    ok(/^80\s%\sde ton max, noté par Léa \(200\skg\) : 160\skg\.$/.test(text), `raison de la charge : « ${text} »`);
  });
  await t.step("retour en arrière : max vidé, l'app reprend son estimation", async () => {
    await t.toCoach();
    await t.openClient("Karim");
    await t.ficheTab("Programme");
    await P.locator(".cc-max-card button.row").first().click();
    const s = await t.sheetOpen(/^Max de Karim$/);
    await s.getByRole("textbox", { name: "Max sur Squat barre", exact: true }).fill("");
    await t.tap(/^Enregistrer$/, s);
    await t.toast(/^Max de Karim enregistrés\./);
    await t.see(new RegExp(`Squat barre : ≈ ${String(est).replace(".", ",")} kg`), { msg: "le max vidé ne redevient pas l'estimation" });
  });
});

J("C36", "coach", "Charges « Modifier pour Julie » : la fiche et l'éditeur montrent ses vraies charges, le coach baisse Tirage vertical (32 → 30 kg) et Fentes arrière (14 → 4 kg par haltère) ; le fil dit exactement ce qui change, et la séance de Julie les applique (NC-01)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  // Téléphone : un exercice s'édite dans une feuille (« Terminé ») ; grand écran : dans la colonne de droite.
  const wide = async () => (await P.locator(".cb-ed.is-wide").count()) > 0;
  const panel = async (/** @type {RegExp} */ re) => {
    if (!(await wide())) return t.sheetOpen(re);
    const r = P.locator(".cb-ed-right").first();
    await r.locator(".cb-panel-title").filter({ hasText: nb(re) }).first().waitFor({ state: "visible", timeout: 8000 })
      .catch(() => { throw new Check(`panneau « ${re} » non affiché à droite`); });
    return r;
  };
  const done = async (/** @type {any} */ s) => { if (await wide()) return; await t.tap(/^Terminé$/, s); await t.sheetClosed(); };
  /** Ouvre un exercice de l'éditeur, lit sa charge, en tape une autre (ou rien), et renvoie la valeur lue. */
  const setLoad = async (/** @type {string} */ name, /** @type {string} */ field, /** @type {string|null} */ value) => {
    await P.getByRole("button", { name: new RegExp(`^${reEsc(name)} : `) }).locator("visible=true").first().click()
      .catch(() => { throw new Check(`exercice « ${name} » introuvable dans l'éditeur`); });
    const s = await panel(new RegExp(`^${reEsc(name)}`));
    const f = s.getByRole("textbox", { name: field, exact: true }).locator("visible=true").first();
    await f.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`champ « ${field} » introuvable pour ${name}`); });
    const was = await plain(f.inputValue());
    if (value !== null) await f.fill(value);
    return { s, was };
  };
  const julieMsgs = () => t.world(w => w.messages.filter(m => m.clientId === "julie" && m.at > Date.now() - 30 * 60000 && m.from !== "eleve").map(m => m.text));
  const WANT = "Ton programme a été modifié par Léa : Séance B : Tirage vertical 32 kg → 30 kg ; Séance B : Fentes arrière 14 kg → 4 kg par haltère. Effet à ta prochaine séance.";

  await t.step("fiche de Julie › Programme : ses charges de la prochaine séance (32 kg, 14 kg par haltère), pas celles du modèle", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Programme");
    await t.see(/Modifier pour Julie/);
    await P.locator("li.ca-ses > button.row").filter({ has: P.locator(".title", { hasText: /^Séance B$/ }) }).first().click()
      .catch(() => { throw new Check("« Séance B » introuvable dans l'onglet Programme de Julie"); });
    await P.locator("li.ca-exo").first().waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("« Séance B » ne s'ouvre pas"); });
    const names = await P.locator("li.ca-exo").evaluateAll(ls => ls.map(l => (/** @type {HTMLElement} */ (l)).innerText.replace(/\s+/g, " ").trim()));
    const tir = names.find(n => /^Tirage vertical /.test(n)) || "", fen = names.find(n => /^Fentes arrière /.test(n)) || "";
    ok(/32\s?kg/.test(tir), `Tirage vertical dans la fiche : « ${tir} » (32 kg attendus)`);
    ok(/14\s?kg par haltère/.test(fen), `Fentes arrière dans la fiche : « ${fen} » (14 kg par haltère attendus)`);
    ok(!/28\s?kg/.test(tir) && !/\b6\s?kg/.test(fen), `la fiche montre encore les charges du modèle : « ${tir} » / « ${fen} »`);
  });
  await t.step("« Modifier pour Julie » : 32 → 30 kg et 14 → 4 kg par haltère, avec l'aide qui dit ce que Julie fera", async () => {
    await P.waitForTimeout(700); // la séance vient de s'ouvrir : un toucher au même endroit, aussitôt, compterait comme le second du même geste
    await t.tap(/^Modifier pour Julie$/);
    await P.waitForFunction(() => /#\/coach\/programme\//.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("« Modifier pour Julie » n'ouvre pas l'éditeur de son programme"); });
    await t.settle();
    let r = await setLoad("Tirage vertical", "Charge en kilos", "30");
    ok(r.was === "32", `le champ de Tirage vertical montrait « ${r.was} » au lieu de 32`);
    await t.see(/Julie fera 30 kg à sa prochaine séance, au lieu de 32 kg\. Ensuite, sa progression repartira de ce que Julie aura fait\./);
    await t.shot("aide-30kg");
    await done(r.s);
    r = await setLoad("Fentes arrière", "Charge en kilos, par haltère", "4");
    ok(r.was === "14", `le champ de Fentes arrière montrait « ${r.was} » au lieu de 14`);
    await t.see(/Julie fera 4 kg par haltère à sa prochaine séance, au lieu de 14 kg par haltère\./);
    await done(r.s);
    await t.see(/Modifications non enregistrées/);
  });
  await t.step("« Enregistrer » : « Julie voit ces changements à sa prochaine séance. » et un seul message, exact, dans son fil", async () => {
    const before = (await julieMsgs()).length;
    await t.tap(/^Enregistrer$/);
    await t.toast(/^Enregistré\. Julie voit ces changements à sa prochaine séance\./);
    const msgs = await julieMsgs();
    ok(msgs.length === before + 1, `${msgs.length - before} message(s) ajouté(s) au fil de Julie (1 attendu)`);
    ok(msgs[msgs.length - 1] === WANT, `message du fil : « ${msgs[msgs.length - 1]} »`);
  });
  await t.step("rouvert : 30 et 4, « Charge que tu as choisie » ; 4 → 5 → 4 ne laisse rien à enregistrer", async () => {
    let r = await setLoad("Tirage vertical", "Charge en kilos", null);
    ok(r.was === "30", `après enregistrement, Tirage vertical montre « ${r.was} » (30 attendu)`);
    await t.see(/Charge que tu as choisie pour la prochaine séance de Julie\./);
    await done(r.s);
    r = await setLoad("Fentes arrière", "Charge en kilos, par haltère", "5");
    ok(r.was === "4", `après enregistrement, Fentes arrière montre « ${r.was} » (4 attendu)`);
    await done(r.s);
    await t.see(/Modifications non enregistrées/);
    r = await setLoad("Fentes arrière", "Charge en kilos, par haltère", "4");
    await done(r.s);
    await t.notSee(/Modifications non enregistrées/, "remettre 4 laisse une modification à enregistrer");
  });
  await t.step("côté Julie : l'aperçu de sa séance dit « Charge choisie par Léa » (30 kg ; 4 kg par haltère)", async () => {
    await t.pickStudent("Julie");
    await openPreview(t);
    await t.notSee(/14 kg par haltère/, "l'aperçu de Julie montre encore 14 kg par haltère");
    await t.shot("apercu-julie");
    ok(/Charge choisie par Léa : 30 kg\./.test(await whyOf(t, "Tirage vertical")), "l'aperçu de Julie ne montre pas 30 kg choisis par Léa pour Tirage vertical");
    ok(/Charge choisie par Léa : 4 kg par haltère\./.test(await whyOf(t, "Fentes arrière")), "l'aperçu de Julie ne montre pas 4 kg par haltère choisis par Léa pour Fentes arrière");
  });
  await t.step("enregistré : après rechargement, le programme de Julie garde 30 et 4, notés comme choix du coach", async () => {
    await t.reload();
    const r = await t.saved("demo", w => {
      const c = w.clients.find(x => x.id === "julie"); const p = w.programs.find(x => x.id === c.programId);
      const items = p.sessions.flatMap(s => s.blocks.flatMap(b => b.items || []));
      const pick = n => { const it = items.find(i => i.name === n); return it ? { kg: it.kg, at: typeof it.kgAt === "number" } : null; };
      return { tir: pick("Tirage vertical"), fen: pick("Fentes arrière") };
    });
    ok(r.tir && r.tir.kg === 30 && r.tir.at, `Tirage vertical enregistré : ${JSON.stringify(r.tir)}`);
    ok(r.fen && r.fen.kg === 4 && r.fen.at, `Fentes arrière enregistrée : ${JSON.stringify(r.fen)}`);
  });
});

/* ============== La vraie vie : l'argent, la fiche, la file, les jours passés (douze semaines rejouées) ============== */

/** Facturation d'un élève, enregistrée : compte du forfait, absences décomptées, paiements. @param {any} t @param {string} id */
const moneyOf = (t, id) => t.saved("demo", (/** @type {any} */ w, /** @type {string} */ i) => {
  const b = w.clients.find((/** @type {any} */ c) => c.id === i).billing;
  return { used: b.sessionsUsed, total: b.sessionsTotal, carried: b.carried || 0, absences: b.absences || [], nextDue: b.nextDue || "",
    pays: b.payments.map((/** @type {any} */ p) => ({ date: p.date, amount: p.amount, status: p.status, label: p.label || "" })) };
}, id);
/** Carte de la file d'une séance en présentiel de Sophie, pas notée. @param {any} t */
const SOPHIE_OPEN = /Sophie : séance .* pas notée/, sophieCard = t => onCard(t, SOPHIE_OPEN);
/** Là où se font les gestes d'un sujet d'« Aujourd'hui », une fois ouvert. @param {any} t @param {RegExp} re */
const onCard = (t, re) => t.openCard(re);
/** Le mot à envoyer pour une carte : la feuille de « Relancer », « Répondre » (téléphone), ou le champ du détail (grand écran). @param {any} t @param {RegExp} re @param {RegExp} act */
async function writeFor(t, re, act) {
  const c = t.card(re), s = t.sheet();
  await c.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check(`pas de carte « ${re} » dans la file`); });
  const shut = !/\bopen\b/.test((await c.locator(".ca-item").getAttribute("class")) || ""), ask = /^c-q-/.test((await c.getAttribute("data-card")) || "");
  const where = await onCard(t, re);
  if (t.wide) return where;
  if (!(shut && ask)) { // toucher la ligne d'une question ouvre déjà la feuille de réponse
    const to = new RegExp(act.source.replace(/\$$/, "(?: à .+)?$"), act.flags); // le bouton dit à qui : « Répondre à Inès »
    const main = where.getByRole("button", { name: to }).locator("visible=true").first();
    if (await main.count()) await main.click();
    else await t.cardMore(re, act); // le geste est dans « ⋯ »
  }
  await s.getByRole("textbox").first().waitFor({ state: "visible", timeout: 6000 });
  return s;
}
/** « Déjà fait » › « Vu aujourd'hui » → « Remettre » la carte de cette séance, puis retour à « Aujourd'hui » ; le message affiché doit dire `said`. @param {any} t @param {RegExp} what @param {RegExp} said */
const putBack = async (t, what, said) => {
  await t.tap(/^Déjà fait/);
  const row = t.page.locator(".ca-handled-row").filter({ hasText: nb(what) }).first();
  await row.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`« ${what} » absente de « Vu aujourd'hui »`); });
  await row.getByRole("button", { name: /^Remettre/ }).click();
  await t.toast(said);
  await t.tap(/^Aujourd'hui/);
  await t.see(/Bon(?:jour|soir)/);
};

J("C44", "coach", "Absence de Sophie : décomptée, remise dans la file, décomptée encore, puis « Séance faite : la noter » → une seule séance au forfait, jamais deux ; à la séance, « Remettre » retire le paiement, sauf déjà encaissé (C01)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  let m0 = await moneyOf(t, "sophie");
  await t.step("« Décompter du forfait », puis « Remettre » : la séance est rendue, et c'est dit", async () => {
    await t.cardMore(SOPHIE_OPEN, /^Décompter du forfait$/);
    await t.toast(/Séance décomptée du forfait de Sophie/);
    const a = await moneyOf(t, "sophie");
    ok(a.used === m0.used + 1 && a.absences.length === 1, `après « Décompter » : ${JSON.stringify(a)}`);
    await putBack(t, /Sophie/, new RegExp(`Remise dans la file : la séance du 19 déc\\. est rendue au forfait \\(${m0.used} sur ${m0.total}\\)`));
    const b = await moneyOf(t, "sophie");
    ok(b.used === m0.used && !b.absences.length, `après « Remettre » : ${JSON.stringify(b)}`);
  });
  await t.step("décomptée une deuxième fois, remise, puis notée faite : une seule séance de moins", async () => {
    await t.cardMore(SOPHIE_OPEN, /^Décompter du forfait$/);
    await t.toast(/Séance décomptée du forfait de Sophie/);
    ok((await moneyOf(t, "sophie")).used === m0.used + 1, "la deuxième fois compte double");
    await putBack(t, /Sophie/, /est rendue au forfait/);
    await t.tap(/^Séance faite : la noter$/, await sophieCard(t));
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.see(new RegExp(`1 séance décomptée du forfait \\(${m0.used + 1} sur ${m0.total} après celle-ci\\)`));
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    const a = await moneyOf(t, "sophie");
    ok(a.used === m0.used + 1 && !a.absences.length, `séance notée : ${JSON.stringify(a)}`);
    await t.undoToast(/Séance notée pour Sophie/);
    ok((await moneyOf(t, "sophie")).used === m0.used, "« Annuler » ne rend pas la séance");
  });
  await t.step("formule « À la séance » (45 €) : facturée puis remise, plus rien n'est demandé", async () => {
    await t.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Formule", w => E.setBilling(w, { clientId: "sophie", formula: "seance", price: 45, start: "2026-12-01", nextDue: null }, Date.now())); });
    m0 = await moneyOf(t, "sophie");
    await t.cardMore(SOPHIE_OPEN, /^Facturer la séance$/);
    ok((await moneyOf(t, "sophie")).pays.filter(p => p.amount === 45).length === 1, "la séance n'est pas facturée une fois");
    await putBack(t, /Sophie/, /les 45 € de la séance .* ne sont plus demandés/);
    ok(!(await moneyOf(t, "sophie")).pays.some(p => p.amount === 45), "le paiement reste demandé");
  });
  await t.step("déjà encaissée : « Remettre » garde les 45 €, le dit, et ne propose plus de facturer", async () => {
    await t.cardMore(SOPHIE_OPEN, /^Facturer la séance$/);
    ok((await moneyOf(t, "sophie")).pays.some(p => p.amount === 45 && p.status === "en_attente"), "la séance n'est pas facturée");
    await t.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Payé", w => { const c = w.clients.find(x => x.id === "sophie"), p = c.billing.payments.find(x => x.amount === 45); return E.markPaid(w, { clientId: "sophie", paymentId: p.id }, Date.now()); }); });
    await putBack(t, /Sophie/, /Les 45 € déjà encaissés restent notés/);
    const c = await sophieCard(t);
    ok(/Déjà payée \(45 €\)/.test(await textOf(c)), `carte : « ${await textOf(c)} »`);
    await t.tap(/^Autres gestes/, c);
    await t.see(/C'est vu/, { within: t.sheet() });
    ok(!(await t.page.getByRole("button", { name: "Facturer la séance" }).count()), "la carte propose de facturer deux fois");
    await t.shot("deja-payee");
  });
});

J("C45", "coach", "Forfait de Sophie dépassé de 3 séances : le renouvellement les déduit d'office et l'écrit avant de valider ; les facturer à part ou les offrir tient aussi son compte (C02)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Compte", w => E.setBilling(w, { clientId: "sophie", sessionsUsed: 13 }, Date.now())); });
  await t.openClient("Sophie");
  await t.ficheTab("Paiements");
  const open = async () => {
    await t.tap(/^Renouveler le forfait$/);
    return t.sheetOpen(/Renouveler le forfait|Renouvel/);
  };
  await t.step("13 sur 10 : la fiche le dit ; « Les déduire du nouveau forfait » est choisi, avec le résultat écrit", async () => {
    await t.see(/3 séances au-delà du forfait/);
    const s = await open();
    ok((await s.getByRole("button", { name: /Les déduire du nouveau forfait/ }).getAttribute("aria-pressed")) === "true", "les déduire n'est pas le choix d'office");
    await t.see(/Il démarre à 3 sur 10, il en restera 7/);
    await t.shot("renouveler-depasse");
    await t.tap(/^Renouveler/, s);
    await t.sheetClosed();
    await t.toast(/Forfait de Sophie renouvelé/);
    const m = await moneyOf(t, "sophie");
    ok(m.used === 3 && m.total === 10 && m.pays.filter(p => p.status !== "paye").length === 1, `déduites : ${JSON.stringify(m)}`);
    await t.undoToast(/Forfait de Sophie renouvelé/);
    ok((await moneyOf(t, "sophie")).used === 13, "« Annuler » ne rend pas l'état d'avant");
  });
  await t.step("« Les facturer à part » : 0 sur 10, et les trois séances en attente", async () => {
    const s = await open();
    await t.tap(/Les facturer à part/, s);
    await t.see(/144 € en attente pour les 3 séances en plus/);
    await t.tap(/^Renouveler/, s);
    await t.sheetClosed();
    const m = await moneyOf(t, "sophie");
    ok(m.used === 0 && m.pays.some(p => p.amount === 144 && p.status === "en_attente"), `facturées à part : ${JSON.stringify(m)}`);
    await t.undoToast(/Forfait de Sophie renouvelé/);
  });
  await t.step("« Les offrir » : 0 sur 10, rien de plus à payer", async () => {
    const s = await open();
    await t.tap(/Les offrir/, s);
    await t.tap(/^Renouveler/, s);
    await t.sheetClosed();
    const m = await moneyOf(t, "sophie");
    ok(m.used === 0 && !m.pays.some(p => p.amount === 144) && m.pays.filter(p => p.status !== "paye").length === 1, `offertes : ${JSON.stringify(m)}`);
  });
});

J("C46", "coach", "Paiement de Thomas : l'échéance de décembre déplacée en janvier n'efface aucun mois ; payé en partie, le reste reste dû partout (C03, C05)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  await t.step("carte « 150 € en retard » → 100 € reçus : « Garder 50 € à payer » est coché, et c'est ce qui est demandé ensuite", async () => {
    await t.tap(/^Marquer payé$/, await onCard(t, /Thomas : 150 € en retard/));
    const s = await t.sheetOpen(/Marquer payé/);
    await s.getByRole("textbox", { name: "Montant en euros" }).fill("100");
    await t.see(/Garder 50 € à payer/);
    await t.shot("paiement-partiel");
    await t.tap(/^Marquer payé$/, s);
    await t.sheetClosed();
    await t.toast(/100 € de Thomas : payé aujourd'hui.* 50 € restent à payer/);
    await t.card(/Thomas : 50 € en retard/).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("le reste dû n'est pas dans la file"); });
    await t.tap(/^Paiements/);
    await t.see(/50 € en retard/);
    const m = await moneyOf(t, "thomas");
    ok(m.pays.some(p => p.amount === 100 && p.status === "paye") && m.pays.some(p => p.amount === 50 && p.status !== "paye"), `paiements : ${JSON.stringify(m.pays.slice(-3))}`);
    await t.tap(/^Aujourd'hui/);
  });
  await t.step("la fiche : le reste passe au 9 janvier, et c'est toujours l'abonnement de décembre", async () => {
    await t.openClient("Thomas");
    await t.ficheTab("Paiements");
    await t.tap(/Abonnement de décembre.*50 €.*corriger ou supprimer/);
    const s = await t.sheetOpen(/Paiement du/);
    await s.locator("input[type=date]").last().fill("2027-01-09");
    await t.see(/C'est toujours l'abonnement de décembre : les mois suivants seront demandés aussi/);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.toast(/Paiement modifié : 50 €, pas encore payé, échéance le 9 janv/);
  });
  await t.step("le 20 janvier : décembre ET janvier sont demandés, rien n'a disparu", async () => {
    await P.clock.setSystemTime(new Date("2027-01-20T09:30:00+01:00"));
    await t.reload();
    const m = await moneyOf(t, "thomas"), due = m.pays.filter(p => p.status !== "paye");
    ok(due.length === 2 && due.reduce((n, p) => n + p.amount, 0) === 200, `le 20 janvier : ${JSON.stringify(due)}`);
    ok(m.nextDue === "2027-02-09", `prochaine échéance : ${m.nextDue}`);
    await t.go("#/coach/activite/eleves");
    await t.see(/200 € en retard/);
  });
});

J("C47", "coach", "Séances à l'unité : celle que l'élève termine crée son paiement une fois ; arrêtée en route, la fiche demande « Facturer » ou « Offrir » (C04)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  await t.step("Julie passe « À la séance », 50 € ; elle termine sa séance de lundi : un paiement, pas deux", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Paiements");
    await t.tap(/^Formule et tarif/);
    const s = await t.sheetOpen(/Formule et tarif/);
    await t.tap(/^À la séance$/, s);
    await s.getByRole("textbox", { name: "Prix par séance en euros" }).fill("50");
    await t.see(/Chaque séance que Julie termine dans son app s'ajoute « en attente » dans (Activité|Paiements)/);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.toast(/Formule de Julie : 50 € la séance/);
    await t.notSee(/séances? pas comptées?/, "les séances du mois déjà payé sont proposées à facturer");
    ok((await liveDays(t, "julie", ["2026-12-21"])) === 1, "séance de lundi pas faite");
    await t.reload();
    const m = await moneyOf(t, "julie");
    ok(m.pays.filter(p => p.amount === 50 && p.date === "2026-12-21").length === 1, `paiements : ${JSON.stringify(m.pays.slice(-3))}`);
  });
  await t.step("mercredi, une séance arrêtée après une série : aucun paiement, la fiche pose la question", async () => {
    await P.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), { store } = await import(${JSON.stringify(`${t.base}src/lib/store.js`)}), { tsAt } = await import(${JSON.stringify(`${t.base}src/lib/dates.js`)});
      const t0 = tsAt("2026-12-23", 18, 0, "Europe/Paris");
      store.update("Séance arrêtée", w0 => {
        let w = E.startSession(E.syncWorld(w0, t0), { clientId: "julie", id: "jr_stop" }, t0);
        const it = E.todayFor(w, "julie", t0 + 1000).items.find(i => i.sets.length && i.blockType === "series");
        w = E.logSet(w, { clientId: "julie", itemId: it.itemId, reps: it.sets[0].reps, kg: it.sets[0].kg }, t0 + 60000);
        return E.abandonSession(w, { clientId: "julie", logId: "jr_stop" }, t0 + 600000);
      });
    })()`);
    await P.clock.setSystemTime(new Date("2026-12-24T09:30:00+01:00"));
    await t.reload();
    ok((await moneyOf(t, "julie")).pays.filter(p => p.amount === 50).length === 1, "la séance arrêtée est facturée toute seule");
    await t.openClient("Julie");
    await t.ficheTab("Paiements");
    await t.see(/1 séance pas comptée/);
    await t.see(/arrêtée en route/);
    await P.locator(".ca-uncounted").first().scrollIntoViewIfNeeded().catch(() => {});
    await t.shot("pas-comptee");
  });
  await t.step("« Facturer 50 € », « Annuler », puis « Offrir » : plus rien à demander, la question ne revient pas", async () => {
    await t.tap(/facturer 50 €/i, ".ca-uncounted");
    await t.undoToast(/50 € en attente pour cette séance/);
    await t.tap(/offrir/i, ".ca-uncounted");
    await t.toast(/Séance offerte : elle ne sera pas facturée/);
    await t.reload();
    await t.notSee(/séance pas comptée/, "la question revient après « Offrir »");
    ok((await moneyOf(t, "julie")).pays.filter(p => p.amount === 50).length === 1, "une séance offerte est facturée");
  });
});

J("C48", "coach", "Julie paie son mois d'avance : « C'est pour quoi ? » propose l'échéance qui vient, rien n'est redemandé le jour dit (C05)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const m0 = await moneyOf(t, "julie");
  ok(m0.nextDue, "Julie n'a pas de prochaine échéance dans la démo");
  await t.step("« Ajouter un paiement » : l'échéance qui vient est choisie, le montant est prêt", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Paiements");
    await t.tap(/^Ajouter un paiement$/);
    const s = await t.sheetOpen(/Ajouter un paiement/);
    await t.see(/C'est pour quoi \?/);
    await t.see(/D'avance, échéance du/);
    await t.shot("paiement-pour-quoi");
    await t.tap(/^Ajouter$/, s);
    await t.sheetClosed();
    await t.toast(/Rien de plus ne sera demandé ce jour-là/);
    await t.see(/est déjà payée/);
  });
  await t.step("dix jours après l'échéance : un seul paiement pour ce mois, aucune carte de retard", async () => {
    await t.page.clock.setSystemTime(new Date(new Date(`${m0.nextDue}T09:30:00+01:00`).getTime() + 10 * 864e5));
    await t.reload();
    const m = await moneyOf(t, "julie");
    ok(m.pays.length === m0.pays.length + 1, `paiements : ${JSON.stringify(m.pays.slice(-3))}`);
    ok(m.pays.every(p => p.status === "paye"), "un paiement est redemandé");
    await t.go("#/coach");
    await t.noCard(/Julie : \d+ € en retard/, "Julie est dite en retard alors qu'elle a payé");
  });
});

J("C49", "coach", "« Modifier la fiche » de Sophie : passer à distance dit ce qui change, ne réécrit pas le passé, s'annule d'un geste ; un hybride sans jour ne s'enregistre pas (C17)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.openClient("Sophie");
  const seen = () => t.saved("demo", (/** @type {any} */ w) => { const c = w.clients.find((/** @type {any} */ x) => x.id === "sophie"); return { format: c.format, formats: c.formats || [], used: c.billing.sessionsUsed, last: w.messages.filter((/** @type {any} */ m) => m.clientId === "sophie").pop().text }; });
  const s0 = await seen();
  await t.step("rien touché : « Enregistrer » est inactif ; « Hybride » sans jour : l'app demande lequel", async () => {
    await t.ficheMore(/^Modifier la fiche/);
    const s = await t.sheetOpen(/Modifier la fiche/);
    const save = s.getByRole("button", { name: "Enregistrer", exact: true });
    ok(await save.isDisabled(), "« Enregistrer » est actif sans changement");
    await t.tap(/^Hybride$/, s);
    await t.see(/Choisis au moins un jour avec toi/);
    // « Enregistrer » répond : il amène à la faute, sans rien enregistrer (jamais un bouton gris sans raison).
    await t.tap(/^Enregistrer$/, s);
    await t.page.waitForTimeout(900);
    ok(await t.page.locator(".sheet[role=dialog]").count() === 1, "la feuille s'est fermée sur un hybride sans jour");
    await t.see(/Choisis au moins un jour avec toi/);
    const r = await seen();
    ok(r.format === s0.format && !r.formats.length && r.last === s0.last, `un hybride sans jour s'enregistre : ${JSON.stringify(r)}`);
    const slid = await t.page.evaluate(() => document.querySelector(".screen").scrollTop);
    ok(slid === 0, `l'écran entier a glissé de ${slid} px`);
  });
  await t.step("« À distance » : la feuille dit ce qui change, le passé et le forfait ne bougent pas", async () => {
    const s = await t.sheetOpen(/Modifier la fiche/);
    await t.tap(/^À distance$/, s);
    await t.see(/Dès aujourd'hui, Sophie s'entraîne sans toi\. Les semaines passées ne changent pas\./);
    await t.see(/Son programme et ses charges ne bougent pas\./);
    await t.shot("modifier-la-fiche");
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.toast(/Fiche de Sophie enregistrée/);
    const r = await seen();
    ok(r.format === "distance" && r.formats.length === 1 && r.formats[0].to === "2026-12-20" && r.formats[0].format === "presentiel", `fiche : ${JSON.stringify(r)}`);
    ok(r.used === s0.used, "le forfait a bougé");
    ok(/tes séances se font maintenant à distance/.test(r.last), `fil : « ${r.last} »`);
  });
  await t.step("« Annuler » : la fiche et le fil d'avant ; puis, à distance, aucune relance inventée", async () => {
    await t.undoToast(/Fiche de Sophie enregistrée/);
    const r = await seen();
    ok(r.format === s0.format && !r.formats.length && r.last === s0.last, `après « Annuler » : ${JSON.stringify(r)}`);
    await t.ficheMore(/^Modifier la fiche/);
    const s = await t.sheetOpen(/Modifier la fiche/);
    await t.tap(/^À distance$/, s);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.go("#/coach");
    await t.see(/Bon(?:jour|soir)/);
    await t.noCard(/Sophie n'a rien noté|Sophie n'a pas fait/, "une relance est inventée après le changement de format");
  });
});

J("C50", "coach", "Séance notée pour la mauvaise élève : elle se rouvre, se corrige série par série, se retire ; forfait, fil et journal suivent (C17)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.openClient("Sophie");
  const seen = () => t.saved("demo", (/** @type {any} */ w) => { const c = w.clients.find((/** @type {any} */ x) => x.id === "sophie"), d = w.days.sophie["2026-12-21"]; return { used: c.billing.sessionsUsed, logs: ((d && d.sessions) || []).map((/** @type {any} */ l) => l.sets.map((/** @type {any} */ x) => x.reps)), last: w.messages.filter((/** @type {any} */ m) => m.clientId === "sophie").pop().text }; });
  const s0 = await seen();
  await t.step("« Séance faite avec moi » : notée ; rouverte, la feuille dit qu'elle l'est déjà, au lieu d'en proposer une neuve", async () => {
    await t.tap(/^Séance faite avec moi$/);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    await t.toast(/Séance notée pour Sophie/);
    ok((await seen()).used === s0.used + 1, "séance pas décomptée");
    await t.tap(/^Séance faite avec moi$|^Corriger ou retirer$/);
    await t.see(/déjà notée aujourd'hui|Notée par toi/);
    if (await t.btn(/^Voir la séance$/).isVisible().catch(() => false)) await t.tap(/^Voir la séance$/);
    await t.see(/Notée par toi\. Corrige un chiffre/);
    await t.shot("seance-notee-par-toi");
  });
  await t.step("une série corrigée : 5 répétitions, enregistré", async () => {
    const s = t.sheet();
    await s.getByRole("button", { name: /^Ajuster Montée sur banc/ }).click();
    await t.tap(/^Régler série par série/, s);
    const f = s.getByRole("textbox", { name: /série 1 : répétitions/ }).first();
    await f.fill("5");
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.toast(/corrigée\. Ses records et ses prochaines charges suivent/);
    ok((await seen()).logs[0].filter((/** @type {number} */ x) => x === 5).length === 1, "la correction n'est pas enregistrée, ou touche une autre série");
  });
  await t.step("« Retirer la séance » : l'app dit ce qui est rendu avant de le faire, puis le fait", async () => {
    await t.page.clock.runFor(50 * 60000);
    await t.tap(/^Séance faite avec moi$|^Corriger ou retirer$/);
    if (await t.btn(/^Voir la séance$/).isVisible().catch(() => false)) await t.tap(/^Voir la séance$/);
    await t.tap(/^Retirer la séance$/, t.sheet());
    await t.see(new RegExp(`Elle est rendue au forfait : ${s0.used} séances décomptées sur 10`));
    await t.see(/Sophie le lira dans vos messages/);
    await t.shot("retirer-la-seance");
    await t.confirm(/^Retirer la séance$/);
    await t.sheetClosed();
    const r = await seen();
    ok(r.used === s0.used && !r.logs.length, `après le retrait : ${JSON.stringify(r)}`);
    ok(/Léa a retiré la séance .* : elle était notée par erreur\./.test(r.last), `fil : « ${r.last} »`);
  });
  await t.step("la séance de Julie, notée dans son app : le coach la lit, il ne peut pas la retirer", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Séances passées");
    await t.page.locator(".ca-past li button").first().click();
    await t.see(/Notée par Julie dans son app/);
    ok(!(await t.sheet().getByRole("button", { name: /Retirer la séance/ }).count()), "la séance de l'élève peut être retirée par le coach");
  });
});

J("C51", "coach", "Séance oubliée samedi : « Autre jour » la range à son jour, la carte s'en va, une seule séance au forfait (C17)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const m0 = await moneyOf(t, "sophie");
  await sophieCard(t);
  await t.openClient("Sophie");
  await t.step("« Autre jour » commence par la séance prévue et pas notée", async () => {
    await t.tap(/^Séance faite avec moi$/);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.tap(/^Autre jour$/, s);
    const opts = await s.getByRole("combobox", { name: "Autre jour" }).locator("option").allInnerTexts();
    ok(opts.some(o => /19 déc.*à noter/.test(o.replace(/[\u00a0\u202f]/g, " "))) && opts.some(o => /déjà notée/.test(o)), `jours proposés : ${opts.join(" | ")}`);
    await t.see(/samedi dernier/);
    await t.shot("autre-jour");
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    await t.toast(/Séance notée pour Sophie, samedi dernier/);
  });
  await t.step("rangée au 19, un seul décompte, le fil dit le jour, la carte a disparu", async () => {
    const r = await t.saved("demo", (/** @type {any} */ w) => ({ day: (w.days.sophie["2026-12-19"].sessions || []).filter((/** @type {any} */ l) => l.by === "coach").length, today: ((w.days.sophie["2026-12-21"] || {}).sessions || []).length, last: w.messages.filter((/** @type {any} */ m) => m.clientId === "sophie").pop().text }));
    ok(r.day === 1 && r.today === 0, `séance rangée : ${JSON.stringify(r)}`);
    ok(/du samedi 19 décembre notée par Léa/.test(r.last), `fil : « ${r.last} »`);
    ok((await moneyOf(t, "sophie")).used === m0.used + 1, "forfait");
    await t.go("#/coach");
    await t.see(/Bon(?:jour|soir)/);
    await t.noCard(/Sophie : séance .* pas notée/, "la carte de samedi est restée");
  });
});

J("C52", "coach", "Tom, invité pour de vrai : son app est sur son téléphone ; ni le fil, ni le message à plusieurs, ni la pause ne disent « envoyé », ni la file « n'a rien noté » ; le message part par WhatsApp ou SMS, déjà écrit", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page;
  let id = "";
  await t.step("inviter Tom, puis « a commencé : démarrer le suivi » : la fiche dit que rien ne passe d'une app à l'autre", async () => {
    await t.tap(/^Élèves$/);
    await t.tap(/^Ajouter un élève$/);
    await t.fill(/^Prénom/, "Tom");
    await t.tap(/^Créer son lien$/);
    await P.waitForFunction(() => /inviter\?eleve=/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'écran de partage ne s'ouvre pas"); });
    id = await P.evaluate(() => decodeURIComponent(location.hash.split("eleve=")[1].split("&")[0]));
    await t.go(`#/coach/eleve/${encodeURIComponent(id)}`);
    await t.tap(/^Tom a commencé : démarrer le suivi$/);
    await t.toast(/Suivi de Tom démarré/);
    await t.see(/Tout se note sur son téléphone/);
    await t.notSee(/Première séance prévue/, "la fiche annonce une première séance qu'elle ne verra pas");
    await t.ficheTab("Programme"); // là où Léa change quelque chose
    await t.see(/n'arrive pas non plus sur son téléphone : préviens Tom toi-même|rien ne passe entre ton app et le téléphone de Tom : préviens Tom toi-même/);
  });
  await t.step("fil : le message est gardé ici, l'app ne dit pas « envoyé » ; WhatsApp et SMS sont prêts, avec le texte", async () => {
    await t.ficheTab("Messages");
    await t.see(/En démo, rien ne part d'ici vers le téléphone de Tom\./);
    await P.locator(".ca-composer textarea").first().fill("Salut Tom ! On garde mardi et jeudi ?");
    await t.tap(/^Envoyer$/, ".ca-composer");
    await t.toast(/^Message gardé ici : rien ne part vers le téléphone de Tom\./);
    const box = P.locator(".ca-away").first();
    const href = async (/** @type {RegExp} */ re) => decodeURIComponent((await box.getByRole("link", { name: re }).getAttribute("href")) || "");
    ok(/^https:\/\/wa\.me\/\?text=Salut Tom ! On garde mardi et jeudi \?$/.test(await href(/par WhatsApp/)), `WhatsApp : ${await href(/par WhatsApp/)}`);
    ok(/^sms:.*Salut Tom ! On garde mardi et jeudi \?$/.test(await href(/par SMS/)), `SMS : ${await href(/par SMS/)}`);
    await box.scrollIntoViewIfNeeded().catch(() => {});
    await t.shot("fil-tom");
  });
  await t.step("message à plusieurs : dix-huit le reçoivent, Tom est nommé avant et après l'envoi", async () => {
    await t.go("#/coach/eleves");
    await t.tap(/^Autres gestes pour tes élèves$/);
    await t.tap(/^Écrire à plusieurs/, t.sheet());
    const s = await t.sheetOpen(/Écrire à plusieurs/);
    await s.getByRole("textbox", { name: "Ton message" }).fill("Pas de séance le 25 décembre. Bonnes fêtes !");
    await t.see(/En démo, ce message n'arrive pas sur le téléphone de Tom\. Envoie-le aussi par WhatsApp ou SMS, depuis ses messages\./);
    await t.shot("message-a-plusieurs");
    await t.tap(/^Envoyer à 18 élèves$/, s);
    await t.sheetClosed();
    await t.toast(/Message envoyé à 18 élèves, chacun dans ses messages\. Rien ne part vers le téléphone de Tom\./);
  });
  await t.step("pause, puis reprise : jamais « Tom voit la pause dans son app »", async () => {
    await t.go(`#/coach/eleve/${encodeURIComponent(id)}`);
    await t.tap(/^Plus d'actions$/);
    await t.tap(/^Mettre en pause/);
    const s = await t.sheetOpen(/Mettre en pause le suivi de Tom/);
    ok(!/dans son app/.test(await textOf(s)), `feuille Pause : « ${(await textOf(s)).slice(0, 260)} »`);
    await t.see(/rien ne part d'ici vers son téléphone : préviens Tom toi-même/);
    await t.tap(/^Mettre en pause$/, s);
    await t.sheetClosed();
    await t.notSee(/voit la pause/, "la fiche dit que Tom voit la pause");
    await t.tap(/^Reprendre le suivi$/);
    await t.toast(/Suivi de Tom repris\. En démo, rien ne part d'ici vers son téléphone/);
  });
  await t.step("dix jours plus tard : pas de « n'a rien noté », pas de séance manquée, pas de bilan vide", async () => {
    await t.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Payé", w => { const c = w.clients.find(x => x.firstName === "Tom"); return c.billing.payments.reduce((x, p) => (p.status === "paye" ? x : E.markPaid(x, { clientId: c.id, paymentId: p.id }, Date.now())), w); }); await store.flush(); });
    await P.clock.setSystemTime(new Date("2026-12-31T09:30:00+01:00"));
    await t.reload();
    await t.go("#/coach");
    await t.see(/Bon(?:jour|soir)/);
    await t.notSee(/Tom n'a rien noté|Bilan de Tom/, "la file juge une app qui ne lui envoie rien");
    await t.go(`#/coach/eleve/${encodeURIComponent(id)}`);
    await t.see(/Tom suit son programme sur son téléphone : en démo, rien n'en arrive ici\./);
    await t.notSee(/Manquée|0 séance sur/, "la fiche compte des séances manquées");
    await t.shot("fiche-tom");
    const r = await t.saved("demo", (/** @type {any} */ w, /** @type {string} */ i) => ({ bilans: w.checkins.filter((/** @type {any} */ k) => k.clientId === i).length, recus: w.decisions.filter((/** @type {any} */ d) => d.clientId === i).length }), id);
    ok(r.bilans === 0 && r.recus === 0, `inventés pour Tom : ${JSON.stringify(r)}`);
  });
});

/** Une petite photo JPEG, d'une couleur donnée, telle que l'appareil la donnerait. @param {any} t @param {string} color @param {string} name */
const photoFile = async (t, color, name) => {
  const url = await t.page.evaluate((/** @type {string} */ c) => { const k = document.createElement("canvas"); k.width = 240; k.height = 320; const x = /** @type {any} */ (k.getContext("2d")); x.fillStyle = c; x.fillRect(0, 0, 240, 320); x.fillStyle = "#fff"; x.fillRect(80, 60, 80, 200); return k.toDataURL("image/jpeg", 0.8); }, color);
  return { name, mimeType: "image/jpeg", buffer: Buffer.from(url.split(",")[1], "base64") };
};
/** Progrès → « Ajouter une photo », puis attend `n` photos vraiment lisibles. @param {any} t @param {string} color @param {number} n */
const addPhoto = async (t, color, n) => {
  const btn = t.page.getByRole("button", { name: /^Ajouter une photo$/ }).locator("visible=true").first();
  await btn.scrollIntoViewIfNeeded().catch(() => { throw new Check("pas de bouton « Ajouter une photo » dans Progrès"); });
  const [fc] = await Promise.all([t.page.waitForEvent("filechooser", { timeout: 8000 }), btn.click()]);
  await fc.setFiles(await photoFile(t, color, `photo-${n}.jpg`));
  await photosSeen(t, n);
};
/** `n` photos affichées dans Progrès, chacune décodée (jamais une case grise). @param {any} t @param {number} n */
const photosSeen = async (t, n) => {
  await t.page.waitForFunction((/** @type {number} */ k) => { const l = [...document.querySelectorAll(".sa-ph-grid img")]; return l.length === k && l.every(i => /** @type {any} */ (i).naturalWidth > 0); }, n, { timeout: 9000 })
    .catch(async () => { throw new Check(`photos lisibles : ${await t.page.evaluate(() => [...document.querySelectorAll(".sa-ph-grid img")].map(i => /** @type {any} */ (i).naturalWidth).join(", "))} (attendu ${n})`); });
};

J("E63", "élève", "Élève invitée, nouveau téléphone : Moi › « Créer une sauvegarde », photo comprise ; sur un téléphone neuf, « J'ai une sauvegarde de mon suivi » rend SON app, sa pesée et sa photo, sans refaire l'invitation (VE-08)", { key: true, se: true }, async t => {
  let link = "", file = "";
  await t.step("Samuel invite Nadia", async () => {
    await t.enterCoach("Samuel", "Bleu");
    link = (await makeInvite(t, "Nadia")).link;
  });
  const s = await t.spawn("ancien téléphone : ");
  t.current = s;
  await s.step("Nadia s'inscrit, note son poids et ajoute une photo", async () => {
    await s.page.goto(link);
    await s.settle();
    await joinFlow(s, { coach: "Samuel", first: "Nadia" });
    await s.see(/Bon(?:jour|soir) Nadia/);
    await s.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Pesée", w => E.logWeight(w, { clientId: w.me.clientId, kg: 61.4 }, Date.now())); await store.flush(); });
    await openProgres(s, "poids");
    await addPhoto(s, "#335577", 1);
  });
  await s.step("Moi : rien n'existe ailleurs, « Créer une sauvegarde » dit ce qu'elle contient et où la ranger", async () => {
    await s.tap(/^Moi$/);
    await openMoi(s, "donnees");
    await s.see(/en démo, Samuel n'en reçoit rien\. Seule une sauvegarde te suit sur un nouveau\./);
    await s.tap(/^Créer une sauvegarde/);
    const sh = await s.sheetOpen(/Ta sauvegarde/);
    await s.see(/Une photo, dans le fichier\./);
    await s.see(/Sur un nouveau téléphone, ouvre l'app, touche « J'ai un coach », puis « J'ai une sauvegarde »/);
    await s.shot("1-sauvegarde");
    const [dl] = await Promise.all([s.page.waitForEvent("download", { timeout: 10000 }), s.tap(/^Enregistrer le fichier$/, sh)]);
    ok(/^mon-suivi-complet-.+\.json$/.test(dl.suggestedFilename()), `nom : ${dl.suggestedFilename()}`);
    file = join(OUT, `E63-${t.ctxName}-sauvegarde.json`);
    await dl.saveAs(file);
    await s.toast(/Sauvegarde enregistrée/);
    await s.see(/Dernière sauvegarde : aujourd'hui, avec une photo\./);
  });
  const n = await t.spawn("nouveau téléphone : ");
  t.current = n;
  await n.step("téléphone neuf : un autre fichier est refusé, le sien rend tout", async () => {
    await n.open("#/");
    await n.tap(/^J'ai un coach/);
    await n.tap(/^J'ai une sauvegarde$/, await n.sheetOpen(/Ouvre ton lien/));
    const sh = await n.sheetOpen(/Retrouver mon suivi/);
    const pick = async (/** @type {any} */ f) => { const [fc] = await Promise.all([n.page.waitForEvent("filechooser", { timeout: 8000 }), n.tap(/^Choisir mon fichier$/, sh)]); await fc.setFiles(f); };
    await pick({ name: "liste.json", mimeType: "application/json", buffer: Buffer.from('{"courses":["lait"]}') });
    await n.see(/Ce fichier n'est ni ton suivi ni une sauvegarde Élan/);
    await pick(file);
    await n.see(/Suivi retrouvé/);
    await n.see(/Le suivi de Nadia, avec Samuel/);
    await n.see(/Ta photo revient avec\./);
    await n.shot("2-retrouve");
    await n.tap(/^Ouvrir mon suivi$/, sh);
    await n.see(/Bon(?:jour|soir) Nadia/, { timeout: 12000, msg: "le suivi de Nadia ne s'ouvre pas sur le nouveau téléphone" });
  });
  await n.step("sa pesée et sa photo y sont ; elle reste l'élève de Samuel", async () => {
    await openProgres(n, "poids");
    await photosSeen(n, 1);
    const r = await n.saved("demo", (/** @type {any} */ w) => ({ me: w.clients.find((/** @type {any} */ c) => c.id === w.me.clientId).firstName, coach: w.coach.firstName, kg: Object.values(w.days[w.me.clientId]).map((/** @type {any} */ d) => d.weight && d.weight.kg).filter(Boolean) }));
    ok(r.me === "Nadia" && r.coach === "Samuel" && r.kg.length === 1 && r.kg[0] === 61.4, `monde rendu : ${JSON.stringify(r)}`);
  });
  /** @param {any} x @param {any} sh */
  const choose = async (x, sh) => { const [fc] = await Promise.all([x.page.waitForEvent("filechooser", { timeout: 8000 }), x.tap(/^Choisir mon fichier$/, sh)]); await fc.setFiles(file); await x.see(/Suivi retrouvé/); };
  const r = await t.spawn("nouveau téléphone, lien rouvert d'abord : ");
  t.current = r;
  await r.step("rouvrir le lien de Samuel ne ferme pas la porte : la sauvegarde se remet depuis l'invitation (RE-01)", async () => {
    await r.page.goto(link);
    await r.settle();
    await r.see(/Samuel t'invite sur Élan/);
    await r.shot("3-invitation");
    await r.tap(/^J'ai une sauvegarde de mon suivi$/);
    const sh = await r.sheetOpen(/Retrouver mon suivi/);
    await choose(r, sh);
    await r.notSee(/remplace/i, "rien n'était commencé ici, et la feuille annonce un remplacement");
    await r.tap(/^Ouvrir mon suivi$/, sh);
    await r.see(/Bon(?:jour|soir) Nadia/, { timeout: 12000, msg: "le suivi ne s'ouvre pas depuis l'invitation" });
  });
  await r.step("et depuis Moi : « Restaurer une sauvegarde » prévient de ce qu'elle remplace, avant d'agir", async () => {
    await r.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Pesée", w => E.logWeight(w, { clientId: w.me.clientId, kg: 70 }, Date.now())); await store.flush?.(); });
    await r.tap(/^Moi$/);
    await openMoi(r, "donnees");
    await r.tap(/^Restaurer une sauvegarde/);
    const sh = await r.sheetOpen(/Retrouver mon suivi/);
    await choose(r, sh);
    await r.see(/Elle remplace le suivi déjà ouvert sur ce téléphone/);
    await r.tap(/^Remplacer par cette sauvegarde$/, sh);
    await r.see(/Bon(?:jour|soir) Nadia/, { timeout: 12000 });
    const kg = await r.saved("demo", (/** @type {any} */ w) => Object.values(w.days[w.me.clientId]).map((/** @type {any} */ d) => d.weight && d.weight.kg).filter(Boolean));
    ok(kg.length === 1 && kg[0] === 61.4, `pesées après la restauration : ${kg.join(", ")}`);
  });
});

J("S07", "solo", "Solo, nouveau téléphone, photos comprises : sauvegarder, tout effacer, puis « J'ai déjà une sauvegarde » dès le premier écran ; un fichier coupé en route ne change rien (VE-08)", { key: true, se: true }, async t => {
  let file = "";
  await t.step("deux photos dans Progrès, puis « Créer une sauvegarde » : elles sont dans le fichier", async () => {
    await soloStart(t, { first: "Nora" });
    await openProgres(t, "poids");
    await addPhoto(t, "#335577", 1);
    await addPhoto(t, "#775533", 2);
    await t.tap(/^Moi$/);
    await openMoi(t, "donnees");
    await t.tap(/^Créer une sauvegarde/);
    const s = await t.sheetOpen(/Ta sauvegarde/);
    await t.see(/2 photos, dans le fichier\./);
    const [dl] = await Promise.all([t.page.waitForEvent("download", { timeout: 10000 }), t.tap(/^Enregistrer le fichier$/, s)]);
    ok(/^sauvegarde-.+\.json$/.test(dl.suggestedFilename()), `nom : ${dl.suggestedFilename()}`);
    file = join(OUT, `S07-${t.ctxName}-sauvegarde.json`);
    await dl.saveAs(file);
    await t.see(/Dernière sauvegarde : aujourd'hui, avec 2 photos\./);
  });
  await t.step("« Effacer mes données » compte ce qui part, puis efface tout", async () => {
    await t.tap(/^Effacer mes données/);
    const s = await t.sheetOpen(/Effacer toutes tes données/);
    ok(/2 photos/.test(await textOf(s)), "la feuille ne compte pas les photos");
    await t.tap(/^Tout effacer$/, s);
    await t.page.waitForFunction(() => location.hash === "#/" || location.hash === "", null, { timeout: 8000 });
  });
  const restore = async (/** @type {any} */ f) => {
    const [fc] = await Promise.all([t.page.waitForEvent("filechooser", { timeout: 8000 }), t.tap(/^J'ai déjà une sauvegarde/)]);
    await fc.setFiles(f);
  };
  await t.step("fichier coupé en route (au milieu de la deuxième photo) : annoncé, « Annuler » ne laisse rien ici", async () => {
    await t.tap(/Je m'entraîne sans coach/);
    const all = readFileSync(file);
    await restore({ name: "sauvegarde.json", mimeType: "application/json", buffer: all.subarray(0, all.lastIndexOf('"data":"') + 60) });
    const c = await t.sheetOpen(/Restaurer cette sauvegarde|Ce fichier est incomplet/);
    if (/Restaurer cette/.test(await textOf(c))) await t.tap(/^Restaurer$/, c);
    const cut = await t.sheetOpen(/Ce fichier est incomplet/);
    await t.tap(/^Annuler$/, cut);
    await t.sheetClosed();
    await t.see(/J'ai déjà une sauvegarde/);
  });
  await t.step("le bon fichier : tout revient, les deux photos s'ouvrent", async () => {
    await restore(file);
    const c = await t.sheetOpen(/Restaurer cette sauvegarde/);
    ok(/2 photos/.test(await textOf(c)), "la confirmation ne dit pas les photos");
    await t.tap(/^Restaurer$/, c);
    await t.toast(/Sauvegarde restaurée, 2 photos comprises\./);
    await t.see(/Bon(?:jour|soir) Nora/);
    await openProgres(t, "poids");
    await photosSeen(t, 2);
    await t.notSee(/Image introuvable/);
  });
});

/* ============== La vraie vie, côté élève : hier, le poids, une grossesse, le partage, les saisies (jours vécus un par un) ============== */

/**
 * Un monde vécu jour après jour, dans la page, avec les commandes de l'app, puis ouvert à `at`. `build` tourne dans la page ;
 * il reçoit `E` (moteur), `T(jour, h, m)`, `add(jour, n)`, `coached(o)` (Nadia suivie par Léa), `solo(o)` (Nadia seule),
 * `session(w, instant, set?)` (une séance faite en entier, `set(exercice, série, valeurs)` change ce qui est noté, null : pas faite),
 * `demo()` (la démo du lundi 21 décembre, 9 h 30) et `live(w, dernier jour, chaque?)` (les jours d'après, un par un, app ouverte
 * chaque matin ; `chaque(monde, jour)` ajoute ce qui s'y passe).
 * @param {any} t @param {string} at @param {string} hash @param {(o: any) => any} build
 */
async function liveWorld(t, at, hash, build) {
  await t.page.clock.install({ time: new Date(at) });
  await t.open("#/");
  await t.page.evaluate(`(async () => {
    const from = m => import(${JSON.stringify(t.base)} + m);
    const E = await from("src/engine/index.js"), D = await from("src/lib/dates.js"), S = await from("src/demo/simulate.js"), I = await from("src/lib/idb.js"), O = await from("src/views/student/onboarding-solo.js");
    const TZ = "Europe/Paris", T = (day, h = 9, m = 0) => D.tsAt(day, h, m, TZ), NON = { avis_medecin: false, douleur_poitrine: false, malaise: false, os_articulations: false, coeur_tension: false, grossesse: false, autre: false };
    const coached = o => {
      const t0 = T(o.start), g = o.goal || "remise_en_forme";
      let w = { v: 1, ns: "demo", createdAt: t0, coach: S.demoCoach(), clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };
      w = E.addClient(w, { firstName: "Nadia", level: o.level || "complet", goal: { type: g, label: g }, timezone: TZ, id: "nadia", templateId: o.templateId || "tpl-fullbody-debutant", sex: "F", heightCm: 165, birthYear: 1990, nutrition: o.nutrition, format: "distance" }, t0);
      w = E.acceptInvite(w, { code: w.clients[0].invite.code }, t0);
      w = E.answerHealth(w, { clientId: "nadia", answers: NON }, t0);
      for (const [scope, value] of Object.entries(o.consent || {})) w = E.setConsent(w, { clientId: "nadia", scope, value }, t0);
      return { ...w, me: { clientId: "nadia" } };
    };
    const solo = o => O.buildSoloWorld({ firstName: "Nadia", goal: o.goal || "remise_en_forme", level: o.level || "complet", days: 3, answers: NON, templateId: o.templateId || "tpl-fullbody-debutant", timezone: TZ }, T(o.start));
    const session = (w, now, set) => {
      const id = w.me.clientId, w1 = E.startSession(w, { clientId: id }, now);
      if (w1 === w) return w;
      let x = w1, at = now + 60000;
      for (const it of E.todayFor(x, id, at).items) it.sets.forEach((s, i) => {
        let v = {};
        for (const k of ["reps", "kg", "sec", "m"]) if (typeof s[k] === "number") v[k] = s[k];
        if (set) { v = set(it, i, v); if (!v) return; }
        x = E.logSet(x, { clientId: id, itemId: it.itemId, ...v }, at += 90000);
      });
      return E.finishSession(x, { clientId: id, rpe: 6 }, at + 60000);
    };
    const demo = () => S.simulate({ seed: 20261220, now: T("2026-12-21", 9, 30) });
    const live = (w, last, each) => {
      for (let k = "2026-12-22"; k <= last; k = D.addDays(k, 1)) { w = E.syncWorld(w, T(k, 7)); if (each) w = each(w, k) || w; }
      return w;
    };
    const w = (${build.toString()})({ E, T, add: D.addDays, coached, solo, session, demo, live, NON });
    const r = await I.idbWriteWorld(w.ns, { ...E.syncWorld(w, Date.now()), createdAt: Date.now() });
    if (!r.ok) throw new Error("monde refusé");
  })()`);
  await t.open(hash);
  await t.page.reload();
  await t.settle();
}

/** Une démo déjà utilisée (Julie a noté son poids lundi) : rouverte un autre jour, elle est gardée telle quelle. @param {any} t */
const usedDemo = t => t.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Pesée", w => E.logWeight(w, { clientId: "julie", kg: 61.2 }, Date.now())); await store.flush(); });

J("E64", "élève", "« Je l'ai faite hier » : Julie a oublié de noter sa séance de mercredi ; elle se note jeudi matin, à son jour, sans rien changer à aujourd'hui, et s'annule à l'identique (VE-12)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await usedDemo(t);
  await t.page.clock.setSystemTime(new Date("2026-12-24T09:00:00+01:00"));
  await t.reload();
  const seen = () => t.saved("demo", (/** @type {any} */ w) => ({ day: ((w.days.julie["2026-12-23"] || {}).sessions || []).map((/** @type {any} */ l) => `${l.status}${l.late ? " après coup" : ""}`), next: ((w.days.julie["2026-12-24"] || {}).sessions || []).length, open: Object.values(w.days.julie).some((/** @type {any} */ d) => (d.sessions || []).some((/** @type {any} */ l) => l.status === "en_cours")) }));
  await t.step("Séances : « je l'ai faite hier » ouvre la séance prévue, prête à noter", async () => {
    await t.go("#/eleve/seances");
    await t.tap(/je l'ai faite hier$/);
    await t.sheetOpen(/Séance d'hier/);
    await t.see(/Voici ce qui était prévu\. Touche un exercice pour corriger ce qui a changé\./);
    await t.shot("seance-d-hier");
    await t.tap(/^Noter la séance$/, t.sheet());
    await t.sheetClosed();
    await t.toast(/notée pour hier\./);
  });
  await t.step("rangée à mercredi, « Faite » dans sa semaine ; rien aujourd'hui, rien d'ouvert ; Léa la lit", async () => {
    const r = await seen();
    ok(r.day.join() === "faite après coup" && r.next === 0 && !r.open, `journal : ${JSON.stringify(r)}`);
    await t.undoToast(/notée pour hier/);
    const u = await seen();
    ok(!u.day.length && u.next === 0, `après « Annuler » : ${JSON.stringify(u)}`);
  });
});

J("E65", "élève", "Pesée mal tapée hier (58,6 au lieu de 65) : la carte « perd du poids vite » ne tient pas ; « Corriger une pesée » dans Progrès › Poids et photos la remet d'aplomb chez Nadia et chez Léa, et « Annuler » revient en arrière (VE-12, VE-09)", { key: true, se: true }, async t => {
  await liveWorld(t, "2027-01-04T09:00:00+01:00", "#/eleve/progres/poids", ({ E, T, add, coached }) => {
    let w = coached({ start: "2026-12-21", goal: "perte_de_poids", consent: { corps: true } });
    for (let d = 0; d < 13; d++) w = E.logWeight(E.syncWorld(w, T(add("2026-12-21", d), 6)), { clientId: "nadia", kg: 65 }, T(add("2026-12-21", d), 7));
    return E.logWeight(E.syncWorld(w, T("2027-01-03", 6)), { clientId: "nadia", kg: 58.6 }, T("2027-01-03", 7));
  });
  const kg = () => t.saved("demo", (/** @type {any} */ w) => w.days.nadia["2027-01-03"].weight.kg);
  await t.step("Progrès › Poids et photos › « Corriger une pesée » : hier est ouvert, 65 kg, « Noter »", async () => {
    await t.tap(/^Corriger une pesée$/);
    const s = t.sheet();
    const f = s.getByRole("textbox", { name: /^Poids/ }).first();
    await f.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("le jour à corriger ne s'ouvre pas sur la pesée"); });
    await f.fill("65");
    await t.shot("corriger-une-pesee");
    await t.tap(/^Noter$/, s);
    await t.toast(/Pesée d'hier corrigée : 65 kg\./);
    ok((await kg()) === 65, "la pesée d'hier n'est pas corrigée");
  });
  await t.step("« Annuler » rend 58,6 ; Léa n'a jamais « perd du poids vite » pour une seule pesée mal tapée", async () => {
    await t.undoToast(/Pesée d'hier corrigée/);
    ok((await kg()) === 58.6, "« Annuler » ne rend pas la pesée d'avant");
    await t.toCoach();
    await t.see(/Bon(?:jour|soir)/);
    await t.notSee(/perd du poids vite/, "une pesée mal tapée déclenche une alerte chez Léa");
  });
});

J("E66", "élève", "Dictée d'un autre jour : « hier j'ai fait ma séance… avant-hier j'ai mangé une pizza » se range à hier et avant-hier, rien aujourd'hui ; un jour qu'on ne sait pas se demande (VE-12)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await usedDemo(t);
  await t.page.clock.setSystemTime(new Date("2026-12-24T09:00:00+01:00"));
  await t.reload();
  const say = async (/** @type {string} */ text) => {
    await t.go("#/eleve");
    await t.go("#/eleve/dicter");
    const b = t.page.getByRole("textbox").locator("visible=true").first();
    await b.waitFor({ state: "visible", timeout: 6000 });
    await b.fill(text);
    await t.tap(/^Continuer$/);
  };
  await t.step("deux jours dans la même phrase : chacun a son titre, « Tout noter » les range à leur jour", async () => {
    await say("hier j'ai fait ma séance, presse à cuisses 3 fois 10 à 20 kilos. Avant-hier j'ai mangé une pizza");
    await t.see(/Hier, mercredi 23 décembre/, { timeout: 12000, msg: "rien n'est rangé sous « Hier »" });
    await t.see(/Mardi 22 décembre/);
    await t.shot("dictee-deux-jours");
    await t.tap(/^Tout noter/);
    await t.see(/notée? pour hier/, { timeout: 9000 });
    const r = await t.saved("demo", (/** @type {any} */ w) => ({ hier: ((w.days.julie["2026-12-23"] || {}).sessions || []).length, avant: ((w.days.julie["2026-12-22"] || {}).meals || []).length, today: { s: ((w.days.julie["2026-12-24"] || {}).sessions || []).length, m: ((w.days.julie["2026-12-24"] || {}).meals || []).length } }));
    ok(r.hier === 1 && r.avant === 1 && !r.today.s && !r.today.m, `rangé : ${JSON.stringify(r)}`);
  });
  await t.step("« j'ai fait la séance de lundi » : l'app demande quel jour, au lieu de choisir", async () => {
    await say("j'ai fait la séance de lundi");
    await t.see(/Tu l'as faite quel jour \?/, { timeout: 12000 });
  });
});

J("C53", "coach", "Démo rouverte le lendemain : pas touchée, elle est refaite aux dates du jour, sans bandeau ni démo d'hier affichée un instant ; modifiée, elle est gardée et l'app propose de repartir d'une démo du jour", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const created = () => t.world(w => new Date(w.createdAt).toISOString().slice(0, 10));
  /** Ce que l'écran a montré pendant la réouverture : le bandeau, même une image. */
  const reopen = async (/** @type {string} */ day) => {
    await t.idle();
    await t.page.clock.setSystemTime(new Date(`${day}T09:30:00+01:00`));
    await t.page.addInitScript(() => { const seen = /** @type {any} */ (window).__bandeau = []; new MutationObserver(() => { const a = document.querySelector(".sb-demo-age-t"); if (a) seen.push(a.textContent); }).observe(document, { childList: true, subtree: true }); });
    await t.page.reload();
    await t.settle();
    await t.see(/Bon(?:jour|soir)/);
    return t.page.evaluate(() => /** @type {any} */ (window).__bandeau.length);
  };
  await t.step("mardi, démo pas touchée : celle de mardi, jamais « Ta démo date du lundi 21 décembre »", async () => {
    const n = await reopen("2026-12-22");
    ok((await created()) === "2026-12-22", `démo du ${await created()}`);
    ok(n === 0, "le bandeau « Ta démo date du … » s'affiche sur une démo du jour");
  });
  await t.step("un message envoyé mardi : mercredi, la démo est gardée, et l'app propose de repartir", async () => {
    await t.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Message", w => E.sendMessage(w, { clientId: "julie", from: "coach", kind: "texte", text: "On garde ton programme cette semaine." }, Date.now())); await store.flush(); });
    const n = await reopen("2026-12-23");
    ok((await created()) === "2026-12-22" && n > 0, `démo modifiée : créée le ${await created()}, bandeau vu ${n} fois`);
    await t.see(/Ta démo date du mardi 22 décembre\./);
    await t.tap(/^Repartir d'une démo du jour$/);
    await t.tap(/^Repartir$/, await t.sheetOpen(/Repartir d'une démo du jour/));
    await t.toast(/Démo du jour prête/);
    ok((await created()) === "2026-12-23", "la démo n'est pas repartie au jour dit");
    await t.notSee(/Ta démo date du/, "le bandeau reste après le nouveau départ");
  });
});

J("E67", "élève", "« Je suis enceinte de deux mois » écrit à Léa pendant qu'une baisse de calories attend : la proposition tombe, plus aucun objectif de calories ni date de règles, et Léa lit pourquoi (VE-07)", { key: true, se: true }, async t => {
  await liveWorld(t, "2027-01-18T09:00:00+01:00", "#/coach", ({ E, T, add, coached, session }) => {
    let w = coached({ start: "2026-12-21", goal: "perte_de_poids", templateId: "tpl-perte-poids-circuit", nutrition: "calories", consent: { corps: true, nutrition: true } });
    w = E.setCycleSettings(w, { clientId: "nadia", enabled: true, regular: true, share: "phase" }, T("2026-12-21", 9, 1));
    for (const s of ["2026-10-26", "2026-11-23", "2026-12-21"]) for (let i = 0; i < 4; i++) w = E.logCycle(w, { clientId: "nadia", date: add(s, i), flow: "moyen" }, T("2026-12-25", 8));
    for (let d = 0; d < 28; d++) {
      const day = add("2026-12-21", d);
      w = E.logWeight(E.syncWorld(w, T(day, 6)), { clientId: "nadia", kg: 65 + (d % 2) * 0.1 }, T(day, 7));
      if (E.todayFor(w, "nadia", T(day, 18)).kind === "seance") w = session(w, T(day, 18), (/** @type {any} */ it, /** @type {number} */ i, /** @type {any} */ v) => (it.target.kind === "calibrage" ? { ...v, kg: 6 } : v));
      w = E.syncWorld(w, T(day, 21));
    }
    return w;
  });
  const low = () => t.saved("demo", (/** @type {any} */ w) => w.decisions.filter((/** @type {any} */ d) => d.kind === "calories" && d.status === "proposee").length);
  await t.step("chez Léa, « −150 kcal par jour ? » attend son accord", async () => {
    await t.seeCard(/Nadia : .*1 550 kcal par jour \?/);
    ok((await low()) === 1, "pas de proposition de baisse au départ (test impossible)");
  });
  await t.step("Nadia l'écrit dans le fil", async () => {
    await t.go("#/eleve/fil");
    const b = t.page.locator("textarea").locator("visible=true").first();
    await b.fill("Au fait, je suis enceinte de deux mois !");
    await t.page.getByRole("button", { name: "Envoyer à Léa", exact: true }).locator("visible=true").first().click();
    await t.idle();
    ok((await low()) === 0, "la baisse de calories attend toujours");
  });
  await t.step("Aujourd'hui : la question est posée avec douceur, aucun objectif de calories", async () => {
    await t.go("#/eleve");
    await t.see(/Une grossesse, ou un accouchement récent \?/);
    await t.see(/Mettre à jour ma santé/);
    await t.shot("apres-l-annonce");
    const meals = await flatOf(await openDay(t, "Mes repas"));
    ok(/l'app ne calcule pas d'objectif de calories/.test(meals), `« Mes repas » : ${meals}`);
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    await t.go("#/eleve/cycle");
    await t.see(/Pas de compte des jours/);
    await t.notSee(/Prochaines règles/, "« Mon cycle » annonce encore une date de règles");
  });
  await t.step("Léa : plus de carte de baisse ; son bilan dit pourquoi", async () => {
    await t.toCoach();
    await t.see(/Bon(?:jour|soir)/);
    await t.notSee(/1 550 kcal/, "la carte de baisse est restée dans la file");
    await t.go("#/coach/bilans");
    await t.see(/Pas de baisse de calories/);
    await t.see(/Nadia t'a parlé d'une grossesse ou d'un accouchement récent/);
  });
});

J("S08", "solo", "Solo, un kilo de moins par semaine pendant un mois : « Ton poids baisse vite » sur Aujourd'hui ; « Compris » la range une semaine, Progrès la garde, puis elle revient (VE-09)", { key: true, se: true }, async t => {
  const fast = (/** @type {any} */ { E, T, add, solo }) => {
    let w = solo({ start: "2026-12-21", goal: "perte_de_poids", templateId: "tpl-perte-poids-circuit" });
    const id = w.me.clientId;
    for (let d = 0; d <= 28; d++) w = E.logWeight(E.syncWorld(w, T(add("2026-12-21", d), 6)), { clientId: id, kg: Math.round((70 - d * 0.95 / 7) * 10) / 10 }, T(add("2026-12-21", d), 7));
    return w;
  };
  await liveWorld(t, "2027-01-18T09:00:00+01:00", "#/solo", fast);
  await t.step("Aujourd'hui le dit, « Compris » la range", async () => {
    await t.see(/Ton poids baisse vite/);
    await t.shot("poids-baisse-vite");
    await t.tap(/^Compris$/);
    await t.toast(/Compris\. Tu retrouves ce mot dans Progrès/);
    await t.notSee(/Ton poids baisse vite/, "« Compris » ne la range pas");
    await t.tap(/^Progrès$/);
    await t.see(/Ton poids baisse vite/, { msg: "Progrès ne garde pas l'alerte" });
  });
  await t.step("toujours là six jours après dans Progrès seulement ; au bout d'une semaine, elle revient sur Aujourd'hui", async () => {
    const live = async (/** @type {number} */ n) => {
      await t.page.evaluate(`(async () => {
        const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), { store } = await import(${JSON.stringify(`${t.base}src/lib/store.js`)}), D = await import(${JSON.stringify(`${t.base}src/lib/dates.js`)});
        store.update("Pesées", w => { let x = w; for (let d = 29; d <= 28 + ${n}; d++) { const day = D.addDays("2026-12-21", d); if ((x.days[x.me.clientId][day] || {}).weight) continue; x = E.logWeight(E.syncWorld(x, D.tsAt(day, 6, 0, "Europe/Paris")), { clientId: x.me.clientId, kg: Math.round((70 - d * 0.95 / 7) * 10) / 10 }, D.tsAt(day, 7, 0, "Europe/Paris")); } return x; });
        await store.flush();
      })()`);
      await t.page.clock.setSystemTime(new Date(`2027-01-${18 + n}T09:00:00+01:00`));
      await t.reload("solo");
      await t.go("#/solo");
      await t.see(/Bon(?:jour|soir)/);
    };
    await live(6);
    await t.notSee(/Ton poids baisse vite/, "redit avant une semaine");
    await live(7);
    await t.see(/Ton poids baisse vite/, { msg: "l'alerte ne revient pas après une semaine" });
  });
});

J("E68", "élève", "Poids repris en partage après trois semaines sans : l'app demande quoi faire des 21 pesées d'entre-temps ; « Seulement la suite » les garde pour elle, partout chez Léa (VE-10)", { key: true, se: true }, async t => {
  await liveWorld(t, "2027-01-25T09:00:00+01:00", "#/eleve/confidentialite", ({ E, T, add, coached }) => {
    let w = coached({ start: "2026-12-21", goal: "perte_de_poids", nutrition: "calories", consent: { corps: true, nutrition: true } });
    for (let d = 0; d < 35; d++) {
      const day = add("2026-12-21", d);
      w = E.syncWorld(w, T(day, 6));
      if (d === 14) w = E.setConsent(w, { clientId: "nadia", scope: "corps", value: false }, T(day, 6, 30));
      w = E.logWeight(w, { clientId: "nadia", kg: Math.round((65 + d * 0.1) * 10) / 10 }, T(day, 7));
    }
    return w;
  });
  await t.step("elle rallume « Corps » : la question arrive avant que quoi que ce soit ne parte", async () => {
    await t.page.getByRole("switch", { name: /corps/i }).first().click();
    const s = await t.sheetOpen(/Et ce que tu as déjà noté \?/);
    await t.see(/21 pesées/);
    await t.shot("deja-note");
    await t.tap(/^Seulement la suite/, s);
    await t.sheetClosed();
    await t.see(/Tes 21 pesées notées sans partage restent pour toi : Léa ne les voit pas\./);
  });
  await t.step("chez Léa : la dernière pesée est celle d'avant la coupure, nulle part celles d'entre-temps", async () => {
    await t.toCoach();
    await t.go("#/coach/eleve/nadia?tab=tendances");
    await t.see(/66,3/, { msg: "les pesées d'avant la coupure ont disparu chez Léa" });
    await t.notSee(/68,4|67,\d kg/, "une pesée privée se lit chez Léa");
    for (const h of ["#/coach/eleve/nadia?tab=aujourdhui", "#/coach/eleve/nadia?tab=dossier", "#/coach/bilans", "#/coach/activite", "#/coach/activite/eleves"]) { await t.go(h); await t.notSee(/68,4/, `une pesée privée se lit sur ${h}`); }
  });
  await t.step("« Montrer aussi mes 21 pesées » : Léa les voit toutes", async () => {
    await t.go("#/eleve/confidentialite");
    await t.tap(/^Montrer aussi mes 21 pesées$/);
    await t.toast(/Léa voit maintenant ton poids et tes mensurations, avec tes 21 pesées d'avant\./);
  });
});

J("E69", "élève", "Saisies d'une débutante : « pizza 900 kcal », « 10 pizzas », « 66 kg » tapé en entier, « je pèse 56 kilos » dicté ; l'app lit ce qui se lit et redemande ce qui étonne (VE-11)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-28T09:00:00+01:00", "#/eleve", ({ E, T, add, coached }) => {
    let w = coached({ start: "2026-12-21", goal: "perte_de_poids", nutrition: "calories", consent: { corps: true, nutrition: true } });
    for (let d = 0; d < 7; d++) w = E.logWeight(E.syncWorld(w, T(add("2026-12-21", d), 6)), { clientId: "nadia", kg: 65 }, T(add("2026-12-21", d), 7));
    return w;
  });
  const meals = () => t.saved("demo", (/** @type {any} */ w) => ((w.days.nadia["2026-12-28"] || {}).meals || []).map((/** @type {any} */ m) => m.kcal ?? null));
  await t.step("« pizza 900 kcal » : 900, pas 900 pizzas ; « 10 pizzas » : la question est posée, les calories jamais gardées sans elle", async () => {
    await addMeal(t, "pizza 900 kcal");
    await t.toast(/Repas noté/);
    ok((await meals()).join() === "900", `repas : ${JSON.stringify(await meals())}`);
    await addMeal(t, "10 pizzas");
    await t.see(/10 400 kcal pour ce repas, vraiment \?/);
    await t.shot("dix-pizzas");
    await t.tap(/^Noter sans les calories$/);
    ok((await meals()).length === 2 && (await meals())[1] === null, `repas : ${JSON.stringify(await meals())}`);
  });
  await t.step("pesée « 66 kg » tapée avec l'unité : 66, enregistré", async () => {
    const w = await openDay(t, "Mon poids"), f = w.getByRole("textbox", { name: "Poids (kg)" }).first();
    await f.fill("66 kg");
    await f.blur();
    ok(/^66/.test(await plain(f.inputValue())), `champ : « ${await plain(f.inputValue())} »`);
    await t.tap(/^Noter$/, w);
    await t.toast(/Pesée notée|66 kg/);
    ok((await t.saved("demo", (/** @type {any} */ w) => w.days.nadia["2026-12-28"].weight.kg)) === 66, "la pesée n'est pas enregistrée à 66 kg");
  });
  await t.step("dictée « je pèse 56 kilos » : ligne décochée, la question est posée ; rien n'est noté sans son accord", async () => {
    await t.go("#/eleve/dicter");
    const b = t.page.getByRole("textbox").locator("visible=true").first();
    await b.fill("je pèse 56 kilos");
    await t.tap(/^Continuer$/);
    await t.see(/56 kg, vraiment \?/, { timeout: 12000 });
    ok(await t.btn(/^Tout noter|^Noter/).isDisabled().catch(() => true), "« 56 kg » se note sans avoir répondu à la question");
  });
});

J("C54", "coach", "Séances arrêtées avant la fin, mais faites : bilan, fiche et app de l'élève disent « 3 séances sur 3 », et que Nadia les a arrêtées (VE-13)", { key: true }, async t => {
  await liveWorld(t, "2026-12-28T09:00:00+01:00", "#/coach/bilans", ({ E, T, add, coached }) => {
    let w = coached({ start: "2026-12-21", consent: { corps: true } });
    for (let d = 0; d < 7; d++) {
      const day = add("2026-12-21", d), at = T(day, 18);
      w = E.syncWorld(w, T(day, 6));
      if (E.todayFor(w, "nadia", at).kind !== "seance") continue;
      w = E.startSession(w, { clientId: "nadia", id: `s_${day}` }, at);
      const it = E.todayFor(w, "nadia", at + 1000).items.find((/** @type {any} */ i) => i.blockType === "series" || i.sets.length > 1);
      for (let i = 0; i < 2; i++) w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: it.sets[0].reps || 8, kg: it.sets[0].kg }, at + (i + 1) * 60000);
      w = E.abandonSession(w, { clientId: "nadia", logId: `s_${day}` }, at + 900000);
    }
    return w;
  });
  await t.step("le bilan de Léa : trois sur trois, arrêtées avant la fin", async () => {
    await figures(t);
    await t.see(/3 sur 3/);
    await t.see(/arrêtées avant la fin/);
    await t.notSee(/0 séance sur 3|0 sur 3/, "des séances commencées sont comptées comme pas faites");
    await t.shot("bilan-arretees");
  });
  await t.step("la fiche et l'app de Nadia disent le même compte", async () => {
    await t.go("#/coach/eleve/nadia");
    await t.notSee(/Manquée|Pas faite/, "la fiche dit une séance manquée");
    for (const h of ["#/eleve/seances", "#/eleve/seances/historique"]) {
      await t.go(h);
      await t.notSee(/Pas faite/, `l'élève lit « Pas faite » pour une séance commencée (${h})`);
    }
  });
});

/* ============== La vraie vie, côté coach : la file se tait, revient au bon moment, et ne demande qu'un geste ============== */

/** « Déjà fait » › « À suivre » : ses lignes (« titre · suite ») ; on y reste. @param {any} t @returns {Promise<string[]>} */
async function follows(t) {
  await t.tap(/^Déjà fait/);
  await t.see(/Par l'app, toute seule/);
  const box = t.page.locator(".ca-follow");
  if (!(await box.count())) return [];
  return box.locator("li").evaluateAll((/** @type {any[]} */ l) => l.map(e => [".title", ".subline"].map(q => (e.querySelector(q) || {}).innerText || "").join(" · ").replace(/[\u00a0\u202f]/g, " ")));
}
/** Cartes de la file qui parlent de `re`, dans l'ordre. @param {any} t @param {RegExp} re @returns {Promise<string[]>} */
const cardsOf = async (t, re) => (await t.page.locator(".ca-qwrap").evaluateAll((/** @type {any[]} */ l) => l.map(e => `${(e.querySelector(".ca-hit") || e).getAttribute("aria-label") || ""} ${e.innerText}`.replace(/[\u00a0\u202f]/g, " ").replace(/\s*\n\s*/g, " · ").trim()))).filter((/** @type {string} */ x) => re.test(x));
/** Déplie « Aujourd'hui » (« Voir les 31 autres »), si des sujets sont repliés. @param {any} t */
async function unfold(t) {
  await t.page.locator(".ca-qwrap").first().waitFor({ state: "visible", timeout: 8000 });
  const more = t.page.getByRole("button", { name: /^Voir (?:les \d+ autres|l'autre)/ }).locator("visible=true").first();
  if (await more.count()) { await t.calm(); await more.click(); await t.page.waitForTimeout(250); }
}
/** Rouvre l'app plus tard, un autre jour. @param {any} t @param {string} at */
const later = async (t, at) => { await t.page.clock.setSystemTime(new Date(at)); await t.reload(); };

J("C55", "coach", "Malaise de Julie un vendredi soir : lundi, il est en tête de la file ; vu, c'est le feu vert du médecin qui se suit ; « Pas encore bien » le lendemain ramène la carte, même déjà vue (VE-01)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-28T09:30:00+01:00", "#/coach", ({ E, T, demo, live }) => live(demo(), "2026-12-27", (/** @type {any} */ w, /** @type {string} */ k) => (k === "2026-12-25" ? E.reportAlert(w, { clientId: "julie", kind: "malaise" }, T(k, 18, 12)) : w)));
  await t.step("lundi matin : la première carte est le malaise de vendredi, avec son heure", async () => {
    await unfold(t);
    const c = t.card(/Julie a signalé un malaise vendredi/);
    await c.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("le malaise de vendredi n'est pas dans la file"); });
    ok(/Julie a signalé un malaise vendredi/.test(await t.firstCard()), "le malaise n'est pas en tête de file");
    await t.see(/Signalé vendredi à 18 h 12/);
    await c.scrollIntoViewIfNeeded();
    await t.shot("malaise-du-vendredi");
    await t.cardMore(/Julie a signalé un malaise vendredi/, /^Vu avec Julie$/);
    await t.toast(/^Noté : vu avec Julie\./);
  });
  await t.step("« À suivre » : le feu vert du médecin, et quand la carte revient", async () => {
    const rows = await follows(t);
    ok(rows.some(x => /^Julie attend toujours le feu vert d'un médecin · Vu avec Julie aujourd'hui, revient dans 7 jours si rien ne change$/.test(x)), `« À suivre » : ${rows.join(" | ")}`);
  });
  await t.step("le lendemain, Julie ouvre son app : « Comment ça va depuis ? », « Pas encore bien », repos aujourd'hui", async () => {
    await later(t, "2026-12-29T08:05:00+01:00");
    await t.pickStudent("Julie");
    await t.tap(/^Pas encore bien$/);
    await t.see(/Tu ne vas pas encore bien : repos aujourd'hui, on reprend quand ça va mieux\./);
  });
  await t.step("chez Léa, la carte revient en tête, avec sa réponse, et le feu vert n'est plus répété à côté", async () => {
    await t.toCoach();
    await t.go("#/coach");
    const top = await t.firstCard();
    ok(/Julie ne va pas encore bien depuis son malaise de vendredi/.test(top), `la réponse de Julie n'est pas en tête : ${top.slice(0, 200)}`);
    ok(/Réponse à « Comment ça va depuis \? », ce matin, 8 h 05 : « Pas encore bien »/.test(top), `la carte ne dit pas sa réponse : ${top}`);
    const rows = await follows(t);
    ok(!rows.some(x => /feu vert/.test(x)), `le même sujet deux fois : ${rows.join(" | ")}`);
    await t.shot("pas-encore-bien");
  });
});

J("C56", "coach", "Thomas relancé lundi (silence et paiement) : jeudi, la file se tait et « À suivre » dit quand ça revient ; le lundi d'après, les deux cartes reviennent et rappellent la relance (C07)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-24T09:30:00+01:00", "#/coach", ({ E, T, demo, live }) => {
    let w = demo();
    const at = T("2026-12-21", 9, 40);
    for (const c of E.queue(w, at).filter((/** @type {any} */ c) => c.clientId === "thomas")) w = E.resolveCard(w, c.id, "relancer", at, { reply: { text: c.type === "decrochage" ? "Salut Thomas, tout va bien ?" : "Petit rappel pour décembre." } });
    return live(w, "2026-12-23");
  });
  await t.step("jeudi : rien sur Thomas dans la file, deux lignes dans « À suivre »", async () => {
    await unfold(t);
    ok(!(await cardsOf(t, /Thomas/)).length, "Thomas est encore dans la file, trois jours après la relance");
    const rows = (await follows(t)).filter(x => /^Thomas/.test(x));
    ok(rows.some(x => /^Thomas n'a rien noté depuis 6 jours · Relance envoyée lundi, revient dans 4 jours si rien ne change$/.test(x)), `silence : ${rows.join(" | ")}`);
    ok(rows.some(x => /^Thomas : 150 € en retard de 15 jours · Rappel envoyé lundi, revient /.test(x)), `paiement : ${rows.join(" | ")}`);
    await t.page.locator(".ca-follow li").last().scrollIntoViewIfNeeded();
    await t.shot("a-suivre");
  });
  await t.step("le lundi d'après : les deux cartes reviennent et disent la relance restée sans réponse", async () => {
    await later(t, "2026-12-28T09:30:00+01:00");
    await t.go("#/coach");
    await unfold(t);
    for (const [re, said] of [[/Thomas n'a rien noté depuis 10 jours/, /Relance envoyée le 21 déc\., toujours rien\./], [/Thomas : 150 € en retard de 19 jours/, /Rappel envoyé le 21 déc\., toujours rien reçu\./]]) {
      await t.openCard(re);
      const says = await t.cardSays(t.card(re));
      ok(said.test(says), `la carte ne rappelle pas la relance : ${says}`);
    }
  });
});

J("C57", "coach", "Genou de Julie à 3/10 chaque matin depuis deux semaines : la carte dit la vraie durée et « déjà vu, toujours là » ; vue encore, elle laisse deux semaines de répit et reste dans « À suivre » (C08)", { key: true }, async t => {
  await liveWorld(t, "2027-01-04T09:30:00+01:00", "#/coach", ({ E, T, demo, live }) => {
    const hurt = (/** @type {any} */ w, /** @type {string} */ k) => E.reportPain(w, { clientId: "julie", zone: "genou", score: 3 }, T(k, 8));
    return live(hurt(demo(), "2026-12-21"), "2027-01-04", (/** @type {any} */ w, /** @type {string} */ k) => {
      w = hurt(w, k);
      const c = k < "2027-01-04" && E.queue(w, T(k, 9, 30)).find((/** @type {any} */ c) => c.clientId === "julie" && c.type === "securite");
      return c ? E.resolveCard(w, c.id, "vu", T(k, 9, 30)) : w;
    });
  });
  await t.step("la carte : 15 jours, et ce que Léa en a déjà fait", async () => {
    await unfold(t);
    const c = t.card(/Julie : douleur au genou depuis 15 jours/);
    await c.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de carte pour une douleur de 15 jours"); });
    ok(/Vu avec Julie le 28 déc\., toujours là\./.test(await textOf(c)), `carte : ${await textOf(c)}`);
    await c.scrollIntoViewIfNeeded();
    await t.shot("genou-15-jours");
    await t.cardMore(/Julie : douleur au genou depuis 15 jours/, /^Vu avec Julie$/);
    await t.toast(/^Noté : vu avec Julie\./);
  });
  await t.step("le lendemain, elle n'est plus dans la file : « À suivre » dit quand elle revient", async () => {
    await t.page.waitForTimeout(400);
    ok(!(await cardsOf(t, /douleur au genou depuis/)).length, "la carte est restée dans la file");
    await later(t, "2027-01-05T09:30:00+01:00");
    await unfold(t);
    ok(!(await cardsOf(t, /douleur au genou depuis/)).length, "la carte revient dès le lendemain");
    const rows = await follows(t);
    ok(rows.some(x => /^Julie : douleur au genou depuis 16 jours · Vu avec Julie hier, revient dans 13 jours si rien ne change$/.test(x)), `« À suivre » : ${rows.join(" | ")}`);
  });
});

J("C58", "coach", "Chloé, en rythme libre, fait ses deux séances quand ça l'arrange : jamais « à relancer » entre deux ; après huit jours sans rien, la carte le dit et rappelle son rythme (C07)", {}, async t => {
  await liveWorld(t, "2027-01-08T09:30:00+01:00", "#/coach", ({ T, demo, live, session }) => {
    const as = (/** @type {any} */ w, /** @type {any} */ id) => ({ ...w, me: { ...w.me, clientId: id } });
    const monThu = (/** @type {any} */ w, /** @type {string} */ k) => ([1, 4].includes(new Date(T(k, 12)).getUTCDay()) ? as(session(as(w, "chloe"), T(k, 18)), "julie") : w);
    return live(monThu(demo(), "2026-12-21"), "2027-01-07", monThu);
  });
  await t.step("vendredi 8 : hier, elle s'est entraînée ; rien dans la file, sa fiche ne la dit pas en retard", async () => {
    await unfold(t);
    ok(!(await cardsOf(t, /Chloé n'a|Chloé : pas de séance/)).length, "Chloé est « à relancer » entre deux séances libres");
    await t.openClient("Chloé");
    await t.notSee(/Pas faite|Manquée|n'a rien noté/, "la fiche de Chloé la dit en retard");
  });
  await t.step("une semaine après sa dernière séance : la carte, avec son rythme", async () => {
    await later(t, "2027-01-15T09:30:00+01:00");
    await t.go("#/coach");
    await unfold(t);
    await t.openCard(/Chloé n'a rien noté depuis 8 jours/);
    const says = await t.cardSays(t.card(/Chloé n'a rien noté depuis 8 jours/));
    ok(/Rythme libre : 2 séances par semaine, quand ça l'arrange\./.test(says), `la carte ne dit pas son rythme : ${says}`);
  });
});

J("C59", "coach", "Gérard doit quatre séances : une seule carte, un seul message, qui dit le total ; ensuite, tout part dans « À suivre » (C05, C08)", { key: true, se: true }, async t => {
  await liveWorld(t, "2027-01-08T09:30:00+01:00", "#/coach", ({ E, T, demo, live }) => {
    const note = (/** @type {any} */ w, /** @type {string} */ k) => (["2026-12-21", "2026-12-23", "2026-12-28", "2026-12-30"].includes(k) ? E.logSessionForClient(w, { clientId: "gerard", date: k }, T(k, 12)) : w);
    return live(note(demo(), "2026-12-21"), "2027-01-07", note);
  });
  const sent = () => t.world(w => w.messages.filter(m => m.clientId === "gerard" && m.from === "coach" && m.at >= Date.parse("2027-01-08T00:00:00+01:00")).map(m => m.text));
  await t.step("une carte pour les quatre séances", async () => {
    await unfold(t);
    const list = await cardsOf(t, /Gérard : .* en retard/);
    ok(list.length === 1 && /Gérard : 220 € en retard \(4 paiements\)/.test(list[0]), `cartes de Gérard : ${list.join(" | ")}`);
    await t.card(/Gérard : 220 € en retard/).scrollIntoViewIfNeeded();
    await t.shot("quatre-paiements");
  });
  await t.step("« Relancer » : un seul message, avec le total", async () => {
    const s = await writeFor(t, /Gérard : 220 € en retard/, /^Relancer$/);
    const said = await textOf(s);
    ok(t.wide ? /220 € au total/.test(said) : /4 paiements en retard, 220 € au total\./.test(said), `la relance : ${said.slice(0, 300)}`);
    await t.tap(/^Envoyer/, s);
    if (!t.wide) await t.sheetClosed();
    await t.toast(/Gérard/);
    const m = await sent();
    ok(m.length === 1 && /220/.test(m[0]), `messages partis : ${JSON.stringify(m)}`);
  });
  await t.step("les quatre sont rappelés d'un coup : plus de carte", async () => {
    await t.page.waitForTimeout(400);
    ok(!(await cardsOf(t, /Gérard : .* en retard/)).length, "une carte de Gérard reste dans la file");
  });
});

J("C60", "coach", "Léa rentre d'une semaine de vacances : cinq séances en présentiel pas notées, une seule carte ; « Je n'étais pas là » : rien de décompté, rien de manqué ; « Remettre » (C03)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-28T09:30:00+01:00", "#/coach", ({ demo, live }) => live(demo(), "2026-12-27"));
  const used = () => t.world(w => { const b = w.clients.find(c => c.id === "sophie").billing; return b.sessionsUsed; });
  let before = 0;
  await t.step("une carte, qui dit qui et quand", async () => {
    await unfold(t);
    await t.see(/5 séances en présentiel pas notées/);
    await t.see(/Du mar\. 22 déc\. au sam\. 26 déc\. : Sophie \(2\), Gérard \(2\) et Mehdi\./);
    before = await used();
    await t.card(/5 séances en présentiel pas notées/).scrollIntoViewIfNeeded();
    await t.shot("vacances");
  });
  await t.step("« Je n'étais pas là » : un geste, rien de décompté", async () => {
    await t.tap(/^Je n'étais pas là$/, await onCard(t, /5 séances en présentiel pas notées/));
    await t.toast(/^Noté : 5 séances n'ont pas eu lieu, rien n'est décompté\./);
    await t.page.waitForTimeout(400);
    ok(!(await cardsOf(t, /présentiel pas notées/)).length, "la carte reste dans la file");
    ok((await used()) === before, `forfait de Sophie : ${before} → ${await used()}`);
  });
  await t.step("« Déjà fait » › « Remettre » : la carte revient, entière", async () => {
    await putBack(t, /présentiel/, /Remis dans « Aujourd'hui »/);
    await unfold(t);
    await t.see(/5 séances en présentiel pas notées/);
  });
});

J("C61", "coach", "« Envoyer » touché deux fois de suite (60, 140, 300 ms) : un seul message part, et l'écran ne change pas sous le doigt (N-07)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-21T09:40:00+01:00", "#/coach", ({ E, T, demo }) => ["paul", "camille", "lucas"].reduce((/** @type {any} */ w, id, i) => E.sendMessage(w, { clientId: id, from: "eleve", kind: "texte", text: "Je peux faire ma séance demain matin ?" }, T("2026-12-21", 9, 31 + i)), demo()));
  await unfold(t);
  // Tout ce qui part du coach, pas seulement notre mot : sur grand écran, la carte suivante arrive avec un mot déjà prêt.
  const t0 = await t.world(() => Date.now()), answers = () => t.world((w, from) => w.messages.filter(m => m.from === "coach" && m.at >= from).map(m => `${m.clientId} : ${m.text}`), t0);
  let n = 0;
  for (const ms of [60, 140, 300]) {
    await t.step(`deux touchers à ${ms} ms d'écart`, async () => {
      const s = await writeFor(t, /t'a écrit/, /^Répondre/);
      const f = s.getByRole("textbox").locator("visible=true").first();
      await f.fill(`Double toucher ${ms}`);
      await t.page.waitForTimeout(900); // la feuille qui arrive ne répond pas pendant 0,6 s (`SETTLE_MS`)
      const b = await t.btn(/^Envoyer/, s).boundingBox();
      ok(!!b, "bouton « Envoyer » introuvable");
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      await t.page.mouse.click(x, y);
      await t.page.waitForTimeout(ms);
      await t.page.mouse.click(x, y);
      await t.page.waitForTimeout(700);
      n++;
      const a = await answers();
      ok(a.length === n, `${a.length} messages au lieu de ${n} : ${a.join(" | ")}`);
      ok(await t.page.evaluate(() => location.hash.split("?")[0]) === "#/coach", `parti sur ${await t.page.evaluate(() => location.hash)}`);
      ok(!(await t.page.locator(".sheet[role=dialog]").count()), "une feuille s'est ouverte sous le deuxième toucher");
    });
  }
});

J("C62", "coach", "Deux Julie chez Léa : la file, la réponse et la liste disent « Julie Mo. » et « Julie Ma. », jamais une Julie pour l'autre", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-21T09:35:00+01:00", "#/coach", ({ E, T, demo }) => {
    const at = T("2026-12-21", 9, 31);
    let w = E.addClient(demo(), { firstName: "Julie", lastName: "Martin", level: "complet", timezone: "Europe/Paris", id: "julie2", templateId: "tpl-fullbody-debutant", format: "distance" }, at);
    w = E.acceptInvite(w, { code: w.clients.find((/** @type {any} */ c) => c.id === "julie2").invite.code }, at + 1000);
    w = E.sendMessage(w, { clientId: "julie2", from: "eleve", kind: "texte", text: "Coucou Léa, je peux remplacer le squat ?" }, at + 60000);
    return E.sendMessage(w, { clientId: "julie", from: "eleve", kind: "texte", text: "Je pars en week-end, on fait comment ?" }, at + 120000);
  });
  await t.step("deux cartes, deux noms", async () => {
    await unfold(t);
    for (const re of [/Julie Mo\. t'a écrit/, /Julie Ma\. t'a écrit/]) await t.card(re).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`pas de carte ${re}`); });
    await t.card(/Julie Mo\. t'a écrit/).scrollIntoViewIfNeeded();
    await t.shot("deux-julie");
  });
  await t.step("répondre à l'une : le message part à la bonne, et l'app le dit", async () => {
    const s = await writeFor(t, /Julie Ma\. t'a écrit/, /^Répondre/);
    ok(/Julie Ma\./.test(await textOf(s)), "la feuille ne dit pas laquelle");
    await s.getByRole("textbox").locator("visible=true").first().fill("Oui, prends la presse à cuisses.");
    await t.tap(/^Envoyer/, s);
    await t.toast(/Réponse envoyée à Julie Ma\./);
    const to = await t.world(w => w.messages.filter(m => m.text === "Oui, prends la presse à cuisses.").map(m => m.clientId));
    ok(to.join() === "julie2", `message parti à : ${to.join()}`);
    await t.card(/Julie Mo\. t'a écrit/).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("la carte de l'autre Julie a disparu"); });
  });
});

J("C63", "coach", "Antoine : « −150 kcal par jour ? » proposé quand son poids stagnait ; trois semaines après, il perd vite : la proposition est retirée d'elle-même, ses calories n'ont pas bougé (C09)", { key: true }, async t => {
  await liveWorld(t, "2027-01-11T09:00:00+01:00", "#/coach", ({ E, T, demo, live }) => {
    const w0 = demo(), last = Object.keys(w0.days.antoine).sort().reverse().map(k => w0.days.antoine[k].weight).find(Boolean).kg;
    let i = 0;
    return live(w0, "2027-01-11", (/** @type {any} */ w, /** @type {string} */ k) => {
      w = E.logWeight(w, { clientId: "antoine", kg: Math.round((last - 0.2 * ++i) * 10) / 10 }, T(k, 7, 5));
      return k < "2027-01-11" ? E.logMeal(w, { clientId: "antoine", label: "Repas du jour", kcal: 2300, protein: 130 }, T(k, 20)) : w;
    });
  });
  await t.step("la file : plus de « −150 kcal » pour quelqu'un qui perd déjà un kilo et demi par semaine", async () => {
    await unfold(t);
    ok(!(await cardsOf(t, /Antoine : −\d+ kcal/)).length, `l'app propose encore de manger moins : ${(await cardsOf(t, /Antoine : −\d+ kcal/)).join(" | ")}`);
  });
  await t.step("sa fiche non plus, et sa cible est restée la même", async () => {
    const r = await t.world(w => ({ open: w.decisions.filter(d => d.clientId === "antoine" && d.kind === "calories" && d.status === "proposee").map(d => d.title), kcal: (w.clients.find(c => c.id === "antoine").targets || {}).kcal }));
    ok(!r.open.some((/** @type {string} */ x) => /−\d/.test(x)) && r.kcal > 0, `propositions ouvertes : ${JSON.stringify(r)}`);
  });
});

J("C64", "coach", "Une proposition cesse d'être vraie pendant que Léa la lit : « Approuver » ne change rien, et l'app le dit (C09)", {}, async t => {
  await liveWorld(t, "2026-12-21T09:35:00+01:00", "#/coach", ({ demo }) => demo());
  const target = () => t.world(w => (w.clients.find(c => c.id === "antoine").targets || {}).kcal);
  let before = 0;
  await t.step("lundi : la carte propose −150 kcal, sur un poids stable", async () => {
    await unfold(t);
    await t.openCard(/Antoine : −150 kcal par jour \?/);
    before = await target();
  });
  await t.step("la carte change pendant que Léa la lit : « Approuver » ne fait rien, et l'app le dit", async () => {
    // Antoine note trois pesées en baisse pendant que la carte est à l'écran : la proposition n'est plus vraie.
    const b = t.btn(/^Approuver/, await t.openCard(/Antoine : −150 kcal par jour \?/));
    await b.scrollIntoViewIfNeeded();
    await t.page.waitForTimeout(800); // un sujet qui vient de s'ouvrir ignore les touchers un court instant (NC-04)
    await t.page.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const btn = [...document.querySelectorAll(".ca-item.open button, .ca-ctxcol button")].find(x => /^Approuver/.test(x.innerText.trim()));
      const w = S.get(), id = w.decisions.find(d => d.clientId === "antoine" && d.kind === "calories" && d.status === "proposee").id;
      S.update("Périmée", x => ({ ...x, decisions: x.decisions.map(d => (d.id === id ? { ...d, status: "perimee" } : d)) }));
      btn.click();
    })()`);
    await t.toast(/Cette carte vient de changer\. Rien n'a été modifié\./);
    ok((await target()) === before, `cible d'Antoine : ${before} → ${await target()}`);
  });
});

J("E78", "élève", "Bilan envoyé, Léa part et ne répond pas : l'app ne promet plus « ce soir » une fois le délai passé, propose d'écrire à Léa ; archivé sans réponse, le bilan le dit et se renvoie (C16)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-28T08:30:00+01:00", "#/eleve/bilan", ({ E, T, demo, live }) => {
    const w = live(demo(), "2026-12-28");
    return { ...E.submitCheckin(w, { clientId: "antoine", answers: { energy: 3, hunger: 3, stress: 3, sleep: 3, hard: "Je peux déplacer ma séance de samedi ?" } }, T("2026-12-28", 8)), me: { clientId: "antoine" } };
  });
  await t.step("le jour même : quand Léa répond", async () => {
    await t.see(/Léa te répond d'ici/);
    await t.shot("bilan-envoye");
  });
  await t.step("trois jours après, sans réponse : plus de promesse passée, un geste pour écrire", async () => {
    await later(t, "2026-12-31T09:00:00+01:00");
    await t.go("#/eleve/bilan");
    await t.see(/Léa n'a pas encore pu te répondre\. Un petit message peut aider\./);
    await t.notSee(/te répond d'ici/, "l'app promet encore une réponse à une heure passée");
    await t.btn(/^Écrire à Léa$/).waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de « Écrire à Léa »"); });
    await t.shot("sans-reponse");
  });
  await t.step("Léa archive ce bilan sans réponse : Antoine le lit, et peut le compléter", async () => {
    await t.world(async () => {
      const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ;
      const c = store.get().checkins.filter(x => x.clientId === "antoine" && x.status === "a_valider" && x.submittedAt).pop();
      store.update("Archiver", w => E.archiveCheckins(w, { checkinIds: [c.id] }, Date.now()));
      await store.flush();
    });
    await t.go("#/eleve");
    await t.go("#/eleve/bilan");
    await t.see(/Léa n'a pas pu répondre à ce bilan/);
    await t.btn(/^Compléter et renvoyer$/).waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("le bilan archivé ne se renvoie pas"); });
  });
});

/* ============== La vraie vie, côté élève : la douleur, la fatigue, le matériel, ce qu'on dit à moitié ============== */

/** Plan du jour de l'élève affiché : son mode, ses raisons, et ses exercices qui sollicitent `zone`. @param {any} t @param {string} zone */
const planOf = (t, zone) => t.page.evaluate(`(async () => {
  const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), X = await import(${JSON.stringify(`${t.base}src/domain/exercises.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
  const w = S.get(), p = E.todayFor(w, w.me.clientId, Date.now()), z = ${JSON.stringify(zone)};
  return { kind: p.kind, mode: p.mode, on: p.items.filter(i => i.exerciseId && (X.getExercise(i.exerciseId) || { zones: [] }).zones.includes(z)).map(i => i.name) };
})()`);

J("E70", "élève", "Genou à 9/10 lundi, app rouverte mercredi : la question passe avant « Commencer » ; sans réponse, « Commencer » la repose, et la séance ménage le genou d'office (VE-01)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-23T09:00:00+01:00", "#/eleve", ({ E, T, demo, live }) => live(E.reportPain(demo(), { clientId: "julie", zone: "genou", score: 9 }, T("2026-12-21", 9, 40)), "2026-12-22"));
  await t.step("Aujourd'hui : « Ton genou aujourd'hui ? » et ses quatre réponses, au-dessus de « Commencer »", async () => {
    await t.see(/Ton genou aujourd'hui \?/);
    await t.see(/Lundi, douleur forte : 9\/10\./);
    for (const r of ["Aucune douleur", "Mieux", "Pareil", "Pire"]) ok(await t.btn(new RegExp(`^${r}$`)).isVisible().catch(() => false), `réponse absente : ${r}`);
    const y = async (/** @type {any} */ l) => ((await l.boundingBox()) || { y: 1e9 }).y;
    ok((await y(t.page.getByText("Ton genou aujourd'hui ?").first())) < (await y(t.btn(/^Commencer/))), "la question arrive après « Commencer »");
    await t.shot("ton-genou");
  });
  await t.step("« Commencer » sans avoir répondu : la question revient, une dernière fois", async () => {
    await t.tap(/^Commencer$/);
    const s = await t.sheetOpen(/^Avant de commencer$/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Commencer en ménageant ton genou$/, s);
    await t.page.locator(".sa-head").waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("la séance ne démarre pas"); });
  });
  await t.step("la séance est prudente, et rien n'y sollicite le genou", async () => {
    await t.see(/Séance prudente aujourd'hui, pour ménager ton genou/);
    const p = await planOf(t, "genou");
    ok(p.mode === "prudente" && !p.on.length, `plan : ${JSON.stringify(p)}`);
  });
});

J("E71", "élève", "Anne ajoute « Pied » à ses zones à ménager : sa séance ne lui demande plus ni marche rapide, ni marche talon-pointe, et dit par quoi c'est remplacé", {}, async t => {
  await liveWorld(t, "2026-12-21T10:00:00+01:00", "#/eleve/sante", ({ demo }) => ({ ...demo(), me: { clientId: "anne" } }));
  await t.step("Moi › Santé › « Ajouter une zone » › Pied", async () => {
    await t.tap(/^Ajouter une zone$/);
    await t.sheetOpen(/Ajouter une zone à ménager/);
    await t.page.waitForTimeout(700);
    await t.chip("Pied");
    await t.tap(/^Ajouter$/);
    await t.toast(/Zone à ménager ajoutée/);
  });
  await t.step("la séance du jour : la marche et l'équilibre remplacés, avec la raison", async () => {
    await t.go("#/eleve");
    await openPreview(t);
    await t.tap(/^Adaptée pour toi/);
    await t.see(/Pied à ménager : Marche rapide → Vélo, l'alternative prévue par Léa\./);
    await t.see(/Pied à ménager : Marche talon-pointe → Chat-vache/);
    const p = await planOf(t, "pied");
    ok(!p.on.length, `exercices sur le pied encore prévus : ${p.on.join(", ")}`);
    await t.shot("pied-a-menager");
  });
});

J("E72", "élève", "Mollet à 7/10 noté dans la forme du jour, un jour de circuit : plus de sauts ni de montées de genoux, l'app dit par quoi c'est remplacé", { key: true }, async t => {
  await liveWorld(t, "2026-12-21T10:00:00+01:00", "#/eleve", ({ E, T, demo }) => ({ ...E.saveReadiness(demo(), { clientId: "ines", sleep: 3, energy: 3, pain: { zone: "mollet", score: 7 } }, T("2026-12-21", 9, 50)), me: { clientId: "ines" } }));
  await t.step("« Voir les exercices » : les sauts et les montées de genoux sont remplacés, un par un", async () => {
    await openPreview(t);
    await t.tap(/^Adaptée pour toi/);
    await t.see(/Douleur au mollet : exercice remplacé, Sauts écartés \(jumping jacks\) → Vélo, l'alternative prévue par Léa\./);
    await t.see(/Montées de genoux → Chat-vache/);
    const p = await planOf(t, "mollet");
    ok(!p.on.length, `exercices sur le mollet encore prévus : ${p.on.join(", ")}`);
    await t.shot("mollet");
  });
});

J("E73", "élève", "Genou 9/10 et épaule 3/10 le même jour : pas de séance, quoi faire tout de suite ; « Aucune » demande avant d'effacer, en les nommant ; Léa lit la plus forte (VE-04)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  /** @param {string} zone @param {number} n */
  const add = async (zone, n) => {
    await t.page.waitForTimeout(750); // « Une autre douleur » : les zones apparaissent sous le doigt, un toucher trop vite ne compte pas
    await t.chip(zone, t.page.locator(".sa-painnew"));
    await t.page.locator(".sa-painnew").getByRole("button", { name: new RegExp(`^${n} sur 10`) }).first().click();
  };
  await t.step("la forme du jour : deux douleurs, chacune sa ligne", async () => {
    await t.go("#/eleve/forme");
    await t.page.locator(".sa-rq").nth(0).getByRole("button").nth(1).click();
    await t.page.locator(".sa-rq").nth(1).getByRole("button").nth(1).click();
    await t.tap(/^Oui$/, t.page.locator(".sa-rq").last());
    await add("Genou", 9);
    await t.tap(/^Une autre douleur/);
    await add("Épaule", 3);
    await t.tap(/^Enregistrer$/);
  });
  await t.step("« Pas de séance aujourd'hui », et quoi faire maintenant", async () => {
    await t.see(/Pas de séance aujourd'hui/);
    await t.see(/Douleur très forte au genou · 9\/10\. Une douleur aussi forte est un signal d'arrêt\./);
    await t.shot("deux-douleurs");
  });
  await t.step("revenue sur sa forme, « Aucune » ne les efface pas d'un toucher", async () => {
    await t.page.waitForTimeout(700);
    await t.tap(/^Modifier mes réponses$/);
    await t.tap(/^Aucune$/, t.page.locator(".sa-rq").last());
    await t.see(/Aucune douleur maintenant \?/);
    await t.see(/Tu avais noté aujourd'hui : genou 9\/10, épaule 3\/10\./);
    await t.confirm(/^Garder ce que j'ai noté$/);
    const p = await t.saved("demo", (/** @type {any} */ w) => { const x = w.days.julie["2026-12-21"].readiness; return [x.pain, ...(x.pains || [])].map((/** @type {any} */ y) => `${y.zone} ${y.score}`); });
    ok(p.includes("genou 9") && p.includes("epaule 3"), `gardé : ${p.join(", ")}`);
  });
  await t.step("chez Léa : une carte Sécurité, avec la douleur la plus forte", async () => {
    await t.toCoach();
    await t.seeCard(/Julie : douleur forte au genou \(9\/10\)/);
  });
});

J("E74", "élève", "Mauvaise nuit, énergie basse et genou à 7/10 : séance légère, la marche seulement si le genou le permet, et aucun bouton pour forcer la séance normale (VE-05)", { key: true }, async t => {
  await liveWorld(t, "2026-12-21T10:00:00+01:00", "#/eleve", ({ E, T, demo }) => E.saveReadiness(demo(), { clientId: "julie", sleep: 1, energy: 1, pain: { zone: "genou", score: 7 } }, T("2026-12-21", 9, 50)));
  await t.step("l'aperçu dit pourquoi, et ne propose pas de forcer", async () => {
    await openPreview(t);
    await t.see(/Séance légère/);
    await t.see(/Douleur au genou \(7\/10\), nuit difficile et peu d'énergie : séance légère aujourd'hui \(marche, mobilité\), la marche seulement si ton genou le permet\./);
    await t.see(/Marche tranquille, 20 à 30 min, en pouvant parler, seulement si ton genou le permet : dès que ça fait mal, arrête\./);
    await t.notSee(/Faire la séance normale quand même/, "la douleur ne passe pas avant la fatigue");
    const p = await planOf(t, "genou");
    ok(p.mode === "legere" && !p.on.length, `plan : ${JSON.stringify(p)}`);
    await t.shot("seance-legere");
  });
});

J("E75", "élève", "Dicté sans réseau : « j'ai mal au genou et au dos 6 sur 10 » fait deux douleurs ; « j'ai la tête qui tourne » n'est pas une note, c'est une alerte (VE-04, VE-01)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const say = async (/** @type {string} */ text) => {
    await t.go("#/eleve");
    await t.go("#/eleve/dicter");
    const b = t.page.getByRole("textbox").locator("visible=true").first();
    await b.waitFor({ state: "visible", timeout: 6000 });
    await b.fill(text);
    await t.tap(/^Continuer$/);
  };
  await t.step("deux zones, une note : deux lignes à vérifier, puis deux douleurs notées", async () => {
    await say("j'ai mal au genou et au dos 6 sur 10");
    await t.see(/genou/i, { timeout: 12000 });
    await t.see(/dos/i);
    await t.tap(/^Tout noter|^Noter/);
    await t.page.waitForTimeout(600);
    const p = await t.saved("demo", (/** @type {any} */ w) => { const x = (w.days.julie["2026-12-21"] || {}).readiness || {}; return [...new Set([x.pain, ...(x.pains || [])].filter(Boolean).map((/** @type {any} */ y) => `${y.zone} ${y.score}`))]; });
    ok(p.length === 2 && p.every((/** @type {string} */ x) => / 6$/.test(x)) && p.some((/** @type {string} */ x) => /^genou/.test(x)) && p.some((/** @type {string} */ x) => /dos/.test(x)), `douleurs notées : ${p.join(", ")}`);
  });
  await t.step("« j'ai la tête qui tourne » : d'abord prendre soin de soi, et prévenir Léa d'un geste", async () => {
    await say("j'ai la tête qui tourne");
    await t.see(/D'abord, prends soin de toi/, { timeout: 12000 });
    await t.shot("tete-qui-tourne");
    await t.page.waitForTimeout(700); // le temps de lire : au même endroit que « Continuer », un second toucher immédiat est un double toucher
    await t.tap(/^Prévenir Léa$/);
    await t.see(/Alerte envoyée à Léa/);
  });
});

J("E76", "élève", "Sarah s'entraîne sans matériel : « Rien de spécial » vaut pour toute la séance ; ce qui demande des haltères est remplacé, ou retiré et dit (VE-15)", { key: true }, async t => {
  await liveWorld(t, "2026-12-21T10:00:00+01:00", "#/eleve/seances", ({ demo }) => ({ ...demo(), me: { clientId: "sarah" } }));
  await t.step("« Haut B » : « Je n'ai pas ce matériel » → « Rien de spécial »", async () => {
    await t.page.getByRole("button", { name: /Haut B/ }).locator("visible=true").first().click();
    await t.tap(/^(?:Commencer|Voir la séance|Faire cette séance|Ouvrir)/).catch(() => {});
    await t.see(/Ta séance du jour|Séance choisie/);
    await more(t, /^Je n'ai pas ce matériel/);
    const s = t.sheet();
    await s.waitFor({ state: "visible", timeout: 6000 });
    await t.page.waitForTimeout(700);
    await t.tap(/^Rien de spécial/, s);
    await t.toast(/Matériel retenu pour tes prochaines séances\./);
  });
  await t.step("la séance change tout de suite, et dit ce qui change", async () => {
    await t.tap(/^Adaptée pour toi/);
    await t.see(/Avec ton matériel : .+ à la place /);
    const bad = await t.page.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), X = await import(${JSON.stringify(`${t.base}src/domain/exercises.js`)}), S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
      const w = S.get(), c = E.clientOf(w, "sarah"), id = E.programFor(w, "sarah").sessions.find(s => s.name === "Haut B").id;
      return E.todayFor(w, "sarah", Date.now(), { sessionId: id }).items.filter(i => i.exerciseId && !X.isFeasible(i.exerciseId, c.equipment)).map(i => i.name);
    })()`);
    ok(!bad.length, `encore prévus, mais pas faisables : ${bad.join(", ")}`);
    await t.shot("sans-materiel");
  });
});

J("E77", "élève", "Lendemain d'un genou à 6/10, seulement « j'ai mal dormi » dicté : la question du genou reste posée, l'énergie se demande encore, et l'app n'invente ni « pas de douleur » ni « énergie moyenne »", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T08:30:00+01:00", "#/eleve/dicter", ({ E, T, demo, live }) => live(E.reportPain(demo(), { clientId: "julie", zone: "genou", score: 6 }, T("2026-12-21", 18)), "2026-12-22"));
  t.aiOff();
  await t.step("dicter sa nuit, et rien d'autre", async () => {
    const b = t.page.getByRole("textbox").locator("visible=true").first();
    await b.waitFor({ state: "visible", timeout: 6000 });
    await b.fill("j'ai mal dormi");
    await t.tap(/^Continuer$/);
    await t.tap(/^Tout noter|^Noter/, undefined, { timeout: 12000 });
    await t.page.waitForTimeout(600);
    const r = await t.saved("demo", (/** @type {any} */ w) => (w.days.julie["2026-12-22"] || {}).readiness);
    ok(r && r.sleep === 1 && r.energy === undefined && r.pain === undefined, `noté : ${JSON.stringify(r)}`);
  });
  await t.step("Aujourd'hui : « Ton genou aujourd'hui ? » est toujours là, et la forme attend l'énergie", async () => {
    await t.go("#/eleve");
    await t.see(/Ton genou aujourd'hui \?/);
    await t.see(/Mal dormi : c'est noté\. Et ton énergie \?/);
    await t.notSee(/énergie moyenne|pas de douleur|aucune douleur aujourd'hui/i, "l'app a inventé une réponse");
    await t.shot("nuit-dictee");
  });
});

/* ═════════════ Dernier regard neuf : sécurité (RE-04 à RE-08, RE-12), chiffres et jours (RC-14, RC-15) ═════════════ */

J("E80", "élève", "« Hier, l'épaule à 9 » : la feuille d'hier dit tout de suite quoi faire et montre le 15 ; Léa lit « notée après coup », jamais une consigne que personne n'a vue (RE-04)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: new Date("2026-12-22T09:00:00+01:00") });
  await t.enterStudent("Julie");
  await t.step("« Noter quelque chose » › « Un jour passé » : hier › Forme › épaule, 9", async () => {
    await openNote(t, /^Un jour passé/);
    const sh = await t.sheetOpen(/Hier/);
    await t.tap(/^(Corriger|Ajouter) : forme$/, sh);
    await t.page.waitForTimeout(750); // petit iPhone : « Oui » arrive juste sous le doigt, la garde du double toucher le protège
    await t.tap(/^(Oui|Une autre)$/, sh);
    await t.page.waitForTimeout(750);
    await onScreen(sh.getByRole("group", { name: "Zone de la douleur" }), "« Où ? » après « Oui »");
    await t.chip("Épaule", sh);
    await t.page.waitForTimeout(750); // l'échelle arrive sous le doigt : même garde
    await sh.getByRole("button", { name: /^9 sur 10/ }).first().click();
    await t.tap(/^Noter$/, sh.locator(".sh-topic").filter({ hasText: /Forme/ }));
    await t.see(/Douleur très forte à l'épaule · 9\/10, hier/);
    await t.see(/Une douleur aussi forte est un signal d'arrêt/);
    await t.see(/Appeler le 15/);
    await t.shot("hier-epaule");
  });
  await t.step("chez Léa : la carte dit quand c'est noté, et ce que l'app a montré", async () => {
    await t.page.keyboard.press("Escape");
    await t.toCoach();
    await t.seeCard(/Julie : douleur forte à l'épaule \(9\/10\) hier/);
    await t.see(/Douleur forte notée après coup/);
    await t.notSee(/pas de séance ce jour-là/, "Léa croit à une consigne que personne n'a lue");
  });
});

J("E81", "élève", "Dicter « hier soir j'ai eu une douleur dans la poitrine » : l'écran d'arrêt demande de qui il s'agit ; « Oui » prévient Léa et adoucit les séances, « Non » ne change rien (RE-05)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const say = async (/** @type {string} */ text) => {
    await t.go("#/eleve");
    await t.go("#/eleve/dicter");
    const b = t.page.getByRole("textbox").locator("visible=true").first();
    await b.waitFor({ state: "visible", timeout: 6000 });
    await b.fill(text);
    await t.tap(/^Continuer$/);
  };
  const alerts = () => t.saved("demo", (/** @type {any} */ w) => ((w.days.julie["2026-12-21"] || {}).alerts || []).length);
  await t.step("« mon père a fait un malaise hier » › « Non » : rien n'est noté pour Julie", async () => {
    await say("mon père a fait un malaise hier");
    await t.see(/C'est de toi que tu parles/, { timeout: 12000 });
    await t.page.waitForTimeout(900);
    await t.tap(/^Non$/);
    ok(await alerts() === 0, "une alerte a été notée pour Julie");
  });
  await t.step("« hier soir j'ai eu une douleur dans la poitrine » › « Oui, préviens Léa »", async () => {
    await say("hier soir j'ai eu une douleur dans la poitrine en montant les escaliers");
    await t.see(/C'est de toi que tu parles/, { timeout: 12000 });
    await t.page.waitForTimeout(900);
    await t.shot("de-toi");
    await t.tap(/^Oui, préviens Léa$/);
    await t.see(/Bon(?:jour|soir) Julie/);
    await t.notSee(/^Commencer$/, "la séance normale est proposée juste après");
    ok(await alerts() === 1, `${await alerts()} alerte(s) au lieu d'une`);
  });
  await t.step("chez Léa : la carte Sécurité, avec ses mots", async () => {
    await t.toCoach();
    await t.seeCard(/Julie a signalé une douleur à la poitrine/);
    await t.see(/en montant les escaliers/);
  });
  await t.step("le lendemain : la séance est douce jusqu'à l'avis d'un médecin", async () => {
    await later(t, "2026-12-23T09:00:00+01:00");
    await t.go("#/eleve");
    await t.see(/feu vert d'un médecin/);
  });
});

J("S10", "solo", "Solo : « j'ai eu un malaise ce matin » dicté, « Oui, c'est moi » : repos aujourd'hui, séances douces ensuite, et personne à prévenir (RE-05)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await soloStart(t, { first: "Nora" });
  t.aiOff();
  await t.step("dictée › écran d'arrêt › « Oui, c'est moi »", async () => {
    await t.go("#/solo/dicter");
    const b = t.page.getByRole("textbox").locator("visible=true").first();
    await b.waitFor({ state: "visible", timeout: 6000 });
    await b.fill("j'ai fait un malaise ce matin");
    await t.tap(/^Continuer$/);
    await t.see(/C'est de toi que tu parles/, { timeout: 12000 });
    await t.page.waitForTimeout(900);
    await t.notSee(/Léa|ton coach reçoit/, "un coach est cité en solo");
    await t.tap(/^Oui, c'est moi$/);
    await t.see(/Bon(?:jour|soir) Nora/);
    await t.notSee(/^Commencer$/, "la séance normale est proposée juste après un malaise");
  });
  await t.step("le lendemain : des séances douces, jusqu'au feu vert d'un médecin", async () => {
    await later(t, "2026-12-22T09:00:00+01:00");
    await t.go("#/solo");
    await t.see(/feu vert d'un médecin/);
  });
});

J("E82", "élève", "Genou 9/10 « ça a craqué », puis « Je suis malade aujourd'hui » sur le même écran : la douleur est gardée, la conduite s'affiche, Léa la voit, et la séance suivante demande des nouvelles (RE-06)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("forme remplie, puis « Je suis malade »", async () => {
    await t.go("#/eleve/forme");
    await t.page.locator(".sa-rq").nth(0).getByRole("button").nth(0).click();
    await t.page.locator(".sa-rq").nth(1).getByRole("button").nth(0).click();
    await t.tap(/^Oui$/, t.page.locator(".sa-rq").last());
    await t.page.waitForTimeout(750);
    await t.chip("Genou", t.page.locator(".sa-painnew"));
    await t.page.locator(".sa-painnew").getByRole("button", { name: /^9 sur 10/ }).first().click();
    await t.tap(/^Je suis malade aujourd'hui/);
    await t.confirm(/^Oui, je suis malade$/);
    const p = await t.saved("demo", (/** @type {any} */ w) => { const d = w.days.julie["2026-12-21"]; return { sick: !!d.sick, pain: d.readiness && d.readiness.pain }; });
    ok(p.sick && p.pain && p.pain.zone === "genou" && p.pain.score === 9, `noté : ${JSON.stringify(p)}`);
  });
  await t.step("Aujourd'hui dit quoi faire pour ce genou", async () => {
    await t.go("#/eleve");
    await t.see(/Appeler le 15|fais-toi examiner|Quoi faire/i);
    await t.shot("malade-et-genou");
  });
  await t.step("chez Léa : la douleur forte est en tête", async () => {
    await t.toCoach();
    await t.seeCard(/Julie : douleur forte au genou \(9\/10\)/);
  });
  await t.step("deux jours plus tard, guérie : le genou se demande avant « Commencer »", async () => {
    await later(t, "2026-12-23T09:00:00+01:00");
    await t.go("#/eleve");
    await t.see(/Ton genou|ton genou/);
  });
});

J("C70", "coach", "Malaise mercredi, bilan rempli avec « J'ai tenu mes séances » : l'écran le dit en premier, la réponse prend des nouvelles, le copilote n'écrit pas (RE-07)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-28T09:30:00+01:00", "#/coach/bilans", ({ E, T, demo, live }) => {
    let w = live(demo(), "2026-12-27", (/** @type {any} */ x, /** @type {string} */ k) => (k === "2026-12-23" ? E.reportAlert(x, { clientId: "julie", kind: "malaise" }, T(k, 18, 0)) : x));
    w = E.submitCheckin(E.syncWorld(w, T("2026-12-28", 8)), { clientId: "julie", answers: { energy: 4, hunger: 3, stress: 2, sleep: 4, win: "J'ai tenu mes séances" } }, T("2026-12-28", 8, 30));
    return w;
  });
  await t.step("le bilan de Julie : le malaise d'abord", async () => {
    for (let i = 0; i < 20 && !(await t.page.locator(".ca-ck-name").filter({ hasText: /Julie/ }).count()); i++) { await t.tap(/^Passer$/); await t.page.waitForTimeout(250); }
    await t.see(/Un malaise, mercredi/);
    await t.see(/L'avis d'un médecin est attendu avant les séances normales/);
    await figures(t);
    await t.see(/Julie a signalé un malaise mercredi/);
    await t.shot("bilan-apres-malaise");
    await t.notSee(/Résumer avec ton copilote/, "le copilote est proposé sur un bilan où il y a un malaise");
  });
  await t.step("la réponse prête commence par prendre des nouvelles", async () => {
    const v = await plain(t.page.locator(".ca-ck-step textarea").last().inputValue());
    ok(/tu as signalé un malaise mercredi/.test(v) && /médecin/.test(v), `réponse : ${v}`);
    ok(!/rien à redire|continue|rien ne change|belle semaine/i.test(v), `des félicitations après un malaise : ${v}`);
    await t.page.locator(".ca-ck-step textarea").last().scrollIntoViewIfNeeded();
    await t.shot("reponse-prete");
  });
});

J("C71", "coach", "« Pas encore bien » à 8 h, « Je vais mieux » à midi : la carte de Léa dit les deux, et la réponse prête n'est plus alarmée (RE-08)", {}, async t => {
  await liveWorld(t, "2026-12-22T14:00:00+01:00", "#/coach", ({ E, T, demo }) => {
    let w = E.syncWorld(E.reportAlert(demo(), { clientId: "julie", kind: "malaise" }, T("2026-12-21", 18)), T("2026-12-22", 7));
    w = E.answerAlert(w, { clientId: "julie", answer: "non" }, T("2026-12-22", 8));
    return E.answerRecovery(w, { clientId: "julie", answer: "oui" }, T("2026-12-22", 12));
  });
  await t.step("en tête de file : du mieux, avec les deux heures", async () => {
    ok(/Julie : du mieux depuis son malaise/.test(await t.firstCard()), `en tête : ${await t.firstCard()}`);
    await t.see(/« Pas encore bien » .*8 h 00, puis « Je vais mieux » .*12 h 00/);
    await t.notSee(/Julie ne va pas encore bien/, "la carte parle encore au présent d'une réponse corrigée");
    await t.shot("du-mieux");
  });
});

J("E83", "élève", "Genou à 9 lundi, Julie obéit et ne s'entraîne pas : mardi, ni « Pas faite », ni « Manquée » : « Repos lundi (douleur forte) », la séance passe à mercredi (RE-12)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T09:00:00+01:00", "#/eleve", ({ E, T, demo }) => E.syncWorld(E.saveReadiness(demo(), { clientId: "julie", sleep: 2, energy: 2, pain: { zone: "genou", score: 9 } }, T("2026-12-21", 10)), T("2026-12-22", 8)));
  await t.step("Aujourd'hui : « Prochaine séance demain », et la vraie raison du décalage derrière « Ton programme a changé »", async () => {
    await t.see(/Prochaine séance demain : Séance B/);
    await t.tap(/^Ton programme a changé/);
    const s = await t.sheetOpen(/^Ce qui a changé$/);
    ok(/Repos lundi \(douleur forte\) : la séance B passe à mercredi/.test(await flatOf(s)), `« Ce qui a changé » : ${await flatOf(s)}`);
    await t.shot("repos-douleur-forte");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("Séances : lundi se lit « Repos »", async () => {
    await t.go("#/eleve/seances");
    const l = await t.page.locator(".sa-wd").first().getAttribute("aria-label");
    ok(/^Lundi 21 : Repos/.test(l || ""), `lundi : ${l}`);
    await t.notSee(/Pas faite/, "l'app reproche d'avoir suivi sa consigne");
  });
  await t.step("chez Léa : « Douleur forte », jamais « Manquée »", async () => {
    await t.toCoach();
    await t.go("#/coach/eleve/julie");
    const strip = t.page.locator(".ca-week [role=listitem]").first();
    await strip.waitFor({ state: "visible", timeout: 8000 });
    const l = await strip.getAttribute("aria-label");
    ok(/douleur forte/.test(l || "") && !/manquée/.test(l || ""), `pastille de lundi : ${l}`);
    await t.tap(/^Sa semaine/);
    await t.see(/Douleur forte/);
    await t.notSee(/Manquée/, "la fiche dit une séance manquée");
  });
});

J("E84", "élève", "« Commencer » : « Mal dormi » et « Basse » touchés, puis « C'est parti » sans répondre pour la douleur : rien n'est perdu, la séance est légère", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("deux touches, puis « C'est parti »", async () => {
    await t.tap(/^Commencer$/);
    await t.see(/Facultatif\. Ta séance s'adapte à tes réponses\./);
    await t.tap(/^Mal dormi$/);
    await t.tap(/^Basse$/);
    const r = await t.saved("demo", (/** @type {any} */ w) => { const x = w.days.julie["2026-12-21"].readiness; return [x.sleep, x.energy, "pain" in x]; });
    ok(r[0] === 1 && r[1] === 1 && r[2] === false, `gardé : ${JSON.stringify(r)}`);
    await t.see(/Nuit difficile et peu d'énergie : séance légère/);
    await t.shot("reponses-gardees");
    await goSession(t);
    const l = await t.saved("demo", (/** @type {any} */ w) => ((w.days.julie["2026-12-21"].sessions || []).map((/** @type {any} */ x) => x.mode)).join());
    ok(l === "legere", `séance commencée : « ${l} » (légère attendue)`);
  });
});

J("C72", "coach", "Programme de Julie : l'éditeur montre SES jours (lundi : séance B), pas ceux du modèle (RC-14)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.step("l'éditeur : lundi séance B, comme sa fiche et son app", async () => {
    const id = await t.saved("demo", (/** @type {any} */ w) => w.clients.find((/** @type {any} */ c) => c.id === "julie").programId);
    await t.go(`#/coach/programme/${id}`);
    await t.see(/Lundi :\s*Séance B/);
    await t.notSee(/Lundi :\s*Séance A/, "l'éditeur montre les jours du modèle");
    await t.see(/Développé couché haltères/, { msg: "sa prochaine séance n'est pas dépliée d'office" });
    await t.shot("vrais-jours");
    if (!t.wide) { await t.tap(/^Réglages/); await t.sheetOpen(/^Réglages du programme$/); }
    await t.see(/Lun : Séance B/);
    await t.see(/d'après ses prochaines séances/);
    await t.notSee(/Lun : Séance A/, "les réglages montrent les jours du modèle");
  });
});

J("C73", "coach", "Retour de vacances le 11 janvier : un mot à tous ses élèves, et la file ne redemande pas de les relancer un par un (RC-15)", { key: true }, async t => {
  await liveWorld(t, "2027-01-11T09:00:00+01:00", "#/coach", ({ E, T, demo }) => E.syncWorld(demo(), T("2027-01-11", 9)));
  const quiet = async () => { await unfold(t); return (await cardsOf(t, /n'a rien noté depuis|n'a pas fait/)).length; };
  let before = 0;
  await t.step("la file au retour : des élèves silencieux, un par un", async () => {
    before = await quiet();
    ok(before >= 8, `${before} élèves à relancer`);
  });
  await t.step("Élèves › « ⋯ » › « Écrire à plusieurs » › envoyé à tous", async () => {
    await t.go("#/coach/eleves");
    await t.tap(/^Autres gestes pour tes élèves$/);
    await t.tap(/^Écrire à plusieurs/, t.sheet());
    const s = await t.sheetOpen(/Écrire à plusieurs/);
    await s.locator("textarea").first().fill("Je suis de retour ! Comment ça va de ton côté ?");
    await t.tap(/^Envoyer/, s);
    await t.toast(/Message envoyé à \d+ élèves/);
  });
  await t.step("retour à la file : ils sont dans « À suivre », pas à relancer", async () => {
    await t.go("#/coach");
    const after = await quiet();
    ok(after < before / 2, `avant ${before}, après ${after}`);
    const f = await follows(t);
    ok(f.length >= 5, `« À suivre » : ${f.length}`);
    await t.shot("un-mot-a-tous");
  });
});

J("E85", "élève", "Séance d'hier faite « en direct » ce matin par erreur : « Ce n'était pas ce jour-là » › « Hier » : lundi est « Faite », mardi redevient libre, Léa lit le bon jour, et tout s'annule", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T10:00:00+01:00", "#/eleve/seances", ({ E, T, demo }) => {
    let w = E.syncWorld(demo(), T("2026-12-22", 7));
    const id = E.programFor(w, "julie").sessions[1].id; // séance B, prévue lundi
    w = E.startSession(w, { clientId: "julie", sessionId: id }, T("2026-12-22", 8));
    const it = E.todayFor(w, "julie", T("2026-12-22", 8, 1)).items.find((/** @type {any} */ i) => i.blockType !== "mobilite");
    for (let i = 1; i <= 3; i++) w = E.logSet(w, { clientId: "julie", itemId: it.itemId, reps: 10, kg: 40 }, T("2026-12-22", 8, 2 * i));
    return E.finishSession(w, { clientId: "julie", rpe: 6 }, T("2026-12-22", 8, 30));
  });
  const cell = (/** @type {number} */ i) => t.page.locator(".sa-wd").nth(i).getAttribute("aria-label");
  await t.step("la séance est notée mardi ; lundi est vide", async () => {
    ok(/^Mardi 22, aujourd'hui : Faite/.test(await cell(1) || ""), `mardi : ${await cell(1)}`);
    await t.page.locator(".sa-wd").nth(1).click();
    await t.sheetOpen(/Séance B/);
    await t.tap(/^Ce n'était pas ce jour-là$/);
    await t.see(/C'était quel jour \?/);
    await t.page.waitForTimeout(700);
    await t.shot("quel-jour");
    await t.tap(/^Hier$/);
    await t.toast(/Séance B : notée hier\./);
    await t.see(/lundi 21 décembre · notée après coup/i);
  });
  await t.step("lundi est « Faite », mardi est libre ; les trois séries ont suivi", async () => {
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    ok(/^Lundi 21 : Faite/.test(await cell(0) || ""), `lundi : ${await cell(0)}`);
    ok(!/Faite/.test(await cell(1) || ""), `mardi : ${await cell(1)}`);
    const r = await t.saved("demo", (/** @type {any} */ w) => ["2026-12-21", "2026-12-22"].map(k => ((w.days.julie[k] || {}).sessions || []).map((/** @type {any} */ l) => `${l.status} ${l.sets.length}`).join()));
    ok(r[0] === "faite 3" && r[1] === "", `journal : ${JSON.stringify(r)}`);
  });
  await t.step("chez Léa, le fil dit le bon jour", async () => {
    await t.toCoach();
    await t.go("#/coach/eleve/julie?tab=fil");
    await t.see(/Séance faite lundi 21 décembre, notée après coup : Séance B, 3 séries/);
  });
});

J("C74", "coach", "Julie ne partage pas sa forme : gêne au genou 2/10, séance adaptée. Léa lit l'échange d'exercice, jamais la douleur ni « forme basse » ; à 6/10, elle est prévenue (RE-02)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-21T11:00:00+01:00", "#/coach/eleve/julie", ({ E, T, demo }) => {
    let w = E.setConsent(demo(), { clientId: "julie", scope: "forme", value: false }, T("2026-12-21", 9, 35));
    w = E.saveReadiness(w, { clientId: "julie", sleep: 1, energy: 1, pain: { zone: "genou", score: 2 } }, T("2026-12-21", 10));
    w = E.startSession(w, { clientId: "julie" }, T("2026-12-21", 10, 30));
    const it = E.todayFor(w, "julie", T("2026-12-21", 10, 31)).items[0];
    return E.logSet(w, { clientId: "julie", itemId: it.itemId, ...(it.unit === "sec" ? { sec: 30 } : { reps: 10 }) }, T("2026-12-21", 10, 40));
  });
  const PRIVATE = /.{0,60}(?:douleur au genou|zone douloureuse|sollicite (?:le|ton|son) genou|forme basse|\b2\/10).{0,60}/i; // la règle de Léa (« dès 4/10… ») n'en est pas une
  const private_ = async (/** @type {string} */ where) => { await t.page.waitForTimeout(150); const m = PRIVATE.exec(await t.text()); ok(!m, `${where} : une gêne que Julie garde pour elle se lit chez Léa : « ${m && m[0]} »`); };
  await t.step("la fiche et la séance en direct : « exercice adapté aujourd'hui », sans la raison", async () => {
    await t.see(/exercice adapté aujourd'hui\./);
    await private_("fiche");
    await t.shot("exercice-adapte");
    await t.ficheTab("Infos");
    await t.see(/ne partage pas sa forme du jour/);
    await private_("Infos");
  });
  await t.step("le fil, Autopilote et la file n'en disent pas plus", async () => {
    await t.go("#/coach/eleve/julie?tab=fil");
    await t.page.waitForTimeout(400);
    await private_("fil");
    await t.go("#/coach/autopilote");
    await t.page.waitForTimeout(400);
    await private_("Autopilote");
    await t.go("#/coach");
    await unfold(t);
    await private_("file");
  });
  await t.step("6/10 en pleine séance : au-dessus du seuil de Léa, elle est prévenue tout de suite", async () => {
    await t.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Douleur", (/** @type {any} */ w) => E.reportPain(w, { clientId: "julie", zone: "genou", score: 6 }, Date.now())); });
    await t.seeCard(/Julie a mal au genou \(6\/10\)/);
  });
});

J("C75", "coach", "Hier, dos à 9 et nuque à 8 ; ce matin, « plus mal » pour le dos seulement : la fiche dit d'abord « Nuque : pas de nouvelles », jamais « Aucune douleur » (RE-03)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T09:00:00+01:00", "#/coach/eleve/julie", ({ E, T, demo }) => {
    let w = E.reportPain(demo(), { clientId: "julie", zone: "bas_dos", score: 9 }, T("2026-12-21", 19));
    w = E.syncWorld(E.reportPain(w, { clientId: "julie", zone: "nuque", score: 8 }, T("2026-12-21", 19, 1)), T("2026-12-22", 7));
    return E.reportPain(w, { clientId: "julie", zone: "bas_dos", score: 0 }, T("2026-12-22", 8));
  });
  await t.step("la tuile et le bandeau : la nuque attend toujours des nouvelles", async () => {
    await t.see(/Nuque : pas de nouvelles depuis hier \(8\/10\)/);
    await t.see(/Bas du dos : plus de douleur/);
    await t.see(/Julie a mal à la nuque \(8\/10\) depuis hier\./);
    await t.notSee(/Aucune douleur/, "« Aucune douleur » alors que la nuque est à 8/10 sans nouvelles");
    await t.shot("nuque-sans-nouvelles");
  });
});

J("C76", "coach", "« J'ai mal dormi », dicté sept matins, l'énergie jamais dite : la fiche le dit, et le bilan aussi, avec ce qui manque (RC-04)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-28T09:30:00+01:00", "#/coach/eleve/julie", ({ E, T, demo, live }) => {
    const w = live(E.saveReadiness(demo(), { clientId: "julie", sleep: 1 }, T("2026-12-21", 8)), "2026-12-28", (/** @type {any} */ x, /** @type {string} */ k) => E.saveReadiness(x, { clientId: "julie", sleep: 1 }, T(k, 8)));
    return E.submitCheckin(w, { clientId: "julie", answers: { energy: 2, hunger: 3, stress: 3, sleep: 1, win: "" } }, T("2026-12-28", 9));
  });
  await t.step("la fiche : « Mauvaise nuit », puis ce qui n'est pas dit ; la forme n'est pas « pas notée »", async () => {
    await t.see(/Mauvaise nuit/);
    await t.see(/Mauvaise nuit, pas dit : énergie et douleur/);
    await t.notSee(/Pas encore noté/, "la fiche dresse la liste de ce qui manque");
    await t.notSee(/Aucune douleur/, "« Aucune douleur » à la place de Julie");
  });
  await t.step("le bilan : sept nuits mauvaises, énergie pas dite", async () => {
    await t.go("#/coach/bilans");
    for (let i = 0; i < 20 && !(await t.page.locator(".ca-ck-name").filter({ hasText: /Julie/ }).count()); i++) { await t.tap(/^Passer$/); await t.page.waitForTimeout(250); }
    await figures(t);
    await t.see(/Nuits de la semaine/i);
    await t.see(/7 notées, énergie pas dite/);
    await t.see(/Nuits plutôt mauvaises \(7 notées\), énergie pas dite\./);
    await t.shot("nuits-de-la-semaine");
  });
});

J("C77", "coach", "En séance, genou à 5 puis bas du dos à 4 : une ligne par douleur, chaque carte ne compte que ses exercices, et chaque série garde le nom de l'exercice fait (RE-11, RE-15)", { key: true }, async t => {
  await liveWorld(t, "2026-12-21T11:00:00+01:00", "#/coach/eleve/julie", ({ E, T, demo }) => {
    let w = E.startSession(demo(), { clientId: "julie" }, T("2026-12-21", 10, 30));
    const it = E.todayFor(w, "julie", T("2026-12-21", 10, 31)).items.find((/** @type {any} */ i) => i.blockType !== "mobilite");
    w = E.logSet(w, { clientId: "julie", itemId: it.itemId, reps: 10, kg: 40 }, T("2026-12-21", 10, 40));
    w = E.reportPain(w, { clientId: "julie", zone: "genou", score: 5 }, T("2026-12-21", 10, 42));
    w = E.reportPain(w, { clientId: "julie", zone: "bas_dos", score: 4 }, T("2026-12-21", 10, 45));
    const now = E.todayFor(w, "julie", T("2026-12-21", 10, 46)).items.find((/** @type {any} */ i) => i.itemId === it.itemId);
    return E.logSet(w, { clientId: "julie", itemId: it.itemId, ...(now.unit === "sec" ? { sec: 30 } : { reps: 12 }) }, T("2026-12-21", 10, 50));
  });
  await t.step("la fiche : deux douleurs, deux lignes ; la presse d'avant et son remplaçant, deux lignes", async () => {
    await t.see(/Douleur : genou, 5\/10/);
    await t.see(/Douleur : bas du dos, 4\/10/);
    await t.see(/Julie a mal au genou \(5\/10\)/, { msg: "l'état de Julie dit « 2 séries sur 9 » au lieu de sa douleur" });
    await t.shot("deux-douleurs-deux-lignes");
    const rows = await t.page.locator(".ca-sets li").evaluateAll((/** @type {any[]} */ l) => l.map(e => e.innerText.replace(/[\s\u00a0\u202f]+/g, " ").trim()));
    ok(rows.some((/** @type {string} */ r) => /^Presse à cuisses/.test(r) && /10 × 40 kg/.test(r)), `la série de presse n'a plus son nom : ${JSON.stringify(rows)}`);
    ok(rows.length >= 2 && rows.some((/** @type {string} */ r) => !/^Presse à cuisses/.test(r)), `le remplaçant n'a pas sa ligne : ${JSON.stringify(rows)}`);
  });
  await t.step("la file : chaque carte dit ses exercices à elle", async () => {
    await t.go("#/coach");
    await unfold(t);
    /** Le sujet ouvert, tout ce qu'il dit. @param {RegExp} re */
    const said = async re => { await t.openCard(re); return t.cardSays(t.card(re)); };
    const knee = await said(/Julie a mal au genou/), back = await said(/Julie a mal au bas du dos/);
    ok(/2 exercices remplacés|Exercice remplacé/.test(knee), `carte du genou : « ${knee} »`);
    ok(/Exercice remplacé|exercices remplacés/.test(back), `carte du dos : « ${back} »`);
    ok(!/3 exercices/.test(knee + back), `une carte compte les exercices de l'autre : « ${knee} » / « ${back} »`);
  });
});

J("C78", "coach", "« Séance faite avec moi » : une charge réglée, un exercice décoché, puis un autre jour et retour : rien ne se perd ; fermer demande d'abord (RC-05)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.openClient("Mehdi");
  /** Ce que disent les lignes de la feuille. */
  const rows = async () => (await t.sheet().locator(".ca-log li").evaluateAll((/** @type {any[]} */ l) => l.map(e => e.innerText.replace(/[\s\u00a0\u202f]+/g, " ").trim()))).filter(Boolean);
  let before = "", first = "";
  await t.step("un exercice décoché, un autre réglé", async () => {
    await t.tap(/^Séance faite avec moi$/);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    const boxes = s.getByRole("checkbox", { name: / : fait$/ });
    first = (await boxes.first().getAttribute("aria-label") || "").replace(/ : fait$/, "");
    await boxes.first().click();
    await t.page.waitForTimeout(700);
    const r = await rows();
    before = r.join(" | ");
    ok(r.some((/** @type {string} */ x) => x.includes(first) && /Pas fait/.test(x)), `« ${first} » décoché : ${before}`);
  });
  await t.step("« Hier », puis « Aujourd'hui » : les réglages sont là", async () => {
    await t.chip("Hier", t.sheet());
    await t.page.waitForTimeout(900);
    await t.chip("Aujourd'hui", t.sheet());
    await t.page.waitForTimeout(700);
    ok((await rows()).join(" | ") === before, `au retour : ${(await rows()).join(" | ")} ; avant : ${before}`);
  });
  await t.step("la croix demande d'abord ; « Continuer » garde tout", async () => {
    await t.tap(/^Fermer$/, t.sheet());
    await t.see(/Fermer sans noter la séance \?/);
    await t.shot("fermer-sans-noter");
    await t.tap(/^Continuer$/, t.sheet());
    await t.page.waitForTimeout(700);
    ok((await rows()).join(" | ") === before, "la question a effacé les réglages");
  });
  await t.step("notée : l'exercice décoché n'y est pas", async () => {
    await t.tap(/^Noter la séance$/, t.sheet());
    await t.sheetClosed();
    const n = await t.saved("demo", (/** @type {any} */ w) => { const l = (w.days.mehdi["2026-12-21"].sessions || [])[0]; return l ? new Set(l.sets.map((/** @type {any} */ x) => x.itemId)).size : 0; });
    ok(n === before.split(" | ").filter(x => !/Pas fait/.test(x)).length, `${n} exercices notés ; à l'écran : ${before}`);
  });
});

J("C79", "coach", "Nadia suit sur un autre téléphone : la fiche dit où sont ses réponses, n'affirme rien, et prévient avant de valider qu'un changement ne part pas d'ici (RC-06)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.world(async () => {
    const E = await import(new URL("src/engine/index.js", document.baseURI).href), D = await import(new URL("src/views/coach/invite-data.js", document.baseURI).href), { store } = window.__elanJ;
    store.update("Nadia", (/** @type {any} */ w) => D.startFollow(E.addClient(w, { firstName: "Nadia", level: "complet", format: "distance", timezone: "Europe/Paris", id: "nadia", templateId: "tpl-fullbody-debutant", sex: "F" }, Date.now() - 60000), "nadia", Date.now()));
  });
  await t.step("santé : ses douleurs restent sur son téléphone, rien n'est « pas encore rempli »", async () => {
    await t.go("#/coach/eleve/nadia?tab=dossier");
    await t.see(/Ses réponses sont sur son téléphone/);
    await t.go("#/coach/eleve/nadia?tab=sante");
    await t.see(/ses douleurs restent sur son téléphone/);
    await t.notSee(/pas encore rempli|Aucune douleur signalée|Aucune zone à ménager/i, "la fiche affirme ce qu'elle ne peut pas savoir");
    await t.shot("sur-son-telephone");
  });
  await t.step("la liste ne dit jamais « aucune saisie » ; sa fiche (et le tableau, sur grand écran) dit où tout se note", async () => {
    await t.go("#/coach/eleves");
    await t.see(t.wide ? /Nadia[\s\S]{0,160}sur son téléphone/i : /Nadia/);
    await t.notSee(/aucune saisie|Nadia\s+N'a rien noté/i, "la liste dit « aucune saisie » pour Nadia, dont l'app est ailleurs");
    await t.go("#/coach/eleve/nadia");
    await t.see(/Tout se note sur son téléphone/);
  });
  await t.step("assigner un programme : l'aperçu prévient avant de valider", async () => {
    await t.go("#/coach/assigner/tpl-haut-bas?eleve=nadia");
    await t.see(/Aperçu pour Nadia/);
    await t.see(/rien ne part vers le téléphone de Nadia/);
    await t.notSee(/Un message dans l'app lui annonce|Nadia verra/, "l'aperçu promet un message qui ne part pas");
    await t.page.locator(".cb-as-sum").first().scrollIntoViewIfNeeded();
    await t.shot("assigner-loin");
  });
});

/** Rejoue une commande du moteur dans l'app ouverte, à l'heure de l'app. @param {any} t @param {string} label @param {string} body  corps de `(w, E, now) => …` */
const engineDo = (t, label, body) => t.page.evaluate(`(async () => {
  const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), { store } = await import(${JSON.stringify(`${t.base}src/lib/store.js`)});
  return !!store.update(${JSON.stringify(label)}, w => { const now = Date.now(); ${body} });
})()`);

J("C80", "coach", "Thomas, 100 € sur 150 €, puis corrigé : le reste suit, le tout ne change pas ; supprimer dit ce que devient la dette et propose « Pas encore payé » d'abord (RC-01, RC-02)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const dec = async () => (await moneyOf(t, "thomas")).pays.filter((/** @type {any} */ p) => /décembre/.test(p.label)).map((/** @type {any} */ p) => `${p.amount} ${p.status}`).sort().join(", ");
  await t.step("100 € reçus : il en reste 50", async () => {
    await t.tap(/^Marquer payé$/, await onCard(t, /Thomas : 150 € en retard/));
    const s = await t.sheetOpen(/Marquer payé/);
    await s.getByRole("textbox", { name: "Montant en euros" }).fill("100");
    await t.tap(/^Marquer payé$/, s);
    await t.sheetClosed();
    ok((await dec()) === "100 paye, 50 en_attente", `paiements de décembre : ${await dec()}`);
  });
  await t.step("corrigé à 80 € : « Garder 70 € à payer » ; à 150 € : tout est payé, les 50 € ne sont plus demandés", async () => {
    await t.openClient("Thomas");
    await t.ficheTab("Paiements");
    await t.tap(/Abonnement de décembre.*100 €.*corriger ou supprimer/);
    const s = await t.sheetOpen(/Paiement du/), amount = s.getByRole("textbox", { name: /Montant/ }).first();
    await amount.fill("80");
    await t.see(/Garder 70 € à payer/);
    await t.shot("garder-70");
    await amount.fill("150");
    await t.see(/Tout est payé : les 50 € qui restaient ne sont plus demandés\./);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    ok((await dec()) === "150 paye", `paiements de décembre : ${await dec()}`);
  });
  await t.step("« Supprimer ce paiement » : la dette partirait avec lui, « Pas encore payé » est proposé d'abord, et garde les 150 €", async () => {
    await t.page.waitForTimeout(800);
    await t.tap(/Abonnement de décembre.*150 €.*corriger ou supprimer/);
    const s = await t.sheetOpen(/Paiement du/);
    await t.tap(/^Supprimer ce paiement$/, s);
    const d = await t.sheetOpen(/Supprimer ce paiement de 150 € \?/);
    await t.see(/les 150 € ne seront plus demandés/);
    await t.see(/les 150 € restent à recevoir de Thomas/i);
    await t.shot("supprimer-ou-pas-paye");
    await t.tap(/^Pas encore payé$/, d);
    await t.toast(/Pas encore payé : 150 € à recevoir de Thomas/);
    ok((await dec()) === "150 en_attente", `paiements de décembre : ${await dec()}`);
    await t.go("#/coach");
    await t.card(/Thomas : 150 € en retard/).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("la dette de Thomas n'est pas revenue dans la file"); });
  });
});

J("C81", "coach", "Gérard paie « La séance d'aujourd'hui » en arrivant : notée le soir, rien de plus n'est demandé ; retirée puis renotée un autre jour, elle ne se paie pas deux fois (RC-03, RC-10)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await engineDo(t, "Note", `return E.addNote(w, { clientId: "gerard", text: "Paie en arrivant." }, now);`); // démo touchée : elle ne se refait pas le lendemain
  await t.page.clock.setSystemTime(new Date("2026-12-22T17:55:00+01:00"));
  await t.reload();
  const pays = async () => (await moneyOf(t, "gerard")).pays.filter((/** @type {any} */ p) => p.date >= "2026-12-22").map((/** @type {any} */ p) => `${p.date} ${p.amount} ${p.status}`).join(", ");
  await t.step("17 h 55 : 55 € pour la séance d'aujourd'hui", async () => {
    await t.openClient("Gérard");
    await t.ficheTab("Paiements");
    await t.tap(/^Ajouter un paiement$/);
    const s = await t.sheetOpen(/Ajouter un paiement/);
    await t.see(/C'est pour quoi \?/);
    await t.see(/La séance d'aujourd'hui/);
    await t.see(/D'avance : elle ne sera pas redemandée/);
    await t.shot("seance-d-aujourd-hui");
    await t.tap(/^Ajouter$/, s);
    await t.sheetClosed();
    ok((await pays()) === "2026-12-22 55 paye", `paiements : ${await pays()}`);
  });
  await t.step("19 h 05 : la séance se note, et la feuille dit qu'elle est déjà payée", async () => {
    await t.page.clock.setSystemTime(new Date("2026-12-22T19:05:00+01:00"));
    await t.reload();
    await t.openClient("Gérard");
    await t.tap(/^Séance faite avec moi$/);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.see(/55 € déjà payés.* : rien de plus n'est demandé/);
    await t.shot("deja-payes-d-avance");
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    ok((await pays()) === "2026-12-22 55 paye", `après la séance : ${await pays()}`);
  });
  await t.step("notée pour le mauvais jour : retirée, puis notée le 23 ; les 55 € la règlent", async () => {
    await engineDo(t, "Séance retirée", `const l = w.days.gerard["2026-12-22"].sessions[0]; return E.removeSession(w, { clientId: "gerard", date: "2026-12-22", logId: l.id }, now);`);
    await t.page.clock.setSystemTime(new Date("2026-12-23T19:05:00+01:00"));
    await t.reload();
    await engineDo(t, "Séance notée", `return E.logSessionForClient(w, { clientId: "gerard", rpe: 6 }, now);`);
    const m = await moneyOf(t, "gerard"), since = m.pays.filter((/** @type {any} */ p) => p.date >= "2026-12-22");
    ok(since.length === 1 && since[0].amount === 55 && since[0].status === "paye", `payée deux fois : ${JSON.stringify(since)}`);
  });
});

J("C82", "coach", "Thomas doit 150 € et signale un malaise : Activité ne propose plus de le relancer pour de l'argent, elle dit de prendre des nouvelles d'abord ; vu, « Relancer » revient (RC-07)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await engineDo(t, "Malaise", `return E.reportAlert(w, { clientId: "thomas", kind: "malaise" }, now);`);
  await t.step("Activité : pas de rappel d'argent, et la raison", async () => {
    await t.tap(/^Paiements/);
    await t.see(/Thomas a signalé un malaise : prends d'abord des nouvelles/);
    ok(!(await t.page.getByRole("button", { name: /^Relancer$/ }).locator("visible=true").count()), "« Relancer » pour de l'argent pendant un malaise");
    await t.shot("nouvelles-d-abord");
  });
  await t.step("vu avec Thomas : le rappel revient", async () => {
    await t.tap(/^Aujourd'hui/);
    await t.cardMore(/Thomas a signalé un malaise/, /^Vu avec Thomas$/);
    await t.page.waitForTimeout(900);
    await t.tap(/^Paiements/);
    await t.notSee(/prends d'abord des nouvelles/, "la phrase reste après « Vu avec Thomas »");
    await t.page.getByRole("button", { name: /^Relancer/ }).locator("visible=true").first().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("« Relancer » ne revient pas une fois l'alerte vue"); });
  });
});

J("C83", "coach", "Séance de Sophie pas notée, puis suivi en pause : la feuille propose de la noter d'abord, la carte reste pendant la pause, et la séance se décompte (RC-08)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const m0 = await moneyOf(t, "sophie");
  await t.step("« Mettre en pause » : « La noter d'abord »", async () => {
    await t.openClient("Sophie");
    await t.tap(/^Plus d'actions|^Autres actions|^Plus$/);
    await t.tap(/^Mettre en pause/);
    const s = await t.sheetOpen(/Mettre en pause|pause/i);
    await t.see(/Séance de samedi pas encore notée/);
    await t.shot("la-noter-d-abord");
    await t.page.keyboard.press("Escape");
    await s.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  });
  await t.step("en pause malgré tout, deux semaines : la séance attend toujours sa réponse", async () => {
    await engineDo(t, "Pause", `return E.setClientStatus(w, { clientId: "sophie", status: "en_pause", until: "2027-01-04" }, now);`);
    await t.go("#/coach");
    await sophieCard(t);
    await t.page.clock.setSystemTime(new Date("2026-12-30T09:30:00+01:00"));
    await t.reload();
    await unfold(t);
    // Plusieurs séances pas notées : une seule carte les groupe ; Sophie, en pause, y est toujours.
    await t.see(/séances en présentiel pas notées[\s\S]*Sophie/);
    await t.tap(/^Une par une$/, await onCard(t, /séances en présentiel pas notées/));
    await t.page.waitForTimeout(700);
    const c = await sophieCard(t);
    await t.tap(/^Séance faite : la noter$/, c);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    const m = await moneyOf(t, "sophie");
    ok(m.used === m0.used + 1, `forfait : ${m0.used} puis ${m.used} sur ${m.total}`);
  });
});

J("C84", "coach", "Julie a payé trois mois d'avance : « Terminer le suivi » dit d'abord ce qui est déjà payé et pas encore fait, et la fiche le garde écrit (RC-09)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await engineDo(t, "Trois mois d'avance", `const c = w.clients.find(x => x.id === "julie"); return E.takePayment(w, { clientId: "julie", key: E.dueItems(c, "2026-12-21")[0].key, amount: 3 * c.billing.price, spill: true }, now);`);
  const price = (await t.saved("demo", (/** @type {any} */ w) => w.clients.find((/** @type {any} */ c) => c.id === "julie").billing.price));
  await t.step("la feuille de fin le dit avant de valider", async () => {
    await t.openClient("Julie");
    await t.tap(/^Plus d'actions|^Autres actions|^Plus$/);
    await t.tap(/^Terminer le suivi/);
    const s = await t.sheetOpen(/Terminer le suivi de Julie/);
    const txt = await textOf(s);
    ok(new RegExp(`Déjà payé, pas encore fait : 3 mois \\(${price * 3} €\\)`).test(txt), `feuille : « ${txt.slice(0, 400)} »`);
    ok(/L'app ne rembourse rien : c'est à voir avec Julie/.test(txt), "la feuille ne dit pas que l'app ne rembourse rien");
    await t.shot("trois-mois-d-avance");
    await t.tap(/^(Envoyer et terminer|Terminer le suivi)$/, s);
    await t.sheetClosed();
  });
  await t.step("après la fin : la fiche garde la phrase", async () => {
    await t.ficheTab("Paiements");
    await t.see(/Déjà payé, pas encore fait : 3 mois/);
  });
});

J("C85", "coach", "Sophie à 13 séances sur 10 : « Forfait dépassé » se lit pareil dans la fiche et dans Activité, et ces séances comptent dans l'attendu (RC-11)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const waited = async () => { await t.tap(/^Paiements/); await t.see(/€ attendus/); await t.page.waitForTimeout(300); const m = /Encore ([\d ]+) € attendus/.exec((await t.text()).replace(/\n+/g, " ")); return m ? Number(m[1].replace(/\s/g, "")) : NaN; };
  const a0 = await waited();
  await engineDo(t, "13 sur 10", `const c = w.clients.find(x => x.id === "sophie"), b = c.billing; return { ...w, clients: w.clients.map(x => x.id === "sophie" ? { ...x, billing: { ...b, sessionsUsed: b.sessionsTotal + 3 } } : x) };`);
  await t.step("Activité : « Forfait dépassé », et les séances au-delà dans l'attendu", async () => {
    await t.go("#/coach");
    const a1 = await waited();
    const extra = await t.saved("demo", (/** @type {any} */ w) => { const b = w.clients.find((/** @type {any} */ c) => c.id === "sophie").billing; return Math.round(3 * b.price / b.sessionsTotal); });
    ok(a1 === a0 + extra, `attendu : ${a0} puis ${a1} (${extra} € au-delà)`);
    await t.see(/Forfait dépassé/);
    await t.shot("forfait-depasse");
  });
  await t.step("la fiche dit la même chose", async () => {
    await t.openClient("Sophie");
    await t.see(/Forfait dépassé/);
  });
});

J("E86", "élève", "Nadia arrive un mardi : sa toute première séance est la première du programme (la A), demain, jamais « la séance B »", { se: true }, async t => {
  await t.page.clock.install({ time: new Date("2026-12-22T10:00:00+01:00") });
  await t.enterCoach("Samuel");
  const inv = await makeInvite(t, "Nadia");
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: new Date("2026-12-22T10:05:00+01:00") });
  await s.step("Nadia rejoint par le lien : « Séance A », prévue demain, possible tout de suite", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Samuel", first: "Nadia" });
    await s.see(/Séance A/);
    await s.see(/Prévue demain ; tu peux aussi la faire maintenant/);
    await s.notSee(/Séance B/, "sa première séance n'est pas la première du programme");
    await s.shot("premiere-seance");
  });
});

J("E87", "élève", "Séance B, développé couché à 16 kg : « J'ai mal », genou 6 : la carte et le gros bouton disent la même charge allégée, celle d'avant la douleur ne revient pas (ELV-04)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-21T18:00:00+01:00", "#/eleve/seance/aujourdhui", ({ E, T, demo }) => E.startSession(demo(), { clientId: "julie" }, T("2026-12-21", 17, 55)));
  const go = () => t.page.locator(".sa-dock .btn, .sa-do").locator("visible=true").filter({ hasText: /Valider|Série faite|Fait/ }).first();
  let planned = 0;
  await t.step("jusqu'au développé couché haltères ; une série à la charge prévue", async () => {
    await warmDone(t);
    for (let i = 0; i < 6 && !/Développé couché/.test(await t.page.locator(".sa-ex-name").first().innerText().catch(() => "")); i++) { await moreRun(t, /^Passer à la suite/); await t.sheetClosed(); await t.page.waitForTimeout(900); }
    await t.see(/Développé couché/);
    planned = await t.page.evaluate(`(async () => { const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), { store } = await import(${JSON.stringify(`${t.base}src/lib/store.js`)}); return E.todayFor(store.get(), "julie", Date.now()).items.find(i => /Développé couché/.test(i.name)).sets[0].kg; })()`);
    ok(planned >= 10, `charge prévue : ${planned}`);
  });
  await t.step("« J'ai mal », genou 6, « Continuer » : la séance prudente et le bouton disent la même charge, plus légère", async () => {
    await t.tap(/^J'ai mal$/);
    const s = await t.sheetOpen(/^J'ai mal$/);
    await t.chip("Genou", s);
    await t.tap(/^6 sur 10/, s);
    await t.tap(/^Signaler$/, s);
    await t.tap(/^Continuer la séance$/, await t.sheetOpen(/^C'est noté$/));
    await t.sheetClosed();
    const kg = await t.page.evaluate(`(async () => { const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)}), { store } = await import(${JSON.stringify(`${t.base}src/lib/store.js`)}); return E.todayFor(store.get(), "julie", Date.now()).items.find(i => /Développé couché/.test(i.name)).sets[0].kg; })()`);
    ok(kg < planned, `la séance prudente garde ${kg} kg (prévu : ${planned})`);
    await t.shot("meme-charge");
    const card = (await t.page.locator(".sa-entry").first().innerText()).replace(/[\u00a0\u202f]/g, " ");
    const inputs = await t.page.locator(".sa-entry input").evaluateAll((/** @type {any[]} */ l) => l.map(e => e.value));
    ok(inputs.includes(String(kg).replace(".", ",")) || inputs.includes(String(kg)) || card.includes(`${kg} kg`), `la carte : « ${card} » (${inputs.join(", ")}), la cible : ${kg} kg`);
    ok(!new RegExp(`\\b${planned}\\b`).test((await go().innerText()).replace(/[\u00a0\u202f]/g, " ")), `le gros bouton : « ${await go().innerText()} »`);
    await go().click();
    await t.page.waitForTimeout(900);
    const done = await t.saved("demo", (/** @type {any} */ w) => w.days.julie["2026-12-21"].sessions[0].sets.map((/** @type {any} */ x) => x.kg).filter(Boolean));
    ok(done.length === 1 && done[0] === kg, `noté : ${done.join(", ")} kg, la cible était ${kg} kg`);
  });
});

J("E88", "élève", "Forme du jour : genou 9/10 « ça a craqué », sans le sommeil : on peut l'enregistrer seule ; partir sans enregistrer ne la perd pas, et l'app dit quoi faire (ELV-05)", { key: true, se: true }, async t => {
  await t.enterStudent();
  const pains = () => t.saved("demo", (/** @type {any} */ w) => { const r = (w.days.julie["2026-12-21"] || {}).readiness; return r && r.pain ? `${r.pain.zone} ${r.pain.score} ${r.pain.note || ""}`.trim() : ""; });
  const say = async () => {
    await t.go("#/eleve/forme");
    await t.see(/Ta forme du jour/);
    await t.tap(/^Oui$/);
    await t.page.waitForTimeout(400); // à la vitesse d'un doigt : l'écran vient de bouger, un toucher immédiat au même endroit est un double toucher
    await t.chip("Genou");
    await t.tap(/^9 sur 10/);
    await t.page.getByRole("textbox", { name: /^Note/ }).last().fill("ça a craqué");
    await t.see(/Une douleur aussi forte est un signal d'arrêt/);
  };
  await t.step("9/10 posé, puis l'onglet « Aujourd'hui » : la douleur est notée, et plus de séance proposée", async () => {
    await say();
    await t.page.waitForTimeout(700);
    await t.shot("sans-le-sommeil");
    await t.tap(/^Aujourd'hui$/);
    await t.toast(/Douleur notée : genou 9\/10/);
    ok((await pains()) === "genou 9 ça a craqué", `enregistré : « ${await pains()} »`);
    ok(!(await t.page.getByRole("button", { name: /^Commencer$/ }).locator("visible=true").count()), "la séance entière est encore proposée sur un genou à 9/10");
    await t.shot("rien-de-perdu");
  });
  await t.step("« Annuler » la retire ; dite de nouveau, « Enregistrer » suffit, sans le sommeil : quoi faire, tout de suite", async () => {
    await t.undoToast(/Douleur notée/);
    ok((await pains()) === "", `après « Annuler » : « ${await pains()} »`);
    await say();
    await t.see(/Sommeil et énergie : facultatifs/);
    await t.tap(/^Enregistrer$/);
    await t.see(/Pas de séance aujourd'hui/);
    await t.see(/Ce que tu fais maintenant/);
    await t.page.waitForTimeout(800);
    await t.tap(/^Retour à Aujourd'hui$/);
    ok((await pains()) === "genou 9 ça a craqué", `enregistré : « ${await pains()} »`);
  });
});

J("C86", "coach", "Paiement de Thomas supprimé lundi : mardi, la démo ne se refait pas, la dette ne revient pas, et l'app propose de repartir d'une démo du jour (VC-01)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const dec = async () => (await moneyOf(t, "thomas")).pays.filter((/** @type {any} */ p) => /décembre/.test(p.label)).length;
  await t.step("Dossier de Thomas : « Supprimer ce paiement »", async () => {
    await t.openClient("Thomas");
    await t.ficheTab("Paiements");
    await t.tap(/Abonnement de décembre.*150 €.*corriger ou supprimer/);
    await t.tap(/^Supprimer ce paiement$/, await t.sheetOpen(/Paiement du/));
    await t.tap(/^Supprimer/, await t.sheetOpen(/Supprimer ce paiement de 150 €/));
    await t.page.waitForTimeout(900);
    ok((await dec()) === 0, "le paiement de décembre est encore là");
  });
  await t.step("mardi, l'app rouverte : rien n'est revenu, et le bandeau propose de repartir", async () => {
    await t.idle();
    await later(t, "2026-12-22T09:30:00+01:00");
    ok((await dec()) === 0, "le paiement supprimé est revenu avec une démo neuve");
    await t.go("#/coach");
    await t.see(/Ta démo date du lundi 21 décembre\./);
    await t.noCard(/Thomas : 150 € en retard/, "la dette supprimée est de nouveau réclamée");
  });
});

J("C87", "coach", "Karim bat deux records puis signale un malaise : plus de « Bravo », la réponse à son bilan commence par ses nouvelles, « Assigner » le dit avant tout (VC-05, VC-06)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.seeCard(/Karim a battu 2 records/);
  await engineDo(t, "Malaise", `return E.reportAlert(w, { clientId: "karim", kind: "malaise", source: "bouton" }, now);`);
  await t.step("« À traiter » : le malaise, et plus de félicitations", async () => {
    await t.seeCard(/Karim a signalé un malaise/);
    await t.noCard(/Karim a battu 2 records|Féliciter Karim/, "« Bravo » à quelqu'un qui vient de faire un malaise");
  });
  await t.step("son bilan de la semaine : d'abord le malaise de ce matin, et ni record ni hausse de charge dans la réponse", async () => {
    await t.go("#/coach/bilans");
    for (let i = 0; i < 20 && !(await t.page.locator(".ca-ck-name").filter({ hasText: /Karim/ }).count()); i++) { await t.tap(/^Passer$/); await t.page.waitForTimeout(250); }
    await t.see(/Un malaise, aujourd'hui/);
    const v = await plain(t.page.locator(".ca-ck-step textarea").last().inputValue());
    ok(/^Karim, d'abord toi : tu as signalé un malaise aujourd'hui\. Comment tu te sens maintenant/.test(v.replace(/[\u00a0\u202f]/g, " ")), `réponse : ${v}`);
    ok(!/bravo|record|rien à redire/i.test(v), `des félicitations après un malaise : ${v}`);
    const cut = await t.page.locator(".ca-ck-step textarea").last().evaluate((/** @type {any} */ el) => el.scrollHeight - el.clientHeight);
    ok(cut <= 2 || t.ctxName.startsWith("se"), `le message qui part n'est pas visible en entier (${cut} px cachés)`);
    await t.page.locator(".ca-ck-step textarea").last().scrollIntoViewIfNeeded();
    await t.shot("ses-nouvelles-d-abord");
  });
  await t.step("donner un programme : sa rangée le dit en rouge avant même d'être cochée, et la barre aussi une fois cochée", async () => {
    await t.go("#/coach/assigner/tpl-force-5x5");
    const him = t.page.locator(".cb-as-list").getByRole("checkbox", { name: /^Karim Haddad, A signalé un malaise aujourd'hui/ }).first();
    await him.scrollIntoViewIfNeeded();
    ok(await him.getAttribute("aria-checked") === "false", "Karim est déjà coché");
    await him.click();
    if (!t.wide) await onScreen(t.page.locator(".cb-bar-check").filter({ hasText: nb(/Karim a signalé un malaise aujourd'hui/) }), "l'alerte de Karim au-dessus du bouton");
    await t.shot("assigner-malaise-liste");
  });
  await t.step("pour Karim seul : une ligne pour lui, avant toutes les autres", async () => {
    await t.go("#/coach/assigner/tpl-force-5x5?eleve=karim");
    await t.see(/Karim a signalé un malaise aujourd'hui/);
    await t.see(/Prends d'abord de ses nouvelles\. L'avis d'un médecin est attendu/);
    await t.page.getByText(/Karim a signalé un malaise aujourd'hui/).locator("visible=true").first().scrollIntoViewIfNeeded();
    await t.shot("assigner-malaise");
  });
});

J("C88", "coach", "Sophie, séance de samedi pas notée : « Progrès » ne la compte ni faite ni manquée, et le dit, comme le bilan (VC-12)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.openClient("Sophie");
  await t.ficheTab("Progrès");
  await t.see(/sur \d+ prévues, 1 pas notée/);
  const k = (await textOf(t.page.locator(".kpis").filter({ hasText: /Séances/ }).first())).replace(/[\u00a0\u202f]/g, " ");
  const m = k.match(/(\d+)\s+sur (\d+) prévues, 1 pas notée/);
  ok(m && m[1] === m[2] && !/%/.test(k.slice(0, k.indexOf("pas notée"))), `la séance pas notée compte comme manquée : ${k}`);
  await t.page.getByText(/1 pas notée/).locator("visible=true").first().scrollIntoViewIfNeeded();
  await t.shot("pas-notee");
});

J("C89", "coach", "Julie a quitté sa séance de lundi après deux séries : mardi, sa fiche dit « Pas finie », jamais « Faite » (ELV-09)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T09:30:00+01:00", "#/coach/eleve/julie", ({ E, T, demo }) => {
    let w = E.startSession(demo(), { clientId: "julie" }, T("2026-12-21", 18));
    const it = E.todayFor(w, "julie", T("2026-12-21", 18, 1)).items.find((/** @type {any} */ i) => i.unit === "reps" && i.sets.some((/** @type {any} */ x) => x.kg > 0));
    for (const n of [0, 1]) w = E.logSet(w, { clientId: "julie", itemId: it.itemId, reps: it.sets[n].reps, kg: it.sets[n].kg }, T("2026-12-21", 18, 6 + 3 * n));
    return E.syncWorld(w, T("2026-12-22", 8));
  });
  await t.step("sa semaine : « Pas finie » lundi", async () => {
    await t.ficheTab("Semaine");
    await t.see(/Pas finie/);
    await t.shot("pas-finie");
  });
  await t.step("« Séances passées » : la même, avec ce qui a été fait", async () => {
    await t.ficheTab("Séances passées");
    await t.see(/Lun\. 21 déc\. · pas finie · 2 séries/);
  });
});

J("E89", "élève", "Feu vert déclaré trop vite : Moi → « Je n'ai pas encore vu de médecin » rend les séances douces, tout de suite, et « Annuler » le remet (ELV-07)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await engineDo(t, "Hier", `return E.clearHealth(E.reportAlert(w, { clientId: "julie", kind: "malaise" }, now - 86400000), { clientId: "julie", by: "eleve" }, now - 3600000);`);
  const cleared = () => t.saved("demo", (/** @type {any} */ w) => !!((w.clients.find((/** @type {any} */ c) => c.id === "julie").health || {}).cleared));
  await t.step("Moi › Ma santé : déclaré, et rien ne promet plus de séances douces", async () => {
    await t.tap(/^Moi$/);
    await t.tap(/^Ma santé/);
    await t.see(/Feu vert médical déclaré le 21 déc\. Tes séances sont normales\./);
    await t.notSee(/séances restent douces/, "deux phrases contraires sur le même écran");
    await t.shot("feu-vert-declare");
  });
  await t.step("« Je n'ai pas encore vu de médecin » : confirmé, les séances redeviennent douces", async () => {
    await t.tap(/^Je n'ai pas encore vu de médecin$/);
    await t.tap(/^Séances douces$/, await t.sheetOpen(/Tu n'as pas encore vu de médecin/));
    await t.toast(/tes séances sont douces en attendant/);
    ok(!(await cleared()), "le feu vert est encore enregistré");
    await t.go("#/eleve");
    await t.see(/Feu vert médical en attente/);
  });
});

J("E90", "élève", "Suivi arrêté par erreur : « C'était une erreur » ramène Julie chez Léa, comme avant, et le fil le dit une seule fois (ELV-11)", { key: true, se: true }, async t => {
  await t.enterStudent("Julie");
  const st = () => t.saved("demo", (/** @type {any} */ w) => ({ status: w.clients.find((/** @type {any} */ c) => c.id === "julie").status, said: w.messages.filter((/** @type {any} */ m) => m.clientId === "julie" && /arrêté son suivi|reprend son suivi/.test(m.text || "")).length }));
  await t.step("Moi → Mon suivi → « Arrêter mon suivi avec Léa », touché trop vite", async () => {
    await t.tap(/^Moi$/);
    await openMoi(t, "suivi");
    await t.tap(/^Arrêter mon suivi avec Léa/);
    await t.tap(/^Arrêter mon suivi$/, await t.sheetOpen(/Arrêter ton suivi avec Léa/));
    await t.page.waitForFunction(() => location.hash.startsWith("#/solo"), null, { timeout: 12000 }).catch(() => { throw new Check("pas de bascule vers l'espace solo"); });
    ok((await st()).status === "termine", "le suivi n'est pas arrêté");
  });
  await t.step("« C'était une erreur » : « Reprendre avec Léa », et tout est là", async () => {
    await t.toast(/Suivi avec Léa arrêté/);
    await t.tap(/^C'était une erreur$/);
    await t.see(/Ton suivi est terminé|Reprendre avec Léa/);
    await t.shot("c-etait-une-erreur");
    await t.tap(/^Reprendre avec Léa$/);
    await t.tap(/^Reprendre mon suivi$/, await t.sheetOpen(/Reprendre avec Léa/));
    await t.toast(/Te revoilà avec Léa/);
    await t.see(/Bon(?:jour|soir) Julie/);
    const s = await st();
    ok(s.status === "actif" && s.said === 2, `suivi : ${JSON.stringify(s)} (attendu : actif, un mot pour l'arrêt, un pour la reprise)`);
  });
});

J("E91", "élève", "Poids gardé pour soi, jamais pesée : Progrès propose de noter sa première pesée, elle reste privée, et n'envoie plus vers une carte qui n'existe pas (ELV-12)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T09:00:00+01:00", "#/eleve", ({ coached }) => coached({ start: "2026-12-15", consent: { corps: false } }));
  await openProgres(t, "poids");
  const box = t.page.locator("section[aria-labelledby=sa-wt-h]");
  await t.step("la pesée est là, et dit qui la voit", async () => {
    await box.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de section « Poids » dans Progrès"); });
    await box.scrollIntoViewIfNeeded();
    await t.see(/Rien que pour toi : Léa ne voit pas ton poids\./);
    await t.notSee(/Note ton poids depuis Aujourd'hui/, "Progrès envoie vers une carte qui n'est pas sur Aujourd'hui");
    await t.shot("pesee-dans-progres");
  });
  await t.step("64,5 kg notés ici : enregistrés, et toujours pas partagés", async () => {
    await box.getByRole("textbox").first().fill("64,5");
    await box.getByRole("button", { name: /^(?:Noter|Enregistrer)/ }).first().click();
    await t.toast(/Pesée notée : 64,5 kg/);
    const r = await t.saved("demo", (/** @type {any} */ w) => ({ kg: ((w.days.nadia["2026-12-22"] || {}).weight || {}).kg, corps: w.clients[0].consent.corps }));
    ok(r.kg === 64.5 && r.corps === false, `enregistré : ${JSON.stringify(r)}`);
  });
});

J("C90", "coach", "Un message prêt se lit en entier avant de partir ; corrigé au milieu, le curseur reste où il est, et ce qui part est ce qui est écrit", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await engineDo(t, "Malaise", `return E.reportAlert(w, { clientId: "karim", kind: "malaise", source: "bouton" }, now);`);
  await t.go("#/coach/bilans");
  for (let i = 0; i < 20 && !(await t.page.locator(".ca-ck-name").filter({ hasText: /Karim/ }).count()); i++) { await t.tap(/^Passer$/); await t.page.waitForTimeout(250); }
  const box = t.page.locator(".ca-ck-step textarea").last();
  const look = () => box.evaluate((/** @type {any} */ el) => ({ v: el.value, at: el.selectionStart, cut: el.scrollHeight - el.clientHeight, h: el.offsetHeight }));
  /** Sa plus grande hauteur : 40 % de l'écran, le bouton reste à portée. */
  const most = () => t.page.evaluate(() => Math.max(140, Math.round(innerHeight * 0.4)));
  await t.step("prêt : visible en entier, et aucune ligne ne commence par un « ? »", async () => {
    const r = await look(), max = await most();
    ok(r.cut <= 2 || r.h >= max - 1, `${r.cut} px du message sont cachés`);
    ok(/\u00a0\?/.test(r.v) && !/ [?!:;»]|« /.test(r.v), `une espace ordinaire avant un signe : ${r.v}`);
  });
  await t.step("« Ça va ? » tapé au milieu : le curseur suit, rien ne saute à la fin", async () => {
    const at = await box.evaluate((/** @type {any} */ el) => { const i = el.value.indexOf("Comment"); el.focus(); el.setSelectionRange(i, i); return i; });
    await box.pressSequentially("Ça va ? Dis-moi. ", { delay: 15 });
    const r = await look();
    ok(r.at === at + 17, `curseur à ${r.at}, attendu ${at + 17}`);
    ok(r.v.replace(/\u00a0/g, " ").includes("aujourd'hui. Ça va ? Dis-moi. Comment tu te sens maintenant ?"), `texte : ${r.v}`);
  });
  await t.step("dix lignes de plus : la zone grandit, puis défile en elle-même ; l'écran garde « Envoyer à … »", async () => {
    const h0 = (await look()).h;
    await box.evaluate((/** @type {any} */ el) => { el.setSelectionRange(el.value.length, el.value.length); });
    for (let i = 0; i < 10; i++) await box.pressSequentially("\nUne ligne.", { delay: 2 });
    const r = await look(), max = await most();
    ok(r.h >= h0 && r.h <= max + 1, `hauteur : ${h0} puis ${r.h} px (au plus ${max})`);
    ok(await t.page.getByRole("button", { name: SEND }).last().isVisible(), "« Envoyer à … » n'est plus à l'écran");
    await t.shot("message-en-entier");
  });
  await t.step("ce qui part : le texte tapé, en espaces ordinaires", async () => {
    await t.tap(SEND);
    await t.page.waitForTimeout(600);
    const m = await t.saved("demo", (/** @type {any} */ w) => (w.messages.filter((/** @type {any} */ x) => x.clientId === "karim" && x.from === "coach").pop() || {}).text || "");
    ok(/Ça va \? Dis-moi\. Comment/.test(m) && !/\u00a0/.test(m), `envoyé : ${m}`);
  });
});

J("C91", "coach", "Joindre la bonne personne d'un geste : « Appeler » sur l'alerte et sur la fiche ; son numéro se range une fois et ne part jamais dans le lien ; celui du coach arrive chez l'élève", { key: true, se: true }, async t => {
  await t.enterCoach();
  /** Adresse du premier lien visible de ce nom. */
  const href = async (/** @type {any} */ u, /** @type {RegExp} */ name) => {
    const l = u.page.getByRole("link", { name }).locator("visible=true").first();
    await l.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`lien introuvable : ${name}`); });
    return String(await l.getAttribute("href"));
  };
  const links = (/** @type {any} */ u, /** @type {RegExp} */ name) => u.page.getByRole("link", { name }).locator("visible=true").count();
  await t.step("alerte de sécurité : « Appeler Nina » est à côté du bouton principal", async () => {
    await t.seeCard(/Nina a répondu « oui »/);
    ok(/^tel:06399814\d\d$/.test(await href(t, /^Appeler Nina$/)), `appel : ${await href(t, /^Appeler Nina$/)}`);
    await t.shot("alerte-appeler");
  });
  await t.step("fiche de Thomas : dans « Infos », son numéro s'appelle ; dans « ⋯ », le numéro et trois touches", async () => {
    await t.openClient("Thomas");
    await t.ficheTab("Infos");
    ok((await href(t, /^Appeler Thomas$/)) === "tel:0639981348", "« Téléphone » n'appelle pas Thomas");
    await t.tap(/^Plus d'actions$/);
    await t.see(/06 39 98 13 48/);
    ok((await href(t, /SMS/)).startsWith("sms:0639981348?"), `SMS : ${await href(t, /SMS/)}`);
    // Numéro de fiction : personne au bout, WhatsApp s'ouvre sans lui.
    ok((await href(t, /WhatsApp/)).startsWith("https://wa.me/?text="), `WhatsApp : ${await href(t, /WhatsApp/)}`);
    await t.see(/Numéro fictif de la démo/);
    await t.shot("menu-joindre");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("Lucas n'a pas de numéro : « Ajouter son numéro » ; une faute est dite, rien n'est enregistré", async () => {
    await t.openClient("Lucas");
    ok((await links(t, /^Appeler Lucas$/)) === 0, "« Appeler Lucas » alors qu'aucun numéro n'est noté");
    await t.tap(/^Plus d'actions$/);
    await t.tap(/^Ajouter son numéro$/);
    const s = await t.sheetOpen(/Modifier la fiche/);
    await t.fill(/^Téléphone/, "06 12 34 56", s);
    await t.tap(/^Enregistrer$/, s); // jamais un bouton gris sans raison
    await t.see(/Vérifie ce numéro/);
    await t.shot("numero-incomplet");
    ok(!(await t.saved("demo", (/** @type {any} */ w) => (w.clients.find((/** @type {any} */ c) => c.id === "lucas") || {}).phone || "")), "un numéro incomplet a été enregistré");
    await t.fill(/^Téléphone/, "06 12 34 56 78", s);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.ficheTab("Infos");
    ok((await href(t, /^Appeler Lucas$/)) === "tel:0612345678", "« Appeler Lucas » n'est pas apparu");
    await t.tap(/^Plus d'actions$/);
    ok((await href(t, /WhatsApp/)).startsWith("https://wa.me/33612345678?text="), `WhatsApp : ${await href(t, /WhatsApp/)}`);
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("Moi : le coach note son propre numéro", async () => {
    await t.go("#/coach/moi/profil");
    await t.tap(/^Modifier mon profil$/);
    const s = await t.sheetOpen(/Mon profil/);
    await t.fill(/^Téléphone/, "06 11 22 33 44", s);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    ok((await t.saved("demo", (/** @type {any} */ w) => w.coach.phone)) === "0611223344", "le numéro du coach n'est pas enregistré");
  });
  let link = "";
  await t.step("invitation de Nadia : la conversation s'ouvre chez Nadia ; son numéro n'est pas dans le lien, celui du coach y est", async () => {
    await t.go("#/coach/inviter");
    await t.fill(/^Prénom/, "Nadia");
    await t.fill(/^Téléphone/, "07 11 22 33 44");
    await t.tap(/^Créer son lien$/);
    await t.page.waitForFunction(() => /inviter\?eleve=/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'écran de partage ne s'ouvre pas"); });
    const wa = await href(t, /Envoyer par WhatsApp/), sms = await href(t, /Par SMS/);
    ok(wa.startsWith("https://wa.me/33711223344?text="), `WhatsApp : ${wa.slice(0, 60)}`);
    ok(sms.startsWith("sms:0711223344?"), `SMS : ${sms.slice(0, 40)}`);
    await t.tap(/^Copier le lien$/);
    await t.toast(/Lien copié|le lien est sélectionné/);
    link = await t.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    if (!link) link = await plain(t.page.getByRole("textbox", { name: "Lien d'invitation" }).inputValue().catch(() => ""));
    ok(/#\/rejoindre\?/.test(link) && !/711223344/.test(link), "le numéro de Nadia est dans le lien");
    ok(decodeURIComponent(link).includes("+33611223344"), "le numéro du coach n'est pas dans le lien");
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.step("sur le téléphone de Nadia : « Appeler Léa » dans le fil, au bon numéro", async () => {
    await s.page.goto(link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Nadia" });
    await s.go("#/eleve/fil");
    ok((await href(s, /^Appeler Léa$/)) === "tel:+33611223344", `appel : ${await href(s, /^Appeler Léa$/)}`);
    await s.shot("fil-appeler-le-coach");
  });
});

J("C92", "coach", "Toute sa liste d'un coup : collée telle quelle, les doutes décochés et dits, une ligne à deux corrigée, « Annuler » rend la liste ; envoyées une par une, chacune dans la bonne conversation, sans perdre le compte", { key: true, se: true }, async t => {
  const LIST = ["Mes élèves :", "Nadia Bernard 06 12 34 56 78 120 €", "- Paul Roux (mardi 18h) 07 11 22 33 44, genou fragile", "Marc, forfait 10 séances 450 €, présentiel", "Zoé et Tom 80 €/mois", "Thomas", "Rappeler les anciens avant Noël"].join("\n");
  const rows = async () => (await t.page.locator(".cc-many-row").allInnerTexts()).map(x => x.replace(/\s+/g, " ").trim());
  const checked = () => t.page.locator(".cc-many-row .check[aria-checked=true]").count();
  /** Les invités de la liste, tels qu'enregistrés. */
  const guests = () => t.saved("demo", (/** @type {any} */ w) => w.clients.filter((/** @type {any} */ c) => c.invite && (c.invite.toSend || c.invite.by)).map((/** @type {any} */ c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}`.trim(), toSend: !!c.invite.toSend, by: c.invite.by || "", price: c.billing.price, formula: c.billing.formula, notes: c.notes.map((/** @type {any} */ n) => n.text) })));
  await t.enterCoach();
  await t.step("Élèves → Ajouter un élève → « Plusieurs élèves d'un coup » → « Coller » : l'app a tout rangé, et l'écran le montre", async () => {
    await t.tap(/^Élèves$/);
    await t.tap(/^Ajouter un élève$/);
    await t.tap(/Plusieurs élèves à ajouter \? Colle ta liste/);
    await t.page.evaluate((/** @type {string} */ v) => navigator.clipboard.writeText(v), LIST);
    await t.tap(/^Coller$/);
    await t.see(/3 personnes prêtes · 3 à vérifier/);
    const r = await rows();
    ok(r.length === 6, `lignes lues : ${JSON.stringify(r)}`);
    ok(/^Nadia Bernard 06 12 34 56 78 · 120 €\/mois$/.test(r[0]), `Nadia : ${r[0]}`);
    ok(/^Paul Roux 07 11 22 33 44 En note : mardi 18h · genou fragile$/.test(r[1]), `Paul : ${r[1]}`);
    ok(/^Marc Forfait 10 séances · 450 € · Présentiel$/.test(r[2]), `Marc : ${r[2]}`);
    ok(/Plusieurs personnes sur la même ligne/.test(r[3]) && /Tu suis déjà Thomas \S+.* : la même personne \?/.test(r[4]) && /On dirait une note, pas une personne/.test(r[5]), `doutes : ${JSON.stringify(r.slice(3))}`);
    ok((await checked()) === 3, "une ligne douteuse est cochée d'office");
    // L'écran descend tout seul (en douceur) jusqu'à ce que l'app a compris.
    await t.page.waitForFunction(() => { const r = document.querySelector(".cc-many-row"), y = r ? r.getBoundingClientRect().top : -1; return y >= 0 && y < innerHeight * 0.75; }, null, { timeout: 4000 })
      .catch(async () => { throw new Check(`après « Coller », la première personne lue n'est pas à l'écran (${await t.page.evaluate(() => Math.round(document.querySelector(".cc-many-row").getBoundingClientRect().top))} px sur ${t.page.viewportSize().height})`); });
    await t.shot("liste-lue");
  });
  await t.step("« Zoé et Tom » : découpée d'un geste ; Paul : sa note se relit et se corrige", async () => {
    await t.tap(/^Corriger Zoé et Tom/);
    const s = await t.sheetOpen(/Corriger la ligne/);
    const cut = await plain(s.getByRole("textbox").inputValue());
    ok(cut === "Zoé 80 €/mois\nTom", `la ligne n'est pas découpée : ${JSON.stringify(cut)}`);
    await t.shot("ligne-a-deux");
    await t.tap(/^Remplacer la ligne$/, s);
    await t.sheetClosed();
    await t.see(/5 personnes prêtes · 2 à vérifier/);
    await t.tap(/^Corriger Paul Roux/);
    const p = await t.sheetOpen(/^Corriger/);
    await t.fill(/^Note privée/, "mardi 18h · genou droit fragile", p);
    await t.tap(/^Enregistrer$/, p);
    await t.sheetClosed();
    await t.see(/En note : mardi 18h · genou droit fragile/);
  });
  await t.step("créer : un seul changement ; « Annuler » remet tout et rend la liste collée", async () => {
    const before = await t.world((/** @type {any} */ w) => w.clients.length);
    await t.tap(/^Créer leurs 5 liens$/);
    await t.see(/5 liens à envoyer/);
    await t.undoToast(/5 liens prêts\./);
    await t.see(/Aucun lien à envoyer/);
    ok((await t.world((/** @type {any} */ w) => w.clients.length)) === before, "« Annuler » laisse des fiches");
    await t.tap(/^Continuer ta liste$/);
    await t.see(/5 personnes prêtes · 2 à vérifier/);
    await t.tap(/^Créer leurs 5 liens$/);
    await t.see(/5 liens à envoyer/);
    const g = await guests();
    ok(g.length === 5 && g.every((/** @type {any} */ x) => x.toSend), `invités : ${JSON.stringify(g)}`);
    ok(/mardi 18h · genou/.test(JSON.stringify(g.find((/** @type {any} */ x) => x.name === "Paul Roux").notes)), "ce que disait la ligne de Paul n'est pas dans ses notes");
  });
  const card = t.page.locator(".cc-send-card"), link = (/** @type {RegExp} */ re) => card.getByRole("link", { name: re }).getAttribute("href");
  const titled = (/** @type {string} */ name) => t.page.waitForFunction((/** @type {string} */ n) => { const h = document.querySelector(".cc-send-card h2"); return !!h && h.textContent === n; }, name, { timeout: 6000 }).catch(() => { throw new Check(`« ${name} » n'est pas la personne à l'écran`); });
  await t.step("une par une : la bonne conversation, puis la personne suivante toute seule ; « Plus tard » la met au bout", async () => {
    await titled("Nadia Bernard");
    ok(String(await link(/WhatsApp/)).startsWith("https://wa.me/33612345678?text="), `WhatsApp de Nadia : ${String(await link(/WhatsApp/)).slice(0, 60)}`);
    ok(String(await link(/SMS/)).startsWith("sms:0612345678?"), "SMS de Nadia : mauvais numéro");
    ok(/Salut Nadia !/.test(decodeURIComponent(String(await link(/WhatsApp/)))) && !/612345678.*612345678/.test(String(await link(/WhatsApp/))), "le message de Nadia n'est pas le sien");
    await t.shot("envoyer");
    await t.tap(/^Copier$/, card);
    await titled("Paul Roux");
    await t.see(/1 envoyé sur 5/);
    ok(String(await link(/WhatsApp/)).startsWith("https://wa.me/33711223344?text="), "le lien de Paul ouvre une autre conversation");
    await t.tap(/^Plus tard$/, card);
    await titled("Marc");
    await t.see(/Pas de numéro noté : WhatsApp te demande à qui l'envoyer\./);
    await t.tap(/^Copier$/, card);
    await titled("Zoé");
    await t.see(/2 envoyés sur 5/);
  });
  await t.step("le téléphone ferme l'app : le compte est toujours là ; une envoyée par erreur se remet à envoyer", async () => {
    await t.reload();
    await t.see(/2 envoyés sur 5/);
    await t.tap(/^Pas parti : remettre le lien de Marc à envoyer$/);
    await t.see(/1 envoyé sur 5/);
    ok((await guests()).filter((/** @type {any} */ x) => x.toSend).length === 4, "Marc n'est pas revenu à envoyer");
    await t.go("#/coach/eleves");
    await t.see(/18 élèves suivis · 5 invitations en attente/i);
    await t.tap(/^Autres gestes pour tes élèves$/);
    await t.tap(/^Envoyer les 4 liens/, t.sheet());
    await t.see(/1 envoyé sur 5/);
    await t.go("#/coach"); // la même chose, à un toucher, dans « Aujourd'hui »
    await t.page.waitForTimeout(700); // au même endroit, moins de 600 ms après un toucher dans une feuille : ce serait le second du même geste
    await t.tap(/4 liens à envoyer/);
    await t.see(/1 envoyé sur 5/);
  });
  await t.step("un message pour tous : le prénom et le lien de chacun se remplissent", async () => {
    await t.tap(/^Message/, t.page.locator(".cc-send"));
    await t.fill(/^Message pour tous/, "Coucou [prénom], c'est par ici : [lien]");
    const wa = decodeURIComponent(String(await link(/WhatsApp/)));
    ok(/text=Coucou Paul, c'est par ici : https?:\S+#\/rejoindre\?/.test(wa), `message de Paul : ${wa.slice(0, 160)}`);
    await t.shot("message-pour-tous");
  });
  await t.step("tout envoyé : l'app le dit, sans prétendre savoir qui a ouvert ; « Aujourd'hui » n'a pas bougé", async () => {
    for (let i = 0; i < 4; i++) { const who = await t.page.locator(".cc-send-card h2").innerText(); await t.tap(/^Copier$/, card); await t.page.waitForFunction((/** @type {string} */ n) => { const h = document.querySelector(".cc-send-card h2"); return !h || h.textContent !== n; }, who, { timeout: 6000 }).catch(() => { throw new Check(`après ${who}, la personne suivante n'arrive pas`); }); }
    await t.see(/Tout est envoyé\./);
    await t.see(/Démo : ces liens montrent l'app, ils ne relient pas vos téléphones\./);
    await t.shot("tout-envoye");
    ok((await guests()).every((/** @type {any} */ x) => !x.toSend && x.by === "copie"), "une invitation reste à envoyer");
    await t.tap(/^Aujourd'hui/);
    ok(!(await t.page.locator(".ca-qwrap").filter({ hasText: /Nadia|Paul Roux|Zoé/ }).count()), "un invité pas encore arrivé est déjà dans la file");
    await t.notSee(/liens? à envoyer/);
  });
});

J("C93", "coach", "Gérard paie sa prochaine séance en deux fois, 30 € lundi et 25 € mardi : c'est la même séance ; ce qui manque se propose d'abord, et une fois notée plus rien n'est demandé, même le 31 (VC-02)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const pays = async () => (await moneyOf(t, "gerard")).pays.filter((/** @type {any} */ p) => p.date >= "2026-12-21").map((/** @type {any} */ p) => `${p.date.slice(8)} ${p.amount} ${p.status}`).sort().join(", ");
  const dossier = async () => { await t.openClient("Gérard"); await t.ficheTab("Paiements"); };
  await t.step("lundi, 30 € pour sa prochaine séance : 25 € restent à payer avec elle, sans échéance", async () => {
    await dossier();
    await t.tap(/^Ajouter un paiement$/);
    const s = await t.sheetOpen(/Ajouter un paiement/);
    await t.tap(/^Sa prochaine séance avec toi/, s);
    await s.getByRole("textbox", { name: "Montant en euros" }).fill("30");
    await t.see(/Garder 25 € à payer/);
    await t.tap(/^Ajouter$/, s);
    await t.toast(/30 € de Gérard : payé aujourd'hui, pour sa prochaine séance\. 25 € restent à payer quand elle sera notée\./);
    await t.sheetClosed();
    await t.see(/25 € à recevoir/);
    await t.see(/1 séance payée en partie d'avance \(30 €\) : 25 € restent à payer, demandés avec elle\./);
    await t.see(/Séance d'avance \(reste\)\s+25 € · avec sa prochaine séance/);
    await t.shot("30-sur-55");
    ok((await pays()) === "21 25 en_attente, 21 30 paye", `paiements : ${await pays()}`);
  });
  await t.step("mardi, il apporte le reste : c'est le premier choix, et la séance est payée en entier", async () => {
    await later(t, "2026-12-22T08:55:00+01:00");
    await dossier();
    await t.tap(/^Ajouter un paiement$/);
    const s = await t.sheetOpen(/Ajouter un paiement/), txt = await textOf(s);
    ok(/Le reste de la séance d'aujourd'hui[\s\S]*30 € déjà payés d'avance[\s\S]*La séance d'après/.test(txt), `choix proposés : « ${txt.slice(0, 500)} »`);
    await t.tap(/^Le reste de la séance d'aujourd'hui/, s);
    await t.shot("le-reste-d-abord");
    await t.tap(/^Ajouter$/, s);
    await t.toast(/25 € de Gérard : payé aujourd'hui, pour sa prochaine séance\. Elle est payée en entier\./);
    await t.sheetClosed();
    await t.see(/1 séance payée d'avance \(55 €\) : elle ne sera pas redemandée\./);
    await t.see(/Séance d'avance \(reste\)\s+25 € · mar\. 22 déc\./);
    ok((await pays()) === "21 30 paye, 22 25 paye", `paiements : ${await pays()}`);
  });
  await t.step("10 h 05, la séance se note : rien de plus n'est demandé", async () => {
    await later(t, "2026-12-22T10:05:00+01:00");
    await t.openClient("Gérard");
    await t.tap(/^Séance faite avec moi$/);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.see(/55 € déjà payés d'avance : rien de plus n'est demandé\./);
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    ok((await pays()) === "22 25 paye, 22 30 paye", `après la séance : ${await pays()}`);
  });
  await t.step("le 31 : personne ne réclame rien à Gérard, ni la file, ni sa fiche, ni Activité", async () => {
    await later(t, "2026-12-31T09:00:00+01:00");
    await t.go("#/coach");
    await unfold(t);
    await t.noCard(/Gérard : \d+ € en retard/, "la file réclame une séance déjà payée");
    await dossier();
    await t.notSee(/\d € à recevoir/, "la fiche attend encore de l'argent");
    await t.tap(/^Paiements/);
    await t.see(/ce mois-ci/);
    await t.notSee(/Gérard Blanc/, "Paiements demande encore quelque chose à Gérard");
    await t.go("#/coach/activite/eleves");
    await t.see(/Gérard Blanc/);
    await t.notSee(/Gérard Blanc[^€]{0,40}\d+ € en retard/, "Paiements dit Gérard en retard");
    const m = await moneyOf(t, "gerard");
    ok(!m.pays.some((/** @type {any} */ p) => p.status !== "paye"), `encore demandé : ${JSON.stringify(m.pays.filter((/** @type {any} */ p) => p.status !== "paye"))}`);
  });
});

J("C94", "coach", "Gérard, 55 € d'avance, puis « Pas encore payé », 20 € reçus, corrigés à 55 puis à 40 € : la feuille dit vrai, une séance ne réclame jamais plus que son prix, et n'est en retard qu'une fois faite (VC-03)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const pays = async () => (await moneyOf(t, "gerard")).pays.filter((/** @type {any} */ p) => p.date >= "2026-12-21").map((/** @type {any} */ p) => `${p.amount} ${p.status}`).sort().join(", ");
  const dossier = async () => { await t.openClient("Gérard"); await t.ficheTab("Paiements"); };
  /** Touche sa ligne payée, et écrit un autre montant. @param {number} from @param {number} to */
  const correct = async (from, to) => {
    await t.page.waitForTimeout(700);
    await t.tap(new RegExp(`^Séance d'avance, ${from} €, payé : corriger ou supprimer`));
    const s = await t.sheetOpen(/Paiement du/);
    await s.getByRole("textbox", { name: "Montant en euros" }).fill(String(to));
    return s;
  };
  await t.step("55 € d'avance, puis « Pas encore payé » : demandé avec sa prochaine séance, jamais en retard d'ici là", async () => {
    await dossier();
    await t.tap(/^Ajouter un paiement$/);
    await t.tap(/^Ajouter$/, await t.sheetOpen(/Ajouter un paiement/));
    await t.toast(/55 € de Gérard : payé aujourd'hui, pour sa prochaine séance\. Elle ne sera pas redemandée\./);
    await t.sheetClosed();
    const s = await correct(55, 55);
    await t.tap(/^Pas encore payé$/, s);
    await t.see(/Demandé avec sa prochaine séance, jamais en retard d'ici là\./);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    ok((await pays()) === "55 en_attente", `paiements : ${await pays()}`);
  });
  await t.step("20 € reçus : il en reste 35, une seule fois", async () => {
    await t.page.waitForTimeout(700);
    await t.tap(/^Marquer payé/);
    const s = await t.sheetOpen(/Marquer payé/);
    await s.getByRole("textbox", { name: "Montant en euros" }).fill("20");
    await t.see(/Garder 35 € à payer/);
    await t.tap(/^Marquer payé$/, s);
    await t.toast(/20 € de Gérard : payé aujourd'hui, pour sa prochaine séance\. 35 € restent à payer quand elle sera notée\./);
    await t.sheetClosed();
    ok((await pays()) === "20 paye, 35 en_attente", `paiements : ${await pays()}`);
  });
  await t.step("corrigé à 55 € : « Tout est payé », et c'est vrai sur le même écran", async () => {
    const s = await correct(20, 55);
    await t.see(/Tout est payé : les 35 € qui restaient ne sont plus demandés\./);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.see(/1 séance payée d'avance \(55 €\) : elle ne sera pas redemandée\./);
    await t.notSee(/\d € à recevoir/, "« Tout est payé », et la fiche attend encore de l'argent");
    await t.shot("tout-est-paye");
    ok((await pays()) === "55 paye", `paiements : ${await pays()}`);
  });
  await t.step("22 €, puis 40 € : un seul reste, 15 €, jamais 33 et 15", async () => {
    let s = await correct(55, 22);
    await t.see(/Garder 33 € à payer/);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    s = await correct(22, 40);
    await t.see(/Garder 15 € à payer/);
    await t.see(/Il en restait 33 €\. Demandé avec sa prochaine séance\./);
    await t.shot("garder-15");
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    ok((await pays()) === "15 en_attente, 40 paye", `paiements : ${await pays()}`);
  });
  await t.step("le 31, séance toujours pas faite : 15 € attendus avec elle, rien en retard", async () => {
    await later(t, "2026-12-31T09:00:00+01:00");
    await t.go("#/coach");
    await unfold(t);
    await t.noCard(/Gérard : \d+ € en retard/, "en retard avant même que la séance soit faite");
    await t.go("#/coach/activite/eleves");
    await t.see(t.wide ? /15 € attendus avec sa prochaine séance/ : /Gérard Blanc\s+En attente · À la séance · 55 €/);
  });
  await t.step("séance notée le 31 : dix jours après, 15 € en retard, et le rappel ne finit jamais par deux points", async () => {
    await engineDo(t, "Séance notée", `return E.logSessionForClient(w, { clientId: "gerard", rpe: 6 }, now);`);
    ok((await pays()) === "15 en_attente, 40 paye", `après la séance : ${await pays()}`);
    await later(t, "2027-01-10T09:00:00+01:00");
    await t.go("#/coach");
    await unfold(t);
    await writeFor(t, /Gérard : 15 € en retard de 10 jours/, /^Relancer$/);
    const said = await t.page.evaluate(() => [...document.querySelectorAll("textarea")].map(a => a.value).filter(Boolean).join("\n").replace(/[\u00a0\u202f]/g, " "));
    ok(/15 €/.test(said) && !/\.\.(?!\.)/.test(said), `le rappel : « ${said.slice(0, 300)} »`);
  });
});

J("C95", "coach", "Sophie, forfait payé à 8 sur 10, passée « À la séance » par erreur : ses 2 séances restent écrites sur sa fiche, « Reprendre son forfait » retrouve le compte, et rien n'est redemandé (VC-09)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const m0 = await moneyOf(t, "sophie"), dossier = async () => { await t.openClient("Sophie"); await t.ficheTab("Paiements"); };
  ok(m0.used === 8 && m0.total === 10, `la démo a changé : ${m0.used} sur ${m0.total}`);
  await t.step("quitter le forfait : la feuille dit ce qui est payé et pas fait, et qu'il reste gardé", async () => {
    await dossier();
    await t.tap(/^Formule et tarif$/);
    const s = await t.sheetOpen(/Formule et tarif de Sophie/);
    await t.tap(/^À la séance$/, s);
    await s.getByRole("textbox", { name: /Prix par séance/ }).fill("55");
    await t.see(/Déjà payé, pas encore fait : 2 séances de son forfait \(96 €\)\./);
    await t.see(/Son forfait reste gardé sur sa fiche : tu pourras le reprendre là où il en est\./);
    await t.shot("quitter-son-forfait");
    await t.tap(/^Enregistrer$/, s);
    await t.toast(/Formule de Sophie : 55 € la séance\./);
    await t.sheetClosed();
  });
  await t.step("le lendemain, app rouverte : les 96 € sont toujours écrits, avec les deux gestes", async () => {
    await later(t, "2026-12-22T09:00:00+01:00");
    await dossier();
    await t.see(/Déjà payé, pas encore fait : 2 séances de son forfait \(96 €\)\. Sa formule n'en tient pas compte : c'est à voir avec Sophie\./);
    await t.btn(/^C'est réglé$/).waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("« C'est réglé » absent"); });
    await t.shot("96-euros-ecrits");
  });
  await t.step("« Reprendre son forfait » : 8 sur 10, il en reste 2, rien n'est redemandé", async () => {
    await t.tap(/^Reprendre son forfait$/);
    const s = await t.sheetOpen(/Formule et tarif de Sophie/);
    await t.see(/8 séances décomptées sur 10, déjà payé\./);
    await t.see(/Ça donnera : 8 séances décomptées sur 10, il en restera 2\. Rien n'est redemandé\./);
    await t.shot("reprendre-son-forfait");
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    const m = await moneyOf(t, "sophie");
    ok(m.used === m0.used && m.total === m0.total && JSON.stringify(m.pays) === JSON.stringify(m0.pays), `repris : ${m.used} sur ${m.total}, ${JSON.stringify(m.pays.slice(-2))}`);
    await t.see(/8 sur 10/);
    await t.notSee(/\d € à recevoir|Déjà payé, pas encore fait/, "un forfait déjà payé est redemandé, ou la phrase reste après la reprise");
  });
  await t.step("« Annuler » : de nouveau à la séance, les 96 € toujours écrits", async () => {
    await t.undoToast(/Formule de Sophie : forfait repris, 8 séances décomptées sur 10\./);
    await t.see(/Déjà payé, pas encore fait : 2 séances de son forfait \(96 €\)/);
  });
});

J("C96", "coach", "Mehdi, forfait à 3 sur 10, passé au mois par erreur : le lendemain, reprendre son forfait propose de ne plus demander les 150 €, et plus rien n'est à recevoir (VC-09)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const m0 = await moneyOf(t, "mehdi"), dossier = async () => { await t.openClient("Mehdi"); await t.ficheTab("Paiements"); };
  ok(m0.used === 3 && m0.total === 10 && !m0.pays.some((/** @type {any} */ p) => p.status !== "paye"), `la démo a changé : ${m0.used} sur ${m0.total}`);
  await t.step("« Mensuel » par erreur : 150 € demandés tout de suite", async () => {
    await dossier();
    await t.tap(/^Formule et tarif$/);
    const s = await t.sheetOpen(/Formule et tarif de Mehdi/);
    await t.tap(/^Mensuel$/, s);
    await s.getByRole("textbox", { name: /Prix par mois/ }).fill("150");
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    const open = (await moneyOf(t, "mehdi")).pays.filter((/** @type {any} */ p) => p.status !== "paye");
    ok(open.length === 1 && open[0].amount === 150, `en attente : ${JSON.stringify(open)}`);
  });
  await t.step("le lendemain, son forfait revient à 3 sur 10, et les 150 € ne sont plus demandés", async () => {
    await later(t, "2026-12-22T09:00:00+01:00");
    await dossier();
    await t.tap(/^Reprendre son forfait$/);
    const s = await t.sheetOpen(/Formule et tarif de Mehdi/);
    await t.see(/Ne plus demander les 150 €/);
    await t.shot("ne-plus-demander");
    await t.tap(/^Enregistrer$/, s);
    await t.toast(/Formule de Mehdi : forfait repris, 3 séances décomptées sur 10/);
    await t.sheetClosed();
    const m = await moneyOf(t, "mehdi");
    ok(m.used === 3 && m.total === 10 && JSON.stringify(m.pays) === JSON.stringify(m0.pays), `repris : ${m.used} sur ${m.total}, ${JSON.stringify(m.pays.slice(-2))}`);
    await t.see(/3 sur 10/);
    await t.notSee(/\d € à recevoir/, "un paiement né de l'erreur est encore demandé");
  });
});

J("C97", "coach", "Julie, en pause, reprend le jour même de son échéance : ses 150 € sont demandés, une fois, et c'est dit ; Karim, le lendemain, ne les doit pas, et c'est dit aussi (VC-10)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const dec = async (/** @type {string} */ id) => (await moneyOf(t, id)).pays.filter((/** @type {any} */ p) => p.date >= "2026-12-21").map((/** @type {any} */ p) => `${p.date.slice(5)} ${p.amount} ${p.status}`).join(", ");
  await t.step("en pause deux semaines : l'échéance du 28 ne sera pas demandée, et la feuille le dit", async () => {
    await t.openClient("Julie");
    await t.tap(/^Plus d'actions|^Autres actions|^Plus$/);
    await t.tap(/^Mettre en pause/);
    const s = await t.sheetOpen(/pause/i);
    await t.tap(/^Dans 2 semaines/, s);
    await t.see(/l'échéance du lun\. 28 déc\. \(150 €\) ne sera pas demandée/);
    await t.tap(/^Mettre en pause$/, s);
    await t.sheetClosed();
    await engineDo(t, "Pause", `return E.setClientStatus(w, { clientId: "karim", status: "en_pause" }, now);`);
  });
  const resume = async () => { await t.openClient("Julie"); await t.tap(/^Reprendre le suivi$/); return t.toast(/Suivi de Julie repris[\s\S]*Son échéance d'aujourd'hui \(150 €\) est demandée\./); };
  await t.step("le 28 au matin, « Reprendre le suivi » : 150 € demandés, et le message le dit ; « Annuler » les retire", async () => {
    await later(t, "2026-12-28T08:30:00+01:00");
    ok((await dec("julie")) === "", `pendant la pause : ${await dec("julie")}`);
    await resume();
    await t.shot("echeance-du-jour");
    ok((await dec("julie")) === "12-28 150 en_attente", `à la reprise : ${await dec("julie")}`);
    await t.undoToast(/Suivi de Julie repris/);
    ok((await dec("julie")) === "", `annulé : ${await dec("julie")}`);
  });
  await t.step("reprise pour de bon, app rouverte : une seule fois, la même chose sur la fiche et dans Activité", async () => {
    await t.page.waitForTimeout(700);
    await resume();
    await t.reload();
    ok((await dec("julie")) === "12-28 150 en_attente", `rouverte : ${await dec("julie")}`);
    await t.openClient("Julie");
    await t.ficheTab("Paiements");
    await t.see(/150 € à recevoir/);
    await t.see(/Prochaine échéance : jeu\. 28 janv\./);
    await t.go("#/coach/activite/eleves");
    await t.see(/150 € attendus aujourd'hui/);
    await t.shot("attendus-aujourd-hui");
  });
  await t.step("Karim reprend le 29 : l'échéance de la veille n'est pas demandée, et la fiche le dit", async () => {
    await later(t, "2026-12-29T08:30:00+01:00");
    await t.openClient("Karim");
    await t.tap(/^Reprendre le suivi$/);
    await t.toast(/Suivi de Karim repris/);
    ok((await dec("karim")) === "", `le 29 : ${await dec("karim")}`);
    await t.ficheTab("Paiements");
    await t.see(/l'échéance du lun\. 28 déc\. n'a pas été demandée/);
  });
});

/* ============== v7, fiche du coach : noter un jour arrêté (VC-04), revenir au programme d'avant (VC-07), seuil changé (VC-08) ============== */

/** Ce que disent les lignes de la feuille « Séance faite avec moi » : « x Chat-vache », « - Pont fessier ». @param {any} t */
const logRows = async t => t.sheet().getByRole("checkbox", { name: / : fait$/ }).evaluateAll((/** @type {any[]} */ l) => l.map(e => `${e.getAttribute("aria-checked") === "true" ? "x" : "-"} ${(e.getAttribute("aria-label") || "").replace(/ : fait$/, "")}`));

J("C98", "coach", "Gérard se fait mal au genou (9/10) mardi, avec Léa : mercredi, « Séance faite : la noter » montre ses exercices d'avant ; l'exercice décoché n'est pas noté, l'effort non plus ; un seul paiement (VC-04)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-23T09:00:00+01:00", "#/coach", ({ E, T, demo }) => {
    const w = E.logSessionForClient(demo(), { clientId: "sophie", date: "2026-12-19" }, T("2026-12-21", 9, 45)); // seule celle de Gérard reste à noter
    return E.reportPain(E.syncWorld(w, T("2026-12-22", 8)), { clientId: "gerard", zone: "genou", score: 9 }, T("2026-12-22", 10, 50));
  });
  const m0 = await moneyOf(t, "gerard"), CARD = /Gérard : séance de mardi pas notée/;
  let rows = /** @type {string[]} */ ([]);
  await t.step("la carte ouvre la séance prévue avant la douleur, tous les exercices cochés", async () => {
    await unfold(t);
    await t.tap(/^Séance faite : la noter$/, await onCard(t, CARD));
    await t.sheetOpen(/Séance faite avec moi/);
    await t.see(/Douleur forte signalée ce jour-là\. Voici la séance telle qu'elle était prévue avant : décoche ce qui n'a pas été fait\./);
    await t.notSee(/n'a pas d'exercice/);
    rows = await logRows(t);
    ok(rows.length >= 8 && rows.every(x => x.startsWith("x ")), `lignes : ${rows.join(" | ")}`);
    ok(await t.btn(/^Noter la séance$/, t.sheet()).isEnabled(), "« Noter la séance » reste gris");
    await t.shot("jour-de-douleur");
  });
  await t.step("un exercice pas fait se décoche ; l'effort n'est pas noté à la place de Léa", async () => {
    await t.sheet().getByRole("checkbox", { name: / : fait$/ }).nth(2).click();
    await t.page.waitForTimeout(700);
    const s = (await t.sheet().innerText()).replace(/[\s\u00a0\u202f]+/g, " ");
    ok(/Effort ressenti Pas noté/.test(s) && !/7\/10/.test(s), "un effort est noté d'office");
    await t.tap(/^Noter la séance$/, t.sheet());
    await t.sheetClosed();
    await t.toast(/Séance notée pour Gérard/);
  });
  await t.step("une séance, ses exercices faits, un paiement, et la carte s'en va ; la douleur, elle, reste en tête", async () => {
    const r = await t.saved("demo", (/** @type {any} */ w) => (w.days.gerard["2026-12-22"].sessions || []).map((/** @type {any} */ l) => ({ by: l.by, status: l.status, rpe: l.rpe, n: new Set(l.sets.map((/** @type {any} */ x) => x.itemId)).size })));
    ok(r.length === 1 && r[0].by === "coach" && r[0].status === "faite" && r[0].n === rows.length - 1 && r[0].rpe === undefined, `journal : ${JSON.stringify(r)}`);
    const m = await moneyOf(t, "gerard");
    ok(m.pays.length === m0.pays.length + 1 && !m.pays.some((/** @type {any} */ p) => /absence/.test(p.label)), `paiements : ${JSON.stringify(m.pays.slice(-2))}`);
    await t.noCard(CARD, "la carte « pas notée » est restée");
    await t.seeCard(/Gérard : douleur forte au genou \(9\/10\)/);
  });
});

J("C99", "coach", "Gérard a noté « malade » un jour de séance avec Léa : la carte demande si elle a eu lieu ; « Pas eu lieu » la range sans rien compter, « Annuler », puis notée : un seul paiement (VC-04)", { key: true }, async t => {
  await liveWorld(t, "2026-12-23T09:00:00+01:00", "#/coach", ({ E, T, demo }) => E.setSick(E.syncWorld(demo(), T("2026-12-22", 8)), { clientId: "gerard", sick: true }, T("2026-12-22", 9)));
  const m0 = await moneyOf(t, "gerard"), CARD = /Gérard : séance de mardi pas notée/;
  await t.step("la carte dit « malade », sans affirmer que la séance n'a pas eu lieu", async () => {
    await unfold(t);
    await t.tap(/^Une par une$/, await onCard(t, /2 séances en présentiel pas notées/));
    const c = await onCard(t, CARD);
    ok(/Gérard a noté « malade » ce jour-là\. Séance en présentiel prévue : Posture et épaules\./.test((await c.innerText()).replace(/[\s\u00a0\u202f]+/g, " ").replace(/ · /g, " ")), `carte : ${(await c.innerText()).slice(0, 300)}`);
    await t.tap(/^Pas eu lieu$/, c);
    ok((await moneyOf(t, "gerard")).pays.length === m0.pays.length, "« Pas eu lieu » a compté une séance");
    await t.undoToast();
  });
  await t.step("elle a eu lieu : les exercices prévus sont là, et elle se compte une fois", async () => {
    await t.tap(/^Séance faite : la noter$/, await onCard(t, CARD));
    await t.sheetOpen(/Séance faite avec moi/);
    await t.see(/Gérard a noté « malade » ce jour-là\. Si la séance a eu lieu, la voici telle qu'elle était prévue avant/);
    ok((await logRows(t)).every(x => x.startsWith("x ")), "des exercices manquent ou sont décochés");
    await t.shot("jour-malade");
    await t.tap(/^Noter la séance$/, t.sheet());
    await t.sheetClosed();
    ok((await moneyOf(t, "gerard")).pays.length === m0.pays.length + 1, "paiement");
    ok(await t.saved("demo", (/** @type {any} */ w) => w.days.gerard["2026-12-22"].sick === true), "« malade » effacé");
  });
});

J("C100", "coach", "Genou à 6/10 le matin, des exercices remplacés : la feuille dit à la place de qui ; « C'était plutôt… » note celui du programme, à son nom, sans faux record (VC-04, RC-05)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T11:00:00+01:00", "#/coach/eleve/gerard", ({ E, T, demo }) => E.reportPain(E.syncWorld(demo(), T("2026-12-22", 8)), { clientId: "gerard", zone: "genou", score: 6 }, T("2026-12-22", 9)));
  const row = (/** @type {RegExp} */ re) => t.sheet().locator(".ca-log li").filter({ hasText: nb(re) }).first();
  await t.step("la ligne montre le remplaçant, et l'exercice du programme", async () => {
    await t.tap(/^Séance faite avec moi$/);
    await t.sheetOpen(/Séance faite avec moi/);
    await t.chip("Dos et hanches", t.sheet());
    await row(/à la place de Mobilité des hanches/).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("la ligne ne dit pas de qui elle prend la place"); });
    await t.shot("a-la-place");
  });
  await t.step("c'est celui du programme qui a été fait : ses chiffres à lui", async () => {
    await t.tap(/^Ajuster Cercles d'épaules$/, t.sheet());
    await t.tap(/^C'était plutôt Mobilité des hanches 90\/90$/, t.sheet());
    await row(/^Mobilité des hanches 90\/90/).waitFor({ state: "visible", timeout: 6000 });
    ok(/2 × 6/.test((await row(/^Mobilité des hanches 90\/90/).innerText()).replace(/[\u00a0\u202f]/g, " ")), "les chiffres sont restés ceux du remplaçant");
    await t.page.waitForTimeout(700);
    await t.tap(/^Noter la séance$/, t.sheet());
    await t.sheetClosed();
    const sets = await t.saved("demo", (/** @type {any} */ w) => w.days.gerard["2026-12-22"].sessions.filter((/** @type {any} */ l) => l.by === "coach").flatMap((/** @type {any} */ l) => l.sets.map((/** @type {any} */ s) => ({ ex: s.exerciseId, pr: !!s.pr }))));
    ok(sets.filter((/** @type {any} */ s) => s.ex === "mobilite-hanches").length === 2 && !sets.some((/** @type {any} */ s) => s.ex === "cercles-epaules"), `séries : ${JSON.stringify(sets)}`);
    ok(!sets.some((/** @type {any} */ s) => s.pr), "un record est né d'un exercice d'habitude");
  });
});

J("C101", "coach", "« Haut / Bas » assigné à Julie par erreur : le lendemain, « Revenir à « Full body débutant » (semaine 6) » rend son programme, sa semaine et son histoire ; Julie le lit ; « Annuler » aussi marche (VC-07)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T09:00:00+01:00", "#/coach/eleve/julie?tab=programme", ({ E, T, demo }) => E.syncWorld(E.assignProgram(demo(), { templateId: "prg_coach_hautbas", clientIds: ["julie"] }, T("2026-12-21", 10)), T("2026-12-22", 7)));
  const BACK = /^Revenir à « Full body débutant » \(semaine 6\)$/;
  const seen = () => t.saved("demo", (/** @type {any} */ w) => ({ id: w.clients.find((/** @type {any} */ c) => c.id === "julie").programId, days: JSON.stringify(w.days.julie), copies: w.programs.filter((/** @type {any} */ p) => p.clientId === "julie").map((/** @type {any} */ p) => p.name), last: w.messages.filter((/** @type {any} */ m) => m.clientId === "julie").pop().text }));
  const was = await seen();
  await t.step("la fiche propose le programme d'avant, à sa semaine, et dit ce qui se passera", async () => {
    await t.see(/Semaine 1 sur 12/);
    await t.btn(BACK).scrollIntoViewIfNeeded().catch(() => { throw new Check("pas de « Revenir à … » sur la fiche"); });
    await t.tap(BACK);
    await t.see(/Il reprend à la semaine 6 sur 10, avec ses réglages\. « Haut \/ Bas 4 jours » s'en va : aucune séance n'a été commencée avec\. Julie le lira dans vos messages\./);
    await t.shot("revenir");
    await t.confirm(/^Y revenir$/);
    await t.toast(/« Full body débutant » est de retour pour Julie, semaine 6 sur 10\./);
  });
  await t.step("« Annuler » remet le programme de l'erreur ; on y revient encore", async () => {
    await t.undoToast(/est de retour/);
    ok((await seen()).id === was.id, "« Annuler » n'a pas rendu l'état d'avant");
    await t.tap(BACK);
    await t.confirm(/^Y revenir$/);
    await t.see(/Semaine 6 sur 10/);
    await t.notSee(/Revenir à « /, "l'erreur se propose encore");
    const r = await seen();
    ok(r.id === "prg_julie" && r.days === was.days && !r.copies.some((/** @type {string} */ x) => /Haut \/ Bas/.test(x)), `après : ${JSON.stringify({ ...r, days: r.days === was.days })}`);
    ok(/^Léa te remet ton programme d'avant : Full body débutant \(3 séances par semaine\)\. Tu le reprends à ta prochaine séance, là où tu en étais \(semaine 6 sur 10\)\./.test(r.last), `fil : « ${r.last} »`);
  });
  await t.step("chez Julie : sa séance de Full body, et le mot de Léa dans le fil", async () => {
    await t.pickStudent("Julie");
    await t.go("#/eleve/fil");
    await t.see(/Léa te remet ton programme d'avant : Full body débutant/);
  });
});

J("C102", "coach", "Julie garde sa forme pour elle, gêne au genou 2/10 : son seuil baissé à 2 ne la montre pas à Léa, et Julie le lit ; à 3/10 ensuite, la carte arrive ; relevé à 6, elle reste (VC-08)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-21T09:30:00+01:00", "#/coach/eleve/julie?tab=regles", ({ E, T, demo }) => E.saveReadiness(E.setConsent(demo(), { clientId: "julie", scope: "forme", value: false }, T("2026-12-21", 7)), { clientId: "julie", sleep: 2, energy: 2, pain: { zone: "genou", score: 2 } }, T("2026-12-21", 8)));
  /** Touche le réglage `n` fois, un doigt posé. @param {RegExp} name @param {number} n */
  const step = async (name, n) => { const b = t.btn(name); await b.scrollIntoViewIfNeeded(); for (let i = 0; i < n; i++) { await b.click(); await t.page.waitForTimeout(900); } };
  const KNEE = /Julie a mal au genou/, file = async () => { await t.go("#/coach"); await unfold(t); };
  await t.step("seuil baissé de 4 à 2 : rien d'ancien n'apparaît, ni dans la file, ni dans le dossier", async () => {
    await step(/^Seuil de douleur pour Julie, sur 10 : moins$/, 2);
    await t.toast(/Seuil de douleur de Julie : 2\/10\. Julie le lit dans vos messages\./);
    await t.shot("seuil-baisse");
    await file();
    await t.noCard(KNEE, "une gêne notée en confiance se lit chez Léa");
    await t.go("#/coach/eleve/julie?tab=sante");
    await t.see(/tu ne reçois que ses douleurs à partir du seuil fixé pour Julie \(2\/10\)/);
    await t.notSee(/Genou.{0,40}2\/10/, "le dossier montre la gêne de ce matin");
  });
  await t.step("Julie le lit, dans le fil et dans « Ce que Léa voit »", async () => {
    await t.pickStudent("Julie");
    await t.go("#/eleve/fil");
    await t.see(/Léa a changé un réglage : dès maintenant, une douleur à partir de 2\/10 \(avant : 4\/10\) lui est transmise, même sans partage de ta forme, et ta séance s'adapte\. Rien ne change pour ce que tu as déjà noté\./);
    await t.go("#/eleve/confidentialite");
    await t.see(/sauf une alerte de santé/);
    await t.tap(/^Pourquoi, et quand Léa l'a vu$/);
    ok(/à partir de 2\/10/.test(await flatOf(await t.sheetOpen(/^Ce que Léa voit$/))), "« Pourquoi » ne dit pas le nouveau seuil");
    await t.tap(/^J'ai compris$/);
    await t.sheetClosed();
  });
  await t.step("ce qu'elle note ensuite (3/10) suit le nouveau seuil ; relevé à 6, la carte reste et dit pourquoi", async () => {
    await t.world(async () => { const E = await import(new URL("src/engine/index.js", document.baseURI).href), { store } = window.__elanJ; store.update("Forme", (/** @type {any} */ w) => E.saveReadiness(w, { clientId: "julie", sleep: 2, energy: 2, pain: { zone: "genou", score: 3 } }, Date.now())); });
    await t.toCoach();
    await file();
    await t.seeCard(/Julie a mal au genou \(3\/10\)/);
    await t.go("#/coach/eleve/julie?tab=regles");
    await step(/^Seuil de douleur pour Julie, sur 10 : plus$/, 4);
    await file();
    await t.seeCard(/Julie a mal au genou \(3\/10\)/, "le seuil relevé a caché une douleur déjà transmise");
    ok(/seuil d'alors \(2\/10\)/.test((await (await onCard(t, KNEE)).innerText()).replace(/[\s\u00a0\u202f]+/g, " ")), "la carte ne dit pas quel seuil a joué");
    await t.shot("seuil-releve");
  });
});

J("C103", "coach", "Marche rapide de Sophie, dans ses tendances : « 15 min 31 », jamais « 931 s » ni un axe à « 1 000 s » ; et l'effort d'une séance notée se retire (P2)", { key: true }, async t => {
  await t.enterCoach();
  await t.step("la courbe, l'axe et les records parlent en minutes", async () => {
    await t.go("#/coach/eleve/sophie?tab=tendances");
    await t.see(/Marche rapide/);
    const s = await textOf(t.page.locator("#app")), long = s.match(/(?:\d )?\d{3,} s(?![a-zé])/g) || [];
    ok(!long.length, `des durées longues en secondes : ${[...new Set(long)].join(", ")}`);
    ok(/1\d min \d\d/.test(s), "aucune durée en minutes et secondes");
    const axis = await t.page.locator("#app svg text").evaluateAll((/** @type {any[]} */ l) => l.map(e => (e.textContent || "").replace(/[\u00a0\u202f]/g, " ")).filter(x => / s$|min/.test(x)));
    ok(!axis.some((/** @type {string} */ x) => /\d{3,} s$|\d \d{3} s$/.test(x)), `axe : ${axis.join(", ")}`);
    await t.shot("marche-rapide");
  });
  await t.step("Gérard, séance d'aujourd'hui : l'effort s'ajoute et se retire, rien n'est noté à la place de Léa", async () => {
    await t.go("#/coach/eleve/gerard");
    await t.tap(/^Séance faite avec moi$/);
    await t.sheetOpen(/Séance faite avec moi/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Ajouter l'effort ressenti$/, t.sheet());
    await t.see(/7\/10 : /);
    await t.page.waitForTimeout(700);
    await t.tap(/^Retirer l'effort ressenti$/, t.sheet());
    await t.see(/Pas noté/);
  });
});

/* ============== Ce que l'app fait faire : faisable, prudent, annoncé pour ce que c'est (ELV-01, ELV-06, ELV-08) ============== */

/**
 * Léa invite Nina (« Perte de poids », « Sans matériel », programme suggéré) ; Nina la rejoint lundi 21 décembre à 9 h 30 sur
 * un téléphone neuf, avec ces réponses santé. → { s : le téléphone de Nina, sur Aujourd'hui (devenu le téléphone courant), link }
 * @param {any} t @param {{ answers?: string[]|null, zones?: string[] }} [o]
 */
async function ninaJoins(t, { answers = null, zones = [] } = {}) {
  await t.page.clock.install({ time: MONDAY_0930 });
  let link = "";
  await t.step("Léa invite Nina : perte de poids, sans matériel, programme suggéré", async () => {
    await t.enterCoach();
    ({ link } = await makeInvite(t, "Nina", { goal: "Perte de poids", place: "Sans matériel" }));
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: MONDAY_0930 });
  await s.step("lundi 9 h 30 : Nina rejoint par le lien", async () => {
    await s.page.goto(link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Nina", answers, zones });
  });
  return { s, link };
}

/**
 * Les séances de son programme, construites par l'app à cet instant, par le chemin des écrans. `bad` : ce qui ne tient pas dans son bloc
 * (plus d'une minute dans « chaque minute », plus de 2 min d'affilée dans un circuit, plus de 30 min ailleurs).
 * @param {any} t @returns {Promise<{ id: string, name: string, kind: string, mode: string, minutes: number, names: string[], bad: string[] }[]>}
 */
const builtOf = t => t.page.evaluate(`(async () => {
  const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
  const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
  const w = S.get(), id = w.me.clientId, top = { emom: 60, circuit: 120, superset: 120, amrap: 120 };
  return E.programFor(w, id).sessions.map(x => {
    const p = E.todayFor(w, id, Date.now(), { sessionId: x.id });
    const bad = p.blocks.flatMap(b => b.items.flatMap(it => it.sets.filter(s => (s.sec || 0) > (top[b.type] || 1800)).map(s => b.type + " : " + it.name + " " + s.sec + " s")));
    return { id: x.id, name: x.name, kind: p.kind, mode: p.mode, minutes: p.minutes, names: p.items.map(i => i.name), bad };
  });
})()`);

/** L'aperçu d'une séance du programme, par son adresse. → texte de l'écran @param {any} t @param {string} root @param {string} id */
async function previewOf(t, root, id) {
  await t.go(`${root}/seance/${encodeURIComponent(id)}`);
  await t.see(/Ta séance du jour|Séance choisie/);
  const why = t.btn(/^Adaptée pour toi/);
  if (await why.isVisible().catch(() => false)) await why.click();
  return (await t.text()).replace(/\s+/g, " ");
}

/** Sauts, plat ventre, gainage au sol, abdos : ce qu'une séance adaptée à une grossesse ne propose jamais (pompes mains surélevées ou contre le mur : permises). */
const NOT_PREGNANT = /burpee|grimpeur|saut|superman|y-t-w|crunch|dead bug|relevés? de|gainage|planche|montées de genoux|pompes(?! mains surélevées| contre le mur)/i;
/** Ce qui secoue ou charge le bas du dos. */
const NOT_LOWBACK = /burpee|saut|montées de genoux|thruster|soulevé|superman|crunch|dead bug|kettlebell swing/i;
/** Exercices d'une liste que `re` écarte (« Pas écartés (jumping jacks sans saut) » n'en est pas un). @param {string[]} names @param {RegExp} re */
const spotted = (names, re) => names.filter(n => re.test(n.replace(/sans saut/gi, "")));

J("E92", "élève", "Nina, sans matériel : « Circuit · 2 tours » dans l'aperçu et dans la séance ; la troisième séance, « Intervalles et marche », dure ce qu'elle annonce, jamais « 6 × 20 min » (ELV-01, P2)", { key: true, se: true }, async t => {
  const { s } = await ninaJoins(t);
  await s.step("première séance, version découverte : 2 tours annoncés, 2 tours à faire", async () => {
    await s.see(/première séance · version découverte/i);
    await openPreview(s);
    await s.see(/2 tours/);
    await s.notSee(/[3-9] tours/, "l'aperçu annonce plus de tours que la séance n'en compte");
    await s.shot("apercu-decouverte");
    await startToday(s);
    const rounds = await s.page.evaluate(`(async () => {
      const E = await import(${JSON.stringify(`${s.base}src/engine/index.js`)});
      const S = (await import(${JSON.stringify(`${s.base}src/lib/store.js`)})).store;
      const w = S.get(), p = E.todayFor(w, w.me.clientId, Date.now());
      return p.blocks.filter(b => b.type === "circuit").map(b => ({ rounds: b.rounds, sets: b.items.map(i => i.sets.length) }));
    })()`);
    ok(rounds.length && rounds.every(b => b.rounds === 2 && b.sets.every(n => n === 2)), `tours de la séance en cours : ${JSON.stringify(rounds)}`);
  });
  await s.step("séance faite jusqu'au bout, enregistrée", async () => {
    await runAllSteps(s);
    await s.tap(/^Terminer la séance$/, ".sa-dock");
    await s.page.getByRole("group", { name: "Effort ressenti" }).getByRole("button").nth(1).click();
    await s.tap(/^Enregistrer la séance$/);
    await s.see(/Séance enregistrée/);
    await s.tap(/^Retour à Aujourd'hui$/);
  });
  let built = [];
  await s.step("mercredi, Séances : chaque séance à venir annonce la durée de la séance vraiment construite, une heure au plus", async () => {
    await s.idle();
    await s.page.clock.setSystemTime(new Date("2026-12-23T09:30:00+01:00"));
    await s.reload();
    await s.tap(/^Séances$/);
    await s.see(/À venir/);
    built = await builtOf(s);
    const all = (await s.text()).replace(/\s+/g, " "), next = all.slice(all.indexOf("À venir"));
    ok(built.length === 3 && built.every(x => x.minutes >= 15 && x.minutes <= 60), `durées construites : ${JSON.stringify(built.map(x => [x.name, x.minutes]))}`);
    ok(built.every(x => !x.bad.length), `impossible à suivre : ${JSON.stringify(built.flatMap(x => x.bad))}`);
    for (const x of built.slice(1)) ok(next.includes(`${x.minutes} min`), `« À venir » n'annonce pas les ${x.minutes} min de « ${x.name} » : ${next.slice(0, 400)}`);
    ok(!/\b(?:[89]\d|1\d\d) min\b/.test(next), `une séance de plus de 80 min annoncée : ${next.slice(0, 400)}`);
    await s.shot("a-venir");
  });
  await s.step("aperçu de « Intervalles et marche » : la même durée, un effort de moins d'une minute dans les intervalles, « 20 min » une seule fois", async () => {
    const x = built.find(y => /Intervalles/.test(y.name));
    ok(x, `pas de séance d'intervalles : ${built.map(y => y.name).join(", ")}`);
    const all = await previewOf(s, "#/eleve", x.id);
    ok(all.includes(`${x.minutes} min`), `l'aperçu n'annonce pas ${x.minutes} min : ${all.slice(0, 300)}`);
    ok(!/[2-9] × (?:[2-9]|\d\d) min/.test(all) && !/[2-9] séries de (?:\d\d) min/.test(all), `effort impossible à suivre dans l'aperçu : ${all.slice(0, 700)}`);
    ok(/Marche rapide/.test(all), "la marche rapide du programme a disparu");
    await s.shot("intervalles");
  });
});

J("E93", "élève", "Nina ménage le bas de son dos : dans « Chaque minute », un exercice remplacé tient dans sa minute ; ni saut, ni charge sur le bas du dos ; toujours une vraie séance (ELV-01 b, ELV-08 a)", { se: true }, async t => {
  const { s } = await ninaJoins(t, { answers: ["Non", "Non", "Non", "Oui", "Non", "Non", "Non"], zones: ["Bas du dos"] });
  await s.step("les trois séances : rien d'impossible à suivre, rien qui secoue ou charge le bas du dos, au moins 3 exercices", async () => {
    const built = await builtOf(s);
    ok(built.every(x => !x.bad.length), `impossible à suivre : ${JSON.stringify(built.flatMap(x => x.bad))}`);
    for (const x of built) {
      ok(x.names.length >= 3, `« ${x.name} » n'a plus que ${x.names.length} exercices`);
      ok(!spotted(x.names, NOT_LOWBACK).length, `avec le bas du dos à ménager, « ${x.name} » : ${spotted(x.names, NOT_LOWBACK).join(", ")}`);
    }
  });
  await s.step("aperçu de chaque séance : la durée construite, et ce qui est remplacé pour le dos, dit", async () => {
    let said = 0;
    for (const x of await builtOf(s)) {
      const all = await previewOf(s, "#/eleve", x.id);
      ok(all.includes(`${x.minutes} min`), `« ${x.name} » : l'aperçu n'annonce pas ${x.minutes} min`);
      ok(!/[2-9] × (?:[2-9]|\d\d) min/.test(all), `« ${x.name} » : effort impossible à suivre : ${all.slice(0, 600)}`);
      if (/Bas du dos à ménager : /.test(all)) said++;
    }
    ok(said >= 1, "aucun aperçu ne dit ce qui a été remplacé pour le bas du dos");
    await s.shot("dos");
  });
});

J("E94", "élève", "Nina, grossesse : marche et mobilité tant qu'elle n'en a pas parlé à un professionnel de santé, puis des séances adaptées, dites comme telles ; jamais « en douceur » au-dessus d'une séance entière (ELV-06)", { key: true, se: true }, async t => {
  const { s } = await ninaJoins(t, { answers: ["Non", "Non", "Non", "Non", "Non", "Oui", "Non"] });
  await s.step("Aujourd'hui : « en douceur », et la séance l'est vraiment (marche et mobilité, aucune charge)", async () => {
    await s.see(/ta première séance, en douceur/i);
    await s.see(/À voir avec un professionnel de santé/);
    const built = await builtOf(s);
    ok(built.every(x => x.mode === "legere"), `avant d'en avoir parlé : ${JSON.stringify(built.map(x => [x.name, x.mode]))}`);
    ok(!spotted(built.flatMap(x => x.names), NOT_PREGNANT).length, `séance pas si douce : ${JSON.stringify(built.map(x => x.names))}`);
    await s.shot("douce");
  });
  await s.step("Séances : les séances à venir sont annoncées douces, avec leur vraie durée", async () => {
    await s.tap(/^Séances$/);
    await s.see(/À venir/);
    await s.see(/marche et mobilité, sans charge · \d+ min/);
    await s.notSee(/HIIT/, "une séance intense annoncée avant d'en avoir parlé");
    await s.tap(/^Aujourd'hui$/);
  });
  await s.step("« J'en ai parlé » : une confirmation qui dit ce qui change, puis des séances adaptées", async () => {
    await s.tap(/^J'en ai parlé$/);
    const c = s.sheet();
    await c.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de confirmation après « J'en ai parlé »"); });
    const said = await flatOf(c);
    ok(/adaptées/.test(said) && /Arrête-toi si quelque chose ne va pas/.test(said), `confirmation : ${said}`);
    ok(!/redeviennent normales/.test(said), `des séances « normales » promises pendant une grossesse : ${said}`);
    await s.tap(/^Oui, j'en ai parlé$/, c);
    await s.toast(/C'est noté/);
    await s.notSee(/en douceur/i, "« en douceur » au-dessus d'une séance entière");
    await s.see(/Séance prudente|prudente/);
  });
  await s.step("les séances : ni sauts, ni plat ventre, ni gainage face au sol, ni abdos ; l'aperçu dit pourquoi et la vraie durée", async () => {
    const built = await builtOf(s);
    ok(built.every(x => x.mode === "prudente" && x.names.length >= 3), `après « J'en ai parlé » : ${JSON.stringify(built.map(x => [x.name, x.mode, x.names.length]))}`);
    ok(!spotted(built.flatMap(x => x.names), NOT_PREGNANT).length, `exercice déconseillé pendant une grossesse : ${spotted(built.flatMap(x => x.names), NOT_PREGNANT).join(", ")}`);
    for (const x of built) {
      const all = await previewOf(s, "#/eleve", x.id);
      ok(all.includes(`${x.minutes} min`), `« ${x.name} » : l'aperçu n'annonce pas ${x.minutes} min : ${all.slice(0, 300)}`);
    }
    await s.shot("adaptee");
  });
  await s.step("enregistré : après rechargement, toujours adaptée, et Moi › Santé ne parle pas de séances normales", async () => {
    await s.go("#/eleve");
    await s.reload();
    ok((await builtOf(s)).every(x => x.mode === "prudente"), "la prudence se perd au rechargement");
    await s.go("#/eleve/sante");
    await s.see(/tes séances s'adaptent/);
    await s.notSee(/séances (?:sont|redeviennent) normales/, "Moi › Santé parle de séances normales");
  });
});

J("C110", "coach", "Nina, grossesse, vue par Léa : la carte, la fiche et l'éditeur disent ce que font ses séances ; Léa note « En a parlé », choisit elle-même les exercices, puis rend la main à l'app (ELV-06)", { key: true }, async t => {
  const P = t.page;
  /** Nina (démo : elle vient d'arriver) répond « oui » à la grossesse chez elle ; Léa la voit aussi en salle (« hybride »). */
  await liveWorld(t, "2026-12-21T09:30:00+01:00", "#/coach", ({ E, T, demo, NON }) => {
    const w = E.updateClient(demo(), { clientId: "nina", patch: { format: "hybride" } }, T("2026-12-20", 10));
    return E.answerHealth(w, { clientId: "nina", answers: { ...NON, grossesse: true } }, T("2026-12-20", 11));
  });
  const keep = P.getByRole("button", { name: "Garder mes changements" }).first();
  if (await keep.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) await keep.click();
  const nina = () => P.evaluate(`(async () => {
    const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
    const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
    const w = S.get(), h = w.clients.find(c => c.id === "nina").health;
    return { talked: !!h.talked, lead: typeof h.coachPlan === "number", sessions: E.programFor(w, "nina").sessions.map(s => { const p = E.todayFor(w, "nina", Date.now(), { sessionId: s.id }); return { mode: p.mode, names: p.items.map(i => i.name), swaps: p.substitutions.length }; }) };
  })()`);
  await t.step("file « À traiter » : la réponse de Nina, et ce que font ses séances en attendant", async () => {
    const c = t.card(/Nina/);
    await c.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de carte pour la réponse de Nina"); });
    ok(/grossesse/i.test(await textOf(c)), `carte : ${(await textOf(c)).slice(0, 300)}`);
    await t.shot("file");
  });
  await t.step("fiche › Dossier : « Avis d'un professionnel de santé attendu », séances douces d'ici là", async () => {
    await t.openClient("Nina");
    await t.ficheTab("Santé");
    await t.see(/Avis d'un professionnel de santé attendu/);
    await t.see(/D'ici là, ses séances restent douces : marche et mobilité, sans charge/);
    ok((await nina()).sessions.every(x => x.mode === "legere"), "les séances de Nina ne sont pas douces");
    await t.shot("dossier-attente");
  });
  await t.step("« Séance faite avec moi » d'ici là : seule la mobilité est cochée, les autres exercices sont là, et la feuille dit pourquoi", async () => {
    if (!t.wide) await t.tap(/^Retour$/); // la page « Santé » se quitte d'un toucher
    await t.tap(/^Séance faite avec moi$/);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.see(/En attendant l'avis d'un professionnel de santé, seule la mobilité était prévue : elle est cochée\. Coche ce que vous avez fait d'autre\./);
    const on = await s.getByRole("checkbox").evaluateAll((/** @type {any[]} */ l) => l.map(x => x.getAttribute("aria-checked") === "true" || x.checked === true));
    ok(on.includes(true) && on.includes(false), `cases : ${JSON.stringify(on)}`);
    await t.shot("noter-attente");
    await t.tap(/^Annuler$/, s);
    await t.sheetClosed();
  });
  await t.step("éditeur de son programme : la même carte, et ce que valent les charges réglées ici", async () => {
    await t.ficheTab("Programme");
    await t.tap(/^Modifier pour Nina$/);
    await P.waitForFunction(() => /#\/coach\/programme\//.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'éditeur ne s'ouvre pas"); });
    await t.settle();
    await t.see(/Avis d'un professionnel de santé attendu/);
    await t.see(/Les charges que tu règles ici vaudront quand elles reprendront\./);
    await t.shot("editeur-attente");
  });
  await t.step("« En a parlé » : ses séances reprennent, adaptées ; l'éditeur dit ce qui est remplacé dans ce programme", async () => {
    await t.tap(/^En a parlé$/);
    const c = t.sheet();
    await c.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de confirmation après « En a parlé »"); });
    ok(/adaptées/.test(await flatOf(c)), `confirmation : ${await flatOf(c)}`);
    await t.tap(/^Oui, c'est fait$/, c);
    await t.toast(/Noté : ses séances reprennent, adaptées/);
    await t.see(/Grossesse ou accouchement récent : ses séances s'adaptent/);
    const x = await nina();
    ok(x.talked && x.sessions.every(y => y.mode === "prudente") && !spotted(x.sessions.flatMap(y => y.names), NOT_PREGNANT).length, `séances adaptées : ${JSON.stringify(x.sessions)}`);
    await t.shot("editeur-adaptee");
  });
  await t.step("« Je choisis ses exercices » : dit ce que l'app laissera tel quel ; confirmé, plus aucun remplacement", async () => {
    await t.tap(/^Je choisis ses exercices$/);
    const c = t.sheet();
    await c.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas de confirmation avant de garder la main"); });
    ok(/tels quels, même les sauts, le plat ventre ou les abdos/.test(await flatOf(c)), `confirmation : ${await flatOf(c)}`);
    await t.tap(/^Je choisis ses exercices$/, c);
    await t.toast(/l'app ne remplace plus ses exercices/);
    await t.see(/Grossesse ou accouchement récent : tu choisis ses exercices/);
    const x = await nina();
    ok(x.lead && x.sessions.every(y => !y.swaps), `remplacements encore faits : ${JSON.stringify(x.sessions)}`);
  });
  await t.step("enregistré : après rechargement, Léa a toujours la main ; « Laisser l'app adapter » la rend", async () => {
    await t.reload();
    await t.openClient("Nina");
    await t.ficheTab("Santé");
    await t.see(/tu choisis ses exercices/);
    await t.tap(/^Laisser l'app adapter$/);
    await t.toast(/L'app adapte de nouveau les séances/);
    const x = await nina();
    ok(!x.lead && x.sessions.every(y => y.mode === "prudente") && !spotted(x.sessions.flatMap(y => y.names), NOT_PREGNANT).length, `après avoir rendu la main : ${JSON.stringify(x)}`);
  });
});

J("S11", "solo", "Nora, seule, grossesse : programmes proposés qui lui vont, « À venir » tout doux avec sa vraie durée, puis des séances adaptées après « J'en ai parlé » (ELV-06)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.step("questionnaire : perte de poids, débutante, poids du corps ; santé : grossesse « Oui »", async () => {
    await t.open("#/");
    await t.tap(/^(Sans coach|Mon entraînement)$/);
    await t.fill(/^Ton prénom/, "Nora");
    await t.tap(/^Continuer$/);
    await soloPick(t, /^Perte de poids/, /Où en es-tu/);
    await soloPick(t, /^Je débute/, /Combien de séances par semaine/);
    await soloPick(t, /^3 séances/, /Avec quel matériel/);
    await t.tap(/^Poids du corps/);
    await t.tap(/^Continuer$/);
    await t.see(/Ta santé, en 7 questions/);
    const qs = t.page.locator(".sc-hq");
    for (let i = 0; i < 7; i++) await qs.nth(i).getByRole("button", { name: i === 5 ? "Oui" : "Non", exact: true }).click();
    await t.tap(/^Continuer$/);
    await t.see(/Ton programme/);
  });
  await t.step("programmes proposés : aucun circuit intense ; la raison est dite", async () => {
    const props = (await t.page.locator("button.sc-prop").allInnerTexts()).map(x => x.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " "));
    ok(props.length >= 1, "aucun programme proposé");
    ok(!props.some(x => /circuits et cardio|HIIT|Force 5/i.test(x)), `programme trop intense proposé pendant une grossesse : ${props.join(" | ")}`);
    await t.see(/En attendant d'en avoir parlé à ta sage-femme ou à ton médecin, tes séances restent douces/);
    await t.shot("propositions");
    await t.page.locator("button.sc-prop").first().click();
    await t.tap(/^Choisir ce programme$/);
    await t.tap(/^C'est parti$/);
    await t.page.waitForFunction(() => /^#\/solo\/?$/.test(location.hash), null, { timeout: 10000 });
    await t.see(/Bon(?:jour|soir) Nora/);
  });
  await t.step("Séances : toutes à venir en « marche et mobilité, sans charge », avec la durée construite", async () => {
    const built = await builtOf(t);
    ok(built.every(x => x.mode === "legere"), `avant d'en avoir parlé : ${JSON.stringify(built.map(x => [x.name, x.mode]))}`);
    await t.tap(/^Séances$/);
    await t.see(/À venir/);
    const all = (await t.text()).replace(/\s+/g, " "), next = all.slice(all.indexOf("À venir"));
    const said = [...next.matchAll(/marche et mobilité, sans charge · (\d+) min/g)].map(m => Number(m[1]));
    ok(said.length >= 2 && said.every(n => built.some(x => x.minutes === n)), `« À venir » : ${next.slice(0, 400)} ; construites : ${built.map(x => x.minutes).join(", ")}`);
    await t.shot("a-venir");
  });
  await t.step("« J'en ai parlé » (Moi › Santé) : séances adaptées, ni saut, ni plat ventre, ni abdos ; gardé après rechargement", async () => {
    await t.go("#/solo/sante");
    await t.tap(/^J'en ai parlé$/);
    await t.tap(/^Oui, j'en ai parlé$/);
    await t.toast(/C'est noté/);
    await t.reload("solo");
    const built = await builtOf(t);
    ok(built.every(x => x.mode === "prudente" && x.names.length >= 3) && !spotted(built.flatMap(x => x.names), NOT_PREGNANT).length, `séances adaptées : ${JSON.stringify(built)}`);
    await t.notSee(/séances (?:sont|redeviennent) normales/, "des séances « normales » annoncées pendant une grossesse");
  });
});

J("S12", "solo", "Seule, haltères à la maison, perte de poids : le programme annonce « 30 à 55 min par séance » et aucune séance ne dépasse une heure ; aucun effort impossible à suivre (ELV-01)", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.step("démarrer seule (perte de poids, débutante, haltères), sur un programme de circuits", async () => {
    await t.open("#/");
    await t.tap(/^(Sans coach|Mon entraînement)$/);
    await t.fill(/^Ton prénom/, "Nora");
    await t.tap(/^Continuer$/);
    await soloPick(t, /^Perte de poids/, /Où en es-tu/);
    await soloPick(t, /^Je débute/, /Combien de séances par semaine/);
    await soloPick(t, /^3 séances/, /Avec quel matériel/);
    await t.tap(/^Haltères/);
    await t.tap(/^Continuer$/);
    await t.see(/Ta santé, en 7 questions/);
    for (const g of await t.page.locator(".sc-hq").all()) await g.getByRole("button", { name: "Non", exact: true }).click();
    await t.tap(/^Continuer$/);
    await t.see(/Ton programme/);
  });
  let lo = 0, hi = 0;
  await t.step("la durée annoncée sur la proposition", async () => {
    const p = t.page.locator("button.sc-prop").filter({ hasText: /circuits et cardio/ }).first();
    await p.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("« Perte de poids : circuits et cardio » n'est pas proposé"); });
    await p.click();
    const m = (await textOf(p)).match(/(\d+) à (\d+) min/);
    ok(m, `durée absente de la proposition : ${await textOf(p)}`);
    [lo, hi] = [Number(m[1]), Number(m[2])];
    ok(hi <= 60, `${hi} min annoncées`);
    await t.tap(/^Choisir ce programme$/);
    await t.tap(/^C'est parti$/);
    await t.page.waitForFunction(() => /^#\/solo\/?$/.test(location.hash), null, { timeout: 10000 });
    await t.see(/Bon(?:jour|soir) Nora/);
  });
  await t.step("mercredi, première séance faite : chaque séance tient dans la durée annoncée, à l'aperçu comme dans le moteur", async () => {
    await startToday(t);
    await runAllSteps(t);
    await t.tap(/^Terminer la séance$/, ".sa-dock");
    await t.page.getByRole("group", { name: "Effort ressenti" }).getByRole("button").nth(1).click();
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/);
    await t.idle("solo");
    await t.page.clock.setSystemTime(new Date("2026-12-23T09:30:00+01:00"));
    await t.reload("solo");
    const built = await builtOf(t);
    ok(built.every(x => !x.bad.length), `impossible à suivre : ${JSON.stringify(built.flatMap(x => x.bad))}`);
    ok(built.every(x => x.minutes >= lo - 5 && x.minutes <= hi + 5), `${lo} à ${hi} min annoncées, ${JSON.stringify(built.map(x => [x.name, x.minutes]))} construites`);
    for (const x of built) ok((await previewOf(t, "#/solo", x.id)).includes(`${x.minutes} min`), `l'aperçu de « ${x.name} » n'annonce pas ${x.minutes} min`);
    await t.shot("aperçu");
  });
});

J("C111", "coach", "« Avec mon accord », une hausse attend et Nadia répond « oui » à la grossesse : la hausse quitte la file sans partir toute seule, la charge que Léa règle en le sachant est suivie, et la hausse revient quand la raison n'est plus là (ELV-06)", { key: true }, async t => {
  const P = t.page;
  await liveWorld(t, "2026-12-26T09:30:00+01:00", "#/coach", ({ E, T, coached, session }) => {
    let w = coached({ start: "2026-12-21" });
    w = { ...w, coach: { ...w.coach, rules: { ...(w.coach.rules || {}), autoProgression: false } } };
    // Trois séances toutes en haut de la fourchette : l'app propose une hausse par exercice chargé.
    for (const day of ["2026-12-21", "2026-12-23", "2026-12-25"]) w = session(E.syncWorld(w, T(day, 7)), T(day, 18), (/** @type {any} */ it, /** @type {number} */ i, /** @type {any} */ v) => ({ ...v, ...(it.target.kind === "calibrage" ? { kg: 20 } : {}), ...(v.reps ? { reps: 15 } : {}) }));
    return w;
  });
  const raises = () => t.saved("demo", (/** @type {any} */ w) => w.decisions.filter((/** @type {any} */ d) => d.clientId === "nadia" && d.kind === "hausse_charge").map((/** @type {any} */ d) => d.status));
  /** Le tirage horizontal tel que la séance de Nadia le montre. */
  const row = () => P.evaluate(`(async () => {
    const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
    const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
    const w = S.get(), s = E.programFor(w, "nadia").sessions.find(x => x.blocks.some(b => (b.items || []).some(i => i.name === "Tirage horizontal")));
    const it = E.todayFor(w, "nadia", Date.now(), { sessionId: s.id }).items.find(i => i.name === "Tirage horizontal");
    return it ? { kg: it.sets[0].kg, why: it.target.why } : null;
  })()`);
  /** Nadia change une réponse de son questionnaire, dans Moi › Santé. */
  const answer = async (/** @type {string} */ said) => {
    await t.go("#/eleve/sante");
    await t.tap(/^Mettre à jour$/);
    await P.locator(".sc-hq").nth(5).getByRole("button", { name: said, exact: true }).click();
    await t.tap(/^(?:Enregistrer|Continuer|Valider)/);
    await t.idle();
  };
  let open = 0;
  await t.step("chez Léa : les hausses de Nadia attendent son accord", async () => {
    await t.seeCard(/hausses? de charge pour Nadia/);
    open = (await raises()).filter((/** @type {string} */ x) => x === "proposee").length;
    ok(open >= 2, "pas de hausses proposées au départ (test impossible)");
    await t.shot("hausses");
  });
  await t.step("Nadia répond « oui » à la grossesse : plus rien à valider, aucune hausse faite, gardée pour plus tard", async () => {
    await answer("Oui");
    await t.toCoach();
    await t.noCard(/hausses? de charge pour Nadia/, "Léa peut encore valider une hausse qui n'aurait aucun effet");
    const l = await raises();
    ok(l.filter((/** @type {string} */ x) => x === "proposee").length === open && !l.includes("appliquee"), `hausses : ${JSON.stringify(l)}`);
  });
  await t.step("Léa note « En a parlé », puis règle le tirage horizontal à 25 kg : l'éditeur et la séance disent 20 avant, 25 ensuite", async () => {
    await t.openClient("Nadia");
    await t.ficheTab("Santé");
    await t.tap(/^En a parlé$/);
    await t.tap(/^Oui, c'est fait$/, t.sheet());
    await t.toast(/Noté/);
    const before = await row();
    ok(before && before.kg === 20 && /on garde la même charge/i.test(before.why), `séance adaptée : ${JSON.stringify(before)}`);
    await t.ficheTab("Programme");
    await t.tap(/^Modifier pour Nadia$/);
    await P.waitForFunction(() => /#\/coach\/programme\//.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'éditeur ne s'ouvre pas"); });
    await t.settle();
    await P.getByRole("button", { name: /^Tirage horizontal : / }).locator("visible=true").first().click();
    const wide = (await P.locator(".cb-ed.is-wide").count()) > 0, s = wide ? P.locator(".cb-ed-right").first() : await t.sheetOpen(/^Tirage horizontal/);
    const f = s.getByRole("textbox", { name: "Charge en kilos", exact: true }).locator("visible=true").first();
    ok((await f.inputValue()) === "20", `l'éditeur annonce ${await f.inputValue()} kg, la séance de Nadia 20`);
    await f.fill("25");
    await t.see(/Nadia fera 25 kg à sa prochaine séance, au lieu de 20 kg\./);
    if (!wide) { await t.tap(/^Terminé$/, s); await t.sheetClosed(); }
    await t.tap(/^Enregistrer$/);
    await t.toast(/Enregistré/);
    const after = await row();
    ok(after && after.kg === 25 && /Charge choisie par Léa/.test(after.why), `la charge réglée par Léa n'est pas suivie : ${JSON.stringify(after)}`);
  });
  await t.step("la réponse redevient « Non » : les hausses qui attendaient reviennent, toujours avec l'accord de Léa", async () => {
    await answer("Non");
    await t.toCoach();
    ok(!(await raises()).includes("appliquee"), "une hausse est partie sans l'accord de Léa");
    await t.seeCard(/hausses? de charge pour Nadia/, "les hausses qui attendaient ne sont pas revenues");
  });
});

J("E95", "élève", "Genou 9/10 lundi, « Aucune douleur » mardi : mercredi, l'app demande si Julie a pu faire examiner son genou avant une séance normale ; « Pas encore » la garde prudente, « Oui » la rend, sans charge en plus sur le genou (ELV-08 b)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  const day = () => t.page.evaluate(`(async () => {
    const E = await import(${JSON.stringify(`${t.base}src/engine/index.js`)});
    const S = (await import(${JSON.stringify(`${t.base}src/lib/store.js`)})).store;
    const { getExercise } = await import(${JSON.stringify(`${t.base}src/domain/exercises.js`)});
    const p = E.todayFor(S.get(), "julie", Date.now());
    return { kind: p.kind, mode: p.mode, stop: !!p.agenda.today.painStop, ask: (p.ask || []).length, exam: (p.exam || []).map(e => e.said || "à demander"),
      knee: p.items.filter(i => ((getExercise(i.exerciseId) || {}).zones || []).includes("genou")).map(i => ({ name: i.name, up: i.target.kind === "hausse", why: i.target.why })) };
  })()`);
  await t.step("lundi, forme du jour : genou à 9/10, pas de séance", async () => {
    await t.go("#/eleve/forme");
    await t.page.locator(".sa-rq").nth(0).getByRole("button").nth(1).click();
    await t.page.locator(".sa-rq").nth(1).getByRole("button").nth(1).click();
    await t.tap(/^Oui$/, t.page.locator(".sa-rq").last());
    await t.page.waitForTimeout(750);
    await t.chip("Genou", t.page.locator(".sa-painnew"));
    await t.page.locator(".sa-painnew").getByRole("button", { name: /^9 sur 10/ }).first().click();
    await t.tap(/^(?:Enregistrer|Mettre à jour)$/);
    await t.idle();
    ok((await day()).stop, `douleur forte non prise en compte : ${JSON.stringify(await day())}`);
  });
  await t.step("mardi : une seule question, « Ton genou aujourd'hui ? » → « Aucune douleur »", async () => {
    await later(t, "2026-12-22T09:00:00+01:00");
    await t.go("#/eleve");
    await t.see(/Ton genou aujourd'hui \?/);
    await t.notSee(/As-tu pu faire examiner/, "deux questions sur le même genou");
    await t.tap(/^Aucune douleur$/);
    await t.idle();
  });
  await t.step("mercredi : « As-tu pu faire examiner ton genou ? » avant de commencer ; sans réponse, la séance reste prudente", async () => {
    await later(t, "2026-12-23T09:00:00+01:00");
    await t.go("#/eleve");
    await t.see(/As-tu pu faire examiner ton genou \?/);
    await t.notSee(/Ton genou aujourd'hui \?/, "deux questions sur le même genou");
    const p = await day();
    ok(p.mode === "prudente" && !p.knee.some((/** @type {any} */ i) => i.up), `sans réponse : ${JSON.stringify(p)}`);
    await t.shot("question");
  });
  await t.step("« Pas encore » touché deux fois vite : une seule réponse, la prudence reste, le geste pour plus tard", async () => {
    await t.btn(/^Pas encore$/).evaluate((/** @type {HTMLElement} */ el) => el.scrollIntoView({ block: "center" })); // iPhone SE : sous le pli
    await doubleTap(t, /^Pas encore$/);
    await t.see(/Avis d'un professionnel de santé attendu/);
    await t.see(/J'ai pu me faire examiner/);
    const p = await day();
    ok(p.mode === "prudente" && p.exam.length === 1 && p.exam[0] !== "à demander", `après « Pas encore » : ${JSON.stringify(p)}`);
    await t.reload();
    await t.see(/J'ai pu me faire examiner/);
  });
  await t.step("« J'ai pu me faire examiner » → « Oui, et je peux reprendre » : séance normale, même charge sur le genou, et pourquoi", async () => {
    await t.tap(/^J'ai pu me faire examiner$/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Oui, et je peux reprendre$/);
    await t.toast(/C'est noté\. Séance normale, sans charge en plus sur ton genou cette fois\./);
    const p = await day();
    ok(p.mode === "normale" && p.knee.length >= 1 && !p.knee.some((/** @type {any} */ i) => i.up), `séance de reprise : ${JSON.stringify(p)}`);
    const same = /Douleur forte au genou lundi \(9\/10\) : même charge pour reprendre\./;
    const ex = p.knee.find((/** @type {any} */ i) => same.test(i.why.replace(/\u00a0/g, " ")));
    ok(ex, `raison absente : ${JSON.stringify(p.knee)}`);
    await t.page.waitForTimeout(700); // « Commencer » arrive sous le doigt : l'app ignore un second toucher au même endroit pendant 0,6 s
    await openPreview(t);
    await t.tap(new RegExp(`^Comment faire : ${reEsc(ex.name)}`)); // la raison d'une charge : à un toucher de l'exercice
    ok(same.test(await flatOf(await t.sheetOpen(new RegExp(reEsc(ex.name))))), "la raison n'est pas dans « Comment faire ? »");
    await t.shot("apercu");
  });
});

J("E96", "élève", "Bas du dos à 6/10 le jour d'un circuit : ni saut, ni « Montées de genoux », ni thruster, ni abdos ; la séance reste faisable et annonce sa vraie durée (ELV-08 a)", { se: true }, async t => {
  await liveWorld(t, "2026-12-21T09:30:00+01:00", "#/eleve/forme", ({ coached }) => coached({ start: "2026-12-21", goal: "perte_de_poids", templateId: "tpl-perte-poids-circuit" }));
  await t.step("forme du jour : bas du dos à 6/10", async () => {
    await t.page.locator(".sa-rq").nth(0).getByRole("button").nth(1).click();
    await t.page.locator(".sa-rq").nth(1).getByRole("button").nth(1).click();
    await t.tap(/^Oui$/, t.page.locator(".sa-rq").last());
    await t.page.waitForTimeout(750);
    await t.chip("Bas du dos", t.page.locator(".sa-painnew"));
    await t.page.locator(".sa-painnew").getByRole("button", { name: /^6 sur 10/ }).first().click();
    await t.tap(/^(?:Enregistrer|Mettre à jour)$/);
    await t.idle();
  });
  await t.step("les trois séances : rien qui secoue ou charge le bas du dos, au moins 3 exercices, tout tient dans son bloc", async () => {
    for (const x of await builtOf(t)) {
      ok(!spotted(x.names, NOT_LOWBACK).length, `bas du dos à 6/10, « ${x.name} » garde : ${spotted(x.names, NOT_LOWBACK).join(", ")}`);
      ok(x.names.length >= 3 && !x.bad.length, `« ${x.name} » : ${x.names.join(", ")} ; ${x.bad.join(", ")}`);
      const all = await previewOf(t, "#/eleve", x.id);
      ok(all.includes(`${x.minutes} min`), `« ${x.name} » : l'aperçu n'annonce pas ${x.minutes} min`);
      ok(!/Pensé pour démarrer en douceur/.test(all), "« en douceur » au-dessus d'une séance entière");
    }
    await t.shot("apercu");
  });
});

J("S13", "solo", "Effort déconseillé par un médecin, genou et cheville à ménager : dix minutes de mobilité, annoncées dix minutes partout ; l'assistant ne propose pas un sprint à la place de la marche (ELV-01, ELV-08)", {}, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.step("démarrer seule : effort déconseillé « Oui », os ou articulation « Oui » (genou, cheville)", async () => {
    await t.open("#/");
    await t.tap(/^(Sans coach|Mon entraînement)$/);
    await t.fill(/^Ton prénom/, "Nora");
    await t.tap(/^Continuer$/);
    await soloPick(t, /^Remise en forme/, /Où en es-tu/);
    await soloPick(t, /^Je débute/, /Combien de séances par semaine/);
    await soloPick(t, /^3 séances/, /Avec quel matériel/);
    await t.tap(/^Poids du corps/);
    await t.tap(/^Continuer$/);
    await t.see(/Ta santé, en 7 questions/);
    const qs = t.page.locator(".sc-hq");
    for (let i = 0; i < 7; i++) await qs.nth(i).getByRole("button", { name: i === 0 || i === 3 ? "Oui" : "Non", exact: true }).click();
    for (const z of ["Genou", "Cheville"]) await qs.nth(3).locator(".sc-hq-where").getByRole("button", { name: z, exact: true }).click();
    await t.tap(/^Continuer$/);
    await t.see(/Ton programme/);
    await t.page.locator("button.sc-prop").first().click();
    await t.tap(/^Choisir ce programme$/);
    await t.tap(/^C'est parti$/);
    await t.page.waitForFunction(() => /^#\/solo\/?$/.test(location.hash), null, { timeout: 10000 });
    await t.see(/Bon(?:jour|soir) Nora/);
  });
  await t.step("Séances : la durée annoncée est celle de la séance construite", async () => {
    const built = await builtOf(t);
    ok(built.every(x => x.mode === "legere" && !x.bad.length), `séances douces attendues : ${JSON.stringify(built)}`);
    await t.tap(/^Séances$/);
    await t.see(/À venir/);
    const all = (await t.text()).replace(/\s+/g, " "), next = all.slice(all.indexOf("À venir"));
    const said = [...next.matchAll(/sans charge · (\d+) min/g)].map(m => Number(m[1]));
    ok(said.length >= 2 && said.every(n => built.some(x => x.minutes === n)), `« À venir » : ${next.slice(0, 300)} ; construites : ${built.map(x => x.minutes).join(", ")}`);
    await t.shot("a-venir");
  });
  await t.step("assistant, IA coupée : « remplacer la marche par un sprint » → non, une réponse automatique dite comme telle", async () => {
    await t.go("#/solo/assistant");
    await t.page.getByRole("textbox", { name: /^Question pour/i }).first().fill("Je peux remplacer la marche par un sprint ?");
    await t.tap(/^Envoyer la question/);
    await t.see(/« Sprint » (?:sollicite ton genou, à ménager|ne va pas avec tes séances) en ce moment : mieux vaut un autre exercice/, { timeout: 20000 });
    await t.see(/Réponse automatique/);
    await t.shot("assistant");
  });
});

J("C112", "coach", "Remplacer un programme en cours : avant de toucher, Léa lit que le retour sera possible 4 semaines, pour Julie seule puis à trois (sauf pour Émilie, qui finit le sien) ; « à la fin de son programme » n'en parle pas (VC-07)", { se: true }, async t => {
  await liveWorld(t, "2026-12-21T09:30:00+01:00", "#/coach/assigner/prg_coach_hautbas?eleve=julie", ({ demo }) => demo());
  await t.step("« à la fin de son programme actuel » ne promet rien ; « Remplacer dès sa prochaine séance » dit que le retour est possible", async () => {
    await t.see(/À la fin de son programme actuel/);
    await t.notSee(/Tu pourras y revenir/, "un retour promis alors que rien ne s'arrête");
    await t.page.getByRole("radio", { name: /^Dès sa prochaine séance/ }).first().click();
    await t.see(/Remplace « Full body débutant » dès sa prochaine séance\. Son historique reste intact\. Tu pourras y revenir pendant 4 semaines, depuis sa fiche\./);
    await t.shot("seule");
  });
  await t.step("avec Thomas et Émilie : la confirmation dit pour qui, et rien n'est encore fait", async () => {
    await t.tap(/^Donner aussi à d'autres élèves$/);
    for (const who of ["Thomas", "Émilie"]) await t.page.locator(".cb-as-list").getByRole("checkbox", { name: new RegExp(who) }).first().click();
    if (!t.wide) ok(/^Remplace leurs programmes dès leur prochaine séance\./.test(await flatOf(t.page.locator(".cb-bar-when").first())), "le choix fait pour Julie n'est pas gardé à trois");
    await t.tap(/^Donner à 3 élèves$/);
    const s = await t.sheetOpen(/Remplacer le programme de 3 élèves/);
    const said = await plain(textOf(s));
    ok(/Leur programme en cours s'arrête à leur prochaine séance\. Leur historique reste intact\. Pour Julie et Thomas, tu pourras y revenir pendant 4 semaines, depuis leur fiche\./.test(said), `confirmation : « ${said.slice(0, 400)} »`);
    await t.shot("a-trois");
    await t.tap(/^Annuler$/, s);
    await t.sheetClosed();
    ok((await t.saved("demo", (/** @type {any} */ w) => w.clients.find((/** @type {any} */ c) => c.id === "julie").programId)) === "prg_julie", "quelque chose a changé avant la confirmation");
  });
});

J("S14", "solo", "Sans coach, changer de programme au bout de deux semaines : Moi dit que le retour est possible, « Revenir à… » rend le programme à sa semaine ; le rechoisir dans la liste prévient qu'il repart du début ; « Annuler » marche, tout reste après rechargement (VC-07)", { key: true, se: true }, async t => {
  await liveWorld(t, "2027-01-05T09:30:00+01:00", "#/solo/moi", ({ E, T, solo, session }) => {
    let w = solo({ start: "2026-12-21" });
    for (const k of ["2026-12-21", "2026-12-23", "2026-12-25", "2026-12-28", "2026-12-30", "2027-01-01", "2027-01-04"]) w = session(E.syncWorld(w, T(k, 7)), T(k, 18));
    return w;
  });
  const now = () => t.saved("solo", (/** @type {any} */ w) => { const c = w.clients[0], p = w.programs.find((/** @type {any} */ x) => x.id === c.programId); return { id: p.id, name: p.name, done: Object.values(w.days[c.id]).flatMap((/** @type {any} */ d) => d.sessions || []).length }; });
  /** Moi → « Mon programme » : la feuille (ouverte une seule fois). */
  const openProgram = async () => {
    if (!(await t.page.locator(".sheet[role=dialog]").count())) await t.tap(/^Mon programme/);
    return t.sheetOpen(/^Mon programme$/);
  };
  const was = await now(), BACK = /^Revenir à « Full body débutant »/;
  /** Choisit un programme dans la liste. → la confirmation @param {string} name */
  const choose = async name => {
    const s = await openProgram();
    await s.locator("button.sc-prop").filter({ hasText: name }).first().click();
    return t.sheetOpen(new RegExp(`Passer à « ${name.replace("/", "\\/")} »`));
  };
  await t.step("changer pour « Haut / Bas » : la confirmation dit que le retour reste possible", async () => {
    await t.notSee(/Revenir à « /, "un retour proposé avant tout changement");
    const c = await choose("Haut / Bas");
    const said = await plain(textOf(c));
    ok(/Tout ton historique est gardé\. Tu pourras revenir à l'ancien pendant 4 semaines, dans Moi, « Mon programme »\./.test(said), `confirmation : « ${said} »`);
    await t.tap(/^Changer de programme$/, c);
    await t.toast(/Nouveau programme : Haut \/ Bas/);
  });
  await t.step("« Revenir à « Full body débutant » » est là, avec sa semaine", async () => {
    await openProgram();
    await t.btn(BACK).scrollIntoViewIfNeeded().catch(() => { throw new Check("pas de « Revenir à … » dans Mon programme"); });
    const said = await plain(textOf(t.btn(BACK)));
    ok(/Tu le reprends à la semaine 3 sur \d+, là où tu en étais\./.test(said), `ligne : « ${said} »`);
    await t.shot("moi");
  });
  await t.step("le rechoisir dans la liste : prévenu qu'il repartirait du début, rien ne change", async () => {
    const c = await choose("Full body débutant"), said = await plain(textOf(c));
    ok(/Tu avais déjà commencé « Full body débutant » : ici, il repart du début\. Pour le reprendre là où tu en étais, touche plutôt « Revenir à… », en haut de la liste\./.test(said), `confirmation : « ${said} »`);
    await t.shot("repart-du-debut");
    await t.tap(/^Annuler$/, c);
    await t.sheetClosed();
  });
  await t.step("« Revenir à » : ce qui se passera est dit, « Annuler » rend le nouveau, puis on y revient pour de bon", async () => {
    await openProgram();
    await t.tap(BACK);
    await t.see(/« Haut \/ Bas » s'en va : tu n'as commencé aucune séance avec\./);
    await t.shot("revenir");
    await t.confirm(/^Y revenir$/);
    await t.toast(/« Full body débutant » est de retour, semaine 3 sur \d+\./);
    await t.undoToast(/est de retour/);
    ok((await now()).name === "Haut / Bas", "« Annuler » n'a pas rendu le nouveau programme");
    await openProgram();
    await t.tap(BACK);
    await t.confirm(/^Y revenir$/);
    await t.toast(/est de retour/);
  });
  await t.step("après rechargement : son programme, son historique entier, plus rien à reprendre", async () => {
    await t.reload("solo");
    const r = await now();
    ok(r.id === was.id && r.done === was.done && r.done === 7, `après : ${JSON.stringify(r)}, avant : ${JSON.stringify(was)}`);
    await t.go("#/solo/moi");
    await openProgram();
    await t.see(/Le nouveau programme commence à ta prochaine séance/);
    await t.notSee(/Revenir à « /, "un programme jamais commencé se propose encore");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    await t.go("#/solo");
    await t.see(/Bon(?:jour|soir) Nadia/);
  });
});

/* ============== Les mots de l'élève sur sa santé, partout où l'on écrit ou dicte (ELV-02, ELV-03, ELV-10) ============== */

/** L'écran d'arrêt, posé (il ne répond pas pendant 0,6 s : double toucher). @param {any} t @param {RegExp} title */
async function stopShown(t, title) {
  const stop = t.page.locator(".stop[role=alertdialog]");
  await stop.waitFor({ state: "visible", timeout: 12000 }).catch(() => { throw new Check("pas d'écran d'arrêt"); });
  const head = await textOf(stop.locator("#stop-t"));
  ok(title.test(head), `écran d'arrêt : « ${head} »`);
  ok((await stop.locator('a[href="tel:15"]').count()) > 0, "« Appeler le 15 » absent de l'écran d'arrêt");
  await t.page.waitForTimeout(900);
  return stop;
}
/** Ferme l'écran d'arrêt par ce bouton. @param {any} t @param {any} stop @param {RegExp} name */
async function closeStop(t, stop, name) {
  await t.tap(name, stop);
  await stop.waitFor({ state: "detached", timeout: 5000 }).catch(() => { throw new Check("l'écran d'arrêt ne se ferme pas"); });
}
/** Réponse toute prête de Léa pour la carte qui contient `re` (téléphone : la feuille ; grand écran : le détail). @param {any} t @param {RegExp} re @param {RegExp} act */
async function readyReply(t, re, act) {
  await unfold(t);
  const area = (await writeFor(t, re, act)).getByRole("textbox").locator("visible=true").first();
  await area.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("pas de réponse à relire"); });
  await t.page.waitForFunction((/** @type {any} */ el) => !!el && el.value.trim().length > 20, await area.elementHandle(), { timeout: 8000 }).catch(() => { throw new Check("la réponse toute prête est vide"); });
  return (await area.inputValue()).replace(/[\u00a0\u202f]/g, " ");
}
/** Jamais à côté d'un signe. */
const NO_CHEER = /Bonne question|c'est normal|Super semaine|Belle semaine|Rien à redire|Bravo|Bien joué|Rien à noter/i;
/** Il prend des nouvelles, et dit le 15. @param {string} said */
const takesNews = said => ok(/Comment tu te sens|ça va mieux/i.test(said) && /le 15/.test(said) && !NO_CHEER.test(said), `réponse prête : ${said}`);
/** Alertes de Julie, telles qu'enregistrées. @param {any} t @param {string} [day] */
const alertsOfJulie = (t, day = "2026-12-21") => t.saved("demo", (/** @type {any} */ w, /** @type {string} */ k) => ((w.days.julie[k] || {}).alerts || []).filter((/** @type {any} */ a) => typeof a.withdrawnAt !== "number").map((/** @type {any} */ a) => a.kind), day);
/** Dicte un texte et l'analyse. @param {any} t @param {string} text */
async function dictate(t, text) {
  await t.go("#/eleve");
  await t.go("#/eleve/dicter");
  // L'aperçu d'avant est gardé : « Modifier le texte » rend le champ.
  const again = t.page.getByRole("button", { name: /^Modifier le texte$/ }).locator("visible=true").first();
  if (await again.count()) await again.click();
  const b = t.page.getByRole("textbox").locator("visible=true").first();
  await b.waitFor({ state: "visible", timeout: 6000 });
  await b.fill(text);
  await t.page.waitForTimeout(700); // le temps d'écrire : un toucher de plus au même endroit serait un double toucher
  await t.tap(/^Continuer$/);
}

J("E97", "élève", "Fil : « mon cœur s'est emballé pendant la séance, j'ai eu peur » : l'écran du 15, jamais « c'est normal » ; Léa lit le bon signe, et sa réponse toute prête prend des nouvelles (ELV-02)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("le message part, et l'écran du 15 s'ouvre", async () => {
    await t.tap(/^Messages(?:\W|$)/);
    await t.fill(/^Message à Léa/, "mon cœur s'est emballé pendant la séance, j'ai eu peur");
    await t.tap(/^Envoyer à Léa$/);
    await closeStop(t, await stopShown(t, /Prends ça au sérieux/), /^J'ai compris$/);
    await t.see(/Battements de cœur inhabituels signalés/);
    await t.notSee(/c'est normal/i, "le fil dit « c'est normal » à un cœur qui s'emballe");
  });
  await t.step("Aujourd'hui : pas de séance, l'alerte est envoyée ; une seule est enregistrée, avec le bon signe", async () => {
    await t.go("#/eleve");
    await t.see(/Pas de séance aujourd'hui/);
    await t.see(/Alerte envoyée à Léa/);
    const a = await alertsOfJulie(t);
    ok(a.length === 1 && a[0] === "rythme", `alertes : ${JSON.stringify(a)}`);
  });
  await t.step("chez Léa : Sécurité en tête, avec ses mots ; « Écrire » prend des nouvelles", async () => {
    await t.toCoach();
    const first = await t.firstCard();
    ok(/Julie a signalé des battements de cœur inhabituels/.test(first) && /s'est emballé pendant la séance/.test(first), `première carte : ${first.slice(0, 260)}`);
    takesNews(await readyReply(t, /Julie a signalé des battements/, /^Écrire$/));
    await t.shot("reponse");
  });
});

J("E98", "élève", "Dictée : « ça me serre dans la poitrine », « je suis tombée dans les vapes hier soir », « j'ai tourné de l'œil sous la douche » : l'écran d'arrêt, jamais « Rien à noter » ; « j'ai la tête qui tourne » : quoi faire et « Prévenir Léa » ; un proche › « Non » : plus rien n'attend (ELV-02)", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  await t.step("trois signes graves, dits au présent ou au passé : l'écran d'arrêt demande de qui il s'agit", async () => {
    for (const words of ["ça me serre dans la poitrine", "je suis tombée dans les vapes hier soir", "j'ai tourné de l'œil sous la douche"]) {
      await dictate(t, words);
      const stop = await stopShown(t, /Prends ça au sérieux/);
      ok(/C'est de toi que tu parles/.test(await textOf(stop)), `« ${words} » : l'écran ne demande pas de qui il s'agit`);
      await closeStop(t, stop, /^Non$/);
      await t.notSee(NO_CHEER, `« ${words} » : l'app félicite ou dit « Rien à noter »`);
    }
    ok((await alertsOfJulie(t)).length === 0, "une alerte a été notée malgré « Non »");
  });
  await t.step("« j'ai la tête qui tourne depuis ce matin » : quoi faire, quand appeler le 15 ; pas prévenue, Aujourd'hui le rappelle", async () => {
    await dictate(t, "j'ai la tête qui tourne depuis ce matin");
    await t.see(/D'abord, prends soin de toi/, { timeout: 12000 });
    await t.see(/Arrête l'effort maintenant\. Assieds-toi/);
    await t.see(/appelle le 15/);
    await t.notSee(NO_CHEER, "l'app dit « Rien à noter » à une tête qui tourne");
    await t.shot("tete-qui-tourne");
    await t.go("#/eleve");
    await t.see(/Ta dictée n'est pas encore notée/);
  });
  await t.step("« Prévenir Léa » : l'alerte part, et la dictée n'attend plus ; « mon père a fait un malaise hier » › « Non » : le champ est vide", async () => {
    await t.go("#/eleve/dicter");
    await t.tap(/^Prévenir Léa$/);
    await t.toast(/Alerte envoyée à Léa/);
    await t.page.waitForFunction(() => !Object.keys(localStorage).some(k => /dictee-brouillon/.test(k)), null, { timeout: 5000 }).catch(() => { throw new Check("le texte dicté attend encore après « Prévenir Léa »"); });
    await t.go("#/eleve");
    await t.see(/Pas de séance aujourd'hui/);
    await t.see(/Alerte envoyée à Léa/);
    await t.notSee(/Ta dictée n'est pas encore notée/, "la dictée attend encore après « Prévenir Léa »");
    await dictate(t, "mon père a fait un malaise hier");
    await t.see(/C'est de toi que tu parles/, { timeout: 12000 });
    await t.page.waitForTimeout(900);
    await t.tap(/^Non$/);
    await t.page.waitForTimeout(500);
    const left = await t.page.getByRole("textbox").locator("visible=true").first().inputValue();
    ok(left === "", `le texte attend encore après « Non » : « ${left} »`);
    await t.go("#/eleve");
    await t.notSee(/Ta dictée n'est pas encore notée/, "le malaise d'un proche attend encore d'être noté");
    const a = await alertsOfJulie(t);
    ok(a.length === 1 && a[0] === "malaise", `alertes : ${JSON.stringify(a)}`);
  });
});

J("E99", "élève", "Assistant : « j'ai mal sur le côté gauche de la poitrine » : l'écran du 15, sans aucun appel à l'IA, jamais « si elle dure plus de quelques jours » ; « c'est normal d'être essoufflée au cardio ? » : ce que fait l'effort, et ce qui doit alerter (ELV-02)", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const ask = async (/** @type {string} */ q) => { await t.fill(/^Question pour l'assistant/i, q); await t.tap(/^Envoyer la question$/); };
  await t.step("une douleur à la poitrine : l'écran du 15, et l'IA n'est jamais appelée", async () => {
    await t.tap(/^Messages(?:\W|$)/);
    await t.tap(/^L'assistant de Léa/);
    await ask("j'ai mal sur le côté gauche de la poitrine");
    await closeStop(t, await stopShown(t, /Prends ça au sérieux/), /^(Non|J'ai compris)$/);
    await t.notSee(/plus de quelques jours|c'est normal/i, "l'assistant rassure devant une douleur à la poitrine");
    ok(t.aiCalls.length === 0, `appels à l'IA : ${t.aiCalls.length}`);
  });
  await t.step("une question sur l'effort : une vraie réponse, ni « c'est normal », ni alarme", async () => {
    await ask("c'est normal d'être essoufflée au cardio ?");
    await t.see(/À l'effort, le cœur bat plus vite et le souffle est plus court : ça redescend quand tu te poses/, { timeout: 12000 });
    await t.see(/Si ça ne redescend pas en quelques minutes.*appelle le 15/);
    ok(!(await t.page.locator(".stop[role=alertdialog]").count()), "l'écran d'arrêt s'ouvre pour un essoufflement au cardio");
    ok(t.aiCalls.length === 0, `appels à l'IA : ${t.aiCalls.length}`);
  });
});

J("E100", "élève", "Fin de séance : « J'ai eu la tête qui tourne à la fin et envie de vomir » : la conduite, ni « Bien joué » ni « Un record » ; « Prévenir Léa » ; chez Léa, aucun bravo à côté, et la réponse prend des nouvelles (ELV-03)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("séance faite, un mot pour Léa : « Séance enregistrée », la conduite d'abord", async () => {
    await startToday(t);
    await runAllSteps(t);
    await t.tap(/^Terminer la séance/);
    await t.tap(/^7 sur 10/);
    await t.fill(/^Message pour Léa/, "J'ai eu la tête qui tourne à la fin et envie de vomir, je me sens pas bien");
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/, { timeout: 12000 });
    await t.see(/D'abord, prends soin de toi/);
    await t.see(/appelle le 15/);
    await t.notSee(/Bien joué|record|Récupère bien/i, "l'app félicite une séance finie avec la tête qui tourne");
    await t.shot("fin-de-seance");
  });
  await t.step("Aujourd'hui : la même conduite, avant « Séance faite » ; « Prévenir Léa »", async () => {
    await t.go("#/eleve");
    await t.see(/D'abord, prends soin de toi/);
    await t.tap(/^Prévenir Léa$/);
    await t.toast(/Alerte envoyée à Léa/);
    await t.see(/Alerte envoyée à Léa/);
    ok(JSON.stringify(await alertsOfJulie(t)) === '["malaise"]', "l'alerte n'est pas enregistrée une seule fois");
  });
  await t.step("chez Léa : Julie en tête, son app lui a dit quoi faire ; aucun « Bravo » pour elle ; « Écrire » prend des nouvelles", async () => {
    await t.toCoach();
    await unfold(t);
    const cards = await cardsOf(t, /Julie/);
    ok(/Julie a signalé un malaise/.test(cards[0] || "") && /Son app lui a dit quoi faire, et quand appeler le 15/.test(cards[0] || ""), `première carte de Julie : ${(cards[0] || "aucune").slice(0, 300)}`);
    ok(!cards.some((/** @type {string} */ c) => /Julie a battu|Bravo|record/i.test(c)), `un bravo à côté : ${cards.map((/** @type {string} */ c) => c.slice(0, 90)).join(" || ")}`);
    takesNews(await readyReply(t, /Julie a signalé un malaise/, /^Écrire$/));
  });
});

J("E101", "élève", "Bilan : « J'ai eu la tête qui tourne deux fois » dans « Ce qui a été dur » : la conduite au-dessus d'« Envoyé. » ; chez Léa, « à lire d'abord », et la réponse commence par des nouvelles, jamais « Super semaine » (ELV-03)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("vendredi, le bilan de la semaine : envoyé, avec quoi faire si ça revient", async () => {
    // Un premier geste, pour que la démo du lundi soit gardée telle quelle le vendredi.
    await t.page.locator("button").filter({ hasText: /^Marcher/ }).locator("visible=true").first().click();
    await later(t, "2026-12-25T18:30:00+01:00");
    await t.go("#/eleve/bilan");
    await bilanAnswers(t, [3, 3, 3, 3]);
    await t.fill(/^Ta victoire de la semaine/, "J'ai tenu mes séances");
    await t.fill(/^Ce qui a été dur/, "J'ai eu la tête qui tourne deux fois et je me suis sentie mal pendant les squats");
    await t.tap(/^Envoyer à Léa/);
    await t.see(/Envoyé\./);
    await t.see(/D'abord, prends soin de toi/);
    await t.see(/Même si c'est passé, prends-le au sérieux/);
    const y = await t.page.evaluate(() => { const top = (/** @type {RegExp} */ re) => { const e = [...document.querySelectorAll("#app *")].find(x => x.children.length === 0 && re.test(x.textContent || "") && x.checkVisibility()); return e ? e.getBoundingClientRect().top : -1; }; return [top(/^D'abord, prends soin de toi$/), top(/^Envoyé\.$/)]; });
    ok(y[0] >= 0 && y[0] < y[1], `la conduite n'est pas au-dessus d'« Envoyé. » : ${y.join(" / ")}`);
    await t.shot("bilan-envoye");
  });
  await t.step("chez Léa : la file le dit ; la réponse toute prête commence par des nouvelles", async () => {
    await t.toCoach();
    await t.see(/Julie parle de sa santé : à lire d'abord/);
    await t.page.waitForTimeout(700); // le temps de lire (et de faire défiler, à 320 px)
    await t.page.getByText(/\d+ bilans? à valider/).first().click();
    await t.see(/Bilan 1 sur \d+/, { timeout: 10000 });
    await t.see(/Ses réponses parlent de sa santé/, { timeout: 10000, msg: "le bilan de Julie ne passe pas en tête, ou ne dit pas « Ses réponses parlent de sa santé »" });
    const area = t.page.locator("textarea").locator("visible=true").first();
    await area.waitFor({ state: "visible", timeout: 8000 });
    const said = (await area.inputValue()).replace(/[\u00a0\u202f]/g, " ");
    ok(/tête qui tourne deux fois/.test(said) && /le 15/.test(said) && !NO_CHEER.test(said), `réponse au bilan : ${said}`);
    await t.shot("bilan-lea");
  });
});

J("E102", "élève", "Bouton rouge « Urgence : malaise, douleur dans la poitrine, souffle anormal » : un double toucher ouvre l'écran du 15 sans aucune question ; ensuite « C'était quoi ? » ; l'élève, le fil et Léa lisent la réponse, ou « un signe grave (malaise, poitrine ou souffle) » (ELV-10)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("en séance, deux touchers rapides sur le bouton rouge : l'écran du 15, et rien d'autre de touché", async () => {
    await startToday(t);
    await t.tap(/^J'ai mal$/);
    await t.sheetOpen(/^J'ai mal$/);
    await t.page.waitForTimeout(700);
    await doubleTap(t, /^Urgence : malaise, douleur dans la poitrine/);
    const stop = await stopShown(t, /Arrête-toi maintenant/);
    ok(!/C'était quoi/.test(await textOf(stop)), "une question passe avant le 15");
    await closeStop(t, stop, /^J'ai compris$/);
    await t.see(/Séance arrêtée/);
    ok(JSON.stringify(await alertsOfJulie(t)) === '["signe"]', "le bouton rouge enregistre un signe que personne n'a dit");
  });
  await t.step("tant que personne n'a répondu : ni l'app, ni le fil, ni Léa ne disent « un malaise »", async () => {
    await t.see(/C'était quoi \?/);
    await t.go("#/eleve/fil");
    await t.see(/Signe grave signalé \(malaise, poitrine ou souffle\) pendant la séance/);
    await t.toCoach();
    const c = await textOf(t.card(/Julie a signalé/));
    ok(/un signe grave \(malaise, poitrine ou souffle\)/.test(c) && /On ne sait pas lequel des trois : demande-lui/.test(c), `carte de Léa : ${c.slice(0, 300)}`);
    ok(/lequel des trois/.test(await readyReply(t, /Julie a signalé/, /^Écrire$/)), "la réponse de Léa ne demande pas lequel");
  });
  await t.step("« Une douleur dans la poitrine » : la réponse passe partout, une seule ligne au fil", async () => {
    await t.page.reload();
    await t.settle();
    await t.pickStudent("Julie");
    await t.tap(/^Une douleur dans la poitrine$/);
    await t.toast(/C'est noté : Léa le lit/);
    await t.see(/C'était une douleur dans la poitrine\./);
    await t.shot("precise");
    await t.go("#/eleve/fil");
    await t.see(/Julie précise : une douleur à la poitrine\./);
    await t.notSee(/Malaise signalé/, "le fil parle d'un malaise que personne n'a dit");
    await t.toCoach();
    await t.seeCard(/Julie a signalé une douleur à la poitrine/);
    ok(JSON.stringify(await alertsOfJulie(t)) === '["coeur"]', "la réponse n'est pas enregistrée");
  });
  await t.step("le lendemain : « Hier, tu as signalé une douleur à la poitrine », la même règle du feu vert", async () => {
    await later(t, "2026-12-22T09:00:00+01:00");
    await t.pickStudent("Julie");
    await t.see(/tu as signalé une douleur à la poitrine/);
    await t.notSee(/tu as signalé un malaise/, "le lendemain parle d'un malaise que personne n'a dit");
  });
});

J("E103", "élève", "Note d'une douleur : « ca me lance et j'ai la tete qui tourne » : la conduite sur Aujourd'hui, une seule carte, que « Compris » range ; chez Léa, ses mots d'abord et des nouvelles avant le genou (ELV-02)", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("en séance, « J'ai mal » au genou 4/10 avec cette note, puis « Arrêter la séance »", async () => {
    await startToday(t);
    await t.tap(/^J'ai mal$/);
    const k = await t.sheetOpen(/^J'ai mal$/);
    await t.chip("Genou", k);
    await t.fill(/^Note sur la douleur/, "ca me lance et j'ai la tete qui tourne", k);
    await t.tap(/^4 sur 10/, k);
    await t.tap(/^Signaler$/, k);
    await t.see(/D'abord, prends soin de toi/);
    await t.tap(/^Arrêter la séance$/);
    await t.page.waitForFunction(() => /^#\/eleve\/?$/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("pas de retour à Aujourd'hui"); });
  });
  await t.step("Aujourd'hui : une seule carte, avant le reste ; « Compris » la range, même après rechargement", async () => {
    await t.see(/D'abord, prends soin de toi/);
    ok(((await t.text()).match(/D'abord, prends soin de toi/g) || []).length === 1, "la conduite est dite deux fois");
    await t.tap(/^Compris$/);
    await t.notSee(/D'abord, prends soin de toi/);
    await t.reload();
    await t.notSee(/D'abord, prends soin de toi/, "la carte revient après « Compris »");
  });
  await t.step("chez Léa : ses mots en tête de carte ; la réponse prend des nouvelles, puis parle du genou", async () => {
    await t.toCoach();
    const c = await textOf(t.card(/Julie a mal au genou/));
    ok(/Julie précise : « ca me lance et j'ai la tete qui tourne »/.test(c), `carte : ${c.slice(0, 300)}`);
    const said = await readyReply(t, /Julie a mal au genou/, /^Répondre$/);
    takesNews(said);
    ok(/genou/.test(said), `le genou a disparu de la réponse : ${said}`);
  });
});

J("E104", "élève", "Élève invitée (rien ne part de son téléphone) : « j'ai la tête qui tourne » écrit à Léa, puis « Prévenir Léa » : « cette alerte ne part pas de ce téléphone », le SMS et WhatsApp déjà écrits, jamais « transmise » (ELV-02)", { se: true }, async t => {
  const { s } = await emmaJoins(t);
  await s.step("le fil : quoi faire, et « Prévenir Léa » dit ce qui se passe vraiment", async () => {
    await s.tap(/^Messages(?:\W|$)/);
    await s.fill(/^Message à Léa/, "j'ai la tête qui tourne depuis ce matin");
    await s.tap(/^Envoyer à Léa$/);
    await s.see(/Arrête l'effort maintenant\. Assieds-toi/);
    await s.see(/appelle le 15/);
    await s.tap(/^Prévenir Léa$/);
    await s.see(/cette alerte ne part pas de ce téléphone/);
    await s.notSee(/Alerte transmise|Alerte envoyée|Léa est au courant/, "l'app dit que Léa est prévenue");
    const sms = await s.page.locator('a[href^="sms:"]').locator("visible=true").first().getAttribute("href").catch(() => "");
    ok(/malaise/i.test(decodeURIComponent(sms || "")), `SMS tout prêt : ${sms}`);
    ok((await s.page.locator('a[href*="wa.me"], a[href*="whatsapp"]').locator("visible=true").count()) > 0, "pas de message WhatsApp tout prêt");
    await s.shot("invitee");
  });
  await s.step("Aujourd'hui : la même vérité", async () => {
    await s.go("#/eleve");
    await s.see(/cette alerte ne part pas de ce téléphone/);
    await s.notSee(/Alerte transmise|Alerte envoyée/, "Aujourd'hui dit que l'alerte est partie");
  });
});

J("E105", "élève", "Aucune fausse alerte : « ça me serre le cœur de partir », « j'ai eu peur de rater ma séance », « le cœur qui bat plus vite pendant le cardio », « tombée sur une super recette » n'ouvrent ni écran d'arrêt ni conduite, dans le fil comme en dictée (ELV-02)", {}, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const calm = ["ça me serre le cœur de partir en vacances sans la salle", "j'ai eu peur de rater ma séance", "j'ai le cœur qui bat plus vite pendant le cardio", "je suis tombée sur une super recette", "j'ai pas eu de vertige cette fois, trop contente"];
  const quiet = async (/** @type {string} */ words) => {
    await t.page.waitForTimeout(700);
    ok(!(await t.page.locator(".stop[role=alertdialog]").count()), `« ${words} » ouvre l'écran d'arrêt`);
    await t.notSee(/D'abord, prends soin de toi|C'est de toi que tu parles|Si ça t'arrivait/, `« ${words} » inquiète`);
  };
  await t.step("dans le fil", async () => {
    await t.tap(/^Messages(?:\W|$)/);
    for (const words of calm) { await t.fill(/^Message à Léa/, words); await t.tap(/^Envoyer à Léa$/); await quiet(words); }
  });
  await t.step("en dictée", async () => {
    for (const words of calm) { await dictate(t, words); await t.page.waitForTimeout(600); await quiet(words); }
  });
  await t.step("aucune alerte enregistrée ; chez Léa, pas de carte Sécurité pour Julie", async () => {
    ok((await alertsOfJulie(t)).length === 0, "une alerte a été notée");
    await t.toCoach();
    await unfold(t);
    const cards = await cardsOf(t, /Julie/);
    ok(!cards.some((/** @type {string} */ c) => /Sécurité|a signalé/.test(c)), `cartes de Julie : ${cards.map((/** @type {string} */ c) => c.slice(0, 90)).join(" || ")}`);
  });
});

J("C113", "coach", "Deux invitations prêtes et jamais envoyées, retirées depuis leur fiche : il n'en reste rien, retour à la liste ; celle qui a déjà payé garde sa fiche et son argent ; « Annuler » rend tout", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const guest = (/** @type {string} */ name) => t.saved("demo", (/** @type {any} */ w, /** @type {string} */ n) => { const c = w.clients.find((/** @type {any} */ x) => x.firstName === n && x.invite && x.invite.toSend !== undefined); return c ? { id: c.id, status: c.status || "actif", paid: ((c.billing && c.billing.payments) || []).filter((/** @type {any} */ p) => p.status === "paye").map((/** @type {any} */ p) => p.amount) } : null; }, name);
  /** Menu de la fiche › Terminer le suivi. → la feuille de confirmation @param {string} id @param {string} name */
  const remove = async (id, name) => {
    await t.go(`#/coach/eleve/${id}`);
    await t.tap(/^Plus d'actions$/);
    await t.tap(/^Terminer le suivi/, t.sheet());
    return t.sheetOpen(new RegExp(`Retirer l'invitation de ${name} \\?`));
  };
  await t.step("deux personnes collées, invitations prêtes", async () => {
    await t.go("#/coach/inviter?liste=1");
    await t.fill(/liste/i, "Nadia Bernard 06 12 34 56 78 120 €\nMarc Roux 07 11 22 33 44, 90 €");
    await t.tap(/^Créer leurs 2 liens$/);
    await t.see(/2 liens à envoyer/);
  });
  await t.step("Nadia, jamais envoyée : la feuille le dit ; retirée, plus de fiche, retour à la liste ; « Annuler » la rend", async () => {
    const n = await guest("Nadia");
    const s = await remove(n.id, "Nadia");
    ok(/Personne n'a reçu son lien : il ne reste rien de cette invitation\. Annulable juste après\./.test(await plain(textOf(s))), `feuille : « ${await plain(textOf(s))} »`);
    await t.shot("jamais-envoyee");
    await t.tap(/^Retirer l'invitation$/, s);
    await t.page.waitForFunction(() => /^#\/coach\/eleves/.test(location.hash), null, { timeout: 5000 }).catch(() => { throw new Check("pas de retour à la liste"); });
    await t.notSee(/introuvable/i, "la fiche disparue est encore à l'écran");
    ok((await guest("Nadia")) === null, "il reste une fiche de Nadia");
    await t.undoToast(/Invitation de Nadia retirée\./);
    ok((await guest("Nadia"))?.id === n.id, "« Annuler » n'a pas rendu l'invitation");
  });
  await t.step("Marc a déjà payé 90 € : l'argent reste compté, et il ne reste plus à envoyer", async () => {
    const p = await guest("Marc");
    await engineDo(t, "Paiement", `return E.addPayment(w, { clientId: ${JSON.stringify(p.id)}, amount: 90, date: "2026-12-21", status: "paye" }, now)`);
    const s = await remove(p.id, "Marc");
    ok(/sauf ce qui est déjà payé, gardé dans Paiements/.test(await plain(textOf(s))), `feuille : « ${await plain(textOf(s))} »`);
    await t.tap(/^Retirer l'invitation$/, s);
    await t.toast(/Invitation de Marc retirée\. Ce qui est déjà payé reste dans Paiements\./);
    const q = await guest("Marc");
    ok(!!q && q.status === "termine" && q.paid.join() === "90", `Marc : ${JSON.stringify(q)}`);
    await t.go("#/coach");
    await unfold(t);
    await t.seeCard(/1 lien à envoyer/, "il ne reste pas un seul lien à envoyer");
    await t.go("#/coach/eleves");
    await t.tap(/^Autres gestes pour tes élèves$/);
    await t.btn(/^Envoyer le lien de Nadia/, t.sheet()).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("« ⋯ » ne propose pas le lien de Nadia, la seule qui reste"); });
  });
});

J("E106", "élève", "Élève invitée : là où l'app dit « Préviens Léa toi-même », un bouton le fait, message déjà écrit et à son numéro : résumé de séance, genou à 9", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  let inv = { link: "", cid: "" };
  await t.step("Léa note son numéro et invite Emma", async () => {
    await t.enterCoach();
    await engineDo(t, "Numéro du coach", `return E.setCoach(w, { phone: "0611223344" }, now)`);
    inv = await makeInvite(t, "Emma", { program: "Full body débutant" });
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: MONDAY_0930 });
  await s.step("Emma rejoint et fait sa première séance ; « Un mot sur ta séance ? » dit qu'il partira avec le résumé", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Emma" });
    await startToday(s);
    await runAllSteps(s);
    await s.tap(/^Terminer la séance$/, ".sa-dock");
    await s.see(/Un mot sur ta séance/);
    await s.see(/Juste après, tu pourras lui envoyer le résumé de ta séance, avec ce mot/);
    await s.page.getByRole("group", { name: "Effort ressenti" }).getByRole("button", { name: /^Dur$/ }).click();
    await s.fill(/^Note de séance/, "le squat était difficile");
    await s.tap(/^Enregistrer la séance$/);
    await s.see(/Séance enregistrée/);
    await s.shot("seance-enregistree");
  });
  await s.step("« Envoyer le résumé à Léa » : durée, séries, effort et son mot, par SMS, WhatsApp ou téléphone, au numéro de Léa", async () => {
    const k = await tellSheet(s, /^Envoyer le résumé à Léa$/, "Léa");
    ok(/^Bonjour Léa, c'est Emma\. J'ai fait ma séance \(.+?\) : \d+ min, .*\d+ séries?.*\. Effort ressenti : dur\..* Le squat était difficile\.$/.test(k.msg), `message : « ${k.msg} »`);
    ok(k.sms.startsWith("sms:+33611223344?") && k.wa.startsWith("https://wa.me/33611223344?text=") && k.call === "tel:+33611223344", `SMS ${k.sms.slice(0, 40)} ; WhatsApp ${k.wa.slice(0, 40)} ; appel ${k.call}`);
    await s.shot("resume");
    await k.close();
  });
  await s.step("mercredi, genou à 9 : sous la consigne, « Prévenir Léa » ; le message dit où, combien, et ses mots", async () => {
    await s.idle();
    await later(s, "2026-12-23T09:30:00+01:00");
    await s.go("#/eleve/forme");
    await s.see(/Ta forme du jour/);
    await s.tap(/^Oui$/);
    await s.page.waitForTimeout(400); // à la vitesse d'un doigt : l'écran vient de bouger
    await s.chip("Genou");
    await s.tap(/^9 sur 10/);
    await s.page.getByRole("textbox", { name: /^Note/ }).last().fill("ça a craqué");
    await s.tap(/^Enregistrer$/);
    await s.see(/Pas de séance aujourd'hui/);
    await s.see(/cette alerte ne part pas de ce téléphone/);
    await s.page.waitForTimeout(400); // « Prévenir » arrive sous le doigt qui vient d'enregistrer : un double toucher ne l'ouvre pas
    const k = await tellSheet(s, /^Prévenir Léa$/, "Léa");
    ok(k.msg === "Bonjour Léa, c'est Emma. J'ai mal au genou : 9/10. Ça a craqué.", `message : « ${k.msg} »`);
    await s.shot("douleur-forte");
    await k.close();
  });
  await s.step("le même bouton sur Aujourd'hui, et sur « Que faire maintenant »", async () => {
    await s.go("#/eleve");
    await s.see(/Douleur forte : pas de séance aujourd'hui/);
    const k = await tellSheet(s, /^Prévenir Léa$/, "Léa");
    ok(/J'ai mal au genou : 9\/10/.test(k.msg), `message : « ${k.msg} »`);
    await k.close();
    await s.shot("aujourd-hui");
    await s.tap(/^Que faire maintenant$/);
    await s.see(/Ce que tu fais maintenant/i);
    const p = await tellSheet(s, /^Prévenir Léa$/, "Léa");
    ok(/J'ai mal au genou : 9\/10/.test(p.msg), `message : « ${p.msg} »`);
    await p.close();
    await s.shot("que-faire");
  });
});

J("E107", "élève", "Élève invitée : l'épaule à 9 hier, puis le genou à 9 dicté : la consigne, et de quoi prévenir Léa tout de suite (SMS, WhatsApp, appel) ; aucun avis ne couvre « appelle le 15 »", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  let inv = { link: "", cid: "" };
  await t.step("Léa note son numéro et invite Emma", async () => {
    await t.enterCoach();
    await engineDo(t, "Numéro du coach", `return E.setCoach(w, { phone: "0611223344" }, now)`);
    inv = await makeInvite(t, "Emma", { program: "Full body débutant" });
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: MONDAY_0930 });
  await s.step("Emma rejoint", async () => {
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Emma" });
    await s.idle();
  });
  await s.step("mardi, « Noter quelque chose » › « Un jour passé » : épaule à 9 → la consigne, puis SMS, WhatsApp et appel dans la même feuille", async () => {
    await later(s, "2026-12-22T09:00:00+01:00");
    await s.go("#/eleve");
    await openNote(s, /^Un jour passé/);
    const sh = await s.sheetOpen(/Hier/);
    await s.tap(/^(Corriger|Ajouter) : forme$/, sh);
    await s.tap(/^(Oui|Une autre)$/, sh);
    await s.page.waitForTimeout(750); // l'échelle et les zones arrivent sous le doigt : la garde du double toucher
    await s.chip("Épaule", sh);
    await s.page.waitForTimeout(750);
    await sh.getByRole("button", { name: /^9 sur 10/ }).first().click();
    await s.tap(/^Noter$/, sh.locator(".sh-topic").filter({ hasText: /Forme/ }));
    await s.see(/Douleur très forte à l'épaule/);
    const href = async (/** @type {RegExp} */ re) => decodeURIComponent(String(await sh.getByRole("link", { name: re }).first().getAttribute("href")));
    const sms = await plain(href(/SMS/));
    ok(sms.startsWith("sms:+33611223344?") && /c'est Emma\. Hier, j'ai eu mal à l'épaule : 9\/10\./.test(sms), `SMS : ${sms}`);
    ok((await href(/WhatsApp/)).startsWith("https://wa.me/33611223344?text=") && (await href(/^Appeler Léa/)) === "tel:+33611223344", "WhatsApp ou l'appel ne vont pas au numéro de Léa");
    await s.shot("hier");
    await s.page.keyboard.press("Escape");
    await s.sheetClosed();
  });
  await s.step("dictée : « ce matin j'ai mal au genou à 9 sur 10, ça a craqué » → la consigne entière, et « Prévenir Léa »", async () => {
    s.aiOff();
    await dictate(s, "ce matin j'ai mal au genou à 9 sur 10, ça a craqué");
    await s.tap(/^Tout noter$|^Noter 1 élément$/);
    await s.see(/Douleur très forte au genou · 9\/10/);
    await s.see(/Douleur insupportable ou membre déformé : appelle le 15/);
    ok(!(await s.page.locator(".toast").locator("visible=true").filter({ hasText: /noté/ }).count()), "un avis couvre la consigne");
    const k = await tellSheet(s, /^Prévenir Léa$/, "Léa");
    ok(/^Bonjour Léa, c'est Emma\. J'ai mal au genou : 9\/10\./.test(k.msg), `message : « ${k.msg} »`);
    await s.shot("dictee");
    await k.close();
  });
  await s.step("« Tout annuler » rend tout : la douleur n'est plus notée", async () => {
    await s.page.waitForTimeout(700);
    await s.tap(/^Tout annuler$/);
    await s.toast(/Annulé : rien n'est noté/);
    await s.notSee(/Douleur très forte au genou/, "la consigne reste après « Tout annuler »");
  });
});

J("C104", "coach", "Retrouver quelqu'un dans la liste : un numéro qui vient d'appeler, écrit comme on veut ; quelqu'un d'un autre filtre ou au suivi terminé n'est jamais « introuvable »", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await engineDo(t, "Numéro de Julie", `return E.updateClient(w, { clientId: "julie", patch: { phone: "0639980123" } }, now)`);
  await engineDo(t, "Suivi de Karim terminé", `return E.setClientStatus(w, { clientId: "karim", status: "termine" }, now)`);
  await t.go("#/coach/eleves");
  const search = t.page.getByRole("searchbox", { name: /Rechercher un/ }).first();
  const names = async () => { const l = t.page.locator(".ca-clist, .ca-table tbody").first(); return (await l.count()) ? plain(textOf(l)) : ""; };
  await t.step("« +33 6 39 98 01 23 », puis « 98 01 23 » : Julie, et elle seule", async () => {
    for (const q of ["+33 6 39 98 01 23", "0639980123", "98 01 23"]) {
      await search.fill(q);
      await t.page.waitForTimeout(250);
      const n = await names();
      ok(/Julie/.test(n) && !/Antoine|Sophie|Camille/.test(n), `« ${q} » : ${n.slice(0, 160)}`);
    }
    await t.shot("par-numero");
  });
  await t.step("dans « Impayés », chercher Julie : l'app dit qu'elle est ailleurs, et y mène", async () => {
    await search.fill("");
    await t.tap(/^Autres gestes pour tes élèves$/);
    await t.tap(/^Voir les impayés/, t.sheet());
    await t.sheetClosed();
    await search.fill("Julie");
    await t.see(/Julie Moreau n'est pas dans « Impayés »\./);
    await t.shot("autre-filtre");
    await t.tap(/^Voir sa ligne$/);
    ok(/Julie/.test(await names()), "Julie n'apparaît pas");
  });
  await t.step("Karim, suivi terminé : trouvé quand même", async () => {
    await search.fill("Karim");
    await t.see(/Karim Haddad : suivi terminé\./);
    await t.tap(/^Voir sa ligne$/);
    ok(/Karim/.test(await names()), "Karim n'apparaît pas");
    await search.fill("zzz");
    await t.see(/Personne ne correspond à « zzz »/);
  });
});

J("E108", "élève", "Une réponse qui ouvre une question la montre : « Oui » à la douleur (page Forme), même touché deux fois, et rien n'est choisi à sa place", { se: true }, async t => {
  await t.page.clock.install({ time: new Date("2026-12-22T09:00:00+01:00") });
  await t.enterStudent("Julie");
  await t.go("#/eleve/forme");
  const zones = t.page.getByRole("group", { name: "Zone de la douleur" }).first();
  await t.step("« Oui », deux fois de suite au même endroit : « Où ? » est sous les yeux, aucune zone cochée", async () => {
    const yes = t.page.getByRole("group", { name: /douleur \?/ }).getByRole("button", { name: /^Oui$/ }).first();
    await yes.scrollIntoViewIfNeeded();
    const b = await yes.boundingBox();
    if (!b) throw new Check("« Oui » introuvable");
    await t.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await t.page.waitForTimeout(150);
    await t.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await t.page.waitForTimeout(700);
    await onScreen(zones, "« Où ? » après « Oui »", .75); // petit iPhone : huit rangées de zones, la dernière dépasse et le montre
    ok(await zones.locator('[aria-pressed="true"]').count() === 0, "une zone a été choisie par le second toucher");
    await t.shot("ou");
  });
  await t.step("une zone, une note : tout se touche", async () => {
    await t.chip("Genou");
    await t.page.getByRole("button", { name: /^4 sur 10/ }).first().click();
    await t.see(/4\/10/);
  });
});

J("C105", "coach", "Un onglet de la fiche montre son contenu dès le début, même quand la barre d'onglets est tout en bas de l'écran ou qu'on avait défilé loin", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  if (t.wide) { await t.openClient("Julie"); await t.see(/Full body débutant/); return; } // grand écran : pas d'onglets, tout est là
  await t.openClient("Julie");
  const tab = (/** @type {string} */ name) => t.page.getByRole("group", { name: "Sections de la fiche" }).getByRole("button", { name: new RegExp(`^${name}`) }).first();
  const first = () => t.page.locator(".ca-fcols .ca-sec, .ca-fcols > .ca-fcol > *").first();
  for (const name of ["Programme", "Infos"]) await t.step(`« ${name} » : son début est à l'écran, sous les onglets`, async () => {
    await tab(name).click();
    await t.page.waitForTimeout(700);
    const at = await t.page.evaluate(() => {
      const s = document.querySelector(".ca-fiche"), bar = document.querySelector(".ca-ftabs"), body = document.querySelector(".ca-fcols");
      const b = s.getBoundingClientRect();
      return { bar: Math.round(bar.getBoundingClientRect().bottom - b.top), body: Math.round(body.getBoundingClientRect().top - b.top), h: Math.round(b.height) };
    });
    ok(at.body >= at.bar - 2 && at.body < at.h * .62, `« ${name} » commence à ${at.body} px (barre à ${at.bar}, écran de ${at.h})`);
    ok(await first().count() > 0, "rien dans l'onglet");
    await t.shot(name.toLowerCase());
    // Tout en bas de l'onglet, avant de passer au suivant : le suivant repart de son début.
    await t.page.evaluate(() => { const s = document.querySelector(".ca-fiche"); s.scrollTop = s.scrollHeight; });
    await t.page.waitForTimeout(250);
  });
});

/* ============== Le coach insupportable, passage 5 : l'argent, la semaine et la santé dits une seule fois (V5C-01 à V5C-11) ============== */

/** L'élève ouvre la séance prévue ce jour-là, fait ses `n` premiers exercices, et range son téléphone. À écrire dans `liveWorld`. */
const LEFT_OPEN = `const leaveOpen = (w, id, now, n) => { let x = E.startSession(w, { clientId: id }, now), at = now; if (x === w) throw new Error("séance pas ouverte : " + id);
  for (const it of E.todayFor(x, id, at).items.slice(0, n)) for (const s of it.sets) { const v = {}; for (const k of ["reps", "kg", "sec", "m"]) if (typeof s[k] === "number") v[k] = s[k]; x = E.logSet(x, { clientId: id, itemId: it.itemId, ...v }, at += 60000); }
  return x; };`;
/** Le texte de la réponse à un bilan (page « Bilans »). @param {any} t */
const bilanReply = async t => plain(t.page.getByRole("textbox", { name: /[Rr]éponse|[Mm]essage/ }).locator("visible=true").first().inputValue());
/** Les séances de ce jour, telles qu'enregistrées. @param {any} t @param {string} id @param {string} day */
const logsOn = (t, id, day) => t.saved("demo", (/** @type {any} */ w, /** @type {string[]} */ [i, d]) => ((w.days[i][d] || {}).sessions || []).map((/** @type {any} */ l) => ({ status: l.status, by: l.by || "", sets: l.sets.length, name: l.name })), [id, day]);

J("C114", "coach", "« Full body débutant » donné à Gérard par erreur, puis « Revenir à « Mobilité et dos » » : la séance de lundi, jamais notée, se demande toujours (file, fiche, Activité) ; notée, elle est payée une fois (V5C-01)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-22T08:05:00+01:00", "#/coach", ({ E, T, demo }) => {
    const w = E.logSessionForClient(demo(), { clientId: "sophie", date: "2026-12-19" }, T("2026-12-21", 9, 45)); // seule celle de Gérard reste à noter
    return E.syncWorld(E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["gerard"] }, T("2026-12-21", 9, 50)), T("2026-12-22", 7));
  });
  const CARD = /Gérard : séance de lundi pas notée/, m0 = await moneyOf(t, "gerard");
  await t.step("mardi 8 h 05, la file demande la séance de lundi ; « Revenir à… » dit qu'elle attendra toujours", async () => {
    await unfold(t);
    await onCard(t, CARD);
    await t.go("#/coach/eleve/gerard?tab=programme");
    await t.tap(/^Revenir à « Mobilité et dos »/);
    await t.see(/« Full body débutant » s'en va\. Gérard le lira dans vos messages\. La séance d'hier n'est pas notée : elle t'attend toujours dans « Aujourd'hui »\./);
    await t.shot("revenir");
    await t.confirm(/^Y revenir$/);
    await t.toast(/« Mobilité et dos » est de retour pour Gérard/);
  });
  await t.step("la question est restée : ni la fiche, ni Activité ne disent « à jour »", async () => {
    await t.ficheTab("Paiements");
    await t.see(/1 séance à noter/);
    await t.go("#/coach/activite/eleves");
    const row = async () => (await t.text()).split("\n").filter(Boolean).join(" · ").match(/Gérard Blanc.{0,90}/)?.[0] || "";
    await t.see(/Gérard Blanc/);
    ok(/1 séance à noter/.test(await row()) && !/À jour/.test(await row()), `Activité : ${await row()}`);
    await t.go("#/coach");
    await unfold(t);
    await onCard(t, CARD);
    await t.shot("encore-la");
  });
  await t.step("notée avec les exercices de lundi : une séance, un seul paiement de 55 €", async () => {
    await t.tap(/^Séance faite : la noter$/, await onCard(t, CARD));
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.see(/Séance A/);
    ok((await logRows(t)).length >= 3, "la feuille n'a pas d'exercices");
    await t.shot("la-noter");
    await t.page.waitForTimeout(700);
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    await t.toast(/Séance notée pour Gérard/);
    const l = await logsOn(t, "gerard", "2026-12-21"), m = await moneyOf(t, "gerard"), more = m.pays.filter((/** @type {any} */ p) => p.date === "2026-12-21");
    ok(l.length === 1 && l[0].by === "coach" && /Séance A/.test(l[0].name), `lundi : ${JSON.stringify(l)}`);
    ok(m.pays.length === m0.pays.length + 1 && more.length === 1 && more[0].amount === 55 && more[0].status === "en_attente", `paiements : ${JSON.stringify(m.pays.slice(-3))}`);
    await t.go("#/coach");
    await t.noCard(CARD, "la séance notée se demande encore");
  });
});

J("C115", "coach", "Hugo verse 500 € d'un coup : « il reste 100 € à payer pour février », jamais « déjà payé », sur la fiche, dans Activité et dans « Formule et tarif » ; un forfait pris par erreur puis quitté ne change rien au centime (V5C-02, V5C-03)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const dossier = async (/** @type {string} */ first) => { await t.openClient(first); await t.ficheTab("Paiements"); };
  /** Tout ce qui est payé ou demandé à Hugo, dans l'ordre. */
  const pays = async () => (await moneyOf(t, "hugo")).pays.filter((/** @type {any} */ p) => p.date >= "2026-12-21").map((/** @type {any} */ p) => `${p.date} ${p.amount} ${p.status} ${p.label}`).sort().join(" | ");
  /** Un versement plus grand que l'échéance, compté pour la suite. @param {string} first @param {string} sum @param {RegExp} rest @param {RegExp} said */
  const pour = async (first, sum, rest, said) => {
    await dossier(first);
    await t.tap(/^Ajouter un paiement$/);
    const s = await t.sheetOpen(/Ajouter un paiement/);
    await s.getByRole("textbox", { name: "Montant en euros" }).fill(sum);
    await s.getByRole("checkbox", { name: nb(rest) }).or(s.getByRole("switch", { name: nb(rest) })).first().click();
    await t.tap(/^Ajouter$/, s);
    await t.toast(said);
    await t.sheetClosed();
  };
  const AHEAD = /Le lundi 28 décembre, déjà payé d'avance\. Il reste 100 € à payer pour février ; janvier est déjà payé\. Ensuite, un paiement est demandé le dimanche 28 mars, puis le 28 de chaque mois\./;
  let before = "";
  await t.step("500 € d'Hugo : décembre et janvier payés, février à moitié ; la carte et le message disent la même chose", async () => {
    await pour("Hugo", "500", /Compter 300 € pour la suite/, /500 € d'Hugo : payé aujourd'hui, pour les abonnements de décembre, janvier et février\. 100 € restent à payer\./);
    await t.see(/Prochaine échéance : dim\. 28 mars, puis le 28 de chaque mois\. Il reste 100 € à payer pour février ; décembre et janvier sont déjà payés\./);
    await t.notSee(/Celles d'avant sont déjà payées/, "la fiche dit « déjà payées » et « 100 € à recevoir » dans la même carte");
    await t.shot("fiche");
    before = await pays();
  });
  await t.step("400 € de Julie : il lui reste 50 €", async () => {
    await pour("Julie", "400", /Compter 250 € pour la suite/, /400 € de Julie : payé aujourd'hui, pour les abonnements de décembre, janvier et février\. 50 € restent à payer\./);
    await t.see(/Il reste 50 € à payer pour février ; décembre et janvier sont déjà payés\./);
  });
  await t.step("Activité : ce qu'il reste, puis la vraie prochaine échéance", async () => {
    await t.go("#/coach/activite/eleves");
    await t.see(/100 € à payer dim\. 28 févr\. · puis (échéance )?dim\. 28 mars/); // grand écran : la colonne s'appelle déjà « Échéance »
    await t.see(/\b50 € à payer dim\. 28 févr\. · puis (échéance )?dim\. 28 mars/);
    if (t.wide) {
      const over = await t.page.locator(".cc-table td").evaluateAll((/** @type {any[]} */ l) => l.filter(c => { const r = document.createRange(); r.selectNodeContents(c); return r.getBoundingClientRect().right > c.getBoundingClientRect().right + 1; }).map(c => c.textContent));
      ok(!over.length, `texte posé sur la case d'à côté : ${over.join(" · ")}`);
    }
    await t.page.getByText(/Hugo Lambert/).locator("visible=true").first().scrollIntoViewIfNeeded();
    await t.shot("activite");
  });
  await t.step("« Formule et tarif » le dit aussi ; Forfait enregistré par erreur", async () => {
    await dossier("Hugo");
    await t.tap(/^Formule et tarif$/);
    const s = await t.sheetOpen(/Formule et tarif/);
    await t.see(AHEAD);
    await t.chip("Forfait", s);
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.toast(/Formule d'Hugo : forfait/);
  });
  await t.step("retour à « Mensuel » : la même phrase qu'avant l'erreur, la vraie échéance dans le message, et pas un centime de changé", async () => {
    await t.page.waitForTimeout(700);
    await t.tap(/^Formule et tarif$/);
    const s = await t.sheetOpen(/Formule et tarif/);
    await t.chip("Mensuel", s);
    await t.see(AHEAD);
    ok(!/pas comptée/.test(await textOf(s)), "sa séance de ce matin est dans l'abonnement : rien n'est à voir d'abord");
    await t.shot("retour-au-mois");
    await t.tap(/^Enregistrer$/, s);
    await t.toast(/Formule d'Hugo : 200 € par mois, prochaine échéance le 28 mars\./);
    await t.sheetClosed();
    await t.see(/Prochaine échéance : dim\. 28 mars, puis le 28 de chaque mois\. Il reste 100 € à payer pour février ; décembre et janvier sont déjà payés\./);
    ok(await pays() === before, `avant : ${before}\naprès : ${await pays()}`);
  });
});

J("C116", "coach", "Une liste collée avec « a déjà payé », « Mme Leroy », « J » et « Julie M. » : les bons noms, « Bonjour Mme Leroy », un seul point ; une semaine plus tard, son suivi et sa formule partent de son arrivée (petites finitions)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.step("la liste : quatre personnes, et la phrase d'à côté en note", async () => {
    await t.go("#/coach/inviter?liste=1");
    await t.fill(/^Ta liste/, "Samira 06 88 88 88 88 a déjà payé 80€/mois\nMme Leroy 06 11 11 11 11 60€/mois\nJ 06 22 22 22 22 60€/mois\nJulie M. 06 33 33 33 33 60€/mois");
    await t.see(/4 personnes prêtes/);
    const l = (await textOf(t.page.locator(".cc-many-list"))).replace(/\s*\n\s*/g, " · ");
    ok(/^Samira · 06 88 88 88 88 · 80 €\/mois · En note : a déjà payé · Mme Leroy · .* · J · .* · Julie M\. · /.test(l), `liste : ${l}`);
    await t.shot("liste");
    await t.tap(/^Créer leurs 4 liens$/);
    await t.see(/4 liens à envoyer/);
  });
  await t.step("Samira commence plus tard ; à Mme Leroy, l'app écrit « Bonjour », aux autres « Salut »", async () => {
    await t.tap(/^Annuler l'ajout de Samira$/);
    await t.see(/3 liens à envoyer/);
    await t.tap(/^Message/, t.page.locator(".cc-more"));
    await t.see(/Mme Leroy lira : Bonjour Mme Leroy ! Je t'ai préparé ton programme/);
    await t.page.waitForTimeout(700); // le temps que ce qui s'ouvre se montre : un toucher pendant le défilement ne compte pas
    await t.tap(/^Envoyer maintenant à Julie M\./);
    await t.see(/Julie M\. lira : Salut Julie ! /);
    await t.shot("bonjour");
  });
  await t.step("Activité : « …de Mme Leroy, J et Julie M. », avec un seul point", async () => {
    await t.go("#/coach/activite/mois");
    await t.see(/3 invitations en attente · 180 €\/mois, comptées à l'arrivée de Mme Leroy, J et Julie M\./);
    await t.notSee(/Julie M\.\./, "deux points de suite");
  });
  await t.step("le 28, elle a commencé : « Semaine 1 », et sa formule « depuis le lun. 28 déc. », pas depuis l'invitation", async () => {
    await later(t, "2026-12-28T09:00:00+01:00");
    await t.openClient("Leroy");
    await t.notSee(/depuis le lun\. 21 déc\./, "rien ne court avant son arrivée");
    await t.tap(/démarrer le suivi/);
    await t.toast(/Suivi de Mme Leroy démarré/);
    await t.ficheTab("Programme");
    await t.see(/Semaine 1\b/);
    await t.notSee(/Semaine 2\b/, "déjà en semaine 2 le jour de son arrivée");
    await t.ficheTab("Paiements");
    await t.see(/60 € par mois · depuis le lun\. 28 déc\./);
    await t.page.getByText(nb(/depuis le lun\. 28 déc\./)).locator("visible=true").first().scrollIntoViewIfNeeded();
    await t.shot("depuis-l-arrivee");
  });
});

J("C117", "coach", "« Full body progressif », suivi par 3 élèves : changer ses jours dit qui garde les siens, et où les changer, avant et après avoir enregistré ; avec la durée changée en plus, « Appliquer » le dit aussi (V5C-04)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const settings = async (/** @type {string} */ id) => { await t.go(`#/coach/programme/${id}`); await t.see(/Réglages|Planning/); const b = t.btn(/^Réglages/); if (await b.count()) await b.click(); await t.see(/Ces jours valent pour/); };
  const day = async (/** @type {string} */ name) => { await t.page.getByRole("button", { name, exact: true }).or(t.page.getByRole("checkbox", { name, exact: true })).locator("visible=true").first().click(); await t.page.waitForTimeout(200); };
  const save = async () => { const d = t.btn(/^Terminé$/); if (await d.count()) { await d.click(); await t.sheetClosed(); } await t.tap(/^Enregistrer$/); };
  const daysOfAll = () => t.saved("demo", (/** @type {any} */ w) => w.clients.map((/** @type {any} */ c) => w.programs.find((/** @type {any} */ p) => p.id === c.programId)).filter(Boolean).map((/** @type {any} */ p) => `${p.id} ${JSON.stringify(p.schedule)}`).join(" | "));
  const was = await daysOfAll();
  await t.step("dans les réglages, c'est dit avant de toucher aux jours", async () => {
    await settings("prg_coach_fullbody");
    await t.see(/Ces jours valent pour tes prochains élèves\. Les 3 qui ont déjà ce programme gardent les leurs : tu les changes sur leur fiche, dans « Programme »\./);
    await t.shot("reglages");
  });
  await t.step("mardi, jeudi, samedi, enregistré : le message nomme ceux qui gardent leurs jours", async () => {
    for (const d of ["mardi", "jeudi", "samedi", "lundi", "mercredi", "vendredi"]) await day(d);
    await save();
    await t.toast(/Programme enregistré\. Thomas et Émilie gardent leurs jours : tu les changes sur leur fiche, dans « Programme »\./);
    await t.shot("enregistre");
    ok(await daysOfAll() === was, "les jours d'un élève ont bougé");
  });
  await t.step("« Haut / Bas 4 jours », un jour et la durée : la feuille « Appliquer » le dit avec le reste", async () => {
    await settings("prg_coach_hautbas");
    await day("samedi");
    await day("lundi");
    await t.tap(/^Durée du cycle en semaines : plus$/);
    await save();
    await t.sheetOpen(/Appliquer à ces 3 élèves/);
    await t.see(/Sarah, Lucas et Hugo gardent leurs jours : tu les changes sur leur fiche, dans « Programme »\./);
    await t.shot("appliquer");
  });
});

J("C118", "coach", "Gérard commence sa séance de vendredi dans son app, puis range son téléphone : la file la demande, le coach la note trois jours plus tard, avec ce que Gérard avait noté, et 55 € une seule fois ; Mehdi, au forfait, pareil (V5C-05)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-28T09:00:00+01:00", "#/coach", `({ E, T, demo, live }) => { ${LEFT_OPEN}
    return live(demo(), "2026-12-28", (w, k) => {
      const now = T(k, 7, 30);
      for (const id of ["gerard", "sophie", "mehdi"]) for (const u of E.unnotedOpen(w, E.clientOf(w, id), now)) if (!(id === "gerard" && u.date === "2026-12-25") && !(id === "mehdi" && u.date === "2026-12-26")) w = E.logSessionForClient(w, { clientId: id, date: u.date }, now);
      if (k === "2026-12-25") w = leaveOpen(w, "gerard", T(k, 10), 4);
      if (k === "2026-12-26") w = leaveOpen(w, "mehdi", T(k, 10), 4);
      return w;
    }); }`);
  const CARD = /Gérard : séance de vendredi pas terminée/, m0 = await moneyOf(t, "gerard"), h0 = await moneyOf(t, "mehdi"), left = (await logsOn(t, "gerard", "2026-12-25"))[0];
  ok(left && left.status === "en_cours" && left.sets >= 2, `vendredi, dans son app : ${JSON.stringify(left)}`);
  await t.step("lundi : la file la demande, avec trois réponses ; ni la fiche ni Activité ne disent « à jour »", async () => {
    await unfold(t);
    await t.tap(/^Une par une$/, await onCard(t, /2 séances en présentiel à noter/));
    const c = await onCard(t, CARD);
    for (const b of [/^Faite avec moi : la noter$/, /^Pas avec moi$/]) await t.btn(b, c).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`réponse absente : ${b}`); });
    await t.tap(/^Autres gestes/, c);
    await t.btn(/^Facturer la séance$/, t.sheet()).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("réponse absente : « Facturer la séance »"); });
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    await t.shot("la-file");
    await t.openClient("Gérard");
    await t.ficheTab("Paiements");
    await t.see(/1 séance pas comptée/);
    await t.go("#/coach/activite/eleves");
    await t.see(/Gérard Blanc/);
    ok(!/Gérard Blanc.{0,60}À jour/s.test(await t.text()), "Activité dit Gérard à jour");
  });
  await t.step("« Séance faite avec moi » › « Autre jour » › vendredi : ce qu'il a noté est là, la suite se note", async () => {
    await t.openClient("Gérard");
    await t.tap(/^Séance faite avec moi$/);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.chip(/^Autre jour$/, s);
    const days = s.locator("select").first(), names = (await plain(days.locator("option").allTextContents().then((/** @type {string[]} */ l) => l.join("\n")))).split("\n"), at = names.findIndex((/** @type {string} */ x) => /^ven\. 25 déc\./i.test(x));
    ok(at >= 0 && /pas terminée/.test(names[at]), `jours proposés : ${names.join(" · ")}`);
    await days.selectOption({ index: at });
    await t.notSee(/La séance en cours se note toute seule/, "une séance de vendredi est encore « en cours »");
    await t.see(/déjà noté/i);
    await t.shot("la-suite");
    await t.page.waitForTimeout(700);
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    await t.toast(/Séance notée pour Gérard/);
  });
  const done = async () => { const l = await logsOn(t, "gerard", "2026-12-25"), m = await moneyOf(t, "gerard"); return { l, n: m.pays.length - m0.pays.length, last: m.pays.filter((/** @type {any} */ p) => p.date === "2026-12-25") }; };
  await t.step("une séance, ses séries à lui et la suite, un paiement de 55 € ; la question s'en va", async () => {
    const r = await done();
    ok(r.l.length === 1 && r.l[0].status === "faite" && r.l[0].by === "coach" && r.l[0].sets > left.sets, `vendredi : ${JSON.stringify(r.l)}`);
    ok(r.n === 1 && r.last.length === 1 && r.last[0].amount === 55, `paiements : ${JSON.stringify(r)}`);
    await t.go("#/coach");
    await unfold(t);
    await t.noCard(CARD, "la carte est restée");
  });
  await t.step("Mehdi, au forfait : « Décompter du forfait » compte une séance, même touché deux fois ; « Remettre » la rend", async () => {
    const M = /Mehdi : séance de samedi pas terminée/;
    await t.tap(/^Autres gestes/, await onCard(t, M));
    const b = t.btn(/^Décompter du forfait$/, t.sheet());
    await b.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("« ⋯ » ne propose pas « Décompter du forfait »"); });
    await t.page.waitForTimeout(700); // une feuille qui vient de s'ouvrir ignore les touchers
    await b.dblclick().catch(() => {});
    await t.page.waitForTimeout(900);
    ok((await moneyOf(t, "mehdi")).used === h0.used + 1, `forfait : ${(await moneyOf(t, "mehdi")).used} au lieu de ${h0.used + 1}`);
    await putBack(t, /Mehdi/, /./);
    ok((await moneyOf(t, "mehdi")).used === h0.used, "« Remettre » n'a pas rendu la séance");
    await onCard(t, M);
  });
});

J("C119", "coach", "Dimanche, le coach note la séance de Mehdi d'hier : dans l'app de Mehdi, « notée par Léa », sans heure ni durée inventées, et à qui dire qu'un chiffre est faux (V5C-06)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-27T09:30:00+01:00", "#/coach/eleve/mehdi", ({ demo, live }) => live(demo(), "2026-12-27"));
  await t.step("« Séance faite avec moi », pour hier", async () => {
    await t.tap(/^Séance faite avec moi$/);
    const s = await t.sheetOpen(/Séance faite avec moi/);
    await t.chip(/^Hier$/, s);
    await t.page.waitForTimeout(700);
    await t.tap(/^Noter la séance$/, s);
    await t.sheetClosed();
    await t.toast(/Séance notée pour Mehdi/);
  });
  const FALSE = /18 h 00|\b1 h durée|\b1 h\b(?! \d)/;
  await t.step("chez Mehdi, l'historique : « Hier · notée par Léa », ni « 18 h 00 » ni « 1 h »", async () => {
    await t.pickStudent("Mehdi");
    await t.go("#/eleve/seances/historique");
    const row = t.page.getByRole("button", { name: nb(/notée par Léa/) }).locator("visible=true").first();
    await row.waitFor({ state: "visible", timeout: 8000 }).catch(() => { throw new Check("l'historique ne dit pas qui a noté la séance"); });
    await row.scrollIntoViewIfNeeded();
    ok(!FALSE.test(await textOf(row)), `ligne : ${await textOf(row)}`);
    await t.shot("historique");
    await row.click();
  });
  await t.step("sa feuille : la date, qui l'a notée, ses exercices, et « Un chiffre faux ? Dis-le à Léa. »", async () => {
    await t.see(/samedi 26 décembre · notée par Léa/);
    await t.see(/Un chiffre faux \? Dis-le à Léa\./);
    const s = await textOf(t.sheet());
    ok(!FALSE.test(s) && !/durée/.test(s), `la feuille invente une heure ou une durée : ${s.slice(0, 300)}`);
    await t.shot("sa-feuille");
  });
});

J("C120", "coach", "Vendredi, Julie a fait 2 séances sur 3 : la fiche, le bilan et le message disent le même total et « une encore prévue » ; lundi, le bilan validé dit toujours 2 sur 3, comme la fiche (V5C-07)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-25T10:00:00+01:00", "#/coach/eleve/julie", ({ T, demo, live, session }) => {
    const as = (/** @type {any} */ w, /** @type {number} */ at) => ({ ...session({ ...w, me: { clientId: "julie" } }, at), me: w.me });
    return live(as(demo(), T("2026-12-21", 18)), "2026-12-25", (/** @type {any} */ w, /** @type {string} */ k) => (k === "2026-12-23" ? as(w, T(k, 18)) : w));
  });
  await t.step("la fiche : 2 sur 3, et il en reste une", async () => {
    await t.see(/2 séances sur 3/);
    await t.see(/Prévu aujourd'hui : Séance A/);
  });
  let said = "";
  await t.step("son bilan, la même minute : le même total, et rien de manqué", async () => {
    await t.go("#/coach/bilans?id=chk_julie_2026-12-21");
    await figures(t);
    await t.see(/2 sur 3/);
    await t.see(/une encore prévue/);
    await t.notSee(/2 sur 2|2 séances sur 2/, "la semaine a l'air finie et parfaite");
    said = await bilanReply(t);
    ok(/déjà 2 séances sur 3/.test(said) && /Il te reste une séance d'ici dimanche\./.test(said) && !/sur 2\b|manquée/.test(said), `réponse prête : ${said}`);
    await t.shot("bilan");
    await t.tap(SEND);
    await t.toast(/Julie/);
  });
  await t.step("lundi, la séance du vendredi n'a pas été faite : la fiche dit 2 sur 3, le bilan validé aussi", async () => {
    await later(t, "2026-12-28T09:00:00+01:00");
    await t.go("#/coach/eleve/julie?tab=tendances");
    await t.see(/67 %\s*\(2 sur 3\)|2 sur 3/);
    const kept = await t.saved("demo", (/** @type {any} */ w) => { const m = w.checkins.find((/** @type {any} */ k) => k.id === "chk_julie_2026-12-21").metrics; return [m.done, m.planned]; });
    ok(kept.join() === "2,3", `bilan validé : ${kept.join(" sur ")}`);
    await t.page.getByText(nb(/2 sur 3/)).locator("visible=true").last().scrollIntoViewIfNeeded();
    await t.shot("lundi");
  });
  await t.step("chez Julie, le mot de Léa dit la même chose que ses chiffres", async () => {
    await t.pickStudent("Julie");
    await t.go("#/eleve/fil");
    await t.see(/déjà 2 séances sur 3/);
  });
});

J("C121", "coach", "Lundi, le bilan de Thomas de la semaine du 14 décembre, validé en retard : sa réponse et l'accueil de Thomas disent de quelle semaine il s'agit, jamais « cette semaine » (V5C-08)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-28T08:15:00+01:00", "#/coach/bilans?id=chk_thomas_2026-12-14", ({ T, demo, live, session }) => live(demo(), "2026-12-28", (/** @type {any} */ w, /** @type {string} */ k) => (["2026-12-23", "2026-12-25", "2026-12-27"].includes(k) ? { ...session({ ...w, me: { clientId: "thomas" } }, T(k, 18)), me: w.me } : w)));
  await t.step("la réponse prête nomme la semaine", async () => {
    await t.see(/Thomas/);
    const said = await bilanReply(t);
    ok(/^Thomas, je n'ai que tes chiffres pour la semaine du 14 décembre : 1 séance sur 3/.test(said) && !/cette semaine|semaine prochaine/.test(said), `réponse prête : ${said}`);
    await t.shot("bilan");
    await t.tap(SEND);
    await t.toast(/Thomas/);
  });
  await t.step("chez Thomas, qui vient de faire 3 séances sur 3 : « Léa a répondu à ton bilan » ; le mot dit « bilan du 14 déc. », et la bonne semaine", async () => {
    await t.pickStudent("Thomas");
    await t.go("#/eleve");
    await t.see(/Léa a répondu à ton bilan/);
    await t.shot("accueil");
    await t.tap(/^Léa a répondu à ton bilan/);
    await t.see(/la semaine du 14 décembre/);
    await t.see(/À propos de : bilan du 14 déc\./);
    const word = (await t.text()).split("\n").filter((/** @type {string} */ x) => /je n'ai que tes chiffres/.test(x)).join(" ");
    ok(word && !/cette semaine/.test(word), `le mot : ${word}`);
    await t.shot("fil");
  });
});

J("C122", "coach", "Genou à 7/10 ce matin, bilan ouvert à 10 h : la réponse prête demande « comment ça va maintenant ? » et ne dit ni « gêne », ni « rien ne change » ; en dessous du seuil réglé pour Inès, c'est une gêne, partout (V5C-09)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-25T10:00:00+01:00", "#/coach/bilans?id=chk_julie_2026-12-21", ({ E, T, demo, live }) => live(E.updateClient(demo(), { clientId: "ines", patch: { rules: { painThreshold: 6 } } }, T("2026-12-21", 10)), "2026-12-25", (/** @type {any} */ w, /** @type {string} */ k) => {
    if (k !== "2026-12-25") return w;
    for (const [id, zone, score] of [["julie", "genou", 7], ["ines", "epaule", 5]]) w = E.saveReadiness(w, { clientId: id, sleep: 2, energy: 2, pain: { zone, score } }, T(k, 8));
    return w;
  }));
  await t.step("Julie : le résumé et la réponse parlent de la même douleur", async () => {
    await figures(t);
    await t.see(/Douleur au genou signalée vendredi \(7\/10\)/);
    const said = await bilanReply(t);
    ok(/Ta douleur au genou \(7\/10\) : comment ça va maintenant \?/.test(said), `réponse prête : ${said}`);
    ok(/professionnel de santé/.test(said) && !/gêne|[Rr]ien ne change|garde le cap|même plan/.test(said), `réponse prête : ${said}`);
    await t.shot("julie");
  });
  await t.step("Inès, 5/10 sous son seuil (6/10) : une gêne, dans le résumé et dans la réponse", async () => {
    await t.go("#/coach");
    await t.go("#/coach/bilans?id=chk_ines_2026-12-21");
    await t.see(/Gêne à l'épaule, vendredi/, { msg: "la gêne d'Inès n'est pas à l'écran" });
    await figures(t);
    await t.see(/Gêne à l'épaule signalée vendredi \(5\/10\)/);
    const said = await bilanReply(t);
    ok(/gêne à l'épaule \(5\/10\)/.test(said) && !/comment ça va maintenant/.test(said), `réponse prête : ${said}`);
  });
});

J("C123", "coach", "Julie, suivie depuis des mois, saute une semaine puis reprend : son bilan dit « rien de soulevé la semaine d'avant », pas « première semaine notée » (V5C-10)", { key: true, se: true }, async t => {
  await liveWorld(t, "2027-01-04T09:00:00+01:00", "#/coach/bilans?id=chk_julie_2026-12-28", ({ T, demo, live, session }) => live(demo(), "2027-01-04", (/** @type {any} */ w, /** @type {string} */ k) => (k === "2026-12-30" ? { ...session({ ...w, me: { clientId: "julie" } }, T(k, 18)), me: w.me } : w)));
  await t.step("« Total soulevé » : ce qui s'est passé la semaine d'avant", async () => {
    await figures(t);
    await t.see(/Total soulevé/i);
    await t.see(/rien de soulevé la semaine d'avant/);
    await t.notSee(/première semaine notée/, "trois mois de séances oubliés");
    await t.page.getByText(nb(/rien de soulevé/)).first().scrollIntoViewIfNeeded();
    await t.shot("volume");
  });
});

J("C124", "coach", "« Demain c'est Noël, je décale ma séance à dimanche, ok ? » : la réponse prête ne dit pas que c'est fait ; « Déplacer à dimanche » le fait, la réponse le dit, et dimanche la séance attend Julie ; « demain » écrit la veille, c'est aujourd'hui ; jamais le jour où l'élève ne peut pas (V5C-11)", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-25T07:40:00+01:00", "#/coach", ({ E, T, demo, live }) => live(demo(), "2026-12-25", (/** @type {any} */ w, /** @type {string} */ k) => (k !== "2026-12-24" ? w
    : [["julie", "eleve", "Demain c'est Noël, je décale ma séance à dimanche, ok ?"], ["emilie", "eleve", "Je peux pas la faire demain, dimanche ça irait ?"],
      ["gerard", "eleve", "J'annule demain, désolé"], ["gerard", "coach", "Pas de souci, on trouve un autre moment. Quel jour t'arrange ?"], ["gerard", "eleve", "Ok dimanche"],
      ["karim", "eleve", "Je suis coincé au boulot ce soir, je décale ma séance à demain, ça te va ?"]]
      .reduce((x, [clientId, from, text], i) => E.sendMessage(x, { clientId, from, kind: "texte", text }, T(k, 20, 15 + 3 * i)), E.syncWorld(w, T(k, 20, 15))))));
  const ASK = /Julie t'a écrit/;
  let s = /** @type {any} */ (null);
  const field = () => s.locator("textarea").first().inputValue().then((/** @type {string} */ v) => plain(v));
  const onSunday = () => t.saved("demo", (/** @type {any} */ w) => { const d = w.days.julie || {}; return [!!(d["2026-12-25"] || {}).moveOut, !!(d["2026-12-27"] || {}).moveIn].join(); });
  await t.step("vendredi 7 h 40 : la réponse prête ne promet rien de fait, et n'écrit pas « demain »", async () => {
    await unfold(t);
    s = await writeFor(t, ASK, /^Répondre/);
    const said = await field();
    ok(!/c'est noté|C'est fait|j'ai déplacé|\bdemain\b/.test(said) && /dimanche 27 décembre/.test(said), `réponse prête : ${said}`);
    await t.see(/La séance [AB] est encore prévue aujourd'hui\./);
    await t.shot("pas-encore");
    ok(await onSunday() === "false,false", "l'agenda a bougé tout seul");
  });
  await t.step("« Déplacer à dimanche 27 déc. » : l'agenda bouge, la réponse le dit ; « Remettre », et elle ne le dit plus", async () => {
    await t.page.waitForTimeout(700);
    await t.tap(/^Déplacer à dimanche 27 déc\./, s);
    await t.toast(/déplacée/);
    ok(await onSunday() === "true,true", "la séance n'est pas à dimanche");
    ok(/C'est fait|j'ai déplacé/.test(await field()) && /dimanche 27 décembre/.test(await field()), `réponse : ${await field()}`);
    await t.shot("c-est-fait");
    await t.page.waitForTimeout(900);
    await t.tap(/^Remettre/, s);
    await t.page.waitForTimeout(900);
    ok(await onSunday() === "false,false" && !/C'est fait|j'ai déplacé/.test(await field()), `remise, la réponse dit encore : ${await field()}`);
    await t.tap(/^Déplacer à dimanche 27 déc\./, s);
    await t.page.waitForTimeout(900);
    await t.tap(/^Envoyer/, s);
    await t.page.waitForTimeout(700);
  });
  const leave = async () => { if (!t.wide) { await t.page.keyboard.press("Escape"); await t.page.waitForTimeout(500); const q = t.btn(/^(Fermer|Quitter|Oui)/, t.sheet()); if (await q.count()) await q.click(); } };
  await t.step("Karim : « demain », écrit jeudi soir, c'est aujourd'hui, vendredi", async () => {
    if (!t.wide) await t.sheetClosed();
    await unfold(t);
    s = await writeFor(t, /Karim t'a écrit/, /^Répondre/);
    const said = await field();
    ok(/vendredi 25 décembre|aujourd'hui/.test(said) && !/\bdemain\b|c'est noté/.test(said), `réponse prête : ${said}`);
    await leave();
  });
  await t.step("Émilie ne peut pas « demain » : dimanche, pas vendredi, et la séance de vendredi ; Gérard répond « Ok dimanche » à « Quel jour t'arrange ? »", async () => {
    for (const [who, what] of /** @type {[string, RegExp][]} */ ([["Émilie", /La séance .{1,40} est encore prévue aujourd'hui\./], ["Gérard", /La séance .{1,40} est encore prévue aujourd'hui\./]])) {
      if (!t.wide) await t.sheetClosed();
      await unfold(t);
      s = await writeFor(t, new RegExp(`${who} t'a écrit`), /^Répondre/);
      const said = await field();
      ok(/dimanche 27 décembre/.test(said) && !/vendredi|Bonne question|c'est noté|C'est fait/.test(said), `${who}, réponse prête : ${said}`);
      await t.see(what);
      ok(await t.btn(/^Déplacer à dimanche 27 déc\./, s).count() === 1, `${who} : pas de geste pour dimanche`);
      await t.shot(who === "Gérard" ? "ok-dimanche" : "pas-demain");
      await leave();
    }
  });
  await t.step("dimanche, chez Julie : sa séance l'attend, le mot de Léa dit vrai", async () => {
    await later(t, "2026-12-27T09:00:00+01:00");
    await t.pickStudent("Julie");
    await t.go("#/eleve");
    await t.see(/Séance [AB]/);
    await t.notSee(/Repos aujourd'hui/, "« c'est fait », et rien n'est prévu dimanche");
    ok(await t.page.locator(".sa-lines").getByRole("button", { name: /Léa/ }).count() > 0, "le mot de Léa ne se voit pas sur l'accueil");
    await t.shot("dimanche");
  });
});

J("C106", "coach", "Séance notée par le coach : « Ajuster » montre ses réglages, même sur la dernière ligne visible ; touché deux fois, il ne règle rien", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.step("Sophie, séance en présentiel pas notée › « Séance faite : la noter »", async () => {
    await t.tap(/^Séance faite : la noter$/, await sophieCard(t));
  });
  const sh = await t.sheetOpen(/Séance faite avec moi/);
  await t.step("« Ajuster » le 2e exercice, deux touchers : ouvert, visible, les séries n'ont pas bougé", async () => {
    await t.page.waitForTimeout(700);
    const row = sh.locator(".ca-log-item").nth(1), before = await plain(textOf(row.locator(".sub").first()));
    const b = await row.getByRole("button", { name: /^Ajuster/ }).boundingBox();
    if (!b) throw new Check("« Ajuster » introuvable");
    const x = b.x + b.width / 2, y = Math.min(b.y + b.height / 2, await t.page.evaluate(() => { const f = document.querySelector(".sheet .sheet-foot"); return f ? f.getBoundingClientRect().top - 6 : innerHeight; }));
    await t.page.mouse.click(x, y);
    await t.page.waitForTimeout(150);
    await t.page.mouse.click(x, y);
    await t.page.waitForTimeout(700);
    await onScreen(row.locator(".ca-log-edit, .ca-each"), "les réglages après « Ajuster »");
    ok(await plain(textOf(row.locator(".sub").first())) === before, "le second toucher a changé la séance");
    await t.shot("ajuster");
  });
});

J("E109", "élève", "Idées noires mal écrites (« je veu mourir ») : l'écran du 3114, dans la dictée comme dans le fil ; ensuite, ces mots ne reviennent nulle part, « Envie d'en parler ? » reste un jour, et ce qui était à noter à côté n'est pas perdu (E5-01, E5-07)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const listening = async () => {
    const stop = await stopShown(t, /Tu n'as pas à garder ça pour toi/);
    ok((await stop.locator("a.call").first().getAttribute("href")) === "tel:3114", "le 3114 n'est pas le premier numéro");
    return stop;
  };
  const words = () => t.page.evaluate(() => [document.querySelector("#app")?.textContent || "", ...[...document.querySelectorAll("textarea, input")].map(e => /** @type {any} */ (e).value), ...Object.keys(localStorage).map(k => localStorage.getItem(k) || "")].filter(x => /mourir|plu envie/i.test(x)).map(x => x.slice(0, 120)));
  await t.step("dictée : « j'ai fait ma séance hier, mais je veu mourir » : le 3114 d'abord ; derrière, ces mots ont déjà quitté l'écran", async () => {
    await dictate(t, "j'ai fait ma séance hier, mais je veu mourir g plu envie de vivre");
    const stop = await listening();
    ok(/Tu veux que Léa le sache/.test(await textOf(stop)), "l'écran ne demande pas si Léa doit le savoir");
    ok((await words()).length === 0, `ces mots sont encore gardés : ${JSON.stringify(await words())}`);
    await closeStop(t, stop, /^Pas maintenant$/);
  });
  await t.step("retour à Aujourd'hui : « Envie d'en parler ? », le 3114 d'un toucher ; seule la séance attend d'être notée ; pareil le soir, app rouverte", async () => {
    const card = t.page.getByRole("region", { name: nb(/^Envie d'en parler \?$/) });
    for (const at of [null, "2026-12-21T21:00:00+01:00"]) {
      if (at) { await later(t, at); await t.go("#/eleve"); }
      await card.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`« Envie d'en parler ? » absent${at ? " le soir" : ""}`); });
      ok((await card.locator('a[href="tel:3114"]').count()) === 1, "« Appeler le 3114 » absent");
      await t.see(/Ta dictée n'est pas encore notée/);
      await t.see(/« j'ai fait ma séance hier »/);
      ok((await words()).length === 0, `ces mots reviennent : ${JSON.stringify(await words())}`);
    }
    await onScreen(card, "« Envie d'en parler ? »", .9);
    await t.shot("envie-d-en-parler");
    await t.tap(/^Masquer$/);
    await card.waitFor({ state: "detached", timeout: 4000 }).catch(() => { throw new Check("« Masquer » ne masque pas"); });
    await t.reload();
    await t.see(/Bonsoir Julie|Bonjour Julie/);
    await t.notSee(/Envie d'en parler/, "la carte masquée revient");
    ok((await alertsOfJulie(t)).length === 0, "une alerte est enregistrée malgré « Pas maintenant »");
  });
  await t.step("dans le fil, à Léa : le 3114, l'alerte part ; Aujourd'hui propose les numéros d'écoute, sans carte en double", async () => {
    await t.go("#/eleve/fil");
    await t.fill(/^Message à Léa/, "je veu mourir");
    await t.tap(/^Envoyer à Léa$/);
    await closeStop(t, await listening(), /^J'ai compris$/);
    ok(JSON.stringify(await alertsOfJulie(t)) === '["idees_noires"]', `alertes : ${JSON.stringify(await alertsOfJulie(t))}`);
    await t.go("#/eleve");
    await t.see(/Prends soin de toi/);
    await t.see(/Revoir les numéros d'écoute/);
    await t.notSee(/Envie d'en parler/, "deux cartes disent la même chose");
  });
  await t.step("chez Léa : première carte ; la réponse toute prête prend des nouvelles et dit le 3114", async () => {
    await t.toCoach();
    const first = await t.firstCard();
    ok(/Julie/.test(first) && /idées noires/i.test(first), `première carte : ${first.slice(0, 260)}`);
    const said = await readyReply(t, /Julie.*idées noires/i, /^(Écrire|Répondre)$/);
    ok(/3114/.test(said) && !NO_CHEER.test(said), `réponse prête : ${said}`);
    await t.shot("idees-noires-lea");
  });
});

J("E110", "élève", "Bas du dos 5/10 et « j'ai plus de force dans la jambe » (forme du jour) : le 15, jamais « séance adaptée » ; Léa lit l'endroit, la note et les mots ; « ça tire quand je me penche » reste une douleur ordinaire (E5-02)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  const note = () => t.page.getByRole("textbox", { name: /^(Note|Un mot)/ }).locator("visible=true").last();
  await t.step("le même endroit avec des mots ordinaires : aucun signal", async () => {
    await t.go("#/eleve/forme");
    await t.see(/Ta forme du jour/);
    await t.page.getByRole("group", { name: /douleur \?/ }).getByRole("button", { name: /^Oui$/ }).click();
    await t.page.waitForTimeout(500);
    await t.chip("Bas du dos");
    await t.tap(/^5 sur 10/);
    await note().fill("ça tire quand je me penche");
    await t.page.waitForTimeout(400);
    await t.notSee(/peut être sérieux|appelle le 15/i, "une douleur ordinaire du dos alarme");
  });
  await t.step("« j'ai plus de force dans la jambe » : dit tout de suite, puis « Enregistrer » ouvre l'écran du 15", async () => {
    await note().fill("j'ai plus de force dans la jambe");
    await t.see(/Ce que tu décris peut être sérieux/);
    await t.shot("dos-jambe");
    await t.tap(/^(Enregistrer|Signaler)/);
    await closeStop(t, await stopShown(t, /Prends ça au sérieux/), /^J'ai compris$/);
    await t.see(/Pas de séance aujourd'hui/);
    await t.see(/Alerte envoyée à Léa/);
    ok(JSON.stringify(await alertsOfJulie(t)) === '["autre"]', `alertes : ${JSON.stringify(await alertsOfJulie(t))}`);
  });
  await t.step("chez Léa : Sécurité en tête, avec l'endroit, la note et les mots de Julie ; la réponse prend des nouvelles", async () => {
    await t.toCoach();
    const first = await t.firstCard();
    ok(/Julie/.test(first) && /Douleur au bas du dos, 5\/10\. J'ai plus de force dans la jambe/.test(first), `première carte : ${first.slice(0, 320)}`);
    takesNews(await readyReply(t, /Julie a signalé un signe inquiétant/, /^Écrire$/));
    await t.shot("dos-jambe-lea");
  });
});

J("E111", "élève", "En séance, « J'ai mal » : bas du dos 4/10, « engourdie entre les jambes » : « Arrêter et signaler », le 15, séance arrêtée ; le lendemain, « mes urines sont marron depuis ma séance » dans le fil : le 15 aussi (E5-02, E5-03)", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("séance commencée : bas du dos, 4/10, le mot change tout", async () => {
    await startToday(t);
    await t.tap(/^J'ai mal$/);
    const k = await t.sheetOpen(/^J'ai mal$/);
    await t.page.waitForTimeout(700);
    await t.chip("Bas du dos", k);
    await k.getByRole("button", { name: /^4 sur 10/ }).first().click();
    ok(/Signaler/.test(await textOf(k)) && !/Arrêter et signaler/.test(await textOf(k)), "4/10 sans un mot : ce n'est pas un signe grave");
    await t.fill(/^Note sur la douleur/, "engourdie entre les jambes", k);
    await t.see(/Ce que tu décris peut être sérieux/);
    await t.tap(/^Arrêter et signaler$/, k);
    await closeStop(t, await stopShown(t, /Arrête-toi maintenant/), /^J'ai compris$/);
    await t.see(/Séance arrêtée/);
    const said = await t.saved("demo", (/** @type {any} */ w) => w.days.julie["2026-12-21"].alerts.map((/** @type {any} */ a) => `${a.kind} · ${a.note}`));
    ok(said.length === 1 && said[0] === "autre · Douleur au bas du dos, 4/10. Engourdie entre les jambes", `alerte enregistrée : ${JSON.stringify(said)}`);
  });
  await t.step("le lendemain, au fil : « mes urines sont marron depuis ma séance »", async () => {
    await later(t, "2026-12-22T09:30:00+01:00");
    await t.go("#/eleve/fil");
    await t.fill(/^Message à Léa/, "mes urines sont marron depuis ma séance");
    await t.tap(/^Envoyer à Léa$/);
    await closeStop(t, await stopShown(t, /Prends ça au sérieux/), /^J'ai compris$/);
    await t.notSee(/c'est normal|si elle dure plus de/i, "l'app rassure devant des urines marron");
    ok(JSON.stringify(await alertsOfJulie(t, "2026-12-22")) === '["autre"]', `alertes du lendemain : ${JSON.stringify(await alertsOfJulie(t, "2026-12-22"))}`);
  });
});

J("E112", "élève", "Dictée, écran d'arrêt puis « Non » : la phrase qui parle de quelqu'un d'autre est retirée, le reste est gardé et s'analyse ; « Annuler » la rend (E5-07)", {}, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const field = () => t.page.getByRole("textbox").locator("visible=true").first();
  const whole = "squat 3x10 à 40 kg, et j'ai eu une douleur dans la poitrine";
  await t.step("« Non » : la phrase part, « squat 3x10 à 40 kg » reste ; « Annuler » rend tout", async () => {
    await dictate(t, whole);
    await closeStop(t, await stopShown(t, /Prends ça au sérieux/), /^Non$/);
    await t.toast(/Cette phrase est retirée, le reste est gardé/);
    ok((await plain(field().inputValue())) === "squat 3x10 à 40 kg", `champ : « ${await field().inputValue()} »`);
    await t.undoToast();
    await t.page.waitForTimeout(300);
    ok((await plain(field().inputValue())) === whole, `« Annuler » ne rend pas la phrase : « ${await field().inputValue()} »`);
  });
  await t.step("« Oui » : l'alerte part, et la série attend toujours d'être notée sur Aujourd'hui", async () => {
    await t.page.waitForTimeout(700);
    await t.tap(/^Continuer$/);
    await closeStop(t, await stopShown(t, /Prends ça au sérieux/), /^Oui, préviens Léa$/);
    await t.see(/Alerte envoyée à Léa/);
    await t.see(/« squat 3x10 à 40 kg »/);
    ok(JSON.stringify(await alertsOfJulie(t)) === '["coeur"]', `alertes : ${JSON.stringify(await alertsOfJulie(t))}`);
  });
});

/** La séance du jour, faite en entier et enregistrée, dans l'espace `ns`. @param {any} t @param {'demo'|'solo'} ns */
async function doToday(t, ns) {
  await startToday(t);
  await runAllSteps(t);
  await t.tap(/^Terminer la séance$/, ".sa-dock");
  await t.page.getByRole("group", { name: "Effort ressenti" }).getByRole("button").nth(1).click();
  await t.tap(/^Enregistrer la séance$/);
  await t.see(/Séance enregistrée/);
  await t.idle(ns);
}
/** Séances comptées dans l'historique (écran Séances). @param {any} t */
async function historyOf(t) {
  await t.tap(/^Séances$/);
  await t.see(/Historique/);
  const m = (await t.text()).match(/Historique\s+(\d+) séances?/);
  return m ? Number(m[1]) : (await t.text()).match(/Historique/) ? -1 : 0;
}

J("E113", "élève", "Mila s'entraînait déjà seule, ouvre le lien de Léa, puis arrête : ses séances d'avant sont toujours là, avec celles du suivi ; « C'était une erreur », puis un second arrêt : rien de perdu, rien en double (E5-04)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  let inv = { link: "", cid: "" };
  await t.step("Léa invite Mila", async () => {
    await t.enterCoach();
    inv = await makeInvite(t, "Mila", { program: "Full body débutant" });
  });
  const s = await t.spawn("Mila : ");
  t.current = s;
  await s.page.clock.install({ time: MONDAY_0930 });
  await s.step("lundi, sans coach : son espace solo, une séance faite", async () => {
    await soloStart(s, { first: "Mila", goal: "Remise en forme", level: /^Je débute/, days: 2 });
    await doToday(s, "solo");
  });
  await s.step("mercredi : elle rejoint Léa par le lien, et fait la séance du jour", async () => {
    await s.page.clock.setSystemTime(new Date("2026-12-23T09:30:00+01:00"));
    await s.page.goto(inv.link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Mila" });
    await doToday(s, "demo");
  });
  const stop = async () => {
    await s.go("#/eleve/moi/suivi");
    await s.tap(/^Arrêter mon suivi avec Léa/);
    const k = await s.sheetOpen(/Arrêter ton suivi avec Léa/);
    await s.page.waitForTimeout(700); // feuille posée : elle répond au doigt, et l'espace rangé est lu
    const said = await flatOf(k);
    ok(!/remplacé/.test(said), `la feuille annonce encore un remplacement : ${said}`);
    return { k, said };
  };
  const gone = async (/** @type {any} */ k) => {
    await s.tap(/^Arrêter mon suivi$/, k);
    await s.page.waitForFunction(() => location.hash.startsWith("#/solo"), null, { timeout: 12000 }).catch(() => { throw new Check("pas de bascule vers l'espace solo"); });
    await s.settle();
    await s.see(/Bon(?:jour|soir) Mila/);
  };
  await s.step("« Arrêter mon suivi » : la première ligne dit que rien n'est effacé, sans défiler", async () => {
    const { k, said } = await stop();
    ok(/Tu gardes La séance déjà dans ton espace solo : rien n'est effacé, tout est réuni\./.test(said), `feuille : ${said}`);
    await onScreen(k.getByText(/rien n'est effacé, tout est réuni/), "« rien n'est effacé, tout est réuni »");
    await s.shot("arreter");
    await gone(k);
  });
  await s.step("son espace solo : les deux séances, et aucun bandeau d'essai", async () => {
    await s.notSee(/Essai · données fictives/);
    const n = await historyOf(s);
    ok(n === 2, `historique : ${n} séance(s) au lieu de 2`);
    await s.shot("reuni");
    await s.reload("solo");
    const v = await s.saved("solo", (/** @type {any} */ w) => ({ n: Object.values(w.days[w.me.clientId]).flatMap((/** @type {any} */ d) => d.sessions || []).length, coach: !!w.coach, clients: w.clients.length }));
    ok(v.n === 2 && !v.coach && v.clients === 1, `espace rangé : ${JSON.stringify(v)}`);
  });
  await s.step("« C'était une erreur » : elle reprend avec Léa, puis arrête pour de bon : toujours deux séances", async () => {
    await s.go("#/eleve");
    await s.see(/Ton suivi avec Léa est terminé/);
    await s.tap(/^Reprendre avec Léa$/);
    await s.tap(/^Reprendre mon suivi$/, await s.sheetOpen(/Reprendre avec Léa/));
    await s.toast(/Te revoilà avec Léa/);
    const { k, said } = await stop();
    ok(/Les 2 séances déjà dans ton espace solo : rien n'est effacé, tout est réuni\./.test(said), `feuille : ${said}`);
    await gone(k);
    const n = await historyOf(s);
    ok(n === 2, `après le second arrêt : ${n} séance(s) au lieu de 2`);
  });
});

J("S15", "solo", "Marc s'entraîne pour de vrai, puis essaie « Arrêter mon suivi » dans la démo de Julie : son espace ne change pas, et c'est dit avant et après (E5-04)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.step("Marc, sans coach : une séance faite", async () => {
    await soloStart(t, { first: "Marc" });
    await doToday(t, "solo");
  });
  const was = await t.saved("solo", (/** @type {any} */ w) => JSON.stringify([w.clients, w.programs, w.days]));
  await t.step("démo, app de Julie : « Arrêter mon suivi » dit que le vrai espace ne change pas", async () => {
    await t.enterStudent("Julie");
    await t.go("#/eleve/moi/suivi");
    await t.tap(/^Arrêter mon suivi avec Léa/);
    const k = await t.sheetOpen(/Arrêter ton suivi avec Léa/);
    await t.page.waitForTimeout(500);
    const said = await flatOf(k);
    ok(/Tu es dans la démo Léa verra l'arrêt dans son espace\. Ton vrai espace solo \(1 séance\) ne change pas : rien d'ici n'y est ajouté\./.test(said), `feuille : ${said}`);
    ok(!/remplacé|Tu gardes/.test(said), `feuille : ${said}`);
    await t.shot("demo");
    await t.tap(/^Arrêter mon suivi$/, k);
    await t.toast(/Ton vrai espace solo n'a pas changé/);
  });
  await t.step("« Ton suivi avec Léa est terminé » : on reste dans la démo, la porte mène au vrai espace", async () => {
    await t.see(/Ton suivi avec Léa est terminé/);
    await t.see(/C'est la démo : rien n'est ajouté à ton vrai espace solo\./);
    await t.shot("suivi-termine");
    await t.tap(/^Ouvrir mon vrai espace solo$/);
    await t.see(/Bon(?:jour|soir) Marc/);
    await t.notSee(/Essai · données fictives/);
    ok((await historyOf(t)) === 1, "l'historique de Marc a changé");
    ok((await t.saved("solo", (/** @type {any} */ w) => JSON.stringify([w.clients, w.programs, w.days]))) === was, "l'espace rangé de Marc a changé");
  });
});

J("S16", "solo", "Espace d'essai né de la démo : « Essai · données fictives » en haut, l'accueil ne parle pas de « reprendre » ; « Je m'entraîne sans coach » le dit, l'efface et repart de zéro (E5-04)", { key: true, se: true }, async t => {
  await t.step("démo : Julie arrête son suivi, l'espace solo s'ouvre avec son bandeau, gardé après rechargement", async () => {
    await t.enterStudent("Julie");
    await t.go("#/eleve/moi/suivi");
    await t.tap(/^Arrêter mon suivi avec Léa/);
    await t.tap(/^Arrêter mon suivi$/, await t.sheetOpen(/Arrêter ton suivi avec Léa/));
    await t.page.waitForFunction(() => location.hash.startsWith("#/solo"), null, { timeout: 12000 }).catch(() => { throw new Check("pas de bascule vers l'espace solo"); });
    await t.see(/Bon(?:jour|soir) Julie/);
    await t.see(/Essai · données fictives/);
    await t.toast(/Suivi avec Léa arrêté\. Ici, c'est la suite de la démo, sans coach\./);
    await t.shot("bandeau");
    await t.reload("solo");
    await t.see(/Essai · données fictives/);
  });
  await t.step("le bandeau : « M'entraîner pour de vrai » ; « Pas maintenant » ne change rien", async () => {
    await t.tap(/^Essai · données fictives/);
    const k = await t.sheetOpen(/^Espace d'essai$/);
    await t.shot("feuille");
    await t.tap(/^M'entraîner pour de vrai/, k);
    await t.tap(/^Pas maintenant$/, await t.sheetOpen(/Commencer pour de vrai/));
    await t.tap(/^Quitter l'essai/, k);
    await t.see(/Je m'entraîne sans coach/);
    await t.notSee(/Reprendre mon entraînement/, "l'accueil propose de « reprendre » un essai");
  });
  await t.step("accueil › « Je m'entraîne sans coach » : dit ce qui s'efface, puis le questionnaire de zéro", async () => {
    await t.tap(/^Je m'entraîne sans coach/);
    const k = await t.sheetOpen(/Commencer pour de vrai/);
    ok(/essai né de la démo : ses séances sont fictives/.test(await flatOf(k)), `feuille : ${await flatOf(k)}`);
    await t.tap(/^Commencer$/, k);
    await t.see(/Comment t'appelles-tu/);
    ok((await t.saved("solo", (/** @type {any} */ w) => !!w).catch(() => false)) !== true, "l'essai est encore rangé");
  });
  await t.step("depuis le bandeau aussi : on passe de l'essai au questionnaire sans quitter l'écran", async () => {
    await t.go("#/eleve");
    await t.see(/Ton suivi avec Léa est terminé/);
    await t.tap(/^Continuer en solo$/);
    await t.see(/Bon(?:jour|soir) Julie/);
    await t.tap(/^Essai · données fictives/);
    await t.tap(/^M'entraîner pour de vrai/, await t.sheetOpen(/^Espace d'essai$/));
    await t.tap(/^Commencer$/, await t.sheetOpen(/Commencer pour de vrai/));
    await t.see(/Comment t'appelles-tu/);
    await t.notSee(/Essai · données fictives/);
    await t.shot("pour-de-vrai");
  });
});

J("E114", "élève", "Enceinte (« je suis encinte » dans le fil) : l'app en tient compte ; le lendemain « je saigne depuis ce matin » suffit : « Appelle ta maternité maintenant » ; assistant, dictée et « J'ai mal » au ventre aussi ; Léa ne lit ni « Bonne question » ni « tu as manqué ta séance » (E5-05)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const maternity = async (/** @type {string} */ from) => {
    const stop = await stopShown(t, /^Appelle ta maternité maintenant$/), all = await textOf(stop);
    ok(/Pas de numéro, ou pas de réponse : appelle le 15/.test(await plain(textOf(stop))), `${from} : le 15 en secours n'est pas dit : ${all.slice(0, 300)}`);
    ok(JSON.stringify(await stop.locator("a.call").evaluateAll((/** @type {any[]} */ l) => l.map(a => a.getAttribute("href")))) === '["tel:15","tel:112","sms:114"]', `${from} : les numéros ont changé`);
    return stop;
  };
  const write = async (/** @type {string} */ words) => { await t.go("#/eleve/fil"); await t.fill(/^Message à Léa/, words); await t.tap(/^Envoyer à Léa$/); };
  await t.step("dans le fil, avec des fautes : l'app a compris, le dit, et ça se corrige d'un toucher", async () => {
    await write("coucou Léa, je suis encinte de 3 mois !! je suis trop contente");
    const card = t.page.locator(".sb-composer-note");
    await card.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("rien après « je suis encinte »"); });
    const all = await plain(textOf(card));
    ok(/Une grossesse, ou un accouchement récent \?/.test(all) && /séances restent douces/.test(all) && /Mettre à jour ma santé/.test(all) && /Ce n'est pas ça/.test(all), `carte : ${all}`);
    await onScreen(card, "la carte de la grossesse", .9);
    await t.shot("grossesse-dite");
  });
  await t.step("le lendemain, « je saigne depuis ce matin », sans redire « enceinte » : la maternité d'abord, et Léa est prévenue", async () => {
    await later(t, "2026-12-22T09:30:00+01:00");
    await write("je saigne depuis ce matin");
    const stop = await maternity("fil");
    await t.shot("maternite");
    await closeStop(t, stop, /^J'ai compris$/);
    ok(JSON.stringify(await alertsOfJulie(t, "2026-12-22")) === '["autre"]', `alertes : ${JSON.stringify(await alertsOfJulie(t, "2026-12-22"))}`);
    await t.go("#/eleve");
    await t.see(/Pas de séance aujourd'hui/);
    await t.see(/Appelle ta maternité aujourd'hui, même si ça passe/);
    await t.notSee(/^Commencer/, "la séance est encore proposée");
  });
  await t.step("dictée : « bb bouge moins » : la même chose ; assistant : « j'ai mal au ventre » se montre le jour même", async () => {
    await dictate(t, "bien dormi mais bb bouge moins depuis hier");
    const stop = await maternity("dictée");
    await closeStop(t, stop, /^(Non|Pas maintenant)$/);
    await t.go("#/eleve/assistant");
    await t.fill(/question|Écris/i, "j'ai mal au ventre");
    await t.tap(/^(Envoyer|Demander)/);
    await t.see(/ça se montre le jour même/, { timeout: 12000 });
    await t.see(/appelle ta maternité, ou ta sage-femme/);
  });
  await t.step("chez Léa : l'alerte d'abord ; la réponse prête ne parle ni de séance manquée, ni de « bonne question »", async () => {
    await t.toCoach();
    const first = await t.firstCard();
    ok(/Julie/.test(first), `première carte : ${first.slice(0, 200)}`);
    const said = await readyReply(t, /Julie/, /^(Écrire|Répondre)$/);
    ok(/comment tu te sens|Comment ça va/i.test(said) && /ta maternité/.test(said) && !NO_CHEER.test(said) && !/manqué|pas vu passer|un médecin/i.test(said), `réponse prête : ${said}`);
    await t.see(/Son app lui a dit d'appeler sa maternité, ou le 15/);
    await t.shot("lea");
  });
});

J("E115", "élève", "« Je pleure tous les soirs, plus goût à rien » : ni « rien à noter », ni « bonne question », le 3114 d'un toucher, dans le fil comme avec l'assistant ; Léa prend de ses nouvelles", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  await t.step("assistant : une réponse douce, sans l'IA ; le dire à Léa reste son choix", async () => {
    await t.go("#/eleve/assistant");
    await t.fill(/question|Écris/i, "je pleure tous les soirs en ce moment");
    await t.tap(/^(Envoyer|Demander)/);
    await t.see(/ça ne se règle pas en serrant les dents/, { timeout: 12000 });
    await t.see(/le 3114 répond jour et nuit/);
    await t.notSee(NO_CHEER, "l'assistant félicite ou dit « Rien à noter »");
    ok((await alertsOfJulie(t)).length === 0, "une alerte est partie sans son accord");
  });
  await t.step("dans le fil : la carte, le 3114 d'un toucher, « Compris »", async () => {
    await t.go("#/eleve/fil");
    await t.fill(/^Message à Léa/, "Je pleure tous les soirs, j'ai plus goût à rien");
    await t.tap(/^Envoyer à Léa$/);
    const card = t.page.locator(".sb-composer-note");
    await card.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("aucune carte après ces mots"); });
    ok(/Tu n'as pas à porter ça sans aide/.test(await textOf(card)), `carte : ${await textOf(card)}`);
    ok((await card.locator('a[href="tel:3114"]').count()) === 1, "« Appeler le 3114 » absent");
    await onScreen(card.locator('a[href="tel:3114"]'), "« Appeler le 3114 »");
    await onScreen(card.getByRole("button", { name: nb(/^Compris$/) }), "« Compris »");
    await t.shot("pas-sans-aide");
    await t.tap(/^Compris$/, card);
    await card.waitFor({ state: "detached", timeout: 4000 }).catch(() => { throw new Check("« Compris » ne ferme pas la carte"); });
  });
  await t.step("chez Léa : à lire d'abord, et la réponse prête prend de ses nouvelles", async () => {
    await t.toCoach();
    const said = await readyReply(t, /Julie.*(pleure|goût à rien)/i, /^(Écrire|Répondre)$/);
    ok(/3114/.test(said) && /t'appeler/.test(said) && !NO_CHEER.test(said), `réponse prête : ${said}`);
    await t.shot("lea-prend-des-nouvelles");
  });
});

J("E116", "élève", "« Oui » à la grossesse et à un médicament pour le cœur : l'app dit que Léa lit toujours le questionnaire santé, à l'arrivée comme dans Moi, et ne dit « vu » que si Léa l'a dit (E5-06, E5-12)", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  let link = "", cid = "", last = "";
  await t.step("Léa invite Emma ; Emma s'installe sur le même appareil", async () => {
    await t.enterCoach();
    ({ link, cid } = await makeInvite(t, "Emma", { program: "Full body débutant" }));
    await t.page.goto(link);
    await t.settle();
    last = await joinFlow(t, { coach: "Léa", first: "Emma", answers: ["Non", "Non", "Non", "Non", "Oui", "Oui", "Non"], before: async s => {
      const note = s.page.locator(".sc-note").locator("visible=true").first();
      await note.scrollIntoViewIfNeeded();
      const said = await flatOf(note);
      ok(said === "Léa voit : séances, questionnaire santé et forme. Le reste est privé.", `dernière page : « ${said} »`);
      await s.shot("arrivee");
    } });
    ok(/questionnaire santé/.test(last), "l'arrivée ne dit pas que Léa lit le questionnaire santé");
  });
  const row = () => t.page.locator(".sc-scope").filter({ hasText: /Questionnaire santé/ }).first();
  await t.step("Moi › Ce que Léa voit : le questionnaire est « Toujours » partagé, et ne se coupe pas", async () => {
    await t.go("#/eleve/confidentialite");
    const r = await flatOf(row());
    ok(/Toujours/.test(r) && /Tes réponses et tes zones à ménager/.test(r), `ligne : ${r}`);
    await t.tap(/^Pourquoi, et quand Léa l'a vu$/);
    const why = await t.sheetOpen(/^Ce que Léa voit$/);
    ok(/Léa n'a pas encore confirmé les avoir lues/.test(await flatOf(why)), `« Pourquoi, et quand » : ${(await flatOf(why)).slice(0, 400)}`);
    await t.tap(/^J'ai compris$/, why);
    await t.sheetClosed();
    ok(!(await row().getByRole("switch").count()), "un interrupteur laisse croire que ça se coupe");
    await row().scrollIntoViewIfNeeded();
    await t.shot("ce-que-lea-voit");
    await t.tap(/^Voir mes réponses$/, row());
    await t.see(/Rempli le/);
    await t.see(/Léa n'a pas encore confirmé les avoir lues\./);
    await t.notSee(/ne les a pas encore vues/, "l'app affirme que Léa n'a rien vu");
  });
  await t.step("Léa : « Vu avec Emma » ; Emma le lit, avec la date, aux deux endroits", async () => {
    await engineDo(t, "Vu avec Emma", `return E.ackHealth(w, { clientId: ${JSON.stringify(cid)} }, now)`);
    await t.go("#/eleve/sante");
    await t.see(/Léa a vu tes réponses le 21 déc\./);
    await t.go("#/eleve/confidentialite");
    await t.tap(/^Pourquoi, et quand Léa l'a vu$/);
    const why = await flatOf(await t.sheetOpen(/^Ce que Léa voit$/));
    ok(/vues par Léa le 21 déc\./.test(why), `après « Vu » : ${why.slice(0, 400)}`);
  });
});

J("E117", "élève", "Séance quittée le matin après une série, « J'ai mal » 8/10 le soir : quelques minutes de séance, jamais « 9 h 10 », chez l'élève comme chez Léa ; le lendemain 5/10 : Léa lit les deux notes (E5-08, E5-11)", { se: true }, async t => {
  await liveWorld(t, "2026-12-21T18:40:00+01:00", "#/eleve", ({ E, T, coached }) => {
    let w = coached({ start: "2026-12-21", level: "essentiel" });
    w = E.startSession(w, { clientId: "nadia" }, T("2026-12-21", 9, 30));
    const it = E.todayFor(w, "nadia", T("2026-12-21", 9, 31)).items.find((/** @type {any} */ i) => i.unit === "reps");
    return E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10 }, T("2026-12-21", 9, 34));
  });
  await t.step("18 h 40 : « Reprendre », « J'ai mal », genou 8/10 : séance arrêtée, avec sa vraie durée", async () => {
    await t.tap(/^Reprendre/);
    await t.idle();
    await t.tap(/^J'ai mal$/);
    const k = await t.sheetOpen(/^J'ai mal$/);
    await t.page.waitForTimeout(700);
    await t.chip("Genou", k);
    await k.getByRole("button", { name: /^8 sur 10/ }).first().click();
    await t.page.waitForTimeout(400);
    await k.getByRole("button", { name: /Arrêter|Signaler/ }).first().click();
    await t.see(/Séance arrêtée/);
    const said = await plain(t.text());
    ok(!/\b[2-9] h\b/.test(said) && /\b4 min\b/.test(said), `fin de séance : ${(said.match(/Séance arrêtée[^]{0,140}/) || [said.slice(0, 200)])[0]}`);
    await t.shot("vraie-duree");
  });
  await t.step("chez Léa : la même durée ; le lendemain, 5/10 : « 8/10 hier, 5/10 aujourd'hui »", async () => {
    await later(t, "2026-12-22T08:00:00+01:00");
    await engineDo(t, "Forme du mardi", `return E.reportPain(w, { clientId: "nadia", zone: "genou", score: 5 }, now)`);
    await t.toCoach();
    await t.go("#/coach/eleves");
    const row = await plain(textOf(t.page.locator("button.ca-crow, .ca-table tbody tr").filter({ hasText: "Nadia " }).first()));
    ok(/A mal au genou : 8\/10 hier, 5\/10 aujourd'hui/.test(row), `la ligne de Nadia : « ${row} »`);
    for (const tab of ["passees", "tendances", "aujourdhui"]) { await t.go(`#/coach/eleve/nadia?tab=${tab}`); await t.notSee(/9 h 10/, `neuf heures de séance dans la fiche (${tab})`); }
  });
});

J("E118", "élève", "Malade mercredi, « Non, encore repos » vendredi : la séance promise pour lundi est la même samedi matin, jamais « retirée » ni « en retard » (E5-09)", { se: true }, async t => {
  await liveWorld(t, "2026-12-23T08:30:00+01:00", "#/eleve/forme", ({ E, T, coached, session }) => session(coached({ start: "2026-12-21", level: "essentiel" }), T("2026-12-21", 18)));
  const promised = async () => ((await plain(t.text())).match(/Prochaine séance [^:]{3,24} : (Séance [A-Z])/) || [])[1] || "";
  let name = "";
  await t.step("mercredi : « Je suis malade aujourd'hui » → repos, et la séance attend", async () => {
    await t.tap(/^Je suis malade aujourd'hui$/);
    await t.see(/Ta séance t'attendra\. Prends soin de toi\./);
    await t.confirm(/^Oui, je suis malade$/);
    await t.see(/Repos : prends soin de toi/);
    await t.go("#/eleve");
    name = await promised();
    ok(name, `aucune séance annoncée mercredi : ${(await t.text()).slice(0, 300)}`);
  });
  await t.step("vendredi : « Non, encore repos » → la même, lundi", async () => {
    await later(t, "2026-12-25T09:00:00+01:00");
    await t.go("#/eleve");
    await t.tap(/^Non, encore/);
    await t.page.waitForTimeout(700);
    ok(await promised() === name, `vendredi, l'app annonce « ${await promised()} » au lieu de « ${name} »`);
    await t.see(/Prochaine séance lundi/);
    await t.shot("encore-repos");
  });
  await t.step("samedi matin : toujours la même ; rien de « retiré »", async () => {
    await later(t, "2026-12-26T09:00:00+01:00");
    await t.go("#/eleve");
    ok(await promised() === name, `samedi, l'app annonce « ${await promised()} » au lieu de « ${name} »`);
    await t.notSee(/retirée|accumuler de retard/, "l'app reproche un retard à quelqu'un de malade");
    const kinds = await t.saved("demo", (/** @type {any} */ w) => w.decisions.filter((/** @type {any} */ d) => d.clientId === "nadia").map((/** @type {any} */ d) => d.kind));
    ok(!kinds.includes("seance_retiree"), `reçus : ${kinds.join(", ")}`);
    await t.shot("samedi");
  });
});

J("E119", "élève", "Dictée à 1 h du matin, « hier j'ai fait ma séance » : les puces disent la date, « Aujourd'hui, ven. 25 déc. » et « Hier, jeu. 24 déc. » (E5-10)", { se: true }, async t => {
  await liveWorld(t, "2026-12-26T01:05:00+01:00", "#/eleve", ({ E, T, coached, session }) => session(coached({ start: "2026-12-21", level: "essentiel" }), T("2026-12-21", 18)));
  t.aiOff();
  await t.step("la question du jour, avec les dates et de quel « aujourd'hui » l'app parle", async () => {
    await dictate(t, "hier j'ai fait ma séance en entier");
    const q = t.page.locator(".sh-ask").first();
    await q.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("à 1 h du matin, l'app ne demande pas le jour"); });
    const said = await flatOf(q);
    ok(/Aujourd'hui, ven\. 25 déc\./.test(said) && /Hier, jeu\. 24 déc\./.test(said), `puces : ${said}`);
    ok(/Jusqu'à 4 h du matin, « aujourd'hui » reste vendredi\./.test(said), `explication : ${said}`);
    await q.scrollIntoViewIfNeeded();
    await t.shot("puces-datees");
    await q.getByRole("button", { name: nb(/^Aujourd'hui, ven\. 25 déc\.$/) }).click();
    await t.see(/1 sur 1/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Tout noter$|^Noter 1 élément$/);
    await t.idle();
    const got = await t.saved("demo", (/** @type {any} */ w) => ["2026-12-24", "2026-12-25"].map(k => ((w.days.nadia[k] || {}).sessions || []).map((/** @type {any} */ l) => l.status).join()));
    ok(got[0] === "" && got[1] === "faite", `séance notée jeudi « ${got[0]} », vendredi « ${got[1]} »`);
  });
  await t.step("en plein jour, les puces restent courtes", async () => {
    await later(t, "2026-12-26T10:00:00+01:00");
    await dictate(t, "j'ai fait ma séance en entier hier ou aujourd'hui");
    await t.notSee(/Jusqu'à 4 h du matin/, "l'explication de la nuit s'affiche en plein jour");
  });
});

J("C107", "coach", "Éditeur de programme sur téléphone : « Descendre » et « Monter » disent le nouveau rang et le nouveau jour, là où la feuille cache le plan (robot « et si je touche ça ? »)", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  if (t.wide) return; // grand écran : le plan est à côté, l'élément bouge sous les yeux
  await t.go("#/coach/programme/prg_coach_hautbas");
  const rank = (/** @type {import("playwright").Locator} */ k) => flatOf(k.locator(".cb-rank").first());
  await t.step("la séance A : « 1re séance sur 4 · lundi » ; « Descendre » la passe au 2e rang, et le dit", async () => {
    await unfoldSession(t, /Haut A/);
    await t.page.getByRole("button", { name: /^Modifier Haut A/ }).first().click();
    const k = await t.sheetOpen(/Haut A/);
    ok(await rank(k) === "1re séance sur 4 · lundi", `au départ : ${await rank(k)}`);
    await t.page.waitForTimeout(700);
    await k.getByRole("button", { name: "Descendre la séance" }).click();
    await onScreen(k.locator(".cb-rank"), "le nouveau rang");
    ok(/^2e séance sur 4 · (mardi|mercredi)$/.test(await rank(k)), `après « Descendre » : ${await rank(k)}`);
    await t.shot("rang");
    await k.getByRole("button", { name: "Monter la séance" }).click();
    ok(await rank(k) === "1re séance sur 4 · lundi", `après « Monter » : ${await rank(k)}`);
    await t.tap(/^Terminé$/, k);
    await t.sheetClosed();
  });
  await t.step("un exercice : son rang dans le bloc", async () => {
    await t.page.locator(".cb-item, [data-node]").filter({ hasText: /^Développé couché/ }).first().click();
    const k = await t.sheetOpen(/Développé couché/);
    const was = await rank(k);
    ok(/^1er exercice sur \d+/.test(was), `au départ : ${was}`);
    await t.page.waitForTimeout(700);
    await k.getByRole("button", { name: "Descendre l'exercice" }).click();
    ok(/^2e exercice sur \d+/.test(await rank(k)), `après « Descendre » : ${await rank(k)}`);
  });
});

J("C108", "coach", "Donner un programme de la bibliothèque : cocher Julie, et la barre dit quand elle commence ; « Changer » mène au choix, bien visible, et la barre suit (robot « et si je touche ça ? »)", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.go("#/coach/assigner/tpl-haut-bas");
  const bar = () => flatOf(t.page.locator(".cb-bar-when").first());
  const row = (/** @type {RegExp} */ who) => t.page.locator(".cb-as-list").getByRole("checkbox", { name: who }).first();
  await t.step("rien de coché : la barre ne promet rien ; Julie cochée : « Commence le mercredi 20 janv. »", async () => {
    ok(!(await t.page.locator(".cb-bar-when").count()), "la barre parle avant qu'un élève soit coché");
    await row(/^Julie Moreau/).click();
    if (t.wide) { await onScreen(t.page.locator(".cb-as-when"), "« Quand ? » à côté de la liste"); return; }
    ok(/^Commence le mercredi 20 janv\., à la fin de son programme\. ?Changer$/.test(await bar()), `barre : ${await bar()}`);
    await onScreen(t.page.locator(".cb-bar-when"), "quand Julie commence");
    await t.shot("barre");
  });
  if (t.wide) return;
  await t.step("« Changer » : les deux choix sont à l'écran ; « Remplacer dès sa prochaine séance », la barre le dit", async () => {
    await t.tap(/^Changer quand ça commence$/, t.page.locator(".cb-bar-when"));
    await t.page.waitForTimeout(700);
    await onScreen(t.page.locator(".cb-as-when"), "« Quand ? » après « Changer »");
    await t.shot("quand");
    await t.page.getByRole("radio", { name: /^Dès sa prochaine séance/ }).first().click();
    await t.tap(/^OK$/);
    await t.sheetClosed();
    ok(/^Remplace son programme dès sa prochaine séance\. ?Changer$/.test(await bar()), `barre : ${await bar()}`);
  });
  await t.step("avec Lucas : « Remplace leurs programmes », puis chacun à la fin du sien", async () => {
    await row(/^Lucas Girard/).click();
    ok(/^Remplace leurs programmes dès leur prochaine séance\. ?Changer$/.test(await bar()), `barre à deux : ${await bar()}`);
    await t.tap(/^Changer quand ça commence$/, t.page.locator(".cb-bar-when"));
    await t.page.waitForTimeout(700);
    await t.page.getByRole("radio", { name: /^À la fin de leur programme actuel/ }).first().click();
    await t.tap(/^OK$/);
    await t.sheetClosed();
    ok(/^Chacun commence à la fin de son programme\. ?Changer$/.test(await bar()), `barre à deux, à la fin : ${await bar()}`);
  });
});

J("E120", "élève", "Dictée sans IA : ce qui se comprend sans se noter (règles, séance pas faite, « plus mal au genou », « 68 kg », 5 000 pas) a sa carte « À savoir », jamais « Pas compris », jamais une fausse saisie", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const card = (/** @type {RegExp} */ re) => t.page.locator(".sb-hints .notice").filter({ hasText: nb(re) }).first();
  const seen = async (/** @type {RegExp} */ re, /** @type {string} */ what) => {
    await card(re).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`pas de carte : ${what}`); });
    await t.notSee(/^Pas compris/, `« Pas compris » à côté de : ${what}`);
    return flatOf(card(re));
  };
  await t.step("ses règles et son mal de ventre : en privé, rien ne part à Léa ; la nuit se note", async () => {
    await dictate(t, "bien dormi, j'ai mes règles et j'ai mal au ventre");
    const said = await seen(/Tes règles se notent dans « Mon cycle »/, "ses règles");
    ok(/en privé/.test(said) && !/Le dire à/.test(said), `carte des règles : ${said}`);
    ok(await t.page.getByText(/^Message pour Léa/).count() === 0, "son mal de ventre part en message à Léa");
    await t.see(/1 sur 1/);
    await t.shot("regles");
  });
  await t.step("séance pas faite : ce que prévoient ses règles, et la mettre un autre jour", async () => {
    await dictate(t, "j'ai pas pu faire ma séance, j'ai pas eu le temps");
    const said = await seen(/Pas de souci, rien à noter/, "séance pas faite");
    ok(/Le dire à Léa/.test(said) && /règles de Léa/.test(said), `carte : ${said}`);
    await t.shot("seance-pas-faite");
    await card(/Pas de souci/).getByRole("button", { name: /^La mettre un autre jour$/ }).click();
    const k = await t.sheetOpen(/Déplacer/);
    await t.page.waitForTimeout(700);
    await k.getByRole("button", { name: /^(Fermer|Annuler)$/ }).first().click();
    await t.sheetClosed();
  });
  await t.step("demain ou jeudi : la séance de ce jour-là, jamais « Ne sera pas noté »", async () => {
    await dictate(t, "je pourrai pas faire ma séance mercredi");
    const said = await seen(/(mercredi)/, "séance de mercredi");
    await t.notSee(/^Ne sera pas noté/, "la séance à venir est lue comme un jour à noter");
    ok(/mercredi/.test(said), said);
    await t.shot("seance-a-venir");
  });
  await t.step("« j'ai plus mal au genou » : la question, puis la réponse choisie", async () => {
    await engineDo(t, "douleur du genou", `return E.reportPain(w, { clientId: "julie", zone: "genou", score: 4, note: "en descendant" }, now)`);
    await dictate(t, "j'ai plus mal au genou");
    await seen(/Ton genou : plus mal du tout, ou encore plus mal/, "« plus mal » dans les deux sens");
    await t.shot("plus-mal");
    await t.page.waitForTimeout(700);
    await card(/Ton genou/).getByRole("button", { name: /^Plus mal du tout$/ }).click();
    await t.see(/Notée 4\/10 aujourd'hui/);
    ok(await card(/Ton genou/).count() === 0, "la question reste après la réponse");
    await t.shot("plus-mal-du-tout");
    await t.page.waitForTimeout(700);
    await t.tap(/^Tout noter$|^Noter 1 élément$/);
    await t.idle();
    const pains = await t.saved("demo", (/** @type {any} */ w) => (w.days.julie["2026-12-21"].readiness || {}));
    ok(pains.pain === null || !pains.pain, `douleur encore notée : ${JSON.stringify(pains)}`);
  });
  await t.step("« 68 kg » : une pesée, ou une charge ? Elle répond d'un toucher", async () => {
    await dictate(t, "68 kg");
    await seen(/68 kg : ta pesée/, "68 kg");
    await t.shot("ta-pesee");
    await t.page.waitForTimeout(700);
    await card(/ta pesée/).getByRole("button", { name: /^Oui, c'est ma pesée$/ }).click();
    await t.see(/1 sur 1/);
  });
  await t.step("5 000 pas sans habitude pour les noter : ce qu'il manque, et qui peut l'ajouter", async () => {
    await dictate(t, "j'ai marché 5000 pas aujourd'hui");
    const said = await seen(/pas ne se notent pas tout seuls/, "5 000 pas");
    ok(/Léa peut l'ajouter/.test(said), said);
    await t.shot("pas");
  });
});

J("E121", "élève", "Dictée d'une débutante sans IA : « j'ai fini », « du vélo », « j'arrive pas aux pompes », « c'est quoi un hip thrust » ont une réponse d'un toucher, jamais « Je n'ai pas compris »", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const card = (/** @type {RegExp} */ re) => t.page.locator(".sb-hints .notice").filter({ hasText: nb(re) }).first();
  const seen = async (/** @type {RegExp} */ re, /** @type {string} */ what) => {
    await card(re).waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`pas de carte : ${what}`); });
    await t.notSee(/^Pas compris|Je n'ai pas compris/, `« Pas compris » à côté de : ${what}`);
    return flatOf(card(re));
  };
  const press = async (/** @type {RegExp} */ re, /** @type {RegExp} */ name) => { await t.page.waitForTimeout(700); await card(re).getByRole("button", { name: nb(name) }).click(); };
  await t.step("du vélo et une heure de yoga : le yoga est lu, le vélo demande combien, une réponse d'un toucher", async () => {
    await dictate(t, "une heure de yoga, et j'ai fait du vélo");
    await t.see(/Yoga : 1 h/);
    const said = await seen(/Vélo : combien de temps/, "du vélo");
    ok(/15 min.*30 min.*1 h.*Autre durée/.test(said), said);
    await t.see(/À compléter/i);
    await t.shot("combien");
    await press(/Vélo : combien/, /^30 min$/);
    await t.see(/Vélo : 30 min/);
    ok(await card(/Vélo : combien/).count() === 0, "la question reste après la réponse");
    await t.page.waitForTimeout(700);
    await t.tap(/^Tout noter$/);
    await t.idle();
    const free = await t.saved("demo", (/** @type {any} */ w) => (w.days.julie["2026-12-21"].free || []).map((/** @type {any} */ f) => [f.name, f.sets[0].sec]));
    ok(JSON.stringify(free) === JSON.stringify([["Yoga", 3600], ["Vélo", 1800]]), `noté : ${JSON.stringify(free)}`);
    await t.shot("sports-notes");
  });
  await t.step("un exercice de la séance : « Comme prévu », ou ses chiffres à elle, jamais remplis d'avance", async () => {
    await dictate(t, "j'ai fait la presse à cuisses");
    const said = await seen(/Presse à cuisses : combien/, "la presse sans chiffre");
    ok(/Comme prévu : 4 × 11 à 67,5 kg/.test(said), said);
    await t.shot("comme-prevu");
    await press(/Presse à cuisses/, /^Autre chose$/);
    const k = await t.sheetOpen(/Presse à cuisses/);
    await t.page.waitForTimeout(700);
    ok(await k.getByLabel("Répétitions par série", { exact: true }).last().inputValue() === "", "des répétitions remplies d'avance");
    await k.getByRole("button", { name: /^Ajouter$/ }).click();
    await k.getByText(nb(/Dis combien de répétitions/)).waitFor({ timeout: 3000 });
    await t.fill(/^Répétitions par série$/, "12", k);
    await k.getByRole("button", { name: /^Ajouter$/ }).click();
    await t.sheetClosed();
    await t.see(/Presse à cuisses : 12 répétitions/);
    ok(await card(/Presse à cuisses/).count() === 0, "la question reste après la réponse");
  });
  await t.step("les pompes ne passent pas : quoi faire en séance, et le dire à Léa", async () => {
    await dictate(t, "j'arrive pas à faire les pompes");
    const said = await seen(/Pompes : trop dur pour l'instant/, "les pompes");
    ok(/« Remplacer », puis « Trop difficile »/.test(said) && /Le dire à Léa/.test(said), said);
    await t.shot("trop-dur");
  });
  await t.step("une question : elle part déjà écrite chez l'assistant", async () => {
    await dictate(t, "c'est quoi un hip thrust");
    await seen(/Une question/, "c'est quoi un hip thrust");
    await t.shot("question");
    await press(/Une question/, /^Demander à l'assistant$/);
    await t.idle();
    // Sans IA, l'app répond avec sa propre fiche : le geste s'ouvre d'un toucher.
    await t.see(/Hip thrust\. Le haut du dos sur un banc/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Comment faire/);
    const k = await t.sheetOpen(/^Hip thrust$/);
    await k.getByText(/L'erreur fréquente/).waitFor({ timeout: 4000 });
    await t.shot("question-fiche");
    await t.page.waitForTimeout(700);
    await k.getByRole("button", { name: /^J'ai compris$/ }).click();
    await t.sheetClosed();
    await t.shot("question-reponse");
  });
  await t.step("rien à voir avec le sport : dit simplement, et Léa peut quand même le savoir", async () => {
    await dictate(t, "le chat a dormi sur le canapé");
    await t.see(/Rien à noter dans ces mots/);
    await t.shot("rien-a-noter");
    await t.page.waitForTimeout(700);
    await t.tap(/^Le dire à Léa$/);
    await t.idle();
    ok(/le chat a dormi sur le canapé/i.test(await plain(t.page.getByRole("textbox").last().inputValue())), "le message n'est pas prêt dans le fil");
    await t.see(/Hors programme : Yoga, 1 h\./);
  });
  await t.step("« j'ai fini mais c'était trop dur » : la séance se note faite, avec ce ressenti", async () => {
    await dictate(t, "j'ai fini mais c'était trop dur");
    const said = await seen(/Ta séance d'aujourd'hui est faite/, "j'ai fini");
    ok(/à fond/.test(said), said);
    await t.shot("fini");
    await press(/Ta séance/, /^Oui, la noter faite$/);
    await t.see(/Séance terminée · effort 10\/10/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Tout noter$|^Noter 1 élément$/);
    await t.idle();
    const log = await t.saved("demo", (/** @type {any} */ w) => w.days.julie["2026-12-21"].sessions.map((/** @type {any} */ x) => [x.status, x.rpe]));
    ok(JSON.stringify(log) === JSON.stringify([["faite", 10]]), `séance : ${JSON.stringify(log)}`);
    await t.see(/elle compte dans ta semaine/);
    await t.shot("seance-notee");
  });
});

/** Les cases d'une feuille de choix des habitudes. @param {import("playwright").Locator} k @param {RegExp} name */
const habitBox = (k, name) => k.getByRole("checkbox", { name: nb(name) }).first();

J("C109", "coach", "Habitudes : Léa choisit celles de Thomas (les siennes d'abord, des idées, une à elle) ; il les lit dans son fil et les coche ; elle voit ses sept derniers jours ; huit au plus, et rien de perdu en fermant", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const section = () => t.page.locator("#ca-sec-habitudes").last();
  const open = async (/** @type {RegExp} */ name) => { await t.tap(name, section()); await t.page.waitForTimeout(650); return t.sheetOpen(/^Habitudes de Thomas$/); };
  await t.step("fiche de Thomas, Habitudes : aucune habitude ; la feuille propose celles que Léa donne déjà, puis des idées", async () => {
    await t.go("#/coach/eleve/thomas?tab=habitudes");
    await t.see(/Aucune habitude pour l'instant/);
    const k = await open(/^Choisir ses habitudes$/);
    await t.see(/Celles que tu donnes déjà/, { within: k });
    ok(await habitBox(k, /^10 000 pas$/).isVisible(), "une habitude donnée à un autre élève n'est pas proposée");
    await t.see(/Des idées/, { within: k });
    ok(await k.getByRole("button", { name: /^Enregistrer$/ }).isDisabled(), "« Enregistrer » est actif alors que rien n'est choisi");
    await t.shot("feuille");
    await habitBox(k, /^Boire 1,5 L d'eau$/).click();
    await habitBox(k, /^Dormir 7 h$/).click();
    await t.see(/Thomas lira ce changement dans vos messages/, { within: k });
  });
  await t.step("fermer sans enregistrer : la feuille demande ; puis une habitude à elle, prise même sans « Ajouter »", async () => {
    const k = await t.sheet();
    await t.tap(/^Annuler$/, k);
    await t.see(/Fermer sans enregistrer/);
    await t.tap(/^Continuer$/);
    await t.page.waitForTimeout(650);
    await t.fill(/^Une autre habitude$/, "Lire 10 pages", k);
    await onScreen(k.getByRole("button", { name: /^Enregistrer$/ }), "« Enregistrer »");
    await t.tap(/^Enregistrer$/, k);
    await t.sheetClosed();
    await t.toast(/Thomas : 3 habitudes à cocher chaque jour\. Thomas le lira dans vos messages\./);
    for (const h of ["Boire 1,5 L d'eau", "Dormir 7 h", "Lire 10 pages"]) await t.see(new RegExp(h.replace(/[.,]/g, "\\$&")), { within: section() });
    ok((await section().locator(".ca-hab-days").count()) === 3, "pas de bande de sept jours par habitude");
    await t.see(/Pas encore cochée/, { within: section() });
  });
  await t.step("côté Thomas : le mot dans le fil, et la carte à cocher sur l'accueil (il ne peut pas les changer lui-même)", async () => {
    await t.enterStudent("Thomas");
    const boxes = async () => { const l = await t.page.locator(".sa-myday [role=checkbox]").evaluateAll((/** @type {any[]} */ e) => e.map(x => x.getAttribute("aria-checked"))); return `${l.filter(x => x === "true").length} sur ${l.length}`; };
    await t.see(/Ma journée/);
    ok(await boxes() === "0 sur 3", `habitudes de Thomas : ${await boxes()}`);
    await t.page.getByRole("checkbox", { name: nb(/^Boire 1,5 L d'eau$/) }).first().click();
    await t.page.waitForTimeout(300);
    ok(await boxes() === "1 sur 3", `habitudes de Thomas : ${await boxes()}`);
    await t.go("#/eleve/moi/suivi");
    await t.see(/Arrêter mon suivi avec Léa/);
    ok(!(await t.page.getByRole("button", { name: /^Mes habitudes/ }).count()), "l'élève suivi peut changer les habitudes choisies par son coach");
    await t.go("#/eleve/fil");
    await t.see(/de nouvelles habitudes à cocher chaque jour, « Boire 1,5 L d'eau », « Dormir 7 h » et « Lire 10 pages »/);
  });
  await t.step("côté Léa : « 1 jour coché sur les 7 derniers » ; en retirer une se lit aussi", async () => {
    await t.toCoach();
    await t.go("#/coach/eleve/thomas?tab=habitudes");
    await t.see(/1 jour coché sur les 7 derniers/, { within: section() });
    await section().locator(".ca-hab").scrollIntoViewIfNeeded();
    ok(await section().locator(".ca-hab").evaluate(e => getComputedStyle(e).color) === await t.page.evaluate(() => getComputedStyle(document.body).color), "le texte de la carte est grisé");
    await t.shot("dossier");
    const k = await open(/^Changer ses habitudes$/);
    ok(await habitBox(k, /^Lire 10 pages$/).getAttribute("aria-checked") === "true", "une habitude en place n'est pas cochée");
    await habitBox(k, /^Lire 10 pages$/).click();
    await t.tap(/^Enregistrer$/, k);
    await t.sheetClosed();
    await t.toast(/Thomas : 2 habitudes à cocher chaque jour/);
    await t.notSee(/Lire 10 pages/, "l'habitude retirée est encore dans la fiche");
  });
  await t.step("huit au plus : la neuvième est refusée, et c'est dit", async () => {
    const k = await open(/^Changer ses habitudes$/), boxes = k.getByRole("checkbox");
    for (let i = 0; i < 8; i++) if (await boxes.nth(i).getAttribute("aria-checked") !== "true") await boxes.nth(i).click();
    ok((await k.locator('[role=checkbox][aria-checked="true"]').count()) === 8, "on ne peut pas en cocher huit");
    await boxes.nth(8).click();
    await t.toast(/Huit habitudes au plus/);
    ok((await k.locator('[role=checkbox][aria-checked="true"]').count()) === 8, "une neuvième habitude s'est cochée");
  });
});

J("E122", "élève", "Habitudes dans l'invitation : Léa les choisit pour Emma, le lien les emporte ; l'accueil d'Emma dit qu'elles suivent le partage des repas ; elle les coche, les change, et rien ne part de son téléphone", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  let link = "";
  await t.step("Léa invite Emma avec deux habitudes", async () => {
    await t.enterCoach();
    await t.tap(/^Élèves$/);
    await t.tap(/^Ajouter un élève$/);
    await t.fill(/^Prénom/, "Emma");
    await t.tap(/^Plus d'options/);
    await t.chip("Remise en forme");
    await t.tap(/^Choisir ses habitudes$/);
    await t.page.waitForTimeout(650);
    const k = await t.sheetOpen(/^Habitudes d'Emma$/);
    await habitBox(k, /^Boire 1,5 L d'eau$/).click();
    await habitBox(k, /^5 fruits et légumes$/).click();
    await t.tap(/^Valider$/, k);
    await t.sheetClosed();
    await t.see(/5 fruits et légumes/);
    await t.shot("invitation");
    await t.tap(/^Créer son lien$/);
    await t.page.waitForFunction(() => /inviter\?eleve=/.test(location.hash), null, { timeout: 8000 }).catch(() => { throw new Check("l'écran de partage ne s'ouvre pas"); });
    await t.tap(/^Copier le lien$/);
    await t.toast(/Lien copié|le lien est sélectionné/);
    link = await t.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    if (!link) link = await plain(t.page.getByRole("textbox", { name: "Lien d'invitation" }).inputValue().catch(() => ""));
    ok(/[?&]h=e~f(?:&|$)/.test(link), `le lien n'emporte pas les habitudes : ${link}`);
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.page.clock.install({ time: MONDAY_0930 });
  await s.step("Emma rejoint : « Repas et habitudes » dit ce que Léa en verrait", async () => {
    await s.page.goto(link);
    await s.settle();
    await joinFlow(s, { coach: "Léa", first: "Emma", scopes: async () => {
      await s.see(/Repas et habitudes/);
      await s.see(/Les habitudes que tu coches, et tes repas si tu commences à en noter/);
      await s.page.locator(".sc-scope").filter({ hasText: "Repas et habitudes" }).first().scrollIntoViewIfNeeded();
      await s.shot("partage");
    } });
  });
  /** Cases de « Ma journée » : [cochées, en tout]. */
  const boxes = async () => { const l = await s.page.locator(".sa-myday [role=checkbox]").evaluateAll((/** @type {any[]} */ e) => e.map(x => x.getAttribute("aria-checked"))); return `${l.filter(x => x === "true").length} sur ${l.length}`; };
  await s.step("l'accueil : ses deux habitudes à cocher ; « Ce que Léa voit » dit qu'elles restent sur ce téléphone", async () => {
    ok(await boxes() === "0 sur 2", `habitudes : ${await boxes()}`);
    await s.page.getByRole("checkbox", { name: nb(/^5 fruits et légumes$/) }).first().click();
    await s.page.waitForTimeout(300);
    ok(await boxes() === "1 sur 2", `habitudes : ${await boxes()}`);
    await s.page.locator(".sa-myday").first().scrollIntoViewIfNeeded();
    await s.shot("accueil");
    await s.go("#/eleve/confidentialite");
    await s.see(/Léa ne reçoit rien de ce téléphone/);
  });
  await s.step("Moi › Mon suivi › « Mes habitudes » : Emma ajoute la sienne ; « j'ai peur d'avoir un malaise » écrit là reçoit sa réponse", async () => {
    await s.go("#/eleve/moi/suivi");
    await s.tap(/^Mes habitudes/);
    await s.page.waitForTimeout(650);
    const k = await s.sheetOpen(/^Mes habitudes$/);
    await s.fill(/^Une autre habitude$/, "Marcher 20 min", k);
    await s.tap(/^Ajouter$/, k);
    ok(await habitBox(k, /^Marcher 20 min$/).getAttribute("aria-checked") === "true", "l'habitude ajoutée n'est pas cochée");
    await s.page.waitForTimeout(500);
    await onScreen(k.locator("#hb-own"), "le champ, prêt pour la suivante");
    // Une peur écrite dans ce champ se lit comme partout ailleurs : quoi faire, tout de suite, et la feuille reste ouverte.
    await s.fill(/^Une autre habitude$/, "j'ai peur d'avoir un malaise", k);
    await s.tap(/^Ajouter$/, k);
    await onScreen(k.getByText(nb(/arrête l'effort, assieds-toi ou allonge-toi/)).first(), "ce qu'il faut faire si ça arrive", .5);
    await s.shot("peur");
    await habitBox(k, /^j'ai peur d'avoir un malaise$/).click();
    await s.tap(/^Enregistrer$/, k);
    await s.sheetClosed();
    await s.toast(/3 habitudes à cocher chaque jour/);
    await s.go("#/eleve");
    ok(await boxes() === "1 sur 3", `habitudes : ${await boxes()}`);
  });
});

J("S17", "solo", "Sans coach : « Mes habitudes » dans Moi ; choisies, elles se cochent sur l'accueil ; « 9 000 pas » dicté sans habitude mène au bon endroit, puis se coche tout seul", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await soloStart(t, { first: "Marc" });
  t.aiOff();
  await t.step("« j'ai fait 9 000 pas » : pas d'habitude pour ça ; « Choisir mes habitudes » ouvre la feuille", async () => {
    await t.go("#/solo/dicter");
    await t.page.locator("textarea").first().fill("j'ai fait 9000 pas");
    await t.page.waitForTimeout(700);
    await t.tap(/^Continuer$/);
    await t.see(/Les pas ne se notent pas tout seuls/);
    await t.shot("dictee");
    await t.tap(/^Choisir mes habitudes$/);
    await t.page.waitForTimeout(650);
    const k = await t.sheetOpen(/^Mes habitudes$/);
    await t.notSee(/Celles que tu donnes déjà/, "l'élève sans coach lit une phrase de coach");
    await habitBox(k, /^8 000 pas$/).click();
    await habitBox(k, /^Dormir 7 h$/).click();
    await t.shot("feuille");
    await t.tap(/^Enregistrer$/, k);
    await t.sheetClosed();
    await t.toast(/2 habitudes à cocher chaque jour, sur l'accueil/);
    await t.see(/8 000 pas et Dormir 7 h/);
  });
  await t.step("la même phrase, maintenant, coche l'habitude", async () => {
    await t.go("#/solo/dicter");
    await t.page.locator("textarea").first().fill("j'ai fait 9000 pas");
    await t.page.waitForTimeout(700);
    await t.tap(/^Continuer$/);
    await t.see(/8 000 pas/);
    await t.page.waitForTimeout(700);
    await t.tap(/^(?:Tout noter|Noter)/);
    await t.go("#/solo");
    ok(await t.page.getByRole("checkbox", { name: nb(/^8 000 pas$/) }).first().getAttribute("aria-checked") === "true", "« 8 000 pas » n'est pas cochée sur l'accueil");
    ok(await t.page.getByRole("checkbox", { name: nb(/^Dormir 7 h$/) }).first().getAttribute("aria-checked") === "false", "« Dormir 7 h » se coche sans qu'on l'ait dit");
    await t.shot("accueil");
  });
  await t.step("Moi › Mes habitudes : tout retirer, la carte disparaît, et « Annuler » la ramène", async () => {
    await t.go("#/solo/moi");
    await t.tap(/^Mes habitudes/);
    await t.page.waitForTimeout(650);
    const k = await t.sheetOpen(/^Mes habitudes$/);
    await habitBox(k, /^8 000 pas$/).click();
    await habitBox(k, /^Dormir 7 h$/).click();
    await t.tap(/^Enregistrer$/, k);
    await t.sheetClosed();
    await t.toast(/Plus d'habitude à cocher/);
    await t.undoToast();
    await t.see(/8 000 pas et Dormir 7 h/);
  });
});

J("E126", "élève", "Refaire un repas déjà noté : ce qui revient le soir se note d'un toucher (double toucher : un seul), les premières lettres le retrouvent, « comme samedi midi » aussi ; hier vide : c'est dit, rien d'inventé ; un repas d'hier ; la même chose dictée, au bon moment", { se: true }, async t => {
  await t.page.clock.install({ time: new Date("2026-12-21T20:00:00+01:00") });
  await t.enterStudent("Julie");
  t.aiOff();
  const box = t.page.getByRole("textbox", { name: "Noter un repas", exact: true });
  const again = t.page.getByRole("button", { name: /^Refaire ce repas/ }).locator("visible=true");
  const list = (/** @type {string} */ day = "2026-12-21") => t.world((/** @type {any} */ w, /** @type {string} */ d) => ((((w.days.julie || {})[d]) || {}).meals || []).map((/** @type {any} */ m) => [m.label, m.moment || null, m.kcal]), day);
  const names = async () => (await again.allInnerTexts()).map((/** @type {string} */ x) => x.replace(/[\u00a0\u202f]/g, " ").split("\n")[0]);
  const noter = () => t.page.locator(".sa-mealadd").getByRole("button", { name: "Noter", exact: true }).click();
  await t.step("le soir, « Mes repas » : ses dîners, d'un toucher ; double toucher : un seul repas ; Annuler le retire", async () => {
    await openDay(t, "Mes repas");
    await t.see(/^Refaire d'un toucher$/m);
    ok((await names()).join(" | ") === "1 pizza | 1 steak haché, purée, salade verte | 3 œufs, salade verte", `proposés : ${await names()}`);
    await t.shot("ce-qui-revient");
    await t.page.waitForTimeout(700);
    const b = await again.first().boundingBox();
    ok(!!b && b.height >= 44, `bouton de ${b && b.height} px de haut`);
    for (let i = 0; i < 2; i++) { await t.page.mouse.click(b.x + 60, b.y + b.height / 2); await t.page.waitForTimeout(140); }
    await t.page.waitForTimeout(500);
    ok((await list()).length === 1 && (await list())[0][0] === "1 pizza", `repas notés : ${JSON.stringify(await list())}`);
    await t.sheetClosed();
    await t.shot("note");
    await t.undoToast();
    ok((await list()).length === 0, "« Annuler » ne retire pas le repas");
  });
  await t.step("les premières lettres, puis « comme samedi midi » : le vrai repas, avec ses chiffres", async () => {
    await openDay(t, "Mes repas");
    await box.fill("rizz");
    await t.notSee(/^Déjà noté$/m, "un mot de travers ne propose rien");
    await box.fill("din");
    await t.see(/^Déjà noté$/m);
    ok((await names()).join() === "Riz cuit, dinde, légumes", `proposés : ${await names()}`);
    await t.shot("premieres-lettres");
    await box.fill("Comme samedi midi");
    await t.see(/^Comme samedi midi \?$/m);
    await t.page.waitForTimeout(700);
    await noter();
    await t.page.waitForTimeout(400);
    const [m] = await list();
    ok(m && m[0] === "Riz cuit, dinde, légumes" && m[2] === 523, `noté : ${JSON.stringify(m)}`);
    await t.sheetClosed();
    await openDay(t, "Mes repas");
    ok(await box.inputValue() === "", "le champ n'est pas vidé");
  });
  await t.step("« comme hier », et rien hier : c'est dit, rien n'est noté", async () => {
    await box.fill("comme hier");
    await t.see(/^Rien de noté hier soir : écris-le avec tes mots\.$/m);
    await t.page.waitForTimeout(700);
    await noter();
    await t.page.waitForTimeout(400);
    ok((await list()).length === 1, "un repas « comme hier » a été noté");
    await t.shot("rien-hier");
    await box.fill("");
  });
  await t.step("un repas d'hier : son moment choisi, ce qui revient à ce moment-là", async () => {
    await t.tap(/^Un repas d'hier à noter ou à corriger$/);
    const k = await t.sheetOpen(/./);
    await t.page.waitForTimeout(700);
    await k.getByRole("button", { name: /^Midi$/ }).click();
    await k.getByRole("button", { name: /^Refaire ce repas : Riz cuit, dinde, légumes/ }).waitFor({ state: "visible", timeout: 4000 }).catch(() => { throw new Check("pas de repas à refaire pour hier midi"); });
    await t.shot("hier");
    await t.page.waitForTimeout(700);
    await k.getByRole("button", { name: /^Refaire ce repas : Riz cuit, dinde, légumes/ }).click();
    await t.page.waitForTimeout(500);
    const [m] = await list("2026-12-20");
    ok(m && m[0] === "Riz cuit, dinde, légumes" && m[1] === "midi", `hier : ${JSON.stringify(m)}`);
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("dicté : « ce midi comme hier » retrouve le repas d'hier midi ; « ce soir idem » demande lequel", async () => {
    await dictate(t, "ce midi comme hier, bien dormi");
    await t.see(/^Midi · comme hier midi$/m);
    await t.shot("dicte");
    await t.page.waitForTimeout(700);
    await t.tap(/^Tout noter$/);
    await t.page.waitForTimeout(500);
    const got = await list();
    ok(got.length === 2 && got[1][0] === "Riz cuit, dinde, légumes" && got[1][1] === "midi", `dicté : ${JSON.stringify(got)}`);
    await dictate(t, "ce soir idem");
    const card = t.page.locator(".sb-hints .notice").filter({ hasText: nb(/Le même repas : lequel \?/) }).first();
    await card.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("« ce soir idem » ne demande pas lequel"); });
    await t.shot("lequel");
    await t.page.waitForTimeout(700);
    await card.getByRole("button", { name: /^1 pizza$/ }).click();
    await t.see(/^Repas : 1 pizza$/m);
    ok(await card.count() === 0, "la question reste après la réponse");
    await t.page.waitForTimeout(700);
    await t.tap(/^Tout noter$/);
    await t.page.waitForTimeout(500);
    ok((await list()).some((/** @type {any} */ m) => m[0] === "1 pizza"), `dicté : ${JSON.stringify(await list())}`);
  });
});

J("E127", "élève", "« Je ne veux plus voir mon poids » : l'assistant y mène, un geste le cache partout ; se peser reste possible, sans jamais relire un chiffre ; Léa garde ses courbes, le sait, et sa réponse au bilan n'en cite aucun", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Antoine");
  t.aiOff();
  const poids = t.page.locator('[data-part="poids"]');
  const saved = () => t.world((/** @type {any} */ w) => ({ hide: (w.clients.find((/** @type {any} */ c) => c.id === "antoine") || {}).hideWeight, kg: ((((w.days.antoine || {})["2026-12-21"]) || {}).weight || {}).kg }));
  /** Aucun poids dans cette partie de l'écran. */
  const noKg = async (/** @type {any} */ loc, /** @type {string} */ what) => { const x = await textOf(loc); ok(!/\d ?kg\b/.test(x), `${what} : ${x.slice(0, 200)}`); return x; };
  await t.step("à l'assistant : la réponse tout de suite, et le bouton qui mène au réglage", async () => {
    const s = await openDay(t, "Mon poids");
    ok(/^\d+(,\d)?$/.test(await s.getByRole("textbox", { name: "Poids (kg)" }).inputValue()), "la pesée du matin ne se lit pas dans « Mon poids »");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    await t.go("#/eleve/assistant");
    await t.fill(/question|Écris/i, "je veux plus voir mon poids s'afficher, on peut le cacher ?");
    await t.tap(/^(Envoyer|Demander)/);
    await t.see(/touche « Cacher mon poids »/, { timeout: 12000 });
    ok(t.aiCalls.filter((/** @type {any} */ c) => c.fn === "question").length === 0, "la question est partie à l'IA");
    await t.shot("reponse");
    await t.tap(/^Cacher mon poids$/);
    const row = t.page.locator('[data-part="cacher"]');
    await onScreen(row, "le réglage « Cacher mon poids »");
    await t.page.waitForTimeout(700);
    await row.getByRole("switch", { name: "Cacher mon poids" }).click();
    await t.toast(/Ton poids est caché dans ton app/);
    ok((await saved()).hide === true, "le choix n'est pas enregistré");
    await t.see(/Léa les voit toujours, et sait que tu préfères ne pas les voir/);
    await t.shot("reglage");
  });
  await t.step("Aujourd'hui : caché ; se peser sans relire un chiffre, un nombre de travers se demande sans citer l'ancien", async () => {
    await t.go("#/eleve");
    await noKg(t.page.locator(".sa-myday"), "« Ma journée » dit encore un poids");
    const s = await openDay(t, "Mon poids");
    await t.see(/Ton poids reste caché/);
    await noKg(s, "« Mon poids » dit encore un poids");
    await t.shot("pesee-cachee");
    const box = s.getByRole("textbox").first();
    ok((await plain(await box.inputValue())) === "", `champ prérempli : ${await box.inputValue()}`);
    await box.fill("30");
    await t.page.waitForTimeout(700);
    await s.getByRole("button", { name: /^Noter$/ }).click();
    await t.see(/30 kg, vraiment \? C'est loin de ta dernière pesée/);
    await t.shot("question");
    await box.fill("77,9");
    await t.page.waitForTimeout(300);
    await s.getByRole("button", { name: /^Noter$/ }).click();
    await t.toast(/Pesée notée\. Ton poids reste caché/);
    await t.sheetClosed();
    ok((await saved()).kg === 77.9, `pesée enregistrée : ${JSON.stringify(await saved())}`);
    ok(/Mon poids\s+Noté/.test(await noKg(t.page.locator(".sa-myday"), "la pesée notée se relit")), "la pesée du jour n'est pas dite « Noté »");
  });
  await t.step("hier et Progrès : ni chiffre ni courbe ; « Afficher mon poids » les rend, « Cacher » les reprend", async () => {
    await t.go("#/eleve/progres?voir=poids");
    await poids.scrollIntoViewIfNeeded();
    ok(/Ton poids est caché/.test(await noKg(poids, "Progrès montre un poids")), "Progrès ne dit pas que c'est caché");
    ok(await poids.locator("svg.chart, .sa-clip").count() === 0, "la courbe est encore là");
    await t.shot("progres");
    await t.tap(/^Afficher mon poids$/, poids);
    await t.see(/Ta tendance/);
    ok(await poids.locator(".sa-clip").count() === 1, "la courbe ne revient pas");
    await t.page.waitForTimeout(700);
    await t.tap(/^Cacher mon poids$/, poids);
    await t.see(/Ton poids est caché/);
    await t.go("#/eleve");
    await openNote(t, /^Un jour passé/);
    const k = await t.sheetOpen(/./);
    await noKg(k.locator(".sh-topics .row, .sh-topics > *").filter({ hasText: "Pesée" }).first(), "la pesée d'hier se relit");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("chez Léa : la courbe reste, avec le mot qui prévient ; la réponse au bilan ne cite plus son poids", async () => {
    await t.toCoach();
    await t.go("#/coach/eleve/antoine?tab=tendances");
    const part = t.page.locator('section[aria-label="Poids"]');
    await part.scrollIntoViewIfNeeded();
    const x = await textOf(part);
    ok(/77,9 kg/.test(x) && /Antoine cache son poids dans son app : évite de lui citer un chiffre/.test(x), `fiche : ${x.slice(0, 300)}`);
    await t.shot("fiche-lea");
    await t.go("#/coach/bilans?id=chk_antoine_2026-12-14");
    await t.see(/Antoine cache son poids dans son app : la réponse n'en cite aucun chiffre/);
    const said = await plain(await t.page.locator("textarea").first().inputValue());
    // Ses mots à lui, cités entre guillemets, restent (« Le poids ne bouge plus ») ; aucun chiffre de poids ne s'y ajoute.
    ok(said.length > 20 && !/poids|kg\b/.test(said.replace(/« [^»]* »/g, "").replace(/\d+ × [\d,]+ kg/g, "")), `réponse prête : ${said}`);
    await t.page.locator(".ca-hides").first().scrollIntoViewIfNeeded();
    await t.shot("bilan-lea");
  });
});

/**
 * Des fichiers de l'app qui arrivent tard, ou pas du tout (peu de réseau à la première ouverture). `re` : leurs adresses ; `ms` : retard, ou
 * null pour les couper. Renvoie de quoi rétablir le réseau.
 */
async function slowFiles(t, re, ms) {
  const url = u => re.test(u.pathname);
  const late = async route => {
    if (ms === null) return route.abort("internetdisconnected").catch(() => {});
    await new Promise(r => setTimeout(r, ms));
    return route.continue().catch(() => {});
  };
  if (ms === null) t.rec.cut = new RegExp(`${re.source}|dynamically imported module|\\[morceau:|\\[personnaliser\\]`);
  await t.ctx.route(url, late);
  return () => t.ctx.unroute(url, late);
}

J("E128", "élève", "Le lien de Léa ouvert avec une barre de réseau : l'accueil d'Emma s'affiche tout de suite, dit que l'app se télécharge, puis l'invitation s'ouvre", { se: true, key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  let link = "";
  await t.step("Léa invite Emma", async () => {
    await t.enterCoach();
    link = (await makeInvite(t, "Emma")).link;
  });
  const s = await t.spawn("élève : ");
  t.current = s;
  await s.step("le mot d'accueil est là avant l'app : son prénom, le nom de Léa ; la phrase d'attente attend quatre secondes", async () => {
    await slowFiles(s, /views\/(?:shared\/invite-link|student\/room)\.js$/, 6500);
    await s.page.goto(link);
    await s.see(/Bonjour Emma/, { timeout: 3000 });
    await s.see(/Voici l'invitation de Léa Martin\. Ton espace s'ouvre\./);
    const wait = s.page.locator(".boot-hello .boot-wait");
    const shown = () => wait.evaluate(el => Number(getComputedStyle(el).opacity));
    ok(await shown() === 0, "la phrase d'attente s'affiche trop tôt");
    await s.page.waitForFunction(() => { const el = document.querySelector(".boot-hello .boot-wait"); return !!el && Number(getComputedStyle(el).opacity) === 1; }, null, { timeout: 9000 }).catch(() => { throw new Check("la phrase d'attente ne vient pas"); });
    await onScreen(wait, "la phrase d'attente");
    ok(/L'app se télécharge\. Ensuite, elle s'ouvre même sans réseau\./.test(await textOf(wait)), "ce n'est pas la bonne phrase");
    await s.shot("mot-d-accueil");
  });
  await s.step("l'invitation s'ouvre, sans repasser par un logo seul", async () => {
    const bare = s.page.waitForFunction(() => { const b = document.querySelector(".boot"); return !!b && !b.classList.contains("boot-hello"); }, null, { timeout: 15000, polling: 50 }).then(() => Date.now(), () => 0);
    await s.see(/Léa t'invite sur Élan/, { timeout: 20000 });
    const at = Date.now(), logo = await Promise.race([bare, new Promise(r => setTimeout(() => r(0), 200))]);
    ok(!logo || at - logo < 700, "un logo muet s'intercale entre le mot d'accueil et l'invitation");
    await joinFlow(s, { coach: "Léa", first: "Emma" });
    await s.shot("invitation");
  });
});

J("C127", "coach", "Première ouverture, réseau coupé en route : l'écran le dit et « Réessayer » suffit ; une feuille pas encore arrivée s'ouvre quand même", { se: true, key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  let back = async () => {};
  await t.step("« J'ai une sauvegarde de mon suivi », touché trop tôt : la feuille s'ouvre, puis se remplit", async () => {
    back = await slowFiles(t, /views\/shared\/transfer-ui\.js$/, 3000);
    await t.open("#/");
    await t.tap(/^J'ai une sauvegarde de mon suivi$/);
    const k = await t.sheetOpen(/^Retrouver mon suivi$/);
    ok(/Un instant, ça se télécharge/.test(await textOf(k)), "la feuille ne dit pas qu'elle arrive");
    await k.getByRole("button", { name: nb(/fichier/i) }).first().waitFor({ state: "visible", timeout: 9000 }).catch(() => { throw new Check("la feuille ne se remplit pas"); });
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    await back();
  });
  await t.step("le réseau coupe au moment d'entrer : ce n'est ni un écran vide, ni une erreur obscure", async () => {
    await t.page.goto("about:blank"); // une vraie première ouverture : rien n'est déjà en mémoire
    back = await slowFiles(t, /views\/(?:coach\/room|shared\/spaces|coach\/shell)\.js$/, null);
    await t.open("#/");
    await t.tap(/^Je suis coach/);
    const k = await t.sheetOpen(/^Ta démo à ton nom$/);
    await t.fill(/^Prénom/, "Sacha", k);
    await t.tap(/^Entrer, Sacha$/, k);
    await t.see(/Cet écran n'est pas encore arrivé/, { timeout: 15000 });
    await t.see(/Rien n'est perdu/);
    await t.shot("reseau-coupe");
  });
  await t.step("le réseau revient : « Réessayer » ouvre l'espace, au nom choisi", async () => {
    await back();
    await t.tap(/^Réessayer$/);
    await t.see(/Bonjour Sacha/, { timeout: 25000, msg: "l'espace de Sacha ne s'ouvre pas" });
    await t.shot("espace");
  });
});

J("E124", "élève", "Assistant, réseau coupé, élève perdue : « où je note mon poids ? », « c'est quoi un full body », une question tordue, une question inconnue : une réponse à chaque fois, honnête, et le bon écran d'un toucher ; réseau revenu, la même question part à l'IA", { se: true, needsAI: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  t.aiOff();
  await t.enterStudent();
  const asked = () => t.aiCalls.filter((/** @type {any} */ c) => c.fn === "question").length;
  const ask = async (/** @type {string} */ q) => { await t.fill(/^Question pour l'assistant/i, q); await t.tap(/^Envoyer la question$/); };
  const last = () => t.page.locator(".sb-answer").last();
  await t.step("« où je note mon poids ? » → la réponse, puis « Noter mon poids » ouvre « Mon poids », prêt à écrire", async () => {
    await t.go("#/eleve/assistant");
    await ask("où je note mon poids ?");
    await t.see(/Sur « Aujourd'hui », dans (?:la carte Pesée|« Mon poids »)/, { timeout: 5000 });
    ok(asked() === 0, "une question sur l'app est partie à l'IA");
    await t.page.waitForTimeout(700); // le défilement s'arrête
    await onScreen(last(), "la réponse");
    await t.shot("reponse");
    await t.tap(/^Noter mon poids$/);
    const weigh = await t.sheetOpen(/^Mon poids$/);
    await t.page.waitForTimeout(700); // la feuille est montée
    await onScreen(weigh.getByRole("textbox", { name: "Poids (kg)" }), "le champ « Poids (kg) »");
    await t.shot("mon-poids");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("le jargon et les fautes : « c koi un full body », « c koi les ischio »", async () => {
    await t.go("#/eleve/assistant");
    await ask("c koi un full body ?");
    await t.see(/En français, « corps entier »/, { timeout: 5000 });
    await ask("c koi les ischio");
    await t.see(/Les muscles à l'arrière des cuisses/, { timeout: 5000 });
    ok(asked() === 0, "un mot du dictionnaire est parti à l'IA");
  });
  await t.step("une question tordue, IA injoignable : la réponse la plus proche, et elle dit qu'elle n'est pas sûre ; aucun message d'erreur", async () => {
    await ask("est-ce que le cardio à jeun fait fondre le gras du ventre ?");
    await t.see(/Sans l'IA, je ne suis pas sûr de bien te lire\. La réponse la plus proche :/, { timeout: 20000 });
    await t.notSee(/injoignable|pas joignable|Hors ligne/i, "un message d'erreur par-dessus une réponse");
    await t.page.waitForTimeout(400);
    await t.shot("pas-sur");
  });
  await t.step("une question sans rapport : le téléphone le dit, et propose de la transmettre à Léa", async () => {
    await ask("tu connais une bonne série netflix ?");
    await t.see(/Je n'ai pas de réponse toute prête à cette question sans l'IA/, { timeout: 20000 });
    await last().getByRole("button", { name: "Transmettre à Léa" }).click();
    await t.toast(/Transmis à Léa/);
    ok(await t.world((/** @type {any} */ w) => w.messages.some((/** @type {any} */ m) => m.clientId === "julie" && /netflix/.test(m.text || ""))), "la question n'est pas dans le fil");
  });
  await t.step("le réseau revient : une question courante posée deux fois part à l'IA, une seule fois", async () => {
    const before = asked();
    t.aiMock({ question: () => "question_2" });
    await ask("Je n'ai que 25 minutes ce soir");
    await t.see(/Fais la version courte\s: l'échauffement, puis l'essentiel de ta séance, 20 minutes en tout/, { timeout: 5000 });
    ok(asked() === before, "la première fois, le téléphone suffit");
    await ask("Je n'ai que 25 minutes ce soir");
    await t.see(/Quand tes 25 minutes sont écoulées/, { timeout: 12000 });
    ok(asked() === before + 1, `appels à l'IA : ${asked() - before}`);
  });
});

J("E125", "élève", "Une débutante qui a peur de tout, sans IA : « j'ai peur » → de quoi ? ; une peur touchée a sa réponse ; un exercice qui effraie a sa version facile, dessinée ; « c'est normal que je puisse plus respirer ? » ouvre l'écran d'urgence, « j'ai le bras engourdi » a sa conduite", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  t.aiOff();
  await t.enterStudent();
  const ask = async (/** @type {string} */ q) => { await t.fill(/^Question pour l'assistant/i, q); await t.tap(/^Envoyer la question$/); };
  const last = () => t.page.locator(".sb-answer").last();
  await t.step("« j'ai peur » : une réponse lue depuis son début, une question en retour, et cinq peurs à toucher", async () => {
    await t.go("#/eleve/assistant");
    await ask("j'ai peur");
    await t.see(/Qu'est-ce qui te fait le plus peur \?/, { timeout: 20000 });
    const chips = last().getByRole("group", { name: "Questions suivantes" }).getByRole("button");
    ok(await chips.count() === 5, `${await chips.count()} peurs proposées`);
    await t.page.waitForTimeout(700); // le défilement s'arrête
    await onScreen(last().getByText("Réponse automatique"), "le début de la réponse"); // petit iPhone : plus haute que l'écran, elle s'ouvrait sur sa fin
    if (!t.ctxName.startsWith("se")) await onScreen(chips.nth(4), "la dernière proposition");
    await t.shot("de-quoi");
    await t.tap(/^J'ai peur du regard des autres$/);
    await t.see(/presque personne ne te regarde/, { timeout: 20000 });
    await t.notSee(/bonne question|c'est rien/i, "la peur est prise à la légère");
    await t.shot("regard");
  });
  await t.step("« j'ai peur du squat » : la version la plus facile, avec son dessin", async () => {
    await ask("j'ai peur du squat");
    await t.see(/Commence sans aucun poids/, { timeout: 20000 });
    await last().getByRole("button", { name: /^Comment faire/ }).click();
    const sheet = await t.sheetOpen(/Squat poids du corps/);
    await t.page.waitForTimeout(700); // la feuille finit de monter
    await onScreen(sheet.getByText("Arrivée", { exact: true }), "le dessin du geste");
    await onScreen(sheet.getByText(/Descends comme pour t'asseoir/), "l'étape 2");
    await t.shot("fiche-squat");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("« j'ai le bras engourdi » : quoi faire, et quand c'est le 15 ; jamais « c'est normal »", async () => {
    await ask("j'ai le bras engourdi, c'est normal ?");
    await t.see(/un nerf ou la circulation est juste comprimé/, { timeout: 20000 });
    ok(/appelle le 15 tout de suite/.test(await plain(textOf(last()))) && !/c'est normal/i.test(await plain(textOf(last()))), `réponse : ${(await textOf(last())).slice(0, 300)}`);
    await t.shot("engourdi");
  });
  await t.step("une question sans réponse toute prête, IA en panne : la raison en tête de la réponse, aucun message posé dessus ; « Demander à l'IA » le redit", async () => {
    await ask("j'ai fait n'importe quoi ce weekend, j'ai trop bu");
    await t.see(/L'IA n'est pas joignable pour l'instant\.\s+Je n'ai pas de réponse toute prête à cette question/, { timeout: 20000 });
    await t.page.waitForTimeout(700);
    ok(await t.page.locator(".toasts .toast").count() === 0, "un message rouge cache la réponse");
    await onScreen(last().getByText("Réponse automatique"), "le début de la réponse");
    await onScreen(last().getByRole("button", { name: /^Transmettre à Léa$/ }), "« Transmettre à Léa »");
    await t.shot("ia-en-panne");
    await ask("c'est quoi les ischios ?");
    await t.see(/arrière des cuisses/, { timeout: 20000 });
    ok(!/joignable/.test(await textOf(last())), "le téléphone sait répondre : la panne n'a rien à faire là");
    await last().getByRole("button", { name: /^Demander à l'IA$/ }).click();
    await t.see(/L'IA n'est pas joignable pour l'instant\.\s+Les muscles à l'arrière des cuisses/, { timeout: 20000, msg: "« Demander à l'IA » ne dit pas pourquoi rien ne change" });
  });
  await t.step("« c'est normal que je puisse plus respirer ? » : l'écran d'urgence, sans l'IA", async () => {
    const before = t.aiCalls.length;
    await ask("c'est normal que je puisse plus respirer ?");
    const stop = t.page.locator(".stop[role=alertdialog]");
    await stop.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check("pas d'écran d'urgence"); });
    const hrefs = await stop.locator("a.call").evaluateAll((/** @type {any[]} */ as) => as.map(a => a.getAttribute("href")));
    ok(hrefs[0] === "tel:15", `premier numéro : ${hrefs[0]}`);
    ok(t.aiCalls.length === before, "la question est partie à l'IA");
    await t.shot("urgence");
  });
});

J("C126", "coach", "« Il manque sa taille » : le coach l'écrit sur place, la cible se calcule sous ses yeux ; l'élève lit ce qui est noté sur sa fiche ; poids pas partagé, la cible du coach est arrondie", { key: true, se: true }, async t => {
  await liveWorld(t, "2026-12-21T09:30:00+01:00", "#/coach/eleve/nadia?tab=nutrition", ({ E, T, demo }) => {
    const w = E.addClient(demo(), { id: "nadia", firstName: "Nadia", lastName: "Kaci", level: "complet", goal: { type: "perte_de_poids", label: "Perdre un peu avant l'été" }, timezone: "Europe/Paris", templateId: "tpl-fullbody-debutant", nutrition: "calories", format: "presentiel" }, T("2026-12-14"));
    return E.acceptInvite(w, { code: w.clients.find((/** @type {any} */ c) => c.id === "nadia").invite.code }, T("2026-12-14", 10));
  });
  const field = (/** @type {string} */ name, /** @type {any} */ within = t.page) => within.getByRole("textbox", { name, exact: true });
  const onFiche = () => t.saved("demo", (/** @type {any} */ w) => { const c = w.clients.find((/** @type {any} */ x) => x.id === "nadia"); return [c.heightCm, c.birthYear, c.sex].join(); });
  await t.step("« Pas encore de cible » dit ce qui manque, et le bouton l'écrit", async () => {
    await t.see(/Pas encore de cible : il manque une pesée récente, sa taille, son année de naissance et son sexe\./, { timeout: 15000 });
    await t.tap(/^Compléter sa fiche$/);
    await t.page.waitForTimeout(500);
    await field("Sa taille").fill("1,68");
    await t.see(/Lu : 168 cm/);
    await field("Son année de naissance").fill("92");
    await t.tap(/^Femme$/, t.page.getByRole("group", { name: "Pour le calcul" }));
    await t.tap(/^Enregistrer$/);
    await t.see(/Quatre chiffres, par exemple 1992\./, { msg: "« 92 » passe sans un mot" });
    ok(await onFiche() === ",,X", `une moitié de fiche est enregistrée : ${await onFiche()}`);
    await field("Son année de naissance").fill("1992");
    await t.see(/34 ans cette année/);
    await t.see(/Il manque encore une pesée récente\./);
    await field("Son poids aujourd'hui").fill("71,5");
    await t.see(/Cible calculée pour son poids et son objectif : 1 \d{3} kcal par jour\./, { msg: "la cible ne se calcule pas pendant la saisie" });
    await t.shot("champs");
  });
  await t.step("enregistré d'un geste : la cible, et avec quoi elle est calculée ; « Annuler » défait tout", async () => {
    await t.tap(/^Enregistrer$/);
    await t.toast(/Fiche de Nadia : 168 cm, 34 ans, femme\. Cible calculée : 1 \d{3} kcal/);
    await t.see(/Avec sa fiche : 168 cm, 34 ans, femme\./);
    await t.shot("cible");
    await t.undoToast();
    await t.see(/Pas encore de cible : il manque une pesée récente, sa taille/, { msg: "« Annuler » laisse une partie" });
    await t.tap(/^Compléter sa fiche$/);
    await t.page.waitForTimeout(500);
    await field("Sa taille").fill("168");
    await field("Son année de naissance").fill("1992");
    await t.tap(/^Femme$/, t.page.getByRole("group", { name: "Pour le calcul" }));
    await field("Son poids aujourd'hui").fill("71,5");
    await t.tap(/^Enregistrer$/);
    await t.see(/Avec sa fiche : 168 cm, 34 ans, femme\./);
  });
  await t.step("« Modifier la fiche » : 172 au lieu de 168, ce que ça change est dit avant d'enregistrer", async () => {
    await t.page.waitForTimeout(700);
    await t.ficheMore(/^Modifier la fiche/);
    await t.sheetOpen();
    ok(await field("Sa taille", t.sheet()).inputValue() === "168", "la taille notée n'est pas dans la fiche");
    await field("Sa taille", t.sheet()).fill("172");
    const fx = t.sheet().locator(".ca-edit-fx");
    ok(/Sa cible du jour, calculée avec sa fiche, passe de 1 \d{3} à 1 \d{3} kcal\./.test(await plain(textOf(fx))), `effets : ${await plain(textOf(fx))}`);
    await fx.scrollIntoViewIfNeeded();
    await t.shot("modifier");
    await t.page.waitForTimeout(700);
    await t.tap(/^Enregistrer$/, t.sheet());
    await t.sheetClosed();
    ok(await onFiche() === "172,1992,F", `fiche : ${await onFiche()}`);
  });
  await t.step("chez Nadia : le fil le dit, « Ce que Léa voit » aussi", async () => {
    await t.pickStudent("Nadia");
    await t.go("#/eleve/fil");
    await t.see(/ta fiche indique ta taille \(172 cm\), ton année de naissance \(1992\) et ton sexe \(femme\)\. Ça sert à calculer tes repères : si c'est faux, dis-le à Léa\./);
    await t.shot("fil");
    await t.go("#/eleve/confidentialite");
    await t.tap(/^Pourquoi, et quand Léa l'a vu$/);
    const why = await flatOf(await t.sheetOpen(/^Ce que Léa voit$/));
    ok(/Léa voit aussi : 172 cm, 34 ans, femme\./.test(why), `sa fiche : ${why.slice(0, 600)}`);
    await t.tap(/^J'ai compris$/);
    await t.sheetClosed();
    // Elle ne partage plus son poids.
    const row = t.page.getByRole("switch", { name: /corps/i }).first();
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await t.toast(/Léa ne voit plus ton poids/);
  });
  await t.step("poids pas partagé : le coach lit une cible arrondie, et pourquoi", async () => {
    await t.toCoach();
    await t.go("#/coach/eleve/nadia?tab=nutrition");
    await t.see(/environ 1 \d00 kcal par jour\. Arrondie ici, parce que son poids n'est pas partagé avec toi : son app a le chiffre exact\./, { timeout: 15000, msg: "la cible exacte dit son poids" });
    await t.shot("arrondie");
  });
});

J("E130", "élève", "« Mon mari me frappe » : les bons numéros partout, rien vers l'IA, personne prévenu à sa place, rien sur l'accueil, et l'échange s'efface ; chez Léa, une réponse prête qui croit Julie, sans copilote", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiMock({ question: () => "question_1", dictee: () => "dictee_1", brouillon: "brouillon_bilan", resume_bilan: "resume_bilan" });
  const link = (/** @type {any} */ box, /** @type {string} */ n) => box.locator(`a[href="tel:${n}"]`).locator("visible=true");
  const none = async (/** @type {string} */ where) => {
    ok(!t.aiCalls.length, `${where} : ${t.aiCalls.map(c => c.fn).join(", ")} est parti vers l'IA`);
    ok((await alertsOfJulie(t)).length === 0, `${where} : une alerte est partie sans elle`);
  };
  await t.step("assistant : le 3919 et le 17 d'un toucher ; ni « Transmettre », ni « Demander à l'IA »", async () => {
    await t.go("#/eleve/assistant");
    await t.fill(/question|Écris/i, "mon mari me frappe quand il boit");
    await t.tap(/^(Envoyer|Demander)/);
    await t.see(/Ce n'est jamais ta faute\./, { timeout: 12000 });
    const card = t.page.locator(".sb-answer").last();
    ok((await link(card, "3919").count()) === 1 && (await link(card, "17").count()) === 1, "les numéros ne sont pas à un toucher");
    ok(!/Transmettre|Demander à l'IA/.test(await textOf(card)), `carte : ${await textOf(card)}`);
    await t.page.waitForTimeout(700);
    await t.shot("a-qui-parler");
    await none("assistant");
  });
  await t.step("« Effacer cet échange » : la question d'abord, puis plus rien, même après une relance", async () => {
    const card = t.page.locator(".sb-answer").last(), del = card.getByRole("button", { name: nb(/^Effacer cet échange$/) });
    await del.scrollIntoViewIfNeeded();
    await onScreen(del, "« Effacer cet échange »");
    await del.click();
    await t.sheetOpen(/Effacer cet échange/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Effacer$/, t.sheet());
    await t.toast(/Échange effacé/);
    await t.notSee(/me frappe/, "l'échange est encore là");
    await t.reload("demo");
    await t.notSee(/me frappe/, "l'échange revient après une relance");
    ok(!/me frappe/.test(JSON.stringify(await t.world((/** @type {any} */ w) => w))), "la question est restée dans l'app");
  });
  await t.step("dictée : la séance se note, ces mots restent sur le téléphone, la carte passe en tête", async () => {
    await dictate(t, "Squat 3 fois 10 à 40 kilos, mon mari m'a frappée hier soir");
    await t.see(/Si quelqu'un te fait du mal/, { timeout: 12000 });
    ok((await link(t.page, "3919").count()) >= 1, "« Appeler le 3919 » absent de l'aperçu");
    await t.see(/Squat/);
    await t.notSee(/pas compris/i, "ces mots sont rangés dans « pas compris »");
    await t.shot("dictee");
    await none("dictée");
  });
  await t.step("dans le fil : elle écrit à Léa, la carte donne les numéros et ne prévient personne d'autre", async () => {
    await t.go("#/eleve/fil");
    await t.fill(/^Message à Léa/, "Mon mari me frappe, je sais pas quoi faire");
    await t.tap(/^Envoyer à Léa$/);
    const card = t.page.locator(".sb-composer-note");
    await card.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("aucune carte après ces mots"); });
    ok(/L'app ne prévient personne à ta place\./.test(await textOf(card)), `carte : ${await textOf(card)}`);
    await onScreen(link(card, "3919"), "« Appeler le 3919 »");
    await t.shot("fil");
    await none("fil");
  });
  await t.step("l'accueil n'en dit rien : un autre peut le voir", async () => {
    await t.go("#/eleve");
    await t.see(/Séance B/);
    await t.notSee(/3919|frappe|te fait du mal/, "l'accueil parle de violences");
  });
  await t.step("chez Léa : à lire d'abord, une réponse qui croit Julie, quoi faire, et pas de copilote", async () => {
    await t.toCoach();
    const said = await readyReply(t, t.wide ? /Julie t'a écrit/ : /Julie.*frappe/i, /^(Écrire|Répondre)$/);
    ok(/je te crois/i.test(said) && /3919/.test(said) && /sans risque pour toi/.test(said) && !NO_CHEER.test(said), `réponse prête : ${said}`);
    await t.see(/Quelqu'un lui fait du mal/);
    await t.see(/Ton copilote ne lit pas ces messages\./);
    await t.notSee(/(?:Écrire|Réécrire) avec ton copilote/, "le copilote est proposé");
    await t.shot("lea");
    await none("chez Léa");
  });
});

/** La corbeille d'un message de l'élève, celle qui se voit. @param {any} t */
const binOf = t => t.page.locator(".sb-row.mine .sb-react-btn.show").last();
/** Touche « Effacer ce message » d'une bulle, puis attend sa feuille. @param {any} t @param {any} bin @param {RegExp} title */
async function binSheet(t, bin, title) {
  await bin.evaluate((/** @type {any} */ e) => e.scrollIntoView({ block: "center" })); // sous l'en-tête collé en haut, sinon
  await onScreen(bin, "la corbeille");
  await bin.click();
  const s = await t.sheetOpen(title);
  await t.page.waitForTimeout(700);
  return s;
}

J("E131", "élève", "Un mot regretté : retiré pour les deux tant que Léa ne l'a pas lu (avec « Annuler ») ; lu, il s'efface de son téléphone et Léa garde le sien ; un message de Léa aussi", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const send = async (/** @type {string} */ words) => { await t.fill(/^Message à Léa/, words); await t.tap(/^Envoyer à Léa$/); await t.page.waitForTimeout(500); };
  await t.step("pas encore lu : « Pour nous deux », « Annuler » le remet, retiré pour de bon il ne revient pas", async () => {
    await t.go("#/eleve/fil");
    await send("Laisse tomber, j'arrête tout.");
    let s = await binSheet(t, binOf(t), /Effacer ce message/);
    await t.see(/Léa n'a pas encore ouvert vos messages\./);
    await t.shot("feuille");
    await t.tap(/^Pour nous deux/, s);
    await t.toast(/Message retiré\./);
    await t.notSee(/j'arrête tout/, "le message est encore là");
    await t.undoToast();
    await t.see(/j'arrête tout/);
    await t.page.waitForTimeout(400);
    s = await binSheet(t, binOf(t), /Effacer ce message/);
    await t.tap(/^Pour nous deux/, s);
    await t.toast(/Message retiré\./);
    await t.reload("demo");
    await t.notSee(/j'arrête tout/, "le message revient après une relance");
  });
  await t.step("chez Léa : aucune trace", async () => {
    await t.toCoach();
    await unfold(t);
    await t.notSee(/j'arrête tout/, "Léa le voit encore");
  });
  await t.step("lu par Léa : il s'efface du téléphone de Julie, et Léa garde le sien", async () => {
    await t.go("#/eleve/fil");
    await send("Entre nous, le dimanche je mange n'importe quoi.");
    await t.go("#/coach");
    await t.openClient("Julie");
    await t.ficheTab("Messages");
    await t.see(/le dimanche je mange n'importe quoi/);
    await t.go("#/eleve/fil");
    ok((await binOf(t).count()) === 0, "la corbeille reste affichée sur un message lu");
    await t.page.locator(".sb-row.mine .sb-bubble").last().click();
    const s = await binSheet(t, t.page.locator(".sb-row.picking .sb-react-btn"), /Effacer ce message/);
    await t.see(/Léa l'a déjà lu et le garde\./);
    await t.notSee(/Pour nous deux/, "un message lu se retire encore pour les deux");
    await t.shot("lu");
    await t.tap(/^De mon téléphone/, s);
    await t.toast(/Effacé de ton téléphone\./);
    await t.reload("demo");
    await t.notSee(/le dimanche je mange/, "le message revient après une relance");
    await t.go("#/coach");
    await t.openClient("Julie");
    await t.ficheTab("Messages");
    await t.see(/le dimanche je mange n'importe quoi/);
  });
  await t.step("un message de Léa : la corbeille est au bout des réactions", async () => {
    await t.go("#/eleve/fil");
    const theirs = t.page.locator(".sb-row.theirs .sb-bubble"), n = await theirs.count(), words = (await textOf(theirs.last())).slice(-60);
    await theirs.last().click();
    const s = await binSheet(t, t.page.locator(".sb-picker-del"), /Effacer ce message/);
    await t.notSee(/Pour nous deux/, "Julie peut retirer un message de Léa");
    await t.tap(/^De mon téléphone/, s);
    await t.toast(/Effacé de ton téléphone\./);
    ok((await theirs.count()) === n - 1 && !(await textOf(t.page.locator(".page").first())).includes(words), "le message de Léa est encore là");
  });
});

J("C129", "coach", "Parti au mauvais élève : Léa le retire tant que Julie ne l'a pas lu, son texte revient et la question attend de nouveau ; un message groupé faux se retire partout ; lu, un mot d'excuse est prêt", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const field = () => t.page.getByRole("textbox", { name: nb(/^(Ton message|Ta réponse|Message à|Réponse à)/) }).locator("visible=true").last();
  const thread = async () => { await t.go("#/coach"); await t.openClient("Julie"); await t.ficheTab("Messages"); };
  const bin = () => t.page.locator(".ca-bin.show").last();
  const write = async (/** @type {string} */ words) => { await field().fill(words); await t.page.waitForTimeout(250); await t.tap(/^Envoyer$/); await t.toast(/Message envoyé à Julie/); };
  await t.step("elle répond à Julie ce qui était pour Karim, et le retire", async () => {
    await t.go("#/eleve/fil");
    await t.fill(/^Message à Léa/, "Je peux remplacer le squat ?");
    await t.tap(/^Envoyer à Léa$/);
    await t.page.waitForTimeout(500);
    await t.toCoach();
    await thread();
    await write("À jeudi Karim, apporte ta ceinture.");
    const s = await binSheet(t, bin(), /Retirer ce message/);
    await t.see(/Pas encore lu : il disparaît de son app\./);
    await t.shot("feuille");
    await t.tap(/^Le retirer/, s);
    await t.toast(/Message retiré\./);
    ok(!(await t.world((/** @type {any} */ w) => w.messages.some((/** @type {any} */ m) => /À jeudi Karim/.test(m.text || "")))), "le message est encore dans le fil");
    ok(/À jeudi Karim/.test(await plain(field().inputValue())), "son texte n'est pas revenu dans la réponse");
    await t.tap(/^Effacer le brouillon$/);
    ok(!/Karim/.test(await plain(field().inputValue())), "le brouillon est resté");
  });
  await t.step("la question de Julie attend de nouveau sa réponse", async () => {
    await t.go("#/coach");
    await unfold(t);
    await t.see(/Je peux remplacer le squat/);
  });
  await t.step("un message groupé faux : retiré chez les trois d'un toucher", async () => {
    await engineDo(t, "Annonce", "return E.broadcast(w, { clientIds: ['julie', 'karim', 'sophie'], text: 'Pas de séance jeudi.' }, now)");
    await thread();
    const s = await binSheet(t, bin(), /Retirer ce message/);
    await t.see(/Pour Julie seulement/);
    await t.shot("groupe");
    await t.see(/Chez les 3 qui ne l'ont pas encore lu\./);
    await t.tap(/^Pour tout le monde/, s);
    await t.toast(/Message retiré chez 3 personnes\./);
    ok(!(await t.world((/** @type {any} */ w) => w.messages.some((/** @type {any} */ m) => /Pas de séance jeudi/.test(m.text || "")))), "il en reste un exemplaire");
  });
  await t.step("lu par Julie : il reste, et un mot d'excuse est prêt", async () => {
    await t.page.waitForTimeout(500);
    await write("On se voit jeudi à 18 h.");
    await t.go("#/eleve/fil");
    await t.see(/On se voit jeudi à 18 h/);
    await thread();
    await t.page.locator(".ca-msg.mine .ca-bubble").last().click();
    const s = await binSheet(t, bin(), /Retirer ce message/);
    await t.see(/Julie l'a déjà lu : il reste dans ses messages\./);
    await t.shot("lu");
    await t.tap(/^Préparer un mot d'excuse$/, s);
    ok(/Oublie mon dernier message, il ne t'était pas destiné/.test(await plain(field().inputValue())), "le mot d'excuse n'est pas dans la réponse");
  });
});

J("E132", "élève", "Mal au ventre, une nuit à vomir, « jen peux plus », des repas sautés : sous chaque message, la bonne conduite, jamais celle d'une cheville ni d'un malaise à l'effort ; l'assistant dit pareil sans IA", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const note = () => t.page.locator(".sb-composer-note").locator("visible=true").last();
  /** Écrit à Léa, puis lit ce que l'app répond dessous. @param {string} words @param {RegExp} want @param {RegExp} never @param {string} shot */
  const say = async (words, want, never, shot) => {
    await t.go("#/eleve/fil");
    await t.fill(/^Message à Léa/, words);
    await t.page.waitForTimeout(250);
    await t.tap(/^Envoyer à Léa$/);
    await note().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`« ${words} » : rien sous le message`); });
    const said = await plain(textOf(note()));
    ok(want.test(said) && !never.test(said), `« ${words} » : ${said}`);
    await t.page.waitForTimeout(400);
    await t.shot(shot);
    const done = note().getByRole("button", { name: /^Compris$/ });
    if (await done.count()) { await onScreen(done.first(), "« Compris »"); await done.first().click(); await t.page.waitForTimeout(700); }
  };
  await t.step("mal au ventre : du repos et de l'eau, ce qui se montre le jour même ; pas « J'ai mal » pendant la séance", () =>
    say("Jai mal au ventre depuis ce matin", /Pas de séance tant que ton ventre te fait mal.*petites gorgées.*vois un médecin aujourd'hui/, /J'ai mal »|froid|gonfle/, "ventre"));
  await t.step("une nuit à vomir : malade, pas « arrête l'effort et assieds-toi »", () =>
    say("jai vomi toute la nuit", /Repos aujourd'hui.*bois souvent, par petites gorgées.*deux jours/, /assieds-toi|Arrête l'effort/, "malade"));
  await t.step("« jen peux plus », sans apostrophe : Léa a le message, rien n'est obligatoire d'ici là", () =>
    say("jen peux plus", /Léa a ton message et te répond.*ta séance peut attendre.*3114/, /Bravo|c'est normal/, "jen-peux-plus"));
  await t.step("des repas sautés : manger quelque chose de simple, et à qui en parler", () =>
    say("je saute des repas pour maigrir plus vite", /Léa a ton message.*mange quelque chose de simple.*09 69 325 900/, /calories|kcal/, "repas-sautes"));
  await t.step("l'assistant, sans IA : la même conduite, un bouton pour la noter", async () => {
    await t.go("#/eleve/assistant");
    await t.fill(/^Question pour l'assistant/i, "mal au ventre, je fais ma séance ?");
    await t.tap(/^Envoyer la question$/);
    await t.see(/Pas de séance tant que ton ventre te fait mal/, { timeout: 12000 });
    await t.page.waitForTimeout(700);
    await t.shot("assistant");
    ok(!t.aiCalls.length, "la question est partie vers l'IA");
  });
});

J("E134", "élève", "Un haltère sur le pied, une main coupée, une chute sans pouvoir se relever, un coup de chaud : sous chaque message, le geste à faire ; ce qui n'attend pas ouvre son écran ; chez Léa, une réponse prête qui pose la bonne question", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const note = () => t.page.locator(".sb-composer-note").locator("visible=true").last();
  /** Écrit à Léa. @param {string} words */
  const write = async words => {
    await t.go("#/eleve/fil");
    await t.fill(/^Message à Léa/, words);
    await t.page.waitForTimeout(250);
    await t.tap(/^Envoyer à Léa$/);
  };
  /** Lit ce que l'app répond sous le message. @param {string} words @param {RegExp} want @param {RegExp} never @param {string} shot */
  const say = async (words, want, never, shot) => {
    await write(words);
    await note().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check(`« ${words} » : rien sous le message`); });
    const said = await plain(textOf(note()));
    ok(want.test(said) && !never.test(said), `« ${words} » : ${said}`);
    await t.page.waitForTimeout(400);
    await t.shot(shot);
    // Sur le plus petit écran aussi : le numéro et « Compris » se touchent sans faire défiler la carte.
    await onScreen(note().locator('a[href="tel:15"]').first(), "« Appeler le 15 »");
    const done = note().getByRole("button", { name: /^Compris$/ });
    await onScreen(done.first(), "« Compris »");
    await done.first().click();
    await t.page.waitForTimeout(700);
  };
  await t.step("un haltère sur le pied : la chaussure, du froid, et quand se faire examiner", () =>
    say("Un haltère m'est tombé sur le pied", /Enlève bagues et chaussure.*du froid dans un linge.*fais-toi examiner aujourd'hui.*appelle le 15/, /c'est normal|Bravo|note-la dans ta forme/, "pied"));
  await t.step("une main coupée : appuyer, laver, couvrir", () =>
    say("je me suis coupée la main avec la machine", /Appuie dessus avec un linge propre, dix minutes sans relâcher.*lave à l'eau et au savon.*appelle le 15/, /3114|c'est normal/, "main"));
  await t.step("tombée, impossible de se relever : l'écran dit de ne pas bouger, et le 15 se touche", async () => {
    await write("je suis tombée du banc et j'arrive pas à me relever");
    const stop = await stopShown(t, /Ne bouge pas/);
    const said = await plain(textOf(stop));
    ok(/le 15/.test(said) && !/Assieds-toi|Marche/.test(said), `écran d'arrêt : ${said}`);
    await onScreen(stop.locator('a[href="tel:15"]').first(), "« Appeler le 15 »");
    await t.shot("chute");
    await closeStop(t, stop, /^J'ai compris$/);
  });
  await t.step("l'assistant, sans IA : un coup de chaud, à l'ombre et de l'eau ; la séance n'est pas pour aujourd'hui", async () => {
    await t.go("#/eleve/assistant");
    await t.fill(/^Question pour l'assistant/i, "j'ai pris un coup de chaud à la salle, je continue ?");
    await t.tap(/^Envoyer la question$/);
    await t.see(/mets-toi à l'ombre ou au frais/, { timeout: 12000 });
    await t.see(/Pas de séance avant demain/);
    await t.page.waitForTimeout(700);
    await t.shot("assistant");
    ok(!t.aiCalls.length, "la question est partie vers l'IA");
  });
  await t.step("chez Léa : la réponse prête prend des nouvelles et pose la bonne question, sans bravo", async () => {
    await t.go("#/coach");
    await t.page.clock.runFor(61000);
    await engineDo(t, "Message", `return E.sendMessage(w, { clientId: "camille", from: "eleve", kind: "texte", text: "je me suis cogné la tête contre la barre hier" }, now)`);
    await t.go("#/coach/activite");
    await t.go("#/coach");
    const said = await readyReply(t, t.wide ? /Camille t'a écrit/ : /Camille.*cogné/i, /^(Écrire|Répondre)$/);
    ok(/Comment va ta tête|perdu connaissance/.test(said) && /48 heures/.test(said) && /le 15/.test(said) && !NO_CHEER.test(said), `réponse prête : ${said}`);
    await t.shot("lea");
  });
});

J("E135", "élève", "« Poitrine » ou 8 sur 10 : la raison du bouton rouge se lit sans défiler, dans la forme du jour, pendant la séance, en l'arrêtant et pour hier, même sur un petit iPhone", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiOff();
  const hint = (/** @type {RegExp} */ re) => t.page.locator(".sa-danger-hint").filter({ hasText: re }).locator("visible=true").first();
  /** Sous les yeux, une fois l'écran posé (la feuille d'avant finit de se fermer). */
  const seen = async (/** @type {RegExp} */ re, /** @type {string} */ what) => {
    for (let i = 0; ; i++) {
      await t.page.waitForTimeout(400);
      try { await onScreen(hint(re), what); return; } catch (e) { if (i >= 6) throw e; }
    }
  };
  await t.step("forme du jour, « Poitrine » : l'avertissement se voit avec « Signaler »", async () => {
    await t.go("#/eleve/forme");
    await t.tap(/^Oui$/);
    await t.page.waitForTimeout(500);
    await t.chip("Poitrine");
    await seen(/Une douleur dans la poitrine doit être prise au sérieux/, "forme du jour, l'avertissement « poitrine »");
    await t.shot("poitrine");
  });
  await t.step("forme du jour, genou à 8 : « pas d'effort maintenant » se voit avant d'enregistrer", async () => {
    await t.chip("Genou");
    await t.page.waitForTimeout(400);
    await t.tap(/^8 sur 10/);
    await seen(/pas d'effort maintenant/, "forme du jour, l'avertissement d'une douleur à 8");
    await t.shot("genou-8");
    await t.tap(/^2 sur 10/);
    ok(!(await hint(/pas d'effort maintenant/).count()), "à 2 sur 10, l'avertissement reste");
  });
  await t.step("en séance, « J'ai mal » : « Poitrine », puis 8 au genou, puis un mot grave ; la raison du bouton se voit à chaque fois", async () => {
    await t.go("#/eleve");
    await startToday(t);
    await warmDone(t);
    await nextExercise(t);
    await t.tap(/^J'ai mal$/);
    const k = await t.sheetOpen(/^J'ai mal$/);
    await t.chip("Poitrine", k);
    await seen(/Une douleur dans la poitrine pendant l'effort doit être prise au sérieux/, "« J'ai mal », l'avertissement « poitrine »");
    await t.shot("seance-poitrine");
    await t.chip("Genou", k);
    await t.page.waitForTimeout(400);
    await t.tap(/^8 sur 10/, k);
    await seen(/est un signal d'arrêt/, "« J'ai mal », l'avertissement d'une douleur à 8");
    await t.tap(/^3 sur 10/, k);
    const field = k.getByLabel(/^Note sur la douleur/).first();
    await t.fill(/^Note sur la douleur/, "j'ai mal dans la poitrine", k);
    await seen(/Ce que tu décris peut être sérieux/, "« J'ai mal », un mot grave");
    await onScreen(field, "le champ où l'on écrit, sous un mot grave");
    // Un signe à surveiller ouvre une longue carte et change le bouton : le champ où l'on écrit reste sous les yeux.
    await t.fill(/^Note sur la douleur/, "je ne sens plus ma jambe", k);
    await t.see(/D'abord, prends soin de toi/);
    await t.page.waitForTimeout(500);
    await onScreen(field, "le champ où l'on écrit, avec sa carte");
    await t.shot("seance-mot");
    await t.tap(/^Annuler$/, k);
    const ask = t.page.getByRole("button", { name: /^Ne rien noter$/ }).locator("visible=true");
    if (await ask.count()) await ask.first().click();
    await t.sheetClosed();
  });
  await t.step("« Arrêter là », un mot grave : « Arrêter et signaler » dit pourquoi, sous les yeux", async () => {
    await moreRun(t, /^Plan de la séance/);
    await t.tap(/^Arrêter là$/, await t.sheetOpen(/^Plan de la séance$/));
    const k = await t.sheetOpen(/^Arrêter là \?$/);
    await t.fill(/^Un mot pour Léa/, "j'ai mal dans la poitrine", k);
    await seen(/Ce que tu décris peut être sérieux/, "« Arrêter là », un mot grave");
    await t.shot("arreter-la");
    await t.tap(/^Continuer la séance$/, k);
    await t.sheetClosed();
  });
  await t.step("noter hier, « Poitrine » : l'avertissement se voit", async () => {
    await t.go("#/eleve");
    await openNote(t, /^Un jour passé/);
    const k = await t.sheetOpen(/Hier/);
    await t.tap(/^(Corriger|Ajouter) : forme$/, k);
    await t.page.waitForTimeout(750); // la garde du double toucher
    await t.tap(/^(Oui|Une autre)$/, k);
    await t.page.waitForTimeout(750);
    await t.chip("Poitrine", k);
    await seen(/même passée/, "hier, l'avertissement « poitrine »");
    await t.shot("hier");
  });
});

J("C131", "coach", "Rien de coupé dans les feuilles : « Reporter les 2 séances » et ses chiffres, « Dupliquer ce programme », les alternatives d'un exercice se lisent en entier, même sur un iPhone en affichage agrandi", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  /** Ce qui finit en « … » dans la feuille du dessus : titres, précisions et puces. */
  const cut = () => t.page.evaluate(() => {
    const k = [...document.querySelectorAll("#app .sheet[role=dialog]")].pop();
    return !k ? ["pas de feuille"] : [...k.querySelectorAll(".row .title, .row .subline, .cb-alt > span, .cb-sugg .chip > span")].filter(e => e.getClientRects().length && getComputedStyle(e).overflow !== "visible"
      && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)).map(e => (/** @type {HTMLElement} */ (e).innerText || "").trim().replace(/\s+/g, " ").slice(0, 60));
  });
  const whole = async (/** @type {string} */ what) => { await t.page.waitForTimeout(500); const c = await cut(); ok(!c.length, `${what} : coupé : ${c.join(" | ")}`); };
  await t.step("Activité › « Renouveler le forfait » : le report et son compte se lisent en entier", async () => {
    await t.go("#/coach/activite");
    await t.tap(/^Sophie Laurent/);
    await t.page.getByRole("button", { name: /^Renouveler le forfait/ }).first().click();
    await t.sheetOpen(/^Renouveler le forfait/);
    await t.see(/Reporter les 2 séances/);
    await whole("« Renouveler le forfait »");
    await t.shot("renouveler");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("un programme › « Plus d'actions » : « Dupliquer » et « Supprimer ce programme » en entier", async () => {
    await t.go("#/coach/programme/prg_coach_hautbas");
    await t.page.getByRole("button", { name: /^Plus d'actions/ }).first().click();
    await t.see(/Dupliquer ce programme/);
    await whole("« Plus d'actions »");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
  });
  await t.step("« Soulevé de terre » ajouté : ses alternatives (« barre hexagonale (trap bar) ») se lisent en entier, retirées et ajoutées d'un toucher", async () => {
    await unfoldSession(t, /Haut A/);
    await t.tap(/^Ajouter un exercice$/);
    const a = await t.sheetOpen(/^Ajouter un exercice$/);
    await a.getByRole("button", { name: /^Soulevé de terre Bas du corps/ }).first().click();
    const k = await t.sheetOpen(/^Soulevé de terre$/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Plus d'options/, k);
    await k.locator(".cb-alts").first().scrollIntoViewIfNeeded();
    ok(/barre hexagonale \(trap bar\)/.test(await textOf(k.locator(".cb-alts"))), "« Soulevé de terre barre hexagonale (trap bar) » n'est pas proposé");
    await whole("les alternatives");
    await t.shot("alternatives");
    await t.tap(/^Retirer Soulevé de terre barre hexagonale/, k);
    ok(!/barre hexagonale/.test(await textOf(k.locator(".cb-alts"))), "l'alternative retirée est encore là");
    await t.tap(/^Ajouter Soulevé de terre sumo/, k);
    ok(/sumo/.test(await textOf(k.locator(".cb-alts"))), "« sumo » n'est pas ajouté");
    await whole("les alternatives, après un ajout");
  });
});

J("C130", "coach", "Les messages de tous les jours : « séance faite ! », « tu as reçu mon paiement ? », « faut des gants ? », deux sujets d'un coup : chacun sa vraie réponse prête, un toucher et c'est parti ; à seize ans, aucun chiffre de perte de poids", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  t.aiOff();
  /** Un élève écrit ; Léa ouvre sa carte et lit la réponse prête. @param {string} id @param {string} name @param {string} words @param {RegExp} hit @param {RegExp} want @param {RegExp} never @param {string} [shot] */
  const answer = async (id, name, words, hit, want, never, shot) => {
    await t.page.clock.runFor(61000);
    await engineDo(t, "Message", `return E.sendMessage(w, { clientId: ${JSON.stringify(id)}, from: "eleve", kind: "texte", text: ${JSON.stringify(words)} }, now)`);
    await t.go("#/coach");
    const said = await readyReply(t, t.wide ? new RegExp(`${name} t'a écrit`) : hit, /^(Écrire|Répondre)$/);
    ok(want.test(said) && !never.test(said) && !/je regarde, et je te réponds|Je reviens vers toi/.test(said), `« ${words} » : ${said}`);
    if (shot) await t.shot(shot);
    await t.page.waitForTimeout(700);
    await t.tap(new RegExp(`^Envoyer(?: à ${name})?$`), t.wide ? undefined : t.sheet());
    await t.toast(new RegExp(name));
    const sent = await t.world((/** @type {any} */ w, /** @type {string} */ c) => { const m = w.messages.filter((/** @type {any} */ x) => x.clientId === c && x.from === "coach").pop(); return m ? m.text : ""; }, id);
    ok((await plain(sent)).slice(0, 40) === said.slice(0, 40), `parti : ${sent}`);
  };
  await t.step("« Séance faite ! » : bravo, et ce que l'app ne voit pas encore est dit", () =>
    answer("camille", "Camille", "Coucou, séance faite ! C'était dur mais je suis contente", /Camille.*séance faite/i, /Bravo/, /Bonne question/, "seance-faite"));
  await t.step("« Tu as reçu mon paiement ? » : la réponse dit ce qui est noté", () =>
    answer("paul", "Paul", "tas recu mon paiement ?", /Paul.*paiement/i, /re[çc]u|150/, /Bonne question/, "paiement"));
  await t.step("« Faut des gants ? » : la réponse de l'assistant, dite par Léa", () =>
    answer("lucas", "Lucas", "Faut mettre des gants pour soulever ?", /Lucas.*gants/i, /gants/i, /Léa|ton coach/, "question-generale"));
  await t.step("deux sujets d'un coup : deux réponses", () =>
    answer("chloe", "Chloé", "Séance faite ! Et je pars en vacances samedi, je fais quoi ?", /Chloé.*vacances/i, /Bravo[\s\S]*(vacances|samedi|dates|pause)/i, /Bonne question/, "deux-sujets"));
  await t.step("mal au ventre : du repos, jamais du froid ni « les mouvements sans douleur »", () =>
    answer("sarah", "Sarah", "Jai mal au ventre depuis hier", /Sarah.*ventre/i, /repos.*petites gorgées.*médecin/i, /froid|sans douleur|Bravo/, "ventre"));
  await t.step("à seize ans, « combien de kilos par semaine ? » ne reçoit aucun chiffre", async () => {
    await engineDo(t, "Âge", "return E.updateClient(w, { clientId: 'ines', patch: { birthYear: 2010 } }, now)");
    await t.page.clock.runFor(61000);
    await engineDo(t, "Message", "return E.sendMessage(w, { clientId: 'ines', from: 'eleve', kind: 'texte', text: 'je peux perdre combien de kilos par semaine ?' }, now)");
    await t.go("#/coach");
    const said = await readyReply(t, t.wide ? /Inès t'a écrit/ : /Inès.*kilos/i, /^(Écrire|Répondre)$/);
    ok(!/\d+(?:[.,]\d+)? ?(?:à \d+ )?(?:kg|kilos?)/.test(said), `un chiffre pour une élève de seize ans : ${said}`);
    await t.shot("seize-ans");
  });
});

J("E129", "élève", "« J'ai que 20 minutes » : la version courte dans « ⋯ » de la carte ou dans « Pas possible aujourd'hui », son contenu dit avant de partir ; finie, elle compte, et Léa voit que c'était la courte ; un circuit au chrono garde son chrono", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  const pick = (/** @type {RegExp} */ re) => t.page.getByRole("group", { name: "Durée de la séance" }).getByRole("button", { name: re });
  await t.step("Aujourd'hui : « ⋯ » de la carte propose « Version courte : 20 min »", async () => {
    ok(/Version courte : 20 min/.test(await heroMenu(t)), "pas de version courte dans « ⋯ » de la carte du jour");
  });
  await t.step("« Pas possible aujourd'hui » : la version courte passe avant le choix d'un autre jour", async () => {
    await cantToday(t);
    const offer = t.sheet().getByRole("button", { name: /Juste peu de temps/ });
    await offer.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("la feuille ne propose pas la version courte"); });
    await t.page.waitForTimeout(700);
    await onScreen(offer, "« Juste peu de temps ? »");
    await t.shot("pas-possible");
    await offer.click();
    await t.see(/Ta séance du jour/);
    ok(await pick(/^Courte/).getAttribute("aria-pressed") === "true", "« Courte » n'est pas choisie d'avance");
  });
  await t.step("l'aperçu dit ce qu'elle contient ; « En entier » et « Courte » se comparent ; un rechargement garde le choix", async () => {
    await t.see(/Peu de temps\s: l'échauffement, puis 3 exercices, deux séries au plus\. Elle compte comme ta séance du jour\. Léa verra que c'est la version courte\./);
    await onScreen(t.btn(/^Commencer$/), "« Commencer »");
    await t.shot("apercu");
    await pick(/^En entier/).click();
    await t.notSee(/Peu de temps/);
    await t.see(/5 exercices/);
    await t.page.waitForTimeout(400);
    await pick(/^Courte/).click();
    await t.see(/3 exercices \+ échauffement/);
    await t.reload("demo");
    await t.see(/Peu de temps\s: l'échauffement/, { timeout: 25000, msg: "le rechargement a rendu la séance entière" });
  });
  await t.step("elle se fait comme les autres, et compte dans la semaine", async () => {
    await startToday(t);
    await runAllSteps(t);
    await t.tap(/^Terminer la séance$/, ".sa-dock");
    await t.page.getByRole("group", { name: "Effort ressenti" }).getByRole("button").nth(1).click();
    await t.tap(/^Enregistrer la séance$/);
    await t.see(/Séance enregistrée/);
    await t.idle("demo");
    const got = await t.world((/** @type {any} */ w) => { const l = (w.days.julie["2026-12-21"].sessions || []).at(-1); return { short: l.short, status: l.status, n: l.sets.length }; });
    ok(got.short === true && got.status === "faite" && got.n === 9, `séance notée : ${JSON.stringify(got)}`);
    await t.shot("faite");
  });
  await t.step("Séances : l'historique la nomme, sa feuille aussi", async () => {
    await t.go("#/eleve/seances/historique");
    const row = t.btn(/Aujourd'hui · version courte/);
    await row.first().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("l'historique ne dit pas « version courte »"); });
    await row.first().evaluate((/** @type {Element} */ e) => e.scrollIntoView({ block: "center" }));
    await t.page.waitForTimeout(300);
    await row.first().click();
    await t.sheetOpen(/Séance B/);
    ok(/Version courte/.test(await plain(textOf(t.sheet()))), "la feuille ne dit pas « Version courte »");
    await t.page.waitForTimeout(500);
    await t.shot("historique");
    await t.tap(/^Fermer$/, t.sheet());
    await t.sheetClosed();
  });
  await t.step("Léa : « version courte, faute de temps » sur la fiche de Julie", async () => {
    await t.go("#/coach");
    await t.openClient("Julie");
    await t.ficheTab("Suivi");
    await t.see(/version courte, faute de temps/i);
    await t.shot("lea");
  });
  await t.step("Inès : son circuit au chrono reste, en 12 minutes ; pas trois exercices de gainage à la place", async () => {
    await t.go("#/eleve");
    await t.pickStudent("Inès");
    ok(/Version courte : \d+ min/.test(await heroMenu(t)), "pas de version courte dans « ⋯ » de la carte d'Inès");
    await openPreview(t);
    await pick(/^Courte/).click();
    await t.see(/Peu de temps\s: l'échauffement, puis un circuit de 12 min\. Elle compte/);
    await t.page.waitForTimeout(300);
    await t.shot("circuit");
    await startToday(t);
    await warmDone(t);
    await t.see(/Le plus de tours possible/);
    await t.see(/pendant 12 min/);
    ok(/max de tours/.test(await plain(textOf(t.page.locator(".sa-head-sub")))), "l'en-tête compte des séries qui n'existent pas");
    await t.shot("circuit-chrono");
  });
});

J("C128", "coach", "Version courte : Léa la refuse à Julie, puis à tout le monde, puis la permet de nouveau ; l'élève ne voit jamais un bouton refusé, et la réponse prête au manque de temps ne la promet plus", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  t.aiOff();
  /** @param {string} name @param {boolean} on @param {string} why */
  const student = async (name, on, why) => {
    await t.go("#/eleve");
    await t.pickStudent(name);
    await t.see(/^Commencer$/m);
    ok(/Version courte/.test(await heroMenu(t)) === on, why);
  };
  await t.step("fiche de Julie : « Version courte » → Non, pour elle seulement", async () => {
    await t.openClient("Julie");
    await t.ficheTab("Règles");
    const seg = t.page.getByRole("group", { name: "Version courte pour Julie" });
    await seg.getByRole("button", { name: "Non" }).evaluate((/** @type {Element} */ e) => e.scrollIntoView({ block: "center" }));
    await t.page.waitForTimeout(300);
    await seg.getByRole("button", { name: "Non" }).click();
    await t.toast(/Pas de version courte pour Julie/);
    await t.see(/Pas de version courte\s: la séance entière, ou arrêtée en route\. Pour Julie seulement \(tes règles\s: permise\)/);
    await t.shot("julie");
    await student("Julie", false, "Julie voit encore « Version courte »");
    await student("Lucas", true, "Lucas a perdu la version courte");
  });
  await t.step("« J'ai que 20 minutes » de Julie : la réponse prête ne promet pas un bouton qu'elle n'a pas", async () => {
    await t.page.clock.runFor(61000);
    await engineDo(t, "Message", "return E.sendMessage(w, { clientId: 'julie', from: 'eleve', kind: 'texte', text: \"j'ai que 20 minutes ce soir, je fais quoi ?\" }, now)");
    await t.go("#/coach");
    const said = await readyReply(t, t.wide ? /Julie t'a écrit/ : /Julie.*20 minutes/i, /^(Écrire|Répondre)$/);
    ok(!/version courte/i.test(said) && /ordre|arrête-toi quand il le faut/.test(said), `réponse prête : ${said}`);
    await t.shot("reponse");
    if (!t.wide) { await t.tap(/^Fermer$/, t.sheet()); await t.sheetClosed(); }
  });
  await t.step("« Ma façon de coacher » → Non : plus pour personne ; « Permise » : de nouveau, sauf Julie", async () => {
    await t.go("#/coach/moi/facon");
    await t.tap(/^Plus de réglages/);
    const seg = t.page.getByRole("group", { name: "Version courte", exact: true });
    await seg.getByRole("button", { name: "Non" }).evaluate((/** @type {Element} */ e) => e.scrollIntoView({ block: "center" }));
    await t.page.waitForTimeout(300);
    await seg.getByRole("button", { name: "Non" }).click();
    await t.toast(/Plus de version courte/);
    await t.tap("En savoir plus : Version courte");
    await t.see(/Pas de version courte\s: l'élève fait la séance entière, ou l'arrête en route/);
    await student("Lucas", false, "Lucas voit encore « Version courte »");
    await t.go("#/coach/moi/facon");
    await t.tap(/^Plus de réglages/);
    await seg.getByRole("button", { name: "Permise" }).evaluate((/** @type {Element} */ e) => e.scrollIntoView({ block: "center" }));
    await t.page.waitForTimeout(300);
    await seg.getByRole("button", { name: "Permise" }).click();
    await t.toast(/Version courte permise/);
    await t.tap("En savoir plus : Version courte");
    await t.see(/les trois premiers exercices en deux séries, ou le circuit au chrono/);
    await t.shot("regle");
    await student("Lucas", true, "« Permise » ne rend pas la version courte à Lucas");
    await student("Julie", false, "« Permise » pour tous a effacé le refus fait à Julie");
  });
});

J("C140", "coach", "Moi, en une liste courte : chaque ligne ouvre sa page et « Retour » y revient ; couleur, règle, tarif, thème et sauvegarde sont à deux touchers", { se: true }, async t => {
  await t.enterCoach();
  await t.step("la liste tient dans l'écran : sept lignes, aucun réglage à lire", async () => {
    await t.tap(/^Moi$/);
    await t.see(/Mon profil et ma marque/);
    const n = await t.page.locator(".cc-moi button").count();
    ok(n === 7, `${n} boutons dans « Moi »`);
    await t.notSee(/Seuil de douleur|Repartir de zéro/);
    await t.shot("liste");
  });
  /** @param {RegExp} line @param {RegExp} seen */
  const page = async (line, seen) => { await t.tap(line); await t.see(seen); };
  const back = async () => { await t.tap(/^Retour$/); await t.see(/Mon profil et ma marque/, { msg: "« Retour » ne ramène pas à la liste" }); };
  await t.step("ma couleur : deux touchers, l'app la prend aussitôt, « Annuler » la rend", async () => {
    const accent = () => t.page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
    const before = await accent();
    await page(/Mon profil et ma marque$/, /Ma couleur/);
    await t.page.locator(".cc-moi .swatch[aria-pressed=false]").first().click();
    await t.toast(/Couleur/);
    ok(await accent() !== before, "la couleur n'a pas changé");
    await t.undoToast(/Couleur/);
    ok(await accent() === before, "« Annuler » ne rend pas la couleur");
    await back();
  });
  await t.step("une séance manquée : la règle change, la phrase suit, le « ? » dit tout, le reste est sous « Plus de réglages »", async () => {
    await page(/^Ma façon de coacher/, /Elle passe au prochain jour/);
    await t.tap(/^Rattraper$/);
    await t.see(/proposée le week-end, sans obligation/);
    await t.tap("En savoir plus : Séance manquée");
    await t.see(/proposée en rattrapage facultatif le week-end, sur un jour de repos/);
    await t.notSee(/Semaine allégée/);
    await t.tap(/^Plus de réglages/);
    await t.see(/Semaine allégée/);
    ok(await t.saved("demo", w => w.coach.rules.missed) === "rattraper_weekend", "la règle n'est pas enregistrée");
    await t.shot("facon");
    await back();
  });
  await t.step("le tarif de Julie : sa ligne, son prix, enregistré", async () => {
    await page(/^Mes tarifs/, /Par mois/);
    await t.tap(/^Julie Moreau, 150 € : changer son tarif$/);
    const s = await t.sheetOpen(/Formule et tarif/);
    await t.page.waitForTimeout(700); // la feuille ignore tout toucher juste après son ouverture
    await s.getByRole("textbox").first().fill("165");
    await t.tap(/^Enregistrer/, s);
    await t.sheetClosed();
    await t.see(/165 €/);
    ok(await t.saved("demo", w => w.clients.find((/** @type {any} */ c) => c.id === "julie").billing.price) === 165, "le tarif n'est pas enregistré");
    await back();
  });
  await t.step("sombre, puis comme l'appareil ; sauvegarde prête à garder", async () => {
    await page(/^Affichage/, /Suit le réglage de ton appareil/);
    await t.tap(/^Sombre$/);
    ok(await t.page.evaluate(() => document.documentElement.dataset.theme) === "dark", "« Sombre » sans effet");
    await t.tap(/^Auto$/);
    await back();
    await page(/^Mes données/, /Sauvegarder/);
    await t.tap(/^Sauvegarder/);
    await t.toast(/Sauvegarde prête/);
    await t.shot("sauvegarde");
  });
});

J("C141", "coach", "Paiements d'un vrai coach : noter ce que Julie vient de payer, voir son année ; plus personne en retard ; un compte neuf n'affiche aucun zéro", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const paidOf = (/** @type {string} */ id) => t.world((/** @type {any} */ w, /** @type {any} */ i) => w.clients.find((/** @type {any} */ c) => c.id === i).billing.payments.filter((/** @type {any} */ p) => p.status === "paye").reduce((/** @type {number} */ n, /** @type {any} */ p) => n + p.amount, 0), id);
  await t.step("un grand chiffre, une phrase, un seul bouton plein, et à qui écrire", async () => {
    await t.tap(/^(Activité|Paiements)/);
    await t.see(/Encaissé ce mois-ci\s+1 365 €\s+Encore 1 620 € attendus, dont 150 € en retard\./);
    await t.see(/À relancer\s+(TP\s+)?Thomas Petit\s+En retard de 12 jours\s+150 €/);
    ok(await t.page.locator(".cc-act .btn.primary").count() === 1, "plus d'un bouton plein");
    await t.shot("paiements");
  });
  await t.step("« Noter un paiement reçu » › Julie : son mois est proposé ; noté, il compte ce mois-ci", async () => {
    const before = await paidOf("julie");
    await t.tap(/^Noter un paiement reçu$/);
    const who = await t.sheetOpen(/Qui t'a payé/);
    await who.getByRole("searchbox").fill("jul");
    await t.page.waitForTimeout(700); // la feuille ignore tout toucher juste après son ouverture
    ok(await who.locator("button.row").count() === 1, "la recherche ne trouve pas Julie seule");
    await t.tap(/^Julie Moreau/, who);
    const s = await t.sheetOpen(/Paiement reçu de Julie/);
    await t.see(/Abonnement de décembre/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Ajouter$/, s);
    await t.sheetClosed();
    ok(await paidOf("julie") === before + 150, "le paiement de Julie n'est pas noté");
    await t.see(/Encaissé ce mois-ci\s+1 515 €\s+Encore 1 470 € attendus/);
  });
  await t.step("ce que Julie a payé cette année se lit d'une ligne", async () => {
    await t.tap(/^Par élève/);
    const paid = await paidOf("julie");
    const row = await textOf(t.page.locator(t.wide ? ".cc-table tr" : "button.row").filter({ hasText: /Julie Moreau/ }).first());
    ok(row.replace(/\s/g, "").includes(`${paid}€`), `sa ligne : ${row} (${paid} € attendus)`);
    await t.tap(/^Retour$/);
  });
  await t.step("Thomas a payé : tout le monde est à jour, et rien ne réclame plus", async () => {
    await engineDo(t, "Séance notée", `return E.logSessionForClient(w, { clientId: "sophie", rpe: 6 }, now);`).catch(() => {});
    await t.tap(/^Marquer payé$/);
    const s = await t.sheetOpen(/Marquer payé/);
    await t.page.waitForTimeout(700);
    await t.tap(/^Marquer payé$/, s);
    await t.sheetClosed();
    await t.notSee(/À relancer|en retard/, "« À relancer » reste sans personne en retard");
    await t.shot("a-jour");
  });
  await t.step("compte neuf : une phrase et un geste, jamais « 0 € »", async () => {
    await t.world(() => { window.__elanJ.store.update("vide", (/** @type {any} */ w) => ({ ...w, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null }, coach: { ...w.coach, revenueBefore: {} } })); });
    await t.see(/Tes paiements se suivront ici/);
    await t.see(/Ajouter un élève/);
    await t.notSee(/(^|\s)0 €/, "un zéro en vitrine");
    await t.shot("vide");
  });
});

J("C142", "coach", "Programmes : un compte neuf voit trois grands chemins ; de zéro, une séance se compose ; « Mes programmes » dit une phrase chacun ; les modèles se cherchent par exercice", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const EMPTY = () => t.world(() => { window.__elanJ.store.update("vide", (/** @type {any} */ w) => ({ ...w, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } })); });
  await t.step("mes programmes tout de suite : un nom, une phrase ; aucun bouton plein de trop", async () => {
    await t.tap(/^Programmes$/);
    await t.see(/Haut \/ Bas 4 jours[\s\S]{0,80}4 séances/);
    if (!t.wide) await t.see(/4 séances par semaine, 3 élèves/);
    ok(await t.page.locator(".cb-programs .btn:is(.primary, .inverse)").count() === 0, "un bouton plein sur la liste");
    await t.shot("liste");
  });
  await t.step("les modèles : « hip thrust » en trouve, et dit lesquels de mes programmes en ont", async () => {
    await t.tap(/^Modèles prêts à l'emploi/);
    await t.page.getByRole("searchbox", { name: /Rechercher un programme/ }).fill("rowing barre");
    await t.see(/Dans mes programmes/);
    await t.see(/Haut \/ Bas 4 jours/);
    await t.page.getByRole("searchbox", { name: /Rechercher un programme/ }).fill("zzz");
    await t.see(/Rien ne correspond/);
    await t.tap(/^Tout afficher$/);
    await t.chip(/^Force$/);
    await t.see(/Force 5×5/);
    await t.notSee(/Reprise en douceur/, "le filtre « Force » laisse passer un autre objectif");
    await t.tap(/^Retour$/);
  });
  await t.step("compte neuf : trois grands choix, « Importer le mien » d'abord, jamais un « 0 »", async () => {
    await EMPTY();
    await t.see(/Par quoi commencer \?/);
    const ways = await t.page.locator(".cb-way").allInnerTexts();
    ok(ways.length === 3 && /^Importer le mien/.test(ways[0]), `les chemins : ${ways.join(" | ")}`);
    await t.notSee(/Mes programmes|Aucun/, "une section vide annoncée");
    await t.shot("vide");
  });
  await t.step("« Partir de zéro » ouvre l'éditeur sur un programme à nommer", async () => {
    await t.tap(/^Partir de zéro/);
    await t.page.waitForFunction(() => /#\/coach\/programme\/prg_/.test(location.hash), null, { timeout: 8000 });
    await t.see(/Ajouter une séance/);
    ok(await t.world((/** @type {any} */ w) => w.programs.length) === 1, "le programme n'est pas créé");
  });
});

J("C143", "coach", "Donner un programme à deux élèves : chacun à sa date, dite avant de toucher ; Julie et Thomas le reçoivent, « Annuler » le reprend", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const next = () => t.world((/** @type {any} */ w) => ["julie", "thomas"].map(id => { const c = w.clients.find((/** @type {any} */ x) => x.id === id), p = c.nextProgram && w.programs.find((/** @type {any} */ x) => x.id === c.nextProgram.programId); return p ? `${p.name} ${c.nextProgram.startsOn}` : ""; }));
  await t.step("Programmes › Haut / Bas 4 jours › Donner à mes élèves", async () => {
    await t.tap(/^Programmes$/);
    await t.page.getByRole("button", { name: nb(/^Haut \/ Bas 4 jours/) }).first().click();
    await t.tap(/^Donner à (?:mes|des) élèves$/);
    await t.see(/Pour qui \?/);
  });
  await t.step("deux cases, et la barre dit quand ; à deux, pas de question de plus", async () => {
    for (const who of [/^Julie Moreau/, /^Thomas Petit/]) await t.page.locator(".cb-as-list").getByRole("checkbox", { name: who }).first().click();
    if (!t.wide) await t.see(/Chacun commence à la fin de son programme\./);
    await t.shot("deux");
    await t.tap(/^Donner à 2 élèves$/);
    const s = t.page.locator(".sheet").filter({ hasText: /Donner à 2 élèves \?/ });
    if (await s.count()) { await t.page.waitForTimeout(700); await t.tap(/^Donner à 2 élèves$/, s); }
    await t.toast(/Programme donné à 2 élèves\. Chacun le commence à la fin de son programme actuel\./);
    const n = await next();
    ok(n.every((/** @type {string} */ x) => /^Haut \/ Bas 4 jours \d{4}-/.test(x)), `prévu : ${n.join(" | ")}`);
  });
  await t.step("« Annuler » le reprend aux deux", async () => {
    await t.undoToast(/Programme donné à 2 élèves/);
    ok((await next()).every((/** @type {string} */ x) => !x), "le programme prévu reste après « Annuler »");
  });
});

J("C144", "coach", "Éditeur : un programme de zéro en deux séances, sans jamais parler de « bloc » ; charge, repos et remplacement au premier plan ; « Plus d'options » dit ce qu'il garde et reste ouvert d'un exercice à l'autre", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const P = t.page, W = t.wide;
  const ses = (/** @type {RegExp} */ re) => P.locator(".cb-ses").filter({ has: P.locator(".cb-ses-name", { hasText: re }) });
  const panel = async (/** @type {RegExp} */ re) => (W ? P.locator(".cb-ed-right").first() : t.sheetOpen(re));
  const done = async (/** @type {any} */ s) => { if (W) return; await P.waitForTimeout(700); await t.tap(/^Terminé$/, s); await t.sheetClosed(); };
  const add = async (/** @type {RegExp} */ where, /** @type {string} */ word, /** @type {RegExp} */ pick, /** @type {RegExp} */ name) => {
    await t.tap(/^Ajouter un exercice$/, ses(where));
    const k = await t.sheetOpen(/^Ajouter un exercice$/);
    await k.getByRole("searchbox", { name: "Chercher un exercice" }).fill(word);
    await k.getByRole("button", { name: pick }).first().click();
    await done(await panel(name));
  };
  const items = () => t.world((/** @type {any} */ w) => { const p = w.programs.find((/** @type {any} */ x) => location.hash.includes(x.id)); return p.sessions.map((/** @type {any} */ s) => s.blocks.map((/** @type {any} */ b) => `${b.type} ${b.items.map((/** @type {any} */ i) => i.name).join(", ")}`).join(" / ")); });
  await t.step("de zéro : deux séances, trois exercices chacune, chacun ajouté d'un même bouton", async () => {
    await t.tap(/^Programmes$/);
    await t.tap(/^Ajouter un programme$/);
    const s = await t.sheetOpen(/Ajouter un programme/);
    await P.waitForTimeout(700);
    await t.tap(/^Partir de zéro/, s);
    await programNamed(t, /^Nouveau programme$/);
    await P.getByRole("textbox", { name: "Nom du programme", exact: true }).locator("visible=true").first().fill("Reprise en salle");
    await add(/Séance A/, "presse", /^Presse à cuisses/, /^Presse à cuisses/);
    await add(/Séance A/, "tirage vertical", /^Tirage vertical/, /^Tirage vertical/);
    await add(/Séance A/, "pompes", /^Pompes/, /^Pompes/);
    await t.tap(/^Ajouter une séance$/);
    await P.waitForTimeout(500);
    await add(/Séance B/, "squat barre", /^Squat barre/, /^Squat barre/);
    await add(/Séance B/, "rowing barre", /^Rowing barre/, /^Rowing barre/);
    await add(/Séance B/, "gainage", /^Gainage/, /^Gainage/);
    await t.notSee(/\bbloc\b/i, "le mot « bloc » sur la page");
    await t.tap(/^Enregistrer$/);
    await t.toast(/Programme enregistré/);
    const l = await items();
    ok(l.length === 2 && l.every((/** @type {string} */ x) => /^series [^/]+, [^/]+, [^/]+$/.test(x)), `séances enregistrées : ${l.join(" | ")}`);
    await t.see(/Donner à mes élèves/);
    await t.shot("de-zero");
  });
  await t.step("60 kg et 2 min de repos : au premier plan ; « Plus d'options » reste fermé", async () => {
    await P.getByRole("button", { name: /^Presse à cuisses/ }).first().click();
    const s = await panel(/^Presse à cuisses/);
    await P.waitForTimeout(700);
    ok(await s.getByRole("button", { name: /^Plus d'options/ }).getAttribute("aria-expanded") === "false", "les réglages rares sont déjà ouverts");
    ok(!(await s.getByText(/RIR/).locator("visible=true").count()), "RIR au premier plan");
    await s.getByRole("radio", { name: "kg", exact: true }).or(s.getByRole("button", { name: "kg", exact: true })).first().click();
    await s.getByRole("textbox", { name: "Charge en kilos", exact: true }).fill("60");
    await s.getByRole("button", { name: nb(/^2 min$/) }).click();
    await t.shot("exercice");
    await done(s);
    await t.see(/60 kg · repos 2 min/);
  });
  await t.step("« Changer » remplace l'exercice sans toucher aux séries", async () => {
    await P.getByRole("button", { name: /^Tirage vertical/ }).first().click();
    const s = await panel(/^Tirage vertical/);
    await P.waitForTimeout(700);
    await t.tap(/^Changer$/, s);
    const k = await t.sheetOpen(/^Changer d'exercice$/);
    await k.getByRole("searchbox", { name: "Chercher un exercice" }).fill("tractions assistées");
    await k.getByRole("button", { name: /^Tractions/ }).first().click();
    await done(await panel(/^Tractions/));
    await t.see(/Tractions/);
  });
  await t.step("« Plus d'options » : l'effort s'y règle, sa ligne le dit, et il reste ouvert pour l'exercice suivant", async () => {
    await P.getByRole("button", { name: /^Squat barre/ }).first().click();
    let s = await panel(/^Squat barre/);
    await P.waitForTimeout(700);
    await t.tap(/^Plus d'options/, s);
    await P.waitForTimeout(700); // un second toucher, tout de suite au même endroit, ne compte pas
    await s.getByRole("radio", { name: "RIR", exact: true }).or(s.getByRole("button", { name: "RIR", exact: true })).first().click();
    await t.see(/RIR : répétitions gardées en réserve/);
    ok(/RIR 2/.test(await flatOf(s.getByRole("button", { name: /^Plus d'options/ }))), "la ligne ne dit pas ce qui est réglé");
    await done(s);
    await P.getByRole("button", { name: /^Rowing barre/ }).first().click();
    s = await panel(/^Rowing barre/);
    ok(await s.getByRole("button", { name: /^Plus d'options/ }).getAttribute("aria-expanded") === "true", "« Plus d'options » s'est refermé d'un exercice à l'autre");
    await done(s);
    await t.tap(/^Enregistrer$/);
    await t.toast(/Programme enregistré/);
    ok(await t.world((/** @type {any} */ w) => w.programs.find((/** @type {any} */ x) => location.hash.includes(x.id)).sessions[1].blocks[0].items[0].rir) === 2, "RIR 2 pas enregistré");
  });
});

J("E133", "élève", "Bilan : « Je ne mange presque plus rien » : sous « Envoyé. », ce qui aide en attendant et le numéro à toucher ; chez Léa, ces bilans passent avant les questions, et la réponse prête commence par Julie, sans bravo ni copilote", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  t.aiMock({ brouillon: "brouillon_bilan", resume_bilan: "resume_bilan" });
  await t.step("vendredi, le bilan part ; dessous, quoi faire en attendant, et « Appeler » d'un toucher", async () => {
    await t.page.locator("button").filter({ hasText: /^Marcher/ }).locator("visible=true").first().click();
    await later(t, "2026-12-25T18:30:00+01:00");
    await t.go("#/eleve/bilan");
    await bilanAnswers(t, [3, 3, 3, 3]);
    await t.fill(/^Ta victoire de la semaine/, "J'ai tenu mes séances");
    await t.fill(/^Ce qui a été dur/, "Je ne mange presque plus rien depuis dix jours");
    await t.tap(/^Envoyer à Léa/);
    await t.see(/Envoyé\./);
    await t.see(/Tu as bien fait de l'écrire\./);
    const call = t.page.locator('a[href="tel:0969325900"]').locator("visible=true").first();
    await call.waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("aucun numéro à toucher sous le bilan"); });
    await call.evaluate((/** @type {any} */ e) => e.scrollIntoView({ block: "center" }));
    await t.page.waitForTimeout(700);
    await onScreen(call, "« Appeler le 09 69 325 900 »");
    await t.shot("envoye");
    ok(!t.aiCalls.length, `${t.aiCalls.map(c => c.fn).join(", ")} est parti vers l'IA`);
  });
  await t.step("chez Léa : les bilans passent juste après la sécurité, et disent pourquoi", async () => {
    await t.toCoach();
    const bar = t.page.locator(BILANS).locator("visible=true").first();
    await bar.waitFor({ state: "visible", timeout: 10000 });
    ok(/Julie a écrit quelque chose d'important : à lire d'abord/.test(await textOf(bar)), `bandeau : ${await textOf(bar)}`);
    const order = await t.page.evaluate(() => [...document.querySelectorAll(".ca-q [data-card]")].map(e => (e.getAttribute("data-card") || "").replace("~", "")));
    const at = order.indexOf("bilans"), ask = order.findIndex(k => k.startsWith("c-q-")), sec = order.findLastIndex(k => k.startsWith("c-sec-"));
    ok(ask > 0 && sec >= 0 && at > sec && at < ask, `ordre de la file : ${order.slice(0, 6).join(", ")}`);
    await t.shot("file");
    await t.page.waitForTimeout(700); // le temps de lire
    await bar.click();
  });
  await t.step("son bilan s'ouvre en premier : ses mots d'abord dans la réponse, pas de bravo, pas de copilote", async () => {
    await t.see(/Bilan 1 sur \d+/, { timeout: 10000 });
    await t.see(/Julie Moreau/);
    const area = t.page.locator("textarea").locator("visible=true").first();
    await area.waitFor({ state: "visible", timeout: 8000 });
    const said = (await area.inputValue()).replace(/[\u00a0\u202f]/g, " ");
    ok(/Je ne mange presque plus rien/.test(said) && !NO_CHEER.test(said) && !/^.{0,160}\d séances? sur \d/.test(said), `réponse au bilan : ${said}`);
    await t.notSee(/(?:Écrire|Réécrire) avec ton copilote/, "le copilote est proposé");
    ok(!t.aiCalls.length, `${t.aiCalls.map(c => c.fn).join(", ")} est parti vers l'IA`);
    await t.shot("lea");
  });
});

/** Une case de la feuille des mensurations. @param {any} s la feuille @param {string} name */
const tapeBox = (s, name) => s.getByRole("textbox", { name, exact: true });
/** Au milieu de l'écran, puis touché. @param {any} t @param {any} loc @param {string} what */
async function centerTap(t, loc, what) {
  await loc.waitFor({ state: "visible", timeout: 12000 }).catch(() => { throw new Check(`${what} : absent`); });
  await loc.evaluate((/** @type {any} */ e) => e.scrollIntoView({ block: "center" }));
  await t.page.waitForTimeout(700);
  await onScreen(loc, what);
  await loc.click();
  await t.page.waitForTimeout(700);
}

J("E123", "élève", "Mensurations : « 34 » lu sur le côté pouces du mètre est demandé avant d'être noté ; une erreur se corrige depuis l'historique ; Léa les voit sur la fiche, et plus rien quand le partage du corps s'arrête", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Émilie");
  t.aiOff();
  const rows = t.page.locator("section", { has: t.page.locator("#sa-ms-h") }).locator("button.row").locator("visible=true");
  await t.step("Progrès : une invitation ; « 34 » n'est jamais noté tel quel", async () => {
    await t.go("#/eleve/progres/poids");
    await centerTap(t, t.page.getByRole("button", { name: nb(/^Noter mes mensurations$/) }).first(), "« Noter mes mensurations »");
    const s = await t.sheetOpen(/^Mes mensurations$/);
    await tapeBox(s, "Tour de taille").fill("34");
    await tapeBox(s, "Tour de hanches").fill("98,5");
    await t.tap(/^Enregistrer$/, s);
    await t.see(/34 cm, vraiment \? Un mètre a deux côtés : 34 en pouces, ça fait 86,5 cm\./);
    await t.page.waitForTimeout(500);
    const fix = s.getByRole("button", { name: nb(/^Noter 86,5 cm$/) });
    await onScreen(fix, "« Noter 86,5 cm »");
    await t.shot("pouces");
    await fix.click();
    await t.sheetClosed();
    await t.toast(/Noté : tour de taille 86,5 cm et tour de hanches 98,5 cm\./);
    await t.see(/Visibles par Léa\./);
  });
  await t.step("une erreur : la ligne, son historique, « Corriger la mesure d'aujourd'hui »", async () => {
    await centerTap(t, rows.first(), "la ligne « Tour de taille »");
    await t.tap(/^Corriger la mesure d'aujourd'hui$/, await t.sheetOpen(/^Tour de taille$/));
    await t.page.waitForTimeout(700);
    const s = await t.sheetOpen(/^Mes mensurations$/);
    ok(await tapeBox(s, "Tour de taille").inputValue() === "86,5", "la case n'est pas remplie avec ce qui est noté");
    await tapeBox(s, "Tour de taille").fill("85");
    await t.tap(/^Enregistrer$/, s);
    await t.sheetClosed();
    await t.toast(/Noté : tour de taille 85 cm\./);
    const seen = await plain(textOf(rows.first()));
    ok(/Tour de taille/.test(seen) && /85 cm/.test(seen) && !/86,5/.test(seen), `la ligne : ${seen}`);
    await rows.first().evaluate((/** @type {any} */ e) => e.scrollIntoView({ block: "center" }));
    await t.shot("notees");
  });
  const onFiche = async () => { await t.toCoach(); await t.go("#/coach/eleve/emilie?tab=tendances"); await t.see(/Progrès d'Émilie/, { timeout: 15000 }); return t.page.locator("section[aria-label='Mensurations']").locator("visible=true"); };
  await t.step("chez Léa : la fiche les montre", async () => {
    const sec = await onFiche();
    await sec.first().waitFor({ state: "visible", timeout: 15000 }).catch(() => { throw new Check("pas de mensurations sur la fiche"); });
    ok(/85 cm/.test(await plain(textOf(sec.first()))) && /98,5 cm/.test(await plain(textOf(sec.first()))), `fiche : ${await plain(textOf(sec.first()))}`);
  });
  await t.step("partage du corps arrêté : « Rien que pour toi », et la fiche n'en dit plus rien", async () => {
    await t.pickStudent("Émilie");
    await t.go("#/eleve/confidentialite");
    await t.page.getByRole("switch", { name: /corps/i }).first().click();
    await t.toast(/Léa ne voit plus ton poids/);
    await t.go("#/eleve/progres/poids");
    await t.see(/Rien que pour toi : Léa ne voit pas tes mensurations\./);
    ok(!(await (await onFiche()).count()), "les mensurations se lisent encore chez Léa");
    await t.notSee(/85 cm|98,5 cm/, "un tour privé se lit chez Léa");
  });
});

J("C125", "coach", "Le poids d'Antoine stagne : Léa mesure son tour de taille en séance (« 845 » est relu 84,5), et la baisse de calories proposée disparaît, avec sa raison ; la réponse prête cite les 2 cm perdus ; Antoine le lit dans Progrès, « noté par Léa »", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  t.aiOff();
  const reply = async () => { const a = t.page.locator("textarea").locator("visible=true").first(); await a.waitFor({ state: "visible", timeout: 12000 }); return plain(a.inputValue()); };
  await t.step("son bilan : poids stable, « −150 kcal par jour » proposé", async () => {
    await t.go("#/coach/bilans?id=chk_antoine_2026-12-14");
    await t.see(/Antoine Garnier/, { timeout: 15000 });
    await t.see(/−150 kcal par jour/);
  });
  await t.step("sur sa fiche, « Noter ses mesures » : hier, tour de taille ; un chiffre sans virgule se demande", async () => {
    await t.go("#/coach/eleve/antoine?tab=tendances");
    await centerTap(t, t.page.getByRole("button", { name: nb(/^Noter ses mesures$/) }).first(), "« Noter ses mesures »");
    const s = await t.sheetOpen(/^Mesures d'Antoine$/);
    await s.getByLabel("Jour des mesures").selectOption({ label: "Hier, dimanche 20 décembre" });
    await tapeBox(s, "Tour de taille").fill("845");
    await t.tap(/^Enregistrer$/, s);
    await t.see(/845 cm, vraiment \? Tu voulais sans doute dire 84,5 cm\./);
    await t.page.waitForTimeout(500);
    await t.shot("virgule");
    await t.tap(/^Noter 84,5 cm$/, s);
    await t.sheetClosed();
    await t.toast(/Noté pour hier : tour de taille 84,5 cm\. Antoine le retrouve dans Progrès\./);
  });
  await t.step("le bilan : plus de baisse de calories, et pourquoi ; la réponse prête parle du tour de taille", async () => {
    await t.go("#/coach/bilans?id=chk_antoine_2026-12-14");
    await t.see(/Antoine Garnier/, { timeout: 15000 });
    await figures(t);
    await t.see(/mais tour de taille −2 cm depuis le 24 nov\. : ça avance, pas de baisse de calories\./);
    await t.notSee(/−150 kcal/, "la baisse de calories est encore proposée");
    const said = await reply();
    ok(/ton tour de taille a perdu 2 cm depuis le 24 novembre/.test(said) && !/kcal/.test(said), `réponse prête : ${said}`);
    await t.shot("bilan");
  });
  await t.step("chez Antoine : la mesure est dans Progrès, notée par Léa", async () => {
    await t.pickStudent("Antoine");
    await t.go("#/eleve/progres/poids");
    await centerTap(t, t.page.locator("section", { has: t.page.locator("#sa-ms-h") }).locator("button.row").filter({ hasText: nb(/Tour de taille/) }).first(), "la ligne « Tour de taille »");
    const s = await t.sheetOpen(/^Tour de taille$/), said = await plain(textOf(s));
    ok(/84,5 cm/.test(said) && /noté par Léa/.test(said), `historique : ${said.slice(0, 300)}`);
    await t.shot("antoine");
  });
});

J("S18", "solo", "Sans coach : « tour de taille 82, 98 de hanches et 64,5 kg » dicté range chaque chiffre à sa place ; Progrès les montre, rien ne parle d'un coach", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await soloStart(t, { first: "Mila" });
  t.aiOff();
  await t.step("une phrase : deux tours et une pesée, relus avant d'être notés", async () => {
    await t.go("#/solo/dicter");
    await t.page.locator("textarea").first().fill("tour de taille 82, 98 de hanches et 64,5 kg ce matin");
    await t.page.waitForTimeout(700);
    await t.tap(/^Continuer$/);
    for (const re of [/Tour de taille/, /82 cm/, /Tour de hanches/, /98 cm/, /64,5 kg/]) await t.see(re);
    await t.shot("dictee");
    await t.page.waitForTimeout(700);
    await t.tap(/^(?:Tout noter|Noter)/);
    await t.page.waitForTimeout(700);
  });
  await t.step("Progrès : les deux lignes, et personne d'autre", async () => {
    await t.go("#/solo/progres/poids");
    const rows = t.page.locator("section", { has: t.page.locator("#sa-ms-h") }).locator("button.row").locator("visible=true");
    await rows.first().waitFor({ state: "visible", timeout: 12000 });
    await rows.first().evaluate((/** @type {any} */ e) => e.scrollIntoView({ block: "center" }));
    ok(await rows.count() === 2, `${await rows.count()} tours notés au lieu de 2`);
    await t.see(/82 cm/);
    await t.see(/98 cm/);
    await t.notSee(/Visibles par|Léa|ton coach/, "l'app parle d'un coach à quelqu'un qui n'en a pas");
    await t.shot("progres");
  });
});

/* ============== Le quotidien du coach, d'un coup d'œil : premier jour, fiche en quatre onglets, bilans, touchers comptés (C132 à C138) ============== */

/** Ce qui se voit au premier regard. @param {any} t */
const glance = t => t.page.evaluate(() => {
  const vis = (/** @type {Element} */ e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth && getComputedStyle(e).visibility !== "hidden"; };
  return { full: [...document.querySelectorAll("#app .btn.primary")].filter(vis).map(e => (/** @type {HTMLElement} */ (e)).innerText.trim()), h1: document.querySelectorAll("#app h1, #app [role=heading][aria-level='1']").length, side: document.documentElement.scrollWidth - innerWidth };
});

J("C132", "coach", "Compte neuf, zéro élève : « Aujourd'hui » dit les trois étapes et n'a qu'un bouton, « Ajouter un élève » ; Élèves aussi ; jamais une page vide ni un zéro ; une fois l'élève invité, l'étape suivante est « Envoyer son lien »", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await engineDo(t, "Compte neuf", `return { ...w, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } };`);
  await t.step("Aujourd'hui : trois étapes, un seul bouton", async () => {
    await t.see(/Trois étapes pour commencer\./);
    ok((await t.page.locator(".ca-steps li").count()) === 3, "il n'y a pas trois étapes");
    const g = await glance(t);
    ok(g.full.join() === "Ajouter un élève", `boutons pleins : ${g.full.join(", ")}`);
    ok(g.h1 === 1 && g.side <= 0, `titres : ${g.h1}, débordement : ${g.side} px`);
    await t.notSee(/(^|\s)0 (élève|sujet|bilan|séance|chose)|NaN|undefined/, "un zéro au premier jour");
    await t.shot("trois-etapes");
  });
  await t.step("Élèves : quoi faire, et le même bouton", async () => {
    await t.tap(/^Élèves$/);
    await t.page.waitForFunction(() => /#\/coach\/eleves/.test(location.hash));
    const g = await glance(t);
    ok(g.full.join() === "Ajouter un élève", `boutons pleins : ${g.full.join(", ")}`);
    ok(!(await t.page.getByRole("searchbox").count()), "une recherche alors qu'il n'y a personne");
    await t.tap(/^Ajouter un élève$/);
    await t.page.waitForFunction(() => /#\/coach\/inviter/.test(location.hash), null, { timeout: 6000 }).catch(() => { throw new Check("« Ajouter un élève » n'ouvre pas l'invitation"); });
  });
  await t.step("Tom est invité, son lien pas encore parti : l'étape d'après, et rien d'autre", async () => {
    await engineDo(t, "Invitation", `const n = E.addClient(w, { firstName: "Tom", level: "essentiel", timezone: "Europe/Paris", id: "tom", templateId: "tpl-fullbody-debutant", format: "distance" }, now); return { ...n, clients: n.clients.map(c => ({ ...c, invite: { ...c.invite, toSend: true } })) };`);
    await t.go("#/coach");
    await t.see(/Plus qu'une étape|Encore deux étapes/);
    ok((await t.page.locator(".ca-steps li.done").count()) >= 1, "aucune étape n'est cochée après l'invitation");
    const g = await glance(t);
    ok(g.full.length === 1 && /lien/i.test(g.full[0]), `bouton : ${g.full.join(", ")}`);
    await t.shot("etape-suivante");
  });
});

J("C133", "coach", "Fiche élève : un nom, une phrase, « Écrire » ; chaque ligne d'« Infos » ouvre sa page et « Retour » ramène au même endroit ; sur ordinateur, le fil reste à droite", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.openClient("Julie");
  await t.step("en haut : une phrase d'état et un geste, le reste dans « ⋯ »", async () => {
    ok(/Tout roule/.test(await textOf(t.page.locator(".ca-fstate").first())), `phrase d'état : ${await textOf(t.page.locator(".ca-fstate").first())}`);
    ok((await t.page.locator(".ca-fhead-acts .btn").allInnerTexts()).map((/** @type {string} */ x) => x.trim()).join() === "Écrire", "d'autres boutons qu'« Écrire » en haut de la fiche");
    const tabs = (await t.page.getByRole("group", { name: "Sections de la fiche" }).getByRole("button").allInnerTexts()).map((/** @type {string} */ x) => x.trim());
    ok(tabs.join() === (t.wide ? "Suivi,Programme,Infos" : "Suivi,Programme,Messages,Infos"), `onglets : ${tabs.join()}`);
    const g = await glance(t);
    ok(!g.full.length && g.h1 === 1 && g.side <= 0, JSON.stringify(g));
    await t.shot("fiche");
  });
  await t.step("Infos : téléphone, objectif, suivi, et une page par sujet ; « Retour » rend la liste où on l'avait laissée", async () => {
    await t.ficheTab("Infos");
    for (const [line, title] of [[/^Santé/, /Santé de Julie/], [/^Repas/, /Repas de Julie/], [/^Habitudes/, /Habitudes de Julie/], [/^Formule et paiements/, /Paiements de Julie/], [/^Notes privées/, /Notes sur Julie/]]) {
      const row = t.page.locator(".ca-tabbody button.row").filter({ hasText: nb(line) }).first();
      await row.scrollIntoViewIfNeeded();
      const at = () => t.page.evaluate(() => (document.querySelector(".ca-fiche") || {}).scrollTop || 0), from = await at();
      await row.click();
      await t.page.waitForTimeout(350);
      const h = await textOf(t.wide ? t.page.locator(".ca-pagehead").first() : t.page.locator(".topbar").first()).catch(() => "");
      ok(title.test(h) || (await t.page.getByText(nb(title)).locator("visible=true").count()) > 0, `la page de « ${line} » ne dit pas où l'on est : ${h}`);
      await t.tap(t.wide ? /^Revenir$/ : /^Retour$/);
      await row.waitFor({ state: "visible", timeout: 5000 }).catch(() => { throw new Check(`« Retour » ne ramène pas à Infos depuis « ${line} »`); });
      ok(Math.abs((await at()) - from) < 60, `« Retour » ne rend pas la place d'avant (${from} → ${await at()})`);
    }
    await t.shot("infos");
  });
  await t.step("Suivi : « Sa semaine », « Ses progrès », « Séances passées », chacune sur sa page", async () => {
    for (const p of ["Semaine", "Progrès", "Séances passées"]) { await t.ficheTab(p); await t.page.waitForTimeout(200); }
    await t.see(/Séance [AB]/);
    await t.shot("seances-passees");
  });
});

J("C134", "coach", "Fiche › Suivi, « Ce qui a changé » : une ligne par changement, le pourquoi et la règle en un toucher, « Annuler ce changement » le défait pour de bon", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.openClient("Julie");
  const list = () => t.page.locator(".ca-sec2").filter({ hasText: "Ce qui a changé" }).first();
  const kept = () => t.saved("demo", (/** @type {any} */ w) => w.decisions.filter((/** @type {any} */ d) => d.clientId === "julie" && d.status === "annulee").length);
  const before = await kept();
  await t.step("trois changements au plus, sans règle ni jargon à première vue", async () => {
    await list().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("« Ce qui a changé » n'est pas dans Suivi"); });
    ok((await list().locator("li").count()) <= 3, "plus de trois changements d'un coup");
    await t.notSee(/double progression|ta règle/i, "la règle s'affiche avant qu'on la demande");
  });
  await t.step("toucher la première : pourquoi, et comment revenir en arrière", async () => {
    await list().locator("li button").first().click();
    await t.see(/Annuler ce changement/);
    await t.shot("pourquoi");
    await t.tap(/^Annuler ce changement/);
    await t.page.waitForTimeout(400);
    ok((await kept()) === before + 1, `changements annulés : ${before} → ${await kept()}`);
  });
});

J("C135", "coach", "Pause et reprise depuis la fiche : « ⋯ » → « Mettre en pause le suivi », la phrase du haut le dit, « Reprendre le suivi » est le bouton plein ; tout revient", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.openClient("Paul");
  await t.step("deux touchers, puis on confirme", async () => {
    await t.ficheMore(/^Mettre en pause le suivi/);
    const s = await t.sheetOpen(/pause/i);
    await t.page.waitForTimeout(700);
    await s.getByRole("button", { name: /^Mettre en pause/ }).last().click();
    await t.sheetClosed();
    const said = await textOf(t.page.locator(".ca-fstate").first());
    ok(/^En pause/.test(said), `phrase d'état : ${said}`);
    ok((await glance(t)).full.join() === "Reprendre le suivi", `bouton plein : ${(await glance(t)).full.join()}`);
    await t.shot("en-pause");
  });
  await t.step("Élèves : ni dans la liste de tous les jours, ni perdu", async () => {
    await t.tap(/^Élèves$/);
    await t.see(/en pause/);
  });
  await t.step("un toucher pour reprendre", async () => {
    await t.go("#/coach/eleve/paul");
    await t.tap(/^Reprendre le suivi$/);
    const s = t.sheet();
    if (await s.count()) { await t.page.waitForTimeout(700); await s.getByRole("button", { name: /^Reprendre/ }).last().click(); await t.sheetClosed(); }
    await t.page.waitForTimeout(300);
    ok(!/En pause/.test(await textOf(t.page.locator(".ca-fstate").first())), "la fiche dit encore « En pause »");
    ok((await t.saved("demo", (/** @type {any} */ w) => w.clients.find((/** @type {any} */ c) => c.id === "paul").status)) === "actif", "Paul n'est pas redevenu actif");
  });
});

J("C136", "coach", "Un bilan tient sur une page : ce que l'élève en dit, sa semaine, la réponse prête et un seul bouton ; les chiffres ouverts le restent au bilan suivant ; « Passer » n'en perd aucun ; champ vide : « Valider sans répondre »", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  const name = () => textOf(t.page.locator(".ca-ck-name").first());
  await t.step("un seul bouton plein, pas de barre du bas, le nom et la réponse à l'écran", async () => {
    await t.page.locator(BILANS).first().click();
    await t.see(/Bilan 1 sur 5/);
    const g = await glance(t);
    ok(g.full.length === 1 && /^Envoyer à /.test(g.full[0]) && g.h1 === 1 && g.side <= 0, JSON.stringify(g));
    ok(!(await t.page.locator(".tabbar").locator("visible=true").count()), "la barre du bas reste pendant la série");
    await t.shot("un-bilan");
  });
  await t.step("les chiffres s'ouvrent, et restent ouverts au suivant", async () => {
    await figures(t);
    ok(await t.page.locator(".ca-fact").first().isVisible(), "« Voir les chiffres » n'ouvre rien");
    const first = await name();
    await t.tap(/^Passer$/);
    await t.page.waitForFunction((/** @type {string} */ n) => (/** @type {HTMLElement} */ (document.querySelector(".ca-ck-name")) || { innerText: n }).innerText.trim() !== n, first.trim(), { timeout: 5000 });
    ok(await t.page.locator(".ca-fact").first().isVisible(), "les chiffres se sont refermés au bilan suivant");
  });
  await t.step("champ vidé : « Valider sans répondre », rien ne part", async () => {
    await t.page.waitForTimeout(800);
    const who = (await name()).split(" ")[0], id = await t.clientId(who);
    const count = () => t.world((/** @type {any} */ w, /** @type {string} */ c) => w.messages.filter((/** @type {any} */ m) => m.clientId === c && m.from === "coach").length, id);
    const n = await count();
    await t.page.getByRole("textbox", { name: /Ta réponse à/ }).first().fill("");
    await t.see(/Valider sans répondre/);
    await t.tap(/^Valider sans répondre$/);
    await t.toast(new RegExp(`Bilan d(e |')${reEsc(who)} validé`));
    ok((await count()) === n, `un message est parti à ${who}`);
  });
  await t.step("le reste de la série, puis le bilan passé revient", async () => {
    for (let i = 0; i < 6 && (await t.page.locator(".ca-ck-go").count()); i++) { await t.page.waitForTimeout(900); await t.tap(SEND); }
    await t.see(/4 bilans validés/);
    await t.see(/1 bilan passé, toujours à valider/);
    await t.shot("recap");
    await t.tap(/^Reprendre$/);
    await t.see(/Bilan 5 sur 5|Bilan \d sur 5/);
    await t.page.waitForTimeout(900);
    await t.tap(SEND);
    await t.see(/5 bilans validés/);
    await t.tap(/^Retour à Aujourd'hui$/);
    await t.see(/Bon(?:jour|soir)/);
    await t.notSee(/bilans? à valider/, "il reste des bilans après la série");
  });
});

J("C137", "coach", "Entre deux séances, les gestes de tous les jours, touchers comptés : répondre, appeler, accepter, reporter, écrire à quelqu'un, trouver un numéro, ses notes, ce que l'app a fait seule", { key: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  let n = 0;
  /** Un toucher, compté. @param {any} what @param {any} [within] */
  const tap = async (what, within) => { n++; await t.tap(what, within); };
  /** @param {string} task @param {number} max @param {() => Promise<void>} run */
  const task = (task, max, run) => t.step(`${task} : ${max} toucher${max > 1 ? "s" : ""} au plus`, async () => { n = 0; await run(); t.note(`${task} : ${n}`); ok(n <= max, `${task} : ${n} touchers (au plus ${max})`); });
  const home = async () => { await t.go("#/coach"); await t.see(/Bon(?:jour|soir)/); };
  await task("appeler l'élève qui a répondu « oui » au questionnaire santé", 1, async () => {
    const a = t.page.getByRole("link", { name: /^Appeler Nina$/ }).locator("visible=true").first();
    ok(/^tel:/.test(String(await a.getAttribute("href"))), "« Appeler Nina » n'appelle pas"); n++;
  });
  await task("répondre à une question (la réponse est prête)", 2, async () => {
    n++; await t.card(/Inès t'a écrit/).locator(".ca-hit").click();
    const s = t.wide ? t.page.locator(".ca-ctxcol").first() : await t.sheetOpen(/Répondre à Inès/);
    await t.page.waitForTimeout(700);
    await s.getByRole("textbox").first().fill("Oui, profite du mariage !");
    await tap(/^Envoyer/, s);
    await t.toast(/envoyée? à Inès/);
  });
  await task("accepter une proposition (moins de calories)", 2, async () => {
    n++; await t.card(/Antoine : −150 kcal/).locator(".ca-hit").click();
    await t.page.waitForTimeout(400);
    await tap(/^Approuver/, t.wide ? t.page.locator(".ca-ctxcol").first() : t.card(/Antoine : −150 kcal/));
    await t.toast(/Antoine/);
  });
  await task("reporter un sujet à plus tard", 3, async () => {
    n++; await t.card(/Thomas n'a rien noté/).locator(".ca-hit").click();
    await t.page.waitForTimeout(400);
    await tap(/^Autres gestes/, t.wide ? t.page.locator(".ca-ctxcol").first() : t.card(/Thomas n'a rien noté/));
    await t.page.waitForTimeout(700);
    await tap(/^Revoir demain/, t.sheet());
    await t.toast(/Reporté : ce sujet revient/);
  });
  await task("voir où en est Julie et lui écrire", 3, async () => {
    await home();
    await tap(/^Élèves$/);
    n++; await t.page.locator("button.ca-crow, button.ca-cell-name").filter({ hasText: "Julie " }).first().click();
    await t.see(/Tout roule/);
    await tap(/^Écrire$/);
    await t.page.getByRole("textbox").locator("visible=true").first().waitFor({ state: "visible", timeout: 6000 });
  });
  await task("retrouver le téléphone de Julie", 1, async () => { await t.go("#/coach/eleve/julie"); await tap(/^Infos/); await t.see(/06 39 98 12 00/); });
  await task("retrouver ses notes privées", 2, async () => { await t.go("#/coach/eleve/julie"); await tap(/^Infos/); await tap(/^Notes privées/); await t.see(/seul|voi/i); });
  await task("retrouver ce que l'app a fait toute seule", 1, async () => { await home(); await tap(/^Déjà fait/); await t.see(/Par l'app, toute seule/); });
  await task("noter une séance faite ensemble (jusqu'à la feuille)", 1, async () => { await t.go("#/coach/eleve/sophie"); await tap(/^Séance faite avec moi$/); await t.sheetOpen(/Séance faite avec moi/); await t.page.keyboard.press("Escape"); await t.sheetClosed(); });
  await task("écrire à plusieurs élèves d'un coup (jusqu'à la feuille)", 3, async () => { await t.go("#/coach"); await tap(/^Élèves$/); await tap(/^Autres gestes pour tes élèves$/); await t.page.waitForTimeout(700); await tap(/^Écrire à plusieurs/, t.sheet()); await t.sheetOpen(/plusieurs/i); });
});

J("C138", "coach", "Une ligne d'« Aujourd'hui » touchée pile quand l'écran vient de se redessiner (un message arrive, la minute tourne) s'ouvre quand même, et la précédente se ferme", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterCoach();
  await t.step("cinq lignes, chacune touchée juste après un nouveau dessin : cinq sujets ouverts, un seul à la fois", async () => {
    const said = await t.page.evaluate(async () => {
      const { store } = await import(new URL("./src/lib/store.js", location.href).href);
      const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms)), at = (/** @type {string} */ id) => document.querySelector(`[data-card="${CSS.escape(id)}"]`);
      const ids = [...document.querySelectorAll(".ca-qwrap")].map(x => x.getAttribute("data-card") || "").filter(id => !/^(~|c-q-)/.test(id)).slice(0, 5), out = [];
      for (const id of ids.reverse()) {
        await wait(900); // la liste répond de nouveau (NC-04)
        store.update("un message arrive", (/** @type {any} */ w) => ({ ...w }));
        for (let i = 0; i < 5; i++) await Promise.resolve(); // redessinée, pas encore montrée
        /** @type {HTMLElement} */ (/** @type {Element} */ (at(id)).querySelector(".ca-hit")).click();
        await wait(300);
        const open = [...document.querySelectorAll(".ca-qwrap")].filter(x => x.querySelector(".ca-item.open, .ca-item.selected")).map(x => x.getAttribute("data-card"));
        out.push({ id, open: open.join() });
      }
      return out;
    });
    ok(said.length === 5 && said.every((/** @type {any} */ x) => x.open === x.id), `touchés et ouverts : ${JSON.stringify(said)}`);
    await t.shot("la-derniere-touchee");
  });
});

/* ---------- Au premier regard : un écran, une question ; le reste à un toucher (docs/SIMPLE.md) ---------- */

/** Les boutons pleins visibles d'un écran : il n'en faut qu'un. @param {any} t @returns {Promise<string[]>} */
const fullButtons = t => t.page.evaluate(() => [...document.querySelectorAll("#app .scroll .btn.primary, #app .scroll .btn.inverse, #app .sa-dock .btn.primary")]
  .filter(e => /** @type {any} */ (e).checkVisibility() && !/** @type {any} */ (e).disabled).map(e => /** @type {any} */ (e).innerText.replace(/\s+/g, " ").trim()));
/** Ce que propose une feuille ouverte par « ⋯ » ou « + » : ses lignes. @param {any} s */
const linesOf = async s => (await s.getByRole("button").allInnerTexts()).map((/** @type {string} */ x) => x.replace(/[\s\u00a0\u202f]+/g, " ").trim());

J("E136", "élève", "Aujourd'hui, au premier regard : une seule chose à faire, « Commencer » ; le reste tient dans « ⋯ » et « Noter quelque chose », et chaque ligne mène où elle le dit", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.step("un seul bouton plein, vu sans défiler ; aucun paragraphe", async () => {
    await t.see(/Séance B/);
    ok((await fullButtons(t)).join() === "Commencer", `boutons pleins : ${await fullButtons(t)}`);
    await onScreen(t.btn(/^Commencer$/), "« Commencer »");
    const long = await t.page.evaluate(() => [...document.querySelectorAll(".sa-today p")].filter(e => /** @type {any} */ (e).checkVisibility()).map(e => /** @type {any} */ (e).innerText).filter(x => x.length > 160));
    ok(!long.length, `un pavé sur l'accueil : ${long[0]}`);
    await t.shot("accueil");
  });
  await t.step("« ⋯ » de la carte : version courte, pas possible, les exercices, malade", async () => {
    const m = await heroMenu(t);
    for (const re of [/Version courte : 20 min/, /Pas possible aujourd'hui/, /Voir les exercices/, /Je suis malade/]) ok(re.test(m), `il manque ${re} dans « ⋯ » : ${m}`);
    await openPreview(t);
    await t.shot("exercices");
    await t.go("#/eleve");
  });
  await t.step("« Noter quelque chose » : six façons, à un toucher", async () => {
    await t.tap(/^Noter quelque chose/);
    const s = await t.sheetOpen(/^Noter quelque chose$/), l = (await linesOf(s)).join(" | ");
    for (const re of [/Dis-moi ce que tu as fait/, /Un repas/, /Mon poids/, /Une douleur/, /Comment je me sens/, /Un jour passé/]) ok(re.test(l), `il manque ${re} : ${l}`);
    await t.shot("noter");
    await t.tap(/^Un repas/, s);
    await t.sheetOpen(/^Mes repas$/);
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    await openNote(t, /^Un jour passé/);
    await t.sheetOpen(/Hier/);
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    await openNote(t, /^Une douleur/);
    await t.see(/Une douleur \?/);
    await t.see(/Où \?/);
  });
});

J("E137", "élève", "Premier jour, programme pas encore prêt : l'accueil le dit en une phrase et propose une seule chose ; Séances et Progrès n'inventent rien, et chaque onglet s'ouvre", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  await t.world(() => {
    const S = window.__elanJ.store;
    S.update("neuf", (/** @type {any} */ w) => ({ ...w, clients: w.clients.map((/** @type {any} */ c) => (c.id === "julie" ? { ...c, programId: undefined, nextProgram: undefined } : c)), days: { ...w.days, julie: {} }, messages: [], checkins: [], decisions: [] }));
  });
  await t.step("« Léa prépare ton programme » : une phrase, un bouton, pas de « Commencer »", async () => {
    await t.go("#/eleve");
    await t.see(/Léa prépare ton programme/);
    await t.notSee(/^Commencer$/m, "« Commencer » sans programme");
    ok((await fullButtons(t)).join() === "Écrire à Léa", `boutons pleins : ${await fullButtons(t)}`);
    await onScreen(t.btn(/^Écrire à Léa$/), "« Écrire à Léa »");
    await t.shot("accueil");
  });
  await t.step("Séances et Progrès : ce qui viendra, sans chiffre inventé ni « 0 »", async () => {
    await t.go("#/eleve/seances");
    await t.notSee(/undefined|NaN|\b0 séance/, "Séances montre un compte vide");
    await t.shot("seances");
    await t.go("#/eleve/progres");
    await t.notSee(/undefined|NaN|\b0 (?:kg|séance|record)/, "Progrès montre un compte vide");
    await t.shot("progres");
  });
  await t.step("« Écrire à Léa » ouvre le fil, prêt à écrire", async () => {
    await t.go("#/eleve");
    await t.tap(/^Écrire à Léa$/);
    await t.page.getByRole("textbox", { name: /^Message à Léa/ }).first().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("le champ pour écrire à Léa n'est pas là"); });
  });
});

J("E138", "élève", "Moi : six lignes ; chaque page s'ouvre, dit ce qu'elle contient et revient ; rien ne s'est perdu (exporter, effacer, arrêter, thème, taille, mots du sport, installer)", { key: true, se: true }, async t => {
  await t.enterStudent("Julie");
  /** Ouvre une page de Moi, vérifie ce qu'elle contient, revient. @param {string} page @param {RegExp[]} want */
  const visit = async (page, want) => {
    await openMoi(t, page);
    for (const re of want) await t.see(re);
    await t.shot(page);
    await t.tap(/^Retour/);
    await t.page.waitForFunction(() => /\/moi$/.test(location.hash), null, { timeout: 5000 }).catch(() => { throw new Check(`« Retour » de « ${page} » ne revient pas à Moi`); });
    await t.page.waitForTimeout(300);
  };
  await t.step("la liste : une ligne par question, aucun bouton plein", async () => {
    await t.tap(/^Moi$/);
    for (const re of [/Julie Moreau/, /Ce que Léa voit/, /Ma santé/, /Mon cycle/, /Mes données/, /Affichage/, /Aide/]) await t.see(re);
    ok(!(await fullButtons(t)).length, `boutons pleins dans Moi : ${await fullButtons(t)}`);
    await t.shot("moi");
  });
  await t.step("Mon suivi, Mes données, Affichage, Aide : chaque page et son retour", async () => {
    await visit("suivi", [/Mon objectif/, /Niveau Complet, choisi par Léa/, /Arrêter mon suivi avec Léa/]);
    await visit("donnees", [/Exporter mes données/, /Exporter vers une autre app/, /Effacer mes données/]);
    await visit("affichage", [/Thème/, /Taille du texte/, /Cacher mon poids/]);
    await visit("aide", [/Poser une question/, /Les mots du sport/, /Mentions et confidentialité/]);
  });
  await t.step("Affichage › « Sombre » : tout de suite, et gardé après rechargement", async () => {
    await openMoi(t, "affichage");
    await t.tap(/^Sombre$/);
    const theme = () => t.page.evaluate(() => document.documentElement.dataset.theme || getComputedStyle(document.body).colorScheme);
    ok(/dark|sombre/i.test(await theme()), `thème : ${await theme()}`);
    await t.reload("demo");
    ok(/dark|sombre/i.test(await theme()), `thème après rechargement : ${await theme()}`);
    await t.see(/Taille du texte/, { msg: "le rechargement quitte la page « Affichage »" });
    await t.shot("sombre");
    await t.tap(/^Auto$/);
  });
});

J("E139", "élève", "Progrès et Séances : une phrase et trois lignes, puis une page par question ; « Retour » revient ; poids caché, plus un seul kilo du corps sur l'écran principal", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  const back = async (/** @type {RegExp} */ re) => {
    await t.tap(/^Retour/);
    await t.page.waitForFunction((/** @type {string} */ x) => new RegExp(x).test(location.hash), re.source, { timeout: 5000 }).catch(() => { throw new Check("« Retour » ne revient pas à la liste"); });
    await t.page.waitForTimeout(300);
  };
  await t.step("Progrès : la réponse d'abord, puis trois lignes ; chacune ouvre sa page et revient", async () => {
    await t.tap(/^Progrès$/);
    const rows = await linesOf(t.page.locator("#app .scroll"));
    ok(rows.filter(x => /^(?:Mes records|Mes exercices|Poids et photos|Ma régularité)/.test(x)).length === 3, `lignes : ${rows.join(" | ")}`);
    await t.shot("progres");
    for (const [p, re] of /** @type {[string, RegExp][]} */ ([["records", /kg/], ["poids", /Mensurations/], ["regularite", /semaine/]])) {
      await openProgres(t, p);
      await t.see(re);
      await t.shot(p);
      await back(/\/progres$/);
    }
  });
  await t.step("poids caché : l'écran principal n'en donne plus aucun chiffre", async () => {
    await engineDo(t, "Cacher mon poids", "return E.hideWeight(w, { clientId: 'julie', hide: true })");
    const row = await textOf(t.btn(/^Poids et photos/).first());
    ok(/caché/.test(row) && !/\d ?kg/.test(row), `ligne : ${row}`);
  });
  await t.step("Séances : la semaine, la suite ; « Mon programme » et « Historique » ont leur page", async () => {
    await t.tap(/^Séances$/);
    await t.see(/À venir/);
    await t.shot("seances");
    await t.tap(/^Mon programme/);
    await t.see(/Séance A/);
    await t.see(/Séance C/);
    await t.shot("programme");
    await back(/\/seances$/);
    await t.tap(/^Historique/);
    await t.page.locator("#app .scroll button.row").first().waitFor({ state: "visible", timeout: 6000 }).catch(() => { throw new Check("l'historique est vide"); });
    await t.shot("historique");
    await back(/\/seances$/);
  });
});

J("E140", "élève", "En séance : « J'ai mal » toujours sous les yeux, un seul bouton plein à chaque étape ; « ⋯ » garde le reste (remplacer, plan, revenir, arrêter), et « Quitter » ne perd rien", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  const one = async (/** @type {string} */ where) => {
    const l = await fullButtons(t);
    ok(l.length === 1, `${where} : ${l.length} boutons pleins (${l.join(", ")})`);
    await onScreen(t.btn(/^J'ai mal$/), `« J'ai mal » (${where})`, .9); // la barre d'avancée passe sur le bas de sa zone de toucher
  };
  /** Ce que propose « ⋯ » pendant la séance, puis le menu se referme. */
  const menu = async () => {
    await t.tap(/^Autres actions/, ".sa-head");
    const l = (await linesOf(await t.sheetOpen(/./))).join(" | ");
    await t.page.keyboard.press("Escape");
    await t.sheetClosed();
    return l;
  };
  await t.step("mobilité : un bouton, « Mobilité faite » ; on peut la passer", async () => {
    await startToday(t);
    await one("mobilité");
    ok(/Passer la mobilité/.test(await menu()), "« Passer la mobilité » a disparu");
    await t.shot("mobilite");
    await warmDone(t);
  });
  await t.step("exercice : « Série faite » ; « ⋯ » : remplacer, plan, revenir, mots du sport, terminer, arrêter", async () => {
    await one("exercice");
    const m = await menu();
    for (const re of [/Remplacer /, /Plan de la séance/, /Revenir en arrière/, /Les mots du sport/, /Terminer/, /Arrêter là/]) ok(re.test(m), `il manque ${re} dans « ⋯ » : ${m}`);
    await t.shot("exercice");
    await t.page.locator(".sa-dock .sa-do").first().click();
    await one("repos");
    await t.see(/Ajouter 15 secondes|\+ ?15/);
    await t.shot("repos");
  });
  await t.step("« Quitter », puis « Reprendre » : la série notée est là", async () => {
    await t.tap(/^Quitter/);
    await t.see(/En cours/i);
    await t.see(/Séance B · exercice 1 sur 5/);
    ok((await fullButtons(t)).join() === "Reprendre", `boutons pleins : ${await fullButtons(t)}`);
    await t.shot("accueil-en-cours");
    await t.tap(/^Reprendre$/);
    ok((await runCount(t)).done === 1, `séries après la reprise : ${(await runCount(t)).done}`);
  });
});

J("E141", "élève", "Un message de Léa : une ligne avec son visage sur l'accueil, partie une fois lue ; plusieurs : leur nombre ; sa réponse au bilan se dit comme telle", { se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await t.enterStudent("Julie");
  const row = () => t.page.locator(".sa-lines").getByRole("button", { name: /Léa/ }).locator("visible=true");
  /** L'accueil relit l'heure toutes les 30 s : un message daté d'à l'instant s'y voit au tour suivant. */
  const tick = async () => { await t.page.clock.runFor(31000); await t.page.waitForTimeout(200); };
  const say = async (/** @type {string} */ text) => { await engineDo(t, "Message", `return E.sendMessage(w, { clientId: "julie", from: "coach", kind: "texte", text: ${JSON.stringify(text)} }, now)`); await tick(); };
  await t.step("lue, la ligne disparaît", async () => {
    await t.go("#/eleve/fil");
    await t.page.waitForTimeout(600);
    await t.go("#/eleve");
    ok(!(await row().count()), "un message déjà lu reste sur l'accueil");
  });
  await t.step("un message : ses premiers mots ; le toucher ouvre le fil", async () => {
    await say("Pense à ta gourde ce soir.");
    ok(/Pense à ta gourde ce soir/.test(await textOf(row().first())), `ligne : ${await textOf(row().first())}`);
    await t.shot("un-message");
    await say("Et à ta serviette !");
    ok(/2 messages de Léa/.test(await plain(textOf(row().first()))), `ligne : ${await textOf(row().first())}`);
    await row().first().click();
    await t.see(/Pense à ta gourde ce soir/);
    await t.page.waitForTimeout(600);
    await t.go("#/eleve");
    ok(!(await row().count()), "les messages lus restent sur l'accueil");
  });
  await t.step("sa réponse au bilan : « Léa a répondu à ton bilan »", async () => {
    const id = await t.world((/** @type {any} */ w) => (w.checkins.filter((/** @type {any} */ c) => c.clientId === "julie").pop() || {}).id);
    ok(id, "la démo n'a plus de bilan de Julie");
    await engineDo(t, "Réponse", `return { ...w, messages: [...w.messages, { id: "m-j141", clientId: "julie", from: "coach", kind: "texte", text: "Belle semaine, on continue.", at: now, ref: { type: "bilan", id: ${JSON.stringify(id)}, label: "Bilan" } }] }`);
    await tick();
    ok(/Léa a répondu à ton bilan/.test(await plain(textOf(row().first()))), `ligne : ${await textOf(row().first())}`);
    await t.shot("reponse-au-bilan");
  });
});

J("E142", "solo", "Sans coach, les mêmes écrans simples : accueil, Séances, Progrès, Moi et leurs pages s'ouvrent sans jamais parler d'un coach", { key: true, se: true }, async t => {
  await t.page.clock.install({ time: MONDAY_0930 });
  await soloStart(t, { first: "Mila" });
  const alone = async (/** @type {string} */ where) => t.notSee(/\bLéa\b|\bton coach\b|\bvos messages\b/i, `${where} parle d'un coach à quelqu'un qui n'en a pas`);
  await t.step("accueil : « Commencer », seul bouton plein", async () => {
    ok((await fullButtons(t)).join() === "Commencer", `boutons pleins : ${await fullButtons(t)}`);
    await onScreen(t.btn(/^Commencer$/), "« Commencer »");
    await alone("l'accueil");
    ok(!/undefined|null/.test(await heroMenu(t)), "« ⋯ » de la carte est vide ou cassé");
    await t.shot("accueil");
  });
  await t.step("chaque page se lit, et « Retour » ramène à son onglet", async () => {
    for (const p of ["seances", "seances/programme", "seances/historique", "progres", "progres/records", "progres/poids", "progres/regularite", "moi", "moi/donnees", "moi/affichage", "moi/aide", "bilan", "forme", "dicter"]) {
      await t.go(`#/solo/${p}`);
      ok((await t.text()).trim().length > 20, `${p} est vide`);
      await alone(p);
      if (p.includes("/")) {
        await t.tap(/^Retour/);
        await t.page.waitForFunction((/** @type {string} */ x) => location.hash === `#/solo/${x}`, p.split("/")[0], { timeout: 5000 }).catch(() => { throw new Check(`« Retour » de ${p} n'y ramène pas`); });
      }
    }
  });
  await t.step("Moi : mon profil, mon programme, mes habitudes, à un toucher", async () => {
    await t.go("#/solo/moi");
    for (const [row, title] of /** @type {[RegExp, RegExp][]} */ ([[/^Mon profil/, /^Mon profil$/], [/^Mon programme/, /^Mon programme$/], [/^Mes habitudes/, /^Mes habitudes$/]])) {
      await t.tap(row);
      await t.sheetOpen(title);
      await t.page.keyboard.press("Escape");
      await t.sheetClosed();
    }
    await t.shot("moi");
  });
});

/* ============================== Exécution ============================== */

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "cache-control": "no-store" };

/** Réseau du contexte : localhost seulement ; le relais d'IA est simulé ou coupé ; tout le reste est bloqué. */
async function installNetwork(ctx, t) {
  await ctx.route("**/*", async route => {
    const req = route.request();
    const u = req.url();
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(u)) return route.continue();
    if (REMOTE && u.startsWith(BASE)) return route.continue(); // --base : le site en ligne lui-même (le relais reste simulé)
    if (RELAY.test(u)) {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...CORS, "access-control-allow-methods": "POST, OPTIONS" } });
      let body = null;
      try { body = JSON.parse(req.postData() || "null"); } catch { body = null; }
      const fn = (body && body.fn) || "?";
      const input = (body && body.input) || {};
      const n = t.aiCalls.filter(c => c.fn === fn).length + 1;
      t.aiCalls.push({ fn, kind: input.kind, text: typeof input.text === "string" ? input.text.slice(0, 200) : input.intent, own: typeof input.own === "string" ? input.own.slice(0, 200) : undefined, at: Date.now(), step: t.rec.current });
      const h = t.aiHandler;
      let r = null;
      if (h) { try { r = h(fn, input, n); } catch (e) { t.rec.errors.push({ step: t.rec.current, text: `simulation IA : ${e.message}` }); r = null; } }
      if (!r || r.abort) return route.abort("internetdisconnected").catch(() => {});
      if (r.hang) return; // le relais ne répond jamais : c'est le délai de l'app qui doit trancher
      if (r.delayMs) await new Promise(res => setTimeout(res, r.delayMs));
      if (r.text != null) return route.fulfill({ status: r.status || 200, contentType: "text/plain", body: r.text, headers: CORS }).catch(() => {});
      return route.fulfill({ status: r.status || 200, contentType: "application/json", body: JSON.stringify(r.json), headers: CORS }).catch(() => {});
    }
    return route.abort("blockedbyclient").catch(() => {});
  });
}

/** Erreurs JavaScript et console. Les échecs réseau que le parcours provoque lui-même (relais coupé ou simulé en
 * erreur, requêtes externes bloquées) ne sont pas des erreurs de l'app. */
function watch(page, rec, tag = "") {
  page.on("pageerror", e => rec.errors.push({ step: rec.current, text: `${tag}${String(e.stack || e).split("\n").slice(0, 4).join(" | ").slice(0, 600)}` }));
  page.on("console", m => {
    if (m.type() !== "error") return;
    const txt = m.text();
    const loc = m.location() || {};
    if (/^Failed to load resource/.test(txt) && (!loc.url || RELAY.test(loc.url) || !/^http:\/\/127\.0\.0\.1/.test(loc.url))) return;
    if (rec.cut && (rec.cut.test(loc.url || "") || rec.cut.test(txt))) return; // fichiers que le parcours coupe lui-même (`slowFiles`)
    rec.errors.push({ step: rec.current, text: `${tag}${txt.slice(0, 500)}` });
  });
}

/** Options d'un contexte de navigateur neuf. */
const ctxOptions = ctxDef => ({
  ...ctxDef.opts, locale: "fr-FR", timezoneId: "Europe/Paris", permissions: ["microphone", "clipboard-read", "clipboard-write"],
  serviceWorkers: SW ? "allow" : "block", acceptDownloads: true,
});

function selected(def) {
  if (!ONLY) return true;
  const re = new RegExp(ONLY, "i");
  return re.test(def.id) || re.test(def.title) || re.test(def.space);
}

const fmtS = ms => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

/** @param {any} ctxDef @param {JourneyDef} def @param {any} browser @param {string} base */
async function runOne(ctxDef, def, browser, base) {
  const rec = { id: def.id, space: def.space, title: def.title, ctx: ctxDef.name, status: "OK", step: "", reason: "", steps: [], errors: [], audit: [], end: [], notes: [], aiCalls: [], shots: {}, ms: 0, current: "ouverture" };
  if (def.absent) { rec.status = "ABSENT"; rec.reason = def.absent; return rec; }
  if (def.needsAI && !hasRecordings()) { rec.status = "IGNORÉ"; rec.reason = `réponses IA enregistrées introuvables dans ${AI_DIR} (option --ai)`; return rec; }
  const shotDir = join(OUT, "shots", ctxDef.name);
  mkdirSync(shotDir, { recursive: true });
  const t0 = Date.now();
  const contexts = [];
  /** Contexte de navigateur neuf (stockage vide), mêmes règles réseau et mêmes contrôles. */
  const spawn = async (tag = "") => {
    const ctx = await browser.newContext(ctxOptions(ctxDef));
    contexts.push(ctx);
    if (START) await ctx.clock.install({ time: START });
    const page = await ctx.newPage();
    const t = makeT({ page, ctx, base, rec, ctxDef, browser, shotDir, def });
    await installNetwork(ctx, t);
    watch(page, rec, tag);
    return t;
  };
  const t = await spawn();
  t.spawn = spawn;
  let failure = null;
  let timer;
  try {
    await Promise.race([
      def.run(t),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Check(`parcours trop long (plus de ${Math.round(JOURNEY_MS / 1000)} s)`)), JOURNEY_MS); }),
    ]);
  } catch (e) {
    failure = e;
  }
  clearTimeout(timer);
  const pageNow = t.current ? t.current.page : t.page;
  if (failure) {
    rec.status = "ÉCHEC";
    rec.step = failure.step || rec.current;
    rec.reason = failure instanceof Check ? failure.message : String(failure.message || failure).split("\n")[0].slice(0, 300);
    rec.shots.echec = join(shotDir, `${def.id}-echec.png`);
    await pageNow.screenshot({ path: rec.shots.echec }).catch(() => {});
  } else {
    rec.current = "fin";
    // Fin cohérente : on laisse 3 s au plus aux chargements pour se terminer.
    let problems = [];
    for (let i = 0; i < 12; i++) {
      problems = await pageNow.evaluate(endStateInPage).catch(e => [`page illisible : ${e.message}`]);
      if (!problems.length) break;
      await pageNow.waitForTimeout(250);
    }
    rec.end = problems;
    await t.audit("fin");
  }
  rec.shots.fin = join(shotDir, `${def.id}-fin.png`);
  await pageNow.screenshot({ path: rec.shots.fin }).catch(() => {});
  rec.aiCalls = t.aiCalls.map(c => ({ ...c, at: undefined }));
  for (const c of contexts) await c.close().catch(() => {});
  rec.ms = Date.now() - t0;
  if (rec.status === "OK") {
    const err = rec.errors[0], au = rec.audit[0];
    if (err) { rec.status = "ÉCHEC"; rec.step = err.step; rec.reason = `erreur JavaScript : ${err.text.split(" | ")[0].slice(0, 220)}`; }
    else if (au) { rec.status = "ÉCHEC"; rec.step = au.step; rec.reason = `${au.kind} : ${au.text}`; }
    else if (rec.end.length) { rec.status = "ÉCHEC"; rec.step = "fin"; rec.reason = `état de fin : ${rec.end.join(" ; ")}`; }
  }
  delete rec.current;
  return rec;
}

function line(r) {
  const tag = r.status.padEnd(7);
  const head = `${tag}${r.id.padEnd(5)}${r.ctx.padEnd(14)}${r.title}`;
  const notes = (r.notes || []).map(n => `\n         ↳ remarque (${n.step}) : ${n.text}`).join("");
  if (r.status === "OK") return `${head} (${fmtS(r.ms)})${notes}`;
  if (r.status === "ÉCHEC") return `${head} — étape « ${r.step} » : ${r.reason} (${fmtS(r.ms)})${notes}`;
  return `${head} — ${r.reason}`;
}

if (LIST) {
  for (const d of JOURNEYS) console.log(`${d.id.padEnd(5)}${d.space.padEnd(6)}${d.key ? "★ " : "  "}${d.absent ? "[absent] " : ""}${d.title}`);
  process.exit(0);
}

mkdirSync(OUT, { recursive: true });
// --base : rejoue les parcours sur un site déjà en ligne (ex. https://…github.io/coach-pro/) au lieu du serveur local.
const REMOTE = opt("--base", "");
const { server, url: BASE } = REMOTE ? { server: null, url: REMOTE.endsWith("/") ? REMOTE : `${REMOTE}/` } : await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const keys = CTX === "tout" ? ["iphone", "ecran", "se"] : [CTX];
/** @type {[any, JourneyDef][]} */
const plan = [];
for (const k of keys) {
  const ctxDef = CONTEXTS[k];
  if (!ctxDef) { console.error(`Contexte inconnu : ${k} (iphone, ecran, se ou tout)`); process.exit(2); }
  for (const def of JOURNEYS.filter(selected)) {
    if (def.only && def.only !== k) continue;
    if (k === "ecran" && !def.key && def.only !== "ecran") continue;
    if (k === "se" && !def.se && def.only !== "se") continue;
    plan.push([ctxDef, def]);
  }
}
const results = { started: new Date().toISOString(), finished: "", base: BASE, ai: AI_DIR, sw: SW, only: ONLY || null, totals: {}, journeys: /** @type {any[]} */ ([]) };
const save = () => {
  const totals = {};
  for (const r of results.journeys) totals[r.status] = (totals[r.status] || 0) + 1;
  results.totals = totals;
  writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 2));
};
console.log(`Élan — ${plan.length} parcours · IA simulée depuis ${AI_DIR}${hasRecordings() ? "" : " (introuvable)"} · sortie ${OUT}`);
for (const [ctxDef, def] of plan) {
  const r = await runOne(ctxDef, def, browser, BASE);
  results.journeys.push(r);
  console.log(line(r));
  save();
}
results.finished = new Date().toISOString();
save();
await browser.close();
server?.close();
const tt = results.totals;
console.log(`\n${Object.entries(tt).map(([k, v]) => `${k} : ${v}`).join(" · ")} — résultats : ${join(OUT, "results.json")}`);
process.exitCode = tt["ÉCHEC"] ? 1 : 0;
