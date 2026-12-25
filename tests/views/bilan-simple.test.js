// @ts-check
// Un bilan d'un coup d'œil : ce que l'élève en dit, la réponse prête juste dessous, sa semaine en une phrase, un seul bouton. Les chiffres sont
// repliés, sauf ce qui touche à la sécurité ; « Envoyer à … » dit à qui ça part, « Passer » n'est jamais le même geste.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rendu } from "../rendu.js";
import { html } from "../../src/lib/html.js";
import { store } from "../../src/lib/store.js";
import { MemoryNav } from "../../src/lib/nav.js";
import * as E from "../../src/engine/index.js";
import { simulate } from "../../src/demo/simulate.js";
import { DEMO_SEED } from "../../src/config.js";
import { tsAt } from "../../src/lib/dates.js";
import { Screen } from "../../src/ui/screen.js";
import { CheckinFlow } from "../../src/views/coach/checkin.js";
import { CoachShell } from "../../src/views/coach/shell.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const NOW = tsAt("2026-12-21", 9, 30, "Europe/Paris");
const DEMO = simulate({ now: NOW, seed: DEMO_SEED });
/** Thomas, qui a envoyé son bilan vendredi soir (sa dernière nouvelle) : ouvrable comme les autres. @param {World} w */
const answered = w => E.submitCheckin(w, { clientId: "thomas", week: "2026-12-14", answers: { energy: 3, hunger: 3, stress: 3, sleep: 3 } }, tsAt("2026-12-18", 20, 0, "Europe/Paris"));
const kept = new Map();
globalThis.localStorage = /** @type {any} */ ({ getItem: (/** @type {string} */ k) => (kept.has(k) ? kept.get(k) : null), setItem: (/** @type {string} */ k, /** @type {string} */ v) => void kept.set(k, String(v)), removeItem: (/** @type {string} */ k) => void kept.delete(k) });
/** @param {unknown} s */
const sp = s => String(s).replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
/** @param {World} w */
const load = w => store.init(/** @type {any} */ ({ ...w, ns: "test" })).catch(() => {});
/** La série de bilans, à l'adresse donnée. @param {string} [q] */
const serie = (q = "") => rendu(() => html`<${MemoryNav} start=${`/coach/bilans${q}`}><${Screen}><${CheckinFlow} base="/coach" /><//><//>`);
/** Les boutons qu'on voit, avec leur sorte. @param {any} r @param {string} kind */
const buttons = (r, kind) => r.nodes((/** @type {any} */ n) => n.type === "button" && new RegExp(`\\b${kind}\\b`).test(String(n.props.class || ""))).map((/** @type {any} */ n) => sp(n.text));

test("un seul bouton plein, qui dit à qui la réponse part ; « Passer » est à part", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(DEMO);
  const r = serie("?id=chk_antoine_2026-12-14"), said = sp(r.text());
  assert.deepEqual(buttons(r, "primary"), ["Envoyer à Antoine"]);
  assert.match(said, /Bilan \d sur 4/);
  assert.equal(r.nodes((/** @type {any} */ n) => n.type === "button" && /^Passer/.test(sp(n.text))).length, 1);
  assert.doesNotMatch(said, /Valider et suivant|\d+ s(?=[ .,]|$)|modèle|undefined|NaN|null/);
});

test("dans l'ordre : ce que l'élève en dit, ce qui se décide, la réponse, puis sa semaine (RC1-06)", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(DEMO);
  const said = sp(serie("?id=chk_antoine_2026-12-14").text());
  const at = ["Ce qu'Antoine en dit", "À décider", "Ta réponse à Antoine", "Sa semaine"].map(x => said.indexOf(x));
  assert.ok(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])), `ordre : ${at.join(", ")}`);
});

test("les chiffres sont repliés, et s'ouvrent d'un toucher", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(DEMO);
  const r = serie("?id=chk_antoine_2026-12-14");
  assert.doesNotMatch(sp(r.text()), /Total soulevé/);
  await r.tap("Voir les chiffres");
  assert.match(sp(r.text()), /Masquer les chiffres/);
  assert.match(sp(r.text()), /Séances .*Total soulevé .*Poids moyen/);
});

test("une douleur se lit sans rien ouvrir : celle de ce matin sous le nom, celle de la semaine du bilan avec ses mots", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const pain = (/** @type {number} */ score) => ({ clientId: "ines", sleep: /** @type {any} */ (2), energy: /** @type {any} */ (2), pain: { zone: "genou", score } });
  await load(E.saveReadiness(DEMO, pain(5), NOW - 60000));
  assert.match(sp(serie("?id=chk_ines_2026-12-14").text()), /Semaine du 14 décembre · 3 séances sur 3 Sécurité : A mal au genou \(5\/10\)/);
  await load(E.saveReadiness(DEMO, pain(3), tsAt("2026-12-18", 8, 0, "Europe/Paris")));
  assert.match(sp(serie("?id=chk_ines_2026-12-14").text()), /Ce qu'Inès en dit .*Gêne au genou, vendredi.* Ta réponse à Inès/);
});

test("un silence se dit comme dans « Aujourd'hui », pas par une étiquette", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(answered(DEMO));
  assert.match(sp(serie("?id=chk_thomas_2026-12-14").text()), /Semaine du 14 décembre · 1 séance sur 3 N'a rien noté depuis 3 jours/);
});

test("deux personnes du même prénom : « Thomas P. » à l'écran, et sa semaine ne répète pas son nom", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(answered({ ...DEMO, clients: DEMO.clients.map(c => (c.id === "paul" ? { ...c, firstName: "Thomas" } : c)) }));
  const said = sp(serie("?id=chk_thomas_2026-12-14").text());
  assert.match(said, /Ta réponse à Thomas P\./);
  assert.match(said, /Sa semaine 1 séance sur 3/);
});

test("pendant la série, la barre du bas laisse la place à la réponse ; ailleurs, elle est là", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  await load(DEMO);
  const bar = (/** @type {string} */ at) => rendu(() => html`<${MemoryNav} start=${at}><${Screen}><${CoachShell} base="/coach" mode="demo" /><//><//>`)
    .nodes((/** @type {any} */ n) => n.type === "nav" && /\btabbar\b/.test(String(n.props.class || ""))).length;
  assert.equal(bar("/coach/bilans"), 0);
  assert.equal(bar("/coach"), 1);
});
