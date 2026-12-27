// @ts-check
// L'onglet « Nutrition » de la fiche : la semaine en un coup d'œil, un bravo d'un toucher, un échange réglé là où le coach répond, une
// journée type proposée puis enregistrée ; et rien de ce que l'élève n'a pas partagé. Les vrais composants, sans navigateur (tests/rendu.js).
import test, { before, after, mock } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { tsAt } from "../../src/lib/dates.js";
import { Screen } from "../../src/ui/screen.js";
import { ready } from "../../src/ui/lazy.js";
import { DEMO_SEED } from "../../src/config.js";
import { simulate } from "../../src/demo/simulate.js";
import * as E from "../../src/engine/index.js";
import { CoachShell } from "../../src/views/coach/shell.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const DAY = "2026-12-21", TZ = "Europe/Paris", NOW = tsAt(DAY, 12, 20, TZ), ID = "julie";
const sp = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
const RAW = E.syncWorld(simulate({ now: NOW, seed: DEMO_SEED }), NOW);
const open = (/** @type {World} */ w) => store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: ID } })).catch(() => {});
const at = (/** @type {string} */ path) => rendu(() => html`<${MemoryNav} start=${path}><${Screen}><${CoachShell} base="/coach" mode="demo" /><//><//>`);
const tab = (id = ID) => at(`/coach/eleve/${id}?tab=nutrition`);
const C = (id = ID) => /** @type {any} */ (E.clientOf(store.get(), id));
const last = (id = ID) => /** @type {any} */ (store.get().messages.filter(m => m.clientId === id).pop());
/** Julie demande du pain à la place de ses flocons d'avoine. @param {World} w */
const asked = w => { const m = /** @type {any} */ (E.planOf(E.clientOf(w, ID))).meals[0], from = m.foods[0]; return E.askSwap(w, { clientId: ID, planId: m.id, from: from.name, to: E.swapsFor(from, [], "matin")[0] }, NOW); };

before(async () => { await ready("fiche-nutrition"); mock.timers.enable({ apis: ["Date"], now: NOW }); });
after(() => mock.timers.reset());

test("la semaine d'un coup d'œil : moyenne, repère, repas du jour, journée type, suivis", async () => {
  await open(RAW);
  const v = tab(), t = sp(v.text());
  assert.match(t, /Sa semaine.*1 \d{3} kcal par jour en moyenne, repère 2 110/);
  assert.match(t, /Protéines \d+ \/ 105 g.*Glucides \d+ \/ 265 g.*Lipides \d+ \/ 70 g/);
  assert.match(t, /Hier.*Porridge banane et amandes.*Petit-déjeuner · 540 kcal/);
  assert.match(t, /Sa journée type.*depuis le 2 déc.*2 076 kcal, repère 2 110/);
  assert.match(t, /« Sauté » 3 fois en sept jours/);
  assert.match(t, /Repères et affichage.*Complète, 2 110 kcal et 105 g de protéines.*Ses suivis.*Fruits et légumes et café/);
  assert.doesNotMatch(t, /Undefined|NaN|undefined|null/);
  // Un autre jour, d'un toucher : ses repas à lui, et ce que Julie a dit sauter.
  await v.tap(/^vendredi 18 décembre/);
  assert.match(sp(v.text()), /Vendredi.*Julie a sauté la collation\./);
  // Un repas pas noté ne s'appelle jamais « sauté » : elle ne l'a pas dit.
  await v.tap(/^jeudi 17 décembre/);
  assert.match(sp(v.text()), /Jeudi/);
  assert.doesNotMatch(sp(v.text()).replace(/« Sauté »/g, ""), /saut[ée]/i);
});

