// @ts-check
// Fiche élève d'un coup d'œil (docs/SIMPLE.md) : « Suivi » dit la semaine et le jour, le reste en une ligne par sujet ; « Infos » dit qui est cette personne ;
// chaque détail a sa page. Rien de noté : rien à l'écran. Ce qui touche à la sécurité garde sa couleur et sa phrase.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { Changes, SuiviTab, changesOf } from "../../src/views/coach/client-suivi.js";
import { InfosTab, healthSay } from "../../src/views/coach/client-infos.js";
import { ClientView } from "../../src/views/coach/client.js";
import { moneySay } from "../../src/views/coach/client-admin.js";
import { rulesSay } from "../../src/views/coach/client-rules.js";
import { trendsSay } from "../../src/views/coach/client-trends.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris"), W = E.syncWorld(simulate({ seed: 20261220, now: NOW }), NOW);
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** @param {World} w @param {string} id @param {Partial<Client>|any} patch @returns {World} */
const put = (w, id, patch) => ({ ...w, clients: w.clients.map(c => (c.id === id ? { ...c, ...patch } : c)) });
const flat = (/** @type {string} */ s) => s.replace(/[\s\u00a0\u202f]+/g, " ").trim();
/** @param {any} View @param {World} w @param {string} id @param {any} [props] */
function show(View, w, id, props = {}) {
  /** @type {string[]} */
  const pages = [];
  const v = rendu(() => html`<${MemoryNav} start="/coach"><${Screen}><${View} w=${w} client=${C(w, id)} now=${NOW} base="/coach" who=${C(w, id).firstName} waiting=${false} far=${false} away=${false}
    notShared="" onOpen=${() => {}} onEdit=${() => pages.push("fiche")} onPage=${(/** @type {string} */ p) => pages.push(p)} ...${props} /><//><//>`);
  return { v, pages, text: flat(v.text()) };
}

