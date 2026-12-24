// @ts-check
// Arriver un jeudi ou un vendredi : la première séance d'une suite (« Séance A, B, C ») est la A, chez l'élève comme chez son coach. Les
// programmes aux jours nommés (« Haut A, Bas A ») et les programmes suivants gardent la séance de leur jour.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { TEMPLATES } from "../../src/domain/templates.js";
import { inSeries, fromFirst } from "../../src/engine/arrival.js";
import { emptyWorld } from "../../src/lib/store.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const at = (/** @type {string} */ day, h = 9) => Date.parse(`${day}T${String(h).padStart(2, "0")}:00:00+01:00`);
const [MON, THU, FRI] = ["2026-12-21", "2026-12-24", "2026-12-25"];
const of = (/** @type {string[]} */ ...n) => /** @type {any} */ ({ sessions: n.map((name, i) => ({ id: `s${i}`, name })) });
const template = (/** @type {string} */ name) => { const t = TEMPLATES.find(x => x.name === name); assert.ok(t, name); return t; };
const coach = /** @type {any} */ ({ id: "coach", firstName: "Samuel", lastName: "", word: "élève", timezone: "Europe/Paris", rules: E.DEFAULT_RULES });

/** Un coach, un élève ajouté le lundi avec ce programme. @param {string|null} program @param {any} [o] @returns {World} */
function added(program, o = {}) {
  const w = /** @type {World} */ ({ ...emptyWorld("pro"), createdAt: at(MON), coach });
  return E.addClient(w, { id: "nadia", firstName: "Nadia", timezone: "Europe/Paris", level: "complet", ...(program ? { templateId: template(program).id } : {}), ...o }, at(MON));
}
const arrive = (/** @type {World} */ w, /** @type {string} */ day) => E.acceptInvite(w, { code: /** @type {any} */ (w.clients[0]).invite.code }, at(day));
/** Les séances prévues, dans l'ordre, à partir d'un jour. @param {World} w @param {string} day */
const next = (w, day) => { const a = E.agendaFor(w, "nadia", at(day)); assert.ok(a); return a.days.filter(d => d.date >= day && d.kind === "seance").map(d => `${d.date.slice(8)} ${d.name}`); };

test("une suite se reconnaît à ses noms, jamais des jours nommés", () => {
  for (const n of [["Séance A", "Séance B"], ["Jour 1 : dos", "Jour 2 : jambes"], ["A", "B", "C"], ["Séance 1 (haut)", "Séance 2 (bas)"], ["Séance A · semaine 1", "Séance B · semaine 1", "Séance A · semaine 2", "Séance B · semaine 2"]]) assert.equal(inSeries(of(...n)), true, n.join(", "));
  for (const n of [["Haut A", "Bas A", "Haut B", "Bas B"], ["Push", "Pull", "Legs"], ["Séance B", "Séance A"], ["Séance A"], ["Séance A", "Séance A"], ["Séance A", "Cardio"], ["", ""], []]) assert.equal(inSeries(of(...n)), false, n.join(", "));
  assert.equal(inSeries(null), false);
  assert.equal(fromFirst(null, {}), null);
});

test("arriver un jeudi : la séance A vendredi, puis B, puis C ; ce que le coach a lu avant est ce que l'élève trouve", () => {
  const w = added("Full body débutant");
  const said = E.firstSessionPreview(w, "nadia", at(FRI));
  assert.equal(said && said.name, "Séance A", "ce que dit la fiche avant son arrivée");
  const here = arrive(w, THU);
  assert.deepEqual(next(here, THU).slice(0, 4), ["25 Séance A", "28 Séance B", "30 Séance C", "01 Séance A"]);
  const plan = E.todayFor(here, "nadia", at(FRI));
  assert.equal(plan && plan.name, "Séance A");
  // Son app, le lendemain, dit la même chose que la fiche du coach : le choix est écrit dans le programme, il part avec lui.
  assert.equal(/** @type {any} */ (here.programs.find(p => p.clientId === "nadia")).fromFirst, true);
});

test("arriver un lundi : rien ne change", () => {
  assert.deepEqual(next(arrive(added("Full body débutant"), MON), MON).slice(0, 3), ["21 Séance A", "23 Séance B", "25 Séance C"]);
});

test("un programme aux jours nommés garde la séance de son jour", () => {
  const here = arrive(added("Haut / Bas"), THU);
  assert.deepEqual(next(here, THU).slice(0, 3), ["24 Haut B", "25 Bas B", "28 Haut A"]);
  assert.equal(/** @type {any} */ (here.programs.find(p => p.clientId === "nadia")).fromFirst, undefined);
});

test("programme donné après l'arrivée : même règle ; il survit à une retouche du coach", () => {
  const w = E.assignProgram(arrive(added(null), MON), { templateId: template("Full body débutant").id, clientIds: ["nadia"] }, at(THU));
  assert.deepEqual(next(w, THU).slice(0, 2), ["25 Séance A", "28 Séance B"]);
  const p = /** @type {any} */ (w.programs.find(x => x.clientId === "nadia"));
  const edited = E.updateProgram(w, { program: { ...p, sessions: p.sessions.map((/** @type {any} */ s, /** @type {number} */ i) => (i ? s : { ...s, focus: "Tout le corps" })) } }, at(THU, 11));
  assert.deepEqual(next(edited, THU).slice(0, 2), ["25 Séance A", "28 Séance B"]);
});

test("quelqu'un qui s'entraîne déjà : son programme suivant suit ses jours, comme avant", () => {
  let w = arrive(added("Full body débutant"), MON);
  w = E.startSession(w, { clientId: "nadia" }, at(MON, 18));
  const it = E.todayFor(w, "nadia", at(MON, 18))?.items.find(i => i.sets.length);
  assert.ok(it);
  w = E.logSet(w, { clientId: "nadia", itemId: it.itemId, reps: 10, kg: it.sets[0].kg }, at(MON, 18));
  w = E.finishSession(w, { clientId: "nadia", rpe: 6 }, at(MON, 19));
  assert.deepEqual(next(w, "2026-12-22").slice(0, 2), ["23 Séance B", "25 Séance C"], "la suite continue");
  w = E.assignProgram(w, { templateId: template("Full body débutant").id, clientIds: ["nadia"] }, at(THU));
  assert.equal(/** @type {any} */ (w.programs.find(p => p.id === w.clients[0].programId)).fromFirst, undefined);
  assert.deepEqual(next(w, THU).slice(0, 2), ["25 Séance C", "28 Séance A"], "la séance de son jour, comme avant");
});