test("un repas ouvert : ce qu'il y a dedans, puis un bravo d'un toucher qui part avec le nom du plat ; il s'annule", async () => {
  await open(RAW);
  const v = tab();
  await v.tap(/^Omelette, pommes de terre et salade/);
  assert.match(sp(v.text()), /Dîner, hier.*655 kcal.*Pommes de terre.*Féliciter d'un toucher/);
  await v.tap("Belle assiette !");
  assert.equal(last().text, "Belle assiette ! Ton dîner d'hier : Omelette, pommes de terre et salade.");
  assert.equal(last().from, "coach");
  assert.match(sp(v.text()), /« Belle assiette ! » : envoyé à Julie\./);
  await v.tap(/^Omelette, pommes de terre et salade/);
  assert.match(sp(v.text()), /Tu as écrit : Belle assiette !/);
  assert.equal(v.nodes(n => n.type === "button" && /Bien joué !/.test(JSON.stringify(n.props.children || ""))).length, 0, "un seul bravo par repas");
});

test("un échange demandé : compté une seule fois, réglé dans l'onglet comme dans la réponse", async () => {
  await open(asked(RAW));
  const v = tab();
  assert.match(sp(v.text()), /Pain complet à la place de flocons d'avoine.*Julie le demande pour le petit-déjeuner\..*kcal/);
  await v.tap("D'accord");
  assert.equal(C().mealPlan.asks, undefined);
  assert.equal(C().mealPlan.meals[0].foods[0].name, "Pain complet");
  assert.match(sp(v.text()), /C'est changé dans sa journée type, et Julie le lit dans vos messages\./);
  // Le même, depuis la conversation : la carte est sous sa question, le texte prêt ne promet rien.
  await open(asked(RAW));
  const m = at(`/coach/eleve/${ID}?tab=fil`);
  assert.match(sp(m.text()), /Pain complet à la place de flocons d'avoine/);
  await m.tap("Non");
  assert.equal(C().mealPlan.asks, undefined);
  assert.equal(C().mealPlan.meals[0].foods[0].name, "Flocons d'avoine", "rien n'a changé");
});

test("pas de journée type : l'app en propose une à sa taille, le coach l'enregistre, l'élève la reçoit ; ça s'annule", async () => {
  await open(RAW);
  const v = tab("antoine"), was = store.get().messages.length;
  await v.tap("Proposer une journée");
  assert.match(sp(v.text()), /Journée type d'Antoine.*Petit-déjeuner.*Déjeuner.*Dîner/);
  await v.tap("Enregistrer");
  const plan = C("antoine").mealPlan, k = E.planTotal(plan.meals).kcal;
  assert.equal(plan.by, "coach");
  assert.ok(Math.abs(k - 2500) / 2500 < 0.05, `${k} kcal`);
  assert.equal(store.get().messages.length, was + 1);
  assert.match(sp(v.text()), /Journée type d'Antoine enregistrée\. Antoine la trouve dans sa nutrition\./);
  await v.tap("Annuler");
  assert.equal(C("antoine").mealPlan, undefined);
});

test("« Sans chiffres » : ni calories, ni grammes, nulle part dans l'onglet", async () => {
  await open(E.updateClient(RAW, { clientId: ID, patch: { nutrition: "habitudes" } }, NOW));
  const v = tab(), t = sp(v.text());
  assert.doesNotMatch(t, /kcal|\d g\b|protéines|glucides/i);
  assert.match(t, /Sa semaine.*Sa journée type.*Sans chiffres/);
  await v.tap(/^Porridge banane et amandes/);
  assert.doesNotMatch(sp(v.text()), /kcal|\d g\b/);
});

test("pas partagé, ou pas de nutrition : c'est dit, avec le geste qui aide", async () => {
  await open(E.setConsent(RAW, { clientId: ID, scope: "nutrition", value: false }, NOW));
  const t = sp(tab().text());
  assert.match(t, /Julie garde ses repas pour soi.*Son app lui propose une fois de te les montrer, après un repas noté\..*Lui en parler/);
  assert.doesNotMatch(t, /1 788|Omelette, pommes de terre et salade ·|Sa semaine/);
  assert.doesNotMatch(t, /« Sauté »/, "ce qu'elle a dit sauter ne se devine pas non plus");
  await open(E.updateClient(RAW, { clientId: ID, patch: { nutrition: "aucune" } }, NOW));
  const v = tab();
  assert.match(sp(v.text()), /Pas de nutrition avec Julie/);
  await v.tap("L'allumer");
  assert.equal(E.nutritionModeOf(C()), "macros");
  assert.match(sp(v.text()), /Sa semaine.*1 \d{3} kcal par jour en moyenne/);
  assert.match(sp(v.text()), /Nutrition allumée pour Julie\. .*L'onglet arrive dans son app\./);
});
