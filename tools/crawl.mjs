// Robot de parcours : ouvre chaque écran de la démo (accueil, coach, élève, solo, présentation, invitation), en
// iPhone (393×852) et en grand écran (1440×900), clair et sombre. Relève les erreurs JavaScript, les débordements
// horizontaux (aussi sur le plus petit iPhone, et avec la plus grande taille de texte), les textes suspects (undefined, NaN…), les cibles trop petites, les textes tronqués dans les boutons,
// les zones de tap agrandies qui prendraient le tap d'un autre contrôle,
// puis (iPhone clair) clique chaque bouton sûr de chaque écran en repartant de la démo de départ.
// L'IA est coupée (le relais est bloqué) : ce sont les replis locaux qui tournent.
// Usage : NODE_PATH=/usr/local/lib/node_modules_global node tools/crawl.mjs [--quick] [--no-click] [--out dossier] [--only coach|eleve|...]
//   [--textes] : toutes les phrases lues à l'écran, dans <out>/textes.tsv (écran, phrase) ;
//   [--clicks se-clair] : clique les boutons dans ce contexte-là (défaut : iphone-clair) ; [--ctx se-clair] : ce contexte seulement.
//   [--at 2027-01-03T22:00:00+01:00] : l'app comme si on l'ouvrait à cet instant (la démo se cale sur le jour) ;
//   [--mot client] : le coach dit « client » (ou « athlète ») dans Réglages : « élève » ne doit plus paraître chez lui.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serve } from "./serve.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = opt("--out", "/tmp/elan-crawl");
const ONLY = opt("--only", "");
const QUICK = flag("--quick");
const CLICK = !flag("--no-click");
const CLICKS_IN = opt("--clicks", "iphone-clair");
const TEXTS = flag("--textes");
const AT = opt("--at", "");
const MOT = opt("--mot", "");
if (AT && !Number.isFinite(Date.parse(AT))) { console.error(`--at : date illisible (${AT})`); process.exit(2); }
mkdirSync(join(OUT, "shots"), { recursive: true });

