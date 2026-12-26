// @ts-check
// Moi (coach), en liste courte : chaque ligne a sa page, une phrase au plus ; rien de ce qui se réglait n'a disparu.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { ICONS } from "../../src/ui/icon-data.js";
import { CoachSettings, LINES } from "../../src/views/coach/settings.js";
import { ruleShort, ruleTexts, replyShort, REPLY_PRESETS } from "../../src/views/coach/settings-rules.js";
import { PricesPage, pricesOf } from "../../src/views/coach/settings-prices.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const NOW = Date.parse("2026-12-21T09:30:00Z");
const WORLD = simulate({ now: NOW });
const FORBIDDEN = /soign|guéri|rééduc|diagnosti|thérapi|patient|ordonnance|prescription/i;
const words = (/** @type {string} */ s) => (s.match(/[\p{L}\p{N}]+/gu) || []).length;

/** « Moi », sur une page donnée. @param {string} page @param {World} [w] */
async function moi(page, w = WORLD) {
  await store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
  return rendu(() => html`<${Screen}><${MemoryNav} start=${`/coach/moi${page ? `/${page}` : ""}`}><${CoachSettings} base="/coach" page=${page} /><//><//>`);
}

test("Moi : une ligne par page, un titre, une phrase courte, une icône qui existe ; huit lignes, et la version", async () => {
  assert.deepEqual(LINES.map(l => l.id), ["profil", "elan", "facon", "copilote", "tarifs", "compte", "donnees", "affichage", "aide"]);
  for (const l of LINES) {
    const sub = l.sub(WORLD);
    assert.ok(/** @type {any} */ (ICONS)[l.icon], l.icon);
    assert.ok(words(sub) <= 7 && !/undefined|null/.test(sub), `${l.id} : ${sub}`);
  }
  const v = await moi("");
  assert.equal(v.nodes(n => n.type === "button").length, 9);
  assert.match(v.text(), /Léa Martin Mon profil et ma marque .*Mon élan \d.* séances depuis le début.*Ma façon de coacher.*Mon copilote.*Mes tarifs Ce que paie chaque élève.*Mes données.*Affichage.*Aide et mentions/);
  assert.equal(v.nodes(n => /\b(primary|inverse)\b/.test(String(n.props.class))).length, 0, "aucun bouton plein");
});

test("Moi : chaque page s'ouvre avec son titre et « Retour » ; une adresse inconnue montre la liste", async () => {
  const seen = { profil: /Modifier mon profil.*Ma couleur.*Tu dis plutôt.*Premier message.*Celui de l'app/, facon: /Séance manquée.*Montée des charges.*Seuil de douleur.*Délai de réponse.*Plus de réglages/,
    copilote: /Bilans préparés.*Ce qui part à l'IA/, tarifs: /Par mois.*Au forfait.*À la séance.*Le prix d'Élan/, donnees: /Sauvegarder.*Le dossier d'un élève.*Ce que contient la sauvegarde/,
    affichage: /Thème.*Auto.*Clair.*Sombre/, aide: /Je veux….*Ajouter un élève.*Noter un paiement reçu/ };
  for (const [id, re] of Object.entries(seen)) {
    const v = await moi(id);
    assert.match(v.text(), re, id);
    assert.match(v.text(), /^Retour/, id);
    assert.equal(v.nodes(n => n.type === "h1" || n.props["aria-level"] === "1").length, 1, `${id} : un seul titre principal`);
  }
  assert.match((await moi("nimporte")).text(), /Mon copilote/);
});

