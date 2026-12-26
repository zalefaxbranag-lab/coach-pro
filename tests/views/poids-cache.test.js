// @ts-check
// « Cacher mon poids » : plus aucun chiffre de poids, ni courbe, sur aucun écran de l'élève ; ses pesées restent notées ; le coach les
// voit toujours, sait qu'il ne faut pas les citer, et ses réponses prêtes n'en parlent plus. Et la balance qui ne se propose pas d'office
// quand ce n'est pas le moment (grossesse, alimentation, moins de 18 ans, poids déjà bas). Vrais écrans, rendus sans navigateur (tests/rendu.js).
import { test, mock, before, after } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { html, useState } from "../../src/lib/html.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { store } from "../../src/lib/store.js";
import { weighCheck } from "../../src/domain/plausible.js";
import { studentWhy } from "../../src/engine/proposals.js";
import { Screen } from "../../src/ui/screen.js";
import { ready } from "../../src/ui/lazy.js";
import { StudentShell } from "../../src/views/student/shell.js";
import { usePastFlow } from "../../src/views/student/past-day.js";
import { weighPlace, weighShown } from "../../src/views/student/today-parts.js";
import { measuresOffered } from "../../src/views/student/my-measures.js";
import { localCtx, placeOf } from "../../src/views/student/assistant-ctx.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { TrendsSection } from "../../src/views/coach/client-trends.js";
import { bilanFacts, bilanRequests, copilotFacts } from "../../src/views/coach/queue-ai.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const DAY = "2026-12-21", TZ = "Europe/Paris", NOW = tsAt(DAY, 9, 30, TZ);
const sp = (/** @type {unknown} */ s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");
const BASE = E.syncWorld(simulate({ now: NOW, seed: DEMO_SEED }), NOW);
const C = (/** @type {World} */ w, /** @type {string} */ id) => /** @type {any} */ (E.clientOf(w, id));
const hide = (/** @type {World} */ w, /** @type {string} */ id, on = true) => E.hideWeight(w, { clientId: id, hide: on });

before(async () => { await ready("nutrition"); mock.timers.enable({ apis: ["Date"], now: NOW }); });
after(() => mock.timers.reset());

/** Les élèves de la démo qui se pèsent. */
const WEIGHED = BASE.clients.filter(c => Object.entries(E.daysOf(BASE, c.id) || {}).some(([k, d]) => d.weight && k >= addDays(DAY, -30))).map(c => c.id);
/** Tous les kilos de cette personne : ses pesées des quatre derniers mois et leurs moyennes, comme l'app les écrit. @param {World} w @param {string} id */
function kilosOf(w, id) {
  const out = new Set(), days = E.daysOf(w, id) || {};
  for (const p of E.weightSeries(days, addDays(DAY, -120), DAY)) for (const v of [p.kg, p.avg7]) if (typeof v === "number") out.add(String(Math.round(v * 10) / 10).replace(".", ","));
  return out;
}
/** Les poids écrits dans un texte : « 94,2 kg » d'une pesée, jamais la charge d'un exercice. @param {string} text @param {Set<string>} kilos */
const found = (text, kilos) => [...sp(text).matchAll(/[^.·|]{0,40}?(\d{2,3}(?:,\d)?) ?kg[^.·|]{0,30}/g)].filter(m => kilos.has(m[1])).map(m => m[0].trim());

/** L'app de cette personne sur ce téléphone. @param {World} w @param {string} id */
const onPhone = (w, id) => store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: id } })).catch(() => {});
const ROUTES = ["/eleve", "/eleve/progres", "/eleve/progres/records", "/eleve/progres/poids", "/eleve/progres/regularite", "/eleve/moi", "/eleve/moi/suivi", "/eleve/moi/donnees", "/eleve/moi/affichage", "/eleve/bilan", "/eleve/fil", "/eleve/seances", "/eleve/forme", "/eleve/confidentialite", "/eleve/nutrition", "/eleve/nutrition/semaine", "/eleve/nutrition/journee", "/eleve/nutrition/idees", "/eleve/nutrition/reglages"];
const screenOf = (/** @type {string} */ path) => rendu(() => html`<${MemoryNav} start=${path}><${Screen}><${StudentShell} base="/eleve" mode="demo" /><//><//>`);
/** La feuille d'un jour passé, ouverte comme depuis « Noter ou corriger hier ». @param {{ id: string, date: string }} p */
function Past({ id, date }) {
  const w = store.get(), past = usePastFlow({ w, me: C(w, id), now: NOW, base: "/eleve", mode: "demo" }), [asked, ask] = useState(false);
  if (!asked) { ask(true); past.openDay(date); }
  return past.sheets;
}
/** @param {string} id @param {string} date */
async function daySheet(id, date) {
  const v = rendu(() => html`<${MemoryNav} start="/eleve"><${Screen}><${Past} id=${id} date=${date} /><//><//>`);
  await v.act(() => {});
  return sp(v.text());
}