const IPHONE = {
  viewport: { width: 393, height: 852 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
};
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const CONTEXTS = QUICK
  ? [{ name: "iphone-clair", ...IPHONE, colorScheme: "light" }]
  : [
    { name: "iphone-clair", ...IPHONE, colorScheme: "light" },
    { name: "iphone-sombre", ...IPHONE, colorScheme: "dark" },
    { name: "ecran-clair", ...DESKTOP, colorScheme: "light" },
    { name: "ecran-sombre", ...DESKTOP, colorScheme: "dark" },
    // Le plus petit téléphone, et l'élève qui a choisi « Très grande » dans Moi → Affichage : les écrans, sans les clics.
    { name: "se-clair", ...IPHONE, viewport: { width: 320, height: 568 }, colorScheme: "light" },
    { name: "iphone-tres-grand-texte", ...IPHONE, colorScheme: "light", textSize: "tres-grande" },
    // Le pire des deux : petit téléphone et très grand texte.
    { name: "se-tres-grand-texte", ...IPHONE, viewport: { width: 320, height: 568 }, colorScheme: "light", textSize: "tres-grande" },
    // Le coach en salle avec sa tablette, et un téléphone tourné pendant la séance.
    { name: "ipad", ...IPHONE, viewport: { width: 820, height: 1180 }, colorScheme: "light" },
    { name: "ipad-paysage", ...IPHONE, viewport: { width: 1180, height: 820 }, colorScheme: "light" },
    { name: "iphone-paysage", ...IPHONE, viewport: { width: 844, height: 390 }, colorScheme: "light" },
  ];
const SKIP_LABEL = /quitter la démo|repartir de zéro|supprimer|effacer|réinitialiser|se déconnecter|tout oublier|retirer l'accès|mettre fin/i;
const SUSPICIOUS = /\bundefined\b|\bNaN\b|\[object Object\]|\bInfinity\b|\bnull\b|PROVISOIRE|\bTODO\b|lorem ipsum|\{\{|\$\{/;

const report = { started: new Date().toISOString(), contexts: {}, totals: { screens: 0, clicks: 0, errors: 0, issues: 0 } };

const { server, url: BASE } = await serve({ port: 0 });
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

/** Attend que l'app ait fini de charger l'écran. */
async function settle(page, ms = 350) {
  await page.waitForFunction(() => !document.querySelector(".boot"), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

/** Phrases lues à l'écran (--textes), une seule fois chacune, avec le premier écran où elles paraissent. @type {Map<string, string>} */
const phrases = new Map();
/** Retire les textes du contrôle et les garde pour la relecture. @param {any} a @param {string} where */
function keepText(a, where) {
  if (!a) return a;
  if (TEXTS) for (const t of a.text || []) for (const l of String(t).split("\n")) { const x = l.trim(); if (x.length > 3 && !phrases.has(x)) phrases.set(x, where); }
  delete a.text;
  return a;
}

/** Contrôles d'un écran, dans la page. */
async function audit(page) {
  return page.evaluate(SUSPICIOUS_SRC => {
    const SUSP = new RegExp(SUSPICIOUS_SRC);
    const vw = innerWidth, vh = innerHeight;
    const out = { overflow: [], suspicious: [], small: [], clipped: [], brokenImg: [], stolen: [] };
    const vis = el => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true);
    const desc = el => {
      const t = (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 60);
      return `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}${t ? ` « ${t} »` : ""}`;
    };
    const clippedBy = el => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (["auto", "scroll", "hidden", "clip"].includes(s.overflowX)) return true;
        if (s.transform !== "none") return true; // téléphone mis à l'échelle, feuilles qui glissent
      }
      return false;
    };
    const se = document.scrollingElement;
    if (se && se.scrollWidth > vw + 1) out.overflow.push(`la page dépasse l'écran : ${se.scrollWidth}px pour ${vw}px`);
    const root = document.querySelector("#app") || document.body;
    // Une zone qui coupe ce qui dépasse, décalée toute seule : l'écran remonte et laisse un vide en bas (clavier, focus).
    for (const el of [se, ...root.querySelectorAll("*")]) if (el && (el.scrollTop > 1 || el.scrollLeft > 1) && (el === se || getComputedStyle(el).overflowY === "hidden")) out.overflow.push(`${el === se ? "la page" : desc(el)} a glissé de ${Math.round(el.scrollTop || el.scrollLeft)} px`);
    for (const el of root.querySelectorAll("*")) {
      if (!vis(el)) continue;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if ((b.right > vw + 1 || b.left < -1) && !clippedBy(el)) out.overflow.push(`${desc(el)} sort de l'écran (${Math.round(b.left)}→${Math.round(b.right)})`);
    }
    // Un graphique qui coupe ses propres textes : « 10,5 min » se lisait « 0,5 min » sur l'axe.
    for (const t of root.querySelectorAll("svg text")) {
      const s = t.closest("svg").getBoundingClientRect(), b = t.getBoundingClientRect();
      if (b.width && (b.left < s.left - 1 || b.right > s.right + 1)) out.overflow.push(`graphique : « ${t.textContent} » coupé de ${Math.round(Math.max(s.left - b.left, b.right - s.right))} px`);
    }
    // Un mot écrasé à rien (un nom dans une colonne que les autres ont mangée) : il est là, personne ne le lit.
    for (const el of root.querySelectorAll("*")) {
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue || "").join("").trim();
      if (own.length < 4 || el.closest(".sr-only, svg, option") || !el.getClientRects().length) continue;
      const cs = getComputedStyle(el), w = el.getBoundingClientRect().width;
      if (cs.visibility === "hidden" || cs.display === "inline" || w >= parseFloat(cs.fontSize) * 1.6) continue;
      if (cs.position === "absolute" && w <= 2) continue; // caché exprès (lecteur d'écran)
      out.overflow.push(`${desc(el)} écrasé : ${Math.round(w)} px de large, illisible`);
    }
    const text = root.innerText || "";
    for (const line of text.split("\n")) if (SUSP.test(line)) out.suspicious.push(line.trim().slice(0, 120));
    // Tout ce qui se lit à l'écran, sous-titres et textes préremplis compris : --textes les garde pour la relecture.
    out.text = [text, ...[...root.querySelectorAll("textarea, input:not([type=hidden])")].map(e => e.value || e.placeholder || ""), ...[...root.querySelectorAll("[aria-label]")].map(e => e.getAttribute("aria-label") || "")];
    const CTRL = "button, a[href], [role=button], [role=tab], [role=switch], [role=checkbox], input:not([type=hidden]), select, textarea";
    for (const el of root.querySelectorAll(CTRL)) {
      if (!vis(el) || el.closest(".sr-only")) continue;
      // Un tap sur la partie visible d'un contrôle doit lui revenir, jamais à la zone agrandie (pseudo-élément) d'un voisin.
      const rr = el.getBoundingClientRect();
      // Un bouton plus large que la page qui défile de haut en bas : son texte est coupé au bord, sans rien pour le voir.
      // (Une rangée qui défile de côté, elle, est faite pour ça.)
      if (el.classList.contains("chip") && rr.height > 50) {
        const cs = getComputedStyle(el.parentElement);
        if (cs.flexWrap === "nowrap" && cs.overflowX !== "visible") out.overflow.push(`${desc(el)} écrasé sur plusieurs lignes dans une rangée qui défile (${Math.round(rr.width)} × ${Math.round(rr.height)} px)`);
      }
      // Le texte d'un bouton ne touche pas ses bords : il passe à la ligne ou le bouton grandit.
      if (el.classList.contains("btn") && !el.classList.contains("icon-only")) {
        const range = document.createRange(); range.selectNodeContents(el);
        const t = range.getBoundingClientRect();
        if (t.width && (t.right > rr.right - 3 || t.left < rr.left + 3)) out.overflow.push(`${desc(el)} : le texte touche le bord du bouton (${Math.round(t.left - rr.left)} et ${Math.round(rr.right - t.right)} px)`);
      }
      const page = el.closest(".scroll, .sheet-body, .page"), row = [];
      for (let p = el.parentElement; p && p !== page; p = p.parentElement) if (p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX !== "visible") row.push(p);
      if (page && !row.length && rr.width && rr.height) {
        const pr = page.getBoundingClientRect();
        if (rr.right > pr.right + 1 || rr.left < pr.left - 1) out.overflow.push(`${desc(el)} coupé au bord de la page (${Math.round(rr.left)}→${Math.round(rr.right)} dans ${Math.round(pr.left)}→${Math.round(pr.right)})`);
      }
      // parties du contrôle réellement visibles : hors des conteneurs qui le coupent (défilement), rien à vérifier
      const clips = [];
      for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX !== "visible" || s.overflowY !== "visible") clips.push(p.getBoundingClientRect());
      }
      const inBox = (r, x, y, m = 0) => x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;
      for (const [fx, fy] of [[.5, .5], [.15, .5], [.85, .5], [.5, .15], [.5, .85]]) {
        const x = rr.left + rr.width * fx, y = rr.top + rr.height * fy;
        if (!rr.width || !rr.height || x < 0 || y < 0 || x >= vw || y >= vh) continue;
        if (clips.some(c => !inBox(c, x, y, -1))) continue;
        const hit = document.elementFromPoint(x, y);
        if (!hit || el.contains(hit)) continue;
        const other = hit.closest(CTRL);
        if (!other || other === el || other.contains(el)) continue;
        if (inBox(other.getBoundingClientRect(), x, y, 1)) continue; // recouvrement réel (feuille, barre collante)
        out.stolen.push(`${desc(other)} prend le tap de ${desc(el)}`);
        break;
      }
      const r0 = el.getBoundingClientRect();
      const b = { width: r0.width, height: r0.height, top: r0.top, bottom: r0.bottom };
      if (!b.width || !b.height || b.bottom < 0 || b.top > vh) continue;
      const inline = el.tagName === "A" && getComputedStyle(el).display === "inline";
      // zone de tap agrandie par un pseudo-élément absolu à marges négatives (::before ou ::after)
      let gw = 0, gh = 0;
      for (const ps of ["::before", "::after"]) {
        const cs = getComputedStyle(el, ps);
        if (cs.content === "none" || cs.position !== "absolute") continue;
        const ext = v => Math.max(0, -(parseFloat(v) || 0));
        gw = Math.max(gw, ext(cs.left) + ext(cs.right)); gh = Math.max(gh, ext(cs.top) + ext(cs.bottom));
      }
      b.width += gw; b.height += gh;
      if (!inline && Math.min(b.width, b.height) < 32 && !el.closest(".livebar")) out.small.push(`${desc(el)} ${Math.round(b.width)}×${Math.round(b.height)}`);
      for (const t of [el, ...el.querySelectorAll("*")]) {
        const s = getComputedStyle(t);
        if ((s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none") && (t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1)) { out.clipped.push(desc(el)); break; }
      }
    }
    for (const img of root.querySelectorAll("img")) if (img.complete && img.naturalWidth === 0 && vis(img)) out.brokenImg.push(img.getAttribute("src") || "");
    for (const k of Object.keys(out)) if (k !== "text") out[k] = [...new Set(out[k])].slice(0, 25);
    return out;
  }, SUSPICIOUS.source);
}

/** Identifiants utiles pour construire les routes (lus dans le monde chargé). */
async function ids(page) {
  return page.evaluate(async base => {
    const { store } = await import(`${base}src/lib/store.js`);
    if (!store.has()) return null;
    const w = store.get();
    const me = w.clients.find(c => c.id === w.me?.clientId) || w.clients[0];
    const { TEMPLATES } = await import(`${base}src/domain/templates.js`);
    const tpl = (w.templates || [])[0] || TEMPLATES[0];
    const prog = (w.programs || []).find(p => p.id === me?.programId) || (w.programs || [])[0];
    const session = prog?.sessions?.[0];
    return { clientId: me?.id || "", clients: w.clients.map(c => c.id), templateId: tpl?.id || "", programId: prog?.id || "", sessionId: session?.id || "" };
  }, BASE);
}

/** Démo de départ gardée en mémoire de page, pour repartir du même état avant chaque série de clics. */
async function snapshot(page) {
  await page.evaluate(async base => {
    const { store } = await import(`${base}src/lib/store.js`);
    // @ts-ignore
    window.__elan0 = structuredClone(store.get());
  }, BASE);
}
/** Le mot du coach pour ses élèves, comme dans Réglages (--mot). @param {any} page @param {string} word */
async function sayWord(page, word) {
  await page.evaluate(async ([base, v]) => {
    const { store } = await import(`${base}src/lib/store.js`);
    store.update("Mot", w => ({ ...w, coach: { ...w.coach, word: v } }));
  }, [BASE, word]);
}
async function restore(page) {
  await page.evaluate(async base => {
    const { store } = await import(`${base}src/lib/store.js`);
    // @ts-ignore
    if (window.__elan0) await store.init(structuredClone(window.__elan0));
  }, BASE);
}

function routesFor(space, id) {
  if (space === "coach") {
    const r = ["", "eleves"];
    if (id.clientId) r.push(`eleve/${id.clientId}`);
    r.push("inviter", "inviter?liste=1", "inviter?envoyer=1", "bilans", "gere", "programmes");
    if (id.templateId) r.push(`programme/${id.templateId}`);
    if (id.programId) r.push(`programme/${id.programId}`);
    r.push("importer");
    if (id.templateId) r.push(`assigner/${id.templateId}`);
    r.push("activite", "moi");
    return r.map(x => `/coach${x ? "/" + x : ""}`);
  }
  const r = ["", "forme", "dicter", "seances"];
  if (id.sessionId) r.push(`seance/${id.sessionId}`);
  r.push("progres", "fil", "assistant", "bilan", "moi", "confidentialite", "cycle", "sante");
  return r.map(x => `/eleve${x ? "/" + x : ""}`);
}

/** Clique chaque bouton sûr de l'écran `route`, un par un, en repartant de l'état de départ. */
async function clickAll(page, route, rec) {
  await restore(page);
  await page.evaluate(r => { location.hash = `#${r}`; }, route);
  await settle(page);
  const count = await page.evaluate(() => document.querySelectorAll("#app button:not([disabled]), #app [role=button], #app a[href^='#'], #app [role=tab], #app [role=switch]").length);
  const max = QUICK ? Math.min(count, 25) : Math.min(count, 70);
  for (let i = 0; i < max; i++) {
    await restore(page);
    await page.evaluate(r => { if (location.hash !== `#${r}`) location.hash = `#${r}`; }, route);
    await settle(page, 200);
    const target = await page.evaluateHandle(i => document.querySelectorAll("#app button:not([disabled]), #app [role=button], #app a[href^='#'], #app [role=tab], #app [role=switch]")[i] || null, i);
    const el = target.asElement();
    if (!el) continue;
    const label = await el.evaluate(e => (e.getAttribute("aria-label") || e.innerText || e.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 60));
    const visible = await el.isVisible().catch(() => false);
    if (!visible || SKIP_LABEL.test(label)) continue;
    const before = rec.errors.length;
    try { await el.click({ timeout: 2500 }); } catch { continue; }
    await page.waitForTimeout(300);
    rec.clicks++;
    const a = keepText(await audit(page).catch(() => null), `${route} → « ${label || `#${i}`} »`);
    const after = rec.errors.slice(before);
    if (after.length || a?.suspicious.length || a?.overflow.length) {
      rec.clickIssues.push({ route, label: label || `#${i}`, errors: after, suspicious: a?.suspicious || [], overflow: a?.overflow || [] });
    }
    await page.keyboard.press("Escape").catch(() => {});
  }
}

const CTX = opt("--ctx", "");
for (const ctxDef of CONTEXTS.filter(c => !CTX || c.name === CTX)) {
  const { name, textSize = "", ...ctxOpts } = /** @type {any} */ (ctxDef);
  const ctx = await browser.newContext({ ...ctxOpts, locale: "fr-FR", timezoneId: "Europe/Paris", permissions: ["microphone"] });
  await ctx.route(/supabase\.co|anthropic\.com/, r => r.abort());
  if (AT) await ctx.clock.install({ time: new Date(AT) });
  if (textSize) await ctx.addInitScript(v => { try { localStorage.setItem("elan1.text-size", v); } catch { /* rien */ } }, textSize);
  const page = await ctx.newPage();
  const rec = { screens: [], errors: [], clickIssues: [], clicks: 0 };
  let current = "";
  page.on("pageerror", e => rec.errors.push({ where: current, text: String(e.stack || e).slice(0, 600) }));
  // L'IA est coupée exprès pendant la visite (route bloquée plus haut) : son échec n'est pas une erreur de l'app, sa réponse de secours se lit à l'écran.
  page.on("console", m => { if (m.type() === "error" && !/supabase\.co|anthropic\.com/.test(m.location()?.url || "")) rec.errors.push({ where: current, text: m.text().slice(0, 400) }); });
  const shoot = async (tag) => {
    const file = `${name}__${tag.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "accueil"}.png`;
    await page.screenshot({ path: join(OUT, "shots", file) }).catch(() => {});
    return file;
  };
  const visit = async (route) => {
    current = route;
    await page.evaluate(r => { location.hash = `#${r}`; }, route);
    await settle(page);
    const a = keepText(await audit(page), route);
    const shot = await shoot(route);
    rec.screens.push({ route, shot, ...a });
  };

  // Accueil
  current = "/";
  await page.goto(BASE + "index.html#/");
  await settle(page, 600);
  rec.screens.push({ route: "/", shot: await shoot("accueil"), ...keepText(await audit(page), current) });

  // Démo : coach puis élève
  await page.evaluate(() => { location.hash = "#/coach"; });
  await settle(page, 800);
  const id = await ids(page);
  if (!id) rec.errors.push({ where: "/coach", text: "la démo ne s'est pas chargée" });
  else {
    if (MOT) await sayWord(page, MOT);
    await snapshot(page);
    for (const space of ["coach", "eleve"]) {
      if (ONLY && ONLY !== space) continue;
      for (const r of routesFor(space, id)) await visit(r);
    }
    if (!ONLY || ONLY === "presentation") if (ctxOpts.viewport.width >= 1100) await visit("/presentation");
    if (!ONLY || ONLY === "invitation") {
      current = "/rejoindre";
      const link = await page.evaluate(async base => {
        const m = await import(`${base}src/views/shared/invite-link.js`);
        return m.inviteLink({ coach: { firstName: "Sam", lastName: "Robot", color: "#2F6BFF", word: "élève" }, student: { firstName: "Nora", level: "essentiel", goal: "remise_en_forme", templateId: "" }, code: "ROBOT1" }, `${base}index.html`);
      }, BASE).catch(e => { rec.errors.push({ where: "/rejoindre", text: `inviteLink : ${e}` }); return ""; });
      if (link) {
        await page.goto(link);
        await settle(page, 900);
        rec.screens.push({ route: "/rejoindre → /eleve", shot: await shoot("invitation"), ...keepText(await audit(page), current) });
      }
    }
    if (CLICK && name === CLICKS_IN) {
      await page.goto(BASE + "index.html#/coach");
      await settle(page, 800);
      if (MOT) await sayWord(page, MOT);
      await snapshot(page);
      const id2 = await ids(page);
      for (const space of ["coach", "eleve"]) {
        if (ONLY && ONLY !== space) continue;
        for (const r of routesFor(space, id2 || id)) { current = `${r} (clics)`; await clickAll(page, r, rec); }
      }
    }
  }
  if (!ONLY || ONLY === "solo") {
    // Solo : accueil d'un nouveau venu (aucun monde solo)
    current = "/solo";
    await page.evaluate(() => { location.hash = "#/solo"; });
    await settle(page, 600);
    rec.screens.push({ route: "/solo", shot: await shoot("solo"), ...keepText(await audit(page), current) });
  }
  report.contexts[name] = rec;
  report.totals.screens += rec.screens.length;
  report.totals.clicks += rec.clicks;
  report.totals.errors += rec.errors.length;
  report.totals.issues += rec.screens.reduce((a, s) => a + s.overflow.length + s.suspicious.length + s.brokenImg.length + s.stolen.length, 0) + rec.clickIssues.length;
  await ctx.close();
}

await browser.close();
server.close();
report.finished = new Date().toISOString();
writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
if (TEXTS) writeFileSync(join(OUT, "textes.tsv"), [...phrases].map(([t, w]) => `${w}\t${t}`).join("\n"));

// Résumé lisible
const lines = [`# Parcours du robot — ${report.finished}`, "", `Écrans : ${report.totals.screens} · clics : ${report.totals.clicks} · erreurs JS : ${report.totals.errors} · problèmes : ${report.totals.issues}`, ""];
for (const [name, rec] of Object.entries(report.contexts)) {
  lines.push(`## ${name}`);
  const errs = [...new Map(rec.errors.map(e => [`${e.where}|${e.text.split("\n")[0]}`, e])).values()];
  if (errs.length) { lines.push("", "Erreurs JS :"); for (const e of errs.slice(0, 40)) lines.push(`- ${e.where} : ${e.text.split("\n").slice(0, 3).join(" | ")}`); }
  for (const s of rec.screens) {
    const bad = [...s.overflow.map(x => `débordement : ${x}`), ...s.suspicious.map(x => `texte suspect : ${x}`), ...s.brokenImg.map(x => `image cassée : ${x}`), ...s.stolen.map(x => `tap volé : ${x}`)];
    const soft = [...s.small.map(x => `petite cible : ${x}`), ...s.clipped.map(x => `texte tronqué : ${x}`)];
    if (bad.length || soft.length) { lines.push("", `### ${s.route}`); for (const b of bad) lines.push(`- ❌ ${b}`); for (const b of soft.slice(0, 8)) lines.push(`- ⚠️ ${b}`); }
  }
  if (rec.clickIssues.length) { lines.push("", "Après un clic :"); for (const c of rec.clickIssues.slice(0, 60)) lines.push(`- ${c.route} → « ${c.label} » : ${[...c.errors.map(e => e.text.split("\n")[0]), ...c.suspicious.map(x => `texte suspect : ${x}`), ...c.overflow.map(x => `débordement : ${x}`)].join(" ; ")}`); }
  lines.push("");
}
writeFileSync(join(OUT, "resume.md"), lines.join("\n"));
console.log(lines.slice(0, 3).join("\n"));
console.log(`Rapport : ${join(OUT, "resume.md")}`);
