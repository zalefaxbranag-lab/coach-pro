// @ts-check
// Une séance faite la veille d'un jour prévu : la suivante n'est jamais « demain » (EL1-16). Le programme laisse un jour de repos entre
// deux séances (lundi, mercredi, vendredi) : le jour prévu juste après reste au repos, la séance attend le suivant. Rien n'est « pas
// fait », le compte de la semaine reste juste. Ce que le coach ou l'élève ont voulu ne bouge pas.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../src/engine/index.js";
import { tsAt } from "../../src/lib/dates.js";
import { studentWorld } from "../lib/vrais-mondes.js";

/** @typedef {import("../../src/lib/types.js").World} World */
const TZ = "Europe/Paris";
const T = (/** @type {string} */ k, h = 9, m = 0) => tsAt(k, h, m, TZ);

/** Nadia, dont le programme « Full body débutant » (lundi, mercredi, vendredi) commence le dimanche 27 décembre 2026. @param {{ days?: number[], since?: string }} [o] @returns {World} */
function nadia({ days = [1, 3, 5], since = "2026-12-27" } = {}) {
  const src = /** @type {any} */ (studentWorld("julie")), c = src.clients[0];
  let w = { ...src, days: { julie: {} }, messages: [], checkins: [], decisions: [], programs: [], clients: [{ ...c, firstName: "Nadia", level: "essentiel", timezone: TZ, since, programId: undefined, programSince: undefined, pastPrograms: undefined, equipment: undefined, health: { answers: {}, date: since, flagged: false, zones: [] } }] };
  w = E.assignProgram(w, { templateId: "tpl-fullbody-debutant", clientIds: ["julie"], id: "p" }, T(since, 8));
  return /** @type {any} */ ({ ...w, programs: w.programs.map((/** @type {any} */ p) => (p.id === "p" ? { ...p, schedule: { mode: "fixe", days } } : p)) });
}
/** Une séance faite ce jour-là : une série par exercice. @param {World} w @param {string} day @param {any} [o] */
function did(w, day, o = {}) {
  let x = E.startSession(w, { clientId: "julie", ...o }, T(day, 18));
  for (const it of E.todayFor(x, "julie", T(day, 18, 1))?.items || []) if (!it.done && it.sets.length) { x = E.logSet(x, { clientId: "julie", itemId: it.itemId, reps: 10 }, T(day, 18, 10)); break; }
  return E.finishSession(x, { clientId: "julie", rpe: 6 }, T(day, 18, 40));
}
const ag = (/** @type {World} */ w, /** @type {string} */ day, h = 9) => /** @type {NonNullable<ReturnType<typeof E.agendaFor>>} */ (E.agendaFor(w, "julie", T(day, h)));
const planned = (/** @type {World} */ w, /** @type {string} */ day) => ag(w, day).days.filter(d => d.kind === "seance" && d.date >= day).slice(0, 3).map(d => `${d.date} ${d.name}`);
const count = (/** @type {World} */ w, /** @type {string} */ from, /** @type {string} */ to, /** @type {string} */ today) => E.plannedIn(/** @type {any} */ (E.clientOf(w, "julie")), E.programFor(w, "julie"), E.daysOf(w, "julie"), from, to, today);