test("Délai de réponse : « sous 24 h » se choisit sans allumer « Autre » (RC1-30)", async () => {
  const on = (/** @type {any} */ v) => v.nodes((/** @type {any} */ n) => n.type === "button" && n.props["aria-pressed"] === "true" && /^(?:dans la journée|sous \d+ h.*|Autre|Rien d'annoncé)$/.test(n.text.trim())).map((/** @type {any} */ n) => n.text.trim());
  const with_ = (/** @type {string|undefined} */ d) => /** @type {World} */ ({ ...WORLD, coach: { .../** @type {any} */ (WORLD.coach), replyDelay: d } });
  for (const p of REPLY_PRESETS) assert.deepEqual(on(await moi("facon", with_(p))), [p]);
  assert.deepEqual(on(await moi("facon", with_("sous 72 h"))), ["Autre"]);
  assert.deepEqual(on(await moi("facon", with_(undefined))), ["Rien d'annoncé"]);
});

test("Mes tarifs : dans un vrai espace, rien sur le prix d'Élan ni sur une démo (RC1-34)", async () => {
  await store.init(/** @type {any} */ ({ ...WORLD, ns: "test" })).catch(() => {});
  const page = (/** @type {string} */ ns) => rendu(() => html`<${Screen}><${MemoryNav} start="/pro/moi/tarifs"><${PricesPage} base="/pro" w=${{ ...WORLD, ns }} coach=${WORLD.coach} /><//><//>`).text();
  assert.match(page("demo"), /Le prix d'Élan/);
  assert.doesNotMatch(page("pro"), /Le prix d'Élan|hypothèse|démo/i);
});

test("Façon de coacher : douze mots au plus sous chaque réglage, le détail exact derrière « ? », les neuf règles présentes", async () => {
  for (const missed of ["decaler", "sauter", "rattraper_weekend"]) for (const progression of ["double", "lineaire", "ressenti"]) for (const mode of ["toutes", "signaux", "jamais"])
    for (const on of [true, false]) for (const word of ["élève", "client"]) {
      const r = /** @type {any} */ ({ ...E.DEFAULT_RULES, missed, progression, deload: { mode, every: 6 }, autoProgression: on, short: on, reprise: on ? "meme" : "douceur", assistant: on ? "saisies" : "saisies_questions" });
      const s = ruleShort(r, word);
      assert.deepEqual(Object.keys(s).sort(), Object.keys(ruleTexts(r, word)).sort());
      for (const [k, t] of Object.entries(s)) assert.ok(t.length > 10 && words(t) <= 13 && !/undefined|null|NaN/.test(t) && !FORBIDDEN.test(t), `${k} : ${t}`);
    }
  for (const p of [...REPLY_PRESETS, ""]) assert.ok(words(replyShort(p, "client")) <= 13, replyShort(p, "client"));
  const v = await moi("facon");
  assert.doesNotMatch(v.text(), /tous les réglages|Semaine allégée/);
  await v.tap(/^Plus de réglages/);
  assert.match(v.text(), /Progression des charges.*Semaine allégée.*Reprise après une coupure.*Version courte.*Assistant de l'élève/);
  assert.equal(v.nodes(n => String(n.props.class) === "cc-rule").length, 9);
  assert.doesNotMatch(v.text(), /−20 % après quatre semaines/);
  await v.tap("En savoir plus : Reprise après une coupure");
  assert.match(v.text(), /−20 % après quatre semaines/);
  await v.tap("Moins de détails : Reprise après une coupure");
  assert.doesNotMatch(v.text(), /−20 % après quatre semaines/);
});

test("Mes tarifs : chacun sous sa formule, une seule fois ; un suivi terminé n'y est plus ; personne encore : on invite", async () => {
  const groups = pricesOf(WORLD);
  assert.deepEqual(groups.map(g => g.title), ["Par mois", "Au forfait", "À la séance"]);
  assert.equal(groups.reduce((n, g) => n + g.clients.length, 0), WORLD.clients.filter(c => c.status !== "termine").length);
  const gone = E.setClientStatus(WORLD, { clientId: "gerard", status: "termine" }, NOW);
  assert.deepEqual(pricesOf(gone).map(g => g.title), ["Par mois", "Au forfait"]);
  const v = await moi("tarifs");
  await v.tap(/^Julie Moreau, 150 € : changer son tarif$/);
  assert.match(v.text(), /Formule et tarif/, "la même feuille que dans sa fiche");
  const none = await moi("tarifs", /** @type {any} */ ({ ...WORLD, clients: [] }));
  assert.match(none.text(), /Pas encore de tarif.*Ajouter un élève/);
});
