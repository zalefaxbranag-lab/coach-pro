// @ts-check
// Une pesée du jour notée par erreur s'enlève (avant, seul « Annuler » le permettait, pendant quelques secondes), et l'assistant dit le
// bon endroit pour corriger : la carte Pesée pour celle du jour, Progrès pour une plus ancienne, les jours passés si le poids est caché.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { store, emptyWorld } from "../../src/lib/store.js";
import * as E from "../../src/engine/index.js";
import { addDays } from "../../src/lib/dates.js";
import { checkVocabulary } from "../../src/ai/safety.js";
import { localAnswer } from "../../src/ai/fallback.js";
import { WeighCard } from "../../src/views/student/today-parts.js";
import { localCtx } from "../../src/views/student/assistant-ctx.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */

const DAY = "2026-12-21", NOW = Date.parse("2026-12-21T09:30:00+01:00"), ID = "nadia";
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ");
/** Nadia, suivie par Léa ; `kgs` : une pesée par jour demandé. @param {Record<string, number>} [kgs] @param {boolean} [hide] @returns {World} */
function world(kgs = {}, hide = false) {
  let w = /** @type {World} */ ({ ...emptyWorld("test"), coach: /** @type {any} */ ({ firstName: "Léa", lastName: "Martin", color: "violet", word: "élève", timezone: "Europe/Paris" }) });
  w = E.addClient(w, { id: ID, firstName: "Nadia", level: "complet", goal: { type: "perte_de_poids", label: "Perte de poids", targetKg: 65 }, timezone: "Europe/Paris", templateId: "tpl-fullbody-debutant" }, NOW - 12 * 86400000);
  w = E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0].invite).code }, NOW - 11 * 86400000);
  for (const [date, kg] of Object.entries(kgs)) w = date === DAY ? E.logWeight(w, { clientId: ID, kg }, NOW - 3600000) : E.setPastWeight(w, { clientId: ID, date, kg }, NOW - 3000000);
  if (hide) w = E.hideWeight(w, { clientId: ID, hide: true }, NOW - 1000);
  return w;
}
const me = () => /** @type {Client} */ (E.clientOf(store.get(), ID));
const today = () => (E.daysOf(store.get(), ID)[DAY] || {}).weight || null;
/** @param {World} w */
const load = w => store.init(/** @type {any} */ ({ ...w, ns: "test", me: { clientId: ID } })).catch(() => {});
const card = () => rendu(() => html`<${WeighCard} me=${me()} w=${store.get()} today=${DAY} coach="Léa" />`);

test("la pesée du jour se retire, et « Fermer » referme sans rien changer", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(world({ [DAY]: 98.4, [addDays(DAY, -2)]: 71.2 }));
  const r = card();
  assert.match(sp(r.text()), /Pesée du jour.*98,4 kg.*Modifier/);
  assert.doesNotMatch(sp(r.text()), /Retirer/, "rien à retirer sans l'avoir demandé");
  await r.tap("Modifier");
  assert.match(sp(r.text()), /Fermer.*Noter.*Retirer cette pesée/);
  await r.tap("Fermer");
  assert.equal(/** @type {any} */ (today()).kg, 98.4);
  await r.tap("Modifier");
  await r.tap("Retirer cette pesée");
  assert.equal(today(), null, "la pesée du jour n'existe plus");
  assert.equal(/** @type {any} */ (E.lastWeighIn(E.daysOf(store.get(), ID), DAY)).kg, 71.2, "celle d'avant reste");
  assert.equal(checkVocabulary(sp(r.text())).ok, true);
});

test("poids caché : la pesée du jour se retire sans jamais montrer un chiffre", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(world({ [DAY]: 98.4 }, true));
  const r = card();
  assert.doesNotMatch(sp(r.text()), /98/);
  await r.tap("Modifier ma pesée du jour");
  assert.doesNotMatch(sp(r.text()), /98/);
  await r.tap("Retirer cette pesée");
  assert.equal(today(), null);
});

test("sans pesée du jour, rien à retirer", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(world({ [addDays(DAY, -2)]: 71.2 }));
  assert.doesNotMatch(sp(card().text()), /Retirer/);
});

/** Ce que l'assistant répond, avec le vrai contexte de l'écran. @param {World} w @param {string} q */
function ask(w, q) {
  const ctx = localCtx(w, ID, NOW);
  return localAnswer(q, ctx);
}

test("« ma pesée est fausse » : le bon endroit, selon le jour où elle a été notée", () => {
  const q = "ma pesée est fausse, je la corrige où ?";
  const now = ask(world({ [DAY]: 98.4 }), q), old = ask(world({ [addDays(DAY, -3)]: 98.4 }), q), none = ask(world({ [addDays(DAY, -10)]: 98.4 }), q), hid = ask(world({ [DAY]: 98.4 }, true), q);
  assert.match(sp(now.reply), /Celle d'aujourd'hui :.*« Modifier ».*tu la retires/);
  assert.match(sp(old.reply), /Progrès.*« Corriger une pesée »/);
  assert.match(sp(none.reply), /je n'en vois aucune sur cette période/);
  assert.match(sp(hid.reply), /Séances.*jour passé/);
  assert.doesNotMatch(sp(hid.reply), /Progrès/, "poids caché : aucune courbe où aller");
  for (const a of [now, old, none, hid]) assert.equal(checkVocabulary(a.reply).ok, true);
});
