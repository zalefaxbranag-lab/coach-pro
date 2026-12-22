// @ts-check
// Le coach insupportable, passage 5 : ce que ses écrans disent (V5C-01 à V5C-04, V5C-06) ; les vrais composants, sans navigateur.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { addDays, tsAt } from "../../src/lib/dates.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { Screen } from "../../src/ui/screen.js";
import { LogSessionSheet } from "../../src/views/coach/client-today.js";
import { ficheEffects } from "../../src/views/coach/client-edit.js";
import { backSaid } from "../../src/views/coach/program-back.js";
import { rendu } from "../rendu.js";

/** @typedef {import("../../src/lib/types.js").World} World */
/** @typedef {import("../../src/lib/types.js").Client} Client */
const MON = "2026-12-21", TUE = "2026-12-22", SAT = "2026-12-26", TZ = "Europe/Paris";
/** @param {string} k @param {number} [h] @param {number} [m] */
const T = (k, h = 9, m = 0) => tsAt(k, h, m, TZ);
const START = E.syncWorld(simulate({ seed: 20261220, now: T(MON, 9, 30) }), T(MON, 9, 30));
/** @param {World} w @param {string} id */
const C = (w, id) => /** @type {Client} */ (E.clientOf(w, id));
/** Espaces insécables rendues simples. @param {unknown} s */
const sp = s => String(s ?? "").replace(/[\u00a0\u202f]/g, " ");

/* ================= V5C-01 : revenir au programme d'avant, avec une séance pas notée ================= */

/** Ce que dit la feuille « Revenir à … ». @param {World} w @param {string} id @param {number} now */
const said = (w, id, now) => sp(backSaid(w, C(w, id), E.programsBefore(w, id, now)[0], now));

test("V5C-01 : « Revenir à … » dit ce qui reste à noter ; le jour même, qu'une séance déjà faite se note d'abord", () => {
  let w = E.assignProgram(START, { templateId: "tpl-fullbody-debutant", clientIds: ["gerard"] }, T(MON, 9, 35));
  assert.match(said(w, "gerard", T(MON, 9, 50)), /« Full body débutant » s'en va : aucune séance n'a été notée avec\. Gérard le lira dans votre fil\.$/, "repris aussitôt : rien n'a pu avoir lieu");
  assert.match(said(w, "gerard", T(MON, 18)), /votre fil\. Sa séance d'aujourd'hui avec toi part aussi : si elle a eu lieu, note-la d'abord\.$/);
  w = E.syncWorld(w, T(TUE, 8));
  assert.match(said(w, "gerard", T(TUE, 8, 5)), /« Full body débutant » s'en va\. Gérard le lira dans votre fil\. La séance d'hier n'est pas notée : elle t'attend toujours dans « À traiter »\.$/);
  for (let k = "2026-12-23"; k <= SAT; k = addDays(k, 1)) w = E.syncWorld(w, T(k, 8));
  assert.match(said(w, "gerard", T(SAT, 9)), /Les séances de lundi, de mercredi et d'hier ne sont pas notées : elles t'attendent toujours dans « À traiter »\.$/);
  // Aucune question en attente (déjà répondu) : rien de plus à lire.
  for (const u of E.unnotedOpen(w, C(w, "gerard"), T(SAT, 9))) w = E.resolveCard(w, u.id, "pas_la", T(SAT, 9));
  assert.doesNotMatch(said(w, "gerard", T(SAT, 9, 5)), /À traiter|note-la/);
});

test("V5C-01 : la feuille de note, ce jour-là, montre les séances des deux programmes, chacun nommé, et la bonne est déjà choisie", async () => {
  const now = T(TUE, 9), w0 = E.syncWorld(E.assignProgram(START, { templateId: "tpl-fullbody-debutant", clientIds: ["gerard"] }, T(MON, 9, 35)), now), w = E.backToProgram(w0, { clientId: "gerard", programId: "prg_gerard" }, now);
  await store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
  const v = rendu(() => html`<${Screen}><${LogSessionSheet} w=${store.get()} clientId="gerard" date=${MON} now=${now} onClose=${() => {}} /><//>`), text = sp(v.text());
  assert.match(text, /« Full body débutant ».*Séance A.*Séance B.*Séance C.*Ou avec « Mobilité et dos ».*Dos et hanches.*Posture et épaules/);
  const on = () => v.nodes((/** @type {any} */ n) => n.type === "button" && n.props["aria-pressed"] === "true").map((/** @type {any} */ n) => sp(n.text).trim());
  assert.ok(on().includes("Séance A"), on().join());
  assert.match(text, /Un paiement de 55 € est créé/);
  // Un jour ordinaire : un seul programme, sans titre.
  const plain = rendu(() => html`<${Screen}><${LogSessionSheet} w=${store.get()} clientId="gerard" date=${TUE} now=${now} onClose=${() => {}} /><//>`);
  assert.doesNotMatch(sp(plain.text()), /Ou avec|« Mobilité et dos »/);
});

test("V5C-01 : « Modifier la fiche », le jour d'une séance avec lui pas notée : passer à distance dit de la noter d'abord", () => {
  const w = E.syncWorld(START, T(TUE, 8)), now = T(TUE, 18), say = (/** @type {World} */ x, /** @type {any} */ patch) => ficheEffects(x, C(x, "gerard"), patch, now, false).map(e => sp(e.text)).join(" | ");
  assert.match(say(w, { format: "distance" }), /Sa séance d'aujourd'hui avec toi n'est pas notée : si elle a eu lieu, note-la d'abord\. Ensuite, elle ne te sera plus proposée\./);
  assert.match(say(w, { format: "hybride", coachDays: [5] }), /note-la d'abord/);
  assert.doesNotMatch(say(w, { format: "hybride", coachDays: [2, 5] }), /note-la d'abord/, "le mardi reste avec lui : elle sera demandée demain");
  assert.doesNotMatch(say(w, { level: "complet" }), /note-la d'abord/);
  assert.doesNotMatch(say(E.logSessionForClient(w, { clientId: "gerard", date: TUE }, T(TUE, 17)), { format: "distance" }), /note-la d'abord/, "déjà notée");
});