test("Suivi : la semaine, ce qui est prévu, puis une ligne par sujet (ce qui a changé compris), chacune sa page", async () => {
  const s = show(SuiviTab, W, "julie");
  assert.match(s.text, /Sa semaine 3 séances prévues/, "lundi matin : ce qui vient, pas un zéro");
  assert.match(s.text, /Prévu aujourd'hui : Séance B/);
  const n = changesOf(W, C(W, "julie"), NOW).length;
  assert.ok(n > 1 && new RegExp(`${n} changements Le dernier : `).test(s.text), "les changements tiennent sur une ligne");
  assert.match(s.text, /Ses progrès \d+ séances sur 12 en 4 semaines/);
  assert.match(s.text, /Séances passées \d+ séances, la dernière /);
  assert.doesNotMatch(s.text, /Pas encore noté|Assiduité|—/);
  for (const [re, page] of /** @type {[RegExp, string][]} */ ([[/^Sa semaine/, "semaine"], [/^\d+ changements/, "changements"], [/^Ses progrès/, "tendances"], [/^Séances passées/, "passees"]])) {
    const b = s.v.nodes(n => n.type === "button" && re.test(flat(n.text)));
    assert.equal(b.length, 1, page);
    await s.v.act(() => b[0].props.onClick({}));
    assert.equal(s.pages.pop(), page);
  }
});

test("Suivi : un changement de l'app dit pourquoi au toucher, et s'annule de là", async () => {
  await store.init({ ...W, ns: "test" }).catch(() => {});
  const id = W.clients.map(c => c.id).find(k => E.receiptsFor(W, k, NOW, { by: "coach" }).some(r => r.canUndo));
  assert.ok(id, "un changement qui s'annule");
  const s = show(Changes, W, id), r = E.receiptsFor(W, id, NOW, { by: "coach" }).find(x => x.canUndo);
  assert.ok(r);
  const title = flat(E.decisionTitle(r.decision)), row = () => s.v.nodes(n => n.type === "button" && flat(n.text).startsWith(title));
  assert.equal(s.v.nodes(n => n.type === "button" && /Annuler ce changement/.test(n.text)).length, 0);
  await s.v.act(() => row()[0].props.onClick({}));
  const undo = s.v.nodes(n => n.type === "button" && /Annuler ce changement/.test(n.text));
  assert.equal(undo.length, 1);
  await s.v.act(() => undo[0].props.onClick({}));
  assert.equal(store.get().decisions.find(d => d.id === r.decision.id)?.status, "annulee");
  assert.match(flat(s.v.text()), /Changement annulé : tout est comme avant\./);
});

test("Suivi sans programme : une phrase et un seul bouton, qui mène au choix pour cette personne", () => {
  const w = { ...put(W, "julie", { programId: null }), programs: W.programs.filter(p => p.clientId !== "julie") }, s = show(SuiviTab, w, "julie");
  assert.match(s.text, /Julie n'a pas encore de programme/);
  assert.equal(s.v.nodes(n => n.type === "button" && /\bprimary\b/.test(String(n.props.class))).length, 1);
  assert.doesNotMatch(s.text, /Sa semaine|\b0 séance|Repos/);
});

test("Infos : son numéro s'appelle, le reste s'ouvre ; sans numéro, la ligne propose de l'ajouter", async () => {
  const s = show(InfosTab, W, "julie");
  assert.match(s.text, /Téléphone 06 39 98 12 00/);
  assert.equal(s.v.nodes(n => n.type === "a" && String(n.props.href).startsWith("tel:")).length, 1);
  assert.match(s.text, /Son suivi Niveau (Essentiel|Complet|Expert), .*depuis /);
  for (const [re, page] of /** @type {[RegExp, string][]} */ ([[/^Santé/, "sante"], [/^Repas/, "nutrition"], [/^Habitudes/, "habitudes"], [/^Formule et paiements/, "activite"], [/^Notes privées/, "notes"], [/^Objectif/, "fiche"]])) {
    const b = s.v.nodes(n => n.type === "button" && re.test(flat(n.text)));
    assert.equal(b.length, 1, page);
    await s.v.act(() => b[0].props.onClick({}));
    assert.equal(s.pages.pop(), page);
  }
  const none = show(InfosTab, put(W, "julie", { phone: "" }), "julie");
  assert.match(none.text, /Téléphone Ajouter son numéro/);
  assert.equal(none.v.nodes(n => n.type === "a").length, 0);
});

test("Infos : la santé dit d'abord ce qui demande un regard ; l'argent, ce qui manque ; les règles, ce qui est à part", () => {
  assert.deepEqual(healthSay(W, C(W, "nina"), NOW, false), { text: "Réponses au questionnaire à voir ensemble", tone: "danger" });
  assert.equal(healthSay(W, C(W, "julie"), NOW, false).tone, undefined);
  const hurt = E.saveReadiness(W, { clientId: "julie", sleep: 3, energy: 3, pains: [{ zone: "genou", score: 6 }] }, NOW - 60000);
  assert.deepEqual(healthSay(hurt, C(hurt, "julie"), NOW, false), { text: "Douleur en cours : genou, 6/10", tone: "warn" });
  assert.equal(healthSay(put(W, "julie", { health: undefined }), C(put(W, "julie", { health: undefined }), "julie"), NOW, true).text, "Ses réponses sont sur son téléphone");
  const late = W.clients.find(c => /en retard/.test(moneySay(W, c, NOW).text));
  assert.ok(late, "un paiement en retard dans la démo");
  assert.equal(moneySay(W, late, NOW).tone, "danger");
  assert.match(flat(moneySay(W, C(W, "julie"), NOW).text), /^150 € par mois, à jour$/);
  assert.equal(rulesSay(W, C(W, "julie")), "Les mêmes que ta façon de coacher");
  const own = E.updateClient(W, { clientId: "julie", patch: { rules: { painThreshold: 2 } } }, NOW);
  assert.match(rulesSay(own, C(own, "julie")), /^1 règle à part/);
  assert.match(flat(trendsSay(W, C(W, "julie"), NOW)), /^\d+ séances sur 12 en 4 semaines(, \d+ records?)?$/);
});

test("fiche : un seul bouton plein au plus, quatre onglets, l'alerte se lit et s'appelle sans rien ouvrir", async () => {
  await store.init({ ...W, ns: "test" }).catch(() => {});
  /** @param {string} path */
  const open = path => rendu(() => html`<${MemoryNav} start=${path}><${Screen}><${ClientView} base="/coach" /><//><//>`);
  const julie = open("/coach/eleve/julie"), full = (/** @type {any} */ v) => v.nodes((/** @type {any} */ n) => (n.type === "button" || n.type === "a") && /\bbtn\b.*\b(primary|inverse)\b/.test(String(n.props.class)));
  assert.equal(full(julie).length, 0);
  assert.deepEqual(julie.nodes(n => n.type === "button" && n.props["aria-pressed"] !== undefined).map(n => flat(n.text)), ["Suivi", "Programme", "Messages", "Infos"]);
  const nina = open("/coach/eleve/nina");
  assert.match(flat(nina.text()), /Nina a répondu « oui » au questionnaire santé\./);
  assert.deepEqual(full(nina).map((/** @type {any} */ n) => flat(n.text)), ["Appeler Nina"]);
  // Une page : son titre, son contenu, plus d'onglets.
  const page = open("/coach/eleve/nina?tab=sante");
  assert.match(flat(page.text()), /Santé de Nina .*Questionnaire santé/);
  assert.equal(page.nodes(n => n.type === "button" && n.props["aria-pressed"] !== undefined).length, 0);
});