test("première séance faite le dimanche, prévue le lundi : la suivante est mercredi, et lundi n'est jamais « pas fait »", () => {
  const w0 = nadia();
  assert.equal(ag(w0, "2026-12-27").next?.date, "2026-12-28", "avant : prévue demain");
  const w = did(w0, "2026-12-27");
  const sun = ag(w, "2026-12-27", 20);
  assert.deepEqual([sun.next?.date, sun.next?.name], ["2026-12-30", "Séance B"], "un jour de repos entre deux");
  const mon = ag(w, "2026-12-28");
  assert.equal(mon.today.kind, "repos");
  assert.equal(mon.today.why, "Séance A faite en avance hier. Prochaine séance mercredi : Séance B.");
  assert.deepEqual([mon.lag, mon.events], [0, []]);
  // Le lendemain, et la semaine d'après : lundi reste un repos, l'ordre du programme continue.
  assert.deepEqual(planned(w, "2026-12-29"), ["2026-12-30 Séance B", "2027-01-01 Séance C", "2027-01-04 Séance A"]);
  const done = did(did(w, "2026-12-30"), "2027-01-01");
  assert.deepEqual(ag(done, "2027-01-04").days.filter(d => d.status === "manquee"), []);
  assert.deepEqual(count(done, "2026-12-28", "2027-01-03", "2027-01-04"), { planned: 2, missed: [] });
  assert.equal(E.weekGoal(done, "julie", T("2027-01-03", 9)).text, "2 séances sur 2");
});

test("une séance avancée en pleine semaine : le jour prévu juste après passe son tour, et une vraie absence reste une absence", () => {
  const w = did(did(nadia({ since: "2026-12-28" }), "2026-12-28"), "2026-12-29");
  const wed = ag(w, "2026-12-30");
  assert.deepEqual([wed.today.kind, wed.next?.date, wed.next?.name], ["repos", "2027-01-01", "Séance C"]);
  assert.equal(wed.today.why, "Séance B faite en avance hier. Prochaine séance vendredi : Séance C.");
  assert.equal(E.weekGoal(w, "julie", T("2026-12-30", 9)).text, "2 séances sur 3", "l'objectif de la semaine ne bouge pas");
  // Vendredi pas fait : la séance de mardi tenait lieu de mercredi, pas de vendredi.
  assert.deepEqual(ag(w, "2027-01-04").days.filter(d => d.status === "manquee").map(d => d.date), ["2027-01-01"]);
  assert.deepEqual(count(w, "2026-12-28", "2027-01-03", "2027-01-04"), { planned: 3, missed: ["2027-01-01"] });
});

test("la séance de lundi faite mardi : mercredi au repos, vendredi la suivante ; ni retard, ni reproche", () => {
  const w0 = did(nadia({ since: "2026-12-21" }), "2026-12-25"), w = did(w0, "2026-12-29");
  const a = ag(w, "2026-12-29", 20);
  assert.equal(a.next?.date, "2027-01-01");
  const end = ag(did(w, "2027-01-01"), "2027-01-04");
  assert.deepEqual(end.days.filter(d => d.date >= "2026-12-28" && d.status === "manquee"), []);
  assert.equal(end.days.find(d => d.date === "2026-12-28")?.movedTo, "2026-12-29", "lundi : faite mardi");
  assert.equal(end.lag, 0);
});

test("ce que le coach a voulu ne bouge pas : jours d'affilée dans son programme, rendez-vous, présentiel, séance déplacée exprès", () => {
  const tight = did(nadia({ days: [1, 2, 4, 5], since: "2026-12-28" }), "2026-12-30");
  assert.equal(ag(tight, "2026-12-30", 20).next?.date, "2026-12-31", "lundi, mardi, jeudi, vendredi : le lendemain reste prévu");
  const w = nadia();
  const live = did({ ...w, clients: w.clients.map(c => ({ ...c, format: "hybride", coachDays: [1] })) }, "2026-12-27");
  assert.equal(ag(live, "2026-12-27", 20).next?.date, "2026-12-28", "lundi avec le coach : il attend l'élève");
  // La séance de mercredi avancée exprès à mardi, celle de vendredi déplacée exprès au mardi d'avant : les autres jours gardent les leurs.
  const mon = did(nadia({ since: "2026-12-28" }), "2026-12-28");
  const moved = E.moveSession(mon, { clientId: "julie", from: "2027-01-01", to: "2026-12-29" }, T("2026-12-29", 8));
  assert.notEqual(moved, mon, "déplacée");
  assert.equal(ag(did(moved, "2026-12-29"), "2026-12-29", 20).next?.date, "2026-12-30");
});
