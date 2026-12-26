// @ts-check
// L'atelier du coach (Paiements, Programmes, « Pour qui ? », éditeur, import), évident au premier regard : un seul bouton
// plein, l'essentiel d'abord, le rare sous « Plus d'options », et rien d'inutile sur un compte neuf.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../../src/demo/simulate.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import { Screen } from "../../src/ui/screen.js";
import { ActivityView } from "../../src/views/coach/activity.js";
import { ProgramsView } from "../../src/views/coach/programs.js";
import { AssignView } from "../../src/views/coach/assign.js";
import { ImportView } from "../../src/views/coach/import.js";
import { ProgramEditor } from "../../src/views/coach/editor.js";
import { NodePanel } from "../../src/views/coach/editor-panels.js";
import { NumField } from "../../src/views/coach/editor-fields.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const NOW = Date.parse("2026-12-21T09:30:00Z");
mock.timers.enable({ apis: ["Date"], now: NOW }); // les vues lisent l'heure : toujours le lundi 21 décembre
const WORLD = simulate({ now: NOW });
/** Un compte neuf : ni élève, ni programme. @type {World} */
const EMPTY = /** @type {any} */ ({ ...WORLD, clients: [], programs: [], days: {}, messages: [], checkins: [], decisions: [], cards: {}, me: { clientId: null } });
const words = (/** @type {string} */ s) => (s.match(/[\p{L}\p{N}]+/gu) || []).length;

/** Une vue du coach à une adresse. @param {any} View @param {string} path @param {World} [w] @param {any} [props] */
async function vue(View, path, w = WORLD, props = {}) {
  await store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
  return rendu(() => html`<${Screen}><${MemoryNav} start=${path}><${View} base="/coach" ...${props} /><//><//>`);
}
/** Boutons pleins (`primary`, `inverse`). @param {Awaited<ReturnType<typeof vue>>} v */
const full = v => v.nodes(n => n.type === "button" && /\b(primary|inverse)\b/.test(String(n.props.class))).map(n => n.text.replace(/\s+/g, " ").trim());

test("Paiements : un grand chiffre, à qui écrire, un seul bouton plein ; les comptes de l'année derrière une ligne", async () => {
  const v = await vue(ActivityView, "/coach/activite");
  assert.match(v.text(), /Encaissé ce mois-ci 1 365 €.*en retard.*À relancer .*Thomas Petit En retard de 12 jours 150 € Marquer payé Relancer À prévoir.*Sophie Laurent/);
  assert.deepEqual(full(v), ["Noter un paiement reçu"]);
  assert.doesNotMatch(v.text(), /franchise|micro-|vs |projection|À jour|prochaine version/i);
  assert.ok(words(v.text()) <= 110, `${words(v.text())} mots`);
  assert.match((await vue(ActivityView, "/coach/activite/seuils", WORLD, { page: "seuils" })).text(), /TVA/);
  assert.match((await vue(ActivityView, "/coach/activite/eleves", WORLD, { page: "eleves" })).text(), /Payé en 2026 9 390 €.*Julie Moreau/);
});

test("Paiements, tout le monde à jour : ni rubrique vide, ni zéro en retard", async () => {
  const thomas = /** @type {any} */ (WORLD.clients.find(c => c.id === "thomas"));
  const late = thomas.billing.payments.filter((/** @type {any} */ p) => p.status !== "paye" && p.date < "2026-12-21");
  assert.ok(late.length > 0);
  const clean = /** @type {any} */ ({ ...WORLD, clients: WORLD.clients.map(c => (c.id !== "thomas" ? c : { ...c, billing: { ...thomas.billing, payments: thomas.billing.payments.map((/** @type {any} */ p) => (late.includes(p) ? { ...p, status: "paye", paidOn: "2026-12-20" } : p)) } })) });
  const v = await vue(ActivityView, "/coach/activite", clean);
  assert.doesNotMatch(v.text(), /À relancer|en retard/);
  assert.equal(full(v).length, 1);
});

