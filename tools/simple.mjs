// Mesure la charge d'un écran : ce qu'une personne a sous les yeux, en chiffres.
//   node tools/simple.mjs [--root <copie>] [--space coach|eleve|tout] [--out <dossier>] [--w 390] [--h 844]
// Pour chaque écran de la démo : hauteur de la page, boutons et liens visibles (premier écran, puis page entière), mots du
// premier écran, boutons pleins (l'action principale : une seule par écran), avec le budget de docs/SIMPLE.md.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = resolve(arg("root", resolve(dirname(fileURLToPath(import.meta.url)), "..")));
const SPACE = arg("space", "tout"), OUT = arg("out", ""), W = Number(arg("w", 390)), H = Number(arg("h", 844));
/** [nom, adresse, budget : hauteur (px), boutons de la page, boutons du premier écran, mots du premier écran] */
export const SCREENS = {
  accueil: [["Accueil", "#/", 844, 5, 5, 45]],
  coach: [
    ["À traiter", "#/coach", 1420, 18, 9, 70],
    ["Élèves", "#/coach/eleves", 1600, 22, 12, 80],
    ["Fiche élève", "#/coach/eleve/julie", 1200, 14, 12, 70],
    ["Fiche › programme", "#/coach/eleve/julie?tab=programme", 1400, 18, 10, 80],
    ["Fiche › nutrition", "#/coach/eleve/julie?tab=nutrition", 2250, 30, 17, 80],
    ["Programmes", "#/coach/programmes", 1200, 12, 8, 70],
    ["Paiements", "#/coach/activite", 1200, 12, 8, 60],
    ["Moi", "#/coach/moi", 900, 12, 11, 60],
  ],
  eleve: [
    ["Aujourd'hui", "#/eleve", 1200, 13, 7, 70],
    ["Séances", "#/eleve/seances", 1100, 12, 10, 60],
    ["Nutrition", "#/eleve/nutrition", 2100, 34, 17, 80],
    ["Progrès", "#/eleve/progres", 1400, 12, 8, 60],
    ["Moi", "#/eleve/moi", 900, 12, 11, 60],
    ["Forme", "#/eleve/forme", 844, 12, 12, 50],
    ["Bilan", "#/eleve/bilan", 1000, 12, 10, 80],
  ],
};
async function main() {
  const { serve } = await import(`${ROOT}/tools/serve.mjs`);
  const s = await serve({ prefix: "/coach-pro/" });
  const base = s.url;
  const list = SPACE === "tout" ? [...SCREENS.accueil, ...SCREENS.coach, ...SCREENS.eleve] : SCREENS[SPACE];
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "fr-FR", timezoneId: "Europe/Paris" });
  await ctx.route("**/functions/v1/**", r => r.abort());
  const p = await ctx.newPage();
  await p.clock.install({ time: new Date("2026-12-21T09:30:00+01:00") });
  await p.goto(base); await p.waitForTimeout(1200);
  const rows = [];
  if (OUT) mkdirSync(OUT, { recursive: true });
  for (const [name, route, hMax, bMax, b1Max, wMax] of list) {
    if (route.includes("?tab=")) { await p.evaluate(() => { location.hash = "#/coach/eleves"; }); await p.waitForTimeout(400); } // la fiche garde son onglet
    await p.evaluate(x => { location.hash = x; }, route);
    // Le premier écran d'un espace attend la démo et ses fichiers : on mesure quand la page a fini de grandir.
    await p.waitForFunction(() => document.querySelector(".scroll h1, .page h1, h1") && !document.querySelector(".boot, .loading-screen"), null, { timeout: 20000 }).catch(() => {});
    for (let last = -1, i = 0; i < 12; i++) {
      await p.waitForTimeout(350);
      const h = await p.evaluate(() => Math.max(0, ...[...document.querySelectorAll(".scroll")].map(e => e.scrollHeight)) + document.querySelectorAll("button").length);
      if (h === last && i > 1) break;
      last = h;
    }
    const m = await p.evaluate(({ H }) => {
      const bar = [...document.querySelectorAll(".tabbar, .demo-top, .sb-demo-age")];
      const inBar = e => bar.some(x => x.contains(e));
      const roots = [...document.querySelectorAll(".scroll")].filter(e => e.offsetHeight);
      const sc = roots.sort((a, b) => b.scrollHeight - a.scrollHeight)[0] || document.scrollingElement;
      const seen = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 2 && r.height > 2 && c.visibility !== "hidden" && c.display !== "none" && Number(c.opacity) > 0.05; };
      const all = [...document.querySelectorAll("button, a[href], input, select, textarea, [role=button], [role=tab], [role=switch], [role=radio]")]
        .filter(e => seen(e) && !inBar(e) && !e.closest("[aria-hidden=true]") && !e.closest("[inert]"));
      const uniq = all.filter(e => !all.some(o => o !== e && o.contains(e)));
      const tab = document.querySelector(".tabbar"), floor = tab && tab.offsetHeight ? tab.getBoundingClientRect().top : H;
      const first = uniq.filter(e => { const r = e.getBoundingClientRect(); return r.top < floor - 8 && r.bottom > 0; });
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let words = 0;
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const e = n.parentElement; if (!e || !n.data.trim() || inBar(e) || !seen(e) || e.closest("script,style,.sr-only")) continue;
        const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect();
        if (r.top < floor - 4 && r.bottom > 0 && r.width > 1) words += (n.data.match(/[\p{L}\p{N}]+/gu) || []).length;
      }
      const full = uniq.filter(e => /\bprimary\b|\binverse\b/.test(e.className)).length;
      return { h: Math.round(sc ? sc.scrollHeight : 0), b: uniq.length, b1: first.length, words, full };
    }, { H });
    if (OUT) await p.screenshot({ path: `${OUT}/${name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-")}.png` });
    rows.push({ name, ...m, hMax, bMax, b1Max, wMax });
  }
  await b.close(); s.server.close();
  const f = (v, max) => `${String(v).padStart(5)}${v > max ? " ✗" : " ✓"}/${max}`;
  console.log("écran".padEnd(20), "hauteur".padEnd(13), "boutons page".padEnd(13), "1er écran".padEnd(11), "mots 1er".padEnd(11), "pleins");
  for (const r of rows) console.log(r.name.padEnd(20), f(r.h, r.hMax).padEnd(13), f(r.b, r.bMax).padEnd(13), f(r.b1, r.b1Max).padEnd(11), f(r.words, r.wMax).padEnd(11), r.full);
  if (OUT) writeFileSync(`${OUT}/mesure.json`, JSON.stringify(rows, null, 1));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