test("poids caché : plus un chiffre de poids sur les écrans de l'élève, et il y en avait", async () => {
  assert.ok(WEIGHED.length >= 6, WEIGHED.join(", "));
  let before = 0;
  for (const id of WEIGHED) {
    const kilos = kilosOf(BASE, id);
    /** Tout ce qui se lit, fil du coach à part : un message déjà envoyé ne se réécrit pas. @param {World} w */
    const read = async w => {
      await onPhone(w, id);
      /** @type {string[]} */
      const out = [];
      for (const r of ROUTES) if (r !== "/eleve/fil") for (const t of found(screenOf(r).text(), kilos)) out.push(`${id} ${r} · ${t}`);
      for (const date of E.backDays(w, id, NOW).slice(0, 7)) for (const t of found(await daySheet(id, date), kilos)) out.push(`${id} ${date} · ${t}`);
      return out;
    };
    before += (await read(BASE)).length;
    // Une charge soulevée peut valoir un poids de la même personne (« 10 × 80 kg ») : ce qui se lit encore est une série.
    const rest = (await read(hide(BASE, id))).filter(t => !/\d+ × \d/.test(t));
    assert.deepEqual(rest, [], id);
  }
  assert.ok(before > 20, `${before} chiffres de poids avant`);
});

test("poids caché : Progrès, Aujourd'hui et les jours passés le disent, et le chiffre revient d'un toucher", async () => {
  await onPhone(hide(BASE, "paul"), "paul");
  assert.match(sp(screenOf("/eleve/progres").text()), /Poids et photos Ton poids est caché/, "la ligne de Progrès le dit");
  const progress = screenOf("/eleve/progres/poids"), text = sp(progress.text());
  assert.match(text, /Ton poids est caché\. Tes pesées restent notées, sans chiffre ni courbe dans ton app\. Léa les voit toujours, et sait que tu préfères ne pas les voir\./);
  assert.doesNotMatch(text, /Poids sur 90 jours|Ta tendance|Objectif 88/);
  const home = screenOf("/eleve");
  assert.match(sp(home.text()), /Mon poids/);
  assert.doesNotMatch(sp(home.text()), /94/, "la ligne « Mon poids » ne dit aucun chiffre");
  await home.tap(/^Mon poids/);
  assert.match(sp(home.text()), /Ton poids reste caché\..*Visible par Léa\./);
  await ready("nutrition"); // chargée à la demande dans l'app (ui/lazy.js)
  const food = sp(screenOf("/eleve/nutrition/reglages").text());
  assert.match(food, /2 310/, "le repère du jour est là");
  assert.match(food, /Calculé d'après tes pesées, ton objectif et tes séances\./, "sans dire son poids");
  const day = Object.keys(E.daysOf(BASE, "paul")).filter(k => E.daysOf(BASE, "paul")[k].weight && k >= addDays(DAY, -7)).pop();
  assert.ok(day);
  assert.match(await daySheet("paul", day), /Pesée Notée, ton poids est caché/);
  await progress.tap("Afficher mon poids");
  assert.equal(E.hidesWeight(C(store.get(), "paul")), false);
  assert.match(sp(progress.text()), /Ta tendance.*Cacher mon poids/);
});

test("poids caché : se peser reste possible, champ vide, question sans chiffre", async () => {
  await onPhone(hide(BASE, "paul"), "paul");
  const v = screenOf("/eleve");
  await v.tap(/^Mon poids/);
  assert.match(sp(v.text()), /Ton poids reste caché\./);
  const field = v.nodes(n => n.type === "input" && /Poids/i.test(String(n.props["aria-label"])))[0];
  assert.ok(field, "le champ s'ouvre");
  assert.equal(field.props.value, "", "jamais prérempli avec sa dernière pesée");
  assert.equal(weighCheck(94.4, 94.2, true), null);
  const q = weighCheck(30, 94.2, true);
  assert.ok(q && /C'est loin de ta dernière pesée\./.test(q.msg) && !/94/.test(q.msg), q ? q.msg : "");
  assert.ok(/94,2/.test(sp((weighCheck(30, 94.2) || { msg: "" }).msg)), "visible : la dernière pesée se cite");
});

test("hideWeight : gardé, réaffiché, pesées intactes ; suit l'élève dans son espace solo et au retour", () => {
  const w = hide(BASE, "paul");
  assert.equal(C(w, "paul").hideWeight, true);
  assert.deepEqual(E.daysOf(w, "paul"), E.daysOf(BASE, "paul"));
  assert.equal(hide(w, "paul"), w, "déjà caché : rien ne change");
  assert.equal(E.hidesWeight(C(hide(w, "paul", false), "paul")), false);
  assert.equal(E.hideWeight(BASE, { clientId: "personne", hide: true }), BASE);
  assert.equal(E.hideWeight(BASE, /** @type {any} */ ({ clientId: "paul" })), BASE);
  const solo = E.soloWorldFrom(E.leaveCoach(w, { clientId: "paul" }, NOW), "paul", NOW);
  assert.ok(solo && E.hidesWeight(solo.clients[0]), "le choix le suit quand son suivi s'arrête");
});

test("ce qui a bougé : l'élève lit une phrase écrite pour lui, sans un mot sur un poids caché", () => {
  /** @param {any} data @param {any} [c] @param {string} [type] */
  const why = (data, c = C(BASE, "antoine"), kind = "calories") => sp(studentWhy(/** @type {any} */ ({ id: "d", clientId: c.id, type: kind, family: "strategie", kind, why: "Proposition : 2 500 → 2 350 kcal par jour, jamais sous 1 810 kcal (métabolisme de base estimé).", data }), c));
  const cut = { from: 2500, to: 2350, reason: "stable", goal: "perte_de_poids" }, hidden = { ...C(BASE, "antoine"), hideWeight: true };
  assert.match(why(cut), /^Ta cible passe de 2 500 à 2 350 kcal par jour\. Ton poids ne bouge plus depuis deux semaines/);
  for (const reason of ["perte", "stable", "hausse", "baisse", "prise"]) for (const goal of ["perte_de_poids", "prise_de_muscle"]) for (const to of [2350, 2650]) {
    const data = { from: 2500, to, reason, goal };
    for (const c of [C(BASE, "antoine"), hidden]) {
      const t = why(data, c);
      assert.match(t, new RegExp(`^Ta cible passe de 2 500 à 2 ${String(to).slice(1)} kcal par jour\\.`), t);
      assert.doesNotMatch(t, /Proposition|métabolisme|RPE|undefined|NaN/, t);
      if (c === hidden) assert.doesNotMatch(t, /poids|balance|maigri|perds/i, t);
    }
  }
});

test("côté coach : les pesées restent, l'app dit de ne pas les citer, et la réponse prête n'en parle plus", async () => {
  const names = /poids|balance/i;
  let told = 0;
  for (const id of WEIGHED) {
    const w = hide(BASE, id), chk = w.checkins.filter(k => k.clientId === id && k.status !== "valide").pop();
    const facts = copilotFacts(w, id, NOW, /** @type {any} */ (null));
    if (C(BASE, id).consent.corps) {
      assert.ok(facts.some(f => /^A choisi de cacher son poids dans son app/.test(f)), id);
      assert.ok(!facts.some(f => /^Poids|kg \(/.test(f)), facts.join(" | "));
    }
    if (!chk) continue;
    const card = { type: "bilan", clientId: id, ref: { checkinId: chk.id } }, was = sp(E.draftFor(BASE, /** @type {any} */ (card), NOW)), now = sp(E.draftFor(w, /** @type {any} */ (card), NOW));
    assert.doesNotMatch(now, /poids (?:stable|[+−])/, now);
    if (/poids (?:stable|[+−])/.test(was)) told++;
    const k = E.freshCheckin(w, chk, NOW), reqs = bilanRequests(w, k, C(w, id), NOW);
    const said = bilanFacts(w, k, C(w, id), NOW);
    assert.ok(!said.some(f => names.test(f) && !/^A choisi de cacher son poids|écrite par/.test(f)), said.join(" | "));
    assert.ok(reqs);
  }
  assert.ok(told >= 1, "au moins une réponse prête en parlait avant");
  const w = hide(BASE, "paul");
  await onPhone(w, "paul");
  const trends = sp(rendu(() => html`<${MemoryNav} start="/coach/eleve/paul"><${Screen}><${TrendsSection} w=${w} client=${C(w, "paul")} now=${NOW} /><//><//>`).text());
  assert.match(trends, /94,2 kg/, "le coach voit toujours ses pesées");
  assert.match(trends, /Paul cache son poids dans son app : évite de lui citer un chiffre\./);
});

test("assistant : « on peut cacher mon poids ? » a sa réponse et son bouton ; déjà caché, il le dit", () => {
  const ask = (/** @type {World} */ w, /** @type {string} */ q) => /** @type {any} */ (localAnswer(q, /** @type {any} */ (localCtx(w, "paul", NOW))));
  for (const q of ["on peut cacher mon poids ?", "je veux plus voir mon poids", "Peut-on masquer mon poids ?", "enlever la courbe de poids"]) {
    const a = ask(BASE, q);
    assert.match(sp(a.reply), /« Cacher mon poids »/, q);
    assert.equal(a.go, "cacher", q);
    assert.equal(ask(hide(BASE, "paul"), q).go, "montrer", q);
  }
  for (const id of ["cacher", "montrer"]) assert.match(String((placeOf(id, true) || {}).path), /^\/moi\?voir=cacher$/);
  // « Je ne veux pas que Léa voie mon poids » n'est pas « je ne veux plus le voir ».
  assert.doesNotMatch(sp(ask(BASE, "je veux pas que Léa voie mon poids").reply), /touche « Cacher mon poids »/);
});

test("la balance et le mètre ne se proposent pas d'office quand ce n'est pas le moment", () => {
  const days = E.daysOf(BASE, "paul"), paul = C(BASE, "paul"), none = {};
  const kid = { ...paul, birthYear: 2010 }, mum = { ...paul, sex: "F", health: { ...(paul.health || {}), answers: { grossesse: true } } };
  assert.equal(weighShown(paul, none, DAY, false), true, "partagé, en Complet");
  for (const c of [kid, mum]) {
    assert.equal(weighShown(c, none, DAY, false), false, "jamais pesé : l'app ne le propose pas");
    assert.equal(weighShown(c, none, DAY, true), false, "en solo non plus");
    assert.equal(weighPlace(c, none, DAY, false), "lien");
    assert.equal(weighShown(c, days, DAY, false), true, "se pèse déjà : la carte reste");
    assert.equal(measuresOffered(c, none, DAY), false);
  }
  const alert = E.reportAlert(BASE, { clientId: "paul", kind: "autre", note: "je me fais vomir après les repas" }, NOW), sick = E.daysOf(alert, "paul");
  assert.equal(E.scaleAside(C(alert, "paul"), sick, DAY), "alimentaire");
  assert.equal(weighShown(C(alert, "paul"), sick, DAY, false), false, "même pesé samedi : plus sous ses yeux");
  assert.equal(weighPlace(C(alert, "paul"), sick, DAY, false), "progres", "ce qui est noté reste dans Progrès");
});