test("Compte neuf : Paiements et Programmes disent par quoi commencer, sans chiffre à zéro ni recherche vide", async () => {
  const pay = await vue(ActivityView, "/coach/activite", EMPTY);
  assert.doesNotMatch(pay.text(), /\b0 €|0 élève|0 séance/);
  assert.match(pay.text(), /Ajouter un élève/);
  const prog = await vue(ProgramsView, "/coach/programmes", EMPTY);
  assert.match(prog.text(), /Par quoi commencer \?.*Importer le mien.*Partir d'un modèle.*Partir de zéro/);
  assert.equal(prog.nodes(n => n.type === "input").length, 0, "pas de recherche dans une liste vide");
  assert.equal(prog.nodes(n => n.type === "button").length, 3);
  const none = await vue(AssignView, "/coach/assigner/tpl-fullbody-debutant", { ...EMPTY });
  assert.match(none.text(), /Ajouter un élève/, "personne à qui le donner : on invite");
});

test("Programmes : le nom, une phrase, un chevron ; une seule façon d'ajouter, et rien d'autre à toucher que les programmes et les modèles", async () => {
  const v = await vue(ProgramsView, "/coach/programmes");
  assert.match(v.text(), /Full body progressif 3 séances par semaine, 3 élèves/);
  const buttons = v.nodes(n => n.type === "button"), rows = buttons.filter(n => /\d séances? par semaine/.test(n.text));
  assert.ok(rows.length >= 3 && buttons.length - rows.length <= 2, `${buttons.length} boutons, dont ${rows.length} programmes`);
  assert.ok(full(v).length <= 1);
});

test("Éditeur : toutes les séances sur un écran ; « Donner à mes élèves » seul bouton plein tant que rien n'a changé", async () => {
  const v = await vue(ProgramEditor, "/coach/programme/prg_coach_hautbas");
  assert.match(v.text(), /4 séances de 50 min par semaine, pendant 12 semaines.*Haut A.*Bas A.*Haut B.*Bas B/);
  assert.doesNotMatch(v.text(), /Développé couché|RIR|RPE|tempo/i, "le détail d'une séance se lit quand on l'ouvre");
  assert.deepEqual(full(v), ["Donner à mes élèves"]);
  await v.tap(/^Lun.*Haut A/);
  assert.match(v.text(), /Développé couché.*Ajouter un exercice.*Superset, circuit, consigne…/);
});

test("Un exercice : séries, répétitions, charge, repos ; l'effort, le tempo et les remplaçants sous « Plus d'options », qui dit ce qu'il garde", async () => {
  const program = /** @type {any} */ (WORLD.programs.find(p => p.id === "prg_coach_hautbas"));
  const it = program.sessions[0].blocks.flatMap((/** @type {any} */ b) => b.items).find((/** @type {any} */ x) => x.name === "Développé couché");
  const act = /** @type {any} */ (new Proxy({}, { get: (_, k) => (k === "issueOf" || k === "markOf" || k === "doubtOf" ? () => "" : k === "who" ? undefined : () => {}) }));
  const v = await vue(() => html`<${NodePanel} program=${program} sel=${{ kind: "item", id: it.id }} act=${act} wide=${false} />`, "/coach");
  assert.match(v.text(), /Séries.*Répétitions.*Charge.*Repos entre les séries.*Plus d'options/);
  assert.doesNotMatch(v.text(), /Tempo|Compter en|Note pour/);
  await v.tap(/^Plus d'options/);
  assert.match(v.text(), /Compter en.*Tempo.*Pour le remplacer/);
  await v.tap(/^Plus d'options/);
  assert.doesNotMatch(v.text(), /Tempo/);
});

test("Importer : trois choix, une phrase, ce que devient le document ; le bouton plein n'arrive qu'avec le texte à lire", async () => {
  const v = await vue(ImportView, "/coach/importer", EMPTY);
  assert.match(v.text(), /Apporte ton programme.*Rien n'est inventé.*PDF.*Photo d'une feuille.*Texte collé/);
  assert.match(v.text(), /IA d'Anthropic \(États-Unis\), qui peut le garder jusqu'à 30 jours, sans s'en servir pour apprendre\. N'y mets pas de données de santé\./);
  assert.deepEqual(full(v), []);
  await v.tap(/^Texte collé/);
  assert.deepEqual(full(v), ["Lire le texte"]);
  await v.tap(/^Plutôt un PDF ou une photo$/);
  assert.match(v.text(), /Photo d'une feuille/);
});

test("« Pour qui ? » : rien de coché, le bouton dit quoi faire ; ensuite il dit à qui", async () => {
  const v = await vue(AssignView, "/coach/assigner/prg_coach_hautbas");
  assert.match(v.text(), /Pour qui \?.*Coche un élève/);
  const julie = v.nodes(n => n.props.role === "checkbox" && /^Julie Moreau/.test(String(n.props["aria-label"] || n.text).trim()));
  assert.equal(julie.length, 1);
  await v.act(() => julie[0].props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: {} }));
  assert.match(v.text(), /Donner à Julie/);
});

test("Durée d'une séance calculée d'après ses exercices : « moins » et « plus » partent du nombre affiché", async () => {
  /** @type {(number|null)[]} */ const got = [];
  const field = (/** @type {number|null} */ value, /** @type {number|null} */ shown) => rendu(() => html`<${Screen}><${NumField} label="Durée" unit="min" value=${value} shown=${shown}
    min=${5} max=${600} step=${5} decimals=${0} allowEmpty=${true} from=${45} onChange=${(/** @type {number|null} */ v) => got.push(v)} /><//>`);
  const box = (/** @type {any} */ v) => v.nodes((/** @type {any} */ n) => n.type === "input")[0].props;
  const off = (/** @type {any} */ v) => v.nodes((/** @type {any} */ n) => n.props["aria-label"] === "Durée : moins")[0].props.disabled;
  let v = await field(null, 55);
  assert.deepEqual([box(v).value, box(v).placeholder, !!off(v)], ["", "55", false]);
  await v.tap("Durée : moins");
  v = await field(null, 55);
  await v.tap("Durée : plus");
  v = await field(null, 5);
  assert.equal(!!off(v), true); // déjà au plus court
  v = await field(null, null); // rien à calculer : « plus » pose la valeur de départ
  assert.deepEqual([box(v).placeholder, !!off(v)], ["—", true]);
  await v.tap("Durée : plus");
  v = await field(60, 55); // fixée par le coach : la sienne
  assert.equal(box(v).value, "60");
  await v.tap("Durée : moins");
  assert.deepEqual(got, [50, 60, 45, 55]);
});
